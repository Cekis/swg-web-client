import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { isOrmSheet, openLibrary, selection, verifyArchive } from '../lib/hd-library.js';
import { release } from '../lib/hd-release.js';
import { artworkReader, checkArtwork, parseArtwork } from '../lib/native-artwork.js';
import { createArtworkFeed } from '../lib/native-artwork-feed.js';
import { cacheArtwork, stageArtwork, statusArtwork } from '../lib/native-artwork-store.js';
import { ENVIRONMENT_TAIL, environmentPreset } from '../lib/native-environment.js';
import { parseRange, validateLoose } from '../lib/native-app.js';
import { exportArtwork } from '../tools/export-native-artwork.mjs';
import { indexReleaseArtwork } from '../tools/index-release-artwork.mjs';
import { stageReleaseArtwork } from '../tools/stage-release-artwork.mjs';

const digest = b => createHash('sha256').update(b).digest('hex');
const IMAGE = 'texture/panel.dds';
const MESH = 'appearance/mesh/frame.msh';

function makeDds(size = 136, width = 4, height = 4) {
  const b = Buffer.alloc(size);
  b.write('DDS ');
  b.writeUInt32LE(124, 4);
  b.writeUInt32LE(height, 12);
  b.writeUInt32LE(width, 16);
  b.writeUInt32LE(32, 76);
  return b;
}

function makeMsh(size = 64, formDelta = 0) {
  const b = Buffer.alloc(size);
  b.write('FORM');
  b.writeUInt32BE(size - 8 + formDelta, 4);
  b.write('MESH', 8);
  return b;
}

function makeOrm(width = 4, height = 4) {
  let payload = 0, levels = 0, w = width, h = height;
  for (;;) {
    payload += Math.ceil(w / 4) * Math.ceil(h / 4) * 16;
    levels++;
    if (w === 1 && h === 1) break;
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
  }
  const b = Buffer.alloc(128 + payload);
  b.write('DDS ');
  b.writeUInt32LE(124, 4);
  b.writeUInt32LE(height, 12);
  b.writeUInt32LE(width, 16);
  b.writeUInt32LE(1, 24);
  b.writeUInt32LE(levels, 28);
  b.writeUInt32LE(32, 76);
  b.writeUInt32LE(4, 80);
  b.write('DXT5', 84);
  b.writeUInt32LE(0, 112);
  return b;
}

function words(...args) {
  const b = Buffer.alloc(4 * args.length);
  args.forEach((x, i) => b.writeUInt32LE(x >>> 0, 4 * i));
  return b;
}

function buildTree(entries, { nameMethod = 0, tableMethod = 0, startAdjust = 0, headerOverride } = {}) {
  const packed = [], rows = [], names = [];
  let offset = 36, pos = 0;
  for (const [name, bytes, method = 2, opts = {}] of entries) {
    const raw = method === 2 ? deflateSync(bytes, opts.zlib) : bytes;
    const key = Buffer.from(name + '\0');
    packed.push(raw);
    names.push(key);
    const length = opts.length ?? bytes.length;
    const memberOffset = opts.offset ?? offset;
    const memberPacked = opts.packed ?? (method === 2 ? raw.length : 0);
    rows.push(words(0, length, memberOffset, opts.method ?? method, memberPacked, pos));
    offset += raw.length;
    pos += key.length;
  }
  const tableRaw = Buffer.concat(rows);
  const nameRaw = Buffer.concat(names);
  const table = tableMethod === 2 ? deflateSync(tableRaw) : tableRaw;
  const nameBuf = nameMethod === 2 ? deflateSync(nameRaw) : nameRaw;
  const start = offset + startAdjust;
  const header = headerOverride ?? Buffer.concat([
    Buffer.from('EERT5000'),
    words(rows.length, start, tableMethod, table.length, nameMethod, nameBuf.length, nameRaw.length),
  ]);
  return Buffer.concat([header, ...packed, table, nameBuf]);
}

function makeTempDir(t, prefix = 'f5-393-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}

function setupLibrary(t, entries = [[IMAGE, makeDds(), 2], [MESH, makeMsh(), 0]], opts = {}) {
  const base = makeTempDir(t);
  const root = join(base, opts.rootName ?? 'lib');
  mkdirSync(root, { recursive: true });
  const tier = opts.tier ?? 'starter';
  const archive = tier === 'starter' ? 'akilleez_hd_web_starter.tre' : 'akilleez_hd_core_tex_01.tre';
  const data = opts.archiveBytes ?? buildTree(entries);
  const pack = join(root, archive);
  writeFileSync(pack, data);
  const row = { name: archive, files: opts.files ?? entries.length, bytes: data.length, sha256: digest(data) };
  const catalog = {
    tag: release.tag,
    starterTag: release.starterTag,
    [tier]: [row],
    ...(opts.aliases ? { aliases: opts.aliases } : {}),
  };
  const library = join(base, 'receipt.json');
  const receipt = {
    version: 1,
    tier,
    root,
    stamps: [verifyArchive(pack, row)],
    id: selection(tier, catalog).id,
  };
  writeFileSync(library, JSON.stringify(receipt));
  return { base, root, pack, library, archive, row, catalog, receipt };
}

function makeView(bytes, lead = 37, trail = 19) {
  const backing = Buffer.alloc(lead + bytes.length + trail, 0xaa);
  bytes.copy(backing, lead);
  return backing.subarray(lead, lead + bytes.length);
}

function makeResponse(body, { status = 200, headers = {}, redirected = false, chunkSize = 16, viewOffset = 0 } = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const stream = new ReadableStream({
    start(controller) {
      if (buf.length === 0) {
        controller.close();
        return;
      }
      for (let i = 0; i < buf.length; i += chunkSize) {
        const part = buf.subarray(i, Math.min(buf.length, i + chunkSize));
        if (viewOffset > 0) {
          const padded = new Uint8Array(viewOffset + part.length + 7);
          padded.fill(0xee);
          padded.set(part, viewOffset);
          controller.enqueue(padded.subarray(viewOffset, viewOffset + part.length));
        } else {
          controller.enqueue(new Uint8Array(part));
        }
      }
      controller.close();
    },
  });
  return new Response(stream, { status, headers });
}

test('1. range overflows and header bounds in TREE archives and HTTP ranges', t => {
  const badTrees = [
    ['offset below 36', [[IMAGE, makeDds(), 0, { offset: 35 }]]],
    ['offset uint32 wrap near start', [[IMAGE, makeDds(), 0, { offset: 0xfffffffe, packed: 10 }]]],
    ['packed zero on deflated member', [[IMAGE, makeDds(), 2, { packed: 0 }]]],
    ['packed exceeds start', [[IMAGE, makeDds(), 2, { packed: 99999 }]]],
    ['start truncated past EOF', [[IMAGE, makeDds(), 0]], { startAdjust: 1024 }],
    ['unsupported compression method 3', [[IMAGE, makeDds(), 0, { method: 3, packed: 136 }]]],
    ['length exceeds 32 MiB library limit', [[IMAGE, makeDds(32 * 1024 * 1024 + 1), 2]]],
  ];
  for (const [label, entries, treeOpts] of badTrees) {
    const base = makeTempDir(t);
    const archive = 'akilleez_hd_web_starter.tre';
    const data = buildTree(entries, treeOpts);
    const pack = join(base, archive);
    writeFileSync(pack, data);
    const row = { name: archive, files: entries.length, bytes: data.length, sha256: digest(data) };
    assert.throws(() => verifyArchive(pack, row), undefined, label);
  }

  // parseRange overflows & invalid boundaries
  assert.equal(parseRange('bytes=0-999999999999999', 100)?.end, 99);
  assert.equal(parseRange('bytes=0-9999999999999999', 100), null);
  assert.equal(parseRange('bytes=100-', 100), null);
  assert.equal(parseRange('bytes=-0', 100), null);
  assert.equal(parseRange('bytes=-', 100), null);
  assert.equal(parseRange('bytes=10-5', 100), null);
  assert.equal(parseRange('bytes=0-0', 0), null);
  assert.equal(parseRange('bytes=0-0', Number.MAX_SAFE_INTEGER + 1), null);
  assert.equal(parseRange('bytes=0-0', -1), null);

  // Decompression bomb: declared length 136 but payload inflates to 4096 bytes
  const bomb = deflateSync(Buffer.alloc(4096, 0x41));
  const bombBase = makeTempDir(t);
  const bombArchive = 'akilleez_hd_web_starter.tre';
  const bombTree = Buffer.concat([
    Buffer.from('EERT5000'),
    words(1, 36 + bomb.length, 0, 24, 0, IMAGE.length + 1, IMAGE.length + 1),
    bomb,
    words(0, 136, 36, 2, bomb.length, 0),
    Buffer.from(IMAGE + '\0'),
  ]);
  const bombPack = join(bombBase, bombArchive);
  writeFileSync(bombPack, bombTree);
  const bombRow = { name: bombArchive, files: 1, bytes: bombTree.length, sha256: digest(bombTree) };
  const bombCatalog = { tag: release.tag, starterTag: release.starterTag, starter: [bombRow] };
  const bombLib = join(bombBase, 'receipt.json');
  writeFileSync(bombLib, JSON.stringify({
    version: 1, tier: 'starter', root: bombBase,
    stamps: [verifyArchive(bombPack, bombRow)], id: selection('starter', bombCatalog).id,
  }));
  assert.throws(() => indexReleaseArtwork({ library: bombLib, names: [IMAGE] }, bombCatalog));
});

test('2. path traversal rejection across indexer, stager, manifest parser, and store', async t => {
  const { library, catalog } = setupLibrary(t);
  const badNames = [
    '../texture/panel.dds',
    'texture/../panel.dds',
    'texture/sub/panel.dds',
    'texture/panel..dds',
    'texture/panel.dds\0.png',
    'texture\\panel.dds',
    'appearance/../frame.msh',
    'appearance/./frame.msh',
    'appearance//frame.msh',
    'appearance/a/b/c.msh\n',
    'Texture/panel.dds',
    'shader/panel.sht',
    '/texture/panel.dds',
    'appearance/' + 'a'.repeat(250) + '.msh',
  ];
  for (const name of badNames) {
    assert.throws(() => indexReleaseArtwork({ library, names: [name] }, catalog), undefined, name);
    assert.throws(() => checkArtwork(name, makeDds()), undefined, name);
    assert.throws(() => parseArtwork(JSON.stringify({
      version: 1,
      files: [{ name, bytes: 136, sha256: digest(makeDds()) }],
    })), undefined, name);
  }

  // cacheArtwork must validate selection (including sha256) before probing store paths or downloading
  const app = makeTempDir(t);
  const canaryDds = makeDds();
  writeFileSync(join(app, 'outside-secret.dds'), canaryDds);
  let downloaded = 0;
  await assert.rejects(
    cacheArtwork(
      app,
      async () => ({
        version: 1,
        files: [{ name: IMAGE, bytes: canaryDds.length, sha256: '../../outside-secret.dds' }],
      }),
      async () => {
        downloaded++;
        return canaryDds;
      },
    ),
    /Invalid native artwork update/,
  );
  assert.equal(downloaded, 0);

  // Also ensure cacheArtwork rejects malformed selection before calling download
  await assert.rejects(
    cacheArtwork(
      app,
      async () => ({
        version: 2,
        files: [{ name: IMAGE, bytes: 136, sha256: 'a'.repeat(64) }],
      }),
      async () => {
        downloaded++;
        return makeDds();
      },
    ),
    /Invalid native artwork update/,
  );
  assert.equal(downloaded, 0);

  // exportArtwork refuses overlapping/traversal targets
  const exportApp = makeTempDir(t);
  const from = makeTempDir(t);
  mkdirSync(join(from, 'texture'));
  writeFileSync(join(from, IMAGE), makeDds());
  stageArtwork({ app: exportApp, from });
  assert.throws(() => exportArtwork({ app: exportApp, to: join(exportApp, 'nested') }));
  assert.throws(() => exportArtwork({ app: exportApp, to: exportApp }));
  assert.throws(() => stageArtwork({ app: exportApp, from: join(exportApp, '.swg-artwork') }));
});

test('3a. symlink swap of library root is rejected by memberInfo, read, and textureInfo', t => {
  // Parent directory swapped to symlink with identical dev/ino/size/mtimeNs/ctimeNs
  const { base, root, library, catalog } = setupLibrary(t);
  const lib = openLibrary(library, catalog);
  const moved = join(base, 'lib-moved');
  renameSync(root, moved);
  symlinkSync(moved, root);
  assert.ok(lib.check(), 'check() should detect symlinked root');
  assert.throws(() => lib.memberInfo(IMAGE), undefined, 'memberInfo must reject symlinked root');
  assert.throws(() => lib.read(IMAGE), undefined, 'read must reject symlinked root');
  assert.throws(() => lib.textureInfo(IMAGE), undefined, 'textureInfo must reject symlinked root');
  assert.throws(() => indexReleaseArtwork({ library, names: [IMAGE] }, catalog));
});

test('3b. hardlinked active.json and blobs are rejected by artworkReader', async t => {
  // Hardlinked active.json and blob must be rejected by artworkReader (matching statusArtwork)
  const app = makeTempDir(t);
  const from = makeTempDir(t);
  mkdirSync(join(from, 'texture'));
  const dds = makeDds();
  const ddsHash = digest(dds);
  writeFileSync(join(from, IMAGE), dds);
  stageArtwork({ app, from });
  const active = join(app, '.swg-artwork', 'active.json');
  const blobPath = join(app, '.swg-artwork', 'blobs', ddsHash);
  const extraActiveLink = join(app, 'active-hardlink.json');
  linkSync(active, extraActiveLink);
  assert.throws(() => statusArtwork({ app }), /regular file without links/);

  const readAt = async ({ path }, offset, bytes) => readFileSync(path).subarray(offset, offset + bytes);
  const identity = s => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':');
  const baseCatalog = { edition: 'hd', manifest: Buffer.from(JSON.stringify({ version: 1, edition: 'hd', files: [] })), lookup: new Map() };
  const reader = artworkReader(app, baseCatalog, { identity, readAt, validateLoose });
  await assert.rejects(() => reader(), undefined, 'artworkReader must reject hardlinked active.json');

  rmSync(extraActiveLink);
  const extraBlobLink = join(app, 'blob-hardlink');
  linkSync(blobPath, extraBlobLink);
  assert.throws(() => statusArtwork({ app }), /regular file without links/);
  const reader2 = artworkReader(app, baseCatalog, { identity, readAt, validateLoose });
  await assert.rejects(() => reader2(), undefined, 'artworkReader must reject hardlinked blob');
});

test('4. hash mismatch, archive tamper, release tag mismatch, and offline feed fallback', async t => {
  const { base, pack, library, catalog } = setupLibrary(t);
  const tamperedCatalog = { ...catalog, starterTag: 'wrong-tag' };
  assert.throws(() => indexReleaseArtwork({ library, names: [IMAGE] }, tamperedCatalog), /release tag/);

  // Tamper archive byte keeping size same -> verifyArchive & openLibrary fail
  const orig = readFileSync(pack);
  const flipped = Buffer.from(orig);
  flipped[36] ^= 0xff;
  writeFileSync(pack, flipped);
  const row = { ...catalog.starter[0] };
  assert.throws(() => verifyArchive(pack, row), /SHA-256 mismatch/);
  assert.throws(() => openLibrary(library, catalog));

  // Corrupt blob in feed cache falls back to base manifest with offline status
  const app = makeTempDir(t);
  const dds = makeDds();
  const h = digest(dds);
  const manifestText = JSON.stringify({ version: 1, files: [{ name: IMAGE, bytes: dds.length, sha256: h }] });
  const fakeFetch = async url => {
    if (String(url).endsWith('/active.json')) return makeResponse(manifestText);
    if (String(url).endsWith('/blobs/' + h)) return makeResponse(dds);
    return new Response(null, { status: 404 });
  };
  const feed = createArtworkFeed(app, 'https://artwork.example.test/hd/', fakeFetch);
  const baseCatalog = { edition: 'hd', manifest: Buffer.from(JSON.stringify({ version: 1, edition: 'hd', files: [] })), lookup: new Map() };
  const readAt = async ({ path }, offset, bytes) => readFileSync(path).subarray(offset, offset + bytes);
  const identity = s => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':');
  const first = await artworkReader(app, baseCatalog, { identity, readAt, validateLoose, feed })();
  assert.equal(first.status, 'current');
  assert.equal(first.count, 1);

  // Now corrupt stored blob directly and make feed fail
  const feedRoot = join(app, '.swg-feeds', digest('https://artwork.example.test/hd/'));
  writeFileSync(join(feedRoot, '.swg-artwork', 'blobs', h), Buffer.alloc(dds.length, 0x55));
  const downFeed = createArtworkFeed(app, 'https://artwork.example.test/hd/', async () => { throw Error('down'); });
  const second = await artworkReader(app, baseCatalog, { identity, readAt, validateLoose, feed: downFeed })();
  assert.equal(second.status, 'offline');
  assert.equal(second.count, 0);
  assert.deepEqual(second.manifest, baseCatalog.manifest);

  // Wrong bytes with matching hash is rejected
  const receiptDir = makeTempDir(t);
  const badSelection = async () => ({ version: 1, files: [{ name: IMAGE, bytes: dds.length + 1, sha256: h }] });
  await assert.rejects(cacheArtwork(receiptDir, badSelection, async () => dds));
  assert.deepEqual(statusArtwork({ app: receiptDir }).files, []);
  void base;
});

test('5a. sparse name arrays are rejected with the path error message', async t => {
  const { library, catalog } = setupLibrary(t);
  const sparse = [];
  sparse[1] = IMAGE;
  assert.throws(
    () => indexReleaseArtwork({ library, names: sparse }, catalog),
    /Use unique lowercase texture DDS or appearance MSH paths/,
  );
  const app = makeTempDir(t);
  await assert.rejects(
    stageReleaseArtwork({ app, library, names: sparse }, catalog),
    /Use unique lowercase texture DDS or appearance MSH paths/,
  );
});

test('5b. malformed receipts and catalogs throw the library validation error, not TypeError', t => {
  const { base, catalog } = setupLibrary(t);
  for (const raw of ['null', '[]', '"str"', '42', '{}', '{"version":1,"tier":"starter","root":123,"stamps":[]}']) {
    const badReceipt = join(base, 'bad-receipt.json');
    writeFileSync(badReceipt, raw);
    assert.throws(
      () => openLibrary(badReceipt, catalog),
      err => err instanceof Error && !(err instanceof TypeError) &&
        /HD library changed or incomplete|Use starter, core or full/.test(err.message),
      raw,
    );
  }
  assert.throws(() => selection('starter', null), /HD library changed or incomplete/);
  assert.throws(() => selection('starter', { starter: [null] }), /HD library changed or incomplete/);
});

test('5c. malformed manifests, feed URLs, and invalid UTF-8 are rejected', async t => {
  const app = makeTempDir(t);
  // Malformed active.json manifests
  const badJson = [
    'null', '[]', '{}', '{"version":2,"files":[]}', '{"version":1,"files":[],"extra":1}',
    '{"version":1,"files":[{"name":"texture/b.dds","bytes":136,"sha256":"' + 'a'.repeat(64) + '"},{"name":"texture/a.dds","bytes":136,"sha256":"' + 'b'.repeat(64) + '"}]}',
    '{"version":1,"files":[{"name":"texture/a.dds","bytes":136,"sha256":"' + 'A'.repeat(64) + '"}]}',
    '{"version":1,"files":[{"name":"texture/a.dds","bytes":136.5,"sha256":"' + 'a'.repeat(64) + '"}]}',
    '{"version":1,"files":[{"name":"texture/a.dds","bytes":"136","sha256":"' + 'a'.repeat(64) + '"}]}',
    '{"version":1,"files":[{"name":"texture/a.dds","bytes":136,"sha256":"' + 'a'.repeat(64) + '","extra":0}]}',
  ];
  for (const text of badJson) {
    assert.throws(() => parseArtwork(text), undefined, text);
  }

  // Feed URL & response validation
  for (const badUrl of [
    'http://example.test/feed/',
    'https://user:pass@example.test/feed/',
    'https://example.test/feed/?x=1',
    'https://example.test/feed/#frag',
    'file:///tmp/feed/',
  ]) {
    assert.throws(() => createArtworkFeed(app, badUrl));
  }
  const feedApp = makeTempDir(t);
  const badEncodingFeed = createArtworkFeed(
    feedApp,
    'https://feed.example.test/',
    async () => makeResponse(JSON.stringify({ version: 1, files: [] }), { headers: { 'content-encoding': 'gzip' } }),
  );
  assert.equal((await badEncodingFeed(() => {})).status, 'offline');
  const mismatchLenFeed = createArtworkFeed(
    feedApp,
    'https://feed.example.test/',
    async () => makeResponse('{"version":1,"files":[]}', { headers: { 'content-length': '999' } }),
  );
  assert.equal((await mismatchLenFeed(() => {})).status, 'offline');
});

test('6. prototype keys and __proto__ JSON members cannot pollute or bypass checks', t => {
  const { library, catalog } = setupLibrary(t, [
    [IMAGE, makeDds(), 2],
    ['texture/__proto__.dds', makeDds(), 2],
    ['appearance/__proto__/constructor.msh', makeMsh(), 0],
  ], { aliases: { starter: { 'texture/a.dds': IMAGE } } });

  for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
    assert.throws(() => selection(key, catalog));
  }
  const lib = openLibrary(library, catalog);
  for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    assert.equal(lib.alias(key), undefined);
    assert.equal(lib.memberInfo(key), undefined);
    assert.equal(lib.read(key), undefined);
    assert.equal(lib.textureInfo(key), undefined);
    assert.equal(lib.hasCompanion(key), false);
  }

  // Own __proto__ key in JSON manifest must be rejected by exact()
  assert.throws(() => parseArtwork('{"version":1,"files":[],"__proto__":{"polluted":true}}'));
  assert.equal(({}).polluted, undefined);
  assert.throws(() => parseArtwork(
    '{"version":1,"files":[{"name":"texture/a.dds","bytes":136,"sha256":"' + 'a'.repeat(64) + '","__proto__":{}}]}',
  ));

  // Valid virtual paths named __proto__ / constructor stay isolated inside Map/JSON
  const indexed = indexReleaseArtwork(
    { library, names: ['texture/__proto__.dds', 'appearance/__proto__/constructor.msh'] },
    catalog,
  );
  assert.equal(indexed.files.length, 2);
  assert.equal(({}).polluted, undefined);
});

test('7. empty and boundary-size DDS, MSH, receipt, and manifest budgets', async t => {
  const { base, library, catalog } = setupLibrary(t);
  assert.throws(() => checkArtwork(IMAGE, Buffer.alloc(0)));
  assert.throws(() => checkArtwork(IMAGE, makeDds(128)));
  assert.doesNotThrow(() => checkArtwork(IMAGE, makeDds(129)));
  assert.throws(() => checkArtwork(IMAGE, makeDds(136, 0, 4)));
  assert.throws(() => checkArtwork(IMAGE, makeDds(136, 16385, 4)));
  assert.doesNotThrow(() => checkArtwork(IMAGE, makeDds(136, 16384, 16384)));
  assert.throws(() => checkArtwork(IMAGE, makeDds(4 * 1024 * 1024 + 1)));
  assert.doesNotThrow(() => checkArtwork(IMAGE, makeDds(4 * 1024 * 1024)));

  assert.throws(() => checkArtwork(MESH, makeMsh(35)));
  assert.doesNotThrow(() => checkArtwork(MESH, makeMsh(36)));
  assert.throws(() => checkArtwork(MESH, makeMsh(64, 1)));
  assert.throws(() => checkArtwork(MESH, makeMsh(64, -1)));

  // Empty and oversized receipt.json
  const emptyReceipt = join(base, 'empty.json');
  writeFileSync(emptyReceipt, '');
  assert.throws(() => openLibrary(emptyReceipt, catalog));
  const hugeReceipt = join(base, 'huge.json');
  writeFileSync(hugeReceipt, ' '.repeat(65537));
  assert.throws(() => openLibrary(hugeReceipt, catalog));

  // Manifest exact boundary: 1024 valid entries pass, 1025 rejected
  const files1024 = Array.from({ length: 1024 }, (_, i) => ({
    name: `texture/t${String(i).padStart(4, '0')}.dds`,
    bytes: 136,
    sha256: 'a'.repeat(64),
  }));
  assert.equal(parseArtwork(JSON.stringify({ version: 1, files: files1024 })).files.length, 1024);
  const files1025 = [...files1024, { name: 'texture/z9999.dds', bytes: 136, sha256: 'a'.repeat(64) }];
  assert.throws(() => parseArtwork(JSON.stringify({ version: 1, files: files1025 })));
  assert.throws(() => parseArtwork(' '.repeat(524289)));
  assert.equal(parseArtwork(JSON.stringify({ version: 1, files: [] })).files.length, 0);

  // Empty environment tail
  assert.equal(environmentPreset(Buffer.alloc(0)), null);
  assert.equal(environmentPreset(Buffer.alloc(ENVIRONMENT_TAIL + 1)), null);
  assert.ok(library);
});

test('8. non-zero byteOffset Buffer and Uint8Array views are handled without corruption', async t => {
  const dds = makeDds(256, 8, 8);
  const msh = makeMsh(128);
  const orm = makeOrm(8, 8);
  const ddsView = makeView(dds);
  const mshView = makeView(msh);
  const ormView = makeView(orm);

  assert.ok(ddsView.byteOffset > 0);
  assert.ok(mshView.byteOffset > 0);
  assert.ok(ormView.byteOffset > 0);

  assert.doesNotThrow(() => checkArtwork(IMAGE, ddsView));
  assert.doesNotThrow(() => checkArtwork(MESH, mshView));
  assert.equal(isOrmSheet(ormView), true);

  // Plain Uint8Array (non-Buffer) must fail closed rather than misread
  const plainU8 = new Uint8Array(ddsView.buffer, ddsView.byteOffset, ddsView.byteLength);
  assert.throws(() => checkArtwork(IMAGE, plainU8));
  assert.equal(isOrmSheet(plainU8), false);

  // environmentPreset with non-zero byteOffset view
  const markers = [
    'ClientTerrain', 'distanceFogPercent', 'outdoorSkyFillPercent', 'outdoorKeySeparationPercent',
    'materialRepeat', 'keepMaterialVariants', 'terrainFanNormals', 'cloudHorizon',
    'terrainHexBlend', 'terrainLandscape', 'terrainFlightResponse',
    'terrainReliefFilter', 'terrainDetailContinuity', 'terrainPreserveVariance',
    'NextGen/Renderer', 'anisotropyLevel',
    'NextGen/Materials', 'groundIrradiance', 'groundFilter', 'groundFilterMode',
  ].map(k => k + '\0').join('') + 'vec2 tileOffset(a) vec4 terrainValue(b)\0';
  const tailView = makeView(Buffer.from(markers));
  assert.ok(tailView.byteOffset > 0);
  assert.match(environmentPreset(tailView) ?? '', /\[ClientTerrain\]/);

  // createArtworkFeed + cacheArtwork with streamed chunks having non-zero byteOffset
  const app = makeTempDir(t);
  const h = digest(dds);
  const manifest = JSON.stringify({ version: 1, files: [{ name: IMAGE, bytes: dds.length, sha256: h }] });
  const feed = createArtworkFeed(app, 'https://offset.example.test/hd/', async url => {
    if (String(url).endsWith('/active.json')) return makeResponse(manifest, { chunkSize: 13, viewOffset: 29 });
    if (String(url).endsWith('/blobs/' + h)) return makeResponse(dds, { chunkSize: 17, viewOffset: 41 });
    return new Response(null, { status: 404 });
  });
  const baseCatalog = { edition: 'hd', manifest: Buffer.from(JSON.stringify({ version: 1, edition: 'hd', files: [] })), lookup: new Map() };
  const readAt = async ({ path }, offset, bytes) => readFileSync(path).subarray(offset, offset + bytes);
  const identity = s => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':');
  const out = await artworkReader(app, baseCatalog, { identity, readAt, validateLoose, feed })();
  assert.equal(out.status, 'current');
  assert.equal(out.count, 1);

  // cacheArtwork direct download returning a non-zero byteOffset Buffer view
  const cacheApp = makeTempDir(t);
  await cacheArtwork(
    cacheApp,
    async () => ({ version: 1, files: [{ name: IMAGE, bytes: dds.length, sha256: h }] }),
    async () => ddsView,
  );
  assert.deepEqual(readFileSync(join(cacheApp, '.swg-artwork', 'blobs', h)), dds);
});

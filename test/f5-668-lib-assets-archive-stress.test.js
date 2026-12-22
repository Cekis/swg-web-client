import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { Assets, indexToc, meshParts } from '../lib/assets.js';
import { isOrmSheet, openLibrary, selection } from '../lib/hd-library.js';
import { artworkReader, parseArtwork, parseUniqueJson } from '../lib/native-artwork.js';
import {
  ENVIRONMENT_TAIL,
  environmentPreset,
  environmentProfiles,
} from '../lib/native-environment.js';
import {
  buildCatalog,
  createNativeApp,
  parsePins,
  readConfinedFile,
} from '../lib/native-app.js';
import {
  parseReleaseIndex,
  readBody,
  readReleaseMember,
} from '../lib/native-release-artwork.js';
import { release } from '../lib/hd-release.js';

const MAX_HEAD = 16 * 1024 * 1024;
const INT_MAX = 2147483647;
const sha256 = data => createHash('sha256').update(data).digest('hex');

function makeTempDir(t, prefix = 'f5-668-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const u32le = (...values) => {
  const buf = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => buf.writeUInt32LE(v >>> 0, i * 4));
  return buf;
};

const iffChunk = (tag, body) => {
  const hdr = Buffer.alloc(8);
  hdr.write(tag, 0, 4, 'latin1');
  hdr.writeUInt32BE(body.length, 4);
  return Buffer.concat([hdr, body]);
};

const iffForm = (tag, ...parts) =>
  iffChunk('FORM', Buffer.concat([Buffer.from(tag, 'ascii'), ...parts]));

function buildToc({ archives = ['patch_00.tre'], entries = [], archiveTrailingNul = true, terminateLast = true } = {}) {
  const archiveTable = Buffer.from(
    archives.join('\0') + (archiveTrailingNul ? '\0' : ''),
    'latin1',
  );
  const hdr = Buffer.alloc(36);
  hdr.write(' COT1000', 0, 8, 'latin1');
  hdr.writeUInt32LE(0, 8);
  hdr.writeUInt32LE(entries.length, 12);
  hdr.writeUInt32LE(archiveTable.length, 32);

  const recs = Buffer.alloc(entries.length * 24);
  const nameParts = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const off = i * 24;
    recs[off] = e.method ?? 0;
    recs.writeUInt16LE(e.archiveIndex ?? 0, off + 2);
    recs.writeUInt32LE(e.offset ?? 0, off + 12);
    recs.writeUInt32LE(e.length ?? 16, off + 16);
    recs.writeUInt32LE(e.packed ?? e.length ?? 16, off + 20);
    const addNul = i < entries.length - 1 || terminateLast;
    nameParts.push(Buffer.from(e.name + (addNul ? '\0' : ''), 'latin1'));
  }
  return Buffer.concat([hdr, archiveTable, recs, ...nameParts]);
}

function makeTre(name, payload = Buffer.from('pixels')) {
  const body = deflateSync(payload);
  const filename = Buffer.from(name + '\0');
  const table = u32le(0, payload.length, 36, 2, body.length, 0);
  return Buffer.concat([
    Buffer.from('EERT5000'),
    u32le(1, 36 + body.length, 0, table.length, 0, filename.length, filename.length),
    body,
    table,
    filename,
  ]);
}

function makeBc3Orm() {
  const buf = Buffer.alloc(128 + 3 * 16);
  buf.write('DDS ');
  buf.write('DXT5', 84);
  for (const [at, val] of [[4, 124], [12, 2], [16, 4], [28, 3], [76, 32], [80, 4]]) {
    buf.writeUInt32LE(val, at);
  }
  return buf;
}

function invokeRoute(route, { url, port = 8787, headers = {} }) {
  return new Promise(resolve => {
    let status = 0;
    let resHeaders = {};
    const chunks = [];
    const req = {
      url,
      method: 'GET',
      complete: true,
      socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1', localPort: port },
      headers: { host: `127.0.0.1:${port}`, ...headers },
    };
    const res = {
      writeHead(code, h = {}) {
        status = code;
        resHeaders = Object.fromEntries(
          Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v)]),
        );
      },
      end(data) {
        if (data !== undefined) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(data));
        const body = Buffer.concat(chunks);
        resolve({ status, headers: resHeaders, body, json: () => JSON.parse(body.toString('utf8')) });
      },
      once() {},
      destroy() {
        resolve({ status, headers: resHeaders, body: Buffer.concat(chunks), destroyed: true });
      },
    };
    Promise.resolve(route(req, res)).catch(err => resolve({ status: 0, error: err }));
  });
}

test('F5-668 indexToc preserves { set } coverage contract, guards invalid targets, and bounds NUL archive tables', () => {
  const toc = buildToc({
    archives: ['patch_00.tre', 'akilleez_hd_01.tre'],
    entries: [
      { name: 'appearance/coverage_ok.msh', archiveIndex: 0, offset: 4, length: 12, packed: 12 },
      { name: 'appearance/blocked_hd.msh', archiveIndex: 1, offset: 0, length: 12, packed: 12 },
    ],
    archiveTrailingNul: false,
  });

  // native-coverage.js passes { set: member } without .has or .size.
  const captured = [];
  assert.equal(indexToc(toc, { set: (k, v) => captured.push([k, v]) }, 0, true), true);
  assert.deepEqual(captured, [
    ['appearance/coverage_ok.msh', { sku: 0, archive: 'patch_00.tre', method: 0, offset: 4, length: 12, packed: 12 }],
  ]);

  // Invalid entries targets return cleanly without throwing TypeError.
  for (const badTarget of [null, undefined, {}, { has: () => false }]) {
    assert.equal(indexToc(toc, badTarget, 0, true), undefined);
  }

  // Non-zero byteOffset Uint8Array view still works.
  const backing = Buffer.alloc(toc.length + 11, 0x55);
  toc.copy(backing, 5);
  const view = new Uint8Array(backing.buffer, backing.byteOffset + 5, toc.length);
  const map = new Map();
  assert.equal(indexToc(view, map, 2, true), true);
  assert.deepEqual([...map.keys()], ['appearance/coverage_ok.msh']);

  // 2 MiB NUL-filled archive table must cap parsing at 65536 slots (bounded time & heap).
  const tableLen = 2 * 1024 * 1024;
  const hdr = Buffer.alloc(36);
  hdr.write(' COT1000', 0, 8, 'latin1');
  hdr.writeUInt32LE(0, 8);
  hdr.writeUInt32LE(0, 12);
  hdr.writeUInt32LE(tableLen, 32);
  const nulToc = Buffer.concat([hdr, Buffer.alloc(tableLen)]);
  const t0 = performance.now();
  assert.equal(indexToc(nulToc, new Map(), 0, true), false);
  assert.ok(performance.now() - t0 < 250, 'bounded NUL archive table scan took too long');
});

test('F5-668 meshParts resets SPS and VTXA state across sibling forms so truncated parts cannot inherit stale metadata', () => {
  const verts = Buffer.alloc(3 * 12);
  verts.writeFloatLE(1, 12);
  verts.writeFloatLE(1, 28);
  const indx = Buffer.concat([u32le(3), Buffer.from([0, 0, 1, 0, 2, 0])]);

  const goodSps = iffForm('SPS ', iffForm('0001',
    iffChunk('NAME', Buffer.from('shader/first.sht\0')),
    iffForm('VTXA', iffForm('0003',
      iffChunk('INFO', u32le(1, 3)),
      iffChunk('DATA', verts),
    )),
    iffChunk('INDX', indx),
  ));

  // Second SPS omits NAME and INFO; must not inherit from first SPS.
  const staleSps = iffForm('SPS ', iffForm('0001',
    iffForm('VTXA', iffForm('0003',
      iffChunk('DATA', verts),
    )),
    iffChunk('INDX', indx),
  ));

  // Within one SPS, a second part whose VTXA omits INFO must not inherit flags/count.
  const multiPartWithTruncatedVtxa = iffForm('SPS ',
    iffForm('0001',
      iffChunk('NAME', Buffer.from('shader/ok_a.sht\0')),
      iffForm('VTXA', iffForm('0003',
        iffChunk('INFO', u32le(1, 3)),
        iffChunk('DATA', verts),
      )),
      iffChunk('INDX', indx),
    ),
    iffForm('0002',
      iffChunk('NAME', Buffer.from('shader/bad_b.sht\0')),
      iffForm('VTXA', iffForm('0003',
        iffChunk('DATA', verts),
      )),
      iffChunk('INDX', indx),
    ),
  );

  const seen = [];
  const mesh1 = iffForm('MESH', iffForm('0005', goodSps, staleSps));
  assert.equal(meshParts(mesh1, n => { seen.push(n); return 'tex:' + n; }).length, 1);
  assert.deepEqual(seen, ['shader/first.sht']);

  const seen2 = [];
  const mesh2 = iffForm('MESH', iffForm('0005', multiPartWithTruncatedVtxa));
  assert.equal(meshParts(mesh2, n => { seen2.push(n); return 'tex:' + n; }).length, 1);
  assert.deepEqual(seen2, ['shader/ok_a.sht']);
});

test('F5-668 Assets constructor stamps TOC from verified fd and handles corrupt/malformed HD aliases cleanly', async t => {
  const root = makeTempDir(t, 'f5-668-assets-');
  const client = join(root, 'client');
  mkdirSync(client);

  const validCstb = iffForm(
    'CSTB',
    iffChunk('CRCT', u32le(1)),
    iffChunk('STRT', u32le(0)),
    iffChunk('STNG', Buffer.from('object/a.iff\0')),
  );
  const patch = Buffer.concat([validCstb, Buffer.alloc(64, 0xff)]);
  writeFileSync(join(client, 'patch_00.tre'), patch);
  writeFileSync(join(client, 'sku0_client.toc'), buildToc({
    entries: [
      { name: 'misc/object_template_crc_string_table.iff', offset: 0, length: validCstb.length, packed: validCstb.length },
      { name: 'shader/corrupt.sht', method: 2, offset: validCstb.length, length: 128, packed: 32 },
    ],
  }));

  const assets = new Assets(undefined, client, 'historical');
  assert.equal(assets.archiveReady, true);
  assert.equal(assets.checkFiles(), undefined);
  assert.equal(assets.file('shader/corrupt.sht'), undefined);

  // Truncating sku0_client.toc after startup is detected immediately by checkFiles().
  writeFileSync(join(client, 'sku0_client.toc'), Buffer.alloc(12));
  assert.deepEqual(assets.checkFiles(), { issue: 'index', detail: 'sku0_client.toc' });

  // HD library alias pointing at corrupt zlib or malformed shape must return undefined, not throw.
  const hdDir = join(root, 'hd');
  mkdirSync(hdDir);
  const texTre = makeTre('texture/panel.dds', Buffer.from('pixels'));
  const ormTre = makeTre('texture/pbr/orm/panel_orm.dds', makeBc3Orm());
  const rowFor = (name, data) => ({ name, bytes: data.length, files: 1, sha256: sha256(data) });
  const starterRow = rowFor('akilleez_hd_web_starter.tre', texTre);
  const matRow = rowFor('akilleez_hd_pbr_orm_01.tre', ormTre);
  writeFileSync(join(hdDir, starterRow.name), texTre);
  writeFileSync(join(hdDir, matRow.name), ormTre);
  const catalog = {
    tag: 'test',
    starterTag: 'try',
    starter: [starterRow],
    core: [starterRow],
    materials: [matRow],
    aliases: {
      models: {
        'shader/bad_zlib.sht': { path: 'shader/corrupt.sht', sha256: 'a'.repeat(64) },
      },
    },
  };
  const badShapeCatalog = { ...catalog, aliases: { models: { 'shader/bad_shape.sht': { path: 123, sha256: null } } } };
  const nullAliasCatalog = { ...catalog, aliases: { models: { 'shader/null_alias.sht': null } } };
  assert.throws(() => selection('full', badShapeCatalog), /HD library changed or incomplete/);
  assert.throws(() => selection('full', nullAliasCatalog), /HD library changed or incomplete/);
  const libSel = selection('full', catalog);
  const receiptFile = join(hdDir, 'hd-library.json');
  const statStamp = s => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':');
  // Restore valid sku0_client.toc for HD Assets load.
  writeFileSync(join(client, 'sku0_client.toc'), buildToc({
    entries: [
      { name: 'misc/object_template_crc_string_table.iff', offset: 0, length: validCstb.length, packed: validCstb.length },
      { name: 'shader/corrupt.sht', method: 2, offset: validCstb.length, length: 128, packed: 32 },
    ],
  }));
  const opened1 = openLibrary;
  assert.equal(typeof opened1, 'function');
  // Use SWG_HD_LIBRARY env temporarily to point Assets at the fixture receipt.
  const prevEnv = process.env.SWG_HD_LIBRARY;
  t.after(() => {
    if (prevEnv === undefined) delete process.env.SWG_HD_LIBRARY;
    else process.env.SWG_HD_LIBRARY = prevEnv;
  });
  const s1 = realpathSync.native(join(hdDir, starterRow.name));
  const s2 = realpathSync.native(join(hdDir, matRow.name));
  writeFileSync(receiptFile, JSON.stringify({
    version: 1,
    root: hdDir,
    tier: 'full',
    id: libSel.id,
    stamps: [statStamp(lstatSync(s1, { bigint: true })), statStamp(lstatSync(s2, { bigint: true }))],
  }));
  // Directly exercise openLibrary with custom catalog and bad ORM.
  const lib = openLibrary(receiptFile, catalog);
  assert.equal(lib.hasCompanion('texture/pbr/orm/panel_orm.dds'), true);
  assert.equal(isOrmSheet(Buffer.alloc(144)), false);
  // Exercise Assets HD alias fallback directly via module hook for hd-release.js.
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL?.includes('f5668alias=1')) {
        if (specifier === './hd-library.js') {
          return { url: new URL('../lib/hd-library.js?f5668alias=1', import.meta.url).href, shortCircuit: true };
        }
        if (specifier === './hd-release.js') {
          return { url: 'data:text/javascript,export const release=' + encodeURIComponent(JSON.stringify(catalog)) + ';', shortCircuit: true };
        }
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hook.deregister());
  const { Assets: HookedAssets } = await import('../lib/assets.js?f5668alias=1');
  process.env.SWG_HD_LIBRARY = receiptFile;
  const hdAssets = new HookedAssets(undefined, client, 'hd');
  assert.equal(hdAssets.file('shader/bad_zlib.sht'), undefined);
  // Keep lib/assets.js:569 defense-in-depth coverage for malformed aliases from a mocked library.
  const badAliasHook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL?.includes('f5668alias=2') && specifier === './hd-library.js') {
        return {
          url: 'data:text/javascript,' + encodeURIComponent(
            'export function openLibrary() { return { id: "mock", read: () => undefined, alias: name => name === "shader/bad_shape.sht" ? { path: 123, sha256: null } : null }; }',
          ),
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => badAliasHook.deregister());
  const { Assets: BadAliasAssets } = await import('../lib/assets.js?f5668alias=2');
  const badAliasAssets = new BadAliasAssets(undefined, client, 'hd');
  assert.equal(badAliasAssets.file('shader/bad_shape.sht'), undefined);
  assert.equal(badAliasAssets.file('shader/null_alias.sht'), undefined);
});

test('F5-668 native-app hardens parsePins, loadLoosePins duplicate keys, readConfinedFile ceilings, and buildCatalog bounds', async t => {
  const root = makeTempDir(t, 'f5-668-native-');
  const appDir = join(root, 'app');
  const gameDir = join(root, 'game');
  const extDir = join(root, 'ext');
  mkdirSync(appDir);
  mkdirSync(gameDir);
  mkdirSync(extDir);

  // parsePins preserves JSON.parse SyntaxError and last-key-wins full-validation contract.
  assert.throws(() => parsePins(undefined), SyntaxError);
  assert.throws(() => parsePins('{bad'), SyntaxError);
  const sha = 'a'.repeat(64);
  assert.equal(
    parsePins(`[{"name":"../evil.tre","name":"safe.tre","role":"stock","priority":0,"bytes":999999999999,"bytes":36,"head":36,"sha256":"${sha}"}]`)[0].name,
    'safe.tre',
  );
  assert.throws(
    () => parsePins(`[{"name":"safe.tre","name":"../evil.tre","role":"stock","priority":0,"bytes":36,"head":36,"sha256":"${sha}"}]`),
    /invalid archive pin/,
  );

  // readConfinedFile rejects invalid relPath, symlinks, traversal, and oversized files (> MAX_HEAD).
  for (const badRel of ['', null, undefined, 'a\0b', '../ext/secret.txt', '/etc/passwd']) {
    await assert.rejects(() => readConfinedFile(appDir, badRel));
  }
  const secretFile = join(extDir, 'secret.txt');
  writeFileSync(secretFile, 'nope');
  symlinkSync(secretFile, join(appDir, 'link.txt'));
  await assert.rejects(() => readConfinedFile(appDir, 'link.txt'));

  const hugeFile = join(appDir, 'huge.bin');
  writeFileSync(hugeFile, '');
  truncateSync(hugeFile, MAX_HEAD + 1);
  await assert.rejects(() => readConfinedFile(appDir, 'huge.bin'), /size limit/);

  // Direct buildCatalog rejects out-of-range head and bytes before allocating.
  const tre = Buffer.alloc(64, 0x33);
  tre.write('EERT5000', 0, 'latin1');
  writeFileSync(join(gameDir, 'sku0_client.tre'), tre);
  for (const bad of [
    { bytes: 64, head: 0 },
    { bytes: 64, head: -1 },
    { bytes: 64, head: 65 },
    { bytes: 64, head: MAX_HEAD + 1 },
    { bytes: 64, head: Number.NaN },
    { bytes: 35, head: 1 },
    { bytes: INT_MAX + 1, head: 36 },
  ]) {
    assert.throws(
      () => buildCatalog(gameDir, 'historical', [{
        name: 'sku0_client.tre',
        role: 'stock',
        priority: 0,
        bytes: bad.bytes,
        head: bad.head,
        sha256: sha256(tre.subarray(0, 36)),
      }]),
      /unavailable or changed/,
    );
  }

  // loadLoosePins rejects duplicate JSON keys in loose.json.
  writeFileSync(join(appDir, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  writeFileSync(join(appDir, 'indices.json'), JSON.stringify([{
    name: 'sku0_client.tre',
    role: 'stock',
    priority: 0,
    bytes: tre.length,
    head: 36,
    sha256: sha256(tre.subarray(0, 36)),
  }]));
  mkdirSync(join(gameDir, 'ui'));
  const uiData = Buffer.alloc(64, 0x11);
  writeFileSync(join(gameDir, 'ui/a.ui'), uiData);
  writeFileSync(
    join(appDir, 'loose.json'),
    `[{"name":"ui/a.ui","name":"ui/a.ui","bytes":64,"sha256":"${sha256(uiData)}"}]`,
  );
  const route = createNativeApp({
    appDir,
    game: { status: async () => ({ ready: true, folder: gameDir, edition: 'hd' }) },
  });
  const res = await invokeRoute(route, {
    url: '/native/archive/manifest',
    headers: { 'x-swg-archive': 'range-v1' },
  });
  assert.equal(res.status, 409);
  assert.deepEqual(res.json(), { error: 'archives' });
});

test('F5-668 native-artwork parseUniqueJson, artworkReader coalescing, and native-release-artwork bounds', async t => {
  const root = makeTempDir(t, 'f5-668-art-');

  // Duplicate keys including escaped, __proto__, constructor, and nested array object.
  for (const dup of [
    '{"a":1,"a":2}',
    '{"a":1,"\\u0061":2}',
    '{"__proto__":1,"__proto__":2}',
    '{"constructor":1,"constructor":2}',
    '{"a":[1,{"x":1,"x":2}]}',
  ]) {
    assert.throws(() => parseUniqueJson(dup), /Invalid native artwork update/);
  }
  assert.throws(() => parseArtwork('{"version":1,"files":[{"name":"texture/a.dds","bytes":132,"sha256":"' + 'a'.repeat(64) + '","bytes":132}]}'));

  // artworkReader coalesces concurrent calls and leaves base.lookup untouched on corrupt blob.
  const artDir = join(root, '.swg-artwork');
  const blobDir = join(artDir, 'blobs');
  mkdirSync(blobDir, { recursive: true });
  const badBlob = Buffer.alloc(132, 0x99);
  const goodHash = sha256(Buffer.alloc(132, 0x22));
  writeFileSync(join(blobDir, goodHash), badBlob);
  writeFileSync(join(artDir, 'active.json'), JSON.stringify({
    version: 1,
    files: [{ name: 'texture/t.dds', bytes: 132, sha256: goodHash }],
  }));
  const base = { edition: 'hd', manifest: Buffer.from('{"version":1,"files":[]}'), lookup: new Map() };
  let feedCalls = 0;
  const reader = artworkReader(root, base, {
    identity: s => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':'),
    readAt: async ({ path }, off, len) => readFileSync(path).subarray(off, off + len),
    validateLoose: () => {},
    feed: async () => {
      feedCalls++;
      await new Promise(r => setTimeout(r, 20));
      return { directory: root, status: 'current' };
    },
  });
  const [r1, r2] = await Promise.all([reader(), reader()]);
  assert.equal(feedCalls, 1);
  assert.equal(r1.status, 'offline');
  assert.equal(r2.status, 'offline');
  assert.equal(base.lookup.size, 0);

  // parseReleaseIndex rejects unsorted/duplicate/overflowing entries.
  const pack = release.core[0];
  assert.throws(() => parseReleaseIndex({
    version: 2,
    tag: release.tag,
    files: [{
      name: 'texture/a.dds',
      bytes: 132,
      sha256: 'a'.repeat(64),
      archive: pack.name,
      offset: pack.bytes - 10,
      packed: 20,
      method: 2,
    }],
  }));

  // readBody rejects truncated body and aborts cleanly via async-iterable body too.
  const truncated = new Response(new ReadableStream({
    start(ctrl) { ctrl.enqueue(new Uint8Array(5)); ctrl.close(); },
  }), { headers: { 'content-length': '10' } });
  await assert.rejects(() => readBody(truncated, 10));

  const ac = new AbortController();
  const asyncBody = {
    async *[Symbol.asyncIterator]() {
      yield new Uint8Array(2);
      await new Promise(r => setTimeout(r, 50));
      yield new Uint8Array(2);
    },
    cancel: async () => {},
  };
  const p = readBody({ headers: new Headers({ 'content-length': '4' }), redirected: false, body: asyncBody }, 4, ac.signal);
  setTimeout(() => ac.abort(new Error('stop')), 10);
  await assert.rejects(() => p, /stop/);

  // readReleaseMember rejects trailing zlib garbage after valid compressed payload.
  const plain = Buffer.alloc(132, 0x41);
  const z = deflateSync(plain);
  const padded = Buffer.concat([z, Buffer.from('junk')]);
  await assert.rejects(
    () => readReleaseMember(
      async () => new Response(padded, {
        status: 206,
        headers: {
          'content-range': `bytes 36-${36 + padded.length - 1}/1000`,
          'content-length': String(padded.length),
        },
      }),
      {
        url: 'https://github.com/Akilleez-QA/swg-web-client/releases/download/v0/a.tre',
        total: 1000,
        offset: 36,
        packed: padded.length,
        method: 2,
        bytes: plain.length,
        sha256: sha256(plain),
      },
    ),
    /Invalid artwork release index or member/,
  );
});

test('F5-668 native-environment enforces Buffer check, size ceiling, same-string locality, and linear worst-case time', () => {
  assert.equal(environmentPreset('not a buffer'), null);
  assert.equal(environmentPreset(new Uint8Array(16)), null);
  assert.equal(environmentPreset(Buffer.alloc(ENVIRONMENT_TAIL + 1)), null);

  // Adversarial 4 MiB buffer with repeated prefix markers stays fast and returns null.
  const adv = Buffer.from('vec2 tileOffset(\0'.repeat(200_000));
  assert.ok(adv.length <= ENVIRONMENT_TAIL);
  const t0 = performance.now();
  assert.deepEqual(environmentProfiles(adv), { terrain: null, materials: null });
  assert.ok(performance.now() - t0 < 500, 'environmentProfiles exceeded linear time budget');
});

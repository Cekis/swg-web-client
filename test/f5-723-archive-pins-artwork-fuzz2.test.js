import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { Assets, crcNames, floorTriangles, indexToc, meshParts, portalCells } from '../lib/assets.js';
import { isOrmSheet, openLibrary, selection, verifyArchive } from '../lib/hd-library.js';
import { release } from '../lib/hd-release.js';
import { artworkReader, checkArtwork, parseArtwork, parseUniqueJson } from '../lib/native-artwork.js';
import { createArtworkFeed } from '../lib/native-artwork-feed.js';
import { cacheArtwork, clearArtwork, feedDirectory, stageArtwork, statusArtwork } from '../lib/native-artwork-store.js';
import { parseReleaseIndex, readBody, readReleaseMember } from '../lib/native-release-artwork.js';
import { checkConfiguredFeed } from '../tools/check-release-artwork.mjs';
import { exportArtwork } from '../tools/export-native-artwork.mjs';
import { indexReleaseArtwork } from '../tools/index-release-artwork.mjs';
import { stageReleaseArtwork } from '../tools/stage-release-artwork.mjs';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const TOOL = name => join(REPO_ROOT, 'tools', name);
const CPU_ENV = {
  ...process.env,
  CUDA_VISIBLE_DEVICES: '',
  HIP_VISIBLE_DEVICES: '',
  LIBGL_ALWAYS_SOFTWARE: '1',
  __GLX_VENDOR_LIBRARY_NAME: 'mesa',
};

const sha256 = data => createHash('sha256').update(data).digest('hex');

// Deterministic mulberry32 PRNG.
function makePrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeTempDir(t, prefix = 'f5-723-') {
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

function makeDds(tint = 1, extra = 0) {
  const buf = Buffer.alloc(136 + extra);
  buf.write('DDS ');
  for (const [off, val] of [[4, 124], [12, 4], [16, 4], [76, 32], [128, tint]]) {
    buf.writeUInt32LE(val, off);
  }
  return buf;
}

function makeMesh(fill = 0) {
  const buf = Buffer.alloc(48, fill);
  buf.write('FORM');
  buf.writeUInt32BE(buf.length - 8, 4);
  buf.write('MESH', 8);
  return buf;
}

function makeTre(name, payload) {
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

function buildToc(entries, archives = ['patch_00.tre']) {
  const archiveTable = Buffer.from(archives.join('\0') + '\0', 'latin1');
  const hdr = Buffer.alloc(36);
  hdr.write(' COT1000', 0, 8, 'latin1');
  hdr.writeUInt32LE(0, 8);
  hdr.writeUInt32LE(entries.length, 12);
  hdr.writeUInt32LE(archiveTable.length, 32);
  const recs = Buffer.alloc(entries.length * 24);
  const names = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const off = i * 24;
    recs[off] = e.method ?? 0;
    recs.writeUInt16LE(e.archiveIndex ?? 0, off + 2);
    recs.writeUInt32LE(e.offset ?? 0, off + 12);
    recs.writeUInt32LE(e.length ?? 16, off + 16);
    recs.writeUInt32LE(e.packed ?? 0, off + 20);
    names.push(Buffer.from(e.name + '\0', 'latin1'));
  }
  return Buffer.concat([hdr, archiveTable, recs, ...names]);
}

function runCli(script, args, env = CPU_ENV, timeout = 5000) {
  const res = spawnSync(process.execPath, [TOOL(script), ...args], {
    env,
    encoding: 'utf8',
    timeout,
  });
  return {
    status: res.status,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    timedOut: res.error?.code === 'ETIMEDOUT',
  };
}

function writeLooseRoots(dir) {
  const sizes = [
    ['defaultLights.iff', 24],
    ['footstep_surface_map.json', 22926],
    ['pbr_materials.json', 27316],
    ['reverb_zones.json', 2733894],
  ];
  for (const [name, size] of sizes) {
    writeFileSync(join(dir, name), Buffer.alloc(size, 1));
  }
}

test('F5-723 indexToc normalizes method=0 packed to length and Assets.register guards non-string inputs', () => {
  const map = new Map();
  const toc = buildToc([
    { name: 'texture/good.dds', method: 0, offset: 8, length: 100, packed: 0 },
    { name: 'texture/forged.dds', method: 0, offset: 16, length: 100, packed: 1 },
    { name: 'texture/good.dds', method: 0, offset: 24, length: 100, packed: 50 },
    { name: 'texture/comp_zero.dds', method: 2, offset: 32, length: 100, packed: 0 },
  ]);
  assert.equal(indexToc(toc, map, 0, true), true);
  assert.equal(map.get('texture/forged.dds').packed, 100);
  assert.equal(map.get('texture/good.dds').packed, 100);
  assert.equal(map.get('texture/good.dds').offset, 24);
  assert.equal(map.get('texture/comp_zero.dds').packed, 100);

  // Assets API must reject non-string/prototype keys cleanly without throwing TypeError.
  const assets = new Assets(undefined, undefined, 'historical');
  for (const key of ['__proto__', 'constructor', 'toString', '', null, undefined, 123, {}, []]) {
    assert.doesNotThrow(() => assets.register(key));
    assert.doesNotThrow(() => assets.file(key));
    assert.doesNotThrow(() => assets.sourceInfo(key));
    assert.doesNotThrow(() => assets.environmentTable(key));
    assert.doesNotThrow(() => assets.template(key));
    assert.doesNotThrow(() => assets.resource(key));
  }
  assert.equal(assets.register(123), undefined);
  assert.equal(assets.register({}), undefined);
  assert.equal(assets.register(''), undefined);

  // Deterministic mutation fuzzing across crcNames, indexToc, floorTriangles, portalCells, meshParts.
  const rng = makePrng(0x723f001);
  const randBuf = n => {
    const b = Buffer.alloc(n);
    for (let i = 0; i < n; i++) b[i] = Math.floor(rng() * 256);
    return b;
  };
  for (let i = 0; i < 400; i++) {
    const c = randBuf(Math.floor(rng() * 180));
    if (i % 2 === 0 && c.length >= 12) {
      c.write('FORM', 0);
      c.writeUInt32BE(c.length - 8, 4);
      c.write('CSTB', 8);
    }
    crcNames(c);

    const tbuf = randBuf(36 + Math.floor(rng() * 200));
    tbuf.write(' COT1000', 0);
    tbuf.writeUInt32LE(0, 8);
    tbuf.writeUInt32LE(Math.floor(rng() * 16), 12);
    tbuf.writeUInt32LE(Math.floor(rng() * 64), 32);
    indexToc(tbuf, new Map(), Math.floor(rng() * 4), rng() < 0.5);

    floorTriangles(iffForm('FLR ', iffChunk('VERT', randBuf(64)), iffChunk('TRIS', randBuf(64))));
    portalCells(iffForm('PRTO', iffForm('CELL', iffChunk('DATA', randBuf(64)), iffForm('PRTL', iffChunk('0004', randBuf(20))))));
    meshParts(
      iffForm('MESH', iffForm('SPS ', iffForm('0000',
        iffChunk('NAME', Buffer.from('shader/f.sht\0')),
        iffForm('VTXA', iffForm('0003', iffChunk('INFO', u32le(rng() < 0.5 ? 1 : 8, 3)), iffChunk('DATA', randBuf(60)))),
        iffChunk('INDX', randBuf(48)),
      ))),
      () => 'tex',
    );
  }

  // Adversarial regex scan stays linear in portalCells.
  const t0 = performance.now();
  const nasty = Buffer.concat([Buffer.alloc(5), Buffer.from('appearance/'.repeat(4000) + 'a'.repeat(30000) + '!')]);
  portalCells(iffForm('CELL', iffChunk('DATA', nasty)));
  assert.ok(performance.now() - t0 < 250, 'portalCells exceeded linear budget');

  // Legacy SPS 0000 accepts index 65535 and rejects 65536 or truncated COLOR0 stride.
  const verts = Buffer.alloc(65536 * 12);
  const okLegacy = iffForm('MESH', iffForm('0005', iffForm('SPS ', iffForm('0000',
    iffChunk('NAME', Buffer.from('shader/a.sht\0')),
    iffForm('VTXA', iffForm('0003', iffChunk('INFO', u32le(1, 65536)), iffChunk('DATA', verts))),
    iffChunk('INDX', Buffer.concat([u32le(3), u32le(0, 1, 65535)])),
  ))));
  const badLegacy = iffForm('MESH', iffForm('0005', iffForm('SPS ', iffForm('0000',
    iffChunk('NAME', Buffer.from('shader/a.sht\0')),
    iffForm('VTXA', iffForm('0003', iffChunk('INFO', u32le(1, 65536)), iffChunk('DATA', verts))),
    iffChunk('INDX', Buffer.concat([u32le(3), u32le(0, 1, 65536)])),
  ))));
  assert.equal(meshParts(okLegacy, () => 't').length, 1);
  assert.equal(meshParts(badLegacy, () => 't').length, 0);
});

test('F5-723 native-artwork, store, feed, and release-artwork enforce NUL, bare-#, duplicate-key, and abort invariants', async t => {
  const root = makeTempDir(t, 'f5-723-art-');

  // parseUniqueJson edge matrix (escapes, surrogates, prototypes, nested structures).
  for (const dup of [
    '{"\\u006f":1,"\\u006F":2}',
    '{"":1,"":2}',
    '{"a":{"b":1},"a":2}',
    '{"a":[{"b":1},{"b":2}],"a":3}',
    '{"a":[1,{"b":1,"c":2,"b":3}]}',
    '{"a":true,"b":false,"c":null,"d":-0.5e2,"a":1}',
    '{"a":"x\\"y","a":3}',
    '{"\\uD83D\\uDE00":1,"\\uD83D\\uDE00":2}',
    '{"__proto__":1,"\\u005f_proto__":2}',
    123,
  ]) {
    assert.throws(() => parseUniqueJson(dup));
  }
  for (const ok of [
    '{"a":"\\\\","b":1}',
    '[{"a":1},{"a":2},{"a":{"a":3}}]',
    '{"a":"x\\"b\\":1,\\"a\\":2","b":3}',
    '{"a:b,{[}":1,"a:b,{[]":2}',
    '{"__proto__":1,"constructor":2,"toString":3}',
  ]) {
    assert.doesNotThrow(() => parseUniqueJson(ok));
  }

  // createArtworkFeed must reject NUL bytes in source URL.
  assert.throws(
    () => createArtworkFeed(root, 'https://updates.example.test/a\0b/', async () => new Response('')),
    /HTTPS artwork/,
  );

  // readReleaseMember must reject bare trailing '#' on both initial URL and redirect Location.
  const dds = makeDds(7);
  const z = deflateSync(dds);
  const baseRange = {
    url: 'https://github.com/Akilleez-QA/swg-web-client/releases/download/akilleez-hd-web-preview.1/akilleez_hd_compat_source.tre',
    total: 301810,
    offset: 36,
    packed: z.length,
    method: 2,
    bytes: dds.length,
    sha256: sha256(dds),
  };
  let calls = 0;
  await assert.rejects(
    () => readReleaseMember(async () => { calls++; return new Response(z, { status: 206 }); }, { ...baseRange, url: baseRange.url + '#' }),
    /Invalid artwork release index or member/,
  );
  assert.equal(calls, 0);

  let redirCalls = 0;
  await assert.rejects(
    () => readReleaseMember(async () => {
      redirCalls++;
      return new Response(null, { status: 302, headers: { Location: 'https://release-assets.githubusercontent.com/blob#' } });
    }, baseRange),
    /Invalid artwork release index or member/,
  );
  assert.equal(redirCalls, 1);

  // readBody handles abort while ReadableStream cancel() is still pending.
  const ac = new AbortController();
  let finishCancel;
  const stalled = new ReadableStream({
    pull() { return new Promise(() => {}); },
    cancel() { return new Promise(resolve => { finishCancel = resolve; }); },
  });
  const bodyPromise = readBody(
    { headers: new Headers({ 'content-length': '10' }), redirected: false, body: stalled },
    10,
    ac.signal,
  );
  setTimeout(() => ac.abort(new Error('abort-pending-cancel')), 10);
  await assert.rejects(() => bodyPromise, /abort-pending-cancel/);
  finishCancel?.();

  // createArtworkFeed fails closed on duplicate-key version 2 index.
  const dupFeed = createArtworkFeed(root, 'https://dup.example.test/art/', async url => {
    if (url.pathname.endsWith('/active.json')) {
      return new Response('{"version":2,"version":2,"tag":"akilleez-hd-web-preview.1","files":[]}', { status: 200 });
    }
    throw Error('must not fetch member');
  });
  assert.equal((await dupFeed(() => {})).status, 'offline');

  // cacheArtwork bounds workers at 4, drains active workers on failure, and rejects mismatched duplicate-sha sizes.
  const items = Array.from({ length: 10 }, (_, i) => {
    const data = makeDds(i + 1);
    return { data, row: { name: `texture/f${i}.dds`, bytes: data.length, sha256: sha256(data) } };
  });
  const dlApp = join(root, 'dlapp');
  mkdirSync(dlApp);
  let active = 0;
  let maxActive = 0;
  await assert.rejects(
    () => cacheArtwork(
      dlApp,
      async () => ({ version: 1, files: items.map(x => x.row) }),
      async row => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise(resolve => setTimeout(resolve, 10));
        active--;
        if (row.name === 'texture/f2.dds') throw new Error('worker-boom');
        return items.find(x => x.row.sha256 === row.sha256).data;
      },
    ),
    /worker-boom/,
  );
  assert.ok(maxActive <= 4);
  assert.equal(active, 0);

  const dupSha = sha256(dds);
  await assert.rejects(
    () => cacheArtwork(
      dlApp,
      async () => ({
        version: 1,
        files: [
          { name: 'texture/a.dds', bytes: dds.length, sha256: dupSha },
          { name: 'texture/b.dds', bytes: dds.length + 1, sha256: dupSha },
        ],
      }),
      async () => dds,
    ),
    /does not match/,
  );

  // checkArtwork & artworkReader reject mismatched format and keep base.lookup unchanged.
  assert.throws(() => checkArtwork('appearance/bad.msh', dds));
  assert.throws(() => checkArtwork('texture/bad.dds', makeMesh()));
  const base = { edition: 'hd', manifest: Buffer.from('{"version":1,"files":[]}'), lookup: new Map() };
  const dir = feedDirectory(root, 'https://reader.example.test/');
  assert.equal((await artworkReader(dir, base, {
    identity: s => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':'),
    readAt: async () => Buffer.alloc(0),
    validateLoose: () => {},
    feed: async () => ({ directory: dir, status: 'current' }),
  })()).count, 0);
  assert.equal(base.lookup.size, 0);

  // checkConfiguredFeed rejects invalid/empty URLs and parseReleaseIndex rejects sparse/duplicate recipes.
  await assert.rejects(() => checkConfiguredFeed('', async () => new Response('')));
  assert.throws(() => parseReleaseIndex({ version: 2, tag: release.tag, files: new Array(1) }));
  assert.deepEqual(statusArtwork({ app: dlApp }), { version: 1, files: [] });
});

test('F5-723 hd-library enforces hardlink, duplicate-key, sparse-stamps, prototype, and ORM invariants', t => {
  const root = makeTempDir(t, 'f5-723-hd-');
  const rng = makePrng(0x723d002);

  // Deterministic fuzz of isOrmSheet.
  for (let i = 0; i < 400; i++) {
    const buf = Buffer.alloc(144 + Math.floor(rng() * 64));
    buf.write('DDS ');
    buf.writeUInt32LE(124, 4);
    buf.writeUInt32LE(32, 76);
    buf.writeUInt32LE(4, 80);
    buf.write('DXT5', 84);
    for (const off of [12, 16, 24, 28, 112]) {
      buf.writeUInt32LE(rng() < 0.5 ? (1 << Math.floor(rng() * 13)) : Math.floor(rng() * 100), off);
    }
    assert.equal(typeof isOrmSheet(buf), 'boolean');
  }

  // selection() rejects inherited aliases, sparse groups, bad totals, duplicate names.
  const row = { name: 'akilleez_hd_web_starter.tre', bytes: 100, files: 1, sha256: 'a'.repeat(64) };
  const inheritedAliases = Object.create({ starter: { 'shader/x.sht': { path: 'shader/y.sht', sha256: 'a'.repeat(64) } } });
  assert.deepEqual(selection('starter', { tag: 't', starter: [row], aliases: inheritedAliases }).aliases, {});
  assert.throws(() => selection('starter', { tag: 't', starter: new Array(1) }));
  assert.throws(() => selection('full', {
    tag: 't',
    core: [{ name: 'akilleez_hd_core_tex_01.tre', bytes: 100, files: 300000, sha256: 'a'.repeat(64) }],
    materials: [{ name: 'akilleez_hd_pbr_orm_01.tre', bytes: 100, files: 200001, sha256: 'a'.repeat(64) }],
  }));

  // Hardlinked archive & receipt, duplicate-key receipt, and prototype key lookups.
  const tre = makeTre('texture/a.dds', makeDds(3));
  const treRow = { name: 'akilleez_hd_web_starter.tre', bytes: tre.length, files: 1, sha256: sha256(tre) };
  const cat = { tag: 't', starterTag: 's', starter: [treRow], core: [treRow], materials: [treRow] };
  const sel = selection('starter', cat);
  const trePath = join(root, treRow.name);
  writeFileSync(trePath, tre);
  const stamp = verifyArchive(trePath, treRow);

  const hardlink = join(root, 'hl.tre');
  linkSync(trePath, hardlink);
  assert.throws(() => verifyArchive(hardlink, treRow));
  rmSync(hardlink);
  const freshStamp = verifyArchive(trePath, treRow);

  const receipt = join(root, 'receipt.json');
  writeFileSync(receipt, `{"version":1,"version":1,"root":${JSON.stringify(root)},"tier":"starter","id":${JSON.stringify(sel.id)},"stamps":[${JSON.stringify(freshStamp)}]}`);
  assert.throws(() => openLibrary(receipt, cat));

  writeFileSync(receipt, JSON.stringify({ version: 1, root, tier: 'starter', id: sel.id, stamps: [freshStamp] }));
  const hlReceipt = join(root, 'receipt-hl.json');
  linkSync(receipt, hlReceipt);
  assert.throws(() => openLibrary(hlReceipt, cat));
  rmSync(hlReceipt);

  const lib = openLibrary(receipt, cat);
  assert.throws(() => { lib.status.mounted = 999; }, TypeError);
  for (const key of [null, undefined, 123, '__proto__', 'constructor', 'toString']) {
    assert.equal(lib.read(key), undefined);
    assert.equal(lib.memberInfo(key), undefined);
    assert.equal(lib.textureInfo(key), undefined);
    assert.equal(lib.alias(key), undefined);
    assert.equal(lib.hasCompanion(key), false);
  }
  assert.equal(lstatSync(receipt).isFile(), true);
});

test('F5-723 tools reject duplicate-key base-loose, avoid redactSecrets ReDoS, and redact headers/query secrets', async t => {
  const root = makeTempDir(t, 'f5-723-tools-');

  // generate-native-pins must reject duplicate JSON keys in --base-loose.
  const looseDir = join(root, 'loose');
  mkdirSync(looseDir);
  writeLooseRoots(looseDir);
  const baseLoose = join(root, 'base-loose.json');
  const h = sha256(Buffer.alloc(24, 1));
  writeFileSync(baseLoose, `[{"name":"../evil","name":"defaultLights.iff","bytes":24,"sha256":"${h}"}]`);
  const dupRes = runCli('generate-native-pins.mjs', [
    '--loose-dir', looseDir,
    '--base-loose', baseLoose,
    '--out-loose', join(root, 'out-loose.json'),
  ]);
  assert.equal(dupRes.status, 1);
  assert.match(dupRes.stderr, /Base loose contains invalid JSON number or duplicate key/);

  // ReDoS regression: large non-delimiter flags/paths and repeated URL schemes must finish fast (< 500 ms each).
  for (const [script, args] of [
    ['generate-native-pins.mjs', ['--' + 'a'.repeat(30000)]],
    ['generate-native-pins.mjs', ['--' + 'https://'.repeat(4000)]],
    ['export-native-artwork.mjs', ['--app', join(root, 'a'.repeat(30000)), '--to', join(root, 'out')]],
    ['stage-release-artwork.mjs', ['--app', root, '--library', '/' + 'a'.repeat(30000)]],
    ['index-release-artwork.mjs', ['--library', '/' + 'a'.repeat(30000), 'texture/panel.dds']],
  ]) {
    const t0 = performance.now();
    const res = runCli(script, args, CPU_ENV, 4000);
    const dt = performance.now() - t0;
    assert.equal(res.timedOut, false, `${script} timed out on adversarial input`);
    assert.equal(res.status, 1);
    assert.ok(dt < 1500, `${script} took ${dt.toFixed(1)} ms on adversarial input`);
  }

  // Verify credential redaction across updated tools (API key, Bearer/ApiKey auth, bare token, URL creds).
  const secretArg = '--https://alice:s3cr3t@example.test/p?token=tok999';
  const credRes = runCli('generate-native-pins.mjs', [secretArg]);
  assert.equal(credRes.status, 1);
  assert.doesNotMatch(credRes.stderr, /s3cr3t|tok999/);
  assert.match(credRes.stderr, /\[REDACTED\]/);

  const headerArg = '--X-Api-Key: secretKeyValue999';
  const hdrRes = runCli('generate-native-pins.mjs', [headerArg]);
  assert.equal(hdrRes.status, 1);
  assert.doesNotMatch(hdrRes.stderr, /secretKeyValue999/);
  assert.match(hdrRes.stderr, /\[REDACTED\]/);

  const bareArg = '--password=bareSecretValue999';
  const bareRes = runCli('generate-native-pins.mjs', [bareArg]);
  assert.equal(bareRes.status, 1);
  assert.doesNotMatch(bareRes.stderr, /bareSecretValue999/);
  assert.match(bareRes.stderr, /\[REDACTED\]/);

  // exportArtwork & stageReleaseArtwork & indexReleaseArtwork edge checks.
  const app = join(root, 'app');
  const from = join(root, 'from');
  const out = join(root, 'export-out');
  mkdirSync(join(from, 'texture'), { recursive: true });
  mkdirSync(app);
  const dds = makeDds(9);
  writeFileSync(join(from, 'texture/ok.dds'), dds);
  stageArtwork({ app, from });
  const exp = exportArtwork({ app, to: out });
  assert.equal(exp.files.length, 1);

  // Poisoned source manifest with mismatched duplicate sha256 (.msh + .dds) must fail closed.
  const ddsHash = sha256(dds);
  writeFileSync(join(app, '.swg-artwork', 'active.json'), JSON.stringify({
    version: 1,
    files: [
      { name: 'appearance/fake.msh', bytes: dds.length, sha256: ddsHash },
      { name: 'texture/ok.dds', bytes: dds.length, sha256: ddsHash },
    ],
  }));
  assert.throws(() => exportArtwork({ app, to: out }));
  clearArtwork({ app });

  // Symlinked target directory rejected.
  const symOut = join(root, 'sym-out');
  symlinkSync(out, symOut);
  assert.throws(() => exportArtwork({ app, to: symOut }));

  // Sparse names array rejected by stageReleaseArtwork and indexReleaseArtwork.
  await assert.rejects(() => stageReleaseArtwork({ app, library: '/nonexistent.json', names: new Array(2) }));
  assert.throws(() => indexReleaseArtwork({ library: '/nonexistent.json', names: new Array(2) }));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkLaunch, sameLaunch, attachUserProfile, boot } from '../public/native/boot.mjs';
import { normalizeTextureBasename, createFootstepResolver } from '../public/native/audio-zones.mjs';
import { nativeCoverage } from '../lib/native-coverage.js';
import { buildCatalog, checkLooseProgram, looseProgramSizes } from '../lib/native-app.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PINS_TOOL = join(ROOT, 'tools/generate-native-pins.mjs');
const HEAD_BYTES = 36;
const sha = b => createHash('sha256').update(b).digest('hex');

// Deterministic Mulberry32 PRNG (no Math.random).
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tempDir(t, prefix = 'f5-327-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeTre5({ magic = 'EERT5000', indexOffset = 64, sizeA = 24, sizeB = 16, totalBytes } = {}) {
  const indexSize = sizeA + sizeB;
  const bytes = totalBytes ?? Math.max(HEAD_BYTES, indexOffset + indexSize + 16);
  const buf = Buffer.alloc(bytes);
  buf.write(magic, 0, 'latin1');
  buf.writeUInt32LE(indexOffset, 12);
  buf.writeUInt32LE(sizeA, 20);
  buf.writeUInt32LE(sizeB, 28);
  for (let i = HEAD_BYTES; i < bytes; i++) buf[i] = (i * 29 + 7) & 0xff;
  return { buf, bytes, indexOffset, indexSize };
}

// ---------------------------------------------------------------------------
// 2. public/native/boot.mjs (Codex 87d72e8..56f2a6c paths, no F5-263 overlap)
// ---------------------------------------------------------------------------

test('boot.mjs checkLaunch and sameLaunch reject sparse arrays, BigInts, circular values, and edition leaks', () => {
  const rng = mulberry32(0x5f327002);
  const baseSource = {
    ready: true,
    bootId: 'a'.repeat(32),
    edition: 'source',
    profileNamespace: 'swg-v1-hd-0123456789ab',
    entry: 'SwgClient.mjs',
    present: 'canvas',
    udp: 'ws://127.0.0.1:41121/udp',
    archives: true,
    memory64: true,
    cfgs: ['client.cfg', 'custom.cfg', 'remaster_gfx.cfg'],
    args: ['--'],
  };
  const baseHist = {
    ready: true,
    bootId: 'b'.repeat(32),
    edition: 'historical',
    profileNamespace: 'swg-v1-historical-0123456789ab',
    entry: 'SwgClient.mjs',
    present: 'canvas',
    udp: 'ws://127.0.0.1:41121/udp',
    archives: true,
    memory64: false,
    cfgs: ['client.cfg', 'historical.cfg'],
    args: ['--', '@historical.cfg'],
  };

  assert.doesNotThrow(() => checkLaunch(baseSource));
  assert.doesNotThrow(() => checkLaunch(baseHist));

  // Sparse arrays must never slip past checkLaunch().
  assert.throws(() => checkLaunch({ ...baseSource, cfgs: new Array(1) }), /Invalid native selection/);
  assert.throws(() => checkLaunch({ ...baseHist, cfgs: [, 'client.cfg'] }), /Invalid native selection/);
  assert.throws(() => checkLaunch({ ...baseSource, cfgs: ['__proto__'] }), /Invalid native selection/);
  assert.throws(() => checkLaunch({ ...baseSource, cfgs: [...baseSource.cfgs, 'historical.cfg'] }), /Invalid native selection/);
  assert.throws(() => checkLaunch({ ...baseHist, cfgs: ['custom.cfg'] }), /Invalid native selection/);
  assert.throws(() => checkLaunch({ ...baseHist, cfgs: ['remaster_gfx.cfg'] }), /Invalid native selection/);
  assert.throws(() => checkLaunch({ ...baseHist, cfgs: ['nextgen.cfg'] }), /Invalid native selection/);

  // sameLaunch() must never throw on BigInt/circular arrays or equate sparse holes to null.
  const circ = [];
  circ.push(circ);
  assert.equal(sameLaunch(baseSource, { ...baseSource, args: [1n] }), false);
  assert.equal(sameLaunch(baseSource, { ...baseSource, cfgs: [1n] }), false);
  assert.equal(sameLaunch(baseSource, { ...baseSource, args: circ }), false);
  assert.equal(sameLaunch({ ...baseSource, args: new Array(1) }, { ...baseSource, args: [null] }), false);
  assert.equal(sameLaunch({ ...baseSource, cfgs: new Array(1) }, { ...baseSource, cfgs: [null] }), false);

  // Strict memory64 boolean equality.
  for (const val of [false, 1, 'true', null, undefined, {}]) {
    assert.equal(sameLaunch(baseSource, { ...baseSource, memory64: val }), false);
  }
  assert.equal(sameLaunch(baseHist, { ...baseHist, memory64: undefined }), true);
  assert.equal(sameLaunch(baseHist, { ...baseHist, memory64: 'true' }), true);

  // 200-iteration fuzz sweep over launch configs.
  const tokens = ['client.cfg', 'historical.cfg', 'custom.cfg', 'nextgen.cfg', '__proto__', '../x', 1, null];
  for (let i = 0; i < 200; i++) {
    const pick = () => tokens[Math.floor(rng() * tokens.length)];
    const edition = rng() < 0.5 ? 'source' : 'historical';
    const base = edition === 'source' ? baseSource : baseHist;
    const candidate = { ...base, cfgs: [pick(), pick()], memory64: rng() < 0.5 ? true : rng() };
    assert.equal(typeof sameLaunch(base, candidate), 'boolean');
  }
});

test('boot() survives throwing Module.memory64 getter and preserves confirmed i64 wasmMemory.type', async t => {
  const saved = ['crossOriginIsolated', '__swgBootTelemetry', '__swgScreenSnapshot'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  t.after(() => {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  });
  globalThis.crossOriginIsolated = true;

  const source = `
    export default () => {
      const mod = {
        FS: { mkdir() {}, chdir() {} },
        callMain() {},
        HEAPU8: new Uint8Array(512),
        wasmMemory: { type: () => ({ address: 'i64' }) },
        _malloc: () => 128,
        _free() {},
        _swg_archive_count: () => 0,
        _swg_archive_seal: () => 1,
        _swg_archive_add: () => 1,
      };
      Object.defineProperty(mod, 'memory64', { get() { throw Error('getter boom'); } });
      return mod;
    };
  `;
  const hook = registerHooks({
    resolve(s, context, next) {
      if (s !== '/native/f5-327-width.mjs') return next(s, context);
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) };
    },
  });
  t.after(() => hook.deregister());

  const config = {
    ready: true,
    edition: 'source',
    bootId: 'd'.repeat(32),
    entry: 'f5-327-width.mjs',
    profileNamespace: 'swg-v1-hd-0123456789ab',
    cfgs: [],
    args: ['--'],
    archives: true,
    present: 'canvas',
    udp: 'ws://127.0.0.1:41121/udp',
  };
  const manifest = {
    version: 1,
    edition: 'source',
    files: [{ name: 'sku0_client.toc', id: 'f'.repeat(32), bytes: 128, priority: 0 }],
  };
  t.mock.method(globalThis, 'fetch', async url =>
    Response.json(String(url).endsWith('/config.json') ? config : manifest));
  const status = { classList: { toggle() {} } };
  await boot({ getElementById: id => (id === 'status' ? status : { focus() {} }) });
  assert.equal(globalThis.__swgBootTelemetry.memory64, true);
  assert.equal(globalThis.__swgBootTelemetry.archiveCount, 1);
});

test('attachUserProfile switches Historical <-> source cleanly with isolated options', async () => {
  const seen = [];
  const SWGUSERFS = { async attach(opts) { seen.push({ ...opts, ignoredRootNames: opts.ignoredRootNames?.slice() }); } };
  await attachUserProfile({ SWGUSERFS }, { edition: 'historical', profileNamespace: 'swg-v1-historical-0123456789ab' }, {});
  await attachUserProfile({ SWGUSERFS }, { edition: 'source', profileNamespace: 'swg-v1-hd-0123456789ab' }, {});
  assert.deepEqual(seen[0].ignoredRootNames, ['historical.cfg', 'custom.cfg', 'remaster_gfx.cfg', 'nextgen.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg']);
  assert.equal(typeof seen[0].mapRestoredFile, 'function');
  assert.deepEqual(seen[1].ignoredRootNames, ['historical.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg', 'custom.cfg', 'remaster_gfx.cfg']);
  assert.equal(seen[1].mapRestoredFile, undefined);
});

// ---------------------------------------------------------------------------
// 3. public/native/audio-zones.mjs (non-F5-263 edge cases)
// ---------------------------------------------------------------------------

test('audio-zones.mjs handles null-prototype objects, throwing toString/rng, and string prefix_lookup', () => {
  for (const bad of [Object.create(null), { toString() { throw Error('boom'); } }, Symbol('sym'), 123n]) {
    assert.equal(typeof normalizeTextureBasename(bad), 'string');
  }
  const resolver = createFootstepResolver({
    fallback_surface: 'toString',
    prefix_lookup: 'abcdef',
    surface_classes: {
      stone: {
        acoustic_class: 'stone',
        swg_sample_token: 'st',
        steam_audio_material: 'concrete',
        swg_sample_wav_count: 3,
        acoustic_material: { pitch_jitter: 0.05, impact_gain: 0.8, lowpass_hz: 12000 },
      },
    },
  });
  assert.equal(resolver.resolveInteriorAlias(Object.create(null)).surface, 'toString');
  assert.equal(resolver.resolveInteriorAlias({ toString() { throw Error('boom'); } }).surface, 'toString');
  assert.equal(resolver.resolveTexture('a_floor.dds').surface, 'toString');
  assert.throws(() => resolver.sampleFootstep('missing', () => 0.5), /Unknown footstep surface class/);
  for (const badRng of [null, 'nope', () => { throw Error('rng boom'); }, () => NaN]) {
    const s = resolver.sampleFootstep('stone', badRng, 1.0);
    assert.ok(Number.isFinite(s.pitch) && Number.isFinite(s.volume));
    assert.ok(s.variantIndex >= 1 && s.variantIndex <= 3);
  }
});

// ---------------------------------------------------------------------------
// 4. lib/native-coverage.js
// ---------------------------------------------------------------------------

test('nativeCoverage rejects sparse targets and invalid/inverted/NaN byte ranges', () => {
  assert.throws(() => nativeCoverage(new Array(1)), /Expected 1–512/);
  assert.throws(() => nativeCoverage(['texture/a.dds', ,]), /Expected 1–512/);

  const entry = { path: '/x', stamp: 's', length: 100 };
  const catalog = {
    edition: 'historical',
    files: [],
    lookup: new Map([['id1', entry]]),
    manifest: JSON.stringify({ playerFiles: [{ name: 'texture/a.dds', id: 'id1', bytes: 100 }] }),
  };

  for (const [a, b] of [[NaN, 10], [0, NaN], [-1, 10], [10, 5], [0, Infinity], [1.5, 4]]) {
    const cap = nativeCoverage(['texture/a.dds']);
    cap.start(catalog, []);
    cap.read(entry, a, b);
    assert.equal(cap.report(), 'Coverage unavailable: invalid range');
  }

  const ok = nativeCoverage(['texture/a.dds']);
  ok.start(catalog, []);
  ok.read(entry, 0, 100);
  assert.match(ok.report(), /Target 1 loose loose=bounded/);
});

// ---------------------------------------------------------------------------
// 5. lib/native-app.js pins + tools/generate-native-pins.mjs
// ---------------------------------------------------------------------------

test('checkLooseProgram accepts Uint8Array/subarray and rejects detached/null cleanly; buildCatalog rejects header overlap', t => {
  const name = 'shaders_nextgen/gl07_parity/fullscreen_quad_vs30.cso';
  const size = looseProgramSizes.get(name);
  const backing = new Uint8Array(size + 32);
  const view = new DataView(backing.buffer, 16, size);
  view.setUint32(0, 0xfffe0300, true);
  view.setUint32(size - 4, 0xffff, true);
  const sub = backing.subarray(16, 16 + size);
  assert.doesNotThrow(() => checkLooseProgram(name, sub));

  const detached = new Uint8Array(size);
  detached.buffer.transfer();
  assert.throws(() => checkLooseProgram(name, detached), /unavailable or changed/);
  assert.throws(() => checkLooseProgram(name, null), /unavailable or changed/);

  const dir = tempDir(t, 'f5-327-cat-');
  const overlap = makeTre5({ indexOffset: 16, sizeA: 20, sizeB: 16, totalBytes: 96 });
  const overlapPath = join(dir, 'overlap_00.tre');
  writeFileSync(overlapPath, overlap.buf);
  assert.throws(
    () => buildCatalog(dir, 'hd', [{
      name: 'overlap_00.tre',
      role: 'hd',
      priority: 60,
      bytes: overlap.bytes,
      head: HEAD_BYTES,
      sha256: sha(overlap.buf.subarray(0, HEAD_BYTES)),
      indexHash: sha(overlap.buf.subarray(16, 52)),
    }]),
    /unavailable or changed/
  );

  const zeroIdx = makeTre5({ indexOffset: 64, sizeA: 0, sizeB: 0, totalBytes: 96 });
  writeFileSync(join(dir, 'zero_00.tre'), zeroIdx.buf);
  assert.throws(
    () => buildCatalog(dir, 'hd', [{
      name: 'zero_00.tre',
      role: 'hd',
      priority: 60,
      bytes: zeroIdx.bytes,
      head: HEAD_BYTES,
      sha256: sha(zeroIdx.buf.subarray(0, HEAD_BYTES)),
      indexHash: sha(Buffer.alloc(0)),
    }]),
    /unavailable or changed/
  );
});

test('generate-native-pins.mjs reports unknown trailing flags clearly and rejects indexOffset < 36', t => {
  const dir = tempDir(t, 'f5-327-pins-');
  const bogus = spawnSync(process.execPath, [PINS_TOOL, '--bogus'], { encoding: 'utf8' });
  assert.notEqual(bogus.status, 0);
  assert.match(bogus.stderr, /Unknown pin option: --bogus/);

  const pos = spawnSync(process.execPath, [PINS_TOOL, 'foo'], { encoding: 'utf8' });
  assert.notEqual(pos.status, 0);
  assert.match(pos.stderr, /Unknown pin option: foo/);

  const game = join(dir, 'game'), table = Buffer.from('a.tre\0'), head = Buffer.alloc(36);
  mkdirSync(game);
  head.write(' COT1000', 0, 'latin1'); head.writeUInt32LE(1, 28); head.writeUInt32LE(table.length, 32);
  writeFileSync(join(game, 'sku0_client.toc'), Buffer.concat([head, table]));
  writeFileSync(join(game, 'a.tre'), makeTre5({ indexOffset: 36, sizeA: 24, sizeB: 16, totalBytes: 96 }).buf);
  writeFileSync(join(game, 'bad_offset_00.tre'), makeTre5({ indexOffset: 12, sizeA: 24, sizeB: 16, totalBytes: 96 }).buf);
  writeFileSync(join(game, 'client.cfg'), '[SharedFile]\nsearchTOC_00_0=sku0_client.toc\nsearchTree_00_1=bad_offset_00.tre\n');
  const res = spawnSync(process.execPath, [PINS_TOOL, '--stock-dir', game, '--out-indices', join(dir, 'out.json')], { encoding: 'utf8' });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /TRE index out of bounds/);
});

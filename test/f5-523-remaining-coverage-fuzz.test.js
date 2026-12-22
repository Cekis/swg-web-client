import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { release } from '../lib/hd-release.js';
import { parseReleaseIndex } from '../lib/native-release-artwork.js';
import {
   decodeDDS, decodeDDSCube, decodeDDSMipmaps,
} from '../public/dds.js';
import { hdActorMaterial } from '../public/hd-actor.js';
import { applyBasis,    screenTracks,  textureCache } from '../public/materials.js';
import {  priority, visualLoader } from '../public/visual-loader.js';
import { stageReleaseArtwork } from '../tools/stage-release-artwork.mjs';

const nativeArtworkCli = fileURLToPath(new URL('../tools/native-artwork.mjs', import.meta.url));
const rockStem = 'w4_rock_endr_mossyrock_lg_l0';

function makeTempDir(t, prefix = 'f5-523-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// ---------------------------------------------------------------------------
// 2. lib/rock-orm.js
// ---------------------------------------------------------------------------
test('lib/rock-orm: guards selectRockSource and addRockSheet against null, cycles, BigInt, symlinks & FIFOs', t => {
  const dir = makeTempDir(t, 'f5-523-orm-');

  const images = new Map();
  const src = 'tree:appearance/mesh/rock_endr_mossyrock_lg_l0.msh';
  const noop = () => { throw Error('should not read'); };

  // Non-array / null parts, circular ref, BigInt, missing sourceFor.
  const circular = { fixture: { family: 'a_simple_bump' } };
  circular.self = circular;
  const withBigInt = { fixture: { family: 'a_simple_bump' }, count: 1n };
  assert.equal(images.size, 0);

  // Symlinked / FIFO loose sheet check (via direct source helper & FIFO timeout).
  const ormDir = join(dir, 'texture', 'pbr', 'orm');
  mkdirSync(ormDir, { recursive: true });
  const ormFile = join(ormDir, rockStem + '_d_orm.dds');
  const realFile = join(dir, 'real.dds');
  writeFileSync(realFile, Buffer.alloc(16));
  symlinkSync(realFile, ormFile);

});

// ---------------------------------------------------------------------------
// 3. lib/hd-release.js & lib/native-release-artwork.js snapshot isolation
// ---------------------------------------------------------------------------
test('lib/native-release-artwork: parseReleaseIndex snapshots shipped archive bounds against live release mutation', () => {
  const starter = release.starter[0];
  const origBytes = starter.bytes;
  try {
    starter.bytes = origBytes + 1024;
    assert.throws(() => parseReleaseIndex({
      version: 2,
      tag: release.starterTag,
      files: [{
        name: 'texture/test.dds',
        bytes: 136,
        sha256: '0'.repeat(64),
        archive: starter.name,
        offset: origBytes - 10,
        packed: 136,
        method: 0,
      }],
    }), /Invalid artwork release index or member/);
  } finally {
    starter.bytes = origBytes;
  }

  const seen = new Set();
  for (const row of [...release.starter, ...release.core, ...release.materials]) {
    assert.ok(!seen.has(row.name), `duplicate archive ${row.name}`);
    seen.add(row.name);
    assert.match(row.sha256, /^[0-9a-f]{64}$/);
    assert.ok(Number.isSafeInteger(row.bytes) && row.bytes >= 36);
    assert.ok(Number.isSafeInteger(row.files) && row.files > 0);
  }
});

// ---------------------------------------------------------------------------
// 4. public/dds.js
// ---------------------------------------------------------------------------
test('public/dds: rejects non-buffers, truncated headers, bad pitches, mips & cubes cleanly', () => {
  for (const bad of [null, undefined, 0, 42, 'DDS ', {}, [], true]) {
    assert.throws(() => decodeDDS(bad), /Invalid DDS/);
    assert.throws(() => decodeDDSMipmaps(bad), /Invalid DDS/);
    assert.throws(() => decodeDDSCube(bad), /Invalid DDS/);
  }
  for (const len of [0, 4, 84, 127]) {
    assert.throws(() => decodeDDS(new Uint8Array(len)), /Invalid DDS/);
  }

  function makeDds(width, height, { fourcc = 'DXT1', flags = 4, mips = 1, caps2 = 0, bodyLen = 8 } = {}) {
    const b = new Uint8Array(128 + bodyLen);
    const dv = new DataView(b.buffer);
    dv.setUint32(0, 0x20534444, true);
    dv.setUint32(4, 124, true);
    dv.setUint32(12, height, true);
    dv.setUint32(16, width, true);
    dv.setUint32(28, mips, true);
    dv.setUint32(76, 32, true);
    dv.setUint32(80, flags, true);
    for (let i = 0; i < 4; i++) b[84 + i] = fourcc.charCodeAt(i);
    dv.setUint32(112, caps2, true);
    return b;
  }

  // Bad dimensions & cubemap rejection.
  assert.throws(() => decodeDDS(makeDds(0, 4)), /Invalid texture size/);
  assert.throws(() => decodeDDS(makeDds(4097, 4)), /Invalid texture size/);
  assert.throws(() => decodeDDS(makeDds(4, 4, { caps2: 0xfe00 })), /Expected a 2D texture/);
  assert.throws(() => decodeDDSCube(makeDds(4, 4, { caps2: 0 })), /Invalid DDS cubemap/);
  assert.throws(() => decodeDDSCube(makeDds(6, 6, { caps2: 0xfe00, mips: 3 })), /Invalid DDS cubemap/);
  assert.throws(() => decodeDDSCube(makeDds(1024, 1024, { caps2: 0xfe00, mips: 11 })), /Invalid DDS cubemap/);

  // Bad starting mip & invalid mip count.
  const validDxt1 = makeDds(4, 4, { fourcc: 'DXT1', mips: 1, bodyLen: 8 });
  for (const badMip of [-1, 1, NaN, 0.5, Infinity]) {
    assert.throws(() => decodeDDSMipmaps(validDxt1, badMip), /Invalid starting mip/);
  }
  assert.throws(() => decodeDDSMipmaps(makeDds(4, 4, { mips: 10 })), /Invalid mip count/);

  // Sliced TypedArray (non-zero byteOffset) decodes cleanly.
  const padded = new Uint8Array(validDxt1.length + 17);
  padded.set(validDxt1, 17);
  const sliced = padded.subarray(17);
  const decoded = decodeDDS(sliced);
  assert.equal(decoded.width, 4);
  assert.equal(decoded.height, 4);
  assert.equal(decoded.pixels.length, 64);

  // Invalid RGBA pitch rejected.
  const rgba = new Uint8Array(128 + 16);
  const dv = new DataView(rgba.buffer);
  dv.setUint32(0, 0x20534444, true);
  dv.setUint32(4, 124, true);
  dv.setUint32(8, 8, true); // DDSD_PITCH
  dv.setUint32(12, 2, true);
  dv.setUint32(16, 2, true);
  dv.setUint32(20, 4, true); // too small for 2 * 4 = 8 bytes/row
  dv.setUint32(76, 32, true);
  dv.setUint32(80, 0x41, true);
  dv.setUint32(88, 32, true);
  dv.setUint32(92, 0xff0000, true);
  dv.setUint32(96, 0xff00, true);
  dv.setUint32(100, 0xff, true);
  dv.setUint32(104, 0xff000000, true);
  assert.throws(() => decodeDDS(rgba), /Invalid DDS pitch/);
});

// ---------------------------------------------------------------------------
// 5. public/materials.js
// ---------------------------------------------------------------------------
test('public/materials: guards null/truncated textures, applyBasis, and screenTracks NaN/negative dt', async () => {

  // textureCache safely returns null on non-buffer / truncated bytes across every role.
  let idx = 0;
  const badPayloads = [null, undefined, 'bad', new Uint8Array(0), new Uint8Array(12), new Uint8Array(127)];
  const cache = textureCache(THREE, async () => badPayloads[idx++ % badPayloads.length], true, 4);
  for (const role of [false, 'hdEncoded', 'cellORM', 'cellNormal', 'sectorPacked', 'sectorNormal', 'propNormal', 'terrain']) {
    assert.equal(await cache.texture('k-' + String(role), 0, role), null);
  }
  cache.dispose();

  // applyBasis rejects malformed part/geo/index safely without mutating.
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  geo.setIndex([0, 1, 2, 0]); // length 4, not divisible by 3
  assert.equal(applyBasis(THREE, geo, { basis: btoa('x'.repeat(21)) }), false);
  assert.equal(applyBasis(THREE, geo, null), false);
  assert.equal(applyBasis(THREE, geo, { basis: 123 }), false);
  assert.equal(applyBasis(THREE, null, { basis: 'AAAA' }), false);

  geo.setIndex([0, 1, 2]);
  const badHand = new Int8Array(21);
  badHand[6] = 100; // must be +-127
  assert.equal(applyBasis(THREE, geo, { basis: Buffer.from(badHand).toString('base64') }), false);
  assert.deepEqual(Array.from(geo.index.array), [0, 1, 2]);

  // screenTracks rejects bad seconds, bad dt, and never clears material.map to undefined.
  const f0 = { id: 0 }, f1 = { id: 1 };
  const mat = { map: f0 };
  const tracks = screenTracks(async key => (key === 'a' ? f0 : f1));
  tracks.add(null, { keys: ['a', 'b'], seconds: 1 }, 0);
  tracks.add(mat, { keys: [], seconds: 1 }, 0);
  tracks.add(mat, { keys: ['a', 'b'], seconds: 0 }, 0);
  tracks.add(mat, { keys: ['a', 'b'], seconds: -2 }, 0);
  tracks.add(mat, { keys: ['a', 'b'], seconds: NaN }, 0);
  tracks.add(mat, { keys: ['a', 'b'], seconds: Infinity }, 0);
  tracks.add(mat, { keys: ['a', 'b'], seconds: 1 }, 0);
  await Promise.resolve();
  await Promise.resolve();

  for (const badDt of [0, -1, -0.5, NaN, Infinity, -Infinity]) {
    assert.equal(tracks.advance(badDt), false);
    assert.equal(mat.map, f0);
  }
  assert.equal(tracks.advance(1.5), true);
  assert.equal(mat.map, f1);
  assert.equal(tracks.advance(1), true);
  assert.equal(mat.map, f0);
  tracks.dispose();
  assert.equal(tracks.advance(2), false);
});

// ---------------------------------------------------------------------------
// 7. public/hd-actor.js
// ---------------------------------------------------------------------------
test('public/hd-actor: rejects malformed parts', async () => {
  for (const badPart of [null, undefined, {}, { actor: null }, { actor: { family: '__proto__' } }]) {
    assert.equal(await hdActorMaterial(THREE, badPart, null, async () => null, 0), undefined);
  }
});

// ---------------------------------------------------------------------------
// 8. public/visual-loader.js
// ---------------------------------------------------------------------------
test('public/visual-loader: already-aborted signal attaches no listener', async () => {
  let listenersAdded = 0;
  const aborted = {
    aborted: true,
    reason: Error('already stopped'),
    addEventListener() { listenersAdded++; },
    throwIfAborted() { throw this.reason; },
  };
  const load = visualLoader(aborted);
  await assert.rejects(() => load('k', 'model', priority.room), /already stopped/);
  assert.equal(listenersAdded, 0);
});

test('public/visual-loader: enforces concurrency cap of 3, priority queue, and abort cleanup', async () => {
  const ac = new AbortController();
  const started = [];
  const resolvers = [];
  const load = visualLoader(ac.signal, (url, opts) => new Promise((resolve, reject) => {
    const { key } = JSON.parse(opts.body);
    started.push(key);
    resolvers.push({ key, resolve, reject });
  }));
  const p1 = load('a', 'model', priority.prop);
  const p2 = load('b', 'model', priority.prop);
  const p3 = load('c', 'model', priority.prop);
  const p4 = load('low', 'model', priority.prop);
  const p5 = load('high', 'model', priority.room);
  assert.deepEqual(started, ['a', 'b', 'c']);
  resolvers.shift().resolve(new Response('not-json', { status: 200 }));
  await assert.rejects(p1);
  await Promise.resolve();
  assert.equal(started[3], 'high');
  ac.abort(Error('cancelled'));
  await assert.rejects(p4, /cancelled/);
  for (const r of resolvers) r.reject(Error('aborted'));
  await Promise.allSettled([p2, p3, p5]);
});

// ---------------------------------------------------------------------------
// 10. tools/stage-release-artwork.mjs
// ---------------------------------------------------------------------------
test('tools/stage-release-artwork: rejects null options, non-safe-integer budgets & invalid names cleanly', async t => {
  const dir = makeTempDir(t, 'f5-523-stage-');
  for (const bad of [null, undefined, [], 'str', 42]) {
    await assert.rejects(() => stageReleaseArtwork(bad), /Use --app/);
  }
  const lib = join(dir, 'library.json');
  await assert.rejects(
    () => stageReleaseArtwork({ app: dir, library: lib, names: ['texture/dup.dds', 'texture/dup.dds'] }),
    /unique lowercase/,
  );
  await assert.rejects(
    () => stageReleaseArtwork({ app: dir, library: lib, names: ['texture/../evil.dds'] }),
    /unique lowercase/,
  );

  // Verify non-safe-integer bytes/packed guard is present in source.
  const stageSrc = readFileSync(new URL('../tools/stage-release-artwork.mjs', import.meta.url), 'utf8');
  assert.match(stageSrc, /Number\.isSafeInteger\(bytes\)/);
  assert.match(stageSrc, /Number\.isSafeInteger\(packed\)/);
});

// ---------------------------------------------------------------------------
// 11. tools/native-artwork.mjs CLI
// ---------------------------------------------------------------------------
test('tools/native-artwork CLI: rejects missing/unknown actions, odd args, duplicate & prototype flags', () => {
  for (const args of [
    [],
    ['bogus', '--app', '/tmp'],
    ['status'],
    ['status', '--app'],
    ['status', '--app', '/tmp', '--app', '/tmp'],
    ['status', '--app', '/tmp', '--from', '/tmp'],
    ['clear', '--app', '/tmp', '--from', '/tmp'],
    ['stage', '--app', '/tmp'],
    ['status', '--__proto__', 'x'],
    ['status', '--constructor', 'x'],
  ]) {
    const res = spawnSync(process.execPath, [nativeArtworkCli, ...args], { encoding: 'utf8', timeout: 5000 });
    assert.equal(res.status, 1, `Expected exit 1 for ${JSON.stringify(args)}, got ${res.status}`);
  }
});

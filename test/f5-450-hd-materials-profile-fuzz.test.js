import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createNativeApp } from '../lib/native-app.js';
import { ENVIRONMENT_TAIL, environmentPreset, environmentProfiles } from '../lib/native-environment.js';
import { boot } from '../public/native/boot.mjs';

const TERRAIN_NAMES = [
  'ClientTerrain', 'distanceFogPercent', 'outdoorSkyFillPercent', 'outdoorKeySeparationPercent',
  'materialRepeat', 'keepMaterialVariants', 'terrainFanNormals', 'cloudHorizon', 'terrainHexBlend',
  'terrainLandscape', 'terrainFlightResponse', 'terrainReliefFilter', 'terrainDetailContinuity',
  'terrainPreserveVariance', 'NextGen/Renderer', 'anisotropyLevel',
  'NextGen/Materials', 'groundIrradiance', 'groundFilter', 'groundFilterMode',
];
const MATERIAL_KEYS = [
  'remasterBump', 'remasterBrdf', 'remasterLighting', 'sceneRadiance',
  'farProgramLighting', 'leafTransmission', 'leafContinuity', 'surfaceResponse',
  'canopyLighting', 'leafProjectedLobe', 'stockMaterialFeatures', 'mipRoughness',
  'surfaceMaskFiltering', 'masonryIrradiance', 'masonryFilter', 'masonryInteriors',
  'windowIrradiance', 'signedMasonrySky', 'masonryRelief', 'masonryLedgeGuard',
  'masonryDistrictTrim', 'masonryDistricts', 'lampEmissionShoulder',
];
const TERRAIN_SHADER = 'vec2 tileOffset(uv) {}\nvec4 terrainValue(uv) {}';
const MATERIAL_SHADER_PARTS = [
  'float surfaceRoughness(', 'vec3 surfaceSpecular(', 'AK_MASONRY_IRRADIANCE',
  'AK_SCENE_RADIANCE', 'AK_MIP_ROUGHNESS', 'defined(AK_LEAF_CONTINUITY)',
];
const MATERIAL_SHADER = MATERIAL_SHADER_PARTS.join(' ');
const PRESET_MOCK = '[ClientTerrain]\nmaterialRepeat=1\n[NextGen/Renderer]\nanisotropyLevel=16\n';
const SUFFIX = MATERIAL_KEYS.map(k => k + '=1\n').join('');
const FULL_MOCK = PRESET_MOCK + SUFFIX;

const makeTail = (parts = [...TERRAIN_NAMES, TERRAIN_SHADER, ...MATERIAL_KEYS, MATERIAL_SHADER, '']) =>
  Buffer.from(parts.join('\0'));

function makeWasm(flags = 7, extra = makeTail()) {
  const header = [0, 97, 115, 109, 1, 0, 0, 0];
  const memory = [3, ...Buffer.from('env'), 6, ...Buffer.from('memory'), 2, flags, 1, 8];
  const size = extra.length + 1;
  assert.ok(size >= 128 && size < 16384);
  return Buffer.from([...header, 2, memory.length + 1, 1, ...memory, 0, (size & 127) | 128, size >> 7, 0, ...extra]);
}

function makeGateway(t, { appFactory = createNativeApp, stockOnly = false, hdPriority = 1, flags = 7, extra, entry = 'SwgClient.mjs' } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'f5-450-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const wasm = join(folder, 'SwgClient.wasm');
  writeFileSync(join(folder, entry), '');
  if (entry !== 'SwgClient.mjs') writeFileSync(join(folder, 'SwgClient.mjs'), '');
  writeFileSync(wasm, makeWasm(flags, extra));
  for (const name of ['terrain.cfg', 'materials.cfg', 'hd_environment.cfg']) {
    writeFileSync(join(folder, name), '[NextGen/Materials]\nforeignPoison=1\n');
  }
  writeFileSync(join(folder, 'client.cfg'), '[SharedFile]\nsearchTree_00_0=stock.tre\n');
  const file = Buffer.alloc(64);
  const pins = (stockOnly ? [{ role: 'stock', priority: 0 }] : [
    { role: 'stock', priority: 0 },
    { role: 'hd', priority: hdPriority },
  ]).map(({ role, priority }) => {
    const name = role + '.tre';
    writeFileSync(join(folder, name), file);
    return {
      name,
      role,
      priority,
      bytes: file.length,
      head: file.length,
      sha256: createHash('sha256').update(file).digest('hex'),
    };
  });
  const state = { ready: true, edition: 'hd', folder };
  const route = appFactory({ appDir: folder, game: { status: async () => state }, entry, pins: JSON.stringify(pins) });
  async function request(path, { method = 'GET', id, headers: extraHeaders = {} } = {}) {
    const headers = {
      host: '127.0.0.1:41122',
      'x-swg-archive': 'range-v1',
      ...(id !== undefined ? { 'x-swg-boot': id } : {}),
      ...extraHeaders,
    };
    const req = {
      method,
      headers,
      url: '/native/' + path,
      socket: { localPort: 41122, remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' },
    };
    const response = { headers: {} };
    await route(req, {
      writeHead(status, hdrs) {
        response.status = status;
        response.headers = hdrs ?? {};
      },
      end(body) {
        response.body = body === undefined ? '' : String(body);
      },
    });
    return response;
  }
  const launch = async () => JSON.parse((await request('config.json')).body);
  return { folder, wasm, state, request, launch };
}

test('F5-450-1: decoy earlier shader strings do not hide complete terrain or material programs', () => {
  const withDecoys = makeTail([
    ...TERRAIN_NAMES,
    'vec2 tileOffset(decoy) /* unrelated helper */',
    TERRAIN_SHADER,
    ...MATERIAL_KEYS,
    'float surfaceRoughness(decoy) /* unrelated stub */',
    'float surfaceRoughness(stub2) AK_SCENE_RADIANCE',
    MATERIAL_SHADER,
    '',
  ]);
  const profiles = environmentProfiles(withDecoys);
  assert.equal(profiles.terrain, environmentPreset(makeTail([...TERRAIN_NAMES, TERRAIN_SHADER, ''])));
  assert.ok(profiles.materials);
  assert.equal(profiles.materials, profiles.terrain + SUFFIX);
  assert.ok(Buffer.byteLength(profiles.materials) <= 1024);

  // Many decoy stubs must still stay fast and reject if no complete shader exists
  const manyDecoys = makeTail([
    ...TERRAIN_NAMES,
    ...Array.from({ length: 500 }, () => 'vec2 tileOffset(x)'),
    TERRAIN_SHADER,
    ...MATERIAL_KEYS,
    ...Array.from({ length: 500 }, () => 'float surfaceRoughness(x)'),
    '',
  ]);
  const onlyTerrain = environmentProfiles(manyDecoys);
  assert.ok(onlyTerrain.terrain);
  assert.equal(onlyTerrain.materials, null);

  // Decoy material shader alone must not prevent matching the real shader below it
  const decoyMatOnly = makeTail([
    ...TERRAIN_NAMES,
    TERRAIN_SHADER,
    ...MATERIAL_KEYS,
    'float surfaceRoughness(stub) AK_MASONRY_IRRADIANCE',
    MATERIAL_SHADER,
    '',
  ]);
  assert.ok(environmentProfiles(decoyMatOnly).materials);
});

test('F5-450-2: environmentPreset and environmentProfiles fail closed on malformed, plain Uint8Array, detached, and oversized inputs', () => {
  const valid = makeTail();
  const ab = new ArrayBuffer(valid.length);
  const detached = Buffer.from(ab);
  detached.set(valid);
  structuredClone(ab, { transfer: [ab] });

  const badInputs = [
    null, undefined, 0, 'string', {}, [], Object.create(null),
    { length: valid.length, includes: () => true, indexOf: () => 0, lastIndexOf: () => 0, subarray: () => valid },
    new Uint8Array(valid),
    detached,
    Buffer.alloc(0),
    Buffer.concat([Buffer.alloc(ENVIRONMENT_TAIL - valid.length + 1), valid]),
    makeTail([...TERRAIN_NAMES, TERRAIN_SHADER, ...MATERIAL_KEYS, MATERIAL_SHADER]), // unterminated
  ];
  for (const bad of badInputs) {
    const out = environmentProfiles(bad);
    if (bad === badInputs.at(-1)) {
      assert.ok(out.terrain);
      assert.equal(out.materials, null);
    } else {
      assert.deepEqual(out, { terrain: null, materials: null });
    }
  }

  // Non-zero byteOffset Buffer view at exact ENVIRONMENT_TAIL limit works
  const exact = Buffer.concat([Buffer.alloc(ENVIRONMENT_TAIL - valid.length), valid]);
  const padded = Buffer.concat([Buffer.from('float surfaceRoughness(prefix\0'), exact, Buffer.from('\0tail')]);
  const view = padded.subarray(30, 30 + exact.length);
  assert.equal(view.byteOffset, 30);
  assert.equal(view.length, ENVIRONMENT_TAIL);
  assert.ok(environmentProfiles(view).materials);

  // Scattered material shader markers across null boundaries still fail closed
  const scattered = makeTail([...TERRAIN_NAMES, TERRAIN_SHADER, ...MATERIAL_KEYS, ...MATERIAL_SHADER_PARTS, '']);
  assert.ok(environmentProfiles(scattered).terrain);
  assert.equal(environmentProfiles(scattered).materials, null);
});

test('F5-450-3: transient wasm read failure must not poison launch.environment for the rest of the bootId', async t => {
  let failOnce = false;
  let openCalls = 0;
  const modDir = mkdtempSync(join(tmpdir(), 'f5-450-mod-'));
  t.after(() => rmSync(modDir, { recursive: true, force: true }));
  const tmpApp = join(modDir, 'native-app-f5-450.mjs');
  const hook = registerHooks({
    resolve(specifier, ctx, next) {
      if (specifier === 'node:fs/promises' && ctx.parentURL?.includes('native-app-f5-450.mjs')) {
        return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(`
          import * as real from 'node:fs/promises';
          export const lstat = real.lstat;
          export const realpath = real.realpath;
          export async function open(...args) {
            if (globalThis.__f5450FailOpen?.()) {
              throw Object.assign(new Error('transient EMFILE'), { code: 'EMFILE' });
            }
            return real.open(...args);
          }
        `) };
      }
      return next(specifier, ctx);
    },
  });
  t.after(() => hook.deregister());

  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../lib/native-app.js', import.meta.url), 'utf8')
    .replaceAll("'./", `'${new URL('../lib/', import.meta.url).href}`)
    .replaceAll("'../public/", `'${new URL('../public/', import.meta.url).href}`);
  writeFileSync(tmpApp, src);
  const { createNativeApp: patchedFactory } = await import(new URL('file://' + tmpApp).href);

  globalThis.__f5450FailOpen = () => {
    openCalls++;
    if (failOnce) { failOnce = false; return true; }
    return false;
  };
  t.after(() => { delete globalThis.__f5450FailOpen; });

  const g = makeGateway(t, { appFactory: patchedFactory });
  const { bootId } = await g.launch();
  assert.match(bootId, /^[0-9a-f]{32}$/);
  assert.equal((await g.request('archive/manifest', { id: bootId })).status, 200);

  const beforeCalls = openCalls;
  failOnce = true;
  const first = await g.request('terrain.cfg', { id: bootId });
  assert.equal(first.status, 409);
  assert.equal(openCalls, beforeCalls + 1, 'transient failure must trigger on terrain.cfg read');

  // Subsequent request on the same intact bootId must recover and succeed
  const second = await g.request('terrain.cfg', { id: bootId });
  assert.equal(second.status, 200);
  assert.equal(openCalls, beforeCalls + 2, 'subsequent request must retry after transient failure');
  assert.equal(second.headers['X-SWG-Materials'], '1');
  const third = await g.request('materials.cfg', { id: bootId });
  assert.equal(third.status, 200);
  assert.equal(openCalls, beforeCalls + 2, 'successful probe stays cached for the launch');
  assert.equal(third.headers['X-SWG-Materials'], '1');
});

test('F5-450-4: gateway isolates Historical, unmounted HD pins, custom entry, symlinks, methods, and case/path variants', async t => {
  // Unmounted HD archive (priority: null) must return 404
  const unmounted = makeGateway(t, { hdPriority: null });
  const uBoot = (await unmounted.launch()).bootId;
  assert.equal((await unmounted.request('archive/manifest', { id: uBoot })).status, 200);
  assert.equal((await unmounted.request('terrain.cfg', { id: uBoot })).status, 404);
  assert.equal((await unmounted.request('materials.cfg', { id: uBoot })).status, 404);

  // Custom entry must never advertise memory64 or materials
  const custom = makeGateway(t, { entry: 'AltClient.mjs' });
  const cBoot = (await custom.launch()).bootId;
  assert.equal((await custom.request('archive/manifest', { id: cBoot })).status, 200);
  assert.equal((await custom.request('terrain.cfg', { id: cBoot })).status, 404);
  assert.equal((await custom.request('materials.cfg', { id: cBoot })).status, 404);

  // Standard HD gateway checks
  const g = makeGateway(t);
  const { bootId } = await g.launch();
  assert.equal((await g.request('archive/manifest', { id: bootId })).status, 200);
  for (const badPath of [
    'cfg/terrain.cfg', 'cfg/materials.cfg', 'cfg/TERRAIN.CFG', 'cfg/MATERIALS.CFG',
    'cfg/hd_environment.cfg', 'cfg/HD_ENVIRONMENT.CFG',
    'TERRAIN.CFG', 'MATERIALS.CFG', './materials.cfg', 'materials.cfg%20',
  ]) {
    assert.equal((await g.request(badPath, { id: bootId })).status, 404, badPath);
  }
  assert.equal((await g.request('materials.cfg', { method: 'POST', id: bootId })).status, 405);
  assert.equal((await g.request('materials.cfg', { id: bootId, headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await g.request('materials.cfg', { id: bootId, headers: { host: 'evil.example:41122' } })).status, 403);
  assert.equal((await g.request('materials.cfg', { id: [bootId, bootId] })).status, 409);

  // Range header on materials.cfg does not yield partial 206
  const full = await g.request('materials.cfg', { id: bootId, headers: { range: 'bytes=0-10' } });
  assert.equal(full.status, 200);
  assert.equal(full.headers['X-SWG-Materials'], '1');
  assert.equal(full.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(full.headers['Cache-Control'], 'private, no-store');

  // Symlink replacing SwgClient.wasm yields 409
  const decoy = join(g.folder, 'other.wasm');
  writeFileSync(decoy, makeWasm());
  rmSync(g.wasm);
  symlinkSync(decoy, g.wasm);
  assert.equal((await g.request('materials.cfg', { id: bootId })).status, 409);

  // Switching to historical invalidates bootId and returns 404 for new bootId
  g.state.edition = 'historical';
  const hBoot = (await g.launch()).bootId;
  assert.equal((await g.request('archive/manifest', { id: hBoot })).status, 200);
  assert.equal((await g.request('terrain.cfg', { id: hBoot })).status, 404);
  assert.equal((await g.request('materials.cfg', { id: hBoot })).status, 404);
});

test('F5-450-5: boot.mjs enforces status 200, bounded streaming read, NUL rejection, stale note reset, and showModal cleanup', async t => {
  const saved = ['crossOriginIsolated', '__swgBootTelemetry', '__swgScreenSnapshot', '__f5450Module']
    .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  globalThis.crossOriginIsolated = true;
  const hook = registerHooks({ resolve(s, ctx, next) {
    if (s !== '/native/f5-450-test.mjs') return next(s, ctx);
    return { shortCircuit: true, url: 'data:text/javascript,export default () => globalThis.__f5450Module' };
  } });
  t.after(() => hook.deregister());

  let terrainResp, materialsResp, choice = 'materials', throwModal = false;
  let lastNote = 'STALE ERROR FROM PRIOR ATTEMPT';
  let removedClose = 0;
  let lastControls;
  t.mock.method(globalThis, 'fetch', async url => {
    const name = url.slice('/native/'.length);
    if (name === 'config.json') {
      return Response.json({
        ready: true, edition: 'hd', memory64: true, bootId: 'c'.repeat(32),
        entry: 'f5-450-test.mjs', profileNamespace: 'swg-v1-hd-123456789abc',
        cfgs: [], args: ['--', '@custom.cfg', '@remaster_gfx.cfg'],
        archives: true, present: 'canvas', udp: 'ws://127.0.0.1:41122/udp',
      });
    }
    if (name === 'archive/manifest') {
      return Response.json({ version: 1, edition: 'hd', files: [
        { name: 'sku0_client.toc', id: 'd'.repeat(32), bytes: 48, priority: 0 },
      ] });
    }
    if (name === 'terrain.cfg') return terrainResp();
    if (name === 'materials.cfg') return materialsResp();
    throw Error('unexpected fetch ' + name);
  });

  async function runBoot() {
    globalThis.__f5450Module = {
      FS: { mkdir() {}, chdir() {}, writeFile(name, data) { this.files.set(name, data); },
        readFile(name) { return this.files.get(name); }, files: new Map() },
      callMain() {},
      HEAPU8: new Uint8Array(512), _malloc: () => 64, _free() {},
      _swg_archive_count: () => 0, _swg_archive_seal: () => 1, _swg_archive_add: () => 1,
    };
    const controls = {
      status: { classList: { toggle() {} } },
      'graphics-note': { textContent: lastNote },
      'terrain-current': {},
      'terrain-hd': {},
      'materials-hd': {},
      graphics: {
        addEventListener(name, fn) { if (name === 'close') this.finish = fn; },
        removeEventListener(name, fn) { if (name === 'close' && this.finish === fn) { removedClose++; this.finish = null; } },
        showModal() {
          if (throwModal) throw Error('modal already open');
          if (choice === 'materials') controls['materials-hd'].onclick();
          else controls['terrain-hd'].onclick();
        },
        close(value) { this.returnValue = value; this.finish(); },
      },
    };
    lastControls = controls;
    await boot({ location: { hash: '#graphics' }, getElementById: id => controls[id] ?? { focus() {} } });
    return controls;
  }

  // 1. Streaming oversized terrain.cfg aborts before reading unbounded chunks
  let terrainChunksRead = 0;
  let terrainCancelled = false;
  terrainResp = () => new Response(new ReadableStream({
    pull(controller) {
      terrainChunksRead++;
      if (terrainChunksRead > 50) { controller.close(); return; }
      const backing = new Uint8Array(400);
      controller.enqueue(backing.subarray(50, 350)); // 300-byte non-zero byteOffset view
    },
    cancel() { terrainCancelled = true; },
  }), { headers: { 'X-SWG-Materials': '1' } });
  await assert.rejects(runBoot(), /Invalid native terrain profile/i);
  assert.equal(terrainCancelled, true, 'oversized terrain stream must be cancelled');
  assert.ok(terrainChunksRead <= 5, 'must stop reading promptly once 1024 bytes exceeded');

  // 2. Oversized Content-Length header on terrain.cfg rejected before reading body
  let bodyPulled = false;
  terrainResp = () => new Response(new ReadableStream({
    pull() { bodyPulled = true; },
  }, { highWaterMark: 0 }), { headers: { 'X-SWG-Materials': '1', 'Content-Length': '4096' } });
  await assert.rejects(runBoot(), /Invalid native terrain profile/i);
  assert.equal(bodyPulled, false, 'must reject oversized Content-Length before reading body');

  // 3. Non-200 2xx status (206 Partial Content) rejected for terrain.cfg and materials.cfg
  terrainResp = () => new Response(PRESET_MOCK, { status: 206, headers: { 'X-SWG-Materials': '1' } });
  await assert.rejects(runBoot(), /Cannot confirm the current terrain profile/i);

  terrainResp = () => new Response(PRESET_MOCK, { status: 200, headers: { 'X-SWG-Materials': '1' } });
  materialsResp = () => new Response(FULL_MOCK, { status: 206, headers: { 'X-SWG-Materials': '1' } });
  await assert.rejects(runBoot(), /Cannot confirm the current HD materials profile/i);

  // 4. NUL byte in terrain.cfg rejected
  terrainResp = () => new Response(PRESET_MOCK + '\0evil=1\n', { status: 200, headers: { 'X-SWG-Materials': '1' } });
  await assert.rejects(runBoot(), /Invalid native terrain profile/i);

  // 5. Streaming oversized materials.cfg cancels promptly
  let matChunks = 0;
  let matCancelled = false;
  terrainResp = () => new Response(PRESET_MOCK, { status: 200, headers: { 'X-SWG-Materials': '1' } });
  materialsResp = () => new Response(new ReadableStream({
    pull(controller) {
      matChunks++;
      if (matChunks === 1) controller.enqueue(new TextEncoder().encode(FULL_MOCK));
      else controller.enqueue(new Uint8Array(512).fill(65));
    },
    cancel() { matCancelled = true; },
  }), { headers: { 'X-SWG-Materials': '1' } });
  await assert.rejects(runBoot(), /Invalid native materials profile/i);
  assert.equal(matCancelled, true, 'oversized materials stream must be cancelled');

  // 6. Stale graphics-note text is reset when preset && supported
  choice = 'terrain';
  terrainResp = () => new Response(PRESET_MOCK, { status: 200, headers: { 'X-SWG-Materials': '1' } });
  const ctrls = await runBoot();
  assert.ok(!ctrls['graphics-note'].textContent.includes('STALE ERROR'), 'stale note must be cleared');

  // 7. showModal() throwing cleans up onclick handlers and close listener
  throwModal = true;
  removedClose = 0;
  await assert.rejects(runBoot(), /modal already open/);
  assert.equal(lastControls['terrain-current'].onclick, null);
  assert.equal(lastControls['terrain-hd'].onclick, null);
  assert.equal(lastControls['materials-hd'].onclick, null);
  assert.equal(removedClose, 1);
});

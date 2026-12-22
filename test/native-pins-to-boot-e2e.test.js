import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gateway } from '../server.js';
import { attachArchiveCache, importArchives } from '../public/native/opfs-import.mjs';
import { MAX_RANGE, looseRootSizes, parsePins, validateLoose } from '../lib/native-app.js';
import { bindArchives, hasArchiveExports } from '../public/native/boot.mjs';

const PIN_TOOL = fileURLToPath(new URL('../tools/generate-native-pins.mjs', import.meta.url));
const HEAD_BYTES = 36;
const sha256 = buf => createHash('sha256').update(buf).digest('hex');

const UDP_STAT_KEYS = [
  'activeSessions',
  'bytesIn',
  'bytesOut',
  'droppedPackets',
  'packetsIn',
  'packetsOut',
  'rejectedOrigins',
];

const ZERO_UDP_STATS = {
  activeSessions: 0,
  packetsIn: 0,
  packetsOut: 0,
  bytesIn: 0,
  bytesOut: 0,
  droppedPackets: 0,
  rejectedOrigins: 0,
};

// Minimal valid TREE 0005 archive with one uncompressed member and deterministic payload.
function makeTre5(memberKey, { payloadBytes = 256, seed = 1 } = {}) {
  const nameBlock = Buffer.from(`${memberKey}\0`, 'latin1');
  const payload = Buffer.alloc(payloadBytes);
  for (let i = 0; i < payloadBytes; i++) payload[i] = (seed * 41 + i * 17 + (i >> 8)) & 0xff;
  const indexOffset = HEAD_BYTES + payloadBytes;
  const sizeA = 24;
  const sizeB = nameBlock.length;
  const buf = Buffer.alloc(indexOffset + sizeA + sizeB);
  buf.write('EERT5000', 0, 'latin1');
  buf.writeUInt32LE(1, 8);
  buf.writeUInt32LE(indexOffset, 12);
  buf.writeUInt32LE(0, 16);
  buf.writeUInt32LE(sizeA, 20);
  buf.writeUInt32LE(0, 24);
  buf.writeUInt32LE(sizeB, 28);
  buf.writeUInt32LE(sizeB, 32);
  payload.copy(buf, HEAD_BYTES);
  // Single TOC entry referencing the uncompressed payload.
  buf.writeUInt32LE(0, indexOffset);
  buf.writeUInt32LE(payloadBytes, indexOffset + 4);
  buf.writeUInt32LE(HEAD_BYTES, indexOffset + 8);
  buf.writeUInt32LE(0, indexOffset + 12);
  buf.writeUInt32LE(payloadBytes, indexOffset + 16);
  buf.writeUInt32LE(0, indexOffset + 20);
  nameBlock.copy(buf, indexOffset + sizeA);
  return {
    buf,
    bytes: buf.length,
    indexOffset,
    indexSize: sizeA + sizeB,
    headHash: sha256(buf.subarray(0, HEAD_BYTES)),
    indexHash: sha256(buf.subarray(indexOffset, indexOffset + sizeA + sizeB)),
  };
}

// Synthesize exact-size payloads for all four looseRootSizes entries.
function makeLooseContent(name, size, seed) {
  if (name.endsWith('.json')) {
    const prefix = Buffer.from(`{"fixture":"${name}","seed":${seed}}`, 'utf8');
    assert.ok(prefix.length <= size, `${name} prefix exceeds fixed size ${size}`);
    const out = Buffer.alloc(size, 0x20); // valid JSON with trailing ASCII spaces
    prefix.copy(out, 0);
    return out;
  }
  const out = Buffer.alloc(size);
  for (let i = 0; i < size; i++) out[i] = (seed * 53 + i * 19 + (i >> 8)) & 0xff;
  return out;
}

function makePipelineFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'swg-pins-e2e-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const appDir = join(root, 'app');
  const gameDir = join(root, 'game');
  const hdDir = join(root, 'hd');
  const pbrDir = join(root, 'pbr');
  for (const d of [appDir, gameDir, hdDir, pbrDir]) mkdirSync(d);

  // Minimal trusted native app directory.
  writeFileSync(join(appDir, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  writeFileSync(join(appDir, 'SwgClient.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));

  // Loose launch configs.
  writeFileSync(join(gameDir, 'client.cfg'), '.include "login.cfg"\n');
  writeFileSync(join(gameDir, 'custom.cfg'), '[SharedFile]\nsearchTOC_00_0=sku0_client.toc\n');
  writeFileSync(join(gameDir, 'remaster_gfx.cfg'), '[ClientGraphics]\n');
  writeFileSync(join(gameDir, 'nextgen.cfg'), '[NextGen]\n');

  // Synthesize stock TOC, full_hd TRE5 shard, and pbr_orm_sidecar TRE5 shard.
  const tocBuf = Buffer.from('TOC synthetic v2.9 stock catalog\n'.repeat(4), 'utf8');
  const hdName = 'full_hd_00.tre';
  const pbrName = 'pbr_orm_sidecar_00.tre';
  const hdTre = makeTre5('texture/hd_wall_albedo.dds', { payloadBytes: 2048, seed: 11 });
  const pbrTre = makeTre5('texture/hd_wall_orm.dds', { payloadBytes: 1536, seed: 29 });

  writeFileSync(join(gameDir, 'sku0_client.toc'), tocBuf);
  writeFileSync(join(hdDir, hdName), hdTre.buf);
  writeFileSync(join(gameDir, hdName), hdTre.buf);
  writeFileSync(join(pbrDir, pbrName), pbrTre.buf);
  writeFileSync(join(gameDir, pbrName), pbrTre.buf);

  // Synthesize all four looseRootSizes root files.
  const looseBuffers = new Map();
  const looseNames = [...looseRootSizes.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  looseNames.forEach((name, idx) => {
    const size = looseRootSizes.get(name);
    const data = makeLooseContent(name, size, idx + 1);
    writeFileSync(join(gameDir, name), data);
    looseBuffers.set(name, data);
  });

  // Base indices containing only the stock TOC row.
  const baseIndicesPath = join(root, 'base-indices.json');
  const baseRows = [
    {
      name: 'sku0_client.toc',
      role: 'stock',
      priority: 0,
      bytes: tocBuf.length,
      head: tocBuf.length,
      sha256: sha256(tocBuf),
    },
  ];
  writeFileSync(baseIndicesPath, JSON.stringify(baseRows, null, 2) + '\n', 'utf8');

  const indicesPath = join(appDir, 'indices.json');
  const loosePath = join(appDir, 'loose.json');

  return {
    root,
    appDir,
    gameDir,
    hdDir,
    pbrDir,
    baseIndicesPath,
    indicesPath,
    loosePath,
    tocBuf,
    hdName,
    hdTre,
    pbrName,
    pbrTre,
    looseNames,
    looseBuffers,
  };
}

function runPinGenerator(f) {
  const res = spawnSync(process.execPath, [
    PIN_TOOL,
    '--base-indices', f.baseIndicesPath,
    '--hd-dir', f.hdDir,
    '--pbr-dir', f.pbrDir,
    '--out-indices', f.indicesPath,
    '--loose-dir', f.gameDir,
    '--out-loose', f.loosePath,
  ], { encoding: 'utf8' });
  assert.equal(res.status, 0, `generate-native-pins failed:\n${res.stderr || res.stdout}`);
  return res;
}

async function startGateway(t, f, { edition = 'hd', present = 'draw' } = {}) {
  const state = { ready: true, folder: f.gameDir, edition };
  const game = {
    requireAssets: async () => ({ edition: state.edition }),
    status: async () => state,
  };
  const server = gateway(
    { host: '127.0.0.1', port: 41002 },
    game,
    { native: { appDir: f.appDir, present } },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  const get = (path, headers = {}) => fetch(origin + path, {
    headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin', ...headers },
  });
  return { server, port, origin, state, get };
}

// Memory64 mock runtime retaining high 64-bit BigInt pointers (> 4 GiB) without multi-GiB allocation.
// Also replaces HEAPU8 after each registration to confirm bindArchives never holds a stale view.
function createMemory64Runtime(basePtr, expectedStagingBytes) {
  const decoder = new TextDecoder();
  const registered = [];
  const calls = [];
  const freed = [];
  const pending = { name: null, id: null };
  let generation = 0;

  const module = {
    calls,
    freed,
    registered,
    get HEAPU8() {
      const currentGen = generation;
      return {
        byteLength: Number(basePtr) + expectedStagingBytes,
        set(bytes, offset) {
          assert.equal(currentGen, generation, 'bindArchives wrote through a stale HEAPU8 view');
          const nul = bytes.indexOf(0);
          const text = decoder.decode(nul >= 0 ? bytes.subarray(0, nul) : bytes);
          if (offset === Number(basePtr)) pending.name = text;
          else if (offset === Number(basePtr) + (expectedStagingBytes - 36)) pending.id = text;
          else assert.fail(`unexpected HEAPU8 write offset: ${offset}`);
        },
      };
    },
    _malloc(size) {
      assert.equal(size, expectedStagingBytes, 'unexpected staging buffer size');
      return basePtr;
    },
    _free(ptr) {
      assert.equal(typeof ptr, 'bigint');
      freed.push(ptr);
    },
    _swg_archive_count: () => registered.length,
    _swg_archive_add(namePtr, idPtr, bytes) {
      assert.equal(typeof namePtr, 'bigint');
      assert.equal(typeof idPtr, 'bigint');
      assert.equal(namePtr, basePtr);
      assert.equal(idPtr, basePtr + BigInt(expectedStagingBytes - 36));
      assert.ok(pending.name !== null && pending.id !== null, 'name/id not staged before add');
      calls.push([namePtr, idPtr, bytes]);
      registered.push({ name: pending.name, id: pending.id, bytes });
      pending.name = null;
      pending.id = null;
      generation++;
      return 1;
    },
    _swg_archive_seal: () => registered.length,
  };

  assert.equal(hasArchiveExports(module), true);
  return module;
}

function assertNoHostPaths(bodyText, f) {
  for (const fragment of [f.root, f.appDir, f.gameDir, f.hdDir, f.pbrDir, '/tmp', '/home', '/mnt', '\\']) {
    assert.equal(bodyText.includes(fragment), false, `response leaked host path fragment: ${fragment}`);
  }
}

test('full 64-bit HD pipeline: synthesize -> generate pins -> gateway boot -> Range slices -> Memory64 bindArchives', async t => {
  const f = makePipelineFixture(t);

  // 1 & 2. Run tools/generate-native-pins.mjs to produce indices.json and loose.json.
  const pinRun = runPinGenerator(f);
  assert.match(pinRun.stdout, /indices: wrote 3 validated rows/);
  assert.match(pinRun.stdout, /loose: wrote 4 validated rows/);

  const pins = parsePins(readFileSync(f.indicesPath, 'utf8'));
  const loosePins = validateLoose(JSON.parse(readFileSync(f.loosePath, 'utf8')), 'hd');
  assert.equal(pins.length, 3);
  assert.deepEqual(pins.map(r => [r.name, r.role, r.priority]), [
    ['sku0_client.toc', 'stock', 0],
    [f.hdName, 'hd', 60],
    [f.pbrName, 'hd', 85],
  ]);
  assert.deepEqual(loosePins.map(r => [r.name, r.bytes]), f.looseNames.map(n => [n, looseRootSizes.get(n)]));

  // 3. Boot real gateway() wired to createNativeApp.
  const gw = await startGateway(t, f, { edition: 'hd', present: 'draw' });

  // Pin sidecars must never be publicly served.
  assert.equal((await gw.get('/native/indices.json')).status, 404);
  assert.equal((await gw.get('/native/loose.json')).status, 404);

  // /native/config.json
  const configRes = await gw.get('/native/config.json');
  assert.equal(configRes.status, 200);
  assert.equal(configRes.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(configRes.headers.get('cross-origin-embedder-policy'), 'require-corp');
  assert.equal(configRes.headers.get('cross-origin-resource-policy'), 'same-origin');
  const configText = await configRes.text();
  assertNoHostPaths(configText, f);
  const config = JSON.parse(configText);
  assert.equal(config.ready, true);
  assert.equal(config.edition, 'hd');
  assert.equal(config.entry, 'SwgClient.mjs');
  assert.equal(config.present, 'draw');
  assert.equal(config.archives, true);
  assert.equal(config.udp, `ws://127.0.0.1:${gw.port}/udp`);
  assert.match(config.profileNamespace, /^swg-v1-hd-[0-9a-f]{12}$/);
  assert.match(config.bootId, /^[0-9a-f]{32}$/);
  assert.deepEqual(config.args, ['--', '@custom.cfg', '@remaster_gfx.cfg']);
  assert.deepEqual(config.cfgs, ['client.cfg', 'custom.cfg', 'remaster_gfx.cfg', 'nextgen.cfg']);

  // /native/status.json (read-only snapshot, no bootId).
  const statusRes = await gw.get('/native/status.json');
  assert.equal(statusRes.status, 200);
  const statusText = await statusRes.text();
  assertNoHostPaths(statusText, f);
  const status = JSON.parse(statusText);
  assert.equal(status.ready, true);
  assert.equal(status.edition, 'hd');
  assert.equal(status.archivesConfigured, true);
  assert.equal(status.profileNamespace, config.profileNamespace);
  assert.deepEqual(status.args, config.args);
  assert.deepEqual(status.cfgs, config.cfgs);
  assert.equal(status.udp, config.udp);
  assert.equal('bootId' in status, false);

  // /native/udp-stats.json
  const udpRes = await gw.get('/native/udp-stats.json');
  assert.equal(udpRes.status, 200);
  const udpText = await udpRes.text();
  assertNoHostPaths(udpText, f);
  const udpStats = JSON.parse(udpText);
  assert.deepEqual(Object.keys(udpStats).sort(), UDP_STAT_KEYS);
  assert.deepEqual(udpStats, ZERO_UDP_STATS);

  // /native/archive/manifest
  const manifestRes = await gw.get('/native/archive/manifest', {
    'X-SWG-Archive': 'range-v1',
    'X-SWG-Boot': config.bootId,
  });
  assert.equal(manifestRes.status, 200);
  assert.equal(manifestRes.headers.get('content-type'), 'application/json');
  const manifestText = await manifestRes.text();
  assertNoHostPaths(manifestText, f);
  const liveManifest = JSON.parse(manifestText);
  assert.equal(liveManifest.version, 1);
  assert.equal(liveManifest.edition, 'hd');
  assert.equal(liveManifest.files.length, 3);
  assert.equal(liveManifest.loose.length, 4);
  assert.deepEqual(liveManifest.files.map(r => r.name), ['sku0_client.toc', f.hdName, f.pbrName]);
  assert.deepEqual(liveManifest.loose.map(r => r.name), f.looseNames);

  const byArchiveName = new Map(liveManifest.files.map(r => [r.name, r]));
  const byLooseName = new Map(liveManifest.loose.map(r => [r.name, r]));

  // Range slices for full_hd TRE5 shard (header + index region).
  const hdEntry = byArchiveName.get(f.hdName);
  assert.equal(hdEntry.bytes, f.hdTre.bytes);
  const hdHeadSlice = await gw.get(`/native/archive/${hdEntry.id}`, {
    'X-SWG-Archive': 'range-v1',
    Range: `bytes=0-${HEAD_BYTES - 1}`,
  });
  assert.equal(hdHeadSlice.status, 206);
  assert.equal(hdHeadSlice.headers.get('accept-ranges'), 'bytes');
  assert.equal(hdHeadSlice.headers.get('content-range'), `bytes 0-${HEAD_BYTES - 1}/${f.hdTre.bytes}`);
  assert.deepEqual(Buffer.from(await hdHeadSlice.arrayBuffer()), f.hdTre.buf.subarray(0, HEAD_BYTES));

  const hdIdxStart = f.hdTre.indexOffset;
  const hdIdxEnd = f.hdTre.indexOffset + f.hdTre.indexSize - 1;
  const hdIdxSlice = await gw.get(`/native/archive/${hdEntry.id}`, {
    'X-SWG-Archive': 'range-v1',
    Range: `bytes=${hdIdxStart}-${hdIdxEnd}`,
  });
  assert.equal(hdIdxSlice.status, 206);
  assert.equal(hdIdxSlice.headers.get('content-range'), `bytes ${hdIdxStart}-${hdIdxEnd}/${f.hdTre.bytes}`);
  assert.deepEqual(Buffer.from(await hdIdxSlice.arrayBuffer()), f.hdTre.buf.subarray(hdIdxStart, hdIdxEnd + 1));

  // Range slice for pbr_orm_sidecar TRE5 shard payload.
  const pbrEntry = byArchiveName.get(f.pbrName);
  assert.equal(pbrEntry.bytes, f.pbrTre.bytes);
  const pbrSlice = await gw.get(`/native/archive/${pbrEntry.id}`, {
    'X-SWG-Archive': 'range-v1',
    Range: 'bytes=36-547',
  });
  assert.equal(pbrSlice.status, 206);
  assert.equal(pbrSlice.headers.get('content-range'), `bytes 36-547/${f.pbrTre.bytes}`);
  assert.deepEqual(Buffer.from(await pbrSlice.arrayBuffer()), f.pbrTre.buf.subarray(36, 548));

  // Range slices for loose root files: full small file + high-offset slice past MAX_RANGE.
  const lightsEntry = byLooseName.get('defaultLights.iff');
  const lightsBuf = f.looseBuffers.get('defaultLights.iff');
  const lightsSlice = await gw.get(`/native/archive/${lightsEntry.id}`, {
    'X-SWG-Archive': 'range-v1',
    Range: `bytes=0-${lightsBuf.length - 1}`,
  });
  assert.equal(lightsSlice.status, 206);
  assert.equal(lightsSlice.headers.get('content-range'), `bytes 0-${lightsBuf.length - 1}/${lightsBuf.length}`);
  assert.deepEqual(Buffer.from(await lightsSlice.arrayBuffer()), lightsBuf);

  const reverbEntry = byLooseName.get('reverb_zones.json');
  const reverbBuf = f.looseBuffers.get('reverb_zones.json');
  const reverbStart = 2700000;
  const reverbEnd = reverbBuf.length - 1;
  assert.ok(reverbStart > MAX_RANGE && reverbEnd - reverbStart < MAX_RANGE);
  const reverbSlice = await gw.get(`/native/archive/${reverbEntry.id}`, {
    'X-SWG-Archive': 'range-v1',
    Range: `bytes=${reverbStart}-${reverbEnd}`,
  });
  assert.equal(reverbSlice.status, 206);
  assert.equal(reverbSlice.headers.get('content-range'), `bytes ${reverbStart}-${reverbEnd}/${reverbBuf.length}`);
  assert.deepEqual(Buffer.from(await reverbSlice.arrayBuffer()), reverbBuf.subarray(reverbStart, reverbEnd + 1));

  // 4. Bind the live manifest into bindArchives() using Memory64 BigInt pointers (> 4 GiB).
  const basePtr = 0x100000080n;
  const wasm64 = createMemory64Runtime(basePtr, 296); // 260-byte name + 36-byte id with loose files present
  let telemetry = null;
  const mounts = bindArchives(wasm64, liveManifest, info => { telemetry = info; });

  assert.deepEqual(mounts, [
    { name: 'sku0_client.toc', priority: 0 },
    { name: f.hdName, priority: 60 },
    { name: f.pbrName, priority: 85 },
  ]);
  for (let i = 1; i < mounts.length; i++) {
    assert.ok(mounts[i - 1].priority < mounts[i].priority, 'mounts must be strictly sorted by priority');
  }
  assert.deepEqual(telemetry, { memory64: true, archiveCount: 7 });
  assert.equal(wasm64.registered.length, 7);
  assert.deepEqual(
    wasm64.registered.map(r => [r.name, r.id, r.bytes]),
    [...liveManifest.files, ...liveManifest.loose].map(r => [r.name, r.id, r.bytes]),
  );
  assert.deepEqual(wasm64.freed, [basePtr]);
});

test('historical edition excludes HD/loose pins and enforces archive protocol guards', async t => {
  const f = makePipelineFixture(t);
  runPinGenerator(f);
  const gw = await startGateway(t, f, { edition: 'historical', present: 'canvas' });

  // Missing X-SWG-Archive header is rejected with 403.
  assert.equal((await gw.get('/native/archive/manifest')).status, 403);

  const manifestRes = await gw.get('/native/archive/manifest', { 'X-SWG-Archive': 'range-v1' });
  assert.equal(manifestRes.status, 200);
  const liveManifest = await manifestRes.json();
  assert.equal(liveManifest.edition, 'historical');
  assert.deepEqual(liveManifest.files.map(r => r.name), ['sku0_client.toc']);
  assert.equal('loose' in liveManifest, false);

  // Oversized Range (> MAX_RANGE) returns 416.
  const tocId = liveManifest.files[0].id;
  const tooWide = await gw.get(`/native/archive/${tocId}`, {
    'X-SWG-Archive': 'range-v1',
    Range: `bytes=0-${MAX_RANGE}`,
  });
  assert.equal(tooWide.status, 416);

  // Without loose rows, bindArchives allocates the compact 132-byte staging buffer (96 + 36).
  const basePtr = 0x100000100n;
  const wasm64 = createMemory64Runtime(basePtr, 132);
  let telemetry = null;
  const mounts = bindArchives(wasm64, liveManifest, info => { telemetry = info; });
  assert.deepEqual(mounts, [{ name: 'sku0_client.toc', priority: 0 }]);
  assert.deepEqual(telemetry, { memory64: true, archiveCount: 1 });
  assert.deepEqual(wasm64.freed, [basePtr]);
});

test('tampering a pinned loose root file or TRE shard after pin generation fails closed with 409', async t => {
  const f = makePipelineFixture(t);
  runPinGenerator(f);

  // Mutate one byte inside reverb_zones.json -> manifest admission must fail closed.
  const tamperedLoose = Buffer.from(f.looseBuffers.get('reverb_zones.json'));
  tamperedLoose[tamperedLoose.length - 1] ^= 0x01;
  writeFileSync(join(f.gameDir, 'reverb_zones.json'), tamperedLoose);

  const gwBadLoose = await startGateway(t, f, { edition: 'hd' });
  const badManifest = await gwBadLoose.get('/native/archive/manifest', { 'X-SWG-Archive': 'range-v1' });
  assert.equal(badManifest.status, 409);
  assert.deepEqual(await badManifest.json(), { error: 'archives' });

  // Restore loose file, admit manifest cleanly, then mutate a TRE shard byte -> Range slice fails closed.
  writeFileSync(join(f.gameDir, 'reverb_zones.json'), f.looseBuffers.get('reverb_zones.json'));
  const gwOk = await startGateway(t, f, { edition: 'hd' });
  const okManifestRes = await gwOk.get('/native/archive/manifest', { 'X-SWG-Archive': 'range-v1' });
  assert.equal(okManifestRes.status, 200);
  const okManifest = await okManifestRes.json();
  const hdId = okManifest.files.find(r => r.name === f.hdName).id;

  const tamperedTre = Buffer.from(f.hdTre.buf);
  tamperedTre[HEAD_BYTES] ^= 0xff;
  writeFileSync(join(f.gameDir, f.hdName), tamperedTre);

  const badSlice = await gwOk.get(`/native/archive/${hdId}`, {
    'X-SWG-Archive': 'range-v1',
    Range: 'bytes=0-63',
  });
  assert.equal(badSlice.status, 409);
});

test('whole-file pins cross chunk boundaries and expose only the selected edition to the browser', async t => {
  const f = makePipelineFixture(t);
  const large = makeTre5('texture/long.dds', { payloadBytes: 1048576 - HEAD_BYTES - 7 });
  for (const dir of [f.hdDir, f.gameDir]) writeFileSync(join(dir, f.hdName), large.buf);
  runPinGenerator(f);
  const existing = parsePins(readFileSync(f.indicesPath, 'utf8'));
  assert.ok(existing.every(row => !Object.hasOwn(row, 'fileSha256')));
  const hash = (source = f.indicesPath, out = f.indicesPath) => spawnSync(process.execPath, [
    PIN_TOOL, '--base-indices', source, '--hash-dir', f.gameDir, '--out-indices', out,
  ], { encoding: 'utf8' });
  const generated = hash();
  assert.equal(generated.status, 0, generated.stderr);
  const text = readFileSync(f.indicesPath, 'utf8');
  const pinned = parsePins(text);
  assert.deepEqual(pinned.map(({ fileSha256, ...row }) => row), existing);
  const expected = new Map([
    ['sku0_client.toc', sha256(f.tocBuf)], [f.hdName, sha256(large.buf)], [f.pbrName, sha256(f.pbrTre.buf)],
  ]);
  for (const row of pinned) assert.equal(row.fileSha256, expected.get(row.name));
  assert.notEqual(pinned.find(row => row.name === f.hdName).fileSha256, large.headHash);

  for (const edition of ['historical', 'hd']) {
    const gw = await startGateway(t, f, { edition });
    const response = await gw.get('/native/archive/manifest', { 'X-SWG-Archive': 'range-v1' });
    assert.equal(response.status, 200);
    const catalog = await response.json();
    assert.equal(catalog.files.length, edition === 'historical' ? 1 : 3);
    for (const row of catalog.files) {
      if (edition === 'historical') assert.equal(row.name, 'sku0_client.toc');
      assert.equal(row.sha256, expected.get(row.name));
      assert.equal('fileSha256' in row, false);
    }
    assert.ok((catalog.loose ?? []).every(row => !('sha256' in row)));
  }

  for (const bad of ['', '0'.repeat(63), 'A'.repeat(64), null, 1, ['a'.repeat(64)]]) {
    assert.throws(() => parsePins(JSON.stringify([{ ...existing[0], fileSha256: bad }])), /invalid archive pin/);
  }
  const file = join(f.gameDir, f.hdName);
  assert.match(hash(f.indicesPath, file).stderr, /overwrite a pinned archive/);
  assert.deepEqual(readFileSync(file), large.buf);
  const clean = join(f.appDir, 'unhashed.json');
  writeFileSync(clean, JSON.stringify(existing));
  for (const [at, source] of [[7, clean], [large.indexOffset + 9, clean], [HEAD_BYTES + 17, f.indicesPath]]) {
    const damaged = Buffer.from(large.buf);
    damaged[at] ^= 1;
    writeFileSync(file, damaged);
    const result = hash(source);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /differs from existing pin/);
    assert.equal(readFileSync(f.indicesPath, 'utf8'), text);
  }
  writeFileSync(file, large.buf.subarray(1));
  assert.match(hash().stderr, /Invalid archive for whole-file pin/);
  assert.equal(readFileSync(f.indicesPath, 'utf8'), text);
});

// Sync access handles can complete fewer bytes than requested. The test store
// forces this on every large request and refuses to publish an open file.
function browserStore({ available = 1e9, step = 32771, stuck = '' } = {}) {
  const files = new Map();
  const active = new Set();
  const published = [];
  const dir = {
    async getFileHandle(name, { create = false } = {}) {
      assert.match(name, /^v1-[0-9a-f]{64}(\.part)?$/);
      if (!files.has(name) && !create) throw Object.assign(Error('missing'), { name: 'NotFoundError' });
      if (!files.has(name)) files.set(name, Buffer.alloc(0));
      return {
        async createSyncAccessHandle({ mode } = {}) {
          assert.equal(active.has(name), false);
          active.add(name);
          const writable = () => {
            assert.notEqual(mode, 'read-only');
            assert.match(name, /\.part$/);
            assert.ok(active.has(name));
          };
          return {
            read(out, { at }) {
              assert.ok(active.has(name));
              if (stuck === 'read') return 0;
              return files.get(name).copy(out, 0, at, at + Math.min(step, out.length));
            },
            write(data, { at }) {
              writable();
              if (stuck === 'write') return 0;
              const bytes = data.subarray(0, step);
              assert.equal(at, files.get(name).length);
              files.set(name, Buffer.concat([files.get(name), bytes]));
              return bytes.length;
            },
            getSize: () => files.get(name).length,
            truncate(n) { writable(); files.set(name, files.get(name).subarray(0, n)); },
            flush() { writable(); if (stuck === 'flush') throw Error('flush'); },
            close() { assert.ok(active.delete(name)); },
          };
        },
        async move(key) {
          assert.ok(!active.has(name));
          assert.equal(name, key + '.part');
          if (stuck === 'move') throw Error('move');
          published.push(key);
          files.set(key, files.get(name));
          files.delete(name);
        },
      };
    },
  };
  const storage = {
    getDirectory: async () => ({
      async getDirectoryHandle(name, opts) {
        assert.equal(name, 'swg-archives');
        assert.deepEqual(opts, { create: true });
        return dir;
      },
    }),
    estimate: async () => ({ quota: available, usage: 0 }),
  };
  return { storage, files, active, published };
}

test('the dedicated worker reads validated slices from the real gateway and skips loose and duplicate files', async t => {
  const f = makePipelineFixture(t);
  const large = makeTre5('texture/room.dds', { payloadBytes: MAX_RANGE + 701 });
  for (const dir of [f.hdDir, f.gameDir]) writeFileSync(join(dir, f.hdName), large.buf);
  runPinGenerator(f);
  const rows = parsePins(readFileSync(f.indicesPath, 'utf8'));
  for (const row of rows) row.fileSha256 = sha256(readFileSync(join(f.gameDir, row.name)));
  writeFileSync(f.indicesPath, JSON.stringify(rows));
  const gw = await startGateway(t, f);
  const script = await gw.get('/native/native-opfs-import.mjs');
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /text\/javascript/);
  assert.match(await script.text(), /async function importArchives/);
  const res = await gw.get('/native/archive/manifest', { 'X-SWG-Archive': 'range-v1' });
  const { files } = await res.json();
  const store = browserStore();
  const slices = [];
  const request = async (path, init) => {
    assert.match(path, /^\/native\/archive\/[0-9a-f]{32}$/);
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.mode, 'same-origin');
    assert.equal(init.cache, 'no-store');
    slices.push(init.headers.Range);
    return gw.get(path, init.headers);
  };
  const loose = { name: 'defaultLights.iff', bytes: 24, id: 'a'.repeat(32) };
  await assert.rejects(importArchives([...files, loose], store.storage, request), /Bad archive record/);
  const records = [...files, { ...files[0], name: 'copy.toc', id: 'b'.repeat(32) }];
  assert.equal(await importArchives(records, store.storage, request), 3);
  assert.equal(slices.length, 4);
  assert.ok(slices.includes(`bytes=${MAX_RANGE}-${large.bytes - 1}`));
  assert.equal(store.active.size, 0);
  for (const row of files)
    assert.deepEqual(store.files.get('v1-' + row.sha256), readFileSync(join(f.gameDir, row.name)));
  assert.equal(await importArchives(records, store.storage, assert.fail), 3);
  assert.equal(store.published.length, 3);
  assert.equal(store.active.size, 0);
});

function archiveSource(bytes) {
  const sha = sha256(bytes);
  const row = { name: 'room.tre', bytes: bytes.length, id: 'a'.repeat(32), sha256: sha };
  const key = 'v1-' + sha;
  const request = async (_, { headers: { Range } }) => {
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(Range);
    return new Response(bytes.subarray(+from, +to + 1), {
      status: 206, headers: {
        'Content-Length': String(to - from + 1),
        'Content-Range': `bytes ${from}-${to}/${bytes.length}`,
      },
    });
  };
  return { row, key, request };
}

test('resuming charges only remaining bytes and checks both the prefix and persisted suffix before rename', async () => {
  const source = Buffer.alloc(MAX_RANGE + 37, 24);
  const { row, key, request } = archiveSource(source);
  const part = key + '.part';
  const store = browserStore({ available: 37 });
  store.files.set(part, source.subarray(0, MAX_RANGE));
  const resume = async (path, init) => {
    assert.equal(init.headers.Range, `bytes=${MAX_RANGE}-${MAX_RANGE + 36}`);
    return request(path, init);
  };
  await assert.rejects(importArchives([row], store.storage, async () => { throw Error('interrupted'); }), /interrupted/);
  assert.equal(store.active.size, 0);
  assert.equal(store.files.get(part).length, MAX_RANGE);
  await importArchives([row], store.storage, resume);
  assert.deepEqual(store.files.get(key), source);
  const other = archiveSource(Buffer.alloc(source.length, 33));
  store.files.set(other.key + '.part', source.subarray(0, MAX_RANGE));
  await assert.rejects(importArchives([other.row], store.storage, other.request), /did not match/);
  assert.equal(store.files.get(other.key + '.part').length, 0);
  assert.equal(store.files.get(key).length, source.length);
  await assert.rejects(importArchives([other.row], store.storage, assert.fail), /Insufficient/);
  assert.deepEqual(store.published, [key]);
  assert.equal(store.active.size, 0);
});

test('archive copy rejects incomplete responses, stalled handles and unverified same-size data', async () => {
  const data = Buffer.from(Array.from({ length: 127 }, (_, i) => i));
  const { row, key, request } = archiveSource(data);
  for (const bad of [
    { ...row, id: '../file' }, { ...row, name: '../file.tre' }, { ...row, name: 'custom.cfg' },
    { ...row, sha256: 'f'.repeat(63) }, { ...row, sha256: null }, { ...row, bytes: -1 },
  ]) await assert.rejects(importArchives([bad], null, assert.fail), /Bad archive/);
  const missing = { ...row, sha256: undefined };
  assert.equal(await importArchives([missing], null, assert.fail), 0);
  for (const stuck of ['read', 'write', 'move', 'flush']) {
    const s = browserStore({ stuck });
    await assert.rejects(importArchives([row], s.storage, request), /stalled|flush|move/);
    assert.equal(s.active.size, 0);
    assert.equal(s.files.has(key), false);
  }
  const headers = { 'Content-Range': 'bytes 0-126/127', 'Content-Length': '127' };
  for (const [status, changes, body] of [
    [200, {}, data], [409, {}, data], [206, { 'Content-Length': '128' }, data],
    [206, { 'Content-Range': 'bytes 0-126/128' }, data], [206, { 'Content-Encoding': 'gzip' }, data],
    [206, {}, data.subarray(0, 126)], [206, {}, Buffer.alloc(127)],
  ]) {
    const s = browserStore();
    const bad = async () => new Response(body, { status, headers: { ...headers, ...changes } });
    await assert.rejects(importArchives([row], s.storage, bad), /slice|did not match/);
    assert.equal(s.active.size, 0);
    assert.equal(s.files.has(key), false);
  }
  for (const size of [36, 55, 56, 63, 64, 65, 120, 127, 128, 129, 257]) {
    const s = browserStore({ step: 11 });
    const payload = Buffer.alloc(size, size & 255);
    const asset = archiveSource(payload);
    s.files.set(asset.key, Buffer.alloc(size));
    s.files.set(asset.key + '.part', Buffer.alloc(size + 1));
    await importArchives([asset.row], s.storage, asset.request);
    assert.deepEqual(s.files.get(asset.key), payload);
    assert.equal(s.active.size, 0);
  }
});

test('Memory64 cache passes a full-width i64 to raw Wasm pins with either malloc ABI', async () => {
  // (func (export "pin") (param i32 i64) (result i32)
  //   local.get 1 i64.const 4294967313 i64.eq)
  const { pin } = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.of(
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 7, 1, 0x60, 2, 0x7f, 0x7e, 1, 0x7f,
    3, 2, 1, 0,
    7, 7, 1, 3, 112, 105, 110, 0, 0,
    10, 13, 1, 11, 0, 0x20, 1, 0x42, 0x91, 0x80, 0x80, 0x80, 0x10, 0x51, 0x0b,
  ))).exports;
  const pointer = 0x100000011;
  assert.throws(() => pin(0, pointer), TypeError);
  assert.equal(pin(0, 17n), 0);
  const rows = [{ id: 'a'.repeat(32), name: 'a.tre', bytes: 90, sha256: 'b'.repeat(64) }];
  for (const address of [pointer, BigInt(pointer)]) {
    for (const invoke of [pin, (slot, p) => pin(slot, BigInt(p))]) {
      const calls = [];
      const m = {
        _malloc(n) { assert.equal(n, 65); return address; },
        _free(p) { assert.equal(p, address); calls.push('free'); },
        HEAPU8: { byteLength: pointer + 65, set(view, offset) {
          assert.equal(offset, pointer);
          assert.equal(new TextDecoder().decode(view), rows[0].sha256 + '\0');
          calls.push('write');
        } },
        _swg_archive_opfs_pin: invoke,
        _swg_archive_opfs_enable() { calls.push('enable'); return 1; },
      };
      assert.equal(await attachArchiveCache(m, rows, { mode: '1' }), true);
      assert.deepEqual(calls, ['write', 'free', 'enable']);
      calls.length = 0;
      for (const bad of [0, 0n, -1, -1n, 1.1, NaN, Infinity, Number.MAX_SAFE_INTEGER, 1n << 61n, '12']) {
        const invalid = { ...m, _malloc: () => bad, _free() {}, _swg_archive_opfs_pin: assert.fail };
        assert.equal(await attachArchiveCache(invalid, rows, { mode: '1' }), false);
      }
      assert.deepEqual(calls, []);
    }
  }
});

test('Memory64 cache pins preserve catalog indices across heap growth, cancellation and refused pin calls', async () => {
  const pointer = 0x100000011n;
  const records = [0, 1, 2].map(i => ({
    id: String(i).repeat(32), name: `a${i}.tre`, priority: 2 - i, bytes: 80,
    ...(i === 1 ? {} : { sha256: String(i).repeat(64) }),
  }));
  let epoch = 0, freed = 0, starts = 0, rejectAt = -1;
  const writes = [], pins = [];
  const m = {
    _malloc(size) { assert.equal(size, 65); return pointer; },
    _free(p) { assert.equal(p, pointer); freed++; },
    get HEAPU8() {
      const before = epoch;
      return { byteLength: Number(pointer) + 65, set(bytes, at) {
        assert.equal(epoch, before);
        assert.equal(at, Number(pointer));
        writes.push(new TextDecoder().decode(bytes));
      } };
    },
    _swg_archive_opfs_pin(i, p) {
      assert.equal(p, pointer);
      assert.equal(writes.at(-1), records[i].sha256 + '\0');
      pins.push(i);
      epoch++;
      return rejectAt === i ? 0 : 1;
    },
    _swg_archive_opfs_enable() { starts++; return 1; },
  };
  for (const mode of [undefined, '0', 'true', 'other'])
    assert.equal(await attachArchiveCache(m, records, { mode }), false);
  assert.equal(await attachArchiveCache({ ...m, _swg_archive_opfs_pin: undefined }, records, { mode: '1' }), false);
  assert.equal(await attachArchiveCache(m, [records[1]], { mode: '1' }), false);
  assert.equal(await attachArchiveCache(m, records, { mode: 'import', consent: () => false }), false);
  assert.deepEqual(pins, []);
  assert.equal(await attachArchiveCache(m, records, { mode: '1' }), true);
  assert.deepEqual(pins, [0, 2]);
  assert.equal(freed, 1);
  rejectAt = 2;
  assert.equal(await attachArchiveCache(m, records, { mode: '1' }), false);
  assert.equal(freed, 2);
  assert.equal(starts, 1);
  rejectAt = -1;
  for (const stop of ['ready', 'abort', 'error', 'post', 'decode', 'changed']) {
    const ctl = new AbortController();
    let ended = 0;
    class WorkerTest {
      constructor(url, opts) {
        assert.match(url, /opfs-import\.mjs$/);
        assert.deepEqual(opts, { type: 'module', name: 'native-archive-import' });
      }
      postMessage(rows) {
        assert.deepEqual(rows.map(r => r.index), [0, 2]);
        if (stop === 'post') throw Error('no worker');
        if (stop === 'abort') return ctl.abort();
        if (stop === 'decode') return this.onmessageerror();
        this.onmessage({ data: { type: stop === 'error' ? 'error' : 'ready' } });
      }
      terminate() { ended++; }
    }
    const opt = { mode: 'import', WorkerClass: WorkerTest, signal: ctl.signal,
      consent: bytes => bytes === 160, beforeEnable: () => { if (stop === 'changed') ctl.abort(); } };
    const result = attachArchiveCache(m, records, opt);
    if (['ready', 'changed'].includes(stop)) assert.equal(await result, stop === 'ready');
    else await assert.rejects(result, /interrupted/);
    assert.equal(ended, 1);
  }
  assert.equal(starts, 2);
  assert.equal(freed, 3);
  assert.equal(writes.length, 6);
});

test('fit skips over-budget archives, resumes partials and reuses verified copies without a fresh quota', async () => {
  const store = browserStore();
  const files = [100, 200, 80, 42].map((size, i) => {
    const source = archiveSource(Buffer.alloc(size, 8 + i));
    source.row.id = String(i).repeat(32);
    source.row.name = 'disk' + i + '.tre';
    return source;
  });
  store.files.set(files[1].key, Buffer.alloc(200, 9));
  store.files.set(files[2].key + '.part', Buffer.alloc(60, 10));
  store.storage.estimate = async () => ({
    quota: 322, usage: [...store.files.values()].reduce((s, f) => s + f.length, 0),
  });
  const seen = [], rows = files.map(f => f.row);
  const request = (url, opts) => {
    const file = files.find(f => url.endsWith('/' + f.row.id));
    seen.push([file.row.name, opts.headers.Range]);
    return file.request(url, opts);
  };
  let ready;
  const options = { fit: true, verified: hashes => { ready = hashes; } };
  assert.equal(await importArchives(rows, store.storage, request, undefined, options), 3);
  assert.deepEqual(seen, [['disk2.tre', 'bytes=60-79'], ['disk3.tre', 'bytes=0-41']]);
  assert.deepEqual(ready, rows.slice(1).map(row => row.sha256));
  assert.equal(store.active.size, 0);
  assert.equal(store.files.size, 3);
  assert.equal(await importArchives(rows, store.storage, assert.fail, undefined, options), 3);
  await assert.rejects(importArchives(rows, store.storage, assert.fail), /Insufficient/);
  assert.equal(store.files.size, 3);
  // A wrong digest is never downgraded to a capacity issue.
  const other = browserStore();
  const wrong = { ...rows[0], sha256: '0'.repeat(64) };
  await assert.rejects(importArchives([wrong], other.storage, request, undefined,
    { fit: true, verified: assert.fail }), /did not match/);
  assert.deepEqual(other.published, []);
  assert.equal(other.active.size, 0);
});

test('fit preserves native slots, requires consent and rejects unauthenticated worker selections', async () => {
  const a = 'a'.repeat(64), b = 'b'.repeat(64);
  const files = [a, undefined, b, a].map((sha256, i) => ({
    id: String(i).repeat(32), name: 'archive' + i + '.tre', bytes: 512, sha256,
  }));
  const calls = [], selection = [];
  const m = {
    HEAPU8: new Uint8Array(100), _malloc: () => 1n, _free() {},
    _swg_archive_opfs_pin(i) { calls.push(i); return 1; },
    _swg_archive_opfs_enable() { calls.push('start'); return 1; },
  };
  let reply, end = 0;
  class Worker {
    postMessage({ mode, rows }) {
      assert.equal(mode, 'fit');
      assert.deepEqual(rows.map(r => r.index), [0, 2, 3]);
      this.onmessage({ data: { type: 'ready', verified: reply } });
    }
    terminate() { end++; }
  }
  const opts = { mode: 'fit', WorkerClass: Worker, onSelection: s => selection.push(s) };
  assert.equal(await attachArchiveCache(m, files, opts), false);
  assert.equal(end, 0);
  opts.consent = bytes => bytes === 1024;
  for (reply of [null, undefined, [a, a], [a, 'X'], { 0: b }, [b, , a]]) {
    await assert.rejects(attachArchiveCache(m, files, opts), /interrupted/);
  }
  assert.equal(end, 6);
  reply = [];
  assert.equal(await attachArchiveCache(m, files, opts), false);
  assert.deepEqual(calls, []);
  reply = [a];
  assert.equal(await attachArchiveCache(m, files, opts), true);
  assert.deepEqual(calls, [0, 3, 'start']);
  assert.deepEqual(selection, [{ eligible: 3, selected: 0 }, { eligible: 3, selected: 2 }]);
  const ctl = new AbortController();
  assert.equal(await attachArchiveCache(m, files, { ...opts, signal: ctl.signal,
    beforeEnable: () => ctl.abort() }), false);
  assert.deepEqual(calls, [0, 3, 'start']);
});

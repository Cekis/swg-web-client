import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gateway } from '../server.js';
import { createNativeApp } from '../lib/native-app.js';

const sha = buf => createHash('sha256').update(buf).digest('hex');

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const exact = expected => (v, path) => assert.strictEqual(v, expected, `${path}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(v)}`);
const bool = (v, path) => assert.strictEqual(typeof v, 'boolean', `${path}: expected boolean`);
const str = (v, path) => assert.strictEqual(typeof v, 'string', `${path}: expected string`);
const regex = re => (v, path) => {
  str(v, path);
  assert.match(v, re, `${path}: ${JSON.stringify(v)} did not match ${re}`);
};
const safeUint = (v, path) => assert.ok(Number.isSafeInteger(v) && v >= 0, `${path}: expected safe non-negative integer, got ${v}`);
const intRange = (min, max) => (v, path) => assert.ok(Number.isInteger(v) && v >= min && v <= max, `${path}: expected integer in [${min}, ${max}], got ${v}`);
const nullable = check => (v, path) => {
  if (v !== null) check(v, path);
};
const oneOf = values => (v, path) => assert.ok(values.includes(v), `${path}: expected one of ${JSON.stringify(values)}, got ${JSON.stringify(v)}`);
const arrayOf = (check, { min = 0, max = Infinity } = {}) => (v, path) => {
  assert.ok(Array.isArray(v), `${path}: expected array`);
  assert.ok(v.length >= min && v.length <= max, `${path}: length ${v.length} outside [${min}, ${max}]`);
  v.forEach((item, i) => check(item, `${path}[${i}]`));
};
const strictObj = schema => (v, path = '$') => {
  assert.ok(isPlainObject(v), `${path}: expected plain object`);
  const actualKeys = Object.keys(v).sort();
  const expectedKeys = Object.keys(schema).sort();
  assert.deepStrictEqual(actualKeys, expectedKeys, `${path}: exact keys mismatch`);
  for (const key of expectedKeys) {
    assert.notStrictEqual(v[key], undefined, `${path}.${key}: must not be undefined`);
    schema[key](v[key], `${path}.${key}`);
  }
};

const HEX12 = /^[0-9a-f]{12}$/;
const HEX32 = /^[0-9a-f]{32}$/;
const ENTRY_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(?:mjs|js)$/;
const ARCHIVE_NAME_RE = /^[a-z0-9_][a-z0-9_.-]{0,90}\.(?:tre|toc)$/;
const CFG_NAME_RE = /^[a-z0-9_][a-z0-9_.-]{0,63}\.cfg$/;
const ARG_RE = /^(?:--|@[a-z0-9_][a-z0-9_.-]{0,63}\.cfg)$/;
const PRESENTS = ['canvas', 'draw'];

const ERROR_SCHEMA = expectedCode => strictObj({ error: exact(expectedCode) });

const CONFIG_PREBOOT_SCHEMA = strictObj({
  ready: exact(false),
  edition: exact(null),
  profileNamespace: exact(null),
});

const configReadySchema = (edition, port) => strictObj({
  ready: exact(true),
  edition: exact(edition),
  entry: regex(ENTRY_RE),
  present: oneOf(PRESENTS),
  cfgs: arrayOf(regex(CFG_NAME_RE), { min: 1 }),
  args: arrayOf(regex(ARG_RE), { min: 1 }),
  profileNamespace: regex(new RegExp(`^swg-v1-${edition}-[0-9a-f]{12}$`)),
  udp: exact(`ws://127.0.0.1:${port}/udp`),
  archives: bool,
  bootId: regex(HEX32),
});

const STATUS_PREBOOT_SCHEMA = port => strictObj({
  ready: exact(false),
  edition: exact(null),
  entry: regex(ENTRY_RE),
  present: oneOf(PRESENTS),
  cfgs: arrayOf(str, { min: 0, max: 0 }),
  args: arrayOf(str, { min: 0, max: 0 }),
  profileNamespace: exact(null),
  archivesConfigured: bool,
  udp: exact(`ws://127.0.0.1:${port}/udp`),
});

const statusReadySchema = (edition, port) => strictObj({
  ready: exact(true),
  edition: exact(edition),
  entry: regex(ENTRY_RE),
  present: oneOf(PRESENTS),
  cfgs: arrayOf(regex(CFG_NAME_RE), { min: 1 }),
  args: arrayOf(regex(ARG_RE), { min: 1 }),
  profileNamespace: regex(new RegExp(`^swg-v1-${edition}-[0-9a-f]{12}$`)),
  archivesConfigured: bool,
  udp: exact(`ws://127.0.0.1:${port}/udp`),
});

const UDP_STATS_SCHEMA = strictObj({
  activeSessions: safeUint,
  packetsIn: safeUint,
  packetsOut: safeUint,
  bytesIn: safeUint,
  bytesOut: safeUint,
  droppedPackets: safeUint,
  rejectedOrigins: safeUint,
});

const MANIFEST_FILE_SCHEMA = strictObj({
  name: regex(ARCHIVE_NAME_RE),
  id: regex(HEX32),
  bytes: intRange(36, 2147483647),
  priority: nullable(intRange(0, 99)),
});

const MANIFEST_LOOSE_SCHEMA = strictObj({
  name: (v, path) => {
    str(v, path);
    assert.ok(v.length > 0 && v.length < 260, `${path}: invalid length ${v.length}`);
  },
  id: regex(HEX32),
  bytes: intRange(1, 2147483647),
});

const manifestSchema = (edition, { withLoose = false } = {}) => strictObj({
  version: exact(1),
  edition: exact(edition),
  files: arrayOf(MANIFEST_FILE_SCHEMA, { min: 1, max: 512 }),
  ...(withLoose ? { loose: arrayOf(MANIFEST_LOOSE_SCHEMA, { min: 1, max: 1024 }) } : {}),
});

function assertNoHostPaths(rawBody, f) {
  for (const fragment of [f.root, f.app, f.game, '/tmp', '/home', '/mnt', '\\']) {
    assert.equal(rawBody.includes(fragment), false, `response leaked host path fragment: ${fragment}`);
  }
}

function assertNativeJsonHeaders(res) {
  assert.equal(res.headers.get('content-type'), 'application/json');
  assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(res.headers.get('cross-origin-embedder-policy'), 'require-corp');
  assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
}

function assertUniqueIds(manifest) {
  const seen = new Set();
  for (const row of manifest.files) {
    assert.equal(seen.has(row.id), false, `duplicate archive id: ${row.id}`);
    seen.add(row.id);
  }
  if (manifest.loose) {
    let last = '';
    for (const row of manifest.loose) {
      assert.equal(seen.has(row.id), false, `duplicate loose id: ${row.id}`);
      assert.ok(row.name > last, `loose rows must be strictly sorted: ${row.name} <= ${last}`);
      seen.add(row.id);
      last = row.name;
    }
  }
}

function makeFixture(t, { withPins = true, withLoose = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'swg-native-api-schemas-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app');
  const game = join(root, 'game');
  mkdirSync(app);
  mkdirSync(game);

  writeFileSync(join(app, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  writeFileSync(join(app, 'SwgClient.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));

  const toc = Buffer.from('TOC schema fixture\n'.repeat(6));
  const tre = Buffer.alloc(4096 + 256);
  for (let i = 0; i < tre.length; i++) tre[i] = (i * 31) & 0xff;
  tre.writeUInt32LE(4096, 12);
  tre.writeUInt32LE(100, 20);
  tre.writeUInt32LE(28, 28);
  const srcTre = Buffer.alloc(64, 0x22);
  const hdTre = Buffer.alloc(64, 0x55);

  writeFileSync(join(game, 'sku0_client.toc'), toc);
  writeFileSync(join(game, 'data_schema_00.tre'), tre);
  writeFileSync(join(game, 'source_schema_00.tre'), srcTre);
  writeFileSync(join(game, 'hd_schema_00.tre'), hdTre);
  writeFileSync(join(game, 'client.cfg'), '.include "login.cfg"\n');
  writeFileSync(join(game, 'custom.cfg'), '[SharedFile]\nsearchTOC_00_0=sku0_client.toc\n');
  writeFileSync(join(game, 'remaster_gfx.cfg'), '[ClientGraphics]\n');
  writeFileSync(join(game, 'nextgen.cfg'), '[NextGen]\n');

  if (withPins) {
    const pins = [
      { name: 'sku0_client.toc', role: 'stock', priority: 0, bytes: toc.length, head: toc.length, sha256: sha(toc) },
      {
        name: 'data_schema_00.tre',
        role: 'stock',
        priority: null,
        bytes: tre.length,
        head: 36,
        sha256: sha(tre.subarray(0, 36)),
        indexHash: sha(tre.subarray(4096, 4096 + 128)),
      },
      { name: 'source_schema_00.tre', role: 'source', priority: 20, bytes: srcTre.length, head: 36, sha256: sha(srcTre.subarray(0, 36)) },
      { name: 'hd_schema_00.tre', role: 'hd', priority: 60, bytes: hdTre.length, head: 36, sha256: sha(hdTre.subarray(0, 36)) },
    ];
    writeFileSync(join(app, 'indices.json'), JSON.stringify(pins));
  }

  if (withLoose) {
    const defaultLights = Buffer.alloc(24, 0x11);
    const uiFile = Buffer.alloc(128, 0x33);
    mkdirSync(join(game, 'ui'), { recursive: true });
    writeFileSync(join(game, 'defaultLights.iff'), defaultLights);
    writeFileSync(join(game, 'ui/ui_schema_test.ui'), uiFile);
    writeFileSync(join(app, 'loose.json'), JSON.stringify([
      { name: 'defaultLights.iff', bytes: defaultLights.length, sha256: sha(defaultLights) },
      { name: 'ui/ui_schema_test.ui', bytes: uiFile.length, sha256: sha(uiFile) },
    ]));
  }

  return { root, app, game };
}

async function startGateway(t, f, { ready = true, edition = 'historical', present = 'canvas' } = {}) {
  const state = { ready, folder: f.game, edition };
  const game = { requireAssets: async () => ({ edition: state.edition }), status: async () => state };
  const server = gateway({ host: '127.0.0.1', port: 41002 }, game, { native: { appDir: f.app, present } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  const getJson = async (path, expectedStatus, headers = {}) => {
    const res = await fetch(origin + path, { headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin', ...headers } });
    assert.equal(res.status, expectedStatus, `${path}: expected HTTP ${expectedStatus}, got ${res.status}`);
    assertNativeJsonHeaders(res);
    const rawBody = await res.text();
    assertNoHostPaths(rawBody, f);
    return JSON.parse(rawBody);
  };
  return { state, port, getJson };
}

test('pre-boot mode locks exact schemas across all 4 /native/*.json APIs', async t => {
  const f = makeFixture(t);
  const { port, getJson } = await startGateway(t, f, { ready: false });

  const config = await getJson('/native/config.json', 200);
  CONFIG_PREBOOT_SCHEMA(config, 'config.json');

  const status = await getJson('/native/status.json', 200);
  STATUS_PREBOOT_SCHEMA(port)(status, 'status.json');
  assert.equal(status.archivesConfigured, true);

  const stats = await getJson('/native/udp-stats.json', 200);
  UDP_STATS_SCHEMA(stats, 'udp-stats.json');
  for (const [k, v] of Object.entries(stats)) assert.equal(v, 0, `udp-stats.${k} expected 0`);

  const manifest = await getJson('/native/archive/manifest', 409, { 'X-SWG-Archive': 'range-v1' });
  ERROR_SCHEMA('gameFiles')(manifest, 'archive/manifest');
});

test('historical mode locks exact schemas and excludes HD/source/loose fields', async t => {
  const f = makeFixture(t, { withLoose: true });
  const { port, getJson } = await startGateway(t, f, { ready: true, edition: 'historical', present: 'draw' });

  const config = await getJson('/native/config.json', 200);
  configReadySchema('historical', port)(config, 'config.json');
  assert.deepStrictEqual(config.cfgs, ['client.cfg', 'historical.cfg']);
  assert.deepStrictEqual(config.args, ['--', '@historical.cfg']);
  assert.equal(config.present, 'draw');
  assert.equal(config.archives, true);

  const status = await getJson('/native/status.json', 200);
  statusReadySchema('historical', port)(status, 'status.json');
  assert.equal('bootId' in status, false);
  assert.equal('archives' in status, false);
  assert.equal(status.archivesConfigured, config.archives);
  for (const key of ['ready', 'edition', 'entry', 'present', 'cfgs', 'args', 'profileNamespace', 'udp']) {
    assert.deepStrictEqual(status[key], config[key], `status.${key} != config.${key}`);
  }

  const stats = await getJson('/native/udp-stats.json', 200);
  UDP_STATS_SCHEMA(stats, 'udp-stats.json');

  const manifest = await getJson('/native/archive/manifest', 200, { 'X-SWG-Archive': 'range-v1' });
  manifestSchema('historical', { withLoose: false })(manifest, 'archive/manifest');
  assertUniqueIds(manifest);
  assert.deepStrictEqual(manifest.files.map(r => r.name), ['sku0_client.toc', 'data_schema_00.tre']);
});

test('hd mode locks exact schemas without loose.json', async t => {
  const f = makeFixture(t, { withLoose: false });
  const { port, getJson } = await startGateway(t, f, { ready: true, edition: 'hd', present: 'canvas' });

  const config = await getJson('/native/config.json', 200);
  configReadySchema('hd', port)(config, 'config.json');
  assert.deepStrictEqual(config.cfgs, ['client.cfg', 'custom.cfg', 'remaster_gfx.cfg', 'nextgen.cfg']);
  assert.deepStrictEqual(config.args, ['--', '@custom.cfg', '@remaster_gfx.cfg']);
  assert.equal(config.archives, true);

  const status = await getJson('/native/status.json', 200);
  statusReadySchema('hd', port)(status, 'status.json');
  assert.equal(status.archivesConfigured, config.archives);
  for (const key of ['ready', 'edition', 'entry', 'present', 'cfgs', 'args', 'profileNamespace', 'udp']) {
    assert.deepStrictEqual(status[key], config[key], `status.${key} != config.${key}`);
  }

  const stats = await getJson('/native/udp-stats.json', 200);
  UDP_STATS_SCHEMA(stats, 'udp-stats.json');

  const manifest = await getJson('/native/archive/manifest', 200, { 'X-SWG-Archive': 'range-v1' });
  manifestSchema('hd', { withLoose: false })(manifest, 'archive/manifest');
  assertUniqueIds(manifest);
  assert.deepStrictEqual(
    manifest.files.map(r => r.name),
    ['sku0_client.toc', 'data_schema_00.tre', 'source_schema_00.tre', 'hd_schema_00.tre'],
  );
});

test('hd mode with loose.json locks exact manifest schema including sorted unique loose rows', async t => {
  const f = makeFixture(t, { withLoose: true });
  const { getJson } = await startGateway(t, f, { ready: true, edition: 'hd' });

  const manifest = await getJson('/native/archive/manifest', 200, { 'X-SWG-Archive': 'range-v1' });
  manifestSchema('hd', { withLoose: true })(manifest, 'archive/manifest');
  assertUniqueIds(manifest);
  assert.deepStrictEqual(manifest.loose.map(r => r.name), ['defaultLights.iff', 'ui/ui_schema_test.ui']);
});

test('zero-extra-field guarantee rejects polluted udpStats and reports noCatalog schema cleanly', async t => {
  const f = makeFixture(t, { withPins: false });
  const { port, getJson } = await startGateway(t, f, { ready: true, edition: 'hd' });

  const status = await getJson('/native/status.json', 200);
  statusReadySchema('hd', port)(status, 'status.json');
  assert.equal(status.archivesConfigured, false);

  const noCat = await getJson('/native/archive/manifest', 503, { 'X-SWG-Archive': 'range-v1' });
  ERROR_SCHEMA('noCatalog')(noCat, 'archive/manifest(noCatalog)');

  const route = createNativeApp({
    appDir: f.app,
    game: { status: async () => ({ ready: false, folder: null, edition: 'historical' }) },
    udpStats: () => ({
      activeSessions: 1,
      packetsIn: -3,
      packetsOut: 2.5,
      bytesIn: 64,
      bytesOut: 'bad',
      droppedPackets: Number.NaN,
      rejectedOrigins: 4,
      extraLeak: f.root,
    }),
  });
  const server = createServer(async (req, res) => {
    if (await route(req, res)) return;
    res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const localPort = server.address().port;
  const res = await fetch(`http://127.0.0.1:${localPort}/native/udp-stats.json`, {
    headers: { Origin: `http://127.0.0.1:${localPort}`, 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal(res.status, 200);
  assertNativeJsonHeaders(res);
  const rawBody = await res.text();
  assertNoHostPaths(rawBody, f);
  const stats = JSON.parse(rawBody);
  UDP_STATS_SCHEMA(stats, 'udp-stats(polluted)');
  assert.deepStrictEqual(stats, {
    activeSessions: 1,
    packetsIn: 0,
    packetsOut: 0,
    bytesIn: 64,
    bytesOut: 0,
    droppedPackets: 0,
    rejectedOrigins: 4,
  });

  // Guard the validator itself against silent extra-field drift.
  assert.throws(() => UDP_STATS_SCHEMA({ ...stats, unexpected: true }, 'extra'), /exact keys mismatch/);
  assert.throws(() => CONFIG_PREBOOT_SCHEMA({ ready: false, edition: null, profileNamespace: null, bootId: '0'.repeat(32) }, 'extra'), /exact keys mismatch/);
  assert.throws(() => strictObj({ ok: regex(HEX12) })({ ok: 'not-hex' }, 'bad'), /did not match/);
});

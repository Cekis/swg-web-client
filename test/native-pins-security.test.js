import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildCatalog,
  createNativeApp,
  looseRootSizes,
  parsePins,
  validateLoose,
} from '../lib/native-app.js';

const sha = data => createHash('sha256').update(data).digest('hex');

const INT_MAX = 2147483647;
const MAX_HEAD = 16 * 1024 * 1024;
const MAX_INDEX = 8 * 1024 * 1024;
const SIDECAR_MAX = 524288;
const MAX_LOOSE_FILE = 4194304;
const MAX_LOOSE_TOTAL = 33554432;
const VALID_SHA = 'a'.repeat(64);
const ALT_SHA = '0123456789abcdef'.repeat(4);

function pinRow(overrides = {}) {
  return {
    name: 'sku0_client.tre',
    role: 'stock',
    priority: 0,
    bytes: 64,
    head: 36,
    sha256: VALID_SHA,
    ...overrides,
  };
}

function makeTempDir(t, prefix = 'native-pins-sec-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeTre({
  size = 128,
  indexOffset = 36,
  fileCountBytes = 24,
  nameBytes = 16,
} = {}) {
  const buf = Buffer.alloc(size, 0x33);
  buf.write('EERT5000', 0, 'ascii');
  buf.writeUInt32LE(indexOffset, 12);
  buf.writeUInt32LE(fileCountBytes, 20);
  buf.writeUInt32LE(nameBytes, 28);
  return buf;
}

function makeNativeFixture(t, { withIndices = true, withLoose = false, treData } = {}) {
  const root = makeTempDir(t);
  const app = join(root, 'app');
  const game = join(root, 'game');
  const external = join(root, 'external');
  mkdirSync(app);
  mkdirSync(game);
  mkdirSync(external);

  writeFileSync(join(app, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  writeFileSync(join(app, 'SwgClient.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));

  const tre = treData ?? makeTre();
  writeFileSync(join(game, 'sku0_client.tre'), tre);
  writeFileSync(join(game, 'client.cfg'), '[Client]\nmaxFps=60\n');
  writeFileSync(join(game, 'custom.cfg'), '[SharedFile]\nsearchTree_00_0=sku0_client.tre\n');

  const pins = [
    {
      name: 'sku0_client.tre',
      role: 'stock',
      priority: 0,
      bytes: tre.length,
      head: 36,
      sha256: sha(tre.subarray(0, 36)),
    },
  ];
  const pinsText = JSON.stringify(pins);
  if (withIndices) writeFileSync(join(app, 'indices.json'), pinsText);

  let looseRows;
  let looseText;
  if (withLoose) {
    mkdirSync(join(game, 'ui'), { recursive: true });
    const uiData = Buffer.alloc(64, 0x55);
    writeFileSync(join(game, 'ui/root.ui'), uiData);
    looseRows = [{ name: 'ui/root.ui', bytes: uiData.length, sha256: sha(uiData) }];
    looseText = JSON.stringify(looseRows);
    writeFileSync(join(app, 'loose.json'), looseText);
  }

  return { root, app, game, external, tre, pins, pinsText, looseRows, looseText };
}

function invokeRoute(route, {
  url = '/native/archive/manifest',
  method = 'GET',
  port = 8787,
  headers = {},
} = {}) {
  return new Promise(resolve => {
    let status = 0;
    let resHeaders = {};
    const chunks = [];
    const req = {
      url,
      method,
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
        resolve({
          status,
          headers: resHeaders,
          body,
          text: () => body.toString('utf8'),
          json: () => JSON.parse(body.toString('utf8')),
        });
      },
      destroy() {
        resolve({ status, headers: resHeaders, body: Buffer.concat(chunks), destroyed: true });
      },
    };
    Promise.resolve(route(req, res)).catch(err => resolve({ status: 0, error: err }));
  });
}

function createRoute(app, game, edition = 'hd', extra = {}) {
  return createNativeApp({
    appDir: app,
    game: { status: async () => ({ ready: true, folder: game, edition }) },
    ...extra,
  });
}

// ---------------------------------------------------------------------------
// parsePins()
// ---------------------------------------------------------------------------

test('parsePins rejects malformed JSON, non-arrays, empty array, and >512 rows', () => {
  for (const raw of ['', ' ', 'not json', '{"a":1,}', '[', undefined]) {
    assert.throws(() => parsePins(raw), SyntaxError);
  }
  for (const nonArray of ['null', 'true', 'false', '0', '42', '"str"', '{}', '{"0":{}}', '[]']) {
    assert.throws(() => parsePins(nonArray), /invalid archive pins/);
  }
  for (const badRow of ['[null]', '[false]', '[1]', '["x"]', '[[]]']) {
    assert.throws(() => parsePins(badRow), /invalid archive pin/);
  }

  // Exact upper bound: 512 unique valid rows pass; 513 fail.
  const rows512 = Array.from({ length: 512 }, (_, i) =>
    pinRow({ name: `pack_${String(i).padStart(3, '0')}.tre`, priority: i % 100 }),
  );
  assert.equal(parsePins(JSON.stringify(rows512)).length, 512);

  const rows513 = [...rows512, pinRow({ name: 'pack_512.tre', priority: 0 })];
  assert.throws(() => parsePins(JSON.stringify(rows513)), /invalid archive pins/);
});

test('parsePins enforces name regex, traversal, extension, length, and uniqueness', () => {
  const validNames = [
    'a.tre',
    '0.toc',
    '_leading.tre',
    'a.b.c.tre',
    'foo_bar-123.toc',
    `${'a'.repeat(91)}.tre`, // 1 + 90 stem chars = 95 total
    `${'z'.repeat(91)}.toc`,
  ];
  for (const name of validNames) {
    assert.equal(parsePins(JSON.stringify([pinRow({ name })]))[0].name, name, name);
  }

  const invalidNames = [
    '',
    '.tre',
    '.toc',
    '..',
    '../a.tre',
    'a..b.tre',
    'a...tre',
    'dir/a.tre',
    'dir\\a.tre',
    '/a.tre',
    '.hidden.tre',
    '-dash.tre',
    'Upper.tre',
    'a.TRE',
    'a.TOC',
    'a.zip',
    'a.cfg',
    'a.tre.bak',
    'a.tre ',
    ' a.tre',
    'a.tre\n',
    'a\0.tre',
    'a b.tre',
    'a:b.tre',
    'a$b.tre',
    `${'a'.repeat(92)}.tre`, // 92 stem chars = 96 total
    `${'b'.repeat(92)}.toc`,
    123,
    null,
    undefined,
    ['a.tre'],
  ];
  for (const name of invalidNames) {
    assert.throws(
      () => parsePins(JSON.stringify([pinRow({ name })])),
      /invalid archive pin/,
      `expected rejection for name=${JSON.stringify(name)}`,
    );
  }

  // Duplicate names (even with different metadata) are rejected.
  assert.throws(
    () => parsePins(JSON.stringify([
      pinRow({ name: 'dup.tre', role: 'stock', priority: 0, bytes: 40 }),
      pinRow({ name: 'dup.tre', role: 'hd', priority: 60, bytes: 80 }),
    ])),
    /invalid archive pin/,
  );
});

test('parsePins enforces role, priority, bytes, head, sha256, and indexHash boundaries', () => {
  // Roles.
  for (const role of ['stock', 'source', 'hd']) {
    assert.equal(parsePins(JSON.stringify([pinRow({ role })]))[0].role, role);
  }
  for (const role of ['historical', 'base', 'STOCK', 'HD', '', 'hd ', null, undefined, 0]) {
    assert.throws(
      () => parsePins(JSON.stringify([pinRow({ role })])),
      /invalid archive pin/,
      `role=${JSON.stringify(role)}`,
    );
  }

  // Priority: null or integer 0..99.
  for (const priority of [null, 0, 1, 50, 99]) {
    assert.equal(parsePins(JSON.stringify([pinRow({ priority })]))[0].priority, priority);
  }
  for (const priority of [-1, 100, 1.5, -0.1, '0', '99', true, false, undefined, []]) {
    assert.throws(
      () => parsePins(JSON.stringify([pinRow({ priority })])),
      /invalid archive pin/,
      `priority=${JSON.stringify(priority)}`,
    );
  }

  // Bytes: integer 36..INT_MAX.
  for (const bytes of [36, 37, MAX_HEAD, INT_MAX]) {
    assert.equal(parsePins(JSON.stringify([pinRow({ bytes, head: 36 })]))[0].bytes, bytes);
  }
  for (const bytes of [35, 0, -1, -36, 36.5, '64', null, undefined, INT_MAX + 1]) {
    assert.throws(
      () => parsePins(JSON.stringify([pinRow({ bytes, head: 1 })])),
      /invalid archive pin/,
      `bytes=${JSON.stringify(bytes)}`,
    );
  }

  // Head: integer 1..min(bytes, MAX_HEAD).
  assert.equal(parsePins(JSON.stringify([pinRow({ bytes: 36, head: 1 })]))[0].head, 1);
  assert.equal(parsePins(JSON.stringify([pinRow({ bytes: 36, head: 36 })]))[0].head, 36);
  assert.equal(parsePins(JSON.stringify([pinRow({ bytes: MAX_HEAD, head: MAX_HEAD })]))[0].head, MAX_HEAD);
  assert.equal(parsePins(JSON.stringify([pinRow({ bytes: INT_MAX, head: MAX_HEAD })]))[0].head, MAX_HEAD);
  for (const [bytes, head] of [
    [64, 0],
    [64, -1],
    [64, 1.5],
    [64, '36'],
    [64, null],
    [64, undefined],
    [64, 65],
    [MAX_HEAD + 1, MAX_HEAD + 1],
    [INT_MAX, MAX_HEAD + 1],
  ]) {
    assert.throws(
      () => parsePins(JSON.stringify([pinRow({ bytes, head })])),
      /invalid archive pin/,
      `bytes=${bytes}, head=${JSON.stringify(head)}`,
    );
  }

  // sha256: exact lowercase 64-hex string.
  assert.equal(parsePins(JSON.stringify([pinRow({ sha256: ALT_SHA })]))[0].sha256, ALT_SHA);
  for (const badSha of [
    '',
    'A'.repeat(64),
    'a'.repeat(63),
    'a'.repeat(65),
    'g'.repeat(64),
    ` ${VALID_SHA}`,
    `${VALID_SHA}\n`,
    null,
    undefined,
    0,
    true,
  ]) {
    assert.throws(
      () => parsePins(JSON.stringify([pinRow({ sha256: badSha })])),
      /invalid archive pin/,
      `sha256=${JSON.stringify(badSha)}`,
    );
  }

  // indexHash: null, omitted (undefined), or exact lowercase 64-hex string.
  assert.equal(parsePins(JSON.stringify([pinRow({ indexHash: null })]))[0].indexHash, null);
  assert.equal(parsePins(JSON.stringify([pinRow({ indexHash: undefined })]))[0].indexHash, undefined);
  assert.equal(parsePins(JSON.stringify([pinRow({ indexHash: ALT_SHA })]))[0].indexHash, ALT_SHA);
  for (const badIdx of [
    '',
    'A'.repeat(64),
    'a'.repeat(63),
    'a'.repeat(65),
    'z'.repeat(64),
    `${VALID_SHA} `,
    `${VALID_SHA}\n`,
    0,
    false,
    {},
    [],
  ]) {
    assert.throws(
      () => parsePins(JSON.stringify([pinRow({ indexHash: badIdx })])),
      /invalid archive pin/,
      `indexHash=${JSON.stringify(badIdx)}`,
    );
  }
});

// ---------------------------------------------------------------------------
// loadPins() (exercised via createNativeApp)
// ---------------------------------------------------------------------------

test('loadPins handles missing, symlink, empty, oversized, directory, FIFO, and bad JSON', async t => {
  // Missing indices.json -> unconfigured (archives: false).
  const missing = makeNativeFixture(t, { withIndices: false });
  const missingRoute = createRoute(missing.app, missing.game);
  const cfg = await invokeRoute(missingRoute, { url: '/native/config.json' });
  assert.equal(cfg.status, 200);
  assert.equal(cfg.json().archives, false);

  // Symlink pointing to valid external indices.json -> rejected.
  const symValid = makeNativeFixture(t, { withIndices: false });
  const extValid = join(symValid.external, 'indices.json');
  writeFileSync(extValid, symValid.pinsText);
  symlinkSync(extValid, join(symValid.app, 'indices.json'));
  assert.throws(() => createRoute(symValid.app, symValid.game), /SWG_NATIVE_APP indices\.json is invalid\./);

  // Symlink pointing to invalid JSON -> rejected.
  const symBad = makeNativeFixture(t, { withIndices: false });
  const extBad = join(symBad.external, 'bad.json');
  writeFileSync(extBad, '{bad');
  symlinkSync(extBad, join(symBad.app, 'indices.json'));
  assert.throws(() => createRoute(symBad.app, symBad.game), /SWG_NATIVE_APP indices\.json is invalid\./);

  // Dangling symlink -> rejected.
  const symDang = makeNativeFixture(t, { withIndices: false });
  symlinkSync(join(symDang.external, 'nonexistent.json'), join(symDang.app, 'indices.json'));
  assert.throws(() => createRoute(symDang.app, symDang.game), /SWG_NATIVE_APP indices\.json is invalid\./);

  // Empty file -> rejected.
  const empty = makeNativeFixture(t, { withIndices: false });
  writeFileSync(join(empty.app, 'indices.json'), '');
  assert.throws(() => createRoute(empty.app, empty.game), /SWG_NATIVE_APP indices\.json is invalid\./);

  // Exact 512 KiB (actual loadPins cap = 524288) -> accepted.
  const exactCap = makeNativeFixture(t, { withIndices: false });
  const padded = exactCap.pinsText + ' '.repeat(SIDECAR_MAX - Buffer.byteLength(exactCap.pinsText));
  assert.equal(Buffer.byteLength(padded), SIDECAR_MAX);
  writeFileSync(join(exactCap.app, 'indices.json'), padded);
  const exactRoute = createRoute(exactCap.app, exactCap.game);
  assert.equal((await invokeRoute(exactRoute, { url: '/native/config.json' })).json().archives, true);

  // Oversized: 512 KiB + 1 (loadPins cap) and MAX_INDEX + 1 (8 MiB + 1) -> rejected.
  const over = makeNativeFixture(t, { withIndices: false });
  writeFileSync(join(over.app, 'indices.json'), exactCap.pinsText + ' '.repeat(SIDECAR_MAX + 1 - Buffer.byteLength(exactCap.pinsText)));
  assert.throws(() => createRoute(over.app, over.game), /SWG_NATIVE_APP indices\.json is invalid\./);
  writeFileSync(join(over.app, 'indices.json'), Buffer.alloc(MAX_INDEX + 1, 0x20));
  assert.throws(() => createRoute(over.app, over.game), /SWG_NATIVE_APP indices\.json is invalid\./);

  // Directory instead of regular file -> rejected.
  const dirCase = makeNativeFixture(t, { withIndices: false });
  mkdirSync(join(dirCase.app, 'indices.json'));
  assert.throws(() => createRoute(dirCase.app, dirCase.game), /SWG_NATIVE_APP indices\.json is invalid\./);

  // FIFO (named pipe) -> rejected immediately without blocking (size === 0n).
  const fifoCase = makeNativeFixture(t, { withIndices: false });
  const fifoPath = join(fifoCase.app, 'indices.json');
  const mk = spawnSync('mkfifo', [fifoPath]);
  if (mk.status === 0) {
    assert.throws(() => createRoute(fifoCase.app, fifoCase.game), /SWG_NATIVE_APP indices\.json is invalid\./);
  }

  // Malformed JSON and valid JSON failing parsePins -> rejected.
  const badJson = makeNativeFixture(t, { withIndices: false });
  for (const content of ['not json', '[]', JSON.stringify([pinRow({ sha256: 'bad' })])]) {
    writeFileSync(join(badJson.app, 'indices.json'), content);
    assert.throws(() => createRoute(badJson.app, badJson.game), /SWG_NATIVE_APP indices\.json is invalid\./);
  }

  // Explicit `pins` parameter bypasses loadPins and propagates raw parsePins errors.
  const directErr = makeNativeFixture(t, { withIndices: false });
  assert.throws(() => createRoute(directErr.app, directErr.game, 'hd', { pins: '[]' }), /invalid archive pins/);
});

test('loadPins valid file round-trip serves manifest and keeps indices.json private', async t => {
  const f = makeNativeFixture(t, { withIndices: true });
  const route = createRoute(f.app, f.game, 'historical');

  const cfg = await invokeRoute(route, { url: '/native/config.json' });
  assert.equal(cfg.status, 200);
  assert.equal(cfg.json().archives, true);

  const manifestRes = await invokeRoute(route, {
    url: '/native/archive/manifest',
    headers: { 'x-swg-archive': 'range-v1' },
  });
  assert.equal(manifestRes.status, 200);
  const manifest = manifestRes.json();
  assert.equal(manifest.version, 1);
  assert.equal(manifest.edition, 'historical');
  assert.equal(manifest.files.length, 1);
  assert.equal(manifest.files[0].name, 'sku0_client.tre');
  assert.equal(manifest.files[0].bytes, f.tre.length);
  assert.equal(manifest.files[0].priority, 0);
  assert.match(manifest.files[0].id, /^[0-9a-f]{32}$/);

  const rawSidecar = await invokeRoute(route, { url: '/native/indices.json' });
  assert.equal(rawSidecar.status, 404);
});

// ---------------------------------------------------------------------------
// validateLoose() & looseRootSizes
// ---------------------------------------------------------------------------

test('looseRootSizes exposes the four exact case-sensitive HD root profiles', () => {
  assert.equal(looseRootSizes.size, 4);
  assert.deepEqual([...looseRootSizes.entries()], [
    ['defaultLights.iff', 24],
    ['footstep_surface_map.json', 22926],
    ['pbr_materials.json', 27316],
    ['reverb_zones.json', 2733894],
  ]);
});

test('validateLoose accepts valid root and looseTypes entries and enforces edition gating', () => {
  // undefined rows allowed on every edition.
  for (const edition of ['historical', 'source', 'hd']) {
    assert.deepEqual(validateLoose(undefined, edition), []);
  }
  // Any defined rows rejected outside hd.
  for (const edition of ['historical', 'source', 'HD', '', undefined]) {
    assert.throws(() => validateLoose([], edition), /invalid loose file selection/);
    assert.throws(() => validateLoose([{ name: 'ui/a.ui', bytes: 64 }], edition), /invalid loose file selection/);
  }
  // Non-array, empty array, null rows rejected for hd.
  for (const bad of [null, {}, '[]', 42, []]) {
    assert.throws(() => validateLoose(bad, 'hd'), /invalid loose file selection/);
  }
  for (const badRow of [null, undefined, 0, 'ui/a.ui', []]) {
    assert.throws(() => validateLoose([badRow], 'hd'), /invalid loose file row/);
  }

  // All four root files pass with exact lengths (including defaultLights.iff at 24 < 36).
  const rootEntries = [...looseRootSizes.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, bytes]) => ({ name, bytes }));
  assert.equal(validateLoose(rootEntries, 'hd').length, 4);

  // All 8 looseTypes patterns pass (sorted by UTF-16 code units).
  const validTyped = [
    'appearance/mesh/part_01.apt',
    'appearance/part-02.flr',
    'appearance/sub/a/b.lod',
    'appearance/sub/c.msh',
    'appearance/sub/d.swh',
    'clientdata/ship/wing_01.cdf',
    'customization/face_01.iff',
    'datatables/combat/tbl_01.iff',
    'misc/config_01.iff',
    'object/tangible/item_01.iff',
    'shader/water_01.sht',
    'string/en/ui_01.stf',
    'texture/albedo_01.dds',
    'ui/hud_01.inc',
    'ui/hud_02.ui',
  ].map(name => ({ name, bytes: 36 }));
  assert.equal(validateLoose(validTyped, 'hd').length, validTyped.length);
});

test('validateLoose rejects traversal, bad extensions, wrong case, size mismatches, duplicates, and unsorted rows', () => {
  const invalidPaths = [
    // Traversal and slash tricks.
    '../ui/a.ui',
    'ui/../a.ui',
    'ui/../../a.ui',
    'ui/./a.ui',
    'ui//a.ui',
    '/ui/a.ui',
    'ui\\a.ui',
    'appearance/a/../b.msh',
    'defaultLights.iff/..',
    // Case sensitivity on root files and typed paths.
    'defaultlights.iff',
    'DEFAULTLIGHTS.IFF',
    'Footstep_surface_map.json',
    'Pbr_Materials.json',
    'reverb_zones.JSON',
    'UI/a.ui',
    'ui/A.ui',
    'ui/a.UI',
    // Bad extensions or disallowed nesting depth.
    'ui/a.iff',
    'ui/sub/a.ui',
    'ui/.ui',
    'shader/a.dds',
    'shader/sub/a.sht',
    'texture/a.png',
    'texture/sub/a.dds',
    'customization/sub/a.iff',
    'misc/sub/a.iff',
    'appearance/a.obj',
    'clientdata/a.iff',
    'string/a.txt',
    'unknown/a.iff',
    'a.iff',
    'a.json',
    'ui/a.ui\n',
    'ui/a.ui\0',
    'ui/a b.ui',
  ];
  for (const name of invalidPaths) {
    assert.throws(
      () => validateLoose([{ name, bytes: 64 }], 'hd'),
      /invalid loose file row/,
      `expected rejection for loose name=${JSON.stringify(name)}`,
    );
  }

  // Exact root size mismatch (size - 1 and size + 1).
  for (const [name, size] of looseRootSizes.entries()) {
    assert.throws(() => validateLoose([{ name, bytes: size - 1 }], 'hd'), /invalid loose file row/);
    assert.throws(() => validateLoose([{ name, bytes: size + 1 }], 'hd'), /invalid loose file row/);
  }

  // Non-root bytes boundaries: 36..4194304.
  assert.equal(validateLoose([{ name: 'ui/a.ui', bytes: 36 }], 'hd')[0].bytes, 36);
  assert.equal(validateLoose([{ name: 'ui/a.ui', bytes: MAX_LOOSE_FILE }], 'hd')[0].bytes, MAX_LOOSE_FILE);
  for (const bytes of [35, 0, -1, 36.5, '64', null, undefined, MAX_LOOSE_FILE + 1]) {
    assert.throws(
      () => validateLoose([{ name: 'ui/a.ui', bytes }], 'hd'),
      /invalid loose file row/,
      `bytes=${JSON.stringify(bytes)}`,
    );
  }

  // Name length boundary: 259 allowed, 260 rejected.
  const name259 = `object/${'a'.repeat(259 - 'object/'.length - '.iff'.length)}.iff`;
  const name260 = `object/${'a'.repeat(260 - 'object/'.length - '.iff'.length)}.iff`;
  assert.equal(name259.length, 259);
  assert.equal(name260.length, 260);
  assert.equal(validateLoose([{ name: name259, bytes: 36 }], 'hd')[0].name, name259);
  assert.throws(() => validateLoose([{ name: name260, bytes: 36 }], 'hd'), /invalid loose file row/);

  // Duplicates and descending order both rejected by name <= last.
  assert.throws(
    () => validateLoose([
      { name: 'ui/a.ui', bytes: 64 },
      { name: 'ui/a.ui', bytes: 64 },
    ], 'hd'),
    /invalid loose file row/,
  );
  assert.throws(
    () => validateLoose([
      { name: 'ui/b.ui', bytes: 64 },
      { name: 'ui/a.ui', bytes: 64 },
    ], 'hd'),
    /invalid loose file row/,
  );

  // Total size cap: exact 32 MiB allowed, 32 MiB + 1 (or +24) rejected.
  const eightMax = Array.from({ length: 8 }, (_, i) => ({
    name: `texture/t_${i}.dds`,
    bytes: MAX_LOOSE_FILE,
  }));
  assert.equal(eightMax.reduce((s, r) => s + r.bytes, 0), MAX_LOOSE_TOTAL);
  assert.equal(validateLoose(eightMax, 'hd').length, 8);
  assert.throws(
    () => validateLoose([{ name: 'defaultLights.iff', bytes: 24 }, ...eightMax], 'hd'),
    /invalid loose file row/,
  );

  // Row count cap: 1024 allowed, 1025 rejected.
  const rows1024 = Array.from({ length: 1024 }, (_, i) => ({
    name: `ui/f_${String(i).padStart(4, '0')}.ui`,
    bytes: 36,
  }));
  assert.equal(validateLoose(rows1024, 'hd').length, 1024);
  assert.throws(
    () => validateLoose([...rows1024, { name: 'ui/f_1024.ui', bytes: 36 }], 'hd'),
    /invalid loose file selection/,
  );

  // Documented behavior: validateLoose does not inspect sha256 (bindLoose enforces it).
  assert.equal(
    validateLoose([{ name: 'ui/no_hash.ui', bytes: 64, sha256: 'NOT_A_HASH' }], 'hd').length,
    1,
  );
});

// ---------------------------------------------------------------------------
// loadLoosePins() (exercised via createNativeApp + /native/archive/manifest)
// ---------------------------------------------------------------------------

test('loadLoosePins rejects symlink, empty, oversized, directory, FIFO, malformed JSON, and invalid sha256', async t => {
  const manifestHeaders = { 'x-swg-archive': 'range-v1' };

  // Missing loose.json in HD -> 200 without loose field.
  const missing = makeNativeFixture(t, { withIndices: true, withLoose: false });
  const missingRes = await invokeRoute(createRoute(missing.app, missing.game, 'hd'), { headers: manifestHeaders });
  assert.equal(missingRes.status, 200);
  assert.equal('loose' in missingRes.json(), false);

  // Symlinked loose.json pointing to valid regular file -> 409 archives.
  const symValid = makeNativeFixture(t, { withIndices: true, withLoose: true });
  const extLoose = join(symValid.external, 'loose.json');
  writeFileSync(extLoose, symValid.looseText);
  rmSync(join(symValid.app, 'loose.json'));
  symlinkSync(extLoose, join(symValid.app, 'loose.json'));
  const symRes = await invokeRoute(createRoute(symValid.app, symValid.game, 'hd'), { headers: manifestHeaders });
  assert.equal(symRes.status, 409);
  assert.deepEqual(symRes.json(), { error: 'archives' });

  // Non-hd edition ignores even a symlinked/corrupt loose.json.
  const histSymRes = await invokeRoute(createRoute(symValid.app, symValid.game, 'historical'), { headers: manifestHeaders });
  assert.equal(histSymRes.status, 200);
  assert.equal('loose' in histSymRes.json(), false);

  // Dangling symlink -> 409 archives.
  const symDang = makeNativeFixture(t, { withIndices: true, withLoose: false });
  symlinkSync(join(symDang.external, 'missing.json'), join(symDang.app, 'loose.json'));
  assert.equal((await invokeRoute(createRoute(symDang.app, symDang.game, 'hd'), { headers: manifestHeaders })).status, 409);

  // Empty file -> 409 archives.
  const empty = makeNativeFixture(t, { withIndices: true, withLoose: false });
  writeFileSync(join(empty.app, 'loose.json'), '');
  assert.equal((await invokeRoute(createRoute(empty.app, empty.game, 'hd'), { headers: manifestHeaders })).status, 409);

  // Exact 512 KiB (actual loadLoosePins cap = 524288) -> 200.
  const exact = makeNativeFixture(t, { withIndices: true, withLoose: true });
  const padded = exact.looseText + ' '.repeat(SIDECAR_MAX - Buffer.byteLength(exact.looseText));
  writeFileSync(join(exact.app, 'loose.json'), padded);
  const exactRes = await invokeRoute(createRoute(exact.app, exact.game, 'hd'), { headers: manifestHeaders });
  assert.equal(exactRes.status, 200);
  assert.equal(exactRes.json().loose.length, 1);

  // Oversized: 512 KiB + 1 (loadLoosePins cap) and MAX_INDEX + 1 (8 MiB + 1) -> 409.
  const over = makeNativeFixture(t, { withIndices: true, withLoose: true });
  writeFileSync(join(over.app, 'loose.json'), over.looseText + ' '.repeat(SIDECAR_MAX + 1 - Buffer.byteLength(over.looseText)));
  assert.equal((await invokeRoute(createRoute(over.app, over.game, 'hd'), { headers: manifestHeaders })).status, 409);
  writeFileSync(join(over.app, 'loose.json'), Buffer.alloc(MAX_INDEX + 1, 0x20));
  assert.equal((await invokeRoute(createRoute(over.app, over.game, 'hd'), { headers: manifestHeaders })).status, 409);

  // Directory instead of regular file -> 409.
  const dirCase = makeNativeFixture(t, { withIndices: true, withLoose: false });
  mkdirSync(join(dirCase.app, 'loose.json'));
  assert.equal((await invokeRoute(createRoute(dirCase.app, dirCase.game, 'hd'), { headers: manifestHeaders })).status, 409);

  // FIFO (named pipe) -> 409 without blocking (size === 0n).
  const fifoCase = makeNativeFixture(t, { withIndices: true, withLoose: false });
  if (spawnSync('mkfifo', [join(fifoCase.app, 'loose.json')]).status === 0) {
    assert.equal((await invokeRoute(createRoute(fifoCase.app, fifoCase.game, 'hd'), { headers: manifestHeaders })).status, 409);
  }

  // Malformed JSON, duplicate entries, and invalid/missing sha256 (caught by bindLoose) -> 409.
  const bad = makeNativeFixture(t, { withIndices: true, withLoose: true });
  for (const content of [
    '{broken',
    '[]',
    JSON.stringify([bad.looseRows[0], bad.looseRows[0]]),
    JSON.stringify([{ name: 'ui/root.ui', bytes: 64 }]),
    JSON.stringify([{ name: 'ui/root.ui', bytes: 64, sha256: 'F'.repeat(64) }]),
  ]) {
    writeFileSync(join(bad.app, 'loose.json'), content);
    assert.equal((await invokeRoute(createRoute(bad.app, bad.game, 'hd'), { headers: manifestHeaders })).status, 409);
  }
});

test('loadLoosePins valid file round-trip serves loose range bytes and keeps loose.json private', async t => {
  const f = makeNativeFixture(t, { withIndices: true, withLoose: true });
  const route = createRoute(f.app, f.game, 'hd');

  const manifestRes = await invokeRoute(route, { headers: { 'x-swg-archive': 'range-v1' } });
  assert.equal(manifestRes.status, 200);
  const manifest = manifestRes.json();
  assert.equal(manifest.edition, 'hd');
  assert.equal(manifest.loose.length, 1);
  assert.equal(manifest.loose[0].name, 'ui/root.ui');
  assert.equal(manifest.loose[0].bytes, 64);
  assert.match(manifest.loose[0].id, /^[0-9a-f]{32}$/);

  const chunk = await invokeRoute(route, {
    url: `/native/archive/${manifest.loose[0].id}`,
    headers: { 'x-swg-archive': 'range-v1', range: 'bytes=0-15' },
  });
  assert.equal(chunk.status, 206);
  assert.equal(chunk.body.length, 16);
  assert.ok(chunk.body.equals(Buffer.alloc(16, 0x55)));

  const rawSidecar = await invokeRoute(route, { url: '/native/loose.json' });
  assert.equal(rawSidecar.status, 404);
  await route.close?.();
});

// ---------------------------------------------------------------------------
// buildCatalog() pin & loose enforcement boundaries
// ---------------------------------------------------------------------------

test('buildCatalog enforces indexHash head/bounds/MAX_INDEX, loose sha256/symlink/size, and manifest field projection', t => {
  const root = makeTempDir(t);
  const tre = makeTre({ size: 128, indexOffset: 36, fileCountBytes: 24, nameBytes: 16 });
  writeFileSync(join(root, 'a.tre'), tre);

  const basePin = {
    name: 'a.tre',
    role: 'stock',
    priority: 0,
    bytes: tre.length,
    head: 36,
    sha256: sha(tre.subarray(0, 36)),
    indexHash: sha(tre.subarray(36, 76)),
    extraSecret: 'must-not-leak',
  };
  const parsed = parsePins(JSON.stringify([basePin]));
  const cat = buildCatalog(root, 'hd', parsed);
  const manifestObj = JSON.parse(cat.manifest.toString('utf8'));
  assert.deepEqual(Object.keys(manifestObj.files[0]).sort(), ['bytes', 'id', 'name', 'priority']);

  // head < 32 with indexHash fails in buildCatalog.
  assert.throws(
    () => buildCatalog(root, 'hd', parsePins(JSON.stringify([{
      ...basePin,
      head: 31,
      sha256: sha(tre.subarray(0, 31)),
    }]))),
    /required local archive is unavailable or changed/,
  );

  // offset + size > bytes fails.
  const overflowOffset = makeTre({ size: 128, indexOffset: 100, fileCountBytes: 20, nameBytes: 16 });
  writeFileSync(join(root, 'b.tre'), overflowOffset);
  assert.throws(
    () => buildCatalog(root, 'hd', [{
      name: 'b.tre',
      role: 'stock',
      priority: 0,
      bytes: overflowOffset.length,
      head: 36,
      sha256: sha(overflowOffset.subarray(0, 36)),
      indexHash: VALID_SHA,
    }]),
    /required local archive is unavailable or changed/,
  );

  // size > MAX_INDEX fails (sparse file avoids writing 8 MiB to disk while passing size check).
  const hugeIndex = makeTre({ size: 128, indexOffset: 36, fileCountBytes: MAX_INDEX, nameBytes: 1 });
  const hugePath = join(root, 'c.tre');
  const hugeSize = MAX_INDEX + 100;
  writeFileSync(hugePath, hugeIndex);
  truncateSync(hugePath, hugeSize);
  assert.throws(
    () => buildCatalog(root, 'hd', [{
      name: 'c.tre',
      role: 'stock',
      priority: 0,
      bytes: hugeSize,
      head: 36,
      sha256: sha(hugeIndex.subarray(0, 36)),
      indexHash: VALID_SHA,
    }]),
    /required local archive is unavailable or changed/,
  );

  // Loose file: wrong digest, missing sha256, size mismatch, and symlink are rejected; extra fields do not leak.
  mkdirSync(join(root, 'ui'));
  const ui = Buffer.alloc(48, 0x77);
  writeFileSync(join(root, 'ui/ok.ui'), ui);
  writeFileSync(join(root, 'ui/target.ui'), ui);
  symlinkSync(join(root, 'ui/target.ui'), join(root, 'ui/link.ui'));

  const okCat = buildCatalog(root, 'hd', parsed, [
    { name: 'ui/ok.ui', bytes: 48, sha256: sha(ui), extraSecret: 'nope' },
  ]);
  const okManifest = JSON.parse(okCat.manifest.toString('utf8'));
  assert.deepEqual(Object.keys(okManifest.loose[0]).sort(), ['bytes', 'id', 'name']);

  for (const badLoose of [
    [{ name: 'ui/ok.ui', bytes: 48 }],
    [{ name: 'ui/ok.ui', bytes: 48, sha256: '0'.repeat(64) }],
    [{ name: 'ui/ok.ui', bytes: 48, sha256: sha(ui).toUpperCase() }],
    [{ name: 'ui/ok.ui', bytes: 49, sha256: sha(ui) }],
    [{ name: 'ui/link.ui', bytes: 48, sha256: sha(ui) }],
  ]) {
    assert.throws(
      () => buildCatalog(root, 'hd', parsed, badLoose),
      /required local archive is unavailable or changed/,
    );
  }
});

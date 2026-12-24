import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MAX_RANGE,
  buildCatalog,
  checkLooseProgram,
  createNativeApp,
  looseProgramSizes,
  looseRootSizes,
  parsePins,
  parseRange,
  validateLoose,
} from '../lib/native-app.js';

const INT_MAX = 2147483647;
const MAX_HEAD = 16 * 1024 * 1024;
const MAX_LOOSE_BYTES = 4194304;
const MAX_LOOSE_TOTAL = 33554432;
const HEX64 = 'a'.repeat(64);
const HEX64_ALT = '0123456789abcdef'.repeat(4);
const ARCHIVE_HEADER = 'range-v1';

const sha = buf => createHash('sha256').update(buf).digest('hex');

// Deterministic Mulberry32 PRNG.
function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function randString(rng, alphabet, minLen, maxLen) {
  const len = randInt(rng, minLen, maxLen);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += alphabet[Math.floor(rng() * alphabet.length)];
  }
  return out;
}

function patternBytes(length, seed) {
  const buf = Buffer.allocUnsafe(length);
  let x = (seed >>> 0) || 1;
  for (let i = 0; i < length; i += 1) {
    x ^= (x << 13) >>> 0;
    x ^= x >>> 17;
    x ^= (x << 5) >>> 0;
    buf[i] = (x + i * 29) & 0xff;
  }
  return buf;
}

// Snapshot prototype keys so every fuzz loop proves zero prototype pollution.
function captureProtoSnapshot() {
  return {
    obj: Object.getOwnPropertyNames(Object.prototype).sort(),
    arr: Object.getOwnPropertyNames(Array.prototype).sort(),
    map: Object.getOwnPropertyNames(Map.prototype).sort(),
  };
}

function assertProtoClean(before, label) {
  assert.deepEqual(Object.getOwnPropertyNames(Object.prototype).sort(), before.obj, `${label}: Object.prototype mutated`);
  assert.deepEqual(Object.getOwnPropertyNames(Array.prototype).sort(), before.arr, `${label}: Array.prototype mutated`);
  assert.deepEqual(Object.getOwnPropertyNames(Map.prototype).sort(), before.map, `${label}: Map.prototype mutated`);
  assert.equal(({}).polluted, undefined, `${label}: polluted sentinel`);
  assert.equal(({}).isAdmin, undefined, `${label}: isAdmin sentinel`);
  assert.equal(({}).toString, Object.prototype.toString, `${label}: toString intact`);
}

function validPin(overrides = {}) {
  return {
    name: 'sku0_client.toc',
    role: 'stock',
    priority: 0,
    bytes: 64,
    head: 36,
    sha256: HEX64,
    ...overrides,
  };
}

function makeSafePinName(rng, idx) {
  const ext = pick(rng, ['.tre', '.toc']);
  const first = pick(rng, 'abcdefghijklmnopqrstuvwxyz0123456789_');
  const body = randString(rng, 'abcdefghijklmnopqrstuvwxyz0123456789_-', 1, 14);
  return `${first}${body}_${idx}${ext}`;
}

function makeSafeLooseName(rng, idx) {
  const templates = [
    () => `ui/panel_${idx}_${randString(rng, 'abc012_-', 1, 8)}.ui`,
    () => `ui/inc_${idx}_${randString(rng, 'xyz09_-', 1, 8)}.inc`,
    () => `object/sub_${idx % 5}/item_${idx}.iff`,
    () => `datatables/cat_${idx % 4}/tbl_${idx}.iff`,
    () => `string/en/str_${idx}.stf`,
    () => `appearance/mesh/obj_${idx}.${pick(rng, ['apt', 'flr', 'lod', 'msh', 'swh'])}`,
    () => `clientdata/cdf_${idx}.cdf`,
    () => `customization/cust_${idx}.iff`,
    () => `misc/misc_${idx}.iff`,
    () => `shader/sh_${idx}.sht`,
    () => `texture/tex_${idx}.dds`,
  ];
  return pick(rng, templates)();
}

function makeTempAppFixture(t, { withLoose = false, looseContent = null, edition = 'hd', pinsOverride = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'swg-archive-fuzz-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const appDir = join(root, 'app');
  const gameDir = join(root, 'game');
  mkdirSync(appDir, { recursive: true });
  mkdirSync(gameDir, { recursive: true });

  writeFileSync(join(appDir, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  writeFileSync(join(appDir, 'SwgClient.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));

  const tocData = patternBytes(2048, 0x13579bdf);
  const treData = patternBytes(MAX_RANGE + 1024, 0x2468ace1);
  treData.writeUInt32LE(512, 12);
  treData.writeUInt32LE(64, 20);
  treData.writeUInt32LE(64, 28);

  writeFileSync(join(gameDir, 'sku0_client.toc'), tocData);
  writeFileSync(join(gameDir, 'data_fuzz_00.tre'), treData);
  writeFileSync(join(gameDir, 'client.cfg'), '[SharedFile]\nsearchTOC_00_0=sku0_client.toc\n');

  const pins = pinsOverride ?? [
    { name: 'sku0_client.toc', role: 'stock', priority: 0, bytes: tocData.length, head: tocData.length, sha256: sha(tocData) },
    {
      name: 'data_fuzz_00.tre',
      role: 'stock',
      priority: null,
      bytes: treData.length,
      head: 36,
      sha256: sha(treData.subarray(0, 36)),
      indexHash: sha(treData.subarray(512, 640)),
    },
  ];
  if (typeof pins === 'string') {
    writeFileSync(join(appDir, 'indices.json'), pins);
  } else {
    writeFileSync(join(appDir, 'indices.json'), JSON.stringify(pins));
  }

  let looseData = null;
  if (withLoose) {
    looseData = patternBytes(24, 0xdeadbeef);
    writeFileSync(join(gameDir, 'defaultLights.iff'), looseData);
    const defaultLoose = [{ name: 'defaultLights.iff', bytes: 24, sha256: sha(looseData) }];
    if (looseContent === null) {
      writeFileSync(join(appDir, 'loose.json'), JSON.stringify(defaultLoose));
    } else if (typeof looseContent === 'string' || Buffer.isBuffer(looseContent)) {
      writeFileSync(join(appDir, 'loose.json'), looseContent);
    } else {
      writeFileSync(join(appDir, 'loose.json'), JSON.stringify(looseContent));
    }
  } else if (looseContent !== null) {
    writeFileSync(join(appDir, 'loose.json'), looseContent);
  }

  const state = { ready: true, folder: gameDir, edition };
  return { root, appDir, gameDir, state, tocData, treData, looseData };
}

async function startNativeServer(t, fixture) {
  const game = { status: async () => fixture.state };
  const route = createNativeApp({ appDir: fixture.appDir, game });
  t.after(() => route.close());   // it keeps archives open for the next read
  assert.equal(typeof route, 'function');
  const server = createServer(async (req, res) => {
    try {
      if (!await route(req, res)) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not_found' }));
      }
    } catch {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'internal' }));
      } else {
        res.destroy();
      }
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const port = server.address().port;
  return { port };
}

function rawGet(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, path, method: 'GET', headers: { Host: `127.0.0.1:${port}`, ...headers } },
      res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

// Adversarial string corpus shared across pin, loose, range, and HTTP fuzzers.
// Contains traversal, null bytes, encoded slashes, Unicode lookalikes, bidi, and control chars.
const ADVERSARIAL_NAMES = [
  '',
  '.',
  '..',
  '../secret.tre',
  '../../etc/passwd',
  'a/../b.tre',
  'a/..%2fb.tre',
  'a%2f..%2fb.tre',
  '%2e%2e%2fsecret.tre',
  '%2e%2e/secret.tre',
  '..%2fsecret.tre',
  '..%5csecret.tre',
  'foo\\bar.tre',
  'foo%5cbar.tre',
  '/etc/passwd',
  '//server/share/a.tre',
  'a.tre\x00.png',
  'a\x00.tre',
  'a%00.tre',
  'a%2500.tre',
  'a.tre\n',
  'a.tre\r\n',
  ' a.tre',
  'a.tre ',
  'a..tre',
  'a..b.tre',
  '.hidden.tre',
  '-flag.tre',
  'UPPER.TRE',
  'Mixed.Tre',
  'a.TRE',
  'a.toc.exe',
  'a.tre.json',
  'a.exe',
  'indices.json',
  'loose.json',
  'client.cfg',
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  '\ufeffa.tre',
  'a\u200bb.tre',
  'a\u202eert.tre',
  '\u0430.tre', // Cyrillic a
  'a\uff0etre', // Fullwidth dot
  'a\uff0fb.tre', // Fullwidth slash
  'a\ud800.tre', // Unpaired high surrogate
  'a\udc00.tre', // Unpaired low surrogate
  'a' + 'b'.repeat(91) + '.tre', // 96 chars prefix+ext (exceeds {0,90} + 1)
  'x'.repeat(260) + '.iff',
  'ui/../secret.ui',
  'ui/a%2fb.ui',
  'ui/a\\b.ui',
  'ui/a\x00b.ui',
  'ui//a.ui',
  '/ui/a.ui',
  'ui/a.ui/',
  'ui/a.UI',
  'ui/a.inc\n',
  'object/a/../b.iff',
  'object/a/./b.iff',
  'object/a//b.iff',
  'object/a/b.IFF',
  'appearance/a/b.msh\x00',
  'texture/a.dds%20',
  'texture/%2e%2e/a.dds',
  'defaultlights.iff', // wrong case
  'DefaultLights.iff', // wrong case
  'defaultLights.iff\x00',
  'shaders_nextgen/gl07_parity/../aces_colorgrade_ps30.cso',
  'shaders_nextgen/gl07_parity/aces_colorgrade_ps30.cso\n',
];

const CORRUPT_JSON_CORPUS = [
  '',
  '   ',
  '\uFEFF[]',
  '{',
  '}',
  '[',
  ']',
  '[,]',
  '[{}',
  'null',
  'true',
  'false',
  '0',
  '-1',
  'NaN',
  'Infinity',
  '-Infinity',
  '"hello"',
  'undefined',
  '[]',
  '{}',
  '[{name:"a.tre"}]',
  '[{"name":"a.tre",}]',
  '[{"name":"a.tre"}] trailing',
  '{"__proto__":{"polluted":true}}',
  '[{"__proto__":{"polluted":true}}]',
  '[{"name":"\x00a.tre"}]',
  '[{"name":"a\\u0000.tre"}]',
  '[{"name":"a\\u002fb.tre"}]',
  '[{"name":"a\\ud800.tre"}]',
  '['.repeat(600) + ']'.repeat(600),
  '[{"bytes":1e999}]',
  '[{"bytes":-0}]',
];

const RANGE_HEADER_ADVERSARIAL = [
  '',
  '   ',
  'bytes=',
  'bytes=-',
  'bytes=-0',
  'bytes=-00000',
  'bytes=0-1, 2-3',
  'bytes=0-1,2-3',
  'bytes=-1-5',
  'bytes=0--5',
  'bytes=--5',
  'bytes=+-1',
  'bytes=+0-1',
  'bytes=0-+1',
  'bytes=NaN-1',
  'bytes=0-NaN',
  'bytes=Infinity-1',
  'bytes=0-Infinity',
  'bytes=1e2-1e3',
  'bytes=0x0-0x10',
  'bytes=0-1\n',
  'bytes=0-1\r',
  'bytes=0-1\x00',
  'bytes= 0-1',
  'bytes=0-1 ',
  'bytes=0 - 1',
  'BYTES=0-1',
  'Bytes=0-1',
  'items=0-1',
  'chars=0-1',
  'bytes=0-1/100',
  'bytes=0-1;foo=bar',
  'bytes=0-' + '9'.repeat(16),
  'bytes=' + '9'.repeat(16) + '-1',
  'bytes=-' + '9'.repeat(16),
  'bytes=' + '1'.repeat(100) + '-' + '2'.repeat(100),
  'bytes=\u0660-\u0665', // Arabic-Indic digits
  'bytes=\uff10-\uff15', // Fullwidth digits
  'bytes=5-2', // Inverted
  'bytes=100-99', // Inverted
  'bytes=99999999999-99999999999', // 11 digits
];

test('parsePins deterministic seeded PRNG fuzz (260 cases) enforces strict invariants and zero pollution', () => {
  const proto = captureProtoSnapshot();
  const rng = makeRng(0x219a0001);
  const nameSetRe = /^[a-z0-9_][a-z0-9_.-]{0,90}\.(tre|toc)$/;
  const hex64Re = /^[0-9a-f]{64}$/;
  const roles = ['stock', 'source', 'hd'];
  let accepted = 0;
  let rejected = 0;

  for (let i = 0; i < 260; i += 1) {
    const mode = i % 10;
    let payload;
    let expectValid = false;

    if (mode === 0) {
      // Valid multi-row pin list with randomized safe fields.
      const count = randInt(rng, 1, 6);
      const rows = [];
      for (let j = 0; j < count; j += 1) {
        const bytes = pick(rng, [36, 37, 1024, MAX_HEAD, MAX_HEAD + 1, INT_MAX]);
        const head = pick(rng, [1, 36, Math.min(bytes, 4096), Math.min(bytes, MAX_HEAD)]);
        const row = {
          name: makeSafePinName(rng, i * 10 + j),
          role: pick(rng, roles),
          priority: pick(rng, [null, 0, 1, 50, 99]),
          bytes,
          head,
          sha256: rng() < 0.5 ? HEX64 : HEX64_ALT,
        };
        if (rng() < 0.4) row.indexHash = rng() < 0.5 ? null : HEX64_ALT;
        rows.push(row);
      }
      payload = JSON.stringify(rows);
      expectValid = true;
    } else if (mode === 1) {
      // Adversarial names: traversal, null bytes, encoded slashes, Unicode, length overflow.
      const badName = ADVERSARIAL_NAMES[i % ADVERSARIAL_NAMES.length];
      payload = JSON.stringify([validPin({ name: badName })]);
      expectValid = false;
    } else if (mode === 2) {
      // Boundary/malformed numbers: negative, float, oversized, NaN-via-null/string, head > bytes.
      const badPatch = pick(rng, [
        { bytes: -1 },
        { bytes: 0 },
        { bytes: 35 },
        { bytes: INT_MAX + 1 },
        { bytes: 36.5 },
        { bytes: '64' },
        { bytes: null },
        { head: 0 },
        { head: -5 },
        { head: 65, bytes: 64 },
        { head: MAX_HEAD + 1, bytes: INT_MAX },
        { head: 36.1 },
        { priority: -1 },
        { priority: 100 },
        { priority: 1.5 },
        { priority: '0' },
        { priority: false },
        { role: 'admin' },
        { role: 'HD' },
        { role: 'toString' },
        { role: '__proto__' },
        { role: null },
        { sha256: 'A'.repeat(64) },
        { sha256: 'a'.repeat(63) },
        { sha256: 'a'.repeat(65) },
        { sha256: 'g'.repeat(64) },
        { sha256: HEX64 + '\n' },
        { indexHash: '' },
        { indexHash: 'Z'.repeat(64) },
        { indexHash: false },
        { indexHash: 0 },
      ]);
      payload = JSON.stringify([validPin(badPatch)]);
      expectValid = false;
    } else if (mode === 3) {
      // Corrupt JSON corpus.
      payload = CORRUPT_JSON_CORPUS[i % CORRUPT_JSON_CORPUS.length];
      expectValid = false;
    } else if (mode === 4) {
      // Duplicate keys in JSON text (last-key-wins semantics must still pass full validation).
      const secondBad = rng() < 0.5;
      if (secondBad) {
        payload = `[{"name":"safe_${i}.tre","name":"../evil.tre","role":"stock","priority":0,"bytes":64,"head":36,"sha256":"${HEX64}"}]`;
        expectValid = false;
      } else {
        payload = `[{"name":"../evil.tre","name":"safe_${i}.tre","role":"stock","priority":0,"bytes":999999999999,"bytes":64,"head":36,"sha256":"${HEX64}"}]`;
        expectValid = true;
      }
    } else if (mode === 5) {
      // Prototype pollution attempt in JSON row object.
      const key = pick(rng, ['__proto__', 'constructor', 'prototype']);
      payload = `[{"${key}":{"polluted":true},"name":"proto_${i}.tre","role":"stock","priority":0,"bytes":64,"head":36,"sha256":"${HEX64}"}]`;
      expectValid = true;
    } else if (mode === 6) {
      // Duplicate archive names across rows must always reject.
      const dupName = `dup_${i}.tre`;
      payload = JSON.stringify([validPin({ name: dupName }), validPin({ name: dupName, priority: 1 })]);
      expectValid = false;
    } else if (mode === 7) {
      // Random mutated ASCII/Unicode string passed as raw JSON.
      payload = randString(rng, '[]{}",:abc012./\\%_- \n\t\x00\u200b\u0430', 1, 80);
      expectValid = false;
    } else if (mode === 8) {
      // Non-object rows, sparse/null elements, or oversized array length (>512).
      const variant = i % 3;
      if (variant === 0) {
        payload = JSON.stringify([pick(rng, [null, 42, 'sku0.toc', true, []])]);
      } else if (variant === 1) {
        const rows = Array.from({ length: 513 }, (_, k) => validPin({ name: `r_${k}.tre` }));
        payload = JSON.stringify(rows);
      } else {
        payload = JSON.stringify([validPin({ name: 'a'.repeat(92) + '.tre' })]);
      }
      expectValid = false;
    } else {
      // JSON string with Unicode escape sequences resolving to disallowed chars.
      const esc = pick(rng, ['\\u002e\\u002e/a.tre', 'a\\u002fb.tre', 'a\\u005cb.tre', 'a\\u0000.tre', 'a.tre\\u000a', '\\ufeffa.tre']);
      payload = `[{"name":"${esc}","role":"stock","priority":0,"bytes":64,"head":36,"sha256":"${HEX64}"}]`;
      expectValid = false;
    }

    let result;
    let threw = null;
    try {
      result = parsePins(payload);
    } catch (err) {
      threw = err;
    }

    if (expectValid) {
      assert.equal(threw, null, `case ${i} unexpectedly threw: ${threw?.message}`);
      assert.ok(Array.isArray(result) && result.length >= 1 && result.length <= 512);
      const seen = new Set();
      for (const row of result) {
        assert.match(row.name, nameSetRe, `case ${i}: name regex`);
        assert.ok(!row.name.includes('..'), `case ${i}: no dot-dot`);
        assert.ok(!seen.has(row.name), `case ${i}: unique name`);
        seen.add(row.name);
        assert.ok(roles.includes(row.role));
        assert.ok(row.priority === null || (Number.isInteger(row.priority) && row.priority >= 0 && row.priority <= 99));
        assert.ok(Number.isInteger(row.bytes) && row.bytes >= 36 && row.bytes <= INT_MAX);
        assert.ok(Number.isInteger(row.head) && row.head >= 1 && row.head <= row.bytes && row.head <= MAX_HEAD);
        assert.match(row.sha256, hex64Re);
        assert.ok(row.indexHash == null || hex64Re.test(row.indexHash));
      }
      accepted += 1;
    } else {
      assert.ok(threw instanceof Error, `case ${i} expected throw for payload=${JSON.stringify(payload.slice(0, 80))}`);
      assert.ok(threw instanceof SyntaxError || threw instanceof TypeError || /invalid archive pin/.test(threw.message));
      rejected += 1;
    }
  }

  assert.equal(accepted + rejected, 260);
  assert.ok(accepted >= 50 && rejected >= 180);
  assertProtoClean(proto, 'parsePins fuzz');
});

test('validateLoose deterministic seeded PRNG fuzz (260 cases) enforces paths, sizes, sorting, edition, and pollution safety', () => {
  const proto = captureProtoSnapshot();
  const rng = makeRng(0x219b0002);
  const fixedSizes = new Map([...looseRootSizes, ...looseProgramSizes]);
  let accepted = 0;
  let rejected = 0;

  // Undefined always returns [] regardless of edition.
  for (const ed of ['hd', 'historical', 'source', undefined, null, '']) {
    assert.deepEqual(validateLoose(undefined, ed), []);
  }

  for (let i = 0; i < 260; i += 1) {
    const mode = i % 10;
    let rows;
    let edition = 'hd';
    let expectValid = false;

    if (mode === 0) {
      // Valid sorted loose rows mixing looseTypes and occasional fixed profile entries.
      const count = randInt(rng, 1, 6);
      const picked = new Set();
      for (let j = 0; j < count; j += 1) picked.add(makeSafeLooseName(rng, i * 10 + j));
      if (rng() < 0.25) picked.add(pick(rng, [...fixedSizes.keys()]));
      rows = [...picked].sort().map(name => ({
        name,
        bytes: fixedSizes.has(name) ? fixedSizes.get(name) : randInt(rng, 36, 4096),
      }));
      expectValid = true;
    } else if (mode === 1) {
      // Adversarial names (traversal, null bytes, encoded slashes, wrong case, Unicode).
      const name = ADVERSARIAL_NAMES[i % ADVERSARIAL_NAMES.length];
      rows = [{ name, bytes: 64 }];
      expectValid = false;
    } else if (mode === 2) {
      // Edition gating: any non-hd edition must reject non-undefined rows.
      edition = pick(rng, ['historical', 'source', 'HD', '', null, undefined, 'dev', 'toString']);
      rows = [{ name: 'defaultLights.iff', bytes: 24 }];
      expectValid = false;
    } else if (mode === 3) {
      // Fixed-size mismatches on root & program files.
      const name = pick(rng, [...fixedSizes.keys()]);
      const exact = fixedSizes.get(name);
      rows = [{ name, bytes: pick(rng, [exact - 1, exact + 1, 0, -exact, NaN, Infinity, exact + 0.5, String(exact)]) }];
      expectValid = false;
    } else if (mode === 4) {
      // Dynamic looseTypes size boundaries (35, 0, -1, NaN, Infinity, >4 MiB, float, string).
      const name = makeSafeLooseName(rng, i);
      rows = [{ name, bytes: pick(rng, [-1, -0, 0, 35, MAX_LOOSE_BYTES + 1, NaN, Infinity, -Infinity, 64.5, '64', null]) }];
      expectValid = false;
    } else if (mode === 5) {
      // Unsorted or duplicate names.
      const a = `ui/aaa_${i}.ui`;
      const b = `ui/zzz_${i}.ui`;
      rows = rng() < 0.5
        ? [{ name: b, bytes: 64 }, { name: a, bytes: 64 }]
        : [{ name: a, bytes: 64 }, { name: a, bytes: 64 }];
      expectValid = false;
    } else if (mode === 6) {
      // Exceeds total 32 MiB cap (9 x 4 MiB = 36 MiB).
      rows = Array.from({ length: 9 }, (_, k) => ({
        name: `texture/big_${String(k).padStart(2, '0')}.dds`,
        bytes: MAX_LOOSE_BYTES,
      }));
      expectValid = false;
    } else if (mode === 7) {
      // Non-array, empty array, >1024 rows, sparse array, or primitive entries.
      const variant = i % 5;
      if (variant === 0) rows = [];
      else if (variant === 1) rows = pick(rng, [null, 'bad', 123, {}, true]);
      else if (variant === 2) rows = Array.from({ length: 1025 }, (_, k) => ({ name: `ui/x_${String(k).padStart(4, '0')}.ui`, bytes: 36 }));
      else if (variant === 3) {
        rows = new Array(2);
        rows[0] = { name: 'ui/sparse.ui', bytes: 36 };
      } else rows = [pick(rng, [null, undefined, 0, 'ui/bad.ui'])];
      expectValid = false;
    } else if (mode === 8) {
      // Random mutated subpaths / extensions.
      const dir = pick(rng, ['ui', 'object', 'datatables', 'string', 'appearance', 'clientdata', 'customization', 'misc', 'shader', 'texture', 'bad']);
      const sub = pick(rng, ['../', '..%2f', './', '//', 'a\\b/', 'Sub/', 'a\x00/', 'a%00/', '']);
      const ext = pick(rng, ['.ui', '.iff', '.stf', '.msh', '.dds', '.exe', '.json', '.cfg', '.tre']);
      rows = [{ name: `${dir}/${sub}file_${i}${ext}`, bytes: 64 }];
      expectValid = (dir === 'object' || dir === 'datatables') && sub === '' && ext === '.iff';
      if (dir === 'ui' && sub === '' && ext === '.ui') expectValid = true;
      if (dir === 'string' && sub === '' && ext === '.stf') expectValid = true;
      if (dir === 'appearance' && sub === '' && ext === '.msh') expectValid = true;
      if ((dir === 'customization' || dir === 'misc') && sub === '' && ext === '.iff') expectValid = true;
      if (dir === 'texture' && sub === '' && ext === '.dds') expectValid = true;
    } else {
      // Prototype-keyed extra properties on row objects must never pollute prototypes.
      const row = JSON.parse(`{"__proto__":{"polluted":true},"name":"ui/p_${i}.ui","bytes":64}`);
      rows = [row];
      expectValid = true;
    }

    let result;
    let threw = null;
    try {
      result = validateLoose(rows, edition);
    } catch (err) {
      threw = err;
    }

    if (expectValid) {
      assert.equal(threw, null, `loose case ${i} unexpectedly threw: ${threw?.message}`);
      assert.equal(result, rows);
      let prev = '';
      let total = 0;
      for (const row of result) {
        assert.ok(row.name.length < 260);
        assert.ok(row.name > prev);
        prev = row.name;
        total += row.bytes;
      }
      assert.ok(total <= MAX_LOOSE_TOTAL);
      accepted += 1;
    } else {
      assert.ok(threw instanceof Error, `loose case ${i} expected throw`);
      assert.match(threw.message, /invalid loose file (selection|row)/);
      rejected += 1;
    }
  }

  assert.equal(accepted + rejected, 260);
  assert.ok(accepted >= 26 && rejected >= 200);
  assertProtoClean(proto, 'validateLoose fuzz');
});

test('parseRange deterministic seeded PRNG fuzz (260 cases) + negative/NaN length matrix', () => {
  const proto = captureProtoSnapshot();
  const rng = makeRng(0x219c0003);

  for (let i = 0; i < 260; i += 1) {
    const length = pick(rng, [0, 1, 2, 17, 1024, MAX_RANGE, MAX_RANGE + 13]);
    const mode = i % 6;
    let header;
    let expectNull = false;

    if (mode === 0 && length > 0) {
      // Valid explicit range bytes=a-b
      const a = randInt(rng, 0, length - 1);
      const b = randInt(rng, a, length + 20);
      header = `bytes=${a}-${b}`;
      const res = parseRange(header, length);
      assert.ok(res !== null);
      assert.equal(res.partial, true);
      assert.equal(res.start, a);
      assert.equal(res.end, Math.min(b, length - 1));
      assert.ok(res.start >= 0 && res.start <= res.end && res.end < length);
      continue;
    } else if (mode === 1 && length > 0) {
      // Valid open-ended range bytes=a-
      const a = randInt(rng, 0, length - 1);
      header = `bytes=${a}-`;
      const res = parseRange(header, length);
      assert.deepEqual(res, { start: a, end: length - 1, partial: true });
      continue;
    } else if (mode === 2 && length > 0) {
      // Valid suffix range bytes=-n
      const n = randInt(rng, 1, length + 50);
      header = `bytes=-${n}`;
      const res = parseRange(header, length);
      assert.deepEqual(res, { start: Math.max(0, length - n), end: length - 1, partial: true });
      continue;
    } else if (mode === 3) {
      // Adversarial headers: must all return null cleanly.
      header = RANGE_HEADER_ADVERSARIAL[i % RANGE_HEADER_ADVERSARIAL.length];
      expectNull = true;
    } else if (mode === 4) {
      // Inverted or out-of-bounds numeric ranges.
      if (length === 0) {
        header = pick(rng, ['bytes=0-0', 'bytes=0-', 'bytes=-1']);
      } else if (rng() < 0.5) {
        const a = randInt(rng, 1, length + 100);
        const b = randInt(rng, 0, a - 1);
        header = `bytes=${a}-${b}`;
      } else {
        const a = randInt(rng, length, length + 500);
        header = rng() < 0.5 ? `bytes=${a}-${a + 10}` : `bytes=${a}-`;
      }
      expectNull = true;
    } else {
      // Random mutated header strings.
      header = randString(rng, 'bytes=0123456789-, \t\n\x00+-xXabcdef\uff10', 0, 28);
    }

    const res = parseRange(header, length);
    if (expectNull) {
      assert.equal(res, null, `expected null for header=${JSON.stringify(header)} length=${length}`);
    } else if (res !== null) {
      assert.equal(res.partial, true);
      assert.ok(Number.isInteger(res.start) && Number.isInteger(res.end));
      assert.ok(res.start >= 0 && res.start <= res.end && res.end < length);
    }
  }

  // Exact documented edge behavior for negative, NaN, zero, and infinite lengths.
  assert.deepEqual(parseRange(null, 0), { start: 0, end: -1, partial: false });
  assert.deepEqual(parseRange(undefined, 10), { start: 0, end: 9, partial: false });
  assert.equal(parseRange('bytes=0-0', 0), null);
  assert.equal(parseRange('bytes=-5', 0), null);
  assert.equal(parseRange('bytes=0-10', -1), null);
  assert.equal(parseRange('bytes=-5', -1), null);
  assert.equal(parseRange('bytes=0-', -1), null);
  assert.equal(parseRange('bytes=0-10', -Infinity), null);
  assert.equal(parseRange('bytes=0-10', Infinity), null);
  assert.equal(parseRange('bytes=0-10', Number.NaN), null);
  assert.equal(parseRange('bytes=-5', Number.NaN), null);
  assert.equal(parseRange(null, Number.NaN), null);
  assert.equal(parseRange('bytes=0-10', 1.5), null);
  assert.equal(parseRange('bytes=0-10', Number.MAX_SAFE_INTEGER + 1), null);
  assert.equal(parseRange('bytes=0-10', undefined), null);

  // Exact 15-digit vs 16-digit boundary in parseRange.
  assert.deepEqual(parseRange('bytes=0-999999999999999', 100), { start: 0, end: 99, partial: true });
  assert.equal(parseRange('bytes=0-1000000000000000', 100), null);

  assertProtoClean(proto, 'parseRange fuzz');
});

test('checkLooseProgram deterministic fuzz (120 cases) enforces exact size, stage magic, and trailer', () => {
  const rng = makeRng(0x219d0004);
  const programs = [...looseProgramSizes.entries()];

  // Non-program names are ignored without throwing.
  assert.doesNotThrow(() => checkLooseProgram('defaultLights.iff', Buffer.alloc(0)));
  assert.doesNotThrow(() => checkLooseProgram('__proto__', Buffer.alloc(0)));

  for (let i = 0; i < 120; i += 1) {
    const [name, expectedSize] = programs[i % programs.length];
    const stage = name.endsWith('_vs30.cso') ? 0xfffe0300 : 0xffff0300;
    const mode = i % 5;

    if (mode === 0) {
      const buf = patternBytes(expectedSize, 0x1000 + i);
      buf.writeUInt32LE(stage, 0);
      buf.writeUInt32LE(0xffff, expectedSize - 4);
      assert.doesNotThrow(() => checkLooseProgram(name, buf));
    } else if (mode === 1) {
      // Wrong length (shorter or longer).
      const len = pick(rng, [0, 1, 3, expectedSize - 1, expectedSize + 1]);
      const buf = Buffer.alloc(len);
      if (len >= 4) buf.writeUInt32LE(stage, 0);
      if (len >= 8) buf.writeUInt32LE(0xffff, len - 4);
      assert.throws(() => checkLooseProgram(name, buf));
    } else if (mode === 2) {
      // Wrong stage magic (including swapped VS/PS magic).
      const buf = Buffer.alloc(expectedSize);
      const wrongStage = stage === 0xfffe0300 ? 0xffff0300 : 0xfffe0300;
      buf.writeUInt32LE(pick(rng, [wrongStage, 0, 0xdeadbeef, (stage ^ 1) >>> 0]), 0);
      buf.writeUInt32LE(0xffff, expectedSize - 4);
      assert.throws(() => checkLooseProgram(name, buf));
    } else if (mode === 3) {
      // Wrong trailer word.
      const buf = Buffer.alloc(expectedSize);
      buf.writeUInt32LE(stage, 0);
      buf.writeUInt32LE(pick(rng, [0, 0xfffe, 0x10000, 0xffffffff]), expectedSize - 4);
      assert.throws(() => checkLooseProgram(name, buf));
    } else {
      // Random bytes of exact length almost certainly fail magic/trailer.
      const buf = patternBytes(expectedSize, 0x7000 + i);
      if (buf.readUInt32LE(0) === stage && buf.readUInt32LE(expectedSize - 4) === 0xffff) {
        assert.doesNotThrow(() => checkLooseProgram(name, buf));
      } else {
        assert.throws(() => checkLooseProgram(name, buf));
      }
    }
  }
});

test('loadLoosePins adversarial matrix via createNativeApp fails closed without path leakage', async t => {
  const proto = captureProtoSnapshot();

  // Duplicate key in loose.json where second key is traversal -> 409 archives.
  {
    const f = makeTempAppFixture(t, {
      withLoose: true,
      edition: 'hd',
      looseContent: `[{"name":"defaultLights.iff","name":"../evil.iff","bytes":24,"sha256":"${HEX64}"}]`,
    });
    const { port } = await startNativeServer(t, f);
    const res = await rawGet(port, '/native/archive/manifest', { 'X-SWG-Archive': ARCHIVE_HEADER });
    assert.equal(res.status, 409);
    const text = res.body.toString('utf8');
    assert.deepEqual(JSON.parse(text), { error: 'archives' });
    assert.ok(!text.includes(f.root), 'must not leak fixture path');
  }

  // Corrupt JSON, BOM, invalid UTF-8, prototype pollution, null bytes, encoded slashes, Unicode.
  const badLoosePayloads = [
    '{corrupt',
    '\uFEFF[{"name":"defaultLights.iff","bytes":24,"sha256":"' + HEX64 + '"}]',
    Buffer.from([0xff, 0xfe, 0xfd]), // invalid UTF-8
    '',
    JSON.stringify([{ name: '../secret.iff', bytes: 24, sha256: HEX64 }]),
    JSON.stringify([{ name: 'ui/a%2fb.ui', bytes: 64, sha256: HEX64 }]),
    JSON.stringify([{ name: 'ui/a\x00b.ui', bytes: 64, sha256: HEX64 }]),
    JSON.stringify([{ name: 'ui/\u0430.ui', bytes: 64, sha256: HEX64 }]),
    JSON.stringify([{ name: 'defaultLights.iff', bytes: 24, sha256: 'BAD' }]),
    `[{"__proto__":{"polluted":true},"name":"../bad.iff","bytes":24,"sha256":"${HEX64}"}]`,
  ];

  for (const payload of badLoosePayloads) {
    await t.test(`hd rejects bad loose.json (${Buffer.isBuffer(payload) ? 'binary' : JSON.stringify(payload.slice(0, 28))})`, async sub => {
      const f = makeTempAppFixture(sub, { withLoose: true, edition: 'hd', looseContent: payload });
      const { port } = await startNativeServer(sub, f);
      const res = await rawGet(port, '/native/archive/manifest', { 'X-SWG-Archive': ARCHIVE_HEADER });
      assert.equal(res.status, 409);
      assert.deepEqual(JSON.parse(res.body.toString('utf8')), { error: 'archives' });
      assert.ok(!res.body.toString('utf8').includes(f.root));

      // loose.json and indices.json are never publicly served.
      const leakedLoose = await rawGet(port, '/native/loose.json');
      assert.equal(leakedLoose.status, 404);
      const leakedPins = await rawGet(port, '/native/indices.json');
      assert.equal(leakedPins.status, 404);
    });
  }

  // Symlinked loose.json is rejected on hd edition.
  {
    const f = makeTempAppFixture(t, { withLoose: false, edition: 'hd' });
    const realLoose = join(f.root, 'real-loose.json');
    const data = patternBytes(24, 0x4242);
    writeFileSync(join(f.gameDir, 'defaultLights.iff'), data);
    writeFileSync(realLoose, JSON.stringify([{ name: 'defaultLights.iff', bytes: 24, sha256: sha(data) }]));
    symlinkSync(realLoose, join(f.appDir, 'loose.json'));
    const { port } = await startNativeServer(t, f);
    const res = await rawGet(port, '/native/archive/manifest', { 'X-SWG-Archive': ARCHIVE_HEADER });
    assert.equal(res.status, 409);
    assert.deepEqual(JSON.parse(res.body.toString('utf8')), { error: 'archives' });
  }

  // Historical edition completely ignores corrupt/traversal loose.json and never exposes loose field.
  {
    const f = makeTempAppFixture(t, {
      withLoose: false,
      edition: 'historical',
      looseContent: '{this is totally corrupt json',
    });
    const { port } = await startNativeServer(t, f);
    const res = await rawGet(port, '/native/archive/manifest', { 'X-SWG-Archive': ARCHIVE_HEADER });
    assert.equal(res.status, 200);
    const manifest = JSON.parse(res.body.toString('utf8'));
    assert.equal(manifest.version, 1);
    assert.equal(manifest.edition, 'historical');
    assert.equal('loose' in manifest, false);
    assert.ok(!res.body.toString('utf8').includes(f.root));
  }

  // Valid loose.json with extra __proto__/custom fields only projects { name, id, bytes } (no sha256 leak).
  {
    const f = makeTempAppFixture(t, { withLoose: true, edition: 'hd' });
    const digest = sha(f.looseData);
    writeFileSync(
      join(f.appDir, 'loose.json'),
      `[{"__proto__":{"polluted":true},"name":"defaultLights.iff","bytes":24,"sha256":"${digest}","extra":"secret"}]`,
    );
    const { port } = await startNativeServer(t, f);
    const res = await rawGet(port, '/native/archive/manifest', { 'X-SWG-Archive': ARCHIVE_HEADER });
    assert.equal(res.status, 200);
    const manifest = JSON.parse(res.body.toString('utf8'));
    assert.equal(manifest.loose.length, 1);
    assert.deepEqual(Object.keys(manifest.loose[0]).sort(), ['bytes', 'id', 'name']);
    assert.match(manifest.loose[0].id, /^[0-9a-f]{32}$/);
    assert.ok(!res.body.toString('utf8').includes(digest));
    assert.ok(!res.body.toString('utf8').includes('secret'));
  }

  assertProtoClean(proto, 'loadLoosePins adversarial');
});

test('HTTP archive manifest/range/traversal fuzz (240 deterministic requests) holds protocol invariants', async t => {
  const proto = captureProtoSnapshot();
  const rng = makeRng(0x219e0005);
  const f = makeTempAppFixture(t, { withLoose: true, edition: 'hd' });
  const { port } = await startNativeServer(t, f);

  const manifestRes = await rawGet(port, '/native/archive/manifest', { 'X-SWG-Archive': ARCHIVE_HEADER });
  assert.equal(manifestRes.status, 200);
  const manifest = JSON.parse(manifestRes.body.toString('utf8'));
  assert.equal(manifest.version, 1);
  assert.equal(manifest.edition, 'hd');
  assert.equal(manifest.files.length, 2);
  assert.equal(manifest.loose.length, 1);

  const ids = new Set();
  for (const row of manifest.files) {
    assert.deepEqual(Object.keys(row).sort(), ['bytes', 'id', 'name', 'priority']);
    assert.match(row.id, /^[0-9a-f]{32}$/);
    assert.ok(!ids.has(row.id));
    ids.add(row.id);
  }
  for (const row of manifest.loose) {
    assert.deepEqual(Object.keys(row).sort(), ['bytes', 'id', 'name']);
    assert.match(row.id, /^[0-9a-f]{32}$/);
    assert.ok(!ids.has(row.id));
    ids.add(row.id);
  }

  const treRow = manifest.files.find(x => x.name === 'data_fuzz_00.tre');
  const tocRow = manifest.files.find(x => x.name === 'sku0_client.toc');
  const looseRow = manifest.loose[0];
  const targets = [
    { row: treRow, data: f.treData },
    { row: tocRow, data: f.tocData },
    { row: looseRow, data: f.looseData },
  ];

  // Traversal & malformed ID paths must never return 200/206 or leak fixture paths.
  const traversalPaths = [
    '/native/archive/../config.json',
    '/native/archive/../../package.json',
    '/native/archive/%2e%2e/config.json',
    '/native/archive/%2e%2e%2fconfig.json',
    '/native/archive/..%2f..%2fetc%2fpasswd',
    '/native/archive/..%5cconfig.json',
    '/native/archive/a%2fb',
    '/native/archive/a%00b',
    '/native/archive/a%2500b',
    '/native/archive/' + treRow.id.toUpperCase(),
    '/native/archive/' + treRow.id.slice(0, 31),
    '/native/archive/' + treRow.id + '0',
    '/native/archive/' + treRow.id + '%2f..',
    '/native/archive/' + treRow.id + '/',
    '/native/archive/manifest/',
    '/native/archive/manifest/extra',
    '/native/archive/__proto__',
    '/native/archive/constructor',
    '/native/archive/sku0_client.toc',
    '/native/archive/defaultLights.iff',
  ];

  for (let i = 0; i < 240; i += 1) {
    const mode = i % 6;
    if (mode === 0) {
      // Valid bounded Range slice: verify exact 206 bytes & headers.
      const target = pick(rng, targets);
      const a = randInt(rng, 0, target.data.length - 1);
      const maxSpan = Math.min(MAX_RANGE - 1, target.data.length - 1 - a);
      const b = a + randInt(rng, 0, maxSpan);
      const res = await rawGet(port, `/native/archive/${target.row.id}`, {
        'X-SWG-Archive': ARCHIVE_HEADER,
        Range: `bytes=${a}-${b}`,
      });
      assert.equal(res.status, 206);
      assert.equal(res.headers['content-range'], `bytes ${a}-${b}/${target.data.length}`);
      assert.equal(res.body.length, b - a + 1);
      assert.equal(sha(res.body), sha(target.data.subarray(a, b + 1)));
    } else if (mode === 1) {
      // Adversarial Range header on archive route: must fail closed with 416.
      const target = pick(rng, targets);
      const badRange = RANGE_HEADER_ADVERSARIAL[i % RANGE_HEADER_ADVERSARIAL.length];
      // Skip headers containing control/non-latin1 chars or trailing OWS that Node's HTTP/1.1 client/server
      // rejects or trims per RFC 9110; raw values are exercised directly against nativeRoute below.
      if (/[\r\n\x00-\x1f\x7f-\uffff]/.test(badRange) || badRange.trim() !== badRange) {
        const res = await rawGet(port, `/native/archive/${target.row.id}`, {
          'X-SWG-Archive': ARCHIVE_HEADER,
          Range: 'bytes=0-' + MAX_RANGE, // exact MAX_RANGE + 1
        });
        assert.equal(res.status, 416);
        assert.equal(res.body.length, 0);
        continue;
      }
      const res = await rawGet(port, `/native/archive/${target.row.id}`, {
        'X-SWG-Archive': ARCHIVE_HEADER,
        Range: badRange,
      });
      assert.equal(res.status, 416, `badRange=${JSON.stringify(badRange)} status=${res.status}`);
      assert.equal(res.headers['content-range'], `bytes */${target.data.length}`);
      assert.equal(res.body.length, 0);
    } else if (mode === 2) {
      // Oversized, open-ended, suffix, or past-EOF ranges on archive route: all 416.
      const target = pick(rng, targets);
      const range = pick(rng, [
        `bytes=0-${MAX_RANGE}`,
        `bytes=0-${target.data.length}`,
        `bytes=${target.data.length}-${target.data.length}`,
        'bytes=0-',
        'bytes=-10',
        `bytes=${Math.min(10, target.data.length - 1)}-0`,
      ]);
      const res = await rawGet(port, `/native/archive/${target.row.id}`, {
        'X-SWG-Archive': ARCHIVE_HEADER,
        Range: range,
      });
      assert.equal(res.status, 416, `range=${range}`);
      assert.equal(res.body.length, 0);
    } else if (mode === 3) {
      // Path traversal & malformed IDs: must return 403 or 404 (never 200/206).
      const path = traversalPaths[i % traversalPaths.length];
      const res = await rawGet(port, path, { 'X-SWG-Archive': ARCHIVE_HEADER, Range: 'bytes=0-1' });
      assert.ok(res.status === 403 || res.status === 404, `path=${path} status=${res.status}`);
      assert.ok(!res.body.toString('utf8').includes(f.root));
    } else if (mode === 4) {
      // Missing or wrong X-SWG-Archive header: must return 403.
      const target = pick(rng, targets);
      const badHdr = pick(rng, ['', 'range-v0', 'range-v2', 'RANGE-V1', 'range-v1-extra', '__proto__']);
      const headers = badHdr === '' ? { Range: 'bytes=0-0' } : { 'X-SWG-Archive': badHdr, Range: 'bytes=0-0' };
      const res = await rawGet(port, `/native/archive/${target.row.id}`, headers);
      assert.equal(res.status, 403);
      assert.equal(res.body.length, 0);
    } else {
      // Manifest with Range header -> 416; manifest with query string still returns valid manifest.
      if (rng() < 0.5) {
        const res = await rawGet(port, '/native/archive/manifest', {
          'X-SWG-Archive': ARCHIVE_HEADER,
          Range: 'bytes=0-10',
        });
        assert.equal(res.status, 416);
      } else {
        const res = await rawGet(port, '/native/archive/manifest?fuzz=' + i, {
          'X-SWG-Archive': ARCHIVE_HEADER,
        });
        assert.equal(res.status, 200);
        const body = JSON.parse(res.body.toString('utf8'));
        assert.equal(body.version, 1);
        assert.equal(body.files.length, 2);
      }
    }
  }

  // Exercise createNativeApp route handler directly with raw control/Unicode Range headers
  // and raw null-byte paths that Node's http.request client refuses to send over HTTP/1.1.
  {
    const directRoute = createNativeApp({ appDir: f.appDir, game: { status: async () => f.state } });
    t.after(() => directRoute.close());   // it keeps archives open for the next read
    const callDirect = async (urlPath, extraHeaders = {}) => {
      let statusCode = 0;
      let respHeaders = {};
      let body = Buffer.alloc(0);
      const mockReq = {
        method: 'GET',
        url: urlPath,
        socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1', localPort: 41002 },
        headers: { host: '127.0.0.1:41002', 'x-swg-archive': ARCHIVE_HEADER, ...extraHeaders },
      };
      const mockRes = {
        writeHead(status, hdrs) { statusCode = status; respHeaders = hdrs; },
        end(chunk) { body = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk ?? ''); },
        once() {},
      };
      const handled = await directRoute(mockReq, mockRes);
      assert.equal(handled, true);
      return { status: statusCode, headers: respHeaders, body };
    };

    const mRes = await callDirect('/native/archive/manifest');
    assert.equal(mRes.status, 200);
    const directManifest = JSON.parse(mRes.body.toString('utf8'));
    const directId = directManifest.files[0].id;

    for (const rawRange of ['bytes=0-1 ', ' bytes=0-1', 'bytes=0-1\x00', 'bytes=0-1\n', 'bytes=0-1\r', 'bytes=\u0660-\u0665', 'bytes=\uff10-\uff15']) {
      const res = await callDirect(`/native/archive/${directId}`, { range: rawRange });
      assert.equal(res.status, 416, `direct rawRange=${JSON.stringify(rawRange)}`);
      assert.equal(res.body.length, 0);
    }
    for (const rawPath of [`/native/archive/${directId}\x00`, '/native/archive/a\x00b', '/native/archive/\u0430']) {
      const res = await callDirect(rawPath, { range: 'bytes=0-0' });
      assert.equal(res.status, 404, `direct rawPath=${JSON.stringify(rawPath)}`);
      assert.equal(res.body.length, 0);
    }
    for (const rawHdr of ['range-v1 ', ' range-v1', 'range-v1\x00']) {
      const res = await callDirect(`/native/archive/${directId}`, { 'x-swg-archive': rawHdr, range: 'bytes=0-0' });
      assert.equal(res.status, 403, `direct rawHdr=${JSON.stringify(rawHdr)}`);
      assert.equal(res.body.length, 0);
    }
  }

  assertProtoClean(proto, 'HTTP archive fuzz');
});

test('buildCatalog rejects invalid editions, corrupt indexHash bounds, and invalid loose pins', t => {
  const f = makeTempAppFixture(t, { withLoose: true, edition: 'hd' });
  const trePin = {
    name: 'data_fuzz_00.tre',
    role: 'stock',
    priority: null,
    bytes: f.treData.length,
    head: 36,
    sha256: sha(f.treData.subarray(0, 36)),
    indexHash: sha(f.treData.subarray(512, 640)),
  };

  for (const badEdition of ['HD', 'dev', '', null, undefined, '__proto__']) {
    assert.throws(() => buildCatalog(f.gameDir, badEdition, [trePin]));
  }

  // indexHash with head < 32 must throw.
  const shortHeadPin = {
    ...trePin,
    head: 31,
    sha256: sha(f.treData.subarray(0, 31)),
  };
  assert.throws(() => buildCatalog(f.gameDir, 'historical', [shortHeadPin]));

  // indexHash whose embedded offset+size overflows file bytes must throw.
  const badTre = Buffer.from(f.treData);
  badTre.writeUInt32LE(badTre.length - 10, 12);
  badTre.writeUInt32LE(20, 20);
  badTre.writeUInt32LE(0, 28);
  writeFileSync(join(f.gameDir, 'overflow_00.tre'), badTre);
  const overflowPin = {
    name: 'overflow_00.tre',
    role: 'stock',
    priority: null,
    bytes: badTre.length,
    head: 36,
    sha256: sha(badTre.subarray(0, 36)),
    indexHash: HEX64,
  };
  assert.throws(() => buildCatalog(f.gameDir, 'historical', [overflowPin]));

  // Valid loose pin with traversal or bad edition passed directly to buildCatalog fails closed.
  assert.throws(() => buildCatalog(f.gameDir, 'historical', [trePin], [{ name: 'defaultLights.iff', bytes: 24, sha256: sha(f.looseData) }]));
  assert.throws(() => buildCatalog(f.gameDir, 'hd', [trePin], [{ name: '../defaultLights.iff', bytes: 24, sha256: sha(f.looseData) }]));
});

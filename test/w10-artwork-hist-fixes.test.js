import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createArtworkFeed } from '../lib/native-artwork-feed.js';
import { cacheArtwork, clearArtwork, stageArtwork } from '../lib/native-artwork-store.js';
import { artworkReader, parseUniqueJson } from '../lib/native-artwork.js';
import { MAX_PROFILE_BYTES, environmentPreset } from '../lib/native-environment.js';
import { historicalFiles } from '../lib/native-historical.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const STORE_URL = pathToFileURL(join(ROOT, 'lib/native-artwork-store.js')).href;

const sha256 = data => createHash('sha256').update(data).digest('hex');

function makeTemp(t, prefix = 'w10-art-hist-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeDds(tint = 1) {
  const b = Buffer.alloc(136);
  b.write('DDS ');
  for (const [offset, value] of [[4, 124], [12, 4], [16, 4], [76, 32], [128, tint]]) {
    b.writeUInt32LE(value, offset);
  }
  return b;
}

function captureWarnings(t) {
  const lines = [];
  t.mock.method(console, 'warn', (...args) => lines.push(args.map(String).join(' ')));
  return lines;
}

function deadPid() {
  const res = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { encoding: 'utf8' });
  assert.equal(res.status, 0);
  return res.pid;
}

test('W10 store: owner.json uses fatal UTF-8 and duplicate-key parsing while preserving RT-16-13 & PID>0x7fffffff contracts', t => {
  const warnings = captureWarnings(t);
  const app = makeTemp(t, 'w10-store-owner-');
  const artDir = join(app, '.swg-artwork');
  const lockDir = join(artDir, 'publish.lock');
  const old = new Date(Date.now() - 15 * 60 * 1000);

  // Corrupt / invalid UTF-8 / duplicate-key owner.json stays locked (RT-16-13 contract).
  const stayedLocked = [
    ['corrupt json', '{not-json'],
    ['invalid utf8', Buffer.from([0x7b, 0xff, 0x7d])],
    ['duplicate key', `{"pid":${deadPid()},"pid":${deadPid()},"startedAt":${Date.now()}}`],
    ['non-object json', '[]'],
  ];

  for (const [label, body] of stayedLocked) {
    mkdirSync(lockDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(lockDir, 'owner.json'), body);
    utimesSync(lockDir, old, old);
    assert.throws(() => clearArtwork({ app }), /locked/, `${label} must stay locked`);
    assert.equal(existsSync(lockDir), true, `${label} must not delete lock`);
    rmSync(lockDir, { recursive: true, force: true });
  }

  // PID > 0x7fffffff is treated as dead and recovered immediately (w8-native-libs-hardening contract).
  warnings.length = 0;
  mkdirSync(lockDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(lockDir, 'owner.json'), JSON.stringify({ pid: 0x80000000, startedAt: Date.now(), token: 't-high' }));
  assert.deepEqual(clearArtwork({ app }), { version: 1, files: [] });
  assert.equal(existsSync(lockDir), false);
  assert.ok(warnings.some(w => w.includes('recovered stale publish.lock')));

  // Valid live PID still never recovers even when older than staleAgeMs.
  mkdirSync(lockDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(lockDir, 'owner.json'), JSON.stringify({ pid: process.pid, startedAt: old.getTime() }));
  utimesSync(lockDir, old, old);
  assert.throws(() => clearArtwork({ app }), /locked/);
  assert.equal(existsSync(lockDir), true);
  rmSync(lockDir, { recursive: true, force: true });
});

test('W10 store: cacheArtwork rejects non-Buffer and wrong-length download payloads before storing in blobs', async t => {
  const app = makeTemp(t, 'w10-store-dl-');
  const tex = makeDds(7);
  const row = { name: 'texture/check.dds', bytes: tex.length, sha256: sha256(tex) };

  await assert.rejects(
    () => cacheArtwork(app, async () => ({ version: 1, files: [row] }), async () => new Uint8Array(tex)),
    /does not match/,
  );
  await assert.rejects(
    () => cacheArtwork(app, async () => ({ version: 1, files: [row] }), async () => Buffer.alloc(tex.length + 1)),
    /does not match/,
  );
  await assert.rejects(
    () => cacheArtwork(app, async () => ({ version: 1, files: [row] }), async () => tex.subarray(0, tex.length - 1)),
    /does not match/,
  );

  // Confirm no blobs were written.
  assert.equal(existsSync(join(app, '.swg-artwork', 'active.json')), false);
});

test('W10 store: withTemp and releaseLock do not mask primary errors when unlinkSync fails with non-ENOENT', t => {
  const root = makeTemp(t, 'w10-store-unlink-');
  const app = join(root, 'app');
  const from = join(root, 'from');
  mkdirSync(join(from, 'texture'), { recursive: true });
  mkdirSync(app);
  writeFileSync(join(from, 'texture', 'a.dds'), makeDds(3));

  const childScript = `
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

const app = process.argv[1];
const from = process.argv[2];
const origUnlink = fs.unlinkSync;
const origLink = fs.linkSync;
const warnings = [];
console.warn = msg => warnings.push(String(msg));

let failUnlink = false;
fs.unlinkSync = function(p, ...rest) {
  if (failUnlink) {
    throw Object.assign(new Error('permission denied on unlink'), { code: 'EACCES' });
  }
  return origUnlink.call(this, p, ...rest);
};
fs.linkSync = function() {
  throw new Error('primary-link-failure');
};
syncBuiltinESMExports();

const { stageArtwork } = await import(${JSON.stringify(STORE_URL)});

failUnlink = true;
assert.throws(() => stageArtwork({ app, from }), /primary-link-failure/);
assert.ok(warnings.some(w => w.includes('lock owner cleanup incomplete (EACCES)')));
`;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', childScript, app, from], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.equal(typeof stageArtwork, 'function');
});

test('W10 feed: safeErrorText truncates before regex, redacts JSON/key/UNC/bidi, and suppresses SyntaxError snippets', async t => {
  const app = makeTemp(t, 'w10-feed-');
  const warnings = captureWarnings(t);

  const cases = [
    [
      new Error('{"authorization": "Bearer eyJabc.def", "token": "tok_json_99", "secret": "sec_json_88"}'),
      ['eyJabc.def', 'tok_json_99', 'sec_json_88'],
      ['[REDACTED]'],
    ],
    [
      new Error('auth=a1 secret=s2 sig=sg3 signature=sg4 session=ss5 key=k6'),
      ['a1', 's2', 'sg3', 'sg4', 'ss5', 'k6'],
      ['[REDACTED]'],
    ],
    [
      new Error("rename '\\\\fileserver\\priv\\in.dds' -> '\\\\backup\\priv\\out.dds' and \\\\corp\\share\\secret.txt"),
      ['fileserver', 'in.dds', 'backup', 'out.dds', 'corp', 'secret.txt'],
      ['[PATH]'],
    ],
    [
      new Error('bidi\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069end'),
      ['\u200e', '\u200f', '\u202a', '\u202e', '\u2066', '\u2069'],
      ['bidi end'],
    ],
  ];

  for (const [err, forbidden, expected] of cases) {
    warnings.length = 0;
    const feed = createArtworkFeed(app, 'https://art.example.test/', async () => { throw err; });
    assert.equal((await feed(() => {})).status, 'offline');
    assert.equal(warnings.length, 1);
    for (const s of forbidden) assert.equal(warnings[0].includes(s), false, `leaked ${JSON.stringify(s)} in ${warnings[0]}`);
    for (const s of expected) assert.equal(warnings[0].includes(s), true, `missing ${JSON.stringify(s)} in ${warnings[0]}`);
  }

  // Huge error message is truncated before regex work and completes fast.
  warnings.length = 0;
  const huge = new Error('x'.repeat(200_000) + ' https://a:b@example.test/?token=secret');
  const t0 = performance.now();
  const hugeFeed = createArtworkFeed(app, 'https://art.example.test/', async () => { throw huge; });
  assert.equal((await hugeFeed(() => {})).status, 'offline');
  assert.ok(performance.now() - t0 < 500, 'safeErrorText took too long on huge message');
  assert.equal(warnings[0].includes('secret'), false);

  // SyntaxError during validate-index logs fixed message without leaking raw JSON body.
  warnings.length = 0;
  const secretBody = '{"superSecretIndexLeak":"DO_NOT_LOG_THIS_BODY"';
  const badJsonFeed = createArtworkFeed(app, 'https://art.example.test/', async url => {
    if (url.pathname === '/active.json') return new Response(secretBody, { status: 200 });
    throw Error('unexpected');
  });
  assert.equal((await badJsonFeed(() => {})).status, 'offline');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /validation error during validate-index: Invalid JSON index\.$/);
  assert.equal(warnings[0].includes('DO_NOT_LOG_THIS_BODY'), false);
  assert.equal(warnings[0].includes('superSecretIndexLeak'), false);
});

test('W10 artwork: parseUniqueJson enforces maxLength and maxDepth without stack overflow; artworkReader compares BigInt size', () => {
  // Default maxDepth = 128 rejects deeply nested JSON cleanly without RangeError.
  const nestedOk = '['.repeat(128) + ']'.repeat(128);
  const nestedBad = '['.repeat(129) + ']'.repeat(129);
  const nestedHuge = '['.repeat(20_000) + ']'.repeat(20_000);
  assert.doesNotThrow(() => parseUniqueJson(nestedOk));
  assert.throws(() => parseUniqueJson(nestedBad), /Invalid native artwork update/);
  assert.throws(() => parseUniqueJson(nestedHuge), /Invalid native artwork update/);

  // Custom maxDepth / maxLength.
  assert.deepEqual(parseUniqueJson('{"a":1}', { maxDepth: 1, maxLength: 7 }), { a: 1 });
  assert.throws(() => parseUniqueJson('{"a":{}}', { maxDepth: 1 }), /Invalid native artwork update/);
  assert.throws(() => parseUniqueJson('{"a":1}', { maxLength: 6 }), /Invalid native artwork update/);
  assert.throws(() => parseUniqueJson('{"a":1}', { maxDepth: -1 }), /Invalid native artwork update/);
  assert.throws(() => parseUniqueJson('{"a":1}', { maxLength: -1 }), /Invalid native artwork update/);

  // Braces/brackets inside JSON strings do not count toward nesting depth.
  assert.deepEqual(parseUniqueJson(`{"s":"${'[{'.repeat(200)}"}`, { maxDepth: 1 }), { s: '[{'.repeat(200) });

  // SyntaxError preserved for BOM-prefixed JSON.
  assert.throws(() => parseUniqueJson('\ufeff{"version":1,"files":[]}'), SyntaxError);

  // Verify artworkReader compares stat.size with BigInt(bytes).
  const src = readFileSync(join(ROOT, 'lib/native-artwork.js'), 'utf8');
  assert.match(src, /stat\.size === BigInt\(bytes\)/);
  assert.equal(typeof artworkReader, 'function');
});

test('W10 historical: case-insensitive [SharedFile], spread-free maxSearchPriority, and hardened displayFile', () => {
  // Case-insensitive [SharedFile] mount discovery.
  for (const header of ['[sharedfile]', '[SHAREDFILE]', '[ShArEdFiLe]']) {
    const out = historicalFiles(
      new Map([['live.cfg', Buffer.from(`${header}\nsearchTree_03_4=other.tre\n`)]]),
      [{ role: 'stock', name: 'other.tre', priority: 4 }],
    );
    assert.equal(
      out.get('historical.cfg').toString('latin1'),
      '[SharedFile]\nmaxSearchPriority=4\nsearchTree_03_4=other.tre\n',
      `failed for header ${header}`,
    );
  }

  // Spread-free maxSearchPriority handles >130k active pins without stack overflow.
  const manyPins = Array.from({ length: 150_000 }, (_, i) => ({
    role: 'stock',
    name: 'sku0_client.toc',
    priority: i === 123_456 ? 999_999 : i % 10,
  }));
  const manyOut = historicalFiles(new Map(), manyPins).get('historical.cfg').toString('latin1');
  assert.ok(manyOut.startsWith('[SharedFile]\nmaxSearchPriority=999999\n'));

  // displayFile rejects // lines disguised with UTF-8 Latin-1 / Unicode bidi & format invisibles.
  const baseline = '[SharedFile]\nmaxSearchPriority=0\nsearchTOC_00_0=sku0_client.toc\n';
  const pins = [{ role: 'stock', name: 'sku0_client.toc', priority: 0 }];
  for (const prefix of ['\xe2\x80\x8b', '\xe2\x80\x8e', '\xe2\x80\xae', '\xe2\x81\xa0', '\xc2\x85', '\xc2\xa0', '\u200e', '\u202e', '\u2066', '\u00ad']) {
    const body = `[ClientGraphics]\nscreenWidth=1920\n${prefix}// hidden=1\n`;
    const out = historicalFiles(new Map([['remaster_gfx.cfg', Buffer.from(body, 'latin1')]]), pins);
    assert.equal(out.get('historical.cfg').toString('latin1'), baseline, `displayFile bypassed with ${JSON.stringify(prefix)}`);
  }
});

test('W10 environment: environmentPreset enforces MAX_PROFILE_BYTES', () => {
  const keys = [
    'ClientTerrain', 'distanceFogPercent', 'outdoorSkyFillPercent', 'outdoorKeySeparationPercent',
    'materialRepeat', 'keepMaterialVariants', 'terrainFanNormals', 'cloudHorizon',
    'terrainHexBlend', 'terrainLandscape', 'terrainFlightResponse',
    'terrainReliefFilter', 'terrainDetailContinuity', 'terrainPreserveVariance',
    'NextGen/Renderer', 'anisotropyLevel',
    'NextGen/Materials', 'groundIrradiance', 'groundFilter', 'groundFilterMode',
  ];
  const tail = Buffer.concat([
    ...keys.map(k => Buffer.from(k + '\0')),
    Buffer.from('vec2 tileOffset(a) vec4 terrainValue(b)\0'),
  ]);
  const terrain = environmentPreset(tail);
  assert.ok(typeof terrain === 'string');
  assert.ok(Buffer.byteLength(terrain) <= MAX_PROFILE_BYTES);

  const src = readFileSync(join(ROOT, 'lib/native-environment.js'), 'utf8');
  assert.match(src, /Buffer\.byteLength\(terrain\) > MAX_PROFILE_BYTES/);
});

test('W10 artwork: artworkReader streams checkArtwork inside readWorker without retaining verifiedPayloads', async t => {
  const src = readFileSync(join(ROOT, 'lib/native-artwork.js'), 'utf8');
  assert.doesNotMatch(src, /verifiedPayloads/);
  assert.match(src, /async function readWorker\(\)[\s\S]*?checkArtwork\(name,\s*payload\)/);

  const app = makeTemp(t, 'w10-art-stream-');
  const store = join(app, '.swg-artwork');
  const blobs = join(store, 'blobs');
  mkdirSync(blobs, { recursive: true });

  const makeMesh = (fill = 0) => {
    const b = Buffer.alloc(64, fill);
    b.write('FORM', 0, 'ascii');
    b.writeUInt32BE(b.length - 8, 4);
    b.write('MESH', 8, 'ascii');
    return b;
  };
  const writeBlob = data => {
    const hash = sha256(data);
    writeFileSync(join(blobs, hash), data);
    return { bytes: data.length, sha256: hash };
  };
  const publish = files => writeFileSync(join(store, 'active.json'), JSON.stringify({ version: 1, files }));

  const base = { edition: 'hd', manifest: Buffer.from('{"loose":[]}'), lookup: new Map() };
  const reads = [];
  let inFlight = 0, maxInFlight = 0;
  const reader = artworkReader(app, base, {
    identity: s => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`,
    readAt: async ({ path }) => {
      reads.push(path);
      inFlight++;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      try {
        await Promise.resolve();
        return readFileSync(path);
      } finally {
        inFlight--;
      }
    },
    validateLoose: () => {},
  });

  // 1) Shared sha256 across incompatible types (.msh + .dds) must be rejected without mutating base.lookup.
  const ddsShared = writeBlob(makeDds(10));
  publish([
    { name: 'appearance/evil.msh', ...ddsShared },
    { name: 'texture/shared_a.dds', ...ddsShared },
  ]);
  await assert.rejects(reader, /Invalid native artwork update/);
  assert.equal(base.lookup.size, 0);

  // 2) Shared sha256 across compatible .dds names reads the blob once and registers distinct handles.
  reads.length = 0;
  publish([
    { name: 'texture/shared_a.dds', ...ddsShared },
    { name: 'texture/shared_b.dds', ...ddsShared },
  ]);
  const sharedOk = await reader();
  assert.equal(sharedOk.count, 2);
  assert.equal(base.lookup.size, 2);
  assert.equal(reads.filter(p => p.startsWith(blobs)).length, 1);

  // 3) Cached .dds + new uncached .msh pointing at the same sha256 must still reject and preserve base.lookup.
  publish([
    { name: 'appearance/evil.msh', ...ddsShared },
    { name: 'texture/shared_a.dds', ...ddsShared },
  ]);
  await assert.rejects(reader, /Invalid native artwork update/);
  assert.equal(base.lookup.size, 2);

  // 4) Corrupt artwork payload with valid sha256 is rejected during streaming readWorker without mutating base.lookup.
  const badDds = writeBlob(Buffer.alloc(136, 0x55));
  publish([{ name: 'texture/bad_magic.dds', ...badDds }]);
  await assert.rejects(reader, /Invalid native artwork update/);
  assert.equal(base.lookup.size, 2);

  // 5) Batch larger than READ_CONCURRENCY (8) validates mixed .msh + .dds blobs under bounded concurrency.
  reads.length = 0;
  maxInFlight = 0;
  const batch = [];
  for (let i = 0; i < 6; i++) {
    batch.push({ name: `appearance/mesh_${String(i).padStart(2, '0')}.msh`, ...writeBlob(makeMesh(i + 1)) });
  }
  for (let i = 0; i < 6; i++) {
    batch.push({ name: `texture/tex_${String(i).padStart(2, '0')}.dds`, ...writeBlob(makeDds(i + 20)) });
  }
  publish(batch);
  const batchOk = await reader();
  assert.equal(batchOk.count, 12);
  assert.equal(base.lookup.size, 14);
  assert.equal(reads.filter(p => p.startsWith(blobs)).length, 12);
  assert.ok(maxInFlight <= 8, `expected bounded READ_CONCURRENCY <= 8, got ${maxInFlight}`);
});

test('W10 store dbab116e: tryRecoverStaleLock handles ENOENT on opendirSync/stat by retrying mkdirSync', t => {
  const app = makeTemp(t, 'w10-store-enoent-');
  const childScript = `
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

const app = process.argv[1];
const lockDir = join(app, '.swg-artwork', 'publish.lock');
const origOpendir = fs.opendirSync;
const origLstat = fs.lstatSync;

let removeOnOpendir = true;
let opendirEnforced = 0;
let failOpendirCode = null;
fs.opendirSync = function(p, ...rest) {
  if (p === lockDir && removeOnOpendir) {
    removeOnOpendir = false;
    opendirEnforced++;
    fs.rmdirSync(lockDir);
    return origOpendir.call(this, p, ...rest);
  }
  if (p === lockDir && failOpendirCode) {
    const code = failOpendirCode;
    failOpendirCode = null;
    throw Object.assign(new Error(code), { code });
  }
  return origOpendir.call(this, p, ...rest);
};

let removeOnFirstLockStat = false;
fs.lstatSync = function(p, ...rest) {
  if (p === lockDir && removeOnFirstLockStat) {
    removeOnFirstLockStat = false;
    fs.rmdirSync(lockDir);
    return origLstat.call(this, p, ...rest);
  }
  return origLstat.call(this, p, ...rest);
};
syncBuiltinESMExports();

const { clearArtwork } = await import(${JSON.stringify(STORE_URL)});

// 1. Concurrent release between stat(lock) and opendirSync(lock) -> ENOENT -> retries mkdirSync and succeeds.
fs.mkdirSync(lockDir, { recursive: true, mode: 0o700 });
assert.deepEqual(clearArtwork({ app }), { version: 1, files: [] });
assert.equal(opendirEnforced, 1);
assert.equal(fs.existsSync(lockDir), false);

// 2. Non-ENOENT opendirSync error fails closed with locked error.
failOpendirCode = 'EACCES';
fs.mkdirSync(lockDir, { recursive: true, mode: 0o700 });
assert.throws(() => clearArtwork({ app }), /Artwork publication locked/);
fs.rmSync(lockDir, { recursive: true, force: true });

// 3. Concurrent release between mkdirSync EEXIST and stat(lock) -> retries mkdirSync and succeeds.
removeOnFirstLockStat = true;
fs.mkdirSync(lockDir, { recursive: true, mode: 0o700 });
assert.deepEqual(clearArtwork({ app }), { version: 1, files: [] });
assert.equal(fs.existsSync(lockDir), false);
`;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', childScript, app], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
});

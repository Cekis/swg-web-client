import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs, {
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { exportArtwork } from '../tools/export-native-artwork.mjs';
import { stageArtwork } from '../tools/native-artwork.mjs';
import { downloadSpace, install } from '../tools/hd-library.mjs';
import { release } from '../lib/hd-release.js';
import { looseProgramSizes, looseRootSizes, parsePins, validateLoose } from '../lib/native-app.js';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const TOOL = name => join(REPO_ROOT, 'tools', name);
const LIB = name => join(REPO_ROOT, 'lib', name);

const MAX_PIN_FILE = 512 * 1024;
const STALE_LOCK_AGE_MS = 10 * 60 * 1000;

const CPU_ENV = {
  ...process.env,
  CUDA_VISIBLE_DEVICES: '',
  HIP_VISIBLE_DEVICES: '',
  LIBGL_ALWAYS_SOFTWARE: '1',
  __GLX_VENDOR_LIBRARY_NAME: 'mesa',
};

// Deterministic Mulberry32 PRNG (no Math.random()).
function makeRng(seed = 0x9b7001c5) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, maxInclusive) {
  return min + Math.floor(rng() * (maxInclusive - min + 1));
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function randHex(rng, len) {
  const alphabet = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[Math.floor(rng() * 16)];
  return out;
}

function randUuid(rng) {
  return `${randHex(rng, 8)}-${randHex(rng, 4)}-${randHex(rng, 4)}-${randHex(rng, 4)}-${randHex(rng, 12)}`;
}

function randToken(rng, len = 18) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[Math.floor(rng() * alphabet.length)];
  return out;
}

function makeTmp(t, prefix = 'w9-fuzz-art-') {
  const dir = mkdtempSync(join(realpathSync.native(tmpdir()), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeMesh(seed = 1) {
  const data = Buffer.alloc(36, seed & 0xff);
  data.write('FORM', 0, 'latin1');
  data.writeUInt32BE(28, 4);
  data.write('MESH', 8, 'latin1');
  return data;
}

function makeTre5(seed = 1, extraBytes = 16) {
  const indexOffset = 64;
  const sizeA = 24;
  const sizeB = 16;
  const bytes = indexOffset + sizeA + sizeB + extraBytes;
  const buf = Buffer.alloc(bytes);
  buf.write('EERT5000', 0, 'latin1');
  buf.writeUInt32LE(indexOffset, 12);
  buf.writeUInt32LE(sizeA, 20);
  buf.writeUInt32LE(sizeB, 28);
  for (let i = 36; i < bytes; i++) buf[i] = (seed * 37 + i * 13) & 0xff;
  return buf;
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function makeValidPinRow(name, buf, overrides = {}) {
  const indexOffset = buf.readUInt32LE(12);
  const indexSize = buf.readUInt32LE(20) + buf.readUInt32LE(28);
  return {
    name,
    role: 'hd',
    priority: 60,
    bytes: buf.length,
    head: 36,
    sha256: sha256Hex(buf.subarray(0, 36)),
    indexHash: sha256Hex(buf.subarray(indexOffset, indexOffset + indexSize)),
    ...overrides,
  };
}

function artworkFixture(t, seed = 1) {
  const root = makeTmp(t, 'w9-fuzz-exp-');
  const app = join(root, 'app');
  const from = join(root, 'update');
  const to = join(root, 'public-art');
  mkdirSync(app);
  mkdirSync(join(from, 'appearance'), { recursive: true });
  writeFileSync(join(from, 'appearance/model.msh'), makeMesh(seed));
  const staged = stageArtwork({ app, from });
  return { root, app, from, to, staged };
}

// Re-export internal helpers from a temp copy inside t's temp dir (never touches tools/).
async function loadExportInternals(t) {
  const dir = makeTmp(t, 'w9-fuzz-mod-exp-');
  let src = readFileSync(TOOL('export-native-artwork.mjs'), 'utf8');
  src = src
    .replace("'../lib/native-artwork.js'", JSON.stringify(pathToFileURL(LIB('native-artwork.js')).href))
    .replace("'./native-artwork.mjs'", JSON.stringify(pathToFileURL(TOOL('native-artwork.mjs')).href));
  src += '\nexport { acquireLock, releaseLock, tryRecoverStaleLock, removeStaleTombstone, readLockOwner, writeLockOwner, readWithStat, same, sameNode, STALE_LOCK_AGE_MS };\n';
  const modPath = join(dir, 'export-internals.mjs');
  writeFileSync(modPath, src, 'utf8');
  return import(pathToFileURL(modPath).href);
}

// Load hd-library internals with configurable fs/promises link/copyFile hooks (never touches tools/).
async function loadHdInternals(t, hookVarName = '__w9HdHook') {
  const dir = makeTmp(t, 'w9-fuzz-mod-hd-');
  let src = readFileSync(TOOL('hd-library.mjs'), 'utf8');
  src = src
    .replace("'../lib/hd-release.js'", JSON.stringify(pathToFileURL(LIB('hd-release.js')).href))
    .replace("'../lib/hd-library.js'", JSON.stringify(pathToFileURL(LIB('hd-library.js')).href))
    .replace("'../lib/native-artwork.js'", JSON.stringify(pathToFileURL(LIB('native-artwork.js')).href))
    .replace(
      "import { copyFile, link, lstat, mkdir, open, realpath, rename, statfs, unlink, writeFile } from 'node:fs/promises';",
      [
        "import { copyFile as _copyFile, link as _link, lstat, mkdir, open, realpath, rename, statfs, unlink as _unlink, writeFile } from 'node:fs/promises';",
        `const link = (...a) => globalThis.${hookVarName}?.link ? globalThis.${hookVarName}.link(_link, ...a) : _link(...a);`,
        `const copyFile = (...a) => globalThis.${hookVarName}?.copyFile ? globalThis.${hookVarName}.copyFile(_copyFile, ...a) : _copyFile(...a);`,
        `const unlink = (...a) => globalThis.${hookVarName}?.unlink ? globalThis.${hookVarName}.unlink(_unlink, ...a) : _unlink(...a);`,
      ].join('\n'),
    );
  src += '\nexport { acquire, receive, readRegularFile, readSettings };\n';
  const modPath = join(dir, 'hd-internals.mjs');
  writeFileSync(modPath, src, 'utf8');
  return import(pathToFileURL(modPath).href);
}

// Find a definitely non-existent PID (probed via kill(pid, 0) === ESRCH).
function findDeadPid(rng) {
  for (let i = 0; i < 64; i++) {
    const pid = randInt(rng, 200000, 999999);
    try {
      process.kill(pid, 0);
    } catch (e) {
      if (e?.code === 'ESRCH') return pid;
    }
  }
  return 999999;
}

function makeMalformedUtf8(rng) {
  const kind = randInt(rng, 0, 7);
  switch (kind) {
    case 0: return Buffer.from([0xff]); // invalid byte
    case 1: return Buffer.from([0xfe]); // invalid byte
    case 2: return Buffer.from([0xc0, 0xaf]); // overlong '/'
    case 3: return Buffer.from([0xe0, 0x80, 0xaf]); // 3-byte overlong
    case 4: return Buffer.from([0xf0, 0x80, 0x80, 0xaf]); // 4-byte overlong
    case 5: return Buffer.from([0xed, 0xa0, 0x80]); // UTF-16 high surrogate
    case 6: return Buffer.from([0xed, 0xbf, 0xbf]); // UTF-16 low surrogate
    default: return Buffer.from([0xc2]); // truncated 2-byte sequence
  }
}

function makeDuplicateOwnerJson(rng, deadPid) {
  const tokA = randUuid(rng);
  const tokB = randUuid(rng);
  const kind = randInt(rng, 0, 7);
  switch (kind) {
    case 0: return `{"pid":${deadPid},"pid":${deadPid},"startedAt":1,"token":"${tokA}"}`;
    case 1: return `{"pid":${process.pid},"pid":${deadPid},"startedAt":1,"token":"${tokA}"}`;
    case 2: return `{"pid":${deadPid},"startedAt":1,"startedAt":2,"token":"${tokA}"}`;
    case 3: return `{"pid":${deadPid},"startedAt":1,"token":"${tokA}","token":"${tokB}"}`;
    case 4: return `{"pid":${deadPid},"\\u0070id":${deadPid},"startedAt":1,"token":"${tokA}"}`;
    case 5: return `{"pid":${deadPid},"startedAt":1,"token":"${tokA}","\\u0074oken":"${tokB}"}`;
    case 6: return `{"pid":${deadPid},"startedAt":1,"meta":{"k":"\\\\","a":1,"a":2},"token":"${tokA}"}`;
    default: return `{"pid":${deadPid},"startedAt":1,"arr":[{"z":1,"z":2}],"token":"${tokA}"}`;
  }
}

function spawnExportAsync(app, to) {
  return new Promise(resolve => {
    const child = spawn(
      process.execPath,
      [TOOL('export-native-artwork.mjs'), '--app', app, '--to', to],
      { env: CPU_ENV, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', d => { stdout += d.toString('utf8'); });
    child.stderr.on('data', d => { stderr += d.toString('utf8'); });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ status: -1, stdout, stderr: stderr + '\nTIMEOUT' });
    }, 10000);
    child.on('close', status => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

function makeFakeLooseProgram(name, seed = 1) {
  const expected = looseProgramSizes.get(name);
  const buf = Buffer.alloc(expected, seed & 0xff);
  const stage = name.endsWith('_vs30.cso') ? 0xfffe0300 : 0xffff0300;
  buf.writeUInt32LE(stage, 0);
  buf.writeUInt32LE(0xffff, expected - 4);
  return buf;
}

function populateLooseDir(dir, seed = 1) {
  for (const [name, size] of looseRootSizes) {
    const buf = Buffer.alloc(size, (seed + name.length) & 0xff);
    writeFileSync(join(dir, name), buf);
  }
  for (const name of looseProgramSizes.keys()) {
    const full = join(dir, name);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, makeFakeLooseProgram(name, seed));
  }
}

// ---------------------------------------------------------------------------
// Section A: tools/export-native-artwork.mjs
// ---------------------------------------------------------------------------

test('fuzz export-native-artwork: concurrent stale-lock recovery stays consistent and leaves no leaked lock', async t => {
  const rng = makeRng(0xa110c001);
  const rounds = 6;
  for (let round = 0; round < rounds; round++) {
    const f = artworkFixture(t, round + 1);
    mkdirSync(f.to);
    const lock = join(f.to, '.export.lock');
    mkdirSync(lock, { mode: 0o700 });
    const deadPid = findDeadPid(rng);
    const mode = pick(rng, ['token', 'no-token', 'empty-expired']);
    if (mode === 'token') {
      writeFileSync(join(lock, 'owner.json'), JSON.stringify({
        pid: deadPid,
        startedAt: randInt(rng, 1, 1_700_000_000_000),
        token: randUuid(rng),
      }));
    } else if (mode === 'no-token') {
      writeFileSync(join(lock, 'owner.json'), JSON.stringify({
        pid: deadPid,
        startedAt: randInt(rng, 1, 1_700_000_000_000),
      }));
    } else {
      // Expired empty lock (> STALE_LOCK_AGE_MS).
      const old = new Date(Date.now() - STALE_LOCK_AGE_MS - randInt(rng, 5000, 60000));
      utimesSync(lock, old, old);
    }
    // Occasionally drop a leftover valid stale tombstone alongside the lock.
    if (rng() < 0.5) {
      const tomb = join(f.to, `.export.lock.stale-${randUuid(rng)}`);
      mkdirSync(tomb, { mode: 0o700 });
      writeFileSync(join(tomb, 'owner.json'), JSON.stringify({ pid: deadPid, startedAt: 1, token: randUuid(rng) }));
    }

    const workers = randInt(rng, 3, 5);
    const results = await Promise.all(Array.from({ length: workers }, () => spawnExportAsync(f.app, f.to)));
    const okCount = results.filter(r => r.status === 0).length;
    assert.ok(okCount >= 1, `round ${round} (${mode}): expected >=1 worker to recover & succeed, got ${JSON.stringify(results)}`);
    for (const r of results) {
      assert.ok(r.status === 0 || r.status === 1, `round ${round}: unexpected exit status ${r.status}`);
      if (r.status === 0) {
        assert.deepEqual(JSON.parse(r.stdout.trim()), f.staged);
      } else {
        assert.match(r.stderr, /Artwork export locked|ENOENT|Unexpected stale lock|Use a dedicated artwork directory/,
          `round ${round}: unexpected stderr: ${r.stderr}`);
      }
    }
    assert.equal(existsSync(lock), false, `round ${round}: .export.lock leaked after concurrent recovery`);
    assert.deepEqual(readdirSync(f.to).filter(n => n === 'active.json' || n === 'blobs').sort(), ['active.json', 'blobs']);
    // Follow-up export succeeds cleanly with zero leftover tombstones.
    assert.deepEqual(exportArtwork({ app: f.app, to: f.to }), f.staged);
    assert.deepEqual(readdirSync(f.to).sort(), ['active.json', 'blobs']);
  }
});

async function loadStoreInternals(t) {
  const dir = makeTmp(t, 'w9-fuzz-mod-store-');
  const src = readFileSync(LIB('native-artwork-store.js'), 'utf8')
    .replace("'./native-artwork.js'", JSON.stringify(pathToFileURL(LIB('native-artwork.js')).href)) +
    '\nexport { acquireLock };\n';
  const modPath = join(dir, 'store-internals.mjs');
  writeFileSync(modPath, src, 'utf8');
  return import(pathToFileURL(modPath).href);
}

// Pause one process before each of its file calls in turn and let a second one run
// to the end there. At most one of them may hold the lock afterwards.
for (const [name, load] of [['export-native-artwork', loadExportInternals], ['native-artwork-store', loadStoreInternals]]) {
  test(`${name}: two processes recovering one stale lock never both hold it`, async t => {
    const { acquireLock } = await load(t);
    const root = makeTmp(t, 'w9-stale-race-');
    const lockName = 'race.lock';
    const calls = ['closeSync', 'fstatSync', 'fsyncSync', 'lstatSync', 'mkdirSync', 'opendirSync', 'openSync',
      'readSync', 'renameSync', 'rmdirSync', 'unlinkSync', 'writeFileSync'];
    const originals = Object.fromEntries(calls.map(call => [call, fs[call]]));
    t.mock.method(console, 'warn', () => {});
    const take = parent => {
      try { return acquireLock(parent, lockName, 'locked'); }
      catch { return null; }
    };
    let pauses = 0, recovered = 0;
    for (let stop = 1; ; stop++) {
      const parent = join(root, String(stop)), lock = join(parent, lockName);
      mkdirSync(lock, { recursive: true });
      writeFileSync(join(lock, 'owner.json'), JSON.stringify({ pid: 0x7fffffff, startedAt: 1, token: 'old' }));
      let count = 0, paused = false, second = null, first;
      for (const call of calls) {
        fs[call] = (...args) => {
          if (!paused && ++count === stop) {
            paused = true;
            second = take(parent);
          }
          return originals[call](...args);
        };
      }
      syncBuiltinESMExports();
      try { first = take(parent); }
      finally {
        Object.assign(fs, originals);
        syncBuiltinESMExports();
      }
      if (!paused) break;
      pauses++;
      assert.ok(!(first && second), `call ${stop}: both processes hold the lock`);
      const holder = first ?? second;
      if (holder) {
        recovered++;
        assert.equal(lstatSync(lock, { bigint: true, throwIfNoEntry: false })?.ino, holder.lockInfo.ino,
          `call ${stop}: the lock of the process that holds it was moved away`);
      }
    }
    assert.ok(pauses > 15, `only ${pauses} pauses`);
    assert.equal(recovered, pauses, 'one of the two must get the lock');
  });
}

test('fuzz export-native-artwork: releaseLock rejects owner-token, mode, nlink, and inode mismatches', async t => {
  const rng = makeRng(0xbeef0202);
  const mod = await loadExportInternals(t);
  const root = makeTmp(t, 'w9-fuzz-rellock-');

  for (let i = 0; i < 160; i++) {
    const parent = join(root, `c${i}`);
    mkdirSync(parent);
    const handle = mod.acquireLock(parent, '.export.lock', 'Artwork export locked');
    const ownerPath = join(handle.lock, 'owner.json');
    const mutation = pick(rng, [
      'exact-match',
      'token-mismatch',
      'token-missing',
      'mode-chmod-owner',
      'owner-replaced-same-token',
      'owner-hardlinked',
      'owner-symlinked',
      'lock-ino-swap',
      'owner-size-change',
      'owner-mtime-change',
      'handle-token-undefined-match',
      'handle-null',
      'lock-dir-symlink',
    ]);

    if (mutation === 'exact-match') {
      mod.releaseLock(handle);
      assert.equal(existsSync(handle.lock), false, `i=${i} exact-match must release`);
      continue;
    }

    if (mutation === 'handle-token-undefined-match') {
      // Without token string, same(ownerInfo, curOwner) still guards release.
      mod.releaseLock({ ...handle, token: undefined });
      assert.equal(existsSync(handle.lock), false, `i=${i} matching ownerInfo without token releases`);
      continue;
    }

    if (mutation === 'handle-null') {
      assert.doesNotThrow(() => mod.releaseLock(null));
      assert.equal(existsSync(handle.lock), true);
      mod.releaseLock(handle);
      continue;
    }

    if (mutation === 'token-mismatch') {
      mod.releaseLock({ ...handle, token: randUuid(rng) });
      assert.equal(existsSync(ownerPath), true, `i=${i} token mismatch must keep owner.json`);
      assert.equal(existsSync(handle.lock), true, `i=${i} token mismatch must keep lock`);
      mod.releaseLock(handle);
    } else if (mutation === 'token-missing') {
      rmSync(ownerPath);
      mod.releaseLock(handle);
      assert.equal(existsSync(handle.lock), true, `i=${i} missing owner.json must keep lock`);
    } else if (mutation === 'mode-chmod-owner') {
      const nextMode = pick(rng, [0o640, 0o644, 0o660, 0o400]);
      chmodSync(ownerPath, nextMode);
      mod.releaseLock(handle);
      assert.equal(existsSync(ownerPath), true, `i=${i} mode mismatch (${nextMode.toString(8)}) must keep owner.json`);
      assert.equal(existsSync(handle.lock), true);
    } else if (mutation === 'owner-replaced-same-token') {
      const raw = readFileSync(ownerPath);
      rmSync(ownerPath);
      writeFileSync(ownerPath, raw, { mode: 0o600 });
      mod.releaseLock(handle);
      assert.equal(existsSync(ownerPath), true, `i=${i} replaced owner inode must keep owner.json`);
      assert.equal(existsSync(handle.lock), true);
    } else if (mutation === 'owner-hardlinked') {
      const linkPath = join(parent, 'extra-owner.json');
      linkSync(ownerPath, linkPath);
      mod.releaseLock(handle);
      assert.equal(existsSync(ownerPath), true, `i=${i} hardlinked owner.json must not be unlinked`);
      assert.equal(existsSync(handle.lock), true);
    } else if (mutation === 'owner-symlinked') {
      const decoy = join(parent, 'decoy.json');
      writeFileSync(decoy, readFileSync(ownerPath));
      rmSync(ownerPath);
      symlinkSync(decoy, ownerPath);
      mod.releaseLock(handle);
      assert.equal(lstatSync(ownerPath).isSymbolicLink(), true, `i=${i} symlink owner.json must not be unlinked`);
      assert.equal(existsSync(handle.lock), true);
    } else if (mutation === 'lock-ino-swap') {
      const moved = join(parent, 'moved-lock');
      rmSync(handle.lock, { recursive: true });
      mkdirSync(handle.lock, { mode: 0o700 });
      writeFileSync(ownerPath, JSON.stringify({ pid: process.pid, startedAt: Date.now(), token: handle.token }), { mode: 0o600 });
      assert.equal(existsSync(moved), false);
      mod.releaseLock(handle);
      assert.equal(existsSync(handle.lock), true, `i=${i} lock inode swap must keep replacement lock`);
    } else if (mutation === 'owner-size-change') {
      writeFileSync(ownerPath, JSON.stringify({ pid: process.pid, startedAt: Date.now(), token: handle.token, pad: randHex(rng, 16) }), { mode: 0o600 });
      mod.releaseLock(handle);
      assert.equal(existsSync(ownerPath), true, `i=${i} owner size change must keep owner.json`);
    } else if (mutation === 'owner-mtime-change') {
      const shifted = new Date(Date.now() - randInt(rng, 2000, 60000));
      utimesSync(ownerPath, shifted, shifted);
      mod.releaseLock(handle);
      assert.equal(existsSync(ownerPath), true, `i=${i} owner mtime change must keep owner.json`);
    } else if (mutation === 'lock-dir-symlink') {
      const realLock = join(parent, 'real-lock');
      mkdirSync(realLock, { mode: 0o700 });
      writeFileSync(join(realLock, 'owner.json'), readFileSync(ownerPath), { mode: 0o600 });
      rmSync(handle.lock, { recursive: true });
      symlinkSync(realLock, handle.lock, 'dir');
      mod.releaseLock(handle);
      assert.equal(lstatSync(handle.lock).isSymbolicLink(), true, `i=${i} symlink lock dir must not be removed`);
      assert.equal(existsSync(join(realLock, 'owner.json')), true);
    }
  }
});

test('fuzz export-native-artwork: duplicate JSON keys and invalid UTF-8 in owner.json always fail closed', async t => {
  const rng = makeRng(0xbad00f12);
  const f = artworkFixture(t, 3);
  mkdirSync(f.to);
  const lock = join(f.to, '.export.lock');

  // 220 duplicate-key owner.json payloads.
  for (let i = 0; i < 220; i++) {
    mkdirSync(lock, { mode: 0o700 });
    const deadPid = findDeadPid(rng);
    const payload = makeDuplicateOwnerJson(rng, deadPid);
    writeFileSync(join(lock, 'owner.json'), payload, 'utf8');
    // Also backdate half of them beyond STALE_LOCK_AGE_MS to prove age does not bypass validation.
    if (i % 2 === 0) {
      const old = new Date(Date.now() - STALE_LOCK_AGE_MS - randInt(rng, 1000, 120000));
      utimesSync(lock, old, old);
      utimesSync(join(lock, 'owner.json'), old, old);
    }
    assert.throws(() => exportArtwork({ app: f.app, to: f.to }), /Artwork export locked/,
      `dup-key i=${i} must fail closed: ${payload}`);
    assert.equal(existsSync(lock), true, `dup-key i=${i} must preserve lock`);
    rmSync(lock, { recursive: true });
  }

  // 220 invalid UTF-8 owner.json payloads.
  for (let i = 0; i < 220; i++) {
    mkdirSync(lock, { mode: 0o700 });
    const deadPid = findDeadPid(rng);
    const bad = makeMalformedUtf8(rng);
    const variant = randInt(rng, 0, 2);
    const payload = variant === 0
      ? Buffer.concat([Buffer.from(`{"pid":${deadPid},"startedAt":1,"t":"`), bad, Buffer.from('"}')])
      : variant === 1
        ? Buffer.concat([bad, Buffer.from(`{"pid":${deadPid},"startedAt":1}`)])
        : Buffer.concat([Buffer.from(`{"pid":${deadPid},"startedAt":1,"token":"${randUuid(rng)}"}`), bad]);
    writeFileSync(join(lock, 'owner.json'), payload);
    if (i % 2 === 0) {
      const old = new Date(Date.now() - STALE_LOCK_AGE_MS - randInt(rng, 1000, 120000));
      utimesSync(lock, old, old);
    }
    assert.throws(() => exportArtwork({ app: f.app, to: f.to }), /Artwork export locked/,
      `bad-utf8 i=${i} must fail closed`);
    assert.equal(existsSync(lock), true, `bad-utf8 i=${i} must preserve lock`);
    rmSync(lock, { recursive: true });
  }

  // Leading/trailing UTF-8 BOM must fail closed (ignoreBOM: true leaves U+FEFF for JSON.parse).
  for (const bomPos of ['prefix', 'suffix']) {
    mkdirSync(lock, { mode: 0o700 });
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    const body = Buffer.from(`{"pid":${findDeadPid(rng)},"startedAt":1,"token":"${randUuid(rng)}"}`);
    writeFileSync(join(lock, 'owner.json'), bomPos === 'prefix' ? Buffer.concat([bom, body]) : Buffer.concat([body, bom]));
    assert.throws(() => exportArtwork({ app: f.app, to: f.to }), /Artwork export locked/,
      `bom-${bomPos} must fail closed`);
    assert.equal(existsSync(lock), true);
    rmSync(lock, { recursive: true });
  }

  // Non-finite numeric overflow (1e309), live PID, negative PID, extra file, hardlink, and fresh empty owner.json.
  const mod = await loadExportInternals(t);
  const edgeCases = [
    ['non-finite-startedAt', `{"pid":${findDeadPid(rng)},"startedAt":1e309}`],
    ['live-self-pid', JSON.stringify({ pid: process.pid, startedAt: 1, token: randUuid(rng) })],
    ['negative-pid', JSON.stringify({ pid: -1, startedAt: 1, token: randUuid(rng) })],
    ['zero-pid', JSON.stringify({ pid: 0, startedAt: 1, token: randUuid(rng) })],
    ['float-pid', `{"pid":999999.5,"startedAt":1}`],
    ['array-root', `[${findDeadPid(rng)}]`],
    ['null-root', 'null'],
    ['empty-fresh', ''],
  ];
  for (const [label, body] of edgeCases) {
    mkdirSync(lock, { mode: 0o700 });
    writeFileSync(join(lock, 'owner.json'), body);
    assert.equal(mod.tryRecoverStaleLock(f.to, lock, '.export.lock'), false, `edge ${label} must not recover`);
    rmSync(lock, { recursive: true });
  }
  // Empty owner.json aged < STALE_LOCK_AGE_MS stays locked; aged >= STALE_LOCK_AGE_MS recovers.
  mkdirSync(lock, { mode: 0o700 });
  writeFileSync(join(lock, 'owner.json'), '');
  const almostOld = new Date(Date.now() - (STALE_LOCK_AGE_MS - 15000));
  utimesSync(lock, almostOld, almostOld);
  assert.equal(mod.tryRecoverStaleLock(f.to, lock, '.export.lock'), false, 'empty owner below age limit must not recover');
  const pastOld = new Date(Date.now() - (STALE_LOCK_AGE_MS + 5000));
  utimesSync(lock, pastOld, pastOld);
  assert.equal(mod.tryRecoverStaleLock(f.to, lock, '.export.lock'), true, 'empty owner past age limit must recover');
  assert.equal(existsSync(lock), false);

  // Hardlinked owner.json with dead PID is never recovered.
  const outside = join(f.root, 'outside-owner.json');
  mkdirSync(lock, { mode: 0o700 });
  writeFileSync(outside, JSON.stringify({ pid: findDeadPid(rng), startedAt: 1, token: randUuid(rng) }));
  linkSync(outside, join(lock, 'owner.json'));
  assert.equal(mod.tryRecoverStaleLock(f.to, lock, '.export.lock'), false, 'hardlinked owner.json must not recover');
  rmSync(lock, { recursive: true });

  // Extra file inside lock dir prevents stale recovery.
  mkdirSync(lock, { mode: 0o700 });
  writeFileSync(join(lock, 'owner.json'), JSON.stringify({ pid: findDeadPid(rng), startedAt: 1 }));
  writeFileSync(join(lock, 'stray'), 'x');
  assert.equal(mod.tryRecoverStaleLock(f.to, lock, '.export.lock'), false, 'lock with extra entry must not recover');
  rmSync(lock, { recursive: true });
});

test('fuzz export-native-artwork: CLI SyntaxError masking never leaks active.json snippets', t => {
  const rng = makeRng(0x51a7a501);
  const f = artworkFixture(t, 4);
  for (let i = 0; i < 20; i++) {
    const dir = join(f.root, `bad-${i}`);
    mkdirSync(dir);
    const secret = `tok_${randToken(rng, 20)}`;
    const malformed = pick(rng, [
      `{"version":"${secret}"`,
      `{"version":1,"files":[{"name":"${secret}",`,
      `{bad:"https://user:${secret}@example.invalid/a?token=${secret}"}`,
      `[{"k":"${secret}"}]trailing`,
      `{"x":${secret}}`,
    ]);
    writeFileSync(join(dir, 'active.json'), malformed);
    const res = spawnSync(
      process.execPath,
      [TOOL('export-native-artwork.mjs'), '--app', f.app, '--to', dir],
      { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
    );
    assert.equal(res.status, 1);
    assert.equal(res.stderr.trim(), 'Invalid JSON input.', `i=${i} malformed=${malformed}`);
    assert.ok(!res.stderr.includes(secret), `i=${i} leaked secret in stderr`);
  }
});

// ---------------------------------------------------------------------------
// Section B: tools/generate-native-pins.mjs
// ---------------------------------------------------------------------------

test('fuzz generate-native-pins: single-open stability and hardlink rejection across all inputs', t => {
  const rng = makeRng(0x71a50001);
  const src = readFileSync(TOOL('generate-native-pins.mjs'), 'utf8');
  // Single-open stability source invariants.
  assert.doesNotMatch(src, /function readSlice\(/);
  assert.match(src, /function readSliceFd\(/);
  assert.equal((src.match(/\.nlink !== 1n/g) ?? []).length >= 5, true, 'expected nlink===1n across all input readers');
  assert.match(src, /stamp\(afterFd\) !== stamp\(before\) \|\| stamp\(afterPath\) !== stamp\(before\)/);
  assert.match(src, /fdBefore\.size !== BigInt\(bytes\)/);
  assert.match(src, /stat\.size !== BigInt\(bytes\)/);
  assert.match(src, /O_NOFOLLOW/);
  assert.match(src, /O_NONBLOCK/);

  const work = makeTmp(t, 'w9-fuzz-pins-nlink-');
  const extra = join(work, 'extra');
  mkdirSync(extra);

  // Hardlinked inputs across every reader path must exit 1.
  for (let i = 0; i < 12; i++) {
    const tag = `${i}-${randHex(rng, 4)}`;
    // 1. .tre in --hd-dir
    const hdDir = join(work, `hd-${tag}`);
    mkdirSync(hdDir);
    const treName = `akilleez_hd_core_tex_${String((i % 26) + 1).padStart(2, '0')}.tre`;
    const treBuf = makeTre5(i + 1, randInt(rng, 16, 128));
    writeFileSync(join(hdDir, treName), treBuf);
    linkSync(join(hdDir, treName), join(extra, `${tag}-${treName}`));
    const rTre = spawnSync(
      process.execPath,
      [TOOL('generate-native-pins.mjs'), '--hd-dir', hdDir, '--out-indices', join(work, `out-hd-${tag}.json`)],
      { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
    );
    assert.equal(rTre.status, 1);
    assert.match(rTre.stderr, /Not a regular file/);

    // 2. .tre in --hash-dir
    const hashDir = join(work, `hash-${tag}`);
    mkdirSync(hashDir);
    writeFileSync(join(hashDir, treName), treBuf);
    linkSync(join(hashDir, treName), join(extra, `${tag}-hash-${treName}`));
    const baseIdx = join(work, `base-hash-${tag}.json`);
    writeFileSync(baseIdx, JSON.stringify([makeValidPinRow(treName, treBuf)], null, 2) + '\n');
    const rHash = spawnSync(
      process.execPath,
      [TOOL('generate-native-pins.mjs'), '--base-indices', baseIdx, '--hash-dir', hashDir, '--out-indices', join(work, `out-hash-${tag}.json`)],
      { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
    );
    assert.equal(rHash.status, 1);
    assert.match(rHash.stderr, /Invalid archive for whole-file pin/);

    // 3. --mount-cfg hardlinked
    const cfgPath = join(work, `cfg-${tag}.cfg`);
    writeFileSync(cfgPath, `[SharedFile]\nmaxSearchPriority=60\nsearchTree_00_60=${treName}\n`);
    linkSync(cfgPath, join(extra, `${tag}.cfg`));
    const rCfg = spawnSync(
      process.execPath,
      [TOOL('generate-native-pins.mjs'), '--base-indices', baseIdx, '--mount-cfg', cfgPath, '--out-indices', join(work, `out-cfg-${tag}.json`)],
      { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
    );
    assert.equal(rCfg.status, 1);
    assert.match(rCfg.stderr, /not a regular file/i);
  }

  // 4. Hardlinked loose root/program file is rejected.
  const looseDir = join(work, 'loose');
  mkdirSync(looseDir);
  populateLooseDir(looseDir, 7);
  const allLooseNames = [...looseRootSizes.keys(), ...looseProgramSizes.keys()];
  const victim = pick(rng, allLooseNames);
  const victimLink = join(extra, 'loose-victim-link');
  linkSync(join(looseDir, victim), victimLink);
  const rLoose = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--loose-dir', looseDir, '--out-loose', join(work, 'out-loose.json')],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rLoose.status, 1);
  assert.match(rLoose.stderr, /not a regular file/i);
  assert.equal(existsSync(join(work, 'out-loose.json')), false);
  rmSync(victimLink);

  // 5. Output refuses to overwrite a pinned archive (directly or via hardlink).
  const validHashDir = join(work, 'valid-hash');
  mkdirSync(validHashDir);
  const treBuf = makeTre5(99, 32);
  const treFile = join(validHashDir, 'akilleez_hd_core_tex_01.tre');
  writeFileSync(treFile, treBuf);
  const baseValid = join(work, 'base-valid.json');
  writeFileSync(baseValid, JSON.stringify([makeValidPinRow('akilleez_hd_core_tex_01.tre', treBuf)], null, 2) + '\n');
  const rOverwrite = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--base-indices', baseValid, '--hash-dir', validHashDir, '--out-indices', treFile],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rOverwrite.status, 1);
  assert.match(rOverwrite.stderr, /Refusing to overwrite a pinned archive/);
  const outHardlink = join(work, 'out-points-to-tre.json');
  linkSync(treFile, outHardlink);
  const rOverwriteHardlink = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--base-indices', baseValid, '--hash-dir', validHashDir, '--out-indices', outHardlink],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rOverwriteHardlink.status, 1);
  assert.match(rOverwriteHardlink.stderr, /Invalid archive for whole-file pin/);
});

test('fuzz generate-native-pins: MAX_PIN_FILE 512 KiB vs 512 KiB + 1 B boundary on --out-indices and --out-loose', t => {
  const rng = makeRng(0x51200002);
  const work = makeTmp(t, 'w9-fuzz-pins-max-');
  const treBuf = makeTre5(5, 32);
  const treName = 'akilleez_hd_core_tex_01.tre';
  const hashDir = join(work, 'hash');
  mkdirSync(hashDir);
  writeFileSync(join(hashDir, treName), treBuf);

  const looseDir = join(work, 'loose');
  mkdirSync(looseDir);
  populateLooseDir(looseDir, 5);

  // Helper to craft a single-row base-indices JSON whose JSON.stringify(row, null, 2)+'\n'
  // has an exact UTF-8 byte length (using an extra field `pad`).
  function makeExactIndicesJson(targetBytes, extraOverrides = {}) {
    const base = makeValidPinRow(treName, treBuf, { pad: '', ...extraOverrides });
    const overhead = Buffer.byteLength(JSON.stringify([base], null, 2) + '\n');
    const padLen = targetBytes - overhead;
    assert.ok(padLen >= 0);
    base.pad = 'a'.repeat(padLen);
    const out = JSON.stringify([base], null, 2) + '\n';
    assert.equal(Buffer.byteLength(out), targetBytes);
    return out;
  }

  // Exact 524,288 bytes -> accepted on --out-indices.
  const idxExact = join(work, 'idx-512k.json');
  const outExact = join(work, 'out-idx-512k.json');
  writeFileSync(idxExact, makeExactIndicesJson(MAX_PIN_FILE), 'utf8');
  const rOk = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--base-indices', idxExact, '--out-indices', outExact],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rOk.status, 0, rOk.stderr);
  assert.equal(Buffer.byteLength(readFileSync(outExact)), MAX_PIN_FILE);

  // 524,289 bytes -> rejected on --base-indices input.
  const idxOver = join(work, 'idx-512k-plus1.json');
  const outOver = join(work, 'out-idx-512k-plus1.json');
  writeFileSync(idxOver, makeExactIndicesJson(MAX_PIN_FILE + 1), 'utf8');
  const rOver = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--base-indices', idxOver, '--out-indices', outOver],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rOver.status, 1);
  assert.match(rOver.stderr, /exceeds size limit \(524288 bytes\)/);
  assert.equal(existsSync(outOver), false);

  // Multi-byte UTF-8: JS string length < 524,288 but Buffer.byteLength === 524,289 -> rejected!
  const mbBase = makeValidPinRow(treName, treBuf, { pad: '' });
  const mbOverhead = Buffer.byteLength(JSON.stringify([mbBase], null, 2) + '\n');
  const multiBytes = 'é'; // 2 UTF-8 bytes, 1 UTF-16 code unit
  const pairs = Math.floor((MAX_PIN_FILE + 1 - mbOverhead) / 2);
  const rem = (MAX_PIN_FILE + 1 - mbOverhead) - pairs * 2;
  mbBase.pad = multiBytes.repeat(pairs) + 'x'.repeat(rem);
  const mbText = JSON.stringify([mbBase], null, 2) + '\n';
  assert.ok(mbText.length < MAX_PIN_FILE, 'JS UTF-16 length should be < MAX_PIN_FILE');
  assert.equal(Buffer.byteLength(mbText), MAX_PIN_FILE + 1);
  const idxMb = join(work, 'idx-mb.json');
  const outMb = join(work, 'out-idx-mb.json');
  writeFileSync(idxMb, mbText, 'utf8');
  const rMb = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--base-indices', idxMb, '--out-indices', outMb],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rMb.status, 1);
  assert.match(rMb.stderr, /exceeds size limit \(524288 bytes\)/);
  assert.equal(existsSync(outMb), false);

  // --hash-dir expansion: input is <= 524,288 bytes without fileSha256, adding fileSha256 pushes output > 524,288!
  const expText = makeExactIndicesJson(MAX_PIN_FILE - 40);
  assert.equal(Buffer.byteLength(expText), MAX_PIN_FILE - 40);
  const idxExp = join(work, 'idx-expand.json');
  const outExp = join(work, 'out-idx-expand.json');
  writeFileSync(idxExp, expText, 'utf8');
  const rExp = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--base-indices', idxExp, '--hash-dir', hashDir, '--out-indices', outExp],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rExp.status, 1);
  assert.match(rExp.stderr, /Whole-file pins exceed the catalog size limit/);
  assert.equal(existsSync(outExp), false);

  // Also check serialized-output MAX_PIN_FILE boundary when compact input <= 524,288 expands under pretty-printing!
  const compactBase = makeValidPinRow(treName, treBuf, { pad: '' });
  const prettyOverhead = Buffer.byteLength(JSON.stringify([compactBase], null, 2) + '\n');
  compactBase.pad = 'b'.repeat(MAX_PIN_FILE + 1 - prettyOverhead);
  const compactText = JSON.stringify([compactBase]); // shorter than pretty-printed!
  assert.ok(Buffer.byteLength(compactText) < MAX_PIN_FILE);
  assert.equal(Buffer.byteLength(JSON.stringify([compactBase], null, 2) + '\n'), MAX_PIN_FILE + 1);
  const idxCompact = join(work, 'idx-compact-expand.json');
  const outCompact = join(work, 'out-idx-compact-expand.json');
  const outLooseAtomic = join(work, 'out-loose-atomic.json');
  writeFileSync(idxCompact, compactText, 'utf8');
  const rCompact = spawnSync(
    process.execPath,
    [
      TOOL('generate-native-pins.mjs'),
      '--base-indices', idxCompact,
      '--out-indices', outCompact,
      '--loose-dir', looseDir,
      '--out-loose', outLooseAtomic,
    ],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rCompact.status, 1);
  assert.match(rCompact.stderr, /Indices catalog exceeds the size limit/);
  assert.equal(existsSync(outCompact), false);
  assert.equal(existsSync(outLooseAtomic), false, 'failed --out-indices must prevent writing --out-loose');

  // --base-loose at exact 524,288 bytes (accepted) vs 524,289 bytes (rejected).
  const validLooseBase = [];
  for (const [name, size] of looseRootSizes) {
    validLooseBase.push({ name, bytes: size, sha256: sha256Hex(readFileSync(join(looseDir, name))) });
  }
  validLooseBase.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const rawLooseJson = JSON.stringify(validLooseBase);
  const paddedOk = rawLooseJson + ' '.repeat(MAX_PIN_FILE - Buffer.byteLength(rawLooseJson));
  assert.equal(Buffer.byteLength(paddedOk), MAX_PIN_FILE);
  const paddedOver = paddedOk + ' ';
  assert.equal(Buffer.byteLength(paddedOver), MAX_PIN_FILE + 1);

  const blOk = join(work, 'base-loose-512k.json');
  const olOk = join(work, 'out-loose-512k.json');
  writeFileSync(blOk, paddedOk, 'utf8');
  const rLooseOk = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--loose-dir', looseDir, '--base-loose', blOk, '--out-loose', olOk],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rLooseOk.status, 0, rLooseOk.stderr);
  assert.ok(Buffer.byteLength(readFileSync(olOk)) <= MAX_PIN_FILE);
  assert.doesNotThrow(() => validateLoose(JSON.parse(readFileSync(olOk, 'utf8')), 'hd'));

  const blOver = join(work, 'base-loose-512k-plus1.json');
  const olOver = join(work, 'out-loose-512k-plus1.json');
  writeFileSync(blOver, paddedOver, 'utf8');
  const rLooseOver = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--loose-dir', looseDir, '--base-loose', blOver, '--out-loose', olOver],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rLooseOver.status, 1);
  assert.match(rLooseOver.stderr, /exceeds size limit \(524288 bytes\)/);
  assert.equal(existsSync(olOver), false);

  // Confirm random near-boundary sizes for --out-indices serialize strictly <= MAX_PIN_FILE.
  for (let i = 0; i < 6; i++) {
    const delta = randInt(rng, -64, 64);
    const sz = MAX_PIN_FILE + delta;
    const pIn = join(work, `fuzz-idx-in-${i}.json`);
    const pOut = join(work, `fuzz-idx-out-${i}.json`);
    writeFileSync(pIn, makeExactIndicesJson(sz), 'utf8');
    const r = spawnSync(
      process.execPath,
      [TOOL('generate-native-pins.mjs'), '--base-indices', pIn, '--out-indices', pOut],
      { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
    );
    if (sz <= MAX_PIN_FILE) {
      assert.equal(r.status, 0, `sz=${sz} failed: ${r.stderr}`);
      assert.equal(Buffer.byteLength(readFileSync(pOut)), sz);
      assert.doesNotThrow(() => parsePins(readFileSync(pOut, 'utf8')));
    } else {
      assert.equal(r.status, 1, `sz=${sz} should have failed`);
      assert.equal(existsSync(pOut), false);
    }
  }
});

test('fuzz generate-native-pins: malformed JSON SyntaxError masking and duplicate/non-finite handling', t => {
  const rng = makeRng(0xbadc0de3);
  const work = makeTmp(t, 'w9-fuzz-pins-json-');
  const looseDir = join(work, 'loose');
  mkdirSync(looseDir);
  populateLooseDir(looseDir, 2);

  for (let i = 0; i < 20; i++) {
    const secret = `pinSec_${randToken(rng, 22)}`;
    const malformed = pick(rng, [
      `[{"name":"${secret}"`,
      `{"token":"${secret}":}`,
      `[https://u:${secret}@host.invalid/?sig=${secret}]`,
      `[{"name":"a.tre","bytes":${secret}}]`,
      `{"a":1} ${secret}`,
    ]);
    const idxFile = join(work, `bad-idx-${i}.json`);
    writeFileSync(idxFile, malformed, 'utf8');
    const rIdx = spawnSync(
      process.execPath,
      [TOOL('generate-native-pins.mjs'), '--base-indices', idxFile, '--out-indices', join(work, `oi-${i}.json`)],
      { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
    );
    assert.equal(rIdx.status, 1);
    assert.equal(rIdx.stderr.trim(), 'Base indices contains invalid JSON');
    assert.ok(!rIdx.stderr.includes(secret), `base-indices leaked secret on i=${i}`);

    const looseFile = join(work, `bad-loose-${i}.json`);
    writeFileSync(looseFile, malformed, 'utf8');
    const rLoose = spawnSync(
      process.execPath,
      [TOOL('generate-native-pins.mjs'), '--loose-dir', looseDir, '--base-loose', looseFile, '--out-loose', join(work, `ol-${i}.json`)],
      { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
    );
    assert.equal(rLoose.status, 1);
    assert.equal(rLoose.stderr.trim(), 'Base loose contains invalid JSON');
    assert.ok(!rLoose.stderr.includes(secret), `base-loose leaked secret on i=${i}`);
  }

  // Duplicate keys fail closed without leaking values.
  const secretDup = `dupPin_${randToken(rng, 18)}`;
  const dupIdx = join(work, 'dup-idx.json');
  writeFileSync(dupIdx, `[{"name":"a.tre","name":"${secretDup}"}]`, 'utf8');
  const rDupIdx = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--base-indices', dupIdx, '--out-indices', join(work, 'od.json')],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rDupIdx.status, 1);
  assert.equal(rDupIdx.stderr.trim(), 'Base indices contains invalid JSON number or duplicate key');
  assert.ok(!rDupIdx.stderr.includes(secretDup));

  // Non-finite JSON number (1e309) fails closed without leaking secret.
  const nfIdx = join(work, 'nf-idx.json');
  writeFileSync(nfIdx, `[{"name":"a.tre","bytes":1e309,"note":"${secretDup}"}]`, 'utf8');
  const rNf = spawnSync(
    process.execPath,
    [TOOL('generate-native-pins.mjs'), '--base-indices', nfIdx, '--out-indices', join(work, 'onf.json')],
    { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
  );
  assert.equal(rNf.status, 1);
  assert.ok(!rNf.stderr.includes(secretDup));

  // Prototype-pollution keys (__proto__, constructor, prototype) are rejected.
  for (const badKey of ['__proto__', 'constructor', 'prototype']) {
    const pIdx = join(work, `proto-${badKey}.json`);
    const treBuf = makeTre5(11, 16);
    const row = JSON.stringify(makeValidPinRow('akilleez_hd_core_tex_01.tre', treBuf)).slice(0, -1) + `,"${badKey}":{"polluted":true}`;
    writeFileSync(pIdx, `[${row}}]`, 'utf8');
    const rP = spawnSync(
      process.execPath,
      [TOOL('generate-native-pins.mjs'), '--base-indices', pIdx, '--out-indices', join(work, `op-${badKey}.json`)],
      { encoding: 'utf8', env: CPU_ENV, timeout: 10000 },
    );
    assert.equal(rP.status, 1);
    assert.match(rP.stderr, /invalid archive pin/i);
  }
});

// ---------------------------------------------------------------------------
// Section C: tools/hd-library.mjs
// ---------------------------------------------------------------------------

test('fuzz hd-library: BigInt downloadSpace precision past Number.MAX_SAFE_INTEGER and invalid bounds', t => {
  const rng = makeRng(0xd0110ad1);
  const blockSizes = [1n, 512n, 4096n, 65536n, 1048576n, 131071n, 4093n];

  // Exact boundary: MAX_SAFE_INTEGER (Number) vs MAX_SAFE_INTEGER + 1 (BigInt).
  const atMax = downloadSpace([{ bytes: Number.MAX_SAFE_INTEGER, offset: 0 }], 4096n);
  assert.equal(typeof atMax.download, 'number');
  assert.equal(atMax.download, Number.MAX_SAFE_INTEGER);
  const pastMax = downloadSpace([{ bytes: Number.MAX_SAFE_INTEGER, offset: 0 }, { bytes: 1, offset: 0 }], 4096n);
  assert.equal(typeof pastMax.download, 'bigint');
  assert.equal(pastMax.download, BigInt(Number.MAX_SAFE_INTEGER) + 1n);

  // Empty pending list.
  assert.deepEqual(downloadSpace([], 4096n), { download: 0, growth: 0n, peak: 0n });

  // 400 randomized BigInt oracle trials including sums well beyond 2^53.
  for (let i = 0; i < 400; i++) {
    const block = pick(rng, blockSizes);
    const forceBig = i % 3 === 0;
    const count = randInt(rng, 1, 8);
    const pending = [];
    for (let j = 0; j < count; j++) {
      if (forceBig && j === 0) {
        const bytes = Number.MAX_SAFE_INTEGER - randInt(rng, 0, 1024);
        const offset = randInt(rng, 0, 512);
        pending.push({ bytes, offset });
      } else if (forceBig && j === 1) {
        const bytes = randInt(rng, 2048, 10_000_000);
        const offset = randInt(rng, 0, bytes);
        pending.push({ bytes, offset });
      } else {
        const bytes = randInt(rng, 0, 50_000_000);
        const offset = randInt(rng, 0, bytes);
        pending.push({ bytes, offset });
      }
    }
    const blocks = n => (BigInt(n) + block - 1n) / block;
    let expDownload = 0n;
    let expGrowth = 0n;
    let expPeak = 0n;
    for (const { bytes, offset } of pending) {
      expDownload += BigInt(bytes) - BigInt(offset);
      expGrowth += blocks(bytes) - blocks(offset);
      const copying = expGrowth + blocks(bytes);
      if (copying > expPeak) expPeak = copying;
    }
    const actual = downloadSpace(pending, block);
    if (expDownload <= BigInt(Number.MAX_SAFE_INTEGER)) {
      assert.equal(typeof actual.download, 'number', `i=${i}`);
      assert.equal(actual.download, Number(expDownload), `i=${i}`);
    } else {
      assert.equal(typeof actual.download, 'bigint', `i=${i}`);
      assert.equal(actual.download, expDownload, `i=${i}`);
    }
    assert.equal(actual.growth, expGrowth * block, `i=${i} growth`);
    assert.equal(actual.peak, expPeak * block, `i=${i} peak`);
  }

  // Invalid block sizes and entries must throw.
  for (const badBlock of [0n, -1n, -4096n, 4096, 0, NaN, '4096', null, undefined]) {
    assert.throws(() => downloadSpace([{ bytes: 10, offset: 0 }], badBlock), /Invalid filesystem block size/);
  }
  for (const badEntry of [
    { bytes: -1, offset: 0 },
    { bytes: 10, offset: -1 },
    { bytes: 10, offset: 11 },
    { bytes: Number.MAX_SAFE_INTEGER + 1, offset: 0 },
    { bytes: 10.5, offset: 0 },
    { bytes: 10, offset: 0.5 },
    { bytes: 10n, offset: 0 },
    { bytes: NaN, offset: 0 },
    { bytes: Infinity, offset: 0 },
  ]) {
    assert.throws(() => downloadSpace([badEntry], 4096n), /Invalid download space entry/);
  }
});

test('fuzz hd-library: nlink > 1n and parent-dir / grandparent-dir symlink rejection', async t => {
  const rng = makeRng(0x57a11c01);
  const work = makeTmp(t, 'w9-fuzz-hd-paths-');
  const libDir = join(work, 'lib');
  const extra = join(work, 'extra');
  const realRoot = join(work, 'real-parent');
  const realNested = join(realRoot, 'nested');
  mkdirSync(libDir);
  mkdirSync(extra);
  mkdirSync(realNested, { recursive: true });
  const symParent = join(work, 'sym-parent');
  symlinkSync(realRoot, symParent, 'dir');

  const mod = await loadHdInternals(t);

  // Parent & grandparent symlink rejection in readRegularFile (both required and optional).
  for (let i = 0; i < 16; i++) {
    const useNested = i % 2 === 1;
    const base = useNested ? join(symParent, 'nested') : symParent;
    const realBase = useNested ? realNested : realRoot;
    const name = `file-${i}-${randHex(rng, 4)}.json`;
    const exists = rng() < 0.7;
    if (exists) writeFileSync(join(realBase, name), '{}', 'utf8');
    await assert.rejects(
      () => mod.readRegularFile(join(base, name), 65536, 'Rejected symlink parent.', i % 4 === 0),
      /Rejected symlink parent/,
      `i=${i} nested=${useNested} exists=${exists}`,
    );
  }

  // Hardlinked --links file and symlinked parent for --links / SWG_HD_LIBRARY via CLI.
  const secretLinks = `linkSec_${randToken(rng, 18)}`;
  const validLinksReal = join(realNested, 'links.json');
  writeFileSync(validLinksReal, `{"x":"${secretLinks}"`, 'utf8'); // malformed too, but symlink check happens first
  const rSymGrand = spawnSync(
    process.execPath,
    [TOOL('hd-library.mjs'), 'starter', '--to', libDir, '--links', join(symParent, 'nested', 'links.json')],
    { encoding: 'utf8', env: { ...CPU_ENV, SWG_HD_LIBRARY: join(work, 'settings.json') }, timeout: 10000 },
  );
  assert.equal(rSymGrand.status, 1);
  assert.match(rSymGrand.stderr, /Invalid links file/);
  assert.ok(!rSymGrand.stderr.includes(secretLinks));

  // Hardlinked settings file (SWG_HD_LIBRARY) is rejected.
  const settings = join(work, 'hd-settings.json');
  writeFileSync(settings, '{}', 'utf8');
  linkSync(settings, join(extra, 'hd-settings-link.json'));
  const rHardSettings = spawnSync(
    process.execPath,
    [TOOL('hd-library.mjs'), 'status'],
    { encoding: 'utf8', env: { ...CPU_ENV, SWG_HD_LIBRARY: settings }, timeout: 10000 },
  );
  assert.equal(rHardSettings.status, 1);
  assert.match(rHardSettings.stderr, /Unexpected file at HD settings path/);

  // Symlinked parent dir for SWG_HD_LIBRARY when file exists is rejected.
  writeFileSync(join(realNested, 'hd.json'), '{}', 'utf8');
  const rSymSettingsExisting = spawnSync(
    process.execPath,
    [TOOL('hd-library.mjs'), 'status'],
    { encoding: 'utf8', env: { ...CPU_ENV, SWG_HD_LIBRARY: join(symParent, 'nested', 'hd.json') }, timeout: 10000 },
  );
  assert.equal(rSymSettingsExisting.status, 1);
  assert.match(rSymSettingsExisting.stderr, /Unexpected file at HD settings path/);

  // Hardened (Wave 10b-3): status/detach go straight through readSettings(file) -> assertRealParent(),
  // so missing SWG_HD_LIBRARY inside a symlinked parent dir is rejected with exit 1.
  const rSymSettingsMissing = spawnSync(
    process.execPath,
    [TOOL('hd-library.mjs'), 'status'],
    { encoding: 'utf8', env: { ...CPU_ENV, SWG_HD_LIBRARY: join(symParent, 'nested', 'missing-hd.json') }, timeout: 10000 },
  );
  assert.equal(rSymSettingsMissing.status, 1);
  assert.match(rSymSettingsMissing.stderr, /Unexpected file at HD settings path/);

  // Hardlinked .part file in install() is rejected.
  const row = release.starter[0];
  const partName = `.swg-hd-${row.sha256}.part`;
  const partPath = join(libDir, partName);
  writeFileSync(partPath, Buffer.alloc(64, 1));
  linkSync(partPath, join(extra, 'part-link'));
  await assert.rejects(
    () => install({ tier: 'starter', root: libDir, file: join(work, 'ok-settings.json'), mirror: 'https://example.invalid/hd/', log: () => {} }),
    /Check partial download/,
  );

  // readRegularFile exact max boundary (max vs max + 1) and invalid UTF-8 rejection.
  const boundPath = join(realRoot, 'bound.json');
  writeFileSync(boundPath, 'a'.repeat(128), 'utf8');
  assert.equal((await mod.readRegularFile(boundPath, 128, 'Bad file.')).text.length, 128);
  await assert.rejects(() => mod.readRegularFile(boundPath, 127, 'Bad file.'), /Bad file/);
  const badUtf8 = join(realRoot, 'bad-utf8.json');
  writeFileSync(badUtf8, Buffer.concat([Buffer.from('{"a":"'), makeMalformedUtf8(rng), Buffer.from('"}')]));
  await assert.rejects(() => mod.readRegularFile(badUtf8, 128, 'Bad utf8.'), /Bad utf8/);
});

test('fuzz hd-library: copyFile non-EEXIST non-unlink safety and ENOENT race characterization', async t => {
  const rng = makeRng(0xc097f11e);
  const hookVar = '__w9HdHook';
  const mod = await loadHdInternals(t, hookVar);
  const work = makeTmp(t, 'w9-fuzz-copy-');

  // Build a minimal valid TRE5 buffer (36 bytes) so verifyArchive passes on temp.
  const treBuf = makeTre5(1, 0);
  const row = {
    name: 'akilleez_hd_web_starter.tre',
    bytes: treBuf.length,
    files: 1,
    sha256: sha256Hex(treBuf),
  };
  // Build a minimal valid uncompressed TRE5 with 1 member so verifyArchive() succeeds 100%!
  function makeValidSingleFileTre5(memberPath, payload) {
    const headerSize = 36;
    const dataOffset = headerSize;
    const nameBuf = Buffer.from(memberPath + '\0', 'latin1');
    const recordOffset = dataOffset + payload.length;
    const record = Buffer.alloc(24);
    record.writeUInt32LE(0x12345678, 0); // crc
    record.writeUInt32LE(payload.length, 4); // length
    record.writeUInt32LE(dataOffset, 8); // offset
    record.writeUInt32LE(0, 12); // method = uncompressed
    record.writeUInt32LE(payload.length, 16); // packed
    record.writeUInt32LE(0, 20); // name offset
    const total = recordOffset + record.length + nameBuf.length;
    const buf = Buffer.alloc(total);
    buf.write('EERT5000', 0, 'latin1');
    buf.writeUInt32LE(1, 8); // fileCount
    buf.writeUInt32LE(recordOffset, 12); // tocOffset
    buf.writeUInt32LE(0, 16); // tocComp
    buf.writeUInt32LE(record.length, 20); // tocSize
    buf.writeUInt32LE(0, 24); // nameComp
    buf.writeUInt32LE(nameBuf.length, 28); // nameSize
    buf.writeUInt32LE(nameBuf.length, 32); // expanded nameSize
    payload.copy(buf, dataOffset);
    record.copy(buf, recordOffset);
    nameBuf.copy(buf, recordOffset + record.length);
    return buf;
  }

  const validTre = makeValidSingleFileTre5('texture/fuzz_test.dds', Buffer.alloc(16, 0x42));
  const validRow = {
    name: 'akilleez_hd_web_starter.tre',
    bytes: validTre.length,
    files: 1,
    sha256: sha256Hex(validTre),
  };
  void row;

  const protectedCodes = ['EEXIST', 'EACCES', 'EPERM', 'EROFS', 'EISDIR'];
  const cleanupCodes = ['ENOSPC', 'EIO'];
  const allCodes = [...protectedCodes, ...cleanupCodes];

  for (let i = 0; i < 60; i++) {
    const dir = join(work, `case-${i}`);
    mkdirSync(dir);
    const partPath = join(dir, `.swg-hd-${validRow.sha256}.part`);
    const destPath = join(dir, validRow.name);
    writeFileSync(partPath, validTre);

    const code = pick(rng, allCodes);
    const raceCreatesDest = protectedCodes.includes(code) || rng() < 0.5;
    let unlinkedDest = false;
    globalThis[hookVar] = {
      link: async () => {
        const err = new Error('EXDEV');
        err.code = pick(rng, ['EXDEV', 'EPERM', 'ENOTSUP']);
        throw err;
      },
      copyFile: async () => {
        // Simulate concurrent creator or partial creation during copyFile.
        if (raceCreatesDest) writeFileSync(destPath, 'concurrent-winner');
        const err = new Error(`mock ${code}`);
        err.code = code;
        throw err;
      },
      unlink: async (orig, p) => {
        if (p === destPath) unlinkedDest = true;
        return orig(p);
      },
    };
    try {
      await assert.rejects(
        () => mod.acquire(dir, validRow, {
          local: false,
          mirror: 'https://example.invalid/hd/',
          fetcher: async () => { throw new Error('should resume full part without fetch'); },
          log: () => {},
          retry: async () => {},
        }, new Set()),
        err => err?.code === code,
      );
    } finally {
      delete globalThis[hookVar];
    }

    if (protectedCodes.includes(code)) {
      assert.equal(unlinkedDest, false, `i=${i} code=${code} must NOT unlink destPath`);
      assert.equal(existsSync(destPath), true, `i=${i} code=${code} must preserve existing destPath`);
    } else {
      // Partial-write failure codes (ENOSPC/EIO) when beforeCopy was falsy unlink destPath
      // only if a strictly partial regular file actually exists at destPath (Wave 10b-3 / 10c-2c).
      assert.equal(unlinkedDest, raceCreatesDest, `i=${i} code=${code} unlinks only partial destPath when present`);
    }
  }

  // Hardened (Wave 10b-3 / 10c-2c):
  // On Linux libuv, copyFile(missingSrc, existingDst, COPYFILE_EXCL) checks src first and throws ENOENT.
  // Because acquire() only unlinks on postCreateCopyError() codes (ENOSPC/EDQUOT/EIO/EFBIG/EPIPE/EREMOTEIO),
  // ENOENT now preserves the concurrent winner at raceDest.
  const raceDir = join(work, 'enoent-race');
  mkdirSync(raceDir);
  const racePart = join(raceDir, `.swg-hd-${validRow.sha256}.part`);
  const raceDest = join(raceDir, validRow.name);
  writeFileSync(racePart, validTre);
  let raceUnlinked = false;
  globalThis[hookVar] = {
    link: async () => {
      const err = new Error('EXDEV');
      err.code = 'EXDEV';
      throw err;
    },
    copyFile: async (origCopy, src, dst, mode) => {
      // Simulate: temp removed & concurrent process created dst right before copyFile runs.
      rmSync(src);
      writeFileSync(dst, 'other-installer-file');
      return origCopy(src, dst, mode);
    },
    unlink: async (orig, p) => {
      if (p === raceDest) raceUnlinked = true;
      return orig(p);
    },
  };
  try {
    await assert.rejects(
      () => mod.acquire(raceDir, validRow, {
        local: false,
        mirror: 'https://example.invalid/hd/',
        fetcher: async () => { throw new Error('should not fetch'); },
        log: () => {},
        retry: async () => {},
      }, new Set()),
      err => err?.code === 'ENOENT',
    );
  } finally {
    delete globalThis[hookVar];
  }
  assert.equal(raceUnlinked, false, 'ENOENT race must NOT unlink concurrent dest (postCreateCopyError guard)');
  assert.equal(existsSync(raceDest), true, 'concurrent dest preserved on ENOENT from COPYFILE_EXCL');
});

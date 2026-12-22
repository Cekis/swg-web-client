import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { stageArtwork } from '../lib/native-artwork-store.js';
import { sanitizeFailureReason } from '../tools/check-release-artwork.mjs';
import { exportArtwork } from '../tools/export-native-artwork.mjs';
import { remoteFor } from '../tools/hd-library.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOOL = name => join(ROOT, 'tools', name);
const LIB = name => join(ROOT, 'lib', name);
const sha256Hex = buf => createHash('sha256').update(buf).digest('hex');

function makeTemp(t, prefix = 'w10-art-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeMesh(fill = 1) {
  const b = Buffer.alloc(36, fill);
  b.write('FORM');
  b.writeUInt32BE(28, 4);
  b.write('MESH', 8);
  return b;
}

function makeSingleFileTre5(memberPath, payload) {
  const headerSize = 36;
  const dataOffset = headerSize;
  const nameBuf = Buffer.from(memberPath + '\0', 'latin1');
  const recordOffset = dataOffset + payload.length;
  const record = Buffer.alloc(24);
  record.writeUInt32LE(0x12345678, 0);
  record.writeUInt32LE(payload.length, 4);
  record.writeUInt32LE(dataOffset, 8);
  record.writeUInt32LE(0, 12);
  record.writeUInt32LE(payload.length, 16);
  record.writeUInt32LE(0, 20);
  const total = recordOffset + record.length + nameBuf.length;
  const buf = Buffer.alloc(total);
  buf.write('EERT5000', 0, 'latin1');
  buf.writeUInt32LE(1, 8);
  buf.writeUInt32LE(recordOffset, 12);
  buf.writeUInt32LE(0, 16);
  buf.writeUInt32LE(record.length, 20);
  buf.writeUInt32LE(0, 24);
  buf.writeUInt32LE(nameBuf.length, 28);
  buf.writeUInt32LE(nameBuf.length, 32);
  payload.copy(buf, dataOffset);
  record.copy(buf, recordOffset);
  nameBuf.copy(buf, recordOffset + record.length);
  return buf;
}

async function loadExportInternals(t) {
  const dir = makeTemp(t, 'w10-exp-mod-');
  const out = join(dir, 'export-mod.mjs');
  let src = readFileSync(TOOL('export-native-artwork.mjs'), 'utf8')
    .replace("'../lib/native-artwork.js'", JSON.stringify(pathToFileURL(LIB('native-artwork.js')).href))
    .replace("'./native-artwork.mjs'", JSON.stringify(pathToFileURL(TOOL('native-artwork.mjs')).href));
  src += '\nexport { isProcessAlive, formatError, MAX_STALE_TOMBSTONES, tryRecoverStaleLock };\n';
  writeFileSync(out, src);
  return import(pathToFileURL(out).href + `?t=${Date.now()}`);
}

async function loadHdInternals(t, hookVar) {
  const dir = makeTemp(t, 'w10-hd-mod-');
  const out = join(dir, 'hd-mod.mjs');
  let src = readFileSync(TOOL('hd-library.mjs'), 'utf8')
    .replace("'../lib/hd-release.js'", JSON.stringify(pathToFileURL(LIB('hd-release.js')).href))
    .replace("'../lib/hd-library.js'", JSON.stringify(pathToFileURL(LIB('hd-library.js')).href))
    .replace("'../lib/native-artwork.js'", JSON.stringify(pathToFileURL(LIB('native-artwork.js')).href))
    .replace(
      "import { copyFile, link, lstat, mkdir, open, realpath, rename, statfs, unlink, writeFile } from 'node:fs/promises';",
      `import { copyFile as _copyFile, link as _link, lstat, mkdir, open as _open, realpath, rename, statfs, unlink as _unlink, writeFile } from 'node:fs/promises';
const link = (...a) => globalThis.${hookVar}?.link ? globalThis.${hookVar}.link(_link, ...a) : _link(...a);
const copyFile = (...a) => globalThis.${hookVar}?.copyFile ? globalThis.${hookVar}.copyFile(_copyFile, ...a) : _copyFile(...a);
const open = (...a) => globalThis.${hookVar}?.open ? globalThis.${hookVar}.open(_open, ...a) : _open(...a);
const unlink = (...a) => globalThis.${hookVar}?.unlink ? globalThis.${hookVar}.unlink(_unlink, ...a) : _unlink(...a);`,
    );
  src += '\nexport { acquire, activate, assertRealParent, secure };\n';
  writeFileSync(out, src);
  return import(pathToFileURL(out).href + `?t=${Date.now()}`);
}

test('W10 export-native-artwork: no tombstone rollback, safe isProcessAlive, tombstone cap, safe formatError', async t => {
  const src = readFileSync(TOOL('export-native-artwork.mjs'), 'utf8');
  assert.doesNotMatch(src, /renameSync\s*\(\s*tombstone\s*,\s*lock\s*\)/);
  assert.match(src, /leaveTombstone/);

  const mod = await loadExportInternals(t);
  assert.equal(mod.MAX_STALE_TOMBSTONES, 4096);

  // isProcessAlive: false for > 0x7fffffff, true for non-ESRCH errors, false for ESRCH.
  const origKill = process.kill;
  t.after(() => { process.kill = origKill; });
  assert.equal(mod.isProcessAlive(0x80000000), false);
  assert.equal(mod.isProcessAlive(0x7fffffff + 1), false);
  assert.equal(mod.isProcessAlive(0), false);
  assert.equal(mod.isProcessAlive(-5), false);
  assert.equal(mod.isProcessAlive(process.pid), true);

  process.kill = () => { const e = Error('no such'); e.code = 'ESRCH'; throw e; };
  assert.equal(mod.isProcessAlive(12345), false);
  process.kill = () => { const e = Error('perm'); e.code = 'EPERM'; throw e; };
  assert.equal(mod.isProcessAlive(12345), true);
  process.kill = () => { const e = Error('weird'); e.code = 'EIO'; throw e; };
  assert.equal(mod.isProcessAlive(12345), true);
  process.kill = origKill;

  // formatError: never throws on null-proto objects or throwing toString().
  const nullProto = Object.create(null);
  assert.equal(mod.formatError(nullProto), 'Artwork export failed.');
  const nullProtoMsg = Object.create(null);
  nullProtoMsg.message = 'bearer?token=secret123';
  assert.doesNotMatch(mod.formatError(nullProtoMsg), /secret123/);
  const throwingToString = Object.create(null);
  throwingToString.toString = () => { throw Error('boom'); };
  assert.equal(mod.formatError(throwingToString), 'Artwork export failed.');
  assert.equal(mod.formatError('plain error'), 'plain error');

  // Verify > 4096 tombstones fail closed.
  const root = makeTemp(t, 'w10-tomb-cap-');
  const app = join(root, 'app');
  const from = join(root, 'from');
  const to = join(root, 'out');
  mkdirSync(app);
  mkdirSync(join(from, 'appearance'), { recursive: true });
  writeFileSync(join(from, 'appearance/model.msh'), makeMesh(7));
  stageArtwork({ app, from });
  mkdirSync(to);
  for (let i = 0; i < 4097; i++) {
    const hex = i.toString(16).padStart(12, '0');
    mkdirSync(join(to, `.export.lock.stale-00000000-0000-4000-8000-${hex}`));
  }
  assert.throws(() => exportArtwork({ app, to }), /Too many stale lock tombstones/);

  // Verify stale lock with pid > 0x7fffffff is recovered cleanly without throwing.
  const to2 = join(root, 'out2');
  mkdirSync(to2);
  const lock = join(to2, '.export.lock');
  mkdirSync(lock, { mode: 0o700 });
  writeFileSync(join(lock, 'owner.json'), JSON.stringify({ pid: 0x80000000, startedAt: Date.now() }));
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...a) => warnings.push(a.join(' '));
  try {
    const exported = exportArtwork({ app, to: to2 });
    assert.equal(exported.files.length, 1);
  } finally {
    console.warn = origWarn;
  }
  assert.equal(existsSync(lock), false);
  assert.ok(warnings.some(w => /recovered stale \.export\.lock/.test(w)));
});

test('W10 generate-native-pins: symlink-safe isMain guard skips main on import and runs via symlink', t => {
  const dir = makeTemp(t, 'w10-pins-main-');
  const toolUrl = pathToFileURL(TOOL('generate-native-pins.mjs')).href;
  const imported = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', `await import(${JSON.stringify(toolUrl)}); console.log('IMPORTED_OK');`],
    { encoding: 'utf8' },
  );
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(imported.stdout.trim(), 'IMPORTED_OK');
  assert.equal(imported.stderr, '');

  const linkPath = join(dir, 'gen-pins-link.mjs');
  symlinkSync(TOOL('generate-native-pins.mjs'), linkPath);
  const viaLink = spawnSync(process.execPath, [linkPath, '--bogus-flag'], { encoding: 'utf8' });
  assert.notEqual(viaLink.status, 0);
  assert.match(viaLink.stderr, /Unknown pin option/);
});

test('W10 check-release-artwork: cleanReasonText bounds input, redacts C:/ and = headers, strips C1 controls', () => {
  // Huge input bounded before regexes and sliced to <= 200 chars.
  const longStart = performance.now();
  const longOut = sanitizeFailureReason(Error('x'.repeat(50000)));
  assert.ok(performance.now() - longStart < 100);
  assert.equal(longOut.length, 200);
  assert.ok(longOut.endsWith('...'));

  // Forward-slash Windows path redaction.
  const winPath = sanitizeFailureReason(Error('Missing C:/Users/alice/secret.txt and D:/keys/prod.pem'));
  assert.doesNotMatch(winPath, /alice|secret\.txt|prod\.pem/);
  assert.match(winPath, /\[PATH\]/);

  // '=' separator accepted alongside ':' for Authorization, Cookie, X-Api-Key.
  const authEq = sanitizeFailureReason(Error('Authorization=Bearer supersecret999'));
  assert.doesNotMatch(authEq, /supersecret999/);
  assert.match(authEq, /Authorization=Bearer \[REDACTED\]/);

  const cookieEq = sanitizeFailureReason(Error('Cookie=sid=topsecret'));
  assert.doesNotMatch(cookieEq, /topsecret/);
  assert.match(cookieEq, /Cookie=\[REDACTED\]/);

  const keyEq = sanitizeFailureReason(Error('X-Api-Key=apikey12345'));
  assert.doesNotMatch(keyEq, /apikey12345/);
  assert.match(keyEq, /X-Api-Key=\[REDACTED\]/);

  // C1 controls (\x80-\x9f) are stripped, and cannot hide a path.
  const c1 = sanitizeFailureReason(Error('bad\x9b[31m\x85text\x9b/etc/passwd'));
  assert.doesNotMatch(c1, /[\x00-\x1f\x7f-\x9f]/);
  assert.doesNotMatch(c1, /\/etc\/passwd/);
  assert.match(c1, /\[PATH\]/);
});

test('W10 hd-library: secure rejects bare #, activate re-runs assertRealParent, acquire guards fallback unlink', async t => {
  // 1. secure() rejects bare trailing '#'.
  assert.throws(() => remoteFor({ mirror: 'https://example.com/hd#' }, 'a.tre'), /fragment/i);
  assert.throws(() => remoteFor({ mirror: 'https://example.com/hd/#' }, 'a.tre'), /fragment/i);
  assert.throws(() => remoteFor({ links: { 'a.tre': 'https://example.com/a.tre#' } }, 'a.tre'), /fragment/i);

  const hookVar = '__w10HdHook';
  const mod = await loadHdInternals(t, hookVar);
  assert.throws(() => mod.secure('https://example.com/path#'), /fragment/i);
  assert.ok(mod.secure('https://example.com/path?x=1%23y'));

  // 2. activate() re-checks assertRealParent(file) before opening temp receipt file.
  const work = makeTemp(t, 'w10-hd-act-');
  const realDir = join(work, 'real');
  const symDir = join(work, 'sym');
  mkdirSync(realDir);
  symlinkSync(realDir, symDir);
  let openCalled = false;
  globalThis[hookVar] = {
    open: async (orig, ...args) => { openCalled = true; return orig(...args); },
  };
  try {
    await assert.rejects(
      () => mod.activate(join(symDir, 'settings.json'), { version: 1 }, {}, undefined, new Set()),
      /Unexpected file at HD settings path/,
    );
  } finally {
    delete globalThis[hookVar];
  }
  assert.equal(openCalled, false);
  assert.deepEqual(readdirSync(realDir), []);

  // 3. acquire() fallback unlink never deletes a full-size file or symlink, and cleans genuine partial files.
  const validTre = makeSingleFileTre5('texture/w10_test.dds', Buffer.alloc(16, 0x33));
  const row = {
    name: 'akilleez_hd_web_starter.tre',
    bytes: validTre.length,
    files: 1,
    sha256: sha256Hex(validTre),
  };

  // Case A: full-size file created concurrently before ENOSPC must NOT be unlinked.
  const dirFull = join(work, 'fallback-full');
  mkdirSync(dirFull);
  writeFileSync(join(dirFull, `.swg-hd-${row.sha256}.part`), validTre);
  const fullDest = join(dirFull, row.name);
  let unlinkedFull = false;
  globalThis[hookVar] = {
    link: async () => { const e = Error('EXDEV'); e.code = 'EXDEV'; throw e; },
    copyFile: async () => {
      writeFileSync(fullDest, validTre);
      const e = Error('ENOSPC');
      e.code = 'ENOSPC';
      throw e;
    },
    unlink: async (orig, p) => { if (p === fullDest) unlinkedFull = true; return orig(p); },
  };
  try {
    await assert.rejects(
      () => mod.acquire(dirFull, row, {
        local: false,
        mirror: 'https://example.invalid/hd/',
        fetcher: async () => { throw Error('should not fetch'); },
        log: () => {},
        retry: async () => {},
      }, new Set()),
      e => e?.code === 'ENOSPC',
    );
  } finally {
    delete globalThis[hookVar];
  }
  assert.equal(unlinkedFull, false);
  assert.equal(existsSync(fullDest), true);

  // Case B: genuine partial file (< row.bytes) IS unlinked on ENOSPC.
  const dirPart = join(work, 'fallback-partial');
  mkdirSync(dirPart);
  writeFileSync(join(dirPart, `.swg-hd-${row.sha256}.part`), validTre);
  const partDest = join(dirPart, row.name);
  let unlinkedPart = false;
  globalThis[hookVar] = {
    link: async () => { const e = Error('EXDEV'); e.code = 'EXDEV'; throw e; },
    copyFile: async () => {
      writeFileSync(partDest, validTre.subarray(0, 10));
      const e = Error('ENOSPC');
      e.code = 'ENOSPC';
      throw e;
    },
    unlink: async (orig, p) => { if (p === partDest) unlinkedPart = true; return orig(p); },
  };
  try {
    await assert.rejects(
      () => mod.acquire(dirPart, row, {
        local: false,
        mirror: 'https://example.invalid/hd/',
        fetcher: async () => { throw Error('should not fetch'); },
        log: () => {},
        retry: async () => {},
      }, new Set()),
      e => e?.code === 'ENOSPC',
    );
  } finally {
    delete globalThis[hookVar];
  }
  assert.equal(unlinkedPart, true);
  assert.equal(existsSync(partDest), false);

  // Case C: symlink at destination is never unlinked.
  const dirSym = join(work, 'fallback-sym');
  mkdirSync(dirSym);
  writeFileSync(join(dirSym, `.swg-hd-${row.sha256}.part`), validTre);
  const symDest = join(dirSym, row.name);
  const victim = join(work, 'victim.dat');
  writeFileSync(victim, 'keep');
  let unlinkedSym = false;
  globalThis[hookVar] = {
    link: async () => { const e = Error('EXDEV'); e.code = 'EXDEV'; throw e; },
    copyFile: async () => {
      symlinkSync(victim, symDest);
      const e = Error('EIO');
      e.code = 'EIO';
      throw e;
    },
    unlink: async (orig, p) => { if (p === symDest) unlinkedSym = true; return orig(p); },
  };
  try {
    await assert.rejects(
      () => mod.acquire(dirSym, row, {
        local: false,
        mirror: 'https://example.invalid/hd/',
        fetcher: async () => { throw Error('should not fetch'); },
        log: () => {},
        retry: async () => {},
      }, new Set()),
      e => e?.code === 'EIO',
    );
  } finally {
    delete globalThis[hookVar];
  }
  assert.equal(unlinkedSym, false);
  assert.equal(lstatSync(symDest).isSymbolicLink(), true);
  assert.equal(readFileSync(victim, 'utf8'), 'keep');
});

test('W10 hd-library: assertRealParent and menu realpath guard accept win32 NTFS case diffs and reject symlinks', async t => {
  const mod = await loadHdInternals(t, '__w10HdWinHook');
  const work = makeTemp(t, 'w10-hd-win-');
  const realDir = join(work, 'realDir');
  const symDir = join(work, 'symDir');
  mkdirSync(realDir);
  symlinkSync(realDir, symDir, 'dir');

  const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
  const origNative = realpathSync.native;
  const upperBase = p => join(dirname(p), basename(p).toUpperCase());
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  Object.defineProperty(realpathSync, 'native', {
    value(p) { return p === realDir || p === symDir ? upperBase(p) : origNative.call(this, p); },
    configurable: true,
  });
  try {
    assert.equal(mod.assertRealParent(join(realDir, 'settings.json'), 'Unexpected file at HD settings path.'), true);
    assert.throws(
      () => mod.assertRealParent(join(symDir, 'settings.json'), 'Unexpected file at HD settings path.'),
      /Unexpected file at HD settings path/,
    );
  } finally {
    Object.defineProperty(realpathSync, 'native', { value: origNative, configurable: true });
    Object.defineProperty(process, 'platform', origPlatform);
  }
  assert.match(readFileSync(TOOL('hd-library.mjs'), 'utf8'), /!sameRealPath\(selected\.root, await realpath\(selected\.root\)\)/);
});

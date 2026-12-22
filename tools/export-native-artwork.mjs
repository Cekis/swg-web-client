#!/usr/bin/env node
// node tools/export-native-artwork.mjs --app DIR --to TARGET
// TARGET is a separate local directory for static hosting. No network access.
// Retain previous blobs so pages that already fetched an index can finish.
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync,
  opendirSync, openSync, readSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { checkArtwork, parseArtwork, parseUniqueJson } from '../lib/native-artwork.js';
import { statusArtwork } from './native-artwork.mjs';

const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const stat = path => lstatSync(path, { bigint: true, throwIfNoEntry: false });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => a && b && ['dev', 'ino', 'mode', 'size', 'mtimeNs', 'ctimeNs', 'nlink']
  .every(key => a[key] === b[key]);
const sameNode = (a, b) => a && b && a.dev === b.dev && a.ino === b.ino;

function safeText(value) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  try { return String(value); } catch { return '[unserializable]'; }
}

function redactSecrets(text) {
  const redactUrl = url => {
    const schemeEnd = url.indexOf('://') + 3;
    let rest = url.slice(schemeEnd);
    const slash = rest.search(/[/\\?#]/);
    const authority = slash >= 0 ? rest.slice(0, slash) : rest;
    const at = authority.lastIndexOf('@');
    if (at >= 0) rest = '[REDACTED]@' + rest.slice(at + 1);
    const qf = rest.search(/[?#]/);
    if (qf >= 0) rest = rest.slice(0, qf) + '[REDACTED]';
    return url.slice(0, schemeEnd) + rest;
  };
  return safeText(text)
    .replace(/(?:\x1b\]|\x9d)[^\x07\x1b\x9c\x9d]*(?:\x07|\x1b\\|\x9c)/g, '')
    .replace(/(?:\x1b[PX^_]|[\x90\x98\x9e\x9f])[^\x1b\x90\x98\x9c\x9e\x9f]*(?:\x1b\\|\x9c)/g, '')
    .replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-Z\\-_]/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '')
    .replace(/(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/[^\s'"`<>]*)/gi, redactUrl)
    .replace(/(?<=--)([a-z][a-z0-9+.]*(?:-[a-z0-9+.]+)*:\/\/[^\s'"`<>]*)/gi, redactUrl)
    .replace(/(?<![^\s@:/'"`<>])[^\s@:/'"`<>]+:[^\s@:/'"`<>]+@/g, '[REDACTED]@')
    .replace(/((?:Authorization|Proxy-Authorization)\s*:\s*)(?:(?:Basic|Bearer|Digest|Token|ApiKey)\s+)?[^\r\n]+/gi, (m, prefix) => {
      const scheme = /^(?:Basic|Bearer|Digest|Token|ApiKey)\s+/i.exec(m.slice(prefix.length));
      return scheme ? `${prefix}${scheme[0]}[REDACTED]` : `${prefix}[REDACTED]`;
    })
    .replace(/((?:Authorization|Proxy-Authorization)"\s*:\s*")(?:\\.|[^\r\n"\\])*/gi, (m, prefix) => {
      const scheme = /^(?:Basic|Bearer|Digest|Token|ApiKey)\s+/i.exec(m.slice(prefix.length));
      return scheme ? `${prefix}${scheme[0]}[REDACTED]` : `${prefix}[REDACTED]`;
    })
    .replace(/((?:Authorization|Proxy-Authorization)'\s*:\s*')(?:\\.|[^\r\n'\\])*/gi, (m, prefix) => {
      const scheme = /^(?:Basic|Bearer|Digest|Token|ApiKey)\s+/i.exec(m.slice(prefix.length));
      return scheme ? `${prefix}${scheme[0]}[REDACTED]` : `${prefix}[REDACTED]`;
    })
    .replace(/((?:Set-)?Cookie\s*:\s*)[^\r\n]+/gi, '$1[REDACTED]')
    .replace(/((?:X-Api-Key|Api-Key)\s*:\s*)[^\r\n]+/gi, '$1[REDACTED]')
    .replace(/([?&](?:token|access_token|auth|key|api_key|apikey|secret|client_secret|password|passwd|pwd|sig|signature|jwt|session|security_token)=)[^&\s'"`<>#]+/gi, '$1[REDACTED]')
    .replace(/(^|[\s'"`(\[\x7b<,;]|--)((?:token|access_token|api_key|apikey|client_secret|password|passwd|pwd|secret|sig|signature|jwt|session|security_token|x-amz-signature|x-amz-credential|x-amz-security-token)=)[^\s&'"`<>#,;\])\x7d]+/gi, '$1$2[REDACTED]')
    .replace(/(file:\/\/)[^\s'"`<>)]+/gi, '$1[REDACTED]')
    .replace(/(,\s*[a-z]{2,16}\s+|->\s+)'(?:\/|[A-Za-z]:[\\/]|\\\\)(?:[^'\r\n]|'(?![\r\n]|$| -> '|[,;.)\]]))*(?:'|(?=\r|\n|$))/gi, "$1'[PATH]'")
    .replace(/(^|[\s'"`(\[\x7b<=,:;])(?:\/(?!\/)[^\s/'"`<>#,;\])\x7d]+(?:\/[^\s/'"`<>#,;\])\x7d]*)+|[A-Za-z]:[\\/][^\s'"`<>#,;\])\x7d]*|\\\\[^\s\\'"`<>#,;\])\x7d]+\\[^\s'"`<>#,;\])\x7d]*)/g, '$1[PATH]')
    .replace(/[\r\n]+/g, '');
}

function check(ok, message) {
  if (!ok) throw Error(message);
}

// Inspect the original path components before normalizing parent traversals.
function directory(path, allowMissing = false) {
  check(typeof path === 'string' && path && !path.includes('\0'), 'Missing directory');
  const base = parse(path).root;
  check(!/^[\\/]{2}/.test(path) && (!base || isAbsolute(path)), 'Use a local directory');
  const parts = path.slice(base.length).split(process.platform === 'win32' ? /[\\/]/ : '/').filter(Boolean);
  let dir = base ? resolve(base) : process.cwd();
  for (const [index, part] of parts.entries()) {
    const next = resolve(dir, part), info = stat(next);
    if (!info && allowMissing && index === parts.length - 1) return join(realpathSync.native(dir), part);
    check(info?.isDirectory() && !info.isSymbolicLink(), 'Expected a real directory without links');
    dir = next;
  }
  return realpathSync.native(dir);
}

const STALE_LOCK_AGE_MS = 10 * 60 * 1000;

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // Only explicit ESRCH proves the process is gone; EPERM and unexpected errors fail safe.
    return e?.code !== 'ESRCH';
  }
}

function readLockOwner(ownerPath, expectedInfo) {
  const { data, info } = readWithStat(ownerPath, 4096);
  check(same(expectedInfo, info), 'Lock owner changed during read');
  return parseUniqueJson(UTF8_FATAL.decode(data));
}

function writeLockOwner(lock) {
  const ownerPath = join(lock, 'owner.json');
  const token = randomUUID();
  const fd = openSync(ownerPath, 'wx', 0o600);
  let hasError = false;
  try {
    writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: Date.now(), token }));
    fsyncSync(fd);
    return { token, ownerInfo: fstatSync(fd, { bigint: true }) };
  } catch (err) {
    hasError = true;
    throw err;
  } finally {
    try { closeSync(fd); } catch (closeErr) { if (!hasError) throw closeErr; }
  }
}

const isStaleTombstone = (name, lockName) =>
  name.startsWith(lockName + '.stale-') &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(name.slice(lockName.length + 7));

function removeStaleTombstone(tombstone, expected = null) {
  const info = stat(tombstone);
  if (!info) return;
  check(info.isDirectory() && !info.isSymbolicLink(), 'Unexpected stale lock entry');
  if (expected?.info) check(sameNode(expected.info, info), 'Unexpected stale lock entry');
  const entries = [];
  const stream = opendirSync(tombstone);
  let hasError = false;
  try {
    for (let e; (e = stream.readSync());) {
      entries.push(e.name);
      check(entries.length === 1 && e.name === 'owner.json', 'Unexpected stale lock entry');
    }
  } catch (err) {
    hasError = true;
    throw err;
  } finally {
    try { stream.closeSync(); } catch (closeErr) { if (!hasError) throw closeErr; }
  }
  if (expected && entries.length !== expected.entries.length) {
    throw Error('Unexpected stale lock entry');
  }
  if (entries.length === 1) {
    const ownerPath = join(tombstone, 'owner.json');
    const ownerInfo = stat(ownerPath);
    if (ownerInfo) {
      check(ownerInfo.isFile() && ownerInfo.nlink === 1n, 'Unexpected stale lock entry');
      if (expected?.ownerInfo) check(same(expected.ownerInfo, ownerInfo), 'Unexpected stale lock entry');
      if (expected?.ownerToken !== null && expected?.ownerToken !== undefined) {
        const owner = readLockOwner(ownerPath, ownerInfo);
        check(owner?.token === expected.ownerToken, 'Unexpected stale lock entry');
      }
      try { unlinkSync(ownerPath); }
      catch (e) { if (e?.code !== 'ENOENT') throw e; }
    } else if (expected?.ownerInfo) {
      return;
    }
  }
  if (expected?.info && !sameNode(expected.info, stat(tombstone))) return;
  try { rmdirSync(tombstone); }
  catch (e) { if (e?.code !== 'ENOENT') throw e; }
}

// A rename goes by name, so a slow process could move away the lock that a faster
// one has just taken. Only the holder of this claim may move this one stale lock.
function claimStaleLock(parent, lockName, info, staleAgeMs) {
  const id = digest([info.dev, info.ino, info.mtimeNs, info.ctimeNs].join(':'));
  const uuid = [id.slice(0, 8), id.slice(8, 12), id.slice(12, 16), id.slice(16, 20), id.slice(20, 32)].join('-');
  const claim = join(parent, lockName + '.stale-' + uuid);
  try {
    mkdirSync(claim, { mode: 0o700 });
    return claim;
  } catch (e) {
    if (e?.code !== 'EEXIST') return null;
  }
  // A crash can leave a claim behind. Clear an old one for the next attempt.
  const left = stat(claim);
  if (left && Date.now() - Number(left.mtimeNs / 1_000_000n) >= staleAgeMs) {
    try { rmdirSync(claim); } catch {}
  }
  return null;
}

function tryRecoverStaleLock(parent, lock, lockName, staleAgeMs = STALE_LOCK_AGE_MS) {
  const info = stat(lock);
  if (!info || !info.isDirectory() || info.isSymbolicLink()) return false;
  const entries = [];
  const stream = opendirSync(lock);
  let hasError = false;
  try {
    for (let e; (e = stream.readSync());) {
      entries.push(e.name);
      if (entries.length > 1) return false;
    }
  } catch (err) {
    hasError = true;
    throw err;
  } finally {
    try { stream.closeSync(); } catch (closeErr) { if (!hasError) throw closeErr; }
  }
  if (entries.length === 1 && entries[0] !== 'owner.json') return false;
  let stale = false;
  let reason = '';
  let ownerInfo = null;
  let ownerToken = null;
  const ageMs = Date.now() - Number(info.mtimeNs / 1_000_000n);
  if (entries.length === 1) {
    const ownerPath = join(lock, 'owner.json');
    ownerInfo = stat(ownerPath);
    if (!ownerInfo?.isFile() || ownerInfo.nlink !== 1n || ownerInfo.size > 4096n) return false;
    if (ownerInfo.size === 0n) {
      if (ageMs >= staleAgeMs) { stale = true; reason = 'expired empty owner record'; }
    } else {
      try {
        const owner = readLockOwner(ownerPath, ownerInfo);
        if (owner && typeof owner === 'object' && !Array.isArray(owner) &&
            Number.isInteger(owner.pid) && owner.pid > 0 &&
            typeof owner.startedAt === 'number' && Number.isFinite(owner.startedAt) &&
            !isProcessAlive(owner.pid)) {
          stale = true;
          reason = `dead pid ${owner.pid}`;
          if (typeof owner.token === 'string') ownerToken = owner.token;
        }
      } catch {
        return false;
      }
    }
  } else if (ageMs >= staleAgeMs) {
    stale = true;
    reason = `expired empty lock (${Math.round(ageMs / 1000)}s)`;
  }
  if (!stale) return false;
  const claim = claimStaleLock(parent, lockName, info, staleAgeMs);
  if (!claim) return false;
  const tombstone = join(parent, lockName + '.stale-' + randomUUID());
  try {
    if (!same(info, stat(lock))) return false;
    if (entries.length === 1 && !same(ownerInfo, stat(join(lock, 'owner.json')))) return false;
    try { renameSync(lock, tombstone); }
    catch (e) { if (e?.code === 'ENOENT') return true; return false; }
  } finally {
    try { rmdirSync(claim); } catch {}
  }
  const leaveTombstone = detail => {
    console.warn(`[export-artwork] leaving ${lockName} tombstone (${detail})`);
    return false;
  };
  const tombInfo = stat(tombstone);
  if (!tombInfo?.isDirectory() || tombInfo.isSymbolicLink() || !sameNode(info, tombInfo)) {
    return leaveTombstone('changed tombstone');
  }
  if (entries.length === 1) {
    const ownerPath = join(tombstone, 'owner.json');
    const tombOwnerInfo = stat(ownerPath);
    if (!tombOwnerInfo?.isFile() || tombOwnerInfo.nlink !== 1n || !same(ownerInfo, tombOwnerInfo)) {
      return leaveTombstone('changed owner');
    }
    if (ownerToken !== null) {
      let tombOwner;
      try { tombOwner = readLockOwner(ownerPath, tombOwnerInfo); }
      catch { return leaveTombstone('unreadable owner'); }
      if (tombOwner?.token !== ownerToken) {
        return leaveTombstone('owner mismatch');
      }
    }
  }
  try {
    removeStaleTombstone(tombstone, { info, entries, ownerInfo, ownerToken });
  } catch (e) {
    throw Error(`Failed to remove stale ${lockName} tombstone (${e?.code || 'error'})`);
  }
  console.warn(`[export-artwork] recovered stale ${lockName} (${reason})`);
  return true;
}

function acquireLock(parent, lockName, message) {
  const lock = join(parent, lockName);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      mkdirSync(lock, { mode: 0o700 });
      const createdInfo = stat(lock);
      try {
        const { token, ownerInfo } = writeLockOwner(lock);
        return { lock, lockInfo: stat(lock) ?? createdInfo, token, ownerInfo };
      } catch (e) {
        const cur = stat(lock);
        if (cur?.isDirectory() && !cur.isSymbolicLink() && sameNode(createdInfo, cur)) {
          try { unlinkSync(join(lock, 'owner.json')); } catch {}
          try { rmdirSync(lock); } catch {}
        }
        throw e;
      }
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      if (attempt === 0 && tryRecoverStaleLock(parent, lock, lockName)) continue;
      throw Error(message);
    }
  }
  throw Error(message);
}

function releaseLock(handle) {
  if (!handle || typeof handle !== 'object') return;
  const { lock, lockInfo, token, ownerInfo } = handle;
  const info = stat(lock);
  if (!info?.isDirectory() || info.isSymbolicLink() || !sameNode(lockInfo, info)) return;
  const ownerPath = join(lock, 'owner.json');
  const curOwner = stat(ownerPath);
  if (!curOwner?.isFile() || curOwner.nlink !== 1n || !same(ownerInfo, curOwner)) return;
  if (typeof token === 'string') {
    let parsed;
    try { parsed = readLockOwner(ownerPath, curOwner); }
    catch { return; }
    if (parsed?.token !== token) return;
  }
  try { unlinkSync(ownerPath); }
  catch (e) { if (e?.code !== 'ENOENT') throw e; }
  const after = stat(lock);
  if (after?.isDirectory() && !after.isSymbolicLink() && sameNode(lockInfo, after)) {
    try { rmdirSync(lock); }
    catch (e) { if (e?.code !== 'ENOENT') throw e; }
  }
}

function readWithStat(path, limit) {
  const before = stat(path);
  check(before?.isFile() && before.nlink === 1n && before.size > 0 && before.size <= limit,
    'Invalid artwork file');
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  let hasError = false;
  try {
    const stable = () => check(same(before, fstatSync(fd, { bigint: true })) && same(before, stat(path)),
      'Artwork changed during read');
    stable();
    const data = Buffer.alloc(Number(before.size));
    for (let offset = 0; offset < data.length;) {
      const n = readSync(fd, data, offset, data.length - offset, offset);
      check(n, 'Incomplete artwork file');
      offset += n;
    }
    stable();
    return { data, info: before };
  } catch (err) {
    hasError = true;
    throw err;
  } finally {
    try { closeSync(fd); } catch (closeErr) { if (!hasError) throw closeErr; }
  }
}

function read(path, limit) {
  return readWithStat(path, limit).data;
}

function manifest(path) {
  const data = read(path, 524288);
  return parseArtwork(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data));
}

function blobWithStat(dir, hash) {
  const result = readWithStat(join(dir, hash), 4194304);
  check(result.data.length >= 36 && digest(result.data) === hash, 'Invalid artwork digest');
  return result;
}

function blob(dir, hash) {
  return blobWithStat(dir, hash).data;
}

function eachName(path, visit) {
  const entries = opendirSync(path);
  let hasError = false;
  try {
    for (let e; (e = entries.readSync());) visit(e.name);
  } catch (err) {
    hasError = true;
    throw err;
  } finally {
    try { entries.closeSync(); } catch (closeErr) { if (!hasError) throw closeErr; }
  }
}

const MAX_STALE_TOMBSTONES = 4096;

function verifyTarget(target, store, lockName) {
  const staleTombstones = [];
  eachName(target, name => {
    if (isStaleTombstone(name, lockName)) {
      check(staleTombstones.length < MAX_STALE_TOMBSTONES, 'Too many stale lock tombstones');
      staleTombstones.push(name);
    } else check([lockName, 'active.json', 'blobs'].includes(name), 'Use a dedicated artwork directory');
  });
  for (const name of staleTombstones) {
    try { removeStaleTombstone(join(target, name)); }
    catch {
      // Another process may have finished its own cleanup meanwhile.
      if (!stat(join(target, name))) continue;
      throw Error('Use a dedicated artwork directory');
    }
    console.warn(`[export-artwork] removed leftover stale ${lockName} tombstone`);
  }
  const active = join(target, 'active.json');
  const rows = stat(active) ? manifest(active).files : [];
  const needed = new Map();
  for (const row of rows) {
    if (!needed.has(row.sha256)) needed.set(row.sha256, []);
    needed.get(row.sha256).push(row);
  }
  const verified = new Map();
  if (stat(store)) {
    directory(store);
    eachName(store, hash => {
      check(/^[a-f0-9]{64}$/.test(hash), 'Unexpected file in blobs');
      const { data, info } = blobWithStat(store, hash);
      for (const row of needed.get(hash) ?? []) {
        check(data.length === row.bytes, 'Incorrect artwork size');
        checkArtwork(row.name, data);
      }
      verified.set(hash, info);
      needed.delete(hash);
    });
  }
  check(!needed.size, 'Current export is incomplete');
  return verified;
}

function write(path, data, replace) {
  // The temporary file belongs to the destination filesystem. The source
  // never shares an inode with a published file, even on the same volume.
  const temp = path + '.pending-' + randomUUID();
  const fd = openSync(temp, 'wx', 0o644);
  let primaryError = null;
  let closed = false;
  try {
    writeFileSync(fd, data);
    fsyncSync(fd);
    closeSync(fd);
    closed = true;
    if (replace) renameSync(temp, path);
    else linkSync(temp, path);
  } catch (err) {
    primaryError = err ?? true;
    throw err;
  } finally {
    if (!closed) {
      try { closeSync(fd); }
      catch (closeErr) { if (!primaryError) throw closeErr; }
    }
    try { unlinkSync(temp); }
    catch (e) { if (e?.code !== 'ENOENT' && !primaryError) throw e; }
  }
}

export function exportArtwork(options) {
  check(options && typeof options === 'object' && !Array.isArray(options), 'Missing directory');
  const { app, to } = options;
  const source = directory(app), target = directory(to, true);
  for (const path of [relative(source, target), relative(target, source)]) {
    check(isAbsolute(path) || path === '..' || path.startsWith('..' + sep), 'App and target must be separate');
  }
  const index = statusArtwork({ app: source });
  const input = join(source, '.swg-artwork'), current = join(input, 'active.json');
  directory(input);
  // A missing source is not an instruction to clear the published feed.
  check(isDeepStrictEqual(index, manifest(current)), 'Source selection changed');
  if (!stat(target)) {
    try { mkdirSync(target, { mode: 0o755 }); }
    catch (e) { if (e?.code !== 'EEXIST') throw e; }
  }
  directory(target);
  const lockName = '.export.lock';
  const lock = acquireLock(target, lockName, 'Artwork export locked');
  let hasError = false;
  try {
    const active = join(target, 'active.json'), store = join(target, 'blobs');
    const previous = stat(active);
    const verified = verifyTarget(target, store, lockName);
    if (!stat(store)) mkdirSync(store, { mode: 0o755 });
    directory(store);
    const inputBlobs = join(input, 'blobs');
    if (index.files.length) directory(inputBlobs);
    const seen = new Set();
    for (const { name, bytes, sha256 } of index.files) {
      if (seen.has(sha256)) continue;
      const data = blob(inputBlobs, sha256);
      check(data.length === bytes, 'Incorrect artwork size');
      checkArtwork(name, data);
      const path = join(store, sha256);
      const currentTarget = stat(path);
      if (currentTarget) {
        const checked = verified.get(sha256);
        if (!checked || !same(checked, currentTarget) || Number(checked.size) !== data.length) {
          check(blob(store, sha256).equals(data), 'Existing artwork blob differs');
        }
      } else {
        write(path, data, false);
      }
      seen.add(sha256);
    }
    directory(input);
    check(isDeepStrictEqual(index, manifest(current)), 'Source selection changed');
    check(previous ? same(previous, stat(active)) : !stat(active), 'Target selection changed');
    write(active, JSON.stringify(index), true);
    return index;
  } catch (err) {
    hasError = true;
    throw err;
  } finally {
    try { releaseLock(lock); }
    catch (releaseErr) {
      if (hasError) console.warn(`[export-artwork] lock cleanup failed (${releaseErr?.code || 'error'})`);
      else throw releaseErr;
    }
  }
}

function main(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i], value = args[i + 1];
    check((key === '--app' || key === '--to') && !Object.hasOwn(options, key.slice(2)) &&
      value && !value.startsWith('--'), 'Use --app DIR --to TARGET');
    options[key.slice(2)] = value;
  }
  console.log(JSON.stringify(exportArtwork(options)));
}

const isMain = import.meta.main ?? (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
function formatError(error, fallback = 'Artwork export failed.') {
  if (typeof error === 'string') return redactSecrets(error) || fallback;
  if (typeof error?.message === 'string' && error.message) return redactSecrets(error.message) || fallback;
  if (typeof error?.name === 'string' && error.name) return redactSecrets(error.name) || fallback;
  try {
    return redactSecrets(String(error)) || fallback;
  } catch {
    return fallback;
  }
}

if (isMain) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    console.error(error instanceof SyntaxError ? 'Invalid JSON input.' : formatError(error));
    process.exitCode = 1;
  }
}

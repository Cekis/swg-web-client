// Shared by the local publisher and the opt-in update client.
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync,
  opendirSync, openSync, readSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checkArtwork, parseArtwork, parseUniqueJson, validateArtwork } from './native-artwork.js';

const maxFiles = 1024, maxBytes = 32 * 1024 * 1024, maxFile = 4 * 1024 * 1024, maxManifest = 524288;
const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const item = /^(?:texture\/[a-z0-9_-]+\.dds|appearance\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.msh)$/;
const folder = /^(?:texture|appearance(?:\/[a-z0-9_-]+)*)$/;
const hash = data => createHash('sha256').update(data).digest('hex');
const stat = path => lstatSync(path, { bigint: true, throwIfNoEntry: false });
const same = (a, b) => Boolean(a && b && a.dev === b.dev && a.ino === b.ino &&
  a.mode === b.mode && a.nlink === b.nlink && a.size === b.size &&
  a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs);
const sameNode = (a, b) => a && b && a.dev === b.dev && a.ino === b.ino;

function check(ok, message) {
  if (!ok) throw Error(message);
}

function directory(path, create = false) {
  if (create) {
    try { mkdirSync(path, { mode: 0o700 }); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  const info = stat(path);
  check(info?.isDirectory() && !info.isSymbolicLink(), 'Expected a real directory without links');
  return info;
}

// Inspect components before path normalization can hide a link followed by "..".
function root(path) {
  check(typeof path === 'string' && path && !path.includes('\0'), 'Missing directory');
  const drive = parse(path).root;
  check(!/^[\\/]{2}/.test(path) && (!drive || isAbsolute(path)), 'Use a local directory');
  let dir = drive ? resolve(drive) : process.cwd();
  let info = directory(dir);
  for (const part of path.slice(drive.length).split(process.platform === 'win32' ? /[\\/]/ : '/')) {
    if (!part || part === '.') continue;
    dir = resolve(dir, part);
    info = directory(dir);
  }
  const real = realpathSync.native(dir);
  check(same(info, stat(real)), 'Expected a real directory without links');
  return real;
}

function regular(info) {
  check(info?.isFile() && info.nlink === 1n, 'Expected a regular file without links');
}

function read(path, info, limit) {
  regular(info);
  check(info.size > 0n && info.size <= BigInt(limit), 'Invalid file size');
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  let failed = false;
  try {
    const stable = () => check(same(info, fstatSync(fd, { bigint: true })) && same(info, stat(path)),
      'File changed during read');
    stable();
    const data = Buffer.allocUnsafe(Number(info.size));
    for (let pos = 0; pos < data.length;) {
      const n = readSync(fd, data, pos, data.length - pos, pos);
      check(n > 0, 'Incomplete read');
      pos += n;
    }
    stable();
    return data;
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    try { closeSync(fd); }
    catch (closeErr) { if (!failed) throw closeErr; }
  }
}

function collect(from) {
  const files = [], blobs = new Map();
  let total = 0;
  function visit(dir, prefix) {
    const before = directory(dir);
    const stream = opendirSync(dir);
    let failed = false;
    try {
      for (let e; (e = stream.readSync());) {
        const path = join(dir, e.name), name = prefix + e.name;
        const info = stat(path);
        if (info?.isDirectory()) {
          check(name.length < 260 && folder.test(name), 'Invalid artwork directory');
          visit(path, name + '/');
          continue;
        }
        regular(info);
        const bytes = Number(info.size);
        check(name.length < 260 && item.test(name), 'Invalid artwork name');
        check(files.length < maxFiles && total + bytes <= maxBytes, 'Artwork budget exceeded');
        const data = read(path, info, maxFile);
        checkArtwork(name, data);
        const sha256 = hash(data);
        blobs.set(sha256, data);
        files.push({ name, bytes, sha256 });
        total += bytes;
      }
    } catch (e) {
      failed = true;
      throw e;
    } finally {
      try { stream.closeSync(); }
      catch (closeErr) { if (!failed) throw closeErr; }
    }
    check(same(before, directory(dir)), 'Directory changed during staging');
  }
  visit(from, '');
  check(files.length, 'Empty input. Use clear to remove an active selection');
  files.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return { files, blobs };
}

function withTemp(dir, data, commit) {
  const path = join(dir, '.pending-' + randomUUID());
  const fd = openSync(path, 'wx', 0o600);
  let primaryError;
  try {
    let writeFailed = false;
    try { writeFileSync(fd, data); fsyncSync(fd); }
    catch (e) { writeFailed = true; throw e; }
    finally {
      try { closeSync(fd); }
      catch (closeErr) { if (!writeFailed) throw closeErr; }
    }
    commit(path);
  } catch (e) {
    primaryError = e;
    throw e;
  } finally {
    try { unlinkSync(path); }
    catch (e) { if (e?.code !== 'ENOENT' && !primaryError) throw e; }
  }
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

function writeLockOwner(lock) {
  const ownerPath = join(lock, 'owner.json');
  const token = randomUUID();
  const fd = openSync(ownerPath, 'wx', 0o600);
  let failed = false;
  try {
    writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: Date.now(), token }));
    fsyncSync(fd);
    return { token, ownerInfo: fstatSync(fd, { bigint: true }) };
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    try { closeSync(fd); }
    catch (closeErr) { if (!failed) throw closeErr; }
  }
}

// A rename goes by name, so a slow process could move away the lock that a faster
// one has just taken. Only the holder of this claim may move this one stale lock.
function claimStaleLock(parent, lockName, info, staleAgeMs) {
  const id = hash([info.dev, info.ino, info.mtimeNs, info.ctimeNs].join(':'));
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
  if (!info) return true;
  if (!info.isDirectory() || info.isSymbolicLink()) return false;
  const entries = [];
  let stream;
  try {
    stream = opendirSync(lock);
  } catch (e) {
    if (e?.code === 'ENOENT') return true;
    return false;
  }
  try {
    for (let e; (e = stream.readSync());) {
      entries.push(e.name);
      if (entries.length > 1) return false;
    }
  } catch (e) {
    if (e?.code === 'ENOENT') return true;
    return false;
  } finally {
    try { stream.closeSync(); } catch {}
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
        const owner = parseUniqueJson(
          UTF8_FATAL.decode(read(ownerPath, ownerInfo, 4096)),
        );
        const validOwner = owner && typeof owner === 'object' && !Array.isArray(owner) &&
          Number.isInteger(owner.pid) && owner.pid > 0 &&
          typeof owner.startedAt === 'number' && Number.isFinite(owner.startedAt);
        if (validOwner && !isProcessAlive(owner.pid)) {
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
    console.warn(`[artwork-store] leaving ${lockName} tombstone (${detail})`);
    return false;
  };
  try {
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
        try {
          tombOwner = parseUniqueJson(
            UTF8_FATAL.decode(read(ownerPath, tombOwnerInfo, 4096)),
          );
        }
        catch { return leaveTombstone('unreadable owner'); }
        if (tombOwner?.token !== ownerToken) {
          return leaveTombstone('owner mismatch');
        }
      }
      unlinkSync(ownerPath);
    }
    if (sameNode(info, stat(tombstone))) rmdirSync(tombstone);
  } catch (e) {
    console.warn(`[artwork-store] stale ${lockName} cleanup incomplete (${e?.code || 'error'})`);
  }
  console.warn(`[artwork-store] recovered stale ${lockName} (${reason})`);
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
        let cur;
        try { cur = stat(lock); } catch {}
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

function releaseLock(handle, suppressErrors = false) {
  if (!handle || typeof handle !== 'object') return;
  const { lock, lockInfo, token, ownerInfo } = handle;
  let info;
  try { info = stat(lock); }
  catch (e) {
    if (!suppressErrors) throw e;
    console.warn(`[artwork-store] lock directory cleanup incomplete (${e?.code || 'error'})`);
    return;
  }
  if (!info?.isDirectory() || info.isSymbolicLink() || !sameNode(lockInfo, info)) return;
  const ownerPath = join(lock, 'owner.json');
  let curOwner;
  try { curOwner = stat(ownerPath); }
  catch (e) {
    if (!suppressErrors) throw e;
    console.warn(`[artwork-store] lock owner cleanup incomplete (${e?.code || 'error'})`);
    return;
  }
  if (!curOwner?.isFile() || curOwner.nlink !== 1n || !same(ownerInfo, curOwner)) return;
  if (typeof token === 'string') {
    let parsed;
    try {
      parsed = parseUniqueJson(
        UTF8_FATAL.decode(read(ownerPath, curOwner, 4096)),
      );
    }
    catch { return; }
    if (parsed?.token !== token) return;
  }
  try { unlinkSync(ownerPath); }
  catch (e) {
    if (e?.code !== 'ENOENT') {
      console.warn(`[artwork-store] lock owner cleanup incomplete (${e?.code || 'error'})`);
      return;
    }
  }
  let after;
  try { after = stat(lock); }
  catch (e) {
    if (!suppressErrors) throw e;
    console.warn(`[artwork-store] lock directory cleanup incomplete (${e?.code || 'error'})`);
    return;
  }
  if (after?.isDirectory() && !after.isSymbolicLink() && sameNode(lockInfo, after)) {
    try { rmdirSync(lock); }
    catch (e) {
      if (e?.code === 'ENOENT') return;
      if (e?.code === 'ENOTEMPTY' || e?.code === 'EBUSY' || suppressErrors) {
        console.warn(`[artwork-store] lock directory cleanup incomplete (${e?.code || 'error'})`);
        return;
      }
      throw e;
    }
  }
}

function publish(app, from, expected, prepared) {
  const dir = join(root(app), '.swg-artwork');
  if (from) {
    for (const path of [relative(dir, from), relative(from, dir)])
      check(isAbsolute(path) || path === '..' || path.startsWith('..' + sep), 'Overlapping input and output');
  }
  directory(dir, true);
  const lock = acquireLock(dir, 'publish.lock', 'Artwork publication locked');
  let failed = false;
  try {
    const active = join(dir, 'active.json'), previous = stat(active);
    if (previous) regular(previous);
    if (prepared) check(prepared.previous ? same(prepared.previous, previous) : !previous,
      'A newer update was selected');
    const { files, blobs } = from ? collect(from) : prepared ?? { files: [], blobs: new Map() };
    if (expected !== undefined) check(isDeepStrictEqual(files, expected), 'Artwork differs from expected files');
    const manifest = validateArtwork({ version: 1, files });
    const content = JSON.stringify(manifest);
    const store = join(dir, 'blobs');
    directory(store, true);
    const verifiedInfo = prepared?.existingInfo;
    for (const [digest, bytes] of blobs) {
      const target = join(store, digest), existing = stat(target);
      // Atomic no-replace publication. Never repair, truncate or reuse a damaged blob.
      if (existing) {
        const prevInfo = verifiedInfo?.get(digest);
        if (!prevInfo || !same(prevInfo, existing)) {
          check(read(target, existing, maxFile).equals(bytes), 'Existing artwork blob is corrupt');
        }
      } else withTemp(store, bytes, temp => linkSync(temp, target));
    }
    withTemp(dir, content, temp => {
      const current = stat(active);
      check(previous ? same(previous, current) : !current, 'Active selection changed');
      renameSync(temp, active);
    });
    return manifest;
  } catch (e) {
    failed = true;
    throw e;
  } finally { releaseLock(lock, failed); }
}

export function stageArtwork({ app, from, expected }) {
  return publish(app, root(from), expected);
}
export function clearArtwork({ app }) {
  return publish(app);
}

export function statusArtwork({ app }) {
  const dir = join(root(app), '.swg-artwork'), empty = { version: 1, files: [] };
  if (!stat(dir)) return empty;
  directory(dir);
  const active = join(dir, 'active.json'), info = stat(active);
  if (!info) return empty;
  const manifest = parseArtwork(UTF8_FATAL.decode(read(active, info, maxManifest)));
  const store = join(dir, 'blobs');
  if (manifest.files.length) directory(store);
  const verified = new Map();
  for (const { name, bytes, sha256 } of manifest.files) {
    let data = verified.get(sha256);
    if (!data) {
      const path = join(store, sha256);
      data = read(path, stat(path), bytes);
      check(hash(data) === sha256, 'Invalid artwork blob');
      verified.set(sha256, data);
    }
    check(data.length === bytes, 'Invalid artwork blob');
    checkArtwork(name, data);
  }
  return manifest;
}

// A remote channel must never overwrite locally staged files or another
// publisher's last known selection. Only a digest of the URL goes on disk.
export function feedDirectory(app, url) {
  const parent = join(root(app), '.swg-feeds');
  directory(parent, true);
  const folder = join(parent, hash(url));
  directory(folder, true);
  return folder;
}

// A newer launch can confirm an unchanged selection, even an empty one.
// That leaves active.json untouched, so its stamp alone cannot invalidate
// a download still in flight in this gateway.
const updates = new Map();

export async function cacheArtwork(app, loadSelection, download) {
  const key = root(app);
  const ticket = Symbol();
  updates.set(key, ticket);
  try {
    return await updateArtwork(key, loadSelection, download, ticket);
  } finally {
    if (updates.get(key) === ticket) updates.delete(key);
  }
}

async function updateArtwork(app, loadSelection, download, ticket) {
  const dir = join(app, '.swg-artwork'), store = join(dir, 'blobs');
  const active = join(dir, 'active.json');
  directory(dir, true);
  directory(store, true);
  const previous = stat(active);
  const saved = previous && read(active, previous, maxManifest);
  // Include time spent waiting for the index. A launch from an older tab
  // must never resurrect a superseded selection after a slow response.
  const loaded = await loadSelection();
  const { files } = validateArtwork(loaded);
  const blobs = new Map(), existingInfo = new Map(), pending = new Map();
  check(updates.get(app) === ticket, 'A newer update was requested');
  for (const row of files) {
    if (pending.has(row.sha256) || blobs.has(row.sha256)) continue;
    const path = join(store, row.sha256), info = stat(path);
    if (info) {
      blobs.set(row.sha256, read(path, info, row.bytes));
      existingInfo.set(row.sha256, info);
    } else pending.set(row.sha256, row);
  }
  // Bound parallel downloads. Every digest has one transfer even when
  // multiple paths reference it. Wait for all workers on failure too.
  const remaining = pending.values();
  let hasError = false, failed;
  async function worker() {
    while (!hasError && updates.get(app) === ticket) {
      const { value: row, done } = remaining.next();
      if (done) return;
      try {
        const data = await download(row);
        check(Buffer.isBuffer(data) && data.length === row.bytes, 'Artwork does not match the update index');
        blobs.set(row.sha256, data);
      }
      catch (error) {
        if (!hasError) { hasError = true; failed = error; }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(pending.size, 4) }, worker));
  if (hasError) throw failed;
  check(updates.get(app) === ticket, 'A newer update was requested');
  const hashed = new Set();
  for (const { name, sha256, bytes } of files) {
    const data = blobs.get(sha256);
    checkArtwork(name, data);
    check(data.length === bytes, 'Artwork does not match the update index');
    if (!hashed.has(sha256)) {
      check(hash(data) === sha256, 'Artwork does not match the update index');
      hashed.add(sha256);
    }
  }
  const now = stat(active);
  check(previous ? same(previous, now) : !now, 'A newer update was selected');
  if (!pending.size && saved?.equals(Buffer.from(JSON.stringify({ version: 1, files })))) return;
  publish(app, null, files, { files, blobs, existingInfo, previous });
}

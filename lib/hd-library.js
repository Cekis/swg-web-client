// Local-only HD artwork. tools/hd-library.mjs verifies complete archives. The game
// reopens exactly those files, checks their identity and reads members on demand.
// No network, file search, client-supplied archive name or offset in this path.
import { constants, closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { archiveKey, readTree } from './visual-mounts.js';
import * as hdRelease from './hd-release.js';
const { release, earlierRelease } = hdRelease;
import { parseUniqueJson } from './native-artwork.js';
import { sameRealPath } from './native-cfg-includes.js';
export { sameRealPath };

export const libraryFile = fileURLToPath(new URL('../hd-library.json', import.meta.url));
export const stamp = stat => `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
const limit = 32 * 1024 * 1024;
const archiveName = /^akilleez_hd_(?:compat_source|core_tex_\d\d|pbr_orm_\d\d|wave2_geom_0[1-6]|web_(?:starter|(?:geometry|shaders)_\d\d))\.tre$/;
const visual = /^(?:texture\/[a-z0-9_ ./-]+\.dds|appearance\/[a-z0-9_ ./-]+\.(?:msh|mgn|lod)|shader\/[a-z0-9_ ./-]+\.sht|effect\/[a-z0-9_ ./-]+\.eft)$/;
const orm = /^texture\/pbr\/orm\/[a-z0-9_. -]+_orm\.dds$/;
const hash = data => createHash('sha256').update(data).digest('hex');
function requireValid(condition, error) {
  if (!condition) {
    const out = Error('HD library changed or incomplete. Check it again with tools/hd-library.mjs.');
    if (typeof error?.code === 'string') out.code = error.code;
    throw out;
  }
}
const exact = (o, keys) => o !== null && typeof o === 'object' && !Array.isArray(o) &&
  Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));
function realPathOf(path) {
  try { return realpathSync.native(path); }
  catch (error) { requireValid(false, error); }
}

// Descriptors belong to the local installation. Trust sizes, filenames and
// digests only from the release shipped with this version of the client.
export function selection(tier, catalog = release) {
  const groups = { starter:['starter'], core:['core'], full:['core','materials'] };
  if (typeof tier !== 'string' || !Object.hasOwn(groups, tier)) throw Error('Use starter, core or full.');
  requireValid(catalog && typeof catalog === 'object' && !Array.isArray(catalog));
  requireValid(Object.hasOwn(catalog, 'tag') && typeof catalog.tag === 'string');
  const rows = groups[tier].flatMap(name => {
    requireValid(Object.hasOwn(catalog, name));
    const group = catalog[name];
    requireValid(Array.isArray(group) && group.length > 0);
    for (let i = 0; i < group.length; i++) requireValid(Object.hasOwn(group, i));
    return group;
  });
  requireValid(rows.length <= 128);
  for (const row of rows) {
    requireValid(row && typeof row === 'object' && !Array.isArray(row) &&
      Object.hasOwn(row, 'name') && typeof row.name === 'string' && archiveName.test(row.name) &&
      Object.hasOwn(row, 'bytes') && Number.isSafeInteger(row.bytes) && row.bytes >= 36 && row.bytes < 2 ** 31 &&
      Object.hasOwn(row, 'files') && Number.isSafeInteger(row.files) && row.files > 0 && row.files <= 500000 &&
      Object.hasOwn(row, 'sha256') && typeof row.sha256 === 'string' && /^[0-9a-f]{64}$/.test(row.sha256));
  }
  requireValid(new Set(rows.map(x => x.name)).size === rows.length);
  const bytes = rows.reduce((n,x) => n+x.bytes, 0);
  const files = rows.reduce((n,x) => n+x.files, 0);
  requireValid(files <= 500000);
  const aliasKey = tier === 'starter' ? 'starter' : 'models';
  let aliases = {};
  if (Object.hasOwn(catalog, 'aliases') && catalog.aliases != null) {
    requireValid(typeof catalog.aliases === 'object' && !Array.isArray(catalog.aliases));
    if (Object.hasOwn(catalog.aliases, aliasKey) && catalog.aliases[aliasKey] != null) {
      aliases = catalog.aliases[aliasKey];
      requireValid(typeof aliases === 'object' && !Array.isArray(aliases));
      for (const key of Object.keys(aliases)) {
        const val = aliases[key];
        requireValid(typeof val === 'string' ||
          (exact(val, ['path', 'sha256']) && typeof val.path === 'string' &&
            typeof val.sha256 === 'string' && /^[0-9a-f]{64}$/.test(val.sha256)));
      }
    }
  }
  const id = hash(JSON.stringify([catalog.tag, tier, rows, aliases]));
  return { tier, rows, bytes, files, id, aliases };
}

function opened(path, expected, max, use) {
  let before, fd;
  try { before = lstatSync(path, {bigint:true}); }
  catch (error) { requireValid(false, error); }
  const id = stamp(before);
  requireValid(before.isFile() && before.nlink === 1n && before.size > 0n && before.size <= BigInt(max) &&
    (expected === undefined || expected === id));
  try { fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)); }
  catch (error) { requireValid(false, error); }
  let failed = false;
  try {
    let initial;
    try { initial = fstatSync(fd, {bigint:true}); }
    catch (error) { requireValid(false, error); }
    requireValid(initial.isFile() && initial.nlink === 1n && id === stamp(initial));
    const result = use(fd, id, Number(before.size));
    let afterFd, afterPath;
    try {
      afterFd = fstatSync(fd, {bigint:true});
      afterPath = lstatSync(path, {bigint:true});
    } catch (error) { requireValid(false, error); }
    requireValid(afterFd.isFile() && afterFd.nlink === 1n && id === stamp(afterFd) &&
      afterPath.isFile() && afterPath.nlink === 1n && id === stamp(afterPath) &&
      sameRealPath(path, realPathOf(path)));
    return result;
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    try { closeSync(fd); }
    catch (error) { if (!failed) requireValid(false, error); }
  }
}

export function inspectArchive(fd, row, seen) {
  const entries = readTree(fd, row.name, row.bytes, 100, limit);
  requireValid(entries.size === row.files);
  for (const [path, entry] of entries) {
    requireValid(visual.test(path) && archiveKey(path) && !entry.deleted && !seen.has(path));
    seen.add(path);
  }
  return entries;
}

function readMember(path, identity, row, item) {
  return opened(path, identity, row.bytes, fd => {
    const data = Buffer.allocUnsafe(item.packed);
    for (let n=0; n<data.length;) {
      const bytes = readSync(fd, data, n, data.length-n, item.offset+n);
      requireValid(bytes > 0);
      n += bytes;
    }
    let plain = data;
    if (item.method === 2) {
      const result = inflateSync(data, {maxOutputLength:item.length, info:true});
      requireValid(result.engine.bytesWritten === item.packed);
      plain = result.buffer;
    }
    requireValid(plain.length === item.length);
    return plain;
  });
}

// Only rectangular, single-surface BC3 maps with an intact chain through 1x1.
// Exclude eye, color and normal maps from this material channel.
export function isOrmSheet(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 144 || bytes.toString('latin1',0,4) !== 'DDS ' ||
      bytes.readUInt32LE(4) !== 124 || bytes.readUInt32LE(76) !== 32 || !(bytes.readUInt32LE(80) & 4) ||
      bytes.toString('latin1',84,88) !== 'DXT5' || bytes.readUInt32LE(112) !== 0 || bytes.readUInt32LE(24) > 1) return false;
  let w = bytes.readUInt32LE(16), h = bytes.readUInt32LE(12);
  if (!w || !h || w > 4096 || h > 4096 || (w & (w - 1)) !== 0 || (h & (h - 1)) !== 0) return false;
  let size = 128, levels = 0;
  for (;;) {
    size += Math.ceil(w/4)*Math.ceil(h/4)*16;
    levels++;
    if (w === 1 && h === 1) break;
    w = Math.max(1,w>>1);
    h = Math.max(1,h>>1);
  }
  return size === bytes.length && levels === bytes.readUInt32LE(28);
}

export function openLibrary(file = process.env.SWG_HD_LIBRARY ?? libraryFile, catalog = release) {
  if (file === '') return;
  requireValid(typeof file === 'string' && isAbsolute(file));
  if (file === libraryFile) {
    let st;
    try { st = lstatSync(file, { throwIfNoEntry: false }); }
    catch (error) { requireValid(false, error); }
    if (!st) return;
  }
  requireValid(sameRealPath(file, realPathOf(file)));
  const {receipt, version} = opened(file, undefined, 65536, (fd, version, size) => {
    const raw = Buffer.allocUnsafe(size);
    for (let at = 0; at < size;) {
      const n = readSync(fd, raw, at, size - at, at);
      requireValid(n > 0);
      at += n;
    }
    let parsed;
    try { parsed = parseUniqueJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw)); }
    catch { requireValid(false); }
    return { receipt: parsed, version };
  });
  requireValid(exact(receipt, ['version', 'root', 'tier', 'id', 'stamps']));
  const {root, tier, stamps} = receipt;
  let chosen = selection(tier, catalog);
  if (receipt.id !== chosen.id && catalog === release) chosen = selection(tier, earlierRelease);   // checked before two packs were replaced
  const {rows, files, bytes, id, aliases} = chosen;
  requireValid(receipt.version === 1 && id === receipt.id && typeof root === 'string' && isAbsolute(root) &&
    sameRealPath(root, realPathOf(root)) && Array.isArray(stamps) && stamps.length === rows.length);
  const entries = new Map(), seen = new Set(), packs = [];
  let companions = 0;
  for (const [i,row] of rows.entries()) {
    const path = join(root,row.name);
    requireValid(Object.hasOwn(stamps, i));
    const identity = stamps[i];
    requireValid(typeof identity === 'string' && sameRealPath(path, realPathOf(path)));
    const index = opened(path, identity, row.bytes, (fd,_,size) => {
      requireValid(size === row.bytes);
      return inspectArchive(fd,row,seen);
    });
    const pack = {path,identity,row};
    packs.push(pack);
    for (const [name,item] of index) {
      if (orm.test(name)) companions++;
      entries.set(name,{item,pack});
    }
  }
  function requireReal(path) {
    requireValid(sameRealPath(path, realPathOf(path)));
  }
  function read(name) {
    const hit = entries.get(name);
    if (!hit) return;
    const {item, pack:{path,identity,row}} = hit;
    requireReal(path);
    return {bytes:readMember(path, identity, row, item), archive:row.name};
  }
  const accepted = new Map();
  return {
    id,
    status:Object.freeze({library:tier, project:rows.length, mounted:rows.length, missing:0,
      visuals:files, bytes, companions, paths:0, loose:0}),
    read,
    // Return only the verified release member range, without its local path.
    memberInfo(name) {
      const hit = entries.get(name);
      if (!hit) return;
      const {item:{length,offset,packed,method}, pack:{path,identity,row}} = hit;
      requireReal(path);
      return opened(path, identity, row.bytes, () => ({archive:row.name,length,offset,packed,method}));
    },
    // Check for a material during scene assembly without decoding its pixels.
    // The pinned archive and bounded index were verified on installation.
    // Still require the same file, handle and final path as a payload read.
    textureInfo(name) {
      const hit = entries.get(name);
      if (!hit || !name.startsWith('texture/') || !name.endsWith('.dds')) return;
      const {item, pack:{path,identity,row}} = hit;
      requireReal(path);
      return opened(path,identity,row.bytes,()=>({archive:row.name,length:item.length}));
    },
    alias(name) { return typeof name === 'string' && Object.hasOwn(aliases,name) ? aliases[name] : undefined; },
    hasCompanion(name) {
      if (typeof name !== 'string' || !orm.test(name)) return false;
      const hit = entries.get(name);
      if (!hit) return false;
      const { pack: { path, identity, row } } = hit;
      const cached = accepted.get(name);
      if (cached !== undefined) {
        requireReal(path);
        return opened(path, identity, row.bytes, () => cached);
      }
      const ok = isOrmSheet(read(name).bytes);
      accepted.set(name, ok);
      return ok;
    },
    check() {
      try {
        const receiptStat = lstatSync(file,{bigint:true});
        requireValid(receiptStat.isFile() && receiptStat.nlink === 1n && version === stamp(receiptStat) &&
          sameRealPath(file, realPathOf(file)));
        for (const {path,identity} of packs) {
          const packStat = lstatSync(path,{bigint:true});
          requireValid(packStat.isFile() && packStat.nlink === 1n && identity === stamp(packStat) &&
            sameRealPath(path, realPathOf(path)));
        }
      } catch { return {issue:'invalidRemaster'}; }
    }
  };
}

// The player's HD library folder (the one in the settings file of tools/hd-library.mjs), or null. Read only the
// receipt: the native client admits each pack from it by its own pins (lib/native-app.js buildCatalog).
export function libraryRoot(file = process.env.SWG_HD_LIBRARY ?? libraryFile) {
  try {
    if (typeof file !== 'string' || file === '' || !isAbsolute(file)) return null;
    const st = lstatSync(file, { throwIfNoEntry: false });
    if (!st?.isFile() || st.size > 65536) return null;
    let receipt;
    opened(file, undefined, 65536, (fd, _version, size) => {
      const raw = Buffer.allocUnsafe(size);
      for (let at = 0; at < size;) { const n = readSync(fd, raw, at, size - at, at); requireValid(n > 0); at += n; }
      receipt = parseUniqueJson(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw));
    });
    if (!exact(receipt, ['version', 'root', 'tier', 'id', 'stamps']) || receipt.version !== 1 ||
        typeof receipt.root !== 'string' || !isAbsolute(receipt.root)) return null;
    const real = realpathSync.native(receipt.root);
    return sameRealPath(receipt.root, real) && lstatSync(real).isDirectory() ? real : null;
  } catch { return null; }
}

// Full-file validation runs in the offline tool, never during a world handoff.
// Rechecking the same open descriptor before and after the read prevents a
// replaced file from inheriting a successful scan of an older version.
export function verifyArchive(path, row, seen = new Set()) {
  requireValid(typeof path === 'string' && isAbsolute(path) &&
    row && typeof row === 'object' && !Array.isArray(row) &&
    Object.hasOwn(row, 'name') && typeof row.name === 'string' &&
    Object.hasOwn(row, 'bytes') && Number.isSafeInteger(row.bytes) && row.bytes >= 36 &&
    row.bytes < 2 ** 31 &&
    Object.hasOwn(row, 'files') && Number.isSafeInteger(row.files) &&
    row.files > 0 && row.files <= 500000 &&
    Object.hasOwn(row, 'sha256') && typeof row.sha256 === 'string' && /^[0-9a-f]{64}$/.test(row.sha256) &&
    sameRealPath(path, realPathOf(path)));
  return opened(path, undefined, row.bytes, (fd, identity, size) => {
    requireValid(size === row.bytes);
    const buffer = Buffer.allocUnsafe(Math.min(size,2*1024*1024));
    const digest = createHash('sha256');
    for (let at=0; at<size;) {
      const n = readSync(fd, buffer, 0, Math.min(buffer.length, size-at), at);
      requireValid(n > 0);
      digest.update(buffer.subarray(0,n));
      at += n;
    }
    if (digest.digest('hex') !== row.sha256) throw Error('SHA-256 mismatch for '+row.name);
    inspectArchive(fd, row, seen);
    return identity;
  });
}

// HD model packs (wave2_geom 01-06, as pinned in the release): all exactly as released, or none of them is used.
// Checks only the pinned names in the given folder; no search, no other file is read.
// quick: size and plain-file checks; full (default): also the SHA-256 of every byte.
// Each problem is one plain sentence that names the pack.
const geometryCount = n => n.toLocaleString('en-US');
export function checkGeometry(root, { full = true, packs = hdRelease.geometry?.packs ?? [] } = {}) {
  requireValid(typeof root === 'string' && isAbsolute(root));
  const ok = [], missing = [], wrong = [], problems = [];
  for (const row of packs) {
    const path = join(root, row.name);
    let info;
    try { info = lstatSync(path); }
    catch (error) {
      if (error?.code !== 'ENOENT') { wrong.push(row.name); problems.push(row.name + ' could not be read.'); }
      else { missing.push(row.name); problems.push(row.name + ' is missing.'); }
      continue;
    }
    if (!info.isFile() || info.nlink !== 1) {
      wrong.push(row.name);
      problems.push(row.name + ' is not a plain file (a link or folder is not accepted).');
      continue;
    }
    if (info.size !== row.bytes) {
      wrong.push(row.name);
      problems.push(row.name + ' is not the released pack: ' + geometryCount(info.size) + ' bytes, expected ' +
        geometryCount(row.bytes) + '.');
      continue;
    }
    if (full) {
      try {
        opened(path, undefined, row.bytes, (fd, _id, size) => {
          requireValid(size === row.bytes);
          const buffer = Buffer.allocUnsafe(Math.min(size, 2 * 1024 * 1024));
          const digest = createHash('sha256');
          for (let at = 0; at < size;) {
            const n = readSync(fd, buffer, 0, Math.min(buffer.length, size - at), at);
            requireValid(n > 0);
            digest.update(buffer.subarray(0, n));
            at += n;
          }
          if (digest.digest('hex') !== row.sha256) throw Object.assign(Error('sha'), { sha: true });
        });
      } catch (error) {
        wrong.push(row.name);
        problems.push(row.name + (error?.sha ? ' is not the released pack: its SHA-256 differs.' : ' changed while it was read.'));
        continue;
      }
    }
    ok.push(row.name);
  }
  const state = ok.length === packs.length ? 'complete' : ok.length || wrong.length || missing.length < packs.length ? 'partial' : 'none';
  const message = state === 'complete'
    ? 'All ' + packs.length + ' HD model packs are present and match the release.'
    : (state === 'none' ? 'The HD model packs are not installed.' : problems.join(' ')) +
      ' The game uses HD textures on the original models until all ' + packs.length + ' packs are present.';
  return { state, ok, missing, wrong, problems, message };
}

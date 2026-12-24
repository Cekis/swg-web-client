// Native client route: serves the SwgClient WebAssembly build at /native/ and
// streams the selected game installation to it.
//
// Everything served here comes from two operator-chosen places, never from a
// client-supplied path:
//   - the app directory (SWG_NATIVE_APP): the Emscripten .mjs/.js/.wasm files,
//     allow-listed by a one-level scan when the gateway starts, plus the
//     archive pin list indices.json (never served);
//   - the game folder GameFiles has selected: a fixed list of loose cfg names,
//     and the archive names listed in indices.json for the chosen edition.
//
// Archive protocol (matches the native OsFile replacement): GET
// /native/archive/manifest returns {version:1, edition, files:[{name,id,bytes,priority}]}
// with random opaque ids; GET /native/archive/<id> with exactly one explicit
// Range bytes=a-b of at most 512 KiB returns 206. Both require the header
// X-SWG-Archive: range-v1. A changed or replaced file never yields a partial
// success: each read checks the file identity before and after.
import { parseRelayAllowList, relayPolicy } from './udp-relay.js';
import { validHost, validPort } from '../public/endpoint.js';
import { lookup as dnsLookup } from 'node:dns/promises';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync,
  realpathSync, writeFileSync } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { ENVIRONMENT_TAIL, environmentProfiles } from './native-environment.js';
import { createArtworkFeed } from './native-artwork-feed.js';
import { artworkReader, parseUniqueJson } from './native-artwork.js';
import { createArchiveHandlePool } from './native-archive-handles.js';
import { normalizeArchiveRelPath, validateArchiveMagic } from './native-archives.js';
import { SERVER_TABLE, folderNames, looseFiles, playerArchives, playerSettings, settingsBelow, treeHas } from './player-archives.js';
import { discoverCfgIncludes, sameRealPath } from './native-cfg-includes.js';
import { mergeOptions, OPTIONS_FILE, readFromToc } from './ui-options-merge.js';
import { FIXED_LOOSE_ALT_SIZES, FIXED_LOOSE_SIZES, UNTRANSLATED_LOOSE_SIZES, validateRelativePath } from './native-loose.js';
import { historicalFiles } from './native-historical.js';
import { createPerfLog, readJsonBody } from './native-perf-log.js';
import { geometry as geometryRelease } from './hd-release.js';
import { importsSharedMemory64, WIDTH_PREFIX } from './native-width.js';

export const STOCK_CFG_NAMES = ['client.cfg', 'login.cfg', 'live.cfg', 'preload.cfg', 'options.cfg', 'user.cfg'];
export const HD_CFG_NAMES = ['custom.cfg', 'remaster_gfx.cfg', 'nextgen.cfg'];
export const CFG_NAMES = [...STOCK_CFG_NAMES, ...HD_CFG_NAMES];
export const NATIVE_ARGS_HISTORICAL = ['--'];
export const NATIVE_ARGS = ['--', '@custom.cfg', '@remaster_gfx.cfg'];
// Both editions in one run: the game keeps the settings of a start without the files named after this one, and of a start with them.
export const EDITION_CFG = 'edition_live.cfg';
export const MAX_RANGE = 524288;
const MAX_CFG = 1024 * 1024;
const MAX_HEAD = 16 * 1024 * 1024;
const MAX_INDEX = 8 * 1024 * 1024;
const INT_MAX = 2147483647;
const PREFIX = '/native/';
const ARCHIVE = '/native/archive/';
const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const REPO_ROOT_DIR = fileURLToPath(new URL('../', import.meta.url));
const NOTICE_FILES = new Set(['THIRD-PARTY-NOTICES.txt', 'COPYING.LGPLv2.1']);
const OWN = new Map([
  ['native-audio-zones.mjs', ['native/audio-zones.mjs', 'text/javascript']],
  ['native-boot.mjs', ['native/boot.mjs', 'text/javascript']],
  ['native-stock.mjs', ['native/stock.mjs', 'text/javascript']],
  ['native-frustum-hiz-cull.mjs', ['native/frustum-hiz-cull.mjs', 'text/javascript']],
  ['native-hd-files.mjs', ['native/hd-files.mjs', 'text/javascript']],
  ['native-haptics.mjs', ['native/haptics.mjs', 'text/javascript']],
  ['native-opfs-import.mjs', ['native/opfs-import.mjs', 'text/javascript']],
  ['native-pbr-profile.mjs', ['native/pbr-profile.mjs', 'text/javascript']],
  ['native-perf.mjs', ['native/perf.mjs', 'text/javascript']],
  ['native-profile-import.mjs', ['native/profile-import.mjs', 'text/javascript']],
  ['native-render-graph-slots.mjs', ['native/render-graph-slots.mjs', 'text/javascript']],
  ['native-render-graph-v3.mjs', ['native/render-graph-v3.mjs', 'text/javascript']],
  ['native-render-graph-v4.mjs', ['native/render-graph-v4.mjs', 'text/javascript']],
  ['native-screenshots.mjs', ['native/screenshots.mjs', 'text/javascript']],
  ['native-user-files.mjs', ['native/user-files.mjs', 'text/javascript']],
  ['native.css', ['native/native.css', 'text/css']],
]);
// SWG_HD_RECIPES=1 only: the HD pack page (public/hd-packs/) and its files. Without the switch none is served.
const HD_OWN = new Map([
  ['hd-packs.mjs', ['hd-packs/page.mjs', 'text/javascript']],
  ['hd-packs.css', ['hd-packs/page.css', 'text/css']],
]);
const APP_TYPES = { mjs: 'text/javascript', js: 'text/javascript', wasm: 'application/wasm' };
const SAFE_ENTRY = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(?:mjs|js)$/;
const OPEN_READ = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const utf8Fatal = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const hash = b => createHash('sha256').update(b).digest('hex');
const EMPTY_BUFFER = Buffer.alloc(0);
const ARCHIVE_ID_RE = /^[0-9a-f]{32}$/;
const ARCHIVE_SLAB_MIN = 16 * 1024;
const ARCHIVE_SLAB_POOL_MAX = 16;
const HD_SEEDS = CFG_NAMES;
const HISTORICAL_SEEDS = CFG_NAMES.filter(cfg => cfg !== 'nextgen.cfg');
const rangeOut = [0, 0];

function parseArchiveRangeInto(s, out) {
  if (typeof s !== 'string') return false;
  const len = s.length;
  if (len < 9 || len > 27) return false;
  if (s.charCodeAt(0) !== 98 || s.charCodeAt(1) !== 121 || s.charCodeAt(2) !== 116 ||
      s.charCodeAt(3) !== 101 || s.charCodeAt(4) !== 115 || s.charCodeAt(5) !== 61) return false;
  let i = 6;
  let a = 0;
  let digits = 0;
  while (i < len) {
    const d = s.charCodeAt(i) - 48;
    if (d < 0 || d > 9) break;
    if (++digits > 10) return false;
    a = a * 10 + d;
    i++;
  }
  if (digits === 0 || i >= len || s.charCodeAt(i) !== 45) return false;
  i++;
  let b = 0;
  digits = 0;
  while (i < len) {
    const d = s.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (++digits > 10) return false;
    b = b * 10 + d;
    i++;
  }
  if (digits === 0) return false;
  out[0] = a;
  out[1] = b;
  return true;
}

export function hasDuplicateHost(req) {
  const raw = req.rawHeaders;
  if (!Array.isArray(raw)) return false;
  let seen = 0;
  for (let i = 0; i < raw.length; i += 2) {
    const name = raw[i];
    if (typeof name === 'string' && name.length === 4 &&
        (name === 'Host' || name === 'host' || name.toLowerCase() === 'host') && ++seen > 1) return true;
  }
  return false;
}

export function hasDuplicateHeader(req, target) {
  const raw = req.rawHeaders;
  if (!Array.isArray(raw) || typeof target !== 'string') return false;
  const lower = target.toLowerCase();
  const len = lower.length;
  let seen = 0;
  for (let i = 0; i < raw.length; i += 2) {
    const name = raw[i];
    if (typeof name === 'string' && name.length === len &&
        (name === lower || name.toLowerCase() === lower) && ++seen > 1) return true;
  }
  return false;
}

// Single-pass duplicate header scan: bit 1 = duplicate Host, bit 2 = duplicate Range/X-SWG-Boot/X-SWG-Archive.
function scanDuplicateHeaders(req) {
  const raw = req.rawHeaders;
  if (!Array.isArray(raw)) return 0;
  let host = 0, boot = 0, archive = 0, range = 0, flags = 0;
  for (let i = 0; i < raw.length; i += 2) {
    const name = raw[i];
    if (typeof name !== 'string') continue;
    const len = name.length;
    if (len === 4) {
      if ((name === 'Host' || name === 'host' || name.toLowerCase() === 'host') && ++host > 1) {
        flags |= 1;
        if (flags === 3) return 3;
      }
    } else if (len === 5) {
      if ((name === 'Range' || name === 'range' || name.toLowerCase() === 'range') && ++range > 1) {
        flags |= 2;
        if (flags === 3) return 3;
      }
    } else if (len === 10) {
      if ((name === 'X-SWG-Boot' || name === 'x-swg-boot' || name.toLowerCase() === 'x-swg-boot') && ++boot > 1) {
        flags |= 2;
        if (flags === 3) return 3;
      }
    } else if (len === 13) {
      if ((name === 'X-SWG-Archive' || name === 'x-swg-archive' || name.toLowerCase() === 'x-swg-archive') && ++archive > 1) {
        flags |= 2;
        if (flags === 3) return 3;
      }
    }
  }
  return flags;
}

export async function readConfinedFile(baseDir, relPath) {
  if (typeof relPath !== 'string' || !relPath || relPath.includes('\0')) {
    throw Error('static asset outside allowed root');
  }
  const base = await realpath(baseDir);
  const target = resolve(base, relPath);
  const relTarget = relative(base, target);
  if (!relTarget || relTarget.startsWith('..') || isAbsolute(relTarget)) {
    throw Error('static asset outside allowed root');
  }
  const info = await lstat(target, { bigint: true });
  if (!info.isFile()) throw Error('static asset is not a regular file');
  if (info.nlink !== 1n) throw Error('static asset is hard-linked');
  if (info.size > BigInt(MAX_HEAD)) throw Error('static asset exceeds size limit');
  const real = await realpath(target);
  const relReal = relative(base, real);
  if (!relReal || relReal.startsWith('..') || isAbsolute(relReal) || !sameRealPath(target, real)) {
    throw Error('static asset resolves outside allowed root');
  }
  const stamp = identity(info);
  const bytes = Number(info.size);
  const file = await open(target, OPEN_READ);
  try {
    const before = await file.stat({ bigint: true });
    check(before.nlink === 1n && identity(before) === stamp);
    const data = Buffer.allocUnsafe(bytes);
    for (let n = 0; n < bytes;) {
      const { bytesRead } = await file.read(data, n, bytes - n, n);
      check(bytesRead > 0); n += bytesRead;
    }
    const [afterFd, afterPath] = await Promise.allSettled([file.stat({ bigint: true }), lstat(target, { bigint: true })]);
    check(afterFd.status === 'fulfilled' && afterPath.status === 'fulfilled' &&
      afterFd.value.nlink === 1n && afterPath.value.nlink === 1n &&
      identity(afterFd.value) === stamp && identity(afterPath.value) === stamp);
    return data;
  } finally { await file.close(); }
}

// The client's own files (SwgClient.mjs/.wasm, workers) may be kept by the browser
// but must be revalidated on every start. 'no-cache' plus a strong ETag of the file's bytes lets
// an unchanged build answer 304, so Chrome serves the cached .wasm and reuses its compiled code;
// a new build has new bytes, a new tag and is always fetched. The tag is computed once per file
// identity (device, inode, size, mtime) from the same open handle the response streams.
const APP_TAGS = new Map();
const APP_TAG_INFLIGHT = new Map();
const APP_TAG_LIMIT = 64;
const APP_TAG_CHUNK = 1 << 20;
export async function appEntityTag(handle, stamp, size, shouldCancel) {
  if (!Number.isSafeInteger(size) || size < 0) throw Error('invalid app file size');
  for (;;) {
    const hit = APP_TAGS.get(stamp);
    if (hit && hit.size === size) {
      APP_TAGS.delete(stamp);
      APP_TAGS.set(stamp, hit);
      return hit.tag;
    }
    const pending = APP_TAG_INFLIGHT.get(stamp);
    if (!pending || pending.size !== size) break;
    try { return await pending.work; }
    catch { /* leader failed; retry against cache, next leader, or own handle */ }
  }
  let done = false;
  let entry;
  const work = (async () => {
    try {
      const hash = createHash('sha256');
      const buffer = Buffer.allocUnsafe(Math.min(APP_TAG_CHUNK, Math.max(1, size)));
      for (let at = 0; at < size;) {
        if (shouldCancel?.()) throw Error('app tag cancelled');
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, size - at), at);
        if (!(bytesRead > 0)) throw Error('app file shrank while hashing');
        hash.update(buffer.subarray(0, bytesRead));
        at += bytesRead;
      }
      if (shouldCancel?.()) throw Error('app tag cancelled');
      const after = await handle.stat({ bigint: true });
      if (identity(after) !== stamp || BigInt(size) !== after.size) throw Error('app file changed while hashing');
      const tag = '"' + hash.digest('base64url') + '"';
      APP_TAGS.delete(stamp);
      if (APP_TAGS.size >= APP_TAG_LIMIT) APP_TAGS.delete(APP_TAGS.keys().next().value);
      APP_TAGS.set(stamp, { tag, size });
      return tag;
    } finally {
      done = true;
      if (APP_TAG_INFLIGHT.get(stamp) === entry) APP_TAG_INFLIGHT.delete(stamp);
    }
  })();
  entry = { work, size };
  if (!done && !APP_TAG_INFLIGHT.has(stamp)) APP_TAG_INFLIGHT.set(stamp, entry);
  return await work;
}
// RFC 9110 If-None-Match: '*' or a list of (weak or strong) tags; weak comparison applies.
export function matchesEntityTag(header, tag) {
  if (typeof header !== 'string' || header.length > 4096) return false;
  if (header.trim() === '*') return true;
  return header.split(',').some(part => part.trim().replace(/^W\//, '') === tag);
}

export function nativeHeaders(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw RangeError('Invalid native header port.');
  const local = '127.0.0.1:' + port;
  return {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; " +
      `connect-src 'self' ws://${local} wss://${local}; style-src 'self'; base-uri 'none'; form-action 'none'; ` +
      "frame-ancestors 'none'; object-src 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'private, no-store',
  };
}

const PIN_NAME = /^[a-z0-9_][a-z0-9_.-]{0,90}\.(tre|toc)$/;

// Pin rows as published with the native archive adapter (indices.json).
export function parsePins(text) {
  return validatePins(JSON.parse(text));
}

function validatePins(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 512) throw Error('invalid archive pins');
  const names = new Set();
  for (const row of rows) {
    const ok = row && typeof row === 'object' && !Array.isArray(row) && typeof row.name === 'string' &&
      PIN_NAME.test(row.name) && !row.name.includes('..') && !names.has(row.name) &&
      ['stock', 'source', 'hd'].includes(row.role) &&
      (row.priority === null || (Number.isInteger(row.priority) && row.priority >= 0 && row.priority <= 99)) &&
      Number.isInteger(row.bytes) && row.bytes >= 36 && row.bytes <= INT_MAX &&
      Number.isInteger(row.head) && row.head >= 1 && row.head <= row.bytes && row.head <= MAX_HEAD &&
      (!Object.hasOwn(row, 'fileSha256') || row.fileSha256 === undefined ||
        (typeof row.fileSha256 === 'string' && /^[0-9a-f]{64}$/.test(row.fileSha256) &&
          (row.head !== row.bytes || row.fileSha256 === row.sha256))) &&
      typeof row.sha256 === 'string' && /^[0-9a-f]{64}$/.test(row.sha256) &&
        (!Object.hasOwn(row, 'indexHash') || row.indexHash == null || (typeof row.indexHash === 'string' && /^[0-9a-f]{64}$/.test(row.indexHash)));
    if (!ok) throw Error('invalid archive pin');
    names.add(row.name);
  }
  return rows;
}

const check = ok => { if (!ok) throw Error('required local archive is unavailable or changed'); };
const identity = stat => { check(stat.isFile()); return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':'); };

async function readAt({ path, stamp }, offset, bytes) {
  check(Number.isSafeInteger(offset) && offset >= 0 && Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= MAX_HEAD && Number.isSafeInteger(offset + bytes));
  if (!constants.O_NOFOLLOW || !constants.O_NONBLOCK)
    check(identity(await lstat(path, { bigint: true })) === stamp);
  const file = await open(path, OPEN_READ);
  try {
    check(identity(await file.stat({ bigint: true })) === stamp);
    const buf = Buffer.allocUnsafe(bytes);
    for (let n = 0; n < bytes;) {
      const { bytesRead } = await file.read(buf, n, bytes - n, offset + n);
      check(bytesRead > 0); n += bytesRead;
    }
    const [afterFd, afterPath] = await Promise.allSettled([file.stat({ bigint: true }), lstat(path, { bigint: true })]);
    check(afterFd.status === 'fulfilled' && afterPath.status === 'fulfilled' &&
      identity(afterFd.value) === stamp && identity(afterPath.value) === stamp);
    return buf;
  } finally { await file.close(); }
}

// HD installs may supply an additional, locally pinned loose resource list.
// The native absolute file layer resolves these before the TRE/TOC tree.
const looseTypes = [
  /^ui\/[a-z0-9_-]+\.(?:ui|inc)$/,
  /^(?:object|datatables)\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.iff$/,
  /^string\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.stf$/,
  /^appearance\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:apt|flr|lod|msh|swh)$/,
  /^clientdata\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.cdf$/,
  /^(?:customization|misc)\/[a-z0-9_-]+\.iff$/,
  /^shader\/[a-z0-9_-]+\.sht$/,
  /^texture\/[a-z0-9_-]+\.dds$/,
];
// Root files have fixed names and lengths in this HD profile. Only the
// reviewed sidecar supplies the full digest. Preserve native filename case.
export const looseRootSizes = new Map([
  ['defaultLights.iff', 24],
  ['footstep_surface_map.json', 22926],
  ['pbr_materials.json', 27316],
  ['reverb_zones.json', 2733894],
]);
// Optional native post-processing programs. Only these named shader binaries
// are admitted, independently of the four top-level HD resources.
export const looseProgramSizes = new Map([
  ['shaders_nextgen/gl07_parity/aces_colorgrade_ps30.cso', 8992],
  ['shaders_nextgen/gl07_parity/fullscreen_quad_vs30.cso', 344],
  ['shaders_nextgen/gl07_parity/ssao_fast_ps30.cso', 8540],
]);
export const looseProgramAltSizes = FIXED_LOOSE_ALT_SIZES;
export const looseProgramUntranslatedSizes = UNTRANSLATED_LOOSE_SIZES;
const untranslated = (name, bytes) => Boolean(UNTRANSLATED_LOOSE_SIZES.get(name)?.includes(bytes));
const fixedLooseSizes = FIXED_LOOSE_SIZES;

export function checkLooseProgram(name, data) {
  if (!looseProgramSizes.has(name)) return;
  const stage = name.endsWith('_vs30.cso') ? 0xfffe0300 : 0xffff0300;
  const expected = looseProgramSizes.get(name);
  check(data instanceof Uint8Array && !data.buffer?.detached &&
    (data.byteLength === expected || Boolean(looseProgramAltSizes.get(name)?.includes(data.byteLength))));
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  check(view.getUint32(0, true) === stage && view.getUint32(data.byteLength - 4, true) === 0xffff);
}

export function validateLoose(rows, edition) {
  if (rows === undefined) return [];
  if (edition !== 'hd' || !Array.isArray(rows) || !rows.length || rows.length > 1024)
    throw Error('invalid loose file selection');
  let last = '', total = 0;
  for (const row of rows) {
    const { name, bytes } = row ?? {};
    if (typeof name !== 'string' || name.length >= 260 || name <= last || !Number.isInteger(bytes) ||
        (fixedLooseSizes.has(name)
          ? bytes !== fixedLooseSizes.get(name) && !looseProgramAltSizes.get(name)?.includes(bytes) && !untranslated(name, bytes)
          : !looseTypes.some(type => type.test(name)) || bytes < 36 || bytes > 4194304) ||
        (total += bytes) > 33554432)
      throw Error('invalid loose file row');
    last = name;
  }
  return rows;
}
// Both pin sidecars live in the trusted native app directory.
// Neither file is part of the browser's public app allowlist.
function loadPins(dir) {
  const path = join(dir, 'indices.json');
  let info;
  try { info = lstatSync(path, { bigint: true }); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  check(info.isFile() && info.nlink === 1n && info.size > 0n && info.size <= 524288n && sameRealPath(path, realpathSync.native(path)));
  return validatePins(parseUniqueJson(utf8Fatal.decode(readHead(path, identity(info), Number(info.size)))));
}
function loadLoosePins(dir, edition) {
  if (edition !== 'hd') return undefined;
  const path = join(dir, 'loose.json');
  let info;
  try { info = lstatSync(path, { bigint: true }); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  check(info.isFile() && info.nlink === 1n && info.size > 0n && info.size <= 524288n && sameRealPath(path, realpathSync.native(path)));
  const rows = parseUniqueJson(utf8Fatal.decode(readHead(path, identity(info), Number(info.size))));
  return validateLoose(rows, edition);
}

// An archive id names one file version for as long as that file is unchanged.
// HMAC(secret, real path, size, mtime) survives a gateway restart (with a persisted secret),
// an edition or folder switch in another tab, and a catalog rebuild, yet reveals no path and
// cannot be guessed. A changed file gets a new id; the old id never serves the new bytes.
const randomId = () => randomBytes(16).toString('hex');
// Per-install secret for stable ids, kept outside the repo's tracked files (runtime/ is ignored).
// Created once with mode 0600; any failure falls back to per-process random ids.
function readSecretFile(file) {
  const st = lstatSync(file, { bigint: true });
  if (!st.isFile() || st.size !== 32n) return null;
  if (process.platform !== 'win32' && (st.mode & 0o077n) !== 0n) {
    console.warn('Native client: other users of this computer can read the archive id key file ' +
      '(runtime/native-archive-id.key, or SWG_NATIVE_ID_KEY). Restrict it with chmod 600.');
  }
  const fd = openSync(file, OPEN_READ);
  try {
    const fst = fstatSync(fd, { bigint: true });
    if (!fst.isFile() || fst.dev !== st.dev || fst.ino !== st.ino || fst.size !== 32n) return null;
    const buf = Buffer.allocUnsafe(32);
    let n = 0;
    while (n < 32) {
      const got = readSync(fd, buf, n, 32 - n, n);
      if (got <= 0) return null;
      n += got;
    }
    return buf;
  } finally { closeSync(fd); }
}
export function loadArchiveIdSecret(file) {
  try {
    const existing = readSecretFile(file);
    if (existing) return existing;
    console.warn('Native client: the archive id key file (runtime/native-archive-id.key, or SWG_NATIVE_ID_KEY) ' +
      'is not valid, so temporary ids are used until the next restart. Delete the file to create a new one.');
    return undefined;
  } catch (e) { if (e?.code !== 'ENOENT') return undefined; }
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const secret = randomBytes(32);
    writeFileSync(file, secret, { flag: 'wx', mode: 0o600 });
    return secret;
  } catch {
    try { return readSecretFile(file) ?? undefined; } catch { return undefined; }
  }
}
export function archiveIdMinter(secret) {
  if (secret === undefined || secret === null) return randomId;
  if (!(secret instanceof Uint8Array) || secret.length < 16) throw Error('Invalid archive id secret.');
  const key = Buffer.from(secret);
  return (path, info) => createHmac('sha256', key)
    .update(['swg-archive-id-v1', path, String(info.size), String(info.mtimeNs)].join('\0')).digest('hex').slice(0, 32);
}

const RESOLVE_BURST = 20, RESOLVE_REFILL_MS = 500, RESOLVE_TIMEOUT_MS = 3000, RESOLVE_MAX = 8, RESOLVE_MAX_IN_FLIGHT = 2;
const HOST_NAME = /^(?=.{1,253}$)(?!\d+(?:\.\d+)*\.?$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.?$/;
export function validResolveName(name) {
  return typeof name === 'string' && HOST_NAME.test(name);
}

// The seven fixed HD files (four root resources, three shader programs) are never required: a
// player's install may lack them (defaultLights.iff is an original file; the others are ours and
// are not published), and the client runs without them. When present they must match their pin.
function bindLoose(base, edition, pins, lookup, mint = randomId, optionRows = null) {
  const loose = [];
  for (const { name, bytes, sha256 } of validateLoose(pins, edition)) {
    check(typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256));
    const rel = validateRelativePath(name);
    check(rel.ok && rel.relPath === name);
    const path = join(base, name);
    if (fixedLooseSizes.has(name) && !lstatSync(path, { throwIfNoEntry: false })) continue;
    if (untranslated(name, bytes)) continue;   // never served: the client draws with its own program
    check(sameRealPath(path, realpathSync.native(path)));
    const info = lstatSync(path, { bigint: true });
    check(info.nlink === 1n && Number(info.size) === bytes);
    const record = { path, stamp: identity(info), length: bytes };
    const data = readHead(path, record.stamp, bytes, 0, true);
    check(hash(data) === sha256);
    checkLooseProgram(name, data);
    const id = mint(path, info);
    check(!lookup.has(id));
    loose.push({ name, id, bytes });
    lookup.set(id, record);
  }
  if (edition === 'hd' && optionRows) addOptionRows(base, loose, lookup, optionRows);
  return loose;
}
// The options window with our HD rows: the player's own file plus our lines, held in memory. Anything unexpected
// leaves the player's file as it is, and the game starts without the rows.
function addOptionRows(base, loose, lookup, optionRows, trees = []) {
  const own = loose.find(f => f.name === OPTIONS_FILE);
  let data;
  try {
    // An archive the player's settings name directly may hold another window than the game's own list: leave it alone.
    if (!own && trees.some(row => row.priority !== null && row.name.endsWith('.tre') && treeHas(row.path, OPTIONS_FILE))) throw Error('options window: the server has its own');
    const record = own && lookup.get(own.id), installed = own ? readHead(record.path, record.stamp, own.bytes, 0, true) : readFromToc(base);
    if (!installed) throw Error('options window: not found');
    data = mergeOptions(installed, optionRows);
  } catch (error) { console.warn('native-app: the HD options are not shown; ' + (/^options window: /.test(error?.message) ? error.message : 'the options file could not be read')); return; }
  const id = hash(data).slice(0, 32);
  if (own) { lookup.delete(own.id); loose.splice(loose.indexOf(own), 1); }
  lookup.set(id, { data, length: data.length });
  loose.push({ name: OPTIONS_FILE, id, bytes: data.length });
  loose.sort((a, b) => a.name < b.name ? -1 : 1);
}
// The player's own separate game files. A shader program that the client has no translation for is left out.
function bindPlayerFiles(files = [], lookup, mint) {
  const list = [];
  for (const { name, path } of files) {
    const info = lstatSync(path, { bigint: true }), bytes = Number(info.size), record = { path, stamp: identity(info), length: bytes };
    try { if (looseProgramSizes.has(name)) checkLooseProgram(name, readHead(path, record.stamp, bytes, 0, true)); } catch { continue; }
    let id = mint(path, info);
    if (lookup.has(id)) id = mint(path + '\0' + name, info);   // a second name for the same file
    check(!lookup.has(id));
    lookup.set(id, record);
    list.push({ name, id, bytes });
  }
  return list;
}
// HD model packs: mounted only when every one pinned in indices.json is present and matches its
// pin (head and index digests, as for every archive). lib/hd-library.js checks the release digests.
const GEOMETRY_PACKS = new Map(geometryRelease.packs.map(row => [row.name, row]));
const isGeometryRow = row => row?.role === 'hd' && GEOMETRY_PACKS.has(row?.name);

// The pinned archives this edition requires that are absent from the folder (file names only, never a
// path; at most 20), so the page can tell the player which files are missing.
export function missingArchives(folder, edition, rows) {
  const missing = [];
  for (const row of rows ?? []) {
    if ((row.role === 'source' && edition === 'historical') || (row.role === 'hd' && edition !== 'hd')) continue;
    if (edition === 'hd' && isGeometryRow(row)) continue;   // optional as a set
    try { lstatSync(join(folder, row.name)); }
    catch (error) { if (error?.code === 'ENOENT') missing.push(row.name); }
  }
  return missing.sort().slice(0, 20);
}
// historical = stock rows; source adds the source rows; hd adds every row.
// HD model pack rows are optional as a set: if one is missing or differs from its pin, none is mounted and
// catalog.geometry names the missing and changed packs (HD textures on the original models).
// built: HD packs built from recipes ({ dir, rows }, SWG_HD_RECIPES=1), mounted from our own pack folder. A built
// pack with the name of a pinned one is used instead of it; if the built file is gone or changed, the game starts
// without it (the pinned one from the game folder is used again if present) and catalog.built names it.
// own: what the player's settings files name (playerArchives). It replaces the original and server rows: every readable
// archive is used as it is, and catalog.notes names what differs from the pins. HD packs always keep their pins.
// search (HD only): { library, mountAll }. library is the player's HD library folder: a pinned HD pack absent from (or
// not matching in) the game folder is admitted from there by the same pins, read only. mountAll: the game folder has
// no custom.cfg, so no settings file names the HD packs; every HD pack served goes into manifest.mount at its pinned
// priority, with maxSearchPriority 99 (the page writes them to hd_packs.cfg).
export function buildCatalog(folder, edition, rows, loosePins, mint = randomId, built = null, own = null, search = null, optionRows = null) {
  check(['historical', 'source', 'hd'].includes(edition));
  const base = realpathSync.native(folder), lookup = new Map(), files = [], altered = [];
  let lib = null;
  if (edition === 'hd' && typeof search?.library === 'string') { try { lib = realpathSync.native(search.library); } catch {} }
  const inLibrary = name => Boolean(lib && lstatSync(join(lib, name), { throwIfNoEntry: false }));
  let packs;
  if (edition === 'hd' && built?.rows?.length) {
    const own = new Map(), missing = [], changed = [], stamps = [], at = realpathSync.native(built.dir);
    for (const row of built.rows) {
      const path = join(at, row.name);
      let info = null;
      try { info = lstatSync(path, { bigint: true }); } catch {}
      stamps.push([path, info?.isFile() ? identity(info) : '']);
      if (!info) { missing.push(row.name); continue; }
      try {
        const staged = new Map(), entry = [];
        addArchiveRow(at, row, staged, entry, mint);
        own.set(row.name, { entry: entry[0], record: staged.get(entry[0].id) });
      } catch { changed.push(row.name); }
    }
    packs = { own, missing: missing.sort(), changed: changed.sort(), stamps };
  }
  const useOwn = (row, into) => {
    const mine = packs?.own.get(row.name);
    if (!mine) return false;
    check(!lookup.has(mine.entry.id));
    into.push(mine.entry);
    lookup.set(mine.entry.id, mine.record);
    packs.own.delete(row.name);
    return true;
  };
  const geometryRows = edition === 'hd' ? rows.filter(isGeometryRow) : [];
  let geometry;
  if (geometryRows.length) {
    const missing = [], changed = [], staged = new Map(), stagedFiles = [];
    for (const row of geometryRows) {
      const mine = packs?.own.get(row.name);
      if (mine) { stagedFiles.push(mine.entry); staged.set(mine.entry.id, mine.record); packs.own.delete(row.name); continue; }
      let at = base;
      try { lstatSync(join(base, row.name)); }
      catch (error) {
        if (error?.code === 'ENOENT') {
          if (!inLibrary(row.name)) { missing.push(row.name); continue; }
          at = lib;
        }
      }
      try { addArchiveRow(at, row, staged, stagedFiles, mint, Boolean(own)); }
      catch {
        if (at === base && inLibrary(row.name)) {
          try { addArchiveRow(lib, row, staged, stagedFiles, mint, Boolean(own)); continue; } catch {}
        }
        changed.push(row.name);
      }
    }
    if (!missing.length && !changed.length) {
      geometry = { state: 'complete', missing: [], changed: [], staged, files: new Map(stagedFiles.map(f => [f.name, f])) };
    } else {
      geometry = { state: missing.length === geometryRows.length ? 'none' : 'partial',
        missing: missing.sort(), changed: changed.sort() };
    }
  }
  for (const row of own?.rows ?? []) {
    try {
      const seen = measureArchiveRow(base, row), pin = rows.find(r => r.name === row.name);
      addArchiveRow(base, seen, lookup, files, mint, true);
      if (!pin || pin.bytes !== seen.bytes || (pin.head === seen.head && pin.sha256 !== seen.sha256)) altered.push(row.name);
    } catch (cause) { cause.archive = row.name; throw cause; }
  }
  for (const row of rows) {
    if (own && row.role !== 'hd') continue;
    if ((row.role === 'source' && edition === 'historical') || (row.role === 'hd' && edition !== 'hd')) continue;
    if (geometryRows.includes(row)) {
      // Keep the pinned order; a refused set contributes nothing.
      const entry = geometry?.files?.get(row.name);
      if (entry) {
        check(!lookup.has(entry.id));
        files.push(entry);
        lookup.set(entry.id, geometry.staged.get(entry.id));
      }
      continue;
    }
    if (useOwn(row, files)) continue;
    try { addArchiveRow(base, row, lookup, files, mint, Boolean(own)); }
    catch (error) {
      // The player's HD library holds the packs a new player downloaded.
      if (row.role === 'hd' && inLibrary(row.name)) {
        try { addArchiveRow(lib, row, lookup, files, mint, Boolean(own)); continue; } catch {}
      }
      // A pinned HD pack that a built pack replaces may be absent from the game folder.
      if (!built?.rows?.some(r => r.name === row.name)) throw error;
    }
  }
  // Built packs with new names, in the order they were registered.
  // The game's own cfgs do not name these, so the page adds a search entry for each (manifest.mount).
  const mount = [];
  for (const row of built?.rows ?? []) if (packs?.own.has(row.name) && useOwn(row, files)) mount.push({ name: row.name, priority: row.priority });
  let maxSearchPriority;
  if (edition === 'hd' && search?.mountAll) {
    const hdNames = new Set(rows.filter(r => r.role === 'hd').map(r => r.name));
    for (const f of files) if (hdNames.has(f.name) && !mount.some(m => m.name === f.name)) mount.push({ name: f.name, priority: f.priority });
    if (mount.length) maxSearchPriority = 99;
  }
  if (geometry) geometry = { state: geometry.state, missing: geometry.missing, changed: geometry.changed, of: geometryRows.length };
  check(files.length);
  const loose = own ? [] : bindLoose(base, edition, loosePins, lookup, mint, optionRows), playerFiles = own ? bindPlayerFiles(own.loose?.files, lookup, mint) : [];
  if (own && optionRows && edition !== 'historical') addOptionRows(base, playerFiles, lookup, optionRows, own.rows);
  return { edition, files, lookup, ...(own && { launch: own.launch, notes: ownNotes(own, rows.length ? altered.sort() : []) }), ...(geometry && { geometry }),
    ...(packs && { built: { missing: packs.missing, changed: packs.changed, stamps: packs.stamps } }),
    ...(lib && { library: lib }), mountAll: Boolean(edition === 'hd' && search?.mountAll),
    manifest: Buffer.from(JSON.stringify({ version: 1, edition, files, ...(loose.length ? { loose } : {}), ...(playerFiles.length ? { playerFiles } : {}), ...(mount.length ? { mount } : {}),
      ...(maxSearchPriority && { maxSearchPriority }) })) };
}

// A pin made from the player's own file: header, size and index position must be sound. The TOCs are read whole.
function measureArchiveRow(base, row) {
  check(PIN_NAME.test(row.name) && !row.name.includes('..'));
  const path = row.path, info = lstatSync(path, { bigint: true });
  const kind = row.name.endsWith('.toc') ? 'toc' : 'tre', bytes = Number(info.size);
  const head = kind === 'toc' ? bytes : 36;
  check(info.isFile() && bytes >= 36 && bytes <= INT_MAX && head <= MAX_HEAD);
  let sha256;
  readPinnedSync(path, identity(info), fd => {
    const data = readExactSync(fd, head, 0);
    // The versions the client reads. One listed in a TOC (6000) has its index there, not in its own header.
    const version = data.toString('latin1', 0, 8);
    if (kind === 'toc') check(validateArchiveMagic(data, kind, bytes, { validateIndexBounds: true }).ok);
    else if (version !== 'EERT6000')
      check(['EERT4000', 'EERT5000'].includes(version) && data.readUInt32LE(12) + data.readUInt32LE(20) + data.readUInt32LE(28) <= bytes);
    sha256 = hash(data);
  }, true, true);
  return { name: row.name, path, role: row.role, priority: row.priority, bytes, head, sha256 };
}

// For the page: at most 20 names each. null: nothing worth saying.
function ownNotes(own, altered) {
  const few = list => list.slice(0, 20);
  const clash = [...(own.settings?.clash ?? []), ...own.clash], skipped = [...(own.settings?.skipped ?? []), ...own.skipped, ...(own.loose?.skipped ?? [])];
  const notes = { ...(altered.length && { altered: few(altered), of: altered.length }), ...(clash.length && { clash: few(clash) }),
    ...(skipped.length && { skipped: few(skipped) }), ...(!own.serverTable && { serverTable: SERVER_TABLE }), ...(own.loose?.more && { looseMore: own.loose.more }) };
  return Object.keys(notes).length ? notes : null;
}

// links: the file may be a link (it is followed once) or have a second name; its content is checked all the same.
function addArchiveRow(base, row, lookup, files, mint, links = false) {
  check(typeof row?.name === 'string' && PIN_NAME.test(row.name) && !row.name.includes('..'));
  const norm = normalizeArchiveRelPath(row.name);
  check(norm.ok && norm.diskRelPath === row.name && norm.relPath === row.name);
  check(Number.isInteger(row.bytes) && row.bytes >= 36 && row.bytes <= INT_MAX &&
    Number.isInteger(row.head) && row.head >= 1 && row.head <= row.bytes && row.head <= MAX_HEAD);
  const path = row.path ?? (links ? realpathSync.native(join(base, row.name)) : join(base, row.name));
  const info = lstatSync(path, { bigint: true });
  check((links || info.nlink === 1n) && Number(info.size) === row.bytes && sameRealPath(path, realpathSync.native(path)));
  const record = { path, stamp: identity(info), length: row.bytes };
  // Read only what the pin covers; the TOCs are pinned whole.
  const hasIndex = Object.hasOwn(row, 'indexHash') && Boolean(row.indexHash);
  readPinnedSync(path, record.stamp, fd => {
    const head = readExactSync(fd, row.head, 0);
    check(hash(head) === row.sha256);
    if (hasIndex) {
      check(head.length >= 32);
      const offset = head.readUInt32LE(12), size = head.readUInt32LE(20) + head.readUInt32LE(28);
      check(offset >= 36 && size > 0 && offset + size <= row.bytes && size <= MAX_INDEX);
      check(hash(readExactSync(fd, size, offset)) === row.indexHash);
    }
  }, true, links);
  const id = mint(path, info);
  check(!lookup.has(id));
  // The head/index pins are insufficient to identify a persistent copy.
  const entry = { name: row.name, id, bytes: row.bytes, priority: row.priority };
  if (Object.hasOwn(row, 'fileSha256') && row.fileSha256 !== undefined) {
    check(typeof row.fileSha256 === 'string' && /^[0-9a-f]{64}$/.test(row.fileSha256) &&
      (row.head !== row.bytes || row.fileSha256 === row.sha256));
    entry.sha256 = row.fileSha256;
  }
  files.push(entry);
  lookup.set(id, record);
}

// Admission only: pinned headers and index blocks.
function readExactSync(fd, bytes, offset = 0) {
  const buf = Buffer.allocUnsafe(bytes);
  for (let n = 0; n < bytes;) {
    const got = readSync(fd, buf, n, bytes - n, offset + n);
    check(got > 0); n += got;
  }
  return buf;
}
function readPinnedSync(path, stamp, fn, skipPreLstat = false, links = false) {
  if (!skipPreLstat || !constants.O_NOFOLLOW || !constants.O_NONBLOCK) {
    const pre = lstatSync(path, { bigint: true });
    check((links || pre.nlink === 1n) && identity(pre) === stamp);
  }
  const fd = openSync(path, OPEN_READ);
  try {
    const before = fstatSync(fd, { bigint: true });
    check((links || before.nlink === 1n) && identity(before) === stamp);
    const result = fn(fd);
    const after = fstatSync(fd, { bigint: true });
    const post = lstatSync(path, { bigint: true });
    check((links || after.nlink === 1n) && identity(after) === stamp &&
      (links || post.nlink === 1n) && identity(post) === stamp);
    return result;
  } finally { closeSync(fd); }
}
function readHead(path, stamp, bytes, offset = 0, skipPreLstat = false) {
  return readPinnedSync(path, stamp, fd => readExactSync(fd, bytes, offset), skipPreLstat);
}

// Range for small whole files (cfgs): bytes=a-b, bytes=a-, bytes=-n.
export function parseRange(header, length) {
  if (!Number.isSafeInteger(length) || length < 0) return null;
  if (header == null) return { start: 0, end: length - 1, partial: false };
  if (typeof header !== 'string') return null;
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header);
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start, end;
  if (m[1] === '') { const n = Number(m[2]); if (n === 0) return null; start = Math.max(0, length - n); end = length - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? length - 1 : Math.min(Number(m[2]), length - 1); }
  if (start > end || start >= length) return null;
  return { start, end, partial: true };
}

function scanApp(dir) {
  const allowed = new Map();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const m = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(mjs|js|wasm)$/.exec(entry.name);
    if (!m || entry.name.includes('..') || !entry.isFile() || OWN.has(entry.name)) continue;
    allowed.set(entry.name, { path: join(dir, entry.name), type: APP_TYPES[m[1]] });
  }
  return allowed;
}

function readUdpStats(udpStats) {
  const raw = typeof udpStats === 'function' ? udpStats() : null;
  const count = value => (Number.isSafeInteger(value) && value >= 0 ? value : 0);
  return {
    activeSessions: count(raw?.activeSessions),
    packetsIn: count(raw?.packetsIn),
    packetsOut: count(raw?.packetsOut),
    bytesIn: count(raw?.bytesIn),
    bytesOut: count(raw?.bytesOut),
    droppedPackets: count(raw?.droppedPackets),
    rejectedOrigins: count(raw?.rejectedOrigins),
  };
}

// Default display contract. The shipped graphics present through PresentBridge, which
// refuses to attach when Module.canvas is the visible #canvas, so the default must be
// draw (offscreen #draw, SWG_CANVAS '#canvas'). canvas stays available for the boot harness.
export const DEFAULT_NATIVE_PRESENT = 'draw';

const LEADING_BOM_RE = /^(?:\xef\xbb\xbf|\ufeff|\xff\xfe|\xfe\xff)+/;
const LOGIN_SERVER_KEY_RE = /^(?:[^\S\r\n]|\xef\xbb\xbf|\/\/)*loginServer(?:Address|Port)\d*[^\S\r\n]*=/i;
const LOGIN_SERVER_SLASH_RE = /(?:^|[^A-Za-z0-9_])loginServer(?:Address|Port)\d*[^\S\r\n]*=/i;
const INCLUDE_LOGIN_CFG_RE = /^(?:[^\S\r\n]|\xef\xbb\xbf|\/\/)*\.include[^\S\r\n]+"login\.cfg"[^\S\r\n]*(?:(?:[#;]|\/\/).*)?$/i;

function normalizeCfgText(text) {
  let clean = text.includes('\0') ? text.replace(/\0/g, '') : text;
  if (LEADING_BOM_RE.test(clean)) clean = clean.replace(LEADING_BOM_RE, '');
  return clean;
}

function stripHashSemicolonComment(line) {
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === '\\' && i + 1 < line.length) i++;
      else if (ch === '"') inQuote = false;
    } else if (ch === '"') {
      inQuote = true;
    } else if (ch === '#' || ch === ';') {
      return line.slice(0, i);
    }
  }
  return line;
}

function hasLoginServerAssignment(line) {
  const active = stripHashSemicolonComment(line);
  if (!active) return false;
  for (const part of active.split('&')) {
    if (LOGIN_SERVER_KEY_RE.test(part)) return true;
    const slash = part.indexOf('//');
    if (slash !== -1 && LOGIN_SERVER_SLASH_RE.test(part.slice(slash + 2))) return true;
  }
  return false;
}

function stripLoginServerKeys(text) {
  const clean = normalizeCfgText(text);
  const lines = clean.split(/\r\n?|\n/);
  let changed = clean !== text;
  const kept = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (hasLoginServerAssignment(line)) {
      changed = true;
      continue;
    }
    kept.push(line);
  }
  return changed ? kept.join('\n') : text;
}

function moveIncludeLoginCfgToEnd(text) {
  const clean = normalizeCfgText(text);
  const lines = clean.split(/\r\n?|\n/).filter(line => !INCLUDE_LOGIN_CFG_RE.test(line));
  const body = lines.join('\n');
  const sep = body.length > 0 && !body.endsWith('\n') ? '\n' : '';
  return body + sep + '.include "login.cfg"\n';
}

// In-memory login.cfg override for Section D #2 single-target server choice.
// Never mutates the player's game directory on disk.
export function applyLoginTarget(files, selected) {
  if (!selected) return files;
  if (!validHost(selected.ip) || !validPort(selected.port)) throw Error('Invalid selected server.');
  const out = new Map();
  for (const [cfgName, buf] of files) {
    const text = buf.toString('latin1');
    const cleaned = stripLoginServerKeys(text);
    out.set(cfgName, cleaned === text ? buf : Buffer.from(cleaned, 'latin1'));
  }
  const baseLogin = out.has('login.cfg') ? out.get('login.cfg').toString('latin1') : '';
  const sep = baseLogin.length > 0 && !baseLogin.endsWith('\n') ? '\n' : '';
  const loginBlock =
    `[ClientGame]\nloginServerAddress0=${selected.ip}\nloginServerPort0=${selected.port}\n` +
    `loginServerAddress=${selected.ip}\nloginServerPort=${selected.port}\n`;
  const loginBuf = Buffer.from(baseLogin + sep + loginBlock, 'latin1');
  if (loginBuf.length > MAX_CFG) throw Error('login.cfg exceeds MAX_CFG.');
  out.set('login.cfg', loginBuf);
  if (out.has('client.cfg')) {
    const clientText = out.get('client.cfg').toString('latin1');
    const clientBuf = Buffer.from(moveIncludeLoginCfgToEnd(clientText), 'latin1');
    if (clientBuf.length > MAX_CFG) throw Error('client.cfg exceeds MAX_CFG.');
    out.set('client.cfg', clientBuf);
  } else {
    out.set('client.cfg', Buffer.from('.include "login.cfg"\n', 'latin1'));
  }
  return out;
}

// appDir: trusted operator directory. game: GameFiles (status() -> {ready, folder, edition}).
export function createNativeApp({ appDir, game, hdStream = null, hdWhilePlaying = false, optionRows = null, hdSettings = null, entry = 'SwgClient.mjs', present = DEFAULT_NATIVE_PRESENT, pins, udpStats, coverage, artworkUrl, artworkFetch, udpAllow = [], archiveIdSecret, resolveHost = dnsLookup, perfDir, selectedServer = null, relayAllow = null, onBlockedResolve = null, hdPacks = null, followGame = false, hdLibrary = null, editionButton = false } = {}) {
  if (!appDir) return null;
  // followGame: the client gets what the player's own settings files name, as the native client does (source; hd adds
  // the packs). Historical leaves out the server archives, which this client does not start without.
  const plainEdition = followGame ? 'source' : 'historical';
  const folderOf = state => state?.ready && typeof state.folder === 'string' && state.folder;
  const editionOf = state => heldEdition ?? (hdUse && !hdWhilePlaying || bothUse || state?.edition === 'hd' && !hdNone ? 'hd' : plainEdition);
  // The HD edition's game folder, for the HD pack page; null when none is chosen.
  const hdFolder = async () => {
    const state = await game.status();
    return state?.ready && state.edition === 'hd' && typeof state.folder === 'string' && state.folder ? state.folder : null;
  };
  // Frame records from ?perf=1 pages, kept in a private local folder only.
  let servedBuild = null;
  const perfLog = perfDir ? createPerfLog({ dir: perfDir, build: () => servedBuild }) : null;
  // Stable ids (see archiveIdMinter) plus retired catalogs' entries, so a running
  // client keeps reading after another tab switches edition or folder, or after a rebuild.
  const mint = archiveIdMinter(archiveIdSecret);
  const retired = new Map();
  const RETIRED_MAX = 16384;
  let warmed = null;
  const retire = old => {
    if (!old?.lookup) return;
    for (const [id, record] of old.lookup) {
      retired.delete(id);
      retired.set(id, record);
      if (retired.size > RETIRED_MAX) retired.delete(retired.keys().next().value);
    }
  };
  // The relay's operator allow-list, mirrored to the page as SWG_UDP_ALLOW for the shim.
  const allowList = Object.freeze(parseRelayAllowList(udpAllow));
  // GET /native/resolve?name= backs the page's SWG_UDP_RESOLVE hook. It returns only
  // addresses the relay would accept (the relay re-checks every datagram's address, never the
  // name, so a rebinding answer cannot widen the policy). Bounded name and rate: not an open
  // DNS oracle.
  const baseRelayAccepts = relayPolicy(allowList);
  const relayAccepts = typeof relayAllow === 'function' ? relayAllow : baseRelayAccepts;
  const readSelected = () => {
    const sel = typeof selectedServer === 'function' ? selectedServer() : null;
    if (!sel || !validHost(sel.ip) || !validPort(sel.port)) return null;
    const connectionIp = typeof sel.connectionIp === 'string' && validHost(sel.connectionIp) ? sel.connectionIp : null;
    return { host: sel.host, ip: sel.ip, port: sel.port, connectionIp };
  };
  const effectiveUdpAllow = sel => (sel
    ? [sel.ip + '/32', ...(sel.connectionIp ? [sel.connectionIp + '/32'] : [])]
    : allowList);
  const selectedKey = sel => (sel ? `${sel.ip}:${sel.port}:${sel.connectionIp ?? ''}` : '');
  const resolveBucket = { tokens: RESOLVE_BURST, at: 0 };
  let resolveInFlight = 0;
  // HD packs on demand (lib/hd-stream.js): mounted above the player's own archives. The game
  // folder is only read; a file is offered to the client once it is complete and checked.
  const hdRows = (hdStream?.packs ?? []).map((p, i) => ({ pack: i, name: p.name, bytes: p.bytes, priority: p.priority, files: p.files.length,
    id: hash('hd-stream\0' + p.name + '\0' + hash(p.checks)).slice(0, 32) }));
  // What this start of the game mounts. Without some files a pack has another table, so another id (the page caches by id);
  // older ids stay readable for a game that is still running.
  let hdSeen = hdRows;
  // With HD on demand, HD packs are never required; one that indices.json lists is used from the player's folder or HD library.
  const mountable = (list, ...folders) => (hdUse && hdRows.length ? list.filter(r => r.role !== 'hd' || folders.some(folder => folder && lstatSync(join(folder, r.name), { throwIfNoEntry: false }))) : list);
  // First release: the whole set is downloaded in the background and used from the next start, once it is complete and
  // checked. hdWhilePlaying (files used as they arrive) mixes original models with HD textures of the same name; only
  // tests set it until the client swaps whole objects.
  let hdStopped = false, hdUse = hdWhilePlaying;
  let heldEdition;   // the running game keeps the edition it started with when the choice changes
  let bothUse = false, beginClassic = false;   // editionButton: complete HD files are always mounted, and the game is told what to show first
  let hdNone = false;   // HD was chosen earlier, but the player's packs cannot be used where they are and the download is not complete
  // The player's own HD packs are used where they are only when indices.json lists them and all are there (the model packs
  // are optional). Otherwise the download takes the files it can use from them.
  const hdFolders = folder => { let library = null; try { library = hdLibrary?.() ?? null; } catch {} return [folder, library].filter(Boolean); };
  const ownHd = folder => {
    const pins = (rows ?? []).filter(r => r.role === 'hd' && !isGeometryRow(r)), at = hdFolders(folder);
    return pins.length > 0 && pins.every(r => at.some(dir => lstatSync(join(dir, r.name), { throwIfNoEntry: false })));
  };
  const hdHere = folder => hdFolders(folder).flatMap(dir => { try { return readdirSync(dir).filter(n => /^akilleez_hd_.*\.tre$/i.test(n)).sort().map(n => join(dir, n)); } catch { return []; } });
  const hdFetch = folder => { hdStream.prepare?.(folder); if (hdStream.progress().state !== 'downloading') hdStream.start('full', hdHere(folder)); };
  // Before each start: use the downloaded set if it was chosen and is complete, otherwise go on downloading it.
  async function hdAtStart() {
    heldEdition = undefined; bothUse = beginClassic = false;
    const state = editionButton && followGame ? await game.status() : null;
    if (state && folderOf(state) && ownHd(folderOf(state))) { bothUse = true; beginClassic = state.edition !== 'hd'; }
    if (!hdRows.length || hdWhilePlaying) return;
    const folder = folderOf(await game.status()), own = Boolean(folder && ownHd(folder)), chosen = Boolean(hdStream.choice()), use = Boolean(folder && (chosen || state) && !own);
    hdUse = use && hdStream.complete();
    if (state && hdUse) { bothUse = true; beginClassic = !chosen; }
    hdNone = followGame && !hdPacks && !own && !hdUse;
    if (hdUse) {
      hdSeen = hdStream.mount().flatMap((seen, i) => !seen ? [] : [{ ...hdRows[i], seen, bytes: seen.bytes, ...(seen.gone && { id: hash(hdRows[i].id + seen.gone).slice(0, 32) }) }]);
      for (const r of hdSeen) hdById.set(r.id, r);
      if (hdStream.leftOut()) hdStream.prepare?.(folder);   // the player may have repaired the game; used from a later start
    } else if (use && hdStream.choice() === 'on') hdFetch(folder);
  }
  // The game's options: hd is the choice, installed says whether the next start can use it.
  async function hdChoice() {
    const state = await game.status(), folder = folderOf(state), hd = state?.edition === 'hd';
    if (!folder) return null;
    if (ownHd(folder)) return { hd, installed: true, state: 'complete' };
    if (!hdRows.length || hdWhilePlaying) return { hd, installed: hd, state: hd ? 'complete' : 'none' };
    const chosen = Boolean(hdStream.choice()), now = hdStream.progress(), installed = now.state === 'complete';
    return { hd: chosen, installed, ...now, ...(!chosen && !installed && { state: 'none' }) };
  }
  // hd: true starts or continues the download (used from the start after it is complete), false ends it and keeps what
  // is there. paused stops or continues it without giving up the choice.
  async function chooseHd({ hd, paused }) {
    const state = await game.status(), folder = folderOf(state);
    if (!folder) return null;
    const select = async edition => {
      heldEdition ??= current?.edition;
      await game.selectEdition(edition);
      if (!folderOf(await game.status())) await game.reload?.();   // refused: back to the saved selection
    };
    if (hdRows.length && !hdWhilePlaying && !ownHd(folder)) {
      if (hd === true || paused === false && hdStream.choice()) {
        if (!hdStream.complete() && !hdStream.space().enoughSpace) return { ...await hdChoice(), refused: true, reasonCode: 'no_space' };
        hdStream.choice('on');
        if (!hdStream.complete()) hdFetch(folder);
      } else if (hd === false) {
        hdStream.choice(''); hdStream.stop();
        if (state.edition === 'hd') await select('historical');
      } else if (hdStream.choice() && !hdStream.complete()) { hdStream.choice('paused'); hdStream.stop(); }
      return hdChoice();
    }
    if (hd === undefined) return hdChoice();
    if (ownHd(folder)) await select(hd ? 'hd' : 'historical');
    else if (!hd && state.edition === 'hd') await select('historical');
    return hdChoice();
  }
  const hdById = new Map(hdRows.map(r => [r.id, r]));
  if (!['canvas', 'draw'].includes(present)) throw Error('Invalid SWG_NATIVE_PRESENT (canvas or draw).');
  const dir = realpathSync.native(appDir);
  const app = scanApp(dir);
  const feed = artworkUrl ? createArtworkFeed(dir, artworkUrl, artworkFetch) : null;
  if (typeof entry !== 'string' || !SAFE_ENTRY.test(entry) || entry.includes('..'))
    throw Error('Invalid native entry module.');
  if (!app.has(entry)) throw Error(`SWG_NATIVE_APP has no ${entry}. Choose the folder that contains the built client (SwgClient.mjs and SwgClient.wasm).`);
  let rows;
  if (pins !== undefined) rows = parsePins(pins);
  else {
    try { rows = loadPins(dir); }
    catch { throw Error('SWG_NATIVE_APP indices.json is invalid. ' +
      'Create it again with: npm run pins -- --stock-dir <game folder> --out-indices <native app folder>/indices.json'); }
  }
  let catalog, current, packet;
  let launchCache = null;
  let warmTask = null;
  let nextCatalogId = 0;
  let handlePool;
  let poolClosed = false;
  let cachedPort = null, cachedLocal = '', cachedOrigin = '', cachedHeaders = null, cachedCsp = '';
  let currentRawFolder = null;
  let lastProfileFolder = null, lastProfileEdition = null, lastProfileNamespace = '';
  const slabPool = [];
  const getHandlePool = () => {
    if (poolClosed) throw Error('archive handle pool is closed');
    return (handlePool ??= createArchiveHandlePool({ openFn: open, lstatFn: lstatSync, verifyPathOnRead: true, syncStat: true, allowLinks: followGame }));
  };
  function prewarmAppTags() {
    if (poolClosed || warmTask) return;
    const targets = [];
    const wasm = app.get('SwgClient.wasm');
    if (wasm) targets.push(wasm.path);
    const entryFile = app.get(entry);
    if (entryFile && entryFile.path !== wasm?.path) targets.push(entryFile.path);
    if (!targets.length) return;
    warmTask = (async () => {
      for (const file of targets) {
        if (poolClosed) return;
        let handle;
        try {
          const info = await lstat(file, { bigint: true });
          if (poolClosed || !info.isFile()) continue;
          const stamp = identity(info);
          const size = Number(info.size);
          if (!Number.isSafeInteger(size) || size < 0) continue;
          const hit = APP_TAGS.get(stamp);
          if ((hit && hit.size === size) || APP_TAG_INFLIGHT.get(stamp)?.size === size) continue;
          handle = await open(file, OPEN_READ);
          if (poolClosed) continue;
          if (identity(await handle.stat({ bigint: true })) !== stamp) continue;
          await appEntityTag(handle, stamp, size, () => poolClosed);
        } catch {
          // Best-effort pre-warm; real requests re-validate and report errors.
        } finally {
          await handle?.close().catch(() => {});
        }
      }
    })().finally(() => {
      warmTask = null;
    });
  }
  const setCatalog = next => {
    const prev = catalog;
    catalog = next;
    if (catalog && catalog.catalogId !== undefined) {
      catalog.readOpts = { catalogId: catalog.catalogId };
    }
    if (prev?.catalogId !== undefined && handlePool) {
      handlePool.releaseCatalog(prev.catalogId).catch(() => {});
    }
  };
  let width;
  // Match only the standard Emscripten launcher and its companion binary.
  // A custom launcher may load a completely different module.
  function hasMemory64() {
    const path = entry === 'SwgClient.mjs' && app.get('SwgClient.wasm')?.path;
    if (!path) return false;
    try {
      const info = lstatSync(path, { bigint: true });
      const stamp = identity(info);
      if (width?.stamp !== stamp) {
        const length = Number(info.size);
        const prefix = readHead(path, stamp, Math.min(length, WIDTH_PREFIX));
        width = { stamp, shared64: importsSharedMemory64(prefix, length) };
      }
      return width.shared64;
    } catch {
      // Width is optional. Failure to inspect the app must never promote it.
      return false;
    }
  }

  let savedHistorical = false;   // the player saved Historical; the page explains why the client differs
  function applySelectionState(state, resolveRealpath = true) {
    let folder = folderOf(state);
    const rawFolder = folder || null;
    if (folder && resolveRealpath) {
      try { folder = realpathSync.native(folder); } catch {}
    }
    const edition = editionOf(state);
    if (!folder || current?.folder !== folder || current.edition !== edition) {
      current = folder ? { folder, edition } : null;
      currentRawFolder = current ? rawFolder : null;
      retire(catalog);
      setCatalog(undefined);
      packet = undefined;
      launchCache = null;
    } else {
      currentRawFolder = rawFolder;
    }
    return current;
  }

  async function selection() {
    const state = await game.status();
    savedHistorical = plainEdition === 'source' && !hdUse && state?.edition !== 'hd' && state?.savedEdition === 'historical';
    return applySelectionState(state, true);
  }

  async function fastSelection() {
    const state = await game.status();
    const raw = folderOf(state);
    const edition = editionOf(state);
    if (current && raw && raw === currentRawFolder && edition === current.edition) {
      return current;
    }
    return applySelectionState(state, Boolean(raw));
  }

  function probeLaunchCfgStamps(folder, seeds) {
    const rootStat = lstatSync(folder, { bigint: true });
    if (!rootStat.isDirectory()) throw Error('selection changed');
    const stamps = new Array(seeds.length);
    for (let i = 0; i < seeds.length; i++) {
      const path = join(folder, seeds[i]);
      let info;
      try {
        info = lstatSync(path, { bigint: true });
      } catch (err) {
        stamps[i] = err?.code === 'ENOENT' ? '-' : 'x';
        continue;
      }
      if (info.isSymbolicLink() || !info.isFile() || info.size > BigInt(MAX_CFG)) {
        stamps[i] = 'x';
        continue;
      }
      let real;
      try { real = realpathSync.native(path); }
      catch (err) {
        stamps[i] = err?.code === 'ENOENT' ? '-' : 'x';
        continue;
      }
      stamps[i] = sameRealPath(path, real) ? identity(info) : 'x';
    }
    return stamps.join('\0');
  }

  // Read the current launch snapshot without advancing the active bootId.
  // Only opaque ids and the per-edition namespace leave the gateway, never the local path.
  async function readLaunch(chosen) {
    const hd = chosen.edition === 'hd';
    const selected = readSelected();
    const selKey = selectedKey(selected);
    const folder = realpathSync.native(chosen.folder);
    const own = followGame ? playerSettings(folder, folderNames(folder), hd ? HD_CFG_NAMES : []) : null;
    const seeds = hd ? HD_SEEDS : HISTORICAL_SEEDS;
    const memory64 = hasMemory64();
    const wasmStamp = memory64 ? width.stamp : null;
    // The HD graphics settings we ship, only with HD and only when the game folder has no remaster_gfx.cfg
    // (the player's own file always wins). The game folder is never written.
    const ownGfx = hd && !folderNames(folder).has('remaster_gfx.cfg') ? hdPacks?.settingsFor?.(folder) ?? hdSettings : null;
    const cfgStamps = () => own ? [...own.files].map(([name, data]) => name + ':' + hash(data)).join('\0') : probeLaunchCfgStamps(folder, seeds);
    const both = hd && bothUse ? Buffer.from('[EditionSwap]\n\tbutton=1\n\tbeginOriginal=' + (beginClassic ? 1 : 0) + '\n') : null;
    const cfgKey = cfgStamps() + '\0' + (ownGfx ? hash(ownGfx) : '-') + '\0' + (both ?? '');
    if (launchCache &&
        launchCache.folder === folder &&
        launchCache.edition === chosen.edition &&
        launchCache.selectedKey === selKey &&
        launchCache.wasmStamp === wasmStamp &&
        launchCache.memory64 === memory64 &&
        launchCache.cfgKey === cfgKey) {
      if (chosen !== await selection() || realpathSync.native(chosen.folder) !== folder ||
          selectedKey(readSelected()) !== selKey) throw Error('selection changed');
      return launchCache.snapshot;
    }
    let profileNamespace;
    if (folder === lastProfileFolder && chosen.edition === lastProfileEdition) {
      profileNamespace = lastProfileNamespace;
    } else {
      // With and without HD packs the game keeps the same settings, as an installed client does.
      profileNamespace = 'swg-v1-' + (chosen.edition === 'historical' ? 'historical' : 'hd') + '-' + hash(Buffer.from(folder)).slice(0, 12);
      lastProfileFolder = folder;
      lastProfileEdition = chosen.edition;
      lastProfileNamespace = profileNamespace;
    }
    const source = new Map();
    const sourceSha = new Map();
    const discovered = own ? { files: [], rejected: own.unstable ? [{ reason: 'changed' }] : [] } : discoverCfgIncludes(folder, {
      seeds,
      maxDepth: 0,
      maxFileBytes: MAX_CFG,
      maxTotalBytes: seeds.length * MAX_CFG,
      rejectHardlinks: false,
      includeBuffers: true,
    });
    for (const file of discovered.files) {
      source.set(file.relPath, file.buffer);
      sourceSha.set(file.relPath, file.sha256);
    }
    for (const [name, data] of own?.files ?? []) { source.set(name, data); sourceSha.set(name, hash(data)); }
    if (both) { source.set(EDITION_CFG, both); sourceSha.set(EDITION_CFG, hash(both)); }
    if (ownGfx) { const ours = settingsBelow(ownGfx, source); source.set('remaster_gfx.cfg', ours); sourceSha.set('remaster_gfx.cfg', hash(ours)); }
    const baseFiles = chosen.edition === 'historical' ? historicalFiles(source, rows) : source;
    const files = applyLoginTarget(baseFiles, selected);
    const udpAllowEntries = effectiveUdpAllow(selected);
    const cfgs = [...files.keys()];
    const args = [...(hd ? NATIVE_ARGS : NATIVE_ARGS_HISTORICAL)];
    if (both) args.splice(1, 0, '@' + EDITION_CFG);
    if (!hd && files.has('historical.cfg')) args.push('@historical.cfg');
    // Like the native launchers, HD passes only @custom.cfg
    // @remaster_gfx.cfg. nextgen.cfg is still staged and writable for the options page,
    // but it is not loaded into ConfigFile through the command line.
    const selPublic = selected ? { host: selected.ip, port: selected.port } : null;
    const fingerprint = hash(JSON.stringify([profileNamespace, args, wasmStamp,
      ...(selected ? [udpAllowEntries, selKey] : []),
      cfgs.map(k => {
        const buf = files.get(k);
        return [k, buf === source.get(k) ? sourceSha.get(k) : hash(buf)];
      })]));
    if (chosen !== await selection() || realpathSync.native(chosen.folder) !== folder ||
        selectedKey(readSelected()) !== selKey) throw Error('selection changed');
    const snapshot = { fingerprint, settings: own, files, args, cfgs, profileNamespace, memory64, wasmStamp, udpAllow: udpAllowEntries, selectedServer: selPublic };
    const stableRead = !discovered.rejected.some(r => r.reason === 'changed' || r.reason === 'io-error');
    let postCfgKey = null;
    if (stableRead) {
      try { postCfgKey = cfgStamps() + '\0' + (ownGfx ? hash(ownGfx) : '-') + '\0' + (both ?? ''); } catch {}
    }
    if (postCfgKey === cfgKey) {
      launchCache = { folder, edition: chosen.edition, selectedKey: selKey, wasmStamp, memory64, cfgKey, snapshot };
    } else {
      launchCache = null;
    }
    return snapshot;
  }

  // Keep reads for a single launch together, minting a new bootId only when the snapshot changes.
  async function startup(chosen, aborted) {
    const next = await readLaunch(chosen);
    if (aborted?.()) return null;
    if (chosen !== current) throw Error('selection changed');
    if (packet?.fingerprint !== next.fingerprint)
      packet = { ...next, bootId: randomBytes(16).toString('hex') };
    return packet;
  }

  // Public launch metadata shared by config.json and read-only status.json.
  async function launchConfig(local, { commit = true, aborted } = {}) {
    if (commit) await hdAtStart();
    const chosen = await selection();
    if (aborted?.()) return null;
    const udp = 'ws://' + local + '/udp';
    const archives = followGame || !!rows;
    if (!chosen) return { ready: false, edition: null, entry, present, cfgs: [], args: [], profileNamespace: null, udp, archives };
    const launch = commit ? await startup(chosen, aborted) : await readLaunch(chosen);
    if (!launch || aborted?.()) return null;
    const { cfgs, args, profileNamespace, bootId } = launch;
    return { ready: true, edition: chosen.edition, entry, present, cfgs, args, profileNamespace, udp, archives,
      ...(savedHistorical && { historicalNotUsed: true }), ...(args.includes('@' + EDITION_CFG) && beginClassic && { beginClassic: true }),
      ...(launch.udpAllow.length && { udpAllow: [...launch.udpAllow] }),
      ...(commit && launch.selectedServer && { selectedServer: launch.selectedServer }),
      ...(commit && { bootId }), ...(commit && launch.memory64 && { memory64: true }) };
  }

  async function currentCatalog() {
    let chosen;
    try { chosen = await selection(); } catch { return { error: 'selection' }; }
    if (!chosen) return { error: 'gameFiles' };
    if (!rows && !followGame) return { error: 'noCatalog' };
    const pinned = rows ?? [];
    if (chosen !== current) return { error: 'selection' };
    // A built HD pack that was deleted, replaced or newly listed since the catalog was made: make it again.
    const ownPacks = chosen.edition === 'hd' && hdPacks ? { dir: hdPacks.packDir, rows: hdPacks.registered() } : null;
    const packsMoved = () => {
      if (!ownPacks || !catalog) return false;
      const stamps = catalog.built?.stamps ?? [];
      if (stamps.length !== ownPacks.rows.length) return true;
      for (const [path, stamp] of stamps) {
        let now = '';
        try { const info = lstatSync(path, { bigint: true }); now = info.isFile() ? identity(info) : ''; } catch {}
        if (now !== stamp) return true;
      }
      return false;
    };
    let own = null;
    if (followGame) {
      try {
        const launch = packet ?? await readLaunch(chosen);
        const names = folderNames(chosen.folder);
        own = playerArchives(chosen.folder, names, launch.files, name => name.startsWith('akilleez_hd_') ||
          pinned.some(row => row.role === 'hd' && row.name === name));
        own.loose = looseFiles(chosen.folder, launch.files, own.rows);
        // A changed file makes a new list too.
        own.launch = hash(JSON.stringify([launch.fingerprint, [...own.rows, ...own.loose.files].map(row => [row.name, row.priority, identity(lstatSync(row.path, { bigint: true }))])]));
        own.settings = launch.settings;
      } catch { return { error: 'selection' }; }
      if (chosen !== current) return { error: 'selection' };
      if (own.missing.length) return { error: 'archives', missing: own.missing.slice(0, 20) };
      if (!own.rows.length) return { error: 'noMounts' };
    }
    // A new player: HD packs in the HD library folder, and no custom.cfg in the game folder to name them.
    let library = null;
    if (chosen.edition === 'hd' && typeof hdLibrary === 'function') { try { library = hdLibrary() ?? null; } catch {} }
    const mountAll = chosen.edition === 'hd' && !(own ? own.settings?.files.has('custom.cfg') : lstatSync(join(chosen.folder, 'custom.cfg'), { throwIfNoEntry: false }));
    let libraryReal = null;
    if (library) { try { libraryReal = realpathSync.native(library); } catch {} }
    if (!catalog || catalog.edition !== chosen.edition || (own && catalog.launch !== own.launch) || catalog.folder !== chosen.folder || packsMoved() ||
        (chosen.edition === 'hd' && (catalog.mountAll !== mountAll || (catalog.library ?? null) !== libraryReal))) {
      let built;
      const usable = mountable(pinned, chosen.folder, libraryReal);
      try { built = buildCatalog(chosen.folder, chosen.edition, usable, loadLoosePins(dir, chosen.edition), mint, ownPacks,
        own, { library: libraryReal, mountAll }, optionRows); }
      catch (cause) {
        let missing = [];
        try { missing = missingArchives(chosen.folder, chosen.edition, own ? usable.filter(row => row.role === 'hd') : usable); } catch {}
        if (!missing.length && typeof cause?.archive === 'string') return { error: 'damaged', missing: [cause.archive] };
        return { error: 'archives', ...(missing.length && { missing }) };
      }
      if (chosen !== current || built.edition !== chosen.edition) return { error: 'selection' };
      retire(catalog);
      setCatalog({ ...built, folder: chosen.folder, catalogId: ++nextCatalogId });
    }
    return { catalog };
  }

  // HD packs built from recipes (SWG_HD_RECIPES=1): a pack that passed its final check is added to the pack
  // folder's list; the next game start mounts it. The app's own indices.json is never changed.
  hdPacks?.attach?.({ rows: () => rows ?? [], reload: () => {
    retire(catalog);
    setCatalog(undefined);
    packet = undefined;
    launchCache = null;
  } });
  const nativeRoute = async function nativeRoute(req, res, signal) {
    const rawUrl = req.url ?? '';
    const qIdx = rawUrl.indexOf('?');
    const path = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
    if (path !== '/native' && !path.startsWith(PREFIX)) return false;
    const aborted = () => Boolean(signal?.aborted || res.destroyed);
    const port = req.socket?.localPort;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      if (!res.destroyed) res.destroy?.();
      return true;
    }
    if (port !== cachedPort) {
      cachedLocal = '127.0.0.1:' + port;
      cachedOrigin = 'http://' + cachedLocal;
      cachedHeaders = nativeHeaders(port);
      cachedCsp = cachedHeaders['Content-Security-Policy'];
      cachedPort = port;
    }
    if (aborted()) return true;
    const local = cachedLocal;
    const headers = cachedHeaders;
    const send = (status, body = '', type = 'text/plain; charset=utf-8', extra = {}) => {
      if (aborted() || res.headersSent || res.writableEnded) return true;
      const closeUnread = status >= 400 && !req.complete &&
        (req.headers['transfer-encoding'] !== undefined ||
         (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0'));
      const data = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
      res.writeHead(status, {
        ...headers,
        ...(closeUnread && { Connection: 'close' }),
        'Content-Type': type,
        'Content-Length': data.length,
        ...extra,
      });
      res.end(data);
      return true;
    };
    const json = (status, data) => send(status, data, 'application/json');
    const site = req.headers['sec-fetch-site'];
    const isPage = path === PREFIX;
    if (req.socket?.remoteAddress !== '127.0.0.1' || req.socket?.localAddress !== '127.0.0.1') return json(403, { error: 'origin' });
    const dupFlags = scanDuplicateHeaders(req);
    if (dupFlags & 1) return json(400, { error: 'invalid' });
    if (req.headers.host !== local ||
        (req.headers.origin !== undefined && req.headers.origin !== cachedOrigin) ||
        (site !== undefined && site !== 'same-origin' && !(isPage && site === 'none'))) return json(403, { error: 'origin' });
    if (path === PREFIX + 'perf') {
      if (!perfLog) return json(404, { error: 'missing' });
      if (req.method !== 'POST') return send(405, { error: 'method' }, 'application/json', { Allow: 'POST' });
      if (String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') return json(415, { error: 'type' });
      const body = await readJsonBody(req);
      if (aborted()) return true;
      if (body === undefined) return json(400, { error: 'invalid' });
      try {
        const [status, data] = await perfLog.write(body);
        return status === 204 ? send(204, '') : json(status, data);
      } catch { return json(500, { error: 'write' }); }
    }
    if (hdPacks && (path === PREFIX + 'hd-packs/start' || path === PREFIX + 'hd-packs/pause')) {
      if (req.method !== 'POST') return send(405, { error: 'method' }, 'application/json', { Allow: 'POST' });
      if (req.headers['x-swg-hd'] !== '1') return json(403, { error: 'origin' });
      const folder = await hdFolder().catch(() => null);
      if (aborted()) return true;
      if (!folder) return json(409, { error: 'selection' });
      return json(200, path.endsWith('start') ? hdPacks.start(folder) : hdPacks.pause(folder));
    }
    if (path === PREFIX + 'hd-choice.json' && typeof game.selectEdition === 'function') {
      if (!['GET', 'POST'].includes(req.method)) return send(405, { error: 'method' }, 'application/json', { Allow: 'GET, POST' });
      try {
        let ask;
        if (req.method === 'POST') {
          if (req.headers['x-swg-hd'] !== '1') return json(403, { error: 'origin' });
          ask = await readJsonBody(req);
          if (aborted()) return true;
          const keys = Object.keys(ask ?? {});
          if (keys.length !== 1 || !['hd', 'paused'].includes(keys[0]) || typeof ask[keys[0]] !== 'boolean') return json(400, { error: 'invalid' });
        }
        const { refused, ...now } = (ask ? await chooseHd(ask) : await hdChoice()) ?? {};
        if (aborted()) return true;
        return now.state ? json(refused || typeof ask?.hd === 'boolean' && now.hd !== ask.hd ? 409 : 200, now) : json(409, { error: 'selection' });
      } catch { return json(500, { error: 'selection' }); }
    }
    if (hdStream && hdWhilePlaying && path.startsWith(PREFIX + 'hd/')) {
      const what = path.slice(PREFIX.length + 3), post = { start: 1, stop: 1, files: 1 }[what];
      if (post && req.method !== 'POST') return send(405, { error: 'method' }, 'application/json', { Allow: 'POST' });
      if (post) {
        if (req.headers['x-swg-hd'] !== '1') return json(403, { error: 'origin' });
        if (what === 'stop') { hdStopped = true; return json(200, hdStream.stop()); }
        const body = await readJsonBody(req);
        if (aborted()) return true;
        if (what === 'start') {
          if (!['stream', 'full'].includes(body?.mode)) return json(400, { error: 'invalid' });
          hdStopped = false; return json(200, hdStream.start(body.mode));
        }
        if (!Array.isArray(body) || body.length > 8192) return json(400, { error: 'invalid' });
        const state = hdStream.want(body);
        const { serial, more, files } = hdStream.completed(Number(new URLSearchParams(rawUrl.slice(qIdx + 1)).get('since')), 8192);
        return json(200, { serial, more, files, state });
      }
      if (req.method === 'GET') {
        if (what === 'state') return json(200, hdStream.state());
        if (what === 'size') return json(200, hdStream.size());
        if (what === 'completed') {
          const { serial, more, names } = hdStream.completed(Number(new URLSearchParams(rawUrl.slice(qIdx + 1)).get('since')));
          return json(200, { serial, more, names });
        }
      }
      return json(404, { error: 'missing' });
    }
    if (req.method !== 'GET') return send(405, { error: 'method' }, 'application/json', { Allow: 'GET' });
    if (dupFlags & 2) return json(400, { error: 'invalid' });
    if (path === '/native') return send(308, '', 'text/plain', { Location: PREFIX });
    if (isPage) {
      if (aborted()) return true;
      let page, file = 'native/index.html';
      if (hdPacks && new URLSearchParams(qIdx === -1 ? '' : rawUrl.slice(qIdx + 1)).get('hd') !== 'later') {
        const folder = await hdFolder().catch(() => null);
        if (aborted()) return true;
        if (folder && hdPacks.needed(folder)) file = 'hd-packs/index.html';
      }
      try { page = await readConfinedFile(PUBLIC_DIR, file); }
      catch { return json(404, { error: 'missing' }); }
      if (aborted()) return true;
      send(200, page, 'text/html; charset=utf-8');
      prewarmAppTags();
      return true;
    }
    const name = path.slice(PREFIX.length);
    if (hdPacks && name === 'hd-packs.json') {
      const folder = await hdFolder().catch(() => null);
      if (aborted()) return true;
      return folder ? json(200, hdPacks.status(folder)) : json(409, { error: 'selection' });
    }
    if (OWN.has(name) || (hdPacks && HD_OWN.has(name))) {
      if (aborted()) return true;
      const [file, type] = OWN.get(name) ?? HD_OWN.get(name);
      let data;
      try { data = await readConfinedFile(PUBLIC_DIR, file); }
      catch { return json(404, { error: 'missing' }); }
      return send(200, data, type);
    }
    if (NOTICE_FILES.has(name)) {
      if (aborted()) return true;
      let data;
      try {
        data = await readConfinedFile(dir, name);
      } catch (err) {
        if (err?.code !== 'ENOENT') return json(404, { error: 'missing' });
        if (aborted()) return true;
        try { data = await readConfinedFile(REPO_ROOT_DIR, name); }
        catch { return json(404, { error: 'missing' }); }
      }
      return send(200, data, 'text/plain; charset=utf-8');
    }
    if (name === 'config.json' || name === 'status.json') {
      const isStatus = name === 'status.json';
      const probeId = !isStatus ? req.headers['x-swg-boot'] : undefined;
      if (aborted()) return true;
      let info;
      try {
        if (probeId !== undefined) {
          const chosen = await selection();
          if (aborted()) return true;
          if (!chosen) {
            info = { ready: false, edition: null, profileNamespace: null };
          } else {
            const snap = await readLaunch(chosen);
            if (aborted()) return true;
            const matched = Boolean(packet && packet.bootId === probeId && packet.fingerprint === snap.fingerprint);
            const { cfgs, args, profileNamespace } = snap;
            info = {
              ready: true,
              edition: chosen.edition,
              entry,
              present,
              cfgs,
              args,
              profileNamespace,
              udp: 'ws://' + local + '/udp',
              archives: followGame || !!rows,
              ...(snap.udpAllow.length && { udpAllow: [...snap.udpAllow] }),
              ...(matched && snap.selectedServer && { selectedServer: snap.selectedServer }),
              ...(matched && { bootId: packet.bootId }),
              ...(matched && snap.memory64 && { memory64: true }),
            };
          }
        } else {
          info = await launchConfig(local, { commit: !isStatus, aborted });
        }
      } catch { return json(409, { error: 'selection' }); }
      if (aborted() || !info) return true;
      if (isStatus) {
        const { ready, edition, cfgs, args, profileNamespace, archives, udp } = info;
        return json(200, { ready, edition, entry, present, cfgs, args, profileNamespace, archivesConfigured: archives, udp });
      }
      if (!info.ready) return json(200, { ready: false, edition: null, profileNamespace: null });
      return json(200, info);
    }
    if (name === 'udp-stats.json') return json(200, readUdpStats(udpStats));
    if (name === 'resolve') {
      const query = (req.url ?? '').slice(path.length);
      let params;
      try { params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : ''); } catch { return json(400, { error: 'invalid' }); }
      const host = params.getAll('name');
      if (host.length !== 1 || [...params.keys()].length !== 1 || !validResolveName(host[0])) return json(400, { error: 'invalid' });
      const now = performance.now();
      resolveBucket.tokens = Math.min(RESOLVE_BURST, resolveBucket.tokens + (now - resolveBucket.at) / RESOLVE_REFILL_MS);
      resolveBucket.at = now;
      if (resolveBucket.tokens < 1 || resolveInFlight >= RESOLVE_MAX_IN_FLIGHT) return json(429, { error: 'busy' });
      resolveBucket.tokens -= 1;
      const sel = readSelected();
      const normHost = host[0].toLowerCase().replace(/\.$/, '');
      if (sel && typeof sel.host === 'string' && normHost === sel.host.toLowerCase().replace(/\.$/, '')) {
        if (!relayAccepts(sel.ip)) return json(404, { error: 'unresolved' });
        return json(200, [sel.ip]);
      }
      resolveInFlight += 1;
      let found;
      try {
        let timer;
        const pending = Promise.resolve(resolveHost(normHost, { family: 4, all: true }));
        pending.catch(() => {});
        found = await Promise.race([
          pending,
          new Promise((_, bad) => { timer = setTimeout(() => bad(Error('timeout')), RESOLVE_TIMEOUT_MS); timer.unref?.(); }),
        ]).finally(() => clearTimeout(timer));
      } catch { return json(404, { error: 'unresolved' }); }
      finally { resolveInFlight -= 1; }
      const list = Array.isArray(found)
        ? found.filter(a => a && (a.family === undefined || a.family === 4)).map(a => a.address)
        : [];
      const ok = [...new Set(list.filter(ip => relayAccepts(ip)))].slice(0, RESOLVE_MAX);
      if (!ok.length) {
        const curSel = readSelected();
        if (curSel && typeof onBlockedResolve === 'function') {
          const blockedIp = list.find(ip => typeof ip === 'string' && validHost(ip));
          if (blockedIp) { try { onBlockedResolve(blockedIp); } catch {} }
        }
        return json(404, { error: 'unresolved' });
      }
      return json(200, ok);
    }
    if (app.has(name)) {
      if (aborted()) return true;
      const { path: file, type } = app.get(name);
      let info, handle;
      try {
        info = await lstat(file, { bigint: true });
        if (!info.isFile()) return json(404, { error: 'missing' });
        if (aborted()) return true;
        handle = await open(file, OPEN_READ);
        if (identity(await handle.stat({ bigint: true })) !== identity(info)) {
          await handle.close().catch(() => {});
          return json(409, { error: 'changed' });
        }
      } catch {
        await handle?.close().catch(() => {});
        return json(404, { error: 'missing' });
      }
      if (aborted() || res.headersSent || res.writableEnded) { await handle.close().catch(() => {}); return true; }
      const size = Number(info.size);
      let tag;
      try { tag = await appEntityTag(handle, identity(info), size); }
      catch { await handle.close().catch(() => {}); return json(409, { error: 'changed' }); }
      if (aborted() || res.headersSent || res.writableEnded) { await handle.close().catch(() => {}); return true; }
      if (name === 'SwgClient.wasm') servedBuild = tag.slice(1, 13);
      const cache = { 'Cache-Control': 'private, no-cache', ETag: tag };
      if (matchesEntityTag(req.headers['if-none-match'], tag)) {
        await handle.close().catch(() => {});
        if (aborted() || res.headersSent || res.writableEnded) return true;
        res.writeHead(304, { ...headers, ...cache });
        res.end();
        return true;
      }
      let stream;
      try {
        res.writeHead(200, { ...headers, ...cache, 'Content-Type': type, 'Content-Length': size });
        if (size === 0) { await handle.close().catch(() => {}); if (!res.destroyed && !res.writableEnded) res.end(); return true; }
        stream = handle.createReadStream({ start: 0, end: size - 1, autoClose: true });
      } catch (err) {
        await handle.close().catch(() => {});
        throw err;
      }
      const closeStream = () => { if (!stream.destroyed) stream.destroy(); };
      res.once('close', closeStream);
      pipeline(stream, res, err => {
        res.off('close', closeStream);
        closeStream();
        if (err && !res.destroyed) res.destroy();
      });
      return true;
    }
    // Optional and per launch. Never fall through to an operator-supplied
    // file under the same name, or promote a stock-only catalog to HD.
    if (name === 'terrain.cfg' || name === 'materials.cfg') {
      if (aborted()) return true;
      let chosen;
      try { chosen = await selection(); } catch { return json(409, { error: 'selection' }); }
      if (aborted()) return true;
      const launch = packet;
      if (!launch || launch.bootId !== req.headers['x-swg-boot']) return json(409, { error: 'selection' });
      const loaded = catalog;
      if (!launch.memory64 || chosen?.edition !== 'hd' || loaded?.edition !== 'hd' ||
          !Array.isArray(rows) || !rows.some(row => row.role === 'hd' && row.priority !== null)) return json(404, { error: 'unavailable' });
      try {
        const path = app.get('SwgClient.wasm').path;
        if (aborted()) return true;
        const info = await lstat(path, { bigint: true });
        if (aborted()) return true;
        const length = Number(info.size);
        check(identity(info) === launch.wasmStamp && Number.isSafeInteger(length));
        const bytes = Math.min(length, ENVIRONMENT_TAIL);
        // Concurrent requests for one launch share the bounded read.
        if (!launch.environment) {
          let pending;
          pending = readAt({ path, stamp: launch.wasmStamp }, length - bytes, bytes)
            .then(environmentProfiles)
            .catch(error => {
              if (launch.environment === pending) launch.environment = undefined;
              throw error;
            });
          launch.environment = pending;
        }
        const { terrain, materials } = await launch.environment;
        if (aborted()) return true;
        const preset = name === 'terrain.cfg' ? terrain : materials;
        if (chosen !== await selection() || launch !== packet || loaded !== catalog || catalog?.edition !== 'hd')
          return json(409, { error: 'selection' });
        if (!preset) return json(404, { error: 'unavailable' });
        return send(200, preset, 'text/plain; charset=utf-8', materials ? { 'X-SWG-Materials': '1' } : {});
      } catch { return json(409, { error: 'selection' }); }
    }
    if (name.startsWith('cfg/')) {
      const cfg = name.slice(4);
      if (cfg !== 'historical.cfg' && !CFG_NAMES.includes(cfg) && !packet?.files.has(cfg)) return json(404, { error: 'missing' });
      if (aborted()) return true;
      let chosen;
      try { chosen = await selection(); } catch { return json(409, { error: 'selection' }); }
      if (aborted()) return true;
      if (!chosen) return json(409, { error: 'gameFiles' });
      const id = req.headers['x-swg-boot'];
      let launch;
      try { launch = id === undefined ? await readLaunch(chosen) : packet; }
      catch { return json(409, { error: 'selection' }); }
      if (aborted()) return true;
      if (!launch || (id !== undefined && launch.bootId !== id)) return json(409, { error: 'selection' });
      const data = launch.files.get(cfg);
      if (!data) return json(404, { error: 'missing' });
      const range = parseRange(req.headers.range, data.length);
      if (!range) return send(416, '', 'text/plain', { 'Content-Range': 'bytes */' + data.length });
      const body = data.subarray(range.start, range.end + 1);
      return send(range.partial ? 206 : 200, body, 'text/plain; charset=utf-8', {
        'Accept-Ranges': 'bytes', ...(range.partial && { 'Content-Range': `bytes ${range.start}-${range.end}/${data.length}` }) });
    }
    if (path.startsWith(ARCHIVE)) {
      const binary = (status, body = EMPTY_BUFFER, extra = {}) => send(status, body, 'application/octet-stream', extra);
      if (req.headers['x-swg-archive'] !== 'range-v1') return binary(403);
      const id = path.slice(ARCHIVE.length);
      if (id === 'manifest') {
        if (req.headers.range !== undefined) return binary(416);
        const expected = req.headers['x-swg-boot'];
        if (expected !== undefined && expected !== packet?.bootId) return binary(409);
        if (aborted()) return true;
        const { catalog: current, error, missing } = await currentCatalog();
        if (aborted()) return true;
        if (error) return json(error === 'noCatalog' ? 503 : 409, { error, ...(missing && { missing }) });
        if (expected !== undefined && expected !== packet?.bootId) return binary(409);
        let manifest = current.manifest;
        const headers = {};
        // HD model packs: pack numbers only (never a path), so the page can say what is missing.
        if (current.geometry) {
          const nums = list => list.map(name => /_(\d\d)\.tre$/.exec(name)[1]).join(',');
          headers['X-SWG-HD-Models'] = current.geometry.state === 'complete' ? 'complete'
            : 'missing=' + nums(current.geometry.missing) + ';changed=' + nums(current.geometry.changed) + ';of=' + current.geometry.of;
        }
        // What differs from the usual game, for the page's messages (file names only, never a path).
        if (current.notes) headers['X-SWG-Game-Files'] = encodeURIComponent(JSON.stringify(current.notes));
        // Built HD packs that could not be used (pack names only, never a path); the game starts without them.
        if (current.built && (current.built.missing.length || current.built.changed.length))
          headers['X-SWG-HD-Built'] = 'missing=' + current.built.missing.join(',') + ';changed=' + current.built.changed.join(',');
        if (current.edition === 'hd' && packet?.memory64 && expected) {
          current.artwork ??= artworkReader(dir, current, { identity, readAt, validateLoose, feed });
          try {
            const update = await current.artwork();
            if (aborted()) return true;
            manifest = update.manifest;
            if (feed || update.count) {
              headers['X-SWG-Artwork'] = update.status;
              headers['X-SWG-Artwork-Count'] = String(update.count);
            }
          } catch { return json(409, { error: 'artwork' }); }
          try { await selection(); } catch { return binary(409); }
          if (aborted()) return true;
          if (current !== catalog || expected !== packet?.bootId) return binary(409);
        }
        if (coverage) res.once('finish', () => coverage.start(current, rows, manifest));
        if (hdUse && hdRows.length && current.edition === 'hd') {
          const m = JSON.parse(manifest), own = new Set(m.files.map(f => f.name)), chosenFolder = catalog.folder;
          for (const r of hdSeen) if (!m.files.some(f => f.name === r.name)) m.files.push({ name: r.name, id: r.id, bytes: r.bytes, priority: r.priority });
          // Numbers stay in step with the list; a pack from the player's folder is never held back.
          if (hdWhilePlaying) m.hd = hdRows.map(r => ({ name: own.has(r.name) ? 'own' + r.pack : r.name, files: r.files }));
          // The page adds a search entry for each pack that the player's settings do not name (hd_packs.cfg, read last).
          const named = [...(packet?.files.values() ?? [])].map(b => b.toString('latin1').toLowerCase()).join('\n'), mount = m.mount ?? [];
          const listed = new Set(mount.map(r => r.name));
          for (const r of hdSeen) if (!listed.has(r.name) && !named.includes('=' + r.name)) mount.push({ name: r.name, priority: r.priority });
          if (mount.length) { m.mount = mount; m.maxSearchPriority = 99; }
          if (hdWhilePlaying) hdStream.prepare?.(chosenFolder);
          if (hdWhilePlaying && !hdStopped && !hdStream.state().mode) hdStream.start('stream');   // the player chose HD: fetch what the game asks for
          manifest = Buffer.from(JSON.stringify(m));
        }
        return send(200, manifest, 'application/json', headers);
      }
      if (aborted()) return true;
      let chosen;
      try { chosen = await fastSelection(); } catch { return binary(409); }
      if (aborted()) return true;
      if (!chosen) return binary(409);
      const hdRow = hdWhilePlaying || hdStream?.complete() ? hdById.get(id) : undefined;
      if (hdRow) {
        if (!parseArchiveRangeInto(req.headers.range, rangeOut) || rangeOut[1] < rangeOut[0] || rangeOut[1] >= hdRow.bytes || rangeOut[1] - rangeOut[0] >= MAX_RANGE)
          return binary(416, undefined, { 'Content-Range': 'bytes */' + hdRow.bytes });
        const [from, to] = rangeOut;
        let got;
        try { got = await hdStream.read(hdRow.pack, from, to + 1, hdRow.seen); } catch { return binary(409); }
        if (aborted()) return true;
        const open = got.dirty.reduce((n, d, i) => n | (d ? 1 << i : 0), 0);
        return binary(206, got.bytes, { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${from}-${to}/${hdRow.bytes}`, 'X-SWG-Unfinished': open.toString(16) });
      }
      let entry = catalog?.lookup.get(id);
      let readCatalogId = entry ? catalog.catalogId : undefined;
      let readOpts = entry ? catalog.readOpts : undefined;
      if (!entry && ARCHIVE_ID_RE.test(id)) {
        entry = retired.get(id);
        // After a gateway restart nothing is built yet: with stable ids, build the selected
        // folder's catalogs once (both editions) so a running client's ids resolve again.
        if (!entry && mint !== randomId && rows && warmed !== chosen) {
          const resCat = await currentCatalog();
          if (!resCat.error && warmed !== chosen) {
            warmed = chosen;
            if (chosen === current) {
              const other = chosen.edition === 'hd' ? plainEdition : 'hd';
              try { retire(buildCatalog(chosen.folder, other, rows, loadLoosePins(dir, other), mint)); } catch {}
            }
          }
          entry = catalog?.lookup.get(id);
          readCatalogId = entry ? catalog.catalogId : undefined;
          readOpts = entry ? catalog.readOpts : undefined;
          if (!entry) entry = retired.get(id);
        }
      }
      if (!entry) return binary(404);
      const validRange = parseArchiveRangeInto(req.headers.range, rangeOut);
      const a = rangeOut[0], b = rangeOut[1];
      if (!validRange || b < a || b >= entry.length || b - a >= MAX_RANGE) return binary(416, undefined, { 'Content-Range': 'bytes */' + entry.length });
      if (aborted()) return true;
      if (entry.data) return binary(206, entry.data.subarray(a, b + 1), { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${entry.length}` });
      const readLen = b - a + 1;
      let slab = null;
      if (readLen >= ARCHIVE_SLAB_MIN && !poolClosed && res.socket) {
        slab = slabPool.length > 0 ? slabPool.pop() : Buffer.allocUnsafe(MAX_RANGE);
      }
      let slabReleased = false;
      const releaseSlab = () => {
        if (slabReleased || slab === null) return;
        slabReleased = true;
        res.off?.('close', releaseSlab);
        res.off?.('error', releaseSlab);
        const s = slab;
        slab = null;
        if (!poolClosed && slabPool.length < ARCHIVE_SLAB_POOL_MAX) {
          slabPool.push(s);
        }
      };
      let bytes;
      try {
        bytes = await getHandlePool().readAt(entry, a, readLen, slab ? { catalogId: readCatalogId, target: slab } : readOpts);
      } catch {
        releaseSlab();
        return binary(409);
      }
      if (aborted()) { releaseSlab(); return true; }
      // The bytes are valid whatever the current selection: readAt checked the file identity
      // before and after, and the id names exactly that file version.
      try {
        const post = await game.status();
        const postRaw = folderOf(post);
        const postEdition = editionOf(post);
        if (!postRaw) {
          if (!applySelectionState(post, false)) { releaseSlab(); return binary(409); }
        } else if (postRaw !== currentRawFolder || postEdition !== chosen.edition) {
          if (!applySelectionState(post, true)) { releaseSlab(); return binary(409); }
        }
      } catch { releaseSlab(); return binary(409); }
      if (coverage) res.once('finish', () => coverage.read(entry, a, b + 1));
      if (aborted() || res.headersSent || res.writableEnded) { releaseSlab(); return true; }
      try {
        if (slab) {
          res.once?.('close', releaseSlab);
          res.once?.('error', releaseSlab);
        }
        res.writeHead(206, {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'Content-Security-Policy': cachedCsp,
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Cache-Control': 'private, no-store',
          'Content-Type': 'application/octet-stream',
          'Content-Length': bytes.length,
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${a}-${b}/${entry.length}`,
        });
        if (slab) res.end(bytes, releaseSlab);
        else res.end(bytes);
      } catch (err) {
        releaseSlab();
        throw err;
      }
      return true;
    }
    return json(404, { error: 'missing' });
  };
  nativeRoute.invalidateSelection = () => {
    packet = undefined;
    launchCache = null;
  };
  nativeRoute.close = () => {
    poolClosed = true;
    slabPool.length = 0;
    launchCache = null;
    const closing = [];
    if (handlePool) closing.push(handlePool.closeAll());
    if (warmTask) closing.push(warmTask);
    return closing.length ? Promise.all(closing).then(() => undefined) : Promise.resolve();
  };
  return nativeRoute;
}

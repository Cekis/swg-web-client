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
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, constants, createReadStream, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync,
  realpathSync } from 'node:fs';
import { lstat, open, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const STOCK_CFG_NAMES = ['client.cfg', 'login.cfg', 'live.cfg', 'preload.cfg', 'options.cfg', 'user.cfg'];
export const HD_CFG_NAMES = ['custom.cfg', 'remaster_gfx.cfg', 'nextgen.cfg'];
export const CFG_NAMES = [...STOCK_CFG_NAMES, ...HD_CFG_NAMES];
export const NATIVE_ARGS_HISTORICAL = ['--'];
export const NATIVE_ARGS = ['--', '@custom.cfg', '@remaster_gfx.cfg'];
export const MAX_RANGE = 524288;
const MAX_CFG = 1024 * 1024;
const MAX_HEAD = 16 * 1024 * 1024;
const MAX_INDEX = 8 * 1024 * 1024;
const INT_MAX = 2147483647;
const PREFIX = '/native/';
const ARCHIVE = '/native/archive/';
const OWN = new Map([
  ['native-boot.mjs', ['native/boot.mjs', 'text/javascript']],
  ['native.css', ['native/native.css', 'text/css']],
]);
const APP_TYPES = { mjs: 'text/javascript', js: 'text/javascript', wasm: 'application/wasm' };
const hash = b => createHash('sha256').update(b).digest('hex');

export function nativeHeaders(port) {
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

// Pin rows as published with the native archive adapter (indices.json).
export function parsePins(text) {
  const rows = JSON.parse(text);
  if (!Array.isArray(rows) || !rows.length || rows.length > 512) throw Error('invalid archive pins');
  const names = new Set();
  for (const row of rows) {
    const ok = row && typeof row === 'object' && typeof row.name === 'string' &&
      /^[a-z0-9_][a-z0-9_.-]{0,90}\.(tre|toc)$/.test(row.name) && !row.name.includes('..') && !names.has(row.name) &&
      ['stock', 'source', 'hd'].includes(row.role) &&
      (row.priority === null || (Number.isInteger(row.priority) && row.priority >= 0 && row.priority <= 99)) &&
      Number.isInteger(row.bytes) && row.bytes >= 36 && row.bytes <= INT_MAX &&
      Number.isInteger(row.head) && row.head >= 1 && row.head <= row.bytes && row.head <= MAX_HEAD &&
      /^[0-9a-f]{64}$/.test(row.sha256) && (row.indexHash == null || /^[0-9a-f]{64}$/.test(row.indexHash));
    if (!ok) throw Error('invalid archive pin');
    names.add(row.name);
  }
  return rows;
}

const check = ok => { if (!ok) throw Error('required local archive is unavailable or changed'); };
const identity = stat => { check(stat.isFile()); return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':'); };

async function readAt({ path, stamp }, offset, bytes) {
  check(identity(await lstat(path, { bigint: true })) === stamp);
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    check(identity(await file.stat({ bigint: true })) === stamp);
    const buf = Buffer.allocUnsafe(bytes);
    for (let n = 0; n < bytes;) {
      const { bytesRead } = await file.read(buf, n, bytes - n, offset + n);
      check(bytesRead > 0); n += bytesRead;
    }
    check(identity(await file.stat({ bigint: true })) === stamp && identity(await lstat(path, { bigint: true })) === stamp);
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
const looseRootSizes = new Map([
  ['defaultLights.iff', 24],
  ['footstep_surface_map.json', 22926],
  ['pbr_materials.json', 27316],
  ['reverb_zones.json', 2733894],
]);
function validateLoose(rows, edition) {
  if (rows === undefined) return [];
  if (edition !== 'hd' || !Array.isArray(rows) || !rows.length || rows.length > 1024)
    throw Error('invalid loose file selection');
  let last = '', total = 0;
  for (const row of rows) {
    const { name, bytes } = row ?? {};
    if (typeof name !== 'string' || name.length >= 260 || name <= last || !Number.isInteger(bytes) ||
        (looseRootSizes.has(name) ? bytes !== looseRootSizes.get(name)
          : !looseTypes.some(type => type.test(name)) || bytes < 36 || bytes > 4194304) ||
        (total += bytes) > 33554432)
      throw Error('invalid loose file row');
    last = name;
  }
  return rows;
}
// This sidecar lives alongside indices.json in the trusted native app directory.
// Neither file is part of the browser's public app allowlist.
function loadLoosePins(dir, edition) {
  if (edition !== 'hd') return undefined;
  const path = join(dir, 'loose.json');
  let info;
  try { info = lstatSync(path, { bigint: true }); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  check(info.size > 0n && info.size <= 524288n && realpathSync.native(path) === path);
  const rows = JSON.parse(readHead(path, identity(info), Number(info.size)).toString('utf8'));
  return validateLoose(rows, edition);
}

function bindLoose(base, edition, pins, lookup) {
  const loose = [];
  for (const { name, bytes, sha256 } of validateLoose(pins, edition)) {
    check(typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256));
    const path = join(base, name);
    check(realpathSync.native(path) === path);
    const info = lstatSync(path, { bigint: true });
    check(Number(info.size) === bytes);
    const record = { path, stamp: identity(info), length: bytes };
    check(hash(readHead(path, record.stamp, bytes)) === sha256);
    const id = randomBytes(16).toString('hex');
    check(!lookup.has(id));
    loose.push({ name, id, bytes });
    lookup.set(id, record);
  }
  return loose;
}
// historical = stock rows; source adds the source rows; hd adds every row.
export function buildCatalog(folder, edition, rows, loosePins) {
  check(['historical', 'source', 'hd'].includes(edition));
  const base = realpathSync.native(folder), lookup = new Map(), files = [];
  for (const row of rows) {
    if ((row.role === 'source' && edition === 'historical') || (row.role === 'hd' && edition !== 'hd')) continue;
    const path = join(base, row.name);
    const info = lstatSync(path, { bigint: true });
    check(Number(info.size) === row.bytes && realpathSync.native(path) === path);
    const record = { path, stamp: identity(info), length: row.bytes };
    // Read only what the pin covers; the TOCs are pinned whole.
    const head = readHead(path, record.stamp, row.head);
    check(hash(head) === row.sha256);
    if (row.indexHash) {
      check(head.length >= 32);
      const offset = head.readUInt32LE(12), size = head.readUInt32LE(20) + head.readUInt32LE(28);
      check(offset + size <= row.bytes && size <= MAX_INDEX);
      check(hash(readHead(path, record.stamp, size, offset)) === row.indexHash);
    }
    const id = randomBytes(16).toString('hex');
    files.push({ name: row.name, id, bytes: row.bytes, priority: row.priority });
    lookup.set(id, record);
  }
  check(files.length);
  const loose = bindLoose(base, edition, loosePins, lookup);
  return { edition, files, lookup, manifest: Buffer.from(JSON.stringify({ version: 1, edition, files, ...(loose.length ? { loose } : {}) })) };
}

// Admission only: pinned headers and index blocks.
function readHead(path, stamp, bytes, offset = 0) {
  check(identity(lstatSync(path, { bigint: true })) === stamp);
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  const fstat = () => fstatSync(fd, { bigint: true });
  try {
    check(identity(fstat()) === stamp);
    const buf = Buffer.allocUnsafe(bytes);
    for (let n = 0; n < bytes;) {
      const got = readSync(fd, buf, n, bytes - n, offset + n);
      check(got > 0); n += got;
    }
    check(identity(fstat()) === stamp && identity(lstatSync(path, { bigint: true })) === stamp);
    return buf;
  } finally { closeSync(fd); }
}

// Range for small whole files (cfgs): bytes=a-b, bytes=a-, bytes=-n.
export function parseRange(header, length) {
  if (header == null) return { start: 0, end: length - 1, partial: false };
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
    if (!m || !entry.isFile() || OWN.has(entry.name)) continue;
    allowed.set(entry.name, { path: join(dir, entry.name), type: APP_TYPES[m[1]] });
  }
  return allowed;
}

// appDir: trusted operator directory. game: GameFiles (status() -> {ready, folder, edition}).
export function createNativeApp({ appDir, game, entry = 'SwgClient.mjs', present = 'canvas', pins } = {}) {
  if (!appDir) return null;
  if (!['canvas', 'draw'].includes(present)) throw Error('Invalid SWG_NATIVE_PRESENT (canvas or draw).');
  const dir = realpathSync.native(appDir);
  const app = scanApp(dir);
  if (!app.has(entry)) throw Error(`SWG_NATIVE_APP has no ${entry}.`);
  let rows;
  if (pins !== undefined) rows = parsePins(pins);
  else {
    try { rows = parsePins(readFileSync(join(dir, 'indices.json'), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw Error('SWG_NATIVE_APP indices.json is invalid.'); }
  }
  let catalog, catalogKey;

  async function selection() {
    const state = await game.status();
    if (!state?.ready || typeof state.folder !== 'string') return null;
    return { folder: state.folder, edition: state.edition === 'hd' ? 'hd' : 'historical' };
  }

  async function currentCatalog() {
    const chosen = await selection();
    if (!chosen) return { error: 'gameFiles' };
    if (!rows) return { error: 'noCatalog' };
    const key = chosen.folder + '\0' + chosen.edition;
    if (catalogKey !== key) {
      // A new install or edition gets new ids: the old module must be recreated.
      catalog = undefined; catalogKey = key;
      try { catalog = buildCatalog(chosen.folder, chosen.edition, rows, loadLoosePins(dir, chosen.edition)); }
      catch { catalogKey = undefined; return { error: 'archives' }; }
    }
    return { catalog };
  }

  return async function nativeRoute(req, res) {
    const path = req.url.split('?')[0];
    if (path !== '/native' && !path.startsWith(PREFIX)) return false;
    const port = req.socket.localPort;
    const local = '127.0.0.1:' + port;
    const headers = nativeHeaders(port);
    const send = (status, body = '', type = 'text/plain; charset=utf-8', extra = {}) => {
      const data = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
      res.writeHead(status, { ...headers, 'Content-Type': type, 'Content-Length': data.length, ...extra });
      res.end(data);
      return true;
    };
    const json = (status, data) => send(status, data, 'application/json');
    const site = req.headers['sec-fetch-site'];
    const isPage = path === PREFIX;
    if (req.socket.remoteAddress !== '127.0.0.1' || req.socket.localAddress !== '127.0.0.1' || req.headers.host !== local ||
        (req.headers.origin !== undefined && req.headers.origin !== 'http://' + local) ||
        (site !== undefined && site !== 'same-origin' && !(isPage && site === 'none'))) return json(403, { error: 'origin' });
    if (req.method !== 'GET') return json(405, { error: 'method' });
    if (path === '/native') return send(308, '', 'text/plain', { Location: PREFIX });
    if (isPage) {
      const page = await readFile(new URL('../public/native/index.html', import.meta.url));
      return send(200, page, 'text/html; charset=utf-8');
    }
    const name = path.slice(PREFIX.length);
    if (OWN.has(name)) {
      const [file, type] = OWN.get(name);
      return send(200, await readFile(new URL('../public/' + file, import.meta.url)), type);
    }
    if (name === 'config.json') {
      const chosen = await selection();
      const isHd = chosen?.edition === 'hd';
      const cfgs = [];
      let profileNamespace = null;
      if (chosen) {
        for (const cfg of (isHd ? CFG_NAMES : STOCK_CFG_NAMES)) {
          try { const s = await lstat(join(chosen.folder, cfg)); if (s.isFile() && s.size <= MAX_CFG) cfgs.push(cfg); } catch {}
        }
        try {
          profileNamespace = 'swg-v1-' + chosen.edition + '-' + hash(Buffer.from(realpathSync.native(chosen.folder))).slice(0, 12);
        } catch {}
      }
      return json(200, { ready: !!chosen, edition: chosen?.edition ?? null, entry, present, cfgs,
        args: isHd ? NATIVE_ARGS : NATIVE_ARGS_HISTORICAL,
        profileNamespace,
        udp: 'ws://' + local + '/udp', archives: !!rows });
    }
    if (app.has(name)) {
      const { path: file, type } = app.get(name);
      let info;
      try { info = await lstat(file); } catch { return json(404, { error: 'missing' }); }
      if (!info.isFile()) return json(404, { error: 'missing' });
      res.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': info.size });
      const stream = createReadStream(file, { flags: constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0), end: Math.max(0, info.size - 1) });
      stream.on('error', () => res.destroy());
      if (info.size === 0) { stream.destroy(); res.end(); } else stream.pipe(res);
      return true;
    }
    if (name.startsWith('cfg/')) {
      const cfg = name.slice(4);
      if (!CFG_NAMES.includes(cfg)) return json(404, { error: 'missing' });
      const chosen = await selection();
      if (!chosen) return json(409, { error: 'gameFiles' });
      if (chosen.edition !== 'hd' && HD_CFG_NAMES.includes(cfg)) return json(404, { error: 'missing' });
      let data;
      try {
        const file = join(chosen.folder, cfg);
        const info = await lstat(file);
        if (!info.isFile() || info.size > MAX_CFG) return json(404, { error: 'missing' });
        data = await readFile(file, { flag: constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) });
        if (data.length > MAX_CFG) return json(404, { error: 'missing' });
      } catch { return json(404, { error: 'missing' }); }
      const range = parseRange(req.headers.range, data.length);
      if (!range) return send(416, '', 'text/plain', { 'Content-Range': 'bytes */' + data.length });
      const body = data.subarray(range.start, range.end + 1);
      return send(range.partial ? 206 : 200, body, 'text/plain; charset=utf-8', {
        'Accept-Ranges': 'bytes', ...(range.partial && { 'Content-Range': `bytes ${range.start}-${range.end}/${data.length}` }) });
    }
    if (path.startsWith(ARCHIVE)) {
      const binary = (status, body = Buffer.alloc(0), extra = {}) => send(status, body, 'application/octet-stream', extra);
      if (req.headers['x-swg-archive'] !== 'range-v1') return binary(403);
      const id = path.slice(ARCHIVE.length);
      if (id === 'manifest') {
        if (req.headers.range) return binary(416);
        const { catalog: current, error } = await currentCatalog();
        if (error) return json(error === 'noCatalog' ? 503 : 409, { error });
        return send(200, current.manifest, 'application/json');
      }
      const entry = /^[0-9a-f]{32}$/.test(id) ? catalog?.lookup.get(id) : undefined;
      if (!entry) return binary(404);
      const m = /^bytes=(\d{1,10})-(\d{1,10})$/.exec(req.headers.range ?? '');
      const a = Number(m?.[1]), b = Number(m?.[2]);
      if (!m || b < a || b >= entry.length || b - a >= MAX_RANGE) return binary(416, undefined, { 'Content-Range': 'bytes */' + entry.length });
      let bytes;
      try { bytes = await readAt(entry, a, b - a + 1); } catch { return binary(409); }
      return binary(206, bytes, { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${entry.length}` });
    }
    return json(404, { error: 'missing' });
  };
}

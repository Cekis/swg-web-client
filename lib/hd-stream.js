// HD files on demand, for players who have only their own game. The client mounts the packs from the shipped file
// list; a file is used once it is complete and its checksum matches, until then the client shows the original.
// Files are kept in our own cache folder, one per checksum. The game folder is never written.
import { constants, mkdirSync, readdirSync, statSync, statfsSync, unlinkSync, utimesSync } from 'node:fs';
import { mkdir, open as openFile, rename, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { CHECK, PIECE, digest, readTable, withoutFiles } from './hd-index.js';

export const releaseBase = 'https://github.com/Akilleez-QA/swg-web-client/releases/download/';
const downloadHosts = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);
const reasons = {
  offline: 'The HD files could not be reached. The game continues with the original files and tries again.',
  disk_full: 'There is not enough free disk space for more HD files.',
  checksum: 'A downloaded HD file was damaged twice and is left out.',
  server_refused: 'The download server refused the HD files. The game continues with the original files.',
  cache_unwritable: 'The folder for HD files cannot be written.',
  no_space: 'There is not enough free disk space for the HD files: they need the missing size and 10 GB more.',
  local_files: 'Some HD files are made from your own game files, and that could not be finished. It is tried again at the next start.',
};
const GAP = 128 * 1024, SPAN = 8 * 1024 * 1024, SPARE = 2 ** 30, KEEP_FREE = 10e9, MAX_TABLE = 64 * 1024 * 1024, SMALL = 64 * 1024, KEPT = 64 * 1024 * 1024;
const sleep = (ms, signal) => new Promise(r => { const t = setTimeout(done, ms); function done() { signal?.removeEventListener('abort', done); clearTimeout(t); r(); } signal?.addEventListener('abort', done, { once: true }); });
const fail = code => Object.assign(Error(code), { code });

export function createHdStream({ index, cacheDir, recipeReady = () => {}, limit = 20e9, parallel = 4, base = releaseBase, fetcher = globalThis.fetch, trustedHosts = downloadHosts,
  allowHttp = false, retry = [1000, 3000, 10000, 30000], freeBytes = d => { const s = statfsSync(d, { bigint: true }); return Number(s.bavail * s.bsize); } }) {
  if (typeof cacheDir !== 'string' || !isAbsolute(cacheDir)) throw Error('The HD cache folder must be a full path.');
  // The pieces of a recipe are fetched like the files of a pack, but only for the full download, and the game never sees them.
  const real = index.packs.length, packs = [...index.packs, ...(index.recipes ?? []).map(r => {
    const files = Array.from({ length: Math.ceil(r.bytes / PIECE) }, (_, i) => ({ name: r.name, offset: i * PIECE, stored: Math.min(PIECE, r.bytes - i * PIECE) }));
    return { ...r, files, byPlace: files.map((_, i) => i), needs: new Map() };
  })];
  const key = (p, f) => p * 0x100000 + f, split = k => [k >>> 20, k & 0xfffff];
  const hex = (p, f) => packs[p].checks.toString('hex', f * CHECK, (f + 1) * CHECK);
  const pathOf = (p, f) => { const h = hex(p, f); return join(cacheDir, h.slice(0, 2), h); };
  const local = packs.map((p, i) => packs.some(r => r.builds === i));   // built here from the player's own files, never asked for
  const have = packs.map(p => new Uint8Array(p.files.length));   // complete on disk
  const ready = packs.map(p => new Uint8Array(p.files.length));  // and everything it needs is complete too
  const gone = packs.map(p => new Uint8Array(p.files.length));   // left out: its original in the player's game is used
  let goneOpen = 0, building = false;                            // left out and not ready; the local packs are being built
  const waiting = new Map();      // file -> files that need it
  const finished = [];            // ready files in the order they became ready
  const wanted = new Set(), busy = new Set(), bad = new Map(), links = new Map();
  const count = index.packs.reduce((n, p) => n + p.files.reduce((m, e) => m + (e.stored ? 1 : 0), 0), 0);
  const fullBytes = packs.reduce((n, p, i) => n + (local[i] ? 0 : p.files.reduce((m, e) => m + e.stored, 0)), 0);
  let left = fullBytes;           // still to download for the whole set
  let otherFiles = 0, otherBytes = 0;   // in the folder, but not named by this list
  let full = [], cacheBytes = 0, mode = null, code = '', bytesDone = 0, bytesTotal = 0, running = 0, abort = null, wake = null, tries = 0;
  const speed = [];               // [slot of 100 ms, bytes] of the last 5 seconds: short however small the pieces arrive
  function recent(bytes = 0) {
    const slot = Math.floor(Date.now() / 100);
    while (speed.length && (slot - speed[0][0] >= 50 || speed[0][0] > slot)) speed.shift();
    if (bytes) speed.at(-1)?.[0] === slot ? speed.at(-1)[1] += bytes : speed.push([slot, bytes]);
    return speed.reduce((n, x) => n + x[1], 0);
  }

  packs.forEach((p, i) => { for (const [f, list] of p.needs) for (const g of list) { const u = waiting.get(g); u ? u.push(key(i, f)) : waiting.set(g, [key(i, f)]); } });
  // A file is ready with everything it names, directly or further on. Cycles are possible, so walk the whole group.
  function settle(k) {
    const group = new Set([k]);
    for (const x of group) { const [p, f] = split(x); if (!have[p][f]) return; for (const g of packs[p].needs.get(f) ?? []) { const [q, h] = split(g); if (!ready[q][h]) group.add(g); } }
    for (const x of group) { const [p, f] = split(x); if (!ready[p][f]) { ready[p][f] = 1; finished.push(x); goneOpen -= gone[p][f]; } }
    for (const x of group) for (const u of waiting.get(x) ?? []) { const [p, f] = split(u); if (!ready[p][f]) settle(u); }
  }
  const whole = p => packs[p].files.every((e, f) => !e.stored || have[p][f]);
  function open() {
    mkdirSync(cacheDir, { recursive: true });
    const seen = new Map(), bytesOf = new Map();
    packs.forEach((p, i) => p.files.forEach((e, f) => { if (e.stored) { const h = hex(i, f); bytesOf.set(h, e.stored); const l = seen.get(h); l ? l.push(key(i, f)) : seen.set(h, [key(i, f)]); } }));
    const found = []; otherFiles = otherBytes = 0;
    for (const d of readdirSync(cacheDir)) if (/^[0-9a-f]{2}$/.test(d)) for (const n of readdirSync(join(cacheDir, d))) {
      const at = join(cacheDir, d, n);
      const name = /^([0-9a-f]{32})(\.(\d+\.)?part)?$/.exec(n); if (!name) continue;
      // Not in this list: the download of another version of the client. It is never deleted here, only counted.
      if (!bytesOf.has(name[1])) { otherFiles++; try { otherBytes += statSync(at).size; } catch {} continue; }
      if (name[2]) { unlinkSync(at); continue; }
      const s = statSync(at); found.push({ n, at, size: s.size, used: s.mtimeMs });
    }
    // Trimmed only here, before a client runs: a ready file must stay ready while one does.
    let total = found.reduce((n, x) => n + x.size, 0);
    found.sort((a, b) => a.used - b.used);
    for (const x of found) {
      const known = bytesOf.get(x.n) === x.size;
      if (known && total <= limit) { for (const k of seen.get(x.n)) { const [p, f] = split(k); have[p][f] = 1; } cacheBytes += x.size; } else { unlinkSync(x.at); total -= x.size; }
    }
    // A pack that is built needs its recipe no more.
    for (let i = real; i < packs.length; i++) if (whole(packs[i].builds)) { dropFiles(i).catch(() => {}); have[i].fill(1); }
    left = fullBytes;
    packs.forEach((p, i) => have[i].forEach((v, f) => { if (v && !local[i]) left -= p.files[f].stored; if (v && i < real && !ready[i][f]) settle(key(i, f)); }));
  }
  // Deletes the pieces of recipe p on disk. They still count as downloaded.
  async function dropFiles(p) {
    const held = packs[p].files.map((e, f) => have[p][f] ? [pathOf(p, f), e.stored] : null).filter(Boolean);
    for (const [path, n] of held) try { await unlink(path); cacheBytes -= n; } catch {}
  }
  try { open(); } catch { code = 'cache_unwritable'; }

  function addWanted(k) {
    for (const stack = [k]; stack.length;) {
      const x = stack.pop(), [p, f] = split(x), e = packs[p]?.files[f];
      if (!e?.stored || ready[p][f] || wanted.has(x) || (bad.get(x) ?? 0) > 1) continue;
      if (!have[p][f] && !local[p]) { wanted.add(x); bytesTotal += e.stored; }
      for (const g of packs[p].needs.get(f) ?? []) stack.push(g);
    }
  }
  function want(list) { for (const k of list) if (Number.isInteger(k) && k >= 0 && k < real * 0x100000) addWanted(k); if (mode) pump(); return state(); }

  // Relief maps that nothing waits for come after colour: they are most of the bytes and the least visible part.
  const later = k => { const [p, f] = split(k); return !waiting.has(k) && /_(?:n|cn|w2n)\.dds$/i.test(packs[p].files[f].name); };
  // The oldest request first, together with wanted neighbours in the same pack.
  function next() {
    let first, relief;
    for (const k of wanted) if (!busy.has(k)) { if (later(k)) relief ??= k; else { first = k; break; } }
    first ??= relief;
    if (first === undefined && mode === 'full') {
      while (full.length && first === undefined) { const k = full.pop(), [p, f] = split(k); if (!have[p][f] && !busy.has(k) && (bad.get(k) ?? 0) < 2) { addWanted(k); if (wanted.has(k)) first = k; } }
    }
    if (first === undefined) return null;
    const [p, f] = split(first), { files, byPlace } = packs[p], at = packs[p].rank ??= new Map(byPlace.map((x, i) => [x, i]));
    const free = i => { const k = key(p, i); return !busy.has(k) && (wanted.has(k) || (mode === 'full' && !have[p][i] && (bad.get(k) ?? 0) < 2)); };
    const list = [f]; let from = files[f].offset, to = from + files[f].stored;
    for (const step of [1, -1]) for (let i = at.get(f) + step; i >= 0 && i < byPlace.length; i += step) {
      const e = files[byPlace[i]], end = e.offset + e.stored, gap = step > 0 ? e.offset - to : from - end;
      if (gap > GAP || Math.max(to, end) - Math.min(from, e.offset) > SPAN) break;
      if (!free(byPlace[i]) || (first !== relief && mode !== 'full' && later(key(p, byPlace[i])))) continue;
      if (!wanted.has(key(p, byPlace[i]))) addWanted(key(p, byPlace[i]));
      list.push(byPlace[i]); from = Math.min(from, e.offset); to = Math.max(to, end);
    }
    return { p, list, from, to };
  }
  async function address(p, signal) {
    const old = links.get(p);
    if (old) return old;
    let url = new URL((packs[p].tag ?? index.tag) + '/' + packs[p].name, base);
    const range = { redirect: 'manual', signal, credentials: 'omit', headers: { 'Accept-Encoding': 'identity', Range: 'bytes=0-35' } };
    for (let hop = 0; hop < 6; hop++) {
      if (!(url.protocol === 'https:' || allowHttp) || !trustedHosts.has(url.hostname) || url.username || url.password) throw fail('server_refused');
      const r = await fetcher(url.href, range);
      if (![301, 302, 303, 307, 308].includes(r.status)) {
        const head = r.status === 206 ? Buffer.from(await r.arrayBuffer()) : (await r.body?.cancel(), null);
        if (!head) throw fail(r.status === 429 || r.status >= 500 ? 'offline' : 'server_refused');
        if (!head.equals(packs[p].head)) throw fail('server_refused');
        links.set(p, url.href); return url.href;
      }
      await r.body?.cancel(); url = new URL(r.headers.get('location') ?? '', url);
    }
    throw fail('server_refused');
  }
  async function fetchSpan({ p, from, to }, signal) {
    for (let again = 0; ; again++) {
      const url = await address(p, signal);
      const r = await fetcher(url, { redirect: 'manual', signal, credentials: 'omit', headers: { 'Accept-Encoding': 'identity', Range: `bytes=${from}-${to - 1}` } });
      // A signed address runs out: ask for a new one once.
      if ((r.status === 403 || r.status === 401 || r.status === 404 || (r.status >= 300 && r.status < 400)) && !again) { await r.body?.cancel(); links.delete(p); continue; }
      if (r.status !== 206 || r.headers.get('content-range') !== `bytes ${from}-${to - 1}/${packs[p].bytes}`) {
        await r.body?.cancel();
        const wait = Number(r.headers.get('retry-after'));
        throw Object.assign(fail(r.status === 429 || r.status >= 500 ? 'offline' : 'server_refused'), { wait: wait > 0 && wait <= 3600 ? wait * 1000 : 0 });
      }
      const data = Buffer.allocUnsafe(to - from); let n = 0;
      for await (const c of r.body) { if (n + c.length > data.length) throw fail('server_refused'); data.set(c, n); n += c.length; recent(c.length); }
      if (n !== data.length) throw fail('offline');
      return data;
    }
  }
  // One file at a time and never on the main thread: that one carries the running game's network traffic, and a busy
  // disk can hold a write for seconds. A file counts only after its rename.
  let stores = Promise.resolve(), parts = 0;
  const store = (p, f, bytes) => stores = stores.catch(() => {}).then(async () => {
    const at = pathOf(p, f), part = at + '.' + ++parts + '.part';
    await mkdir(join(at, '..'), { recursive: true });
    await writeFile(part, bytes); await rename(part, at);
  });
  async function work(job, signal) {
    const data = await fetchSpan(job, signal), { files, checks } = packs[job.p];
    let used = 0;
    for (const f of job.list) {
      if (signal.aborted) return;   // stopped: the rest is fetched again
      const e = files[f], k = key(job.p, f), bytes = data.subarray(e.offset - job.from, e.offset - job.from + e.stored);
      if (!digest(bytes).equals(checks.subarray(f * CHECK, (f + 1) * CHECK))) {
        bad.set(k, (bad.get(k) ?? 0) + 1); links.delete(job.p);
        if (bad.get(k) > 1) { wanted.delete(k); bytesTotal -= e.stored; code = 'checksum'; }
        continue;
      }
      if (cacheBytes + e.stored > limit || freeBytes(cacheDir) < SPARE + e.stored) throw fail('disk_full');
      try { await store(job.p, f, bytes); } catch (x) { throw fail(x?.code === 'ENOSPC' ? 'disk_full' : 'cache_unwritable'); }
      cacheBytes += e.stored; used += e.stored; wanted.delete(k); have[job.p][f] = 1; bytesDone += e.stored; left -= e.stored;
      if (job.p < real) settle(k); else if (whole(job.p)) recipeReady(packs[packs[job.p].builds].name);
    }
    if (used && code !== 'checksum') code = '';
    tries = 0;
  }
  function pump() {
    while (!reusing && mode && !abort.signal.aborted && running < parallel) {
      const job = next();
      if (!job) return;
      running++; for (const f of job.list) busy.add(key(job.p, f));
      const { signal } = abort;
      work(job, signal).catch(async error => {
        if (signal.aborted) return;
        code = ['disk_full', 'cache_unwritable', 'server_refused'].includes(error?.code) ? error.code : 'offline';
        // Full or refused: stop asking. Everything complete stays in use.
        if (code !== 'offline') { mode = null; abort.abort(); return; }
        await sleep(error?.wait || retry[Math.min(tries++, retry.length - 1)], signal);
      }).finally(() => { running--; for (const f of job.list) busy.delete(key(job.p, f)); pump(); if (!running) wake?.(); });
    }
  }
  // Files of HD packs that are already on this computer are copied instead of downloaded: found by name, used only if the
  // checksum is the one in the list. Each pack is read once per run of the server.
  let reusing = null; const reused = new Set();
  async function reuse(path, signal) {
    const file = await openFile(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const { size } = await file.stat(), head = Buffer.alloc(36); if (!await fill(file, head, 0, 36, 0)) return;
      const tableBytes = head.readUInt32LE(20) + head.readUInt32LE(28); if (tableBytes > MAX_TABLE) return;
      const table = Buffer.alloc(tableBytes); if (!await fill(file, table, 0, tableBytes, head.readUInt32LE(12))) return;
      const open = new Map();
      for (let p = 0; p < real; p++) for (const [f, e] of packs[p].files.entries()) if (e.stored && !have[p][f]) { const l = open.get(e.name); l ? l.push(key(p, f)) : open.set(e.name, [key(p, f)]); }
      for (const e of readTable(head, table, size).files) for (const k of open.get(e.name) ?? []) {
        const [p, f] = split(k); if (packs[p].files[f].stored !== e.stored || have[p][f]) continue;
        if (signal.aborted) return;
        const b = Buffer.alloc(e.stored);
        if (!await fill(file, b, 0, b.length, e.offset) || !digest(b).equals(packs[p].checks.subarray(f * CHECK, (f + 1) * CHECK))) continue;
        if (cacheBytes + b.length > limit || freeBytes(cacheDir) < SPARE + b.length) throw fail('disk_full');
        await store(p, f, b);
        if (!have[p][f]) { have[p][f] = 1; cacheBytes += b.length; if (!local[p]) left -= b.length; settle(k); }
      }
      // A pack that is whole now needs no recipe.
      for (let i = real; i < packs.length; i++) if (whole(packs[i].builds) && !whole(i)) { packs[i].files.forEach((e, f) => { if (!have[i][f]) left -= e.stored; }); await dropFiles(i); have[i].fill(1); }
      reused.add(path);
    } finally { await file.close(); }
  }
  function reuseAll(from) {
    if (from.every(p => reused.has(p))) return;
    const { signal } = abort, before = reusing, mine = reusing = (async () => {
      await before;
      for (const path of from) if (!signal.aborted && !reused.has(path)) try { await reuse(path, signal); } catch { reused.add(path); }   // cannot be read: downloaded instead
      if (reusing === mine) { reusing = null; pump(); if (!running) wake?.(); }
    })();
  }
  // from: full names of HD packs on this computer, for a full start.
  function start(which = 'stream', from = []) {
    if (!['stream', 'full'].includes(which)) throw Error('Use stream or full.');
    if (code === 'cache_unwritable') { code = ''; try { open(); } catch { code = 'cache_unwritable'; return state(); } }
    mode = which; code = ''; tries = 0;
    if (!abort || abort.signal.aborted) abort = new AbortController();
    if (which === 'full') {
      bad.clear();   // the player, or the next start, tries damaged files again
      // Too little space is said at once instead of after an hour of downloading.
      if (!space().enoughSpace) { mode = null; code = 'disk_full'; abort.abort(); return state(); }
    }
    if (which === 'full') { full = []; for (let i = packs.length - 1; i >= 0; i--) for (let j = packs[i].byPlace.length - 1; j >= 0; j--) if (!have[i][packs[i].byPlace[j]]) full.push(key(i, packs[i].byPlace[j])); }
    if (which === 'full') reuseAll(from);
    pump(); return state();
  }
  function stop() { mode = null; abort?.abort(); return state(); }
  function state() {
    const any = finished.length > 0, active = mode && (reusing || running || wanted.size || full.length);
    return { state: code && !(code === 'checksum') ? 'error' : active ? 'fetching' : any ? 'ready' : 'none', mode, ...(code && { reasonCode: code, reason: reasons[code] }),
      bytesDone, bytesTotal, filesDone: finished.length, filesWaiting: wanted.size, bytesPerSecond: Math.round(recent() / 5),
      cacheBytes, cacheLimit: limit, packVersion: index.tag, serial: finished.length };
  }
  // What the packs built from downloaded recipes will still take. Recipes and packs are here side by side for a while.
  const toBuild = () => packs.slice(real).reduce((n, r) => n + packs[r.builds].files.reduce((m, e, f) => m + (have[r.builds][f] || gone[r.builds][f] ? 0 : e.stored), 0), 0);
  // The whole set needs what is still missing and 10 GB more.
  function space() {
    let free = null; try { free = freeBytes(cacheDir); } catch {}
    const more = left + toBuild();
    return { freeBytes: free, bytesLeft: left, enoughSpace: !more || (free !== null && free >= more + KEEP_FREE && cacheBytes + more <= limit) };
  }
  function size() {
    let free = null; try { free = freeBytes(cacheDir); } catch {}
    return { fullBytes, fullLeft: left, freeBytes: free, cacheBytes, cacheLimit: limit, otherFiles, otherBytes };
  }
  function completed(since = 0, max = 500) {
    const at = Number.isInteger(since) && since >= 0 ? Math.min(since, finished.length) : 0, list = finished.slice(at, at + max);
    return { serial: at + list.length, more: at + list.length < finished.length, files: list, names: list.map(k => { const [p, f] = split(k); return packs[p].files[f].name; }) };
  }
  async function fill(file, b, at, n, from) {
    for (let done = 0; done < n;) { const { bytesRead } = await file.read(b, at + done, n - done, from + done); if (!bytesRead) return false; done += bytesRead; }
    return true;
  }
  // A pack that was built on this computer: every file is checked against the list like a downloaded one.
  // Returns how many of its files are in place.
  async function addLocal(name, path) {
    const p = packs.findIndex((x, i) => local[i] && x.name === name); if (p < 0) throw Error('Not a local HD pack.');
    const file = await openFile(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      for (const [f, e] of packs[p].files.entries()) {
        if (!e.stored || have[p][f]) continue;
        const b = Buffer.alloc(e.stored);
        if (!await fill(file, b, 0, b.length, e.offset) || !digest(b).equals(packs[p].checks.subarray(f * CHECK, (f + 1) * CHECK))) continue;
        await store(p, f, b);
        if (!have[p][f]) { cacheBytes += b.length; have[p][f] = 1; settle(key(p, f)); }
      }
    } finally { await file.close(); }
    return packs[p].files.reduce((n, e, f) => n + have[p][f], 0);
  }
  // The downloaded recipe of a pack: its pieces in order, or null while some are missing. recipeUsed deletes them.
  const recipeOf = name => packs.findIndex((p, i) => i >= real && packs[p.builds].name === name);
  const recipePieces = name => { const p = recipeOf(name); return p < 0 || !whole(p) ? null : packs[p].files.map((e, f) => pathOf(p, f)); };
  const recipeUsed = name => { const p = recipeOf(name); return p < 0 ? Promise.resolve() : dropFiles(p); };
  const localMissing = name => { const p = packs.findIndex(x => x.name === name); return packs[p].files.reduce((n, e, f) => n + (e.stored && !have[p][f] ? 1 : 0), 0); };
  // Small files stay in memory: the client asks for their blocks again and again, and opening each file every time
  // took most of the loading time. Files are named by their content, so a kept one never goes stale.
  const kept = new Map(); let keptBytes = 0;
  async function smallFile(p, f, n) {
    const k = hex(p, f); let b = kept.get(k);
    if (b) { kept.delete(k); kept.set(k, b); return b; }
    const file = await openFile(pathOf(p, f), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try { b = Buffer.alloc(n); if (!await fill(file, b, 0, n, 0)) throw Error('HD cache file is short'); } finally { await file.close(); }
    if (!kept.has(k)) { kept.set(k, b); keptBytes += n; }
    for (const [old, x] of kept) { if (keptBytes <= KEPT) break; kept.delete(old); keptBytes -= x.length; }
    return b;
  }
  // One range of a pack as the client reads it: list and ready files are real, the rest is zero. `whole` names the
  // first and last 64 KiB block that contain nothing unfinished; the client may keep only those.
  async function read(p, from, to, seen = packs[p]) {
    const pack = packs[p], out = Buffer.alloc(to - from), B = 65536, dirty = new Uint8Array(Math.floor((to - 1) / B) - Math.floor(from / B) + 1), small = [];
    const put = (src, at) => { const a = Math.max(from, at), b = Math.min(to, at + src.length); if (a < b) src.copy(out, a - from, a - at, b - at); };
    put(seen.head, 0); put(seen.table, pack.tocAt);
    let lo = 0, hi = pack.byPlace.length;
    while (lo < hi) { const m = (lo + hi) >> 1, e = pack.files[pack.byPlace[m]]; e.offset + e.stored <= from ? lo = m + 1 : hi = m; }
    for (let i = lo; i < pack.byPlace.length; i++) {
      const f = pack.byPlace[i], e = pack.files[f]; if (e.offset >= to) break;
      const a = Math.max(from, e.offset), b = Math.min(to, e.offset + e.stored);
      if (ready[p][f] && e.stored <= SMALL) small.push([f, e]);
      else if (ready[p][f]) {
        const file = await openFile(pathOf(p, f), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        try { if (!await fill(file, out, a - from, b - a, a - e.offset)) throw Error('HD cache file is short'); } finally { await file.close(); }
      } else for (let q = Math.floor(a / B); q <= Math.floor((b - 1) / B); q++) dirty[q - Math.floor(from / B)] = 1;
    }
    // Several at once: one block of the shader pack holds almost 300 files.
    for (let i = 0; i < small.length; i += 32) await Promise.all(small.slice(i, i + 32).map(async ([f, e]) => put(await smallFile(p, f, e.stored), e.offset)));
    return { bytes: out, dirty };
  }
  // Files that cannot be made from the player's game are left out, with every HD file that needs one of them, and with
  // files that nothing else in the packs uses: the game shows its original there, not an HD file with a hole in it.
  // names: the local packs that were built as far as the player's game allows.
  function leaveOut(names) {
    const out = new Set(); goneOpen = 0;
    packs.forEach((p, i) => { gone[i].fill(0); if (local[i] && names.has(p.name)) p.files.forEach((e, f) => { if (e.stored && !have[i][f]) out.add(key(i, f)); }); });
    for (const k of out) {
      for (const u of waiting.get(k) ?? []) out.add(u);
      const [p, f] = split(k); for (const g of packs[p].needs.get(f) ?? []) if (waiting.get(g).every(u => out.has(u))) out.add(g);
    }
    for (const k of out) { const [p, f] = split(k); gone[p][f] = 1; if (packs[p].files[f].stored && !ready[p][f]) goneOpen++; }
    return out.size;
  }
  const leftOut = () => gone.reduce((n, g) => g.reduce((m, x) => m + x, n), 0);
  // The packs as one start of the game sees them. They stay like this for that run, whatever is built meanwhile.
  const mount = () => index.packs.map((p, i) => {
    if (!gone[i].includes(1)) return p;
    const seen = withoutFiles(p, gone[i]); return seen && { ...seen, gone: digest(gone[i]).toString('hex') };
  });
  // The whole set is here: every file complete and checked, with everything it names, except what is left out.
  const complete = () => !left && finished.length + goneOpen === count && code !== 'cache_unwritable';
  // The player's view of the full download: downloading, paused (with the reason) or complete.
  function progress() {
    const s = state(), done = complete(), why = !done && !left && !building && !s.reasonCode ? 'local_files' : s.reasonCode === 'disk_full' ? 'no_space' : s.reasonCode;
    const state_ = done ? 'complete' : mode === 'full' && (s.state === 'fetching' || code === 'offline' || building && !s.reasonCode) ? 'downloading' : 'paused';
    return { state: state_, leftOut: leftOut(), bytesDone: fullBytes - left, bytesTotal: fullBytes, bytesPerSecond: s.bytesPerSecond, ...space(), ...(!done && why && { reasonCode: why, reason: reasons[why] }) };
  }
  // Used files stay longest when the cache is trimmed at the next start.
  function touch() { const t = new Date(); for (const k of finished) { const [p, f] = split(k); try { utimesSync(pathOf(p, f), t, t); } catch {} } }
  return { state, size, start, stop, want, completed, complete, progress, space, addLocal, localMissing, recipePieces, recipeUsed, leaveOut, leftOut, mount, building: on => { building = on; }, read, touch, packs: index.packs, isReady: (p, f) => ready[p][f] === 1, idle: () => running || reusing ? new Promise(r => { wake = r; }) : Promise.resolve() };
}

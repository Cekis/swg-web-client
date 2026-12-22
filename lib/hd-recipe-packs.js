// HD packs built on the player's computer from our recipes and their own game files (SWG_HD_RECIPES=1 only).
// The gateway shows what is missing before the game starts. Nothing is downloaded until the player presses
// Start, and only recipe files named in the pinned catalog, from our release address, are fetched; each one is
// checked against its pinned SHA-256 before it is used. Packs are built by lib/hd-recipe.js into our own pack folder
// (never the player's game installation, which is only read), and a pack that passed its final check is added to
// that folder's list of built packs (registered.json). The native gateway mounts the listed packs from there.
import { constants, closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync, realpathSync, renameSync, statfsSync,
  unlinkSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { buildFromRecipe, partialNote } from './hd-recipe.js';
import { parsePins } from './native-app.js';

export const releaseBase = 'https://github.com/Akilleez-QA/swg-web-client/releases/download/';
// GitHub answers a release download with a redirect to its own download hosts.
const downloadHosts = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);
const spare = 2 ** 30;
const packName = /^akilleez_hd_[a-z0-9_]{1,48}\.tre$/;
const recipeFile = /^akilleez_hd_[a-z0-9_]{1,48}\.recipe$/;
const tagName = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// A new player's graphics settings (remaster_gfx.cfg), a release file like the recipes. It is kept in our pack folder
// and given to the game from there; a player who already has a remaster_gfx.cfg in the game folder keeps theirs.
export const settingsName = 'remaster_gfx.cfg';
const settingsMax = 65536;
const hex64 = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const size = v => Number.isSafeInteger(v) && v > 0 && v < 2 ** 31;

// Refuses a catalog that is not exactly what this version understands.
export function checkCatalog(catalog) {
  const ok = catalog && typeof catalog === 'object' && typeof catalog.tag === 'string' && tagName.test(catalog.tag) &&
    Array.isArray(catalog.packs) && catalog.packs.length > 0 && catalog.packs.length <= 64 &&
    catalog.packs.every(p => p && typeof p.name === 'string' && packName.test(p.name) && size(p.bytes) && hex64(p.sha256) &&
      Number.isInteger(p.priority) && p.priority >= 0 && p.priority <= 99 &&
      p.recipe && typeof p.recipe.name === 'string' && recipeFile.test(p.recipe.name) && size(p.recipe.bytes) && hex64(p.recipe.sha256)) &&
    new Set(catalog.packs.map(p => p.name)).size === catalog.packs.length &&
    new Set(catalog.packs.map(p => p.priority)).size === catalog.packs.length &&
    new Set(catalog.packs.map(p => p.recipe.name)).size === catalog.packs.length &&
    (catalog.settings === undefined || (catalog.settings && catalog.settings.name === settingsName &&
      size(catalog.settings.bytes) && catalog.settings.bytes <= settingsMax && hex64(catalog.settings.sha256)));
  if (!ok) throw Error('The HD pack catalog is not valid.');
  return catalog;
}

const sizeOf = path => {
  try { const st = lstatSync(path); return st.isFile() && st.nlink === 1 ? st.size : -1; } catch { return -1; }
};
const gib = n => (n / 2 ** 30).toFixed(n >= 10 * 2 ** 30 ? 0 : 1) + ' GB';
const mib = n => (n >= 2 ** 30 ? gib(n) : Math.max(1, Math.round(n / 2 ** 20)) + ' MB');
const plainSpace = (need, free) => 'There is not enough free disk space: the HD packs need ' + gib(need) +
  ' (including 1 GB spare) and ' + gib(Math.max(0, free)) + ' is free. Free up space, then press Start again.';

function hashFile(path) {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const digest = createHash('sha256'), buffer = Buffer.allocUnsafe(4 * 1024 * 1024), total = fstatSync(fd).size;
    for (let at = 0; at < total;) {
      const n = readSync(fd, buffer, 0, Math.min(buffer.length, total - at), at);
      if (!n) break;
      digest.update(buffer.subarray(0, n)); at += n;
    }
    return digest.digest('hex');
  } finally { closeSync(fd); }
}

class Paused extends Error {}

// The native client's pin row for a built pack: header and index digests, exactly as tools/generate-native-pins.mjs
// pins an HD archive, with the mount priority the release gives the pack.
export function pinRow(path, name, priority) {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const st = fstatSync(fd), take = (at, n) => {
      const b = Buffer.allocUnsafe(n);
      for (let p = 0; p < n;) { const k = readSync(fd, b, p, n - p, at + p); if (!k) throw Error('short'); p += k; }
      return b;
    };
    if (!st.isFile() || st.size < 36 || st.size > 2 ** 31 - 1) throw Error('size');
    const head = take(0, 36);
    if (head.toString('latin1', 0, 8) !== 'EERT5000') throw Error('magic');
    const at = head.readUInt32LE(12), n = head.readUInt32LE(20) + head.readUInt32LE(28);
    if (at < 36 || n <= 0 || n > 8 * 1024 * 1024 || at + n > st.size) throw Error('index');
    const sha = b => createHash('sha256').update(b).digest('hex');
    return { name, role: 'hd', priority, bytes: st.size, head: 36, sha256: sha(head), indexHash: sha(take(at, n)) };
  } finally { closeSync(fd); }
}

// The list of built packs that passed their final check, kept in the pack folder: native pin rows (role hd).
export const registeredFile = 'registered.json';
export function registeredRows(dir) {
  try {
    const rows = JSON.parse(readFileText(join(dir, registeredFile)));
    if (Array.isArray(rows) && !rows.length) return [];
    parsePins(JSON.stringify(rows));
    if (rows.every(r => r.role === 'hd' && packName.test(r.name) && Number.isInteger(r.priority))) return rows;
  } catch {}
  return [];
}

// Adds or replaces a built pack's row in the pack folder's list. Refuses a mount priority that another archive
// (the native app's own list, appRows, or another built pack) already has under a different name, since then the
// game could pick the wrong copy of a file both contain. A built pack with the name of an installed pack replaces
// that one at the same priority.
export function registerPin(dir, name, priority, appRows = []) {
  const plain = text => Object.assign(Error('register'), { plain: text });
  const rows = registeredRows(dir);
  const clash = [...appRows, ...rows].find(r => r.name !== name && r.priority === priority);
  if (clash) throw plain('mount priority ' + priority + ' is already used by ' + clash.name);
  const same = appRows.find(r => r.name === name);
  if (same && same.priority !== priority) throw plain(name + ' is installed at mount priority ' + same.priority + ', not ' + priority);
  const row = pinRow(join(dir, name), name, priority);
  const next = rows.some(r => r.name === name) ? rows.map(r => (r.name === name ? row : r)) : [...rows, row];
  parsePins(JSON.stringify(next));
  const file = join(dir, registeredFile), text = Buffer.from(JSON.stringify(next, null, 2) + '\n'), temp = file + '.tmp';
  const fd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0), 0o644);
  try { for (let at = 0; at < text.length;) at += writeSync(fd, text, at, text.length - at, at); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temp, file);
  return row;
}

// True when `inner` is `outer` or lies inside it (both resolved through links where they exist).
export function insideFolder(inner, outer) {
  const real = path => { try { return realpathSync.native(path); } catch { return resolve(path); } };
  const rel = relative(real(outer), real(inner));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}
function readFileText(path) {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > 524288) throw Error('size');
    const b = Buffer.allocUnsafe(st.size);
    for (let p = 0; p < b.length;) { const k = readSync(fd, b, p, b.length - p, p); if (!k) throw Error('short'); p += k; }
    return b.toString('utf8');
  } finally { closeSync(fd); }
}

// catalog: pinned packs, each with the mount priority the release gives it; workDir: where recipes are downloaded;
// packDir: where packs are built and listed. Both are our own folders; neither may be inside the game installation.
export function createHdPacks({ catalog, workDir, packDir, fetcher = globalThis.fetch,
  freeBytes = dir => { const s = statfsSync(dir, { bigint: true }); return Number(s.bavail * s.bsize); },
  build = buildFromRecipe, register } = {}) {
  checkCatalog(catalog);
  if (typeof workDir !== 'string' || !isAbsolute(workDir)) throw Error('The HD pack work folder must be a full path.');
  if (typeof packDir !== 'string' || !isAbsolute(packDir)) throw Error('The HD pack folder must be a full path.');
  const verified = new Map(); // pack path -> "size:mtime" of a file whose SHA-256 matched
  let job = null; // { folder, pack, phase, done, total, abort }
  let paused = false, message = '', problem = '';
  const notes = []; // plain notes about packs built without some files
  const live = new Map(); // pack name -> { phase, done, total }
  // The native gateway attaches its own archive list and a reload, so a registered pack is in the next game start.
  let attached = null;
  register ??= async ({ name, priority }) => {
    registerPin(packDir, name, priority, attached?.rows?.() ?? []);
    attached?.reload?.();
  };

  const packState = (folder, p) => {
    const target = join(packDir, p.name);
    const have = sizeOf(target);
    if (have === p.bytes) return { state: 'ready' };
    const note = have >= 0 && partialNote(target);
    if (note) return { state: 'partial', skipped: note.skipped };
    if (have >= 0) return { state: 'other' };
    if (sizeOf(target + '.part') >= 0) return { state: 'interrupted' };
    return { state: 'missing' };
  };
  // Settings: 'yours' when the game folder has its own remaster_gfx.cfg (that one is used, unchanged, and ours is not
  // fetched), 'ready' when our verified copy is in the pack folder, 'missing' otherwise; null without settings.
  const settings = catalog.settings ? { name: settingsName, recipe: catalog.settings } : null;
  const settingsCopy = () => {
    try {
      const bytes = Buffer.from(readFileText(join(packDir, settingsName)), 'utf8');
      return bytes.length === settings.recipe.bytes && createHash('sha256').update(bytes).digest('hex') === settings.recipe.sha256 ? bytes : null;
    } catch { return null; }
  };
  const settingsState = folder => !settings ? null : sizeOf(join(folder, settingsName)) >= 0 ? 'yours' : settingsCopy() ? 'ready' : 'missing';
  // The settings the game is given from our folder: only a verified copy, and only when the game folder has none.
  const settingsFor = folder => (settingsState(folder) === 'ready' ? settingsCopy() : null);
  const recipeHave = p => {
    const full = sizeOf(join(workDir, p.recipe.name));
    if (full === p.recipe.bytes) return full;
    return Math.max(0, Math.min(p.recipe.bytes, sizeOf(join(workDir, p.recipe.name + '.download'))));
  };

  function status(folder) {
    const packs = catalog.packs.map(p => {
      const s = packState(folder, p);
      const running = job?.pack === p.name ? live.get(p.name) : null;
      const partBytes = s.state === 'interrupted' ? Math.max(0, sizeOf(join(packDir, p.name + '.part'))) : 0;
      const built = s.state === 'ready' || s.state === 'partial';
      return { name: p.name, bytes: p.bytes, state: running ? running.phase : s.state,
        ...(s.skipped && { left: s.skipped.length, leftNames: s.skipped.slice(0, 5) }),
        download: { bytes: p.recipe.bytes, done: built ? p.recipe.bytes : recipeHave(p) },
        build: { bytes: p.bytes, done: built ? p.bytes : running?.phase === 'building' ? running.done : partBytes } };
    });
    const open = packs.filter(p => p.state !== 'ready' && p.state !== 'partial');
    const gfx = settingsState(folder);
    const partial = packs.filter(p => p.state === 'partial').length;
    const downloadLeft = open.reduce((n, p) => n + p.download.bytes - p.download.done, 0);
    const diskNeed = open.length ? open.reduce((n, p) => n + p.bytes - p.build.done + p.download.bytes - p.download.done, 0) + spare : 0;
    let free = null;
    try { free = freeBytes(packDir); } catch { try { free = freeBytes(dirname(packDir)); } catch {} }
    return {
      state: job ? 'working' : paused ? 'paused' : problem ? 'stopped' : open.length || gfx === 'missing' ? 'missing' : 'ready',
      packs, ...(gfx && { settings: gfx }), missing: open.length, partial, downloadLeft, downloadText: mib(downloadLeft), diskNeed, diskText: gib(diskNeed),
      free, freeText: free === null ? '' : gib(free), message: job ? message : problem || message,
    };
  }

  // True while any pack is not built, so the page is offered before the game.
  const needed = folder => settingsState(folder) === 'missing' || catalog.packs.some(p => !['ready', 'partial'].includes(packState(folder, p).state));

  async function download(p, signal) {
    const done = join(workDir, p.recipe.name), part = done + '.download';
    if (sizeOf(done) === p.recipe.bytes) {
      const key = done + ':' + lstatSync(done).mtimeMs;
      if (verified.get(done) === key || hashFile(done) === p.recipe.sha256) { verified.set(done, key); return done; }
      unlinkSync(done);
    }
    let have = Math.max(0, sizeOf(part));
    if (have > p.recipe.bytes) { unlinkSync(part); have = 0; }
    if (have < p.recipe.bytes) {
      let url = new URL(catalog.tag + '/' + p.recipe.name, releaseBase), response;
      for (let hop = 0; ; hop++) {
        if (url.protocol !== 'https:' || !downloadHosts.has(url.hostname) || url.href.includes('@') || hop > 5)
          throw Object.assign(Error('download'), { plain: 'The download of ' + p.name + ' was sent to an address that is not ours, so it was stopped.' });
        response = await fetcher(url.href, { redirect: 'manual', signal, credentials: 'omit',
          headers: { 'Accept-Encoding': 'identity', ...(have && { Range: 'bytes=' + have + '-' }) } });
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        await response.body?.cancel?.().catch?.(() => {});
        url = new URL(response.headers.get('location') ?? '', url);
      }
      const range = response.headers?.get?.('content-range') ?? '';
      if (response.status === 206 && !range.startsWith('bytes ' + have + '-')) {
        try { unlinkSync(part); } catch {}
        throw Object.assign(Error('download'), { plain: 'The download of ' + p.name + ' could not continue where it stopped, so it starts again from the beginning. Press Start.' });
      }
      if (response.status === 200 && have) have = 0;
      else if (response.status !== (have ? 206 : 200))
        throw Object.assign(Error('download'), { plain: 'The download of ' + p.name + ' failed (the server answered ' + response.status + '). Press Start to try again.' });
      const fd = openSync(part, constants.O_WRONLY | constants.O_CREAT | (have ? 0 : constants.O_TRUNC) | (constants.O_NOFOLLOW ?? 0), 0o644);
      try {
        for await (const chunk of response.body) {
          if (have + chunk.length > p.recipe.bytes) throw Object.assign(Error('download'), { plain: 'The download of ' + p.name + ' was larger than expected and was removed. Press Start to download it again.', remove: true });
          for (let at = 0; at < chunk.length;) at += writeSync(fd, chunk, at, chunk.length - at, have + at);
          have += chunk.length;
          live.set(p.name, { phase: 'downloading', done: have, total: p.recipe.bytes });
          if (paused) throw new Paused();
        }
      } catch (error) {
        if (error?.remove) { try { unlinkSync(part); } catch {} }
        throw error;
      } finally { closeSync(fd); }
      if (have !== p.recipe.bytes) throw Object.assign(Error('download'), { plain: 'The download of ' + p.name + ' stopped early. Press Start to continue it.' });
    }
    if (hashFile(part) !== p.recipe.sha256) {
      unlinkSync(part);
      throw Object.assign(Error('download'), { plain: 'The downloaded recipe for ' + p.name + ' was damaged and has been removed. Press Start to download it again.' });
    }
    renameSync(part, done);
    verified.set(done, done + ':' + lstatSync(done).mtimeMs);
    return done;
  }

  async function run(folder) {
    if (settingsState(folder) === 'missing') {
      mkdirSync(packDir, { recursive: true });
      job.pack = settingsName;
      const abort = new AbortController();
      job.abort = abort;
      message = 'Downloading the graphics settings for new players.';
      const fetched = await download(settings, abort.signal);
      // Written next to the packs (temporary file, then renamed): the game folder is never written.
      const bytes = Buffer.from(readFileText(fetched), 'utf8'), file = join(packDir, settingsName), temp = file + '.tmp';
      const fd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0), 0o644);
      try { for (let at = 0; at < bytes.length;) at += writeSync(fd, bytes, at, bytes.length - at, at); fsyncSync(fd); } finally { closeSync(fd); }
      renameSync(temp, file);
      try { unlinkSync(fetched); } catch {}
      if (!settingsCopy()) throw Object.assign(Error('settings'), { plain: 'The graphics settings could not be saved in the HD pack folder. Press Start to try again.' });
      attached?.reload?.();
    }
    for (const p of catalog.packs) {
      const s = packState(folder, p).state, out = packDir;
      if (s === 'ready') continue;
      // A pack built without some files is tried again only with its kept recipe; nothing is downloaded for it.
      if (s === 'partial' && sizeOf(join(workDir, p.recipe.name)) !== p.recipe.bytes) continue;
      if (s === 'other') throw Object.assign(Error('other'), { plain: p.name + ' in the HD pack folder is not the released pack. Move it away, then press Start again.' });
      mkdirSync(out, { recursive: true });
      job.pack = p.name;
      const abort = new AbortController();
      job.abort = abort;
      message = 'Downloading the recipe for ' + p.name + '.';
      live.set(p.name, { phase: 'downloading', done: recipeHave(p), total: p.recipe.bytes });
      const recipe = await download(p, abort.signal);
      message = 'Building ' + p.name + ' from your game files.';
      live.set(p.name, { phase: 'building', done: 0, total: p.bytes });
      const result = await build({ recipe, client: folder, out, enabled: true, freeBytes,
        progress: x => { live.set(p.name, { phase: x.phase === 'building' ? 'building' : 'checking', done: x.bytes, total: x.total }); if (paused) throw new Paused(); } });
      if (result.state === 'partial') notes.push(result.message ?? (p.name + ' is still without ' + result.skipped.length +
        (result.skipped.length === 1 ? ' file' : ' files') + ': its original game file is still missing or modified.'));
      else if (result.bytes !== p.bytes || result.sha256 !== p.sha256)
        throw Object.assign(Error('catalog'), { plain: 'The recipe for ' + p.name + ' does not match this version of the client.' });
      // Only a pack that passed its final check reaches the game; a failed registration is said plainly.
      if (!result.present) {
        try { await register({ name: p.name, priority: p.priority }); }
        catch (error) { throw Object.assign(Error('register'), { plain: p.name + ' was built but could not be added to the game: ' + (error?.plain ?? 'the archive list could not be updated') + '.' }); }
      }
      // A complete pack no longer needs its recipe; a pack without some files keeps it to be completed later.
      if (result.state !== 'partial') { try { unlinkSync(recipe); } catch {} }
      live.delete(p.name);
    }
  }

  // Starts (or resumes) the work. Returns at once; poll status().
  function start(folder) {
    if (job) return status(folder);
    paused = false; problem = ''; message = '';
    // The player's installation is only read: refuse our folders inside it.
    if (insideFolder(packDir, folder) || insideFolder(workDir, folder)) {
      problem = 'The HD pack folder is inside your game installation. Your game installation is never changed, so choose another folder (SWG_HD_PACK_DIR, SWG_HD_RECIPE_DIR).';
      return status(folder);
    }
    const before = status(folder);
    if (!before.missing && !before.partial && before.settings !== 'missing') return before;
    if (before.free !== null && before.free < before.diskNeed) { problem = plainSpace(before.diskNeed, before.free); return status(folder); }
    try { mkdirSync(workDir, { recursive: true }); } catch { problem = 'The HD pack work folder could not be created.'; return status(folder); }
    job = { folder, pack: null, abort: null };
    notes.length = 0;
    job.done = run(folder).then(() => { message = ['All HD packs are built.', ...notes].join(' '); }, error => {
      if (error instanceof Paused || (paused && error?.name === 'AbortError')) { message = 'Paused. Press Start to continue where it stopped.'; return; }
      if (error?.plain) problem = error.plain;
      else if (error?.code === 'space') problem = error.message + ' Free up space, then press Start again.';
      else if (['missing', 'different', 'changed', 'exists', 'mismatch', 'recipe'].includes(error?.code)) problem = error.message;
      else if (error?.name === 'AbortError' || error?.name === 'TypeError') problem = 'The download stopped (no connection?). Press Start to continue it.';
      else problem = 'The HD packs could not be built. Press Start to try again; finished work is kept.';
    }).finally(() => { live.clear(); job = null; });
    return status(folder);
  }

  function pause(folder) {
    if (job) { paused = true; job.abort?.abort(); }
    return status(folder);
  }

  return { status, start, pause, needed, idle: () => job?.done ?? Promise.resolve(), attach: a => { attached = a; },
    packDir, registered: () => registeredRows(packDir), settingsFor };
}

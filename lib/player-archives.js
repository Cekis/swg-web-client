// The archives and settings files the game itself would use, read from the player's own settings files.
// The native client has no list of its own: it opens client.cfg, follows its includes and mounts what they name. A name
// that is not there is skipped, except an archive listed inside a mounted .toc, without which the game stops.
// Windows ignores upper and lower case in file names; so does this. A link in the folder is followed once, to the real file.
// Only names in the folder itself are looked up, and files are only read.
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { extractCfgIncludes } from './native-cfg-includes.js';
import { parseSharedFileCfg } from './native-archives.js';
import { FIXED_LOOSE_ALT_SIZES, FIXED_LOOSE_SIZES, parseSearchEntries } from './native-loose.js';

export const ARCHIVE_NAME = /^[a-z0-9_][a-z0-9_.-]{0,90}\.(tre|toc)$/;
const SETTINGS_NAME = /^[a-z0-9_][a-z0-9_.-]{0,60}\.(cfg|inc)$/;
// Files the page writes itself.
const RESERVED = new Set(['historical.cfg', 'hd_packs.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg']);
const MAX_CFG = 1024 * 1024, MAX_SETTINGS = 32, MAX_ARCHIVES = 512, MAX_DIRECTORY = 64 * 1024 * 1024;
// Separate game files in the folder (texture/x.dds) win over the archives. Only the types the game's own archives hold.
export const LOOSE_NAME = /^(?:[a-z0-9_-][a-z0-9_.-]*\/)+[a-z0-9_-][a-z0-9_.-]*\.(?:iff|dds|msh|sht|mgn|stf|ans|wav|snd|lod|cdf|apt|flr|lmg|sat|prt|cef|spr|psh|qst|vsh|eft|pal|mp3|tga|pob|inc|skt|ilf|lat|cmp|sfp|swh|trn|lay|ltn|ssa|lsb|pst|ffe|pln|mkr|ws|ash|trt|ui)$/;
const FIXED = new Map([...FIXED_LOOSE_SIZES.keys()].map(name => [name.toLowerCase(), name]));
const MAX_LOOSE = 3584, MAX_SEEN = 200000, MAX_DEPTH = 16;   // the client holds 4096 names, archives included
const DEFAULT_MAX_PRIORITY = 20;   // as the game, when no settings file has maxSearchPriority
// The usual game has this table only in swgsource_3.0.tre; the original one stops this client at start.
export const SERVER_TABLE = 'datatables/commodity/advanced_search_attribute.iff';

// Lower-case name -> the names on disk. More than one: they differ only in case.
export function folderNames(folder) {
  const names = new Map();
  for (const name of readdirSync(folder)) {
    const key = name.toLowerCase();
    if (names.has(key)) names.get(key).push(name); else names.set(key, [name]);
  }
  return names;
}

const baseName = raw => String(raw).replace(/^(?:\.[\\/]+)+/, '');

// client.cfg and everything it includes, under lower-case names, plus the extra names if present.
export function playerSettings(folder, names, extra = []) {
  const files = new Map(), clash = [], skipped = [];
  let unstable = false;
  const queue = ['client.cfg', ...extra];
  while (queue.length && files.size < MAX_SETTINGS) {
    const name = queue.shift();
    if (files.has(name)) continue;
    const disk = names.get(name);
    if (!disk) continue;
    if (disk.length > 1 && !clash.includes(name)) clash.push(name);
    let buffer;
    try {
      buffer = readPart(realFile(folder, pick(disk, name)), (at, size) => {
        if (size > MAX_CFG) throw Error('size');
        return at(0, size);
      });
    } catch (error) {
      unstable ||= error?.message === 'changed';
      skipped.push(name);
      continue;
    }
    const renames = [];
    for (const { raw } of extractCfgIncludes(buffer).includes) {
      const want = baseName(raw).toLowerCase();
      if (!SETTINGS_NAME.test(want) || RESERVED.has(want)) { skipped.push(raw.slice(0, 80)); continue; }
      if (raw !== want) renames.push([raw, want]);
      queue.push(want);
    }
    // The page stores the files under lower-case names, so the include lines have to match.
    if (renames.length) {
      let text = buffer.toString('latin1');
      for (const [raw, want] of renames)
        text = text.split(/(\r\n?|\n)/).map(line => /^\s*\.include\s/.test(line) ? line.replace(raw, () => want) : line).join('');
      buffer = Buffer.from(text, 'latin1');
    }
    files.set(name, buffer);
  }
  return { files, clash, skipped, unstable };
}

// The game reads @remaster_gfx.cfg last, and the last value wins. So our shipped settings lose every line that the
// player's own files name: those the game loads, client.cfg and custom.cfg with what they include.
export function settingsBelow(ours, files) {
  const named = new Set(), queue = ['client.cfg', 'custom.cfg'], seen = new Set();
  const keys = (text, each) => {   // each(line, 'section\nkey' or null)
    let section = '';
    for (const line of text.split(/\r\n?|\n/)) {
      const head = /^\s*\[([^\]]*)\]/.exec(line);
      if (head) { section = head[1].trim().toLowerCase(); each(line, null); continue; }
      const pairs = /^\s*(?:[#;]|\.include\s)/.test(line) ? [] : line.split('&').map(part => /^\s*([^\s=#;]+)\s*=/.exec(part)?.[1]).filter(Boolean);
      if (!pairs.length) each(line, null);
      for (const key of pairs) each(line, section + '\n' + key.toLowerCase());
    }
  };
  while (queue.length) {
    const name = queue.shift();
    if (seen.has(name) || !files.has(name)) continue;
    seen.add(name);
    keys(files.get(name).toString('latin1'), (_, key) => key && named.add(key));
    for (const { raw } of extractCfgIncludes(files.get(name)).includes) queue.push(baseName(raw).toLowerCase());
  }
  const kept = [];
  keys(ours.toString('latin1'), (line, key) => { if (!key || !named.has(key)) kept.push(line); });
  return Buffer.from(kept.join('\n'), 'latin1');
}

// The exact name first, as Windows has only one; otherwise the first in a fixed order.
const pick = (disk, name) => disk.includes(name) ? name : [...disk].sort()[0];

export const realFile = (folder, disk) => realpathSync.native(join(folder, disk));

function readPart(path, read) {
  const before = lstatSync(path, { bigint: true });
  if (!before.isFile()) throw Error('file');
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    if (fstatSync(fd, { bigint: true }).ino !== before.ino) throw Error('changed');
    const size = Number(before.size);
    const result = read((offset, bytes) => {
      if (offset < 0 || bytes < 0 || offset + bytes > size || bytes > MAX_DIRECTORY) throw Error('range');
      const buf = Buffer.allocUnsafe(bytes);
      for (let n = 0; n < bytes;) {
        const got = readSync(fd, buf, n, bytes - n, offset + n);
        if (got <= 0) throw Error('changed');
        n += got;
      }
      return buf;
    }, size);
    const after = fstatSync(fd, { bigint: true });
    if (after.size !== before.size || after.mtimeNs !== before.mtimeNs) throw Error('changed');
    return result;
  } finally { closeSync(fd); }
}

// The archives a .toc refers to: null-terminated names behind its 36-byte header.
export function tocMembers(path) {
  return readPart(path, at => {
    const head = at(0, 36);
    if (head.toString('latin1', 0, 8) !== ' COT1000') throw Error('toc');
    return at(36, head.readUInt32LE(32)).toString('latin1').split('\0').filter(Boolean);
  });
}

// Whether a .tre has this file. null: its directory cannot be read.
export function treeHas(path, member) {
  try {
    return readPart(path, at => {
      const head = at(0, 36);
      if (head.toString('latin1', 0, 8) !== 'EERT5000') return null;
      const [start, , tableSize, method, nameSize, expanded] = [12, 16, 20, 24, 28, 32].map(o => head.readUInt32LE(o));
      if (expanded > MAX_DIRECTORY) return null;
      const packed = at(start + tableSize, nameSize);
      const names = method ? inflateSync(packed, { maxOutputLength: MAX_DIRECTORY }) : packed;
      return ('\0' + names.toString('latin1').toLowerCase().replaceAll('\\', '/')).includes('\0' + member + '\0');
    });
  } catch { return null; }
}

// rows: what to serve ({ name, path, priority }). missing: archives a mounted .toc needs. absent: other named archives that
// are not there (the game skips them). clash: names that exist
// twice, differing only in case. skipped: names we cannot serve. serverTable: false if no server archive has SERVER_TABLE.
export function playerArchives(folder, names, settings, ownsHd = () => false) {
  const rows = new Map(), missing = [], absent = [], clash = [], skipped = [];
  let max;
  const entries = [];
  for (const buffer of settings.values()) {
    const parsed = parseSharedFileCfg(buffer);
    max ??= parsed.maxSearchPriority;
    entries.push(...parsed.entries);
  }
  max ??= DEFAULT_MAX_PRIORITY;
  const add = (raw, priority, need) => {
    const name = baseName(raw).toLowerCase();
    if (ownsHd(name)) return null;
    const have = rows.get(name);
    if (have) {
      if (priority !== null && (have.priority === null || priority > have.priority)) have.priority = priority;
      return null;
    }
    if (!ARCHIVE_NAME.test(name) || name.includes('..') || rows.size >= MAX_ARCHIVES) {
      if (!skipped.includes(name)) skipped.push(name);
      return null;
    }
    const disk = names.get(name);
    let path;
    try { path = disk && realFile(folder, pick(disk, name)); } catch {}   // a link to nothing is an absent file
    if (!path) {
      const list = need ? missing : absent;
      if (!list.includes(name)) list.push(name);
      return null;
    }
    if (disk.length > 1) clash.push(name);
    const row = { name, path, priority };
    rows.set(name, row);
    return row;
  };
  for (const { rawPath, priority, kind } of entries) {
    if (priority > max) continue;   // the game does not look at these either
    const row = add(rawPath, priority <= 99 ? priority : null, false);
    if (!row || kind !== 'toc') continue;
    try { for (const member of tocMembers(row.path)) add(member, null, true); }
    catch {}      // unreadable: named when the catalog is made
  }
  const trees = [...rows.values()].filter(row => row.priority !== null && row.name.endsWith('.tre'));
  const serverTable = !rows.size || trees.some(row => treeHas(row.path, SERVER_TABLE) !== false);
  return { rows: [...rows.values()], missing: missing.sort(), absent, clash, skipped, serverTable };
}

// The separate game files the game would use: those in the folder itself, then those in the folders of searchPath lines.
// files: [{ name, path }]. more: how many did not fit. skipped: searchPath folders this page cannot use: outside the game
// folder, or below an archive (all files here win over every archive).
export function looseFiles(folder, settings, rows) {
  const files = new Map(), skipped = [], over = new Set();
  let seen = 0;
  const walk = (dir, prefix, parents) => {
    let real, list;
    try { real = realpathSync.native(dir); list = readdirSync(real, { withFileTypes: true }); } catch { return; }
    if (parents.includes(real) || parents.length >= MAX_DEPTH) return;
    for (const entry of list.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (++seen > MAX_SEEN) return;
      const low = prefix + entry.name.toLowerCase(), path = join(real, entry.name);
      const fixed = FIXED.get(low), wanted = fixed || LOOSE_NAME.test(low) && !low.includes('..') && low.length < 260;
      let info = entry;
      if (entry.isSymbolicLink() || wanted) { try { info = statSync(path); } catch { continue; } }
      if (info.isDirectory()) {
        // The player's saved characters and pictures are not game files.
        if (!(parents.length === 0 && ['profiles', 'screenshots'].includes(low))) walk(path, low + '/', [...parents, real]);
      } else if (wanted && info.isFile() && info.size > 0 && info.size <= 0x7fffffff && !files.has(fixed ?? low)) {
        if (fixed && info.size !== FIXED_LOOSE_SIZES.get(fixed) && !FIXED_LOOSE_ALT_SIZES.get(fixed)?.includes(info.size)) continue;
        if (files.size < MAX_LOOSE) files.set(fixed ?? low, realpathSync.native(path)); else over.add(low);
      }
    }
  };
  walk(folder, '', []);
  let max;
  const paths = [];
  for (const buffer of settings.values()) {
    const { entries, rejected, maxSearchPriority } = parseSearchEntries(buffer.toString('latin1'));
    max ??= maxSearchPriority ?? undefined;
    paths.push(...entries.filter(e => e.kind === 'path'));
    skipped.push(...rejected.map(r => String(r.relPath).slice(0, 80)));
  }
  const top = Math.max(-1, ...rows.map(row => row.priority ?? -1));
  for (const { parts, relPath, priority } of paths.sort((a, b) => b.priority - a.priority)) {
    if (priority > (max ?? DEFAULT_MAX_PRIORITY)) continue;
    let at = folder;
    try { for (const part of parts) at = realFile(at, pick(folderNames(at).get(part.toLowerCase()), part)); } catch { continue; }
    if (priority < top) { skipped.push(relPath); continue; }
    walk(at, '', []);
  }
  return { files: [...files].map(([name, path]) => ({ name, path })), more: over.size, skipped };
}

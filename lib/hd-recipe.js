// HD packs rebuilt from the player's own client and a recipe. Off until the release decides to ship recipes
// (SWG_HD_RECIPES=1 turns it on). Separate from lib/hd-library.js because it reads originals through
// lib/assets.js, which itself imports hd-library.js.
// A recipe holds only our own bytes plus instructions to copy ranges from original game files. The originals are
// read through lib/assets.js and never written. Each original and each rebuilt file is checked by SHA-256, the
// finished archive must match the recipe's SHA-256, and only then is it renamed into place. A break resumes from
// the journal next to the partial file.
// Format 1: 'HDRCP001', u32 packed header length, u32 header length, zlib JSON header, data block.
// ops (u32 LE): 0 src off len = copy from an original; 1 len = take from own; 2 src off stride n k = n times
// (stride bytes of the original, then k bytes of own). Output: TRE5, every member stored, members and table in
// name-CRC order, the names in the same order, then one MD5 per member.
import { constants, closeSync, fstatSync, fsyncSync, ftruncateSync, lstatSync, openSync, readSync, renameSync, statfsSync,
  unlinkSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isAbsolute, join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { archiveKey } from './visual-mounts.js';
import { parseUniqueJson } from './native-artwork.js';
import { originalStamp, originalVersions, readOriginal } from './assets.js';

const hash = data => createHash('sha256').update(data).digest('hex');
const exact = (o, keys) => o !== null && typeof o === 'object' && !Array.isArray(o) &&
  Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));

export const recipeSwitch = 'SWG_HD_RECIPES';
const recipeLimits = Object.freeze({ header: 16 * 1024 * 1024, files: 500000, sources: 32, archive: 2 ** 31 - 1,
  member: 2 ** 31 - 1, spare: 2 ** 30, journalFiles: 64, journalBytes: 32 * 1024 * 1024 });
const recipeName = /^[a-z0-9_]{1,64}\.tre$/;
const memberName = /^[a-z0-9_][a-z0-9_ ./-]{0,249}$/;
const recipeError = (code, message, extra) => Object.assign(Error(message), { code }, extra);
const listNames = names => names.slice(0, 5).join(', ') + (names.length > 5 ? ' and ' + (names.length - 5) + ' more' : '');
const crcTable = Array.from({ length: 256 }, (_, i) => {
  let c = i << 24;
  for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
  return c >>> 0;
});
export function nameCrc(name) {
  let c = 0xffffffff;
  for (let i = 0; i < name.length; i++) c = ((c << 8) ^ crcTable[((c >>> 24) ^ name.charCodeAt(i)) & 255]) >>> 0;
  return (c ^ 0xffffffff) >>> 0;
}
const hex64 = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const count = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;

// Parses and bounds-checks a recipe. Refuses anything it does not fully understand.
// bytes: the whole recipe, or only its first 16 + packed header bytes with dataLength the size of the rest.
export function readRecipe(bytes, dataLength) {
  const bad = why => recipeError('recipe', 'This recipe file is damaged or from a newer version (' + why + ').');
  if (!Buffer.isBuffer(bytes) || bytes.length < 16 || bytes.toString('latin1', 0, 8) !== 'HDRCP001') throw bad('header');
  const packed = bytes.readUInt32LE(8), raw = bytes.readUInt32LE(12);
  if (!packed || !raw || packed > recipeLimits.header || raw > recipeLimits.header || 16 + packed > bytes.length) throw bad('header size');
  if (dataLength !== undefined && (!Number.isSafeInteger(dataLength) || dataLength < 0 || bytes.length !== 16 + packed)) throw bad('header size');
  let head;
  try {
    const text = inflateSync(bytes.subarray(16, 16 + packed), { maxOutputLength: raw });
    if (text.length !== raw) throw Error();
    head = parseUniqueJson(text.toString('utf8'));
  } catch { throw bad('header'); }
  const data = bytes.subarray(16 + packed), size = dataLength ?? data.length;
  if (!exact(head, ['format', 'pack', 'output', 'files']) || head.format !== 1) throw bad('format');
  if (typeof head.pack !== 'string' || !/^[a-z0-9_]{1,64}$/.test(head.pack)) throw bad('pack');
  const out = head.output;
  if (!exact(out, ['name', 'files', 'bytes', 'sha256']) || typeof out.name !== 'string' || !recipeName.test(out.name) ||
      !count(out.files, recipeLimits.files) || !out.files || !count(out.bytes, recipeLimits.archive) || !hex64(out.sha256)) throw bad('output');
  if (!Array.isArray(head.files) || head.files.length !== out.files) throw bad('files');
  const block = v => Array.isArray(v) && v.length === 3 && v.every(n => count(n, 2 ** 32 - 1)) && v[0] + v[1] <= size;
  const seen = new Set(), crcs = new Set();
  let total = 36;
  for (const f of head.files) {
    if (!exact(f, ['path', 'size', 'sha256', 'src', 'ops', 'own']) || typeof f.path !== 'string' || !memberName.test(f.path) ||
        !archiveKey(f.path) || seen.has(f.path) || !count(f.size, recipeLimits.member) || !hex64(f.sha256) ||
        !block(f.ops) || !block(f.own) || f.ops[2] % 4 || !Array.isArray(f.src) || f.src.length > recipeLimits.sources) throw bad('file entry');
    for (const s of f.src) {
      if (!exact(s, ['path', 'size', 'sha256']) || typeof s.path !== 'string' || !memberName.test(s.path) || !archiveKey(s.path) ||
          !count(s.size, recipeLimits.member) || !s.size || !hex64(s.sha256)) throw bad('original entry');
    }
    const crc = nameCrc(f.path);
    if (crcs.has(crc)) throw bad('name CRC');
    seen.add(f.path); crcs.add(crc);
    total += f.size + 24 + f.path.length + 1 + 16;
  }
  if (total !== out.bytes) throw bad('output size');
  return { head, data, packed };
}

// Rebuilds one member: inflates its ops and own bytes and applies them to the originals, with every range bounded.
export function applyRecipeOps(file, data, sources) {
  const bad = () => recipeError('recipe', 'This recipe file is damaged (' + file.path + ').');
  const unpack = ([off, n, raw]) => {
    if (!n) { if (raw) throw bad(); return Buffer.alloc(0); }
    let b;
    try { b = inflateSync(data.subarray(off, off + n), { maxOutputLength: Math.max(1, raw) }); } catch { throw bad(); }
    if (b.length !== raw) throw bad();
    return b;
  };
  const ops = unpack(file.ops), own = unpack(file.own), out = Buffer.allocUnsafe(file.size);
  let p = 0, q = 0;
  const copy = (from, a, n) => { if (n > from.length - a || n > out.length - p || a > from.length) throw bad(); from.copy(out, p, a, a + n); p += n; };
  const src = i => { if (i >= sources.length) throw bad(); return sources[i]; };
  for (let i = 0; i < ops.length;) {
    const code = ops.readUInt32LE(i);
    const arg = k => { if (i + 4 * (k + 1) > ops.length) throw bad(); return ops.readUInt32LE(i + 4 * k); };
    if (code === 0) { copy(src(arg(1)), arg(2), arg(3)); i += 16; }
    else if (code === 1) { const n = arg(1); copy(own, q, n); q += n; i += 8; }
    else if (code === 2) {
      const s = src(arg(1)), a = arg(2), w = arg(3), n = arg(4), k = arg(5);
      if (a > s.length || (w && n > (s.length - a) / w) || (w + k) * n > out.length - p || k * n > own.length - q) throw bad();
      for (let j = 0; j < n; j++) { copy(s, a + j * w, w); copy(own, q, k); q += k; }
      i += 24;
    } else throw bad();
  }
  if (p !== out.length || q !== own.length) throw bad();
  return out;
}

// The finished archive's fixed parts, from the recipe alone.
function recipeLayout(head) {
  const files = head.files.map(f => ({ ...f, crc: nameCrc(f.path) })).sort((a, b) => a.crc - b.crc);
  let offset = 36, nameAt = 0;
  for (const f of files) { f.offset = offset; offset += f.size; f.nameAt = nameAt; nameAt += f.path.length + 1; }
  const toc = Buffer.alloc(24 * files.length), names = Buffer.alloc(nameAt);
  files.forEach((f, i) => {
    toc.writeUInt32LE(f.crc, 24 * i); toc.writeUInt32LE(f.size, 24 * i + 4); toc.writeUInt32LE(f.offset, 24 * i + 8);
    toc.writeUInt32LE(0, 24 * i + 12); toc.writeUInt32LE(f.size, 24 * i + 16); toc.writeUInt32LE(f.nameAt, 24 * i + 20);
    names.write(f.path, f.nameAt, 'latin1');
  });
  const header = Buffer.alloc(36);
  header.write('EERT5000', 0, 'latin1');
  [files.length, offset, 0, toc.length, 0, names.length, names.length].forEach((v, i) => header.writeUInt32LE(v, 8 + 4 * i));
  return { files, header, toc, names, dataEnd: offset };
}

function hashFile(from, size) {
  const read = typeof from === 'function' ? from : (...where) => readSync(from, ...where);
  const digest = createHash('sha256'), buffer = Buffer.allocUnsafe(Math.min(Math.max(size, 1), 4 * 1024 * 1024));
  for (let at = 0; at < size;) {
    const n = read(buffer, 0, Math.min(buffer.length, size - at), at);
    if (!n) return '';
    digest.update(buffer.subarray(0, n)); at += n;
  }
  return digest.digest('hex');
}
function sameFile(path, bytes, sha) {
  let fd;
  try {
    const st = lstatSync(path);
    if (!st.isFile() || st.nlink !== 1 || st.size !== bytes) return false;
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    return hashFile(fd, bytes) === sha;
  } catch { return false; }
  finally { if (fd !== undefined) closeSync(fd); }
}

// Builds head.output.name in `out` from a recipe and the player's client folder. Returns
// { state: 'built' | 'present' | 'partial', path, bytes, sha256 }; 'partial' (files whose original is missing or
// modified were left out) adds skipped, originals and a plain message, and leaves <name>.partial.json beside the pack. Errors carry a code ('off', 'recipe', 'missing',
// 'different', 'changed', 'space', 'exists', 'mismatch') and a message that names the files concerned.
// progress({ phase, done, files, bytes, total, path }) is called after every member and may throw to stop the build.
export async function buildFromRecipe({ recipe, client, out, progress = () => {}, enabled = process.env[recipeSwitch] === '1',
  freeBytes = dir => { const s = statfsSync(dir, { bigint: true }); return Number(s.bavail * s.bsize); },
  journalEvery = { files: recipeLimits.journalFiles, bytes: recipeLimits.journalBytes }, partial = true } = {}) {
  if (!enabled) throw recipeError('off', 'Building HD packs from recipes is switched off (' + recipeSwitch + '=1 turns it on).');
  const recipes = Array.isArray(recipe) ? recipe : [recipe];   // one file, or its downloaded pieces in order
  if (!recipes.length || !recipes.every(r => typeof r === 'string' && isAbsolute(r)) || typeof client !== 'string' || !isAbsolute(client) ||
      typeof out !== 'string' || !isAbsolute(out)) throw recipeError('recipe', 'Give the recipe, game folder and output folder as full paths.');
  const file = openRecipe(recipes);
  try { return await rebuild(file, { client, out, progress, freeBytes, journalEvery, partial }); }
  catch (error) {
    // The disk filled up (or a file size limit was reached) while writing: say so plainly; the work so far is kept.
    if (['ENOSPC', 'EFBIG', 'EDQUOT'].includes(error?.code))
      throw recipeError('space', 'The disk ran out of space while the HD pack was being written. The work so far is kept.');
    throw error;
  } finally { file.close(); }
}

function openRecipe(paths) {
  const parts = [], close = () => { for (const p of parts) closeSync(p.fd); };
  let size = 0;
  try {
    for (const path of paths) {
      const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      parts.push({ fd, at: size });
      const st = fstatSync(fd);
      if (!st.isFile()) throw Error();
      size += st.size;
    }
  } catch { close(); throw recipeError('recipe', 'The recipe file could not be opened.'); }
  const read = (b, to, n, from) => {
    let i = parts.length - 1;
    while (i && parts[i].at > from) i--;
    return readSync(parts[i].fd, b, to, Math.min(n, (parts[i + 1]?.at ?? size) - from), from - parts[i].at);
  };
  return { size, read, close };
}

async function rebuild(file, { client, out, progress, freeBytes, journalEvery, partial }) {
  if (file.size < 16) throw recipeError('recipe', 'This recipe file is damaged or from a newer version (header).');
  const take = (at, n) => {
    const b = Buffer.allocUnsafe(n);
    for (let p = 0; p < n;) { const k = at + p < file.size && file.read(b, p, n - p, at + p); if (!k) throw recipeError('recipe', 'The recipe file is shorter than it says.'); p += k; }
    return b;
  };
  const first = take(0, 16), packedHead = first.readUInt32LE(8);
  if (!packedHead || packedHead > recipeLimits.header || 16 + packedHead > file.size) throw recipeError('recipe', 'This recipe file is damaged or from a newer version (header size).');
  const dataStart = 16 + packedHead;
  const { head } = readRecipe(Buffer.concat([first, take(16, packedHead)]), file.size - dataStart);
  const recipeSha = hashFile(file.read, file.size);
  const { output } = head;
  const target = join(out, output.name), part = target + '.part', journal = part + '.json';
  if (sameFile(target, output.bytes, output.sha256)) {
    progress({ phase: 'done', done: output.files, files: output.files, bytes: output.bytes, total: output.bytes, path: output.name });
    return { state: 'present', path: target, bytes: output.bytes, sha256: output.sha256 };
  }
  // A pack built earlier without some files is rebuilt only when an original it lacked may now be there: a
  // copy of the right size in an archive that is new or changed since that build.
  const note = partialNote(target);
  const replacing = Boolean(note && note.recipe === recipeSha && sameFile(target, note.bytes, note.sha256));
  const lacked = note => {
    const skipped = new Set(note.skipped), files = head.files.filter(f => skipped.has(f.path));
    return { files, ...originalVersions(client, [...new Set(files.flatMap(f => f.src.map(s => s.path)))]) };
  };
  const snapshot = ({ files, versions, stamps }) => {
    const seen = {};
    for (const f of files) for (const s of f.src) for (const v of versions.get(s.path) ?? [])
      seen[v.archive] = stamps.get(v.archive) ?? originalStamp(client, v.archive) ?? '';
    return seen;
  };
  const kept = () => {
    progress({ phase: 'done', done: output.files, files: output.files, bytes: note.bytes, total: output.bytes, path: output.name });
    return { state: 'partial', path: target, bytes: note.bytes, sha256: note.sha256, skipped: note.skipped, originals: note.originals, present: true };
  };
  if (replacing) {
    const now = lacked(note), seen = snapshot(now);
    if (!now.files.some(f => f.src.some(s => (now.versions.get(s.path) ?? []).some(v => v.length === s.size && seen[v.archive] !== note.seen[v.archive])))) return kept();
  }
  if (!replacing && lstatSync(target, { throwIfNoEntry: false })) throw recipeError('exists', output.name + ' already exists in the output folder and is not this pack. Move it away first.', { files: [output.name] });

  // Each original must be in the client with the right size. A file whose original is missing or different is
  // left out of the pack (counted and named); the rest is still built, unless partial is false.
  const sizes = new Map();
  for (const f of head.files) for (const s of f.src) (sizes.get(s.path) ?? sizes.set(s.path, new Set()).get(s.path)).add(s.size);
  const { versions, stamps } = originalVersions(client, [...sizes.keys()]);
  const missing = new Set(), different = new Set();
  for (const [name, need] of sizes) {
    const list = versions.get(name);
    if (!list?.length) missing.add(name);
    else if (![...need].every(n => list.some(v => v.length === n))) different.add(name);
  }
  const missingError = () => recipeError('missing', missing.size + (missing.size === 1 ? ' original game file is' : ' original game files are') +
    ' not in your game folder: ' + listNames([...missing]) + '. Choose the folder of a complete game install, or repair the install.', { files: [...missing] });
  const differentError = () => recipeError('different', different.size + (different.size === 1 ? ' original game file differs' : ' original game files differ') +
    ' from the ones this pack was made from: ' + listNames([...different]) + '. A patched or modified game install cannot rebuild this pack.', { files: [...different] });
  const unusable = f => f.src.some(s => missing.has(s.path) || different.has(s.path) || !versions.get(s.path)?.some(v => v.length === s.size));
  if (!partial || head.files.every(unusable)) {
    if (missing.size) throw missingError();
    if (different.size) throw differentError();
  }

  const layout = recipeLayout(head);
  let state = { recipe: recipeSha, done: 0, md5: [] };
  const prior = lstatSync(part, { throwIfNoEntry: false });
  if (prior) {
    try {
      const saved = parseUniqueJson(readSmall(journal, 64 * 1024 * 1024).toString('utf8'));
      if (exact(saved, ['recipe', 'done', 'md5']) && saved.recipe === recipeSha && count(saved.done, layout.files.length) &&
          Array.isArray(saved.md5) && saved.md5.length === saved.done && saved.md5.every(m => m === '' || /^[0-9a-f]{32}$/.test(m)) &&
          prior.isFile() && prior.nlink === 1 && prior.size >= (layout.files[saved.done]?.offset ?? layout.dataEnd)) state = saved;
    } catch { /* No usable journal: start again. */ }
  }
  const resumeAt = state.done < layout.files.length ? layout.files[state.done].offset : layout.dataEnd;
  const needed = output.bytes - (state.done ? resumeAt : 0) + recipeLimits.spare;
  const free = freeBytes(out);
  if (!(free >= needed)) throw recipeError('space', 'Not enough free disk space for ' + output.name + ': it needs ' +
    (needed / 2 ** 30).toFixed(2) + ' GiB including 1 GiB spare, and the output folder has ' + (Math.max(0, free) / 2 ** 30).toFixed(2) + ' GiB.');

  const writeJournal = fd => {
    fsyncSync(fd);
    const temp = journal + '.tmp';
    const text = Buffer.from(JSON.stringify(state));
    const jfd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0), 0o644);
    try { for (let at = 0; at < text.length;) at += writeSync(jfd, text, at, text.length - at, at); fsyncSync(jfd); } finally { closeSync(jfd); }
    renameSync(temp, journal);
  };
  const used = new Map();
  const unchanged = () => {
    for (const [archive, before] of used) {
      if (originalStamp(client, archive) !== before) throw recipeError('changed', archive + ' in your game folder changed while ' +
        output.name + ' was being built. Close the game and anything updating it, then start again; the build resumes.', { files: [archive] });
    }
  };
  let result;
  const fd = openSync(part, (state.done ? constants.O_RDWR : constants.O_RDWR | constants.O_CREAT | constants.O_TRUNC) | (constants.O_NOFOLLOW ?? 0), 0o644);
  try {
    if (!state.done) { writeSync(fd, layout.header, 0, 36, 0); writeJournal(fd); }
    ftruncateSync(fd, resumeAt);
    let sinceFiles = 0, sinceBytes = 0;
    for (let i = state.done; i < layout.files.length; i++) {
      const f = layout.files[i];
      let sources = unusable(f) ? null : [];
      for (const s of sources ? f.src : []) {
        let found = null;
        for (const v of versions.get(s.path)) {
          if (v.length !== s.size) continue;
          if (!used.has(v.archive)) used.set(v.archive, stamps.get(v.archive) ?? originalStamp(client, v.archive));
          const bytes = readOriginal(client, v);
          if (bytes && hash(bytes) === s.sha256) { found = bytes; break; }
        }
        if (!found) {
          unchanged();
          different.add(s.path);
          if (!partial) throw recipeError('different', 'The original game file ' + s.path + ' differs from the one this pack was made from. ' +
            'A patched or modified game install cannot rebuild this pack.', { files: [s.path] });
          sources = null;
          break;
        }
        sources.push(found);
      }
      unchanged();
      if (sources) {
        const blocks = Buffer.concat([take(dataStart + f.ops[0], f.ops[1]), take(dataStart + f.own[0], f.own[1])]);
        const bytes = applyRecipeOps({ ...f, ops: [0, f.ops[1], f.ops[2]], own: [f.ops[1], f.own[1], f.own[2]] }, blocks, sources);
        if (hash(bytes) !== f.sha256) throw recipeError('mismatch', 'Rebuilding ' + f.path + ' gave different bytes than the recipe expects.', { files: [f.path] });
        for (let at = 0; at < bytes.length;) at += writeSync(fd, bytes, at, bytes.length - at, f.offset + at);
        state.md5.push(createHash('md5').update(bytes).digest('hex'));
      } else state.md5.push('');
      state.done = i + 1;
      sinceFiles++; sinceBytes += f.size;
      if (sinceFiles >= journalEvery.files || sinceBytes >= journalEvery.bytes) { writeJournal(fd); sinceFiles = sinceBytes = 0; }
      progress({ phase: 'building', done: state.done, files: layout.files.length, bytes: f.offset + f.size, total: output.bytes, path: f.path });
      if (i % 16 === 15) await new Promise(resolve => setImmediate(resolve));
    }
    writeJournal(fd);
    // A left-out file keeps its (zeroed) place in the data, but has no table entry, name or MD5.
    const kept = layout.files.map((f, i) => [f, state.md5[i]]).filter(([, m]) => m);
    if (!kept.length) throw missing.size ? missingError() : differentError();
    const skipped = layout.files.filter((f, i) => !state.md5[i]).map(f => f.path);
    let tail, header = layout.header, total = output.bytes;
    if (!skipped.length) tail = Buffer.concat([layout.toc, layout.names, Buffer.from(state.md5.join(''), 'hex')]);
    else {
      const toc = Buffer.alloc(24 * kept.length), names = [];
      let nameAt = 0;
      kept.forEach(([f], i) => {
        toc.writeUInt32LE(f.crc, 24 * i); toc.writeUInt32LE(f.size, 24 * i + 4); toc.writeUInt32LE(f.offset, 24 * i + 8);
        toc.writeUInt32LE(f.size, 24 * i + 16); toc.writeUInt32LE(nameAt, 24 * i + 20);
        names.push(Buffer.from(f.path + '\0', 'latin1')); nameAt += f.path.length + 1;
      });
      tail = Buffer.concat([toc, ...names, Buffer.from(kept.map(([, m]) => m).join(''), 'hex')]);
      header = Buffer.from(layout.header);
      [kept.length, layout.dataEnd, 0, toc.length, 0, nameAt, nameAt].forEach((v, i) => header.writeUInt32LE(v, 8 + 4 * i));
      total = layout.dataEnd + tail.length;
    }
    writeSync(fd, header, 0, 36, 0);
    for (let at = 0; at < tail.length;) at += writeSync(fd, tail, at, tail.length - at, layout.dataEnd + at);
    ftruncateSync(fd, total);
    fsyncSync(fd);
    progress({ phase: 'checking', done: state.done, files: layout.files.length, bytes: total, total: output.bytes, path: output.name });
    unchanged();
    const sha = hashFile(fd, total);
    if (!skipped.length && sha !== output.sha256) throw recipeError('mismatch', 'The rebuilt ' + output.name + ' does not match the released pack. ' +
      'The partial file was kept; report this with the recipe name.');
    result = skipped.length
      ? { state: 'partial', path: target, bytes: total, sha256: sha, skipped, originals: { missing: [...missing], different: [...different] },
          message: output.name + ' was built without ' + skipped.length + (skipped.length === 1 ? ' file' : ' files') + ' whose original game file is ' +
            (missing.size && different.size ? 'missing or modified' : missing.size ? 'missing' : 'modified') + ' in your game folder: ' + listNames(skipped) + '.' }
      : { state: 'built', path: target, bytes: total, sha256: sha };
  } finally { closeSync(fd); }
  const writeNote = data => {
    const text = Buffer.from(JSON.stringify(data)), temp = target + '.partial.json.tmp';
    const nfd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0), 0o644);
    try { for (let at = 0; at < text.length;) at += writeSync(nfd, text, at, text.length - at, at); fsyncSync(nfd); } finally { closeSync(nfd); }
    renameSync(temp, target + '.partial.json');
  };
  if (result.state === 'partial') {
    const seen = snapshot(lacked({ skipped: result.skipped }));
    if (replacing && result.skipped.length >= note.skipped.length) {
      // Nothing gained: keep the pack already there, and remember these originals so the next start does not retry.
      try { unlinkSync(part); } catch {}
      try { unlinkSync(journal); } catch {}
      writeNote({ ...note, seen });
      return kept();
    }
    // Kept beside the pack so the gateway and the page know it is this build's partial pack, not a foreign file.
    writeNote({ recipe: recipeSha, bytes: result.bytes, sha256: result.sha256, skipped: result.skipped, originals: result.originals, seen });
  }
  renameSync(part, target);
  if (replacing && result.state === 'built') { try { unlinkSync(target + '.partial.json'); } catch {} }
  try { unlinkSync(journal); } catch {}
  const dfd = openSync(out, constants.O_RDONLY); try { fsyncSync(dfd); } catch {} finally { closeSync(dfd); }
  progress({ phase: 'done', done: output.files, files: output.files, bytes: result.bytes, total: output.bytes, path: output.name });
  return result;
}

// The note a partial build leaves beside its pack, if it still describes the file there.
export function partialNote(path) {
  try {
    const note = parseUniqueJson(readSmall(path + '.partial.json', 64 * 1024 * 1024).toString('utf8'));
    const st = lstatSync(path);
    if (exact(note, ['recipe', 'bytes', 'sha256', 'skipped', 'originals', 'seen']) && st.isFile() && st.size === note.bytes &&
        Array.isArray(note.skipped) && note.skipped.length && note.seen && typeof note.seen === 'object') return note;
  } catch {}
  return null;
}

function readSmall(path, max) {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > max) throw Error('size');
    const b = Buffer.allocUnsafe(st.size);
    for (let p = 0; p < b.length;) { const k = readSync(fd, b, p, b.length - p, p); if (!k) throw Error('short'); p += k; }
    return b;
  } finally { closeSync(fd); }
}

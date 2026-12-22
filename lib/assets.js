import { inheritedStatic } from './inherited-static.js';
import {exteriorParts} from './exterior-assembly.js';
import { bakedSubset } from './original-wall.js';
import { decodeCellLights } from './cell-lights.js';
import { interiorTable, readInteriorFog } from './interior-fog.js';
import { originalActorInfo } from './original-actor.js';
// Local data only. Never accept filenames or archive offsets from the browser.
import { constants, openSync, closeSync, readSync, lstatSync, fstatSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { inflateSync, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { archiveKey, VisualMounts } from './visual-mounts.js';
import { openLibrary } from './hd-library.js';
import { chunks } from './iff.js';
import { decodeDDS } from '../public/dds.js';
import { characterModel, skinParts } from './characters.js';
import { normalName, staticFrame } from './tangent-frame.js';
import { originalPunchout, exteriorAlpha } from './original-fixture.js';
import { windsweptSurface } from './tree-model.js';
import { displayProp } from './display-props.js';
export { chunks };

const maxFile = 32 * 1024 * 1024;
const maxTocEntries = 500000;
const maxNameLength = 250;
const maxCrcNameLength = 512;
const validName = /^(?:string\/en|datatables\/buildout|abstract\/slot\/arrangement|appearance|palette|customization|clientdata|footprint|shader|texture|object|misc|snapshot|interiorlayout|terrain|effect|pixel_program|vertex_program)\/[a-z0-9_./ -]+$/;
const windowsReserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const archiveFile = /^(?![. ])(?!.*\.\.)(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$))[a-z0-9_ .-]*[a-z0-9_-]\.tre$/i;
const tocExtensions = /\.(?:msh|dds|sht|lod|apt|pob|flr|iff|ws|ilf|cmp|sat|lmg|mgn|skt|ans|cdf|pal|stf|lat|eft|psh|vsh|trn|tga|sfp)$/;
const pathKey = name => name.replaceAll('\\', '/').toLowerCase();
const cstr = (b, offset = 0) => {
  const end = b.indexOf(0, offset);
  return b.toString('latin1', offset, end < 0 ? b.length : end);
};
const maxNameCache = 1024;
const fileStamp = s => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
const sameStat = (a, b) => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
function lruSet(map, key, value, limit = maxNameCache) {
  if (map.has(key)) map.delete(key);
  else if (map.size >= limit) map.delete(map.keys().next().value);
  map.set(key, value);
}
const openReadFlags = (constants.O_RDONLY ?? 0) | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
function read(path, root, rel, meta) {
  let handle;
  try {
    if (root !== undefined && rel !== undefined) {
      if (typeof root !== 'string' || !root || root.includes('\x00') || typeof rel !== 'string' || !rel) return;
      const parts = rel.split('/');
      let cur = root;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (!part || part === '.' || part === '..' || /[\x00-\x1f\x7f\\:]/.test(part) || /[ .]$/.test(part) || windowsReserved.test(part)) return;
        cur = join(cur, part);
        const st = lstatSync(cur, { throwIfNoEntry: false });
        if (!st || st.isSymbolicLink() || (i < parts.length - 1 ? !st.isDirectory() : !st.isFile())) return;
      }
      path = cur;
    }
    const before = lstatSync(path, { bigint: true });
    if (!before.isFile() || before.nlink !== 1n || before.size > BigInt(maxFile)) return;
    handle = openSync(path, openReadFlags);
    const after = fstatSync(handle, { bigint: true });
    if (!after.isFile() || after.nlink !== 1n || after.dev !== before.dev || after.ino !== before.ino ||
        after.size !== before.size || after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs) return;
    const size = Number(after.size);
    const bytes = Buffer.allocUnsafe(size);
    for (let pos = 0; pos < size;) {
      const n = readSync(handle, bytes, pos, size - pos, pos);
      if (!n) return;
      pos += n;
    }
    const done = fstatSync(handle, { bigint: true });
    if (done.nlink !== 1n || done.dev !== before.dev || done.ino !== before.ino ||
        done.size !== before.size || done.mtimeNs !== before.mtimeNs || done.ctimeNs !== before.ctimeNs) return;
    if (meta) meta.stamp = fileStamp(done);
    return bytes;
  } catch {}
  finally { if (handle !== undefined) { try { closeSync(handle); } catch {} } }
}

export function crcNames(file) {
  const names = new Map();
  if (!file) return names;
  const fields = Object.create(null);
  try {
    chunks(file, (tag, data, parent, form) => { if (!form) fields[tag] = data; });
  } catch { return names; }
  const { CRCT, STRT, STNG } = fields;
  if (CRCT && STRT && STNG) {
    const limit = Math.min(CRCT.length, STRT.length);
    const stngLen = STNG.length;
    for (let p = 0; p + 4 <= limit; p += 4) {
      const off = STRT.readUInt32LE(p);
      if (off >= stngLen) continue;
      const crc = CRCT.readUInt32LE(p);
      if (names.size >= maxTocEntries && !names.has(crc)) break;
      const maxEnd = Math.min(stngLen, off + maxCrcNameLength + 1);
      let end = off;
      while (end < maxEnd && STNG[end] !== 0) end++;
      if (end - off > maxCrcNameLength) continue;
      names.set(crc, STNG.toString('latin1', off, end));
    }
  }
  return names;
}

// Older SKU releases have different archive lists. Ignore known replacement
// families even if a repacked TOC points at them, retaining earlier SKU hits.
// An unfamiliar archive name alone cannot establish the origin of its bytes.
const replacementArchive = /^(?:(?:akilleez[ ._-]*hd|akhd|ilm|swgsource)(?:[0-9._ -]|$)|disable_wayfar_dearic_snow(?:[0-9._ -]|$))/i;

export function indexToc(toc, entries, sku, historical = false) {
  if (!entries || typeof entries.set !== 'function') return;
  if (!Buffer.isBuffer(toc) && toc instanceof Uint8Array) {
    try { toc = Buffer.from(toc.buffer, toc.byteOffset, toc.byteLength); }
    catch { return; }
  }
  if (!Buffer.isBuffer(toc) || toc.length < 36 || toc.toString('latin1', 0, 8) !== ' COT1000') return;
  if (toc.readUInt32LE(8) !== 0) return;
  const count = toc.readUInt32LE(12);
  if (count > maxTocEntries) return;
  const start = 36 + toc.readUInt32LE(32);
  if (start > toc.length) return;
  const archiveTable = toc.subarray(36, start);
  const files = [];
  for (let p = 0; p <= archiveTable.length && files.length < 65536;) {
    const end = archiveTable.indexOf(0, p);
    const stop = end < 0 ? archiveTable.length : end;
    const item = archiveTable.toString('latin1', p, stop);
    files.push(!archiveFile.test(item) || (historical && replacementArchive.test(item.trim())) ? '' : item);
    if (end < 0) break;
    p = end + 1;
  }
  let nameAt = start + count * 24;
  if (nameAt > toc.length) return;
  const staged = new Map();
  const hasSku = sku != null;
  const hasEntriesHas = typeof entries.has === 'function';
  const baseEntriesSize = entries.size || 0;
  let added = 0;
  for (let i = 0; i < count; i++) {
    const at = start + 24 * i;
    const end = toc.indexOf(0, nameAt);
    if (end < 0) return;
    const nameLen = end - nameAt;
    const prevNameAt = nameAt;
    nameAt = end + 1;
    if (!nameLen || nameLen > maxNameLength) continue;
    const archive = files[toc.readUInt16LE(at + 2)];
    if (!archive) continue;
    const method = toc[at];
    if (method !== 0 && method !== 2) continue;
    const length = toc.readUInt32LE(at + 16);
    if (!length || length > maxFile) continue;
    const packed = method === 0 ? length : (toc.readUInt32LE(at + 20) || length);
    if (packed > maxFile) continue;
    const offset = toc.readUInt32LE(at + 12);
    if (!Number.isSafeInteger(offset + packed)) continue;
    const name = pathKey(toc.toString('latin1', prevNameAt, end));
    if (!archiveKey(name)) continue;
    if (!tocExtensions.test(name)) continue;
    const known = staged.has(name) || (hasEntriesHas && entries.has(name));
    if (!known && baseEntriesSize + added >= maxTocEntries * 2) continue;
    if (!known) added++;
    staged.set(name, hasSku
      ? { sku, archive, method, offset, length, packed }
      : { archive, method, offset, length, packed });
  }
  for (const [name, entry] of staged) entries.set(name, entry);
  return count > 0;
}

function fromArchive(folder, entry) {
  if (!entry) return;
  const { archive, method, offset, length, packed } = entry;
  if (typeof archive !== 'string' || !archiveFile.test(archive)) return;
  if (method !== 0 && method !== 2) return;
  if (!Number.isSafeInteger(offset) || offset < 0 ||
      !Number.isSafeInteger(length) || length <= 0 || length > maxFile ||
      !Number.isSafeInteger(packed) || packed <= 0 || packed > maxFile ||
      !Number.isSafeInteger(offset + packed)) return;
  const path = join(folder, archive);
  const before = lstatSync(path, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n || before.size < BigInt(offset) + BigInt(packed)) return;
  const handle = openSync(path, openReadFlags);
  let hasError = false;
  try {
    const stat = fstatSync(handle, { bigint: true });
    if (!stat.isFile() || stat.nlink !== 1n || !sameStat(stat, before)) return;
    const bytes = Buffer.allocUnsafe(packed);
    for (let pos = 0; pos < packed;) {
      const n = readSync(handle, bytes, pos, packed - pos, offset + pos);
      if (!n) return;
      pos += n;
    }
    const done = fstatSync(handle, { bigint: true });
    if (!done.isFile() || done.nlink !== 1n || !sameStat(done, before)) return;
    let data = bytes;
    if (method === 2) {
      const result = inflateSync(bytes, { maxOutputLength: length, info: true });
      if (result.engine.bytesWritten !== packed) return;
      data = result.buffer;
    }
    if (data.length === length) return data;
  } catch (e) {
    hasError = true;
    throw e;
  } finally {
    try { closeSync(handle); } catch (e) { if (!hasError) throw e; }
  }
}

// HD pack recipes only (lib/hd-library.js buildFromRecipe). Lists every stored copy of the named members in the
// player's own client, not only the copy the game would load: each SKU TOC entry, and each TRE5 archive at the top
// of the folder (this project's own packs excluded). Nothing is written. The recipe's SHA-256 picks the copy.
const maxOriginalArchives = 256, maxVersions = 64;
export function originalVersions(client, names) {
  const wanted = new Set(names), versions = new Map(), stamps = new Map();
  if (typeof client !== 'string' || !isAbsolute(client)) return { versions, stamps };
  const add = (name, entry) => {
    if (!wanted.has(name)) return;
    let list = versions.get(name);
    if (!list) versions.set(name, list = []);
    if (list.length < maxVersions) list.push(entry);
  };
  for (let sku = 0; sku < 4; sku++) {
    const name = 'sku' + sku + '_client.toc', meta = {};
    const toc = read(join(client, name), client, name, meta);
    if (!toc || toc.length < 36 || toc.toString('latin1', 0, 8) !== ' COT1000' || toc.readUInt32LE(8) !== 0) continue;
    const count = toc.readUInt32LE(12), start = 36 + toc.readUInt32LE(32);
    if (count > maxTocEntries || start + count * 24 > toc.length) continue;
    const files = toc.toString('latin1', 36, start).split('\0');
    let nameAt = start + count * 24;
    for (let i = 0; i < count; i++) {
      const at = start + 24 * i, end = toc.indexOf(0, nameAt);
      if (end < 0) break;
      const key = pathKey(toc.toString('latin1', nameAt, end));
      nameAt = end + 1;
      const archive = files[toc.readUInt16LE(at + 2)], method = toc[at], length = toc.readUInt32LE(at + 16);
      if (!archive || !archiveFile.test(archive) || (method !== 0 && method !== 2) || !length) continue;
      add(key, { archive, method, offset: toc.readUInt32LE(at + 12), length, packed: method === 0 ? length : (toc.readUInt32LE(at + 20) || length) });
    }
  }
  let listing = [];
  try { listing = readdirSync(client, { withFileTypes: true }); } catch {}
  let opened = 0;
  for (const dirent of listing.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0))) {
    const archive = dirent.name;
    if (!dirent.isFile() || !archiveFile.test(archive) || replacementArchive.test(archive)) continue;
    if (++opened > maxOriginalArchives) break;
    let handle;
    try {
      const before = lstatSync(join(client, archive), { bigint: true });
      if (!before.isFile() || before.nlink !== 1n || before.size < 36n) continue;
      handle = openSync(join(client, archive), openReadFlags);
      const st = fstatSync(handle, { bigint: true });
      if (!sameStat(st, before)) continue;
      const size = Number(st.size), take = (offset, n) => {
        const b = Buffer.allocUnsafe(n);
        for (let p = 0; p < n;) { const k = readSync(handle, b, p, n - p, offset + p); if (!k) throw Error('short'); p += k; }
        return b;
      };
      const head = take(0, 36);
      if (head.toString('latin1', 0, 8) !== 'EERT5000') continue;
      const [count, start, tableMethod, tableSize, nameMethod, nameSize, expanded] = Array.from({ length: 7 }, (_, i) => head.readUInt32LE(8 + 4 * i));
      if (!count || count > maxTocEntries || start < 36 || Math.max(tableSize, nameSize, expanded) > maxFile ||
          start + tableSize + nameSize > size || ![0, 2].includes(tableMethod) || ![0, 2].includes(nameMethod)) continue;
      const table = (bytes, method, n) => (method === 2 ? inflateSync(bytes, { maxOutputLength: n }) : bytes);
      const rows = table(take(start, tableSize), tableMethod, count * 24);
      const nameBlock = table(take(start + tableSize, nameSize), nameMethod, expanded);
      if (rows.length !== count * 24 || nameBlock.length !== expanded) continue;
      stamps.set(archive, fileStamp(st));
      for (let i = 0; i < count; i++) {
        const at = i * 24, ptr = rows.readUInt32LE(at + 20);
        if (ptr >= nameBlock.length) continue;
        const end = nameBlock.indexOf(0, ptr);
        if (end < 0 || end - ptr > maxNameLength) continue;
        const length = rows.readUInt32LE(at + 4), offset = rows.readUInt32LE(at + 8), method = rows.readUInt32LE(at + 12);
        const packed = method === 0 ? length : rows.readUInt32LE(at + 16);
        if (!length || (method !== 0 && method !== 2) || offset < 36 || !packed || offset + packed > start) continue;
        add(pathKey(nameBlock.toString('latin1', ptr, end)), { archive, method, offset, length, packed });
      }
    } catch { /* An unreadable archive holds no usable original. */ }
    finally { if (handle !== undefined) { try { closeSync(handle); } catch {} } }
  }
  return { versions, stamps };
}
export function originalStamp(client, archive) {
  try {
    const st = lstatSync(join(client, archive), { bigint: true });
    return st.isFile() && st.nlink === 1n ? fileStamp(st) : undefined;
  } catch {}
}
export function readOriginal(client, entry) {
  try { return fromArchive(client, entry); } catch {}
}

export function floorTriangles(buffer) {
  if (!buffer) return [];
  let vertices, indices;
  try {
    chunks(buffer, (t, data, p, form) => {
      if (form) return;
      if (t === 'VERT') vertices = data;
      if (t === 'TRIS') indices = data;
    });
  } catch { return []; }
  if (!vertices || !indices || indices.length < 4) return [];
  const count = indices.readUInt32LE();
  const stride = (indices.length - 4) / count;
  if (!count || count > 64000 || !Number.isInteger(stride) || stride < 12) return [];
  const result = [];
  for (let i = 0; i < count; i++) {
    const triangle = [];
    for (let j = 0; j < 3; j++) {
      const off = 4 + indices.readUInt32LE(4 + i * stride + 4 * j) * 12;
      if (off + 12 > vertices.length) break;
      for (let k = 0; k < 3; k++) triangle.push(vertices.readFloatLE(off + 4 * k));
    }
    if (triangle.length === 9 && triangle.every(Number.isFinite)) result.push(triangle);
  }
  return result;
}

export function portalCells(buffer) {
  const result = [];
  if (!buffer) return result;
  try {
    chunks(buffer, (tag, bytes, parents, form) => {
      if (!form || tag !== 'CELL') return;
      const cell = { index: result.length, links: [] };
      chunks(bytes, (t, b, stack, subform) => {
        if (!subform && t === 'DATA' && stack.length === 1 && b.length > 5) {
          cell.name = cstr(b, 5);
          const refs = b.toString('latin1').match(/appearance[\\/](?:(?!appearance[\\/])[a-zA-Z0-9_ ./\\-])+\.(?:msh|flr|lod|apt|cmp)/gi) || [];
          cell.mesh = refs.find(n => !/\.flr$/i.test(n));
          cell.floor = refs.find(n => /\.flr$/i.test(n));
        } else if (!subform && t === 'LGHT' && stack.length === 1) {
          const lights = decodeCellLights(stack[0], b);
          if (lights) cell.lights = lights;
        } else if (!subform && stack.at(-1) === 'PRTL' && t === '0004' && b.length >= 10 && b[0]) {
          const destination = b.readInt32LE(6);
          if (destination > 0) cell.links.push(destination);
        }
      });
      result.push(cell);
      return false;
    });
  } catch { return []; }
  return result;
}

function textureName(shader) {
  let main, fallback, tag;
  if (!shader) return;
  try {
    chunks(shader, (t, data, parents, form) => {
      if (form) {
        if (t === 'TXM ') tag = undefined;
        return;
      }
      if (!parents.includes('TXM ')) return;
      if (t === 'DATA') tag = data.toString('ascii', 0, 4);
      if (t === 'NAME') {
        const path = pathKey(cstr(data));
        if (!path.endsWith('.dds')) return;
        if (tag === 'NIAM') main = path;
        fallback ??= path;
      }
    });
  } catch { return; }
  return main || fallback;
}

// Keep the original indexed triangles, UVs and baked vertex lighting.
// Convert to compact little-endian arrays without forwarding the game archives.
// The same DDS can serve both the opaque trunk and a translucent branch.
// These sheet shaders use straight source alpha and test depth without writing it.
const blendedLeaves = new Set([
  'shader/w2a_decd_mkpod_leaves_aa7_ab_t1.sht',
  'shader/w2a_decd_mkpod_branch_aa7_ab_t1.sht',
  'shader/decd_mkpod_leaves_aa7.sht',
  'shader/decd_mkpod_branch_aa7.sht',
  'shader/pak_decd_mkpodtree_l2_aa7.sht',
]);

export function meshParts(mesh, texture) {
  const parts = [];
  if (!mesh || typeof texture !== 'function') return parts;
  let name, flags, count, vertices;
  try {
    chunks(mesh, (t, b, p, form) => {
      if (form) {
        if (t === 'SPS ') name = flags = count = vertices = undefined;
        else if (t === 'VTXA') flags = count = vertices = undefined;
        return;
      }
      if (!p.includes('SPS ')) return;
      if (t === 'NAME') name = pathKey(cstr(b));
      if (t === 'INFO' && p.includes('VTXA') && b.length >= 8) {
        flags = b.readUInt32LE(0);
        count = b.readUInt32LE(4);
        vertices = undefined;
      }
      if (t === 'DATA' && p.includes('VTXA')) vertices = b;
      if (t !== 'INDX' || !vertices || !count || !name || b.length < 4) return;
      const stride = vertices.length / count;
      const n = b.readUInt32LE(0);
      const uv = 12 + (flags & 2 ? 4 : 0) + (flags & 4 ? 12 : 0) + (flags & 8 ? 4 : 0) + (flags & 16 ? 4 : 0);
      if (!Number.isInteger(stride) || stride < 12 || count > 65536 || !n || n % 3) return;
      // Older SPS 0000 lists store 32-bit indices. The web transport uses
      // uint16 throughout, so validate before narrowing the legacy values.
      const legacy=p.at(-1)==='0000';
      if(b.length!==4+n*(legacy?4:2))return;
      const indices=legacy?Buffer.alloc(n*2):b.subarray(4);
      for(let i=0;i<n;i++){
        const index=legacy?b.readUInt32LE(4+i*4):indices.readUInt16LE(i*2);
        if(index>=count||index>65535)return;
        if(legacy)indices.writeUInt16LE(index,i*2);
      }
      const v = Buffer.alloc(count * 24);
      for (let i = 0; i < count; i++) {
        const at = i * stride, dst = i * 24;
        vertices.copy(v, dst, at, at + 12);
        if (uv + 8 <= stride) vertices.copy(v, dst + 12, at + uv, at + uv + 8);
        if (flags & 8) {
          const c = at + 12 + (flags & 2 ? 4 : 0) + (flags & 4 ? 12 : 0);
          if (c + 4 > at + stride) return;
          vertices.copy(v, dst + 20, c, c + 4);
        } else v.writeUInt32LE(0xffbbbbbb, dst + 20);
      }
      const surface=texture.staticSurface?.(name,flags);
      parts.push({ v: v.toString('base64'), i: indices.toString('base64'),
        ...(texture.bump && !blendedLeaves.has(name) && !/_ce\d|emiss|lights?_on|_a1|_a8|_ca\d|grate|foliage/.test(name)
          ? staticFrame(vertices,count,flags,set=>texture.bump(name,null,set,false)) : undefined),
        ...(texture.remastered && blendedLeaves.has(name) ? { blend:true } : {}),
        ...(surface ?? {texture:texture(name)}), light: /_ce\d|emiss|lights?_on/.test(name), cutout: !!surface?.punchout || /_a1|_a8|_ca\d|grate|foliage/.test(name),
        // The legacy transport stores a placeholder in this field when COLOR0
        // is absent. Keep that distinction even if a real color equals 0xffbbbbbb.
        ...texture.baked?.(name,vertices,count,flags),
        ...texture.prop?.(name,vertices,count,flags,indices) });
      vertices = undefined;
    });
  } catch { return []; }
  return parts;
}

function furnishings(layout, cells) {
  if (!layout) return;
  const rooms = new Map(cells.map(room => [room.name,room]));
  try {
    chunks(layout, (tag, data, p, form) => {
      if (tag !== 'NODE' || form) return;
      const template = cstr(data);
      if (!/^object\/(?:static|tangible|building)\//.test(template) || template.includes('/particle/')) return;
      const room = cstr(data,template.length+1);
      const entry = rooms.get(room);
      const at = template.length + room.length + 2;
      if (!entry || data.length < at+48) return;
      const matrix = Array.from({length:12},(_,i)=>data.readFloatLE(at+i*4));
      if (!matrix.every(Number.isFinite)) return;
      entry.props ??= [];
      entry.props.push({ template, matrix });
    });
  } catch { return; }
}

export class Assets {
  #entries = new Map();
  #templates;
  #keys = new Map();
  #dynamicKeys = new Map();
  #characterKeys = new Map();
  #names = new Map();
  #cache = new Map();
  #characters = new Map();
  #total = 0;
  #data;
  #client;
  #edition;
  #keyPrefix;
  #mounts;
  #library;
  #buildings = new Map();
  #indexes = new Map();
  #archives = new Map();
  #invalidIndex;
  constructor(data = process.env.SWG_CLIENT_DATA, client = process.env.SWG_CLIENT, edition = 'historical') {
    if (!['historical','hd'].includes(edition)) throw Error('Unknown visual edition');
    this.#edition = edition;
    if (edition === 'hd' && client) this.#library = openLibrary();
    // Share a stable key space with the decoding worker. A surviving tab
    // must not fetch a different tier's bytes for the same virtual path.
    this.#keyPrefix = this.#library ? 'hd:'+this.#library.id+':' : edition==='hd' ? 'hd:' : '';
    this.#data = edition === 'hd' ? data : undefined;
    this.#client = client;
    for (let sku = 0; client && sku < 4; sku++) {
      const name = 'sku' + sku + '_client.toc';
      const file = join(client, name);
      const meta = {};
      const toc = read(file, client, name, meta);
      let tocStat;
      if (!toc) {
        try { tocStat = lstatSync(file, { throwIfNoEntry: false }); }
        catch { this.#invalidIndex ??= name; continue; }
      }
      if (sku && !toc && !tocStat) continue;
      if (!toc || !indexToc(toc, this.#entries, sku, edition === 'historical')) this.#invalidIndex ??= name;
      else this.#indexes.set(name, meta.stamp);
    }
    if (edition==='hd' && client && !this.#library) this.#mounts = new VisualMounts(client, maxFile);
    this.#templates = crcNames(this.file('misc/object_template_crc_string_table.iff'));
  }

  get edition() { return this.#edition; }
  get overlay() { return this.#library?.status ?? this.#mounts?.status; }

  hasCompanion(name) {
    return this.#library?.hasCompanion(name) === true;
  }

  // This inspection stays on the gateway. No route accepts an asset name.
  sourceInfo(key, { indexedTexture = false } = {}) {
    if (indexedTexture && this.#library) {
      const info = this.#library.textureInfo(key);
      if (info) return info;
    }
    const file = this.#resolveFile(key);
    if (file) return { archive:file.archive, length:file.bytes.length };
  }

  get archiveReady() { return this.#entries.size > 0; }

  // Test the selected TREs directly. Loose files on a developer's computer
  // must never make a broken installation on a playing PC appear usable.
  verifyInstallation() {
    if (this.#invalidIndex) return { issue: 'index', detail: this.#invalidIndex };
    const probes = new Map([
      ['msh', bytes => meshParts(bytes, () => null).length > 0],
      ['mgn', bytes => skinParts(bytes, () => undefined).length > 0],
      ['flr', bytes => floorTriangles(bytes).length > 0],
      ['dds', bytes => decodeDDS(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)).width > 0],
    ]);
    for (const { archive, offset, packed } of this.#entries.values()) {
      this.#archives.set(archive, Math.max(this.#archives.get(archive) || 0, offset + packed));
    }
    const failed = this.checkFiles(true);
    if (failed) return failed;
    // Bound the work even for a damaged installation with thousands of bad entries.
    let model;
    const attempts = new Map();
    for (const [name, entry] of this.#entries) {
      if (!probes.size) break;
      const ext = name.slice(-3);
      const probe = probes.get(ext);
      if (!probe || attempts.get(ext) >= 32) continue;
      attempts.set(ext, (attempts.get(ext) || 0) + 1);
      try {
        const bytes = fromArchive(this.#client, entry);
        if (bytes && probe(bytes)) {
          if (ext === 'mgn') model = this.register(name);
          probes.delete(ext);
        }
      } catch { /* Try another supported asset in this category. */ }
    }
    const table = this.#entries.get('misc/object_template_crc_string_table.iff');
    let templateBytes;
    if (table && this.#templates.size) {
      try { templateBytes = fromArchive(this.#client, table); } catch { return { issue: 'templates' }; }
    }
    if (!table || !this.#templates.size || !crcNames(templateBytes).size) {
      return { issue: 'templates' };
    }
    if (probes.size) return { issue: 'assets', detail: probes.keys().next().value };
    return { count: this.#entries.size, archives: this.#archives.size, model };
  }

  // Recheck before a login, preview or world handoff, even after a successful
  // startup. Drives can be disconnected and installations can be patched.
  checkFiles(openArchives = false) {
    const overlayError = this.#library?.check() ?? this.#mounts?.check();
    if (overlayError) return overlayError;
    for (const [name, stamp] of this.#indexes) {
      try {
        const st = lstatSync(join(this.#client, name), { bigint: true });
        if (st.isFile() && st.nlink === 1n && fileStamp(st) === stamp) continue;
      } catch { /* Treat missing and inaccessible indexes alike. */ }
      return { issue: 'index', detail: name };
    }
    for (const [name, end] of this.#archives) {
      const path = join(this.#client, name);
      let handle;
      try {
        const before = lstatSync(path, { bigint: true });
        if (!before.isFile() || before.nlink !== 1n || before.size < BigInt(end)) {
          return { issue: 'archive', detail: name };
        }
        if (!openArchives) continue;
        handle = openSync(path, openReadFlags);
        const stat = fstatSync(handle, { bigint: true });
        if (stat.isFile() && stat.nlink === 1n && stat.size >= BigInt(end) && sameStat(stat, before)) continue;
      } catch { /* Report the affected archive without exposing system errors. */ }
      finally { if (handle !== undefined) { try { closeSync(handle); } catch {} } }
      return { issue: 'archive', detail: name };
    }
  }
  template(value) { return typeof value === 'number' ? this.#templates.get(value) : value; }

  // Installed world definitions only. Never expose datatables as visual resources.
  environmentTable(id) {
    if (typeof id !== 'string' || !/^[a-z0-9_]{1,48}$/.test(id)) return;
    const entry = this.#entries.get('datatables/environment/' + id + '.iff');
    if (entry && entry.length > 0 && entry.length <= 1024*1024) {
      try { return fromArchive(this.#client,entry); } catch { return; }
    }
  }

  file(name) { return this.#resolveFile(name)?.bytes; }

  // Only the geometry comparison can request this fallback. Never expose
  // the player's archive bytes or accept a path from a browser message.
  #original(path) {
    try { return fromArchive(this.#client, this.#entries.get(path)); }
    catch { return; }
  }

  // Diagnostics and rendering must agree even after a damaged override
  // falls back. Keep the byte buffer out of the diagnostic return value.
  #resolveFile(name) {
    if (!name || typeof name !== 'string') return;
    name = pathKey(name);
    if ((name !== 'camera/freechasecamera.iff' && name !== interiorTable && !validName.test(name)) || !archiveKey(name) || name.length > 250) return;
    const base = this.#entries.get(name);
    const selected = (bytes, archive) => bytes && { bytes, archive };
    // Metadata can change template IDs, equipment, layouts and scene content.
    // Historical accepts no external fallback, including data-only readers.
    if (this.#edition === 'historical') {
      if (!this.#client || !base) return;
      try { return selected(fromArchive(this.#client,base), base.archive); }
      catch { return; }
    }
    const developer = () => this.#data && !name.includes('..') && selected(read(join(this.#data, name), this.#data, name), 'developer');
    if (!this.#client) return developer();
    if (this.#library) {
      // Mixing a previous install's loose assets with the managed library
      // could join a model to an entirely different set of shader slots.
      const entry = this.#library.read(name);
      if (entry) return entry;
      const alias = this.#library.alias(name);
      if (alias && typeof alias === 'object' && typeof alias.path === 'string' && typeof alias.sha256 === 'string') {
        const target = this.#entries.get(alias.path);
        if (target) {
          let bytes;
          try { bytes = fromArchive(this.#client, target); } catch { bytes = undefined; }
          if (bytes && createHash('sha256').update(bytes).digest('hex') === alias.sha256)
            return selected(bytes, target.archive);
        }
      }
    }
    if (this.#mounts) {
      const override = this.#mounts.resolve(name, base);
      if (override?.deleted) return;
      if (override) {
        try {
          let bytes;
          if (override.loose) {
            const rel = relative(this.#client, override.loose).replaceAll('\\', '/');
            if (rel && !isAbsolute(rel) && !rel.split('/').includes('..')) {
              bytes = read(override.loose, this.#client, rel);
            }
          } else {
            bytes = fromArchive(this.#client, override);
          }
          if (bytes && bytes.length === override.length) return selected(bytes, override.archive);
        } catch { /* Use the stock member if a replacement cannot be read. */ }
      }
    }
    // Keep developer metadata discovery in the HD reader.
    const visual = /^(?:appearance|texture|shader|palette|terrain|effect|pixel_program|vertex_program)\//.test(name);
    try {
      if (!visual) {
        const local = developer() || selected(read(join(this.#client,name), this.#client, name), 'root');
        if (local) return local;
      }
      if (base) return selected(fromArchive(this.#client,base), base.archive);
    } catch { return; }
  }

  building(template) {
    const detailed=this.#edition==='historical';
    if (this.#buildings.has(template)) return this.#buildings.get(template);
    const definition = this.file(template)?.toString('latin1') || '';
    const ref = definition.match(/appearance[\\/](?:(?!appearance[\\/])[\w ./\\-])+\.pob/i)?.[0];
    const pob=this.file(ref),cells=portalCells(pob);
    const lookup = detailed ? readInteriorFog(this.file(interiorTable)) : undefined;
    const layout = definition.match(/interiorlayout[\\/](?:(?!interiorlayout[\\/])[\w ./\\-])+\.ilf/i)?.[0];
    const contents=this.file(layout);
    furnishings(contents, cells);
    for (const room of cells) {
      const state = lookup?.(ref,room.name,n=>this.register(n));
      if (state) {
        const {environment,...fog}=state;
        room.fog=fog;
        if(environment)room.environment=environment;
      }
      if (!detailed) delete room.lights;
      room.triangles = floorTriangles(this.file(room.floor));
      room.model = this.register(room.mesh);
    }
    if (this.#buildings.size >= 4) this.#buildings.delete(this.#buildings.keys().next().value);
    this.#buildings.set(template,cells);
    return cells;
  }

  object(template) {
    if (!template) return undefined;
    if (this.#names.has(template)) {
      const hit = this.#names.get(template);
      this.#names.delete(template);
      this.#names.set(template, hit);
      return hit;
    }
    const record = this.file(template);
    const raw = record?.toString('latin1');
    let path = raw?.match(/appearance[\\/](?:(?!appearance[\\/])[\w ./\\-])+\.(?:apt|lod|msh|sat)/i)?.[0];
    if (!path) {
      const portal = raw?.match(/appearance[\\/](?:(?!appearance[\\/])[\w ./\\-])+\.pob/i)?.[0];
      if (portal) path = portalCells(this.file(portal))[0]?.mesh;
      else if (this.#library && this.#edition==='hd')
        path = inheritedStatic(template,record,name=>this.#original(name));
    }
    const model = this.register(path);
    lruSet(this.#names, template, model, maxNameCache);
    return model;
  }

  character(template, wearables = [], values) {
    const description = JSON.stringify([template, values, ...wearables]);
    let key = this.#characters.get(description);
    if (key) {
      this.#characters.delete(description);
      this.#characters.set(description, key);
      if (this.#characterKeys.has(key)) {
        const entry = this.#characterKeys.get(key);
        this.#characterKeys.delete(key);
        this.#characterKeys.set(key, entry);
      }
    } else {
      key = createHash('sha256').update(this.#keyPrefix).update(description).digest('hex').slice(0, 24);
      if (this.#characters.size >= maxNameCache) {
        const oldest = this.#characters.keys().next().value;
        const oldKey = this.#characters.get(oldest);
        this.#characters.delete(oldest);
        if (oldKey && oldKey !== key) this.#characterKeys.delete(oldKey);
      }
      this.#characters.set(description, key);
      const clonedValues = values && typeof values === 'object' ? structuredClone(values) : values;
      lruSet(this.#characterKeys, key, { template, wearables: wearables.slice(), values: clonedValues }, maxNameCache);
    }
    return key;
  }

  register(path) {
    if (!path || typeof path !== 'string') return;
    path = pathKey(path);
    const key = createHash('sha256').update(this.#keyPrefix).update(path).digest('hex').slice(0, 24);
    if (this.#entries.has(path) || this.hasCompanion(path)) this.#keys.set(key, path);
    else lruSet(this.#dynamicKeys, key, path, maxNameCache);
    return key;
  }

  #lookupKey(key) {
    return this.#keys.get(key) ?? this.#dynamicKeys.get(key) ?? this.#characterKeys.get(key);
  }

  sourceFor(key) { return this.#lookupKey(key); }

  resource(key) {
    if (this.#cache.has(key)) {
      const hit = this.#cache.get(key);
      this.#cache.delete(key);
      this.#cache.set(key, hit);
      return hit;
    }
    const source = this.#lookupKey(key);
    if (!source) return;
    let data;
    const texture = (name, shader) => this.register(textureName(shader || this.file(name)));
    texture.remastered = this.#edition === 'hd';
    if(texture.remastered && this.#library && typeof source==='string'){
      texture.staticSurface=(name,flags)=>{
        const shader=this.file(name);
        const key=texture(name,shader);
        const p=key && !blendedLeaves.has(name) && originalPunchout(shader,n=>this.file(n),true);
        if(p && p.main===this.sourceFor(key))return {texture:key,punchout:{alpha:p.alpha,clamp:p.clamp}};
        if(key && this.#library.status.library==='full' &&
           exteriorAlpha(source,this.sourceFor(key),flags,shader,n=>this.file(n),true))
          return {texture:key,exteriorAlpha:true};
        if(key && source==='appearance/decd_windswept.apt'){
          const leaf=windsweptSurface(source,name,shader,this.sourceFor(key),flags);
          if(leaf)return {texture:key,...leaf};
        }
        return {texture:key};
      };
    }
    if(!texture.remastered)texture.baked=(name,vertices,count,flags)=>
      bakedSubset(this.file(name),vertices,count,flags,n=>this.file(n),n=>this.register(n));
    if(!texture.remastered)texture.actor=shader=>originalActorInfo(shader,n=>this.file(n),n=>this.register(n));
    if(texture.remastered)texture.bump=(name,shader,set,skinned)=>
      this.register(normalName(shader || this.file(name),set,skinned));
    texture.prop=(name,vertices,count,flags)=>
      displayProp(n=>this.file(n),n=>this.register(n),name,vertices,count,flags,!texture.remastered);
    if (typeof source === 'object') {
      const avatar = characterModel(name => this.file(name), texture, source.template, source.wearables, source.values);
      if (!avatar?.parts.length) return;
      data = { type: 'application/json', bytes: gzipSync(JSON.stringify(avatar), { level: 1 }), encoding: 'gzip' };
    } else if (source.endsWith('.dds')) {
      const tex = this.file(source);
      if (!tex || tex.toString('ascii', 0, 4) !== 'DDS ') return;
      data = { type: 'application/octet-stream', bytes: tex };
    } else {
      let resolved=source;
      let mesh = this.file(resolved);
      for (let i = 0; i < 3 && mesh && !['MESH','SKMG'].includes(mesh.toString('ascii', 8, 12)); i++) {
        const refs = mesh.toString('latin1').match(/(?:appearance[\\/])?(?:mesh|lod)[\\/](?:(?!(?:appearance[\\/])?(?:mesh|lod)[\\/])[\w ./\\-])+\.(?:msh|lod|mgn|lmg)/ig);
        const ref = refs?.find(n => /_l0\./i.test(n)) || refs?.[0];
        if (!ref) break;
        const normalizedRef=pathKey(ref);
        resolved=normalizedRef.startsWith('appearance/') ? normalizedRef : 'appearance/' + normalizedRef;
        mesh=this.file(resolved);
      }
      const convert = mesh?.toString('ascii',8,12)==='SKMG' ? skinParts : meshParts;
      const exterior=this.#library && texture.remastered && convert===meshParts
        ? exteriorParts(resolved,mesh,n=>this.file(n),b=>meshParts(b,texture)) : undefined;
      const parts = exterior ?? convert(mesh, texture);
      data = { type: 'application/json', bytes: gzipSync(JSON.stringify(parts), { level: 1 }), encoding: 'gzip' };
    }
    while (this.#total + data.bytes.length > 48 * 1024 * 1024 && this.#cache.size) {
      const first = this.#cache.keys().next().value;
      this.#total -= this.#cache.get(first).bytes.length;
      this.#cache.delete(first);
    }
    this.#total += data.bytes.length;
    this.#cache.set(key, data);
    return data;
  }
}

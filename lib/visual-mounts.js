// Server-side only. Resolve the visual overlay from the selected local install.
// The browser never supplies paths, include directives or archive offsets.
import { constants, opendirSync, closeSync, fstatSync, lstatSync, openSync, readSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

const MiB = 1024 * 1024;
const directoryLimit = 32 * MiB;
const entryLimit = 500000;
const configNames = ['live.cfg', 'client.cfg', 'custom.cfg'];
const extensions = /\.(?:msh|dds|sht|lod|apt|pob|flr|iff|ws|ilf|cmp|sat|lmg|mgn|skt|ans|cdf|pal|stf|lat|eft|psh|vsh|trn|tga)$/;
const segment = /^[a-z0-9_-][a-z0-9_. -]*[a-z0-9_-]$|^[a-z0-9_-]$/i;
const permitted = s => segment.test(s) && !s.includes('..') && !/^(?:aux|con|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s);
const normalized = s => s.replaceAll('\\','/').toLowerCase();

const openReadFlags = (constants.O_RDONLY ?? 0) | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const openDirFlags = (constants.O_RDONLY ?? 0) | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0);
function exact(handle, offset, bytes) {
  const result = Buffer.allocUnsafe(bytes);
  let pos = 0;
  while (pos < bytes) {
    const n = readSync(handle, result, pos, bytes - pos, offset + pos);
    if (!n) throw Error('Truncated archive');
    pos += n;
  }
  return result;
}

function decodeTable(bytes, method, expected) {
  if (method === 2) bytes = inflateSync(bytes, { maxOutputLength: expected });
  else if (method !== 0) throw Error('Unsupported table');
  if (bytes.length !== expected) throw Error('Table size');
  return bytes;
}

// Two stock virtual names have a second dot before the extension. They
// are archive keys only. The separate loose-file path rules still reject them.
export function archiveKey(name) {
  if (typeof name !== 'string' || !name || name.startsWith('/') || /[\x00-\x1f\x7f\\:]/.test(name)) return false;
  return !name.includes('..') || name === 'texture/echo_base_signs..dds' ||
    name === 'texture/frn_all_painting_256x256_temple_blue_leaf..dds';
}

// TREE 0005 has two independently compressed tables, unlike the SKU TOC.
// Offsets in the directory refer to the archive, name offsets to expanded names.
export function readTree(handle, archive, size, priority, maxFile, sku = undefined) {
  const header = exact(handle, 0, 36);
  const [count, start, tableMethod, tableSize, nameMethod, nameSize, expanded] =
    Array.from({ length: 7 }, (_,i) => header.readUInt32LE(8+4*i));
  if (header.toString('latin1',0,8) !== 'EERT5000' || !count || count > entryLimit ||
      !Number.isSafeInteger(size) || size < 36 ||
      start < 36 || !tableSize || !nameSize || !expanded ||
      Math.max(tableSize,nameSize,expanded) > directoryLimit ||
      (tableMethod === 0 && tableSize !== count * 24) ||
      (nameMethod === 0 && nameSize !== expanded) ||
      start + tableSize + nameSize > size) throw Error('Tree header');
  const rows = decodeTable(exact(handle, start, tableSize), tableMethod, count*24);
  const names = decodeTable(exact(handle, start+tableSize, nameSize), nameMethod, expanded);
  const items = new Map();
  const hasSku = sku !== undefined;
  for (let i=0; i<count; i++) {
    const at = i*24;
    const ptr = rows.readUInt32LE(at+20);
    if (ptr >= names.length) throw Error('Tree name offset');
    const limit = Math.min(ptr + 512, names.length);
    let end = ptr;
    while (end < limit && names[end] !== 0) end++;
    if (end === limit) throw Error('Tree name length');
    if (end === ptr || end - ptr > 250) continue;
    const key = normalized(names.toString('latin1', ptr, end));
    if (!extensions.test(key) || !archiveKey(key)) continue;
    const length = rows.readUInt32LE(at+4);
    const offset = rows.readUInt32LE(at+8);
    const method = rows.readUInt32LE(at+12);
    const packed = method === 0 ? length : rows.readUInt32LE(at+16);
    // A direct TRE tombstone explicitly hides a lower priority file.
    if (!length) items.set(key, hasSku ? { archive, priority, deleted:true, sku } : { archive, priority, deleted:true });
    else if (offset < 36 || !packed || offset+packed > start) throw Error('Tree member range');
    else if ((method === 0 || method === 2) && Math.max(length,packed) <= maxFile)
      items.set(key, hasSku ? { archive, priority, method, offset, length, packed, sku } : { archive, priority, method, offset, length, packed });
  }
  return items;
}

function definition(text, file, requests, priorities) {
  let shared = false;
  for (let raw of text.split(/\r?\n/)) {
    const line = raw.replace(/[#;].*$/,'').trim();
    if (line.startsWith('[')) { shared = /^\[SharedFile\]$/i.test(line); continue; }
    if (!shared) continue;
    const maximum = /^maxSearchPriority\s*=\s*(\d{1,4})$/i.exec(line);
    if (maximum) { priorities.max = Number(maximum[1]); continue; }
    const m = /^search(Tree|Path|TOC)_(0[0-3])_(\d{1,4})\s*=\s*(.+)$/i.exec(line);
    if (!m) continue;
    const [,kind,sku,number,rawName] = m;
    const name = rawName.replace(/^"(.*)"$/,'$1').trim();
    const type = kind.toLowerCase();
    if (type === 'toc') {
      if (name.toLowerCase() === 'sku'+Number(sku)+'_client.toc') priorities.sku[Number(sku)] = Number(number);
      continue;
    }
    const parts = name.split(/[\\/]/);
    if (!parts.every(permitted) || parts.length>6 || name.length>220 ||
        (type==='tree' && (parts.length!==1 || !/\.tre$/i.test(name)))) continue;
    requests.push({ file, type, sku:Number(sku), priority:Number(number), name:parts.join('/') });
  }
}

// Only auto-discover this project's published, ordered archive set. A custom
// configuration wins over auto-discovery, including intentionally partial sets.
function projectPriority(name, wide = false, extended = false) {
  if (/^akilleez_hd_compat_source\.tre$/i.test(name)) return extended ? 99 : 89;
  const key = /^akilleez_hd_(core_tex|wave2_geom)_(\d\d)\.tre$/i.exec(name);
  if (!key) return 0;
  const texture = key[1].toLowerCase() === 'core_tex';
  const index = Number(key[2]);
  if (texture) return index >= 1 && index <= (extended ? 26 : 24) ? 59 + index : 0;
  // Published 23/24-shard texture sets use geometry 85..88. An older
  // five-part geometry install may leave a stale 05 alongside those four.
  return index >= 1 && index <= (wide ? 4 : 5) ? (extended ? 94 : wide ? 84 : 83) + index : 0;
}

function localFile(root, relative, isDirectory=false, throwOnError=false) {
  if (typeof root !== 'string' || !root || root.includes('\x00') || typeof relative !== 'string' || !relative) return;
  const parts = relative.split('/');
  let path = root, stat;
  for (let i = 0; i < parts.length; i++) {
    if (!permitted(parts[i])) return;
    path = join(path,parts[i]);
    try { stat = lstatSync(path,{throwIfNoEntry:false,bigint:true}); }
    catch (e) { if (throwOnError) throw e; return; }
    if (!stat || stat.isSymbolicLink() ||
        (isDirectory || i < parts.length-1 ? !stat.isDirectory() : (!stat.isFile() || stat.nlink !== 1n))) return;
  }
  return {path,stat};
}
function stamp(stat) { return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`; }

// Inspect only configured art subdirectories. Never walk a full installation
// or follow a link. This recognizes a loose-only pack without indexing every DDS.
function hasLooseArt(folder, name, limit) {
  const todo = ['texture','appearance','shader'].map(type=>name+'/'+type);
  let remaining = 8192;
  while (todo.length && remaining>0) {
    const dir=todo.pop();
    const parent=localFile(folder,dir,true);
    if (!parent) continue;
    let fd, stream;
    try {
      if (constants.O_DIRECTORY) {
        fd = openSync(parent.path, openDirFlags);
        const opened = fstatSync(fd, { bigint: true });
        if (!opened.isDirectory() || opened.dev !== parent.stat.dev || opened.ino !== parent.stat.ino) continue;
      }
      stream = opendirSync(process.platform === 'linux' && fd !== undefined ? '/proc/self/fd/' + fd : parent.path);
      if (fd === undefined || process.platform !== 'linux') {
        const after = lstatSync(parent.path, { throwIfNoEntry: false, bigint: true });
        if (!after || after.isSymbolicLink() || !after.isDirectory() ||
            after.dev !== parent.stat.dev || after.ino !== parent.stat.ino) continue;
      }
      let entry;
      while (remaining-- > 0 && (entry=stream.readSync())) {
        if (!permitted(entry.name)) continue;
        const key=dir+'/'+entry.name;
        if (entry.isDirectory() && dir.split('/').length<12) todo.push(key);
        if (!entry.isFile() || !extensions.test(entry.name.toLowerCase())) continue;
        const child=localFile(folder,key);
        const size=child && Number(child.stat.size);
        if (size>0 && size<=limit) return true;
      }
    } catch { continue; } finally {
      if (stream) { try { stream.closeSync(); } catch {} }
      if (fd !== undefined) { try { closeSync(fd); } catch {} }
    }
  }
  return false;
}

export class VisualMounts {
  #client;
  #trees = new Map();
  #paths = [];
  #files = new Map();
  #status;
  #max;
  #priority = { sku:[0,1,2,3], max:20 };
  constructor(folder, maxFile) {
    this.#client = folder;
    this.#max = maxFile;
    const requests=[];
    let mounted=0, missing=0, project=0, visuals=0, total=0, loose=0;
    for (const file of configNames) {
      const source = localFile(folder,file);
      this.#files.set(file,source && stamp(source.stat));
      if (!source || source.stat.size > BigInt(MiB)) continue;
      let h, hasError = false;
      try {
        h=openSync(source.path,openReadFlags);
        const hstat = fstatSync(h,{bigint:true});
        if (!hstat.isFile() || hstat.nlink !== 1n || stamp(hstat)!==stamp(source.stat)) continue;
        const bytes = exact(h,0,Number(source.stat.size));
        const after = fstatSync(h,{bigint:true});
        if (!after.isFile() || after.nlink !== 1n || stamp(after)!==stamp(hstat)) continue;
        definition(bytes.toString('utf8'),file,requests,this.#priority);
      } catch { hasError = true; continue; }
      finally { if (h!==undefined) { try { closeSync(h); } catch (e) { if (!hasError) throw e; } } }
    }
    if (!requests.some(r=>r.file==='custom.cfg' && r.type==='tree' && projectPriority(r.name,false,true))) {
      let files = [];
      try {
        const dirStat = lstatSync(folder, { bigint: true });
        if (dirStat.isDirectory() && !dirStat.isSymbolicLink()) files = readdirSync(folder);
      } catch { files = []; }
      const nonEmpty = new Map();
      const isNonEmpty = name => {
        let ok = nonEmpty.get(name);
        if (ok === undefined) {
          ok = (localFile(folder, name)?.stat.size ?? 0n) > 0n;
          nonEmpty.set(name, ok);
        }
        return ok;
      };
      const wide = files.some(name => /^akilleez_hd_core_tex_2[34]\.tre$/i.test(name) && isNonEmpty(name));
      // Ignore stale 25/26 or a stray fifth geometry pack. Only the complete
      // 26-texture drop-in uses the later 95..99 geometry and compatibility
      // priorities. Explicit search trees retain their supplied priorities.
      let extended = false;
      if (wide && files.some(name => /^akilleez_hd_core_tex_26\.tre$/i.test(name) && isNonEmpty(name))) {
        const seen = new Set();
        for (const name of files) {
          if (projectPriority(name, true, true) && isNonEmpty(name)) seen.add(name.toLowerCase());
        }
        extended = seen.size === 31;
      }
      for (const name of files) {
        const priority = projectPriority(name,wide,extended);
        if (priority) requests.push({ file:'auto', type:'tree', sku:0, priority, name });
      }
    }
    // Match TreeFile::addSearchNode. Within a priority the last inserted
    // source wins. Install order is SKU, then paths, trees and TOCs.
    requests.sort((a,b)=>a.priority-b.priority || a.sku-b.sku ||
        Number(a.type==='tree')-Number(b.type==='tree'));
    for (const request of requests) {
      const { file, type, name, priority, sku } = request;
      if (file!=='auto' && priority>this.#priority.max) continue;
      if (mounted+missing+this.#paths.length >= 256) throw Error('Mount limit');
      const local = localFile(folder,name,type==='path');
      const custom = file==='custom.cfg' || file==='auto';
      if (!local) { missing++; continue; }
      if (type==='path') {
        if (custom && hasLooseArt(folder,name,maxFile)) loose++;
        this.#paths.unshift({ name, priority, sku });
        this.#files.set(name,stamp(local.stat));
        continue;
      }
      let h, stat, items, hasError = false;
      try {
        h = openSync(local.path,openReadFlags);
        stat=fstatSync(h,{bigint:true});
        if (!stat.isFile() || stat.nlink !== 1n || stamp(stat)!==stamp(local.stat)) throw Error('Tree changed');
        items=readTree(h,name,Number(stat.size),priority,maxFile,sku);
        const after=fstatSync(h,{bigint:true});
        if (!after.isFile() || after.nlink !== 1n || stamp(after)!==stamp(stat)) throw Error('Tree changed');
      } catch { hasError = true; missing++; continue; }
      finally { if(h!==undefined){ try { closeSync(h); } catch (e) { if (!hasError) throw e; } } }
      if (total+items.size>entryLimit*2) throw Error('Index limit');
      total+=items.size;
      this.#files.set(name,stamp(stat));
      for (const [path,entry] of items) {
        this.#trees.set(path,entry);
        if (custom && !entry.deleted && (path.startsWith('appearance/') || path.startsWith('texture/') || path.startsWith('shader/'))) visuals++;
      }
      if (projectPriority(name,false,true)) project++;
      mounted++;
    }
    this.#status = Object.freeze({ mounted, project, missing, visuals, loose, paths:this.#paths.length });
  }

  get status() { return this.#status; }

  check() {
    for (const [key,value] of this.#files) {
      let file;
      try { file = localFile(this.#client,key,this.#paths.some(p=>p.name===key),true); }
      catch { return {issue:'index',detail:key}; }
      if ((file && stamp(file.stat)) !== value) return {issue:'index',detail:key};
    }
  }

  // Return a server-only entry, never expose filenames or loose roots to HTTP.
  resolve(name, stock) {
    if (typeof name !== 'string') return;
    name = normalized(name);
    if (!archiveKey(name)) return;
    const root=localFile(this.#client,name);
    const rootSize=root && Number(root.stat.size);
    if (rootSize>0 && rootSize<=this.#max)
      return { loose:root.path, archive:'root', priority:this.#priority.max+1, length:rootSize };
    let hit=this.#trees.get(name);
    const priority = stock ? (Number.isInteger(stock.sku) && stock.sku >= 0 && stock.sku < this.#priority.sku.length ? this.#priority.sku[stock.sku] : Infinity) : -1;
    if (hit && (hit.priority<priority || (hit.priority===priority && hit.sku<=stock.sku))) hit=undefined;
    for (const p of this.#paths) {
      if (p.priority<priority || (p.priority===priority && p.sku<=stock.sku) ||
          (hit && (p.priority<hit.priority || (p.priority===hit.priority && p.sku<=hit.sku)))) break;
      const local=localFile(this.#client,p.name+'/'+name);
      const size=local && Number(local.stat.size);
      if (size>0 && size<=this.#max)
        return { loose:local.path, archive:p.name, priority:p.priority, length:size };
    }
    return hit;
  }
}

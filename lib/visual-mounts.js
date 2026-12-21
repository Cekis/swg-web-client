// Server-side only. Resolve the visual overlay from the selected local install.
// The browser never supplies paths, include directives or archive offsets.
import { opendirSync, closeSync, fstatSync, lstatSync, openSync, readSync, readdirSync } from 'node:fs';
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

function exact(handle, offset, bytes) {
  const result = Buffer.alloc(bytes);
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
  return !name.includes('..') || name === 'texture/echo_base_signs..dds' ||
    name === 'texture/frn_all_painting_256x256_temple_blue_leaf..dds';
}

// TREE 0005 has two independently compressed tables, unlike the SKU TOC.
// Offsets in the directory refer to the archive, name offsets to expanded names.
export function readTree(handle, archive, size, priority, maxFile) {
  const header = exact(handle, 0, 36);
  const [count, start, tableMethod, tableSize, nameMethod, nameSize, expanded] =
    Array.from({ length: 7 }, (_,i) => header.readUInt32LE(8+4*i));
  if (header.toString('latin1',0,8) !== 'EERT5000' || !count || count > entryLimit ||
      start < 36 || !tableSize || !nameSize || !expanded ||
      Math.max(tableSize,nameSize,expanded) > directoryLimit ||
      start + tableSize + nameSize > size) throw Error('Tree header');
  const rows = decodeTable(exact(handle, start, tableSize), tableMethod, count*24);
  const names = decodeTable(exact(handle, start+tableSize, nameSize), nameMethod, expanded);
  const items = new Map();
  for (let i=0; i<count; i++) {
    const at = i*24;
    const ptr = rows.readUInt32LE(at+20);
    if (ptr >= names.length) throw Error('Tree name offset');
    const end = names.subarray(ptr,ptr+512).indexOf(0);
    if (end < 0) throw Error('Tree name length');
    const key = normalized(names.toString('latin1', ptr, ptr+end));
    if ((!extensions.test(key) && !(key==='appearance/pt_flocking_dragonfly_01.prt'&&process.env.SWG_RORI_DRAGONFLIES==='1')) || key.length > 250 || !archiveKey(key)) continue;
    const length = rows.readUInt32LE(at+4);
    const offset = rows.readUInt32LE(at+8);
    const method = rows.readUInt32LE(at+12);
    const packed = method === 0 ? length : rows.readUInt32LE(at+16);
    // A direct TRE tombstone explicitly hides a lower priority file.
    if (!length) items.set(key,{ archive, priority, deleted:true });
    else if (offset < 36 || !packed || offset+packed > start) throw Error('Tree member range');
    else if ((method === 0 || method === 2) && Math.max(length,packed) <= maxFile)
      items.set(key,{ archive, priority, method, offset, length, packed });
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

function localFile(root, relative, isDirectory=false) {
  const parts = relative.split('/');
  let path = root, stat;
  for (let i = 0; i < parts.length; i++) {
    if (!permitted(parts[i])) return;
    path = join(path,parts[i]);
    stat = lstatSync(path,{throwIfNoEntry:false});
    if (!stat || stat.isSymbolicLink() ||
        (isDirectory || i < parts.length-1 ? !stat.isDirectory() : !stat.isFile())) return;
  }
  return {path,stat};
}
function stamp(stat) { return [stat.dev,stat.ino,stat.size,stat.mtimeMs].join('/'); }

// Inspect only configured art subdirectories. Never walk a full installation
// or follow a link. This recognizes a loose-only pack without indexing every DDS.
function hasLooseArt(folder, name, limit) {
  const todo = ['texture','appearance','shader'].map(type=>name+'/'+type);
  let remaining = 8192;
  while (todo.length && remaining>0) {
    const dir=todo.pop();
    const parent=localFile(folder,dir,true);
    if (!parent) continue;
    const stream=opendirSync(parent.path);
    try {
      let entry;
      while (remaining-- > 0 && (entry=stream.readSync())) {
        if (!permitted(entry.name)) continue;
        const key=dir+'/'+entry.name;
        if (entry.isDirectory() && dir.split('/').length<12) todo.push(key);
        if (!entry.isFile() || !extensions.test(entry.name.toLowerCase())) continue;
        const child=localFile(folder,key);
        if (child && child.stat.size>0 && child.stat.size<=limit) return true;
      }
    } finally { stream.closeSync(); }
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
      if (!source || source.stat.size > MiB) continue;
      const h=openSync(source.path,'r');
      try {
        definition(exact(h,0,source.stat.size).toString('utf8'),file,requests,this.#priority);
      } finally { closeSync(h); }
    }
    if (!requests.some(r=>r.file==='custom.cfg' && projectPriority(r.name,false,true))) {
      const files = readdirSync(folder);
      const wide = files.some(name => /^akilleez_hd_core_tex_2[34]\.tre$/i.test(name)
        && localFile(folder,name)?.stat.size > 0);
      // Ignore stale 25/26 or a stray fifth geometry pack. Only the complete
      // 26-texture drop-in uses the later 95..99 geometry and compatibility
      // priorities. Explicit search trees retain their supplied priorities.
      const extended = wide && files.some(name=>/^akilleez_hd_core_tex_26\.tre$/i.test(name)) &&
        new Set(files.filter(name=>projectPriority(name,true,true) &&
          localFile(folder,name)?.stat.size>0).map(name=>name.toLowerCase())).size===31;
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
      let h;
      try {
        h = openSync(local.path,'r');
        const stat=fstatSync(h);
        if (stamp(stat)!==stamp(local.stat)) throw Error('Tree changed');
        const items=readTree(h,name,stat.size,priority,maxFile);
        total+=items.size;
        if (total>entryLimit*2) throw Error('Index limit');
        this.#files.set(name,stamp(stat));
        for (const [path,entry] of items) {
          this.#trees.set(path,{ ...entry, sku });
          if (custom && !entry.deleted && /^(?:appearance|texture|shader)\//.test(path)) visuals++;
        }
        if (projectPriority(name,false,true)) project++;
        mounted++;
      } catch { missing++; }
      finally { if(h!==undefined)closeSync(h); }
    }
    this.#status = Object.freeze({ mounted, project, missing, visuals, loose, paths:this.#paths.length });
  }

  get status() { return this.#status; }

  check() {
    for (const [key,value] of this.#files) {
      const file = localFile(this.#client,key,this.#paths.some(p=>p.name===key));
      if ((file && stamp(file.stat)) !== value) return {issue:'index',detail:key};
    }
  }

  // Return a server-only entry, never expose filenames or loose roots to HTTP.
  resolve(name, stock) {
    const root=localFile(this.#client,name);
    if (root && root.stat.size>0 && root.stat.size<=this.#max)
      return { loose:root.path, archive:'root', priority:this.#priority.max+1, length:root.stat.size };
    let hit=this.#trees.get(name);
    const priority = stock ? this.#priority.sku[stock.sku] : -1;
    if (hit && (hit.priority<priority || (hit.priority===priority && hit.sku<=stock.sku))) hit=undefined;
    for (const p of this.#paths) {
      if (p.priority<priority || (p.priority===priority && p.sku<=stock.sku) ||
          (hit && (p.priority<hit.priority || (p.priority===hit.priority && p.sku<=hit.sku)))) break;
      const local=localFile(this.#client,p.name+'/'+name);
      if (local && local.stat.size>0 && local.stat.size<=this.#max)
        return { loose:local.path, archive:p.name, priority:p.priority, length:local.stat.size };
    }
    return hit;
  }
}

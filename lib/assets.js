// Local data only. Never accept filenames or archive offsets from the browser.
import { readFileSync, openSync, closeSync, readSync, statSync, fstatSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { chunks } from './iff.js';
import { decodeDDS } from '../public/dds.js';
import { characterModel, skinParts } from './characters.js';
export { chunks };

const maxFile = 32 * 1024 * 1024;
const validName = /^(?:string\/en|abstract\/slot\/arrangement|appearance|palette|customization|clientdata|shader|texture|object|misc|snapshot|interiorlayout)\/[a-z0-9_./ -]+$/;
const raster = /^[a-z0-9_ -]+\.tre$/i;
const pathKey = name => name.replaceAll('\\', '/').toLowerCase();
const cstr = (b, offset = 0) => {
  const end = b.indexOf(0, offset);
  return b.toString('latin1', offset, end < 0 ? b.length : end);
};
function read(path) {
  try {
    if (statSync(path).size <= maxFile) return readFileSync(path);
  } catch {}
}

export function crcNames(file) {
  const names = new Map();
  if (!file) return names;
  const fields = {};
  chunks(file, (tag, data, parent, form) => { if (!form) fields[tag] = data; });
  const { CRCT, STRT, STNG } = fields;
  if (CRCT && STRT && STNG) {
    for (let p = 0; p + 4 <= Math.min(CRCT.length, STRT.length); p += 4) {
      names.set(CRCT.readUInt32LE(p), cstr(STNG, STRT.readUInt32LE(p)));
    }
  }
  return names;
}

export function indexToc(toc, entries) {
  if (!toc || toc.length < 36 || toc.toString('latin1', 0, 8) !== ' COT1000') return;
  if (toc.readUInt32LE(8) !== 0) return;
  const count = toc.readUInt32LE(12);
  const start = 36 + toc.readUInt32LE(32);
  const files = toc.toString('latin1', 36, start).split('\0');
  let nameAt = start + count * 24;
  if (nameAt > toc.length) return;
  for (let i = 0; i < count; i++) {
    const at = start + 24 * i;
    const end = toc.indexOf(0, nameAt);
    if (end < 0) return;
    const name = pathKey(toc.toString('latin1', nameAt, end));
    nameAt = end + 1;
    if (!/\.(?:msh|dds|sht|lod|apt|pob|flr|iff|ws|ilf|cmp|sat|lmg|mgn|skt|ans|cdf|pal|stf)$/.test(name)) continue;
    const archive = files[toc.readUInt16LE(at + 2)];
    const length = toc.readUInt32LE(at + 16);
    const packed = toc.readUInt32LE(at + 20) || length;
    if (!archive || !raster.test(archive) || !length || length > maxFile || packed > maxFile) continue;
    entries.set(name, { archive, method: toc[at], offset: toc.readUInt32LE(at + 12), length, packed });
  }
  return count > 0;
}

function fromArchive(folder, entry) {
  if (!entry) return;
  const { archive, method, offset, length, packed } = entry;
  const handle = openSync(join(folder, archive), 'r');
  try {
    const bytes = Buffer.alloc(packed);
    if (readSync(handle, bytes, 0, packed, offset) !== packed) return;
    const data = method === 2 ? inflateSync(bytes, { maxOutputLength: length }) : bytes;
    if (data.length === length) return data;
  } finally {
    closeSync(handle);
  }
}

export function floorTriangles(buffer) {
  if (!buffer) return [];
  let vertices, indices;
  chunks(buffer, (t, data) => {
    if (t === 'VERT') vertices = data;
    if (t === 'TRIS') indices = data;
  });
  if (!vertices || !indices) return [];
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
  chunks(buffer, (tag, bytes, parents, form) => {
    if (!form || tag !== 'CELL') return;
    const cell = { index: result.length, links: [] };
    chunks(bytes, (t, b, stack, subform) => {
      if (t === 'DATA' && stack.length === 1 && b.length > 5) {
        cell.name = cstr(b, 5);
        const refs = b.toString('latin1').match(/appearance[\\/][a-zA-Z0-9_ ./\\-]+\.(?:msh|flr|lod|apt|cmp)/gi) || [];
        cell.mesh = refs.find(n => !n.endsWith('.flr'));
        cell.floor = refs.find(n => n.endsWith('.flr'));
      } else if (!subform && stack.at(-1) === 'PRTL' && t === '0004' && b.length >= 10 && b[0]) {
        const destination = b.readInt32LE(6);
        if (destination > 0) cell.links.push(destination);
      }
    });
    result.push(cell);
    return false;
  });
  return result;
}

function textureName(shader) {
  let main, fallback, tag;
  if (!shader) return;
  chunks(shader, (t, data, parents) => {
    if (!parents.includes('TXM ')) return;
    if (t === 'DATA') tag = data.toString('ascii', 0, 4);
    if (t === 'NAME') {
      const path = pathKey(cstr(data));
      if (!path.endsWith('.dds')) return;
      if (tag === 'NIAM') main = path;
      fallback ??= path;
    }
  });
  return main || fallback;
}

// Keep the original indexed triangles, UVs and baked vertex lighting.
// Convert to compact little-endian arrays without forwarding the game archives.
export function meshParts(mesh, texture) {
  const parts = [];
  if (!mesh) return parts;
  let name, flags, count, vertices;
  chunks(mesh, (t, b, p, form) => {
    if (form || !p.includes('SPS ')) return;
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
    if (!Number.isInteger(stride) || stride < 12 || !n || n % 3 || b.length !== 4 + n * 2) return;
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
    for (let off = 4; off < b.length; off += 2) if (b.readUInt16LE(off) >= count) return;
    parts.push({ v: v.toString('base64'), i: b.subarray(4).toString('base64'),
      texture: texture(name), light: /_ce\d|emiss|lights?_on/.test(name), cutout: /_a1|_a8|_ca\d|grate|foliage/.test(name) });
    vertices = undefined;
  });
  return parts;
}

function furnishings(layout, cells) {
  if (!layout) return;
  const rooms = new Map(cells.map(room => [room.name,room]));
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
}

export class Assets {
  #entries = new Map();
  #templates;
  #keys = new Map();
  #names = new Map();
  #cache = new Map();
  #characters = new Map();
  #total = 0;
  #data;
  #client;
  #buildings = new Map();
  #indexes = new Map();
  #archives = new Map();
  #invalidIndex;
  constructor(data = process.env.SWG_CLIENT_DATA, client = process.env.SWG_CLIENT) {
    this.#data = data;
    this.#client = client;
    for (let sku = 0; client && sku < 4; sku++) {
      const name = 'sku' + sku + '_client.toc';
      const file = join(client, name);
      const toc = read(file);
      if (sku && !toc && !existsSync(file)) continue;
      if (!indexToc(toc, this.#entries)) this.#invalidIndex ??= name;
      else this.#indexes.set(name, statSync(file).mtimeMs);
    }
    this.#templates = crcNames(this.file('misc/object_template_crc_string_table.iff'));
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
    if (!table || !this.#templates.size || !crcNames(fromArchive(this.#client, table)).size) {
      return { issue: 'templates' };
    }
    if (probes.size) return { issue: 'assets', detail: probes.keys().next().value };
    return { count: this.#entries.size, archives: this.#archives.size, model };
  }

  // Recheck before a login, preview or world handoff, even after a successful
  // startup. Drives can be disconnected and installations can be patched.
  checkFiles(openArchives = false) {
    for (const [name, stamp] of this.#indexes) {
      try {
        if (statSync(join(this.#client, name)).mtimeMs === stamp) continue;
      } catch { /* Treat missing and inaccessible indexes alike. */ }
      return { issue: 'index', detail: name };
    }
    for (const [name, end] of this.#archives) {
      const path = join(this.#client, name);
      let handle;
      try {
        if (openArchives) handle = openSync(path, 'r');
        const stat = openArchives ? fstatSync(handle) : statSync(path);
        if (stat.isFile() && stat.size >= end) continue;
      } catch { /* Report the affected archive without exposing system errors. */ }
      finally { if (handle !== undefined) closeSync(handle); }
      return { issue: 'archive', detail: name };
    }
  }
  template(value) { return typeof value === 'number' ? this.#templates.get(value) : value; }

  file(name) {
    if (!name) return;
    name = pathKey(name);
    if (!validName.test(name) || name.includes('..') || name.length > 250) return;
    const loose = this.#data ? read(join(this.#data, name)) : undefined;
    if (!this.#client) return loose;
    if (loose && !/\.(msh|lod|sht|dds|apt|cmp|mgn|skt|ans|cdf)$/.test(name)) return loose;
    try {
      return read(join(this.#client, name)) || fromArchive(this.#client, this.#entries.get(name)) || loose;
    } catch { return loose; }
  }

  building(template) {
    if (this.#buildings.has(template)) return this.#buildings.get(template);
    const definition = this.file(template)?.toString('latin1') || '';
    const ref = definition.match(/appearance[\\/][\w ./\\-]+\.pob/i)?.[0];
    const cells = portalCells(this.file(ref));
    const layout = definition.match(/interiorlayout[\\/][\w ./\\-]+\.ilf/i)?.[0];
    furnishings(this.file(layout), cells);
    for (const room of cells) {
      room.triangles = floorTriangles(this.file(room.floor));
      room.model = this.register(room.mesh);
    }
    if (this.#buildings.size >= 4) this.#buildings.delete(this.#buildings.keys().next().value);
    this.#buildings.set(template,cells);
    return cells;
  }

  object(template) {
    if (!template || this.#names.has(template)) return this.#names.get(template);
    const raw = this.file(template)?.toString('latin1');
    let path = raw?.match(/appearance[\\/][\w ./\\-]+\.(?:apt|lod|msh|sat)/i)?.[0];
    if (!path) {
      const portal = raw?.match(/appearance[\\/][\w ./\\-]+\.pob/i)?.[0];
      if (portal) path = portalCells(this.file(portal))[0]?.mesh;
    }
    const model = this.register(path);
    this.#names.set(template, model);
    return model;
  }

  character(template, wearables = [], values) {
    const description = JSON.stringify([template, values, ...wearables]);
    let key = this.#characters.get(description);
    if (!key) {
      key = createHash('sha256').update(description).digest('hex').slice(0, 24);
      this.#characters.set(description, key);
      this.#keys.set(key, { template, wearables: wearables.slice(), values });
    }
    return key;
  }

  register(path) {
    if (!path) return;
    path = pathKey(path);
    const key = createHash('sha256').update(path).digest('hex').slice(0, 24);
    this.#keys.set(key, path);
    return key;
  }

  sourceFor(key) { return this.#keys.get(key); }

  resource(key) {
    if (this.#cache.has(key)) return this.#cache.get(key);
    const path = this.#keys.get(key);
    if (!path) return;
    let data;
    const texture = (name, shader) => this.register(textureName(shader || this.file(name)));
    if (typeof path === 'object') {
      const avatar = characterModel(name => this.file(name), texture, path.template, path.wearables, path.values);
      if (!avatar?.parts.length) return;
      data = { type: 'application/json', bytes: gzipSync(JSON.stringify(avatar), { level: 1 }), encoding: 'gzip' };
    } else if (path.endsWith('.dds')) {
      const tex = this.file(path);
      if (!tex || tex.toString('ascii', 0, 4) !== 'DDS ') return;
      data = { type: 'application/octet-stream', bytes: tex };
    } else {
      let mesh = this.file(path);
      for (let i = 0; i < 3 && mesh && !['MESH','SKMG'].includes(mesh.toString('ascii', 8, 12)); i++) {
        const refs = mesh.toString('latin1').match(/(?:appearance[\\/])?(?:mesh|lod)[\\/][\w ./\\-]+\.(?:msh|lod|mgn|lmg)/ig);
        const ref = refs?.find(n => /_l0\./i.test(n)) || refs?.[0];
        if (!ref) break;
        mesh = this.file(ref.startsWith('appearance') ? ref : 'appearance/' + ref);
      }
      const convert = mesh?.toString('ascii',8,12)==='SKMG' ? skinParts : meshParts;
      const parts = convert(mesh, texture);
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

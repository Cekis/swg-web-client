import {originalLayout, originalProps, originalPropPath, originalSubsets} from './original-props.js';
import {droidShell} from './droid-shell.js';
import { inheritedStatic } from './inherited-static.js';
import {exteriorParts} from './exterior-assembly.js';
import {captivePath,captiveProps,captiveSurface} from './captive.js';
import {pillarParts} from './pillar.js';
import {bunkerPassages,bunkerDoors,sectorProps,sectorPath,sectorSubset} from './portal-surfaces.js';
import {correctTree} from './tree-subdivision.js';
import {fitInterior,fittedMesh,fittedPath,tankSurface} from './interior-geometry.js';
import { bakedSubset, bakedCell, extendedCell, previewWallKey, previewWallPath, qualifyWalls } from './original-wall.js';
import { decodeCellLights } from './cell-lights.js';
import { interiorTable, readInteriorFog } from './interior-fog.js';
import { originalActorInfo, previewActorInfo, qualifyRiverPlates } from './original-actor.js';
// Local data only. Never accept filenames or archive offsets from the browser.
import { readFileSync, openSync, closeSync, readSync, statSync, fstatSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { archiveKey, VisualMounts } from './visual-mounts.js';
import { openLibrary } from './hd-library.js';
import {emitter} from './dragonfly.js';
import { chunks } from './iff.js';
import { decodeDDS } from '../public/dds.js';
import { characterModel, skinParts } from './characters.js';
import { normalName, staticFrame } from './tangent-frame.js';
import {originalFixtureSurface,originalPunchout,fixturePath,exteriorAlpha,exteriorWindowSurface} from './original-fixture.js';
import { originalFieldSurface } from './original-field.js';
import {addRockSheet,selectRockSource} from './rock-orm.js';
import { treeMaterial, treePath, windsweptSurface } from './tree-model.js';
import {localProps,portablePath,portableSubset} from './portable-props.js';
import { furnish, furnitureMesh, sectionalSurface, litLampParts, originalOffice, originalOfficeMesh } from './sectional.js';
import { displayProp } from './display-props.js';
export { chunks };

const maxFile = 32 * 1024 * 1024;
// Only the two stationary local preview props. Never share shaded objects
// with a connected session, even when both use the identical mesh.
const hall8Props=new Map([
  ['object/tangible/terminal/shared_terminal_bank.iff','appearance/ksk_all_bank.apt'],
  ['object/tangible/container/loot/shared_placable_loot_crate_tech_chest.iff','appearance/frn_all_tech_chest_s01.apt'],
]);
const powerBox='appearance/thm_corl_power_box_node.apt';
const powerMesh='e45f1ab5423254f3d4bb5c083e815b54cb9143502d0ae5744a9a6dba2f74d7a1';
const powerShaders=new Map([
  ['shader/w2d_power_grill_a_ads16_t2.sht','c74a9728e535d5f126fb176385f4995c8d3fb8131967dacd131d82c9403837d9'],
  ['shader/w2d_power_box_side_a_ads16_phong_t2.sht','4a18cff7858a45c9c8eab8a326ae71f841518ed23a4a8197b6f15d7f6e3b2aa7'],
]);
const hall8Mesh='appearance/mesh/poi_all_bunker_mad_bio_s01_r27_hall8_mesh_r27.msh';
const validName = /^(?:string\/en|datatables\/buildout|abstract\/slot\/arrangement|appearance|palette|customization|clientdata|footprint|shader|texture|object|misc|snapshot|interiorlayout|terrain|effect|pixel_program|vertex_program)\/[a-z0-9_./ -]+$/;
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

// Older SKU releases have different archive lists. Ignore known replacement
// families even if a repacked TOC points at them, retaining earlier SKU hits.
// An unfamiliar archive name alone cannot establish the origin of its bytes.
const replacementArchive = /^(?:(?:akilleez[ _-]*hd|akhd|ilm|swgsource)(?:[0-9._ -]|$)|disable_wayfar_dearic_snow\.tre$)/i;

export function indexToc(toc, entries, sku, historical = false) {
  if (!toc || toc.length < 36 || toc.toString('latin1', 0, 8) !== ' COT1000') return;
  if (toc.readUInt32LE(8) !== 0) return;
  const count = toc.readUInt32LE(12);
  const start = 36 + toc.readUInt32LE(32);
  const files = toc.toString('latin1', 36, start).split('\0');
  if (historical) {
    for (let i=0; i<files.length; i++) if (replacementArchive.test(files[i])) files[i] = '';
  }
  let nameAt = start + count * 24;
  if (nameAt > toc.length) return;
  for (let i = 0; i < count; i++) {
    const at = start + 24 * i;
    const end = toc.indexOf(0, nameAt);
    if (end < 0) return;
    const name = pathKey(toc.toString('latin1', nameAt, end));
    nameAt = end + 1;
    if (!(name===emitter && process.env.SWG_RORI_DRAGONFLIES==='1') && !/\.(?:msh|dds|sht|lod|apt|pob|flr|iff|ws|ilf|cmp|sat|lmg|mgn|skt|ans|cdf|pal|stf|lat|eft|psh|vsh|trn|tga|sfp)$/.test(name)) continue;
    const archive = files[toc.readUInt16LE(at + 2)];
    const length = toc.readUInt32LE(at + 16);
    const packed = toc.readUInt32LE(at + 20) || length;
    if (!archive || !raster.test(archive) || !length || length > maxFile || packed > maxFile) continue;
    entries.set(name, { ...(sku == null ? {} : {sku}), archive, method: toc[at], offset: toc.readUInt32LE(at + 12), length, packed });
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
    if (!Number.isInteger(stride) || stride < 12 || !n || n % 3) return;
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
    const field=texture.tree?.(name,vertices,count,flags);
    const surface=texture.staticSurface?.(name,flags);
    parts.push({ v: v.toString('base64'), i: indices.toString('base64'),
      ...(!field?.canopy && !field?.fixture && texture.bump && !blendedLeaves.has(name) && !/_ce\d|emiss|lights?_on|_a1|_a8|_ca\d|grate|foliage/.test(name)
        ? staticFrame(vertices,count,flags,set=>texture.bump(name,null,set,false)) : undefined),
      ...(texture.remastered && !texture.tree && blendedLeaves.has(name) ? { blend:true } : {}),
      ...(surface ?? {texture:texture(name)}), light: /_ce\d|emiss|lights?_on/.test(name), cutout: !!surface?.punchout || /_a1|_a8|_ca\d|grate|foliage/.test(name),
      // The legacy transport stores a placeholder in this field when COLOR0
      // is absent. Keep that distinction even if a real color equals 0xffbbbbbb.
      ...(texture.roomProp && !(flags&8) && {missingColor:true}),
      ...texture.baked?.(name,vertices,count,flags),
      ...texture.prop?.(name,vertices,count,flags,indices), ...texture.fixture?.(name,vertices,count,flags), ...(texture.tree ? {foliage:true, ...field} : {}) });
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
  #rockRoot;
  #rockImages;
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
    if (edition === 'hd') {
      if (client) this.#library = openLibrary();
      this.#rockRoot = this.#library
        ? stem => this.#library.read('texture/pbr/orm/'+stem+'_d_orm.dds')?.bytes
        : selectRockSource(process.env);
      if (this.#rockRoot) this.#rockImages = new Map();
    }
    // Share a stable key space with the decoding worker. A surviving tab
    // must not fetch a different tier's bytes for the same virtual path.
    this.#keyPrefix = this.#library ? 'hd:'+this.#library.id+':' : edition==='hd' ? 'hd:' : '';
    this.#data = edition === 'hd' ? data : undefined;
    this.#client = client;
    for (let sku = 0; client && sku < 4; sku++) {
      const name = 'sku' + sku + '_client.toc';
      const file = join(client, name);
      const toc = read(file);
      if (sku && !toc && !existsSync(file)) continue;
      if (!indexToc(toc, this.#entries, sku, edition === 'historical')) this.#invalidIndex ??= name;
      else this.#indexes.set(name, statSync(file).mtimeMs);
    }
    if (edition==='hd' && client && !this.#library) this.#mounts = new VisualMounts(client, maxFile);
    this.#templates = crcNames(this.file('misc/object_template_crc_string_table.iff'));
  }

  get edition() { return this.#edition; }
  get overlay() { return this.#library?.status ?? this.#mounts?.status; }
  get riverbankPath() { return this.#library?.riverbankPath; }

  hasCompanion(name) {
    return this.#library?.hasCompanion(name) === true;
  }

  #companion(name) {
    return this.hasCompanion(name) ? this.register(name) : null;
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
    if (!table || !this.#templates.size || !crcNames(fromArchive(this.#client, table)).size) {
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

  // Installed world definitions only. Never expose datatables as visual resources.
  environmentTable(id) {
    if (typeof id !== 'string' || !/^[a-z0-9_]{1,48}$/.test(id)) return;
    const entry = this.#entries.get('datatables/environment/' + id + '.iff');
    if (entry && entry.length > 0 && entry.length <= 1024*1024)
      return fromArchive(this.#client,entry);
  }

  file(name) { return this.#resolveFile(name)?.bytes; }

  // Only the geometry comparison can request this fallback. Never expose
  // the player's archive bytes or accept a path from a browser message.
  #original(path) {
    return fromArchive(this.#client,this.#entries.get(path));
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
    const developer = () => this.#data && !name.includes('..') && selected(read(join(this.#data, name)), 'developer');
    if (!this.#client) return developer();
    if (this.#library) {
      // Mixing a previous install's loose assets with the managed library
      // could join a model to an entirely different set of shader slots.
      const entry = this.#library.read(name);
      if (entry) return entry;
      const alias = this.#library.alias(name);
      if (alias) {
        const bytes = fromArchive(this.#client,this.#entries.get(alias.path));
        if (bytes && createHash('sha256').update(bytes).digest('hex') === alias.sha256)
          return selected(bytes, this.#entries.get(alias.path).archive);
      }
    }
    if (this.#mounts) {
      const override = this.#mounts.resolve(name, base);
      if (override?.deleted) return;
      if (override) {
        try {
          const bytes = override.loose ? read(override.loose) : fromArchive(this.#client,override);
          if (bytes && bytes.length === override.length) return selected(bytes, override.archive);
        } catch { /* Use the stock member if a replacement cannot be read. */ }
      }
    }
    // Keep developer metadata discovery in the HD reader.
    const visual = /^(?:appearance|texture|shader|palette|terrain|effect|pixel_program|vertex_program)\//.test(name);
    try {
      if (!visual) {
        const local = developer() || selected(read(join(this.#client,name)), 'root');
        if (local) return local;
      }
      if (base) return selected(fromArchive(this.#client,base), base.archive);
    } catch { return; }
  }

  building(template,preview=false) {
    // A preview may use native room lighting for its local wardrobe.
    // Keep connected scene records separate, in either cache order.
    const detailed=this.#edition==='historical' ||
      (preview && template==='object/building/general/shared_npe_space_dungeon.iff');
    const original=preview && this.#edition==='historical' && template==='object/building/general/shared_npe_space_dungeon.iff';
    const cacheKey=original || (detailed && this.#edition==='hd') ? 'preview:'+template : template;
    if (this.#buildings.has(cacheKey)) return this.#buildings.get(cacheKey);
    const definition = this.file(template)?.toString('latin1') || '';
    const ref = definition.match(/appearance[\\/][\w ./\\-]+\.pob/i)?.[0];
    const pob=this.file(ref),cells=portalCells(pob);
    const lookup = detailed ? readInteriorFog(this.file(interiorTable)) : undefined;
    const layout = definition.match(/interiorlayout[\\/][\w ./\\-]+\.ilf/i)?.[0];
    const contents=this.file(layout);
    const originalStatic=original && originalLayout(pob,contents);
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
      // A distinct server-side key keeps the local, stationary Hall 8
      // preview out of the connected model cache in either load order.
      const hall=preview && detailed && this.#edition==='hd' && room.index===27 &&
        room.name==='hall8' && room.mesh===hall8Mesh && room.lights?.length===5 && room.fog?.enabled;
      const cell=preview && detailed && this.#library &&
        previewWallKey(room,['core','full'].includes(this.#library.status.library));
      room.model = this.register(cell || (hall ? 'hall8:'+room.mesh : room.mesh));
      if(original){
        const lookup=t=>this.sourceFor(this.object(t)), register=k=>this.register(k);
        originalOffice(room,lookup,register);
        if(originalStatic)originalProps(room,lookup,register);
      }
      // Only this checked local cell, with the Core or Full mesh, gets a
      // distinct prop key. Do not relight other copies of the same object.
      if(preview && detailed && ['core','full'].includes(this.#library?.status.library)){
        furnish(room,t=>this.sourceFor(this.object(t)),k=>this.register(k));
        fitInterior(room,t=>this.sourceFor(this.object(t)),k=>this.register(k));
        localProps(room,t=>this.sourceFor(this.object(t)),k=>this.register(k));
        captiveProps(room,t=>this.sourceFor(this.object(t)),k=>this.register(k));
        sectorProps(room,t=>this.sourceFor(this.object(t)),k=>this.register(k));
        // Unclassified static props need a preview-only transport key too.
        // Existing material-specific identities take precedence.
        for(const prop of room.props||[]){
          if(prop.previewModel)continue;
          const path=this.sourceFor(this.object(prop.template));
          if(typeof path==='string' && /^appearance\/[a-z0-9_-]+\.apt$/.test(path))
            prop.previewModel=this.register('room-prop:'+path);
        }
      }
      if(cell && room.index===28 && ['core','full'].includes(this.#library.status.library)){
        for(const prop of room.props||[]){
          if(this.sourceFor(this.object(prop.template))===powerBox)
            prop.previewModel=this.register('transition6:'+powerBox);
        }
      }
    }
    if(preview && detailed && this.#edition==='hd' && ['core','full'].includes(this.#library?.status.library)){
      const views=bunkerPassages(pob,cells,k=>this.sourceFor(k));
      if(views)for(const [i,v] of views)cells[i].passages=v;
      // Fixed SKU-only metadata. Do not expose a datatable file route.
      const table=this.#entries.get('datatables/appearance/door_style.iff');
      if(table)try{
        bunkerDoors(pob,fromArchive(this.#client,table),cells,n=>this.file(n),n=>this.register(n));
      }catch{ /* An unreadable table leaves the existing preview intact. */ }
    }
    if (this.#buildings.size >= 4) this.#buildings.delete(this.#buildings.keys().next().value);
    this.#buildings.set(cacheKey,cells);
    return cells;
  }

  object(template,lighting) {
    if(this.#edition==='hd' && lighting==='hall8' && hall8Props.has(template)){
      const key=this.object(template);
      const path=hall8Props.get(template);
      return this.sourceFor(key)===path ? this.register('hall8:'+path) : key;
    }
    if (!template || this.#names.has(template)) return this.#names.get(template);
    const record = this.file(template);
    const raw = record?.toString('latin1');
    let path = raw?.match(/appearance[\\/][\w ./\\-]+\.(?:apt|lod|msh|sat)/i)?.[0];
    if (!path) {
      const portal = raw?.match(/appearance[\\/][\w ./\\-]+\.pob/i)?.[0];
      if (portal) path = portalCells(this.file(portal))[0]?.mesh;
      else if (this.#library && this.#edition==='hd')
        path = inheritedStatic(template,record,name=>this.#original(name));
    }
    const model = this.register(path);
    this.#names.set(template, model);
    return model;
  }

  character(template, wearables = [], values, lighting) {
    // A wardrobe key must not alias a connected actor or a lit outdoor view.
    const wardrobe=this.#edition==='hd' && template==='object/creature/player/shared_twilek_female.iff' &&
      (lighting==='portal'||lighting==='exterior') ? lighting :
      this.#edition==='hd' && lighting==='hall8' && !wearables.length && values==null &&
      template==='object/mobile/npe/shared_dressed_rakqua_guard_05.iff' ? lighting : undefined;
    const description = (wardrobe?'preview-'+wardrobe+':':'')+JSON.stringify([template, values, ...wearables]);
    let key = this.#characters.get(description);
    if (!key) {
      key = createHash('sha256').update(this.#keyPrefix).update(description).digest('hex').slice(0, 24);
      this.#characters.set(description, key);
      this.#keys.set(key, { template, wearables: wearables.slice(), values, ...(wardrobe && {wardrobe}) });
    }
    return key;
  }

  // An operator fixture must not share model state with ordinary assets.
  // The prefixed string travels to the visual worker and stays server-side.
  registerFixture(path) {
    const name='fixture:'+path;
    if(fixturePath(name))return this.register(name);
  }

  register(path) {
    if (!path) return;
    path = pathKey(path);
    const key = createHash('sha256').update(this.#keyPrefix).update(path).digest('hex').slice(0, 24);
    this.#keys.set(key, path);
    return key;
  }

  sourceFor(key) { return this.#keys.get(key); }

  resource(key) {
    if(this.#rockImages?.has(key))return this.#rockImages.get(key);
    if (this.#cache.has(key)) return this.#cache.get(key);
    const source = this.#keys.get(key);
    const tree = typeof source === 'string' && source.startsWith('tree:');
    const fixture = typeof source==='string' && source.startsWith('fixture:');
    const cell=this.#library && previewWallPath(source,['core','full'].includes(this.#library.status.library));
    const extra=cell && extendedCell(cell);
    const hall=this.#edition==='hd' && (source==='hall8:'+hall8Mesh || cell===hall8Mesh);
    const hallProp=this.#edition==='hd' && typeof source==='string' && source.startsWith('hall8:') &&
      !hall && Array.from(hall8Props.values()).includes(source.slice(6));
    const panel=this.#library && source==='transition6:'+powerBox;
    const portable=this.#edition==='hd' && ['core','full'].includes(this.#library?.status.library) && portablePath(source);
    const fitted=this.#library && fittedPath(source);
    const sector=this.#edition==='hd' && ['core','full'].includes(this.#library?.status.library) &&
      (sectorPath(source) || fitted || (panel && powerBox));
    const captive=this.#edition==='hd' && ['core','full'].includes(this.#library?.status.library) && captivePath(source);
    const roomProp=this.#edition==='hd' && ['core','full'].includes(this.#library?.status.library) &&
      typeof source==='string' && /^room-prop:appearance\/[a-z0-9_-]+\.apt$/.test(source) && source.slice(10);
    const historical=this.#edition==='historical' && originalPropPath(source);
    const path = historical || captive || roomProp || fitted || sector || portable || (panel ? powerBox : cell ? cell : hallProp ? source.slice(6) : hall ? hall8Mesh : fixture ? fixturePath(source) : tree ? treePath(source) : source);
    if (!path) return;
    let data;
    const texture = (name, shader) => this.register(textureName(shader || this.file(name)));
    texture.remastered = this.#edition === 'hd';
    texture.roomProp=!!(roomProp || sector || portable);
    if(texture.remastered && this.#library && !tree && !fixture && (!cell || extra) && !hall && !hallProp &&
       !panel && !portable && typeof path==='string' && !source.startsWith('furnished:')){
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
    if(fixture)texture.fixture=(name,v,count,flags)=>
      originalFixtureSurface(this.file(name),v,count,flags,n=>this.file(n),n=>this.register(n),texture.remastered,undefined,n=>this.#companion(n));
    if(!texture.remastered && !tree && !fixture)texture.baked=(name,vertices,count,flags)=>
      bakedSubset(this.file(name),vertices,count,flags,n=>this.file(n),n=>this.register(n));
    const shaders=cell && [];
    const plain=extra && bakedCell(cell);
    const shell=cell && ['core','full'].includes(this.#library.status.library);
    if(hall || cell)texture.baked=(name,vertices,count,flags)=>{
      const shader=this.file(name);
      if(cell)shaders.push(shader);
      const result=bakedSubset(shader,vertices,count,flags,n=>this.file(n),n=>this.register(n),true,plain,shell);
      // Transition 6 predates the extension, but uses the same opaque W2
      // rim as the later rooms. qualifyWalls still requires both asset pins.
      const rim=shell && cell==='appearance/mesh/poi_all_bunker_mad_bio_s01_r28_transition6_mesh_r28.msh' &&
        name==='shader/w2_bunk_mine_walkgrate_a1_cs8.sht' && flags===0xd20d && count===8;
      if((extra || rim) && result?.wall && /^shader\/w2_bunk_mine_walkgrate_(a1_cs8|a1_cd8_t2|floor_cd8_t2)\.sht$/.test(name)){
        result.wall.grateFrame=staticFrame(vertices,count,flags,set=>texture.bump(name,shader,set,false));
      }
      return result;
    };
    if(!texture.remastered && !tree)texture.actor=shader=>originalActorInfo(shader,n=>this.file(n),n=>this.register(n));
    if(tree)texture.tree=(name,vertices,count,flags)=>{
      const shader=this.file(name);
      if(texture.remastered){
        const canopy=originalFixtureSurface(shader,vertices,count,flags,n=>this.file(n),n=>this.register(n),true,name,n=>this.#companion(n));
        if(canopy)return canopy;
      }else{
        const surface=originalFieldSurface(shader,vertices,count,flags,n=>this.file(n),n=>this.register(n));
        if(surface)return surface;
      }
      return treeMaterial(shader);
    };
    if(texture.remastered)texture.bump=(name,shader,set,skinned)=>
      this.register(normalName(shader || this.file(name),set,skinned));
    if(!fixture && (texture.remastered || !tree))texture.prop=(name,vertices,count,flags)=>
      displayProp(n=>this.file(n),n=>this.register(n),name,vertices,count,flags,hallProp || !texture.remastered);
    if(texture.remastered && source===path && this.#library?.status.library==='full' &&
       typeof source==='string' && source.endsWith('.apt')){
      const previous=texture.prop;
      texture.prop=(name,v,count,flags,indices)=>previous?.(name,v,count,flags,indices) ??
        exteriorWindowSurface(source,name,v,count,flags,n=>this.file(n),n=>this.register(n));
    }
    if (typeof path === 'object') {
      if(texture.remastered && path.wardrobe){
        texture.actor=shader=>previewActorInfo(shader,n=>this.file(n),n=>this.register(n),path.wardrobe);
      }
      const avatar = characterModel(name => this.file(name), texture, path.template, path.wearables, path.values);
      if (!avatar?.parts.length) return;
      if(texture.remastered && this.#library?.status.library==='full')
        qualifyRiverPlates(path,avatar.parts,k=>this.sourceFor(k),n=>this.file(n),n=>this.#companion(n));
      data = { type: 'application/json', bytes: gzipSync(JSON.stringify(avatar), { level: 1 }), encoding: 'gzip' };
    } else if (path.endsWith('.dds')) {
      const tex = this.file(path);
      if (!tex || tex.toString('ascii', 0, 4) !== 'DDS ') return;
      data = { type: 'application/octet-stream', bytes: tex };
    } else {
      const furnished=this.#edition==='historical'
        ? originalOfficeMesh(source,n=>this.file(n))
        : this.#library && typeof source==='string' && source.startsWith('furnished:') &&
        furnitureMesh(source,n=>this.file(n));
      let resolved=furnished?.path || path;
      let mesh = furnished?.mesh || this.file(resolved);
      if(furnished?.cell){
        texture.prop=(name,v,count,flags)=>sectionalSurface(furnished.cell,
          n=>this.file(n),n=>this.register(n),name,v,count,flags,furnished.original);
      }
      for (let i = 0; i < 3 && mesh && !['MESH','SKMG'].includes(mesh.toString('ascii', 8, 12)); i++) {
        const refs = mesh.toString('latin1').match(/(?:appearance[\\/])?(?:mesh|lod)[\\/][\w ./\\-]+\.(?:msh|lod|mgn|lmg)/ig);
        const ref = refs?.find(n => /_l0\./i.test(n)) || refs?.[0];
        if (!ref) break;
        resolved=pathKey(ref.startsWith('appearance') ? ref : 'appearance/' + ref);
        mesh=this.file(resolved);
      }
      if(tree && texture.remastered && this.#library && mesh)
        mesh=correctTree(resolved,mesh,n=>this.#original(n))??mesh;
      const inputMesh=mesh;
      if(historical)texture.prop=originalSubsets(historical,mesh,n=>this.file(n),n=>this.register(n));
      if(fitted && mesh){
        const result=fittedMesh(source,resolved,mesh,n=>this.#original(n));
        if(result){
          mesh=result;
          texture.prop=(name,v,count,flags)=>tankSurface(source,n=>this.file(n),n=>this.register(n),name,v,count,flags);
        }
      }
      const convert = mesh?.toString('ascii',8,12)==='SKMG' ? skinParts : meshParts;
      if(panel && mesh && createHash('sha256').update(mesh).digest('hex')===powerMesh){
        texture.fixture=(name,v,count,flags)=>{
          if(!powerShaders.has(name))return;
          const shader=this.file(name);
          if(!shader || createHash('sha256').update(shader).digest('hex')!==powerShaders.get(name))return;
          const layer=originalFixtureSurface(shader,v,count,flags,n=>this.file(n),n=>this.register(n),true);
          if(layer?.fixture?.family==='a_specmap_bump_detail')return {panel:layer.fixture};
        };
      }
      const lamp=furnished?.mesh && !furnished.cell;
      const localKey=portable || lamp ? source : fitted ? 'portable:'+fitted : undefined;
      if((lamp || portablePath(localKey)) && convert===meshParts)
        texture.prop=(name,v,count,flags,ids)=>portableSubset(localKey,inputMesh,n=>this.file(n),n=>this.register(n),name,v,count,flags,ids);
      if(sector && mesh && convert===meshParts && (!fitted || (inputMesh!==mesh && sectorPath('sector:'+fitted)))){
        const previous=texture.prop;
        texture.prop=(name,v,count,flags,ids)=>previous?.(name,v,count,flags,ids) ??
          sectorSubset(sector,inputMesh,n=>this.file(n),n=>this.register(n),name,v,count,flags);
      }
      const exterior=(source===path || roomProp) && this.#library && texture.remastered && convert===meshParts
        ? exteriorParts(resolved,mesh,n=>this.file(n),b=>meshParts(b,texture)) : undefined;
      // Only the verified private furniture chain may select this source UV layout.
      const lit=lamp && texture.remastered && ['core','full'].includes(this.#library.status.library) &&
        litLampParts(source,n=>this.file(n),n=>this.#original(n),n=>this.register(n),meshParts);
      const parts = exterior ?? (lit || (sector && pillarParts(source,resolved,inputMesh,n=>this.#original(n),meshParts,texture.prop)) ||
        convert(mesh, texture));
      if(sector && source==='sector:appearance/poi_droideka_powerdown.apt' && convert===meshParts)
        droidShell(mesh,parts,n=>this.file(n),n=>this.register(n));
      // The table's pinned W4 layout and material both changed. Its own
      // Full companion matches UV0. The old gloss mask uses another atlas.
      if(portable && source==='portable:appearance/frn_imp_tbl_s1.apt' &&
         this.#library.status.library==='full' && parts.length===1){
        const [part]=parts, t=part.portable;
        if(t?.bump && t.size===2048 &&
           this.sourceFor(part.texture)==='texture/w4_frn_imp_tbl_s1_l0_d.dds' &&
           this.sourceFor(t.normal)==='texture/w4_frn_imp_tbl_s1_l0_n.dds'){
          try{
            const sheet=this.#companion('texture/pbr/orm/w4_frn_imp_tbl_s1_l0_d_orm.dds');
            if(sheet && sheet!==part.texture && sheet!==t.normal)t.tableFinish=sheet;
          }catch{ /* A missing companion leaves the base and normal intact. */ }
        }
      }
      if(captive && convert===skinParts)
        captiveSurface(captive,mesh,parts,n=>this.file(n),n=>this.register(n));
      if(tree && this.#rockImages)
        addRockSheet(this.#rockRoot,source,parts,n=>this.file(n),this.#rockImages,
          this.#keyPrefix,k=>this.sourceFor(k));
      // If a different archive changes the surveyed layout or an effect no
      // longer matches, retain the ordinary material on the entire mesh.
      if(furnished?.original){
        // A damaged switch or base shader must not leave half a console.
        const body=parts.at(-1);
        if(parts.length!==furnished.original.parts || !parts.slice(0,-1).every(p=>p.screen) ||
           body?.sectional?.cell!==furnished.cell)return this.resource(this.register(furnished.path));
        body.originalSectional=body.sectional;
        delete body.sectional;
      }
      if(hall && parts.map(p=>p.wall?.kind).join(',')!=='lamp,detail,simple,simple,detail,detail,detail,detail,detail'){
        for(const p of parts)delete p.wall;
      }
      if(cell)qualifyWalls(cell,mesh,shaders,parts,k=>this.sourceFor(k),n=>this.#companion(n),
        shell ? n=>this.#original(n) : undefined);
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

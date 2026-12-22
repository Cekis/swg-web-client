// Made-up archives and recipes for the HD recipe tests. Random bytes only: no game files.
import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { nameCrc } from '../lib/hd-recipe.js';

export const sha = b => createHash('sha256').update(b).digest('hex');
export const u32 = (...v) => Buffer.from(new Uint32Array(v).buffer);

// A stock-style archive: members zlib-compressed, tables compressed.
export function tre(path, files) {
  const f = files.map(([n, d]) => [nameCrc(n), n, d]).sort((a, b) => a[0] - b[0]);
  const body = [], toc = [], names = [];
  let at = 36, nameAt = 0;
  for (const [c, n, d] of f) {
    const z = deflateSync(d);
    toc.push(u32(c, d.length, at, 2, z.length, nameAt)); body.push(z); names.push(Buffer.from(n + '\0'));
    at += z.length; nameAt += n.length + 1;
  }
  const tz = deflateSync(Buffer.concat(toc)), nz = deflateSync(Buffer.concat(names));
  writeFileSync(path, Buffer.concat([Buffer.from('EERT5000'), u32(f.length, at, 2, tz.length, 2, nz.length, nameAt), ...body, tz, nz]));
}

// The released archive, written independently of the builder: stored members, CRC order, names, MD5 list.
export function released(files) {
  const f = files.map(x => ({ ...x, crc: nameCrc(x.path) })).sort((a, b) => a.crc - b.crc);
  let at = 36, nameAt = 0;
  const toc = [], names = [];
  for (const x of f) { toc.push(u32(x.crc, x.data.length, at, 0, x.data.length, nameAt)); names.push(Buffer.from(x.path + '\0')); at += x.data.length; nameAt += x.path.length + 1; }
  const md5 = f.map(x => createHash('md5').update(x.data).digest());
  return Buffer.concat([Buffer.from('EERT5000'), u32(f.length, at, 0, 24 * f.length, 0, nameAt, nameAt), ...f.map(x => x.data), ...toc, ...names, ...md5]);
}

// items: [{ path, data, src: [[name, bytes]], ops: [[...u32]], own }]. Returns { recipe, archive }.
export function recipeBytes(items, { name = 'made_up_built.tre', pack = 'made_up' } = {}) {
  const blocks = [];
  let off = 0;
  const put = b => { const z = deflateSync(b); blocks.push(z); const r = [off, z.length, b.length]; off += z.length; return r; };
  const files = [...items].sort((a, b) => (a.path < b.path ? -1 : 1)).map(x => ({
    path: x.path, size: x.data.length, sha256: sha(x.data), src: x.src.map(([n, b]) => ({ path: n, size: b.length, sha256: sha(b) })),
    ops: put(Buffer.concat(x.ops.map(o => u32(...o)))), own: put(x.own),
  }));
  const archive = released(items);
  const head = Buffer.from(JSON.stringify({ format: 1, pack, output: { name, files: files.length, bytes: archive.length, sha256: sha(archive) }, files }));
  const z = deflateSync(head);
  return { recipe: Buffer.concat([Buffer.from('HDRCP001'), u32(z.length, head.length), z, ...blocks]), archive };
}
export function recipe(path, items, options) {
  const { recipe: bytes, archive } = recipeBytes(items, options);
  writeFileSync(path, bytes);
  return archive;
}

// One made-up pack: a client archive holding `original` and a recipe that keeps part of it and adds own bytes.
export function simplePack(client, archiveName, packName, n = 6000) {
  const original = randomBytes(n), own = randomBytes(700), member = 'test/' + packName.replace(/\.tre$/, '') + '.msh';
  tre(join(client, archiveName), [[member, original]]);
  const items = [{ path: 'test/' + packName.replace(/\.tre$/, '') + '_hd.msh', src: [[member, original]], ops: [[0, 0, 100, n - 200], [1, 700]], own,
    data: Buffer.concat([original.subarray(100, n - 100), own]) }];
  return { ...recipeBytes(items, { name: packName, pack: packName.replace(/\.tre$/, '') }), member, original };
}

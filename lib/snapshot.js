// Client world snapshot (snapshot/<planet>.ws), as WorldSnapshotReaderWriter
// writes it: FORM WSNP/0001 { FORM NODS { NODE... }, OTNL }. Each NODE/0000
// holds DATA and then its contained children as further NODE forms.
import { iffTree, Reader, child } from './terrain/generator.js';

function node(form, parent, names, out, depth) {
  const body = form.kids?.[0];
  if (body?.tag !== '0000' || depth > 32) return;
  const data = child(body, 'DATA')?.data;
  if (!data || data.length < 52) return;
  const r = new Reader(data);
  const id = r.i32(), container = r.i32(), name = r.i32(), cell = r.i32();
  const w = r.f32(), x = r.f32(), y = r.f32(), z = r.f32();
  const position = [r.f32(), r.f32(), r.f32()];
  const radius = r.f32(), portalLayoutCrc = r.u32();
  const template = names[name];
  if (typeof template === 'string')
    out.push({ id, parent: container || parent, cell, template, position, rotation: [x, y, z, w], radius, portalLayoutCrc });
  for (const kid of body.kids) if (kid.tag === 'NODE') node(kid, id, names, out, depth + 1);
}

// Returns every node; roots have parent 0 and world-space positions.
export function readSnapshot(bytes) {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [root] = iffTree(buffer);
  if (root?.tag !== 'WSNP') throw Error('Not a world snapshot');
  const body = root.kids[0];
  if (body?.tag !== '0001') throw Error('Unsupported world snapshot ' + body?.tag);
  const list = child(body, 'OTNL');
  const names = [];
  if (list) {
    const r = new Reader(list.data);
    for (let n = r.i32(); n > 0 && r.o < list.data.length; n--) names.push(r.str().replaceAll('\\', '/').toLowerCase());
  }
  const out = [];
  for (const form of child(body, 'NODS')?.kids ?? []) if (form.tag === 'NODE') node(form, 0, names, out, 0);
  return out;
}

// A coarse spatial index of outdoor roots for range queries.
export class Statics {
  #cells = new Map();
  #size;
  count = 0;
  constructor(nodes, size = 128) {
    this.#size = size;
    for (const n of nodes) {
      if (n.parent !== 0 || !n.position.every(Number.isFinite)) continue;
      const key = Math.floor(n.position[0] / size) + ',' + Math.floor(n.position[2] / size);
      if (!this.#cells.has(key)) this.#cells.set(key, []);
      this.#cells.get(key).push(n);
      this.count++;
    }
  }
  near(x, z, range) {
    const s = this.#size, out = [];
    for (let i = Math.floor((x - range) / s); i <= Math.floor((x + range) / s); i++)
      for (let j = Math.floor((z - range) / s); j <= Math.floor((z + range) / s); j++)
        for (const n of this.#cells.get(i + ',' + j) ?? [])
          if (Math.hypot(n.position[0] - x, n.position[2] - z) <= range + Math.max(0, n.radius || 0)) out.push(n);
    return out;
  }
}

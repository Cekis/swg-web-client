// File lists of the published HD packs, shipped with the client: names, places and a checksum per file.
// Layout: "SWGHDIX1", u32 length of a JSON head, the head, then per pack its archive head (36 bytes), its own
// table and name block exactly as in the pack, one 16-byte SHA-256 prefix per table entry, and its dependencies. Then per
// recipe (a pack built from it and the player's own game) its first 36 bytes and a prefix per 4 MiB piece. May be gzipped.
import { createHash } from 'node:crypto';
import { deflateSync, gunzipSync, inflateSync } from 'node:zlib';

export const MAGIC = 'SWGHDIX1', CHECK = 16, PIECE = 4 * 1024 * 1024;
export const digest = data => createHash('sha256').update(data).digest().subarray(0, CHECK);
const need = (ok, what) => { if (!ok) throw Error('HD index: ' + what); };
const NAME = /^akilleez_hd_[a-z0-9_]{1,48}\.tre$/;

// Entries of a pack's own table, in table order (the client numbers files the same way).
export function readTable(head, table, bytes) {
  need(head.length === 36 && /^EERT[45]000$/.test(head.toString('latin1', 0, 8)), 'not a version 4 or 5 pack');
  const [n, tocAt, tocPack, tocBytes, namePack, nameBytes, nameLen] = Array.from({ length: 7 }, (_, i) => head.readUInt32LE(8 + i * 4));
  need(table.length === tocBytes + nameBytes && tocAt >= 36 && tocAt + table.length <= bytes, 'table size');
  const open = (data, how, max) => how ? inflateSync(data, { maxOutputLength: Math.max(1, max) }) : data;
  const toc = open(table.subarray(0, tocBytes), tocPack, n * 24), names = open(table.subarray(tocBytes), namePack, nameLen);
  need(toc.length === n * 24 && names.length === nameLen, 'table length');
  const files = [];
  for (let i = 0; i < n; i++) {
    const at = i * 24, length = toc.readUInt32LE(at + 4), offset = toc.readUInt32LE(at + 8), how = toc.readUInt32LE(at + 12);
    const stored = how ? toc.readUInt32LE(at + 16) : length, nameAt = toc.readUInt32LE(at + 20), end = names.indexOf(0, nameAt);
    need(end > nameAt && offset >= 36 && offset + stored <= tocAt, 'entry ' + i);
    files.push({ name: names.toString('latin1', nameAt, end), offset, stored });
  }
  return { tocAt, files };
}

// The same pack without some files: their table entries go, everything else keeps its place, so the client finds the
// original of the same name. null when nothing is left.
export function withoutFiles(pack, drop) {
  const n = pack.files.length, tocBytes = pack.head.readUInt32LE(20), how = pack.head.readUInt32LE(16);
  const part = pack.table.subarray(0, tocBytes), toc = how ? inflateSync(part, { maxOutputLength: n * 24 }) : part, rows = [];
  for (let i = 0; i < n; i++) if (!drop[i]) rows.push(toc.subarray(i * 24, i * 24 + 24));
  if (!rows.length) return null;
  const kept = how ? deflateSync(Buffer.concat(rows)) : Buffer.concat(rows), table = Buffer.concat([kept, pack.table.subarray(tocBytes)]), head = Buffer.from(pack.head);
  head.writeUInt32LE(rows.length, 8); head.writeUInt32LE(kept.length, 20);
  return { head, table, bytes: Math.max(pack.bytes, pack.tocAt + table.length) };
}

export function writeIndex({ tag, packs, recipes }) {
  const parts = [], rows = packs.map(p => {
    parts.push(p.head, p.table, p.checks, p.deps);
    return { name: p.name, bytes: p.bytes, priority: p.priority, files: p.checks.length / CHECK, table: p.table.length, deps: p.deps.length };
  });
  for (const r of recipes?.files ?? []) parts.push(r.head, r.checks);
  const head = Buffer.from(JSON.stringify({ tag, packs: rows, ...(recipes && { recipes: { tag: recipes.tag, files: recipes.files.map(r => ({ name: r.name, bytes: r.bytes })) } }) })), size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  return Buffer.concat([Buffer.from(MAGIC), size, head, ...parts]);
}

export function readIndex(data) {
  if (data[0] === 0x1f && data[1] === 0x8b) data = gunzipSync(data, { maxOutputLength: 64 * 1024 * 1024 });
  need(data.length > 12 && data.toString('latin1', 0, 8) === MAGIC, 'not an HD index');
  let at = 12 + data.readUInt32LE(8);
  const { tag, packs, recipes } = JSON.parse(data.toString('utf8', 12, at));
  const tagOk = t => typeof t === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(t);
  need(tagOk(tag) && Array.isArray(packs) && packs.length && packs.length <= 64, 'head');
  const take = n => { need(Number.isSafeInteger(n) && n >= 0 && at + n <= data.length, 'short'); return data.subarray(at, at += n); };
  const out = packs.map(p => {
    need(NAME.test(p.name) && Number.isInteger(p.bytes) && p.bytes < 2 ** 31 && Number.isInteger(p.priority) && p.priority >= 0 && p.priority <= 99, 'pack');
    const head = take(36), table = take(p.table), checks = take(p.files * CHECK), deps = take(p.deps);
    const { tocAt, files } = readTable(head, table, p.bytes);
    need(files.length === p.files && deps.length % 8 === 0, 'pack counts');
    const byPlace = files.map((_, i) => i).filter(i => files[i].stored).sort((a, b) => files[a].offset - files[b].offset);
    for (let k = 1; k < byPlace.length; k++)
      need(files[byPlace[k]].offset >= files[byPlace[k - 1]].offset + files[byPlace[k - 1]].stored, 'overlap');
    // deps: pairs (file, needed file as pack << 20 | file)
    const needs = new Map();
    for (let i = 0; i < deps.length; i += 8) {
      const f = deps.readUInt32LE(i); need(f < files.length, 'dependency');
      needs.has(f) ? needs.get(f).push(deps.readUInt32LE(i + 4)) : needs.set(f, [deps.readUInt32LE(i + 4)]);
    }
    return { name: p.name, bytes: p.bytes, priority: p.priority, head, table, tocAt, files, checks, byPlace, needs };
  });
  need(recipes === undefined || (tagOk(recipes.tag) && Array.isArray(recipes.files)), 'recipes');
  const made = (recipes?.files ?? []).map(r => {
    const builds = out.findIndex(p => p.name === String(r.name).replace(/\.recipe$/, '.tre'));
    need(/\.recipe$/.test(r.name) && builds >= 0 && Number.isInteger(r.bytes) && r.bytes >= 36 && r.bytes < 2 ** 31, 'recipe');
    return { name: r.name, bytes: r.bytes, tag: recipes.tag, builds, head: take(36), checks: take(Math.ceil(r.bytes / PIECE) * CHECK) };
  });
  need(new Set(made.map(r => r.name)).size === made.length, 'same recipe twice');
  need(at === data.length, 'extra bytes');
  need(new Set(out.map(p => p.name)).size === out.length, 'same pack twice');
  for (const p of out) for (const list of p.needs.values()) for (const g of list)
    need(out[g >>> 20] && (g & 0xfffff) < out[g >>> 20].files.length, 'dependency target');
  return { tag, packs: out, recipes: made, id: createHash('sha256').update(data).digest('hex').slice(0, 16) };
}

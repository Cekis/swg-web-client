// The shipped file list: an HD file is ready only with every HD texture it leads to, including one that replaces an
// original of the same name, and one that is only named by an original material in between.
import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readIndex } from '../lib/hd-index.js';
import { createHdStream } from '../lib/hd-stream.js';

const index = readIndex(readFileSync(new URL('../hd/list-recipes.bin', import.meta.url))), at = new Map();
index.packs.forEach((p, i) => p.files.forEach((f, j) => { const old = at.get(f.name.toLowerCase()); if (old === undefined || index.packs[old >>> 20].priority < p.priority) at.set(f.name.toLowerCase(), i * 2 ** 20 + j); }));
for (const [file, texture, how] of [
  ['shader/dirt_coolmud_a1.sht', 'texture/dirt_coolmud_a1.dds', 'a material and the texture that replaces an original'],
  ['appearance/mesh/a1_deluxe_floater_l1.msh', 'texture/a1_deluxe_floater.dds', 'a model and a texture behind an original material'],
]) test(how, t => {
  const dir = mkdtempSync(join(tmpdir(), 'hdlist-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  // Everything the file needs is in the cache (right name and size), except that texture.
  const put = k => { const p = index.packs[k >>> 20], f = k & 0xfffff, h = p.checks.toString('hex', f * 16, f * 16 + 16); mkdirSync(join(dir, h.slice(0, 2)), { recursive: true }); const fd = openSync(join(dir, h.slice(0, 2), h), 'w'); ftruncateSync(fd, p.files[f].stored); closeSync(fd); };
  const key = at.get(file), tex = at.get(texture), all = new Set([key]);
  for (const k of all) for (const g of index.packs[k >>> 20].needs.get(k & 0xfffff) ?? []) all.add(g);
  const ready = () => createHdStream({ index, cacheDir: dir, limit: Number.MAX_SAFE_INTEGER }).isReady(key >>> 20, key & 0xfffff);
  for (const k of all) if (k !== tex) put(k);
  assert.equal(ready(), false, file + ' counts as ready without ' + texture);
  put(tex); assert.equal(ready(), true);
});

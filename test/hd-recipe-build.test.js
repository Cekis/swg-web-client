// HD packs rebuilt from a recipe and the player's own client. Made-up bytes only: no game files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { closeSync, mkdtempSync, mkdirSync, openSync, readFileSync, writeFileSync, existsSync, readdirSync, utimesSync, rmSync } from 'node:fs';
import { readTree } from '../lib/visual-mounts.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { buildFromRecipe, readRecipe, applyRecipeOps } from '../lib/hd-recipe.js';
import { sha, u32, tre, recipe } from './hd-recipe-fixture.mjs';

// Two made-up client archives: 'new' holds a later a.msh, 'old' the earlier one plus b.sht and c.dds.
function made(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hd-recipe-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const client = join(dir, 'client'), out = join(dir, 'out');
  mkdirSync(client); mkdirSync(out);
  const aOld = randomBytes(900), aNew = randomBytes(960), b = randomBytes(400), c = randomBytes(5000);
  tre(join(client, 'made_up_old.tre'), [['test/a.msh', aOld], ['test/b.sht', b], ['test/c.dds', c]]);
  tre(join(client, 'made_up_new.tre'), [['test/a.msh', aNew]]);
  const own1 = randomBytes(5 + 25 * 16), own2 = randomBytes(9);
  const items = [
    { path: 'test/a.msh', src: [['test/a.msh', aOld]], ops: [[0, 0, 0, 100], [1, 5], [2, 0, 100, 32, 25, 16]], own: own1,   // needs the older copy
      data: Buffer.concat([aOld.subarray(0, 100), own1.subarray(0, 5), ...Array.from({ length: 25 }, (_, j) => Buffer.concat([aOld.subarray(100 + 32 * j, 132 + 32 * j), own1.subarray(5 + 16 * j, 21 + 16 * j)]))]) },
    { path: 'test/w2_b.sht', src: [['test/b.sht', b], ['test/a.msh', aNew]], ops: [[0, 0, 0, 200], [1, 9], [0, 1, 64, 128], [0, 0, 200, 200]], own: own2,
      data: Buffer.concat([b.subarray(0, 200), own2, aNew.subarray(64, 192), b.subarray(200, 400)]) },
    { path: 'test/c_hd.dds', src: [['test/c.dds', c]], ops: [[0, 0, 128, 4872]], own: Buffer.alloc(0), data: c.subarray(128) },
    { path: 'test/ours.dds', src: [], ops: [[1, 3000]], own: randomBytes(3000) },
  ];
  items[3].data = items[3].own;
  const recipePath = join(dir, 'made_up.recipe');
  const expected = recipe(recipePath, items);
  const originals = () => readdirSync(client).map(n => n + ':' + sha(readFileSync(join(client, n)))).join(' ');
  return { dir, client, out, recipe: recipePath, expected, items, originals, aOld, b, c };
}
const run = (w, extra = {}) => buildFromRecipe({ recipe: w.recipe, client: w.client, out: w.out, enabled: true, freeBytes: () => 2 ** 40, ...extra });

test('recipe: rebuilds the released archive byte for byte from the older copy, and never writes an original', async t => {
  const w = made(t), before = w.originals(), seen = [];
  const r = await run(w, { progress: p => seen.push(p) });
  assert.equal(r.state, 'built');
  assert.ok(readFileSync(join(w.out, 'made_up_built.tre')).equals(w.expected));
  assert.deepEqual(readdirSync(w.out), ['made_up_built.tre']);
  assert.equal(w.originals(), before);
  assert.deepEqual(seen.map(p => p.phase), ['building', 'building', 'building', 'building', 'checking', 'done']);
  assert.ok(seen.every(p => p.total === w.expected.length && p.files === 4));
  assert.equal((await run(w)).state, 'present');
});

test('recipe: switched off unless asked for', async t => {
  const w = made(t);
  await assert.rejects(buildFromRecipe({ recipe: w.recipe, client: w.client, out: w.out, enabled: false }), e => e.code === 'off');
  await assert.rejects(buildFromRecipe({ recipe: w.recipe, client: w.client, out: w.out }), e => e.code === 'off' && /SWG_HD_RECIPES=1/.test(e.message));
  assert.deepEqual(readdirSync(w.out), []);
});

test('recipe: files whose original is missing or modified are left out, counted and named; the rest is built', async t => {
  const w = made(t);
  // missing original: c_hd.dds is left out
  tre(join(w.client, 'made_up_old.tre'), [['test/a.msh', w.aOld], ['test/b.sht', w.b]]);
  const r = await run(w);
  assert.equal(r.state, 'partial');
  assert.deepEqual(r.skipped, ['test/c_hd.dds']);
  assert.deepEqual(r.originals, { missing: ['test/c.dds'], different: [] });
  assert.equal(r.message, 'made_up_built.tre was built without 1 file whose original game file is missing in your game folder: test/c_hd.dds.');
  const built = readFileSync(join(w.out, 'made_up_built.tre'));
  assert.equal(sha(built), r.sha256);
  const fd = openSync(join(w.out, 'made_up_built.tre'), 'r');
  const entries = readTree(fd, 'made_up_built.tre', built.length, 0, 2 ** 25);
  closeSync(fd);
  assert.deepEqual([...entries.keys()].sort(), ['test/a.msh', 'test/ours.dds', 'test/w2_b.sht']);
  for (const [name, e] of entries) {
    const item = w.items.find(x => x.path === name);
    assert.ok(built.subarray(e.offset, e.offset + e.length).equals(item.data), name);
  }
  assert.ok(existsSync(join(w.out, 'made_up_built.tre.partial.json')));
  assert.equal((await run(w)).present, true);
  // the old behaviour on request: stop and name it
  rmSync(join(w.out, 'made_up_built.tre')); rmSync(join(w.out, 'made_up_built.tre.partial.json'));
  await assert.rejects(run(w, { partial: false }), e => e.code === 'missing' && /test\/c\.dds/.test(e.message));
});

test('recipe: a later run with the right original completes a partial pack; without a change it rebuilds nothing', async t => {
  const w = made(t);
  tre(join(w.client, 'made_up_old.tre'), [['test/a.msh', w.aOld], ['test/b.sht', w.b]]);
  assert.equal((await run(w)).state, 'partial');
  let built = 0;
  const again = await run(w, { progress: p => { if (p.phase === 'building') built++; } });
  assert.equal(again.present, true);
  assert.equal(built, 0);
  // still the wrong copy: one rebuild, then the partial pack stays and the next start is quiet again
  const c2 = Buffer.from(w.c); c2[10] ^= 1;
  tre(join(w.client, 'made_up_old.tre'), [['test/a.msh', w.aOld], ['test/b.sht', w.b], ['test/c.dds', c2]]);
  assert.equal((await run(w)).present, true);
  built = 0;
  assert.equal((await run(w, { progress: p => { if (p.phase === 'building') built++; } })).present, true);
  assert.equal(built, 0);
  // the right original: complete
  utimesSync(join(w.client, 'made_up_old.tre'), new Date(), new Date(Date.now() + 9000));
  tre(join(w.client, 'made_up_old.tre'), [['test/a.msh', w.aOld], ['test/b.sht', w.b], ['test/c.dds', w.c]]);
  const done = await run(w);
  assert.equal(done.state, 'built');
  assert.ok(readFileSync(join(w.out, 'made_up_built.tre')).equals(w.expected));
  assert.deepEqual(readdirSync(w.out), ['made_up_built.tre']);
});

test('recipe: an original of the right size but other bytes is found while building and its file left out', async t => {
  const w = made(t);
  const c2 = Buffer.from(w.c); c2[4000] ^= 1;
  tre(join(w.client, 'made_up_old.tre'), [['test/a.msh', w.aOld], ['test/b.sht', w.b], ['test/c.dds', c2]]);
  const r = await run(w);
  assert.equal(r.state, 'partial');
  assert.deepEqual(r.originals, { missing: [], different: ['test/c.dds'] });
  assert.match(r.message, /original game file is modified in your game folder: test\/c_hd\.dds\.$/);
  await assert.rejects(run({ ...w, out: mkdtempSync(join(w.dir, 'o2-')) }, { partial: false }), e => e.code === 'different' && /test\/c\.dds differs/.test(e.message));
});

test('recipe: when no file at all can be built, the originals are named and nothing is kept', async t => {
  const w = made(t);
  rmSync(join(w.client, 'made_up_old.tre')); rmSync(join(w.client, 'made_up_new.tre'));
  const only = join(w.dir, 'only.recipe');
  recipe(only, w.items.filter(x => x.src.length));
  await assert.rejects(run({ ...w, recipe: only }), e => e.code === 'missing' && /3 original game files are not in your game folder: /.test(e.message));
  assert.deepEqual(readdirSync(w.out), []);
});

test('recipe: an interrupted build resumes from its journal and ends identical', async t => {
  const w = made(t);
  let calls = 0;
  await assert.rejects(run(w, { journalEvery: { files: 1, bytes: 2 ** 30 }, progress: p => { if (p.phase === 'building' && ++calls === 2) throw Error('power cut'); } }), /power cut/);
  assert.ok(existsSync(join(w.out, 'made_up_built.tre.part')) && existsSync(join(w.out, 'made_up_built.tre.part.json')));
  const again = [];
  const r = await run(w, { progress: p => again.push(p) });
  assert.equal(r.state, 'built');
  assert.equal(again.filter(p => p.phase === 'building').length, 2);
  assert.ok(readFileSync(join(w.out, 'made_up_built.tre')).equals(w.expected));
  assert.deepEqual(readdirSync(w.out), ['made_up_built.tre']);
});

test('recipe: an original that changes during the build stops it', async t => {
  const w = made(t);
  const old = join(w.client, 'made_up_old.tre');
  await assert.rejects(run(w, { progress: p => { if (p.done === 1) utimesSync(old, new Date(), new Date(Date.now() + 5000)); } }),
    e => e.code === 'changed' && /made_up_old\.tre/.test(e.message));
  assert.ok(!existsSync(join(w.out, 'made_up_built.tre')));
});

test('recipe: disk space is checked first, with 1 GiB spare', async t => {
  const w = made(t);
  await assert.rejects(run(w, { freeBytes: () => 2 ** 30 }), e => e.code === 'space' && /made_up_built\.tre/.test(e.message));
  assert.deepEqual(readdirSync(w.out), []);
  assert.equal((await run(w, { freeBytes: () => 2 ** 30 + w.expected.length })).state, 'built');
});

test('recipe: a different file of the same name in the output folder is never replaced', async t => {
  const w = made(t);
  writeFileSync(join(w.out, 'made_up_built.tre'), 'not ours');
  await assert.rejects(run(w), e => e.code === 'exists');
  assert.equal(readFileSync(join(w.out, 'made_up_built.tre'), 'utf8'), 'not ours');
});

test('recipe: damaged or unknown recipes are refused', async t => {
  const w = made(t);
  const bytes = readFileSync(w.recipe), { head, data } = readRecipe(bytes);
  assert.equal(head.files.length, 4);
  const f = head.files.find(x => x.path === 'test/c_hd.dds');
  const ops = o => { const z = deflateSync(Buffer.concat(o.map(x => u32(...x)))); return [Buffer.concat([data, z]), { ...f, ops: [data.length, z.length, 4 * o.flat().length] }]; };
  const src = [w.c];
  const ok = ops([[0, 0, 128, 4872]]);
  assert.ok(applyRecipeOps(ok[1], ok[0], src).equals(w.c.subarray(128)));
  for (const bad of [[[0, 0, 128, 4873]], [[0, 0, 4294967295, 10]], [[0, 1, 0, 10]], [[9, 0]], [[2, 0, 0, 4294967295, 2, 0]], [[0, 0, 128, 4000]], [[1, 1]]]) {
    const [d, file] = ops(bad);
    assert.throws(() => applyRecipeOps(file, d, src), e => e.code === 'recipe', JSON.stringify(bad));
  }
  const reheader = h => { const j = Buffer.from(JSON.stringify(h)), z = deflateSync(j); return Buffer.concat([Buffer.from('HDRCP001'), u32(z.length, j.length), z, data]); };
  assert.throws(() => readRecipe(reheader({ ...head, format: 2 })), e => e.code === 'recipe');
  assert.throws(() => readRecipe(reheader({ ...head, output: { ...head.output, bytes: head.output.bytes + 1 } })), e => e.code === 'recipe');
  assert.throws(() => readRecipe(reheader({ ...head, files: head.files.map(x => ({ ...x, path: '../' + x.path })) })), e => e.code === 'recipe');
  assert.throws(() => readRecipe(Buffer.concat([Buffer.from('HDRCP001'), u32(17 * 2 ** 20, 10)])), e => e.code === 'recipe');
  assert.throws(() => readRecipe(Buffer.from('HDRCP002')), e => e.code === 'recipe');
});

test('recipe: a recipe cut short is refused without touching the output folder', async t => {
  const w = made(t);
  const bytes = readFileSync(w.recipe);
  writeFileSync(w.recipe, bytes.subarray(0, bytes.length - 10));
  await assert.rejects(run(w), e => e.code === 'recipe');
  assert.deepEqual(readdirSync(w.out), []);
});

test('recipe: one file may take pieces from up to 32 originals; 33 is refused', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hd-recipe-many-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const client = join(dir, 'client'), out = join(dir, 'out');
  mkdirSync(client); mkdirSync(out);
  const parts = Array.from({ length: 33 }, (_, i) => ['test/piece_' + i + '.msh', randomBytes(64)]);
  tre(join(client, 'made_up_pieces.tre'), parts);
  const item = n => ({ path: 'test/joined.msh', src: parts.slice(0, n), ops: parts.slice(0, n).map((_, i) => [0, i, 8, 16]), own: Buffer.alloc(0),
    data: Buffer.concat(parts.slice(0, n).map(([, b]) => b.subarray(8, 24))) });
  const ok = recipe(join(dir, 'ok.recipe'), [item(32)]);
  const built = await buildFromRecipe({ recipe: join(dir, 'ok.recipe'), client, out, enabled: true, freeBytes: () => 2 ** 40 });
  assert.equal(built.state, 'built');
  assert.ok(readFileSync(built.path).equals(ok));
  recipe(join(dir, 'too_many.recipe'), [item(33)], { name: 'made_up_other.tre' });
  await assert.rejects(buildFromRecipe({ recipe: join(dir, 'too_many.recipe'), client, out, enabled: true, freeBytes: () => 2 ** 40 }), e => e.code === 'recipe');
});

test('recipe: running out of space while writing gives a plain message and keeps the work so far', async t => {
  const { spawnSync } = await import('node:child_process');
  const dir = mkdtempSync(join(tmpdir(), 'hd-recipe-full-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const client = join(dir, 'client'), out = join(dir, 'out');
  mkdirSync(client); mkdirSync(out);
  const big = randomBytes(200000);
  tre(join(client, 'made_up_big.tre'), [['test/big.msh', big]]);
  recipe(join(dir, 'big.recipe'), [{ path: 'test/big_hd.msh', src: [['test/big.msh', big]], ops: [[0, 0, 0, big.length]], own: Buffer.alloc(0), data: big }]);
  const lib = new URL('../lib/hd-recipe.js', import.meta.url).href;
  const script = `process.on('SIGXFSZ', () => {});
    const { buildFromRecipe } = await import(${JSON.stringify(lib)});
    try { await buildFromRecipe({ recipe: ${JSON.stringify(join(dir, 'big.recipe'))}, client: ${JSON.stringify(client)}, out: ${JSON.stringify(out)}, enabled: true, freeBytes: () => 2 ** 40 }); console.log('built'); }
    catch (e) { console.log(JSON.stringify({ code: e.code, message: e.message })); }`;
  // a file size limit of 64 KiB makes the write fail with EFBIG half way, as a full disk would with ENOSPC
  const r = spawnSync('bash', ['-c', 'ulimit -f 64; exec "$0" --input-type=module -e "$1"', process.execPath, script], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(r.stdout.trim()), { code: 'space', message: 'The disk ran out of space while the HD pack was being written. The work so far is kept.' }, r.stderr);
  assert.ok(readdirSync(out).some(n => n.endsWith('.part')), 'the partial file is kept');
});

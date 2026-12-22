// Large HD packs whose recipe is downloaded with the other HD files and which are then built from the player's own game.
// One differing original leaves out what is built from it and every HD file that needs that; the rest is HD.
// Real recipe builder, worker thread, download and gateway; made-up files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameFiles } from '../lib/game-files.js';
import { buildAside } from '../lib/hd-build-worker.js';
import { CHECK, digest, readIndex, readTable, writeIndex } from '../lib/hd-index.js';
import { checkCatalog } from '../lib/hd-recipe-packs.js';
import { recipes, release } from '../lib/hd-release.js';
import { createHd } from '../lib/hd-setup.js';
import { createNativeApp } from '../lib/native-app.js';
import { recipeBytes, released, tre } from './hd-recipe-fixture.mjs';
import { serve } from './hd-range-server.mjs';

const PIECE = 4 * 1024 * 1024;
const MAIN = 'akilleez_hd_test_01.tre', MODELS = 'akilleez_hd_test_02.tre', MORE = 'akilleez_hd_test_03.tre';
const NEEDS = { 'appearance/a.msh': ['shader/a_hd.sht'], 'shader/a_hd.sht': ['texture/a.dds', 'texture/shared.dds'], 'appearance/b.msh': ['shader/b_hd.sht'],
  'shader/b_hd.sht': ['texture/shared.dds'], 'appearance/a.lod': ['appearance/a.msh'], 'appearance/c.msh': [] };
const ALL = ['appearance/a.lod', 'appearance/a.msh', 'appearance/b.msh', 'appearance/c.msh', 'shader/a_hd.sht', 'shader/b_hd.sht', 'texture/a.dds', 'texture/shared.dds'];
const FROM = { 'appearance/a.msh': 'mesh/a.msh', 'appearance/b.msh': 'mesh/b.msh', 'appearance/c.msh': 'mesh/c.msh', 'appearance/a.lod': 'lod/a.lod', 'shader/a_hd.sht': 'shader/a.sht', 'shader/b_hd.sht': 'shader/b.sht' };
const PACK = { [MODELS]: ['appearance/a.msh', 'appearance/b.msh', 'appearance/c.msh'], [MORE]: ['appearance/a.lod', 'shader/a_hd.sht', 'shader/b_hd.sht'] };
const without = (...gone) => ALL.filter(n => !gone.includes(n)), wait = ms => new Promise(f => setTimeout(f, ms));

async function setup(t, { mbit = 0 } = {}) {
  const d = mkdtempSync(join(tmpdir(), 'hdfetch-')), folder = join(d, 'game'), stops = [], said = [], built = [];
  t.after(async () => { for (const s of stops) await s(); rmSync(d, { recursive: true, force: true }); });
  for (const x of ['game', 'app', 'rel', 'list']) mkdirSync(join(d, x));
  const usual = Object.fromEntries(Object.values(FROM).map((n, i) => [n, randomBytes(900 + i)]));
  const game = files => tre(join(folder, 'stock.tre'), Object.entries({ 'x.txt': Buffer.from('x'), ...files }));
  game(usual); writeFileSync(join(folder, 'client.cfg'), '[SharedFile]\n\tsearchTree_00_1=stock.tre\n'); writeFileSync(join(d, 'app/SwgClient.mjs'), '');
  const make = { [MAIN]: released(['texture/a.dds', 'texture/shared.dds'].map(path => ({ path, data: randomBytes(90000) }))) }, files = [];
  for (const [name, paths] of Object.entries(PACK)) {   // own bytes that do not compress: the first recipe has three pieces
    const items = paths.map(path => { const src = usual[FROM[path]], own = randomBytes(name === MODELS ? 3_000_000 : 300); return { path, src: [[FROM[path], src]], ops: [[0, 0, 0, 500], [1, own.length]], own, data: Buffer.concat([src.subarray(0, 500), own]) }; });
    const { recipe, archive } = recipeBytes(items, { name, pack: 'test' }), file = name.replace('.tre', '.recipe'), checks = [];
    for (let at = 0; at < recipe.length; at += PIECE) checks.push(digest(recipe.subarray(at, at + PIECE)));
    make[name] = archive; writeFileSync(join(d, 'rel', file), recipe); files.push({ name: file, bytes: recipe.length, head: recipe.subarray(0, 36), checks: Buffer.concat(checks) });
  }
  assert.equal(files[0].checks.length, 3 * CHECK);
  const packs = Object.entries(make).map(([name, data], i) => {
    const head = data.subarray(0, 36), at = head.readUInt32LE(12), n = head.readUInt32LE(8), table = data.subarray(at, data.length - 16 * n), { files } = readTable(head, table, data.length);
    return { name, data, bytes: data.length, priority: 60 + i, head, table, files, checks: Buffer.concat(files.map(f => digest(data.subarray(f.offset, f.offset + f.stored)))) }; });
  const number = n => { for (const [p, k] of packs.entries()) { const f = k.files.findIndex(x => x.name === n); if (f >= 0) return p * 0x100000 + f; } };
  for (const p of packs) p.deps = Buffer.concat(p.files.flatMap((f, i) => (NEEDS[f.name] ?? []).map(g => { const b = Buffer.alloc(8); b.writeUInt32LE(i); b.writeUInt32LE(number(g), 4); return b; })));
  writeFileSync(join(d, 'list/list-recipes.bin'), writeIndex({ tag: 'x.1', packs, recipes: { tag: 'r.1', files } }));
  writeFileSync(join(d, 'list/list.bin'), writeIndex({ tag: 'x.1', packs: packs.slice(0, 1) })); writeFileSync(join(d, 'rel', MAIN), make[MAIN]);
  const asked = [], host = await serve({ dir: join(d, 'rel'), tag: ['x.1', 'r.1'], mbit, hook: req => { asked.push(req.url); } }); stops.push(() => host.close());
  const cached = () => existsSync(join(d, 'cache')) ? readdirSync(join(d, 'cache'), { recursive: true }).filter(f => /[0-9a-f]{32}$/.test(f)).reduce((n, f) => n + statSync(join(d, 'cache', f)).size, 0) : 0;
  async function gateway({ published = true, build = buildAside, freeBytes = () => 1e12 } = {}) {
    const { hdStream } = createHd({ dir: join(d, 'list'), cacheDir: join(d, 'cache'), recipes: { published }, base: host.base, trustedHosts: new Set(['127.0.0.1']), allowHttp: true, retry: [5], freeBytes,
      warn: m => said.push(m), build: async o => { const made = await build(o); built.push(made.path); return made; } });
    const app = createNativeApp({ appDir: join(d, 'app'), followGame: true, hdStream, game: new GameFiles({ file: join(d, 'settings.json'), client: folder, native: true }) });
    const srv = createServer(async (q, r) => { if (!await app(q, r)) { r.writeHead(404); r.end(); } });
    await new Promise(f => srv.listen(0, '127.0.0.1', f));
    const close = async () => { hdStream.stop(); srv.closeAllConnections(); srv.close(); await hdStream.idle(); }, at = 'http://127.0.0.1:' + srv.address().port; stops.push(close);
    const choice = async body => (await fetch(at + '/native/hd-choice.json', body && { method: 'POST', headers: { 'content-type': 'application/json', 'x-swg-hd': '1' }, body: JSON.stringify(body) })).json();
    const settled = async () => { for (let i = 0; i < 1000; i++) { const now = await choice(); if (now.state !== 'downloading') return now; await wait(10); } assert.fail('never settled'); };
    async function start() {
      const cfg = await (await fetch(at + '/native/config.json')).json(), h = { 'X-SWG-Archive': 'range-v1', 'X-SWG-Boot': cfg.bootId };
      const { files } = await (await fetch(at + '/native/archive/manifest', { headers: h })).json(), hd = files.filter(f => /^akilleez_hd_/.test(f.name)), names = [];
      for (const f of hd) {   // what the game can find in the HD packs, read as the game reads them
        const parts = []; for (let a = 0; a < f.bytes; a += 262144) { const r = await fetch(at + '/native/archive/' + f.id, { headers: { ...h, Range: `bytes=${a}-${Math.min(a + 262144, f.bytes) - 1}` } }); assert.equal(r.status, 206); parts.push(Buffer.from(await r.arrayBuffer())); }
        const got = Buffer.concat(parts), tocAt = got.readUInt32LE(12), whole = make[f.name];
        for (const e of readTable(got.subarray(0, 36), got.subarray(tocAt, tocAt + got.readUInt32LE(20) + got.readUInt32LE(28)), got.length).files) { assert.ok(got.subarray(e.offset, e.offset + e.stored).equals(whole.subarray(e.offset, e.offset + e.stored)), e.name); names.push(e.name); }
      }
      return { edition: cfg.edition, names: names.sort() };
    }
    return { choice, settled, start, close, hdStream };
  }
  const download = files.reduce((n, f) => n + f.bytes, 0) + 180000, installed = packs.reduce((n, p) => n + p.files.reduce((m, f) => m + f.stored, 0), 0);
  return { d, gateway, game, usual, said, built, asked, folder, cached, download, installed };
}

test('the usual game: recipes are downloaded, the packs built, everything is HD, and only the HD files stay on disk', async t => {
  const s = await setup(t), g = await s.gateway(), first = await g.choice({ hd: true }); assert.equal(first.bytesTotal, s.download);
  const done = await g.settled(); assert.deepEqual([done.state, done.installed, done.leftOut, done.bytesDone], ['complete', true, 0, s.download]);
  assert.deepEqual(await g.start(), { edition: 'hd', names: ALL }); assert.deepEqual(s.said, []); assert.equal(s.built.length, 2);
  assert.equal(s.cached(), s.installed); assert.deepEqual(readdirSync(join(s.d, 'cache/built')), []); await g.close();
  const before = s.asked.length, h = await s.gateway(); assert.deepEqual(await h.start(), { edition: 'hd', names: ALL });
  assert.equal(s.asked.length, before, 'nothing is downloaded again'); assert.equal(s.built.length, 2);
});

for (const [what, change, gone, file] of [
  ['a changed original under a model', u => ({ ...u, 'mesh/a.msh': randomBytes(900) }), ['appearance/a.msh', 'appearance/a.lod', 'shader/a_hd.sht', 'texture/a.dds'], 'mesh/a.msh'],
  ['a missing original under a material in the other pack', ({ 'shader/b.sht': _, ...u }) => u, ['appearance/b.msh', 'shader/b_hd.sht'], 'shader/b.sht'],
  ['no original of one pack at all', ({ 'mesh/a.msh': _a, 'mesh/b.msh': _b, 'mesh/c.msh': _c, ...u }) => u, without(), 'mesh/a.msh'],
]) test(what + ': that file and every HD file that needs it stay original, the rest is HD', async t => {
  const s = await setup(t); s.game(change(s.usual));
  const g = await s.gateway(); await g.choice({ hd: true });
  const done = await g.settled(); assert.deepEqual([done.state, done.installed, done.leftOut, done.reasonCode], ['complete', true, gone.length, undefined]);
  if (gone.length < ALL.length) assert.deepEqual(await g.start(), { edition: 'hd', names: without(...gone) });
  assert.ok(s.said.some(m => m.includes(file)), 'the log names the file'); assert.ok(!s.said.join().includes(s.folder), 'never the folder'); await g.close();
  // The next start uses the same files at once and does not build the large packs again for the same game.
  const builds = s.built.length, before = s.asked.length, h = await s.gateway(); if (gone.length < ALL.length) assert.deepEqual((await h.start()).names, without(...gone));
  await h.hdStream.prepare(s.folder); assert.equal(s.built.length, builds); await h.close();
  // A repaired game: built from the recipe that was kept, nothing is downloaded, and then the recipe goes too.
  s.game(s.usual); const i = await s.gateway(); await i.start(); await i.hdStream.prepare(s.folder);
  assert.equal((await i.choice()).leftOut, 0); assert.deepEqual((await i.start()).names, ALL); assert.equal(s.asked.length, before); assert.equal(s.cached(), s.installed);
});

test('stopped in the middle: finished pieces of a recipe are kept', async t => {
  const s = await setup(t, { mbit: 60 }), g = await s.gateway(); await g.choice({ hd: true });
  for (let i = 0; i < 1000 && (await g.choice()).bytesDone < 6e5; i++) await wait(5);   // the last piece is there, the first two are on their way
  await g.choice({ paused: true }); await g.hdStream.idle(); const had = (await g.choice()).bytesDone; assert.ok(had < s.download, had + ' of ' + s.download); await g.close();
  const h = await s.gateway(); await h.start(); assert.equal((await h.choice()).bytesDone, had);
  await h.choice({ paused: false }); assert.equal((await h.settled()).state, 'complete'); assert.deepEqual((await h.start()).names, ALL);
});

test('a full disk while building: said, HD waits, and later the packs are built without a new download, but not while paused', async t => {
  const s = await setup(t), g = await s.gateway({ build: async () => { throw Object.assign(Error('full'), { code: 'space' }); } });
  await g.choice({ hd: true }); const now = await g.settled(); assert.deepEqual([now.state, now.installed, now.reasonCode, now.bytesLeft], ['paused', false, 'local_files', 0]);
  await g.choice({ paused: true }); await g.close(); const before = s.asked.length;
  const h = await s.gateway(); await h.start(); await h.hdStream.prepare(s.folder); assert.equal(s.built.length, 0);
  await h.choice({ paused: false }); assert.equal((await h.settled()).state, 'complete'); assert.deepEqual((await h.start()).names, ALL); assert.equal(s.asked.length, before);
});

test('the space check counts the download and the packs that are built from it', async t => {
  const s = await setup(t), need = s.download + s.installed - 180000 + 10e9;
  const g = await s.gateway({ freeBytes: () => need - 1 }), no = await g.choice({ hd: true }); assert.deepEqual([no.hd, no.reasonCode, no.enoughSpace], [false, 'no_space', false]); assert.equal(s.asked.length, 0); await g.close();
  const h = await s.gateway({ freeBytes: () => need }); assert.equal((await h.choice({ hd: true })).enoughSpace, true);
});

test('recipes that are not published are never asked for', async t => {
  const s = await setup(t), g = await s.gateway({ published: false }); await g.choice({ hd: true }); assert.equal((await g.settled()).state, 'complete');
  assert.deepEqual((await g.start()).names, ['texture/a.dds', 'texture/shared.dds']); assert.ok(s.asked.length && s.asked.every(u => u.startsWith('/x.1/' + MAIN)), s.asked.join());
});

test('the shipped recipe list and the catalog name the same packs and recipes', () => {
  const list = readIndex(readFileSync(new URL('../hd/list-recipes.bin', import.meta.url)));
  checkCatalog(recipes); assert.equal(recipes.published, false); assert.equal(list.tag, release.tag);
  assert.deepEqual(list.recipes.map(r => { const p = list.packs[r.builds]; return [p.name, p.priority, p.files.length, p.bytes, r.tag, r.name, r.bytes]; }),
    recipes.packs.map(p => [p.name, p.priority, p.files, p.bytes, recipes.tag, p.recipe.name, p.recipe.bytes]));
  const online = new Map(release.core.map(p => [p.name, p.bytes])), here = new Set(list.recipes.map(r => r.builds));
  list.packs.forEach((p, i) => { if (!here.has(i)) assert.equal(p.bytes, online.get(p.name), p.name); });
  assert.equal(new Set(list.packs.map(p => p.priority)).size, list.packs.length);
});

// A player's game files need not be the usual ones. HD files that cannot be built from them are left out together with
// what needs them; everything else is HD, and the set still becomes complete. Real GameFiles, recipe builder and gateway.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameFiles } from '../lib/game-files.js';
import { digest, readTable, writeIndex } from '../lib/hd-index.js';
import { buildFromRecipe } from '../lib/hd-recipe.js';
import { createHd } from '../lib/hd-setup.js';
import { createNativeApp } from '../lib/native-app.js';
import { recipeBytes, released, tre } from './hd-recipe-fixture.mjs';
import { serve } from './hd-range-server.mjs';

const MAIN = 'akilleez_hd_test_01.tre', LOCAL = 'akilleez_hd_test_02.tre';
const NEEDS = { 'appearance/a.msh': ['shader/a_hd.sht', 'texture/a.dds'], 'shader/a_hd.sht': ['effect/one.eft', 'texture/a.dds', 'texture/shared.dds'],
  'appearance/b.msh': ['shader/b_hd.sht'], 'shader/b_hd.sht': ['effect/two.eft', 'texture/shared.dds'], 'appearance/c.msh': ['texture/c.dds'] };
const ALL = ['appearance/a.msh', 'appearance/b.msh', 'appearance/c.msh', 'effect/one.eft', 'effect/two.eft', 'shader/a_hd.sht', 'shader/b_hd.sht', 'texture/a.dds', 'texture/c.dds', 'texture/shared.dds'];
const A = ['appearance/a.msh', 'effect/one.eft', 'shader/a_hd.sht', 'texture/a.dds'], B = ['appearance/b.msh', 'effect/two.eft', 'shader/b_hd.sht'], C = ['appearance/c.msh', 'texture/c.dds'];

async function setup(t) {
  const d = mkdtempSync(join(tmpdir(), 'hdleft-')), folder = join(d, 'game'), stops = [], said = [];
  t.after(async () => { for (const s of stops) await s(); rmSync(d, { recursive: true, force: true }); });
  for (const x of ['game', 'app', 'rel', 'list']) mkdirSync(join(d, x));
  const usual = { 'program/one.vsh': randomBytes(900), 'program/two.vsh': randomBytes(800), 'appearance/c.msh': randomBytes(700) };
  const game = files => tre(join(folder, 'stock.tre'), Object.entries({ 'x.txt': Buffer.from('x'), ...files }));
  game(usual); writeFileSync(join(folder, 'client.cfg'), '[SharedFile]\n\tsearchTree_00_1=stock.tre\n'); writeFileSync(join(d, 'app/SwgClient.mjs'), '');
  const items = Object.entries({ 'effect/one.eft': 'program/one.vsh', 'effect/two.eft': 'program/two.vsh', 'appearance/c.msh': 'appearance/c.msh' }).map(([path, from]) => {
    const own = randomBytes(300); return { path, src: [[from, usual[from]]], ops: [[0, 0, 0, 500], [1, 300]], own, data: Buffer.concat([usual[from].subarray(0, 500), own]) }; });
  const here = items.map(x => x.path), main = ALL.filter(n => !here.includes(n)).map(path => ({ path, data: randomBytes(90000) }));
  const made = recipeBytes(items, { name: LOCAL, pack: 'test' }), file = LOCAL.replace('.tre', '.recipe'); writeFileSync(join(d, 'rel', file), made.recipe);
  const packs = [[MAIN, released(main), 60], [LOCAL, made.archive, 61]].map(([name, data, priority]) => {
    const head = data.subarray(0, 36), at = head.readUInt32LE(12), n = head.readUInt32LE(8), table = data.subarray(at, data.length - 16 * n), { files } = readTable(head, table, data.length);
    return { name, data, bytes: data.length, priority, head, table, files, checks: Buffer.concat(files.map(f => digest(data.subarray(f.offset, f.offset + f.stored)))) }; });
  const number = n => { for (const [p, k] of packs.entries()) { const f = k.files.findIndex(x => x.name === n); if (f >= 0) return p * 0x100000 + f; } };
  for (const p of packs) p.deps = Buffer.concat(p.files.flatMap((f, i) => (NEEDS[f.name] ?? []).map(g => { const b = Buffer.alloc(8); b.writeUInt32LE(i); b.writeUInt32LE(number(g), 4); return b; })));
  writeFileSync(join(d, 'list/list-recipes.bin'), writeIndex({ tag: 'x.1', packs, recipes: { tag: 'x.1', files: [{ name: file, bytes: made.recipe.length, head: made.recipe.subarray(0, 36), checks: digest(made.recipe) }] } })); writeFileSync(join(d, 'rel', MAIN), packs[0].data);
  const host = await serve({ dir: join(d, 'rel'), tag: 'x.1' }); stops.push(() => host.close());
  async function gateway({ build = buildFromRecipe } = {}) {
    const { hdStream } = createHd({ dir: join(d, 'list'), cacheDir: join(d, 'cache'), base: host.base, trustedHosts: new Set(['127.0.0.1']), allowHttp: true, freeBytes: () => 1e12,
      warn: m => said.push(m), build: o => build({ ...o, freeBytes: () => 2 ** 40 }) });
    const app = createNativeApp({ appDir: join(d, 'app'), followGame: true, hdStream, game: new GameFiles({ file: join(d, 'settings.json'), client: folder, native: true }) });
    const srv = createServer(async (q, r) => { if (!await app(q, r)) { r.writeHead(404); r.end(); } });
    await new Promise(f => srv.listen(0, '127.0.0.1', f));
    const close = () => { hdStream.stop(); srv.closeAllConnections(); srv.close(); }, at = 'http://127.0.0.1:' + srv.address().port; stops.push(close);
    const choice = async body => (await fetch(at + '/native/hd-choice.json', body && { method: 'POST', headers: { 'content-type': 'application/json', 'x-swg-hd': '1' }, body: JSON.stringify(body) })).json();
    const settled = async () => { for (let i = 0; i < 300; i++) { const now = await choice(); if (now.state !== 'downloading') return now; await new Promise(f => setTimeout(f, 10)); } assert.fail('never settled'); };
    async function start() {
      const cfg = await (await fetch(at + '/native/config.json')).json(), h = { 'X-SWG-Archive': 'range-v1', 'X-SWG-Boot': cfg.bootId };
      const { files } = await (await fetch(at + '/native/archive/manifest', { headers: h })).json(), ids = files.filter(f => /^akilleez_hd_/.test(f.name)).map(f => f.id).join();
      // What the game can find in the HD packs, read as the game reads them.
      const names = async () => {
        const found = [];
        for (const f of files.filter(f => /^akilleez_hd_/.test(f.name))) {
          const parts = []; for (let a = 0; a < f.bytes; a += 262144) { const r = await fetch(at + '/native/archive/' + f.id, { headers: { ...h, Range: `bytes=${a}-${Math.min(a + 262144, f.bytes) - 1}` } }); assert.equal(r.status, 206); parts.push(Buffer.from(await r.arrayBuffer())); }
          const got = Buffer.concat(parts), tocAt = got.readUInt32LE(12), full = packs.find(p => p.name === f.name);
          for (const e of readTable(got.subarray(0, 36), got.subarray(tocAt, tocAt + got.readUInt32LE(20) + got.readUInt32LE(28)), got.length).files) {
            assert.ok(got.subarray(e.offset, e.offset + e.stored).equals(full.data.subarray(e.offset, e.offset + e.stored)), e.name); found.push(e.name);
          }
        }
        return found.sort();
      };
      return { edition: cfg.edition, ids, names };
    }
    return { choice, settled, start, close, hdStream };
  }
  return { gateway, game, usual, said, folder };
}
const without = (...lists) => ALL.filter(n => !lists.flat().includes(n));

test('the usual game: everything is HD', async t => {
  const s = await setup(t), g = await s.gateway(); await g.choice({ hd: true });
  assert.deepEqual((({ state, leftOut }) => [state, leftOut])(await g.settled()), ['complete', 0]);
  assert.deepEqual(await (await g.start()).names(), ALL); assert.deepEqual(s.said, []);
});

for (const [what, change, gone, file] of [
  ['a changed source file', u => ({ ...u, 'program/one.vsh': randomBytes(900) }), [A], 'program/one.vsh'],
  ['a source file of another size', u => ({ ...u, 'program/two.vsh': randomBytes(810) }), [B], 'program/two.vsh'],
  ['a missing source file', ({ 'program/one.vsh': _, ...u }) => u, [A], 'program/one.vsh'],
  ['a changed original under a rebuilt model', u => ({ ...u, 'appearance/c.msh': randomBytes(700) }), [C], 'appearance/c.msh'],
  ['no source file at all', () => ({}), [A, B, C, ['texture/shared.dds']], 'program/one.vsh'],
]) test(what + ': only what is built from it stays original, and HD becomes complete', async t => {
  const s = await setup(t); s.game(change(s.usual));
  const g = await s.gateway(); await g.choice({ hd: true });
  const done = await g.settled(), left = gone.flat().length;
  assert.deepEqual([done.state, done.installed, done.leftOut, done.reasonCode], ['complete', true, left, undefined]);
  const run = await g.start(); assert.equal(run.edition, 'hd'); assert.deepEqual(await run.names(), without(...gone));
  assert.ok(s.said.some(m => m.includes(file)), 'the log names the file'); assert.ok(!s.said.join().includes(s.folder), 'never the folder');
  g.close();
  // The next start of the server uses HD at once, with the same files.
  const h = await s.gateway(), again = await h.start(); assert.equal(again.edition, 'hd'); assert.deepEqual(await again.names(), without(...gone)); assert.equal(again.ids, run.ids);
});

test('a repaired game: a running game keeps its files, a later start has all of HD', async t => {
  const s = await setup(t), { 'program/one.vsh': _, ...less } = s.usual; s.game(less);
  const g = await s.gateway(); await g.choice({ hd: true }); await g.settled(); g.close();
  s.game(s.usual);
  const h = await s.gateway(), run = await h.start(); await h.hdStream.prepare(s.folder);
  assert.equal((await h.choice()).leftOut, 0); assert.deepEqual(await run.names(), without(A));
  const next = await h.start(); assert.deepEqual(await next.names(), ALL); assert.notEqual(next.ids, run.ids); assert.deepEqual(await run.names(), without(A));
});

test('a full disk while building is a real failure: said, HD waits, and the next start of the server tries again', async t => {
  const s = await setup(t), g = await s.gateway({ build: async () => { throw Object.assign(Error('full'), { code: 'space' }); } });
  await g.choice({ hd: true }); const now = await g.settled();
  assert.deepEqual([now.state, now.installed, now.reasonCode], ['paused', false, 'local_files']); g.close();
  const h = await s.gateway(); assert.equal((await h.start()).edition, 'source'); assert.equal((await h.settled()).state, 'complete');
});

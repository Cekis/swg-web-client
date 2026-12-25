// HD files a player already has when the client is updated: a finished or half-finished download with the earlier file
// list, and packs from the installer this client once had. What fits is kept or copied, only the rest is downloaded, and
// the player's own folders are never written. Real GameFiles, recipe builder, download and gateway; made-up files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameFiles } from '../lib/game-files.js';
import { digest, readIndex, readTable, writeIndex } from '../lib/hd-index.js';
import { createHd } from '../lib/hd-setup.js';
import { createHdStream } from '../lib/hd-stream.js';
import { createNativeApp } from '../lib/native-app.js';
import { recipeBytes, released, tre } from './hd-recipe-fixture.mjs';
import { serve } from './hd-range-server.mjs';

const OLD = 'akilleez_hd_core_tex_10.tre', NEW = 'akilleez_hd_core_tex_30.tre', SAME = 'akilleez_hd_core_tex_11.tre', MODELS = 'akilleez_hd_wave2_geom_01.tre';
const wait = ms => new Promise(f => setTimeout(f, ms));

// The new list has the old pack again without one file, the same second pack, and models built from a recipe.
async function setup(t) {
  const d = mkdtempSync(join(tmpdir(), 'hdold-')), folder = join(d, 'game'), had = join(d, 'had'), stops = [];
  t.after(async () => { for (const s of stops) await s(); rmSync(d, { recursive: true, force: true }); });
  for (const x of ['game', 'had', 'app', 'rel', 'list']) mkdirSync(join(d, x));
  const src = randomBytes(900), own = randomBytes(50000);
  tre(join(folder, 'stock.tre'), [['mesh/a.msh', src]]); writeFileSync(join(folder, 'client.cfg'), '[SharedFile]\n\tsearchTree_00_1=stock.tre\n'); writeFileSync(join(d, 'app/SwgClient.mjs'), '');
  const files = (...names) => names.map(n => ({ path: 'texture/' + n + '.dds', data: randomBytes(90000) })), first = files('a', 'b', 'c', 'gone'), second = files('d', 'e');
  const { recipe, archive } = recipeBytes([{ path: 'appearance/a.msh', src: [['mesh/a.msh', src]], ops: [[0, 0, 0, 900], [1, own.length]], own, data: Buffer.concat([src, own]) }], { name: MODELS, pack: 'test' });
  const data = { [OLD]: released(first), [NEW]: released(first.slice(0, 3)), [SAME]: released(second), [MODELS]: archive }, file = MODELS.replace('.tre', '.recipe');
  const row = (name, priority) => { const b = data[name], head = b.subarray(0, 36), table = b.subarray(head.readUInt32LE(12), b.length - 16 * head.readUInt32LE(8)); const rows = readTable(head, table, b.length).files;
    return { name, bytes: b.length, priority, head, table, checks: Buffer.concat(rows.map(f => digest(b.subarray(f.offset, f.offset + f.stored)))), deps: Buffer.alloc(0) }; };
  const oldIndex = readIndex(writeIndex({ tag: 'x.1', packs: [row(OLD, 60), row(SAME, 61)] }));
  writeFileSync(join(d, 'list/list-recipes.bin'), writeIndex({ tag: 'x.1', packs: [row(NEW, 60), row(SAME, 61), row(MODELS, 62)], recipes: { tag: 'x.1', files: [{ name: file, bytes: recipe.length, head: recipe.subarray(0, 36), checks: digest(recipe) }] } }));
  for (const [name, b] of Object.entries({ ...data, [file]: recipe })) writeFileSync(join(d, 'rel', name), b);
  const asked = [], host = await serve({ dir: join(d, 'rel'), tag: 'x.1', hook: req => { asked.push(req.url.split('/').pop()); } }); stops.push(() => host.close());
  const net = { cacheDir: join(d, 'cache'), base: host.base, trustedHosts: new Set(['127.0.0.1']), allowHttp: true, retry: [5], freeBytes: () => 1e12 };
  // What the earlier version left behind. some: how many of its six files are there.
  async function oldDownload({ some = 6, choice = 'on' } = {}) {
    const s = createHdStream({ index: oldIndex, limit: 1e12, ...net }); s.start('full'); while (!s.complete()) await wait(5);
    writeFileSync(join(d, 'cache/chosen'), choice); writeFileSync(join(d, 'cache/left-out'), JSON.stringify({ list: oldIndex.id, packs: { [MODELS]: 'x' } }));
    const all = readdirSync(join(d, 'cache'), { recursive: true }).filter(f => /[0-9a-f]{32}$/.test(f)).sort(); assert.equal(all.length, 6);
    for (const f of all.slice(some)) rmSync(join(d, 'cache', f)); asked.length = 0;
  }
  const have = (dir, ...names) => { for (const n of names) writeFileSync(join(dir, n), data[n]); };
  const snapshot = () => [folder, had].map(x => readdirSync(x).sort().map(f => f + digest(readFileSync(join(x, f))).toString('hex')).join()).join('|');
  async function gateway({ library = null, edition } = {}) {
    if (edition) writeFileSync(join(d, 'settings.json'), JSON.stringify({ edition }));
    const said = [], hd = createHd({ dir: join(d, 'list'), warn: m => said.push(m), ...net }), before = snapshot();
    const app = createNativeApp({ appDir: join(d, 'app'), followGame: true, ...hd, hdLibrary: () => library, game: new GameFiles({ file: join(d, 'settings.json'), client: folder, native: true }) });
    const srv = createServer(async (q, r) => { if (!await app(q, r)) { r.writeHead(404); r.end(); } }); await new Promise(f => srv.listen(0, '127.0.0.1', f));
    stops.push(async () => { hd.hdStream.stop(); srv.closeAllConnections(); srv.close(); await hd.hdStream.idle(); });
    const at = 'http://127.0.0.1:' + srv.address().port;
    const choice = async body => (await fetch(at + '/native/hd-choice.json', body && { method: 'POST', headers: { 'content-type': 'application/json', 'x-swg-hd': '1' }, body: JSON.stringify(body) })).json();
    const start = async () => {
      const cfg = await (await fetch(at + '/native/config.json')).json(), h = { 'X-SWG-Archive': 'range-v1', 'X-SWG-Boot': cfg.bootId };
      return { edition: cfg.edition, names: (await (await fetch(at + '/native/archive/manifest', { headers: h })).json()).files.map(f => f.name) };
    };
    const complete = async () => { for (let i = 0; i < 600; i++) { const c = await choice(); if (c.state === 'complete') return c; await wait(10); } assert.fail(JSON.stringify(await choice())); };
    // Every HD file is right, and the player's own folders are as they were.
    const right = async () => {
      assert.deepEqual(await start(), { edition: 'hd', names: ['stock.tre', NEW, SAME, MODELS] }); assert.deepEqual(said, []); assert.equal(snapshot(), before);
      for (const [p, k] of hd.hdStream.packs.entries()) for (const f of k.files) assert.ok((await hd.hdStream.read(p, f.offset, f.offset + f.stored)).bytes.equals(data[k.name].subarray(f.offset, f.offset + f.stored)), f.name);
    };
    return { choice, start, complete, right, hdStream: hd.hdStream };
  }
  return { d, folder, had, have, asked, gateway, oldDownload, file, recipe: recipe.length, library: join(d, 'had') };
}

test('a finished earlier download: the game starts on the original files, fetches only what is new, then HD is back', async t => {
  const s = await setup(t); await s.oldDownload(); const g = await s.gateway();
  assert.deepEqual(await g.start(), { edition: 'source', names: ['stock.tre'] });
  const done = await g.complete(); assert.deepEqual([done.hd, done.leftOut, done.bytesDone], [true, 0, 5 * 90000 + s.recipe]);
  assert.deepEqual([...new Set(s.asked)], [s.file], 'only the recipe'); await g.right();
  assert.equal(readdirSync(join(s.d, 'cache'), { recursive: true }).filter(f => /[0-9a-f]{32}$/.test(f)).length, 7, 'the file only the earlier list names stays');
});

test('a half-finished earlier download goes on by itself; a paused one waits for the player', async t => {
  for (const choice of ['on', 'paused']) {
    const s = await setup(t); await s.oldDownload({ some: 3, choice }); const g = await s.gateway(); assert.equal((await g.start()).edition, 'source');
    if (choice === 'paused') { await wait(50); const now = await g.choice(); assert.equal(now.state, 'paused'); assert.ok(now.bytesDone >= 2 * 90000); assert.deepEqual(s.asked, []); await g.choice({ paused: false }); }
    await g.complete(); await g.right();
  }
});

for (const [what, edition] of [['', undefined], [', with HD chosen in the earlier version', 'hd']])
  test('a finished library of the earlier installer' + what + ': originals until the player turns HD on, then its files are copied', async t => {
    const s = await setup(t); s.have(s.had, OLD, SAME); const g = await s.gateway({ library: s.library, edition });
    assert.deepEqual(await g.start(), { edition: 'source', names: ['stock.tre'] }); const now = await g.choice(); assert.deepEqual([now.hd, now.installed, now.state], [false, false, 'none']); assert.deepEqual(s.asked, []);
    await g.choice({ hd: true }); await g.complete(); assert.deepEqual([...new Set(s.asked)], [s.file], 'only the recipe'); await g.right();
    // The old folder is not needed any more.
    rmSync(s.had, { recursive: true }); mkdirSync(s.had); assert.equal((await g.start()).edition, 'hd');
  });

test('a half-finished library: whole packs are used, partial, damaged and foreign files are not', async t => {
  const s = await setup(t); s.have(s.had, OLD); const bad = readFileSync(join(s.d, 'rel', SAME)); bad[100] ^= 1;
  writeFileSync(join(s.had, SAME), bad); writeFileSync(join(s.had, '.swg-hd-' + 'a'.repeat(64) + '.part'), bad.subarray(0, 5000)); writeFileSync(join(s.had, 'akilleez_hd_core_tex_13.tre'), 'not a pack'); writeFileSync(join(s.had, 'akilleez_hd_core_tex_14.tre'), Buffer.alloc(100, 255));
  const g = await s.gateway({ library: s.library }); await g.choice({ hd: true }); await g.complete(); await g.right();
  assert.deepEqual([...new Set(s.asked)].sort(), [SAME, s.file].sort());
});

test('packs in the game folder are copied too, built ones need no recipe, and nothing is downloaded', async t => {
  const s = await setup(t); s.have(s.folder, NEW, SAME, MODELS); const g = await s.gateway({ edition: 'hd' });
  assert.equal((await g.start()).edition, 'source', 'HD chosen earlier, but these packs cannot be used where they are'); await g.choice({ hd: true });
  const done = await g.complete(); assert.equal(done.bytesDone, done.bytesTotal); assert.deepEqual(s.asked, []); await g.right(); assert.ok(!existsSync(join(s.d, 'cache/built', MODELS)));
});

test('paused while the packs are copied: it stops, and goes on where it was', async t => {
  const s = await setup(t); s.have(s.had, OLD, SAME); const g = await s.gateway({ library: s.library });
  await g.choice({ hd: true }); assert.equal((await g.choice({ paused: true })).state, 'paused'); await g.hdStream.idle(); const { bytesDone } = await g.choice(); await wait(30);
  assert.equal((await g.choice()).bytesDone, bytesDone); await g.choice({ paused: false }); await g.complete(); assert.deepEqual([...new Set(s.asked)], [s.file]); await g.right();
});

// HD for a player with only their own game: the choice in the game's options downloads the whole set in the background,
// and only a later start uses it. With the real GameFiles; a small made-up release comes from a local server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameFiles } from '../lib/game-files.js';
import { digest, readIndex, writeIndex } from '../lib/hd-index.js';
import { createHd } from '../lib/hd-setup.js';
import { createNativeApp } from '../lib/native-app.js';
import { serve } from './hd-range-server.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
const PACK = 'akilleez_hd_test_01.tre', wait = ms => new Promise(f => setTimeout(f, ms));
function tre(files, magic = 'EERT4000') {
  let at = 36, n = 0;
  const names = Buffer.from(files.map(f => f[0] + '\0').join('')), toc = Buffer.alloc(files.length * 24), head = Buffer.alloc(36);
  files.forEach(([name, b], i) => { [i, b.length, at, 0, 0, n].forEach((v, j) => toc.writeUInt32LE(v, i * 24 + j * 4)); at += b.length; n += name.length + 1; });
  head.write(magic, 'latin1');
  [files.length, at, 0, toc.length, 0, names.length, names.length].forEach((v, j) => head.writeUInt32LE(v, 8 + j * 4));
  return Buffer.concat([head, ...files.map(f => f[1]), toc, names]);
}
async function setup(t, { game: makeGame, free = () => 1e12, own = false } = {}) {
  const d = mkdtempSync(join(tmpdir(), 'hdchoice-')), folder = join(d, 'game'), stops = [];
  t.after(async () => { for (const s of stops) await s(); rmSync(d, { recursive: true, force: true }); });
  for (const x of ['game', 'app', 'rel', 'list']) mkdirSync(join(d, x));
  const stock = tre([['a.dds', Buffer.from('original')]]), files = [['a.dds', randomBytes(400000)], ['b.dds', randomBytes(300000)]], data = tre(files);
  writeFileSync(join(folder, 'stock.tre'), stock); writeFileSync(join(folder, 'client.cfg'), '[SharedFile]\n\tsearchTree_00_1=stock.tre\n');
  if (own) {   // used where it is: the archive list of the built game names it
    writeFileSync(join(folder, PACK), data);
    writeFileSync(join(d, 'app/indices.json'), JSON.stringify([['stock.tre', 'stock', 1, stock], [PACK, 'hd', 60, data]].map(([name, role, priority, b]) => ({ name, role, priority, bytes: b.length, head: 36, sha256: sha(b.subarray(0, 36)) }))));
  }
  writeFileSync(join(d, 'app/SwgClient.mjs'), ''); writeFileSync(join(d, 'rel', PACK), data);
  const list = writeIndex({ tag: 'x.1', packs: [{ name: PACK, bytes: data.length, priority: 60, head: data.subarray(0, 36), table: data.subarray(data.readUInt32LE(12)), checks: Buffer.concat(files.map(f => digest(f[1]))), deps: Buffer.alloc(0) }] });
  assert.equal(readIndex(list).packs.length, 1); writeFileSync(join(d, 'list/list-recipes.bin'), list);
  const host = await serve({ dir: join(d, 'rel'), tag: 'x.1' }); stops.push(() => host.close());
  const snapshot = () => readdirSync(folder).map(f => f + readFileSync(join(folder, f)).toString('hex')).join();
  const before = snapshot(), game = makeGame?.(folder) ?? new GameFiles({ file: join(d, 'settings.json'), client: folder, native: true });
  async function gateway({ online = true } = {}) {   // online false: the server does not answer, so a download stays unfinished
    const { hdStream } = createHd({ dir: join(d, 'list'), cacheDir: join(d, 'cache'), base: online ? host.base : 'http://127.0.0.1:9/', trustedHosts: new Set(['127.0.0.1']), allowHttp: true, freeBytes: free });
    const app = createNativeApp({ appDir: join(d, 'app'), followGame: true, hdStream, game });
    const srv = createServer(async (q, r) => { if (!await app(q, r)) { r.writeHead(404); r.end(); } });
    await new Promise(f => srv.listen(0, '127.0.0.1', f));
    const close = () => { hdStream.stop(); srv.closeAllConnections(); srv.close(); return app.close(); }; stops.push(close);
    const at = 'http://127.0.0.1:' + srv.address().port;
    const choice = async body => { const r = await fetch(at + '/native/hd-choice.json', body && { method: 'POST', headers: { 'content-type': 'application/json', 'x-swg-hd': '1' }, body: JSON.stringify(body) }); return { status: r.status, ...await r.json() }; };
    // A page start, and the running game's reads.
    const start = async () => {
      const cfg = await (await fetch(at + '/native/config.json')).json(), h = { 'X-SWG-Archive': 'range-v1', 'X-SWG-Boot': cfg.bootId };
      assert.equal(cfg.archives, true); assert.equal((await (await fetch(at + '/native/config.json', { headers: h })).json()).archives, true, 'the running game gets the same answer');
      const load = async () => { const r = await fetch(at + '/native/archive/manifest', { headers: h }); return r.status === 200 ? r.json() : { status: r.status }; }, manifest = await load();
      const read = async name => {
        const f = manifest.files.find(x => x.name === name), parts = [];
        for (let a = 0; a < f.bytes; a += 262144) {
          const r = await fetch(at + '/native/archive/' + f.id, { headers: { ...h, Range: `bytes=${a}-${Math.min(a + 262144, f.bytes) - 1}` } });
          assert.equal(r.status, 206, name); parts.push(Buffer.from(await r.arrayBuffer()));
        }
        return Buffer.concat(parts);
      };
      return { edition: cfg.edition, names: manifest.files?.map(f => f.name), manifest, load, read };
    };
    const until = async state => { for (let i = 0; i < 300; i++) { const now = await choice(); if (now.state === state) return now; await wait(10); } assert.fail('never ' + state); };
    return { choice, start, until, close, hdStream, at };
  }
  return { gateway, stock, data, folder, cache: join(d, 'cache'), unchanged: () => assert.equal(snapshot(), before) };
}

test('a new player: downloads while playing the original, uses HD from the next start', async t => {
  const s = await setup(t), g = await s.gateway();
  const first = await g.start(); assert.deepEqual([first.edition, first.names], ['source', ['stock.tre']]);
  const none = await g.choice(); assert.deepEqual([none.hd, none.installed, none.state, none.bytesTotal, none.bytesLeft, none.bytesDone, none.freeBytes, none.enoughSpace], [false, false, 'none', 700000, 700000, 0, 1e12, true]);
  assert.equal(g.hdStream.state().mode, null);
  const asked = await g.choice({ hd: true }); assert.equal(asked.status, 200); assert.equal(asked.hd, true);
  const done = await g.until('complete'); assert.deepEqual([done.hd, done.installed, done.bytesDone, done.bytesLeft], [true, true, 700000, 0]);
  // The game that runs keeps exactly what it started with.
  assert.deepEqual(await first.load(), first.manifest); assert.ok((await first.read('stock.tre')).equals(s.stock));
  const second = await g.start(); assert.equal(second.edition, 'hd'); assert.deepEqual(second.names, ['stock.tre', PACK]);
  assert.deepEqual([second.manifest.mount, second.manifest.maxSearchPriority, second.manifest.hd], [[{ name: PACK, priority: 60 }], 99, undefined]);
  assert.ok((await second.read(PACK)).equals(s.data));
  // Back to the original: the HD game goes on, the next start is original, and the files stay for later.
  assert.equal((await g.choice({ hd: false })).hd, false);
  assert.deepEqual(await second.load(), second.manifest); assert.ok((await second.read(PACK)).equals(s.data)); assert.ok((await second.read('stock.tre')).equals(s.stock));
  const third = await g.start(); assert.deepEqual([third.edition, third.names], ['source', ['stock.tre']]);
  assert.ok((await second.read(PACK)).equals(s.data));
  assert.equal((await g.choice({ hd: true })).state, 'complete'); assert.equal((await g.start()).edition, 'hd');
  s.unchanged();
});

test('an unfinished set is never used; the download goes on at the next start, a paused one only when resumed', async t => {
  const s = await setup(t); let g = await s.gateway({ online: false });
  await g.start(); await g.choice({ hd: true });
  assert.equal((await g.choice()).state, 'downloading'); assert.deepEqual((await g.start()).names, ['stock.tre']);
  const paused = await g.choice({ paused: true }); assert.deepEqual([paused.status, paused.hd, paused.state], [200, true, 'paused']); g.close();
  g = await s.gateway(); assert.equal((await g.start()).edition, 'source'); await wait(100);
  assert.deepEqual([(await g.choice()).state, (await g.choice()).bytesDone], ['paused', 0]);
  await g.choice({ paused: false }); await g.until('complete'); g.close();
  g = await s.gateway({ online: false }); assert.equal((await g.start()).edition, 'hd');
  // Interrupted without a pause: one file is gone, so the set is not complete and the start fetches it again.
  g.close(); const d = readdirSync(s.cache).find(x => /^[0-9a-f]{2}$/.test(x)); rmSync(join(s.cache, d), { recursive: true });
  g = await s.gateway(); assert.deepEqual((await g.start()).names, ['stock.tre']); await g.until('complete'); assert.equal((await g.start()).edition, 'hd');
  s.unchanged();
});

test('too little space: refused before anything is kept or downloaded', async t => {
  let free = 700000 + 10e9 - 1;
  const s = await setup(t, { free: () => free }), g = await s.gateway(); await g.start();
  assert.equal((await g.choice()).enoughSpace, false);
  const no = await g.choice({ hd: true }); assert.deepEqual([no.status, no.hd, no.state, no.reasonCode, no.bytesLeft], [409, false, 'none', 'no_space', 700000]);
  assert.equal(existsSync(join(s.cache, 'chosen')), false); assert.equal(g.hdStream.state().mode, null);
  free++; assert.equal((await g.choice({ hd: true })).status, 200); await g.until('complete');
});

test('own HD packs: a choice made during play leaves the running game alone', async t => {
  const state = { ready: true, edition: 'historical' }, asked = [];
  const s = await setup(t, { own: true, game: folder => ({ status: async () => ({ ...state, folder }), selectEdition: async e => { asked.push(e); state.edition = e; } }) }), g = await s.gateway();
  const run = await g.start(); assert.deepEqual([(await g.choice()).installed, (await g.choice()).state], [true, 'complete']);
  for (const hd of [true, false, true]) {
    assert.deepEqual([(await g.choice({ hd })).hd, state.edition], [hd, hd ? 'hd' : 'historical']);
    assert.deepEqual(await run.load(), run.manifest); assert.ok((await run.read('stock.tre')).equals(s.stock));
  }
  const hd = await g.start(); assert.equal(hd.edition, 'hd'); assert.ok(hd.names.includes(PACK)); assert.ok((await hd.read(PACK)).equals(s.data)); assert.deepEqual(asked, ['hd', 'historical', 'hd']); assert.equal(g.hdStream.state().mode, null);
  s.unchanged();
});

test('a damaged file pauses the download with a reason; asking again tries it again', async t => {
  const s = await setup(t), g = await s.gateway(); await g.start();
  const good = readFileSync(join(s.folder, '../rel', PACK)), broken = Buffer.from(good); broken[100] ^= 1; writeFileSync(join(s.folder, '../rel', PACK), broken);
  await g.choice({ hd: true }); const now = await g.until('paused'); assert.deepEqual([now.hd, now.reasonCode, now.bytesLeft], [true, 'checksum', 400000]);
  assert.equal((await g.start()).edition, 'source');
  writeFileSync(join(s.folder, '../rel', PACK), good); await g.choice({ hd: true }); await g.until('complete');
});

test('only the page itself may choose, and files as they arrive cannot be asked for', async t => {
  const s = await setup(t), g = await s.gateway(), post = (headers, body) => fetch(g.at + '/native/hd-choice.json', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
  assert.equal((await post({}, '{"hd":true}')).status, 403);
  for (const body of ['{"hd":1}', '{}', 'null', '[]', '{"hd":true,"paused":false}']) assert.equal((await post({ 'x-swg-hd': '1' }, body)).status, 400, body);
  for (const [path, method] of [['files?since=0', 'POST'], ['start', 'POST'], ['state', 'GET']]) assert.ok([404, 405].includes((await fetch(g.at + '/native/hd/' + path, { method, headers: { 'x-swg-hd': '1' } })).status), path);
});

test('the page part and the gateway together: OK downloads, pause and resume, the next start uses HD', async t => {
  const src = readFileSync(new URL('../public/native/boot.mjs', import.meta.url), 'utf8');
  const hdChoice = new Function('BASE', /^const HD_STATES = .*$/m.exec(src)[0] + '\n' + /^async function askHd\([\s\S]*?^async function hdChoice\([\s\S]*?^\}$/m.exec(src)[0] + '\nreturn hdChoice;')('/native/');
  const s = await setup(t); let g = await s.gateway({ online: false }); const load = (path, init) => fetch(g.at + path, init); await g.start();
  let c = await hdChoice(false, load); assert.deepEqual([c.state, c.enoughSpace, c.wanted], [1, true, false]);
  c.wanted = true; await c.save(); assert.deepEqual([c.state, c.notSaved], [2, false]);
  await c.pause(true); assert.equal(c.state, 3); g.close();
  g = await s.gateway(); await g.start(); c = await hdChoice(false, load); assert.deepEqual([c.state, c.wanted], [3, true]);
  await c.pause(false); await g.until('complete'); await c.ask(); assert.equal(c.state, 4);
  assert.equal((await g.start()).edition, 'hd');
  s.unchanged();
});

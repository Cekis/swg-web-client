// Classic <-> HD while playing: complete HD files are mounted in both editions, and the game is told which one to show first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNativeApp } from '../lib/native-app.js';
import { checkLaunch } from '../public/native/boot.mjs';

const sha = b => createHash('sha256').update(b).digest('hex'), PACK = 'akilleez_hd_test_01.tre';
function tre(name, data) {
  const names = Buffer.from(name + '\0'), toc = Buffer.alloc(24), head = Buffer.alloc(36);
  [0, data.length, 36, 0, 0, 0].forEach((v, j) => toc.writeUInt32LE(v, j * 4));
  head.write('EERT4000', 'latin1'); [1, 36 + data.length, 0, 24, 0, names.length, names.length].forEach((v, j) => head.writeUInt32LE(v, 8 + j * 4));
  return Buffer.concat([head, data, toc, names]);
}
async function setup(t, { editionButton, own = true, edition = 'historical' }) {
  const d = mkdtempSync(join(tmpdir(), 'edition-')), folder = join(d, 'game'), state = { ready: true, edition };
  for (const x of ['game', 'app']) mkdirSync(join(d, x));
  const packs = [['stock.tre', 'stock', 1, tre('a.dds', Buffer.from('original'))], [PACK, 'hd', 60, tre('a.dds', randomBytes(4000))]];
  for (const [name, role, , b] of packs) if (role !== 'hd' || own) writeFileSync(join(folder, name), b);
  writeFileSync(join(folder, 'client.cfg'), '[SharedFile]\n\tsearchTree_00_1=stock.tre\n');
  writeFileSync(join(d, 'app/indices.json'), JSON.stringify(packs.map(([name, role, priority, b]) => ({ name, role, priority, bytes: b.length, head: 36, sha256: sha(b.subarray(0, 36)) }))));
  writeFileSync(join(d, 'app/SwgClient.mjs'), '');
  const game = { status: async () => ({ ...state, folder }), selectEdition: async e => { state.edition = e; } };
  const app = createNativeApp({ appDir: join(d, 'app'), followGame: true, game, editionButton });
  const srv = createServer(async (q, r) => { if (!await app(q, r)) { r.writeHead(404); r.end(); } });
  await new Promise(f => srv.listen(0, '127.0.0.1', f));
  t.after(() => { srv.closeAllConnections(); srv.close(); rmSync(d, { recursive: true, force: true }); });
  const at = 'http://127.0.0.1:' + srv.address().port + '/native/';
  const start = async () => {
    const cfg = await (await fetch(at + 'config.json')).json(), h = { 'X-SWG-Archive': 'range-v1', 'X-SWG-Boot': cfg.bootId };
    checkLaunch(cfg);
    const names = (await (await fetch(at + 'archive/manifest', { headers: h })).json()).files.map(f => f.name);
    const word = cfg.cfgs.includes('edition_live.cfg') ? await (await fetch(at + 'cfg/edition_live.cfg', { headers: h })).text() : null;
    return { cfg, names, word, again: async () => (await (await fetch(at + 'config.json', { headers: h })).json()).bootId === cfg.bootId };
  };
  return { start, state };
}

test('Classic starts with the HD files at hand, and says so to the game', async t => {
  const s = await setup(t, { editionButton: true }), run = await s.start();
  assert.ok(run.names.includes(PACK)); assert.deepEqual(run.cfg.args, ['--', '@edition_live.cfg', '@custom.cfg', '@remaster_gfx.cfg']);
  assert.match(run.word, /button=1/); assert.match(run.word, /beginOriginal=1/); assert.equal(run.cfg.beginClassic, true);
  s.state.edition = 'hd';   // the player switched in the game: this run keeps its start, the next one begins in HD
  assert.equal(await run.again(), true);
  const next = await s.start(); assert.match(next.word, /beginOriginal=0/); assert.equal(next.cfg.beginClassic, undefined);
  assert.equal(next.cfg.profileNamespace, run.cfg.profileNamespace);
});
test('without the button, or without HD files, a start is as before', async t => {
  for (const o of [{ editionButton: false }, { editionButton: true, own: false }]) {
    const run = await (await setup(t, o)).start();
    assert.deepEqual([run.names, run.cfg.args, run.word, run.cfg.beginClassic, run.cfg.edition], [['stock.tre'], ['--'], null, undefined, 'source']);
  }
  const hd = await (await setup(t, { editionButton: false, edition: 'hd' })).start();
  assert.deepEqual([hd.cfg.args, hd.word], [['--', '@custom.cfg', '@remaster_gfx.cfg'], null]);
});

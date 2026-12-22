// The graphics settings we ship (hd/remaster_gfx.cfg): used only with HD, below everything the player set.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameFiles } from '../lib/game-files.js';
import { createHd } from '../lib/hd-setup.js';
import { digest, readTable, writeIndex } from '../lib/hd-index.js';
import { recipes } from '../lib/hd-release.js';
import { createNativeApp } from '../lib/native-app.js';
import { settingsBelow } from '../lib/player-archives.js';
import { tre } from './hd-recipe-fixture.mjs';

const NAME = 'remaster_gfx.cfg', shipped = readFileSync(new URL('../hd/' + NAME, import.meta.url)), PACK = 'akilleez_hd_test_01.tre';

// What the game knows after loading client.cfg and then the @files of its start line: the last value of a line wins.
function settings(files, args, name = null, out = new Map()) {
  if (!name) { for (const f of ['client.cfg', ...args.filter(a => a.startsWith('@')).map(a => a.slice(1))]) settings(files, args, f, out); return out; }
  let section = '';
  for (const line of (files[name] ?? '').split(/\r?\n/)) {
    const [, head] = /^\s*\[(.+)\]/.exec(line) ?? [], [, include] = /^\s*\.include\s+"([^"]+)"/.exec(line) ?? [], [, key, value] = /^\s*([^#;=\s]+)\s*=\s*(\S+)/.exec(line) ?? [];
    if (head) section = head; else if (include) settings(files, args, include, out); else if (key) out.set((section + '/' + key).toLowerCase(), value);
  }
  return out;
}
const ours = settings({ 'client.cfg': shipped.toString() }, []);

async function setup(t, cfgs = {}) {
  const d = mkdtempSync(join(tmpdir(), 'hdset-')), folder = join(d, 'game'), ends = []; t.after(() => { for (const f of ends) f(); rmSync(d, { recursive: true, force: true }); });
  for (const x of ['game', 'app', 'hd']) mkdirSync(join(d, x));
  tre(join(folder, 'stock.tre'), [['a.dds', Buffer.from('original')]]); tre(join(d, PACK), [['a.dds', Buffer.from('better')]]);
  for (const [name, text] of Object.entries({ 'client.cfg': '[SharedFile]\n\tsearchTree_00_1=stock.tre\n', ...cfgs })) writeFileSync(join(folder, name), text);
  writeFileSync(join(d, 'app/SwgClient.mjs'), ''); copyFileSync(new URL('../hd/' + NAME, import.meta.url), join(d, 'hd', NAME));
  const data = readFileSync(join(d, PACK)), table = data.subarray(data.readUInt32LE(12)), { files } = readTable(data.subarray(0, 36), table, data.length);
  writeFileSync(join(d, 'hd/list.bin'), writeIndex({ tag: 'x.1', packs: [{ name: PACK, bytes: data.length, priority: 60, head: data.subarray(0, 36), table, checks: Buffer.concat(files.map(f => digest(data.subarray(f.offset, f.offset + f.stored)))), deps: Buffer.alloc(0) }] }));
  const fetcher = async (url, { headers }) => { const [, a, b] = /bytes=(\d+)-(\d+)/.exec(headers.Range).map(Number), part = data.subarray(a, b + 1);
    return { status: 206, headers: new Headers({ 'content-range': `bytes ${a}-${b}/${data.length}` }), arrayBuffer: async () => part, body: (async function* () { yield part; })() }; };
  const hd = createHd({ dir: join(d, 'hd'), cacheDir: join(d, 'cache'), base: 'http://127.0.0.1/', trustedHosts: new Set(['127.0.0.1']), allowHttp: true, fetcher, freeBytes: () => 1e12 });
  const app = createNativeApp({ appDir: join(d, 'app'), followGame: true, ...hd, game: new GameFiles({ file: join(d, 'settings.json'), client: folder, native: true }) });
  const srv = createServer(async (q, r) => { if (!await app(q, r)) { r.writeHead(404); r.end(); } }); await new Promise(f => srv.listen(0, '127.0.0.1', f)); ends.push(() => { hd.hdStream.stop(); srv.closeAllConnections(); srv.close(); });
  const at = 'http://127.0.0.1:' + srv.address().port, before = readdirSync(folder).join();
  const choose = body => fetch(at + '/native/hd-choice.json', { method: 'POST', headers: { 'content-type': 'application/json', 'x-swg-hd': '1' }, body: JSON.stringify(body) }).then(r => r.json());
  const start = async () => {
    const config = await (await fetch(at + '/native/config.json')).json(), files = {};
    for (const name of config.cfgs) { const r = await fetch(at + '/native/cfg/' + name, { headers: { 'X-SWG-Boot': config.bootId } }); assert.equal(r.status, 200, name); files[name] = await r.text(); }
    assert.equal(readdirSync(folder).join(), before, 'nothing is written into the game folder');
    return { config, files, now: settings(files, config.args) };
  };
  const withHd = async () => { await choose({ hd: true }); for (let i = 0; i < 300 && !hd.hdStream.complete(); i++) await new Promise(f => setTimeout(f, 10)); assert.ok(hd.hdStream.complete()); const s = await start(); assert.equal(s.config.edition, 'hd'); return s; };
  return { start, withHd, choose, folder };
}

test('a new player with HD gets every shipped value; before HD and after switching back, none', async t => {
  const s = await setup(t), before = await s.start();
  assert.equal(before.config.edition, 'source'); assert.ok(!before.config.cfgs.includes(NAME)); for (const key of ours.keys()) assert.ok(!before.now.has(key), key);
  const hd = await s.withHd(); assert.equal(hd.files[NAME], shipped.toString()); assert.ok(hd.config.args.includes('@' + NAME));
  for (const [key, value] of ours) assert.equal(hd.now.get(key), value, key);
  assert.equal(hd.config.profileNamespace, before.config.profileNamespace, 'saved options stay the same ones');
  await s.choose({ hd: false }); const after = await s.start(); assert.equal(after.config.edition, 'source'); assert.deepEqual([...after.now], [...before.now]);
});

test('a player with an own remaster_gfx.cfg keeps exactly that one', async t => {
  const own = '[NextGen/PostProcessing]\nsceneGrade=1\nsceneContrastPercent=120\n', s = await setup(t, { 'Remaster_Gfx.cfg': own }), hd = await s.withHd();
  assert.equal(hd.files[NAME], own); assert.equal(hd.now.get('nextgen/postprocessing/scenecontrastpercent'), '120'); assert.ok(!hd.now.has('nextgen/postprocessing/scenetoepercent'));
});

test('what the player\'s other settings files name wins over ours, the rest is ours', async t => {
  const s = await setup(t, { 'client.cfg': '[SharedFile]\n\tsearchTree_00_1=stock.tre\n.include "Options.cfg"\n', 'options.cfg': '[ClientGraphics]\r\n\tuseHardwareMouseCursor=1\r\n# gamma=3\r\n[clientterrain]\r\nTHRESHOLD = 2\r\n',
    'custom.cfg': '[ClientObject]\nrenderShadows=0\n', 'nextgen.cfg': '[NextGen/Renderer]\nanisotropyLevel=4\n' }), { now } = await s.withHd();
  const theirs = { 'clientgraphics/usehardwaremousecursor': '1', 'clientterrain/threshold': '2', 'clientobject/rendershadows': '0' };   // the game does not load nextgen.cfg here
  for (const [key, value] of ours) assert.equal(now.get(key), theirs[key] ?? value, key);
});

test('the same line in another section is another setting', () => {
  const left = settingsBelow(Buffer.from('[A]\nx=1\ny=2\n[B]\nx=3\n'), new Map([['client.cfg', Buffer.from('[a]\nX=9\n')], ['other.cfg', Buffer.from('[B]\nx=9\n')]])).toString();
  assert.equal(left, '[A]\ny=2\n[B]\nx=3\n');
});

test('the shipped file: the one in the catalog, no place or server, and no fixed game resolution', () => {
  assert.deepEqual([recipes.settings.name, recipes.settings.bytes, recipes.settings.sha256], [NAME, shipped.length, createHash('sha256').update(shipped).digest('hex')]);
  for (const line of shipped.toString().split('\n')) assert.match(line, /^(#[^\\/:]*|\[[A-Za-z_/]+\]|[A-Za-z]+=(\d+(\.\d+)?|aces_filmic)|)$/);
  assert.equal(ours.get('nextgen/postprocessing/scenegrade'), '1'); for (const key of ours.keys()) assert.doesNotMatch(key, /gameresolutiontier|screenwidth|screenheight|dpvs/);
});

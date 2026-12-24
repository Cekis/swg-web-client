// The gateway's part with a made-up player folder: packs are listed although the folder has none, and only finished files are served.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const PAGE = '..'; const { createNativeApp } = await import(PAGE + '/lib/native-app.js'), { readIndex, writeIndex, digest } = await import(PAGE + '/lib/hd-index.js'), { createHdStream } = await import(PAGE + '/lib/hd-stream.js');
const { serve } = await import('./hd-range-server.mjs');
function pack(files) { let at = 36, n = 0; const names = Buffer.from(files.map(f => f[0] + '\0').join('')), toc = Buffer.alloc(files.length * 24);
  files.forEach(([name, b], i) => { [i, b.length, at, 0, 0, n].forEach((v, j) => toc.writeUInt32LE(v, i * 24 + j * 4)); at += b.length; n += name.length + 1; });
  const h = Buffer.alloc(36); h.write('EERT4000', 'latin1'); [files.length, at, 0, toc.length, 0, names.length, names.length].forEach((v, j) => h.writeUInt32LE(v, 8 + j * 4)); return Buffer.concat([h, ...files.map(f => f[1]), toc, names]); }
test('a folder without packs starts; HD files appear as they finish; the folder is unchanged', async t => {
  const d = mkdtempSync(join(tmpdir(), 'hdroute-')); t.after(() => rmSync(d, { recursive: true, force: true })); for (const x of ['game', 'app', 'rel']) mkdirSync(join(d, x));
  const stock = pack([['a.dds', Buffer.from('original')]]); writeFileSync(join(d, 'game/stock.tre'), stock); writeFileSync(join(d, 'game/custom.cfg'), '[SharedFile]\n\tmaxSearchPriority=20\n\tsearchTree_00_1=stock.tre\n'); writeFileSync(join(d, 'game/remaster_gfx.cfg'), ''); writeFileSync(join(d, 'game/client.cfg'), '');
  writeFileSync(join(d, 'app/SwgClient.mjs'), ''); writeFileSync(join(d, 'app/indices.json'), JSON.stringify([{ name: 'stock.tre', bytes: stock.length, head: 36, sha256: createHash('sha256').update(stock.subarray(0, 36)).digest('hex'), role: 'stock', priority: 1 }]));
  const hd = randomBytes(90000), data = pack([['a.dds', hd], ['b.dds', randomBytes(50)]]), name = 'akilleez_hd_test_01.tre'; writeFileSync(join(d, 'rel', name), data);
  const index = readIndex(writeIndex({ tag: 'x.1', packs: [{ name, bytes: data.length, priority: 60, head: data.subarray(0, 36), table: data.subarray(data.readUInt32LE(12)), checks: Buffer.concat([digest(hd), digest(data.subarray(90036, 90086))]), deps: Buffer.alloc(0) }] }));
  const host = await serve({ dir: join(d, 'rel'), tag: 'x.1' }); t.after(() => host.close());
  const s = createHdStream({ index, cacheDir: join(d, 'cache'), base: host.base, trustedHosts: new Set(['127.0.0.1']), allowHttp: true, freeBytes: () => 1e12 });
  const before = readdirSync(join(d, 'game')).map(f => f + readFileSync(join(d, 'game', f)).toString('hex')).join();
  const app = createNativeApp({ appDir: join(d, 'app'), hdWhilePlaying: true, hdStream: s, game: { async status() { return { ready: true, edition: 'hd', folder: join(d, 'game') }; } } });
  t.after(() => app.close());   // it keeps archives open for the next read
  const srv = createServer(async (q, r) => { if (!await app(q, r)) { r.writeHead(404); r.end(); } }); await new Promise(f => srv.listen(0, '127.0.0.1', f)); t.after(() => { srv.closeAllConnections(); srv.close(); });
  const call = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => { const q = request({ host: '127.0.0.1', port: srv.address().port, path, method, headers }, r => { const c = []; r.on('data', x => c.push(x)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, body: Buffer.concat(c) })); }); q.on('error', no); q.end(body); });
  const cfg = JSON.parse((await call('/native/config.json')).body); assert.equal(cfg.ready, true);
  const custom = (await call('/native/cfg/custom.cfg', { headers: { 'X-SWG-Boot': cfg.bootId } })).body.toString(); assert.equal(custom, readFileSync(join(d, 'game/custom.cfg'), 'latin1'));
  const m = await call('/native/archive/manifest', { headers: { 'X-SWG-Archive': 'range-v1', 'X-SWG-Boot': cfg.bootId } }); assert.equal(m.status, 200, m.body.toString()); const man = JSON.parse(m.body), row = man.files.find(f => f.name === name); assert.deepEqual(man.hd, [{ name, files: 2 }]);
  assert.deepEqual([man.mount, man.maxSearchPriority], [[{ name, priority: 60 }], 99]);
  const read = (a, b) => call('/native/archive/' + row.id, { headers: { 'X-SWG-Archive': 'range-v1', Range: `bytes=${a}-${b}` } });
  let r = await read(0, 65535); assert.equal(r.status, 206); assert.equal(r.headers['x-swg-unfinished'], '1'); assert.equal(r.body.toString('latin1', 0, 4), 'EERT');
  const post = (p, b, h = { 'X-SWG-HD': '1' }) => call('/native/hd/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(b) });
  assert.equal((await post('start', { mode: 'stream' }, {})).status, 403); assert.equal((await post('start', { mode: 'x' })).status, 400); assert.equal((await post('start', { mode: 'stream' })).status, 200);
  let j = JSON.parse((await post('files?since=0', [0])).body); for (let i = 0; i < 200 && !j.files.length; i++) { await new Promise(f => setTimeout(f, 10)); j = JSON.parse((await post('files?since=0', [])).body); } assert.deepEqual(j.files, [0]);
  r = await read(0, data.length - 1); assert.ok(r.body.subarray(36, 90036).equals(hd)); assert.equal(r.headers['x-swg-unfinished'], '2');
  assert.deepEqual(JSON.parse((await call('/native/hd/completed?since=0')).body).names, ['a.dds']); assert.equal(JSON.parse((await call('/native/hd/state')).body).state, 'ready');
  assert.equal(readdirSync(join(d, 'game')).map(f => f + readFileSync(join(d, 'game', f)).toString('hex')).join(), before);
});

test('our option rows are added to the player\'s file in memory; an unexpected file is served as it is', async t => {
  const rows = Buffer.from("\t\thdImage='main.comp.hdImage'\n===\n\t<Page Name='hdPreset'>\n\t</Page>\n");
  for (const good of [true, false]) {
    const d = mkdtempSync(join(tmpdir(), 'hdrows-')); t.after(() => rmSync(d, { recursive: true, force: true })); for (const x of ['game/ui', 'app']) mkdirSync(join(d, x), { recursive: true });
    const own = Buffer.from(["<Data", good ? "localPageName='[@ui_opt:page_graphics]'" : "somethingElse='x'", '/>', '<Text>@ui_opt:page_graphics</Text>', "ScrollExtent='493,1251'", '>', '</Page>', ''].join('\r\n'));
    const stock = pack([['a.dds', Buffer.from('original')]]), sha = b => createHash('sha256').update(b).digest('hex'); writeFileSync(join(d, 'game/stock.tre'), stock); writeFileSync(join(d, 'game/ui/ui_options.inc'), own);
    writeFileSync(join(d, 'game/custom.cfg'), '[SharedFile]\n\tmaxSearchPriority=20\n\tsearchTree_00_1=stock.tre\n'); writeFileSync(join(d, 'game/remaster_gfx.cfg'), ''); writeFileSync(join(d, 'game/client.cfg'), ''); writeFileSync(join(d, 'app/SwgClient.mjs'), '');
    writeFileSync(join(d, 'app/indices.json'), JSON.stringify([{ name: 'stock.tre', bytes: stock.length, head: 36, sha256: sha(stock.subarray(0, 36)), role: 'stock', priority: 1 }])); writeFileSync(join(d, 'app/loose.json'), JSON.stringify([{ name: 'ui/ui_options.inc', bytes: own.length, sha256: sha(own) }]));
    const app = createNativeApp({ appDir: join(d, 'app'), optionRows: rows, game: { async status() { return { ready: true, edition: 'hd', folder: join(d, 'game') }; } } });
    t.after(() => app.close());
    const srv = createServer(async (q, r) => { if (!await app(q, r)) { r.writeHead(404); r.end(); } }); await new Promise(f => srv.listen(0, '127.0.0.1', f)); t.after(() => { srv.closeAllConnections(); srv.close(); });
    const at = 'http://127.0.0.1:' + srv.address().port, cfg = await (await fetch(at + '/native/config.json')).json(), h = { 'X-SWG-Archive': 'range-v1', 'X-SWG-Boot': cfg.bootId };
    const row = (await (await fetch(at + '/native/archive/manifest', { headers: h })).json()).loose[0], r = await fetch(at + '/native/archive/' + row.id, { headers: { ...h, Range: `bytes=0-${row.bytes - 1}` } }), got = Buffer.from(await r.arrayBuffer());
    assert.equal(r.status, 206); assert.equal(got.length, row.bytes);
    if (good) assert.equal(got.toString(), "<Data\r\n\t\thdImage='main.comp.hdImage'\r\nlocalPageName='[@ui_opt:page_graphics]'\r\n/>\r\n<Text>@ui_opt:page_graphics</Text>\r\nScrollExtent='493,1887'\r\n>\r\n\t<Page Name='hdPreset'>\r\n\t</Page>\r\n</Page>\r\n"); else assert.ok(got.equals(own));
    assert.ok(readFileSync(join(d, 'game/ui/ui_options.inc')).equals(own));
  }
});

test('an HD pack that is pinned but absent is no error; one the player has is used as it is', async t => {
  for (const has of [false, true]) {
    const d = mkdtempSync(join(tmpdir(), 'hdown-')); t.after(() => rmSync(d, { recursive: true, force: true })); for (const x of ['game', 'app']) mkdirSync(join(d, x));
    const sha = b => createHash('sha256').update(b).digest('hex'), name = 'akilleez_hd_test_01.tre', stock = pack([['a.dds', Buffer.from('original')]]), hd = randomBytes(900), data = pack([['a.dds', hd]]), pin = (n, b, role, priority) => ({ name: n, bytes: b.length, head: 36, sha256: sha(b.subarray(0, 36)), role, priority });
    writeFileSync(join(d, 'game/stock.tre'), stock); if (has) writeFileSync(join(d, 'game', name), data); writeFileSync(join(d, 'game/custom.cfg'), '[SharedFile]\n\tmaxSearchPriority=60\n\tsearchTree_00_1=stock.tre\n' + (has ? '\tsearchTree_00_60=' + name + '\n' : '')); writeFileSync(join(d, 'game/remaster_gfx.cfg'), ''); writeFileSync(join(d, 'game/client.cfg'), '');
    writeFileSync(join(d, 'app/SwgClient.mjs'), ''); writeFileSync(join(d, 'app/indices.json'), JSON.stringify([pin('stock.tre', stock, 'stock', 1), pin(name, data, 'hd', 60)]));
    const index = readIndex(writeIndex({ tag: 'x.1', packs: [{ name, bytes: data.length, priority: 60, head: data.subarray(0, 36), table: data.subarray(data.readUInt32LE(12)), checks: digest(hd), deps: Buffer.alloc(0) }] }));
    const app = createNativeApp({ appDir: join(d, 'app'), hdWhilePlaying: true, hdStream: createHdStream({ index, cacheDir: join(d, 'cache') }), game: { async status() { return { ready: true, edition: 'hd', folder: join(d, 'game') }; } } });
    t.after(() => app.close());
    const srv = createServer(async (q, r) => { if (!await app(q, r)) { r.writeHead(404); r.end(); } }); await new Promise(f => srv.listen(0, '127.0.0.1', f)); t.after(() => { srv.closeAllConnections(); srv.close(); });
    const at = 'http://127.0.0.1:' + srv.address().port, cfg = await (await fetch(at + '/native/config.json')).json(), h = { 'X-SWG-Archive': 'range-v1', 'X-SWG-Boot': cfg.bootId };
    const r = await fetch(at + '/native/archive/manifest', { headers: h }); assert.equal(r.status, 200); const m = await r.json(); assert.equal(m.files.filter(f => f.name === name).length, 1); assert.deepEqual(m.hd, [{ name: has ? 'own0' : name, files: 1 }]);
    assert.equal((await (await fetch(at + '/native/cfg/custom.cfg', { headers: h })).text()).split('=' + name).length, has ? 2 : 1);
    assert.deepEqual(m.mount, has ? undefined : [{ name, priority: 60 }]);
    const id = m.files.find(f => f.name === name).id, b = await fetch(at + '/native/archive/' + id, { headers: { ...h, Range: 'bytes=36-935' } }); assert.equal(Buffer.from(await b.arrayBuffer()).equals(hd), has);
  }
});

test('with the player\'s own settings files: the original game has our option rows and no HD packs; HD adds them', async t => {
  const d = mkdtempSync(join(tmpdir(), 'hdfollow-')); t.after(() => rmSync(d, { recursive: true, force: true })); for (const x of ['game/ui', 'app']) mkdirSync(join(d, x), { recursive: true });
  const name = 'akilleez_hd_test_01.tre', hd = randomBytes(900), data = pack([['a.dds', hd]]), stock = pack([['a.dds', Buffer.from('original')]]);
  const own = Buffer.from(['<Data', "localPageName='[@ui_opt:page_graphics]'", '/>', '<Text>@ui_opt:page_graphics</Text>', "ScrollExtent='493,1251'", '>', '</Page>', ''].join('\r\n'));
  writeFileSync(join(d, 'game/stock.tre'), stock); writeFileSync(join(d, 'game/ui/ui_options.inc'), own); writeFileSync(join(d, 'game/client.cfg'), '[SharedFile]\n\tsearchTree_00_1=stock.tre\n'); writeFileSync(join(d, 'app/SwgClient.mjs'), '');
  const index = readIndex(writeIndex({ tag: 'x.1', packs: [{ name, bytes: data.length, priority: 60, head: data.subarray(0, 36), table: data.subarray(data.readUInt32LE(12)), checks: digest(hd), deps: Buffer.alloc(0) }] }));
  for (const edition of ['source', 'hd']) {
    const s = createHdStream({ index, cacheDir: join(d, 'cache'), base: 'http://127.0.0.1:9/', trustedHosts: new Set(['127.0.0.1']), allowHttp: true }), state = { ready: true, edition, folder: join(d, 'game') };
    const app = createNativeApp({ appDir: join(d, 'app'), followGame: true, hdWhilePlaying: true, hdStream: s, optionRows: Buffer.from("\t\thdImage='x'\n===\n\t<Page Name='hdPreset'>\n\t</Page>\n"), game: { async status() { return state; } } });
    t.after(() => app.close());
    const srv = createServer(async (q, r) => { if (!await app(q, r)) { r.writeHead(404); r.end(); } }); await new Promise(f => srv.listen(0, '127.0.0.1', f)); t.after(() => { srv.closeAllConnections(); srv.close(); s.stop(); });
    const at = 'http://127.0.0.1:' + srv.address().port, cfg = await (await fetch(at + '/native/config.json')).json(), h = { 'X-SWG-Archive': 'range-v1', 'X-SWG-Boot': cfg.bootId };
    const r = await fetch(at + '/native/archive/manifest', { headers: h }), m = await r.json(); assert.equal(r.status, 200, JSON.stringify(m)); assert.equal(m.edition, edition);
    const row = m.playerFiles.find(f => f.name === 'ui/ui_options.inc'), text = await (await fetch(at + '/native/archive/' + row.id, { headers: { ...h, Range: `bytes=0-${row.bytes - 1}` } })).text(); assert.match(text, /hdPreset/);
    assert.equal(m.files.some(f => f.name === name), edition === 'hd'); assert.equal(Boolean(m.hd), edition === 'hd'); assert.equal(Boolean(s.state().mode), edition === 'hd');
    if (edition === 'hd') assert.deepEqual([m.mount, m.maxSearchPriority], [[{ name, priority: 60 }], 99]); else assert.equal(m.mount, undefined);
  }
  assert.ok(readFileSync(join(d, 'game/ui/ui_options.inc')).equals(own));
});

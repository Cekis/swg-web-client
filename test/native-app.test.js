import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { request } from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gateway } from '../server.js';
import { parsePins, parseRange, MAX_RANGE } from '../lib/native-app.js';
import { attachUserProfile, bindArchives, displayOptions, hasArchiveExports } from '../public/native/boot.mjs';
import { readFileSync } from 'node:fs';

const sha = b => createHash('sha256').update(b).digest('hex');

// Synthetic install: a whole-pinned TOC, a TRE whose header and index block are
// pinned, and an HD-only TRE. Bytes are deterministic so ranges can be checked.
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'swg-native-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app'), game = join(root, 'game');
  mkdirSync(app); mkdirSync(game);
  writeFileSync(join(app, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  writeFileSync(join(app, 'SwgClient.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
  writeFileSync(join(app, 'notes.txt'), 'not served');
  writeFileSync(join(app, 'native.css'), 'shadow of our own file');
  mkdirSync(join(app, 'sub.js'));
  const toc = Buffer.from('TOC synthetic catalog\n'.repeat(8));
  const tre = Buffer.alloc(MAX_RANGE * 2 + 1000);
  for (let i = 0; i < tre.length; i++) tre[i] = (i * 31 + (i >> 8)) & 255;
  tre.writeUInt32LE(4096, 12); tre.writeUInt32LE(100, 20); tre.writeUInt32LE(28, 28);
  const hd = Buffer.alloc(64, 7);
  writeFileSync(join(game, 'sku0_client.toc'), toc);
  writeFileSync(join(game, 'data_test_00.tre'), tre);
  writeFileSync(join(game, 'hd_test.tre'), hd);
  writeFileSync(join(game, 'custom.cfg'), '[SharedFile]\nsearchTOC_00_0=sku0_client.toc\n');
  writeFileSync(join(game, 'client.cfg'), '.include "login.cfg"\n');
  writeFileSync(join(game, 'secret.txt'), 'outside the catalog');
  const pins = [
    { name: 'sku0_client.toc', role: 'stock', priority: 0, bytes: toc.length, head: toc.length, sha256: sha(toc) },
    { name: 'data_test_00.tre', role: 'stock', priority: null, bytes: tre.length, head: 36, sha256: sha(tre.subarray(0, 36)),
      indexHash: sha(tre.subarray(4096, 4096 + 128)) },
    { name: 'hd_test.tre', role: 'hd', priority: 60, bytes: hd.length, head: 36, sha256: sha(hd.subarray(0, 36)) },
  ];
  writeFileSync(join(app, 'indices.json'), JSON.stringify(pins));
  return { root, app, game, tre, toc };
}

async function start(t, { native, edition = 'historical', folder, ready = true } = {}) {
  const state = { ready, folder, edition };
  const game = { requireAssets: async () => ({ edition }), status: async () => state };
  const server = gateway({ host: '127.0.0.1', port: 41002 }, game, { native });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const port = server.address().port, origin = 'http://127.0.0.1:' + port;
  const get = (path, headers = {}) => fetch(origin + path, { headers });
  const archive = (path, headers = {}) => get('/native/archive/' + path, { 'X-SWG-Archive': 'range-v1', ...headers });
  return { state, port, origin, get, archive };
}

// fetch() cannot send a forged Host header; use a raw request for that case.
function raw(port, path, headers) {
  return new Promise((ok, bad) => {
    const r = request({ host: '127.0.0.1', port, path, headers }, res => { res.resume(); ok(res.statusCode); });
    r.on('error', bad); r.end();
  });
}

test('without SWG_NATIVE_APP /native is a plain 404 and existing routes are unchanged', async t => {
  const { get } = await start(t);
  for (const path of ['/native/', '/native', '/native/SwgClient.mjs', '/native/archive/manifest']) {
    const r = await get(path);
    assert.equal(r.status, 404, path);
    assert.deepEqual(await r.json(), { error: 'missing' });
    assert.equal(r.headers.get('cross-origin-embedder-policy'), null);
  }
  const home = await get('/');
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('cross-origin-embedder-policy'), null);
  assert.match(home.headers.get('content-security-policy'), /^default-src 'self'/);
});

test('/native serves the page with isolation headers and a Wasm-capable CSP', async t => {
  const f = fixture(t);
  const { get, port } = await start(t, { native: { appDir: f.app }, folder: f.game });
  const r = await get('/native/', { 'Sec-Fetch-Site': 'none' });
  assert.equal(r.status, 200);
  const page = await r.text();
  assert.match(page, /<canvas id="canvas" tabindex="0"/);
  assert.match(page, /<canvas id="draw"/);
  assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(r.headers.get('cross-origin-embedder-policy'), 'require-corp');
  assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin');
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(csp, /worker-src 'self'/);
  assert.match(csp, new RegExp(`connect-src 'self' ws://127\\.0\\.0\\.1:${port} wss://127\\.0\\.0\\.1:${port}`));
  assert.doesNotMatch(csp, /unsafe-inline|'unsafe-eval'/);
  const moved = await fetch(r.url.replace(/\/native\/$/, '/native'), { redirect: 'manual' });
  assert.equal(moved.status, 308);
  assert.equal(moved.headers.get('location'), '/native/');
  const boot = await get('/native/native-boot.mjs');
  assert.equal(boot.status, 200);
  assert.equal(boot.headers.get('content-type'), 'text/javascript');
  assert.equal(boot.headers.get('cross-origin-embedder-policy'), 'require-corp');
  const css = await get('/native/native.css');
  assert.doesNotMatch(await css.text(), /shadow of our own file/);
});

test('app files are allow-listed by name and type', async t => {
  const f = fixture(t);
  const { get } = await start(t, { native: { appDir: f.app }, folder: f.game });
  const wasm = await get('/native/SwgClient.wasm');
  assert.equal(wasm.status, 200);
  assert.equal(wasm.headers.get('content-type'), 'application/wasm');
  assert.deepEqual([...new Uint8Array(await wasm.arrayBuffer())], [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
  assert.equal((await get('/native/SwgClient.mjs')).headers.get('content-type'), 'text/javascript');
  for (const path of ['/native/notes.txt', '/native/indices.json', '/native/sub.js', '/native/../server.js',
    '/native/%2e%2e/server.js', '/native/..%2fserver.js', '/native/cfg/../secret.txt', '/native/cfg/secret.txt',
    '/native/cfg/%2e%2e%2fsecret.txt', '/native//etc/passwd', '/native/archive/../../secret.txt'])
    assert.equal((await get(path, { 'X-SWG-Archive': 'range-v1' })).status, 404, path);
});

test('config names the allowed cfgs, the launcher arguments and the same-origin relay', async t => {
  const f = fixture(t);
  const { get, port, state } = await start(t, { native: { appDir: f.app, present: 'draw' }, folder: f.game });
  const config = await (await get('/native/config.json')).json();
  assert.match(config.profileNamespace, /^swg-v1-historical-[0-9a-f]{12}$/);
  assert.equal(config.profileNamespace.includes(f.root), false);
  assert.deepEqual(config, { ready: true, edition: 'historical', entry: 'SwgClient.mjs', present: 'draw',
    cfgs: ['client.cfg'], args: ['--'],
    profileNamespace: config.profileNamespace,
    udp: `ws://127.0.0.1:${port}/udp`, archives: true });
  state.ready = false;
  const unready = await (await get('/native/config.json')).json();
  assert.equal(unready.profileNamespace, null);
});

test('historical edition isolates HD cfgs while hd edition includes them', async t => {
  const f = fixture(t);
  writeFileSync(join(f.game, 'remaster_gfx.cfg'), '[ClientGraphics]\n');
  writeFileSync(join(f.game, 'nextgen.cfg'), '[NextGen]\n');
  const { get, state } = await start(t, { native: { appDir: f.app }, folder: f.game, edition: 'historical' });
  const histCfg = await (await get('/native/config.json')).json();
  assert.deepEqual(histCfg.cfgs, ['client.cfg']);
  assert.deepEqual(histCfg.args, ['--']);
  assert.match(histCfg.profileNamespace, /^swg-v1-historical-[0-9a-f]{12}$/);
  assert.equal(histCfg.profileNamespace.includes(f.root), false);
  assert.equal((await get('/native/cfg/custom.cfg')).status, 404);
  assert.equal((await get('/native/cfg/remaster_gfx.cfg')).status, 404);
  assert.equal((await get('/native/cfg/nextgen.cfg')).status, 404);
  state.edition = 'hd';
  const hdCfg = await (await get('/native/config.json')).json();
  assert.deepEqual(hdCfg.cfgs, ['client.cfg', 'custom.cfg', 'remaster_gfx.cfg', 'nextgen.cfg']);
  assert.deepEqual(hdCfg.args, ['--', '@custom.cfg', '@remaster_gfx.cfg']);
  assert.match(hdCfg.profileNamespace, /^swg-v1-hd-[0-9a-f]{12}$/);
  assert.notEqual(hdCfg.profileNamespace, histCfg.profileNamespace);
  assert.equal(hdCfg.profileNamespace.includes(f.root), false);
  assert.equal((await get('/native/cfg/custom.cfg')).status, 200);
  assert.equal((await get('/native/cfg/remaster_gfx.cfg')).status, 200);
  assert.equal((await get('/native/cfg/nextgen.cfg')).status, 200);
});

test('cfgs come from the selected game folder with Range support', async t => {
  const f = fixture(t);
  const { get, state } = await start(t, { native: { appDir: f.app }, folder: f.game, edition: 'hd' });
  const whole = await get('/native/cfg/custom.cfg');
  assert.equal(whole.status, 200);
  assert.equal(await whole.text(), '[SharedFile]\nsearchTOC_00_0=sku0_client.toc\n');
  const part = await get('/native/cfg/custom.cfg', { Range: 'bytes=1-10' });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 1-10/44');
  assert.equal(await part.text(), 'SharedFile');
  assert.equal((await get('/native/cfg/custom.cfg', { Range: 'bytes=999-' })).status, 416);
  assert.equal((await get('/native/cfg/login.cfg')).status, 404);
  state.ready = false;
  assert.equal((await get('/native/cfg/custom.cfg')).status, 409);
});

test('symlinked cfgs and archives are refused', async t => {
  const f = fixture(t);
  symlinkSync(join(f.game, 'secret.txt'), join(f.game, 'user.cfg'));
  const { get } = await start(t, { native: { appDir: f.app }, folder: f.game });
  assert.equal((await get('/native/cfg/user.cfg')).status, 404);
  assert.deepEqual((await (await get('/native/config.json')).json()).cfgs, ['client.cfg']);
});

test('archive manifest and byte ranges match a synthetic archive', async t => {
  const f = fixture(t);
  const { archive } = await start(t, { native: { appDir: f.app }, folder: f.game });
  const m = await archive('manifest');
  assert.equal(m.status, 200);
  assert.equal(m.headers.get('cross-origin-embedder-policy'), 'require-corp');
  const manifest = await m.json();
  assert.equal(manifest.version, 1);
  assert.equal(manifest.edition, 'historical');
  assert.deepEqual(manifest.files.map(x => [x.name, x.bytes, x.priority]),
    [['sku0_client.toc', f.toc.length, 0], ['data_test_00.tre', f.tre.length, null]]);
  assert.ok(manifest.files.every(x => /^[0-9a-f]{32}$/.test(x.id)));
  assert.doesNotMatch(JSON.stringify(manifest), new RegExp(f.root.replace(/[/\\]/g, '.')));
  const id = manifest.files[1].id;
  for (const [a, b] of [[0, 35], [7337, 7337 + MAX_RANGE - 1], [f.tre.length - 37, f.tre.length - 1]]) {
    const r = await archive(id, { Range: `bytes=${a}-${b}` });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-range'), `bytes ${a}-${b}/${f.tre.length}`);
    assert.equal(r.headers.get('content-type'), 'application/octet-stream');
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(f.tre.subarray(a, b + 1)));
  }
  for (const range of [undefined, 'bytes=0-', 'bytes=-10', `bytes=0-${MAX_RANGE}`, 'bytes=10-5',
    `bytes=0-${f.tre.length}`, 'bytes=0-1,4-5']) {
    const r = await archive(id, range ? { Range: range } : {});
    assert.equal(r.status, 416, String(range));
    assert.equal(r.headers.get('content-range'), 'bytes */' + f.tre.length);
  }
  assert.equal((await archive('0'.repeat(32), { Range: 'bytes=0-1' })).status, 404);
  assert.equal((await archive('data_test_00.tre', { Range: 'bytes=0-1' })).status, 404);
  const bare = await fetch(new URL('/native/archive/' + id, m.url), { headers: { Range: 'bytes=0-1' } });
  assert.equal(bare.status, 403);
});

test('the catalog follows the edition and refuses a changed install', async t => {
  const f = fixture(t);
  const { archive, state } = await start(t, { native: { appDir: f.app }, folder: f.game, edition: 'hd' });
  const hd = await (await archive('manifest')).json();
  assert.deepEqual(hd.files.map(x => x.name), ['sku0_client.toc', 'data_test_00.tre', 'hd_test.tre']);
  state.edition = 'historical';
  const historical = await (await archive('manifest')).json();
  assert.equal(historical.files.length, 2);
  // Old ids die with the old catalog.
  assert.equal((await archive(hd.files[1].id, { Range: 'bytes=0-1' })).status, 404);
  const id = historical.files[1].id;
  writeFileSync(join(f.game, 'data_test_00.tre'), Buffer.alloc(f.tre.length));
  assert.equal((await archive(id, { Range: 'bytes=0-1' })).status, 409);
  state.folder = join(f.root, 'missing');
  assert.deepEqual(await (await archive('manifest')).json(), { error: 'archives' });
  state.ready = false;
  const r = await archive('manifest');
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: 'gameFiles' });
});

test('foreign origins, hosts and cross-site fetches are refused', async t => {
  const f = fixture(t);
  const { get, port } = await start(t, { native: { appDir: f.app }, folder: f.game });
  assert.equal((await get('/native/', { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await get('/native/SwgClient.wasm', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await get('/native/SwgClient.wasm', { 'Sec-Fetch-Site': 'none' })).status, 403);
  assert.equal((await get('/native/archive/manifest', { 'X-SWG-Archive': 'range-v1', Origin: 'http://localhost:' + port })).status, 403);
  assert.equal(await raw(port, '/native/', { Host: 'evil.example:' + port }), 403);
  assert.equal(await raw(port, '/native/', { Host: 'localhost:' + port }), 403);
  const post = await fetch(`http://127.0.0.1:${port}/native/config.json`, { method: 'POST' });
  assert.equal(post.status, 405);
});

test('an app directory needs the entry module and valid pins', async t => {
  const f = fixture(t);
  assert.throws(() => gateway({ host: '', port: '' }, { status: async () => ({}) }, { native: { appDir: f.game } }), /SwgClient\.mjs/);
  writeFileSync(join(f.app, 'indices.json'), '[{"name":"../x.tre"}]');
  assert.throws(() => gateway({ host: '', port: '' }, { status: async () => ({}) }, { native: { appDir: f.app } }), /indices/);
  assert.throws(() => parsePins('[]'));
  assert.throws(() => parsePins(JSON.stringify([{ name: 'a.tre', role: 'stock', priority: 100, bytes: 40, head: 36, sha256: '0'.repeat(64) }])));
  // A preview-only gateway never offers the native client.
  const server = gateway({ host: '', port: '' }, { status: async () => ({}) }, { previewOnly: true, native: { appDir: f.app } });
  assert.ok(server);
});

test('parseRange handles explicit, open and suffix ranges', () => {
  assert.deepEqual(parseRange(undefined, 10), { start: 0, end: 9, partial: false });
  assert.deepEqual(parseRange('bytes=2-4', 10), { start: 2, end: 4, partial: true });
  assert.deepEqual(parseRange('bytes=8-', 10), { start: 8, end: 9, partial: true });
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9, partial: true });
  assert.deepEqual(parseRange('bytes=5-99', 10), { start: 5, end: 9, partial: true });
  for (const bad of ['bytes=10-', 'bytes=4-2', 'bytes=-0', 'bytes=-', 'items=1-2', 'bytes=1-2,3-4']) assert.equal(parseRange(bad, 10), null, bad);
});

test('boot binds a sealed catalog exactly once before main', () => {
  const heap = new Uint8Array(4096), added = [];
  let sealed = false;
  const read = p => { let s = ''; while (heap[p]) s += String.fromCharCode(heap[p++]); return s; };
  const m = {
    HEAPU8: heap, _malloc: () => 1024, _free: () => {},
    _swg_archive_count: () => added.length,
    _swg_archive_add: (n, i, b) => sealed ? 0 : (added.push([read(n), read(i), b]), 1),
    _swg_archive_seal: () => (sealed = true, added.length),
  };
  assert.equal(hasArchiveExports(m), true);
  assert.equal(hasArchiveExports({}), false);
  const catalog = { version: 1, edition: 'hd', files: [
    { name: 'sku0_client.toc', id: 'a'.repeat(32), bytes: 100, priority: 0 },
    { name: 'hd_test.tre', id: 'b'.repeat(32), bytes: 64, priority: 60 },
    { name: 'data_test_00.tre', id: 'c'.repeat(32), bytes: 64, priority: null }] };
  assert.deepEqual(bindArchives(m, catalog), [{ name: 'sku0_client.toc', priority: 0 }, { name: 'hd_test.tre', priority: 60 }]);
  assert.deepEqual(added.map(x => x[0]), ['sku0_client.toc', 'hd_test.tre', 'data_test_00.tre']);
  assert.equal(added[1][1], 'b'.repeat(32));
  assert.throws(() => bindArchives(m, catalog), /catalog/);
  const fresh = { ...m, _swg_archive_count: () => 0 };
  assert.throws(() => bindArchives(fresh, { ...catalog, files: [{ name: '../x.tre', id: 'a'.repeat(32), bytes: 64, priority: null }] }), /record/);
});

test('bindArchives supports Memory64 BigInt pointers', () => {
  const heap = new Uint8Array(65536 + 512), added = [];
  let freed;
  const read = p => { let s = ''; for (let i = Number(p); heap[i]; i++) s += String.fromCharCode(heap[i]); return s; };
  const m = {
    HEAPU8: heap,
    _malloc: () => 65536n,
    _free: p => { freed = p; },
    _swg_archive_count: () => added.length,
    _swg_archive_add: (n, i, b) => {
      assert.equal(typeof n, 'bigint');
      assert.equal(typeof i, 'bigint');
      added.push([read(n), read(i), b]);
      return 1;
    },
    _swg_archive_seal: () => added.length,
  };
  const catalog = {
    version: 1, edition: 'historical',
    files: [
      { name: 'sku0_client.toc', id: 'a'.repeat(32), bytes: 100, priority: 0 },
      { name: 'data_test_00.tre', id: 'b'.repeat(32), bytes: 64, priority: null },
    ],
  };
  assert.deepEqual(bindArchives(m, catalog), [{ name: 'sku0_client.toc', priority: 0 }]);
  assert.deepEqual(added, [
    ['sku0_client.toc', 'a'.repeat(32), 100],
    ['data_test_00.tre', 'b'.repeat(32), 64],
  ]);
  assert.equal(freed, 65536n);
});

test('present=draw follows the offscreen display contract; canvas keeps the harness options', () => {
  const input = { id: 'canvas' }, draw = { id: 'draw' };
  assert.deepEqual(displayOptions({ present: 'draw', entry: 'SwgClient.mjs' }, input, draw), { canvas: draw, SWG_CANVAS: '#canvas' });
  assert.deepEqual(displayOptions({ present: 'canvas', entry: 'SwgClient.mjs' }, input, draw),
    { canvas: input, SWG_CANVAS: '#canvas', mainScriptUrlOrBlob: '/native/SwgClient.mjs' });
  const dir = new URL('../public/native/', import.meta.url);
  const page = readFileSync(new URL('index.html', dir), 'utf8');
  const boot = readFileSync(new URL('boot.mjs', dir), 'utf8');
  const css = readFileSync(new URL('native.css', dir), 'utf8');
  // #canvas is the only focusable canvas; #draw ships hidden and is never shown.
  assert.match(page, /<canvas id="draw"[^>]* hidden>/);
  assert.equal((page.match(/tabindex/g) || []).length, 1);
  assert.match(page, /<canvas id="canvas" tabindex="0"/);
  assert.doesNotMatch(boot, /hidden\s*=\s*false|getContext\(|transferControlToOffscreen|requestAnimationFrame/);
  assert.match(css, /#draw, #draw\[hidden\] \{ display: none; \}/);
  assert.doesNotMatch(css, /z-index|::before|::after/);
});

function looseFixture(t) {
  const f = fixture(t);
  const paths = ['datatables/data/sample.iff', 'object/' + 's'.repeat(112) + '.iff', 'string/en/table.stf', 'ui/ui_hud_space.inc', 'ui/ui_root.ui'];
  const rows = paths.map((name, index) => {
    const data = Buffer.alloc(128 + index, index + 1);
    mkdirSync(join(f.game, ...name.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(f.game, name), data);
    return { name, bytes: data.length, sha256: sha(data) };
  });
  writeFileSync(join(f.app, 'loose.json'), JSON.stringify(rows));
  return { ...f, rows };
}

test('HD loose resources use opaque ranges with the native priority and edition boundary intact', async t => {
  const f = looseFixture(t);
  const { get, archive, state } = await start(t, { native: { appDir: f.app }, folder: f.game, edition: 'hd' });
  const catalog = await (await archive('manifest')).json();
  assert.deepEqual(catalog.files.map(row => row.priority), [0, null, 60]);
  assert.deepEqual(catalog.loose.map(({ name, bytes }) => ({ name, bytes })), f.rows.map(({ name, bytes }) => ({ name, bytes })));
  const row = catalog.loose.at(-1);
  assert.deepEqual(Object.keys(row).sort(), ['bytes', 'id', 'name']);
  const testRange = { Range: 'bytes=7-14' };
  const r = await archive(row.id, testRange);
  assert.equal(r.status, 206);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), Buffer.alloc(8, 5));
  assert.equal((await get('/native/loose.json')).status, 404);
  assert.equal((await archive(row.name, testRange)).status, 404);
  state.edition = 'historical';
  const hist = await (await archive('manifest')).json();
  assert.equal(hist.files.length, 2);
  assert.equal(hist.loose, undefined);
  assert.equal((await archive(row.id, testRange)).status, 404);
  state.edition = 'hd';
  const other = await (await archive('manifest')).json();
  assert.notEqual(other.loose.at(-1).id, row.id);
  writeFileSync(join(f.game, row.name), Buffer.alloc(row.bytes, 2));
  assert.equal((await archive(other.loose.at(-1).id, testRange)).status, 409);
});

test('Missing or altered HD files reject the catalog without affecting Historical', async t => {
  const f = looseFixture(t);
  const { archive, state } = await start(t, { native: { appDir: f.app }, folder: f.game, edition: 'hd' });
  const save = rows => writeFileSync(join(f.app, 'loose.json'), JSON.stringify(rows));
  const first = f.rows[0];
  for (const bad of [[], [first, first], [...f.rows].reverse(), [{ ...first, bytes: 9 }],
    [{ ...first, name: 'ui/not_installed.inc' }], [{ ...first, name: 'datatables/note.txt' }],
    [{ ...first, name: 'object/../ui/name.iff' }], [{ ...first, name: 'ui/ui_root.ui', sha256: '0'.repeat(64) }]]) {
    save(bad);
    assert.equal((await archive('manifest')).status, 409);
  }
  save(f.rows);
  writeFileSync(join(f.game, first.name), Buffer.alloc(first.bytes, 12));
  assert.equal((await archive('manifest')).status, 409);
  state.edition = 'historical';
  assert.equal((await archive('manifest')).status, 200);
});

test('Native binding registers the long loose paths alongside the original mount records', async t => {
  const f = looseFixture(t);
  const { archive } = await start(t, { native: { appDir: f.app }, folder: f.game, edition: 'hd' });
  const catalog = await (await archive('manifest')).json(), added = [];
  const heap = new Uint8Array(1024);
  const ascii = offset => String.fromCharCode(...heap.subarray(offset, heap.indexOf(0, offset)));
  const m = { HEAPU8: heap, _malloc: n => { assert.ok(n >= 293); return 64; }, _free: () => {},
    _swg_archive_add: (p, i, bytes) => { added.push({ name: ascii(p), id: ascii(i), bytes }); return 1; },
    _swg_archive_count: () => 0, _swg_archive_seal: () => added.length };
  const loose = catalog.loose;
  assert.throws(() => bindArchives(m, { ...catalog, edition: 'historical' }), /loose/);
  assert.throws(() => bindArchives(m, { ...catalog, loose: [{ ...loose[0], id: catalog.files[0].id }] }), /identity/);
  assert.throws(() => bindArchives(m, { ...catalog, loose: [loose[0], loose[0]] }), /row/);
  assert.equal(added.length, 0);
  assert.deepEqual(bindArchives(m, catalog), [{ name: 'sku0_client.toc', priority: 0 }, { name: 'hd_test.tre', priority: 60 }]);
  assert.deepEqual(added.slice(catalog.files.length), loose);
});

test('HD native reads its 24-byte lights file, material and audio tables, and secondary resource roots', async t => {
  const f = looseFixture(t);
  const extra = [
    ['appearance/collision/door.flr', 63], ['appearance/fence.apt', 66],
    ['appearance/lod/panel.lod', 72], ['appearance/mesh/panel.msh', 512],
    ['appearance/trail.swh', 89], ['clientdata/item/blue.cdf', 331],
    ['customization/customization_id_manager.iff', 3697], ['misc/object_template_crc_string_table.iff', 128],
    ['shader/fence.sht', 445], ['texture/fence.dds', 1024],
    ['defaultLights.iff', 24], ['footstep_surface_map.json', 22926],
    ['pbr_materials.json', 27316], ['reverb_zones.json', 2733894],
  ];
  const rows = [...f.rows];
  for (const [name, bytes] of extra) {
    if (name.includes('/')) mkdirSync(join(f.game, ...name.split('/').slice(0, -1)), { recursive: true });
    const data = Buffer.alloc(bytes, rows.length + 1);
    writeFileSync(join(f.game, name), data);
    rows.push({ name, bytes, sha256: sha(data) });
  }
  rows.sort((a, b) => a.name < b.name ? -1 : 1);
  writeFileSync(join(f.app, 'loose.json'), JSON.stringify(rows));
  const { archive, state } = await start(t, { native: { appDir: f.app }, folder: f.game, edition: 'hd' });
  const catalog = await (await archive('manifest')).json();
  assert.deepEqual(catalog.loose.map(r => r.name), rows.map(r => r.name));
  const picked = catalog.loose.find(r => r.name === 'defaultLights.iff');
  const res = await archive(picked.id, { Range: 'bytes=0-23' });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), 'bytes 0-23/24');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), readFileSync(join(f.game, picked.name)));
  const added = [], m = { HEAPU8: new Uint8Array(1024), _malloc: () => 16, _free: () => {},
    _swg_archive_add: (at, token, size) => {
      const end = m.HEAPU8.indexOf(0, at);
      added.push([new TextDecoder().decode(m.HEAPU8.slice(at, end)), size]);
      return 1;
    }, _swg_archive_count: () => 0, _swg_archive_seal: () => added.length };
  bindArchives(m, catalog);
  assert.deepEqual(added.slice(catalog.files.length), rows.map(r => [r.name, r.bytes]));
  state.edition = 'historical';
  assert.equal((await (await archive('manifest')).json()).loose, undefined);
  assert.equal((await archive(picked.id, { Range: 'bytes=0-23' })).status, 404);
});

test('HD resource selection rejects machine state, arbitrary root files and extension or size mismatches', async t => {
  const f = looseFixture(t);
  const { archive } = await start(t, { native: { appDir: f.app }, folder: f.game, edition: 'hd' });
  for (const [name, bytes] of [
    ['local_machine_options.iff', 512], ['defaultlights.iff', 24], ['defaultLights.iff', 25],
    ['reverb_zones.json', 80], ['something.json', 180], ['prefs.iff', 80],
    ['user.cfg', 1024], ['misc/state.json', 128], ['texture/overlay.inc', 256],
    ['shader/a.dll', 96], ['clientdata/a.cdf', 24], ['appearance/test.iff', 128],
  ]) {
    if (name.includes('/')) mkdirSync(join(f.game, name.split('/')[0]), { recursive: true });
    const data = Buffer.alloc(bytes, 7);
    writeFileSync(join(f.game, name), data);
    writeFileSync(join(f.app, 'loose.json'), JSON.stringify([{ name, bytes, sha256: sha(data) }]));
    assert.equal((await archive('manifest')).status, 409, name);
  }
});

test('attachUserProfile mounts SWGUSERFS at /swg with namespace and inputs when available', async () => {
  let attached = null;
  let flushed = 0;
  let fsCalled = false;
  const inputs = { 'client.cfg': new Uint8Array([1, 2]), 'nextgen.cfg': new Uint8Array([3, 4]) };
  const Module = {
    SWGUSERFS: {
      attach: async opts => { attached = opts; },
      flush: () => { flushed++; },
    },
    FS: {
      mkdir: () => { fsCalled = true; },
      mount: () => { fsCalled = true; },
      syncfs: () => { fsCalled = true; },
    },
  };
  const profile = await attachUserProfile(Module, { profileNamespace: 'swg-v1-hd-abcdef012345' }, inputs);
  assert.equal(profile.mode, 'userfs');
  assert.deepEqual(attached, { mountpoint: '/swg', namespace: 'swg-v1-hd-abcdef012345', inputs });
  assert.equal('nextgen.cfg' in attached.inputs, true);
  assert.equal(fsCalled, false);
  profile.flush();
  assert.equal(flushed, 1);

  const noFlushProfile = await attachUserProfile({ SWGUSERFS: { attach: async () => {} } }, { profileNamespace: 'swg-v1-hd-000000000000' }, inputs);
  assert.equal(noFlushProfile.mode, 'userfs');
  assert.doesNotThrow(() => noFlushProfile.flush());
});

test('attachUserProfile falls back to IDBFS at /profile when SWGUSERFS or namespace is absent', async () => {
  const calls = [];
  const IDBFS = { kind: 'idbfs' };
  const Module = {
    IDBFS,
    FS: {
      mkdir: dir => calls.push(['mkdir', dir]),
      mount: (fs, opts, dir) => calls.push(['mount', fs, opts, dir]),
      syncfs: (populate, cb) => { calls.push(['syncfs', populate]); cb(null); },
    },
  };
  const profile = await attachUserProfile(Module, { profileNamespace: 'swg-v1-historical-abcdef012345' }, {});
  assert.equal(profile.mode, 'idbfs');
  assert.deepEqual(calls, [
    ['mkdir', '/profile'],
    ['mount', IDBFS, {}, '/profile'],
    ['syncfs', true],
  ]);
  profile.flush();
  assert.deepEqual(calls.at(-1), ['syncfs', false]);

  calls.length = 0;
  let userfsAttached = false;
  const fallbackNoNamespace = await attachUserProfile(
    { ...Module, SWGUSERFS: { attach: async () => { userfsAttached = true; } } },
    { profileNamespace: null },
    {}
  );
  assert.equal(userfsAttached, false);
  assert.equal(fallbackNoNamespace.mode, 'idbfs');
  assert.deepEqual(calls, [
    ['mkdir', '/profile'],
    ['mount', IDBFS, {}, '/profile'],
    ['syncfs', true],
  ]);
});

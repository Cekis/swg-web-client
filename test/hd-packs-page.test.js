// The HD pack page behind SWG_HD_RECIPES: made-up packs, recipes served by a fake release (no network, no game files).
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gateway } from '../server.js';
import { createHdPacks, releaseBase } from '../lib/hd-recipe-packs.js';
import { rows, summary } from '../public/hd-packs/page.mjs';
import { randomBytes } from 'node:crypto';
import { recipeBytes, sha, simplePack, tre } from './hd-recipe-fixture.mjs';

function world(t) {
  const root = mkdtempSync(join(tmpdir(), 'hd-packs-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app'), game = join(root, 'game'), work = join(root, 'work'), packs = join(root, 'packs');
  mkdirSync(app); mkdirSync(game);
  writeFileSync(join(app, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  const toc = Buffer.from('made-up catalog\n'.repeat(4));
  writeFileSync(join(game, 'sku0_client.toc'), toc);
  writeFileSync(join(app, 'indices.json'), JSON.stringify([{ name: 'sku0_client.toc', role: 'stock', priority: 0, bytes: toc.length, head: toc.length, sha256: sha(toc) }]));
  const a = simplePack(game, 'made_up_one.tre', 'akilleez_hd_test_a.tre');
  const b = simplePack(game, 'made_up_two.tre', 'akilleez_hd_test_b.tre', 9000);
  const pack = (p, name, priority) => ({ name, priority, bytes: p.archive.length, sha256: sha(p.archive),
    recipe: { name: name.replace(/\.tre$/, '.recipe'), bytes: p.recipe.length, sha256: sha(p.recipe) } });
  const catalog = { published: true, tag: 'made-up-tag.1', packs: [pack(a, 'akilleez_hd_test_a.tre', 61), pack(b, 'akilleez_hd_test_b.tre', 62)] };
  const files = new Map([[catalog.packs[0].recipe.name, a.recipe], [catalog.packs[1].recipe.name, b.recipe]]);
  const calls = [];
  // GitHub-like: the release address redirects to the download host, which honours Range.
  const fetcher = async (url, init) => {
    calls.push({ url, range: init.headers.Range });
    const u = new URL(url);
    if (u.hostname === 'github.com') return { status: 302, headers: new Headers({ location: 'https://objects.githubusercontent.com/x/' + u.pathname.split('/').pop() }) };
    const body = files.get(u.pathname.split('/').pop());
    if (!body) return { status: 404, headers: new Headers() };
    const from = init.headers.Range ? Number(/bytes=(\d+)-/.exec(init.headers.Range)[1]) : 0;
    const part = body.subarray(from);
    return { status: from ? 206 : 200, headers: new Headers(from ? { 'content-range': 'bytes ' + from + '-' + (body.length - 1) + '/' + body.length } : {}), body: (async function* () { for (let i = 0; i < part.length; i += 128) { await new Promise(r => setImmediate(r)); yield part.subarray(i, i + 128); } })() };
  };
  return { root, app, game, work, packs, catalog, files, calls, fetcher, built: { [catalog.packs[0].name]: a.archive, [catalog.packs[1].name]: b.archive } };
}

async function serve(t, w, hdPacks) {
  const state = { ready: true, folder: w.game, edition: 'hd' };
  const game = { requireAssets: async () => ({ edition: 'hd' }), status: async () => state };
  const server = gateway({ host: '127.0.0.1', port: 41002 }, game, { native: { appDir: w.app, ...(hdPacks && { hdPacks }) } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = path => fetch(origin + path);
  const post = (path, headers = { 'X-SWG-HD': '1' }) => fetch(origin + path, { method: 'POST', headers });
  return { get, post, origin };
}
const settle = async (packs, folder) => { await packs.idle(); return packs.status(folder); };

test('hd packs: without the switch every response is what it was', async t => {
  const w = world(t), s = await serve(t, w, null);
  const page = await s.get('/native/');
  assert.ok(Buffer.from(await page.arrayBuffer()).equals(readFileSync(new URL('../public/native/index.html', import.meta.url))));
  const control = await s.get('/native/no-such-file.mjs'), controlBody = await control.text();
  for (const path of ['/native/hd-packs.mjs', '/native/hd-packs.css', '/native/hd-packs.json', '/native/?hd=later']) {
    const r = await s.get(path);
    if (path === '/native/?hd=later') { assert.equal(r.status, 200); continue; }
    assert.equal(r.status, control.status, path);
    assert.equal(await r.text(), controlBody, path);
  }
  const p = await s.post('/native/hd-packs/start');
  assert.equal(p.status, 405);
  assert.deepEqual(w.calls, []);
});

test('hd packs: the page comes first, says what is missing, and downloads nothing before Start', async t => {
  const w = world(t);
  const packs = createHdPacks({ catalog: w.catalog, workDir: w.work, packDir: w.packs, fetcher: w.fetcher, freeBytes: () => 2 ** 40 });
  const s = await serve(t, w, packs);
  assert.match(await (await s.get('/native/')).text(), /<title>SWG native client: HD packs<\/title>/);
  assert.match(await (await s.get('/native/?hd=later')).text(), /native-boot\.mjs/);
  assert.equal((await s.get('/native/hd-packs.mjs')).headers.get('content-type'), 'text/javascript');
  const st = await (await s.get('/native/hd-packs.json')).json();
  assert.equal(st.state, 'missing');
  assert.equal(st.missing, 2);
  const recipes = w.catalog.packs.reduce((n, p) => n + p.recipe.bytes, 0), packsBytes = w.catalog.packs.reduce((n, p) => n + p.bytes, 0);
  assert.equal(st.downloadLeft, recipes);
  assert.equal(st.diskNeed, recipes + packsBytes + 2 ** 30);
  assert.match(summary(st), /^2 HD packs are not built yet\. Start downloads 1 MB of recipes and needs 1\.0 GB of free disk space \(1024 GB free\)\.$/);
  assert.deepEqual(rows(st).map(r => r.state), ['Not built', 'Not built']);
  assert.deepEqual(w.calls, []);
  assert.equal((await s.post('/native/hd-packs/start', {})).status, 403);
  assert.deepEqual(w.calls, []);
});

test('hd packs: Start downloads from our release only, checks, builds each pack and then opens the game', async t => {
  const w = world(t);
  const packs = createHdPacks({ catalog: w.catalog, workDir: w.work, packDir: w.packs, fetcher: w.fetcher, freeBytes: () => 2 ** 40 });
  const s = await serve(t, w, packs);
  const started = await (await s.post('/native/hd-packs/start')).json();
  assert.equal(started.state, 'working');
  const end = await settle(packs, w.game);
  assert.equal(end.state, 'ready', end.message);
  for (const p of w.catalog.packs) assert.ok(readFileSync(join(w.packs, p.name)).equals(w.built[p.name]));
  assert.ok(w.calls.filter(c => new URL(c.url).hostname === 'github.com').every(c => c.url === releaseBase + 'made-up-tag.1/' + c.url.split('/').pop()));
  assert.deepEqual(readdirSync(w.work), []);
  assert.match(await (await s.get('/native/')).text(), /native-boot\.mjs/);
  assert.equal(summary(end), 'All HD packs are built. You can start the game.');
});

test('hd packs: pause keeps the work, Start continues it', async t => {
  const w = world(t);
  const packs = createHdPacks({ catalog: w.catalog, workDir: w.work, packDir: w.packs, fetcher: w.fetcher, freeBytes: () => 2 ** 40 });
  packs.start(w.game);
  while (!packs.status(w.game).packs[0].download.done) await new Promise(r => setImmediate(r));
  packs.pause(w.game);
  const paused = await settle(packs, w.game);
  assert.equal(paused.state, 'paused');
  assert.match(paused.message, /Paused\. Press Start to continue/);
  packs.start(w.game);
  const end = await settle(packs, w.game);
  assert.equal(end.state, 'ready', end.message);
  assert.ok(w.calls.some(c => c.range), 'the second Start asked only for the rest');
});

test('hd packs: plain messages for a missing original, too little space, a damaged download and a foreign redirect', async t => {
  const w = world(t);
  // too little space: nothing is downloaded
  let packs = createHdPacks({ catalog: w.catalog, workDir: w.work, packDir: w.packs, fetcher: w.fetcher, freeBytes: () => 2 ** 20 });
  let st = packs.start(w.game);
  assert.equal(st.state, 'stopped');
  assert.match(st.message, /^There is not enough free disk space: the HD packs need 1\.0 GB \(including 1 GB spare\) and 0\.0 GB is free\./);
  assert.deepEqual(w.calls, []);
  // damaged download: removed, said plainly
  const good = w.files.get(w.catalog.packs[0].recipe.name);
  w.files.set(w.catalog.packs[0].recipe.name, Buffer.from(good).fill(1, 50, 60));
  packs = createHdPacks({ catalog: w.catalog, workDir: w.work, packDir: w.packs, fetcher: w.fetcher, freeBytes: () => 2 ** 40 });
  packs.start(w.game);
  st = await settle(packs, w.game);
  assert.equal(st.message, 'The downloaded recipe for akilleez_hd_test_a.tre was damaged and has been removed. Press Start to download it again.');
  assert.deepEqual(readdirSync(w.work), []);
  w.files.set(w.catalog.packs[0].recipe.name, good);
  // missing original: named
  rmSync(join(w.game, 'made_up_one.tre'));
  packs.start(w.game);
  st = await settle(packs, w.game);
  assert.match(st.message, /^1 original game file is not in your game folder: test\/akilleez_hd_test_a\.msh\./);
  // a redirect to someone else's address (a fresh folder, so nothing is downloaded yet)
  const w2 = world(t);
  const evil = async () => ({ status: 302, headers: new Headers({ location: 'https://example.com/x.recipe' }) });
  packs = createHdPacks({ catalog: w2.catalog, workDir: w2.work, packDir: w2.packs, fetcher: evil, freeBytes: () => 2 ** 40 });
  packs.start(w2.game);
  st = await settle(packs, w2.game);
  assert.equal(st.message, 'The download of akilleez_hd_test_a.tre was sent to an address that is not ours, so it was stopped.');
});

test('hd packs: an interrupted build is shown and continues on Start', async t => {
  const w = world(t);
  let stop = 0;
  const build = async options => (await import('../lib/hd-recipe.js')).buildFromRecipe({ ...options, journalEvery: { files: 1, bytes: 1 },
    progress: x => { options.progress(x); if (x.phase === 'building' && !stop++) throw Error('power cut'); } });
  let packs = createHdPacks({ catalog: w.catalog, workDir: w.work, packDir: w.packs, fetcher: w.fetcher, freeBytes: () => 2 ** 40, build });
  packs.start(w.game);
  let st = await settle(packs, w.game);
  assert.equal(st.state, 'stopped');
  packs = createHdPacks({ catalog: w.catalog, workDir: w.work, packDir: w.packs, fetcher: w.fetcher, freeBytes: () => 2 ** 40 });
  st = packs.status(w.game);
  assert.equal(st.packs[0].state, 'interrupted');
  assert.equal(rows(st)[0].state, 'Stopped part way');
  packs.start(w.game);
  st = await settle(packs, w.game);
  assert.equal(st.state, 'ready', st.message);
  assert.ok(readFileSync(join(w.packs, 'akilleez_hd_test_a.tre')).equals(w.built['akilleez_hd_test_a.tre']));
  assert.ok(!existsSync(join(w.packs, 'akilleez_hd_test_a.tre.part')));
});

test('hd packs: a modded original costs only its own file; the pack is built and counts as built', async t => {
  const w = world(t);
  rmSync(join(w.game, 'made_up_two.tre'));
  // pack b now has no usable file at all; give it a second file of our own so the rest can be built
  const packs = createHdPacks({ catalog: w.catalog, workDir: w.work, packDir: w.packs, fetcher: w.fetcher, freeBytes: () => 2 ** 40 });
  packs.start(w.game);
  const st = await settle(packs, w.game);
  assert.equal(st.packs[0].state, 'ready');
  assert.equal(st.packs[1].state, 'missing');
  assert.match(st.message, /^1 original game file is not in your game folder: test\/akilleez_hd_test_b\.msh\./);
  assert.ok(existsSync(join(w.root, 'packs', 'akilleez_hd_test_a.tre')) && !existsSync(join(w.game, 'akilleez_hd_test_a.tre')));
});

test('hd packs: a pack built without some files is shown as built, with the files named', async t => {
  const w = world(t);
  const keep = randomBytes(3000), lost = randomBytes(2000);
  tre(join(w.game, 'made_up_three.tre'), [['test/keep.msh', keep]]);  // test/lost.msh is not in the client
  const items = [
    { path: 'test/keep_hd.msh', src: [['test/keep.msh', keep]], ops: [[0, 0, 0, 3000]], own: Buffer.alloc(0), data: keep },
    { path: 'test/lost_hd.msh', src: [['test/lost.msh', lost]], ops: [[0, 0, 0, 2000]], own: Buffer.alloc(0), data: lost },
  ];
  const { recipe, archive } = recipeBytes(items, { name: 'akilleez_hd_test_c.tre', pack: 'akilleez_hd_test_c' });
  const catalog = { published: true, tag: 'made-up-tag.1', packs: [{ name: 'akilleez_hd_test_c.tre', priority: 63, bytes: archive.length, sha256: sha(archive),
    recipe: { name: 'akilleez_hd_test_c.recipe', bytes: recipe.length, sha256: sha(recipe) } }] };
  w.files.set('akilleez_hd_test_c.recipe', recipe);
  const packs = createHdPacks({ catalog, workDir: w.work, packDir: w.packs, fetcher: w.fetcher, freeBytes: () => 2 ** 40 });
  packs.start(w.game);
  const st = await settle(packs, w.game);
  assert.equal(st.state, 'ready');
  assert.equal(st.packs[0].state, 'partial');
  assert.equal(st.message, 'All HD packs are built. akilleez_hd_test_c.tre was built without 1 file whose original game file is missing in your game folder: test/lost_hd.msh.');
  assert.equal(rows(st)[0].state, 'Built without some files (1 file left out: test/lost_hd.msh)');
  assert.equal(packs.needed(w.game), false);
  assert.equal(st.partial, 1);
  assert.match(summary(st), /1 pack is without some files .* press Try again to complete it\.$/);
  assert.deepEqual(readdirSync(w.work), ['akilleez_hd_test_c.recipe'], 'kept, so the pack can be completed later without a download');
});

// A pack replacing a stock file, and a second pack replacing the same file again: the release's mount order decides.
function overrideWorld(t) {
  const root = mkdtempSync(join(tmpdir(), 'hd-mount-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app'), game = join(root, 'game'), work = join(root, 'work'), packs = join(root, 'packs');
  mkdirSync(app); mkdirSync(game);
  writeFileSync(join(app, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  const stock = randomBytes(4000), name = 'appearance/made_up_rock.msh';
  tre(join(game, 'made_up_stock.tre'), [[name, stock]]);
  // an older installed copy of a pack that a built pack replaces (same name, other bytes)
  tre(join(game, 'akilleez_hd_test_old.tre'), [[name, Buffer.concat([stock.subarray(0, 3000), Buffer.from('old installed pack')])]]);
  writeFileSync(join(game, 'custom.cfg'), '[SharedFile]\n\tsearchTree_00_1=made_up_stock.tre\n');
  const variant = (packName, own) => recipeBytes([{ path: name, src: [[name, stock]], ops: [[0, 0, 0, 3000], [1, own.length]], own,
    data: Buffer.concat([stock.subarray(0, 3000), own]) }], { name: packName, pack: packName.replace(/\.tre$/, '') });
  const w = variant('akilleez_hd_test_w.tre', Buffer.from('first pack')), z = variant('akilleez_hd_test_z.tre', Buffer.from('second pack, wins'));
  const old = variant('akilleez_hd_test_old.tre', Buffer.from('rebuilt pack'));
  const entry = (v, packName, priority) => ({ name: packName, priority, bytes: v.archive.length, sha256: sha(v.archive),
    recipe: { name: packName.replace(/\.tre$/, '.recipe'), bytes: v.recipe.length, sha256: sha(v.recipe) } });
  const files = new Map([['akilleez_hd_test_w.recipe', w.recipe], ['akilleez_hd_test_z.recipe', z.recipe], ['akilleez_hd_test_old.recipe', old.recipe]]);
  const fetcher = async url => {
    const body = files.get(new URL(url).pathname.split('/').pop());
    return { status: 200, headers: new Headers(), body: (async function* () { yield body; })() };
  };
  return { root, app, game, work, packs, name, stock, fetcher, w, z, old, entry };
}
// boot.mjs keeps its export list fixed, so its internal hd_packs.cfg writer is taken from the source.
function packsCfg(mount) {
  const src = readFileSync(new URL('../public/native/boot.mjs', import.meta.url), 'utf8');
  const re = /^const BUILT_NAME_RE = .*$/m.exec(src)[0], fn = /^function packsCfg\(mount(?:, maxSearchPriority)?\) \{[\s\S]*?^\}$/m.exec(src)[0];
  return new Function('mount', re + '\n' + fn + '\nreturn packsCfg(mount);')(mount);
}
async function pinApp(o, extra = []) {
  const { pinRow } = await import('../lib/hd-recipe-packs.js');
  const rows = [{ ...pinRow(join(o.game, 'made_up_stock.tre'), 'made_up_stock.tre', 1), role: 'stock' }, ...extra];
  writeFileSync(join(o.app, 'indices.json'), JSON.stringify(rows));
  return readFileSync(join(o.app, 'indices.json'));
}
// Every file in a folder with its size, times and inode, to prove the installation is untouched.
async function snapshot(dir) {
  const { lstatSync } = await import('node:fs');
  return readdirSync(dir, { recursive: true }).sort().map(n => { const st = lstatSync(join(dir, n), { bigint: true }); return [n, st.size, st.mtimeNs, st.ctimeNs, st.ino]; });
}
// What the native client would read: the archives of the served manifest, highest mount priority first, each from
// the folder the gateway admitted it from (the game folder, or our pack folder for built packs).
async function winner(s, o, name) {
  const { readTree } = await import('../lib/visual-mounts.js');
  const { openSync: open, closeSync: close, statSync } = await import('node:fs');
  const res = await fetch(s.origin + '/native/archive/manifest', { headers: { 'X-SWG-Archive': 'range-v1' } });
  const manifest = await res.json();
  const listed = existsSync(join(o.packs, 'registered.json')) ? JSON.parse(readFileSync(join(o.packs, 'registered.json'), 'utf8')) : [];
  const built = new Map(listed.map(r => [r.name, r]));
  const mounted = manifest.files.filter(f => f.priority !== null).sort((a, b) => b.priority - a.priority);
  for (const f of mounted) {
    const mine = built.has(f.name) && existsSync(join(o.packs, f.name)) && statSync(join(o.packs, f.name)).size === f.bytes && built.get(f.name).bytes === f.bytes;
    const path = join(mine ? o.packs : o.game, f.name), fd = open(path, 'r');
    try {
      const e = readTree(fd, f.name, statSync(path).size, f.priority, 2 ** 25).get(name);
      if (e) {
        const { inflateSync } = await import('node:zlib');
        const raw = readFileSync(path).subarray(e.offset, e.offset + e.packed);
        return { archive: f.name, bytes: raw[0] === 0x78 && raw[1] === 0x9c ? inflateSync(raw) : raw, manifest, header: res.headers.get('x-swg-hd-built') };
      }
    } finally { close(fd); }
  }
}

test('hd packs: a built pack is mounted from our own folder, wins over the stock file, and the installation is not changed', async t => {
  const o = overrideWorld(t);
  const indices = await pinApp(o);
  const before = await snapshot(o.game);
  const catalog = { published: true, tag: 'made-up-tag.1', packs: [o.entry(o.w, 'akilleez_hd_test_w.tre', 61)] };
  const packs = createHdPacks({ catalog, workDir: o.work, packDir: o.packs, fetcher: o.fetcher, freeBytes: () => 2 ** 40 });
  const s = await serve(t, { app: o.app, game: o.game }, packs);
  assert.equal((await winner(s, o, o.name)).archive, 'made_up_stock.tre');
  await s.post('/native/hd-packs/start');
  const st = await settle(packs, o.game);
  assert.equal(st.state, 'ready', st.message);
  assert.deepEqual(JSON.parse(readFileSync(join(o.packs, 'registered.json'), 'utf8')).map(r => [r.name, r.role, r.priority]), [['akilleez_hd_test_w.tre', 'hd', 61]]);
  const after = await winner(s, o, o.name);
  assert.equal(after.archive, 'akilleez_hd_test_w.tre');
  assert.ok(after.bytes.equals(Buffer.concat([o.stock.subarray(0, 3000), Buffer.from('first pack')])));
  // a new name: the page adds its search entry, since the game's cfgs do not name it
  assert.deepEqual(after.manifest.mount, [{ name: 'akilleez_hd_test_w.tre', priority: 61 }]);
  assert.equal(new TextDecoder().decode(packsCfg(after.manifest.mount)), '[SharedFile]\n\tsearchTree_00_61=akilleez_hd_test_w.tre\n');
  // the player's installation and the app's own archive list are exactly as before
  assert.deepEqual(await snapshot(o.game), before);
  assert.ok(readFileSync(join(o.app, 'indices.json')).equals(indices));
});

test('hd packs: a built pack with the name of an installed pack is used instead of it; the installed file stays', async t => {
  const o = overrideWorld(t);
  const { pinRow } = await import('../lib/hd-recipe-packs.js');
  await pinApp(o, [pinRow(join(o.game, 'akilleez_hd_test_old.tre'), 'akilleez_hd_test_old.tre', 70)]);
  const before = await snapshot(o.game);
  // a different priority than the installed one is refused (the release keeps today's order)
  const wrong = createHdPacks({ catalog: { published: true, tag: 'made-up-tag.1', packs: [o.entry(o.old, 'akilleez_hd_test_old.tre', 71)] },
    workDir: o.work, packDir: o.packs, fetcher: o.fetcher, freeBytes: () => 2 ** 40 });
  const s0 = await serve(t, { app: o.app, game: o.game }, wrong);
  await s0.post('/native/hd-packs/start');
  assert.match((await settle(wrong, o.game)).message, /akilleez_hd_test_old\.tre is installed at mount priority 70, not 71/);
  rmSync(o.packs, { recursive: true });
  const packs = createHdPacks({ catalog: { published: true, tag: 'made-up-tag.1', packs: [o.entry(o.old, 'akilleez_hd_test_old.tre', 70)] },
    workDir: o.work, packDir: o.packs, fetcher: o.fetcher, freeBytes: () => 2 ** 40 });
  const s = await serve(t, { app: o.app, game: o.game }, packs);
  assert.match((await winner(s, o, o.name)).bytes.toString('latin1'), /old installed pack$/);
  await s.post('/native/hd-packs/start');
  assert.equal((await settle(packs, o.game)).state, 'ready');
  const win = await winner(s, o, o.name);
  assert.equal(win.archive, 'akilleez_hd_test_old.tre');
  assert.match(win.bytes.toString('latin1'), /rebuilt pack$/);
  assert.equal(win.manifest.mount, undefined, 'the installed cfg already names it');
  assert.deepEqual(await snapshot(o.game), before);
  // deleted by hand: the game starts with the installed copy again, and says so
  rmSync(join(o.packs, 'akilleez_hd_test_old.tre'));
  const back = await winner(s, o, o.name);
  assert.match(back.bytes.toString('latin1'), /old installed pack$/);
  assert.equal(back.header, 'missing=akilleez_hd_test_old.tre;changed=');
});

test('hd packs: two packs with the same file: the release order decides, and a shared priority is refused', async t => {
  const o = overrideWorld(t);
  const { registerPin } = await import('../lib/hd-recipe-packs.js');
  await pinApp(o);
  // red case: equal priorities would leave the winner to chance
  assert.throws(() => createHdPacks({ catalog: { published: true, tag: 'made-up-tag.1', packs: [o.entry(o.w, 'akilleez_hd_test_w.tre', 70), o.entry(o.z, 'akilleez_hd_test_z.tre', 70)] }, workDir: o.work, packDir: o.packs }),
    /catalog is not valid/);
  const catalog = { published: true, tag: 'made-up-tag.1', packs: [o.entry(o.z, 'akilleez_hd_test_z.tre', 72), o.entry(o.w, 'akilleez_hd_test_w.tre', 71)] };
  const packs = createHdPacks({ catalog, workDir: o.work, packDir: o.packs, fetcher: o.fetcher, freeBytes: () => 2 ** 40 });
  const s = await serve(t, { app: o.app, game: o.game }, packs);
  await s.post('/native/hd-packs/start');
  assert.equal((await settle(packs, o.game)).state, 'ready');
  const win = await winner(s, o, o.name);
  assert.equal(win.archive, 'akilleez_hd_test_z.tre', 'the higher release priority wins, whatever order they were built in');
  assert.ok(win.bytes.equals(Buffer.concat([o.stock.subarray(0, 3000), Buffer.from('second pack, wins')])));
  assert.throws(() => registerPin(o.packs, 'akilleez_hd_test_w.tre', 72), e => e.plain === 'mount priority 72 is already used by akilleez_hd_test_z.tre');
  assert.throws(() => registerPin(o.packs, 'akilleez_hd_test_w.tre', 1, [{ name: 'made_up_stock.tre', priority: 1 }]), e => e.plain === 'mount priority 1 is already used by made_up_stock.tre');
});

test('hd packs: a build that breaks off lists nothing; a pack deleted or changed by hand is left out with a message', async t => {
  const o = overrideWorld(t);
  await pinApp(o);
  const catalog = { published: true, tag: 'made-up-tag.1', packs: [o.entry(o.w, 'akilleez_hd_test_w.tre', 61), o.entry(o.z, 'akilleez_hd_test_z.tre', 62)] };
  const { buildFromRecipe } = await import('../lib/hd-recipe.js');
  let calls = 0;
  const breaking = async args => { if (++calls === 2) throw Object.assign(Error('cut'), { plain: 'The build stopped.' }); return buildFromRecipe(args); };
  const packs = createHdPacks({ catalog, workDir: o.work, packDir: o.packs, fetcher: o.fetcher, freeBytes: () => 2 ** 40, build: breaking });
  const s = await serve(t, { app: o.app, game: o.game }, packs);
  await s.post('/native/hd-packs/start');
  assert.equal((await settle(packs, o.game)).message, 'The build stopped.');
  assert.deepEqual(JSON.parse(readFileSync(join(o.packs, 'registered.json'), 'utf8')).map(r => r.name), ['akilleez_hd_test_w.tre'], 'only the pack that passed');
  assert.equal((await winner(s, o, o.name)).archive, 'akilleez_hd_test_w.tre');
  // changed by hand: left out, the stock file is used, and the page names it
  const size = readFileSync(join(o.packs, 'akilleez_hd_test_w.tre')).length;
  rmSync(join(o.packs, 'akilleez_hd_test_w.tre'));
  writeFileSync(join(o.packs, 'akilleez_hd_test_w.tre'), Buffer.alloc(size));
  let r = await winner(s, o, o.name);
  assert.equal(r.archive, 'made_up_stock.tre');
  assert.equal(r.header, 'missing=;changed=akilleez_hd_test_w.tre');
  assert.equal(r.manifest.mount, undefined);
  // deleted by hand
  rmSync(join(o.packs, 'akilleez_hd_test_w.tre'));
  r = await winner(s, o, o.name);
  assert.equal(r.archive, 'made_up_stock.tre');
  assert.equal(r.header, 'missing=akilleez_hd_test_w.tre;changed=');
  const { artworkNotice } = await import('../public/native/boot.mjs');
  assert.equal(artworkNotice({ edition: 'hd' }, new Headers({ 'X-SWG-HD-Built': r.header })),
    ' Built HD pack not found: akilleez_hd_test_w.tre. The game starts without it; open the HD packs page (/native/?hd=packs) to build it again.');
  // and the page offers to build it again
  assert.equal(packs.needed(o.game), true);
});

test('hd packs: our folders inside the game installation are refused', async t => {
  const o = overrideWorld(t);
  await pinApp(o);
  const before = await snapshot(o.game);
  const catalog = { published: true, tag: 'made-up-tag.1', packs: [o.entry(o.w, 'akilleez_hd_test_w.tre', 61)] };
  for (const [workDir, packDir] of [[o.work, o.game], [o.work, join(o.game, 'hd')], [join(o.game, 'r'), o.packs]]) {
    const packs = createHdPacks({ catalog, workDir, packDir, fetcher: o.fetcher, freeBytes: () => 2 ** 40 });
    const st = packs.start(o.game);
    assert.match(st.message, /^The HD pack folder is inside your game installation\. Your game installation is never changed/);
    await packs.idle();
  }
  assert.deepEqual(await snapshot(o.game), before);
});

// A made-up settings file standing in for the release's new-player graphics settings.
const madeUpGfx = Buffer.from('[ClientGraphics]\n\tmadeUpSetting=1\n[NextGen/Renderer]\n\tmadeUpOther=2\n');
function withSettings(w) {
  w.files.set('remaster_gfx.cfg', madeUpGfx);
  return { ...w.catalog, settings: { name: 'remaster_gfx.cfg', bytes: madeUpGfx.length, sha256: sha(madeUpGfx) } };
}

test('hd packs: a new player gets our graphics settings from our own folder; the installation is not changed', async t => {
  const w = world(t), catalog = withSettings(w);
  const before = await snapshot(w.game);
  const packs = createHdPacks({ catalog, workDir: w.work, packDir: w.packs, fetcher: w.fetcher, freeBytes: () => 2 ** 40 });
  const s = await serve(t, w, packs);
  const st = await (await s.get('/native/hd-packs.json')).json();
  assert.deepEqual([st.settings, st.missing], ['missing', 2]);
  assert.match(summary(st), /The graphics settings for new players are downloaded too \(a few KB\)\.$/);
  assert.equal(rows(st).at(-1).state, 'Not downloaded');
  assert.equal((await s.get('/native/cfg/remaster_gfx.cfg')).status, 404);
  await s.post('/native/hd-packs/start');
  const end = await settle(packs, w.game);
  assert.equal(end.state, 'ready', end.message);
  assert.equal(end.settings, 'ready');
  assert.ok(readFileSync(join(w.packs, 'remaster_gfx.cfg')).equals(madeUpGfx));
  // the game is given it as remaster_gfx.cfg, which its start line already names
  const served = await s.get('/native/cfg/remaster_gfx.cfg');
  assert.equal(served.status, 200);
  assert.ok(Buffer.from(await served.arrayBuffer()).equals(madeUpGfx));
  const config = await (await s.get('/native/config.json')).json();
  assert.ok(config.cfgs.includes('remaster_gfx.cfg'));
  assert.deepEqual(await snapshot(w.game), before);
  // a copy changed by hand is not given to the game and is fetched again
  writeFileSync(join(w.packs, 'remaster_gfx.cfg'), 'changed by hand\n');
  assert.equal(packs.status(w.game).settings, 'missing');
  assert.equal(packs.settingsFor(w.game), null);
  assert.equal((await s.get('/native/cfg/remaster_gfx.cfg')).status, 404);
});

test('hd packs: a player who has a remaster_gfx.cfg keeps theirs, unchanged; ours is not fetched', async t => {
  const w = world(t), catalog = withSettings(w);
  const theirs = Buffer.from('[ClientGraphics]\n\tscreenWidth=2560\n\tscreenHeight=1440\n');
  writeFileSync(join(w.game, 'remaster_gfx.cfg'), theirs);
  const before = await snapshot(w.game);
  const packs = createHdPacks({ catalog, workDir: w.work, packDir: w.packs, fetcher: w.fetcher, freeBytes: () => 2 ** 40 });
  const s = await serve(t, w, packs);
  const st = await (await s.get('/native/hd-packs.json')).json();
  assert.deepEqual([st.settings, st.missing], ['yours', 2]);
  assert.match(rows(st).at(-1).state, /^Your own file is used/);
  await s.post('/native/hd-packs/start');
  const end = await settle(packs, w.game);
  assert.equal(end.state, 'ready', end.message);
  assert.ok(!w.calls.some(c => c.url.endsWith('/remaster_gfx.cfg')));
  assert.ok(!existsSync(join(w.packs, 'remaster_gfx.cfg')));
  assert.ok(Buffer.from(await (await s.get('/native/cfg/remaster_gfx.cfg')).arrayBuffer()).equals(theirs));
  assert.deepEqual(await snapshot(w.game), before);
});

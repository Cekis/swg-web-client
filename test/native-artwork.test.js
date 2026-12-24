import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { release } from '../lib/hd-release.js';
import { createNativeApp } from '../lib/native-app.js';
import { checkArtwork, parseArtwork } from '../lib/native-artwork.js';
import { bindArchives } from '../public/native/boot.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const image = 'texture/panel.dds', mesh = 'appearance/parts/panel.msh';
function texture(tint) {
  const data = Buffer.alloc(132);
  data.write('DDS ');
  for (const [offset, n] of [[4, 124], [12, 1], [16, 1], [76, 32], [128, tint]])
    data.writeUInt32LE(n, offset);
  return data;
}
function model() {
  const data = Buffer.alloc(64);
  data.write('FORM');
  data.writeUInt32BE(data.length - 8, 4);
  data.write('MESH', 8);
  return data;
}
function index(files) { return JSON.stringify({ version: 1, files }); }
function fixture(t, flags = 7, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'artwork-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const appDir = join(root, 'app'), folder = join(root, 'game');
  const store = join(appDir, '.swg-artwork'), blobs = join(store, 'blobs');
  mkdirSync(blobs, { recursive: true });
  mkdirSync(join(folder, 'texture'), { recursive: true });
  const file = Buffer.alloc(64);
  writeFileSync(join(folder, 'stock.tre'), file);
  writeFileSync(join(folder, 'client.cfg'), '[SharedFile]\nsearchTree_00_0=stock.tre\n');
  const normal = texture(1);
  writeFileSync(join(folder, image), normal);
  writeFileSync(join(appDir, 'loose.json'), JSON.stringify([
    { name: image, bytes: normal.length, sha256: digest(normal) },
  ]));
  writeFileSync(join(appDir, 'SwgClient.mjs'), '');
  const memory = [3, ...Buffer.from('env'), 6, ...Buffer.from('memory'), 2, flags, 1, 8];
  writeFileSync(join(appDir, 'SwgClient.wasm'), Buffer.from([
    0, 97, 115, 109, 1, 0, 0, 0, 2, memory.length + 1, 1, ...memory,
  ]));
  const state = { edition: 'hd', ready: true, folder };
  const pins = JSON.stringify([{ name: 'stock.tre', role: 'stock', priority: 0, bytes: file.length,
    head: file.length, sha256: digest(file) }]);
  const route = createNativeApp({ ...options, appDir, pins, game: { status: async () => state } });
  t.after(() => route.close());   // it keeps archives open for the next read
  async function get(path, boot, range) {
    const headers = { host: '127.0.0.1:41121', 'x-swg-archive': 'range-v1', 'x-swg-boot': boot, range };
    const req = { method: 'GET', url: '/native/' + path, headers,
      socket: { localPort: 41121, remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' } };
    const response = {};
    await route(req, { writeHead(status, headers) {
      response.status = status;
      if (headers['X-SWG-Artwork']) response.artwork = [headers['X-SWG-Artwork'], headers['X-SWG-Artwork-Count']];
    }, end(data) { response.data = data; } });
    return response;
  }
  const launch = async () => {
    const config = JSON.parse((await get('config.json')).data);
    assert.ok(config.bootId);
    return get('archive/manifest', config.bootId);
  };
  function row(name, data) {
    const sha256 = digest(data);
    writeFileSync(join(blobs, sha256), data, { flag: 'wx' });
    return { name, bytes: data.length, sha256 };
  }
  function publish(files) {
    writeFileSync(join(store, 'pending'), index(files));
    renameSync(join(store, 'pending'), join(store, 'active.json'));
  }
  const read = item => get('archive/' + item.id, undefined, 'bytes=0-' + (item.bytes - 1));
  return { launch, get, row, read, publish, state, blobs, appDir };
}

test('a browser refresh changes the model and texture without disturbing running tabs', async t => {
  const { launch, get, row, read, publish, state } = fixture(t);
  const original = JSON.parse((await launch()).data);
  const first = row(image, texture(2));
  publish([row(mesh, model()), first]);
  const [a, b] = await Promise.all([launch(), launch()]);
  assert.equal(a.status, 200);
  assert.deepEqual(a.data, b.data);
  const updated = JSON.parse(a.data);
  assert.deepEqual(updated.files, original.files);
  assert.deepEqual(updated.loose.map(o => o.name), [mesh, image]);
  for (const item of updated.loose) assert.deepEqual(Object.keys(item).sort(), ['bytes', 'id', 'name']);
  assert.deepEqual((await read(updated.loose[0])).data, model());
  assert.deepEqual((await read(updated.loose[1])).data, texture(2));
  assert.deepEqual((await read(original.loose[0])).data, texture(1));
  const bound = [];
  const heap = new Uint8Array(512);
  bindArchives({ HEAPU8: heap, _malloc: () => 64n, _free() {},
    _swg_archive_count: () => 0,
    _swg_archive_add(offset) {
      const p = Number(offset);
      bound.push(new TextDecoder().decode(heap.subarray(p, heap.indexOf(0, p))));
      return 1;
    }, _swg_archive_seal: () => bound.length }, updated);
  assert.deepEqual(bound, ['stock.tre', mesh, image]);
  publish([row(image, texture(3))]);
  const next = JSON.parse((await launch()).data);
  assert.equal(next.loose.length, 1);
  assert.deepEqual((await read(next.loose[0])).data, texture(3));
  publish([]);
  assert.deepEqual(JSON.parse((await launch()).data), original);
  assert.deepEqual((await read(updated.loose[1])).data, texture(2));
  for (const path of ['.swg-artwork/active.json', '.swg-artwork/blobs/' + first.sha256])
    assert.equal((await get(path)).status, 404);
  publish([first]);
  state.edition = 'historical';
  assert.equal(JSON.parse((await launch()).data).loose, undefined);
  // R2-FILES-08 (5407e0bc): a running HD tab keeps reading its own unchanged files after another tab
  // switches edition (retired catalogs). Only the identical bytes are ever served under that id.
  const kept = await read(updated.loose[1]);
  assert.equal(kept.status, 206);
  assert.deepEqual(kept.data, texture(2));
});

test('a corrupt candidate fails as a unit while the previous IDs still work', async t => {
  const { launch, row, read, publish, blobs } = fixture(t);
  const good = row(image, texture(20)), bad = row(image, texture(21));
  publish([good]);
  const old = JSON.parse((await launch()).data).loose[0];
  writeFileSync(join(blobs, bad.sha256), texture(22));
  publish([row(mesh, model()), bad]);
  assert.equal((await launch()).status, 409);
  assert.deepEqual((await read(old)).data, texture(20));
  publish([good]);
  assert.equal(JSON.parse((await launch()).data).loose[0].id, old.id);
  writeFileSync(join(blobs, good.sha256), texture(0));
  assert.equal((await read(old)).status, 409);
  assert.equal((await launch()).status, 409);
});

test('unapproved file types, dimensions, names and ordering are rejected', () => {
  const item = { name: image, sha256: '0'.repeat(64), bytes: 256 };
  for (const name of ['texture/.dds', 'texture/../asset.dds', 'Texture/a.dds', 'texture/a.dds\n',
    'shader/a.sht', 'ui/c.ui', 'a.msh', 'appearance/part.iff', 'appearance/a/../b.msh'])
    assert.throws(() => parseArtwork(index([{ ...item, name }])));
  for (const rows of [[item, item], [item, { ...item, name: mesh }], [{ ...item, bytes: -1 }],
    [{ ...item, url: 'unused' }], [{ ...item, sha256: 'abc' }], [{ ...item, bytes: 4194305 }]])
    assert.throws(() => parseArtwork(index(rows)));
  for (const offset of [0, 4, 12, 16, 76]) {
    const data = texture(12);
    data.writeUInt32LE(0, offset);
    assert.throws(() => checkArtwork(image, data));
  }
  assert.throws(() => checkArtwork(mesh, model().subarray(0, 60)));
  assert.throws(() => checkArtwork(mesh, texture(12)));
});

test('a launch without a shared Memory64 build ignores the artwork channel', async t => {
  const { launch, row, publish } = fixture(t, 3);
  const original = await launch();
  publish([row(image, texture(55))]);
  assert.deepEqual(await launch(), original);
});

test('a configured feed downloads the delta once on refresh and retains the last verified selection', async t => {
  const artworkUrl = 'https://art.example.test/path';
  const requests = [], bodies = new Map();
  const set = (...files) => bodies.set('active.json', Buffer.from(index(files)));
  function add(name, bytes) {
    const sha256 = digest(bytes);
    bodies.set('blobs/' + sha256, bytes);
    return { name, bytes: bytes.length, sha256 };
  }
  const artworkFetch = async (url, options) => {
    requests.push(url.href);
    assert.equal(url.origin, 'https://art.example.test');
    assert.ok(url.pathname.startsWith('/path/'));
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.deepEqual(options.headers, { 'Accept-Encoding': 'identity' });
    const body = bodies.get(url.pathname.slice(6));
    return body ? new Response(body) : new Response(null, { status: 404 });
  };
  const { launch, get, read, state } = fixture(t, 7, { artworkUrl, artworkFetch });
  await get('status.json');
  await get('config.json');
  await get('archive/manifest');
  assert.equal(requests.length, 0);
  const one = add(image, texture(71)), modelRow = add(mesh, model());
  set(modelRow, one);
  const first = await launch();
  assert.deepEqual(first.artwork, ['current', '2']);
  const entries = JSON.parse(first.data).loose;
  assert.deepEqual((await read(entries[1])).data, texture(71));
  assert.equal(requests.length, 3);
  assert.deepEqual(await launch(), first);
  assert.equal(requests.length, 4);
  const two = add(image, texture(72));
  set(modelRow, two);
  const second = await launch();
  assert.equal(requests.length, 6);
  const next = JSON.parse(second.data).loose;
  assert.deepEqual(next[0], entries[0]);
  assert.deepEqual((await read(next[1])).data, texture(72));
  assert.deepEqual((await read(entries[1])).data, texture(71));
  const bad = add(image, texture(73));
  set(modelRow, bad);
  bodies.set('blobs/' + bad.sha256, texture(70));
  for (const failure of [
    () => {}, () => bodies.delete('blobs/' + bad.sha256),
    () => set({ ...bad, name: 'texture/../other.dds' }),
    () => bodies.delete('active.json'),
  ]) {
    failure();
    const cached = await launch();
    assert.deepEqual(cached.artwork, ['offline', '2']);
    assert.deepEqual(cached.data, second.data);
  }
  const before = requests.length;
  set(modelRow, one);
  assert.deepEqual(await launch(), first);
  assert.equal(requests.length, before + 1, 'rollback reused immutable cache');
  set();
  const cleared = await launch();
  assert.deepEqual(cleared.artwork, ['current', '0']);
  assert.deepEqual((await read(JSON.parse(cleared.data).loose[0])).data, texture(1));
  state.edition = 'historical';
  const count = requests.length;
  const historical = await launch();
  assert.equal(historical.artwork, undefined);
  assert.equal(JSON.parse(historical.data).loose, undefined);
  assert.equal(requests.length, count);
  assert.equal(requests.some(url => !url.startsWith(artworkUrl + '/')), false);
});

test('feed URLs come from local configuration, and a short, large or redirected index is discarded', async t => {
  for (const artworkUrl of ['file:///wrong', 'http://art.example.test', 'https://a:b@art.example.test',
    'https://art.example.test?x', 'https://art.example.test#x', '/relative']) {
    assert.throws(() => fixture(t, 7, { artworkUrl }), /HTTPS artwork/);
  }
  const artworkUrl = 'https://art.example.test/';
  const asset = texture(13);
  const entry = { name: image, bytes: asset.length, sha256: digest(asset) };
  const user = index([entry]);
  const negative = [
    () => new Response(user, { headers: { 'Content-Length': String(user.length + 1) } }),
    () => new Response(user, { headers: { 'Content-Length': '1048576' } }),
    () => new Response(user + ' '.repeat(524288)),
    () => Response.redirect('https://elsewhere.example.test'),
    () => new Response(user, { status: 206 }),
    () => new Response(index([{ ...entry, url: 'https://elsewhere.example.test' }])),
  ];
  for (const reply of negative) {
    const calls = [];
    const { launch, read } = fixture(t, 7, { artworkUrl, artworkFetch(url) {
      calls.push(url.href);
      return reply();
    } });
    const response = await launch();
    assert.deepEqual(response.artwork, ['offline', '0']);
    assert.deepEqual(calls, [artworkUrl + 'active.json']);
    assert.deepEqual((await read(JSON.parse(response.data).loose[0])).data, texture(1));
  }
});

test('a late update from a previous HD launch cannot roll back the next launch', async t => {
  const artworkUrl = 'https://art.example.test/';
  let revision = 5, signal, unblock;
  const busy = new Promise(resolve => { signal = resolve; });
  const paused = new Promise(resolve => { unblock = resolve; });
  const content = new Map();
  const { launch, state, read } = fixture(t, 7, { artworkUrl, async artworkFetch(url) {
    if (!revision) throw Error('offline');
    if (url.pathname !== '/active.json') return new Response(content.get(url.pathname));
    const data = texture(revision);
    const entry = { name: image, bytes: data.length, sha256: digest(data) };
    content.set('/blobs/' + entry.sha256, data);
    if (revision === 6) { signal(); await paused; }
    return new Response(index([entry]));
  } });
  assert.deepEqual((await launch()).artwork, ['current', '1']);
  revision = 6;
  const old = launch();
  await busy;
  state.edition = 'historical';
  assert.equal((await launch()).artwork, undefined);
  state.edition = 'hd';
  revision = 7;
  const latest = await launch();
  assert.deepEqual(latest.artwork, ['current', '1']);
  unblock();
  assert.equal((await old).status, 409);
  revision = 0;
  const offline = await launch();
  assert.deepEqual(offline.artwork, ['offline', '1']);
  assert.deepEqual((await read(JSON.parse(offline.data).loose[0])).data, texture(7));
});

for (const count of [0, 1]) {
  test('reconfirming ' + count + ' files supersedes a delayed release download', async t => {
    const artworkUrl = 'https://art.example.test/';
    const started = Promise.withResolvers(), resume = Promise.withResolvers();
    t.after(() => resume.resolve());
    const archive = release.core[0];
    const old = texture(6), chosen = texture(5);
    const recipe = data => ({ version: 2, tag: release.tag, files: data ? [{
      name: image, bytes: data.length, sha256: digest(data), archive: archive.name,
      offset: 46, packed: data.length, method: 0,
    }] : [] });
    const stable = recipe(count ? chosen : null);
    let next = stable;
    const { launch, state, read } = fixture(t, 7, { artworkUrl, async artworkFetch(url) {
      if (!next) throw Error('offline');
      if (url.pathname === '/active.json') return Response.json(next);
      const data = next === stable ? chosen : old;
      if (data === old) { started.resolve(); await resume.promise; }
      return new Response(data, { status: 206, headers: {
        'Content-Range': 'bytes 46-' + (45 + data.length) + '/' + archive.bytes,
      } });
    } });
    assert.deepEqual((await launch()).artwork, ['current', String(count)]);
    next = recipe(old);
    const pending = launch();
    await started.promise;
    state.edition = 'historical';
    assert.equal((await launch()).artwork, undefined);
    state.edition = 'hd';
    next = stable;
    const latest = await launch();
    assert.deepEqual(latest.artwork, ['current', String(count)]);
    resume.resolve();
    assert.equal((await pending).status, 409);
    next = null;
    const offline = await launch();
    assert.deepEqual(offline.artwork, ['offline', String(count)]);
    assert.deepEqual(offline.data, latest.data);
    assert.deepEqual((await read(JSON.parse(offline.data).loose[0])).data, count ? chosen : texture(1));
  });
}

test('an unavailable or corrupt feed cache leaves installed files playable', async t => {
  const artworkUrl = 'https://art.example.test/';
  const data = texture(9);
  const entry = { name: image, bytes: data.length, sha256: digest(data) };
  let requests = 0;
  const { launch, read, appDir, publish, row } = fixture(t, 7, { artworkUrl, async artworkFetch(url) {
    requests++;
    return new Response(url.pathname === '/active.json' ? index([entry]) : data);
  } });
  publish([row(image, texture(4))]);
  const parent = join(appDir, '.swg-feeds');
  writeFileSync(parent, 'no cache directory here');
  const initial = await launch();
  assert.deepEqual(initial.artwork, ['offline', '0']);
  assert.deepEqual((await read(JSON.parse(initial.data).loose[0])).data, texture(1));
  assert.equal(requests, 0);
  rmSync(parent);
  const current = await launch();
  assert.deepEqual(current.artwork, ['current', '1']);
  const active = JSON.parse(current.data).loose[0];
  assert.deepEqual((await read(active)).data, data);
  writeFileSync(join(parent, digest(artworkUrl), '.swg-artwork', 'blobs', entry.sha256), texture(11));
  assert.equal((await read(active)).status, 409);
  const damaged = await launch();
  assert.deepEqual(damaged.artwork, ['offline', '0']);
  assert.deepEqual((await read(JSON.parse(damaged.data).loose[0])).data, texture(1));
});

// Lets file and stream work proceed while setTimeout is mocked.
async function settles(promise, ms = 3000) {
  let done = false;
  const mark = () => { done = true; };
  promise.then(mark, mark);
  for (const end = performance.now() + ms; !done && performance.now() < end;)
    await new Promise(resolve => setImmediate(resolve));
  return done;
}

// A page waits 15 s for the manifest. 10 s leaves the gateway time for its own work.
const LAUNCH_BUDGET_MS = 10000;

function slowFeed(t) {
  const files = new Map(), requests = [];
  const feed = { rows: [], stalled: new Set(), requests, waiting: Promise.withResolvers() };
  feed.add = (name, data) => {
    const sha256 = digest(data);
    files.set('/blobs/' + sha256, data);
    return { name, bytes: data.length, sha256 };
  };
  feed.fetch = async (url, { signal }) => {
    requests.push(url.pathname);
    const gate = feed.gate;
    if (feed.stalled.has(url.pathname)) {
      feed.waiting.resolve();
      await new Promise((resolve, reject) => {
        gate.promise.then(resolve);
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    }
    return new Response(url.pathname === '/active.json' ? index(feed.rows) : files.get(url.pathname));
  };
  feed.stall = path => {
    feed.stalled.add(path);
    feed.gate = Promise.withResolvers();
    feed.waiting = Promise.withResolvers();
  };
  feed.resume = () => { feed.stalled.clear(); feed.gate?.resolve(); };
  t.after(feed.resume);
  t.mock.method(console, 'warn', () => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return feed;
}

for (const part of ['index', 'file']) {
  test('a stalled feed ' + part + ' does not hold up a launch or its retries', async t => {
    const feed = slowFeed(t);
    const { launch, read } = fixture(t, 7, { artworkUrl: 'https://art.example.test/', artworkFetch: feed.fetch });
    const row = feed.add(image, texture(31));
    feed.rows = [row];
    feed.stall(part === 'index' ? '/active.json' : '/blobs/' + row.sha256);
    for (let attempt = 0; attempt < 2; attempt++) {
      const pending = launch();
      await feed.waiting.promise;
      // A retry reaches its wait without another request.
      await settles(new Promise(() => {}), 100);
      t.mock.timers.tick(LAUNCH_BUDGET_MS);
      assert.equal(await settles(pending), true, 'launch ' + attempt + ' answered within its budget');
      const response = await pending;
      assert.equal(response.status, 200);
      assert.deepEqual(response.artwork, ['offline', '0']);
      assert.deepEqual((await read(JSON.parse(response.data).loose[0])).data, texture(1));
    }
  });
}

test('an update slower than a launch finishes in the background for a later launch', async t => {
  const feed = slowFeed(t);
  const { launch, read } = fixture(t, 7, { artworkUrl: 'https://art.example.test/', artworkFetch: feed.fetch });
  feed.rows = [feed.add(image, texture(41))];
  assert.deepEqual((await launch()).artwork, ['current', '1']);
  const next = feed.add(image, texture(42)), part = feed.add(mesh, model());
  feed.rows = [part, next];
  feed.stall('/blobs/' + next.sha256);
  const before = feed.requests.length;
  const first = launch();
  await feed.waiting.promise;
  await settles(new Promise(() => {}), 100);
  t.mock.timers.tick(LAUNCH_BUDGET_MS);
  assert.equal(await settles(first), true, 'the launch does not wait for the whole update');
  const running = await first;
  assert.deepEqual(running.artwork, ['offline', '1'], 'the last verified selection is used');
  const item = JSON.parse(running.data).loose[0];
  assert.deepEqual((await read(item)).data, texture(41));

  // The next launch joins the same update. Nothing is downloaded twice.
  const second = launch();
  await settles(new Promise(() => {}), 100);
  feed.resume();
  assert.equal(await settles(second), true);
  const updated = await second;
  assert.deepEqual(updated.artwork, ['current', '2']);
  assert.deepEqual(feed.requests.slice(before).sort(),
    ['/active.json', '/blobs/' + next.sha256, '/blobs/' + part.sha256].sort());
  assert.deepEqual((await read(JSON.parse(updated.data).loose[1])).data, texture(42));
  assert.deepEqual((await read(item)).data, texture(41), 'the running client keeps its files');

  // Once it has finished, a launch asks the feed again.
  const count = feed.requests.length;
  assert.deepEqual((await launch()).artwork, ['current', '2']);
  assert.deepEqual(feed.requests.slice(count), ['/active.json']);
});

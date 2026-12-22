// A new player: HD packs downloaded into the HD library folder (npm run hd -- <tier> --use), not the game
// folder, and no custom.cfg in the game folder. Before this the gateway looked for HD packs only in the game
// folder and no settings file named them, so the client read none. Now each pinned HD pack is admitted from
// the library by its own pins, and every HD pack is listed in hd_packs.cfg with maxSearchPriority=99.
// With the player's own custom.cfg nothing is added to hd_packs.cfg: their settings name the packs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gateway } from '../server.js';
import { buildCatalog } from '../lib/native-app.js';
import { libraryRoot } from '../lib/hd-library.js';

const sha = b => createHash('sha256').update(b).digest('hex');
const tre = (fill, size = 4096) => {
  const b = Buffer.alloc(size, fill);
  b.write('EERT5000', 0, 'latin1');
  [1, 100, 0, 20, 0, 20, 40].forEach((v, i) => b.writeUInt32LE(v, 8 + 4 * i));
  return b;
};
const CORE = 'akilleez_hd_core_tex_01.tre', COMPAT = 'akilleez_hd_compat_source.tre';
const row = (name, role, priority, b, head = 36) => ({ name, role, priority, bytes: b.length, head, sha256: sha(b.subarray(0, head)) });
const toc = Buffer.alloc(64, 'TOC '), core = tre(2), compat = tre(3);
const rows = [row('sku0_client.toc', 'stock', 0, toc, toc.length), row(CORE, 'hd', 61, core), row(COMPAT, 'hd', 70, compat)];
let n = 0;
const mint = () => (++n).toString(16).padStart(32, '0');

function dirs(t, { custom = false, inGame = [], inLibrary = [CORE, COMPAT], changed = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'swg-hd-new-player-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const game = join(root, 'game'), library = join(root, 'library'), app = join(root, 'app');
  for (const d of [game, library, app]) mkdirSync(d);
  writeFileSync(join(game, 'sku0_client.toc'), toc);
  writeFileSync(join(game, 'client.cfg'), '[SharedFile]\nsearchTOC_00_0=sku0_client.toc\n');
  if (custom) writeFileSync(join(game, 'custom.cfg'), '[SharedFile]\nmaxSearchPriority=99\nsearchTree_00_61=' + CORE + '\n');
  const bytes = { [CORE]: core, [COMPAT]: compat };
  for (const name of inGame) writeFileSync(join(game, name), bytes[name]);
  for (const name of inLibrary) writeFileSync(join(library, name), changed.includes(name) ? Buffer.concat([bytes[name].subarray(0, 35), Buffer.of(bytes[name][35] ^ 1), bytes[name].subarray(36)]) : bytes[name]);
  return { root, game, library, app };
}

// boot.mjs keeps its export list fixed, so its internal hd_packs.cfg writer is taken from the source.
function packsCfg(mount, max) {
  const src = readFileSync(new URL('../public/native/boot.mjs', import.meta.url), 'utf8');
  const re = /^const BUILT_NAME_RE = .*$/m.exec(src)[0], fn = /^function packsCfg\(mount, maxSearchPriority\) \{[\s\S]*?^\}$/m.exec(src)[0];
  const out = new Function('mount', 'max', re + '\n' + fn + '\nreturn packsCfg(mount, max);')(mount, max);
  return out && new TextDecoder().decode(out);
}

test('new player: packs from the HD library folder, all listed in hd_packs.cfg with maxSearchPriority 99', t => {
  const { game, library } = dirs(t);
  const catalog = buildCatalog(game, 'hd', rows, undefined, mint, null, null, { library, mountAll: true });
  assert.deepEqual(catalog.files.map(f => f.name), ['sku0_client.toc', CORE, COMPAT]);
  const paths = catalog.files.map(f => catalog.lookup.get(f.id).path);
  assert.ok(paths[1].startsWith(library) && paths[2].startsWith(library), 'read from the library, nothing copied');
  const manifest = JSON.parse(catalog.manifest);
  assert.deepEqual(manifest.mount, [{ name: CORE, priority: 61 }, { name: COMPAT, priority: 70 }]);
  assert.equal(manifest.maxSearchPriority, 99);
  assert.equal(packsCfg(manifest.mount, manifest.maxSearchPriority),
    '[SharedFile]\n\tmaxSearchPriority=99\n\tsearchTree_00_61=' + CORE + '\n\tsearchTree_00_70=' + COMPAT + '\n');
});

test('the player has a custom.cfg: packs still found in the library, but nothing is added to hd_packs.cfg', t => {
  const { game, library } = dirs(t, { custom: true });
  const catalog = buildCatalog(game, 'hd', rows, undefined, mint, null, null, { library, mountAll: false });
  assert.deepEqual(catalog.files.map(f => f.name), ['sku0_client.toc', CORE, COMPAT]);
  const manifest = JSON.parse(catalog.manifest);
  assert.equal(manifest.mount, undefined);
  assert.equal(manifest.maxSearchPriority, undefined);
});

test('a copy in the game folder wins; a library copy that differs from its pin is refused as before', t => {
  const a = dirs(t, { inGame: [CORE] });
  const catalog = buildCatalog(a.game, 'hd', rows, undefined, mint, null, null, { library: a.library, mountAll: true });
  assert.ok(catalog.lookup.get(catalog.files[1].id).path.startsWith(a.game));
  const b = dirs(t, { changed: [COMPAT] });
  assert.throws(() => buildCatalog(b.game, 'hd', rows, undefined, mint, null, null, { library: b.library, mountAll: true }));
  const c = dirs(t);
  assert.throws(() => buildCatalog(c.game, 'hd', rows, undefined, mint), 'no library: the packs are missing, as before');
});

test('hd_packs.cfg accepts only maxSearchPriority 99', () => {
  assert.equal(packsCfg([{ name: CORE, priority: 61 }], 98), null);
  assert.equal(packsCfg([{ name: CORE, priority: 61 }], undefined), '[SharedFile]\n\tsearchTree_00_61=' + CORE + '\n');
});

test('libraryRoot reads only the receipt: its folder, or null', t => {
  const { root, library } = dirs(t);
  const receipt = join(root, 'hd-library.json');
  writeFileSync(receipt, JSON.stringify({ version: 1, root: library, tier: 'core', id: 'x', stamps: [] }));
  assert.equal(libraryRoot(receipt), library);
  assert.equal(libraryRoot(join(root, 'none.json')), null);
  writeFileSync(receipt, '{"version":1,"root":"relative","tier":"core","id":"x","stamps":[]}');
  assert.equal(libraryRoot(receipt), null);
  writeFileSync(receipt, 'not json');
  assert.equal(libraryRoot(receipt), null);
  assert.equal(libraryRoot(''), null);
});

async function start(t, opts) {
  const d = dirs(t, opts);
  writeFileSync(join(d.app, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  writeFileSync(join(d.app, 'indices.json'), JSON.stringify(rows));
  const state = { ready: true, folder: d.game, edition: 'hd' };
  const srv = gateway({ host: '127.0.0.1', port: 41002 }, { status: async () => state, requireAssets: async () => ({ edition: 'hd' }) },
    { native: { appDir: d.app, present: 'canvas', hdLibrary: () => d.library } });
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const origin = 'http://127.0.0.1:' + srv.address().port;
  const get = async path => {
    const r = await fetch(origin + path, { headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin', 'X-SWG-Archive': 'range-v1' } });
    return { status: r.status, body: await r.json() };
  };
  return { get, ...d };
}

test('through the gateway: no custom.cfg in the game folder lists every pack; adding one stops it', async t => {
  const { get, game } = await start(t);
  await get('/native/config.json');
  let res = await get('/native/archive/manifest');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.files.map(f => f.name), ['sku0_client.toc', CORE, COMPAT]);
  assert.equal(res.body.maxSearchPriority, 99);
  assert.deepEqual(res.body.mount.map(m => m.name), [CORE, COMPAT]);
  writeFileSync(join(game, 'custom.cfg'), '[SharedFile]\nmaxSearchPriority=99\n');
  await get('/native/config.json');
  res = await get('/native/archive/manifest');
  assert.equal(res.status, 200);
  assert.equal(res.body.maxSearchPriority, undefined);
  assert.equal(res.body.mount, undefined);
});

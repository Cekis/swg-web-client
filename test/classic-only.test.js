// This repository offers one version of the game: Classic. An earlier version of the client could also save the choice of
// another one, download files for it and use them. Whatever is left of that on a player's computer changes nothing, is
// never written or removed, and no page, route or guide offers it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { smallGame } from './fixtures/small-game.mjs';

const ROOT = process.env.CLASSIC_ROOT ? process.env.CLASSIC_ROOT + '/' : fileURLToPath(new URL('../', import.meta.url));
const { gateway } = await import(join(ROOT, 'server.js'));
const { GameFiles } = await import(join(ROOT, 'lib/game-files.js'));

const files = dir => readdirSync(dir, { recursive: true }).filter(f => statSync(join(dir, f)).isFile()).sort();
const picture = dir => Object.fromEntries(files(dir).map(f => {
  const st = statSync(join(dir, f), { bigint: true });
  return [f, [createHash('sha256').update(readFileSync(join(dir, f))).digest('hex'), String(st.mtimeNs), String(st.ino)]];
}));
const put = (dir, all) => { for (const [f, data] of Object.entries(all)) { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), data); } };

function player(t) {
  const root = mkdtempSync(join(tmpdir(), 'classic-only-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app'), game = smallGame(join(root, 'game'));
  // The player's own settings may still name a pack, as they may name any other archive.
  const cfg = join(game, 'client.cfg');
  writeFileSync(cfg, readFileSync(cfg, 'latin1') + '\n[SharedFile]\nsearchTree_00_19=akilleez_hd_core_tex_01.tre\n');
  put(app, { 'SwgClient.mjs': 'export default async function SwgClient(){}\n', 'SwgClient.wasm': Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]) });
  put(root, { 'game-folders.json': JSON.stringify({ client: game }) });
  return { root, app, game, settings: join(root, 'game-folders.json') };
}
// What an earlier version, its installer or its list of archives can have left behind.
function leaveOldFiles(p) {
  const pack = Buffer.alloc(64); pack.write('EERT5000', 0, 'latin1');
  put(p.game, { 'akilleez_hd_web_starter.tre': pack, 'akilleez_hd_core_tex_01.tre': pack, 'nextgen.cfg': '[NextGen/PostProcessing]\nsceneGrade=1\n',
    'remaster_gfx.cfg': '[NextGen/Materials]\nremasterBump=1\n', 'custom.cfg': '[SharedFile]\nsearchTree_00_61=akilleez_hd_core_tex_01.tre\n' });
  put(p.app, { 'loose.json': JSON.stringify([{ name: 'ui/a.ui', bytes: 64, sha256: 'a'.repeat(64) }]), 'indices.json': JSON.stringify([
    { name: 'akilleez_hd_core_tex_01.tre', role: 'hd', priority: 61, bytes: 64, head: 36, sha256: createHash('sha256').update(pack.subarray(0, 36)).digest('hex') }]),
    'hd/list.bin': 'x', 'hd/remaster_gfx.cfg': '[NextGen]\n' });
  put(p.root, { 'runtime/hd-files/chosen': 'on', 'runtime/hd-files/part-1': 'half', 'hd-library.json': JSON.stringify({ version: 1, root: p.game, tier: 'full' }),
    'game-folders.json': JSON.stringify({ client: p.game, edition: 'hd' }) });
}

async function gatewayFor(t, p) {
  const game = new GameFiles({ file: p.settings, client: '', native: true });
  const server = gateway({ host: '127.0.0.1', port: 41002 }, game,
    { native: { followGame: true, appDir: p.app, present: 'draw', archiveIdSecret: Buffer.alloc(32, 7) } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const port = server.address().port, origin = 'http://127.0.0.1:' + port;
  const ask = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, bad) => {
    const r = request({ host: '127.0.0.1', port, path, method, agent: false, headers: { Host: '127.0.0.1:' + port, Origin: origin, 'Sec-Fetch-Site': 'same-origin',
      'X-SWG-Archive': 'range-v1', ...(body && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }), ...headers } }, res => {
      const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => ok({ status: res.statusCode, text: Buffer.concat(parts).toString('latin1') }));
    });
    r.on('error', bad); r.end(body);
  });
  const start = async () => {
    const config = JSON.parse((await ask('/native/config.json')).text), boot = { 'X-SWG-Boot': config.bootId };
    const manifest = JSON.parse((await ask('/native/archive/manifest', { headers: boot })).text);
    const cfg = {};
    for (const name of config.cfgs) cfg[name] = (await ask('/native/cfg/' + name, { headers: boot })).text;
    delete config.bootId; delete config.udp;
    return { config, cfg, archives: manifest.files.map(f => [f.name, f.priority, f.bytes]), separate: (manifest.playerFiles ?? []).map(f => [f.name, f.bytes]) };
  };
  return { ask, start };
}
// Nothing here may reach out to another computer.
function noOutside(t) {
  const calls = [], real = globalThis.fetch;
  globalThis.fetch = (...a) => { calls.push(String(a[0]?.url ?? a[0])); return Promise.reject(Error('no network in this test')); };
  t.after(() => { globalThis.fetch = real; });
  return calls;
}

test('a saved choice, packs, lists and settings of another version change nothing and stay as they are', async t => {
  const p = player(t), calls = noOutside(t);
  const before = await (await gatewayFor(t, p)).start();
  assert.equal(before.config.edition, 'source');
  assert.deepEqual(before.config.args, ['--']);
  assert.ok(before.archives.length > 0);
  leaveOldFiles(p);
  const seen = picture(p.root), after = await (await gatewayFor(t, p)).start();
  assert.deepEqual(after, before);
  await new Promise(ok => setTimeout(ok, 100));   // a download would begin after the start
  assert.deepEqual(picture(p.root), seen);
  assert.deepEqual(calls, []);
});

const OLD_ROUTES = ['hd-choice.json', 'hd/list', 'hd/' + 'a'.repeat(32), 'hd-packs/', 'hd-packs/index.html', 'hd-packs/start', 'hd-packs/pause', 'hd-packs/status.json',
  'terrain.cfg', 'materials.cfg', 'hd_environment.cfg', 'loose.json', 'indices.json', 'native-pbr-profile.mjs', 'native-hd-files.mjs', 'native-hd-packs.mjs',
  'cfg/nextgen.cfg', 'cfg/remaster_gfx.cfg', 'cfg/custom.cfg', 'cfg/terrain.cfg', 'cfg/materials.cfg', 'archive/akilleez_hd_core_tex_01.tre'];

test('requests to the old routes, made by hand, fetch, write and remove nothing', async t => {
  const p = player(t), calls = noOutside(t);
  leaveOldFiles(p);
  const { ask, start } = await gatewayFor(t, p), before = await start(), seen = picture(p.root);
  const boot = JSON.parse((await ask('/native/config.json')).text).bootId;
  for (const route of OLD_ROUTES) for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'DELETE']) for (const headers of [{}, { 'X-SWG-Boot': boot }]) {
    const r = await ask('/native/' + route, { method, headers, ...(!['GET', 'HEAD'].includes(method) && { body: '{"hd":true,"paused":false}' }) });
    assert.ok(r.status >= 400 && r.status < 500, `${method} ${route}: ${r.status}`);
  }
  for (const page of ['/hd-packs/', '/hd-packs/index.html', '/hd-actor.js', '/hd/options.inc', '/hd/remaster_gfx.cfg', '/hd/list.bin'])
    assert.equal((await ask(page)).status, 404, page);
  for (const edition of ['hd', 'historical'])
    assert.equal((await ask('/api/game-files', { method: 'POST', body: JSON.stringify({ action: 'edition', edition }) })).status, 400);
  for (const query of ['?edition=hd', '?hd=1', '?render=hd', '#graphics']) assert.equal((await ask('/native/config.json' + query.replace('#', '%23'))).text.includes('"edition":"hd"'), false);
  await new Promise(ok => setTimeout(ok, 100));
  assert.deepEqual(await start(), before);
  assert.deepEqual(picture(p.root), seen);
  assert.deepEqual(calls, []);
});

// Every word of the other version that may still stand somewhere, and why. A new one turns this test red.
const WORDS = /\bHD\b|remaster|akilleez[_-]hd|full_hd|\bhd-(?:actor|build|choice|files|index|library|packs|recipe|release|setup|stream)|hdChoice|hdStream|next-?gen|releases\/(?:download|tag)|SWG_HD|EDITION_BUTTON|SWG_NATIVE_ARTWORK/i;
const SHADERS = /shaders_nextgen\/gl07_parity\//, PLAYER = /'(?:remaster_gfx|nextgen)\.cfg'/;   // file names in a player's folder
const OLD_NAME = /swg-v1-/, OLD_ROW = /\bhd\b.*rows? of|role [!=]== 'hd'|\['stock', 'source', 'hd'\]|`hd` rows/;   // the settings folder keeps its earlier name; rows of an old list are read and not used
const ALLOWED = {
  '.gitignore': [/^hd-library\.json/, /^\.swg-hd-/],               // files an earlier version left are never committed
  'THIRD-PARTY-NOTICES.txt': [/VideoNextGen/],                      // names of engine folders and classes
  'docs/ARCHITECTURE-64BIT.md': [/`nextgen\/` \(/, /AudioNextGenFallback/],
  'docs/NATIVE-HTTP-API.md': [OLD_NAME, /\["stock","source","hd"\]/, /`remaster_gfx\.cfg` \(/],
  'docs/SECURITY-ISOLATION.md': [/^\| `role` \| Strictly one of/],
  'lib/assets.js': [/^const replacementArchive = /],                 // such archives are not the original artwork
  'lib/game-files.js': [/\['historical','hd'\]\.includes\(data\.edition\)/],   // a saved choice does not make the settings file invalid
  'lib/native-app.js': [SHADERS, PLAYER, OLD_NAME, OLD_ROW, /startsWith\('akilleez_hd_'\)/],
  'lib/native-cfg-includes.js': [PLAYER],
  'lib/native-coverage.js': [OLD_ROW, /^const OVERLAY_ROLES = /],
  'lib/native-historical.js': [PLAYER, /never serves the install's custom or remaster files/],
  'lib/native-loose.js': [SHADERS],
  'lib/parity/terrain-flora-water.js': [/HD|'hd'/], 'lib/parity/terrain-math.js': [/HD|'hd'/], 'lib/parity/world-tier0.js': [/HD|'hd'/],   // ratios the measurements compare with; nothing calls them
  'lib/terrain/generator.js': [/\bhd\b.*(?:HDTA|kids)|if\(hd\)/], 'lib/terrain/lod.js': [/nextgen/],
  'public/native/boot.mjs': [SHADERS, PLAYER, OLD_NAME, /nextgen\.cfg holds the player's graphics options/, /'RemasterFlora/],
  'public/native/profile-import.mjs': [PLAYER],
  'public/native/render-graph-v3.mjs': [/optional_?V2_?NextGen/i], 'public/native/render-graph-v4.mjs': [/optional_?V2_?NextGen/i],
  'public/native/stock.mjs': [/^const blockedSection = /],           // these sections never reach the engine
  'tools/flywheel-doctor.mjs': [/hd-library\\\.json/], 'tools/flywheel-eval.mjs': [/'nextgen\.cfg'\)\)\.status === 404/, OLD_NAME],
  'tools/generate-native-pins.mjs': [/^const EXTRA_ARCHIVE = /, OLD_ROW],     // such archives are left out of the list
  'tools/native-render-graph-summary.mjs': [/optional_?V2_?NextGen/i], 'tools/native-repo-summary.mjs': [/nextgen_?fallback/i],
};
// native/ holds the engine's source, which is shared; its own guides and scripts are read below. Tests name what they refuse.
const LEFT_OUT = new Set(['.git', 'node_modules', 'native', 'native-app', 'runtime', 'test', '.local', 'game-folders.json']);
function published(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => LEFT_OUT.has(prefix + e.name) ? [] : e.isDirectory() ? published(join(dir, e.name), prefix + e.name + '/')
    : e.isFile() ? [prefix + e.name] : []);
}

test('no page, route, tool or guide offers another version, its files or its addresses', () => {
  const list = published(ROOT), found = [];
  assert.ok(list.length > 150 && list.includes('README.md') && list.includes('public/native/boot.mjs'));
  for (const file of list) {
    if (WORDS.test(file)) found.push(file);
    if (/\.(?:png|jpg|ico|bin|recipe|wasm)$/.test(file)) continue;
    readFileSync(join(ROOT, file), 'utf8').split('\n').forEach((line, i) => {
      if (WORDS.test(line) && !ALLOWED[file]?.some(re => re.test(line))) found.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  // The engine's guides, scripts and tools: its folder named nextgen stays, and one sentence says what the engine is shared with.
  for (const f of ['README.md', 'HELD.md', ...readdirSync(join(ROOT, 'native')).filter(f => f.endsWith('.sh')), ...published(join(ROOT, 'native/tools'), 'tools/')]) {
    if (/hd-parity/.test(f)) found.push('native/' + f);
    readFileSync(join(ROOT, 'native', f), 'utf8').split('\n').forEach((line, i) => {
      if (/\bHD\b|remaster|hd-parity|akilleez[_-]hd/i.test(line) && !/The engine source is shared with an HD version of the game/.test(line) && !(f === 'HELD.md' && line.startsWith('| `source/')))
        found.push(`native/${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(found, []);
  for (const file of Object.keys(ALLOWED)) assert.ok(WORDS.test(readFileSync(join(ROOT, file), 'utf8')), file + ' needs no exception any more');
  assert.equal(existsSync(join(ROOT, 'hd')), false);
});

test('the native page has no switch, no notice and no address of another version', () => {
  const html = readFileSync(join(ROOT, 'public/native/index.html'), 'utf8') + readFileSync(join(ROOT, 'public/index.html'), 'utf8');
  assert.doesNotMatch(html, /\bHD\b|visual-edition|remaster|terrain-|materials-|id="graphics"|github\.com/i);
  const scripts = ['public/client.js', ...readdirSync(join(ROOT, 'public/native')).filter(f => /\.mjs$/.test(f)).map(f => 'public/native/' + f)];
  for (const f of scripts) assert.doesNotMatch(readFileSync(join(ROOT, f), 'utf8'), /https?:\/\/(?!127\.0\.0\.1|localhost)[a-z0-9.-]*(?:github|githubusercontent)/i, f);
});

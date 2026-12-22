import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { historicalFiles } from '../lib/native-historical.js';
import { filterStockConfig, mapStockRestore, stockLines } from '../public/native/stock.mjs';
import { attachUserProfile, boot, checkLaunch, sameLaunch } from '../public/native/boot.mjs';
import { CFG_NAMES, HD_CFG_NAMES, STOCK_CFG_NAMES, createNativeApp } from '../lib/native-app.js';

const USERFS_PATH = fileURLToPath(new URL('../native/platform/wasm/userfs/library_swg_userfs.js', import.meta.url));
const BOOT_PATH = fileURLToPath(new URL('../public/native/boot.mjs', import.meta.url));

function loadSwgUserFsClean() {
  const src = readFileSync(USERFS_PATH, 'utf8')
    .replaceAll('{{{ cDefs.ENOTEMPTY }}}', '39')
    .replaceAll('{{{ cDefs.EPERM }}}', '1');
  let captured = null;
  vm.runInNewContext(src, {
    addToLibrary(lib) {
      captured = lib.$SWGUSERFS;
    },
  });
  assert.equal(typeof captured?.clean, 'function', 'SWGUSERFS.clean must be defined');
  return captured.clean;
}

function makeFakeUserFsAttach(clean, initialRows) {
  return async function attach({ inputs = {}, ignoredRootNames = [], mapRestoredFile } = {}) {
    if (mapRestoredFile !== undefined && typeof mapRestoredFile !== 'function') {
      throw Error('invalid restore mapper');
    }
    if (!Array.isArray(ignoredRootNames) || !ignoredRootNames.every(n => typeof n === 'string' && /^[a-z0-9_-]+\.cfg$/i.test(n))) {
      throw Error('invalid reserved config name');
    }
    const ignored = new Set(ignoredRootNames.map(n => n.toLowerCase()));
    const files = new Map(Object.entries(inputs));
    const skipped = [];
    const stale = [];
    for (const row of initialRows) {
      const rel = clean(row?.path);
      if (!rel || rel !== row.path || (row.kind !== 'dir' && !(row.contents instanceof Uint8Array))) {
        stale.push(row?.path);
        continue;
      }
      if (ignored.size && ignored.has(rel.split('/', 1)[0].toLowerCase())) {
        skipped.push(row.path);
        continue;
      }
      const contents = mapRestoredFile ? mapRestoredFile(rel, new Uint8Array(row.contents)) : row.contents;
      files.set(rel, contents);
    }
    return { files, skipped, stale };
  };
}

test('hd_environment.cfg is absent from gateway CFG allowlists and rejected by checkLaunch/sameLaunch', () => {
  assert.equal(STOCK_CFG_NAMES.includes('hd_environment.cfg'), false);
  assert.equal(HD_CFG_NAMES.includes('hd_environment.cfg'), false);
  assert.equal(CFG_NAMES.includes('hd_environment.cfg'), false);
  assert.equal(CFG_NAMES.includes('terrain.cfg'), false);

  const bootId = 'a'.repeat(32);
  const badConfigs = [
    { ready: true, bootId, edition: 'historical', profileNamespace: 'swg-v1-historical-0123456789ab', cfgs: ['hd_environment.cfg'], args: ['--'] },
    { ready: true, bootId, edition: 'historical', profileNamespace: 'swg-v1-historical-0123456789ab', cfgs: ['HD_ENVIRONMENT.CFG'], args: ['--'] },
    { ready: true, bootId, edition: 'historical', profileNamespace: 'swg-v1-historical-0123456789ab', cfgs: [], args: ['--', '@hd_environment.cfg'] },
    { ready: true, bootId, edition: 'historical', profileNamespace: 'swg-v1-historical-0123456789ab', cfgs: ['historical.cfg'], args: ['--', '@historical.cfg', '@hd_environment.cfg'] },
    { ready: true, bootId, edition: 'hd', profileNamespace: 'swg-v1-hd-0123456789ab', cfgs: ['hd_environment.cfg'], args: ['--', '@custom.cfg', '@remaster_gfx.cfg'] },
    { ready: true, bootId, edition: 'hd', profileNamespace: 'swg-v1-hd-0123456789ab', cfgs: [], args: ['--', '@custom.cfg', '@remaster_gfx.cfg', '@hd_environment.cfg'] },
  ];
  for (const cfg of badConfigs) {
    assert.throws(() => checkLaunch(cfg), /Invalid native selection/);
  }
  const base = { ready: true, bootId, edition: 'historical', profileNamespace: 'swg-v1-historical-0123456789ab', entry: 'SwgClient.mjs', present: 'canvas', udp: 'ws://127.0.0.1:41121/udp', archives: true, cfgs: [], args: ['--'] };
  const tampered = { ...base, args: ['--', '@hd_environment.cfg'] };
  assert.equal(sameLaunch(base, tampered), false);
});

test('SWGUSERFS drops stored rows whose path would alias a root config under another spelling', () => {
  const clean = loadSwgUserFsClean();
  const blocked = [
    '.\\hd_environment.cfg',
    '.\\HD_ENVIRONMENT.CFG',
    '\\hd_environment.cfg',
    'a\\..\\hd_environment.cfg',
    '.\\custom.cfg',
    '.\\remaster_gfx.cfg',
    '.\\nextgen.cfg',
    '.\\historical.cfg',
    '.\\user.cfg',
    '.\\client.cfg',
    'sub\\hd_environment.cfg',
    '/hd_environment.cfg',
    'hd_environment.cfg\0.txt',
    '../hd_environment.cfg',
  ];
  // clean() turns a path into its one canonical spelling, or '' when it leaves the folder. The restore
  // keeps a row only when its path is already that spelling, so an alias must never equal its own result.
  for (const path of blocked) {
    assert.notEqual(clean(path), path, `expected ${JSON.stringify(path)} not to count as canonical`);
  }
  assert.match(readFileSync(USERFS_PATH, 'utf8'), /if \(!rel \|\| rel !== row\.path \|\|/);
  for (const path of ['\\hd_environment.cfg', 'a\\..\\hd_environment.cfg', '/hd_environment.cfg',
    'hd_environment.cfg\0.txt', '../hd_environment.cfg']) {
    assert.equal(clean(path), '', `expected clean(${JSON.stringify(path)}) to return empty string`);
  }
  assert.equal(clean('hd_environment.cfg'), 'hd_environment.cfg');
  assert.equal(clean('HD_ENVIRONMENT.CFG'), 'HD_ENVIRONMENT.CFG');
  assert.equal(clean('profiles/acct/options.cfg'), 'profiles/acct/options.cfg');
  assert.equal(clean('./hd_environment.cfg'), 'hd_environment.cfg');
});

test('Historical attachUserProfile blocks hd_environment.cfg case variants, ./, and .\\ rows in userfs restore', async () => {
  const clean = loadSwgUserFsClean();
  const hdBytes = Buffer.from('[ClientTerrain]\nterrainHexBlend=1\n[NextGen/Renderer]\nanisotropyLevel=16\n', 'latin1');
  const rows = [
    { path: 'hd_environment.cfg', kind: 'file', contents: hdBytes },
    { path: 'HD_ENVIRONMENT.CFG', kind: 'file', contents: hdBytes },
    { path: 'Hd_Environment.Cfg', kind: 'file', contents: hdBytes },
    { path: 'hd_environment.cfg/child', kind: 'file', contents: hdBytes },
    { path: './hd_environment.cfg', kind: 'file', contents: hdBytes },
    { path: '.\\hd_environment.cfg', kind: 'file', contents: hdBytes },
    { path: '\\hd_environment.cfg', kind: 'file', contents: hdBytes },
    { path: '.\\user.cfg', kind: 'file', contents: hdBytes },
    { path: 'a\\..\\hd_environment.cfg', kind: 'file', contents: hdBytes },
    { path: 'user.cfg', kind: 'file', contents: Buffer.from('[ClientGame]\nlabel=ok\n[ClientTerrain]\nterrainHexBlend=1\n', 'latin1') },
  ];
  let result;
  const SWGUSERFS = {
    async attach(opts) {
      result = await makeFakeUserFsAttach(clean, rows)(opts);
    },
  };
  await attachUserProfile({ SWGUSERFS }, { edition: 'historical', profileNamespace: 'swg-v1-historical-0123456789ab' }, {});
  for (const blocked of [
    'hd_environment.cfg', 'HD_ENVIRONMENT.CFG', 'Hd_Environment.Cfg',
    'hd_environment.cfg/child', './hd_environment.cfg', '.\\hd_environment.cfg',
    '\\hd_environment.cfg', '.\\user.cfg', 'a\\..\\hd_environment.cfg',
  ]) {
    assert.equal(result.files.has(blocked), false, `expected ${blocked} to be blocked`);
  }
  assert.equal(Buffer.from(result.files.get('user.cfg')).toString('latin1'), '[ClientGame]\nlabel=ok\n[ClientTerrain]\n');
  assert.match(readFileSync(USERFS_PATH, 'utf8'), /dirOps\.symlink\s*=\s*\(\)\s*=>\s*\{\s*throw new FS\.ErrnoError/);
});

test('stock.mjs blocks multi-value paths, double-quote adjacency, traversal segments, and repeated/slash BOMs', () => {
  const pathBypasses = [
    '[ClientGame]\npath=safe /abs/path\n',
    '[ClientGame]\npath=safe "C:\\win\\secret"\n',
    '[ClientGame]\npath=safe ../escape\n',
    '[ClientGame]\npath=""/abs/path\n',
    '[ClientGame]\npath=sub/../hd_environment.cfg\n',
    '[ClientGame]\npath=sub\\..\\hd_environment.cfg\n',
    '[ClientGame]\npath=safe \\\\server\\share\n',
    '[ClientGame]\npath=safe " /abs/path"\n',
    '[ClientGame]\npath=safe // /abs/path\n',
    '[ClientGame]\npath=safe //server/share\n',
    '[ClientGame]\npath="a # b" /abs/path\n',
    '[ClientGame]\npath=a "b" /abs/path\n',
  ];
  for (const input of pathBypasses) {
    assert.equal(filterStockConfig('user.cfg', input), '[ClientGame]\n', `expected unsafe path line to be stripped: ${JSON.stringify(input)}`);
  }

  const benign = [
    '[ClientGame]\nlabel="a&b" // note\n',
    '[ClientGame]\nlabel="saved&#;value"\n',
    '[ClientGame]\nurl="http://example.com"\n',
    '[ClientGame]\nlabel="hello...world"\n',
    '[ClientGame]\npath="a" # /abs/path\n',
  ];
  for (const input of benign) {
    assert.equal(filterStockConfig('user.cfg', input), input, `benign line must survive: ${JSON.stringify(input)}`);
  }

  assert.equal(filterStockConfig('user.cfg', '\xef\xbb\xbf\xef\xbb\xbf[NextGen]\nwaterMirror=1\n'), '');
  assert.equal(filterStockConfig('client.cfg', '\xef\xbb\xbf\xef\xbb\xbf.include "hd_environment.cfg"\n'), '');
  assert.equal(filterStockConfig('client.cfg', '\ufeff\xef\xbb\xbf.include "hd_environment.cfg"\n'), '');
  assert.equal(filterStockConfig('client.cfg', '//\xef\xbb\xbf.include "hd_environment.cfg"\n'), '');
  assert.deepEqual(stockLines('\xef\xbb\xbf\xef\xbb\xbf[ClientGame]\nlabel=ok\n'), ['[ClientGame]', 'label=ok']);

  assert.equal(filterStockConfig('client.cfg', '.include "hd_environment.cfg"\n'), '');
  assert.equal(filterStockConfig('client.cfg', '.include "HD_ENVIRONMENT.CFG"\n'), '');
  assert.equal(filterStockConfig('client.cfg', '.include "./hd_environment.cfg"\n'), '');
});

test('mapStockRestore normalizes root backslash and leading ./ prefixes without touching subdirectories', () => {
  const dirty = new Uint8Array(Buffer.from('[NextGen]\nwaterMirror=1\n[ClientTerrain]\nterrainHexBlend=1\n', 'latin1'));
  for (const name of ['user.cfg', 'USER.CFG', './user.cfg', '.\\user.cfg', '\\user.cfg', '.\\USER.CFG', '/client.cfg']) {
    const out = Buffer.from(mapStockRestore(name, dirty)).toString('latin1');
    assert.equal(out, '[ClientTerrain]\n', `expected mapStockRestore(${JSON.stringify(name)}) to filter HD content`);
  }
  assert.equal(mapStockRestore('profiles/user.cfg', dirty), dirty);
  assert.equal(mapStockRestore('characters\\user.cfg', dirty), dirty);
});

test('historicalFiles filters plain Uint8Array inputs as Latin-1 and excludes hd_environment.cfg', () => {
  const dirtyBytes = new Uint8Array(Buffer.from('[ClientGame]\nlabel=ok\n[NextGen]\nwaterMirror=1\n[ClientTerrain]\nterrainHexBlend=1\n', 'latin1'));
  const cleanBuf = Buffer.from('[ClientGame]\nlabel=ok\n', 'latin1');
  const inputs = new Map([
    ['user.cfg', dirtyBytes],
    ['options.cfg', cleanBuf],
    ['hd_environment.cfg', dirtyBytes],
    ['HD_ENVIRONMENT.CFG', dirtyBytes],
    ['custom.cfg', new Uint8Array(Buffer.from('[ClientGraphics]\nscreenWidth=1920\n', 'latin1'))],
    ['remaster_gfx.cfg', new Uint8Array(Buffer.from('[ClientGraphics]\nscreenHeight=1080\n', 'latin1'))],
  ]);
  const out = historicalFiles(inputs, []);
  assert.equal(out.has('hd_environment.cfg'), false);
  assert.equal(out.has('HD_ENVIRONMENT.CFG'), false);
  assert.equal(out.has('custom.cfg'), false);
  assert.equal(out.has('remaster_gfx.cfg'), false);
  assert.equal(out.get('options.cfg'), cleanBuf);
  assert.equal(out.get('user.cfg').toString('latin1'), '[ClientGame]\nlabel=ok\n[ClientTerrain]\n');
  assert.equal(out.get('historical.cfg').toString('latin1'), '[ClientGraphics]\nscreenWidth=1920\nscreenHeight=1080\n');
});

test('every key in hd_environment.cfg is stripped by filterStockConfig in Historical mode', () => {
  const envCfg = [
    '[ClientTerrain]',
    'distanceFogPercent=85',
    'outdoorSkyFillPercent=1',
    'outdoorKeySeparationPercent=90',
    'materialRepeat=1',
    'keepMaterialVariants=1',
    'terrainFanNormals=1',
    'cloudHorizon=1',
    'terrainHexBlend=1',
    'terrainLandscape=1',
    'terrainFlightResponse=1',
    'terrainReliefFilter=1',
    'terrainDetailContinuity=1',
    'terrainPreserveVariance=1',
    '[NextGen/Renderer]',
    'anisotropyLevel=16',
    '[NextGen/Materials]',
    'groundIrradiance=1',
    'groundFilter=1',
    'groundFilterMode=4',
    '',
  ].join('\n');
  assert.equal(filterStockConfig('user.cfg', envCfg), '[ClientTerrain]\n');
});

test('gateway rejects /native/terrain.cfg and /native/cfg/hd_environment.cfg in Historical mode', async t => {
  const appDir = mkdtempSync(join(tmpdir(), 'swg-f5-444-app-'));
  const gameDir = mkdtempSync(join(tmpdir(), 'swg-f5-444-game-'));
  t.after(() => {
    rmSync(appDir, { recursive: true, force: true });
    rmSync(gameDir, { recursive: true, force: true });
  });
  writeFileSync(join(appDir, 'SwgClient.mjs'), 'export default () => ({});');
  const toc = Buffer.alloc(48, 1);
  writeFileSync(join(gameDir, 'sku0_client.toc'), toc);
  writeFileSync(join(gameDir, 'hd_environment.cfg'), '[NextGen/Renderer]\nanisotropyLevel=16\n');
  const pins = JSON.stringify([{
    name: 'sku0_client.toc',
    role: 'stock',
    priority: 0,
    bytes: toc.length,
    head: toc.length,
    sha256: createHash('sha256').update(toc).digest('hex'),
  }]);
  const route = createNativeApp({
    appDir,
    pins,
    game: { async status() { return { ready: true, folder: gameDir, edition: 'historical' }; } },
  });
  const server = http.createServer((req, res) => { route(req, res); });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const cfgRes = await fetch(base + '/native/config.json');
  assert.equal(cfgRes.status, 200);
  const cfg = await cfgRes.json();
  assert.equal(cfg.edition, 'historical');
  assert.equal(cfg.cfgs.includes('hd_environment.cfg'), false);
  assert.equal(cfg.args.includes('@hd_environment.cfg'), false);

  for (const path of ['/native/terrain.cfg', '/native/cfg/hd_environment.cfg', '/native/cfg/HD_ENVIRONMENT.CFG', '/native/cfg/terrain.cfg']) {
    const r = await fetch(base + path, { headers: { 'X-SWG-Boot': cfg.bootId } });
    assert.equal(r.status, 404, `expected 404 for ${path}`);
  }
});

test('boot.mjs never fetches terrain.cfg or stages hd_environment.cfg in Historical mode even on #graphics', async t => {
  const saved = ['crossOriginIsolated', '__swgBootTelemetry', '__swgScreenSnapshot', '__f5444Module']
    .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => {
    for (const [key, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  });
  globalThis.crossOriginIsolated = true;
  const hook = registerHooks({
    resolve(specifier, ctx, next) {
      if (specifier !== '/native/f5444-test.mjs') return next(specifier, ctx);
      return { shortCircuit: true, url: 'data:text/javascript,export default () => globalThis.__f5444Module' };
    },
  });
  t.after(() => hook.deregister());
  const config = {
    ready: true,
    edition: 'historical',
    memory64: true,
    bootId: 'c'.repeat(32),
    entry: 'f5444-test.mjs',
    profileNamespace: 'swg-v1-historical-abcdef012345',
    cfgs: [],
    args: ['--'],
    archives: true,
    present: 'canvas',
    udp: 'ws://127.0.0.1:41121/udp',
  };
  const fetched = [];
  t.mock.method(globalThis, 'fetch', async url => {
    fetched.push(url);
    if (url.endsWith('/config.json')) return Response.json(config);
    if (url.endsWith('/archive/manifest')) return Response.json({ version: 1, edition: 'historical', files: [{ name: 'sku0_client.toc', id: 'd'.repeat(32), bytes: 48, priority: 0 }] });
    throw Error('unexpected fetch: ' + url);
  });
  const staged = new Map();
  let invoked = null;
  globalThis.__f5444Module = {
    FS: { mkdir() {}, chdir() {}, writeFile(k, v) { staged.set(k, v); }, readFile(k) { return staged.get(k); } },
    callMain(args) { invoked = args; },
    HEAPU8: new Uint8Array(512),
    _malloc: () => 64,
    _free() {},
    _swg_archive_count: () => 0,
    _swg_archive_seal: () => 1,
    _swg_archive_add: () => 1,
  };
  const controls = {
    status: { classList: { toggle() {} } },
    'graphics-note': {},
    'terrain-current': {},
    'terrain-hd': {},
    graphics: {
      addEventListener(ev, fn) { if (ev === 'close') this.finish = fn; },
      showModal() {
        assert.equal(controls['terrain-hd'].disabled, true);
        controls['terrain-hd'].onclick();
      },
      close(v) { this.returnValue = v; this.finish(); },
    },
  };
  assert.ok(BOOT_PATH.endsWith('boot.mjs'));
  await boot({ location: { hash: '#graphics' }, getElementById: id => controls[id] ?? { focus() {} } });
  assert.equal(fetched.some(u => u.includes('terrain.cfg')), false);
  assert.equal(staged.has('/swg/hd_environment.cfg'), false);
  assert.deepEqual(invoked, ['--']);
});

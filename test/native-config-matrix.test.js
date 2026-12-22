import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CFG_NAMES,
  HD_CFG_NAMES,
  NATIVE_ARGS,
  NATIVE_ARGS_HISTORICAL,
  STOCK_CFG_NAMES,
  createNativeApp,
} from '../lib/native-app.js';

const MAX_CFG_BYTES = 1024 * 1024;
const PORT = 41002;
const LOCAL = `127.0.0.1:${PORT}`;
const UDP_URL = `ws://${LOCAL}/udp`;

const CONFIG_READY_KEYS = [
  'archives',
  'args',
  'bootId',
  'cfgs',
  'edition',
  'entry',
  'present',
  'profileNamespace',
  'ready',
  'udp',
];
const CONFIG_UNREADY_KEYS = ['edition', 'profileNamespace', 'ready'];
const STATUS_KEYS = [
  'archivesConfigured',
  'args',
  'cfgs',
  'edition',
  'entry',
  'present',
  'profileNamespace',
  'ready',
  'udp',
];

const sha256 = value => createHash('sha256').update(value).digest('hex');

function expectedNamespace(folder, edition) {
  const canonical = realpathSync.native(folder);
  const normalizedEdition = edition === 'hd' ? 'hd' : 'historical';
  return `swg-v1-${normalizedEdition}-${sha256(Buffer.from(canonical)).slice(0, 12)}`;
}

function makeWorkspace(t, { withPins = true, entry = 'SwgClient.mjs' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'swg-cfg-matrix-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const appDir = join(root, 'app');
  const gameDir = join(root, 'game');
  mkdirSync(appDir);
  mkdirSync(gameDir);
  writeFileSync(join(appDir, entry), 'export default async function Client(){}\n');
  const toc = Buffer.alloc(64, 0x42);
  writeFileSync(join(gameDir, 'sku0_client.toc'), toc);
  const pins = JSON.stringify([
    {
      name: 'sku0_client.toc',
      role: 'stock',
      priority: 0,
      bytes: toc.length,
      head: toc.length,
      sha256: sha256(toc),
    },
  ]);
  if (withPins) writeFileSync(join(appDir, 'indices.json'), pins);
  return { root, appDir, gameDir, pins };
}

function makeHarness({ appDir, folder, edition = 'historical', ready = true, present, entry, pins }) {
  const state = { ready, folder, edition };
  const opts = { appDir, game: { status: async () => state } };
  if (present !== undefined) opts.present = present;
  if (entry !== undefined) opts.entry = entry;
  if (pins !== undefined) opts.pins = pins;
  const route = createNativeApp(opts);

  async function request(name, headers = {}) {
    const lowerHeaders = { host: LOCAL };
    for (const [k, v] of Object.entries(headers)) lowerHeaders[k.toLowerCase()] = v;
    const result = { status: 0, headers: {}, body: '' };
    const req = {
      url: `/native/${name}`,
      method: 'GET',
      headers: lowerHeaders,
      socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1', localPort: PORT },
    };
    const res = {
      writeHead(status, hdrs) {
        result.status = status;
        result.headers = hdrs;
      },
      end(chunk = '') {
        result.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      },
    };
    const handled = await route(req, res);
    assert.equal(handled, true, `expected route to handle /native/${name}`);
    return result;
  }

  async function getJson(name, headers = {}) {
    const res = await request(name, headers);
    return { status: res.status, headers: res.headers, raw: res.body, json: JSON.parse(res.body) };
  }

  return { state, route, request, getJson };
}

function resetCfgs(dir, presentNames = []) {
  for (const name of [...CFG_NAMES, 'other.cfg']) {
    rmSync(join(dir, name), { recursive: true, force: true });
  }
  for (const name of presentNames) {
    writeFileSync(join(dir, name), `; ${name}\n`);
  }
}

function assertNoPathLeaks(rawBody, paths) {
  for (const needle of [...paths, '/tmp', '/home', '/mnt', '\\']) {
    assert.equal(rawBody.includes(needle), false, `leaked path fragment ${JSON.stringify(needle)} in ${rawBody}`);
  }
}

function assertReadyParity(config, status, expected) {
  assert.deepEqual(Object.keys(config).sort(), CONFIG_READY_KEYS);
  assert.deepEqual(Object.keys(status).sort(), STATUS_KEYS);
  assert.equal('bootId' in status, false);
  assert.equal('archives' in status, false);
  assert.equal('archivesConfigured' in config, false);
  assert.match(config.bootId, /^[0-9a-f]{32}$/);

  assert.equal(status.ready, config.ready);
  assert.equal(status.edition, config.edition);
  assert.equal(status.entry, config.entry);
  assert.equal(status.present, config.present);
  assert.deepEqual(status.cfgs, config.cfgs);
  assert.deepEqual(status.args, config.args);
  assert.equal(status.profileNamespace, config.profileNamespace);
  assert.equal(status.archivesConfigured, config.archives);
  assert.equal(status.udp, config.udp);

  assert.equal(config.ready, true);
  assert.equal(config.edition, expected.edition);
  assert.equal(config.entry, expected.entry);
  assert.equal(config.present, expected.present);
  assert.deepEqual(config.cfgs, expected.cfgs);
  assert.deepEqual(config.args, expected.args);
  assert.equal(config.profileNamespace, expected.profileNamespace);
  assert.equal(config.archives, expected.archives);
  assert.equal(config.udp, UDP_URL);
}

test('createNativeApp validates present option and defaults to draw (BH-01)', t => {
  const ws = makeWorkspace(t);
  assert.equal(createNativeApp({}), null);
  assert.equal(createNativeApp(), null);
  assert.throws(
    () => createNativeApp({ appDir: ws.appDir, game: { status: async () => ({}) }, present: 'webgl' }),
    /Invalid SWG_NATIVE_PRESENT \(canvas or draw\)\./,
  );
  assert.throws(
    () => createNativeApp({ appDir: ws.appDir, game: { status: async () => ({}) }, present: '' }),
    /Invalid SWG_NATIVE_PRESENT \(canvas or draw\)\./,
  );
  assert.doesNotThrow(() => createNativeApp({ appDir: ws.appDir, game: { status: async () => ({}) } }));
  assert.doesNotThrow(() => createNativeApp({ appDir: ws.appDir, game: { status: async () => ({}) }, present: 'canvas' }));
  assert.doesNotThrow(() => createNativeApp({ appDir: ws.appDir, game: { status: async () => ({}) }, present: 'draw' }));
});

test('constant cfg lists and default args have expected order and disjointness', () => {
  assert.deepEqual(STOCK_CFG_NAMES, ['client.cfg', 'login.cfg', 'live.cfg', 'preload.cfg', 'options.cfg', 'user.cfg']);
  assert.deepEqual(HD_CFG_NAMES, ['custom.cfg', 'remaster_gfx.cfg', 'nextgen.cfg']);
  assert.deepEqual(CFG_NAMES, [...STOCK_CFG_NAMES, ...HD_CFG_NAMES]);
  assert.equal(new Set(CFG_NAMES).size, CFG_NAMES.length);
  assert.deepEqual(NATIVE_ARGS_HISTORICAL, ['--']);
  assert.deepEqual(NATIVE_ARGS, ['--', '@custom.cfg', '@remaster_gfx.cfg']);
});

test('full edition x present x archives matrix maintains config.json and status.json parity', async t => {
  const editions = ['historical', 'hd'];
  const presents = [undefined, 'canvas', 'draw'];
  const archiveModes = [true, false];

  for (const withPins of archiveModes) {
    const ws = makeWorkspace(t, { withPins, entry: 'CustomEntry.mjs' });
    resetCfgs(ws.gameDir, CFG_NAMES);

    for (const edition of editions) {
      for (const present of presents) {
        const expectedPresent = present ?? 'draw'; // BH-01 default
        const h = makeHarness({
          appDir: ws.appDir,
          folder: ws.gameDir,
          edition,
          present,
          entry: 'CustomEntry.mjs',
        });

        const cfgRes = await h.getJson('config.json');
        const statusRes = await h.getJson('status.json');
        assert.equal(cfgRes.status, 200);
        assert.equal(statusRes.status, 200);
        assertNoPathLeaks(cfgRes.raw, [ws.root, ws.appDir, ws.gameDir]);
        assertNoPathLeaks(statusRes.raw, [ws.root, ws.appDir, ws.gameDir]);

        const expectedCfgs = edition === 'hd' ? [...CFG_NAMES] : [...STOCK_CFG_NAMES];
        const expectedArgs = edition === 'hd' ? [...NATIVE_ARGS] : [...NATIVE_ARGS_HISTORICAL];
        if (edition === 'historical' && withPins) {
          expectedCfgs.push('historical.cfg');
          expectedArgs.push('@historical.cfg');
        }
        assertReadyParity(cfgRes.json, statusRes.json, {
          edition,
          entry: 'CustomEntry.mjs',
          present: expectedPresent,
          cfgs: expectedCfgs,
          args: expectedArgs,
          profileNamespace: expectedNamespace(ws.gameDir, edition),
          archives: withPins,
        });
      }
    }
  }
});

test('non-hd edition values normalize to historical for config, args, namespace, and cfg access', async t => {
  const ws = makeWorkspace(t);
  resetCfgs(ws.gameDir, CFG_NAMES);
  const nsHist = expectedNamespace(ws.gameDir, 'historical');

  for (const rawEdition of ['historical', 'source', 'other', '', null, undefined]) {
    const h = makeHarness({ appDir: ws.appDir, folder: ws.gameDir, edition: rawEdition });
    const cfg = await h.getJson('config.json');
    const status = await h.getJson('status.json');
    assertReadyParity(cfg.json, status.json, {
      edition: 'historical',
      entry: 'SwgClient.mjs',
      present: 'draw',
      cfgs: [...STOCK_CFG_NAMES, 'historical.cfg'],
      args: [...NATIVE_ARGS_HISTORICAL, '@historical.cfg'],
      profileNamespace: nsHist,
      archives: true,
    });
    for (const hdCfg of HD_CFG_NAMES) {
      assert.equal((await h.request(`cfg/${hdCfg}`)).status, 404, `${String(rawEdition)} must block ${hdCfg}`);
    }
  }
});

test('leave-one-in and leave-one-out matrix covers every cfg in STOCK_CFG_NAMES and HD_CFG_NAMES', async t => {
  const ws = makeWorkspace(t);
  const cases = [
    { label: 'none', present: [] },
    { label: 'all', present: [...CFG_NAMES] },
    ...CFG_NAMES.map(name => ({ label: `only:${name}`, present: [name] })),
    ...CFG_NAMES.map(name => ({ label: `without:${name}`, present: CFG_NAMES.filter(n => n !== name) })),
  ];

  for (const edition of ['historical', 'hd']) {
    for (const present of ['canvas', 'draw']) {
      const h = makeHarness({ appDir: ws.appDir, folder: ws.gameDir, edition, present });
      const ns = expectedNamespace(ws.gameDir, edition);

      for (const tc of cases) {
        resetCfgs(ws.gameDir, [...tc.present, 'other.cfg']);
        const expectedCfgs = (edition === 'hd' ? CFG_NAMES : STOCK_CFG_NAMES).filter(n => tc.present.includes(n));
        const expectedArgs = edition === 'hd'
          ? (tc.present.includes('nextgen.cfg') ? [...NATIVE_ARGS] : [...NATIVE_ARGS])
          : [...NATIVE_ARGS_HISTORICAL, '@historical.cfg'];
        if (edition === 'historical') expectedCfgs.push('historical.cfg');

        const cfg = await h.getJson('config.json');
        const status = await h.getJson('status.json');
        assertReadyParity(cfg.json, status.json, {
          edition,
          entry: 'SwgClient.mjs',
          present,
          cfgs: expectedCfgs,
          args: expectedArgs,
          profileNamespace: ns,
          archives: true,
        });

        const generated = await h.request('cfg/historical.cfg', { 'X-SWG-Boot': cfg.json.bootId });
        if (edition === 'historical') {
          assert.equal(generated.status, 200);
          assert.equal(generated.body, '[SharedFile]\nmaxSearchPriority=0\nsearchTOC_00_0=sku0_client.toc\n');
        } else assert.equal(generated.status, 404);
        for (const name of CFG_NAMES) {
          const res = await h.request(`cfg/${name}`, { 'X-SWG-Boot': cfg.json.bootId });
          if (expectedCfgs.includes(name)) {
            assert.equal(res.status, 200, `${edition}/${present}/${tc.label} should serve ${name}`);
            assert.equal(res.body, `; ${name}\n`);
          } else {
            assert.equal(res.status, 404, `${edition}/${present}/${tc.label} should reject ${name}`);
          }
        }
        assert.equal((await h.request('cfg/other.cfg', { 'X-SWG-Boot': cfg.json.bootId })).status, 404);
      }
    }
  }
});

test('@nextgen.cfg inclusion rules depend strictly on hd edition and valid regular nextgen.cfg <= MAX_CFG', async t => {
  const ws = makeWorkspace(t);
  const h = makeHarness({ appDir: ws.appDir, folder: ws.gameDir, edition: 'hd' });
  const secret = join(ws.root, 'secret.cfg');
  writeFileSync(secret, '[Secret]\n');

  // Empty HD folder: base HD args still omit @nextgen.cfg.
  resetCfgs(ws.gameDir, []);
  const empty = (await h.getJson('config.json')).json;
  assert.deepEqual(empty.cfgs, []);
  assert.deepEqual(empty.args, NATIVE_ARGS);

  // Zero-byte regular nextgen.cfg counts as present and enables @nextgen.cfg even without custom/remaster_gfx.
  writeFileSync(join(ws.gameDir, 'nextgen.cfg'), Buffer.alloc(0));
  const zeroByte = (await h.getJson('config.json')).json;
  assert.notEqual(zeroByte.bootId, empty.bootId);
  assert.deepEqual(zeroByte.cfgs, ['nextgen.cfg']);
  assert.deepEqual(zeroByte.args, [...NATIVE_ARGS]);
  assert.deepEqual((await h.getJson('status.json')).json.args, zeroByte.args);

  // Exact MAX_CFG boundary is accepted.
  writeFileSync(join(ws.gameDir, 'nextgen.cfg'), Buffer.alloc(MAX_CFG_BYTES, 0x20));
  const exactMax = (await h.getJson('config.json')).json;
  assert.notEqual(exactMax.bootId, zeroByte.bootId);
  assert.deepEqual(exactMax.cfgs, ['nextgen.cfg']);
  assert.deepEqual(exactMax.args, [...NATIVE_ARGS]);

  // One byte over MAX_CFG is excluded from cfgs and @nextgen.cfg args.
  writeFileSync(join(ws.gameDir, 'nextgen.cfg'), Buffer.alloc(MAX_CFG_BYTES + 1, 0x20));
  const overMax = (await h.getJson('config.json')).json;
  assert.notEqual(overMax.bootId, exactMax.bootId);
  assert.deepEqual(overMax.cfgs, []);
  assert.deepEqual(overMax.args, NATIVE_ARGS);
  assert.equal((await h.request('cfg/nextgen.cfg', { 'X-SWG-Boot': overMax.bootId })).status, 404);

  // Symlinked nextgen.cfg is excluded.
  rmSync(join(ws.gameDir, 'nextgen.cfg'));
  symlinkSync(secret, join(ws.gameDir, 'nextgen.cfg'));
  const linked = (await h.getJson('config.json')).json;
  assert.deepEqual(linked.cfgs, []);
  assert.deepEqual(linked.args, NATIVE_ARGS);
  assert.equal((await h.request('cfg/nextgen.cfg', { 'X-SWG-Boot': linked.bootId })).status, 404);

  // Directory named nextgen.cfg is excluded.
  rmSync(join(ws.gameDir, 'nextgen.cfg'));
  mkdirSync(join(ws.gameDir, 'nextgen.cfg'));
  const dirEntry = (await h.getJson('config.json')).json;
  assert.deepEqual(dirEntry.cfgs, []);
  assert.deepEqual(dirEntry.args, NATIVE_ARGS);
  assert.equal((await h.request('cfg/nextgen.cfg', { 'X-SWG-Boot': dirEntry.bootId })).status, 404);

  // Valid nextgen.cfg in historical edition is never included in cfgs or args.
  rmSync(join(ws.gameDir, 'nextgen.cfg'), { recursive: true });
  writeFileSync(join(ws.gameDir, 'nextgen.cfg'), '[NextGen]\n');
  h.state.edition = 'historical';
  const hist = (await h.getJson('config.json')).json;
  assert.deepEqual(hist.cfgs, ['historical.cfg']);
  assert.deepEqual(hist.args, [...NATIVE_ARGS_HISTORICAL, '@historical.cfg']);
  assert.deepEqual((await h.getJson('status.json')).json.args, [...NATIVE_ARGS_HISTORICAL, '@historical.cfg']);
});

test('non-regular or oversized stock cfg is omitted while regular siblings remain served', async t => {
  const ws = makeWorkspace(t);
  resetCfgs(ws.gameDir, ['client.cfg', 'live.cfg']);
  const external = join(ws.root, 'outside.cfg');
  writeFileSync(external, 'secret');
  symlinkSync(external, join(ws.gameDir, 'user.cfg'));
  mkdirSync(join(ws.gameDir, 'options.cfg'));
  writeFileSync(join(ws.gameDir, 'preload.cfg'), Buffer.alloc(MAX_CFG_BYTES + 1, 0x61));
  writeFileSync(join(ws.gameDir, 'login.cfg'), Buffer.alloc(MAX_CFG_BYTES, 0x62));

  const h = makeHarness({ appDir: ws.appDir, folder: ws.gameDir, edition: 'historical' });
  const cfg = (await h.getJson('config.json')).json;
  const status = (await h.getJson('status.json')).json;
  assertReadyParity(cfg, status, {
    edition: 'historical',
    entry: 'SwgClient.mjs',
    present: 'draw',
    cfgs: ['client.cfg', 'login.cfg', 'live.cfg', 'historical.cfg'],
    args: [...NATIVE_ARGS_HISTORICAL, '@historical.cfg'],
    profileNamespace: expectedNamespace(ws.gameDir, 'historical'),
    archives: true,
  });
  for (const skipped of ['user.cfg', 'options.cfg', 'preload.cfg']) {
    assert.equal((await h.request(`cfg/${skipped}`, { 'X-SWG-Boot': cfg.bootId })).status, 404);
  }
});

test('profileNamespace is deterministic, canonicalized across symlinks, and isolated by folder and edition', async t => {
  const ws = makeWorkspace(t);
  const folderA = join(ws.root, 'install-a');
  const folderB = join(ws.root, 'install-b');
  const linkToA = join(ws.root, 'link-to-a');
  mkdirSync(folderA);
  mkdirSync(folderB);
  symlinkSync(folderA, linkToA);

  const histA1 = makeHarness({ appDir: ws.appDir, folder: folderA, edition: 'historical', present: 'canvas' });
  const histA2 = makeHarness({ appDir: ws.appDir, folder: folderA, edition: 'historical', present: 'draw' });
  const histLink = makeHarness({ appDir: ws.appDir, folder: linkToA, edition: 'historical', present: 'canvas' });
  const histB = makeHarness({ appDir: ws.appDir, folder: folderB, edition: 'historical', present: 'canvas' });
  const hdA = makeHarness({ appDir: ws.appDir, folder: folderA, edition: 'hd', present: 'canvas' });
  const hdB = makeHarness({ appDir: ws.appDir, folder: folderB, edition: 'hd', present: 'canvas' });

  const nsHistA1 = (await histA1.getJson('config.json')).json.profileNamespace;
  const nsHistA2 = (await histA2.getJson('status.json')).json.profileNamespace;
  const nsHistLink = (await histLink.getJson('config.json')).json.profileNamespace;
  const nsHistB = (await histB.getJson('config.json')).json.profileNamespace;
  const nsHdA = (await hdA.getJson('config.json')).json.profileNamespace;
  const nsHdB = (await hdB.getJson('config.json')).json.profileNamespace;

  // Determinism across instances, present modes, endpoints, and symlink aliases.
  assert.equal(nsHistA1, expectedNamespace(folderA, 'historical'));
  assert.equal(nsHistA2, nsHistA1);
  assert.equal(nsHistLink, nsHistA1);
  assert.equal(nsHdA, expectedNamespace(folderA, 'hd'));

  // Mutating cfgs does not change profileNamespace.
  writeFileSync(join(folderA, 'client.cfg'), 'changed');
  assert.equal((await histA1.getJson('config.json')).json.profileNamespace, nsHistA1);

  // Isolation across all folder x edition pairs.
  assert.equal(new Set([nsHistA1, nsHistB, nsHdA, nsHdB]).size, 4);
  for (const ns of [nsHistA1, nsHistB]) assert.match(ns, /^swg-v1-historical-[0-9a-f]{12}$/);
  for (const ns of [nsHdA, nsHdB]) assert.match(ns, /^swg-v1-hd-[0-9a-f]{12}$/);

  // Unready state clears profileNamespace to null.
  histA1.state.ready = false;
  assert.equal((await histA1.getJson('config.json')).json.profileNamespace, null);
  assert.equal((await histA1.getJson('status.json')).json.profileNamespace, null);
});

test('status.json vs config.json contract in unready, missing-folder, and read-only bootId cases', async t => {
  for (const withPins of [true, false]) {
    const ws = makeWorkspace(t, { withPins });
    for (const present of ['canvas', 'draw']) {
      const h = makeHarness({ appDir: ws.appDir, folder: ws.gameDir, edition: 'hd', present, ready: false });
      const cfg = await h.getJson('config.json');
      const status = await h.getJson('status.json');
      assert.equal(cfg.status, 200);
      assert.equal(status.status, 200);
      assert.deepEqual(Object.keys(cfg.json).sort(), CONFIG_UNREADY_KEYS);
      assert.deepEqual(cfg.json, { ready: false, edition: null, profileNamespace: null });
      assert.deepEqual(Object.keys(status.json).sort(), STATUS_KEYS);
      assert.deepEqual(status.json, {
        ready: false,
        edition: null,
        entry: 'SwgClient.mjs',
        present,
        cfgs: [],
        args: [],
        profileNamespace: null,
        archivesConfigured: withPins,
        udp: UDP_URL,
      });
      assert.equal(status.json.ready, cfg.json.ready);
      assert.equal(status.json.edition, cfg.json.edition);
      assert.equal(status.json.profileNamespace, cfg.json.profileNamespace);
      assertNoPathLeaks(status.raw, [ws.root, ws.appDir, ws.gameDir]);

      // Non-string or empty folder behaves as unready too.
      h.state.ready = true;
      h.state.folder = '';
      assert.equal((await h.getJson('config.json')).json.ready, false);
      assert.equal((await h.getJson('status.json')).json.ready, false);
      h.state.folder = null;
      assert.equal((await h.getJson('config.json')).json.ready, false);
      assert.equal((await h.getJson('status.json')).json.ready, false);
    }
  }

  // Disappeared folder returns 409 { error: 'selection' } on both endpoints.
  const ws = makeWorkspace(t);
  const h = makeHarness({ appDir: ws.appDir, folder: join(ws.root, 'gone'), edition: 'hd' });
  const cfg409 = await h.getJson('config.json');
  const status409 = await h.getJson('status.json');
  assert.equal(cfg409.status, 409);
  assert.equal(status409.status, 409);
  assert.deepEqual(cfg409.json, { error: 'selection' });
  assert.deepEqual(status409.json, { error: 'selection' });

  // status.json reflects live cfg changes without rotating or seeding active bootId.
  h.state.folder = ws.gameDir;
  writeFileSync(join(ws.gameDir, 'client.cfg'), 'v1');
  const preStatus = await h.getJson('status.json');
  assert.deepEqual(preStatus.json.cfgs, ['client.cfg']);
  assert.equal((await h.request('cfg/client.cfg', { 'X-SWG-Boot': '0'.repeat(32) })).status, 409);

  const boot1 = (await h.getJson('config.json')).json;
  const boot1Repeat = (await h.getJson('config.json')).json;
  assert.equal(boot1Repeat.bootId, boot1.bootId);

  writeFileSync(join(ws.gameDir, 'client.cfg'), 'v2');
  writeFileSync(join(ws.gameDir, 'nextgen.cfg'), '[NextGen]\n');
  const liveStatus = (await h.getJson('status.json')).json;
  assert.deepEqual(liveStatus.cfgs, ['client.cfg', 'nextgen.cfg']);
  assert.deepEqual(liveStatus.args, [...NATIVE_ARGS]);
  assert.equal((await h.request('cfg/client.cfg', { 'X-SWG-Boot': boot1.bootId })).body, 'v1');

  const boot2 = (await h.getJson('config.json')).json;
  assert.notEqual(boot2.bootId, boot1.bootId);
  assert.equal((await h.request('cfg/client.cfg', { 'X-SWG-Boot': boot2.bootId })).body, 'v2');
  assert.equal((await h.request('cfg/client.cfg', { 'X-SWG-Boot': boot1.bootId })).status, 409);
});

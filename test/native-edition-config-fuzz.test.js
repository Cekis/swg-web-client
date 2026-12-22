import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { gateway } from '../server.js';
import {
  HD_CFG_NAMES,
  MAX_RANGE,
  NATIVE_ARGS,
  NATIVE_ARGS_HISTORICAL,
  createNativeApp,
  looseProgramSizes,
  looseRootSizes,
  nativeHeaders,
} from '../lib/native-app.js';

const ARCHIVE_HEADER = { 'X-SWG-Archive': 'range-v1' };
const MAX_LOOSE_JSON_BYTES = 524288;
const sha256 = buf => createHash('sha256').update(buf).digest('hex');

// Deterministic Mulberry32 PRNG (no non-deterministic random calls).
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, items) {
  return items[Math.floor(rng() * items.length)];
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function makePattern(length, seed) {
  const buf = Buffer.allocUnsafe(length);
  let x = (seed >>> 0) || 1;
  for (let i = 0; i < length; i += 1) {
    x ^= (x << 13) >>> 0;
    x ^= x >>> 17;
    x ^= (x << 5) >>> 0;
    buf[i] = (x + i * 31) & 0xff;
  }
  return buf;
}

function makeCso(length, isVertex, seed) {
  const buf = makePattern(length, seed);
  buf.writeUInt32LE(isVertex ? 0xfffe0300 : 0xffff0300, 0);
  buf.writeUInt32LE(0xffff, length - 4);
  return buf;
}

function expectedNamespace(folder, edition) {
  const canonical = realpathSync.native(folder);
  const norm = edition === 'hd' ? 'hd' : 'historical';
  return `swg-v1-${norm}-${sha256(Buffer.from(canonical)).slice(0, 12)}`;
}

function collectForbiddenPaths(root, extras = []) {
  const out = new Set();
  for (const candidate of [root, realpathSync.native(root), tmpdir(), homedir(), process.cwd(), ...extras]) {
    if (typeof candidate === 'string' && candidate.length > 3) {
      out.add(candidate);
      out.add(candidate.replace(/\\/g, '/'));
    }
  }
  return [...out];
}

function assertNoHostPathLeak(text, label, forbidden) {
  for (const token of forbidden) {
    assert.equal(text.includes(token), false, `${label}: leaked host path fragment`);
  }
}

function assertIsolationHeaders(headers, port, label) {
  const expected = nativeHeaders(port);
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(headers.get(key.toLowerCase()), value, `${label}: header ${key}`);
  }
}

function makeArchives(seedBase) {
  const toc = makePattern(192, seedBase + 1);
  const tre = makePattern(MAX_RANGE + 4096, seedBase + 2);
  tre.writeUInt32LE(2048, 12);
  tre.writeUInt32LE(120, 20);
  tre.writeUInt32LE(40, 28);
  const hdTre = makePattern(128, seedBase + 3);
  const sourceTre = makePattern(96, seedBase + 4);
  return { toc, tre, hdTre, sourceTre };
}

function makePins(archives) {
  return [
    {
      name: 'sku0_client.toc',
      role: 'stock',
      priority: 0,
      bytes: archives.toc.length,
      head: archives.toc.length,
      sha256: sha256(archives.toc),
    },
    {
      name: 'data_fuzz_00.tre',
      role: 'stock',
      priority: null,
      bytes: archives.tre.length,
      head: 36,
      sha256: sha256(archives.tre.subarray(0, 36)),
      indexHash: sha256(archives.tre.subarray(2048, 2048 + 160)),
    },
    {
      name: 'source_fuzz.tre',
      role: 'source',
      priority: null,
      bytes: archives.sourceTre.length,
      head: 36,
      sha256: sha256(archives.sourceTre.subarray(0, 36)),
    },
    {
      name: 'hd_fuzz.tre',
      role: 'hd',
      priority: 60,
      bytes: archives.hdTre.length,
      head: 36,
      sha256: sha256(archives.hdTre.subarray(0, 36)),
    },
  ];
}

function writeArchives(dir, archives) {
  writeFileSync(join(dir, 'sku0_client.toc'), archives.toc);
  writeFileSync(join(dir, 'data_fuzz_00.tre'), archives.tre);
  writeFileSync(join(dir, 'source_fuzz.tre'), archives.sourceTre);
  writeFileSync(join(dir, 'hd_fuzz.tre'), archives.hdTre);
}

function makeWorkspace(t, { withPins = true, withLoose = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'swg-edcfg-fuzz-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const appDir = join(root, 'app');
  const folderA = join(root, 'install-a');
  const folderB = join(root, 'install-b');
  const folderC = join(root, 'install-c');
  const missingFolder = join(root, 'install-missing');
  mkdirSync(appDir);
  mkdirSync(folderA);
  mkdirSync(folderB);
  mkdirSync(folderC);

  writeFileSync(join(appDir, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  writeFileSync(join(appDir, 'SwgClient.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
  writeFileSync(join(appDir, 'hidden.txt'), 'never served');

  const archives = makeArchives(0x13572468);
  const pins = makePins(archives);
  if (withPins) {
    writeFileSync(join(appDir, 'indices.json'), JSON.stringify(pins));
  }

  for (const dir of [folderA, folderB, folderC]) {
    writeArchives(dir, archives);
    writeFileSync(join(dir, 'rogue.cfg'), '[Evil]\nsecret=1\n');
    writeFileSync(join(dir, 'historical.cfg'), '; decoy-disk-historical\n');
  }

  // folderA: full stock + HD cfg set including nextgen.cfg.
  writeFileSync(join(folderA, 'client.cfg'), '.include "login.cfg"\n[ClientGame]\nfolderTag=alpha\n');
  writeFileSync(join(folderA, 'login.cfg'), '[ClientGame]\nloginServerAddress0=127.0.0.1\n');
  writeFileSync(join(folderA, 'live.cfg'), '[SharedFile]\nmaxSearchPriority=0\n');
  writeFileSync(join(folderA, 'preload.cfg'), '[ClientGraphics]\npreloadFlag=1\n');
  writeFileSync(join(folderA, 'options.cfg'), '[ClientUserInterface]\noptA=1\n');
  writeFileSync(join(folderA, 'user.cfg'), '[ClientGame]\nuserA=1\n');
  writeFileSync(join(folderA, 'custom.cfg'), '[NextGen]\nhdOnlyCustom=alpha\n');
  writeFileSync(join(folderA, 'remaster_gfx.cfg'), '[Remaster]\nhdOnlyRemaster=alpha\n');
  writeFileSync(join(folderA, 'nextgen.cfg'), '[NextGen]\nhdOnlyNextgen=alpha\n');

  // folderB: distinct stock cfgs, no nextgen.cfg.
  writeFileSync(join(folderB, 'client.cfg'), '[ClientGame]\nfolderTag=beta\n');
  writeFileSync(join(folderB, 'options.cfg'), '[ClientUserInterface]\noptB=2\n');
  writeFileSync(join(folderB, 'custom.cfg'), '[NextGen]\nhdOnlyCustom=beta\n');
  writeFileSync(join(folderB, 'remaster_gfx.cfg'), '[Remaster]\nhdOnlyRemaster=beta\n');

  // folderC: minimal stock cfg + custom/nextgen only (no remaster_gfx.cfg).
  writeFileSync(join(folderC, 'client.cfg'), '[ClientGame]\nfolderTag=gamma\n');
  writeFileSync(join(folderC, 'custom.cfg'), '[NextGen]\nhdOnlyCustom=gamma\n');
  writeFileSync(join(folderC, 'nextgen.cfg'), '[NextGen]\nhdOnlyNextgen=gamma\n');

  let looseRows = [];
  if (withLoose) {
    const quadSize = looseProgramSizes.get('shaders_nextgen/gl07_parity/fullscreen_quad_vs30.cso');
    const defs = [
      ['defaultLights.iff', makePattern(looseRootSizes.get('defaultLights.iff'), 901)],
      ['shaders_nextgen/gl07_parity/fullscreen_quad_vs30.cso', makeCso(quadSize, true, 902)],
      ['ui/ui_fuzz.ui', makePattern(160, 903)],
    ];
    defs.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    looseRows = defs.map(([name, data]) => {
      for (const dir of [folderA, folderB, folderC]) {
        if (name.includes('/')) {
          mkdirSync(join(dir, ...name.split('/').slice(0, -1)), { recursive: true });
        }
        writeFileSync(join(dir, name), data);
      }
      return { name, bytes: data.length, sha256: sha256(data) };
    });
    writeFileSync(join(appDir, 'loose.json'), JSON.stringify(looseRows));
  }

  const forbidden = collectForbiddenPaths(root, [appDir, folderA, folderB, folderC, missingFolder]);
  return { root, appDir, folderA, folderB, folderC, missingFolder, archives, pins, looseRows, forbidden };
}

async function startGateway(t, { appDir, present = 'canvas', folder, edition = 'historical', ready = true }) {
  const state = { ready, folder, edition };
  let editionApiCalls = 0;
  const game = {
    status: async () => ({ ready: state.ready, folder: state.folder, edition: state.edition }),
    requireAssets: async () => ({ edition: state.edition }),
    selectEdition: async next => {
      editionApiCalls += 1;
      state.edition = next;
      return { ready: state.ready, folder: state.folder, edition: state.edition };
    },
  };
  const native = present === undefined ? { appDir } : { appDir, present };
  const server = gateway({ host: '127.0.0.1', port: 41002 }, game, { native });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    if (server.listening) await once(server, 'close');
  });
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  const get = (path, headers = {}) => fetch(origin + path, { headers });
  const archive = (path, headers = {}) => get('/native/archive/' + path, { ...ARCHIVE_HEADER, ...headers });
  const setEditionApi = next =>
    fetch(origin + '/api/game-files', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'edition', edition: next }),
    });
  return {
    state,
    port,
    origin,
    get,
    archive,
    setEditionApi,
    getEditionApiCalls: () => editionApiCalls,
  };
}

function normEdition(raw) {
  return raw === 'hd' ? 'hd' : 'historical';
}

function listAllManifestIds(manifest) {
  return [
    ...manifest.files.map(row => row.id),
    ...(Array.isArray(manifest.loose) ? manifest.loose.map(row => row.id) : []),
  ];
}

test('deterministic 160-step sequential edition/folder/cfg fuzz loop (present=canvas)', async t => {
  const ws = makeWorkspace(t, { withPins: true, withLoose: true });
  const folders = [
    { key: 'a', path: ws.folderA, tag: 'alpha' },
    { key: 'b', path: ws.folderB, tag: 'beta' },
    { key: 'c', path: ws.folderC, tag: 'gamma' },
  ];
  const gw = await startGateway(t, {
    appDir: ws.appDir,
    present: 'canvas',
    folder: ws.folderA,
    edition: 'historical',
    ready: true,
  });
  const rng = createRng(0xf5272001);

  let prevKey = null;
  let prevBootId = null;
  let prevArchiveIds = [];
  const everSeenIds = new Set();
  let histChecks = 0;
  let hdChecks = 0;
  let unreadyChecks = 0;

  for (let step = 0; step < 160; step += 1) {
    const op = pick(rng, [
      'flip-api',
      'flip-direct',
      'switch-folder',
      'flip-and-folder',
      'toggle-ready',
      'weird-edition',
      'mutate-cfg',
    ]);

    if (op === 'flip-api') {
      const next = gw.state.edition === 'hd' ? 'historical' : 'hd';
      const r = await gw.setEditionApi(next);
      assert.equal(r.status, 200, `step ${step}: /api/game-files edition flip`);
      const body = await r.text();
      assert.equal(JSON.parse(body).edition, next);
    } else if (op === 'flip-direct') {
      gw.state.edition = gw.state.edition === 'hd' ? 'historical' : 'hd';
    } else if (op === 'switch-folder') {
      gw.state.folder = pick(rng, folders).path;
      gw.state.ready = true;
    } else if (op === 'flip-and-folder') {
      gw.state.folder = pick(rng, folders).path;
      gw.state.edition = pick(rng, ['historical', 'hd']);
      gw.state.ready = true;
    } else if (op === 'toggle-ready') {
      gw.state.ready = !gw.state.ready;
    } else if (op === 'weird-edition') {
      gw.state.edition = pick(rng, ['source', 'legacy', 'HD', '', null, undefined, 'hd']);
      gw.state.ready = true;
    } else if (op === 'mutate-cfg') {
      const target = pick(rng, folders);
      const action = pick(rng, ['toggle-nextgen', 'update-client', 'update-custom', 'update-remaster']);
      const nextgenPath = join(target.path, 'nextgen.cfg');
      if (action === 'toggle-nextgen') {
        if (rng() < 0.5) writeFileSync(nextgenPath, `[NextGen]\nstep=${step}\ntag=${target.tag}\n`);
        else rmSync(nextgenPath, { force: true });
      } else if (action === 'update-client') {
        writeFileSync(join(target.path, 'client.cfg'), `[ClientGame]\nfolderTag=${target.tag}\nstep=${step}\n`);
      } else if (action === 'update-custom') {
        writeFileSync(join(target.path, 'custom.cfg'), `[NextGen]\nhdOnlyCustom=${target.tag}-${step}\n`);
      } else {
        writeFileSync(join(target.path, 'remaster_gfx.cfg'), `[Remaster]\nhdOnlyRemaster=${target.tag}-${step}\n`);
      }
    }

    const cfgRes = await gw.get('/native/config.json');
    assert.equal(cfgRes.status, 200, `step ${step}: config.json status`);
    assertIsolationHeaders(cfgRes.headers, gw.port, `step ${step}: config.json`);
    const cfgRaw = await cfgRes.text();
    assertNoHostPathLeak(cfgRaw, `step ${step}: config.json`, ws.forbidden);
    const cfg = JSON.parse(cfgRaw);

    const statusRes = await gw.get('/native/status.json');
    assert.equal(statusRes.status, 200, `step ${step}: status.json status`);
    assertIsolationHeaders(statusRes.headers, gw.port, `step ${step}: status.json`);
    const statusRaw = await statusRes.text();
    assertNoHostPathLeak(statusRaw, `step ${step}: status.json`, ws.forbidden);
    const status = JSON.parse(statusRaw);

    if (!gw.state.ready) {
      unreadyChecks += 1;
      assert.deepEqual(cfg, { ready: false, edition: null, profileNamespace: null });
      assert.equal(status.ready, false);
      assert.equal(status.present, 'canvas');
      assert.equal(status.profileNamespace, null);
      const staleCfg = await gw.get('/native/cfg/client.cfg', prevBootId ? { 'X-SWG-Boot': prevBootId } : {});
      assert.equal(staleCfg.status, 409);
      assertNoHostPathLeak(await staleCfg.text(), `step ${step}: unready cfg`, ws.forbidden);
      const staleMan = await gw.archive('manifest');
      assert.equal(staleMan.status, 409);
      assert.deepEqual(await staleMan.json(), { error: 'gameFiles' });
      if (prevArchiveIds.length) {
        const oldIdRes = await gw.archive(prevArchiveIds[0], { Range: 'bytes=0-1' });
        assert.equal(oldIdRes.status, 409);
      }
      prevKey = null;
      prevBootId = null;
      prevArchiveIds = [];
      continue;
    }

    const effEdition = normEdition(gw.state.edition);
    const curKey = `${gw.state.folder}|${effEdition}`;
    const switched = prevKey !== null && prevKey !== curKey;

    assert.equal(cfg.ready, true);
    assert.equal(cfg.edition, effEdition);
    assert.equal(cfg.present, 'canvas');
    assert.equal(status.present, 'canvas');
    assert.equal(status.edition, effEdition);
    assert.deepEqual(status.cfgs, cfg.cfgs);
    assert.deepEqual(status.args, cfg.args);
    assert.equal(cfg.profileNamespace, expectedNamespace(gw.state.folder, effEdition));
    assert.equal(status.profileNamespace, cfg.profileNamespace);
    assert.match(cfg.bootId, /^[0-9a-f]{32}$/);
    assert.equal(cfg.cfgs.includes('rogue.cfg'), false);

    if (switched) {
      assert.notEqual(cfg.bootId, prevBootId, `step ${step}: bootId must rotate on switch`);
      const staleCfgRes = await gw.get('/native/cfg/client.cfg', { 'X-SWG-Boot': prevBootId });
      assert.equal(staleCfgRes.status, 409, `step ${step}: stale bootId cfg must return 409`);
      assert.deepEqual(await staleCfgRes.json(), { error: 'selection' });

      const staleManRes = await gw.archive('manifest', { 'X-SWG-Boot': prevBootId });
      assert.equal(staleManRes.status, 409, `step ${step}: stale bootId manifest must return 409`);

      // R2-FILES-08: retired catalog archive ids stay valid (206) while their files are unchanged.
      for (const oldId of prevArchiveIds.slice(0, 3)) {
        const retiredRes = await gw.archive(oldId, { Range: 'bytes=0-1' });
        assert.equal(retiredRes.status, 206, `step ${step}: retired archive id must return 206`);
      }
    }

    // Check archive manifest and strict ID uniqueness across switches.
    const manRes = await gw.archive('manifest', { 'X-SWG-Boot': cfg.bootId });
    assert.equal(manRes.status, 200, `step ${step}: manifest 200`);
    assertIsolationHeaders(manRes.headers, gw.port, `step ${step}: manifest`);
    const manRaw = await manRes.text();
    assertNoHostPathLeak(manRaw, `step ${step}: manifest`, ws.forbidden);
    const man = JSON.parse(manRaw);
    assert.equal(man.edition, effEdition);

    const curIds = listAllManifestIds(man);
    assert.equal(new Set(curIds).size, curIds.length, `step ${step}: duplicate ids within manifest`);
    if (switched || prevKey === null) {
      for (const id of curIds) {
        assert.match(id, /^[0-9a-f]{32}$/);
        if (switched) {
          assert.equal(everSeenIds.has(id), false, `step ${step}: archive id reused across switch`);
        }
        everSeenIds.add(id);
      }
    }

    // Non-allowlisted cfg is always 404.
    const rogueRes = await gw.get('/native/cfg/rogue.cfg', { 'X-SWG-Boot': cfg.bootId });
    assert.equal(rogueRes.status, 404);

    if (effEdition === 'historical') {
      histChecks += 1;
      for (const hdCfg of HD_CFG_NAMES) {
        assert.equal(cfg.cfgs.includes(hdCfg), false, `step ${step}: historical leaked ${hdCfg} in cfgs`);
        assert.equal(cfg.args.includes(`@${hdCfg}`), false, `step ${step}: historical leaked @${hdCfg} in args`);
        const r = await gw.get(`/native/cfg/${hdCfg}`, { 'X-SWG-Boot': cfg.bootId });
        assert.equal(r.status, 404, `step ${step}: historical must 404 on ${hdCfg}`);
      }
      assert.equal(man.files.some(row => row.name === 'hd_fuzz.tre' || row.name === 'source_fuzz.tre'), false);
      assert.equal(man.loose, undefined, `step ${step}: historical must omit loose entries`);
      const histRes = await gw.get('/native/cfg/historical.cfg', { 'X-SWG-Boot': cfg.bootId });
      assert.equal(histRes.status, 200);
      const histText = await histRes.text();
      assert.equal(histText.includes('decoy-disk-historical'), false);
      assert.equal(histText.includes('hdOnlyCustom'), false);
      assert.equal(histText.includes('hdOnlyRemaster'), false);
      assert.equal(histText.includes('hdOnlyNextgen'), false);
      assertNoHostPathLeak(histText, `step ${step}: historical.cfg`, ws.forbidden);
    } else {
      hdChecks += 1;
      assert.equal(cfg.cfgs.includes('historical.cfg'), false);
      assert.equal(cfg.args.includes('@historical.cfg'), false);
      const histDenied = await gw.get('/native/cfg/historical.cfg', { 'X-SWG-Boot': cfg.bootId });
      assert.equal(histDenied.status, 404);
      assert.deepEqual(
        cfg.args.slice(0, NATIVE_ARGS.length),
        NATIVE_ARGS,
        `step ${step}: hd base args mismatch`,
      );
      if (cfg.cfgs.includes('nextgen.cfg')) {
        assert.deepEqual(cfg.args, [...NATIVE_ARGS]);
      } else {
        assert.deepEqual(cfg.args, NATIVE_ARGS);
      }
      assert.equal(man.files.some(row => row.name === 'hd_fuzz.tre'), true);
      assert.equal(man.files.some(row => row.name === 'source_fuzz.tre'), true);
      assert.equal(Array.isArray(man.loose) && man.loose.length === ws.looseRows.length, true);
    }

    // Read a deterministic byte slice from one archive entry.
    const sampleEntry = pick(rng, man.files);
    const endByte = Math.min(sampleEntry.bytes - 1, randInt(rng, 0, 63));
    const sliceRes = await gw.archive(sampleEntry.id, { Range: `bytes=0-${endByte}` });
    assert.equal(sliceRes.status, 206, `step ${step}: archive slice 206`);
    const sliceBuf = Buffer.from(await sliceRes.arrayBuffer());
    assert.equal(sliceBuf.length, endByte + 1);

    prevKey = curKey;
    prevBootId = cfg.bootId;
    prevArchiveIds = curIds;
  }

  assert.ok(histChecks >= 30, `expected >=30 historical checks, got ${histChecks}`);
  assert.ok(hdChecks >= 30, `expected >=30 hd checks, got ${hdChecks}`);
  assert.ok(unreadyChecks >= 5, `expected >=5 unready checks, got ${unreadyChecks}`);
  assert.ok(gw.getEditionApiCalls() >= 5, 'expected /api/game-files edition flips to be exercised');
});

test('present=draw validation, 120-step fuzz with missing folder, 403 archive gate, and 503 noCatalog', async t => {
  const wsWithPins = makeWorkspace(t, { withPins: true, withLoose: false });
  const wsNoPins = makeWorkspace(t, { withPins: false, withLoose: false });

  // Invalid SWG_NATIVE_PRESENT values throw cleanly.
  for (const badPresent of ['webgl', 'DRAW', 'Canvas', '', null, 123, {}]) {
    assert.throws(
      () => createNativeApp({ appDir: wsWithPins.appDir, game: { status: async () => ({}) }, present: badPresent }),
      /SWG_NATIVE_PRESENT/,
      `expected rejection for present=${String(badPresent)}`,
    );
  }

  const gwPins = await startGateway(t, {
    appDir: wsWithPins.appDir,
    present: 'draw',
    folder: wsWithPins.folderA,
    edition: 'hd',
    ready: true,
  });
  const gwNoPins = await startGateway(t, {
    appDir: wsNoPins.appDir,
    present: 'draw',
    folder: wsNoPins.folderA,
    edition: 'historical',
    ready: true,
  });
  const rng = createRng(0xf5272002);

  for (let step = 0; step < 120; step += 1) {
    const edition = pick(rng, ['historical', 'hd']);
    const folderChoice = pick(rng, ['a', 'b', 'missing']);
    const ready = rng() > 0.15;
    const folder = folderChoice === 'a'
      ? wsWithPins.folderA
      : folderChoice === 'b'
        ? wsWithPins.folderB
        : wsWithPins.missingFolder;

    gwPins.state.edition = edition;
    gwPins.state.folder = folder;
    gwPins.state.ready = ready;

    const noPinFolder = folderChoice === 'a'
      ? wsNoPins.folderA
      : folderChoice === 'b'
        ? wsNoPins.folderB
        : wsNoPins.missingFolder;
    gwNoPins.state.edition = edition;
    gwNoPins.state.folder = noPinFolder;
    gwNoPins.state.ready = ready;

    // Missing or invalid X-SWG-Archive header yields clean 403.
    const badArchHdr = pick(rng, [{}, { 'X-SWG-Archive': 'range-v0' }, { 'X-SWG-Archive': 'RANGE-V1' }, { 'X-SWG-Archive': '' }]);
    const denied = await gwPins.get('/native/archive/manifest', badArchHdr);
    assert.equal(denied.status, 403, `step ${step}: missing/wrong X-SWG-Archive must 403`);
    assertIsolationHeaders(denied.headers, gwPins.port, `step ${step}: archive 403`);

    const cfgRes = await gwPins.get('/native/config.json');
    const manRes = await gwPins.archive('manifest');
    const cfgRaw = await cfgRes.text();
    const manRaw = await manRes.text();
    assertNoHostPathLeak(cfgRaw, `step ${step}: draw config`, wsWithPins.forbidden);
    assertNoHostPathLeak(manRaw, `step ${step}: draw manifest`, wsWithPins.forbidden);

    if (!ready) {
      assert.equal(cfgRes.status, 200);
      assert.equal(JSON.parse(cfgRaw).ready, false);
      assert.equal(manRes.status, 409);
      assert.deepEqual(JSON.parse(manRaw), { error: 'gameFiles' });
    } else if (folderChoice === 'missing') {
      assert.equal(cfgRes.status, 409);
      assert.deepEqual(JSON.parse(cfgRaw), { error: 'selection' });
      assert.equal(manRes.status, 409);
      { const { missing, ...rest } = JSON.parse(manRaw); assert.deepEqual(rest, { error: 'archives' }); assert.ok(missing === undefined || missing.every(n => /^[\w.-]+\.(tre|toc)$/.test(n))); }
    } else {
      assert.equal(cfgRes.status, 200);
      const cfg = JSON.parse(cfgRaw);
      assert.equal(cfg.present, 'draw');
      assert.equal(cfg.edition, edition);
      assert.equal(manRes.status, 200);
      assert.equal(JSON.parse(manRaw).edition, edition);
    }

    // noCatalog gateway checks: 503 when ready + valid folder, 409 when unready/missing.
    const npMan = await gwNoPins.archive('manifest');
    const npManRaw = await npMan.text();
    assertNoHostPathLeak(npManRaw, `step ${step}: noCatalog manifest`, wsNoPins.forbidden);
    if (!ready) {
      assert.equal(npMan.status, 409);
      assert.deepEqual(JSON.parse(npManRaw), { error: 'gameFiles' });
    } else {
      assert.equal(npMan.status, 503, `step ${step}: noCatalog must return 503`);
      assert.deepEqual(JSON.parse(npManRaw), { error: 'noCatalog' });
    }

    if (step % 4 === 0) {
      const npStatus = await gwNoPins.get('/native/status.json');
      const npStatusRaw = await npStatus.text();
      assertNoHostPathLeak(npStatusRaw, `step ${step}: noCatalog status`, wsNoPins.forbidden);
      if (ready && folderChoice === 'missing') {
        assert.equal(npStatus.status, 409);
        assert.deepEqual(JSON.parse(npStatusRaw), { error: 'selection' });
      } else {
        assert.equal(npStatus.status, 200);
        const parsed = JSON.parse(npStatusRaw);
        assert.equal(parsed.present, 'draw');
        assert.equal(parsed.archivesConfigured, false);
        if (ready && edition === 'historical') {
          assert.deepEqual(parsed.args, NATIVE_ARGS_HISTORICAL);
        }
      }
    }
  }
});

test('loose.json and indices.json tamper fuzzing across edition switches', async t => {
  const ws = makeWorkspace(t, { withPins: true, withLoose: true });
  const gw = await startGateway(t, {
    appDir: ws.appDir,
    present: 'draw',
    folder: ws.folderA,
    edition: 'hd',
    ready: true,
  });

  const loosePath = join(ws.appDir, 'loose.json');
  const validLooseJson = JSON.stringify(ws.looseRows);
  const baseRow = ws.looseRows[0];
  const quadRow = ws.looseRows.find(r => r.name.endsWith('.cso'));
  const quadPath = join(ws.folderA, quadRow.name);
  const origQuad = makeCso(looseProgramSizes.get(quadRow.name), true, 902);
  const rng = createRng(0xf5272003);

  // Confirm healthy HD baseline.
  const initialRes = await gw.archive('manifest');
  assert.equal(initialRes.status, 200);
  const initialIds = listAllManifestIds(await initialRes.json());

  const looseTampers = [
    ['truncated json', '{not-json'],
    ['empty array', '[]'],
    ['object instead of array', '{}'],
    ['duplicate row', JSON.stringify([baseRow, baseRow])],
    ['reverse sorted', JSON.stringify([...ws.looseRows].reverse())],
    ['bad sha256 length', JSON.stringify([{ ...baseRow, sha256: 'a'.repeat(63) }])],
    ['uppercase sha256', JSON.stringify([{ ...baseRow, sha256: baseRow.sha256.toUpperCase() }])],
    ['wrong sha256 digest', JSON.stringify([{ ...baseRow, sha256: '0'.repeat(64) }])],
    ['wrong root file bytes', JSON.stringify([{ ...baseRow, bytes: baseRow.bytes + 1 }])],
    ['traversal name', JSON.stringify([{ name: 'ui/../defaultLights.iff', bytes: 24, sha256: '0'.repeat(64) }])],
    ['disallowed extension', JSON.stringify([{ name: 'ui/hack.js', bytes: 64, sha256: '0'.repeat(64) }])],
    ['oversized loose.json', ' '.repeat(MAX_LOOSE_JSON_BYTES + 1)],
    ['extra loose entry', JSON.stringify([...ws.looseRows, { name: 'ui/zzz_missing.ui', bytes: 64, sha256: '0'.repeat(64) }])],
  ];

  // Deterministic shuffled order of tamper vectors.
  for (let i = looseTampers.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [looseTampers[i], looseTampers[j]] = [looseTampers[j], looseTampers[i]];
  }

  for (const [label, payload] of looseTampers) {
    // Flip historical -> hd to force catalog rebuild on every tamper.
    gw.state.edition = 'historical';
    const histOk = await gw.archive('manifest');
    assert.equal(histOk.status, 200, `tamper ${label}: historical must stay 200`);
    const histMan = await histOk.json();
    assert.equal(histMan.loose, undefined, `tamper ${label}: historical omits loose`);

    writeFileSync(loosePath, payload);
    gw.state.edition = 'hd';
    const badRes = await gw.archive('manifest');
    assert.equal(badRes.status, 409, `tamper ${label}: hd must return 409`);
    const badRaw = await badRes.text();
    { const { missing, ...rest } = JSON.parse(badRaw); assert.deepEqual(rest, { error: 'archives' }); assert.ok(missing === undefined || missing.every(n => /^[\w.-]+\.(tre|toc)$/.test(n))); }
    assertNoHostPathLeak(badRaw, `tamper ${label}`, ws.forbidden);
  }

  // Symlinked loose.json rejected in HD while Historical stays healthy.
  const outsideLoose = join(ws.root, 'outside-loose.json');
  writeFileSync(outsideLoose, validLooseJson);
  rmSync(loosePath, { force: true });
  symlinkSync(outsideLoose, loosePath);
  gw.state.edition = 'historical';
  assert.equal((await gw.archive('manifest')).status, 200);
  gw.state.edition = 'hd';
  assert.equal((await gw.archive('manifest')).status, 409);

  // Restore regular loose.json and tamper the CSO shader header magic.
  rmSync(loosePath, { force: true });
  writeFileSync(loosePath, validLooseJson);
  const badCso = Buffer.from(origQuad);
  badCso.writeUInt32LE(0xffff0300, 0); // wrong stage magic (ps instead of vs)
  writeFileSync(quadPath, badCso);
  // Force sha256 to match the bad-magic file so checkLooseProgram itself is exercised.
  const csoTamperRows = ws.looseRows.map(r => (r.name === quadRow.name ? { ...r, sha256: sha256(badCso) } : r));
  writeFileSync(loosePath, JSON.stringify(csoTamperRows));
  gw.state.edition = 'historical';
  assert.equal((await gw.archive('manifest')).status, 200);
  gw.state.edition = 'hd';
  assert.equal((await gw.archive('manifest')).status, 409, 'wrong CSO stage magic must reject');

  // Restore valid CSO + valid loose.json -> HD recovers with brand new IDs.
  writeFileSync(quadPath, origQuad);
  writeFileSync(loosePath, validLooseJson);
  gw.state.edition = 'historical';
  assert.equal((await gw.archive('manifest')).status, 200);
  gw.state.edition = 'hd';
  const recoveredRes = await gw.archive('manifest');
  assert.equal(recoveredRes.status, 200);
  const recoveredIds = listAllManifestIds(await recoveredRes.json());
  for (const id of recoveredIds) {
    assert.equal(initialIds.includes(id), false, 'recovered HD catalog must mint fresh IDs');
  }

  // Tampering indices.json at runtime does NOT crash or alter the already-started gateway.
  const indicesPath = join(ws.appDir, 'indices.json');
  const badIndicesVectors = [
    '{corrupt',
    '[]',
    JSON.stringify([{ name: '../evil.tre', role: 'stock', priority: 0, bytes: 64, head: 36, sha256: '0'.repeat(64) }]),
    JSON.stringify([{ name: 'dup.tre', role: 'stock', priority: 0, bytes: 64, head: 36, sha256: '0'.repeat(64) },
      { name: 'dup.tre', role: 'stock', priority: 1, bytes: 64, head: 36, sha256: '0'.repeat(64) }]),
    JSON.stringify([{ name: 'bad_role.tre', role: 'beta', priority: 0, bytes: 64, head: 36, sha256: '0'.repeat(64) }]),
    JSON.stringify([{ name: 'bad_prio.tre', role: 'stock', priority: 100, bytes: 64, head: 36, sha256: '0'.repeat(64) }]),
    JSON.stringify([{ name: 'bad_idx.tre', role: 'stock', priority: 0, bytes: 64, head: 36, sha256: '0'.repeat(64), indexHash: 'xyz' }]),
  ];
  for (const bad of badIndicesVectors) {
    writeFileSync(indicesPath, bad);
    // Already-running gateway keeps its startup-pinned catalog.
    assert.equal((await gw.archive('manifest')).status, 200);
    // Fresh gateway startup MUST reject tampered indices.json cleanly.
    assert.throws(
      () => createNativeApp({ appDir: ws.appDir, game: { status: async () => ({}) } }),
      /indices\.json is invalid/,
    );
  }

  // Symlinked indices.json rejected on fresh startup.
  const extPins = join(ws.root, 'ext-indices.json');
  writeFileSync(extPins, JSON.stringify(ws.pins));
  rmSync(indicesPath, { force: true });
  symlinkSync(extPins, indicesPath);
  assert.throws(
    () => createNativeApp({ appDir: ws.appDir, game: { status: async () => ({}) } }),
    /indices\.json is invalid/,
  );
});

test('concurrent mid-switch HTTP stress across 60 deterministic waves', async t => {
  const ws = makeWorkspace(t, { withPins: true, withLoose: true });
  const gw = await startGateway(t, {
    appDir: ws.appDir,
    present: 'canvas',
    folder: ws.folderA,
    edition: 'historical',
    ready: true,
  });
  const rng = createRng(0xf5272004);
  const folders = [ws.folderA, ws.folderB, ws.folderC];
  const allowedStatuses = new Set([200, 206, 403, 404, 409, 416]);

  let lastBootId = '0'.repeat(32);
  let lastIds = ['1'.repeat(32)];

  for (let wave = 0; wave < 60; wave += 1) {
    const targetEdition = wave % 2 === 0 ? 'hd' : 'historical';
    const targetFolder = pick(rng, folders);
    const prevBoot = lastBootId;
    const prevId = pick(rng, lastIds);

    const tasks = [];
    // Mix concurrent reads, stale tokens, archive slices, and an edition/folder flip mid-wave.
    for (let i = 0; i < 6; i += 1) {
      tasks.push(gw.get('/native/config.json').then(res => ({ kind: 'native', res })));
      tasks.push(gw.get('/native/status.json').then(res => ({ kind: 'native', res })));
      tasks.push(gw.archive('manifest').then(res => ({ kind: 'native', res })));
      tasks.push(gw.archive('manifest', { 'X-SWG-Boot': prevBoot }).then(res => ({ kind: 'native', res })));
      tasks.push(gw.get('/native/cfg/client.cfg', { 'X-SWG-Boot': prevBoot }).then(res => ({ kind: 'native', res })));
      tasks.push(gw.get('/native/cfg/custom.cfg', { 'X-SWG-Boot': prevBoot }).then(res => ({ kind: 'native', res })));
      tasks.push(gw.get('/native/cfg/historical.cfg', { 'X-SWG-Boot': prevBoot }).then(res => ({ kind: 'native', res })));
      tasks.push(gw.archive(prevId, { Range: 'bytes=0-15' }).then(res => ({ kind: 'native', res })));
      if (i === 2) {
        tasks.push(
          Promise.resolve().then(async () => {
            gw.state.folder = targetFolder;
            const res = await gw.setEditionApi(targetEdition);
            return { kind: 'api', res };
          }),
        );
      }
    }

    const responses = await Promise.all(tasks);
    for (const { kind, res } of responses) {
      assert.equal(allowedStatuses.has(res.status), true, `wave ${wave}: unexpected status ${res.status}`);
      const contentType = res.headers.get('content-type') ?? '';
      const raw = contentType.includes('octet-stream')
        ? Buffer.from(await res.arrayBuffer()).toString('latin1')
        : await res.text();
      if (kind === 'native') {
        assertNoHostPathLeak(raw, `wave ${wave}: concurrent /native response`, ws.forbidden);
      }

      // Verify internal consistency of every 200 JSON payload.
      if (res.status === 200 && contentType.includes('application/json') && raw.startsWith('{')) {
        const obj = JSON.parse(raw);
        if (Array.isArray(obj.cfgs) && obj.edition === 'historical') {
          for (const hdCfg of HD_CFG_NAMES) {
            assert.equal(obj.cfgs.includes(hdCfg), false, `wave ${wave}: historical cfgs leaked ${hdCfg}`);
            assert.equal(obj.args.includes(`@${hdCfg}`), false, `wave ${wave}: historical args leaked @${hdCfg}`);
          }
          assert.match(obj.profileNamespace, /^swg-v1-historical-[0-9a-f]{12}$/);
        }
        if (Array.isArray(obj.files) && obj.edition === 'historical') {
          assert.equal(obj.loose, undefined, `wave ${wave}: historical manifest leaked loose`);
          assert.equal(obj.files.some(row => row.name === 'hd_fuzz.tre'), false);
        }
        if (Array.isArray(obj.cfgs) && obj.edition === 'hd') {
          assert.equal(obj.cfgs.includes('historical.cfg'), false, `wave ${wave}: hd cfgs leaked historical.cfg`);
          assert.match(obj.profileNamespace, /^swg-v1-hd-[0-9a-f]{12}$/);
        }
        if (obj.ready === true && obj.bootId) {
          assert.equal(obj.present, 'canvas');
        }
      }
    }

    // Settled post-wave verification: config/status/manifest agree cleanly.
    const settledCfg = await (await gw.get('/native/config.json')).json();
    const settledMan = await (await gw.archive('manifest', { 'X-SWG-Boot': settledCfg.bootId })).json();
    assert.equal(settledCfg.edition, targetEdition);
    assert.equal(settledMan.edition, targetEdition);
    assert.equal(settledCfg.profileNamespace, expectedNamespace(targetFolder, targetEdition));
    if (targetEdition === 'historical') {
      assert.equal(settledMan.loose, undefined);
      assert.equal(settledMan.files.some(row => row.name === 'hd_fuzz.tre'), false);
    } else {
      assert.equal(settledMan.files.some(row => row.name === 'hd_fuzz.tre'), true);
    }

    lastBootId = settledCfg.bootId;
    lastIds = listAllManifestIds(settledMan);
  }
});

test(
  'concurrent currentCatalog() race must not poison historical catalog with HD entries',
  async t => {
    const ws = makeWorkspace(t, { withPins: true, withLoose: true });
    const resolvers = [];
    const route = createNativeApp({
      appDir: ws.appDir,
      present: 'canvas',
      game: { status: () => new Promise(resolve => resolvers.push(resolve)) },
    });

    const invoke = (url, headers = {}) => {
      const lower = { host: '127.0.0.1:41002', 'x-swg-archive': 'range-v1', ...headers };
      const out = { status: 0, body: '' };
      const req = {
        url,
        method: 'GET',
        headers: lower,
        socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1', localPort: 41002 },
      };
      const res = {
        writeHead(status) {
          out.status = status;
        },
        end(chunk = '') {
          out.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
        },
      };
      return route(req, res).then(() => out);
    };

    // p1 enters currentCatalog() and resolves as HD; p2 enters and flips current to historical
    // in the same microtask turn, clearing catalog before p1 resumes to write the shared catalog.
    const p1 = invoke('/native/archive/manifest');
    const p2 = invoke('/native/archive/00000000000000000000000000000000');
    resolvers[0]({ ready: true, folder: ws.folderA, edition: 'hd' });
    resolvers[1]({ ready: true, folder: ws.folderA, edition: 'historical' });
    const [r1] = await Promise.all([p1, p2]);
    assert.equal(r1.status, 409);
    assert.deepEqual(JSON.parse(r1.body), { error: 'selection' });

    // A subsequent historical manifest request (even with a valid historical bootId)
    // must receive historical only, never the poisoned HD catalog.
    let autoMode = true;
    let settledState = { ready: true, folder: ws.folderA, edition: 'historical' };
    let cursor = resolvers.length;
    const pump = async promise => {
      let done = false;
      let result;
      promise.then(r => { result = r; done = true; });
      while (!done) {
        while (resolvers.length > cursor) {
          const fn = resolvers[cursor++];
          if (autoMode) fn(settledState);
        }
        await new Promise(r => setImmediate(r));
      }
      return result;
    };
    const histCfg = JSON.parse((await pump(invoke('/native/config.json'))).body);
    assert.equal(histCfg.edition, 'historical');

    const r3 = await pump(invoke('/native/archive/manifest', { 'x-swg-boot': histCfg.bootId }));
    assert.equal(r3.status, 200);
    const man3 = JSON.parse(r3.body);
    assert.equal(man3.edition, 'historical');
    assert.equal(man3.loose, undefined);
    assert.equal(man3.files.some(row => row.name === 'hd_fuzz.tre'), false);

    // Reverse direction: stale historical must not poison HD.
    autoMode = false;
    const rHistIdx = resolvers.length;
    const p4 = invoke('/native/archive/manifest');
    const p5 = invoke('/native/archive/00000000000000000000000000000000');
    resolvers[rHistIdx]({ ready: true, folder: ws.folderA, edition: 'historical' });
    resolvers[rHistIdx + 1]({ ready: true, folder: ws.folderA, edition: 'hd' });
    const [r4] = await Promise.all([p4, p5]);
    assert.equal(r4.status, 409);
    assert.deepEqual(JSON.parse(r4.body), { error: 'selection' });

    autoMode = true;
    settledState = { ready: true, folder: ws.folderA, edition: 'hd' };
    cursor = resolvers.length;
    const hdCfg = JSON.parse((await pump(invoke('/native/config.json'))).body);
    const r6 = await pump(invoke('/native/archive/manifest', { 'x-swg-boot': hdCfg.bootId }));
    assert.equal(r6.status, 200);
    const man6 = JSON.parse(r6.body);
    assert.equal(man6.edition, 'hd');
    assert.equal(man6.files.some(row => row.name === 'hd_fuzz.tre'), true);

    // Folder switch race: stale folderA must not poison folderB (and IDs must rotate).
    autoMode = false;
    const rFldIdx = resolvers.length;
    const p7 = invoke('/native/archive/manifest');
    const p8 = invoke('/native/archive/00000000000000000000000000000000');
    resolvers[rFldIdx]({ ready: true, folder: ws.folderA, edition: 'hd' });
    resolvers[rFldIdx + 1]({ ready: true, folder: ws.folderB, edition: 'hd' });
    const [r7] = await Promise.all([p7, p8]);
    assert.equal(r7.status, 409);
    assert.deepEqual(JSON.parse(r7.body), { error: 'selection' });

    autoMode = true;
    settledState = { ready: true, folder: ws.folderB, edition: 'hd' };
    cursor = resolvers.length;
    const fldCfg = JSON.parse((await pump(invoke('/native/config.json'))).body);
    assert.equal(fldCfg.profileNamespace, expectedNamespace(ws.folderB, 'hd'));
    const r9 = await pump(invoke('/native/archive/manifest', { 'x-swg-boot': fldCfg.bootId }));
    assert.equal(r9.status, 200);
    const man9 = JSON.parse(r9.body);
    assert.equal(man9.edition, 'hd');
    const idsA = new Set(listAllManifestIds(man6));
    assert.equal(listAllManifestIds(man9).some(id => idsA.has(id)), false);
  },
);

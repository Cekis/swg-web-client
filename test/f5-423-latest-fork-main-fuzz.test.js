import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { release } from '../lib/hd-release.js';
import { LoginError, opcode } from '../lib/login.js';
import { cacheArtwork } from '../lib/native-artwork-store.js';
import { parseReleaseIndex } from '../lib/native-release-artwork.js';
import { parseCharacterMessage, CharacterStateStore } from '../lib/parity/character-messages.js';
import { parseObjControllerMessage, parseControllerPayload, CM_CODES } from '../lib/parity/controller-messages.js';
import { parseEconomyMessage, BazaarSurveyModel } from '../lib/parity/economy-messages.js';
import { parseGalaxyMessage, GalaxyMapTravelModel } from '../lib/parity/galaxy-messages.js';
import { parseHudMessage } from '../lib/parity/hud-messages.js';
import { parseSpaceMessage, SpaceFlightTracker } from '../lib/parity/space-messages.js';
import { parseTradeMessage } from '../lib/parity/trade-messages.js';
import { EnvironmentClock, WorldSpatialIndex } from '../lib/parity/world-tier0.js';
import { checkReleaseArtwork, releaseScenario } from '../tools/check-release-artwork.mjs';

function makeDds(tag) {
  const buf = Buffer.alloc(140);
  buf.write('DDS ', 0, 'latin1');
  buf.writeUInt32LE(124, 4);
  buf.writeUInt32LE(1, 12);
  buf.writeUInt32LE(1, 16);
  buf.writeUInt32LE(32, 76);
  buf[130] = tag & 0xff;
  return buf;
}

const sha256 = data => createHash('sha256').update(data).digest('hex');

function makeOffsetView(bytes, lead = 3, tail = 4) {
  const raw = new Uint8Array(lead + bytes.length + tail);
  raw.set(bytes, lead);
  return raw.subarray(lead, lead + bytes.length);
}

function packetHeader(name, memberCount = 1) {
  const out = new Uint8Array(6);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, memberCount, true);
  dv.setUint32(2, opcode(name), true);
  return out;
}

function withTempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'swg-f5-423-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

test('d759172: request superseded during loadSelection skips blob reads and downloads', async t => {
  const dir = withTempDir(t);
  const data = makeDds(1);
  const entry = { name: 'texture/early_cancel.dds', bytes: data.length, sha256: sha256(data) };
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  t.after(() => gate.resolve());
  let downloadsA = 0;

  const reqA = cacheArtwork(dir, async () => {
    started.resolve();
    await gate.promise;
    return { version: 1, files: [entry] };
  }, async () => {
    downloadsA++;
    return data;
  });

  await started.promise;
  await cacheArtwork(dir, async () => ({ version: 1, files: [] }), async () => {
    throw Error('unexpected download');
  });
  gate.resolve();

  await assert.rejects(reqA, /A newer update was requested/);
  assert.equal(downloadsA, 0);
});

test('d759172: request superseded during download stops queuing remaining files', async t => {
  const dir = withTempDir(t);
  const blobs = Array.from({ length: 8 }, (_, i) => makeDds(i + 1));
  const files = blobs.map((buf, i) => ({
    name: `texture/batch_${i}.dds`, bytes: buf.length, sha256: sha256(buf),
  }));
  const byHash = new Map(files.map((row, i) => [row.sha256, blobs[i]]));
  const gate = Promise.withResolvers();
  const firstBatch = Promise.withResolvers();
  t.after(() => gate.resolve());
  let callsA = 0;

  const reqA = cacheArtwork(dir, async () => ({ version: 1, files }), async row => {
    callsA++;
    if (callsA === 1) {
      firstBatch.resolve();
      await gate.promise;
    }
    return byHash.get(row.sha256);
  });

  await firstBatch.promise;
  await cacheArtwork(dir, async () => ({ version: 1, files: [] }), async () => {
    throw Error('unexpected download');
  });
  gate.resolve();

  await assert.rejects(reqA, /A newer update was requested/);
  // Concurrency is capped at 4; once superseded, workers must not pull items 5..8.
  assert.ok(callsA <= 4, `expected at most 4 started downloads before abort, got ${callsA}`);
});

test('d759172: falsy throw in download aborts worker loop and propagates original value', async t => {
  for (const thrown of [0, '', null, undefined]) {
    const dir = withTempDir(t);
    const blobs = Array.from({ length: 6 }, (_, i) => makeDds(i + 20));
    const files = blobs.map((buf, i) => ({
      name: `texture/falsy_${i}.dds`, bytes: buf.length, sha256: sha256(buf),
    }));
    let calls = 0;
    let caught = Symbol('not-thrown');
    try {
      await cacheArtwork(dir, async () => ({ version: 1, files }), async row => {
        calls++;
        if (calls === 1) throw thrown;
        return blobs.find(b => sha256(b) === row.sha256);
      });
    } catch (error) {
      caught = error;
    }
    assert.strictEqual(caught, thrown);
    assert.ok(calls <= 4, `expected worker loop to stop after falsy throw ${String(thrown)}, got ${calls}`);
  }
});

test('d759172: failed newer request still invalidates older in-flight selection', async t => {
  const dir = withTempDir(t);
  const data = makeDds(42);
  const entry = { name: 'texture/old_slow.dds', bytes: data.length, sha256: sha256(data) };
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  t.after(() => gate.resolve());

  const reqA = cacheArtwork(dir, async () => ({ version: 1, files: [entry] }), async () => {
    started.resolve();
    await gate.promise;
    return data;
  });

  await started.promise;
  await assert.rejects(
    cacheArtwork(dir, async () => { throw Error('offline'); }, async () => { throw Error('offline'); }),
    /offline/,
  );
  gate.resolve();

  await assert.rejects(reqA, /A newer update was requested/);
});

test('d759172: external active.json rewrite during download fails closed', async t => {
  const dir = withTempDir(t);
  const data = makeDds(55);
  const entry = { name: 'texture/race.dds', bytes: data.length, sha256: sha256(data) };
  const storeDir = join(dir, '.swg-artwork');
  await cacheArtwork(dir, async () => ({ version: 1, files: [] }), async () => data);

  await assert.rejects(
    cacheArtwork(dir, async () => ({ version: 1, files: [entry] }), async () => {
      writeFileSync(join(storeDir, 'active.json'), JSON.stringify({ version: 1, files: [] }));
      return data;
    }),
    /A newer update was selected/,
  );
});

test('71fb158 & 4d4bc7d: Theed example and scenario stay strictly within hd-release bounds and reject bad CLI args', async () => {
  const exampleText = readFileSync(new URL('../examples/theed/active.json', import.meta.url), 'utf8');
  const example = JSON.parse(exampleText);
  const { starter, core } = releaseScenario();

  for (const idx of [example, starter, core]) {
    assert.deepEqual(Object.keys(idx).sort(), ['files', 'tag', 'version']);
    assert.equal(idx.version, 2);
    parseReleaseIndex(idx);
    const group = idx.tag === release.starterTag ? release.starter : release.core;
    for (const row of idx.files) {
      assert.deepEqual(Object.keys(row).sort(), ['archive', 'bytes', 'method', 'name', 'offset', 'packed', 'sha256']);
      const pack = group.find(item => item.name === row.archive);
      assert.ok(pack, `missing release archive ${row.archive}`);
      assert.ok(row.offset >= 36 && row.packed >= 1 && row.offset <= pack.bytes - row.packed);
    }
  }

  for (const args of [[], ['--github', '--extra'], ['--bad']]) {
    const run = spawnSync(process.execPath, ['tools/check-release-artwork.mjs', ...args], { encoding: 'utf8' });
    assert.equal(run.status, 2);
  }

  const badResponses = [
    () => new Response(null, { status: 200 }),
    () => new Response(null, { status: 416 }),
    () => new Response(null, { status: 302, headers: { Location: 'https://evil.example.test/a.tre' } }),
    () => new Response(Buffer.alloc(513379), {
      status: 206,
      headers: {
        'Content-Range': 'bytes 44933329-45446707/394439898',
        'Content-Encoding': 'gzip',
      },
    }),
    () => new Response(Buffer.alloc(100), {
      status: 206,
      headers: { 'Content-Range': 'bytes 0-99/394439898' },
    }),
  ];
  for (const reply of badResponses) {
    await assert.rejects(checkReleaseArtwork(async () => reply(), () => {}));
  }
});

test('parity decoders: economy-messages and galaxy-messages accept plain and offset Uint8Array views', () => {
  for (const [label, fn, name] of [
    ['economy unknown', parseEconomyMessage, null],
    ['economy known', parseEconomyMessage, 'BidAuctionResponseMessage'],
    ['galaxy unknown', parseGalaxyMessage, null],
    ['galaxy known', parseGalaxyMessage, 'PlanetTravelPointListResponse'],
  ]) {
    const raw = name ? packetHeader(name) : new Uint8Array(6);
    for (const input of [raw, makeOffsetView(raw)]) {
      if (name === null) {
        const result = fn(input);
        assert.ok(result === undefined || result === null, `${label} expected unknown result`);
      } else {
        assert.throws(() => fn(input), error => {
          assert.ok(error instanceof LoginError, `${label} threw ${error.constructor.name}: ${error.message}`);
          assert.equal(error.code, 'protocol');
          return true;
        });
      }
    }
  }
});

test('parity decoders: deterministic fuzzing across all 7 Wave-1 modules rejects malformed inputs with LoginError only', () => {
  let seed = 0x5f3759df;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const codes = Object.values(CM_CODES);

  const cases = [
    [parseCharacterMessage, ['CharacterSheetResponseMessage', 'FactionResponseMessage', 'PlayerMoneyResponse']],
    [parseEconomyMessage, ['AuctionQueryResponseMessage', 'SurveyMessage', 'IsVendorOwnerResponseMessage']],
    [parseGalaxyMessage, ['PlanetTravelPointListResponse', 'MapLocationsMessage', 'SetWaypointsMessage']],
    [parseHudMessage, ['UpdatePostureMessage', 'ConGenericMessage', 'ExecuteConsoleCommand']],
    [parseSpaceMessage, ['ShipUpdateTransformMessage', 'CreateMissileMessage', 'DestroyShipMessage']],
    [parseTradeMessage, ['AcceptTransactionMessage', 'GiveMoneyMessage', 'ConsentRequestMessage']],
  ];

  for (const [fn, names] of cases) {
    for (let i = 0; i < 250; i++) {
      const len = rand() % 72;
      const buf = new Uint8Array(len);
      for (let j = 0; j < len; j++) buf[j] = rand() & 0xff;
      if (len >= 6 && (rand() & 1)) {
        const dv = new DataView(buf.buffer);
        dv.setUint16(0, rand() % 5, true);
        dv.setUint32(2, opcode(names[rand() % names.length]), true);
      }
      const input = (i & 1) ? makeOffsetView(buf) : Buffer.from(buf);
      try { fn(input); } catch (error) {
        assert.ok(error instanceof LoginError, `unexpected ${error.constructor.name}: ${error.message}`);
      }
    }
    for (const bad of [null, undefined, 'x', 42, {}, [], new ArrayBuffer(8)]) {
      assert.throws(() => fn(bad), LoginError);
    }
  }

  for (let i = 0; i < 250; i++) {
    const len = rand() % 72;
    const buf = new Uint8Array(len);
    for (let j = 0; j < len; j++) buf[j] = rand() & 0xff;
    if (len >= 18 && (rand() & 1)) {
      const dv = new DataView(buf.buffer);
      dv.setUint16(0, 5, true);
      dv.setUint32(2, opcode('ObjControllerMessage'), true);
      dv.setUint32(6, rand() % 4, true);
      dv.setUint32(10, codes[rand() % codes.length], true);
    }
    try { parseObjControllerMessage((i & 1) ? makeOffsetView(buf) : Buffer.from(buf)); } catch (error) {
      assert.ok(error instanceof LoginError, `controller unexpected ${error.constructor.name}: ${error.message}`);
    }
  }

  for (const bad of ['__proto__', 'constructor', 'prototype', 'toString', NaN, Infinity]) {
    assert.throws(() => parseControllerPayload(bad, Buffer.alloc(0)), LoginError);
  }
  assert.equal(parseControllerPayload(-1, Buffer.alloc(0)).decoded, false);
});

test('parity models: prototype keys and boundary limits fail safely without Object.prototype pollution', () => {
  const before = Object.getOwnPropertyNames(Object.prototype).join(',');
  const protoKeys = ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty'];
  const galaxy = new GalaxyMapTravelModel();
  const bazaar = new BazaarSurveyModel();
  const chars = new CharacterStateStore();
  const space = new SpaceFlightTracker({ maxLightningEvents: 2 });

  for (const key of protoKeys) {
    galaxy.apply({
      type: 'PlanetTravelPointListResponse',
      planetName: key,
      travelPointNameList: [key],
      travelPointPointList: [{ x: 0, y: 0, z: 0 }],
      travelPointCostList: [0],
      travelPointInterplanetaryList: [false],
    });
    bazaar.apply({
      type: 'SurveyMessage',
      data: [{ x: 0, y: 0, z: 0, efficiency: 0.5 }],
    });
    chars.apply({
      type: 'CharacterNameChanged',
      clusterName: key,
      characterId: key,
      newName: key,
    });
    space.apply({
      type: 'CreateNebulaLightningMessage',
      lightningId: key, nebulaId: 1, syncStampStart: 0, syncStampEnd: 1,
      endpoint0: { x: 0, y: 0, z: 0 }, endpoint1: { x: 1, y: 1, z: 1 },
    });
  }

  assert.equal(Object.getOwnPropertyNames(Object.prototype).join(','), before);
  assert.equal(space.snapshot().lightningEvents.length, 2);
  assert.throws(() => new WorldSpatialIndex({ maxNodes: 0 }), /positive integer/);
  assert.throws(() => new EnvironmentClock().advance(NaN), /finite/);
});

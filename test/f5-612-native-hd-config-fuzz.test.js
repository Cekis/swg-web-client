import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { isOrmSheet, openLibrary, selection, verifyArchive } from '../lib/hd-library.js';
import { release } from '../lib/hd-release.js';
import { artworkReader, checkArtwork, parseArtwork } from '../lib/native-artwork.js';
import { ENVIRONMENT_TAIL, environmentPreset, environmentProfiles } from '../lib/native-environment.js';
import { historicalFiles } from '../lib/native-historical.js';
import { parseReleaseIndex, readBody, readReleaseMember } from '../lib/native-release-artwork.js';

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeTempDir(t, prefix = 'f5-612-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function u32(...values) {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => b.writeUInt32LE(v >>> 0, i * 4));
  return b;
}

function makeDds(width = 4, height = 4, extra = 8) {
  const b = Buffer.alloc(128 + extra);
  b.write('DDS ');
  b.writeUInt32LE(124, 4);
  b.writeUInt32LE(height, 12);
  b.writeUInt32LE(width, 16);
  b.writeUInt32LE(32, 76);
  return b;
}

function makeMsh(size = 48) {
  const b = Buffer.alloc(size);
  b.write('FORM');
  b.writeUInt32BE(size - 8, 4);
  b.write('MESH', 8);
  return b;
}

function makeTre(name, payload, { trailing = Buffer.alloc(0), method = 2 } = {}) {
  const body = method === 2 ? Buffer.concat([deflateSync(payload), trailing]) : payload;
  const fname = Buffer.from(name + '\0');
  const table = u32(0, payload.length, 36, method, method === 2 ? body.length : 0, 0);
  return Buffer.concat([
    Buffer.from('EERT5000'),
    u32(1, 36 + body.length, 0, table.length, 0, fname.length, fname.length),
    body,
    table,
    fname,
  ]);
}

function setupHdFixture(t, entries = { name: 'texture/panel.dds', payload: makeDds() }, opts = {}) {
  const base = makeTempDir(t, 'f5-612-hd-');
  const libDir = join(base, 'lib');
  mkdirSync(libDir);
  const treBytes = makeTre(entries.name, entries.payload, opts);
  const archiveName = 'akilleez_hd_web_starter.tre';
  const trePath = join(libDir, archiveName);
  writeFileSync(trePath, treBytes);
  const row = { name: archiveName, bytes: treBytes.length, files: 1, sha256: sha(treBytes) };
  const catalog = { tag: 'f5-612', starterTag: 'f5-612-starter', starter: [row] };
  const identity = verifyArchive(trePath, row);
  const receiptPath = join(libDir, 'receipt.json');
  writeFileSync(
    receiptPath,
    JSON.stringify({
      version: 1,
      tier: 'starter',
      root: libDir,
      stamps: [identity],
      id: selection('starter', catalog).id,
    }),
  );
  return { base, libDir, trePath, receiptPath, row, catalog };
}

test('F5-612: readBody rejects non-Uint8Array views and swallows cancel errors on invalid headers', async () => {
  const badChunks = [
    ['Uint16Array', new Uint16Array([0x1234, 0x5678])],
    ['Int32Array', new Int32Array([0x12345678])],
    ['Float32Array', new Float32Array([1.5])],
    ['DataView', new DataView(new Uint8Array([0xde, 0xad, 0xbe, 0xef]).buffer)],
    ['Uint8ClampedArray', new Uint8ClampedArray([1, 2, 3, 4])],
  ];
  for (const [label, chunk] of badChunks) {
    let cancelled = false;
    const resp = {
      redirected: false,
      headers: new Headers({ 'content-length': String(chunk.byteLength) }),
      body: {
        async cancel() {
          cancelled = true;
        },
        async *[Symbol.asyncIterator]() {
          yield chunk;
        },
      },
    };
    await assert.rejects(() => readBody(resp, 64), /Invalid artwork release index or member/, label);
    assert.equal(cancelled, true, `${label} stream must be cancelled`);
  }

  // Invalid header with throwing cancel() must still surface Unexpected artwork response.
  const badHeaderResp = {
    redirected: true,
    headers: new Headers(),
    body: {
      async cancel() {
        throw Error('cancel-failure');
      },
    },
  };
  await assert.rejects(() => readBody(badHeaderResp, 64), /Unexpected artwork response/);

  // Valid Buffer slice and Uint8Array slice with non-zero byteOffset still succeed.
  const backing = Buffer.from('XXXXpayloadYYYY');
  const slice = new Uint8Array(backing.buffer, backing.byteOffset + 4, 7);
  const ok = await readBody(
    {
      redirected: false,
      headers: new Headers({ 'content-length': '7' }),
      body: {
        async cancel() {},
        async *[Symbol.asyncIterator]() {
          yield slice;
        },
      },
    },
    32,
  );
  assert.equal(ok.toString(), 'payload');
});

test('F5-612: readReleaseMember rejects tampered URL, method, digest, and non-finite ranges before hop 0', async () => {
  const payload = makeDds();
  const baseRange = {
    url: 'https://github.com/Akilleez-QA/swg-web-client/releases/download/' + release.starterTag + '/' + release.starter[0].name,
    total: 1000,
    offset: 36,
    packed: payload.length,
    method: 0,
    bytes: payload.length,
    sha256: sha(payload),
  };
  const mutations = [
    { url: 'http://evil.example.test/archive.tre' },
    { url: 'https://evil.example.test/archive.tre' },
    { url: 'https://user:' + 'pass@' + 'github.com/x' },
    { url: 'https://github.com:8443/x' },
    { url: 'https://github.com/x#frag' },
    { method: 99 },
    { method: '0' },
    { method: 0, packed: payload.length - 1 },
    { offset: NaN },
    { offset: 35 },
    { offset: 999 },
    { packed: 0 },
    { packed: Infinity },
    { packed: 4194305 },
    { bytes: 0 },
    { bytes: 4194305 },
    { total: NaN },
    { sha256: 'A'.repeat(64) },
    { sha256: 'short' },
  ];
  for (const patch of mutations) {
    let calls = 0;
    await assert.rejects(
      () =>
        readReleaseMember(async () => {
          calls++;
          return new Response(payload, { status: 206 });
        }, { ...baseRange, ...patch }),
      /Invalid artwork release index or member/,
    );
    assert.equal(calls, 0, `must reject before issuing request for ${JSON.stringify(patch)}`);
  }

  // Deterministic fuzz over parseReleaseIndex with extra/prototype/non-finite fields.
  const rng = mulberry32(0x6120001);
  const badNums = [-1, 0, 1.5, NaN, Infinity, -Infinity, '36', null, undefined];
  for (let i = 0; i < 60; i++) {
    const field = ['offset', 'packed', 'bytes', 'method'][Math.floor(rng() * 4)];
    const val = badNums[Math.floor(rng() * badNums.length)];
    assert.throws(() =>
      parseReleaseIndex({
        version: 2,
        tag: release.starterTag,
        files: [
          {
            name: 'texture/a.dds',
            bytes: payload.length,
            sha256: sha(payload),
            archive: release.starter[0].name,
            offset: 36,
            packed: payload.length,
            method: 0,
            [field]: val,
          },
        ],
      }),
    );
  }
});

test('F5-612: historicalFiles blocks non-finite/newline priority injection and slash-prefixed section headers', () => {
  const badPriorities = [
    undefined,
    NaN,
    Infinity,
    -Infinity,
    -1,
    1.5,
    '0',
    '0\n[NextGen/Renderer]\nanisotropyLevel=16',
    Number.MAX_SAFE_INTEGER + 1,
  ];
  for (const priority of badPriorities) {
    assert.throws(
      () => historicalFiles(new Map(), [{ role: 'stock', name: 'sku0_client.toc', priority }]),
      /Invalid stock priority/,
      `must reject priority=${String(priority)}`,
    );
  }

  // Slash-prefixed headers inside [SharedFile] must end the [SharedFile] context.
  const pins = [{ role: 'stock', name: 'extra.tre', priority: 3 }];
  const slashSwitch = new Map([
    [
      'client.cfg',
      Buffer.from('[SharedFile]\n// [ClientGame]\nsearchTree_02_3=extra.tre\n', 'latin1'),
    ],
  ]);
  assert.throws(() => historicalFiles(slashSwitch, pins), /No stock SKU mapping/);

  const slashBomSwitch = new Map([
    [
      'client.cfg',
      Buffer.from('\xef\xbb\xbf[SharedFile]\r\n\xef\xbb\xbf// \xef\xbb\xbf[ClientGame]\r\nsearchTree_02_3=extra.tre\r\n', 'latin1'),
    ],
  ]);
  assert.throws(() => historicalFiles(slashBomSwitch, pins), /No stock SKU mapping/);

  // Deterministic BOM / ZWSP / CRLF fuzz on custom.cfg and options.cfg.
  const rng = mulberry32(0x6120002);
  const prefixes = ['', '\xef\xbb\xbf', '\xef\xbb\xbf\xef\xbb\xbf', '\xe2\x80\x8b', '  \t'];
  const eols = ['\n', '\r\n', '\r'];
  const stockPins = [{ role: 'stock', name: 'sku0_client.toc', priority: 0 }];
  for (let i = 0; i < 80; i++) {
    const p1 = prefixes[Math.floor(rng() * prefixes.length)];
    const p2 = prefixes[Math.floor(rng() * prefixes.length)];
    const eol = eols[Math.floor(rng() * eols.length)];
    const custom = Buffer.from(`${p1}[ClientGraphics]${eol}${p2}screenWidth=1920${eol}`, 'latin1');
    const options = Buffer.from(`${p1}[NextGen]${eol}${p2}anisotropyLevel=16${eol}[ClientGraphics]${eol}screenWidth=800${eol}`, 'latin1');
    const out = historicalFiles(
      new Map([
        ['custom.cfg', custom],
        ['options.cfg', options],
      ]),
      stockPins,
    );
    const histText = out.get('historical.cfg').toString('latin1');
    const optText = out.get('options.cfg').toString('latin1');
    assert.equal(/NextGen|anisotropyLevel/i.test(histText), false);
    if (!p1.includes('\xe2\x80\x8b')) {
      assert.equal(/NextGen|anisotropyLevel/i.test(optText), false);
    }
    if (p1.includes('\xe2\x80\x8b') || p2.includes('\xe2\x80\x8b')) {
      assert.equal(histText.includes('screenWidth='), false);
    } else {
      assert.match(histText, /screenWidth=1920\n/);
      assert.equal(optText.includes('screenWidth=800'), false);
    }
  }
});

test('F5-612: hd-library blocks symlinked receipt parent, hardlinks in check(), prototype pollution, and trailing zlib bytes', (t) => {
  // 1. Prototype pollution must not inject archive groups or aliases in selection().
  const validRow = { name: 'akilleez_hd_web_starter.tre', bytes: 100, files: 1, sha256: 'a'.repeat(64) };
  Object.defineProperty(Object.prototype, 'core', {
    value: [validRow],
    configurable: true,
    writable: true,
  });
  Object.defineProperty(Object.prototype, 'aliases', {
    value: { models: { 'shader/evil.sht': { path: 'shader/x.sht', sha256: '0'.repeat(64) } } },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(Object.prototype, 'models', {
    value: { 'shader/evil2.sht': { path: 'shader/y.sht', sha256: '0'.repeat(64) } },
    configurable: true,
    writable: true,
  });
  try {
    assert.throws(() => selection('core', { tag: 't' }), /HD library changed or incomplete/);
    const clean = selection('core', { tag: 't', core: [validRow], aliases: {} });
    assert.deepEqual(clean.aliases, {});
  } finally {
    delete Object.prototype.core;
    delete Object.prototype.aliases;
    delete Object.prototype.models;
  }

  // 2. Trailing garbage after compressed TRE member must be rejected on read().
  const dirty = setupHdFixture(t, undefined, { trailing: Buffer.from('TRAILING_BYTES') });
  const dirtyLib = openLibrary(dirty.receiptPath, dirty.catalog);
  assert.throws(() => dirtyLib.read('texture/panel.dds'), /HD library changed or incomplete/);

  // 3. Symlinked parent directory of receipt.json must be rejected by openLibrary().
  const good = setupHdFixture(t);
  const linkDir = join(good.base, 'link-lib');
  try {
    symlinkSync(good.libDir, linkDir);
  } catch (e) {
    if (e.code === 'EPERM') return t.skip('Symlinks unavailable');
    throw e;
  }
  assert.throws(() => openLibrary(join(linkDir, 'receipt.json'), good.catalog), /HD library changed or incomplete/);

  // 4. Hardlinking the receipt or swapping root parent must fail check().
  const lib = openLibrary(good.receiptPath, good.catalog);
  assert.equal(lib.check(), undefined);
  const hlReceipt = join(good.base, 'receipt-hardlink.json');
  linkSync(good.receiptPath, hlReceipt);
  assert.deepEqual(lib.check(), { issue: 'invalidRemaster' });
  rmSync(hlReceipt);

  const lib2 = openLibrary(good.receiptPath, good.catalog);
  assert.equal(lib2.check(), undefined);
  const realMoved = join(good.base, 'real-moved');
  renameSync(good.libDir, realMoved);
  symlinkSync(realMoved, good.libDir);
  assert.deepEqual(lib2.check(), { issue: 'invalidRemaster' });

  // 5. isOrmSheet rejects non-Buffer and malformed headers safely.
  assert.equal(isOrmSheet(new Uint8Array(200)), false);
  assert.equal(isOrmSheet(makeDds(4, 4, 32)), false);
});

test('F5-612: artworkReader skips remote feed for non-HD editions and handles concurrent/symlink/BOM/proto cases', async (t) => {
  const dir = makeTempDir(t, 'f5-612-art-');
  let feedCalls = 0;
  const nonHdReader = artworkReader(
    dir,
    { edition: 'historical', manifest: Buffer.from('{"loose":[]}'), lookup: new Map() },
    {
      identity: (s) => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`,
      readAt: async () => Buffer.alloc(0),
      validateLoose: () => {},
      feed: async () => {
        feedCalls++;
        return { directory: dir, status: 'current' };
      },
    },
  );
  const nonHdResult = await nonHdReader();
  assert.equal(feedCalls, 0);
  assert.equal(nonHdResult.status, 'offline');
  assert.equal(nonHdResult.count, 0);

  // Concurrent local artworkReader calls share a single in-flight verification and commit atomically.
  const store = join(dir, '.swg-artwork');
  const blobs = join(store, 'blobs');
  mkdirSync(blobs, { recursive: true });
  const msh = makeMsh(48);
  const digest = sha(msh);
  writeFileSync(join(blobs, digest), msh);
  writeFileSync(
    join(store, 'active.json'),
    JSON.stringify({ version: 1, files: [{ name: 'appearance/mesh/a.msh', bytes: msh.length, sha256: digest }] }),
  );
  let blobReads = 0;
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const lookup = new Map();
  const hdReader = artworkReader(
    dir,
    { edition: 'hd', manifest: Buffer.from('{"loose":[]}'), lookup },
    {
      identity: (s) => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`,
      readAt: async (rec) => {
        if (rec.path.endsWith(digest)) {
          blobReads++;
          await gate;
        }
        return readFileSync(rec.path);
      },
      validateLoose: () => {},
    },
  );
  const p1 = hdReader();
  const p2 = hdReader();
  release();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(blobReads, 1);
  assert.equal(r1.count, 1);
  assert.equal(r1.manifest.equals(r2.manifest), true);
  assert.equal(lookup.size, 1);

  // parseArtwork & checkArtwork reject BOM, ZWSP, __proto__, and non-Buffer inputs.
  for (const bad of [
    '\ufeff{"version":1,"files":[]}',
    '\u200b{"version":1,"files":[]}',
    '{"version":1,"files":[],"__proto__":{"p":1}}',
    '{"version":1,"files":[{"name":"texture/a.dds","bytes":136,"sha256":"' + 'a'.repeat(64) + '","__proto__":{"p":1}}]}',
  ]) {
    assert.throws(() => parseArtwork(bad));
  }
  assert.equal(({}).p, undefined);
  assert.throws(() => checkArtwork('appearance/a.msh', new Uint8Array(msh)));
});

test('F5-612: environmentPreset and environmentProfiles remain linear and fail closed on adversarial tails', () => {
  const terrainMarkers = [
    'ClientTerrain', 'distanceFogPercent', 'outdoorSkyFillPercent', 'outdoorKeySeparationPercent',
    'materialRepeat', 'keepMaterialVariants', 'terrainFanNormals', 'cloudHorizon', 'terrainHexBlend',
    'terrainLandscape', 'terrainFlightResponse', 'terrainReliefFilter', 'terrainDetailContinuity',
    'terrainPreserveVariance', 'NextGen/Renderer', 'anisotropyLevel',
    'NextGen/Materials', 'groundIrradiance', 'groundFilter', 'groundFilterMode',
  ];
  const materialMarkers = [
    'remasterBump', 'remasterBrdf', 'remasterLighting', 'sceneRadiance',
    'farProgramLighting', 'leafTransmission', 'leafContinuity', 'surfaceResponse',
    'canopyLighting', 'leafProjectedLobe', 'stockMaterialFeatures', 'mipRoughness',
    'surfaceMaskFiltering', 'masonryIrradiance', 'masonryFilter', 'masonryInteriors',
    'windowIrradiance', 'signedMasonrySky', 'masonryRelief', 'masonryLedgeGuard',
    'masonryDistrictTrim', 'masonryDistricts', 'lampEmissionShoulder',
  ];

  // Adversarial 4 MiB tail filled with repeating decoy shader prefixes.
  const prefix = Buffer.from([...terrainMarkers, ...materialMarkers, ''].join('\0'));
  const decoys = Buffer.from('vec2 tileOffset(d)\0float surfaceRoughness(d)\0'.repeat(90000));
  const tail = Buffer.concat([prefix, decoys]).subarray(0, ENVIRONMENT_TAIL);
  const t0 = performance.now();
  const res = environmentProfiles(tail);
  const elapsedMs = performance.now() - t0;
  assert.deepEqual(res, { terrain: null, materials: null });
  assert.ok(elapsedMs < 500, `environmentProfiles took ${elapsedMs.toFixed(1)} ms`);

  // Tail over ENVIRONMENT_TAIL must fail closed even when all markers exist.
  const over = Buffer.alloc(ENVIRONMENT_TAIL + 1, 0);
  prefix.copy(over, 0);
  assert.equal(environmentPreset(over), null);
  assert.deepEqual(environmentProfiles(over), { terrain: null, materials: null });

  // Non-Buffer Uint8Array view must fail closed.
  assert.equal(environmentPreset(new Uint8Array(tail)), null);
});

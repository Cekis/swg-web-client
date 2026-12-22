import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  closeSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { evaluatePresentation } from '../tools/check-native-presentation.mjs';
import { openLibrary, selection, verifyArchive } from '../lib/hd-library.js';
import { release } from '../lib/hd-release.js';
import { createArtworkFeed } from '../lib/native-artwork-feed.js';
import { artworkReader, parseArtwork, parseUniqueJson } from '../lib/native-artwork.js';
import { readBody, readReleaseMember } from '../lib/native-release-artwork.js';

const tool = fileURLToPath(new URL('../tools/check-native-presentation.mjs', import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');

function makeTemp(t, prefix = 'f5-625-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function invoke(input, args = []) {
  return spawnSync(process.execPath, [tool, ...args], {
    input,
    encoding: 'utf8',
    timeout: 10_000,
  });
}

function sample(ms, shown, change) {
  return [ms, {
    id: 2, active: true, shown, failed: 0, width: 3840, height: 2160,
    displayMs: 123, ...change,
  }];
}

const active = () => [sample(0, 208), sample(5000, 217), sample(10_000, 222), sample(15_000, 230)];

function makeDds(tint = 1) {
  const b = Buffer.alloc(136);
  b.write('DDS ');
  b.writeUInt32LE(124, 4);
  b.writeUInt32LE(4, 12);
  b.writeUInt32LE(4, 16);
  b.writeUInt32LE(32, 76);
  b.writeUInt32LE(tint, 128);
  return b;
}

function u32le(...vals) {
  const b = Buffer.alloc(4 * vals.length);
  vals.forEach((v, i) => b.writeUInt32LE(v >>> 0, 4 * i));
  return b;
}

function makeTree(entries) {
  const packed = [], rows = [], names = [];
  let offset = 36, pos = 0;
  for (const [name, bytes, method = 2, trailing = Buffer.alloc(0)] of entries) {
    const data = method === 2 ? Buffer.concat([deflateSync(bytes), trailing]) : bytes;
    const key = Buffer.from(name + '\0');
    packed.push(data);
    names.push(key);
    rows.push(u32le(0, bytes.length, offset, method, method ? data.length : 0, pos));
    offset += data.length;
    pos += key.length;
  }
  return Buffer.concat([
    Buffer.from('EERT5000'),
    u32le(rows.length, offset, 0, rows.length * 24, 0, pos, pos),
    ...packed, ...rows, ...names,
  ]);
}

function makeLibraryFixture(t, entries = [['texture/panel.dds', makeDds()]]) {
  const root = makeTemp(t, 'f5-625-lib-');
  const data = makeTree(entries);
  const row = {
    name: 'akilleez_hd_web_starter.tre',
    files: entries.length,
    bytes: data.length,
    sha256: sha(data),
  };
  const catalog = { tag: 'f5-625', starterTag: 'f5-625-starter', starter: [row], aliases: { starter: {} } };
  const pack = join(root, row.name);
  writeFileSync(pack, data);
  const receiptPath = join(root, 'receipt.json');
  const receipt = {
    version: 1,
    tier: 'starter',
    root,
    stamps: [verifyArchive(pack, row)],
    id: selection('starter', catalog).id,
  };
  writeFileSync(receiptPath, JSON.stringify(receipt));
  return { root, pack, receiptPath, receipt, catalog, row };
}

test('F5-625: check-native-presentation rejects CLI arguments without echoing paths or secrets', () => {
  for (const args of [['--help'], ['--limit', '999999'], ['secret-token-arg'], ['-']]) {
    const res = invoke(JSON.stringify(active()), args);
    assert.equal(res.status, 2, `expected exit 2 for args ${JSON.stringify(args)}`);
    assert.equal(res.stdout, '');
    assert.doesNotMatch(res.stderr, /secret-token-arg|--limit|--help/);
  }
});

test('F5-625: check-native-presentation rejects duplicate JSON keys, invalid UTF-8, BOM, and oversized files', (t) => {
  // Duplicate keys (plain and Unicode-escaped) must not mask failed/shown/id tampering.
  const dupPayloads = [
    '[[0,{"id":2,"active":true,"shown":10,"failed":1,"failed":0,"width":800,"height":600,"displayMs":100}],' +
      '[5000,{"id":2,"active":true,"shown":11,"failed":0,"width":800,"height":600,"displayMs":101}],' +
      '[10000,{"id":2,"active":true,"shown":12,"failed":0,"width":800,"height":600,"displayMs":102}],' +
      '[15000,{"id":2,"active":true,"shown":13,"failed":0,"width":800,"height":600,"displayMs":103}]]',
    '[[0,{"id":2,"active":true,"shown":10,"\\u0066ailed":1,"failed":0,"width":800,"height":600,"displayMs":100}]]',
    '[[0,{"id":2,"id":3,"active":true,"shown":10,"failed":0,"width":800,"height":600,"displayMs":100}]]',
  ];
  for (const body of dupPayloads) {
    const res = invoke(body);
    assert.equal(res.status, 2);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, /Expected a JSON array/);
  }

  // Invalid UTF-8 bytes and leading UTF-8 BOM must fail with exit 2.
  const invalidUtf8 = spawnSync(process.execPath, [tool], {
    input: Buffer.from([0x5b, 0xff, 0x5d]),
    timeout: 10_000,
  });
  assert.equal(invalidUtf8.status, 2);
  assert.equal(invalidUtf8.stdout.length, 0);

  const bom = spawnSync(process.execPath, [tool], {
    input: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(JSON.stringify(active()))]),
    timeout: 10_000,
  });
  assert.equal(bom.status, 2);

  // Oversized regular file on stdin fast-fails via fstat without echoing contents.
  const dir = makeTemp(t, 'f5-625-big-');
  const bigPath = join(dir, 'big.json');
  writeFileSync(bigPath, ' '.repeat(2 ** 20 + 1));
  const fd = openSync(bigPath, 'r');
  try {
    const res = spawnSync(process.execPath, [tool], {
      stdio: [fd, 'pipe', 'pipe'],
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(res.status, 2);
    assert.equal(res.stdout, '');
  } finally {
    closeSync(fd);
  }

  // Deeply nested JSON bomb within 1 MiB exits cleanly without crashing or hanging.
  const depth = 100_000;
  const bomb = invoke('['.repeat(depth) + ']'.repeat(depth));
  assert.equal(bomb.status, 2);
  assert.equal(bomb.stdout, '');
  assert.match(bomb.stderr, /Expected a JSON array/);
});

test('F5-625: evaluatePresentation normalizes -0, rejects pre-epoch ISO dates, and ignores Array.prototype pollution', () => {
  // -0 timestamp normalizes to +0.
  const rows = active();
  rows[0][0] = -0;
  const res = evaluatePresentation(rows);
  assert.equal(res.ok, true);
  assert.equal(Object.is(res.durationMs, 15_000), true);

  // Pre-epoch ISO strings are rejected consistently with negative numeric timestamps.
  assert.equal(evaluatePresentation([sample('1969-12-31T23:59:59.999Z', 1)]).reason, 'time');
  assert.equal(evaluatePresentation([sample('0000-01-01T00:00:00.000Z', 1)]).reason, 'time');

  // Sparse arrays and inherited Array.prototype indices must not pass.
  const prev0 = Object.getOwnPropertyDescriptor(Array.prototype, '0');
  Object.defineProperty(Array.prototype, '0', {
    value: sample(0, 208),
    configurable: true,
    writable: true,
  });
  try {
    const sparse = new Array(4);
    sparse[1] = sample(5000, 217);
    sparse[2] = sample(10_000, 222);
    sparse[3] = sample(15_000, 230);
    assert.equal(evaluatePresentation(sparse).reason, 'shape');

    const sparseRow = [new Array(2)];
    sparseRow[0][1] = sample(0, 208)[1];
    assert.equal(evaluatePresentation(sparseRow).reason, 'shape');
  } finally {
    if (prev0) Object.defineProperty(Array.prototype, '0', prev0);
    else delete Array.prototype[0];
  }
});

test('F5-625: rebased F5-529 + F5-612 preserves parseUniqueJson, getReader abort, Uint8Array-only readBody, and URL/range guards', async (t) => {
  // parseUniqueJson iterative duplicate detection
  assert.deepEqual(parseUniqueJson('{"a":1,"b":{"a":2}}'), { a: 1, b: { a: 2 } });
  assert.throws(() => parseUniqueJson('{"a":1,"\\u0061":2}'), /Invalid native artwork update/);
  assert.throws(() => parseArtwork('{"version":1,"version":1,"files":[]}'), /Invalid native artwork update/);

  // readBody rejects non-Uint8Array views (F5-612 fail-closed policy preserved) and cancels stream.
  for (const chunk of [
    new Uint16Array([0x1234, 0x5678]),
    new DataView(new Uint8Array([1, 2, 3, 4]).buffer),
    new Uint8ClampedArray([1, 2, 3, 4]),
  ]) {
    let cancelled = false;
    await assert.rejects(() => readBody({
      redirected: false,
      headers: new Headers({ 'content-length': String(chunk.byteLength) }),
      body: {
        async cancel() { cancelled = true; },
        async *[Symbol.asyncIterator]() { yield chunk; },
      },
    }, 32), /Invalid artwork release index or member/);
    assert.equal(cancelled, true);
  }

  // readBody mid-read abort cancels stalled ReadableStream via getReader() (F5-529 preserved).
  const midAc = new AbortController();
  let midCancelled = 0;
  const stalled = new ReadableStream({
    pull() { return new Promise(() => {}); },
    cancel() { midCancelled++; },
  });
  const pending = readBody(new Response(stalled, { status: 200 }), 1024, midAc.signal);
  setTimeout(() => midAc.abort(new DOMException('timeout', 'AbortError')), 15);
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(midCancelled, 1);

  // readReleaseMember enforces both F5-612 hop-0 hostname/port and F5-529 non-object/hash/redirect guards.
  const d = makeDds(11);
  const baseRange = {
    url: 'https://github.com/Akilleez-QA/swg-web-client/releases/download/' + release.starterTag + '/' + release.starter[0].name,
    total: 1000,
    offset: 36,
    packed: d.length,
    method: 0,
    bytes: d.length,
    sha256: sha(d),
  };
  for (const bad of [
    null,
    { ...baseRange, url: 'https://other.example.test/x' },
    { ...baseRange, url: 'https://github.com:8443/x' },
    { ...baseRange, url: 'https://github.com/x#frag' },
    { ...baseRange, method: 99 },
    { ...baseRange, offset: NaN },
  ]) {
    await assert.rejects(
      () => readReleaseMember(async () => { throw Error('must not request'); }, bad),
      /Invalid artwork release index or member/,
    );
  }

  // createArtworkFeed rejects v2 duplicate keys and aborts sibling downloads on failure (F5-529).
  const dir = makeTemp(t, 'f5-625-feed-');
  const f1 = { name: 'texture/a.dds', bytes: d.length, sha256: sha(d) };
  const d2 = makeDds(12);
  const f2 = { name: 'texture/b.dds', bytes: d2.length, sha256: sha(d2) };
  let siblingAborted = false;
  const update = createArtworkFeed(dir, 'https://feed.example.test/', async (url, opts) => {
    if (url.pathname.endsWith('/active.json')) return Response.json({ version: 1, files: [f1, f2] });
    if (url.pathname.endsWith(f1.sha256)) return new Response(null, { status: 500 });
    return new Promise((_, reject) => {
      if (opts.signal?.aborted) { siblingAborted = true; reject(opts.signal.reason); return; }
      opts.signal?.addEventListener('abort', () => {
        siblingAborted = true;
        reject(opts.signal.reason);
      }, { once: true });
    });
  });
  assert.equal((await update(() => {})).status, 'offline');
  assert.equal(siblingAborted, true);

  // artworkReader still skips feed on non-HD editions (F5-612) and sanitizes fs errors (F5-529).
  let feedCalls = 0;
  const nonHd = artworkReader(dir, { edition: 'historical', manifest: Buffer.from('{"loose":[]}'), lookup: new Map() }, {
    identity: s => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`,
    readAt: async () => Buffer.alloc(0),
    validateLoose: () => {},
    feed: async () => { feedCalls++; return { directory: dir, status: 'current' }; },
  });
  assert.equal((await nonHd()).status, 'offline');
  assert.equal(feedCalls, 0);
});

test('F5-625: rebased hd-library combines exact/unique receipts, error sanitization, trailing zlib check, and symlink/hardlink checks', (t) => {
  // Trailing compressed bytes rejected (F5-612).
  const trailing = makeLibraryFixture(t, [['texture/panel.dds', makeDds(), 2, Buffer.from('EXTRA')]]);
  const tLib = openLibrary(trailing.receiptPath, trailing.catalog);
  assert.throws(() => tLib.read('texture/panel.dds'), /HD library changed or incomplete/);

  // Duplicate keys and extra keys rejected (F5-529).
  const good = makeLibraryFixture(t);
  const { version, tier, root, id, stamps } = good.receipt;
  for (const body of [
    `{"version":${version},"tier":"${tier}","id":"${id}","root":${JSON.stringify(root)},"root":${JSON.stringify(root)},"stamps":${JSON.stringify(stamps)}}`,
    `{"version":${version},"tier":"${tier}","id":"${id}","root":${JSON.stringify(root)},"stamps":${JSON.stringify(stamps)},"extra":1}`,
  ]) {
    writeFileSync(good.receiptPath, body);
    assert.throws(() => openLibrary(good.receiptPath, good.catalog), /HD library changed or incomplete/);
  }

  // Restore clean receipt, verify symlink parent and post-open hardlink rejection + sanitized errors.
  writeFileSync(good.receiptPath, JSON.stringify(good.receipt));
  const linkDir = join(good.root, 'sym-parent');
  try {
    symlinkSync(good.root, linkDir);
  } catch (e) {
    if (e.code === 'EPERM') return t.skip('Symlinks unavailable');
    throw e;
  }
  assert.throws(() => openLibrary(join(linkDir, 'receipt.json'), good.catalog), /HD library changed or incomplete/);

  const opened = openLibrary(good.receiptPath, good.catalog);
  assert.equal(opened.check(), undefined);
  const hard = join(good.root, 'receipt-hard');
  linkSync(good.receiptPath, hard);
  assert.deepEqual(opened.check(), { issue: 'invalidRemaster' });
  unlinkSync(hard);

  const marker = 'f5-625-no-leak-';
  const secretDir = makeTemp(t, marker);
  assert.throws(
    () => openLibrary(join(secretDir, 'missing.json')),
    err => /HD library changed or incomplete/.test(err.message) && !err.message.includes(marker),
  );
  // readFileSync sanity check keeps fixture clean.
  assert.ok(readFileSync(good.receiptPath).length > 0);
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deflateRawSync, deflateSync, gzipSync } from 'node:zlib';
import { release } from '../lib/hd-release.js';
import { createArtworkFeed } from '../lib/native-artwork-feed.js';
import { statusArtwork } from '../lib/native-artwork-store.js';
import { parseReleaseIndex, readBody, readReleaseMember } from '../lib/native-release-artwork.js';

const pack = release.core[0];
const starterPack = release.starter[0];

function dds(tint = 10, extraBytes = 0) {
  const data = Buffer.alloc(136 + extraBytes);
  data.write('DDS ');
  for (const [at, value] of [[4, 124], [12, 4], [16, 4], [76, 32], [128, tint]]) {
    data.writeUInt32LE(value, at);
  }
  return data;
}

const sha256Of = (buf) => createHash('sha256').update(buf).digest('hex');
const spanOf = (r) => `${r.offset}-${r.offset + r.packed - 1}`;
const partialBody = (r, data, headers = {}) => new Response(data, {
  status: 206,
  headers: { 'Content-Range': `bytes ${spanOf(r)}/${r.total}`, ...headers },
});

function makeEntry(name, content, overrides = {}) {
  const packedData = deflateSync(content);
  return {
    content,
    packedData,
    row: {
      name,
      archive: pack.name,
      offset: 46,
      packed: packedData.length,
      method: 2,
      bytes: content.length,
      sha256: sha256Of(content),
      ...overrides,
    },
  };
}

test('createArtworkFeed and parseReleaseIndex reject hostile URLs, tags, prototypes, and malformed recipes', () => {
  // Reject non-HTTPS, credentials, query, fragment, non-URL feeds.
  for (const badSource of [
    'http://updates.example.test/channel/',
    'https://user:pass@updates.example.test/channel/',
    'https://user@updates.example.test/channel/',
    'https://:pass@updates.example.test/channel/',
    'https://updates.example.test/channel/?token=1',
    'https://updates.example.test/channel/#frag',
    'https://updates.example.test/channel?',
    'https://updates.example.test/channel#',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'ftp://updates.example.test/channel/',
    '',
    null,
  ]) {
    assert.throws(() => createArtworkFeed(tmpdir(), badSource, async () => new Response('')), `Should reject ${badSource}`);
  }

  const entry = makeEntry('texture/a.dds', dds(1));
  const valid = { version: 2, tag: release.tag, files: [entry.row] };

  // Prototype keys & extra properties & wrong tags/versions.
  for (const badIndex of [
    null,
    undefined,
    [],
    '{}',
    { ...valid, version: 1 },
    { ...valid, version: '2' },
    { ...valid, version: 3 },
    { ...valid, tag: '__proto__' },
    { ...valid, tag: 'constructor' },
    { ...valid, tag: 'toString' },
    { ...valid, tag: release.starterTag }, // core archive under starterTag
    { version: 2, tag: release.tag, files: [{ ...entry.row, archive: starterPack.name }] }, // starter archive under core tag
    { version: 2, tag: release.tag, files: [entry.row], extra: 1 },
    { version: 2, tag: release.tag, files: [{ ...entry.row, url: 'https://evil.test/x' }] },
    JSON.parse('{"version":2,"tag":"' + release.tag + '","files":[],"__proto__":{"polluted":true}}'),
    { version: 2, tag: release.tag, files: [entry.row, entry.row] }, // duplicate path
    { version: 2, tag: release.tag, files: [makeEntry('texture/b.dds', dds(2)).row, entry.row] }, // unsorted
    { version: 2, tag: release.tag, files: new Array(1) }, // sparse array
  ]) {
    assert.throws(() => parseReleaseIndex(badIndex));
  }
  assert.equal(({}).polluted, undefined);

  // Numeric/range/method/hash/archive/path adversarial mutations.
  for (const badRow of [
    { name: 'texture/../evil.dds' },
    { name: 'texture/UPPER.dds' },
    { name: 'appearance/../../etc/passwd.msh' },
    { name: 'texture/a.dds\0.png' },
    { name: '__proto__' },
    { archive: '__proto__' },
    { archive: pack.name + '?x=1' },
    { archive: '../' + pack.name },
    { offset: -1 },
    { offset: 0 },
    { offset: 35 },
    { offset: 36.5 },
    { offset: Number.NaN },
    { offset: Number.POSITIVE_INFINITY },
    { offset: pack.bytes - entry.packedData.length + 1 },
    { offset: pack.bytes },
    { packed: 0 },
    { packed: -1 },
    { packed: 4194305 },
    { packed: Number.NaN },
    { packed: Number.POSITIVE_INFINITY },
    { packed: 1.5 },
    { bytes: 0 },
    { bytes: -1 },
    { bytes: 35 },
    { bytes: 4194305 },
    { bytes: Number.NaN },
    { bytes: Number.POSITIVE_INFINITY },
    { bytes: '136' },
    { method: -1 },
    { method: 1 },
    { method: 3 },
    { method: '2' },
    { method: true },
    { method: 0, packed: entry.row.bytes - 1 },
    { method: 0, packed: entry.row.bytes + 1 },
    { sha256: 'A'.repeat(64) },
    { sha256: 'a'.repeat(63) },
    { sha256: 'a'.repeat(65) },
    { sha256: '../' + 'a'.repeat(61) },
  ]) {
    assert.throws(() => parseReleaseIndex({ version: 2, tag: release.tag, files: [{ ...entry.row, ...badRow }] }));
  }

  // Exact boundary check: offset=36 and offset=pack.bytes-packed are accepted.
  assert.ok(parseReleaseIndex({ version: 2, tag: release.tag, files: [{ ...entry.row, offset: 36 }] }));
  assert.ok(parseReleaseIndex({ version: 2, tag: release.tag, files: [{ ...entry.row, offset: pack.bytes - entry.packedData.length }] }));
  assert.throws(() => parseReleaseIndex({ version: 2, tag: release.tag, files: [{ ...entry.row, offset: pack.bytes - entry.packedData.length + 1 }] }));

  // Total packed budget: 8 * 4MiB succeeds, 9 * 4MiB fails.
  const makeBudget = (n) => ({
    version: 2,
    tag: release.starterTag,
    files: Array.from({ length: n }, (_, i) => ({
      name: `texture/f${i}.dds`,
      archive: starterPack.name,
      offset: 36,
      packed: 4194304,
      method: 2,
      bytes: 136,
      sha256: 'a'.repeat(64),
    })),
  });
  assert.ok(parseReleaseIndex(makeBudget(8)));
  assert.throws(() => parseReleaseIndex(makeBudget(9)));
});

test('readReleaseMember rejects disallowed redirects, loops, bad headers, and cancels oversized streams', async () => {
  const entry = makeEntry('texture/redir.dds', dds(3));
  const r = parseReleaseIndex({ version: 2, tag: release.tag, files: [entry.row] }).ranges.get(entry.row.name);

  // Disallowed redirect targets across all supported 3xx codes.
  const badTargets = [
    '',
    'http://release-assets.githubusercontent.com/a',
    'https://github.com/Akilleez-QA/swg-web-client/releases/download/x/y',
    'https://release-assets.githubusercontent.com.evil.test/a',
    'https://release-assets.githubusercontent.com./a',
    'https://objects.githubusercontent.com:8443/a',
    'https://user:pass@release-assets.githubusercontent.com/a',
    'https://user@release-assets.githubusercontent.com/a',
    'https://:pass@release-assets.githubusercontent.com/a',
    'https://release-assets.githubusercontent.com/a#frag',
    'https://127.0.0.1/a',
    'https://[::1]/a',
    'https://localhost/a',
    'file:///etc/passwd',
    '/relative-on-github-host',
  ];
  for (const status of [301, 302, 303, 307, 308]) {
    for (const loc of badTargets) {
      let visits = 0;
      await assert.rejects(readReleaseMember(async () => {
        visits++;
        return new Response(null, { status, headers: { Location: loc } });
      }, r));
      assert.equal(visits, 1, `status=${status} loc=${loc} must stop at hop 0`);
    }
  }

  // Exact redirect hop limit: 3 redirects (4 requests) succeed; 4 redirects fail.
  let hops = 0;
  const okChain = await readReleaseMember(async () => {
    hops++;
    if (hops <= 3) {
      const host = hops % 2 === 1 ? 'release-assets.githubusercontent.com' : 'objects.githubusercontent.com';
      return Response.redirect(`https://${host}/step${hops}`, 302);
    }
    return partialBody(r, entry.packedData);
  }, r);
  assert.deepEqual(okChain, entry.content);
  assert.equal(hops, 4);

  let loopHops = 0;
  await assert.rejects(readReleaseMember(async () => {
    loopHops++;
    return Response.redirect('https://release-assets.githubusercontent.com/loop', 302);
  }, r));
  assert.equal(loopHops, 4);

  // Range / status / encoding / Content-Length spoofing checks.
  for (const resp of [
    () => new Response(entry.packedData, { status: 200 }),
    () => new Response(null, { status: 206, headers: { 'Content-Range': `bytes ${spanOf(r)}/${r.total}` } }),
    () => new Response(null, { status: 416 }),
    () => partialBody(r, entry.packedData, { 'Content-Range': `bytes ${spanOf(r)}/*` }),
    () => partialBody(r, entry.packedData, { 'Content-Range': `bytes ${spanOf(r)}/${r.total + 1}` }),
    () => partialBody(r, entry.packedData, { 'Content-Range': `bytes ${r.offset}-${r.offset + r.packed}/${r.total}` }),
    () => partialBody(r, entry.packedData, { 'Content-Encoding': 'gzip' }),
    () => partialBody(r, entry.packedData, { 'Content-Encoding': 'br' }),
    () => partialBody(r, entry.packedData, { 'Content-Encoding': 'deflate' }),
    () => partialBody(r, entry.packedData, { 'Content-Encoding': 'IDENTITY' }),
    () => partialBody(r, entry.packedData, { 'Content-Length': '0' }),
    () => partialBody(r, entry.packedData, { 'Content-Length': '-1' }),
    () => partialBody(r, entry.packedData, { 'Content-Length': '1, 1' }),
    () => partialBody(r, entry.packedData, { 'Content-Length': String(r.packed + 1) }),
    () => partialBody(r, entry.packedData, { 'Content-Length': String(r.packed - 1) }),
    () => partialBody(r, Buffer.alloc(0)),
  ]) {
    await assert.rejects(readReleaseMember(async () => resp(), r));
  }

  // Flagged response.redirected must fail closed even on 206.
  await assert.rejects(readReleaseMember(async () => {
    const resp = partialBody(r, entry.packedData);
    Object.defineProperty(resp, 'redirected', { value: true });
    return resp;
  }, r));

  // Streaming overflow without Content-Length must abort and cancel underlying stream.
  let cancelled = false;
  let emitted = 0;
  const overflowStream = new ReadableStream({
    pull(controller) {
      emitted++;
      controller.enqueue(new Uint8Array(Math.ceil(r.packed / 2) + 1));
    },
    cancel() { cancelled = true; },
  });
  await assert.rejects(readReleaseMember(async () => partialBody(r, overflowStream), r));
  assert.equal(cancelled, true);
  assert.ok(emitted <= 3);
});

test('inflate handling rejects raw deflate, gzip, FDICT, truncated trailer, trailing bytes, flipped Adler32, and zlib bombs', async () => {
  const plain = dds(42, 4096);
  const z = deflateSync(plain);
  const sha = sha256Of(plain);

  const runWith = async (rawBytes, declaredBytes = plain.length, declaredSha = sha) => {
    const r = parseReleaseIndex({
      version: 2,
      tag: release.tag,
      files: [{
        name: 'texture/z.dds',
        archive: pack.name,
        offset: 46,
        packed: rawBytes.length,
        method: 2,
        bytes: declaredBytes,
        sha256: declaredSha,
      }],
    }).ranges.get('texture/z.dds');
    return readReleaseMember(async () => partialBody(r, rawBytes), r);
  };

  // Sanity: valid zlib succeeds.
  assert.deepEqual(await runWith(z), plain);

  // Raw deflate (missing zlib wrapper), gzip wrapper, preset dictionary FDICT.
  await assert.rejects(runWith(deflateRawSync(plain)));
  await assert.rejects(runWith(gzipSync(plain)));
  await assert.rejects(runWith(Buffer.from([0x78, 0xbb, 0, 0, 0, 1, 0, 0, 0, 0])));

  // Truncated Adler-32 trailer (missing 1..4 bytes).
  for (let cut = 1; cut <= 4; cut++) {
    await assert.rejects(runWith(z.subarray(0, z.length - cut)));
  }

  // Corrupted Adler-32 checksum byte.
  const badAdler = Buffer.from(z);
  badAdler[badAdler.length - 1] ^= 0xff;
  await assert.rejects(runWith(badAdler));

  // Trailing garbage bytes and concatenated valid zlib streams.
  await assert.rejects(runWith(Buffer.concat([z, Buffer.from([0x00])])));
  await assert.rejects(runWith(Buffer.concat([z, z])));

  // Zlib bomb: compresses 8 MiB of zeros into a few KiB while claiming 136 bytes.
  const bomb = deflateSync(Buffer.alloc(8 * 1024 * 1024, 0));
  await assert.rejects(runWith(bomb, 136, sha256Of(Buffer.alloc(136, 0))));
});

test('partial download failure, TOCTOU race, and blob poisoning never corrupt active cache', async (t) => {
  const app = mkdtempSync(join(tmpdir(), 'fuzz-rel-feed-'));
  t.after(() => rmSync(app, { recursive: true, force: true }));

  const a = makeEntry('texture/a.dds', dds(1), { offset: 46 });
  const b = makeEntry('texture/b.dds', dds(2), { offset: 200 });
  const c = makeEntry('texture/c.dds', dds(3), { offset: 400 });

  let activeIndex = { version: 2, tag: release.tag, files: [a.row] };
  let failC = false;
  let hookBeforeC = null;

  const byUrl = new Map([
    [a.row.offset, a],
    [b.row.offset, b],
    [c.row.offset, c],
  ]);

  const update = createArtworkFeed(app, 'https://updates.example.test/art/', async (url, options) => {
    if (url.hostname === 'updates.example.test') {
      return Response.json(activeIndex);
    }
    const start = Number(/^bytes=(\d+)-/.exec(options.headers.Range)[1]);
    const entry = byUrl.get(start);
    if (entry === c && hookBeforeC) {
      const hook = hookBeforeC;
      hookBeforeC = null;
      hook();
    }
    if (entry === c && failC) {
      return new Response(null, { status: 416 });
    }
    const r = { offset: entry.row.offset, packed: entry.row.packed, total: pack.bytes };
    return partialBody(r, entry.packedData);
  });

  // 1. Seed valid single-file cache.
  const first = await update(() => {});
  assert.equal(first.status, 'current');
  const expectedA = { version: 1, files: [{ name: a.row.name, bytes: a.row.bytes, sha256: a.row.sha256 }] };
  assert.deepEqual(statusArtwork({ app: first.directory }), expectedA);

  // 2. Multi-file partial download failure (b succeeds, c returns 416):
  //    must return offline, keep active.json at [a], and NOT commit blob b to disk.
  activeIndex = { version: 2, tag: release.tag, files: [a.row, b.row, c.row] };
  failC = true;
  assert.equal((await update(() => {})).status, 'offline');
  assert.deepEqual(statusArtwork({ app: first.directory }), expectedA);
  const blobDir = join(first.directory, '.swg-artwork', 'blobs');
  assert.equal(existsSync(join(blobDir, b.row.sha256)), false);
  assert.equal(existsSync(join(blobDir, c.row.sha256)), false);

  // 3. TOCTOU: another writer updates active.json while c is downloading.
  failC = false;
  const activePath = join(first.directory, '.swg-artwork', 'active.json');
  const newerBytes = JSON.stringify({ version: 1, files: [] });
  hookBeforeC = () => {
    writeFileSync(activePath, newerBytes);
  };
  assert.equal((await update(() => {})).status, 'offline');
  assert.equal(readFileSync(activePath, 'utf8'), newerBytes);

  // 4. Restore valid [a], then poison cached blob [a] on disk; refresh must fail closed.
  activeIndex = { version: 2, tag: release.tag, files: [a.row] };
  assert.equal((await update(() => {})).status, 'current');
  const aBlobPath = join(blobDir, a.row.sha256);
  const origA = readFileSync(aBlobPath);
  const poisonedA = Buffer.from(origA);
  poisonedA[poisonedA.length - 1] ^= 0xff;
  writeFileSync(aBlobPath, poisonedA);
  assert.equal((await update(() => {})).status, 'offline');
  assert.throws(() => statusArtwork({ app: first.directory }));

  // 5. Symlink blob poisoning must fail closed.
  const d = makeEntry('texture/d.dds', dds(9), { offset: 800 });
  byUrl.set(800, d);
  writeFileSync(aBlobPath, origA);
  const victim = join(app, 'victim.dds');
  writeFileSync(victim, d.content);
  symlinkSync(victim, join(blobDir, d.row.sha256));
  assert.equal(lstatSync(join(blobDir, d.row.sha256)).isSymbolicLink(), true);
  activeIndex = { version: 2, tag: release.tag, files: [d.row] };
  assert.equal((await update(() => {})).status, 'offline');

  // 6. Calling admit() that throws fails closed without touching active.json.
  activeIndex = { version: 2, tag: release.tag, files: [a.row] };
  const beforeAdmitFail = readFileSync(activePath, 'utf8');
  assert.equal((await update(() => { throw Error('denied'); })).status, 'offline');
  assert.equal(readFileSync(activePath, 'utf8'), beforeAdmitFail);

  // 7. Switching between v1/v2 with format mismatch (same sha256 claiming .msh vs .dds) fails closed.
  activeIndex = {
    version: 2,
    tag: release.tag,
    files: [{ ...a.row, name: 'appearance/fake.msh' }],
  };
  assert.equal((await update(() => {})).status, 'offline');
  assert.equal(readFileSync(activePath, 'utf8'), beforeAdmitFail);

  // 8. Non-200 or redirected active.json fails closed; oversized active.json fails closed.
  const hostileFeed = createArtworkFeed(app, 'https://hostile.example.test/art/', async (url) => {
    if (url.pathname.endsWith('/active.json')) {
      return new Response('x'.repeat(524289), { status: 200 });
    }
    throw Error('should not fetch member');
  });
  assert.equal((await hostileFeed(() => {})).status, 'offline');

  // Confirm readBody rejects oversized non-Range stream without Content-Length and cancels it.
  let feedCancelled = false;
  await assert.rejects(readBody(new Response(new ReadableStream({
    pull(c2) { c2.enqueue(new Uint8Array(600000)); },
    cancel() { feedCancelled = true; },
  }), { status: 200 }), 524288));
  assert.equal(feedCancelled, true);

  // Clean up test directory structure sanity.
  mkdirSync(join(app, 'noop'), { recursive: true });
});

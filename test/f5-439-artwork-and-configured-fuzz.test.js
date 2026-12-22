import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import { release } from '../lib/hd-release.js';
import { createArtworkFeed } from '../lib/native-artwork-feed.js';
import {
  cacheArtwork, clearArtwork, feedDirectory, statusArtwork,
} from '../lib/native-artwork-store.js';
import { artworkReader } from '../lib/native-artwork.js';
import { parseReleaseIndex, readBody, readReleaseMember } from '../lib/native-release-artwork.js';
import { checkConfiguredFeed } from '../tools/check-release-artwork.mjs';

const pack = release.core[0];
const sha256 = data => createHash('sha256').update(data).digest('hex');

function makeDds(tag = 1) {
  const buf = Buffer.alloc(136);
  buf.write('DDS ', 0, 'latin1');
  for (const [at, val] of [[4, 124], [12, 4], [16, 4], [76, 32], [128, tag]]) {
    buf.writeUInt32LE(val, at);
  }
  return buf;
}

function withTemp(t, prefix = 'swg-f5-439-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

function makeRangeEntry(name, data, offset = 46) {
  const packedData = deflateSync(data);
  const row = {
    name,
    archive: pack.name,
    offset,
    packed: packedData.length,
    method: 2,
    bytes: data.length,
    sha256: sha256(data),
  };
  const range = parseReleaseIndex({ version: 2, tag: release.tag, files: [row] }).ranges.get(name);
  return { data, packedData, row, range };
}

test('F5-439: createArtworkFeed and checkConfiguredFeed reject non-string source objects', async () => {
  let calls = 0;
  const stateful = {
    toString() {
      calls++;
      return `https://evil-${calls}.example.test/updates`;
    },
  };
  assert.throws(() => createArtworkFeed(tmpdir(), stateful, async () => new Response('')));
  assert.throws(() => createArtworkFeed(tmpdir(), 12345, async () => new Response('')));
  await assert.rejects(checkConfiguredFeed(stateful, async () => Response.json({ version: 1, files: [] })));
  await assert.rejects(checkConfiguredFeed(12345, async () => Response.json({ version: 1, files: [] })));
  assert.equal(calls, 0);
});

test('F5-439: UTF-8 BOM is rejected across feed, statusArtwork, and artworkReader', async t => {
  const dir = withTemp(t);
  const bom = Buffer.from([0xef, 0xbb, 0xbf]);
  const data = makeDds(1);
  const h = sha256(data);
  const manifestBuf = Buffer.from(JSON.stringify({
    version: 1,
    files: [{ name: 'texture/bom.dds', bytes: data.length, sha256: h }],
  }));
  const bomManifest = Buffer.concat([bom, manifestBuf]);

  // 1. Feed active.json with UTF-8 BOM falls back to offline.
  const feed = createArtworkFeed(dir, 'https://bom.example.test/', async url => {
    if (url.pathname.endsWith('/active.json')) return new Response(bomManifest);
    return new Response(data);
  });
  assert.equal((await feed(() => {})).status, 'offline');

  // 2. Local store active.json with UTF-8 BOM is rejected by statusArtwork and artworkReader.
  const store = join(dir, '.swg-artwork');
  mkdirSync(join(store, 'blobs'), { recursive: true });
  writeFileSync(join(store, 'blobs', h), data);
  writeFileSync(join(store, 'active.json'), bomManifest);
  assert.throws(() => statusArtwork({ app: dir }));

  const base = { edition: 'hd', manifest: Buffer.from(JSON.stringify({ files: [] })), lookup: new Map() };
  const reader = artworkReader(dir, base, {
    identity: s => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`,
    readAt: async (rec, off, len) => readFileSync(rec.path).subarray(off, off + len),
    validateLoose: () => {},
    feed: null,
  });
  await assert.rejects(reader());
});

test('F5-439: readBody validates limit, rejects leading-zero Content-Length, and caps stream at declared length', async () => {
  for (const badLimit of [0, -1, NaN, Infinity, 1.5, '16']) {
    let cancelled = false;
    const stream = new ReadableStream({
      pull(c) { c.enqueue(new Uint8Array(4)); c.close(); },
      cancel() { cancelled = true; },
    });
    await assert.rejects(readBody(new Response(stream, { status: 200 }), badLimit), /Unexpected artwork response/);
    assert.equal(cancelled, true);
  }

  // Leading-zero, signed, float, scientific, and huge Content-Length values fail closed.
  for (const cl of ['0', '00004', '+4', '4.0', '4e0', '9'.repeat(400)]) {
    await assert.rejects(
      readBody(new Response('abcd', { status: 200, headers: { 'Content-Length': cl } }), 16),
      /Unexpected artwork response/,
    );
  }

  // Content-Encoding smuggling variants fail closed.
  for (const enc of ['gzip', 'br', 'deflate', 'zstd', 'gzip, identity', 'identity, gzip', 'IDENTITY', '']) {
    await assert.rejects(
      readBody(new Response('abcd', { status: 200, headers: { 'Content-Encoding': enc } }), 16),
      /Unexpected artwork response/,
    );
  }

  // Stream exceeding declared Content-Length (even below limit) aborts and cancels immediately.
  let cancelled = false;
  let pulls = 0;
  const overStream = new ReadableStream({
    pull(c) {
      pulls++;
      c.enqueue(new Uint8Array(5));
    },
    cancel() { cancelled = true; },
  });
  await assert.rejects(
    readBody(new Response(overStream, { status: 200, headers: { 'Content-Length': '4' } }), 4096),
  );
  assert.equal(cancelled, true);
  assert.ok(pulls <= 2);

  // Buffer slice chunk with non-zero byteOffset is copied accurately.
  const raw = Buffer.from('XXXXabcdefYYYY');
  const slice = raw.subarray(4, 10);
  const out = await readBody({
    status: 200,
    redirected: false,
    headers: new Headers({ 'content-length': '6' }),
    body: { async *[Symbol.asyncIterator]() { yield slice; }, async cancel() {} },
  }, 16);
  assert.equal(out.toString(), 'abcdef');
});

test('F5-439: readReleaseMember checks abort signal before each redirect hop and rejects 206 header variants', async () => {
  const { packedData, range } = makeRangeEntry('texture/sig.dds', makeDds(3));

  // Pre-aborted signal must not issue any network request.
  const ac = new AbortController();
  const reason = Error('budget expired');
  ac.abort(reason);
  let calls = 0;
  await assert.rejects(
    readReleaseMember(async () => {
      calls++;
      return Response.redirect('https://release-assets.githubusercontent.com/loop', 302);
    }, range, ac.signal),
    err => err === reason,
  );
  assert.equal(calls, 0);

  // Signal aborted during hop 0 must prevent hop 1.
  const ac2 = new AbortController();
  let hops = 0;
  await assert.rejects(
    readReleaseMember(async () => {
      hops++;
      ac2.abort(reason);
      return Response.redirect('https://release-assets.githubusercontent.com/next', 302);
    }, range, ac2.signal),
    err => err === reason,
  );
  assert.equal(hops, 1);

  // Strict Content-Range matching rejects case, spacing, leading-zero, duplicate, and wildcard mismatches.
  const end = range.offset + range.packed - 1;
  const badRanges = [
    `Bytes ${range.offset}-${end}/${range.total}`,
    `bytes  ${range.offset}-${end}/${range.total}`,
    `bytes 0${range.offset}-${end}/${range.total}`,
    `bytes ${range.offset}-${end}/*`,
    `bytes ${range.offset}-${end + 1}/${range.total}`,
    `bytes ${range.offset - 1}-${end}/${range.total}`,
    [`bytes ${range.offset}-${end}/${range.total}`, `bytes ${range.offset}-${end}/${range.total}`],
  ];
  for (const bad of badRanges) {
    const h = new Headers();
    if (Array.isArray(bad)) for (const v of bad) h.append('Content-Range', v);
    else h.set('Content-Range', bad);
    await assert.rejects(
      readReleaseMember(async () => new Response(packedData, { status: 206, headers: h }), range),
      /Wrong release range/,
    );
  }
});

test('F5-439: checkConfiguredFeed validates cold/warm/offline with v2 CDN redirects and rejects mid-download/encoding faults', async () => {
  const { data, packedData, row, range } = makeRangeEntry('texture/cfg.dds', makeDds(11));
  const v2 = { version: 2, tag: release.tag, files: [row] };
  const source = 'https://publisher.example.test/updates';

  // Healthy v2 flow: cold = active.json + github 302 + cdn 206 (3 requests); warm = 1; offline = 0.
  const ok = await checkConfiguredFeed(source, async url => {
    if (url.hostname === 'publisher.example.test') return Response.json(v2);
    if (url.hostname === 'github.com') {
      return Response.redirect('https://release-assets.githubusercontent.com/signed?x=1', 302);
    }
    return new Response(packedData, {
      status: 206,
      headers: { 'Content-Range': `bytes ${range.offset}-${range.offset + range.packed - 1}/${range.total}` },
    });
  });
  assert.deepEqual(ok, [
    { phase: 'cold', files: 1, decodedBytes: data.length, requests: 3 },
    { phase: 'warm', files: 1, decodedBytes: data.length, requests: 1 },
    { phase: 'offline', files: 1, decodedBytes: data.length, requests: 0 },
  ]);

  const v1 = { version: 1, files: [{ name: row.name, bytes: data.length, sha256: row.sha256 }] };

  // Cold offline mid-download (index succeeds, blob fails).
  await assert.rejects(checkConfiguredFeed(source, async url => {
    if (url.pathname.endsWith('active.json')) return Response.json(v1);
    throw Error('connection reset');
  }));

  // Warm returns redirect.
  let reads = 0;
  await assert.rejects(checkConfiguredFeed(source, async url => {
    if (url.pathname.endsWith('active.json')) {
      return ++reads === 2 ? Response.redirect(source + '/other/active.json', 302) : Response.json(v1);
    }
    return new Response(data);
  }));

  // Warm returns Brotli-encoded index.
  reads = 0;
  await assert.rejects(checkConfiguredFeed(source, async url => {
    if (url.pathname.endsWith('active.json')) {
      if (++reads === 2) {
        return new Response(brotliCompressSync(Buffer.from(JSON.stringify(v1))), {
          status: 200,
          headers: { 'Content-Encoding': 'br' },
        });
      }
      return Response.json(v1);
    }
    return new Response(data);
  }));

  // Cold returns gzip-encoded blob.
  await assert.rejects(checkConfiguredFeed(source, async url => {
    if (url.pathname.endsWith('active.json')) return Response.json(v1);
    return new Response(gzipSync(data), { status: 200, headers: { 'Content-Encoding': 'gzip' } });
  }));
});

test('F5-439: feed JSON rejects prototype keys and duplicate-key downgrades without polluting Object.prototype', async t => {
  const dir = withTemp(t);
  const before = Object.getOwnPropertyNames(Object.prototype).join(',');
  const payloads = [
    '{"version":1,"files":[],"__proto__":{"polluted":true}}',
    `{"version":2,"tag":"${release.tag}","files":[],"__proto__":{"polluted":true}}`,
    `{"version":1,"files":[{"name":"texture/a.dds","bytes":136,"sha256":"${'a'.repeat(64)}","__proto__":{"x":1}}]}`,
    `{"version":2,"tag":"${release.tag}","files":[{"name":"texture/a.dds","archive":"${pack.name}","offset":46,"packed":136,"method":0,"bytes":136,"sha256":"${'a'.repeat(64)}","__proto__":{"x":1}}]}`,
    '{"version":1,"files":[],"constructor":{"prototype":{"polluted":true}}}',
    '{"version":1,"files":[],"toString":"x"}',
    '{"version":2,"tag":"__proto__","files":[]}',
    `{"version":2,"tag":"${release.tag}","files":[],"version":1,"files":[]}`,
    'null',
    '[]',
    '123',
  ];
  for (const body of payloads) {
    const feed = createArtworkFeed(dir, 'https://proto.example.test/', async () => new Response(body));
    assert.equal((await feed(() => {})).status, 'offline', `expected offline for ${body}`);
  }
  assert.equal(Object.getOwnPropertyNames(Object.prototype).join(','), before);
  assert.equal(({}).polluted, undefined);
});

test('F5-439: hardlink and symlink swaps fail closed across store, feedDirectory, and publish lock', async t => {
  const dir = withTemp(t);
  const data = makeDds(7);
  const h = sha256(data);
  const row = { name: 'texture/hl.dds', bytes: data.length, sha256: h };
  await cacheArtwork(dir, async () => ({ version: 1, files: [row] }), async () => data);

  // Hardlinked blob rejected by statusArtwork and cacheArtwork.
  const extBlob = join(dir, 'ext_blob');
  linkSync(join(dir, '.swg-artwork', 'blobs', h), extBlob);
  assert.throws(() => statusArtwork({ app: dir }), /without links/);
  await assert.rejects(cacheArtwork(dir, async () => ({ version: 1, files: [row] }), async () => data), /without links/);
  unlinkSync(extBlob);

  // Hardlinked active.json rejected by statusArtwork and cacheArtwork.
  const extActive = join(dir, 'ext_active');
  linkSync(join(dir, '.swg-artwork', 'active.json'), extActive);
  assert.throws(() => statusArtwork({ app: dir }), /without links/);
  await assert.rejects(cacheArtwork(dir, async () => ({ version: 1, files: [row] }), async () => data), /without links/);
  unlinkSync(extActive);

  // Symlink followed by ".." rejected by root().
  const real = join(dir, 'real');
  const link = join(dir, 'link');
  mkdirSync(real);
  symlinkSync(real, link);
  assert.throws(() => statusArtwork({ app: `${link}/../real` }), /without links/);

  // Symlinked .swg-feeds/<hash> rejected.
  const feedDir = join(dir, '.swg-feeds');
  const extFeed = join(dir, 'ext_feed');
  mkdirSync(feedDir);
  mkdirSync(extFeed);
  const feedUrl = 'https://symfeed.example.test/';
  symlinkSync(extFeed, join(feedDir, sha256(feedUrl)));
  assert.throws(() => feedDirectory(dir, feedUrl), /without links/);

  // Symlinked blobs directory swapped mid-download fails closed without writing to symlink target.
  const app2 = withTemp(t);
  const extTarget = join(app2, 'outside');
  mkdirSync(extTarget);
  await assert.rejects(cacheArtwork(app2, async () => ({ version: 1, files: [row] }), async () => {
    rmSync(join(app2, '.swg-artwork', 'blobs'), { recursive: true });
    symlinkSync(extTarget, join(app2, '.swg-artwork', 'blobs'));
    return data;
  }), /without links/);

  // Symlinked publish.lock refuses to run and leaves symlink target untouched.
  const app3 = withTemp(t);
  const victim = join(app3, 'victim');
  mkdirSync(victim);
  mkdirSync(join(app3, '.swg-artwork'), { recursive: true });
  symlinkSync(victim, join(app3, '.swg-artwork', 'publish.lock'));
  assert.throws(() => clearArtwork({ app: app3 }), /locked/);
  assert.equal(lstatSync(victim).isDirectory(), true);

  // Symlink to /dev/null on active.json fails closed.
  const app4 = withTemp(t);
  mkdirSync(join(app4, '.swg-artwork', 'blobs'), { recursive: true });
  symlinkSync('/dev/null', join(app4, '.swg-artwork', 'active.json'));
  assert.throws(() => statusArtwork({ app: app4 }), /without links/);
  await assert.rejects(cacheArtwork(app4, async () => ({ version: 1, files: [] }), async () => data), /without links/);
});

test('F5-439: cacheArtwork non-canonical key order, relative-vs-abs supersede, sync/falsy throws, and Uint8Array rejection', async t => {
  // Non-canonical key order early-returns without rewriting active.json inode/mtime.
  const dir = withTemp(t);
  const d = makeDds(21);
  const row = { name: 'texture/canon.dds', bytes: d.length, sha256: sha256(d) };
  await cacheArtwork(dir, async () => ({ version: 1, files: [row] }), async () => d);
  const activePath = join(dir, '.swg-artwork', 'active.json');
  const before = lstatSync(activePath, { bigint: true });
  await cacheArtwork(dir, async () => ({ files: [{ sha256: row.sha256, bytes: row.bytes, name: row.name }], version: 1 }), async () => {
    throw Error('should not download');
  });
  const after = lstatSync(activePath, { bigint: true });
  assert.equal(after.ino, before.ino);

  // Plain Uint8Array (not Buffer) returned by download is rejected.
  await assert.rejects(
    cacheArtwork(withTemp(t), async () => ({ version: 1, files: [row] }), async () => new Uint8Array(d)),
    /Artwork does not match the update index/,
  );

  // Synchronous falsy throw in download preserves original value and stops remaining workers.
  const many = Array.from({ length: 6 }, (_, i) => {
    const buf = makeDds(40 + i);
    return { name: `texture/sf${i}.dds`, bytes: buf.length, sha256: sha256(buf), buf };
  });
  let syncCalls = 0;
  let caughtSync = Symbol('none');
  try {
    await cacheArtwork(
      withTemp(t),
      async () => ({ version: 1, files: many.map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 })) }),
      item => {
        syncCalls++;
        if (syncCalls === 1) throw 0;
        return Promise.resolve(many.find(m => m.sha256 === item.sha256).buf);
      },
    );
  } catch (err) {
    caughtSync = err;
  }
  assert.strictEqual(caughtSync, 0);
  assert.ok(syncCalls <= 4);

  // Falsy throws from loadSelection are preserved verbatim.
  for (const val of [0, '', null, undefined]) {
    let caught = Symbol('none');
    try {
      await cacheArtwork(withTemp(t), async () => { throw val; }, async () => d);
    } catch (err) {
      caught = err;
    }
    assert.strictEqual(caught, val);
  }

  // Relative path '.' supersedes in-flight absolute path for the same directory.
  const raceDir = withTemp(t);
  const oldCwd = process.cwd();
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  t.after(() => {
    process.chdir(oldCwd);
    gate.resolve();
  });
  const pending = cacheArtwork(raceDir, async () => ({ version: 1, files: [row] }), async () => {
    started.resolve();
    await gate.promise;
    return d;
  });
  await started.promise;
  process.chdir(raceDir);
  await cacheArtwork('.', async () => ({ version: 1, files: [] }), async () => { throw Error('unexpected'); });
  process.chdir(oldCwd);
  gate.resolve();
  await assert.rejects(pending, /A newer update was requested/);
  assert.deepEqual(statusArtwork({ app: raceDir }).files, []);
});

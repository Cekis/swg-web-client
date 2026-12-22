import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { release } from '../lib/hd-release.js';
import { createArtworkFeed } from '../lib/native-artwork-feed.js';
import { statusArtwork } from '../lib/native-artwork-store.js';
import { parseReleaseIndex, readReleaseMember } from '../lib/native-release-artwork.js';

const pack = release.core[0];
const name = 'texture/probe.dds';
function texture(tint = 10) {
  const data = Buffer.alloc(136);
  data.write('DDS ');
  for (const [at, value] of [[4, 124], [12, 4], [16, 4], [76, 32], [128, tint]])
    data.writeUInt32LE(value, at);
  return data;
}
const file = texture();
const raw = deflateSync(file);
const sha256 = createHash('sha256').update(file).digest('hex');
const row = { name, archive: pack.name, offset: 46, packed: raw.length, method: 2, bytes: file.length, sha256 };
const index = { version: 2, tag: release.tag, files: [row] };
const range = changes => parseReleaseIndex({ ...index, files: [{ ...row, ...changes }] }).ranges.get(name);
const span = r => r.offset + '-' + (r.offset + r.packed - 1);
const body = (r, data, fields) => new Response(data, { status: 206,
  headers: { 'Content-Range': 'bytes ' + span(r) + '/' + r.total, ...fields } });
const request = (r, data) => readReleaseMember(async () => body(r, data), r, AbortSignal.timeout(1000));

test('raw and compressed selections read only the pinned bytes, including through the release CDN', async () => {
  const r = range();
  const seen = [];
  const get = async (url, options) => {
    assert.equal(options.headers.Range, 'bytes=' + span(r));
    assert.equal(options.headers['Accept-Encoding'], 'identity');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, 'omit');
    seen.push(url.hostname);
    if (seen.length === 1) {
      assert.equal(url.pathname, '/Akilleez-QA/swg-web-client/releases/download/' + release.tag + '/' + pack.name);
      return Response.redirect('https://release-assets.githubusercontent.com/download?test=1');
    }
    return body(r, raw);
  };
  assert.deepEqual(await readReleaseMember(get, r, AbortSignal.timeout(1000)), file);
  assert.deepEqual(seen, ['github.com', 'release-assets.githubusercontent.com']);
  assert.deepEqual(await request(range({ method: 0, packed: file.length }), file), file);
  const starter = parseReleaseIndex({ ...index, tag: release.starterTag,
    files: [{ ...row, archive: release.starter[0].name }] });
  assert.equal(starter.ranges.get(name).total, release.starter[0].bytes);
  assert.deepEqual(starter.selection, { version: 1, files: [{ name, bytes: file.length, sha256 }] });
});

test('the recipe cannot supply other hosts, paths, unsupported tags, methods, or oversized transfers', () => {
  for (const fields of [{ tag: 'latest' }, { tag: release.starterTag }, { files: [row, row] },
    { url: 'https://example.test' }, { files: null }, { version: 1 }])
    assert.throws(() => parseReleaseIndex({ ...index, ...fields }));
  for (const fields of [{ name: 'texture/../bad.dds' }, { name: 'client.cfg' }, { archive: 'bad.tre' },
    { offset: pack.bytes - raw.length + 1 }, { offset: 35 }, { offset: 36.5 }, { method: 1 }, { method: 0 },
    { packed: 0 }, { packed: 4194305 }, { bytes: 4194305 }, { sha256: 'bad' }, { url: 'https://example.test' }])
    assert.throws(() => range(fields));
  assert.throws(() => parseReleaseIndex({ ...index, files: Array.from({ length: 9 }, (_, i) =>
    ({ ...row, archive: release.starter[0].name, name: 'texture/p' + i + '.dds', packed: 4194304 })), tag: release.starterTag }));
});

test('mismatched boundaries, ignored ranges, redirects and invalid streams fail closed', async () => {
  const r = range();
  for (const make of [() => new Response(raw), () => new Response(null, { status: 416 }),
    () => body(r, raw, { 'Content-Range': 'bytes 1-2/3' }), () => body(r, raw, { 'Content-Length': '1' }),
    () => body(r, raw, { 'Content-Encoding': 'gzip' }), () => body(r, raw.subarray(1)),
    () => body(r, Buffer.concat([raw, raw]))])
    await assert.rejects(readReleaseMember(async () => make(), r));
  for (const target of ['https://unrelated.example.test/asset', 'http://release-assets.githubusercontent.com/a',
    'https://objects.githubusercontent.com:4567/a']) {
    let visits = 0;
    await assert.rejects(readReleaseMember(async () => { visits++; return Response.redirect(target); }, r));
    assert.equal(visits, 1);
  }
  await assert.rejects(request(range({ bytes: file.length - 1 }), raw));
  await assert.rejects(request(range({ sha256: 'f'.repeat(64) }), raw));
  await assert.rejects(request(range({ packed: raw.length + 1 }), Buffer.concat([raw, Buffer.of(1)])));
});

test('a release update shares the verified local cache with ordinary publications and survives a failed delta', async t => {
  const app = mkdtempSync(join(tmpdir(), 'release-feed-'));
  t.after(() => rmSync(app, { recursive: true, force: true }));
  let next = index;
  let downloads = 0;
  const update = createArtworkFeed(app, 'https://updates.example.test/channel/', async url => {
    if (url.hostname === 'updates.example.test') {
      assert.equal(url.pathname, '/channel/active.json');
      return Response.json(next);
    }
    downloads++;
    return body(range(), raw);
  });
  const first = await update(() => {});
  assert.equal(first.status, 'current');
  assert.equal(downloads, 1);
  const local = statusArtwork({ app: first.directory });
  assert.deepEqual(local, parseReleaseIndex(index).selection);
  next = local;
  assert.equal((await update(() => {})).status, 'current');
  assert.equal(downloads, 1);
  next = { ...index, files: [{ ...row, sha256: 'f'.repeat(64) }] };
  assert.equal((await update(() => {})).status, 'offline');
  assert.deepEqual(statusArtwork({ app: first.directory }), local);
  assert.equal(downloads, 2);
  next = { ...index, files: [] };
  assert.equal((await update(() => {})).status, 'current');
  assert.deepEqual(statusArtwork({ app: first.directory }).files, []);
  next = index;
  assert.equal((await update(() => {})).status, 'current');
  assert.equal(downloads, 2);
});
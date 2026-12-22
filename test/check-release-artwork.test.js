import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseReleaseIndex } from '../lib/native-release-artwork.js';
import { createHash } from 'node:crypto';
import { releaseScenario, checkReleaseArtwork, checkConfiguredFeed } from '../tools/check-release-artwork.mjs';

test('Theed trial reuses the Starter texture even though Core uses another archive', () => {
  const { starter, core } = releaseScenario();
  assert.equal(parseReleaseIndex(starter).ranges.size, 1);
  assert.equal(parseReleaseIndex(core).ranges.size, 3);
  const arch = starter.files[0];
  const reused = core.files.find(row => row.name === arch.name);
  assert.equal(reused.sha256, arch.sha256);
  assert.notEqual(reused.archive, arch.archive);
  const fresh = core.files.filter(row => row.sha256 !== arch.sha256);
  assert.equal(fresh.reduce((n, row) => n + row.packed, arch.packed), 2117262);
  starter.files.length = 0;
  assert.equal(releaseScenario().starter.files.length, 1);
});

test('the published Theed example selects only the verified column and no mesh dependencies', () => {
  const { core } = releaseScenario();
  const payload = readFileSync(new URL('../examples/theed/active.json', import.meta.url), 'utf8');
  const sample = JSON.parse(payload);
  const name = 'texture/thed_column_2tone.dds';
  assert.deepEqual(sample, { ...core, files: [core.files.find(row => row.name === name)] });
  const { ranges } = parseReleaseIndex(sample);
  assert.equal(ranges.size, 1);
  const entry = ranges.get(name);
  assert.equal(entry.packed, 546012);
  assert.equal(entry.bytes, 699192);
});

test('Theed trial requires explicit network opt-in', () => {
  const run = spawnSync(process.execPath, ['tools/check-release-artwork.mjs'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /--github/);
});

test('Theed trial fails if a server ignores byte ranges', async () => {
  let calls = 0;
  await assert.rejects(checkReleaseArtwork(async (_url, options) => {
    calls++;
    assert.equal(options.headers.Range, 'bytes=44933329-45446707');
    return new Response(null, { status: 200 });
  }, () => {}));
  assert.equal(calls, 1);
});

const source = 'https://publisher.example.test/updates';
function sample() {
  const data = Buffer.alloc(136);
  data.write('DDS ');
  for (const [at, value] of [[4, 124], [12, 4], [16, 4], [76, 32]]) data.writeUInt32LE(value, at);
  const file = { name: 'texture/column.dds', bytes: data.length,
    sha256: createHash('sha256').update(data).digest('hex') };
  return { data, index: { version: 1, files: [file] } };
}

test('a configured publication is fetched twice and reuses all verified bytes', async () => {
  const { data, index } = sample();
  const seen = [];
  const results = await checkConfiguredFeed(source, async url => {
    seen.push(url.pathname);
    return url.pathname.endsWith('active.json') ? Response.json(index) : new Response(data);
  });
  assert.deepEqual(seen, ['/updates/active.json', '/updates/blobs/' + index.files[0].sha256, '/updates/active.json']);
  assert.deepEqual(results, ['cold', 'warm', 'offline'].map((phase, i) => ({
    phase, files: 1, decodedBytes: 136, requests: 2 - i,
  })));
});

test('the check reports a changed or unavailable publication and a corrupt payload', async () => {
  const { data, index } = sample();
  for (const fault of ['changed', 'offline', 'corrupt']) {
    let reads = 0;
    await assert.rejects(checkConfiguredFeed(source, async url => {
      if (url.pathname.endsWith('active.json')) {
        if (++reads === 1) return Response.json(index);
        return fault === 'offline' ? new Response(null, { status: 503 }) : Response.json({ version: 1, files: [] });
      }
      return new Response(fault === 'corrupt' ? Buffer.alloc(data.length) : data);
    }));
    assert.equal(reads, fault === 'corrupt' ? 1 : 2);
  }
});

test('configured checks require an explicit trusted HTTPS directory and keep paths private', async () => {
  for (const bad of ['', 'http://example.test/local-only', source + '?hidden-value']) {
    let calls = 0;
    await assert.rejects(checkConfiguredFeed(bad, () => { calls++; }));
    assert.equal(calls, 0);
    const run = spawnSync(process.execPath, ['tools/check-release-artwork.mjs', '--configured'], {
      encoding: 'utf8', env: { ...process.env, SWG_NATIVE_ARTWORK_URL: bad },
    });
    assert.equal(run.status, 1);
    assert.doesNotMatch(run.stdout + run.stderr, /local-only|hidden-value|example\.test/);
  }
});

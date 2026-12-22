import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gateway } from '../server.js';
import { MAX_RANGE } from '../lib/native-app.js';

const sha = buf => createHash('sha256').update(buf).digest('hex');

// Deterministic non-repeating byte pattern so shifted or corrupted slices
// always fail both byte-equality and SHA-256 assertions.
function pattern(length, seed) {
  const buf = Buffer.allocUnsafe(length);
  let x = (seed >>> 0) || 1;
  for (let i = 0; i < length; i++) {
    x ^= (x << 13) >>> 0;
    x ^= x >>> 17;
    x ^= (x << 5) >>> 0;
    buf[i] = (x + i * 29) & 0xff;
  }
  return buf;
}

function fixture(t, { withLoose = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'swg-native-ranges-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app');
  const game = join(root, 'game');
  mkdirSync(app);
  mkdirSync(game);

  writeFileSync(join(app, 'SwgClient.mjs'), 'export default async function SwgClient(){}\n');
  writeFileSync(join(app, 'SwgClient.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));

  const toc = pattern(4096, 0x10203040);
  const tre = pattern(MAX_RANGE * 3 + 777, 0x51a7c3d9);
  // Valid TRE index block metadata inside the pinned 36-byte header.
  tre.writeUInt32LE(4096, 12);
  tre.writeUInt32LE(200, 20);
  tre.writeUInt32LE(56, 28);
  const hd = pattern(MAX_RANGE + 17, 0x9e3779b9);

  writeFileSync(join(game, 'sku0_client.toc'), toc);
  writeFileSync(join(game, 'data_range_00.tre'), tre);
  writeFileSync(join(game, 'hd_range_00.tre'), hd);
  writeFileSync(join(game, 'client.cfg'), '[SharedFile]\nsearchTOC_00_0=sku0_client.toc\n');

  const pins = [
    { name: 'sku0_client.toc', role: 'stock', priority: 0, bytes: toc.length, head: toc.length, sha256: sha(toc) },
    {
      name: 'data_range_00.tre',
      role: 'stock',
      priority: null,
      bytes: tre.length,
      head: 36,
      sha256: sha(tre.subarray(0, 36)),
      indexHash: sha(tre.subarray(4096, 4096 + 256)),
    },
    { name: 'hd_range_00.tre', role: 'hd', priority: 60, bytes: hd.length, head: 36, sha256: sha(hd.subarray(0, 36)) },
  ];
  writeFileSync(join(app, 'indices.json'), JSON.stringify(pins));

  const looseData = new Map();
  if (withLoose) {
    // Strictly sorted by UTF-16 code units as required by validateLoose.
    const specs = [
      ['appearance/mesh/range_test.msh', 131072, 0x243f6a88],
      ['defaultLights.iff', 24, 0x85a308d3],
      ['texture/range_large.dds', MAX_RANGE * 2 + 137, 0x13198a2e],
      ['ui/ui_range_edge.ui', 512, 0x03707344],
    ];
    const looseRows = [];
    for (const [name, bytes, seed] of specs) {
      if (name.includes('/')) mkdirSync(join(game, ...name.split('/').slice(0, -1)), { recursive: true });
      const data = pattern(bytes, seed);
      writeFileSync(join(game, name), data);
      looseData.set(name, data);
      looseRows.push({ name, bytes, sha256: sha(data) });
    }
    writeFileSync(join(app, 'loose.json'), JSON.stringify(looseRows));
  }

  return { root, app, game, toc, tre, hd, looseData };
}

async function start(t, { appDir, folder, edition = 'historical' }) {
  const state = { ready: true, folder, edition };
  const game = { requireAssets: async () => ({ edition: state.edition }), status: async () => state };
  const server = gateway({ host: '127.0.0.1', port: 41002 }, game, { native: { appDir } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const port = server.address().port;
  const origin = 'http://127.0.0.1:' + port;
  const archive = (id, headers = {}) =>
    fetch(origin + '/native/archive/' + id, { headers: { 'X-SWG-Archive': 'range-v1', ...headers } });
  return { state, port, origin, archive };
}

async function fetchRange(archive, id, startByte, endByte) {
  const res = await archive(id, { Range: `bytes=${startByte}-${endByte}` });
  const body = Buffer.from(await res.arrayBuffer());
  return { res, body };
}

function assert206Slice(res, body, expectedFull, a, b, label) {
  const slice = expectedFull.subarray(a, b + 1);
  assert.equal(res.status, 206, `${label}: status`);
  assert.equal(res.headers.get('content-type'), 'application/octet-stream', `${label}: content-type`);
  assert.equal(res.headers.get('accept-ranges'), 'bytes', `${label}: accept-ranges`);
  assert.equal(res.headers.get('content-range'), `bytes ${a}-${b}/${expectedFull.length}`, `${label}: content-range`);
  assert.equal(res.headers.get('content-length'), String(slice.length), `${label}: content-length`);
  assert.equal(res.headers.get('cross-origin-embedder-policy'), 'require-corp', `${label}: coep`);
  assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin', `${label}: coop`);
  assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin', `${label}: corp`);
  assert.equal(body.length, slice.length, `${label}: body length`);
  assert.equal(sha(body), sha(slice), `${label}: sha256 mismatch`);
}

function assert416(res, body, totalLength, label) {
  assert.equal(res.status, 416, `${label}: status`);
  assert.equal(res.headers.get('content-type'), 'application/octet-stream', `${label}: content-type`);
  assert.equal(res.headers.get('content-range'), `bytes */${totalLength}`, `${label}: content-range`);
  assert.equal(res.headers.get('content-length'), '0', `${label}: content-length`);
  assert.equal(body.length, 0, `${label}: empty body`);
}

test('exact 1-byte ranges succeed at start, interior, and len-1 across archives and loose files', async t => {
  const f = fixture(t, { withLoose: true });
  const { archive } = await start(t, { appDir: f.app, folder: f.game, edition: 'hd' });
  const manifest = await (await archive('manifest')).json();

  const targets = [
    ['sku0_client.toc', manifest.files.find(x => x.name === 'sku0_client.toc').id, f.toc],
    ['data_range_00.tre', manifest.files.find(x => x.name === 'data_range_00.tre').id, f.tre],
    ['hd_range_00.tre', manifest.files.find(x => x.name === 'hd_range_00.tre').id, f.hd],
    ['defaultLights.iff', manifest.loose.find(x => x.name === 'defaultLights.iff').id, f.looseData.get('defaultLights.iff')],
    ['texture/range_large.dds', manifest.loose.find(x => x.name === 'texture/range_large.dds').id, f.looseData.get('texture/range_large.dds')],
  ];

  for (const [name, id, data] of targets) {
    const last = data.length - 1;
    const mid = Math.floor(data.length / 2);
    for (const [label, offset] of [['start', 0], ['mid', mid], ['end', last]]) {
      const { res, body } = await fetchRange(archive, id, offset, offset);
      assert206Slice(res, body, data, offset, offset, `${name} ${label} bytes=${offset}-${offset}`);
    }
    // Just past EOF must fail cleanly with 416.
    const pastStart = await fetchRange(archive, id, data.length, data.length);
    assert416(pastStart.res, pastStart.body, data.length, `${name} past-eof start`);
    const pastEnd = await fetchRange(archive, id, last, data.length);
    assert416(pastEnd.res, pastEnd.body, data.length, `${name} past-eof end`);
  }
});

test('exact MAX_RANGE (524288 bytes) returns 206 while MAX_RANGE + 1 returns 416', async t => {
  assert.equal(MAX_RANGE, 524288);
  const f = fixture(t, { withLoose: true });
  const { archive } = await start(t, { appDir: f.app, folder: f.game, edition: 'hd' });
  const manifest = await (await archive('manifest')).json();

  const targets = [
    ['data_range_00.tre', manifest.files.find(x => x.name === 'data_range_00.tre').id, f.tre],
    ['hd_range_00.tre', manifest.files.find(x => x.name === 'hd_range_00.tre').id, f.hd],
    ['texture/range_large.dds', manifest.loose.find(x => x.name === 'texture/range_large.dds').id, f.looseData.get('texture/range_large.dds')],
  ];

  for (const [name, id, data] of targets) {
    const unaligned = 13;
    const validRanges = [
      ['head', 0, MAX_RANGE - 1],
      ['unaligned', unaligned, unaligned + MAX_RANGE - 1],
      ['tail', data.length - MAX_RANGE, data.length - 1],
    ];
    for (const [label, a, b] of validRanges) {
      assert.equal(b - a + 1, MAX_RANGE);
      const { res, body } = await fetchRange(archive, id, a, b);
      assert206Slice(res, body, data, a, b, `${name} ${label} MAX_RANGE`);
    }

    const tooWideRanges = [
      ['head+1', 0, MAX_RANGE],
      ['unaligned+1', unaligned, unaligned + MAX_RANGE],
      ['tail+1', data.length - MAX_RANGE - 1, data.length - 1],
    ];
    for (const [label, a, b] of tooWideRanges) {
      assert.equal(b - a + 1, MAX_RANGE + 1);
      if (a < 0) continue;
      const { res, body } = await fetchRange(archive, id, a, b);
      assert416(res, body, data.length, `${name} ${label} MAX_RANGE+1`);
    }
  }
});

test('concurrent multi-range reads return exact byte slices with zero corruption', async t => {
  const f = fixture(t, { withLoose: true });
  const { archive } = await start(t, { appDir: f.app, folder: f.game, edition: 'hd' });
  const manifest = await (await archive('manifest')).json();

  const tocId = manifest.files.find(x => x.name === 'sku0_client.toc').id;
  const treId = manifest.files.find(x => x.name === 'data_range_00.tre').id;
  const hdId = manifest.files.find(x => x.name === 'hd_range_00.tre').id;
  const mshId = manifest.loose.find(x => x.name === 'appearance/mesh/range_test.msh').id;
  const ddsId = manifest.loose.find(x => x.name === 'texture/range_large.dds').id;
  const msh = f.looseData.get('appearance/mesh/range_test.msh');
  const dds = f.looseData.get('texture/range_large.dds');

  // Overlapping, adjacent, reversed-order, 1-byte, and full MAX_RANGE reads in flight together.
  const jobs = [
    ['tre-head-max', treId, f.tre, 0, MAX_RANGE - 1],
    ['tre-overlap-1', treId, f.tre, 1, 65536],
    ['tre-overlap-2', treId, f.tre, 524280, 524280 + 4095],
    ['tre-boundary-1b-a', treId, f.tre, MAX_RANGE - 1, MAX_RANGE - 1],
    ['tre-boundary-1b-b', treId, f.tre, MAX_RANGE, MAX_RANGE],
    ['tre-mid-max', treId, f.tre, MAX_RANGE - 1024, MAX_RANGE * 2 - 1025],
    ['tre-tail-max', treId, f.tre, f.tre.length - MAX_RANGE, f.tre.length - 1],
    ['tre-tail-1b', treId, f.tre, f.tre.length - 1, f.tre.length - 1],
    ['tre-0-1b', treId, f.tre, 0, 0],
    ['tre-prime-1', treId, f.tre, 7919, 7919 + 12345],
    ['tre-prime-2', treId, f.tre, 104729, 104729 + 99991],
    ['tre-prime-3', treId, f.tre, 900001, 900001 + 262143],
    ['toc-full', tocId, f.toc, 0, f.toc.length - 1],
    ['toc-first-half', tocId, f.toc, 0, 2047],
    ['toc-second-half', tocId, f.toc, 2048, 4095],
    ['toc-last-1b', tocId, f.toc, f.toc.length - 1, f.toc.length - 1],
    ['hd-head-max', hdId, f.hd, 0, MAX_RANGE - 1],
    ['hd-tail-17', hdId, f.hd, MAX_RANGE, f.hd.length - 1],
    ['hd-cross', hdId, f.hd, 17, MAX_RANGE + 16],
    ['msh-full', mshId, msh, 0, msh.length - 1],
    ['msh-mid', mshId, msh, 33333, 99999],
    ['dds-head-max', ddsId, dds, 0, MAX_RANGE - 1],
    ['dds-mid-overlap', ddsId, dds, 250000, 250000 + MAX_RANGE - 1],
    ['dds-tail-max', ddsId, dds, dds.length - MAX_RANGE, dds.length - 1],
    ['dds-last-1b', ddsId, dds, dds.length - 1, dds.length - 1],
  ];

  // Duplicate into two simultaneous waves (50 concurrent range requests total).
  const allJobs = [...jobs, ...jobs.map((j, i) => [`dup-${i}-${j[0]}`, ...j.slice(1)])];
  await Promise.all(
    allJobs.map(async ([label, id, full, a, b]) => {
      const { res, body } = await fetchRange(archive, id, a, b);
      assert206Slice(res, body, full, a, b, label);
    })
  );

  // Full concurrent chunked reassembly of the large TRE matches the whole-file SHA-256.
  const chunkSize = 196608;
  const offsets = [];
  for (let off = 0; off < f.tre.length; off += chunkSize) {
    offsets.push([off, Math.min(off + chunkSize - 1, f.tre.length - 1)]);
  }
  const chunks = await Promise.all(
    offsets.map(async ([a, b]) => {
      const { res, body } = await fetchRange(archive, treId, a, b);
      assert206Slice(res, body, f.tre, a, b, `reassemble ${a}-${b}`);
      return { a, body };
    })
  );
  chunks.sort((x, y) => x.a - y.a);
  const reassembled = Buffer.concat(chunks.map(c => c.body));
  assert.equal(reassembled.length, f.tre.length);
  assert.equal(sha(reassembled), sha(f.tre));
});

test('file size, mtime, inode, and symlink mutations after manifest admission return 409', async t => {
  const cases = [
    [
      'archive size growth (append 1 byte)',
      'data_range_00.tre',
      false,
      path => appendFileSync(path, Buffer.from([0xaa])),
    ],
    [
      'archive size shrink (truncate 1 byte)',
      'data_range_00.tre',
      false,
      path => truncateSync(path, MAX_RANGE * 3 + 776),
    ],
    [
      'archive mtime mutation (same size & content)',
      'data_range_00.tre',
      false,
      path => {
        const past = new Date(Date.now() - 60_000);
        utimesSync(path, past, past);
      },
    ],
    [
      'archive unlink and recreate with identical bytes (new inode)',
      'data_range_00.tre',
      false,
      path => {
        const orig = readFileSync(path);
        unlinkSync(path);
        writeFileSync(path, orig);
      },
    ],
    [
      'archive replaced with symlink to identical bytes',
      'data_range_00.tre',
      false,
      (path, root) => {
        const copy = join(root, 'moved.tre');
        writeFileSync(copy, readFileSync(path));
        unlinkSync(path);
        symlinkSync(copy, path);
      },
    ],
    [
      'loose file size mutation',
      'ui/ui_range_edge.ui',
      true,
      path => appendFileSync(path, Buffer.from([0x55])),
    ],
    [
      'loose file mtime mutation (same size & content)',
      'appearance/mesh/range_test.msh',
      true,
      path => {
        const future = new Date(Date.now() + 60_000);
        utimesSync(path, future, future);
      },
    ],
  ];

  for (const [label, targetName, isLoose, mutate] of cases) {
    await t.test(label, async sub => {
      const f = fixture(sub, { withLoose: isLoose });
      const { archive } = await start(sub, {
        appDir: f.app,
        folder: f.game,
        edition: isLoose ? 'hd' : 'historical',
      });
      const manifest = await (await archive('manifest')).json();
      const targetRow = (isLoose ? manifest.loose : manifest.files).find(x => x.name === targetName);
      const siblingRow = manifest.files.find(x => x.name === 'sku0_client.toc');
      assert.ok(targetRow, 'target row present');
      assert.ok(siblingRow, 'sibling row present');

      // Pre-mutation read succeeds.
      const before = await fetchRange(archive, targetRow.id, 0, Math.min(31, targetRow.bytes - 1));
      assert.equal(before.res.status, 206, `${label}: pre-mutation 206`);

      mutate(join(f.game, targetName), f.root);

      // Post-mutation read MUST return 409 with empty body.
      const after = await fetchRange(archive, targetRow.id, 0, Math.min(31, targetRow.bytes - 1));
      assert.equal(after.res.status, 409, `${label}: post-mutation 409`);
      assert.equal(after.res.headers.get('content-type'), 'application/octet-stream');
      assert.equal(after.body.length, 0, `${label}: empty 409 body`);

      // Unmutated sibling entry continues serving exact bytes.
      const sib = await fetchRange(archive, siblingRow.id, 0, 15);
      assert206Slice(sib.res, sib.body, f.toc, 0, 15, `${label}: unmutated sibling`);
    });
  }
});

test('loose file range reads match exact SHA-256 slices and full chunked reassembly', async t => {
  const f = fixture(t, { withLoose: true });
  const { archive, origin } = await start(t, { appDir: f.app, folder: f.game, edition: 'hd' });
  const manifest = await (await archive('manifest')).json();
  assert.equal(manifest.loose.length, f.looseData.size);

  for (const [name, full] of f.looseData) {
    const row = manifest.loose.find(x => x.name === name);
    assert.ok(row, `${name} listed in manifest.loose`);
    assert.equal(row.bytes, full.length);

    if (full.length <= MAX_RANGE) {
      const whole = await fetchRange(archive, row.id, 0, full.length - 1);
      assert206Slice(whole.res, whole.body, full, 0, full.length - 1, `${name} whole`);
    }

    // Multiple non-trivial slices covering head, interior, and tail.
    const slices = [
      [0, Math.min(7, full.length - 1)],
      [Math.floor(full.length / 3), Math.min(Math.floor(full.length / 3) + 19, full.length - 1)],
      [Math.max(0, full.length - 13), full.length - 1],
    ];
    for (const [a, b] of slices) {
      const { res, body } = await fetchRange(archive, row.id, a, b);
      assert206Slice(res, body, full, a, b, `${name} slice ${a}-${b}`);
    }

    // Chunked sequential reassembly using MAX_RANGE windows must reproduce the full SHA-256.
    const parts = [];
    for (let off = 0; off < full.length; off += MAX_RANGE) {
      const end = Math.min(off + MAX_RANGE - 1, full.length - 1);
      const { res, body } = await fetchRange(archive, row.id, off, end);
      assert206Slice(res, body, full, off, end, `${name} chunk ${off}-${end}`);
      parts.push(body);
    }
    const rebuilt = Buffer.concat(parts);
    assert.equal(rebuilt.length, full.length, `${name} reassembled length`);
    assert.equal(sha(rebuilt), sha(full), `${name} reassembled sha256`);

    // Missing X-SWG-Archive header is refused with 403.
    const bare = await fetch(`${origin}/native/archive/${row.id}`, { headers: { Range: 'bytes=0-0' } });
    assert.equal(bare.status, 403, `${name} missing X-SWG-Archive`);
  }
});

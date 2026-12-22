import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { looseRootSizes, parsePins, validateLoose } from '../lib/native-app.js';

const TOOL = fileURLToPath(new URL('../tools/generate-native-pins.mjs', import.meta.url));
const HEAD_BYTES = 36;
const MAX_INDEX = 8 * 1024 * 1024;
const INT_MAX = 2147483647;
const sha = buf => createHash('sha256').update(buf).digest('hex');

function tempRoot(t) {
  const dir = mkdtempSync(join(tmpdir(), 'swg-pins-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeTre5({ magic = 'EERT5000', indexOffset = 64, sizeA = 24, sizeB = 16, seed = 1, totalBytes } = {}) {
  const indexSize = sizeA + sizeB;
  const bytes = totalBytes ?? Math.max(HEAD_BYTES, indexOffset + indexSize + 16);
  const buf = Buffer.alloc(bytes);
  buf.write(magic, 0, 'latin1');
  buf.writeUInt32LE(indexOffset, 12);
  buf.writeUInt32LE(sizeA, 20);
  buf.writeUInt32LE(sizeB, 28);
  for (let i = HEAD_BYTES; i < bytes; i++) buf[i] = (seed * 37 + i * 13) & 0xff;
  return {
    buf,
    bytes,
    headHash: sha(buf.subarray(0, HEAD_BYTES)),
    indexHash: sha(buf.subarray(indexOffset, indexOffset + indexSize)),
  };
}

function runTool(args) {
  return spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' });
}

function writeLooseFixture(dir, overrides = {}) {
  const expected = [];
  const names = [...looseRootSizes.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (overrides[name] === null) continue;
    const size = overrides[name] ?? looseRootSizes.get(name);
    const buf = Buffer.alloc(size);
    for (let j = 0; j < size; j++) buf[j] = (i * 53 + j * 17 + (j >> 8)) & 0xff;
    writeFileSync(join(dir, name), buf);
    expected.push({ name, bytes: size, sha256: sha(buf) });
  }
  return expected;
}

test('generates indices.json with deterministic v2.9 priorities, hashes, and preserved base rows', t => {
  const root = tempRoot(t);
  const hdDir = join(root, 'hd');
  const pbrDir = join(root, 'pbr');
  mkdirSync(hdDir);
  mkdirSync(pbrDir);

  const stockToc = Buffer.from('stock toc payload\n'.repeat(4));
  const sourceTre = makeTre5({ seed: 2 });
  const staleHd = makeTre5({ seed: 3 });
  const baseRows = [
    {
      name: 'sku0_client.toc',
      role: 'stock',
      priority: 0,
      bytes: stockToc.length,
      head: stockToc.length,
      sha256: sha(stockToc),
    },
    {
      name: 'source_patch_00.tre',
      role: 'source',
      priority: 50,
      bytes: sourceTre.bytes,
      head: HEAD_BYTES,
      sha256: sourceTre.headHash,
      indexHash: sourceTre.indexHash,
    },
    {
      name: 'stale_hd_00.tre',
      role: 'hd',
      priority: 60,
      bytes: staleHd.bytes,
      head: HEAD_BYTES,
      sha256: staleHd.headHash,
      indexHash: staleHd.indexHash,
    },
  ];
  const basePath = join(root, 'base-indices.json');
  writeFileSync(basePath, JSON.stringify(baseRows, null, 2) + '\n', 'utf8');

  // Same name as a preserved source row: scanner must skip it.
  writeFileSync(join(hdDir, 'source_patch_00.tre'), makeTre5({ magic: 'BADMAGIC' }).buf);

  const expectedHd = new Map();
  const expectedRegularPriorities = [
    ...Array.from({ length: 21 }, (_, i) => 60 + i),
    95, 96, 97, 98,
  ];
  for (let i = 0; i < 25; i++) {
    const name = `full_hd_${String(i).padStart(2, '0')}.tre`;
    const tre = makeTre5({ indexOffset: 48 + i, sizeA: 20 + i, sizeB: 12, seed: 10 + i });
    writeFileSync(join(hdDir, name), tre.buf);
    expectedHd.set(name, { priority: expectedRegularPriorities[i], tre });
  }
  const compatName = 'full_hd_compat_source_00.tre';
  const compatTre = makeTre5({ indexOffset: 80, sizeA: 32, sizeB: 16, seed: 77 });
  writeFileSync(join(hdDir, compatName), compatTre.buf);
  expectedHd.set(compatName, { priority: 99, tre: compatTre });

  const expectedPbr = new Map();
  for (let i = 0; i < 10; i++) {
    const name = `pbr_orm_sidecar_${String(i).padStart(2, '0')}.tre`;
    const tre = makeTre5({ indexOffset: 64, sizeA: 16 + i, sizeB: 8, seed: 100 + i });
    writeFileSync(join(pbrDir, name), tre.buf);
    expectedPbr.set(name, { priority: 85 + i, tre });
  }

  const outPath = join(root, 'indices.json');
  const res = runTool(['--base-indices', basePath, '--hd-dir', hdDir, '--pbr-dir', pbrDir, '--out-indices', outPath]);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /indices: wrote 38 validated rows/);

  const raw = readFileSync(outPath, 'utf8');
  const rows = parsePins(raw);
  assert.equal(rows.length, 38);

  const byName = new Map(rows.map(r => [r.name, r]));
  assert.equal(byName.has('stale_hd_00.tre'), false);
  assert.deepEqual(byName.get('sku0_client.toc'), baseRows[0]);
  assert.deepEqual(byName.get('source_patch_00.tre'), baseRows[1]);

  for (const [name, { priority, tre }] of expectedHd) {
    assert.deepEqual(byName.get(name), {
      name,
      role: 'hd',
      priority,
      bytes: tre.bytes,
      head: HEAD_BYTES,
      sha256: tre.headHash,
      indexHash: tre.indexHash,
    }, name);
  }
  for (const [name, { priority, tre }] of expectedPbr) {
    assert.deepEqual(byName.get(name), {
      name,
      role: 'hd',
      priority,
      bytes: tre.bytes,
      head: HEAD_BYTES,
      sha256: tre.headHash,
      indexHash: tre.indexHash,
    }, name);
  }
});

test('keeps existing hd rows from --base-indices when no --hd-dir or --pbr-dir is supplied', t => {
  const root = tempRoot(t);
  const tre = makeTre5({ seed: 5 });
  const baseRows = [
    {
      name: 'base_stock_00.tre',
      role: 'stock',
      priority: 1,
      bytes: tre.bytes,
      head: HEAD_BYTES,
      sha256: tre.headHash,
      indexHash: tre.indexHash,
    },
    {
      name: 'base_hd_00.tre',
      role: 'hd',
      priority: 60,
      bytes: tre.bytes,
      head: HEAD_BYTES,
      sha256: tre.headHash,
      indexHash: tre.indexHash,
    },
  ];
  const basePath = join(root, 'base.json');
  const outPath = join(root, 'out.json');
  writeFileSync(basePath, JSON.stringify(baseRows, null, 2) + '\n', 'utf8');

  const res = runTool(['--base-indices', basePath, '--out-indices', outPath]);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.deepEqual(parsePins(readFileSync(outPath, 'utf8')), baseRows);
});

test('rejects invalid TRE magic', t => {
  const root = tempRoot(t);
  const hdDir = join(root, 'hd');
  mkdirSync(hdDir);
  writeFileSync(join(hdDir, 'full_hd_bad.tre'), makeTre5({ magic: 'EERT4000' }).buf);

  const res = runTool(['--hd-dir', hdDir, '--out-indices', join(root, 'indices.json')]);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /Invalid TRE magic in full_hd_bad\.tre: EERT4000/);
});

test('rejects TRE index larger than 8 MiB, zero-sized, or past EOF', t => {
  const root = tempRoot(t);

  // Index > 8 MiB (using a sparse file so the test stays fast and light).
  const overDir = join(root, 'over');
  mkdirSync(overDir);
  const overPath = join(overDir, 'full_hd_over.tre');
  const overHead = Buffer.alloc(HEAD_BYTES);
  overHead.write('EERT5000', 0, 'latin1');
  overHead.writeUInt32LE(HEAD_BYTES, 12);
  overHead.writeUInt32LE(MAX_INDEX, 20);
  overHead.writeUInt32LE(1, 28);
  writeFileSync(overPath, overHead);
  truncateSync(overPath, HEAD_BYTES + MAX_INDEX + 1);
  const overRes = runTool(['--hd-dir', overDir, '--out-indices', join(root, 'over.json')]);
  assert.notEqual(overRes.status, 0);
  assert.match(overRes.stderr, /TRE index out of bounds in full_hd_over\.tre/);

  // Zero-sized index.
  const zeroDir = join(root, 'zero');
  mkdirSync(zeroDir);
  writeFileSync(join(zeroDir, 'full_hd_zero.tre'), makeTre5({ sizeA: 0, sizeB: 0, totalBytes: 128 }).buf);
  const zeroRes = runTool(['--hd-dir', zeroDir, '--out-indices', join(root, 'zero.json')]);
  assert.notEqual(zeroRes.status, 0);
  assert.match(zeroRes.stderr, /TRE index out of bounds in full_hd_zero\.tre/);

  // Index extends beyond file length.
  const eofDir = join(root, 'eof');
  mkdirSync(eofDir);
  writeFileSync(join(eofDir, 'full_hd_eof.tre'), makeTre5({ indexOffset: 64, sizeA: 64, sizeB: 16, totalBytes: 128 }).buf);
  const eofRes = runTool(['--hd-dir', eofDir, '--out-indices', join(root, 'eof.json')]);
  assert.notEqual(eofRes.status, 0);
  assert.match(eofRes.stderr, /TRE index out of bounds in full_hd_eof\.tre/);
});

test('rejects TRE file size out of bounds (under 36 bytes or over INT_MAX)', t => {
  const root = tempRoot(t);

  const smallDir = join(root, 'small');
  mkdirSync(smallDir);
  writeFileSync(join(smallDir, 'full_hd_small.tre'), Buffer.alloc(HEAD_BYTES - 1));
  const smallRes = runTool(['--hd-dir', smallDir, '--out-indices', join(root, 'small.json')]);
  assert.notEqual(smallRes.status, 0);
  assert.match(smallRes.stderr, /TRE size out of bounds \(35\): full_hd_small\.tre/);

  const hugeDir = join(root, 'huge');
  mkdirSync(hugeDir);
  const hugePath = join(hugeDir, 'full_hd_huge.tre');
  const hugeHead = Buffer.alloc(HEAD_BYTES);
  hugeHead.write('EERT5000', 0, 'latin1');
  writeFileSync(hugePath, hugeHead);
  truncateSync(hugePath, INT_MAX + 1);
  const hugeRes = runTool(['--hd-dir', hugeDir, '--out-indices', join(root, 'huge.json')]);
  assert.notEqual(hugeRes.status, 0);
  assert.match(hugeRes.stderr, new RegExp(`TRE size out of bounds \\(${INT_MAX + 1}\\): full_hd_huge\\.tre`));
});

test('rejects shard priority overflow for full_hd and pbr_orm_sidecar directories', t => {
  const root = tempRoot(t);

  const hdDir = join(root, 'hd');
  mkdirSync(hdDir);
  for (let i = 0; i < 26; i++) {
    writeFileSync(join(hdDir, `full_hd_${String(i).padStart(2, '0')}.tre`), makeTre5({ seed: i }).buf);
  }
  const hdRes = runTool(['--hd-dir', hdDir, '--out-indices', join(root, 'hd.json')]);
  assert.notEqual(hdRes.status, 0);
  assert.match(hdRes.stderr, /Too many full_hd shards \(26 > 25\)/);

  const pbrDir = join(root, 'pbr');
  mkdirSync(pbrDir);
  for (let i = 0; i < 11; i++) {
    writeFileSync(join(pbrDir, `pbr_orm_sidecar_${String(i).padStart(2, '0')}.tre`), makeTre5({ seed: i }).buf);
  }
  const pbrRes = runTool(['--pbr-dir', pbrDir, '--out-indices', join(root, 'pbr.json')]);
  assert.notEqual(pbrRes.status, 0);
  assert.match(pbrRes.stderr, /Priority overflow in .*95 > 94/);
});

test('generates validated loose.json for all four looseRootSizes files', t => {
  const root = tempRoot(t);
  const looseDir = join(root, 'loose');
  mkdirSync(looseDir);
  const expected = writeLooseFixture(looseDir);
  const outPath = join(root, 'loose.json');

  const res = runTool(['--loose-dir', looseDir, '--out-loose', outPath]);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /loose: wrote 4 validated rows/);

  const rows = JSON.parse(readFileSync(outPath, 'utf8'));
  validateLoose(rows, 'hd');
  assert.deepEqual(rows, expected);
});

test('rejects loose root file size mismatch, missing file, and missing --loose-dir', t => {
  const root = tempRoot(t);

  const mismatchDir = join(root, 'mismatch');
  mkdirSync(mismatchDir);
  writeLooseFixture(mismatchDir, { 'pbr_materials.json': looseRootSizes.get('pbr_materials.json') - 1 });
  const mismatchRes = runTool(['--loose-dir', mismatchDir, '--out-loose', join(root, 'm.json')]);
  assert.notEqual(mismatchRes.status, 0);
  assert.match(mismatchRes.stderr, /Loose root file size mismatch for pbr_materials\.json/);

  const missingDir = join(root, 'missing');
  mkdirSync(missingDir);
  writeLooseFixture(missingDir, { 'defaultLights.iff': null });
  // The reviewed root files are optional (not published): a missing one is left out, not an error.
  const missingRes = runTool(['--loose-dir', missingDir, '--out-loose', join(root, 'miss.json')]);
  assert.equal(missingRes.status, 0, missingRes.stderr);
  assert.equal(JSON.parse(readFileSync(join(root, 'miss.json'), 'utf8')).some(r => r.name === 'defaultLights.iff'), false);

  const noDirRes = runTool(['--out-loose', join(root, 'nodir.json')]);
  assert.notEqual(noDirRes.status, 0);
  assert.match(noDirRes.stderr, /--out-loose requires --loose-dir/);
});

test('HD refresh retains approved loose names, rehashes content and admits exact post programs', t => {
  const root = tempRoot(t);
  const base = join(root, 'loose.json'), shader = 'shaders_nextgen/gl07_parity/';
  const roots = writeLooseFixture(root);
  mkdirSync(join(root, 'texture'));
  mkdirSync(join(root, shader), { recursive: true });
  const original = Buffer.alloc(64, 1), current = Buffer.alloc(96, 5);
  writeFileSync(base, JSON.stringify([...roots, { name: 'texture/tile.dds', bytes: 64, sha256: sha(original) }]));
  writeFileSync(join(root, 'texture/tile.dds'), current);
  writeFileSync(join(root, 'texture/unchecked.dds'), current);
  writeFileSync(join(root, shader, 'unlisted.cso'), current);
  const rows = [];
  for (const [file, size, stage] of [
    ['aces_colorgrade_ps30.cso', 8992, 0xffff0300],
    ['fullscreen_quad_vs30.cso', 344, 0xfffe0300],
    ['ssao_fast_ps30.cso', 8540, 0xffff0300],
  ]) {
    const bytes = Buffer.alloc(size);
    bytes.writeUInt32LE(stage, 0);
    bytes.writeUInt32LE(0xffff, size - 4);
    writeFileSync(join(root, shader, file), bytes);
    rows.push({ name: shader + file, bytes: size, sha256: sha(bytes) });
  }
  const args = ['--loose-dir', root, '--base-loose', base, '--out-loose', base];
  const run = runTool(args);
  assert.equal(run.status, 0, run.stderr);
  const updated = readFileSync(base, 'utf8');
  assert.deepEqual(JSON.parse(updated), [...roots, ...rows, { name: 'texture/tile.dds', bytes: 96, sha256: sha(current) }]);

  // Wrong shader stage and missing previously selected files must preserve the old pins.
  writeFileSync(join(root, rows[0].name), Buffer.alloc(rows[0].bytes));
  assert.equal(runTool(args).status, 1);
  assert.equal(readFileSync(base, 'utf8'), updated);
  rmSync(join(root, rows[0].name));
  assert.equal(runTool(args).status, 1);
  assert.equal(readFileSync(base, 'utf8'), updated);
  assert.equal(runTool(['--base-loose', base, '--out-indices', join(root, 'bad.json')]).status, 1);
});

test('a mistyped selection or invalid loose list cannot replace previously validated pins', t => {
  const root = tempRoot(t);
  const loose = join(root, 'loose.json'), indices = join(root, 'indices.json');
  writeFileSync(loose, 'prior loose');
  writeFileSync(indices, 'prior indices');
  const args = ['--loose-dir', root, '--out-loose', loose];
  writeLooseFixture(root);
  for (const extra of [['--base-lose', loose], ['--loose-dir', root], ['--out-indices', loose]]) {
    assert.equal(runTool([...args, ...extra]).status, 1);
    assert.equal(readFileSync(loose, 'utf8'), 'prior loose');
  }
  const dir = join(root, 'hd');
  mkdirSync(dir);
  writeFileSync(join(dir, 'akilleez_hd_core_tex_01.tre'), makeTre5({}).buf);
  writeFileSync(join(root, 'defaultLights.iff'), Buffer.alloc(25));   // wrong size: the loose list is invalid
  const failed = runTool([...args, '--hd-dir', dir, '--out-indices', indices]);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /defaultLights/);
  assert.equal(readFileSync(indices, 'utf8'), 'prior indices');
  assert.equal(readFileSync(loose, 'utf8'), 'prior loose');
});

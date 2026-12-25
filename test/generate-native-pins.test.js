import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePins } from '../lib/native-app.js';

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

// A game folder whose settings mount one empty table and the given archives.
function game(root, archives) {
  const dir = mkdtempSync(join(root, 'game-')), table = Buffer.from('a.tre\0'), head = Buffer.alloc(HEAD_BYTES);
  head.write(' COT1000', 0, 'latin1');
  head.writeUInt32LE(1, 28);
  head.writeUInt32LE(table.length, 32);
  writeFileSync(join(dir, 'sku0_client.toc'), Buffer.concat([head, table]));
  writeFileSync(join(dir, 'a.tre'), makeTre5().buf);
  writeFileSync(join(dir, 'client.cfg'), ['[SharedFile]', 'searchTOC_00_0=sku0_client.toc', ...Object.keys(archives).map((name, i) => `searchTree_00_${i + 1}=${name}`), ''].join('\n'));
  for (const [name, data] of Object.entries(archives)) writeFileSync(join(dir, name), data);
  return dir;
}
const scan = dir => runTool(['--stock-dir', dir, '--out-indices', join(dir, 'indices.json')]);

test('writes the same list again from --base-indices, without rows of another version', t => {
  const root = tempRoot(t), tre = makeTre5({ seed: 5 });
  const row = (name, role, priority) => ({ name, role, priority, bytes: tre.bytes, head: HEAD_BYTES, sha256: tre.headHash, indexHash: tre.indexHash });
  const rows = [row('base_stock_00.tre', 'stock', 1), row('base_source_00.tre', 'source', 8)];
  const base = join(root, 'base.json'), out = join(root, 'out.json');
  writeFileSync(base, JSON.stringify([...rows, row('added_00.tre', 'hd', 60)]));
  const res = runTool(['--base-indices', base, '--out-indices', out]);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.deepEqual(parsePins(readFileSync(out, 'utf8')), rows);
});

test('rejects invalid TRE magic', t => {
  const root = tempRoot(t);
  assert.equal(scan(game(root, { 'good.tre': makeTre5().buf })).status, 0);
  const res = scan(game(root, { 'bad.tre': makeTre5({ magic: 'EERT4000' }).buf }));
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /Invalid TRE magic in bad\.tre: EERT4000/);
});

test('rejects TRE index larger than 8 MiB, zero-sized, or past EOF', t => {
  const root = tempRoot(t);
  // Index > 8 MiB (a sparse file, so the test stays fast and light).
  const head = Buffer.alloc(HEAD_BYTES);
  head.write('EERT5000', 0, 'latin1');
  head.writeUInt32LE(HEAD_BYTES, 12);
  head.writeUInt32LE(MAX_INDEX, 20);
  head.writeUInt32LE(1, 28);
  const over = game(root, { 'over.tre': head });
  truncateSync(join(over, 'over.tre'), HEAD_BYTES + MAX_INDEX + 1);
  for (const [dir, name] of [[over, 'over'], [game(root, { 'zero.tre': makeTre5({ sizeA: 0, sizeB: 0, totalBytes: 128 }).buf }), 'zero'],
    [game(root, { 'eof.tre': makeTre5({ indexOffset: 64, sizeA: 64, sizeB: 16, totalBytes: 128 }).buf }), 'eof']]) {
    const res = scan(dir);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, new RegExp(`TRE index out of bounds in ${name}\\.tre`));
  }
});

test('rejects TRE file size out of bounds (under 36 bytes or over INT_MAX)', t => {
  const root = tempRoot(t), small = scan(game(root, { 'small.tre': Buffer.alloc(HEAD_BYTES - 1) }));
  assert.notEqual(small.status, 0);
  assert.match(small.stderr, /TRE size out of bounds \(35\): small\.tre/);
  const head = Buffer.alloc(HEAD_BYTES);
  head.write('EERT5000', 0, 'latin1');
  const dir = game(root, { 'huge.tre': head });
  truncateSync(join(dir, 'huge.tre'), INT_MAX + 1);
  const huge = scan(dir);
  assert.notEqual(huge.status, 0);
  assert.match(huge.stderr, new RegExp(`TRE size out of bounds \\(${INT_MAX + 1}\\): huge\\.tre`));
});

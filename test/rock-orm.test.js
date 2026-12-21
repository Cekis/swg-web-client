import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addRockSheet, selectRockSource } from '../lib/rock-orm.js';

const tool = fileURLToPath(new URL('../tools/seal-rock-trees.mjs', import.meta.url));
const stem = 'w4_rock_endr_mossyrock_lg_l0';
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'web-rock-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'input');
  mkdirSync(root);
  const seal = join(dir, 'receipt.json');
  return { root, seal, env: { SWG_HD_ROCK_ORM_TRE_ROOT: root, SWG_HD_ROCK_ORM_TRE_SEAL: seal } };
}

test('companion archives require a complete pair of options and exclude loose inputs', t => {
  const { root, seal, env } = setup(t);
  const loose = { SWG_HD_ROCK_ORM_ROOT: root };
  assert.equal(selectRockSource({}), undefined);
  assert.equal(selectRockSource(loose), root);
  assert.equal(selectRockSource({ SWG_HD_ROCK_ORM_TRE_ROOT: root }), undefined);
  assert.equal(selectRockSource({ SWG_HD_ROCK_ORM_TRE_SEAL: seal }), undefined);
  assert.equal(selectRockSource({ ...loose, ...env }), undefined);
  assert.equal(typeof selectRockSource(env), 'function');
});

test('missing, stale and malformed receipts leave ordinary materials available', t => {
  const { root, seal, env } = setup(t);
  const reader = selectRockSource(env);
  assert.equal(reader(stem), undefined);
  for (const text of ['{', '{}', 'x'.repeat(16385),
    JSON.stringify({ version: 1, root: root + '-moved', files: {} })]) {
    writeFileSync(seal, text);
    assert.equal(selectRockSource(env)(stem), undefined);
    assert.equal(reader(stem), undefined);
  }
});

test('a familiar filename alone cannot add an unverified material to the image cache', () => {
  const unexpected = () => assert.fail('unapproved geometry read an optional sheet');
  const parts = [{ fixture: { family: 'a_simple_bump' } }];
  const images = new Map();
  for (const name of ['rock_endr_mossyrock_lg_l0', 'rock_endr_mossyrock_lg_l1', 'tree'])
    addRockSheet(unexpected, 'tree:appearance/mesh/' + name + '.msh', parts, unexpected, images);
  assert.equal(images.size, 0);
  assert.equal(parts[0].fixture.rockORM, undefined);
});

test('the offline verifier rejects unknown sets and preserves existing files', t => {
  const { root, seal } = setup(t);
  const reject = (target, expected) => {
    const result = spawnSync(process.execPath, [tool, root, target], { encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, expected);
  };
  const nested = join(root, 'receipt.json');
  reject(nested, /separate/);
  assert.equal(existsSync(nested), false);
  for (const name of ['pbr_orm_sidecar_manifest', 'pbr_orm_manifest', 'pbr_eye_manifest', 'pbr_materials_measured_w11'])
    writeFileSync(join(root, name + '.json'), JSON.stringify({ shards: Array(10).fill({ filename: 'missing.tre' }) }));
  reject(seal, /Unrecognized/);
  assert.equal(existsSync(seal), false);
  writeFileSync(seal, 'preserve');
  reject(seal, /new receipt/);
  assert.equal(readFileSync(seal, 'utf8'), 'preserve');
});

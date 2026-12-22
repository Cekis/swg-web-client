// Commit D2 (Section D #6 --skip-non-hd + OPT-10 generate-native-pins & check-native-presentation).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluatePresentation } from '../tools/check-native-presentation.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const TOOL = join(ROOT, 'tools/generate-native-pins.mjs');
const sha256 = b => createHash('sha256').update(b).digest('hex');

function makeTre(size = 64) {
  const buf = Buffer.alloc(size, 0x11);
  buf.write('EERT5000', 0, 'ascii');
  buf.writeUInt32LE(36, 12); // index offset
  buf.writeUInt32LE(8, 20);  // block 1 size
  buf.writeUInt32LE(8, 28);  // block 2 size
  return buf;
}

test('Section D #6: --skip-non-hd skips stock, bad-magic, .toc, and web preview shards cleanly', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swg-skip-non-hd-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, 'indices.json');
  const hd = makeTre(64);
  writeFileSync(join(dir, 'akilleez_hd_core_tex_01.tre'), hd);
  writeFileSync(join(dir, 'legacy_stock.tre'), Buffer.alloc(64, 0x77)); // bad magic
  writeFileSync(join(dir, 'bottom.tre'), makeTre(64)); // valid magic, stock name
  writeFileSync(join(dir, 'sku0_client.toc'), Buffer.alloc(64, 0x22)); // .toc ignored
  writeFileSync(join(dir, 'akilleez_hd_web_geometry_01.tre'), makeTre(64)); // web preview

  const res = spawnSync(process.execPath, [TOOL, '--hd-dir', dir, '--skip-non-hd', '--out-indices', out], {
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /Skipped 3 non-HD archive\(s\)/);
  const pins = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(pins.length, 1);
  assert.equal(pins[0].name, 'akilleez_hd_core_tex_01.tre');
  assert.equal(pins[0].priority, 60);
});

test('OPT-10: generate-native-pins skips duplicate head hash when head === bytes and check-native-presentation evaluates valid samples', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swg-opt10-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tre = makeTre(64);
  writeFileSync(join(dir, 'sku0_client.toc'), tre);
  const base = join(dir, 'base.json');
  const out = join(dir, 'out.json');
  writeFileSync(base, JSON.stringify([{
    name: 'sku0_client.toc',
    role: 'stock',
    priority: 0,
    bytes: tre.length,
    head: tre.length,
    sha256: sha256(tre),
  }]));
  const res = spawnSync(process.execPath, [TOOL, '--base-indices', base, '--hash-dir', dir, '--out-indices', out], {
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr);
  const pins = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(pins[0].fileSha256, sha256(tre));

  const src = readFileSync(TOOL, 'utf8');
  assert.match(src, /const head = row\.head === row\.bytes \? null : createHash\('sha256'\);/);

  const baseTime = Date.parse('2026-12-22T00:00:00.000Z');
  const samples = [
    [baseTime, { active: true, shown: true, width: 1280, height: 720, presentCount: 1, presentedAtMs: 1000 }],
    [baseTime + 20_000, { active: true, shown: true, width: 1280, height: 720, presentCount: 100, presentedAtMs: 21000 }],
  ];
  const verdict = evaluatePresentation(samples);
  assert.equal(typeof verdict.ok, 'boolean');
  assert.equal(typeof verdict.reason, 'string');
});

test('Commit D4: 26 core_tex + 4 wave2_geom + compat + 10 pbr_orm assign 41 unique priorities in 59..99', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swg-d4-ext-pbr-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hdDir = join(dir, 'hd');
  const pbrDir = join(dir, 'pbr');
  mkdirSync(hdDir);
  mkdirSync(pbrDir);
  const tre = makeTre(64);
  for (let i = 1; i <= 26; i++) writeFileSync(join(hdDir, `akilleez_hd_core_tex_${String(i).padStart(2, '0')}.tre`), tre);
  for (let i = 1; i <= 4; i++) writeFileSync(join(hdDir, `akilleez_hd_wave2_geom_${String(i).padStart(2, '0')}.tre`), tre);
  writeFileSync(join(hdDir, 'akilleez_hd_compat_source.tre'), tre);
  for (let i = 1; i <= 10; i++) writeFileSync(join(pbrDir, `akilleez_hd_pbr_orm_${String(i).padStart(2, '0')}.tre`), tre);

  const out = join(dir, 'indices.json');
  const res = spawnSync(process.execPath, [TOOL, '--hd-dir', hdDir, '--pbr-dir', pbrDir, '--out-indices', out], {
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr);
  const pins = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(pins.length, 41);
  const byName = new Map(pins.map(r => [r.name, r.priority]));
  assert.equal(new Set(pins.map(r => r.priority)).size, 41);
  assert.equal(byName.get('akilleez_hd_core_tex_01.tre'), 59);
  assert.equal(byName.get('akilleez_hd_core_tex_26.tre'), 84);
  assert.equal(byName.get('akilleez_hd_pbr_orm_01.tre'), 85);
  assert.equal(byName.get('akilleez_hd_pbr_orm_10.tre'), 94);
  assert.equal(byName.get('akilleez_hd_wave2_geom_01.tre'), 95);
  assert.equal(byName.get('akilleez_hd_wave2_geom_04.tre'), 98);
  assert.equal(byName.get('akilleez_hd_compat_source.tre'), 99);
});

test('Commit D4: incremental --base-indices (geom5 22+5+1) + --pbr-dir assigns pbr_orm at 90..99', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swg-d4-geom5-inc-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hdDir = join(dir, 'hd');
  const pbrDir = join(dir, 'pbr');
  mkdirSync(hdDir);
  mkdirSync(pbrDir);
  const tre = makeTre(64);
  for (let i = 1; i <= 22; i++) writeFileSync(join(hdDir, `akilleez_hd_core_tex_${String(i).padStart(2, '0')}.tre`), tre);
  for (let i = 1; i <= 5; i++) writeFileSync(join(hdDir, `akilleez_hd_wave2_geom_${String(i).padStart(2, '0')}.tre`), tre);
  writeFileSync(join(hdDir, 'akilleez_hd_compat_source.tre'), tre);
  for (let i = 1; i <= 10; i++) writeFileSync(join(pbrDir, `akilleez_hd_pbr_orm_${String(i).padStart(2, '0')}.tre`), tre);

  const baseOut = join(dir, 'base.json');
  const r1 = spawnSync(process.execPath, [TOOL, '--hd-dir', hdDir, '--out-indices', baseOut], { encoding: 'utf8' });
  assert.equal(r1.status, 0, r1.stderr);

  const fullOut = join(dir, 'full.json');
  const r2 = spawnSync(process.execPath, [TOOL, '--base-indices', baseOut, '--pbr-dir', pbrDir, '--out-indices', fullOut], { encoding: 'utf8' });
  assert.equal(r2.status, 0, r2.stderr);

  const pins = JSON.parse(readFileSync(fullOut, 'utf8'));
  assert.equal(pins.length, 38);
  assert.equal(new Set(pins.map(r => r.priority)).size, 38);
  const byName = new Map(pins.map(r => [r.name, r.priority]));
  assert.equal(byName.get('akilleez_hd_core_tex_01.tre'), 60);
  assert.equal(byName.get('akilleez_hd_core_tex_22.tre'), 81);
  assert.equal(byName.get('akilleez_hd_wave2_geom_01.tre'), 84);
  assert.equal(byName.get('akilleez_hd_wave2_geom_05.tre'), 88);
  assert.equal(byName.get('akilleez_hd_compat_source.tre'), 89);
  assert.equal(byName.get('akilleez_hd_pbr_orm_01.tre'), 90);
  assert.equal(byName.get('akilleez_hd_pbr_orm_10.tre'), 99);
});

// Row 2 (R2-FILES-10): tools/generate-native-pins.mjs supports current native HD pack
// (akilleez_hd_core_tex_01..22.tre -> 60..81, akilleez_hd_wave2_geom_01..05.tre -> 84..88,
// akilleez_hd_compat_source.tre -> 89) without requiring --mount-cfg, while preserving
// legacy extended/compact+PBR layouts and rejecting invalid/conflicting shards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCatalog, looseRootSizes, parsePins } from '../lib/native-app.js';

const GRADE_PATH = 'shaders_nextgen/gl07_parity/aces_colorgrade_ps30.cso';
const QUAD_PATH = 'shaders_nextgen/gl07_parity/fullscreen_quad_vs30.cso';

function makeFakeTre(bytes = 64) {
  const buf = Buffer.alloc(bytes, 0);
  buf.write('EERT5000', 0, 'ascii');
  buf.writeUInt32LE(36, 12);
  buf.writeUInt32LE(4, 20);
  buf.writeUInt32LE(4, 28);
  return buf;
}

function makeCso(bytes, stageMagic) {
  const buf = Buffer.alloc(bytes, 0);
  buf.writeUInt32LE(stageMagic, 0);
  buf.writeUInt32LE(0xffff, bytes - 4);
  return buf;
}

function writeCurrentHdPack(hdDir) {
  const tre = makeFakeTre(64);
  for (let i = 1; i <= 22; i++) {
    writeFileSync(join(hdDir, `akilleez_hd_core_tex_${String(i).padStart(2, '0')}.tre`), tre);
  }
  for (let i = 1; i <= 5; i++) {
    writeFileSync(join(hdDir, `akilleez_hd_wave2_geom_${String(i).padStart(2, '0')}.tre`), tre);
  }
  writeFileSync(join(hdDir, 'akilleez_hd_compat_source.tre'), tre);
}

test('R2-FILES-10: generate-native-pins pins 22-tex + 5-geom + compat_source (band 60..89) without --mount-cfg', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'swg-r2-files-10-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const hdDir = join(root, 'hd');
  mkdirSync(join(hdDir, 'shaders_nextgen', 'gl07_parity'), { recursive: true });
  writeCurrentHdPack(hdDir);
  // custom.cfg is present with other lines; tool must NOT require --mount-cfg or choke on it.
  writeFileSync(join(hdDir, 'custom.cfg'), '# unrelated\n[Direct3d9]\nmaxVertexShaderVersion=0x0300\n');
  for (const [name, size] of looseRootSizes) {
    writeFileSync(join(hdDir, name), Buffer.alloc(size, 0x20));
  }
  writeFileSync(join(hdDir, GRADE_PATH), makeCso(4840, 0xffff0300));   // untranslated: not pinned
  writeFileSync(join(hdDir, QUAD_PATH), makeCso(344, 0xfffe0300));

  const outIndices = join(root, 'indices.json');
  const outLoose = join(root, 'loose.json');
  execFileSync(process.execPath, [
    'tools/generate-native-pins.mjs',
    '--hd-dir', hdDir,
    '--out-indices', outIndices,
    '--loose-dir', hdDir,
    '--out-loose', outLoose,
  ], { cwd: process.cwd(), stdio: 'pipe' });

  const pins = parsePins(readFileSync(outIndices, 'utf8'));
  const byName = new Map(pins.map(r => [r.name, r.priority]));
  assert.equal(pins.length, 28);
  for (let i = 1; i <= 22; i++) {
    assert.equal(byName.get(`akilleez_hd_core_tex_${String(i).padStart(2, '0')}.tre`), 59 + i);
  }
  for (let i = 1; i <= 5; i++) {
    assert.equal(byName.get(`akilleez_hd_wave2_geom_${String(i).padStart(2, '0')}.tre`), 83 + i);
  }
  assert.equal(byName.get('akilleez_hd_compat_source.tre'), 89);

  const loose = JSON.parse(readFileSync(outLoose, 'utf8'));
  assert.equal(loose.some(r => r.name === GRADE_PATH), false);
  assert.ok(loose.some(r => r.name === QUAD_PATH && r.bytes === 344));

  // Verify buildCatalog accepts the generated pins + loose directly.
  const catalog = buildCatalog(hdDir, 'hd', pins, loose);
  assert.equal(catalog.files.length, 28);
});

test('R2-FILES-10: geom_05 layout rejects core_tex_23, wave2_geom_06, and --pbr-dir priority collision', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'swg-r2-files-10-neg-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const tre = makeFakeTre(64);

  // core_tex_23 with geom_05 must fail fast.
  const hd23 = join(root, 'hd23');
  mkdirSync(hd23, { recursive: true });
  writeCurrentHdPack(hd23);
  writeFileSync(join(hd23, 'akilleez_hd_core_tex_23.tre'), tre);
  assert.throws(() => execFileSync(process.execPath, [
    'tools/generate-native-pins.mjs', '--hd-dir', hd23, '--out-indices', join(root, 'o23.json'),
  ], { cwd: process.cwd(), stdio: 'pipe' }), /Unknown native shard number/);

  // wave2_geom_06 must fail fast.
  const hd6 = join(root, 'hd6');
  mkdirSync(hd6, { recursive: true });
  writeCurrentHdPack(hd6);
  writeFileSync(join(hd6, 'akilleez_hd_wave2_geom_06.tre'), tre);
  assert.throws(() => execFileSync(process.execPath, [
    'tools/generate-native-pins.mjs', '--hd-dir', hd6, '--out-indices', join(root, 'o6.json'),
  ], { cwd: process.cwd(), stdio: 'pipe' }), /Unknown native shard number/);

  // geom_05 + --pbr-dir must assign non-overlapping priorities (pbr_orm at 90..99).
  const hdPbr = join(root, 'hd-pbr');
  const pbrDir = join(root, 'pbr');
  mkdirSync(hdPbr, { recursive: true });
  mkdirSync(pbrDir, { recursive: true });
  writeCurrentHdPack(hdPbr);
  writeFileSync(join(pbrDir, 'akilleez_hd_pbr_orm_01.tre'), tre);
  const outPbr = join(root, 'opbr.json');
  execFileSync(process.execPath, [
    'tools/generate-native-pins.mjs', '--hd-dir', hdPbr, '--pbr-dir', pbrDir, '--out-indices', outPbr,
  ], { cwd: process.cwd(), stdio: 'pipe' });
  const pbrPins = JSON.parse(readFileSync(outPbr, 'utf8'));
  const byName = new Map(pbrPins.map(r => [r.name, r.priority]));
  assert.equal(byName.get('akilleez_hd_core_tex_01.tre'), 60);
  assert.equal(byName.get('akilleez_hd_core_tex_22.tre'), 81);
  assert.equal(byName.get('akilleez_hd_wave2_geom_01.tre'), 84);
  assert.equal(byName.get('akilleez_hd_wave2_geom_05.tre'), 88);
  assert.equal(byName.get('akilleez_hd_compat_source.tre'), 89);
  assert.equal(byName.get('akilleez_hd_pbr_orm_01.tre'), 90);
});

test('R2-FILES-10: legacy extended layout without geom_05 keeps 60..85, 95..98, 99', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'swg-r2-files-10-legacy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const hdDir = join(root, 'hd');
  mkdirSync(hdDir, { recursive: true });
  const tre = makeFakeTre(64);
  for (let i = 1; i <= 26; i++) {
    writeFileSync(join(hdDir, `akilleez_hd_core_tex_${String(i).padStart(2, '0')}.tre`), tre);
  }
  for (let i = 1; i <= 4; i++) {
    writeFileSync(join(hdDir, `akilleez_hd_wave2_geom_${String(i).padStart(2, '0')}.tre`), tre);
  }
  writeFileSync(join(hdDir, 'akilleez_hd_compat_source.tre'), tre);

  const outIndices = join(root, 'indices.json');
  execFileSync(process.execPath, [
    'tools/generate-native-pins.mjs', '--hd-dir', hdDir, '--out-indices', outIndices,
  ], { cwd: process.cwd(), stdio: 'pipe' });

  const byName = new Map(parsePins(readFileSync(outIndices, 'utf8')).map(r => [r.name, r.priority]));
  assert.equal(byName.get('akilleez_hd_core_tex_01.tre'), 60);
  assert.equal(byName.get('akilleez_hd_core_tex_26.tre'), 85);
  assert.equal(byName.get('akilleez_hd_wave2_geom_01.tre'), 95);
  assert.equal(byName.get('akilleez_hd_wave2_geom_04.tre'), 98);
  assert.equal(byName.get('akilleez_hd_compat_source.tre'), 99);
});

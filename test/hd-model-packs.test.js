// HD model packs (wave2_geom 01-06): all there, one missing, one changed, none.
// The gateway mounts all six or none; a player without them still plays with HD textures on
// the original models, and the page says which packs are missing or changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { closeSync, mkdtempSync, openSync, rmSync, unlinkSync, writeFileSync, writeSync, ftruncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { geometry, release } from '../lib/hd-release.js';
import { checkGeometry, selection } from '../lib/hd-library.js';
import { buildCatalog } from '../lib/native-app.js';
import { artworkNotice } from '../public/native/boot.mjs';

const modelsNotice = artworkNotice;

const HEAD = 64;
const sha = b => createHash('sha256').update(b).digest('hex');
const zeroHeadSha = sha(Buffer.alloc(HEAD));
let n = 0;
const mint = () => (++n).toString(16).padStart(32, '0');

// Sparse files of the exact released size: no real pack content is needed or shipped.
function sparse(path, bytes, first = 0) {
  const fd = openSync(path, 'w');
  try {
    ftruncateSync(fd, bytes);
    if (first) writeSync(fd, Buffer.from([first]), 0, 1, 0);
  } finally { closeSync(fd); }
}
function folder(t, { skip = [], change = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'swg-hd-models-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'stock_00.tre'), Buffer.alloc(HEAD));
  for (const pack of geometry.packs) {
    if (skip.includes(pack.name)) continue;
    sparse(join(dir, pack.name), pack.bytes, change.includes(pack.name) ? 1 : 0);
  }
  return dir;
}
const rows = [
  { name: 'stock_00.tre', role: 'stock', priority: 0, bytes: HEAD, head: HEAD, sha256: zeroHeadSha },
  ...geometry.packs.map((pack, i) => ({ name: pack.name, role: 'hd', priority: 87 + i, bytes: pack.bytes, head: HEAD,
    sha256: zeroHeadSha, fileSha256: pack.sha256 })),
];
const names = catalog => catalog.files.map(f => f.name);
const headers = value => new Headers(value === undefined ? {} : { 'X-SWG-HD-Models': value });
const hd = { edition: 'hd' };
const [g1, g2, g3, g4, g5, g6] = geometry.packs.map(p => p.name);

test('the six packs are pinned with their sizes and digests and have no download entry yet', () => {
  assert.deepEqual(geometry.packs.map(p => [p.name, p.bytes, p.files]), [
    [g1, 1999264028, 10758], [g2, 1999412371, 8578], [g3, 1999725447, 5240], [g4, 1998013442, 4849], [g5, 1999216103, 6701], [g6, 568512247, 6719]]);
  assert.deepEqual(geometry.packs.map(p => p.sha256.slice(0, 8)), ['9ad86a04', '514c860c', '249d0640', 'd59e7fb2', '4f206c4f', '0aab04ad']);
  assert.equal(geometry.published, false);
  for (const tier of ['starter', 'core', 'full'])
    assert.ok(!selection(tier).rows.some(row => /wave2_geom/.test(row.name)), tier);
  assert.ok(!JSON.stringify(release).includes('wave2_geom'));
  // hd-library accepts the names in a catalog and refuses any other geometry pack.
  const row = { ...geometry.packs[0] };
  assert.equal(selection('core', { tag: 't', core: [row] }).rows[0].name, g1);
  for (const bad of ['akilleez_hd_wave2_geom_07.tre', 'akilleez_hd_wave2_geom_1.tre', 'wave2_geom_01.tre'])
    assert.throws(() => selection('core', { tag: 't', core: [{ ...row, name: bad }] }), /HD library changed/);
});

test('all six present: every pack mounts and the page says nothing', t => {
  const catalog = buildCatalog(folder(t), 'hd', rows, undefined, mint);
  assert.deepEqual(names(catalog), ['stock_00.tre', g1, g2, g3, g4, g5, g6]);
  assert.deepEqual(catalog.geometry, { state: 'complete', missing: [], changed: [], of: 6 });
  assert.equal(modelsNotice(hd, headers('complete')), '');
  const report = checkGeometry(folder(t), { full: false });
  assert.equal(report.state, 'complete');
  assert.match(report.message, /^All 6 HD model packs are present and match the release\.$/);
});

test('one missing: no pack mounts, the game still starts, and the page names the missing pack', t => {
  const dir = folder(t, { skip: [g2] });
  const catalog = buildCatalog(dir, 'hd', rows, undefined, mint);
  assert.deepEqual(names(catalog), ['stock_00.tre']);
  assert.deepEqual(catalog.geometry, { state: 'partial', missing: [g2], changed: [], of: 6 });
  assert.equal(modelsNotice(hd, headers('missing=02;changed=')),
    ' Missing HD model pack: akilleez_hd_wave2_geom_02.tre. Using HD textures on the original models.');
  const report = checkGeometry(dir, { full: false });
  assert.deepEqual([report.state, report.missing], ['partial', [g2]]);
  assert.match(report.message, /^akilleez_hd_wave2_geom_02\.tre is missing\. The game uses HD textures on the original models until all 6 packs are present\.$/);
});

test('one changed: the changed pack is refused with the rest, and the page names it', t => {
  const dir = folder(t, { change: [g3] });
  const catalog = buildCatalog(dir, 'hd', rows, undefined, mint);
  assert.deepEqual(names(catalog), ['stock_00.tre']);
  assert.deepEqual(catalog.geometry, { state: 'partial', missing: [], changed: [g3], of: 6 });
  assert.equal(modelsNotice(hd, headers('missing=;changed=03')),
    ' Not the released file: akilleez_hd_wave2_geom_03.tre. Using HD textures on the original models.');
  // hd-library: a wrong size is named with both sizes; a full check names a wrong digest.
  const short = folder(t, { skip: [g1] });
  sparse(join(short, g1), geometry.packs[0].bytes - 1);
  assert.match(checkGeometry(short, { full: false }).problems[0],
    /^akilleez_hd_wave2_geom_01\.tre is not the released pack: 1,999,264,027 bytes, expected 1,999,264,028\.$/);
  const small = mkdtempSync(join(tmpdir(), 'swg-hd-models-small-'));
  t.after(() => rmSync(small, { recursive: true, force: true }));
  writeFileSync(join(small, 'a.tre'), 'released');
  writeFileSync(join(small, 'b.tre'), 'tampered');
  const packs = [{ name: 'a.tre', bytes: 8, sha256: sha('released') }, { name: 'b.tre', bytes: 8, sha256: sha('released') }];
  const full = checkGeometry(small, { packs });
  assert.deepEqual([full.state, full.ok, full.wrong], ['partial', ['a.tre'], ['b.tre']]);
  assert.equal(full.problems[0], 'b.tre is not the released pack: its SHA-256 differs.');
});

test('none installed: the game starts with HD textures on the original models and the page says so', t => {
  const dir = folder(t, { skip: [g1, g2, g3, g4, g5, g6] });
  const catalog = buildCatalog(dir, 'hd', rows, undefined, mint);
  assert.deepEqual(names(catalog), ['stock_00.tre']);
  assert.deepEqual(catalog.geometry, { state: 'none', missing: [g1, g2, g3, g4, g5, g6], changed: [], of: 6 });
  assert.equal(modelsNotice(hd, headers('missing=01,02,03,04;changed=')),
    ' The HD model packs are not installed (akilleez_hd_wave2_geom_01.tre, akilleez_hd_wave2_geom_02.tre, ' +
    'akilleez_hd_wave2_geom_03.tre, akilleez_hd_wave2_geom_04.tre). Using HD textures on the original models.');
  const report = checkGeometry(dir, { full: false });
  assert.equal(report.state, 'none');
  assert.equal(report.message, 'The HD model packs are not installed. The game uses HD textures on the original models until all 6 packs are present.');
  // Historical never looks at them; a package without geometry pins reports nothing.
  assert.equal(buildCatalog(dir, 'historical', rows, undefined, mint).geometry, undefined);
  assert.equal(buildCatalog(dir, 'hd', rows.slice(0, 1), undefined, mint).geometry, undefined);
  for (const bad of [undefined, 'missing=07;changed=', 'missing=;changed=', 'missing=01;changed=../x', 'missing=01;changed=02;x'])
    assert.equal(modelsNotice(hd, headers(bad)), '', String(bad));
  assert.equal(modelsNotice({ edition: 'historical' }, headers('missing=01;changed=')), '');
});

test('six model packs: 05 and 06 are accepted names, and the notice counts the set the gateway reports', () => {
  const row = { ...geometry.packs[0] };
  for (const n of ['05', '06'])
    assert.equal(selection('core', { tag: 't', core: [{ ...row, name: 'akilleez_hd_wave2_geom_' + n + '.tre' }] }).rows[0].name, 'akilleez_hd_wave2_geom_' + n + '.tre');
  const six = ['01', '02', '03', '04', '05', '06'];
  assert.equal(modelsNotice(hd, headers('missing=' + six.join(',') + ';changed=;of=6')),
    ' The HD model packs are not installed (' + six.map(n => 'akilleez_hd_wave2_geom_' + n + '.tre').join(', ') + '). Using HD textures on the original models.');
  // four of six missing is not "not installed"; an older gateway without `of` still means a set of four
  assert.equal(modelsNotice(hd, headers('missing=01,02,03,04;changed=;of=6')),
    ' Missing HD model packs: akilleez_hd_wave2_geom_01.tre, akilleez_hd_wave2_geom_02.tre, akilleez_hd_wave2_geom_03.tre, ' +
    'akilleez_hd_wave2_geom_04.tre. Using HD textures on the original models.');
  assert.match(modelsNotice(hd, headers('missing=01,02,03,04;changed=')), /^ The HD model packs are not installed/);
  assert.equal(modelsNotice(hd, headers('missing=05;changed=06;of=6')),
    ' Missing HD model pack: akilleez_hd_wave2_geom_05.tre. Not the released file: akilleez_hd_wave2_geom_06.tre. Using HD textures on the original models.');
  for (const bad of ['missing=01,01;changed=;of=6', 'missing=01,02;changed=03;of=2', 'missing=07;changed=;of=6', 'missing=01;changed=;of=7'])
    assert.equal(modelsNotice(hd, headers(bad)), '', bad);
});

test('six model packs: the gateway reports the size of the pinned set', t => {
  const dir = folder(t, { skip: [g2] });
  const catalog = buildCatalog(dir, 'hd', rows, undefined, mint);
  assert.equal(catalog.geometry.of, geometry.packs.length);
});

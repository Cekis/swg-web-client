// The seven fixed HD loose files (defaultLights.iff, pbr_materials.json, reverb_zones.json,
// footstep_surface_map.json and three gl07_parity .cso programs) are not published, and
// defaultLights.iff is an original file. A player's install without them must still start:
// the gateway skips a pinned fixed file that is absent, still refuses one that is present but
// different, and still requires every other loose override. The pin tool no longer demands them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCatalog, looseProgramSizes, looseRootSizes } from '../lib/native-app.js';

const sha = b => createHash('sha256').update(b).digest('hex');
const HEAD = Buffer.alloc(64);
const rows = [{ name: 'stock_00.tre', role: 'stock', priority: 0, bytes: 64, head: 64, sha256: sha(HEAD) }];
function cso(bytes, magic) {
  const b = Buffer.alloc(bytes);
  b.writeUInt32LE(magic, 0);
  b.writeUInt32LE(0xffff, bytes - 4);
  return b;
}
const fixed = new Map([
  ...[...looseRootSizes].map(([n, size]) => [n, Buffer.alloc(size, 7)]),
  ...[...looseProgramSizes].map(([n, size]) => [n, cso(size, n.endsWith('_vs30.cso') ? 0xfffe0300 : 0xffff0300)]),
]);
const texture = ['texture/ours.dds', Buffer.alloc(128, 3)];
const pins = [...fixed, texture].map(([name, data]) => ({ name, bytes: data.length, sha256: sha(data) }))
  .sort((a, b) => (a.name < b.name ? -1 : 1));
function install(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'swg-loose-optional-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'stock_00.tre'), HEAD);
  for (const [name, data] of files) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), data);
  }
  return dir;
}
const looseNames = catalog => JSON.parse(catalog.manifest).loose?.map(r => r.name) ?? [];

test('a player without any of the seven files starts; only the files present are served', t => {
  const none = buildCatalog(install(t, [texture]), 'hd', rows, pins);
  assert.deepEqual(looseNames(none), ['texture/ours.dds']);
  const some = buildCatalog(install(t, [texture, ...[...fixed].slice(4)]), 'hd', rows, pins);
  assert.deepEqual(looseNames(some), [...[...fixed.keys()].slice(4), 'texture/ours.dds'].sort());
  const all = buildCatalog(install(t, [texture, ...fixed]), 'hd', rows, pins);
  assert.equal(looseNames(all).length, 8);
});

test('a fixed file that is present but different, or a missing ordinary override, is still refused', t => {
  const changed = [...fixed].map(([n, d]) => [n, n === 'reverb_zones.json' ? Buffer.alloc(d.length, 9) : d]);
  assert.throws(() => buildCatalog(install(t, [texture, ...changed]), 'hd', rows, pins), /required local archive/);
  assert.throws(() => buildCatalog(install(t, [...fixed]), 'hd', rows, pins), /required local archive|ENOENT/);
});

test('the pin tool writes loose.json without the root files and refuses an empty selection plainly', t => {
  const work = mkdtempSync(join(tmpdir(), 'swg-loose-tool-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const programs = join(work, 'install');
  for (const [name, data] of [...fixed].slice(4)) {
    mkdirSync(dirname(join(programs, name)), { recursive: true });
    writeFileSync(join(programs, name), data);
  }
  const tool = fileURLToPath(new URL('../tools/generate-native-pins.mjs', import.meta.url));
  const out = join(work, 'loose.json');
  const ok = spawnSync(process.execPath, [tool, '--loose-dir', programs, '--out-loose', out], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')).map(r => r.name), [...looseProgramSizes.keys()].sort());
  const empty = join(work, 'empty');
  mkdirSync(empty);
  const bad = spawnSync(process.execPath, [tool, '--loose-dir', empty, '--out-loose', join(work, 'x.json')], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /No loose files to pin/);
  assert.equal(bad.stderr.includes(empty), false);
});

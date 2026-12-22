import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildCatalog, validateLoose } from '../lib/native-app.js';
import { bindArchives } from '../public/native/boot.mjs';

const path = 'shaders_nextgen/gl07_parity/';
const programs = [
  ['aces_colorgrade_ps30.cso', 8992, 0xffff0300],
  ['fullscreen_quad_vs30.cso', 344, 0xfffe0300],
  ['ssao_fast_ps30.cso', 8540, 0xffff0300],
];
const hash = data => createHash('sha256').update(data).digest('hex');

function register(catalog) {
  const seen = [], HEAPU8 = new Uint8Array(512);
  bindArchives({
    HEAPU8,
    _malloc: () => 8n, _free() {}, _swg_archive_count: () => 0,
    _swg_archive_add(ptr, id, bytes) {
      assert.equal(typeof ptr, 'bigint');
      const at = Number(ptr);
      seen.push([new TextDecoder().decode(HEAPU8.subarray(at, HEAPU8.indexOf(0, at))), bytes]);
      return 1;
    },
    _swg_archive_seal: () => seen.length,
  }, catalog);
  return seen;
}

test('the three reviewed GL07 programs reach Memory64 and stay out of Historical', t => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'hd-programs-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, path), { recursive: true });
  const toc = Buffer.alloc(64, 4);
  const stock = [{ name: 'sku0_client.toc', bytes: 64, head: 64, role: 'stock', priority: 0, sha256: hash(toc) }];
  writeFileSync(join(folder, stock[0].name), toc);
  function put([file, bytes, stage], end = 0xffff) {
    const name = path + file, data = Buffer.alloc(bytes);
    data.writeUInt32LE(stage, 0);
    data.writeUInt32LE(end, bytes - 4);
    writeFileSync(join(folder, name), data);
    return { name, bytes, sha256: hash(data) };
  }
  const rows = programs.map(p => put(p));
  const hd = JSON.parse(buildCatalog(folder, 'hd', stock, rows).manifest);
  const original = JSON.parse(buildCatalog(folder, 'historical', stock).manifest);
  assert.deepEqual(register(hd), [['sku0_client.toc', 64], ...rows.map(r => [r.name, r.bytes])]);
  assert.deepEqual(register(original), [['sku0_client.toc', 64]]);
  assert.throws(() => register({ ...original, loose: hd.loose }), /loose file selection/);
  for (const row of [{ name: path + 'other.cso' }, { bytes: 8991 }, { name: path + '../aces_colorgrade_ps30.cso' }]) {
    const bad = [{ ...hd.loose[0], ...row }];
    assert.throws(() => register({ ...hd, loose: bad }), /loose file row/);
    assert.throws(() => validateLoose(bad, 'hd'), /loose file row/);
  }
  // Even a matching digest cannot make a vertex shader valid in a pixel slot.
  const wrong = put([programs[0][0], programs[0][1], 0xfffe0300]);
  assert.throws(() => buildCatalog(folder, 'hd', stock, [wrong]), /unavailable/);
  const incomplete = put(programs[0], 0);
  assert.throws(() => buildCatalog(folder, 'hd', stock, [incomplete]), /unavailable/);
  put(programs[0]);
  assert.throws(() => buildCatalog(folder, 'hd', stock, [incomplete]), /unavailable/);
});

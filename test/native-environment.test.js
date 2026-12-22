import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createNativeApp } from '../lib/native-app.js';
import { environmentPreset, environmentProfiles, ENVIRONMENT_TAIL } from '../lib/native-environment.js';

import { names, terrain, make, bytes, fixture, keys, shaderParts, both } from '../tools/native-environment-fixture.mjs';

test('terrain settings stay together and require a matching shader', () => {
  for (const key of names) assert.equal(environmentPreset(make(names.filter(k => k !== key))), null);
  for (const shader of ['', terrain.split('\n')[0], terrain.replace('\n', '\0')])
    assert.equal(environmentPreset(make(names, shader)), null);
  assert.equal(environmentPreset(Buffer.concat([Buffer.alloc(ENVIRONMENT_TAIL), bytes])), null);
  const lines = environmentPreset(bytes).trim().split(/\n+/);
  assert.deepEqual(lines.map(l => l.split('=')[0].replace(/^\[|\]$/g, '')), names);
  assert.deepEqual(lines.filter(l => l.includes('=')).map(l => Number(l.split('=')[1])),
    [85, 1, 90, ...Array(10).fill(1), 16, 1, 1, 4]);
});

function gateway(t, { stockOnly = false, flags = 7, extra } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'terrain-option-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const wasm = join(folder, 'SwgClient.wasm');
  writeFileSync(join(folder, 'SwgClient.mjs'), '');
  writeFileSync(wasm, fixture(flags, extra));
  for (const path of ['terrain.cfg', 'materials.cfg']) writeFileSync(join(folder, path), 'foreign');
  writeFileSync(join(folder, 'client.cfg'), '[SharedFile]\nsearchTree_00_0=stock.tre\n');
  const file = Buffer.alloc(64);
  const pins = (stockOnly ? ['stock'] : ['stock', 'hd']).map((role, priority) => {
    const name = role + '.tre';
    writeFileSync(join(folder, name), file);
    return { name, role, priority, bytes: file.length, head: file.length,
      sha256: createHash('sha256').update(file).digest('hex') };
  });
  const state = { ready: true, edition: 'hd', folder };
  const route = createNativeApp({ appDir: folder, game: { status: async () => state }, pins: JSON.stringify(pins) });
  async function get(path, id) {
    const headers = { host: '127.0.0.1:41121', 'x-swg-archive': 'range-v1', 'x-swg-boot': id };
    const req = { method: 'GET', headers, url: '/native/' + path,
      socket: { localPort: 41121, remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' } };
    const response = {};
    await route(req, { writeHead(status, headers) {
      response.status = status;
      if (headers['X-SWG-Materials']) response.materials = headers['X-SWG-Materials'];
    }, end(body) { response.body = String(body); } });
    return response;
  }
  const launch = async () => JSON.parse((await get('config.json')).body);
  return { launch, get, wasm, state };
}

test('the HD terrain option requires the current Memory64 build and a loaded remaster catalog', async t => {
  const { launch, get, wasm, state } = gateway(t);
  const config = await launch();
  const id = config.bootId;
  assert.equal((await get('terrain.cfg', id)).status, 404);
  assert.equal((await get('archive/manifest', id)).status, 200);
  assert.equal((await get('terrain.cfg')).status, 409);
  assert.equal((await get('terrain.cfg', '0'.repeat(32))).status, 409);
  assert.equal((await get('cfg/terrain.cfg', id)).status, 404);
  for (const response of await Promise.all([get('terrain.cfg', id), get('terrain.cfg', id)]))
    assert.deepEqual(response, { status: 200, body: environmentPreset(bytes) });
  assert.deepEqual(await launch(), config);
  writeFileSync(wasm, fixture(7, make(names, 'unavailable')));
  assert.equal((await get('terrain.cfg', id)).status, 409);
  const replacement = await launch();
  assert.notEqual(replacement.bootId, id);
  assert.equal((await get('terrain.cfg', replacement.bootId)).status, 404);
  writeFileSync(wasm, fixture());
  state.edition = 'historical';
  const stock = await launch();
  assert.equal((await get('archive/manifest', stock.bootId)).status, 200);
  assert.equal((await get('terrain.cfg', stock.bootId)).status, 404);
});

test('an older client and a stock-only install never advertise enhanced terrain', async t => {
  for (const options of [{ stockOnly: true }, { flags: 3 }]) {
    const { launch, get } = gateway(t, options);
    const { bootId } = await launch();
    assert.equal((await get('archive/manifest', bootId)).status, 200);
    assert.equal((await get('terrain.cfg', bootId)).status, 404);
  }
});

test('the material option requires all 23 switches and one complete program', () => {
  const { materials, terrain } = environmentProfiles(both());
  assert.equal(terrain, environmentPreset(bytes));
  assert.equal(materials, terrain + keys.map(key => key + '=1\n').join(''));
  assert.ok(materials.length <= 1024);
  assert.ok(terrain.endsWith('[NextGen/Materials]\ngroundIrradiance=1\ngroundFilter=1\ngroundFilterMode=4\n'));
  for (const missing of keys) assert.equal(environmentProfiles(both(keys.filter(k => k !== missing))).materials, null);
  for (const missing of shaderParts)
    assert.equal(environmentProfiles(both(keys, shaderParts.filter(k => k !== missing).join(' '))).materials, null);
  const older = { terrain, materials: null };
  for (const invalid of [bytes, both(keys, shaderParts.join('\0')), both().subarray(0, -1)])
    assert.deepEqual(environmentProfiles(invalid), older);
  assert.deepEqual(environmentProfiles(both().subarray(bytes.length)), { terrain: null, materials: null });
});

test('the material preset is generated only for this boot and never accepts a cfg from disk', async t => {
  const { get, launch, state, wasm } = gateway(t, { extra: both() });
  const { bootId } = await launch();
  assert.equal((await get('materials.cfg', bootId)).status, 404);
  assert.equal((await get('archive/manifest', bootId)).status, 200);
  assert.equal((await get('materials.cfg')).status, 409);
  assert.equal((await get('cfg/materials.cfg', bootId)).status, 404);
  const { terrain, materials } = environmentProfiles(both());
  const replies = await Promise.all(['terrain.cfg', 'materials.cfg'].map(k => get(k, bootId)));
  assert.deepEqual(replies, [terrain, materials].map(body => ({ status: 200, materials: '1', body })));
  writeFileSync(wasm, fixture());
  assert.equal((await get('materials.cfg', bootId)).status, 409);
  const original = await launch();
  assert.deepEqual(await get('terrain.cfg', original.bootId), { status: 200, body: terrain });
  assert.equal((await get('materials.cfg', original.bootId)).status, 404);
  writeFileSync(wasm, fixture(7, both()));
  state.edition = 'historical';
  const stock = await launch();
  assert.equal((await get('archive/manifest', stock.bootId)).status, 200);
  assert.equal((await get('materials.cfg', stock.bootId)).status, 404);
  for (const option of [{ stockOnly: true }, { flags: 3 }]) {
    const g = gateway(t, { ...option, extra: both() });
    const id = (await g.launch()).bootId;
    assert.equal((await g.get('archive/manifest', id)).status, 200);
    assert.equal((await g.get('materials.cfg', id)).status, 404);
  }
});

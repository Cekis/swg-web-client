import { strict as assert } from 'node:assert';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { keys } from '../tools/native-environment-fixture.mjs';
import { boot } from '../public/native/boot.mjs';

test('the graphics link stages a one-launch profile after all installed configs', async t => {
  const saved = ['crossOriginIsolated', '__swgBootTelemetry', '__swgScreenSnapshot', '__terrainModule']
    .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  globalThis.crossOriginIsolated = true;
  const hook = registerHooks({ resolve(s, ctx, next) {
    if (s !== '/native/terrain-test.mjs') return next(s, ctx);
    return { shortCircuit: true, url: 'data:text/javascript,export default () => globalThis.__terrainModule' };
  } });
  t.after(() => hook.deregister());
  const preset = '[ClientTerrain]\nmaterialRepeat=1\n[NextGen/Renderer]\nanisotropyLevel=16\n';
  const installed = '[NextGen/Renderer]\nanisotropyLevel=4\n';
  const decoder = new TextDecoder();
  const extra = keys.map(k => k + '=1\n').join('');
  const full = preset + extra;
  const headers = { 'X-SWG-Materials': '1' };
  let config, calls, staged, invoked, corrupted, available, supports, fault;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const name = url.slice('/native/'.length);
    calls.push(name);
    if (name === 'config.json') return Response.json(config);
    assert.equal(options.headers['X-SWG-Boot'], config.bootId);
    if (name === 'archive/manifest') return Response.json({ version: 1, edition: config.edition, files: [
      { name: 'sku0_client.toc', id: 'a'.repeat(32), bytes: 48, priority: 0 },
    ] });
    if (name === 'terrain.cfg') return available
      ? new Response(preset, { headers: supports ? headers : {} }) : new Response(null, { status: 404 });
    if (name === 'materials.cfg') {
      assert.equal(options.mode, 'same-origin');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      if (fault === 'expired') return new Response(null, { status: 409 });
      if (fault === 'header') return new Response(full);
      return new Response(fault ?? full, { headers });
    }
    if (name === 'cfg/nextgen.cfg') return new Response(installed);
    throw Error('unexpected request ' + name);
  });
  async function run({ hash = '#graphics', hd = true, memory64 = true, choice = 'terrain', missing, changed,
    capable = false, broken } = {}) {
    supports = capable;
    fault = broken;
    const edition = hd ? 'hd' : 'historical';
    config = { ready: true, edition, memory64, bootId: 'b'.repeat(32), entry: 'terrain-test.mjs',
      profileNamespace: 'swg-v1-' + edition + '-123456789abc', cfgs: hd ? ['nextgen.cfg'] : [],
      args: Object.freeze(hd ? ['--', '@custom.cfg', '@remaster_gfx.cfg'] : ['--']),
      archives: true, present: 'canvas', udp: 'ws://127.0.0.1:41121/udp' };
    calls = [];
    invoked = null;
    staged = new Map();
    corrupted = changed;
    available = !missing;
    globalThis.__terrainModule = {
      FS: { mkdir() {}, chdir() {}, writeFile(name, data) { staged.set(name, data); },
        readFile(name) { return corrupted ? Uint8Array.of(1) : staged.get(name); } },
      callMain(args) { invoked = args; },
      HEAPU8: new Uint8Array(512), _malloc: () => 64, _free() {},
      _swg_archive_count: () => 0, _swg_archive_seal: () => 1, _swg_archive_add: () => 1,
    };
    const controls = { status: { classList: { toggle() {} } }, 'graphics-note': {},
      'terrain-current': {}, 'terrain-hd': {}, 'materials-hd': {},
      graphics: {
        addEventListener(name, fn) { assert.equal(name, 'close'); this.finish = fn; },
        showModal() {
          const active = hd && memory64 && available;
          assert.equal(controls['terrain-hd'].disabled, !active);
          const usable = active && capable;
          assert.equal(controls['materials-hd'].disabled, !usable);
          if (choice === 'escape') this.finish();
          else if (choice === 'materials' && usable) controls['materials-hd'].onclick();
          else controls[choice === 'terrain' && active ? 'terrain-hd' : 'terrain-current'].onclick();
        },
        close(value) { this.returnValue = value; this.finish(); },
      } };
    await boot({ location: { hash }, getElementById: id => controls[id] ?? { focus() {} } });
  }
  await run();
  assert.deepEqual(invoked, [...config.args, '@hd_environment.cfg']);
  assert.equal(decoder.decode(staged.get('/swg/hd_environment.cfg')), preset);
  assert.equal(decoder.decode(staged.get('/swg/nextgen.cfg')), installed);
  assert.equal(calls.includes('materials.cfg'), false);
  await run({ capable: true });
  assert.equal(calls.includes('materials.cfg'), false);
  assert.equal(decoder.decode(staged.get('/swg/hd_environment.cfg')), preset);
  await run({ capable: true, choice: 'materials' });
  assert.equal(calls.filter(name => name === 'materials.cfg').length, 1);
  assert.deepEqual(invoked, [...config.args, '@hd_environment.cfg']);
  assert.equal(decoder.decode(staged.get('/swg/hd_environment.cfg')), full);
  assert.equal(decoder.decode(staged.get('/swg/nextgen.cfg')), installed);
  for (const broken of ['expired', 'header', '', preset, full.slice(1), full + 'x',
    full.replace('Repeat=1', 'Repeat=0'), full.replace('sceneRadiance=1', 'sceneRadiance=0'),
    full.replace('remasterBrdf', 'materialHack'), full + 'x'.repeat(1024)]) {
    await assert.rejects(run({ capable: true, choice: 'materials', broken }), /materials profile/i);
    assert.equal(invoked, null);
    assert.equal(staged.size, 0);
  }
  await assert.rejects(run({ capable: true, choice: 'materials', changed: true }), /mounted terrain/);
  assert.equal(invoked, null);
  for (const args of [{ choice: 'materials', capable: false }, { hash: '' }, { hash: '#graphics=terrain' }, { hd: false }, { memory64: false },
    { choice: 'escape' }, { choice: 'installed' }, { missing: true }]) {
    await run({ capable: true, ...args });
    assert.equal(calls.includes('materials.cfg'), false);
    assert.deepEqual(invoked, config.args);
    assert.equal(staged.has('/swg/hd_environment.cfg'), false);
    if (args.hd === false) {
      assert.equal(staged.has('/swg/nextgen.cfg'), false);
      assert.equal(invoked.includes('@nextgen.cfg'), false);
    } else {
      assert.equal(invoked.includes('@nextgen.cfg'), false);
      assert.equal(decoder.decode(staged.get('/swg/nextgen.cfg')), installed);
    }
    if (args.hd === false || args.memory64 === false || 'hash' in args)
      assert.equal(calls.includes('terrain.cfg'), false);
  }
  await assert.rejects(run({ changed: true }), /mounted terrain/);
  assert.equal(invoked, null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import vm from 'node:vm';
import { attachUserProfile } from '../public/native/boot.mjs';

for (const edition of ['historical', 'source']) {
  test(edition + ' supplies its reserved root names before restoring the user profile', async () => {
    const profileNamespace = 'swg-v1-' + (edition === 'source' ? 'hd' : edition) + '-0123456789ab';
    const inputs = { 'options.cfg': Uint8Array.of(7), 'user.cfg': Uint8Array.of(3) };
    const reserved = edition === 'historical'
      ? ['historical.cfg', 'custom.cfg', 'remaster_gfx.cfg', 'nextgen.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg']
      : ['historical.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg', 'custom.cfg', 'remaster_gfx.cfg'];
    const calls = [];
    const SWGUSERFS = {
      async attach(options) {
        calls.push('attach');
        assert.equal(options.mountpoint, '/swg');
        assert.equal(options.namespace, profileNamespace);
        assert.equal(options.inputs, inputs);
        assert.deepEqual(options.ignoredRootNames, reserved);
        // No mutation of the launch packet or of the next attachment.
        options.ignoredRootNames.pop();
      },
    };
    const screenshots = { attachToUserFs(fs) { assert.equal(fs, SWGUSERFS); calls.push('screenshots'); } };
    for (let i = 0; i < 2; i++)
      await attachUserProfile({ SWGUSERFS }, { edition, profileNamespace }, inputs, { screenshots });
    assert.deepEqual(calls, ['attach', 'screenshots', 'attach', 'screenshots']);
    assert.deepEqual(Object.keys(inputs), ['options.cfg', 'user.cfg']);
  });
}

test('Historical filters mixed root preferences before restore without modifying the saved row', async () => {
  const { historicalFiles } = await import('../lib/native-historical.js');
  const clean = Buffer.from('[ClientAudio]\r\nmusic=0\r\n[ClientGame]\r\nlabel="saved&#;value\x80\x9f"\r\n', 'latin1');
  const mixed = Buffer.concat([clean, Buffer.from('[SharedFile]\nsearchTOC_00_0=sku2_client.toc\n' +
    'searchAbsolute=0\nsearchCache=0\n[NextGen/PostProcessing] // comment\nwaterMirror=1\n' +
    'waterMirrorSeparateVisibility=1\n.include "nextgen.cfg"\n')]);
  const saved = Uint8Array.from(mixed);
  let restore;
  const SWGUSERFS = { async attach(options) { restore = options.mapRestoredFile; } };
  const attach = edition => attachUserProfile({ SWGUSERFS },
    { edition, profileNamespace: 'swg-v1-' + (edition === 'source' ? 'hd' : edition) + '-0123456789ab' }, {});
  await attach('historical');
  for (const name of ['client.cfg', 'login.cfg', 'live.cfg', 'preload.cfg', 'options.cfg', 'user.cfg']) {
    const output = restore(name.toUpperCase(), saved);
    assert.ok(output instanceof Uint8Array);
    assert.deepEqual(Buffer.from(output), historicalFiles(new Map([[name, mixed]])).get(name));
    assert.equal(Buffer.from(output).toString('latin1'),
      '[ClientAudio]\nmusic=0\n[ClientGame]\nlabel="saved&#;value\x80\x9f"\n[SharedFile]\n');
    assert.equal(restore(name, clean), clean);
    assert.equal(restore('characters/' + name, saved), saved);
  }
  const large = Buffer.from('label="' + 'c'.repeat(150000) + '"\r\n');
  assert.equal(restore('options.cfg', large), large);
  assert.equal(restore('profile.iff', saved), saved);
  assert.deepEqual(saved, Uint8Array.from(mixed));
  await attach('source');
  assert.equal(restore, undefined);
});

// Exercise the production restoration loop. Only MEMFS and IndexedDB are
// replaced, so the actual input digest and name precedence determine the result.
function userStore() {
  const path = new URL('../native/platform/wasm/userfs/library_swg_userfs.js', import.meta.url);
  const code = readFileSync(path, 'utf8')
    .replaceAll('{{{ cDefs.ENOTEMPTY }}}', '39')
    .replaceAll('{{{ cDefs.EPERM }}}', '1');
  const files = new Map();
  const FS = {
    mkdirTree() {},
    lookupPath() { return { node: {} }; },
    mount(store) {
      files.clear();
      store.mounts.push({ inputs: new Map(), keys: new Set(), stats: { skipped: 0 } });
    },
    writeFile(key, bytes) { files.set(key.toLowerCase(), [...bytes]); },
  };
  const context = {
    FS, indexedDB: {}, Uint8Array, navigator: {}, setTimeout, clearTimeout, PATH: { join2: posix.join, dirname: posix.dirname },
    addToLibrary(lib) { context.SWGUSERFS = lib.$SWGUSERFS; },
  };
  vm.runInNewContext(code, context);
  const { SWGUSERFS } = context;
  const saved = new Map();
  SWGUSERFS.openDb = async () => saved;
  SWGUSERFS.readAll = async db => [...db.values()];
  SWGUSERFS.dropRows = async (db, keys) => keys.forEach(key => db.delete(key));
  SWGUSERFS.bump = () => {};
  // the restoration also tells other tabs and takes in what they stored; neither exists here
  SWGUSERFS.share = () => {};
  SWGUSERFS.takeIn = () => {};
  const save = (path, value, original) => saved.set(path.toLowerCase(), {
    kind: 'file', path, contents: Uint8Array.of(value),
    base: original === undefined ? undefined : SWGUSERFS.digest(Uint8Array.of(original)),
  });
  async function reload(inputs) {
    await attachUserProfile({ SWGUSERFS }, {
      edition: 'source', profileNamespace: 'swg-v1-hd-0123456789ab', cfgs: Object.keys(inputs),
    }, inputs);
    return files;
  }
  return { reload, save, saved };
}

for (const root of ['custom.cfg', 'remaster_gfx.cfg']) {
  test('a refresh respects a removed ' + root + ' while retaining user settings', async () => {
    const { reload, save, saved } = userStore();
    save(root.toUpperCase(), 9, 1);
    save('profiles/example/options.iff', 3);
    save('nextgen.cfg', 5, 4);
    const inputs = { 'nextgen.cfg': Uint8Array.of(4) };
    const staged = { ...inputs, [root]: Uint8Array.of(1) };
    assert.deepEqual((await reload(staged)).get('/swg/' + root), [9], 'same base keeps native edits');
    const after = await reload(inputs);
    assert.equal(after.has('/swg/' + root), false, 'a removed startup file must stay absent after refresh');
    assert.deepEqual(after.get('/swg/nextgen.cfg'), [5]);
    assert.deepEqual(after.get('/swg/profiles/example/options.iff'), [3]);
    assert.ok(saved.has(root), 'omission is temporary and does not erase an existing save');
    assert.deepEqual((await reload(staged)).get('/swg/' + root), [9]);
    const changed = await reload({ ...inputs, [root]: Uint8Array.of(2) });
    assert.deepEqual(changed.get('/swg/' + root), [2], 'updated install wins over an earlier edit');
    assert.equal(saved.has(root), false);
  });
}

test('a newly created native nextgen.cfg survives a refresh without a folder copy', async () => {
  const { reload, save } = userStore();
  save('nextgen.cfg', 8);
  const files = await reload({ 'custom.cfg': Uint8Array.of(2) });
  assert.deepEqual(files.get('/swg/nextgen.cfg'), [8]);
  assert.deepEqual(files.get('/swg/custom.cfg'), [2]);
});

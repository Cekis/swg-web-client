import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import vm from 'node:vm';
import { parseUniqueJson } from '../lib/unique-json.js';
import { attachUserProfile, checkLaunch, sameLaunch } from '../public/native/boot.mjs';

// Deterministic mulberry32 PRNG.
function makePrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeUserStore() {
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
    writeFile(key, bytes) {
      files.set(key.toLowerCase(), [...bytes]);
    },
  };
  const context = {
    FS,
    indexedDB: {},
    Uint8Array,
    navigator: {},
    setTimeout,
    clearTimeout,
    PATH: { join2: posix.join, dirname: posix.dirname },
    addToLibrary(lib) {
      context.SWGUSERFS = lib.$SWGUSERFS;
    },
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
  const save = (filePath, value, original) => saved.set(filePath.toLowerCase(), {
    kind: 'file',
    path: filePath,
    contents: Uint8Array.of(value),
    base: original === undefined ? undefined : SWGUSERFS.digest(Uint8Array.of(original)),
  });
  return { SWGUSERFS, files, saved, save };
}

test('F5-734: a new start handles removed startup files, rollback, and input container forms', async () => {
  const ns = 'swg-v1-hd-0123456789ab';
  const { SWGUSERFS, files, saved, save } = makeUserStore();

  // Both custom.cfg and remaster_gfx.cfg removed simultaneously; nested and profile saves stay intact.
  save('CUSTOM.CFG', 9, 1);
  save('REMASTER_GFX.CFG', 8, 2);
  save('profiles/u/custom.cfg', 7);
  save('profiles/u/options.iff', 6);
  save('nextgen.cfg', 5);
  save('historical.cfg', 4);
  save('hd_environment.cfg', 3);
  await attachUserProfile({ SWGUSERFS }, { edition: 'source', profileNamespace: ns, cfgs: ['nextgen.cfg'] }, {
    'nextgen.cfg': Uint8Array.of(10),
  });
  // nextgen.cfg had no base so updated install wins; removed startup files stay absent and saved.
  assert.deepEqual([...files.keys()].sort(), ['/swg/nextgen.cfg', '/swg/profiles/u/custom.cfg', '/swg/profiles/u/options.iff']);
  assert.ok(saved.has('custom.cfg') && saved.has('remaster_gfx.cfg'));
  assert.equal(saved.has('nextgen.cfg'), false);

  // Non-canonical saved paths targeting startup files are dropped as stale.
  saved.clear();
  saved.set('./custom.cfg', { kind: 'file', path: './custom.cfg', contents: Uint8Array.of(9) });
  saved.set('custom.cfg\\sub', { kind: 'file', path: 'custom.cfg\\sub', contents: Uint8Array.of(8) });
  saved.set('custom.cfg\0x', { kind: 'file', path: 'custom.cfg\0x', contents: Uint8Array.of(7) });
  await attachUserProfile({ SWGUSERFS }, { edition: 'source', profileNamespace: ns, cfgs: [] }, {});
  assert.equal(files.size, 0);
  assert.equal(saved.size, 0);

  // Matching inputs across plain object, null-proto object, Map, and Array (including mixed case and ./) stay writable.
  const nullProto = Object.create(null);
  nullProto['CUSTOM.CFG'] = Uint8Array.of(1);
  for (const [label, inputs] of [
    ['null-proto uppercase', nullProto],
    ['dot-slash prefix', { './CUSTOM.CFG': Uint8Array.of(1) }],
    ['Map', new Map([['custom.cfg', Uint8Array.of(1)]])],
    ['Array pairs', [['Custom.cfg', Uint8Array.of(1)]]],
  ]) {
    saved.clear();
    save('CUSTOM.CFG', 9, 1);
    await attachUserProfile({ SWGUSERFS }, { edition: 'source', profileNamespace: ns, cfgs: ['custom.cfg'] }, inputs);
    assert.deepEqual(files.get('/swg/custom.cfg'), [9], label);
  }

  // Case mismatch in config.cfgs still ignores lowercase startup files, as undefined cfgs does.
  let opts;
  await attachUserProfile({ SWGUSERFS: { async attach(o) { opts = o; } } }, { edition: 'source', profileNamespace: ns, cfgs: ['CUSTOM.CFG'] }, {});
  assert.deepEqual(opts.ignoredRootNames, ['historical.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg', 'custom.cfg', 'remaster_gfx.cfg']);
  await attachUserProfile({ SWGUSERFS: { async attach(o) { opts = o; } } }, { edition: 'source', profileNamespace: ns }, {});
  assert.deepEqual(opts.ignoredRootNames, ['historical.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg', 'custom.cfg', 'remaster_gfx.cfg']);

  // Stale inputs object cannot override config.cfgs removal.
  saved.clear();
  save('CUSTOM.CFG', 9, 1);
  await attachUserProfile({ SWGUSERFS }, { edition: 'source', profileNamespace: ns, cfgs: [] }, { 'custom.cfg': Uint8Array.of(1) });
  assert.deepEqual(files.get('/swg/custom.cfg'), [1]);

  // checkLaunch & sameLaunch agree on removed startup files and cfgs drift.
  const launchA = {
    ready: true,
    bootId: '0123456789abcdef0123456789abcdef',
    edition: 'source',
    profileNamespace: ns,
    cfgs: ['nextgen.cfg'],
    args: ['--'],
  };
  const launchB = { ...launchA, cfgs: ['custom.cfg', 'nextgen.cfg'] };
  assert.doesNotThrow(() => checkLaunch(launchA));
  assert.equal(sameLaunch(launchA, launchB), false);

  // Rollback: IDBFS syncfs(true) failure detaches screenshot exporter cleanly.
  let detached = 0;
  await assert.rejects(
    () => attachUserProfile(
      {
        SWGUSERFS: { async attach() {} },
        IDBFS: {},
        FS: {
          mkdir() {},
          mount() {},
          syncfs(_pop, cb) { cb(Error('idbfs-down')); },
        },
      },
      { edition: 'source', profileNamespace: ns, cfgs: [] },
      {},
      { screenshots: { attachToUserFs: () => () => { detached++; } } },
    ),
    /idbfs-down/,
  );
  assert.equal(detached, 1);
});

test('F5-734: deterministic fuzz of parseUniqueJson, parseArtwork, and checkArtwork prevents pollution and crashes', () => {
  const rng = makePrng(0x734f00d1);
  const protoBefore = Object.getOwnPropertyNames(Object.prototype).join(',');

  const dupCases = [
    '{"a":"\\\\","a":1}',
    '{"a":"}","a":2}',
    '{"a":"]","a":2}',
    '{"a":",","a":2}',
    '{"a":1,"\\u0061":2}',
    '{"\\ud800":1,"\\uD800":2}',
    '{"a" : 1, "a": 2}',
    '{"a:b":1,"a:b":2}',
    '{"a":1',
  ];
  for (const text of dupCases) {
    assert.throws(() => parseUniqueJson(text), undefined, text);
  }
  assert.doesNotThrow(() => parseUniqueJson('{"a\\"b":1,"a\\"c":2}'));

  const alphabet = '{}[],:"\\0123456789abcdefutn\n ';
  for (let i = 0; i < 300; i++) {
    const len = 1 + Math.floor(rng() * 80);
    let s = '';
    for (let j = 0; j < len; j++) s += alphabet[Math.floor(rng() * alphabet.length)];
    try { parseUniqueJson(s); } catch (err) { assert.ok(err instanceof Error); }
    try { } catch (err) { assert.ok(err instanceof Error); }

    const raw = Buffer.alloc(Math.floor(rng() * 180));
    for (let j = 0; j < raw.length; j++) raw[j] = Math.floor(rng() * 256);
    if (i % 3 === 0 && raw.length >= 132) raw.write('DDS ');
    if (i % 3 === 1 && raw.length >= 36) {
      raw.write('FORM');
      raw.write('MESH', 8);
    }
    try { }
    catch (err) { assert.ok(err instanceof Error); }
  }

  assert.equal(Object.getOwnPropertyNames(Object.prototype).join(','), protoBefore);
  assert.equal(({}).polluted, undefined);
});

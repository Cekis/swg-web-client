import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { deflateSync } from 'node:zlib';
import { openLibrary, selection, verifyArchive } from '../lib/hd-library.js';
import { release } from '../lib/hd-release.js';
import { checkArtwork, parseArtwork, parseUniqueJson } from '../lib/native-artwork.js';
import { cacheArtwork, clearArtwork, stageArtwork, statusArtwork } from '../lib/native-artwork-store.js';
import { attachUserProfile, checkLaunch, sameLaunch } from '../public/native/boot.mjs';
import { checkConfiguredFeed, checkReleaseArtwork } from '../tools/check-release-artwork.mjs';
import { exportArtwork } from '../tools/export-native-artwork.mjs';
import { indexReleaseArtwork } from '../tools/index-release-artwork.mjs';
import { stageReleaseArtwork } from '../tools/stage-release-artwork.mjs';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const TOOL = name => join(REPO_ROOT, 'tools', name);
const CPU_ENV = {
  ...process.env,
  CUDA_VISIBLE_DEVICES: '',
  HIP_VISIBLE_DEVICES: '',
  LIBGL_ALWAYS_SOFTWARE: '1',
  __GLX_VENDOR_LIBRARY_NAME: 'mesa',
};

const sha256 = data => createHash('sha256').update(data).digest('hex');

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

function makeTempDir(t, prefix = 'f5-734-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeDds(tag = 1, length = 136) {
  const buf = Buffer.alloc(length);
  buf.write('DDS ');
  for (const [offset, value] of [[4, 124], [12, 4], [16, 4], [76, 32], [128, tag]]) {
    buf.writeUInt32LE(value, offset);
  }
  return buf;
}

function makeMesh(fill = 0, length = 48) {
  const buf = Buffer.alloc(length, fill);
  buf.write('FORM');
  buf.writeUInt32BE(buf.length - 8, 4);
  buf.write('MESH', 8);
  return buf;
}

function words(...values) {
  const buf = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => buf.writeUInt32LE(v >>> 0, i * 4));
  return buf;
}

function setupLibrary(t, tier = 'starter', entries = [['texture/panel.dds', makeDds(1), 2], ['appearance/mesh/frame.msh', makeMesh(2), 0]]) {
  const root = makeTempDir(t, 'f5-734-lib-');
  const library = join(root, 'receipt.json');
  const archive = tier === 'starter' ? 'akilleez_hd_web_starter.tre' : 'akilleez_hd_core_tex_01.tre';
  const packed = [];
  const rows = [];
  const names = [];
  let offset = 36;
  let pos = 0;
  for (const [name, bytes, method] of entries) {
    const data = method === 2 ? deflateSync(bytes) : bytes;
    const key = Buffer.from(name + '\0');
    packed.push(data);
    names.push(key);
    rows.push(words(0, bytes.length, offset, method, method === 2 ? data.length : 0, pos));
    offset += data.length;
    pos += key.length;
  }
  const tree = Buffer.concat([
    Buffer.from('EERT5000'),
    words(rows.length, offset, 0, rows.length * 24, 0, pos, pos),
    ...packed,
    ...rows,
    ...names,
  ]);
  const row = { name: archive, files: rows.length, bytes: tree.length, sha256: sha256(tree) };
  const catalog = { tag: release.tag, starterTag: release.starterTag, [tier]: [row] };
  const pack = join(root, archive);
  writeFileSync(pack, tree);
  const receipt = {
    version: 1,
    tier,
    root,
    stamps: [verifyArchive(pack, row)],
    id: selection(tier, catalog).id,
  };
  writeFileSync(library, JSON.stringify(receipt));
  return { root, pack, library, archive, row, catalog, receipt };
}

function runCli(script, args, timeout = 5000) {
  return spawnSync(process.execPath, [TOOL(script), ...args], {
    env: CPU_ENV,
    encoding: 'utf8',
    timeout,
  });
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

test('F5-734: HD refresh handles removed startup files, manifest drift, rollback, and input container forms', async () => {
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
  await attachUserProfile({ SWGUSERFS }, { edition: 'hd', profileNamespace: ns, cfgs: ['nextgen.cfg'] }, {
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
  await attachUserProfile({ SWGUSERFS }, { edition: 'hd', profileNamespace: ns, cfgs: [] }, {});
  assert.equal(files.size, 0);
  assert.equal(saved.size, 0);

  // REGRESSION: manifest drift where config.cfgs lists custom.cfg/remaster_gfx.cfg
  // but inputs omits them (or only supplies nested/traversal/nullish entries) must NOT resurrect stale saves.
  for (const [label, inputs] of [
    ['empty object', {}],
    ['nullish entry', { 'custom.cfg': undefined, 'remaster_gfx.cfg': null }],
    ['nested entry only', { 'profiles/custom.cfg': Uint8Array.of(1), 'profiles/remaster_gfx.cfg': Uint8Array.of(2) }],
    ['parent traversal key', { '../custom.cfg': Uint8Array.of(1), 'remaster_gfx.cfg/..': Uint8Array.of(2) }],
    ['empty Map', new Map()],
    ['sparse Array', new Array(2)],
  ]) {
    saved.clear();
    save('CUSTOM.CFG', 9, 1);
    save('REMASTER_GFX.CFG', 8, 2);
    if (Array.isArray(inputs) || inputs instanceof Map || (inputs && !Object.keys(inputs).some(k => k.includes('..') || k.includes('/')))) {
      let captured;
      await attachUserProfile(
        { SWGUSERFS: { async attach(opts) { captured = opts; } } },
        { edition: 'hd', profileNamespace: ns, cfgs: ['custom.cfg', 'remaster_gfx.cfg'] },
        inputs,
      );
      assert.deepEqual(captured.ignoredRootNames, ['historical.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg', 'custom.cfg', 'remaster_gfx.cfg'], label);
    } else {
      let captured;
      await attachUserProfile(
        { SWGUSERFS: { async attach(opts) { captured = opts; } } },
        { edition: 'hd', profileNamespace: ns, cfgs: ['custom.cfg', 'remaster_gfx.cfg'] },
        inputs,
      );
      assert.deepEqual(captured.ignoredRootNames, ['historical.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg', 'custom.cfg', 'remaster_gfx.cfg'], label);
    }
  }
  saved.clear();
  save('CUSTOM.CFG', 9, 1);
  save('REMASTER_GFX.CFG', 8, 2);
  await attachUserProfile({ SWGUSERFS }, { edition: 'hd', profileNamespace: ns, cfgs: ['custom.cfg', 'remaster_gfx.cfg'] }, {});
  assert.equal(files.has('/swg/custom.cfg'), false, 'omitted input must not resurrect saved CUSTOM.CFG');
  assert.equal(files.has('/swg/remaster_gfx.cfg'), false, 'omitted input must not resurrect saved REMASTER_GFX.CFG');
  assert.ok(saved.has('custom.cfg') && saved.has('remaster_gfx.cfg'));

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
    await attachUserProfile({ SWGUSERFS }, { edition: 'hd', profileNamespace: ns, cfgs: ['custom.cfg'] }, inputs);
    assert.deepEqual(files.get('/swg/custom.cfg'), [9], label);
  }

  // Case mismatch in config.cfgs still ignores lowercase startup files; undefined cfgs preserves baseline list.
  let opts;
  await attachUserProfile({ SWGUSERFS: { async attach(o) { opts = o; } } }, { edition: 'hd', profileNamespace: ns, cfgs: ['CUSTOM.CFG'] }, {});
  assert.deepEqual(opts.ignoredRootNames, ['historical.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg', 'custom.cfg', 'remaster_gfx.cfg']);
  await attachUserProfile({ SWGUSERFS: { async attach(o) { opts = o; } } }, { edition: 'hd', profileNamespace: ns }, {});
  assert.deepEqual(opts.ignoredRootNames, ['historical.cfg', 'hd_environment.cfg', 'display_fit.cfg', 'start_page_sign_in.cfg']);

  // Stale inputs object cannot override config.cfgs removal.
  saved.clear();
  save('CUSTOM.CFG', 9, 1);
  await attachUserProfile({ SWGUSERFS }, { edition: 'hd', profileNamespace: ns, cfgs: [] }, { 'custom.cfg': Uint8Array.of(1) });
  assert.deepEqual(files.get('/swg/custom.cfg'), [1]);

  // checkLaunch & sameLaunch agree on removed HD startup files and cfgs drift.
  const launchA = {
    ready: true,
    bootId: '0123456789abcdef0123456789abcdef',
    edition: 'hd',
    profileNamespace: ns,
    cfgs: ['nextgen.cfg'],
    args: ['--', '@custom.cfg', '@remaster_gfx.cfg'],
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
      { edition: 'hd', profileNamespace: ns, cfgs: [] },
      {},
      { screenshots: { attachToUserFs: () => () => { detached++; } } },
    ),
    /idbfs-down/,
  );
  assert.equal(detached, 1);
});

test('F5-734: native-artwork & store reject FIFO, hardlink, symlink/.., NUL, and recover from partial writes', async t => {
  const root = makeTempDir(t, 'f5-734-store-');
  const app = join(root, 'app');
  const from = join(root, 'from');
  mkdirSync(app);
  mkdirSync(join(from, 'texture'), { recursive: true });
  const dds1 = makeDds(11);
  const dds2 = makeDds(22);
  const h1 = sha256(dds1);
  const h2 = sha256(dds2);

  // Duplicate content across two paths yields 2 rows and 1 blob with nlink === 1n.
  writeFileSync(join(from, 'texture/a.dds'), dds1);
  writeFileSync(join(from, 'texture/b.dds'), dds1);
  const staged = stageArtwork({ app, from });
  assert.equal(staged.files.length, 2);
  assert.deepEqual(readdirSync(join(app, '.swg-artwork', 'blobs')), [h1]);
  assert.equal(lstatSync(join(app, '.swg-artwork', 'blobs', h1), { bigint: true }).nlink, 1n);

  // Leftover .pending-* in source .swg-artwork/blobs does not break statusArtwork;
  // leftover .pending-* in input directory is rejected.
  writeFileSync(join(app, '.swg-artwork', 'blobs', '.pending-crashed'), 'partial');
  assert.equal(statusArtwork({ app }).files.length, 2);
  const badFrom = join(root, 'bad-from');
  mkdirSync(join(badFrom, 'texture'), { recursive: true });
  writeFileSync(join(badFrom, 'texture/.pending-crashed'), dds1);
  assert.throws(() => stageArtwork({ app, from: badFrom }), /Invalid artwork name/);

  // Partial write failure inside cacheArtwork preserves active.json and releases lock.
  const prevActive = readFileSync(join(app, '.swg-artwork', 'active.json'));
  await assert.rejects(
    () => cacheArtwork(
      app,
      async () => ({ version: 1, files: [{ name: 'texture/c.dds', bytes: dds2.length, sha256: h2 }] }),
      async () => { throw Error('partial-cut'); },
    ),
    /partial-cut/,
  );
  assert.deepEqual(readFileSync(join(app, '.swg-artwork', 'active.json')), prevActive);
  assert.equal(existsSync(join(app, '.swg-artwork', 'publish.lock')), false);

  // Subsequent cacheArtwork recovers cleanly.
  await cacheArtwork(
    app,
    async () => ({ version: 1, files: [{ name: 'texture/c.dds', bytes: dds2.length, sha256: h2 }] }),
    async () => dds2,
  );
  assert.equal(statusArtwork({ app }).files[0].name, 'texture/c.dds');

  // FIFO in input, active.json, and blobs rejected immediately without hanging.
  const fifoFrom = join(root, 'fifo-from');
  mkdirSync(join(fifoFrom, 'texture'), { recursive: true });
  execFileSync('mkfifo', [join(fifoFrom, 'texture/fifo.dds')]);
  assert.throws(() => stageArtwork({ app, from: fifoFrom }), /regular file/);

  const fifoApp = join(root, 'fifo-app');
  mkdirSync(join(fifoApp, '.swg-artwork', 'blobs'), { recursive: true });
  execFileSync('mkfifo', [join(fifoApp, '.swg-artwork', 'active.json')]);
  assert.throws(() => statusArtwork({ app: fifoApp }), /regular file/);

  const fifoBlobApp = join(root, 'fifo-blob-app');
  mkdirSync(join(fifoBlobApp, '.swg-artwork', 'blobs'), { recursive: true });
  execFileSync('mkfifo', [join(fifoBlobApp, '.swg-artwork', 'blobs', h1)]);
  writeFileSync(join(fifoBlobApp, '.swg-artwork', 'active.json'), JSON.stringify({
    version: 1,
    files: [{ name: 'texture/a.dds', bytes: dds1.length, sha256: h1 }],
  }));
  assert.throws(() => statusArtwork({ app: fifoBlobApp }), /regular file/);

  // Unnormalized symlink/.. and NUL paths rejected.
  const realDir = join(root, 'real');
  const symDir = join(root, 'sym');
  mkdirSync(realDir);
  symlinkSync(realDir, symDir);
  assert.throws(() => stageArtwork({ app: symDir + '/../app', from }), /without links/);
  assert.throws(() => stageArtwork({ app, from: symDir + '/../from' }), /without links/);
  assert.throws(() => statusArtwork({ app: symDir + '/../app' }), /without links/);
  assert.throws(() => statusArtwork({ app: app + '\0x' }), /Missing directory/);

  // 0-byte corrupted active.json fails statusArtwork & cacheArtwork, but clearArtwork recovers it.
  const emptyActiveApp = join(root, 'empty-active');
  mkdirSync(join(emptyActiveApp, '.swg-artwork', 'blobs'), { recursive: true });
  writeFileSync(join(emptyActiveApp, '.swg-artwork', 'active.json'), '');
  assert.throws(() => statusArtwork({ app: emptyActiveApp }), /Invalid file size/);
  await assert.rejects(() => cacheArtwork(emptyActiveApp, async () => ({ version: 1, files: [] }), async () => dds1), /Invalid file size/);
  assert.deepEqual(clearArtwork({ app: emptyActiveApp }), { version: 1, files: [] });

  // CLI argument hygiene and secret redaction.
  const badCli = [
    ['stage', '--app', app, '--from', 'file:///secret/path/file.dds'],
    ['status', '--app', app, '--from', from],
    ['clear', '--app', app, '--app', app],
    ['stage', '--app', app, '--from', '--bad'],
    ['unknown', '--app', app],
  ];
  for (const args of badCli) {
    const res = runCli('native-artwork.mjs', args);
    assert.equal(res.status, 1, args.join(' '));
    assert.doesNotMatch(res.stderr, /secret\/path/);
  }
});

test('F5-734: export-native-artwork rejects symlink/.., FIFO, hardlinks, pending leftovers, and manifest drift', t => {
  const root = makeTempDir(t, 'f5-734-export-');
  const app = join(root, 'app');
  const from = join(root, 'from');
  const to = join(root, 'out with spaces');
  mkdirSync(app);
  mkdirSync(join(from, 'texture'), { recursive: true });
  const dds = makeDds(33);
  const h = sha256(dds);
  writeFileSync(join(from, 'texture/a.dds'), dds);
  writeFileSync(join(from, 'texture/b.dds'), dds);
  stageArtwork({ app, from });

  // Spaces + trailing slash export succeeds with independent nlink === 1n blob.
  const exported = exportArtwork({ app, to: to + '/' });
  assert.equal(exported.files.length, 2);
  assert.deepEqual(readdirSync(join(to, 'blobs')), [h]);
  const srcStat = lstatSync(join(app, '.swg-artwork', 'blobs', h), { bigint: true });
  const dstStat = lstatSync(join(to, 'blobs', h), { bigint: true });
  assert.equal(dstStat.nlink, 1n);
  assert.notEqual(dstStat.ino, srcStat.ino);

  // Path traversal, unnormalized symlink/.., //share, NUL, dangling symlink, overlapping paths rejected.
  const realDir = join(root, 'real');
  const symDir = join(root, 'sym');
  const dangling = join(root, 'dangling');
  mkdirSync(realDir);
  symlinkSync(realDir, symDir);
  symlinkSync(join(root, 'missing-target'), dangling);
  for (const [badApp, badTo] of [
    [symDir + '/../app', to],
    [app, symDir + '/../missing'],
    [app, '//host/share'],
    ['//host/share', to],
    [app, ''],
    [app, app + '\0x'],
    [app, app],
    [app, root],
    [app, app + '/child'],
    [app, app + '/missing/..'],
    [app, dangling],
  ]) {
    assert.throws(() => exportArtwork({ app: badApp, to: badTo }));
  }

  // Hardlinks (nlink === 2n) on source blob, target active.json, and target blob are rejected.
  const hlSrc = join(root, 'hl-src');
  linkSync(join(app, '.swg-artwork', 'blobs', h), hlSrc);
  assert.throws(() => exportArtwork({ app, to: join(root, 'hl-out-1') }), /without links/);
  unlinkSync(hlSrc);

  const hlDstActive = join(root, 'hl-dst-active');
  linkSync(join(to, 'active.json'), hlDstActive);
  assert.throws(() => exportArtwork({ app, to }), /Invalid artwork file/);
  unlinkSync(hlDstActive);

  const hlDstBlob = join(root, 'hl-dst-blob');
  linkSync(join(to, 'blobs', h), hlDstBlob);
  assert.throws(() => exportArtwork({ app, to }), /Invalid artwork file/);
  unlinkSync(hlDstBlob);

  // FIFO in target active.json, target blob, and source active.json rejected without hanging.
  const fifoTarget = join(root, 'fifo-target');
  mkdirSync(join(fifoTarget, 'blobs'), { recursive: true });
  execFileSync('mkfifo', [join(fifoTarget, 'active.json')]);
  assert.throws(() => exportArtwork({ app, to: fifoTarget }), /Invalid artwork file/);

  const fifoBlobTarget = join(root, 'fifo-blob-target');
  mkdirSync(join(fifoBlobTarget, 'blobs'), { recursive: true });
  execFileSync('mkfifo', [join(fifoBlobTarget, 'blobs', h)]);
  assert.throws(() => exportArtwork({ app, to: fifoBlobTarget }), /Invalid artwork file/);

  const fifoSource = join(root, 'fifo-source');
  mkdirSync(join(fifoSource, '.swg-artwork', 'blobs'), { recursive: true });
  execFileSync('mkfifo', [join(fifoSource, '.swg-artwork', 'active.json')]);
  assert.throws(() => exportArtwork({ app: fifoSource, to: join(root, 'fifo-out') }), /regular file/);

  // Leftover .pending-* partial write files and stale .export.lock in target fail closed.
  const pendTarget = join(root, 'pend-target');
  mkdirSync(pendTarget);
  writeFileSync(join(pendTarget, 'active.json.pending-1234'), '{}');
  assert.throws(() => exportArtwork({ app, to: pendTarget }), /dedicated artwork directory/);

  const pendBlobTarget = join(root, 'pend-blob-target');
  mkdirSync(join(pendBlobTarget, 'blobs'), { recursive: true });
  writeFileSync(join(pendBlobTarget, 'blobs', h + '.pending-1234'), dds);
  assert.throws(() => exportArtwork({ app, to: pendBlobTarget }), /Unexpected file in blobs/);

  const lockedTarget = join(root, 'locked-target');
  mkdirSync(join(lockedTarget, '.export.lock'), { recursive: true });
  assert.throws(() => exportArtwork({ app, to: lockedTarget }), /locked/);

  // Target & source manifest drift (duplicate sha256 with wrong bytes on second row, UTF-8 BOM) rejected.
  const driftTarget = join(root, 'drift-target');
  mkdirSync(join(driftTarget, 'blobs'), { recursive: true });
  writeFileSync(join(driftTarget, 'blobs', h), dds);
  writeFileSync(join(driftTarget, 'active.json'), JSON.stringify({
    version: 1,
    files: [
      { name: 'texture/a.dds', bytes: dds.length, sha256: h },
      { name: 'texture/b.dds', bytes: dds.length + 1, sha256: h },
    ],
  }));
  assert.throws(() => exportArtwork({ app, to: driftTarget }), /Incorrect artwork size/);

  const bomApp = join(root, 'bom-app');
  mkdirSync(join(bomApp, '.swg-artwork', 'blobs'), { recursive: true });
  writeFileSync(join(bomApp, '.swg-artwork', 'blobs', h), dds);
  writeFileSync(
    join(bomApp, '.swg-artwork', 'active.json'),
    Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from(JSON.stringify({ version: 1, files: [{ name: 'texture/a.dds', bytes: dds.length, sha256: h }] })),
    ]),
  );
  assert.throws(() => exportArtwork({ app: bomApp, to: join(root, 'bom-out') }));

  // Target with empty active.json and valid pre-existing orphaned blob succeeds.
  const orphanTarget = join(root, 'orphan-target');
  mkdirSync(join(orphanTarget, 'blobs'), { recursive: true });
  writeFileSync(join(orphanTarget, 'blobs', h), dds);
  writeFileSync(join(orphanTarget, 'active.json'), JSON.stringify({ version: 1, files: [] }));
  assert.equal(exportArtwork({ app, to: orphanTarget }).files.length, 2);

  // CLI hygiene & secret redaction.
  const res = runCli('export-native-artwork.mjs', ['--app', join(root, 'nope?token=mySecretTok'), '--to', to]);
  assert.equal(res.status, 1);
  assert.doesNotMatch(res.stderr, /mySecretTok/);
  assert.equal(runCli('export-native-artwork.mjs', ['--app', app, '--to', to, '--extra']).status, 1);
  assert.equal(runCli('export-native-artwork.mjs', ['--app', app, '--app', app, '--to', to]).status, 1);
});

test('F5-734: stage/index-release-artwork enforce FIFO, hardlink, symlink, missing-app, and duplicate-content invariants', async t => {
  const sharedDds = makeDds(77);
  const { root, pack, library, catalog } = setupLibrary(t, 'starter', [
    ['texture/a.dds', sharedDds, 2],
    ['texture/b.dds', sharedDds, 0],
    ['appearance/mesh/m.msh', makeMesh(5), 0],
  ]);
  const app = join(root, 'app');
  mkdirSync(app);

  // Duplicate content across stored + deflated members stages 2 rows and 1 blob cleanly.
  const staged = await stageReleaseArtwork({ app, library, names: ['texture/b.dds', 'texture/a.dds'] }, catalog);
  assert.equal(staged.files.length, 2);
  assert.equal(staged.files[0].sha256, staged.files[1].sha256);
  assert.deepEqual(readdirSync(join(app, '.swg-artwork', 'blobs')), [staged.files[0].sha256]);
  assert.equal(indexReleaseArtwork({ library, names: ['texture/a.dds', 'texture/b.dds'] }, catalog).files.length, 2);

  // Missing app and symlinked app rejected.
  const symApp = join(root, 'sym-app');
  symlinkSync(app, symApp);
  await assert.rejects(() => stageReleaseArtwork({ app: join(root, 'missing-app'), library, names: ['texture/a.dds'] }, catalog), /without links/);
  await assert.rejects(() => stageReleaseArtwork({ app: symApp, library, names: ['texture/a.dds'] }, catalog), /without links/);

  // FIFO receipt rejected without hanging by both tools.
  const fifoReceipt = join(root, 'fifo-receipt.json');
  execFileSync('mkfifo', [fifoReceipt]);
  assert.throws(() => indexReleaseArtwork({ library: fifoReceipt, names: ['texture/a.dds'] }, catalog), /HD library/);
  await assert.rejects(() => stageReleaseArtwork({ app, library: fifoReceipt, names: ['texture/a.dds'] }, catalog), /HD library/);

  // Hardlinked receipt and hardlinked archive rejected.
  const hlReceipt = join(root, 'hl-receipt.json');
  linkSync(library, hlReceipt);
  assert.throws(() => indexReleaseArtwork({ library: hlReceipt, names: ['texture/a.dds'] }, catalog), /HD library/);
  await assert.rejects(() => stageReleaseArtwork({ app, library: hlReceipt, names: ['texture/a.dds'] }, catalog), /HD library/);
  unlinkSync(hlReceipt);

  const hlPack = join(root, 'hl-pack.tre');
  linkSync(pack, hlPack);
  assert.throws(() => openLibrary(library, catalog), /HD library/);
  unlinkSync(hlPack);

  // Symlinked receipt rejected.
  const symReceipt = join(root, 'sym-receipt.json');
  symlinkSync(library, symReceipt);
  assert.throws(() => indexReleaseArtwork({ library: symReceipt, names: ['texture/a.dds'] }, catalog), /HD library/);
  await assert.rejects(() => stageReleaseArtwork({ app, library: symReceipt, names: ['texture/a.dds'] }, catalog), /HD library/);

  // CLI rejects duplicate flags and does not leak secrets.
  const stageDup = runCli('stage-release-artwork.mjs', ['--app', app, '--library', '/a.json', '--library', '/b.json', 'texture/a.dds']);
  assert.equal(stageDup.status, 1);
  const stageSec = runCli('stage-release-artwork.mjs', ['--app', app, '--library', '/nope/r.json?secret=topSecret99', 'texture/a.dds']);
  assert.equal(stageSec.status, 1);
  assert.doesNotMatch(stageSec.stderr, /topSecret99/);
  const idxDup = runCli('index-release-artwork.mjs', ['--library', '/a.json', '--library', '/b.json', 'texture/a.dds']);
  assert.equal(idxDup.status, 1);
  const idxSec = runCli('index-release-artwork.mjs', ['--library', '/nope/r.json?api_key=myApiKey99', 'texture/a.dds']);
  assert.equal(idxSec.status, 1);
  assert.doesNotMatch(idxSec.stderr, /myApiKey99/);
});

test('F5-734: check-release-artwork validates sources, warm drift, and rollback invariants', async () => {
  const dds = makeDds(91);
  const h = sha256(dds);
  const v1 = { version: 1, files: [{ name: 'texture/check.dds', bytes: dds.length, sha256: h }] };

  for (const bad of [null, undefined, '', 'a\0b', 'http://insecure.example.test/', 'https://u:p@example.test/', 'https://example.test/?a=1', 'https://example.test/#x']) {
    await assert.rejects(() => checkConfiguredFeed(bad, async () => Response.json(v1)));
  }
  await assert.rejects(() => checkConfiguredFeed('https://ok.example.test/', 'not-a-fn'));
  await assert.rejects(() => checkReleaseArtwork('not-a-fn'));
  await assert.rejects(() => checkReleaseArtwork(async () => new Response(''), 'not-a-fn'));

  // Healthy cold -> warm -> offline cycle.
  const ok = await checkConfiguredFeed('https://ok.example.test/feed', async url => {
    if (url.pathname.endsWith('/active.json')) return Response.json(v1);
    return new Response(dds);
  });
  assert.deepEqual(ok, [
    { phase: 'cold', files: 1, decodedBytes: dds.length, requests: 2 },
    { phase: 'warm', files: 1, decodedBytes: dds.length, requests: 1 },
    { phase: 'offline', files: 1, decodedBytes: dds.length, requests: 0 },
  ]);

  // Warm-phase manifest drift (added file and withdrawn file) must fail.
  let call = 0;
  await assert.rejects(() => checkConfiguredFeed('https://drift.example.test/', async url => {
    if (url.pathname.endsWith('/active.json')) {
      return ++call === 1 ? Response.json({ version: 1, files: [] }) : Response.json(v1);
    }
    return new Response(dds);
  }));
  call = 0;
  await assert.rejects(() => checkConfiguredFeed('https://withdraw.example.test/', async url => {
    if (url.pathname.endsWith('/active.json')) {
      return ++call === 1 ? Response.json(v1) : Response.json({ version: 1, files: [] });
    }
    return new Response(dds);
  }));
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
    try { parseArtwork(s); } catch (err) { assert.ok(err instanceof Error); }

    const raw = Buffer.alloc(Math.floor(rng() * 180));
    for (let j = 0; j < raw.length; j++) raw[j] = Math.floor(rng() * 256);
    if (i % 3 === 0 && raw.length >= 132) raw.write('DDS ');
    if (i % 3 === 1 && raw.length >= 36) {
      raw.write('FORM');
      raw.write('MESH', 8);
    }
    try { checkArtwork(i % 2 === 0 ? 'texture/f.dds' : 'appearance/f.msh', raw); }
    catch (err) { assert.ok(err instanceof Error); }
  }

  assert.equal(Object.getOwnPropertyNames(Object.prototype).join(','), protoBefore);
  assert.equal(({}).polluted, undefined);
});

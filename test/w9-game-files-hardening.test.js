import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { Assets } from '../lib/assets.js';
import { destination } from '../lib/destination.js';
import { GameFiles, installationFolder, listFolders } from '../lib/game-files.js';
import { artworkReader } from '../lib/native-artwork.js';
import { historicalFiles } from '../lib/native-historical.js';
import { VisualMounts } from '../lib/visual-mounts.js';

const cat = (...parts) => Buffer.concat(parts.map(p => (typeof p === 'string' ? Buffer.from(p) : p)));
const word = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const sha = data => createHash('sha256').update(data).digest('hex');

function chunk(tag, ...parts) {
  const data = cat(...parts);
  return cat(tag, word(data.length).reverse(), data);
}
const form = (name, ...parts) => chunk('FORM', name, ...parts);

function makeDds(pixel = 42, size = 136) {
  const dds = Buffer.alloc(size);
  dds.write('DDS ');
  dds.writeUInt32LE(124, 4);
  dds.writeUInt32LE(4, 12);
  dds.writeUInt32LE(4, 16);
  dds.writeUInt32LE(32, 76);
  dds.write('DXT1', 84);
  dds[128] = pixel;
  return dds;
}

function makeInstall(dir, pixel = 33) {
  mkdirSync(dir, { recursive: true });
  const triangle = cat(word(1), word(0), word(1), word(2));
  const files = {
    'misc/object_template_crc_string_table.iff': form('CSTB',
      chunk('CRCT', word(123)), chunk('STRT', word(0)), chunk('STNG', 'object/test.iff\0')),
    'appearance/mesh/demo.msh': form('MESH', form('SPS ', chunk('NAME', 'shader/test.sht\0'),
      form('VTXA', chunk('INFO', word(0), word(3)), chunk('DATA', Buffer.alloc(36))),
      chunk('INDX', word(3), Buffer.of(0, 0, 1, 0, 2, 0)))),
    'appearance/mesh/demo.mgn': form('SKMG', form('0004', chunk('POSN', Buffer.alloc(36)),
      form('PSDT', chunk('NAME', 'shader/test.sht\0'), chunk('PIDX', word(3), word(0), word(1), word(2)),
        chunk('TCSD', Buffer.alloc(24)), chunk('ITL ', triangle)))),
    'appearance/collision/demo.flr': form('FLOR', chunk('VERT', word(3), Buffer.alloc(36)), chunk('TRIS', triangle)),
    'texture/demo.dds': makeDds(pixel),
  };
  const records = [], payloads = [], names = [];
  let offset = 0;
  for (const [name, bytes] of Object.entries(files)) {
    const payload = deflateSync(bytes);
    records.push(cat(word(2), word(0), word(0), word(offset), word(bytes.length), word(payload.length)));
    payloads.push(payload);
    names.push(name + '\0');
    offset += payload.length;
  }
  const archive = 'demo.tre\0';
  writeFileSync(join(dir, 'sku0_client.toc'), cat(' COT1000', word(0), word(names.length),
    Buffer.alloc(16), word(archive.length), archive, ...records, ...names));
  writeFileSync(join(dir, 'demo.tre'), cat(...payloads));
  return dir;
}

function makeTemp(t, prefix = 'w9-gf-') {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('W9: Assets rejects hardlinked TOC index, archive, and loose files', t => {
  const root = makeTemp(t);
  const client = makeInstall(join(root, 'client'));
  const tocPath = join(client, 'sku0_client.toc');
  const trePath = join(client, 'demo.tre');

  // Baseline valid install passes.
  const okAssets = new Assets(undefined, client, 'historical');
  assert.equal(okAssets.verifyInstallation().count, 5);
  assert.equal(okAssets.checkFiles(false), undefined);
  assert.equal(okAssets.checkFiles(true), undefined);

  // Hardlinked archive is rejected by checkFiles(false), checkFiles(true), and fromArchive/verifyInstallation.
  const treLink = join(root, 'demo-hardlink.tre');
  linkSync(trePath, treLink);
  assert.deepEqual(okAssets.checkFiles(false), { issue: 'archive', detail: 'demo.tre' });
  assert.deepEqual(okAssets.checkFiles(true), { issue: 'archive', detail: 'demo.tre' });
  assert.equal(okAssets.file('texture/demo.dds'), undefined);
  rmSync(treLink);
  assert.equal(okAssets.checkFiles(true), undefined);
  assert.ok(okAssets.file('texture/demo.dds'));

  // Hardlinked TOC is rejected by checkFiles and Assets constructor read().
  const tocLink = join(root, 'sku0-hardlink.toc');
  linkSync(tocPath, tocLink);
  assert.deepEqual(okAssets.checkFiles(false), { issue: 'index', detail: 'sku0_client.toc' });
  const badTocAssets = new Assets(undefined, client, 'historical');
  assert.equal(badTocAssets.archiveReady, false);
  assert.deepEqual(badTocAssets.verifyInstallation(), { issue: 'index', detail: 'sku0_client.toc' });
  rmSync(tocLink);

  // Hardlinked loose HD developer file is rejected by read().
  const dataDir = join(root, 'devdata');
  mkdirSync(join(dataDir, 'texture'), { recursive: true });
  const loosePath = join(dataDir, 'texture', 'loose.dds');
  writeFileSync(loosePath, makeDds(77));
  const hdAssets = new Assets(dataDir, undefined, 'hd');
  assert.equal(hdAssets.file('texture/loose.dds')?.[128], 77);
  const looseLink = join(root, 'loose-hardlink.dds');
  linkSync(loosePath, looseLink);
  assert.equal(hdAssets.file('texture/loose.dds'), undefined);
});

test('W9: VisualMounts rejects hardlinked config/files and uses O_DIRECTORY/O_NOFOLLOW in hasLooseArt', t => {
  const root = makeTemp(t);
  const client = makeInstall(join(root, 'client'));
  const packDir = join(client, 'pack');
  mkdirSync(join(packDir, 'texture'), { recursive: true });
  const artFile = join(packDir, 'texture', 'custom.dds');
  writeFileSync(artFile, makeDds(55));
  writeFileSync(join(client, 'custom.cfg'), '[SharedFile]\nmaxSearchPriority=20\nsearchPath_00_5=pack\n');

  // Normal loose art pack is recognized (directories have nlink >= 2 and must still be allowed).
  const vmOk = new VisualMounts(client, 32 * 1024 * 1024);
  assert.equal(vmOk.status.loose, 1);
  assert.equal(vmOk.check(), undefined);
  assert.ok(vmOk.resolve('texture/custom.dds'));

  // Hardlinked loose art file is ignored by hasLooseArt and resolve.
  const artLink = join(root, 'art-hardlink.dds');
  linkSync(artFile, artLink);
  const vmHardArt = new VisualMounts(client, 32 * 1024 * 1024);
  assert.equal(vmHardArt.status.loose, 0);
  assert.equal(vmHardArt.resolve('texture/custom.dds'), undefined);
  rmSync(artLink);

  // Hardlinked custom.cfg is rejected by localFile.
  const cfgLink = join(root, 'custom-hardlink.cfg');
  linkSync(join(client, 'custom.cfg'), cfgLink);
  const vmHardCfg = new VisualMounts(client, 32 * 1024 * 1024);
  assert.equal(vmHardCfg.status.loose, 0);
  assert.equal(vmHardCfg.status.paths, 0);
  rmSync(cfgLink);

  // Symlinked art subdirectory is never followed by hasLooseArt.
  const outside = join(root, 'outside');
  mkdirSync(outside);
  writeFileSync(join(outside, 'secret.dds'), makeDds(99));
  rmSync(join(packDir, 'texture'), { recursive: true });
  symlinkSync(outside, join(packDir, 'texture'));
  const vmSym = new VisualMounts(client, 32 * 1024 * 1024);
  assert.equal(vmSym.status.loose, 0);
  assert.equal(vmSym.resolve('texture/secret.dds'), undefined);
});

test('W9: GameFiles hardlink, duplicate JSON, mode 0o600, linked root, installationFolder, listFolders', async t => {
  const root = makeTemp(t);
  const settingsFile = join(root, 'game-folders.json');
  const client = makeInstall(join(root, 'client'));
  const linkClient = join(root, 'client-link');
  symlinkSync(client, linkClient);

  // installationFolder rejects '.' and '..' segments cleanly.
  assert.equal(installationFolder('C:\\Games\\.\\SWG'), undefined);
  assert.equal(installationFolder('C:\\Games\\..\\SWG'), undefined);
  assert.equal(installationFolder('  "C:/Games/SWG/."  '), undefined);
  assert.equal(installationFolder('  "C:/Games/SWG"  '), 'C:\\Games\\SWG');

  // listFolders follows a linked target and rejects quoted '..' paths; on non-win32 rejects drive paths.
  assert.equal((await listFolders(linkClient)).folder, client);
  assert.equal((await listFolders(`"${root}/../etc"`)).issue, 'folder');
  if (process.platform !== 'win32') {
    assert.equal((await listFolders('C:\\Games\\SWG')).issue, 'folder');
    assert.equal((await listFolders('  "C:\\Games\\SWG"  ')).issue, 'folder');
  }

  // Hardlinked settings file is rejected.
  writeFileSync(settingsFile, JSON.stringify({ client }));
  const settingsLink = join(root, 'settings-link.json');
  linkSync(settingsFile, settingsLink);
  const gameHard = new GameFiles({ file: settingsLink, client: '' });
  t.after(() => gameHard.close());
  assert.equal((await gameHard.status()).issue, 'settings');
  rmSync(settingsLink);

  // Duplicate JSON keys in settings file are rejected via parseUniqueJson.
  const dupFile = join(root, 'dup.json');
  writeFileSync(dupFile, `{"client":"${client.replaceAll('\\', '\\\\')}","client":"${client.replaceAll('\\', '\\\\')}"}`);
  const gameDup = new GameFiles({ file: dupFile, client: '' });
  t.after(() => gameDup.close());
  assert.equal((await gameDup.reload()).issue, 'settings');

  // A linked installation root is followed once; the real folder is kept.
  const saveFile = join(root, 'saved.json');
  const game = new GameFiles({ file: saveFile, client: '' });
  t.after(() => game.close());
  assert.equal((await game.choose(undefined, linkClient)).folder, client);

  // Valid choose saves settings file with mode 0o600 on POSIX.
  const ok = await game.choose(undefined, client);
  assert.equal(ok.ready, true);
  if (process.platform !== 'win32') {
    assert.equal(statSync(saveFile).mode & 0o777, 0o600);
  }
});

test('W9: GameFiles generation race does not clobber retry state when superseded', async t => {
  const root = makeTemp(t);
  const saveFile = join(root, 'game-folders.json');
  const clientA = makeInstall(join(root, 'clientA'), 11);
  const badB = join(root, 'missingB');

  const game = new GameFiles({ file: saveFile, client: '' });
  t.after(() => game.close());

  // Seed #state so subsequent choose() calls enter #open on the next microtask.
  assert.equal((await game.status()).issue, 'missing');

  // Start choose(clientA) so it enters #open and suspends awaiting candidate.prepare().
  const racingA = game.choose(undefined, clientA);
  await Promise.resolve();

  // Supersede with a failing choose(badB) that sets #retry = badB.
  const failB = await game.choose(undefined, badB);
  assert.equal(failB.ready, false);
  assert.equal(failB.issue, 'folder');

  // Wait for superseded racingA to finish; it must NOT clobber #retry from badB to clientA.
  await racingA;

  // Repair badB into a valid install and confirm recheck() retries badB, not clientA.
  makeInstall(badB, 22);
  const retried = await game.recheck();
  assert.equal(retried.ready, true);
  assert.equal(retried.folder, badB);
});

test('W9: historical displayFile rejects mixed files containing ^// lines', () => {
  const pins = [{ role: 'stock', name: 'sku0_client.toc', priority: 0 }];
  const hist = entries => historicalFiles(
    new Map(Object.entries(entries).map(([k, v]) => [k, Buffer.from(v, 'latin1')])),
    pins,
  ).get('historical.cfg').toString('latin1');

  const clean = '[ClientGraphics]\nscreenWidth=1920\nscreenHeight=1080\n';
  assert.match(hist({ 'remaster_gfx.cfg': clean }), /screenWidth=1920\nscreenHeight=1080\n/);

  const mixedCases = [
    '// [NextGen]\n[ClientGraphics]\nscreenWidth=1920\n',
    '   // comment\n[ClientGraphics]\nscreenWidth=1920\n',
    '\u200b// [Remaster]\n[ClientGraphics]\nscreenWidth=1920\n',
    '\xef\xbb\xbf// note\n[ClientGraphics]\nscreenWidth=1920\n',
    '[ClientGraphics]\r// [NextGen]\rscreenWidth=1920\r',
    '[ClientGraphics]\r\n// hidden=1\r\nscreenWidth=1920\r\n',
    '[SharedFile]\nmaxSearchPriority=0\nsearchTOC_00_0=sku0_client.toc\n// [NextGen]\n[ClientGraphics]\nscreenWidth=1920\n',
  ];
  for (const body of mixedCases) {
    assert.equal(
      hist({ 'remaster_gfx.cfg': body }),
      '[SharedFile]\nmaxSearchPriority=0\nsearchTOC_00_0=sku0_client.toc\n',
      `remaster_gfx.cfg should reject: ${JSON.stringify(body)}`,
    );
    assert.equal(
      hist({ 'custom.cfg': body }),
      '[SharedFile]\nmaxSearchPriority=0\nsearchTOC_00_0=sku0_client.toc\n',
      `custom.cfg should reject: ${JSON.stringify(body)}`,
    );
  }
});

test('W9: destination destructures host and port once (no double-read getter TOCTOU)', () => {
  let hostReads = 0;
  let portReads = 0;
  const selected = {
    get host() {
      hostReads++;
      return hostReads === 1 ? '127.0.0.1' : '198.51.100.9';
    },
    get port() {
      portReads++;
      return portReads === 1 ? 44453 : 9999;
    },
  };
  const out = destination({ host: '10.0.0.1', port: 44453 }, selected);
  assert.equal(hostReads, 1);
  assert.equal(portReads, 1);
  assert.deepEqual(out, { host: '127.0.0.1', port: 44453 });
});

test('W9: native-artwork uses realpath.native and rejects symlinked active.json / blob', async t => {
  const src = readFileSync(new URL('../lib/native-artwork.js', import.meta.url), 'utf8');
  assert.match(src, /realpath\.native/);

  const root = makeTemp(t);
  const store = join(root, '.swg-artwork');
  const blobs = join(store, 'blobs');
  mkdirSync(blobs, { recursive: true });
  const dds = makeDds(12);
  const digest = sha(dds);
  const realBlob = join(root, 'real-blob.dds');
  writeFileSync(realBlob, dds);
  symlinkSync(realBlob, join(blobs, digest));
  writeFileSync(join(store, 'active.json'), JSON.stringify({
    version: 1, files: [{ name: 'texture/panel.dds', bytes: dds.length, sha256: digest }],
  }));

  const reader = artworkReader(root, {
    edition: 'hd', manifest: Buffer.from('{"loose":[]}'), lookup: new Map(),
  }, {
    identity: s => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`,
    readAt: async ({ path }) => readFileSync(path),
    validateLoose: () => {},
  });
  await assert.rejects(reader, /Invalid native artwork update/);

  // Replace symlink with regular file -> succeeds.
  rmSync(join(blobs, digest));
  writeFileSync(join(blobs, digest), dds);
  const ok = await reader();
  assert.equal(ok.count, 1);
});

test('W9 dbab116e: native-artwork uses sameRealPath for activeReal and blobReal while keeping realpath.native', t => {
  const src = readFileSync(new URL('../lib/native-artwork.js', import.meta.url), 'utf8');
  assert.match(src, /realpath\.native/);
  assert.match(src, /sameRealPath\(active,\s*activeReal\)/);
  assert.match(src, /sameRealPath\(path,\s*blobReal\)/);

  const root = makeTemp(t, 'w9-same-real-');
  const store = join(root, '.swg-artwork');
  const blobs = join(store, 'blobs');
  mkdirSync(blobs, { recursive: true });
  const dds = makeDds(24);
  const digest = sha(dds);
  writeFileSync(join(blobs, digest), dds);
  writeFileSync(join(store, 'active.json'), JSON.stringify({
    version: 1, files: [{ name: 'texture/panel.dds', bytes: dds.length, sha256: digest }],
  }));

  const artworkUrl = new URL('../lib/native-artwork.js', import.meta.url).href;
  const childScript = `
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

const root = process.argv[1];
const digest = process.argv[2];
const origNative = fs.realpath.native;
fs.realpath.native = function(p, ...rest) {
  const cb = rest.pop();
  return origNative(p, ...rest, (err, resolved) => cb(err, resolved ? resolved.toUpperCase() : resolved));
};
syncBuiltinESMExports();

const { artworkReader } = await import(${JSON.stringify(artworkUrl)});
const makeReader = () => artworkReader(root, {
  edition: 'hd', manifest: Buffer.from('{"loose":[]}'), lookup: new Map(),
}, {
  identity: s => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':'),
  readAt: async ({ path }) => fs.readFileSync(path),
  validateLoose: () => {},
});

// On POSIX, case-differing realpath must still be rejected.
Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
await assert.rejects(makeReader(), /Invalid native artwork update/);

// On win32, same-length NTFS case differences with zero symlink segments must succeed.
Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
const ok = await makeReader()();
assert.equal(ok.count, 1);

// Even on win32, a symlinked blob must still be rejected.
const realBlob = join(root, 'outside.dds');
fs.renameSync(join(root, '.swg-artwork', 'blobs', digest), realBlob);
fs.symlinkSync(realBlob, join(root, '.swg-artwork', 'blobs', digest));
await assert.rejects(makeReader(), /Invalid native artwork update/);
`;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', childScript, root, digest], {
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
});

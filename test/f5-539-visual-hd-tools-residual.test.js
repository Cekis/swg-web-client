import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { archiveKey, readTree, VisualMounts } from '../lib/visual-mounts.js';
import { release } from '../lib/hd-release.js';
import { selection } from '../lib/hd-library.js';
import { controller } from '../tools/native-browser.mjs';
import { fixture, both, names, keys, shaderParts } from '../tools/native-environment-fixture.mjs';

function withTempDir(t, prefix = 'f5-539-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeTre(entries, { tableMethod = 0, nameMethod = 0, memberMethod = 0 } = {}) {
  const nameParts = [];
  const rows = [];
  const payloads = [];
  let offset = 36;
  let nameOff = 0;
  for (const [name, data] of entries) {
    const raw = data == null ? Buffer.alloc(0) : Buffer.isBuffer(data) ? data : Buffer.from(data);
    const packed = !raw.length ? raw : memberMethod === 2 ? deflateSync(raw) : raw;
    const nameBuf = Buffer.from(name + '\0', 'latin1');
    const row = Buffer.alloc(24);
    row.writeUInt32LE(raw.length, 4);
    row.writeUInt32LE(offset, 8);
    row.writeUInt32LE(raw.length ? memberMethod : 0, 12);
    row.writeUInt32LE(raw.length && memberMethod === 2 ? packed.length : 0, 16);
    row.writeUInt32LE(nameOff, 20);
    rows.push(row);
    nameParts.push(nameBuf);
    payloads.push(packed);
    offset += packed.length;
    nameOff += nameBuf.length;
  }
  const rawTable = Buffer.concat(rows);
  const rawNames = Buffer.concat(nameParts);
  const tableBuf = tableMethod === 2 ? deflateSync(rawTable) : rawTable;
  const nameBuf = nameMethod === 2 ? deflateSync(rawNames) : rawNames;
  const hdr = Buffer.alloc(36);
  hdr.write('EERT5000', 0, 8, 'latin1');
  hdr.writeUInt32LE(entries.length, 8);
  hdr.writeUInt32LE(offset, 12);
  hdr.writeUInt32LE(tableMethod, 16);
  hdr.writeUInt32LE(tableBuf.length, 20);
  hdr.writeUInt32LE(nameMethod, 24);
  hdr.writeUInt32LE(nameBuf.length, 28);
  hdr.writeUInt32LE(rawNames.length, 32);
  return Buffer.concat([hdr, ...payloads, tableBuf, nameBuf]);
}

function makeMockChild() {
  const child = new EventEmitter();
  child.exitCode = null;
  child.signalCode = null;
  const writePipe = new PassThrough();
  const readPipe = new PassThrough();
  child.stdio = [null, null, null, writePipe, readPipe];
  return { child, writePipe, readPipe };
}

test('VisualMounts.resolve rejects non-string keys without throwing TypeError', t => {
  const client = withTempDir(t);
  const mounts = new VisualMounts(client, 1024 * 1024);
  for (const bad of [null, undefined, 0, 123, true, {}, [], Symbol('k'), () => {}]) {
    assert.equal(mounts.resolve(bad), undefined);
  }
});

test('VisualMounts ignores unreadable cfg and loose directories without crashing', t => {
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    return t.skip('Permissions check skipped under root');
  }
  const client = withTempDir(t);
  const cfgPath = join(client, 'custom.cfg');
  writeFileSync(cfgPath, '[SharedFile]\nmaxSearchPriority=99\nsearchPath_00_1=loose\n');
  const texDir = join(client, 'loose', 'texture');
  mkdirSync(texDir, { recursive: true });
  chmodSync(texDir, 0o000);
  try {
    const mountsFromDir = new VisualMounts(client, 1024 * 1024);
    assert.equal(mountsFromDir.status.loose, 0);
    assert.equal(mountsFromDir.status.paths, 1);
  } finally {
    chmodSync(texDir, 0o755);
  }

  chmodSync(cfgPath, 0o000);
  try {
    const mountsFromCfg = new VisualMounts(client, 1024 * 1024);
    assert.equal(mountsFromCfg.status.mounted, 0);
    assert.equal(mountsFromCfg.status.paths, 0);
  } finally {
    chmodSync(cfgPath, 0o644);
  }
});

test('VisualMounts searchPath matching a project archive name does not suppress auto-discovery', t => {
  const client = withTempDir(t);
  const dirName = 'akilleez_hd_core_tex_01.tre';
  // Use a real directory with a project archive name in searchPath, plus a real tex_02 archive.
  mkdirSync(join(client, dirName));
  writeFileSync(join(client, 'akilleez_hd_core_tex_02.tre'), makeTre([['texture/auto.dds', 'DDS1']]));
  writeFileSync(join(client, 'custom.cfg'), `[SharedFile]\nmaxSearchPriority=99\nsearchPath_00_1=${dirName}\n`);
  const mounts = new VisualMounts(client, 1024 * 1024);
  assert.equal(mounts.status.project, 1);
  assert.equal(mounts.resolve('texture/auto.dds')?.archive, 'akilleez_hd_core_tex_02.tre');
});

test('VisualMounts enforces Index limit instead of swallowing it into missing', t => {
  const client = withTempDir(t);
  // 400k + 400k + 300k = 1.1M > entryLimit * 2 (1M)
  const b1 = makeTre(Array.from({ length: 400000 }, (_, i) => [`texture/a${i}.dds`, 'x']));
  const b2 = makeTre(Array.from({ length: 400000 }, (_, i) => [`texture/b${i}.dds`, 'x']));
  const b3 = makeTre(Array.from({ length: 300000 }, (_, i) => [`texture/c${i}.dds`, 'x']));
  writeFileSync(join(client, 'b1.tre'), b1);
  writeFileSync(join(client, 'b2.tre'), b2);
  writeFileSync(join(client, 'b3.tre'), b3);
  writeFileSync(
    join(client, 'custom.cfg'),
    '[SharedFile]\nmaxSearchPriority=99\nsearchTree_00_1=b1.tre\nsearchTree_00_2=b2.tre\nsearchTree_00_3=b3.tre\n',
  );
  assert.throws(() => new VisualMounts(client, 1024), /Index limit/);
});

test('VisualMounts handles dotted archive names, rejects traversal/reserved/dot-prefix, and preserves stock double-dot archive keys', t => {
  const client = withTempDir(t);
  const validDotted = 'Mixed V3.0.tre';
  writeFileSync(
    join(client, validDotted),
    makeTre([
      ['texture/echo_base_signs..dds', 'SIGNS'],
      ['texture/frn_all_painting_256x256_temple_blue_leaf..dds', 'LEAF'],
      ['texture/evil..dds', 'EVIL'],
      ['texture/../escape.dds', 'ESC'],
      ['texture/normal.dds', 'OK'],
    ], { tableMethod: 2, nameMethod: 2, memberMethod: 2 }),
  );
  const rejectedArchives = ['Mixed V3..0.tre', '.hidden.tre', 'con.tre', 'nul.v3.tre', 'foo..tre', 'trail.tre.'];
  const lines = ['[SharedFile]', 'maxSearchPriority=99', `searchTree_00_10="${validDotted}"`];
  rejectedArchives.forEach((name, i) => {
    writeFileSync(join(client, name), makeTre([[`texture/rej_${i}.dds`, 'NO']]));
    lines.push(`searchTree_00_${20 + i}="${name}"`);
  });
  writeFileSync(join(client, 'custom.cfg'), lines.join('\n') + '\n');

  const mounts = new VisualMounts(client, 1024 * 1024);
  assert.equal(mounts.status.mounted, 1);
  assert.equal(mounts.resolve('texture/normal.dds')?.archive, validDotted);
  assert.equal(mounts.resolve('texture/echo_base_signs..dds')?.archive, validDotted);
  assert.equal(mounts.resolve('texture/frn_all_painting_256x256_temple_blue_leaf..dds')?.archive, validDotted);
  assert.equal(mounts.resolve('texture/evil..dds'), undefined);
  assert.equal(mounts.resolve('texture/../escape.dds'), undefined);
  for (let i = 0; i < rejectedArchives.length; i++) {
    assert.equal(mounts.resolve(`texture/rej_${i}.dds`), undefined, rejectedArchives[i]);
  }
  assert.equal(archiveKey('texture/echo_base_signs..dds'), true);
  assert.equal(archiveKey('texture/ECHO_BASE_SIGNS..DDS'), false);
  assert.equal(archiveKey('texture/other..dds'), false);
});

test('VisualMounts ignores symlinked archives and detects FIFO without hanging', t => {
  const root = withTempDir(t);
  const client = join(root, 'client');
  mkdirSync(client);
  const target = join(root, 'real.tre');
  writeFileSync(target, makeTre([['texture/sym.dds', 'SYM']]));
  symlinkSync(target, join(client, 'sym.tre'));
  execFileSync('mkfifo', [join(client, 'fifo.tre')]);
  writeFileSync(
    join(client, 'custom.cfg'),
    '[SharedFile]\nmaxSearchPriority=99\nsearchTree_00_1=sym.tre\nsearchTree_00_2=fifo.tre\n',
  );
  const mounts = new VisualMounts(client, 1024 * 1024);
  assert.equal(mounts.status.mounted, 0);
  assert.equal(mounts.status.missing, 2);
  assert.equal(mounts.resolve('texture/sym.dds'), undefined);
});

test('VisualMounts.resolve returns numeric length and check() detects in-place change', t => {
  const client = withTempDir(t);
  const texDir = join(client, 'texture');
  mkdirSync(texDir);
  const dds = join(texDir, 'loose.dds');
  writeFileSync(dds, 'ABCD');
  writeFileSync(join(client, 'custom.cfg'), '[SharedFile]\nmaxSearchPriority=99\n');
  const mounts = new VisualMounts(client, 1024);
  const hit = mounts.resolve('texture/loose.dds');
  assert.equal(hit?.archive, 'root');
  assert.equal(typeof hit?.length, 'number');
  assert.equal(hit?.length, 4);
  assert.equal(mounts.check(), undefined);
  writeFileSync(join(client, 'custom.cfg'), '[SharedFile]\nmaxSearchPriority=50\n');
  assert.equal(mounts.check()?.issue, 'index');
});

test('hd-release stays mutable for test/hd-library.test.js while keeping valid bounds and disjoint sets', () => {
  assert.equal(Object.isFrozen(release), false);
  const seenNames = new Set();
  const seenShas = new Set();
  for (const group of ['starter', 'core', 'materials']) {
    for (const row of release[group]) {
      assert.match(row.name, /^[a-z0-9_]+\.tre$/);
      assert.match(row.sha256, /^[0-9a-f]{64}$/);
      assert.ok(Number.isSafeInteger(row.bytes) && row.bytes >= 36 && row.bytes < 2 ** 31);
      assert.ok(Number.isSafeInteger(row.files) && row.files > 0 && row.files <= 500000);
      assert.equal(seenNames.has(row.name), false);
      assert.equal(seenShas.has(row.sha256), false);
      seenNames.add(row.name);
      seenShas.add(row.sha256);
    }
  }
  const starter = selection('starter');
  const core = selection('core');
  const full = selection('full');
  assert.equal(starter.rows.length, 1);
  assert.equal(core.rows.length, 30);
  assert.equal(full.rows.length, 40);
  assert.equal(full.rows.some(r => r.name === starter.rows[0].name), false);
  for (const bad of ['__proto__', 'constructor', 'toString', '', null, 42]) {
    assert.throws(() => selection(bad));
  }
});

test('native-browser controller formats non-object errors and rejects promptly on pipe EOF', async () => {
  const { child, readPipe } = makeMockChild();
  const send = controller(child);
  const strErr = send('Test.stringErr');
  readPipe.write(JSON.stringify({ id: 1, error: 'plain failure' }) + '\0');
  await assert.rejects(strErr, /Test\.stringErr: plain failure/);

  const eofPending = send('Test.pipeEof');
  readPipe.end();
  await assert.rejects(
    Promise.race([
      eofPending,
      new Promise((_, reject) => setTimeout(() => reject(Error('hung waiting for exit')), 500)),
    ]),
    /Chromium control pipe closed/,
  );
  await assert.rejects(() => send('Test.afterEof'), /Chromium exited/);
});

test('native-environment-fixture exports valid wasm and enforces flags and size bounds', () => {
  assert.equal(WebAssembly.validate(fixture()), true);
  assert.equal(WebAssembly.validate(fixture(7, both())), true);
  assert.ok(Object.isFrozen(names) && Object.isFrozen(keys) && Object.isFrozen(shaderParts));
  for (const badFlags of [-1, 256, 1.5, NaN, null, '7']) {
    assert.throws(() => fixture(badFlags));
  }
  assert.throws(() => fixture(7, Buffer.alloc(126)));
  assert.throws(() => fixture(7, Buffer.alloc(16383)));
  assert.equal(readTree.name, 'readTree');
});

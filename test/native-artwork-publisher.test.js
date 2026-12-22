import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { clearArtwork, stageArtwork, statusArtwork } from '../tools/native-artwork.mjs';
import { parseArtwork } from '../lib/native-artwork.js';

const tool = fileURLToPath(new URL('../tools/native-artwork.mjs', import.meta.url));
const empty = { version: 1, files: [] };
const sha = data => createHash('sha256').update(data).digest('hex');
const row = (name, data) => ({ name, bytes: data.length, sha256: sha(data) });

function dds(color = 0, length = 132) {
  const data = Buffer.alloc(length);
  data.write('DDS ');
  for (const [offset, value] of [[4, 124], [8, 0x100f], [12, 1], [16, 1], [20, 4], [76, 32],
    [80, 0x41], [88, 32], [92, 0xff0000], [96, 0xff00], [100, 0xff], [104, 0xff000000], [108, 4096]])
    data.writeUInt32LE(value, offset);
  data.writeUInt32LE(color, 128);
  return data;
}

function mesh() {
  const data = Buffer.alloc(36);
  data.write('FORM');
  data.writeUInt32BE(28, 4);
  data.write('MESH', 8);
  return data;
}

function setup(t) {
  const temp = mkdtempSync(join(realpathSync.native(tmpdir()), 'artwork-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const app = join(temp, 'native app'), from = join(temp, 'upload');
  mkdirSync(app);
  mkdirSync(from);
  const dir = join(app, '.swg-artwork'), active = join(dir, 'active.json'), store = join(dir, 'blobs');
  const put = (name, bytes) => {
    const path = join(from, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    return path;
  };
  return { app, from, dir, active, store, temp, put };
}

test('staging publishes deterministic sorted rows and keeps old digest paths after replacement and clear', t => {
  const f = setup(t);
  assert.deepEqual(statusArtwork(f), empty);
  assert.equal(existsSync(f.dir), false);
  const a = dds(1), b = dds(2), m = mesh();
  const src = f.put('texture/a_0.dds', a);
  f.put('texture/a-1.dds', a);
  f.put('appearance/mesh/unit-a/item.msh', m);
  const files = [row('appearance/mesh/unit-a/item.msh', m), row('texture/a-1.dds', a), row('texture/a_0.dds', a)];
  const first = stageArtwork({ ...f, expected: files });
  assert.deepEqual(first, { version: 1, files });
  assert.deepEqual(parseArtwork(readFileSync(f.active, 'utf8')), first);
  assert.deepEqual(statusArtwork(f), first);
  assert.deepEqual(readdirSync(f.store).sort(), [sha(a), sha(m)].sort());
  const original = join(f.store, sha(a));
  const stamp = statSync(original, { bigint: true });
  stageArtwork(f);
  assert.equal(statSync(original, { bigint: true }).ino, stamp.ino);
  assert.equal(statSync(original, { bigint: true }).mtimeNs, stamp.mtimeNs);
  writeFileSync(src, b);
  const second = stageArtwork(f);
  assert.equal(second.files[2].sha256, sha(b));
  assert.deepEqual(readFileSync(original), a);
  assert.deepEqual(clearArtwork(f), empty);
  assert.deepEqual(statusArtwork(f), empty);
  assert.deepEqual(readFileSync(join(f.store, sha(b))), b);
  assert.deepEqual(readFileSync(src), b);
  assert.deepEqual(readdirSync(f.dir).sort(), ['active.json', 'blobs']);
});

test('expected files must match every sorted field before publication', t => {
  const f = setup(t);
  f.put('texture/a.dds', dds(1));
  f.put('texture/b.dds', dds(2));
  const a = row('texture/a.dds', dds(1)), b = row('texture/b.dds', dds(2));
  for (const expected of [null, [], [a], [b, a], [a, a], [a, { ...b, bytes: 133 }],
    [{ ...a, extra: 0 }, b], [a, { ...b, sha256: a.sha256 }], { version: 1, files: [a, b] }]) {
    assert.throws(() => stageArtwork({ ...f, expected }));
    assert.equal(existsSync(f.active), false);
    assert.equal(existsSync(f.store), false);
  }
  stageArtwork({ ...f, expected: [a, b] });
  const active = readFileSync(f.active);
  f.put('texture/a.dds', dds(3));
  assert.throws(() => stageArtwork({ ...f, expected: [a, b] }));
  assert.deepEqual(readFileSync(f.active), active);
});

test('empty, noncanonical, out-of-scope and damaged files cannot change the selection', t => {
  const f = setup(t);
  assert.throws(() => stageArtwork(f));
  const first = clearArtwork(f);
  for (const name of ['notes.txt', 'Texture/a.dds', 'texture/no/deeper.dds', 'texture/bad name.dds',
    'texture/app.DDS', 'texture/é.dds', 'appearance/hi.vsh', 'appearance/A/entry.msh',
    'appearance/item.dds', 'texture/under.msh', 'texture/' + 'a'.repeat(248) + '.dds']) {
    f.put(name, name.endsWith('.msh') ? mesh() : dds());
    assert.throws(() => stageArtwork(f));
    rmSync(f.from, { recursive: true });
  }
  for (const [offset, value] of [[0, 0], [4, 123], [12, 0], [16, 16385], [76, 0]]) {
    const bad = dds();
    bad.writeUInt32LE(value, offset);
    f.put('texture/x.dds', bad);
    assert.throws(() => stageArtwork(f));
  }
  for (const data of [dds().subarray(0, 128), Buffer.alloc(35), dds(1, 4194305)]) {
    f.put('texture/x.dds', data);
    assert.throws(() => stageArtwork(f));
  }
  f.put('texture/x.dds', dds());
  for (const offset of [0, 4, 8]) {
    const bad = mesh();
    bad[offset] ^= 1;
    f.put('appearance/x.msh', bad);
    assert.throws(() => stageArtwork(f));
  }
  assert.deepEqual(statusArtwork(f), first);
  assert.deepEqual(readdirSync(f.store), []);
});

test('the 32 MiB input budget includes duplicate content, and both limits are inclusive', t => {
  const f = setup(t);
  const large = dds(5, 4194304);
  for (let i = 0; i < 8; ++i) f.put('texture/item' + i + '.dds', large);
  assert.equal(stageArtwork(f).files.length, 8);
  f.put('texture/extra.dds', dds());
  assert.throws(() => stageArtwork(f), /budget/);
  assert.equal(statusArtwork(f).files.length, 8);
  rmSync(f.from, { recursive: true });
  for (let i = 0; i < 1024; ++i) f.put('texture/item' + i + '.dds', dds());
  assert.equal(stageArtwork(f).files.length, 1024);
  f.put('texture/extra.dds', dds());
  assert.throws(() => stageArtwork(f), /budget/);
  assert.equal(statusArtwork(f).files.length, 1024);
});

test('competing publishers, nonregular targets and existing damaged blobs fail without replacing active', t => {
  const f = setup(t), data = dds(6);
  f.put('texture/ok.dds', data);
  stageArtwork(f);
  const active = readFileSync(f.active);
  const lock = join(f.dir, 'publish.lock');
  mkdirSync(lock);
  assert.throws(() => stageArtwork(f), /locked/);
  assert.throws(() => clearArtwork(f), /locked/);
  assert.equal(existsSync(lock), true);
  rmSync(lock, { recursive: true });
  const bad = join(f.store, sha(data));
  writeFileSync(bad, dds(7));
  assert.throws(() => statusArtwork(f));
  assert.throws(() => stageArtwork(f), /corrupt/);
  assert.deepEqual(readFileSync(f.active), active);
  assert.deepEqual(readFileSync(bad), dds(7));
  assert.equal(existsSync(lock), false);
  unlinkSync(bad);
  mkdirSync(bad);
  assert.throws(() => stageArtwork(f));
  assert.deepEqual(readFileSync(f.active), active);
  writeFileSync(f.active, '{"version":1,"files":[{}]}');
  assert.throws(() => statusArtwork(f));
  assert.deepEqual(clearArtwork(f), empty);
});

test('publisher rejects aliases at input roots, their parents and every output layer', t => {
  const f = setup(t);
  const src = f.put('texture/x.dds', dds());
  const alias = join(f.temp, 'alias');
  symlinkSync(f.from, alias, 'junction');
  for (const from of [alias, join(alias, 'texture'), alias + sep + '..' + sep + 'upload'])
    assert.throws(() => stageArtwork({ ...f, from }));
  assert.throws(() => stageArtwork({ ...f, app: alias }));
  assert.throws(() => stageArtwork({ ...f, from: f.app }));
  linkSync(src, join(f.temp, 'other.dds'));
  assert.throws(() => stageArtwork(f));
  unlinkSync(join(f.temp, 'other.dds'));
  rmSync(f.dir, { recursive: true, force: true });
  for (const path of [f.dir, f.store, f.active, join(f.store, sha(dds()))]) {
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(f.from, path, 'junction');
    assert.throws(() => stageArtwork(f));
    unlinkSync(path);
  }
  assert.equal(existsSync(f.active), false);
  assert.deepEqual(readFileSync(src), dds());
});

test('file symlinks never become active or redirect a write', { skip: process.platform === 'win32' }, t => {
  const f = setup(t), bytes = dds();
  const src = f.put('texture/a.dds', bytes), link = join(f.from, 'texture/b.dds');
  symlinkSync(src, link);
  assert.throws(() => stageArtwork(f));
  unlinkSync(link);
  clearArtwork(f);
  const target = join(f.store, sha(bytes));
  symlinkSync(src, target);
  assert.throws(() => stageArtwork(f));
  unlinkSync(target);
  unlinkSync(f.active);
  symlinkSync(src, f.active);
  assert.throws(() => clearArtwork(f));
  assert.throws(() => statusArtwork(f));
  assert.deepEqual(readFileSync(src), bytes);
});

test('CLI accepts only explicit local commands with complete arguments', t => {
  const f = setup(t);
  f.put('appearance/example.msh', mesh());
  const run = (...args) => spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8', timeout: 10000 });
  const app = ['--app', f.app], from = ['--from', f.from];
  const staged = run('stage', ...from, ...app);
  assert.equal(staged.status, 0, staged.stderr);
  const manifest = JSON.parse(staged.stdout);
  assert.deepEqual(JSON.parse(run('status', ...app).stdout), manifest);
  for (const args of [['stage', ...app], ['clear', ...app, ...from], ['stage', ...app, ...app, ...from],
    ['stage', ...app, '--from'], ['reset', ...app]]) assert.equal(run(...args).status, 1);
  assert.deepEqual(statusArtwork(f), manifest);
  assert.deepEqual(JSON.parse(run('clear', ...app).stdout), empty);
});

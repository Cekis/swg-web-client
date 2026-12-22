import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync,
  statSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { clearArtwork, stageArtwork } from '../tools/native-artwork.mjs';
import { exportArtwork } from '../tools/export-native-artwork.mjs';

function fixture(t) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'export-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app'), from = join(root, 'update'), to = join(root, 'static site');
  mkdirSync(app);
  mkdirSync(join(from, 'appearance'), { recursive: true });
  writeFileSync(join(app, 'client.cfg'), 'private');
  writeFileSync(join(app, 'SwgClient.wasm'), 'private');
  const stage = value => {
    const data = Buffer.alloc(36, value);
    data.write('FORM');
    data.writeUInt32BE(28, 4);
    data.write('MESH', 8);
    writeFileSync(join(from, 'appearance/model.msh'), data);
    return stageArtwork({ app, from });
  };
  return { app, to, root, stage, index: join(to, 'active.json'), input: join(app, '.swg-artwork') };
}

test('CLI exports only selected independent bytes, preserves earlier public generations and clears explicitly', t => {
  const f = fixture(t);
  const run = () => spawnSync(process.execPath, [
    fileURLToPath(new URL('../tools/export-native-artwork.mjs', import.meta.url)), '--to', f.to, '--app', f.app,
  ], { encoding: 'utf8', timeout: 10000 });
  assert.equal(run().status, 1);
  assert.equal(existsSync(f.to), false);
  f.stage(1);
  const first = f.stage(2);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), first);
  assert.deepEqual(readdirSync(f.to).sort(), ['active.json', 'blobs']);
  const store = join(f.to, 'blobs'), hash = first.files[0].sha256;
  assert.deepEqual(readdirSync(store), [hash]);
  const copy = join(store, hash), source = join(f.input, 'blobs', hash);
  assert.deepEqual(readFileSync(copy), readFileSync(source));
  assert.deepEqual(readFileSync(f.index), readFileSync(join(f.input, 'active.json')));
  const info = statSync(copy, { bigint: true });
  assert.equal(info.nlink, 1n);
  assert.equal(statSync(source, { bigint: true }).nlink, 1n);
  exportArtwork(f);
  assert.equal(statSync(copy, { bigint: true }).mtimeNs, info.mtimeNs);
  const next = f.stage(3);
  assert.deepEqual(exportArtwork(f), next);
  const names = [hash, next.files[0].sha256].sort();
  assert.deepEqual(readdirSync(store).sort(), names);
  clearArtwork(f);
  assert.deepEqual(JSON.parse(run().stdout), { version: 1, files: [] });
  assert.deepEqual(readdirSync(store).sort(), names);
});

test('missing, corrupt or overlapping sources leave prior public selection intact', t => {
  const f = fixture(t);
  f.stage(4);
  assert.throws(() => exportArtwork({ ...f, to: join(f.app, 'public') }));
  assert.throws(() => exportArtwork({ ...f, to: f.root }));
  assert.equal(existsSync(join(f.app, 'public')), false);
  exportArtwork(f);
  const old = readFileSync(f.index), next = f.stage(5);
  writeFileSync(join(f.input, 'blobs', next.files[0].sha256), 'broken');
  assert.throws(() => exportArtwork(f));
  unlinkSync(join(f.input, 'active.json'));
  assert.throws(() => exportArtwork(f));
  assert.deepEqual(readFileSync(f.index), old);
});

test('only an empty or strictly dedicated directory is accepted', t => {
  const f = fixture(t);
  const first = f.stage(6);
  mkdirSync(f.to);
  const other = join(f.to, 'index.html');
  writeFileSync(other, 'existing site');
  assert.throws(() => exportArtwork(f));
  assert.equal(existsSync(f.index), false);
  assert.equal(readFileSync(other, 'utf8'), 'existing site');
  unlinkSync(other);
  assert.deepEqual(exportArtwork(f), first);
  const previous = readFileSync(f.index);
  f.stage(7);
  for (const name of ['.export.lock', 'blobs/extra', 'blobs/' + 'a'.repeat(64)]) {
    const extra = join(f.to, name);
    mkdirSync(extra);
    assert.throws(() => exportArtwork(f));
    assert.deepEqual(readFileSync(f.index), previous);
    rmSync(extra, { recursive: true });
  }
  const foreign = join(f.to, 'blobs', 'b'.repeat(64));
  writeFileSync(foreign, Buffer.alloc(36));
  assert.throws(() => exportArtwork(f));
  assert.deepEqual(readFileSync(f.index), previous);
});

test('source and target junctions cannot redirect publication', t => {
  const f = fixture(t);
  f.stage(8);
  const alias = join(f.root, 'alias');
  symlinkSync(f.app, alias, 'junction');
  assert.throws(() => exportArtwork({ ...f, app: alias }));
  assert.throws(() => exportArtwork({ ...f, to: alias }));
  assert.throws(() => exportArtwork({ ...f, to: join(alias, 'public') }));
  mkdirSync(f.to);
  symlinkSync(f.app, join(f.to, 'blobs'), 'junction');
  assert.throws(() => exportArtwork(f));
  assert.equal(existsSync(f.index), false);
  assert.equal(existsSync(join(f.app, 'public')), false);
});

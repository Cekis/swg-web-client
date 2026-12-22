import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { selection, verifyArchive } from '../lib/hd-library.js';
import { statusArtwork } from '../lib/native-artwork-store.js';
import { stageReleaseArtwork } from '../tools/stage-release-artwork.mjs';

const digest = b => createHash('sha256').update(b).digest('hex');
const texture = 'texture/panel.dds', mesh = 'appearance/mesh/frame.msh';
function image(n = 136) {
  const b = Buffer.alloc(n);
  b.write('DDS ');
  for (const [p, x] of [[4, 124], [12, 4], [16, 4], [76, 32]]) b.writeUInt32LE(x, p);
  return b;
}
function model() {
  const b = Buffer.alloc(64);
  b.write('FORM');
  b.writeUInt32BE(b.length - 8, 4);
  b.write('MESH', 8);
  return b;
}
function words(...args) {
  const b = Buffer.alloc(4 * args.length);
  args.forEach((x, i) => b.writeUInt32LE(x, 4 * i));
  return b;
}
// A tiny installed release with compressed members and real archive tables.
function setup(t, entries = [[mesh, model()], [texture, image()]]) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'art release-')));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const app = join(root, 'app'), library = join(root, 'library.json');
  mkdirSync(app);
  const packed = [], rows = [], names = [];
  let offset = 36, pos = 0;
  for (const [name, bytes] of entries) {
    const data = deflateSync(bytes), key = Buffer.from(name + '\0');
    packed.push(data);
    names.push(key);
    rows.push(words(0, bytes.length, offset, 2, data.length, pos));
    offset += data.length;
    pos += key.length;
  }
  const data = Buffer.concat([Buffer.from('EERT5000'),
    words(rows.length, offset, 0, rows.length * 24, 0, pos, pos), ...packed, ...rows, ...names]);
  const row = { name: 'akilleez_hd_web_starter.tre', files: rows.length, bytes: data.length, sha256: digest(data) };
  const catalog = { tag: 'test', starter: [row] };
  const pack = join(root, row.name);
  writeFileSync(pack, data);
  const receipt = { version: 1, tier: 'starter', root, stamps: [verifyArchive(pack, row)],
    id: selection('starter', catalog).id };
  writeFileSync(library, JSON.stringify(receipt));
  const stage = (...names) => stageReleaseArtwork({ app, library, names }, catalog);
  return { app, library, pack, stage, store: join(app, '.swg-artwork') };
}

test('exact installed members replace the complete selection and retain old blobs', async t => {
  const { app, stage, store } = setup(t);
  const first = await stage(texture, mesh);
  assert.deepEqual(first, statusArtwork({ app }));
  assert.deepEqual(first.files.map(r => r.name), [mesh, texture]);
  assert.deepEqual(await stage(mesh, texture), first);
  const next = await stage(texture);
  assert.deepEqual(next.files, [first.files[1]]);
  assert.deepEqual(readFileSync(join(store, 'blobs', digest(model()))), model());
  assert.deepEqual(readdirSync(app), ['.swg-artwork']);
});

test('missing, malformed or unapproved members leave the active generation unchanged', async t => {
  const { app, stage, store } = setup(t, [[mesh, model()], [texture, image()],
    ['texture/bad.dds', model()], ['texture/sub/other.dds', image()], ['shader/panel.sht', model()]]);
  const before = await stage(texture);
  mkdirSync(join(app, 'texture'));
  writeFileSync(join(app, 'texture', 'other.dds'), image());
  for (const names of [[], [mesh, 'texture/other.dds'], ['texture/bad.dds'], [texture, texture],
    ['Texture/panel.dds'], ['texture/../panel.dds'], ['texture/sub/other.dds'], ['shader/panel.sht']])
    await assert.rejects(stage(...names));
  mkdirSync(join(store, 'publish.lock'));
  await assert.rejects(stage(mesh), /locked/);
  assert.deepEqual(statusArtwork({ app }), before);
  assert.deepEqual(readdirSync(join(store, 'blobs')), [digest(image())]);
});

test('only a valid explicit receipt and an unchanged pack are accepted', async t => {
  const { app, library, pack, stage } = setup(t);
  await assert.rejects(stageReleaseArtwork({ app, library: 'relative.json', names: [texture] }));
  await assert.rejects(stageReleaseArtwork({ app, library, names: [texture] }), /HD library/);
  const before = await stage(mesh);
  writeFileSync(pack, Buffer.alloc(36));
  await assert.rejects(stage(texture));
  assert.deepEqual(statusArtwork({ app }), before);
});

test('per-file and aggregate limits apply to decoded bytes before publication', async t => {
  const limit = 4 * 1024 * 1024, block = image(limit);
  const entries = Array.from({ length: 9 }, (_, i) => ['texture/p' + i + '.dds', block]);
  const { app, stage } = setup(t, [...entries, [texture, image(limit + 1)]]);
  await assert.rejects(stage(texture));
  await assert.rejects(stage(...entries.map(e => e[0])), /budget/);
  assert.deepEqual(statusArtwork({ app }).files, []);
});

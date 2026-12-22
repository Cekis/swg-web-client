import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { openLibrary, selection, verifyArchive } from '../lib/hd-library.js';
import { release } from '../lib/hd-release.js';
import { indexReleaseArtwork } from '../tools/index-release-artwork.mjs';

const digest = b => createHash('sha256').update(b).digest('hex');
const image = 'texture/panel.dds', mesh = 'appearance/mesh/frame.msh';
function texture(n = 136) {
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

// Use a real TREE directory with the uncompressed member's stored-size field zero.
function setup(t, tier = 'starter', entries = [[image, texture(), 2], [mesh, model(), 0]]) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'release index-')));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const library = join(root, 'receipt.json');
  const archive = tier === 'starter' ? 'akilleez_hd_web_starter.tre' : 'akilleez_hd_core_tex_01.tre';
  const packed = [], rows = [], names = [];
  let offset = 36, pos = 0;
  for (const [name, bytes, method, options] of entries) {
    const data = method === 2 ? deflateSync(bytes, options) : bytes, key = Buffer.from(name + '\0');
    packed.push(data);
    names.push(key);
    rows.push(words(0, bytes.length, offset, method, method ? data.length : 0, pos));
    offset += data.length;
    pos += key.length;
  }
  const data = Buffer.concat([Buffer.from('EERT5000'),
    words(rows.length, offset, 0, rows.length * 24, 0, pos, pos), ...packed, ...rows, ...names]);
  const row = { name: archive, files: rows.length, bytes: data.length, sha256: digest(data) };
  const catalog = { tag: release.tag, starterTag: release.starterTag, [tier]: [row] };
  const pack = join(root, archive);
  writeFileSync(pack, data);
  writeFileSync(library, JSON.stringify({ version: 1, tier, root, stamps: [verifyArchive(pack, row)],
    id: selection(tier, catalog).id }));
  const index = (...names) => indexReleaseArtwork({ library, names }, catalog);
  return { root, pack, index, archive, library, catalog };
}

test('emit only release names and exact decoded hashes with both stored and deflated ranges', t => {
  for (const tier of ['starter', 'core']) {
    const { root, archive, index } = setup(t, tier);
    const entries = readdirSync(root);
    const packed = deflateSync(texture()).length;
    assert.deepEqual(index(image, mesh), {
      version: 2, tag: tier === 'starter' ? release.starterTag : release.tag, files: [
        { name: mesh, bytes: 64, sha256: digest(model()), archive, offset: 36 + packed, packed: 64, method: 0 },
        { name: image, bytes: 136, sha256: digest(texture()), archive, offset: 36, packed, method: 2 },
      ],
    });
    assert.deepEqual(readdirSync(root), entries);
  }
});

test('metadata cannot mutate the library and respects archive and receipt identity', t => {
  const { index, pack, library, catalog } = setup(t);
  const lib = openLibrary(library, catalog);
  assert.equal(lib.memberInfo('texture/missing.dds'), undefined);
  lib.memberInfo(image).offset = 0;
  assert.equal(lib.memberInfo(image).offset, 36);
  assert.throws(() => indexReleaseArtwork({ library, names: [image] }));
  writeFileSync(pack, Buffer.alloc(36));
  assert.throws(() => lib.memberInfo(image));
  assert.throws(() => index(image));
});

test('exact receipt required, no aliases, unsupported paths, malformed members or partial index', t => {
  const { index } = setup(t, 'starter', [[mesh, model(), 0], [image, model(), 2],
    ['shader/test.sht', model(), 0], ['texture/pbr/panel.dds', texture(), 2]]);
  assert.throws(() => indexReleaseArtwork({ library: 'receipt.json', names: [mesh] }));
  for (const names of [[], [mesh, mesh], [mesh, image], [mesh, 'texture/missing.dds'],
    ['Texture/panel.dds'], ['shader/test.sht'], ['texture/pbr/panel.dds'], ['appearance/../frame.msh'],
    Array.from({ length: 1025 }, (_, n) => 'texture/a' + n + '.dds')])
    assert.throws(() => index(...names));
});

test('both decoded and packed byte budgets apply even to valid headers', t => {
  const max = 4 * 1024 * 1024;
  const part = texture(Math.floor(max * 8 / 9));
  const entries = Array.from({ length: 9 }, (_, i) => ['texture/a' + i + '.dds', part, 2, { level: 0 }]);
  const raw = texture(max);
  const decoded = Array.from({ length: 9 }, (_, i) => ['texture/b' + i + '.dds', raw, 2]);
  const { index } = setup(t, 'starter', [...entries, ...decoded,
    ['texture/packed.dds', raw, 2, { level: 0 }],
    ['texture/decoded.dds', texture(max + 1), 2]]);
  assert.throws(() => index(...entries.map(e => e[0])), /budget/);
  assert.throws(() => index(...decoded.map(e => e[0])), /budget/);
  for (const kind of ['packed', 'decoded'])
    assert.throws(() => index('texture/' + kind + '.dds'), /budget/);
});

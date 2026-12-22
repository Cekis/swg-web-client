import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { Assets, indexToc } from '../lib/assets.js';
import { createNativeApp, parsePins } from '../lib/native-app.js';
import { archiveKey, VisualMounts } from '../lib/visual-mounts.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GEN_PINS = join(ROOT, 'tools', 'generate-native-pins.mjs');

function makeTempDir(t, prefix = 'f5-530-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function buildToc({ archives, entries }) {
  const fileBuf = Buffer.from(archives.join('\0') + '\0', 'latin1');
  const recs = [];
  const names = [];
  let nameOff = 0;
  for (const e of entries) {
    const rec = Buffer.alloc(24);
    rec[0] = e.method ?? 0;
    rec.writeUInt16LE(e.fileIndex ?? 0, 2);
    rec.writeUInt32LE(nameOff, 4);
    rec.writeUInt32LE(e.offset ?? 0, 12);
    rec.writeUInt32LE(e.length ?? 4, 16);
    rec.writeUInt32LE(e.packed ?? (e.length ?? 4), 20);
    recs.push(rec);
    const n = Buffer.from(e.name + '\0', 'latin1');
    names.push(n);
    nameOff += n.length;
  }
  const hdr = Buffer.alloc(36);
  hdr.write(' COT1000', 0, 8, 'latin1');
  hdr.writeUInt32LE(0, 8);
  hdr.writeUInt32LE(entries.length, 12);
  hdr.writeUInt32LE(0, 16);
  hdr.writeUInt32LE(fileBuf.length, 32);
  return Buffer.concat([hdr, fileBuf, ...recs, ...names]);
}

function buildTre(files) {
  const chunks = [];
  const table = Buffer.alloc(files.length * 24);
  const nameParts = [];
  let offset = 36;
  let nameOff = 0;
  for (let i = 0; i < files.length; i++) {
    const [name, data] = files[i];
    chunks.push(data);
    table.writeUInt32LE(data.length, i * 24 + 4);
    table.writeUInt32LE(offset, i * 24 + 8);
    table.writeUInt32LE(0, i * 24 + 12);
    table.writeUInt32LE(data.length, i * 24 + 16);
    table.writeUInt32LE(nameOff, i * 24 + 20);
    offset += data.length;
    const nb = Buffer.from(name + '\0', 'latin1');
    nameParts.push(nb);
    nameOff += nb.length;
  }
  const names = Buffer.concat(nameParts);
  const hdr = Buffer.alloc(36);
  hdr.write('EERT5000', 0, 8, 'latin1');
  hdr.writeUInt32LE(files.length, 8);
  hdr.writeUInt32LE(offset, 12);
  hdr.writeUInt32LE(0, 16);
  hdr.writeUInt32LE(table.length, 20);
  hdr.writeUInt32LE(0, 24);
  hdr.writeUInt32LE(names.length, 28);
  hdr.writeUInt32LE(names.length, 32);
  return Buffer.concat([hdr, ...chunks, table, names]);
}

function makeFakeDds(tag = 'A') {
  const buf = Buffer.alloc(144);
  buf.write('DDS ', 0, 4, 'ascii');
  buf.writeUInt32LE(124, 4);
  buf.writeUInt32LE(tag.charCodeAt(0), 128);
  return buf;
}

test('F5-530 indexToc and fromArchive agree on dotted archive names and reject malformed names', t => {
  const accepted = [
    'Mixed V3.0.tre',
    'patch.1.2.tre',
    'a.tre',
    'PATCH_00.TRE',
  ];
  for (const archive of accepted) {
    const entries = new Map();
    const toc = buildToc({ archives: [archive], entries: [{ name: 'texture/panel.dds' }] });
    assert.equal(indexToc(toc, entries, 0, false), true, `expected indexToc to accept ${archive}`);
    assert.equal(entries.get('texture/panel.dds')?.archive, archive);
  }

  const rejected = [
    '.hidden.tre',
    '.tre',
    'a..b.tre',
    'a..tre',
    ' leading.tre',
    'trailing .tre',
    ' akilleez_hd_01.tre',
    'sub/patch.tre',
    'sub\\patch.tre',
    'c:patch.tre',
    'bad\x01name.tre',
    'bad\x7fname.tre',
    'patch.toc',
  ];
  for (const archive of rejected) {
    const entries = new Map();
    const toc = buildToc({ archives: [archive], entries: [{ name: 'texture/panel.dds' }] });
    indexToc(toc, entries, 0, true);
    assert.equal(entries.has('texture/panel.dds'), false, `expected indexToc to reject ${JSON.stringify(archive)}`);
  }

  // Round-trip: Assets.file() reads both dotted archive name and allowlisted stock double-dot key,
  // while still rejecting non-allowlisted double-dot keys.
  const dir = makeTempDir(t, 'f5-530-assets-');
  const dds = makeFakeDds('Z');
  const treName = 'Mixed V3.0.tre';
  writeFileSync(join(dir, treName), dds);
  const toc = buildToc({
    archives: [treName],
    entries: [
      { name: 'texture/echo_base_signs..dds', offset: 0, length: dds.length, packed: dds.length },
      { name: 'texture/frn_all_painting_256x256_temple_blue_leaf..dds', offset: 0, length: dds.length, packed: dds.length },
      { name: 'texture/evil..dds', offset: 0, length: dds.length, packed: dds.length },
      { name: 'Texture\\Case_Test.DDS', offset: 0, length: dds.length, packed: dds.length },
    ],
  });
  writeFileSync(join(dir, 'sku0_client.toc'), toc);
  const assets = new Assets(undefined, dir, 'historical');
  assert.deepEqual(assets.file('TEXTURE\\ECHO_BASE_SIGNS..DDS'), dds);
  assert.deepEqual(assets.file('texture/frn_all_painting_256x256_temple_blue_leaf..dds'), dds);
  assert.deepEqual(assets.file('texture/case_test.dds'), dds);
  assert.equal(assets.file('texture/evil..dds'), undefined);
});

test('F5-530 replacementArchive leading-space bypass is blocked in historical indexToc', () => {
  const entries = new Map();
  const toc = buildToc({
    archives: [' akilleez_hd_01.tre', 'akilleez_hd_01.tre'],
    entries: [
      { name: 'texture/a.dds', fileIndex: 0 },
      { name: 'texture/b.dds', fileIndex: 1 },
    ],
  });
  indexToc(toc, entries, 0, true);
  assert.equal(entries.has('texture/a.dds'), false);
  assert.equal(entries.has('texture/b.dds'), false);
});

test('F5-530 Assets.resource handles uppercase APPEARANCE\\ mesh/lod references without double prefix', t => {
  const dir = makeTempDir(t, 'f5-530-apt-');
  const apt = Buffer.from('FORM0000APTC\x00APPEARANCE\\mesh\\box.msh\x00', 'latin1');
  const mesh = Buffer.alloc(12);
  mesh.write('FORM', 0, 4, 'ascii');
  mesh.writeUInt32BE(4, 4);
  mesh.write('MESH', 8, 4, 'ascii');
  const combined = Buffer.concat([apt, mesh]);
  const toc = buildToc({
    archives: ['patch.1.tre'],
    entries: [
      { name: 'appearance/box.apt', offset: 0, length: apt.length, packed: apt.length },
      { name: 'appearance/mesh/box.msh', offset: apt.length, length: mesh.length, packed: mesh.length },
    ],
  });
  writeFileSync(join(dir, 'patch.1.tre'), combined);
  writeFileSync(join(dir, 'sku0_client.toc'), toc);
  const assets = new Assets(undefined, dir, 'historical');
  const key = assets.register('APPEARANCE/BOX.APT');
  // Without the fix, resolved becomes 'appearance/appearance/mesh/box.msh' and never loads box.msh.
  // Verify resource() returns a gzipped JSON payload without throwing.
  const res = assets.resource(key);
  assert.ok(res && res.type === 'application/json' && Buffer.isBuffer(res.bytes));
});

test('F5-530 VisualMounts.resolve normalizes case/slashes and enforces archiveKey', t => {
  const dir = makeTempDir(t, 'f5-530-mounts-');
  const dds = makeFakeDds('M');
  writeFileSync(join(dir, 'custom.cfg'), '[SharedFile]\nmaxSearchPriority=90\nsearchTree_00_66="Mixed V3.0.tre"\n');
  writeFileSync(join(dir, 'Mixed V3.0.tre'), buildTre([['TEXTURE\\PANEL.DDS', dds]]));
  const mounts = new VisualMounts(dir, 1024 * 1024);

  assert.equal(mounts.resolve('TEXTURE\\PANEL.DDS', { sku: 0 })?.archive, 'Mixed V3.0.tre');
  assert.equal(mounts.resolve('Texture/Panel.Dds', { sku: 0 })?.archive, 'Mixed V3.0.tre');
  assert.equal(mounts.resolve(null, { sku: 0 }), undefined);
  assert.equal(mounts.resolve('texture/../secret.dds', { sku: 0 }), undefined);
  assert.equal(mounts.resolve('/etc/passwd.dds', { sku: 0 }), undefined);
  assert.equal(mounts.resolve('C:/Windows/a.dds', { sku: 0 }), undefined);
  assert.equal(mounts.resolve('texture/a\0b.dds', { sku: 0 }), undefined);
  assert.equal(archiveKey('texture/echo_base_signs..dds'), true);
});

test('F5-530 scanApp rejects double-dot filenames matching boot.mjs SAFE_ENTRY', async t => {
  const appDir = makeTempDir(t, 'f5-530-app-');
  writeFileSync(join(appDir, 'SwgClient.mjs'), 'export default 1;\n');
  writeFileSync(join(appDir, 'bad..mjs'), 'export default 2;\n');
  writeFileSync(join(appDir, 'bad..wasm'), Buffer.from('\0asm\x01\0\0\0'));

  // Using bad..mjs as entry must fail because scanApp excludes it.
  assert.throws(
    () => createNativeApp({ appDir, game: { status: async () => ({ ready: false }) }, entry: 'bad..mjs' }),
    /Invalid native entry module|has no bad\.\.mjs/
  );

  // Valid entry succeeds and does not serve bad..mjs or bad..wasm.
  const route = createNativeApp({ appDir, game: { status: async () => ({ ready: false }) }, entry: 'SwgClient.mjs' });
  for (const name of ['bad..mjs', 'bad..wasm']) {
    let statusCode;
    const res = {
      destroyed: false,
      writableEnded: false,
      writeHead(code) { statusCode = code; },
      end() {},
      once() {},
    };
    const req = {
      url: '/native/' + name,
      method: 'GET',
      headers: { host: '127.0.0.1:4000' },
      rawHeaders: ['Host', '127.0.0.1:4000'],
      socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1', localPort: 4000 },
    };
    await route(req, res);
    assert.equal(statusCode, 404, `expected 404 for ${name}`);
  }
});

test('F5-530 generate-native-pins mountMap aligns with parsePins archive name rules', t => {
  const dir = makeTempDir(t, 'f5-530-pins-');
  const hdDir = join(dir, 'hd');
  mkdirSync(hdDir);
  const tre = buildTre([['texture/panel.dds', makeFakeDds('P')]]);
  const badNames = ['.hidden.tre', '-dash.tre', 'a'.repeat(92) + '.tre'];
  for (const badName of badNames) {
    writeFileSync(join(hdDir, badName), tre);
    const cfg = join(dir, 'mount.cfg');
    writeFileSync(cfg, `[SharedFile]\nmaxSearchPriority=80\nsearchTree_00_60=${badName}\n`);
    const out = join(dir, 'indices.json');
    const res = spawnSync(process.execPath, [GEN_PINS, '--hd-dir', hdDir, '--mount-cfg', cfg, '--out-indices', out], {
      encoding: 'utf8',
    });
    assert.notEqual(res.status, 0, `expected mountMap failure for ${badName}`);
    assert.match(res.stderr, /Expected unique, flat HD searchTree mounts/);
    rmSync(join(hdDir, badName));
  }

  // Valid lowercase dotted single-segment name passes both mountMap and parsePins.
  const okName = 'patch.v1.tre';
  writeFileSync(join(hdDir, okName), tre);
  const cfg = join(dir, 'mount.cfg');
  writeFileSync(cfg, `[SharedFile]\nmaxSearchPriority=80\nsearchTree_00_60=${okName}\n`);
  const out = join(dir, 'indices.json');
  const res = spawnSync(process.execPath, [GEN_PINS, '--hd-dir', hdDir, '--mount-cfg', cfg, '--out-indices', out], {
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr);
  const parsed = parsePins(JSON.stringify([{
    name: okName, role: 'hd', priority: 60, bytes: tre.length, head: 36, sha256: sha256(tre.subarray(0, 36)),
  }]));
  assert.equal(parsed[0].name, okName);
});

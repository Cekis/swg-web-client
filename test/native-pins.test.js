import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCatalog, looseRootSizes, parsePins } from '../lib/native-app.js';
import { bindArchives } from '../public/native/boot.mjs';

const tool = fileURLToPath(new URL('../tools/generate-native-pins.mjs', import.meta.url));
const hash = data => createHash('sha256').update(data).digest('hex');

// Synthetic TREE 0005 with one uncompressed member. Changing its name changes the index.
function tree(key) {
  const names = Buffer.from('texture/' + key + '.dds\0');
  const file = Buffer.alloc(36 + 4 + 24 + names.length);
  file.write('EERT5000');
  [1, 40, 0, 24, 0, names.length, names.length].forEach((n, i) => file.writeUInt32LE(n, 8 + 4 * i));
  file.writeUInt32LE(4, 44);
  file.writeUInt32LE(36, 48);
  names.copy(file, 64);
  return file;
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'native-pins-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const d of ['hd', 'pbr', 'game']) mkdirSync(join(root, d));
  const initial = ['stock', 'source'].map((role, priority) => {
    const name = role + '.tre', file = tree(role);
    writeFileSync(join(root, 'game', name), file);
    return { name, role, priority, bytes: file.length, head: 36, sha256: hash(file.subarray(0, 36)) };
  });
  const output = join(root, 'indices.json');
  writeFileSync(output, JSON.stringify(initial));
  return {
    root,
    add(folder, name, key = name.slice(0, -4)) {
      const file = tree(key);
      for (const d of [folder, 'game']) writeFileSync(join(root, d, name), file);
    },
    config(text) { writeFileSync(join(root, 'overlay.cfg'), text); },
    setRows(rows) { writeFileSync(output, JSON.stringify(rows)); },
    generate(...args) {
      const cmd = [tool, '--base-indices', output, '--out-indices', output, ...args];
      return spawnSync(process.execPath, cmd, { cwd: root, encoding: 'utf8' });
    },
    rows() { return parsePins(readFileSync(output, 'utf8')); },
    mounts(edition) {
      const { manifest } = buildCatalog(join(root, 'game'), edition, this.rows());
      const heap = Buffer.alloc(512), installed = [];
      const module = {
        HEAPU8: heap, _malloc: () => 64n, _free: p => assert.equal(p, 64n),
        _swg_archive_count: () => installed.length, _swg_archive_seal: () => installed.length,
        _swg_archive_add(p, id) {
          assert.equal(typeof p, 'bigint');
          assert.equal(typeof id, 'bigint');
          installed.push(heap.toString('ascii', Number(p), heap.indexOf(0, Number(p))));
          return 1;
        },
      };
      const mounts = bindArchives(module, JSON.parse(manifest));
      assert.deepEqual(installed.sort(), mounts.map(row => row.name).sort());
      return mounts.map(row => [row.name, row.priority]);
    },
  };
}

const full = ['--hd-dir', 'hd', '--pbr-dir', 'pbr'];
const hd = 'akilleez_hd_core_tex_01.tre', compat = 'akilleez_hd_compat_source.tre';
const pbr = 'akilleez_hd_pbr_orm_01.tre';
const stock = [['stock.tre', 0]], source = [...stock, ['source.tre', 1]];

test('updating either archive group preserves the other through Memory64 registration', t => {
  const f = fixture(t);
  f.add('hd', hd);
  f.add('hd', compat);
  f.add('pbr', pbr);
  const want = [...source, [hd, 60], [pbr, 85], [compat, 99]];
  const run = f.generate(...full);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(f.mounts('hd'), want);
  for (const [dir, name] of [['pbr', pbr], ['hd', hd]]) {
    const before = f.rows();
    f.add(dir, name, 'updated_' + dir);
    const result = f.generate('--' + dir + '-dir', dir);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(f.mounts('hd'), want);
    assert.deepEqual(f.mounts('historical'), stock);
    assert.deepEqual(f.mounts('source'), source);
    const rows = new Map(f.rows().map(row => [row.name, row]));
    for (const old of before) {
      if (old.name === name) assert.notEqual(rows.get(name).indexHash, old.indexHash);
      else assert.deepEqual(rows.get(old.name), old);
    }
  }
});

test('OPT-115: symlinked HD .tre is rejected loudly while --skip-non-hd still filters non-HD symlinks first', t => {
  const f = fixture(t);
  const outside = mkdtempSync(join(tmpdir(), 'native-pins-sym-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const ext = join(outside, 'ext.tre');
  writeFileSync(ext, tree('ext'));

  f.add('hd', hd);
  const before = f.rows();
  const hdSym = join(f.root, 'hd', 'akilleez_hd_core_tex_02.tre');
  symlinkSync(ext, hdSym);
  for (const extra of [[], ['--skip-non-hd']]) {
    const res = f.generate('--hd-dir', 'hd', ...extra);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /Not a regular file: akilleez_hd_core_tex_02\.tre/);
    assert.deepEqual(f.rows(), before);
  }

  rmSync(hdSym);
  symlinkSync(ext, join(f.root, 'hd', 'legacy_stock.tre'));
  const skipped = f.generate('--hd-dir', 'hd', '--skip-non-hd');
  assert.equal(skipped.status, 0, skipped.stderr);
  assert.match(skipped.stderr, /Skipped 1 non-HD archive\(s\)/);
  assert.equal(f.rows().some(r => r.name === 'legacy_stock.tre'), false);
  assert.equal(f.rows().some(r => r.name === hd), true);
});

test('OPT-115: priority 59/60..99 collisions with retained source/stock rows fail without --mount-cfg and name offenders', t => {
  // Priority 59 collision (26 core_tex + PBR maps core_tex_01 -> 59) without --mount-cfg.
  const f59 = fixture(t);
  const s59 = tree('source_59');
  f59.setRows([
    ...f59.rows(),
    { name: 'source_59.tre', role: 'source', priority: 59, bytes: s59.length, head: 36, sha256: hash(s59.subarray(0, 36)) },
  ]);
  const base59 = f59.rows();
  for (let i = 1; i <= 26; i++) f59.add('hd', `akilleez_hd_core_tex_${String(i).padStart(2, '0')}.tre`);
  f59.add('pbr', pbr);
  const r59 = f59.generate('--hd-dir', 'hd', '--pbr-dir', 'pbr');
  assert.equal(r59.status, 1);
  assert.match(r59.stderr, /Conflicting HD mount priority 59: akilleez_hd_core_tex_01\.tre vs source_59\.tre/);
  assert.deepEqual(f59.rows(), base59);

  // Priority 60 collision with retained stock row without --mount-cfg.
  const f60 = fixture(t);
  const s60 = tree('stock_60');
  f60.setRows([
    ...f60.rows(),
    { name: 'stock_60.tre', role: 'stock', priority: 60, bytes: s60.length, head: 36, sha256: hash(s60.subarray(0, 36)) },
  ]);
  f60.add('hd', hd);
  const r60 = f60.generate('--hd-dir', 'hd');
  assert.equal(r60.status, 1);
  assert.match(r60.stderr, /Conflicting HD mount priority 60: akilleez_hd_core_tex_01\.tre vs stock_60\.tre/);

  // HD-vs-HD duplicate priority includes priority and both colliding names.
  const g = fixture(t);
  g.add('hd', 'a_compat_source.tre');
  g.add('hd', 'b_compat_source.tre');
  const rg = g.generate('--hd-dir', 'hd');
  assert.equal(rg.status, 1);
  assert.match(rg.stderr, /Conflicting HD mount priority 99: a_compat_source\.tre vs b_compat_source\.tre/);
});

test('OPT-115: refuses to overwrite scanned --hd-dir, --pbr-dir, or --loose-dir inputs even without --hash-dir', t => {
  const f = fixture(t);
  f.add('hd', hd);
  f.add('pbr', pbr);
  const looseDir = join(f.root, 'loose');
  mkdirSync(looseDir);
  for (const [name, size] of looseRootSizes) writeFileSync(join(looseDir, name), Buffer.alloc(size, 0x33));

  const hdTarget = join(f.root, 'hd', hd);
  const hdOrig = readFileSync(hdTarget);
  const rHd = spawnSync(process.execPath, [tool, '--hd-dir', join(f.root, 'hd'), '--out-indices', hdTarget], { encoding: 'utf8' });
  assert.equal(rHd.status, 1);
  assert.match(rHd.stderr, /Refusing to overwrite a pinned archive/);
  assert.deepEqual(readFileSync(hdTarget), hdOrig);

  const pbrTarget = join(f.root, 'pbr', pbr);
  const pbrOrig = readFileSync(pbrTarget);
  const rPbr = spawnSync(process.execPath, [tool, '--pbr-dir', join(f.root, 'pbr'), '--out-indices', pbrTarget], { encoding: 'utf8' });
  assert.equal(rPbr.status, 1);
  assert.match(rPbr.stderr, /Refusing to overwrite a pinned archive/);
  assert.deepEqual(readFileSync(pbrTarget), pbrOrig);

  const looseTarget = join(looseDir, 'pbr_materials.json');
  const looseOrig = readFileSync(looseTarget);
  const rLoose = spawnSync(process.execPath, [tool, '--loose-dir', looseDir, '--out-loose', looseTarget], { encoding: 'utf8' });
  assert.equal(rLoose.status, 1);
  assert.match(rLoose.stderr, /Refusing to overwrite a pinned archive/);
  assert.deepEqual(readFileSync(looseTarget), looseOrig);

  const outIdx = join(f.root, 'unwritten.json');
  const rCross = spawnSync(process.execPath, [
    tool, '--hd-dir', join(f.root, 'hd'), '--out-indices', outIdx, '--loose-dir', looseDir, '--out-loose', hdTarget,
  ], { encoding: 'utf8' });
  assert.equal(rCross.status, 1);
  assert.match(rCross.stderr, /Refusing to overwrite a pinned archive/);
  assert.equal(existsSync(outIdx), false);
  assert.deepEqual(readFileSync(hdTarget), hdOrig);
});

test('OPT-115: primary write/rename error is not masked by secondary closeSync/unlinkSync failure in finally', t => {
  const f = fixture(t);
  f.add('hd', hd);
  const hookUrl = code => 'data:text/javascript;base64,' + Buffer.from(code, 'utf8').toString('base64');

  const renameHook = hookUrl(`
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    fs.renameSync = () => { throw Object.assign(new Error('PRIMARY_RENAME_EIO'), { code: 'EIO' }); };
    fs.unlinkSync = () => { throw Object.assign(new Error('SECONDARY_UNLINK_EACCES'), { code: 'EACCES' }); };
    syncBuiltinESMExports();
  `);
  const r1 = spawnSync(process.execPath, [
    '--import', renameHook, tool, '--hd-dir', join(f.root, 'hd'), '--out-indices', join(f.root, 'out1.json'),
  ], { encoding: 'utf8' });
  assert.equal(r1.status, 1);
  assert.match(r1.stderr, /PRIMARY_RENAME_EIO/);
  assert.doesNotMatch(r1.stderr, /SECONDARY_UNLINK_EACCES/);

  const writeHook = hookUrl(`
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const origClose = fs.closeSync;
    let armed = false;
    fs.writeFileSync = () => { armed = true; throw Object.assign(new Error('PRIMARY_WRITE_ENOSPC'), { code: 'ENOSPC' }); };
    fs.closeSync = fd => {
      if (armed) { try { origClose(fd); } catch {} throw Object.assign(new Error('SECONDARY_CLOSE_EIO'), { code: 'EIO' }); }
      return origClose(fd);
    };
    fs.unlinkSync = () => { throw Object.assign(new Error('SECONDARY_UNLINK_EACCES'), { code: 'EACCES' }); };
    syncBuiltinESMExports();
  `);
  const r2 = spawnSync(process.execPath, [
    '--import', writeHook, tool, '--hd-dir', join(f.root, 'hd'), '--out-indices', join(f.root, 'out2.json'),
  ], { encoding: 'utf8' });
  assert.equal(r2.status, 1);
  assert.match(r2.stderr, /PRIMARY_WRITE_ENOSPC/);
  assert.doesNotMatch(r2.stderr, /SECONDARY_CLOSE_EIO|SECONDARY_UNLINK_EACCES/);
});

test('empty explicit archive input cannot silently replace a working catalog', t => {
  const f = fixture(t);
  f.add('hd', hd);
  assert.equal(f.generate('--hd-dir', 'hd').status, 0);
  const before = f.rows();
  const result = f.generate('--pbr-dir', 'pbr');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /no .*TRE/i);
  assert.deepEqual(f.rows(), before);
});

test('adding material packs cannot silently drop the legacy texture at priority 85', t => {
  const f = fixture(t);
  f.add('hd', 'akilleez_hd_core_tex_26.tre');
  assert.equal(f.generate('--hd-dir', 'hd').status, 0);
  const base = f.rows();
  base.at(-1).priority = 85;
  f.setRows(base);
  f.add('pbr', pbr);
  const result = f.generate('--pbr-dir', 'pbr');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /conflicting HD/i);
  assert.deepEqual(f.rows(), base);
});

test('native full and extended layouts preserve shard suffixes, gaps and precedence', t => {
  for (const extended of [false, true]) {
    const f = fixture(t), expected = [...source];
    function group(kind, count, first) {
      for (let i = 1; i <= count; i++) {
        const name = 'akilleez_hd_' + kind + '_' + String(i).padStart(2, '0') + '.tre';
        f.add('hd', name);
        expected.push([name, first + i - 1]);
      }
    }
    group('core_tex', extended ? 26 : 21, 60);
    if (!extended) group('pbr_orm', 10, 85);
    group('wave2_geom', 4, 95);
    f.add('hd', compat);
    const result = f.generate('--hd-dir', 'hd', ...extended ? [] : ['--pbr-dir', 'hd']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(f.mounts('hd'), [...expected, [compat, 99]]);
  }
  const f = fixture(t);
  f.add('hd', 'akilleez_hd_wave2_geom_04.tre');
  assert.equal(f.generate('--hd-dir', 'hd').status, 0);
  assert.deepEqual(f.mounts('hd').at(-1), ['akilleez_hd_wave2_geom_04.tre', 98]);
});

test('web preview shards have no implicit native order', t => {
  const f = fixture(t), base = f.rows();
  f.add('hd', 'akilleez_hd_web_geometry_01.tre');
  const result = f.generate('--hd-dir', 'hd');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /no native mount/i);
  assert.deepEqual(f.rows(), base);
});

test('only native numbered shards extend the compact layout and compatibility has one slot', t => {
  const f = fixture(t);
  for (let i = 1; i <= 25; i++) f.add('hd', 'akilleez_hd_core_tex_' + String(i).padStart(2, '0') + '.tre');
  f.add('hd', 'extra.tre');
  assert.match(f.generate('--hd-dir', 'hd').stderr, /Too many full_hd shards/);
  const g = fixture(t);
  g.add('hd', 'a_compat_source.tre');
  g.add('hd', 'b_compat_source.tre');
  assert.match(g.generate('--hd-dir', 'hd').stderr, /Conflicting HD/);
});

test('a flat explicit HD overlay supplies all priorities, including the optional web roster', async t => {
  const { release } = await import('../lib/hd-release.js');
  const f = fixture(t);
  const roster = [...release.core, ...release.materials].map(row => row.name);
  // Deliberately unlike either native layout. This verifies literal mapping only.
  const assigned = roster.map((name, i) => [name, 97 - 2 * i]);
  for (const name of roster) f.add('hd', name);
  f.config(['[SharedFile]', 'maxSearchPriority=99', ...assigned.map(([name, p]) =>
    'searchTree_00_' + p + '=' + name), '[Other]', 'sample=1'].join('\r\n'));
  const run = f.generate('--hd-dir', 'hd', '--pbr-dir', 'hd', '--mount-cfg', 'overlay.cfg');
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(f.mounts('hd'), [...source, ...assigned.reverse()]);
  assert.deepEqual(f.mounts('historical'), stock);
});

test('ambiguous, incomplete and unreachable mount lists leave prior pins untouched', t => {
  const f = fixture(t);
  f.add('hd', hd);
  f.add('hd', compat);
  assert.equal(f.generate('--hd-dir', 'hd').status, 0);
  const before = f.rows();
  const header = '[SharedFile]\nmaxSearchPriority=98\nsearchTree_00_60=' + hd + '\n';
  const row = 'searchTree_00_98=' + compat;
  for (const extra of ['', 'searchTree_00_60=' + compat, 'searchTree_00_99=' + compat,
    'searchTree_00_98=other.tre', 'searchTree_00_1=' + compat, 'SearchTree_00_98=' + compat,
    row + '\n' + row, row + '\n.include other.cfg',
    row + '\nsearchTree_00_71=other.tre']) {
    f.config(header + extra);
    assert.notEqual(f.generate('--hd-dir', 'hd', '--mount-cfg', 'overlay.cfg').status, 0);
    assert.deepEqual(f.rows(), before);
  }
});

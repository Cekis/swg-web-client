import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import {
  UsageError,
  checkHdStockOverlap,
  formatTextReport,
  main,
  parseArgs,
  readTre5Entries,
} from '../tools/check-hd-stock-overlap.mjs';

const TOOL = fileURLToPath(new URL('../tools/check-hd-stock-overlap.mjs', import.meta.url));

function makeDir(t, prefix = 'swg-overlap-') {
  const dir = mkdtempSync(join(realpathSync.native(tmpdir()), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function buildTre5(members) {
  const dataParts = [];
  const tableBuf = Buffer.alloc(members.length * 24);
  const nameParts = [];
  let dataOff = 36;
  let nameOff = 0;

  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const nameBuf = Buffer.from(m.name + '\0', 'latin1');
    nameParts.push(nameBuf);
    const body = Buffer.isBuffer(m.data) ? m.data : Buffer.from(m.data ?? '');
    const method = m.method ?? 0;
    const raw = body.length === 0 ? Buffer.alloc(0) : (method === 2 ? deflateSync(body) : body);
    const at = i * 24;
    tableBuf.writeUInt32LE(i + 1, at); // synthetic crc
    tableBuf.writeUInt32LE(body.length, at + 4);
    tableBuf.writeUInt32LE(body.length === 0 ? 0 : dataOff, at + 8);
    tableBuf.writeUInt32LE(body.length === 0 ? 0 : method, at + 12);
    tableBuf.writeUInt32LE(body.length === 0 ? 0 : (method === 2 ? raw.length : 0), at + 16);
    tableBuf.writeUInt32LE(nameOff, at + 20);
    dataParts.push(raw);
    dataOff += raw.length;
    nameOff += nameBuf.length;
  }

  const namesRaw = Buffer.concat(nameParts);
  const tableComp = deflateSync(tableBuf);
  const namesComp = deflateSync(namesRaw);
  const hdr = Buffer.alloc(36);
  hdr.write('EERT5000', 0, 'latin1');
  hdr.writeUInt32LE(members.length, 8);
  hdr.writeUInt32LE(dataOff, 12);
  hdr.writeUInt32LE(2, 16);
  hdr.writeUInt32LE(tableComp.length, 20);
  hdr.writeUInt32LE(2, 24);
  hdr.writeUInt32LE(namesComp.length, 28);
  hdr.writeUInt32LE(namesRaw.length, 32);
  return Buffer.concat([hdr, ...dataParts, tableComp, namesComp]);
}

function buildTre6(members) {
  const hdr = Buffer.alloc(36);
  hdr.write('EERT6000', 0, 'latin1');
  const dataParts = [hdr];
  const records = [];
  let dataOff = 36;
  for (const m of members) {
    const body = Buffer.isBuffer(m.data) ? m.data : Buffer.from(m.data ?? '');
    const method = m.method ?? 0;
    const raw = body.length === 0 ? Buffer.alloc(0) : (method === 2 ? deflateSync(body) : body);
    records.push({
      name: m.name,
      archiveIndex: m.archiveIndex ?? 0,
      method: body.length === 0 ? 0 : method,
      offset: body.length === 0 ? 0 : dataOff,
      length: body.length,
      packed: body.length === 0 ? 0 : (method === 2 ? raw.length : 0),
    });
    dataParts.push(raw);
    dataOff += raw.length;
  }
  return { buf: Buffer.concat(dataParts), records };
}

function buildToc1(archives, records) {
  const archiveTable = Buffer.concat(archives.map(a => Buffer.from(a + '\0', 'latin1')));
  const rows = Buffer.alloc(records.length * 24);
  const nameParts = [];
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const at = i * 24;
    rows[at] = r.method ?? 0;
    rows.writeUInt16LE(r.archiveIndex ?? 0, at + 2);
    rows.writeUInt32LE(r.offset ?? 0, at + 12);
    rows.writeUInt32LE(r.length ?? 0, at + 16);
    rows.writeUInt32LE(r.packed ?? 0, at + 20);
    nameParts.push(Buffer.from(r.name + '\0', 'latin1'));
  }
  const namesBuf = Buffer.concat(nameParts);
  const hdr = Buffer.alloc(36);
  hdr.write(' COT1000', 0, 'latin1');
  hdr.writeUInt32LE(0, 8);
  hdr.writeUInt32LE(records.length, 12);
  hdr.writeUInt32LE(rows.length, 16);
  hdr.writeUInt32LE(namesBuf.length, 20);
  hdr.writeUInt32LE(namesBuf.length, 24);
  hdr.writeUInt32LE(archives.length, 28);
  hdr.writeUInt32LE(archiveTable.length, 32);
  return Buffer.concat([hdr, archiveTable, rows, namesBuf]);
}

function makeBufIo() {
  let stdout = '';
  let stderr = '';
  return {
    io: { stdout: { write: s => { stdout += s; } }, stderr: { write: s => { stderr += s; } } },
    get stdout() { return stdout; },
    get stderr() { return stderr; },
  };
}

test('clean HD pack passes (exit 0) including new, resized, and modified same-length files', async t => {
  const root = makeDir(t);
  const stockDir = join(root, 'stock');
  const hdDir = join(root, 'hd');
  mkdirSync(stockDir);
  mkdirSync(hdDir);

  writeFileSync(join(stockDir, 'data_other_00.tre'), buildTre5([
    { name: 'texture/ground.dds', data: 'AAAA-STOCK-1', method: 0 },
    { name: 'shader/rock.sht', data: 'BBBB-STOCK-2', method: 2 },
    { name: 'appearance/mesh/old.msh', data: 'CCCCCCCCCC', method: 0 },
  ]));
  writeFileSync(join(hdDir, 'akilleez_hd_core_tex_01.tre'), buildTre5([
    { name: 'texture/ground.dds', data: 'AAAA-HD-BIGGER-1', method: 2 },
    { name: 'shader/rock.sht', data: 'BBBB-HD-ED-2', method: 0 },
    { name: 'appearance/mesh/new_only.msh', data: 'NEW-REMASTER-ASSET', method: 2 },
    { name: 'appearance/mesh/removed.msh', data: Buffer.alloc(0), method: 0 }, // tombstone
  ]));

  const cap = makeBufIo();
  const code = await main(['--stock-dir', stockDir, '--hd-dir', hdDir, '--json'], cap.io);
  assert.equal(code, 0);
  const rep = JSON.parse(cap.stdout);
  assert.equal(rep.ok, true);
  assert.equal(rep.overlapCount, 0);
  assert.equal(rep.strictSameLengthCount, 0);
  assert.equal(rep.hdMembersScanned, 3);
  assert.equal(cap.stdout.includes(root), false, 'report must not leak raw host paths');
});

test('detects unchanged stock copies across raw, zlib, and non-visual extensions (.prt, .tab, .wav)', async t => {
  const root = makeDir(t);
  const stockDir = join(root, 'stock');
  const hdDir = join(root, 'hd');
  mkdirSync(stockDir);
  mkdirSync(hdDir);

  writeFileSync(join(stockDir, 'data_other_00.tre'), buildTre5([
    { name: 'appearance/effect.prt', data: 'PRT-STOCK-PAYLOAD-001', method: 0 },
    { name: 'datatables/test.tab', data: 'TAB-STOCK-PAYLOAD-002', method: 2 },
    { name: 'sound/beep.wav', data: 'WAV-STOCK-PAYLOAD-003', method: 0 },
    { name: 'texture/mod.dds', data: 'DDS-STOCK-1234', method: 0 },
  ]));
  // Write HD copies with opposite compression methods to prove decompressed SHA-256 matching.
  writeFileSync(join(hdDir, 'akilleez_hd_wave2_geom_01.tre'), buildTre5([
    { name: 'appearance/effect.prt', data: 'PRT-STOCK-PAYLOAD-001', method: 2 },
    { name: 'datatables/test.tab', data: 'TAB-STOCK-PAYLOAD-002', method: 0 },
    { name: 'sound/beep.wav', data: 'WAV-STOCK-PAYLOAD-003', method: 2 },
    { name: 'texture/mod.dds', data: 'DDS-HD-99-1234', method: 0 }, // same len, diff bytes
  ]));

  const cap = makeBufIo();
  const code = await main(['--stock-dir', stockDir, '--hd-dir', hdDir, '--json'], cap.io);
  assert.equal(code, 1);
  const rep = JSON.parse(cap.stdout);
  assert.equal(rep.ok, false);
  assert.equal(rep.overlapCount, 3);
  assert.deepEqual(
    rep.byExtension.map(e => [e.extension, e.count]),
    [['.prt', 1], ['.tab', 1], ['.wav', 1]],
  );
  assert.equal(cap.stdout.includes(root), false);

  // --strict-same-length also flags the same-length modified texture/mod.dds
  const strictCap = makeBufIo();
  const strictCode = await main(['--stock-dir', stockDir, '--hd-dir', hdDir, '--strict-same-length', '--json'], strictCap.io);
  assert.equal(strictCode, 1);
  const strictRep = JSON.parse(strictCap.stdout);
  assert.equal(strictRep.overlapCount, 3);
  assert.equal(strictRep.strictSameLengthCount, 1);
  assert.ok(strictRep.findings.some(f => f.virtualPath === 'texture/mod.dds' && f.reason === 'same_length_diff_bytes'));
});

test('excludes akilleez_hd_* and swgsource_* by default and never self-matches', async t => {
  const root = makeDir(t);
  writeFileSync(join(root, 'data_other_00.tre'), buildTre5([
    { name: 'texture/clean.dds', data: 'STOCK-A' },
  ]));
  writeFileSync(join(root, 'swgsource_3.0.tre'), buildTre5([
    { name: 'texture/src.dds', data: 'SOURCE-B' },
  ]));
  writeFileSync(join(root, 'akilleez_hd_wave2_geom_01.tre'), buildTre5([
    { name: 'texture/src.dds', data: 'SOURCE-B' },
  ]));

  // Default excludes swgsource_3.0.tre and skips self (dev:ino).
  const clean = await checkHdStockOverlap(parseArgs([
    '--stock-dir', root,
    '--pack', join(root, 'akilleez_hd_wave2_geom_01.tre'),
  ]));
  assert.equal(clean.ok, true);
  assert.equal(clean.overlapCount, 0);

  // --include-all-stock includes swgsource_3.0.tre while still skipping self.
  const all = await checkHdStockOverlap(parseArgs([
    '--stock-dir', root,
    '--pack', join(root, 'akilleez_hd_wave2_geom_01.tre'),
    '--include-all-stock',
  ]));
  assert.equal(all.ok, false);
  assert.equal(all.overlapCount, 1);
  assert.equal(all.findings[0].stockArchive, 'swgsource_3.0.tre');
});

test('--check-load-order reports HD archive shadowed by higher-priority stock archive', async t => {
  const root = makeDir(t);
  const stockDir = join(root, 'stock');
  const hdDir = join(root, 'hd');
  mkdirSync(stockDir);
  mkdirSync(hdDir);

  writeFileSync(join(stockDir, 'patch_10.tre'), buildTre5([{ name: 'texture/a.dds', data: 'STOCK-A' }]));
  writeFileSync(join(hdDir, 'akilleez_hd_core_tex_01.tre'), buildTre5([{ name: 'texture/b.dds', data: 'HD-B' }]));
  writeFileSync(join(stockDir, 'custom.cfg'), '[SharedFile]\nmaxSearchPriority=60\nsearchTree_00_50=patch_10.tre\nsearchTree_00_40=akilleez_hd_core_tex_01.tre\n');

  const rep = await checkHdStockOverlap(parseArgs([
    '--stock-dir', stockDir,
    '--hd-dir', hdDir,
    '--check-load-order',
  ]));
  assert.equal(rep.ok, false);
  assert.equal(rep.loadOrderIssues.length, 1);
  assert.equal(rep.loadOrderIssues[0].reason, 'hd_priority_not_above_stock');
});

test('rejects symlinks, hardlinks, corrupt TRE5, usage errors (exit 2), and runs via symlink', async t => {
  const root = makeDir(t);
  const stockDir = join(root, 'stock');
  const realHd = join(root, 'hd');
  mkdirSync(stockDir);
  mkdirSync(realHd);

  const validTre = join(realHd, 'akilleez_hd_core_tex_01.tre');
  writeFileSync(validTre, buildTre5([{ name: 'texture/x.dds', data: 'OK-DATA' }]));
  writeFileSync(join(stockDir, 'data_00.tre'), buildTre5([{ name: 'texture/y.dds', data: 'STOCK-Y' }]));

  // Symlinked directory rejected.
  const symDir = join(root, 'hd-link');
  symlinkSync(realHd, symDir);
  const cSym = makeBufIo();
  assert.equal(await main(['--stock-dir', stockDir, '--hd-dir', symDir], cSym.io), 1);

  // Hardlinked archive rejected.
  const hardCopy = join(realHd, 'hard.tre');
  linkSync(validTre, hardCopy);
  assert.throws(() => readTre5Entries(validTre), /hard links/i);
  rmSync(hardCopy);

  // Corrupt magic rejected.
  const badTre = join(realHd, 'bad.tre');
  writeFileSync(badTre, Buffer.from('NOTATRE5' + 'x'.repeat(40)));
  assert.throws(() => readTre5Entries(badTre), /Invalid TRE5 magic/);
  rmSync(badTre);

  // Usage errors exit 2 and redact secrets.
  const cBad = makeBufIo();
  assert.equal(await main(['--bogus=https://user:pass@example.com/x?token=SECRET'], cBad.io), 2);
  assert.equal(cBad.stderr.includes('SECRET'), false);
  assert.equal(cBad.stderr.includes('pass'), false);
  assert.throws(() => parseArgs(['--stock-dir', stockDir, '--hd-dir', realHd, '--pack', validTre]), UsageError);

  // --help exits 0.
  const cHelp = makeBufIo();
  assert.equal(await main(['--help'], cHelp.io), 0);
  assert.match(cHelp.stdout, /check-hd-stock-overlap\.mjs/);

  // Symlinked CLI invocation executes main().
  const symCli = join(root, 'check-link.mjs');
  symlinkSync(TOOL, symCli);
  const run = spawnSync(process.execPath, [symCli, '--stock-dir', stockDir, '--hd-dir', realHd, '--json'], { encoding: 'utf8' });
  assert.equal(run.status, 0);
  assert.equal(JSON.parse(run.stdout).ok, true);
});

test('supports EERT6000 stock archives via sku0_client.toc (clean pass and caught overlap) while rejecting HD EERT6000', async t => {
  const root = makeDir(t);
  const stockDir = join(root, 'stock');
  const hdCleanDir = join(root, 'hd-clean');
  const hdDupDir = join(root, 'hd-dup');
  mkdirSync(stockDir);
  mkdirSync(hdCleanDir);
  mkdirSync(hdDupDir);

  const tre6 = buildTre6([
    { name: 'texture/hf_raw.dds', data: 'HOTFIX-RAW-PAYLOAD-01', method: 0 },
    { name: 'shader/hf_zlib.sht', data: 'HOTFIX-ZLIB-PAYLOAD-02', method: 2 },
  ]);
  writeFileSync(join(stockDir, 'hotfix_56_client_00.tre'), tre6.buf);
  writeFileSync(join(stockDir, 'sku0_client.toc'), buildToc1(['hotfix_56_client_00.tre'], tre6.records));

  writeFileSync(join(hdCleanDir, 'akilleez_hd_core_tex_01.tre'), buildTre5([
    { name: 'texture/hf_raw.dds', data: 'HOTFIX-HD-REMASTER-01', method: 2 },
    { name: 'shader/hf_zlib.sht', data: 'HOTFIX-HD-REMASTER-02', method: 0 },
  ]));
  const cleanCap = makeBufIo();
  assert.equal(await main(['--stock-dir', stockDir, '--hd-dir', hdCleanDir, '--json'], cleanCap.io), 0);
  const cleanRep = JSON.parse(cleanCap.stdout);
  assert.equal(cleanRep.ok, true);
  assert.equal(cleanRep.overlapCount, 0);

  writeFileSync(join(hdDupDir, 'akilleez_hd_core_tex_01.tre'), buildTre5([
    { name: 'texture/hf_raw.dds', data: 'HOTFIX-RAW-PAYLOAD-01', method: 2 },
    { name: 'shader/hf_zlib.sht', data: 'HOTFIX-ZLIB-PAYLOAD-02', method: 0 },
  ]));
  const dupCap = makeBufIo();
  assert.equal(await main(['--stock-dir', stockDir, '--hd-dir', hdDupDir, '--check-load-order', '--json'], dupCap.io), 1);
  const dupRep = JSON.parse(dupCap.stdout);
  assert.equal(dupRep.ok, false);
  assert.equal(dupRep.overlapCount, 2);
  assert.ok(dupRep.findings.every(f => f.stockArchive === 'hotfix_56_client_00.tre' && f.isActiveStockWinner === true));

  // HD packs strictly require EERT5000.
  const hdTre6Path = join(root, 'hd_tre6.tre');
  writeFileSync(hdTre6Path, tre6.buf);
  assert.throws(() => readTre5Entries(hdTre6Path), /Invalid TRE5 magic/);
});

test('readTre5Entries handles count=0 archives, deduplicates duplicate paths, and rejects trailing zlib tables & C1 chars', async t => {
  const root = makeDir(t);

  // Empty count=0 TRE5 (compressed empty tables and raw 36-byte header).
  const emptyComp = join(root, 'empty_comp.tre');
  writeFileSync(emptyComp, buildTre5([]));
  assert.deepEqual(readTre5Entries(emptyComp).entries, []);

  const emptyRaw = join(root, 'empty_raw.tre');
  const rawHdr = Buffer.alloc(36);
  rawHdr.write('EERT5000', 0, 'latin1');
  rawHdr.writeUInt32LE(0, 8);
  rawHdr.writeUInt32LE(36, 12);
  writeFileSync(emptyRaw, rawHdr);
  assert.deepEqual(readTre5Entries(emptyRaw).entries, []);

  // Duplicate virtualPaths: last-entry-wins preserving tombstones.
  const dupPath = join(root, 'dup.tre');
  writeFileSync(dupPath, buildTre5([
    { name: 'texture/same.dds', data: 'OLD-BYTES-1' },
    { name: 'texture/same.dds', data: 'NEW-2' },
    { name: 'texture/gone.dds', data: 'LIVE-BYTES' },
    { name: 'texture/gone.dds', data: Buffer.alloc(0) },
  ]));
  const parsed = readTre5Entries(dupPath);
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.entries.find(e => e.path === 'texture/same.dds').length, 5);
  assert.equal(parsed.entries.find(e => e.path === 'texture/gone.dds').deleted, true);

  // Trailing bytes after compressed table / name table rejected.
  const base = buildTre5([{ name: 'texture/ok.dds', data: 'HELLO' }]);
  const tableOff = base.readUInt32LE(12);
  const tableSz = base.readUInt32LE(20);
  const nameSz = base.readUInt32LE(28);
  const extra = Buffer.from('TAIL');

  const badTable = Buffer.concat([
    base.subarray(0, tableOff + tableSz),
    extra,
    base.subarray(tableOff + tableSz),
  ]);
  badTable.writeUInt32LE(tableSz + extra.length, 20);
  const badTablePath = join(root, 'bad_table.tre');
  writeFileSync(badTablePath, badTable);
  assert.throws(() => readTre5Entries(badTablePath), /TRE5 table trailing data/);

  const badNames = Buffer.concat([base, extra]);
  badNames.writeUInt32LE(nameSz + extra.length, 28);
  const badNamesPath = join(root, 'bad_names.tre');
  writeFileSync(badNamesPath, badNames);
  assert.throws(() => readTre5Entries(badNamesPath), /TRE5 name table trailing data/);

  // C1 control character in member name rejected.
  const c1Path = join(root, 'c1.tre');
  writeFileSync(c1Path, buildTre5([{ name: 'texture/bad\x9b31m.dds', data: 'X' }]));
  assert.throws(() => readTre5Entries(c1Path), /Invalid member name/);
});

test('hashMember rejects trailing zlib garbage and zip-bomb uncompressed overflow', async t => {
  const root = makeDir(t);
  const stockDir = join(root, 'stock');
  const hdDir = join(root, 'hd');
  mkdirSync(stockDir);
  mkdirSync(hdDir);

  const payload = Buffer.alloc(64, 0x41);
  writeFileSync(join(stockDir, 'data_00.tre'), buildTre5([{ name: 'texture/x.dds', data: payload, method: 0 }]));

  function buildCustomCompressedTre5(vpath, declaredLen, rawPayload) {
    const tableBuf = Buffer.alloc(24);
    tableBuf.writeUInt32LE(1, 0);
    tableBuf.writeUInt32LE(declaredLen, 4);
    tableBuf.writeUInt32LE(36, 8);
    tableBuf.writeUInt32LE(2, 12);
    tableBuf.writeUInt32LE(rawPayload.length, 16);
    tableBuf.writeUInt32LE(0, 20);
    const namesRaw = Buffer.from(vpath + '\0', 'latin1');
    const tableComp = deflateSync(tableBuf);
    const namesComp = deflateSync(namesRaw);
    const hdr = Buffer.alloc(36);
    hdr.write('EERT5000', 0, 'latin1');
    hdr.writeUInt32LE(1, 8);
    hdr.writeUInt32LE(36 + rawPayload.length, 12);
    hdr.writeUInt32LE(2, 16);
    hdr.writeUInt32LE(tableComp.length, 20);
    hdr.writeUInt32LE(2, 24);
    hdr.writeUInt32LE(namesComp.length, 28);
    hdr.writeUInt32LE(namesRaw.length, 32);
    return Buffer.concat([hdr, rawPayload, tableComp, namesComp]);
  }

  const trailingPack = join(hdDir, 'trailing.tre');
  writeFileSync(trailingPack, buildCustomCompressedTre5('texture/x.dds', 64, Buffer.concat([deflateSync(payload), Buffer.from('GARBAGE')])));
  await assert.rejects(
    () => checkHdStockOverlap(parseArgs(['--stock-dir', stockDir, '--pack', trailingPack])),
    /Trailing data after compressed member/,
  );

  const bombPack = join(hdDir, 'bomb.tre');
  writeFileSync(bombPack, buildCustomCompressedTre5('texture/x.dds', 64, deflateSync(Buffer.alloc(128 * 1024, 0x41))));
  await assert.rejects(
    () => checkHdStockOverlap(parseArgs(['--stock-dir', stockDir, '--pack', bombPack])),
    /Compressed member exceeded declared length/,
  );
});

test('--check-load-order enforces default maxSearchPriority=20, BOM/path normalization, Math.max, skuPriorities, hdNodes skip, TOC tombstones, searchTree overlay, and active-winner preference', async t => {
  const root = makeDir(t);
  const stockDir = join(root, 'stock');
  const hdDir = join(root, 'hd');
  mkdirSync(stockDir);
  mkdirSync(hdDir);

  const hdPack = join(hdDir, 'akilleez_hd_core_tex_01.tre');
  writeFileSync(join(stockDir, 'patch_10.tre'), buildTre5([{ name: 'texture/a.dds', data: 'STOCK-A' }]));
  writeFileSync(hdPack, buildTre5([{ name: 'texture/b.dds', data: 'HD-B' }]));

  // UTF-8 BOM + default maxSearchPriority=20 + .\ normalization -> HD at 40 exceeds maxSearchPriority 20.
  writeFileSync(
    join(stockDir, 'custom.cfg'),
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('[SharedFile]\nsearchTree_00_40=.\\akilleez_hd_core_tex_01.tre\n')]),
  );
  const overMax = await checkHdStockOverlap(parseArgs(['--stock-dir', stockDir, '--hd-dir', hdDir, '--check-load-order']));
  assert.equal(overMax.ok, false);
  assert.equal(overMax.loadOrderIssues.length, 1);
  assert.equal(overMax.loadOrderIssues[0].reason, 'hd_priority_exceeds_max_search_priority');
  assert.equal(overMax.loadOrderIssues[0].maxSearchPriority, 20);

  // Active skuPriorities included in maxStockPrio (15 >= 10).
  writeFileSync(join(stockDir, 'custom.cfg'), '[SharedFile]\nmaxSearchPriority=20\nsearchTOC_00_15=./sku0_client.toc\nsearchTree_00_10=akilleez_hd_core_tex_01.tre\n');
  const underSku = await checkHdStockOverlap(parseArgs(['--stock-dir', stockDir, '--hd-dir', hdDir, '--check-load-order']));
  assert.equal(underSku.ok, false);
  assert.equal(underSku.loadOrderIssues[0].reason, 'hd_priority_not_above_stock');
  assert.equal(underSku.loadOrderIssues[0].maxStockPriority, 15);

  // Same-dir --include-all-stock skips hdNodes in maxStockPrio and applies Math.max per target.
  const sharedDir = join(root, 'shared');
  mkdirSync(sharedDir);
  writeFileSync(join(sharedDir, 'patch_10.tre'), buildTre5([{ name: 'texture/a.dds', data: 'STOCK-A' }]));
  const sharedHd = join(sharedDir, 'akilleez_hd_core_tex_01.tre');
  writeFileSync(sharedHd, buildTre5([{ name: 'texture/b.dds', data: 'HD-B' }]));
  writeFileSync(
    join(sharedDir, 'custom.cfg'),
    '[SharedFile]\nmaxSearchPriority=60\nsearchTree_00_10=patch_10.tre\nsearchTree_00_5=patch_10.tre\nsearchTree_00_50=akilleez_hd_core_tex_01.tre\n',
  );
  const sameDirRep = await checkHdStockOverlap(parseArgs([
    '--stock-dir', sharedDir,
    '--pack', sharedHd,
    '--include-all-stock',
    '--check-load-order',
  ]));
  assert.equal(sameDirRep.ok, true);
  assert.equal(sameDirRep.loadOrderIssues.length, 0);

  // TOC tombstones + mounted stock searchTree overlay + prefer active winner when multiple stock archives match.
  const winStock = join(root, 'win-stock');
  const winHd = join(root, 'win-hd');
  mkdirSync(winStock);
  mkdirSync(winHd);
  writeFileSync(join(winStock, 'a_older.tre'), buildTre5([
    { name: 'texture/dup.dds', data: 'SAME-BYTES-123' },
    { name: 'texture/tomb.dds', data: 'TOMB-BYTES-456' },
  ]));
  writeFileSync(join(winStock, 'z_winner.tre'), buildTre5([
    { name: 'texture/dup.dds', data: 'SAME-BYTES-123' },
  ]));
  writeFileSync(join(winStock, 'sku0_client.toc'), buildToc1(['a_older.tre'], [
    { name: 'texture/dup.dds', archiveIndex: 0, method: 0, offset: 36, length: 14 },
    { name: 'texture/tomb.dds', archiveIndex: 0, method: 0, offset: 50, length: 14 },
  ]));
  writeFileSync(join(winStock, 'sku1_client.toc'), buildToc1(['a_older.tre'], [
    { name: 'texture/tomb.dds', archiveIndex: 0, method: 0, offset: 0, length: 0 },
  ]));
  writeFileSync(join(winStock, 'custom.cfg'), '[SharedFile]\nmaxSearchPriority=30\nsearchTree_00_10=.\\z_winner.tre\nsearchTree_00_25=akilleez_hd_core_tex_01.tre\n');
  writeFileSync(join(winHd, 'akilleez_hd_core_tex_01.tre'), buildTre5([
    { name: 'texture/dup.dds', data: 'SAME-BYTES-123' },
    { name: 'texture/tomb.dds', data: 'TOMB-BYTES-456' },
  ]));
  const winRep = await checkHdStockOverlap(parseArgs(['--stock-dir', winStock, '--hd-dir', winHd, '--check-load-order']));
  assert.equal(winRep.overlapCount, 2);
  const dupF = winRep.findings.find(f => f.virtualPath === 'texture/dup.dds');
  const tombF = winRep.findings.find(f => f.virtualPath === 'texture/tomb.dds');
  assert.equal(dupF.stockArchive, 'z_winner.tre');
  assert.equal(dupF.isActiveStockWinner, true);
  assert.equal(tombF.isActiveStockWinner, false);
});

test('deduplicates --pack flags, disambiguates duplicate HD basenames, rejects short flags as values, and sanitizes text/error output', async t => {
  const root = makeDir(t);
  const stockDir = join(root, 'stock');
  const dirA = join(root, 'a');
  const dirB = join(root, 'b');
  mkdirSync(stockDir);
  mkdirSync(dirA);
  mkdirSync(dirB);

  writeFileSync(join(stockDir, 'data_00.tre'), buildTre5([{ name: 'texture/s.dds', data: 'STOCK-1' }]));
  const packA = join(dirA, 'pack.tre');
  const packB = join(dirB, 'pack.tre');
  writeFileSync(packA, buildTre5([{ name: 'texture/s.dds', data: 'STOCK-1' }]));
  writeFileSync(packB, buildTre5([{ name: 'texture/new.dds', data: 'HD-ONLY' }]));

  // Dedup same --pack passed twice via equivalent paths.
  const dedup = await checkHdStockOverlap(parseArgs(['--stock-dir', stockDir, '--pack', packA, '--pack', join(dirA, '.', 'pack.tre')]));
  assert.equal(dedup.hdArchivesScanned, 1);
  assert.equal(dedup.overlapCount, 1);

  // Disambiguate duplicate HD basenames without leaking host paths.
  const cap = makeBufIo();
  assert.equal(await main(['--stock-dir', stockDir, '--pack', packA, '--pack', packB, '--json'], cap.io), 1);
  const rep = JSON.parse(cap.stdout);
  assert.deepEqual(rep.byArchive.map(r => r.archive), ['pack.tre#1', 'pack.tre#2']);
  assert.equal(cap.stdout.includes(root), false);

  // Short flag passed as missing option value rejected with UsageError.
  assert.throws(() => parseArgs(['--stock-dir', '-h']), UsageError);

  // formatTextReport sanitizes ANSI/OSC/DCS/C1/newline injection.
  const txt = formatTextReport({
    ok: false,
    stockArchivesScanned: 1,
    hdArchivesScanned: 1,
    hdMembersScanned: 1,
    overlapCount: 1,
    strictSameLengthCount: 0,
    byArchive: [{ archive: 'hd\x1b]0;title\x07\x1b[31m\nfake.tre', members: 1, overlaps: 1, overlapBytes: 7 }],
    byExtension: [{ extension: '.dds\x9b2J', count: 1, bytes: 7 }],
    loadOrderIssues: [{ hdArchive: 'hd\x90dcs\x9c.tre', hdPriority: 40, maxSearchPriority: 20, reason: 'hd_priority_exceeds_max_search_priority' }],
    findings: [{ hdArchive: 'hd.tre', stockArchive: 'stock.tre', virtualPath: 'texture/a\x1b[31m\nINJ.dds', bytes: 7, reason: 'identical_bytes', isActiveStockWinner: true }],
  });
  assert.doesNotMatch(txt, /[\x1b\x90\x9b\x9c\x9d\x07]/);
  assert.match(txt, /priority 40 > maxSearchPriority 20/);
  assert.equal(txt.includes('\nINJ.dds'), false);

  // CLI error redacts raw POSIX/Windows/UNC paths and auth/key/session/security_token params.
  const errCap = makeBufIo();
  assert.equal(
    await main(['--bogus=C:\\Users\\bob\\secret.tre /var/private/a.tre \\\\srv\\share\\b.tre --auth=AUTH9 key=KEY9 session=SESS9 security_token=TOK9'], errCap.io),
    2,
  );
  assert.doesNotMatch(errCap.stderr, /bob|private|share|AUTH9|KEY9|SESS9|TOK9/);
});

test('13023414: check-hd-stock-overlap uses inline sameRealPath, uint32 MAX_TRE_BYTES, and hasError close guards', () => {
  const src = readFileSync(TOOL, 'utf8');
  assert.match(src, /const MAX_TRE_BYTES = 0xffff_ffff;/);
  assert.match(src, /function sameRealPath\(expected, actual\)/);
  assert.match(src, /if \(end < 0\) return null;/);
  assert.match(src, /if \(!hasError\) throw closeErr;/);
  assert.match(src, /if \(!hashErr\) throw closeErr;/);
});

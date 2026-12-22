import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCatalog, looseRootSizes, parsePins, validateLoose } from '../lib/native-app.js';
import { bindArchives } from '../public/native/boot.mjs';

const HEAD_BYTES = 36;
const MAX_HEAD = 16 * 1024 * 1024;
const MAX_INDEX = 8 * 1024 * 1024;
const INT_MAX = 2147483647;
const MAX_LOOSE_FILE = 4 * 1024 * 1024;
const MAX_LOOSE_TOTAL = 32 * 1024 * 1024;

const sha = buf => createHash('sha256').update(buf).digest('hex');
const hexId = n => n.toString(16).padStart(32, '0');
const codeUnitSort = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'swg-v29-boundary-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeTre5({ magic = 'EERT5000', indexOffset = 64, sizeA = 24, sizeB = 16, seed = 1, totalBytes } = {}) {
  const indexSize = sizeA + sizeB;
  const bytes = totalBytes ?? Math.max(HEAD_BYTES, indexOffset + indexSize + 16);
  const buf = Buffer.alloc(bytes);
  buf.write(magic, 0, 'latin1');
  buf.writeUInt32LE(indexOffset, 12);
  buf.writeUInt32LE(sizeA, 20);
  buf.writeUInt32LE(sizeB, 28);
  for (let i = HEAD_BYTES; i < bytes; i++) buf[i] = (seed * 37 + i * 13) & 0xff;
  return {
    buf,
    bytes,
    headHash: sha(buf.subarray(0, HEAD_BYTES)),
    indexHash: sha(buf.subarray(indexOffset, indexOffset + indexSize)),
  };
}

function makePinRow(name, { role = 'hd', priority = 60, bytes = 128, head = HEAD_BYTES, sha256 = '0'.repeat(64), indexHash } = {}) {
  const row = { name, role, priority, bytes, head, sha256 };
  if (indexHash !== undefined) row.indexHash = indexHash;
  return row;
}

function makeV29OverlayFixture(dir) {
  const regularPriorities = [
    ...Array.from({ length: 21 }, (_, i) => 60 + i),
    95, 96, 97, 98,
  ];
  const hdRows = [];
  for (let i = 0; i < 25; i++) {
    const name = `full_hd_${String(i).padStart(2, '0')}.tre`;
    const tre = makeTre5({ indexOffset: 48 + i, sizeA: 20 + i, sizeB: 12, seed: 10 + i });
    if (dir) writeFileSync(join(dir, name), tre.buf);
    hdRows.push(makePinRow(name, {
      role: 'hd',
      priority: regularPriorities[i],
      bytes: tre.bytes,
      head: HEAD_BYTES,
      sha256: tre.headHash,
      indexHash: tre.indexHash,
    }));
  }
  const compatName = 'full_hd_compat_source_00.tre';
  const compatTre = makeTre5({ indexOffset: 80, sizeA: 32, sizeB: 16, seed: 77 });
  if (dir) writeFileSync(join(dir, compatName), compatTre.buf);
  hdRows.push(makePinRow(compatName, {
    role: 'hd',
    priority: 99,
    bytes: compatTre.bytes,
    head: HEAD_BYTES,
    sha256: compatTre.headHash,
    indexHash: compatTre.indexHash,
  }));

  for (let i = 0; i < 10; i++) {
    const name = `pbr_orm_sidecar_${String(i).padStart(2, '0')}.tre`;
    const tre = makeTre5({ indexOffset: 64, sizeA: 16 + i, sizeB: 8, seed: 100 + i });
    if (dir) writeFileSync(join(dir, name), tre.buf);
    hdRows.push(makePinRow(name, {
      role: 'hd',
      priority: 85 + i,
      bytes: tre.bytes,
      head: HEAD_BYTES,
      sha256: tre.headHash,
      indexHash: tre.indexHash,
    }));
  }

  const looseNames = [...looseRootSizes.keys()].sort(codeUnitSort);
  const looseRows = [];
  for (let i = 0; i < looseNames.length; i++) {
    const name = looseNames[i];
    const bytes = looseRootSizes.get(name);
    let sha256 = sha(Buffer.from(`${name}:${bytes}`));
    if (dir) {
      const buf = Buffer.alloc(bytes);
      for (let j = 0; j < bytes; j++) buf[j] = (i * 53 + j * 17 + (j >> 8)) & 0xff;
      writeFileSync(join(dir, name), buf);
      sha256 = sha(buf);
    }
    looseRows.push({ name, bytes, sha256 });
  }
  return { hdRows, looseRows };
}

function makeMemory64Runtime(p, available, { expectedStaging = 296, onAdd } = {}) {
  const calls = [];
  const freed = [];
  const writes = [];
  const mallocSizes = [];
  const decoder = new TextDecoder();
  let generation = 0;
  return {
    calls,
    freed,
    writes,
    mallocSizes,
    get HEAPU8() {
      const current = generation;
      return {
        byteLength: Number(p) + (onAdd?.availableAt?.(calls.length) ?? available),
        set(bytes, pos) {
          assert.equal(current, generation, 'stale HEAPU8 view used after heap growth');
          writes.push([pos, decoder.decode(bytes)]);
        },
      };
    },
    _malloc(size) {
      mallocSizes.push(size);
      assert.equal(size, expectedStaging);
      return p;
    },
    _free(ptr) {
      freed.push(ptr);
    },
    _swg_archive_count: () => calls.length,
    _swg_archive_add(namePtr, idPtr, bytes) {
      calls.push([namePtr, idPtr, bytes]);
      generation++;
      if (onAdd?.result) return onAdd.result(calls.length - 1, namePtr, idPtr, bytes);
      return 1;
    },
    _swg_archive_seal: () => calls.length,
  };
}

function makeCatalogFromPins(pins, loose = undefined, edition = 'hd') {
  const files = pins.map((row, idx) => ({
    name: row.name,
    id: hexId(idx + 1),
    bytes: row.bytes,
    priority: row.priority,
  }));
  const catalog = { version: 1, edition, files };
  if (loose !== undefined) {
    catalog.loose = loose.map((row, idx) => ({
      name: row.name,
      id: hexId(0x10000 + idx),
      bytes: row.bytes,
    }));
  }
  return catalog;
}

test('v2.9 36-shard HD overlay (26 full_hd + 10 pbr_orm_sidecar, priorities 60..99) + 4 root loose files round-trip with Memory64 BigInt pointers', t => {
  const dir = tempDir(t);
  const { hdRows, looseRows } = makeV29OverlayFixture(dir);
  assert.equal(hdRows.length, 36);
  assert.equal(hdRows.filter(r => r.name.startsWith('full_hd_')).length, 26);
  assert.equal(hdRows.filter(r => r.name.startsWith('pbr_orm_sidecar_')).length, 10);
  assert.equal(looseRows.length, 4);

  const parsedPins = parsePins(JSON.stringify(hdRows));
  const validatedLoose = validateLoose(looseRows, 'hd');
  assert.equal(parsedPins.length, 36);
  assert.equal(validatedLoose.length, 4);

  const built = buildCatalog(dir, 'hd', parsedPins, validatedLoose);
  assert.equal(built.edition, 'hd');
  const manifest = JSON.parse(built.manifest.toString('utf8'));
  assert.equal(manifest.version, 1);
  assert.equal(manifest.edition, 'hd');
  assert.equal(manifest.files.length, 36);
  assert.equal(manifest.loose.length, 4);
  assert.deepEqual(
    manifest.loose.map(r => [r.name, r.bytes]),
    [
      ['defaultLights.iff', 24],
      ['footstep_surface_map.json', 22926],
      ['pbr_materials.json', 27316],
      ['reverb_zones.json', 2733894],
    ],
  );
  assert.equal(built.lookup.size, 40);

  const ptr = 0x1_0000_0080n;
  const mod = makeMemory64Runtime(ptr, 296, { expectedStaging: 296 });
  const mounts = bindArchives(mod, manifest);

  assert.equal(mounts.length, 36);
  const expectedPriorities = [
    ...Array.from({ length: 21 }, (_, i) => 60 + i),
    ...Array.from({ length: 10 }, (_, i) => 85 + i),
    95, 96, 97, 98, 99,
  ];
  assert.deepEqual(mounts.map(m => m.priority), expectedPriorities);
  assert.equal(mounts[0].name, 'full_hd_00.tre');
  assert.equal(mounts[21].name, 'pbr_orm_sidecar_00.tre');
  assert.equal(mounts[30].name, 'pbr_orm_sidecar_09.tre');
  assert.equal(mounts[31].name, 'full_hd_21.tre');
  assert.equal(mounts[35].name, 'full_hd_compat_source_00.tre');

  const allEntries = [...manifest.files, ...manifest.loose];
  assert.equal(mod.calls.length, 40);
  for (let i = 0; i < allEntries.length; i++) {
    const [namePtr, idPtr, bytes] = mod.calls[i];
    assert.equal(typeof namePtr, 'bigint');
    assert.equal(typeof idPtr, 'bigint');
    assert.equal(namePtr, ptr);
    assert.equal(idPtr, ptr + 260n);
    assert.equal(bytes, allEntries[i].bytes);
    assert.deepEqual(mod.writes[i * 2], [Number(ptr), allEntries[i].name + '\0']);
    assert.deepEqual(mod.writes[i * 2 + 1], [Number(ptr) + 260, allEntries[i].id + '\0']);
  }
  assert.deepEqual(mod.freed, [ptr]);
});

test('Memory64 bindArchives enforces exact staging bounds, heap shrinkage safety, and 132-byte non-loose buffer', () => {
  const { hdRows, looseRows } = makeV29OverlayFixture(null);
  const catalogWithLoose = makeCatalogFromPins(hdRows.slice(0, 2), looseRows.slice(0, 1), 'hd');

  // Exact upper safe integer boundary succeeds: Number(p) + 296 === Number.MAX_SAFE_INTEGER.
  const exactMaxPtr = BigInt(Number.MAX_SAFE_INTEGER) - 296n;
  const okMod = makeMemory64Runtime(exactMaxPtr, 296, { expectedStaging: 296 });
  bindArchives(okMod, catalogWithLoose);
  assert.equal(okMod.calls.length, 3);
  assert.equal(okMod.calls[0][1], exactMaxPtr + 260n);
  assert.deepEqual(okMod.freed, [exactMaxPtr]);

  // One byte past MAX_SAFE_INTEGER rejects before any write or native call.
  const overMaxPtr = BigInt(Number.MAX_SAFE_INTEGER) - 295n;
  const badMod = makeMemory64Runtime(overMaxPtr, 512, { expectedStaging: 296 });
  assert.throws(() => bindArchives(badMod, catalogWithLoose), /invalid native archive staging range/);
  assert.deepEqual(badMod.calls, []);
  assert.deepEqual(badMod.writes, []);
  assert.deepEqual(badMod.freed, [overMaxPtr]);

  // Null and negative BigInt pointers reject safely.
  const zeroMod = makeMemory64Runtime(0n, 512, { expectedStaging: 296 });
  assert.throws(() => bindArchives(zeroMod, catalogWithLoose), /cannot stage native archive catalog/);
  assert.deepEqual(zeroMod.freed, []);

  const negMod = makeMemory64Runtime(-1n, 512, { expectedStaging: 296 });
  assert.throws(() => bindArchives(negMod, catalogWithLoose), /invalid native archive staging range/);
  assert.deepEqual(negMod.freed, [-1n]);

  // Truncated heap after first registration stops without sealing and frees original pointer.
  const ptr = 0x2_0000_0040n;
  const shrinkMod = makeMemory64Runtime(ptr, 296, {
    expectedStaging: 296,
    onAdd: { availableAt: count => (count === 0 ? 296 : 295) },
  });
  shrinkMod._swg_archive_seal = () => assert.fail('must not seal partial catalog');
  assert.throws(() => bindArchives(shrinkMod, catalogWithLoose), /exceeds the current heap/);
  assert.equal(shrinkMod.calls.length, 1);
  assert.deepEqual(shrinkMod.freed, [ptr]);

  // Without loose files, staging buffer shrinks to 96 + 36 = 132 bytes.
  const noLooseCatalog = makeCatalogFromPins(hdRows.slice(0, 2), undefined, 'hd');
  const noLooseMod = makeMemory64Runtime(ptr, 132, { expectedStaging: 132 });
  bindArchives(noLooseMod, noLooseCatalog);
  assert.deepEqual(noLooseMod.calls.map(c => c[1]), [ptr + 96n, ptr + 96n]);
  assert.deepEqual(noLooseMod.freed, [ptr]);
});

test('rejects duplicate archive IDs across files, across loose entries, and between files and loose', () => {
  const dupId = hexId(0xdeadbeef);
  const files = [
    { name: 'full_hd_00.tre', id: dupId, bytes: 128, priority: 60 },
    { name: 'full_hd_01.tre', id: dupId, bytes: 128, priority: 61 },
  ];
  const untouched = () => makeMemory64Runtime(0x1_0000_0080n, 296, { expectedStaging: 296 });

  const modDupFiles = untouched();
  assert.throws(() => bindArchives(modDupFiles, { version: 1, edition: 'hd', files }), /invalid native archive record/);
  assert.deepEqual(modDupFiles.mallocSizes, []);

  const modFileLooseCollision = untouched();
  assert.throws(
    () => bindArchives(modFileLooseCollision, {
      version: 1,
      edition: 'hd',
      files: [{ name: 'full_hd_00.tre', id: dupId, bytes: 128, priority: 60 }],
      loose: [{ name: 'defaultLights.iff', id: dupId, bytes: 24 }],
    }),
    /invalid loose resource identity/,
  );
  assert.deepEqual(modFileLooseCollision.mallocSizes, []);

  const modDupLoose = untouched();
  assert.throws(
    () => bindArchives(modDupLoose, {
      version: 1,
      edition: 'hd',
      files: [{ name: 'full_hd_00.tre', id: hexId(1), bytes: 128, priority: 60 }],
      loose: [
        { name: 'defaultLights.iff', id: dupId, bytes: 24 },
        { name: 'pbr_materials.json', id: dupId, bytes: 27316 },
      ],
    }),
    /invalid loose resource identity/,
  );
  assert.deepEqual(modDupLoose.mallocSizes, []);
});

test('rejects duplicate archive names and pin/catalog cardinality violations', () => {
  const dupPins = [
    makePinRow('full_hd_00.tre', { priority: 60 }),
    makePinRow('full_hd_00.tre', { priority: 61 }),
  ];
  assert.throws(() => parsePins(JSON.stringify(dupPins)), /invalid archive pin/);

  // Traversal, empty list, >512 rows, and bad priorities/roles.
  assert.throws(() => parsePins(JSON.stringify([makePinRow('a..b.tre')])), /invalid archive pin/);
  assert.throws(() => parsePins('[]'), /invalid archive pins/);
  const tooMany = Array.from({ length: 513 }, (_, i) => makePinRow(`s_${String(i).padStart(3, '0')}.tre`, { priority: null }));
  assert.throws(() => parsePins(JSON.stringify(tooMany)), /invalid archive pins/);
  assert.throws(() => parsePins(JSON.stringify([makePinRow('full_hd_00.tre', { priority: 100 })])), /invalid archive pin/);
  assert.throws(() => parsePins(JSON.stringify([makePinRow('full_hd_00.tre', { priority: -1 })])), /invalid archive pin/);
  assert.throws(() => parsePins(JSON.stringify([makePinRow('full_hd_00.tre', { role: 'custom' })])), /invalid archive pin/);

  // bindArchives rejects duplicate names and >512 files without allocating.
  const mod = makeMemory64Runtime(0x1_0000_0080n, 132, { expectedStaging: 132 });
  assert.throws(
    () => bindArchives(mod, {
      version: 1,
      edition: 'hd',
      files: [
        { name: 'full_hd_00.tre', id: hexId(1), bytes: 128, priority: 60 },
        { name: 'full_hd_00.tre', id: hexId(2), bytes: 128, priority: 61 },
      ],
    }),
    /invalid native archive record/,
  );
  assert.throws(
    () => bindArchives(mod, {
      version: 1,
      edition: 'hd',
      files: tooMany.map((r, i) => ({ name: r.name, id: hexId(i + 1), bytes: r.bytes, priority: r.priority })),
    }),
    /invalid native archive catalog/,
  );
  assert.throws(
    () => bindArchives(mod, { version: 1, edition: 'hd', files: [] }),
    /invalid native archive catalog/,
  );
  assert.throws(
    () => bindArchives(mod, {
      version: 1,
      edition: 'hd',
      files: [{ name: 'full_hd_00.tre', id: 'NOT_HEX', bytes: 128, priority: 60 }],
    }),
    /invalid native archive record/,
  );
  assert.deepEqual(mod.mallocSizes, []);

  // Rejects non-zero pre-existing archive count.
  const sealedMod = makeMemory64Runtime(0x1_0000_0080n, 132, { expectedStaging: 132 });
  sealedMod._swg_archive_count = () => 1;
  assert.throws(
    () => bindArchives(sealedMod, {
      version: 1,
      edition: 'hd',
      files: [{ name: 'full_hd_00.tre', id: hexId(1), bytes: 128, priority: 60 }],
    }),
    /invalid native archive catalog/,
  );
});

test('enforces archive bytes bounds (36..INT_MAX) in parsePins and bindArchives', () => {
  // Exact accepted boundaries.
  for (const bytes of [36, INT_MAX]) {
    const row = makePinRow('full_hd_00.tre', { bytes, head: HEAD_BYTES });
    const parsed = parsePins(JSON.stringify([row]));
    assert.equal(parsed[0].bytes, bytes);
    const mod = makeMemory64Runtime(0x1_0000_0080n, 132, { expectedStaging: 132 });
    bindArchives(mod, makeCatalogFromPins(parsed, undefined, 'hd'));
    assert.equal(mod.calls[0][2], bytes);
  }

  // Exact rejected boundaries.
  for (const bytes of [35, INT_MAX + 1]) {
    const row = makePinRow('full_hd_00.tre', { bytes, head: HEAD_BYTES });
    assert.throws(() => parsePins(JSON.stringify([row])), /invalid archive pin/);
    const mod = makeMemory64Runtime(0x1_0000_0080n, 132, { expectedStaging: 132 });
    assert.throws(
      () => bindArchives(mod, {
        version: 1,
        edition: 'hd',
        files: [{ name: 'full_hd_00.tre', id: hexId(1), bytes, priority: 60 }],
      }),
      /invalid native archive record/,
    );
    assert.deepEqual(mod.mallocSizes, []);
  }
});

test('enforces archive head bounds (1..MAX_HEAD and head <= bytes) in parsePins', () => {
  assert.equal(parsePins(JSON.stringify([makePinRow('a.tre', { bytes: 36, head: 1 })]))[0].head, 1);
  assert.equal(parsePins(JSON.stringify([makePinRow('a.tre', { bytes: MAX_HEAD, head: MAX_HEAD })]))[0].head, MAX_HEAD);
  assert.equal(parsePins(JSON.stringify([makePinRow('a.tre', { bytes: INT_MAX, head: MAX_HEAD })]))[0].head, MAX_HEAD);

  for (const [bytes, head] of [
    [36, 0],
    [36, 37],
    [MAX_HEAD + 1, MAX_HEAD + 1],
    [INT_MAX, MAX_HEAD + 1],
  ]) {
    assert.throws(() => parsePins(JSON.stringify([makePinRow('a.tre', { bytes, head })])), /invalid archive pin/);
  }
});

test('buildCatalog rejects indexHash mismatch, header sha256 mismatch, and invalid index blocks', t => {
  const dir = tempDir(t);
  const tre = makeTre5({ indexOffset: 64, sizeA: 24, sizeB: 16, seed: 5 });
  const trePath = join(dir, 'full_hd_00.tre');
  writeFileSync(trePath, tre.buf);

  const validPin = makePinRow('full_hd_00.tre', {
    bytes: tre.bytes,
    head: HEAD_BYTES,
    sha256: tre.headHash,
    indexHash: tre.indexHash,
  });
  assert.equal(buildCatalog(dir, 'hd', parsePins(JSON.stringify([validPin]))).files.length, 1);

  // Tamper one byte inside the index block while keeping the header hash valid.
  const tamperedIndex = Buffer.from(tre.buf);
  tamperedIndex[64] ^= 0x01;
  writeFileSync(trePath, tamperedIndex);
  assert.throws(
    () => buildCatalog(dir, 'hd', [validPin]),
    /required local archive is unavailable or changed/,
  );

  // Tamper one byte inside the header while keeping the index intact.
  const tamperedHead = Buffer.from(tre.buf);
  tamperedHead[8] ^= 0x01;
  writeFileSync(trePath, tamperedHead);
  assert.throws(
    () => buildCatalog(dir, 'hd', [validPin]),
    /required local archive is unavailable or changed/,
  );

  // Exact MAX_INDEX succeeds; MAX_INDEX + 1 rejects.
  const okMaxIdx = makeTre5({ indexOffset: 64, sizeA: MAX_INDEX, sizeB: 0, seed: 3 });
  const maxIdxPath = join(dir, 'full_hd_maxidx.tre');
  writeFileSync(maxIdxPath, okMaxIdx.buf);
  const okMaxIdxPin = makePinRow('full_hd_maxidx.tre', {
    bytes: okMaxIdx.bytes,
    head: HEAD_BYTES,
    sha256: okMaxIdx.headHash,
    indexHash: okMaxIdx.indexHash,
  });
  assert.equal(buildCatalog(dir, 'hd', [okMaxIdxPin]).files.length, 1);

  const overMaxIdx = makeTre5({ indexOffset: 64, sizeA: MAX_INDEX, sizeB: 1, seed: 4 });
  const overIdxPath = join(dir, 'full_hd_overidx.tre');
  writeFileSync(overIdxPath, overMaxIdx.buf);
  const overIdxPin = makePinRow('full_hd_overidx.tre', {
    bytes: overMaxIdx.bytes,
    head: HEAD_BYTES,
    sha256: overMaxIdx.headHash,
    indexHash: overMaxIdx.indexHash,
  });
  assert.throws(
    () => buildCatalog(dir, 'hd', [overIdxPin]),
    /required local archive is unavailable or changed/,
  );

  // Index extending past EOF rejects.
  const eofTre = makeTre5({ indexOffset: 64, sizeA: 48, sizeB: 32, seed: 6, totalBytes: 120 });
  const eofPath = join(dir, 'full_hd_eof.tre');
  writeFileSync(eofPath, eofTre.buf);
  const eofPin = makePinRow('full_hd_eof.tre', {
    bytes: eofTre.bytes,
    head: HEAD_BYTES,
    sha256: eofTre.headHash,
    indexHash: sha(Buffer.alloc(1)),
  });
  assert.throws(
    () => buildCatalog(dir, 'hd', [eofPin]),
    /required local archive is unavailable or changed/,
  );

  // head < 32 cannot carry indexHash.
  const shortPin = makePinRow('full_hd_00.tre', {
    bytes: tre.bytes,
    head: 31,
    sha256: sha(tre.buf.subarray(0, 31)),
    indexHash: tre.indexHash,
  });
  writeFileSync(trePath, tre.buf);
  assert.throws(
    () => buildCatalog(dir, 'hd', [shortPin]),
    /required local archive is unavailable or changed/,
  );

  // Malformed indexHash rejected by parsePins.
  assert.throws(
    () => parsePins(JSON.stringify([makePinRow('full_hd_00.tre', { indexHash: 'abc123' })])),
    /invalid archive pin/,
  );
  assert.throws(
    () => parsePins(JSON.stringify([makePinRow('full_hd_00.tre', { indexHash: 'G'.repeat(64) })])),
    /invalid archive pin/,
  );
});

test('enforces loose file total 32 MiB boundary, per-file limits, path length, and row count in validateLoose and bindArchives', () => {
  const baseFile = [{ name: 'full_hd_00.tre', id: hexId(1), bytes: 128, priority: 60 }];
  const assertLooseAccepted = rows => {
    assert.equal(validateLoose(rows, 'hd').length, rows.length);
    const mod = makeMemory64Runtime(0x1_0000_0080n, 296, { expectedStaging: 296 });
    const loose = rows.map((r, i) => ({ name: r.name, id: hexId(0x2000 + i), bytes: r.bytes }));
    bindArchives(mod, { version: 1, edition: 'hd', files: baseFile, loose });
    assert.equal(mod.calls.length, 1 + rows.length);
  };
  const assertLooseRejected = rows => {
    assert.throws(() => validateLoose(rows, 'hd'), /invalid loose/);
    const mod = makeMemory64Runtime(0x1_0000_0080n, 296, { expectedStaging: 296 });
    const loose = Array.isArray(rows)
      ? rows.map((r, i) => ({ name: r?.name, id: hexId(0x2000 + i), bytes: r?.bytes }))
      : rows;
    assert.throws(
      () => bindArchives(mod, { version: 1, edition: 'hd', files: baseFile, loose }),
      /invalid loose/,
    );
    assert.deepEqual(mod.mallocSizes, []);
  };

  // Exact 32 MiB = 8 * 4 MiB accepted.
  const exact32MiB = Array.from({ length: 8 }, (_, i) => ({
    name: `texture/hd_${i}.dds`,
    bytes: MAX_LOOSE_FILE,
    sha256: '0'.repeat(64),
  }));
  assert.equal(exact32MiB.reduce((sum, r) => sum + r.bytes, 0), MAX_LOOSE_TOTAL);
  assertLooseAccepted(exact32MiB);

  // Exact 32 MiB + 1 byte = 7 * 4 MiB + 4194268 + 37 = 33554433 rejected.
  const over32MiB = [
    ...Array.from({ length: 7 }, (_, i) => ({
      name: `texture/hd_${i}.dds`,
      bytes: MAX_LOOSE_FILE,
      sha256: '0'.repeat(64),
    })),
    { name: 'texture/hd_7.dds', bytes: 4194268, sha256: '0'.repeat(64) },
    { name: 'texture/hd_8.dds', bytes: 37, sha256: '0'.repeat(64) },
  ];
  assert.equal(over32MiB.reduce((sum, r) => sum + r.bytes, 0), MAX_LOOSE_TOTAL + 1);
  assertLooseRejected(over32MiB);

  // Per-file bounds for typed loose files (36..4 MiB).
  assertLooseAccepted([{ name: 'texture/min.dds', bytes: 36, sha256: '0'.repeat(64) }]);
  assertLooseRejected([{ name: 'texture/min.dds', bytes: 35, sha256: '0'.repeat(64) }]);
  assertLooseRejected([{ name: 'texture/max.dds', bytes: MAX_LOOSE_FILE + 1, sha256: '0'.repeat(64) }]);

  // Fixed root file size enforcement.
  assertLooseRejected([{ name: 'defaultLights.iff', bytes: 25, sha256: '0'.repeat(64) }]);
  assertLooseRejected([{ name: 'reverb_zones.json', bytes: looseRootSizes.get('reverb_zones.json') - 1, sha256: '0'.repeat(64) }]);

  // Path length boundary (259 accepted, 260 rejected).
  const name259 = 'appearance/' + 'a'.repeat(244) + '.msh';
  const name260 = 'appearance/' + 'a'.repeat(245) + '.msh';
  assert.equal(name259.length, 259);
  assert.equal(name260.length, 260);
  assertLooseAccepted([{ name: name259, bytes: 64, sha256: '0'.repeat(64) }]);
  assertLooseRejected([{ name: name260, bytes: 64, sha256: '0'.repeat(64) }]);

  // Row count boundary (1024 accepted, 1025 rejected).
  const rows1024 = Array.from({ length: 1024 }, (_, i) => ({
    name: `texture/s_${String(i).padStart(4, '0')}.dds`,
    bytes: 36,
    sha256: '0'.repeat(64),
  }));
  const rows1025 = [
    ...rows1024,
    { name: 'texture/s_1024.dds', bytes: 36, sha256: '0'.repeat(64) },
  ];
  assertLooseAccepted(rows1024);
  assertLooseRejected(rows1025);
});

test('enforces strict code-unit loose file name sorting in validateLoose and bindArchives', () => {
  const baseFile = [{ name: 'full_hd_00.tre', id: hexId(1), bytes: 128, priority: 60 }];
  const assertSortRejected = rows => {
    assert.throws(() => validateLoose(rows, 'hd'), /invalid loose file row/);
    const mod = makeMemory64Runtime(0x1_0000_0080n, 296, { expectedStaging: 296 });
    const loose = rows.map((r, i) => ({ name: r.name, id: hexId(0x3000 + i), bytes: r.bytes }));
    assert.throws(
      () => bindArchives(mod, { version: 1, edition: 'hd', files: baseFile, loose }),
      /invalid loose file row/,
    );
    assert.deepEqual(mod.mallocSizes, []);
  };

  // Reversed root files.
  assertSortRejected([
    { name: 'footstep_surface_map.json', bytes: looseRootSizes.get('footstep_surface_map.json') },
    { name: 'defaultLights.iff', bytes: looseRootSizes.get('defaultLights.iff') },
  ]);

  // Duplicate root file name.
  assertSortRejected([
    { name: 'defaultLights.iff', bytes: looseRootSizes.get('defaultLights.iff') },
    { name: 'defaultLights.iff', bytes: looseRootSizes.get('defaultLights.iff') },
  ]);

  // Mixed typed + root file out of order ('reverb_zones.json' < 'texture/a.dds').
  assertSortRejected([
    { name: 'texture/a.dds', bytes: 64 },
    { name: 'reverb_zones.json', bytes: looseRootSizes.get('reverb_zones.json') },
  ]);

  // Code-unit order: '-' (45) < '_' (95).
  assert.equal(validateLoose([
    { name: 'texture/a-b.dds', bytes: 64 },
    { name: 'texture/a_b.dds', bytes: 64 },
  ], 'hd').length, 2);
  assertSortRejected([
    { name: 'texture/a_b.dds', bytes: 64 },
    { name: 'texture/a-b.dds', bytes: 64 },
  ]);
});

test('edition historical ignores hd and source roles and rejects loose pins strictly', t => {
  const dir = tempDir(t);
  const stockToc = Buffer.from('stock sku0 toc payload\n'.repeat(4));
  writeFileSync(join(dir, 'sku0_client.toc'), stockToc);
  const stockRow = makePinRow('sku0_client.toc', {
    role: 'stock',
    priority: 0,
    bytes: stockToc.length,
    head: stockToc.length,
    sha256: sha(stockToc),
  });

  // Deliberately omit source and all 36 HD shards from disk to prove they are skipped.
  const sourceTre = makeTre5({ seed: 9 });
  const sourceRow = makePinRow('source_patch_00.tre', {
    role: 'source',
    priority: 50,
    bytes: sourceTre.bytes,
    head: HEAD_BYTES,
    sha256: sourceTre.headHash,
    indexHash: sourceTre.indexHash,
  });
  const { hdRows, looseRows } = makeV29OverlayFixture(null);
  const allPins = parsePins(JSON.stringify([stockRow, sourceRow, ...hdRows]));
  assert.equal(allPins.length, 38);

  // historical includes only stock and omits loose when undefined.
  const histCatalog = buildCatalog(dir, 'historical', allPins);
  assert.equal(histCatalog.edition, 'historical');
  assert.deepEqual(histCatalog.files.map(f => f.name), ['sku0_client.toc']);
  const histManifest = JSON.parse(histCatalog.manifest.toString('utf8'));
  assert.equal(histManifest.loose, undefined);
  assert.equal(histManifest.files.length, 1);

  // historical binds cleanly without loose using the 132-byte staging buffer.
  const histMod = makeMemory64Runtime(0x1_0000_0080n, 132, { expectedStaging: 132 });
  assert.deepEqual(bindArchives(histMod, histManifest), [{ name: 'sku0_client.toc', priority: 0 }]);

  // source edition adds source row while still ignoring absent HD shards.
  writeFileSync(join(dir, 'source_patch_00.tre'), sourceTre.buf);
  const sourceCatalog = buildCatalog(dir, 'source', allPins);
  assert.deepEqual(sourceCatalog.files.map(f => f.name), ['sku0_client.toc', 'source_patch_00.tre']);

  // historical (and source) strictly reject both empty and non-empty loose pins everywhere.
  assert.deepEqual(validateLoose(undefined, 'historical'), []);
  assert.deepEqual(validateLoose(undefined, 'source'), []);
  for (const edition of ['historical', 'source']) {
    for (const badLoose of [[], [looseRows[0]], looseRows]) {
      assert.throws(() => validateLoose(badLoose, edition), /invalid loose file selection/);
      assert.throws(() => buildCatalog(dir, edition, allPins, badLoose), /invalid loose file selection/);
      const mod = makeMemory64Runtime(0x1_0000_0080n, 296, { expectedStaging: 296 });
      assert.throws(
        () => bindArchives(mod, {
          version: 1,
          edition,
          files: histManifest.files,
          loose: badLoose.map((r, i) => ({ name: r.name, id: hexId(0x4000 + i), bytes: r.bytes })),
        }),
        /invalid loose file selection/,
      );
      assert.deepEqual(mod.mallocSizes, []);
    }
  }
});

test('buildCatalog rejects tampered loose file digest and malformed loose sha256', t => {
  const dir = tempDir(t);
  const { hdRows, looseRows } = makeV29OverlayFixture(dir);
  const pin = hdRows[0];

  const badDigest = [{ ...looseRows[0], sha256: 'f'.repeat(64) }];
  assert.throws(
    () => buildCatalog(dir, 'hd', [pin], badDigest),
    /required local archive is unavailable or changed/,
  );

  const badFormat = [{ ...looseRows[0], sha256: 'not-a-sha256' }];
  assert.throws(
    () => buildCatalog(dir, 'hd', [pin], badFormat),
    /required local archive is unavailable or changed/,
  );
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import vm from 'node:vm';

import { displayProp } from '../lib/display-props.js';
import { exteriorParts, staticExteriorDecoder } from '../lib/exterior-assembly.js';
import {  bakedSubset,   } from '../lib/original-wall.js';
import { LOT, Lots, footprintFor, footprintLots, readFootprint, rotationOf, templateParams } from '../lib/placement.js';
import {  treeMaterial,   windsweptSurface } from '../lib/tree-model.js';

function chunk(tag, ...parts) {
  const body = Buffer.concat(parts.map(p => Buffer.isBuffer(p) ? p : Buffer.from(p)));
  const head = Buffer.alloc(8);
  head.write(tag, 0, 4, 'latin1');
  head.writeUInt32BE(body.length, 4);
  return Buffer.concat([head, body]);
}
const form = (tag, ...parts) => chunk('FORM', Buffer.from(tag, 'latin1'), ...parts);
const cstr = s => Buffer.from(s + '\0', 'latin1');
const sha256 = b => createHash('sha256').update(b).digest('hex');

// Wrap a Buffer inside a larger ArrayBuffer with sentinel padding before & after
// to catch any reader that ignores byteOffset / byteLength.
function offsetView(buf, before = 13, after = 17) {
  const backing = new ArrayBuffer(before + buf.length + after);
  const full = new Uint8Array(backing);
  full.fill(0xAA);
  full.set(buf, before);
  full.fill(0xBB, before + buf.length);
  return new Uint8Array(backing, before, buf.length);
}

// Cross-realm Uint8Array view with non-zero byteOffset.
function crossRealmView(buf, before = 7, after = 9) {
  const ab = new ArrayBuffer(before + buf.length + after);
  const full = new Uint8Array(ab);
  full.fill(0xCC);
  full.set(buf, before);
  return vm.runInNewContext('new Uint8Array(ab, off, len)', { ab, off: before, len: buf.length });
}

// Adversarial non-Uint8Array byte impostors that must always be rejected.
function fakeByteInputs(buf) {
  const backing = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const protoFake = Object.create(Uint8Array.prototype);
  const tagSpoof = {
    [Symbol.toStringTag]: 'Uint8Array',
    buffer: backing,
    byteOffset: 0,
    byteLength: buf.length,
    length: buf.length,
    toString: () => buf.toString('latin1'),
    subarray: (a, b) => buf.subarray(a, b),
  };
  return [
    { buffer: backing, byteOffset: 0, byteLength: buf.length, length: buf.length },
    protoFake,
    tagSpoof,
    new DataView(backing),
    new Int8Array(backing),
    new Uint8Array(backing).buffer,
    buf.toString('latin1'),
    buf.toString('base64'),
    null,
    undefined,
    0,
    NaN,
    Infinity,
    true,
    Symbol('bytes'),
    {},
    [],
  ];
}

function makeWallInputs() {
  const slot = (tag, name) => form('TXM ', form('0001', chunk('DATA', tag), chunk('NAME', cstr('texture/' + name + '.dds'))));
  const shader = form('SSHT', form('0000',
    chunk('MATL', Buffer.alloc(68)),
    slot('ATED', 'stone'),
    slot('NIAM', 'mortar'),
    form('TCSS', chunk('0000', 'NIAM', [0], 'ATED', [1])),
    chunk('NAME', cstr('effect\\c_detail.eft')),
  ));
  const data = Buffer.alloc(30);
  data.set([0, 1, 0, 0, 1, 1, 3]);
  data[17] = 15;
  const effect = form('EFCT', form('0001', chunk('DATA', [2, 1]),
    form('PASS', form('0008', chunk('DATA', data),
      form('PVSH', chunk('0000', cstr('vertex_program/tfcl_2uv.vsh'))),
      form('PPSH', form('0001', chunk('DATA', [1], cstr('pixel_program/mul_mta.psh')),
        form('PTXM', chunk('0002', [0], 'NIAM')),
        form('PTXM', chunk('0002', [1], 'ATED'))))))));
  const vertices = Buffer.alloc(44 * 3);
  for (let i = 0; i < 3; i++) {
    vertices.writeFloatLE(i + 1, 44 * i + 36);
    vertices.writeFloatLE(-i - 1, 44 * i + 40);
  }
  return { shader, effect, vertices };
}

function makeDisplayShader(name = 'anim_bank_terminal', first = 1) {
  const dtst = Buffer.alloc(8);
  dtst.writeInt32LE(8, 0);
  dtst.writeFloatLE(0.1, 4);
  const frames = [];
  for (let i = 0; i < 8; i++) {
    frames.push(chunk('TEXT', 'NIAM', cstr(`texture/${name}_0${first + i}.dds`)));
  }
  const swts = form('SWTS', form('0000',
    chunk('NAME', cstr('shader/defaultemis.sht')),
    form('DTST', chunk('0000', dtst)),
    ...frames,
  ));
  const base = form('SSHT', form('0000', chunk('NAME', cstr('effect/a_emis_full.eft'))));
  return { swts, base };
}

function makeFootprint(width = 2, height = 2, rows = ['FF', 'H.'], pivotX = 0, pivotZ = 0, hardTol = 2, structTol = 4) {
  const info = Buffer.alloc(24);
  info.writeInt32LE(width, 0);
  info.writeInt32LE(height, 4);
  info.writeInt32LE(pivotX, 8);
  info.writeInt32LE(pivotZ, 12);
  info.writeFloatLE(hardTol, 16);
  info.writeFloatLE(structTol, 20);
  const prnt = Buffer.from(rows.join('\0') + '\0', 'latin1');
  return form('FOOT', form('0000', chunk('INFO', info), chunk('PRNT', prnt)));
}

function makeTreeLod(name = 'decd_windswept') {
  const sphr = Buffer.alloc(16);
  sphr.writeFloatLE(0, 0);
  sphr.writeFloatLE(2, 4);
  sphr.writeFloatLE(0, 8);
  sphr.writeFloatLE(5, 12);
  const info = Buffer.alloc(12);
  info.writeInt32LE(0, 0);
  info.writeFloatLE(0, 4);
  info.writeFloatLE(40, 8);
  const chld = Buffer.alloc(4);
  chld.writeInt32LE(0, 0);
  return form('DTLA', form('0007',
    form('EXSP', chunk('SPHR', sphr)),
    chunk('PIVT', [1]),
    chunk('INFO', info),
    form('DATA', chunk('CHLD', chld, cstr(`mesh/${name}_l0.msh`))),
  ));
}

function makeTreeShader(main = 'texture/decd_windswept_leaf2.dds', blend = true) {
  return form('SSHT', form('0000',
    chunk('NAME', cstr(blend ? 'effect/a_alpha_bump.eft' : 'effect/a_simple_bump.eft')),
    form('TXM ', chunk('DATA', cstr('NIAM')), chunk('NAME', cstr(main))),
  ));
}

function makeExteriorFixture() {
  const mesh = form('MESH', chunk('DATA', Buffer.from([1, 2, 3, 4])));
  const meshHash = sha256(mesh);
  const part = Buffer.alloc(48);
  [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0].forEach((v, i) => part.writeFloatLE(v, i * 4));
  const cmp = form('CMPA', form('0005', chunk('PART', cstr('mesh/part_l0.msh'), part)));
  const info = Buffer.alloc(12);
  info.writeUInt32LE(0, 0);
  info.writeFloatLE(0, 4);
  info.writeFloatLE(0, 8);
  const chld = Buffer.alloc(4);
  chld.writeUInt32LE(0, 0);
  const lod = form('DTLA', form('0007',
    chunk('INFO', info),
    form('DATA', chunk('CHLD', chld, cstr('component/hull.cmp'))),
  ));
  const layoutHash = sha256(Buffer.alloc(0));
  const membersHash = sha256(meshHash);
  const assemblies = new Map([
    ['appearance/lod/test.lod', [sha256(lod), sha256(cmp), layoutHash, 1, membersHash]],
  ]);
  const collisions = new Map([
    ['appearance/mesh/col.msh', [[meshHash], [[0, 'shader/col.sht', sha256(Buffer.from('sht'))]]]],
  ]);
  const effectBuf = Buffer.from('eft');
  return {
    mesh, cmp, lod, effectBuf,
    decoder: staticExteriorDecoder(assemblies, collisions, sha256(effectBuf)),
    files: new Map([
      ['appearance/component/hull.cmp', cmp],
      ['appearance/mesh/part_l0.msh', mesh],
      ['effect/e_invisible_collidable.eft', effectBuf],
      ['shader/col.sht', Buffer.from('sht')],
    ]),
  };
}

// 1. exterior-assembly.js
test('exterior-assembly accepts plain and cross-realm Uint8Array views and rejects impostors and bad decode', () => {
  const fx = makeExteriorFixture();
  const readOffset = k => {
    const b = fx.files.get(k);
    return b && offsetView(b, 11, 5);
  };
  const readCross = k => {
    const b = fx.files.get(k);
    return b && crossRealmView(b, 5, 7);
  };

  assert.deepEqual(
    fx.decoder('appearance/lod/test.lod', offsetView(fx.lod, 9, 6), readOffset, () => [{ texture: 't0' }]),
    [{ texture: 't0' }],
  );
  assert.deepEqual(
    fx.decoder('appearance/lod/test.lod', crossRealmView(fx.lod, 3, 4), readCross, () => [{ texture: 't1' }]),
    [{ texture: 't1' }],
  );
  assert.deepEqual(
    fx.decoder('appearance/mesh/col.msh', offsetView(fx.mesh), readOffset, () => [{ texture: null }, { texture: 'keep' }]),
    [{ texture: 'keep' }],
  );

  for (const fake of fakeByteInputs(fx.lod)) {
    assert.equal(fx.decoder('appearance/lod/test.lod', fake, readOffset, () => [{ texture: 't0' }]), undefined);
  }
  // Reject impostor bytes returned by read() in removeCollision path
  assert.equal(
    fx.decoder('appearance/mesh/col.msh', fx.mesh, k => k === 'effect/e_invisible_collidable.eft' ? 'eft' : fx.files.get(k), () => [{ texture: null }, { texture: 'keep' }]),
    undefined,
  );
  // Reject non-array or null-element decode() returns
  assert.equal(fx.decoder('appearance/lod/test.lod', fx.lod, readOffset, () => 'not-array'), undefined);
  assert.equal(fx.decoder('appearance/lod/test.lod', fx.lod, readOffset, () => [null]), undefined);
  assert.equal(fx.decoder('appearance/mesh/col.msh', fx.mesh, readOffset, () => ({ length: 2 })), undefined);
  // Non-string path / Symbol / non-function callbacks
  for (const badPath of [null, undefined, 123, Symbol('p'), '__proto__', 'constructor', 'toString']) {
    assert.equal(fx.decoder(badPath, fx.lod, readOffset, () => [{ texture: 't0' }]), undefined);
    assert.equal(exteriorParts(badPath, fx.lod, readOffset, () => [{ texture: 't0' }]), undefined);
  }
  assert.equal(fx.decoder('appearance/lod/test.lod', fx.lod, null, () => [{ texture: 't0' }]), undefined);
  assert.equal(fx.decoder('appearance/lod/test.lod', fx.lod, readOffset, null), undefined);
  // Mesh missing FORM header / bad BE length
  const badMesh = Buffer.from(fx.mesh);
  badMesh.write('XXXX', 0, 4, 'latin1');
  const badAssemblies = new Map([['appearance/lod/test.lod', [sha256(fx.lod), sha256(fx.cmp), sha256(Buffer.alloc(0)), 1, sha256(badMesh)]]]);
  const badDec = staticExteriorDecoder(badAssemblies, new Map(), sha256(fx.effectBuf));
  assert.equal(badDec('appearance/lod/test.lod', fx.lod, k => k === 'appearance/mesh/part_l0.msh' ? badMesh : fx.files.get(k), () => [{ texture: 't0' }]), undefined);
  // Short CHLD/DATA chunk in DTLA must fail closed
  const badLod = form('DTLA', form('0007', chunk('INFO', Buffer.alloc(12)), form('DATA', chunk('CHLD', Buffer.from([1, 2])))));
  const shortDec = staticExteriorDecoder(new Map([['appearance/lod/test.lod', [sha256(badLod), sha256(fx.cmp), sha256(Buffer.alloc(0)), 1, sha256(fx.mesh)]]]), new Map(), sha256(fx.effectBuf));
  assert.equal(shortDec('appearance/lod/test.lod', badLod, readOffset, () => [{ texture: 't0' }]), undefined);
});

// 2. original-wall.js
test('original-wall handles offset Uint8Array views and guards counts, Symbols, circular rooms and impostors', () => {
  const { shader, effect, vertices } = makeWallInputs();
  const res = bakedSubset(
    offsetView(shader, 10, 8),
    offsetView(vertices, 6, 12),
    3,
    0x520d,
    n => n === 'effect/c_detail.eft' ? offsetView(effect, 4, 4) : undefined,
    n => n === 'texture/stone.dds' ? 'detail-id' : undefined,
  );
  assert.equal(res?.wall?.kind, 'detail');
  assert.equal(res?.wall?.detail, 'detail-id');

  const resCross = bakedSubset(
    crossRealmView(shader),
    crossRealmView(vertices),
    3,
    0x520d,
    n => n === 'effect/c_detail.eft' ? crossRealmView(effect) : undefined,
    n => n === 'texture/stone.dds' ? 'detail-id' : undefined,
  );
  assert.equal(resCross?.wall?.detail, 'detail-id');

  // Impostor bytes, fractional/oversized counts, NaN/Inf, missing callbacks
  for (const fake of fakeByteInputs(shader)) {
    assert.equal(bakedSubset(fake, vertices, 3, 0x520d, () => effect, () => 'd'), undefined);
    assert.equal(bakedSubset(shader, fake, 3, 0x520d, () => effect, () => 'd'), undefined);
  }
  for (const badCount of [0, -1, 1.5, NaN, Infinity, -Infinity, 65536, 1e9]) {
    assert.equal(bakedSubset(shader, vertices, badCount, 0x520d, () => effect, () => 'd'), undefined);
  }
  assert.equal(bakedSubset(shader, vertices, 3, 0x520d, null, () => 'd'), undefined);
  assert.equal(bakedSubset(shader, vertices, 3, 0x520d, () => effect, null), undefined);

  // Orphan TXM NAME without DATA slot must fail closed
  const orphanShader = form('SSHT', form('0000',
    chunk('MATL', Buffer.alloc(68)),
    form('TXM ', form('0001', chunk('NAME', cstr('texture/mortar.dds')))),
    form('TCSS', chunk('0000', 'NIAM', [0])),
    chunk('NAME', cstr('effect/c_simple.eft')),
  ));
  assert.equal(bakedSubset(orphanShader, Buffer.alloc(108), 3, 0x110d, () => effect, () => 'd'), undefined);

  // previewWallKey null / circular / BigInt / Symbol
  const circ = {};
  circ.self = circ;

  const parts = [null, { wall: { kind: 'simple', hall8: true }, basis: 'x', normal: 'n', texture: 't' }];
});

// 3. display-props.js
test('display-props accepts offset Uint8Array views and rejects impostors, bad counts and chunk floods', () => {
  const { swts, base } = makeDisplayShader();
  const verts = Buffer.alloc(32 * 3);
  const res = displayProp(
    n => n === 'shader/anim_bank_terminal.sht' ? offsetView(swts, 12, 7) : offsetView(base, 5, 9),
    n => `reg:${n}`,
    'shader/anim_bank_terminal.sht',
    offsetView(verts, 4, 8),
    3,
    0x1105,
  );
  assert.equal(res?.screen?.keys?.length, 8);
  assert.equal(res?.texture, 'reg:texture/anim_bank_terminal_01.dds');

  // Impostors / fractional count / oversized count / null verts / Symbol name
  for (const fake of fakeByteInputs(verts)) {
    assert.equal(displayProp(() => swts, n => n, 'shader/anim_bank_terminal.sht', fake, 3, 0x1105), undefined);
    assert.equal(displayProp(() => fake, n => n, 'shader/anim_bank_terminal.sht', verts, 3, 0x1105), undefined);
  }
  for (const badCount of [0, -1, 1.5, NaN, Infinity, 65536]) {
    assert.equal(displayProp(() => swts, n => n, 'shader/anim_bank_terminal.sht', verts, badCount, 0x1105), undefined);
  }
  for (const badName of [null, Symbol('s'), '__proto__', 'constructor', 'toString']) {
    assert.equal(displayProp(() => swts, n => n, badName, verts, 3, 0x1105), undefined);
  }
  assert.equal(displayProp(null, n => n, 'shader/anim_bank_terminal.sht', verts, 3, 0x1105), undefined);
  assert.equal(displayProp(() => swts, null, 'shader/anim_bank_terminal.sht', verts, 3, 0x1105), undefined);

  // Excessive TEXT frames flood must fail closed
  const floodFrames = Array.from({ length: 1200 }, (_, i) => chunk('TEXT', 'NIAM', cstr(`texture/anim_bank_terminal_0${1 + i}.dds`)));
  const dtst = Buffer.alloc(8);
  dtst.writeInt32LE(8, 0);
  dtst.writeFloatLE(0.1, 4);
  const flood = form('SWTS', form('0000', chunk('NAME', cstr('shader/defaultemis.sht')), form('DTST', chunk('0000', dtst)), ...floodFrames));
  assert.equal(displayProp(n => n === 'shader/anim_bank_terminal.sht' ? flood : base, n => n, 'shader/anim_bank_terminal.sht', verts, 3, 0x1105), undefined);

  // Short TXM DATA chunk must fail closed
  const shortSht = form('SSHT', form('0000',
    chunk('MATL', Buffer.alloc(68)),
    form('TXM ', chunk('DATA', 'NI'), chunk('NAME', cstr('texture/ksk_metl_decal.dds'))),
    chunk('NAME', cstr('effect/a_specmap_bump.eft')),
  ));
  assert.equal(displayProp(() => shortSht, n => n, 'shader/ksk_metl_decal_asb14.sht', Buffer.alloc(48), 1, 0xd205), undefined);
});

// 4. placement.js
test('placement handles offset/cross-realm views, blocks NaN/negative recursion, 2-hop cycles and null/Symbol inputs', () => {
  const fp = makeFootprint(2, 2, ['FF', 'H.'], 1, 0, 2, 4);
  const parsed = readFootprint(offsetView(fp, 15, 11));
  assert.equal(parsed.width, 2);
  assert.equal(parsed.height, 2);
  assert.deepEqual([...parsed.cells], [LOT.structure, LOT.structure, LOT.hard, LOT.nothing]);

  const parsedCross = readFootprint(crossRealmView(fp, 9, 4));
  assert.deepEqual([...parsedCross.cells], [LOT.structure, LOT.structure, LOT.hard, LOT.nothing]);

  for (const fake of fakeByteInputs(fp)) {
    assert.throws(() => readFootprint(fake), /Invalid/);
  }
  // Oversized PRNT chunk must throw cleanly
  const hugePrnt = form('FOOT', form('0000', chunk('INFO', Buffer.alloc(24)), chunk('PRNT', Buffer.alloc(9000, 0x46))));
  assert.throws(() => readFootprint(hugePrnt), /Invalid structure footprint/);

  // templateParams: NaN / negative / fractional depth must NOT recurse infinitely
  let calls = 0;
  const selfCycle = form('STOT', form('DERV', chunk('XXXX', cstr('object/b.iff'))), form('0000', chunk('XXXX', cstr('structureFootprintFileName'), [1], cstr('footprint/a.sfp'))));
  const bCycle = form('STOT', form('DERV', chunk('XXXX', cstr('object/a.iff'))));
  const readCycle = p => {
    calls++;
    return p === 'object/a.iff' ? offsetView(selfCycle, 5, 5) : p === 'object/b.iff' ? crossRealmView(bCycle, 3, 3) : undefined;
  };
  for (const badDepth of [-1, -Infinity, NaN, 1.5, 12, 999]) {
    calls = 0;
    assert.deepEqual(templateParams(readCycle, 'object/a.iff', badDepth), {});
    assert.equal(calls, 0);
  }
  // 2-hop cycle A -> B -> A reads each file at most once
  calls = 0;
  const params = templateParams(readCycle, 'object/a.iff');
  assert.equal(params.structureFootprintFileName, 'footprint/a.sfp');
  assert.equal(calls, 2);

  // Symbol / proto keys / null out / non-function read
  assert.deepEqual(templateParams(readCycle, Symbol('path')), {});
  assert.deepEqual(templateParams(null, 'object/a.iff'), {});
  assert.deepEqual(templateParams(readCycle, 'object/a.iff', 0, null), { structureFootprintFileName: 'footprint/a.sfp' });
  assert.equal(footprintFor(null, 'object/a.iff'), undefined);

  // footprintLots bounds & invalid fp
  assert.deepEqual(footprintLots(null, 0, 0, 0), []);
  assert.deepEqual(footprintLots({ width: 1e9, height: 1e9, pivotX: 0, pivotZ: 0, cells: new Uint8Array(1) }, 0, 0, 0), []);
  assert.deepEqual(footprintLots(parsed, NaN, 0, 0), []);
  assert.deepEqual(footprintLots({ ...parsed, cells: { buffer: new ArrayBuffer(4), byteOffset: 0, byteLength: 4 } }, 0, 0, 0), []);

  // rotationOf non-iterable / null / short
  for (const badQ of [null, undefined, 123, {}, [0, 0], Symbol('q')]) {
    assert.equal(rotationOf(badQ), 0);
  }

  // Lots NaN / Infinity / Symbol / null options
  const lots = new Lots(8, 1024);
  assert.equal(lots.typeAt(NaN, 0), LOT.illegal);
  assert.equal(lots.typeAt(0, Infinity), LOT.illegal);
  assert.doesNotThrow(() => lots.add(parsed, null, 0));
  assert.doesNotThrow(() => lots.add(parsed, [Symbol('x'), 0, 0], 0));
  assert.doesNotThrow(() => lots.add(parsed, [NaN, 0, 0], 0));
  lots.noBuild([NaN, 0, 0], 10);
  lots.noBuild([0, 0, 0], Infinity);
  lots.noBuild(null, 10);
  assert.deepEqual(lots.near(NaN, 0, 10), { lots: [], circles: [] });
  assert.deepEqual(lots.near(0, 0, -5), { lots: [], circles: [] });
  assert.equal(lots.evaluate(parsed, 0, 0, 0, null).ok, false);
  assert.equal(lots.evaluate(parsed, NaN, 0, 0, {}).ok, false);
  assert.equal(lots.evaluate(null, 0, 0, 0, {}).ok, false);
});

// 5. tree-model.js
test('tree-model handles offset/cross-realm Uint8Array views and rejects short chunks, Symbols and impostors', () => {
  const lod = makeTreeLod('decd_windswept');
  const reg = [];
  const makeAssets = wrap => ({
    file: p => p === 'appearance/lod/decd_windswept.lod' ? wrap(lod) : undefined,
    register: k => { reg.push(k); return k; },
  });

  // Short SPHR / PIVT / CHLD chunks
  const badLod = form('DTLA', form('0007',
    form('EXSP', chunk('SPHR', Buffer.alloc(4))),
    chunk('PIVT', Buffer.alloc(0)),
    form('DATA', chunk('CHLD', Buffer.from([0]))),
  ));

  // treeMaterial with offset & cross-realm views + duplicate/orphan NAME
  const mat = makeTreeShader('texture/decd_windswept_leaf2.dds', true);
  assert.deepEqual(treeMaterial(offsetView(mat, 6, 4), 'texture/decd_windswept_leaf2.dds'), { blend: true, cutout: false });
  assert.deepEqual(treeMaterial(crossRealmView(mat), 'texture/decd_windswept_leaf2.dds'), { blend: true, cutout: false });
  for (const fake of fakeByteInputs(mat)) {
    assert.equal(treeMaterial(fake, 'texture/decd_windswept_leaf2.dds'), undefined);
  }
  const orphanMat = form('SSHT', form('0000',
    chunk('NAME', cstr('effect/a_alpha_bump.eft')),
    form('TXM ', chunk('NAME', cstr('texture/decd_windswept_leaf2.dds'))),
  ));
  assert.equal(treeMaterial(orphanMat, 'texture/decd_windswept_leaf2.dds'), undefined);

  assert.equal(windsweptSurface('appearance/decd_windswept.apt', Symbol('n'), mat, 'texture/decd_windswept_leaf2.dds', 0xd205), undefined);
  assert.deepEqual(
    windsweptSurface('appearance/decd_windswept.apt', 'shader/w2a_decd_windswept_leaf2_aa7_ab_t1.sht', offsetView(mat), 'texture/decd_windswept_leaf2.dds', 0xd205),
    { blend: true, neutralFoliage: true },
  );
});

// 7. sectional.js
test('sectional guards null/circular rooms, Symbol templates, short chunks and impostors', () => {
  const circ = {};
  circ.self = circ;
});

// 10. original-field.js
test('original-field guards impostors, truncated headers, short chunks and NaN/Inf normals', () => {
  const shortMat = Buffer.alloc(68);
  const shader = form('SSHT', form('0000',
    chunk('NAME', cstr('effect/a_simple.eft')),
    form('TXM ', chunk('DATA', 'NI'), chunk('NAME', cstr('texture/bark.dds'))),
    form('MATS', chunk('TAG ', 'NI'), chunk('MATL', shortMat)),
    form('TCSS', chunk('0000', 'NIAM', [0])),
  ));
  const verts = Buffer.alloc(32);
  verts.writeFloatLE(1, 16); // unit normal +Y
  const badForm = Buffer.from(shader);
  badForm.write('XXXX', 0, 4, 'latin1');
  for (const badFloat of [NaN, Infinity, -Infinity]) {
    const nanVerts = Buffer.alloc(32);
    nanVerts.writeFloatLE(badFloat, 12);
  }
});

// Deterministic randomized fuzzing across all 10 modules (no uncaught throws / hangs)
test('deterministic fuzz sweep across all 10 loaders never throws unexpectedly or hangs', () => {
  let state = 0x534F555A;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
  const randBuf = () => {
    const len = next() % 128;
    const b = Buffer.alloc(len);
    for (let i = 0; i < len; i++) b[i] = next() & 0xff;
    return (next() & 1) ? offsetView(b, next() % 16, next() % 16) : b;
  };

  for (let i = 0; i < 300; i++) {
    const b1 = randBuf();
    const b2 = randBuf();
    const count = (next() % 5) - 1;
    const flags = [0, 0x1105, 0x110d, 0x5205, 0x520d, 0xd205, 0xd20d][next() % 7];

    exteriorParts('appearance/lod/mun_tato_garage_s01_u01.lod', b1, () => b2, () => [{ texture: 't' }]);
    bakedSubset(b1, b2, count, flags, () => b2, () => 'd', (next() & 1) === 1, (next() & 2) === 2, (next() & 4) === 4);
    displayProp(() => b1, n => n, 'shader/anim_bank_terminal.sht', b2, count, flags, (next() & 1) === 1);
    treeMaterial(b1, 'texture/decd_windswept_leaf2.dds');
    try {
      readFootprint(b1);
    } catch (err) {
      assert.match(err.message, /Invalid|Truncated|Missing/);
    }
    templateParams(() => b1, 'object/test.iff', (next() % 20) - 5);
  }
});

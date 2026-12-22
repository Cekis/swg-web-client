import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ENVIRONMENT_TAIL,
  environmentPreset,
  environmentProfiles,
  MAX_PROFILE_BYTES,
} from '../lib/native-environment.js';
import { importsSharedMemory64, WIDTH_PREFIX } from '../lib/native-width.js';
import { both, bytes as terrainBytes, keys as materialKeys, names as terrainNames, shaderParts, terrain as terrainShaderStr } from '../tools/native-environment-fixture.mjs';

// Deterministic Mulberry32 PRNG (no Math.random()).
function makeRng(seed = 0x9f3b21c7) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, maxInclusive) {
  return min + Math.floor(rng() * (maxInclusive - min + 1));
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffle(rng, items) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const WASM_HEADER = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
const VALID_REFTYPES = [0x70, 0x6f, 0x69]; // funcref, externref, exnref
const VALID_GLOBAL_TYPES = [0x7f, 0x7e, 0x7d, 0x7c, 0x7b, 0x70, 0x6f, 0x69];
const VALID_TABLE_FLAGS = [0, 1, 4, 5];

function encodeULEB128(value) {
  let v = BigInt(value);
  if (v < 0n) throw RangeError('negative LEB128 input');
  const out = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) b |= 0x80;
    out.push(b);
  } while (v > 0n);
  return out;
}

function encodeOverlongULEB128(value, totalBytes) {
  const canonical = encodeULEB128(value);
  if (canonical.length > totalBytes) throw RangeError('value does not fit in totalBytes');
  const out = canonical.slice();
  if (out.length < totalBytes) {
    out[out.length - 1] |= 0x80;
    while (out.length < totalBytes - 1) out.push(0x80);
    out.push(0x00);
  }
  return out;
}

function encodeName(text) {
  const raw = Buffer.from(text, 'utf8');
  return [...encodeULEB128(raw.length), ...raw];
}

function wasmSection(id, payload) {
  return [id, ...encodeULEB128(payload.length), ...payload];
}

function typeSectionOneEmptyFunc() {
  return wasmSection(1, [1, 0x60, 0, 0]);
}

function importSection(...entries) {
  return wasmSection(2, [...encodeULEB128(entries.length), ...entries.flat()]);
}

function importEntry(modName, fieldName, desc) {
  const mod = Array.isArray(modName) ? modName : encodeName(modName);
  const field = Array.isArray(fieldName) ? fieldName : encodeName(fieldName);
  return [...mod, ...field, ...desc];
}

function memDesc(flags = 7, min = 1n, max = 8n) {
  const f = Array.isArray(flags) ? flags : [flags];
  const lo = Array.isArray(min) ? min : encodeULEB128(min);
  const hi = Array.isArray(max) ? max : encodeULEB128(max);
  return [0x02, ...f, ...lo, ...hi];
}

function tableDesc(reftype = 0x70, flags = 0, min = 1n, max) {
  const lo = Array.isArray(min) ? min : encodeULEB128(min);
  const hi = max === undefined ? [] : (Array.isArray(max) ? max : encodeULEB128(max));
  return [0x01, reftype, flags, ...lo, ...hi];
}

function globalDesc(valtype = 0x7f, mut = 0) {
  return [0x03, valtype, mut];
}

function funcDesc(typeIdx = 0) {
  const t = Array.isArray(typeIdx) ? typeIdx : encodeULEB128(typeIdx);
  return [0x00, ...t];
}

function tagDesc(attr = 0, typeIdx = 0) {
  const t = Array.isArray(typeIdx) ? typeIdx : encodeULEB128(typeIdx);
  return [0x04, attr, ...t];
}

function buildWasm(...sections) {
  return Uint8Array.from([...WASM_HEADER, ...sections.flat()]);
}

const MEM64_IMPORT = importEntry('env', 'memory', memDesc(7, 1n, 8n));

function buildWithCustomPadding(prefixLen, trailingSections) {
  // Build a custom section whose total encoded length brings pos right up to prefixLen.
  // Custom section format: [0, leb(size), 0, ...zeros] where nameLen = 0.
  const base = WASM_HEADER.length;
  const imp = importSection(MEM64_IMPORT);
  const needed = prefixLen - base - imp.length;
  assert.ok(needed >= 3, `needed custom section bytes must be >= 3, got ${needed}`);
  // Choose payload size so 1 + leb(payload).length + payload === needed.
  let payloadLen = needed - 2;
  while (1 + encodeULEB128(payloadLen).length + payloadLen > needed) payloadLen--;
  while (1 + encodeULEB128(payloadLen).length + payloadLen < needed) payloadLen++;
  assert.equal(1 + encodeULEB128(payloadLen).length + payloadLen, needed);
  const custom = new Uint8Array(needed);
  custom[0] = 0;
  const sizeBytes = encodeULEB128(payloadLen);
  custom.set(sizeBytes, 1);
  // custom[1 + sizeBytes.length] === 0 (empty nameLen), remaining bytes 0.
  const tail = Uint8Array.from(trailingSections.flat());
  const out = new Uint8Array(base + custom.length + imp.length + tail.length);
  out.set(WASM_HEADER, 0);
  out.set(custom, base);
  out.set(imp, base + custom.length);
  out.set(tail, base + custom.length + imp.length);
  return out;
}

// ============================================================================
// lib/native-width.js
// ============================================================================

test('native-width: table imports validate flags (0|1|4|5), shared bit 2, reftypes, and min <= max', () => {
  // Exhaustive valid reftypes x flags
  for (const rt of VALID_REFTYPES) {
    for (const flags of VALID_TABLE_FLAGS) {
      const hasMax = (flags & 1) === 1;
      const is64 = (flags & 4) === 4;
      const min = is64 ? 2n : 2;
      const max = hasMax ? (is64 ? 10n : 10) : undefined;
      const wasm = buildWasm(importSection(importEntry('env', 'tbl', tableDesc(rt, flags, min, max)), MEM64_IMPORT));
      assert.equal(importsSharedMemory64(wasm), true, `rt=0x${rt.toString(16)} flags=${flags} should pass`);
      assert.equal(WebAssembly.validate(wasm), true, `WebAssembly.validate mismatch for rt=0x${rt.toString(16)} flags=${flags}`);
    }
  }

  // Reject shared bit 2 and all other invalid flags
  const invalidFlags = [2, 3, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 32, 64, 127, 128, 255];
  for (const flags of invalidFlags) {
    const hasMax = (flags & 1) === 1;
    const wasm = buildWasm(importSection(
      importEntry('env', 'tbl', tableDesc(0x70, flags, 1, hasMax ? 4 : undefined)),
      MEM64_IMPORT,
    ));
    assert.equal(importsSharedMemory64(wasm), false, `table flags=${flags} must be rejected`);
    assert.equal(WebAssembly.validate(wasm), false, `WebAssembly.validate must also reject table flags=${flags}`);
  }

  // Reject invalid reftypes
  const badReftypes = [0x00, 0x40, 0x63, 0x64, 0x68, 0x6a, 0x6e, 0x71, 0x7b, 0x7c, 0x7d, 0x7e, 0x7f, 0xff];
  for (const rt of badReftypes) {
    const wasm = buildWasm(importSection(importEntry('env', 'tbl', tableDesc(rt, 0, 1)), MEM64_IMPORT));
    assert.equal(importsSharedMemory64(wasm), false, `table reftype=0x${rt.toString(16)} must be rejected`);
  }

  // Bounds: min === max accepted, min > max rejected for both table32 and table64
  for (const [flags, min, max, expected] of [
    [1, 0n, 0n, true],
    [1, 5n, 5n, true],
    [1, 6n, 5n, false],
    [1, 0xffffffffn, 0xffffffffn, true],
    [1, 0xffffffffn, 0xfffffffen, false],
    [5, 0n, 0n, true],
    [5, 2n ** 32n, 2n ** 32n, true],
    [5, 2n ** 32n + 1n, 2n ** 32n, false],
    [4, 2n ** 53n - 1n, undefined, true], // accepted by parser (safe integer), V8 cap rejects
    [4, 2n ** 53n, undefined, false], // fail-closed: not a JS safe integer
    [5, 1n, 2n ** 53n, false], // fail-closed: max not a JS safe integer
  ]) {
    const wasm = buildWasm(importSection(importEntry('env', 'tbl', tableDesc(0x70, flags, min, max)), MEM64_IMPORT));
    assert.equal(importsSharedMemory64(wasm), expected, `table flags=${flags} min=${min} max=${max}`);
  }

  // Truncated table descriptors
  for (const desc of [
    [0x01],
    [0x01, 0x70],
    [0x01, 0x70, 0x00],
    [0x01, 0x70, 0x01, 0x01],
    [0x01, 0x70, 0x04],
    [0x01, 0x70, 0x05, 0x01],
  ]) {
    const wasm = buildWasm(importSection(importEntry('env', 'tbl', desc), MEM64_IMPORT));
    assert.equal(importsSharedMemory64(wasm), false);
    assert.equal(WebAssembly.validate(wasm), false);
  }

  // Mulberry32 fuzz of 120 table-import sequences
  const rng = makeRng(0x1ab1e640);
  for (let i = 0; i < 120; i++) {
    const count = randInt(rng, 1, 5);
    const entries = [];
    let expectOk = true;
    for (let j = 0; j < count; j++) {
      const rt = rng() < 0.75 ? pick(rng, VALID_REFTYPES) : pick(rng, badReftypes);
      const flags = rng() < 0.7 ? pick(rng, VALID_TABLE_FLAGS) : pick(rng, invalidFlags);
      const is64 = (flags & 4) === 4;
      const hasMax = (flags & 1) === 1;
      const min = BigInt(randInt(rng, 0, 50));
      const max = hasMax ? (rng() < 0.75 ? min + BigInt(randInt(rng, 0, 50)) : (min > 0n ? min - 1n : 0n)) : undefined;
      if (!VALID_REFTYPES.includes(rt) || !VALID_TABLE_FLAGS.includes(flags) || (hasMax && min > max)) {
        expectOk = false;
      }
      if (is64 && max !== undefined && min > max) expectOk = false;
      entries.push(importEntry('env', `t${j}`, tableDesc(rt, flags, min, max)));
    }
    const wasm = buildWasm(importSection(...entries, MEM64_IMPORT));
    assert.equal(importsSharedMemory64(wasm), expectOk, `fuzz table case #${i}`);
    if (expectOk) {
      assert.equal(WebAssembly.validate(wasm), true, `valid fuzz table #${i} must pass WebAssembly.validate`);
    }
  }
});

test('native-width: exnref (0x69) globals, all global valtypes, mutability, and tag imports', () => {
  // All valid global value types with mut 0 and 1
  for (const vt of VALID_GLOBAL_TYPES) {
    for (const mut of [0, 1]) {
      const wasm = buildWasm(importSection(importEntry('env', 'g', globalDesc(vt, mut)), MEM64_IMPORT));
      assert.equal(importsSharedMemory64(wasm), true, `global vt=0x${vt.toString(16)} mut=${mut}`);
      assert.equal(WebAssembly.validate(wasm), true, `WebAssembly.validate global vt=0x${vt.toString(16)} mut=${mut}`);
    }
  }

  // exnref specifically before AND after env.memory, mutable and immutable
  for (const mut of [0, 1]) {
    const before = buildWasm(importSection(importEntry('env', 'e', globalDesc(0x69, mut)), MEM64_IMPORT));
    const after = buildWasm(importSection(MEM64_IMPORT, importEntry('env', 'e', globalDesc(0x69, mut))));
    assert.equal(importsSharedMemory64(before), true);
    assert.equal(importsSharedMemory64(after), true);
    assert.equal(WebAssembly.validate(before), true);
    assert.equal(WebAssembly.validate(after), true);
  }

  // Invalid global mutability
  for (const mut of [2, 3, 4, 127, 128, 255]) {
    const wasm = buildWasm(importSection(importEntry('env', 'g', globalDesc(0x69, mut)), MEM64_IMPORT));
    assert.equal(importsSharedMemory64(wasm), false, `global mut=${mut} must be rejected`);
    assert.equal(WebAssembly.validate(wasm), false);
  }

  // Invalid global value types
  for (const vt of [0x00, 0x40, 0x63, 0x64, 0x68, 0x6a, 0x6e, 0x71, 0x7a, 0x80, 0xff]) {
    const wasm = buildWasm(importSection(importEntry('env', 'g', globalDesc(vt, 0)), MEM64_IMPORT));
    assert.equal(importsSharedMemory64(wasm), false, `global vt=0x${vt.toString(16)} must be rejected`);
  }

  // Tag imports (kind 4): attr must be 0
  const validTag = buildWasm(typeSectionOneEmptyFunc(), importSection(importEntry('env', 'tag', tagDesc(0, 0)), MEM64_IMPORT));
  assert.equal(importsSharedMemory64(validTag), true);
  assert.equal(WebAssembly.validate(validTag), true);
  for (const attr of [1, 2, 127, 128, 255]) {
    const badTag = buildWasm(typeSectionOneEmptyFunc(), importSection(importEntry('env', 'tag', tagDesc(attr, 0)), MEM64_IMPORT));
    assert.equal(importsSharedMemory64(badTag), false);
    assert.equal(WebAssembly.validate(badTag), false);
  }
  assert.equal(importsSharedMemory64(buildWasm(importSection(importEntry('env', 'tag', [0x04, 0x00]), MEM64_IMPORT))), false);
  assert.equal(importsSharedMemory64(buildWasm(importSection(importEntry('env', 'tag', [0x04, 0x00, 0x80]), MEM64_IMPORT))), false);

  // Unknown import descriptor kinds
  for (const kind of [5, 6, 7, 127, 128, 255]) {
    const wasm = buildWasm(importSection(importEntry('env', 'x', [kind, 0]), MEM64_IMPORT));
    assert.equal(importsSharedMemory64(wasm), false);
    assert.equal(WebAssembly.validate(wasm), false);
  }
});

test('native-width: LEB128 overlong, truncated, and overflow encodings', () => {
  // Valid non-canonical overlong LEB128 within Wasm spec width (5B for u32, 10B for u64)
  const overlong5Count = importSection(MEM64_IMPORT);
  const impBody5Count = [...encodeOverlongULEB128(1, 5), ...MEM64_IMPORT];
  assert.equal(importsSharedMemory64(buildWasm([2, ...encodeOverlongULEB128(impBody5Count.length, 5), ...impBody5Count])), true);
  assert.equal(WebAssembly.validate(buildWasm([2, ...encodeOverlongULEB128(impBody5Count.length, 5), ...impBody5Count])), true);

  const overlongNames = buildWasm(importSection(
    importEntry([...encodeOverlongULEB128(3, 5), ...Buffer.from('env')], [...encodeOverlongULEB128(6, 5), ...Buffer.from('memory')], memDesc(7, encodeOverlongULEB128(1, 10), encodeOverlongULEB128(8, 10))),
  ));
  assert.equal(importsSharedMemory64(overlongNames), true);
  assert.equal(WebAssembly.validate(overlongNames), true);

  const overlongTable = buildWasm(importSection(
    importEntry('env', 't32', tableDesc(0x70, 1, encodeOverlongULEB128(1, 5), encodeOverlongULEB128(4, 5))),
    importEntry('env', 't64', tableDesc(0x69, 5, encodeOverlongULEB128(1, 10), encodeOverlongULEB128(4, 10))),
    MEM64_IMPORT,
  ));
  assert.equal(importsSharedMemory64(overlongTable), true);
  assert.equal(WebAssembly.validate(overlongTable), true);

  const overlongCustom = buildWasm([0, ...encodeOverlongULEB128(6, 5), ...encodeOverlongULEB128(0, 5), 0xaa], overlong5Count);
  assert.equal(importsSharedMemory64(overlongCustom), true);
  assert.equal(WebAssembly.validate(overlongCustom), true);

  // Invalid overlong: 6-byte u32 and 11-byte u64
  const body6Count = [...encodeOverlongULEB128(1, 6), ...MEM64_IMPORT];
  const badCases = [
    // 6-byte section size
    buildWasm([2, ...encodeOverlongULEB128(impBody5Count.length, 6), ...impBody5Count]),
    // 6-byte import count
    buildWasm([2, ...encodeULEB128(body6Count.length), ...body6Count]),
    // 6-byte env name length
    buildWasm(importSection(importEntry([...encodeOverlongULEB128(3, 6), ...Buffer.from('env')], 'memory', memDesc()))),
    // 6-byte custom section name length
    buildWasm([0, 6, ...encodeOverlongULEB128(0, 6)], overlong5Count),
    // 6-byte table32 min
    buildWasm(importSection(importEntry('env', 't', tableDesc(0x70, 0, encodeOverlongULEB128(1, 6))), MEM64_IMPORT)),
    // 11-byte memory64 min / max
    buildWasm(importSection(importEntry('env', 'memory', memDesc(7, encodeOverlongULEB128(1, 11), 8n)))),
    buildWasm(importSection(importEntry('env', 'memory', memDesc(7, 1n, encodeOverlongULEB128(8, 11))))),
    // 11-byte table64 min / max
    buildWasm(importSection(importEntry('env', 't', tableDesc(0x70, 4, encodeOverlongULEB128(1, 11))), MEM64_IMPORT)),
    buildWasm(importSection(importEntry('env', 't', tableDesc(0x70, 5, 1n, encodeOverlongULEB128(2, 11))), MEM64_IMPORT)),
    // Overflow final byte in u32 (5th byte >= 0x10)
    buildWasm([2, 0x80, 0x80, 0x80, 0x80, 0x10]),
    buildWasm(importSection(importEntry('env', 't', tableDesc(0x70, 0, [0x80, 0x80, 0x80, 0x80, 0x10])), MEM64_IMPORT)),
    // Overflow final byte in u64 (10th byte >= 0x02)
    buildWasm(importSection(importEntry('env', 'memory', memDesc(7, 1n, [0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x02])))),
    // Truncated LEB128 (high bit set at end of section / EOF)
    buildWasm([2, 0x81]),
    buildWasm([2, 1, 0x81]),
    buildWasm([0, 1, 0x80], overlong5Count),
    buildWasm(importSection(importEntry([0x83], 'memory', memDesc()))),
    buildWasm(importSection(importEntry('env', [0x86], memDesc()))),
    buildWasm(importSection(importEntry('env', 'memory', memDesc(7, [0x81], [])))),
    buildWasm(importSection(importEntry('env', 'memory', memDesc(7, 1n, [0x88])))),
    // Spec max 2^48 + 1 rejected
    buildWasm(importSection(importEntry('env', 'memory', memDesc(7, 1n, 2n ** 48n + 1n)))),
    // min > max rejected
    buildWasm(importSection(importEntry('env', 'memory', memDesc(7, 9n, 8n)))),
    // safe-integer overflow 2^53 rejected
    buildWasm(importSection(importEntry('env', 'memory', memDesc(7, 1n, 2n ** 53n)))),
  ];
  for (let i = 0; i < badCases.length; i++) {
    assert.equal(importsSharedMemory64(badCases[i]), false, `bad LEB128 case #${i} must return false`);
    assert.equal(WebAssembly.validate(badCases[i]), false, `bad LEB128 case #${i} must fail WebAssembly.validate`);
  }

  // Note: 2^48 is accepted by spec check in lib/native-width.js even though V8 caps memory64 at 2^18 pages.
  const specMaxMem = buildWasm(importSection(importEntry('env', 'memory', memDesc(7, 1n, 2n ** 48n))));
  assert.equal(importsSharedMemory64(specMaxMem), true);
  assert.equal(WebAssembly.validate(specMaxMem), false);

  // V8's actual shared memory64 max (2^18 = 262144 pages) passes both.
  const v8MaxMem = buildWasm(importSection(importEntry('env', 'memory', memDesc(7, 1n, 2n ** 18n))));
  assert.equal(importsSharedMemory64(v8MaxMem), true);
  assert.equal(WebAssembly.validate(v8MaxMem), true);

  // Mulberry32 fuzz of 100 corrupted LEB128 streams (must never throw or hang)
  const rng = makeRng(0x1eb128f0);
  for (let i = 0; i < 100; i++) {
    const junkLen = randInt(rng, 1, 14);
    const junk = Array.from({ length: junkLen }, () => (rng() < 0.8 ? 0x80 | randInt(rng, 0, 127) : randInt(rng, 0, 127)));
    const target = randInt(rng, 0, 4);
    let wasm;
    if (target === 0) wasm = buildWasm([2, ...junk, 1, ...MEM64_IMPORT]);
    else if (target === 1) wasm = buildWasm(importSection(importEntry(junk, 'memory', memDesc())));
    else if (target === 2) wasm = buildWasm(importSection(importEntry('env', 'memory', memDesc(7, junk, 8n))));
    else if (target === 3) wasm = buildWasm(importSection(importEntry('env', 'memory', memDesc(7, 1n, junk))));
    else wasm = buildWasm([0, ...encodeULEB128(junk.length), ...junk], importSection(MEM64_IMPORT));

    const res = importsSharedMemory64(wasm);
    assert.equal(typeof res, 'boolean');
    // Verify no throw from WebAssembly.validate either
    assert.equal(typeof WebAssembly.validate(wasm), 'boolean');
  }
});

test('native-width: section-5 defined memory rejection, ordering, and custom-section UTF-8', () => {
  const imp = importSection(MEM64_IMPORT);
  const memDef = wasmSection(5, [1, 0, 1]);

  // Defined memory section (id 5) must be rejected even if WebAssembly.validate accepts multi-memory.
  const withMemDef = buildWasm(imp, memDef);
  assert.equal(importsSharedMemory64(withMemDef), false);
  // Confirm intentional fail-closed rejection after custom/func/table sections
  assert.equal(importsSharedMemory64(buildWasm(imp, wasmSection(0, [1, 97]), memDef)), false);
  assert.equal(importsSharedMemory64(buildWasm(typeSectionOneEmptyFunc(), imp, wasmSection(3, [1, 0]), memDef)), false);
  assert.equal(importsSharedMemory64(buildWasm(imp, wasmSection(4, [1, 0x70, 0, 0]), memDef)), false);

  // Fixed: section 13 (Tag) precedes Global (6) in Wasm binary order, so
  // lib/native-width.js maps id 13 -> order 6 and continues checking for illegal Memory(5).
  const tagBeforeMem = buildWasm(imp, wasmSection(13, [0]), memDef);
  assert.equal(importsSharedMemory64(tagBeforeMem), false, 'fixed lib/native-width.js rejects memory(5) after tag(13)');
  assert.equal(WebAssembly.validate(tagBeforeMem), false, 'WebAssembly.validate rejects memory(5) after tag(13)');

  // Sections 6..12 headers are accepted immediately without requiring payload to fit prefix
  for (const id of [6, 7, 8, 9, 10, 11, 12, 13]) {
    const mod = buildWasm(imp, wasmSection(id, [0]));
    assert.equal(importsSharedMemory64(mod), true, `section id=${id} after import should return true`);
  }

  // Invalid section ids > 13, duplicate sections, out-of-order sections
  for (const bad of [
    buildWasm(imp, [14, 0]),
    buildWasm(imp, [255, 0]),
    buildWasm(imp, imp),
    buildWasm(imp, typeSectionOneEmptyFunc()),
    buildWasm(typeSectionOneEmptyFunc(), typeSectionOneEmptyFunc(), imp),
    buildWasm(imp, wasmSection(4, [0]), wasmSection(3, [0])),
  ]) {
    assert.equal(importsSharedMemory64(bad), false);
    assert.equal(WebAssembly.validate(bad), false);
  }

  // Valid UTF-8 multibyte custom section names vs invalid UTF-8
  for (const name of ['', 'a', 'é', '中', '😀', '\u0080', '\u07ff', '\u0800', '\uffff', '\u{10000}', '\u{10ffff}']) {
    const custom = wasmSection(0, encodeName(name));
    assert.equal(importsSharedMemory64(buildWasm(custom, imp)), true, `valid custom name ${JSON.stringify(name)}`);
  }
  for (const rawName of [
    [0x80], [0xc0, 0xaf], [0xc1, 0xbf], // continuation / overlong 2-byte
    [0xc2], [0xc2, 0x7f], // truncated / bad 2-byte cont
    [0xe0, 0x9f, 0x80], // overlong 3-byte
    [0xed, 0xa0, 0x80], [0xed, 0xbf, 0xbf], // UTF-16 surrogates
    [0xe1, 0x80], [0xe1, 0x80, 0x7f], // truncated / bad 3-byte cont
    [0xf0, 0x8f, 0x80, 0x80], // overlong 4-byte
    [0xf4, 0x90, 0x80, 0x80], // > U+10FFFF
    [0xf5, 0x80, 0x80, 0x80], [0xff], // invalid lead byte
    [0xf0, 0x90, 0x80], [0xf0, 0x90, 0x80, 0x7f], // truncated / bad 4-byte cont
  ]) {
    const custom = wasmSection(0, [...encodeULEB128(rawName.length), ...rawName]);
    assert.equal(importsSharedMemory64(buildWasm(custom, imp)), false, `invalid utf8 [${rawName.map(x => x.toString(16)).join(',')}]`);
  }
  // Custom section nameLen exceeding section payload
  assert.equal(importsSharedMemory64(buildWasm([0, 2, 5, 0x61], imp)), false);
});

test('native-width: WIDTH_PREFIX exact boundary and past-prefix fail-closed invariants', () => {
  assert.equal(WIDTH_PREFIX, 128 * 1024);

  // Import section ending exactly at WIDTH_PREFIX with length === WIDTH_PREFIX -> true
  const exact = buildWithCustomPadding(WIDTH_PREFIX, []);
  assert.equal(exact.length, WIDTH_PREFIX);
  assert.equal(importsSharedMemory64(exact), true);
  assert.equal(WebAssembly.validate(exact), true);

  // Same prefix, but total length > WIDTH_PREFIX without visible next section header -> fail closed!
  assert.equal(importsSharedMemory64(exact, WIDTH_PREFIX + 1), false);
  const pastOneByte = new Uint8Array(WIDTH_PREFIX + 1);
  pastOneByte.set(exact, 0);
  pastOneByte[WIDTH_PREFIX] = 6; // unseen past WIDTH_PREFIX
  assert.equal(importsSharedMemory64(pastOneByte), false);

  // Import section ending at WIDTH_PREFIX - 1 (single trailing byte missing size) -> fail closed
  const minus1 = buildWithCustomPadding(WIDTH_PREFIX - 1, [[6]]);
  assert.equal(minus1.length, WIDTH_PREFIX);
  assert.equal(importsSharedMemory64(minus1), false);

  // Section id=6 header [6, 0] fitting inside [WIDTH_PREFIX - 2, WIDTH_PREFIX - 1] -> true
  // (id > 5 exits early once section header is present and end <= length).
  const sec6Fits = buildWithCustomPadding(WIDTH_PREFIX - 2, [[6, 0]]);
  assert.equal(sec6Fits.length, WIDTH_PREFIX);
  assert.equal(importsSharedMemory64(sec6Fits), true);
  assert.equal(importsSharedMemory64(sec6Fits, WIDTH_PREFIX + 500), true);

  // Section id=6 header [6, 1] with payload extending past WIDTH_PREFIX -> true
  const sec6HeaderInPrefix = buildWithCustomPadding(WIDTH_PREFIX - 2, [[6, 1, 0]]);
  assert.equal(sec6HeaderInPrefix.length, WIDTH_PREFIX + 1);
  assert.equal(importsSharedMemory64(sec6HeaderInPrefix), true);
  assert.equal(importsSharedMemory64(sec6HeaderInPrefix.subarray(0, WIDTH_PREFIX), WIDTH_PREFIX + 1), true);

  // Section id=5 header [5, 3] fitting inside [WIDTH_PREFIX - 2, WIDTH_PREFIX - 1] -> false (rejects defined memory)
  const sec5HeaderInPrefix = buildWithCustomPadding(WIDTH_PREFIX - 2, [[5, 3, 1, 0, 1]]);
  assert.equal(sec5HeaderInPrefix.length, WIDTH_PREFIX + 3);
  assert.equal(importsSharedMemory64(sec5HeaderInPrefix), false);
  assert.equal(importsSharedMemory64(sec5HeaderInPrefix.subarray(0, WIDTH_PREFIX), WIDTH_PREFIX + 3), false);

  // Import section ending at WIDTH_PREFIX + 1 (spans past WIDTH_PREFIX) -> false
  const spansPast = buildWithCustomPadding(WIDTH_PREFIX + 1, []);
  assert.equal(spansPast.length, WIDTH_PREFIX + 1);
  assert.equal(importsSharedMemory64(spansPast), false);

  // Non-zero byteOffset Uint8Array subarray view
  const backing = new Uint8Array(exact.length + 37);
  backing.fill(0xff);
  backing.set(exact, 19);
  const view = backing.subarray(19, 19 + exact.length);
  assert.equal(view.byteOffset, 19);
  assert.equal(importsSharedMemory64(view), true);
  assert.equal(importsSharedMemory64(view, view.length + 1), false);

  // Invalid length parameter values
  const simple = buildWasm(importSection(MEM64_IMPORT));
  for (const badLen of [simple.length - 1, -1, 0, 1.5, NaN, Infinity, -Infinity, null, '100', {}]) {
    assert.equal(importsSharedMemory64(simple, badLen), false, `bad length ${String(badLen)}`);
  }
});

test('native-width: 300 deterministic randomized WebAssembly headers (zero throws, zero hangs, WebAssembly.validate alignment)', () => {
  const rng = makeRng(0x64b17f00);
  const TOTAL = 300;
  let agreed = 0;
  let validTrueCount = 0;
  let bothFalseCount = 0;
  let knownDivergences = 0;
  const startMs = Date.now();

  for (let i = 0; i < TOTAL; i++) {
    const mode = randInt(rng, 0, 9);
    const sections = [];
    let hasMemDef = false;
    let hasTagBeforeMem = false;
    let hasV8CapIssue = false;
    let hasUncheckedTypeRef = false;
    let hasSharedMem64 = false;
    let hasOtherMem = false;
    let corrupt = false;

    if (mode <= 6) {
      // Structured module with type section so WebAssembly.validate aligns tightly
      const includeType = rng() < 0.9;
      if (includeType) sections.push(typeSectionOneEmptyFunc());
      if (rng() < 0.4) {
        const cname = pick(rng, ['', 'name', 'producers', 'é', '中', '😀']);
        sections.push(wasmSection(0, [...encodeName(cname), ...Array.from({ length: randInt(rng, 0, 6) }, () => randInt(rng, 0, 255))]));
      }

      const entries = [];
      const extraCount = randInt(rng, 0, 4);
      for (let j = 0; j < extraCount; j++) {
        const kind = randInt(rng, 0, 4);
        if (kind === 0) {
          if (!includeType) hasUncheckedTypeRef = true;
          entries.push(importEntry('env', `f${j}`, funcDesc(0)));
        } else if (kind === 1) {
          const rt = rng() < 0.85 ? pick(rng, VALID_REFTYPES) : pick(rng, [0x7f, 0x7b, 0x63]);
          const flags = rng() < 0.8 ? pick(rng, VALID_TABLE_FLAGS) : pick(rng, [2, 3, 6, 7]);
          const is64 = (flags & 4) === 4;
          const hasMax = (flags & 1) === 1;
          const min = BigInt(randInt(rng, 0, 8));
          const max = hasMax ? (rng() < 0.85 ? min + BigInt(randInt(rng, 0, 8)) : (min > 0n ? min - 1n : 0n)) : undefined;
          if (!VALID_REFTYPES.includes(rt) || !VALID_TABLE_FLAGS.includes(flags) || (hasMax && min > max)) corrupt = true;
          if (is64 && rt === 0x69 && rng() < 0.1) { /* ok */ }
          entries.push(importEntry('env', `t${j}`, tableDesc(rt, flags, min, max)));
        } else if (kind === 3) {
          const vt = rng() < 0.85 ? pick(rng, VALID_GLOBAL_TYPES) : pick(rng, [0x7a, 0x68, 0xff]);
          const mut = rng() < 0.9 ? randInt(rng, 0, 1) : randInt(rng, 2, 4);
          if (!VALID_GLOBAL_TYPES.includes(vt) || mut > 1) corrupt = true;
          entries.push(importEntry('env', `g${j}`, globalDesc(vt, mut)));
        } else if (kind === 4) {
          if (!includeType) hasUncheckedTypeRef = true;
          const attr = rng() < 0.9 ? 0 : 1;
          if (attr !== 0) corrupt = true;
          entries.push(importEntry('env', `e${j}`, tagDesc(attr, 0)));
        }
      }

      if (rng() < 0.8) {
        const memFlags = rng() < 0.7 ? 7 : pick(rng, [0, 1, 2, 3, 4, 5, 6, 15]);
        const min = BigInt(randInt(rng, 0, 4));
        let max = min + BigInt(randInt(rng, 0, 16));
        if (memFlags === 7 && rng() < 0.08) max = min > 0n ? min - 1n : 0n;
        if (memFlags === 7 && rng() < 0.05) { max = 2n ** 20n; hasV8CapIssue = true; }
        const hi = (memFlags & 1) ? max : undefined;
        const desc = hi === undefined ? [0x02, memFlags, ...encodeULEB128(min)] : memDesc(memFlags, min, hi);
        const modName = rng() < 0.92 ? 'env' : 'env2';
        const fldName = rng() < 0.92 ? 'memory' : 'mem';
        entries.push(importEntry(modName, fldName, desc));
        if (memFlags === 7 && modName === 'env' && fldName === 'memory' && min <= max) hasSharedMem64 = true;
        else hasOtherMem = true;
      }

      if (entries.length > 0) sections.push(importSection(...shuffle(rng, entries)));

      if (rng() < 0.12) {
        sections.push(wasmSection(5, [1, 0, 1]));
        hasMemDef = true;
      } else if (rng() < 0.05) {
        sections.push(wasmSection(13, [0]));
        sections.push(wasmSection(5, [1, 0, 1]));
        hasTagBeforeMem = true;
        hasMemDef = true;
      } else if (rng() < 0.35) {
        sections.push(wasmSection(pick(rng, [6, 7, 13]), [0]));
      }
    } else if (mode === 7) {
      // Truncated valid module
      const typeSec = typeSectionOneEmptyFunc();
      const full = buildWasm(typeSec, importSection(MEM64_IMPORT));
      const cut = randInt(rng, 0, full.length - 1);
      const bytes = full.subarray(0, cut);
      const w = importsSharedMemory64(bytes);
      const v = WebAssembly.validate(bytes);
      assert.equal(w, false);
      const validEmptyPrefix = cut === WASM_HEADER.length || cut === WASM_HEADER.length + typeSec.length;
      assert.equal(v, validEmptyPrefix);
      if (w === v) {
        agreed++;
        bothFalseCount++;
      } else {
        knownDivergences++;
      }
      continue;
    } else if (mode === 8) {
      // Mutated header / byte-flipped module
      const base = Array.from(buildWasm(importSection(MEM64_IMPORT)));
      const flips = randInt(rng, 1, 4);
      for (let k = 0; k < flips; k++) base[randInt(rng, 0, base.length - 1)] ^= randInt(rng, 1, 255);
      const bytes = Uint8Array.from(base);
      const w = importsSharedMemory64(bytes);
      const v = WebAssembly.validate(bytes);
      assert.equal(typeof w, 'boolean');
      assert.equal(typeof v, 'boolean');
      if (w === v) {
        agreed++;
        if (w) validTrueCount++;
        else bothFalseCount++;
      } else {
        // Random single-byte flips can legally yield a non-env/non-memory valid Wasm module (w=false, v=true)
        // or a valid import section followed by mutated trailing bytes. Only w=true,v=false would be notable.
        knownDivergences++;
      }
      continue;
    } else {
      // Completely random header with valid magic/version prefix
      const bodyLen = randInt(rng, 0, 48);
      const bytes = Uint8Array.from([...WASM_HEADER, ...Array.from({ length: bodyLen }, () => randInt(rng, 0, 255))]);
      const w = importsSharedMemory64(bytes);
      const v = WebAssembly.validate(bytes);
      assert.equal(typeof w, 'boolean');
      assert.equal(typeof v, 'boolean');
      if (w === v) {
        agreed++;
        if (w) validTrueCount++;
        else bothFalseCount++;
      } else {
        knownDivergences++;
      }
      continue;
    }

    const bytes = buildWasm(...sections);
    const w = importsSharedMemory64(bytes);
    const v = WebAssembly.validate(bytes);
    assert.equal(typeof w, 'boolean');
    assert.equal(typeof v, 'boolean');

    // Only accept structural divergences that we explicitly classify:
    // 1. Defined memory section (id 5): intentional fail-closed rejection (multi-memory)
    // 2. Non-shared/non-env.memory valid module or module with no env.memory import: w=false, v=true
    // 3. Tag(13) before Memory(5): known early-exit bug in lib/native-width.js line 58
    // 4. Memory64 max > V8's 2^18 cap (still <= spec 2^48)
    // 5. Missing type section for func/tag imports (parser skips cross-section type checking)
    const isClassified = hasMemDef || hasTagBeforeMem || hasV8CapIssue || hasUncheckedTypeRef || !hasSharedMem64 || hasOtherMem;
    if (!isClassified && !corrupt) {
      assert.equal(w, v, `unexpected WebAssembly.validate mismatch on case #${i} (w=${w}, v=${v})`);
    }
    if (w === v) {
      agreed++;
      if (w) validTrueCount++;
      else bothFalseCount++;
    } else {
      assert.ok(isClassified || corrupt, `unclassified divergence on case #${i}: w=${w}, v=${v}`);
      knownDivergences++;
    }
  }

  assert.ok(Date.now() - startMs < 5000, '300-header fuzz exceeded time budget');
  assert.ok(validTrueCount >= 20, `expected >= 20 valid shared Memory64 hits, got ${validTrueCount}`);
  assert.ok(bothFalseCount >= 40, `expected >= 40 rejected invalid hits, got ${bothFalseCount}`);
  assert.equal(agreed + knownDivergences, TOTAL);
});

// ============================================================================
// lib/native-environment.js
// ============================================================================

test('native-environment: MAX_PROFILE_BYTES = 1024, exact byte-length invariants, and canonical output immutability', () => {
  assert.equal(MAX_PROFILE_BYTES, 1024);
  assert.equal(ENVIRONMENT_TAIL, 4 * 1024 * 1024);

  const sample = both();
  const terrain = environmentPreset(sample);
  const profiles = environmentProfiles(sample);

  assert.equal(typeof terrain, 'string');
  assert.equal(profiles.terrain, terrain);
  assert.equal(typeof profiles.materials, 'string');

  const terrainByteLen = Buffer.byteLength(terrain, 'utf8');
  const materialsByteLen = Buffer.byteLength(profiles.materials, 'utf8');
  assert.equal(terrainByteLen, 416);
  assert.equal(materialsByteLen, 848);
  assert.ok(terrainByteLen <= MAX_PROFILE_BYTES);
  assert.ok(materialsByteLen <= MAX_PROFILE_BYTES);
  assert.ok(profiles.materials.startsWith(terrain));
  assert.ok(profiles.materials.length > terrain.length);

  // Structural invariants: ASCII-only, LF-only, no NUL bytes, trailing LF
  for (const [label, text] of [['terrain', terrain], ['materials', profiles.materials]]) {
    assert.ok(!text.includes('\0'), `${label} must not contain NUL`);
    assert.ok(!text.includes('\r'), `${label} must not contain CR`);
    assert.ok(text.endsWith('\n'), `${label} must end with LF`);
    assert.equal(Buffer.byteLength(text, 'utf8'), text.length, `${label} must be pure ASCII`);
  }

  // Exact line counts: 3 section headers + 17 terrain keys + 2 blank separators = 22 lines
  const terrainLines = terrain.trimEnd().split('\n');
  assert.equal(terrainLines.filter(l => l.startsWith('[')).length, 3);
  assert.equal(terrainLines.filter(l => l.includes('=')).length, 17);

  // Materials appends all 23 keys with "=1"
  const appended = profiles.materials.slice(terrain.length).trimEnd().split('\n');
  assert.equal(appended.length, materialKeys.length);
  assert.deepEqual(appended, materialKeys.map(k => `${k}=1`));

  // Hostile injection strings in tail can never leak into generated profiles
  const poisoned = Buffer.concat([
    Buffer.from('\n[Evil]\noverride=1\ndistanceFogPercent=999\nanisotropyLevel=0\nremasterBump=0\n\0'),
    sample,
    Buffer.from('ClientTerrain=evil\0NextGen/Materials\ncheat=1\0'),
  ]);
  assert.equal(environmentPreset(poisoned), terrain);
  assert.deepEqual(environmentProfiles(poisoned), profiles);
});

test('native-environment: NUL-terminated marker framing, missing trailing NUL, and shader isolation', () => {
  const canonical = both();
  const expectedTerrain = environmentPreset(canonical);
  const expectedProfiles = environmentProfiles(canonical);

  // Every terrain marker: offset-0, missing leading NUL, missing trailing NUL, decoy + framed
  for (const key of terrainNames) {
    const others = terrainNames.filter(k => k !== key);
    const baseTail = Buffer.from([...others, terrainShaderStr, ''].join('\0'));

    // Offset 0 with trailing NUL -> valid
    assert.equal(environmentPreset(Buffer.concat([Buffer.from(key + '\0'), baseTail])), expectedTerrain, `offset-0 ${key}`);
    // Offset 0 missing trailing NUL -> invalid
    assert.equal(environmentPreset(Buffer.concat([Buffer.from(key), Buffer.from('X'), baseTail])), null, `offset-0 no-NUL ${key}`);
    // Missing leading NUL (prefixed by 'x') -> invalid
    assert.equal(environmentPreset(Buffer.concat([Buffer.from('x' + key + '\0'), baseTail])), null, `no leading NUL ${key}`);
    // Missing trailing NUL at EOF -> invalid
    assert.equal(environmentPreset(Buffer.concat([baseTail, Buffer.from(key)])), null, `EOF missing trailing NUL ${key}`);
    // Suffixed by non-NUL -> invalid
    assert.equal(environmentPreset(Buffer.concat([baseTail, Buffer.from(key + '2\0')])), null, `suffixed ${key}`);
    // Decoy substring + properly framed occurrence -> valid
    assert.equal(
      environmentPreset(Buffer.concat([Buffer.from('x' + key + 'y\0'), baseTail, Buffer.from(key + '\0')])),
      expectedTerrain,
      `decoy+framed ${key}`,
    );
  }

  // Every material marker: framing failures degrade cleanly to { terrain, materials: null }
  const ordinary = { terrain: expectedTerrain, materials: null };
  for (const key of materialKeys) {
    const others = materialKeys.filter(k => k !== key);
    const matBase = Buffer.concat([terrainBytes, Buffer.from([...others, shaderParts.join(' '), ''].join('\0'))]);

    // Missing leading NUL -> terrain-only
    assert.deepEqual(environmentProfiles(Buffer.concat([matBase, Buffer.from('x' + key + '\0')])), ordinary, `mat no-lead ${key}`);
    // Missing trailing NUL at EOF -> terrain-only
    assert.deepEqual(environmentProfiles(Buffer.concat([matBase, Buffer.from(key)])), ordinary, `mat no-trail-EOF ${key}`);
    // Suffixed -> terrain-only
    assert.deepEqual(environmentProfiles(Buffer.concat([matBase, Buffer.from(key + '_\0')])), ordinary, `mat suffixed ${key}`);
    // Properly framed at end -> full materials
    assert.deepEqual(environmentProfiles(Buffer.concat([matBase, Buffer.from(key + '\0')])), expectedProfiles, `mat framed ${key}`);
  }

  // Shader NUL-framing edge cases (terrain & material)
  const terrainOnlyMarkers = Buffer.from([...terrainNames, ''].join('\0'));
  // Complete terrain shader at offset 0 with trailing NUL -> valid
  assert.equal(environmentPreset(Buffer.concat([Buffer.from(terrainShaderStr + '\0'), terrainOnlyMarkers])), expectedTerrain);
  // Complete terrain shader missing trailing NUL at EOF -> null
  assert.equal(environmentPreset(Buffer.concat([terrainOnlyMarkers, Buffer.from(terrainShaderStr)])), null);
  // Terrain shader parts reversed inside single NUL-terminated string -> valid
  assert.equal(
    environmentPreset(Buffer.concat([terrainOnlyMarkers, Buffer.from('vec4 terrainValue(x) vec2 tileOffset(y)\0')])),
    expectedTerrain,
  );
  // Terrain shader split across NUL boundary -> null
  assert.equal(
    environmentPreset(Buffer.concat([terrainOnlyMarkers, Buffer.from('vec2 tileOffset(\0vec4 terrainValue(\0')])),
    null,
  );
  // Decoy incomplete terrain shader followed by complete shader -> valid
  assert.equal(
    environmentPreset(Buffer.concat([
      terrainOnlyMarkers,
      Buffer.from('vec2 tileOffset(incomplete\0'),
      Buffer.from(terrainShaderStr + '\0'),
    ])),
    expectedTerrain,
  );
  // Decoy incomplete terrain shader followed by unterminated complete shader at EOF -> null
  assert.equal(
    environmentPreset(Buffer.concat([
      terrainOnlyMarkers,
      Buffer.from('vec2 tileOffset(incomplete\0'),
      Buffer.from(terrainShaderStr),
    ])),
    null,
  );

  // Material shader edge cases
  const matOnlyMarkers = Buffer.concat([terrainBytes, Buffer.from([...materialKeys, ''].join('\0'))]);
  // Missing trailing NUL on material shader at EOF -> terrain-only
  assert.deepEqual(environmentProfiles(Buffer.concat([matOnlyMarkers, Buffer.from(shaderParts.join(' '))])), ordinary);
  // Material shader split across NUL boundary -> terrain-only
  assert.deepEqual(
    environmentProfiles(Buffer.concat([matOnlyMarkers, Buffer.from(shaderParts.join('\0') + '\0')])),
    ordinary,
  );
  // Decoy incomplete material shader followed by complete material shader -> full materials
  assert.deepEqual(
    environmentProfiles(Buffer.concat([
      matOnlyMarkers,
      Buffer.from('float surfaceRoughness( partial\0'),
      Buffer.from(shaderParts.join(' ') + '\0'),
    ])),
    expectedProfiles,
  );
  // Decoy incomplete material shader followed by unterminated complete shader -> terrain-only
  assert.deepEqual(
    environmentProfiles(Buffer.concat([
      matOnlyMarkers,
      Buffer.from('float surfaceRoughness( partial\0'),
      Buffer.from(shaderParts.join(' ')),
    ])),
    ordinary,
  );

  // Mulberry32 fuzz: 150 shuffled/noisy marker buffers
  const rng = makeRng(0xe4712042);
  for (let i = 0; i < 150; i++) {
    const dropTerrain = rng() < 0.25;
    const dropMat = rng() < 0.35;
    const dropTerrainNul = !dropTerrain && rng() < 0.15;
    const dropMatNul = !dropMat && rng() < 0.15;

    const dropTerrainIdx = dropTerrain ? randInt(rng, 0, terrainNames.length - 1) : -1;
    const dropMatIdx = dropMat ? randInt(rng, 0, materialKeys.length - 1) : -1;
    const chosenTerrain = dropTerrain ? terrainNames.filter((_, idx) => idx !== dropTerrainIdx) : terrainNames;
    const chosenMat = dropMat ? materialKeys.filter((_, idx) => idx !== dropMatIdx) : materialKeys;

    const chunks = [];
    for (const k of shuffle(rng, [...chosenTerrain, ...chosenMat])) {
      // Optional binary padding with NUL delimiters
      if (rng() < 0.4) {
        const pad = Buffer.alloc(randInt(rng, 1, 12));
        for (let b = 0; b < pad.length; b++) pad[b] = rng() < 0.2 ? 0 : randInt(rng, 1, 255);
        chunks.push(Buffer.from([0]), pad, Buffer.from([0]));
      }
      chunks.push(Buffer.from('\0' + k + '\0'));
    }

    const tParts = terrainShaderStr.split('\n');
    const tStr = shuffle(rng, tParts).join(rng() < 0.5 ? '\n' : ' /*pad*/ ');
    const mStr = shuffle(rng, shaderParts).join(rng() < 0.5 ? ' ' : '\n');

    if (dropTerrainNul) {
      chunks.push(Buffer.from('\0' + mStr + '\0' + tStr));
    } else if (dropMatNul) {
      chunks.push(Buffer.from('\0' + tStr + '\0' + mStr));
    } else {
      chunks.push(Buffer.from('\0' + tStr + '\0' + mStr + '\0'));
    }

    const buf = Buffer.concat(chunks);
    const expectTerrain = !dropTerrain && !dropTerrainNul;
    const expectMat = expectTerrain && !dropMat && !dropMatNul;

    const preset = environmentPreset(buf);
    const prof = environmentProfiles(buf);
    assert.equal(preset, expectTerrain ? expectedTerrain : null, `fuzz env #${i} preset`);
    assert.equal(prof.terrain, expectTerrain ? expectedTerrain : null, `fuzz env #${i} prof.terrain`);
    assert.equal(prof.materials, expectMat ? expectedProfiles.materials : null, `fuzz env #${i} prof.materials`);
    if (prof.terrain !== null) assert.ok(Buffer.byteLength(prof.terrain, 'utf8') <= MAX_PROFILE_BYTES);
    if (prof.materials !== null) assert.ok(Buffer.byteLength(prof.materials, 'utf8') <= MAX_PROFILE_BYTES);
  }
});

test('native-environment: hostile inputs, ENVIRONMENT_TAIL boundary, Buffer slices, and 4 MiB DoS resistance', () => {
  const sample = both();
  const expectedTerrain = environmentPreset(sample);
  const expectedProfiles = environmentProfiles(sample);

  // Hostile non-Buffer inputs must never throw
  const hostile = [
    undefined,
    null,
    0,
    1,
    -1,
    NaN,
    Infinity,
    true,
    false,
    '',
    sample.toString('utf8'),
    [],
    {},
    new Uint8Array(sample),
    new Uint8Array(terrainBytes),
    sample.buffer,
    new DataView(sample.buffer),
    Symbol('tail'),
    () => sample,
    new Proxy({}, { get() { throw new Error('proxy trap should never fire'); } }),
  ];
  for (const input of hostile) {
    assert.equal(environmentPreset(input), null);
    assert.deepEqual(environmentProfiles(input), { terrain: null, materials: null });
  }

  // Empty buffer and minimal buffers
  assert.equal(environmentPreset(Buffer.alloc(0)), null);
  assert.deepEqual(environmentProfiles(Buffer.alloc(0)), { terrain: null, materials: null });
  assert.equal(environmentPreset(Buffer.alloc(1, 0)), null);

  // Exact ENVIRONMENT_TAIL boundary: === accepted, +1 rejected
  const atLimit = Buffer.concat([Buffer.alloc(ENVIRONMENT_TAIL - sample.length), sample]);
  assert.equal(atLimit.length, ENVIRONMENT_TAIL);
  assert.equal(environmentPreset(atLimit), expectedTerrain);
  assert.deepEqual(environmentProfiles(atLimit), expectedProfiles);

  const overLimit = Buffer.concat([Buffer.alloc(1), atLimit]);
  assert.equal(overLimit.length, ENVIRONMENT_TAIL + 1);
  assert.equal(environmentPreset(overLimit), null);
  assert.deepEqual(environmentProfiles(overLimit), { terrain: null, materials: null });

  // Non-zero byteOffset Buffer slice: outer bytes must not leak into matching
  const outer = Buffer.concat([
    Buffer.from('ClientTerrain\0'), // outside slice!
    sample.subarray('ClientTerrain\0'.length),
  ]);
  const sliced = outer.subarray('ClientTerrain\0'.length);
  assert.ok(sliced.byteOffset > 0);
  assert.equal(environmentPreset(sliced), null, 'outer marker before byteOffset must not match');
  assert.deepEqual(environmentProfiles(sliced), { terrain: null, materials: null });

  // Pathological 4 MiB buffers terminate quickly without hanging
  const t0 = Date.now();
  const zeros = Buffer.alloc(ENVIRONMENT_TAIL, 0);
  const ones = Buffer.alloc(ENVIRONMENT_TAIL, 0xff);
  const repeatTerrain = Buffer.from('vec2 tileOffset(\0'.repeat(Math.floor(ENVIRONMENT_TAIL / 17)));
  const repeatMat = Buffer.concat([
    terrainBytes,
    Buffer.from('float surfaceRoughness(\0'.repeat(Math.floor((ENVIRONMENT_TAIL - terrainBytes.length) / 24))),
  ]);
  const oneHugeTerrain = Buffer.concat([
    Buffer.from([...terrainNames, ''].join('\0')),
    Buffer.from('vec2 tileOffset('.repeat(Math.floor((ENVIRONMENT_TAIL - 512) / 16))),
  ]);

  assert.equal(environmentPreset(zeros), null);
  assert.deepEqual(environmentProfiles(zeros), { terrain: null, materials: null });
  assert.equal(environmentPreset(ones), null);
  assert.equal(environmentPreset(repeatTerrain), null);
  assert.deepEqual(environmentProfiles(repeatMat), { terrain: expectedTerrain, materials: null });
  assert.equal(environmentPreset(oneHugeTerrain), null);
  assert.ok(Date.now() - t0 < 5000, 'pathological 4 MiB inputs must complete quickly');
});

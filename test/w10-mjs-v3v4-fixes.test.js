import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RENDER_GRAPH_V3,
  validateGraphV3,
} from '../public/native/render-graph-v3.mjs';
import {
  RENDER_GRAPH_V4,
  validateGraphV4,
} from '../public/native/render-graph-v4.mjs';
import {
  validateSidecar,
  createPbrProfileResolver,
} from '../public/native/pbr-profile.mjs';
import {
  CULL_OUTSIDE,
  CULL_INSIDE,
  mat4Create,
  mat4Multiply,
  mat4PerspectiveGL,
  mat4LookAtRH,
  extractFrustumPlanes,
  testSphereFrustum,
  testAabbFrustum,
  testPointFrustum,
  HiZPyramid,
  projectAabbToScreenRect,
  testAabbHiZ,
  makeSortKey,
  decodeSortKey,
  packSortKeysBigUint64,
  cullSceneBatch,
} from '../public/native/frustum-hiz-cull.mjs';

function makeHostileToStringTag() {
  const obj = {
    toString() {
      throw new Error('toString boom');
    },
    valueOf() {
      throw new Error('valueOf boom');
    },
  };
  Object.defineProperty(obj, Symbol.toStringTag, {
    get() {
      throw new Error('toStringTag boom');
    },
  });
  return obj;
}

function makeRevokedProxy() {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
}

function cloneGraph(graph) {
  return {
    hardwareLimits: { ...graph.hardwareLimits },
    textureUnits: graph.textureUnits.map((t) => ({ ...t, samplerTypes: [...t.samplerTypes] })),
    uboBindings: graph.uboBindings.map((u) => ({
      ...u,
      passes: Array.isArray(u.passes) ? [...u.passes] : u.passes,
    })),
    passes: graph.passes.map((p) => ({
      ...p,
      dependsOn: Array.isArray(p.dependsOn) ? [...p.dependsOn] : p.dependsOn,
      inputs: p.inputs ? { ...p.inputs } : undefined,
      textures: Array.isArray(p.textures) ? p.textures.map((t) => (t && typeof t === 'object' ? { ...t } : t)) : p.textures,
      samplers: Array.isArray(p.samplers) ? p.samplers.map((s) => (s && typeof s === 'object' ? { ...s } : s)) : p.samplers,
      ubos: Array.isArray(p.ubos) ? [...p.ubos] : p.ubos,
      uboBlocks: Array.isArray(p.uboBlocks) ? [...p.uboBlocks] : p.uboBlocks,
    })),
    vramBudgets: Object.fromEntries(
      Object.entries(graph.vramBudgets).map(([k, v]) => [
        k,
        { ...v, targets: v.targets.map((t) => ({ ...t })) },
      ]),
    ),
  };
}

function makeCamera() {
  const proj = mat4Create();
  const view = mat4Create();
  const viewProj = mat4Create();
  mat4PerspectiveGL(proj, Math.PI / 3, 16 / 9, 0.5, 500);
  mat4LookAtRH(view, [0, 0, 0], [0, 0, -1], [0, 1, 0]);
  mat4Multiply(viewProj, proj, view);
  return {
    pos: [0, 0, 0],
    near: 0.5,
    far: 500,
    viewProj,
    projection: { viewportHeightPx: 1080, fovYRadians: Math.PI / 3 },
  };
}

const BASE_PBR_FAMILIES = Object.freeze({
  default_dielectric: Object.freeze({
    id: 0,
    display_name: 'default_dielectric',
    roughness: 0.65,
    metallic: 0.0,
    F0: 0.04,
    F0_from_albedo: false,
    alphaCutout: false,
    blendModeHint: 'opaque',
    sss_radius_rgb: Object.freeze([0, 0, 0]),
  }),
  metal: Object.freeze({
    id: 1,
    display_name: 'metal',
    roughness: 0.25,
    metallic: 1.0,
    F0: 0.04,
    F0_from_albedo: true,
    alphaCutout: false,
    blendModeHint: 'opaque',
    sss_radius_rgb: Object.freeze([0, 0, 0]),
  }),
});

// ---------------------------------------------------------------------------
// render-graph-v3 & render-graph-v4
// ---------------------------------------------------------------------------

for (const [label, builtin, validate] of [
  ['v3', RENDER_GRAPH_V3, validateGraphV3],
  ['v4', RENDER_GRAPH_V4, validateGraphV4],
]) {
  test(`render-graph-${label}: locked default validation invariants`, () => {
    const res = validate();
    assert.equal(res.ok, true);
    assert.equal(res.errors.length, 0);
    if (label === 'v3') {
      assert.equal(res.warnings.length, 1);
      assert.equal(res.warnings[0].passId, 'P06_Clouds_NightSky');
    } else {
      assert.equal(res.warnings.length, 0);
    }
  });

  test(`render-graph-${label}: safeStr handles hostile Symbol.toStringTag and revoked Proxy`, () => {
    for (const hostile of [makeHostileToStringTag(), makeRevokedProxy()]) {
      const g = cloneGraph(builtin);
      g.hardwareLimits.maxTextureImageUnitsGuaranteed = hostile;
      g.uboBindings[0].layout = hostile;
      g.passes[0].order = hostile;
      g.passes[0].dependsOn = [hostile];
      const res = validate(g);
      assert.equal(res.ok, false);
      assert.ok(res.errors.some((e) => e.message.includes('[unprintable]')));
    }
  });

  test(`render-graph-${label}: huge sparse arrays (1e7 / 2**32-1) fail fast without OOM/hang`, () => {
    for (const bigLen of [1e7, 0xffffffff]) {
      const huge = new Array(bigLen);
      const t0 = performance.now();
      const rBare = validate(huge);
      assert.equal(rBare.ok, false);
      assert.ok(rBare.errors.some((e) => e.code === 'list-length-exceeded' && e.field === 'passes'));
      assert.ok(performance.now() - t0 < 200);

      const gTex = cloneGraph(builtin);
      gTex.textureUnits = huge;
      assert.ok(validate(gTex).errors.some((e) => e.code === 'list-length-exceeded' && e.field === 'textureUnits'));

      const gUbo = cloneGraph(builtin);
      gUbo.uboBindings = huge;
      assert.ok(validate(gUbo).errors.some((e) => e.code === 'list-length-exceeded' && e.field === 'uboBindings'));

      const gPass = cloneGraph(builtin);
      gPass.passes = huge;
      assert.ok(validate(gPass).errors.some((e) => e.code === 'list-length-exceeded' && e.field === 'passes'));

      const gNested = cloneGraph(builtin);
      gNested.passes[0].dependsOn = huge;
      gNested.passes[0].textures = huge;
      gNested.passes[0].samplers = huge;
      gNested.passes[0].ubos = huge;
      gNested.textureUnits[0].samplerTypes = huge;
      gNested.vramBudgets['1080p'].targets = huge;
      const sdIdx = gNested.uboBindings.findIndex((u) => u.aliasingMode === 'stage_disjoint');
      assert.ok(sdIdx >= 0);
      gNested.uboBindings[sdIdx].passes = huge;

      const t1 = performance.now();
      const rNested = validate(gNested);
      assert.equal(rNested.ok, false);
      assert.ok(performance.now() - t1 < 200);
      for (const field of ['dependsOn', 'textures', 'samplers', 'ubos', 'targets']) {
        assert.ok(
          rNested.errors.some((e) => e.code === 'list-length-exceeded' && e.field === field),
          `${label} missing list-length-exceeded for ${field} (len=${bigLen})`,
        );
      }
      assert.ok(rNested.errors.some((e) => e.code === 'texture-unit-invalid-sampler-types'));
      assert.ok(rNested.errors.some((e) => e.code === 'ubo-stage-disjoint-invalid-passes'));
    }

    // Small sparse arrays still report errors per hole.
    const gSmall = cloneGraph(builtin);
    gSmall.passes[0].dependsOn = new Array(2);
    gSmall.vramBudgets['1080p'].targets = new Array(2);
    const rSmall = validate(gSmall);
    assert.equal(rSmall.errors.filter((e) => e.code === 'missing-dependency').length, 2);
    assert.equal(rSmall.errors.filter((e) => e.code === 'invalid-vram-target').length, 2);
  });

  test(`render-graph-${label}: pickField and options read each own getter exactly once`, () => {
    const counts = { canonical: 0, checkOrder: 0, strictReserved: 0, validateVram: 0 };
    const g = cloneGraph(builtin);
    Object.defineProperty(g.textureUnits[0], 'canonicalResource', {
      enumerable: true,
      get() {
        counts.canonical += 1;
        return builtin.textureUnits[0].canonicalResource;
      },
    });
    const opts = {};
    Object.defineProperty(opts, 'checkOrder', {
      enumerable: true,
      get() {
        counts.checkOrder += 1;
        return true;
      },
    });
    Object.defineProperty(opts, 'strictReservedUbos', {
      enumerable: true,
      get() {
        counts.strictReserved += 1;
        return false;
      },
    });
    Object.defineProperty(opts, 'validateVram', {
      enumerable: true,
      get() {
        counts.validateVram += 1;
        return true;
      },
    });

    const res = validate(g, opts);
    assert.equal(res.ok, true);
    assert.deepEqual(counts, { canonical: 1, checkOrder: 1, strictReserved: 1, validateVram: 1 });
  });

  test(`render-graph-${label}: -0 normalized to +0 and huge input key does not become Infinity`, () => {
    const g = cloneGraph(builtin);
    g.textureUnits[0].unit = -0;
    g.textureUnits[0].canonicalResource = '';
    g.uboBindings[0].binding = -0;
    g.uboBindings[0].layout = 'std430';
    g.passes[0].order = -0;
    g.passes[1].order = -0;
    g.passes[1].dependsOn = [g.passes[0].id];
    const hugeKey = '9'.repeat(400);
    g.passes[0].inputs = { [hugeKey]: 'res_huge' };
    g.passes[0].textures = [{ unit: -0, resource: 'res_0', samplerType: 'samplerBad' }];
    g.passes[0].ubos = [{ binding: -0, blockName: 'WrongBlock' }];

    const res = validate(g);
    assert.equal(res.ok, false);

    const texErr = res.errors.find((e) => e.code === 'texture-unit-invalid-resource');
    assert.ok(texErr && Object.is(texErr.unit, 0));

    const uboErr = res.errors.find((e) => e.code === 'ubo-invalid-layout');
    assert.ok(uboErr && Object.is(uboErr.binding, 0));

    const ordErr = res.errors.find((e) => e.code === 'dependency-order-violation');
    assert.ok(ordErr && Object.is(ordErr.order, 0) && Object.is(ordErr.dependencyOrder, 0));

    const hugeErr = res.errors.find((e) => e.code === 'texture-unit-out-of-range' && e.source === 'inputs');
    assert.ok(hugeErr);
    assert.equal(hugeErr.unit, hugeKey);
    assert.notEqual(hugeErr.unit, Infinity);

    const sampErr = res.errors.find((e) => e.code === 'sampler-type-conflict');
    assert.ok(sampErr && Object.is(sampErr.unit, 0));

    const blockErr = res.errors.find((e) => e.code === 'ubo-block-mismatch');
    assert.ok(blockErr && Object.is(blockErr.binding, 0));
  });

  test(`render-graph-${label}: unknown VRAM target name getter read once and revoked Proxy never throws`, () => {
    const g = cloneGraph(builtin);
    let nameReads = 0;
    const t0 = { bytes: 0, tier: 'mystery_tier' };
    Object.defineProperty(t0, 'name', {
      enumerable: true,
      get() {
        nameReads += 1;
        return 'custom_rt';
      },
    });
    g.vramBudgets['1080p'].targets.push(t0);
    const res = validate(g);
    assert.equal(nameReads, 1);
    const warn = res.warnings.find((w) => w.code === 'unknown-vram-tier' && w.target === 'custom_rt');
    assert.ok(warn);

    const revoked = makeRevokedProxy();
    assert.doesNotThrow(() => validate(revoked));
    assert.equal(validate(revoked).ok, false);
    assert.doesNotThrow(() => validate(cloneGraph(builtin), revoked));
    const throwingProto = new Proxy({}, {
      getPrototypeOf() {
        throw new Error('proto boom');
      },
    });
    assert.doesNotThrow(() => validate(throwingProto));
    assert.equal(validate(throwingProto).ok, false);
  });
}

// ---------------------------------------------------------------------------
// pbr-profile
// ---------------------------------------------------------------------------

test('pbr-profile: rejects single optional quantifier in repeated group, non-dot wildcard pairs, and backreferences', () => {
  const rejected = [
    '(a?a)+$',
    '(a{0,1}a)+$',
    '^(?:a?a)+b$',
    '^(a?)+b$',
    '^[\\s\\S]*[\\S\\s]*b$',
    '^[\\d\\D]+[\\D\\d]+b$',
    '^[\\w\\W]*a+$',
    '^.+[\\s\\S]+$',
    '^(.+)\\1$',
    '^(a)\\1$',
    '^(a)(b)\\2\\1$',
    '^(?<g>a+)\\k<g>$',
    '^(?<x>a)\\k<x>$',
    '^(a)+(a)+(a)+$',
    '^(a)+(a)+$',
    '^a+(a)+$',
    '^(a)+a+$',
    '^([a-z])+([a-z])+$',
    '^(?:ab)+(?:ab)+$',
  ];
  for (const regex of rejected) {
    const v = validateSidecar({
      families: BASE_PBR_FAMILIES,
      pattern_rules: [{ priority: 0, family: 'metal', regex }],
    });
    assert.equal(v.ok, false, `validateSidecar should reject ${regex}`);
    const r = createPbrProfileResolver({
      families: BASE_PBR_FAMILIES,
      pattern_rules: [{ priority: 0, family: 'metal', regex }],
    });
    assert.ok(r.compileErrors.length > 0, `createPbrProfileResolver should reject ${regex}`);
  }

  // Escaped digits or \k<...> inside a character class, escaped backslash, and separated repeated groups are allowed.
  const charClass = validateSidecar({
    families: BASE_PBR_FAMILIES,
    pattern_rules: [
      { priority: 0, family: 'metal', regex: '^[\\1a-z]+$' },
      { priority: 1, family: 'metal', regex: '^[\\k<x>a-z]+$' },
      { priority: 2, family: 'metal', regex: '^\\\\k<x>$' },
      { priority: 3, family: 'metal', regex: '^(a)+_(b)+$' },
      { priority: 4, family: 'metal', regex: '^a+b(c)+$' },
      { priority: 5, family: 'metal', regex: '^([a-z])+\\.[a-z]+$' },
    ],
  });
  assert.equal(charClass.ok, true);

  // Revoked Proxy and throwing getPrototypeOf Proxy never throw across pbr-profile entrypoints.
  const revoked = makeRevokedProxy();
  const throwingProto = new Proxy({}, {
    getPrototypeOf() {
      throw new Error('proto boom');
    },
  });
  for (const hostile of [revoked, throwingProto]) {
    assert.doesNotThrow(() => validateSidecar(hostile));
    assert.doesNotThrow(() => createPbrProfileResolver(hostile));
    const safeR = createPbrProfileResolver({ families: BASE_PBR_FAMILIES });
    assert.doesNotThrow(() => safeR.resolve('test_wall', hostile));
  }
});

test('pbr-profile: caps huge sparse rule arrays and iterates own index keys for shaderTags', () => {
  const hugeRules = new Array(1e7);
  const t0 = performance.now();
  const v = validateSidecar({
    families: BASE_PBR_FAMILIES,
    pattern_rules: hugeRules,
  });
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes('maximum count')));
  assert.ok(performance.now() - t0 < 100);

  const hugePixel = new Array(1e7);
  const r = createPbrProfileResolver({
    families: BASE_PBR_FAMILIES,
    pattern_rules: hugeRules,
    pixel_program_rules: hugePixel,
    swg_shader_tag_hints: {
      EMIS: { emissiveScale: 2.0 },
      DIRT: { roughness_delta: 0.1 },
    },
  });
  assert.ok(r.compileErrors.some((e) => e.includes('pattern_rules exceeds maximum count')));
  assert.ok(r.compileErrors.some((e) => e.includes('pixel_program_rules exceeds maximum count')));

  // Huge fast-holey and dict-backed sparse shaderTags (> MAX_RULE_COUNT) fail fast without scanning holes.
  for (const bigLen of [1e7, 2e7, 3e7, 0xffffffff]) {
    const sparseTags = new Array(bigLen);
    sparseTags[1_000_000] = 'EMIS';
    sparseTags.extra = 'DIRT';
    const t1 = performance.now();
    const resolved = r.resolve('test_wall', { shaderTags: sparseTags });
    assert.ok(performance.now() - t1 < 25, `sparseTags len=${bigLen} took too long`);
    assert.deepEqual(resolved.appliedTags, []);
    assert.equal(resolved.emissiveScale, 0);
  }

  // Sparse shaderTags within MAX_RULE_COUNT still honor own index keys and ignore holes / non-index keys.
  const smallSparseTags = new Array(100);
  smallSparseTags[42] = 'EMIS';
  smallSparseTags.extra = 'DIRT';
  const resolvedSmall = r.resolve('test_wall', { shaderTags: smallSparseTags });
  assert.deepEqual(resolvedSmall.appliedTags, ['EMIS']);
  assert.equal(resolvedSmall.emissiveScale, 2.0);

  // Small sparse pattern_rules still reports missing regex per hole.
  const vSmall = validateSidecar({
    families: BASE_PBR_FAMILIES,
    pattern_rules: new Array(2),
  });
  assert.equal(vSmall.errors.filter((e) => e.includes('missing regex string')).length, 2);
});

test('pbr-profile: reads fields once via ownProp across clone, merge, validate, and compile', () => {
  const counts = {};
  const track = (obj, key, value) => {
    counts[key] = 0;
    Object.defineProperty(obj, key, {
      enumerable: true,
      get() {
        counts[key] += 1;
        return value;
      },
    });
  };

  const fam = { id: 0, roughness: 0.5, metallic: 0.0, F0: 0.04 };
  track(fam, 'display_name', 'custom');
  track(fam, 'F0_from_albedo', false);
  track(fam, 'specMapInvertToRoughness', true);
  track(fam, 'alphaCutout', false);
  track(fam, 'blendModeHint', 'opaque');

  const ovr = { family: 'custom' };
  track(ovr, 'ovr_F0_from_albedo', true);
  const ovrCounts = { alphaCutout: 0, blendModeHint: 0, sss: 0 };
  Object.defineProperty(ovr, 'alphaCutout', {
    enumerable: true,
    get() {
      ovrCounts.alphaCutout += 1;
      return true;
    },
  });
  Object.defineProperty(ovr, 'blendModeHint', {
    enumerable: true,
    get() {
      ovrCounts.blendModeHint += 1;
      return 'cutout';
    },
  });
  Object.defineProperty(ovr, 'sss_radius_rgb', {
    enumerable: true,
    get() {
      ovrCounts.sss += 1;
      return [0.1, 0.2, 0.3];
    },
  });

  const sidecar = {
    families: { custom: fam },
    curated_overrides: { my_hair: ovr },
    pixel_program_rules: [],
    pattern_rules: [],
  };

  const vCounts = { roughness: 0, metallic: 0, blendModeHint: 0 };
  const vFam = { id: 1 };
  Object.defineProperty(vFam, 'roughness', { enumerable: true, get() { vCounts.roughness += 1; return 0.5; } });
  Object.defineProperty(vFam, 'metallic', { enumerable: true, get() { vCounts.metallic += 1; return 0.2; } });
  Object.defineProperty(vFam, 'blendModeHint', { enumerable: true, get() { vCounts.blendModeHint += 1; return 'opaque'; } });
  assert.equal(validateSidecar({ families: { v: vFam } }).ok, true);
  assert.deepEqual(vCounts, { roughness: 1, metallic: 1, blendModeHint: 1 });

  const resolver = createPbrProfileResolver(sidecar);
  assert.equal(resolver.compileErrors.length, 0);
  // Each getter read once by snapshotShallowObject.
  assert.equal(counts.display_name, 1);
  assert.equal(counts.F0_from_albedo, 1);
  assert.equal(counts.specMapInvertToRoughness, 1);
  assert.equal(counts.alphaCutout, 1);
  assert.equal(counts.blendModeHint, 1);
  assert.deepEqual(ovrCounts, { alphaCutout: 1, blendModeHint: 1, sss: 1 });

  const pxCounts = { contains: 0 };
  const pxRule = {};
  Object.defineProperty(pxRule, 'contains', { enumerable: true, get() { pxCounts.contains += 1; return 'emis'; } });
  const patCounts = { regex: 0, family: 0 };
  const patRule = {};
  Object.defineProperty(patRule, 'regex', { enumerable: true, get() { patCounts.regex += 1; return '^rock$'; } });
  Object.defineProperty(patRule, 'family', { enumerable: true, get() { patCounts.family += 1; return 'metal'; } });
  const r2 = createPbrProfileResolver({
    families: BASE_PBR_FAMILIES,
    pixel_program_rules: [pxRule],
    pattern_rules: [patRule],
  });
  assert.equal(r2.compileErrors.length, 0);
  assert.equal(pxCounts.contains, 1);
  assert.deepEqual(patCounts, { regex: 1, family: 1 });
});

// ---------------------------------------------------------------------------
// frustum-hiz-cull
// ---------------------------------------------------------------------------

test('frustum-hiz-cull: ownProp ignores Object.prototype pollution across options/params', () => {
  const cam = makeCamera();
  const hiz = new HiZPyramid(4, 4);
  const protoKeys = {
    ndcDepthMode: 'invalid-proto-mode',
    reversedZ: true,
    maxLevels: 2,
    depthBias: 999,
    renderPass: 7,
    blendMode: 3,
    defaultMaxDistance: 0.001,
  };
  for (const [k, v] of Object.entries(protoKeys)) {
    Object.prototype[k] = v;
  }
  try {
    assert.doesNotThrow(() => extractFrustumPlanes(cam.viewProj, {}));
    const h2 = new HiZPyramid(4, 4, null, {});
    assert.equal(h2.reversedZ, false);
    assert.equal(h2.levelCount, 3);
    assert.doesNotThrow(() => projectAabbToScreenRect(cam.viewProj, -1, -1, -10, 1, 1, -8, {}));
    const hizRes = testAabbHiZ(hiz, cam.viewProj, -1, -1, -10, 1, 1, -8, {});
    assert.equal(hizRes.occluded, false);
    const decoded = decodeSortKey(makeSortKey({}));
    assert.equal(decoded.renderPass, 2);
    assert.equal(decoded.blendMode, 0);
    const batch = cullSceneBatch([{ id: 'box', cx: 0, cy: 0, cz: -10, radius: 1 }], cam, null, {});
    assert.equal(batch.visible.length, 1);
  } finally {
    for (const k of Object.keys(protoKeys)) {
      delete Object.prototype[k];
    }
  }
});

test('frustum-hiz-cull: error interpolation safely throws RangeError on Symbol and revoked Proxy', () => {
  const cam = makeCamera();
  const hostile = [Symbol('bad'), makeRevokedProxy()];
  for (const bad of hostile) {
    assert.throws(() => extractFrustumPlanes(cam.viewProj, { ndcDepthMode: bad }), RangeError);
    assert.throws(() => projectAabbToScreenRect(cam.viewProj, -1, -1, -10, 1, 1, -8, { ndcDepthMode: bad }), RangeError);
    assert.throws(() => new HiZPyramid(bad, 4), RangeError);
    assert.throws(() => new HiZPyramid(4, bad), RangeError);
    assert.throws(() => new HiZPyramid(2, 2, { length: bad }), RangeError);
  }
});

test('frustum-hiz-cull: HiZPyramid enforces max dimension and pixel caps', () => {
  assert.throws(() => new HiZPyramid(1e7, 1e7), RangeError);
  assert.throws(() => new HiZPyramid(16385, 1), RangeError);
  assert.throws(() => new HiZPyramid(1, 16385), RangeError);
  assert.throws(() => new HiZPyramid(16384, 16384), RangeError);
});

test('frustum-hiz-cull: packSortKeysBigUint64 & cullSceneBatch guard sparse holes and huge lengths', () => {
  const cam = makeCamera();
  const sentinel = { id: 'polluted', cx: 0, cy: 0, cz: -10, radius: 1, sortKey: 42n };
  Object.prototype[0] = sentinel;
  try {
    const sparseBatches = new Array(1);
    assert.throws(() => packSortKeysBigUint64(sparseBatches), TypeError);

    const sparseObjects = new Array(1);
    const res = cullSceneBatch(sparseObjects, cam);
    assert.equal(res.visible.length, 0);
  } finally {
    delete Object.prototype[0];
  }

  assert.throws(() => packSortKeysBigUint64(new Array(1e7)), RangeError);
  assert.throws(() => cullSceneBatch(new Array(1e7), cam), RangeError);
});

test('frustum-hiz-cull: NaN and negative epsilon handled conservatively', () => {
  const cam = makeCamera();
  const planes = extractFrustumPlanes(cam.viewProj);

  // Outside object with NaN epsilon must NOT return CULL_INSIDE / true.
  assert.equal(testSphereFrustum(planes, 1000, 0, -10, 1, NaN), CULL_OUTSIDE);
  assert.equal(testAabbFrustum(planes, 999, -1, -11, 1001, 1, -9, NaN), CULL_OUTSIDE);
  assert.equal(testPointFrustum(planes, 1000, 0, -10, NaN), false);

  // Inside object with negative epsilon must NOT be falsely culled.
  assert.equal(testSphereFrustum(planes, 0, 0, -10, 1, -100), CULL_INSIDE);
  assert.equal(testAabbFrustum(planes, -1, -1, -11, 1, 1, -9, -100), CULL_INSIDE);
  assert.equal(testPointFrustum(planes, 0, 0, -10, -100), true);
});

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CULL_INTERSECT,
  CULL_OUTSIDE,
  HiZPyramid,
  extractFrustumPlanes,
  mat4Create,
  mat4LookAtRH,
  mat4Multiply,
  mat4OrthoGL,
  mat4PerspectiveGL,
  projectAabbToScreenRect,
  testAabbFrustum,
  testAabbHiZ,
  testDistanceCull,
  testSphereFrustum,
} from '../public/native/frustum-hiz-cull.mjs';
import {
  EMISSIVE_SCALE_MAX,
  PBR_ROUGHNESS_MAX,
  PBR_ROUGHNESS_MIN,
  createPbrProfileResolver,
  validateSidecar,
} from '../public/native/pbr-profile.mjs';
import {
  HARDWARE_LIMITS_V3,
  RENDER_GRAPH_V3_PASSES,
  TEXTURE_UNITS_V3,
  UBO_BINDINGS_V3,
  VRAM_BUDGETS_V3,
  validateGraphV3,
} from '../public/native/render-graph-v3.mjs';
import {
  HARDWARE_LIMITS_V4,
  RENDER_GRAPH_V4_PASSES,
  TEXTURE_UNITS_V4,
  UBO_BINDINGS_V4,
  VRAM_BUDGETS_V4,
  validateGraphV4,
} from '../public/native/render-graph-v4.mjs';
import { validatePassBindings } from '../public/native/render-graph-slots.mjs';
import {
  createFootstepResolver,
  mapEfxToWebAudio,
} from '../public/native/audio-zones.mjs';

function makeOrthoPlanes() {
  const ortho = mat4Create();
  mat4OrthoGL(ortho, -10, 10, -10, 10, 1, 21);
  return extractFrustumPlanes(ortho);
}

function makePerspViewProj() {
  const view = mat4Create();
  const proj = mat4Create();
  const vp = mat4Create();
  mat4LookAtRH(view, [0, 0, 0], [0, 0, -100], [0, 1, 0]);
  mat4PerspectiveGL(proj, Math.PI / 3, 1.0, 1.0, 100.0);
  mat4Multiply(vp, proj, view);
  return vp;
}

function cloneJson(v) {
  return JSON.parse(JSON.stringify(v));
}

test('W8 frustum-hiz-cull: queryMaxDepth guards non-numeric UVs and non-finite levelOverride', () => {
  const buf = new Float32Array(16).fill(0.5);
  const hiz = new HiZPyramid(4, 4, buf);
  for (const bad of ['0.2', null, undefined, {}, Symbol('u')]) {
    const q = hiz.queryMaxDepth(bad, bad, bad, bad, bad);
    assert.ok(Number.isInteger(q.level) && q.level >= 0 && q.level < hiz.levelCount);
    assert.equal(q.depth, 0.5);
  }
  const infLevel = hiz.queryMaxDepth(0.1, 0.1, 0.2, 0.2, Infinity);
  assert.ok(Number.isFinite(infLevel.level) && infLevel.level >= 0 && infLevel.level < hiz.levelCount);
});

test('W8 frustum-hiz-cull: projectAabbToScreenRect rejects non-finite NDC even when w is infinite', () => {
  const vp = makePerspViewProj();
  const rect = projectAabbToScreenRect(vp, 0, 0, -Infinity, 1, 1, -20);
  assert.deepEqual(rect, { valid: false, behindNear: true, offscreen: false });

  const hiz = new HiZPyramid(16, 16, new Float32Array(256).fill(0.1));
  const res = testAabbHiZ(hiz, vp, 0, 0, -Infinity, 1, 1, -20);
  assert.equal(res.occluded, false);
  assert.equal(res.reason, 'behind-near');
});

test('W8 frustum-hiz-cull: testSphereFrustum & testAabbFrustum never return CULL_INSIDE for non-finite inputs', () => {
  const planes = makeOrthoPlanes();
  assert.equal(testSphereFrustum(planes, NaN, 0, -10, 1), CULL_INTERSECT);
  assert.equal(testSphereFrustum(planes, 0, 0, -10, NaN), CULL_INTERSECT);
  assert.equal(testSphereFrustum(planes, 0, 0, -10, -Infinity), CULL_INTERSECT);
  assert.equal(testSphereFrustum(planes, 0, 0, -10, Infinity), CULL_INTERSECT);
  assert.equal(testSphereFrustum(planes, Infinity, 0, -10, 1), CULL_OUTSIDE);

  assert.equal(testAabbFrustum(planes, NaN, NaN, NaN, NaN, NaN, NaN), CULL_INTERSECT);
  assert.equal(testAabbFrustum(planes, -Infinity, -Infinity, -Infinity, Infinity, Infinity, Infinity), CULL_INTERSECT);
  assert.equal(testAabbFrustum(planes, -5, -1, -12, NaN, 1, -8), CULL_INTERSECT);
  assert.equal(testAabbFrustum(planes, 15, -1, -12, NaN, 1, -8), CULL_OUTSIDE);
});

test('W8 frustum-hiz-cull: testDistanceCull uses Math.hypot on underflow and overflow', () => {
  const sub = testDistanceCull([0, 0, 0], 1e-200, 0, 0, 0, 1);
  assert.equal(sub.distSq, 0);
  assert.equal(sub.distCenter, 1e-200);
  assert.equal(sub.culled, false);

  const huge = testDistanceCull([0, 0, 0], 1e200, 0, 0, 0, 1e199);
  assert.equal(huge.distSq, Infinity);
  assert.equal(huge.distCenter, 1e200);
  assert.equal(huge.culled, true);
});

test('W8 pbr-profile: rejects ungrouped overlapping repeatable quantifiers while allowing valid rules', () => {
  const baseFamilies = {
    default_dielectric: { roughness: 0.6, metallic: 0.0, F0: 0.04, blendModeHint: 'opaque' },
    metal: { roughness: 0.3, metallic: 0.9, F0: 0.04, blendModeHint: 'opaque' },
  };
  const unsafe = [
    '^a*a*a*a*a*a*a*a*a*b$',
    '^.*a.*a.*a.*a.*a.*a.*b$',
    '^.*.*$',
    '^[a-z]*[a-z]*b$',
    '(?:.*a.*a|foo)(?:.*a.*a|bar)',
  ];
  const safe = [
    '(?:^|[_\\-/])(eye|eyes|iris|cornea)(?:$|[_\\-/\\.]|\\d)',
    '^(?:metal|armor)_',
    '((?:x|y)z)$',
    '^([a-z]+)_([a-z]+)_([a-z]+)$',
    '.*',
  ];

  const report = validateSidecar({
    families: baseFamilies,
    pattern_rules: [
      ...unsafe.map((regex, i) => ({ priority: i, family: 'metal', regex })),
      ...safe.map((regex, i) => ({ priority: 100 + i, family: 'metal', regex })),
    ],
  });
  assert.equal(report.ok, false);
  const rejected = report.errors.filter((e) => e.includes('nested or alternating quantifier'));
  assert.equal(rejected.length, unsafe.length);

  const resolver = createPbrProfileResolver({
    families: baseFamilies,
    pattern_rules: [
      ...unsafe.map((regex, i) => ({ priority: i, family: 'metal', regex })),
      ...safe.map((regex, i) => ({ priority: 100 + i, family: 'metal', regex })),
    ],
  });
  assert.equal(resolver.compileErrors.length, unsafe.length);
  assert.equal(resolver.resolve('metal_plate').family, 'metal');
});

test('W8 pbr-profile: resolveFamily shares full scalar clamp helper including ior, thinFilmThicknessNm, and sss_radius_rgb', () => {
  const resolver = createPbrProfileResolver({
    families: {
      default_dielectric: {
        roughness: 0.001,
        metallic: 5.0,
        F0: -1.0,
        sss: 2.0,
        sss_radius_rgb: [-1.0, 25.0, 0.5],
        coat: 3.0,
        clearCoatRoughness: 9.0,
        sheen: -0.2,
        sheenRoughness: 0.01,
        anisotropy: 4.0,
        ior: 0.1,
        thinFilmWeight: 2.0,
        thinFilmThicknessNm: 99999.0,
        thinFilmIOR: 99.0,
        emissiveScale: 999.0,
      },
    },
  });
  const fam = resolver.resolveFamily('default_dielectric');
  assert.equal(fam.roughness, PBR_ROUGHNESS_MIN);
  assert.equal(fam.metallic, 1.0);
  assert.equal(fam.F0, 0.0);
  assert.equal(fam.sss, 1.0);
  assert.deepEqual(fam.sss_radius_rgb, [0.0, 10.0, 0.5]);
  assert.equal(fam.coat, 1.0);
  assert.equal(fam.clearCoatRoughness, PBR_ROUGHNESS_MAX);
  assert.equal(fam.sheen, 0.0);
  assert.equal(fam.sheenRoughness, 0.05);
  assert.equal(fam.anisotropy, 1.0);
  assert.equal(fam.ior, 1.0);
  assert.equal(fam.thinFilmWeight, 1.0);
  assert.equal(fam.thinFilmThicknessNm, 2000.0);
  assert.equal(fam.thinFilmIOR, 4.0);
  assert.equal(fam.emissiveScale, EMISSIVE_SCALE_MAX);
  assert.ok(fam.clampedFields.includes('emissiveScale'));
  assert.ok(fam.clampedFields.includes('ior'));
  assert.ok(fam.clampedFields.includes('thinFilmThicknessNm'));
  assert.ok(fam.clampedFields.includes('sss_radius_rgb'));
});

test('W8 render-graph v3 & v4: stage_disjoint UBO entries require non-empty pass ID string arrays', () => {
  for (const [label, validate, hw, tex, ubos, passes, vram] of [
    ['v3', validateGraphV3, HARDWARE_LIMITS_V3, TEXTURE_UNITS_V3, UBO_BINDINGS_V3, RENDER_GRAPH_V3_PASSES, VRAM_BUDGETS_V3],
    ['v4', validateGraphV4, HARDWARE_LIMITS_V4, TEXTURE_UNITS_V4, UBO_BINDINGS_V4, RENDER_GRAPH_V4_PASSES, VRAM_BUDGETS_V4],
  ]) {
    for (const badPasses of [undefined, null, [], [''], [123], 'P02_CloudShadowMask']) {
      const g = {
        hardwareLimits: cloneJson(hw),
        textureUnits: cloneJson(tex),
        uboBindings: cloneJson(ubos),
        passes: cloneJson(passes),
        vramBudgets: cloneJson(vram),
      };
      const idx = g.uboBindings.findIndex((u) => u.aliasingMode === 'stage_disjoint');
      assert.ok(idx >= 0, `${label}: expected stage_disjoint entry`);
      if (badPasses === undefined) {
        delete g.uboBindings[idx].passes;
      } else {
        g.uboBindings[idx].passes = badPasses;
      }
      const res = validate(g);
      assert.equal(res.ok, false, `${label}: bad passes=${String(badPasses)} must fail`);
      assert.ok(
        res.errors.some((e) => e.code === 'ubo-stage-disjoint-invalid-passes'),
        `${label}: expected ubo-stage-disjoint-invalid-passes for ${String(badPasses)}`,
      );
      assert.ok(
        res.errors.some((e) => e.code === 'ubo-stage-disjoint-violation'),
        `${label}: expected ubo-stage-disjoint-violation for ${String(badPasses)}`,
      );
    }
  }
});

test('W8 render-graph-slots: validatePassBindings uses ownProp and ignores inherited fields and sparse holes', () => {
  const inherited = Object.create({
    id: 'ProtoId',
    name: 'ProtoName',
    inputs: { 99: 'bad_proto' },
    textures: [{ unit: 99 }],
    samplers: [{ unit: 99 }],
    ubos: [99],
  });
  const res = validatePassBindings(inherited);
  assert.equal(res.ok, true);
  assert.equal(res.passId, null);
  assert.deepEqual(res.errors, []);

  // Inherited fields on binding entries are also ignored.
  const inheritedTexEntry = Object.create({ unit: 10, samplerType: 'sampler2D', resource: 'env_cube' });
  const entryRes = validatePassBindings({ id: 'OwnEntry', textures: [inheritedTexEntry] });
  assert.equal(entryRes.ok, false);
  assert.equal(entryRes.errors[0].code, 'texture-unit-out-of-range');
  assert.equal(entryRes.errors[0].unit, undefined);
});

test('W8 audio-zones: rawTotalWet stays finite and prefix_lookup requires an own surface class', () => {
  const huge = mapEfxToWebAudio({ reflectionsGain: 1e308, lateReverbGain: 1e308 }, 1.0, 1.0);
  assert.equal(Number.isFinite(huge.rawTotalWet), true);
  assert.equal(huge.rawTotalWet, Number.MAX_VALUE);
  assert.equal(huge.earlyGain, 1.0);
  assert.equal(huge.wetGain, 1.0);
  assert.equal(huge.dryGain, 0.65);

  const hugeNeg = mapEfxToWebAudio({ reflectionsGain: -1e308, lateReverbGain: -1e308 }, 1.0, 1.0);
  assert.equal(Number.isFinite(hugeNeg.rawTotalWet), true);
  assert.equal(hugeNeg.rawTotalWet, -Number.MAX_VALUE);
  assert.equal(hugeNeg.earlyGain, 0.0);
  assert.equal(hugeNeg.wetGain, 0.0);
  assert.equal(hugeNeg.dryGain, 1.0);

  const resolver = createFootstepResolver({
    fallback_surface: 'stone',
    prefix_lookup: { ghost_: 'missing_class', rock_: 'stone' },
    surface_classes: {
      stone: {
        acoustic_class: 'stone',
        exclude_substrings: ['ui_'],
        acoustic_material: { impact_gain: 0.9 },
      },
    },
  });
  assert.deepEqual(resolver.resolveTexture('ghost_floor.dds'), { surface: 'stone', matchedBy: 'fallback' });
  assert.deepEqual(resolver.resolveTexture('rock_floor.dds'), { surface: 'stone', matchedBy: 'prefix-fallback:rock_' });
  assert.deepEqual(resolver.resolveTexture('rock_ui_icon.dds'), { surface: 'stone', matchedBy: 'fallback' });
});

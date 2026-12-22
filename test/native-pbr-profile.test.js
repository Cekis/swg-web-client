import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAR_CLASS_IDS,
  E510_SPEC_F0_SCALE,
  PBR_ROUGHNESS_MAX,
  PBR_ROUGHNESS_MIN,
  SWG_CANOPY_MARKER,
  SWG_LEAF_MARKER,
  clampRoughness,
  computeEffectiveF0,
  createPbrProfileResolver,
  matchShaderFoliageMarker,
  normalizeTextureStem,
  resolveAlphaState,
  validateSidecar,
} from '../public/native/pbr-profile.mjs';

const SAMPLE_SIDECAR = {
  schema_version: 1,
  format: 'swg_nextgen_pbr_materials_sidecar',
  families: {
    default_dielectric: {
      id: 0, display_name: 'default_dielectric', roughness: 0.68, metallic: 0.0, F0: 0.04,
      F0_from_albedo: false, sss: 0.0, sss_radius_rgb: [0, 0, 0], coat: 0.0, clearCoatRoughness: 0.25,
      sheen: 0.0, sheenRoughness: 0.5, anisotropy: 0.0, ior: 1.5, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.45, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'opaque',
    },
    metal: {
      id: 1, display_name: 'metal', roughness: 0.30, metallic: 0.94, F0: 0.04,
      F0_from_albedo: true, sss: 0.0, sss_radius_rgb: [0, 0, 0], coat: 0.0, clearCoatRoughness: 0.14,
      sheen: 0.0, sheenRoughness: 0.5, anisotropy: 0.28, ior: 2.5, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.45, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'opaque',
    },
    sandstone: {
      id: 2, display_name: 'sandstone', roughness: 0.88, metallic: 0.0, F0: 0.045,
      F0_from_albedo: false, sss: 0.0, sss_radius_rgb: [0, 0, 0], coat: 0.0, clearCoatRoughness: 0.45,
      sheen: 0.08, sheenRoughness: 0.78, anisotropy: 0.0, ior: 1.54, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.45, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'opaque',
    },
    stone: {
      id: 3, display_name: 'stone', roughness: 0.78, metallic: 0.0, F0: 0.052,
      F0_from_albedo: false, sss: 0.0, sss_radius_rgb: [0, 0, 0], coat: 0.0, clearCoatRoughness: 0.28,
      sheen: 0.0, sheenRoughness: 0.7, anisotropy: 0.0, ior: 1.6, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.45, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'opaque',
    },
    fabric: {
      id: 5, display_name: 'fabric', roughness: 0.89, metallic: 0.0, F0: 0.032,
      F0_from_albedo: false, sss: 0.08, sss_radius_rgb: [0.55, 0.5, 0.45], coat: 0.0, clearCoatRoughness: 0.6,
      sheen: 0.48, sheenRoughness: 0.58, anisotropy: 0.14, ior: 1.42, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.45, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'opaque',
    },
    eye: {
      id: 8, display_name: 'eye', roughness: 0.06, metallic: 0.0, F0: 0.025,
      F0_from_albedo: false, sss: 0.18, sss_radius_rgb: [0.85, 0.9, 1.0], coat: 1.0, clearCoatRoughness: 0.045,
      sheen: 0.0, sheenRoughness: 0.5, anisotropy: 0.0, ior: 1.38, thinFilmWeight: 0.08,
      thinFilmThicknessNm: 240.0, thinFilmIOR: 1.34, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'opaque',
    },
    foliage: {
      id: 9, display_name: 'foliage', roughness: 0.62, metallic: 0.0, F0: 0.036,
      F0_from_albedo: false, sss: 0.38, sss_radius_rgb: [0.68, 0.95, 0.24], coat: 0.06, clearCoatRoughness: 0.42,
      sheen: 0.14, sheenRoughness: 0.6, anisotropy: 0.0, ior: 1.46, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.45, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: true, blendModeHint: 'cutout',
    },
    water: {
      id: 10, display_name: 'water', roughness: 0.05, metallic: 0.0, F0: 0.02,
      F0_from_albedo: false, sss: 0.12, sss_radius_rgb: [0.18, 0.62, 0.72], coat: 0.9, clearCoatRoughness: 0.045,
      sheen: 0.0, sheenRoughness: 0.5, anisotropy: 0.0, ior: 1.333, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.333, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'translucent',
    },
    glass: {
      id: 11, display_name: 'glass', roughness: 0.06, metallic: 0.0, F0: 0.042,
      F0_from_albedo: false, sss: 0.0, sss_radius_rgb: [0, 0, 0], coat: 0.95, clearCoatRoughness: 0.045,
      sheen: 0.0, sheenRoughness: 0.5, anisotropy: 0.0, ior: 1.52, thinFilmWeight: 0.15,
      thinFilmThicknessNm: 380.0, thinFilmIOR: 1.48, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'translucent',
    },
    emissive: {
      id: 12, display_name: 'emissive', roughness: 0.28, metallic: 0.0, F0: 0.04,
      F0_from_albedo: false, sss: 0.0, sss_radius_rgb: [0, 0, 0], coat: 0.0, clearCoatRoughness: 0.2,
      sheen: 0.0, sheenRoughness: 0.5, anisotropy: 0.0, ior: 1.45, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.45, emissiveScale: 1.8,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'additive',
    },
    plastic_armor: {
      id: 13, display_name: 'plastic/armor', roughness: 0.28, metallic: 0.16, F0: 0.048,
      F0_from_albedo: false, sss: 0.0, sss_radius_rgb: [0, 0, 0], coat: 0.72, clearCoatRoughness: 0.12,
      sheen: 0.0, sheenRoughness: 0.5, anisotropy: 0.0, ior: 1.54, thinFilmWeight: 0.1,
      thinFilmThicknessNm: 340.0, thinFilmIOR: 1.46, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'opaque',
    },
  },
  family_aliases: {
    'plastic/armor': 'plastic_armor',
  },
  pattern_rules: [
    { priority: 10, family: 'eye', regex: '(?:^|[_\\-/])(eye|eyes|iris|cornea)(?:$|[_\\-/\\.]|\\d)' },
    { priority: 30, family: 'water', regex: '(?:^|[_\\-/])(water|river|ocean|lake)(?:$|[_\\-/\\.]|\\d)' },
    { priority: 40, family: 'glass', regex: '(?:^|[_\\-/])(glass|windshield|visor)(?:$|[_\\-/\\.]|\\d)' },
    { priority: 50, family: 'foliage', regex: '(?:^|[_\\-/])(foliage|leaf|leaves|grass|fern|canopy)(?:$|[_\\-/\\.]|\\d)' },
    { priority: 100, family: 'metal', regex: '(?:^|[_\\-/])(metal|steel|durasteel|chrome|hull)(?:$|[_\\-/\\.]|\\d)' },
    { priority: 110, family: 'sandstone', regex: '(?:^|[_\\-/])(sandstone|tat|stucco)(?:$|[_\\-/\\.]|\\d)' },
  ],
  swg_shader_tag_hints: {
    SPEC: { role: 'gloss_specular_mask', roughness_from_inverted_luminance: true },
    EMIS: { role: 'emissive_mask', family_bias: 'emissive', emissiveScale: 1.8 },
    GLOW: { role: 'bloom_glow_mask', family_bias: 'emissive', emissiveScale: 2.2 },
    DIRT: { role: 'weathering_dirt_mask', roughness_delta: 0.14 },
    ENVM: { role: 'env_reflection_mask', roughness_delta: -0.18, coat_bias: 0.25 },
    IRID: { role: 'thin_film_iridescence_mask', thinFilmWeight: 0.65 },
  },
  pixel_program_rules: [
    { contains: 'emismap_bloom', emissiveScale: 2.2, bloom: true },
    { contains: 'emismap', emissiveScale: 1.6, bloom: false },
    { contains: 'envmask_specmap', roughness_delta: -0.2, coat_bias: 0.3 },
    { contains: 'envmask', roughness_delta: -0.12, coat_bias: 0.2 },
    { contains: 'specmap_aniso', anisotropy_bias: 0.32, roughness_delta: -0.1 },
    { contains: 'specmap', use_spec_map_roughness: true },
    { contains: 'punchout', alphaCutout: true, blendModeHint: 'cutout' },
    { contains: 'alpha_pp', blendModeHint: 'translucent' },
  ],
  curated_overrides: {
    av21_windshield: { family: 'glass', roughness: 0.05, coat: 1.0 },
    chrome: { family: 'metal', metallic: 1.0, roughness: 0.08 },
    gold: { family: 'metal', metallic: 1.0, roughness: 0.20 },
    beskar: { family: 'metal', metallic: 1.0, roughness: 0.18, anisotropy: 0.35 },
    armor_stormtrooper: { family: 'plastic_armor', metallic: 0.0, roughness: 0.18, coat: 0.9 },
    theed_marble: { family: 'stone', roughness: 0.18, coat: 0.6 },
    alpha_hair: { family: 'fabric', roughness: 0.56, sheen: 0.38, anisotropy: 0.45, alphaCutout: true },
  },
};

test('constants and normalizeTextureStem follow E5-25 / E5-46 contracts', () => {
  assert.equal(PBR_ROUGHNESS_MIN, 0.045);
  assert.equal(PBR_ROUGHNESS_MAX, 1.0);
  assert.equal(E510_SPEC_F0_SCALE, 0.16);
  assert.equal(SWG_LEAF_MARKER, -37.0);
  assert.equal(SWG_CANOPY_MARKER, -38.0);

  assert.equal(normalizeTextureStem('Texture\\PTCH_ENDR_FERNS_A3.dds'), 'ptch_endr_ferns_a3');
  assert.equal(normalizeTextureStem('shader/alpha_hair3.sht'), 'alpha_hair3');
  assert.equal(normalizeTextureStem(''), '');
  assert.equal(normalizeTextureStem(null), '');
});

test('roughness clamps to [0.045, 1.0] and never blunts glossy materials to [0.32, 0.90]', () => {
  assert.equal(clampRoughness(0.0), 0.045);
  assert.equal(clampRoughness(0.045), 0.045);
  assert.equal(clampRoughness(0.05), 0.05);
  assert.equal(clampRoughness(0.08), 0.08);
  assert.equal(clampRoughness(0.95), 0.95);
  assert.equal(clampRoughness(1.2), 1.0);
  assert.equal(clampRoughness(Number.NaN), 0.68);

  const resolver = createPbrProfileResolver(SAMPLE_SIDECAR);
  assert.equal(resolver.resolve('texture/ocean_river.dds').roughness, 0.05);
  assert.equal(resolver.resolve('hum_m_eye').roughness, 0.06);
  assert.equal(resolver.resolve('av21_windshield').roughness, 0.05);
  assert.equal(resolver.resolve('chrome').roughness, 0.08);
  assert.equal(resolver.resolve('gold').roughness, 0.20);
  assert.equal(resolver.resolve('beskar').roughness, 0.18);
  assert.equal(resolver.resolve('armor_stormtrooper').roughness, 0.18);
  assert.equal(resolver.resolve('theed_marble').roughness, 0.18);
  assert.equal(resolver.resolve('metal_plate').roughness, 0.30);
  assert.equal(resolver.resolveFamily('plastic/armor').roughness, 0.28);
  assert.equal(resolver.resolveFamily('emissive').roughness, 0.28);
});

test('F0_from_albedo=true conductors route through metallic Fresnel without E5-10 0.16 cap', () => {
  const resolver = createPbrProfileResolver(SAMPLE_SIDECAR);

  const goldAlbedo = [1.0, 0.766, 0.336];
  const gold = resolver.resolve('gold_trim', { albedoLinear: goldAlbedo });
  assert.equal(gold.fresnelPath, 'metallic_albedo');
  assert.equal(gold.requiresMetallicPath, true);
  assert.equal(gold.e510SpecScalar, null);
  assert.deepEqual(gold.effectiveF0, goldAlbedo);

  const metal = resolver.resolve('durasteel_hull', { albedoLinear: [0.6, 0.6, 0.6] });
  assert.equal(metal.fresnelPath, 'metallic_albedo');
  assert.equal(metal.metallic, 0.94);
  assert.equal(metal.e510SpecScalar, null);
  // mix(0.04, 0.6, 0.94) = 0.5664
  assert.ok(Math.abs(metal.effectiveF0[0] - (0.04 + (0.6 - 0.04) * 0.94)) < 1e-12);

  // Dielectrics keep exact E5-10 specRgb = F0 / 0.16 mapping.
  const water = resolver.resolve('river_flow');
  assert.equal(water.fresnelPath, 'dielectric');
  assert.equal(water.requiresMetallicPath, false);
  assert.equal(water.partialMetallicAdvisory, false);
  assert.ok(Math.abs(water.e510SpecScalar - 0.125) < 1e-12);
  assert.ok(Math.abs(water.reflectance - Math.sqrt(0.02 / 0.16)) < 1e-12);

  // plastic_armor has metallic=0.16 with F0_from_albedo=false -> advisory flag set.
  const plastic = resolver.resolveFamily('plastic/armor');
  assert.equal(plastic.family, 'plastic_armor');
  assert.equal(plastic.fresnelPath, 'dielectric_partial_metal');
  assert.equal(plastic.partialMetallicAdvisory, true);
  assert.ok(Math.abs(plastic.e510SpecScalar - 0.3) < 1e-12);

  // Standalone helper handles malformed inputs cleanly.
  const fallbackF0 = computeEffectiveF0(null);
  assert.equal(fallbackF0.fresnelPath, 'dielectric');
  assert.deepEqual(fallbackF0.effectiveF0, [0.04, 0.04, 0.04]);
});

test('alphaCutout is honored independently of blendModeHint (alpha_hair fix)', () => {
  const resolver = createPbrProfileResolver(SAMPLE_SIDECAR);

  const hair = resolver.resolve('texture/alpha_hair3.dds');
  assert.equal(hair.family, 'fabric');
  assert.equal(hair.overrideKey, 'alpha_hair');
  assert.equal(hair.charClassId, CHAR_CLASS_IDS.HAIR);
  assert.equal(hair.charClassName, 'HAIR');
  assert.equal(hair.alphaCutout, true);
  assert.equal(hair.blendModeHint, 'opaque');
  assert.equal(hair.effectiveBlendMode, 'cutout');
  assert.equal(hair.surfaceClass, 1);
  assert.equal(hair.blendModeMismatchFixed, true);

  // Explicit translucent/additive with alphaCutout keeps its blend mode while setting surfaceClass=1.
  const cutoutTrans = resolveAlphaState({ alphaCutout: true, blendModeHint: 'translucent' });
  assert.equal(cutoutTrans.effectiveBlendMode, 'translucent');
  assert.equal(cutoutTrans.surfaceClass, 1);
  assert.equal(cutoutTrans.blendModeMismatchFixed, false);

  const foliage = resolver.resolveFamily('foliage');
  assert.equal(foliage.alphaCutout, true);
  assert.equal(foliage.effectiveBlendMode, 'cutout');
  assert.equal(foliage.blendModeMismatchFixed, false);

  const emissive = resolver.resolveFamily('emissive');
  assert.equal(emissive.alphaCutout, false);
  assert.equal(emissive.effectiveBlendMode, 'additive');
  assert.equal(emissive.surfaceClass, 0);
});

test('shader c7.w = -37/-38 markers take priority over stem regexes and compound botanical names', () => {
  assert.equal(matchShaderFoliageMarker(-37), 'leaf');
  assert.equal(matchShaderFoliageMarker(-38.0), 'canopy');
  assert.equal(matchShaderFoliageMarker(-36.5), null);
  assert.equal(matchShaderFoliageMarker(Number.NaN), null);
  assert.equal(matchShaderFoliageMarker(undefined), null);

  const resolver = createPbrProfileResolver(SAMPLE_SIDECAR);
  const compoundLeafStems = [
    'core_razorgrass_field',
    'ptch_endr_ferns_a3',
    'nboo_decd_cambylictusleaves',
    'kash_swmp_reeds',
    'decd_dogwoodbranches',
  ];

  // Without c7.w marker, these compound stems miss delimiter-bound regexes and fall back.
  for (const stem of compoundLeafStems) {
    assert.equal(resolver.resolve(stem).family, 'default_dielectric');
  }

  // With c7.w = -37 (leaf) or -38 (canopy), every stem resolves cleanly to foliage cutout.
  for (const stem of compoundLeafStems) {
    const leaf = resolver.resolve(stem, { c7w: SWG_LEAF_MARKER });
    assert.equal(leaf.family, 'foliage');
    assert.equal(leaf.matchedBy, 'shader_marker_leaf');
    assert.equal(leaf.shaderMarker, 'leaf');
    assert.equal(leaf.alphaCutout, true);
    assert.equal(leaf.effectiveBlendMode, 'cutout');
    assert.equal(leaf.surfaceClass, 1);
    assert.equal(leaf.leafTransmissionCandidate, true);

    const canopy = resolver.resolve(stem, { c7w: SWG_CANOPY_MARKER });
    assert.equal(canopy.family, 'foliage');
    assert.equal(canopy.matchedBy, 'shader_marker_canopy');
    assert.equal(canopy.shaderMarker, 'canopy');
  }

  // Even a curated override substring like "gold_leaf" or "EMIS" tag stays foliage when c7.w=-37.
  const goldLeaf = resolver.resolve('gold_fern_a', { c7w: SWG_LEAF_MARKER, shaderTags: ['EMIS'] });
  assert.equal(goldLeaf.family, 'foliage');
  assert.equal(goldLeaf.emissiveScale, 1.8);
});

test('tag hints and pixel_program_rules apply without double-stacking and clamp overflows', () => {
  const resolver = createPbrProfileResolver(SAMPLE_SIDECAR);

  // DIRT (+0.14) pushes sandstone (0.88) -> 1.02 clamped to 1.0.
  const dirtySand = resolver.resolve('tat_wall', { shaderTags: ['DIRT', 'DIRT'] });
  assert.equal(dirtySand.roughness, 1.0);
  assert.deepEqual(dirtySand.appliedTags, ['DIRT']);
  assert.ok(dirtySand.clampedFields.includes('roughness'));

  // ENVM (-0.18, coat +0.25) on eye (0.06, coat 1.0) clamps to [0.045, 1.0].
  const envEye = resolver.resolve('hum_m_eye', { shaderTags: ['ENVM'] });
  assert.equal(envEye.roughness, 0.045);
  assert.equal(envEye.coat, 1.0);
  assert.ok(envEye.clampedFields.includes('roughness'));
  assert.ok(envEye.clampedFields.includes('coat'));

  // envmask_specmap shadows envmask, enables spec map roughness, and clamps coat (0.72 + 0.30 -> 1.0).
  const armorEnv = resolver.resolveFamily('plastic/armor');
  assert.equal(armorEnv.coat, 0.72);
  const armorPsh = resolver.resolve('armor_plate', {
    pixelProgram: 'pixel_program/a_envmask_specmap_ps20.psh',
  });
  assert.equal(armorPsh.matchedBy, 'fallback');
  const plasticPsh = resolver.resolve('armor_stormtrooper', {
    pixelProgram: 'pixel_program/a_envmask_specmap_ps20.psh',
  });
  assert.equal(plasticPsh.useSpecMapRoughness, true);
  assert.equal(plasticPsh.coat, 1.0);
  // 0.18 - 0.20 = -0.02 -> clamped to 0.045 (NOT 0.32!).
  assert.equal(plasticPsh.roughness, 0.045);

  // h_color2_specmap_aniso_ps20.psh matches specmap_aniso + specmap without double roughness delta.
  const anisoHull = resolver.resolve('durasteel_hull', {
    pixelProgram: 'pixel_program/h_color2_specmap_aniso_ps20.psh',
  });
  assert.equal(anisoHull.family, 'metal');
  assert.equal(anisoHull.useSpecMapRoughness, true);
  assert.ok(Math.abs(anisoHull.roughness - 0.20) < 1e-12);
  assert.ok(Math.abs(anisoHull.anisotropy - 0.60) < 1e-12);

  // emismap_bloom shadows emismap (2.2 vs 1.6) and punchout enforces cutout.
  const emit = resolver.resolve('unknown_prop', {
    pixelProgram: 'pixel_program/a_emismap_bloom_punchout_ps20.psh',
  });
  assert.equal(emit.emissiveScale, 2.2);
  assert.equal(emit.alphaCutout, true);
  assert.equal(emit.effectiveBlendMode, 'cutout');
  assert.equal(emit.surfaceClass, 1);

  // EMIS tag biases fallback stems to emissive.
  const taggedFallback = resolver.resolve('unclassified_panel', { shaderTags: ['EMIS'] });
  assert.equal(taggedFallback.family, 'emissive');
  assert.equal(taggedFallback.matchedBy, 'tag_bias');
  assert.equal(taggedFallback.emissiveScale, 1.8);
});

test('validateSidecar catches schema errors, warns on alpha_hair mismatch, and resists prototype pollution', () => {
  const report = validateSidecar(SAMPLE_SIDECAR);
  assert.equal(report.ok, true);
  assert.deepEqual(report.errors, []);
  assert.ok(report.warnings.some((w) => w.includes('alpha_hair')));
  assert.equal(report.stats.curatedOverrides, 7);

  const bad = validateSidecar({
    families: { default_dielectric: { roughness: Number.NaN, metallic: 2.0, blendModeHint: 'bogus' } },
    family_aliases: { ghost: 'missing_fam' },
    curated_overrides: { bad_ovr: { family: 'nope' } },
    pattern_rules: [{ priority: 1, family: 'default_dielectric', regex: '[unclosed' }],
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 6);

  // Prototype pollution safety on family and tag lookups.
  const resolver = createPbrProfileResolver(SAMPLE_SIDECAR);
  assert.equal(resolver.resolveFamily('__proto__').family, 'default_dielectric');
  assert.equal(resolver.resolveFamily('constructor').family, 'default_dielectric');
  assert.equal(resolver.resolve('mystery', { shaderTags: ['__proto__', 'constructor'] }).family, 'default_dielectric');
});

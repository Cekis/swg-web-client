import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRESET_GAIN,
  FOOTSTEP_BUS_HEADROOM,
  createFootstepResolver,
  mapEfxToWebAudio,
  normalizeTextureBasename,
} from '../public/native/audio-zones.mjs';
import {
  EMISSIVE_SCALE_MAX,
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

const MIN_FOOTSTEP_MAP = {
  match_priority: ['grate', 'metal', 'stone'],
  fallback_surface: 'stone',
  interior_iff_surface_aliases: {
    rock: 'stone',
    deck: 'grate',
  },
  prefix_lookup: {
    grate_: 'grate',
    metal_: 'metal',
    legacy_: 'stone',
  },
  surface_classes: {
    grate: {
      acoustic_class: 'grate',
      swg_sample_token: 'metal',
      swg_sample_wav_count: 8,
      steam_audio_material: 'metal_grate',
      texture_prefixes: ['grate_'],
      token_patterns: ['grate'],
      exclude_substrings: ['ui_'],
      acoustic_material: { impact_gain: 1.12, pitch_jitter: 0.06, lowpass_hz: 18500 },
    },
    metal: {
      acoustic_class: 'metal',
      swg_sample_token: 'metal',
      swg_sample_wav_count: 4,
      steam_audio_material: 'metal',
      texture_prefixes: ['metal_'],
      token_patterns: ['metal'],
      exclude_substrings: [],
      acoustic_material: { impact_gain: 1.05, pitch_jitter: 0.05, lowpass_hz: 16500 },
    },
    stone: {
      acoustic_class: 'stone',
      swg_sample_token: 'rock',
      swg_sample_wav_count: 6,
      steam_audio_material: 'brick_stone',
      texture_prefixes: ['stone_'],
      token_patterns: ['stone'],
      exclude_substrings: [],
      acoustic_material: { impact_gain: 0.98, pitch_jitter: 0.05, lowpass_hz: 14200 },
    },
  },
};

const MIN_PBR_SIDECAR = {
  schema_version: 1,
  families: {
    default_dielectric: {
      id: 0, display_name: 'default_dielectric', roughness: 0.68, metallic: 0.0, F0: 0.04,
      F0_from_albedo: false, sss: 0.0, sss_radius_rgb: [0, 0, 0], coat: 0.0, clearCoatRoughness: 0.25,
      sheen: 0.0, sheenRoughness: 0.5, anisotropy: 0.0, ior: 1.5, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.45, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'opaque',
    },
    metal: {
      id: 1, display_name: 'metal', roughness: 0.3, metallic: 0.94, F0: 0.04,
      F0_from_albedo: true, sss: 0.0, sss_radius_rgb: [0, 0, 0], coat: 0.0, clearCoatRoughness: 0.14,
      sheen: 0.0, sheenRoughness: 0.5, anisotropy: 0.28, ior: 2.5, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.45, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'opaque',
    },
    foliage: {
      id: 9, display_name: 'foliage', roughness: 0.62, metallic: 0.0, F0: 0.036,
      F0_from_albedo: false, sss: 0.38, sss_radius_rgb: [0.68, 0.95, 0.24], coat: 0.06, clearCoatRoughness: 0.42,
      sheen: 0.14, sheenRoughness: 0.6, anisotropy: 0.0, ior: 1.46, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.45, emissiveScale: 0.0,
      specMapInvertToRoughness: true, alphaCutout: true, blendModeHint: 'cutout',
    },
    emissive: {
      id: 12, display_name: 'emissive', roughness: 0.28, metallic: 0.0, F0: 0.04,
      F0_from_albedo: false, sss: 0.0, sss_radius_rgb: [0, 0, 0], coat: 0.0, clearCoatRoughness: 0.2,
      sheen: 0.0, sheenRoughness: 0.5, anisotropy: 0.0, ior: 1.45, thinFilmWeight: 0.0,
      thinFilmThicknessNm: 0.0, thinFilmIOR: 1.45, emissiveScale: 1.8,
      specMapInvertToRoughness: true, alphaCutout: false, blendModeHint: 'additive',
    },
  },
  family_aliases: {
    alloy: 'metal',
  },
  pattern_rules: [
    { priority: 50, family: 'metal', regex: '(?:^|[_\\-/])metal(?:$|[_\\-/\\.])' },
  ],
  swg_shader_tag_hints: {
    EMIS: { family_bias: 'emissive', emissiveScale: 1.8 },
    DIRT: { roughness_delta: 0.2 },
    ENVM: { roughness_delta: -0.2, coat_bias: 0.3 },
  },
  pixel_program_rules: [
    { contains: 'envmask', roughness_delta: -0.1, coat_bias: 0.2 },
    { contains: 'aniso_only', anisotropy_bias: 0.4, roughness_delta: -0.15 },
    { contains: 'emismap', emissiveScale: 2.5 },
  ],
  curated_overrides: {
    chrome: { family: 'metal', metallic: 1.0, roughness: 0.08 },
  },
};

function makeDeepObject(depth, leafValue = { ok: true }) {
  let node = leafValue;
  for (let i = 0; i < depth; i += 1) {
    node = { nested: node };
  }
  return node;
}

function assertCleanObjectPrototype(label) {
  for (const key of ['polluted', 'roughness_delta', 'coat_bias', 'emissiveScale', 'lateReverbGain', 'proto_alias']) {
    assert.equal(Object.hasOwn(Object.prototype, key), false, `${label}: Object.prototype leaked "${key}"`);
  }
}

function assertAudioMappedGainsFinite(mapped, label) {
  for (const key of [
    'decayTime',
    'density',
    'diffusion',
    'earlyGain',
    'wetGain',
    'dryGain',
    'lowpassHz',
    'airAbsorptionGainHF',
    'roomRolloffFactor',
  ]) {
    assert.ok(Number.isFinite(mapped[key]), `${label}: expected finite ${key}, got ${mapped[key]}`);
  }
  assert.ok(mapped.earlyGain >= 0 && mapped.earlyGain <= Math.max(0, mapped.earlyGain));
  assert.ok(mapped.wetGain >= 0);
  assert.ok(mapped.dryGain >= 0.35 && mapped.dryGain <= 1.0);
  assert.ok(mapped.decayTime >= 0.1 && mapped.decayTime <= 20.0);
  assert.ok(mapped.density >= 0.0 && mapped.density <= 1.0);
  assert.ok(mapped.diffusion >= 0.0 && mapped.diffusion <= 1.0);
  assert.ok(mapped.airAbsorptionGainHF >= 0.892 && mapped.airAbsorptionGainHF <= 1.0);
  assert.ok(mapped.roomRolloffFactor >= 0.0 && mapped.roomRolloffFactor <= 10.0);
}

// ---------------------------------------------------------------------------
// audio-zones.mjs edge cases
// ---------------------------------------------------------------------------

test('mapEfxToWebAudio handles NaN, ±Infinity, negative, huge, and non-object inputs', () => {
  // Non-finite presetGain / wetBusCap fall back to defaults.
  for (const bad of [Number.NaN, Infinity, -Infinity, null, '0.5']) {
    const res = mapEfxToWebAudio({ reflectionsGain: 1.0, lateReverbGain: 1.0 }, bad, bad);
    assertAudioMappedGainsFinite(res, `bad gain/cap ${String(bad)}`);
    assert.ok(Math.abs(res.wetGain - DEFAULT_PRESET_GAIN) < 1e-12);
    assert.ok(Math.abs(res.earlyGain - DEFAULT_PRESET_GAIN) < 1e-12);
    assert.equal(res.clippedLate, false);
  }

  // Negative/zero presetGain clamps to 0; >1 clamps to 1.
  const negPreset = mapEfxToWebAudio({ reflectionsGain: 5.0, lateReverbGain: 5.0 }, -10, 1.0);
  assert.equal(negPreset.earlyGain, 0.0);
  assert.equal(negPreset.wetGain, 0.0);
  assert.equal(negPreset.dryGain, 1.0);

  const hugePreset = mapEfxToWebAudio({ reflectionsGain: 0.5, lateReverbGain: 0.8 }, 1e308, 1.0);
  assert.ok(Math.abs(hugePreset.earlyGain - 0.5) < 1e-12);
  assert.ok(Math.abs(hugePreset.wetGain - 0.8) < 1e-12);

  // Negative and zero wetBusCap clamp to 0; huge wetBusCap allows raw value without NaN.
  const negCap = mapEfxToWebAudio({ reflectionsGain: 1.0, lateReverbGain: 1.0 }, 1.0, -5.0);
  assert.equal(negCap.wetGain, 0.0);
  assert.equal(negCap.earlyGain, 0.0);
  assert.equal(negCap.clippedLate, true);

  const zeroCap = mapEfxToWebAudio({ reflectionsGain: 0.0, lateReverbGain: 0.0 }, 1.0, 0.0);
  assert.equal(zeroCap.wetGain, 0.0);
  assert.equal(zeroCap.clippedLate, false);

  const hugeCap = mapEfxToWebAudio({ reflectionsGain: 2.0, lateReverbGain: 3.0 }, 1.0, 1e308);
  assert.equal(hugeCap.earlyGain, 2.0);
  assert.equal(hugeCap.wetGain, 3.0);
  assert.equal(hugeCap.clippedLate, false);

  // ±Infinity and negative EFX fields stay finite after clamping.
  const extremes = mapEfxToWebAudio(
    {
      reflectionsGain: Infinity,
      lateReverbGain: -Infinity,
      gainHF: -Infinity,
      decayTime: Infinity,
      density: -1e308,
      diffusion: 1e308,
      airAbsorptionGainHF: Infinity,
      roomRolloffFactor: -Infinity,
    },
    0.5,
    1.0
  );
  assertAudioMappedGainsFinite(extremes, '±Infinity EFX');
  assert.equal(extremes.earlyGain, 0.0);
  assert.equal(extremes.wetGain, 0.0);
  assert.equal(extremes.dryGain, 1.0);
  assert.equal(extremes.lowpassHz, 20000);
  assert.equal(extremes.decayTime, 1.0);
  assert.equal(extremes.density, 0.0);
  assert.equal(extremes.diffusion, 1.0);
  assert.equal(extremes.airAbsorptionGainHF, 0.994);
  assert.equal(extremes.roomRolloffFactor, 0.0);

  // Negative reflections/lateReverb keep negative raw telemetry while clamping outputs to 0.
  const negGains = mapEfxToWebAudio(
    {
      reflectionsGain: -10,
      lateReverbGain: -20,
      gainHF: -1,
      decayTime: -5,
      airAbsorptionGainHF: -2,
      roomRolloffFactor: -3,
    },
    0.5,
    1.0
  );
  assertAudioMappedGainsFinite(negGains, 'negative EFX');
  assert.equal(negGains.rawEarlyGain, -5);
  assert.equal(negGains.rawLateGain, -10);
  assert.equal(negGains.rawTotalWet, -15);
  assert.equal(negGains.earlyGain, 0.0);
  assert.equal(negGains.wetGain, 0.0);
  assert.equal(negGains.dryGain, 1.0);
  assert.equal(negGains.clippedLate, false);
  assert.equal(negGains.decayTime, 0.1);
  assert.equal(negGains.airAbsorptionGainHF, 0.892);
  assert.equal(negGains.roomRolloffFactor, 0.0);
  assert.ok(Math.abs(negGains.lowpassHz - 800 * Math.pow(25, 0.001)) < 1e-9);

  // Huge finite gains clamp rawTotalWet to finite Number.MAX_VALUE while output buses stay clamped.
  const huge = mapEfxToWebAudio(
    {
      reflectionsGain: 1e308,
      lateReverbGain: 1e308,
      decayTime: Number.MAX_VALUE,
      gainHF: 1e308,
      density: Number.MAX_VALUE,
      diffusion: Number.MAX_VALUE,
      airAbsorptionGainHF: Number.MAX_VALUE,
      roomRolloffFactor: Number.MAX_VALUE,
    },
    1.0,
    1.0
  );
  assertAudioMappedGainsFinite(huge, 'huge finite EFX');
  assert.equal(Number.isFinite(huge.rawTotalWet), true);
  assert.equal(huge.rawTotalWet, Number.MAX_VALUE);
  assert.equal(huge.earlyGain, 1.0);
  assert.equal(huge.wetGain, 1.0);
  assert.equal(huge.dryGain, 0.65);
  assert.equal(huge.clippedLate, true);
  assert.equal(huge.decayTime, 20.0);
  assert.equal(huge.lowpassHz, 20000);
  assert.equal(huge.airAbsorptionGainHF, 1.0);
  assert.equal(huge.roomRolloffFactor, 10.0);

  // Negative zero and non-object efx values.
  const negZero = mapEfxToWebAudio({ reflectionsGain: -0, lateReverbGain: -0 }, -0, -0);
  assertAudioMappedGainsFinite(negZero, '-0 EFX');
  assert.equal(negZero.wetGain, 0.0);
  assert.equal(negZero.dryGain, 1.0);

  for (const nonObj of [undefined, 42, 'reverb', true, []]) {
    const res = mapEfxToWebAudio(nonObj);
    assertAudioMappedGainsFinite(res, `non-object ${String(nonObj)}`);
    assert.equal(res.wetGain, 0.0);
    assert.equal(res.dryGain, 1.0);
  }
});

test('sampleFootstep handles NaN, ±Infinity, negative, huge inputs, and extreme rng/wav counts', () => {
  const resolver = createFootstepResolver(MIN_FOOTSTEP_MAP);

  // velocityNorm edge cases: non-finite/negative -> 0; huge -> clamped to 1.
  for (const badVel of [Infinity, -Infinity, -1.0, -1e308, -0, null, '1.0']) {
    const s = resolver.sampleFootstep('grate', () => 0.5, badVel);
    assert.equal(s.volume, 0.0, `velocityNorm=${String(badVel)}`);
    assert.equal(s.rawVolume, 0.0, `velocityNorm=${String(badVel)}`);
    assert.equal(s.clipped, false);
  }
  const hugeVel = resolver.sampleFootstep('grate', () => 0.5, 1e308);
  assert.ok(Math.abs(hugeVel.rawVolume - 1.12) < 1e-12);
  assert.ok(Math.abs(hugeVel.volume - 1.12 * FOOTSTEP_BUS_HEADROOM) < 1e-12);

  // busHeadroom edge cases: non-finite falls back to 0.8; negative -> 0; huge -> volume clamped to 1.
  for (const badHeadroom of [Number.NaN, Infinity, -Infinity, null, '0.5']) {
    const s = resolver.sampleFootstep('metal', () => 0.5, 1.0, badHeadroom);
    assert.ok(Math.abs(s.volume - 1.05 * FOOTSTEP_BUS_HEADROOM) < 1e-12, `headroom=${String(badHeadroom)}`);
    assert.equal(s.clipped, false);
  }
  for (const zeroHeadroom of [0.0, -1.0, -1e308]) {
    const s = resolver.sampleFootstep('grate', () => 0.5, 1.0, zeroHeadroom);
    assert.equal(s.volume, 0.0);
    assert.equal(s.clipped, false);
  }
  const hugeHeadroom = resolver.sampleFootstep('grate', () => 0.5, 1.0, 1e308);
  assert.equal(hugeHeadroom.volume, 1.0);
  assert.equal(hugeHeadroom.clipped, true);

  // rng boundary and out-of-range outputs.
  const exactOne = resolver.sampleFootstep('grate', () => 1.0, 1.0);
  assert.equal(exactOne.variantIndex, 8);
  assert.ok(Math.abs(exactOne.pitch - 1.06) < 1e-12);

  const negRng = resolver.sampleFootstep('grate', () => -10.0, 1.0);
  assert.equal(negRng.variantIndex, 1);
  assert.ok(Math.abs(negRng.pitch - 0.94) < 1e-12);
  assert.ok(Math.abs(negRng.rawVolume - 1.12 * 0.9) < 1e-12);
  assert.ok(Math.abs(negRng.volume - 1.12 * 0.9 * FOOTSTEP_BUS_HEADROOM) < 1e-12);
  assert.equal(negRng.clipped, false);

  const highRng = resolver.sampleFootstep('grate', () => 10.0, 1.0);
  assert.equal(highRng.variantIndex, 8);
  assert.ok(Math.abs(highRng.pitch - 1.06) < 1e-12);
  assert.ok(Math.abs(highRng.rawVolume - 1.12 * 1.1) < 1e-12);
  assert.ok(Math.abs(highRng.volume - 1.12 * 1.1 * FOOTSTEP_BUS_HEADROOM) < 1e-12);
  assert.equal(highRng.clipped, false);

  for (const [label, fn] of [
    ['+Infinity', () => Infinity],
    ['-Infinity', () => -Infinity],
    ['NaN', () => Number.NaN],
  ]) {
    const sanitized = resolver.sampleFootstep('grate', fn, 1.0);
    assert.equal(sanitized.variantIndex, 5, label);
    assert.equal(sanitized.pitch, 1.0, label);
    assert.ok(Math.abs(sanitized.rawVolume - 1.12) < 1e-12, label);
    assert.ok(Math.abs(sanitized.volume - 1.12 * FOOTSTEP_BUS_HEADROOM) < 1e-12, label);
    assert.equal(sanitized.clipped, false, label);
  }

  // Prototype-pollution surface names and malformed surfaceName inputs fall back to stone.
  for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', '', null, undefined, 123]) {
    const s = resolver.sampleFootstep(name, () => 0.5, 1.0);
    assert.equal(s.surface, 'stone', `surfaceName=${String(name)}`);
  }

  // Degenerate swg_sample_wav_count and huge impact_gain.
  const customResolver = createFootstepResolver({
    fallback_surface: 'tiny',
    surface_classes: {
      tiny: {
        acoustic_class: 'tiny',
        swg_sample_token: 'tiny',
        swg_sample_wav_count: 0,
        steam_audio_material: 'rock',
        acoustic_material: { impact_gain: 1e308, pitch_jitter: 0.0, lowpass_hz: 1000 },
      },
      neg_wav: {
        acoustic_class: 'neg_wav',
        swg_sample_token: 'neg',
        swg_sample_wav_count: -5,
        steam_audio_material: 'rock',
        acoustic_material: { impact_gain: 0.5, pitch_jitter: 0.0, lowpass_hz: 1000 },
      },
      nan_wav: {
        acoustic_class: 'nan_wav',
        swg_sample_token: 'nan',
        swg_sample_wav_count: Number.NaN,
        steam_audio_material: 'rock',
        acoustic_material: { impact_gain: 0.5, pitch_jitter: 0.0, lowpass_hz: 1000 },
      },
      frac_wav: {
        acoustic_class: 'frac_wav',
        swg_sample_token: 'frac',
        swg_sample_wav_count: 3.9,
        steam_audio_material: 'rock',
        acoustic_material: { impact_gain: 0.5, pitch_jitter: 0.0, lowpass_hz: 1000 },
      },
    },
  });
  const hugeImpact = customResolver.sampleFootstep('tiny', () => 0.99, 1.0);
  assert.equal(hugeImpact.variantIndex, 1);
  assert.equal(hugeImpact.volume, 1.0);
  assert.equal(hugeImpact.unscaledWouldClip, true);
  assert.equal(hugeImpact.clipped, true);
  assert.equal(customResolver.sampleFootstep('neg_wav', () => 0.99, 1.0).variantIndex, 1);
  assert.equal(customResolver.sampleFootstep('nan_wav', () => 0.99, 1.0).variantIndex, 1);
  assert.equal(customResolver.sampleFootstep('frac_wav', () => 0.99, 1.0).variantIndex, 3);

  // Missing acoustic_material throws explicit error.
  const brokenResolver = createFootstepResolver({ fallback_surface: 'missing', surface_classes: {} });
  assert.throws(() => brokenResolver.sampleFootstep('nope'), /Unknown footstep surface class/);
});

test('createFootstepResolver resists prototype-pollution keys and malformed maps', () => {
  const resolver = createFootstepResolver(MIN_FOOTSTEP_MAP);

  for (const key of [
    'toString',
    'valueOf',
    'hasOwnProperty',
    'toLocaleString',
    'isPrototypeOf',
    '  __PROTO__  ',
    ' Constructor ',
    'TOSTRING',
    '',
    null,
    undefined,
    123,
  ]) {
    assert.deepEqual(
      resolver.resolveInteriorAlias(key),
      { surface: 'stone', matchedBy: 'alias-fallback' },
      `alias=${String(key)}`
    );
  }

  for (const path of [
    '__proto__',
    'constructor',
    'toString',
    'valueOf',
    'hasOwnProperty',
    'texture/__proto__.dds',
    'texture/constructor.dds',
    'texture/toString.dds',
  ]) {
    assert.deepEqual(
      resolver.resolveTexture(path),
      { surface: 'stone', matchedBy: 'fallback' },
      `path=${path}`
    );
  }

  // Inherited prototype entries in aliases, surface_classes, and prefix_lookup are ignored.
  const protoAliases = Object.create({ proto_alias: 'grate' });
  const protoClasses = Object.create({
    proto_cls: {
      texture_prefixes: ['proto_'],
      token_patterns: ['proto'],
      exclude_substrings: [],
      acoustic_material: { impact_gain: 1.0, pitch_jitter: 0.0, lowpass_hz: 1000 },
    },
  });
  protoClasses.stone = MIN_FOOTSTEP_MAP.surface_classes.stone;
  const protoPrefix = Object.create({ inherited_: 'grate' });
  const evilPrefixMap = Object.assign(protoPrefix, {
    evil_ctor_: 'constructor',
    evil_proto_: '__proto__',
  });

  const guardedResolver = createFootstepResolver({
    match_priority: ['__proto__', 'constructor', 'toString', 'proto_cls', 'stone'],
    fallback_surface: 'stone',
    interior_iff_surface_aliases: protoAliases,
    surface_classes: protoClasses,
    prefix_lookup: evilPrefixMap,
  });

  assert.deepEqual(guardedResolver.resolveInteriorAlias('proto_alias'), {
    surface: 'stone',
    matchedBy: 'alias-fallback',
  });
  assert.deepEqual(guardedResolver.resolveInteriorAlias('proto_cls'), {
    surface: 'stone',
    matchedBy: 'alias-fallback',
  });
  assert.deepEqual(guardedResolver.resolveTexture('inherited_floor.dds'), {
    surface: 'stone',
    matchedBy: 'fallback',
  });
  // prefix_lookup own keys whose target is not an own surface class fall back to fallback_surface.
  assert.deepEqual(guardedResolver.resolveTexture('evil_ctor_tile.dds'), {
    surface: 'stone',
    matchedBy: 'fallback',
  });
  assert.deepEqual(guardedResolver.resolveTexture('evil_proto_tile.dds'), {
    surface: 'stone',
    matchedBy: 'fallback',
  });

  // Own "__proto__" key parsed from JSON in aliases/classes stays isolated from Object.prototype.
  const jsonMap = JSON.parse(
    '{"fallback_surface":"stone","interior_iff_surface_aliases":{"__proto__":"grate"},"surface_classes":{"stone":{"acoustic_class":"stone"}}}'
  );
  const jsonResolver = createFootstepResolver(jsonMap);
  assert.deepEqual(jsonResolver.resolveInteriorAlias('__proto__'), {
    surface: 'grate',
    matchedBy: 'alias:__proto__',
  });

  // Malformed resolver inputs never throw.
  for (const bad of [null, undefined, 42, 'bad', [], { match_priority: 'nope', surface_classes: 'nope', fallback_surface: 123 }]) {
    const r = createFootstepResolver(bad);
    assert.deepEqual(r.resolveTexture('metal_plate.dds'), { surface: 'stone', matchedBy: 'fallback' });
    assert.deepEqual(r.resolveInteriorAlias('rock'), { surface: 'stone', matchedBy: 'alias-fallback' });
  }

  assertCleanObjectPrototype('audio-zones');
});

test('normalizeTextureBasename handles huge, empty, whitespace, unicode, dotfile, and Windows/UNC paths', () => {
  assert.equal(normalizeTextureBasename(undefined), '');
  assert.equal(normalizeTextureBasename(12345), '12345');
  assert.equal(normalizeTextureBasename(false), 'false');
  assert.equal(normalizeTextureBasename('   '), '   '); // audio-zones does not trim

  // Windows drive letters, UNC paths, mixed slashes, trailing slashes.
  assert.equal(normalizeTextureBasename('C:\\SWG\\Texture\\Floor\\GRATE_01.DDS'), 'grate_01');
  assert.equal(normalizeTextureBasename('\\\\server\\share\\dir\\My.Tex.01.DDS'), 'my.tex.01');
  assert.equal(normalizeTextureBasename('C:\\assets/sub\\\\dir///Rock.02.dds'), 'rock.02');
  assert.equal(normalizeTextureBasename('texture/floor/'), '');
  assert.equal(normalizeTextureBasename('C:\\floor\\'), '');

  // Dotfiles (audio-zones uses dot >= 0, stripping leading-dot basenames to '').
  assert.equal(normalizeTextureBasename('.dds'), '');
  assert.equal(normalizeTextureBasename('.hidden'), '');
  assert.equal(normalizeTextureBasename('dir/.hidden.dds'), '.hidden');
  assert.equal(normalizeTextureBasename('dir/a.b.c.dds'), 'a.b.c');

  // Unicode & control characters.
  assert.equal(normalizeTextureBasename('Texture\\Été\\Café_Grate.DDS'), 'café_grate');
  assert.equal(normalizeTextureBasename('texture/砂_ground.dds'), '砂_ground');
  assert.equal(normalizeTextureBasename('tex/🌿_leaf.dds'), '🌿_leaf');
  assert.equal(normalizeTextureBasename('dir/Straße.dds'), 'straße');
  assert.equal(normalizeTextureBasename('dir/İSTANBUL.DDS'), 'İSTANBUL'.toLowerCase());
  assert.equal(normalizeTextureBasename('dir/a\0b.dds'), 'a\0b');

  // Huge paths & stems.
  const nestedPath = `${'dir/'.repeat(5000)}TILE_01.DDS`;
  assert.equal(normalizeTextureBasename(nestedPath), 'tile_01');
  const hugeStemWithExt = `${'a'.repeat(100000)}.DDS`;
  assert.equal(normalizeTextureBasename(hugeStemWithExt).length, 100000);
  const hugeStemRaw = 'Z'.repeat(100000);
  assert.equal(normalizeTextureBasename(hugeStemRaw), 'z'.repeat(100000));
});

// ---------------------------------------------------------------------------
// pbr-profile.mjs edge cases
// ---------------------------------------------------------------------------

test('pbr-profile helpers handle NaN, ±Infinity, negative, huge, unicode, and Windows-path inputs', () => {
  // normalizeTextureStem trims whitespace and keeps dot===0 stems (unlike audio-zones dot>=0).
  assert.equal(normalizeTextureStem('  C:\\SWG\\Texture\\ROCK_01.DDS  '), 'rock_01');
  assert.equal(normalizeTextureStem('\\\\server\\share\\dir\\My.Tex.01.DDS'), 'my.tex.01');
  assert.equal(normalizeTextureStem('texture/floor/'), '');
  assert.equal(normalizeTextureStem('.dds'), '.dds');
  assert.equal(normalizeTextureStem('.hidden'), '.hidden');
  assert.equal(normalizeTextureStem('dir/.hidden.dds'), '.hidden');
  assert.equal(normalizeTextureStem('Texture\\Été\\🌿_Leaf.DDS'), '🌿_leaf');
  assert.equal(normalizeTextureStem('texture/砂_ground.dds'), '砂_ground');
  assert.equal(normalizeTextureStem(undefined), '');
  assert.equal(normalizeTextureStem(123), '123');
  assert.equal(normalizeTextureStem(`${'d/'.repeat(5000)}FERN_A1.DDS`), 'fern_a1');
  assert.equal(normalizeTextureStem(`${'B'.repeat(100000)}.DDS`).length, 100000);

  // clampRoughness extreme values.
  assert.equal(clampRoughness(Infinity), 0.68);
  assert.equal(clampRoughness(-Infinity), 0.68);
  assert.equal(clampRoughness(-1.0), PBR_ROUGHNESS_MIN);
  assert.equal(clampRoughness(-1e308), PBR_ROUGHNESS_MIN);
  assert.equal(clampRoughness(-0), PBR_ROUGHNESS_MIN);
  assert.equal(clampRoughness(1e308), PBR_ROUGHNESS_MAX);
  assert.equal(clampRoughness(Number.MAX_VALUE), PBR_ROUGHNESS_MAX);
  assert.equal(clampRoughness(Number.MIN_VALUE), PBR_ROUGHNESS_MIN);
  assert.equal(clampRoughness(Number.EPSILON), PBR_ROUGHNESS_MIN);
  assert.equal(clampRoughness(undefined), 0.68);
  assert.equal(clampRoughness(null), 0.68);
  assert.equal(clampRoughness('0.2'), 0.68);
  assert.equal(clampRoughness({}), 0.68);

  // computeEffectiveF0 extreme / malformed values.
  const badMetal = computeEffectiveF0({ metallic: Number.NaN, F0: Infinity, F0_from_albedo: false });
  assert.equal(badMetal.fresnelPath, 'dielectric');
  assert.deepEqual(badMetal.effectiveF0, [0.04, 0.04, 0.04]);

  const hugeMetal = computeEffectiveF0(
    { metallic: 1e308, F0: -5, F0_from_albedo: true },
    [-2.0, Number.NaN, 1e308, 0.99]
  );
  assert.equal(hugeMetal.fresnelPath, 'metallic_albedo');
  // dielectricF0 clamps to 0, metallic clamps to 1 -> each channel clamps to [0,1] (NaN -> dielectricF0=0).
  assert.deepEqual(hugeMetal.effectiveF0, [0.0, 0.0, 1.0]);

  const infAlbedo = computeEffectiveF0(
    { metallic: 0.5, F0: 0.04, F0_from_albedo: true },
    [Infinity, -Infinity, 0.5]
  );
  assert.deepEqual(infAlbedo.effectiveF0, [0.04, 0.04, 0.27]);

  const shortAlbedo = computeEffectiveF0(
    { metallic: 1.0, F0: 0.2, F0_from_albedo: true },
    [0.9]
  );
  assert.deepEqual(shortAlbedo.effectiveF0, [0.2, 0.2, 0.2]);

  const nonBoolFlag = computeEffectiveF0({ metallic: 0.5, F0: 0.0, F0_from_albedo: 'true' });
  assert.equal(nonBoolFlag.fresnelPath, 'dielectric_partial_metal');
  assert.equal(nonBoolFlag.requiresMetallicPath, true);
  assert.equal(nonBoolFlag.partialMetallicAdvisory, true);
  assert.equal(nonBoolFlag.e510SpecScalar, 0.0);
  assert.equal(nonBoolFlag.reflectance, 0.0);

  const highF0 = computeEffectiveF0({ metallic: 0.0, F0: 1e308 });
  assert.equal(highF0.e510SpecScalar, 1.0);
  assert.equal(highF0.reflectance, 1.0);

  // resolveAlphaState malformed inputs.
  for (const bad of [undefined, [], 'cutout', { alphaCutout: 'true', blendModeHint: 'CUTOUT' }, { alphaCutout: 1, blendModeHint: 42 }]) {
    const a = resolveAlphaState(bad);
    assert.equal(a.alphaCutout, false);
    assert.equal(a.effectiveBlendMode, 'opaque');
    assert.equal(a.surfaceClass, 0);
  }
  assert.equal(resolveAlphaState({ alphaCutout: true, blendModeHint: 'additive' }).effectiveBlendMode, 'additive');
  assert.equal(resolveAlphaState({ alphaCutout: true, blendModeHint: 'cutout' }).blendModeMismatchFixed, false);
  assert.equal(resolveAlphaState({ alphaCutout: false, blendModeHint: 'cutout' }).surfaceClass, 1);
  assert.equal(resolveAlphaState({ alphaCutout: false, blendModeHint: 'translucent' }).surfaceClass, 1);
});

test('createPbrProfileResolver clamps extreme numeric fields, deltas, and priorities', () => {
  const resolver = createPbrProfileResolver({
    families: {
      default_dielectric: {
        id: 0,
        roughness: Number.NaN,
        metallic: Infinity,
        F0: -Infinity,
        sss: -5,
        sss_radius_rgb: [Number.NaN, Infinity, -Infinity],
        coat: 1e308,
        clearCoatRoughness: -1.0,
        sheen: 2.5,
        sheenRoughness: 0.0,
        anisotropy: -0.5,
        thinFilmWeight: 99.0,
        emissiveScale: 1e308,
      },
    },
    pattern_rules: [
      { priority: Infinity, family: 'default_dielectric', regex: 'inf_' },
      { priority: -Infinity, family: 'default_dielectric', regex: 'neginf_' },
      { priority: Number.NaN, family: 'default_dielectric', regex: 'nan_' },
    ],
    swg_shader_tag_hints: {
      HUGE_POS: { roughness_delta: 1e308, coat_bias: 1e308, anisotropy_bias: 1e308, emissiveScale: 1e308, thinFilmWeight: 1e308 },
      HUGE_NEG: { roughness_delta: -1e308, coat_bias: -1e308, anisotropy_bias: -1e308, emissiveScale: -5, thinFilmWeight: -5 },
      NON_FIN: { roughness_delta: Number.NaN, coat_bias: Infinity, anisotropy_bias: -Infinity, emissiveScale: Infinity, thinFilmWeight: Number.NaN },
    },
    pixel_program_rules: [
      { contains: 'psh_neg', roughness_delta: -1e308, coat_bias: -1e308 },
      { contains: 'psh_aniso', anisotropy_bias: 1e308, roughness_delta: 1e308 },
      { contains: 'psh_emit', emissiveScale: 1e308 },
    ],
  });

  const base = resolver.resolve('plain');
  assert.equal(base.roughness, 0.68);
  assert.equal(base.metallic, 0.0);
  assert.equal(base.F0, 0.04);
  assert.equal(base.sss, 0.0);
  assert.deepEqual(base.sss_radius_rgb, [0, 0, 0]);
  assert.equal(base.coat, 1.0);
  assert.equal(base.clearCoatRoughness, PBR_ROUGHNESS_MIN);
  assert.equal(base.sheen, 1.0);
  assert.equal(base.sheenRoughness, 0.05);
  assert.equal(base.anisotropy, 0.0);
  assert.equal(base.thinFilmWeight, 1.0);
  assert.equal(base.emissiveScale, EMISSIVE_SCALE_MAX);
  for (const field of ['coat', 'sss', 'clearCoatRoughness', 'sheen', 'sheenRoughness', 'anisotropy', 'thinFilmWeight', 'emissiveScale']) {
    assert.ok(base.clampedFields.includes(field), `missing ${field} in clampedFields`);
  }

  // resolveFamily shares the full scalar clamp helper with resolve().
  const fam = resolver.resolveFamily('default_dielectric');
  assert.equal(fam.coat, 1.0);
  assert.equal(fam.emissiveScale, EMISSIVE_SCALE_MAX);

  const pos = resolver.resolve('plain', { shaderTags: ['HUGE_POS'] });
  assert.equal(pos.roughness, PBR_ROUGHNESS_MAX);
  // base.coat (1e308) + coat_bias (1e308) overflows to +Infinity; clampField() clamps to hi (1.0).
  assert.equal(pos.coat, 1.0);
  assert.ok(pos.clampedFields.includes('coat'));
  assert.equal(pos.anisotropy, 1.0);
  assert.equal(pos.emissiveScale, EMISSIVE_SCALE_MAX);
  assert.equal(pos.thinFilmWeight, 1.0);

  const neg = resolver.resolve('plain', { shaderTags: ['HUGE_NEG'] });
  assert.equal(neg.roughness, PBR_ROUGHNESS_MIN);
  assert.equal(neg.coat, 0.0);
  assert.equal(neg.anisotropy, 0.0);
  assert.equal(neg.emissiveScale, EMISSIVE_SCALE_MAX);

  const nonFin = resolver.resolve('plain', { shaderTags: ['NON_FIN'] });
  assert.equal(nonFin.roughness, 0.68);
  assert.equal(nonFin.coat, 1.0);
  assert.equal(nonFin.emissiveScale, EMISSIVE_SCALE_MAX);

  const psh = resolver.resolve('plain', { pixelProgram: 'psh_neg_psh_aniso_psh_emit' });
  assert.equal(psh.roughness, PBR_ROUGHNESS_MIN);
  assert.equal(psh.coat, 0.0);
  assert.equal(psh.anisotropy, 1.0);
  assert.equal(psh.emissiveScale, EMISSIVE_SCALE_MAX);
});

test('validateSidecar and resolver resist prototype-pollution keys across families, aliases, overrides, tags, and rules', () => {
  const pollutedJson = JSON.parse(`{
    "families": {
      "default_dielectric": { "roughness": 0.5, "metallic": 0.0 },
      "__proto__": { "roughness": "bad", "blendModeHint": "invalid" },
      "constructor": { "roughness": 0.01 },
      "toString": { "metallic": 2.0 }
    },
    "family_aliases": {
      "__proto__": "missing",
      "constructor": "default_dielectric",
      "toString": "nope"
    },
    "curated_overrides": {
      "__proto__": { "family": "missing" },
      "constructor": { "family": "default_dielectric", "roughness": 0.5 },
      "toString": { "family": "default_dielectric", "emissiveScale": null }
    },
    "pattern_rules": [
      { "priority": 1, "family": "__proto__", "regex": "a" },
      { "priority": 2, "family": "hasOwnProperty", "regex": "b" },
      { "priority": 3, "family": "valueOf", "regex": "c" }
    ],
    "swg_shader_tag_hints": {
      "__proto__": { "roughness_delta": 0.9 },
      "constructor": { "coat_bias": 1.0 },
      "toString": { "emissiveScale": 9.0 }
    }
  }`);

  const report = validateSidecar(pollutedJson);
  assert.equal(report.ok, false);
  assert.ok(report.errors.some((e) => e.includes('family "__proto__".roughness')));
  assert.ok(report.errors.some((e) => e.includes('family "constructor".roughness')));
  assert.ok(report.errors.some((e) => e.includes('family "toString".metallic')));
  assert.ok(report.errors.some((e) => e.includes('alias "__proto__"')));
  assert.ok(report.errors.some((e) => e.includes('alias "toString"')));
  assert.ok(report.errors.some((e) => e.includes('override "__proto__"')));
  assert.ok(report.errors.some((e) => e.includes('override "toString".emissiveScale')));
  assert.ok(report.errors.some((e) => e.includes('pattern_rules[1] references unknown family "hasOwnProperty"')));
  assert.ok(report.errors.some((e) => e.includes('pattern_rules[2] references unknown family "valueOf"')));

  // Standard sidecar rejects prototype keys in resolveFamily, shaderTags, and pixelProgram.
  const std = createPbrProfileResolver(MIN_PBR_SIDECAR);
  for (const key of ['toString', 'valueOf', 'hasOwnProperty', 'toLocaleString', 'isPrototypeOf']) {
    assert.equal(std.resolveFamily(key).family, 'default_dielectric');
  }
  const tagCheck = std.resolve('mystery', {
    shaderTags: ['__proto__', 'constructor', 'toString', 'TOSTRING', 'valueOf', 'hasOwnProperty', 'prototype'],
  });
  assert.deepEqual(tagCheck.appliedTags, []);
  assert.equal(tagCheck.family, 'default_dielectric');

  // Null-prototype tagHints table stores __PROTO__ safely without touching Object.prototype.
  const tagResolver = createPbrProfileResolver(pollutedJson);
  const res = tagResolver.resolve('plain', { shaderTags: ['__proto__', 'constructor', 'toString'] });
  assert.deepEqual(res.appliedTags, ['__PROTO__', 'CONSTRUCTOR', 'TOSTRING']);
  assert.equal(res.roughness, 1.0);
  assert.equal(res.coat, 1.0);
  assert.equal(res.emissiveScale, 9.0);

  // pixel_program_rules with prototype-like substrings only match literally.
  const pshResolver = createPbrProfileResolver({
    ...MIN_PBR_SIDECAR,
    pixel_program_rules: [
      { contains: '__proto__', emissiveScale: 3.0 },
      { contains: 'constructor', coat_bias: 0.5 },
      { contains: 'toString', roughness_delta: -0.2 },
    ],
  });
  assert.deepEqual(pshResolver.resolve('plain', { pixelProgram: 'plain_ps20.psh' }).appliedPixelRules, []);
  assert.deepEqual(
    pshResolver.resolve('plain', { pixelProgram: 'debug_tostring_ps20.psh' }).appliedPixelRules,
    ['toString']
  );

  // validateSidecar() guards finiteness, range checks, and blendModeHint with Object.hasOwn,
  // so inherited prototype properties are ignored consistently.
  const protoFam = Object.create({ roughness: Number.NaN, metallic: 9.0, blendModeHint: 'bogus' });
  protoFam.display_name = 'clean';
  const protoReport = validateSidecar({ families: { default_dielectric: protoFam } });
  assert.equal(protoReport.ok, true);
  assert.deepEqual(protoReport.errors, []);

  const protoRoughFam = Object.create({ roughness: 5.0 });
  protoRoughFam.display_name = 'clean';
  const protoRoughReport = validateSidecar({ families: { default_dielectric: protoRoughFam } });
  assert.equal(protoRoughReport.ok, true);
  assert.deepEqual(protoRoughReport.errors, []);

  assertCleanObjectPrototype('pbr-profile');
});

test('validateSidecar and createPbrProfileResolver survive cyclic, deeply nested, and wrong-typed sidecars', () => {
  // Cyclic sidecar references must not trigger infinite recursion.
  const cyclic = {
    families: {
      default_dielectric: { roughness: 0.5, metallic: 0.0 },
    },
    curated_overrides: {
      cyc: { family: 'default_dielectric', roughness: 0.25 },
    },
    pattern_rules: [
      { priority: 1, family: 'default_dielectric', regex: 'cyc_' },
    ],
  };
  cyclic.self = cyclic;
  cyclic.families.default_dielectric.self = cyclic;
  cyclic.curated_overrides.cyc.self = cyclic.curated_overrides.cyc;
  cyclic.pattern_rules[0].self = cyclic.pattern_rules[0];
  cyclic.metadata = makeDeepObject(250);
  cyclic.families.default_dielectric.extra = makeDeepObject(250);
  cyclic.curated_overrides.cyc.extra = makeDeepObject(250);

  const cycReport = validateSidecar(cyclic);
  assert.equal(cycReport.ok, true);
  assert.deepEqual(cycReport.errors, []);

  const cycResolver = createPbrProfileResolver(cyclic);
  assert.equal(cycResolver.resolve('cyc_item').roughness, 0.25);
  assert.deepEqual(cycResolver.compileErrors, []);

  // Direct top-level cycle where families === sidecar also terminates safely.
  const selfFamilies = {};
  selfFamilies.families = selfFamilies;
  const selfFamReport = validateSidecar(selfFamilies);
  assert.equal(selfFamReport.ok, true);
  assert.equal(createPbrProfileResolver(selfFamilies).resolve('x').family, 'default_dielectric');

  // Non-plain top-level values.
  for (const nonPlain of [null, undefined, 0, 'sidecar', true, [], () => {}]) {
    const r = validateSidecar(nonPlain);
    assert.equal(r.ok, false);
    assert.deepEqual(r.errors, ['sidecar must be a plain object']);
    assert.equal(createPbrProfileResolver(nonPlain).resolve('x').family, 'default_dielectric');
  }

  // Note: isPlainObject() treats Date/RegExp/Map/Set as objects, failing with empty families.
  for (const builtIn of [new Date(), /abc/, new Map(), new Set()]) {
    const r = validateSidecar(builtIn);
    assert.equal(r.ok, false);
    assert.deepEqual(r.errors, ['sidecar.families is empty']);
  }

  // Wrong-typed sections and entries.
  const wrongSections = {
    families: [],
    family_aliases: 'bad',
    curated_overrides: 42,
    pattern_rules: { 0: {} },
    swg_shader_tag_hints: [],
    pixel_program_rules: 'bad',
  };
  assert.equal(validateSidecar(wrongSections).ok, false);
  assert.equal(createPbrProfileResolver(wrongSections).resolve('x').family, 'default_dielectric');

  const wrongEntries = {
    families: {
      default_dielectric: {
        id: Number.NaN,
        display_name: 123,
        roughness: 0.5,
        F0_from_albedo: 'yes',
        specMapInvertToRoughness: 0,
        alphaCutout: 1,
        blendModeHint: 123,
        sss_radius_rgb: 'rgb',
      },
      not_an_obj: 'bad',
    },
    family_aliases: { bad_target: 123 },
    curated_overrides: { not_an_obj: null, bad_fam: { family: 42 } },
    pattern_rules: [null, { regex: 123, family: 'default_dielectric' }, { regex: 'ok', family: 'missing' }, { regex: '[bad', family: 'default_dielectric' }],
    swg_shader_tag_hints: { BAD: 'not-an-obj' },
    pixel_program_rules: [null, { contains: '' }, { contains: 123 }],
  };
  const entryReport = validateSidecar(wrongEntries);
  assert.equal(entryReport.ok, false);
  assert.ok(entryReport.errors.some((e) => e.includes('family "not_an_obj" is not an object')));
  assert.ok(entryReport.errors.some((e) => e.includes('blendModeHint="123" is invalid')));
  assert.ok(entryReport.errors.some((e) => e.includes('alias "bad_target"')));
  assert.ok(entryReport.errors.some((e) => e.includes('override "not_an_obj" is not an object')));
  assert.ok(entryReport.errors.some((e) => e.includes('override "bad_fam"')));
  assert.ok(entryReport.errors.some((e) => e.includes('pattern_rules[0] missing regex string')));
  assert.ok(entryReport.errors.some((e) => e.includes('pattern_rules[1] missing regex string')));
  assert.ok(entryReport.errors.some((e) => e.includes('pattern_rules[2] references unknown family "missing"')));
  assert.ok(entryReport.errors.some((e) => e.includes('pattern_rules[3] invalid regex')));

  const entryResolver = createPbrProfileResolver(wrongEntries);
  assert.equal(entryResolver.compileErrors.length, 2);
  const safeRes = entryResolver.resolve('stem', {
    shaderTags: 'EMIS',
    pixelProgram: 123,
    albedoLinear: 'white',
  });
  assert.equal(safeRes.family, 'default_dielectric');
  assert.equal(safeRes.display_name, 'default_dielectric');
  assert.equal(safeRes.F0_from_albedo, false);
  assert.equal(safeRes.specMapInvertToRoughness, true);
  assert.equal(safeRes.alphaCutout, false);
  assert.equal(safeRes.blendModeHint, 'opaque');
  assert.deepEqual(safeRes.sss_radius_rgb, [0, 0, 0]);
  assert.equal(entryResolver.resolve('stem', null).family, 'default_dielectric');
});

test('extreme c7.w marker values honor exact ±0.01 tolerance and ignore non-finite or non-numeric values', () => {
  // Strictly inside tolerance (< 0.01) matches.
  assert.equal(matchShaderFoliageMarker(SWG_LEAF_MARKER + 0.0099), 'leaf');
  assert.equal(matchShaderFoliageMarker(SWG_LEAF_MARKER - 0.0099), 'leaf');
  assert.equal(matchShaderFoliageMarker(SWG_CANOPY_MARKER + 0.0099), 'canopy');
  assert.equal(matchShaderFoliageMarker(SWG_CANOPY_MARKER - 0.0099), 'canopy');

  // Strictly outside tolerance (>= 0.01) returns null.
  assert.equal(matchShaderFoliageMarker(-37.0101), null);
  assert.equal(matchShaderFoliageMarker(-36.9899), null);
  assert.equal(matchShaderFoliageMarker(-38.0101), null);
  assert.equal(matchShaderFoliageMarker(-37.9899), null);
  assert.equal(matchShaderFoliageMarker(-37.5), null);

  // Extreme numeric values never falsely trigger foliage markers.
  for (const extreme of [
    Infinity,
    -Infinity,
    Number.MAX_VALUE,
    -Number.MAX_VALUE,
    Number.MIN_VALUE,
    -Number.MIN_VALUE,
    1e308,
    -1e308,
    Number.MAX_SAFE_INTEGER,
    Number.MIN_SAFE_INTEGER,
    0,
    -0,
    37,
    38,
    -370,
    -380,
    -37000,
  ]) {
    assert.equal(matchShaderFoliageMarker(extreme), null, `c7w=${String(extreme)}`);
  }

  // Non-number types return null without throwing.
  for (const badType of ['-37', '-38', null, false, true, {}, [-37], Symbol('c7w')]) {
    assert.equal(matchShaderFoliageMarker(badType), null, `type=${typeof badType}`);
  }

  const resolver = createPbrProfileResolver(MIN_PBR_SIDECAR);

  // Extreme c7.w never overrides curated/pattern rules.
  for (const bad of [Infinity, -Infinity, -1e308, '-37', -37.5]) {
    assert.equal(resolver.resolve('chrome', { c7w: bad }).family, 'metal');
    assert.equal(resolver.resolve('metal_plate', { c7w: bad }).family, 'metal');
    assert.equal(resolver.resolve('unknown_stem', { c7w: bad }).family, 'default_dielectric');
  }

  // Near-boundary leaf and canopy markers override curated chrome and pattern metal_plate.
  const leaf = resolver.resolve('chrome', { c7w: -37.005, shaderTags: ['EMIS'] });
  assert.equal(leaf.family, 'foliage');
  assert.equal(leaf.matchedBy, 'shader_marker_leaf');
  assert.equal(leaf.matchedKey, 'c7.w=-37');
  assert.equal(leaf.leafTransmissionCandidate, true);
  assert.equal(leaf.emissiveScale, 1.8);

  const canopy = resolver.resolve('metal_plate', { c7w: -37.995 });
  assert.equal(canopy.family, 'foliage');
  assert.equal(canopy.matchedBy, 'shader_marker_canopy');
  assert.equal(canopy.matchedKey, 'c7.w=-38');
  assert.equal(canopy.leafTransmissionCandidate, true);
});

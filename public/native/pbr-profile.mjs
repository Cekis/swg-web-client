// Zero-dependency, browser-safe PBR material sidecar resolver & validator.
// Intended to live at public/native/pbr-profile.mjs and be served at /native/native-pbr-profile.mjs.
// Incorporates E5-46 verified parity fixes for pbr_materials.json (schema v1):
//   1. Clamps roughness strictly to [0.045, 1.0] (E5-25 safe range), never E5-10's
//      [0.32, 0.90] legacy clamp which clips 6 families and 23/33 curated overrides
//      (conductors, glass, eye, water, emissive, plastic_armor).
//   2. Routes F0_from_albedo=true conductors through the metallic Fresnel path
//      mix(vec3(F0), albedoLinear, metallic), never E5-10's dielectric 0.16 F0 cap.
//   3. Honors alphaCutout independently of blendModeHint (fixes alpha_hair inheriting
//      blendModeHint="opaque" from fabric while alphaCutout=true).
//   4. Prioritizes explicit shader c7.w = -37.0 (leaf) / -38.0 (canopy) markers over
//      stem regexes and substring rules (fixes 30/56 leaf & 18/36 canopy compound stems).

export const PBR_ROUGHNESS_MIN = 0.045;
export const PBR_ROUGHNESS_MAX = 1.0;
export const E510_SPEC_F0_SCALE = 0.16;
export const SWG_LEAF_MARKER = -37.0;
export const SWG_CANOPY_MARKER = -38.0;
export const EMISSIVE_SCALE_MAX = 10.0;

export const VALID_BLEND_MODES = Object.freeze(['opaque', 'cutout', 'translucent', 'additive']);

export const CHAR_CLASS_IDS = Object.freeze({
  STANDARD: 0,
  SKIN: 1,
  EYE: 2,
  HAIR: 3,
  FABRIC: 4,
  COATED: 5,
});

const CHAR_CLASS_NAMES = Object.freeze(['STANDARD', 'SKIN', 'EYE', 'HAIR', 'FABRIC', 'COATED']);

export const FAMILY_TO_CHAR_CLASS = Object.freeze({
  default_dielectric: CHAR_CLASS_IDS.STANDARD,
  metal: CHAR_CLASS_IDS.COATED,
  sandstone: CHAR_CLASS_IDS.STANDARD,
  stone: CHAR_CLASS_IDS.STANDARD,
  wood: CHAR_CLASS_IDS.STANDARD,
  fabric: CHAR_CLASS_IDS.FABRIC,
  leather: CHAR_CLASS_IDS.COATED,
  skin: CHAR_CLASS_IDS.SKIN,
  eye: CHAR_CLASS_IDS.EYE,
  foliage: CHAR_CLASS_IDS.STANDARD,
  water: CHAR_CLASS_IDS.STANDARD,
  glass: CHAR_CLASS_IDS.COATED,
  emissive: CHAR_CLASS_IDS.STANDARD,
  plastic_armor: CHAR_CLASS_IDS.COATED,
});

export const OVERRIDE_CHAR_CLASS_OVERRIDES = Object.freeze({
  alpha_hair: CHAR_CLASS_IDS.HAIR,
});

const FALLBACK_DEFAULT_DIELECTRIC = Object.freeze({
  id: 0,
  display_name: 'default_dielectric',
  roughness: 0.68,
  metallic: 0.0,
  F0: 0.04,
  F0_from_albedo: false,
  sss: 0.0,
  sss_radius_rgb: Object.freeze([0.0, 0.0, 0.0]),
  coat: 0.0,
  clearCoatRoughness: 0.25,
  sheen: 0.0,
  sheenRoughness: 0.5,
  anisotropy: 0.0,
  ior: 1.5,
  thinFilmWeight: 0.0,
  thinFilmThicknessNm: 0.0,
  thinFilmIOR: 1.45,
  emissiveScale: 0.0,
  specMapInvertToRoughness: true,
  alphaCutout: false,
  blendModeHint: 'opaque',
});

const NUMERIC_PROFILE_FIELDS = Object.freeze([
  'roughness',
  'metallic',
  'F0',
  'sss',
  'coat',
  'clearCoatRoughness',
  'sheen',
  'sheenRoughness',
  'anisotropy',
  'ior',
  'thinFilmWeight',
  'thinFilmThicknessNm',
  'thinFilmIOR',
  'emissiveScale',
]);

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v, lo, hi) {
  if (v <= lo) return lo;
  if (v >= hi) return hi;
  return v;
}

function isValidBlendMode(v) {
  return v === 'opaque' || v === 'cutout' || v === 'translucent' || v === 'additive';
}

function isPlainObject(v) {
  if (v === null || typeof v !== 'object') return false;
  try {
    if (Array.isArray(v)) return false;
    Object.getPrototypeOf(v);
    return true;
  } catch {
    return false;
  }
}

function safeStr(v) {
  if (typeof v === 'string') return v;
  if (typeof v === 'symbol') return v.toString();
  try {
    return String(v ?? '');
  } catch {
    return '';
  }
}

function ownProp(obj, key) {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

function readFinite(obj, key, fallback) {
  if (!Object.hasOwn(obj, key)) return fallback;
  const v = obj[key];
  return isFiniteNum(v) ? v : fallback;
}

function snapshotShallowObject(src) {
  if (!isPlainObject(src)) return src;
  const out = Object.create(null);
  for (const [k, v] of Object.entries(src)) {
    if (k === 'sss_radius_rgb' && Array.isArray(v)) {
      const rgb = [];
      for (let i = 0; i < Math.min(v.length, 3); i++) {
        rgb.push(Object.hasOwn(v, i) ? v[i] : undefined);
      }
      out[k] = Object.freeze(rgb);
    } else {
      out[k] = v;
    }
  }
  return Object.freeze(out);
}

/**
 * Normalize a texture path or shader stem to its lowercase basename without extension.
 *
 * @param {string} input
 * @returns {string}
 */
export function normalizeTextureStem(input) {
  if (typeof input === 'symbol') return '';
  let raw = '';
  try {
    raw = String(input ?? '');
  } catch {
    return '';
  }
  const trimmed = raw.trim();
  let slash = -1;
  for (let i = trimmed.length - 1; i >= 0; i -= 1) {
    const ch = trimmed.charCodeAt(i);
    if (ch === 47 || ch === 92) {
      slash = i;
      break;
    }
  }
  let stem = slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
  const dot = stem.lastIndexOf('.');
  if (dot > 0) stem = stem.slice(0, dot);
  return stem.toLowerCase();
}

/**
 * Clamp PBR roughness strictly to the E5-25 safe range [0.045, 1.0].
 * Never applies the legacy E5-10 [0.32, 0.90] clamp.
 *
 * @param {number} value
 * @returns {number}
 */
export function clampRoughness(value) {
  const v = isFiniteNum(value) ? value : FALLBACK_DEFAULT_DIELECTRIC.roughness;
  return clamp(v, PBR_ROUGHNESS_MIN, PBR_ROUGHNESS_MAX);
}

/**
 * Match explicit D3D9 private c7.w (materialSpec.a) foliage markers uploaded by LeafTransmission.
 *
 * @param {number} c7w
 * @returns {'leaf' | 'canopy' | null}
 */
export function matchShaderFoliageMarker(c7w) {
  if (!isFiniteNum(c7w)) return null;
  if (Math.abs(c7w - SWG_LEAF_MARKER) < 0.01) return 'leaf';
  if (Math.abs(c7w - SWG_CANOPY_MARKER) < 0.01) return 'canopy';
  return null;
}

/**
 * Compute effective specular F0 and Fresnel routing without capping conductors at E5-10's 0.16.
 *
 * @param {object} profile
 * @param {number[] | null} [albedoLinear=null]
 */
export function computeEffectiveF0(profile, albedoLinear = null) {
  const src = isPlainObject(profile) ? profile : FALLBACK_DEFAULT_DIELECTRIC;
  const metallic = clamp(readFinite(src, 'metallic', 0.0), 0.0, 1.0);
  const dielectricF0 = clamp(readFinite(src, 'F0', FALLBACK_DEFAULT_DIELECTRIC.F0), 0.0, 1.0);
  const f0FromAlbedo = ownProp(src, 'F0_from_albedo') === true;
  const requiresMetallicPath = f0FromAlbedo || metallic >= 0.5;
  const reflectance = clamp(Math.sqrt(Math.max(0.0, dielectricF0) / E510_SPEC_F0_SCALE), 0.0, 1.0);

  if (f0FromAlbedo) {
    let effectiveF0;
    if (Array.isArray(albedoLinear) && albedoLinear.length >= 3) {
      const r0 = Object.hasOwn(albedoLinear, 0) ? albedoLinear[0] : undefined;
      const r1 = Object.hasOwn(albedoLinear, 1) ? albedoLinear[1] : undefined;
      const r2 = Object.hasOwn(albedoLinear, 2) ? albedoLinear[2] : undefined;
      const c0 = isFiniteNum(r0) ? clamp(r0, 0.0, 1.0) : dielectricF0;
      const c1 = isFiniteNum(r1) ? clamp(r1, 0.0, 1.0) : dielectricF0;
      const c2 = isFiniteNum(r2) ? clamp(r2, 0.0, 1.0) : dielectricF0;
      effectiveF0 = [
        dielectricF0 + (c0 - dielectricF0) * metallic,
        dielectricF0 + (c1 - dielectricF0) * metallic,
        dielectricF0 + (c2 - dielectricF0) * metallic,
      ];
    } else {
      effectiveF0 = [dielectricF0, dielectricF0, dielectricF0];
    }
    return {
      fresnelPath: 'metallic_albedo',
      effectiveF0,
      e510SpecScalar: null,
      reflectance,
      requiresMetallicPath: true,
      partialMetallicAdvisory: false,
    };
  }

  const partialMetallicAdvisory = metallic > 0.0;
  return {
    fresnelPath: partialMetallicAdvisory ? 'dielectric_partial_metal' : 'dielectric',
    effectiveF0: [dielectricF0, dielectricF0, dielectricF0],
    e510SpecScalar: clamp(dielectricF0 / E510_SPEC_F0_SCALE, 0.0, 1.0),
    reflectance,
    requiresMetallicPath,
    partialMetallicAdvisory,
  };
}

/**
 * Resolve effective blend mode and E5-10 surfaceClass, honoring alphaCutout independently
 * of blendModeHint (fixes curated_overrides.alpha_hair inheriting "opaque" from fabric).
 *
 * @param {object} profile
 */
export function resolveAlphaState(profile) {
  const src = isPlainObject(profile) ? profile : FALLBACK_DEFAULT_DIELECTRIC;
  const alphaCutout = ownProp(src, 'alphaCutout') === true;
  const rawHintVal = ownProp(src, 'blendModeHint');
  const rawHint = isValidBlendMode(rawHintVal) ? rawHintVal : 'opaque';

  if (alphaCutout) {
    const effectiveBlendMode = rawHint === 'translucent' || rawHint === 'additive' ? rawHint : 'cutout';
    return {
      alphaCutout: true,
      blendModeHint: rawHint,
      effectiveBlendMode,
      surfaceClass: 1,
      blendModeMismatchFixed: rawHint === 'opaque',
    };
  }

  const surfaceClass = rawHint === 'cutout' || rawHint === 'translucent' ? 1 : 0;
  return {
    alphaCutout: false,
    blendModeHint: rawHint,
    effectiveBlendMode: rawHint,
    surfaceClass,
    blendModeMismatchFixed: false,
  };
}

function resolveFamilyKey(name, families, aliases) {
  if (typeof name !== 'string' || !name) return null;
  if (Object.hasOwn(families, name)) return name;
  if (Object.hasOwn(aliases, name)) {
    const target = aliases[name];
    if (typeof target === 'string' && Object.hasOwn(families, target)) return target;
  }
  return null;
}

function cloneProfileBase(src) {
  const base = { ...FALLBACK_DEFAULT_DIELECTRIC };
  if (!isPlainObject(src)) {
    base.sss_radius_rgb = [0.0, 0.0, 0.0];
    return base;
  }
  for (const key of NUMERIC_PROFILE_FIELDS) {
    if (Object.hasOwn(src, key)) {
      const val = src[key];
      if (isFiniteNum(val)) base[key] = val;
    }
  }
  if (Object.hasOwn(src, 'id')) {
    const srcId = src.id;
    if (isFiniteNum(srcId)) base.id = srcId;
  }
  const displayName = ownProp(src, 'display_name');
  if (typeof displayName === 'string') {
    base.display_name = displayName;
  }
  const f0FromAlbedo = ownProp(src, 'F0_from_albedo');
  if (typeof f0FromAlbedo === 'boolean') {
    base.F0_from_albedo = f0FromAlbedo;
  }
  const specMapInvert = ownProp(src, 'specMapInvertToRoughness');
  if (typeof specMapInvert === 'boolean') {
    base.specMapInvertToRoughness = specMapInvert;
  }
  const alphaCutout = ownProp(src, 'alphaCutout');
  if (typeof alphaCutout === 'boolean') {
    base.alphaCutout = alphaCutout;
  }
  const blendModeHint = ownProp(src, 'blendModeHint');
  if (isValidBlendMode(blendModeHint)) {
    base.blendModeHint = blendModeHint;
  }
  const sssRaw = ownProp(src, 'sss_radius_rgb');
  if (Array.isArray(sssRaw) && sssRaw.length >= 3) {
    const r0 = Object.hasOwn(sssRaw, 0) ? sssRaw[0] : undefined;
    const r1 = Object.hasOwn(sssRaw, 1) ? sssRaw[1] : undefined;
    const r2 = Object.hasOwn(sssRaw, 2) ? sssRaw[2] : undefined;
    base.sss_radius_rgb = [
      isFiniteNum(r0) ? r0 : 0.0,
      isFiniteNum(r1) ? r1 : 0.0,
      isFiniteNum(r2) ? r2 : 0.0,
    ];
  } else {
    base.sss_radius_rgb = [0.0, 0.0, 0.0];
  }
  return base;
}

function mergeOverride(base, overrideObj) {
  const out = cloneProfileBase(base);
  if (!isPlainObject(overrideObj)) return out;
  for (const key of NUMERIC_PROFILE_FIELDS) {
    if (Object.hasOwn(overrideObj, key)) {
      const val = overrideObj[key];
      if (isFiniteNum(val)) out[key] = val;
    }
  }
  for (const key of ['F0_from_albedo', 'specMapInvertToRoughness', 'alphaCutout']) {
    const val = ownProp(overrideObj, key);
    if (typeof val === 'boolean') {
      out[key] = val;
    }
  }
  const blendModeHint = ownProp(overrideObj, 'blendModeHint');
  if (isValidBlendMode(blendModeHint)) {
    out.blendModeHint = blendModeHint;
  }
  const sssRaw = ownProp(overrideObj, 'sss_radius_rgb');
  if (Array.isArray(sssRaw) && sssRaw.length >= 3) {
    const r0 = Object.hasOwn(sssRaw, 0) ? sssRaw[0] : undefined;
    const r1 = Object.hasOwn(sssRaw, 1) ? sssRaw[1] : undefined;
    const r2 = Object.hasOwn(sssRaw, 2) ? sssRaw[2] : undefined;
    out.sss_radius_rgb = [
      isFiniteNum(r0) ? r0 : 0.0,
      isFiniteNum(r1) ? r1 : 0.0,
      isFiniteNum(r2) ? r2 : 0.0,
    ];
  }
  return out;
}

function copyNormalizedProfile(src) {
  const rgb = src.sss_radius_rgb;
  return {
    id: src.id,
    display_name: src.display_name,
    roughness: src.roughness,
    metallic: src.metallic,
    F0: src.F0,
    F0_from_albedo: src.F0_from_albedo,
    sss: src.sss,
    sss_radius_rgb: [rgb[0], rgb[1], rgb[2]],
    coat: src.coat,
    clearCoatRoughness: src.clearCoatRoughness,
    sheen: src.sheen,
    sheenRoughness: src.sheenRoughness,
    anisotropy: src.anisotropy,
    ior: src.ior,
    thinFilmWeight: src.thinFilmWeight,
    thinFilmThicknessNm: src.thinFilmThicknessNm,
    thinFilmIOR: src.thinFilmIOR,
    emissiveScale: src.emissiveScale,
    specMapInvertToRoughness: src.specMapInvertToRoughness,
    alphaCutout: src.alphaCutout,
    blendModeHint: src.blendModeHint,
  };
}

function clampField(obj, field, lo, hi, clampedFields) {
  const v = obj[field];
  if (typeof v !== 'number' || Number.isNaN(v)) {
    obj[field] = lo;
    return;
  }
  const clamped = clamp(v, lo, hi);
  if (clamped !== v) clampedFields.push(field);
  obj[field] = clamped;
}

/**
 * Validate a parsed pbr_materials.json sidecar object for runtime safety.
 *
 * @param {object} sidecar
 * @returns {{ ok: boolean, errors: string[], warnings: string[], stats: object }}
 */
function validateMaterialRangeFields(label, obj, errors) {
  for (let i = 0; i < NUMERIC_PROFILE_FIELDS.length; i += 1) {
    const field = NUMERIC_PROFILE_FIELDS[i];
    if (!Object.hasOwn(obj, field)) continue;
    const val = obj[field];
    if (!isFiniteNum(val)) {
      errors.push(`${label}.${field} is not a finite number`);
    } else if (field === 'roughness' && (val < PBR_ROUGHNESS_MIN || val > PBR_ROUGHNESS_MAX)) {
      errors.push(`${label}.roughness=${val} outside [${PBR_ROUGHNESS_MIN}, ${PBR_ROUGHNESS_MAX}]`);
    } else if (field === 'metallic' && (val < 0.0 || val > 1.0)) {
      errors.push(`${label}.metallic=${val} outside [0.0, 1.0]`);
    }
  }
  if (Object.hasOwn(obj, 'blendModeHint')) {
    const hint = obj.blendModeHint;
    if (!isValidBlendMode(hint)) {
      errors.push(`${label}.blendModeHint="${safeStr(hint)}" is invalid`);
    }
  }
}

export function validateSidecar(sidecar) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(sidecar)) {
    return {
      ok: false,
      errors: ['sidecar must be a plain object'],
      warnings,
      stats: { families: 0, aliases: 0, curatedOverrides: 0, patternRules: 0 },
    };
  }

  const rawFamilies = ownProp(sidecar, 'families');
  const rawAliases = ownProp(sidecar, 'family_aliases');
  const rawCurated = ownProp(sidecar, 'curated_overrides');
  const rawRules = ownProp(sidecar, 'pattern_rules');
  const families = isPlainObject(rawFamilies) ? rawFamilies : {};
  const aliases = isPlainObject(rawAliases) ? rawAliases : {};
  const curated = isPlainObject(rawCurated) ? rawCurated : {};
  const rules = Array.isArray(rawRules) ? rawRules : [];

  const familyKeys = Object.keys(families);
  if (familyKeys.length === 0) {
    errors.push('sidecar.families is empty');
  }

  for (let i = 0; i < familyKeys.length; i += 1) {
    const key = familyKeys[i];
    const fam = families[key];
    if (!isPlainObject(fam)) {
      errors.push(`family "${key}" is not an object`);
      continue;
    }
    validateMaterialRangeFields(`family "${key}"`, fam, errors);
  }

  const aliasKeys = Object.keys(aliases);
  for (let i = 0; i < aliasKeys.length; i += 1) {
    const alias = aliasKeys[i];
    const target = aliases[alias];
    if (typeof target !== 'string' || !Object.hasOwn(families, target)) {
      errors.push(`alias "${alias}" targets missing family "${safeStr(target)}"`);
    }
  }

  const curatedKeys = Object.keys(curated);
  for (let i = 0; i < curatedKeys.length; i += 1) {
    const ovrKey = curatedKeys[i];
    const ovr = curated[ovrKey];
    if (!isPlainObject(ovr)) {
      errors.push(`override "${ovrKey}" is not an object`);
      continue;
    }
    const ovrFamily = ownProp(ovr, 'family');
    const famKey = resolveFamilyKey(ovrFamily, families, aliases);
    if (!famKey) {
      errors.push(`override "${ovrKey}" references unknown family "${safeStr(ovrFamily)}"`);
      continue;
    }
    const base = families[famKey];
    if (ownProp(ovr, 'alphaCutout') === true && !Object.hasOwn(ovr, 'blendModeHint') && isPlainObject(base) && ownProp(base, 'blendModeHint') === 'opaque') {
      warnings.push(`override "${ovrKey}" sets alphaCutout=true but inherits blendModeHint="opaque" from "${famKey}"`);
    }
    validateMaterialRangeFields(`override "${ovrKey}"`, ovr, errors);
  }

  const rulesLen = rules.length;
  if (rulesLen > MAX_RULE_COUNT) {
    errors.push(`pattern_rules exceeds maximum count (${MAX_RULE_COUNT})`);
  } else {
    for (let i = 0; i < rulesLen; i += 1) {
      const rule = Object.hasOwn(rules, i) ? rules[i] : undefined;
      const ruleObj = isPlainObject(rule);
      const ruleRegex = ruleObj ? ownProp(rule, 'regex') : undefined;
      if (!ruleObj || typeof ruleRegex !== 'string') {
        errors.push(`pattern_rules[${i}] missing regex string`);
        continue;
      }
      const ruleFamily = ownProp(rule, 'family');
      if (!resolveFamilyKey(ruleFamily, families, aliases)) {
        errors.push(`pattern_rules[${i}] references unknown family "${safeStr(ruleFamily)}"`);
      }
      if (ruleRegex.length > MAX_PATTERN_REGEX_LENGTH) {
        errors.push(`pattern_rules[${i}] regex exceeds maximum length (${MAX_PATTERN_REGEX_LENGTH})`);
        continue;
      }
      if (hasNestedQuantifier(ruleRegex)) {
        errors.push(`pattern_rules[${i}] regex rejected: nested or alternating quantifier`);
        continue;
      }
      try {
        // eslint-disable-next-line no-new
        new RegExp(ruleRegex, 'i');
      } catch (err) {
        errors.push(`pattern_rules[${i}] invalid regex: ${err.message}`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      families: familyKeys.length,
      aliases: aliasKeys.length,
      curatedOverrides: curatedKeys.length,
      patternRules: rulesLen,
    },
  };
}

const MAX_PATTERN_REGEX_LENGTH = 512;
const MAX_RULE_COUNT = 4096;
const REPEATED_GROUP_ATOM = Symbol('repeated-group');
const REPEAT_BRACE_RE = /^(\d+)(?:,(\d*))?$/;
const OPT_BRACE_RE = /^(\d+),(\d*)$/;

function readRepeatableQuantifier(pattern, idx) {
  if (idx >= pattern.length) return -1;
  const ch = pattern[idx];
  if (ch === '+' || ch === '*') {
    return pattern[idx + 1] === '?' ? idx + 2 : idx + 1;
  }
  if (ch === '{') {
    const close = pattern.indexOf('}', idx + 1);
    if (close < 0) return -1;
    const body = pattern.slice(idx + 1, close);
    const match = REPEAT_BRACE_RE.exec(body);
    if (!match) return -1;
    const min = Number(match[1]);
    const hasComma = match[2] !== undefined;
    const max = !hasComma ? min : (match[2] === '' ? Infinity : Number(match[2]));
    if (max > 1) {
      return pattern[close + 1] === '?' ? close + 2 : close + 1;
    }
  }
  return -1;
}

function readOptionalQuantifier(pattern, idx) {
  if (idx >= pattern.length) return -1;
  const ch = pattern[idx];
  if (ch === '?') {
    return pattern[idx + 1] === '?' ? idx + 2 : idx + 1;
  }
  if (ch === '{') {
    const close = pattern.indexOf('}', idx + 1);
    if (close < 0) return -1;
    const body = pattern.slice(idx + 1, close);
    const match = OPT_BRACE_RE.exec(body);
    if (!match) return -1;
    const min = Number(match[1]);
    const max = match[2] === '' ? Infinity : Number(match[2]);
    if (min === 0 && max >= 1) {
      return pattern[close + 1] === '?' ? close + 2 : close + 1;
    }
  }
  return -1;
}

function isWildcardAtom(atom) {
  if (atom === '.') return true;
  if (typeof atom !== 'string' || atom.length !== 6 || atom.charCodeAt(0) !== 91) return false;
  return (
    atom === '[\\s\\S]' ||
    atom === '[\\S\\s]' ||
    atom === '[\\d\\D]' ||
    atom === '[\\D\\d]' ||
    atom === '[\\w\\W]' ||
    atom === '[\\W\\w]'
  );
}

function clampProfileScalars(profile, clampedFields) {
  clampField(profile, 'roughness', PBR_ROUGHNESS_MIN, PBR_ROUGHNESS_MAX, clampedFields);
  clampField(profile, 'metallic', 0.0, 1.0, clampedFields);
  clampField(profile, 'F0', 0.0, 1.0, clampedFields);
  clampField(profile, 'sss', 0.0, 1.0, clampedFields);
  clampField(profile, 'coat', 0.0, 1.0, clampedFields);
  clampField(profile, 'clearCoatRoughness', PBR_ROUGHNESS_MIN, PBR_ROUGHNESS_MAX, clampedFields);
  clampField(profile, 'sheen', 0.0, 1.0, clampedFields);
  clampField(profile, 'sheenRoughness', 0.05, 1.0, clampedFields);
  clampField(profile, 'anisotropy', 0.0, 1.0, clampedFields);
  clampField(profile, 'thinFilmWeight', 0.0, 1.0, clampedFields);
  clampField(profile, 'emissiveScale', 0.0, EMISSIVE_SCALE_MAX, clampedFields);
  clampField(profile, 'ior', 1.0, 4.0, clampedFields);
  clampField(profile, 'thinFilmThicknessNm', 0.0, 2000.0, clampedFields);
  clampField(profile, 'thinFilmIOR', 1.0, 4.0, clampedFields);
  const rgb = profile.sss_radius_rgb;
  if (Array.isArray(rgb)) {
    let sssClamped = false;
    for (let i = 0; i < rgb.length; i += 1) {
      const v = rgb[i];
      if (typeof v !== 'number' || Number.isNaN(v)) {
        sssClamped = true;
        rgb[i] = 0.0;
      } else {
        const c = clamp(v, 0.0, 10.0);
        if (c !== v) {
          sssClamped = true;
          rgb[i] = c;
        }
      }
    }
    if (sssClamped) clampedFields.push('sss_radius_rgb');
  }
}

function hasNestedQuantifier(pattern) {
  const stack = [{
    hasQuantifier: false,
    hasAlternation: false,
    branchQuantifiers: 0,
    maxBranchQuantifiers: 0,
    branchWildcardQuantifiers: 0,
    maxBranchWildcardQuantifiers: 0,
    optionalQuantifiers: 0,
    maxBranchOptionalQuantifiers: 0,
    prevRepeatableAtom: null,
  }];
  let inClass = false;
  let atomStart = -1;
  let lastAtom = null;
  let sawAtomSinceRepeatable = false;

  const commitAtom = (atom) => {
    const top = stack[stack.length - 1];
    if (sawAtomSinceRepeatable) {
      top.prevRepeatableAtom = null;
    }
    lastAtom = atom;
    sawAtomSinceRepeatable = true;
  };

  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '\\') {
      i += 1;
      if (!inClass) {
        if (
          i < pattern.length &&
          ((pattern[i] >= '1' && pattern[i] <= '9') ||
            (pattern[i] === 'k' && pattern[i + 1] === '<'))
        ) {
          return true;
        }
        commitAtom(i < pattern.length ? pattern.slice(i - 1, i + 1) : ch);
      }
      continue;
    }
    if (inClass) {
      if (ch === ']') {
        inClass = false;
        commitAtom(pattern.slice(atomStart, i + 1));
      }
      continue;
    }
    if (ch === '[') {
      inClass = true;
      atomStart = i;
      continue;
    }
    if (ch === '(') {
      if (sawAtomSinceRepeatable) {
        stack[stack.length - 1].prevRepeatableAtom = null;
      }
      stack.push({
        hasQuantifier: false,
        hasAlternation: false,
        branchQuantifiers: 0,
        maxBranchQuantifiers: 0,
        branchWildcardQuantifiers: 0,
        maxBranchWildcardQuantifiers: 0,
        optionalQuantifiers: 0,
        maxBranchOptionalQuantifiers: 0,
        prevRepeatableAtom: null,
      });
      lastAtom = null;
      sawAtomSinceRepeatable = false;
      continue;
    }
    if (ch === '|') {
      const top = stack[stack.length - 1];
      top.hasAlternation = true;
      if (top.branchQuantifiers > top.maxBranchQuantifiers) {
        top.maxBranchQuantifiers = top.branchQuantifiers;
      }
      top.branchQuantifiers = 0;
      if (top.branchWildcardQuantifiers > top.maxBranchWildcardQuantifiers) {
        top.maxBranchWildcardQuantifiers = top.branchWildcardQuantifiers;
      }
      top.branchWildcardQuantifiers = 0;
      if (top.optionalQuantifiers > top.maxBranchOptionalQuantifiers) {
        top.maxBranchOptionalQuantifiers = top.optionalQuantifiers;
      }
      top.optionalQuantifiers = 0;
      top.prevRepeatableAtom = null;
      lastAtom = null;
      sawAtomSinceRepeatable = false;
      continue;
    }
    if (ch === ')') {
      const frame = stack.length > 1 ? stack.pop() : null;
      const top = stack[stack.length - 1];
      const qEnd = readRepeatableQuantifier(pattern, i + 1);
      if (qEnd > 0) {
        if (frame && (frame.hasQuantifier || frame.hasAlternation || frame.optionalQuantifiers >= 1)) {
          return true;
        }
        if (top.prevRepeatableAtom !== null) {
          return true;
        }
        top.hasQuantifier = true;
        top.branchQuantifiers += 1;
        if (top.branchQuantifiers >= 4) return true;
        top.prevRepeatableAtom = REPEATED_GROUP_ATOM;
        i = qEnd - 1;
      } else {
        if (frame) {
          if (frame.hasQuantifier) top.hasQuantifier = true;
          if (frame.hasAlternation) top.hasAlternation = true;
          const groupQ = Math.max(frame.maxBranchQuantifiers, frame.branchQuantifiers);
          top.branchQuantifiers += groupQ;
          if (top.branchQuantifiers >= 4) return true;
          const groupW = Math.max(frame.maxBranchWildcardQuantifiers, frame.branchWildcardQuantifiers);
          top.branchWildcardQuantifiers += groupW;
          if (top.branchWildcardQuantifiers >= 3) return true;
          const groupOpt = Math.max(frame.maxBranchOptionalQuantifiers, frame.optionalQuantifiers);
          top.optionalQuantifiers += groupOpt;
          top.prevRepeatableAtom = null;
        }
        const optEnd = readOptionalQuantifier(pattern, i + 1);
        if (optEnd > 0) {
          top.optionalQuantifiers += 1;
          i = optEnd - 1;
        }
      }
      lastAtom = null;
      sawAtomSinceRepeatable = false;
      continue;
    }
    const qEnd = readRepeatableQuantifier(pattern, i);
    if (qEnd > 0) {
      const top = stack[stack.length - 1];
      if (sawAtomSinceRepeatable && top.prevRepeatableAtom !== null) {
        if (
          top.prevRepeatableAtom === REPEATED_GROUP_ATOM ||
          lastAtom === top.prevRepeatableAtom ||
          isWildcardAtom(lastAtom) ||
          isWildcardAtom(top.prevRepeatableAtom)
        ) {
          return true;
        }
      }
      top.hasQuantifier = true;
      top.branchQuantifiers += 1;
      if (top.branchQuantifiers >= 4) return true;
      if (isWildcardAtom(lastAtom)) {
        top.branchWildcardQuantifiers += 1;
        if (top.branchWildcardQuantifiers >= 3) return true;
      }
      top.prevRepeatableAtom = lastAtom;
      lastAtom = null;
      sawAtomSinceRepeatable = false;
      i = qEnd - 1;
      continue;
    }
    if (ch === '^' || ch === '$') {
      stack[stack.length - 1].prevRepeatableAtom = null;
      lastAtom = null;
      sawAtomSinceRepeatable = false;
      continue;
    }
    const optEnd = readOptionalQuantifier(pattern, i);
    if (optEnd > 0) {
      // Optional quantifier ('?' or '{0,1}') breaks strict atom equality and contributes
      // to exponential ambiguity when multiple appear inside a repeated group.
      // Group prefixes like '(?:' arrive with sawAtomSinceRepeatable === false.
      if (sawAtomSinceRepeatable) {
        const top = stack[stack.length - 1];
        top.optionalQuantifiers += 1;
        top.prevRepeatableAtom = null;
        lastAtom = null;
        sawAtomSinceRepeatable = false;
        i = optEnd - 1;
      }
      continue;
    }
    commitAtom(ch);
  }
  return false;
}

/**
 * Create a browser-safe resolver for pbr_materials.json with E5-46 safety fixes.
 *
 * @param {object} sidecar
 */
export function createPbrProfileResolver(sidecar) {
  const src = isPlainObject(sidecar) ? sidecar : {};
  const rawFamilies = ownProp(src, 'families');
  const families = Object.create(null);
  const baseProfiles = Object.create(null);
  if (isPlainObject(rawFamilies)) {
    const famKeys = Object.keys(rawFamilies);
    for (let i = 0; i < famKeys.length; i += 1) {
      const k = famKeys[i];
      const snap = snapshotShallowObject(rawFamilies[k]);
      families[k] = snap;
      baseProfiles[k] = cloneProfileBase(snap);
    }
  }
  Object.freeze(families);

  const defaultBase = Object.hasOwn(baseProfiles, 'default_dielectric')
    ? baseProfiles.default_dielectric
    : cloneProfileBase(FALLBACK_DEFAULT_DIELECTRIC);

  const rawAliases = ownProp(src, 'family_aliases');
  const aliases = Object.create(null);
  if (isPlainObject(rawAliases)) {
    const aliasKeys = Object.keys(rawAliases);
    for (let i = 0; i < aliasKeys.length; i += 1) {
      const k = aliasKeys[i];
      aliases[k] = rawAliases[k];
    }
  }
  Object.freeze(aliases);

  const foliageKey = resolveFamilyKey('foliage', families, aliases) ?? 'default_dielectric';
  const foliageBase = Object.hasOwn(baseProfiles, foliageKey) ? baseProfiles[foliageKey] : defaultBase;

  const rawCurated = ownProp(src, 'curated_overrides');
  const curated = Object.create(null);
  const curatedEntries = [];
  const curatedByExact = new Map();
  if (isPlainObject(rawCurated)) {
    const curatedKeys = Object.keys(rawCurated);
    for (let i = 0; i < curatedKeys.length; i += 1) {
      const k = curatedKeys[i];
      const snap = snapshotShallowObject(rawCurated[k]);
      curated[k] = snap;
      if (k.length > 0 && isPlainObject(snap)) {
        const lowerKey = k.toLowerCase();
        const famKey = resolveFamilyKey(ownProp(snap, 'family'), families, aliases) ?? 'default_dielectric';
        const famBase = Object.hasOwn(baseProfiles, famKey) ? baseProfiles[famKey] : defaultBase;
        const entry = {
          key: lowerKey,
          familyKey: famKey,
          baseProfile: mergeOverride(famBase, snap),
        };
        curatedEntries.push(entry);
        if (!curatedByExact.has(lowerKey)) {
          curatedByExact.set(lowerKey, entry);
        }
      }
    }
  }
  Object.freeze(curated);

  const rawTagHints = ownProp(src, 'swg_shader_tag_hints');
  const compiledTagHints = Object.create(null);
  if (isPlainObject(rawTagHints)) {
    const hintKeys = Object.keys(rawTagHints);
    for (let i = 0; i < hintKeys.length; i += 1) {
      const k = hintKeys[i];
      const v = rawTagHints[k];
      if (!isPlainObject(v)) continue;
      const snap = snapshotShallowObject(v);
      const hintFamilyBias = ownProp(snap, 'family_bias');
      let familyBiasKey = null;
      let familyBiasBase = null;
      if (typeof hintFamilyBias === 'string') {
        familyBiasKey = resolveFamilyKey(hintFamilyBias, families, aliases) ?? 'default_dielectric';
        familyBiasBase = Object.hasOwn(baseProfiles, familyBiasKey) ? baseProfiles[familyBiasKey] : defaultBase;
      }
      const rDelta = ownProp(snap, 'roughness_delta');
      const cBias = ownProp(snap, 'coat_bias');
      const aBias = ownProp(snap, 'anisotropy_bias');
      const eScale = ownProp(snap, 'emissiveScale');
      const tfWeight = ownProp(snap, 'thinFilmWeight');
      compiledTagHints[k.toUpperCase()] = {
        familyBiasKey,
        familyBiasBase,
        hasRoughDelta: isFiniteNum(rDelta),
        roughDelta: isFiniteNum(rDelta) ? rDelta : 0,
        hasCoatBias: isFiniteNum(cBias),
        coatBias: isFiniteNum(cBias) ? cBias : 0,
        hasAnisoBias: isFiniteNum(aBias),
        anisoBias: isFiniteNum(aBias) ? aBias : 0,
        hasEmissiveScale: isFiniteNum(eScale),
        emissiveScale: isFiniteNum(eScale) ? eScale : 0,
        hasThinFilmWeight: isFiniteNum(tfWeight),
        thinFilmWeight: isFiniteNum(tfWeight) ? tfWeight : 0,
        useSpecMapRoughness: ownProp(snap, 'roughness_from_inverted_luminance') === true,
      };
    }
  }

  const compileErrors = [];
  const rawPixelRules = ownProp(src, 'pixel_program_rules');
  const pixelRules = [];
  if (Array.isArray(rawPixelRules)) {
    const pxLen = rawPixelRules.length;
    if (pxLen > MAX_RULE_COUNT) {
      compileErrors.push(`pixel_program_rules exceeds maximum count (${MAX_RULE_COUNT})`);
    } else {
      for (let i = 0; i < pxLen; i += 1) {
        if (!Object.hasOwn(rawPixelRules, i)) continue;
        const r = rawPixelRules[i];
        if (!isPlainObject(r)) continue;
        const snap = snapshotShallowObject(r);
        if (typeof snap.contains === 'string' && snap.contains.length > 0) {
          const needle = snap.contains.toLowerCase();
          const rEmissive = ownProp(snap, 'emissiveScale');
          const rCoatBias = ownProp(snap, 'coat_bias');
          const rRoughDelta = ownProp(snap, 'roughness_delta');
          const rAnisoBias = ownProp(snap, 'anisotropy_bias');
          const rAlpha = ownProp(snap, 'alphaCutout') === true;
          const rBlend = ownProp(snap, 'blendModeHint');
          const hasValidBlend = isValidBlendMode(rBlend);
          const hasCoatBias = isFiniteNum(rCoatBias);
          const hasAnisoBias = isFiniteNum(rAnisoBias);
          pixelRules.push({
            contains: snap.contains,
            needle,
            hasEmissive: isFiniteNum(rEmissive),
            emissiveScale: isFiniteNum(rEmissive) ? rEmissive : 0,
            hasCoatBias,
            coatBias: hasCoatBias ? rCoatBias : 0,
            hasRoughDelta: isFiniteNum(rRoughDelta),
            roughDelta: isFiniteNum(rRoughDelta) ? rRoughDelta : 0,
            hasAnisoBias,
            anisoBias: hasAnisoBias ? rAnisoBias : 0,
            isEnvRule: needle.includes('envmask') || hasCoatBias,
            useSpecMapRoughness: ownProp(snap, 'use_spec_map_roughness') === true,
            alphaCutout: rAlpha,
            hasValidBlend,
            blendModeHint: hasValidBlend ? rBlend : 'opaque',
            hasBlend: rAlpha || hasValidBlend,
          });
        }
      }
    }
  }

  const compiledPatterns = [];
  const rawPatterns = ownProp(src, 'pattern_rules');
  if (Array.isArray(rawPatterns)) {
    const patLen = rawPatterns.length;
    if (patLen > MAX_RULE_COUNT) {
      compileErrors.push(`pattern_rules exceeds maximum count (${MAX_RULE_COUNT})`);
    } else {
      const sorted = [];
      for (let i = 0; i < patLen; i += 1) {
        if (!Object.hasOwn(rawPatterns, i)) continue;
        const r = rawPatterns[i];
        if (!isPlainObject(r)) continue;
        const snap = snapshotShallowObject(r);
        if (typeof snap.regex === 'string' && typeof snap.family === 'string') {
          sorted.push(snap);
        }
      }
      sorted.sort((a, b) => {
        const pa = ownProp(a, 'priority');
        const pb = ownProp(b, 'priority');
        const aP = isFiniteNum(pa) ? pa : 999;
        const bP = isFiniteNum(pb) ? pb : 999;
        return aP < bP ? -1 : aP > bP ? 1 : 0;
      });

      for (let i = 0; i < sorted.length; i += 1) {
        const rule = sorted[i];
        const famKey = resolveFamilyKey(rule.family, families, aliases);
        if (!famKey) {
          compileErrors.push(`Unknown family "${rule.family}" in pattern rule`);
          continue;
        }
        if (rule.regex.length > MAX_PATTERN_REGEX_LENGTH) {
          compileErrors.push(`Pattern regex exceeds maximum length (${MAX_PATTERN_REGEX_LENGTH})`);
          continue;
        }
        if (hasNestedQuantifier(rule.regex)) {
          compileErrors.push(`Rejected unsafe pattern regex "${rule.regex}": nested or alternating quantifier`);
          continue;
        }
        try {
          const prio = ownProp(rule, 'priority');
          compiledPatterns.push({
            priority: isFiniteNum(prio) ? prio : 999,
            family: famKey,
            baseProfile: baseProfiles[famKey],
            regex: new RegExp(rule.regex, 'i'),
          });
        } catch (err) {
          compileErrors.push(`Invalid pattern regex "${rule.regex}": ${err.message}`);
        }
      }
    }
  }
  Object.freeze(compileErrors);

  function resolveFamily(familyName) {
    const resolvedKey = resolveFamilyKey(familyName, families, aliases);
    const key = resolvedKey ?? 'default_dielectric';
    const profile = copyNormalizedProfile(resolvedKey ? baseProfiles[resolvedKey] : defaultBase);
    const clampedFields = [];
    clampProfileScalars(profile, clampedFields);

    const alphaCutout = profile.alphaCutout;
    const rawHint = profile.blendModeHint;
    let effectiveBlendMode;
    let surfaceClass;
    let blendModeMismatchFixed;
    if (alphaCutout) {
      effectiveBlendMode = rawHint === 'translucent' || rawHint === 'additive' ? rawHint : 'cutout';
      surfaceClass = 1;
      blendModeMismatchFixed = rawHint === 'opaque';
    } else {
      effectiveBlendMode = rawHint;
      surfaceClass = rawHint === 'cutout' || rawHint === 'translucent' ? 1 : 0;
      blendModeMismatchFixed = false;
    }

    const metallic = profile.metallic;
    const dielectricF0 = profile.F0;
    const f0FromAlbedo = profile.F0_from_albedo;
    const reflectance = clamp(Math.sqrt(Math.max(0.0, dielectricF0) / E510_SPEC_F0_SCALE), 0.0, 1.0);
    const effectiveF0 = [dielectricF0, dielectricF0, dielectricF0];
    const partialMetallicAdvisory = !f0FromAlbedo && metallic > 0.0;
    const fresnelPath = f0FromAlbedo
      ? 'metallic_albedo'
      : (partialMetallicAdvisory ? 'dielectric_partial_metal' : 'dielectric');
    const e510SpecScalar = f0FromAlbedo ? null : clamp(dielectricF0 / E510_SPEC_F0_SCALE, 0.0, 1.0);
    const requiresMetallicPath = f0FromAlbedo || metallic >= 0.5;

    const charClassId = Object.hasOwn(FAMILY_TO_CHAR_CLASS, key)
      ? FAMILY_TO_CHAR_CLASS[key]
      : CHAR_CLASS_IDS.STANDARD;

    return {
      family: key,
      familyId: profile.id,
      charClassId,
      charClassName: CHAR_CLASS_NAMES[charClassId] || 'STANDARD',
      id: profile.id,
      display_name: profile.display_name,
      roughness: profile.roughness,
      metallic,
      F0: dielectricF0,
      F0_from_albedo: f0FromAlbedo,
      sss: profile.sss,
      sss_radius_rgb: profile.sss_radius_rgb,
      coat: profile.coat,
      clearCoatRoughness: profile.clearCoatRoughness,
      sheen: profile.sheen,
      sheenRoughness: profile.sheenRoughness,
      anisotropy: profile.anisotropy,
      ior: profile.ior,
      thinFilmWeight: profile.thinFilmWeight,
      thinFilmThicknessNm: profile.thinFilmThicknessNm,
      thinFilmIOR: profile.thinFilmIOR,
      emissiveScale: profile.emissiveScale,
      specMapInvertToRoughness: profile.specMapInvertToRoughness,
      alphaCutout,
      blendModeHint: rawHint,
      effectiveBlendMode,
      surfaceClass,
      blendModeMismatchFixed,
      fresnelPath,
      effectiveF0,
      e510SpecScalar,
      reflectance,
      requiresMetallicPath,
      partialMetallicAdvisory,
      clampedFields,
    };
  }

  function resolve(stemOrPath, options = {}) {
    const opts = isPlainObject(options) ? options : {};
    const stem = normalizeTextureStem(stemOrPath);
    const shaderMarker = matchShaderFoliageMarker(ownProp(opts, 'c7w'));

    let familyKey = 'default_dielectric';
    let matchedBy = 'fallback';
    let matchedKey = null;
    let overrideKey = null;
    let selectedBase = defaultBase;

    // 1. Prioritize explicit E5-10 shader c7.w = -37/-38 markers over stem regexes/substrings.
    if (shaderMarker !== null) {
      familyKey = foliageKey;
      selectedBase = foliageBase;
      matchedBy = shaderMarker === 'leaf' ? 'shader_marker_leaf' : 'shader_marker_canopy';
      matchedKey = shaderMarker === 'leaf' ? 'c7.w=-37' : 'c7.w=-38';
    } else if (stem) {
      // 2. Curated overrides: O(1) exact match first, then insertion-order substring match.
      const exact = curatedByExact.get(stem);
      if (exact !== undefined) {
        familyKey = exact.familyKey;
        selectedBase = exact.baseProfile;
        matchedBy = 'curated_exact';
        matchedKey = exact.key;
        overrideKey = exact.key;
      } else {
        let matchedSub = null;
        for (let i = 0; i < curatedEntries.length; i += 1) {
          const entry = curatedEntries[i];
          if (stem.includes(entry.key)) {
            matchedSub = entry;
            break;
          }
        }
        if (matchedSub !== null) {
          familyKey = matchedSub.familyKey;
          selectedBase = matchedSub.baseProfile;
          matchedBy = 'curated_substring';
          matchedKey = matchedSub.key;
          overrideKey = matchedSub.key;
        } else {
          // 3. Priority-ordered pattern_rules regexes.
          for (let i = 0; i < compiledPatterns.length; i += 1) {
            const rule = compiledPatterns[i];
            if (rule.regex.test(stem)) {
              familyKey = rule.family;
              selectedBase = rule.baseProfile;
              matchedBy = 'pattern';
              matchedKey = rule.family;
              break;
            }
          }
        }
      }
    }

    let profile = copyNormalizedProfile(selectedBase);

    // 4. Apply swg_shader_tag_hints modifiers (e.g. DIRT, ENVM, EMIS, GLOW, IRID, SPEC).
    const appliedTags = [];
    let useSpecMapRoughness = false;
    const rawShaderTags = ownProp(opts, 'shaderTags');
    if (Array.isArray(rawShaderTags) && rawShaderTags.length <= MAX_RULE_COUNT) {
      const tagLen = rawShaderTags.length;
      const seenTags = tagLen > 1 ? new Set() : null;
      for (let idx = 0; idx < tagLen; idx += 1) {
        if (!Object.hasOwn(rawShaderTags, idx)) continue;
        const rawTag = rawShaderTags[idx];
        const tag = safeStr(rawTag).toUpperCase().trim();
        if (!tag || (seenTags !== null && seenTags.has(tag)) || !Object.hasOwn(compiledTagHints, tag)) continue;
        if (seenTags !== null) seenTags.add(tag);
        const hint = compiledTagHints[tag];
        appliedTags.push(tag);

        if (
          matchedBy === 'fallback' &&
          shaderMarker === null &&
          hint.familyBiasKey !== null
        ) {
          familyKey = hint.familyBiasKey;
          profile = copyNormalizedProfile(hint.familyBiasBase);
          matchedBy = 'tag_bias';
          matchedKey = tag;
        }
        if (hint.hasRoughDelta) profile.roughness += hint.roughDelta;
        if (hint.hasCoatBias) profile.coat += hint.coatBias;
        if (hint.hasAnisoBias) profile.anisotropy += hint.anisoBias;
        if (hint.hasEmissiveScale) {
          profile.emissiveScale = Math.max(profile.emissiveScale, hint.emissiveScale);
        }
        if (hint.hasThinFilmWeight) {
          profile.thinFilmWeight = Math.max(profile.thinFilmWeight, hint.thinFilmWeight);
        }
        if (hint.useSpecMapRoughness) {
          useSpecMapRoughness = true;
        }
      }
    }

    // 5. Apply pixel_program_rules modifiers (grouped to avoid double-stacking specific+general rules).
    const appliedPixelRules = [];
    const rawPixelProgram = ownProp(opts, 'pixelProgram');
    if (typeof rawPixelProgram === 'string' && rawPixelProgram.length > 0 && pixelRules.length > 0) {
      const psh = rawPixelProgram.toLowerCase();
      let emissiveApplied = false;
      let envApplied = false;
      let anisoApplied = false;
      let roughOnlyApplied = false;
      let blendApplied = false;

      for (let i = 0; i < pixelRules.length; i += 1) {
        const rule = pixelRules[i];
        if (!psh.includes(rule.needle)) continue;
        appliedPixelRules.push(rule.contains);

        if (!emissiveApplied && rule.hasEmissive) {
          profile.emissiveScale = Math.max(profile.emissiveScale, rule.emissiveScale);
          emissiveApplied = true;
        }
        let roughDeltaUsed = false;
        if (!envApplied && rule.isEnvRule) {
          if (rule.hasRoughDelta) {
            profile.roughness += rule.roughDelta;
            roughDeltaUsed = true;
          }
          if (rule.hasCoatBias) profile.coat += rule.coatBias;
          envApplied = true;
        }
        if (!anisoApplied && rule.hasAnisoBias) {
          profile.anisotropy += rule.anisoBias;
          if (!roughDeltaUsed && rule.hasRoughDelta) {
            profile.roughness += rule.roughDelta;
            roughDeltaUsed = true;
          }
          anisoApplied = true;
        }
        if (!roughDeltaUsed && !rule.isEnvRule && !rule.hasAnisoBias && !roughOnlyApplied && rule.hasRoughDelta) {
          profile.roughness += rule.roughDelta;
          roughOnlyApplied = true;
        }
        if (rule.useSpecMapRoughness) {
          useSpecMapRoughness = true;
        }
        if (!blendApplied && rule.hasBlend) {
          if (rule.alphaCutout) profile.alphaCutout = true;
          if (rule.hasValidBlend) {
            profile.blendModeHint = rule.blendModeHint;
          }
          blendApplied = true;
        }
      }
    }

    // 6. Clamp all derived scalars after modifiers (fixes E5-46 Finding #6 overflows).
    const clampedFields = [];
    clampProfileScalars(profile, clampedFields);

    const alphaCutout = profile.alphaCutout;
    const rawHint = profile.blendModeHint;
    let effectiveBlendMode;
    let surfaceClass;
    let blendModeMismatchFixed;
    if (alphaCutout) {
      effectiveBlendMode = rawHint === 'translucent' || rawHint === 'additive' ? rawHint : 'cutout';
      surfaceClass = 1;
      blendModeMismatchFixed = rawHint === 'opaque';
    } else {
      effectiveBlendMode = rawHint;
      surfaceClass = rawHint === 'cutout' || rawHint === 'translucent' ? 1 : 0;
      blendModeMismatchFixed = false;
    }

    const albedoLinear = ownProp(opts, 'albedoLinear') ?? null;
    const metallic = profile.metallic;
    const dielectricF0 = profile.F0;
    const f0FromAlbedo = profile.F0_from_albedo;
    const reflectance = clamp(Math.sqrt(Math.max(0.0, dielectricF0) / E510_SPEC_F0_SCALE), 0.0, 1.0);
    let fresnelPath;
    let effectiveF0;
    let e510SpecScalar;
    let requiresMetallicPath;
    let partialMetallicAdvisory;
    if (f0FromAlbedo) {
      if (Array.isArray(albedoLinear) && albedoLinear.length >= 3) {
        const r0 = Object.hasOwn(albedoLinear, 0) ? albedoLinear[0] : undefined;
        const r1 = Object.hasOwn(albedoLinear, 1) ? albedoLinear[1] : undefined;
        const r2 = Object.hasOwn(albedoLinear, 2) ? albedoLinear[2] : undefined;
        const c0 = isFiniteNum(r0) ? clamp(r0, 0.0, 1.0) : dielectricF0;
        const c1 = isFiniteNum(r1) ? clamp(r1, 0.0, 1.0) : dielectricF0;
        const c2 = isFiniteNum(r2) ? clamp(r2, 0.0, 1.0) : dielectricF0;
        effectiveF0 = [
          dielectricF0 + (c0 - dielectricF0) * metallic,
          dielectricF0 + (c1 - dielectricF0) * metallic,
          dielectricF0 + (c2 - dielectricF0) * metallic,
        ];
      } else {
        effectiveF0 = [dielectricF0, dielectricF0, dielectricF0];
      }
      fresnelPath = 'metallic_albedo';
      e510SpecScalar = null;
      requiresMetallicPath = true;
      partialMetallicAdvisory = false;
    } else {
      partialMetallicAdvisory = metallic > 0.0;
      fresnelPath = partialMetallicAdvisory ? 'dielectric_partial_metal' : 'dielectric';
      effectiveF0 = [dielectricF0, dielectricF0, dielectricF0];
      e510SpecScalar = clamp(dielectricF0 / E510_SPEC_F0_SCALE, 0.0, 1.0);
      requiresMetallicPath = metallic >= 0.5;
    }

    let charClassId = Object.hasOwn(FAMILY_TO_CHAR_CLASS, familyKey)
      ? FAMILY_TO_CHAR_CLASS[familyKey]
      : CHAR_CLASS_IDS.STANDARD;
    if (overrideKey !== null && Object.hasOwn(OVERRIDE_CHAR_CLASS_OVERRIDES, overrideKey)) {
      charClassId = OVERRIDE_CHAR_CLASS_OVERRIDES[overrideKey];
    }

    return {
      stem,
      family: familyKey,
      familyId: profile.id,
      matchedBy,
      matchedKey,
      overrideKey,
      shaderMarker,
      charClassId,
      charClassName: CHAR_CLASS_NAMES[charClassId] || 'STANDARD',
      id: profile.id,
      display_name: profile.display_name,
      roughness: profile.roughness,
      metallic,
      F0: dielectricF0,
      F0_from_albedo: f0FromAlbedo,
      sss: profile.sss,
      sss_radius_rgb: profile.sss_radius_rgb,
      coat: profile.coat,
      clearCoatRoughness: profile.clearCoatRoughness,
      sheen: profile.sheen,
      sheenRoughness: profile.sheenRoughness,
      anisotropy: profile.anisotropy,
      ior: profile.ior,
      thinFilmWeight: profile.thinFilmWeight,
      thinFilmThicknessNm: profile.thinFilmThicknessNm,
      thinFilmIOR: profile.thinFilmIOR,
      emissiveScale: profile.emissiveScale,
      specMapInvertToRoughness: profile.specMapInvertToRoughness,
      alphaCutout,
      blendModeHint: rawHint,
      effectiveBlendMode,
      surfaceClass,
      blendModeMismatchFixed,
      fresnelPath,
      effectiveF0,
      e510SpecScalar,
      reflectance,
      requiresMetallicPath,
      partialMetallicAdvisory,
      appliedTags,
      appliedPixelRules,
      useSpecMapRoughness,
      leafTransmissionCandidate: familyKey === 'foliage' || shaderMarker !== null,
      clampedFields,
    };
  }

  return {
    resolve,
    resolveFamily,
    families,
    aliases,
    curatedOverrides: curated,
    compileErrors,
  };
}

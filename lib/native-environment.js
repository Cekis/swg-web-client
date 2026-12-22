// The operator supplies the native client. A Memory64 import by itself says
// nothing about which terrain implementation that build includes. Look for
// the complete setting vocabulary and the matching terrain shader together.
// This is a compatibility hint, never a claim that a draw used the program.
export const ENVIRONMENT_TAIL = 4 * 1024 * 1024;
export const MAX_PROFILE_BYTES = 1024;

const profile = [
  ['ClientTerrain', {
    distanceFogPercent: 85, outdoorSkyFillPercent: 1, outdoorKeySeparationPercent: 90,
    materialRepeat: 1, keepMaterialVariants: 1, terrainFanNormals: 1, cloudHorizon: 1,
    terrainHexBlend: 1, terrainLandscape: 1, terrainFlightResponse: 1,
    terrainReliefFilter: 1, terrainDetailContinuity: 1, terrainPreserveVariance: 1,
  }],
  ['NextGen/Renderer', { anisotropyLevel: 16 }],
  ['NextGen/Materials', { groundIrradiance: 1, groundFilter: 1, groundFilterMode: 4 }],
];

// Only these values can reach the launcher. No caller-provided cfg input.
const terrain = profile.map(([section, values]) => '[' + section + ']\n' +
  Object.entries(values).map(([key, value]) => key + '=' + value + '\n').join('')).join('\n');
if (Buffer.byteLength(terrain) > MAX_PROFILE_BYTES) {
  throw RangeError(`terrain profile exceeds ${MAX_PROFILE_BYTES} bytes`);
}

const makeMarker = key => {
  const framed = Buffer.from('\0' + key + '\0');
  return { needle: framed.subarray(1), framed };
};
const startsWith = (tail, needle) => {
  if (tail.length < needle.length) return false;
  for (let i = 0; i < needle.length; i++) {
    if (tail[i] !== needle[i]) return false;
  }
  return true;
};
const hasMarker = (tail, { needle, framed }, requireLeadingNul = false) =>
  (!requireLeadingNul && startsWith(tail, needle)) || tail.includes(framed);
const hasAllMarkers = (tail, list, requireLeadingNul) => {
  for (let i = 0; i < list.length; i++) {
    if (!hasMarker(tail, list[i], requireLeadingNul)) return false;
  }
  return true;
};
const hasShader = (tail, anchor, rest, searchFrom) => {
  let at = tail.indexOf(anchor, searchFrom);
  while (at >= 0) {
    const end = tail.indexOf(0, at);
    if (end < 0) return false;
    const shader = tail.subarray(tail.lastIndexOf(0, at) + 1, end);
    let ok = true;
    for (let i = 0; i < rest.length; i++) {
      if (!shader.includes(rest[i])) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
    at = tail.indexOf(anchor, end + 1);
  }
  return false;
};
const isTruncated = (tail, options) => {
  if (tail.length >= ENVIRONMENT_TAIL) return true;
  try {
    return Boolean(options?.truncated);
  } catch {
    return true;
  }
};

const markers = profile.flatMap(([section, values]) => [section, ...Object.keys(values)])
  .map(makeMarker);
const terrainShader = ['vec2 tileOffset(', 'vec4 terrainValue('].map(code => Buffer.from(code));
const terrainShaderRest = terrainShader.slice(1);

export function environmentPreset(tail, options) {
  if (!Buffer.isBuffer(tail) || tail.length > ENVIRONMENT_TAIL) return null;
  const requireLeadingNul = isTruncated(tail, options);
  if (!hasAllMarkers(tail, markers, requireLeadingNul)) return null;
  const searchFrom = requireLeadingNul ? tail.indexOf(0) + 1 : 0;
  if (!hasShader(tail, terrainShader[0], terrainShaderRest, searchFrom)) return null;
  return terrain;
}

// Require the complete lighting chain. Some older clients have just the
// terrain code and several of the same config keys.
const materialSettings = [
  'remasterBump', 'remasterBrdf', 'remasterLighting', 'sceneRadiance',
  'farProgramLighting', 'leafTransmission', 'leafContinuity', 'surfaceResponse',
  'canopyLighting', 'leafProjectedLobe', 'stockMaterialFeatures', 'mipRoughness',
  'surfaceMaskFiltering', 'masonryIrradiance', 'masonryFilter', 'masonryInteriors',
  'windowIrradiance', 'signedMasonrySky', 'masonryRelief', 'masonryLedgeGuard',
  'masonryDistrictTrim', 'masonryDistricts', 'lampEmissionShoulder',
];
// Append to the final NextGen/Materials section of the terrain profile.
const materials = terrain + materialSettings.map(k => k + '=1\n').join('');
if (Buffer.byteLength(materials) > MAX_PROFILE_BYTES) {
  throw RangeError(`materials profile exceeds ${MAX_PROFILE_BYTES} bytes`);
}
const materialMarkerEntries = materialSettings.map(makeMarker);
const materialShader = [
  'float surfaceRoughness(', 'vec3 surfaceSpecular(', 'AK_MASONRY_IRRADIANCE',
  'AK_SCENE_RADIANCE', 'AK_MIP_ROUGHNESS', 'defined(AK_LEAF_CONTINUITY)',
].map(code => Buffer.from(code));
const materialShaderRest = materialShader.slice(1);

export function environmentProfiles(tail, options) {
  if (!Buffer.isBuffer(tail) || tail.length > ENVIRONMENT_TAIL) return { terrain: null, materials: null };
  const requireLeadingNul = isTruncated(tail, options);
  if (!hasAllMarkers(tail, markers, requireLeadingNul)) return { terrain: null, materials: null };
  const searchFrom = requireLeadingNul ? tail.indexOf(0) + 1 : 0;
  if (!hasShader(tail, terrainShader[0], terrainShaderRest, searchFrom)) return { terrain: null, materials: null };
  const ordinary = { terrain, materials: null };
  if (!hasAllMarkers(tail, materialMarkerEntries, requireLeadingNul)) return ordinary;
  // Scattered strings from unrelated shaders are insufficient. All markers
  // must occur in the same null-terminated material program.
  if (!hasShader(tail, materialShader[0], materialShaderRest, searchFrom)) return ordinary;
  return { terrain, materials };
}

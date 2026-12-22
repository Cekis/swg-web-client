// Synthetic capability markers shared by the module and Chromium tests.
import { strict as assert } from 'node:assert';

const names = Object.freeze([
  'ClientTerrain', 'distanceFogPercent', 'outdoorSkyFillPercent', 'outdoorKeySeparationPercent',
  'materialRepeat', 'keepMaterialVariants', 'terrainFanNormals', 'cloudHorizon', 'terrainHexBlend',
  'terrainLandscape', 'terrainFlightResponse', 'terrainReliefFilter', 'terrainDetailContinuity',
  'terrainPreserveVariance', 'NextGen/Renderer', 'anisotropyLevel',
  'NextGen/Materials', 'groundIrradiance', 'groundFilter', 'groundFilterMode',
]);
const terrain = 'vec2 tileOffset() {}\nvec4 terrainValue() {}';
const make = (list = names, shader = terrain) => Buffer.from([...list, shader, ''].join('\0'));
const bytes = make();

// A real shared-memory import and an optional, inert custom section.
function fixture(flags = 7, extra = bytes) {
  assert.ok(Number.isInteger(flags) && flags >= 0 && flags <= 255, 'flags must be an integer in 0..255');
  assert.ok(extra instanceof Uint8Array, 'extra must be a Uint8Array');
  const header = [0, 97, 115, 109, 1, 0, 0, 0];
  const memory = [3, ...Buffer.from('env'), 6, ...Buffer.from('memory'), 2, flags, 1, 8];
  const size = extra.byteLength + 1;
  assert.ok(size >= 128 && size < 16384);
  return Buffer.from([...header, 2, memory.length + 1, 1, ...memory, 0, (size & 127) | 128, size >> 7, 0, ...extra]);
}

const keys = Object.freeze([
  'remasterBump', 'remasterBrdf', 'remasterLighting', 'sceneRadiance',
  'farProgramLighting', 'leafTransmission', 'leafContinuity', 'surfaceResponse',
  'canopyLighting', 'leafProjectedLobe', 'stockMaterialFeatures', 'mipRoughness',
  'surfaceMaskFiltering', 'masonryIrradiance', 'masonryFilter', 'masonryInteriors',
  'windowIrradiance', 'signedMasonrySky', 'masonryRelief', 'masonryLedgeGuard',
  'masonryDistrictTrim', 'masonryDistricts', 'lampEmissionShoulder',
]);
const shaderParts = Object.freeze(['AK_MASONRY_IRRADIANCE', 'AK_SCENE_RADIANCE', 'float surfaceRoughness(',
  'vec3 surfaceSpecular(', 'AK_MIP_ROUGHNESS', 'defined(AK_LEAF_CONTINUITY)']);
const both = (settings = keys, shader = shaderParts.join(' ')) =>
  Buffer.concat([bytes, Buffer.from([...settings, shader, ''].join('\0'))]);

export { names, terrain, make, bytes, fixture, keys, shaderParts, both };

// Repair only the measured HD tree registrations. Each digest covers
// the whole MESH, including the exact shader names, primitive order,
// coordinates, UV channels, indices and vertex formats on both sides.
import { createHash } from 'node:crypto';
import { correctSubdivision } from './subdivision.js';

const wood = new Map([
  ['appearance/mesh/nboo_decd_cambylictustree_l0.msh', {
    source: '1ceee7ef5b0992e14170a5519b4919f19e1a8d43dec55ed87ecfebdc86e27c2d',
    remaster: 'ec1b42d401de4f546e11a95ab56f0b069c055bd3a9c49aa68bd4277cf005f3b1',
    parts: [0, 1, 2] // nboo_cambylictusbark, nboo_cambylictusroots, nboo_cambylictusroots_a1
  }],
  ['appearance/mesh/decd_mkpodtree_l0.msh', {
    source: 'a30da6076203cde9b1feacd39046b1bd27ac0eedc3024441a76517a0ad8678aa',
    remaster: '202615de7a6db4939d30a115f0941da1ae9629e5d197a601f48c5b8014c72db6',
    parts: [0] // decd_mkpod_bark
  }],
  ['appearance/mesh/nboo_decd_cambylictustree_a1_l0.msh', {
    source: '5daa4f1eaa458a815fce83f2175c00f23049844a07f35b841d99ec4ed6695a44',
    remaster: '2736228bc57c94c6d1350748b75679481d61587a45bae74ccbb221c27c6ab7a4',
    parts: [0, 3, 4] // nboo_cambylictusbark, nboo_cambylictusroots, nboo_cambylictusroots_a1
  }],
  ['appearance/mesh/decd_maplefallen_l0.msh', {
    source: '8781159e5934c2ec06bd9fd784d180387713d60ac281fe0fe877d74ca0ebcf6c',
    remaster: '4ffc5008bd5f3411b2fed249e7dbcada843fab47dc118eafb33b0dc14f37423f',
    parts: [0, 1, 2] // decd_stumpcap, decd_stumpinsidebark, decd_maplebark
  }],
]);
const matches = (bytes, hash) => Buffer.isBuffer(bytes) &&
  createHash('sha256').update(bytes).digest('hex') === hash;

// Invoked only on a managed HD tree cache miss. readBase must read the
// original archive winner directly, without recursing through HD.
export function correctTree(path, hd, readBase) {
  const spec = wood.get(path);
  if (!spec || !matches(hd, spec.remaster)) return;
  try {
    const base = readBase(path);
    if (!matches(base, spec.source)) return;
    // The allowlisted parts are opaque wood. Never reshape the leaf
    // sheets, branch ribbons, undergrowth or camera-facing sprites.
    const corrected = correctSubdivision(base, hd, spec.parts);
    if (Buffer.isBuffer(corrected) && corrected.length === hd.length) return corrected;
  } catch {
    // A missing or unreadable original leaves the existing asset intact.
  }
}

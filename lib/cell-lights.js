// PortalPropertyTemplateCell 0003..0005. Pass the direct LGHT chunk payload,
// excluding the IFF header. No light chunk exists on the first two versions.
// A missing or invalid chunk in a lit version must not become a black room.
const recordBytes = 1 + 4 * (4 + 4 + 12 + 3);
const maxLights = 256;
const kinds = ['ambient','parallel','point'];

export function decodeCellLights(version, bytes) {
  if (version === '0001' || version === '0002') return bytes == null ? [] : undefined;
  if (!['0003','0004','0005'].includes(version) || !(bytes instanceof Uint8Array) || bytes.byteLength < 4) return;
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const count = view.getInt32(0,true);
  if (count < 0 || count > maxLights || view.byteLength !== 4 + count * recordBytes) return;
  const result = [];
  for (let i=0; i<count; ++i) {
    const at = 4 + i*recordBytes;
    const kind = kinds[view.getUint8(at)];
    if (!kind) return;
    const raw = Array.from({length:23},(_,k)=>view.getFloat32(at+1+4*k,true));
    if (!raw.every(Number.isFinite)) return;
    // VectorArgb, VectorArgb, row-major 3x4 transform, then polynomial.
    const light = {kind, diffuse:raw.slice(1,4), specular:raw.slice(5,8)};
    if (kind === 'parallel') {
      // Native yaw_l(pi) followed by uploading negative local K cancels.
      // Direction points from the surface toward the light. Keep SWG axes.
      light.direction = [raw[10],raw[14],raw[18]];
      if (Math.abs(Math.hypot(...light.direction)-1) > 0.01) return;
    } else if (kind === 'point') {
      light.position = [raw[11],raw[15],raw[19]];
      light.attenuation = raw.slice(20);
      if (light.attenuation.some(x=>x<0) || !light.attenuation.some(x=>x>0)) return;
    }
    result.push(light);
  }
  return result;
}

// Shadow reception for measured exterior lights. The diffuse and material
// response still comes from the native ramps, not Three's lighting model.
export const shadowVertexPars=/* glsl */`
  vec3 inverseTransformDirection(vec3 eyeNormal,mat4 worldToEye){
    return normalize(transpose(mat3(worldToEye))*eyeNormal);
  }
  #include <shadowmap_pars_vertex>
`;
export const shadowVertex=/* glsl */`
  #include <shadowmap_vertex>
`;
export const shadowFragmentPars=/* glsl */`
  uniform bool receiveShadow;
  #include <packing>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
`;
export function receiveHDShadow(THREE,material){
  const uniforms=THREE.UniformsUtils.clone(THREE.UniformsLib.lights);
  // Keep shared phase and cube uniforms by reference.
  material.uniforms=Object.assign(uniforms,material.uniforms);
  material.lights=true;
  return material;
}

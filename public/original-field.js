import {applyBasis} from './materials.js';

// Historical field meshes use rigid, uniformly scaled placement matrices.
// The key lobe is evaluated per fragment. Fill and bounce are vertex light.
// The original shader ignores COLOR0 even on mesh variants that store it.
const vertexShader=/* glsl */`
  uniform vec3 roomAmbient,roomDirection[3],roomDiffuse[3];
  uniform float roomFogDensity;
  varying vec2 tc;
  varying vec3 vertexLight,detailNormal;
  varying float transmission;
  void main(){
    vec4 world=modelMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*viewMatrix*world;
    vec3 ray=cameraPosition-world.xyz;
    transmission=exp(-dot(ray,ray)*roomFogDensity*roomFogDensity);
    tc=uv;
    vec3 n=mat3(modelMatrix)*normal;
    detailNormal=n*inversesqrt(max(1.e-10,dot(n,n)));
    vertexLight=clamp(roomAmbient
      + roomDiffuse[1]*max(0.,dot(roomDirection[1],detailNormal))
      + roomDiffuse[2]*max(0.,dot(roomDirection[2],detailNormal)),0.,1.);
  }
`;
const fragmentShader=/* glsl */`
  uniform sampler2D mainSheet;
  uniform vec3 roomDirection[3],roomDiffuse[3],skyTangent,skyBack,roomFogTint;
  varying vec2 tc;
  varying vec3 vertexLight,detailNormal;
  varying float transmission;
  void main(){
    vec4 paint=texture2D(mainSheet,tc);
    #ifdef FIELD_BLEND
      if(paint.a<.5/255.)discard;
      float opacity=paint.a;
    #else
      float opacity=1.;
    #endif
    vec3 n=detailNormal*inversesqrt(max(1.e-10,dot(detailNormal,detailNormal)));
    float facing=dot(n,roomDirection[0]);
    vec3 direct=skyTangent + max(0.,facing)*(roomDiffuse[0]-skyTangent)
       + min(0.,facing)*(skyTangent-skyBack);
    vec3 lit=paint.rgb*clamp(vertexLight+direct,0.,1.);
    vec3 value=mix(roomFogTint,lit,transmission);
    gl_FragColor=sRGBTransferEOTF(vec4(clamp(value,0.,1.),opacity));
    #include <colorspace_fragment>
  }
`;

export function originalFieldMesh(THREE,controller,part,map,detail,geo){
  const role=part?.fieldSurface,blend=part?.blend;
  if(!role || !part.foliage || role.bump!==false || typeof blend!=='boolean' ||
     role.family!==(blend?'a_alpha':'a_simple') || part.cutout || part.actor || part.prop ||
     part.wall || part.cellProp || part.normal || detail || !map?.isTexture ||
     map.colorSpace!==THREE.NoColorSpace || !geo?.index || !geo.hasAttribute('position') ||
     !geo.hasAttribute('uv') || geo.hasAttribute('normal') || geo.hasAttribute('tangent'))return;
  const state=controller?.fieldLighting?.();
  if(!state || !applyBasis(THREE,geo,part))return;
  // L0 leaves already contain a triangle pair with opposing windings.
  // Drawing both faces twice would composite a half-opaque leaf to 75%.
  const material=new THREE.ShaderMaterial({
    name:'Historical field '+role.family,vertexShader,fragmentShader,
    uniforms:{...state,mainSheet:{value:map}},defines:blend?{FIELD_BLEND:1}:{},
    side:THREE.FrontSide,transparent:blend,depthWrite:!blend,toneMapped:false
  });
  return new THREE.Mesh(geo,material);
}

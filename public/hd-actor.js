import {applyBasis} from './materials.js';

// The first pass blends the black shell and reflected light over the iris.
// The second adds unmasked shine. Use premultiplied blending so shine never
// receives the first pass's opacity.
export async function hdActorMaterial(THREE,part,geo,texture,rank){
  const a=part?.actor;
  if(!a?.shell && !a?.eye)return;
  const iris=a.eye && !a.shell && a.family==='h_envmask_specmap' && a.mask==='main' &&
    Number.isInteger(part.color) && part.color>=0 && part.color<=0xffffff && part.secondary==null;
  const shell=a.shell && !a.eye && a.family==='a_alpha_envmask_spec' && a.power===70;
  if(!a.hd || !a.envmask || (!shell&&!iris) ||
     !Array.isArray(a.specular) || a.specular.length!==3 ||
     !a.specular.every(v=>Number.isFinite(v) && (shell?v===2:v>=0&&v<=2)) ||
     !Number.isFinite(a.power) || a.power<1 || a.power>100 ||
     !part.skin || !part.lit || !part.texture || part.light || part.normal || part.cutout ||
     part.blend || part.foliage || !geo?.hasAttribute('skinIndex') || !geo.hasAttribute('skinWeight') ||
     geo.hasAttribute('normal') || geo.hasAttribute('tangent') || !geo.index?.count || geo.index.count%3)return;
  const map=await texture(part.texture,rank,'hdEncoded');
  if(!map?.isTexture || map.colorSpace!==THREE.NoColorSpace || !map.image ||
     (map.image.width!==32 && (!iris || map.image.width!==64)) ||
     map.image.height!==map.image.width || !applyBasis(THREE,geo,part))return;
  // Views have Three scene lights, without a reliable room environment.
  // Retain Lambert diffuse and the measured masked lobe.
  return new THREE.ShaderMaterial({
    name:iris?'HD lit eye':'HD Mon Calamari cornea',side:iris?THREE.DoubleSide:THREE.FrontSide,
    ...(shell && {transparent:true,depthWrite:false,blending:THREE.CustomBlending,
      blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor}),
    lights:true,fog:true,toneMapped:false,defines:iris?{LIT_IRIS:1}:{},
    uniforms:{...THREE.UniformsUtils.merge([THREE.UniformsLib.lights,THREE.UniformsLib.fog]),
      ...(iris && {pigment:{value:new THREE.Color(part.color)}}),
      sheet:{value:map},shine:{value:new THREE.Vector3(...a.specular)},power:{value:a.power}},
    vertexShader: `
      #include <skinning_pars_vertex>
      #if NUM_DIR_LIGHTS > 0
        struct DirectionalLight { vec3 direction; vec3 color; };
        uniform DirectionalLight directionalLights[NUM_DIR_LIGHTS];
      #endif
      #ifdef LIT_IRIS
        varying vec3 eyeLight;
        uniform vec3 ambientLightColor;
        #if NUM_HEMI_LIGHTS > 0
          struct HemisphereLight { vec3 direction; vec3 skyColor; vec3 groundColor; };
          uniform HemisphereLight hemisphereLights[NUM_HEMI_LIGHTS];
        #endif
      #endif
      #include <fog_pars_vertex>
      uniform vec3 shine;
      uniform float power;
      varying vec2 tc;
      varying vec3 N,V,H,pointShine,keyShine;
      varying float transmittance;
      vec3 unitOrZero(vec3 d){return d*inversesqrt(max(dot(d,d),1.e-12));}
      void main(){
        vec3 transformed=position;
        vec3 objectNormal=normal;
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>
        #include <project_vertex>
        tc=uv;
        vec3 world=(modelMatrix*vec4(transformed,1.)).xyz;
        mat3 basis=mat3(modelMatrix);
        vec3 delta=cameraPosition-world;
        vec3 viewer=unitOrZero(delta);
        N=unitOrZero(objectNormal);
        V=unitOrZero(viewer*basis);
        pointShine=vec3(0.);
        #include <fog_vertex>
        #ifdef LIT_IRIS
          vec3 vn=unitOrZero(normalMatrix*objectNormal);
          eyeLight=ambientLightColor;
          #if NUM_HEMI_LIGHTS > 0
            for(int i=0;i<NUM_HEMI_LIGHTS;i++){
              float up=.5+.5*dot(vn,hemisphereLights[i].direction);
              eyeLight+=mix(hemisphereLights[i].groundColor,hemisphereLights[i].skyColor,up);
            }
          #endif
          #if NUM_DIR_LIGHTS > 0
            for(int i=0;i<NUM_DIR_LIGHTS;i++)
              eyeLight+=directionalLights[i].color*max(0.,dot(vn,directionalLights[i].direction));
          #endif
        #endif
        #if NUM_DIR_LIGHTS > 0
          vec3 dir=unitOrZero(directionalLights[0].direction*mat3(viewMatrix));
          H=unitOrZero(dir+viewer)*basis;
          keyShine=directionalLights[0].color;
        #else
          H=keyShine=vec3(0.);
        #endif
        transmittance=1.;
      }`,
    fragmentShader: `
      varying vec2 tc;
      varying vec3 N,V,H,pointShine,keyShine;
      varying float transmittance;
      uniform sampler2D sheet;
      #ifdef LIT_IRIS
        uniform vec3 pigment;
        varying vec3 eyeLight;
      #endif
      uniform vec3 shine;
      uniform float power;
      #include <fog_pars_fragment>
      void main(){
        vec4 paint=texture2D(sheet,tc);
        float mask=paint.a;
        #ifdef LIT_IRIS
          float opacity=1.;
        #else
          float opacity=min(1.,mask+mask);
        #endif
        vec3 n=N*inversesqrt(max(dot(N,N),1.e-10));
        vec3 h=H*inversesqrt(max(dot(H,H),1.e-10));
        vec3 spec=keyShine*shine*pow(clamp(dot(n,h),0.,1.),power)+pointShine;
        #ifdef LIT_IRIS
          vec3 base=sRGBTransferEOTF(paint).rgb*pigment*eyeLight/3.14159265;
          gl_FragColor=vec4(base+spec*mask,1.);
        #else
          gl_FragColor=vec4(spec,opacity);
        #endif
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            float fog=1.-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);
          #else
            float fog=smoothstep(fogNear,fogFar,vFogDepth);
          #endif
          gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor*opacity,fog);
        #endif
        #include <colorspace_fragment>
      }`
  });
}

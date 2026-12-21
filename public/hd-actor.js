import {applyBasis} from './materials.js';
import {shadowVertexPars,shadowFragmentPars,receiveHDShadow} from './hd-shadow.js';

const roles=new Map([
  ['a_envmask_specmap',['main',false,true]],
  ['h_simple_bump',['none',false,false]],
  ['h_specmap_bump',['main',false,false]],
  ['h_color2_specmap_bump',['normal',true,false]],
  ['h_color2_specmap_bump_aniso',['normal',true,false]]
]);

// Preserve the authored clothing, face and separate gloss programs. The
// measured CNRM sheets are DXT5 with X in alpha and Y in green. The regular
// RGB normal role and its guard remain unchanged for every other consumer.
async function wardrobeMaterial(THREE,controller,part,geo,texture,rank){
  const a=part.actor;
  if(!a.hd || !controller?.wardrobeLighting?.(a.wardrobe) || !part.skin || !part.lit ||
     part.light || part.blend || part.cutout || part.foliage || !part.texture ||
     !geo?.hasAttribute('skinIndex') || !geo.hasAttribute('skinWeight') ||
     geo.hasAttribute('normal') || !geo.index?.count || geo.index.count%3)return;
  const [main,detail,spec,hue]=await Promise.all([
    texture(part.texture,rank,'hdEncoded'),
    part.normal && texture(part.normal,rank,a.compressed?'hdEncoded':true),
    a.specMap && texture(a.specMap,rank,'hdEncoded'),
    a.hueMap && texture(a.hueMap,rank,'hdEncoded')
  ]);
  const raw=m=>m?.isTexture&&m.colorSpace===THREE.NoColorSpace;
  if(!controller.wardrobeLighting(a.wardrobe)||!raw(main)||(part.normal&&!raw(detail))||
     (a.specMap&&!raw(spec))||(a.hueMap&&!raw(hue))||!applyBasis(THREE,geo,part))return;
  const material=a.plain ? controller.plain(part,main,spec,hue,geo) :
    a.envmask ? controller.environment(part,main,geo) : controller.material(part,main,detail,geo,spec);
  if(!material)return;
  material.name='HD '+a.wardrobe+' wardrobe '+a.family;
  if(a.wardrobe==='portal')return material;
  material.userData.hdActor=true;
  return exteriorShadows(THREE,material);
}

// The first pass blends the black shell and reflected light over the iris.
// The second adds unmasked shine. Use premultiplied blending so shine never
// receives the first pass's opacity. An ordinary scene has no cell cube.
async function cornea(THREE,controller,part,geo,texture,rank){
  const a=part.actor;
  if(!controller?.shellLighting || !a.hd || !a.envmask || a.family!=='a_alpha_envmask_spec' || a.power!==70 ||
     !Array.isArray(a.specular) || a.specular.length!==3 || !a.specular.every(v=>v===2) ||
     !part.skin || !part.lit || !part.texture || part.light || part.normal || part.cutout ||
     part.blend || part.foliage || !geo?.hasAttribute('skinIndex') || !geo.hasAttribute('skinWeight') ||
     geo.hasAttribute('normal') || geo.hasAttribute('tangent') || !geo.index?.count || geo.index.count%3)return;
  const map=await texture(part.texture,rank,'hdEncoded');
  if(!map?.isTexture || map.colorSpace!==THREE.NoColorSpace || map.image?.width!==32 ||
     map.image.height!==32 || !applyBasis(THREE,geo,part))return;
  const scene=controller.shellLighting();
  return new THREE.ShaderMaterial({
    name:'HD Mon Calamari cornea', transparent:true, depthWrite:false, side:THREE.FrontSide,
    blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor,
    lights:!scene,fog:!scene,toneMapped:false,defines:scene?{CELL_LIGHTS:1}:{},
    uniforms:{...(scene??THREE.UniformsUtils.merge([THREE.UniformsLib.lights,THREE.UniformsLib.fog])),
      sheet:{value:map},shine:{value:new THREE.Vector3(...a.specular)},power:{value:a.power}},
    vertexShader: `
      #include <skinning_pars_vertex>
      #ifdef CELL_LIGHTS
        uniform vec3 roomDirection[3],roomPoint[5],roomFalloff[5],roomKeyShine,roomShine;
        uniform float roomFogDensity;
      #else
        #if NUM_DIR_LIGHTS > 0
          struct DirectionalLight { vec3 direction; vec3 color; };
          uniform DirectionalLight directionalLights[NUM_DIR_LIGHTS];
        #endif
        #include <fog_pars_vertex>
      #endif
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
        #ifdef CELL_LIGHTS
          H=unitOrZero(roomDirection[0]+viewer)*basis;
          keyShine=roomKeyShine;
          vec3 offset=roomPoint[0]-world;
          vec3 dir=unitOrZero(offset);
          vec3 nw=unitOrZero(basis*N);
          if(dot(nw,dir)>0.){
            float d=length(offset);
            float falloff=max(.00001,dot(roomFalloff[0],vec3(1.,d,d*d)));
            float nh=clamp(dot(nw,unitOrZero(dir+viewer)),0.,1.);
            pointShine=clamp(shine*roomShine*pow(nh,power)/falloff,0.,1.);
          }
          transmittance=exp(-dot(delta,delta)*roomFogDensity*roomFogDensity);
        #else
          #include <fog_vertex>
          #if NUM_DIR_LIGHTS > 0
            vec3 dir=unitOrZero(directionalLights[0].direction*mat3(viewMatrix));
            H=unitOrZero(dir+viewer)*basis;
            keyShine=directionalLights[0].color;
          #else
            H=keyShine=vec3(0.);
          #endif
          transmittance=1.;
        #endif
      }`,
    fragmentShader: `
      varying vec2 tc;
      varying vec3 N,V,H,pointShine,keyShine;
      varying float transmittance;
      uniform sampler2D sheet;
      uniform vec3 shine;
      uniform float power;
      #ifdef CELL_LIGHTS
        uniform bool hasEnvironment;
        uniform samplerCube cellEnvironment;
        uniform vec3 roomFogTint;
      #else
        #include <fog_pars_fragment>
      #endif
      void main(){
        float mask=texture2D(sheet,tc).a;
        float opacity=min(1.,mask+mask);
        vec3 n=N*inversesqrt(max(dot(N,N),1.e-10));
        vec3 h=H*inversesqrt(max(dot(H,H),1.e-10));
        vec3 spec=keyShine*shine*pow(clamp(dot(n,h),0.,1.),power)+pointShine;
        #ifdef CELL_LIGHTS
          vec3 base=vec3(0.);
          if(hasEnvironment){
            vec3 ray=reflect(-V,n)*vec3(1.,1.,-1.);
            base=mask*sRGBTransferOETF(textureCube(cellEnvironment,ray)).rgb;
          }
          vec3 color=mix(roomFogTint,base,transmittance)*opacity + spec*transmittance;
          gl_FragColor=sRGBTransferEOTF(vec4(clamp(color,0.,1.),opacity));
        #else
          gl_FragColor=vec4(spec,opacity);
        #endif
        #include <colorspace_fragment>
        #if !defined(CELL_LIGHTS) && defined(USE_FOG)
          #ifdef FOG_EXP2
            float fog=1.-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);
          #else
            float fog=smoothstep(fogNear,fogFar,vFogDepth);
          #endif
          gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor*opacity,fog);
        #endif
      }`
  });
}

// Use only with a private geometry, exactly as in the original actor path.
export async function hdActorMaterial(THREE,controller,part,geo,texture,rank){
  if(part?.actor?.shell)return cornea(THREE,controller,part,geo,texture,rank);
  if(part?.actor?.wardrobe)return wardrobeMaterial(THREE,controller,part,geo,texture,rank);
  const a=part?.actor,role=roles.get(a?.family);
  if(!a?.hd || !role || !part.basis || !part.lit || part.light || part.blend ||
     part.cutout || part.foliage || !part.skin || !part.texture || !controller?.fieldLighting?.() ||
     !geo?.hasAttribute('skinIndex') || !geo.hasAttribute('skinWeight') ||
     geo.hasAttribute('normal') || !geo.index || !geo.index.count || geo.index.count%3 ||
     role[0]!==a.mask || role[1]!==!!a.dual || role[2]!==!!a.envmask ||
     !!a.envmask===!!part.normal || a.compressed || a.specMap || a.plain)return;
  const [main,nrm]=await Promise.all([
    texture(part.texture,rank,'hdEncoded'),
    part.normal?texture(part.normal,rank,true):null
  ]);
  const raw=m=>m?.isTexture&&m.colorSpace===THREE.NoColorSpace;
  if(!controller.fieldLighting() || !raw(main) || (part.normal&&!raw(nrm)) ||
     !applyBasis(THREE,geo,part))return;
  const material=a.envmask ? controller.environment(part,main,geo)
    : controller.material(part,main,nrm,geo);
  if(!material)return;
  material.name='HD exterior actor '+a.family;
  return exteriorShadows(THREE,material);
}

function exteriorShadows(THREE,material){
  material.defines.AK_HD_ACTOR=1;
  material.vertexShader=shadowVertexPars+material.vertexShader;
  material.fragmentShader=shadowFragmentPars+material.fragmentShader;
  material.userData.hdActor=true;
  return receiveHDShadow(THREE,material);
}

import {applyBasis,sourceSize,isActorBC3} from './materials.js';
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
    texture(part.texture,rank,'hdEncoded','actor'),
    part.normal && texture(part.normal,rank,a.compressed?'hdEncoded':true,'actor'),
    a.specMap && texture(a.specMap,rank,'hdEncoded','actor'),
    a.hueMap && texture(a.hueMap,rank,'hdEncoded','actor')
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
async function eyeMaterial(THREE,controller,part,geo,texture,rank){
  const a=part.actor;
  const iris=a.eye && !a.shell && a.family==='h_envmask_specmap' && a.mask==='main' &&
    Number.isInteger(part.color) && part.color>=0 && part.color<=0xffffff && part.secondary==null;
  const shell=a.shell && !a.eye && a.family==='a_alpha_envmask_spec' && a.power===70;
  if(!controller?.shellLighting || !a.hd || !a.envmask || (!shell&&!iris) ||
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
  const scene=controller.shellLighting();
  if(iris && scene){
    const material=controller.environment(part,map,geo);
    if(!material)return;
    material.name='HD reflecting eye';
    return controller.fieldLighting() ? exteriorShadows(THREE,material) : material;
  }
  // Connected views currently have Three scene lights, without a reliable
  // room environment. Retain Lambert diffuse and the measured masked lobe.
  return new THREE.ShaderMaterial({
    name:iris?'HD lit eye':'HD Mon Calamari cornea',side:iris?THREE.DoubleSide:THREE.FrontSide,
    ...(shell && {transparent:true,depthWrite:false,blending:THREE.CustomBlending,
      blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor}),
    lights:!scene,fog:!scene,toneMapped:false,defines:scene?{CELL_LIGHTS:1}:iris?{LIT_IRIS:1}:{},
    uniforms:{...(scene??THREE.UniformsUtils.merge([THREE.UniformsLib.lights,THREE.UniformsLib.fog])),
      ...(iris && {pigment:{value:new THREE.Color(part.color)}}),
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
        #ifdef LIT_IRIS
          varying vec3 eyeLight;
          uniform vec3 ambientLightColor;
          #if NUM_HEMI_LIGHTS > 0
            struct HemisphereLight { vec3 direction; vec3 skyColor; vec3 groundColor; };
            uniform HemisphereLight hemisphereLights[NUM_HEMI_LIGHTS];
          #endif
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
        #endif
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
      #ifdef CELL_LIGHTS
        uniform bool hasEnvironment;
        uniform samplerCube cellEnvironment;
        uniform vec3 roomFogTint;
      #else
        #include <fog_pars_fragment>
      #endif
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
        #ifdef CELL_LIGHTS
          vec3 base=vec3(0.);
          if(hasEnvironment){
            vec3 ray=reflect(-V,n)*vec3(1.,1.,-1.);
            base=mask*sRGBTransferOETF(textureCube(cellEnvironment,ray)).rgb;
          }
          vec3 color=mix(roomFogTint,base,transmittance)*opacity + spec*transmittance;
          gl_FragColor=sRGBTransferEOTF(vec4(clamp(color,0.,1.),opacity));
        #elif defined(LIT_IRIS)
          vec3 base=sRGBTransferEOTF(paint).rgb*pigment*eyeLight/3.14159265;
          gl_FragColor=vec4(base+spec*mask,1.);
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

// Optional linear companion. Limit checks to the two demonstrated source
// pairings and reject even a single missing or regenerated level.
function plateChain(map,source,selected){
  const bc3=isActorBC3(map);
  if(!(map?.isDataTexture || bc3) || !map.image || map.generateMipmaps!==false ||
     sourceSize(map)?.width!==source || sourceSize(map).height!==source ||
     map.image.width!==selected || map.image.height!==selected ||
     !Array.isArray(map.mipmaps) || map.mipmaps.length!==1+Math.log2(selected))return false;
  for(let i=0;i<map.mipmaps.length;i++){
    const m=map.mipmaps[i];
    if(m?.width!==(selected>>i) || m.height!==(selected>>i) ||
       m.data?.byteLength!==(bc3 ? 16*Math.ceil(m.width/4)*Math.ceil(m.height/4) : 4*m.width*m.height))return false;
  }
  return true;
}
async function plateFinish(THREE,part,main,nrm,texture,rank){
  const a=part.actor,p=a.plate,w=main.image?.width,n=nrm?.image?.width;
  if(!p || !a.dual || a.mask!=='normal' || !Number.isInteger(part.secondary) ||
     ![256,1024].includes(p.size) || ![512,1024].includes(n) ||
     w!==Math.min(n,p.size) || !plateChain(main,p.size,w) || !plateChain(nrm,1024,n) ||
     typeof p.key!=='string' || !/^[a-f0-9]{24}$/.test(p.key) ||
     p.key===part.texture || p.key===part.normal)return;
  try{
    const map=await texture(p.key,rank,'hdEncoded','actor');
    if(map!==main && map!==nrm && map?.colorSpace===THREE.NoColorSpace &&
       plateChain(map,p.size,w))return map;
  }catch{ /* Retain the authored paint when the optional resource fails. */ }
}

// Use only with a private geometry, exactly as in the original actor path.
export async function hdActorMaterial(THREE,controller,part,geo,texture,rank){
  if(part?.actor?.shell||part?.actor?.eye)return eyeMaterial(THREE,controller,part,geo,texture,rank);
  if(part?.actor?.wardrobe)return wardrobeMaterial(THREE,controller,part,geo,texture,rank);
  const a=part?.actor,role=roles.get(a?.family);
  if(!a?.hd || !role || !part.basis || !part.lit || part.light || part.blend ||
     part.cutout || part.foliage || !part.skin || !part.texture || !controller?.fieldLighting?.() ||
     !geo?.hasAttribute('skinIndex') || !geo.hasAttribute('skinWeight') ||
     geo.hasAttribute('normal') || !geo.index || !geo.index.count || geo.index.count%3 ||
     role[0]!==a.mask || role[1]!==!!a.dual || role[2]!==!!a.envmask ||
     !!a.envmask===!!part.normal || a.compressed || a.specMap || a.plain)return;
  const [main,nrm]=await Promise.all([
    texture(part.texture,rank,'hdEncoded','actor'),
    part.normal?texture(part.normal,rank,true):null
  ]);
  const raw=m=>m?.isTexture&&m.colorSpace===THREE.NoColorSpace;
  if(!controller.fieldLighting() || !raw(main) || (part.normal&&!raw(nrm)) ||
     !applyBasis(THREE,geo,part))return;
  const finish=a.plate ? await plateFinish(THREE,part,main,nrm,texture,rank) : undefined;
  if(!controller.fieldLighting())return;
  const material=a.envmask ? controller.environment(part,main,geo)
    : controller.material(part,main,nrm,geo);
  if(!material)return;
  if(finish){
    material.defines.AK_PLATE_ORM=1;
    if(a.plate.dyeFloor===128 && a.plate.size===256)
      material.defines.AK_PLATE_MID_DYE=1;
    material.uniforms.plateSheet={value:finish};
  }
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

// Authored surfaces from operator-registered meshes. Keep stock programs
// independent from optional remaster-only shadow reception and samplers.
import {shadowVertexPars,shadowVertex,shadowFragmentPars,receiveHDShadow} from './hd-shadow.js';
import {sourceSize,isFixtureBC3} from './materials.js';
const roles={
  c_simple:['HD','BAKED','VERTEX_RAMP'],w2_c_simple_bump:['HD','BAKED','BUMP'],
  a_spec:['HD','SHINE','UNMASKED'],
  a_simple:[], a_alpha:['ALPHA'], a_punchout:['PUNCH'],
  a_alpha_bump:['HD','ALPHA','BUMP'],a_punchout_bump:['HD','PUNCH','BUMP'],
  a_specmap_bump_detail:['HD','BUMP','DETAIL','SHINE','MAIN_GLOSS'],
  a_simple_bump:['BUMP'],a_detail_bump:['BUMP','DETAIL'],
  a_simple_bump_decal:['BUMP','DECAL'],
  a_emis_full:['FULL'],a_emismap:['EMIS'],a_emismap_bump:['BUMP','LIT_WINDOW'],
  a_specmap:['SHINE','MASK'],a_detail_specmap:['DETAIL','SHINE','MASK'],
  a_specmap_bump:['BUMP','SHINE','MAIN_GLOSS'],
  a_envmask_specmap:['ENV','SHINE','MASK'],
  a_alpha_envmask_spec_collide:['ENV','SHINE','MASK','GLASS'],
  h_color2:['HUE'],h_color2_bump:['BUMP','HUE'],
  h_color2_specmap_bump:['BUMP','HUE','SHINE','NORMAL_GLOSS'],
  h_color2_envmask_specmap:['ENV','HUE','SHINE','MASK','RED_GLOSS']
};

const vertexShader=(hd,rock,opaque)=>/* glsl */`
  ${hd?shadowVertexPars:''}
  ${rock?'varying vec3 rockView;\n  ':opaque?'varying vec3 opaqueView;\n  ':''}uniform vec3 roomAmbient,roomDirection[3],roomDiffuse[3],emission;
  uniform float roomFogDensity;
  #ifdef FIX_BAKED
    attribute vec3 fixtureAmbient;
  #endif
  #ifdef FIX_VERTEX_RAMP
    uniform vec3 skyTangent,skyBack;
  #endif
  varying vec2 tc;
  varying float transmission;
  varying vec3 ambientFill,key;
  #ifdef FIX_DETAIL
    attribute vec2 fixtureDetail;
    varying vec2 layerUV;
  #endif
  #ifdef FIX_BUMP
    attribute vec4 fixtureTangent;
  #else
    varying vec3 geometric;
  #endif
  #ifdef FIX_ENV
    varying vec3 environmentEye;
  #endif
  #ifdef FIX_SHINE
    varying vec3 halfway;
  #endif
  vec3 unit(vec3 x){return x*inversesqrt(max(1.e-12,dot(x,x)));}
  #ifdef FIX_BRUSH
    varying float brushOpacity;
  #endif
  void main(){
    mat4 frameToWorld=modelMatrix;
    vec3 localNormal=normal;
    #ifdef FIX_BRUSH
      frameToWorld=modelMatrix*instanceMatrix;
      localNormal=normalize(mat3(instanceMatrix)*normal);
      brushOpacity=instanceColor.x;
    #endif
    vec4 world=frameToWorld*vec4(position,1.);
    gl_Position=projectionMatrix*viewMatrix*world;
    ${hd?'vec3 transformedNormal=normalMatrix*localNormal; vec4 worldPosition=world;'+shadowVertex:''}
    vec3 ray=cameraPosition-world.xyz;
    transmission=exp(-dot(ray,ray)*roomFogDensity*roomFogDensity);
    tc=uv;
    #ifdef FIX_DETAIL
      layerUV=fixtureDetail;
    #endif
    // Rigid fixture rotations, including hillside alignment. Build the key
    // and halfway vectors in object space before projecting onto DOT3.
    mat3 rotation=mat3(frameToWorld);
    vec3 worldNormal=unit(rotation*normal);
    vec3 source=unit(roomDirection[0]*rotation);
    vec3 view=unit(ray*rotation);
    vec3 h=unit(source+view);
    #ifdef FIX_BAKED
      vec3 fill=fixtureAmbient+emission
        +max(0.,dot(roomDirection[1],worldNormal))*roomDiffuse[1]
        +max(0.,dot(roomDirection[2],worldNormal))*roomDiffuse[2];
      ambientFill=clamp(fill,0.,1.);
    #else
      ambientFill=clamp(roomAmbient+emission
        +max(0.,dot(roomDirection[1],worldNormal))*roomDiffuse[1]
        +max(0.,dot(roomDirection[2],worldNormal))*roomDiffuse[2],0.,1.);
    #endif
    #ifdef FIX_BUMP
      vec3 t=fixtureTangent.xyz;
      mat3 frame=mat3(t,cross(normal,t)*fixtureTangent.w,normal);
      key=source*frame;${rock?'\n      rockView=view*frame;':opaque?'\n      opaqueView=view*frame;':''}
      h=h*frame;
      #ifdef FIX_LIT_WINDOW
        // The PP1.1 variant biases the direction for bounded interpolators.
        key=clamp(key,-1.,1.);
      #endif
    #else
      #ifdef FIX_VERTEX_RAMP
        // c_simple.vsh includes c_ambient.inc then diffuse.inc. Interpolate
        // two clamped vertex colors so only the front key receives shadows.
        float facing=dot(source,normal);
        vec3 indirect=fill+skyTangent+min(0.,facing)*(skyTangent-skyBack);
        ambientFill=clamp(indirect,0.,1.);
        key=clamp(indirect+max(0.,facing)*(roomDiffuse[0]-skyTangent),0.,1.)-ambientFill;
      #else
        key=source;
      #endif
      geometric=normal;
    #endif
    #ifdef FIX_SHINE
      halfway=h;
    #endif
    #ifdef FIX_ENV
      environmentEye=view;
    #endif
  }
`;

const treeLight=/* glsl */`
    // W2 cut branches, leaves and packed distant cards all retain MAIN.a.
    // Project the key onto the signed normal ramp in squared light values.
    vec3 lightDirection=unit(key);
    float cosNL=clamp(dot(unit(n),lightDirection),-1.,1.);
    vec3 sky=.65*skyTangent+.35*skyBack;
    vec3 bounce=sky*(.48+.22*(1.-abs(cosNL)));
    vec3 floorLight=skyTangent*skyTangent;
    vec3 excess=max(vec3(0.),roomDiffuse[0]*roomDiffuse[0]-floorLight);
    vec3 hemi=mix(floorLight,roomDiffuse[0]*roomDiffuse[0],max(cosNL,0.))
      +(skyBack*skyBack-floorLight)*max(-cosNL,0.);
    vec3 incident=vec3(max(0.,cosNL));
    #if FIX_CANOPY != 4
      #ifdef FIX_BUMP
        float sheet=mix(cosNL,lightDirection.z,.55);
      #else
        float sheet=cosNL;
      #endif
      float width=sqrt(.24+.76*sheet*sheet);
      vec3 through=.58*(.5+.5*clamp(2.5*pigment,0.,1.));
      vec3 lobe=.5*((width+sheet)+(width-sheet)*through);
      float spread=.26+.24*(1.-mainColor.a);
      #if FIX_CANOPY >= 2
        spread+=.24;
      #endif
      incident=mix(lobe,.25*(1.+through),spread);
      float gain=.36;
      #if FIX_CANOPY == 1
        // Rolled branch ribbons scatter on both sides without transmission.
        incident=vec3(.20+.48*abs(sheet));
        gain+=.18;
      #elif FIX_CANOPY == 3
        gain+=.16;
      #endif
      float luma=dot(pigment,vec3(.2126,.7152,.0722));
      float yellow=clamp(4.*(min(pigment.r,pigment.g)-pigment.b-.08),0.,1.)
        *clamp(8.*(pigment.g-pigment.r+.04),0.,1.)*clamp(4.*(luma-.25),0.,1.);
      float dark=max(0.,1.-2.*luma);
      gain=1.+gain*dark*dark-.16*yellow;
      #if FIX_CANOPY == 2
        gain-=.24*clamp(4.*(luma-.42),0.,1.);
      #endif
      pigment=mix(pigment,vec3(luma),.22*yellow)*gain;
    #endif
    // Darken the directional excess once. Keep ambient and sky unshadowed.
    value=pigment*sqrt(max(vec3(0.),ambientFill*ambientFill+hemi+
      bounce*bounce+excess*(incident*sunVisibility-max(0.,cosNL))));
    float peak=max(value.r,max(value.g,value.b));
    float over=max(0.,peak-.76);
    value*=(peak-over+over/(1.+over/.24))/max(.00001,peak);
`;

const rockLight=/* glsl */`
    // W11 BC3 channels carry cavity, perceptual roughness, metallic and
    // luminance relief. Do not use the alpha channel as a coverage mask.
    vec3 orm=texture2D(rockORM,tc).rgb;
    vec3 N=unit(n),V=unit(rockView),L=unit(key),H=unit(V+L);
    float nl=max(0.,dot(N,L)),nv=max(0.,dot(N,V));
    float nh=clamp(dot(N,H),0.,1.),vh=clamp(dot(V,H),0.,1.);
    float a=max(.045,orm.g*orm.g),a2=a*a;
    float d=nh*nh*(a2-1.)+1.;
    float distribution=a2/(d*d);
    float visibility=.5/max(.00001,nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2));
    vec3 baseLinear=sRGBTransferEOTF(vec4(pigment,1.)).rgb;
    vec3 f0=mix(vec3(.04),baseLinear,orm.b);
    vec3 fresnel=f0+(1.-f0)*pow(1.-vh,5.);
    // Split the already shaded diffuse from its direct increment. The
    // cavity map attenuates indirect energy once. Keep cast shadowing
    // on the incident beam, and avoid darkening the direct light twice.
    vec3 fill=ambientFill+skyTangent+min(0.,facing)*(skyTangent-skyBack);
    vec3 old=sRGBTransferEOTF(vec4(value,1.)).rgb;
    vec3 indirect=min(old,sRGBTransferEOTF(vec4(pigment*clamp(fill,0.,1.),1.)).rgb);
    vec3 keyEnergy=max(vec3(0.),sRGBTransferEOTF(vec4(roomDiffuse[0],1.)).rgb
                            -sRGBTransferEOTF(vec4(skyTangent,1.)).rgb);
    vec3 reflected=distribution*visibility*nl*sunVisibility*keyEnergy*fresnel;
    if(nv<=0.)reflected=vec3(0.);
    vec3 result=(indirect*orm.r+(old-indirect)*(1.-fresnel))*(1.-orm.b)+reflected;
    value=sRGBTransferOETF(vec4(clamp(result,0.,1.),1.)).rgb;
`;

// Matched opaque dielectrics. R is indirect accessibility, G is perceptual
// roughness. Do not promote the producer's blue floor to a metal signal, or
// use A as opacity. The existing four rock programs stay separate.
const opaqueLight=/* glsl */`
    vec2 rg=texture2D(opaqueORM,tc).rg;
    vec3 N=unit(n),V=unit(opaqueView),L=unit(key),H=unit(V+L);
    float nl=clamp(dot(N,L),0.,1.),nv=clamp(dot(N,V),0.,1.);
    float nh=clamp(dot(N,H),0.,1.),vh=clamp(dot(V,H),0.,1.);
    // Isolate the beam from the unshadowed field in each original light
    // model. Ambient and local lights remain outside the cavity mask.
    vec3 local=ambientFill*ambientFill;
    #ifdef FIX_CANOPY
      float cosine=clamp(dot(N,L),-1.,1.);
      vec3 horizon=skyTangent*skyTangent;
      vec3 sky=.65*skyTangent+.35*skyBack;
      vec3 bounce=sky*(.48+.22*(1.-abs(cosine)));
      vec3 hemi=mix(horizon,roomDiffuse[0]*roomDiffuse[0],nl)
        +(skyBack*skyBack-horizon)*max(-cosine,0.);
      vec3 beam=max(vec3(0.),roomDiffuse[0]*roomDiffuse[0]-horizon)*nl;
      vec3 field=max(vec3(0.),hemi-beam);
      vec3 indirect=(field+bounce*bounce)*rg.x;
      vec3 visible=beam*sunVisibility;
    #else
      vec3 fill=clamp(ambientFill+skyTangent+min(0.,facing)*(skyTangent-skyBack),0.,1.);
      vec3 lit=clamp(ambientFill+direct,0.,1.);
      vec3 floorEnergy=min(fill*fill,lit*lit);
      local=min(local,floorEnergy);
      vec3 field=floorEnergy-local;
      vec3 indirect=field*rg.x;
      vec3 visible=max(vec3(0.),lit*lit-floorEnergy);
    #endif
    // Normalize diffuse response to the old mid-roughness control.
    float variance=.25*rg.y*rg.y;
    float diffuse=(1.-.5*variance/(variance+.33))/(1.-.5*.0625/(.0625+.33));
    // GGX dielectric with correlated visibility. Suppress back-lit tangent
    // frames and broaden highlights on sub-pixel normal variation.
    vec2 wide=texture2D(normalSheet,tc,1.).xy*2.-1.;
    vec2 delta=n.xy-wide;
    float variation=min(1.,6.*dot(delta,delta));
    float r=clamp(rg.y,.34,.98);
    float a2=min(1.,r*r*r*r+.125*variation);
    float d=1.+(a2-1.)*nh*nh;
    vec2 lambda=sqrt(a2+(1.-a2)*vec2(nl*nl,nv*nv));
    float smith=.5/max(dot(vec2(nl,nv),lambda.yx),.0001);
    float fresnel=.04+.96*pow(1.-vh,5.);
    float eye=clamp(V.z*12.,0.,1.)*clamp(nv*12.,0.,1.);
    float support=eye*clamp(L.z*8.,0.,1.)*clamp(nl*8.,0.,1.);
    vec3 glint=visible*(min(.22,fresnel*(a2/(d*d))*smith)*support);
    vec3 beamDiffuse=visible*(diffuse*(1.-fresnel*support));
    // A uniform ambient field has no direction-dependent reflection.
    vec3 tangent2=skyTangent*skyTangent;
    vec3 contrast=clamp((tangent2-skyBack*skyBack)/max(tangent2,vec3(.00001)),0.,1.);
    float reflected=clamp(2.*nv*dot(N,L)-dot(L,V),0.,1.);
    float skyF=.04+(max(.04,1.-r)-.04)*pow(1.-nv,5.);
    vec3 returned=min(field*rg.x,tangent2)*(eye*skyF*(1.-a2))*(.25+.75*reflected*contrast);
    value=sqrt(max(vec3(0.),pigment*pigment*(local+indirect-returned+beamDiffuse)+returned+glint));
    #ifdef FIX_CANOPY
      float peak=max(value.r,max(value.g,value.b));
      float over=max(0.,peak-.76);
      value*=(peak-over+over/(1.+over/.24))/max(.00001,peak);
    #endif
`;

const fragmentShader=(hd,tree,rock,opaque)=>/* glsl */`
  ${hd?shadowFragmentPars:''}
  uniform sampler2D mainSheet;${rock?'\n  uniform sampler2D rockORM;\n  varying vec3 rockView;':opaque?'\n  uniform sampler2D opaqueORM;\n  varying vec3 opaqueView;':''}
  uniform vec3 roomDiffuse[3],roomFogTint,skyTangent,skyBack;
  varying vec2 tc;
  varying float transmission;
  varying vec3 ambientFill,key;
  #ifdef FIX_BUMP
    uniform sampler2D normalSheet;
  #else
    varying vec3 geometric;
  #endif
  #ifdef FIX_DETAIL
    varying vec2 layerUV;
  #endif
  #if defined(FIX_DETAIL) || defined(FIX_DECAL)
    uniform sampler2D layerSheet;
  #endif
  #ifdef FIX_MASK
    uniform sampler2D maskSheet;
  #endif
  #ifdef FIX_SHINE
    uniform vec3 roomKeyShine,shine;
    uniform float power;
    varying vec3 halfway;
  #endif
  #ifdef FIX_HUE
    uniform vec3 hueA,hueB;
  #endif
  #ifdef FIX_ENV
    uniform samplerCube cellEnvironment;
    uniform bool hasEnvironment;
    varying vec3 environmentEye;
  #endif
  vec3 unit(vec3 x){return x*inversesqrt(max(1.e-12,dot(x,x)));}
  #ifdef FIX_BRUSH
    varying float brushOpacity;
  #endif
  #ifdef FIX_BRUSH_LENS
    uniform float brushClearance;
  #endif
  void main(){
    vec4 mainColor=texture2D(mainSheet,tc);
    float opacity=1.;
    #ifdef FIX_ALPHA
      if(mainColor.a<.5/255.)discard;
      opacity=mainColor.a;
    #elif defined(FIX_PUNCH)
      if(mainColor.a<.5)discard;
    #endif
    #ifdef FIX_BRUSH
      opacity*=brushOpacity;
    #endif
    #ifdef FIX_BRUSH_LENS
      // Reciprocal clip w gives perspective depth at the fragment. A
      // nearby bent tip can be metres closer to the lens than its root.
      if(brushClearance>0.){
        float z=1./gl_FragCoord.w;
        opacity*=smoothstep(.40*brushClearance,.66*brushClearance,z);
        if(opacity<=0.)discard;
      }
    #endif
    #ifdef FIX_BUMP
      vec4 texel=texture2D(normalSheet,tc);
      vec3 n=texel.xyz*2.-1.;
      #ifdef FIX_SHINE
        n=unit(n);
      #endif
    #else
      vec3 n=unit(geometric);
    #endif
    vec3 pigment=mainColor.rgb;
    #ifdef FIX_HUE
      pigment*=mix(hueA,hueB,mainColor.a);
    #endif
    #ifdef FIX_DETAIL
      pigment*=texture2D(layerSheet,layerUV).rgb;
    #endif
    float facing=dot(key,n);
    float front=max(0.,facing);
    #ifdef FIX_DECAL
      vec4 decal=texture2D(layerSheet,tc);
      pigment=mix(pigment,decal.rgb,decal.a);
      front=clamp(mix(facing,key.z,decal.a),0.,1.);
    #endif
    ${hd?'float sunVisibility=getShadowMask(); front*=sunVisibility;':''}
    vec3 direct=skyTangent+front*(roomDiffuse[0]-skyTangent)
      +min(0.,facing)*(skyTangent-skyBack);
    #ifdef FIX_VERTEX_RAMP
      direct=key*sunVisibility;
    #endif
    #ifdef FIX_LIT_WINDOW
      direct+=vec3(mainColor.a);
    #endif
    vec3 value=pigment*clamp(ambientFill+direct,0.,1.);
    ${rock?rockLight:opaque?opaqueLight:tree?treeLight:''}
    #ifdef FIX_FULL
      value=pigment;
    #elif defined(FIX_EMIS)
      value=mix(value,pigment,mainColor.a);
    #endif
    #ifdef FIX_MASK
      vec4 mask=texture2D(maskSheet,tc);
    #endif
    #ifdef FIX_ENV
      if(hasEnvironment){
        vec3 reflected=reflect(-unit(environmentEye),n)*vec3(1.,1.,-1.);
        float weight=mask.a;
        #if !defined(FIX_HUE) && !defined(FIX_GLASS)
          weight=mainColor.a;
        #endif
        value=mix(value,sRGBTransferOETF(textureCube(cellEnvironment,reflected)).rgb,weight);
      }
    #endif
    vec3 spec=vec3(0.);
    #ifdef FIX_SHINE
      float strength=1.;
      #ifdef FIX_MAIN_GLOSS
        strength=mainColor.a;
      #elif defined(FIX_NORMAL_GLOSS)
        strength=texel.a;
      #elif defined(FIX_RED_GLOSS)
        strength=mask.r;
      #elif !defined(FIX_GLASS) && !defined(FIX_UNMASKED)
        strength=mask.a;
      #endif
      spec=strength*shine*roomKeyShine*pow(clamp(dot(n,unit(halfway)),0.,1.),power);
      ${hd?'spec*=sunVisibility;':''}
    #endif
    #ifdef FIX_GLASS
      // Source alpha blend followed by a separate unmasked additive pass.
      opacity=clamp(mainColor.a+mask.a,0.,1.);
      value=opacity*mix(roomFogTint,value,transmission)+spec*transmission;
    #else
      value=mix(roomFogTint,value+spec,transmission);
    #endif
    gl_FragColor=sRGBTransferEOTF(vec4(clamp(value,0.,1.),opacity));
    #include <colorspace_fragment>
  }
`;

function prepareFrame(THREE,geo,frame,bump,detail,baked){
  const count=geo.attributes.position?.count;
  const width=3+(bump?4:0)+(detail?2:0)+(baked?3:0);
  if(!count||!geo.index||geo.index.count%3||geo.attributes.uv?.count!==count||
     geo.attributes.normal||!frame||frame.length!==Math.ceil(count*width*4/3)*4)return false;
  let raw;
  try{raw=new Float32Array(Uint8Array.from(atob(frame),c=>c.charCodeAt(0)).buffer);}
  catch{return false;}
  if(raw.length!==count*width||!raw.every(Number.isFinite))return false;
  for(let i=0;i<raw.length;i+=width){
    if(Math.abs(Math.hypot(raw[i],raw[i+1],raw[i+2])-1)>.05||
       (bump&&Math.abs(raw[i+6])!==1))return false;
  }
  const buffer=new THREE.InterleavedBuffer(raw,width);
  geo.setAttribute('normal',new THREE.InterleavedBufferAttribute(buffer,3,0));
  if(bump)geo.setAttribute('fixtureTangent',new THREE.InterleavedBufferAttribute(buffer,4,3));
  if(detail)geo.setAttribute('fixtureDetail',new THREE.InterleavedBufferAttribute(buffer,2,width-2));
  if(baked)geo.setAttribute('fixtureAmbient',new THREE.InterleavedBufferAttribute(buffer,3,width-3));
  const idx=geo.index.array;
  for(let i=0;i<idx.length;i+=3){
    const t=idx[i+1];idx[i+1]=idx[i+2];idx[i+2]=t;
  }
  return true;
}

// The solid window mask selects unlit pigment in a_emismap. The bump
// program instead adds that mask to lighting before saturation. Keep fog
// and output conversion in the regular renderer, without color-key alpha.
export async function exteriorWindowMesh(THREE,part,geo,map,texture,rank){
  const f=part.exteriorWindow,bump=f?.family==='a_emismap_bump';
  if(!f || !(bump || f.family==='a_emismap') || bump!==!!f.normal ||
     part.cutout || part.blend || part.light || part.skin || part.lit ||
     part.screen || part.prop || part.basis || part.normal ||
     !map?.isTexture || map.colorSpace!==THREE.SRGBColorSpace)return;
  let normal;
  if(bump){
    try{ normal=await texture(f.normal,rank,true); }catch{ return; }
    if(!normal?.isTexture || normal.colorSpace!==THREE.NoColorSpace ||
       normal.image?.width!==map.image?.width || normal.image?.height!==map.image?.height)return;
  }
  if(!prepareFrame(THREE,geo,f.frame,bump,false,false))return;
  if(bump){
    geo.setAttribute('tangent',geo.getAttribute('fixtureTangent'));
    geo.deleteAttribute('fixtureTangent');
  }
  const material=new THREE.MeshLambertMaterial({map,normalMap:normal??null,side:THREE.DoubleSide});
  material.name='HD exterior '+f.family;
  material.customProgramCacheKey=()=>material.name;
  material.onBeforeCompile=shader=>{
    // Isolate scene irradiance, then combine with sampled paint in the
    // authored encoded color domain. Alpha is independent of scene opacity.
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <lights_lambert_fragment>',
        '#include <lights_lambert_fragment>\nmaterial.diffuseColor=vec3(1.);')
      .replace('#include <opaque_fragment>',`
        vec3 illumination=sRGBTransferOETF(vec4(clamp(outgoingLight,0.,1.),1.)).rgb;
        vec3 pigment=sRGBTransferOETF(diffuseColor).rgb;
        illumination=${bump?'min(vec3(1.),illumination+diffuseColor.a)':'mix(illumination,vec3(1.),diffuseColor.a)'};
        outgoingLight=sRGBTransferEOTF(vec4(illumination*pigment,1.)).rgb;
        #include <opaque_fragment>`);
  };
  return new THREE.Mesh(geo,material);
}

// Metal details and tangents occupy separate slots. Light with the prop's
// owner, even when the player views it through a door.
export async function portalPanelMesh(THREE,lights,part,geo,texture,rank){
  const f=part.panel||part.metalPanel;
  if(!lights?.wardrobeLighting('portal') || f?.family!=='a_specmap_bump_detail' ||
     f.bump!==true || f.detail!==true || f.gloss || f.hue ||
     part.actor || part.fixture || part.wall || part.cellProp || part.foliage ||
     part.blend || part.cutout || part.light || part.skin ||
     !Array.isArray(f.emission) || f.emission.length!==3 || f.emission.some(x=>x!==0))return;
  const ids=[part.texture,f.normal,f.layer];
  if(!ids.every(id=>typeof id==='string'&&/^[0-9a-f]{24}$/.test(id)) || new Set(ids).size!==3)return;
  const [base,normal,detail]=await Promise.all(ids.map((id,i)=>texture(id,rank,i===1?true:'hdEncoded')));
  if(!base || !normal || !detail || !prepareFrame(THREE,geo,f.frame,true,true,false))return;
  geo.setAttribute('tangent',geo.getAttribute('fixtureTangent'));
  geo.deleteAttribute('fixtureTangent');
  const material=lights.panel(f,base,normal,detail,geo);
  if(material)return new THREE.Mesh(geo,material);
}

// A punched plate uses MAIN.a for coverage, never as a gloss mask.
// Isolate both samplers so edge filtering cannot borrow the far side.
export async function punchedPlateMesh(THREE,lights,part,geo,texture,rank){
  const f=part.plate;
  if(!lights?.wardrobeLighting('portal') || f?.family!=='a_punchout_bump' ||
     !f.bump || f.detail || f.layer || part.blend || !part.cutout || part.light ||
     part.punchout?.alpha!==128 || part.punchout.clamp!=='clampUV' ||
     !f.normal || !part.texture || f.normal===part.texture)return;
  const [map,normal]=await Promise.all([part.texture,f.normal].map(k=>texture(k,rank,'hdEncoded','clampUV')));
  if(![map,normal].every(t=>t?.isTexture && t.wrapS===THREE.ClampToEdgeWrapping &&
      t.wrapT===THREE.ClampToEdgeWrapping) || !prepareFrame(THREE,geo,f.frame,true,false,false))return;
  geo.setAttribute('tangent',geo.getAttribute('fixtureTangent'));
  geo.deleteAttribute('fixtureTangent');
  const material=lights.portable(map,normal,null,geo,true);
  if(material)return new THREE.Mesh(geo,material);
}

function completeChain(t,w,h,companion=false){
  const bc3=companion&&isFixtureBC3(t);
  if(t.isCompressedTexture&&!bc3)return false;
  const power=n=>Number.isInteger(n)&&n>0&&n<=4096&&(n&(n-1))===0;
  if(!power(w)||!power(h)||
     w!==t.image?.width||h!==t.image?.height||t.generateMipmaps!==false||
     !Array.isArray(t.mipmaps)||t.mipmaps.length!==1+Math.log2(Math.max(w,h)))return false;
  for(let i=0;i<t.mipmaps.length;i++){
    const m=t.mipmaps[i];
    if(m?.width!==Math.max(1,w>>i)||m.height!==Math.max(1,h>>i)||
       m.data?.byteLength!==(bc3 ? 16*Math.ceil(m.width/4)*Math.ceil(m.height/4) : m.width*m.height*4))return false;
  }
  return true;
}

function matchedChain(t,base,nrm,halfNormal){
  // Equal selected mip sizes alone cannot prove source compatibility.
  const source=sourceSize(base),normal=sourceSize(nrm),orm=sourceSize(t);
  const w=base.image?.width,h=base.image?.height;
  if(!source || source.width!==orm?.width || source.height!==orm.height ||
     !completeChain(t,w,h,true))return false;
  if(halfNormal){
    // The smaller normal has its own normalized UV0 and implicit LOD.
    // At lower settings MAIN and the normal reach the same selected size.
    const nw=Math.min(512,w);
    return source.width===1024 && source.height===2048 &&
      normal?.width===512 && normal.height===1024 &&
      [1024,512,256].includes(w) && h===2*w &&
      completeChain(base,w,h) && completeChain(nrm,nw,2*nw);
  }
  return normal?.width===source.width && normal.height===source.height &&
    nrm.image?.width===w && nrm.image?.height===h;
}

export async function originalFixtureMesh(THREE,controller,part,geo,texture,rank,hd=false,brush=false){
  const tree=hd===true && part?.foliage===true && !part.fixture && !!part.canopy;
  const f=tree?part.canopy:part?.fixture;
  if(tree){
    const opaque=f.kind===4;
    const expected=(opaque?'a_simple':'a_alpha')+(f.bump?'_bump':'');
    if(!Number.isInteger(f.kind)||f.kind<0||f.kind>4||f.family!==expected||
       part.blend!==!opaque||part.cutout||f.layer||f.gloss)return;
  }
  if(!f || (part.foliage&&!tree) || part.actor || part.wall || part.cellProp || part.prop ||
     !Object.hasOwn(roles,f.family) || !controller?.fieldLighting?.())return;
  const flags=roles[f.family],has=n=>flags.includes(n);
  const rgb=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
  if(has('HD')&&hd!==true)return;
  const layer=has('DETAIL')||has('DECAL');
  if(f.bump!==has('BUMP')||f.detail!==has('DETAIL')||!!f.normal!==f.bump||!!f.layer!==layer||
     !!f.gloss!==has('MASK')||!rgb(f.emission)||!rgb(f.shine)||
     (has('SHINE')&&!(f.power>0&&f.power<=1024))||
     (has('HUE')&&!(f.hue?.length===2&&f.hue.every(Number.isInteger))))return;
  const pigmentRole=hd?'hdEncoded':'encoded',normalRole=hd?true:'actor';
  const foliage=hd && (tree||brush===true) && (has('PUNCH')||has('ALPHA'));
  const [base,nrm,detail,mask]=await Promise.all([part.texture,f.normal,f.layer,f.gloss]
    .map((key,i)=>key?texture(key,rank,i===1?normalRole:pigmentRole,i===0&&foliage):null));
  const raw=t=>t?.isTexture&&t.colorSpace===THREE.NoColorSpace;
  const lights=controller.fieldLighting(true);
  if(!lights||!raw(base)||(f.bump&&!raw(nrm))||(layer&&!raw(detail))||(f.gloss&&!raw(mask))||
     !prepareFrame(THREE,geo,f.frame,f.bump,f.detail,has('BAKED')))return;
  let rock;
  if(hd===true && !tree && f.family==='a_simple_bump' && /^[0-9a-f]{24}$/.test(f.rockORM)){
    // Optional sheets use raw bytes. A failed transport, decode or mip chain
    // leaves the already validated opaque material intact.
    try{
      const t=await texture(f.rockORM,rank,'hdEncoded','fixture');
      const source=sourceSize(t),skip=source?.skip??0;
      if(raw(t)&&source?.width===2048&&source.height===2048&&
         Number.isInteger(skip)&&skip>=0&&skip<12&&completeChain(t,2048>>skip,2048>>skip,true))
        rock=t;
    }catch{ /* Keep normal and diffuse. */ }
  }
  const halfNormal=tree && f.kind===4 && f.family==='a_simple_bump' && f.halfNormal===true;
  let opaque;
  if(hd===true&&!f.rockORM&&!part.blend&&!part.cutout&&!part.light&&
     (!tree||f.kind===4)&&(f.family==='a_simple_bump'||f.family==='a_detail_bump')&&
     f.emission.every(n=>n===0)&&!f.hue&&typeof f.opaqueORM==='string'&&
     /^[0-9a-f]{24}$/.test(f.opaqueORM)&&![part.texture,f.normal,f.layer].includes(f.opaqueORM)&&
     (halfNormal || base.image?.width===nrm.image?.width&&base.image?.height===nrm.image?.height)){
    try{
      const t=await texture(f.opaqueORM,rank,'hdEncoded','fixture');
      if(raw(t)&&matchedChain(t,base,nrm,halfNormal))opaque=t;
    }catch{ /* Retain the base program if transport or decoding fails. */ }
  }
  const vector=arr=>({value:new THREE.Vector3(...arr)});
  const color=x=>vector([(x>>>16&255)/255,(x>>>8&255)/255,(x&255)/255]);
  const transparent=has('ALPHA')||has('GLASS');
  const material=new THREE.ShaderMaterial({
    name:(hd?'Remaster':'Historical')+' fixture '+f.family,vertexShader:vertexShader(hd,rock,opaque),fragmentShader:fragmentShader(hd,tree,rock,opaque),
    defines:{...Object.fromEntries(flags.map(name=>['FIX_'+name,1])),...(tree&&{FIX_CANOPY:f.kind}),...(rock&&{FIX_ROCK_ORM:1}),...(opaque&&{FIX_OPAQUE_ORM:1})},
    uniforms:{...lights,...(rock&&{rockORM:{value:rock}}),...(opaque&&{opaqueORM:{value:opaque}}),mainSheet:{value:base},emission:vector(f.emission),
      ...(nrm&&{normalSheet:{value:nrm}}),...(detail&&{layerSheet:{value:detail}}),
      ...(mask&&{maskSheet:{value:mask}}),...(has('SHINE')&&{shine:vector(f.shine),power:{value:f.power}}),
      ...(has('HUE')&&{hueA:color(f.hue[0]),hueB:color(f.hue[1])})},
    side:THREE.FrontSide,toneMapped:false,transparent,depthWrite:!transparent,
    ...(has('GLASS')&&{blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor})
  });
  if(hd)receiveHDShadow(THREE,material);
  material.userData.exteriorFixture=true;
  const mesh=new THREE.Mesh(geo,material);
  if(hd){
    mesh.receiveShadow=true;
    // Use the original alpha threshold for cutout occluders.
    if(has('PUNCH')){material.map=base;material.alphaTest=.5;}
    mesh.castShadow=!transparent&&!has('FULL');
    if(tree&&transparent){
      // Preserve the HD canopy cutoff in the depth-only shadow pass.
      // The visible pass uses native source alpha and never writes depth.
      material.map=base;
      material.alphaTest=.37;
      mesh.castShadow=true;
    }
  }
  return mesh;
}

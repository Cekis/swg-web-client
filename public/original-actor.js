// Original opaque character and identified portal prop passes.
// Baked architecture, blended cutouts and vegetation use other routes.
import {roriHDLights,roriHDFog} from './rori-sky.js';
import {cellUniformData} from './cell-lights.js';

const vertexShader = /* glsl */`
  #include <skinning_pars_vertex>
  #ifdef AK_REPLACE0
    attribute vec2 replacementUV;
    varying vec2 rep0;
  #endif
  #ifdef AK_PROBE_BORE
    attribute vec3 socketSeat;
    varying vec3 seat;
  #endif
  #ifdef AK_CELL_CUBE_BUMP
    varying mat3 cellBasis;
    varying vec3 cellViewer;
  #endif
  #ifdef AK_ENV_MASK
    varying vec3 envNormal,envView;
  #elif !defined(USE_TANGENT)
    attribute vec4 tangent;
  #endif
  uniform vec3 roomAmbient, roomDirection[3], roomDiffuse[3], roomPoint[5], roomEnergy[5], roomFalloff[5];
  uniform vec3 roomShine, actorShine, actorEmission;
  uniform float actorPower, roomFogDensity;
  varying vec2 tc;
  varying vec3 fillLight, vertexShine, sourceT, halfT;
  varying float transmittance;
  vec3 unitOrZero(vec3 v) { return v*inversesqrt(max(dot(v,v),1.e-12)); }
  void main(){
    vec3 transformed=position;
    vec3 objectNormal=normal;
    #ifndef AK_ENV_MASK
      vec3 objectTangent=tangent.xyz;
    #endif
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #if defined(USE_SKINNING) && !defined(AK_ENV_MASK)
      #ifndef USE_TANGENT
        objectTangent=mat3(skinMatrix)*objectTangent;
      #endif
    #endif
    #include <skinning_vertex>
    vec4 world=modelMatrix*vec4(transformed,1.);
    gl_Position=projectionMatrix*viewMatrix*world;
    tc=uv;
    #ifdef AK_REPLACE0
      rep0=replacementUV;
    #endif
    #ifdef AK_PROBE_BORE
      seat=socketSeat;
    #endif
    vec3 normalW=unitOrZero(mat3(modelMatrix)*objectNormal);
    #ifdef AK_HD_ACTOR
      vec3 transformedNormal=normalMatrix*objectNormal;
      vec4 worldPosition=world;
      #include <shadowmap_vertex>
    #endif
    #ifdef AK_ENV_MASK
    mat3 basis=mat3(modelMatrix);
    #else
    vec3 tangentW=unitOrZero(mat3(modelMatrix)*objectTangent);
    mat3 basis=mat3(tangentW,cross(normalW,tangentW)*tangent.w,normalW);
    #endif
    vec3 ray=cameraPosition-world.xyz;
    transmittance=exp(-dot(ray,ray)*roomFogDensity*roomFogDensity);
    vec3 viewer=unitOrZero(ray);
    #ifdef AK_CELL_CUBE_BUMP
      cellBasis=basis;
      cellViewer=viewer;
    #endif
    #ifdef AK_ENV_MASK
      envNormal=unitOrZero(objectNormal);
      envView=unitOrZero(viewer*basis);
      sourceT=unitOrZero(roomDirection[0]*basis);
    #else
      sourceT=roomDirection[0]*basis;
    #endif
    halfT=unitOrZero(roomDirection[0]+viewer)*basis;
    vec3 light=roomAmbient+actorEmission;
    for(int i=1;i<3;i++) light+=max(0.,dot(normalW,roomDirection[i]))*roomDiffuse[i];
    vertexShine=vec3(0.);
    for(int j=0;j<5;j++){
      vec3 offset=roomPoint[j]-world.xyz;
      float d2=max(1.e-10,dot(offset,offset));
      vec3 dir=offset*inversesqrt(d2);
      float att=1./max(.00001,dot(roomFalloff[j],vec3(1.,sqrt(d2),d2)));
      float incidence=dot(normalW,dir);
      light+=roomEnergy[j]*max(0.,incidence)*att;
      if(j==0 && incidence>0.){
        float h=clamp(dot(normalW,unitOrZero(dir+viewer)),0.,1.);
        vertexShine=actorShine*roomShine*pow(h,actorPower)*att;
      }
    }
    vertexShine=clamp(vertexShine,0.,1.);
    fillLight=clamp(light,0.,1.);
  }
`;
const fragmentShader = /* glsl */`
  varying vec2 tc;
  varying vec3 fillLight, vertexShine, sourceT, halfT;
  varying float transmittance;
  uniform vec3 roomDiffuse[3], roomKeyShine, roomFogTint;
  #ifdef AK_PROBE_BORE
    varying vec3 seat;
  #endif
  uniform vec3 actorHue,actorHue2,actorShine;
  #ifdef AK_EXTERIOR
    uniform vec3 skyTangent,skyBack;
  #endif
  uniform float actorPower;
  uniform sampler2D mainSheet, normalSheet;
  #ifdef AK_REPLACE0
    uniform sampler2D replacementSheet;
    varying vec2 rep0;
  #endif
  #ifdef AK_ENV_MASK
    varying vec3 envNormal,envView;
    uniform samplerCube cellEnvironment;
    uniform bool hasEnvironment;
  #endif
  #ifdef AK_CELL_CUBE_BUMP
    varying mat3 cellBasis;
    varying vec3 cellViewer;
    uniform samplerCube cellEnvironment;
  #endif
  #ifdef AK_CELL_LANTERN
    uniform sampler2D emissionSheet;
  #endif
  #if defined(AK_HUE_ENV) || defined(AK_CELL_HAIR)
    uniform sampler2D hueSheet;
  #endif
  #if AK_SPEC == 3
    uniform sampler2D specSheet;
  #endif
  // The HD exterior controller admits exactly two dual-tint normal-alpha
  // actor families. MAIN.a selects dye, NRML.a is the finish mask.
  #if defined(AK_HD_ACTOR) && defined(AK_EXTERIOR) && AK_DUAL == 1 && AK_SPEC == 2 && AK_COMPRESSED == 0
  #define AK_HD_PAINT 1
  #ifdef AK_PLATE_ORM
    uniform sampler2D plateSheet;
  #endif
  float paintMax(vec3 c){return max(c.r,max(c.g,c.b));}
  vec3 paintUnit(vec3 v){return v*inversesqrt(max(dot(v,v),.0001));}
  float fifth(float x){float y=x*x;return y*y*x;}
  vec3 exteriorPaint(vec3 base,vec4 relief,float visibility){
    vec3 n=paintUnit((2.*relief.rgb-1.)*vec3(1.08,1.08,1.));
    vec3 l=paintUnit(sourceT),h=paintUnit(halfT);
    float m=relief.a, signedCos=clamp(dot(n,l),-1.,1.);
    float nl=max(0.,signedCos),nh=clamp(dot(n,h),0.,1.),lh=clamp(dot(l,h),0.,1.);
    vec3 view=2.*lh*h-l;
    float nv=clamp(dot(n,view),0.,1.);
    vec3 front=max(vec3(0.),roomDiffuse[0]);
    vec3 side=max(vec3(0.),skyTangent),back=max(vec3(0.),skyBack);
    vec3 sky=mix(side,back,.35),bounce=sky*(.48+.22*(1.-abs(signedCos)));
    // PCF covers direct light only. The unoccluded case follows the
    // native dual-dye, scene-radiance paint branch with bloom disabled.
    float beam=nl*visibility;
    vec3 hemi=mix(side*side,front*front,beam)+(back*back-side*side)*max(0.,-signedCos);
    vec3 coat=mix(side,front,beam)+(back-side)*max(0.,-signedCos);
    float finish=sqrt(m)*clamp(2.*paintMax(actorShine),0.,1.);
    vec3 key=mix(sqrt(max(vec3(0.),hemi+bounce*bounce)),coat,finish)*(1.-.36*finish*beam);

    float rough=clamp(sqrt(sqrt(2./(max(1.,actorPower)+2.)))+.17*(1.-m),.32,.9);
    #ifdef AK_PLATE_ORM
      // MAIN.a still selects the dye. The normal alpha still gates finish.
      // Use only the indirect visibility and perceptual roughness channels.
      vec2 surface=texture2D(plateSheet,tc).rg;
      float authored=clamp(surface.g,.34,.98);
      rough=sqrt(mix(rough*rough,authored*authored,.5*m));
    #endif
    float width=rough*rough, w=width*width;
    float d=1.+nh*nh*(w-1.);
    vec2 c=vec2(nl,nv),projected=sqrt(w+(1.-w)*c*c);
    float lobe=(w/(3.14159265*d*d))*(.5*nl/max(.0001,dot(c,projected.yx)));
    vec3 f0=.16*clamp(actorShine,0.,1.);
    float grazing=clamp(50.*paintMax(f0),0.,1.);
    vec3 fresnel=mix(f0,vec3(grazing),fifth(1.-lh));
    vec3 response=fresnel*lobe;
    #ifdef AK_ANISO
      float ridge=1.-abs(1.-1.25*nh);
      response+=f0*max(0.,pow(ridge,max(.15,.15*actorPower))-.15)*nl;
    #endif

    // Keep painted sky return separate from dielectric key highlights.
    float aligned=clamp(dot(reflect(-view,n),l),0.,1.);
    vec3 tone=base/max(.05,paintMax(base));
    vec3 skyColor=mix(sky,front,.4*aligned*aligned*visibility)
      *mix(vec3(.12),tone,.88)*(.4+.6*finish);
    vec3 skyF=mix(f0,max(f0,vec3(1.-rough)),fifth(1.-nv));
    vec3 reflected=sqrt(skyF)*skyColor*(m*(1.-.60*rough)*clamp(nv*16.,0.,1.)*grazing);
    float weight=m*clamp(nv*32.,0.,1.)*visibility;
    vec3 spent=min(key*key,max(vec3(0.),front*front-side*side)*fresnel*(weight*nl));
    vec3 other=m*vertexShine;
    #ifdef AK_PLATE_ORM
      // Remove only the occluded part of the indirect field. Leave the
      // direct sun, its PCF visibility and the local fill unchanged.
      vec3 field=max(vec3(0.),key*key-spent);
      vec3 indirect=min(field,side*side);
      vec3 energy=base*base*(fillLight*fillLight+field-indirect*(1.-surface.r))+reflected*reflected*surface.r
    #else
    vec3 energy=base*base*(fillLight*fillLight+key*key-spent)+reflected*reflected
    #endif
      +other*other+roomKeyShine*roomKeyShine*response*weight;
    vec3 rgb=sqrt(max(vec3(0.),energy));
    float peak=paintMax(rgb),over=max(0.,peak-.76);
    return rgb*((peak-over+over/(1.+over/.24))/max(.00001,peak));
  }
  #endif
  void main(){
    vec4 paint=texture2D(mainSheet,tc);
    #ifdef AK_REPLACE0
      // MAIN alpha remains the gloss mask, even under the decal.
      vec4 rep=texture2D(replacementSheet,rep0);
      paint.rgb=mix(paint.rgb,rep.rgb,rep.a);
    #endif
    #ifdef AK_PROBE_BORE
      // Cut beneath the lip, which overlaps the opening by 0.3 texels.
      if(seat.z>.999 && dot(seat.xy,seat.xy)<3.4*3.4)discard;
    #endif
    #ifdef AK_PUNCHOUT
      if(paint.a<128./255.)discard;
    #endif
    #ifdef AK_ENV_MASK
      vec3 n=envNormal;
    #else
    vec4 data=texture2D(normalSheet,tc);
    #if AK_COMPRESSED == 1
      vec2 xy=data.ag*2.-1.;
      vec3 n=vec3(xy,sqrt(max(0.,1.-dot(xy,xy))));
    #else
      vec3 n=data.rgb*2.-1.;
    #endif
    #endif
    vec3 hue=actorHue;
    #ifdef AK_HUE_ENV
      vec4 gloss=texture2D(specSheet,tc);
      float tint=clamp(paint.a-texture2D(hueSheet,tc).a,0.,1.);
      hue=mix(actorHue2,actorHue,tint);
      float opacity=clamp(paint.a+tint+gloss.a,0.,1.);
    #elif defined(AK_CELL_HAIR)
      float dyeMask=texture2D(hueSheet,tc).a;
      hue=mix(actorHue,actorHue2,dyeMask);
    #elif AK_DUAL == 1
      #if defined(AK_HD_PAINT) && defined(AK_PLATE_ORM) && defined(AK_PLATE_MID_DYE)
        // Decode only the dye weight. The visor shares MAIN and uses its
        // unmodified alpha for reflection. NRML.a still controls gloss.
        float secondDye=clamp((paint.a*255.-128.)/127.,0.,1.);
        hue=mix(actorHue,actorHue2,secondDye);
      #else
        hue=mix(actorHue,actorHue2,paint.a);
      #endif
    #endif
    #ifdef AK_HD_PAINT
      vec3 value=exteriorPaint(paint.rgb*hue,data,getShadowMask());
    #else
    #if AK_SPEC != 0 || defined(AK_ENV_MASK)
      n*=inversesqrt(max(dot(n,n),1.e-10));
    #endif
    #if defined(AK_EXTERIOR) || defined(AK_ANISO)
    float facing=dot(sourceT,n);
    #endif
    #ifdef AK_EXTERIOR
    #ifdef AK_HD_ACTOR
      float keyVisibility=getShadowMask();
    #else
      const float keyVisibility=1.;
    #endif
    vec3 direct=skyTangent+max(0.,facing)*keyVisibility*(roomDiffuse[0]-skyTangent)
      +min(0.,facing)*(skyTangent-skyBack);
    vec3 diffuse=clamp(fillLight+direct,0.,1.);
    #else
    // Cell parallel lights have black tangent and back colors.
    #ifdef AK_CELL_LANTERN
    // SIME.a feeds the material's ambient term. Do not invent a
    // postprocess bloom target for the legacy alpha channel.
    vec3 diffuse=clamp(fillLight+vec3(texture2D(emissionSheet,tc).a)+max(dot(sourceT,n),0.)*roomDiffuse[0],0.,1.);
    #elif defined(AK_CELL_TABLE)
    // The pinned anisotropic table adds SPEC.rgb to vertex light
    // before saturation. SPEC.a masks its independent specular lobe.
    vec3 diffuse=clamp(fillLight+texture2D(specSheet,tc).rgb+max(dot(sourceT,n),0.)*roomDiffuse[0],0.,1.);
    #else
    vec3 diffuse=clamp(fillLight+max(dot(sourceT,n),0.)*roomDiffuse[0],0.,1.);
    #endif
    #endif
    #ifdef AK_CELL_LINEAR
      // Use the same irradiance convention as the opaque HD shell.
      // Keep the gloss mask, additive light and emission in their own slots.
      vec3 albedo=sRGBTransferEOTF(vec4(paint.rgb*hue,1.)).rgb;
      vec3 value=sRGBTransferOETF(vec4(albedo*diffuse,1.)).rgb;
    #else
      vec3 value=paint.rgb*hue*diffuse;
    #endif
    #ifdef AK_CELL_FULL_EMISSION
      value=paint.rgb;
    #elif defined(AK_CELL_SELF_LIGHT)
      value=mix(value,paint.rgb,paint.a);
    #endif
    #ifdef AK_CELL_GLASS
      float reflectionMask=texture2D(specSheet,tc).a;
    #endif
    #if defined(AK_ENV_MASK) && !defined(AK_PLAIN_SPEC)
      // The authored vertex program passes object-space vectors through.
      // Undo the browser's object-space Z reflection only at cube lookup.
      if(hasEnvironment){
        vec3 v=envView*inversesqrt(max(dot(envView,envView),1.e-10));
        vec3 ray=reflect(-v,n)*vec3(1.,1.,-1.);
        vec3 env=sRGBTransferOETF(textureCube(cellEnvironment,ray)).rgb;
        #ifdef AK_HUE_ENV
          value=mix(value,env,gloss.a);
        #elif defined(AK_CELL_GLASS)
          value=mix(value,env,reflectionMask);
        #elif defined(AK_CELL_DYE_MASK)
          value=mix(value,env,texture2D(specSheet,tc).a);
        #else
          value=mix(value,env,paint.a);
        #endif
      }
    #endif
    #ifdef AK_CELL_CUBE_BUMP
      // The compressed environment pass interpolates its tangent-to-world
      // basis. Undo the scene's Z reflection at the world cube lookup.
      vec3 ray=reflect(-normalize(cellViewer),cellBasis*n)*vec3(1.,1.,-1.);
      vec3 env=sRGBTransferOETF(textureCube(cellEnvironment,ray)).rgb;
      value=mix(value,env,paint.a);
    #endif
    #if AK_SPEC != 0
      #ifdef AK_HUE_ENV
        float mask=gloss.r;
      #elif defined(AK_CELL_DYE_MASK)
        float mask=texture2D(specSheet,tc).r;
      #elif defined(AK_UNMASKED_SHINE)
        float mask=1.;
      #elif AK_SPEC == 1
        float mask=paint.a;
      #elif AK_SPEC == 2
        float mask=data.a;
      #else
        float mask=texture2D(specSheet,tc).a;
      #endif
      vec3 h=halfT*inversesqrt(max(dot(halfT,halfT),1.e-10));
      #ifdef AK_ANISO
        // Mounted h_color2_specmap_bump_aniso uses the PS2 analytic lobe,
        // not the artist's lookup texture from an alternate pass.
        float ridge=1.-abs(1.-1.25*clamp(dot(h,n),0.,1.));
        float shine=max(0.,pow(ridge,.15*actorPower)-.15)*clamp(facing,0.,1.);
      #else
        float shine=pow(clamp(dot(h,n),0.,1.),actorPower);
      #endif
      // The original test uses the saturated dot product. Even a
      // back-facing light can contribute a grazing reflection.
      #ifdef AK_HD_ACTOR
        shine*=keyVisibility;
      #endif
      vec3 reflection=mask*(vertexShine+shine*roomKeyShine*actorShine);
      #if !defined(AK_HUE_ENV) && !defined(AK_CELL_BLEND)
        value+=reflection;
      #endif
    #endif
    #endif
    #ifdef AK_CELL_BLEND
      // The diffuse pass reads MAIN.a, tests GREATER 1 and has Z-write
      // disabled. Where present, the independent additive shine pass
      // reads SPEC.a. It is not scaled by the diffuse coverage.
      #ifdef AK_CELL_HAIR
        float coverage=min(1.,paint.a+dyeMask);
        // Two original programs: coverage-modulated shine in the
        // first, then a dedicated unweighted additive contribution.
        value+=reflection;
        reflection=shine*roomKeyShine*(actorShine+vertexShine)*mask;
      #elif defined(AK_CELL_GLASS)
        float coverage=min(1.,paint.a+reflectionMask);
      #elif defined(AK_CELL_GEL)
        float coverage=paint.a;
      #else
        float coverage=paint.a>1./255.?paint.a:0.;
      #endif
      #ifdef AK_CELL_LAMP
        value=paint.rgb;
      #endif
      vec3 composed=mix(roomFogTint,value,transmittance)*coverage;
      #if AK_SPEC != 0
        #ifdef AK_ANISO
          // specmap_aniso_light_pass_ps20 applies its mask twice.
          reflection*=mask;
        #endif
        composed+=reflection*transmittance;
      #else
        if(coverage==0.)discard;
      #endif
      gl_FragColor=sRGBTransferEOTF(vec4(clamp(composed,0.,1.),coverage));
    #elif defined(AK_HUE_ENV)
      // First pass is SRCALPHA, INVSRCALPHA. Its second pass is ONE, ONE
      // with black additive fog. Combine these before the framebuffer blend.
      vec3 composed=mix(roomFogTint,value,transmittance)*opacity + reflection*transmittance;
      gl_FragColor=sRGBTransferEOTF(vec4(clamp(composed,0.,1.),opacity));
    #else
      gl_FragColor=sRGBTransferEOTF(vec4(clamp(mix(roomFogTint,value,transmittance),0.,1.),1.));
    #endif
    #include <colorspace_fragment>
  }
`;

const slots=new Map([['none',0],['main',1],['normal',2],['separate',3]]);
const rgb=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
function dye(THREE,value) {
  const c=Number.isInteger(value)?value:0xffffff;
  return new THREE.Vector3((c>>>16&255)/255,(c>>>8&255)/255,(c&255)/255);
}

// The survey already carries the original signed, authored light scales.
// Phase.key and the Three lamps use a different, display-linear convention.
export function exteriorActorData(field,phase=field?.sky?.phases?.noon,far=280,remastered=false){
  const layers=field?.survey?.layers;
  const data=layers?.lights?.[phase?.x];
  if(layers?.v!==(remastered?2:1)||field?.sky?.planet!=='rori'||field?.sky?.family!=='mainswamp'||
      !Array.isArray(data)||data.length!==7||!data.every(rgb)||
      !rgb(phase?.keyDirection)||Math.abs(Math.hypot(...phase.keyDirection)-1)>.001||
      !rgb(phase.fog)||!Number.isFinite(far)||far<=0)return;
  // Apply the lab profile once, before uploading the signed environment ramp.
  // Tests and previews without a clock keep their existing authored values.
  const corrected=remastered&&roriHDLights(data,phase.raw);
  const [ambient,key,specular,fill,bounce,back,tangent]=corrected||data;
  const sun=phase.keyDirection;
  const fog=phase.fog.map(x=>Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055))/255);
  return {ambient,key,specular,fill,bounce,back,tangent,fog,
    directions:[sun,[0,Math.SQRT1_2,-Math.SQRT1_2],sun.map(x=>-x)],
    density:corrected?roriHDFog(far):.008-.003*Math.min(1,Math.max(0,(far-512)/1536))};
}

// a_2blend_dirt_bump_ps20 blends *encoded* A/B with the authored
// mask alpha. The dirt map modulates that color before room lighting.
const layeredVertex=`
  attribute vec4 secondMask;
  attribute vec2 dirtCoord;
  varying vec4 uvSecondMask;
  varying vec2 uvDirt;
`+vertexShader.replace('tc=uv;', 'tc=uv; uvSecondMask=secondMask; uvDirt=dirtCoord;');
const layeredFragment=`
  uniform sampler2D secondSheet,maskSheet,dirtSheet;
  varying vec4 uvSecondMask;
  varying vec2 uvDirt;
`+fragmentShader.replace('vec4 paint=texture2D(mainSheet,tc);',`
    vec3 a=texture2D(mainSheet,tc).rgb;
    vec3 b=texture2D(secondSheet,uvSecondMask.xy).rgb;
    float weight=texture2D(maskSheet,uvSecondMask.zw).a;
    vec4 paint=vec4(mix(b,a,weight)*texture2D(dirtSheet,uvDirt).rgb,1.);
`);

// The verified metal panels multiply UV1 detail into color. MAIN alpha controls gloss.
const panelVertex='attribute vec2 fixtureDetail; varying vec2 panelUv;'+
  vertexShader.replace('tc=uv;', 'tc=uv; panelUv=fixtureDetail;');
const panelFragment='varying vec2 panelUv; uniform sampler2D panelDetail;'+
  fragmentShader.replace('vec4 paint=texture2D(mainSheet,tc);',
    'vec4 paint=texture2D(mainSheet,tc); paint.rgb*=texture2D(panelDetail,panelUv).rgb;');

// The Imperial table's authored roughness is the green channel. The base
// art already contains the dark seams. Keep both the original fill and
// the diffuse response, with a dielectric highlight from the cell key.
const tableFragment=/* glsl */`
  uniform sampler2D tableSheet;
  vec3 tableUnit(vec3 v){return v*inversesqrt(max(dot(v,v),1.e-10));}
  float visibilityGGX(float x,float a2){
    return 2.*x/(x+sqrt(a2+(1.-a2)*x*x));
  }
  vec3 tableLight(vec3 normal,vec3 source,vec3 halfRay,vec3 shine,float roughness){
    vec3 n=tableUnit(normal),l=tableUnit(source),h=tableUnit(halfRay);
    float lh=clamp(dot(l,h),0.,1.), nl=clamp(dot(n,l),0.,1.);
    float nv=clamp(dot(n,2.*lh*h-l),0.,1.);
    if(nl<=0. || nv<=0. || lh<=0.)return vec3(0.);
    float nh=clamp(dot(n,h),0.,1.), r=clamp(roughness,.35,.95);
    float a2=r*r*r*r, t=1.+(a2-1.)*nh*nh;
    float d=a2/(3.14159265*t*t), f=.04+.96*pow(1.-lh,5.);
    vec3 key=max(shine,vec3(0.))*(d*f*visibilityGGX(nl,a2)*visibilityGGX(nv,a2)/(4.*max(.015,nv)));
    // Roll off narrow highlights without changing the color of the key.
    float peak=max(key.r,max(key.g,key.b));
    return key*(.08*(1.-exp(-12.5*peak))/max(1.e-6,peak));
  }
`+fragmentShader.replace('vec3 value=paint.rgb*hue*diffuse;',`
      // The matched base pass multiplies native stored values. Decode
      // that result once for a linear highlight, then return to the same
      // space as the other room passes before fog and output conversion.
      vec3 base=paint.rgb*hue*diffuse;
      vec3 glint=tableLight(n,sourceT,halfT,roomKeyShine,texture2D(tableSheet,tc).g);
      vec3 value=sRGBTransferOETF(vec4(sRGBTransferEOTF(vec4(base,1.)).rgb+glint,1.)).rgb;
    `);

export function createOriginalActorLighting(THREE,remastered=false) {
  const vec=()=>({value:new THREE.Vector3()});
  const array=n=>({value:Array.from({length:n},()=>new THREE.Vector3())});
  const roomState={roomAmbient:vec(),roomKeyShine:vec(),roomShine:vec(),
    roomDirection:array(3),roomDiffuse:array(3),roomPoint:array(5),roomEnergy:array(5),
    roomFalloff:array(5),roomFogDensity:{value:0},roomFogTint:vec()};
  const skyState={skyTangent:vec(),skyBack:vec()};
  let active=false,outside=false,night=false;
  const environmentState={cellEnvironment:{value:null},hasEnvironment:{value:false}};
  const cubes=[null,null];
  function refreshEnvironment(){
    const map=outside?cubes[Number(night)]:null;
    environmentState.cellEnvironment.value=map;
    environmentState.hasEnvironment.value=!!map;
  }
  // Texture ownership remains with the shared cache. Reevaluate the active
  // phase here too, in case the player changed time while DDS data loaded.
  function setEnvironment(day,afterDark){
    const valid=map=>map?.isCubeTexture&&map.colorSpace===THREE.SRGBColorSpace?map:null;
    cubes[0]=valid(day);cubes[1]=valid(afterDark);
    refreshEnvironment();
    return environmentState.hasEnvironment.value;
  }
  // Indoor cubes are deliberately separate from the exterior phase pair.
  // A late request for another room cannot overwrite its successor.
  let cellKey;
  const indoor={cellEnvironment:{value:null},hasEnvironment:{value:false}};
  function setCellEnvironment(map,key){
    if(outside || !active || !cellKey || key!==cellKey)return false;
    const valid=!!map?.isCubeTexture && map.colorSpace===THREE.SRGBColorSpace;
    indoor.cellEnvironment.value=valid?map:null;
    indoor.hasEnvironment.value=valid;
    return valid;
  }
  function set(room) {
    const next=room?.environment;
    if(!next || next!==cellKey){
      indoor.cellEnvironment.value=null;
      indoor.hasEnvironment.value=false;
    }
    cellKey=next;
    outside=false;
    refreshEnvironment();
    skyState.skyTangent.value.set(0,0,0);
    skyState.skyBack.value.set(0,0,0);
    const d=cellUniformData(room?.lights);
    active=!!d && !!room.lights.length;
    // Instances may share materials while crossing portals. Clear all stale
    // slots, including the previous specular and the last room's fog.
    const dark=[0,0,0];
    roomState.roomAmbient.value.fromArray(active?d.ambient:[1,1,1]);
    roomState.roomKeyShine.value.fromArray(d?.parallel[0]?.specular??dark);
    roomState.roomShine.value.fromArray(d?.point[0]?.specular??dark);
    for(let i=0;i<3;i++){
      roomState.roomDirection.value[i].fromArray(d?.parallel[i]?.direction??dark);
      roomState.roomDiffuse.value[i].fromArray(d?.parallel[i]?.diffuse??dark);
    }
    for(let i=0;i<5;i++){
      roomState.roomPoint.value[i].fromArray(d?.point[i]?.position??dark);
      roomState.roomEnergy.value[i].fromArray(d?.point[i]?.diffuse??dark);
      roomState.roomFalloff.value[i].fromArray(d?.point[i]?.attenuation??[1,0,0]);
    }
    const fog=room?.fog;
    const valid=active && fog?.enabled && rgb(fog.color) && Number.isFinite(fog.density) && fog.density>=0;
    roomState.roomFogDensity.value=valid?fog.density:0;
    roomState.roomFogTint.value.fromArray(valid?fog.color:dark);
    return active;
  }
  function setExterior(field,phase,far) {
    const d=exteriorActorData(field,phase,far,remastered);
    // Also clears local-light slots and the last portal's fog.
    set(null);
    if(!d)return false;
    roomState.roomAmbient.value.fromArray(d.ambient);
    roomState.roomKeyShine.value.fromArray(d.specular);
    for(const [i,rgb] of [d.key,d.fill,d.bounce].entries()){
      roomState.roomDirection.value[i].fromArray(d.directions[i]);
      roomState.roomDiffuse.value[i].fromArray(rgb);
    }
    skyState.skyTangent.value.fromArray(d.tangent);
    skyState.skyBack.value.fromArray(d.back);
    roomState.roomFogDensity.value=d.density;
    roomState.roomFogTint.value.fromArray(d.fog);
    active=outside=true;
    night=(phase??field.sky.phases.noon).raw>=.7;
    refreshEnvironment();
    return true;
  }
  function material(part,map,detail,geo,separateSpec) {
    const a=part?.actor;
    if(!active || !a || (!outside&&a.exteriorOnly) || !part.lit || part.light || part.blend || part.cutout || part.foliage ||
        !map?.isTexture || map.colorSpace!==THREE.NoColorSpace || !detail?.isTexture || detail.colorSpace!==THREE.NoColorSpace ||
        !geo?.hasAttribute('tangent') || !geo.hasAttribute('normal') ||
        !slots.has(a.mask) || !rgb(a.specular) || !rgb(a.emissive) || !Number.isFinite(a.power))return null;
    if(a.mask==='separate' && (!separateSpec?.isTexture || separateSpec.colorSpace!==THREE.NoColorSpace))return null;
    return new THREE.ShaderMaterial({
      name:'Historical actor '+a.family,vertexShader,fragmentShader,side:THREE.DoubleSide,toneMapped:false,
      defines:{...(outside?{AK_EXTERIOR:1,...(a.family==='h_color2_specmap_bump_aniso'?{AK_ANISO:1}:{})}:{}),
        AK_SPEC:slots.get(a.mask),AK_COMPRESSED:a.compressed?1:0,AK_DUAL:a.dual?1:0},
      uniforms:{...roomState,...(outside?skyState:{}),mainSheet:{value:map},normalSheet:{value:detail},specSheet:{value:separateSpec??null},
        actorHue:{value:dye(THREE,part.color)},actorHue2:{value:dye(THREE,part.secondary)},
        actorShine:{value:new THREE.Vector3(...a.specular)},actorEmission:{value:new THREE.Vector3(...a.emissive)},
        actorPower:{value:Math.max(.0001,a.power)}}
    });
  }
  function plain(part,map,gloss,hue,geo){
    const a=part?.actor, layered=a?.family==='h_alpha_color2_envmask_specmap_prealpha';
    const encoded=t=>t?.isTexture && t.colorSpace===THREE.NoColorSpace;
    const flight=a?.dragonfly===true&&a.family==='a_spec';
    const portal=remastered && active && !outside && a?.wardrobe==='portal' && !flight;
    if((!outside&&!portal) || !a?.plain || !a.exteriorOnly || (!flight&&!layered && a.family!=='a_specmap') ||
       !part.lit || part.blend || part.cutout || part.light || part.foliage || part.normal ||
       !encoded(map)|| (!flight&&(!encoded(gloss)||!a.specMap)) || !geo?.hasAttribute('normal') ||
       geo.hasAttribute('tangent') || !geo.hasAttribute('skinIndex') || !geo.hasAttribute('skinWeight') ||
       !rgb(a.specular) || !(a.power>0 && a.power<=1024) ||
       (layered && (!a.hueMap || !encoded(hue) || !Number.isInteger(part.color) ||
                    !Number.isInteger(part.secondary))))return null;
    const white=new THREE.Vector3(1,1,1);
    return new THREE.ShaderMaterial({
      name:'Historical plain '+a.family,vertexShader,fragmentShader,side:THREE.FrontSide,toneMapped:false,
      defines:{AK_ENV_MASK:1,...(outside&&{AK_EXTERIOR:1}),AK_SPEC:3,AK_COMPRESSED:0,AK_DUAL:0,
        ...(layered?{AK_HUE_ENV:1}:{AK_PLAIN_SPEC:1}),
        ...(flight&&{AK_SPEC:1,AK_UNMASKED_SHINE:1})},
      ...(layered && {transparent:true,depthWrite:false,blending:THREE.CustomBlending,
        blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor}),
      uniforms:{...roomState,...skyState,mainSheet:{value:map},specSheet:{value:gloss},
        ...(layered && {...(outside?environmentState:indoor),hueSheet:{value:hue},actorHue2:{value:dye(THREE,part.secondary)}}),
        actorHue:{value:layered?dye(THREE,part.color):white},
        actorPower:{value:a.power},actorShine:{value:new THREE.Vector3(...a.specular)},actorEmission:flight?{value:new THREE.Vector3(...a.emissive)}:vec()}
    });
  }
  function environment(part,map,geo){
    const a=part?.actor;
    const portal=remastered && active && !outside && a?.wardrobe==='portal';
    const cornea=portal && a.family==='h_envmask' && a.mask==='none' && Number.isInteger(part.color);
    const iris=remastered && active && a?.hd && a.eye && a.family==='h_envmask_specmap' &&
      a.mask==='main' && Number.isInteger(part.color);
    if((!outside&&!portal&&!iris)||!a?.envmask||(!cornea&&!iris && (a.family!=='a_envmask_specmap'||a.mask!=='main'))||
       !part.lit||part.light||part.blend||part.cutout||part.foliage||
       !map?.isTexture||map.colorSpace!==THREE.NoColorSpace||
       !geo?.hasAttribute('normal')||geo.hasAttribute('tangent')||
       !rgb(a.specular)||!rgb(a.emissive)||!Number.isFinite(a.power)||a.power<=0)return null;
    return new THREE.ShaderMaterial({
      name:'Historical actor '+a.family,vertexShader,fragmentShader,side:THREE.DoubleSide,toneMapped:false,
      defines:{...(outside&&{AK_EXTERIOR:1}),AK_ENV_MASK:1,AK_SPEC:cornea?0:1,AK_DUAL:0,AK_COMPRESSED:0},
      uniforms:{...roomState,...skyState,...(outside?environmentState:indoor),mainSheet:{value:map},
        actorHue:{value:cornea||iris?dye(THREE,part.color):new THREE.Vector3(1,1,1)},actorShine:{value:new THREE.Vector3(...a.specular)},
        actorEmission:{value:new THREE.Vector3(...a.emissive)},actorPower:{value:a.power}}
    });
  }
  // Verified opaque PS2 passes multiply diffuse and light directly.
  // Preserve their independent gloss, detail, cutouts and emission.
  // The translated historical shader takes the same branch by default.
  const authoredProp={AK_AUTHORED_PROP:1};
  const linearProp={AK_CELL_LINEAR:1};
  function panel(f,base,normal,detail,geo){
    if(!remastered || !active || outside || f.family!=='a_specmap_bump_detail' ||
       !rgb(f.shine) || !(f.power>0 && f.power<=128) ||
       ![base,normal,detail].every(t=>t?.isTexture && t.colorSpace===THREE.NoColorSpace) ||
       !['normal','tangent','fixtureDetail'].every(k=>geo.hasAttribute(k)))return;
    return new THREE.ShaderMaterial({
      name:'HD two-layer metal',side:THREE.FrontSide,toneMapped:false,
      defines:{AK_CELL_PROP:1,...authoredProp,AK_SPEC:1,AK_DUAL:0,AK_COMPRESSED:0,AK_PANEL:1},
      vertexShader:panelVertex,fragmentShader:panelFragment,
      uniforms:{...roomState,mainSheet:{value:base},normalSheet:{value:normal},panelDetail:{value:detail},
        actorHue:{value:new THREE.Vector3(1,1,1)},actorShine:{value:new THREE.Vector3(...f.shine)},
        actorEmission:vec(),actorPower:{value:f.power}}
    });
  }
  // The sectional console and static a_specmap_bump_emismap pass read
  // gloss from MAIN.a and add NRML.a before diffuse saturation.
  const emissionMaskFragment=fragmentShader.replace('clamp(fillLight+max(dot(sourceT,n),0.)',
    'clamp(fillLight+vec3(data.a)+max(dot(sourceT,n),0.)');
  // Native static props supply a normal, not prelit COLOR0. The light
  // and fog belong to the prop's own portal even through an open door.
  function originalProp(s,map,detail,geo){
    if(remastered || !active || outside || !s ||
       !['a_simple','a_spec','a_specmap','a_detail_specmap','a_punchout'].includes(s.family) ||
       !map?.isTexture || map.colorSpace!==THREE.NoColorSpace ||
       !geo?.hasAttribute('normal') || geo.hasAttribute('tangent') ||
       !rgb(s.specular) || !(s.power>0 && s.power<=128))return;
    const panel=s.family==='a_detail_specmap';
    if(panel && (!detail?.isTexture || detail.colorSpace!==THREE.NoColorSpace ||
       !geo.hasAttribute('fixtureDetail')))return;
    const shine=panel || s.family==='a_spec' || s.family==='a_specmap';
    return new THREE.ShaderMaterial({
      name:'Original prop '+s.family,side:THREE.FrontSide,toneMapped:false,
      vertexShader:panel?panelVertex:vertexShader,
      fragmentShader:panel?panelFragment:s.family==='a_punchout'?
        fragmentShader.replace('if(paint.a<128./255.)discard;', 'if(paint.a<.5)discard;'):fragmentShader,
      defines:{AK_SKU_PROP:1,AK_ENV_MASK:1,AK_PLAIN_SPEC:1,AK_SPEC:shine?1:0,
        AK_DUAL:0,AK_COMPRESSED:0,...(s.family==='a_spec'&&{AK_UNMASKED_SHINE:1}),
        ...(s.family==='a_punchout'&&{AK_PUNCHOUT:1,AK_SKU_PUNCHOUT:1})},
      uniforms:{...roomState,mainSheet:{value:map},...(panel&&{panelDetail:{value:detail}}),
        actorHue:{value:new THREE.Vector3(1,1,1)},actorShine:{value:new THREE.Vector3(...s.specular)},
        actorEmission:vec(),actorPower:{value:s.power}}
    });
  }
  function sectional(part,map,normal,geo){
    const a=remastered?part.sectional:part.originalSectional;
    if(!active || outside || !a || ![10,25].includes(a.cell) ||
       !rgb(a.specular) || !(a.power>0 && a.power<=128) ||
       ![map,normal].every(t=>t?.isTexture && t.colorSpace===THREE.NoColorSpace) ||
       !geo.hasAttribute('normal') || !geo.hasAttribute('tangent'))return;
    return new THREE.ShaderMaterial({
      name:remastered?'HD sectional console':'Original sectional console',vertexShader,side:THREE.FrontSide,toneMapped:false,
      fragmentShader:emissionMaskFragment,
      defines:{AK_CELL_PROP:1,...(remastered&&{AK_CELL_LINEAR:1}),AK_SPEC:1,AK_DUAL:0,AK_COMPRESSED:0,AK_SECTIONAL:1},
      uniforms:{...roomState,mainSheet:{value:map},normalSheet:{value:normal},
        actorHue:{value:new THREE.Vector3(1,1,1)},actorShine:{value:new THREE.Vector3(...a.specular)},
        actorEmission:vec(),actorPower:{value:a.power}}
    });
  }
  const radarVertex=/* glsl */`
  uniform vec3 roomDirection[3],roomPoint[5],roomFalloff[5];
  uniform vec3 roomKeyShine,roomShine;
  uniform float roomFogDensity,actorPower;
  uniform vec3 actorShine;
  varying vec2 tc;
  varying vec3 prelit;
  varying float visibility;
  #if AK_RADAR == 3
    #ifndef USE_TANGENT
      attribute vec4 tangent;
    #endif
    varying vec3 deskN,deskW;
    varying vec4 deskT;
  #else
    varying vec3 gloss;
    #if AK_RADAR == 2
      varying vec3 reflected;
    #endif
  #endif
  vec3 unit(vec3 v){return v*inversesqrt(max(1.e-12,dot(v,v)));}
  void main(){
    vec4 world=modelMatrix*vec4(position,1.);
    vec3 n=unit(mat3(modelMatrix)*normal), ray=cameraPosition-world.xyz;
    gl_Position=projectionMatrix*viewMatrix*world;
    tc=uv;prelit=color.rgb;
    visibility=exp(-dot(ray,ray)*roomFogDensity*roomFogDensity);
    #if AK_RADAR == 3
      deskN=n;deskT=vec4(mat3(modelMatrix)*tangent.xyz,tangent.w);deskW=world.xyz;
    #else
      // Patch 23 diffuse_specular.inc overwrites the parallel LIT with
      // the signed normal dot. Local specular retains the MATL power.
      vec3 delta=roomPoint[0]-world.xyz, l=unit(delta);
      float d2=dot(delta,delta);
      float att=1./max(dot(roomFalloff[0],vec3(1.,sqrt(d2),d2)),1.e-5);
      float localGloss=dot(n,l)>0.?att*pow(clamp(dot(n,unit(l+unit(ray))),0.,1.),actorPower):0.;
      gloss=clamp(actorShine*(roomKeyShine*dot(n,roomDirection[0])+roomShine*localGloss),0.,1.);
      #if AK_RADAR == 2
        // Legacy env_t1.inc reflects the object-space eye vector.
        reflected=reflect(-unit(ray*mat3(modelMatrix)),unit(normal))*vec3(1.,1.,-1.);
      #endif
    #endif
  }
`;
  const radarFragment=/* glsl */`
  uniform vec3 roomFogTint;
  uniform sampler2D mainSheet;
  varying vec2 tc;
  varying vec3 prelit;
  varying float visibility;
  #if AK_RADAR == 3
    varying vec3 deskN,deskW;
    varying vec4 deskT;
    uniform vec3 roomDirection[3],roomPoint[5],roomFalloff[5];
    uniform vec3 roomAmbient,roomEnergy[5],roomDiffuse[3];
    uniform sampler2D normalSheet;
    vec3 unit(vec3 v){return v*inversesqrt(max(1.e-12,dot(v,v)));}
  #else
    varying vec3 gloss;
    #if AK_RADAR == 2
      varying vec3 reflected;
      uniform samplerCube cellEnvironment;
      uniform sampler2D maskSheet;
    #endif
  #endif
  void main(){
    vec4 paint=texture2D(mainSheet,tc);
    float alpha=1.;
    vec3 albedo=sRGBTransferEOTF(vec4(paint.rgb,1.)).rgb;
    vec3 light=prelit;
    #if AK_RADAR == 3
      // Keep the bake. Use the same bounded, differential response as
      // the HD W2 shell, evaluating the rotated prop in world space.
      vec3 n=unit(deskN),t=unit(deskT.xyz-n*dot(n,deskT.xyz));
      vec3 bump=unit(mat3(t,cross(n,t)*sign(deskT.w),n)*(texture2D(normalSheet,tc).xyz*2.-1.));
      vec3 ref=roomAmbient,lit=roomAmbient;
      for(int i=0;i<3;i++){
        ref+=roomDiffuse[i]*max(dot(n,roomDirection[i]),0.);
        lit+=roomDiffuse[i]*max(dot(bump,roomDirection[i]),0.);
      }
      for(int i=0;i<5;i++){
        vec3 d=roomPoint[i]-deskW;
        float d2=dot(d,d);
        vec3 e=roomEnergy[i]/max(dot(roomFalloff[i],vec3(1.,sqrt(d2),d2)),1.e-5);
        ref+=e*max(dot(n,unit(d)),0.);
        lit+=e*max(dot(bump,unit(d)),0.);
      }
      light*=1.+clamp((lit-ref)/max(lit+ref,vec3(1.e-4)),vec3(-.32),vec3(.32));
    #endif
    vec3 value=sRGBTransferOETF(vec4(albedo*light,1.)).rgb;
    #if AK_RADAR == 2
      // c_alpha_envmask_specmap on this mesh reads a separate MASK.
      float mask=texture2D(maskSheet,tc).a;
      alpha=min(1.,paint.a+mask);
      if(alpha<=1./255.)discard;
      vec3 env=sRGBTransferOETF(textureCube(cellEnvironment,reflected)).rgb;
      value=mix(value,env,mask)+mask*gloss;
    #elif AK_RADAR == 1
      value+=gloss*paint.a;
    #endif
    gl_FragColor=sRGBTransferEOTF(vec4(mix(roomFogTint,clamp(value,0.,1.),visibility),alpha));
    #include <colorspace_fragment>
  }
`;
  function sector(s,paint,relief,spec,cube,geo,layers){
    const raw=t=>t?.isTexture && t.colorSpace===THREE.NoColorSpace;
    const f=s?.family;
    if(f==='a_replace0_specmap_decal'){
      const n=geo?.attributes?.position?.count,layer=layers?.[0];
      if(!remastered || !active || outside || !geo?.index || n!==1105 ||
         !geo.hasAttribute('uv') || !geo.hasAttribute('normal') || geo.hasAttribute('tangent') ||
         relief || spec || cube || s.normal || s.spec || !raw(paint) || !raw(layer) || layer===paint ||
         !Array.isArray(layers) || layers.length!==1 || layer.image?.width!==64 || layer.image.height!==64 ||
         paint.wrapS!==THREE.RepeatWrapping || paint.wrapT!==THREE.RepeatWrapping ||
         layer.wrapS!==THREE.ClampToEdgeWrapping || layer.wrapT!==THREE.ClampToEdgeWrapping ||
         !rgb(s.shine) || s.shine.some(k=>k!==.5) || s.power!==20 ||
         typeof s.uv!=='string' || s.uv.length!==4*Math.ceil(8*n/3))return;
      let uv;
      try{uv=new Float32Array(Uint8Array.from(atob(s.uv),c=>c.charCodeAt(0)).buffer);}catch{return;}
      if(uv.length!==2*n || !uv.every(Number.isFinite))return;
      geo.setAttribute('replacementUV',new THREE.BufferAttribute(uv,2));
      return new THREE.ShaderMaterial({
        name:'HD room '+f,vertexShader,fragmentShader,side:THREE.FrontSide,toneMapped:false,
        defines:{AK_CELL_PROP:1,AK_CELL_LINEAR:1,AK_SPEC:1,AK_DUAL:0,AK_COMPRESSED:0,
          AK_ENV_MASK:1,AK_PLAIN_SPEC:1,AK_REPLACE0:1},
        uniforms:{...roomState,mainSheet:{value:paint},replacementSheet:{value:layer},
          actorHue:{value:new THREE.Vector3(1,1,1)},actorEmission:vec(),
          actorShine:{value:new THREE.Vector3(...s.shine)},actorPower:{value:s.power}}
      });
    }
    if(f==='radar'){
      const pane=s.surface===2,rail=s.surface===3;
      if(!remastered||!active||outside||layers||!geo?.index||!raw(paint)||
         ![1,2,3].includes(s.surface)||!['normal','color','uv'].every(k=>geo.hasAttribute(k))||
         geo.hasAttribute('tangent')!==rail||rail!==!!s.normal||rail!==!!relief||
         (rail&&(!raw(relief)||relief===paint))||!!s.spec||pane!==!!cube||pane!==!!s.mask||pane!==!!spec||
         (pane&&(!cube.isCubeTexture||cube.colorSpace!==THREE.SRGBColorSpace||!raw(spec)||spec===paint))||
         (!rail&&(s.power!==(pane?40:30)||!rgb(s.shine)||!s.shine.every(x=>x===(pane?15:1)))))return;
      return new THREE.ShaderMaterial({
        name:'HD radar '+s.surface,defines:{AK_RADAR:s.surface},
        vertexShader:radarVertex,fragmentShader:radarFragment,
        vertexColors:true,side:THREE.FrontSide,toneMapped:false,transparent:pane,depthWrite:!pane,
        uniforms:{...roomState,mainSheet:{value:paint},
          ...(rail?{normalSheet:{value:relief}}:{actorPower:{value:s.power},actorShine:{value:new THREE.Vector3(...s.shine)}}),
          ...(pane&&{maskSheet:{value:spec},cellEnvironment:{value:cube}})}
      });
    }
    if(['h_color2_specmap_bump','h_color2_envmask_specmap','a_specmap_cbmp',
        'a_envmask_specmap_cbmp','a_detail_bump','h_color2_bump','h_color2_specmap_cbmp',
        'a_simple_cbmp','a_specmap_cbmp_aniso_emismap_bloom','h_alpha_color2_envmask_specmap',
        'h_alpha_color2_specmap_cbmp'].includes(f)){
      const visor=f==='h_alpha_color2_envmask_specmap',hair=f==='h_alpha_color2_specmap_cbmp';
      const lamp=f==='a_specmap_cbmp_aniso_emismap_bloom';
      const detail=f==='a_detail_bump',dome=visor||f==='h_color2_envmask_specmap';
      const dyed=visor||hair||f.startsWith('h_color2_'),packed=lamp||f.endsWith('_cbmp');
      const env=dome||f==='a_envmask_specmap_cbmp';
      const masked=hair||env||f==='h_color2_specmap_cbmp';
      if(!remastered || !active || outside || !geo?.index || !geo.hasAttribute('normal') ||
          !geo.hasAttribute('uv') || geo.hasAttribute('tangent')===dome ||
          !!s.normal===dome || !!relief===dome || !!s.spec!==masked || !!spec!==masked ||
          !!cube!==env || (env&&(!cube.isCubeTexture||cube.colorSpace!==THREE.SRGBColorSpace)) ||
          (!detail&&(!rgb(s.shine)||!(s.power>0&&s.power<=1024))) ||
          (dyed&&(!Array.isArray(s.colors)||s.colors.length!==2||
            !s.colors.every(n=>Number.isInteger(n)&&n>=0&&n<=0xffffff))))return;
      if(f==='a_simple_cbmp'&&layers)return;
      const maps=[paint];
      if(!dome)maps.push(relief);
      if(masked)maps.push(spec);
      if(detail||visor||hair||lamp){
        if(!Array.isArray(layers)||layers.length!==1)return;
        maps.push(layers[0]);
      }
      if(!maps.every(raw)||new Set(maps).size!==maps.length)return;
      if(detail){
        const n=geo.attributes.position?.count;
        if(!(n>0) || typeof s.uv!=='string' || s.uv.length!==4*Math.ceil(8*n/3))return;
        let uv;
        try{uv=new Float32Array(Uint8Array.from(atob(s.uv),c=>c.charCodeAt(0)).buffer);}catch{return;}
        if(uv.length!==2*n || !uv.every(Number.isFinite))return;
        geo.setAttribute('fixtureDetail',new THREE.BufferAttribute(uv,2));
      }
      return new THREE.ShaderMaterial({
        name:'HD room '+f,side:THREE.FrontSide,toneMapped:false,
        vertexShader:detail?panelVertex:vertexShader,fragmentShader:detail?panelFragment:fragmentShader,
        defines:{AK_CELL_PROP:1,...(detail||f==='a_specmap_cbmp'?authoredProp:linearProp),
          AK_SPEC:detail||f==='a_simple_cbmp'||f==='h_color2_bump'?0:masked?3:packed?1:2,
          AK_DUAL:dyed?1:0,AK_COMPRESSED:packed?1:0,...(detail&&{AK_CELL_DETAIL:1}),
          ...(dome&&!visor&&{AK_ENV_MASK:1,AK_CELL_DYE_MASK:1}),
          ...(visor&&{AK_ENV_MASK:1,AK_HUE_ENV:1}),
          ...(hair&&{AK_CELL_HAIR:1,AK_CELL_BLEND:1}),
          ...(lamp&&{AK_CELL_LANTERN:1,AK_ANISO:1}),
          ...(env&&packed&&{AK_CELL_CUBE_BUMP:1})},
        ...((hair||visor)&&{transparent:true,depthWrite:false,blending:THREE.CustomBlending,
          blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor}),
        uniforms:{...roomState,mainSheet:{value:paint},actorEmission:vec(),
          actorHue:{value:dyed?dye(THREE,s.colors[0]):new THREE.Vector3(1,1,1)},
          ...(dyed&&{actorHue2:{value:dye(THREE,s.colors[1])}}),
          actorShine:detail?vec():{value:new THREE.Vector3(...s.shine)},actorPower:{value:detail?1:s.power},
          ...(!dome&&{normalSheet:{value:relief}}),...(detail&&{panelDetail:{value:layers[0]}}),
          ...(lamp&&{emissionSheet:{value:layers[0]}}),
          ...((visor||hair)&&{hueSheet:{value:layers[0]}}),
          ...(masked&&{specSheet:{value:spec}}),...(env&&{cellEnvironment:{value:cube},hasEnvironment:{value:true}})}
      });
    }
    if(f==='a_2blend_dirt_bump'){
      if(!remastered || !active || outside || !s.normal || s.spec || spec || cube ||
         !geo?.index || !geo.hasAttribute('normal') || !geo.hasAttribute('tangent') ||
         !geo.hasAttribute('uv') || !Array.isArray(layers) || layers.length!==3 ||
         ![paint,relief,...layers].every(raw) || new Set([paint,relief,...layers]).size!==5)return;
      const count=geo.attributes.position?.count;
      if(!(count>0) || typeof s.uv!=='string' || s.uv.length!==count*32)return;
      let uv;
      try{uv=new Float32Array(Uint8Array.from(atob(s.uv),c=>c.charCodeAt(0)).buffer);}catch{return;}
      if(uv.length!==6*count || !uv.every(Number.isFinite))return;
      const extra=new THREE.InterleavedBuffer(uv,6);
      geo.setAttribute('secondMask',new THREE.InterleavedBufferAttribute(extra,4,0));
      geo.setAttribute('dirtCoord',new THREE.InterleavedBufferAttribute(extra,2,4));
      return new THREE.ShaderMaterial({
        name:'HD room '+f,vertexShader:layeredVertex,fragmentShader:layeredFragment,
        side:THREE.FrontSide,toneMapped:false,
        defines:{AK_CELL_PROP:1,...authoredProp,AK_SPEC:0,AK_DUAL:0,AK_COMPRESSED:0},
        uniforms:{...roomState,mainSheet:{value:paint},normalSheet:{value:relief},
          secondSheet:{value:layers[0]},maskSheet:{value:layers[1]},dirtSheet:{value:layers[2]},
          actorHue:{value:new THREE.Vector3(1,1,1)},actorEmission:vec(),actorShine:vec(),actorPower:{value:1}}
      });
    }
    // a_emisadd.psh adds encoded MAIN RGB without sampling alpha. The
    // source pass has black fog, ONE/ONE blending and RGB writes only.
    if(f==='a_emisadd'){
      if(!remastered || !active || outside || !raw(paint) || relief || spec || cube ||
         s.normal || s.spec || !geo?.index || !geo.hasAttribute('uv') ||
         !geo.hasAttribute('normal') || geo.hasAttribute('tangent'))return;
      return new THREE.ShaderMaterial({
        name:'HD room a_emisadd',side:THREE.FrontSide,toneMapped:false,
        transparent:true,depthWrite:false,depthTest:true,blending:THREE.CustomBlending,
        blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor,
        blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor,
        uniforms:{roomFogDensity:roomState.roomFogDensity,mainSheet:{value:paint}},
        vertexShader:`
          varying vec2 tc;
          varying float visibility;
          uniform float roomFogDensity;
          void main(){
            tc=uv;
            vec4 view=modelViewMatrix*vec4(position,1.);
            visibility=exp(-dot(view.xyz,view.xyz)*roomFogDensity*roomFogDensity);
            gl_Position=projectionMatrix*view;
          }
        `,
        fragmentShader:`
          varying vec2 tc;
          varying float visibility;
          uniform sampler2D mainSheet;
          void main(){
            gl_FragColor=sRGBTransferEOTF(vec4(texture2D(mainSheet,tc).rgb*visibility,0.));
            #include <colorspace_fragment>
          }
        `
      });
    }
    if(!remastered || !active || outside || !raw(paint) || !geo?.hasAttribute('normal') ||
        !['a_simple','a_simple_bump','a_specmap_bump_emismap','a_specmap_bump','a_alpha_bump','a_alpha','a_alpha_emis_full','a_envmask_specmap',
          'a_alpha_specmap','a_alpha_specmap_aniso','a_emismap','a_specmap',
          'a_specmap_aniso_emismap','a_specmap_bump_aniso','a_emis_full',
          'a_punchout','a_punchout_bump','a_irid','a_alpha_envmask_spec','a_alpha_envmask_spec_collide',
          'h_alpha'].includes(f))return;
    const emitting=f==='a_specmap_bump_emismap';
    const punch=f==='a_punchout'||f==='a_punchout_bump';
    const glass=f==='a_alpha_envmask_spec'||f==='a_alpha_envmask_spec_collide';
    const gel=f==='h_alpha';
    if(punch || f==='a_emis_full' || gel || glass){
      if(!geo.index || !geo.hasAttribute('uv') || layers || s.clampU ||
          paint.wrapS!==THREE.RepeatWrapping || paint.wrapT!==THREE.RepeatWrapping ||
          (f==='a_punchout_bump' ? !raw(relief)||paint===relief : relief) ||
          (glass ? !raw(spec) || spec.wrapS!==THREE.RepeatWrapping ||
            spec.wrapT!==THREE.RepeatWrapping : spec||cube))return;
      if(gel && (!Number.isInteger(s.dye) || s.dye<0 || s.dye>0xffffff))return;
    }
    const table=f==='a_specmap_aniso_emismap',self=f==='a_emismap';
    const ridge=f==='a_specmap_bump_aniso';
    if(f==='a_irid'&&(!s.irid||spec!==paint||relief||layers||!geo.index||!geo.hasAttribute('uv')))return;
    const env=glass||f==='a_irid'||f==='a_envmask_specmap',bump=emitting||ridge||f.endsWith('_bump');
    const blend=gel||f.startsWith('a_alpha'),separate=env||table||f==='a_specmap'||f.startsWith('a_alpha_specmap');
    const mainGloss=emitting||ridge||f==='a_specmap_bump',shininess=separate||mainGloss;
    if(f==='a_simple' && (!rgb(s.emission)||relief||spec||cube))return;
    if(table || self || ridge || f==='a_specmap'){
      const repeat=THREE.RepeatWrapping,clamp=THREE.ClampToEdgeWrapping;
      const wrap=(tex,u,v)=>raw(tex)&&tex.wrapS===u&&tex.wrapT===v;
      if(!geo.index || !geo.hasAttribute('uv') || cube || layers ||
         (self&&spec) || (!ridge&&relief) || (!!s.clampU&&!self))return;
      if(!wrap(paint,s.clampU?clamp:repeat,table||s.clampU?clamp:repeat))return;
      if(table && (paint===spec || !wrap(spec,repeat,clamp)))return;
      if(ridge && !wrap(relief,repeat,repeat))return;
      if(f==='a_specmap' && !wrap(spec,repeat,repeat))return;
    }
    if(mainGloss && (spec||cube||paint===relief))return;
    if(emitting){
      const wrap=s.normalClamp?THREE.ClampToEdgeWrapping:THREE.RepeatWrapping;
      if(layers || !geo.index || !geo.hasAttribute('uv') || relief?.wrapS!==wrap || relief.wrapT!==wrap)return;
    }
    if(geo.hasAttribute('tangent')!==bump || bump!==!!s.normal || separate!==!!s.spec ||
       (bump&&!raw(relief)) || (env&&(!cube?.isCubeTexture||cube.colorSpace!==THREE.SRGBColorSpace)) ||
       (separate&&!raw(spec)) || (shininess&&(!rgb(s.shine)||!(s.power>0&&s.power<=1024))))return;
    return new THREE.ShaderMaterial({
      name:'HD room '+f,vertexShader,fragmentShader:emitting?emissionMaskFragment:fragmentShader,
      ...(f==='a_alpha'&&s.tube&&{userData:{tube:s.tube}}),
      ...(s.jar && (f==='a_alpha_bump' || f==='a_alpha_envmask_spec') && {userData:{jar:s.jar}}),
      side:THREE.FrontSide,toneMapped:false,
      defines:{AK_CELL_PROP:1,...(mainGloss||f==='a_simple_bump'||f==='a_punchout_bump'?authoredProp:linearProp),
        AK_SPEC:mainGloss?1:separate?3:0,AK_DUAL:0,AK_COMPRESSED:0,
        ...(emitting&&{AK_CELL_EMISSION_MAP:1}),
        ...(punch&&{AK_PUNCHOUT:1}),...(f==='a_emis_full'&&{AK_CELL_FULL_EMISSION:1}),
        ...(glass&&{AK_CELL_GLASS:1,AK_UNMASKED_SHINE:1}),...(gel&&{AK_CELL_GEL:1}),
        ...(table&&{AK_CELL_TABLE:1,AK_ANISO:1}),...(self&&{AK_CELL_SELF_LIGHT:1}),
        ...(!bump&&{AK_ENV_MASK:1}), ...(!bump&&!env&&{AK_PLAIN_SPEC:1}),
        ...(blend&&{AK_CELL_BLEND:1}), ...(f.endsWith('_aniso')&&{AK_ANISO:1}),
        ...(f==='a_alpha_emis_full'&&{AK_CELL_LAMP:1})},
      ...(blend&&{transparent:true,depthWrite:false,blending:THREE.CustomBlending,
        blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor}),
      uniforms:{...roomState,mainSheet:{value:paint},actorHue:{value:gel?dye(THREE,s.dye):new THREE.Vector3(1,1,1)},
        actorEmission:f==='a_simple'?{value:new THREE.Vector3(...s.emission)}:vec(),
        actorShine:shininess?{value:new THREE.Vector3(...s.shine)}:vec(),
        actorPower:{value:shininess?s.power:1},
        ...(bump&&{normalSheet:{value:relief}}), ...(separate&&{specSheet:{value:spec}}),
        ...(env&&{cellEnvironment:{value:cube},hasEnvironment:{value:true}})}
    });
  }
  // Opaque a_simple_bump samples the unnormalised signed RGB directly.
  // a_envmask blends the local portal cube by MAIN alpha after lighting.
  // Neither effect adds specular or treats MAIN alpha as transparency.
  function portable(map,normal,cube,geo,plate=false,finish=null){
    const bump=!!normal;
    if(!remastered || !active || outside || !map?.isTexture || map.colorSpace!==THREE.NoColorSpace ||
       !geo.hasAttribute('normal') || geo.hasAttribute('tangent')!==bump ||
       (bump ? !normal.isTexture || normal.colorSpace!==THREE.NoColorSpace || !!cube
         : !cube?.isCubeTexture || cube.colorSpace!==THREE.SRGBColorSpace))return;
    const table=bump && !plate && finish?.isTexture && finish!==map && finish!==normal &&
      ((finish.isDataTexture && finish.format===THREE.RGBAFormat) ||
       (finish.isCompressedTexture && finish.format===THREE.RGBA_S3TC_DXT5_Format)) &&
      finish.image?.width===512 && finish.image.height===512 && finish.mipmaps?.length===10 &&
      finish.colorSpace===THREE.NoColorSpace && !finish.flipY && !finish.premultiplyAlpha &&
      finish.wrapS===THREE.RepeatWrapping && finish.wrapT===THREE.RepeatWrapping;
    return new THREE.ShaderMaterial({
      name:plate?'HD punched metal':bump?'HD opaque prop relief':'HD opaque prop reflection',
      vertexShader,fragmentShader:table?tableFragment:fragmentShader,side:THREE.FrontSide,toneMapped:false,
      defines:{AK_CELL_PROP:1,...(bump?authoredProp:linearProp),...(table&&{AK_TABLE_FINISH:1}),
        ...(plate?{AK_PUNCHOUT:1}:{AK_PORTABLE:1}),AK_SPEC:0,AK_COMPRESSED:0,AK_DUAL:0,...(!bump&&{AK_ENV_MASK:1})},
      uniforms:{...roomState,mainSheet:{value:map},actorHue:{value:new THREE.Vector3(1,1,1)},
        actorShine:vec(),actorEmission:vec(),actorPower:{value:1},
        ...(table&&{tableSheet:{value:finish}}),
        ...(bump?{normalSheet:{value:normal}}:{cellEnvironment:{value:cube},hasEnvironment:{value:true}})}
    });
  }
  function prop(part,map,detail,geo){
    const a=part?.cellProp;
    if(!active || outside || !a || part.actor || part.prop || part.light || part.blend ||
       part.wall || part.cutout || part.foliage || part.screen ||
       !map?.isTexture || map.colorSpace!==THREE.NoColorSpace ||
       !geo?.hasAttribute('normal') || geo.hasAttribute('tangent')!==a.terminal ||
       !rgb(a.specular) || !Number.isFinite(a.power) || a.power<1 || a.power>128)return null;
    if(a.terminal){
      if(a.family!=='a_specmap_bump' || !detail?.isTexture || detail.colorSpace!==THREE.NoColorSpace)return null;
    }else if(a.family!=='a_envmask_spec' && a.family!=='a_envmask_specmap')return null;
    return new THREE.ShaderMaterial({
      name:'Historical prop '+a.family,vertexShader,fragmentShader,side:THREE.DoubleSide,toneMapped:false,
      defines:{AK_CELL_PROP:1,AK_SPEC:1,AK_DUAL:0,AK_COMPRESSED:0,
        ...(!a.terminal && {AK_ENV_MASK:1}),...(a.family==='a_envmask_spec' && {AK_UNMASKED_SHINE:1})},
      uniforms:{...roomState,mainSheet:{value:map},...(a.terminal?{normalSheet:{value:detail}}:indoor),
        actorHue:{value:new THREE.Vector3(1,1,1)},actorShine:{value:new THREE.Vector3(...a.specular)},
        actorEmission:vec(),actorPower:{value:a.power}}
    });
  }
  // Reuse the field's raw ramp and fog. Retain the uniform references so
  // existing LOD meshes follow the same phase changes as their viewer.
  function fieldLighting(reflections=false){
    if(!outside || !active)return;
    const {roomAmbient,roomDirection,roomDiffuse,roomFogDensity,roomFogTint}=roomState;
    return {roomAmbient,roomDirection,roomDiffuse,roomFogDensity,roomFogTint,...skyState,
      ...(reflections && {roomKeyShine:roomState.roomKeyShine,...environmentState})};
  }
  // Keep asynchronous room and phase changes live through the same
  // uniform references as the rest of the avatar.
  function shellLighting(){
    if(remastered && active)return {...roomState,...(outside?environmentState:indoor)};
  }
  function wardrobeLighting(mode){
    return remastered && active && mode===(outside?'exterior':'portal');
  }
  return {set,setExterior,setEnvironment,setCellEnvironment,material,environment,prop,fieldLighting,plain,wardrobeLighting,
    ...(remastered ? {shellLighting,panel,sectional,portable,sector} : {originalSectional:sectional,originalProp})};
}

// A sealed bacta vessel has exactly two nested transparent surfaces.
// Three sorts separate bounding-sphere centers, so merely turning can
// place the gel over its own glass. Give them a conservative shared
// bound and clone gel first. Three breaks depth ties by object id.
// Keep other transparent objects in the normal scene-wide depth sort.
export function orderBactaSheets(meshes) {
  const jar=meshes.length===4;
  if(!jar && meshes.length!==3)return false;
  let gel=meshes.findIndex(m=>m.material?.defines?.AK_CELL_GEL===1);
  let glass=meshes.findIndex(m=>m.material?.defines?.AK_CELL_GLASS===1);
  const tall=!jar&&gel<0&&glass<0;
  if(jar){
    // The specimen's glass and contents also have unequal heights.
    gel=meshes.findIndex(m=>m.material?.userData?.jar==='inner');
    if(glass<0 || meshes[glass].material.userData?.jar!=='outer')return false;
  }else if(tall){
    gel=meshes.findIndex(m=>m.material?.userData?.tube==='liquid');
    glass=meshes.findIndex(m=>m.material?.userData?.tube==='window');
  }
  if(gel<0||glass<0||gel===glass)return false;
  const inner=meshes[gel],outer=meshes[glass];
  const a=inner.geometry?.index?.count,b=outer.geometry?.index?.count;
  const paint=inner.material.uniforms?.mainSheet?.value;
  if(!paint?.isTexture)return false;
  if(jar){
    const shell=outer.material.uniforms?.mainSheet?.value;
    if(a!==1344 || b!==5184 || inner.geometry.attributes.position?.count!==420 ||
       outer.geometry.attributes.position?.count!==1620 ||
       inner.material.name!=='HD room a_alpha_bump' || outer.material.name!=='HD room a_alpha_envmask_spec' ||
       !shell?.isTexture || shell===paint || outer.material.uniforms.specSheet?.value!==shell ||
       !inner.material.uniforms.normalSheet?.value?.isTexture ||
       meshes.filter(m=>m.material?.transparent).length!==2)return false;
  }else if(tall){
    const other=outer.material.uniforms?.mainSheet?.value;
    if(a!==72 || b!==72 || inner.geometry.attributes.position?.count!==36 ||
       outer.geometry.attributes.position?.count!==26 || !other?.isTexture || other===paint ||
       ![inner,outer].every(m=>m.material.name==='HD room a_alpha'))return false;
  }else if(!(a===87&&b===42 || a===792&&b===192) ||
           outer.material.uniforms?.mainSheet?.value!==paint ||
           outer.material.uniforms?.specSheet?.value!==paint)return false;
  if(![inner,outer].every(m=>m.isMesh&&m.material.transparent&&
      !m.material.depthWrite&&m.material.defines.AK_CELL_BLEND===1))return false;
  const inside=inner.geometry,outside=outer.geometry;
  for(const g of [inside,outside])if(!g.boundingSphere)g.computeBoundingSphere();
  const common=outside.boundingSphere.clone().union(inside.boundingSphere);
  if(!(common.radius>0&&Number.isFinite(common.radius)))return false;
  inside.boundingSphere.copy(common);
  outside.boundingSphere.copy(common);
  if(glass<gel){meshes[glass]=inner;meshes[gel]=outer;}
  return true;
}

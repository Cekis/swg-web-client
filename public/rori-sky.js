import {createStarField} from './star-field.js';
// Local Rori diagnostic. These fixed paths and fog endpoints are the
// mainswamp weather-0 row of datatables/environment/rori.iff.
import { decodeDDS } from './dds.js';

const rampPath='terrain/colorramp/rori_global0.tga';
const skyPath='texture/grad_sky_rori.dds';
const times={morning:0.125,noon:0.35,dusk:0.675,night:0.85};

const linear=x=>x<=0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4;
const round=x=>Math.round(x*1e6)/1e6;
const add=(a,b,f=1)=>a.map((x,i)=>x+b[i]*f);
const scaled=(color,k)=>color.map(x=>x*k);
const radiance=color=>color.map(x=>round(linear(Math.max(0,x))));

// GroundEnvironment::apply and whiteDayAdapt, on the mounted linear ramp rows.
// Options are percentages from the native Ofen lab profile. The effective
// daylight setting is the one recorded by rori-white.log after overrides.
const limit=(x,hi=1)=>Math.max(0,Math.min(hi,x));
const smooth=x=>{const t=limit(x);return t*t*(3-2*t);};
const Y=([r,g,b])=>.2126*r+.7152*g+.0722*b;
function daylight(rows,raw,options={}){
  if(!options||typeof options!=="object")return;
  const {white=55,separation=90,skyFill=1}=options;
  if(!Array.isArray(rows)||rows.length!==7||
    !rows.every(c=>Array.isArray(c)&&c.length===3&&c.every(Number.isFinite))||
    ![raw,white,separation,skyFill].every(Number.isFinite)||raw<0||raw>1)return;
  const [ambient,key,shine,fill,bounce,back,tangent]=rows;
  const clock=raw<.7 ? .5*raw/.7 : .5+.5*(raw-.7)/.3;
  const luma=Y(key),sky=Y(tangent);
  const split=.01*limit(separation,100)*smooth(1.9*(luma-.14));
  const air=ambient.map((a,i)=>(a+(1-a)*.01*limit(skyFill,20)*[.91,.96,1][i])*(1-.33*split));
  const solar=1+split*limit(1-Math.max(...key),.12);
  const weight=.01*limit(white,100)*smooth((.18-Math.abs(clock-.25))/.09)*smooth((luma*solar-.35)/.35);
  const skyShare=sky>.001 ? .3 : 0;
  const whitePoint=key.map((v,i)=>{
    if(weight<=0||luma<=.001)return 1;
    const sum=(1-skyShare)*v/luma+(skyShare?skyShare*tangent[i]/sky:0);
    return 1+weight*(1/Math.max(.75,Math.min(1.30,sum))-1);
  });
  function adapt(c){
    const y=Y(c);
    if(y<=.0001||weight===0)return c.slice();
    const corrected=c.map((v,i)=>v*whitePoint[i]);
    return Y(corrected)>.0001?scaled(corrected,y/Y(corrected)):c.slice();
  }
  return {air,adapt,solar,split};
}

// Accept the seven raw RGB triples stored in layers.lights[phase.x].
// Return fresh triples in the same order. Call once per phase on HD only.
export function roriHDLights(rows,raw,options){
  const adjusted=daylight(rows,raw,options);
  if(!adjusted)return;
  const {air,adapt,solar,split}=adjusted;
  return [air,scaled(adapt(rows[1]),solar),adapt(rows[2]),
    scaled(rows[3],1-.22*split),scaled(rows[4],1-.18*split),
    scaled(rows[5],1-.32*split),scaled(adapt(rows[6]),1-.25*split)];
}

// GroundEnvironment applies these two steps after interpolating the
// authored weather endpoints. This is the density sent to cloud VS cFog.z.
export function roriHDFog(far){
  if(!Number.isFinite(far)||far<=0)return;
  const rho=.85*(.008-.003*limit((far-512)/1536));
  return rho*(1-.72*(1-smooth((rho-.005)/.011))*rho/(rho+.00075));
}

// Additional height-dependent air in the native Ofen scene resolve. The
// ordinary exp2 fog stays in place. The survey origin is at the water table.
// Return 0 for unmeasured scenes and leave the stock programs unchanged.
export function surveyAir(field,profile,phase){
  const survey=field?.survey,sky=field?.sky,far=survey?.layers?.horizon?.far;
  if(profile?.edition!=='hd'||!profile.hd||survey?.layers?.v!==2||
      sky?.planet!=='rori'||sky.family!=='mainswamp'||sky.weather!==0||
      !Number.isFinite(far)||far<=0||!Number.isFinite(phase?.raw)||phase.raw<0||phase.raw>1)
    return 0;
  // The measured far plane is 1536 m. The native wetland override requires
  // >=2048 m plus a live water-height query, so only base air is reproduced.
  return far;
}

// The projection W is the positive eye depth in the field's perspective camera.
// Use the shaded surface distance, since no scene-depth buffer is read here.
// The virtual reflection eye lies below the water and must not add haze twice.
export const surveyAirFragment=/* glsl */`
  varying vec4 airToSurface;
  uniform float airSurvey;
  vec3 resolveSurveyAir(vec3 rgb,vec3 fog,vec3 sun,float rho){
    float depth=airToSurface.w;
    if(airSurvey<=0.||cameraPosition.y<0.||depth<=5.||rho<=0.)return rgb;
    float distanceToEye=length(airToSurface.xyz);
    if(distanceToEye<=21.)return rgb;
    vec3 ray=airToSurface.xyz/distanceToEye;
    float travel=min(distanceToEye-5.,1700.);
    float k=clamp(ray.y*travel*.018,-1.8,7.);
    float column=abs(k)<.02 ? 1.-.5*k : (1.-exp(-k))/k;
    float dome=smoothstep(.78,.995,depth/airSurvey);
    float horizon=1.-smoothstep(.015,.17,abs(ray.y));
    float path=mix(column,horizon*(.55+.45*column),dome);
    float mass=travel*min(rho,.00425)*path*.38*smoothstep(16.,90.,travel);
    vec3 through=exp(-mass*vec3(.70,.87,1.));
    float toward=clamp(dot(ray,sun),0.,1.);
    vec3 haze=fog*fog*(1.+.20*pow(toward,12.));
    return sqrt(clamp(mix(haze,rgb*rgb,through),0.,1.));
  }
`;

// GroundEnvironment pitches by 67.5 degrees in local space before yaw.
// The direction toward the source is -K. The viewer reflects native Z.
function direction(n) {
  const pitch=3*Math.PI/8,yaw=2*Math.PI*n-(n<.5 ? .5 : 1.5)*Math.PI;
  return [-Math.sin(yaw),Math.sin(pitch)*Math.cos(yaw),Math.cos(pitch)*Math.cos(yaw)].map(round);
}

function readRamp(data) {
  const bytes=ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer,data.byteOffset,data.byteLength) : new Uint8Array(data);
  const header=[0,0,2,0,0,0,0,0,0,0,0,0,0,1,10,0,32,8];
  const length=18+256*10*4;
  if((bytes.length!==length && bytes.length!==length+26) || header.some((b,i)=>b!==bytes[i]))return;
  return (row,x)=>{
    // Bottom-origin BGRA8. Light scales are signed and distinct from opacity.
    const i=18+4*(256*(9-row)+x),a=bytes[i+3];
    const rgb=[bytes[i+2]/255,bytes[i+1]/255,bytes[i]/255];
    return {rgb,a,light:scaled(rgb,(a-128)/32)};
  };
}

function readSky(assets) {
  try {
    const bytes=assets.file(skyPath);
    if(!bytes || bytes.byteLength>1024*1024)return;
    const h=ArrayBuffer.isView(bytes)?new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength):new DataView(bytes);
    if(h.getUint32(12,true)!==32 || h.getUint32(16,true)!==256)return;
    return decodeDDS(bytes).pixels;
  } catch { /* Use the ramp's clear color if the independent gradient is absent. */ }
}

// Normalized U on the sky shader is continuous even when the light ramp
// advances in discrete columns. Store just one bilinear sample per row.
function strip(pixels,n){
  if(!pixels)return null;
  const x=n*256-.5,left=Math.floor(x),k=x-left;
  const image=[];
  for(let y=0;y<32;y++){
    const a=4*(y*256+Math.max(0,left)),b=4*(y*256+Math.min(255,left+1));
    for(let c=0;c<3;c++)image.push(Math.round(pixels[a+c]*(1-k)+pixels[b+c]*k));
    image.push(255);
  }
  return image;
}

function phase(raw,read,gradient) {
  const n=raw<.7 ? .5*raw/.7 : .5+.5*(raw-.7)/.3;
  const x=Math.floor(n*256),row=y=>read(y,x);
  const keyDirection=direction(n);
  const main=radiance(row(1).light);
  // Approximate the stock 65/35 tangent fallback with a hemisphere aligned
  // to the native 180-degree yaw, 45-degree pitch fill. Accumulate signed
  // terms before transfer conversion. Reserve indirect energy at the key
  // direction so a white diffuse surface cannot receive the same light twice.
  const fill=radiance(add(row(3).light,row(9).light,.65));
  const back=radiance(add(row(4).light,row(8).light));
  const base=radiance(add(row(0).rgb,row(9).light,.35));
  const f=.5+.5*Math.SQRT1_2*(keyDirection[1]-keyDirection[2]);
  // Normalize a single luminance budget. Per-channel subtraction can erase
  // the green and blue of the dusk key when the fill is brighter than it.
  const luminance=([r,g,b])=>.2126*r+.7152*g+.0722*b;
  const indirect=add(add(base,back,1-f),fill,f);
  const total=luminance(main)+luminance(indirect);
  const gain=luminance(main)>0 ? luminance(main)/total : 1;
  const [key,upper,lower,ambient]=[main,fill,back,base].map(rgb=>scaled(rgb,gain).map(round));
  // CloudLayerAppearance uses LightManager's unscaled light set.
  const cloudLights=[0,1,3,4].map(i=>row(i).rgb);
  return {x,raw,keyDirection,key,upper,lower,ambient,cloudLights,clear:radiance(row(5).rgb),
    fog:radiance(row(6).rgb),sunMoon:row(5).a,stars:row(6).a,gradient:strip(gradient,n)};
}

// Invoke only for the Rori diagnostic, passing its own edition's Assets.
// The response contains no file handles, path choices or raw archive data.
export function roriSkyProfile(assets,{survey=false}={}){
  try {
    const read=readRamp(assets.file(rampPath));
    if(!read)return null;
    const image=readSky(assets),phases={};
    for(const [name,time]of Object.entries(times))phases[name]=phase(
      survey&&name==='dusk' ? .65 : time,read,image);
    return {planet:'rori',family:'mainswamp',weather:0,phases};
  } catch { return null; }
}

function valid(p){
  const triple=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
  return p && [p.keyDirection,p.key,p.upper,p.lower,p.ambient,p.clear,p.fog].every(triple) &&
    (p.gradient===null || (Array.isArray(p.gradient)&&p.gradient.length===128&&
      p.gradient.every(b=>Number.isInteger(b)&&b>=0&&b<=255)));
}

// The stock vertex_program/gradient_sky.vsh halves the local Y of the
// normalized sky dome and samples V=1-originalY. Translation never enters.
function dome(THREE,maps,profile,authored,hdSheets) {
  const texture=new THREE.DataTexture(new Uint8Array(128),1,32,THREE.RGBAFormat);
  texture.colorSpace=authored?THREE.NoColorSpace:THREE.SRGBColorSpace;
  texture.minFilter=texture.magFilter=THREE.LinearFilter;
  texture.generateMipmaps=false;
  const material=new THREE.ShaderMaterial({
    uniforms:{
      ramp:{value:texture},cloud0:{value:maps.cloudBottom},cloud1:{value:maps.cloudTop},
      bump0:{value:maps.cloudBottomDetail},bump1:{value:maps.cloudTopDetail},
      key:{value:new THREE.Vector3()},ambient:{value:new THREE.Vector3()},
      sunDir:{value:new THREE.Vector3()},time:{value:0},
      fogTint:{value:new THREE.Vector3()},density:{value:0},sheetGain:{value:1}
    },side:THREE.BackSide,depthWrite:false,
    defines:{RAMP_CLOUDS:maps.cloudBottom&&maps.cloudTop?1:0,
      STOCK_SHEETS:authored&&!hdSheets?1:0,HD_SKY:profile?.skyHighlights&&!hdSheets?1:0,
      HD_SHEETS:hdSheets?1:0,
      CLOUD_DETAIL:profile?.cloudRelief&&maps.cloudBottomDetail&&maps.cloudTopDetail?1:0},
    toneMapped:false,fog:false,
    vertexShader:`varying vec3 skyRay;
      void main(){
        skyRay=position;
        vec3 d=position*vec3(1.0,0.5,1.0);
        vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*d,1.0);
        gl_Position=clip.xyww;
      }`,
    fragmentShader:`varying vec3 skyRay;
      uniform sampler2D ramp,cloud0,cloud1,bump0,bump1;
      uniform vec3 key,ambient,sunDir;
      uniform float time;
      #if STOCK_SHEETS || HD_SHEETS
        uniform vec3 fogTint;
        uniform float density,sheetGain;
        // The two horizontal sheets share 10x10 poles. Interpolate exp2 fog
        // over their authored 0-2 diagonal, not an arbitrary horizon fade.
        float pole(vec2 p){return exp(-(dot(p,p)+100.)*density*density);}
        float visibility(vec2 p){
          vec2 cell=floor(p/50.)*50.;
          vec2 f=(p-cell)/50.;
          vec2 stepX=vec2(50.,0.),stepZ=vec2(0.,50.);
          float z=clamp(f.x+f.y-1.,0.,1.);
          return (f.x-z)*pole(cell+stepX)+(f.y-z)*pole(cell+stepZ)
            +z*pole(cell+50.)+max(0.,1.-f.x-f.y)*pole(cell);
        }
        vec3 sheet(vec3 bg,vec4 color,vec3 normal,float fog){
          // Native frame (+X,-Z,+Y) becomes (+X,+Z,+Y) in the viewport.
          #if HD_SHEETS
            // Restore the encoded diffuse supplied through the shared sRGB
            // cache. DOT3 and alpha are already linear sample channels.
            color=sRGBTransferOETF(color);
            float haze=clamp(density*24.,0.,1.);
            color.a*=smoothstep(.052,.140+.10*haze,normalize(skyRay*vec3(1.,.5,1.)).y);
          #endif
          float d=clamp(dot(2.*normal-1.,sunDir.xzy),0.,1.);
          vec3 c=clamp((ambient+key*d)*color.rgb*sheetGain,0.,1.);
          return mix(bg,mix(fogTint,c,fog),color.a);
        }
      #endif
      void main(){
        vec3 ray=normalize(skyRay*vec3(1.,.5,1.));
        float v=1.0-clamp(normalize(skyRay).y,0.0,1.0);
        vec3 rgb=texture2D(ramp,vec2(0.5,v)).rgb;
        #if HD_SKY
          float towards=max(0.,dot(ray,sunDir));
          rgb+=key*(.18*pow(towards,32.)+.36*pow(towards,512.));
        #endif
        #if RAMP_CLOUDS
          // Project onto the native horizontal sheet 10 m above the eye.
          // The mainswamp row uses 50 and 150 m repeats and unequal drift.
          vec2 pos=ray.xz*vec2(10.,-10.)/max(ray.y,.01);
          #if STOCK_SHEETS || HD_SHEETS
            // CloudLayerAppearance offsets both sheets against the same
            // wind. The measured Rori weather uses the default +X wind.
            vec2 low=pos/50.-vec2(.008*time,0.);
            vec2 high=pos/150.-vec2(.0001*time,0.);
          #else
            vec2 low=pos/50.+time*vec2(.008,.0008);
            vec2 high=pos/150.+time*vec2(.0001,0.);
          #endif
          vec4 a=texture2D(cloud0,low);
          vec4 b=texture2D(cloud1,high);
          #if STOCK_SHEETS || HD_SHEETS
          float fog=visibility(pos);
          vec3 lowerNormal=texture2D(bump0,low).rgb;
          vec3 upperNormal=texture2D(bump1,high).rgb;
          if(ray.y>0.&&all(greaterThanEqual(pos,vec2(-250.)))&&all(lessThanEqual(pos,vec2(200.)))){
            rgb=sheet(rgb,b,upperNormal,fog);
            rgb=sheet(rgb,a,lowerNormal,fog);
          }
          rgb=sRGBTransferEOTF(vec4(rgb,1.)).rgb;
          #else
          float fade=1.-smoothstep(150.,215.,max(abs(pos.x),abs(pos.y)));
          float base=.62;
          float top=.7;
          #if CLOUD_DETAIL
            vec2 n0=texture2D(bump0,low).rg*2.-1.;
            vec2 n1=texture2D(bump1,high).rg*2.-1.;
            base+=clamp(dot(sunDir.xz,n0)*1.8,-.38,.42);
            top+=clamp(dot(sunDir.xz,n1)*1.8,-.38,.42);
          #endif
          rgb=mix(rgb,b.rgb*(ambient+key*top),fade*b.a);
          rgb=mix(rgb,a.rgb*(ambient+key*base),fade*a.a);
          #endif
        #endif
        gl_FragColor=vec4(rgb,1.);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(1,32,20),material);
  mesh.frustumCulled=false;
  mesh.renderOrder=-10000;
  return {mesh,texture};
}

export function createRoriSky(THREE,{scene,sun,hemi,ambient,far=280,maps={},profile:graphics,lights,lightOptions},profile){
  if(profile?.planet!=='rori'||!Object.keys(times).every(t=>valid(profile.phases?.[t])))
    return {set:()=>false,dispose(){}};
  const background=scene.background,fog=scene.fog;
  const saved=[sun,hemi,ambient].map(light=>({light,color:light.color.clone(),
    ground:light.groundColor?.clone(),position:light.position.clone(),intensity:light.intensity}));
  const stock=graphics?.hd===false && Object.values(profile.phases).every(p=>lights?.[p.x] && p.cloudLights?.length===4) &&
    maps.cloudBottom&&maps.cloudTop&&maps.cloudBottomDetail&&maps.cloudTopDetail;
  // The HD survey supplies both measured layers and all four bound sheets.
  // Keep the procedural preview and partial-map fallback on their old route.
  const hdSheets=Number.isFinite(far)&&far>0&&graphics?.hd===true && graphics.cloudRelief && profile.family==='mainswamp' &&
    Object.values(profile.phases).every(p=>p.cloudLights?.length===4 && daylight(lights?.[p.x],p.raw,lightOptions)) &&
    [maps.cloudBottom,maps.cloudTop].every(t=>t?.colorSpace===THREE.SRGBColorSpace) &&
    [maps.cloudBottomDetail,maps.cloudTopDetail].every(t=>t?.colorSpace===THREE.NoColorSpace);
  const sky=Object.values(profile.phases).some(p=>p.gradient)?dome(THREE,maps,graphics,stock||hdSheets,hdSheets):null;
  if(sky)scene.add(sky.mesh);
  const stars=createStarField(THREE,profile.catalog);
  if(stars)scene.add(stars.points);
  const density=hdSheets?roriHDFog(far):.008-.003*Math.min(1,Math.max(0,(far-512)/1536));
  let closed=false;
  function set(name) {
    if(closed || !Object.hasOwn(times,name))return false;
    const p=profile.phases[name];
    stars?.set(p);
    scene.background=new THREE.Color(...p.clear);
    scene.fog=new THREE.FogExp2(new THREE.Color(...p.fog),density);
    // Three Lambert divides accumulated irradiance by pi.
    for(const [light,rgb]of [[sun,p.key],[hemi,p.upper],[ambient,p.ambient]]){
      light.color.setRGB(...rgb);light.intensity=Math.PI;
    }
    hemi.groundColor.setRGB(...p.lower);
    hemi.position.set(0,Math.SQRT1_2,-Math.SQRT1_2);
    sun.position.fromArray(p.keyDirection).multiplyScalar(100).add(sun.target.position);
    if(sky){
      const u=sky.mesh.material.uniforms;
      u.sunDir.value.fromArray(p.keyDirection);
      u.key.value.fromArray(p.key);
      u.ambient.value.fromArray(p.ambient.map((v,i)=>v+p.upper[i]));
      if(stock||hdSheets){
        // Cloudlayer.vsh emits a clamped primary color before the separate
        // signed dot3 in cloudlayer.psh. Keep both in the archive's domain.
        const y=p.keyDirection[1];
        let [base,main,fill,bounce]=p.cloudLights;
        if(hdSheets){
          // CloudLayerAppearance disables light scaling. Only the daylight
          // chromatic correction and ambient RGB survive on these sheets.
          const {air,adapt}=daylight(lights[p.x],p.raw,lightOptions);
          base=air;
          main=adapt(main);
        }
        u.ambient.value.fromArray(base.map((b,i)=>Math.min(1,Math.max(0,
          b+main[i]*Math.max(y,0)+fill[i]*Math.SQRT1_2+bounce[i]*Math.max(-y,0)))));
        u.key.value.fromArray(main);
        u.sheetGain.value=p.raw<.7 ? 1 : 128/255;
        u.fogTint.value.fromArray(new THREE.Color(...p.fog).convertLinearToSRGB().toArray());
        u.density.value=density;
      }
      sky.mesh.visible=!!p.gradient;
      if(p.gradient){
        sky.texture.image.data.set(p.gradient);
        sky.texture.needsUpdate=true;
      }
    }
    return true;
  }
  function dispose(){
    if(closed)return;
    closed=true;
    if(stars){scene.remove(stars.points);stars.dispose();}
    if(sky){
      scene.remove(sky.mesh);sky.mesh.geometry.dispose();sky.mesh.material.dispose();sky.texture.dispose();
    }
    scene.background=background;scene.fog=fog;
    for(const {light,color,ground,position,intensity}of saved){
      light.color.copy(color);light.position.copy(position);light.intensity=intensity;
      if(ground)light.groundColor.copy(ground);
    }
  }
  set('noon');
  let start;
  function update(now) {
    if(!sky||closed)return;
    start??=now;
    sky.mesh.material.uniforms.time.value=(now-start)*.001;
  }
  // The sky owns this texture. Only share the actual, animated data
  // ramp when every phase draws the authored HD dome.
  if(hdSheets && sky && Object.values(profile.phases).every(p=>p.gradient))
    return {set,dispose,update,horizonRamp:sky.texture};
  return {set,dispose,update};
}

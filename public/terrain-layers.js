import {roriHDLights,surveyAir,surveyAirFragment} from './rori-sky.js';
import {horizonGeometry} from './horizon.js';
import * as THREE from './three.module.js';
import {priority} from './visual-loader.js';
import {decodeDDSMipmaps} from './dds.js';

// Native blend1..3 stores mask rotations per tile. Keep the existing mesh
// and collision triangles. Only feed the historical shader its missing poles.
const vertexShader=hd=>`
  attribute vec3 poleColor,poleNormal;
  varying vec3 bankLight,bankColor,bankDirection,bankEye,bankHalf;
  varying vec2 bankXZ;
  #ifdef OFEN_FANS
    flat varying int bankIndex;
    varying vec2 nativeUV;
  #endif
  uniform vec3 sunDir,ambientRamp,fillRamp,bounceRamp;
  ${hd?`varying vec4 airToSurface;
  vec3 inverseTransformDirection(vec3 eyeNormal,mat4 worldToEye){
    return normalize(transpose(mat3(worldToEye))*eyeNormal);
  }
  #include <shadowmap_pars_vertex>
  `:''}uniform float fogDensity;
  varying float bankVisibility;
  void main(){
    vec3 n=normalize(poleNormal*vec3(2.,2.,-2.)-vec3(1.,1.,-1.));
    vec3 t=normalize(vec3(n.y,-n.x,0.));
    vec3 b=cross(t,n);
    mat3 basis=transpose(mat3(t,b,n));
    vec3 eye=normalize(cameraPosition-position);
    bankEye=basis*eye;
    bankDirection=basis*sunDir;
    bankHalf=basis*(sunDir+eye);
    #ifdef OFEN_FANS
      bankIndex=gl_VertexID/9;
      nativeUV=uv;
    #endif
    bankXZ=position.xz*vec2(1.,-1.)+192.;
    bankColor=poleColor;
    vec3 fill=normalize(vec3(0.,1.,-1.));
    vec3 indirect=ambientRamp+fillRamp*max(0.,dot(fill,n))+bounceRamp*max(0.,dot(-sunDir,n));
    bankLight=min(vec3(1.),indirect)*poleColor;
    vec4 mvPosition=modelViewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*mvPosition;
    ${hd?`vec3 transformedNormal=normalMatrix*n;
    vec4 worldPosition=modelMatrix*vec4(position,1.);
    airToSurface=vec4(worldPosition.xyz-cameraPosition,gl_Position.w);
    #include <shadowmap_vertex>
    `:''}bankVisibility=exp(-dot(mvPosition.xyz,mvPosition.xyz)*fogDensity*fogDensity);
  }`;

const fragmentShader=hd=>`
  uniform highp sampler2DArray pigments,masks;
  uniform sampler2D cells;
  #ifdef OFEN_NEAR
    uniform highp sampler2DArray distantPigments,distantReflections;
  #endif
  vec4 layer(vec2 uv,float slice,vec2 dx,vec2 dy,bool distant){
    #ifdef OFEN_NEAR
      if(distant)return textureGrad(distantPigments,vec3(uv,slice),dx,dy);
    #endif
    return textureGrad(pigments,vec3(uv,slice),dx,dy);
  }
  uniform vec3 keyRamp,specRamp,tangentRamp,backRamp;
  varying vec3 bankLight,bankColor,bankDirection,bankEye,bankHalf;
  varying vec2 bankXZ;
  #ifdef OFEN_FANS
    flat varying int bankIndex;
    varying vec2 nativeUV;
  #endif
  ${hd?`uniform highp sampler2DArray reflections;
  uniform float fogDensity;
  uniform vec3 sunDir;
  ${surveyAirFragment}
  uniform bool receiveShadow;
  #include <packing>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  `:''}uniform vec3 bankFog;
  varying float bankVisibility;
  vec2 rotateUV(vec2 tc,int r){
    if(r==1)return vec2(-tc.y,tc.x);
    if(r==2)return -tc;
    if(r==3)return vec2(tc.y,-tc.x);
    return tc;
  }
  vec3 lit(int id,vec2 uv,vec2 dx,vec2 dy${hd?',float shadow':''}){
    bool detail=id<128;
    int item=(id&127)-1;
    bool distant=false;
    #ifdef OFEN_NEAR
      distant=item>=OFEN_NEAR;
      if(distant)item-=OFEN_NEAR;
    #endif
    float first=float(item)*${hd?2:3}.;
    vec3 n=vec3(0.,0.,1.);
    float power=0.;
    if(detail){
      float height=layer(uv,first+1.,dx,dy,distant).a;
      uv+=normalize(bankEye).xy*((height-.5)*.02);
      n=normalize(layer(uv,first+1.,dx,dy,distant).rgb*2.-1.);
      #ifdef OFEN_NEAR
        if(distant)power=textureGrad(distantReflections,vec3(uv,float(item>>2)),dx,dy)[item&3];
        else
      #endif
      power=${hd?'textureGrad(reflections,vec3(uv,float(item>>2)),dx,dy)[item&3]':'textureGrad(pigments,vec3(uv,first+2.),dx,dy).r'};
    }
    vec3 diffuse=layer(uv,first,dx,dy,distant).rgb;
    float d=dot(normalize(bankDirection),n);
    vec3 key=tangentRamp+max(d,0.)*${hd?'shadow*':''}(keyRamp-tangentRamp)+min(d,0.)*(tangentRamp-backRamp);
    vec3 highlight=specRamp*power*${hd?'shadow*':''}pow(clamp(dot(normalize(bankHalf),n),0.,1.),16.);
    return diffuse*clamp(bankLight+bankColor*key,0.,1.)+highlight;
  }
  void main(){
    #ifdef OFEN_FANS
    ivec2 cell=ivec2(bankIndex%256,bankIndex/256);
    #else
    ivec2 cell=ivec2(clamp(floor(bankXZ*.5),vec2(0.),vec2(191.)));
    #endif
    cell.x*=2;
    ivec4 ids=ivec4(texelFetch(cells,cell,0)*255.+.5);
    ivec4 turns=ivec4(texelFetch(cells,cell+ivec2(1,0),0)*255.+.5);
    float span=exp2(float(turns.x));
    vec2 world=bankXZ+vec2(6136.,6230.);
    #ifdef OFEN_FANS
    vec2 uv=nativeUV;
    #else
    vec2 uv=world*vec2(.25,-.25);
    #endif
    vec2 dx=dFdx(uv),dy=dFdy(uv);
    vec2 local=fract(world/span);local.y=1.-local.y;
    ${hd?`float shade=getShadowMask();
    `:''}vec3 rgb=lit(ids[0],uv,dx,dy${hd?',shade':''});
    for(int k=1;k<4;k++){
      if(ids[k]==0)break;
      int r=turns[k]>>2;
      vec2 tc=rotateUV(local-.5,r)+.5;
      vec3 key=vec3(tc,${hd?'0.':'float((turns[k]&3)-1)'});
      float a=textureGrad(masks,key,rotateUV(dx,r)*(4./span),rotateUV(dy,r)*(4./span))${hd?'[(turns[k]&3)-1]':'.a'};
      rgb=mix(rgb,lit(ids[k],uv,dx,dy${hd?',shade':''}),a);
    }
    // Native fog is evaluated per vertex over the radial eye distance.
    // Blend the ramp and terrain in their common stored color space. The
    // render target can be either the main canvas or the reflection buffer.
    rgb=mix(bankFog,clamp(rgb,0.,1.),bankVisibility);${hd?'rgb=resolveSurveyAir(rgb,bankFog,sunDir,fogDensity);':''}
    gl_FragColor=sRGBTransferEOTF(vec4(rgb,1.));
    #include <colorspace_fragment>
  }`;

function bytes(text,length){
  if(typeof text!=='string'||text.length!==4*Math.ceil(length/3))throw Error('Terrain packet size');
  const b=atob(text);
  if(b.length!==length)throw Error('Terrain packet length');
  const data=new Uint8Array(length);
  for(let i=0;i<b.length;i++)data[i]=b.charCodeAt(i);
  return data;
}

function stack(maps,repeat){
  // Three's RGBA CompressedArrayTexture branch accepts predecoded level
  // bytes for every layer. DataArrayTexture only uploads its base level.
  const levels=[];
  for(let i=0;i<9;i++){
    const width=256>>i,length=4*width*width,data=new Uint8Array(length*maps.length);
    for(let j=0;j<maps.length;j++){
      const mip=maps[j]?.mipmaps?.[i];
      if(!mip||mip.width!==width||mip.height!==width||mip.data?.length!==length)
        throw Error('Missing authored terrain mip');
      data.set(mip.data,length*j);
    }
    levels.push({data,width,height:width});
  }
  const texture=new THREE.CompressedArrayTexture(levels,256,256,maps.length,THREE.RGBAFormat);
  if(repeat)texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;
  texture.needsUpdate=true;
  return texture;
}

// Existing near-only surveys keep the fixed 13-stack allocation. Native
// horizon captures supply the complete palette, with distant-only entries
// segregated into a second atlas at the original 512 mip.
// Fill each level directly from the archive. No generated lower levels and
// no cached duplicate DataTexture for every terrain map.
async function packHD(input,resource,signal,anisotropy){
  const {materials,masks,mipBudget:size}=input;
  const near=input.horizon?input.horizon.local:13,far=materials.length-near;
  if((size!==512&&size!==1024)||!resource||!Number.isInteger(near)||near<1||near>20||far<0||
      !materials.every(m=>Array.isArray(m)&&m.length===3&&m[0]&&m[1]&&(m[2]||input.horizon&&m[2]===null))||
      (!input.horizon&&(far||new Set([...materials.flat(),...masks]).size!==42)))
    throw Error('Unsupported terrain atlas layout');
  function levels(width,layers){
    const chain=[];
    for(let w=width;w;w>>=1)chain.push({width:w,height:w,data:new Uint8Array(w*w*4*layers)});
    return chain;
  }
  const combined=levels(size,near*2),gloss=levels(size/2,Math.ceil(near/4)),coverage=levels(size,1);
  const distant=far&&levels(512,far*2),farGloss=far&&levels(256,Math.ceil(far/4));
  async function copy(key,chain,index,channel){
    const skip=chain===distant||chain===farGloss||size===512?1:0;
    if(signal?.aborted)throw Error('Terrain cancelled');
    const bytes=await resource(key,'texture',priority.room);
    if(signal?.aborted)throw Error('Terrain cancelled');
    const header=ArrayBuffer.isView(bytes)?
      new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength):new DataView(bytes);
    const source=chain[0].width<<skip;
    if(header.getUint32(12,true)!==source||header.getUint32(16,true)!==source||
       header.getUint32(28,true)!==chain.length+skip)throw Error('Unexpected terrain dimensions');
    const input=decodeDDSMipmaps(bytes);
    for(let k=0;k<chain.length;++k){
      const {width,data}=chain[k],rgba=input[k+skip].pixels;
      if(rgba.length!==4*width*width)throw Error('Incomplete terrain mip');
      if(channel===undefined)data.set(rgba,index*rgba.length);
      else{
        let offset=(index>>2)*rgba.length+(index&3);
        for(let j=channel;j<rgba.length;j+=4,offset+=4)data[offset]=rgba[j];
      }
    }
  }
  for(let i=0;i<materials.length;i++){
    const [main,normal,spec]=materials[i];
    const j=i<near?i:i-near,stack=i<near?combined:distant;
    await copy(main,stack,j*2);
    await copy(normal,stack,j*2+1);
    // A diffuse/normal-only effect carries no specular contribution.
    if(spec)await copy(spec,i<near?gloss:farGloss,j,0);
  }
  for(let i=0;i<3;i++)await copy(masks[i],coverage,i,3);
  function atlas(chain,depth,repeat){
    const w=chain[0].width;
    const map=new THREE.CompressedArrayTexture(chain,w,w,depth,THREE.RGBAFormat);
    if(repeat)map.wrapS=map.wrapT=THREE.RepeatWrapping;
    map.minFilter=THREE.LinearMipmapLinearFilter;
    map.magFilter=THREE.LinearFilter;
    map.anisotropy=Math.max(1,Math.min(16,anisotropy||1));
    map.needsUpdate=true;
    return map;
  }
  const textures={pigments:atlas(combined,near*2,true),blend:atlas(coverage,1,false),
    reflections:atlas(gloss,Math.ceil(near/4),true)};
  if(far){
    textures.distantPigments=atlas(distant,far*2,true);
    textures.distantReflections=atlas(farGloss,Math.ceil(far/4),true);
  }
  return textures;
}

export async function terrainLayers({field,terrain,texture,resource,profile,signal}){
  const input=field?.survey?.layers;
  if(!input||signal?.aborted)return;
  const hd=input.v===2&&profile?.edition==='hd'&&profile.hd;
  if(!hd&&(input.v!==1||profile?.edition!=='historical'||profile.hd))return;
  const geometry=terrain.geometry,prior=terrain.material;
  const fans=input.horizon;
  if(geometry?.attributes?.position?.count!==193*193||!field.sky?.phases?.noon)return;
  const owned=[];
  function release(){for(const t of owned.splice(0))t.dispose()}
  try{
    const {materials,masks,lights}=input;
    if(!materials.length||materials.length>(fans?72:64)||masks.length!==3)return;
    const colors=fans?null:bytes(input.colors,193*193*3),normals=fans?null:bytes(input.normals,colors.length);
    if(fans&&(!Number.isInteger(fans.count)||fans.count<1||fans.count>65536))return;
    const cols=fans?256:192,rows=fans?Math.ceil(fans.count/cols):192;
    const used=fans?fans.count:rows*cols;
    const cellBytes=bytes(input.cells,cols*rows*8);
    for(let i=0;i<used*8;i+=8){
      if(!cellBytes[i]||cellBytes[i+4]<2||cellBytes[i+4]>(fans?13:9))return;
      for(let j=i;j<i+4;j++){
        const id=cellBytes[j];if(!id)break;
        if(id>materials.length)return;
        if(hd&&j>i&&(!(cellBytes[j+4]&3)||cellBytes[j+4]>15))return;
        if(!materials[id-1][1])cellBytes[j]|=128;
      }
    }
    let pigments,blend,reflections,distantPigments,distantReflections;
    if(hd){
      ({pigments,blend,reflections,distantPigments,distantReflections}=await packHD(input,resource,signal,profile.maxAnisotropy));
      owned.push(pigments,blend,reflections);
      if(distantPigments)owned.push(distantPigments,distantReflections);
      if(signal?.aborted){release();return;}
    }else{
      const load=id=>texture(id,priority.room);
      const [surface,transitions]=await Promise.all([
        Promise.all(materials.flatMap(([base,norm,spec])=>[base,norm||base,spec||base]).map(load)),
        Promise.all(masks.map(load))
      ]);
      if(signal?.aborted||surface.includes(null)||transitions.includes(null))return;
      pigments=stack(surface,true);
      owned.push(pigments);
      blend=stack(transitions,false);
      owned.push(blend);
    }
    const cells=new THREE.DataTexture(cellBytes,2*cols,rows,THREE.RGBAFormat);
    cells.needsUpdate=true;
    owned.push(cells);
    const uniforms={...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      pigments:{value:pigments},masks:{value:blend},cells:{value:cells},sunDir:{value:new THREE.Vector3()}};
    if(hd)Object.assign(uniforms,THREE.UniformsUtils.clone(THREE.UniformsLib.lights),{reflections:{value:reflections}});
    const keys=['ambientRamp','keyRamp','specRamp','fillRamp','bounceRamp','backRamp','tangentRamp'];
    for(const k of keys)uniforms[k]={value:new THREE.Vector3()};
    if(hd)uniforms.airSurvey={value:0};
    uniforms.bankFog={value:new THREE.Color()};
    function setLight(phase,sunPosition){
      const authored=lights[phase?.x];
      const values=(hd&&roriHDLights(authored,phase?.raw))||authored;
      if(!values || !Array.isArray(phase.fog) || phase.fog.length!==3 || !phase.fog.every(Number.isFinite))return false;
      if(hd)uniforms.airSurvey.value=surveyAir(field,profile,phase);
      uniforms.bankFog.value.setRGB(...phase.fog).convertLinearToSRGB();
      for(let i=0;i<keys.length;i++)uniforms[keys[i]].value.fromArray(values[i]);
      if(phase.keyDirection)uniforms.sunDir.value.fromArray(phase.keyDirection).normalize();
      else uniforms.sunDir.value.copy(sunPosition).normalize();
      return true;
    }
    if(!setLight(field.sky.phases.noon))throw Error('No terrain lighting');
    const defines=fans?{OFEN_FANS:1}:{};
    if(distantPigments){
      defines.OFEN_NEAR=fans.local;
      Object.assign(uniforms,{distantPigments:{value:distantPigments},distantReflections:{value:distantReflections}});
    }
    const mat=new THREE.ShaderMaterial({name:hd?'Rori HD layers':'Rori stock layers',fog:true,toneMapped:false,
      defines,lights:!!hd,uniforms,vertexShader:vertexShader(hd),fragmentShader:fragmentShader(hd)});
    owned.push(mat);
    const actual=fans?horizonGeometry(fans,bytes):null;
    if(actual){
      owned.push(actual);
      terrain.geometry=actual;
    }else{
      geometry.setAttribute('poleColor',new THREE.BufferAttribute(colors,3,true));
      geometry.setAttribute('poleNormal',new THREE.BufferAttribute(normals,3,true));
    }
    terrain.material=mat;
    function dispose(){
      if(actual&&terrain.geometry===actual)terrain.geometry=geometry;
      if(terrain.material===mat){
        terrain.material=prior;
        if(!actual){
          geometry.deleteAttribute('poleColor');
          geometry.deleteAttribute('poleNormal');
        }
      }
      release();
    }
    return {setLight,dispose};
  }catch{release();return;}
}

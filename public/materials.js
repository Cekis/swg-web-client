import { visualProfile } from './visual-profile.js';
import { decodeDDS, decodeDDSMipmaps, decodeDDSCube, foliageBC3, actorBC3, fixtureBC3 } from './dds.js';

// The verified HD mesh normal maps use all three RGB components in BGRA8 storage.
// Mask atlases, compressed normals and scalar heights need different decoding.
// A reduced authored chain must still be checked against its source
// dimensions. Keep that provenance private to textures made here.
const origins=new WeakMap();
const materialBlocks=new WeakMap();
export function isActorBC3(map){
  return materialBlocks.get(map)==='actor' && map.isCompressedTexture;
}
export function isFixtureBC3(map){
  return materialBlocks.get(map)==='fixture' && map.isCompressedTexture;
}
export function sourceSize(map) {
  return origins.get(map)??map?.image;
}

function imageData(bytes, remastered, normal, stockCard=false, limit) {
  const h=ArrayBuffer.isView(bytes)
    ? new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength) : new DataView(bytes);
  const u=i=>h.getUint32(i,true);
  // Rori landscape shaders use signed RGB even for their DXT3/5 normals.
  // Never infer this layout from compression alone for other material roles.
  const relief=normal==='terrain'&&remastered&&u(16)===1024&&u(12)===1024&&
    u(28)===11&&u(80)===4&&(u(84)===0x33545844||u(84)===0x35545844);
  // The tour's companions are square BC3. Retain the original 1K-to-1
  // chain, matching the HD normal resolution. Validate all levels first.
  if(normal==='cellORM'){
    const size=u(16);
    if(!remastered || ![1024,2048].includes(size) || u(12)!==size || u(28)!==1+Math.log2(size) ||
       u(4)!==124 || u(76)!==32 || !(u(80)&4) || u(84)!==0x35545844 || u(112)!==0)return;
    const levels=decodeDDSMipmaps(bytes,size===2048?1:0);
    return {image:levels[0],levels};
  }
  if(normal==='sectorPacked'){
    const width=u(16),height=u(12);
    const largest=Math.max(width,height);
    const sized=width===height ? [512,1024,2048].includes(width) : width===1024 && height===2048;
    if(!remastered || !sized ||
       u(4)!==124 || u(76)!==32 || !(u(80)&4) || u(84)!==0x35545844 ||
       u(28)!==1+Math.log2(largest) || u(112)!==0)return;
    const skip=Math.max(0,Math.log2(largest/(limit===512?512:1024)));
    const levels=decodeDDSMipmaps(bytes,skip);
    return {image:levels[0],levels,origin:Object.freeze({width,height,skip})};
  }
  const actorPacked=!remastered && normal==='actorCompressed';
  if(actorPacked && (u(80)!==4 || u(84)!==0x35545844))return;
  if(normal && normal!=='encoded' && !actorPacked && !relief && (u(80)!==65 || u(88)!==32 || u(92)!==0xff0000 || u(96)!==0xff00 ||
      u(100)!==0xff || u(104)!==0xff000000))return;
  // This additional normal sampler shares the decoded authored pyramid.
  // Keep the source size to check the paired MAIN even on a reduced tier.
  if(normal==='sectorNormal'){
    // Signed RGB, rectangular chains including the 128 x 256 wire.
    const width=u(16),height=u(12),largest=Math.max(width,height);
    // The fitted astromech body is a vertical 1024 x 2048 atlas.
    // Validate its whole chain and start one mip lower to keep the cap.
    const tall=width===1024 && height===2048;
    if(!remastered || Math.min(width,height)<128 || (largest>1024 && !tall) ||
        (width&(width-1)) || (height&(height-1)) || u(112)!==0 ||
        u(28)!==1+Math.log2(largest))return;
    const skip=Math.max(0,Math.log2(largest/(limit===512?512:1024)));
    const levels=decodeDDSMipmaps(bytes,skip);
    return {image:levels[0],levels,origin:Object.freeze({width,height,skip})};
  }
  if(normal==='propNormal'){
    const width=u(16),height=u(12);
    if(!remastered || width!==height || ![512,1024,2048].includes(width) ||
        u(28)!==1+Math.log2(width) || u(112)!==0)return;
    const skip=Math.max(0,Math.log2(width/(limit===512?512:1024)));
    const levels=decodeDDSMipmaps(bytes,skip);
    return {image:levels[0],levels,origin:Object.freeze({width,height,skip})};
  }
  // The Historical 128x256 DXT5 cattail cards declare eight levels
  // through 1x2. Native Texture::loadSurface stops there, before a
  // trailing 1x1 block. Keep general DDS size checks strict.
  if(stockCard && !remastered && h.byteLength===43856 && u(4)===124 && u(76)===32 &&
     u(16)===128 && u(12)===256 && u(28)===8 && u(80)===5 && u(84)===0x35545844){
    bytes=new Uint8Array(h.buffer,h.byteOffset,h.byteLength-16);
    const levels=decodeDDSMipmaps(bytes);
    return {image:levels[0],levels};
  }
  // Both clients should display the artist-authored lower levels. Skip
  // decoding intermediate levels if they would be discarded on upload.
  if(u(28)===1+Math.floor(Math.log2(Math.max(u(12),u(16))))){
    try {
      const width=u(16),height=u(12);
      let skip=0;
      if(remastered && (limit===512||limit===1024) &&
          !(width&(width-1)) && !(height&(height-1))){
        while((Math.max(width,height)>>skip)>limit)skip++;
      }
      const levels=decodeDDSMipmaps(bytes,skip);
      const origin=skip?Object.freeze({width,height,skip}):undefined;
      return {image:levels[0],levels,origin};
    } catch { /* Recover a valid top level if lower pitches are ambiguous. */ }
  }
  return {image:decodeDDS(bytes)};
}

// The HD mainswamp sheets retain a discontinuity across both repeating
// borders. Redistribute the endpoint difference between opposite texels
// with a smooth falloff. Paired integer offsets conserve each channel
// exactly, including alpha. Never touch archive bytes or shared samplers.
function tileCloud(levels){
  for(const {pixels,width:n} of levels){
    if(n<64)break;
    const edge=n/64;
    for(const stride of [4,n*4]){
      const step=stride===4?n*4:4;
      for(let start=0;start<n*step;start+=step){
        for(let c=0;c<4;c++){
          const a=start+c,b=a+(n-1)*stride;
          const half=(pixels[b]-pixels[a])*.5;
          if(Math.abs(half)<1)continue;
          for(let j=0;j<edge;j++){
            const t=j/edge;
            const shift=Math.round(half*(1-t*t*(3-2*t)));
            if(!shift)break;
            const l=a+j*stride,r=b-j*stride;
            const move=Math.max(-pixels[l],pixels[r]-255,Math.min(shift,255-pixels[l],pixels[r]));
            pixels[l]+=move;
            pixels[r]-=move;
          }
        }
      }
    }
  }
}

// One raw BC3 texel costs a quarter of decoded RGBA. Spend the savings
// on one more authored level for foliage in the two limited HD previews.
// Use the decoded route if the WebGL2 device cannot upload the raw format.
function foliageLimit(THREE,renderer,profile){
  if(!renderer||![512,1024].includes(profile.textureLimit)||
     !THREE.CompressedTexture||!THREE.RGBA_S3TC_DXT5_Format)return 0;
  try{
    const caps=renderer.capabilities;
    if(!caps.isWebGL2||!(caps.maxTextureSize>=1024))return 0;
    const gl=renderer.getContext(),name='WEBGL_compressed_texture_s3tc';
    if(gl.isContextLost()||!renderer.extensions.has(name))return 0;
    const format=renderer.extensions.get(name)?.COMPRESSED_RGBA_S3TC_DXT5_EXT;
    if(format!==0x83f3||!gl.getParameter(gl.COMPRESSED_TEXTURE_FORMATS)?.includes(format))return 0;
    return profile.textureLimit===1024 && caps.maxTextureSize>=2048?2048:1024;
  }catch{return 0;}
}

// Each viewport owns its cache. Mesh instances share textures until release.
// Identical asset IDs can occur in roles with incompatible transfer functions.
export function textureCache(THREE, resource, remastered, anisotropy, selected, previewRenderer) {
  const entries=new Map();
  const profile=remastered&&selected?.hd?selected:visualProfile(remastered?'hd':'historical');
  let closed=false;
  const limit=foliageLimit(THREE,previewRenderer,profile);
  async function read(key,rank,normal,scope,address,sheet) {
    const bytes=await resource(key,'texture',rank);
    if(closed)return null;
    let map;
    if(scope){
      try{
        const blocks=scope==='leaf' ? foliageBC3(bytes,limit)
          : (scope==='actor'?actorBC3:fixtureBC3)(bytes,profile.textureLimit);
        if(blocks){
          const {width,height}=blocks.levels[0];
          map=new THREE.CompressedTexture(blocks.levels,width,height,THREE.RGBA_S3TC_DXT5_Format);
          origins.set(map,blocks.origin);
          if(scope!=='leaf')materialBlocks.set(map,scope);
        }
      }catch{ /* The ordinary decoder still validates the texture below. */ }
    }
    if(!map){
      const raw=normal==='stockCard'||normal==='hdCard'||normal==='hdEncoded';
      const data=imageData(bytes,remastered,raw?'encoded':normal,normal==='stockCard',
        normal==='cellNormal'?undefined:profile.textureLimit);
      if(!data)return null;
      const {image,levels}=data;
      if(sheet && (data.origin?.width??image.width)===1024 && (data.origin?.height??image.height)===1024 &&
          levels?.length===1+Math.log2(image.width))tileCloud(levels);
      map=new THREE.DataTexture(image.pixels,image.width,image.height,THREE.RGBAFormat);
      if(data.origin)origins.set(map,data.origin);
      if(levels)map.mipmaps=levels.map(({pixels,width,height})=>({data:pixels,width,height}));
      map.generateMipmaps=!levels;
    }
    map.colorSpace=normal?THREE.NoColorSpace:THREE.SRGBColorSpace;
    map.wrapS=map.wrapT=normal==='stockCard'||normal==='hdCard'?THREE.ClampToEdgeWrapping:THREE.RepeatWrapping;
    if(address==='clampU'||address==='clampUV')map.wrapS=THREE.ClampToEdgeWrapping;
    if(address==='clampV'||address==='clampUV')map.wrapT=THREE.ClampToEdgeWrapping;
    map.minFilter=THREE.LinearMipmapLinearFilter;
    map.magFilter=THREE.LinearFilter;
    map.anisotropy=Math.max(1,Math.min(profile.maxAnisotropy,anisotropy||1));
    map.needsUpdate=true;
    return map;
  }
  function texture(key,rank,normal=false,role=false) {
    if(closed || !key)return null;
    // Original pixel programs take raw gamma-encoded colors. Their packed
    // actor data stays separate from both color samples and HD normals.
    const stock=normal==='actorCompressed'||normal==='actor'||normal==='encoded'||normal==='stockCard';
    if(normal && stock===remastered)return null;
    let scope;
    if(limit){
      if(normal==='hdCard')scope='leaf';
      else if(normal==='hdEncoded'){
        if(role===true)scope='leaf';
        else if(role==='actor'||role==='fixture')scope=role;
      }
    }
    // Addressing belongs to a sampler. Never change a cached repeat map
    // that another wall, armor piece or inventory item is already using.
    const address=role==='clampU'||role==='clampV'||role==='clampUV'?role:null;
    if(address && (!remastered || (normal!==false && normal!=='hdEncoded')))return null;
    const sheet=role==='cloudSheet';
    if(sheet && (!remastered || (normal!==false && normal!=='hdEncoded')))return null;
    const id=(sheet?'cloud:':'')+(address?address+':':'')+(scope && normal==='hdEncoded'?'hd:'+scope+':':stock||normal==='hdCard'||normal==='hdEncoded'||normal==='cellORM'||normal==='cellNormal'?normal+':':normal==='terrain'?'terrain:':normal?'normal:':'color:')+key;
    if(!entries.has(id))entries.set(id,read(key,rank,normal,scope,address,sheet).catch(()=>null));
    return entries.get(id);
  }
  async function readCube(key,rank){
    const bytes=await resource(key,'texture',rank);
    if(closed)return null;
    const faces=decodeDDSCube(bytes);
    // Three r180 uploads six DataTexture images at level zero. Cube mipmaps
    // begin at level one and carry six additional DataTextures per level.
    const images=level=>faces.map(face=>{
      const {pixels,width,height}=face[level];
      return new THREE.DataTexture(pixels,width,height,THREE.RGBAFormat);
    });
    const cube=new THREE.CubeTexture(images(0));
    cube.mipmaps=faces[0].slice(1).map((_,i)=>({image:images(i+1)}));
    cube.flipY=false;
    cube.colorSpace=THREE.SRGBColorSpace;
    cube.generateMipmaps=false;
    cube.minFilter=THREE.LinearMipmapLinearFilter;
    cube.magFilter=THREE.LinearFilter;
    cube.needsUpdate=true;
    return cube;
  }
  function cubeMap(key,rank){
    if(closed || !key)return null;
    const id='cube:'+key;
    if(!entries.has(id))entries.set(id,readCube(key,rank).catch(()=>null));
    return entries.get(id);
  }
  // A survey can cross dozens of doors in one viewport. Share the
  // additional samplers across visible cells, not the entire session.
  // The light rig identifies a residency, including same-index reentry.
  const props=new Map();
  function propTexture(key,rank,owner,bump=false,address=null){
    if(!remastered || !owner || closed || !key)return null;
    // Per-material clamp modes must never mutate another sampler.
    if(address && !(['clampU','clampV','clampUV'].includes(address) && !bump) &&
       !(address==='clampUV' && bump==='sector'))return null;
    const role=bump==='packed'?'sectorPacked':bump==='sector'?'sectorNormal':bump?'propNormal':'hdEncoded';
    const id=(address?address+':':'')+role+':'+key;
    let entry=props.get(id);
    if(!entry){
      const map=read(key,rank,role,null,address).catch(()=>null);
      props.set(id,entry={map,owners:new Set()});
    }
    entry.owners.add(owner);
    return entry.map;
  }
  function releaseProps(owner){
    for(const [id,entry] of props){
      if(owner && (!entry.owners.delete(owner) || entry.owners.size))continue;
      props.delete(id);
      entry.map.then(map=>map?.dispose());
    }
  }
  function dispose(){
    if(closed)return;
    releaseProps();
    closed=true;
    for(const value of entries.values())value.then(map=>map?.dispose());
    entries.clear();
  }
  // The original swamp material is the only historical preview shader
  // requesting a vector map and day/night environment. Do not enable the
  // optional normal or reflection path for general meshes to support it.
  function stockWaterMap(tag,key,rank){
    if(closed || !key || remastered)return null;
    if(tag==='waterBase')return texture(key,rank);
    if(tag==='waterDay'||tag==='waterNight')return cubeMap(key,rank);
    if(tag!=='waterDetail')return null;
    const id='stock-water:'+key;
    if(!entries.has(id))entries.set(id,read(key,rank,true).catch(()=>null));
    return entries.get(id);
  }
  function environment(key,rank){
    return remastered ? cubeMap(key,rank) : null;
  }
  function stockEnvironment(key,rank){
    return remastered ? null : cubeMap(key,rank);
  }
  // A regular request and a brush request can share a source ID but
  // need different MAIN sheets. Only key the prepared model by role
  // if the GPU and current preview support that distinction.
  const modelKey=(key,brush)=>limit&&brush===true?'hdBrush:'+key:key;
  return {texture,environment,stockEnvironment,stockWaterMap,modelKey,propTexture,releaseProps,dispose};
}

// A reflected basis needs matching winding. Only touch the private geometry
// after both the normal texture and the complete authored frame have arrived.
export function applyBasis(THREE,geo,part) {
  let packed;
  try { packed=Int8Array.from(atob(part.basis), ch=>ch.charCodeAt(0)); } catch { return false; }
  const count=geo.attributes.position.count;
  const size=part.prop?.terminal===false||part.cellProp?.terminal===false||part.fieldSurface?.bump===false||part.actor?.envmask||part.actor?.plain ? 3 : 7;
  if(!count || packed.length!==count*size)return false;
  const n=new Int8Array(count*3),t=size===7 && new Int8Array(count*4);
  for(let i=0;i<count;i++){
    const start=i*size;
    n.set(packed.subarray(start,start+3),i*3);
    if(t){
      if(Math.abs(packed[start+6])!==127)return false;
      t.set(packed.subarray(start+3,start+7),i*4);
    }else{
      const length=Math.hypot(n[i*3],n[i*3+1],n[i*3+2]);
      if(length<120 && !(part.fieldSurface?.zeroBranch && count===60 &&
           i>=45 && i<=48 && length===0))return false;
    }
  }
  geo.setAttribute('normal',new THREE.BufferAttribute(n,3,true));
  if(t)geo.setAttribute('tangent',new THREE.BufferAttribute(t,4,true));
  const index=geo.index.array;
  for(let i=0;i<index.length;i+=3){
    const tmp=index[i+1]; index[i+1]=index[i+2]; index[i+2]=tmp;
  }
  return true;
}

// Two-color clothing uses the diffuse alpha channel as its dye mask.
export function bindDye(THREE,material,part) {
  if(material.map && part.secondary!=null && !part.cutout){
    const order=part.mainFirst ? 'diffuse, secondary' : 'secondary, diffuse';
    material.onBeforeCompile=shader=>{
      shader.uniforms.secondary={value:new THREE.Color(part.secondary)};
      shader.fragmentShader='uniform vec3 secondary;\n'+shader.fragmentShader.replace(
        '#include <map_fragment>',
        '#include <map_fragment>\ndiffuseColor.rgb = sampledDiffuseColor.rgb * mix('+order+', sampledDiffuseColor.a);');
    };
    material.customProgramCacheKey=()=> part.mainFirst ? 'dual-color-main-first' : 'dual-color';
  }
}

// Only the bank terminal's a_specmap_bump effect uses MAIN.a for specular.
// The chest stores an environment weight there. It stays opaque.
export function propMaterial(THREE,part,map,normalMap,environment) {
  const {specular,power,terminal}=part.prop;
  const mat=new THREE.MeshPhongMaterial({map,side:THREE.DoubleSide,
    specular:new THREE.Color(...specular),shininess:power});
  if(terminal){
    mat.normalMap=normalMap;
    mat.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <lights_phong_fragment>',
        '#include <lights_phong_fragment>\nmaterial.specularStrength *= sampledDiffuseColor.a;');
    };
    mat.customProgramCacheKey=()=> 'bank-specular-mask';
  }else if(part.environment && map && environment?.isCubeTexture){
    mat.envMap=environment;
    mat.onBeforeCompile=chestReflection;
    mat.customProgramCacheKey=()=> 'chest-object-reflection-v1';
  }
  return mat;
}

// a_envmask_spec reflects a normalized object-space eye ray. Reverse the
// viewport's Z reflection once, sampling the native DDS face order directly.
// Three's built-in world-space lookup would also invert X for a loaded cube.
function chestReflection(shader){
  const varyings='varying vec3 chestToEye;\nvarying vec3 chestNormal;\n';
  shader.vertexShader=varyings+shader.vertexShader.replace('#include <project_vertex>',`
    #include <project_vertex>
    chestNormal = normal;
    chestToEye = normalize(inverse(mat3(modelViewMatrix)) * -mvPosition.xyz);`);
  shader.fragmentShader=varyings+shader.fragmentShader.replace('#include <envmap_fragment>',`
    #if defined( USE_MAP ) && defined( ENVMAP_TYPE_CUBE )
      vec3 ray = reflect(-normalize(chestToEye), normalize(chestNormal));
      vec3 reflected = textureCube(envMap, vec3(ray.xy, -ray.z)).rgb;
      vec3 lit = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
      outgoingLight = mix(lit, reflected, sampledDiffuseColor.a)
        + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;
    #endif`);
}

// SWTS uses a cyclic, fixed-duration switcher. Share the cached material
// across instances and update it from the existing render clock.
export function screenTracks(texture) {
  const tracks=new Map();
  let closed=false;
  // Some switchers drive a raw shader uniform, not a color-managed map.
  function add(material,{keys,seconds},rank,sheet){
    if(closed || tracks.has(material))return;
    const track={index:0,time:0,seconds,sheet,frames:[sheet ? sheet.value : material.map]};
    tracks.set(material,track);
    Promise.all(keys.map(key=>sheet ? texture(key,rank,'hdEncoded') : texture(key,rank))).then(frames=>{
      if(!closed && frames.every(Boolean))track.frames=frames;
    }).catch(()=>{}); // Keep the authored first frame on incomplete transfers.
  }
  function advance(dt){
    let changed=false;
    for(const [material,t]of tracks){
      if(t.frames.length<2)continue;
      t.time+=dt;
      const steps=Math.floor(t.time/t.seconds);
      if(!steps)continue;
      t.time-=steps*t.seconds;
      t.index=(t.index+steps)%t.frames.length;
      if(t.sheet)t.sheet.value=t.frames[t.index];
      else material.map=t.frames[t.index];
      changed=true;
    }
    return changed;
  }
  return {add,advance,dispose(){closed=true;tracks.clear();}};
}

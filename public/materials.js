import { visualProfile } from './visual-profile.js';
import { decodeDDS, decodeDDSMipmaps, decodeDDSCube } from './dds.js';

// The verified HD mesh normal maps use all three RGB components in BGRA8 storage.
// Mask atlases, compressed normals and scalar heights need different decoding.
function imageData(bytes, remastered, normal) {
  if (!(bytes instanceof ArrayBuffer) && !ArrayBuffer.isView(bytes)) return;
  const h=ArrayBuffer.isView(bytes)
    ? new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength) : new DataView(bytes);
  if (h.byteLength < 128) return;
  const u=i=>h.getUint32(i,true);
  const actorPacked=!remastered && normal==='actorCompressed';
  if(actorPacked && (u(80)!==4 || u(84)!==0x35545844))return;
  if(normal && normal!=='encoded' && !actorPacked && (u(80)!==65 || u(88)!==32 || u(92)!==0xff0000 || u(96)!==0xff00 ||
      u(100)!==0xff || u(104)!==0xff000000))return;
  // Both clients should display the artist-authored lower levels.
  if(u(28)===1+Math.floor(Math.log2(Math.max(u(12),u(16))))){
    try {
      const levels=decodeDDSMipmaps(bytes);
      return {image:levels[0],levels};
    } catch { /* Recover a valid top level if lower pitches are ambiguous. */ }
  }
  return {image:decodeDDS(bytes)};
}

// Each viewport owns its cache. Mesh instances share textures until release.
// Identical asset IDs can occur in roles with incompatible transfer functions.
export function textureCache(THREE, resource, remastered, anisotropy, selected) {
  const entries=new Map();
  const profile=remastered&&selected?.hd?selected:visualProfile(remastered?'hd':'historical');
  // WebGLRenderer.dispose clears Three's texture properties immediately.
  // Own each resolved texture until this viewport
  // exits. A deferred dispose after renderer teardown cannot delete its GL handle.
  const resident=new Set();
  let closed=false;
  async function read(key,rank,normal,address) {
    const bytes=await resource(key,'texture',rank);
    if(closed)return null;
    const data=imageData(bytes,remastered,normal==='hdEncoded'?'encoded':normal);
    if(!data)return null;
    const {image,levels}=data;
    const map=new THREE.DataTexture(image.pixels,image.width,image.height,THREE.RGBAFormat);
    if(levels)map.mipmaps=levels.map(({pixels,width,height})=>({data:pixels,width,height}));
    map.generateMipmaps=!levels;
    map.colorSpace=normal?THREE.NoColorSpace:THREE.SRGBColorSpace;
    map.wrapS=map.wrapT=THREE.RepeatWrapping;
    if(address==='clampU'||address==='clampUV')map.wrapS=THREE.ClampToEdgeWrapping;
    if(address==='clampV'||address==='clampUV')map.wrapT=THREE.ClampToEdgeWrapping;
    map.minFilter=THREE.LinearMipmapLinearFilter;
    map.magFilter=THREE.LinearFilter;
    map.anisotropy=Math.max(1,Math.min(profile.maxAnisotropy,anisotropy||1));
    map.needsUpdate=true;
    resident.add(map);
    return map;
  }
  function cached(id,load){
    let promise=entries.get(id);
    if(!promise){
      promise=load().catch(()=>{
        if(entries.get(id)===promise)entries.delete(id);
        return null;
      });
      entries.set(id,promise);
    }
    return promise;
  }
  function texture(key,rank,normal=false,role=false) {
    if(closed || !key)return null;
    // Original pixel programs take raw gamma-encoded colors. Their packed
    // actor data stays separate from both color samples and HD normals.
    const stock=normal==='actorCompressed'||normal==='actor'||normal==='encoded';
    if(normal && stock===remastered)return null;
    // Addressing belongs to a sampler. Never change a cached repeat map
    // that another wall, armor piece or inventory item is already using.
    const address=role==='clampU'||role==='clampV'||role==='clampUV'?role:null;
    if(address && (!remastered || (normal!==false && normal!=='hdEncoded')))return null;
    const id=(address?address+':':'')+(stock||normal==='hdEncoded'?normal+':':normal?'normal:':'color:')+key;
    return cached(id,()=>read(key,rank,normal,address));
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
    resident.add(cube);
    return cube;
  }
  function cubeMap(key,rank){
    if(closed || !key)return null;
    const id='cube:'+key;
    return cached(id,()=>readCube(key,rank));
  }
  function dispose(){
    if(closed)return;
    closed=true;
    entries.clear();
    for(const map of resident)map.dispose();
    resident.clear();
  }
  function environment(key,rank){
    return remastered ? cubeMap(key,rank) : null;
  }
  function stockEnvironment(key,rank){
    return remastered ? null : cubeMap(key,rank);
  }
  return {texture,environment,stockEnvironment,dispose};
}

// A reflected basis needs matching winding. Only touch the private geometry
// after both the normal texture and the complete authored frame have arrived.
export function applyBasis(THREE,geo,part) {
  if(!part || typeof part.basis!=='string' || !geo?.attributes?.position || !geo.index?.array || geo.index.array.length%3)return false;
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
  if(!THREE||!part?.prop)return null;
  const {specular,power,terminal}=part.prop;
  if(!Array.isArray(specular)||specular.length<3||!specular.slice(0,3).every(Number.isFinite)||!Number.isFinite(power))return null;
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
    vec3 chestEye = inverse(mat3(modelViewMatrix)) * -mvPosition.xyz;
    chestToEye = chestEye * inversesqrt(max(dot(chestEye, chestEye), 1.e-10));`);
  shader.fragmentShader=varyings+shader.fragmentShader.replace('#include <envmap_fragment>',`
    #if defined( USE_MAP ) && defined( ENVMAP_TYPE_CUBE )
      vec3 ray = reflect(-chestToEye * inversesqrt(max(dot(chestToEye, chestToEye), 1.e-10)), chestNormal * inversesqrt(max(dot(chestNormal, chestNormal), 1.e-10)));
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
  const onDispose=e=>{if(e?.target)tracks.delete(e.target);};
  function remove(material){
    if(!material || !tracks.delete(material))return false;
    material.removeEventListener?.('dispose',onDispose);
    return true;
  }
  function removeGroup(root){
    root?.traverse?.(node=>{
      const mat=node?.material;
      if(Array.isArray(mat))for(const m of mat)remove(m);
      else remove(mat);
    });
  }
  // Some switchers drive a raw shader uniform, not a color-managed map.
  function add(material,spec,rank,sheet,role='hdEncoded'){
    if(closed || !material || !spec || typeof spec!=='object' || tracks.has(material))return;
    const {keys,seconds}=spec;
    if(!Array.isArray(keys) || !keys.length || !Number.isFinite(seconds) || seconds<=0)return;
    const track={index:0,time:0,seconds,sheet,frames:[sheet ? sheet.value : material.map]};
    tracks.set(material,track);
    material.addEventListener?.('dispose',onDispose,{once:true});
    Promise.all(keys.map(key=>sheet ? texture(key,rank,role) : texture(key,rank))).then(frames=>{
      if(!closed && tracks.get(material)===track && frames.every(Boolean))track.frames=frames;
    }).catch(()=>{}); // Keep the authored first frame on incomplete transfers.
  }
  function advance(dt){
    if(!Number.isFinite(dt) || dt<=0)return false;
    let changed=false;
    for(const [material,t]of tracks){
      if(t.frames.length<2)continue;
      const nextTime=t.time+dt;
      if(!Number.isFinite(nextTime))continue;
      const steps=Math.floor(nextTime/t.seconds);
      if(!Number.isSafeInteger(steps) || steps<=0){
        if(!steps)t.time=nextTime;
        continue;
      }
      t.time=Math.max(0,nextTime-steps*t.seconds);
      t.index=(t.index+steps)%t.frames.length;
      if(t.sheet)t.sheet.value=t.frames[t.index];
      else material.map=t.frames[t.index];
      changed=true;
    }
    return changed;
  }
  return {add,remove,removeGroup,advance,dispose(){
    closed=true;
    for(const material of tracks.keys())material.removeEventListener?.('dispose',onDispose);
    tracks.clear();
  }};
}

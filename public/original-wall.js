import {cellUniformData} from './cell-lights.js';
import {applyBasis} from './materials.js';

// Prelit architecture. Original color textures are filtered in encoded space.
// The final transfer keeps the renderer's canvas output convention.
const vertexShader=`
  varying vec3 prelit;
  varying vec2 tc;
  varying float visibility;
  uniform float wallFogDensity;
  #ifdef DETA
    attribute vec2 secondaryUV;
    varying vec2 tcDetail;
  #endif
  void main(){
    prelit=color.rgb;
    tc=uv;
    #ifdef DETA
      tcDetail=secondaryUV;
    #endif
    vec4 view=modelViewMatrix*vec4(position,1.);
    visibility=exp(-dot(view.xyz,view.xyz)*wallFogDensity*wallFogDensity);
    gl_Position=projectionMatrix*view;
  }
`;
const fragmentShader=`
  varying vec3 prelit;
  varying vec2 tc;
  varying float visibility;
  uniform vec3 wallFogColor;
  uniform sampler2D wallTexture;
  #ifdef DETA
    varying vec2 tcDetail;
    uniform sampler2D detailTexture;
  #endif
  #ifdef CUT
    uniform float wallThreshold;
  #endif
  void main(){
    vec4 pixel=texture2D(wallTexture,tc);
    vec3 value=prelit*pixel.rgb;
    float alpha=1.;
    #ifdef DETA
      value*=texture2D(detailTexture,tcDetail).rgb;
    #endif
    #ifdef EMISSION
      value=mix(value,pixel.rgb,pixel.a);
    #endif
    #ifdef CUT
      if(pixel.a<=wallThreshold)discard;
      alpha=pixel.a;
    #endif
    gl_FragColor=sRGBTransferEOTF(vec4(mix(wallFogColor,value,visibility),alpha));
    #include <colorspace_fragment>
  }
`;

// HD preview only. Mesh coordinates, recorded lights and the compact TBN
// have already undergone the same Z reflection. Keep the vertex bake as
// the reference irradiance, including its local shadows. Compare the cell
// lights at the perturbed and flat normals instead of adding them twice.
const cellVertex=vertexShader.replace('void main(){',`
  #ifndef USE_TANGENT
    attribute vec4 tangent;
  #endif
  varying vec3 pointLocal, surfaceN;
  varying vec4 surfaceT;
  void main(){
    pointLocal=position;
    surfaceN=normal;
    surfaceT=tangent;`);
const cellFragment=fragmentShader.replace('void main(){',`
  uniform sampler2D reliefMap;
  #ifdef CELL_ORM
    uniform sampler2D cellORM;
  #endif
  uniform vec3 cellAmbient, cellDir[3], cellEnergy[3], cellPos[2], cellPoint[2];
  varying vec3 pointLocal, surfaceN;
  varying vec4 surfaceT;
  vec3 safeUnit(vec3 v){ return v*inversesqrt(max(dot(v,v),1.e-10)); }
  vec3 cellResponse(){
    vec3 g=safeUnit(surfaceN);
    vec3 t=safeUnit(surfaceT.xyz-g*dot(g,surfaceT.xyz));
    vec3 b=cross(g,t)*sign(surfaceT.w);
    vec3 n=safeUnit(mat3(t,b,g)*(texture2D(reliefMap,tc).xyz*2.-1.));
    vec3 reference=cellAmbient;
    vec3 lit=cellAmbient;
    for(int i=0;i<3;i++){
      reference+=cellEnergy[i]*max(dot(g,cellDir[i]),0.);
      lit+=cellEnergy[i]*max(dot(n,cellDir[i]),0.);
    }
    for(int i=0;i<2;i++){
      vec3 v=cellPos[i]-pointLocal;
      float d2=max(dot(v,v),1.e-5);
      vec3 l=v*inversesqrt(d2);
      vec3 e=cellPoint[i]/d2;
      reference+=e*max(dot(g,l),0.);
      lit+=e*max(dot(n,l),0.);
    }
    vec3 modulation=(lit-reference)/max(lit+reference,vec3(.0001));
    vec3 occlusion=vec3(1.);
    #ifdef CELL_ORM
      // These opaque prelit effects have no specular lobe. Use the
      // Oren-Nayar diffuse A term only on relief and AO on ambient only.
      vec2 masks=texture2D(cellORM,tc).rg;
      float variance=masks.g*masks.g;
      modulation*=1.-.5*variance/(variance+.33);
      occlusion-=(1.-masks.r)*cellAmbient/max(reference,vec3(.0001));
    #endif
    return occlusion*(1.+clamp(modulation,vec3(-.32),vec3(.32)));
  }
  void main(){`).replace('gl_FragColor=', 'value*=cellResponse(); gl_FragColor=');

function cellUniforms(THREE,room){
  const data=cellUniformData(room?.lights);
  if(!data || data.parallel.length!==3 || ![1,2].includes(data.point.length) ||
    data.point.some(({attenuation:[a,b,c]})=>a!==0 || b!==0 || c!==1))return;
  const vector=v=>new THREE.Vector3(...v);
  const list=(items,key)=>({value:items.map(light=>vector(light[key]))});
  if(data.point.length===1)data.point.push({position:[0,0,0],diffuse:[0,0,0]});
  return {
    cellAmbient:{value:vector(data.ambient)},
    cellDir:list(data.parallel,'direction'),cellEnergy:list(data.parallel,'diffuse'),
    cellPos:list(data.point,'position'),cellPoint:list(data.point,'diffuse')
  };
}

export function createOriginalWalls(THREE,cell){
  let lights;
  const wallFogColor={value:new THREE.Vector3()},wallFogDensity={value:0};
  function set(room){
    if(cell)lights=room?.index===cell ? cellUniforms(THREE,room) : undefined;
    const fog=room?.fog;
    if(fog?.enabled && Number.isFinite(fog.density) && fog.density>0 && fog.color?.length===3 && fog.color.every(Number.isFinite)){
      wallFogColor.value.fromArray(fog.color);
      wallFogDensity.value=fog.density;
    }else{
      wallFogColor.value.set(0,0,0);
      wallFogDensity.value=0;
    }
  }
  function material(wall,geo,map,detail,relief){
    if(!wall || !map?.isTexture || map.colorSpace!==THREE.NoColorSpace || !geo.index ||
       !geo.hasAttribute('color') || !geo.hasAttribute('uv'))return;
    const blend=wall.kind==='alpha';
    const defines={},uniforms={wallFogColor,wallFogDensity,wallTexture:{value:map}};
    if(wall.kind==='detail'){
      if(!detail?.isTexture || detail.colorSpace!==THREE.NoColorSpace || !wall.uv)return;
      let values;
      try{values=new Float32Array(Uint8Array.from(atob(wall.uv),c=>c.charCodeAt(0)).buffer);}catch{return;}
      if(values.length!==geo.attributes.position.count*2 || !values.every(Number.isFinite))return;
      geo.setAttribute('secondaryUV',new THREE.BufferAttribute(values,2));
      uniforms.detailTexture={value:detail};
      defines.DETA=1;
    }else if(wall.kind==='lamp')defines.EMISSION=1;
    else if(blend){
      if(!Number.isInteger(wall.threshold) || wall.threshold<0 || wall.threshold>255)return;
      uniforms.wallThreshold={value:wall.threshold/255};
      defines.CUT=1;
    }else if(wall.kind!=='simple')return;
    // The client reflected Z while decoding vertices. Restore front-face
    // winding once on the private geometry, before it is shared by instances.
    if(relief && lights && wall.cell===cell && !blend && !defines.EMISSION &&
       applyBasis(THREE,geo,relief.part)){
      // applyBasis also restored winding. Do not invert the mesh twice.
      Object.assign(uniforms,lights,{reliefMap:{value:relief.normal}});
      if(relief.orm){
        defines.CELL_ORM=1;
        uniforms.cellORM={value:relief.orm};
      }
      return new THREE.ShaderMaterial({name:'HD cell '+cell+' '+wall.kind,defines,uniforms,
        vertexShader:cellVertex,fragmentShader:cellFragment,
        vertexColors:true,side:THREE.FrontSide,depthWrite:true,toneMapped:false});
    }
    const indices=geo.index.array;
    for(let i=0;i<indices.length;i+=3){
      const j=indices[i+1];indices[i+1]=indices[i+2];indices[i+2]=j;
    }
    return new THREE.ShaderMaterial({name:'Original prelit '+wall.kind,defines,uniforms,vertexShader,fragmentShader,
      vertexColors:true,side:THREE.FrontSide,transparent:blend,depthWrite:!blend,toneMapped:false});
  }
  async function relief(part,texture,rank){
    if(!lights || !cell || part?.wall?.cell!==cell || !part.normal || !part.basis ||
       part.blend || part.cutout || part.light || part.skin || part.foliage ||
       !['detail','simple'].includes(part.wall.kind))return;
    const {orm,detail}=part.wall;
    const keys=[part.texture,part.normal,...(detail?[detail]:[])];
    const valid=k=>typeof k==='string' && /^[a-f0-9]{24}$/.test(k);
    if(!keys.every(valid) || new Set(keys).size!==keys.length)return;
    const raw=t=>t?.isTexture && t.colorSpace===THREE.NoColorSpace;
    let normal;
    try{normal=await texture(part.normal,rank,true);}catch{return;}
    if(!raw(normal) || normal.image?.width!==1024 || ![512,1024].includes(normal.image.height))return;
    const result={part,normal};
    if(valid(orm) && !keys.includes(orm) && normal.image.height===1024){
      try{
        const map=await texture(orm,rank,'cellORM');
        if(raw(map) && !map.generateMipmaps && map.mipmaps?.length===11 &&
           map.mipmaps.every((m,i)=>m.width===(1024>>i) && m.height===m.width &&
             m.data?.byteLength===m.width*m.height*4))result.orm=map;
      }catch{ /* Keep the normal if only the companion failed. */ }
    }
    return result;
  }
  return {set,material,relief};
}

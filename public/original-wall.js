import {cellUniformData} from './cell-lights.js';
import {applyBasis,isRoomORM,isReducedRoomMap} from './materials.js';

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
    #ifdef FULL_EMISSION
      value=pixel.rgb;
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
// COLOR0 encodes the multiplier used by the original opaque pixel
// programs. Preserve its native working space under detail and relief.
// Keep the separate HD alpha path and original programs unchanged.
const bakedFragment=fragmentShader.replace('vec3 value=prelit*pixel.rgb;',`
    #ifdef AK_AUTHORED_BAKE
      vec3 value=prelit*pixel.rgb;
    #else
      vec3 albedo=sRGBTransferEOTF(vec4(pixel.rgb,1.)).rgb;
      vec3 value=sRGBTransferOETF(vec4(albedo*prelit,1.)).rgb;
    #endif
  `);
const floorCode=`
  #ifdef CELL_FLOOR
    uniform sampler2D floorVisibility;
    uniform vec4 floorRect;
    uniform float floorY,floorSpan;
    float contact(vec3 point,float up){
      if(up<.65 || point.y<floorY-.085 || point.y>floorY+floorSpan+.085)return 1.;
      vec2 at=(point.xz-floorRect.xy)*floorRect.zw;
      if(any(lessThanEqual(at,vec2(0.))) || any(greaterThanEqual(at,vec2(1.))))return 1.;
      vec4 field=texture2D(floorVisibility,at);
      if(field.r<=0. || field.a<.6)return 1.;
      // Packed elevation is zero in the original single-channel maps.
      // Mip filters average height and validity together at the boundary.
      float h=floorY+floorSpan*dot(field.gb,vec2(256.,1.))/(257.*field.a);
      float blocked=field.r*(1.-smoothstep(.02,.085,abs(point.y-h)));
      return pow(max(.13,1.-blocked),.455);
    }
  #endif
`;
const gradeVertex=vertexShader.replace('void main(){',`
  varying vec3 gradePoint;
  void main(){
    gradePoint=position;`);
const gradeFragment=floorCode+bakedFragment.replace('void main(){',`
  varying vec3 gradePoint;
  void main(){`).replace('gl_FragColor=',`
    vec3 plane=cross(dFdx(gradePoint),dFdy(gradePoint));
    value*=contact(gradePoint,plane.y*inversesqrt(max(1.e-20,dot(plane,plane))));
    gl_FragColor=`);
const cellFragment=floorCode+bakedFragment.replace('void main(){',`
  uniform sampler2D reliefMap;
  #ifdef CELL_ORM
    uniform sampler2D cellORM;
  #endif
  uniform vec3 cellAmbient, cellDir[3], cellEnergy[3];
  #ifdef CELL_ATTENUATION
    uniform vec3 cellPos[3], cellPoint[3], cellFalloff[3];
  #else
    uniform vec3 cellPos[2], cellPoint[2];
  #endif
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
    #ifdef CELL_ATTENUATION
    for(int i=0;i<3;i++){
    #else
    for(int i=0;i<2;i++){
    #endif
      vec3 v=cellPos[i]-pointLocal;
      float d2=max(dot(v,v),1.e-5);
      vec3 l=v*inversesqrt(d2);
      #ifdef CELL_ATTENUATION
        float denominator=dot(cellFalloff[i],vec3(1.,sqrt(d2),d2));
        vec3 e=cellPoint[i]/max(denominator,1.e-5);
      #else
        vec3 e=cellPoint[i]/d2;
      #endif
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
    #ifdef CELL_FLOOR
      occlusion*=contact(pointLocal,g.y);
    #endif
    return occlusion*(1.+clamp(modulation,vec3(-.32),vec3(.32)));
  }
  void main(){`).replace('gl_FragColor=', 'value*=cellResponse(); gl_FragColor=');

function cellUniforms(THREE,room){
  const data=cellUniformData(room?.lights);
  if(!data || data.parallel.length!==3 || data.point.length>3 ||
    data.point.some(({attenuation:[a,b,c]})=>a!==0 || !((b===0 && c===1) || (b===1 && c===0))))return;
  const mixed=data.point.length===3 || data.point.some(p=>p.attenuation[1]!==0);
  const vector=v=>new THREE.Vector3(...v);
  const list=(items,key)=>({value:items.map(light=>vector(light[key]))});
  while(data.point.length<(mixed?3:2))data.point.push({position:[0,0,0],diffuse:[0,0,0],attenuation:[0,0,1]});
  return {
    cellAmbient:{value:vector(data.ambient)},
    cellDir:list(data.parallel,'direction'),cellEnergy:list(data.parallel,'diffuse'),
    cellPos:list(data.point,'position'),cellPoint:list(data.point,'diffuse'),
    ...(mixed && {cellFalloff:list(data.point,'attenuation')})
  };
}

// c_alpha_envmask / c_alpha_envmask_specmap. These stationary room
// shells use building coordinates. Generate the reflected ray per vertex
// and undo the browser's Z reflection only for the cube lookup.
const paneVertex=vertexShader.replace('void main(){',`
  varying vec3 paneRay;
  #ifdef PANE_SPEC
    uniform vec3 paneSun, paneSunEnergy, panePos, panePointEnergy;
    varying vec3 paneGloss;
  #endif
  vec3 paneUnit(vec3 x){return x*inversesqrt(max(dot(x,x),1.e-10));}
  void main(){
    vec3 n=paneUnit(normal);
    vec3 v=paneUnit(cameraPosition-position);
    paneRay=reflect(-v,n)*vec3(1.,1.,-1.);
    #ifdef PANE_SPEC
      // Patch 23 diffuse_specular.inc writes dp3 over the parallel
      // LIT result. Only the attenuated point retains the MATL power.
      vec3 delta=panePos-position;
      vec3 l=paneUnit(delta);
      float point=dot(n,l)>0.?pow(max(dot(n,paneUnit(l+v)),0.),35.)/max(dot(delta,delta),1.e-6):0.;
      paneGloss=clamp(paneSunEnergy*dot(n,paneSun)+panePointEnergy*point,0.,1.);
    #endif`);
const paneFragment=`
  uniform sampler2D wallTexture;
  uniform samplerCube paneEnvironment;
  uniform vec3 wallFogColor;
  varying vec3 prelit,paneRay;
  varying vec2 tc;
  varying float visibility;
  #ifdef PANE_SPEC
    varying vec3 paneGloss;
  #endif
  void main(){
    vec4 paint=texture2D(wallTexture,tc);
    float opacity=min(1.,2.*paint.a);
    if(opacity<=1./255.)discard;
    vec3 env=sRGBTransferOETF(textureCube(paneEnvironment,paneRay)).rgb;
    vec3 value=mix(paint.rgb*prelit,env,paint.a);
    #ifdef PANE_SPEC
      value+=paint.a*paneGloss;
    #endif
    gl_FragColor=sRGBTransferEOTF(vec4(mix(wallFogColor,clamp(value,0.,1.),visibility),opacity));
    #include <colorspace_fragment>
  }
`;

export function createOriginalWalls(THREE,cell,contacts=false){
  const floor=contacts && {
    floorVisibility:{value:null}, floorRect:{value:new THREE.Vector4(0,0,0,0)}, floorY:{value:0},floorSpan:{value:0}
  };
  function setFloor(data){
    if(!floor)return;
    floor.floorVisibility.value?.dispose();
    floor.floorVisibility.value=data?.map??null;
    if(data){
      floor.floorRect.value.copy(data.rect);
      floor.floorY.value=data.y;
      floor.floorSpan.value=data.range||0;
    }else floor.floorRect.value.set(0,0,0,0);
  }
  let lights,paneRoom;
  const wallFogColor={value:new THREE.Vector3()},wallFogDensity={value:0};
  // A room can contain several shell material groups. Exclude ceilings,
  // purely vertical surfaces and raised trim from the receiver program.
  // Scan each indexed group once on load, only within the walk height.
  let walk,low=Infinity,high=-Infinity;
  function receives(geo,prelit){
    if(!floor || low>high)return false;
    const pos=geo.attributes.position,idx=geo.index.array,n=geo.attributes.normal;
    for(let i=0;i<idx.length;i+=3){
      const a=idx[i],b=idx[i+1],c=idx[i+2];
      const y=pos.getY(a),s=pos.getY(b),t=pos.getY(c);
      if(Math.max(y,s,t)<low || Math.min(y,s,t)>high)continue;
      if(!prelit){
        // Relief uses interpolated vertex normals. Opposing slopes can
        // interpolate upward even when no corner meets the cutoff.
        if(!n || Math.max(n.getY(a),n.getY(b),n.getY(c))>0)return true;
        continue;
      }
      const u=pos.getX(b)-pos.getX(a),v=pos.getZ(b)-pos.getZ(a);
      const w=pos.getX(c)-pos.getX(a),z=pos.getZ(c)-pos.getZ(a);
      const ny=v*w-u*z;
      if(ny<=0)continue;
      const nx=(s-y)*z-v*(t-y),nz=u*(t-y)-(s-y)*w;
      if(ny*ny>=.42*(nx*nx+ny*ny+nz*nz))return true;
    }
    return false;
  }
  function set(room){
    const band=room?.floorBand;
    const support=room?.triangles??band;
    if(floor && support!==walk){
      walk=support;
      low=Infinity;high=-Infinity;
      if(!room?.triangles && room?.index===cell && Array.isArray(band) &&
         band.length===2 && band.every(Number.isFinite) && band[0]<=band[1]){
        low=band[0]-.086;
        high=band[1]+.086;
      }
      if(room?.props?.length && room.triangles)for(const tri of room.triangles){
        low=Math.min(low,tri[1]-.086,tri[4]-.086,tri[7]-.086);
        high=Math.max(high,tri[1]+.086,tri[4]+.086,tri[7]+.086);
      }
    }
    if(cell===10 || cell===42)paneRoom=room?.index===cell && room.environment ? room : undefined;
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
    }else if(wall.kind==='bulb'){
      if(!wall.baked || !cell || wall.cell!==cell)return;
      defines.FULL_EMISSION=1;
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
      if(wall.kind==='simple' || wall.kind==='detail')defines.AK_AUTHORED_BAKE=1;
      // applyBasis also restored winding. Do not invert the mesh twice.
      Object.assign(uniforms,lights,{reliefMap:{value:relief.normal}});
      if(receives(geo,false)){
        Object.assign(uniforms,floor);
        defines.CELL_FLOOR=1;
      }
      if(lights.cellFalloff)defines.CELL_ATTENUATION=1;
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
    // C-only rooms have a real bake but no normal map. Keep their
    // diffuse transfer consistent with HD relief, without inventing TBN.
    const baked=wall.baked && cell && wall.cell===cell && !defines.FULL_EMISSION && !defines.EMISSION;
    if(baked && (wall.kind==='simple' || wall.kind==='detail'))defines.AK_AUTHORED_BAKE=1;
    const grade=baked && !blend && !defines.CUT && receives(geo,true);
    if(grade){
      Object.assign(uniforms,floor);
      defines.CELL_FLOOR=1;
    }
    return new THREE.ShaderMaterial({name:(baked?'HD prelit ':'Original prelit ')+wall.kind,
      defines,uniforms,vertexShader:grade?gradeVertex:vertexShader,
      fragmentShader:grade?gradeFragment:baked?bakedFragment:fragmentShader,
      vertexColors:true,side:THREE.FrontSide,transparent:blend,depthWrite:!blend,toneMapped:false});
  }
  async function pane(part,geo,texture,environment,rank){
    const wall=part?.wall, room=paneRoom;
    if(!room || !lights || !lights.cellFalloff || wall?.kind!=='pane' || wall.cell!==cell ||
       wall.water!==(cell===10) || !part.cutout || part.punchout || part.blend || part.light ||
       part.skin || part.normal || !geo.index || !geo.hasAttribute('color') || !geo.hasAttribute('uv'))return;
    const uniforms={wallFogColor,wallFogDensity};
    if(wall.water){
      // CellObject duplicates the authored specular lights with black
      // diffuse for prelit shaders. The bake already includes diffuse.
      const data=cellUniformData(room.lights);
      const sun=data?.parallel[0], point=data?.point[0];
      if(!sun || !point || point.attenuation.join()!=='0,0,1')return;
      const vector=v=>({value:new THREE.Vector3(...v)});
      Object.assign(uniforms,{paneSun:vector(sun.direction),paneSunEnergy:vector(sun.specular),
        panePos:vector(point.position),panePointEnergy:vector(point.specular)});
    }
    let map,cube;
    try{[map,cube]=await Promise.all([texture(part.texture,rank,'hdEncoded'),environment(room.environment,rank)]);}
    catch{return;}
    if(paneRoom?.environment!==room.environment || !map?.isTexture || map.colorSpace!==THREE.NoColorSpace ||
       !cube?.isCubeTexture || cube.colorSpace!==THREE.SRGBColorSpace ||
       !applyBasis(THREE,geo,{basis:wall.basis,cellProp:{terminal:false}}))return;
    uniforms.wallTexture={value:map};
    uniforms.paneEnvironment={value:cube};
    return new THREE.ShaderMaterial({name:'HD cell '+cell+' pane',defines:wall.water?{PANE_SPEC:1}:{},
      uniforms,vertexShader:paneVertex,fragmentShader:paneFragment,vertexColors:true,side:THREE.FrontSide,
      transparent:true,depthWrite:false,toneMapped:false});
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
    const reduced=isReducedRoomMap(normal,'cellNormal'), size=reduced?512:1024;
    if(!raw(normal) || normal.image?.width!==size || ![size/2,size].includes(normal.image.height))return;
    const result={part,normal};
    if(valid(orm) && !keys.includes(orm) && normal.image.height===size){
      try{
        const map=await texture(orm,rank,'cellORM');
        const packed=isRoomORM(map,THREE);
        if(raw(map) && reduced===isReducedRoomMap(map,'cellORM') &&
           !map.generateMipmaps && map.mipmaps?.length===(reduced?10:11) &&
           (!map.isCompressedTexture || packed) &&
           map.mipmaps.every((m,i)=>m.width===(size>>i) && m.height===m.width &&
             m.data?.byteLength===(packed?16*Math.ceil(m.width/4)**2:m.width*m.height*4)))result.orm=map;
      }catch{ /* Keep the normal if only the companion failed. */ }
    }
    return result;
  }
  return {set,material,pane,relief,setFloor};
}

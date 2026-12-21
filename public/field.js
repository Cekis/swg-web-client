import {pilotShadow} from './hd-shadow.js';
import {terrainLayers} from './terrain-layers.js';
import {dragonflyStand} from './dragonfly.js';
import {brushStand} from './brush.js';
import {buildRadial} from './rori-radial.js';
// Rori is an opt-in offline location. The regular station and connected worlds
// do not create any of these resources or change their render settings.
import * as THREE from './three.module.js';
import {treeBands,treeLevel,loadedLevel} from './lod.js';
import {grove,heightfield,randomSeries,treeTrail} from './land.js';
import {createRoriSky} from './rori-sky.js';
import {priority} from './visual-loader.js';
import {river,wetCells} from './river.js';
import {stockWater} from './stock-water.js';

function groundGeometry(surface,surveyed=false){
  const {size,step,half,at}=surface;
  const p=[],uv=[],weights=[],indices=[];
  const clamp=THREE.MathUtils.clamp;
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const x=i*step-half,z=j*step-half,y=at(i,j);
    p.push(x,y,-z);
    if(surveyed){
      // Native terrain tiles span four metres. V decreases toward SWG +Z.
      // Willow's centre at 6328,6422 adds half a repeat to the V phase.
      uv.push(.25*x,.5-.25*z);
      const soil=surface.family(x,z);
      weights.push(soil==='harddirt'?1:0,soil==='mud'?1:0,soil==='rock'?1:0);
    }else{
      uv.push(x/6,z/6);
      const gx=(at(Math.min(size-1,i+1),j)-at(Math.max(0,i-1),j))/(2*step);
      const gz=(at(i,Math.min(size-1,j+1))-at(i,Math.max(0,j-1)))/(2*step);
      const damp=clamp(1.3-(y-surface.water)*2,0,1);
      const slope=clamp((Math.hypot(gx,gz)-.30)*1.6,0,1);
      const woods=clamp(.47+.22*Math.sin(.22*x+.12*z)+.27*Math.cos(.24*z-.2*x)+.08*Math.sin(.88*x),0,1);
      weights.push(woods,damp,slope);
    }
    if(i<size-1&&j<size-1){
      const a=i+j*size;
      indices.push(a,a+1,a+size+1, a,a+size+1,a+size);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('layerWeights',new THREE.Float32BufferAttribute(weights,3));
  geometry.computeVertexNormals();
  return geometry;
}

// The four surveyed labels determine the texture at each sample. On a
// boundary, interpolate albedo and relief over the same collision triangle.
function surveyedMaterial(material,maps,hd){
  const names=['meadowDetail','hardDetail','soilDetail','stoneDetail'];
  const details=names.map(name=>hd&&maps[name]||null);
  const first=details.find(Boolean);
  if(first)material.normalMap=first;
  material.customProgramCacheKey=()=> 'rori-bank-1-'+details.map(m=>m?1:0).join('');
  material.onBeforeCompile=shader=>{
    const u=shader.uniforms;
    u.bankHard={value:maps.hard};
    u.bankMud={value:maps.soil};
    u.bankRock={value:maps.stone};
    shader.vertexShader='attribute vec3 layerWeights; varying vec3 bankMix;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nbankMix=layerWeights;');
    shader.fragmentShader=`uniform sampler2D bankHard, bankMud, bankRock;
      varying vec3 bankMix;
      `+shader.fragmentShader.replace('#include <map_fragment>',`
        vec4 w=vec4(max(0.,1.-dot(bankMix,vec3(1.))),bankMix);
        diffuseColor.rgb*=texture2D(map,vMapUv).rgb*w.x+
          texture2D(bankHard,vMapUv).rgb*w.y+
          texture2D(bankMud,vMapUv).rgb*w.z+
          texture2D(bankRock,vMapUv).rgb*w.w;
      `);
    if(first){
      const terms=details.map((tex,i)=>{
        // The first linear map provides Three's UV and tangent frame.
        if(!tex)return 'vec3(0.,0.,1.)*w['+i+']';
        const sampler=tex===first?'normalMap':names[i];
        if(tex!==first){
          u[sampler]={value:tex};
          shader.fragmentShader='uniform sampler2D '+sampler+';\n'+shader.fragmentShader;
        }
        return '(texture2D('+sampler+',vNormalMapUv).rgb*2.-1.)*w['+i+']';
      });
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`
        vec3 bankN=${terms.join('+')};
        normal=normalize(tbn*bankN);
      `);
    }
  };
}

function landscape(surface,maps,hd){
  const surveyed=!!(surface.family&&maps.meadow&&maps.hard&&maps.soil&&maps.stone);
  const geometry=groundGeometry(surface,surveyed);
  const material=new THREE.MeshLambertMaterial({map:maps.meadow??null,color:maps.meadow?0xffffff:0x817960});
  if(surveyed){
    surveyedMaterial(material,maps,hd);
    const terrain=new THREE.Mesh(geometry,material);
    terrain.receiveShadow=hd;
    return terrain;
  }
  if(hd&&maps.meadowDetail){
    material.normalMap=maps.meadowDetail;
    material.normalScale.set(.62,.62);
  }
  material.customProgramCacheKey=()=>hd?'rori-ground-detail-1':'rori-ground-1';
  material.onBeforeCompile=shader=>{
    const u=shader.uniforms;
    u.woods={value:maps.forest||maps.meadow};
    u.mud={value:maps.soil||maps.meadow};
    u.stone={value:maps.stone||maps.meadow};
    u.wetDetail={value:maps.soilDetail||maps.meadowDetail};
    shader.vertexShader='attribute vec3 layerWeights; varying vec3 vWeights;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvWeights=layerWeights;');
    shader.fragmentShader=`uniform sampler2D woods, mud, stone, wetDetail;
      varying vec3 vWeights;
      `+shader.fragmentShader.replace('#include <map_fragment>',`
      #ifdef USE_MAP
        vec2 a=vMapUv, b=mat2(.79,.61,-.61,.79)*a*.87;
        vec3 base=texture2D(map,a).rgb;
        vec3 under=texture2D(woods,b).rgb;
        vec3 soil=texture2D(mud,a*.85+vec2(.54,.33)).rgb;
        vec3 rock=texture2D(stone,b*.73).rgb;
        float w=smoothstep(.23,.8,vWeights.x + (under.g-base.g)*.4);
        float s=smoothstep(.16,.86,vWeights.z);
        vec3 land=mix(mix(base,under,w),rock,s);
        diffuseColor.rgb*=mix(land,soil,smoothstep(.04,.91,vWeights.y));
      #endif`);
    if(hd&&maps.soilDetail&&material.normalMap)
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`
        vec3 m0=texture2D(normalMap,vNormalMapUv).xyz*2.-1.;
        vec3 m1=texture2D(wetDetail,vNormalMapUv*.85+vec2(.54,.33)).xyz*2.-1.;
        vec3 mapN=mix(m0,m1,smoothstep(.04,.91,vWeights.y));
        mapN.xy*=normalScale;
        normal=normalize(tbn*mapN);
      `);
  };
  const terrain=new THREE.Mesh(geometry,material);
  terrain.receiveShadow=hd;
  return terrain;
}

// All leaves are drawn from archive meshes. The HD path writes depth only
// for covered samples. Without MSAA keep authored transparency and avoid
// depth-writing a solid card over later foliage.
export function treeMesh(geo,part,map,profile,msaa){
  geo.computeVertexNormals();
  if(profile.canopyNormals && part.blend){
    // Smooth leaf-card lighting in a canopy. Preserve the original positions,
    // material masks and branch geometry. Trunks retain their mesh normals.
    geo.computeBoundingSphere();
    const c=geo.boundingSphere.center;
    const pos=geo.attributes.position,n=geo.attributes.normal;
    const dir=new THREE.Vector3();
    for(let i=0;i<pos.count;i++){
      dir.fromBufferAttribute(pos,i).sub(c);
      dir.y=Math.abs(dir.y)+1.2;
      dir.normalize();
      n.setXYZ(i,dir.x,dir.y,dir.z);
    }
  }
  const covered=Boolean(part.blend&&profile.alphaCoverage&&msaa);
  const material=new THREE.MeshLambertMaterial({map,side:THREE.DoubleSide,
    color:map?0xffffff:0x666752,alphaTest:part.blend?(covered?.37:.5/255):0,
    alphaToCoverage:covered,transparent:!!part.blend&&!covered,depthWrite:!part.blend||covered});
  material.forceSinglePass=true;
  if(profile.canopyNormals && part.blend){
    material.customProgramCacheKey=()=> 'rori-leaf-v1';
    material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\nnormal*=faceDirection;');
    };
  }
  const mesh=new THREE.Mesh(geo,material);
  mesh.castShadow=mesh.receiveShadow=profile.directionalShadows;
  return mesh;
}

// terrain/rori.trn, radial families 14, 15 and 16. Width is the full
// span of a sheet, twice the RFAM half-width. Near flora is fixed in
// world space. Only distant impostors turn to face the camera.
function groundCover(surface,maps,profile){
  const group=new THREE.Group(),sets=new Map(),{height,water,half}=surface;
  const meadow=[['grass',2,.8,2],['olive',2,1,.1],['fern',1.5,.75,.1]];
  const tall=[['grass',1.8,1.6,1]];
  const shore=[['bank',1,.75,.5],['reeds',1,1,.5],['straw',2,1,1],['dry',2,1,1]];
  // Native near radial vertex colors come from terrain. The trial has no
  // per-cell color map, so use median tints measured on Rori's actual cards.
  const tint={grass:[156,156,130],olive:[163,154,135],fern:[165,164,130],
    bank:[156,163,131],reeds:[155,155,121],straw:[147,139,111],dry:[143,145,111]};
  // Keep the trail clear and jitter one root per tile, independent of
  // material availability. The shaped bank approximates the native height
  // filter. Its circular boundaries and fractal layers belong to another map.
  // Native terrain tiles are one metre apart. The lab's density override
  // and extended falloff are exclusive to the remaster.
  const {radialSpacing:spacing,radialStart,radialEnd,radialClip}=profile;
  const rng=randomSeries(0),limit=Math.min(half-1,80);
  const cells=Math.ceil(limit/spacing);
  const clamp=x=>Math.max(0,Math.min(1,x));
  for(let i=-cells;i<cells;i++)for(let j=-cells;j<cells;j++){
    const x=(i+rng())*spacing,z=(j+rng())*spacing,accept=rng(),choice=rng();
    const radius=Math.hypot(x,z);
    if(radius<1.8 || radius>limit)continue;
    const y=height(x,z),h=y-water;
    if(!Number.isFinite(h)||h<-.75)continue;
    const gx=(height(x+.25,z)-height(x-.25,z))*2;
    const gz=(height(x,z+.25)-height(x,z-.25))*2;
    const slope=Math.hypot(gx,gz);
    const soil=surface.family?.(x,z);
    // The sampled Rori shore carries the harddirt label. Its local water
    // table is 75 m. The native reed layer spans 74.25–76.5 m and thins
    // at both edges. An absent survey keeps the separate preview trail.
    // Draw in the trail's original order so changing one cell cannot
    // reshuffle the rest of the field.
    const baseline=clamp((h+.75)/.5)*clamp((.68-h)/.55);
    const pick=rng();
    const high=pick>=baseline&&h>=1&&h<2&&rng()<.12;
    if(soil==='rock'||soil==='mud')continue;
    const wet=soil ? (soil==='harddirt' ? clamp((h+.75)/.5)*clamp((1.5-h)/.8) : 0)
      : baseline;
    const edge=pick<wet;
    const family=edge ? shore : high ? tall : meadow;
    const density=edge ? .75 : h<0 ? 0 : h<1.5 ? .4 : .75;
    const path=soil ? 1 : clamp((Math.abs(x)-.58)*1.1);
    if(accept>=density*path*clamp((.84-slope)*3)*clamp((limit-radius)/10))continue;
    let target=choice*(family===shore?3:family===tall?1:2.2);
    const [type,width,rise]=family.find(row=>(target-=row[3])<0);
    if(!maps[type])continue;
    if(!sets.has(type))sets.set(type,[]);
    sets.get(type).push({x,y,z,gx,gz,width,rise});
  }
  const mat=new THREE.Matrix4(),side=new THREE.Vector3(),up=new THREE.Vector3();
  const forward=new THREE.Vector3(),root=new THREE.Vector3(),normal=new THREE.Vector3();
  for(const [type,points] of sets){
    const geo=new THREE.PlaneGeometry(1,1);
    // Native v0/v3 are roots at V=1, v1/v2 are tips at V=0. DDS rows
    // already start at the top. Never change a shared map's flipY.
    const uv=geo.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setY(i,1-uv.getY(i));
    const normals=new Float32Array(points.length*3);
    geo.setAttribute('soilNormal',new THREE.InstancedBufferAttribute(normals,3));
    const [r,g,b]=tint[type];
    const material=new THREE.MeshLambertMaterial({map:maps[type],alphaTest:.39,
      side:THREE.DoubleSide,color:new THREE.Color(r/255,g/255,b/255)});
    material.customProgramCacheKey=()=> 'rori-radial-soil-'+profile.edition;
    material.defines={RADIAL_START:radialStart.toFixed(1),RADIAL_END:radialEnd.toFixed(1),RADIAL_CLIP:radialClip.toFixed(1)};
    material.onBeforeCompile=shader=>{
      // The Source vertex program lights both sides with the same ground
      // normal, including upright cattails. No horizontal face normals.
      shader.vertexShader='attribute vec3 soilNormal;\n'+shader.vertexShader.replace(
        '#include <defaultnormal_vertex>','vec3 transformedNormal=normalMatrix*soilNormal;').replace(
        '#include <project_vertex>',`#include <project_vertex>
          vec3 toClump=(modelViewMatrix*instanceMatrix[3]).xyz;
          if(dot(toClump,toClump)>RADIAL_CLIP*RADIAL_CLIP)gl_Position=vec4(2.0,2.0,2.0,1.0);`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\nnormal*=faceDirection;').replace(
        '#include <alphatest_fragment>',
        'diffuseColor.a*=1.0-smoothstep(RADIAL_START,RADIAL_END,length(vViewPosition));\n#include <alphatest_fragment>');
    };
    const clumps=new THREE.InstancedMesh(geo,material,points.length);
    const upright=type==='bank'||type==='reeds';
    let n=0;
    for(const {x,y,z,gx,gz,width,rise} of points){
      normal.set(-gx,1,gz).normalize().toArray(normals,3*n);
      if(upright)up.set(0,1,0);else up.copy(normal);
      // Reflect native Z and retain the native local X axis after yaw.
      forward.set(-Math.sin(x+z),0,Math.cos(x+z));
      side.crossVectors(up,forward).normalize();
      forward.crossVectors(side,up).normalize();
      root.set(x,y,-z).addScaledVector(up,rise*.5);
      mat.makeBasis(side.multiplyScalar(width),up.multiplyScalar(rise),forward).setPosition(root);
      clumps.setMatrixAt(n++,mat);
    }
    clumps.receiveShadow=profile.directionalShadows;
    group.add(clumps);
  }
  return group;
}

function treeStand({models, placements, fixtures, surface, signal, model, redraw, forceFlora=false}){
  const root=new THREE.Group();
  const sources=new Map(),waiting=new Set(),failed=new Set();
  const nodes=[],springs=[];
  const entries=placements||grove(surface);
  for(const t of (fixtures ? entries.concat(fixtures.items,fixtures.attachments||[]) : entries)){
    const profile=t.levels ? t : models[t.kind];
    if(!profile)continue;
    const levels=treeBands(profile.levels);
    if(!levels.length)continue;
    const frame=new THREE.Group();
    frame.position.set(t.x,t.y,-t.z);
    if(t.up){
      const [x,y,z]=t.up;
      const up=new THREE.Vector3(x,y,-z).normalize();
      const a=Math.sin(t.yaw),b=Math.cos(t.yaw);
      const front=new THREE.Vector3(a,-(a*x+b*z)/y,-b).normalize();
      const right=new THREE.Vector3().crossVectors(front,up).normalize();
      frame.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right,up,front.negate()));
      frame.name=t.name;
    }else frame.rotation.y=-t.yaw;
    frame.scale.setScalar(t.scale??1);
    frame.updateMatrix();
    const centre=new THREE.Vector3();
    if(!profile.pivot){
      centre.fromArray(profile.center);
      centre.z*=-1;
    }
    centre.applyMatrix4(frame.matrix);
    // In the measured HD bank, the native high-detail selector covers both
    // tangible flora and the verified lab items and their moving children.
    const force=forceFlora && !!placements && (!t.levels || !!fixtures);
    const node={centre,frame,levels,force,desired:-1,active:-1};
    if(t.spring)springs.push({...t.spring,frame,centre,y:t.y,base:centre.y,phase:Math.random()*2*Math.PI});
    nodes.push(node);
    root.add(frame);
  }
  function request(key,rank){
    if(!key||waiting.has(key)||failed.has(key)||sources.has(key))return;
    waiting.add(key);
    model(key,rank).then(source=>{
      if(signal.aborted)return;
      if(source)sources.set(key,source);
      else failed.add(key);
      waiting.delete(key);
      redraw();
    });
  }
  let start;
  function update(camera,now){
    start ??= now;
    const ready=level=>sources.has(level.model);
    let changed=false;
    for(const p of springs){
      // SpringDynamics::realAlter starts with a random time offset and
      // multiplies the elapsed seconds by the CDF rate times eight.
      const dy=p.stroke*Math.sin(p.rate*(p.phase+(now-start)*.001));
      p.frame.position.y=p.y+dy;
      p.centre.y=p.base+dy;
    }
    for(const item of nodes){
      const {centre,levels,frame}=item;
      const distance=centre.distanceTo(camera.position);
      const desired=item.desired=item.force?0:treeLevel(levels,distance,item.desired);
      if(desired<0)continue;
      request(levels[desired].model,distance<32?priority.adjacent:priority.prop);
      if(failed.has(levels[desired].model))
        for(const level of levels)request(level.model,priority.prop);
      if(!item.force && distance>levels[desired].far-8)request(levels[desired+1]?.model,priority.prop);
      if(distance<levels[desired].near+8)request(levels[desired-1]?.model,priority.prop);
      const next=loadedLevel(levels,desired,ready);
      if(item.active===next||next<0)continue;
      // One hierarchy per tree. Replacing the child atomically prevents
      // two half-faded crowns being composited on top of one another.
      frame.clear();
      frame.add(sources.get(levels[next].model).clone());
      item.active=next;
      changed=true;
    }
    return changed;
  }
  return {root,update};
}

export async function fieldZone({field,room,scene,player,camera,renderer,hemi,ambient,sun,model,texture,signal,
    profile,actorLights,stockWaterMap,environment,redraw,ui,time,here,resource}){
  const remastered=profile.hd;
  if(!remastered && (!field.survey?.layers?.horizon || !Array.isArray(field.placements) ||
      !field.placements.length || !field.survey.radial))
    throw Error('Historical riverbank needs original terrain and vegetation');
  const surface=heightfield(field.survey||treeTrail());
  // This floor is a regular grid. Sampling four heights is equivalent to
  // testing both rendered triangles at every cell without a 74k-face scan.
  room.triangles={sample:surface.sample};
  const maps={};
  const relief=new Set(['meadowDetail','hardDetail','soilDetail','stoneDetail']);
  // A complete HD fan survey has separate terrain and vegetation loaders.
  // Neither loader publishes a placeholder on failure. Avoid retaining
  // unused fallback textures, while still fetching shared card roles below.
  const measured=remastered && field.survey?.layers?.v===2 &&
    field.survey.layers.horizon && field.survey.radial?.version===2;
  const sheets=['cloudBottom','cloudTop','cloudBottomDetail','cloudTopDetail'];
  const tiled=measured && profile.cloudRelief && profile.cloudSeams!==false &&
    field.sky?.family==='mainswamp' && sheets.every(tag=>field.maps[tag]);
  await Promise.all(Object.entries(field.maps).map(async([tag,id])=>{
    if(measured && !/^(cloud|water|wave)/.test(tag))return;
    if(tiled && sheets.includes(tag)){
      maps[tag]=await texture(id,priority.room,tag.endsWith('Detail')?'hdEncoded':false,'cloudSheet');
      return;
    }
    if(!remastered&&field.survey?.layers&&tag.startsWith('cloud')){
      maps[tag]=await texture(id,priority.room,'encoded');
      return;
    }
    if(remastered&&(field.survey?.layers||!field.survey)&&(tag==='cloudBottomDetail'||tag==='cloudTopDetail')){
      // These two sheets carry signed RGB in DXT5 or BGRA8. Preserve the
      // authored samples and mip levels, independently of mesh normal rules.
      maps[tag]=await texture(id,priority.room,'hdEncoded');
      return;
    }
    if(remastered && (tag==='waterDay'||tag==='waterNight')){
      maps[tag]=await environment(id,priority.room);
      return;
    }
    if(!remastered&&tag.startsWith('water')){
      maps[tag]=await stockWaterMap(tag,id,priority.room);
      return;
    }
    const terrainDetail=surface.family || (remastered&&!field.survey&&tag==='meadowDetail');
    const role=terrainDetail&&profile.terrainRelief&&relief.has(tag)?'terrain':tag.endsWith('Detail')||tag==='wave';
    maps[tag]=await texture(id,priority.room,role);
  }));
  if(signal.aborted)return;
  if(!remastered){
    const expected=['cloudBottom','cloudTop','cloudBottomDetail','cloudTopDetail',
      'waterBase','waterDetail','waterDay','waterNight'];
    if(!expected.every(tag=>maps[tag]) || !field.sky?.phases ||
        !Object.values(field.sky.phases).every(p=>field.survey.layers.lights?.[p.x]))
      throw Error('Historical sky, water, or light data unavailable');
  }
  const sky=createRoriSky(THREE,{scene,hemi,ambient,sun,far:camera.far,maps,profile,lights:field.survey?.layers?.lights},field.sky);
  const root=new THREE.Group();
  const forceFlora=remastered && field.survey?.radial?.version===2;
  const trees=treeStand({forceFlora,models:field.species,placements:field.placements,fixtures:field.fixtures,surface,model,signal,redraw});
  const ground=landscape(surface,maps,profile.terrainRelief);
  let layers,cards,brush,flight;
  function unloadIncomplete(){
    flight?.dispose();
    brush?.dispose();
    cards?.dispose();
    layers?.dispose();
    ground.geometry.dispose();
    ground.material.dispose();
    sky.dispose();
  }
  try{
    layers=await terrainLayers({field,terrain:ground,texture,profile,signal,resource,renderer,horizonRamp:sky.horizonRamp});
    if(signal.aborted){unloadIncomplete();return;}
    if(field.survey?.layers && !layers)throw Error('Original terrain layer data unavailable');
    cards=await buildRadial({field,surface,camera,group:root,texture,profile,signal,model,
      terrainFans:measured&&layers?ground.geometry:undefined,
      stemHost:measured&&profile.directionalShadows&&renderer.capabilities?.maxVaryings>=16&&
        renderer.capabilities?.maxVertexUniforms>=256?ground:undefined});
    if(signal.aborted){unloadIncomplete();return;}
    if(!cards && field.survey)throw Error('Measured ground cover unavailable');
    const gl=forceFlora && renderer.getContext?.();
    const lensCoverage=gl?.getContextAttributes?.()?.antialias===true && gl.getParameter(gl.SAMPLES)>1;
    brush=brushStand(THREE,{forceFlora,brush:field.brush,model,signal,redraw,hd:remastered,lensCoverage});
    if(brush)root.add(brush.root);
    flight=dragonflyStand(THREE,{brush:field.brush,model,signal,redraw,height:surface.height});
    if(flight)root.add(flight.root);
  }catch(err){
    unloadIncomplete();
    throw err;
  }
  const plants=cards ? new THREE.Group() : groundCover(surface,maps,profile);
  const water=profile.planarReflection
    ? river({scene,camera,renderer,surface,sun,maps,lights:field.survey?.layers?.lights,
        terrainFans:measured&&layers&&field.survey.layers.horizon.far===1536&&
          profile.riverFans!==false?ground.geometry:undefined,
        resolution:profile.mirrorLimit,ripplePercent:profile.mirrorRipplePercent,
        resolveRipples:measured && profile.resolveRipples!==false,
        transmission:profile.waterTransmission,reflectCards:cards?.reflectCards})
    : stockWater({scene,sun,geometry:wetCells(surface),maps,lights:field.survey?.layers?.lights});
  root.add(ground,plants,water.mesh,trees.root);
  if(profile.directionalShadows){
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate=false;
    renderer.shadowMap.needsUpdate=true;
    sun.castShadow=true;
    const shadowSize=profile.shadowSize??2048;
    sun.shadow.mapSize.set(shadowSize,shadowSize);
    Object.assign(sun.shadow.camera,{left:-46,right:46,top:46,bottom:-46,near:.4,far:250});
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias=-.00022;
    sun.shadow.normalBias=.049;
    scene.add(sun.target);
  }
  const caster=measured ? pilotShadow(THREE,renderer,player,sun,ground.material,profile) : null;
  if(measured)cards?.receiveBankShadow?.(ground.material);
  const phases=['noon','dusk','night','morning'];
  let state=0,changed=true;
  function apply(){
    if(!sky.set(phases[state]))return;
    const name=phases[state];
    layers?.setLight(field.sky.phases[name],sun.position);
    cards?.setLight(field.sky.phases[name],sun.position);
    if(field.survey){
      actorLights.setEnvironment(maps.waterDay,maps.waterNight);
      actorLights.setExterior(field,field.sky.phases[name],camera.far);
    }
    water.setPhase?.(name,field.sky.phases[name]);
    time.hidden=false;
    time.textContent=name.charAt(0).toUpperCase()+name.slice(1);
    time.setAttribute('aria-label','Lighting on Rori, '+name+'. Change time of day');
    changed=true;
    redraw();
  }
  apply();
  ui(time,'click',event=>{
    state=(state+1)%phases.length;
    apply();
    if (event.detail) renderer.domElement.focus({preventScroll:true});
  });
  const keyShift=new THREE.Vector3();
  function update(now,follow=0,firstPerson=false,bankPreset=false){
    cards?.update(camera,here,now*.001);
    changed=trees.update(camera,now)||changed;
    flight?.update(camera,here,now);
    if(brush)changed=brush.update(camera,here,follow,firstPerson,bankPreset)||changed;
    const eye=camera.position;
    if(profile.directionalShadows){
      if(Math.hypot(sun.target.position.x-eye.x,sun.target.position.z-eye.z)>14){
        keyShift.set(Math.round(eye.x/8)*8,0,Math.round(eye.z/8)*8).sub(sun.target.position);
        sun.position.add(keyShift);
        sun.target.position.add(keyShift);
        changed=true;
      }
      if(changed)renderer.shadowMap.needsUpdate=true;
    }
    caster?.update();
    sky.update?.(now);
    water.update(now,changed);
    changed=false;
  }
  function dispose(){
    time.hidden=true;
    flight?.dispose();
    brush?.dispose();
    cards?.dispose();
    caster?.dispose();
    layers?.dispose();
    water.dispose();
    sky.dispose();
    for(const set of plants.children)set.dispose();
    if(profile.directionalShadows){
      sun.shadow.dispose();
      scene.remove(sun.target);
      sun.target.position.set(0,0,0);
      sun.castShadow=false;
      renderer.shadowMap.enabled=false;
      renderer.shadowMap.autoUpdate=true;
    }
  }
  return {root,update,dispose};
}

import {floorQueue} from './interior-floor.js';
import {createInteriorOcclusion} from './interior-occlusion.js';
import {addSockets} from './console-sockets.js';
import { createOriginalWalls } from './original-wall.js';
import { createCellLights } from './cell-lights.js';
import { originalFixtureMesh, exteriorWindowMesh, portalPanelMesh, punchedPlateMesh } from './original-fixture.js';
import { hdActorMaterial } from './hd-actor.js';
import { originalFieldMesh } from './original-field.js';
import { createOriginalActorLighting, orderBactaSheets } from './original-actor.js';
import * as THREE from './three.module.js';
import { sceneContext, visualProfile, previewProfile, previewRatio, projectView, bankViews, applyBankView, fallbackChase, nextChase, chasePoint, chaseZoom } from './visual-profile.js';
import { worldLandscape } from './world-landscape.js';
import { fieldZone, treeMesh } from './field.js';
import { prepareRig, createActor } from './rig.js';
import { bindControls, movementInput } from './controls.js';
import { targeting } from './targeting.js';
import { MotionTrack } from './motion.js';
import { visualLoader, priority, previewSubjects } from './visual-loader.js';
import { sourceSize, applyBasis, bindDye, propMaterial, screenTracks, textureCache } from './materials.js';
import { walk, roomClearance, floorAt, previewDoors, portalShell, trimPortalArm, portalArmPart } from './navigation.js';

const $ = id => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;
const point = ([x,y,z]) => new THREE.Vector3(x,y,-z);
const bytes = text => Uint8Array.from(atob(text), ch => ch.charCodeAt(0));
const tau = Math.PI * 2;

function geometry(part,prelit=false) {
  const data = bytes(part.v), src = new DataView(data.buffer), n = data.length/24;
  const xyz = new Float32Array(n*3), uv = new Float32Array(n*2), light = new Float32Array(n*3);
  for (let i=0; i<n; i++) {
    const off=i*24;
    xyz[3*i] = src.getFloat32(off,true);
    xyz[3*i+1] = src.getFloat32(off+4,true);
    xyz[3*i+2] = -src.getFloat32(off+8,true);
    uv[i*2] = src.getFloat32(off+12,true);
    uv[i*2+1] = src.getFloat32(off+16,true);
    for (let k=0;k<3;k++) {
      if(prelit){light[3*i+k]=data[off+22-k]/255;continue;}
      const baked = data[off+22-k] / 100;
      light[3*i+k] = part.light ? 2.3 : clamp(0.22 + baked*1.12,0.28,2.25);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.BufferAttribute(light,3));
  if(part.skin){
    const skin=bytes(part.skin),joints=new Uint8Array(n*4),weights=new Float32Array(n*4);
    for(let i=0;i<n;i++)for(let k=0;k<4;k++){
      joints[4*i+k]=skin[8*i+k];
      weights[4*i+k]=skin[8*i+4+k]/255;
    }
    g.setAttribute('skinIndex',new THREE.BufferAttribute(joints,4));
    g.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4));
  }
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(part.i).buffer),1));
  return g;
}

// These static meshes already contain baked light. Use the directional
// difference across the authored normal without adding ambient a second time.
function bakedRelief(shader) {
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
    outgoingLight = diffuseColor.rgb;
    #if NUM_DIR_LIGHTS > 0 && defined( USE_NORMALMAP_TANGENTSPACE )
      vec3 keyDir = directionalLights[0].direction;
      float relief = max(dot(normal,keyDir),0.) - max(dot(nonPerturbedNormal,keyDir),0.);
      outgoingLight *= 1. + clamp(0.7 * relief, -0.32, 0.32);
    #endif
    #include <opaque_fragment>`);
}

function floorMesh(room) {
  const values = [];
  for (const tri of room.triangles) for (let k=0;k<9;k+=3) values.push(tri[k],tri[k+1],-tri[k+2]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(values,3));
  const mesh = new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:0x455664,side:THREE.DoubleSide}));
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo,12),new THREE.LineBasicMaterial({color:0x98c2c8})));
  return mesh;
}

// Project a soft contact shadow onto the floor tangent beneath the boots.
function contactShadow(selected=false) {
  const geo = selected ? new THREE.RingGeometry(0.52,0.56,64) : new THREE.CircleGeometry(0.47,28);
  const rgba = new Float32Array(geo.attributes.position.count*4);
  if (selected) {
    for (let i=0;i<rgba.length;i+=4) rgba.set([1,0.66,0.24,0.96],i);
  } else rgba[3] = 0.64;
  geo.setAttribute('color',new THREE.BufferAttribute(rgba,4));
  geo.rotateX(-Math.PI/2);
  const shadow = new THREE.Mesh(geo,new THREE.MeshBasicMaterial({
    vertexColors:true,transparent:true,depthWrite:false,side:THREE.DoubleSide,
  }));
  const normal = new THREE.Vector3(), up = new THREE.Vector3(0,1,0);
  shadow.userData.place = (where,room) => {
    if (!room) { shadow.visible=false; return; }
    const {x,y,z}=where;
    const h=floorAt(room.triangles,x,y,-z);
    if(h==null){shadow.visible=false;return;}
    const dx=(floorAt(room.triangles,x+0.08,y,-z)??h)-h;
    const dz=(floorAt(room.triangles,x,y,-z-0.08)??h)-h;
    normal.set(-dx,0.08,-dz).normalize();
    shadow.quaternion.setFromUnitVectors(up,normal);
    shadow.position.set(x,h+0.026,z);
  };
  return shadow;
}

function radar(rooms, pose, heading, objects, selected) {
  const ctx=$('radar').getContext('2d');
  const [x,,z]=pose.position;
  ctx.clearRect(0,0,288,288);
  ctx.save(); ctx.translate(144,144);
  ctx.beginPath(); ctx.arc(0,0,138,0,tau); ctx.clip();
  ctx.fillStyle='#071522b8'; ctx.fill();
  ctx.save(); ctx.rotate(-heading); ctx.scale(6,6);
  ctx.translate(-x,z);
  ctx.fillStyle='#719aab9c';
  ctx.beginPath();
  for(const room of rooms){
    if(room.triangles.sample){
      const grid=room.triangles;
      for(let i=-23;i<=23;i++)for(let j=-23;j<=23;j++){
        const px=Math.floor(x)+i,pz=Math.floor(z)+j;
        if(grid.sample(px,0,pz,Infinity)!=null)ctx.rect(px,-pz,1,1);
      }
      continue;
    }
    for(const tri of room.triangles){
    ctx.moveTo(tri[0],-tri[2]); ctx.lineTo(tri[3],-tri[5]); ctx.lineTo(tri[6],-tri[8]); ctx.closePath();
    }
  }
  ctx.fill();
  for(const item of objects){
    if(item===selected){
      ctx.strokeStyle='#ffcf78';ctx.lineWidth=0.47;
      ctx.beginPath();ctx.arc(item.position[0],-item.position[2],1.5,0,tau);ctx.stroke();
    }
    if(item.kind==='prop'&&item!==selected)continue;
    ctx.fillStyle=item===selected?'#ffcf78':'#9ee9c8'; ctx.beginPath();ctx.arc(item.position[0],-item.position[2],0.88,0,tau);ctx.fill();
  }
  ctx.restore();
  for(const radius of [70,136]){
    ctx.beginPath();ctx.arc(0,0,radius,0,tau);ctx.strokeStyle=radius===70?'#bcecff29':'#f8dfacb5';ctx.lineWidth=2;ctx.stroke();
  }
  ctx.fillStyle='#f8d48d';ctx.beginPath();ctx.moveTo(0,-17);ctx.lineTo(-13,13);ctx.lineTo(0,8);ctx.lineTo(13,13);ctx.closePath();ctx.fill();
  ctx.rotate(-heading);ctx.translate(0,-113);ctx.rotate(heading);
  ctx.fillStyle='#fff6df';ctx.font='bold 23px Segoe UI';ctx.textAlign='center';ctx.fillText('N',0,7);
  ctx.restore();
}

// Frame the offline Hall 8 encounter along the actual rising deck. Only seed
// the initial aim. Leave the player's camera control and live poses alone.
function hallPreviewPitch(event,preview,initial,hd,distance) {
  const ordinary=hd?.14:0;
  if (!preview || !initial || event.corrected || event.field || !event.inventory) return ordinary;
  const pose=event.pose;
  const room=event.rooms.find(r=>r.index===pose.room);
  if (room?.name!=='Hall 8') return ordinary;
  const [x,y,z]=pose.position;
  const run=6;
  const h=floorAt(room.triangles,x+Math.sin(pose.yaw)*run,y,
    z+Math.cos(pose.yaw)*run,run);
  if (!Number.isFinite(h) || !Number.isFinite(y) || h<=y) return ordinary;
  // Original pitch pivots around the shoulder. HD offsets its camera
  // backwards horizontally and subtracts 0.26 radians in third person.
  // Aim a little below eye height on the narrow historical lens to
  // include the terminal as well as the standing guards.
  return hd ? .26+Math.atan2(h-y,run+distance) : Math.atan2(Math.max(0,h-y-.4),run);
}

export function viewport({signal,preview,outdoorPreview=false,action,interact,bubbles,errors}) {
  const edition=document.documentElement.dataset.edition;
  const profile=preview ? previewProfile(edition,$('hd-quality')?.value,$('hd-resolution')?.valueAsNumber)
    : visualProfile(edition);
  const remastered=profile.hd;
  const queueShadows=preview && remastered && profile.contactRays
    ? floorQueue(THREE,profile.contactRays,signal) : null;
  const stage=$('stage'), notice=$('scene-notice'), toggle=$('camera-mode');
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-label','3D scene. WASD moves relative to the camera. Shift walks. Move the mouse to turn. Alt toggles the cursor. Click to target, right-click for actions. Tab cycles targets. E examines. I opens inventory. Escape stops movement and releases the mouse.');
  canvas.tabIndex=0;
  stage.replaceChildren(canvas);
  const ui = (target,event,fn,capture=false) => target.addEventListener(event,fn,{signal,capture});
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(71,1,remastered?.045:.25,remastered?280:8192);
  scene.background=new THREE.Color(0x1b252c);
  scene.fog=new THREE.FogExp2(0x24303a,0.014);
  const player=new THREE.Group(), sun=new THREE.DirectionalLight(0xffdbb0,2.1);
  sun.position.set(15,25,14);
  const shadow=profile.contactShadow?contactShadow():null;
  const hemi=new THREE.HemisphereLight(0xc5ddff,0x766655,1.85);
  const ambient=new THREE.AmbientLight(0xfff2df,0.85);
  scene.add(hemi,ambient,sun,player);
  const cellLights=!remastered && createCellLights(THREE,scene);
  const originalWalls=!remastered && createOriginalWalls(THREE);
  const hallWalls=remastered && preview && createOriginalWalls(THREE);
  const cellWalls=hallWalls && new Map();
  const sectionLights=(hallWalls || (preview && !remastered && !outdoorPreview)) && new Map();
  const panelLights=hallWalls && createOriginalActorLighting(THREE,true);
  const actorLights=createOriginalActorLighting(THREE,remastered);
  let hasOriginalLights=false;
  if(shadow)scene.add(shadow);
  let field,bankStart,origin,lock,views=bankViews;
  let landscape;
  const cameraButton=$('survey-camera');
  const home=$('survey-home'),distance=$('survey-distance');
  let coverRadius;
  let renderer, phase, walking, pose, frame, yaw=0, facing=0, pitch=0, third=true, animation=0, stride=0;
  let last=performance.now(), nextRadar=0, sequence=0, lastMove=0, lastInput='', lastYaw, held=false, pending=false, inputId=0;
  let lens=fallbackChase, chase=lens.start, cameraDistance=remastered?3.1:lens.stops[chase], dirty=true;
  let zoom=cameraDistance;
  const maxPitch=Math.PI/2-Math.PI/64;
  const tiltRange=value=>remastered ? clamp(value,-1.29,1.29) : clamp(value,-maxPitch,third?1:maxPitch);
  let rooms=[], walkRooms=[], objects=[], target=new THREE.Vector3(), here=new THREE.Vector3();
  const keys=new Set(), loaded=new Map(), models=new Map(), actors=new Map();
  const subjects=preview && remastered && !outdoorPreview
    ? previewSubjects(signal,$('coordinates'),player,actors) : undefined;
  const ring=contactShadow(true);
  scene.add(ring);
  const targets=targeting({THREE,ui,signal,canvas,camera,actors,loaded,here,ring,preview,send:action,interact,bubbles,
    redraw(){dirty=true;nextRadar=0;},
    look(obj) {
      const x=obj.position.x-here.x, z=here.z-obj.position.z;
      yaw=Math.atan2(x,z);
      const y=obj.position.y+(obj.labelHeight||1.75)*0.6-here.y-1.62;
      pitch=remastered ? clamp(Math.atan2(y-(third?0.45:0),Math.hypot(x,z)+(third?cameraDistance:0))+(third?0.26:0),-1.28,1.28)
        : tiltRange(Math.atan2(y+1.62-lens.anchor[1],Math.hypot(x,z)));
      dirty=true;
    },
  });
  const context=canvas.getContext('webgl2',sceneContext(profile,outdoorPreview));
  if (context) {
    renderer = new THREE.WebGLRenderer({canvas,context,antialias:profile.antialias});
    if(!profile.pixelLimit)renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  }
  let contact=preview && createInteriorOcclusion(THREE,renderer,profile);
  let paused='',lastNotice='';
  let contactActive=false;
  function resize() {
    if(paused)return;
    dirty=true;
    const {clientWidth:w,clientHeight:h}=stage;
    projectView(camera,w/Math.max(1,h),profile,lock);
    if(profile.pixelLimit){
      if(w>0&&h>0)renderer?.setDrawingBufferSize(w,h,previewRatio(profile,w,h,devicePixelRatio));
    }else renderer?.setSize(w,h,false);
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  ui(window,'resize',resize);
  const status = msg => {
    if(signal.aborted || phase==='leaving')return;
    lastNotice=msg;
    notice.textContent=paused||msg;
    subjects?.refresh(phase==='ready' && walking && !paused && !msg);
  };
  const resource=visualLoader(signal);
  const textures=textureCache(THREE,resource,remastered,renderer?.capabilities.getMaxAnisotropy(),profile,
    preview?renderer:undefined,!!(preview && remastered && !outdoorPreview));
  const {texture}=textures;
  const screens=screenTracks(texture);
  const clearance=remastered && preview ? roomClearance(THREE) : undefined;
  const doors=remastered && preview && previewDoors(scene,
    (key,room)=>model(key,priority.prop,false,room),()=>{dirty=true;});
  const sightline=remastered && preview && portalShell(THREE,scene,doors);
  async function model(key,rank=priority.prop,brush=false,cell,arm,originalStatic=false) {
    if(!key)return;
    // Geometry and DDS keys remain reusable. Only the approved prop
    // materials must not carry their light references through portals.
    const local=(remastered || originalStatic) && cell && sectionLights && sectionLights.get(cell.index);
    const id=arm?'arm:'+arm.index+':'+key:local?'portable:'+cell.index+':'+key:textures.modelKey(key,brush);
    if(!models.has(id))models.set(id,(async()=>{
      const data=await resource(key,'model',rank);
      if(local && sectionLights.get(cell.index)!==local)return;
      const sourceParts=data.parts||data;
      const parts=arm?.sections
        ? sourceParts.filter((p,i)=>arm.sections.includes(i) && p.wall?.cell===arm.index)
        : arm ? sourceParts.filter((p,i)=>portalArmPart(arm,p,i)) : sourceParts;
      if(!parts.length)return;
      const rig=prepareRig(THREE,data);
      const meshes=await Promise.all(parts.map(async part=>{
        if(part.fixture || (remastered && part.foliage && part.canopy)){
          const fixtureGeo=geometry(part);
          const surface=await originalFixtureMesh(THREE,actorLights,part,fixtureGeo,texture,rank,remastered,brush);
          if(surface)return surface;
          fixtureGeo.dispose();
        }
        const walls=part.wall?.cell ? cellWalls && cellWalls.get(part.wall.cell)
          : part.wall?.hall8 ? hallWalls : originalWalls;
        if(remastered && walls && part.wall?.kind==='pane'){
          const shell=geometry(part,true);
          const pane=await walls.pane(part,shell,texture,textures.environment,rank);
          if(pane)return new THREE.Mesh(shell,pane);
          shell.dispose();
        }else if(walls && part.wall){
          const role=remastered?'hdEncoded':'encoded';
          const address=remastered && part.wall.cell
            ? part.wall.clampU ? 'clampU' : part.wall.clampV ? 'clampV' : undefined
            : undefined;
          const [main,detail,relief]=await Promise.all([texture(part.texture,rank,role,address),
            part.wall.detail && texture(part.wall.detail,rank,role),
            // Request the paired 512 mip only for Economy interior previews.
            part.wall.cell && walls.relief(part,profile.textureLimit
              ? (id,order,kind)=>texture(id,order,kind===true?'cellNormal':kind,
                profile.textureLimit===512 && !outdoorPreview?'wallMip':false)
              : texture,rank)]);
          const wallGeo=geometry(part,true);
          const wall=walls.material(part.wall,wallGeo,main,detail,relief);
          if(wall){
            if(arm && !arm.sections && !trimPortalArm(THREE,wallGeo,arm)){
              wallGeo.dispose();wall.dispose();return null;
            }
            return new THREE.Mesh(wallGeo,wall);
          }
          wallGeo.dispose();
          if(arm)return null;
        }
        if(!remastered && part.foliage && part.fieldSurface){
          const raw=await texture(part.texture,rank,'encoded');
          const stockGeo=geometry(part);
          const source=originalFieldMesh(THREE,actorLights,part,raw,null,stockGeo);
          if(source)return source;
          stockGeo.dispose();
        }
        if(part.actor?.dragonfly){
          // Authored field lamps also exist on an HD survey. The Historical
          // room flag is intentionally false in that mode.
          if(!actorLights.fieldLighting()||!part.basis)throw Error('Missing exterior');
          const geo=geometry(part),sheet=await texture(part.texture,rank,remastered?'hdEncoded':'encoded');
          if(sheet&&applyBasis(THREE,geo,part)){
            const lighting=actorLights.plain(part,sheet,null,null,geo);
            if(lighting){lighting.userData.dragonfly=part.actor.bound;return new THREE.Mesh(geo,lighting);}
          }
          geo.dispose();
          throw Error('Unavailable flight material');
        }
        if(hasOriginalLights && part.basis && part.actor?.plain && actorLights.fieldLighting()){
          const a=part.actor;
          const [pigment,gloss,hue]=await Promise.all([
            texture(part.texture,rank,'encoded'),
            texture(a.specMap,rank,'encoded'),
            a.hueMap ? texture(a.hueMap,rank,'encoded') : null
          ]);
          const stockGeo=geometry(part);
          if(applyBasis(THREE,stockGeo,part)){
            const authored=actorLights.plain(part,pigment,gloss,hue,stockGeo);
            if(authored)return new THREE.Mesh(stockGeo,authored);
          }
          stockGeo.dispose();
        }
        const punched=part.sector?.family==='a_punchout'||part.sector?.family==='a_punchout_bump';
        if(local && part.sector && (punched
          ? part.cutout && !part.blend && part.punchout?.alpha===128 && !part.punchout.clamp
          : !part.punchout)){
          const s=part.sector;
          // The table scrolls along U but clamps MAIN and SPEC on V.
          const table=s.family==='a_specmap_aniso_emismap';
          const address=table?'clampV':s.clampU?(s.family==='a_emismap'?'clampUV':'clampU'):null;
          const [paint,relief,gloss,cube,layers]=await Promise.all([
            textures.propTexture(part.texture,rank,local,false,address),
            s.normal && textures.propTexture(s.normal,rank,local,s.family?.includes('_cbmp')?'packed':'sector',s.normalClamp?'clampUV':null),
            s.mask ? textures.propTexture(s.mask,rank,local) :
              s.spec && textures.propTexture(s.spec,rank,local,false,table?'clampV':null),
            s.family==='radar' ? s.surface===2 && textures.environment(cell.environment,rank) :
            s.family==='a_irid' ? s.irid && textures.environment(s.irid,rank) :
            ['a_envmask_specmap','h_color2_envmask_specmap','a_envmask_specmap_cbmp','h_alpha_color2_envmask_specmap',
             'a_alpha_envmask_spec','a_alpha_envmask_spec_collide'].includes(s.family) &&
              textures.environment(cell.environment,rank),
            s.layers && Promise.all(s.layers.map(k=>textures.propTexture(k,rank,local,false,
              s.family==='a_replace0_specmap_decal'?'clampUV':null)))
          ]);
          if(signal.aborted || sectionLights.get(cell.index)!==local)return;
          const geo=geometry(part,s.family==='radar');
          if(applyBasis(THREE,geo,{basis:s.basis,cellProp:{terminal:!!s.normal}})){
            const mat=local.sector(s,paint,relief,gloss,cube,geo,layers);
            if(mat)return new THREE.Mesh(geo,mat);
            // A failed optional W2 sampler must keep the same local
            // diffuse response, including the original vertex normals.
            if(s.droid && s.family==='a_simple_bump' && !relief){
              geo.deleteAttribute('tangent');
              const plain=local.sector({...s,family:'a_simple',normal:null},paint,null,null,null,geo);
              if(plain)return new THREE.Mesh(geo,plain);
            }
          }
          geo.dispose();
        }
        if(local && part.portable){
          const {basis,bump,normal,size,tableFinish}=part.portable;
          const mask=bump && size===2048 && typeof tableFinish==='string' && tableFinish &&
            tableFinish!==part.texture && tableFinish!==normal;
          const [pigment,detail,cube,finish]=await Promise.all([
            textures.propTexture(part.texture,rank,local),bump?textures.propTexture(normal,rank,local,true):null,
            bump?null:textures.environment(cell.environment,rank),
            mask?textures.propTexture(tableFinish,rank,local,'tableFinish'):null
          ]);
          if(signal.aborted || sectionLights.get(cell.index)!==local)return;
          const aligned=t=>sourceSize(t)?.width===size && sourceSize(t)?.height===size;
          if(aligned(pigment) && (bump?aligned(detail):cube)){
            const geo=geometry(part);
            if(applyBasis(THREE,geo,{basis,cellProp:{terminal:bump}})){
              const sheet=aligned(finish) && sourceSize(finish).skip===2 ? finish : null;
              const mat=local.portable(pigment,detail,cube,geo,false,sheet);
              if(mat)return new THREE.Mesh(geo,mat);
            }
            geo.dispose();
          }
        }
        if(preview && !remastered && local && part.originalProp){
          const s=part.originalProp;
          const [paint,detail]=await Promise.all([
            textures.originalTexture(part.texture,rank,local,s.address),
            s.detail?textures.originalTexture(s.detail,rank,local):null
          ]);
          if(signal.aborted || sectionLights.get(cell.index)!==local)return;
          const geo=geometry(part);
          if(applyBasis(THREE,geo,{basis:s.basis,cellProp:{terminal:false}})){
            if(s.uv1){
              const uv1=bytes(s.uv1);
              if(uv1.length===geo.attributes.position.count*8)
                geo.setAttribute('fixtureDetail',new THREE.BufferAttribute(new Float32Array(uv1.buffer),2));
            }
            const mat=local.originalProp(s,paint,detail,geo);
            if(mat)return new THREE.Mesh(geo,mat);
          }
          geo.dispose();
        }
        if(preview && !remastered && part.originalSectional && [10,25].includes(cell?.index) &&
           part.originalSectional.cell===cell.index){
          // A fixed cell light set keeps the console lit in the open
          // doorway even while the player's own lights follow the room.
          const local=createOriginalActorLighting(THREE);
          const [pigment,normal]=await Promise.all([
            texture(part.texture,rank,'encoded'),texture(part.normal,rank,'actor')
          ]);
          if(signal.aborted)return;
          const geo=geometry(part);
          if(local.set(cell) && applyBasis(THREE,geo,part)){
            const mat=local.originalSectional(part,pigment,normal,geo);
            if(mat){
              screens.add(mat,part.originalSectional,rank,mat.uniforms.mainSheet,'encoded');
              return new THREE.Mesh(geo,mat);
            }
          }
          geo.dispose();
        }
        if(sectionLights && part.sectional){
          const local=sectionLights.get(part.sectional.cell);
          const [pigment,normal]=await Promise.all([
            texture(part.texture,rank,'hdEncoded'),texture(part.normal,rank,true)
          ]);
          const geo=geometry(part);
          if(local && applyBasis(THREE,geo,part)){
            const mat=local.sectional(part,pigment,normal,geo);
            if(mat){
              screens.add(mat,part.sectional,rank,mat.uniforms.mainSheet);
              const body=new THREE.Mesh(geo,mat);
              addSockets(THREE,body,part.sectional.cell,profile.textureLimit===512?24:48);
              return body;
            }
          }
          geo.dispose();
        }
        if(local && (part.metalPanel || part.plate)){
          const geo=geometry(part);
          const make=part.plate?punchedPlateMesh:portalPanelMesh;
          const mesh=await make(THREE,local,part,geo,texture,rank);
          if(mesh)return mesh;
          geo.dispose();
        }
        if(panelLights && part.panel){
          const panelGeo=geometry(part);
          const panel=await portalPanelMesh(THREE,panelLights,part,panelGeo,texture,rank);
          if(panel)return panel;
          panelGeo.dispose();
        }
        const hallProp=remastered && preview && part.cellProp && actorLights.wardrobeLighting('portal');
        if((hasOriginalLights || hallProp) && part.basis && (part.actor?.envmask || part.cellProp)){
          const [pigment,normal]=await Promise.all([
            texture(part.texture,rank,hallProp?'hdEncoded':'encoded'),
            part.cellProp?.terminal && part.normal ? texture(part.normal,rank,hallProp?true:'actor') : null
          ]);
          const stockGeo=geometry(part);
          if(pigment && applyBasis(THREE,stockGeo,part)){
            const authored=part.cellProp ? actorLights.prop(part,pigment,normal,stockGeo)
              : actorLights.environment(part,pigment,stockGeo);
            if(authored && hallProp)authored.name='HD Hall 8 '+part.cellProp.family;
            if(authored)return new THREE.Mesh(stockGeo,authored);
          }
          stockGeo.dispose();
        }
        if(remastered && part.actor?.hd && part.basis){
          const actorGeo=geometry(part);
          const armor=await hdActorMaterial(THREE,actorLights,part,actorGeo,texture,rank);
          if(armor)return new THREE.Mesh(actorGeo,armor);
          actorGeo.dispose();
        }
        const originalActor=hasOriginalLights && part.actor && part.lit && part.normal && part.basis;
        const punch=remastered && part.cutout && !part.blend && part.punchout?.alpha===128 && part.punchout;
        let map=await texture(part.texture,rank,originalActor?'encoded':false,punch?.clamp);
        const geo=geometry(part);
        if(preview && remastered && part.exteriorWindow){
          const windowMesh=await exteriorWindowMesh(THREE,part,geo,map,texture,rank);
          if(windowMesh)return windowMesh;
        }
        if(part.foliage)return treeMesh(geo,part,map,profile,context.getContextAttributes()?.antialias);
        if(originalActor && map) {
          const a=part.actor;
          const normal=await texture(part.normal,rank,a.compressed?'actorCompressed':'actor');
          const spec=a.specMap?await texture(a.specMap,rank,'actorCompressed'):null;
          if(normal && (!a.specMap || spec) && applyBasis(THREE,geo,part)){
            const native=actorLights.material(part,map,normal,geo,spec);
            if(native)return new THREE.Mesh(geo,native);
          }
          map=await texture(part.texture,rank);
        }
        const detail=remastered && map && part.normal && part.basis && !part.light && !part.blend && !part.cutout
          ? await texture(part.normal,rank,true) : null;
        if(map && part.screen){
          const display=new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide});
          screens.add(display,part.screen,rank);
          return new THREE.Mesh(geo,display);
        }
        if(remastered && map && part.prop && applyBasis(THREE,geo,part)){
          const environment=part.environment ? await textures.environment(part.environment,rank) : null;
          return new THREE.Mesh(geo,propMaterial(THREE,part,map,detail,environment));
        }
        const mapped=detail && !part.prop && applyBasis(THREE,geo,part);
        const Material=part.lit || mapped ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial;
        // An absent color is an identity multiplier. Authored color sets,
        // emissive markers and every dedicated material stay independent.
        // Only the offline Full preview receives the verified exterior pass.
        // Its layouts have no COLOR0. The transport placeholder is not paint.
        const exterior=preview && remastered && map && part.exteriorAlpha===true &&
          !part.lit && !part.skin && !part.light && !part.blend && !part.cutout && !mapped;
        const neutral=remastered && !part.light && !part.skin &&
          (exterior || part.neutralFoliage===true || (preview && part.missingColor===true));
        const material=new Material({vertexColors:!neutral,side:THREE.DoubleSide,map,
          color: part.color ?? (map ? 0xffffff : 0x877d70), alphaTest:punch ? punch.alpha/255 : part.cutout ? 0.42 : 0});
        if(map && (part.blend || exterior)){
          material.transparent=true;
          material.forceSinglePass=true;
          material.depthWrite=false;
          material.alphaTest=0.5/255;
        }
        bindDye(THREE,material,part);
        if(mapped){
          material.normalMap=detail;
          if(!part.lit){
            material.onBeforeCompile=bakedRelief;
            material.customProgramCacheKey=()=> 'baked-relief-v1';
          }
        }else if(part.lit)geo.computeVertexNormals();
        return new THREE.Mesh(geo,material);
      }));
      if(arm ? !meshes.some(Boolean) : meshes.some(m=>!m))return;
      const group=new THREE.Group();
      if(local&&!rig&&!arm)orderBactaSheets(meshes);
      group.add(...(arm?meshes.filter(Boolean):meshes));
      return {group,rig};
    })().catch(()=>null));
    const source=await models.get(id);
    if(!source||signal.aborted||(local && sectionLights.get(cell.index)!==local))return;
    return source.rig ? createActor(THREE,source.group.children,source.rig) : source.group.clone();
  }

  function place(node,item) {
    const [px,py,pz]=item.position;
    node.position.set(px,py,-pz);
    const [x,y,z,w]=item.rotation||[0,0,0,1];
    node.quaternion.set(-x,-y,z,w);
    if(Number.isFinite(item.scale)&&item.scale>0)node.scale.setScalar(item.scale);
  }

  function dress(obj,key) {
    if(!key || obj.modelKey===key)return;
    obj.modelKey=key;
    const rank=obj===player ? priority.player : obj.entity?.kind==='prop' ? priority.prop : priority.actor;
    const complete=subjects?.start(obj);
    model(key,rank).then(body=>{
      if(signal.aborted || obj.modelKey!==key || !obj.parent){body?.release?.();return;}
      if(!body){
        complete?.(false);
        if(obj===player)status('Character model unavailable. Check your local client archives.');
        return;
      }
      obj.body?.release?.();
      obj.clear().add(body);
      obj.body=body;
      dirty=true;
      complete?.(true);
    },complete ? ()=>complete(false) : undefined);
  }

  let previewKey;
  function nearby(items,playerKey) {
    dirty=true;
    const now=performance.now();
    dress(player,previewKey || playerKey);
    objects=items;
    landscape?.sync(items);
    const seen=new Map(items.map(o=>[o.id,o.life]));
    for(const [id,obj] of actors)if(!seen.has(id) || seen.get(id)!==obj.entity.life){
      obj.body?.release?.();
      if(obj.shadow){scene.remove(obj.shadow);dispose(obj.shadow);}
      scene.remove(obj);
      actors.delete(id);
    }
    for(const item of items){
      let obj=actors.get(item.id);
      if(!obj){
        obj=new THREE.Group();
        actors.set(item.id,obj);
        place(obj,item);
        scene.add(obj);
        if(item.kind!=='prop')obj.motion=new MotionTrack();
        if(profile.contactShadow&&(item.kind==='actor'||(preview&&item.kind==='prop'&&['chest','station'].includes(item.id)))){
          obj.shadow=contactShadow();
          if(item.kind==='prop'){
            const chest=item.id==='chest';
            obj.shadow.scale.set(chest?1.52:1.95,1,chest?1.35:1.86);
            obj.shadow.material.opacity=.93;
            obj.shadow.visible=false;
          }
          scene.add(obj.shadow);
        }
        if(preview && item.route)obj.patrol={route:item.route,start:now,next:now+200};
      }
      obj.entity=item;
      if(obj.motion)obj.motion.push(item,now);
      else place(obj,item);
      if(subjects && !item.model)subjects.start(obj)(false);
      dress(obj,item.model);
    }
    subjects?.refresh();
    targets.reconcile();
  }

  function animateActors(now,dt) {
    for(const item of objects){
      const obj=actors.get(item.id);
      if(!obj.motion){
        if(obj.shadow){
          obj.shadow.visible=!!obj.body;
          if(obj.shadow.visible)obj.shadow.userData.place(obj.position,walkRooms[item.room??pose.room]);
        }
        continue;
      }
      const patrol=obj.patrol;
      if(patrol && now>=patrol.next){
        // Simulate discrete 5 Hz packets on the offline ramp.
        const t=(now-patrol.start)%10000/5000;
        const [a,b]=patrol.route;
        const position=a.map((n,i)=>n+(b[i]-n)*(t<1?t:2-t));
        obj.motion.push({position,rotation:t<1?[0,0,0,1]:[0,1,0,0],speed:1.6},now);
        patrol.next=now+200;
      }
      const sample=obj.motion.sample(now,dt);
      place(obj,sample);
      obj.body?.animate?.(dt,sample.speed);
      if(obj.shadow){
        obj.shadow.visible=Boolean(obj.body) && obj.position.distanceToSquared(here)<225;
        if(obj.shadow.visible)obj.shadow.userData.place(obj.position,walkRooms[item.room??pose.room]);
      }
      item.position=sample.position; // radar follows the rendered position
    }
  }

  function showDistance(){
    if(!coverRadius || !bankStart)return;
    const [x,,z]=bankStart.position;
    const meters=Math.hypot(pose.position[0]-x,pose.position[2]-z);
    const label=meters>=coverRadius ? 'Beyond surveyed grass' :
      'Grass survey '+Math.floor(meters)+' / '+coverRadius+' m';
    if(distance.textContent===label)return;
    distance.textContent=label;
    home.toggleAttribute('data-edge',meters>=coverRadius-10);
  }

  function setPose(value,world) {
    dirty=true;
    pose=held ? value : {...value,speed:0};
    target.copy(point(pose.position));
    const position=world || (origin ? pose.position.map((v,i)=>v+origin[i]) : pose.position);
    $('coordinates').textContent=position.map(n=>n.toFixed(1)).join(' / ');
    showDistance();
  }
  async function view(event) {
    resize();
    const version=++sequence;
    const initial=!pose, first=initial || event.corrected;
    const exterior=!preview && event.outdoors && event.pose.room===0;
    if(!exterior && landscape){landscape.dispose();landscape=undefined;}
    const survey=preview && event.field?.survey;
    const horizon=survey?.layers?.horizon;
    if(preview && event.field && !remastered && !horizon)
      throw Error('Historical fields require measured terrain');
    const far=horizon?.far ?? (remastered?280:8192);
    const near=remastered && !horizon ? .045 : .25;
    if(camera.far!==far || camera.near!==near){
      camera.far=far;
      camera.near=near;
      camera.updateProjectionMatrix();
    }
    coverRadius=undefined;
    home.hidden=true;
    origin=survey?.origin;
    player.scale.setScalar(survey && event.pilotScale>0 ? event.pilotScale : 1);
    setPose(event.pose,event.world);
    if(first){
      if(initial && !remastered){
        lens=event.chase||fallbackChase;
        chase=lens.start||1;
        third=lens.start>0;
        cameraDistance=lens.stops[chase];
        zoom=third?cameraDistance:0;
        toggle.textContent=third?'First person':'Third person';
      }
      here.copy(target);facing=yaw=pose.yaw;
      pitch=hallPreviewPitch(event,preview,initial,remastered,cameraDistance);
    }
    if(sightline)sightline.clear();
    const extra=sightline && !event.field && event.sightline;
    rooms=event.rooms; walkRooms=[];
    // Keep camera collision, walkable cells, doors and radar at one hop.
    // A held exit is only useful on a return visit. Reuse an existing
    // ordinary shell request from the previous neighborhood. Cold
    // previews never request remote geometry for these doorways.
    const passages=sightline && !event.field ? event.passages?.filter(r=>
      r.heldDoor==null || (doors.open(r.heldDoor) && models.has(textures.modelKey(r.model,false)))
    ) : undefined;
    const rendered=extra?[...rooms,extra,...(extra.sides||[])]:rooms.slice();
    if(passages)rendered.push(...passages);
    for(const room of rooms)walkRooms[room.index]=room;
    walking=false;
    $('room-name').textContent=event.area;
    status('Loading '+event.area+'…');
    for(const [id,obj] of loaded) if(!rooms.some(r=>r.index===id)){
      if(cellWalls)cellWalls.get(id)?.setFloor(null);
      scene.remove(obj); loaded.delete(id); clearance?.remove(id);
    }
    if(sectionLights){
      for(const [index,light] of sectionLights){
        if(walkRooms[index] || extra?.index===index)continue;
        textures.releaseProps(light);
        // A cache promise might still be waiting on a DDS read. Never
        // let a late result populate a new visit to the same cell.
        const prefix='portable:'+index+':';
        for(const [id,value] of models)if(id.startsWith(prefix)){
          models.delete(id);
          value.then(source=>dispose(source?.group));
        }
        sectionLights.delete(index);
      }
    }
    if (!renderer) {
      status('3D graphics unavailable. Enable WebGL 2 in this browser.');
      return;
    }
    // Start the occupied room before fan-out from nearby actors. Its
    // textures inherit the same priority when the mesh finishes loading.
    const current=rooms.find(room=>room.index===pose.room);
    contactActive=Boolean(preview && remastered && current && !event.field && current.lights?.length);
    if(contact && !contactActive)contact.release();
    if(remastered && survey)actorLights.setExterior(event.field,undefined,camera.far);
    if(remastered && preview && !event.field){
      // Each visible room keeps its own fog and stationary lighting when
      // the player crosses a portal. Hall 8 also has an original fallback.
      hallWalls.set(rooms.find(room=>room.index===27 && room.name==='Hall 8'));
      for(const room of rendered){
        if(!cellWalls.has(room.index))cellWalls.set(room.index,createOriginalWalls(THREE,room.index,!!profile.contactRays));
        cellWalls.get(room.index).set(room);
      }
      panelLights.set(rooms.find(room=>room.index===28));
      for(const room of rendered){
        if(room.index!==10 && room.index!==25 && !room.doors?.length && !room.props?.some(p=>p.localLighting))continue;
        if(!sectionLights.has(room.index))sectionLights.set(room.index,createOriginalActorLighting(THREE,true));
        sectionLights.get(room.index).set(room);
      }
      const lit=actorLights.set(current);
      if(lit && current?.environment){
        const key=current.environment;
        textures.environment(key,priority.room).then(cube=>{
          if(!signal.aborted && version===sequence && actorLights.setCellEnvironment(cube,key))dirty=true;
        }).catch(()=>{});
      }
    }
    if(!remastered) {
      const interior=event.field||exterior?undefined:current;
      if(interior && sectionLights)for(const room of rendered){
        if(!room.props?.some(p=>p.originalStatic))continue;
        if(!sectionLights.has(room.index))sectionLights.set(room.index,createOriginalActorLighting(THREE));
        sectionLights.get(room.index).set(room);
      }
      cellLights.set(interior);
      originalWalls.set(interior);
      if(!survey)actorLights.setEnvironment(null,null);
      hasOriginalLights=survey ? actorLights.setExterior(event.field,undefined,camera.far)
        : actorLights.set(interior);
      if(hasOriginalLights && interior?.environment){
        const key=interior.environment;
        textures.stockEnvironment(key,priority.room).then(cube=>{
          if(!signal.aborted && version===sequence && actorLights.setCellEnvironment(cube,key))dirty=true;
        }).catch(()=>{});
      }
      if(interior){
        const fog=interior.fog;
        scene.fog=fog?.enabled ? new THREE.FogExp2(new THREE.Color().setRGB(...fog.color,THREE.SRGBColorSpace),fog.density) : null;
      }
    }
    if(exterior && current){
      landscape??=worldLandscape({THREE,scene,sun,hemi,ambient,action,model,texture,resource,place,priority,signal,
        anisotropy:Math.max(1,Math.min(profile.maxAnisotropy||1,renderer.capabilities.getMaxAnisotropy())),
        redraw(){dirty=true;nextRadar=0;},warning:status});
      current.triangles={sample:landscape.sample};
    }
    const ready=current && (exterior ? landscape.step(event.pose.position) : loadRoom(current,priority.room));
    if(doors)doors.sync(event.field?[]:rooms,pose);
    nearby(event.objects,event.player);
    if (!current) {
      status('No walkable room for this location. Showing nearby objects.');
      return;
    }
    await ready;
    if(signal.aborted||version!==sequence)return;
    walking=preview||event.walkable;
    status(!walking ? errors.noFloor : exterior && landscape.notice ? landscape.notice : loaded.get(current.index)?.userData.floorOnly ?
      'Showing collision geometry. Check the full SWG client folder.' :
      event.corrected ? 'Position updated by the game server.' : '');
    for(const room of rendered) {
      if(signal.aborted||version!==sequence)return;
      if(passages?.includes(room)){
        sightline.defer(room,()=>loadRoom(room,priority.adjacent).catch(()=>{}));
        dirty=true;
      }else if(room!==current)await loadRoom(room,priority.adjacent);
    }

    async function loadRoom(room,rank) {
      const arm=(passages?.includes(room) && room.sections) || (extra && (room===extra ? extra.arm : extra.sides?.includes(room)));
      const distant=room===extra || arm || passages?.includes(room);
      if(loaded.has(room.index))return;
      if(event.field && preview && room===current){
        const area=await fieldZone({field:event.field,room,scene,player,camera,renderer,hemi,ambient,sun,model,texture,signal,
          profile,here,resource,actorLights,stockWaterMap:textures.stockWaterMap,environment:textures.environment,redraw(){dirty=true;},ui,time:$('sun-time')});
        if(!area)return;
        if(signal.aborted||version!==sequence){area.dispose();dispose(area.root);return;}
        field=area;
        if(origin){
          bankStart=event.pose;
          views=event.field.fixtures?.views ?? bankViews;
          cameraButton.hidden=false;
          const radius=event.field.coverRadius;
          if(remastered && Number.isFinite(radius) && radius>0 && radius===survey.radial?.layers?.[0]?.max){
            coverRadius=radius;
            showDistance();
            home.hidden=false;
          }
        }
        loaded.set(room.index,area.root);scene.add(area.root);
        dirty=true;
        return;
      }
      const mesh=await model(room.model,rank,false,undefined,arm?room:undefined);
      if(signal.aborted||version!==sequence)return;
      if(distant && !mesh)return;
      const obj=mesh||floorMesh(room);
      obj.userData.floorOnly=!mesh;
      if(distant)sightline.attach(obj,room);
      else {
        loaded.set(room.index,obj);scene.add(obj);
        if(mesh && !event.field)clearance?.attach(room.index,mesh);
      }
      dirty=true;
      const placements=(room.props||[]).map(prop=>model(prop.model,priority.prop,false,prop.localLighting?room:undefined,undefined,prop.originalStatic).then(item=>{
        if(!item||signal.aborted||(distant?!sightline.owns(obj):loaded.get(room.index)!==obj))return;
        const a=prop.matrix;
        item.matrixAutoUpdate=false;
        item.matrix.set(a[0],a[1],-a[2],a[3], a[4],a[5],-a[6],a[7], -a[8],-a[9],a[10],-a[11], 0,0,0,1);
        obj.add(item);
        dirty=true;
        return item;
      }));
      const receiver=!distant && mesh && cellWalls && queueShadows && cellWalls.get(room.index);
      if(receiver && placements.length)Promise.all(placements).then(props=>{
        if(signal.aborted || loaded.get(room.index)!==obj)return;
        queueShadows(room,props.filter(Boolean),()=>loaded.get(room.index)===obj,map=>{
          receiver.setFloor(map);
          dirty=true;
        });
      });
    }
  }

  function freeView(){
    if(!lock)return;
    lock=undefined;
    cameraButton.textContent='Free view';
    resize();
  }
  ui(home,'click',()=>{
    if(!preview || !coverRadius || !bankStart || !field || phase!=='ready' || signal.aborted)return;
    resetKeys();
    targets.dismiss();
    freeView();
    setPose(bankStart);
    here.copy(target);
    facing=yaw=bankStart.yaw;
    pitch=.14;
    canvas.focus({preventScroll:true});
  });
  ui(cameraButton,'click',()=>{
    if(!bankStart||!field)return;
    const next=views[views.indexOf(lock)+1];
    if(!next)freeView();
    else{
      resetKeys();
      lock=next;
      third=true;
      toggle.textContent='First person';
      cameraButton.textContent=lock.label;
      setPose(bankStart);
      here.copy(target);
      yaw=bankStart.yaw;
      pitch=remastered?.14:0;
      // Match the measured pilot's Y quaternion only in the lab poses.
      facing=2*Math.atan2(.8921695351600647,.45170068740844727);
      resize();
    }
    canvas.focus({preventScroll:true});
  });
  function switchCamera(){
    freeView();
    targets.dismiss();third=!third;facing=yaw;toggle.textContent=third?'First person':'Third person';
    dirty=true;
    canvas.focus({preventScroll:true});
  }
  toggle.textContent='First person';
  ui(toggle,'click',switchCamera);
  function stop() {
    const moving=held;
    if (moving) facing=yaw;
    held=false;
    lastInput='';
    pending=false;
    $('stop-moving').hidden=true;
    if (pose?.speed) { pose={...pose,speed:0}; dirty=true; }
    if (moving && !preview && phase==='ready' && !signal.aborted) {
      // Do not queue a stop behind a slow movement POST.
      const serial=++inputId;
      action({kind:'move',forward:0,right:0,run:false,yaw,inputId:serial}).catch(()=>{
        if (!signal.aborted && serial===inputId) status('Stop not confirmed. Movement input has expired.');
      });
    }
  }
  const {reset:resetKeys}=bindControls({ui,canvas,keys,targeting:targets,switchCamera,stop,
    ready:()=>!paused && phase==='ready' && Boolean(pose),
    turn({pan,tilt,turnPlayer}) {
      freeView();
      targets.interrupt();
      dirty=true;
      yaw=(yaw+pan)%tau;
      if(turnPlayer||!third)facing=yaw;
      pitch=tiltRange(pitch+tilt);
    },
    zoom(delta) {
      freeView();
      if (!remastered) {
        const next=nextChase(third?chase:0,delta,lens.stops);
        if(next)chase=next;
        if(Boolean(next)!==third)switchCamera();
        cameraDistance=lens.stops[chase];
      } else {
        if (!third) return;
        cameraDistance=clamp(cameraDistance+delta*0.005,1.3,5);
      }
      dirty=true;
    },
  });

  // Three owns restoration. A new device may no longer accept the
  // existing compressed maps. Do not mutate shared maps or replay entry
  // actions. End preview opens the normal chooser with the prior settings.
  if(preview && remastered && renderer && !outdoorPreview){
    let lost;
    ui(canvas,'webglcontextlost',event=>{
      event.preventDefault();
      lost=renderer.capabilities;
      paused='Graphics paused. Wait for recovery or choose End preview.';
      status(lastNotice);
      resetKeys();
      // Three replaces its attribute and VAO caches on restore, but the
      // old caches still listen to BufferGeometry.dispose. Detach them
      // now, while the context is lost. Scene clones share resources,
      // including floor masks and animated bones outside textureCache.
      const retired=new Set(),attempt=lost;
      function release(item){
        if(item && !retired.has(item)){
          retired.add(item);
          item.dispose();
        }
      }
      function retire(group){
        group?.traverse(node=>{
          release(node.geometry);
          release(node.skeleton?.boneTexture);
          release(node.material?.uniforms?.floorVisibility?.value);
        });
      }
      retire(scene);
      // Already-resolved models can live outside the current room.
      // Pending models never rendered and may resolve after recovery.
      for(const value of models.values())value.then(source=>{
        if(lost===attempt && !signal.aborted)retire(source?.group);
      });
      textures.releaseDevice();
      contact?.dispose();
      contact=undefined;
    });
    ui(canvas,'webglcontextrestored',()=>{
      if(!lost)return;
      // The renderer listener, registered first, replaces this object.
      const restored=renderer.capabilities!==lost;
      lost=undefined;
      if(!restored || !textures.canResume()){
        paused='Graphics changed. Choose End preview, then open the preview again.';
        status(lastNotice);
        return;
      }
      // Recheck MSAA and renderbuffer limits before reusing contact lighting.
      try{contact=createInteriorOcclusion(THREE,renderer,profile);}catch{contact=undefined;}
      paused='';
      status(lastNotice);
      resize();
    });
  }

  function controls(now,dt) {
    const input=movementInput(keys,yaw);
    if (!input.forward && !input.right) { if (held || pose.speed) stop(); return; }
    freeView();
    targets.interrupt();
    facing=input.yaw;
    held=true;
    $('stop-moving').hidden=false;
    if(preview){
      const next=walk(walkRooms,pose,input,dt,field?undefined:clearance);
      if(next.room!==pose.room){
        walking=false;
        subjects?.refresh(false);
        fetch('/api/preview',{method:'POST',headers:{'Content-Type':'application/json','X-Visual-Edition':profile.edition},
          body:JSON.stringify({room:next.room}),signal}).then(async res=>{
            if(!res.ok)throw Error('Preview room unavailable');
            const data=await res.json();
            if(!signal.aborted)await view({...data,pose:next});
          }).catch(()=>{walking=true;status('Could not load the next room.');});
      }
      setPose(next);
      return;
    }
    // Draw every turn immediately. While changing direction, send the
    // latest heading without waiting for the straight-line keepalive.
    const signature=[input.forward,input.right,input.run].join();
    const interval=input.yaw===lastYaw ? 145 : 32;
    if(pending || (signature===lastInput && now-lastMove<interval))return;
    lastMove=now;lastInput=signature;lastYaw=input.yaw;pending=true;
    const serial=++inputId;
    action({...input,inputId:serial}).then(()=>{
      if(notice.textContent===errors.clock)status('');
    }).catch(error=>{
      if(serial!==inputId || signal.aborted)return;
      status(errors[error.message] || 'Movement interrupted. Check your connection.');
      resetKeys();
    }).finally(()=>{if(serial===inputId)pending=false;});
  }
  function render(now){
    if(signal.aborted)return;
    frame=requestAnimationFrame(render);
    const dt=clamp((now-last)/1000,0,0.1);last=now;
    if(paused||!pose||!renderer)return;
    landscape?.animate(now);
    if(screens.advance(dt))dirty=true;
    if(phase==='ready'&&walking)controls(now,dt);
    if(doors && doors.step(pose,dt))dirty=true;
    if(!field&&!third&&!targets.active&&!objects.some(item=>item.kind!=='prop')&&!dirty&&!keys.size&&!pose.speed&&stride<0.001&&here.distanceToSquared(target)<0.000001)return;
    dirty=false;
    here.lerp(target,preview || !held ? 1 : 1-Math.exp(-dt*15));
    stride+=((pose.speed||0)>0 ? 1-stride : -stride)*Math.min(1,dt*10);
    animation+=dt*(pose.speed>2?11:7);
    player.position.copy(here);
    player.rotation.y=-facing;
    if(third)player.body?.animate?.(dt,pose.speed||0);
    animateActors(now,dt);
    targets.beforeCamera(walkRooms[targets.selected?.entity.room??pose.room]);
    player.visible=third;
    camera.position.copy(here);
    pitch=tiltRange(pitch);
    if(remastered)camera.position.y+=1.62+0.017*stride*Math.sin(animation*2);
    camera.rotation.set(pitch,-yaw,0,'YXZ');
    if(!remastered && !lock){
      zoom=third?chaseZoom(zoom,Math.max(pitch,cameraDistance)):0;
      const position=d=>chasePoint(yaw,pitch,d,lens.anchor);
      // The browser exposes walkable floors in this cell, so shorten the
      // boom before leaving a floor or passing beneath it. Preserve the
      // final partial step when the whole boom is clear.
      if(third && rooms.length){
        let safe=0;
        for(let step=.15;safe<zoom;step+=.15){
          const d=Math.min(step,zoom),[dx,dy,dz]=position(d);
          const aboveFloor=rooms.some(r=>{
            const h=floorAt(r.triangles,here.x+dx,here.y,-here.z-dz,d*.8+.5);
            return h!=null && here.y+dy>h+.25;
          });
          if(!aboveFloor)break;
          safe=d;
        }
        zoom=safe;
      }
      player.visible=third&&zoom>=lens.first&&Boolean(player.body);
      const [x,y,z]=player.visible ? position(zoom) : [0,lens.anchor[1],0];
      camera.position.x+=x;camera.position.y+=y;camera.position.z+=z;
    }else if(third && !lock){
      let follow=rooms.length?0:cameraDistance;
      const lift=clamp(0.26-pitch*0.7,0,0.48);
      const guard=!field && clearance;
      // A 0.22 m shell clearance encloses the 0.045 m near plane
      // and the intervals sampled by the existing chase boom.
      const free=!guard || guard.clear(camera.position.x,camera.position.y,camera.position.z);
      for(let d=0.2;free && rooms.length && d<cameraDistance;d+=0.15){
        const x=here.x-Math.sin(yaw)*d, z=-here.z-Math.cos(yaw)*d;
        if(!rooms.some(r=>floorAt(r.triangles,x,here.y,z,d*0.8+0.5)!=null))break;
        if(guard && !guard.clear(x,camera.position.y+lift*d,-z))break;
        follow=d;
      }
      player.visible=follow>0.6&&Boolean(player.body);
      camera.position.x-=Math.sin(yaw)*follow;
      camera.position.z+=Math.cos(yaw)*follow;
      camera.position.y+=lift*follow;
      camera.rotation.x=clamp(pitch-0.26,-1.2,1.2);
    }
    if(lock){
      player.visible=Boolean(player.body);
      applyBankView(camera,lock);
    }
    if(shadow){
      shadow.visible=player.visible;
      if(shadow.visible)shadow.userData.place(here,walkRooms[pose.room]);
    }
    if(now>nextRadar){radar(rooms,pose,yaw,objects,targets.selected?.entity);nextRadar=now+65;}
    // Use the actual horizontal follow distance after camera collision.
    // Built-in riverbank views share solid cattail clearance only.
    // Never change coverage in an operator-specified comparison pose.
    const bankPreset=Boolean(lock && views===bankViews);
    field?.update(now,remastered && third && player.visible && (!lock || bankPreset)
      ? Math.hypot(camera.position.x-here.x,camera.position.z-here.z) : 0,
      Boolean(remastered && preview && !third && !lock),bankPreset);
    if(sightline)sightline.update(camera);
    if(!contactActive || !contact || !contact.draw(scene,camera))renderer.render(scene,camera);
    targets.afterRender(now);
  }
  frame=requestAnimationFrame(render);
  function dispose(obj){
    obj?.traverse(shape=>{shape.geometry?.dispose();shape.material?.dispose();});
  }
  signal.addEventListener('abort',()=>{
    home.hidden=true;
    resetKeys();
    observer.disconnect();
    cancelAnimationFrame(frame);
    player.body?.release?.();
    for(const obj of actors.values())obj.body?.release?.();
    if(cellLights)cellLights.dispose();
    landscape?.dispose();
    field?.dispose();
    cameraButton.hidden=true;
    cameraButton.textContent='Free view';
    if(doors)doors.sync([]);
    if(sightline)sightline.clear();
    clearance?.reset();
    dispose(scene);
    if(contact)contact.dispose();
    if(cellWalls)for(const walls of cellWalls.values())walls.setFloor(null);
    screens.dispose();
    textures.dispose();
    for(const value of models.values())value.then(source=>dispose(source?.group));
    renderer?.dispose();renderer?.forceContextLoss();
    stage.replaceChildren();
    $('radar').getContext('2d').clearRect(0,0,288,288);
  },{once:true});
  return {
    model,
    previewOutfit(key) {
      if (preview && key) { previewKey=key; dress(player,key); }
    },
    pause() { resetKeys(); targets.dismiss(); targets.interrupt(); },
    phase(value) {
      phase=value;
      if(value!=='ready'){ subjects?.refresh(false); resetKeys(); targets.reset(); }
      if(value==='loading'){
        ++sequence;
        landscape?.dispose();landscape=undefined;
        if(cellWalls)for(const walls of cellWalls.values())walls.setFloor(null);
        for(const obj of loaded.values())scene.remove(obj);
        loaded.clear();
        clearance?.reset();
        if(sightline)sightline.clear();
        if(doors)doors.sync([]);
        nearby([]);
        pose=undefined;
      }
      if(value==='leaving')notice.textContent='Logging out… Keep this tab open until the server confirms.';
      else status(value==='ready'?'Loading 3D view…':'Connecting to the scene…');
    },
    environment() { void landscape?.refreshSky(); },
    receive(event) {
      if(event.type==='view')view(event).catch(()=>status('Could not load this room. Check the local client data.'));
      if(event.type==='nearby')nearby(event.objects,event.player);
      if(event.type==='pose'){
        setPose(event.pose,event.world);
        if(landscape && pose.room===0)landscape.step(pose.position)?.catch(()=>status('Could not refresh outdoor terrain.'));
      }
    },
  };
}

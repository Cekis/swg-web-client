import * as THREE from './three.module.js';
import { prepareRig, createActor } from './rig.js';
import { bindControls, movementInput } from './controls.js';
import { targeting } from './targeting.js';
import { MotionTrack } from './motion.js';
import { visualLoader, priority } from './visual-loader.js';
import { decodeDDS } from './dds.js';
import { walk, floorAt } from './navigation.js';

const $ = id => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;
const point = ([x,y,z]) => new THREE.Vector3(x,y,-z);
const bytes = text => Uint8Array.from(atob(text), ch => ch.charCodeAt(0));
const tau = Math.PI * 2;

function geometry(part) {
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
  for (const room of rooms) for(const tri of room.triangles){
    ctx.moveTo(tri[0],-tri[2]); ctx.lineTo(tri[3],-tri[5]); ctx.lineTo(tri[6],-tri[8]); ctx.closePath();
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

export function viewport({signal,preview,action,interact,bubbles,errors}) {
  const stage=$('stage'), notice=$('scene-notice'), toggle=$('camera-mode');
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-label','3D scene. WASD moves relative to the camera. Shift walks. Move the mouse to turn. Alt toggles the cursor. Click to target, right-click for actions. Tab cycles targets. E examines. I opens inventory. Escape stops movement and releases the mouse.');
  canvas.tabIndex=0;
  stage.replaceChildren(canvas);
  const ui = (target,event,fn,capture=false) => target.addEventListener(event,fn,{signal,capture});
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(71,1,0.045,280);
  scene.background=new THREE.Color(0x1b252c);
  scene.fog=new THREE.FogExp2(0x24303a,0.014);
  const player=new THREE.Group(), sun=new THREE.DirectionalLight(0xffdbb0,2.1);
  sun.position.set(15,25,14);
  const shadow=contactShadow();
  scene.add(new THREE.HemisphereLight(0xc5ddff,0x766655,1.85),new THREE.AmbientLight(0xfff2df,0.85),sun,player,shadow);
  let renderer, phase, walking, pose, frame, yaw=0, facing=0, pitch=0, third=true, animation=0, stride=0;
  let last=performance.now(), nextRadar=0, sequence=0, lastMove=0, lastInput='', lastYaw, held=false, pending=false, inputId=0;
  let cameraDistance=3.1, dirty=true;
  let rooms=[], walkRooms=[], objects=[], target=new THREE.Vector3(), here=new THREE.Vector3();
  const keys=new Set(), loaded=new Map(), models=new Map(), textures=new Map(), actors=new Map();
  const ring=contactShadow(true);
  scene.add(ring);
  const targets=targeting({THREE,ui,signal,canvas,camera,actors,loaded,here,ring,preview,send:action,interact,bubbles,
    redraw(){dirty=true;nextRadar=0;},
    look(obj) {
      const x=obj.position.x-here.x, z=here.z-obj.position.z;
      yaw=Math.atan2(x,z);
      const y=obj.position.y+(obj.labelHeight||1.75)*0.6-here.y-1.62;
      pitch=clamp(Math.atan2(y-(third?0.45:0),Math.hypot(x,z)+(third?cameraDistance:0))+(third?0.26:0),-1.28,1.28);
      dirty=true;
    },
  });
  const context=canvas.getContext('webgl2',{antialias:true,alpha:false});
  if (context) {
    renderer = new THREE.WebGLRenderer({canvas,context,antialias:true});
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  }
  function resize() {
    dirty=true;
    const {clientWidth:w,clientHeight:h}=stage;
    camera.aspect=w/Math.max(1,h); camera.updateProjectionMatrix();
    renderer?.setSize(w,h,false);
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  ui(window,'resize',resize);
  const status = msg => { if (!signal.aborted && phase!=='leaving') notice.textContent=msg; };
  const resource=visualLoader(signal);
  function texture(key,rank) {
    if (!key) return null;
    if(!textures.has(key)) textures.set(key, (async()=>{
      const image=decodeDDS(await resource(key,'texture',rank));
      const map=new THREE.DataTexture(image.pixels,image.width,image.height,THREE.RGBAFormat);
      map.colorSpace=THREE.SRGBColorSpace; map.wrapS=map.wrapT=THREE.RepeatWrapping;
      map.generateMipmaps=true; map.minFilter=THREE.LinearMipmapLinearFilter; map.magFilter=THREE.LinearFilter;
      map.anisotropy=4;map.needsUpdate=true;
      return map;
    })().catch(()=>null));
    return textures.get(key);
  }
  async function model(key,rank=priority.prop) {
    if(!key)return;
    if(!models.has(key))models.set(key,(async()=>{
      const data=await resource(key,'model',rank);
      const parts=data.parts||data;
      if(!parts.length)return;
      const rig=prepareRig(THREE,data);
      const meshes=await Promise.all(parts.map(async part=>{
        const map=await texture(part.texture,rank);
        const Material=part.lit ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial;
        const material=new Material({vertexColors:true,side:THREE.DoubleSide,map,
          color: part.color ?? (map ? 0xffffff : 0x877d70), alphaTest:part.cutout ? 0.42 : 0});
        // Two-color clothing uses the diffuse alpha channel as its dye mask.
        if(map && part.secondary!=null && !part.cutout){
          material.onBeforeCompile=shader=>{
            shader.uniforms.secondary={value:new THREE.Color(part.secondary)};
            shader.fragmentShader='uniform vec3 secondary;\n'+shader.fragmentShader.replace(
              '#include <map_fragment>',
              '#include <map_fragment>\ndiffuseColor.rgb = sampledDiffuseColor.rgb * mix(secondary, diffuse, sampledDiffuseColor.a);');
          };
          material.customProgramCacheKey=()=> 'dual-color';
        }
        const geo=geometry(part);
        if(part.lit)geo.computeVertexNormals();
        return new THREE.Mesh(geo,material);
      }));
      const group=new THREE.Group();
      group.add(...meshes);
      return {group,rig};
    })().catch(()=>null));
    const source=await models.get(key);
    if(!source||signal.aborted)return;
    return source.rig ? createActor(THREE,source.group.children,source.rig) : source.group.clone();
  }

  function place(node,item) {
    const [px,py,pz]=item.position;
    node.position.set(px,py,-pz);
    const [x,y,z,w]=item.rotation||[0,0,0,1];
    node.quaternion.set(-x,-y,z,w);
  }

  function dress(obj,key) {
    if(!key || obj.modelKey===key)return;
    obj.modelKey=key;
    const rank=obj===player ? priority.player : obj.entity?.kind==='prop' ? priority.prop : priority.actor;
    model(key,rank).then(body=>{
      if(signal.aborted || obj.modelKey!==key || !obj.parent){body?.release?.();return;}
      if(!body){
        if(obj===player)status('Character model unavailable. Check your local client archives.');
        return;
      }
      obj.body?.release?.();
      obj.clear().add(body);
      obj.body=body;
      dirty=true;
    });
  }

  let previewKey;
  function nearby(items,playerKey) {
    dirty=true;
    const now=performance.now();
    dress(player,previewKey || playerKey);
    objects=items;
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
        if(item.kind==='actor'){
          obj.shadow=contactShadow();
          scene.add(obj.shadow);
        }
        if(preview && item.route)obj.patrol={route:item.route,start:now,next:now+200};
      }
      obj.entity=item;
      if(obj.motion)obj.motion.push(item,now);
      else place(obj,item);
      dress(obj,item.model);
    }
    targets.reconcile();
  }

  function animateActors(now,dt) {
    for(const item of objects){
      const obj=actors.get(item.id);
      if(!obj.motion)continue;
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

  function setPose(value,world) {
    dirty=true;
    pose=held ? value : {...value,speed:0};
    target.copy(point(pose.position));
    $('coordinates').textContent=(world || pose.position).map(n=>n.toFixed(1)).join(' / ');
  }
  async function view(event) {
    resize();
    const version=++sequence;
    const first=!pose || event.corrected;
    setPose(event.pose,event.world);
    if(first){here.copy(target);facing=yaw=pose.yaw;pitch=0.14;}
    rooms=event.rooms; walkRooms=[];
    for(const room of rooms)walkRooms[room.index]=room;
    walking=false;
    $('room-name').textContent=event.area;
    status('Loading '+event.area+'…');
    for(const [id,obj] of loaded) if(!rooms.some(r=>r.index===id)){
      scene.remove(obj); loaded.delete(id);
    }
    if (!renderer) {
      status('3D graphics unavailable. Enable WebGL 2 in this browser.');
      return;
    }
    // Start the occupied room before fan-out from nearby actors. Its
    // textures inherit the same priority when the mesh finishes loading.
    const current=rooms.find(room=>room.index===pose.room);
    const ready=current && loadRoom(current,priority.room);
    nearby(event.objects,event.player);
    if (!current) {
      status('No walkable room for this location. Showing nearby objects.');
      return;
    }
    await ready;
    if(signal.aborted||version!==sequence)return;
    walking=preview||event.walkable;
    status(!walking ? errors.noFloor : loaded.get(current.index)?.userData.floorOnly ?
      'Showing collision geometry. Check the full SWG client folder.' :
      event.corrected ? 'Position updated by the game server.' : '');
    for(const room of rooms) {
      if(signal.aborted||version!==sequence)return;
      if(room!==current)await loadRoom(room,priority.adjacent);
    }

    async function loadRoom(room,rank) {
      if(loaded.has(room.index))return;
      const mesh=await model(room.model,rank);
      if(signal.aborted||version!==sequence)return;
      const obj=mesh||floorMesh(room);
      obj.userData.floorOnly=!mesh;
      loaded.set(room.index,obj);scene.add(obj);
      dirty=true;
      for(const prop of room.props || [])model(prop.model).then(item=>{
        if(!item||signal.aborted||loaded.get(room.index)!==obj)return;
        const a=prop.matrix;
        item.matrixAutoUpdate=false;
        item.matrix.set(a[0],a[1],-a[2],a[3], a[4],a[5],-a[6],a[7], -a[8],-a[9],a[10],-a[11], 0,0,0,1);
        obj.add(item);
        dirty=true;
      });
    }
  }

  function switchCamera(){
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
    ready:()=>phase==='ready' && Boolean(pose),
    turn({pan,tilt,turnPlayer}) {
      targets.interrupt();
      dirty=true;
      yaw=(yaw+pan)%tau;
      if(turnPlayer||!third)facing=yaw;
      pitch=clamp(pitch+tilt,-1.29,1.29);
    },
    zoom(delta) {
      if (!third) return;
      cameraDistance=clamp(cameraDistance+delta*0.005,1.3,5);
      dirty=true;
    },
  });

  function controls(now,dt) {
    const input=movementInput(keys,yaw);
    if (!input.forward && !input.right) { if (held || pose.speed) stop(); return; }
    targets.interrupt();
    facing=input.yaw;
    held=true;
    $('stop-moving').hidden=false;
    if(preview){
      const next=walk(walkRooms,pose,input,dt);
      if(next.room!==pose.room){
        walking=false;
        fetch('/api/preview',{method:'POST',headers:{'Content-Type':'application/json'},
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
    if(!pose||!renderer)return;
    if(phase==='ready'&&walking)controls(now,dt);
    if(!third&&!targets.active&&!objects.some(item=>item.kind!=='prop')&&!dirty&&!keys.size&&!pose.speed&&stride<0.001&&here.distanceToSquared(target)<0.000001)return;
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
    camera.position.y+=1.62+0.017*stride*Math.sin(animation*2);
    camera.rotation.set(pitch,-yaw,0,'YXZ');
    if(third){
      let follow=rooms.length?0:cameraDistance;
      for(let d=0.2;rooms.length && d<cameraDistance;d+=0.15){
        const x=here.x-Math.sin(yaw)*d, z=-here.z-Math.cos(yaw)*d;
        if(!rooms.some(r=>floorAt(r.triangles,x,here.y,z,d*0.8+0.5)!=null))break;
        follow=d;
      }
      player.visible=follow>0.6&&Boolean(player.body);
      camera.position.x-=Math.sin(yaw)*follow;
      camera.position.z+=Math.cos(yaw)*follow;
      camera.position.y+=clamp(0.26-pitch*0.7,0,0.48)*follow;
      camera.rotation.x=clamp(pitch-0.26,-1.2,1.2);
    }
    shadow.visible=player.visible;
    if(shadow.visible)shadow.userData.place(here,walkRooms[pose.room]);
    if(now>nextRadar){radar(rooms,pose,yaw,objects,targets.selected?.entity);nextRadar=now+65;}
    renderer.render(scene,camera);
    targets.afterRender(now);
  }
  frame=requestAnimationFrame(render);
  function dispose(obj){
    obj?.traverse(shape=>{shape.geometry?.dispose();shape.material?.dispose();});
  }
  signal.addEventListener('abort',()=>{
    resetKeys();
    observer.disconnect();
    cancelAnimationFrame(frame);
    player.body?.release?.();
    for(const obj of actors.values())obj.body?.release?.();
    dispose(scene);
    for(const value of textures.values())value.then(map=>map?.dispose());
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
      if(value!=='ready'){ resetKeys(); targets.reset(); }
      if(value==='loading'){
        ++sequence;
        for(const obj of loaded.values())scene.remove(obj);
        loaded.clear();
        nearby([]);
        pose=undefined;
      }
      if(value==='leaving')notice.textContent='Logging out… Keep this tab open until the server confirms.';
      else status(value==='ready'?'Loading 3D view…':'Connecting to the scene…');
    },
    receive(event) {
      if(event.type==='view')view(event).catch(()=>status('Could not load this room. Check the local client data.'));
      if(event.type==='nearby')nearby(event.objects,event.player);
      if(event.type==='pose')setPose(event.pose,event.world);
    },
  };
}

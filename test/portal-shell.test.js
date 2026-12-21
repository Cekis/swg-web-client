import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {previewSightline} from '../lib/scene.js';
import {portalShell} from '../public/navigation.js';

function fixture(){
  const assets={edition:'hd',overlay:{library:'full'},sourceFor:k=>k};
  const rooms=Array.from({length:45},(_,index)=>({index}));
  for(const [index,name,links] of [[7,'intersection1',[6,9,11,8]],[11,'hall3',[7,12]],[8,'caveroom1',[7]]]){
    const model='prelit:appearance/mesh/poi_all_bunker_mad_bio_s01_r'+index+'_'+name+'_mesh_r'+index+'.msh';
    rooms[index]={index,name,model,links,lights:[{energy:index}],fog:{enabled:true},
      doors:[{}],triangles:[{}],props:[{previewModel:'unverified',localLighting:true},
        {previewModel:'sector:appearance/thm_dant_jedi_temple_pillar.apt',matrix:[index],localLighting:true}]};
  }
  return {rooms,assets};
}
test('A verified far cell carries its own light rig, with no expansion of floor, links or targeting',()=>{
  const {rooms,assets}=fixture(),before=structuredClone(rooms);
  for(const [from,to] of [[11,8],[8,11]]){
    const far=previewSightline(assets,rooms,from);
    assert.equal(far.index,to);
    assert.equal(far.lights,rooms[to].lights);
    assert.equal(far.fog,rooms[to].fog);
    assert.deepEqual(far.props.map(p=>p.matrix[0]),[to]);
    for(const k of ['links','triangles','doors','objects','actors'])assert(!(k in far));
  }
  assert.deepEqual(rooms,before);
  assert(!previewSightline(assets,rooms,7));
  assert(!previewSightline(assets,rooms,27));
  for(const mutate of [
    a=>a.edition='historical', a=>a.overlay.library='starter', a=>delete a.overlay,
    (_,r)=>r[8].model='wrong', (_,r)=>r[7].links=[11], (_,r)=>r[8].lights=[],
    (_,r)=>r[8].fog.enabled=false, (_,r)=>r[11].links.push(8), (_,r)=>r.length=44
  ]){
    const {assets:a,rooms:r}=fixture();
    mutate(a,r);assert(!previewSightline(a,r,11));
  }
});
test('Frustum gating tracks actual camera direction and old occupants cannot take new placements',()=>{
  const scene=new THREE.Scene(),view=portalShell(THREE,scene),cam=new THREE.PerspectiveCamera(71,16/9,.045,280);
  const {assets,rooms}=fixture(),room=previewSightline(assets,rooms,11);
  const mesh=new THREE.Group(),other=new THREE.Group();
  view.update(cam);assert.equal(scene.children.length,0);
  view.attach(mesh,room);assert(view.owns(mesh));
  cam.position.set(-76,-16,76);view.update(cam);assert(mesh.visible);
  cam.rotation.y=Math.PI;view.update(cam);assert(!mesh.visible);
  view.attach(other,room);
  assert(!view.owns(mesh));assert(view.owns(other));assert.equal(scene.children.length,1);
  view.clear();view.clear();view.update(cam);
  assert(!view.owns(other));assert.equal(scene.children.length,0);
});

import {trimPortalArm,portalArmPart} from '../public/navigation.js';
test('side passages are frustum gated independently and never enter the walk graph',()=>{
  const {rooms,assets}=fixture();
  for(const index of [6,9]){
    const name='transition'+(index===6?2:3);
    rooms[index]={index,links:[7],name,lights:[{energy:index}],fog:{enabled:true},
      model:'prelit:appearance/mesh/poi_all_bunker_mad_bio_s01_r'+index+'_'+name+'_mesh_r'+index+'.msh'};
  }
  const before=structuredClone(rooms);
  const room=previewSightline(assets,rooms,11);
  assert.deepEqual(rooms,before);
  assert.deepEqual(room.sides.map(s=>s.index),[6,9]);
  const scene=new THREE.Scene(),view=portalShell(THREE,scene);
  const camera=new THREE.PerspectiveCamera(50,1,.045,280);
  const a=new THREE.Group(),b=new THREE.Group(),c=new THREE.Group();
  view.attach(a,room);view.attach(b,room.sides[0]);view.attach(c,room.sides[1]);
  camera.position.set(-76,-16,75);
  camera.lookAt(-70,-16,68);view.update(camera);
  assert(b.visible && !c.visible);
  camera.lookAt(-82,-16,68);view.update(camera);
  assert(!b.visible && c.visible);
  view.clear();assert.equal(scene.children.length,0);
  rooms[6].model='unexpected';
  assert.deepEqual(previewSightline(assets,rooms,11).sides.map(s=>s.index),[9]);
});
test('side passages keep whole facing and boundary triangles, with both SWG Z signs',()=>{
  for(const axis of [0,2])for(const sign of [-1,1]){
    const room={index:11,center:[0,0,0],arm:{axis,sign}};
    const coords=[-5,-4,-2,-1,1,2,4,6,7,7,8,9].flatMap(v=>axis===0?[sign*v,0,0]:[0,0,-sign*v]);
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(coords,3));
    g.setIndex(Array.from({length:12},(_,i)=>i));
    const old=g.index;
    assert(trimPortalArm(THREE,g,room));assert.equal(old.count,12);
    assert.deepEqual(Array.from(g.index.array),[3,4,5,6,7,8]);
    g.setIndex([0,1,2]);assert(!trimPortalArm(THREE,g,room));
  }
});

test('Hall 6 loads only the two exposed cave mouths, keeping Cave Cage 1 out of the scene',()=>{
  const {rooms,assets}=fixture();
  for(const [index,links] of [[19,[12,20]],[20,[19,21,23,24]],[21,[20]],[23,[20]],[24,[20]]]){
    const name='room'+index,model='prelit:appearance/mesh/poi_all_bunker_mad_bio_s01_r'+index+'_'+name+'_mesh_r'+index+'.msh';
    rooms[index]={index,name,links,model,lights:[{energy:index}],fog:{enabled:true}};
  }
  const start=structuredClone(rooms);
  const shell=previewSightline(assets,rooms,19);
  assert.deepEqual(rooms,start);
  assert.deepEqual([shell,...shell.sides].map(s=>[s.index,s.arm.axis,s.arm.sign]),[[24,0,-1],[21,0,1]]);
  assert(!previewSightline(assets,rooms,23));
  assert(!previewSightline(assets,rooms,21).arm);
  assert.deepEqual(previewSightline(assets,rooms,21).sides.map(r=>r.index),[19]);
  rooms[24].fog.enabled=false;
  assert(!previewSightline(assets,rooms,19));
});

test('the Transition 5 cave side includes only the verified detail grate',()=>{
  const part={texture:'main',wall:{kind:'detail',cell:24,detail:'dirt',uv:'secondary'}};
  const room={index:24};
  assert(portalArmPart(room,part,3));
  for(const i of [0,2,4,10,11,12,13])assert(!portalArmPart(room,part,i));
  for(const wall of [{uv:''},{detail:null},{cell:21},{kind:'pane'}]){
    assert(!portalArmPart(room,{...part,wall:{...part.wall,...wall}},3));
  }
  for(const attr of [{texture:null},{cutout:true},{blend:true}])assert(!portalArmPart(room,{...part,...attr},3));
  assert(!portalArmPart({index:21},{...part,wall:{...part.wall,cell:21}},3));
  for(const kind of ['simple','alpha','lamp']){
    assert(portalArmPart({index:6},{wall:{cell:6,kind}},3));
    assert(!portalArmPart(room,{wall:{cell:6,kind}},3));
  }
});

test('a remote cell cannot show when the player faces away from the first portal',()=>{
  const scene=new THREE.Scene(),view=portalShell(THREE,scene),camera=new THREE.PerspectiveCamera(40,1,.045,280);
  const inner=new THREE.Group();
  const target={index:3,center:[0,0,10],extent:[2,2,0],entry:{center:[0,0,1],extent:[.5,1,0]}};
  view.attach(inner,target);view.update(camera);assert(inner.visible);
  camera.position.set(5,0,0);camera.lookAt(0,0,-10);
  view.update(camera);assert(!inner.visible);
  camera.position.set(0,0,-.99);camera.lookAt(0,0,-10);
  view.update(camera);assert(inner.visible);
  view.clear();assert(!view.owns(inner));
});

test('request a passage at most once, including a deferred request across a transition',()=>{
  const scene=new THREE.Scene(),view=portalShell(THREE,scene),camera=new THREE.PerspectiveCamera(60,1,.045,280);
  const room={index:35,center:[0,0,12],extent:[2,2,0],entry:{center:[0,0,4],extent:[1,1,0]}};
  let requests=0;
  camera.rotation.y=Math.PI;
  view.defer(room,()=>requests++);view.update(camera);
  assert.equal(requests,0);
  view.clear();camera.rotation.y=0;view.update(camera);
  assert.equal(requests,0);
  view.defer(room,()=>requests++);view.update(camera);view.update(camera);
  assert.equal(requests,1);
  view.clear();
});

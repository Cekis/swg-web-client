import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {previewDoors, portalShell} from '../public/navigation.js';

test('return visits reuse a still open second gate only until the panels close',async()=>{
  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(65,1,.045,280);
  const load=async()=>{
    const part=new THREE.Mesh();
    part.material.defines={AK_CELL_DETAIL:1};
    return new THREE.Group().add(part);
  };
  const doors=previewDoors(scene,load,()=>{}),viewer=portalShell(THREE,scene,doors);
  const panel={id:4,other:8,model:'panel',matrix:[1,0,0,0,0,1,0,0,0,0,1,20]};
  const rooms=[{index:5,doors:[panel]}];
  const target={index:8,heldDoor:4,center:[0,0,20],extent:[1,2,0],
    entry:{center:[0,0,1],extent:[1,2,0]}};
  const actor={room:3,position:[0,0,0]};
  const mesh=new THREE.Group();
  let count=0;
  doors.sync(rooms,actor);
  await Promise.resolve();
  viewer.defer(target,()=>{count++;viewer.attach(mesh,target)});
  viewer.update(camera);
  assert.equal(count,0);
  doors.sync(rooms,{room:5,position:[0,0,2]});
  doors.sync(rooms,actor);
  assert(doors.open(4));
  viewer.update(camera);
  assert.equal(count,1);
  assert(mesh.visible);
  doors.step({room:3,position:[0,0,-30]},.15);
  viewer.update(camera);
  assert(!mesh.visible);
  doors.sync([],actor);
  assert(!doors.open(4));
  viewer.clear();
  assert.equal(scene.children.length,0);
});

test('a remote shell with a door cannot load without a door observer',()=>{
  const viewer=portalShell(THREE,new THREE.Scene());
  const gate={center:[0,0,2],extent:[1,1,0]};
  const target={index:2,heldDoor:0,...gate,entry:gate};
  viewer.defer(target,()=>assert.fail('absent door'));
  viewer.update(new THREE.PerspectiveCamera(65,1,.045,280));
});

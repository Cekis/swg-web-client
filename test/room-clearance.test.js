import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {walk,roomClearance} from '../public/navigation.js';

const room = {index:1,links:[],triangles:[[-4,0,-4,-4,0,4,4,0,4],[-4,0,-4,4,0,4,4,0,-4]]};
const actor = {room:1,position:[0,0,0],yaw:0};
function go(start,guard,forward=1,right=0){
  return walk([,room],start,{forward,right,yaw:0,run:true},.15,guard);
}
function wall(x0=-2,x1=2,z=-.35,low=0,high=3){
  const geometry=new THREE.BufferGeometry();
  const a=[x0,low,z,x1,low,z,x0,high,z,x1,high,z];
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(a,3));
  geometry.setIndex([0,1,2,1,3,2]);
  return new THREE.Mesh(geometry,{uniforms:{wallTexture:1},depthWrite:true});
}
test('the opaque shell bounds motion in both directions with reflected Z and without changing its buffer',()=>{
  const g=roomClearance(THREE),segment=wall(),indices=segment.geometry.index.array.slice();
  g.attach(1,new THREE.Group().add(segment));
  assert(go(actor).position[2]>.35);
  const stopped=go(actor,g);
  assert(stopped.position[2]>0 && stopped.position[2]<.14);
  assert(go(stopped,g).blocked);
  assert(go({...actor,position:[0,0,.7]},g,-1).position[2]>.56);
  assert(go(stopped,g,1,1).position[0]>.3);
  assert.deepEqual(segment.geometry.index.array,indices);
  assert.deepEqual(actor.position,[0,0,0]);
});
test('an open 1.8 m passage retains a central lane and rejects a glancing corner',()=>{
  const g=roomClearance(THREE);
  g.attach(1,new THREE.Group().add(wall(-2,-.9),wall(.9,2)));
  for(const x of [-.67,0,.67]){
    const p={...actor,position:[x,0,0]};
    assert.deepEqual(go(p,g),go(p));
  }
  assert(go({...actor,position:[.81,0,0]},g).position[2]<.2);
  assert(!g.clear(.86,1.6,-.4));
  assert(g.clear(.62,1.6,-.4));
});
test('only the current visible shell participates, without alpha, hidden panels, props or retained doors',()=>{
  const g=roomClearance(THREE);
  const alpha=wall(),off=wall(),prop=wall(),cut=wall();
  alpha.material.transparent=true;off.visible=false;
  prop.material.uniforms={};cut.material.defines={CUT:1};
  g.attach(1,new THREE.Group().add(alpha,off,prop,cut));
  assert.deepEqual(go(actor,g),go(actor));
  g.attach(2,new THREE.Group().add(wall()));
  assert(!g.clear(0,1.7,-.3));g.remove(2);
  assert.deepEqual(go(actor,g),go(actor));
  g.attach(3,new THREE.Group().add(wall(-2,2,-.35,.9,1.2)));
  assert(go(actor,g).position[2]<.14);
  g.reset();
  assert.deepEqual(go(actor,g),go(actor));
});
test('a newly loaded wall allows retreat from an overlap, not crossing through it',()=>{
  const g=roomClearance(THREE);
  g.attach(1,new THREE.Group().add(wall()));
  const near={...actor,position:[0,0,.32]};
  assert(go(near,g).blocked);
  assert(go(near,g,-1).position[2]<0);
});
test('nonfinite and extreme bounds cannot expand an unbounded triangle grid',()=>{
  const g=roomClearance(THREE);
  for(const x of [NaN,Infinity,1e20]){
    g.attach(1,new THREE.Group().add(wall(-1,x)));
    assert.deepEqual(go(actor,g),go(actor));
  }
});

import test from 'node:test';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const url=new URL('../public/rori-radial.js',import.meta.url).href;
const hook=registerHooks({resolve(specifier,ctx,next){
  if(ctx.parentURL===url&&specifier==='./three.module.js')
    return {url:import.meta.resolve('three'),shortCircuit:true};
  return next(specifier,ctx);
}});
const {buildRadial}=await import(url).finally(()=>hook.deregister());

async function scene({hd=true,radius=64,distances=[4,8,12,50,56]}={}){
  const layers=[{min:0,max:hd?64:32,count:distances.length,angle:0},{min:100,max:512,count:1,angle:0}];
  const sets=[distances,[193]].map((list,index)=>{
    const rows=list.map(x=>[x,0,0,0,1,0,0,1,0,1,0,0,1,1,1,1,1,0,.05,.3]);
    return {index,count:rows.length,texture:'key'+index,ref:0,rows,
      points:Buffer.from(new Float32Array(rows.flat()).buffer).toString('base64')};
  });
  const field={coverRadius:radius,sky:{phases:{}},survey:{origin:[6328,75,6422],layers:{lights:{},horizon:{}},
    radial:{version:hd?2:1,layers,sets}}};
  const surface={step:2,reversed:true,half:192,water:0,height:()=>0};
  const camera=new THREE.PerspectiveCamera(),group=new THREE.Group();
  const cards=await buildRadial({field,group,camera,surface,signal:new AbortController().signal,
    profile:{hd,directionalShadows:hd,planarReflection:hd},texture:async()=>new THREE.Texture()});
  const mesh=group.children.find(m=>m.renderOrder===1);
  const g=mesh.geometry, data=g.attributes.anchor.data;
  const states=()=>Array.from({length:g.instanceCount},(_,i)=>[g.attributes.anchor.getX(i),g.attributes.stem?.getW(i)]);
  return {cards,mesh,g,data,states,camera};
}

test('Only a fully crossed close pair splits, with matching UV data on both child submissions',async()=>{
  const {cards,mesh,g,data,states,camera}=await scene();
  assert.equal(mesh.material.defines.RORI_PAIR,1);
  assert.match(mesh.material.vertexShader,/cross\(first,rise\)/);
  assert.match(mesh.material.fragmentShader,/cardUV.x>=.5/);
  assert.deepEqual(states().slice(-7),[[12,-1],[12,1],[8,-1],[8,1],[4,2],[4,-1],[4,3]]);
  const start=(g.instanceCount-3)*32;
  const row=i=>data.array.slice(start+i*32,start+i*32+31);
  assert.deepEqual(row(0),row(1));
  assert.deepEqual(row(1),row(2));
  const before=states();
  camera.position.x=-5;
  cards.update(camera);
  assert(!states().some(([,tag])=>tag>1));
  camera.position.x=0;
  cards.update(camera);
  assert.deepEqual(states(),before);
  cards.dispose();
});

test('A densely occupied buffer keeps every primary and sibling, Historical and unsupported feeds stay ordinary',async()=>{
  const full=await scene({distances:[1,2,3,4]});
  assert.deepEqual(full.states().map(([,t])=>t),[0,2,-1,3,-1,1,-1,1,-1,1]);
  assert.equal(full.g.instanceCount,full.data.count);
  full.cards.dispose();
  for(const args of [{hd:false},{radius:32}]){
    const {mesh,states,cards}=await scene(args);
    assert(!mesh.material.defines.RORI_PAIR);
    assert(!states().some(([,v])=>v>1));
    cards.dispose();
  }
});

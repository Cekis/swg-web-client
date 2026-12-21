import {registerHooks} from 'node:module';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const url=new URL('../public/rori-radial.js',import.meta.url).href;
const hook=registerHooks({resolve(s,ctx,next){
  if(ctx.parentURL===url && s==='./three.module.js')
    return {url:import.meta.resolve('three'),shortCircuit:true};
  return next(s,ctx);
}});
let buildRadial;
try{({buildRadial}=await import(url));}finally{hook.deregister();}

async function trial({hd=true,mirror=true,support=true,water=0,reach=64}={}){
  // Deep, fully emerged, anchored underwater with dry tops, then a dry
  // anchor whose left edge dips below the surface after the slope fit.
  const row=(x,y,n=0)=>[x,y,0,n,Math.sqrt(1-n*n),0,0,1,0,1,0,0,1,1,1,2,1,1,.12,.2];
  const sets=[[row(5,-3),row(6,1),row(7,-.5),row(8,.06,.7)],[row(180,2)]].map((rows,index)=>({
    texture:'main'+index,index,count:rows.length,ref:0,rows,
    points:Buffer.from(new Float32Array(rows.flat()).buffer).toString('base64')
  }));
  const layers=[{min:0,max:reach,count:4,angle:0},{min:100,max:512,count:1,angle:0}];
  const field={survey:{radial:{version:hd?2:1,layers,sets},layers:{lights:{},horizon:support}},sky:{phases:{}}};
  const surface={reversed:()=>true,step:2,half:192,water,height:()=>NaN};
  const group=new THREE.Group(),camera=new THREE.PerspectiveCamera();
  const cards=await buildRadial({field,surface,camera,group,
    texture:async()=>new THREE.Texture(),signal:new AbortController().signal,profile:{hd,planarReflection:mirror}});
  const ids=()=>group.children.map(({geometry:g})=>
    Array.from({length:g.instanceCount},(_,i)=>g.getAttribute('anchor').getX(i)));
  const shaders=()=>group.children.map(m=>[m.material.vertexShader,m.material.fragmentShader]);
  return {cards,group,camera,ids,shaders};
}

test('waterline clip requires a measured HD plane and a planar reflection',async()=>{
  for(const options of [{hd:false},{support:false},{reach:32},{water:2},{mirror:false}]){
    const scene=await trial(options);
    for(const [,shader] of scene.shaders())assert.ok(!shader.includes('sampleInfo.z'));
    if(options.hd!==false){
      assert.deepEqual(scene.ids(),[[7,7,5,5],[180,8,8,6,6]]);
      if(!options.reach)assert.deepEqual(scene.cards.reflectCards(scene.ids),[[],[180]]);
    }
    scene.cards.dispose();
  }
});

test('waterline cards separate wet feet and emerged tips without changing the underlying record',async()=>{
  const {group,cards,camera,ids,shaders}=await trial();
  const main=[[8,8,7,7,5,5],[180,8,8,7,7,6,6]];
  assert.deepEqual(ids(),main);
  const [below,above]=group.children;
  assert.equal(below.renderOrder,-1);assert.equal(above.renderOrder,1);
  const buffers=group.children.map(m=>m.geometry.getAttribute('anchor').data);
  const data=(lane,index)=>buffers[lane].array.slice(index*32,index*32+32);
  for(let i=0;i<4;i++)assert.deepEqual(data(0,i),data(1,i+1));
  const [[,wet],[,air]]=shaders();
  assert.ok(wet.includes('sampleInfo.z==0. && airToSurface.y+cameraPosition.y>=0.'));
  assert.ok(air.includes('sampleInfo.z==0. && airToSurface.y+cameraPosition.y<0.'));
  assert.ok(air.indexOf('sampleCard()*diffuse')<air.indexOf('airToSurface.y+cameraPosition.y'));
  const saved=buffers.map(d=>d.array.slice());
  assert.throws(()=>cards.reflectCards(()=>{
    assert.deepEqual(ids(),[[],main[1]]);
    throw Error('interrupted');
  }),/interrupted/);
  assert.deepEqual(ids(),main);
  assert.deepEqual(buffers.map(d=>d.array),saved);
  camera.position.set(3,1,4);cards.update();
  camera.position.set(0,0,0);cards.update();
  assert.deepEqual(ids(),main);
  cards.dispose();assert.equal(group.children.length,0);
});

import {test} from 'node:test';
import {registerHooks} from 'node:module';
import * as THREE from 'three';
import assert from 'node:assert/strict';

async function scene({hd=true,horizon=true,ref=1,farCards=true,farMin=100,canopyEntrance}={}){
  const url=new URL('../public/rori-radial.js',import.meta.url).href;
  const hook=registerHooks({resolve(s,c,n){
    if(c.parentURL===url&&s==='./three.module.js')return {url:import.meta.resolve('three'),shortCircuit:true};
    return n(s,c);
  }});
  let buildRadial;
  try{({buildRadial}=await import(url));}finally{hook.deregister();}
  const layers=[{min:0,max:hd?64:32,count:1,angle:75},{min:farMin,max:512,count:1,angle:75}];
  const sets=[12,0].map((x,index)=>{
    const rows=[[x,1,0,0,1,0,0,1,0,1,0,0,1,1,1,2,2,0,0,1]];
    const points=Buffer.from(new Float32Array(rows.flat()).buffer).toString('base64');
    return {texture:'set'+index,index,ref:index?ref:1,count:1,points,rows};
  });
  const field={survey:{radial:{version:hd?2:1,layers,sets},layers:{horizon,lights:{}}},sky:{phases:{}}};
  const group=new THREE.Group(),camera=new THREE.PerspectiveCamera();
  const surface={step:2,half:192,water:0,reversed:true,height:()=>1};
  const cards=await buildRadial({field,surface,group,camera,profile:{hd},farCards,canopyEntrance,
    signal:new AbortController().signal,texture:async()=>new THREE.Texture()});
  const g=group.children[0].geometry;
  function sample(d,r=d){
    camera.position.set(d,1,0);
    cards.update(camera,{x:r,z:0});
    if(!g.instanceCount||!g.attributes.shape.getZ(0))return 0;
    return g.attributes.stem?.getZ(0)??1;
  }
  return {cards,g,sample};
}
test('HD crowns ease across the entrance and both far boundaries with no radius extension',async()=>{
  const {sample,cards}=await scene();
  assert.equal(sample(100),0);
  let prev=0;
  for(let i=1;i<=212;i++){
    const a=sample(100+i*.25);
    assert.ok(a>=prev&&a-prev<=.25*1.2/21+1e-6);
    prev=a;
  }
  assert.equal(prev,1);
  assert.equal(sample(476),1);
  assert.equal(sample(509,512),0);
  assert.equal(sample(509,511),sample(511,509));
  assert.equal(sample(512,509),0);
  assert.equal(sample(300,513),0);
  assert.equal(sample(513,300),0);
  cards.dispose();
});
test('HD trial is isolated to the measured lane and keeps near data',async()=>{
  const a=await scene(),b=await scene({canopyEntrance:false});
  const other=await Promise.all([{horizon:false},{ref:12},{farMin:98}].map(scene));
  for(const c of other)for(const d of [110,125,144,155,200,511])assert.equal(c.sample(d),b.sample(d));
  assert.ok(a.sample(509,512)<b.sample(509,512));
  assert.ok(Array.from({length:36},(_,i)=>a.sample(110+i)>b.sample(110+i)).some(Boolean));
  a.sample(0);b.sample(0);
  assert.equal(a.g.instanceCount,2);
  for(const c of other.concat(b)){
    c.sample(0);
    assert.deepEqual(c.g.attributes.anchor.data.array.slice(0,64),a.g.attributes.anchor.data.array.slice(0,64));
  }
  const noFar=await scene({farCards:false});
  assert.equal(noFar.sample(250),0);
  for(const c of [a,b,noFar,...other])c.cards.dispose();
});
test('Historical uses its original attribute layout and ring membership',async()=>{
  const a=await scene({hd:false}),b=await scene({hd:false,canopyEntrance:false});
  assert.equal(a.g.attributes.stem,undefined);
  for(const d of [110,144,511,513]){
    assert.equal(a.sample(d),b.sample(d));
    assert.deepEqual(a.g.attributes.anchor.data.array,b.g.attributes.anchor.data.array);
  }
  a.cards.dispose();b.cards.dispose();
});

import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import * as THREE from 'three';

const url=new URL('../public/rori-radial.js',import.meta.url).href;
const hook=registerHooks({resolve(s,ctx,next){
  if(s==='./three.module.js' && ctx.parentURL===url)
    return {url:import.meta.resolve('three'),shortCircuit:true};
  return next(s,ctx);
}});
let buildRadial;
try{({buildRadial}=await import(url));}finally{hook.deregister();}

const row=(x,z,y=1,phase=2)=>[x,y,z,0,1,0,0,1,0,1,0,0,.5,.6,.7,1,.75,phase,.05,.2];
const set=(rows,baked=true,index=0)=>({index,baked,rows,texture:'set'+index,ref:0,count:rows.length,
  points:Buffer.from(new Float32Array(rows.flat()).buffer).toString('base64')});

async function scene({hd=true,fan=true,land=1,range=64,neighbor=false,reverse=false}={}){
  const roots=[row(.1,1),row(1,1),row(.1,5,1,-7.9),row(.1,9,-1),row(58.1,1)];
  const others=[row(2.1,5)];
  if(neighbor)others.push(row(-.5,1));
  const sets=[set(roots),set(others,false),set([row(200,1)],true,1)];
  if(reverse)sets.reverse();
  const layers=[{min:0,max:range,count:roots.length+others.length,angle:0},{min:100,max:512,count:1,angle:0}];
  const field={survey:{radial:{version:hd?2:1,layers,sets},layers:{lights:{},horizon:fan}},sky:{phases:{}}};
  const group=new THREE.Group(),camera=new THREE.PerspectiveCamera();
  const surface={step:2,reversed:()=>false,half:192,water:0,height:()=>land};
  const controller=await buildRadial({field,surface,group,camera,profile:{hd},
    texture:async()=>new THREE.Texture(),signal:new AbortController().signal});
  function entries(){
    return group.children.flatMap(({geometry:g})=>{
      const {array,stride}=g.getAttribute('shape').data;
      return Array.from({length:g.instanceCount},(_,i)=>[...array.subarray(i*stride,(i+1)*stride)]);
    });
  }
  return {controller,camera,group,entries};
}

test('edge treatment is gated to the measured dry HD lane',async()=>{
  for(const option of [{hd:false},{fan:false},{range:63},{land:-1},{land:NaN}]){
    const base=await scene({...option,fan:false}),changed=await scene(option);
    assert.deepEqual(changed.entries(),base.entries());
    base.controller.dispose();changed.controller.dispose();
  }
});

test('all families contribute to occupancy, far cards and full neighbors remain identical',async()=>{
  const dry=await scene(),base=await scene({fan:false});
  const rows=dry.entries(),source=base.entries();
  assert.equal(rows.length,source.length);
  let changed=0;
  for(const [n,r] of rows.entries()){
    const a=source[n],eligible=r[0]===Math.fround(.1)&&[1,5].includes(-r[2]);
    if(!eligible){assert.deepEqual(r,a);continue;}
    changed++;
    for(let j=0;j<32;j++)if(![15,25,26,27,29].includes(j))assert.equal(r[j],a[j]);
    assert.ok(r[15]<a[15]&&r[15]>=.92*a[15]-1e-6);
    assert.ok(r[29]>=.75&&r[29]<=a[29]);
    assert.ok(Math.abs(Math.hypot(...r.slice(25,28))-1)<1e-6);
    const crossing=Math.acos(Math.abs(r[25]));
    assert.ok(crossing>=5*Math.PI/16-1e-6&&crossing<=7*Math.PI/16+1e-6);
  }
  assert.equal(changed,4);
  for(const reverse of [false,true]){
    const blocked=await scene({neighbor:true,reverse});
    const check=blocked.entries().filter(r=>r[0]===Math.fround(.1)&&r[2]===-1);
    assert.equal(check.length,2);
    assert.ok(check.every(r=>r[15]===1));
    blocked.controller.dispose();
  }
  for(const [n,m] of dry.group.children.entries()){
    assert.equal(m.material.vertexShader,base.group.children[n].material.vertexShader);
    assert.equal(m.material.fragmentShader,base.group.children[n].material.fragmentShader);
  }
  const eye=dry.camera.position;
  eye.set(3,1,6);dry.controller.update();
  eye.set(0,0,0);dry.controller.update();
  assert.deepEqual(dry.entries(),rows);
  assert.throws(()=>dry.controller.reflectCards(()=>{
    const far=dry.entries();
    assert.equal(far.length,1);assert.equal(far[0][0],200);
    throw Error('interrupted');
  }),/interrupted/);
  assert.deepEqual(dry.entries(),rows);
  for(const s of [dry,base]){
    s.controller.dispose();
    assert.equal(s.group.children.length,0);
  }
});

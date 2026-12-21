import {test} from 'node:test';
import {registerHooks} from 'node:module';
import * as THREE from 'three';
import assert from 'node:assert/strict';

async function modules(){
  const hook=registerHooks({resolve(s,c,n){
    if(s==='./three.module.js')return {url:import.meta.resolve('three'),shortCircuit:true};
    return n(s,c);
  }});
  try{return await import('../public/rori-radial.js');}finally{hook.deregister();}
}

function source(){
  const group=new THREE.Group();
  for(const [i,kind] of [4,0,1].entries()){
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array([115,69,72][i]*3),3));
    geometry.setIndex(Array([492,360,192][i]).fill(0));
    const mat=new THREE.ShaderMaterial({defines:{FIX_BUMP:1,FIX_CANOPY:kind},
      uniforms:{mainSheet:{value:new THREE.Texture()},normalSheet:{value:new THREE.Texture()}},
      transparent:i!==0,depthWrite:i===0});
    mat.userData.exteriorFixture=true;
    group.add(new THREE.Mesh(geometry,mat));
  }
  return group;
}

async function scene(options={}){
  const {buildRadial}=await modules();
  const rows=[[12,0,0],[155,1,0],[151,1,-1],[163,3,-1],[210,1,-1],[181,1,.5]];
  const sets=[rows.slice(0,1),rows.slice(1)].map((list,index)=>{
    // Repeat one deliberately rejected point outside the supported area.
    const entries=index?list.concat(Array(189).fill([420,1,0])):list;
    const data=entries.map(([x,y,d])=>[x,y,0,0,1,0,0,1,0,1,0,0,1,1,1,36,30,0,d>0?d:0,1]);
    return {texture:'set'+index,index,ref:1,count:entries.length,
      points:Buffer.from(new Float32Array(data.flat()).buffer).toString('base64'),rows:data};
  });
  const layers=[{min:0,max:64,count:1,angle:0},{min:100,max:512,count:194,angle:0}];
  const survey={origin:[6328,75,6422],radial:{version:2,sets,layers},layers:{horizon:{},lights:{}}};
  const levels=[{model:'high'},{model:'middle',near:30,far:60},{model:'low'}];
  const field={survey,species:{decd_mkpodtree:{levels}},placements:[{x:151,z:0}],
    sky:{phases:{},planet:'rori',family:'mainswamp'}};
  const group=new THREE.Group(),camera=new THREE.PerspectiveCamera(),controller=new AbortController();
  const profile={hd:true,planarReflection:true,canopyNormals:true};
  const surface={step:2,half:192,water:0,reversed:true,height:()=>1};
  const requests=[];
  const donor=source();
  const model=async key=>{
    requests.push(key);
    if(options.mutate)options.mutate(donor,controller);
    return donor;
  };
  const active=await buildRadial({field,surface,group,camera,profile,signal:controller.signal,model,
    texture:async()=>new THREE.Texture(),...options});
  const meshes=group.children.filter(m=>m.isInstancedMesh);
  const cards=()=>group.children.flatMap(m=>m.isInstancedMesh?[]:
    Array.from({length:m.geometry.instanceCount},(_,i)=>m.geometry.attributes.anchor.getX(i)));
  return {active,meshes,camera,donor,requests,cards,group};
}

test('MKpod uses the measured far anchor once, with no extra card or movement in the mirror',async()=>{
  const s=await scene();
  assert.deepEqual(s.requests,['middle']);
  assert.deepEqual(s.meshes.map(m=>m.count),[1,0,1,1]);
  const roots=new Set(s.cards());
  assert.deepEqual([...roots].sort((a,b)=>a-b),[12,151,163,181,210,420]);
  const [core,edge]=s.meshes;
  const matrix=new THREE.Matrix4();
  core.getMatrixAt(0,matrix);
  assert.deepEqual(matrix.elements.slice(12,15),[155,1,-0]);
  assert.ok(Math.abs(matrix.elements[0]-30*649/(1024*8.44))<1e-6);
  assert.equal(core.material.uniforms,s.donor.children[0].material.uniforms);
  assert.equal(core.material.depthWrite,true);
  assert.equal(edge.material.depthWrite,false);
  assert.equal(core.material.defines.FIX_BRUSH,1);
  assert.equal(s.donor.children[0].material.defines.FIX_BRUSH,undefined);
  s.active.reflectCards(()=>assert.deepEqual(s.meshes.map(m=>m.count),[1,0,1,1]));
  let partial=false;
  for(let i=1;i<=56;i++){
    s.camera.position.set(i,1,0);
    s.active.update(s.camera,s.camera.position,i);
    assert.ok(!s.cards().includes(155));
    assert.ok(core.count+edge.count<=1);
    if(edge.count){
      edge.getMatrixAt(0,matrix);
      assert.equal(matrix.elements[12],155);
      partial=true;
    }
  }
  assert.ok(partial);
  assert.ok(s.meshes.every(m=>!m.visible));
  let shared=0,owned=0;
  for(const m of s.meshes){
    m.geometry.addEventListener('dispose',()=>shared++);
    m.material.addEventListener('dispose',()=>owned++);
    m.addEventListener('dispose',()=>owned++);
  }
  s.active.dispose();s.active.dispose();
  assert.equal(shared,0);assert.equal(owned,8);assert.equal(s.group.children.length,0);
});

test('Optional MKpod refuses incomplete L1, preserves cards on rejection and releases on abort',async()=>{
  for(const mutate of [
    g=>g.children.pop(),g=>{g.children[0].material.defines.FIX_CANOPY=3;},
    g=>{g.children[2].material.uniforms.normalSheet.value=null;},
    g=>{g.children[1].geometry.setIndex([0,1,2]);},
    ()=>{throw Error('missing mesh');}
  ]){
    const s=await scene({mutate});
    assert.equal(s.meshes.length,0);
    assert.ok(s.cards().includes(155));
    s.active.dispose();
  }
  const s=await scene({mutate:(g,c)=>c.abort()});
  assert.equal(s.active,undefined);
  assert.equal(s.group.children.length,0);
});
test('Other profiles and controls do not request a model',async()=>{
  for(const opts of [{meshCrowns:false},{farCards:false},{canopyEntrance:false},
    {profile:{hd:true,planarReflection:false,canopyNormals:true}},
    {profile:{hd:true,planarReflection:true,canopyNormals:true,textureLimit:1024}}]){
    const s=await scene(opts);
    assert.equal(s.requests.length,0);assert.equal(s.meshes.length,0);
    assert.equal(s.cards().includes(155),opts.farCards!==false);
    s.active.dispose();
  }
});

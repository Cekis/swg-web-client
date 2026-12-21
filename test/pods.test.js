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

async function scene(options={},extra=[]){
  const {buildRadial}=await modules();
  const rows=[[12,0,0],[155,1,0],[151,1,-1],[163,3,-1],[210,1,-1],[181,1,.5],...extra];
  const sets=[rows.slice(0,1),rows.slice(1)].map((list,index)=>{
    // Repeat one deliberately rejected point outside the supported area.
    const entries=index?list.concat(Array(189-extra.length).fill([420,1,0])):list;
    const data=entries.map(([x,y,d,z=0])=>[x,y,z,0,1,0,0,1,0,1,0,0,1,1,1,36,30,0,d>0?d:0,1]);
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

test('A supported diagonal root keeps its exact pose while both unsupported axes stay cards',async()=>{
  const points=[[112.7,1,0,-176.86],[192,1,0,-175],[111,1,0,190.02],[180,3,0,177]];
  const s=await scene({},points);
  assert.deepEqual(s.meshes.map(m=>m.count),[2,0,2,2]);
  const t=new THREE.Matrix4();
  s.meshes[0].getMatrixAt(0,t);
  assert.deepEqual(t.elements.slice(12,15),[Math.fround(112.7),1,Math.fround(176.86)]);
  assert(!s.cards().includes(Math.fround(112.7)));
  for(const x of [192,111,180])assert(s.cards().includes(x));
  s.active.dispose();
});

test('Outer crowns require complete measured triangle support and no recentered roots',async()=>{
  const tile=new THREE.BufferGeometry();
  // The missing left midpoint has an extreme value. Only the stitched
  // live edge may be interpolated for the ring around the central anchor.
  const rows=[[0,1,0],[-2,-30,0],[-2,1,-2],[0,1,-2],[2,1,-2],
    [2,1,0],[2,1,2],[0,1,2],[-2,1,2]];
  const xyz=new THREE.Float32BufferAttribute(rows.flatMap(([x,y,z])=>[x+210,y,z]),3);
  tile.setAttribute('position',xyz);
  const indices=[0,3,2,0,4,3,0,5,4,0,6,5,0,7,6,0,8,7,0,2,8];
  tile.setIndex(indices);
  const s=await scene({terrainFans:tile},[[211.25,1,0],[215,1,0]]);
  assert.deepEqual(s.meshes.map(m=>m.count),[2,0,2,2]);
  assert(!s.cards().includes(210));
  for(const x of [211.25,215])assert(s.cards().includes(x));
  s.active.dispose();
  for(const fault of ['nan','gap','wrong','short','range']){
    const bad=tile.clone();
    if(fault==='nan')bad.attributes.position.setY(0,NaN);
    if(fault==='gap')bad.attributes.position.setY(8,-10);
    if(fault==='wrong')bad.index.setX(1,100);
    if(fault==='short')bad.setIndex(indices.slice(3,18));
    if(fault==='range')bad.translate(120,0,0);
    const failed=await scene({terrainFans:bad},[[330,1,0]]);
    assert.deepEqual(failed.meshes.map(m=>m.count),[1,0,1,1],fault);
    assert(failed.cards().includes(210)&&failed.cards().includes(330));
    failed.active.dispose();
  }
});

test('Only live L1 trunks affect the measured receiver, including a return from near',async()=>{
  function reset(){
    const ground=new THREE.BufferGeometry();
    const xy=[[0,0],[-2,0],[-2,-2],[0,-2],[2,-2],[2,0],[2,2],[0,2],[-2,2]];
    ground.setAttribute('position',new THREE.Float32BufferAttribute(xy.flatMap(([x,z])=>[x+155,1,z]),3));
    ground.setIndex([0,2,1,0,3,2,0,4,3,0,5,4,0,6,5,0,7,6,0,8,7,0,1,8]);
    const m=new THREE.ShaderMaterial({name:'Rori HD layers',defines:{OFEN_FANS:1},uniforms:{shoreControls:{value:{}}}});
    return {terrainFans:ground,stemHost:new THREE.Mesh(ground,m),mutate(group){
      const p=group.children[0].geometry.attributes.position;
      for(const [i,x,y,z]of [[7,.782,-.958,-.082],[8,.053,-.958,.550],[11,.053,-.958,-.713],
        [13,-.676,-.958,-.082],[80,.661,.458,.102],[83,.038,.404,.636],
        [84,.035,.510,-.423],[107,-.587,.458,.104]])p.setXYZ(i,x,y,z);
    }};
  }
  const p=reset(),s=await scene(p);
  const m=p.stemHost.material;
  assert.equal(m.defines.RORI_STEM,1);
  assert.deepEqual([...p.terrainFans.attributes.stemId.array],Array(9).fill(1));
  const fade=m.uniforms.stemAlpha.value;
  assert.equal(fade.length,64*3);
  const yaw=Math.fround(6328+155+6422);
  assert(Math.abs(fade[1]-Math.cos(yaw))<1e-7);
  assert(Math.abs(fade[2]-Math.sin(yaw))<1e-7);
  const seq=[];
  for(let i=0;i<=70;i++) {
    s.camera.position.x=i;
    s.active.update(s.camera,s.camera.position,0);
    seq.push(fade[0]);
    const t=s.meshes.find(t=>t.material.defines.FIX_CANOPY===4&&t.count);
    assert.equal(fade[0],t?.instanceColor.getX(0)??0);
    if(t){
      const m=new THREE.Matrix4();
      t.getMatrixAt(0,m);
      assert(Math.abs(m.elements[0]/m.elements[5]-fade[1])<2e-7);
      assert(Math.abs(m.elements[2]/m.elements[5]-fade[2])<2e-7);
    }
  }
  assert.equal(seq[0],1);assert.equal(seq.at(-1),0);
  assert(seq.some(a=>a>0&&a<1));
  assert(seq.every((a,i)=>!i||a<=seq[i-1]));
  s.camera.position.x=0;s.active.update(s.camera,s.camera.position,0);
  assert.equal(fade[0],1);
  s.active.dispose();assert.equal(fade[0],0);
  for(const key of ['model','detached','overlap','profile']){
    const o=reset();
    if(key==='model')o.mutate=()=>{};
    if(key==='detached')o.stemHost.geometry=new THREE.PlaneGeometry();
    if(key==='profile')delete o.stemHost.material.uniforms.shoreControls;
    const r=await scene(o,key==='overlap'?[[156,1,0]]:[]);
    assert.equal(o.stemHost.material.defines.RORI_STEM,undefined,key);
    assert(!o.terrainFans.attributes.stemId);
    r.active.dispose();
  }
});

test('Outer MKpod keeps a supported full trunk only where the 100 m handoff is unreachable',async()=>{
  const terrainFans=new THREE.BufferGeometry();
  const p=[],idx=[];
  for(const x of [294,302,322,338,359]){
    const i=p.length/3;
    for(const [dx,z] of [[0,0],[-2,0],[-2,-2],[0,-2],[2,-2],[2,0],[2,2],[0,2],[-2,2]])
      p.push(x+1.75*dx,x===322?5:1,-180+1.75*z);
    for(let j=1;j<=8;j++)idx.push(i,i+j%8+1,i+j);
  }
  terrainFans.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  terrainFans.setIndex(idx);
  const roots=[294,302,322,359].map(x=>[x,1,0,180]);
  const s=await scene({terrainFans},roots);
  const [core,fade]=s.meshes;
  function opacity(){
    const m=new THREE.Matrix4(),c=new THREE.Color();
    for(const part of [core,fade])for(let j=0;j<part.count;j++){
      part.getMatrixAt(j,m);
      if(m.elements[12]!==302)continue;
      assert.deepEqual(m.elements.slice(12,15),[302,1,-180]);
      const yaw=Math.fround((6328+302)+(6422+180));
      const k=30*649/(1024*8.44);
      assert(Math.abs(m.elements[0]-k*Math.cos(yaw))<3e-7);
      assert(Math.abs(m.elements[2]-k*Math.sin(yaw))<3e-7);
      assert(Math.abs(m.determinant()-k*k*k)<1e-5);
      part.getColorAt(j,c);
      return c.r;
    }
    return 0;
  }
  // The 302 m root is 105 m from the closest camera at chase limit.
  // The 294 m root is reachable. 322 m is buried. 359 m is too far.
  for(const x of [294,322,359])assert(s.cards().includes(x));
  for(const x of [0,190,192,197]){
    s.camera.position.set(x,1,-180);
    s.active.update(s.camera,new THREE.Vector3(Math.min(x,192),1,-180),3);
    assert.equal(opacity(),1);
    assert(!s.cards().includes(302));
    s.active.reflectCards(()=>assert.equal(opacity(),1));
  }
  s.camera.position.set(-190,1,-180);
  s.active.update(s.camera,s.camera.position,3);
  assert(opacity()>0&&opacity()<1);
  s.camera.position.set(-190,1,0);
  s.active.update(s.camera,s.camera.position,3);
  assert.equal(opacity(),0);
  s.active.dispose();
  const missing=await scene({},roots);
  assert(missing.cards().includes(302));
  missing.active.dispose();
  const dense=await scene({terrainFans},Array(17).fill([302,1,0,180]));
  assert.equal(dense.cards().filter(x=>x===302).length,17);
  dense.active.dispose();
});

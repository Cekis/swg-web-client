import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {brushStand} from '../public/brush.js';

async function instantiate({hd=true,forceFlora=true,cast=true,transparent=false,alpha=.5,
    mapped=true,cut=true,fade=false,side=THREE.FrontSide,lensCoverage=true,reed=false,mixed=false,marsh=false}={}){
  const sheet=new THREE.Texture(),range=hd?96:64;
  const source=new THREE.ShaderMaterial({
    defines:cut?{FIX_PUNCH:1}:{},transparent,side,uniforms:{mainSheet:{value:sheet}}
  });
  source.userData.exteriorFixture=true;
  source.alphaTest=alpha;
  if(mapped)source.map=sheet;
  const part=new THREE.Mesh(new THREE.PlaneGeometry(),source);
  part.castShadow=cast;
  part.receiveShadow=true;
  const group=new THREE.Group().add(part);
  const plant={lensReed:reed,x:fade?range*.85:1,y:0,z:0,consumesAlpha:true,scale:1,pivot:true,
    right:[1,0,0],up:[0,1,0],forward:[0,0,1],levels:[{near:0,far:500,model:'key'}]};
  const active=brushStand(THREE,{brush:{items:mixed?[plant,{...plant,lensReed:false}]:[plant],range,...(marsh&&{marsh:{slots:729,range:48,count:1,items:[{...plant,x:80}]}})},model:async()=>group,
    signal:new AbortController().signal,redraw(){},hd,forceFlora,lensCoverage});
  const camera=new THREE.PerspectiveCamera(),here=new THREE.Vector3();
  active.update(camera,here,2);
  await new Promise(resolve=>setImmediate(resolve));
  active.update(camera,here,2);
  const mesh=active.root.children[0];
  assert.equal(mesh.count,mixed?2:1);
  assert.equal(mesh.material.side,side);
  assert.equal(mesh.material.alphaTest,mapped?alpha:0);
  assert.equal(mesh.material.transparent,transparent||fade);
  assert.equal(mesh.material.depthWrite,!(transparent||fade));
  assert.equal(mesh.material.uniforms.mainSheet.value,sheet);
  assert.equal(mesh.castShadow,cast&&!fade);
  assert.equal(source.shadowSide,null);
  return {camera,mesh,sheet,aim:(...args)=>active.update(camera,here,...args),dispose(){active.dispose();source.dispose();part.geometry.dispose();sheet.dispose();}};
}

test('Only the shadow of a rigid HD brush cutout is two-sided',async()=>{
  for(const lensCoverage of [true,false]){
    const {camera,mesh,sheet,dispose}=await instantiate({lensCoverage});
    const m=mesh.material;
    assert.equal(m.shadowSide,THREE.DoubleSide);
    assert.equal(m.map,sheet);
    for(const target of [null,{},null]){
      mesh.onBeforeRender({getRenderTarget:()=>target},null,camera);
      assert.equal(m.alphaToCoverage,lensCoverage&&target===null);
      assert.equal(m.side,THREE.FrontSide);
      mesh.onAfterRender();
      assert.equal(m.alphaToCoverage,false);
      assert.equal(m.shadowSide,THREE.DoubleSide);
    }
    dispose();
  }
});

test('Excluded flora preserve ordinary coverage, opacity, and casting',async()=>{
  for(const options of [{hd:false,forceFlora:false},{forceFlora:false},{cast:false},
      {transparent:true},{fade:true},{cut:false},{mapped:false},{alpha:.37},{side:THREE.DoubleSide}]){
    const {mesh,dispose}=await instantiate(options);
    assert.equal(mesh.material.shadowSide,null);
    dispose();
  }
});

test('Opaque HD cattails lower around their planted root only on first-person near contact',async()=>{
  for(const lensCoverage of [false,true]){
    const {camera,mesh,aim,dispose}=await instantiate({lensCoverage,reed:true,cut:false,alpha:0});
    const matrix=()=>new THREE.Matrix4().fromArray(mesh.instanceMatrix.array);
    const original=matrix(),position=new THREE.Vector3(),f=()=>matrix().getMaxScaleOnAxis();
    camera.near=.25;camera.aspect=16/9;camera.fov=71;camera.updateProjectionMatrix();
    camera.position.set(1,.43,.12);
    assert.equal(aim(0,true),true);
    assert(f()>0&&f()<1);
    assert(position.setFromMatrixPosition(matrix()).equals(new THREE.Vector3(1,0,0)));
    assert.equal(mesh.material.transparent,false);
    assert.equal(mesh.material.alphaToCoverage,false);
    assert.equal(mesh.material.depthWrite,true);
    assert.equal(mesh.castShadow,true);
    assert.equal(aim(0,true),false);
    const low=matrix();
    camera.rotation.y=1.6;
    assert.equal(aim(0,true),false);
    assert(matrix().equals(low));
    for(const target of [null,{}]){
      mesh.onBeforeRender({getRenderTarget:()=>target},null,camera);
      assert.equal(mesh.material.alphaToCoverage,false);
      assert(matrix().equals(low));
      mesh.onAfterRender();
    }
    assert.equal(aim(0,false),true);
    assert(matrix().equals(original));
    aim(0,true);
    assert(matrix().equals(low));
    aim(2,true);
    assert(matrix().equals(original));
    camera.position.z=.35;
    aim(0,true);
    assert(f()>low.getMaxScaleOnAxis()&&f()<1);
    camera.fov=30;camera.updateProjectionMatrix();
    aim(0,true);
    assert(matrix().equals(original));
    camera.fov=71;camera.updateProjectionMatrix();
    // Inside the broad-phase sphere but not near any triangle.
    camera.position.set(1.88,.43,.3);
    aim(0,true);
    assert(matrix().equals(original));
    dispose();
  }
});

test('Unqualified, shared, historical and transparent plants never lower at the eye',async()=>{
  for(const q of [{reed:false},{hd:false},{forceFlora:false},{mixed:true},
      {cut:true},{alpha:.5},{transparent:true}]){
    const {camera,mesh,aim,dispose}=await instantiate({reed:true,cut:false,alpha:0,...q});
    const original=mesh.instanceMatrix.array.slice();
    camera.near=.25;camera.position.set(1,.43,.12);camera.updateProjectionMatrix();
    aim(0,true);
    assert.deepEqual(mesh.instanceMatrix.array,original);
    dispose();
  }
});

test('Bank chase and presets keep HD solid reeds planted in depth, shadows and reflections',async()=>{
  for(const lensCoverage of [true,false]){
    const {camera,mesh,aim,dispose}=await instantiate({lensCoverage,reed:true,cut:false,alpha:0,marsh:true});
    const current=()=>new THREE.Matrix4().fromArray(mesh.instanceMatrix.array);
    const root=new THREE.Vector3(1,0,0);
    camera.position.set(1,.4,.2);
    aim(0);
    const world=current();
    assert.equal(world.getMaxScaleOnAxis(),1);
    assert.equal(aim(2,false,true),true);
    const reduced=current();
    assert.ok(reduced.getMaxScaleOnAxis()<1 && reduced.getMaxScaleOnAxis()>=.2);
    assert.ok(new THREE.Vector3().setFromMatrixPosition(reduced).equals(root));
    assert.ok(mesh.castShadow && mesh.receiveShadow && mesh.material.depthWrite);
    assert.equal(mesh.material.defines.FIX_BRUSH_LENS,undefined);
    for(const target of [null,{},null]){
      mesh.onBeforeRender({getRenderTarget:()=>target},null,target?camera.clone():camera);
      assert.equal(mesh.material.alphaToCoverage,false);
      assert.equal(mesh.material.transparent,false);
      assert.ok(current().equals(reduced));
      mesh.onAfterRender();
    }
    camera.rotation.y=.6;
    assert.equal(aim(2),false);
    assert.ok(current().equals(reduced));
    assert.equal(aim(0,false),true);
    assert.ok(current().equals(world));
    aim(2);
    assert.ok(current().equals(reduced));
    for(const f of [NaN,-2,Infinity,0]){
      aim(f);
      assert.ok(current().equals(world));
    }
    camera.position.set(6,.4,4);
    aim(5);
    assert.ok(current().equals(world));
    dispose();
  }
});

test('Presets never activate lens dithering on other brush or bypass exclusion guards',async()=>{
  for(const q of [{reed:false},{forceFlora:false},{mixed:true},{cut:true},{alpha:.5},{transparent:true},{marsh:false}]){
    const {camera,mesh,aim,dispose}=await instantiate({reed:true,cut:false,alpha:0,marsh:true,...q});
    const world=mesh.instanceMatrix.array.slice();
    camera.position.set(1,.4,.2);
    for(const preset of [true,false,true]){
      aim(2,false,preset);
      assert.deepEqual(mesh.instanceMatrix.array,world);
      mesh.onBeforeRender({getRenderTarget:()=>null},null,camera);
      assert.equal(mesh.material.alphaToCoverage,Boolean(!preset && !q.transparent && q.forceFlora!==false));
      mesh.onAfterRender();
      assert.equal(mesh.material.alphaToCoverage,false);
    }
    dispose();
  }
});

test('Bank passage is continuous through a crossing and bounded by maximum player zoom',async()=>{
  const {camera,mesh,aim,dispose}=await instantiate({reed:true,cut:false,alpha:0,marsh:true});
  const matrix=()=>new THREE.Matrix4().fromArray(mesh.instanceMatrix.array);
  const at=d=>{
    camera.position.set(d,.9,0);
    aim(2);
    return matrix();
  };
  const start=at(1);let previous=start;
  for(let i=1;i<=480;i++){
    const now=at(1+i*.01);
    assert.ok(Math.abs(now.getMaxScaleOnAxis()-previous.getMaxScaleOnAxis())<.02);
    assert.equal(now.elements[12],1);
    previous=now;
  }
  assert.equal(previous.getMaxScaleOnAxis(),1);
  assert.ok(start.equals(at(1)));
  camera.position.set(12,.4,0);
  aim(1000);
  assert.equal(matrix().getMaxScaleOnAxis(),1);
  dispose();
});

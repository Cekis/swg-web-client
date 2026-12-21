import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {brushStand} from '../public/brush.js';

async function instantiate({hd=true,forceFlora=true,cast=true,transparent=false,alpha=.5,
    mapped=true,cut=true,fade=false,side=THREE.FrontSide,lensCoverage=true,reed=false,mixed=false}={}){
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
  const active=brushStand(THREE,{brush:{items:mixed?[plant,{...plant,lensReed:false}]:[plant],range},model:async()=>group,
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

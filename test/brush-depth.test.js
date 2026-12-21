import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {brushStand} from '../public/brush.js';

async function instantiate({hd=true,forceFlora=true,cast=true,transparent=false,alpha=.5,
    mapped=true,cut=true,fade=false,side=THREE.FrontSide,lensCoverage=true}={}){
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
  const plant={x:fade?range*.85:1,y:0,z:0,consumesAlpha:true,scale:1,pivot:true,
    right:[1,0,0],up:[0,1,0],forward:[0,0,1],levels:[{near:0,far:500,model:'key'}]};
  const active=brushStand(THREE,{brush:{items:[plant],range},model:async()=>group,
    signal:new AbortController().signal,redraw(){},hd,forceFlora,lensCoverage});
  const camera=new THREE.PerspectiveCamera(),here=new THREE.Vector3();
  active.update(camera,here,2);
  await new Promise(resolve=>setImmediate(resolve));
  active.update(camera,here,2);
  const mesh=active.root.children[0];
  assert.equal(mesh.count,1);
  assert.equal(mesh.material.side,side);
  assert.equal(mesh.material.alphaTest,mapped?alpha:0);
  assert.equal(mesh.material.transparent,transparent||fade);
  assert.equal(mesh.material.depthWrite,!(transparent||fade));
  assert.equal(mesh.material.uniforms.mainSheet.value,sheet);
  assert.equal(mesh.castShadow,cast&&!fade);
  assert.equal(source.shadowSide,null);
  return {camera,mesh,sheet,dispose(){active.dispose();source.dispose();part.geometry.dispose();sheet.dispose();}};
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

import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {orderBactaSheets} from '../public/original-actor.js';
function sample(advanced=false){
 const sheet=new T.Texture();
 function make(glass){
  const g=new T.BoxGeometry();
  g.translate(0,glass?.25:0,0);
  g.setIndex(Array(advanced?(glass?192:792):(glass?42:87)).fill(0));
  const uniforms={mainSheet:{value:sheet},specSheet:{value:sheet}};
  const defines={[glass?'AK_CELL_GLASS':'AK_CELL_GEL']:1,AK_CELL_BLEND:1};
  return new T.Mesh(g,new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms,defines}));
 }
 return [make(true),new T.Mesh(),make(false)];
}
test('the two vessel sizes sort both sheets as one unit, with gel first in each cloned instance',()=>{
 for(const advanced of [false,true]){
  const list=sample(advanced);
  const original=list.map(m=>m.geometry.attributes.position?.array.slice());
  assert.equal(orderBactaSheets(list),true);
  const group=new T.Group().add(...list);
  for(let i=0;i<3;i++){
   const [gel,shell,glass]=group.clone().children;
   assert(gel.id<glass.id&&gel.material.defines.AK_CELL_GEL&&glass.material.defines.AK_CELL_GLASS);
   assert.deepEqual(gel.geometry.boundingSphere,glass.geometry.boundingSphere);
   assert.deepEqual(gel.geometry.attributes.position.array,original[2]);
   assert.deepEqual(glass.geometry.attributes.position.array,original[0]);
   for(const m of [gel,glass]){
    assert.equal(m.renderOrder,0);
    const p=m.geometry.attributes.position;
    for(let j=0;j<p.count;j++)assert(m.geometry.boundingSphere.containsPoint(new T.Vector3().fromBufferAttribute(p,j)));
   }
   assert.equal(shell.geometry.boundingSphere,null);
  }
 }
});
test('do not change ordinary props, unrecognized pairs and missing layers',()=>{
 for(const mutate of [
  a=>a.pop(),a=>a.push(new T.Mesh()),a=>a[0].material.defines={},
  a=>a[0].material.depthWrite=true,a=>a[2].material.transparent=false,
  a=>a[0].material.uniforms.specSheet.value=new T.Texture(),
  a=>a[2].geometry.setIndex([0,1,2]),a=>a[0].material.defines.AK_CELL_BLEND=0]){
   const items=sample();mutate(items);
   const orig=items.slice();
   assert.equal(orderBactaSheets(items),false);
   assert(items.every((m,i)=>m===orig[i]&&!m.geometry.boundingSphere));
 }
});

function cylinderPair(){
  function layer(tube,vertices,z){
    const geometry=new T.BufferGeometry();
    const xyz=new Float32Array(vertices*3);
    for(let i=0;i<vertices;i++){
      xyz[3*i]=i%2?-.9:.9;
      xyz[3*i+1]=z+(i%2?1:-1);
    }
    geometry.setAttribute('position',new T.BufferAttribute(xyz,3));
    geometry.setIndex(Array(72).fill(0));
    const material=new T.ShaderMaterial({name:'HD room a_alpha',transparent:true,depthWrite:false,
      defines:{AK_CELL_BLEND:1},uniforms:{mainSheet:{value:new T.Texture()}},userData:{tube}});
    return new T.Mesh(geometry,material);
  }
  return [new T.Mesh(),layer('window',26,2.6194582),layer('liquid',36,2.6194608)];
}

test('the tall tank sorts liquid inside the window even as the camera pitches',()=>{
  const list=cylinderPair(), group=new T.Group(), body=list[0];
  assert.equal(orderBactaSheets(list),true);
  assert.equal(list[0],body);
  group.add(...list);
  for(const pitch of [-.15,0,.15]){
    const c=new T.PerspectiveCamera(71,16/9,.045,280);
    c.position.z=4;c.rotation.x=pitch;c.updateMatrixWorld();
    const pv=new T.Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse);
    const order=group.clone().children.slice(1).map(m=>({
      id:m.id,kind:m.material.userData.tube,z:new T.Vector4().copy(m.geometry.boundingSphere.center).applyMatrix4(pv).z
    })).sort((a,b)=>b.z-a.z||a.id-b.id);
    assert.deepEqual(order.map(o=>o.kind),['liquid','window']);
    assert.equal(order[0].z,order[1].z);
  }
});

test('no tall-tank adjustment without the exact tags, stream shapes and transparent layers',()=>{
  for(const mutate of [
    a=>delete a[1].material.userData.tube,a=>a[2].material.userData.tube='window',
    a=>a[2].geometry.setIndex([0,1,2]),a=>a[1].geometry.deleteAttribute('position'),
    a=>a[2].material.name='other',a=>a[2].material.transparent=false,
    a=>a[2].material.depthWrite=true,a=>a[1].material.defines.AK_CELL_BLEND=0,
    a=>a[1].material.uniforms.mainSheet=a[2].material.uniforms.mainSheet
  ]){
    const list=cylinderPair();mutate(list);
    assert.equal(orderBactaSheets(list),false);
    assert(list.every(m=>m.geometry.boundingSphere===null));
  }
});

function specimen(){
  function layer(jar,vertices,indices){
    const geometry=new T.BufferGeometry();
    const vertices3=new Float32Array(vertices*3);
    vertices3[1]=jar==='inner'?.22:.275;
    geometry.setAttribute('position',new T.BufferAttribute(vertices3,3));
    geometry.setIndex(Array(indices).fill(0));
    const mainSheet={value:new T.Texture()};
    const material=new T.ShaderMaterial({transparent:true,depthWrite:false,
      name:jar==='inner'?'HD room a_alpha_bump':'HD room a_alpha_envmask_spec',
      uniforms:{mainSheet,normalSheet:{value:new T.Texture()},specSheet:mainSheet},
      defines:{AK_CELL_BLEND:1,...(jar==='outer'&&{AK_CELL_GLASS:1})},userData:{jar}});
    return new T.Mesh(geometry,material);
  }
  return [new T.Mesh(),layer('outer',1620,5184),layer('inner',420,1344),new T.Mesh()];
}

test('specimen jar contents stay inside the glass in all three transparent camera sorts',()=>{
  const meshes=specimen(), group=new T.Group();
  const [a,b,c,d]=meshes;
  assert.equal(orderBactaSheets(meshes),true);
  assert.deepEqual(meshes,[a,c,b,d]);
  group.add(...meshes);
  for(const pitch of [-.25,0,.14]){
    const camera=new T.PerspectiveCamera(71,16/9,.045,280);
    camera.position.z=2;camera.rotation.x=pitch;camera.updateMatrixWorld();
    const pv=new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const order=group.clone().children.filter(m=>m.material.transparent).map(m=>({
      id:m.id,name:m.material.userData.jar,z:m.geometry.boundingSphere.center.clone().applyMatrix4(pv).z
    })).sort((a,b)=>b.z-a.z||a.id-b.id);
    assert.deepEqual(order.map(row=>row.name),['inner','outer']);
    assert.equal(order[0].z,order[1].z);
  }
});
test('four-part props need both approved sheets, distinct paint and intact masks',()=>{
  for(const damage of [
    a=>delete a[1].material.userData.jar,a=>delete a[2].material.userData.jar,
    a=>a[1].material.defines.AK_CELL_GLASS=0,a=>a[2].material.uniforms.normalSheet.value=null,
    a=>a[2].geometry.setIndex([0,1,2]),a=>a[1].geometry.deleteAttribute('position'),
    a=>a[2].material.name='other',a=>a[2].material.depthWrite=true,
    a=>a[0].material.transparent=true,a=>a[1].material.uniforms.specSheet=a[2].material.uniforms.mainSheet
  ]){
    const list=specimen();damage(list);
    assert.equal(orderBactaSheets(list),false);
    assert(list.every(m=>m.geometry.boundingSphere===null));
  }
});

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

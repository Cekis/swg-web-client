import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createOriginalActorLighting} from '../public/original-actor.js';
import {sectorProps,sectorPath,sectorSubset} from '../lib/portal-surfaces.js';

const ambient={kind:'ambient',diffuse:[.2,.21,.22],specular:[0,0,0]};
const room={environment:'sky',lights:[ambient]};
const image=()=>new T.Texture();
function model(tangent=true){
  const g=new T.BufferGeometry();
  for(const [key,size]of [['position',3],['uv',2],['normal',3],...(tangent?[['tangent',4]]:[])])
    g.setAttribute(key,new T.BufferAttribute(new Float32Array(size*3),size));
  return g.setIndex([0,1,2]);
}
const rig=createOriginalActorLighting(T,true);
rig.set(room);
function sheet(){
  const t=image();
  t.wrapS=t.wrapT=T.RepeatWrapping;
  return t;
}
const path='appearance/frn_desk_radar_topology_screen.apt';
const template='object/tangible/furniture/all/shared_frn_all_desk_radar_topology_screen.iff';
test('the prelit screen requires its own source placement and signed original or HD contracts',()=>{
  for(const [index,name,token,ok] of [[22,'bedroom',template,true],[23,'bedroom',template,false],
      [22,'bedroom','wrong',false],[22,'hall8',template,false]]){
    const p={template:token};
    sectorProps({...room,index,name,props:[p]},()=>path,s=>s);
    assert.equal(!!p.previewModel,ok);assert.equal(!!p.localLighting,ok);
  }
  assert.equal(createOriginalActorLighting(T,false).sector,undefined);
  assert.equal(sectorSubset(path,Buffer.alloc(24),()=>Buffer.alloc(16),assert.fail,
      'shader/w2_thm_yavn_masstemple_silverpipe_cs9.sht'),undefined);
});
function inputs(surface){
  const pane=surface===2,rail=surface===3;
  const geo=model(rail);
  geo.setAttribute('color',new T.BufferAttribute(new Float32Array(9),3));
  const cube=new T.CubeTexture();cube.colorSpace=T.SRGBColorSpace;
  return [{family:'radar',surface,normal:rail,mask:pane,power:pane?40:30,shine:Array(3).fill(pane?15:1)},
    sheet(),rail?sheet():null,pane?sheet():null,pane?cube:null,geo];
}
test('the baked colors are native, three surfaces have one mask, one cube and one relief',()=>{
 for(const surface of [1,2,3]){
   const args=inputs(surface),mat=rig.sector(...args);
   assert.equal(mat.defines.AK_RADAR,surface);
   assert.equal(mat.vertexColors,true);assert.equal(mat.transparent,surface===2);
   assert.equal(mat.depthWrite,surface!==2);
   assert.equal(mat.uniforms.maskSheet?.value,args[3]||undefined);
   assert.equal(mat.uniforms.normalSheet?.value,args[2]||undefined);
   assert.equal(mat.uniforms.cellEnvironment?.value,args[4]||undefined);
   for(const mutate of [a=>a[5].deleteAttribute('color'),a=>a[1].colorSpace=T.SRGBColorSpace,
       a=>a[2]=surface===3?null:sheet(),a=>a[3]=a[1],a=>a[4]=surface===2?null:new T.CubeTexture()]){
      const b=inputs(surface); mutate(b);assert.equal(rig.sector(...b),undefined);
   }
 }
});

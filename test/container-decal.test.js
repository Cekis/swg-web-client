import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {sectorProps,sectorPath,sectorSubset} from '../lib/portal-surfaces.js';
import {createOriginalActorLighting} from '../public/original-actor.js';

const path='appearance/con_gen_energy_radioactive_lg.apt';
const template='object/static/item/shared_item_container_energy_radioactive.iff';
const family='a_replace0_specmap_decal';
const room={environment:'sky',lights:[{kind:'ambient',diffuse:[.2,.2,.2],specular:[0,0,0]}]};
const rig=createOriginalActorLighting(T,true);
rig.set(room);
function batch(){
  const geo=new T.BufferGeometry();
  for(const [key,size]of [['position',3],['uv',2],['normal',3]])
    geo.setAttribute(key,new T.BufferAttribute(new Float32Array(size*1105),size));
  geo.setIndex([0,1,2]);
  const u=new Float32Array(1105*2);
  u.set([-1.375,.8125,1.875,1.125]);
  const paint=new T.Texture(),layer=new T.Texture({width:64,height:64});
  paint.wrapS=paint.wrapT=T.RepeatWrapping;
  const s={family,uv:Buffer.from(u.buffer).toString('base64'),power:20,shine:[.5,.5,.5],layers:['id']};
  return [s,paint,null,null,null,geo,[layer]];
}

test('only the stationary container in its measured rooms can use the local replacement sampler',()=>{
  const visit=(index,label=template)=>{
    const prop={template:label};
    sectorProps({...room,index,props:[prop]},()=>path,x=>x);
    return prop;
  };
  for(const index of [3,10,13]){
    const p=visit(index);
    assert.equal(p.localLighting,true);
    assert.equal(sectorPath(p.previewModel),path);
  }
  assert.equal(visit(25).previewModel,undefined);
  assert.equal(visit(3,template.replace('static','tangible')).previewModel,undefined);
  assert.equal(sectorSubset(path,Buffer.alloc(4),()=>Buffer.alloc(1),assert.fail,
    'shader/con_gen_energy_radioactive_arsd24.sht'),undefined);
});

test('the decal has its own UV and clamp while gloss uses MAIN alpha',()=>{
  const args=batch(),m=rig.sector(...args),g=args[5];
  assert.equal(m.defines.AK_SPEC,1);
  assert.equal(m.defines.AK_REPLACE0,1);
  assert.equal(m.transparent,false);
  assert.equal(m.depthWrite,true);
  assert.equal(m.uniforms.replacementSheet.value,args[6][0]);
  assert.equal(m.uniforms.mainSheet.value,args[1]);
  assert.equal(m.uniforms.actorPower.value,20);
  assert.deepEqual([...g.attributes.replacementUV.array.slice(0,4)],[-1.375,.8125,1.875,1.125]);
  assert.equal(g.attributes.uv.getX(0),0);
});

test('missing, mismatched, aliased or non-finite replacement data fall back without mutating UVs',()=>{
  for(const edit of [
    a=>a[0].uv='AQID',a=>a[0].power=0,a=>a[0].shine[0]=1,
    a=>a[6]=[],a=>a[6][0]=a[1],a=>a[6][0].image.width=32,
    a=>a[6][0].wrapT=T.RepeatWrapping,a=>a[6][0].colorSpace=T.SRGBColorSpace,
    a=>a[5].deleteAttribute('normal'),a=>a[2]=new T.Texture(),
    a=>{const b=Buffer.from(a[0].uv,'base64');b.writeFloatLE(NaN,28);a[0].uv=b.toString('base64');}
  ]){
    const args=batch();edit(args);
    assert.equal(rig.sector(...args),undefined);
    assert.ok(!args[5].hasAttribute('replacementUV'));
  }
});

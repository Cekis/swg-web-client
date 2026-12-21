import assert from 'node:assert/strict';
import test from 'node:test';
import {captivePath,captiveProps,captiveSurface} from '../lib/captive.js';

const entries=[
  ['object/static/creature/shared_corellia_durni.iff','appearance/durni_hue.sat'],
  ['object/static/creature/shared_dantooine_voritor_lizard.iff','appearance/voritor_lizard_hue.sat']
];
function cell(){
  return {index:18,name:'caveroom2',lights:[{}],
    mesh:'appearance/mesh/poi_all_bunker_mad_bio_s01_r18_caveroom2_mesh_r18.msh',
    props:entries.map(([template])=>({template}))};
}
const lookup=t=>new Map(entries).get(t), register=s=>'key:'+s;
test('only the paired static displays can request room-local lighting',()=>{
  const room=cell();
  captiveProps(room,lookup,register);
  for(const [index,[,path]] of entries.entries()){
    const p=room.props[index];
    assert.equal(p.localLighting,true);
    assert.equal(p.previewModel,'key:captive:'+path);
    assert.equal(captivePath('captive:'+path),path);
    for(const key of [undefined,{},path,'captive:'+path+'/','sector:'+path,'captive:../'+path])
      assert.equal(captivePath(key),undefined);
  }
});
test('reject a different room, static template, appearance or prequalified placement',()=>{
  for(const tweak of [{index:19},{name:'caveroom1'},{mesh:'other.msh'},{lights:[]},
    {props:[{template:'object/mobile/shared_durni.iff'}]},
    {props:entries.map(([template])=>({template,previewModel:'prior'}))}]){
    const room={...cell(),...tweak},before=structuredClone(room);
    captiveProps(room,lookup,register);
    assert.deepEqual(room,before);
  }
  const room=cell();
  captiveProps(room,t=>lookup(t===entries[0][0]?entries[1][0]:entries[0][0]),register);
  assert.deepEqual(room,cell());
  captiveProps(room,lookup,()=>undefined);
  assert.deepEqual(room,cell());
});
test('invalid artwork or a live rig must keep the original decoded subset intact',()=>{
  const path=entries[0][1];
  for(const [k,parts] of [[path,[{lit:true}]],[path,[{lit:true,skin:'skin'}]],
      [path,[{lit:true,blend:true}]],[path,[{lit:true},{lit:true}]],['other',[{lit:true}]]]){
    for(const read of [()=>Buffer.alloc(6),()=>undefined,()=>{throw Error('unavailable');}]){
      const original=structuredClone(parts);
      captiveSurface(k,Buffer.alloc(4),parts,read,register);
      assert.deepEqual(parts,original);
    }
  }
});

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
test('sealed static tank sheets require a measured HD preview cell',()=>{
  const file='appearance/eqp_medic_bacta_tank.apt',p={template:file};
  sectorProps({...room,props:[p],lights:[]},v=>v,assert.fail);
  assert.equal(p.previewModel,undefined);
  sectorProps({...room,props:[p]},v=>v,v=>v);
  assert.equal(sectorPath(p.previewModel),file);
  assert.equal(createOriginalActorLighting(T,false).sector,undefined);
  assert.equal(sectorSubset(file,Buffer.alloc(1),()=>Buffer.alloc(1),assert.fail,
    'shader/eqp_medic_bacta_tank_gel_ha7.sht'),undefined);
  assert.equal(sectorPath('sector:appearance/con_gen_energy_radioactive_lg.apt'),'appearance/con_gen_energy_radioactive_lg.apt');
  assert.equal(sectorPath('sector:appearance/con_gen_energy_radioactive_sm.apt'),undefined);
});
test('glass uses the authored opacity and independent additive, unmasked shine',()=>{
  for(const family of ['a_alpha_envmask_spec','a_alpha_envmask_spec_collide']){
    const t=sheet(),mask=family.endsWith('_collide')?sheet():t;
    const cube=new T.CubeTexture(),s={family,spec:'k',power:20,shine:[.5,.5,.5]};
    const draw=(mask,cube)=>rig.sector(s,t,null,mask,cube,model(false));
    assert.equal(draw(mask,cube),undefined);
    cube.colorSpace=T.SRGBColorSpace;
    assert.equal(draw(null,cube),undefined);
    assert.equal(draw(mask,null),undefined);
    const m=draw(mask,cube);
    assert.equal(m.defines.AK_CELL_GLASS,1);
    assert.equal(m.defines.AK_UNMASKED_SHINE,1);
    assert.equal(m.uniforms.specSheet.value,mask);
    assert.equal(m.uniforms.cellEnvironment.value,cube);
    assert.ok(m.fragmentShader.includes('float coverage=min(1.,paint.a+reflectionMask)'));
    assert.ok(m.fragmentShader.includes('value=mix(value,env,reflectionMask)'));
    assert.equal(m.blending,T.CustomBlending);
    assert.equal(m.blendSrc,T.OneFactor);assert.equal(m.blendDst,T.OneMinusSrcAlphaFactor);
    assert.equal(m.transparent,true);assert.equal(m.depthWrite,false);
  }
});
test('tank gel uses its palette factor without repurposing alpha as shade or shine',()=>{
  const draw=dye=>rig.sector({family:'h_alpha',dye},sheet(),null,null,null,model(false));
  for(const n of [undefined,-1,1.5,0x1000000])assert.equal(draw(n),undefined);
  const m=draw(0xff0000);
  assert.deepEqual(m.uniforms.actorHue.value.toArray(),[1,0,0]);
  assert.equal(m.defines.AK_CELL_GEL,1);
  assert.equal(m.defines.AK_SPEC,0);assert.equal(m.transparent,true);assert.equal(m.depthWrite,false);
});
test('cutouts clip at native half alpha. Droids keep their unlit indicators opaque',()=>{
  for(const family of ['a_punchout','a_punchout_bump','a_emis_full']){
    const bump=family.endsWith('_bump'),p=sheet(),n=bump?sheet():null;
    const draw=(texture,normal)=>rig.sector({family,normal:bump?'n':null},texture,normal,null,null,model(bump));
    assert.equal(draw(image(),n),undefined);
    assert.equal(draw(p,p),undefined);
    const m=draw(p,n);
    assert.equal(m.transparent,false);assert.equal(m.depthWrite,true);
    if(family==='a_emis_full'){
      assert.equal(m.defines.AK_CELL_FULL_EMISSION,1);assert.equal(m.defines.AK_PUNCHOUT,undefined);
    }else{
      assert.equal(m.defines.AK_PUNCHOUT,1);assert.equal(m.defines.AK_CELL_FULL_EMISSION,undefined);
    }
  }
});

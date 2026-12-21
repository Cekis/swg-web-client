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
const glow='a_specmap_cbmp_aniso_emismap_bloom',coat='h_alpha_color2_specmap_cbmp';
const head='h_alpha_color2_envmask_specmap';
const cube=()=>{const c=new T.CubeTexture();c.colorSpace=T.SRGBColorSpace;return c;};
function args(family){
  const irid=family==='a_irid',visor=family===head,paint=sheet();
  const normal=!(irid||visor),spec=irid||visor||family===coat;
  return [{family,normal,spec,power:13,irid:irid?'separate':null,colors:[0x112233,0xffffff],shine:[.4,.6,.6]},
    paint,normal?sheet():null,spec?(irid?paint:sheet()):null,visor||irid?cube():null,
    model(normal),[glow,coat,head].includes(family)?[sheet()]:null];
}
test('only pinned static material identities receive the additional routes',()=>{
  for(const [file,name]of [['frn_all_trophy_mouf','moufhair_trophy'],['sayormi_tent_mobile','sayormi_tent_asc13'],
     ['poi_r3_head','am_head_r3_s01_haces30'],['poi_r3_powerdown','astromechs_am_head_r3_s01_haces30'],
     ['frn_kash_myyydril_cave_lantern','frn_kash_myyydril_cave_lantern_ascaeb34'],
     ['mun_all_imprv_streetlamp_sm_s01','mun_all_imprv_streetlamp_sm_s01_ai6']]){
    const key='appearance/'+file+'.apt',p={template:key};
    sectorProps({...room,props:[p]},x=>x,x=>x);
    assert.equal(sectorPath(p.previewModel),key);
    assert.equal(sectorSubset(key,Buffer.alloc(3),()=>Buffer.alloc(1),assert.fail,'shader/'+name+'.sht'),undefined);
  }
  assert.equal(createOriginalActorLighting(T,false).sector,undefined);
  assert.equal(sectorPath('sector:appearance/con_gen_energy_radioactive_lg.apt'),'appearance/con_gen_energy_radioactive_lg.apt');
  assert.equal(sectorPath('sector:appearance/con_gen_energy_radioactive_sm.apt'),undefined);
});
test('two static dyes keep separate coverage and shine roles',()=>{
  for(const family of [head,coat]){
    const a=args(family),m=rig.sector(...a);
    assert.equal(m.transparent,true);assert.equal(m.depthWrite,false);
    assert.equal(m.blendSrc,T.OneFactor);assert.equal(m.blendDst,T.OneMinusSrcAlphaFactor);
    assert.equal(m.uniforms.hueSheet.value,a[6][0]);
    assert.equal(m.uniforms.specSheet.value,a[3]);
    assert.equal(m.defines[family===head?'AK_HUE_ENV':'AK_CELL_HAIR'],1);
    assert.equal(m.defines.AK_SPEC,3);
    assert.equal(m.defines.AK_COMPRESSED,+(family===coat));
    assert.equal(m.uniforms.cellEnvironment?.value,a[4]||undefined);
    assert.equal(m.uniforms.normalSheet?.value,a[2]||undefined);
    for(const mutate of [a=>a[6]=null,a=>a[6]=[a[3]],a=>a[0].colors=[1],a=>a[3]=null,
      a=>a[5]=model(family===head),a=>a[1].colorSpace=T.SRGBColorSpace]){
      const b=args(family);mutate(b);assert.equal(rig.sector(...b),undefined);
    }
  }
});
test('IRID uses one diffuse/spec texture and dedicated sRGB cube',()=>{
  const a=args('a_irid'),m=rig.sector(...a);
  assert.equal(m.uniforms.mainSheet.value,m.uniforms.specSheet.value);
  assert.equal(m.uniforms.cellEnvironment.value,a[4]);assert.equal(m.defines.AK_ENV_MASK,1);
  for(const mutate of [b=>b[3]=sheet(),b=>b[4]=null,b=>b[4].colorSpace=T.NoColorSpace,
    b=>b[0].irid=null,b=>b[5].deleteAttribute('uv')]){
    const b=args('a_irid');mutate(b);assert.equal(rig.sector(...b),undefined);
  }
});
test('lantern emission comes from SIME, tent has no specular or emission',()=>{
  for(const family of [glow,'a_simple_cbmp']){
    const a=args(family),m=rig.sector(...a);
    assert.equal(m.defines.AK_COMPRESSED,1);assert.equal(m.transparent,false);
    assert.equal(m.defines.AK_SPEC,+(family===glow));
    assert.equal(m.defines.AK_ANISO, family===glow?1:undefined);
    assert.equal(m.uniforms.emissionSheet?.value,a[6]?.[0]);
    assert.equal(m.uniforms.normalSheet.value,a[2]);
    for(const mutate of [b=>b[6]=family===glow?null:[sheet()],b=>b[2]=null,b=>b[2]=b[1],b=>b[3]=sheet()]){
      const b=args(family);mutate(b);assert.equal(rig.sector(...b),undefined);
    }
  }
});

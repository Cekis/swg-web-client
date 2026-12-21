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

const gloss={power:18,shine:[.8,.7,.6]};
const tex=(u=T.RepeatWrapping,v=T.RepeatWrapping)=>{
  const t=image();t.wrapS=u;t.wrapT=v;return t;
};
const clamp=T.ClampToEdgeWrapping;

test('only reviewed mesh surfaces opt in, with matching shader content and active HD lights',()=>{
  const p='appearance/frn_tech_console_table.apt',key='sector:'+p;
  assert.equal(sectorPath(key),p);
  assert.equal(sectorPath(key+'.alias'),undefined);
  const props=[{template:p}];
  sectorProps({...room,props,lights:[]},x=>x,assert.fail);
  assert.equal(props[0].previewModel,undefined);
  sectorProps({...room,props},x=>x,x=>x);
  assert.equal(props[0].previewModel,key);
  assert.equal(sectorSubset(p,Buffer.alloc(2),()=>undefined,assert.fail,'shader/frn_tech_console_table_asae23.sht'),undefined);
  assert.equal(createOriginalActorLighting(T,false).sector,undefined);
});

test('table reads the independent emissive/specular sheet with U repeat and V clamp',()=>{
  const s={family:'a_specmap_aniso_emismap',spec:'g',...gloss};
  const paint=tex(undefined,clamp),mask=tex(undefined,clamp);
  const route=(a,b)=>rig.sector(s,a,null,b,null,model(false));
  for(const [a,b] of [[paint,null],[paint,paint],[tex(),mask],[paint,tex(clamp)],[paint,tex()]])
    assert.equal(route(a,b),undefined);
  const m=route(paint,mask);
  assert.equal(m.defines.AK_CELL_TABLE,1);
  assert.equal(m.defines.AK_ANISO,1);
  assert.equal(m.defines.AK_SPEC,3);
  assert.equal(m.uniforms.mainSheet.value,paint);
  assert.equal(m.uniforms.specSheet.value,mask);
  assert.equal(m.uniforms.cellEnvironment,undefined);
  assert.equal(m.depthWrite,true);assert.equal(m.transparent,false);
  assert.ok(m.fragmentShader.includes('clamp(fillLight+texture2D(specSheet,tc).rgb+'));
});

test('lamp emission uses MAIN.a as a blend factor and leaves coverage opaque',()=>{
  for(const clampU of [false,true]){
    const s={family:'a_emismap',clampU},map=clampU?tex(clamp,clamp):tex();
    const route=t=>rig.sector(s,t,null,null,null,model(false));
    assert.equal(route(tex(clamp)),undefined);
    const m=route(map);
    assert.equal(m.defines.AK_CELL_SELF_LIGHT,1);assert.equal(m.defines.AK_SPEC,0);
    assert.equal(m.transparent,false);assert.equal(m.depthWrite,true);
    assert.ok(m.fragmentShader.includes('mix(value,paint.rgb,paint.a)'));
  }
});

test('specular scanners share the gloss texture when authored; ridged weapons use independent normals',()=>{
  const a=tex(),n=tex();
  const flat={...gloss,family:'a_specmap',spec:'a'};
  const m=rig.sector(flat,a,null,a,null,model(false));
  assert.equal(m.defines.AK_SPEC,3);assert.equal(m.defines.AK_ANISO,undefined);
  assert.equal(m.uniforms.specSheet.value,a);
  assert.equal(rig.sector(flat,a,null,null,null,model(false)),undefined);
  const ridge={...gloss,family:'a_specmap_bump_aniso',normal:'n'};
  assert.equal(rig.sector(ridge,a,n,null,null,model(false)),undefined);
  assert.equal(rig.sector(ridge,a,a,null,null,model()),undefined);
  const b=rig.sector(ridge,a,n,null,null,model());
  assert.equal(b.uniforms.normalSheet.value,n);assert.equal(b.defines.AK_SPEC,1);
  assert.equal(b.defines.AK_ANISO,1);
});

test('dual dye medical and compressed trophy materials cannot substitute a reflection or a gloss role',()=>{
  const a=tex(),n=tex(),g=tex();
  for(const packed of [false,true]){
    const s={...gloss,colors:[0xff0000,0xffffff],normal:'n',spec:packed?'s':null,
      family:packed?'h_color2_specmap_cbmp':'h_color2_bump'};
    const apply=t=>rig.sector(s,a,n,t,null,model());
    assert.equal(apply(packed?null:g),undefined);
    const m=apply(packed?g:null);
    assert.equal(m.defines.AK_DUAL,1);assert.equal(m.defines.AK_COMPRESSED,Number(packed));
    assert.equal(m.defines.AK_SPEC,packed?3:0);assert.equal(m.uniforms.cellEnvironment,undefined);
    assert.equal(m.uniforms.specSheet?.value,packed?g:undefined);
  }
});

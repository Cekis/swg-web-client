import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {furnish, furnitureMesh, sectionalSurface, litLampParts} from '../lib/sectional.js';
import {screenTracks} from '../public/materials.js';
import {createOriginalActorLighting} from '../public/original-actor.js';

const desk='appearance/frn_tech_console_sectional_b.apt';
const lamp='appearance/frn_all_lamp_free_s1_lit.apt';

test('only verified preview placements and exact component chains can activate',()=>{
  const rejected=()=>assert.fail('unrelated record');
  for(const index of [0,1,4,5,10,25,27,28,41,42]){
    const room={index,props:[{template:'desk'}]};
    furnish(room,()=>desk,rejected);
    furnish(room,()=>lamp+'.extra',rejected);
    assert.equal(room.props[0].previewModel,undefined);
    if(index!==5)furnish(room,()=>lamp,rejected);
  }
  const r={index:5,props:[{template:'lamp'}]};
  furnish(r,()=>lamp,k=>k);
  assert.equal(r.props[0].previewModel,'furnished:'+lamp);
  assert.equal(furnitureMesh('furnished:'+lamp+'.extra',rejected),undefined);
  assert.equal(furnitureMesh('furnished:'+lamp,()=>Buffer.from('changed')).path,lamp);
  assert.equal(furnitureMesh('furnished:'+desk,()=>null).path,desk);
  for(const key of ['shader/anim_console_screen_aef11.sht','shader/anim_frn_tech_console_sectional_asbe22.sht']){
    assert.equal(sectionalSurface(27,rejected,rejected,key),undefined);
    assert.equal(sectionalSurface(25,()=>Buffer.alloc(5),rejected,key),undefined);
  }
});

test('lamp lighting is scoped to the wrapped body and a matching lit cell',()=>{
  for(const [path,cells] of [[lamp,[5]],['appearance/frn_all_lamp_candlestick_tbl_s2_lit.apt',[4,41,42]]]){
    for(const index of [4,5,8,41,42])for(const lights of [[],[{}]])for(const environment of [undefined,'env']){
      const p={template:'candidate'};
      furnish({index,props:[p],lights,environment},()=>path,key=>key);
      assert.equal(!!p.previewModel,cells.includes(index));
      assert.equal(!!p.localLighting,!!(cells.includes(index)&&lights.length&&environment));
    }
  }
});

test('sectional raw MAIN switcher preserves order, repeats and disposal',async()=>{
  const frames={a:{},b:{},c:{}};
  const t=screenTracks((key,rank,mode)=>{
    assert.equal(mode,'hdEncoded');
    return frames[key];
  });
  const sheet={value:frames.a},material={};
  t.add(material,{keys:['a','b','c','b'],seconds:.5},0,sheet);
  await new Promise(resolve=>setImmediate(resolve));
  assert(!t.advance(.25));
  assert(t.advance(.25));assert.equal(sheet.value,frames.b);
  assert(t.advance(.5));assert.equal(sheet.value,frames.c);
  assert(t.advance(.5));assert.equal(sheet.value,frames.b);
  assert(t.advance(.5));assert.equal(sheet.value,frames.a);
  assert.equal(material.map,undefined);
  t.dispose();assert(!t.advance(2));
  const missing=screenTracks(()=>null);
  missing.add(material,{keys:['a','b'],seconds:1},0,sheet);
  await new Promise(resolve=>setImmediate(resolve));
  assert(!missing.advance(4));assert.equal(sheet.value,frames.a);
  missing.dispose();
});

test('emission comes from the normal alpha and specular from MAIN alpha only on the scoped material',()=>{
  const hd=createOriginalActorLighting(THREE,true);
  assert.equal(createOriginalActorLighting(THREE,false).sectional,undefined);
  const valid={sectional:{cell:10,power:20,specular:[.79,.79,.79]}};
  const main=new THREE.Texture(),normal=new THREE.Texture();
  const geo=new THREE.BufferGeometry();
  const draw=()=>hd.sectional(valid,main,normal,geo);
  assert.equal(draw(),undefined);
  assert(hd.set({lights:[{kind:'ambient',diffuse:[.1,.2,.3],specular:[0,0,0]}]}));
  assert.equal(draw(),undefined);
  geo.setAttribute('normal',new THREE.Float32BufferAttribute([0,0,1],3));
  geo.setAttribute('tangent',new THREE.Float32BufferAttribute([1,0,0,1],4));
  const mat=draw();
  assert.equal(mat.defines.AK_SECTIONAL,1);
  assert.equal(mat.uniforms.mainSheet.value,main);
  assert.equal(mat.uniforms.normalSheet.value,normal);
  assert.match(mat.fragmentShader,/clamp\(fillLight\+vec3\(data.a\)\+max/);
  assert.match(mat.fragmentShader,/float mask=paint.a;/);
  valid.sectional.cell=27;assert.equal(draw(),undefined);
  valid.sectional.cell=25;normal.colorSpace=THREE.SRGBColorSpace;
  assert.equal(draw(),undefined);
  mat.dispose();geo.dispose();main.dispose();normal.dispose();
});

test('lit floor lamp keeps the working atlas unless the matching UV mesh is available',()=>{
  const own='furnished:'+lamp,rejected=()=>assert.fail('unexpected material lookup');
  for(const source of [lamp,desk,own+'.extra',own.replace('_lit','')])
    assert.equal(litLampParts(source,rejected,rejected,rejected,rejected),undefined);
  for(const original of [()=>undefined,()=>Buffer.from('changed'),()=>{throw Error('drive unavailable')}])
    assert.equal(litLampParts(own,rejected,original,rejected,rejected),undefined);
});

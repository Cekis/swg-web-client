import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {monCalCornea} from '../lib/original-actor.js';
import {hdActorMaterial} from '../public/hd-actor.js';
import {createOriginalActorLighting} from '../public/original-actor.js';

function eye(){
  return {texture:'outer',skin:'skin',lit:true,
    actor:{family:'a_alpha_envmask_spec',shell:true,hd:true,envmask:true,power:70,specular:[2,2,2]},
    basis:Buffer.from([0,0,127,0,0,127,0,0,127]).toString('base64')};
}
function mesh(){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,0,1],2));
  g.setAttribute('skinIndex',new THREE.Uint8BufferAttribute(new Uint8Array(12),4));
  g.setAttribute('skinWeight',new THREE.Float32BufferAttribute([1,0,0,0,1,0,0,0,1,0,0,0],4));
  g.setIndex([0,1,2]);
  return g;
}
const read=async(key,rank,role)=>{
  assert.deepEqual([key,rank,role],['outer',4,'hdEncoded']);
  return new THREE.DataTexture(new Uint8Array(32*32*4),32,32);
};

test('HD eye shell preserves the iris and adds specular independently of coverage',async()=>{
  const g=mesh();
  const m=await hdActorMaterial(THREE,eye(),g,read,4);
  assert(m.transparent && !m.depthWrite && m.depthTest && m.side===THREE.FrontSide);
  assert.equal(m.blending,THREE.CustomBlending);
  assert.equal(m.blendSrc,THREE.OneFactor);
  assert.equal(m.blendDst,THREE.OneMinusSrcAlphaFactor);
  assert.deepEqual([...g.index.array],[0,2,1]);
  assert(m.lights && m.fog && !m.uniforms.cellEnvironment);
  assert.match(m.fragmentShader,/opacity=min\(1\.,mask\+mask\)/);
  assert.deepEqual(m.uniforms.shine.value.toArray(),[2,2,2]);
  assert.equal(m.uniforms.power.value,70);
});

test('Historical, unknown shader, missing channels and bad normals stay unmodified',async()=>{
  assert(!monCalCornea(Buffer.from('mon_m_eyetrans'),()=>assert.fail()));
  const g=mesh();
  const noRead=()=>assert.fail('unexpected map request');
  assert(!await hdActorMaterial(THREE,createOriginalActorLighting(THREE),eye(),g,noRead,4));
  for(const patch of [{hd:false},{family:'unknown'},{specular:[0,0,0]},{power:0},{envmask:false}]){
    const p=eye();Object.assign(p.actor,patch);
    assert(!await hdActorMaterial(THREE,p,g,noRead,4));
  }
  const wrong=await read('outer',4,'hdEncoded');wrong.colorSpace=THREE.SRGBColorSpace;
  for(const map of [null,wrong,new THREE.DataTexture(new Uint8Array(16),2,2)]){
    assert(!await hdActorMaterial(THREE,eye(),g,async()=>map,4));
  }
  assert(!await hdActorMaterial(THREE,{...eye(),basis:'AA=='},g,read,4));
  assert(!g.hasAttribute('normal'));
  assert.deepEqual([...g.index.array],[0,1,2]);
});

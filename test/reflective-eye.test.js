import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {opaqueEye} from '../lib/original-actor.js';
import {hdActorMaterial} from '../public/hd-actor.js';
import {createOriginalActorLighting} from '../public/original-actor.js';

const iris=()=>({texture:'iris',lit:true,color:0,skin:'fitted',
  actor:{hd:true,envmask:true,eye:true,family:'h_envmask_specmap',mask:'main',
    specular:[2,2,2],power:100,emissive:[0,0,0]},
  basis:Buffer.from([0,0,127,0,0,127,0,0,127]).toString('base64')});
function face(){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,0,1,0,1,0,0],3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,0,1,1,0],2));
  g.setAttribute('skinIndex',new THREE.Uint8BufferAttribute(new Uint8Array(12),4));
  g.setAttribute('skinWeight',new THREE.Float32BufferAttribute([1,0,0,0,1,0,0,0,1,0,0,0],4));
  g.setIndex([0,1,2]);
  return g;
}
const texture=async(key,rank,role)=>{
  assert.deepEqual([key,rank,role],['iris',1,'hdEncoded']);
  return new THREE.DataTexture(new Uint8Array(4096),32,32);
};

test('ordinary HD uses actual scene lights and no placeholder cube or alpha clipping',async()=>{
  const m=await hdActorMaterial(THREE,iris(),face(),texture,1);
  assert(m.defines.LIT_IRIS && m.lights && m.fog);
  assert(m.depthWrite && m.depthTest && !m.transparent && m.alphaTest===0);
  assert.equal(m.uniforms.pigment.value.getHex(),0);
  assert(!m.uniforms.cellEnvironment && !m.uniforms.hasEnvironment);
  assert.match(m.fragmentShader,/vec4\(base\+spec\*mask,1\.\)/);
});

test('no implicit historical, other family, missing data or shell crossover',async()=>{
  const fail=()=>assert.fail('unqualified texture read');
  assert(!opaqueEye('shader/sul_eye.sht',Buffer.from('untrusted'),fail));
  assert(!opaqueEye('shader/other.sht',Buffer.alloc(0),fail));
  for(const wrong of [{mask:'normal'},{family:'h_envmask'},{shell:true},{specular:[]},{power:NaN}]){
    const p=iris();Object.assign(p.actor,wrong);
    assert(!await hdActorMaterial(THREE,p,face(),fail,1));
  }
  for(const wrong of [{color:undefined},{secondary:0},{normal:'n'},{blend:true},{cutout:true}]){
    assert(!await hdActorMaterial(THREE,{...iris(),...wrong},face(),fail,1));
  }
});

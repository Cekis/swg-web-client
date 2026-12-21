import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createOriginalActorLighting} from '../public/original-actor.js';
import {originalFieldMesh} from '../public/original-field.js';
import {applyBasis} from '../public/materials.js';

function phase(){
  return {x:1,raw:.5,keyDirection:[0,0,1],fog:[.05,.05,.05]};
}
function field(){
  const phaseData=n=>Array.from({length:7},()=>[n,n,n]);
  return {sky:{planet:'rori',family:'mainswamp',phases:{noon:phase()}},
     survey:{layers:{v:1,lights:{1:phaseData(.3),2:phaseData(.1)}}}};
}
const surface=blend=>({
  foliage:true,blend,cutout:false,fieldSurface:{bump:false,family:blend?'a_alpha':'a_simple'},
  basis:Buffer.from([0,127,0,0,127,0,0,127,0]).toString('base64')
});
function triangle(){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,0,0,1,1,0,0],3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,0,1,1,0],2));
  g.setIndex([0,1,2]);return g;
}
const room={lights:[{kind:'ambient',diffuse:[.1,.1,.1],specular:[0,0,0]}]};
test('Original terrain objects use reflected winding once and share updated phase lights',()=>{
  const c=createOriginalActorLighting(THREE);
  const map=new THREE.Texture(),f=field();
  for(const blend of [true,false]){
    const p=surface(blend),g=triangle();
    assert(c.setExterior(f));
    const m=originalFieldMesh(THREE,c,p,map,null,g);
    assert(m);
    assert.deepEqual([...g.index.array],[0,2,1]);
    assert.equal(m.material.side,THREE.FrontSide);
    assert.equal(m.material.transparent,blend);
    assert.equal(m.material.depthWrite,!blend);
    assert.equal(m.material.uniforms.roomAmbient.value.x,.3);
    assert(c.setExterior(f,{...phase(),x:2,raw:.9}));
    assert.equal(m.material.uniforms.roomAmbient.value.x,.1);
    assert.equal(originalFieldMesh(THREE,c,p,map,null,g),undefined);
    assert.deepEqual([...g.index.array],[0,2,1]);
  }
});
test('Unknown passes, malformed frames, wrong color space and indoor views keep original fallback geometry',()=>{
  const c=createOriginalActorLighting(THREE),g=triangle(),p=surface(false),map=new THREE.Texture();
  assert(c.set(room));
  assert.equal(originalFieldMesh(THREE,c,p,map,null,g),undefined);
  assert(c.setExterior(field()));
  for(const bad of [{basis:''},{basis:Buffer.alloc(9).toString('base64')},{blend:true},{actor:{}},
    {normal:'normal'}, {foliage:false},{fieldSurface:{family:'other',bump:false}}])
    assert.equal(originalFieldMesh(THREE,c,{...p,...bad},map,null,g),undefined);
  map.colorSpace=THREE.SRGBColorSpace;
  assert.equal(originalFieldMesh(THREE,c,p,map,null,g),undefined);
  assert(!g.hasAttribute('normal'));assert.deepEqual([...g.index.array],[0,1,2]);
});
test('Skinned plain exterior actor slots reject missing hue and stay disabled after entering a room',()=>{
  const c=createOriginalActorLighting(THREE),g=triangle(),map=new THREE.Texture(),gloss=new THREE.Texture(),hue=new THREE.Texture();
  const actor={plain:true,exteriorOnly:true,specMap:'gloss',hueMap:'hue',
    family:'h_alpha_color2_envmask_specmap_prealpha',specular:[4,4,4],power:300};
  const p={lit:true,actor,basis:surface(false).basis,color:0x112233,secondary:0xffffff};
  g.setAttribute('skinIndex',new THREE.Uint8BufferAttribute(new Uint8Array(12),4));
  g.setAttribute('skinWeight',new THREE.Uint8BufferAttribute(new Uint8Array(12),4,true));
  assert(applyBasis(THREE,g,p));assert(c.setExterior(field()));
  assert.equal(c.plain(p,map,gloss,null,g),null);
  const m=c.plain(p,map,gloss,hue,g);
  assert.equal(m.blendSrc,THREE.OneFactor);assert.equal(m.blendDst,THREE.OneMinusSrcAlphaFactor);
  assert.equal(m.depthWrite,false);
  const opaque=c.plain({...p,actor:{...actor,family:'a_specmap',hueMap:undefined}},map,gloss,null,g);
  assert.equal(opaque.transparent,false);assert.equal(opaque.depthWrite,true);
  c.set(room);assert.equal(c.plain(p,map,gloss,hue,g),null);
});

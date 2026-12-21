import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {textureCache,sourceSize} from '../public/materials.js';
import {previewProfile,visualProfile} from '../public/visual-profile.js';
import {createOriginalActorLighting} from '../public/original-actor.js';

function sheet(){
  const bytes=Buffer.alloc(5592560);
  for(const [at,value] of [[0,0x20534444],[4,124],[12,2048],[16,2048],[28,12],
    [76,32],[80,4],[84,0x35545844]])bytes.writeUInt32LE(value,at);
  return bytes;
}
test('portable roughness reads only in a High indoor preview',async()=>{
  let reads=0;
  for(const [inside,profile] of [[false,previewProfile('hd','high')],[true,visualProfile('hd')],
    [true,previewProfile('historical')],[true,previewProfile('hd','economy')],[true,previewProfile('hd','balanced')]]){
    const cache=textureCache(THREE,async()=>{reads++;return sheet();},profile.hd,1,profile,null,inside);
    assert.equal(await cache.propTexture('id',0,{},'tableFinish'),null);
    cache.dispose();
  }
  assert.equal(reads,0);
  const cache=textureCache(THREE,async()=>Buffer.alloc(16),true,1,previewProfile('hd'),null,true);
  assert.equal(await cache.propTexture('bad',0,{},'tableFinish'),null);
  cache.dispose();
});

test('the table uses G at TC0 under the local key and keeps a plain opaque fallback',async()=>{
  const cache=textureCache(THREE,async()=>sheet(),true,1,previewProfile('hd'),null,true);
  const cell=createOriginalActorLighting(THREE,true);
  cell.set({lights:[{kind:'parallel',direction:[0,-1,0],diffuse:[1,1,1],specular:[.7,.6,.5]}]});
  const map=new THREE.Texture(),normal=new THREE.Texture(),geo=new THREE.BufferGeometry();
  geo.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(3),3));
  geo.setAttribute('tangent',new THREE.BufferAttribute(new Float32Array(4),4));
  const mask=await cache.propTexture('table',0,cell,'tableFinish');
  assert.deepEqual(sourceSize(mask),{width:2048,height:2048,skip:2});
  const draw=(tex,plate=false)=>cell.portable(map,normal,null,geo,plate,tex);
  const before=draw(null),after=draw(mask);
  assert.equal(after.uniforms.tableSheet.value,mask);
  assert.equal(after.uniforms.roomKeyShine,before.uniforms.roomKeyShine);
  assert.equal(after.uniforms.mainSheet.value,map);
  assert.equal(after.uniforms.normalSheet.value,normal);
  assert.equal(after.vertexShader,before.vertexShader);
  assert.equal(after.depthWrite,true);
  assert.equal(after.transparent,false);
  assert.equal(after.defines.AK_SPEC,0);
  assert.equal(after.defines.AK_TABLE_FINISH,1);
  for(const m of [before,after]){
    assert.equal(m.defines.AK_CELL_LINEAR,undefined);
    assert.equal(m.defines.AK_AUTHORED_PROP,1);
  }
  assert.match(after.fragmentShader,/vec3 base=paint.rgb\*hue\*diffuse;/);
  assert.match(after.fragmentShader,/sRGBTransferEOTF\(vec4\(base,1.\)\).rgb\+glint/);
  assert.doesNotMatch(before.fragmentShader,/tableSheet/);
  assert.match(after.fragmentShader,/tableLight\(n,sourceT,halfT,roomKeyShine,texture2D\(tableSheet,tc\)\.g\)/);
  assert.equal(draw(mask,true).fragmentShader,before.fragmentShader);
  for(const [property,bad] of [['colorSpace',THREE.SRGBColorSpace],['flipY',true],['premultiplyAlpha',true],
     ['wrapT',THREE.ClampToEdgeWrapping],['mipmaps',[]],['format',THREE.RedFormat]]){
    const old=mask[property];
    mask[property]=bad;
    assert.equal(draw(mask).fragmentShader,before.fragmentShader);
    mask[property]=old;
  }
  let disposed=0;
  mask.addEventListener('dispose',()=>disposed++);
  cache.releaseProps(cell);
  await Promise.resolve();
  assert.equal(disposed,1);
  cache.dispose();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {localProps,portablePath,portableSubset} from '../lib/portable-props.js';
import {textureCache} from '../public/materials.js';
import {createOriginalActorLighting} from '../public/original-actor.js';

const stem='appearance/edb_con_barrel_lg_s1.apt';
const fail=()=>assert.fail('unqualified prop');
test('a local furnishing must be known, independently lit and untouched by another route',()=>{
  const id='portable:'+stem;
  assert.equal(portablePath(id),stem);
  for(const key of [stem,id+'.extra',id+'\0',null,'portable:appearance/../'+stem,'tree:'+stem]){
    assert.equal(portablePath(key),undefined);
    assert.equal(portableSubset(key,Buffer.of(1),fail,fail),undefined);
  }
  for(const room of [{lights:[{}]},{environment:'inside'},{lights:[],environment:'inside'}])
    localProps({...room,props:[{}]},()=>stem,fail);
  const props=[{template:'other'},{template:stem,previewModel:'first'},{template:stem}];
  localProps({props,environment:'inside',lights:[{}]},n=>n,n=>n);
  assert.deepEqual(props,[{template:'other'},{template:stem,previewModel:'first'},
    {template:stem,previewModel:id,localLighting:true}]);
  assert.equal(portableSubset(id,Buffer.of(1),()=>undefined,fail),undefined);
});

function pigment(){
  const file=Buffer.alloc(132);
  file.write('DDS ');
  for(const [i,n]of [[4,124],[8,8],[12,1],[16,1],[20,4],[28,1],[76,32],
    [80,65],[88,32],[92,0xff0000],[96,0xff00],[100,0xff],[104,0xff000000]])
    file.writeUInt32LE(n,i);
  file.set([24,32,64,127],128);
  return file;
}

test('two cells share one sheet, release at the last exit and isolate a later return',async()=>{
  const cache=textureCache(THREE,async()=>pigment(),true,1);
  const a={},b={};
  let count=0;
  const one=await cache.propTexture('key',4,a);
  assert.equal(one.colorSpace,THREE.NoColorSpace);
  assert.equal(one,await cache.propTexture('key',4,b));
  assert.equal(await cache.propTexture('key',4,a,true),null);
  one.addEventListener('dispose',()=>count++);
  cache.releaseProps(a);
  await Promise.resolve();assert.equal(count,0);
  cache.releaseProps(b);
  await Promise.resolve();assert.equal(count,1);
  const two=await cache.propTexture('key',4,{});
  assert.notEqual(one,two);
  two.addEventListener('dispose',()=>count++);
  cache.dispose();cache.dispose();await Promise.resolve();
  assert.equal(count,2);
  assert.equal(cache.propTexture('key',4,{}),null);
  assert.equal(textureCache(THREE,fail,false,1).propTexture('key',4,a),null);
});

test('closing a viewport before a map arrives never constructs a texture',async()=>{
  const pending=Promise.withResolvers(),cache=textureCache(THREE,()=>pending.promise,true,1);
  const request=cache.propTexture('key',4,{});
  cache.dispose();
  pending.resolve(pigment());
  assert.equal(await request,null);
});

test('non-emissive portable effects use the owning cell, gamma data, opaque MAIN and no specular',()=>{
  const local=createOriginalActorLighting(THREE,true);
  const paint=new THREE.Texture(),normal=new THREE.Texture(),cube=new THREE.CubeTexture();
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(3),3));
  geo.setAttribute('tangent',new THREE.BufferAttribute(new Float32Array(4),4));
  assert(!local.portable(paint,normal,null,geo));
  assert(local.set({lights:[{kind:'ambient',diffuse:[.2,.3,.4],specular:[0,0,0]}]}));
  const m=local.portable(paint,normal,null,geo);
  assert.equal(m.defines.AK_SPEC,0);
  assert.equal(m.uniforms.normalSheet.value,normal);
  assert.equal(m.transparent,false);
  assert.equal(m.uniforms.actorEmission.value.length(),0);
  assert(!local.portable(paint,null,cube,geo));
  geo.deleteAttribute('tangent');
  assert(!local.portable(paint,normal,null,geo));
  assert(!local.portable(paint,null,cube,geo));
  cube.colorSpace=THREE.SRGBColorSpace;
  const masked=local.portable(paint,null,cube,geo);
  assert.equal(masked.defines.AK_ENV_MASK,1);
  assert.equal(masked.defines.AK_SPEC,0);
  paint.colorSpace=THREE.SRGBColorSpace;
  assert(!local.portable(paint,null,cube,geo));
});

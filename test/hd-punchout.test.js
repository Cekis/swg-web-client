import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {textureCache} from '../public/materials.js';
import {originalPunchout} from '../lib/original-fixture.js';

function sample(){
  const b=Buffer.alloc(148);
  b.write('DDS ');
  for(const [i,k] of [[4,124],[8,8],[12,2],[16,2],[20,8],[28,2],[76,32],[80,65],[88,32],
      [92,0xff0000],[96,0xff00],[100,0xff],[104,0xff000000]])b.writeUInt32LE(k,i);
  for(const [i,a] of [0,127,128,255,52].entries())b.set([1,2,3,a],128+i*4);
  return b;
}

test('HD cutouts isolate both axes and the transfer role, preserving authored alpha, mips and ownership',async()=>{
  let reads=0,disposed=0;
  const cache=textureCache(THREE,()=>{reads++;return sample();},true,8);
  const maps=new Set();
  for(const role of [false,'hdEncoded']){
    for(const [clamp,s,t] of [[false,0,0],['clampU',1,0],['clampV',0,1],['clampUV',1,1]]){
      const map=await cache.texture('atlas',1,role,clamp);
      assert.equal(map,await cache.texture('atlas',4,role,clamp));
      if(!clamp)assert.equal(map,await cache.texture('atlas',0,role));
      assert(!maps.has(map));
      maps.add(map);
      assert.equal(map.wrapS,s?THREE.ClampToEdgeWrapping:THREE.RepeatWrapping);
      assert.equal(map.wrapT,t?THREE.ClampToEdgeWrapping:THREE.RepeatWrapping);
      assert.equal(map.colorSpace,role?THREE.NoColorSpace:THREE.SRGBColorSpace);
      assert.deepEqual(map.mipmaps.flatMap(m=>Array.from(m.data).filter((_,i)=>i%4===3)),[0,127,128,255,52]);
      map.addEventListener('dispose',()=>disposed++);
    }
  }
  assert.equal(reads,8);
  cache.dispose();cache.dispose();await Promise.resolve();assert.equal(disposed,8);
});

test('Unrelated channels and Historical do not accept HD sampler overrides',async()=>{
  const fail=()=>assert.fail('no texture or shader read expected');
  const hd=textureCache(THREE,fail,true,2),stock=textureCache(THREE,fail,false,2);
  assert.equal(stock.texture('atlas',1,false,'clampUV'),null);
  assert.equal(stock.texture('atlas',1,'encoded','clampU'),null);
  for(const role of [true,'hdCard','terrain','cellORM'])assert.equal(hd.texture('atlas',1,role,'clampUV'),null);
  for(const shader of [null,Buffer.from('a_punchout'),Buffer.alloc(128)]){
    assert.equal(originalPunchout(shader,fail,false),undefined);
    assert.equal(originalPunchout(shader,fail,true),undefined);
  }
  hd.dispose();stock.dispose();
});

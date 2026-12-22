import test from 'node:test';
import assert from 'node:assert/strict';
import {screenTracks} from '../public/materials.js';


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

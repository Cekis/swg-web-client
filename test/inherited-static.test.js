import test from 'node:test';
import assert from 'node:assert/strict';
import {staticFields,inheritedStatic} from '../lib/inherited-static.js';

const base='object/static/structure/general/shared_planter_generic_style_1.iff';
const top='object/static/structure/naboo/shared_planter_naboo_theed_style_1.iff';
const name=s=>Buffer.from(s+'\0','latin1');
function chunk(tag,...parts){
  const raw=Buffer.concat(parts),head=Buffer.alloc(8);
  head.write(tag);head.writeUInt32BE(raw.length,4);
  return Buffer.concat([head,raw]);
}
const form=(tag,...items)=>chunk('FORM',Buffer.from(tag),...items);
const parent=n=>form('DERV',chunk('XXXX',name(n)));
const own=s=>Buffer.concat([Buffer.from([1]),name(s)]);
const unset=Buffer.from([0]);
function fixture({first=base,second=base,app=unset,portal=unset,count=2,duplicate=false}={}){
  return form('STAT',parent(first),form('0000',chunk('PCNT',Buffer.alloc(4))),
    form('SHOT',parent(second),form('0007',
      chunk('PCNT',Buffer.from([count,0,0,0])),
      chunk('XXXX',name('appearanceFilename'),app),
      chunk('XXXX',name(duplicate?'appearanceFilename':'portalLayoutFilename'),portal))));
}
test('an inherited value and an explicit empty override are different',()=>{
  assert.deepEqual(staticFields(fixture()),{parent:base,appearance:null,portal:null});
  assert.deepEqual(staticFields(fixture({app:own('')})),{parent:base,appearance:'',portal:null});
  const path='appearance/test.apt';
  assert.deepEqual(staticFields(fixture({app:own(path),portal:own('')})),{parent:base,appearance:path,portal:''});
});
test('reject mixed parents, unsupported layouts, unsafe file names and invalid strings',()=>{
  for(const b of [
    fixture({second:top}),fixture({duplicate:true}),fixture({count:1}),
    fixture({first:'object/static/../shared_test.iff',second:'object/static/../shared_test.iff'}),
    fixture({portal:Buffer.from([2,1,0])}),fixture({app:Buffer.from([1])}),
    fixture({app:Buffer.from([1,0,1])}),fixture({app:Buffer.from([0,0])}),
    fixture().subarray(0,-1),Buffer.concat([fixture(),Buffer.alloc(4)]),Buffer.alloc(4097),null
  ])assert.equal(staticFields(b),undefined);
});
test('untrusted data and cyclic templates never grant access to an ancestor',()=>{
  let calls=0;
  const read=()=>{calls++;throw Error('must not read')};
  for(const path of [top,base,'../'+top,top+'\n',top.toUpperCase(),undefined])
    for(const data of [fixture(),fixture({first:top,second:top}),fixture({app:own('')}),fixture({app:own('appearance/no.prt')}),null])
      assert.equal(inheritedStatic(path,data,read),undefined);
  assert.equal(calls,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {pillarCorners,pillarParts} from '../lib/pillar.js';

test('pillar keeps stock position, smoothing and UV, splits mirrored texture frames',()=>{
  const v=Buffer.alloc(32*4);
  [[0,0,0],[1,0,1],[0,1,0],[-1,0,1]].forEach(([x,y,u],i)=>{
    [x,y,0,0,0,1,u,y].forEach((q,j)=>v.writeFloatLE(q,i*32+j*4));
  });
  const indices=Buffer.from([0,0,1,0,2,0,0,0,2,0,3,0]);
  const before=Buffer.from(v);
  const out=pillarCorners(v,indices);
  assert.equal(out.count,6);
  for(let i=0;i<6;++i){
    const a=indices[i*2]*32;
    assert.equal(out.ids.readUInt16LE(2*i),i);
    assert.deepEqual(out.v.subarray(48*i,48*i+32),v.subarray(a,a+32));
    const sign=i<3?1:-1;
    assert.equal(out.v.readFloatLE(48*i+32),sign);
    assert.equal(out.v.readFloatLE(48*i+44),sign);
  }
  assert.deepEqual(before,v);
  assert.equal(pillarCorners(v,Buffer.alloc(6)),undefined);
  assert.equal(pillarCorners(v,Buffer.alloc(6,255)),undefined);
  assert.equal(pillarCorners(v,indices.subarray(1)),undefined);
  v.writeFloatLE(NaN,24);
  assert.equal(pillarCorners(v,indices),undefined);
});

test('only the verified local HD pillar can request the stock shape',()=>{
  const path='appearance/mesh/poi_all_impl_bunker_pillar_s01_l0.msh';
  const key='appearance/poi_all_impl_bunker_pillar_s01.apt';
  for(const mode of ['','hall8:','fitted:','portable:','sector:']){
    const result=pillarParts(mode+key,path,Buffer.alloc(30),assert.fail,assert.fail,assert.fail);
    assert.equal(result,undefined);
  }
});

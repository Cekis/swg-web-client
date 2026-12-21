import assert from 'node:assert/strict';
import test from 'node:test';
import {radialCountsMatch,decodeCards} from '../public/rori-census.js';

const packed=(index,count)=>({index,count,points:Buffer.alloc(80*count).toString('base64')});
function frame(near,far){
  return {sets:[packed(0,near-1),packed(0,1),packed(1,far)],layers:[{count:near},{count:far}]};
}

test('moving a short distance changes the accepted near count with its recorded header',()=>{
  for(const count of [22312,22314])assert(radialCountsMatch(frame(count,194)));
  const b=frame(7,4);
  b.layers[0].count=6;
  b.layers[1].count=5;
  assert(!radialCountsMatch(b),'matching totals alone cannot cross the near/far boundary');
  assert(!radialCountsMatch({sets:b.sets}));
});

test('packed points reject truncation, a foreign lane and non-finite input',()=>{
  const b=frame(7,4);
  const last=b.sets.at(-1);
  assert.equal(decodeCards(last).length,4*20);
  last.index=2;
  assert(!radialCountsMatch(b));
  last.index=1;
  last.points=last.points.slice(0,-4);
  assert(!radialCountsMatch(b));
  assert.throws(()=>decodeCards(last),/block/);
  const data=Buffer.alloc(80*4);
  data.writeFloatLE(Infinity,20);
  last.points=data.toString('base64');
  assert.throws(()=>decodeCards(last),/values/);
  last.points=data.subarray(1).toString('base64');
  assert.throws(()=>decodeCards(last),/size|block/);
});

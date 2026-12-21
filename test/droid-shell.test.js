import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cornerFrames,droidShell} from '../lib/droid-shell.js';

const tri=()=>[
  {p:[0,0,0],n:[0,0,1],u:0,v:0},
  {p:[1,0,0],n:[0,0,1],u:1,v:0},
  {p:[0,1,0],n:[0,0,1],u:0,v:1}
];

test('two triangles sharing a UV seam keep opposite tangent handedness after Z reflection',()=>{
  const [a,b,c]=tri(),d={...c,p:[0,-1,0]};
  const bytes=JSON.stringify([a,b,c,d]);
  for(const tangent of cornerFrames([a,b,c]))assert.deepEqual(tangent,[127,0,-0,-127]);
  const other=cornerFrames([a,d,b]);
  assert.equal(other.length,3);
  for(const [x,y,z,w] of other){
    assert.equal(x,127);
    assert.equal(Math.abs(y)+Math.abs(z),0);
    assert.equal(w,127);
  }
  assert.equal(bytes,JSON.stringify([a,b,c,d]));
});

test('discard an entire face on untrustworthy frame evidence',()=>{
  for(const damage of [
    ([a])=>a.n=[0,0,-1],
    ([a])=>a.n=[1,0,0],
    ([a])=>a.n=[0,1,.001],
    ([a])=>a.n=[0,0,0],
    ([a])=>a.p[1]=NaN,
    ([a])=>a.u=NaN,
    ([,b])=>b.u=0,
    ([,b])=>b.p=[0,2,0],
    ([,,c])=>{c.u=1;c.v=.00001;}
  ]){
    const points=tri();
    damage(points);
    assert.equal(cornerFrames(points),undefined);
  }
});

test('unrecognized prop bytes never read optional textures or alter materials',()=>{
  const objects=[{texture:'base'},{texture:'light'}];
  const fail=()=>assert.fail('unexpected lookup');
  droidShell(Buffer.alloc(96),objects,fail,fail);
  assert.deepEqual(objects,[{texture:'base'},{texture:'light'}]);
});

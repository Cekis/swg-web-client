import test from 'node:test';
import assert from 'node:assert/strict';
import {previewDoors} from '../public/navigation.js';
import {bunkerDoors} from '../lib/portal-surfaces.js';

const matrix=[1,0,0,10,0,1,0,-18,0,0,1,-57];
const rooms=[5,6].map(index=>({index,doors:[{id:6,matrix,other:11-index,model:'door'}]}));
const pose=(x,z,room=5)=>({position:[10+x,-18,-57+z],room});
function leaf(detail=true){
  return {matrix:{set(...v){this.v=v;}},clone:leaf,children:[{material:{defines:{AK_CELL_DETAIL:detail}}}]};
}
function setup(load=async()=>leaf()){
  const items=new Set();
  const scene={add:a=>items.add(a),remove:a=>items.delete(a)};
  return {items,...previewDoors(scene,load,()=>{})};
}
test('a reciprocal pair has one set of mirrored panels and preserves clearance in both directions',async()=>{
  const m=setup();
  m.sync([...rooms].reverse(),pose(0,42));
  await Promise.resolve();
  assert.equal(m.items.size,2);
  const [a,b]=m.items;
  assert.equal(a.matrix.v[0],1);
  assert.equal(b.matrix.v[0],-1);
  assert.equal(a.matrix.v[11],57);
  assert.equal(a.matrix.v[3],b.matrix.v[3]);
  assert(!m.step(pose(0,30,4),.15));
  assert(m.step(pose(0,30,6),.075));
  assert(Math.abs(a.matrix.v[3]-9.55)<1e-5);
  assert(m.step(pose(0,35),.075));
  assert(Math.abs(b.matrix.v[3]-a.matrix.v[3]-1.8)<1e-5);
  m.sync(rooms,pose(0,1));
  assert.deepEqual([...m.items],[a,b]);
  m.step(pose(-.95,.2,5),.01);
  assert(!a.visible&&b.visible);
  m.step(pose(.95,-.2,6),.01);
  assert(a.visible&&!b.visible);
  m.step(pose(0,49),.15);
  assert(a.visible&&b.visible&&a.matrix.v[3]===b.matrix.v[3]);
  m.step(pose(0,0,6),.01);
  assert(Math.abs(b.matrix.v[3]-a.matrix.v[3]-1.8)<1e-5);
  m.sync([]);assert.equal(m.items.size,0);
});
test('cleared, late, missing and non-detail fixture loads never create a blocker',async()=>{
  const pending=[];
  const m=setup(()=>new Promise(resolve=>pending.push(resolve)));
  m.sync(rooms,pose(0,40));m.sync(rooms.slice(1),pose(0,40,6));
  assert.equal(pending.length,2);
  pending[0](leaf());await Promise.resolve();assert.equal(m.items.size,0);
  pending[1](leaf(false));await Promise.resolve();assert.equal(m.items.size,0);
  m.sync([]);m.sync(rooms,pose(0,40));m.sync([]);
  pending[2](leaf());await Promise.resolve();assert.equal(m.items.size,0);
  for(const missing of [async()=>undefined,async()=>{throw Error('no geometry')}]){
    const next=setup(missing);
    next.sync(rooms,pose(0,40));await Promise.resolve();assert.equal(next.items.size,0);
  }
  const input=structuredClone(rooms);const fail=()=>assert.fail('unexpected asset read');
  bunkerDoors(Buffer.alloc(64),Buffer.alloc(4),input,fail,fail);
  assert.deepEqual(input,rooms);
});

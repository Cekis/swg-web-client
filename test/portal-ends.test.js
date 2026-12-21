import assert from 'node:assert/strict';
import test from 'node:test';
import {previewScene} from '../lib/scene.js';

function building(){
  return Array.from({length:45},(_,index)=>({
    index,name:'room'+index,links:[],model:'m'+index,triangles:[[0,0,0,0,0,1,1,0,1]],
  }));
}
const view=(rooms,index,edition='hd')=>previewScene({edition,building:()=>rooms},index);

test('a distant pair of leaves cannot block the live door on approach',()=>{
  const rooms=building();
  const leaf={id:36,model:'door',matrix:[1,0,0,-134.5,0,1,0,-34,0,0,1,-203]};
  rooms[34].doors=[{...leaf,other:35}];
  rooms[35].doors=[{...leaf,other:34}];
  rooms[33].links=[34,36];
  rooms[36].links=[33];
  const end={index:34,model:'m34'};
  rooms[36].passages=[end];
  const p=view(rooms,36);
  assert.deepEqual(p.rooms.map(r=>r.index),[36,33]);
  const [a,b]=p.passages[0].props;
  assert(a.localLighting && b.localLighting);
  assert.equal(a.model,leaf.model);
  assert.deepEqual(a.matrix,leaf.matrix);
  assert.equal(b.matrix[0],-1);assert.equal(b.matrix[10],-1);
  assert.equal(b.matrix[3],-134.5);assert.equal(b.matrix[11],-203);
  assert(!end.props);
  const closer=view(rooms,33);
  assert.equal(closer.passages,undefined);
  assert.deepEqual(closer.rooms.find(r=>r.index===34).doors,rooms[34].doors);
  assert(!view(rooms,36,'historical').passages);
  rooms[35].doors=[];
  assert(!view(rooms,36).passages[0].props);
});

test('cave extension requires a matching middle gate and does not add floors',()=>{
  const rooms=building();
  rooms[37].links=[36,38];
  const first={center:[0,0,1],extent:[1,1,0]};
  const joint={center:[1,0,3],extent:[0,1,1]};
  rooms[37].passages=[{index:39,model:'m39',entry:first,...joint}];
  const last={index:40,model:'m40',entry:structuredClone(joint),center:[2,0,5],extent:[1,1,0]};
  rooms[38].passages=[last];
  const p=view(rooms,37);
  assert.deepEqual(p.rooms.map(r=>r.index),[37,36,38]);
  assert.deepEqual(p.passages[1],{...last,entry:first});
  assert.equal(rooms[37].passages.length,1);
  assert(!view(rooms,37,'historical').passages);
  last.heldDoor=1;
  assert.equal(view(rooms,37).passages.length,1);
  delete last.heldDoor;
  last.entry.center[0]=100;
  assert.equal(view(rooms,37).passages.length,1);
});

test('a cold untrimmed preview end gets receive heights but never distant walk triangles or navigable props',()=>{
  const rooms=building();
  rooms[27].links=[28];
  rooms[29].triangles=[[0,-3,1, 0,-4,0, 1,-1,0]];
  const target={index:29,model:'m29'};
  rooms[27].passages=[target];
  const end=()=>view(rooms,27).passages[0];
  assert(!end().floorBand);
  rooms[29].props=[{previewModel:'crate'}];
  assert.deepEqual(end(),{...target,floorBand:[-4,-1]});
  assert(!target.floorBand);
  assert.deepEqual(view(rooms,27).rooms.map(r=>r.index),[27,28]);
  assert(!view(rooms,27,'historical').passages);
  for(const change of [{sections:[1]},{arm:{}},{model:'other'}]){
    rooms[27].passages=[{...target,...change}];
    assert(!end().floorBand);
  }
  rooms[27].passages=[target];
  rooms[29].triangles[0][1]=NaN;
  assert(!end().floorBand);
});

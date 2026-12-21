import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {bakeFloor} from '../public/interior-floor.js';
import {createOriginalWalls} from '../public/original-wall.js';

function fixture(){
  const room={props:[{}],triangles:[[-3,0,-3, 3,0,-3, 3,0,3],[-3,0,-3, 3,0,3, -3,0,3]],
    lights:[{kind:'parallel',diffuse:[1,.9,.8],direction:[.6,.8,0]}]};
  const mesh=new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial());
  mesh.position.set(.75,.5,-1.5);
  return {room,mesh};
}
function at(data,x,z){
  const {rect:r,map:{image}}=data;
  const u=Math.floor((x-r.x)*r.z*image.width);
  const v=Math.floor((z-r.y)*r.w*image.height);
  return image.data[v*image.width+u];
}
test('static occlusion follows real transformed mesh coverage and decays from the edges',()=>{
  const {room,mesh}=fixture();
  for(const rays of [5,8]){
    const map=bakeFloor(T,room,[mesh],rays);
    assert.ok(at(map,.75,-1.5)>216);
    assert.equal(at(map,.75,1.5),0);
    assert.ok(at(map,1.24,-1.5)>at(map,1.28,-1.5));
    assert.ok(at(map,1.27,-1.5)>0);
    assert.equal(at(map,1.91,-1.5),0);
    assert.equal(map.map.format,T.RedFormat);
    const clone=mesh.clone();
    assert.deepEqual(bakeFloor(T,room,[mesh,clone],rays).map.image.data,map.map.image.data);
    clone.position.y+=.5;
    assert.ok(at(bakeFloor(T,room,[clone],rays),.75,-1.5)<at(map,.75,-1.5)*.5);
  }
});
test('reject elevated, cutout, transparent and below-floor casters, steep floors and large spans',()=>{
  const {room,mesh}=fixture();
  assert.equal(bakeFloor(T,room,[mesh],0),undefined);
  assert.equal(bakeFloor(T,room,[],8),undefined);
  for(const edit of [b=>b.position.y+=3,b=>b.position.y-=2,b=>b.visible=false,b=>b.material.transparent=true,
    b=>b.material.alphaTest=.5,b=>b.material.depthWrite=false]){
    const {mesh:box}=fixture();edit(box);
    assert.equal(bakeFloor(T,room,[box],5),undefined);
  }
  for(const [i,v] of [[4,.3],[3,900],[1,NaN],[0,Infinity]]){
    const other=structuredClone(room);other.triangles[1][i]=v;
    assert.equal(bakeFloor(T,other,[mesh],8),undefined);
  }
});
test('room departure releases the floor sampler exactly once and clears the next visit',()=>{
  const {room,mesh}=fixture();
  const sink=createOriginalWalls(T,25,true);
  const map=bakeFloor(T,room,[mesh],5);
  let disposed=0;
  map.map.addEventListener('dispose',()=>disposed++);
  sink.setFloor(map);sink.setFloor(null);sink.setFloor(null);
  assert.equal(disposed,1);
});

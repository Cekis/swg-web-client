import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {addSockets,socketMounts} from '../public/console-sockets.js';

// Synthetic atlas triangles. No original mesh data required.
function face(n=3555,ports=2){
  const uv=new T.BufferAttribute(new Float32Array(2*n),2);
  const p=new T.BufferAttribute(new Float32Array(3*n),3);
  const ids=[];
  for(let i=0;i<ports;i++){
    for(const [j,[u,v]] of [[-6,-6],[8,-6],[0,7]].entries()){
      const k=i*3+j;
      p.setXYZ(k,i*.45+u*.0065,.8486-v*.007,0);
      uv.setXY(k,(238.10+u)/512,(486.88+v)/512);
      ids.push(k);
    }
  }
  return new T.BufferGeometry().setAttribute('position',p).setAttribute('uv',uv).setIndex(ids);
}
test('only complete sets of unique front-facing mounts receive geometric probe ports',()=>{
  for(const [vertices,count,cell] of [[3555,2,25],[3960,2,10],[15210,8,10]]){
    const geo=face(vertices,count);
    const centers=socketMounts(T,geo,cell);
    assert.equal(centers.length,count);
    assert.equal(socketMounts(T,geo,1).length,0);
    for(const [i,m] of centers.entries()){
      assert.ok(m.center.distanceTo(new T.Vector3(i*.45,.8486,0))<1e-5);
      assert.ok(m.Z.z>.99);
    }
    assert.equal(socketMounts(T,face(vertices,count-1),cell).length,0);
    assert.equal(socketMounts(T,face(vertices+1,count),cell).length,0);
  }
});
test('invalid UV, orientation, height, duplicate triangle or index cancels the entire assembly',()=>{
  for(const corrupt of [
    g=>g.attributes.uv.setX(3,NaN),
    g=>g.attributes.uv.setY(5,2.1),
    g=>g.attributes.position.setZ(4,1),
    g=>g.attributes.position.setY(5,1),
    g=>g.setIndex([0,1,2,0,1,2]),
    g=>g.setIndex([0,1,2,3,4,5,3555,4,3])
  ]){
    const g=face();corrupt(g);
    assert.deepEqual(socketMounts(T,g,25),[]);
  }
});
test('insets and chamfers use the body lights and stay attached across clones without changing the atlas',()=>{
  const body=new T.Mesh(face(),new T.ShaderMaterial());
  const sheet=body.geometry.attributes.uv.array.slice();
  assert.equal(addSockets(T,body,25,0),undefined);
  const mesh=addSockets(T,body,25),lite=addSockets(T,body.clone(),25,24);
  assert.equal(body.children.length,1);
  assert.equal(body.clone().children[0].geometry,mesh.geometry);
  assert.equal(body.material.uniforms,mesh.material.uniforms);
  assert.equal(mesh.geometry.index.count,lite.geometry.index.count*2);
  assert.deepEqual(body.geometry.attributes.uv.array,sheet);
  const {position:p,normal:n,finish}=mesh.geometry.attributes;
  assert.equal(p.count,finish.count);
  const q=new T.Vector3();
  for(let i=0;i<p.count;i++){
    assert.ok(Math.abs(q.fromBufferAttribute(n,i).length()-1)<1e-5);
    assert.ok(p.getZ(i)>0 && p.getZ(i)<.04);
  }
  const bounds=mesh.geometry;
  bounds.computeBoundingBox();
  assert.ok(bounds.boundingBox.max.z-bounds.boundingBox.min.z>.015);
});

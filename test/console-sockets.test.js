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

test('mounted sectional ports open only on the face and close behind it',()=>{
  const g=face(),p=g.attributes.position,uv=g.attributes.uv;
  // Same UVs at a different scale on the back plate and a trim strip.
  for(let i=0;i<3;i++){
    p.setXYZ(i+6,p.getX(i)*.8,p.getY(i),-.045);
    p.setXYZ(i+9,p.getX(i)*.8+1,p.getY(i),0);
    for(const k of [i+6,i+9])uv.setXY(k,uv.getX(i),uv.getY(i));
  }
  g.setIndex([0,1,2,3,4,5,6,7,8,9,10,11]);
  const body=new T.Mesh(g,new T.ShaderMaterial({defines:{AK_SECTIONAL:1}}));
  const socket=addSockets(T,body,25);
  assert.equal(body.material.defines.AK_PROBE_BORE,1);
  const seat=g.getAttribute('socketSeat');
  assert.equal(seat.count,p.count);
  for(let i=0;i<6;i++){
    assert.equal(seat.getZ(i),1);
    assert.ok(Math.abs(seat.getX(i)-(uv.getX(i)*512-238.10))<.0001);
    assert.ok(Math.abs(seat.getY(i)+(uv.getY(i)*512-486.88))<.0001);
  }
  for(let i=6;i<12;i++)assert.equal(seat.getZ(i),0);
  for(const {center,X,Z} of socketMounts(T,g,25)){
    for(const lean of [0,.5,.8]){
      const eye=center.clone().addScaledVector(X,lean*.1/X.length()).addScaledVector(Z,.1);
      const ray=new T.Raycaster(eye,center.clone().sub(eye).normalize());
      const hit=ray.intersectObject(socket,false)[0];
      assert(hit);
      const depth=hit.point.clone().sub(center).dot(Z);
      assert.ok(depth<0 && depth>-.024);
      if(!lean)assert.ok(depth<-.022);
    }
  }
});

test('a partial mount never cuts the original surface',()=>{
  const g=face();
  g.setIndex([0,1,2]);
  const body=new T.Mesh(g,new T.ShaderMaterial({defines:{AK_SECTIONAL:1}}));
  assert.equal(addSockets(T,body,25),undefined);
  assert(!g.hasAttribute('socketSeat'));
  assert(!body.material.defines.AK_PROBE_BORE);
});

test('each console uses one indexed assembly with complete seat, collar, caps and locator',()=>{
  for(const [vertices,count,cell] of [[3555,2,25],[3960,2,10],[15210,8,10]]){
    for(const segments of [24,48]){
      const g=face(vertices,count);
      const body=new T.Mesh(g,new T.ShaderMaterial({defines:{AK_SECTIONAL:1}}));
      const hub=addSockets(T,body,cell,segments);
      assert.equal(body.children.length,1);
      const {position,normal,finish}=hub.geometry.attributes;
      const idx=hub.geometry.index.array;
      assert.ok(idx instanceof Uint16Array);
      const unit=2*(segments+1)*32+2*(segments/2+1)*20;
      const triangles=segments*63+(segments/2)*37;
      assert.equal(unit*count,position.count);
      assert.equal(idx.length,triangles*count*3);
      assert.equal(position.count,finish.count);
      assert.equal(position.count,normal.count);
      const u=new T.Vector3();
      for(let i=0;i<position.count;i++){
        assert.ok(Math.abs(u.fromBufferAttribute(normal,i).length()-1)<.0001);
        assert.ok(Number.isFinite(position.getX(i)+position.getY(i)+position.getZ(i)));
      }
      for(let i=0;i<idx.length;i++)
        assert.equal(Math.floor(idx[i]/unit),Math.floor(i/(3*triangles)));
      // Every azimuth on the old cylinder's exposed corners must first
      // encounter the new bevel. The painted backing is left in place.
      const ray=new T.Raycaster();
      const down=new T.Vector3(0,0,-1);
      for(let i=0;i<24;i++){
        const theta=(i+.5)*Math.PI/12;
        ray.set(new T.Vector3(.0065*21.66*Math.cos(theta),.8486+.007*21.66*Math.sin(theta),.05),down);
        const [hit]=ray.intersectObject(hub,false);
        assert.ok(hit && hit.point.z>0);
      }
    }
  }
});

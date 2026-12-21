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

function litFixture(){
  const {room,mesh}=fixture();
  const light=(kind,diffuse,extra={})=>({kind,diffuse,specular:[0,0,0],...extra});
  room.lights=[light('parallel',[.5,.5,.5],{direction:[.6,.8,0]}),
    light('parallel',[.15,.15,.15],{direction:[0,1,0]}),
    light('parallel',[.05,.05,.05],{direction:[0,-1,0]}),
    light('ambient',[.2,.2,.2])];
  return {room,mesh,light};
}

test('an authored overhead source casts onto the correct side, fades with height and respects fill',()=>{
  const {room,mesh,light}=litFixture();
  mesh.position.y=1.65;
  const bake=()=>bakeFloor(T,room,[mesh],8);
  const cast=bake(), shade=at(cast,-.55,-1.5);
  assert.ok(shade>55 && shade<140);
  assert.equal(at(cast,1.95,-1.5),0);
  assert.equal(at(cast,-.55,1.5),0);
  assert.equal(bakeFloor(T,room,[mesh],5),undefined);
  assert.deepEqual(bakeFloor(T,room,[mesh,mesh.clone()],8).map.image.data,cast.map.image.data);
  mesh.position.y+=1.4;
  assert.ok(at(bake(),-1.6,-1.5)<shade);
  mesh.position.y=1.65;
  room.lights.push(light('point',[3,3,3],{position:[-.55,1,1.5],attenuation:[0,0,1]}));
  assert.ok(at(bake(),-.55,-1.5)<shade*.4);
  room.lights.at(-1).position[1]=-1;
  assert.equal(at(bake(),-.55,-1.5),shade);
  room.lights[0].direction=[-.6,.8,0];
  assert.ok(at(bake(),1.95,-1.5)>55);
  assert.equal(at(bake(),-.55,-1.5),0);
  room.lights[0].direction=[0,0,0];
  assert.equal(bake(),undefined);
});

test('a directional floor cast excludes cutouts and stops when the receiver disappears',()=>{
  const {room,mesh}=litFixture();
  mesh.position.y=2;
  for(const flags of [{transparent:true},{depthWrite:false},{alphaTest:.4},{defines:{AK_SOCKET:1}},
                     {defines:{AK_PUNCHOUT:1}}]){
    const hidden=mesh.clone();hidden.material=new T.MeshBasicMaterial();
    Object.assign(hidden.material,flags);
    assert.equal(bakeFloor(T,room,[hidden],8),undefined);
  }
  room.triangles[1][4]+=.2;
  assert.equal(bakeFloor(T,room,[mesh],8),undefined);
});

const deck=(x0,x1,lo,hi)=>[[x0,lo,-3,x1,hi,-3,x1,hi,3],[x0,lo,-3,x1,hi,3,x0,lo,3]];

function level(data,x,z){
  const {rect:r,map:{image:b}}=data;
  const i=Math.floor((x-r.x)*r.z*b.width),j=Math.floor((z-r.y)*r.w*b.height);
  const [shadow,high,low,mask]=b.data.subarray(4*(j*b.width+i),4*(j*b.width+i+1));
  return {shadow,y:data.y+data.range*(256*high+low)/65535,mask};
}

test('static footprints keep their own height on the upper deck, sunken floor and sloped ramp',()=>{
  const {room,mesh}=litFixture();
  room.environment='indoor';
  room.triangles=[...deck(-4,-1,-5,-5),...deck(-1,1,-5,-3),...deck(1,4,-3,-3)];
  const boxes=[-2,0,2].map((x,i)=>{
    const obj=mesh.clone();obj.position.set(x,-4.5+i,1);
    if(!x)obj.rotation.z=Math.PI/4;
    return obj;
  });
  const data=bakeFloor(T,room,boxes,8);
  assert.equal(data.range,2);
  assert.equal(data.map.format,T.RGBAFormat);
  assert.equal(bakeFloor(T,room,boxes,5),undefined);
  for(const [x,h]of [[-2,-5],[-.5,-4.5],[.5,-3.5],[2,-3]]){
    const q=level(data,x,1);
    assert.equal(q.mask,255);
    assert.ok(Math.abs(q.y-h)<.04);
    assert.ok(q.shadow>0);
    assert.equal(level(data,x,-1).shadow,0);
  }
  const sink=createOriginalWalls(T,25,true);
  let freed=0;
  data.map.addEventListener('dispose',()=>freed++);
  sink.setFloor(data);sink.setFloor(null);sink.setFloor(null);
  assert.equal(freed,1);
});

test('overlapping walkable decks, below-floor geometry and remote ceilings do not get a borrowed shadow',()=>{
  const {room,mesh}=litFixture();
  room.environment='indoor';
  room.triangles=[...deck(-4,4,0,0),...deck(-1,1,2,2)];
  const source=mesh.clone();source.position.x=2;
  const upper=mesh.clone();upper.position.set(0,2.5,0);
  const data=bakeFloor(T,room,[source,upper],8);
  assert.equal(level(data,0,0).mask,0);
  assert.ok(level(data,2,-1.5).shadow>190);
  assert.equal(bakeFloor(T,room,[upper],8),undefined);
  for(const y of [-1,6]){
    source.position.y=y;
    assert.equal(bakeFloor(T,room,[source],8),undefined);
  }
  room.triangles.push(...deck(-2,2,20,20));
  assert.equal(bakeFloor(T,room,[mesh],8),undefined);
});

test('a prelit shell allocates a receiver only on upward surfaces at the walk height',()=>{
  const {room}=fixture();
  room.index=10;
  const active=createOriginalWalls(T,10,true);
  active.set(room);
  const tri=[0,0,0, 2,0,0, 0,0,2];
  function draws(values,sink=active,cell=10,kind='simple'){
    const g=new T.BufferGeometry();
    g.setIndex([0,1,2]);
    for(const [a,v,k] of [['position',values,3],['color',new Float32Array(9),3],['uv',new Float32Array(6),2]]){
      g.setAttribute(a,new T.Float32BufferAttribute(v,k));
    }
    const t=new T.Texture(),mat=sink.material({cell,kind,baked:true},g,t);
    const flag=mat.defines.CELL_FLOOR;
    assert.equal(!!flag,!!mat.uniforms.floorVisibility);
    mat.dispose();g.dispose();t.dispose();
    return !!flag;
  }
  assert.equal(draws(tri),true);
  assert.equal(draws([0,0,0, 2,.55,0, 0,.6,2]),true);
  assert.equal(draws([0,0,0, 0,0,2, 2,0,0]),false);
  assert.equal(draws([0,0,0, 2,0,0, 0,3,0]),false);
  assert.equal(draws([0,2,0, 2,2,0, 0,2,2]),false);
  assert.equal(draws(tri,active,11),false);
  assert.equal(draws(tri,active,10,'lamp'),false);
  const off=createOriginalWalls(T,10,false);
  off.set(room);
  assert.equal(draws(tri,off),false);
  active.set({...room,triangles:room.triangles.slice(),props:[]});
  assert.equal(draws(tri),false);
});

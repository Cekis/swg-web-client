import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {bakeFloor,floorQueue,rasterFloor} from '../public/interior-floor.js';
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

function thread(){
  const pending=[];
  return {
    pending,closed:false,
    postMessage(job){pending.push(structuredClone(job));},
    terminate(){this.closed=true;},
    complete(){
      const {input,id}=pending.shift();
      const output=rasterFloor(input);
      this.onmessage({data:structuredClone({output,id},output?{transfer:[output.pixels.buffer]}:{})});
      if(output)assert.equal(output.pixels.byteLength,0);
    }
  };
}

test('deferred maps match the direct raster on steps and flat floors without detaching the source',()=>{
  for(const rays of [5,8]){
    const {room,mesh}=litFixture();
    if(rays===8){
      room.environment={};
      room.triangles[0][4]=.7;
      mesh.position.y+=.2;
    }
    const gl=thread(),stop=new AbortController();
    const schedule=floorQueue(T,rays,stop.signal,()=>gl);
    const twin=mesh.clone();
    twin.position.x+=.75;
    const expected=bakeFloor(T,room,[mesh,twin],rays);
    const positions=mesh.geometry.attributes.position.array;
    const indices=mesh.geometry.index.array;
    let received;
    schedule(room,[mesh,twin],()=>true,data=>received=data);
    assert.equal(received,undefined);
    const [a,b]=gl.pending[0].input.meshes;
    assert.equal(a.xyz,b.xyz);
    assert.notEqual(a.xyz,positions);
    mesh.position.y-=3;
    gl.complete();
    assert.ok(positions.byteLength && indices.byteLength);
    assert.deepEqual(received.map.image.data,expected.map.image.data);
    assert.equal(received.map.format,expected.map.format);
    assert.deepEqual(received.rect,expected.rect);
    assert.equal(received.range,expected.range);
    received.map.dispose();expected.map.dispose();
    stop.abort();
    assert.ok(gl.closed);
  }
});

test('departure drops queued work and rejects late and duplicate floor maps',()=>{
  const {room,mesh}=litFixture();
  const gl=thread(),stop=new AbortController();
  const post=floorQueue(T,8,stop.signal,()=>gl);
  const obsolete=()=>assert.fail('old room received a texture');
  let here=true;
  post(room,[mesh],()=>here,obsolete);
  post(room,[mesh],()=>here,obsolete);
  here=false;
  post(room,[mesh],()=>true,obsolete);
  assert.equal(gl.pending.length,1);
  gl.complete();
  assert.deepEqual(gl.pending.map(x=>x.id),[2]);
  gl.onmessage({data:{id:1,output:{}}});
  stop.abort();
  assert.ok(gl.closed);
  gl.complete();
  post(room,[mesh],()=>true,obsolete);
  assert.equal(gl.pending.length,0);
});

test('a missing worker or module load error falls back locally and terminates once',()=>{
  for(const mode of ['load','start','post','message']){
    const {room,mesh}=litFixture();
    const stop=new AbortController(),gl=thread();
    let calls=0,delivered=0;
    const post=floorQueue(T,5,stop.signal,()=>{
      calls++;
      if(mode==='start')throw Error('disabled');
      if(mode==='post')gl.postMessage=()=>{throw Error('clone failed');};
      return gl;
    });
    const receive=data=>{assert.ok(data.map.isTexture);data.map.dispose();delivered++;};
    post(room,[mesh],()=>true,receive);
    if(mode==='load')gl.onerror({preventDefault(){}});
    if(mode==='message')gl.onmessageerror();
    if(gl.pending.length)gl.complete();
    post(room,[mesh],()=>true,receive);
    assert.equal(delivered,2);
    assert.equal(calls,1);
    if(mode!=='start')assert.ok(gl.closed);
    stop.abort();
  }
});

test('no new thread for disabled lighting, a blank cell or an excluded actor',()=>{
  const {room,mesh}=fixture(),stop=new AbortController();
  let starts=0;
  const schedule=quality=>floorQueue(T,quality,stop.signal,()=>{starts++;return thread();});
  const noop=()=>assert.fail('unexpected floor map');
  schedule(0)(room,[mesh],()=>true,noop);
  const post=schedule(8);
  post({...room,triangles:[]},[mesh],()=>true,noop);
  mesh.material.transparent=true;
  post(room,[mesh],()=>true,noop);
  assert.equal(starts,0);
  stop.abort();
});

test('the same distant material receives only a current floor map after a quick return',()=>{
  const {room,mesh}=fixture();
  room.index=29;
  function make(walls){
    const geo=new T.BufferGeometry().setIndex([0,1,2]);
    geo.setAttribute('position',new T.Float32BufferAttribute([0,0,0,2,0,0,0,0,2],3));
    geo.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(9),3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(6),2));
    return walls.material({cell:29,kind:'simple',baked:true},geo,new T.Texture());
  }
  for(const arg of [{index:29},{index:28,floorBand:[0,0]},{index:29,floorBand:[1,-1]},
    {index:29,floorBand:[NaN,1]},{index:29,floorBand:[4,5]}]){
    const walls=createOriginalWalls(T,29,true);
    walls.set(arg);
    assert(!make(walls).defines.CELL_FLOOR);
  }
  const cold={index:29,floorBand:[0,0]};
  const disabled=createOriginalWalls(T,29,false);
  disabled.set(cold);
  assert(!make(disabled).defines.CELL_FLOOR);
  const walls=createOriginalWalls(T,29,true);
  walls.set(cold);
  const shader=make(walls),u=shader.uniforms;
  assert.equal(shader.defines.CELL_FLOOR,1);
  assert.equal(u.floorVisibility.value,null);
  assert.deepEqual(u.floorRect.value.toArray(),[0,0,0,0]);
  const worker=thread(),stop=new AbortController();
  const submit=floorQueue(T,8,stop.signal,()=>worker);
  let scene;
  function enter(){
    walls.set(room);
    const instance=scene={};
    submit(room,[mesh],()=>scene===instance,walls.setFloor);
  }
  enter();
  scene=undefined;walls.setFloor(null);walls.set(cold);
  enter();
  worker.complete();
  assert.equal(u.floorVisibility.value,null);
  worker.complete();
  assert.ok(u.floorVisibility.value.isTexture);
  assert.ok(u.floorRect.value.z>0);
  walls.setFloor(null);
  assert.equal(u.floorVisibility.value,null);
  assert.deepEqual(u.floorRect.value.toArray(),[0,0,0,0]);
  stop.abort();
});

test('a silent worker cannot hold the next room hostage or deliver a second map',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {room,mesh}=litFixture(),stop=new AbortController(),gl=thread();
  const post=floorQueue(T,8,stop.signal,()=>gl);
  let here=true,calls=0;
  const receive=data=>{calls++;data.map.dispose();};
  post(room,[mesh],()=>here,()=>assert.fail('abandoned room received a texture'));
  here=false;
  post(room,[mesh],()=>true,receive);
  t.mock.timers.tick(4999);
  assert.equal(calls,0);
  t.mock.timers.tick(1);
  assert.ok(gl.closed);
  assert.equal(calls,1);
  gl.complete();
  post(room,[mesh],()=>true,receive);
  assert.equal(calls,2);
  stop.abort();
});

test('one worker timeout belongs to one submission and dies with its viewport',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {room,mesh}=litFixture(),stop=new AbortController(),gl=thread();
  const post=floorQueue(T,8,stop.signal,()=>gl);
  let calls=0;
  const receive=data=>{calls++;data.map.dispose();};
  post(room,[mesh],()=>true,receive);
  post(room,[mesh],()=>true,receive);
  t.mock.timers.tick(2999);
  gl.complete();
  t.mock.timers.tick(2500);
  assert.equal(calls,1);
  assert.equal(gl.closed,false);
  stop.abort();
  t.mock.timers.tick(10000);
  gl.complete();
  assert.equal(calls,1);
});

test('long irregular rooms keep contact density inside the square texel budget',()=>{
  const {room,mesh}=litFixture();
  room.environment='indoor';
  const long=(x,z,top=3)=>{
    const rect=deck(-x/2,x/2,0,0).map(tri=>tri.map((v,i)=>i%3===2?v*z/6:v));
    room.triangles=[...rect,...deck(-1,1,top,top)];
    return bakeFloor(T,room,[mesh],8);
  };
  for(const [x,z]of [[42,86.3],[89.45,48.6]]){
    mesh.position.set(8,.5,0);
    const map=long(x,z);
    const {width,height}=map.map.image;
    assert.ok(width<=1024 && height<=1024 && width*height<=768**2);
    assert.equal(width,Math.ceil((x+1.5)*10));
    assert.equal(height,Math.ceil((z+1.5)*10));
    assert.ok(level(map,8,0).shadow>200);
    assert.equal(level(map,0,0).mask,0);
    assert.equal(bakeFloor(T,room,[mesh],5),undefined);
    assert.equal(bakeFloor(T,{...room,environment:false},[mesh],8),undefined);
    assert.equal(long(x,z,20),undefined);
  }
  assert.equal(long(102,4),undefined);
  assert.equal(long(90,70),undefined);
  assert.equal(long(90,12,0),undefined);
  const exact=long(100.9,56.1);
  assert.equal(exact.map.image.width*exact.map.image.height,768**2);
  assert.equal(long(100.9,56.101),undefined);
});

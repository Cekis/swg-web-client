import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {brushFade,brushStand,brushTransform} from '../public/brush.js';
import {compileBrush} from '../lib/rori-brush.js';
import {fixturePath} from '../lib/original-fixture.js';
import {oreSprings,fixturesFor,loadFixtures} from '../lib/rori-fixtures.js';
import {createOriginalActorLighting} from '../public/original-actor.js';
import {originalFixtureMesh} from '../public/original-fixture.js';

const pose=(x=0)=>({x,y:0,z:0,consumesAlpha:true,right:[1,0,0],up:[0,1,0],forward:[0,0,1],
  pivot:true,scale:1,levels:[{near:0,far:1000,model:'plant'}]});
const signal=new AbortController().signal;
const step=()=>new Promise(resolve=>setImmediate(resolve));
const camera={position:new THREE.Vector3(0,1,3)};

function lighting(hd){
  const phases={noon:{x:1,raw:.35,keyDirection:[0,1,0],fog:[.12,.28,.3]}};
  return {sky:{planet:'rori',family:'mainswamp',phases},survey:{layers:{
    v:hd?2:1,lights:{1:Array.from({length:7},()=>[.25,.25,.25])}
  }}};
}
function plant(hd=false){
  const controller=createOriginalActorLighting(THREE,hd);
  assert.equal(controller.setExterior(lighting(!hd)),false);
  assert.equal(controller.setExterior(lighting(hd)),true);
  const fixture={family:'a_alpha',shine:[0,0,0],emission:[0,0,0],bump:false,detail:false,
    frame:Buffer.from(new Float32Array([0,1,0,0,1,0,0,1,0]).buffer).toString('base64')};
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,0,1],2));
  geo.setIndex([0,1,2]);
  return originalFixtureMesh(THREE,controller,{fixture,texture:'diffuse'},geo,(_,rank,role)=>{
    assert.equal(role,hd?'hdEncoded':'encoded');
    return new THREE.Texture();
  },3,hd);
}

test('Signed comparison inputs cannot be invented by a caller',async()=>{
  assert.equal(fixturesFor({historical:{edition:'historical'}},'historical'),undefined);
  assert.equal(fixturesFor(await loadFixtures(),'hd'),undefined);
  assert.throws(()=>oreSprings(Buffer.alloc(303)),/ore definition/);
  assert.throws(()=>compileBrush({edition:'historical'},{edition:'historical'}),/proof/);
  assert.equal(fixturePath('fixture:appearance/mesh/frst_fltg_lillypad1.msh'),'appearance/mesh/frst_fltg_lillypad1.msh');
  for(const p of ['x.msh','frst_fltg_lillypad2.msh','../fake_l0.msh','a_l1.msh?'])
    assert.equal(fixturePath('fixture:appearance/mesh/'+p),undefined);
});

test('Tilt and scale reflect both local and world Z exactly once',()=>{
  const t=brushTransform(THREE,{...pose(4),y:3,z:2,scale:2,
    right:[0,0,-1],forward:[1,0,0]});
  const world=(x,y,z)=>new THREE.Vector3(x,y,z).applyMatrix4(t).toArray();
  assert.deepEqual(world(1,0,0),[4,3,0]);
  assert.deepEqual(world(0,1,0),[4,5,-2]);
  assert.deepEqual(world(0,0,-1),[6,3,-2]);
  assert.equal(t.determinant(),8);
});

test('Raw mesh plants accept the distance fade over the last 37.5 percent of each native range',()=>{
  for(const r of [64,96,192]){
    assert.equal(brushFade(0,r),1);
    assert.equal(brushFade(r*.625,r),1);
    assert.equal(brushFade(r*.8125,r),.5);
    assert.equal(brushFade(r,r),0);
    assert.equal(brushFade(2*r,r),0);
  }
  assert.throws(()=>brushStand(THREE,{brush:{items:[pose()],range:96},signal,hd:false}),/range/);
  assert.throws(()=>brushStand(THREE,{brush:{items:[pose()],range:64},signal,hd:true}),/range/);
});

for(const hd of [false,true])test((hd?'HD':'Historical')+' brush shares model requests and live uniforms across fade groups',async()=>{
  const range=hd?96:64,group=new THREE.Group(),part=await plant(hd);
  assert(part?.isMesh);
  group.add(part);
  assert.equal(part.material.lights,hd);
  assert.equal(part.material.fragmentShader.includes('getShadowMask()'),hd);
  let count=0,redraws=0;
  const brush={range,items:[pose(),pose(5),pose(range*.8125),pose(range+2)]};
  const manager=brushStand(THREE,{hd,brush,model:async()=>{count++;return group;},signal,redraw(){redraws++;}});
  const here=new THREE.Vector3();
  manager.update(camera,here);
  await step();
  manager.update(camera,here);
  assert.equal(count,1);assert.equal(redraws,1);
  const visible=()=>manager.root.children.filter(m=>m.visible);
  assert.deepEqual(visible().map(m=>m.count),[2,1]);
  const edge=visible()[1];
  assert.equal(edge.instanceColor.getX(0),Math.fround(127/255));
  assert.equal(edge.material.uniforms.roomAmbient,part.material.uniforms.roomAmbient);
  assert.equal(edge.material.defines.FIX_BRUSH,1);
  assert.equal(manager.update(camera,here),false);
  manager.update({position:new THREE.Vector3(75,2,-50)},here);
  assert.equal(edge.instanceColor.getX(0),Math.fround(127/255));
  manager.update(camera,here.set(range,0,0));
  assert.equal(visible().reduce((n,m)=>n+m.count,0),3);
  manager.dispose();manager.dispose();
  assert.equal(manager.root.children.length,0);
  assert.equal(manager.update(camera,here),false);
});

test('Detail roots keep authored opacity even at the outer edge of the XZ disk',async()=>{
  const source=new THREE.Group();
  source.add(await plant(false));
  const brush={range:64,items:[{...pose(63),y:20,consumesAlpha:false}]};
  const manager=brushStand(THREE,{brush,model:async()=>source,signal,redraw(){},hd:false});
  const here=new THREE.Vector3();
  manager.update(camera,here);await step();manager.update(camera,here);
  const mesh=manager.root.children[0];
  assert.equal(mesh.instanceColor.getX(0),1);
  manager.update(camera,here.set(-2,0,0));
  assert.equal(mesh.visible,false);
  manager.dispose();
});

test('An outstanding model cannot resurrect a closed stand',async()=>{
  let done,redraw=0;
  const manager=brushStand(THREE,{brush:{items:[pose()],range:64},model:()=>new Promise(r=>{done=r;}),
    signal,redraw:()=>redraw++,hd:false});
  manager.update(camera,new THREE.Vector3());
  manager.dispose();done(new THREE.Group());await step();
  assert.equal(redraw,0);assert.equal(manager.root.children.length,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {readInteriorFog} from '../lib/interior-fog.js';
import {createOriginalActorLighting} from '../public/original-actor.js';
import {applyBasis,textureCache} from '../public/materials.js';

const room={lights:[{kind:'ambient',diffuse:[.1,.2,.3],specular:[0,0,0]}],environment:'first'};
function testCube(){
 const cube=new THREE.CubeTexture();
 cube.colorSpace=THREE.SRGBColorSpace;
 return cube;
}
function build(family){
 const terminal=family==='a_specmap_bump';
 const cellProp={family,terminal,specular:[.5,.5,.5],power:20};
 const basis=Buffer.from(terminal?[0,127,0,127,0,0,-127]:[0,127,0]).toString('base64');
 const part={cellProp,basis};
 const geo=new THREE.BufferGeometry();
 geo.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0],3));geo.setIndex([0,0,0]);
 assert(applyBasis(THREE,geo,part));
 return [part,new THREE.Texture(),terminal?new THREE.Texture():null,geo];
}

test('cell props use verified normal streams and mask modes without HD or actor leakage',()=>{
 const lights=createOriginalActorLighting(THREE);
 const data=build('a_specmap_bump');
 assert.equal(lights.prop(...data),null);
 assert(lights.set(room));
 const [p,map,detail,geo]=data;
 assert.equal(lights.prop(p,map,null,geo),null);
 assert.equal(lights.prop({...p,blend:true},map,detail,geo),null);
 assert.equal(lights.prop({...p,prop:{}},map,detail,geo),null);
 assert.equal(lights.prop({...p,actor:{}},map,detail,geo),null);
 assert.equal(lights.prop(...build('unknown')),null);
 const a=lights.prop(...data);
 assert.equal(a.defines.AK_ENV_MASK,undefined);
 assert.equal(a.uniforms.normalSheet.value,detail);
 assert.deepEqual(a.uniforms.roomAmbient.value.toArray(),[.1,.2,.3]);
 map.colorSpace=THREE.SRGBColorSpace;assert.equal(lights.prop(...data),null);
 const b=lights.prop(...build('a_envmask_spec')),c=lights.prop(...build('a_envmask_specmap'));
 assert.equal(b.defines.AK_UNMASKED_SHINE,1);
 assert.equal(c.defines.AK_UNMASKED_SHINE,undefined);
 for(const m of [b,c]){assert.equal(m.defines.AK_ENV_MASK,1);assert.equal(m.transparent,false)}
 const cache=textureCache(THREE,()=>assert.fail('Requested a stock environment in HD'),true,1);
 assert.equal(cache.stockEnvironment('x',0),null);cache.dispose();
});

test('late loads cannot reintroduce a previous portal or sky into an existing material',()=>{
 const lights=createOriginalActorLighting(THREE),cube=testCube();
 lights.set(room);
 const {uniforms:u}=lights.prop(...build('a_envmask_spec'));
 assert.equal(lights.setCellEnvironment(new THREE.Texture(),'first'),false);
 assert.equal(u.hasEnvironment.value,false);
 assert.equal(lights.setCellEnvironment(cube,'first'),true);
 lights.setEnvironment(testCube(),testCube());
 assert.equal(u.cellEnvironment.value,cube);
 lights.set({...room,environment:'second'});
 assert.equal(lights.setCellEnvironment(cube,'first'),false);
 assert.equal(u.cellEnvironment.value,null);
 assert(lights.setCellEnvironment(cube,'second'));
 lights.set(null);
 assert.equal(lights.setCellEnvironment(cube,'second'),false);
 assert.equal(u.cellEnvironment.value,null);
});

function table(path){
 function chunk(k,...args){
  const data=Buffer.concat(args.map(a=>Buffer.from(a))),head=Buffer.alloc(8);
  head.write(k);head.writeUInt32BE(data.length,4);return Buffer.concat([head,data]);
 }
 const names=['PobName','Cell Name','a','b','c','d','Fog Enabled','Fog Density','Fog Color R','Fog Color G','Fog Color B',
  'Environment Map (dds)','Room Type'];
 const cols=chunk('COLS',[13,0,0,0],names.join('\0')+'\0');
 const type=chunk('TYPE','ssssssIffffse'.split('').join('\0')+'\0');
 const row=(b,c,name)=>Buffer.concat([Buffer.from(b+'\0'+c+'\0'.repeat(5)),Buffer.alloc(20),Buffer.from(name),Buffer.alloc(5)]);
 return chunk('FORM','DTII',chunk('FORM','0001',cols,type,chunk('ROWS',[2,0,0,0],row('a','x',''),row('a','default',path))));
}
test('authored cell path offset, key isolation, empty rows and invalid paths',()=>{
 const get=readInteriorFog(table('texture/env_cave.dds'));
 assert.equal(get('a','x',()=>assert.fail()).environment,undefined);
 assert.equal(get('a','y').environment,undefined);
 assert.equal(get('a','y',n=>{assert.equal(n,'texture/env_cave.dds');return 'key';}).environment,'key');
 for(const bad of ['texture/missing.dds','texture/env_../other.dds','env_cave.dds'])
   assert.equal(readInteriorFog(table(bad))('a','default',()=>assert.fail()).environment,undefined);
});

import {portalPanelMesh} from '../public/original-fixture.js';

test('Power-box panels use detail on their second UV, authored MAIN gloss and the owning portal lights',async()=>{
  const hd=createOriginalActorLighting(THREE,true),stock=createOriginalActorLighting(THREE,false);
  const frame=Buffer.from(new Float32Array([0,0,1,1,0,0,-1,.2,.3]).buffer).toString('base64');
  const panel={family:'a_specmap_bump_detail',bump:true,detail:true,frame,
    normal:'b'.repeat(24),layer:'c'.repeat(24),emission:[0,0,0],shine:[.2,.3,.4],power:20};
  const p={texture:'a'.repeat(24),panel};
  const maps=new Map([p.texture,panel.normal,panel.layer].map(k=>[k,new THREE.Texture()]));
  const load=k=>maps.get(k);
  const make=(light,part=p,texture=load)=>{
    const geo=new THREE.BufferGeometry().setIndex([0,0,0]);
    geo.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0],3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute([1,0],2));
    return portalPanelMesh(THREE,light,part,geo,texture,2);
  };
  assert.equal(await make(hd),undefined);
  assert(hd.set(room));assert(stock.set(room));
  assert.equal(await make(stock),undefined);
  const mesh=await make(hd);
  const {defines,uniforms,fragmentShader}=mesh.material;
  assert.equal(defines.AK_PANEL,1);
  assert.equal(defines.AK_SPEC,1);
  assert.equal(uniforms.panelDetail.value,maps.get(panel.layer));
  assert.equal(uniforms.normalSheet.value,maps.get(panel.normal));
  assert.equal(uniforms.actorPower.value,20);
  assert.deepEqual(uniforms.roomAmbient.value.toArray(),room.lights[0].diffuse);
  assert.equal(mesh.geometry.getAttribute('fixtureDetail').getX(0),Math.fround(.2));
  assert.equal(mesh.geometry.getAttribute('tangent').getW(0),-1);
  assert.match(fragmentShader,/paint\.rgb\*=texture2D\(panelDetail,panelUv\)\.rgb/);
  assert.match(fragmentShader,/float mask=paint\.a/);
  for(const mutate of [
    q=>q.cutout=true,q=>q.foliage=true,q=>q.panel.emission[0]=.1,
    q=>q.panel.family='a_specmap_bump',q=>q.panel.frame='invalid',
    q=>q.panel.layer=q.texture,q=>q.panel.power=0,
  ]){
    const v=structuredClone(p);mutate(v);assert.equal(await make(hd,v),undefined);
  }
  for(const k of maps.keys())assert.equal(await make(hd,p,id=>id===k?null:load(id)),undefined);
  hd.set(null);
  assert.equal(await make(hd),undefined);
});

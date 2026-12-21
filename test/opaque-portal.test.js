import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createOriginalActorLighting} from '../public/original-actor.js';
import {textureCache} from '../public/materials.js';
import {sectorProps,sectorPath,sectorSubset} from '../lib/portal-surfaces.js';

const ambient={kind:'ambient',diffuse:[.2,.21,.22],specular:[0,0,0]};
const room={environment:'sky',lights:[ambient]};
const image=()=>new T.Texture();
function model(tangent=true){
  const g=new T.BufferGeometry();
  for(const [key,size]of [['position',3],['uv',2],['normal',3],...(tangent?[['tangent',4]]:[])])
    g.setAttribute(key,new T.BufferAttribute(new Float32Array(size*3),size));
  return g.setIndex([0,1,2]);
}
const rig=createOriginalActorLighting(T,true);
rig.set(room);

test('only allowlisted rooms and pinned mesh + material + effect pairs can use a new pass',()=>{
  assert.equal(createOriginalActorLighting(T,false).sector,undefined);
  for(const stem of ['poi_r2_torso','poi_tato_skel_krayt_foot','myyydril_cave_egg_sac','frn_sordaan_armory']){
    const file='appearance/'+stem+'.apt',key='sector:'+file;
    assert.equal(sectorPath(key),file);
    assert.equal(sectorPath(key+'.old'),undefined);
    const props=[{template:file}];
    sectorProps({...room,props,lights:[]},x=>x,x=>x);
    assert.equal(props[0].previewModel,undefined);
    sectorProps({...room,props},x=>x,x=>x);
    assert.equal(props[0].previewModel,key);
    assert.equal(sectorSubset(file,Buffer.alloc(16),()=>undefined,assert.fail,'shader/astromech_body_hcsb21.sht'),undefined);
  }
});

test('opaque dye uses two actual palette factors, a different specular source for head and body and no blend',()=>{
  const colors=[0x102030,0xdedede],a=image(),b=image();
  const hue={family:'h_color2_specmap_bump',normal:'n',colors,power:20,shine:[.5,.5,.5]};
  const call=(s,n=b)=>rig.sector(s,a,n,null,null,model());
  const m=call(hue);
  assert.equal(m.defines.AK_DUAL,1);assert.equal(m.defines.AK_SPEC,2);
  assert.deepEqual(m.uniforms.actorHue.value.toArray(),[16/255,32/255,48/255]);
  assert.equal(m.uniforms.normalSheet.value,b);assert.equal(m.uniforms.mainSheet.value,a);
  assert.equal(m.transparent,false);assert(m.depthWrite);
  for(const bad of [[],[0],[-1,0],[1,0x1000000],[2,null]])
    assert.equal(call({...hue,colors:bad}),undefined);
  assert.equal(call(hue,a),undefined);
  const cube=new T.CubeTexture(),head={...hue,family:'h_color2_envmask_specmap',normal:null,spec:'mask'};
  assert.equal(rig.sector(head,a,null,b,cube,model(false)),undefined);
  cube.colorSpace=T.SRGBColorSpace;
  const d=rig.sector(head,a,null,b,cube,model(false));
  assert.equal(d.defines.AK_CELL_DYE_MASK,1);assert.equal(d.defines.AK_SPEC,3);
  assert.equal(d.uniforms.specSheet.value,b);assert.equal(d.uniforms.cellEnvironment.value,cube);
  assert.deepEqual(d.uniforms.roomAmbient.value.toArray(),ambient.diffuse);
  assert.equal(rig.sector(head,a,null,b,cube,model()),undefined);
});

test('detail comes from the second authored coordinate set once, independent of the first normal UV',()=>{
  const uv=new Float32Array([0,-2,2,1,-3,1]);
  const info={family:'a_detail_bump',normal:'n',layers:['d'],uv:Buffer.from(uv.buffer).toString('base64')};
  const geo=model(),paint=image(),relief=image(),detail=image();
  const apply=(s,layers)=>rig.sector(s,paint,relief,null,null,geo,layers);
  assert.equal(apply(info,[]),undefined);assert.equal(apply(info,[relief]),undefined);
  assert.equal(apply({...info,uv:info.uv.slice(1)},[detail]),undefined);
  const m=apply(info,[detail]);
  assert.deepEqual(geo.getAttribute('fixtureDetail').array,uv);
  assert.equal(m.uniforms.panelDetail.value,detail);
  assert.equal(m.defines.AK_SPEC,0);assert.equal(m.defines.AK_CELL_DETAIL,1);
});

test('compressed reflection requires an independent cube, a gloss sheet and a tangent',()=>{
  const cube=new T.CubeTexture();cube.colorSpace=T.SRGBColorSpace;
  const info={family:'a_envmask_specmap_cbmp',normal:'n',spec:'s',power:40,shine:[.5,.5,.5]};
  const f=(cube,s,g=model())=>rig.sector(info,image(),image(),s,cube,g);
  assert.equal(f(null,image()),undefined);assert.equal(f(cube,null),undefined);
  assert.equal(f(cube,image(),model(false)),undefined);
  const m=f(cube,image());
  assert.equal(m.defines.AK_CELL_CUBE_BUMP,1);assert.equal(m.defines.AK_COMPRESSED,1);
  const chair=rig.sector({...info,family:'a_specmap_cbmp',spec:null},image(),image(),null,null,model());
  assert.equal(chair.defines.AK_SPEC,1);assert.equal(chair.defines.AK_COMPRESSED,1);
});

test('packed and RGB normals are separate, complete and owned by active cells only',async()=>{
  let length=128;
  for(let w=1024;w;w>>=1)length+=16*Math.max(1,w/4)**2;
  const b=Buffer.alloc(length);
  for(const [i,x] of [[0,0x20534444],[4,124],[12,1024],[16,1024],[28,11],[76,32],[80,4],[84,0x35545844]])b.writeUInt32LE(x,i);
  const cache=textureCache(T,async k=>k==='short'?b.subarray(0,b.length-1):b,true,2);
  const owner={},other={};
  const m=await cache.propTexture('a',0,owner,'packed');
  assert.equal(m.mipmaps.length,11);assert.equal(m.colorSpace,T.NoColorSpace);
  assert.equal(await cache.propTexture('a',0,owner,'sector'),null);
  assert.equal(await cache.propTexture('short',0,owner,'packed'),null);
  assert.equal(await cache.propTexture('a',0,other,'packed'),m);
  let calls=0;m.addEventListener('dispose',()=>calls++);
  cache.releaseProps(owner);await Promise.resolve();assert.equal(calls,0);
  cache.releaseProps(other);await Promise.resolve();assert.equal(calls,1);
  cache.dispose();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {actorBC3,fixtureBC3} from '../public/dds.js';
import {isActorBC3,isFixtureBC3,sourceSize,textureCache} from '../public/materials.js';
import {visualProfile} from '../public/visual-profile.js';
import {originalFixtureMesh} from '../public/original-fixture.js';

function sheet(width=1024,height=width) {
  const n=1+Math.log2(Math.max(width,height)),levels=[];
  const header=Buffer.alloc(128);
  for(const [offset,value] of [[0,0x20534444],[4,124],[12,height],[16,width],
      [28,n],[76,32],[80,4],[84,0x35545844]])header.writeUInt32LE(value,offset);
  for(let i=0;i<n;i++){
    const level=Buffer.alloc(16*Math.ceil(Math.max(1,width>>i)/4)*Math.ceil(Math.max(1,height>>i)/4));
    level[0]=160+i;
    level.writeUInt16LE(0xf800,8);
    levels.push(level);
  }
  return Buffer.concat([header,...levels]);
}
function device() {
  const gl={COMPRESSED_TEXTURE_FORMATS:0x86a3,isContextLost:()=>false,
    getParameter:k=>k===0x86a3?new Uint32Array([0x83f3]):null};
  const name='WEBGL_compressed_texture_s3tc';
  return {getContext:()=>gl,capabilities:{isWebGL2:true,maxTextureSize:4096},
    extensions:{has:n=>n===name,get:n=>n===name?{COMPRESSED_RGBA_S3TC_DXT5_EXT:0x83f3}:null}};
}
function open(bytes,quality,renderer,hd=true,lib=THREE) {
  return textureCache(lib,async()=>bytes,hd,16,visualProfile('hd',quality),renderer);
}
test('actor BC3 preserves selected levels and complete block tails for measured portraits and landscape sheets',()=>{
  for(const [w,h] of [[128,128],[256,512],[512,1024],[1024,512],[1024,1024],[1024,2048]]){
    const dds=sheet(w,h);
    for(const limit of [512,1024]){
      const {levels,origin}=actorBC3(dds,limit);
      assert.equal(Math.max(levels[0].width,levels[0].height),Math.min(limit,Math.max(w,h)));
      assert.equal(levels.length+origin.skip,1+Math.log2(Math.max(w,h)));
      assert.equal(levels.at(-1).width,1);
      assert.equal(levels.at(-1).height,1);
      assert.equal(levels.at(-1).data.length,16);
      for(const [i,m] of levels.entries())assert.equal(m.data[0],160+i+origin.skip);
      const bytes=Buffer.concat(levels.map(m=>m.data));
      assert.deepEqual(bytes,dds.subarray(dds.length-bytes.length));
      if(origin.skip)assert.equal(levels[0].data.buffer.byteLength,bytes.length);
    }
  }
});

test('actor blocks have a private role and never change card, ordinary, desktop-high or Historical requests',async()=>{
  const dds=sheet(),cache=open(dds,'economy',device());
  const ordinary=await cache.texture('shared',1,'hdEncoded');
  const actor=await cache.texture('shared',1,'hdEncoded','actor');
  assert.equal(actor,await cache.texture('shared',3,'hdEncoded','actor'));
  assert(isActorBC3(actor) && actor.isCompressedTexture);
  assert.equal(actor.format,THREE.RGBA_S3TC_DXT5_Format);
  assert.equal(actor.wrapT,THREE.RepeatWrapping);
  assert.equal(actor.colorSpace,THREE.NoColorSpace);
  assert.equal(actor.image.width,512);
  assert.equal(ordinary.image.width,512);
  assert(!isActorBC3(ordinary) && ordinary.isDataTexture);
  assert.deepEqual(sourceSize(actor),sourceSize(ordinary));
  for(const [n,role] of [['hdCard',false],['hdEncoded',true]]){
    const leaf=await cache.texture('shared',1,n,role);
    assert.equal(leaf.image.width,1024);
    assert(leaf.isCompressedTexture&&!isActorBC3(leaf));
  }
  for(const [quality,renderer] of [['high',device()],['balanced',null],
    ['economy',{...device(),extensions:{has:()=>false}}]]){
    const other=open(dds,quality,renderer);
    assert((await other.texture('shared',1,'hdEncoded','actor')).isDataTexture);
    other.dispose();
  }
  assert.equal(await open(dds,'balanced',device(),false).texture('shared',1,'hdEncoded','actor'),null);
  let released=0;
  actor.addEventListener('dispose',()=>released++);
  cache.dispose();
  await Promise.resolve();
  assert.equal(released,1);
});

test('actor block selection rejects unknown layout, wrong codec and truncated mip chains',()=>{
  const data=sheet();
  assert(!actorBC3(data,2048));
  assert(!actorBC3(sheet(256,1024),1024));
  assert(!actorBC3(sheet(2048),1024));
  assert(!actorBC3(data.subarray(0,-1),1024));
  for(const [offset,value]of [[76,0],[28,2],[84,0x33545844],[80,5],[4,30]]){
    const copy=Buffer.from(data);
    copy.writeUInt32LE(value,offset);
    assert(!actorBC3(copy,1024));
  }
});

test('HD fixture companions keep exact authored mips, including the 2K rock and portrait bark',async()=>{
  for(const [w,h] of [[512,512],[1024,1024],[2048,2048],[1024,2048]]){
    const bytes=sheet(w,h);
    for(const [quality,limit] of [['balanced',1024],['economy',512]]){
      const cache=open(bytes,quality,device());
      const orm=await cache.texture('verified',1,'hdEncoded','fixture');
      assert(isFixtureBC3(orm)&&!isActorBC3(orm));
      assert.equal(orm,await cache.texture('verified',2,'hdEncoded','fixture'));
      assert.equal(orm.colorSpace,THREE.NoColorSpace);
      assert.equal(orm.generateMipmaps,false);
      const skip=Math.max(0,Math.log2(Math.max(w,h)/limit));
      assert.deepEqual(sourceSize(orm),{width:w,height:h,skip});
      assert.equal(orm.mipmaps.length,Math.log2(h)+1-skip);
      const retained=Buffer.concat(orm.mipmaps.map(m=>m.data));
      assert.deepEqual(retained,bytes.subarray(bytes.length-retained.length));
      cache.dispose();
    }
  }
  for(const dim of [[128,128],[256,512],[512,1024],[1024,512],[2048,1024]])
    assert.equal(fixtureBC3(sheet(...dim),1024),undefined);
  assert.equal(fixtureBC3(sheet(1024),2048),undefined);
  assert.equal(fixtureBC3(sheet(1024).subarray(0,-1),1024),undefined);
});

test('Fixture cache pins its own compressed role and preserves uncompressed defaults',async()=>{
  const bytes=sheet(),cache=open(bytes,'balanced',device());
  const orm=await cache.texture('m',1,'hdEncoded','fixture');
  for(const role of ['actor',true,false,'unverified']){
    const map=await cache.texture('m',1,'hdEncoded',role);
    assert(map&&map!==orm&&!isFixtureBC3(map));
  }
  assert(!isFixtureBC3(orm.clone()));
  cache.dispose();
  for(const [quality,renderer] of [['high',device()],['balanced',null],['economy',null]]){
    const fallback=open(bytes,quality,renderer);
    const raw=await fallback.texture('m',1,'hdEncoded','fixture');
    assert(raw.isDataTexture&&!isFixtureBC3(raw));
    assert.equal(raw,await fallback.texture('m',1,'hdEncoded'));
    fallback.dispose();
  }
  const stock=open(bytes,'balanced',device(),false);
  assert.equal(await stock.texture('m',1,'hdEncoded','fixture'),null);
  stock.dispose();
});

test('Only a complete, trusted compressed chain enables rock or solid fixture ORM',async()=>{
  const key='b'.repeat(24);
  for(const tag of ['rockORM','opaqueORM']){
    const size=tag==='rockORM'?2048:1024;
    const bytes=sheet(size),cache=open(bytes,'balanced',device());
    const orm=await cache.texture(key,1,'hdEncoded','fixture');
    const main=await cache.texture('main',1,'hdEncoded');
    async function check(chain,want){
      const frame=[0,0,1,1,0,0,-1];
      const part={texture:'main',fixture:{[tag]:key,family:'a_simple_bump',bump:true,detail:false,
        frame:Buffer.from(new Float32Array([...frame,...frame,...frame]).buffer).toString('base64'),
        normal:'nrm',shine:[0,0,0],emission:[0,0,0]}};
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
      g.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,0,1],2));g.setIndex([0,1,2]);
      const mesh=await originalFixtureMesh(THREE,{fieldLighting:()=>({})},part,g,(name,rank,raw,role)=>{
        if(name!==key)return main;
        assert.equal(role,'fixture');assert.equal(raw,'hdEncoded');
        return chain;
      },1,true);
      assert.ok(mesh);
      assert.equal(mesh.material.uniforms[tag]?.value,want?chain:undefined);
      g.dispose();mesh.material.dispose();
    }
    await check(orm,true);
    await check(orm.clone(),false);
    const tail=orm.mipmaps.at(-1);
    tail.data=tail.data.subarray(0,15);
    await check(orm,false);
    cache.dispose();
  }
});

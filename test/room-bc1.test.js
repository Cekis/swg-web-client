import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {roomBC1,decodeDDSMipmaps} from '../public/dds.js';
import {sourceSize,textureCache} from '../public/materials.js';
import {previewProfile,visualProfile} from '../public/visual-profile.js';

function sheet(width=512,format='DXT1'){
  const levels=[],head=Buffer.alloc(128),n=1+Math.log2(width);
  for(const [k,v] of [[0,0x20534444],[4,124],[16,width],[12,width],[28,n],[76,32],[80,4]])
    head.writeUInt32LE(v,k);
  head.write(format,84);
  for(let i=0;i<n;i++){
    const level=Buffer.alloc((format==='DXT1'?8:16)*Math.ceil((width>>i)/4)**2);
    level.writeUInt16LE(i,0);
    level.writeUInt16LE(0xffff,2);
    level[4]=0xe4; // transparent palette, indices 0,1,2,3
    levels.push(level);
  }
  return Buffer.concat([head,...levels]);
}

function device(){
  const name='WEBGL_compressed_texture_s3tc';
  const gl={COMPRESSED_TEXTURE_FORMATS:0x86a3,isContextLost:()=>false,
    getParameter:k=>k===0x86a3?new Uint32Array([0x83f1]):null};
  return {getContext:()=>gl,capabilities:{isWebGL2:true,maxTextureSize:4096},
    extensions:{has:n=>n===name,get:n=>n===name?{COMPRESSED_RGBA_S3TC_DXT1_EXT:0x83f1}:null}};
}
const open=(bytes,gpu=device(),quality='high',indoor=true)=>
  textureCache(THREE,async()=>bytes,true,16,previewProfile('hd',quality),gpu,indoor);

test('indoor raw BC1 keeps source blocks, mip tails, straight binary alpha and selected resolution',async()=>{
  const b=sheet(2048);
  assert.deepEqual([...decodeDDSMipmaps(b,2)[0].pixels.slice(12,16)],[0,0,0,0]);
  for(const [quality,edge,skip] of [['high',2048,0],['balanced',1024,1],['economy',512,2]]){
    const cache=open(b,device(),quality);
    const t=await cache.texture('deck',0,'hdEncoded','clampV');
    assert.ok(t.isCompressedTexture);
    assert.equal(t.format,THREE.RGBA_S3TC_DXT1_Format);
    assert.equal(t.colorSpace,THREE.NoColorSpace);
    assert.equal(t.flipY,false);
    assert.equal(t.premultiplyAlpha,false);
    assert.equal(t.generateMipmaps,false);
    assert.equal(t.minFilter,THREE.LinearMipmapLinearFilter);
    assert.equal(t.wrapT,THREE.ClampToEdgeWrapping);
    assert.equal(t.wrapS,THREE.RepeatWrapping);
    assert.equal(t.image.width,edge);
    assert.deepEqual(sourceSize(t),{width:2048,height:2048,skip});
    assert.equal(t.mipmaps.length,1+Math.log2(edge));
    let offset=128;
    for(let i=0;i<12;i++){
      const size=Math.ceil((2048>>i)/4)**2*8;
      if(i>=skip){
        const m=t.mipmaps[i-skip];
        assert.equal(m.width,2048>>i);
        assert.equal(Buffer.compare(m.data,b.subarray(offset,offset+size)),0);
        if(skip)assert.notEqual(m.data.buffer,b.buffer);
      }
      offset+=size;
    }
    assert.equal(t.mipmaps.at(-1).data.length,8);
    cache.dispose();
  }
});

test('reject unrelated, malformed, premultiplied and incomplete input',async()=>{
  for(const variant of ['DXT2','DXT4','DX10'])
    assert.throws(()=>roomBC1(sheet(512,variant),512),/Unsupported texture/);
  for(const variant of ['DXT3','DXT5'])
    assert.equal(roomBC1(sheet(512,variant),512),undefined);
  assert.equal(roomBC1(sheet(256),512),undefined);
  const b=sheet();
  for(const [offset,value] of [[4,120],[12,256],[76,28],[80,5],[28,9],[112,1]]){
    const bad=Buffer.from(b);
    bad.writeUInt32LE(value,offset);
    assert.equal(roomBC1(bad,512),undefined);
  }
  for(const bytes of [b.subarray(0,-1),Buffer.concat([b,Buffer.alloc(1)])]){
    assert.equal(roomBC1(bytes,512),undefined);
    const cache=open(bytes);
    assert.ok((await cache.texture('deck',0,'hdEncoded')).isDataTexture);
    cache.dispose();
  }
  const cache=open(sheet(512,'DXT5'));
  assert.ok((await cache.texture('deck',0,'hdEncoded')).isDataTexture);
  cache.dispose();
});

test('room scope excludes original, ordinary connected, exterior, typed and sRGB requests',async()=>{
  const b=sheet();
  const historical=textureCache(THREE,async()=>b,false,16,previewProfile('historical'),device(),true);
  assert.equal(historical.texture('deck',0,'hdEncoded'),null);
  assert.ok((await historical.texture('deck',0,'encoded')).isDataTexture);
  historical.dispose();
  const online=textureCache(THREE,async()=>b,true,16,visualProfile('hd'),device(),true);
  const field=open(b,device(),'high',false);
  for(const cache of [online,field]){
    assert.ok((await cache.texture('deck',0,'hdEncoded')).isDataTexture);
    cache.dispose();
  }
  const cache=open(b);
  assert.ok((await cache.texture('deck',0,'hdEncoded')).isCompressedTexture);
  for(const role of [true,'actor','fixture','cloudSheet']){
    assert.ok((await cache.texture('deck',0,'hdEncoded',role)).isDataTexture);
  }
  const color=await cache.texture('deck',0);
  assert.ok(color.isDataTexture);
  assert.equal(color.colorSpace,THREE.SRGBColorSpace);
  assert.equal(await cache.texture('deck',0,true),null);
  assert.equal(await cache.propTexture('deck',0,{},'sector'),null);
  cache.dispose();
});

test('unsupported and lost devices preserve the decoded path, new caches qualify again',async()=>{
  for(const alter of [
    d=>d.capabilities.isWebGL2=false,d=>d.capabilities.maxTextureSize=1024,
    d=>d.extensions.has=()=>false,d=>d.extensions.get=()=>({COMPRESSED_RGBA_S3TC_DXT1_EXT:0x83f0}),
    d=>d.getContext().getParameter=()=>[0x83f0],d=>d.getContext().isContextLost=()=>true,
    d=>d.getContext=()=>{throw Error('unavailable');}
  ]){
    const d=device();
    alter(d);
    const cache=open(sheet(),d);
    assert.ok((await cache.texture('deck',0,'hdEncoded')).isDataTexture);
    cache.dispose();
  }
  const gpu=device(),old=open(sheet(),gpu);
  const pending=old.texture('deck',0,'hdEncoded');
  gpu.getContext().isContextLost=()=>true;
  assert.ok((await pending).isDataTexture);
  old.dispose();
  gpu.getContext().isContextLost=()=>false;
  const next=open(sheet(),gpu);
  assert.ok((await next.texture('deck',0,'hdEncoded')).isCompressedTexture);
  next.dispose();
});

test('room owners release only after the last exit, subsequent visits reload and close is final',async()=>{
  const cache=open(sheet());
  const a={},b={},t=await cache.propTexture('vent',0,a);
  assert.ok(t.isCompressedTexture);
  assert.equal(t,await cache.propTexture('vent',0,b));
  assert.notEqual(t,await cache.propTexture('vent',0,b,false,'clampUV'));
  let disposed=0;
  t.addEventListener('dispose',()=>disposed++);
  cache.releaseProps(a);
  await Promise.resolve();
  assert.equal(disposed,0);
  cache.releaseProps(b);
  await Promise.resolve();
  assert.equal(disposed,1);
  assert.notEqual(t,await cache.propTexture('vent',0,a));
  const pending=cache.texture('cover',0,'hdEncoded');
  cache.dispose();
  cache.dispose();
  assert.equal(await pending,null);
  assert.equal(disposed,1);
  assert.equal(cache.texture('deck',0,'hdEncoded'),null);
});

test('close releases all resident maps before renderer teardown and ignores late exits',async()=>{
  const cache=open(sheet());
  const owner={},second={};
  const wall=await cache.texture('room',0,'hdEncoded');
  const prop=await cache.propTexture('pump',0,owner);
  const color=await cache.texture('color',0);
  const other=await cache.propTexture('desk',0,second);
  const retired=[];
  for(const map of [wall,prop,color,other])map.addEventListener('dispose',()=>retired.push(map));
  cache.releaseProps(owner); // schedules an ordinary exit on this same turn
  const pending=cache.propTexture('seat',0,second);
  cache.dispose();
  assert.equal(retired.length,4);
  assert.equal(new Set(retired).size,4);
  assert.equal(await pending,null);
  cache.dispose();
  cache.releaseProps(second);
  await Promise.resolve();
  assert.equal(retired.length,4);
});

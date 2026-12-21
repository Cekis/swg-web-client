import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {previewProfile} from '../public/visual-profile.js';
import {textureCache} from '../public/materials.js';

const bc1=0x83f1,bc3=0x83f3;
function device(formats){
  const info={formats,lost:false};
  const gl={
    isContextLost:()=>info.lost,
    COMPRESSED_TEXTURE_FORMATS:0x86a3,
    getParameter:()=>info.formats
  };
  const ext={COMPRESSED_RGBA_S3TC_DXT1_EXT:bc1,COMPRESSED_RGBA_S3TC_DXT5_EXT:bc3};
  const obj={capabilities:{isWebGL2:true,maxTextureSize:8192},getContext:()=>gl,
    extensions:{has:()=>!!info.formats,get:()=>ext}};
  return {obj,gl,info,ext};
}

test('restore rechecks both BC formats for current and pending room loads',()=>{
  for(const initial of [[],[bc1],[bc3],[bc1,bc3]]){
    const {obj,info}=device(initial);
    const profile=previewProfile('hd','high');
    const maps=textureCache(THREE,async()=>{},true,8,profile,obj,true);
    for(const next of [[],[0x83f0],[bc1],[bc3],[bc1,bc3]]){
      info.formats=next;
      assert.equal(maps.canResume(),initial.every(k=>next.includes(k)));
    }
    info.lost=true;
    assert.equal(maps.canResume(),false);
    info.lost=false;
    obj.capabilities.maxTextureSize=2048;
    assert.equal(maps.canResume(),false);
    obj.capabilities.maxTextureSize=4096;
    assert.equal(maps.canResume(),true);
    obj.getContext=()=>{throw Error('unavailable');};
    assert.equal(maps.canResume(),false);
    maps.dispose();
    assert.equal(maps.canResume(),false);
  }
});

test('unchanged outdoor quality and extension names do not conceal a lost BC3 format',()=>{
  for(const tier of ['balanced','economy']){
    const {obj,info,ext}=device([bc1,bc3]);
    const maps=textureCache(THREE,async()=>{},true,8,previewProfile('hd',tier),obj,false);
    info.formats=[bc3];
    assert.equal(maps.canResume(),true);
    info.formats=[bc1];
    assert.equal(maps.canResume(),false);
    info.formats=[bc3];
    ext.COMPRESSED_RGBA_S3TC_DXT5_EXT=0x8c4f;
    assert.equal(maps.canResume(),false);
    maps.dispose();
  }
});

test('ending and reopening on a new device decodes a previously compressed asset',async()=>{
  const raw=new Uint8Array(128+699064);
  const h=new DataView(raw.buffer);
  for(const [i,x]of [[0,0x20534444],[4,124],[12,1024],[16,1024],[28,11],
    [76,32],[80,4],[84,0x31545844]])h.setUint32(i,x,true);
  const profile=previewProfile('hd','high');
  const {obj,info}=device([bc1,bc3]);
  const open=()=>textureCache(THREE,async()=>raw,true,16,profile,obj,true);
  const original=open();
  const map=await original.texture('wall',0,'hdEncoded');
  assert(map.isCompressedTexture);
  info.formats=[];
  assert.equal(original.canResume(),false);
  let retired=0;
  map.addEventListener('dispose',()=>retired++);
  const bytes=map.mipmaps[0].data;
  original.releaseDevice();
  assert.equal(retired,1);
  assert.equal(await original.texture('wall',0,'hdEncoded'),map);
  assert.equal(map.mipmaps[0].data,bytes);
  original.dispose();
  const next=open();
  assert((await next.texture('wall',0,'hdEncoded')).isDataTexture);
  assert.equal(next.canResume(),true);
  next.dispose();
});

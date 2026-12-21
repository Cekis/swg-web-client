import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {textureCache,isRoomORM,isActorBC3,isFixtureBC3,sourceSize} from '../public/materials.js';
import {previewProfile} from '../public/visual-profile.js';
import {createOriginalWalls} from '../public/original-wall.js';

function make(w,h=w){
  let size=128;
  for(let i=0;i<=Math.log2(Math.max(w,h));i++)
    size+=16*Math.ceil(Math.max(1,w>>i)/4)*Math.ceil(Math.max(1,h>>i)/4);
  const b=Buffer.alloc(size);
  b.write('DDS ');b.write('DXT5',84);
  for(const [i,x] of [[4,124],[12,h],[16,w],[28,1+Math.log2(Math.max(w,h))],[76,32],[80,4]])
    b.writeUInt32LE(x,i);
  return b;
}
function device(maxTextureSize=2048,format=0x83f3){
  const gl={isContextLost:()=>false,COMPRESSED_TEXTURE_FORMATS:0x86a3,
    getParameter:k=>k===0x86a3?[format]:null};
  return {getContext:()=>gl,capabilities:{maxTextureSize,isWebGL2:true},
    extensions:{has:()=>true,get:()=>({COMPRESSED_RGBA_S3TC_DXT5_EXT:0x83f3})}};
}
const open=(bytes,renderer,quality='high',indoor=true)=>
  textureCache(T,async()=>bytes,true,16,previewProfile('hd',quality),renderer,indoor);

test('typed ORM uploads exact RG blocks, keeps normal size, and ignores alpha as opacity',async()=>{
  for(const size of [1024,2048])for(const tier of ['high','balanced','economy']){
    const b=make(size),start=size===2048 ? 128+2048*2048 : 128;
    b.writeUInt16LE(0xf800,start+8);
    b.writeUInt16LE(0x07e0,start+10);
    const cache=open(b,device(1024),tier);
    const t=await cache.texture('mask',0,'cellORM');
    assert(isRoomORM(t,T));
    assert(!isActorBC3(t) && !isFixtureBC3(t));
    assert.equal(t.format,T.RGBA_S3TC_DXT5_Format);
    assert.equal(t.colorSpace,T.NoColorSpace);
    assert.equal(t.generateMipmaps,false);
    assert.equal(t.image.width,1024);
    assert.deepEqual(sourceSize(t),{width:size,height:size,skip:size===2048?1:0});
    assert.equal(t.mipmaps.length,11);
    let offset=start;
    for(const [i,m] of t.mipmaps.entries()){
      const n=16*Math.ceil((1024>>i)/4)**2;
      assert.equal(Buffer.compare(m.data,b.subarray(offset,offset+n)),0);
      if(start>128)assert.notEqual(m.data.buffer,b.buffer);
      offset+=n;
    }
    assert.equal(offset,b.length);
    assert.equal(t.mipmaps.at(-1).data.length,16);
    const raw=await cache.texture('mask',0,'hdEncoded');
    assert(raw.isDataTexture && !isRoomORM(raw,T));
    let exits=0;
    t.addEventListener('dispose',()=>exits++);
    cache.dispose();
    assert.equal(exits,1);
  }
});

test('BC1 alone never enables BC3, ordinary paths stay decoded, malformed inputs fail closed',async()=>{
  const b=make(1024);
  for(const [d,inside] of [[device(512),true],[device(2048,0x83f1),true],[device(),false]]){
    const cache=open(b,d,'economy',inside);
    const t=await cache.texture('mask',0,'cellORM');
    assert(t.isDataTexture && !isRoomORM(t,T));
    assert.equal(t.image.width,1024);
    cache.dispose();
  }
  const d=device(),cache=open(b,d);
  d.getContext().isContextLost=()=>true;
  assert((await cache.texture('mask',0,'cellORM')).isDataTexture);
  cache.dispose();
  for(const bad of [make(512),make(1024,2048),b.subarray(0,-1),Buffer.concat([b,Buffer.alloc(16)])]){
    const c=open(bad,device());
    assert.equal(await c.texture('bad',0,'cellORM'),null);
    c.dispose();
  }
});

test('only typed masks and validated raw chains reach the opaque relief shader',async()=>{
  const cache=open(make(1024),device(),'balanced');
  const wall=createOriginalWalls(T,27);
  const dir={kind:'parallel',diffuse:[.3,.15,.07],specular:[0,0,0],direction:[0,1,0]};
  wall.set({index:27,lights:[dir,dir,dir,{kind:'point',diffuse:[1,2,3],specular:[1,1,1],
    position:[-1,2,-3],attenuation:[0,0,1]},{kind:'ambient',diffuse:[.2,.2,.2],specular:[0,0,0]}]});
  const part={wall:{cell:27,kind:'simple',orm:'d'.repeat(24)},normal:'b'.repeat(24),texture:'a'.repeat(24),
    basis:Buffer.from(Array(3).fill([0,0,127,127,0,0,-127]).flat()).toString('base64')};
  const normal=new T.Texture({width:1024,height:1024});
  const relief=mask=>wall.relief(part,(k,p,role)=>role===true?normal:mask,1);
  const mask=await cache.texture('m',0,'cellORM');
  assert.equal((await relief(mask)).orm,mask);
  const other=await cache.texture('m',0,'hdEncoded','fixture');
  assert(isFixtureBC3(other));
  assert.equal((await relief(other)).orm,undefined);
  assert.equal((await relief(mask.clone())).orm,undefined);
  mask.format=T.RGBA_S3TC_DXT1_Format;
  assert.equal((await relief(mask)).orm,undefined);
  mask.format=T.RGBA_S3TC_DXT5_Format;
  mask.mipmaps.at(-1).data=new Uint8Array(4);
  assert.equal((await relief(mask)).orm,undefined);
  assert.equal((await relief(mask)).normal,normal);
  cache.dispose();
});

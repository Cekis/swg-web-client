import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {textureCache,isRoomORM,isReducedRoomMap,sourceSize} from '../public/materials.js';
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
// Power-of-two RGBA fixture with a distinct constant in each authored level.
function sheet(size){
  const n=1+Math.log2(size),bytes=128+4*((size*size*4-1)/3);
  const data=Buffer.alloc(bytes);data.write('DDS ');
  for(const [i,v] of [[4,124],[8,8],[12,size],[16,size],[20,size*4],[28,n],[76,32],[80,65],
    [88,32],[92,0xff0000],[96,0xff00],[100,0xff],[104,0xff000000]])data.writeUInt32LE(v,i);
  for(let i=0,k=128,w=size;i<n;i++,w>>=1){
    data.fill(16+i,k,k+w*w*4);
    k+=w*w*4;
  }
  return data;
}


const bind=(cache,key,role)=>cache.texture(key,0,role,'wallMip');
test('only a scoped Economy preview requests both authored 512 room chains',async()=>{
  for(const supported of [false,true])for(const source of [1024,2048]){
    const n=sheet(1024),m=make(source);
    const first=128+(source===2048?2048**2:0)+1024**2;
    m.writeUInt16LE(0xf800,first+8);
    const cache=textureCache(T,async k=>k==='n'?n:m,true,16,previewProfile('hd','economy',2160),
      device(2048,supported?0x83f3:0x83f1),true);
    const normal=await bind(cache,'n','cellNormal'),mask=await bind(cache,'m','cellORM');
    assert.equal(normal.image.data[0],17);
    assert.deepEqual(sourceSize(normal),{width:1024,height:1024,skip:1});
    assert.deepEqual(sourceSize(mask),{width:source,height:source,skip:Math.log2(source/512)});
    assert.equal(!!mask.isCompressedTexture,supported);
    assert.equal(!!isRoomORM(mask,T),supported);
    assert.equal(mask.mipmaps[0].data[supported?9:0],supported?0xf8:255);
    for(const [t,role] of [[normal,'cellNormal'],[mask,'cellORM']]){
      assert(isReducedRoomMap(t,role));
      assert.equal(t.image.width,512);
      assert.equal(t.mipmaps.length,10);
      assert.equal(t.generateMipmaps,false);
      assert.equal(t.colorSpace,T.NoColorSpace);
      assert.equal(t.anisotropy,4);
      assert.equal(await bind(cache,role==='cellNormal'?'n':'m',role),t);
      assert(!isReducedRoomMap(t.clone(),role));
    }
    const old=await cache.texture('m',0,'cellORM');
    assert.equal(old.image.width,1024);
    assert.equal((await cache.texture('n',0,'cellNormal')).image.width,1024);
  const wall=createOriginalWalls(T,27);
    const dir={kind:'parallel',diffuse:[.3,.15,.07],specular:[0,0,0],direction:[0,1,0]};
    wall.set({index:27,lights:[dir,dir,dir,{kind:'point',diffuse:[1,2,3],specular:[1,1,1],
      position:[-1,2,-3],attenuation:[0,0,1]},{kind:'ambient',diffuse:[.2,.2,.2],specular:[0,0,0]}]});
    const part={wall:{cell:27,kind:'simple',orm:'d'.repeat(24)},normal:'b'.repeat(24),texture:'a'.repeat(24),
      basis:Buffer.from(Array(3).fill([0,0,127,127,0,0,-127]).flat()).toString('base64')};

    const build=(base,orm)=>wall.relief(part,(_,rank,role)=>role===true?base:orm,1);
    assert.equal((await build(normal,mask)).orm,mask);
    assert.equal((await build(normal,old)).orm,undefined);
    assert.equal(await build(normal.clone(),mask),undefined);
    assert.equal((await build(normal,mask.clone())).orm,undefined);
    mask.mipmaps.at(-1).data=new Uint8Array(3);
    assert.equal((await build(normal,mask)).orm,undefined);
    let count=0;
    for(const t of [mask,normal])t.addEventListener('dispose',()=>count++);
    cache.dispose();
    assert.equal(count,2);
  }
});
test('smaller shapes never promote ordinary masks, unrelated roles or non-preview sessions',async()=>{
  for(const [edition,tier,indoor] of [['historical','economy',true],['hd','high',true],
      ['hd','balanced',true],['hd','economy',false]]){
    const cache=textureCache(T,async()=>assert.fail(),edition==='hd',16,previewProfile(edition,tier),device(),indoor);
    for(const role of ['cellNormal','cellORM','hdEncoded'])assert.equal(await bind(cache,'x',role),null);
    cache.dispose();
  }
  for(const rejected of [make(512),make(1024,2048),make(2048).subarray(0,-1),sheet(512),sheet(2048)]){
    const cache=textureCache(T,async()=>rejected,true,16,previewProfile('hd','economy'),device(),true);
    for(const role of ['cellNormal','cellORM','hdEncoded'])assert.equal(await bind(cache,'x',role),null);
    cache.dispose();
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {foliageBC3} from '../public/dds.js';
import {sourceSize,textureCache} from '../public/materials.js';
import {visualProfile} from '../public/visual-profile.js';
import {originalFixtureMesh} from '../public/original-fixture.js';

function sheet(width=1024,height=width) {
  const n=1+Math.log2(height),levels=[];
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

test('HD leaves retain one additional straight DXT5 level, complete tails and sampler policies',async()=>{
  const raw=sheet(2048);
  for(const [quality,skip,aniso] of [['economy',1,4],['balanced',0,8]]){
    const c=open(raw,quality,device());
    const card=await c.texture('a',1,'hdCard');
    const leaf=await c.texture('a',2,'hdEncoded',true);
    assert.notEqual(card,leaf);
    assert.equal(await c.texture('a',3,'hdEncoded',true),leaf);
    for(const map of [card,leaf]){
      assert.ok(map.isCompressedTexture);
      assert.equal(map.format,THREE.RGBA_S3TC_DXT5_Format);
      assert.equal(map.mipmaps.length,12-skip);
      assert.deepEqual(sourceSize(map),{width:2048,height:2048,skip});
      assert.equal(map.image.width,2048>>skip);
      assert.equal(map.flipY,false);
      assert.equal(map.premultiplyAlpha,false);
      assert.equal(map.generateMipmaps,false);
      assert.equal(map.colorSpace,THREE.NoColorSpace);
      assert.equal(map.anisotropy,aniso);
      assert.equal(map.wrapS,card===map?THREE.ClampToEdgeWrapping:THREE.RepeatWrapping);
      assert.equal(map.wrapT,map.wrapS);
      assert.equal(map.minFilter,THREE.LinearMipmapLinearFilter);
      assert.equal(map.magFilter,THREE.LinearFilter);
      let size=0;
      for(const [i,m] of map.mipmaps.entries()){
        assert.equal(m.width,2048>>(i+skip));
        assert.equal(m.data[0],160+i+skip);
        assert.equal(m.data[9],0xf8);
        size+=m.data.length;
      }
      assert.equal(map.mipmaps.at(-1).data.length,16);
      if(skip)assert.equal(map.mipmaps[0].data.buffer.byteLength,size);
    }
    const plain=await c.texture('a',1,'hdEncoded');
    assert.ok(plain.isDataTexture);
    assert.equal(plain.image.width,1024>>skip);
    assert.equal(plain.image.data[3],161+skip);
    assert.equal(plain.colorSpace,THREE.NoColorSpace);
    let n=0;
    leaf.addEventListener('dispose',()=>n++);
    c.dispose();
    c.dispose();
    await Promise.resolve();
    assert.equal(n,1);
    assert.equal(c.texture('a',1,'hdCard'),null);
  }
});

test('No upload for partial chains, mixed DDS types, wrong shapes and unsurveyed sizes',()=>{
  const b=sheet(512,1024),v=Buffer.concat([Buffer.alloc(11),b]).subarray(11);
  assert.equal(foliageBC3(v,1024).levels.at(-1).data.length,16);
  assert.equal(foliageBC3(v,512),undefined);
  for(const x of [v.subarray(0,-16),Buffer.concat([v,Buffer.alloc(1)]),sheet(256,1024),sheet(128)])
    assert.equal(foliageBC3(x,1024),undefined);
  for(const [offset,value] of [[4,120],[76,31],[28,10],[80,5],[84,0x33545844],[112,8]]){
    const x=Buffer.from(b); x.writeUInt32LE(value,offset);
    assert.equal(foliageBC3(x,1024),undefined);
  }
});

test('Missing or partial S3TC support stays on the selected decoded mip',async()=>{
  const b=sheet();
  for(const mock of [
    d=>d.extensions=undefined,d=>d.capabilities.isWebGL2=false,d=>d.capabilities.maxTextureSize=512,
    d=>d.getContext().isContextLost=()=>true,d=>d.extensions.has=()=>false,
    d=>d.extensions.get=()=>null,d=>d.getContext().getParameter=()=>new Uint32Array([0x83f2]),
    d=>d.getContext().getParameter=()=>{throw Error('lost');}
  ]){
    const d=device(); mock(d);
    const c=open(b,'economy',d);
    const t=await c.texture('card',1,'hdCard');
    assert.ok(t.isDataTexture);
    assert.equal(t.image.width,512);
    assert.deepEqual([...t.image.data.slice(0,4)],[255,0,0,161]);
    c.dispose();
  }
  for(const c of [open(b,'economy'),open(b,'economy',device(),true,
    {...THREE,CompressedTexture:class{constructor(){throw Error('unsupported');}}})]){
    assert.equal((await c.texture('x',1,'hdCard')).image.width,512);
    c.dispose();
  }
});

test('High, Historical, ordinary HD and non-leaf roles remain decoded',async()=>{
  const d=device(),b=sheet();
  let calls=0;
  for(const [hd,quality] of [[true,'high'],[true,undefined],[false,'economy']]){
    const c=open(b,quality,{...d,getContext(){calls++;return d.getContext();}},hd);
    const t=await c.texture('x',2,hd?'hdCard':'stockCard');
    assert.ok(t.isDataTexture);
    assert.equal(t.image.width,1024);
    c.dispose();
  }
  assert.equal(calls,0);
  const c=open(b,'economy',d);
  for(const role of [false,'hdEncoded','terrain']){
    const t=await c.texture('a',0,role);
    assert.ok(t.isDataTexture);
    assert.equal(t.image.width,512);
  }
  assert.equal(await c.texture('a',0,true,true),null);
  c.dispose();
});

test('Only the leaf main sheet gets the compressed role and all shader inputs remain straight',async()=>{
  for(const [kind,brush,family,expect,alpha] of [[0,false,'a_alpha',true,.37],
      [4,false,'a_simple',false,0],[null,true,'a_punchout',true,.5],
      [null,true,'a_alpha',true,0],[null,false,'a_alpha',false,0]]){
    const f={kind,family,shine:[0,0,0],emission:[0,0,0],bump:false,detail:false,
      frame:Buffer.from(new Float32Array([0,1,0,0,1,0,0,1,0]).buffer).toString('base64')};
    const p={texture:'a',...(kind===null?{fixture:f}:{foliage:true,canopy:f,blend:kind!==4})};
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,0,1],2));
    geo.setIndex([0,1,2]);
    const c=open(sheet(),'economy',device());
    const mesh=await originalFixtureMesh(THREE,{fieldLighting:()=>({})},p,geo,c.texture,1,true,brush);
    const m=mesh.material,main=m.uniforms.mainSheet.value;
    assert.equal(!!main.isCompressedTexture,expect);
    assert.equal(m.alphaTest,alpha);
    assert.equal(m.depthWrite,family!=='a_alpha');
    assert.equal(main.colorSpace,THREE.NoColorSpace);
    if(alpha)assert.equal(m.map,main);
    c.dispose();m.dispose();geo.dispose();
  }
});

test('A shared model ID cannot pin a lower-resolution brush or promote an ordinary prop',async()=>{
  const src=sheet();
  for(const quality of ['balanced','economy'])for(const first of [false,true]){
    const cache=open(src,quality,device()),models=new Map();
    const request=brush=>{
      const id=cache.modelKey('same',brush);
      if(!models.has(id))models.set(id,cache.texture('leaf',1,'hdEncoded',brush));
      return models.get(id);
    };
    const [initial,next]=await Promise.all([request(first),request(!first)]);
    const [leaf,prop]=first?[initial,next]:[next,initial];
    assert.equal(models.size,2);
    assert.ok(leaf.isCompressedTexture);
    assert.ok(prop.isDataTexture);
    assert.equal(leaf.image.width,1024);
    assert.equal(prop.image.width,quality==='economy'?512:1024);
    assert.equal(await request(true),leaf);
    assert.equal(await request(false),prop);
    cache.dispose();
  }
  for(const cache of [open(src,'high',device()),open(src,'economy'),open(src,'economy',device(),false)]){
    assert.equal(cache.modelKey('same',true),'same');
    cache.dispose();
  }
});

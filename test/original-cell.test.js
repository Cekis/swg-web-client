import assert from 'node:assert/strict';
import test from 'node:test';
import {previewWallKey,previewWallPath,qualifyWalls} from '../lib/original-wall.js';
import {createOriginalWalls} from '../public/original-wall.js';
import {textureCache} from '../public/materials.js';
import {decodeDDSMipmaps} from '../public/dds.js';

const T=await import(process.env.THREE_MODULE||'three');
const dir={kind:'parallel',diffuse:[.3,.15,.07],specular:[0,0,0],direction:[0,1,0]};
const point={kind:'point',diffuse:[1,2,3],specular:[1,1,1],position:[-1,2,-3],attenuation:[0,0,1]};
const room={index:27,lights:[dir,dir,dir,point,{kind:'ambient',diffuse:[.2,.2,.2],specular:[0,0,0]}]};
const part={wall:{cell:27,kind:'simple',orm:'d'.repeat(24)},normal:'b'.repeat(24),texture:'a'.repeat(24),
  basis:Buffer.from(Array(3).fill([0,0,127,127,0,0,-127]).flat()).toString('base64')};
function geometry(){
  const g=new T.BufferGeometry();g.setIndex([0,1,2]);
  for(const k of ['position','color','uv']){
    const width=k==='uv'?2:3;
    g.setAttribute(k,new T.BufferAttribute(new Float32Array(width*3),width));
  }
  return g;
}
function blocks(size){
  const mips=1+Math.log2(size);
  let length=128;
  for(let s=size;s>=1;s/=2)length+=16*Math.ceil(s/4)**2;
  const b=Buffer.alloc(length);
  b.write('DDS ');b.write('DXT5',84);
  for(const [at,n] of [[4,124],[12,size],[16,size],[28,mips],[76,32],[80,4]])b.writeUInt32LE(n,at);
  return b;
}

test('preview classification rejects different room lights, meshes and attempted aliases',()=>{
  const mesh='appearance/mesh/poi_all_bunker_mad_bio_s01_r27_hall8_mesh_r27.msh';
  assert.equal(previewWallPath('prelit:'+mesh),mesh);
  for(const key of ['hall8:'+mesh,mesh,'prelit:'+mesh+'.bak','prelit:../'+mesh,{}])assert.equal(previewWallPath(key),undefined);
  assert.equal(previewWallKey({...room,name:'hall8',mesh}),undefined);
  const p=structuredClone(part);
  qualifyWalls(mesh.replaceAll('27','26').replace('hall8','hall7'),Buffer.alloc(8),[Buffer.alloc(8)],[p],assert.fail,assert.fail);
  assert(!p.wall);
});

test('optional mip start validates skipped and retained levels, and never aliases ordinary raw sheets',async()=>{
  const bytes=blocks(2048);
  bytes.writeUInt16LE(0xf800,128+2048**2+8);
  const levels=decodeDDSMipmaps(bytes,1);
  assert.equal(levels[0].width,1024);assert.equal(levels[0].pixels[0],255);
  assert.equal(levels.length,11);assert.equal(levels.at(-1).width,1);
  for(const invalid of [-1,.5,12])assert.throws(()=>decodeDDSMipmaps(bytes,invalid));
  assert.throws(()=>decodeDDSMipmaps(bytes.subarray(0,-1),1));
  const stock=textureCache(T,assert.fail,false);assert.equal(stock.texture('key',1,'cellORM'),null);
  const cache=textureCache(T,async k=>k==='broken'?bytes.subarray(0,-1):bytes,true);
  const orm=await cache.texture('x',1,'cellORM');
  assert.equal(orm.colorSpace,T.NoColorSpace);assert.equal(orm.image.width,1024);
  assert.equal(orm.generateMipmaps,false);assert.equal(orm.mipmaps.length,11);
  assert.equal(await cache.texture('broken',1,'cellORM'),null);
  const authored=await cache.texture('x',1,'hdEncoded');
  assert.equal(authored.image.width,2048);assert.notEqual(authored,orm);
  cache.dispose();
});

test('cell relief is specific to one room, preserves winding and degrades one layer at a time',async()=>{
  const wall=createOriginalWalls(T,27),base=new T.Texture(),normal=new T.Texture({width:1024,height:1024});
  const cache=textureCache(T,async()=>blocks(1024),true);
  const load=(key,rank,role)=>role===true ? normal : cache.texture(key,rank,role);
  assert.equal(await wall.relief(part,assert.fail,1),undefined);
  wall.set({...room,index:26});assert.equal(await wall.relief(part,assert.fail,1),undefined);
  wall.set(room);
  for(const bad of [{skin:'x'},{blend:true},{cutout:true},{light:true},{normal:part.texture},{basis:''}]){
    assert.equal(await wall.relief({...part,...bad},assert.fail,1),undefined);
  }
  const relief=await wall.relief(part,load,1),g=geometry();
  const m=wall.material(part.wall,g,base,null,relief);
  assert.deepEqual([...g.index.array],[0,2,1]);
  assert(g.hasAttribute('tangent'));assert(m.defines.CELL_ORM);
  assert.deepEqual(m.uniforms.cellPos.value[0].toArray(),[-1,2,3]);
  assert.deepEqual(m.uniforms.cellPoint.value[1].toArray(),[0,0,0]);
  assert.match(m.fragmentShader,/value\*=cellResponse\(\)/);
  assert.match(m.fragmentShader,/texture2D\(cellORM,tc\).rg/);
  for(const optional of [()=>null,()=>{throw Error('unavailable')},()=>Promise.reject(Error('lost'))]){
    const r=await wall.relief(part,(k,rank,role)=>role===true?normal:optional(),1);
    assert.equal(r.normal,normal);assert(!r.orm);
  }
  const aliased={...part,wall:{...part.wall,orm:part.texture}};
  assert(!(await wall.relief(aliased,load,1)).orm);
  normal.colorSpace=T.SRGBColorSpace;
  assert.equal(await wall.relief(part,load,1),undefined);
  const fallback=geometry(),original=wall.material(part.wall,fallback,base,null);
  assert.deepEqual([...fallback.index.array],[0,2,1]);assert(!fallback.hasAttribute('tangent'));
  assert(!original.fragmentShader.includes('cellResponse'));
  cache.dispose();
});

test('extended wall reads require a managed room, valid pin and opaque source',()=>{
  const mesh='appearance/mesh/poi_all_bunker_mad_bio_s01_r25_office_mesh_r25.msh';
  assert.equal(previewWallPath('prelit:'+mesh,true),mesh);
  assert.equal(previewWallPath('prelit:'+mesh),undefined);
  assert.equal(previewWallPath('prelit:'+mesh+'.lod',true),undefined);
  assert.equal(previewWallKey({...room,index:25,name:'office',mesh},true),undefined);
  const p={cutout:true,wall:{kind:'detail',grateFrame:{basis:'unused'}}};
  qualifyWalls(mesh,Buffer.alloc(8),[Buffer.alloc(8)],[p],assert.fail,assert.fail);
  assert.deepEqual(p,{cutout:true});
});

test('different cell light rigs keep three points and mixed attenuation or none',async()=>{
  const wall=createOriginalWalls(T,25),base=new T.Texture(),normal=new T.Texture({width:1024,height:1024});
  const p={...part,wall:{kind:'simple',cell:25}};
  const load=async (...points)=>{
    wall.set({index:25,lights:[dir,dir,dir,...points]});
    const relief=await wall.relief(p,()=>normal,1);
    return relief && wall.material(p.wall,geometry(),base,null,relief);
  };
  const pad=await load();
  assert.deepEqual(pad.uniforms.cellPoint.value.map(v=>v.toArray()),[[0,0,0],[0,0,0]]);
  const linear={...point,attenuation:[0,1,0]};
  const m=await load(linear,point,point);
  assert.equal(m.defines.CELL_ATTENUATION,1);
  assert.deepEqual(m.uniforms.cellFalloff.value.map(v=>v.toArray()),[[0,1,0],[0,0,1],[0,0,1]]);
  assert.deepEqual(m.uniforms.cellPoint.value[2].toArray(),[1,2,3]);
  assert.match(m.fragmentShader,/dot\(cellFalloff\[i\],vec3\(1\.,sqrt\(d2\),d2\)\)/);
  assert.equal((await load(point,point)).defines.CELL_ATTENUATION,undefined);
  assert.equal(await load(linear,point,point,point),undefined);
  assert.equal(await load({...point,attenuation:[1,1,1]}),undefined);
  assert.equal(await load({...point,attenuation:[0,-1,0]}),undefined);
});

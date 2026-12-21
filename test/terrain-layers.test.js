import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadLayers,compileLayers } from '../lib/terrain-layers.js';

const grid={size:193,step:2,origin:[6328,75,6422],samples:Array(193*193).fill(0)};
const receipt='layers-v1 status=complete rows=37249 terrain=37249\n';
const header='ix iz sx sz span pole flags stitch repeat4096 rgb normal family'.replaceAll(' ','\t');
const words=a=>a.map(n=>n.toString(16).padStart(8,'0')).join('');
function capture(){
  const rgb=words(Array.from({length:9},(_,i)=>0xd48811+i));
  const normals=words(Array(9).fill((512<<20)+(1023<<10)+512));
  const stack=Array(9).fill(0xff0101);
  stack[1]=stack[3]=0xff0202; // north and west select a three-quarter mask
  const family=words(stack);
  const rows=[header];
  for(let j=0;j<193;j++)for(let i=0;i<193;i++){
    const x=6136+i*2,z=6230+j*2;
    const pole=(x%4)/2+3*(z%4)/2;
    rows.push([i,j,x-x%4,z-z%4,4,pole,8,0,4096,rgb,normals,family].join('\t'));
  }
  return rows.join('\n')+'\n';
}
function chunk(tag,...data){
  const b=Buffer.concat(data),h=Buffer.alloc(8);h.write(tag);h.writeUInt32BE(b.length,4);
  return Buffer.concat([h,b]);
}
function family(id){
  const s=text=>Buffer.from(text+'\0');
  const n=Buffer.alloc(4);n.writeUInt32LE(id);
  const f=Buffer.alloc(4);f.writeFloatLE(1);
  return chunk('SFAM',n,s('title'),s('surface'),Buffer.alloc(3),f,f,Buffer.from([2,0,0,0]),
    s('one'+id),f,s('two'+id),f);
}
function mount(){
  const files=new Map();
  files.set('terrain/rori.trn',Buffer.concat([family(1),family(2)]));
  const ramp=Buffer.alloc(10258);ramp.writeUInt16LE(256,12);ramp.writeUInt16LE(10,14);
  ramp[16]=32;ramp[17]=8;files.set('terrain/colorramp/rori_global0.tga',ramp);
  for(const id of [1,2]){
    files.set('shader/two'+id+'.sht',Buffer.concat([
      chunk('NAME',Buffer.from('effect/a_simple.eft\0')),
      chunk('FORM',Buffer.from('TXM '),chunk('DATA',Buffer.from('NIAM')),
        chunk('NAME',Buffer.from('texture/test'+id+'.dds\0')))
    ]));
  }
  const names=[];
  const assets={edition:'historical',file:k=>files.get(k),sourceInfo:k=>k.startsWith('texture/'),
    register:k=>String(names.push(k)).padStart(24,'0')};
  return {assets,names};
}
test('Closed Ofen terrain sidecar reconstructs RGB, normals, material choices and mask rotation',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'rori-layers-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const put=(k,v)=>writeFile(join(folder,k),v);
  await put('rori-terrain.log','ofen-v1 status=complete\n');
  assert.equal(await loadLayers(folder,grid),undefined);
  await put('rori-terrain.log',receipt);
  await assert.rejects(loadLayers(folder,grid),/missing/);
  await put('rori-layers.tsv',capture());
  const layers=await loadLayers(folder,grid);
  assert.deepEqual([...Buffer.from(layers.colors,'base64').subarray(0,3)],[212,136,20]);
  assert.deepEqual([...Buffer.from(layers.normals,'base64').subarray(0,3)],[128,255,128]);
  assert.equal(compileLayers({edition:'hd'},layers),undefined);
  const {assets,names}=mount(),info=compileLayers(assets,layers);
  assert.equal(compileLayers(assets,layers),info);
  assert.equal(JSON.stringify(info).includes('texture/'),false);
  assert.deepEqual(names.slice(3),['texture/test1.dds','texture/test2.dds']);
  assert.deepEqual([...Buffer.from(info.cells,'base64').subarray(0,8)],[1,2,0,0,2,3,0,0]);
  assert.throws(()=>compileLayers(mount().assets,{...layers,tiles:new Map()}),/unobserved/);
  await put('rori-terrain.log',receipt+receipt);
  await assert.rejects(loadLayers(folder,grid),/completion/);
  await put('rori-terrain.log',receipt);
  await put('rori-layers.tsv',header+'\n');
  await assert.rejects(loadLayers(folder,grid),/header/);
  await put('rori-layers.tsv.partial','');
  await assert.rejects(loadLayers(folder,grid),/partial/);
});
test('HD layers require the matching registered set and an explicit supported budget',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'rori-hd-layers-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const put=(k,v)=>writeFile(join(folder,k),v);
  await put('rori-terrain.log',receipt);
  await put('rori-layers.tsv',capture());
  const hd={edition:'hd'};
  const low=await loadLayers(folder,grid,{...hd,mipBudget:512});
  const full=await loadLayers(folder,grid,hd);
  assert.equal(low.mipBudget,512);
  assert.equal(full.mipBudget,1024);
  assert.equal(low.colors,full.colors);
  const invalid=[0,-1,256,513,2048,null,NaN,'512'];
  for(const mipBudget of invalid)await assert.rejects(loadLayers(folder,grid,{...hd,mipBudget}),/budget/);
  await assert.rejects(loadLayers(folder,grid,{edition:'untagged'}),/edition/);
  const {assets}=mount();
  assert.equal(compileLayers(assets,low),undefined);
  assert.throws(()=>compileLayers({...assets,...hd},low),/HD set/);
});

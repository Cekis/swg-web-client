import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,rm,mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {radialCapture,loadRadial,compileRadial} from '../lib/radial.js';

const survey={terrain:{size:193,step:2,origin:[6328,75,6422],water:0,samples:Array(37249).fill(1)}};
const log='ofen-radial-v1 status=complete frame=402 count=3 near=1 far=2\n';

function snapshot(){
  // A synthetic, non-asset control including a true far shell and one
  // off-screen root. Positions are SWG world coordinates.
  const b=Buffer.alloc(192+268*3);
  const u=(i,v)=>b.writeUInt32LE(v,i);
  const floats=(i,values)=>values.forEach((v,j)=>b.writeFloatLE(v,i+j*4));
  const eye=[6325.6577,76.834,6422.0205].map(Math.fround);
  [0x3434524f,1,402,3,100,0xffffffff,0,0].forEach((v,j)=>u(4*j,v));
  floats(32,[...eye,.9907255,-.0225498,-.1339941,1.30899694,0]);
  u(64,3215);u(68,1);u(128,812);u(132,2);
  floats(80,[0,32,1,0,6328,0,6422,0,30,1,0,75]);
  floats(144,[100,512,32,15,6328,0,6422,100,512,32,15,75]);
  for(const [i,x,y,z] of [[0,6328,74.8,6423],[1,6439.9140625,80.16203308105469,6438.29931640625],[2,6649,80,6400]]){
    const at=192+i*268;
    let seed=(Math.imul(x*8,0x9e3779b1)+Math.imul(z*8,0x85ebca77)+0x68bc21eb)>>>0;
    seed=Math.imul(seed^(seed>>>16),0x7feb352d);
    u(at,i?1:0);u(at+4,(seed^(seed>>>15))>>>0);
    u(at+8,i?258+(i===1?1:0):17);
    const d=Math.hypot(x-eye[0],Math.fround(y)-eye[1],z-eye[2]);
    const t=i?Math.min(1,(d-100)/154.5,(512-d)/154.5):1;
    const a=t*t*(3-2*t);
    floats(at+20,[x,y,z,0,1,0,0,1,0,1,0,0,1,0,0,1,1,1,i?48:2,i?40:1,1,d,a,a,-1,2,i?0:.08,i?0:.5,0]);
    b.write(i?'shader/radl_decd_mkpod_spr.sht':'radl_rori_grass_yellow',at+172);
  }
  return b;
}

test('Ofen dynamic survey keeps both sides of the terrain boundary and authored manager ranges',()=>{
  const parsed=radialCapture(snapshot(),log,survey);
  assert.deepEqual(parsed.layers.map(a=>[a.count,a.authored,a.max,a.slots]),[[1,30,32,3215],[2,512,512,812]]);
  assert.deepEqual(parsed.sets[1].rows.map(r=>r[0]),[111.9140625,321]);
  assert.deepEqual(parsed.sets[1].rows[0].slice(15,17),[48,40]);
  assert.ok(parsed.sets[0].rows[0][1]<0);
  assert.equal(compileRadial({},undefined),undefined);
  assert.throws(()=>compileRadial({file:()=>undefined},parsed),/material missing/);
});

test('Stock radial survey rejects modified spacing, ranges, modes, damaged records and unapproved shaders',()=>{
  const b=snapshot();
  for(const off of [0,4,8,12,16,20,24,28,64,68,72,76,128,132,136,140,192,196,200]){
    const c=Buffer.from(b);c[off]^=1;
    assert.throws(()=>radialCapture(c,log,survey),/Invalid stock/);
  }
  for(const off of [36,56,60,80,84,88,92,100,108,112,116,120,124,144,148,152,156,172,176,180,184,188,212,300]){
    const c=Buffer.from(b);c.writeFloatLE(NaN,off);
    assert.throws(()=>radialCapture(c,log,survey),/Invalid stock/);
  }
  const c=Buffer.from(b);c.fill(0,364,460);c.write('radl_unobserved',364);
  for(const blob of [c,b.subarray(0,-1),Buffer.concat([b,b])])assert.throws(()=>radialCapture(blob,log,survey));
  for(const bad of [log+log,log.trim(),log.replace('near=1','near=2')])assert.throws(()=>radialCapture(b,bad,survey));
  assert.throws(()=>radialCapture(b,log,{...survey.terrain,origin:[0,0,0]}));
});

test('Ofen optional radial files are both absent or sealed as a pair',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'ofentest-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  assert.equal(await loadRadial(dir,survey),undefined);
  const bin=join(dir,'rori-radial.bin'),status=join(dir,'rori-radial.log');
  await writeFile(status,log);
  await assert.rejects(loadRadial(dir,survey),/orphan/);
  await writeFile(bin,snapshot());
  assert.equal((await loadRadial(dir,survey)).frame,402);
  await writeFile(bin+'.partial','');
  await assert.rejects(loadRadial(dir,survey),/unfinished/);
  await rm(bin+'.partial');await rm(status);
  await assert.rejects(loadRadial(dir,survey),/orphan/);
});

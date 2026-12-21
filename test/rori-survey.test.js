import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { heightfield, terrainFamilies } from '../public/land.js';
import { terrainSurvey, floraSurvey, loadSurvey } from '../lib/rori-survey.js';

// Synthetic Ofen v1. No installed client, network, archive or image required.
const terrainHeader='ix\tiz\tx\tz\theight\tfine\twaterValid\twaterHeight\tnx\tny\tnz\tenvironment\tsurface';
const floraHeader='x\ty\tz\tyawRadians\tscale\tmodel';
const row='0\t0\t6136\t6230\t74.5\t1\t1\t75\t0\t1\t0\t1\tabstract/terrain_surface/mud.iff';
const first='6136\t74\t6230\t-3.141593\t0.5\tappearance/lod/decd_mkpodtree.lod';
const second='6520\t76\t6614\t3.141593\t2\tappearance/lod/rock_endr_mossyrock_m_a1.lod';
const points=terrainHeader+'\n'+row+'\n'+Array.from({length:193*193-1},(_,i)=>{
  const x=(i+1)%193,z=Math.floor((i+1)/193);
  return [x,z,6136+2*x,6230+2*z,75.25,0,1,75,0,1,0,2,'abstract/terrain_surface/grass.iff'].join('\t');
}).join('\n')+'\n';
const mark='ofen-v1 status=complete step=2 x=6328 z=6422 radius=192 rows=37249 fine=1 water=37249 wet=1 misses=0 frames=292 longest_ms=0.0532\n';
const flora=[floraHeader,first,second,''].join('\n');
const stamp='ofen-flora-v1 status=complete world=91 inside=2 written=2 scan_ms=0.0025 source=WOL_TangibleFlora\n';
function changed(line,i,v){
  const values=line.split('\t');
  values[i]=v;
  return values.join('\t');
}

test('Both triangles use A-C and agree continuously at the seam',()=>{
  // A=0 B=12 C=30 D=-8. Bilinear and the opposite diagonal give different heights.
  const f=heightfield({size:3,step:4,samples:[0,12,8,-8,30,10,3,4,5]});
  assert.equal(f.height(-1,-3),13.5);
  assert.equal(f.height(-3,-1),3.5);
  assert.equal(f.height(-2,-2),15);
  assert.equal(f.height(0,0),30);
  assert.equal(f.height(4,4),5);
  assert.equal(f.height(-4,4),3);
  assert.equal(f.height(4,-4),8);
  assert.equal(f.height(4,2),7.5);
  for(const d of [-1e-7,1e-7])assert(Math.abs(f.height(-2+d,-2)-15)<1e-6);
  for(const q of [4.00001,-4.00001,NaN,Infinity,-Infinity]){
    assert.equal(f.height(q,0),undefined);
    assert.equal(f.height(0,q),undefined);
  }
});

test('Material tags choose the nearest vertex. Their IDs preserve the family order',()=>{
  assert.deepEqual(terrainFamilies,['grass','harddirt','mud','rock']);
  const f=heightfield({size:3,step:2,samples:Array(9).fill(0),materials:[1,2,3,3,0,1,2,0,3]});
  assert.equal(f.family(-2,-2),'harddirt');
  assert.equal(f.family(-1.01,-2),'harddirt');
  assert.equal(f.family(-1,-2),'mud');
  assert.equal(f.family(2,2),'rock');
  assert.equal(f.family(0,0),'grass');
  for(const q of [-2.01,2.01,NaN,Infinity])assert.equal(f.family(q,0),undefined);
});

test('Collision excludes five metre perimeter, deep bed and heights outside tolerance',()=>{
  const field=h=>heightfield({size:9,step:2,samples:Array(81).fill(h)});
  assert.equal(field(-.18).sample(0,0,0,.18),-.18);
  assert.equal(field(-.181).sample(0,0,0,.5),undefined);
  assert.equal(field(.75).sample(-3,1,3,.25),.75);
  assert.equal(field(.75).sample(-3.01,1,3,.25),undefined);
  assert.equal(field(.75).sample(0,1,0,.24),undefined);
});

test('Geometry and material validation rejects invalid size, step, extent and nonfinite input',()=>{
  const valid={size:3,step:1,samples:Array(9).fill(0)};
  for(const invalid of [{size:1},{size:4},{size:259},{size:5.25},{step:3},{samples:[]},{water:Infinity},
    ...[NaN,8193,-8193,undefined].map(v=>({samples:[...Array(8).fill(0),v]})),
    ...[-1,4,NaN,1.5,'1'].map(v=>({materials:[...Array(8).fill(1),v]})),{materials:[]},{materials:null}]){
    assert.throws(()=>heightfield({...valid,...invalid}),RangeError);
  }
});

test('Verified Ofen grid keeps native axis order and relative waterline',()=>{
  const t=terrainSurvey(points.replaceAll('\n','\r\n'),mark);
  assert.deepEqual(t.origin,[6328,75,6422]);
  const f=heightfield(t);
  assert.equal(f.half,192);
  assert.equal(f.water,0);
  assert.equal(f.height(-192,-192),-.5);
  assert.equal(f.family(-192,-192),'mud');
  assert.equal(f.height(192,192),.25);
  assert.equal(f.family(190,190),'grass');
});

test('Reject incomplete, duplicate, mismatched and damaged completion receipts',()=>{
  for(const log of ['',mark+mark,...[['complete','begin'],['complete','failed'],['step=2','step=4'],['6422','6423'],
    ['37249','37248'],['misses=0','misses=1'],['water=37249','water=0'],['fine=1','fine=0'],['wet=1','wet=0']].map(([a,b])=>mark.replace(a,b))]){
    assert.throws(()=>terrainSurvey(points,log),/Invalid Rori survey/);
  }
  for(const log of ['',stamp+stamp,...[['complete','begin'],['complete','partial'],['91','4097'],['91','1'],
    ['inside=2','inside=1'],['written=2','written=1'],['TangibleFlora','Intangible']].map(([a,b])=>stamp.replace(a,b))]){
    assert.throws(()=>floraSurvey(flora,log),/Invalid Rori survey/);
  }
});

test('Reject wrong point order, malformed schema, geometry, biome and surface',()=>{
  for(const text of [points.slice(1),points.slice(0,-150),points+row+'\n',points.replace(row,''),
    ...[[0,'193'],[1,'1'],[2,'6136.1'],[3,'6231'],[4,'NaN'],[4,'1e3'],[4,'-118'],[5,'2'],[6,'0'],[7,'0'],
      [8,'1'],[9,'-1'],[10,'1.3'],[11,'3'],[12,'abstract/terrain_surface/other.iff'],[13,'tail']].map(([i,v])=>points.replace(row,changed(row,i,v)))]){
    assert.throws(()=>terrainSurvey(text,mark),/Invalid Rori survey/);
  }
});

test('Physical placements retain recorded yaw, model and scale, including crop edges',()=>{
  assert.deepEqual(floraSurvey(flora.replaceAll('\n','\r\n'),mark+stamp),[
    {x:-192,y:-1,z:-192,yaw:-3.141593,scale:.5,kind:'decd_mkpodtree'},
    {x:192,y:1,z:192,yaw:3.141593,scale:2,kind:'rock_endr_mossyrock_m_a1'}
  ]);
  const badModels=['appearance/mesh/decd_mkpodtree_l0.msh','appearance/decd_mkpodtree.apt','appearance/lod/arbitrary.lod',
    'appearance/lod/decd_mkpodtree.lod/extra','appearance/lod/../decd_mkpodtree.lod','appearance/lod/__proto__.lod',
    'appearance/lod/decd_mkpodtree.lod\0','appearance/lod/DECD_MKPODTREE.lod','decd_mkpodtree','texture/decd_mkpod.dds'];
  for(const [i,v] of [[0,'6135.99'],[1,'268'],[2,'6614.001'],[3,'-3.142'],[3,'3.2'],[4,'0'],[4,'100'],
    [4,'NaN'],[4,'1e-5'],[4,'-.8'],[6,'extra'],...badModels.map(v=>[5,v])]){
    assert.throws(()=>floraSurvey(flora.replace(first,changed(first,i,v)),stamp),/Invalid Rori survey/);
  }
  const many=n=>floraHeader+'\n'+Array.from({length:n},(_,i)=>changed(first,0,String(6136+i*.5))).join('\n');
  assert.equal(floraSurvey(many(625),stamp.replace('91','625').replaceAll('=2 ','=625 ')).length,625);
  assert.throws(()=>floraSurvey(many(626),stamp.replace('91','626').replaceAll('=2 ','=626 ')),/Invalid Rori survey/);
});

test('Capture directory reads only fixed files, rejects missing or oversized inputs, allows terrain-only runs',async t=>{
  const root=await mkdtemp(join(tmpdir(),'rori-study-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const write=(name,value)=>writeFile(join(root,'rori-'+name),value);
  await write('terrain.log',mark);
  await write('terrain.tsv',points);
  assert.deepEqual((await loadSurvey(root)).placements,[]);
  await write('terrain.log',mark+stamp);
  await assert.rejects(loadSurvey(root),{code:'ENOENT'});
  await write('flora.tsv',flora);
  assert.equal((await loadSurvey(root)).placements.length,2);
  for(const [file,bytes,value] of [['terrain.log',65537,mark+stamp],['terrain.tsv',6*1024*1024+1,points],['flora.tsv',256*1024+1,flora]]){
    await write(file,Buffer.alloc(bytes));
    await assert.rejects(loadSurvey(root),/Invalid Rori survey/);
    await write(file,value);
  }
});

test('Historical capture accepts one terminal transaction and refuses a later attempt',()=>{
  const begin=mark.replace('complete','begin').replace('rows=37249','rows=0')
    .replace('fine=1','fine=0').replace('water=37249','water=0').replace('wet=1','wet=0').replace('frames=292','frames=0');
  const progress=begin.replace('begin','progress').replace('frames=0','frames=120');
  const good=begin+progress+mark;
  assert.equal(terrainSurvey(points,good).samples.length,193*193);
  for(const broken of [good+begin,good+progress,good+'ofen-v1 status=cancelled\n',good+'ofen-fl',
    stamp+good,begin+begin+mark,begin+progress+progress+mark,begin+mark.replace('292','0'),
    mark.replace('292','3001'),mark.replace('0.0532','..'),mark.replace('0.0532','0.00')]){
    assert.throws(()=>terrainSurvey(points,broken),/Invalid Rori survey/);
  }
  assert.throws(()=>floraSurvey(flora,stamp.replace('0.0025','..')),/Invalid Rori survey/);
  assert.throws(()=>floraSurvey(flora.replace(second,first),stamp),/Invalid Rori survey/);
  assert.throws(()=>floraSurvey(flora.replace(second,first.replace('6136','6136.0')),stamp),/Invalid Rori survey/);
});

test('No partial output, stale unmatched roster or truncated final line is eligible',async t=>{
  const root=await mkdtemp(join(tmpdir(),'rori-survey-partial-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const write=(file,val)=>writeFile(join(root,file),val);
  const grid='rori-terrain.tsv', log='rori-terrain.log', plants='rori-flora.tsv';
  await write(grid,points);await write(log,mark);
  assert.deepEqual((await loadSurvey(root)).placements,[]);
  for(const path of [grid+'.partial',plants+'.partial',plants]){
    await write(path,flora);
    await assert.rejects(loadSurvey(root),/Invalid Rori survey/);
    await rm(join(root,path));
  }
  await write(log,mark+stamp);
  await assert.rejects(loadSurvey(root),{code:'ENOENT'});
  await write(plants,flora);
  for(const [path,value] of [[grid,points],[log,mark+stamp],[plants,flora]]){
    await write(path,value.slice(0,-1));
    await assert.rejects(loadSurvey(root),/Invalid Rori survey/);
    await write(path,value);
  }
  assert.equal((await loadSurvey(root)).placements.length,2);
});

test('Incomplete arrays cannot masquerade as valid terrain',()=>{
  assert.throws(()=>heightfield({size:3,step:2,samples:Array(9)}),RangeError);
  assert.throws(()=>heightfield({size:3,step:2,samples:Array(9).fill(0),materials:Array(9)}),RangeError);
});

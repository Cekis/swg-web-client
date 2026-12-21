import {loadHorizon} from './horizon.js';
import {loadLayers} from './terrain-layers.js';
import {loadRadial} from './radial.js';
import { open, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { surveyModel } from './tree-model.js';
import { terrainFamilies } from '../public/land.js';

// Only the local operator can provide a capture folder. A scene request never
// supplies a filename. Accept completed Ofen v1 exports, not live partial data.
const size=193, step=2, radius=192, origin=[6328,75,6422];
const count=size*size;
const header='ix\tiz\tx\tz\theight\tfine\twaterValid\twaterHeight\tnx\tny\tnz\tenvironment\tsurface';
function requireRow(ok, what, i=0){
  if(!ok)throw new Error('Invalid Rori survey '+what+(i?' at row '+i:'')+'.');
}
function number(field,i){
  requireRow(/^-?\d{1,6}(?:\.\d{1,12})?$/.test(field), 'number',i);
  return Number(field);
}
function rows(text,expected,max){
  const lines=text.replace(/\r\n/g,'\n').split('\n');
  if(lines.at(-1)==='')lines.pop();
  requireRow(lines.shift()===expected&&lines.length<=max,'header or length');
  return lines;
}
export function terrainSurvey(text,log,hasLayers=false){
  const lines=rows(text,header,count);
  requireRow(lines.length===count,'point count');
  // A valid receipt followed by a later partial or failed run is ambiguous.
  // The native writer may include begin and progress lines before completion.
  const records=log.split(/\r?\n/);
  if(records.at(-1)==='')records.pop();
  if(records.at(-1)?.startsWith('ofen-flora-v1 status=complete '))records.pop();
  const mark=/^ofen-v1 status=complete step=2 x=6328 z=6422 radius=192 rows=37249 fine=(\d{1,5}) water=37249 wet=(\d{1,5}) misses=0 frames=([1-9]\d{0,3}) longest_ms=\d{1,6}\.\d{4}$/.exec(records.pop());
  requireRow(mark&&Number(mark[3])<=3000,'completion record');
  if(hasLayers)requireRow(records.pop()==='layers-v1 status=complete rows=37249 terrain=37249','layer completion');
  let prior=-1;
  for(const [i,record] of records.entries()){
    const r=/^ofen-v1 status=(begin|progress) step=2 x=6328 z=6422 radius=192 rows=(\d{1,5}) fine=(\d{1,5}) water=(\d{1,5}) wet=(\d{1,5}) misses=0 frames=(\d{1,4}) longest_ms=\d{1,6}\.\d{4}$/.exec(record);
    requireRow(r&&Number(r[2])<count&&Number(r[3])<=Number(r[2])&&Number(r[4])===Number(r[2])
      &&Number(r[5])<=Number(r[2])&&Number(r[6])>prior&&Number(r[6])<Number(mark[3])
      &&(r[1]==='begin'?i===0&&Number(r[6])===0&&Number(r[2])===0:Number(r[6])>0),'progress record');
    prior=Number(r[6]);
  }
  const samples=[], materials=[];
  let fine=0, wet=0;
  for(const [n,line] of lines.entries()){
    const fields=line.split('\t');
    const i=n+2, ix=n%size, iz=Math.floor(n/size);
    requireRow(fields.length===13,'point',i);
    const [u,v,x,z,y,lod,hasWater,level,nx,ny,nz,environment]=fields.slice(0,12).map(v=>number(v,i));
    requireRow(u===ix&&v===iz&&x===origin[0]-radius+ix*step&&z===origin[2]-radius+iz*step,'coordinates',i);
    requireRow((lod===0||lod===1)&&hasWater===1&&level===origin[1]&&Math.abs(y-level)<=radius,'height',i);
    requireRow(ny>0&&Math.abs(nx*nx+ny*ny+nz*nz-1)<.001&&[1,2].includes(environment),'surface normal or environment',i);
    const name=/^abstract\/terrain_surface\/([a-z]+)\.iff$/.exec(fields[12])?.[1];
    const family=terrainFamilies.indexOf(name);
    requireRow(family>=0,'surface family',i);
    samples.push(y-level);
    materials.push(family);
    fine+=lod;
    if(y<level)wet++;
  }
  requireRow(fine===Number(mark[1])&&wet===Number(mark[2]),'completion totals');
  return {size,step,origin:[...origin],samples,materials,water:0};
}

export function floraSurvey(text,log){
  const lines=rows(text,'x\ty\tz\tyawRadians\tscale\tmodel',625);
  const records=log.trim().split(/\r?\n/).filter(line=>line.startsWith('ofen-flora-v1 '));
  const mark=/^ofen-flora-v1 status=complete world=(\d{1,4}) inside=(\d{1,3}) written=(\d{1,3}) scan_ms=\d{1,6}\.\d{4} source=WOL_TangibleFlora$/.exec(records[0]);
  requireRow(records.length===1&&mark&&Number(mark[1])>=lines.length&&Number(mark[1])<=4096&&
    Number(mark[2])===lines.length&&Number(mark[3])===lines.length,'flora completion');
  const roots=new Set();
  return lines.map((line,n)=>{
    const i=n+2, parts=line.split('\t');
    requireRow(parts.length===6,'flora point',i);
    const [x,y,z,yaw,scale]=parts.slice(0,5).map(v=>number(v,i));
    const kind=/^appearance\/lod\/([a-z0-9_]+)\.lod$/.exec(parts[5])?.[1];
    requireRow(surveyModel(kind),'flora model',i);
    requireRow(Math.max(Math.abs(x-origin[0]),Math.abs(z-origin[2]))<=radius&&Math.abs(y-origin[1])<=radius
      &&Math.abs(yaw)<Math.PI+.00001&&scale>0&&scale<100,'flora transform',i);
    const key=x+','+z;
    requireRow(!roots.has(key),'duplicate flora root',i);
    roots.add(key);
    return {x:x-origin[0],y:y-origin[1],z:z-origin[2],yaw,scale,kind};
  });
}
async function read(directory,file,max){
  const handle=await open(join(directory,file),'r');
  try{
    const info=await handle.stat();
    requireRow(info.isFile()&&info.size<=max,file);
    const bytes=await handle.readFile();
    requireRow(bytes.length===info.size&&bytes.at(-1)===10,'partial '+file);
    return bytes.toString('utf8');
  }finally{ await handle.close(); }
}

async function present(directory,file){
  try{ await lstat(join(directory,file)); return true; }
  catch(e){ if(e.code==='ENOENT')return false; throw e; }
}
export async function loadSurvey(directory,{edition='historical'}={}){
  for(const part of ['rori-terrain.tsv.partial','rori-flora.tsv.partial']){
    requireRow(!await present(directory,part),'unfinished capture');
  }
  const log=await read(directory,'rori-terrain.log',65536);
  const terrain=terrainSurvey(await read(directory,'rori-terrain.tsv',6*1024*1024),log,await present(directory,'rori-layers.tsv'));
  const placements=[];
  if(log.includes('ofen-flora-v1')){
    placements.push(...floraSurvey(await read(directory,'rori-flora.tsv',256*1024),log));
  }else{
    // Accept only explicit terrain-only directories, with no unmatched roster.
    requireRow(!await present(directory,'rori-flora.tsv'),'unexpected flora file');
  }
  const capture={terrain,placements};
  const layers=await loadLayers(directory,capture,{edition});
  const radial=await loadRadial(directory,capture,{edition});
  if(layers)capture.layers=layers;
  if(radial)capture.radial=radial;
  const horizon=await loadHorizon(directory,capture);
  if(horizon)capture.horizon=horizon;
  requireRow(log===await read(directory,'rori-terrain.log',65536),'capture changed');
  return capture;
}

// Operator only. readEditionCapture authenticates record.sha before and after
// this reader. The OB44 stream is linked to its own edition, layer and frame.
// No filename, scale, appearance name or placement comes from a player.
import {createHash} from 'node:crypto';
import {lstat,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chunks} from './iff.js';
import {nativeRecord} from './rori-records.js';
import {emitter,flockData} from './dragonfly.js';
import {meshParts} from './assets.js';

const approved=new WeakMap();
const origin=[6328,75,6422];
const modes={historical:{slots:809,range:64},hd:{slots:8100,range:192}};
const mesh='appearance/mesh/frst_fltg_lillypad1.msh';
const brushNames=new Set([
  'fern_giantfern','frst_fltg_lillypad_a1','frst_fltg_lillypad_cluster',
  'frst_fltg_lillypad_cluster_sm','ptch_endr_frst_cluster_a1',
  'ptch_groundleafs_lg','ptch_groundleafs_sm','swmp_shor_cattail_cluster',
  'swmp_shor_cattail_lg','swmp_shor_cattail_med','swmp_shor_cattail_sm'
].map(k=>'appearance/lod/'+k+'.lod'));
const excluded=new Set(['pt_buzzing_insects_small','pt_buzzing_insects_large',
  'pt_flocking_dragonfly_01','pt_flocking_dragonfly_02',
  'pt_flocking_dragonfly_03','pt_waterbugs'].map(k=>'appearance/'+k+'.prt'));
function check(ok,key){
  if(!ok)throw Error('Invalid Rori brush '+key);
}
const digest=x=>createHash('sha256').update(x).digest('hex');
const dot=(u,v)=>u[0]*v[0]+u[1]*v[1]+u[2]*v[2];
function text(buf){
  const end=buf.indexOf(0);
  check(end>0&&!buf.subarray(end).some(Boolean)&&
    !buf.subarray(0,end).some(b=>b<32||b>126),'ASCII');
  return buf.toString('ascii',0,end).toLowerCase().replaceAll('\\','/');
}
// Manual survey only. A complete stream requires a held player, a prior
// normal .alter and one final registered-root count from the OB44 frame.
// Terrain eligibility and materialized nodes measure different populations.
// Preserve any gap between mapPlants and live instead of adding fake rows.
function readObserver(bytes,frame,slots,count,x,z){
  const lines=bytes.toString('utf8').split(/\r?\n/);
  check(lines.pop()===''&&lines.length>=3&&lines.length<=258,'state length');
  const names='state frame alter updates actor origin slots inside fine coarseOrAbsent mapAllowed mapPlants cachedAllowed live registered unresolvedFine absentLive'.split(' ');
  function parse(line){
    const parts=line.split(' ');
    check(parts.shift()==='ofen-brush-state-v1'&&parts.length===names.length,'state format');
    const fields={};
    for(const [i,k]of names.entries()){
      const prefix=k+'=';
      check(parts[i].startsWith(prefix),'state field');
      const v=parts[i].slice(prefix.length);
      if(k==='actor'||k==='origin'){
        const coords=v.split(',');
        check(coords.length===(k==='actor'?3:2)&&coords.every(v=>/^-?\d{1,6}\.\d{8}$/.test(v)),'state coordinates');
        fields[k]=coords.map(Number);
      }else if(k==='state'){
        check(/^(?:ready|armed|sample|empty|remove-signal|off-site|unsettled)$/.test(v),'state label');
        fields[k]=v;
      }else{
        check(/^(?:0|[1-9]\d{0,9})$/.test(v)&&Number(v)<=4294967295,'state number');
        fields[k]=Number(v);
      }
    }
    const r=fields;
    check(r.inside<=r.slots&&r.fine+r.coarseOrAbsent===r.inside&&
      r.registered<=r.live&&r.live<=r.inside&&r.cachedAllowed<=r.inside&&
      r.mapPlants<=r.fine&&r.mapAllowed<=r.fine&&r.unresolvedFine<=r.fine&&
      r.absentLive<=r.mapPlants,'state counts');
    return r;
  }
  const states=lines.map(parse);
  const [ready,armed,sample]=states.slice(-3);
  check(ready.state==='ready'&&armed.state==='armed'&&sample.state==='sample'&&
    states.slice(0,-2).every(r=>r.state!=='sample'&&r.state!=='armed'),'manual sequence');
  check(ready.frame<=armed.frame&&armed.frame<=frame&&sample.frame===frame&&
    ready.updates<=armed.updates&&armed.updates<=sample.updates,'state frame');
  for(const r of [ready,armed,sample]){
    const [ax,ay,az]=r.actor;
    check(r.updates>0&&r.alter<=r.frame&&r.frame-r.alter<=1&&
      r.slots===slots&&r.live>0&&r.registered===r.live,'state settled');
    check(ax===r.origin[0]&&az===r.origin[1]&&Math.abs(ax-x)<1e-7&&Math.abs(az-z)<1e-7&&
      Math.abs(ax-origin[0])<=.5&&Math.abs(az-origin[2])<=.5&&Math.abs(ay-origin[1])<16,'state actor');
  }
  check(sample.live===count,'state coverage');
  return sample.actor[1];
}
function readRows(buf,log,state,edition,capture){
  // The native recorder accepts two stable HD grids. Either needs its own
  // sealed manifest. The effective machine preference can override the config.
  const {slots,range}=edition==='hd'&&buf.length>=32&&buf.readUInt32LE(12)===2244?
    {slots:2244,range:96}:modes[edition];
  const u=i=>buf.readUInt32LE(i),f=i=>buf.readFloatLE(i);
  check(buf.length>=32&&u(0)===0x3434424f&&u(4)===1,'header');
  const frame=u(8),count=u(16),ox=f(24),oz=f(28);
  check(frame>0&&frame===capture?.radial?.frame&&frame===capture?.horizon?.frame&&
    !!capture.radial.hd===(edition==='hd')&&
    capture.terrain?.origin?.join(',')===origin.join(','),'frame');
  check(u(12)===slots&&count>0&&count<=slots&&u(20)===0&&buf.length===32+192*count,'layout');
  const base=capture.radial.layers?.[0]?.origin;
  check(base?.length===3&&base.every(Number.isFinite)&&base[0]===ox&&base[2]===oz&&
    base[1]===0,'origin');
  const anchorY=readObserver(state,frame,slots,count,ox,oz);
  const reference=[ox-origin[0],anchorY-origin[1],oz-origin[2]];
  const ok='ofen-brush-v1 status=complete frame='+frame+' slots='+slots+' count='+count;
  check(log===ok+'\n'||log===ok+'\r\n','completion');
  const rows=decodePoses(buf,slots,range,ox,oz,anchorY,false);
  return {frame,count,range,slots,rows,reference};
}

function decodePoses(buf,slots,range,ox,oz,anchorY,marsh) {
  const u=i=>buf.readUInt32LE(i),f=i=>buf.readFloatLE(i);
  let lastSlot=-1;
  const roots=new Set(),rows=[];
  for(let at=32;at<buf.length;at+=192){
    const slot=u(at);
    check(slot<slots&&slot>lastSlot,'slot');
    lastSlot=slot;
    const values=Array.from({length:20},(_,i)=>f(at+4+4*i));
    check(values.every(Number.isFinite)&&!values.slice(15).some(Boolean),'record');
    const [x,y,z]=values,axis=values.slice(3,6),up=values.slice(6,9),right=values.slice(9,12);
    const [sx,sy,sz]=values.slice(12);
    const key=x+','+z;
    check(!roots.has(key)&&Math.hypot(x-ox,z-oz)<=range+.001&&Math.abs(y-75)<192,'root');
    roots.add(key);
    check(sx>0&&sx<=16&&Math.abs(sx-sy)<.0001&&Math.abs(sx-sz)<.0001,'scale');
    const cross=[right[1]*up[2]-right[2]*up[1],right[2]*up[0]-right[0]*up[2],
      right[0]*up[1]-right[1]*up[0]];
    check([right,up,axis].every(v=>Math.abs(dot(v,v)-1)<.001)&&
      [dot(right,up),dot(up,axis),dot(axis,right)].every(v=>Math.abs(v)<.001)&&
      dot(cross,axis)>.999,'frame axes');
    const path=text(buf.subarray(at+84,at+192));
    check(buf.toString('ascii',at+84,at+84+path.length)===path,'normalized path');
    if(marsh)check(marshModels.has(path)&&marshCell(slot,x,z),'understory species or cell');
    else check(path===mesh||brushNames.has(path)||excluded.has(path),'appearance');
    const depth=Math.hypot(x-ox,y-anchorY,z-oz);
    const t=Math.max(0,Math.min(1,(range-depth)/(.375*range)));
    rows.push({path,slot,x:x-origin[0],y:y-origin[1],z:z-origin[2],right,up,forward:axis,
      scale:sx,depth,alpha:Math.trunc(255*t*t*(3-2*t))/255});
  }
  return rows;
}

const marshModels=new Set([
  'swmp_shor_cattail_cluster','swmp_shor_cattail_lg','swmp_shor_cattail_med',
  'swmp_shor_cattail_sm','fern_giantfern','fern_groundfern','fern_medfern_blue'
].map(k=>'appearance/lod/'+k+'.lod'));

// Verify cell provenance only. Never generate an unobserved root from the grid.
function marshCell(slot,x,z) {
  const a=Math.floor(x/3.7),b=Math.floor(z/3.7);
  if(slot!==(a%27)*27+b%27)return false;
  const seed=0x047d13b2^Math.imul(a,0x9e3779b1)^Math.imul(b,0x85ebca77);
  function coordinate(cell,id){
    id^=id>>>16;id=Math.imul(id,0x7feb352d);
    id^=id>>>15;id=Math.imul(id,0x846ca68b);id^=id>>>16;
    return cell*3.7+.9+1.9*((id&65535)/65535);
  }
  // A 32-bit multiply and two adds near 6,400 m incur rounding at each step.
  return Math.abs(x-coordinate(a,seed))<.002&&Math.abs(z-coordinate(b,seed^0xa1e731cd))<.002;
}

async function additionalRoots(folder,edition,record,input,base){
  const files=['rori-marsh.bin','rori-marsh.log'];
  async function exists(file){
    try{await lstat(join(folder,file));return true;}
    catch(e){if(e.code!=='ENOENT')throw e;return false;}
  }
  check(!await exists(files[1]+'.partial'),'unfinished understory');
  const listed=record.filter(line=>line.includes('  rori-marsh.'));
  check(!await exists(files[0]+'.partial'),'unfinished understory');
  if(!listed.length){
    check(!await exists(files[0])&&!await exists(files[1]),'unsealed understory');
    return;
  }
  check(process.env.SWG_RORI_MARSH==='1'&&edition==='hd'&&base.range===96&&base.slots===2244&&listed.length===2,'understory profile');
  const bin=await input(files[0],32+729*192),log=await input(files[1],160);
  for(const [i,body] of [bin,log].entries())check(listed.includes(digest(body)+'  '+files[i]),'understory digest');
  const u=i=>bin.readUInt32LE(i);
  check(bin.length>=32&&u(0)===0x34344d4f&&u(4)===1&&u(8)===base.frame&&
    u(12)===729&&u(20)===0x047d13b2,'understory header');
  const count=u(16),ox=bin.readFloatLE(24),oz=bin.readFloatLE(28);
  check(count>0&&count<=729&&bin.length===32+192*count&&ox-origin[0]===base.reference[0]&&
    oz-origin[2]===base.reference[2],'understory join');
  const ok='ofen-marsh-v1 status=complete frame='+base.frame+' slots=729 count='+count;
  check(log.toString('utf8')===ok+'\n'||log.toString('utf8')===ok+'\r\n','understory completion');
  const rows=decodePoses(bin,729,48,ox,oz,base.reference[1]+origin[1],true);
  check(!await exists(files[0]+'.partial'),'unfinished understory');
  return {frame:base.frame,slots:729,range:48,count,rows};
}

// The enclosing edition loader owns the pinned hash of the manifest. Validate
// the three exact byte streams used here too, rather than trusting a prior read.
export async function readBrushProof(folder,edition,capture){
  check(Object.hasOwn(modes,edition),'edition');
  async function input(name,limit){
    const file=join(folder,name),meta=await lstat(file);
    check(meta.isFile()&&meta.size>0&&meta.size<=limit,name);
    const data=await readFile(file);
    check(data.length===meta.size,name);
    return data;
  }
  const evidence=await input('record.sha',4096);
  const record=evidence.toString('utf8').trimEnd().split('\n');
  const bin=await input('rori-brush.bin',32+192*modes[edition].slots);
  const log=await input('rori-brush.log',160);
  const state=await input('rori-brush-state.log',131072);
  for(const [file,data] of [['rori-brush.bin',bin],['rori-brush.log',log],['rori-brush-state.log',state]]){
    const entries=record.filter(x=>x.endsWith('  '+file));
    check(entries.length===1&&entries[0]===digest(data)+'  '+file,'digest');
  }
  const rows=readRows(bin,log.toString('utf8'),state,edition,capture);
  rows.marsh=await additionalRoots(folder,edition,record,input,rows);
  const flightSurvey=digest(evidence);
  if(rows.marsh){
    const run=nativeRecord(edition,flightSurvey);
    check(run?.marshRoots===rows.marsh.count && run.marshSlots===rows.marsh.slots &&
      run.frame===rows.frame && run.roots===rows.count && run.slots===rows.slots &&
      record.includes(run.marshHash+'  rori-marsh.bin') &&
      record.includes(run.marshLogHash+'  rori-marsh.log'),'understory authority');
  }
  const token=Object.freeze({edition,frame:rows.frame,count:rows.count});
  approved.set(token,{...rows,flightSurvey});
  return token;
}

function profile(assets,path){
  const single=path===mesh;
  const file=assets.file(path);
  check(file&&file.length<=65536&&file.toString('ascii',8,12)===(single?'MESH':'DTLA'),'asset');
  let center,radius,pivot=false;
  const levels=[],children=new Map();
  chunks(file,(tag,b,p,form)=>{
    if(form)return;
    if(tag==='SPHR'&&p.includes('EXSP')&&!p.includes('CPST')&&!center){
      center=[0,4,8].map(i=>b.readFloatLE(i));radius=b.readFloatLE(12);
    }
    if(single)return;
    if(tag==='PIVT'&&p.length===2)pivot=Boolean(b.readUInt8(0));
    if(tag==='INFO'&&p.length===2){
      check(!levels.length&&b.length>0&&b.length%12===0&&b.length<=48,'ranges');
      for(let n=0;n<b.length;n+=12)
        levels.push({id:b.readInt32LE(n),near:b.readFloatLE(n+4),far:b.readFloatLE(n+8)});
    }
    if(tag==='CHLD'&&p.length===3&&p[2]==='DATA'){
      const id=b.readInt32LE(0);
      check(!children.has(id),'duplicate LOD');
      children.set(id,'appearance/'+text(b.subarray(4)));
    }
  });
  // Single native mesh, with visibility managed entirely by the manager's fade.
  if(single){children.set(0,mesh);levels.push({id:0,near:0,far:1000});}
  check(center?.every(Number.isFinite)&&radius>0&&radius<64&&children.size===levels.length&&levels.length,'extent');
  const stem=path.slice('appearance/lod/'.length,-4);
  levels.sort((a,b)=>a.far-b.far);
  const result=levels.map(({id,near,far},i)=>{
    const member=children.get(id);
    const index=i===1&&stem==='frst_fltg_lillypad_a1'?2:i;
    check(near===(i?levels[i-1].far:0)&&near<far&&far<=100000&&
      member===(single?mesh:'appearance/mesh/'+stem+'_l'+index+'.msh'),'level');
    const payload=assets.file(member);
    check(payload?.toString('ascii',8,12)==='MESH','geometry');
    const parts=meshParts(payload,key=>assets.sourceInfo(key));
    check(parts.length&&parts.every(p=>p.texture),'materials');
    const model=assets.registerFixture(member);
    check(model&&assets.sourceFor(model)==='fixture:'+member,'registration');
    return {near,far,model};
  });
  // Only the direct MeshAppearance implements manager alpha. A DTLA root
  // inherits the empty Appearance::setAlpha, regardless of selected child.
  const lensReed=assets.edition==='hd' && /^appearance\/lod\/swmp_shor_cattail_(?:cluster|lg|med|sm)\.lod$/.test(path);
  return {center,radius,pivot,levels:result,consumesAlpha:single,...(lensReed&&{lensReed:true})};
}

export function compileBrush(assets,proof,flightReceipt){
  if(proof==null)return;
  const data=approved.get(proof);
  check(data&&assets.edition===proof.edition,'proof');
  const {frame,count,range,slots,rows}=data;
  const profiles=new Map(),items=[],skipped=[];
  // Preserve the original proof axes. Only the optional HD presentation
  // of the four authored bank clumps may rotate at render time.
  const vary=assets.edition==='hd' && process.env.SWG_HD_REED_YAW==='1';
  const reed=path=>vary && /^appearance\/lod\/swmp_shor_cattail_(?:cluster|lg|med|sm)\.lod$/.test(path);
  const flock=flightReceipt && flightReceipt===data.flightSurvey && rows.some(item=>item.path===emitter)
    ? flockData(assets,flightReceipt) : undefined;
  for(const {path,slot,...pose} of rows){
    if(flock&&path===emitter){
      flock.anchors.push({slot,...pose,right:[...pose.right],up:[...pose.up],forward:[...pose.forward]});
      continue;
    }
    if(excluded.has(path)){skipped.push(slot);continue;}
    if(!profiles.has(path))profiles.set(path,profile(assets,path));
    items.push({name:'brush-'+slot,...pose,...(reed(path)&&{varyReed:true}),right:[...pose.right],up:[...pose.up],
      forward:[...pose.forward],...profiles.get(path)});
  }
  check(items.length>0&&items.length+skipped.length+(flock?.anchors.length||0)===count,'coverage');
  const result={frame,count,range,slots,reference:[...data.reference],items,skipped,...(flock&&{flock})};
  if(data.marsh){
    check(assets.edition==='hd' && process.env.SWG_RORI_MARSH==='1','understory disabled');
    const extra=[];
    for(const {path,slot,...pose} of data.marsh.rows){
      if(!profiles.has(path))profiles.set(path,profile(assets,path));
      extra.push({name:'marsh-'+slot,...pose,...(reed(path)&&{varyReed:true}),right:[...pose.right],up:[...pose.up],
        forward:[...pose.forward],...profiles.get(path)});
    }
    result.marsh={frame,range:data.marsh.range,slots:data.marsh.slots,count:extra.length,items:extra};
  }
  return result;
}

// A local, allowlisted plant model. This does not admit recordings, paths
// from the peer, or private survey manifests.
export function exhibitBrushProfile(assets,stem) {
  const path=stem==='frst_fltg_lillypad1'?mesh:'appearance/lod/'+stem+'.lod';
  check(assets.edition==='hd' && (path===mesh||brushNames.has(path)),'preview');
  const reed=process.env.SWG_HD_REED_YAW==='1' && /^swmp_shor_cattail_(?:cluster|lg|med|sm)$/.test(stem);
  return {...profile(assets,path),...(reed&&{varyReed:true})};
}

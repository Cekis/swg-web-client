// Operator comparison only. This is not part of the terrain or a stock world
// snapshot. The gateway passes a private closed-run directory at startup.
// No path, edition or pose comes from an HTTP request.
import {createHash} from 'node:crypto';
import {lstat,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chunks} from './iff.js';
import {nativeRecord} from './rori-records.js';
import {meshParts} from './assets.js';
import {surveyModel,treeModel} from './tree-model.js';

const sealed=new WeakMap();
const origin=Object.freeze([6328,75,6422]);
function check(ok,label){if(!ok)throw Error('Invalid Rori fixture '+label);}
function relative(v){return v.map((x,i)=>+(x-origin[i]).toFixed(6));}
function vector(s){return s.split(',').map(Number);}
const hash=b=>createHash('sha256').update(b).digest('hex');
async function verified(dir,path,digest){
  const file=join(dir,path),st=await lstat(file);
  check(st.isFile()&&st.size>0&&st.size<=1024*1024,'file');
  const raw=await readFile(file);
  check(hash(raw)===digest,'receipt');
  return raw.toString('utf8').replaceAll('\r','');
}

// Absence is the default. Treat explicit unverified evidence as an error,
// never as a request for the other edition or a generated substitute.
export async function readFixtureProof(directory,edition='historical'){
  if(!directory)return;
  const index=join(directory,'study','record.sha');
  const manifest=await lstat(index);
  check(manifest.isFile()&&manifest.size>0&&manifest.size<=4096,'index');
  const gate=nativeRecord(edition,hash(await readFile(index)));
  check(gate,'edition or run');
  const paths=['rori-fixtures.log','rori-camera.tsv','remaster_gfx.cfg','lab-trees.tsv',
    'rori-flora-proof.tsv','rori-brush-state.log'];
  const [placements,cameras,cfg,resources,flora,states]=await Promise.all(
    paths.map((p,i)=>verified(directory,'logs/'+p,gate.hashes[i])));
  check(/^squarePixelWorldCamera=1$/m.test(cfg)&&
    Number(/^cameraFieldOfView=(.+)$/m.exec(cfg)?.[1])===gate.configured,'projection');
  // The saved machine option can supersede the config. Read the lens
  // recorded when the same terrain, vegetation and pilot were sampled.
  const first=flora.split('\n')[0].split('\t');
  const horizontal=Math.round(Number(first[8])*1800/Math.PI)/10;
  const sample=states.trimEnd().split('\n').at(-1);
  check(first[0]==='begin'&&Number(first[1])===gate.frame && horizontal===75 &&
    sample.startsWith('ofen-brush-state-v1 state=sample frame='+gate.frame+' '),'instrumented lens');
  const cameraRows=new Set(cameras.split('\n'));
  const views=[];
  const labels={canopy:'Canopy',bank:'Bank',house:'House',marsh:'Marsh',wood:'Grove',river:'River'};
  for(const [key,label] of Object.entries(labels)){
    const receipt=await verified(directory,key+'.receipt',gate.receipts[key]);
    const [,observer,brush,row,cycle,objects]=receipt.split('\n');
    check(observer===sample&&brush==='ofen-brush-v1 status=complete frame='+gate.frame+
      ' slots='+gate.slots+' count='+gate.roots && cameraRows.has(row)&&
      cycle?.startsWith('cycle=35 weather=0 transition=0 ')&&
      objects==='attached='+gate.count+' total=74','camera and scene');
    const [view,tick,...vf]=row.split('\t').map(Number);
    const forward=vf.slice(3),position=relative(vf.slice(0,3));
    check(view===3&&tick>0&&vf.length===6&&vf.every(Number.isFinite)&&
      Math.abs(Math.hypot(...forward)-1)<1e-5,'camera');
    views.push({label,position,forward,horizontal});
  }
  const camera=views.find(v=>v.label==='House');
  const up=new Map([...placements.matchAll(/^footing (\S+) fit=[23] residual=\S+ up=(\S+)/gm)].map(m=>[m[1],vector(m[2])]));
  const items=[],unique=new Set(),archives=new Map();
  for(const line of resources.split('\n')){
    const [path,length,source]=line.split('\t');
    if(!/^appearance\/(?:lod|mesh)\//.test(path))continue;
    archives.set(path,{length:+length,archive:source.split('[')[0]});
  }
  for(const m of placements.matchAll(/^placed (\S+) xyz=(\S+) yaw=(\S+) .*? children=(\d+) lights=(\d+) path=(\S+)$/gm)){
    const [,name,coords,angle,children,lights,path]=m;
    const [x,y,z]=relative(vector(coords)),yaw=+angle*Math.PI/180;
    const normal=up.get(name)||[0,1,0];
    check(!unique.has(name)&&[x,y,z,yaw,...normal].every(Number.isFinite)&&Math.hypot(x,z)<=192&&
      normal[1]>.5&&Math.abs(Math.hypot(...normal)-1)<.0001,'pose');
    unique.add(name);
    items.push({name,x,y,z,yaw,up:normal,path,children:+children,lights:+lights});
  }
  check(items.length===gate.count&&placements.includes('attached='+gate.count+' total=74\ncleared')&&
    unique.has('upper-house'),'roster');
  const proof=Object.freeze({edition,count:gate.count,record:gate.record});
  sealed.set(proof,{items,archives,camera,views});
  return proof;
}
function zeroString(b,start=0){
  check(b.indexOf(0,start)===b.length-1,'member');
  return b.toString('latin1',start,b.length-1).replaceAll('\\','/').toLowerCase();
}

// Read only the exact native appearance namespaces admitted by signed-off
// placement evidence. Do not permit a substitute L0 for a missing remote LOD.
function appearance(a,path,archives){
  const match=/^appearance\/(?:lod\/)?([a-z0-9_]+)\.(apt|lod)$/.exec(path);
  check(match,'type');
  const [,stem,ext]=match,source='appearance/lod/'+stem+'.lod';
  if(ext==='apt'){
    const apt=a.file(path);
    check(apt&&apt.length<1024,'appearance');
    let confirmed=false;
    chunks(apt,(t,b,p,f)=>{
      if(!f&&t==='NAME'){
        check(!confirmed&&p.join('/')==='APT /0000'&&zeroString(b)===source,'appearance link');
        confirmed=true;
      }
    });
    check(confirmed,'appearance reference');
  }
  const native=archives.get(source),winner=a.sourceInfo(source);
  check(native&&winner&&winner.length===native.length&&winner.archive===native.archive,'LOD source');
  const file=a.file(source);
  check(file&&file.length===winner.length&&file.length<=65536&&file.toString('ascii',8,12)==='DTLA','LOD');
  let center,radius,pivot=false;
  const levels=[],paths=new Map();
  chunks(file,(tag,b,p,form)=>{
    if(form)return;
    if(tag==='SPHR'&&p.includes('EXSP')&&!p.includes('CPST')&&!center){
      center=[0,4,8].map(i=>b.readFloatLE(i));radius=b.readFloatLE(12);
    }
    if(tag==='PIVT'&&p.length===2)pivot=Boolean(b.readUInt8(0));
    if(tag==='INFO'&&p.length===2){
      check(!levels.length&&b.length>0&&b.length%12===0&&b.length<=120,'levels');
      for(let n=0;n<b.length;n+=12)
        levels.push({id:b.readInt32LE(n),near:b.readFloatLE(n+4),far:b.readFloatLE(n+8)});
    }
    if(tag==='CHLD'&&p.length===3&&p[2]==='DATA'){
      const id=b.readInt32LE(0);
      check(!paths.has(id),'duplicate level');
      paths.set(id,'appearance/'+zeroString(b,4));
    }
  });
  check(center?.every(Number.isFinite)&&radius>0&&radius<128&&paths.size===levels.length&&levels.length,'extent');
  levels.sort((a,b)=>a.far-b.far);
  const modelRows=levels.map(({id,near,far},i)=>{
    const member=paths.get(id);
    check(near>=0&&near<far&&far<=100000&&(i?levels[i-1].far<far:near===0)&&
      member==='appearance/mesh/'+stem+'_l'+i+'.msh','range');
    const read=archives.get(member),entry=a.sourceInfo(member);
    check(entry&&(!read||(read.length===entry.length&&read.archive===entry.archive)),'mesh source');
    const payload=a.file(member);
    check(payload?.toString('ascii',8,12)==='MESH','mesh');
    // Exercise the same indexed-triangle reader as the gateway. Do not
    // invoke worker resources or expose archive bytes here.
    const parts=meshParts(payload,shader=>a.sourceInfo(shader));
    check(parts.length&&parts.every(p=>p.texture),'subsets');
    return {near,far,member};
  });
  // Use the existing tree namespace only for true registered tree species.
  if(surveyModel(stem)){
    const spec=treeModel(a,stem);
    check(spec&&spec.levels.length===levels.length,'tree');
    return spec;
  }
  return {center,radius,pivot,levels:modelRows.map(({near,far,member})=>({near,far,model:a.registerFixture?.(member) ?? a.register(member)}))};
}

// Call only when constructing the requested comparison survey. One proof
// belongs to one edition. No file paths are serialized to the browser.
export function fixturesFor(proofs,edition,capture){
  const proof=proofs?.[edition];
  return sealed.has(proof) && proof.edition===edition && capture?.edition===edition &&
    proof.record===capture.record ? proof : undefined;
}

export async function loadFixtures(options={},report=console.warn){
  const proofs={};
  for(const edition of ['historical','hd']){
    const directory=options[edition];
    if(!directory)continue;
    try{proofs[edition]=await readFixtureProof(directory,edition);}
    catch(error){report('Rori comparison disabled for '+edition+' ('+(error.code||error.message)+')');}
  }
  return Object.freeze(proofs);
}

// The native lab opens just the two CHLD entries. The CDF also has a
// looping sound event. A visual comparison must never start that event.
const oreAppearance='appearance/ins_all_min_s02_u1.apt';
const piston='appearance/ins_all_min_s02_u1_piston.apt';
const oreData='clientdata/installation/client_shared_mining_ore_harvester_style_2.cdf';

export function oreSprings(bytes){
  check(bytes?.length===303 &&
    hash(bytes)==='8fb902766dcbdde9c0eb7f92176c298fea68f97e578648812dc7b6f9f5c8ccc3','ore definition');
  return [24,141].map(start=>{
    const end=start+8+piston.length+1;
    check(bytes.toString('ascii',start,start+4)==='CHLD' &&
      zeroString(bytes.subarray(start+8,end))===piston,'ore child');
    const v=Array.from({length:17},(_,i)=>bytes.readFloatLE(end+i*4));
    // Both slide only on the vertical axis. Their yaw cannot rotate that axis.
    check(v.every(Number.isFinite)&&v[4]===0&&v[5]===0&&v[13]===0&&v[15]===0&&v[16]>0,'ore spring');
    return {offset:v.slice(0,3),yaw:v[3]*Math.PI/180,stroke:v[14],rate:v[16]*8};
  });
}

// Explicit comparison with the 2.9 mesh set. Placement and the old read
// record remain the Gummarsh proof. Seven members moved intact. House
// L3 is new geometry, so the resulting fixture is a cross-version replay.
const v29Meshes=[
  ['nboo_decd_cambylictustree_l0',1,154494,2,154494,
    'ec1b42d401de4f546e11a95ab56f0b069c055bd3a9c49aa68bd4277cf005f3b1'],
  ['nboo_decd_cambylictustree_l3',1,11030,2,11030,
    '4f48a112135403975e938d296a412a472e15bf89e711354314c9f11da7197d37'],
  ['ply_nboo_house_sm_s02_fp1_r0_mesh_l3',2,36929,2,119501,
    'a1b00a0abec0583201891db627b0e5713dc68847c8bfdbbfd54c2077b17b4394'],
  ['swmp_shor_cattail_cluster_l0',2,35235,3,35235,
    '04831a66d8c19938c8bf3a7ce115a86ecd9fa68a2ee18dabdf50ab5ae3c960cf'],
  ['swmp_shor_cattail_lg_l0',2,12099,3,12099,
    '50c8bde5310c92d915c157ed50f3d0a70b7a26c4844c90013c9b92f96c3efb69'],
  ['swmp_shor_cattail_med_l0',2,4995,3,4995,
    '0a45f9bf5464da0fef959bf8eaadc7e66d7952494e3424d6f3207e7fc7365325'],
  ['swmp_shor_cattail_sm_l0',2,4851,3,4851,
    '5b8e5e0cf313ef4cc190836bbc5321730dc63c155736fb40c57811babb08d1cf'],
  ['swmp_shor_cattail_sm_l1',2,1485,3,1485,
    '16b9ff297cf17e8d44662e4be7a0db5ad6a1b54736b88c84826b86bb070a73dd'],
];
function comparisonReads(assets,proof,archives){
  if(proof.edition!=='hd'||process.env.SWG_RORI_V29_FIXTURES!=='1')return archives;
  check(proof.record==='6843c70c45242f19e30c43a67f7f8ef95640e313cc011864b1956113de062b3e','2.9 survey');
  const tree=n=>'akilleez_hd_wave2_geom_0'+n+'.tre';
  const expected=new Map(archives);
  for(const [stem,first,recorded,last,length,digest] of v29Meshes){
    const key='appearance/mesh/'+stem+'.msh';
    const old=archives.get(key),current=assets.sourceInfo(key);
    check(old?.archive===tree(first)&&old.length===recorded&&
      current?.archive===tree(last)&&current.length===length,'2.9 source');
    const bytes=assets.file(key);
    check(bytes?.length===length&&hash(bytes)===digest,'2.9 content');
    expected.set(key,{archive:tree(last),length});
  }
  return expected;
}

export function compileFixtures(assets,proof){
  if(proof==null)return;
  const verified=sealed.get(proof);
  check(verified&&proof.edition===assets.edition,'proof');
  const archives=comparisonReads(assets,proof,verified.archives);
  const seen=new Map(),items=[],skipped=[],attachments=[];
  let springs;
  for(const {path,...pose} of verified.items){
    // Particle dynamics and an unsupported non-LOD cloth have no faithful
    // static equivalent. No geometry or client lights are synthesized.
    if(path.endsWith('.prt')||path==='appearance/eqp_comp_synthetic_cloth.apt'){
      skipped.push(pose.name);
      continue;
    }
    if(!seen.has(path))seen.set(path,appearance(assets,path,archives));
    items.push({...pose,up:[...pose.up],...seen.get(path)});
    if(path===oreAppearance&&pose.children===2){
      check(pose.up[1]===1&&pose.lights===0,'ore pivot');
      springs ??= oreSprings(assets.file(oreData));
      if(!seen.has(piston))seen.set(piston,appearance(assets,piston,archives));
      const sin=Math.sin(pose.yaw),cos=Math.cos(pose.yaw);
      for(const [i,{offset,yaw,stroke,rate}] of springs.entries()){
        const [x,y,z]=offset;
        attachments.push({name:pose.name+'-'+i,x:pose.x+x*cos+z*sin,y:pose.y+y,
          z:pose.z-x*sin+z*cos,yaw:pose.yaw+yaw,up:[0,1,0],
          spring:{stroke,rate},...seen.get(piston)});
      }
    }
  }
  check(items.length===proof.count-5,'static coverage');
  return {origin:[...origin],items,attachments,camera:structuredClone(verified.camera),views:structuredClone(verified.views),skipped};
}

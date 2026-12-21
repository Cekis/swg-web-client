import {open,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {chunks} from './iff.js';

const size=193,count=size*size;
const check=(ok,what)=>{if(!ok)throw Error('Invalid Rori layer '+what)};
const header='ix iz sx sz span pole flags stitch repeat4096 rgb normal family'.replaceAll(' ','\t');
async function present(file){
  try{return await lstat(file);}catch(e){if(e.code!=='ENOENT')throw e;}
}
async function text(path,max){
  const stat=await present(path);
  check(stat?.isFile()&&stat.size<=max,'file');
  const file=await open(path,'r');
  try{
    const bytes=await file.readFile();
    check(bytes.length===stat.size&&bytes.at(-1)===10,'length');
    return bytes.toString('utf8');
  }finally{await file.close()}
}
const f=Math.fround;
function selectChild(group,byte){
  // ShaderGroup::Family::createShader uses float, lower child wins equality.
  let x=f(f(byte/255)*group.reduce((s,c)=>f(s+f(c.weight)),0));
  for(const child of group){if(x<=f(child.weight))return child; x=f(x-f(child.weight));}
  return group[0];
}
const unpack=t=>{
  check(/^[0-9a-f]{72}$/.test(t),'bad 9-word block');
  return Array.from({length:9},(_,i)=>parseInt(t.slice(8*i,8*i+8),16))
};
const masks=[[3,1,3,0],[5,1,3,270],[5,7,3,180],[3,7,3,90],
 [3,3,2,0],[1,1,2,270],[5,5,2,180],[7,7,2,90],
 [0,0,1,0],[2,2,1,270],[8,8,1,180],[6,6,1,90]];
function selectLayers(words,groups,flags,classic){
  const info=words.map(p=>({id:p&255,priority:p>>8&255,byte:p>>16&255}));
  const keep=!classic&&!!(flags&8),noBlend=!!(flags&2),first=!!(flags&4);
  const coarse=!keep&&!!(flags&16);
  const out=[];
  const add=(at,mask,rotation,zero)=>{
    const p=info[at],group=groups.get(p.id);
    check(group,'unknown family '+p.id);
    const child=selectChild(group,zero?0:p.byte);
    out.push({child,mask,rotation});
  };
  add(4,0,0,first||(!noBlend&&coarse));
  if(noBlend)return out;
  const priorities=new Map();
  for(const i of [0,3,6,1,4,7,2,5,8]){
    const {priority,id}=info[i];
    if(priority>info[4].priority&&!priorities.has(priority))priorities.set(priority,id);
  }
  check(priorities.size<=3,'native 4-layer bound exceeded');
  for(const key of [...priorities.keys()].sort((a,b)=>a-b)){
    const id=priorities.get(key);
    const [,at,mask,rotation]=masks.find(([a,b])=>info[a].id===id&&info[b].id===id);
    add(at,mask,rotation,first||coarse||(!keep&&out.length<priorities.size));
  }
  return out;
}
function parse(line,ix,iz,step){
  const words=line.split('\t');
  check(words.length===12&&words.slice(0,9).every(w=>/^\d+$/.test(w)),'malformed row');
  const [i,j,sx,sz,span,pole,flags,stitch,repeat]=words.slice(0,9).map(Number);
  const x=6136+step*ix,z=6230+step*iz;
  check(ix===i&&iz===j&&x>=sx&&z>=sz&&x<=sx+span&&z<=sz+span,'off-grid');
  check(span>=4&&span<=8192&&(span&(span-1))===0&&sx%span===0&&sz%span===0,'tile size');
  check(flags<128&&stitch<256&&(repeat===4096||repeat===8192),'unrecognized mode');
  const u=(x-sx)/span,v=1-(z-sz)/span;
  check(pole===Math.floor(u*2)+Math.floor((1-v)*2)*3,'pole');
  const rgb=unpack(words[9]),normal=unpack(words[10]),family=unpack(words[11]);
  check(rgb.every(p=>p<=0xffffff)&&normal.every(p=>p<0x40000000)&&family.every(p=>p<=0xffffff),'invalid packed value');
  return {i,j,x,z,sx,sz,span,pole,flags,stitch,repeat,u,v,rgb,normal,family};
}
const rgbBytes=p=>[p>>16&255,p>>8&255,p&255];
const normalVector=p=>[p>>20&1023,p>>10&1023,p&1023].map(c=>(c-512)/511);
function fan(x,y,poles,unpack){
  // x and y follow SW to NE in the generator, not V.
  x=x*2-1;y=y*2-1;
  const ax=Math.abs(x),ay=Math.abs(y),i=x>=0?1:-1,j=y>=0?3:-3;
  const c=unpack(poles[4]),a=unpack(poles[4+(ax>ay?i:j)]),b=unpack(poles[4+i+j]);
  return c.map((v,k)=>(1-Math.max(ax,ay))*v + Math.abs(ax-ay)*a[k]+Math.min(ax,ay)*b[k]);
}
// The survey carries raw pole colors and shader neighborhoods, before the
// optional HD child-preservation and fan-normal changes. Resolve the smallest
// covering tile for each cell. Reject any holes or conflicting observations.
export async function loadLayers(directory,survey,{edition='historical',mipBudget=1024}={}){
  check(edition==='historical'||edition==='hd','edition');
  if(edition==='hd')check(mipBudget===512||mipBudget===1024,'HD budget');
  const file=join(directory,'rori-layers.tsv'),log=join(directory,'rori-terrain.log');
  check(!await present(file+'.partial'),'partial');
  const stamp=await text(log,65536);
  const records=stamp.split(/\r?\n/).filter(s=>s.startsWith('layers-v1 '));
  if(!await present(file)){check(!records.length,'missing');return;}
  const grid=survey?.terrain||survey;
  check(grid?.size===size&&grid.step===2&&grid.origin?.join(',')==='6328,75,6422'&&
        grid.samples?.length===count,'survey');
  check(records.length===1&&records[0]==='layers-v1 status=complete rows=37249 terrain=37249','completion');
  const lines=(await text(file,11*1024*1024)).trimEnd().split(/\r?\n/);
  check(lines.shift()===header&&lines.length===count,'header or rows');
  const colors=Buffer.alloc(count*3),normals=Buffer.alloc(count*3);
  const tiles=new Map();
  for(let i=0;i<count;i++){
    const row=parse(lines[i],i%size,Math.floor(i/size),2);
    check(row.span<=512&&!(row.flags&6),'source controls');
    const {sx,sz,span,u,v,rgb,normal,family,flags}=row;
    const key=[sx,sz,span].join(',');
    const prior=tiles.get(key);
    if(prior)check(prior.family.every((p,k)=>p===family[k]),'tile conflict');
    else tiles.set(key,{sx,sz,span,family,flags});
    const tint=fan(u,1-v,rgb,rgbBytes),n=fan(u,1-v,normal,normalVector);
    const length=Math.hypot(...n);
    check(length>.45&&length<1.01&&n[1]>0,'normal');
    for(let k=0;k<3;k++){
      colors[3*i+k]=Math.round(tint[k]);
      normals[3*i+k]=Math.round(127.5*(1+n[k]/length));
    }
  }
  check(stamp===await text(log,65536)&&!await present(file+'.partial'),'changed');
  const result={tiles,colors:colors.toString('base64'),normals:normals.toString('base64')};
  if(edition==='hd')Object.assign(result,{edition,mipBudget});
  return result;
}

function families(assets){
  const out=new Map();
  chunks(assets.file('terrain/rori.trn'),(tag,b)=>{
    if(tag!=='SFAM')return;
    let i=0;
    const int=()=>{i+=4;return b.readInt32LE(i-4)};
    const float=()=>{i+=4;return b.readFloatLE(i-4)};
    const string=()=>{
      const at=i;i=b.indexOf(0,i)+1;check(i>at,'string');
      return b.toString('latin1',at,i-1);
    };
    const id=int();
    string();string();i+=3; // name, surface, editor swatch
    float();float();
    const n=int(),children=[];
    check(!out.has(id)&&n>0&&n<=64,'family size');
    for(let index=0;index<n;index++){
      const shader=string(),weight=float();
      check(/^[a-z0-9_]+$/i.test(shader)&&weight>0&&Number.isFinite(weight),'child');
      children.push({shader,weight});
    }
    check(i===b.length,'family length');
    out.set(id,children);
  });
  return out;
}

function material(assets,shader,register,allowDiffuseNormal=false){
  let effect,slot;
  const paths={};
  chunks(assets.file('shader/'+shader+'.sht'),(tag,b,parents)=>{
    if(tag==='DATA'&&parents.includes('TXM '))slot=b.toString('latin1',0,4);
    if(tag!=='NAME')return;
    const path=b.toString('latin1',0,b.indexOf(0)).replaceAll('\\','/').toLowerCase();
    if(!parents.includes('TXM ')){effect=path;return;}
    check(slot&&!paths[slot]&&/^texture\/[a-z0-9_]+\.dds$/.test(path),'texture slot');
    paths[slot]=path;slot=null;
  });
  if(allowDiffuseNormal&&effect==='effect/dot3_terrain.eft'){
    return [register(paths.NIAM),register(paths.LMRN),null];
  }
  check(effect==='effect/dot3_terrain_specmap.eft'||effect==='effect/a_simple.eft','effect');
  const base=register(paths.NIAM);
  if(effect==='effect/a_simple.eft')return [base,null,null];
  return [base,register(paths.LMRN),register(paths['0XUA'])];
}

function ramp(assets){
  const b=assets.file('terrain/colorramp/rori_global0.tga');
  check(b&&[10258,10284].includes(b.length)&&b.readUInt16LE(12)===256&&
    b.readUInt16LE(14)===10&&b[16]===32&&b[17]===8,'lighting');
  const data={};
  // The profile's phase uses x = floor(256 * normalized ground clock).
  for(const x of [22,64,118,123,192]){
    data[x]=[0,1,2,3,4,8,9].map(r=>{
      const i=18+4*((9-r)*256+x),k=(r?(b[i+3]-128)/32:1)/255;
      return [b[i+2]*k,b[i+1]*k,b[i]*k];
    });
  }
  return data;
}

const compiled=new WeakMap();
export function compileLayers(assets,layers){
  const hd=layers?.edition==='hd';
  if(!layers||assets?.edition!==(hd?'hd':'historical'))return;
  if(hd)check(layers.mipBudget===512||layers.mipBudget===1024,'HD budget');
  if(compiled.get(layers)?.assets===assets)return compiled.get(layers).result;
  const groups=families(assets),materials=[],names=new Map();
  const register=path=>{
    check(path&&assets.sourceInfo(path),'missing texture');
    return assets.register(path);
  };
  const masks=['onequarter','onehalf','threequarter'].map(key=>register('texture/blnd_'+key+'.dds'));
  const width=size-1,data=Buffer.alloc(width*width*8);
  // More detailed resident tiles supersede coarse boundary observations.
  for(const row of [...layers.tiles.values()].sort((a,b)=>b.span-a.span)){
    const list=selectLayers(row.family,groups,row.flags,!hd);
    const record=Buffer.alloc(8);
    record[4]=Math.log2(row.span);
    for(const [k,{child,mask,rotation}]of list.entries()){
      if(!names.has(child.shader)){
        check(materials.length<64,'material count');
        names.set(child.shader,materials.push(material(assets,child.shader,register)));
      }
      record[k]=names.get(child.shader);
      if(k)record[4+k]=(rotation/90)*4+mask;
    }
    const left=(row.sx-6136)/2,low=(row.sz-6230)/2,end=row.span/2;
    for(let j=Math.max(0,low);j<Math.min(width,low+end);++j)
      for(let i=Math.max(0,left);i<Math.min(width,left+end);++i)
        record.copy(data,8*(j*width+i));
  }
  for(let i=0;i<data.length;i+=8)check(data[i]!==0,'unobserved cell');
  const result={v:1,materials,masks,lights:ramp(assets),colors:layers.colors,normals:layers.normals,cells:data.toString('base64')};
  if(hd){
    check(materials.length===13&&materials.every(m=>m.length===3&&m.every(Boolean)),'Rori HD set');
    result.v=2;
    result.mipBudget=layers.mipBudget;
  }
  compiled.set(layers,{assets,result});
  return result;
}

export {families,material,selectLayers,ramp};

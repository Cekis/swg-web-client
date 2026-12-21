// Operator-provided Ofen capture. No client-controlled filenames or shader keys.
import { open, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { chunks } from './iff.js';

const header=192, stride=268;
const lanes=[
  {slots:3215,min:0,max:32,tile:1,border:0,authored:30},
  {slots:812,min:100,max:512,tile:32,border:15,authored:512},
];
const stems=new Set([
  'radl_darkfrstgrass',
  'radl_dath_dsrt_grss_tuft',
  'radl_decd_leaf_canopy_spr',
  'radl_decd_mkpod_spr',
  'radl_dsrt_grss_tuft',
  'radl_dsrt_grss_tuft_a1',
  'radl_endr_clumpygrass',
  'radl_endr_fern_brown_jumbo',
  'radl_endr_fern_green',
  'radl_endr_fern_green_longleaf',
  'radl_endr_fern_green_longleaf_a1',
  'radl_endr_fern_olive',
  'radl_endr_fern_olive_a1',
  'radl_endr_grss_thintall',
  'radl_endr_grss_thintall_a1',
  'radl_flow_dandelion',
  'radl_flow_jebwa',
  'radl_flower_poppy_orange',
  'radl_flower_poppy_red',
  'radl_frstweed',
  'radl_grss_dsrt_tuft_a2',
  'radl_grss_field_brown',
  'radl_grss_field_brown_light',
  'radl_grss_lightgreen_tall',
  'radl_grss_lightgreen_tall_a1',
  'radl_grss_lightgreen_tall_a2',
  'radl_grss_long_dry_a1',
  'radl_grss_short',
  'radl_jung_flower',
  'radl_jung_grss',
  'radl_jung_grss_a1',
  'radl_jung_leaf_plant',
  'radl_jung_leaf_plant_sm',
  'radl_lightfrstgrass',
  'radl_lok_dry',
  'radl_lok_grss_dsrt',
  'radl_rori_grass_yellow',
  'radl_swmp_cattails',
  'radl_swmp_cattails_a1',
]);
function valid(ok,what){
  if(!ok)throw new Error('Invalid stock Rori radial '+what+'.');
}
function seed(x,z){
  let v=(Math.imul(Math.floor(8*x),0x9e3779b1)+Math.imul(Math.floor(8*z),0x85ebca77)+0x68bc21eb)>>>0;
  v=Math.imul(v^(v>>>16),0x7feb352d);
  return (v^(v>>>15))>>>0;
}
function alpha(l,d){
  const f=.375*(l.max-l.min);
  const t=Math.max(0,Math.min(1,(l.max-d)/f,l.min?(d-l.min)/f:1));
  return t*t*(3-2*t);
}
const close=(a,b,e=.0001)=>Math.abs(a-b)<e;
const unit=a=>close(Math.hypot(...a),1,.01);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
// The Alder HD snapshot kept the full near placement grid. The shell
// around it is still the same 812-slot sparse far grid as the original.
const hdLanes=[{slots:43072,min:0,max:64,tile:.6,border:0,authored:30},lanes[1]];
function eased(x){const t=Math.max(0,Math.min(1,x));return t*t*(3-2*t);}
function hdAlpha(index,id,depth,disk,source){
  if(!index)return Math.min(source,eased((64-disk)/10));
  const start=100+44*(id&255)/255;
  return eased(Math.min((depth-start)/26,(512-depth)/35.1));
}
export function radialCapture(buf,log,survey,{edition='historical'}={}){
  const hd=edition==='hd';
  valid(hd||edition==='historical','edition');
  const terrain=survey?.terrain??survey;
  valid(terrain?.size===193&&terrain.step===2&&terrain.water===0&&
    terrain.origin?.join(',')==='6328,75,6422'&&terrain.samples?.length===37249,'terrain');
  valid(Buffer.isBuffer(buf)&&buf.length>=header,'header');
  const u=i=>buf.readUInt32LE(i);
  const f=i=>buf.readFloatLE(i);
  const frame=u(8),n=u(12);
  valid(u(0)===0x3434524f&&u(4)===1&&n>1&&n<=(hd?43884:4027)&&buf.length===header+n*stride,'version or size');
  valid(u(20)===0xffffffff&&(hd?
    u(16)===58&&u(24)===7&&u(28)===3&&f(60)===44:
    u(16)===100&&!u(24)&&!u(28)&&f(60)===0),'mode');
  const eye=[f(32),f(36),f(40)],dir=[f(44),f(48),f(52)];
  valid([6325.6577,76.834,6422.0205].every((v,i)=>close(v,eye[i],.02))&&
    [.9907255,-.0225498,-.1339941].every((v,i)=>close(v,dir[i],.001))&&
    close(f(56),1.30899694,.0002),'pose');
  const layers=(hd?hdLanes:lanes).map((lane,i)=>{
    const a=64+i*64,{slots,min,max,tile,border,authored}=lane;
    const count=u(a+4),origin=[f(a+32),f(a+36),f(a+40)],angle=f(a+60);
    valid(u(a)===slots&&count>0&&count<=slots&&!u(a+8)&&u(a+12)===(hd&&!i?1:0)&&
      [min,max,tile,border].every((v,j)=>close(v,f(a+16+4*j),1e-6))&&
      [min,authored,hd&&!i?1:tile,border].every((v,j)=>v===f(a+44+4*j)),'layer '+i);
    valid(origin.every(Number.isFinite)&&Math.hypot(origin[0]-6328,origin[2]-6422)<16&&
      Number.isFinite(angle)&&Math.abs(angle)<1e7,'origin or phase');
    return {...lane,count,origin,angle};
  });
  const expected='ofen-radial-v1 status=complete frame='+frame+' count='+n+
    ' near='+layers[0].count+' far='+layers[1].count;
  valid(n===layers[0].count+layers[1].count&&(log===expected+'\n'||log===expected+'\r\n'),'completion');
  const sets=new Map(),seen=[0,0],roots=new Set();
  for(let at=header;at<buf.length;at+=stride){
    const index=u(at),bits=u(at+8),lane=layers[index];
    const id32=u(at+4);
    valid(lane&&bits<512&&!!(bits&2)===!!index&&(hd?
      (!!(bits&4)===!index && !!(bits&8)===!!(index&&(id32&0x1000000))&&
        (!(bits&128)||(!index&&(bits&64)))):!(bits&(4|8|128))),'lane or flags');
    const values=Array.from({length:38},(_,i)=>f(at+20+4*i));
    valid(values.every(Number.isFinite),'nonfinite row');
    const [x,y,z]=values,normal=values.slice(3,6),up=values.slice(6,9),axis=values.slice(9,12);
    const side=values.slice(12,15),rgb=values.slice(15,18);
    const [width,height,scale,depth,source,shown,queued,phase,sway,period]=values.slice(18);
    const disk=Math.hypot(x-lane.origin[0],z-lane.origin[2]);
    const expectedAlpha=hd?hdAlpha(index,id32,depth,disk,source):source;
    const expectedScale=hd&&index ? .72+.12*((id32>>>10)&255)/255:1;
    const key=index+':'+x+','+z;
    valid(seed(x,z)===u(at+4)&&!roots.has(key)&&Math.abs(y-75)<192&&
      Math.hypot(x-lane.origin[0],z-lane.origin[2])<=lane.max+.01&&
      !!(bits&1)===(Math.max(Math.abs(x-6328),Math.abs(z-6422))<=192),'root');
    roots.add(key);
    valid(close(depth,Math.hypot(x-eye[0],y-eye[1],z-eye[2]),.002)&&
      source>=0&&source<=1&&close(source,alpha(lane,depth))&&close(expectedAlpha,shown,1e-5)&&
      ((bits&32)?close(queued,shown,1e-5):queued===-1&&!(bits&64)),'opacity');
    valid([normal,up,axis,side].every(unit)&&normal[1]>=0&&Math.abs(dot(up,axis))<.02&&
      Math.abs(dot(up,side))<.02&&rgb.every(c=>c>=0&&c<=1)&&
      width>0&&width<=64.01&&height>0&&height<=40.01&&close(scale,expectedScale,1e-6)&&
      Math.abs(phase)<8&&Math.abs(sway)<10&&Math.abs(period)<32,'card');
    const bytes=buf.subarray(at+172,at+stride),end=bytes.indexOf(0);
    valid(end>0&&bytes.subarray(end).every(v=>!v),'shader encoding');
    const shader=/^(?:shader\/)?(radl_[a-z0-9_]+)(?:\.sht)?$/.exec(
      bytes.toString('latin1',0,end).toLowerCase().replaceAll('\\','/'))?.[1];
    valid(stems.has(shader)&&!!(bits&256)===(!!index&&shader==='radl_decd_mkpod_spr'),'shader');
    const id=index+':'+shader;
    if(!sets.has(id))sets.set(id,{index,shader,rows:[]});
    // XYZ remain in SWG's frame relative to the survey for the field module.
    sets.get(id).rows.push([x-6328,y-75,z-6422,...normal,...up,...(hd?side:axis),...rgb,width*scale,height*scale,phase,sway*scale,period]);
    seen[index]++;
  }
  valid(seen.every((v,i)=>v===layers[i].count),'lane counts');
  if(!hd)return {frame,layers,sets:[...sets.values()]};
  valid(sets.size<=8,'texture count');
  // Lossless binary32 channels, 80 bytes per point before base64. The seed
  // derives from the exact world X/Z. No asset paths are sent to the client.
  const packed=[];
  for(const {index,shader,rows} of sets.values()){
    const data=Buffer.alloc(rows.length*80);
    let i=0;
    for(const row of rows)for(const value of row){data.writeFloatLE(value,i);i+=4;}
    packed.push({index,shader,count:rows.length,points:data.toString('base64')});
  }
  return {hd,frame,layers,sets:packed};
}

async function available(path,max){
  let stat;
  try{stat=await lstat(path);}
  catch(e){if(e.code==='ENOENT')return false;throw e;}
  valid(stat.isFile()&&stat.size<=max,'file');
  return true;
}
async function read(path,max){
  const handle=await open(path,'r');
  try{
    const stat=await handle.stat();
    valid(stat.isFile()&&stat.size<=max,'file length');
    const buf=await handle.readFile();
    valid(buf.length===stat.size,'partial read');
    return buf;
  }finally{await handle.close();}
}
export async function loadRadial(folder,survey,{edition='historical'}={}){
  const bin=join(folder,'rori-radial.bin'),log=join(folder,'rori-radial.log');
  const limit=header+(edition==='hd'?43884:4027)*stride;
  valid(!await available(bin+'.partial',Infinity),'unfinished capture');
  const have=await available(bin,limit);
  valid(have===await available(log,256),'orphan capture');
  if(!have)return;
  const receipt=await read(log,256);
  const data=radialCapture(await read(bin,limit),receipt.toString('latin1'),survey,{edition});
  valid(receipt.equals(await read(log,256))&&!await available(bin+'.partial',Infinity),'changed capture');
  return data;
}

function material(assets,name){
  valid(stems.has(name),'material');
  const data=assets.file('shader/'+name+'.sht');
  valid(data,'material missing');
  let tag,map,ref,effect;
  chunks(data,(key,chunk,parents,form)=>{
    if(form)return;
    const main=chunk.toString('latin1',0,4)==='NIAM';
    if(parents.includes('ARVS')&&key==='0000'&&main&&chunk.length===5)ref=chunk[4];
    if(key==='DATA'&&parents.includes('TXM '))tag=main;
    if(key==='NAME'){
      const value=chunk.toString('latin1').split('\0')[0].toLowerCase().replaceAll('\\','/');
      if(parents.includes('TXM ')){if(tag)map=value;}
      else if(parents.includes('SSHT'))effect=value;
    }
  });
  valid(effect==='effect/e_radialflora.eft'&&/^texture\/[a-z0-9_]+\.dds$/.test(map)&&
    ref!==undefined&&assets.sourceInfo(map,{indexedTexture:true}),'MAIN shader data');
  return {texture:assets.register(map),ref};
}

export function compileRadial(assets,radial){
  if(!radial)return;
  const {frame,layers,sets}=radial;
  if(radial.hd){
    valid(assets.edition==='hd','HD capture for original map');
    return {version:2,frame,layers:layers.map(({min,max,count,angle})=>({min,max,count,angle})),
      sets:sets.map(({index,shader,points,count})=>({index,...material(assets,shader),points,count,
        baked:/^radl_swmp_cattails(?:_a1)?$/.test(shader)}))};
  }
  return {version:1,frame,layers:layers.map(({min,max,count,angle})=>({min,max,count,angle})),
    sets:sets.map(({index,shader,rows})=>({index,...material(assets,shader),rows}))};
}

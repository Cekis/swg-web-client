// Offline, optional riverbank layout. The file contains numeric samples
// and indices only. Models, surface layers, masks, sky and textures always
// resolve through this installation. No private capture is loaded here.
import {createHash} from 'node:crypto';
import {lstat,open} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {LoginError} from './login.js';
import {roriScene} from './rori.js';
import {exhibitBrushProfile} from './rori-brush.js';

export const riverbankFile='rori-riverbank-v1.bin.gz';
const bytes=1329226, length=2842065;
const compressed='5dcf21a58a456b7fdf9187b8aab566f5cb9e176d743753fb52e7786daaed5123';
const decoded='504f9a68d57efc648a7110daac46a95a8b148b4825e380bfe442948e769882b8';
const sha=b=>createHash('sha256').update(b).digest('hex');
const verified=new WeakMap();

// Only the host supplies the path. A failed optional lookup must not
// affect the regular preview, an active character or a historical install.
export async function loadRoriExhibit(file) {
  if(typeof file!=='string'||!file)return;
  try{
    const info=await lstat(file);
    if(!info.isFile()||info.size!==bytes)return;
    const handle=await open(file,'r');
    const payload=Buffer.alloc(bytes);
    try{
      const stat=await handle.stat();
      if(!stat.isFile()||stat.size!==bytes||stat.dev!==info.dev||stat.ino!==info.ino)return;
      for(let read=0;read<bytes;){
        const part=await handle.read(payload,read,bytes-read,read);
        if(!part.bytesRead)return;
        read+=part.bytesRead;
      }
      if((await handle.stat()).size!==bytes||sha(payload)!==compressed)return;
    }finally{await handle.close()}
    const data=gunzipSync(payload,{maxOutputLength:length});
    if(data.length!==length||sha(data)!==decoded||data.toString('ascii',0,4)!=='RBR1')return;
    const token=Object.freeze({});
    verified.set(token,data);
    return token;
  }catch{return undefined}
}

const world=[
  'nboo_decd_cambylictustree','decd_mkpodtree','decd_maple_sparse','nboo_decd_cambylictustree_a1',
  'rock_endr_mossyrock_m_a1','rock_endr_mossyrock_sm','rock_endr_mossyrock_m','rock_endr_mossyrock_lg',
  'decd_dogwoodlog','decd_dogwoodstump','decd_maplefallen'
];
const brush=[
  'ptch_groundleafs_sm','ptch_endr_frst_cluster_a1','fern_giantfern','ptch_groundleafs_lg',
  'swmp_shor_cattail_sm','swmp_shor_cattail_lg','swmp_shor_cattail_med','swmp_shor_cattail_cluster',
  'frst_fltg_lillypad1'
];
const cards=[
  ['radl_decd_mkpod_spr',194],['radl_lightfrstgrass',15296],['radl_endr_fern_green_longleaf_a1',741],
  ['radl_endr_fern_olive_a1',505],['radl_swmp_cattails',894],['radl_rori_grass_yellow',1877],
  ['radl_grss_field_brown_light',2041],['radl_swmp_cattails_a1',960]
];
const dx=[1,0,0,1,2,2,2,1,0], dz=[1,1,2,2,2,1,0,0,0];
const origin=[6328,75,6422];
const many=(length,f)=>Array.from({length},(_,i)=>f(i));

// Expand the compact surface observations into the inputs of the existing
// quadtree compiler. Quarter-scale world UVs are exact across fan boundaries.
function surface(r) {
  const count=5976, bytes=Buffer.alloc(64+count*272);
  let indices=0;
  for(let i=0,p=64;i<count;i++,p+=272){
    const x=origin[0]+r.short(),z=origin[2]+r.short(),span=2**r.byte();
    bytes.writeInt32LE(x,p+12);bytes.writeInt32LE(z,p+16);
    bytes.writeUInt32LE(span,p+20);bytes.writeUInt32LE(r.byte(),p+24);
    const mask=r.byte();
    bytes[p+29]=r.byte();
    bytes[p+31]=r.byte();
    for(let j=1;j<=8;j++)if(mask&(1<<(j-1))){
      bytes[p+69+bytes[p+28]]=j;
      bytes[p+28]+=3;
    }
    indices+=bytes[p+28];
    for(let j=0,q=p+92;j<9;j++,q+=20){
      bytes.writeFloatLE(origin[1]+r.height(),q);
      bytes.writeUInt32LE(r.word(),q+8);
      bytes.writeUInt32LE(r.triple(),q+4);
      bytes.writeUInt32LE(r.triple(),p+32+4*j);
      bytes.writeFloatLE(x/4+dx[j]*span/8,q+12);
      bytes.writeFloatLE(-z/4-dz[j]*span/8,q+16);
    }
  }
  if(indices!==140712)throw new LoginError('noScene');
  return {count,bytes,indices,far:1536,layers:{edition:'hd',mipBudget:1024}};
}

function build(assets,data) {
  let p=4;
  const r={
    byte:()=>data[p++],
    short:()=>data.readInt16LE((p+=2)-2),
    word:()=>data.readUInt32LE((p+=4)-4),
    triple:()=>data.readUIntLE((p+=3)-3,3),
    height:()=>data.readInt32LE((p+=4)-4)/4096
  };
  const f=()=>data.readFloatLE((p+=4)-4);
  const terrain={size:193,step:2,origin:[...origin],water:0,
    samples:many(193*193,r.height),materials:many(193*193,r.byte)};
  const horizon=surface(r);
  const placements=many(77,()=>({kind:world[r.byte()],x:f(),y:f(),z:f(),yaw:f(),scale:f()}));
  const profiles=brush.map(name=>exhibitBrushProfile(assets,name));
  const plants=(name,n)=>many(n,i=>({...profiles[r.byte()],name:name+'-'+i,x:f(),y:f(),z:f(),scale:f(),
    right:many(3,f),up:many(3,f),forward:many(3,f)}));
  const items=plants('brush',723), extra=plants('marsh',160);
  const sets=cards.map(([shader,count],i)=>{
    const points=Buffer.alloc(count*80);
    for(let column=0;column<20;column++)for(let j=0;j<count;j++)
      points.writeFloatLE(f(),80*j+column*4);
    return {index:i===0?1:0,shader,count,points:points.toString('base64')};
  });
  if(p!==length)throw new LoginError('noScene');
  const radial={hd:true,sets,layers:[{min:0,max:64,count:22314,angle:0},{min:100,max:512,count:194,angle:0}]};
  const view=roriScene(assets,{edition:'hd',terrain,horizon,placements,radial});
  view.area='Rori riverbank';
  // The near grass survey is smaller than the walkable terrain and brush disks.
  view.field.coverRadius=radial.layers[0].max;
  delete view.pilotScale;
  view.field.brush={range:96,items,count:items.length,
    marsh:{range:48,slots:729,count:extra.length,items:extra}};
  return view;
}

export function roriExhibit(assets,token) {
  const data=verified.get(token);
  if(!data||assets?.edition!=='hd')throw new LoginError('noScene');
  try{return build(assets,data)}
  catch{throw new LoginError('noScene')}
}

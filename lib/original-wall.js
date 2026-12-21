import {createHash} from 'node:crypto';
import { chunks } from './iff.js';

// These are the stock prelit paths. A texture name or an _a1 suffix is
// insufficient to decide if the surface discards pixels or writes depth.
const passes = new Map([
  ['effect/c_simple.eft', ['simple','c_simple','a_simple']],
  ['effect/c_detail.eft', ['detail','tfcl_2uv','mul_mta']],
  ['effect/c_emismap.eft', ['lamp','tfcl','emismap']],
  ['effect/c_alpha.eft', ['alpha','tfcl','a_alpha']]
]);
// These two W2 effects ship a prelit implementation alongside their
// tangent-space implementation. Neither program consumes specular.
// Keep the prelit pass as the base and preserve DETA set 1.
const hallPasses=new Map([
  ['effect/w2_c_simple_bump.eft',passes.get('effect/c_simple.eft')],
  ['effect/w2_c_detail_bump.eft',passes.get('effect/c_detail.eft')],
  ['effect/c_emismap.eft',passes.get('effect/c_emismap.eft')]
]);
const nameOf=b=>b.toString('latin1').split('\0')[0].replaceAll('\\','/').toLowerCase();
const dds=name=>typeof name==='string' && /^texture\/[a-z0-9_./ -]+\.dds$/.test(name) && !name.includes('..');

function matchPass(effect,[kind,vertex,pixel],wave,primary=false){
  let prelit,selected=false,seen=0,state,vs,ps;
  const samplers=[];
  if(!effect)return false;
  chunks(effect,(t,b,f,form)=>{
    if(form){
      if(t==='PASS')selected=seen++===(wave && !primary?1:0);
      return;
    }
    if(t==='DATA' && f.join('/')==='EFCT/0001')prelit=b[1];
    if(!selected)return;
    if(f.at(-2)==='PASS' && f.at(-1)===(wave||kind==='alpha'?'0009':'0008') && t==='DATA')state=b;
    if(f.at(-1)==='PVSH')vs=nameOf(b);
    if(f.at(-2)==='PPSH' && t==='DATA')ps=nameOf(b.subarray(1));
    if(f.at(-1)==='PTXM' && b.length===5)samplers[b[0]]=b.toString('ascii',1);
  });
  const expected='NIAM'+(primary?',LMRN':'')+(kind==='detail'?',ATED':'');
  if(prelit!==1 || !state || state.length<18 || vs!=='vertex_program/'+vertex+'.vsh' ||
     ps!=='pixel_program/'+pixel+'.psh' || samplers.join(',')!==expected)return false;
  const s=state;
  if(s[4]!==1 || s[6]!==3)return false;
  if(kind==='alpha')return s[5]===0 && s[7]===1 && s[9]===4 && s[10]===5 &&
    s[11]===1 && s[16]===4 && s[17]===7;
  return s[0]===0 && s[1]===1 && s[2]===0 && s[5]===1 && s[7]===0 && s[11]===0 && s[17]===15;
}

export function bakedSubset(shader,vertices,count,flags,read,register,hall=false){
  if(!shader || !(flags&8) || !Number.isInteger(count) || count<1)return;
  try{
    let family,slot,material,reference;
    const maps=new Map(), uv=new Map();
    chunks(shader,(t,b,f,form)=>{
      if(form)return;
      if(t==='MATL')material=b;
      if(f.includes('TXM ')){
        if(t==='DATA')slot=b.toString('ascii',0,4);
        if(t==='NAME')maps.set(slot,nameOf(b));
      }else if(t==='NAME')family=nameOf(b);
      if(f.includes('TCSS') || f.includes('ARVS')){
        if(b.length%5)throw Error('Invalid sampler table');
        for(let i=0;i<b.length;i+=5){
          const tag=b.toString('ascii',i,i+4);
          if(f.includes('TCSS'))uv.set(tag,b[i+4]);
          else if(tag==='NIAM')reference=b[i+4];
        }
      }
    });
    const path=(hall?hallPasses:passes).get(family);
    const wave=hall && path?.[0]!=='lamp';
    if(!path || material?.length!==68 || ![9,10,11].every(i=>material.readFloatLE(4*i)===0) ||
       uv.get('NIAM')!==0 || !dds(maps.get('NIAM')) || !matchPass(read(family),path,wave))return;
    const kind=path[0], paired=kind==='detail';
    if(wave && !matchPass(read(family),[kind,'w2_c_'+kind+'_bump_vs20','a_'+kind+'_bump_ps20'],true,true))return;
    const stride=(paired?44:36)+(wave?16:0);
    if(wave && (uv.get('LMRN')!==0 || uv.get('3TOD')!==(paired?2:1) || !dds(maps.get('LMRN'))))return;
    const format=wave ? (paired?0x3530d:0xd20d) : (paired?0x520d:0x110d);
    if(flags!==format || vertices.length!==count*stride)return;
    if(kind==='alpha' && !Number.isInteger(reference))return;
    const wall={kind};
    if(hall)wall.hall8=true;
    if(kind==='alpha')wall.threshold=reference;
    if(paired){
      if(uv.get('ATED')!==1 || !dds(maps.get('ATED')))return;
      const coords=Buffer.alloc(8*count);
      for(let i=0;i<count;i++){
        const offset=i*stride+36;
        if(!Number.isFinite(vertices.readFloatLE(offset)) || !Number.isFinite(vertices.readFloatLE(offset+4)))return;
        vertices.copy(coords,i*8,offset,offset+8);
      }
      wall.detail=register(maps.get('ATED'));
      if(!wall.detail)return;
      wall.uv=coords.toString('base64');
    }
    return {wall};
  }catch{return;}
}

// The local HD tour uses three stationary meshes in building coordinates.
// Check both the exact room lights and the ordered material list. A shared
// texture or a similar room name is insufficient for this path.
const digest=data=>createHash('sha256').update(data).digest('hex');
const cells=[
  {index:26, name:'hall7', path:'appearance/mesh/poi_all_bunker_mad_bio_s01_r26_hall7_mesh_r26.msh',
   cell:'1f7a5b259ca0b2a3ffc191e5937d0fd0da61cf467ed07b36d7ced7b68049d601',
   mesh:'726f1c10e35c4420990ce7ab631c5a0e4fef85d474fafa0150afb2b8947632a8',
   shaders:'0a24ed180e6d4fffc76ae2ec3c9c4f721917ccec42278d0a7a3bc3c038a49fcc'},
  {index:27, name:'hall8', path:'appearance/mesh/poi_all_bunker_mad_bio_s01_r27_hall8_mesh_r27.msh',
   cell:'1f7a5b259ca0b2a3ffc191e5937d0fd0da61cf467ed07b36d7ced7b68049d601',
   mesh:'8f9dbf26fc276d13dc694d8646b44faa0c0ecbf3d5f80a6bd93264ee3ed0f621',
   shaders:'851d4571ad0eba7268bb9e1888ccc1aa38cf850b959c1557b92bc173ff51ab94'},
  {index:28, name:'transition6', path:'appearance/mesh/poi_all_bunker_mad_bio_s01_r28_transition6_mesh_r28.msh',
   cell:'e73e50e65325989ed342ebbf1f273c378016ea6f266a0c9062514ee7aec1bb0b',
   mesh:'fdc365c5d6e29d307332792886c98b59be706aa90c4625f40da6d8f73689dcb7',
   shaders:'d1bb742ce881a6b1f86bdc68660ea740d2e951c3593dbd2da6c1bfe60f18f435'}
];
export function previewWallKey(room){
  const c=cells.find(c=>room.index===c.index && room.name===c.name && room.mesh===c.path);
  if(c && digest(JSON.stringify([room.lights,room.fog]))===c.cell)return 'prelit:'+c.path;
}
export function previewWallPath(source){
  if(typeof source==='string' && source.startsWith('prelit:'))
    return cells.find(c=>source==='prelit:'+c.path)?.path;
}

// Keep the existing Hall 8 fallback for its original nine subsets, and
// leave the neighboring cells on their generic path for unqualified parts.
export function qualifyWalls(path,mesh,shaders,parts,sourceFor,companion){
  const c=cells.find(c=>path===c.path);
  const match=c && mesh && digest(mesh)===c.mesh && shaders.length===parts.length &&
    shaders.every(Boolean) && digest(shaders.map(digest).join(''))===c.shaders;
  for(const p of parts){
    const w=p.wall;
    if(!w)continue;
    if(!match || !p.basis || !p.normal || p.blend || p.cutout || p.light ||
       !(w.kind==='simple' || w.kind==='detail')){
      if(c?.index!==27)delete p.wall;
      continue;
    }
    delete w.hall8;
    w.cell=c.index;
    const main=sourceFor(p.texture);
    // Only these exact MAIN names in the verified tour have companion
    // sheets. No alpha, emissions, detail, normal or cutout substitutions.
    if(!/^texture\/(?:bunk_mine_|cave_rock_mine_)[a-z0-9_]+\.dds$/.test(main))continue;
    try{
      const sheet=companion('texture/pbr/orm/'+main.slice(8,-4)+'_orm.dds');
      if(sheet && ![p.normal,p.texture,w.detail].includes(sheet))w.orm=sheet;
    }catch{ /* A missing companion must not drop authored relief. */ }
  }
}

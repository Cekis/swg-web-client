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
// tangent-space implementation. In this static cell the room lights have
// zero diffuse on baked surfaces and neither program consumes specular.
// Use the authored prelit pass, retaining original DETA set 1.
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

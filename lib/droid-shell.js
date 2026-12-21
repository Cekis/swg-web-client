import {createHash} from 'node:crypto';
import {chunks} from './iff.js';

// The static power-down prop has two stock slots. Its illuminated trim
// is separate and does not participate in the W2 body material.
const pinned=(bytes,hash)=>Buffer.isBuffer(bytes) && createHash('sha256').update(bytes).digest('hex')===hash;
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const snorm=x=>Math.max(-127,Math.min(127,Math.round(127*x)));

// Different UV islands can share one position and normal. Never average
// across a reflection. If any corner has an unstable frame, the complete
// triangle stays on the original diffuse material.
export function cornerFrames([a,b,c]){
  const ab=sub(b.p,a.p),ac=sub(c.p,a.p),u=b.u-a.u,v=b.v-a.v,s=c.u-a.u,t=c.v-a.v;
  const det=u*t-s*v,sign=Math.sign(det);
  if(!(Math.abs(det)>1e-10 && Math.abs(det)>.001*Math.hypot(u,v)*Math.hypot(s,t)))return;
  const tu=ab.map((x,i)=>(x*t-ac[i]*v)*sign);
  const tv=ac.map((x,i)=>(x*u-ab[i]*s)*sign);
  const result=[];
  for(const {n} of [a,b,c]){
    const along=dot(n,tu)/dot(n,n);
    const ortho=tu.map((x,i)=>x-n[i]*along);
    const size=Math.hypot(...ortho);
    if(!(size>.02*Math.hypot(...tu)))return;
    const tangent=ortho.map(x=>x/size);
    const hand=dot(cross(n,tangent),tv);
    if(!(Math.abs(hand)>.02*Math.hypot(...tv)))return;
    // The packed normal and position are already reflected in Z.
    result.push([snorm(tangent[0]),snorm(tangent[1]),snorm(-tangent[2]),-Math.sign(hand)*127]);
  }
  if(result.every(t=>t[3]===result[0][3]))return result;
}

// The ordinary mesh reader and original SHT/mesh/effect checks run first.
// This optional extra reads only matching installed HD companions. The W2
// effect retains the same MAIN at UV0 and adds NRML at that coordinate.
export function droidShell(mesh,parts,read,register){
  if(parts.length!==2 || !pinned(mesh,'496bd142d4adee659461931e75e7a51d4a051b6237ba093d0330a2b1d1882d1b'))return;
  const [body,trim]=parts;
  if(!Array.isArray(body?.sector?.emission) || body.sector?.family!=='a_simple' || !body.texture || body.texture!==trim.texture ||
     trim.sector?.family!=='a_simple' || !body.sector.emission.every(x=>x===0))return;
  try{
    if(!pinned(read('shader/w2_droideka.sht'),'369427bc4c3cb1a48bf15adab8a661b109916348422e5cebcdd28f6ba114f032') ||
       !pinned(read('effect/a_simple_bump.eft'),'0feb10ed0551a6fe5b23f64d242f426a15e71a7ad6aff97e13f347fa88d0b70c') ||
       !pinned(read('texture/droideka.dds'),'9703908b7412d6c3a443596a315d25dcc7c86dce7d78729600d929e580235fc2') ||
       !pinned(read('texture/droideka_w2n.dds'),'17c5bb78f3d6611f7d3e6b5a2a6145a28e04c8862bbdb5bb5214436784f778c0'))return;
  }catch{return;}
  let v;
  chunks(mesh,(tag,data,path,form)=>{
    if(!form && tag==='DATA' && path.includes('VTXA') && !v)v=data;
  });
  const ids=Buffer.from(body.i,'base64'),xyz=Buffer.from(body.v,'base64');
  const old=Buffer.from(body.sector.basis,'base64');
  if(!v || v.length!==2899*32 || xyz.length!==2899*24 || old.length!==2899*3 ||
     !pinned(ids,'1caa8c2ebbaa9c2c87929baf8a0e937f9648eb3da5004b7701efa325533f736f'))return;
  const points=Array.from({length:2899},(_,i)=>{
    const at=j=>v.readFloatLE(i*32+j);
    return {p:[at(0),at(4),at(8)],n:[at(12),at(16),at(20)],u:at(24),v:at(28)};
  });
  const known=new Map(),positions=[],basis=[],flat=[],relief=[];
  for(let pos=0;pos<ids.length;pos+=6){
    const tri=[0,2,4].map(k=>ids.readUInt16LE(pos+k));
    const frames=cornerFrames(tri.map(i=>points[i]));
    if(!frames){flat.push(...tri);continue;}
    for(const [j,i] of tri.entries()){
      const frame=frames[j],key=i+':'+frame.join(',');
      if(!known.has(key)){
        known.set(key,known.size);
        positions.push(xyz.subarray(i*24,i*24+24));
        basis.push(old.subarray(i*3,i*3+3),Buffer.from(frame));
      }
      relief.push(known.get(key));
    }
  }
  if(!flat.length || !relief.length || known.size>65535)return;
  const normal=register('texture/droideka_w2n.dds');
  if(!normal || normal===body.texture)return;
  const indices=values=>{
    const b=Buffer.alloc(2*values.length);
    values.forEach((x,i)=>b.writeUInt16LE(x,i*2));
    return b.toString('base64');
  };
  const split={...body,i:indices(relief),v:Buffer.concat(positions).toString('base64'),
    sector:{...body.sector,basis:Buffer.concat(basis).toString('base64'),family:'a_simple_bump',normal,droid:true}};
  parts.splice(0,1,{...body,i:indices(flat)},split);
}

import {createHash} from 'node:crypto';

const digest=b=>Buffer.isBuffer(b) && createHash('sha256').update(b).digest('hex');
const sourceKey='sector:appearance/poi_all_impl_bunker_pillar_s01.apt';
const meshPath='appearance/mesh/poi_all_impl_bunker_pillar_s01_l0.msh';

// All three HD groups fold back through their stock planes. Use the
// original corners (including their authored smoothing), with a DOT3
// tangent for each corner. A single stock index can span mirrored UVs.
export function pillarCorners(vertices,indices){
  if(!vertices?.length || vertices.length%32 || !indices?.length ||
     indices.length%6 || indices.length/2>65535)return;
  const count=indices.length/2;
  const v=Buffer.alloc(count*48), ids=Buffer.alloc(count*2);
  for(let i=0;i<count;i+=3){
    const a=indices.readUInt16LE(2*i)*32;
    const b=indices.readUInt16LE(2*i+2)*32;
    const c=indices.readUInt16LE(2*i+4)*32;
    if(Math.max(a,b,c)+32>vertices.length)return;
    const delta=(p,d)=>vertices.readFloatLE(p+d)-vertices.readFloatLE(a+d);
    const dv1=delta(b,28), dv2=delta(c,28);
    const det=delta(b,24)*dv2-delta(c,24)*dv1;
    if(!(Math.abs(det)>1e-9))return;
    const du=d=>(delta(b,d)*dv2-delta(c,d)*dv1)/det;
    const x=du(0),y=du(4),z=du(8);
    for(let k=0;k<3;k++){
      const src=k===0?a:k===1?b:c, dst=(i+k)*48;
      const nx=vertices.readFloatLE(src+12), ny=vertices.readFloatLE(src+16), nz=vertices.readFloatLE(src+20);
      const dot=x*nx+y*ny+z*nz;
      const tx=x-dot*nx, ty=y-dot*ny, tz=z-dot*nz;
      const len=Math.hypot(tx,ty,tz);
      if(!(len>1e-9 && Number.isFinite(len)))return;
      vertices.copy(v,dst,src,src+32);
      v.writeFloatLE(tx/len,dst+32);
      v.writeFloatLE(ty/len,dst+36);
      v.writeFloatLE(tz/len,dst+40);
      v.writeFloatLE(Math.sign(det),dst+44);
      ids.writeUInt16LE(i+k,(i+k)*2);
    }
  }
  return {v,ids,count};
}

// The ordinary portal material binder independently pins the requested
// HD mesh, shader and effect. Never mix a partial match into a pillar.
export function pillarParts(source,path,hd,readBase,convert,bind){
  if(source!==sourceKey || path!==meshPath || !bind ||
     digest(hd)!=='fc8aacb29a82261761dbc8fe81dd066eb88f86bad0e7b6273a6a52298e93a559')return;
  try{
    const original=readBase(path);
    if(digest(original)!=='d9a747acdb74801bb38876d2bfa131c1f8e650ce837beeb4c43124b63c9c4800')return;
    const texture=()=>undefined;
    texture.prop=(name,v,count,flags,indices)=>{
      if(flags!==0x1105 || v.length!==count*32)return;
      const corners=pillarCorners(v,indices);
      if(!corners)return;
      const slot=bind(name.replace('shader/','shader/w2_'),corners.v,corners.count,0xd205,corners.ids);
      if(slot?.sector?.family!=='a_simple_bump' || !slot.texture || !slot.sector.normal)return;
      const out=Buffer.alloc(corners.count*24);
      for(let i=0;i<corners.count;i++){
        corners.v.copy(out,i*24,i*48,i*48+12);
        corners.v.copy(out,i*24+12,i*48+24,i*48+32);
        out.writeUInt32LE(0xffbbbbbb,i*24+20);
      }
      return {...slot,v:out.toString('base64'),i:corners.ids.toString('base64')};
    };
    const parts=convert(original,texture);
    if(parts.length===3 && parts.every(p=>p.sector))return parts;
  }catch{return;}
}

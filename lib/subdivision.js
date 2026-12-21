import { chunks } from './iff.js';

// Some managed meshes use a Loop stencil for position and a linear stencil
// for texture coordinates. On a long, thin triangle this can pull a straight
// trim band into a zigzag or even reverse a face. Keep all the HD streams
// and indexing. Reconstruct positions only on the same verified subdivision
// that produced the UVs. Callers select the affected assets, never a client.
const midpoints=[1,5,2];
const strides=new Map([
  [0x1105,32],[0x110d,36],[0x5205,40],[0x520d,44],
  [0xd205,48],[0xd20d,52],[0x15305,48],[0x1530d,52],
  [0x35305,56],[0x3530d,60],[0x55405,56],[0x5540d,60],[0x355505,72],[0x35550d,76]
]);
function streams(mesh){
  if(!Buffer.isBuffer(mesh) || mesh.length<12 ||
     mesh.toString('ascii',0,4)!=='FORM' || mesh.toString('ascii',8,12)!=='MESH' ||
     mesh.readUInt32BE(4)!==mesh.length-8)return;
  const sets=[];
  let type,header,vertices;
  chunks(mesh,(t,b,p,form)=>{
    if(form||!p.includes('SPS '))return;
    if(t==='INFO' && p.includes('VTXA'))header=b;
    else if(t==='INFO' && b.length>=5)type=b.readUInt32LE();
    else if(t==='DATA' && p.includes('VTXA'))vertices=b;
    else if(t==='INDX'){
      const count=header?.readUInt32LE(4), flags=header?.readUInt32LE();
      const stride=strides.get(flags), bytes=p.at(-1)==='0000'?4:2;
      const n=b.readUInt32LE();
      let set;
      if(type===9 && count>0 && count<=65535 && stride && vertices?.length===stride*count &&
         n>0 && n%3===0 && n<=3*1024*1024 && b.length===4+bytes*n){
        const ids=new Uint16Array(n);
        for(let i=0;i<n;i++){
          const id=b.readUIntLE(4+i*bytes,bytes);
          if(id>=count)throw Error('Bad vertex reference');
          ids[i]=id;
        }
        const uv=(flags&8)?28:24;
        let pairs=1;
        while(pairs<((flags>>>8)&15) && ((flags>>>(12+2*pairs))&3)===1)pairs++;
        set={ids,count,vertices,stride,uv,pairs};
      }
      sets.push(set);
      type=header=vertices=undefined;
    }
  });
  return sets;
}

// For each parent (a,b,c) the four child triangles must be
// (a,ab,ca), (ab,b,bc), (ca,bc,c), (ab,bc,ca). Renumbering is harmless.
function coarsen(ids){
  if(ids.length%12)return;
  const parents=new Uint16Array(ids.length/4);
  for(let j=0;j<ids.length;j+=12){
    const ab=ids[j+1], ca=ids[j+2], bc=ids[j+5];
    if(ids[j+3]!==ab || ids[j+6]!==ca || ids[j+7]!==bc ||
       ids[j+9]!==ab || ids[j+10]!==bc || ids[j+11]!==ca)return;
    parents[j/4]=ids[j];
    parents[j/4+1]=ids[j+4];
    parents[j/4+2]=ids[j+8];
  }
  return parents;
}
function realign(base,hd){
  if(!base||!hd)return false;
  const depth=hd.ids.length/base.ids.length;
  if(depth!==4 && depth!==16)return false;
  const ladder=[hd.ids];
  for(let n=depth;n>1;n/=4){
    const parents=coarsen(ladder[0]);
    if(!parents)return false;
    ladder.unshift(parents);
  }
  const size=3+2*Math.min(base.pairs,hd.pairs);
  const work=new Float32Array(size),seen=new Uint8Array(hd.count);
  const values=new Float32Array(hd.count*size);
  function claim(k){
    const at=hd.stride*k;
    for(let d=0;d<size;d++){
      const actual=hd.vertices.readFloatLE(at+(d<3?d*4:hd.uv+(d-3)*4));
      if(!Number.isFinite(work[d]) || !Number.isFinite(actual) ||
         (d>=3 && Math.abs(actual-work[d])>1e-5) ||
         (seen[k] && Math.abs(values[k*size+d]-work[d])>1e-5))return false;
    }
    values.set(work,k*size);
    seen[k]=1;
    return true;
  }
  for(let j=0;j<base.ids.length;j++){
    const at=base.stride*base.ids[j];
    for(let d=0;d<size;d++)work[d]=base.vertices.readFloatLE(at+(d<3?d*4:base.uv+(d-3)*4));
    if(!claim(ladder[0][j]))return false;
  }
  for(let l=1;l<ladder.length;l++){
    const ids=ladder[l];
    for(let j=0;j<ids.length;j+=12){
      for(let edge=0;edge<3;edge++){
        const a=ids[j+edge*4]*size,b=ids[j+((edge+1)%3)*4]*size;
        for(let d=0;d<size;d++)work[d]=(values[a+d]+values[b+d])*.5;
        if(!claim(ids[j+midpoints[edge]]))return false;
      }
    }
  }
  for(let i=0;i<hd.count;i++)if(seen[i]){
    for(let d=0;d<3;d++)hd.vertices.writeFloatLE(values[i*size+d],i*hd.stride+4*d);
  }
  return true;
}

export function correctSubdivision(base,hd,subsets){
  try{
    if(!Buffer.isBuffer(hd))return;
    const original=streams(base), result=Buffer.from(hd), target=streams(result);
    if(!original?.length || target?.length!==original.length)return;
    const slots=subsets===undefined?target.map((_,i)=>i):subsets;
    if(!Array.isArray(slots)||!slots.length||new Set(slots).size!==slots.length)return;
    for(const i of slots){
      if(!Number.isInteger(i) || !realign(original[i],target[i]))return;
    }
    return result;
  }catch{return;}
}

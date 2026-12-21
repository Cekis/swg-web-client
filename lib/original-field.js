import {createHash} from 'node:crypto';
import {chunks} from './iff.js';

// Source PS2 trees and stones, restricted by the server's tree: registry.
// Both techniques read MAIN at sampler 0, no per-vertex color or gloss.
// The blended one tests against A000, with depth testing but no depth writes.
const passes=new Map([
  ['effect/a_simple.eft',['a_simple',false,'883d8493d89906f620e849da19922a716380cd1673d45e8638b9c82c1e9c0bfc']],
  ['effect/a_alpha.eft',['a_alpha',true,'4b89d12098adb63f9582aee765d80400dc81a824a32da1c6f127481452385f58']]
]);
const path=b=>b.toString('latin1').split('\0')[0].replaceAll('\\','/').toLowerCase();

export function originalFieldSurface(shader,vertices,count,flags,read,register){
  const stride=flags===0x1105?32:flags===0x110d?36:0;
  if(!stride || !Number.isInteger(count) || count<1 || count>65535 ||
     !Buffer.isBuffer(vertices) || vertices.length!==count*stride ||
     !Buffer.isBuffer(shader) || shader.toString('ascii',8,12)!=='SSHT')return;
  let effect,main,mat,tag,slot,uv;
  try {
    chunks(shader,(k,b,p,form)=>{
      if(form)return;
      if(k==='NAME'&&p.length===2){
        if(effect)throw Error('Duplicate field effect');
        effect=path(b);
      }else if(p.includes('TXM ')){
        if(k==='DATA'){
          if(slot||main||b.toString('ascii',0,4)!=='NIAM')throw Error('Unexpected field slot');
          slot=true;
        }else if(k==='NAME'){
          if(!slot||main)throw Error('Ambiguous MAIN');
          main=path(b);slot=false;
        }
      }else if(k==='TAG '&&p.includes('MATS')){
        tag=b.toString('ascii',0,4);
      }else if(k==='MATL'&&p.includes('MATS')){
        if(mat||tag!=='NIAM'||b.length!==68)throw Error('Unexpected field MATL');
        mat=b;
      }else if(p.at(-1)==='TCSS'){
        if(uv || b.length!==5 || b.toString('ascii',0,4)!=='NIAM'||b[4]!==0)throw Error('Unexpected field UV');
        uv=true;
      }
    });
    const role=passes.get(effect);
    if(!role||!uv||!mat||!/^texture\/[a-z0-9_]+\.dds$/.test(main))return;
    const [family,blend,digest]=role;
    const values=Array.from({length:17},(_,i)=>mat.readFloatLE(i*4));
    if(!values.every(Number.isFinite)||!values.slice(0,8).every(x=>x===1)||
       !values.slice(9,12).every(x=>x===0))return;
    const bytes=read(effect);
    if(!bytes||createHash('sha256').update(bytes).digest('hex')!==digest)return;
    // Some roots have a packed color after N. The checked technique does
    // not consume it. Read N from the same offset at either stride.
    const stream=Buffer.alloc(3*count);
    // Two opposing triangles at the end of one L2 branch have four
    // authored zero normals. Keep them zero only on this exact stream.
    let zero=false;
    for(let i=0;i<count;i++){
      const at=i*stride+12;
      const n=[vertices.readFloatLE(at),vertices.readFloatLE(at+4),-vertices.readFloatLE(at+8)];
      const length=Math.hypot(...n);
      if(length===0)zero=true;
      else if(!(Math.abs(length-1)<.02))return;
      n.forEach((x,k)=>stream.writeInt8(Math.max(-127,Math.min(127,Math.round(x*127))),3*i+k));
    }
    if(zero && createHash('sha256').update(vertices).digest('hex')!==
       '8029857c82599eb307665cb97809e801f2e3772e9a78481f72406e67369ea586')return;
    const basis=stream.toString('base64');
    const texture=register(main);
    if(texture)return {texture,basis,blend,cutout:false,fieldSurface:{family,bump:false,...(zero && {zeroBranch:true})}};
  }catch{return;}
}

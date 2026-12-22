// Only these effects sample an RGB tangent normal through NRML on the MAIN UV.
// CNRM, tiled detail and masks have different semantics.
import { chunks } from './iff.js';
const asBuffer = v => {
  if (!(v instanceof Uint8Array)) return undefined;
  try {
    return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  } catch { return undefined; }
};
const validCount = n => Number.isInteger(n) && n >= 1 && n <= 65535;
const walls = new Set(['w2_c_simple_bump','w2_c_detail_bump']);
const clothing = new Set(['h_color2_specmap_bump','h_color2_specmap_bump_aniso','h_specmap_bump','h_simple_bump','h_color2_bump']);
const key = b => b.toString('latin1').split('\0',1)[0].replaceAll('\\','/').toLowerCase();

export function normalName(shader, tangentSet, skinned) {
  shader = asBuffer(shader);
  if (!shader) return;
  const uv=new Map(), maps=new Map();
  let effect, slot, bad=false;
  try {
    chunks(shader,(tag,b,p,form)=>{
      if(form)return;
      if(p.at(-1)==='TCSS' && tag==='0000'){
        if(b.length%5)bad=true;
        for(let i=0;i+5<=b.length;i+=5){
          const channel=b.toString('latin1',i,i+4);
          if(uv.has(channel))bad=true;
          uv.set(channel,b[i+4]);
        }
      }else if(p.includes('TXM ')){
        if(tag==='DATA' && b.length>=4)slot=b.toString('latin1',0,4);
        if(tag==='NAME'){
          if(!slot || maps.has(slot))bad=true;
          maps.set(slot,key(b));
          slot=undefined;
        }
      }else if(tag==='NAME' && p.at(-2)==='SSHT'){
        if(effect)bad=true;
        effect=key(b).match(/^effect\/(\w+)\.eft$/)?.[1];
      }
    });
  } catch { return; }
  if(bad || !(skinned?clothing:walls).has(effect) ||
      uv.get('NIAM')!==0 || uv.get('LMRN')!==0 || uv.get('3TOD')!==tangentSet)return;
  const normal=maps.get('LMRN'), main=maps.get('NIAM');
  if(!main?.endsWith('.dds') || !normal?.startsWith('texture/') || !normal.endsWith('.dds') || normal===main)return;
  return normal;
}

// Signed normalized bytes, seven per vertex. The Three scene reflects Z.
// The cross product changes sign under this reflection, so negate w as well.
function write(out,i,n,a,t,b) {
  if(a+12>n.length || b+16>t.length)return false;
  const x=n.readFloatLE(a), y=n.readFloatLE(a+4), z=n.readFloatLE(a+8);
  const u=t.readFloatLE(b), v=t.readFloatLE(b+4), r=t.readFloatLE(b+8), w=t.readFloatLE(b+12);
  if(!(Math.abs(w)===1 && Math.abs(x*x+y*y+z*z-1)<0.05 && Math.abs(u*u+v*v+r*r-1)<0.05 &&
      Math.abs(x*u+y*v+z*r)<0.1))return false;
  const snorm=k=>Math.max(-127,Math.min(127,Math.round(k*127)));
  out.set([snorm(x),snorm(y),snorm(-z),snorm(u),snorm(v),snorm(-r),-w*127],i*7);
  return true;
}

// XYZ, N, color0, UV0, [UV1 detail], four-component DOT3.
export function staticFrame(vertices,count,flags,binding) {
  vertices=asBuffer(vertices);
  const set=flags===0xd20d?1:flags===0x3530d?2:0;
  const stride=44+8*set;
  if(!set || !vertices || !validCount(count) || typeof binding!=='function' || vertices.length!==stride*count)return;
  const normal=binding(set);
  if(!normal)return;
  const out=Buffer.alloc(count*7);
  for(let i=0;i<count;i++)if(!write(out,i,vertices,i*stride+12,vertices,(i+1)*stride-16))return;
  return {normal,basis:out.toString('base64')};
}

export function skinFrame(fields,section,count) {
  if(!fields || typeof fields!=='object' || !section || typeof section!=='object' || !validCount(count))return;
  const n=asBuffer(fields.NORM), t=asBuffer(fields.DOT3);
  const ni=asBuffer(section.NIDX), ti=asBuffer(section.DOT3), info=asBuffer(section.TXCI);
  if(!n || !t || t.length<4 || n.length%12 || t.length!==4+16*t.readUInt32LE(0) ||
      ni?.length!==count*4 || ti?.length!==count*4 || info?.length!==8 ||
      info.readUInt32LE(0)!==1 || info.readUInt32LE(4)!==2)return;
  const out=Buffer.alloc(count*7);
  for(let i=0;i<count;i++)if(!write(out,i,n,12*ni.readUInt32LE(i*4),t,4+16*ti.readUInt32LE(i*4)))return;
  return out.toString('base64');
}

// These prop layouts have no baked vertex color. The chest has only N and
// UV0, so it sends three signed bytes and never invents a tangent.
export function propFrame(vertices,count,terminal,spareUV=false) {
  if(spareUV && !terminal)return;
  vertices=asBuffer(vertices);
  const stride=spareUV?56:terminal?48:32;
  if(!vertices || !validCount(count) || vertices.length!==count*stride)return;
  const out=Buffer.alloc(count*(terminal?7:3));
  for(let i=0;i<count;i++){
    const start=i*stride+12;
    if(terminal){
      if(!write(out,i,vertices,start,vertices,(i+1)*stride-16))return;
    }else{
      const x=vertices.readFloatLE(start),y=vertices.readFloatLE(start+4),z=vertices.readFloatLE(start+8);
      if(!(Math.abs(x*x+y*y+z*z-1)<0.05))return;
      const snorm=k=>Math.max(-127,Math.min(127,Math.round(k*127)));
      out.set([snorm(x),snorm(y),snorm(-z)],i*3);
    }
  }
  return out.toString('base64');
}

import { chunks } from './iff.js';

const u8Proto=Object.getPrototypeOf(Uint8Array.prototype);
const u8Tag=Object.getOwnPropertyDescriptor(u8Proto,Symbol.toStringTag).get;
const u8Buf=Object.getOwnPropertyDescriptor(u8Proto,'buffer').get;
const u8Off=Object.getOwnPropertyDescriptor(u8Proto,'byteOffset').get;
const u8Len=Object.getOwnPropertyDescriptor(u8Proto,'byteLength').get;
const asBuffer=v=>{
  if(Buffer.isBuffer(v))return v;
  if(!ArrayBuffer.isView(v)||u8Tag.call(v)!=='Uint8Array')return undefined;
  try{return Buffer.from(u8Buf.call(v),u8Off.call(v),u8Len.call(v));}catch{return undefined;}
};

function nameOf(b,offset=0){
  const end=b.indexOf(0,offset);
  return end<0 ? '' : b.toString('latin1',offset,end).toLowerCase().replaceAll('\\','/');
}

// Determine blend by shader effect, never by DDS name or filename tokens.
// Packed L2 leaves and bark can share a DDS. An _a1 suffix can mean a variant.
export function treeMaterial(shader,expectedMain) {
  shader=asBuffer(shader);
  if(!shader || shader.length<12 || shader.length>65536 ||
     shader.toString('ascii',0,4)!=='FORM' || shader.readUInt32BE(4)!==shader.length-8 ||
     shader.toString('ascii',8,12)!=='SSHT')return;
  let effect,slot,main;
  try{
    chunks(shader,(tag,b,p,form)=>{
      if(form)return;
      if(tag==='NAME'&&p.length===2){
        if(effect)throw Error('Multiple effects');
        effect=nameOf(b);
      }
      if(p.includes('TXM ')){
        if(tag==='DATA' && b.length>=4)slot=b.toString('ascii',0,4);
        if(tag==='NAME'){
          if(!slot)throw Error('Unexpected texture name');
          if(slot==='NIAM'){
            if(expectedMain&&main!==undefined)throw Error('Multiple MAIN textures');
            main=nameOf(b);
          }
          slot=undefined;
        }
      }
    });
  }catch{return;}
  if(!main?.endsWith('.dds')||(expectedMain&&main!==expectedMain))return;
  switch(effect){
    case 'effect/a_alpha.eft':
    case 'effect/a_alpha_bump.eft':
      return {blend:true,cutout:false};
    case 'effect/a_simple.eft':
    case 'effect/a_simple_bump.eft':
      return {blend:false,cutout:false};
  }
}

// Ordinary world objects do not enter the field's dedicated tree renderer.
// These HD sheets still require their own authored transparency and have
// no baked light unless VTXA explicitly supplies a diffuse color.
export function windsweptSurface(source,name,shader,main,flags) {
  if(source!=='appearance/decd_windswept.apt'||typeof name!=='string'||!Number.isInteger(flags))return;
  const leaf=/^shader\/w2a_(decd_windswept_(?:leaf[25]|branch[345]))_aa7_ab_t1\.sht$/.exec(name);
  const bark=name==='shader/w2_decd_windswept_bark_as8.sht';
  if(!leaf&&!bark)return;
  const expected=bark?'texture/decd_windswept_bark.dds':'texture/'+leaf[1]+'.dds';
  if(main!==expected || treeMaterial(shader,expected)?.blend!==!!leaf)return;
  return {...(leaf&&{blend:true}),...(!(flags&8)&&{neutralFoliage:true})};
}

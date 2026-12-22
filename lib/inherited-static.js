import { createHash } from 'node:crypto';
import { chunks } from './iff.js';

// These two static objects override neither appearance nor portal. Their
// shared template owns both. Do not interpret an arbitrary DERV as a model.
const plants=new Map([
  [1,['ee5f76516d7552713bc408dd255c70b801485e65193b50966740be7b40e7f777',
      '940190e65fe1e9efb5a9cc7b8dc086889694f89590df8cf7d6ef5e76295474ec',
      '58f5db8f500b4ab2582be88c3425f413ef45915de0f6be2e8ae59548e9bc6822']],
  [2,['d3120a38b7c4fbb283073fc453f3c3cd70e2b2882aaaec6914006e385c9cf02e',
      'b4767a82ec2052cef3653d39bc9547e2ab0bccd5df38134bc1ccc1283288f53e',
      'eb6d8a5a66a6d95a54931417218d5ac50b0c3d99f958b5b9e7b168cd5ef76937']]
]);

const u8Proto=Object.getPrototypeOf(Uint8Array.prototype);
const u8Tag=Object.getOwnPropertyDescriptor(u8Proto,Symbol.toStringTag).get;
const u8Buf=Object.getOwnPropertyDescriptor(u8Proto,'buffer').get;
const u8Off=Object.getOwnPropertyDescriptor(u8Proto,'byteOffset').get;
const u8Len=Object.getOwnPropertyDescriptor(u8Proto,'byteLength').get;
const asBuffer=v=>{
  if(!ArrayBuffer.isView(v)||u8Tag.call(v)!=='Uint8Array')return undefined;
  try{return Buffer.isBuffer(v)?v:Buffer.from(u8Buf.call(v),u8Off.call(v),u8Len.call(v));}
  catch{return undefined;}
};
function check(ok){if(!ok)throw Error('Unsupported static template');}
function matches(b,expected){
  b=asBuffer(b);
  return Boolean(b&&b.length<=4096&&createHash('sha256').update(b).digest('hex')===expected);
}
function name(b){
  check(b.length>1&&b.length<=220&&b.indexOf(0)===b.length-1);
  return b.toString('latin1',0,b.length-1);
}

// Only the installed STAT/SHOT v7 layout. StringParam NONE means unloaded.
// SINGLE, even an empty value, is a local override. Do not inherit it.
export function staticFields(b){
  try{
    b=asBuffer(b);
    check(b&&b.length>=12&&b.length<=4096&&b.readUInt32BE(4)===b.length-8);
    const forms=[],parents=[],fields=new Map();
    let count;
    chunks(b,(tag,data,path,form)=>{
      const p=path.join('/');
      if(form){forms.push((p?p+'/':'')+tag);return;}
      if(p==='STAT/DERV'||p==='STAT/SHOT/DERV'){
        check(tag==='XXXX'&&parents.length===(p==='STAT/DERV'?0:1));
        const parent=name(data);
        check(/^object\/static\/structure\/[a-z0-9_]+\/shared_[a-z0-9_]+\.iff$/.test(parent));
        parents.push(parent);
      }else if(p==='STAT/0000'){
        check(tag==='PCNT'&&data.length===4&&data.readUInt32LE()===0);
      }else{
        check(p==='STAT/SHOT/0007');
        if(tag==='PCNT'){
          check(count===undefined&&data.length===4);
          count=data.readUInt32LE();return;
        }
        const end=data.indexOf(0);
        check(tag==='XXXX'&&count!==undefined&&end>0&&end+1<data.length);
        const n=data.toString('latin1',0,end);
        check(!fields.has(n));
        fields.set(n,data.subarray(end+1));
      }
    });
    check(forms.join(' ')==='STAT STAT/DERV STAT/0000 STAT/SHOT STAT/SHOT/DERV STAT/SHOT/0007');
    check(fields.size===count&&parents.length===2&&parents[0]===parents[1]);
    function str(key){
      const v=fields.get(key);
      check(v);
      if(v[0]===0){check(v.length===1);return null;}
      check(v[0]===1&&v.indexOf(0,1)===v.length-1);
      return v.toString('latin1',1,v.length-1);
    }
    return {parent:parents[0],appearance:str('appearanceFilename'),portal:str('portalLayoutFilename')};
  }catch{return;}
}

// One checked hop. A repeated node, unresolved parent, particle, inherited
// portal, mixed client version or missing archive link keeps the old result.
export function inheritedStatic(template,child,read){
  if(typeof read!=='function')return;
  const match=typeof template==='string'&&/^object\/static\/structure\/naboo\/shared_planter_naboo_theed_style_([12])\.iff$/.exec(template);
  if(!match||match[0]!==template)return;
  try{
    const id=match[1], [first,second,asset]=plants.get(Number(id));
    if(!matches(child,first))return;
    const local=staticFields(child);
    const parent='object/static/structure/general/shared_planter_generic_style_'+id+'.iff';
    if(!local||local.parent!==parent||local.appearance!==null||local.portal!==null)return;
    const b=read(parent);
    if(!matches(b,second))return;
    const base=staticFields(b);
    const path='appearance/mun_all_imprv_planter_s0'+id+'.apt';
    if(!base||base.parent===template||base.parent===parent||base.appearance!==path||base.portal!=='')return;
    if(matches(read(path),asset))return path;
  }catch{return;}
}

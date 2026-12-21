// Native portal environments are a separate 13-column DTII/0001 table.
// Parse only the known layout. Audio and environment paths never leave the reader.
import {chunks} from './iff.js';

export const interiorTable = 'datatables/interior/interior.iff';

export function readInteriorFog(table) {
  if(!Buffer.isBuffer(table)||table.length<32||table.length>2*1024*1024)return;
  try{
    const fields=new Map();
    chunks(table,(tag,b,p,form)=>{
      if(form)return;
      if(p.join('/')!=='DTII/0001'||fields.has(tag))throw Error('Layout');
      fields.set(tag,b);
    });
    const cols=fields.get('COLS'),types=fields.get('TYPE'),rows=fields.get('ROWS');
    if(!cols||!types||!rows||cols.readUInt32LE(0)!==13)return;
    const names=cols.toString('latin1',4).split('\0'), desc=types.toString('latin1').split('\0');
    if(names.length!==14||desc.length!==14||names[0]!=='PobName'||names[1]!=='Cell Name'||
       names.slice(6,11).join(',')!=='Fog Enabled,Fog Density,Fog Color R,Fog Color G,Fog Color B'||
       desc.slice(0,13).map(v=>v[0]).join('')!=='ssssssIffffse')return;
    const count=rows.readUInt32LE(0);
    if(count>4096)return;
    let at=4;
    function string(){
      const end=rows.indexOf(0,at);
      if(end<at||end-at>1024)throw Error('Missing string');
      const value=rows.toString('latin1',at,end);at=end+1;return value;
    }
    const blocks=new Map();
    for(let i=0;i<count;i++){
      const building=string(),cell=string();
      for(let j=0;j<4;j++)string();
      const flag=rows.readInt32LE(at),density=rows.readFloatLE(at+4);
      const color=[8,12,16].map(n=>rows.readFloatLE(at+n));
      if((flag!==0&&flag!==1)||!Number.isFinite(density)||density<0||!color.every(Number.isFinite))return;
      // One integer and four floats precede the path in the shipped table.
      // Retain the padded fog-only layout for older abbreviated tables.
      const named=names[11]==='Environment Map (dds)' && names[12]==='Room Type';
      at+=named?20:24;
      const path=string().replaceAll('\\','/').toLowerCase();at+=4;
      const environment=named&&/^texture\/env_[a-z0-9_]+\.dds$/.test(path)?path:undefined;
      const key=building+'_'+cell;
      if(!blocks.has(key))blocks.set(key,{enabled:!!flag,density,color,environment});
    }
    if(at!==rows.length)return;
    return (ref,cell,register)=>{
      const pob=typeof ref==='string' && ref.replaceAll('\\','/').split('/').at(-1).replace(/\.pob$/i,'');
      if(!pob||typeof cell!=='string')return;
      const fog=blocks.get(pob+'_'+cell)??blocks.get(pob+'_default')??blocks.get('default_default');
      if(!fog)return;
      const {enabled,density,color,environment}=fog;
      const id=environment && register?.(environment);
      return {enabled,density,color:color.slice(),...(id && {environment:id})};
    };
  }catch{return;}
}

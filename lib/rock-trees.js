// Private, opt-in HD operator media. This index never joins VisualMounts or
// Assets.file(), including when the same basename exists in another family.
import {constants,openSync,closeSync,fstatSync,readFileSync,readSync,realpathSync,lstatSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import {readTree} from './visual-mounts.js';

const hash=b=>createHash('sha256').update(b).digest('hex');
const pins=[
  ['pbr_orm_sidecar_manifest.json','f370e214183cf77eb0a43f7c01d7716a5bd02ef94b439fe45ae589d3ebc4c457'],
  ['pbr_orm_manifest.json','62b97864ab2a50ae7a4581469a9a6283abd3653c9105ef0559cfe2140afa31e4'],
  ['pbr_eye_manifest.json','fff6f3e9f2d8ce13c269d6d90f3ee2e4747c9d4327805550cb5a42bec5b0f9fa'],
  ['pbr_materials_measured_w11.json','ab3d0935183d2771b7c90e3c2c49b6a3b90a596244b793c2d892330d31e6d939']
];
const release='7f1e8f516ecc676cdf575e646a2b7326dd5546e56283e27b3518612cb8320c5f';
const stamp=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':');
const requireValid=ok=>{if(!ok)throw Error('Unverified optional HD rock package');};

function opened(path,limit,body){
  requireValid(isAbsolute(path)&&realpathSync(path)===path);
  const before=lstatSync(path,{bigint:true});
  requireValid(before.isFile()&&before.size>0n&&before.size<=limit);
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    const id=stamp(before);
    requireValid(id===stamp(fstatSync(fd,{bigint:true})));
    const result=body(fd,id,Number(before.size));
    requireValid(id===stamp(fstatSync(fd,{bigint:true}))&&id===stamp(lstatSync(path,{bigint:true})));
    return result;
  }finally{closeSync(fd);}
}

function mount(root,seal,records){
  // The offline verifier hashes all 19.56 GiB. Bind each local file to that
  // operator receipt and independently rehash every selected member here.
  const checked=opened(seal,16384,fd=>JSON.parse(readFileSync(fd,'utf8')));
  requireValid(checked.version===1&&checked.root===root&&Object.keys(checked.files).length===10);
  const [pack,orm,eyes,families]=pins.map(([name,sha])=>opened(join(root,name),16*1024*1024,fd=>{
    const bytes=readFileSync(fd);
    requireValid(hash(bytes)===sha);
    return JSON.parse(bytes);
  }));
  const inventory=[...pins,...pack.shards.map(s=>[s.filename,s.sha256])];
  requireValid(hash(inventory.map(([name,sha])=>sha+'  '+name+'\n').join(''))===release);
  requireValid(pack.shards.length===10&&pack.format==='EERT5000'&&orm.format==='DXT5'&&
    orm.items.length===18468&&families.total_orm_textures===18468&&eyes.dds_count===152);
  const entries=new Map(orm.items.map(x=>[x.orm_vpath,x.dds_bytes]));
  for(const e of eyes.items){
    entries.set(e.iris_nh_vpath,e.iris_nh_bytes);
    entries.set(e.normal_vpath,e.normal_bytes);
  }
  requireValid(entries.size===18620);
  const wanted=new Map();
  for(const {stem,orm:sha} of records){
    const path='texture/pbr/orm/'+stem+'_d_orm.dds';
    const item=orm.items.find(x=>x.orm_vpath===path);
    requireValid(item?.family==='stone'&&item.vpath==='texture/'+stem+'_d.dds'&&
      item.width===2048&&item.height===2048&&item.mips===12&&item.dds_bytes===5592560);
    wanted.set(path,{stem,sha});
  }
  requireValid(wanted.size===4);
  const sheets=new Map();
  for(const shard of pack.shards){
    const {filename,bytes,files,sha256}=shard;
    const pin=checked.files[filename];
    requireValid(shard.verify_tre.ok&&pin?.sha===sha256);
    opened(join(root,filename),bytes,(fd,id,size)=>{
      requireValid(id===pin.stamp&&size===bytes);
      const rows=readTree(fd,filename,size,0,16*1024*1024);
      requireValid(rows.size===files);
      for(const [name,row] of rows){
        requireValid(!row.deleted&&entries.get(name)===row.length&&entries.delete(name));
        const record=wanted.get(name);
        if(!record)continue;
        const data=Buffer.alloc(row.packed);
        requireValid(readSync(fd,data,0,row.packed,row.offset)===row.packed);
        const dds=row.method===2?inflateSync(data,{maxOutputLength:row.length}):data;
        requireValid(dds.length===5592560&&hash(dds)===record.sha);
        sheets.set(record.stem,dds);
      }
    });
  }
  requireValid(!entries.size&&sheets.size===4);
  return sheets;
}

// Read once in the existing decoding worker, only after the first exact
// material match. Failure disables the entire cohort for this reader.
export function rockArchiveReader(root,seal,records){
  let checked=false,sheets;
  return stem=>{
    if(!checked){
      checked=true;
      try{sheets=mount(root,seal,records);}catch{return;}
    }
    return sheets?.get(stem);
  };
}

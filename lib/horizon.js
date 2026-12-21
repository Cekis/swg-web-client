// Optional revision 1 native quadtree capture. Filenames are local server
// inputs. No disk path, shader stem or node identifier comes from the peer.
import {createHash} from 'node:crypto';
import {lstat,open} from 'node:fs/promises';
import {join} from 'node:path';
import {families,material,selectLayers,ramp} from './terrain-layers.js';

const header=64,stride=272,maxTiles=65536;
const dx=[1,0,0,1,2,2,2,1,0],dz=[1,1,2,2,2,1,0,0,0];
const check=(ok,key)=>{if(!ok)throw Error('Invalid Rori horizon '+key)};
async function stat(path){
  try{return await lstat(path)}catch(error){if(error.code!=='ENOENT')throw error}
}
async function read(path,limit){
  const info=await stat(path);
  check(info?.isFile()&&info.size>0&&info.size<=limit,'size');
  const file=await open(path,'r');
  try{
    const bytes=await file.readFile();
    check(bytes.length===info.size,'short read');
    return bytes;
  }finally{await file.close()}
}
function validate(bytes,log,capture){
  check(bytes.length>=header&&bytes.readUInt32LE(0)===0x3434484f&&bytes.readUInt32LE(4)===1,'signature');
  const u=i=>bytes.readUInt32LE(i),s=i=>bytes.readInt32LE(i),f=i=>bytes.readFloatLE(i);
  const frame=u(8),sectors=u(12),count=u(16),base=u(20),across=u(24),total=u(28),far=f(56);
  check(frame&&(!capture.radial||capture.radial.frame===frame)&&count&&count<=maxTiles&&
    bytes.length===header+stride*count&&sectors>0&&sectors<=16384&&[1,2,4].includes(across)&&
    [8,16,32].includes(base)&&base/across===4&&count<=sectors*across*across,'header');
  check([6325.6577,76.834,6422.0205,.9907255,-.0225498,-.1339941].every((v,i)=>
    Math.abs(f(32+i*4)-v)<(i<3?.02:.001))&&far>=192&&far<=16384&&Math.abs(f(60)-1.30899694)<.0002,'pose');
  const lines=log.toString('ascii').replace(/\r\n/g,'\n').split('\n');
  check(lines.pop()===''&&lines.length>=2&&lines.length<=28,'log');
  let prev=-1;
  for(const [k,line]of lines.entries()){
    const final=k===lines.length-1;
    const m=/^ofen-horizon-v1 status=(begin|progress|complete) frame=(\d+) sectors=(\d+) processed=(\d+) cells=(\d+) indices=(\d+) batches=(\d+) max_ms=\d+\.\d{4} far=(\d+\.\d{4})$/.exec(line);
    check(m&&m[1]===(final?'complete':k?'progress':'begin')&&+m[2]===frame&&+m[3]===sectors&&
      +m[4]>prev&&+m[4]<=sectors&&+m[5]<=count&&+m[6]<=total&&+m[7]<=1601&&
      Math.abs(+m[8]-far)<.001&&(!final||(+m[4]===sectors&&+m[5]===count&&+m[6]===total)),'completion');
    prev=+m[4];
  }
  const grid=new Map(),seen=new Set(),shared=new Map();
  let indices=0;
  for(let i=0,p=header;i<count;i++,p+=stride){
    const cx=s(p),cz=s(p+4),lod=s(p+8),x=s(p+12),z=s(p+16),span=u(p+20),flags=u(p+24);
    const n=bytes[p+28],sets=bytes[p+29],stitch=bytes[p+30],turns=bytes[p+31];
    check(lod>0&&lod<=2048&&!(lod&(lod-1))&&span===4*lod&&x>=-8192&&z>=-8192&&
      x+span<=8192&&z+span<=8192&&x%span===0&&z%span===0&&cx*base<=x&&x<(cx+lod)*base&&
      cz*base<=z&&z<(cz+lod)*base&&!(flags&~126),'sector');
    check([18,21,24].includes(n)&&sets>=1&&sets<=4&&!(turns&3)&&!(turns>>(sets*2))&&stitch<=15,'layout');
    const key=[x,z,span].join(',');
    check(!grid.has(key),'duplicate');
    grid.set(key,p);seen.add([cx,cz,lod].join(','));
    let mask=0,last=0;
    for(let j=0;j<24;j+=3){
      const a=p+68+j,b=bytes[a+1];
      if(j>=n){check(!bytes[a]&&!b&&!bytes[a+2],'padding');continue}
      check(!bytes[a]&&b>last&&b<=8&&bytes[a+2]===bytes[p+69+(j+3)%n],'indices');
      last=b;mask|=1<<(b-1);
    }
    check((mask&170)===170,'corner');indices+=n;
    for(let j=0,a=p+92;j<9;j++,a+=20){
      const y=f(a),normal=u(a+8),nx=(normal>>>20)-512,ny=(normal>>10&1023)-512,nz=(normal&1023)-512;
      check(y>-1000&&y<1000&&Math.abs(f(a+12))<1e6&&Math.abs(f(a+16))<1e6&&
        Math.abs(nx*nx+ny*ny+nz*nz-261121)<3000&&u(p+32+4*j)<=0xffffff,'pole');
      if(!j||mask&(1<<(j-1))){
        const px=x+dx[j]*span/2,pz=z+dz[j]*span/2,id=(px+8192)*16385+pz+8192;
        const prior=shared.get(id);
        check(prior===undefined||Math.abs(prior-y)<.002,'crack');
        shared.set(id,y);
      }
    }
  }
  check(indices===total&&seen.size<=sectors,'totals');
  for(const p of grid.values()){
    const x=s(p+12),z=s(p+16);
    for(let a=u(p+20)*2;a<=8192;a*=2){
      check(!grid.has([Math.floor(x/a)*a,Math.floor(z/a)*a,a].join(',')),'overlap');
    }
  }
  // Every primary 2 m cell needs an actual submitted fan. Do not fill holes.
  for(let x=6136;x<6520;x+=4)for(let z=6228;z<6614;z+=4){
    let span=4;
    while(span<=8192&&!grid.has([Math.floor(x/span)*span,Math.floor(z/span)*span,span].join(',')))span*=2;
    check(span<=8192,'near hole');
  }
  return {frame,far,count,indices,bytes,layers:capture.layers};
}
export async function loadHorizon(directory,capture){
  const path=join(directory,'rori-horizon.bin'),stamp=join(directory,'rori-horizon.log');
  check(!await stat(path+'.partial'),'partial');
  if(!await stat(path)){check(!await stat(stamp),'missing file');return}
  check(capture?.layers&&capture?.terrain?.size===193&&capture.terrain.step===2,'missing primary');
  const log=await read(stamp,16384),bytes=await read(path,header+stride*maxTiles);
  const manifest=join(directory,'record.sha');
  if(await stat(manifest)){
    const rows=(await read(manifest,4096)).toString('utf8').split(/\r?\n/);
    for(const [file,data] of [['rori-horizon.log',log],['rori-horizon.bin',bytes]]){
      const hash=createHash('sha256').update(data).digest('hex');
      check(rows.includes(hash+'  '+file),'manifest');
    }
  }
  const result=validate(bytes,log,capture);
  check((await read(stamp,16384)).equals(log)&&!await stat(path+'.partial'),'capture changed');
  return result;
}
// Admit only the measured Rori substrate set. The palette is encounter ordered,
// so IDs must come from the final near-first remap, never a fixed atlas slice.
// Operator mode 0 retains the original renderer. Modes 1/2/3 enable wet, fine
// or both, and 4 keeps the new lighting and masks without either surface term.
export function surveyBank(assets,materials,near,mode=process.env.SWG_RORI_TERRAIN??'3'){
  if(assets.edition!=='hd'||typeof mode!=='string'||!/^[1-4]$/.test(mode)||
     typeof assets.sourceFor!=='function'||!Number.isInteger(near)||near<3||near>20)return;
  const stems=['','_a1','_a2'].map(s=>'dirt_dath_redhilltran'+s);
  const ids=stems.map(stem=>materials.findIndex((row,i)=>i<near&&
    ['','_n','_spec'].every((suffix,k)=>assets.sourceFor(row[k])==='texture/'+stem+suffix+'.dds'))+1);
  if(ids.includes(0))return;
  const result={ids,mode:Number(mode)};
  const paths=stems.map(stem=>'texture/pbr/orm/'+stem+'_orm.dds');
  // An incomplete optional set must never suppress the original terrain.
  if(paths.every(path=>assets.hasCompanion?.(path)===true))
    result.orm=paths.map(path=>assets.register(path));
  return result;
}

const cache=new WeakMap();
export function compileHorizon(assets,horizon){
  if(!horizon)return;
  const {bytes:src,frame,count,far,indices,layers}=horizon;
  const hd=layers.edition==='hd';
  check(assets.edition===(hd?'hd':'historical'),'edition');
  if(cache.get(horizon)?.assets===assets)return cache.get(horizon).result;
  const groups=families(assets),materials=[],names=new Map();
  const register=path=>{
    check(path&&assets.sourceInfo(path,{indexedTexture:true}),'missing material');
    return assets.register(path);
  };
  const masks=['onequarter','onehalf','threequarter'].map(key=>register('texture/blnd_'+key+'.dds'));
  const cells=Buffer.alloc(Math.ceil(count/256)*256*8),data=Buffer.alloc(count*188);
  // Keep every material used by any triangle intersecting the original
  // survey in the close atlas. Only the remaining families can drop a mip.
  const nearby=new Set();
  let at=0,worldUV=true;
  for(let i=0,p=header;i<count;i++,p+=stride){
    const x=src.readInt32LE(p+12),z=src.readInt32LE(p+16),span=src.readUInt32LE(p+20);
    const words=Array.from({length:9},(_,j)=>src.readUInt32LE(p+32+j*4));
    const picks=selectLayers(words,groups,src.readUInt32LE(p+24),!hd);
    const a=i*8;
    check(picks.length===src[p+29],'material count');
    cells[a+4]=Math.log2(span);
    for(const [k,{child,mask,rotation}] of picks.entries()){
      if(!names.has(child.shader)){
        check(materials.length<72,'palette limit');
        names.set(child.shader,materials.push(material(assets,child.shader,register,hd)));
      }
      cells[a+k]=names.get(child.shader);
      if(hd&&x+span>6136&&x<6520&&z+span>6230&&z<6614)nearby.add(cells[a+k]);
      if(k){
        const turn=(src[p+31]>>(2*k))&3;
        check(turn===rotation/90,'mask rotation');
        cells[a+4+k]=turn*4+mask;
      }
    }
    // Omit UV0 only when it can be reconstructed bit for bit.
    data.writeInt16LE(x,at);data.writeInt16LE(z,at+2);data.writeUInt16LE(span,at+4);
    for(let j=0;j<src[p+28];j+=3)data[at+6]|=1<<(src[p+69+j]-1);
    let local=true,world=true;
    for(let j=0,b=p+92;j<9;j++,b+=20){
      const a=dx[j]*span/8,c=dz[j]*span/8;
      const u=src.readFloatLE(b+12),v=src.readFloatLE(b+16);
      if(u!==a||v!==span/4-c)local=false;
      if(u!==x/4+a||v!==-z/4-c)world=false;
      src.copy(data,at+8+j*12,b,b+12);
    }
    data[at+7]=local?0:world?1:2;
    if(!world||local)worldUV=false;
    at+=116;
    if(!local&&!world){
      for(let j=0,b=p+104;j<9;j++,b+=20)src.copy(data,at+j*8,b,b+8);
      at+=72;
    }
  }
  const result={v:hd?2:1,materials,masks,lights:ramp(assets),cells:cells.toString('base64'),
    horizon:{v:1,frame,far,count,indices,bytes:at,data:data.toString('base64',0,at)}};
  if(hd){
    check(nearby.size>0&&nearby.size<=20,'close material count');
    const order=[...nearby,...Array.from(names.values()).filter(id=>!nearby.has(id))];
    const index=new Uint8Array(materials.length+1);
    result.materials=order.map((id,i)=>{index[id]=i+1;return materials[id-1]});
    for(let k=0;k<count*8;k+=8)for(let j=0;j<4;j++)cells[k+j]=index[cells[k+j]];
    result.cells=cells.toString('base64');
    result.horizon.local=nearby.size;
    result.mipBudget=layers.mipBudget;
    const bank=worldUV&&surveyBank(assets,result.materials,nearby.size);
    if(bank)result.bank=bank;
  }
  cache.set(horizon,{assets,result});
  return result;
}

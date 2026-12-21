// Non-legacy ProceduralTerrainAppearance::createFlora. The collidable trees
// and rocks have their own baked 16 metre lattice, independent of the sliding
// near/far radial grids. Never resample these placements onto terrain height.
import {Reader,child,iffTree} from './generator.js';
import {chunks} from '../iff.js';
import {RandomGenerator} from './fractal.js';

const f=Math.fround;
function check(ok,where){if(!ok)throw Error('Invalid collidable flora '+where);}
function packed(form,size) {
  const header=child(form,'0000');
  const ctrl=child(header,'CNTL').data, data=child(header,'DATA').data;
  const w=ctrl.readInt32LE(0), h=ctrl.readInt32LE(4);
  const bits=ctrl.readInt32LE(8), minimum=ctrl.readInt32LE(12);
  check(w===size&&h===size&&bits>=0&&bits<=24&&
    data.length===Math.max(1,Math.ceil(w*h*bits/8)),'PIMP');
  // Avoid retaining the entire TRN through an IFF subarray.
  const bytes=Uint8Array.from(data);
  return key=>{
    const start=key*bits;
    let result=0;
    for(let i=0;i<bits;i++){
      const bit=start+i;
      result|=((bytes[bit>>>3]>>>(bit&7))&1)<<i;
    }
    return minimum+result;
  };
}
function families(group) {
  const list=new Map(), rows=child(group,'0008')?.kids;
  check(rows&&rows.length<=256,'FGRP');
  for(const row of rows){
    check(row.tag==='FFAM','FFAM');
    const r=new Reader(row.data), id=r.i32();
    r.str(); r.o+=3;
    const density=r.f32(), floats=r.i32()!==0, count=r.i32();
    check(id>0&&id<=255&&!list.has(id)&&count>=0&&count<=256,'family');
    const children=[];
    let total=0;
    for(let i=0;i<count;i++){
      const member=r.str().replaceAll('\\','/').toLowerCase();
      const weight=r.f32(), sway=r.i32()!==0, displacement=r.f32(), period=r.f32();
      const align=r.i32()!==0, scale=r.i32()!==0, lo=r.f32(), hi=r.f32();
      check(Number.isFinite(weight)&&weight>=0&&(!scale||(Number.isFinite(lo)&&Number.isFinite(hi)&&lo>=0&&lo<=hi)),'child');
      total=f(total+weight);
      children.push({member,weight,sway,displacement,period,align,scale,lo,hi});
    }
    check(r.o===row.data.length&&Number.isFinite(total),'FFAM length');
    list.set(id,{density,floats,total,children});
  }
  return list;
}

// CoordinateHash::hashTuple takes float bit patterns, including at negative
// coordinates. The family's weighted choice is quantized through a byte.
function mix(i) {
  i=(i+(i<<12))|0; i^=i>>>22;
  i=(i+(i<<4))|0; i^=i>>>9;
  i=(i+(i<<10))|0; i^=i>>>2;
  i=(i+(i<<7))|0; return (i^(i>>>12))>>>0;
}
function choose(group,x,z) {
  const floats=new Float32Array([Math.floor(x),Math.floor(z)]);
  const ints=new Uint32Array(floats.buffer);
  const hash=mix(mix(ints[0])^mix(ints[1]^0xa5a5a5a5));
  const unit=((hash+(hash>>>9))&0x7fffff)/8388608;
  let choice=f(f(Math.trunc(f(unit*255))/255)*group.total);
  for(const option of group.children){
    if(choice<=option.weight)return option;
    choice=f(choice-option.weight);
  }
  return group.children[0];
}

export async function loadFlora(readMember,path,terrain,exclusions) {
  const bytes=await readMember(path);
  check(bytes?.byteLength,'file');
  const [root]=iffTree(Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength));
  check(root?.tag==='PTAT'||root?.tag==='MPTA','type');
  const body=child(root,'0015');
  if(!body)return;
  const r=new Reader(child(body,'DATA').data);
  r.str();
  const width=r.f32(), chunk=r.f32(), tiles=r.i32(), size=width/16;
  check(width===terrain.info.mapWidth&&chunk===terrain.info.chunkWidth&&tiles===terrain.info.tilesPerChunk&&
    size>0&&size<=4096&&size%2===0,'dimensions');
  if(chunk>8)return;
  r.i32();r.f32();r.f32();r.str();r.f32();
  r.f32();r.f32();r.f32();
  const border=r.f32();
  check(border>=0&&border<=8,'tile border');
  const groups=families(child(child(child(body,'TGEN'),'0000'),'FGRP'));
  const pf=child(body,'PFPM');
  const family=packed(child(body,'PIMP'),size),height=packed(child(pf,'PIMP'),size);
  const resolution=child(child(pf,'0000'),'CNTL').data.readFloatLE();
  check(resolution>0&&Number.isFinite(resolution),'resolution');
  const half=size/2;
  function placement(tx,tz){
    const key=(tz+half)*size+tx+half, id=family(key);
    if(!id)return;
    const group=groups.get(id);
    check(group&&group.children.length,'family lookup');
    const rng=new RandomGenerator(key), draw=()=>f(f(rng.random())/2147483648);
    const coord=t=>f(t*16+f(f(draw()*f(16-f(2*border)))+border));
    const x=coord(tx),z=coord(tz);
    if(exclusions?.excluded(x,z))return;
    const item=choose(group,x,z);
    const yaw=f(draw()*f(2*Math.PI));
    const scale=item.scale?f(f(draw()*f(item.hi-item.lo))+item.lo):1;
    const y=f(height(key)*resolution);
    check(Number.isFinite(y),'height');
    const appearance='appearance/'+item.member;
    // A small number of authored slots name a particle emitter. Preserve
    // the child draw, never replace an unsupported emitter with another mesh.
    if(item.member.endsWith('.prt')||scale<=0)return;
    check(/^appearance\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:apt|lod|msh|cmp)$/.test(appearance),'appearance');
    return {key,position:[x,y,z],yaw,scale,appearance};
  }
  // One bounded world packet, in the same inclusive X/Z rectangle as statics.
  function near(x,z,range,clear){
    if(![x,z,range].every(Number.isFinite)||range<0||range>512)return [];
    const out=[];
    const low=v=>Math.max(-half,Math.ceil((v-range)/16)-1);
    const high=v=>Math.min(half-1,Math.floor((v+range)/16));
    for(let j=low(z);j<=high(z);j++)for(let i=low(x);i<=high(x);i++){
      const root=placement(i,j);
      if(!root)continue;
      const [px,py,pz]=root.position;
      if(Math.abs(px-x)<=range&&Math.abs(pz-z)<=range&&!clear?.(px,py,pz))out.push(root);
    }
    return out;
  }
  // The gateway supplies the currently instantiated outdoor objects, not
  // interior children. Send only existing model keys and native transforms.
  const resolvers=new WeakMap();
  function statics(assets,x,z,range,objects=[]) {
    if(!resolvers.has(assets))resolvers.set(assets,clearance(assets));
    const clear=resolvers.get(assets)(objects), result=[];
    for(const {position,yaw,scale,appearance} of near(x,z,range,clear)){
      const model=assets.register(appearance);
      if(model)result.push({model,position,rotation:[0,Math.sin(yaw*.5),0,Math.cos(yaw*.5)],scale});
    }
    return result;
  }
  return {near,statics};
}

// ClientClearCollidableFloraNotification reads the inherited SHOT scalar.
// A loaded zero clears an inherited radius. Never use the rendering sphere
// or lot width as a stand-in for a missing or stochastic property.
export function clearance(assets) {
  const cache=new Map();
  function radius(name,seen) {
    if(typeof name!=='string'||!/^object\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.iff$/.test(name) ||
       seen.has(name)||seen.size>=16)return;
    if(cache.has(name))return cache.get(name);
    seen.add(name);
    const b=assets.file(name);
    if(!b || b.length>1024*1024)return;
    let parent, param;
    chunks(b,(tag,d,p,form)=>{
      if(form||tag!=='XXXX'||p.at(-2)!=='SHOT')return;
      if(p.at(-1)==='DERV'){
        if(d.length<=256&&d.indexOf(0)===d.length-1)
          parent=d.toString('latin1',0,d.length-1).toLowerCase().replaceAll('\\','/');
      }else if(d.toString('latin1',0,17)==='clearFloraRadius\0')param=d.subarray(17);
    });
    let value;
    if(!param || (param.length===2&&param[0]===0)){
      value=parent?radius(parent,seen):0;
    }else if(param.length===6&&param[0]===1){
      const n=param.readFloatLE(2), op=String.fromCharCode(param[1]);
      if('+-=_'.includes(op)){
        const prior=parent?radius(parent,seen):0;
        const delta=op==='='||op==='_'?f(prior*f(n/100)):n;
        value=f(prior+((op==='-'||op==='_')?-delta:delta));
      }else if(op===' ')value=n;
    }
    if(!Number.isFinite(value))return;
    if(cache.size>=8192)cache.delete(cache.keys().next().value);
    cache.set(name,value);
    return value;
  }
  return objects=>{
    const areas=[];
    for(const item of objects){
      if(!item?.position || (item.parent && item.parent!=='0'))continue;
      const [x,,z]=item.position;
      if(!Number.isFinite(x)||!Number.isFinite(z))continue;
      let r;
      try{r=radius(item.template,new Set());}catch{continue;}
      if(r>0)areas.push([f(x),f(z),f(r*r)]);
    }
    return (x,y,z)=>areas.some(([a,b,r2])=>{
      const dx=f(x-a),dz=f(z-b);
      return f(f(dx*dx)+f(dz*dz))<r2;
    });
  };
}

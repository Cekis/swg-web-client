// SWG coordinates in metres. Non-survey terrain uses the A-C diagonal.
// Only the preview calls this. Never substitute this floor for a server cell.
export const terrainFamilies=Object.freeze(['grass','harddirt','mud','rock']);

// A captured fan extends from its middle pole to four corners and up to
// four edge midpoints. Stitching removes a midpoint, making the entire edge
// linear. All edges run horizontally, vertically or at 45 degrees on the
// shared 2 m lattice, so a height and diagonal bit suffice per walking cell.
// Decode only the original walking square. Distant sectors stay visual.
function fanFloor(packet){
  const {v,count,bytes,data}=packet;
  function requireFan(ok){if(!ok)throw new RangeError('Invalid field triangles')}
  requireFan(v===1&&Number.isInteger(count)&&count>0&&count<=65536&&Number.isInteger(bytes)&&
    bytes>=count*116&&bytes<=count*188&&typeof data==='string'&&data.length===Math.ceil(bytes/3)*4);
  const raw=atob(data);
  requireFan(raw.length===bytes);
  const unpacked=new Uint8Array(bytes);
  for(let j=0;j<bytes;j++)unpacked[j]=raw.charCodeAt(j);
  const src=new DataView(unpacked.buffer);
  const y=new Float64Array(193*193).fill(NaN),flips=new Uint8Array(192*192);
  const heights=new Float64Array(9);
  let at=0,points=0;
  for(let k=0;k<count;k++){
    requireFan(at+116<=bytes);
    const x=src.getInt16(at,true)-6328,z=src.getInt16(at+2,true)-6422;
    const span=src.getUint16(at+4,true),mask=src.getUint8(at+6),mode=src.getUint8(at+7);
    requireFan(span>=4&&span<=8192&&!(span&(span-1))&&!(x%2)&&!(z%2)&&(mask&170)===170&&mode<=2);
    const start=at+8;
    at+=mode===2?188:116;
    if(x>=192||z>=192||x+span<=-192||z+span<=-192)continue;
    for(let n=0;n<9;n++){
      heights[n]=src.getFloat32(start+n*12,true)-75;
      requireFan(Math.abs(heights[n])<1000);
    }
    for(let n=1;n<9;n+=2)if(!(mask&(1<<(n-1))))heights[n]=(heights[n===1?8:n-1]+heights[n+1])*.5;
    const right=x+span>=192?192:x+span-2;
    const top=z+span>=192?192:z+span-2;
    for(let b=Math.max(z,-192);b<=top;b+=2)for(let a=Math.max(x,-192);a<=right;a+=2){
      const u=(a-x)*2/span-1,w=(b-z)*2/span-1;
      const ax=Math.abs(u),az=Math.abs(w),i=(a+192)/2,j=(b+192)/2,index=i+j*193;
      requireFan(Number.isNaN(y[index]));
      const mid=ax>az?(u<0?1:5):(w<0?7:3),corner=u<0?(w<0?8:2):(w<0?6:4);
      y[index]=heights[0]*(1-Math.max(ax,az))+heights[mid]*Math.abs(ax-az)+heights[corner]*Math.min(ax,az);
      if(i<192&&j<192)flips[i+j*192]=(u<0)!==(w<0);
      points++;
    }
  }
  requireFan(at===bytes&&points===y.length);
  return {y,flips};
}

export function heightfield({size,step,samples,water=0,materials,layers}) {
  if(!Number.isInteger(size)||size<3||size>257||!(size%2)||![1,2,4,8].includes(step)
      ||samples?.length!==size*size||!Number.isFinite(water)
      ||!Array.from(samples).every(x=>Number.isFinite(x)&&Math.abs(x)<=8192))throw new RangeError('Invalid field');
  let flips;
  if(layers?.horizon){
    if(size!==193||step!==2||water!==0)throw new RangeError('Invalid native field bounds');
    ({y:samples,flips}=fanFloor(layers.horizon));
  }
  const half=(size-1)*step/2;
  const at=(i,j)=>samples[i+size*j];
  function height(x,z){
    if(!Number.isFinite(x)||!Number.isFinite(z)||Math.max(Math.abs(x),Math.abs(z))>half)return;
    const u=(x+half)/step, v=(z+half)/step, i=Math.min(size-2,Math.floor(u)),j=Math.min(size-2,Math.floor(v));
    const a=u-i,b=v-j,lo=at(i,j),hi=at(i+1,j+1);
    if(flips?.[i+j*(size-1)]){
      const right=at(i+1,j),top=at(i,j+1);
      return a+b<=1 ? lo*(1-a-b)+right*a+top*b : hi*(a+b-1)+right*(1-b)+top*(1-a);
    }
    return a>=b ? lo*(1-a)+at(i+1,j)*(a-b)+hi*b : lo*(1-b)+at(i,j+1)*(b-a)+hi*a;
  }
  function sample(x,y,z,tolerance){
    if(Math.max(Math.abs(x),Math.abs(z))>half-5)return;
    const h=height(x,z);
    if(h>=water-.18 && Math.abs(h-y)<=tolerance)return h;
  }
  const result={size,step,half,at,height,sample,water};
  if(flips)result.reversed=(i,j)=>!!flips[i+j*(size-1)];
  if(materials!==undefined){
    if(!Array.isArray(materials)||materials.length!==samples.length||
        Array.from(materials).some(id=>!Number.isInteger(id)||id<0||id>=terrainFamilies.length))
      throw new RangeError('Invalid terrain material');
    result.family=(x,z)=>{
      if(!Number.isFinite(x)||!Number.isFinite(z)||Math.max(Math.abs(x),Math.abs(z))>half)return;
      return terrainFamilies[materials[Math.round((x+half)/step)+size*Math.round((z+half)/step)]];
    };
  }
  return result;
}

// Controlled offline test track. It uses the installed Rori materials but has
// no claim to be the planet's map. The central walk crosses multiple LOD bands.
export function treeTrail(){
  const size=193,step=2,samples=[];
  const sq=x=>x*x;
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const x=i*step-192,z=j*step-192;
    const r=Math.hypot(x,z*.72);
    const shore=x-14-7*Math.sin(z*.045)-3*Math.sin(.12*z);
    const bank=Math.exp(-sq(shore/(9+2*Math.cos(.12*z))));
    const edge=Math.min(1,Math.max(0,(r-22)/105));
    const hills=5+6*Math.sin(x*.045+z*.029)+5*Math.sin(z*.074)+3.8*Math.cos(x*.073-.4)+1.5*Math.sin(x*.17-z*.07);
    const path=.85+.20*Math.sin(z*.12)+.22*Math.sin(x*.22+z*.1)+.10*Math.sin(z*.32-x*.42);
    const peak=edge*(Math.max(-.15,hills)+edge*4)+Math.max(0,r-135)*.24;
    const w=Math.min(1,Math.abs(x)/6+Math.max(0,(Math.abs(z)-74)/21));
    samples.push(Math.round(1000*(path+peak*w-2.7*bank*w*(1-edge)))/1000);
  }
  return {size,step,samples,water:0};
}

export function randomSeries(seed){
  let v=seed>>>0;
  return ()=>((v=(Math.imul(v,1664525)+1013904223)>>>0)/4294967296);
}

// Reuse exactly the same reference positions and rotations in both editions.
// The nearest trees are deliberately offset to leave the walking line open.
export function grove(surface) {
  const out=[];
  const add=(kind,x,z,yaw,scale)=>{
    const y=surface.height(x,z);
    if(y==null||y<surface.water+.07)return;
    out.push({kind,x,y,z,yaw,scale});
  };
  for(const [kind,x,z,yaw,scale=1] of [
    ['pod',-6,7,-.44],['wind',-15,16,2.3,1.22],['maple',-11,25,3],['pod',5,24,.75,1.04],
    ['pod',-4,39,1.57],['pod',-8,68,-1.1],['pod',5,90,.31],['tree',-30,45,0,1.05],
    ['tree',39,58,.35,.88],['wind',32,26,-.38],['wind',20,9,-.98,.92],
    ['pod',3,-13,.12],['tree',-29,-30,2.1],['log',-4,3,-.42,.95],['stump',4.5,6,.57,.9]
  ])add(kind,x,z,yaw,scale);
  const roll=randomSeries(42977);
  for(let i=0;i<225;i++){
    const x=(roll()-.5)*276,z=(roll()-.5)*260+12;
    if(Math.abs(x)<5 || Math.hypot(x,z)<26 || out.some(t=>(t.x-x)**2+(t.z-z)**2<82))continue;
    const kind=['pod','pod','wind','maple','tree'][Math.floor(roll()*5)];
    add(kind,x,z,roll()*Math.PI*2,.75+roll()*.5);
  }
  return out;
}

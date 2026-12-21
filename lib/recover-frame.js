// Recover a lost tangent frame for a *verified* hard-surface stream. An
// area-weighted agreement test protects authored smooth normals. Do not
// weld across the supplied UV seams or average opposite UV orientations.
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function unit(v){
  const n=Math.hypot(...v);
  if(n>1e-10 && Number.isFinite(n))return v.map(x=>x/n);
}
function add(a,b,w){
  for(let i=0;i<3;i++)a[i]+=w*b[i];
}
const pack=x=>Math.max(-127,Math.min(127,Math.round(x*127)));

export function recoverFrame(vertices,count,indices){
  if(!Number.isInteger(count) || count<3 || count>65535 ||
     !Buffer.isBuffer(vertices) || vertices.length!==48*count ||
     !Buffer.isBuffer(indices) || !indices.length || indices.length%6)return;
  const points=Array.from({length:count},(_,i)=>{
    const at=i*48;
    const raw=Array.from({length:8},(_,j)=>vertices.readFloatLE(at+4*j));
    return {p:raw.slice(0,3),given:raw.slice(3,6),u:raw[6],v:raw[7],
      n:[0,0,0],t:[0,0,0],sign:0};
  });
  const faces=[];
  let area=0,agreement=0;
  for(let i=0;i<indices.length;i+=6){
    const f=[0,2,4].map(j=>points[indices.readUInt16LE(i+j)]);
    if(f.some(x=>!x))return;
    const [a,b,c]=f;
    const ab=sub(b.p,a.p),ac=sub(c.p,a.p);
    const normal=cross(ab,ac),n=unit(normal);
    const det=(b.u-a.u)*(c.v-a.v)-(c.u-a.u)*(b.v-a.v);
    if(!n || !Number.isFinite(det) || Math.abs(det)<1e-12)return;
    const sign=Math.sign(det);
    const t=unit(ab.map((x,j)=>(x*(c.v-a.v)-ac[j]*(b.v-a.v))*sign));
    if(!t)return;
    const weight=Math.hypot(...normal)/3;
    faces.push({f,n,weight});
    for(let j=0;j<3;j++){
      const v=f[j];
      if(v.sign && v.sign!==sign)return;
      const x=sub(f[(j+1)%3].p,v.p),y=sub(f[(j+2)%3].p,v.p);
      const angle=Math.atan2(3*weight,dot(x,y));
      add(v.n,n,angle);
      add(v.t,t,angle);
      v.sign=sign;
      area+=weight;
      agreement+=weight*dot(n,v.given);
    }
  }
  if(!(area>0 && agreement<.6*area))return;
  const out=Buffer.alloc(7*count);
  for(const [i,v] of points.entries()){
    v.n=unit(v.n);
    if(!v.n)return;
    add(v.t,v.n,-dot(v.n,v.t));
    const t=unit(v.t);
    if(!t)return;
    const [x,y,z]=v.n,[u,w,r]=t;
    // Reflection into Three's coordinates reverses handedness once.
    out.set([x,y,-z,u,w,-r,-v.sign].map(pack),i*7);
  }
  let corrected=0;
  for(const {f,n,weight} of faces){
    for(const v of f)corrected+=weight*dot(n,v.n);
  }
  if(corrected>.96*area)return out.toString('base64');
}

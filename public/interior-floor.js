import {cellUniformData} from './cell-lights.js';

// Static room props can hide most of the surface in contact with the
// floor. A screen-space depth pass cannot see underneath them. Project
// solid triangles against the walkable surface once when the cell loads.
// Flat cells need one channel. Uneven rooms also store receiver elevation.
function footprint(room,limit){
  if(!limit || !room?.triangles?.length)return;
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
  const y=room.triangles[0]?.[1];
  if(!Number.isFinite(y))return;
  let lo=y,hi=y;
  for(const p of room.triangles){
    if(p.length!==9 || !p.every(Number.isFinite))return;
    for(let i=0;i<9;i+=3){
      lo=Math.min(lo,p[i+1]);hi=Math.max(hi,p[i+1]);
      x0=Math.min(x0,p[i]);x1=Math.max(x1,p[i]);
      z0=Math.min(z0,-p[i+2]);z1=Math.max(z1,-p[i+2]);
    }
  }
  if(x1-x0<.4 || z1-z0<.4)return;
  const padding=.75;
  const spanX=x1-x0+padding*2,spanZ=z1-z0+padding*2;
  let scale=Math.min(limit/Math.max(spanX,spanZ),limit/16);
  const range=hi-lo;
  // Long elevated rooms can exceed one side of the square while using
  // fewer texels overall. Keep the same minimum density and work budget.
  if(limit===768 && scale<10 && range>.025){
    const w=Math.ceil(spanX*10),h=Math.ceil(spanZ*10);
    if(w>1024 || h>1024 || w*h>limit*limit)return;
    scale=10;
  }
  if(scale<(limit===768?10:12))return;
  if(range>.025){
    // Only full-quality room data can activate the elevation map.
    if(limit<768 || !room.environment || !cellUniformData(room.lights) || range>18)return;
    const f={x:x0-padding,z:z0-padding,y:lo,width:Math.ceil(spanX*scale),
      height:Math.ceil(spanZ*scale),scale,range};
    f.bed=new Float32Array(f.width*f.height).fill(-1);
    for(const t of room.triangles){
      const q=new Float32Array(9);
      for(let i=0;i<9;i+=3){
        q[i]=(t[i]-f.x)*scale-.5;q[i+1]=(-t[i+2]-f.z)*scale-.5;q[i+2]=t[i+1]-lo;
      }
      raster(f,null,q,0,3,6);
    }
    return f;
  }
  const width=Math.ceil(spanX*scale),height=Math.ceil(spanZ*scale);
  return {x:x0-padding,z:z0-padding,y,width,height,scale};
}

// Magnitude and direction from the three authored parallel sources.
// The bent direction only affects the broad component. Fine contact
// always follows the actual floor-facing silhouette.
function bent(lights){
  let x=0,y=0,z=0;
  for(const p of lights||[]){
    if(p.kind!=='parallel' || !(p.direction?.[1]>0))continue;
    const [r,g,b]=p.diffuse;
    const e=(.21*r+.72*g+.07*b)*p.direction[1];
    x-=e*p.direction[0];y+=e*p.direction[1];z+=e*p.direction[2];
  }
  const s=.5/Math.max(.25,y,Math.hypot(x,z));
  return [x*s,z*s];
}

// Fraction of floor irradiance provided by the strongest overhead
// parallel light. A broad fill and a lamp can both illuminate its shadow.
const luminance=([r,g,b])=>.2126*r+.7152*g+.0722*b;
function overhead(lights,field){
  const data=cellUniformData(lights);
  if(!data || data.parallel.length!==3 || data.point.length>3)return;
  const {width,height}=field;
  let sky=luminance(data.ambient),key=0,dir;
  for(const {direction,diffuse} of data.parallel){
    const e=Math.max(direction[1],0)*luminance(diffuse);
    sky+=e;
    if(direction[1]>.32 && e>key){key=e;dir=direction;}
  }
  if(!dir || !(key>.04) || !(sky>key))return;
  const lamps=data.point.map(({position:[x,y,z],diffuse,attenuation})=>
    ({x,y:y-field.y,z,power:luminance(diffuse),attenuation})).filter(p=>p.y>0 && p.power>0);
  return {u:-dir[0]/dir[1],v:-dir[2]/dir[1],sky,key,lamps,mask:new Uint8Array(width*height)};
}

function shade(field,light,near,tmp){
  const {width,scale}=field;
  const {mask,key,sky,lamps}=light;
  if(!mask.some(Boolean))return;
  // Two box filters give a soft penumbra without more draw-time samples.
  for(const radius of [.14,.20])spread(mask,width,field.height,Math.max(1,Math.round(radius*scale)),tmp);
  for(let i=0;i<mask.length;i++){
    const visibility=mask[i];
    if(visibility<=near[i])continue;
    const x=field.x+(i%width+.5)/scale,z=field.z+(Math.floor(i/width)+.5)/scale;
    let total=sky;
    for(const p of lamps){
      const dx=x-p.x,dz=z-p.z,d2=dx*dx+dz*dz+p.y*p.y,d=Math.sqrt(d2);
      const [a,b,c]=p.attenuation;
      total+=p.power*p.y/(d*Math.max(.00001,a+b*d+c*d2));
    }
    // The near mask already includes ground contact under the same
    // equipment. Use the stronger estimate in their overlap.
    near[i]=Math.max(near[i],Math.round(visibility*key/total));
  }
}

// Max coverage wins. The shadow stays invariant under tessellation,
// reversed winding, duplicate triangles and overlapping pieces of a prop.
function raster(field,buffer,p,a,b,c,wide){
  const {width,height}=field;
  const x=p[a],z=p[a+1],h=p[a+2];
  const u=p[b]-x,v=p[b+1]-z,s=p[c]-x,t=p[c+1]-z;
  const det=u*t-v*s;
  if(Math.abs(det)<1e-5 || !Number.isFinite(det))return;
  const left=Math.max(0,Math.ceil(Math.min(x,p[b],p[c])));
  const right=Math.min(width-1,Math.floor(Math.max(x,p[b],p[c])));
  const top=Math.max(0,Math.ceil(Math.min(z,p[b+1],p[c+1])));
  const bottom=Math.min(height-1,Math.floor(Math.max(z,p[b+1],p[c+1])));
  const db=p[b+2]-h,dc=p[c+2]-h;
  for(let j=top;j<=bottom;j++){
    let f=((left-x)*t-(j-z)*s)/det,g=((j-z)*u-(left-x)*v)/det;
    for(let i=left;i<=right;i++,f+=t/det,g-=v/det){
      if(f<-.00001 || g<-.00001 || f+g>1.00001)continue;
      const y=h+db*f+dc*g,pos=j*width+i;
      if(!buffer){
        const v=field.bed[pos];
        // Disjoint storeys can overlap in plan. Reject this texel
        // instead of darkening another floor or a distant tunnel.
        field.bed[pos]=v===-1||Math.abs(v-y)<.04?Math.max(y,0):-2;
      }else if(wide){
        const v=field.bed[pos],gap=y-v;
        if(v<0 || gap<-.055 || gap>1.65)continue;
        const near=Math.max(gap,0)/.18,far=Math.max(gap,0)/1.15;
        if(gap<.4)buffer[pos]=Math.max(buffer[pos],255/(1+near*near));
        wide[pos]=Math.max(wide[pos],255/(1+far*far));
      }else{
        const near=Math.max(y,0);
        buffer[pos]=Math.max(buffer[pos],255/(1.+near*near));
      }
    }
  }
}

function stamp(field,{xyz,ids,a},near,wide,bend,light){
  const q=new Float32Array(xyz.length),r=field.bed?null:new Float32Array(q.length);
  const cast=light && new Float32Array(q.length);
  let low=Infinity,high=-Infinity;
  for(let j=0;j<xyz.length;j+=3){
    const x=xyz[j],y=xyz[j+1],z=xyz[j+2];
    const h=a[1]*x+a[5]*y+a[9]*z+a[13]-field.y;
    low=Math.min(h,low);high=Math.max(h,high);
    const u=(a[0]*x+a[4]*y+a[8]*z+a[12]-field.x)*field.scale-.5;
    const v=(a[2]*x+a[6]*y+a[10]*z+a[14]-field.z)*field.scale-.5;
    const d=Math.max(0,h);
    if(!r){q[j]=u;q[j+1]=v;q[j+2]=h;continue;}
    if(cast){
      cast[j]=u+light.u*h*field.scale;
      cast[j+1]=v+light.v*h*field.scale;
      // Elevated objects block a smaller solid angle of a broad source.
      cast[j+2]=d/4;
    }
    q[j]=u;q[j+1]=v;q[j+2]=d/.18;
    const reach=Math.min(d,1.45)*field.scale;
    r[j]=u+reach*bend[0];r[j+1]=v+reach*bend[1];r[j+2]=d/1.15;
  }
  if(!Number.isFinite(low+high) || high<-.03)return;
  if(!r){
    if(low>field.range+1.65)return;
    for(let i=0;i<ids.length;i+=3)raster(field,near,q,3*ids[i],3*ids[i+1],3*ids[i+2],wide);
    return;
  }
  if(cast && low<5.){
    for(let i=0;i<ids.length;i+=3)
      raster(field,light.mask,cast,3*ids[i],3*ids[i+1],3*ids[i+2]);
  }
  if(low>.82)return;
  for(let i=0;i<ids.length;i+=3){
    const a=3*ids[i],b=3*ids[i+1],c=3*ids[i+2];
    const base=Math.min(r[a+2],r[b+2],r[c+2]);
    if(base>1.5)continue;
    if(base<.4)raster(field,near,q,a,b,c);
    raster(field,wide,r,a,b,c);
  }
}

// Separable sliding windows with zero exterior coverage.
function spread(mask,width,height,k,temporary){
  const diameter=2*k+1;
  for(let j=0;j<height;j++){
    const row=j*width;
    let sum=0;
    for(let i=-k;i<width;i++){
      if(i+k<width)sum+=mask[row+i+k];
      if(i>k)sum-=mask[row+i-k-1];
      if(i>=0)temporary[row+i]=sum/diameter;
    }
  }
  for(let i=0;i<width;i++){
    let sum=0;
    for(let j=-k;j<height;j++){
      if(j+k<height)sum+=temporary[(j+k)*width+i];
      if(j>k)sum-=temporary[(j-k-1)*width+i];
      if(j>=0)mask[j*width+i]=sum/diameter;
    }
  }
}

// Keep Three objects, GL handles and model caches on the UI thread.
// Structured clone preserves sharing between placements of a mesh.
function collect(room,props,quality){
  if(![5,8].includes(quality) || !props.length || !room?.props?.length || !room.triangles?.length)return;
  const meshes=[];
  for(const obj of props){
    obj.updateWorldMatrix(true,true);
    obj.traverseVisible(mesh=>{
      if(!mesh.isMesh || !mesh.visible || mesh.isSkinnedMesh)return;
      const geo=mesh.geometry,attr=geo?.getAttribute('position'),ids=geo?.index?.array;
      const mat=mesh.material;
      if(!attr || !ids || !mat || mat.transparent || mat.alphaTest>0 ||
         !mat.depthWrite || mat.defines?.AK_SOCKET || mat.defines?.AK_PUNCHOUT)return;
      let xyz=attr.array;
      if(attr.isInterleavedBufferAttribute || attr.normalized || attr.itemSize!==3){
        xyz=new Float32Array(3*attr.count);
        for(let i=0;i<attr.count;i++){
          xyz[3*i]=attr.getX(i);xyz[3*i+1]=attr.getY(i);xyz[3*i+2]=attr.getZ(i);
        }
      }
      meshes.push({xyz,ids,a:mesh.matrixWorld.elements.slice()});
    });
  }
  if(!meshes.length)return;
  return {quality,meshes,room:{lights:room.lights,triangles:room.triangles,environment:!!room.environment}};
}

export function rasterFloor({room,quality,meshes}){
  const field=footprint(room,quality===8?768:quality===5?512:0);
  if(!field)return;
  const {width,height,scale}=field;
  const bend=bent(room.lights),near=new Uint8Array(width*height),wide=new Uint8Array(near.length);
  const light=!field.bed && quality===8 && overhead(room.lights,field);
  for(const mesh of meshes)stamp(field,mesh,near,wide,bend,light);
  if(!wide.some(Boolean) && !light?.mask?.some(Boolean))return;
  const tmp=new Uint8Array(near.length);
  for(const distance of [.045,.065])spread(near,width,height,Math.max(1,Math.round(scale*distance)),tmp);
  for(const distance of [.15,.21])spread(wide,width,height,Math.round(scale*distance),tmp);
  for(let i=0;i<near.length;i++)near[i]=Math.round(.57*near[i]+.42*wide[i]);
  if(light)shade(field,light,near,tmp);
  let pixels=near;
  if(field.bed){
    const bytes=new Uint8Array(4*near.length);
    for(let i=0;i<near.length;i++){
      if(field.bed[i]<0)continue;
      const v=Math.min(65535,Math.round(65535*field.bed[i]/field.range));
      bytes[i*4]=near[i];bytes[i*4+1]=v>>8;bytes[i*4+2]=v&255;bytes[i*4+3]=255;
    }
    pixels=bytes;
  }
  return {pixels,width,height,y:field.y,range:field.range||0,rect:[field.x,field.z,scale/width,scale/height]};
}

function upload(T,data){
  if(!data)return;
  const {pixels,width,height,y,range,rect}=data;
  const map=new T.DataTexture(pixels,width,height,range?T.RGBAFormat:T.RedFormat);
  map.magFilter=T.LinearFilter;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return {map,y,range,rect:new T.Vector4(...rect)};
}

export function bakeFloor(T,room,props,quality){
  const input=collect(room,props,quality);
  return input && upload(T,rasterFloor(input));
}

// One bounded worker per indoor viewport. Discard obsolete jobs before
// copying meshes and check ownership again before allocating the texture.
export function floorQueue(T,quality,signal,start=()=>new Worker(
  new URL('./interior-floor-worker.js',import.meta.url),{type:'module'})){
  const pending=[];
  let active,worker,serial=0,local=false;
  function close(){
    clearTimeout(active?.timer);
    pending.length=0;
    active=undefined;
    worker?.terminate();
    worker=undefined;
  }
  signal.addEventListener('abort',close,{once:true});
  function complete(data){
    const job=active;
    clearTimeout(job.timer);
    active=undefined;
    if(data && !signal.aborted && job.owns())job.receive(upload(T,data));
    pump();
  }
  function fallback(){
    if(local || signal.aborted)return;
    local=true;
    worker?.terminate();
    worker=undefined;
    if(active)complete(active.owns()?rasterFloor(active.input):undefined);
  }
  function pump(){
    if(active || signal.aborted)return;
    while(pending.length){
      const job=pending.shift();
      if(!job.owns())continue;
      const input=collect(job.room,job.props,quality);
      if(!input)continue;
      const id=++serial;
      active={input,id,owns:job.owns,receive:job.receive};
      if(local){complete(rasterFloor(input));return;}
      try{
        if(!worker){
          const instance=worker=start();
          instance.onmessage=({data})=>{
            if(instance===worker && data.id===active?.id)complete(data.output);
          };
          instance.onerror=event=>{
            event.preventDefault();
            if(worker===instance)fallback();
          };
          instance.onmessageerror=()=>{if(worker===instance)fallback();};
        }
        // Geometry is still being rendered. Let structured clone copy
        // these buffers and transfer only the worker's private result.
        // A worker can stop without an error event. A slow or lost
        // reply must not block shadows in every subsequent room.
        active.timer=setTimeout(()=>{if(active?.id===id)fallback();},5000);
        worker.postMessage({id,input});
      }catch{fallback();}
      return;
    }
  }
  return (room,props,owns,receive)=>{
    if(signal.aborted || !props.length || !quality)return;
    for(let i=pending.length-1;i>=0;i--)if(!pending[i].owns())pending.splice(i,1);
    pending.push({room,props,owns,receive});
    pump();
  };
}

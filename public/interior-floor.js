// Static room props can hide most of the surface in contact with the
// floor. A screen-space depth pass cannot see underneath them. Project
// only solid triangles onto a flat walkable level when the cell loads.
// The resulting single channel is sampled by the actual floor material.
function footprint(room,limit){
  if(!limit || !room?.triangles?.length || !room.props?.length)return;
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
  const y=room.triangles[0]?.[1];
  if(!Number.isFinite(y))return;
  for(const p of room.triangles){
    if(p.length!==9 || !p.every(Number.isFinite))return;
    for(let i=0;i<9;i+=3){
      // Sloped floors and multi-storey cells need their own receivers.
      if(Math.abs(y-p[i+1])>.025)return;
      x0=Math.min(x0,p[i]);x1=Math.max(x1,p[i]);
      z0=Math.min(z0,-p[i+2]);z1=Math.max(z1,-p[i+2]);
    }
  }
  if(x1-x0<.4 || z1-z0<.4)return;
  const padding=.75;
  const spanX=x1-x0+padding*2,spanZ=z1-z0+padding*2;
  const scale=Math.min(limit/Math.max(spanX,spanZ),limit/16);
  if(scale<12)return;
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

// Max coverage wins. The shadow stays invariant under tessellation,
// reversed winding, duplicate triangles and overlapping pieces of a prop.
function raster(field,buffer,p,a,b,c){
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
      const near=Math.max(h+db*f+dc*g,0);
      const pos=j*width+i;
      buffer[pos]=Math.max(buffer[pos],255/(1.+near*near));
    }
  }
}

function stamp(field,mesh,near,wide,bend){
  const geo=mesh.geometry,attr=geo?.getAttribute('position'),ids=geo?.index?.array;
  const mat=mesh.material;
  if(!mesh.visible || !attr || !ids || !mat || mat.transparent || mat.alphaTest>0 ||
     !mat.depthWrite || mesh.isSkinnedMesh || mat.defines?.AK_SOCKET || mat.defines?.AK_PUNCHOUT)return;
  const a=mesh.matrixWorld.elements;
  const q=new Float32Array(3*attr.count),r=new Float32Array(q.length);
  let low=Infinity,high=-Infinity;
  for(let i=0;i<attr.count;i++){
    const x=attr.getX(i),y=attr.getY(i),z=attr.getZ(i);
    const h=a[1]*x+a[5]*y+a[9]*z+a[13]-field.y;
    low=Math.min(h,low);high=Math.max(h,high);
    const u=(a[0]*x+a[4]*y+a[8]*z+a[12]-field.x)*field.scale-.5;
    const v=(a[2]*x+a[6]*y+a[10]*z+a[14]-field.z)*field.scale-.5;
    const j=3*i,d=Math.max(0,h);
    q[j]=u;q[j+1]=v;q[j+2]=d/.18;
    const reach=Math.min(d,1.45)*field.scale;
    r[j]=u+reach*bend[0];r[j+1]=v+reach*bend[1];r[j+2]=d/1.15;
  }
  if(!Number.isFinite(low+high) || high<-.03 || low>.82)return;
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

export function bakeFloor(T,room,props,quality){
  const field=footprint(room,quality===8?768:quality===5?512:0);
  if(!field || !props.length)return;
  const {width,height,scale}=field;
  const bend=bent(room.lights),near=new Uint8Array(width*height),wide=new Uint8Array(near.length);
  for(const obj of props){
    obj.updateWorldMatrix(true,true);
    obj.traverseVisible(child=>{if(child.isMesh)stamp(field,child,near,wide,bend);});
  }
  if(!wide.some(Boolean))return;
  const tmp=new Uint8Array(near.length);
  for(const distance of [.045,.065])spread(near,width,height,Math.max(1,Math.round(scale*distance)),tmp);
  for(const distance of [.15,.21])spread(wide,width,height,Math.round(scale*distance),tmp);
  for(let i=0;i<near.length;i++)near[i]=Math.round(.57*near[i]+.42*wide[i]);
  const map=new T.DataTexture(near,width,height,T.RedFormat);
  map.magFilter=T.LinearFilter;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return {map,y:field.y,rect:new T.Vector4(field.x,field.z,scale/width,scale/height)};
}

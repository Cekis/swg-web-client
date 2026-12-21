import * as THREE from './three.module.js';

const dx=[1,0,0,1,2,2,2,1,0],dz=[1,1,2,2,2,1,0,0,0];
const need=(ok)=>{if(!ok)throw Error('Bad terrain fan geometry')};

// Keep movement on the independently measured two-metre heightfield.
// Use one indexed mesh for both near and far. Do not add a skirt or join
// interpolated terrain to native triangles at the old survey edge.
export function horizonGeometry(input,decode){
  const {v,count,indices,bytes,data}=input;
  need(v===1&&Number.isInteger(count)&&count>0&&count<=65536&&Number.isInteger(indices)&&
    indices>=count*18&&indices<=count*24&&Number.isInteger(bytes)&&bytes>=count*116&&bytes<=count*188);
  const packet=decode(data,bytes);
  const src=new DataView(packet.buffer,packet.byteOffset,packet.byteLength);
  const position=new Float32Array(count*27),uv=new Float32Array(count*18);
  const color=new Uint8Array(count*27),normal=new Uint16Array(count*27);
  const elements=count*9>65535?new Uint32Array(indices):new Uint16Array(indices);
  let at=0,id=0;
  for(let i=0;i<count;i++){
    const x=src.getInt16(at,true),z=src.getInt16(at+2,true),span=src.getUint16(at+4,true);
    const mask=packet[at+6],mode=packet[at+7];
    need((mask&170)===170&&mode<=2&&span>=4&&span<=8192&&!(span&(span-1))&&
      x>=-8192&&z>=-8192&&x+span<=8192&&z+span<=8192);
    let first=0,last=0;
    for(let k=0;k<9;k++){
      if(k&&mask&(1<<(k-1))){
        if(!first)first=k;
        if(last){elements[id++]=i*9;elements[id++]=i*9+k;elements[id++]=i*9+last}
        last=k;
      }
      const b=at+8+k*12,t=i*9+k;
      const nx=span*dx[k]/2,nz=span*dz[k]/2;
      const y=src.getFloat32(b,true),n=src.getUint32(b+8,true);
      need(y>-1000&&y<1000&&n<0x40000000);
      position[3*t]=x+nx-6328;position[3*t+1]=y-75;position[3*t+2]=6422-z-nz;
      for(let j=0;j<3;j++){
        color[3*t+j]=packet[b+6-j];
        normal[3*t+j]=Math.round(Math.max(0,((n>>(20-j*10))&1023)-1)*(65535/1022));
      }
      const pos=at+116+8*k;
      uv[t*2]=mode===2?src.getFloat32(pos,true):(mode===1?x+nx:nx)/4;
      uv[t*2+1]=mode===2?src.getFloat32(pos+4,true):(mode===1?-z-nz:span-nz)/4;
      need(Number.isFinite(uv[t*2])&&Number.isFinite(uv[t*2+1]));
    }
    // Relative world Z is reflected. Reverse each native winding once.
    elements[id++]=i*9;elements[id++]=i*9+first;elements[id++]=i*9+last;
    at+=mode===2?188:116;
  }
  need(at===bytes&&id===indices);
  const g=new THREE.BufferGeometry();
  g.setIndex(new THREE.BufferAttribute(elements,1));
  g.setAttribute('position',new THREE.BufferAttribute(position,3));
  g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  g.setAttribute('poleColor',new THREE.BufferAttribute(color,3,true));
  g.setAttribute('poleNormal',new THREE.BufferAttribute(normal,3,true));
  return g;
}

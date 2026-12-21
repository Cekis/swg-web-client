// The sectional consoles use the same atlas island for their front probe
// ports. Locate the mounting faces by their own UVs, including on curved
// sections. Other surfaces of the console keep their animated sheets.
const mounts=new Map([[3555,[25,2]],[3960,[10,2]],[15210,[10,8]]]);
const steel=[.51,.56,.56],lip=[.66,.69,.66],oxide=[.53,.195,.115];
const rubber=[.085,.074,.071],iron=[.22,.235,.245],inset=[.235,.069,.052];
// Cross section in original atlas texels. Pigment and gloss describe
// the finish on the face from this row to the next.
const profile=[
  [13.30,.1,rubber,.08],[13.3,.55,iron,.27],[12.85,1.06,lip,.55],
  [12.54,1.12,steel,.39],[11.98,1.15,iron,.15],[11.76,1.02,iron,.16],
  [11.49,1.29,steel,.37],[9,1.38,lip,.62],[8.70,1.12,rubber,.1],
  [8.51,.88,iron,.16],[8.11,1.44,lip,.62],[7.75,1.49,inset,.23],
  [7.50,2.04,oxide,.44],[7.1,2.36,oxide,.31],[5.15,2.40,inset,.24],
  [4.85,2.13,oxide,.46],[4.45,2.72,oxide,.37],[3.54,2.75,iron,.45],
  [3.12,2.33,rubber,.04],[3.02,.58,[.018,.015,.014],0],[0,.56]
];

// The original mounting plate shares a few stretched atlas texels between
// the rim and its side. Follow its outer bevel down to the backing panel.
// All parts use one index buffer and one material per console.
const graphite=[.158,.163,.166], brushed=[.58,.58,.55], edge=[.325,.34,.34];
const housing=[
  // Allow for the corners of the low-poly cylinder on the curved version
  // and for the inscribed 24-segment surface on the smaller presets.
  [23.80,-6.85,rubber,.08],[23.68,-6.02,iron,.24],[23.42,-5.53,edge,.29],
  [23.25,-5.24,iron,.12],[23.16,-4.90,graphite,.19],[22.53,-.50,iron,.27],
  [22.27,.25,edge,.39],[21.83,.60,iron,.18],[21.45,.64,graphite,.27],
  [20.93,.60,rubber,.11],[20.69,.58,graphite,.19],[13.60,.50,iron,.12],[13.02,.44]
];
const fitting=[
  [3.53,.42,rubber,.08],[3.48,.72,iron,.22],[3.20,.90,edge,.27],
  [3.08,.96,brushed,.36],[2.89,1.31,lip,.42],[2.60,1.43,steel,.28],
  [1.04,1.43,iron,.2],[.88,1.02,rubber,.08],[0,1.01]
];
const locator=[
  [1.85,.41,rubber,.08],[1.84,.90,iron,.21],[1.58,1.14,lip,.36],
  [1.30,1.25,[.74,.77,.70],.18],[0,1.26]
];

export function socketMounts(THREE,geo,cell){
  const {position,uv}=geo.attributes;
  const shape=mounts.get(position?.count);
  if(!shape || cell!==shape[0] || position.count!==uv?.count || !geo.index)return [];
  const centers=[],idx=geo.index.array;
  if(idx.length%3 || position.itemSize!==3 || uv.itemSize!==2)return [];
  const point=i=>new THREE.Vector3().fromBufferAttribute(position,i);
  // Shared UV origin, different frames. Reject tabletops and backing
  // plates which use some of the same region of the atlas.
  const x=238.10/512,y=486.88/512;
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    if(a>=position.count || b>=position.count || c>=position.count)return [];
    const u=uv.getX(a),v=uv.getY(a);
    if(Math.abs(u-x)>.05 || Math.abs(v-y)>.05)continue;
    const du=uv.getX(b)-u,dv=uv.getY(b)-v,eu=uv.getX(c)-u,ev=uv.getY(c)-v;
    const det=du*ev-eu*dv;
    if(Math.abs(det)<1e-10)continue;
    const r=((x-u)*ev-(y-v)*eu)/det,s=((y-v)*du-(x-u)*dv)/det;
    if(r<0 || s<0 || r+s>1)continue;
    const origin=point(a),ab=point(b).sub(origin),ac=point(c).sub(origin);
    const center=origin.addScaledVector(ab,r).addScaledVector(ac,s);
    if(Math.abs(center.y-.8486)>.002)continue;
    const X=ab.clone().multiplyScalar(ev).addScaledVector(ac,-dv).divideScalar(det*512);
    const Y=ab.clone().multiplyScalar(eu).addScaledVector(ac,-du).divideScalar(det*512);
    const Z=X.clone().cross(Y).normalize();
    if(!(X.length()>.0059 && X.length()<.0076 && Y.length()>.0069 && Y.length()<.0073 &&
         Math.abs(Z.y)<.02 && Math.abs(X.dot(Y))<.000002))continue;
    if(!Number.isFinite(center.lengthSq()) || centers.some(m=>m.center.distanceToSquared(center)<.01))return [];
    centers.push({center,X,Y,Z});
  }
  return centers.length===shape[1]?centers:[];
}

// Each atlas island occurs elsewhere on the console. Mask only the
// coplanar face at each verified seat, in the mount's local coordinates.
// Backing plates are over 40 mm behind the face. The blind socket stops
// approximately 23 mm behind it. A zero third component keeps every
// unmatched triangle intact, even if it reuses the very same texels.
function markSeats(T,body,mounts){
  if(body.material?.defines?.AK_SECTIONAL!==1)return false;
  const geo=body.geometry,p=geo.getAttribute('position');
  const local=new T.BufferAttribute(new Float32Array(3*p.count),3);
  const d=new T.Vector3();
  for(const {center,X,Y,Z} of mounts){
    const xx=X.lengthSq(),xy=X.dot(Y),yy=Y.lengthSq();
    const scale=1/(xx*yy-xy*xy);
    let count=0;
    for(let i=0;i<p.count;i++){
      d.fromBufferAttribute(p,i).sub(center);
      if(d.lengthSq()>.134**2 || Math.abs(d.dot(Z))>.0025)continue;
      if(local.getZ(i))return false;
      const u=d.dot(X),v=d.dot(Y);
      local.setXYZ(i,(u*yy-v*xy)*scale,(v*xx-u*xy)*scale,1);
      count++;
    }
    if(count<3)return false;
  }
  geo.setAttribute('socketSeat',local);
  body.material.defines.AK_PROBE_BORE=1;
  body.material.needsUpdate=true;
  return true;
}

const vertexShader=`
  attribute vec4 finish;
  varying vec4 surface;
  varying vec3 worldN,place;
  varying vec2 ring;
  void main(){
    surface=finish;
    worldN=mat3(modelMatrix)*normal;
    place=(modelMatrix*vec4(position,1.)).xyz;
    ring=uv;
    gl_Position=projectionMatrix*viewMatrix*vec4(place,1.);
  }
`;
const fragmentShader=`
  uniform vec3 roomAmbient,roomDirection[3],roomDiffuse[3];
  uniform vec3 roomPoint[5],roomEnergy[5],roomFalloff[5];
  uniform float roomFogDensity;
  uniform vec3 roomFogTint;
  varying vec3 worldN,place;
  varying vec4 surface;
  varying vec2 ring;
  vec3 response(vec3 n,vec3 eye,vec3 l,vec3 color){
    vec3 halfWay=normalize(eye+l);
    float incidence=max(dot(n,l),0.);
    float gloss=pow(max(dot(n,halfWay),0.),32.)*surface.a;
    return max(color,vec3(0.))*incidence*(sRGBTransferEOTF(vec4(surface.rgb,1.)).rgb+gloss*.6);
  }
  void main(){
    vec3 n=normalize(worldN);
    vec3 ray=cameraPosition-place;
    vec3 eye=normalize(ray);
    vec3 lit=roomAmbient*sRGBTransferEOTF(vec4(surface.rgb,1.)).rgb;
    for(int j=0;j<3;j++)lit+=response(n,eye,roomDirection[j],roomDiffuse[j]);
    for(int j=0;j<5;j++){
      vec3 offset=roomPoint[j]-place;
      float d2=max(dot(offset,offset),1.e-6);
      float att=1./max(1.e-5,dot(roomFalloff[j],vec3(1.,sqrt(d2),d2)));
      lit+=response(n,eye,offset*inversesqrt(d2),roomEnergy[j]*att);
    }
    // Filter small seats and alignment slots at distance.
    vec2 q=abs(ring);
    float w=max(fwidth(length(ring)),.001);
    float screw=length(q-vec2(7.24));
    float seat=1.-smoothstep(.53-w*.5,.53+w*.5,screw);
    float pin=1.-smoothstep(.32-w*.5,.32+w*.5,screw);
    float notch=(1.-smoothstep(.24-w*.5,.24+w*.5,min(q.x,q.y)))*
      smoothstep(5.3-w*.5,5.3+w*.5,length(ring))*(1.-smoothstep(7.5-w*.5,7.5+w*.5,length(ring)));
    lit*=1.-.75*seat+.36*pin-.52*notch;
    float visibility=exp(-dot(ray,ray)*roomFogDensity*roomFogDensity);
    gl_FragColor=vec4(clamp(mix(sRGBTransferEOTF(vec4(roomFogTint,1.)).rgb,lit,visibility),0.,1.),1.);
    #include <colorspace_fragment>
  }
`;

export function addSockets(THREE,body,cell,segments=48){
  if(segments!==24 && segments!==48)return;
  const mounts=socketMounts(THREE,body.geometry,cell);
  if(!mounts.length)return;
  const bored=markSeats(THREE,body,mounts);
  const crossSection=bored?[...profile.slice(0,-3),
    [3.12,2.33,iron,.21],[2.89,-3.20,[.02,.017,.016],.02],[0,-3.24]]:profile;
  const positions=[],normals=[],uv=[],finish=[],ids=[];
  for(const {center,X,Y,Z} of mounts){
    const step=Y.length();
    // Reciprocal basis for the narrower, curved D console. Its physical
    // width per U texel differs from the height per V texel.
    const area=Z.dot(X.clone().cross(Y));
    const nx=Y.clone().cross(Z).multiplyScalar(step/area);
    const ny=Z.clone().cross(X).multiplyScalar(step/area);
    function revolve(rows,sides,u=0,v=0){
      for(let j=1;j<rows.length;j++){
        const [r,h,color,gloss]=rows[j-1],[r2,h2]=rows[j];
        const start=positions.length/3;
        for(let i=0;i<=sides;i++){
          const a=2*Math.PI*i/sides,c=Math.cos(a),s=Math.sin(a);
          const n=nx.clone().multiplyScalar(c*(h2-h)).addScaledVector(ny,s*(h2-h))
            .addScaledVector(Z,r-r2).normalize();
          for(const [radius,height] of [[r,h],[r2,h2]]){
            const x=u+c*radius,y=v+s*radius;
            const p=center.clone().addScaledVector(X,x).addScaledVector(Y,y).addScaledVector(Z,step*height);
            positions.push(p.x,p.y,p.z);
            normals.push(n.x,n.y,n.z);
            finish.push(...color,gloss);
            uv.push(x,y);
          }
          if(i){
            const p=start+(i-1)*2;
            ids.push(p,p+2,p+1);
            if(r2!==0)ids.push(p+2,p+3,p+1);
          }
        }
      }
    }
    revolve(crossSection,segments);
    if(bored){
      revolve(housing,segments);
      revolve(fitting,segments/2,-16.93,.58);
      revolve(fitting,segments/2,16.93,-.58);
      revolve(locator,segments/2,-15.28,-5.86);
    }
  }
  const geo=new THREE.BufferGeometry();
  for(const [name,array,size] of [['position',positions,3],['normal',normals,3],['uv',uv,2],['finish',finish,4]])
    geo.setAttribute(name,new THREE.Float32BufferAttribute(array,size));
  geo.setIndex(ids);
  const material=new THREE.ShaderMaterial({name:'HD probe sockets',uniforms:body.material.uniforms,
    vertexShader,fragmentShader,toneMapped:false,defines:{AK_SOCKET:1}});
  const mesh=new THREE.Mesh(geo,material);
  body.add(mesh);
  return mesh;
}

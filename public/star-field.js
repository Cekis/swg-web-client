// Reproduce the Source star catalog sequence. sharedRandom uses a 322-slot
// shuffle table. The draw order is opacity, axial position, then azimuth.
function starSequence(seed) {
  const size=322,mod=2147483647;
  const table=new Int32Array(size);
  const advance=()=>seed=seed*16807%mod;
  for(let i=0;i<8;i++)advance();
  for(let i=size-1;i>=0;i--)table[i]=advance();
  let previous=table[0];
  const f=Math.fround;
  const divisor=f(1+f(f(mod-1)/size));
  return ()=>{
    const slot=Math.min(size-1,Math.trunc(f(f(previous)/divisor)));
    previous=table[slot];
    table[slot]=advance();
    return f(f(previous)/f(mod));
  };
}

export function starVertices({count,palette}={}) {
  if(!Number.isInteger(count)||count<1||count>65536||!Array.isArray(palette)||!palette.length||
    palette.length>256||!palette.every(row=>Array.isArray(row)&&row.length===4&&
      row.every(v=>Number.isInteger(v)&&v>=0&&v<256)))return;
  const next=starSequence(count), position=new Float32Array(count*3), color=new Uint8Array(count*4);
  const f=Math.fround;
  for(let i=0;i<count;i++){
    const [red,green,blue,alpha]=palette[i%palette.length];
    color.set([red,green,blue,Math.floor(f(alpha*next()))],i*4);
    const z=f(next()*2-1), angle=f(next()*f(2*Math.PI));
    const radius=f(Math.sqrt(f(1-f(z*z))));
    position.set([f(radius*Math.cos(angle)),f(radius*Math.sin(angle)),-z],i*3);
  }
  return {position,color};
}

export function createStarField(THREE,descriptor) {
  const data=starVertices(descriptor);
  if(!data)return;
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(data.position,3));
  geometry.setAttribute('star',new THREE.BufferAttribute(data.color,4,true));
  const opacity={value:0};
  const material=new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, depthTest:true, toneMapped:false, fog:false,
    uniforms:{opacity},
    vertexShader:[
      'attribute vec4 star; varying vec4 tint;',
      'void main(){',
      '  vec3 ray=mat3(modelMatrix)*position;',
      '  tint=star;',
      '  if(ray.y<0.)tint.a=0.;',
      '  vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*ray,1.);',
      '  gl_Position=clip.xyww;',
      '  gl_PointSize=2.;',
      '}'
    ].join('\n'),
    // D3D point color is already display encoded. Preserve the authored
    // values on the main canvas. A reflection target uses linear storage.
    fragmentShader:[
      'uniform float opacity; varying vec4 tint;',
      'void main(){',
      '  gl_FragColor=sRGBTransferEOTF(vec4(tint.rgb,opacity*tint.a));',
      '  #include <colorspace_fragment>',
      '}'
    ].join('\n')
  });
  const points=new THREE.Points(geometry,material);
  points.frustumCulled=false;
  points.renderOrder=-9999;
  return {points,set(p){
    opacity.value=Math.max(0,Math.min(1,(p.stars||0)/255));
    points.visible=opacity.value>0;
    const t=p.raw<.7 ? .5*p.raw/.7 : .5+.5*(p.raw-.7)/.3;
    points.rotation.z=2*Math.PI*t;
  },dispose(){geometry.dispose();material.dispose();}};
}

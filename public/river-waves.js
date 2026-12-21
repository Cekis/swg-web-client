// Rori's clear-weather HD water. All positions use metres in game X,Z.
// Native mode columns: lattice frequency, angular frequency, initial phase,
// unit direction, calm response, three slope and three strain coefficients.
const modes = [
  [2, 1, 2.6246885412, 0.1700000000, 0.8944271910, 0.4472135955, 0.4592850378, 0.008049845,0.004024922,0.006322333, 0.012800000,0.003200000,0.006400000],
  [1, -3, 3.1212982878, 3.8700000000, 0.3162277660, -0.9486832981, 0.4353115968, 0.002529822,-0.007589466,0.007947671, 0.001300000,0.011700000,-0.003900000],
  [3, -1, 3.1212982878, 4.9200000000, 0.9486832981, -0.3162277660, 0.4353115968, 0.012332883,-0.004110961,0.012914965, 0.018000000,0.002000000,-0.006000000],
  [3, 3, 3.6153754148, 1.9400000000, 0.7071067812, 0.7071067812, 0.4106391063, 0.007778175,0.007778175,0.014661514, 0.008500000,0.008500000,0.008500000],
  [5, -2, 4.0731909823, 5.0700000000, 0.9284766909, -0.3713906764, 0.3879294280, 0.015784104,-0.006313641,0.028760590, 0.025862069,0.004137931,-0.010344828],
  [6, 1, 4.3289812538, 3.3500000000, 0.9863939238, 0.1643989873, 0.3755764390, 0.018741485,0.003123581,0.036308168, 0.032108108,0.000891892,0.005351351],
  [7, -6, 5.3295434297, 0.6800000000, 0.7592566024, -0.6507913735, 0.3316006040, 0.009111079,-0.007809496,0.034756864, 0.013835294,0.010164706,-0.011858824],
  [9, 4, 5.5084347288, 1.1900000000, 0.9138115486, 0.4061384661, 0.3246710457, 0.016448608,0.007310492,0.055693979, 0.029226804,0.005773196,0.012989691],
  [11, 1, 5.8334466693, 2.6200000000, 0.9958932065, 0.0905357460, 0.3129089058, 0.015934291,0.001448572,0.055520040, 0.030745902,0.000254098,0.002795082],
  [8, -11, 6.4733368418, 4.3800000000, 0.5881716977, -0.8087360843, 0.2929684848, 0.007058060,-0.009704833,0.051276336, 0.007956757,0.015043243,-0.010940541],
  [12, 10, 6.9371762842, 5.9900000000, 0.7682212796, 0.6401843997, 0.2811538920, 0.009986877,0.008322397,0.063795220, 0.014163934,0.009836066,0.011803279],
  [18, -3, 7.4980154766, 0.4900000000, 0.9863939238, -0.1643989873, 0.2696317071, 0.015782303,-0.002630384,0.091725898, 0.029189189,0.000810811,-0.004864865],
  [16, -13, 7.9695262721, 2.9200000000, 0.7761140001, -0.6305926251, 0.2620417836, 0.010089482,-0.008197704,0.084195269, 0.013251765,0.008748235,-0.010767059],
  [20, 15, 8.7761750775, 3.5400000000, 0.8000000000, 0.6000000000, 0.2527417108, 0.008800000,0.006600000,0.086393798, 0.014080000,0.007920000,0.010560000],
  [29, 2, 9.4634491174, 1.3300000000, 0.9976303284, 0.0688020916, 0.2476619802, 0.012969194,0.000894427,0.118719369, 0.021895858,0.000104142,0.001510059],
  [24, -19, 9.7111390321, 5.4900000000, 0.7840458245, -0.6207029444, 0.2463190821, 0.008624504,-0.006827732,0.105782141, 0.011065101,0.006934899,-0.008759872],
  [37, 10, 10.8665259905, 3.7600000000, 0.9653633930, 0.2609090251, 0.2424083430, 0.009653634,0.002609090,0.120409505, 0.014910824,0.001089176,0.004029952],
  [36, -27, 11.7744744334, 1.7800000000, 0.8000000000, -0.6000000000, 0.2410459033, 0.006400000,-0.004800000,0.113097336, 0.008960000,0.005040000,-0.006720000],
];

// UV = gameXZ / 20. Keep the survey anchor modulo the physical tile.
// Both lookup and generation start with increasing +Z at increasing V.
const lowColumn=index=>'vec4('+modes.slice(0,4).map(row=>row[index].toFixed(9)).join(',')+')';
export const waveGLSL = /* glsl */`
  uniform highp sampler2D waveField;
  #if RIVER_LONG_SWELL
    // The longest four slopes are still resolved where the 45-cycle
    // harmonic has fallen outside the mirror's band. Recover only their
    // missing linear component using the same phases as the rendered field.
    uniform vec2 swellDrive[4];
    vec2 resolvedSwell(vec2 p, vec2 dx, vec2 dy, float focus, float bandwidth,
                       float freePath, float carried){
      const vec4 x=${lowColumn(0)}*.05;
      const vec4 z=${lowColumn(1)}*.05;
      vec4 a=dx.x*x+dx.y*z, b=dy.x*x+dy.y*z;
      vec4 cycles=a*a+b*b;
      // Project onto the two axes of one mirror texel. Keep a separate
      // main-pixel rolloff and reject wavelengths shorter than 2.5 pixels.
      float span=bandwidth*(20./45.);
      vec4 spread=(a*a+b*b/(focus*focus))*(span*span);
      vec4 pass=(1.-smoothstep(.03,.16,cycles))/(1.+12.*cycles+spread*freePath);
      vec4 phase=vec4(swellDrive[0].x,swellDrive[1].x,swellDrive[2].x,swellDrive[3].x);
      vec4 gain=vec4(swellDrive[0].y,swellDrive[1].y,swellDrive[2].y,swellDrive[3].y);
      vec2 origin=p+vec2(8.,2.);
      vec4 wave=cos(6.28318530718*(origin.x*x+origin.y*z)+phase)*gain;
      vec4 missing=max(pass-carried,0.)*wave;
      return -vec2(dot(missing,${lowColumn(7)}),dot(missing,${lowColumn(8)}));
    }
  #endif
  vec4 spectralAt(vec2 localXZ) {
    return textureLod(waveField,localXZ*.05+vec2(.4,.1),0.)-.5;
  }
`;

const side=256;
const vertexShader=/* glsl */`
  void main() {
    gl_Position=vec4(position.xy,0.,1.);
  }
`;

// Unroll the fixed wave list once while building the program. Store only
// phase and gain in uniforms. No transcendental evaluation in the main
// 4K draw, no CPU rasterization and no feedback from the mirror.
const fragmentShader=/* glsl */`
  uniform vec2 modeInput[18];
  void main() {
    highp vec2 theta=gl_FragCoord.xy*(6.283185307179586/256.);
    highp vec3 g=vec3(0.), c=vec3(0.);
    ${modes.map(([x,z,,,,,,gx,gz,focus,xx,zz,xz],i)=>`
    {
      float phase=dot(theta,vec2(${x}.,${z}.))+modeInput[${i}].x;
      vec2 phasor=modeInput[${i}].y*vec2(cos(phase),sin(phase));
      g+=vec3(${gx},${gz},${focus})*phasor.xxy;
      c+=vec3(${xx},${zz},${xz})*phasor.y;
    }`).join('')}
    vec2 d=vec2(1.)-c.xy;
    float det=d.x*d.y-c.z*c.z;
    vec2 tilt=-(d.yx*g.xy+c.z*g.yx)/max(.30,det);
    gl_FragColor=clamp(.5+vec4(tilt*2.4,g.z*.62,(1.-det)*1.5),0.,1.);
  }
`;


// Check the single-sample color/depth attachments after allocation, not on
// every frame. A complete default canvas is not the requested framebuffer.
// Never hide a scene render error or publish a partially rendered target.
export function riverTarget(renderer,target){
  let ready=false,disabled=false;
  function invalidate(){ready=false;}
  const canvas=renderer.domElement;
  canvas?.addEventListener('webglcontextrestored',invalidate);
  target.addEventListener('dispose',invalidate);
  return {
    ready:()=>ready,
    bind(){
      if(disabled)return false;
      if(ready){
        renderer.setRenderTarget(target);
        return true;
      }
      try{
        renderer.setRenderTarget(target);
        const gl=renderer.getContext?.();
        // Only a WebGLRenderer supplies a context. Controller test doubles
        // have no GPU allocation to inspect.
        if(gl){
          const texture=point=>gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER,point,
            gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE)===gl.TEXTURE;
          if(!gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) ||
             gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE ||
             !texture(gl.COLOR_ATTACHMENT0) || (target.depthTexture&&!texture(gl.DEPTH_ATTACHMENT)))
            throw Error('incomplete color or depth attachments');
        }
        ready=true;
        return true;
      }catch(error){
        console.warn('River offscreen target unavailable',target.texture.name,error);
        disabled=true;
        return false;
      }
    },
    dispose(){
      canvas?.removeEventListener('webglcontextrestored',invalidate);
      target.removeEventListener('dispose',invalidate);
      ready=false;
      target.dispose();
    }
  };
}

// The Rori field is driven by weather direction times authored scale.
// Phase always travels at its own angular frequency. Missing or rejected
// wind retains the unforced spectrum, exactly as in the native path.
export function makeRiverWaves(renderer,THREE){
  const target=new THREE.WebGLRenderTarget(side,side,{
    depthBuffer:false,stencilBuffer:false,generateMipmaps:false,
    minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,
    wrapS:THREE.RepeatWrapping,wrapT:THREE.RepeatWrapping,
    type:THREE.UnsignedByteType,format:THREE.RGBAFormat,colorSpace:THREE.NoColorSpace
  });
  target.texture.name='Rori swell field';
  const output=riverTarget(renderer,target);
  const data=new Float32Array(2*modes.length);
  const material=new THREE.ShaderMaterial({
    uniforms:{modeInput:{value:data}},vertexShader,fragmentShader,
    toneMapped:false,depthWrite:false,depthTest:false,blending:THREE.NoBlending
  });
  const scene=new THREE.Scene(),camera=new THREE.Camera();
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  const mesh=new THREE.Mesh(geometry,material);
  mesh.frustumCulled=false;
  scene.add(mesh);
  let closed=false,then,dx=0,dz=0;
  function update(seconds,windX=.5,windZ=0) {
    if(closed||!Number.isFinite(seconds)||seconds<0||seconds>=1e8){then=undefined;return false;}
    const t=Math.fround(seconds),dt=t-then;
    const valid=Number.isFinite(windX)&&Number.isFinite(windZ)&&Math.max(Math.abs(windX),Math.abs(windZ))<=100;
    if(valid) {
      const a=dt>=0&&dt<=.5?dt/(dt+.85):1;
      dx+=a*(windX-dx);
      dz+=a*(windZ-dz);
    }
    const scale=1/(.82+Math.hypot(dx,dz)),wind=1-.82*scale;
    for(let i=0;i<modes.length;i++){
      const m=modes[i];
      data[2*i]=(m[3]-m[2]*t)%(2*Math.PI);
      data[2*i+1]=valid?m[6]+wind*(.84-m[6])+.34*scale*(m[4]*dx+m[5]*dz):1;
    }
    const last=renderer.getRenderTarget(),face=renderer.getActiveCubeFace?.()??0,level=renderer.getActiveMipmapLevel?.()??0;
    then=undefined;
    try{
      if(!output.bind())return false;
      renderer.render(scene,camera);
      if(valid)then=t;
      return true;
    }finally{
      renderer.setRenderTarget(last,face,level);
    }
  }
  function dispose() {
    if(closed)return;
    closed=true;
    output.dispose();geometry.dispose();material.dispose();
  }
  return {texture:target.texture,swellDrive:data.subarray(0,8),update,dispose};
}

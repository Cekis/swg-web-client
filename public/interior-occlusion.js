// Contact lighting for the local HD interior preview. Recover metric view
// positions from the opaque scene depth. Do not treat a depth step as a
// surface normal or darken the silhouettes behind foreground geometry.
const vertexShader=`
  void main(){gl_Position=vec4(position.xy,0.,1.);}
`;
const shared=`
  uniform sampler2D surface;
  uniform vec2 extent;
  uniform vec2 clipping;
  float distanceAt(vec2 uv){
    float d=texture2D(surface,uv).r;
    return clipping.x*clipping.y/mix(clipping.y,clipping.x,d);
  }
`;
const occlusion=shared+`
  uniform vec2 halfSize;
  uniform vec2 slope;
  vec3 viewAt(vec2 uv){
    return vec3((2.*uv-1.)*slope,-1.)*distanceAt(uv);
  }
  vec3 tangentAt(vec3 p,vec2 uv,vec2 d) {
    vec3 a=p-viewAt(uv-d), b=viewAt(uv+d)-p;
    return dot(a,a)<dot(b,b)?a:b;
  }
  // Separate depth on either side of each 2x2 footprint during upsampling.
  // Two bytes cover 64 metres in approximately one-millimetre steps.
  vec4 storeSample(float amount,float z){
    float n=floor(clamp(z*1023.,0.,65535.)+.5);
    return vec4(amount,floor(n/256.)/255.,mod(n,256.)/255.,1.);
  }
  void main(){
    vec2 uv=(floor(gl_FragCoord.xy*extent/halfSize)+.5)/extent;
    vec2 pixel=1./extent;
    vec3 p=viewAt(uv);
    float z=-p.z;
    vec3 n=cross(tangentAt(p,uv,vec2(pixel.x,0.)),tangentAt(p,uv,vec2(0.,pixel.y)));
    if(z>=40. || dot(n,n)<1.e-20){
      gl_FragColor=storeSample(0.,z);
      return;
    }
    n=normalize(n);
    float span=6.28318530718/float(AK_OCCLUSION_RAYS);
    float phase=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    float total=0.;
    const float radius=.82;
    float range=clamp(.5*extent.y*radius/(slope.y*z),3.,.07*extent.y);
    for(int i=0;i<AK_OCCLUSION_RAYS;i++){
      float a=(float(i)+phase)*span;
      vec2 ray=vec2(cos(a),sin(a));
      float horizon=0.;
      for(int j=0;j<4;j++){
        float t=(float(j)+.52+.48*phase)*.25;
        vec2 uv1=uv+floor(ray*(1.+range*t*t)+.5)*pixel;
        if(min(uv1.x,uv1.y)<=0. || max(uv1.x,uv1.y)>=1.)continue;
        vec3 d=viewAt(uv1)-p;
        float r2=dot(d,d);
        // The bias is in metres. Sample the highest local horizon once
        // per direction so a single large surface cannot count four times.
        float elevation=(dot(d,n)-.0015)*inversesqrt(max(r2,1.e-9));
        horizon=max(horizon,max(0.,elevation-.055)*max(0.,1.-r2/(radius*radius)));
      }
      total+=horizon;
    }
    gl_FragColor=storeSample(total/float(AK_OCCLUSION_RAYS)*(1.-smoothstep(24.,40.,z)),z);
  }
`;
const compose=shared+`
  uniform sampler2D illumination;
  uniform sampler2D frame;
  uniform vec2 halfSize;
  void main(){
    vec2 uv=gl_FragCoord.xy/extent;
    vec2 origin=uv*halfSize-.5;
    vec2 base=floor(origin);
    float z=distanceAt(uv);
    float sum=0., mass=.001;
    for(int y=0;y<2;y++)for(int x=0;x<2;x++){
      vec2 key=base+vec2(float(x),float(y));
      vec3 s=texture2D(illumination,(key+.5)/halfSize).rgb;
      float delta=(z-dot(s.gb,vec2(256.,1.))*(255./1023.))/(.008+.007*z);
      vec2 w=1.-abs(key-origin);
      float share=w.x*w.y/(1.+delta*delta);
      sum+=s.r*share;
      mass+=share;
    }
    // Match a direct 8-bit canvas, including its encoded-domain blending.
    // Decode after the original transparent and additive queue has finished.
    vec3 lit=sRGBTransferEOTF(texture2D(frame,uv)).rgb;
    float ambient=1.-smoothstep(.60,.99,max(max(lit.r,lit.g),lit.b));
    gl_FragColor=vec4(lit*(1.-ambient*min(.75,1.42*sum/mass)),1.);
    #include <colorspace_fragment>
  }
`;

export function createInteriorOcclusion(T,renderer,profile) {
  if(!renderer || !profile.hd || !profile.lines || ![5,8].includes(profile.contactRays))return;
  if(T.REVISION!=='180'||renderer.outputColorSpace!==T.SRGBColorSpace||renderer.xr?.isPresenting)return;
  const gl=renderer.getContext();
  // Preserve native edge coverage. On hardware without matching RGBA8
  // and depth samples, leave the ordinary direct renderer in control.
  const supported=format=>gl.getInternalformatParameter(gl.RENDERBUFFER,format,gl.SAMPLES);
  const colors=supported(gl.RGBA8), depths=supported(gl.DEPTH_COMPONENT24);
  const wanted=gl.getContextAttributes()?.antialias?gl.getParameter(gl.SAMPLES):0;
  const samples=wanted && [4,2].find(n=>n<=wanted && colors?.includes(n) && depths?.includes(n));
  if(wanted && !samples)return;

  // MAX_TEXTURE_SIZE can exceed renderbuffer limits on a constrained GPU.
  const renderLimit=gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
  const extent=new T.Vector2(),halfSize=new T.Vector2(),clipping=new T.Vector2(),slope=new T.Vector2();
  const uniforms={extent:{value:extent},halfSize:{value:halfSize},clipping:{value:clipping},slope:{value:slope},
    surface:{value:null},frame:{value:null},illumination:{value:null}};
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  const pass=(name,fragmentShader,defines={})=>{
    const material=new T.ShaderMaterial({name,vertexShader,fragmentShader,defines,uniforms,
      depthWrite:false,depthTest:false,blending:T.NoBlending,toneMapped:false});
    const mesh=new T.Mesh(geometry,material);
    mesh.frustumCulled=false;
    return mesh;
  };
  const gather=pass('CellContact',occlusion,{AK_OCCLUSION_RAYS:profile.contactRays});
  const finish=pass('CellLight',compose,{AK_OCCLUSION_MIX:1});
  const lens=new T.Camera();
  let sceneTarget,lightTarget,disabled=false;
  function release(){
    sceneTarget?.dispose();
    lightTarget?.dispose();
    sceneTarget=lightTarget=undefined;
    uniforms.surface.value=uniforms.frame.value=uniforms.illumination.value=null;
  }
  function allocate(w,h){
    release();
    halfSize.set(Math.ceil(w/2),Math.ceil(h/2));
    const filters={minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false};
    sceneTarget=new T.WebGLRenderTarget(w,h,{...filters,samples,colorSpace:T.SRGBColorSpace,internalFormat:'RGBA8',
      depthTexture:new T.DepthTexture(w,h,T.UnsignedIntType)});
    // Pinned to r180. Three chooses the output transfer for the default
    // canvas and presentation targets only. This target carries display
    // values in ordinary RGBA8 on both sides of the resolve, exactly as
    // the direct canvas does. No global renderer or XR state is changed.
    sceneTarget.isXRRenderTarget=true;
    lightTarget=new T.WebGLRenderTarget(halfSize.x,halfSize.y,{...filters,depthBuffer:false});
    uniforms.surface.value=sceneTarget.depthTexture;
    uniforms.frame.value=sceneTarget.texture;
    uniforms.illumination.value=lightTarget.texture;
    // Test both color and depth. FRAMEBUFFER_COMPLETE alone would also
    // accept the canvas or a framebuffer that lost its depth attachment.
    function complete(depth){
      const attached=point=>{
        const type=gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER,point,gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE);
        return type===gl.TEXTURE || type===gl.RENDERBUFFER;
      };
      return !!gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) &&
        gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE &&
        attached(gl.COLOR_ATTACHMENT0) && (!depth || attached(gl.DEPTH_ATTACHMENT));
    }
    for(const target of [sceneTarget,lightTarget]){
      renderer.setRenderTarget(target);
      if(!complete(target===sceneTarget))return false;
    }
    if(samples){
      // Three r180 normally keeps a separate resolve framebuffer behind
      // the multisample draw buffer. Select the resolved texture attachments
      // once without issuing a draw or changing the cached resource handles.
      try{
        sceneTarget.samples=0;
        renderer.setRenderTarget(sceneTarget);
        if(!complete(true))return false;
      }finally{
        sceneTarget.samples=samples;
      }
    }
    return true;
  }
  return {
    draw(scene,camera){
      if(disabled || renderer.getRenderTarget() || gl.isContextLost())return false;
      renderer.getDrawingBufferSize(extent);
      const {x:w,y:h}=extent;
      if(w<8 || h<8 || w*h>profile.pixelLimit ||
         Math.max(w,h)>Math.min(renderer.capabilities.maxTextureSize,renderLimit)){
        release();
        return false;
      }
      try{
        if(sceneTarget?.width!==w || sceneTarget.height!==h){
          try{
            disabled=!allocate(w,h);
          }catch(error){
            disabled=true;
            console.warn('Interior contact targets unavailable',error);
          }
          if(disabled)return false;
        }
        clipping.set(camera.near,camera.far);
        const m=camera.projectionMatrix.elements;
        slope.set(1/m[0],1/m[5]);
        renderer.setRenderTarget(sceneTarget);
        renderer.render(scene,camera);
        renderer.setRenderTarget(lightTarget);
        renderer.render(gather,lens);
        renderer.setRenderTarget(null);
        renderer.render(finish,lens);
        return true;
      }catch(error){
        // Do not swallow asset, scene or shader faults. Release attachments
        // and leave any subsequent draw on the direct path.
        disabled=true;
        throw error;
      }finally{
        try{renderer.setRenderTarget(null)}finally{if(disabled)release()}
      }
    },
    release,
    dispose(){
      disabled=true;
      release();
      geometry.dispose();
      gather.material.dispose();
      finish.material.dispose();
    }
  };
}

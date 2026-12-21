import * as THREE from './three.module.js';
import {makeRiverWaves,waveGLSL,riverTarget} from './river-waves.js';
import {roriHDLights} from './rori-sky.js';

// Reflect the view, then promote the water plane to the near plane. The
// render target includes only the air side of the bank, trees and sky.
export function reflectCamera(eye,mirror,height,viewScale=1,clipBias=.008) {
  if(eye.position.y<=height+.02)return false;
  mirror.position.copy(eye.position);
  mirror.position.y=2*height-eye.position.y;
  const dir=eye.getWorldDirection(new THREE.Vector3());
  dir.y*=-1;
  mirror.up.set(0,1,0).applyQuaternion(eye.quaternion);
  mirror.up.y*=-1;
  mirror.lookAt(dir.add(mirror.position));
  mirror.updateMatrixWorld();
  const plane=new THREE.Plane(new THREE.Vector3(0,1,0),-height-clipBias).applyMatrix4(mirror.matrixWorldInverse);
  const clip=new THREE.Vector4(...plane.normal.toArray(),plane.constant);
  // Reserve a guard band in the reflected view. Waves then have valid
  // scene samples beyond the edge of the main camera. Keep its lens intact.
  const p=mirror.projectionMatrix.copy(eye.projectionMatrix).elements;
  if(!Number.isFinite(viewScale)||viewScale<=0||viewScale>1)return false;
  for(const n of [0,1,4,5,8,9,12,13])p[n]*=viewScale;
  mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
  const corner=new THREE.Vector4(Math.sign(clip.x),Math.sign(clip.y),1,1).applyMatrix4(mirror.projectionMatrixInverse);
  const denom=clip.dot(corner);
  if(!Number.isFinite(denom)||denom<1e-6)return false;
  clip.multiplyScalar(2/denom);
  p[2]=clip.x-p[3];p[6]=clip.y-p[7];p[10]=clip.z-p[11];p[14]=clip.w-p[15];
  mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
  return true;
}

// Only rays below the eye horizon reach a horizontal water surface.
// A level 4K camera otherwise spends half the mirror rows above that
// horizon. Reframe those rows without changing the eye, depth or gutter.
function focusRiver(eye,mirror,viewScale,height){
  const p=eye.projectionMatrix.elements,m=eye.matrixWorld.elements;
  // Off-axis and rolled lenses keep the original projection.
  if(!(eye.isPerspectiveCamera&&m[5]>.001&&Math.abs(m[1])<1e-8&&
       p[5]>0&&p[8]===0&&p[9]===0&&p[11]===-1))return 1;
  const horizon=p[5]*m[9]/m[5];
  if(!Number.isFinite(horizon)||horizon>=1)return 1;
  // Anchor the bottom of the original lens. A 2x ceiling still leaves
  // room for a full ripple at 1440x810 with the existing overscan.
  const scale=Math.min(2/(1+Math.max(0,horizon)),(.5-.5*viewScale-.5/height)/(.014*viewScale));
  const a=mirror.projectionMatrix.elements;
  a[5]*=scale;
  a[9]-=(scale-1)*viewScale;
  mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
  return scale;
}

// The walking sampler ends at the 192 m boundary. The actual terrain fans
// continue beyond it. Project each wet face at its real water elevation,
// including the long edges where neighbouring LODs were stitched.
function wetFans(surface,g){
  const p=g.attributes?.position,idx=g.index?.array,n=p?.count;
  if(surface.size!==193||surface.step!==2||surface.half!==192||surface.water!==0||
     !g.isBufferGeometry||!p?.isBufferAttribute||p.itemSize!==3||p.normalized||
     !(p.array instanceof Float32Array)||n<9||n%9||n>65535||
     !(idx instanceof Uint16Array)||idx.length%3||idx.length<2*n||idx.length>24*n/9)return;
  const xyz=p.array,keys=new Uint16Array(n);
  const ix=[],position=[],depth=[];
  function vertex(i){
    if(!keys[i]){
      const k=i*3;
      position.push(xyz[k],0,xyz[k+2]);
      keys[i]=depth.push(-xyz[k+1]);
    }
    return keys[i]-1;
  }
  for(let t=0;t<idx.length;t+=3){
    const a=idx[t],b=idx[t+1],c=idx[t+2];
    // One centre and two distinct neighbours from the same fan.
    if(a%9||a>=n||b<=a||c<=a||b>a+8||c>a+8||b===c)return;
    const low=Math.min(xyz[3*a+1],xyz[3*b+1],xyz[3*c+1]);
    if(!Number.isFinite(low))return;
    if(low<0)ix.push(vertex(a),vertex(b),vertex(c));
  }
  if(!ix.length||!position.every(Number.isFinite)||!depth.every(Number.isFinite))return;
  return {ix,position,depth};
}

export function wetCells(surface,terrainFans) {
  const fans=terrainFans&&wetFans(surface,terrainFans);
  if(fans)return wetGeometry(fans.position,fans.depth,fans.ix);
  const {size,step,half,water,at}=surface;
  const position=[],depth=[],ix=[];
  const index=new Map();
  function vertex(i,j){
    const k=i+size*j;
    if(!index.has(k)){
      index.set(k,depth.length);
      position.push(i*step-half,water,half-j*step);
      depth.push(water-at(i,j));
    }
    return index.get(k);
  }
  for(let j=0;j<size-1;j++)for(let i=0;i<size-1;i++){
    if(Math.min(at(i,j),at(i+1,j),at(i,j+1),at(i+1,j+1))>=water)continue;
    const a=vertex(i,j),b=vertex(i+1,j),c=vertex(i+1,j+1),d=vertex(i,j+1);
    if(surface.reversed?.(i,j))ix.push(a,b,d,b,c,d);
    else ix.push(a,b,c,a,c,d);
  }
  return wetGeometry(position,depth,ix);
}

function wetGeometry(position,depth,ix){
  const geo=new THREE.BufferGeometry();
  geo.setIndex(ix);
  geo.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geo.setAttribute('waterDepth',new THREE.Float32BufferAttribute(depth,1));
  geo.computeBoundingSphere();
  return geo;
}

// Browser HD path. All spatial frequencies are in metres on the native X/Z
// ground plane. Split UV origins from the local mesh before taking derivatives.
export function riverPhases(seconds){
  const wrap=x=>x-Math.floor(x);
  const angle=x=>x%(2*Math.PI);
  const t=Number.isFinite(seconds)?seconds:0;
  const x=6328,z=6422,u=x*.075+.008*t,v=z*.075-.013*t;
  return {
    tint:[wrap(u),wrap(v)],
    normals:[wrap(u*1.65),wrap(v*1.65),wrap(z*.24-.019*t),wrap(x*.24+.012*t)],
    micro:[wrap(v*4.1+.030*t),wrap(u*4.1-.021*t)],
    ripple:[angle(3.9*x+2.6*z+1.6*t),angle(-2.2*x+5.2*z-1.4*t)],
    swell:[angle(.95*x+1.24*z+.95*t),angle(-1.48*x+.48*z-.74*t)]
  };
}

const vertexShader=/* glsl */`
  uniform mat4 viewClip;
  attribute float waterDepth;
  varying float depth;
  varying vec3 world;
  varying vec4 reflected;
  void main(){
    depth=waterDepth;
    world=(modelMatrix*vec4(position,1.)).xyz;
    reflected=viewClip*vec4(world,1.);
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }`;

const fragmentShader=/* glsl */`
  varying float depth;
  varying vec3 world;
  varying vec4 reflected;
  uniform mat4 viewClip;
  ${waveGLSL}
  uniform float waveReady,rippleGain,mirrorFocus;
  #if RIVER_RESOLVE_RIPPLES
    uniform vec2 rippleBandwidth;
  #endif
  uniform sampler2D image,surfaceMap,pigment,sceneColor;
  uniform highp sampler2D mirrorDepth;
  uniform mat4 inverseClip,projectionMatrix;
  uniform samplerCube environmentMap;
  uniform vec3 sky,keyDir,keyRGB;
  uniform vec2 tintOffset,microOffset,ripplePhase,swellPhase,screenSize,mirrorSize;
  uniform vec4 normalOffset;
  uniform float reflectionReady,sceneReady,cubeReady,rho;
  const vec3 basis=vec3(1.,1.,-1.);
  vec3 encoded(vec3 c){return sRGBTransferOETF(vec4(max(c,vec3(0.)),1.)).rgb;}
  vec3 skyAt(vec3 ray){
    // The original cube uses game directions. Three inverts the Z axis
    // on import. Sample in the archive's orientation and avoid a second flip.
    if(cubeReady>.5)return encoded(textureCube(environmentMap,ray,1.5).rgb);
    return encoded(sky);
  }
  float boundary(vec2 uv,vec2 size){
    vec2 edge=min(uv,1.-uv)*size;
    return smoothstep(.5,10.5,min(edge.x,edge.y));
  }
  // HD river only. p is local native X,Z in metres, column is Ywater - Ybed
  // from wetCells, V is normalized surface-to-eye in native axes.
  // Call before the depth discard or any other divergent control flow.
  // On one terrain triangle, column(p) is affine. A descending ray R
  // intersects the bed at t = column / (-R.y - dot(grad(column),R.xz)).
  // Sample both rays before any fragment rejection so derivatives are valid.
  float riverContactCoverage(vec2 p, float column, vec3 V, float snellPath, vec3 transmitted,
                             out float eyePath, out float travel, out float valid, out float optical, out vec3 bankEdge) {
    highp vec3 dx = dFdx(vec3(p, column));
    highp vec3 dy = dFdy(vec3(p, column));
    highp vec3 plane = cross(dx,dy);
    highp float det = abs(plane.z);
    highp float scale = length(dx.xy)*length(dy.xy);
    // Depend on angular conditioning, independent of pixel or mesh size.
    // The floor also protects degenerate or constant positions.
    highp float stable = smoothstep(.002,.01,det/max(scale,1.e-12));
    highp vec2 slope = -plane.xy*(sign(plane.z)/max(det,1.e-12));
    highp float rate = V.y + dot(V.xz,slope);
    // A reflected ray meets this same soil plane only if the bank
    // rises faster than the ray. Keep a continuous weight at grazing.
    bankEdge=vec3(dx.z,dy.z,stable*smoothstep(0.,.035,rate-2.*V.y)*
                            (1.-smoothstep(.07,.13,V.y)));
    highp float trust = stable*smoothstep(.015,.035,rate);
    highp float distanceInWater = max(column,0.)/max(.015,rate);
    eyePath=mix(snellPath,distanceInWater,trust);
    float down=max(.25,-transmitted.y);
    float approach=down-dot(transmitted.xz,slope);
    float fit=max(column,0.)/max(.05,approach);
    // A tangent plane is local. Fade its authority beyond two metres or
    // near grazing angles rather than projecting across a bank.
    float shortRay=clamp(25.-10.*fit,0.,1.);
    float wellConditioned=clamp(min(50.*V.y-2.,20.*approach-1.),0.,1.);
    valid=stable*shortRay*wellConditioned*clamp(18.-eyePath,0.,1.);
    float contact=smoothstep(.04,.19,V.y)*clamp((10.-eyePath)*.25,0.,1.);
    optical=eyePath*mix(1.,clamp(V.y/down,0.,1.),contact);
    travel=mix(min(optical,2.5),fit,valid);
    return mix(smoothstep(0.,.105,snellPath),
               smoothstep(0.,.22,distanceInWater),trust);
  }
  void main(){
    vec3 delta=(cameraPosition-world)*basis;
    float distanceToEye=max(.0001,length(delta));
    vec3 V=delta/distanceToEye;
    vec2 p=world.xz*vec2(1.,-1.);
    vec2 dpX=dFdx(p),dpY=dFdy(p);
    float footprint=max(length(dpX),length(dpY));
    float fade=clamp(1.-.68*footprint,0.,1.);
    vec2 waves=vec2(0.),smallWaves=vec2(0.);
    float relief=0.;
    #if RIVER_NORMALS
      vec4 a=texture2D(surfaceMap,p*(.075*1.65)+normalOffset.xy,1.25);
      vec4 b=texture2D(surfaceMap,p.yx*.24+normalOffset.zw,1.60);
      waves=a.rg+b.gr-1.;
      relief=clamp(a.a+b.a-1.05,-.45,.45);
      smallWaves=(texture2D(surfaceMap,p.yx*(.075*4.1)+microOffset,.55).gr-.5)*fade;
    #endif
    vec4 spectral=vec4(0.);
    vec2 broad,reflectedBroad;
    if(waveReady>.5){
      spectral=spectralAt(p);
      broad=spectral.rg/2.4;
      reflectedBroad=broad*.30;
    }else{
      vec2 ripples=sin(vec2(dot(p,vec2(3.9,2.6)),dot(p,vec2(-2.2,5.2)))+ripplePhase);
      vec2 swell=sin(vec2(dot(p,vec2(.95,1.24)),dot(p,vec2(-1.48,.48)))+swellPhase+.46*relief);
      vec2 basin=vec2(.61*swell.x-.83*swell.y,.79*swell.x+.27*swell.y);
      broad=basin*.016+ripples*.019;
      reflectedBroad=basin*.0048+ripples*.0058;
    }
    vec2 slope=(broad+waves*(.44+.13*relief))*fade;
    vec3 N=normalize(vec3(slope.x,1.,slope.y));
    vec3 sparkle=normalize(N+vec3(smallWaves.x,0.,smallWaves.y)*.58);
    vec3 air=encoded(sky);
    vec3 tint=air;
    #if RIVER_PIGMENT
      tint=encoded(texture2D(pigment,p*.075+tintOffset).rgb);
    #endif
    // Wet triangle depth is vertical. Estimate a path through a locally
    // horizontal bed using Snell's law. Thin shorelines retain the dry scene.
    float facing=clamp(dot(N,V),0.,1.);
    vec3 ray=refract(-V,N,.75);
    float down=max(.25,-ray.y);
    float path=min(18.,depth/down);
    float eyePath,travelMeters,planeTrust,optical;
    vec3 bankEdge;
    float coverage=riverContactCoverage(p,depth,V,path,ray,eyePath,travelMeters,planeTrust,optical,bankEdge);
    if(depth<=0.)discard;
    // Native water's depth ramps follow the direct eye path. The bed
    // contribution below follows the refracted ray instead.
    path=clamp(eyePath,0.,18.);
    float incidence=clamp(mix(V.y,facing,.30),0.,1.);
    float grazing=1.-incidence;
    float fresnel=.02+.98*pow(grazing,5.);
    fresnel+=(1.-fresnel)*(.055+.25*grazing*grazing)*smoothstep(.015,.18,path);

    // Attenuate short wavelengths in reflected features with distance.
    // Distort the oblique camera's projected coordinates, not the geometry.
    vec2 mirrorSlope=(reflectedBroad+waves*(.087+.046*relief))*
                      fade*clamp(.40+V.y*2.45,0.,1.);
    vec3 normalLow=normalize(vec3(mirrorSlope.x,1.,mirrorSlope.y));
    vec3 horizonRay=reflect(-V,normalLow);
    vec3 reflection=skyAt(horizonRay);
    if(reflectionReady>.5&&reflected.w>.001){
      vec2 projected=reflected.xy/reflected.w;
      // Read depth at the unperturbed pixel center. For this oblique
      // projection the inverse homogeneous w equals 1 / receiver clip.w.
      // The remaining ray fraction is zero at the waterline and one at sky.
      vec2 line=projected*.5+.5;
      vec2 inset=.5/mirrorSize;
      float viewScale=1.-2.*min(.1,.014+11./min(mirrorSize.x,mirrorSize.y));
      #if RIVER_BED
        // At a dry boundary a bilinear mirror sample can straddle the
        // clipped half-plane. Offset only its unsupported fraction into
        // water. The virtual camera reverses X, not framebuffer Y.
        if(mirrorFocus>1. && sceneReady>.5 && bankEdge.z>0.){
          vec2 grad=vec2(-bankEdge.x,bankEdge.y)*screenSize/
                    (mirrorSize*viewScale*vec2(1.,mirrorFocus));
          float span=max(length(grad),1.e-6);
          float move=max(0.,.85-depth/span)*bankEdge.z;
          line+=grad*(move/span)/mirrorSize;
        }
      #endif
      vec2 sampleAt=(floor(clamp(line,inset,1.-inset)*mirrorSize)+.5)/mirrorSize;
      float z=texture2D(mirrorDepth,sampleAt).r;
      vec4 receiver=inverseClip*vec4(sampleAt*2.-1.,z*2.-1.,1.);
      // The nearest depth texel is on a slightly different ray. Recover
      // receiver height above the virtual eye on that exact ray.
      float span=receiver.y-(world.y-delta.y)*receiver.w;
      float freePath=z>=.999999?1.:clamp(1.-delta.y*receiver.w/max(span,1.e-6),0.,1.);
      // Differential of reflect(-V,N) at the horizontal normal. The factor
      // of two cancels the clip-to-UV factor of one half on both axes.
      #if RIVER_RESOLVE_RIPPLES
        // Limit only the reflected ray's displacement across a mirror texel.
        // Preserve the original transfer at contact, shading and refraction.
        if(waveReady>.5){
          // The displacement weight incorporates freePath below. Using
          // it once here leaves path/(1+K*path) monotone at steep angles.
          vec2 cycles=rippleBandwidth*footprint;
          vec2 passBand=1./(1.+cycles*cycles*freePath);
          mirrorSlope=(reflectedBroad*passBand.x+waves*(.087+.046*relief)*passBand.y)*
                      fade*clamp(.40+V.y*2.45,0.,1.);
          #if RIVER_LONG_SWELL
            // Leave close detail and the unresolved horizon alone. Compute
            // derivatives before discard. Keep contact and travel caps below.
            if(mirrorFocus>1. && footprint>.03 && footprint<1./.68){
              float weight=smoothstep(.03,.125,footprint)*(1.-smoothstep(.6,1./.68,footprint));
              vec2 recovered=resolvedSwell(p,dpX,dpY,mirrorFocus,rippleBandwidth.x,
                                           freePath,fade*passBand.x);
              mirrorSlope+=recovered*(.30*weight*clamp(.40+V.y*2.45,0.,1.));
            }
          #endif
        }
      #endif
      vec3 slopeRay=vec3(V.y*mirrorSlope.x,dot(V.xz,mirrorSlope),V.y*mirrorSlope.y);
      vec4 tilt=viewClip*vec4(slopeRay*basis,0.);
      vec2 moved=(tilt.xy-projected*tilt.w)*(distanceToEye/reflected.w);
      vec2 room=max(vec2(0.),min(line,1.-line)-inset);
      // Bound travel in the main lens before applying ripple gain.
      // The derivative already includes the mirror's overscan scale.
      vec2 travel=min(.014*viewScale*vec2(1.,mirrorFocus),room);
      float weight=rippleGain*freePath*smoothstep(.075,.45,eyePath);
      vec2 uv=line+weight*clamp(moved,-travel,travel);
      vec3 mirror=texture2D(image,uv).rgb;
      #if !RIVER_DISPLAY_MIRROR
        mirror=encoded(mirror);
      #endif
      reflection=mix(reflection,mirror,boundary(line,mirrorSize));
    }

    float haze=clamp(24.*rho,0.,1.);
    float forwardScatter=.70/max(.45,1.+.48*dot(V,keyDir));
    vec3 key=keyRGB*(clamp(keyDir.y,0.,1.)*(1.-.65*haze));
    vec3 scatter=(tint*vec3(.21,.34,.26)+vec3(.021,.067,.085))*
                 clamp(.11+air*1.12+key*forwardScatter*.52,0.,1.);
    vec3 direct=scatter,bed=scatter;
    float evidence=0.;
    if(sceneReady>.5){
      // Project the actual underwater hit through this eye. Ray directions
      // are in native coordinates, viewMatrix uses the imported Z convention.
      vec2 here=gl_FragCoord.xy/screenSize;
      vec3 toBed=mat3(viewMatrix)*((travelMeters*ray-delta)*basis);
      vec4 clip=projectionMatrix*vec4(toBed,1.);
      vec2 projected=clip.xy/max(.0001,clip.w)*.5+.5;
      vec2 inset=.5/screenSize;
      float onScreen=boundary(projected,screenSize)*step(.0001,clip.w);
      evidence=planeTrust*onScreen;
      direct=texture2D(sceneColor,here).rgb;
      vec2 uv=clamp(mix(here,projected,evidence),inset,1.-inset);
      bed=texture2D(sceneColor,uv).rgb;
    }
    float up=mix(min(optical,18.),travelMeters,evidence);
    float column=min(18.,eyePath*clamp(V.y,0.,1.));
    float downPath=mix(min(column,optical),travelMeters*clamp(down,0.,1.),evidence);
    // The optical thicknesses on the view and light legs are different.
    // Integrate the native single-scattering model in its squared RGB space.
    float muWater=sqrt(.4375+.5625*keyDir.y*keyDir.y);
    float sunLeg=downPath/muWater;
    vec3 inWater=vec3(.75*keyDir.x,muWater,.75*keyDir.z);
    vec3 sigma=vec3(1.29,.825,.748);
    vec3 transmission=exp(-sigma*up);
    vec3 transKey=exp(-sigma*(up+sunLeg));
    float denom=1.-.44*dot(ray,inWater);
    float phase=(1.-.44*.44)/(denom*denom);
    vec3 dye=clamp(tint*vec3(.34,.45,.35)+vec3(.046,.090,.095),0.,1.);
    vec3 albedo=dye*dye;
    vec3 skyVolume=air*air*albedo*vec3(.64,.90,1.);
    vec3 keyVolume=key*key*albedo*(.50*phase);
    float integral=up/max(.001,up+sunLeg);
    vec3 source=skyVolume*(1.-transmission)+keyVolume*(1.-transKey)*integral;
    vec2 entry=p+travelMeters*ray.xz+sunLeg*inWater.xz;
    float compression=waveReady>.5?spectralAt(entry).b:0.;
    float focus=compression*clamp(2.2*downPath,0.,1.)*evidence*fade;
    float keyShare=dot(key,vec3(.21,.72,.07));
    float skyShare=dot(air,vec3(.21,.72,.07));
    float directFraction=keyShare/(.001+skyShare+keyShare);
    vec3 transfer=mix(transmission,transKey*max(0.,1.+focus*1.62),directFraction);
    vec3 refracted=source+bed*bed*transfer;
    float rough=clamp(.25+.35*haze+.2*clamp(.5+relief,0.,1.),0.,1.);
    float deep=smoothstep(.06,.90,path);
    vec3 H=normalize(V+keyDir+vec3(0.,.001,0.));
    float crest=dot(sparkle-N,vec3(.54,0.,.74))+.48*dot(slope,vec2(.8,-.6))+spectral.a*.39;
    vec3 diffuseSky=mix(air,skyAt(reflect(-V,sparkle)),.28);
    vec3 surfaceLight=diffuseSky*diffuseSky*clamp(.52+3.8*crest,0.,1.);
    float sheen=(.07+.10*rough)*deep*fade;
    vec3 energy=mix(refracted,mix(reflection*reflection,surfaceLight,sheen),fresnel);
    float highlight=pow(clamp(dot(N,H),0.,1.),116.);
    float flash=pow(clamp(dot(sparkle,H),0.,1.),mix(530.,185.,rough));
    vec3 lit=energy+key*key*(flash*.32*deep+highlight*.26)*fade;
    vec3 knee=max(vec3(.90),energy),over=max(lit-knee,vec3(0.)),room=max(1.-knee,vec3(0.));
    vec3 rgb=sqrt(clamp(min(lit,knee)+over*room/max(room+over,vec3(.000001)),0.,1.));
    // Retain normal transparency if a preview canvas cannot supply a resolve.
    float alpha=coverage*(1.-(1.-fresnel)*transmission.g);
    if(sceneReady>.5){rgb=mix(direct,rgb,coverage);alpha=1.;}
    gl_FragColor=sRGBTransferEOTF(vec4(rgb,alpha));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function river({scene,camera,renderer,surface,maps={},lights,sun,resolution=1440,transmission=true,ripplePercent=18,mirrorAgeMs=33,resolveRipples=false,reflectCards,terrainFans}){
  const geometry=wetCells(surface,terrainFans);
  const normal=maps.wave,base=maps.waterBase;
  const useBed=!!(transmission&&base&&lights&&renderer.copyFramebufferToTexture);
  const cap=Number.isFinite(resolution)?Math.max(256,Math.min(3840,Math.round(resolution))):1440;
  const mirrorDepth=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
  mirrorDepth.minFilter=mirrorDepth.magFilter=THREE.NearestFilter;
  const target=new THREE.WebGLRenderTarget(1,1,{depthBuffer:true,depthTexture:mirrorDepth});
  // Three r180 writes display values directly to RGBA8 presentation targets.
  // Match the camera transfer before alpha blending and omit re-encoding when
  // the reflected color is sampled. No global renderer or XR state changes.
  const display=THREE.REVISION==='180'&&renderer.outputColorSpace===THREE.SRGBColorSpace&&
                !renderer.xr?.isPresenting;
  if(display){
    target.texture.colorSpace=THREE.SRGBColorSpace;
    target.texture.internalFormat='RGBA8';
    target.isXRRenderTarget=true;
  }
  target.texture.name='Rori reflection';
  const output=riverTarget(renderer,target);
  const camera2=new THREE.PerspectiveCamera(),size=new THREE.Vector2();
  const drawReflection=()=>renderer.render(scene,camera2);
  const matrix=new THREE.Matrix4(),clip=new THREE.Matrix4(),frustum=new THREE.Frustum();
  const field=makeRiverWaves(renderer,THREE);
  const percent=Number.isFinite(ripplePercent)?Math.max(0,Math.min(100,ripplePercent)):18;
  const uniforms={
    waveField:{value:field.texture},waveReady:{value:0},rippleGain:{value:percent*.01},
    mirrorFocus:{value:1},mirrorDepth:{value:mirrorDepth},inverseClip:{value:new THREE.Matrix4()},
    image:{value:target.texture},viewClip:{value:matrix},mirrorSize:{value:new THREE.Vector2(1,1)},
    sceneColor:{value:null},screenSize:{value:new THREE.Vector2(1,1)},
    surfaceMap:{value:normal||null},pigment:{value:base||null},environmentMap:{value:null},
    reflectionReady:{value:0},sceneReady:{value:0},cubeReady:{value:0},
    sky:{value:new THREE.Color()},rho:{value:0},keyDir:{value:new THREE.Vector3(0,1,0)},keyRGB:{value:new THREE.Vector3()},
    tintOffset:{value:new THREE.Vector2()},microOffset:{value:new THREE.Vector2()},normalOffset:{value:new THREE.Vector4()},
    ripplePhase:{value:new THREE.Vector2()},swellPhase:{value:new THREE.Vector2()}
  };
  const sampleRipples=resolveRipples===true && percent>0;
  const longSwell=sampleRipples && cap===1440 && percent<=18;
  if(longSwell)uniforms.swellDrive={value:field.swellDrive};
  if(sampleRipples)uniforms.rippleBandwidth={value:new THREE.Vector2()};
  const material=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,toneMapped:false,
    defines:{RIVER_LONG_SWELL:longSwell?1:0,RIVER_RESOLVE_RIPPLES:sampleRipples?1:0,RIVER_DISPLAY_MIRROR:display?1:0,RIVER_NORMALS:normal?1:0,RIVER_PIGMENT:base?1:0,RIVER_BED:useBed?1:0},
    vertexShader,fragmentShader});
  const mesh=new THREE.Mesh(geometry,material);
  // Keep the exact successful source pose. A hit never advances its timestamp.
  const maxAge=Number.isFinite(mirrorAgeMs)?Math.max(0,Math.min(90,Math.trunc(mirrorAgeMs))):33;
  const sourceEye=new THREE.Matrix4(),sourceLens=new THREE.Matrix4(),sourceSize=new THREE.Vector2();
  const sourceSky=new THREE.Color();
  let sourcePlane,sourceFog,sourceNear,sourceFar,previousTime,hits=0;
  let last=-Infinity,closed=false,bed,firstFrame;
  function setPhase(name,phase){
    if(closed||!phase)return false;
    const cube=name==='night'?maps.waterNight:maps.waterDay;
    uniforms.cubeReady.value=cube?.isCubeTexture?1:0;
    uniforms.environmentMap.value=cube?.isCubeTexture?cube:null;
    const source=lights?.[phase.x];
    const rows=roriHDLights(source,phase.raw)||source;
    uniforms.keyRGB.value.fromArray(rows?.[1]??phase.key??[0,0,0]);
    const light=uniforms.keyDir.value;
    if(phase.keyDirection)light.fromArray(phase.keyDirection).normalize();
    else if(sun)light.subVectors(sun.position,sun.target.position).normalize();
    else light.set(0,1,0);
    light.z*=-1;
    last=-Infinity;
    return true;
  }
  // Called after opaque objects and submerged cards, before the water draw.
  // Copy once on the GPU. Resize only at an actual backbuffer transition.
  mesh.onBeforeRender=(gl,_,view)=>{
    uniforms.sceneReady.value=0;
    if(closed||!useBed||gl!==renderer||view!==camera||gl.getRenderTarget()!==null||
       gl.outputColorSpace!==THREE.SRGBColorSpace)return;
    gl.getDrawingBufferSize(size);
    if(!size.x||!size.y)return;
    if(!bed||!uniforms.screenSize.value.equals(size)){
      bed?.dispose();
      bed=new THREE.FramebufferTexture(size.x,size.y);
      // The opaque gameplay canvas supplies RGB, so requesting RGBA during
      // copyTexSubImage2D fails on WebGL2. TexStorage requires a sized format.
      bed.format=THREE.RGBFormat;
      bed.internalFormat='RGB8';
      bed.minFilter=bed.magFilter=THREE.LinearFilter;
      bed.generateMipmaps=false;
      uniforms.sceneColor.value=bed;
      uniforms.screenSize.value.copy(size);
    }
    gl.copyFramebufferToTexture(bed);
    uniforms.sceneReady.value=1;
  };
  function update(now,changed){
    if(closed)return;
    const eligible=uniforms.reflectionReady.value;
    // A skipped, interrupted or invalid frame must not publish the old pair.
    uniforms.reflectionReady.value=0;
    uniforms.waveReady.value=0;
    if(!Number.isFinite(now))return;
    const ordered=now>=previousTime;
    previousTime=now;
    firstFrame??=now;
    const drift=riverPhases((now-firstFrame)*.001);
    uniforms.tintOffset.value.fromArray(drift.tint);
    uniforms.normalOffset.value.fromArray(drift.normals);
    uniforms.microOffset.value.fromArray(drift.micro);
    uniforms.ripplePhase.value.fromArray(drift.ripple);
    uniforms.swellPhase.value.fromArray(drift.swell);
    if(scene.fog)uniforms.sky.value.copy(scene.fog.color);
    uniforms.rho.value=scene.fog?.isFogExp2?scene.fog.density:0;
    if(!geometry.index.count)return;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    if(!frustum.intersectsSphere(geometry.boundingSphere)||camera.position.y<=surface.water+.02){
      uniforms.reflectionReady.value=0;return;
    }
    // The wave clock follows the normal maps, including between mirror refreshes.
    uniforms.waveReady.value=field.update((now-firstFrame)*.001)?1:0;
    uniforms.waveField.value=uniforms.waveReady.value?field.texture:null;
    renderer.getDrawingBufferSize(size);
    const scale=Math.min(.5,cap/Math.max(size.x,size.y,1));
    const width=Math.max(1,Math.round(size.x*scale)),height=Math.max(1,Math.round(size.y*scale));
    if(eligible&&output.ready()&&!changed&&ordered&&hits<2&&now-last<maxAge&&
       width===target.width&&height===target.height&&size.equals(sourceSize)&&
       surface.water===sourcePlane&&camera.near===sourceNear&&camera.far===sourceFar&&
       sourceEye.equals(camera.matrixWorld)&&sourceLens.equals(camera.projectionMatrix)&&
       sourceFog===uniforms.rho.value&&sourceSky.equals(uniforms.sky.value)){
      ++hits;
      uniforms.reflectionReady.value=1;
      return;
    }
    const guard=Math.min(.1,.014+11/Math.min(width,height));
    const fine=resolveRipples===true&&cap===1440&&height>=640&&size.y>=2*height;
    // In the local measured bank frame a 2 cm cut removes the first
    // reflected terrain texel at grazing angles. Keep a positive 2 mm
    // separation to reject the water plane itself after float rounding.
    if(!reflectCamera(camera,camera2,surface.water,1-2*guard,fine?.002:.02))return;
    uniforms.mirrorFocus.value=fine?
      focusRiver(camera,camera2,1-2*guard,height):1;
    target.setSize(width,height);
    uniforms.mirrorSize.value.set(width,height);
    if(sampleRipples){
      // Main pixels per mirror texel after the projection gutter. The
      // 20 m wave tile tops out at 45 cycles. Use its 256-sample Nyquist
      // rate for finer normals. Two box footprints give pi²/3 in the
      // low-frequency squared response, continued with a positive rolloff.
      const span=Math.max(size.x/width,size.y/height)/(1-2*guard);
      const k=span*Math.PI/(20*Math.sqrt(3));
      uniforms.rippleBandwidth.value.set(45*k,128*k);
    }
    matrix.multiplyMatrices(camera2.projectionMatrix,camera2.matrixWorldInverse);
    uniforms.inverseClip.value.copy(matrix).invert();
    const original=renderer.getRenderTarget(),wasVisible=mesh.visible;
    const face=renderer.getActiveCubeFace?.()??0,level=renderer.getActiveMipmapLevel?.()??0;
    sourceEye.copy(camera.matrixWorld);
    sourceLens.copy(camera.projectionMatrix);
    sourceSize.copy(size);
    sourcePlane=surface.water;
    sourceNear=camera.near;
    sourceFar=camera.far;
    sourceFog=uniforms.rho.value;
    sourceSky.copy(uniforms.sky.value);
    mesh.visible=false;
    try{
      if(!output.bind()){
        uniforms.image.value=uniforms.mirrorDepth.value=null;
        return;
      }
      if(reflectCards)reflectCards(drawReflection);
      else drawReflection();
    }finally{
      mesh.visible=wasVisible;
      renderer.setRenderTarget(original,face,level);
    }
    last=now;
    hits=0;
    uniforms.reflectionReady.value=1;
  }
  function dispose(){
    if(closed)return;
    closed=true;
    field.dispose();
    output.dispose();
    bed?.dispose();
    uniforms.sceneColor.value=null;
    uniforms.sceneReady.value=uniforms.reflectionReady.value=0;
    // The viewport owns mesh geometry/material. Shared DDS maps are cached
    // and disposed by textureCache, never by the reflection or resolve.
  }
  return {mesh,setPhase,update,dispose};
}

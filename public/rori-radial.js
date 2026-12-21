// Measured stock radial cards for the optional Ofen survey. Texture lifetime
// belongs to the shared material loader. Water is a separate translucent pass.
import * as THREE from './three.module.js';
import {roriHDLights,surveyAir,surveyAirFragment} from './rori-sky.js';
import {priority} from './visual-loader.js';
import {radialCountsMatch,decodeCards} from './rori-census.js';

import {shadowVertexPars,shadowVertex,shadowFragmentPars,receiveHDShadow,pilotFragment} from './hd-shadow.js';

// The directional map already belongs to the terrain. Compare its packed
// depths before interpolating. Four taps bound the work on overlapping
// translucent leaves. No card writes to the map or the main depth buffer.
const coverShadows=/* glsl */`
#ifdef RORI_COVER
  varying vec3 coverBeam;
  ${shadowFragmentPars}
  ${pilotFragment}
  float coverVisibility(){
    float light=1.;
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS == 1 && defined(SHADOWMAP_TYPE_PCF)
      DirectionalLightShadow lamp=directionalLightShadows[0];
      vec4 q=vDirectionalShadowCoord[0];
      vec3 p=q.xyz/q.w;
      p.z+=lamp.shadowBias;
      if(receiveShadow && all(greaterThan(p,vec3(0.))) && all(lessThan(p,vec3(1.)))){
        vec2 size=lamp.shadowMapSize;
        vec2 f=fract(p.xy*size-.5);
        vec2 a=p.xy-f/size,b=a+1./size;
        float left=texture2DCompare(directionalShadowMap[0],a,p.z);
        float right=texture2DCompare(directionalShadowMap[0],vec2(b.x,a.y),p.z);
        float top=texture2DCompare(directionalShadowMap[0],vec2(a.x,b.y),p.z);
        float last=texture2DCompare(directionalShadowMap[0],b,p.z);
        light=mix(1.,mix(mix(left,right,f.x),mix(top,last,f.x),f.y),lamp.shadowIntensity);
      }
    #endif
    #ifdef RORI_PILOT
      light=min(light,pilotVisibility(airToSurface.xyz+cameraPosition));
    #endif
    return light;
  }
#endif
`;

const cardHalf=`#ifdef RORI_PAIR
  flat varying float coverHalf;
#endif
`;
const vertexShader=(hd,waterline)=>`
#include <fog_pars_vertex>${hd?'\nvarying vec4 airToSurface;':''}
${waterline?`#ifdef RORI_COVER
  varying vec3 coverBeam;
  ${shadowVertexPars}
#endif
`:''}attribute vec3 anchor;
attribute vec3 soil;
attribute vec3 upright;
attribute vec3 across;
attribute vec3 tint;
attribute vec4 shape;
attribute vec4 wind;
attribute vec2 block;
uniform float seconds;
uniform vec3 keyLight;
uniform vec3 sunlight;
uniform vec3 ambientLight;
uniform vec3 lowerLight;
uniform vec3 upperLight;
#if STOCK_RADIAL
uniform vec3 backLight,tangentLight;
varying float visibility;
#ifdef FOG_EXP2
uniform float fogDensity;
#endif
#endif
varying vec2 cardUV;
varying vec4 diffuse;
${waterline?cardHalf:''}varying ${waterline?'vec3':'vec2'} sampleInfo;
#if HD_RADIAL
// partner is fixed in terrain space, and stem.xy carry the two seeded
// strengths. CPU fills stem.zw for the current camera direction.
attribute vec3 partner;
attribute vec4 stem;
vec3 planted(vec3 axis,float t){
  vec3 side=axis*(shape.x*.5);
  float lift=dot(soil,side)/max(.25,dot(soil,upright));
  return side-upright*t*clamp(lift,-.16*shape.y,.16*shape.y);
}
float quadFade(vec3 eye,vec3 side,vec3 rise){
  // Project onto the parallelogram. If outside, minimize over its edges.
  float a=dot(side,side),b=dot(side,rise),c=dot(rise,rise);
  float d=dot(side,eye),e=dot(rise,eye),det=a*c-b*b;
  vec2 q=vec2(c*d-b*e,a*e-b*d)/max(det,1.e-15);
  float d2=1.;
  if(det>1.e-6*a*c&&abs(q.x)<=1.&&q.y>=0.&&q.y<=1.){
    vec3 delta=eye-side*q.x-rise*q.y;
    d2=dot(delta,delta);
  }else{
    for(int i=0;i<2;i++){
      float h=float(i),s=h*2.-1.;
      vec3 u=eye-h*rise-side*clamp((d-h*b)/max(a,1.e-12),-1.,1.);
      vec3 v=eye-s*side-rise*clamp((e-s*b)/max(c,1.e-12),0.,1.);
      d2=min(d2,min(dot(u,u),dot(v,v)));
    }
  }
  return smoothstep(.12,.55,sqrt(d2));
}
#endif
void main(){
  vec3 ray=cameraPosition-anchor;
  float depth=length(ray);
  float feather=.375*(shape.w-shape.z);
  float shoulder=min((shape.w-depth)/feather,shape.z==0.0?1.0:(depth-shape.z)/feather);
  // Native packing truncates the root opacity to eight bits before texturing.
  float alpha=floor(255.0*smoothstep(0.0,1.0,shoulder))/255.0;
  vec3 right=across;
  if(shape.z>0.0){
    // Reflecting Z reverses the cross product. This follows local-Y billboard
    // rotation around the observed pivot even on sloping ground.
    vec3 x=cross(ray,upright);
    if(dot(x,x)>1.e-10)right=normalize(x);
  }
  vec3 cardNormal=soil, pigment=tint;
  #if HD_RADIAL
  bool child=stem.w>0.;
  float t=abs(stem.w);${waterline?`
  #ifdef RORI_PAIR
    t=min(t,1.);
  #endif`:''}
  float scale=child?stem.y:1.;
  vec3 origin=anchor-upright*(shape.y*.03*t);
  vec3 rise=upright*shape.y;
  rise.x+=wind.y*sin(wind.z*(wind.w+wind.x+6.28318530718*seconds));
  vec3 first=planted(right,t),second=planted(partner,t)*stem.y;${waterline?`
  #ifdef RORI_PAIR
    // The blades share a centre line, including the exact wind shear.
    // The camera and the front half of the child are on the same side
    // of the primary. Re-evaluate for the reflected eye as well.
    coverHalf=0.;
    if(stem.w>1.){
      vec3 plane=cross(first,rise);
      float side=dot(plane,cameraPosition-origin)*dot(plane,second);
      coverHalf=((side>=0.)==(stem.w==3.))?1.:-1.;
    }
  #endif`:''}
  vec3 p=origin+(child?second:first)*(2.*position.x)+rise*(position.y*scale);
  alpha=stem.z*(child?t:1.);
  if(depth<shape.x*.5+1.16*shape.y+abs(wind.y)+.55){
    vec3 eye=cameraPosition-origin;
    float one=quadFade(eye,first,rise);
    float two=t>0.?min(one,quadFade(eye,second,rise*stem.y)):one;
    alpha*=child?two:mix(one,two,t);
  }
  alpha=floor(255.*alpha)/255.;
  if(t>0.){
    vec3 side=child?partner:right;
    vec3 tangent=side-soil*dot(soil,side);
    float slope=.55*t*mix(.45,1.65,position.y);
    cardNormal=normalize(soil+tangent*(sign(position.x)*slope));
    float root=stem.x<0.?1.+.25*stem.x*t:(1.-.16*t)*(1.-stem.x*t);
    pigment=floor(255.*tint*mix(root,1.,position.y)+.0001)/255.;
  }
  #else
  vec3 p=anchor+right*(position.x*shape.x)+upright*(position.y*shape.y);
  p.x+=position.y*wind.y*sin(wind.z*(wind.w+wind.x+6.28318530718*seconds));
  #endif
  vec4 mvPosition=modelViewMatrix*vec4(p,1.0);
  gl_Position=projectionMatrix*mvPosition;${hd?'airToSurface=vec4((modelMatrix*vec4(p,1.)).xyz-cameraPosition,gl_Position.w);':''}
  #if STOCK_RADIAL
  // Wave the silhouette, but light the whole card with its captured soil
  // normal, packed tint and the signed sky ramp from the mounted tables.
  float facing=dot(cardNormal,sunlight);
  vec3 hemi=tangentLight+max(facing,0.)*(keyLight-tangentLight)
    +min(facing,0.)*(tangentLight-backLight);
  float fill=max(0.,dot(cardNormal,vec3(0.,.70710678,-.70710678)));
  diffuse=vec4(clamp(pigment*(ambientLight+hemi+upperLight*fill+lowerLight*max(-facing,0.)),0.,1.),alpha);
  ${waterline?`#ifdef RORI_COVER
    // Only remove the front key above the signed sky ramp. Preserve fill,
    // baked stem occlusion and the original clamped vertex response.
    vec3 beam=max(facing,0.)*max(keyLight-tangentLight,vec3(0.));
    vec3 indirect=clamp(pigment*(ambientLight+(hemi-beam)+upperLight*fill+lowerLight*max(-facing,0.)),0.,1.);
    coverBeam=max(diffuse.rgb-indirect,vec3(0.));
    vec3 transformedNormal=normalMatrix*soil;
    vec4 worldPosition=modelMatrix*vec4(p,1.);
    ${shadowVertex}
  #endif
  `:''}visibility=1.;
  #ifdef FOG_EXP2
    visibility=exp(-dot(mvPosition.xyz,mvPosition.xyz)*fogDensity*fogDensity);
  #endif
  #else
  vec3 hemi=mix(lowerLight,upperLight,.5+.5*dot(soil,vec3(0.0,.70710678,-.70710678)));
  diffuse=vec4(tint*(ambientLight+hemi+keyLight*max(0.0,dot(soil,sunlight))),alpha);
  #endif
  sampleInfo=${waterline?'vec3(block,shape.z)':'block'};
  cardUV=uv;
  #if HD_RADIAL
    if(stem.y<0.)cardUV.x=1.-cardUV.x;
  #endif
  #include <fog_vertex>
}`;

// Sample the right MAIN for each sorted instance. Compute implicit UV gradients
// before material selection so adjacent quads can use different texture sizes.
function fragmentShader(count,hd,lane){
  const declarations=[],lookups=[];
  for(let i=0;i<count;i++){
    declarations.push('uniform sampler2D cardMap'+i+';');
    lookups.push('if(sampleInfo.x<'+i+'.5) return textureGrad(cardMap'+i+',cardUV,dx,dy);');
  }
  return `
#include <fog_pars_fragment>${hd?'\nuniform vec3 sunlight;'+surveyAirFragment:''}
#if STOCK_RADIAL
uniform vec3 skyFog;
varying float visibility;
#endif
varying vec2 cardUV;
varying vec4 diffuse;
${lane?cardHalf:''}varying ${lane?'vec3':'vec2'} sampleInfo;${lane?coverShadows:''}
${declarations.join('\n')}
vec4 sampleCard(){
  vec2 dx=dFdx(cardUV),dy=dFdy(cardUV);
  ${lane?`#ifdef RORI_PAIR
    // Derivatives must be taken before discarding the opposite half.
    if(coverHalf!=0. && (cardUV.x>=.5)!=(coverHalf>0.))discard;
  #endif
  `:''}${lookups.join('\n  ')}
  return vec4(0.0);
}
void main(){
${lane?`  vec4 paint=sampleCard();
  gl_FragColor=paint*diffuse;`:'  gl_FragColor=sampleCard()*diffuse;'}
  if(gl_FragColor.a<=sampleInfo.y)discard;${lane?`
  // Clip only after the UV derivatives. Root Y alone misclassifies reeds
  // crossing the water. Both passes use the same animated world position.
  if(sampleInfo.z==0. && airToSurface.y+cameraPosition.y${lane<0?'>=':'<'}0.)discard;
  #ifdef RORI_COVER
    if(sampleInfo.z==0.)gl_FragColor.rgb-=paint.rgb*coverBeam*(1.-coverVisibility());
  #endif`:''}
  #if STOCK_RADIAL
  gl_FragColor.rgb=mix(skyFog,gl_FragColor.rgb,visibility);${hd?`
  #ifdef FOG_EXP2
    gl_FragColor.rgb=resolveSurveyAir(gl_FragColor.rgb,skyFog,sunlight,fogDensity);
  #endif`:''}
  gl_FragColor=sRGBTransferEOTF(gl_FragColor);
  #include <colorspace_fragment>
  #else
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  #endif
}`;
}

// Signed SWG Z is still in the survey frame here. Absolute world coordinates
// recover the exact 1/8 m seed before converting to the reflected scene.
// A native 2 m cell selects one radial family. The HD capture often has
// a dozen identical cattails right up against an empty cell. Map all near
// species together once, before the visibility sort. A fern or grass patch
// is occupied, and the outer rim of the captured disk is unknown.
function reedEdges(sets){
  const occupied=new Uint8Array(64*64);
  for(const [set,data] of sets){
    if(set.index)continue;
    for(let i=0;i<data.length;i+=20){
      const x=Math.floor(data[i]*.5)+32,z=Math.floor(data[i+2]*.5)+32;
      if(x>=0&&x<64&&z>=0&&z<64)occupied[x+64*z]=1;
    }
  }
  return (x,z)=>{
    if(x*x+z*z>56*56)return 0;
    const i=Math.floor(x*.5),j=Math.floor(z*.5),k=i+32+64*(j+32);
    const u=x-2*i,v=z-2*j;
    const d=Math.min(occupied[k-1]?2:u,occupied[k+1]?2:2-u,
      occupied[k-64]?2:v,occupied[k+64]?2:2-v);
    return smooth(1-d);
  };
}

function hdFrame(row,baked,far,edge=0){
  const [x,,z,,,,ux,uy,uz,ix,iy,iz]=row;
  let id=(Math.imul(Math.floor(8*(x+6328)),0x9e3779b1)+Math.imul(Math.floor(8*(z+6422)),0x85ebca77)+0x68bc21eb)>>>0;
  id^=id>>>16;id=Math.imul(id,0x7feb352d);id=(id^(id>>>15))>>>0;
  if(far)return [ix,iy,-iz,0,id&0x1000000?-1:1,0,0,id&255];
  const span=5+((id>>>5)&1)+((id>>>6)&1);
  // Vary only a dry edge tuft's silhouette. Keep the measured upright,
  // anchor, height, wind, tint and primary heading. Taper toward the low
  // end of the HD sibling scale, with the same 5..7 step crossing angle.
  let steps=span,scale=.75+.0125*((id>>>9)&15);
  if(edge){
    steps+=edge*(5+2*((id>>>24)&255)/255-span);
    scale+=.6*edge*(.75-scale);
  }
  const angle=((id&128?steps:-steps)+(id&256?16:0))*Math.PI/16;
  const c=Math.cos(angle),s=Math.sin(angle);
  return [ix*c+(iy*uz-iz*uy)*s,iy*c+(iz*ux-ix*uz)*s,-iz*c-(ix*uy-iy*ux)*s,
    (.16+.01*((id>>>13)&15))*(baked?-1:1),scale,0,0,0];
}

function smooth(x){const t=Math.max(0,Math.min(1,x));return t*t*(3-2*t);}
// HD MKpod crowns have no incoming mesh in the measured 100..512 m lane.
// Stagger the entry over 32 m, then ease over 21 m. The linear middle
// keeps peak gain (1.2/21) below the old smoothstep peak (1.5/26).
function crownFade(d,disk,sector,outer=false){
  const t=Math.max(0,Math.min(1,(d-100-32*sector/255)/21));
  const rise=t<1/6?3.6*t*t:t>5/6?1-3.6*(1-t)*(1-t):1.2*t-.1;
  // A chase eye can still be inside the fade when the player leaves
  // the captured disk. Fade to zero at whichever boundary comes first.
  const edge=disk>476.9*476.9?Math.max(d,Math.sqrt(disk)):d;
  return Math.min(outer?1:rise,smooth((512-edge)/35.1));
}

// Controls can only reduce the measured radius. Nothing beyond the captured
// disk is filled procedurally. A separate far lane never changes near roots.
// Sort nonnegative squared distances using two 11-bit passes. Refine ties
// using the exact depth. Storage for the active list and sibling cards is
// reserved just once. A rotation in place requires no new buffer upload.
function depthOrder(cards,target,reach,crowns,pairs=false){
  const size=cards.length;
  const depths=new Float64Array(size),keys=new Float32Array(size),bits=new Uint32Array(keys.buffer);
  const first=new Uint32Array(2048),last=new Uint32Array(2048);
  const ids=new Uint32Array(size),scratch=new Uint32Array(size),order=new Uint32Array(size);
  const rows=new Float32Array(size*32),sectors=new Uint8Array(size);
  for(let i=0;i<size;i++){rows.set(cards[i].values,i*32);sectors[i]=cards[i].sector;}
  cards.length=0;
  return (eye,player)=>{
    first.fill(0);last.fill(0);
    let n=0,children=0;
    for(let i=0;i<size;i++){
      const at=i*32,x=rows[at],y=rows[at+1],z=rows[at+2];
      const disk=(x-player.x)**2+(z-player.z)**2;
      const r=rows[at+18],min=rows[at+17];
      if(disk>r*r+.001)continue;
      const d2=(x-eye.x)**2+(y-eye.y)**2+(z-eye.z)**2;
      if(d2<=min*min||d2>=r*r)continue;
      const d=Math.sqrt(d2);
      if(min){
        rows[at+30]=crowns?crownFade(d,disk,sectors[i],rows[at+31]===outerStem):
          smooth(Math.min((d-100-44*sectors[i]/255)/26,(512-d)/35.1));
      }else{
        rows[at+30]=Math.min(smooth((64-d)/24),smooth((64-Math.sqrt(disk))/10),
          reach<64?smooth((reach-d)/Math.min(10,reach*.375)):1);
        rows[at+31]=-smooth((44*44-d2)/(.58*44*44));
      }
      if(!rows[at+30])continue;
      if(rows[at+31]<0)++children;
      depths[i]=d2;keys[i]=d2;ids[n++]=i;
      first[(bits[i]>>>10)&2047]++;
      last[bits[i]>>>21]++;
    }
    let a=0,b=0;
    for(let i=2047;i>=0;i--){
      const f=first[i],l=last[i];
      first[i]=a;last[i]=b;a+=f;b+=l;
    }
    for(let i=0;i<n;i++){
      const j=ids[i];
      scratch[first[(bits[j]>>>10)&2047]++]=j;
    }
    for(let i=0;i<n;i++){
      const j=scratch[i];
      order[last[bits[j]>>>21]++]=j;
    }
    for(let i=1;i<n;i++){
      const id=order[i],depth=depths[id];
      let j=i;
      while(j>0&&depth>depths[order[j-1]]){order[j]=order[j-1];j--;}
      order[j]=id;
    }
    // Reuse space reserved for culled cards, at most 1024 extra rows.
    // Keep the ordinary pair wherever the secondary is fading. Values
    // 2 and 3 mean full-strength far and near halves respectively.
    let offset=0,spare=pairs?Math.min(1024,target.length/32-n-children):0;
    for(let i=0;i<n;i++){
      const at=order[i]*32;
      const split=spare>0 && rows[at+31]===-1 && depths[order[i]]<64;
      if(split){
        for(let j=0;j<31;j++)target[offset++]=rows[at+j];
        target[offset++]=2;
        --spare;
      }
      for(let j=0;j<32;j++)target[offset++]=rows[at+j];
      if(rows[at+31]<0){
        for(let j=0;j<31;j++)target[offset++]=rows[at+j];
        target[offset++]=split?3:-rows[at+31];
      }
    }
    return offset/32;
  };
}

// For each planted edge the sink and slope adjustment are affine in
// fade. Bound both endpoints, including the other card at full width.
// Its scale is <=1 and wind moves X only. The 0.1 mm pad covers rounding.
function waterSides(row){
  const [,y,,nx,ny,nz,ux,uy,uz,ix,iy,iz]=row;
  const w=.5*row[15],h=row[16],sink=-.03*h*uy;
  const slope=w/Math.max(.25,nx*ux+ny*uy+nz*uz);
  function radius(i,j,k){
    const lift=slope*(nx*i+ny*j+nz*k);
    return Math.abs(w*j-uy*Math.max(-.16*h,Math.min(.16*h,lift)));
  }
  const flat=w*Math.max(Math.abs(iy),Math.abs(row[26]));
  const tilted=Math.max(radius(ix,iy,iz),radius(row[25],row[26],row[27]));
  const low=y+Math.min(0,uy*h)+Math.min(-flat,sink-tilted);
  const high=y+Math.max(0,uy*h)+Math.max(flat,sink+tilted);
  return (low<.0001?1:0)|(high>=-.0001?2:0);
}

function batch(cards,maps,uniforms,under,hd,reach,waterline,crowns,pairs){
  const geometry=new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute([-.5,0,0,-.5,1,0,.5,1,0,.5,0,0],3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,1,0,0,1,0,1,1],2));
  geometry.setIndex([0,1,2,0,2,3]);
  const stride=hd?32:25;
  const data=new THREE.InstancedInterleavedBuffer(new Float32Array(cards.length*stride*(hd?2:1)),stride);
  data.setUsage(THREE.DynamicDrawUsage);
  let offset=0;
  for(const [name,width] of Object.entries({anchor:3,soil:3,upright:3,across:3,tint:3,shape:4,wind:4,block:2,...(hd?{partner:3,stem:4}:{})})){
    geometry.setAttribute(name,new THREE.InterleavedBufferAttribute(data,width,offset));
    offset+=width;
  }
  const parameters={...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),...uniforms};
  maps.forEach((map,i)=>parameters['cardMap'+i]={value:map});
  const material=new THREE.ShaderMaterial({uniforms:parameters,vertexShader:vertexShader(hd,waterline),fragmentShader:fragmentShader(maps.length,hd,waterline?(under?-1:1):0),
    defines:{HD_RADIAL:hd?1:0,STOCK_RADIAL:uniforms.tangentLight?1:0},fog:true,transparent:true,depthTest:true,depthWrite:false,side:THREE.DoubleSide});
  material.forceSinglePass=true;
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name=under?'Rori submerged roots':'Rori bank and distant canopy';
  mesh.renderOrder=under?-1:1;
  mesh.frustumCulled=false;
  const visible=[];
  if(pairs)material.defines.RORI_PAIR=1;
  const updateHd=hd?depthOrder(cards,data.array,reach,crowns,pairs):null;
  let farCount=0;
  function order(eye,player){
    if(updateHd){
      const count=updateHd(eye,player);
      geometry.instanceCount=count;mesh.visible=count>0;
      // Measured HD lanes never overlap. The sort puts trees (>100 m)
      // ahead of every near root and its sibling (<64 m).
      const shape=geometry.getAttribute('shape');
      farCount=0;
      while(farCount<count&&shape.getZ(farCount)>0)++farCount;
      if(count){
        data.clearUpdateRanges();
        data.addUpdateRange(0,stride*count);
        data.needsUpdate=true;
      }
      return;
    }
    visible.length=0;
    for(const card of cards){
      const [x,y,z]=card.values;
      // Source residency is a horizontal disk around the reference object.
      // Opacity instead uses full 3D distance from the current camera.
      if((x-player.x)**2+(z-player.z)**2>card.max2+.001)continue;
      card.d=(x-eye.x)**2+(y-eye.y)**2+(z-eye.z)**2;
      if(card.d<=card.min2||card.d>=card.max2)continue;
      visible.push(card);
    }
    visible.sort((a,b)=>b.d-a.d);
    for(let i=0;i<visible.length;i++)data.array.set(visible[i].values,i*stride);
    geometry.instanceCount=visible.length;
    mesh.visible=visible.length!==0;
    if(mesh.visible){
      data.clearUpdateRanges();
      data.addUpdateRange(0,stride*visible.length);
      data.needsUpdate=true;
    }
  }
  return {mesh,order,under,get farCount(){return farCount;},dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();}};
}

// Some HD roots were positioned on the 8 m parent before the 4 m
// native fans arrived. Repair only a proven previous contact, once when
// building the batch. Do not cross water, move XZ or resample a species.
function contactY(surface,x,y,z,height) {
  const floor=surface.height(x,z);
  const gap=Math.abs(y-floor);
  if(!Number.isFinite(floor) || gap<.01 || gap>Math.min(.5,height*.5) || (y<0)!==(floor<0))return y;
  // Fan quadrants alternate diagonals. Locate the coarse quadrant
  // in absolute SWG coordinates before reflecting Z for the browser.
  const i=Math.floor((x+6328)/4),j=Math.floor((z+6422)/4);
  const left=i*4-6328,back=j*4-6422;
  const u=(x-left)*.25,v=(z-back)*.25;
  const a=surface.height(left,back),b=surface.height(left+4,back);
  const c=surface.height(left,back+4),d=surface.height(left+4,back+4);
  const original=(i^j)&1
    ? (u+v<=1 ? a*(1-u-v)+b*u+c*v : d*(u+v-1)+b*(1-v)+c*(1-u))
    : (u>=v ? a*(1-u)+b*(u-v)+d*v : a*(1-v)+c*(v-u)+d*u);
  return Math.abs(original-y)<=.001?floor:y;
}

// Beyond the walk square, use only triangles already submitted by the
// measured terrain. A fan has nine poles. Its live index list omits poles
// along LOD transitions, so never use a regular bilinear height here.
// This temporary lookup is built once on entry, never on camera movement.
function podFloor(g){
  const p=g?.attributes?.position,idx=g?.index;
  if(!p || p.itemSize!==3 || p.count%9 || !p.count || p.count>9*65536 ||
     !idx || idx.itemSize!==1 || idx.count%3 || idx.count>p.count*8/3)return;
  const start=new Uint32Array(p.count/9+1);
  let next=0;
  for(let k=0;k<p.count;k+=9){
    const at=next;
    while(next<idx.count && idx.getX(next)===k)next+=3;
    if(next-at<18||next-at>24)return;
    start[k/9+1]=next;
  }
  if(next!==idx.count)return;
  let cell=-1;
  function contains(k,x,z){
    return k>=0 && x>=p.getX(k+8) && x<p.getX(k+4) &&
      z>p.getZ(k+4) && z<=p.getZ(k+8);
  }
  return {height(x,z){
    z=-z;
    if(!contains(cell,x,z)){
      cell=-1;
      for(let k=0;k<p.count;k+=9)if(contains(k,x,z)){cell=k;break;}
      if(cell<0)return;
    }
    const a=cell,px=x-p.getX(a),pz=z-p.getZ(a);
    for(let i=start[a/9];i<start[a/9+1];i+=3){
      const b=idx.getX(i+1),c=idx.getX(i+2);
      if(!(b>a&&b<a+9&&c>a&&c<a+9))return;
      const u=p.getX(b)-p.getX(a),v=p.getZ(b)-p.getZ(a);
      const s=p.getX(c)-p.getX(a),t=p.getZ(c)-p.getZ(a);
      const det=u*t-v*s;
      if(!det)return;
      const l=(px*t-pz*s)/det,m=(u*pz-v*px)/det;
      if(l>=0&&m>=0&&l+m<=1)return p.getY(a)*(1-l-m)+p.getY(b)*l+p.getY(c)*m;
    }
  }};
}

// Only the authenticated HD MKpod set has matching L1 art in the local
// tree catalogue. Keep a fixed assignment for the entire visit. Walking,
// camera movement and the reflected pass cannot swap a crown mid-fade.
function podAnchor({values:v},surface,placements,horizon,outer=false){
  const [x,y,negZ]=v,z=-negZ;
  if(v[17]!==100||v[18]!==512||v[6]!==0||v[7]!==1||v[8]!==0||v[20]!==0||
      !(v[16]>=28.79&&v[16]<=33.61)||Math.abs(v[15]-1.2*v[16])>.001||
      (!outer&&x*x+z*z>320*320)||y<=0)return false;
  if(Math.max(Math.abs(x),Math.abs(z))>190){
    if(!horizon)return false;
    surface=horizon;
  }
  // These are measured placements, not a second scatter pass. Some
  // distant source roots were placed on another terrain LOD. Reject
  // uncertain seats instead of translating the supplied X/Y/Z.
  if(!(Math.abs(surface.height(x,z)-y)<=.75)||
      placements.some(t=>(x-t.x)**2+(z-t.z)**2<16))return false;
  // Require measured support beyond the widest point of the L1
  // trunk for new placements. No extrapolation from one small fan.
  const k=podScale(v[16]),foot=y-(outer ? .95 : .96)*k,ring=outer ? .96*k : 1.2;
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8;
    const bed=surface.height(x+ring*Math.cos(a),z+ring*Math.sin(a));
    if(!(bed>Math.max(.05,foot)))return false;
  }
  return true;
}

// The HD chase boom extends at most 5 m from the 384 m walk square.
// Some far roots can enter the 21 m billboard fade but can never reach
// its 100 m handoff. Nothing replaces them. Use a fixed L1 in this band
// only after the same fan and lower-ring checks as the closer mesh trees.
// Reserve an index outside the 64 existing terrain-contact uniforms.
const outerStem=64;
function outerRoot({values:v,sector}){
  if(v[17]!==100||v[0]*v[0]+v[2]*v[2]<=320*320)return false;
  const dx=Math.max(Math.abs(v[0])-192,0),dz=Math.max(Math.abs(v[2])-192,0);
  const nearest=Math.hypot(dx,dz)-5;
  return nearest>100&&nearest<100+32*sector/255+21;
}

// Use the occupied height of decd_mkpod_spr (649 of 1024 texels) and
// the corresponding 8.44 m L1 crown reference in the native mesh trial.
function podScale(height){return height*649/(1024*8.44);}

async function podSource(field,model,signal){
  const levels=field.species?.decd_mkpodtree?.levels;
  if(typeof model!=='function'||!Array.isArray(field.placements)||!levels||
      levels.length!==3||levels[1]?.near!==30||levels[1]?.far!==60||!levels[1]?.model)return;
  let parts;
  try{parts=(await model(levels[1].model,priority.prop))?.children;}catch{return;}
  // A missing leaf texture, generic material fallback or another asset
  // edition must not replace the complete billboard with a naked trunk.
  if(signal.aborted||!Array.isArray(parts)||parts.length!==3)return;
  for(const [i,part] of parts.entries()){
    const m=part?.material,g=part?.geometry;
    if(!part?.isMesh||!g?.isBufferGeometry||g.index?.count!==[492,360,192][i]||
       g.attributes.position?.count!==[115,69,72][i]||!m?.isShaderMaterial||
       !m.userData?.exteriorFixture||m.defines?.FIX_CANOPY!==[4,0,1][i]||
       m.transparent!==(i!==0)||m.depthWrite!==(i===0)||!m.uniforms?.mainSheet?.value?.isTexture||
       !m.uniforms?.normalSheet?.value?.isTexture||m.defines.FIX_BUMP!==1)return;
  }
  return parts;
}

// Attach a contact only to a real HD trunk and the fan material that
// receives it. Every pole of a selected fan gets the same owner. Require
// disjoint support so a neighbour cannot drop a contact mid-triangle.
function podContacts(cards,part,host,geometry){
  const m=host?.material,p=geometry?.attributes?.position;
  if(!host || host.geometry!==geometry || !p || p.count%9 || !cards.length || cards.length>64 ||
     m?.name!=='Rori HD layers' || !m.defines?.OFEN_FANS || !m.uniforms?.shoreControls ||
     geometry.hasAttribute('stemId') || m.defines.RORI_STEM)return;
  const bark=part.geometry.attributes.position;
  // Another tree revision may keep the same polygon count without the
  // same footing. Only accept the measured lower and middle rings.
  const rings=[[7,.782,-.958,-.082],[8,.053,-.958,.550],[11,.053,-.958,-.713],
    [13,-.676,-.958,-.082],[80,.661,.458,.102],[83,.038,.404,.636],
    [84,.035,.510,-.423],[107,-.587,.458,.104]];
  for(const [i,x,y,z] of rings)if(!(Math.hypot(bark.getX(i)-x,bark.getY(i)-y,bark.getZ(i)-z)<.002))return;
  const owner=new Uint8Array(p.count),roots=new Float32Array(64*4),fade=new Float32Array(64*3);
  for(let i=0;i<cards.length;i++){
    const v=cards[i].values,x=v[0],z=v[2],k=podScale(v[16]);
    roots.set([x,v[1],z,1/k],4*i);
    for(let j=0;j<p.count;j+=9){
      const dx=Math.max(0,p.getX(j+8)-x,x-p.getX(j+4));
      const dz=Math.max(0,p.getZ(j+4)-z,z-p.getZ(j+8));
      if(dx*dx+dz*dz>4*k*k)continue;
      if(owner[j])return;
      owner.fill(i+1,j,j+9);
    }
  }
  // Lane 31 is otherwise zero for tree instances. Positive values cannot
  // request the negative sibling code reserved for near grass.
  for(let i=0;i<cards.length;i++)cards[i].values[31]=i;
  geometry.setAttribute('stemId',new THREE.BufferAttribute(owner,1));
  m.defines.RORI_STEM=1;
  m.uniforms.stemPose={value:roots};
  m.uniforms.stemAlpha={value:fade};
  return fade;
}

function podStand(cards,parts,group,stem){
  const capacity=cards.length,rows=new Float32Array(capacity*32);
  // Source applies yaw_l(worldX + worldZ) before the billboard turns
  // to face the camera. Reconstruct that single-precision addition once.
  // Use the two unused partner axes of mesh rows only. Z is reflected.
  for(const {values:v} of cards){
    const yaw=v[31]===outerStem||stem ? Math.fround((6328+v[0])+(6422-v[2])) : 0;
    v[25]=Math.cos(yaw);
    v[27]=Math.sin(yaw);
    if(stem&&v[31]!==outerStem){
      stem[3*v[31]+1]=v[25];
      stem[3*v[31]+2]=v[27];
    }
  }
  const sort=depthOrder(cards,rows,64,true);
  const matrix=new THREE.Matrix4(),tint=new THREE.Color();
  const members=[];
  function member(part,fade,order){
    // Same instanced fixture program as static brush. Source geometry,
    // maps, phase uniforms and material belong to the viewport cache.
    const source=part.material,blend=source.transparent||fade;
    const m=new THREE.ShaderMaterial({
      name:'MKpod L1 '+source.name,defines:{...source.defines,FIX_BRUSH:1},
      vertexShader:source.vertexShader,fragmentShader:source.fragmentShader,
      uniforms:source.uniforms,lights:source.lights,side:source.side,
      transparent:blend,depthWrite:!blend,toneMapped:false
    });
    const mesh=new THREE.InstancedMesh(part.geometry,m,capacity);
    mesh.name='MKpod L1 '+(fade?'fade':source.defines.FIX_CANOPY);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count=0;
    mesh.visible=false;
    mesh.frustumCulled=false;
    mesh.receiveShadow=part.receiveShadow;
    mesh.renderOrder=order;
    group.add(mesh);
    members.push(mesh);
    return mesh;
  }
  const core=member(parts[0],false,0),fade=member(parts[0],true,-5);
  const branches=member(parts[2],false,-4),leaves=member(parts[1],false,-3);
  function submit(mesh){
    const index=mesh.count++;
    mesh.setMatrixAt(index,matrix);
    mesh.setColorAt(index,tint);
  }
  function order(eye,player){
    const count=sort(eye,player);
    // Each owner has opacity plus the two fixed axes of the XZ rotation.
    if(stem)for(let j=0;j<stem.length;j+=3)stem[j]=0;
    for(const mesh of members)mesh.count=0;
    for(let i=0;i<count*32;i+=32){
      const opacity=Math.floor(rows[i+30]*255)/255;
      if(!opacity)continue;
      if(stem&&rows[i+31]!==outerStem)stem[3*rows[i+31]]=opacity;
      const k=podScale(rows[i+16]);
      const c=k*rows[i+25],s=k*rows[i+27];
      matrix.set(c,0,-s,rows[i], 0,k,0,rows[i+1], s,0,c,rows[i+2], 0,0,0,1);
      tint.setScalar(opacity);
      submit(opacity===1?core:fade);
      submit(branches);
      submit(leaves);
    }
    for(const mesh of members){
      mesh.visible=mesh.count>0;
      if(!mesh.visible)continue;
      mesh.instanceMatrix.needsUpdate=true;
      mesh.instanceColor.needsUpdate=true;
    }
  }
  function dispose(){
    stem?.fill(0);
    for(const mesh of members){
      mesh.removeFromParent();
      mesh.material.dispose();
      mesh.dispose();
    }
  }
  return {order,dispose};
}

export async function buildRadial({field,surface,camera,group,texture,profile,signal,nearReach=64,farCards=true,canopyEntrance=true,model,meshCrowns=true,terrainFans,stemHost}){
  const survey=field?.survey?.radial;
  if(!survey||signal.aborted)return;
  const hd=survey.version===2;
  if(hd&&(!profile?.hd||!Number.isFinite(nearReach)||nearReach<1||nearReach>64||
      !radialCountsMatch(survey)))throw Error('Invalid HD radial survey');
  if((!hd&&survey.version!==1)||!survey.sets.length)throw new Error('Unsupported radial capture');
  const lights=(hd||profile?.hd===false)&&field.survey.layers?.lights;
  const stock=lights&&field.sky?.phases&&Object.values(field.sky.phases).every(p=>lights[p.x]);
  if(hd&&!stock)throw Error('Missing HD radial lighting');
  const maps=await Promise.all(survey.sets.map(s=>texture(s.texture,priority.room,hd?'hdCard':stock?'stockCard':false)));
  if(signal.aborted)return;
  if(maps.some(map=>!map))throw new Error('Rori card texture unavailable');
  const vec=(v=0)=>({value:new THREE.Vector3(v,v,v)});
  const uniforms={seconds:{value:0},keyLight:vec(),sunlight:vec(),ambientLight:vec(1),lowerLight:vec(),upperLight:vec()};
  if(stock)Object.assign(uniforms,{backLight:vec(),tangentLight:vec(),skyFog:vec()});
  if(hd)uniforms.airSurvey={value:0};
  const support=hd&&field.survey.layers?.horizon&&surface?.reversed&&surface.step===2&&
    surface.half===192&&surface.water===0&&typeof surface.height==='function';
  const [near,far]=survey.layers;
  const bank=hd && near.min===0 && near.max===64 && far.min===100 && far.max===512;
  // lib/radial.js admits only MKpod as the far survey family. Keep
  // unmeasured captures and other cutout contracts on the original curve.
  const crowns=bank && support && canopyEntrance===true &&
    survey.sets.every(s=>!s.index || (s.ref===1 && s.count===far.count && !s.baked));
  const borders=bank && support && survey.sets.some(s=>!s.index&&s.baked===true);
  const records=borders?new Map(survey.sets.filter(s=>!s.index).map(s=>[s,decodeCards(s)])):null;
  const edgeAt=records&&reedEdges(records);
  // Refract only the part of a plant below the measured water plane.
  // An exposed tip also belongs in the reflection, regardless of root depth.
  const waterline=bank && support && profile.planarReflection===true;
  const parts=waterline && crowns && farCards && meshCrowns===true && !profile.textureLimit &&
    profile.canopyNormals && field.sky?.planet==='rori' && field.sky.family==='mainswamp' &&
    field.survey.origin?.join(',')==='6328,75,6422' && far.count===194 &&
    await podSource(field,model,signal);
  if(signal.aborted)return;
  let pods;
  const batches=[];
  // Eight or fewer samplers per shader. Depth-sort different materials together
  // within a batch and separate underwater stems before the water pass.
  for(let base=0;base<survey.sets.length;base+=8){
    const above=[],under=[];
    for(const [slot,set] of survey.sets.slice(base,base+8).entries()){
      const {min,max,angle}=survey.layers[set.index];
      if(hd&&set.index&&!farCards)continue;
      const input=hd?(records?.get(set)??decodeCards(set)):set.rows;
      for(let j=0;j<input.length;j+=hd?20:1){
        const row=hd?input.subarray(j,j+20):input[j];
        const [x,sourceY,z,nx,ny,nz,ux,uy,uz,ix,iy,iz,r,g,b,w,h,phase,sway,period]=row;
        const y=support&&!set.index?contactY(surface,x,sourceY,z,h):sourceY;
        // compileRadial marks just the two baked swamp cattail sheets.
        const edge=edgeAt&&set.baked===true&&!set.index&&y>0&&surface.height(x,z)>0?edgeAt(x,z):0;
        const extra=hd?hdFrame(row,set.baked,set.index,edge):[];
        const sector=hd?extra.pop():0;
        const values=new Float32Array([x,y,-z,nx,ny,-nz,ux,uy,-uz,ix,iy,-iz,
          r,g,b,w,h,min,max,phase,sway,period,angle,slot,set.ref/255,...extra]);
        if(edge)values[15]=w*(1-edge*(.015+.065*Math.min(1,Math.abs(phase)/(2*Math.PI))));
        const card={values,sector,min2:min*min,max2:max*max,d:0};
        if(waterline&&!set.index){
          const sides=waterSides(values);
          if(sides&1)under.push(card);
          if(sides&2)above.push(card);
        }else (y<0?under:above).push(card);
      }
    }
    // radialCountsMatch admits a single batch of up to eight materials.
    // Separate farther cards so they draw behind transparent L1 leaves.
    let canopy;
    if(parts){
      const horizon=podFloor(terrainFans);
      const chosen=above.filter(c=>podAnchor(c,surface,field.placements,horizon));
      if(chosen.length){
        const stem=podContacts(chosen,parts[0],stemHost,terrainFans);
        const outer=above.filter(c=>outerRoot(c)&&podAnchor(c,surface,field.placements,horizon,true));
        // Refuse the entire extension on an unexpectedly dense capture.
        if(outer.length<=16)for(const c of outer){
          c.values[31]=outerStem;
          chosen.push(c);
        }
        const taken=new Set(chosen);
        canopy=above.filter(c=>c.values[17]&&!taken.has(c));
        pods=podStand(chosen,parts,group,stem);
        let n=0;
        for(const c of above)if(!c.values[17])above[n++]=c;
        above.length=n;
      }
    }
    for(const list of canopy?[canopy,under,above]:[under,above]){
      if(!list.length)continue;
      const pairs=waterline && list!==canopy && field.coverRadius===64 &&
        profile.directionalShadows===true && field.survey.origin?.join(',')==='6328,75,6422';
      const entry=batch(list,maps.slice(base,base+8),uniforms,list===under,hd,nearReach,waterline,crowns,pairs);
      if(list===canopy)entry.mesh.renderOrder=-6;
      batches.push(entry);
      group.add(entry.mesh);
    }
  }
  records?.clear();
  let closed=false;
  const prev=new THREE.Vector3(Infinity,0,0),center=new THREE.Vector3();
  const [rx,ry,rz]=field.brush?.reference??[-.0137,.61339,-.2944];
  const anchor=new THREE.Vector3(rx,ry,-rz);
  function setLight(phase,sun){
    if(!phase||closed)return;
    if(stock){
      if(hd)uniforms.airSurvey.value=surveyAir(field,profile,phase);
      const authored=lights[phase.x];
      const [ambient,key,,fill,bounce,back,tangent]=(hd&&roriHDLights(authored,phase.raw))||authored;
      for(const [name,color] of Object.entries({ambient,key,upper:fill,lower:bounce,back,tangent}))
        uniforms[name+'Light'].value.fromArray(color);
      uniforms.skyFog.value.fromArray(new THREE.Color(...phase.fog).convertLinearToSRGB().toArray());
    }else for(const name of ['ambient','lower','upper','key'])uniforms[name+'Light'].value.fromArray(phase[name]);
    if(phase.keyDirection)uniforms.sunlight.value.fromArray(phase.keyDirection);
    else if(sun)uniforms.sunlight.value.copy(sun);
    uniforms.sunlight.value.normalize();
  }
  function update(view=camera,here=anchor,seconds=0){
    if(closed)return;
    uniforms.seconds.value=Number.isFinite(seconds)?seconds:0;
    const eye=view.position;
    if(prev.equals(eye)&&center.x===here.x&&center.z===here.z)return;
    prev.copy(eye);
    center.copy(here);
    pods?.order(eye,here);
    for(const entry of batches)entry.order(eye,here);
  }
  function dispose(){
    if(closed)return;
    closed=true;
    pods?.dispose();
    batches.forEach(b=>b.dispose());
    batches.length=0;
  }
  // Restrict only these two batches while drawing a fresh reflection.
  // Keep the main pass and submerged color resolve at the full count.
  function reflectCards(draw){
    const saved=[];
    try{
      for(const batch of batches){
        const g=batch.mesh.geometry;
        // The mirrored near plane already excludes geometry under the
        // surface. Submit the same air-side cards that the main eye sees.
        if(waterline&&!batch.under)continue;
        if(g.instanceCount<=batch.farCount)continue;
        saved.push(g,g.instanceCount);
        g.instanceCount=batch.farCount;
      }
      return draw();
    }finally{
      for(let i=0;i<saved.length;i+=2)saved[i].instanceCount=saved[i+1];
    }
  }
  setLight(field.sky?.phases?.noon);
  update();
  // At construction only, borrow the terrain's existing light targets.
  // The pilot mask changes on movement. Keep uniform references, never
  // copy a frame's texture or matrix into the cards.
  function receiveBankShadow(ground){
    if(closed || !waterline || !profile.directionalShadows ||
       ground?.name!=='Rori HD layers' || !ground.defines?.OFEN_FANS ||
       field.survey.origin?.join(',')!=='6328,75,6422')return;
    const {pilotDepth,pilotView,pilotCenter}=ground.uniforms;
    for(const {mesh} of batches){
      const m=mesh.material;
      if(mesh.renderOrder===-6 || m.defines.RORI_COVER)continue;
      receiveHDShadow(THREE,m);
      mesh.receiveShadow=true;
      m.defines.RORI_COVER=1;
      if(ground.defines.RORI_PILOT && pilotDepth && pilotView && pilotCenter){
        Object.assign(m.uniforms,{pilotDepth,pilotView,pilotCenter});
        m.defines.RORI_PILOT=1;
      }
    }
  }
  if(bank)
    return {setLight,update,dispose,reflectCards,receiveBankShadow};
  return {setLight,update,dispose};
}

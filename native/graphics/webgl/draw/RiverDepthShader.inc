// Generated from Fernjoin 12e39078d95207fb, native single-pass water tiers 1 and 2.
static const char vertex[]=R"GLSL(#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 position;
uniform vec4 vc[57];
uniform vec2 halfPixel;
float saturate(float a){return clamp(a,0.,1.);}
vec4 project4(vec4 p){return vec4(dot(vc[0],p),dot(vc[1],p),dot(vc[2],p),dot(vc[3],p));}
vec4 model4(vec4 p){return vec4(dot(vc[4],p),dot(vc[5],p),dot(vc[6],p),dot(vc[7],p));}
out vec4 worldTime;
out vec3 toEye;
out vec4 nearRay;
out vec4 farRay;
out vec4 lighting;
out vec3 axisX,axisZ,keyRGB;
vec4 projectWorld(vec3 dir){
 vec3 local=dir.x*vc[4].xyz+dir.y*vc[5].xyz+dir.z*vc[6].xyz;
 vec4 q=project4(vec4(local,0));
 q.xy+=.5*vc[9].xy*q.w;
 return q;
}
void main(){
 vec4 p=vec4(position,1.);vec4 clip;
 p.w = 1.;
 p.xyz = clamp(p.xyz+vc[54].xyz,vc[55].xyz,vc[56].xyz);
 vec4 pos = model4(p);
 clip = project4(p);
 worldTime = vec4(pos.xyz,vc[48].x);
 toEye = vc[8].xyz - pos.xyz;
 nearRay = clip;
 nearRay.xy += .5*vc[9].xy*clip.w;
 farRay = projectWorld(vec3(0,1,0));
 axisX = projectWorld(vec3(1,0,0)).xyw;
 axisZ = projectWorld(vec3(0,0,1)).xyw;
 keyRGB = vc[18].rgb;
 lighting = vec4(vc[17].xyz, saturate(dot(vc[18].rgb, vec3(0.3,0.6,0.1))));
 // D3D9 raster center correction must not move reflection ray varyings.
 clip.xy+=halfPixel*clip.w;
 clip.z=2.*clip.z-clip.w;
 gl_Position=clip;
}
)GLSL";
static const char fragment[]=R"GLSL(#version 300 es
precision highp float;
precision highp int;
in vec4 worldTime;
in vec3 toEye;
in vec4 nearRay;
in vec4 farRay;
in vec4 lighting;
uniform highp sampler2D waterColor;
uniform highp sampler2D waterNormal;
uniform highp sampler2D scene;
uniform vec4 viewport;
in vec3 axisX,axisZ,keyRGB;
uniform highp sampler2D opaqueDepth;

out vec4 frag;
float saturate(float a){return clamp(a,0.,1.);}
vec3 saturate(vec3 a){return clamp(a,0.,1.);}
vec4 topTap(highp sampler2D currentMap,vec2 p){return textureLod(currentMap,vec2(p.x,1.-p.y),0.);}
float sceneDistance(vec2 uv)
{
 float d = topTap(opaqueDepth,uv).r;
 return viewport.z / max((1.0-d) + d*(viewport.z/viewport.w), 1e-7);
}
vec4 riverTap(vec2 uv, float z, float tolerance, float waterZ)
{
 float tapZ = sceneDistance(uv);
 float valid = step(waterZ,tapZ) * step(abs(tapZ-z),tolerance);
 return vec4(topTap(scene,uv).rgb,1.)*valid;
}
vec3 riverColor(vec2 uv, float z, float tolerance, float waterZ, vec3 missing
 )
{
 vec2 pixel = uv/viewport.xy-0.5;
 vec2 f = fract(pixel);
 vec2 a = uv-f*viewport.xy;
 vec4 top = mix(riverTap(a,z,tolerance,waterZ),riverTap(a+vec2(viewport.x,0),z,tolerance,waterZ),f.x);
 vec4 bottom = mix(riverTap(a+vec2(0,viewport.y),z,tolerance,waterZ),riverTap(a+viewport.xy,z,tolerance,waterZ),f.x);
 vec4 c = mix(top,bottom,f.y);
 return c.a > 0.01 ? c.rgb/max(0.01,c.a) : missing;
}
vec2 screenUV(vec4 p) {return p.xy / max(0.001,p.w) * vec2(0.5,-0.5) + 0.5;}
// A reflection that leaves the picture at the left or right goes on as the mirror image of that side: no edge there.
vec2 sideUV(vec4 p) {vec2 u=screenUV(p);u.x=u.x<0.?-u.x:u.x>1.?2.-u.x:u.x;return u;}
void main(){
 vec4 wp=worldTime;
 vec3 eye=toEye;
 vec2 uv=gl_FragCoord.xy*viewport.xy;
 uv.y=1.-uv.y;
 vec2 p=wp.xz;
 float t=wp.w;
 vec3 view=normalize(eye);
 float fade=saturate(1.0-0.68*max(length(dFdx(p)),length(dFdy(p))));
 vec2 a=sin(vec2(dot(p,vec2(3.9,2.6)),dot(p,vec2(-2.2,5.2)))+vec2(1.6,-1.4)*t);
 vec2 flow=p*0.075+vec2(0.008,-0.013)*t;
 vec3 tint=texture(waterColor,flow).rgb;
 vec4 waveA=texture(waterNormal,flow*1.65);
 vec4 waveB=texture(waterNormal,p.yx*0.24+vec2(-0.019,0.012)*t);
 vec2 waves=waveA.rg+waveB.gr-1.;
 vec2 b=sin(vec2(dot(p,vec2(10.2,-5.9)),dot(p,vec2(8.1,13.2)))+vec2(-2.8,2.3)*t+a.yx);
 vec2 c=sin(vec2(dot(p,vec2(26,19)),dot(p,vec2(-19,37)))+t*3.6+b.yx);
 vec2 slope=(a*.036+b*.023*fade+c*.012*fade*fade+waves*.23)*fade;
 vec3 n=normalize(vec3(slope.x,1,slope.y));
 float facing=saturate(dot(n,view));
 vec2 duv=slope*vec2(0.18,0.26);
 vec4 surface=nearRay;
 vec4 ray=surface+2.*eye.y*farRay;
 vec2 farUV=screenUV(surface+1.60*ray);
 vec2 nearUV=screenUV(surface+.22*ray);

 {
  float waterZ = max(surface.w, viewport.z);
  float floorZ = sceneDistance(uv);
  float path = max(0.0, floorZ-waterZ)*clamp(length(eye)/waterZ,1.0,2.0);
  vec2 refrUV = uv + clamp(duv,-0.03,0.03) * (0.16 * saturate(path));
  float refrZ = sceneDistance(refrUV);
  vec3 direct = topTap(scene,uv).rgb;
  float bedTolerance = clamp(0.30*path,0.04,1.0);
  if (any(lessThan(refrUV,viewport.xy)) || any(greaterThan(refrUV,vec2(1.)-viewport.xy)) ||
      refrZ <= waterZ || abs(refrZ-floorZ) > bedTolerance)
   refrUV = uv;
  vec3 bottom = topTap(scene,refrUV).rgb;
  vec3 transmission = exp(-vec3(0.92,0.47,0.36) * min(path,24.0));
  vec3 scatter = tint * vec3(0.18,0.29,0.32) + vec3(0.008,0.024,0.031);
  vec2 distortion = clamp(duv*.105,-.006,.006)*smoothstep(0.0,.30,path);
  ray.xy += distortion*vec2(2,-2.)*ray.w;
  vec3 refracted=mix(scatter*scatter,bottom*bottom,transmission);
  vec2 reflectionUV = uv;
  float hitDistance = 0.0;
  float confidence = 0.0;
  float beyond = 0.5;
  float previous = 0.0;
  float front = waterZ + max(0.008,0.0005*waterZ);
  for (int i=0; i<20; ++i)
  {
   float distanceRatio = 0.015 * (exp2(float(i+1)*0.55) - 1.0);
   vec4 probe = surface + ray * distanceRatio;
   vec2 probeUV = sideUV(probe);
   if (ray.w <= 0.0 || probe.w >= viewport.w || any(lessThan(probeUV,vec2(0.))) || any(greaterThan(probeUV,vec2(1.)))) break;
   float hitZ = sceneDistance(probeUV);
   if (hitZ <= front) break;
   if (hitZ <= probe.w)
   {
    float lo = previous, hi = distanceRatio;
    for(int j=0; j<5; ++j)
    {
     float mid = 0.5 * (lo+hi);
     vec4 q = surface + ray * mid;
     float zMid = sceneDistance(sideUV(q));
     if (zMid > q.w) lo=mid; else hi=mid;
    }
    vec4 refined = surface + ray * hi;
    vec2 sampleUV = sideUV(refined);
    float sampleZ = sceneDistance(sampleUV);
    float tolerance = max(0.045,0.016*refined.w);
    if (sampleZ > front && abs(sampleZ-refined.w) < tolerance)
    {
     float ratio = clamp((sampleZ-waterZ)/max(ray.w,0.0001),lo,hi);
     reflectionUV = sideUV(surface+ray*ratio);
     beyond = screenUV(surface+ray*ratio).x;
     hitDistance = sampleZ;
     confidence = 1.0;
    }
    break;
   }
   previous = distanceRatio;
  }
  if (hitDistance == 0.0)
  {
   reflectionUV = sideUV(ray);
   beyond = screenUV(ray).x;
   hitDistance = viewport.w;
   confidence = ray.w > 0.0 ? 1.0 : 0.0;
  }
  float margin = min(reflectionUV.y,1.0-reflectionUV.y);
  confidence *= smoothstep(0.002,0.030,margin)*(1.0-smoothstep(0.10,0.35,max(-beyond,beyond-1.0)));
  vec3 missing = scatter;
  vec3 reflected = riverColor(clamp(reflectionUV,0.,1.),hitDistance,
    max(0.05,0.012*hitDistance),front,missing
    );
  reflected = mix(missing,reflected,confidence);
  float broadFacing = saturate(mix(view.y,facing,0.30));
  float fresnel = 0.02 + 0.98*pow(1.0-broadFacing,5.0);
  vec3 halfVec = normalize(view + lighting.xyz + vec3(0,0.001,0));
  float sun = pow(saturate(dot(n,halfVec)),160.0)*lighting.w*fade;
  vec3 result = sqrt(max(vec3(0.),mix(refracted,reflected*reflected,fresnel))) + sun*vec3(0.22,0.21,0.18);
  frag=vec4(mix(direct,result,smoothstep(0.0,0.14,path)),1.);
 }
}
)GLSL";
static const char envFragment[]=R"GLSL(#version 300 es
precision highp float;
precision highp int;
in vec4 worldTime;
in vec3 toEye;
in vec4 nearRay;
in vec4 farRay;
in vec4 lighting;
uniform highp sampler2D waterColor;
uniform highp sampler2D waterNormal;
uniform highp sampler2D scene;
uniform vec4 viewport;
in vec3 axisX,axisZ,keyRGB;
uniform highp sampler2D opaqueDepth;
uniform highp samplerCube riverCube;
uniform vec4 riverWeather;
out vec4 frag;
float saturate(float a){return clamp(a,0.,1.);}
vec3 saturate(vec3 a){return clamp(a,0.,1.);}
vec4 topTap(highp sampler2D currentMap,vec2 p){return textureLod(currentMap,vec2(p.x,1.-p.y),0.);}
float sceneDistance(vec2 uv)
{
 float d = topTap(opaqueDepth,uv).r;
 return viewport.z / ((1.0-d)+d*(viewport.z/viewport.w));
}
vec4 riverTap(vec2 uv, float z, float tolerance, float waterZ)
{
 float tapZ = sceneDistance(uv);
 float valid = float(tapZ>waterZ) * step(abs(tapZ-z),tolerance);
 return vec4(topTap(scene,uv).rgb,1.)*valid;
}
vec3 riverColor(vec2 uv, float z, float tolerance, float waterZ, vec3 missing
 )
{
 vec2 pixel = uv/viewport.xy-0.5;
 vec2 f = fract(pixel);
 vec2 a = uv-f*viewport.xy;
 vec4 top = mix(riverTap(a,z,tolerance,waterZ),riverTap(a+vec2(viewport.x,0),z,tolerance,waterZ),f.x);
 vec4 bottom = mix(riverTap(a+vec2(0,viewport.y),z,tolerance,waterZ),riverTap(a+viewport.xy,z,tolerance,waterZ),f.x);
 vec4 c = mix(top,bottom,f.y);
 return c.rgb+(1.0-c.a)*missing;
}
vec2 screenUV(vec4 p) {return p.xy / max(0.001,p.w) * vec2(0.5,-0.5) + 0.5;}
// A reflection that leaves the picture at the left or right goes on as the mirror image of that side: no edge there.
vec2 sideUV(vec4 p) {vec2 u=screenUV(p);u.x=u.x<0.?-u.x:u.x>1.?2.-u.x:u.x;return u;}
)GLSL"
#ifdef SWG_GL07_RIVER_OCCLUSION
R"GLSL(// Only finite geometry immediately outside a contiguous foreground
// obstruction can supply a missing reflection. Stop at the first opening,
// including clear sky. Never seek a farther opaque column across a gap.
bool inRange(vec2 pos){
 return all(greaterThan(pos,viewport.xy))&&all(lessThan(pos,1.-viewport.xy));
}
vec4 bankEvidence(vec2 source,vec4 surface,vec4 ray,float front,float side){
 float radius=2.*max(viewport.x,viewport.x/(1080.*viewport.y));
 float last=0.;
 for(int k=0;k<7;++k){
  float reach=min(radius,.058);
  vec2 seed=source+vec2(reach*side,0.);
  if(!inRange(seed))break;
  float depth=sceneDistance(seed);
  if(depth>front){
   float lo=last,hi=reach;
   for(int j=0;j<4;++j){
    float mid=(lo+hi)*.5;
    if(sceneDistance(source+vec2(mid*side,0.))>front)hi=mid;else lo=mid;
   }
   float edge=min(hi+viewport.x,reach);
   vec2 lateral=vec2(edge*side,0.);
   depth=sceneDistance(source+lateral);
   if(depth>=viewport.w*.995)return vec4(0.,0.,0.,-1.);
   if(depth>front){
    vec2 target=screenUV(surface+ray*((depth-surface.w)/ray.w))+lateral;
    if(!inRange(target))break;
    float hit=sceneDistance(target);
    if(hit>=viewport.w*.995)return vec4(0.,0.,0.,-1.);
    if(hit>front){
     vec2 q=screenUV(surface+ray*((hit-surface.w)/ray.w))+lateral;
     if(!inRange(q))break;
     float finalZ=sceneDistance(q);
     if(finalZ>=viewport.w*.995)return vec4(0.,0.,0.,-1.);
     if(finalZ>front){
      float tolerance=max(.045,.016*hit);
      float agreement=1.-smoothstep(.40,1.,abs(finalZ-hit)/tolerance);
      float weight=agreement*(1.-smoothstep(.038,.058,edge));
      if(weight>0.)return vec4(topTap(scene,q).rgb,weight);
      break;
     }
    }
   }
  }
  last=reach;
  if(reach>=.058)break;
  radius*=2.;
 }
 return vec4(0.);
}
)GLSL"
#endif
R"GLSL(void main(){
 vec4 wp=worldTime;
 vec3 eye=toEye;
 vec2 uv=gl_FragCoord.xy*viewport.xy;
 uv.y=1.-uv.y;
 vec2 p=wp.xz;
 float t=wp.w;
 vec3 view=normalize(eye);
 float fade=saturate(1.0-0.68*max(length(dFdx(p)),length(dFdy(p))));
 vec2 a=sin(vec2(dot(p,vec2(3.9,2.6)),dot(p,vec2(-2.2,5.2)))+vec2(1.6,-1.4)*t);
 vec2 flow=p*0.075+vec2(0.008,-0.013)*t;
 vec3 tint=texture(waterColor,flow).rgb;
 vec4 waveA=texture(waterNormal,flow*1.65,1.25);
 vec4 waveB=texture(waterNormal,p.yx*.24+vec2(-.019,.012)*t,1.6);
 vec2 waves=waveA.rg+waveB.gr-1.;
 float relief=clamp(waveA.a+waveB.a-1.05,-.45,.45);
 vec2 slope=(a*.013+waves*(.32+.15*relief))*fade;
 vec3 n=normalize(vec3(slope.x,1,slope.y));
 float facing=saturate(dot(n,view));
 vec2 duv=slope*vec2(0.18,0.26);
 vec4 surface=nearRay;
 vec4 ray=surface+2.*eye.y*farRay;
 {
  float waterZ = max(surface.w, viewport.z);
  float floorZ = sceneDistance(uv);
  float path = max(0.0, floorZ-waterZ)*clamp(length(eye)/waterZ,1.0,2.0);
  vec3 pn=axisX*n.x + farRay.xyw*n.y + axisZ*n.z;
  float bend=.75*facing-sqrt(.4375+.5625*facing*facing);
  vec3 through=.75*surface.xyw/length(eye)+bend*pn;
  vec3 bed=surface.xyw+through*min(path,.70);
  vec2 refrUV=bed.xy/max(.001,bed.z)*vec2(.5,-.5)+.5;
  float refrZ = sceneDistance(refrUV);
  vec3 direct = topTap(scene,uv).rgb;
  float bedTolerance = clamp(0.30*path,0.04,1.0);
  if (any(lessThan(refrUV,viewport.xy)) || any(greaterThan(refrUV,vec2(1.)-viewport.xy)) ||
      refrZ <= waterZ || abs(refrZ-floorZ) > bedTolerance)
   refrUV = uv;
  vec3 bottom = topTap(scene,refrUV).rgb;
  vec3 transmission = exp(-vec3(0.92,0.47,0.36) * min(path,24.0));
  vec3 scatter = tint * vec3(0.18,0.29,0.32) + vec3(0.008,0.024,0.031);
  float haze=saturate(24.0*riverWeather.w);
  vec3 air=riverWeather.w>0. ? riverWeather.rgb : textureLod(riverCube,vec3(0,1,0),0.).rgb;
  float phase=.70/max(.45,1.+.48*dot(view,lighting.xyz));
  vec3 key=keyRGB*(saturate(lighting.y)*(1.-.65*haze));
  transmission=exp(-vec3(1.65,1.04,.88)*min(path,18.0));
  scatter=(tint*vec3(.21,.34,.26)+vec3(.021,.067,.085))*
          saturate(.11+air*1.12+key*phase*.52);
  vec2 mirrorSlope=(a*.0045+waves*(.065+.04*relief))*fade*saturate(.44+view.y*2.);
  vec3 mirrorN=normalize(vec3(mirrorSlope.x,1,mirrorSlope.y));
  vec3 mirrorP=axisX*mirrorN.x+farRay.xyw*mirrorN.y+axisZ*mirrorN.z;
  ray.xyw=surface.xyw+2.*dot(mirrorN,eye)*mirrorP;
  vec3 refracted=mix(scatter*scatter,bottom*bottom,transmission);
  vec2 reflectionUV = uv;
  float hitDistance = 0.0;
  float confidence = 0.0;
  float beyond = 0.5;
  float previous = 0.0;
)GLSL"
#ifdef SWG_GL07_RIVER_OCCLUSION
R"GLSL(  bool blocked=false;
  vec2 blockedUV=uv;
)GLSL"
#endif
R"GLSL(  bool skipped=false;
  float front = waterZ + max(0.008,0.0005*waterZ);
  for (int i=0; i<20; ++i)
  {
   float distanceRatio = 0.015 * (exp2(float(i+1)*0.55) - 1.0);
   vec4 probe = surface + ray * distanceRatio;
   vec2 probeUV = sideUV(probe);
   if (ray.w <= 0.0 || probe.w >= viewport.w || any(lessThan(probeUV,vec2(0.))) || any(greaterThan(probeUV,vec2(1.)))) break;
   float hitZ = sceneDistance(probeUV);
   if (hitZ <= front) {
)GLSL"
#ifdef SWG_GL07_RIVER_OCCLUSION
R"GLSL(    if(hitZ<waterZ-max(.06,.01*waterZ)){
     blocked=true;
     blockedUV=probeUV;
    }
)GLSL"
#endif
R"GLSL(    if (skipped) break;
    vec2 offset=probeUV-uv;
    vec2 span=abs(offset/viewport.xy);
    vec2 stride=offset/(.0001+max(span.x,span.y));
    float raw=min(topTap(opaqueDepth,probeUV-stride).r,
                  topTap(opaqueDepth,probeUV+stride).r);
    if (((1.-raw)+raw*viewport.z/viewport.w)*max(front,probe.w)>=viewport.z) break;
    skipped=true;
   } else
   if (hitZ <= probe.w)
   {
    if (previous<0.) break;
    float lo = previous, hi = distanceRatio;
    for(int j=0; j<5; ++j)
    {
     float mid = 0.5 * (lo+hi);
     vec4 q = surface + ray * mid;
     float zMid = sceneDistance(sideUV(q));
     if (zMid > q.w) lo=mid; else hi=mid;
    }
    vec4 refined = surface + ray * hi;
    vec2 sampleUV = sideUV(refined);
    float sampleZ = sceneDistance(sampleUV);
)GLSL"
#ifdef SWG_GL07_RIVER_OCCLUSION
R"GLSL(    if(sampleZ<waterZ-max(.06,.01*waterZ)){
     blocked=true;
     blockedUV=sampleUV;
    }
)GLSL"
#endif
R"GLSL(    float tolerance = max(0.045,0.016*refined.w);
    if (sampleZ > front && abs(sampleZ-refined.w) < tolerance)
    {
     float ratio = clamp((sampleZ-waterZ)/max(ray.w,0.0001),lo,hi);
     reflectionUV = sideUV(surface+ray*ratio);
     beyond = screenUV(surface+ray*ratio).x;
     hitDistance = sampleZ;
     confidence = 1.-smoothstep(.40,1.,abs(sampleZ-refined.w)/tolerance);
    }
    break;
   }
   previous = hitZ<=front ? -1. : distanceRatio;
  }
  if (hitDistance == 0.0)
  {
   reflectionUV = sideUV(ray);
   beyond = screenUV(ray).x;
   hitDistance = viewport.w;
   confidence = ray.w > 0.0 ? 1.0 : 0.0;
  }
  float margin = min(reflectionUV.y,1.0-reflectionUV.y);
  confidence *= smoothstep(0.002,0.030,margin)*(1.0-smoothstep(0.10,0.35,max(-beyond,beyond-1.0)));
  vec3 missing = scatter;
  vec3 outgoing=reflect(-view,mirrorN);
  confidence *= saturate(40.*outgoing.y);
  vec3 envColor = textureLod(riverCube,outgoing,0.).rgb;
  float envLuma = dot(envColor,vec3(.2126,.7152,.0722));
  vec3 gain = clamp((riverWeather.rgb*1.22+.045)/max(.05,envLuma),.30,1.0);
  envColor *= mix(vec3(1.),gain,.86*step(.000001,riverWeather.w));
  missing = mix(scatter,envColor,smoothstep(0.0,0.035,outgoing.y));
  vec3 reflected = riverColor(clamp(reflectionUV,0.,1.),hitDistance,
    max(0.05,0.012*hitDistance),front,missing
    );
  reflected = mix(missing,reflected,confidence);
)GLSL"
#ifdef SWG_GL07_RIVER_OCCLUSION
R"GLSL(  if(blocked && hitDistance==viewport.w && ray.w>.0001 && outgoing.y>0.){
   vec4 left=bankEvidence(blockedUV,surface,ray,front,-1.);
   if(left.w>=0.){
    vec4 right=bankEvidence(blockedUV,surface,ray,front,1.);
    float weight=left.w+right.w;
    if(right.w>=0.&&weight>0.){
     vec3 bank=(left.xyz*left.w+right.xyz*right.w)/weight;
     float trust=saturate(weight)*saturate(40.*outgoing.y);
     reflected=mix(reflected,bank,trust);
    }
   }
  }
)GLSL"
#endif
R"GLSL(  float broadFacing = saturate(mix(view.y,facing,0.30));
  float fresnel = 0.02 + 0.98*pow(1.0-broadFacing,5.0);
  float grazing = 1.0 - broadFacing;
  fresnel += (1.0-fresnel)*(.055+.25*grazing*grazing)*smoothstep(.015,.18,path);
  vec3 halfVec = normalize(view + lighting.xyz + vec3(0,0.001,0));
  float sun = pow(saturate(dot(n,halfVec)),160.0)*lighting.w*fade;
  vec3 result = sqrt(max(vec3(0.),mix(refracted,reflected*reflected,fresnel))) + sun*vec3(0.22,0.21,0.18);
  float highlight=pow(saturate(dot(n,halfVec)),116.0);
  vec3 energy=mix(refracted,reflected*reflected,fresnel);
  result=sqrt(max(vec3(0.),energy+key*key*highlight*.26*fade));
  frag=vec4(mix(direct,result,smoothstep(0.,.22,path)),1.);
 }
}
)GLSL";

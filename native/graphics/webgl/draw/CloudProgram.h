#pragma once
#include "ClipCloud.h"
namespace CEdge {
inline bool vertex(bool horizon,SwgGLSL&out,const unsigned char*p,size_t n){
 if(!program(p,n))return out.reject("unknown cloud VS");
 SwgGLSL body;
 if(!swg_convert_vs(body,p,n))return out.reject("cloud input rejected");
 auto const first=strstr(body.bytes,"void main(){");
 if(!first||strstr(first,"secondary")||strstr(first,"uv7"))return out.reject("unsupported cloud vertex layout");
 out.writes=body.writes;
 // No name-driven pixel shader changes. secondary.w is always >=0 for ordinary
 // normalized unsigned-byte colors or disabled slot 3 (default 1).
 if(!out.emit("%.*svoid originalCloud(vec4 posA,vec4 coordA){\n#define position posA\n#define uv0 coordA\n%s\n#undef uv0\n#undef position\n",
      int(first-body.bytes),body.bytes,first+12))return false;
 // Direct3d9_VertexShaderData extends spare oT0.zw and oT1.zw after
 // assembling this exact program. Apply at both endpoints before clipping.
 if(!out.emit("void evalCloud(vec4 p,vec4 t){originalCloud(p,t);%s}\n",
      horizon?"swgTex0.zw=p.xz;t1.zw=vec2(vc[10].z,.5);":""))return false;
 return out.emit(R"SWG(
void main(){
 evalCloud(position,uv0);
 if(secondary.w<0.){
  vec4 a=gl_Position,b0=v0,b1=v1,c0=swgTex0,c1=t1,c2=t2,c3=t3,c4=t4,c5=t5,c6=t6,c7=t7;
  float f=vf;
  evalCloud(vec4(secondary.xyz,1.),vec4(uv7.xy,0.,1.));
  // Original post-vertex values. z+w is twice D3D9 depth in clip space.
  float d0=a.z+a.w,d1=gl_Position.z+gl_Position.w;
  float q=-d0/(d1-d0);
  gl_Position=mix(a,gl_Position,q);
  gl_Position.z=-gl_Position.w;
  v0=mix(b0,v0,q);v1=mix(b1,v1,q);vf=mix(f,vf,q);
  swgTex0=mix(c0,swgTex0,q);t1=mix(c1,t1,q);t2=mix(c2,t2,q);
  t3=mix(c3,t3,q);t4=mix(c4,t4,q);t5=mix(c5,t5,q);t6=mix(c6,t6,q);t7=mix(c7,t7,q);
 }
}
)SWG");
}

// Direct3d9_TerrainBlend.h cloudHorizonSource. Preserve translated sampler
// declarations, comparison, fog and opacity outside the native PS body.
inline bool pixel(bool horizon,SwgGLSL&out,const unsigned char*p,size_t n){
 if(!horizon)return swg_convert_ps(out,p,n);
 SwgGLSL body;
 if(out.cubes||out.volumes||!swg_convert_ps(body,p,n))return out.reject("cloud input rejected");
 auto const begin=strstr(body.bytes,"void main(){");
 auto const end=begin?strstr(begin,"o.a*=uOpacity;"):nullptr;
 if(!end||body.samplers[0]!=2||body.samplers[1]!=2)return out.reject("cloud program ABI");
 out.reads=body.reads;
 memcpy(out.samplers,body.samplers,sizeof(out.samplers));
 return out.emit(R"SWG(%.*svoid main(){
 vec4 base=texture(s0,swgTex0.xy);
 vec3 n=texture(s1,t1.xy).xyz*2.-1.;
 vec3 light=t2.xyz*2.-1.;
 light*=1.5-.5*dot(light,light);
 vec3 lit=v0.rgb+pc[1].rgb*clamp(dot(n,light),0.,1.);
 float linked=1.-step(.01,abs(t1.w-.5));
 float elevation=10.*inversesqrt(100.+dot(swgTex0.zw,swgTex0.zw));
 float haze=clamp(24.*t1.z,0.,1.);
 float clearSky=smoothstep(.052,.140+.10*haze,elevation);
 vec4 o=vec4(lit*base.rgb,base.a*mix(1.,clearSky,linked))*pc[5];
 %s)SWG",int(begin-body.bytes),body.bytes,end);
}
}

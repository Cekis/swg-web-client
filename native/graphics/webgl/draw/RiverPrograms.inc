// Derived from the two reference GL07 DLLs by derive.py, active no-depth path.
static const char riverVS[]=R"GLSL(#version 300 es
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
void main(){
 vec4 clip;
 vec4 p=vec4(position,1.);
 p.w = 1.;
 p.xyz = clamp(p.xyz+vc[54].xyz,vc[55].xyz,vc[56].xyz);
 vec4 pos = model4(p);
 clip = project4(p);
 worldTime = vec4(pos.xyz,vc[48].x);
 toEye = vc[8].xyz - pos.xyz;
 vec4 ray = project4(vec4(-toEye.x, toEye.y, -toEye.z,0));
 nearRay = clip + ray * 0.22;
 farRay = clip + ray * 1.6;
 lighting = vec4(vc[17].xyz, saturate(dot(vc[18].rgb, vec3(0.3,0.6,0.1))));
 // D3D9 raster center correction must not move reflection ray varyings.
 clip.xy+=halfPixel*clip.w;
 clip.z=2.*clip.z-clip.w;
 gl_Position=clip;
}
)GLSL";
static const char riverPS[]=R"GLSL(#version 300 es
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
uniform vec2 viewport;
out vec4 frag;
float saturate(float a){return clamp(a,0.,1.);}
vec3 saturate(vec3 a){return clamp(a,0.,1.);}
vec4 sceneTop(vec2 q){return texture(scene,vec2(q.x,1.-q.y));}
vec2 screenUV(vec4 p) {return p.xy / max(0.001,p.w) * vec2(0.5,-0.5) + 0.5;}
void main(){
 vec4 wp=worldTime;
 vec3 eye=toEye;
 vec2 uv=gl_FragCoord.xy*viewport;
 uv.y=1.-uv.y;
 vec2 p=wp.xz;
 float t=wp.w;
 vec3 view=normalize(eye);
 float fade=saturate(1.0-0.68*max(length(dFdx(p)),length(dFdy(p))));
 vec2 a=sin(vec2(dot(p,vec2(3.9,2.6)),dot(p,vec2(-2.2,5.2)))+vec2(1.6,-1.4)*t);
 vec2 b=sin(vec2(dot(p,vec2(10.2,-5.9)),dot(p,vec2(8.1,13.2)))+vec2(-2.8,2.3)*t+a.yx);
 vec2 c=sin(vec2(dot(p,vec2(26,19)),dot(p,vec2(-19,37)))+t*3.6+b.yx);
 vec2 slope=(a*0.036+b*0.023*fade+c*0.012*fade*fade)*fade;
 // Keep both material samplers from the active planet shader.
 vec2 flow=p*0.075+vec2(0.008,-0.013)*t;
 vec3 tint=texture(waterColor,flow).rgb;
 vec2 waves=texture(waterNormal,flow*1.65).rg-0.5;
 waves+=texture(waterNormal,p.yx*0.24+vec2(-0.019,0.012)*t).gr-0.5;
 slope+=waves*0.23*fade;
 vec3 n=normalize(vec3(slope.x,1,slope.y));
 float facing=saturate(dot(n,view));
 vec2 duv=slope*vec2(0.18,0.26);
 vec2 farUV=screenUV(farRay);
 vec2 nearUV=screenUV(nearRay);
 vec2 horizon=vec2(uv.x,0.065);
 float valid=saturate(farRay.w*0.5)*saturate(min(farUV.y,1.-farUV.y)*10.);
 vec3 sky=sceneTop(horizon+duv).rgb;
 vec3 farSide=sceneTop(mix(horizon,farUV,valid)+duv).rgb;
 vec3 bank=sceneTop(nearUV+duv*0.65).rgb;
 vec3 bed=sceneTop(uv+duv*0.19).rgb;
 vec3 env=mix(bank,farSide,0.52);
 env=mix(env,sky,0.18+0.18*facing);
 vec3 water=bed*vec3(0.18,0.29,0.26)+tint*vec3(0.23,0.34,0.38);
 water+=vec3(0.005,0.028,0.045);
 float fresnel=0.49+0.49*pow(1.-facing,3.3);
 vec3 col=mix(water,env,fresnel);
 vec3 h=normalize(view+lighting.xyz+vec3(0,0.001,0));
 float spec=saturate(dot(n,h));
 col+=lighting.w*vec3(1,0.91,0.73)*(0.17*pow(spec,54.)+0.83*pow(spec,460.))*fade;
 frag=vec4(saturate(col),1);
}
)GLSL";

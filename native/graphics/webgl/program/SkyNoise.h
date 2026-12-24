#pragma once
// R5-SKYWATER-06: fine noise for the sky strip. The strip has 8 bits a colour and is stretched over the whole sky, so on a large
// screen its steps are visible. Half a step of noise before the picture is rounded to 8 bits hides them; the average stays.
// Off unless [ClientTerrain] skyNoise=1. Only the shipped pixel_program/gradient_sky.psh is changed, recognised by its bytes.
namespace SkyNoise {
inline bool on=false;
inline bool gradientSky(char const*name,unsigned char const*p,size_t n){
 static unsigned char const shipped[]={ // ps.1.1: tex t0; mul r0,t0,c[textureFactor]
  0x01,0x01,0xff,0xff,0x42,0x00,0x00,0x00,0x00,0x00,0x0f,0xb0,0x05,0x00,0x00,0x00,0x00,0x00,0x0f,0x80,
  0x00,0x00,0xe4,0xb0,0x05,0x00,0xe4,0xa0,0xff,0xff,0x00,0x00};
 return name&&strstr(name,"gradient_sky.psh")&&p&&n==sizeof(shipped)&&!memcmp(p,shipped,n);
}
inline bool apply(SwgGLSL&ps){
 size_t end=ps.used;
 while(end&&(ps.bytes[end-1]=='\n'||ps.bytes[end-1]==' '))--end;
 if(!end||ps.bytes[end-1]!='}')return true; // unknown ending: leave the shader as it is
 ps.used=end-1;
 return ps.emit(" color.rgb+=(fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))-.5)/255.;\n}\n");
}
}
extern "C" void swg_program_sky_noise(int on){SkyNoise::on=on!=0;}

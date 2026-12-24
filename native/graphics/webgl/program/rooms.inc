// [NextGen/Materials] roomRelief, off: never looked at. Rooms whose light is worked out per corner from the colours baked into the model
// (vertex programs with c_ambient) keep that light, their glow and their reflections; the relief picture on unit 12 (relief.inc)
// only moves light about inside it. Three rules keep the room as bright as it was:
//  the change is a factor 1+x of the corner light, the same for red, green and blue, so no colour shifts;
//  x follows the slope of the picture less the picture's own mean slope, so x is 0 on average over the picture;
//  x is cut off equally on both sides, early enough that no pixel gets brighter than white.
// Without a picture (black texel) x is 0 everywhere: the original's pixels. No shine where the original has none.
#include <string>
namespace Rooms {
static bool on=false;
static bool ends(char const*s,char const*e){size_t a=s?strlen(s):0,b=strlen(e);return a>=b&&!strcasecmp(s+a-b,e);}
static bool pair(char const*v,char const*p){
 static char const*const vs[]={"/c_simple.vsh","/c_simple_vs11.vsh","/tfcl.vsh","/tfcl_2uv.vsh","/tfcl_env.vsh","/tfcsl.vsh","/tfcsl_2uv.vsh","/tfcsl_2uv_env.vsh",
  "/envmask_specmap_c.vsh","/envmask_specmap_detail_c.vsh","/c_detail_dirt.vsh","/c_detail_specmap.vsh"};
 // Solid programs with the colour picture on unit 0, texture place 0.
 static char const*const ps[]={"/a_simple.psh","/smap_mt.psh","/mul_mta.psh","/emismap.psh","/a_emismap_bloom_ps20_nodot3.psh","/mt_lerp.psh","/mt_lerp_s.psh","/smt.psh",
  "/envmask_specmap.psh","/envmask_specmap_detail.psh","/envmask_specmap_detail_emismap.psh","/a_detail_dirt.psh","/detail_specmap.psh"};
 if(!on)return false;
 bool a=false,b=false;
 for(char const*n:vs)a|=ends(v,n);
 for(char const*n:ps)b|=ends(p,n);
 return a&&b;
}
static char const head[]=R"SWGROOM(in vec3 akPlace,akFacing,akLean,akGlint; // object space; the last two: how light and highlight change when the surface leans that way
uniform highp sampler2D s12;
vec4 akV0,akV1;
void akRoom(){
 akV0=v0;akV1=v1;
 vec2 uv=swgTex0.xy;
 vec2 n=texture(s12,uv).rg;
 vec2 mean=textureLod(s12,uv,16.).rg;
 vec2 ux=dFdx(uv),uy=dFdy(uv);
 vec3 px=dFdx(akPlace),py=dFdy(akPlace);
 vec3 lit=texture(s0,uv).rgb*v0.rgb+v1.rgb;
 if(n==vec2(0.))return;
 vec2 s=(n-mean)*2.;
 float turn=ux.x*uy.y-ux.y*uy.x<0.?-1.:1.;
 vec3 N=akFacing*inversesqrt(max(dot(akFacing,akFacing),1e-20));
 vec3 T=(px*uy.y-py*ux.y)*turn,B=(py*ux.x-px*uy.x)*turn;
 T-=N*dot(N,T);B-=N*dot(N,B);
 vec3 d=T*inversesqrt(max(dot(T,T),1e-20))*s.x+B*inversesqrt(max(dot(B,B),1e-20))*s.y;
 float room=max(0.,1./max(max(lit.r,max(lit.g,lit.b)),1e-3)-1.);
 akV0.rgb*=1.+clamp(dot(d,akLean),-min(.6,room),min(.6,room));
 akV1.rgb*=1.+clamp(dot(d,akGlint),-min(.8,room),min(.8,room));
}
#define v0 akV0
#define v1 akV1
void main(){
akRoom();
)SWGROOM";
static bool apply(SwgGLSL&ps){
 std::string t(ps.bytes,ps.used);char const at[]="void main(){\n";
 size_t const i=t.find(at);
 if(ps.samplers[12]||ps.samplers[0]!=2||i==std::string::npos)return false;
 t.replace(i,sizeof at-1,head);
 ps.samplers[12]=2;ps.used=0;return ps.emit("%s",t.c_str());
}
}
extern "C" void swg_program_room_relief(bool on){Rooms::on=on;}

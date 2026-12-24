#include "terrain44.h"
#include <strings.h>
namespace NativeTerrain {
struct Pair {
 const char* ps;size_t np;uint64_t ph;
 const char* vs;size_t nv;uint64_t vh;
 unsigned index,emission;bool spec;unsigned samplers;
};
static constexpr Pair pairs[]={
#include "terrain44cases.inc"
};
static const char source[]=
#include "terrain44ps.inc"
;
static uint64_t stamp(const void *bytes,size_t n){
 auto b=static_cast<const unsigned char*>(bytes);
 uint64_t h=14695981039346656037ULL;
 for(size_t i=0;i<n;++i)h=(h^b[i])*1099511628211ULL;
 return h;
}
static const Pair* select(const char* vn,const void* v,size_t nv,const char* pn,const void* p,size_t np){
 if(!pn||!vn||!p||!v||!np||!nv)return nullptr;
 for(auto const&k:pairs){
  if(strcasecmp(k.ps,pn))continue;
  if(k.np!=np||strcasecmp(k.vs,vn))return nullptr;
  if(nv==k.nv+1&&!static_cast<const unsigned char*>(v)[nv-1])--nv;
  return k.nv==nv&&stamp(v,nv)==k.vh&&stamp(p,np)==k.ph?&k:nullptr;
 }
 return nullptr;
}
static bool floorOn=false; // R5-SHADERS-12: never darker than the original's light
static bool convert(SwgGLSL &vs,SwgGLSL &ps,Pair const&k,TerrainOptions44 const&c){
 const unsigned outputs=0x300|((1u<<(k.emission+2))-1);
 if(!c.enabled||!vs.bytes||!ps.bytes||vs.writes!=outputs||ps.cubes||ps.volumes||
    (c.af!=1&&c.af!=2&&c.af!=4&&c.af!=8&&c.af!=16))return false;
 for(unsigned i=0;i<16;i++)if(ps.samplers[i]!=(i<k.samplers?2:0))return false;
 if(c.landscape){
  const char *needle="swgTex0=t0;gl_PointSize=";
  char *where=strstr(vs.bytes,needle);
  if(!where||strstr(where+1,needle))return false;
  char lanes[160];
  int n=snprintf(lanes,sizeof(lanes),"t1.zw=vec2(position.y,4.+distance(vc[40].xyz,position.xyz));t%u.yzw=normal;\n ",k.emission);
  if(n<=0||size_t(n)>=sizeof(lanes)||size_t(n)+vs.used>=vs.cap)return false;
  memmove(where+n,where,vs.used-size_t(where-vs.bytes)+1);
  memcpy(where,lanes,size_t(n));vs.used+=size_t(n);
 }
 const bool flight=c.landscape&&c.flight&&(k.index==0||k.spec||floorOn);
 const bool continuous=flight&&c.relief&&c.continuity;
 const int filter=!continuous||c.filter==0?0:c.filter>=2&&c.filter<=5?c.filter:1;
 ps.used=0;ps.reads=outputs;
 return ps.emit("#version 300 es\n#define AK_VARIANT %u\n#define AK_LANDSCAPE %d\n#define AK_SCALE %s\n"
  "#define AK_FLIGHT %d\n#define AK_RELIEF_FILTER %d\n#define AK_DETAIL_CONTINUITY %d\n"
  "#define AK_GROUND_IRRADIANCE %d\n#define AK_GROUND_FILTER %d\n#define AK_TERRAIN_VARIANCE %d\n"
  "#define AK_TERRAIN_AF %u\n%s%s%s",k.index,c.landscape,c.repeat==2?".5":".25",flight,
  c.landscape&&c.relief,continuous,continuous&&c.ground,filter,c.landscape&&c.variance,c.af,floorOn?"#define AK_GROUND_FLOOR 1\n":"",c.patterns?"#define AK_PATTERNS 1\n":"",source);
}
// Texts for the one ground program (draw/KeptGround.h): the lit program with three masks, made as for the game.
static bool ground(SwgGLSL &vs,SwgGLSL &ps,TerrainOptions44 const&c){
 for(auto const&k:pairs)if(k.index==12){
  for(unsigned i=0;i<k.samplers;i++)ps.samplers[i]=2;
  return swg_ground_vs(vs)&&convert(vs,ps,k,c);
 }
 return false;
}
}

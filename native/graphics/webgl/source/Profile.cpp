#if !defined(__wasm64__)
#error This target requires wasm64.
#endif
static_assert(sizeof(void*)==8, "64-bit client required");
// The module owns one immutable OsFile catalog. The native Graphics layer owns
// settings persistence, including reset/cancel. Resolve programs through that
// catalog and admit only the shader pair translated into this build.
#include "sharedFoundation/FirstSharedFoundation.h"
#include "sharedFoundation/ConfigFile.h"
#include "OsFile.h"
#include <cstdio>
#include <cstring>
extern "C" bool swg_contact_option(int,int,bool);
extern "C" bool swg_contact_readable();
namespace {
#include "ProfileBytes.inc"
char const section[]="NextGen/PostProcessing";
struct Control {char const *key;int fallback,lo,hi;};
Control const controls[]={
 {"sceneCasPercent",45,0,100},{"sceneExposureHundredths",0,-200,200},
 {"sceneToePercent",8,0,54},{"sceneSaturationPercent",108,0,200},
 {"sceneContrastPercent",106,50,160},{"sceneContactPercent",80,0,150},
 {"sceneSunShadowPercent",0,0,65},{"sceneCasterShadowPercent",0,0,60},
 {"sceneAerialPercent",0,0,150},{"sceneSkyResponsePercent",0,0,100},
 {"sceneBouncePercent",0,0,150},{"sceneLutPercent",0,0,100}
};
enum { count=sizeof(controls)/sizeof(*controls) };
static_assert(count==12,"renderer control ABI");
template<size_t N> bool identical(char const *path,unsigned char const (&expected)[N]){
 OsFile *f=OsFile::open(path);
 if(!f)return false;
 unsigned char buf[N];
 bool const ok=f->length()==int(N)&&f->read(buf,int(N))==int(N)&&std::memcmp(buf,expected,N)==0;
 delete f;
 return ok;
}
struct Profile {
 float v[count]={};
 bool active=false,contact=false;
 Profile(){
  if(!ConfigFile::getKeyBool(section,"sceneGrade",false))return;
  contact=ConfigFile::getKeyBool(section,"sceneContact",false);
  for(int i=0;i!=count;++i){
   Control const& c=controls[i];
   int const val=ConfigFile::getKeyInt(section,c.key,c.fallback);
   v[i]=float(val<c.lo?c.lo:val>c.hi?c.hi:val)/100.0f;
  }
  bool const vs=identical(vertexName,vertexPair);
  bool const ps=identical(pixelName,pixelPair);
  active=vs&&ps;
 }
};
Profile &current(){static Profile p;return p;}
}
extern "C" int swg_native_grade_profile(float *values,int n){
 if(!values||n!=count)return 0;
 Profile const &p=current();
 if(!p.active)return 0;
 // Depth is captured after opaque rendering. The grade pass checks the actual
 // texture before binding it. A loading screen may have no current world depth.
 std::memcpy(values,p.v,sizeof(p.v));
 return 1;
}
extern "C" bool RemasterOptionV1(int i,int value,bool apply){
 // Tier is a Graphics control, not an extra constant in the 12-float shader ABI.
 if(i==14)return current().active&&current().contact&&swg_contact_option(i,value,apply);
 if(i<0||i>=count)return false;
 Profile &p=current();
 if(!p.active)return false;
 if(apply&&(value<controls[i].lo||value>controls[i].hi))return false;
 if(i>=5&&i<=7){
  if(!p.contact||!swg_contact_option(i,value,apply))return false;
 }else if(i>=8&&i<=10){
  if(!apply&&!swg_contact_readable())return false;
 }else if(i==11){
  // Graphics supplies the actual LUT and its weight to DrawSceneGradeV2.
  // Graphics::hasRemasterOption additionally checks the loaded 32-cube.
  return true;
 }
 if(apply){
  p.v[i]=float(value)*0.01f;
 }
 return true;
}

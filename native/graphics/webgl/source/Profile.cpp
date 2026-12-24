#if !defined(__wasm64__)
#error This target requires wasm64.
#endif
static_assert(sizeof(void*)==8, "64-bit client required");
// The module owns one immutable OsFile catalog. The native Graphics layer owns
// settings persistence, including reset/cancel. Resolve programs through that
// catalog. The translated 8,992-byte program draws, the look of the HD reference:
// also without any file, and for the two other colour programs we know. A file
// with other content switches the grade off, with a line in the console.
#include "sharedFoundation/FirstSharedFoundation.h"
#include "sharedFoundation/ConfigFile.h"
#include "sharedFoundation/ConfigFileEdition.h"
#include "OsFile.h"
#include "Identity.h"
#include <cstdio>
#include <cstring>
extern "C" bool swg_contact_option(int,int,bool);
extern "C" bool swg_contact_readable();
namespace {
char const pixelName[]="shaders_nextgen/gl07_parity/aces_colorgrade_ps30.cso";
char const vertexName[]="shaders_nextgen/gl07_parity/fullscreen_quad_vs30.cso";
Web::Identity::Program const pixelKnown[]={
 {8992,{{
  0xd0,0xe1,0x02,0xe0,0x2e,0x65,0x5f,0xd8,0x98,0x7a,0x9d,0x9b,0x09,0x4c,0xca,0xdf,
  0x9c,0xc6,0x11,0x29,0xa3,0xd5,0x8c,0x98,0xa3,0x5d,0xd1,0x89,0xef,0x8a,0x01,0x29}}}, // HD reference
 {5660,{{
  0x41,0x21,0x83,0xf7,0xa8,0xb5,0xca,0x48,0xaf,0xd5,0x0c,0xba,0x09,0x1b,0x31,0x93,
  0xa2,0x6a,0x57,0x78,0xc5,0xf1,0x33,0x9a,0x95,0xae,0x76,0xae,0xa8,0xe3,0x1b,0xb7}}}, // in the published native package
 {4840,{{
  0x1e,0x3a,0x8a,0x79,0xba,0x00,0x39,0xb2,0xa9,0x24,0x71,0xc2,0x0d,0xde,0x3e,0x5a,
  0x76,0xbf,0x0e,0x67,0x2f,0xf9,0x19,0x87,0x59,0x65,0x60,0x29,0xa6,0xaa,0x23,0x36}}}  // the 64-bit package, without HDR
};
Web::Identity::Program const vertexKnown[]={{344,{{
  0x55,0x71,0xcb,0x57,0xcd,0x1d,0x2f,0x02,0x49,0x81,0xd3,0x7b,0x6b,0xd9,0x9d,0xf2,
  0x9e,0x82,0x35,0x99,0xd9,0x23,0x32,0x71,0x00,0x7d,0xe6,0x2b,0xf8,0xad,0x49,0xb3}}}};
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
  bool const vs=Web::Identity::allowed(vertexName,"HD colour and shadows",vertexKnown,1);
  bool const ps=Web::Identity::allowed(pixelName,"HD colour and shadows",pixelKnown,3);
  active=vs&&ps;
 }
};
Profile &current(){
 static Profile p;
 static bool const kept=(ConfigFileEdition::read([]{p=Profile();}),true);(void)kept; // both editions: each has its own numbers
 return p;
}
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

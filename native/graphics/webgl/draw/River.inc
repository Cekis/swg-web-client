// GL07: production riverReflections=1, riverDepth=0. See Gl07ParityPipeline::drawRiver.
// The engine issues the marker around individual indexed local/global water calls.
#include "sharedFoundation/ConfigFile.h"
// Tier 2 foreground-occlusion guard (Codex river03 fallback, measured by Claude GFX-RENDER at the Rori
// waterline pose: arm-edge cyan median 115/114 -> 2.5/0, open water unchanged). On by default.
#if !defined(SWG_GL07_RIVER_OCCLUSION) && !defined(SWG_GL07_RIVER_NO_OCCLUSION)
#define SWG_GL07_RIVER_OCCLUSION 1
#endif
#ifdef SWG_GL07_RIVER_DEPTH
#ifndef SWG_CONTACT
#error Requires SWG_CONTACT to supply the pre-water depth capture
#endif
extern "C" unsigned swg_contact_depth();
#endif
namespace Web { namespace Primary { static void copyColor(GLuint,int,int); } }
namespace Web { namespace River {
#include "RiverPrograms.inc"

struct State {
 bool enabled=false, marked=false, attempted=false, fresh=false, failed=false;
 unsigned slots=0;
 int w=0,h=0;
 GLuint program=0, color=0;
 GLint vc=-1,halfPixel=-1,viewport=-1,waterColor=-1,waterNormal=-1,scene=-1;
};
static State r;
#ifdef SWG_GL07_RIVER_DEPTH
#include "RiverDepth.inc"
#endif

static void install(){
 const char *section="NextGen/EnvironmentWater";
 bool const requested=ConfigFile::getKeyBool(section,"riverReflections",false);
#ifdef SWG_GL07_RIVER_DEPTH
 Depth::d.wanted=requested&&ConfigFile::getKeyBool(section,"riverDepth",false);
 const int tier=Depth::d.wanted?ConfigFile::getKeyInt("NextGen/PostProcessing","waterReflectionTier",2):2;
 r.enabled=requested&&tier!=0;
 Depth::d.wanted=Depth::d.wanted&&r.enabled;
 Depth::d.allowCube=Depth::d.wanted&&tier>=2&&ConfigFile::getKeyBool(section,"riverEnvironment",false);
 Depth::d.air=Depth::d.allowCube&&ConfigFile::getKeyBool(section,"riverAtmosphere",false);
 if(Depth::d.wanted&&tier>2)
  std::fprintf(stderr,"WebGL: filtered water unavailable, using tier 2\n");
#else
 r.enabled=requested&&!ConfigFile::getKeyBool(section,"riverDepth",false);
#endif
 if(requested&&!r.enabled)
  std::fprintf(stderr,"WebGL: unsupported riverDepth profile, retaining authored water passes\n");
}
static void release(bool lost){
#ifdef SWG_GL07_RIVER_DEPTH
 Depth::release(lost);
#endif

 if(!lost){
  if(r.program)glDeleteProgram(r.program);
  if(r.color)glDeleteTextures(1,&r.color);
 }
 r=State{};
}
static void begin(){
#ifdef SWG_GL07_RIVER_DEPTH
 Depth::begin();
#endif

 r.fresh=false;r.failed=false;r.marked=false;r.slots=0;
}
static void note(int unit,bool twoD){
 if(r.marked&&unsigned(unit)<2){
  unsigned const bit=1u<<unit;
  r.slots=twoD?(r.slots|bit):(r.slots&~bit);
 }
}
static GLuint shader(GLenum type,const char *text){
 GLuint obj=glCreateShader(type);
 if(obj){
  glShaderSource(obj,1,&text,nullptr);glCompileShader(obj);
  GLint ok=0;glGetShaderiv(obj,GL_COMPILE_STATUS,&ok);
  if(ok)return obj;
  GLchar why[160]={};glGetShaderInfoLog(obj,159,nullptr,why);glDeleteShader(obj);
  fail("river shader",why);
 }else fail("river shader","allocation");
 return 0;
}
static bool link(){
 if(r.attempted)return r.program!=0;
 r.attempted=true;
 GLuint const vs=shader(GL_VERTEX_SHADER,riverVS),ps=shader(GL_FRAGMENT_SHADER,riverPS);
 GLuint const id=(vs&&ps)?glCreateProgram():0;
 if(id){glAttachShader(id,vs);glAttachShader(id,ps);glLinkProgram(id);}
 if(vs)glDeleteShader(vs);
 if(ps)glDeleteShader(ps);
 if(!id)return fail("river program","stage creation");
 GLint ok=0;glGetProgramiv(id,GL_LINK_STATUS,&ok);
 if(!ok){
  GLchar why[160]={};glGetProgramInfoLog(id,159,nullptr,why);glDeleteProgram(id);
  return fail("river program",why);
 }
 r.vc=glGetUniformLocation(id,"vc[0]");
 r.halfPixel=glGetUniformLocation(id,"halfPixel");r.viewport=glGetUniformLocation(id,"viewport");
 r.waterColor=glGetUniformLocation(id,"waterColor");r.waterNormal=glGetUniformLocation(id,"waterNormal");
 r.scene=glGetUniformLocation(id,"scene");
 if(r.vc<0||r.halfPixel<0||r.viewport<0||r.waterColor<0||r.waterNormal<0||r.scene<0){
  glDeleteProgram(id);return fail("river program","incomplete register mapping");
 }
 r.program=id;return true;
}
static bool snapshot(){
 if(!r.color||r.w!=g.w||r.h!=g.h){
  r.fresh=false;
  if(r.color)glDeleteTextures(1,&r.color);
  r.color=0;r.w=r.h=0;
  glDrain("river storage (earlier)");
  glGenTextures(1,&r.color);
  if(!r.color)return fail("river capture","allocation");
  glBindTexture(GL_TEXTURE_2D,r.color);
  // The default camera target is opaque, not sRGB. The native shader only reads RGB.
  glTexStorage2D(GL_TEXTURE_2D,1,GL_RGB8,g.w,g.h);
  glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
  if(!glCheckAlways("river storage"))return false;
  r.w=g.w;r.h=g.h;
 }else glBindTexture(GL_TEXTURE_2D,r.color);
 if(!r.fresh){
  Primary::copyColor(r.color,r.w,r.h);
  if(!glCheck("river capture"))return false;
  r.fresh=true;
#ifdef SWG_GL07_RIVER_DEPTH
  Depth::capture();
#endif

 }
 return true;
}
class Draw {
#ifdef SWG_GL07_RIVER_DEPTH
 Depth::Pass opt;
#endif

 GLint program=0,unit=0,map=0,sampler=0;
 bool saved=false,blend=false;
 void restore(){
  if(!saved)return;
#ifdef SWG_GL07_RIVER_DEPTH
  opt.undo();
#endif

  glUseProgram(GLuint(program));
  glBindTexture(GL_TEXTURE_2D,GLuint(map));glBindSampler(3,GLuint(sampler));
  glActiveTexture(GLenum(unit));toggle(GL_BLEND,blend);
  saved=false;
 }
 bool bind(GLenum mode){
  // Never sample a null replacement, other target, partial viewport, or a later
  // in-frame image after a failed copy. Leave the original draw intact on failure.
  if(r.slots!=3||g.target||g.w<1||g.h<1||g.w!=g.viewportW||g.h!=g.viewportH||
     (mode!=GL_TRIANGLES&&mode!=GL_TRIANGLE_STRIP)||r.failed||!link())return false;
  glGetIntegerv(GL_CURRENT_PROGRAM,&program);glGetIntegerv(GL_ACTIVE_TEXTURE,&unit);
  blend=glIsEnabled(GL_BLEND)!=0;
  glActiveTexture(GL_TEXTURE3);glGetIntegerv(GL_TEXTURE_BINDING_2D,&map);
  glGetIntegerv(GL_SAMPLER_BINDING,&sampler);saved=true;
  glBindSampler(3,0);
  if(!snapshot())return false;
#ifdef SWG_GL07_RIVER_DEPTH
  if(Depth::d.wanted&&opt.bind())return true;
#endif

  glUseProgram(r.program);
  glUniform4fv(r.vc,57,&g.vs[0][0]);
  glUniform2f(r.halfPixel,1.f/g.w,-1.f/g.h);glUniform2f(r.viewport,1.f/g.w,1.f/g.h);
  glUniform1i(r.waterColor,0);glUniform1i(r.waterNormal,1);glUniform1i(r.scene,3);
  glDisable(GL_BLEND);
  return glCheck("river bind");
 }
 public:
 explicit Draw(GLenum mode){
  if(!r.marked)return;
  bool const used=bind(mode);
  if(!used&&saved){r.failed=true;restore();}
 }
 ~Draw(){restore();}
 Draw(Draw const&)=delete;
 Draw&operator=(Draw const&)=delete;
};
}}
extern "C" void SetRiverDrawV1(bool active){
 Web::River::r.marked=active&&Web::River::r.enabled;
 Web::River::r.slots=0;
}

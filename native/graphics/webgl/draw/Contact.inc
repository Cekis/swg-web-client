// For the WebGL2 primary canvas only. No CPU readback, stale tile or feedback.
// Invoke after the grade provider has successfully drawn and restored its state.
#include "sharedFoundation/ConfigFile.h"
#include <string>
#include <cstring>
#include "ContactPolicy.h"
#include "CasterCard.h"
#ifdef SWG_GRADE_PROVIDER
#include "ContactIdentity.h"
#endif
namespace Web { namespace Contact {
#include "ContactShader.inc"
#include "ContactBehind.inc"
#include "ContactFollow.inc"
#include "ContactSmooth.inc"
using SwgDepth::Policy;
// R5-FILAMENT-02 (sceneContactBehind, 0 = as before). The shading belongs to the solid world, but it is multiplied over
// the finished picture and so also darkens lamps' glow, shots and smoke in front of a dark corner. With the switch on,
// the picture is kept once just before the see-through things (solidTex). What they added on top stays unshaded:
//   factor = 1 - (1-shading) * min(1, solid/finished)      (per colour)
// Exactly as before wherever nothing see-through was drawn or it made the pixel darker; never darker than before.
static bool behind=false;
static bool follow=false; // webShadowContactSun, off: corner shading keeps to the shade, the sun ray to the gap the map leaves
static bool soft=false; // webShadowSmoothEdge, off: soft edge of constant width instead of the map's steps
static bool plain=false; // this frame's map was made on the processor, without people: the ray keeps their shadow, as with webShadowContactSun off
static Cells cells;
extern "C" unsigned swg_grade_source();
static Policy control;
struct Objects {
 GLuint plane=0,copy=0,tile=0,program=0,solidTex=0;
 GLint params=-1,depthUnit=-1,tileUnit=-1,solidUnit=-1,doneUnit=-1,behindAt=-1;
 int w=0,h=0,solidW=0,solidH=0;unsigned long long copied=0;unsigned tileWidth=Policy::Size;
 bool proven=false,consumed=false,solid=false;
};
static Objects obj;
// A test may change webShadowSmoothEdge between two frames: the program made with the other value is kept beside.
// The same for webShadowContactSun. One program for each pair of values, made at the first use; made: the pair in use.
static GLuint variants[4]={};static int made=-1;
static void release(){
 if(!g.lost && g.handle){
  if(obj.copy)glDeleteFramebuffers(1,&obj.copy);
  if(obj.plane)glDeleteTextures(1,&obj.plane);
  if(obj.tile)glDeleteTextures(1,&obj.tile);
  if(obj.solidTex)glDeleteTextures(1,&obj.solidTex);
  for(GLuint p:variants)if(p)glDeleteProgram(p); // obj.program is one of them
 }
 obj=Objects{};for(GLuint&p:variants)p=0;made=-1;
 control.begin();
}
namespace Card {static void release();static void newFrame();}
static void remove(){Card::release();release();control=Policy{};}
static void begin(){control.begin();obj.consumed=obj.solid=false;cells=Cells{};Card::newFrame();}
static void perspective(GlMatrix4x4 const&m){
 if(control.enabled)control.perspective(m.matrix[0][0],m.matrix[1][1],m.matrix[2][2],m.matrix[2][3],m.matrix[3][2]);
}
static void key(Light const&l){
 if(control.enabled && !g.target && g.viewportW==g.width && g.viewportH==g.height){
  Vector const&k=l.getObjectFrameK_w();
  control.key(l.getSpecularIntensity(),-k.x,-k.y,-k.z,g.view.matrix);
 }
}
static float percent(char const*key,int fallback,int high){
 int n=ConfigFile::getKeyInt("NextGen/PostProcessing",key,fallback);
 return float(n<0?0:n>high?high:n)/100.f;
}
static void configure(){
 control=Policy{};behind=follow=soft=false;
 control.enabled=ConfigFile::getKeyBool("NextGen/PostProcessing","sceneGrade",false)&&
                 ConfigFile::getKeyBool("NextGen/PostProcessing","sceneContact",false);
#ifdef SWG_GRADE_PROVIDER
 // AO, the sun ray and the caster tile share one translated pixel program.
 // Its admission is independent of the scene grade and primary depth copy.
 if(control.enabled)control.enabled=hasContactKernel();
#endif
 if(control.enabled){
  behind=ConfigFile::getKeyBool("NextGen/PostProcessing","sceneContactBehind",false);
  // Only with people in the card's map (04 and 06): without them a person would lose the ray's shadow and get none back.
  soft=ConfigFile::getKeyBool("NextGen/PostProcessing","webShadowSmoothEdge",false)&&
       ConfigFile::getKeyBool("NextGen/PostProcessing","webShadowCard",false);
  if(ConfigFile::getKeyBool("NextGen/PostProcessing","webShadowCard",false))SwgLive::at("webShadowSmoothEdge",soft);
  follow=ConfigFile::getKeyBool("NextGen/PostProcessing","webShadowContactSun",false)&&
         ConfigFile::getKeyBool("NextGen/PostProcessing","webShadowCard",false)&&
         ConfigFile::getKeyBool("NextGen/PostProcessing","webShadowBodies",false);
  SwgLive::at("webShadowContactSun",follow); // a test sets it together with webShadowCard and webShadowBodies
  control.adaptive=ConfigFile::getKeyBool("NextGen/PostProcessing","sceneAdaptiveCasterRange",false);
  control.intensity=percent("sceneContactPercent",80,150);
  control.rayScale=percent("sceneSunShadowPercent",0,65);
  control.tileScale=percent("sceneCasterShadowPercent",0,60);
  SwgLive::at("sceneCasterShadowPercent",control.tileScale); // 0..0.6; at 0 no map is made
  SwgLive::at("sceneContactPercent",control.intensity); // 0..1.5; at 0 the program skips the corner shading
  SwgLive::at("sceneSunShadowPercent",control.rayScale); // 0..0.65; at 0 it skips the short sun ray
 }
}
static GLint state(GLenum key){GLint v=0;glGetIntegerv(key,&v);return v;}
static bool primary(){
 return g.handle && !g.lost && !g.target && !g.lock && !g.frameError &&
     g.width>0 && g.height>0 && g.w==g.width && g.h==g.height;
}
static void bindPoint(GLuint id){
 glBindTexture(GL_TEXTURE_2D,id);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
}
// Mutates texture binding only on the current unit, never engine sampler state.
static bool reuse=false; // R5-EFFECTS-15, with mixedSoftParticles: a copy nothing has drawn depth over since is still right
static bool copyPrimary(){
 GlState::first();
 GLuint const world=Primary::id();   // 0: the canvas; else the multisampled surface
 if(!primary()||GLuint(state(GL_READ_FRAMEBUFFER_BINDING))!=world||GLuint(state(GL_DRAW_FRAMEBUFFER_BINDING))!=world)return false;
 if(obj.copy && (obj.w!=g.width || obj.h!=g.height))return false;
 if(reuse&&obj.copy&&obj.proven&&obj.copied==depthChanges)return true;
 if(!obj.copy){
  if(!world&&(state(GL_DEPTH_BITS)!=24||state(GL_STENCIL_BITS)!=8||state(GL_SAMPLES)!=0))return false;
  GLint old=state(GL_TEXTURE_BINDING_2D);
  glGenTextures(1,&obj.plane);
  glDrain("contact depth allocation (earlier)");
  glGenFramebuffers(1,&obj.copy);
  if(!obj.plane||!obj.copy){release();return false;}
  bindPoint(obj.plane);
  glTexStorage2D(GL_TEXTURE_2D,1,GL_DEPTH24_STENCIL8,g.width,g.height);
  glBindTexture(GL_TEXTURE_2D,old);
  glBindFramebuffer(GL_FRAMEBUFFER,obj.copy);
  glFramebufferTexture2D(GL_FRAMEBUFFER,GL_DEPTH_STENCIL_ATTACHMENT,GL_TEXTURE_2D,obj.plane,0);
  GLenum none=GL_NONE;
  glDrawBuffers(1,&none);glReadBuffer(GL_NONE);
  bool ok=glCheckFramebufferStatus(GL_FRAMEBUFFER)==GL_FRAMEBUFFER_COMPLETE;
  glBindFramebuffer(GL_FRAMEBUFFER,world);
  if(!glCheckAlways("contact depth allocation")||!ok){release();return false;}
  obj.w=g.width;obj.h=g.height;
 }
 const GLboolean scissor=glIsEnabled(GL_SCISSOR_TEST);
 if(scissor)glDisable(GL_SCISSOR_TEST);
 glBindFramebuffer(GL_DRAW_FRAMEBUFFER,obj.copy);
 // From the multisampled surface this keeps one sample's depth per pixel. Same format and size on both sides.
 glBlitFramebuffer(0,0,obj.w,obj.h,0,0,obj.w,obj.h,GL_DEPTH_BUFFER_BIT,GL_NEAREST);
 glBindFramebuffer(GL_DRAW_FRAMEBUFFER,world);
 if(scissor)glEnable(GL_SCISSOR_TEST);
 obj.proven=glCheck("contact depth copy");obj.copied=depthChanges;
 return obj.proven;
}
static bool readable(){
 return primary() && ((obj.proven && obj.w==g.width && obj.h==g.height) || copyPrimary());
}
static bool publish(float const *data,unsigned size){
 if(!obj.tile||g.target||GLuint(state(GL_DRAW_FRAMEBUFFER_BINDING))!=Primary::id())return false;
 // Engine uploads are tightly packed. Reject an unexpected PBO or row layout.
 if(state(GL_PIXEL_UNPACK_BUFFER_BINDING)||state(GL_UNPACK_ROW_LENGTH)||
    state(GL_UNPACK_SKIP_ROWS)||state(GL_UNPACK_SKIP_PIXELS))return false;
 GLint prev=state(GL_TEXTURE_BINDING_2D);
 // Allocate a new immutable store only when the actual native tier changes.
 // A failed resize loses this frame's contribution. The scene will try a
 // smaller map next frame. Never bind the previous map as the new frame.
 bool const change=size!=obj.tileWidth;
 if(!glCheck("caster entry"))return false;
 GLuint current=obj.tile;
 if(change){
  if(size>unsigned(state(GL_MAX_TEXTURE_SIZE))||GLuint(prev)==obj.tile)return false;
  current=0;glGenTextures(1,&current);
  if(current){bindPoint(current);glTexStorage2D(GL_TEXTURE_2D,1,GL_R32F,size,size);}
 }else glBindTexture(GL_TEXTURE_2D,current);
 // PERF-03: a new R32F store is always checked; the per-frame upload into the proven store only in strict mode.
 bool const sync=change||g.strictGL;
 GLenum error=sync?glGetError():GL_NO_ERROR;
 if(current&&error==GL_NO_ERROR){
  glTexSubImage2D(GL_TEXTURE_2D,0,0,0,size,size,GL_RED,GL_FLOAT,data);
  error=sync?glGetError():GL_NO_ERROR;
 }
 glBindTexture(GL_TEXTURE_2D,GLuint(prev));
 bool const restored=glCheck("caster restore");
 if(!current||error!=GL_NO_ERROR||!restored){
  if(change&&current)glDeleteTextures(1,&current);
  if(error!=GL_NO_ERROR&&error!=GL_OUT_OF_MEMORY)return fail("caster R32F","invalid allocation or upload");
  if(error==GL_OUT_OF_MEMORY)std::fprintf(stderr,"SWG WebGL shadow allocation failed at %u\n",size);
  return false;
 }
 if(change){
  glDeleteTextures(1,&obj.tile);obj.tile=current;obj.tileWidth=size;
 }
 return true;
}
static bool stage(GLuint parent,GLenum kind,char const*text){
 GLuint s=glCreateShader(kind);if(!s)return false;
 glShaderSource(s,1,&text,nullptr);glCompileShader(s);
 GLint ok=0;glGetShaderiv(s,GL_COMPILE_STATUS,&ok);
 if(ok)glAttachShader(parent,s);
 glDeleteShader(s);return ok!=0;
}
static bool pipeline(){
 int const want=(soft?1:0)|(follow&&!plain?2:0);
 if(obj.program&&made==want)return true;
 GLuint const known=variants[want];
 GLuint program=known?known:glCreateProgram();if(!program)return false;
 GLint ok=known?1:0;
 if(!known){
 std::string text(ps);
 if(want&2)text=followText(text);
 if(soft)text=smoothText(text);
 if(behind)text=behindText(text.c_str());
 if(stage(program,GL_VERTEX_SHADER,vs)&&stage(program,GL_FRAGMENT_SHADER,text.c_str())){
  glLinkProgram(program);glGetProgramiv(program,GL_LINK_STATUS,&ok);
 }
 }
 if(!ok){glDeleteProgram(program);return false;}
 obj.program=variants[want]=program;made=want;
 obj.solidUnit=glGetUniformLocation(program,"gSolid");
 obj.doneUnit=glGetUniformLocation(program,"gDone");
 obj.behindAt=glGetUniformLocation(program,"gBehind");
 obj.params=glGetUniformLocation(program,"swgParams[0]");
 obj.depthUnit=glGetUniformLocation(program,"gSceneDepth");
 obj.tileUnit=glGetUniformLocation(program,"gCasterDepth");
 if(obj.params<0||obj.depthUnit<0||obj.tileUnit<0){release();return false;}
 if(obj.tile)return true; // only the program changed
 GLint old=state(GL_TEXTURE_BINDING_2D);
 glDrain("contact program (earlier)");
 glGenTextures(1,&obj.tile);
 if(!obj.tile){release();return false;}
 bindPoint(obj.tile);glTexStorage2D(GL_TEXTURE_2D,1,GL_R32F,Policy::Size,Policy::Size);
 glBindTexture(GL_TEXTURE_2D,old);
 if(!glCheckAlways("contact program")){release();return false;}
 return true;
}
#include "CasterCard.inc"
static bool available(){return readable() && pipeline();}
static void phase(Tag tag){
 if(!behind||!control.enabled||g.target||!g.scene||obj.consumed)return;
 bool const opens=tag==TAG3(E,N,V);
 if(!opens&&tag!=TAG(A,L,P,H))return;
 if(cells.solidDone(opens)&&primary()&&control.active()&&state(GL_READ_FRAMEBUFFER_BINDING)==0){
  GLint const old=state(GL_TEXTURE_BINDING_2D);
  if(obj.solidTex&&(obj.solidW!=g.width||obj.solidH!=g.height)){glDeleteTextures(1,&obj.solidTex);obj.solidTex=0;}
  bool const fresh=!obj.solidTex;
  if(fresh){
   glDrain("contact solid copy (earlier)");
   glGenTextures(1,&obj.solidTex);bindPoint(obj.solidTex);
   glTexStorage2D(GL_TEXTURE_2D,1,GL_RGB8,g.width,g.height);obj.solidW=g.width;obj.solidH=g.height;
  }else glBindTexture(GL_TEXTURE_2D,obj.solidTex);
  glCopyTexSubImage2D(GL_TEXTURE_2D,0,0,0,0,0,g.width,g.height);
  glBindTexture(GL_TEXTURE_2D,GLuint(old));
  obj.solid=fresh?glCheckAlways("contact solid copy"):glCheck("contact solid copy");
 }
}
static void afterGrade(){
 if(!g.scene||obj.consumed||!control.active())return;
 plain=control.published&&!Card::st.current;
 float params[36];
 if(!control.constants(params,g.width,g.height) || !copyPrimary() || !pipeline())return;
 const GLenum modes[]={GL_BLEND,GL_DEPTH_TEST,GL_STENCIL_TEST,GL_SCISSOR_TEST,GL_CULL_FACE};
 GLboolean toggleBefore[5],channels[4],z=GL_FALSE;
 for(unsigned i=0;i<5;i++)toggleBefore[i]=glIsEnabled(modes[i]);
 glGetBooleanv(GL_COLOR_WRITEMASK,channels);
 glGetBooleanv(GL_DEPTH_WRITEMASK,&z);
 GLint vp[4];glGetIntegerv(GL_VIEWPORT,vp);
 const GLint prog=state(GL_CURRENT_PROGRAM),vao=state(GL_VERTEX_ARRAY_BINDING),active=state(GL_ACTIVE_TEXTURE);
 const GLint src=state(GL_BLEND_SRC_RGB),dst=state(GL_BLEND_DST_RGB);
 const GLint asrc=state(GL_BLEND_SRC_ALPHA),adst=state(GL_BLEND_DST_ALPHA);
 const GLint eq=state(GL_BLEND_EQUATION_RGB),aeq=state(GL_BLEND_EQUATION_ALPHA);
 GLuint const done=behind&&obj.solid&&obj.solidW==g.width&&obj.solidH==g.height?swg_grade_source():0;
 GLint samplers[4],maps[4];int const units=done?4:2;
 GLuint const use[4]={obj.plane,Card::st.current?Card::st.map:obj.tile,obj.solidTex,done};
 for(int i=0;i<units;i++){
  glActiveTexture(GL_TEXTURE0+i);samplers[i]=state(GL_SAMPLER_BINDING);maps[i]=state(GL_TEXTURE_BINDING_2D);
 }
 glActiveTexture(active);
 if(!glCheck("contact state snapshot"))return;
 for(unsigned i=0;i<5;i++)toggle(modes[i],i==0);
 glBlendFunc(GL_ZERO,GL_SRC_COLOR);
 glBlendEquation(GL_FUNC_ADD);
 glColorMask(GL_TRUE,GL_TRUE,GL_TRUE,GL_FALSE);glDepthMask(GL_FALSE);
 glViewport(0,0,g.width,g.height);
 glBindVertexArray(0);glUseProgram(obj.program);
 glUniform4fv(obj.params,9,params);glUniform1i(obj.depthUnit,0);glUniform1i(obj.tileUnit,1);
 if(obj.behindAt>=0){glUniform1i(obj.solidUnit,2);glUniform1i(obj.doneUnit,3);glUniform1f(obj.behindAt,done?1.f:0.f);}
 for(int i=0;i<units;i++){
  glActiveTexture(GL_TEXTURE0+i);glBindSampler(i,0);
  glBindTexture(GL_TEXTURE_2D,use[i]);
 }
 // This is a multiplicative receiver, never repeat it even on failure.
 obj.consumed=true;
 bool const bound=glCheck("contact bind");
 if(bound)glDrawArrays(GL_TRIANGLES,0,3);
 for(int i=0;i<units;i++){
  glActiveTexture(GL_TEXTURE0+i);glBindTexture(GL_TEXTURE_2D,maps[i]);glBindSampler(i,samplers[i]);
 }
 glActiveTexture(active);glUseProgram(prog);glBindVertexArray(vao);
 glViewport(vp[0],vp[1],vp[2],vp[3]);glDepthMask(z);
 glColorMask(channels[0],channels[1],channels[2],channels[3]);
 glBlendFuncSeparate(src,dst,asrc,adst);glBlendEquationSeparate(eq,aeq);
 for(unsigned i=0;i<5;i++)toggle(modes[i],toggleBefore[i]);
 bool const ok=glCheck("contact draw and restore");

}
}}
extern "C" bool swg_contact_readable(){return Web::Contact::readable();}
extern "C" unsigned swg_contact_depth(){return Web::g.scene && Web::Contact::copyPrimary()?Web::Contact::obj.plane:0;}
extern "C" void swg_contact_after_grade(){Web::Contact::afterGrade();}
extern "C" bool swg_contact_option(int index,int value,bool apply){
 using namespace Web::Contact;
 if(index==14)return control.enabled && (apply ? (value>=0&&value<=4) : readable());
 if(index<5||index>7||!control.enabled)return false;
 return apply?control.edit(index,value):available();
}
extern "C" bool DrawDirectionalShadowV1(AkShadow::CardCaster const*casters,unsigned count,float const*rows,unsigned size){
 using namespace Web::Contact;
 bool ready=control.enabled && control.tileScale>0.f && control.proj[0]>0.f && Web::g.scene &&
     !obj.consumed && !Web::g.target && available();
 // Policy::submit checks the size, the rows and the strength exactly as for an uploaded map.
 bool const ok=control.submit(ready,rows,rows,size*size,count,
     [&](float const*,unsigned side){return Card::draw(casters,count,side);});
 Card::st.current=ok;
 return ok;
}
extern "C" char const*DirectionalShadowRefusalV1(){return Web::Contact::Card::reason();}
extern "C" void DirectionalShadowWeightV1(float w){
 Web::Contact::control.weight=w>=0.f&&w<=1.f?w:1.f;
}
extern "C" bool SubmitDirectionalShadowV1(float const*depth,float const*rows,unsigned count,unsigned triangles){
 using namespace Web::Contact;
 bool ready=control.enabled && control.tileScale>0.f && control.proj[0]>0.f && Web::g.scene &&
     !obj.consumed && !Web::g.target && available();
 return control.submit(ready,depth,rows,count,triangles,publish);
}

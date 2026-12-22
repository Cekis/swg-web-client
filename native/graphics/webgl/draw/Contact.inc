// For the WebGL2 primary canvas only. No CPU readback, stale tile or feedback.
// Invoke after the grade provider has successfully drawn and restored its state.
#include "sharedFoundation/ConfigFile.h"
#include "ContactPolicy.h"
#ifdef SWG_GRADE_PROVIDER
#include "ContactIdentity.h"
#endif
namespace Web { namespace Contact {
#include "ContactShader.inc"
using SwgDepth::Policy;
static Policy control;
struct Objects {
 GLuint plane=0,copy=0,tile=0,program=0;
 GLint params=-1,depthUnit=-1,tileUnit=-1;
 int w=0,h=0;unsigned tileWidth=Policy::Size;
 bool proven=false,consumed=false;
};
static Objects obj;
static void release(){
 if(!g.lost && g.handle){
  if(obj.copy)glDeleteFramebuffers(1,&obj.copy);
  if(obj.plane)glDeleteTextures(1,&obj.plane);
  if(obj.tile)glDeleteTextures(1,&obj.tile);
  if(obj.program)glDeleteProgram(obj.program);
 }
 obj=Objects{};
 control.begin();
}
static void remove(){release();control=Policy{};}
static void begin(){control.begin();obj.consumed=false;}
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
 control=Policy{};
 control.enabled=ConfigFile::getKeyBool("NextGen/PostProcessing","sceneGrade",false)&&
                 ConfigFile::getKeyBool("NextGen/PostProcessing","sceneContact",false);
#ifdef SWG_GRADE_PROVIDER
 // AO, the sun ray and the caster tile share one translated pixel program.
 // Its admission is independent of the scene grade and primary depth copy.
 if(control.enabled)control.enabled=hasContactKernel();
#endif
 if(control.enabled){
  control.adaptive=ConfigFile::getKeyBool("NextGen/PostProcessing","sceneAdaptiveCasterRange",false);
  control.intensity=percent("sceneContactPercent",80,150);
  control.rayScale=percent("sceneSunShadowPercent",0,65);
  control.tileScale=percent("sceneCasterShadowPercent",0,60);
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
static bool copyPrimary(){
 if(!primary()||state(GL_READ_FRAMEBUFFER_BINDING)!=0||state(GL_DRAW_FRAMEBUFFER_BINDING)!=0)return false;
 if(obj.copy && (obj.w!=g.width || obj.h!=g.height))return false;
 if(!obj.copy){
  if(state(GL_DEPTH_BITS)!=24||state(GL_STENCIL_BITS)!=8||state(GL_SAMPLES)!=0)return false;
  GLint old=state(GL_TEXTURE_BINDING_2D);
  glGenTextures(1,&obj.plane);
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
  glBindFramebuffer(GL_FRAMEBUFFER,0);
  if(!glCheck("contact depth allocation")||!ok){release();return false;}
  obj.w=g.width;obj.h=g.height;
 }
 const GLboolean scissor=glIsEnabled(GL_SCISSOR_TEST);
 if(scissor)glDisable(GL_SCISSOR_TEST);
 glBindFramebuffer(GL_DRAW_FRAMEBUFFER,obj.copy);
 glBlitFramebuffer(0,0,obj.w,obj.h,0,0,obj.w,obj.h,GL_DEPTH_BUFFER_BIT,GL_NEAREST);
 glBindFramebuffer(GL_DRAW_FRAMEBUFFER,0);
 if(scissor)glEnable(GL_SCISSOR_TEST);
 obj.proven=glCheck("contact depth copy");
 return obj.proven;
}
static bool readable(){
 return primary() && ((obj.proven && obj.w==g.width && obj.h==g.height) || copyPrimary());
}
static bool publish(float const *data,unsigned size){
 if(!obj.tile||g.target||state(GL_DRAW_FRAMEBUFFER_BINDING)!=0)return false;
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
 GLenum error=glGetError();
 if(current&&error==GL_NO_ERROR){
  glTexSubImage2D(GL_TEXTURE_2D,0,0,0,size,size,GL_RED,GL_FLOAT,data);
  error=glGetError();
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
 if(obj.program)return true;
 GLuint program=glCreateProgram();if(!program)return false;
 GLint ok=0;
 if(stage(program,GL_VERTEX_SHADER,vs)&&stage(program,GL_FRAGMENT_SHADER,ps)){
  glLinkProgram(program);glGetProgramiv(program,GL_LINK_STATUS,&ok);
 }
 if(!ok){glDeleteProgram(program);return false;}
 obj.program=program;
 obj.params=glGetUniformLocation(program,"swgParams[0]");
 obj.depthUnit=glGetUniformLocation(program,"gSceneDepth");
 obj.tileUnit=glGetUniformLocation(program,"gCasterDepth");
 if(obj.params<0||obj.depthUnit<0||obj.tileUnit<0){release();return false;}
 GLint old=state(GL_TEXTURE_BINDING_2D);
 glGenTextures(1,&obj.tile);
 if(!obj.tile){release();return false;}
 bindPoint(obj.tile);glTexStorage2D(GL_TEXTURE_2D,1,GL_R32F,Policy::Size,Policy::Size);
 glBindTexture(GL_TEXTURE_2D,old);
 if(!glCheck("contact program")){release();return false;}
 return true;
}
static bool available(){return readable() && pipeline();}
static void afterGrade(){
 if(!g.scene||obj.consumed||!control.active())return;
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
 GLint samplers[2],maps[2];
 for(int i=0;i<2;i++){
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
 for(int i=0;i<2;i++){
  glActiveTexture(GL_TEXTURE0+i);glBindSampler(i,0);
  glBindTexture(GL_TEXTURE_2D,i?obj.tile:obj.plane);
 }
 // This is a multiplicative receiver, never repeat it even on failure.
 obj.consumed=true;
 bool const bound=glCheck("contact bind");
 if(bound)glDrawArrays(GL_TRIANGLES,0,3);
 for(int i=0;i<2;i++){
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
extern "C" bool SubmitDirectionalShadowV1(float const*depth,float const*rows,unsigned count,unsigned triangles){
 using namespace Web::Contact;
 bool ready=control.enabled && control.tileScale>0.f && control.proj[0]>0.f && Web::g.scene &&
     !obj.consumed && !Web::g.target && available();
 return control.submit(ready,depth,rows,count,triangles,publish);
}

static GLuint shader(GLenum,const char*);
// Included inside Web::River. External depth hook declared at file scope.
// The returned texture belongs to Contact; never delete it, or reuse it next frame.
namespace Depth {
#include "RiverDepthShader.inc"
struct Program {
 GLuint id=0;
 GLint vc=-1,hp=-1,vp=-1,color=-1,normal=-1,scene=-1,bed=-1,cube=-1,weather=-1;
 bool attempted=false;
};
struct State {
 Program variants[2];
 bool wanted=false,allowCube=false,air=false;
 float horizon[4]={};
 GLuint pointSampler=0,cubeSampler=0;
 Tex const *approved=nullptr;
 GLuint candidate=0;
 GLuint plane=0;
 float nearZ=0.f,farZ=0.f;
};
static State d;
static void begin(){d.plane=0;d.horizon[3]=0.f;}
static void atmosphere(bool on,float density,unsigned rgb){
 if(d.air && on && !g.target && g.viewportW==g.width && g.viewportH==g.height && density>0.f){
  d.horizon[0]=float((rgb>>16)&255)/255.f;
  d.horizon[1]=float((rgb>>8)&255)/255.f;
  d.horizon[2]=float(rgb&255)/255.f;
  d.horizon[3]=density;
 }
}
static void release(bool lost){
 if(!lost){
  for(auto &v:d.variants)if(v.id)glDeleteProgram(v.id);
  if(d.pointSampler)glDeleteSamplers(1,&d.pointSampler);
  if(d.cubeSampler)glDeleteSamplers(1,&d.cubeSampler);
 }
 d=State{};
}
// Texture class becomes complete in Textures.inc, before the global callback.
template<class T>static void global(Tag tag,T const*t,char const*name){
 if(tag!=TAG(E,N,V,M))return;
 d.approved=nullptr;d.candidate=0;
 if(!t||!t->valid||!t->id||!name||!*name||t->type!=GL_TEXTURE_CUBE_MAP||
    t->render||t->w<1||t->w!=t->h||_stricmp(name,"texture/defaultcubemap.dds")==0)return;
 d.approved=t;d.candidate=t->id;
}
static GLuint environment(){
 if(d.allowCube && d.candidate)
  for(auto const&e:g.globals)
   if(e.tag==TAG(E,N,V,M)&&e.tex==d.approved)return d.candidate;
 return 0;
}
static void capture(){
 d.plane=0;
 if(!d.wanted)return;
 const auto &m=g.projection.matrix;
 float const q=m[2][2],offset=m[2][3];
 if(!(m[3][2]==1.f && q>1.f && offset<0.f && m[0][0]>0.f && m[1][1]>0.f))return;
 d.nearZ=-offset/q;d.farZ=-offset/(q-1.f);
 if(!(d.nearZ>0.f&&d.farZ>d.nearZ&&std::isfinite(d.farZ)))return;
 d.plane=::swg_contact_depth();
}
static GLuint filter(GLuint &sampler,GLint mode){
 if(sampler)return sampler;
 glDrain("river depth sampler (earlier)");
 glGenSamplers(1,&sampler);
 if(!sampler)return 0;
 glSamplerParameteri(sampler,GL_TEXTURE_MIN_FILTER,mode);
 glSamplerParameteri(sampler,GL_TEXTURE_MAG_FILTER,mode);
 glSamplerParameteri(sampler,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
 glSamplerParameteri(sampler,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
 glSamplerParameteri(sampler,GL_TEXTURE_WRAP_R,GL_CLAMP_TO_EDGE);
 if(!glCheckAlways("river depth sampler")){
  glDeleteSamplers(1,&sampler);sampler=0;
 }
 return sampler;
}
static Program* variant(bool cube){
 Program& v=d.variants[cube?1:0];
 if(v.attempted)return v.id?&v:nullptr;
 v.attempted=true;
 GLuint vs=shader(GL_VERTEX_SHADER,vertex);
 GLuint fs=shader(GL_FRAGMENT_SHADER,cube?envFragment:fragment);
 GLuint p=(vs&&fs)?glCreateProgram():0;
 if(p){glAttachShader(p,vs);glAttachShader(p,fs);glLinkProgram(p);}
 if(vs)glDeleteShader(vs);
 if(fs)glDeleteShader(fs);
 GLint ok=0;
 if(p)glGetProgramiv(p,GL_LINK_STATUS,&ok);
 if(!ok){if(p)glDeleteProgram(p);return nullptr;}
 v.vc=glGetUniformLocation(p,"vc[0]");v.hp=glGetUniformLocation(p,"halfPixel");
 v.vp=glGetUniformLocation(p,"viewport");v.color=glGetUniformLocation(p,"waterColor");
 v.normal=glGetUniformLocation(p,"waterNormal");v.scene=glGetUniformLocation(p,"scene");
 v.bed=glGetUniformLocation(p,"opaqueDepth");v.cube=cube?glGetUniformLocation(p,"riverCube"):-1;
 v.weather=cube?glGetUniformLocation(p,"riverWeather"):-1;
 if((cube&&v.weather<0)||v.vc<0||v.hp<0||v.vp<0||v.color<0||v.normal<0||v.scene<0||v.bed<0||(cube&&v.cube<0)){
  glDeleteProgram(p);return nullptr;
 }
 v.id=p;return &v;
}
struct Pass {
 GLint tex4=0,sampler4=0,tex5=0,sampler5=0;
 GLboolean z=GL_FALSE;
 bool active=false,env=false;
 void undo(){
  if(!active)return;
  glDepthMask(z);
  if(env){
   glActiveTexture(GL_TEXTURE5);glBindTexture(GL_TEXTURE_CUBE_MAP,GLuint(tex5));
   glBindSampler(5,GLuint(sampler5));
  }
  glActiveTexture(GL_TEXTURE4);glBindTexture(GL_TEXTURE_2D,GLuint(tex4));glBindSampler(4,GLuint(sampler4));
  glActiveTexture(GL_TEXTURE3);glBindSampler(3,0);
  active=false;env=false;
 }
 bool bind(){
  if(!d.plane||!filter(d.pointSampler,GL_NEAREST))return false;
  GLuint cube=environment();
  Program* p=nullptr;
  if(cube&&filter(d.cubeSampler,GL_LINEAR))p=variant(true);
  if(!p){cube=0;p=variant(false);}
  if(!p)return false;
  active=true;env=cube!=0;
  glGetBooleanv(GL_DEPTH_WRITEMASK,&z);
  glBindSampler(3,d.pointSampler);
  glActiveTexture(GL_TEXTURE4);glGetIntegerv(GL_TEXTURE_BINDING_2D,&tex4);
  glGetIntegerv(GL_SAMPLER_BINDING,&sampler4);
  glBindTexture(GL_TEXTURE_2D,d.plane);glBindSampler(4,d.pointSampler);
  if(env){
   glActiveTexture(GL_TEXTURE5);glGetIntegerv(GL_TEXTURE_BINDING_CUBE_MAP,&tex5);
   glGetIntegerv(GL_SAMPLER_BINDING,&sampler5);
   glBindTexture(GL_TEXTURE_CUBE_MAP,cube);glBindSampler(5,d.cubeSampler);
  }
  glActiveTexture(GL_TEXTURE3);glUseProgram(p->id);
  glUniform4fv(p->vc,57,&g.vs[0][0]);
  glUniform2f(p->hp,1.f/g.w,-1.f/g.h);
  glUniform4f(p->vp,1.f/g.w,1.f/g.h,d.nearZ,d.farZ);
  glUniform1i(p->color,0);glUniform1i(p->normal,1);glUniform1i(p->scene,3);
  glUniform1i(p->bed,4);
  if(env){
   glUniform1i(p->cube,5);
   if(d.horizon[3]>0.f)glUniform4fv(p->weather,1,d.horizon);
   else glUniform4f(p->weather,0,0,0,0);
  }
  glDepthMask(GL_TRUE);glDisable(GL_BLEND);
  if(!glCheck("river depth bind")){undo();return false;}
  return true;
 }
};
}

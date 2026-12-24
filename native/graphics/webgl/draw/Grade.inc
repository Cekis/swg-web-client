// Restricted to native DrawSceneGradeV2's resolved SDR draw with the supplied
// exact SM3 pair, true native map arguments and current world depth only.
#if defined(SWG_GRADE_PROVIDER) && defined(SWG_GRADE_PINNED_QA)
#error "Select a single authenticated profile"
#endif
#if defined(SWG_GRADE_PROVIDER) || defined(SWG_GRADE_PINNED_QA)
#include "sharedFoundation/ConfigFile.h"
#if defined(SWG_GRADE_PROVIDER)
extern "C" int swg_native_grade_profile(float *values,int count);
#else
#include "sharedFile/OsFile.h"
extern "C" int swg_archive_count();
#endif
#if defined(SWG_CONTACT)
extern "C" unsigned swg_contact_depth();
#endif
namespace Web { namespace Grade {
#include "GradeShader.inc"
char const * const section="NextGen/PostProcessing";
struct Control {char const *key; int initial,low,high;};
static const Control controls[12]={
 {"sceneCasPercent",45,0,100},{"sceneExposureHundredths",0,-200,200},
 {"sceneToePercent",8,0,54},{"sceneSaturationPercent",108,0,200},
 {"sceneContrastPercent",106,50,160},{"sceneContactPercent",80,0,150},
 {"sceneSunShadowPercent",0,0,65},{"sceneCasterShadowPercent",0,0,60},
 {"sceneAerialPercent",0,0,150},{"sceneSkyResponsePercent",0,0,100},
 {"sceneBouncePercent",0,0,150},{"sceneLutPercent",0,0,100}
};
struct Resources {
 GLuint program=0,vao=0,source=0,linearClamp=0,pointWrap=0;
 unsigned mask=0;
 int pair=0,w=0,h=0;
 GLenum format=0;
 bool tested=false,admitted=false;
 int failedPair=0,failedW=0,failedH=0;
 GLuint seen=0; // the finished world this frame, as the colour step reads it
};
static Resources r;
#if defined(SWG_GRADE_PINNED_QA)
bool catalog(){
 struct Row{char const *name; int n;};
 static const Row expected[]={
#include "GradeCatalog.inc"
 };
 if(swg_archive_count()!=static_cast<int>(sizeof(expected)/sizeof(*expected)))return false;
 for(auto const&item:expected)if(OsFile::getFileSize(item.name)!=item.n)return false;
 return true;
}
#endif
int profile(float *v){
 if(!ConfigFile::getKeyBool(section,"sceneGrade",false))return 0;
#if defined(SWG_GRADE_PROVIDER)
 int const pair=swg_native_grade_profile(v,12);
 if(pair!=1&&pair!=2)return 0;
#else
 if(!r.tested){r.admitted=catalog();r.tested=true;}
 if(!r.admitted)return 0;
 // Exact, no-override 754-file QA fixture only.
 int const pair=1;
 int const expected[]={27,-4,8,104,100,80,0,0,0,0,0,0};
 if(ConfigFile::getKeyBool(section,"sceneContact",false)||ConfigFile::getKeyBool(section,"sceneBlueNoise",false))return 0;
 for(unsigned i=0;i<12;i++){
  int value=ConfigFile::getKeyInt(section,controls[i].key,controls[i].initial);
  if(value!=expected[i])return 0;
  v[i]=static_cast<float>(value)/100.f;
 }
#endif
 // Native overrides multiply by 0.01f. Defaults divide by 100.f.
 for(unsigned i=0;i<12;i++)if(!(v[i]>=controls[i].low/100.f&&v[i]<=controls[i].high/100.f))return 0;
 return pair;
}
// Direct3d9.cpp beginScene, projection, setFog, and setLights. Values
// preserved across disabled fog and second orthographic HUD projection.
struct Atmosphere{
 float proj[4]={},air[16]={},score=0,profileValues[12]={};
 bool enabled=false;
};
static Atmosphere sky;
void begin(){
 sky.score=sky.proj[0]=sky.air[7]=sky.air[11]=sky.air[15]=0;
 sky.enabled=false;
#if defined(SWG_CONTACT) && defined(SWG_GRADE_PROVIDER)
 float *v=sky.profileValues;
 sky.enabled=profile(v)==1 && (v[8]>0||v[9]>0||v[10]>0);
#endif
}
void perspective(GlMatrix4x4 const&m){
 float const q=m.matrix[2][2],offset=m.matrix[2][3],x=m.matrix[0][0],y=m.matrix[1][1];
 if(sky.enabled&&m.matrix[3][2]==1.f&&q>1.f&&offset<0.f&&x>0.f&&y>0.f){
  sky.proj[0]=-offset/q;sky.proj[1]=-offset/(q-1.f);sky.proj[2]=1.f/x;sky.proj[3]=1.f/y;
 }
}
void fog(bool on,float density,PackedArgb const&color){
 if(sky.enabled&&on&&density>0.f&&g.viewportW==g.width&&g.viewportH==g.height){
  unsigned int const argb=color.getArgb();
  for(int k=0;k<3;k++)sky.air[12+k]=((argb>>(16-k*8))&255)/255.f;
  sky.air[15]=density;
 }
}
void key(Light const&l){
 if(!sky.enabled||!(sky.proj[0]>0.f)||g.viewportW!=g.width||g.viewportH!=g.height)return;
 float const score=l.getSpecularIntensity();
 if(!(score>sky.score))return;
 auto const k=l.getObjectFrameK_w();
 if(!(k.y<0.f))return;
 auto const&v=g.view.matrix;
 for(int j=0;j<4;j++)sky.air[j]=sky.proj[j];
 for(int j=0;j<3;j++){
  sky.air[4+j]=v[j][1];
  sky.air[8+j]=v[j][0]*(-k.x)+v[j][1]*(-k.y)+v[j][2]*(-k.z);
 }
 sky.air[7]=sky.profileValues[8];sky.air[11]=sky.profileValues[10];
 sky.score=score;
}
struct Maps {
 GLuint lut=0,noise=0,depth=0;
 float weight=0;
 unsigned bits()const{return (lut?1u:0u)|(noise?2u:0u)|(depth?4u:0u);}
};
struct MapBindings {
 unsigned bits;
 GLint id[3]={},old[3]={};
 explicit MapBindings(unsigned b):bits(b){
  for(int i=0;i<3;i++)if(b&(1u<<i)){
   glActiveTexture(GL_TEXTURE3+i);
   glGetIntegerv(i?GL_TEXTURE_BINDING_2D:GL_TEXTURE_BINDING_3D,&id[i]);
   glGetIntegerv(GL_SAMPLER_BINDING,&old[i]);
  }
  glActiveTexture(GL_TEXTURE0);
 }
 ~MapBindings(){
  for(int i=0;i<3;i++)if(bits&(1u<<i)){
   glActiveTexture(GL_TEXTURE3+i);
   glBindTexture(i?GL_TEXTURE_2D:GL_TEXTURE_3D,id[i]);glBindSampler(3+i,old[i]);
  }
  glActiveTexture(GL_TEXTURE0);
 }
};
struct Saved {
 GLint active,program,tex,sampler,vao,rect[4];
 GLboolean z,stencil,scissor,blend,cull,writeZ,color[4];
 Saved(){
  glGetIntegerv(GL_ACTIVE_TEXTURE,&active);
  glActiveTexture(GL_TEXTURE0);
  glGetIntegerv(GL_TEXTURE_BINDING_2D,&tex);
  glGetIntegerv(GL_SAMPLER_BINDING,&sampler);
  glGetIntegerv(GL_CURRENT_PROGRAM,&program);
  glGetIntegerv(GL_VERTEX_ARRAY_BINDING,&vao);
  glGetIntegerv(GL_VIEWPORT,rect);
  z=glIsEnabled(GL_DEPTH_TEST);stencil=glIsEnabled(GL_STENCIL_TEST);scissor=glIsEnabled(GL_SCISSOR_TEST);
  blend=glIsEnabled(GL_BLEND);cull=glIsEnabled(GL_CULL_FACE);
  glGetBooleanv(GL_DEPTH_WRITEMASK,&writeZ);
  glGetBooleanv(GL_COLOR_WRITEMASK,color);
 }
 ~Saved(){
  glViewport(rect[0],rect[1],rect[2],rect[3]);
  glDepthMask(writeZ);glColorMask(color[0],color[1],color[2],color[3]);
  toggle(GL_DEPTH_TEST,z);toggle(GL_STENCIL_TEST,stencil);toggle(GL_SCISSOR_TEST,scissor);
  toggle(GL_BLEND,blend);toggle(GL_CULL_FACE,cull);
  glBindVertexArray(vao);glUseProgram(program);glBindSampler(0,sampler);
  glBindTexture(GL_TEXTURE_2D,tex);glActiveTexture(active);
 }
};
void release(){
 if(r.program)glDeleteProgram(r.program);
 if(r.vao)glDeleteVertexArrays(1,&r.vao);
 if(r.source)glDeleteTextures(1,&r.source);
 if(r.linearClamp)glDeleteSamplers(1,&r.linearClamp);
 if(r.pointWrap)glDeleteSamplers(1,&r.pointWrap);
 r.linearClamp=r.pointWrap=r.mask=0;
 r.program=r.vao=r.source=r.seen=0;r.w=r.h=r.pair=r.format=0;
}
GLuint compile(GLenum stage,char const *src){
 GLuint id=glCreateShader(stage);
 if(id){
  glShaderSource(id,1,&src,nullptr);glCompileShader(id);
  GLint ok=0;glGetShaderiv(id,GL_COMPILE_STATUS,&ok);
  if(ok)return id;
  glDeleteShader(id);
 }
 return 0;
}
// Do not turn a failed, optional grade into a permanent Present veto.
// An error already on entry or in state restoration is still a renderer fault.
bool fallback(char const *reason,GLenum error=GL_NO_ERROR){
 std::fprintf(stderr,"SWG WebGL optional grade fallback %s gl=0x%x\n",reason,unsigned(error));
 return false;
}
bool stageCheckAlways(char const *reason){
 GLenum const first=glGetError();
 if(first==GL_NO_ERROR)return true;
 for(int i=0;i<8 && glGetError()!=GL_NO_ERROR;++i){}
 return fallback(reason,first);
}
// PERF-03: per-frame stage checks only in strict mode (see Common.h glCheck).
bool stageCheck(char const *reason){return !g.strictGL||stageCheckAlways(reason);}
bool sampler(GLuint&name,GLenum mode,GLenum filter){
 if(name)return true;
 glGenSamplers(1,&name);
 if(!name)return false;
 glSamplerParameteri(name,GL_TEXTURE_MIN_FILTER,filter);
 glSamplerParameteri(name,GL_TEXTURE_MAG_FILTER,filter);
 glSamplerParameteri(name,GL_TEXTURE_WRAP_S,mode);
 glSamplerParameteri(name,GL_TEXTURE_WRAP_T,mode);
 glSamplerParameteri(name,GL_TEXTURE_WRAP_R,mode);
 return true;
}
bool prepare(int pair,int w,int h,GLenum format,unsigned mask){
 if(mask>=(pair==1?8u:4u))return false;
 if(r.program&&(r.pair!=pair||r.mask!=mask))release();
 if(!r.program){
  GLuint v=compile(GL_VERTEX_SHADER,Fullscreen),f=compile(GL_FRAGMENT_SHADER,pair==1?Reference[mask]:Published[mask]);
  GLint ok=0;
  if(v&&f&&(r.program=glCreateProgram())){
   glAttachShader(r.program,v);glAttachShader(r.program,f);
   glLinkProgram(r.program);glGetProgramiv(r.program,GL_LINK_STATUS,&ok);
  }
  if(v)glDeleteShader(v);
  if(f)glDeleteShader(f);
  if(!ok){release();return fallback("compile or link");}
  glGenVertexArrays(1,&r.vao);
  if(!r.vao){release();return fallback("VAO");}
  if((mask&1)&&!sampler(r.linearClamp,GL_CLAMP_TO_EDGE,GL_LINEAR))return fallback("lut sampler");
  if((mask&2)&&!sampler(r.pointWrap,GL_REPEAT,GL_NEAREST))return fallback("noise sampler");
  r.mask=mask;r.pair=pair;
 }
 if(!r.source||w!=r.w||h!=r.h||format!=r.format){
  if(r.source)glDeleteTextures(1,&r.source);
  r.source=0;
  glGenTextures(1,&r.source);
  if(!r.source){release();return fallback("scene copy");}
  glBindTexture(GL_TEXTURE_2D,r.source);glTexStorage2D(GL_TEXTURE_2D,1,format,w,h);
  glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
  glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
  glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
  if(!stageCheckAlways("grade storage")){release();return false;}
  r.w=w;r.h=h;r.format=format;
 }else glBindTexture(GL_TEXTURE_2D,r.source);
 return true;
}
bool run(int pair,float const *v,Maps&maps){
 const int w=g.width,h=g.height;
 if(!g.handle||g.lost||!g.scene||g.target||w<=0||h<=0)return false;
 GLint draw=-1,read=-1,alpha=-1,buffer=0;
 glGetIntegerv(GL_DRAW_FRAMEBUFFER_BINDING,&draw);glGetIntegerv(GL_READ_FRAMEBUFFER_BINDING,&read);
 GLint const primary=GLint(Primary::id());
 // Our own multisampled surface is always RGB8 (Multisample.inc); asking would stop the game.
 if(primary){alpha=0;buffer=GL_COLOR_ATTACHMENT0;}
 else{glGetIntegerv(GL_ALPHA_BITS,&alpha);glGetIntegerv(GL_READ_BUFFER,&buffer);}
 if(draw!=primary||read!=primary||(alpha!=0&&alpha!=8)||buffer!=(primary?GL_COLOR_ATTACHMENT0:GL_BACK))return false;
#if defined(SWG_CONTACT)
 if(pair==1&&sky.enabled&&sky.air[0]>0&&sky.air[1]>sky.air[0]&&
    (sky.air[7]>0||sky.air[11]>0||(v[9]>0&&sky.score>0))){
  maps.depth=swg_contact_depth();
  if(g.frameError)return false;
 }
#endif
 Saved save;
 MapBindings bindings(maps.bits());
 // Settle errors inside this pass before Saved restores the world state.
 struct Trial {
  int pair,w,h;
  bool complete;
  ~Trial(){
   if(!complete){
    stageCheck("grade aborted");
    release();
    r.failedPair=pair;r.failedW=w;r.failedH=h;
   }
  }
 } trial={pair,w,h,false};
 if(!stageCheck("grade capture")||!prepare(pair,w,h,alpha?GL_RGBA8:GL_RGB8,maps.bits()))return false;
 glBindSampler(0,0);
 // Read the WebGL default buffer's implicit resolve only. No CPU readback,
 // no FBO rebinding or state changes to the depth or stencil attachments.
 Primary::copyColor(r.source,w,h);
 if(!stageCheck("grade copy"))return false;
 glUseProgram(r.program);glBindVertexArray(r.vao);
 glViewport(0,0,w,h);
 glDisable(GL_DEPTH_TEST);glDisable(GL_STENCIL_TEST);glDisable(GL_SCISSOR_TEST);
 glDisable(GL_BLEND);glDisable(GL_CULL_FACE);glDepthMask(GL_FALSE);glColorMask(1,1,1,1);
 const float dx=1.f/w,dy=1.f/h;
 auto loc=[](char const *key){return glGetUniformLocation(r.program,key);};
 glUniform1i(loc("color0"),0);glUniform4f(loc("c52"),dx,dy,1,0);
 glUniform4f(loc("c8"),dx,dy,float(w),float(h));
 if(maps.lut){
  glActiveTexture(GL_TEXTURE3);glBindTexture(GL_TEXTURE_3D,maps.lut);glBindSampler(3,r.linearClamp);
  glUniform1i(loc("lut3"),3);
 }
 if(maps.noise){
  glActiveTexture(GL_TEXTURE4);glBindTexture(GL_TEXTURE_2D,maps.noise);glBindSampler(4,r.pointWrap);
  glUniform1i(loc("noise4"),4);
 }
 if(pair==1){
  float const off[16]={};
  float const *air=maps.depth?sky.air:off;
  if(maps.depth){
   glActiveTexture(GL_TEXTURE5);glBindTexture(GL_TEXTURE_2D,maps.depth);glBindSampler(5,0);
   glUniform1i(loc("depth5"),5);
  }
  glUniform4fv(loc("c13"),1,air);glUniform4fv(loc("c14"),1,air+4);
  glUniform4fv(loc("c15"),1,air+8);glUniform4fv(loc("c16"),1,air+12);
 }
 glUniform4f(loc("c9"),v[1],v[4],v[3],maps.weight);
 glUniform4f(loc("c10"),v[9],0,0,.85f);
 glUniform4f(loc("c11"),v[0],v[0]>0?1:0,1,-1);
 glUniform4f(loc("c12"),v[2],1,maps.noise?1.f:0.f,g.time);
 if(!stageCheck("grade bind"))return false;
 glDrawArrays(GL_TRIANGLE_STRIP,0,4);
 r.seen=r.source;
 return (trial.complete=stageCheck("grade draw"));
}
bool resolve(Texture const *source,Texture const *lut,Texture const *noise,float strength){
 float v[12]={};int const pair=profile(v);
 if(!pair)return false;
 Maps maps;
 // Native D3D9 validates the data type and dimensions before admitting either map.
 if(lut&&strength>0.f){
  auto *tex=texture(*lut);
  if(tex&&tex->valid&&tex->type==GL_TEXTURE_3D&&tex->w==32&&tex->h==32&&tex->d==32){
   maps.lut=tex->id;maps.weight=maps.lut?strength:0.f;
  }
 }
 if(noise){
  auto *tex=texture(*noise);
  if(tex&&tex->valid&&tex->type==GL_TEXTURE_2D&&tex->w==128&&tex->h==128)maps.noise=tex->id;
 }
 bool const supported=!source&&(!lut||(strength>=0.f&&strength<=1.f));
 bool ok=false;
 if(supported&&g.handle&&!g.lost&&g.scene&&!g.target&&g.width>0&&g.height>0&&!g.frameError&&
    !(r.failedPair==pair&&r.failedW==g.width&&r.failedH==g.height)&&glCheck("grade entry")){
  if(pair!=r.failedPair||r.failedW!=g.width||r.failedH!=g.height)r.failedPair=0;
  ok=run(pair,v,maps);
  if(!glCheck("grade restore"))ok=false;
 }
#ifdef SWG_CONTACT
 if(ok)swg_contact_after_grade();
#endif
 return ok;
}
} // Grade
static void gradeDrop(bool lost){
 if(!lost)Grade::release();
 Grade::r=Grade::Resources{};Grade::sky=Grade::Atmosphere{};
}
} // Web
// The finished world as the colour step read it (nearest, same size as the canvas).
extern "C" unsigned swg_grade_source(){return Web::Grade::r.seen;}
extern "C" bool DrawSceneGradeV2(Texture const *s,Texture const *l,Texture const *n,float strength){
 return Web::Grade::resolve(s,l,n,strength);
}
extern "C" bool DrawSceneGradeV1(Texture const *s){
 return DrawSceneGradeV2(s,nullptr,nullptr,0.f);
}
#else
namespace Web { static void gradeDrop(bool){} }
#endif

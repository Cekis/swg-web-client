#if !defined(__wasm64__)
#error This target requires wasm64.
#endif
static_assert(sizeof(void*)==8, "64-bit client required");
#include "SwgProgram.h"
#include "Translator.h"
#include <stdio.h>
#include <stdarg.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>

#include "CloudProgram.h"
#include "extra.inc"
#ifdef SWG_NATIVE_TERRAIN
#include "terrain44.inc"
#endif
namespace {
struct Program {
 GLuint id;
 GLint v,p,raster,fog,alpha,opacity,sampler[16];
 int vsCount,psCount;
 Program *next;
 unsigned mode,role;
 // PERF-04: the uniform values this program already holds (GL keeps them per program).
 bool sent;
 float vHeld[68*4],pHeld[32*4],rasterHeld[4],fogHeld[4],opacityHeld;int alphaHeld[2];
};
// Send only the span of registers that changed. Compared as bytes, so -0 and NaN payloads are changes too.
void uploadChanged(GLint at,float*held,float const*now,int count,bool all){
 int a=0,b=count;
 if(!all){
  while(a<b&&!memcmp(held+4*a,now+4*a,16))++a;
  while(b>a&&!memcmp(held+4*(b-1),now+4*(b-1),16))--b;
 }
 if(a==b)return;
 memcpy(held+4*a,now+4*a,size_t(b-a)*16);
 glUniform4fv(at+a,b-a,now+4*a); // element locations of one array are consecutive in Emscripten
}
Program *head=nullptr;
char error[1024]={};
int width=0,height=0;
unsigned samplerCubes=0,samplerVolumes=0;
float point=-1.f,target=1,opacity=1,fog[4]={};
int alpha=0,ref=0;
bool fail(const char *fmt,...){
 va_list args;va_start(args,fmt);vsnprintf(error,sizeof error,fmt,args);va_end(args);
 return false;
}
GLuint compile(GLenum stage,SwgGLSL& text){
 GLuint h=glCreateShader(stage);
 if(!h){fail("glCreateShader failed");return 0;}
 GLint n=GLint(text.used);const char* code=text.bytes;
 glShaderSource(h,1,&code,&n);glCompileShader(h);
 GLint ok=0;glGetShaderiv(h,GL_COMPILE_STATUS,&ok);
 if(!ok){glGetShaderInfoLog(h,sizeof(error),nullptr,error);glDeleteShader(h);return 0;}
 return h;
}
int active(GLuint id,const char* base,int count){
 char name[32];while(count){snprintf(name,sizeof(name),"%s[%d]",base,count-1);if(glGetUniformLocation(id,name)>=0)return count;--count;}
 return 0;
}
}
extern "C" const char* swg_program_error(){return error;}
extern "C" void swg_program_viewport(int w,int h){width=w;height=h;}
// uRaster.w sign selects semantics. Magnitude is the GL point footprint in pixels.
extern "C" void swg_program_point(int sprite,float size){
 point=(sprite?1.f:-1.f)*(isfinite(size)&&size>0.f?size:1.f);
}
extern "C" void swg_program_target(int offscreen){target=offscreen?-1.f:1.f;}
extern "C" void swg_program_sampler_cubes(unsigned mask){samplerCubes=mask;}
extern "C" void swg_program_sampler_volumes(unsigned mask){samplerVolumes=mask;}
extern "C" void swg_program_tests(int enabled,unsigned argb,int cmp,unsigned test){
 for(int i=0;i<3;i++)fog[i]=float(argb>>(16-8*i)&255)/255.f;
 fog[3]=enabled?1.f:0.f;alpha=cmp;ref=test>255?-1:int(test);
}
extern "C" void swg_program_opacity(float a){opacity=a;}
static GLuint swgLinkInternal(const char* vn,const void* v,size_t nv,const char* pn,const void* p,size_t np,const NativeMaterial::Case* enhanced,unsigned mode,bool
#ifdef SWG_NATIVE_TERRAIN
 ,const NativeTerrain::Pair* terrain=nullptr,const TerrainOptions44* options=nullptr
#endif
 ,int cloud=0
){
 error[0]=0;
 SwgGLSL vs,ps;ps.cubes=samplerCubes;ps.volumes=samplerVolumes;
 if((ps.cubes&ps.volumes)||((ps.cubes|ps.volumes)>>16)){fail("invalid sampler dimensions");return 0;}
 if(!(cloud?CEdge::vertex(cloud==2,vs,(const unsigned char*)v,nv):swg_convert_vs(vs,(const unsigned char*)v,nv))){fail("VS %.180s: %s",vn?vn:"?",vs.error);return 0;}
 if(!(cloud?CEdge::pixel(cloud==2,ps,(const unsigned char*)p,np):swg_convert_ps(ps,(const unsigned char*)p,np))){fail("PS %.180s: %s",pn?pn:"?",ps.error);return 0;}
#ifdef SWG_NATIVE_TERRAIN
 if(terrain&&(!options||enhanced||!NativeTerrain::convert(vs,ps,*terrain,*options))){
   fail("terrain signature unavailable");return 0;
 }
#endif
 if(enhanced&&!NativeMaterial::convert(ps,*enhanced,mode)){fail("material signature unavailable");return 0;}
 for(int i=0;i<16;i++){
  if(ps.samplers[i]&&(((ps.volumes>>i&1)&&ps.samplers[i]!=4)||((ps.cubes>>i&1)&&ps.samplers[i]!=3))){
   fail("sampler dimension mismatch at s%d",i);return 0;
  }
 }
 if(ps.reads&~vs.writes){fail("missing VS outputs: %x",ps.reads&~vs.writes);return 0;}
 GLuint vsh=compile(GL_VERTEX_SHADER,vs);if(!vsh)return 0;
 GLuint psh=compile(GL_FRAGMENT_SHADER,ps);if(!psh){glDeleteShader(vsh);return 0;}
 GLuint id=glCreateProgram();
 if(id){glAttachShader(id,vsh);glAttachShader(id,psh);glLinkProgram(id);glDetachShader(id,vsh);glDetachShader(id,psh);}
 glDeleteShader(vsh);glDeleteShader(psh);
 if(!id){fail("glCreateProgram failed");return 0;}
 GLint ok=0;glGetProgramiv(id,GL_LINK_STATUS,&ok);
 if(!ok){glGetProgramInfoLog(id,sizeof(error),nullptr,error);glDeleteProgram(id);return 0;}
 Program *r=(Program*)calloc(1,sizeof(Program));
 if(!r){glDeleteProgram(id);fail("out of memory");return 0;}
 r->mode=mode;if(enhanced){auto flags=NativeMaterial::policy(*enhanced,mode);r->role=flags.canopy?2u:flags.leaf?1u:0u;}
 r->id=id;r->next=head;head=r;
 r->v=glGetUniformLocation(id,"vc[0]");r->p=glGetUniformLocation(id,"pc[0]");
 r->vsCount=r->v<0?0:active(id,"vc",68);r->psCount=r->p<0?0:active(id,"pc",32);
 r->raster=glGetUniformLocation(id,"uRaster");r->fog=glGetUniformLocation(id,"uFog");r->alpha=glGetUniformLocation(id,"uAlpha");r->opacity=glGetUniformLocation(id,"uOpacity");
 for(int i=0;i<16;i++){char name[8];snprintf(name,sizeof(name),"s%d",i);r->sampler[i]=ps.samplers[i]?glGetUniformLocation(id,name):-1;}
 return id;
}
// PERF-04: every glUseProgram of the renderer comes through here, so an unchanged program is not sent again and
// GL_CURRENT_PROGRAM needs no query. Unknown after install, context loss and deletion of the current program.
#ifdef SWG_GL_STATE_VERIFY
extern "C" bool swg_program_resend;bool swg_program_resend=false;
#endif
static GLuint currentProgram=0;static bool currentKnown=false;
extern "C" void swg_program_use(GLuint id){
 if(currentKnown&&currentProgram==id)return;
 currentProgram=id;currentKnown=true;glUseProgram(id);
}
extern "C" void swg_program_deleted(GLuint id){if(currentProgram==id)currentKnown=false;}
extern "C" bool swg_program_current(GLuint*id){*id=currentProgram;return currentKnown;}
extern "C" void swg_program_unknown(){currentKnown=false;currentProgram=0;}
extern "C" bool swg_program_bind(GLuint id,const float *v,int vc,const float *p,int pc){
 error[0]=0;
 Program*r=head;while(r&&r->id!=id)r=r->next;
 if(!r)return fail("unknown or released program");
 if(width<=0||height<=0||!(opacity>=0.f&&opacity<=1.f)||ref<0||alpha<0||alpha>8)return fail("bad viewport or draw tests");
 if((!v&&r->vsCount)||(!p&&r->psCount)||vc<r->vsCount||pc<r->psCount)return fail("short VS/PS constants: need %d/%d got %d/%d",r->vsCount,r->psCount,vc,pc);
 swg_program_use(id);
#ifdef SWG_GL_STATE_VERIFY
 if(swg_program_resend)r->sent=false;
#endif
 bool const all=!r->sent;r->sent=true;
 if(r->vsCount)uploadChanged(r->v,r->vHeld,v,r->vsCount,all);
 if(r->psCount)uploadChanged(r->p,r->pHeld,p,r->psCount,all);
 float const raster[4]={1.f/width,-1.f/height,target,point};int const tests[2]={alpha,ref};
 if(all||memcmp(raster,r->rasterHeld,sizeof raster)){memcpy(r->rasterHeld,raster,sizeof raster);glUniform4fv(r->raster,1,raster);}
 if(all||memcmp(fog,r->fogHeld,sizeof fog)){memcpy(r->fogHeld,fog,sizeof fog);glUniform4fv(r->fog,1,fog);}
 if(all||memcmp(tests,r->alphaHeld,sizeof tests)){memcpy(r->alphaHeld,tests,sizeof tests);glUniform2i(r->alpha,alpha,ref);}
 if(all||memcmp(&opacity,&r->opacityHeld,sizeof opacity)){r->opacityHeld=opacity;glUniform1f(r->opacity,opacity);}
 if(all)for(int i=0;i<16;i++)if(r->sampler[i]>=0)glUniform1i(r->sampler[i],i);
#ifdef SWG_GL_STATE_VERIFY
 static unsigned long binds=0,checks=0,bad=0;
 if(++binds%SWG_GL_STATE_VERIFY==0){
  auto same=[&](char const*what,GLint at,float const*want,int count,int parts){for(int i=0;i<count;i++){float f[4]={};glGetUniformfv(id,at+i,f);++checks;
   if(memcmp(f,want+4*i,parts*4)&&++bad<=40)fprintf(stderr,"SWG WebGL uniform mismatch %s[%d] program=%u gl=%g,%g,%g,%g want=%g,%g,%g,%g\n",what,i,id,f[0],f[1],f[2],f[3],want[4*i],want[4*i+1],want[4*i+2],want[4*i+3]);}};
  if(r->vsCount)same("vc",r->v,v,r->vsCount,4);
  if(r->psCount)same("pc",r->p,p,r->psCount,4);
  if(r->raster>=0)same("raster",r->raster,raster,1,4);
  if(r->fog>=0)same("fog",r->fog,fog,1,4);
  if(r->opacity>=0)same("opacity",r->opacity,&opacity,1,1);
  if(binds/SWG_GL_STATE_VERIFY%500==0)fprintf(stderr,"SWG WebGL uniform verify binds=%lu checks=%lu mismatches=%lu\n",binds,checks,bad);
 }
#endif
 return true;
}
extern "C" void swg_program_release(GLuint id){
 Program**p=&head;
 while(*p&&(*p)->id!=id)p=&(*p)->next;
 if(*p){Program*r=*p;*p=r->next;glDeleteProgram(id);swg_program_deleted(id);free(r);}
}
// Called only after the context is gone. Never send stale names to a new GL instance.
extern "C" void swg_program_forget_all(){
 while(head){Program*p=head;head=head->next;free(p);}
 width=0;height=0;point=-1.f;target=1.f;opacity=1.f;alpha=ref=0;samplerCubes=samplerVolumes=0;
 memset(fog,0,sizeof fog);error[0]=0;
}

extern "C" GLuint swg_cloud_link(char const*vn,const void*v,size_t nv,char const*pn,const void*p,size_t np,bool horizon){
 if(!CEdge::cloud(vn,v,nv,pn,p,np)||samplerCubes||samplerVolumes)return 0;
 return swgLinkInternal(vn,v,nv,pn,p,np,nullptr,0,false
#ifdef SWG_NATIVE_TERRAIN
 ,nullptr,nullptr
#endif
 ,horizon?2:1);
}
extern "C" GLuint swg_program_link(const char* vn,const void* v,size_t nv,const char* pn,const void* p,size_t np){
 return swgLinkInternal(vn,v,nv,pn,p,np,nullptr,0,false);
}
extern "C" GLuint swg_material_link(const char* vn,const void* v,size_t nv,const char* pn,const void* p,size_t np,unsigned mode,bool){
 using namespace NativeMaterial;
 const Case* mismatch=nullptr;
 const Case* pick=NativeMaterial::select(pn,p,np,mode,mismatch);
 if(pick){
  unsigned attempt=mode;
  do {
   GLuint result=swgLinkInternal(vn,v,nv,pn,p,np,pick,attempt,false);
   Policies p=policy(*pick,attempt);
   if(result){
    return result;
   }
   // Native retry order: remove projected lobe, then canopy. No new fallbacks.
   if(p.sheetLobe){attempt&=~512u;continue;}
   if(p.canopy){attempt&=~256u;continue;}
   break;
  }while(true);
 }
 return swg_program_link(vn,v,nv,pn,p,np);
}

extern "C" unsigned swg_leaf_role(GLuint id){
 for(Program *r=head;r;r=r->next)if(r->id==id)return r->role;
 return 0;
}

#ifdef SWG_NATIVE_TERRAIN
extern "C" GLuint swg_terrain_link(const char*vn,const void*v,size_t nv,const char*pn,const void*p,size_t np,const TerrainOptions44* options){
 if(!options||!options->enabled)return 0;
 const NativeTerrain::Pair* k=NativeTerrain::select(vn,v,nv,pn,p,np);
 GLuint result=k?swgLinkInternal(vn,v,nv,pn,p,np,nullptr,0,false,k,options):0;
 return result;
}
#endif

#ifdef SWG_NATIVE_COMPANIONS
extern "C" void swg_companion_link(const char*vn,const void*v,size_t nv,const char*pn,const void*p,size_t np,
                                 unsigned mode,unsigned flags,GLuint original,GLuint*ids,bool){
 using namespace NativeMaterial;
 Bundle b=lookup(pn,p,np,mode,flags);
 if(!b.c)return;
 bool auxiliary=(b.c==&lamp||b.c==&tree||!strcmp(b.c->name,"AK_WINDOW_EMISSIVE"));
 if(!auxiliary){
  Program *r=head;while(r&&r->id!=original)r=r->next;
  // An unsupported or untranslated regular program cannot admit a companion.
  if(!r||!(r->mode&7)||r->mode>=4096)return;
 }
 auto create=[&](unsigned code)->GLuint{
  GLuint const result=swgLinkInternal(vn,v,nv,pn,p,np,b.c,code,false);
  return result;
 };
 ids[0]=create(b.variant);
 if(!ids[0]&&(b.variant&Signed))ids[0]=create(b.variant&~Signed);
 if(ids[0]&&b.relief)ids[1]=create(b.relief);
 if(ids[1]&&b.ledge)ids[2]=create(b.ledge);
}
#endif

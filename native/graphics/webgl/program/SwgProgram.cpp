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

#include <string>
#ifdef SWG_INSTANCES_VERIFY
#include <time.h>
#endif
#include "CloudProgram.h"
#include "SkyNoise.h"
#include "extra.inc"
#ifdef SWG_NATIVE_TERRAIN
#include "terrain44.inc"
#endif
struct BendRecipe;struct BendVariant;
namespace {
struct Program {
 GLuint id;
 GLint v,p,raster,fog,alpha,opacity,sampler[16];
 int vsCount,psCount;
 Program *next;
 unsigned mode,role;
 GLint soft;float softHeld[4]; // R5-EFFECTS-15: -1 in every program but the second form of the particles
 GLint closeup;float closeupHeld[4]; // R5-CLOSEUP: -1 in programs without the layer
 int refs; // R5-MATS-10: passes that use it, plus one while the ahead list keeps it. 0 is one user, as before.
 // PERF-04: the uniform values this program already holds (GL keeps them per program).
 bool sent;
 BendRecipe*recipe;BendVariant*bent;GLint rigid;int rigidHeld; // Bend.inc; rigidHeld 0: not sent yet
 char*vText,*pText;GLuint instanced;bool instancedTried; // see swg_program_instanced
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
// The list holds every linked program (hundreds) and was walked for each draw. A slot answers only for its own id;
// everything else goes to the list. GL names are never reused by Emscripten.
Program *slots[1024]={};
bool quick=true;
Program *find(GLuint id){
 Program*&slot=slots[id&1023];
 if(quick&&slot&&slot->id==id)return slot;
 Program*r=head;while(r&&r->id!=id)r=r->next;
 if(r)slot=r;
 return r;
}
char error[1024]={};
int width=0,height=0;
unsigned samplerCubes=0,samplerVolumes=0;
float point=-1.f,target=1,opacity=1,fog[4]={},closeupNow[4]={},softNow[4]={};
int alpha=0,ref=0;
bool fail(const char *fmt,...){
 va_list args;va_start(args,fmt);vsnprintf(error,sizeof error,fmt,args);va_end(args);
 return false;
}
bool keepSources=false;
GLuint compile(GLenum stage,const char*code,size_t used){
 GLuint h=glCreateShader(stage);
 if(!h){fail("glCreateShader failed");return 0;}
 GLint n=GLint(used);
 glShaderSource(h,1,&code,&n);glCompileShader(h);
 GLint ok=0;glGetShaderiv(h,GL_COMPILE_STATUS,&ok);
 if(!ok){glGetShaderInfoLog(h,sizeof(error),nullptr,error);glDeleteShader(h);return 0;}
 return h;
}
GLuint compile(GLenum stage,SwgGLSL& text){return compile(stage,text.bytes,text.used);}
int active(GLuint id,const char* base,int count){
 char name[32];while(count){snprintf(name,sizeof(name),"%s[%d]",base,count-1);if(glGetUniformLocation(id,name)>=0)return count;--count;}
 return 0;
}
// Reads the uniform locations of a linked program. Not in the list of programs in use yet.
Program*makeProgram(GLuint id,unsigned mode,unsigned role,unsigned samplers){
 Program *r=(Program*)calloc(1,sizeof(Program));
 if(!r){glDeleteProgram(id);fail("out of memory");return nullptr;}
 r->mode=mode;r->role=role;r->id=id;
 r->v=glGetUniformLocation(id,"vc[0]");r->p=glGetUniformLocation(id,"pc[0]");
 r->vsCount=r->v<0?0:active(id,"vc",68);r->psCount=r->p<0?0:active(id,"pc",32);
 r->raster=glGetUniformLocation(id,"uRaster");r->fog=glGetUniformLocation(id,"uFog");r->alpha=glGetUniformLocation(id,"uAlpha");r->opacity=glGetUniformLocation(id,"uOpacity");
 r->closeup=samplers>>13&1?glGetUniformLocation(id,"uClose"):-1;
 r->soft=samplers>>14&1?glGetUniformLocation(id,"uSoft"):-1;
 for(int i=0;i<16;i++){char name[8];snprintf(name,sizeof(name),"s%d",i);r->sampler[i]=samplers>>i&1?glGetUniformLocation(id,name):-1;}
 return r;
}
}
extern "C" void swg_program_deleted(GLuint);
static void freeProgram(Program*,bool);
#include "LinkAhead.inc"
#include "rooms.inc"
#include "Bend.inc"
#include "particles.inc"
extern "C" const char* swg_program_error(){return error;}
extern "C" void swg_material_maps(unsigned on,unsigned share){NativeMaterial::materialMaps=on;NativeMaterial::materialShare=share>100?100:share;}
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
extern "C" void swg_program_quick(bool on){quick=on;}
// R5-GROUND-07: the next links are for a pass whose alpha test is off. Their pixel text loses the line of that test. It did
// nothing, but with a "discard" in the text a chip that draws in tiles must compute pixels which something nearer covers later.
#ifdef __EMSCRIPTEN__
#define SWG_SAID_KEEP __attribute__((used,visibility("default")))
#else
#define SWG_SAID_KEEP
#endif
static bool untested=false;static unsigned freed=0,kept=0; // texts without the line, and those where it was not found
extern "C" void swg_program_untested(bool on){untested=on;}
extern "C" SWG_SAID_KEEP unsigned swg_program_untested_count(int what){return what?kept:freed;}
// One line at 1, 2, 4, 8 ... texts, so that a tester can see in the console that the switch does something.
static void sayUntested(){unsigned const n=freed+kept;if(!(n&(n-1)))fprintf(stderr,"SWG untestedPrograms: %u programs without the test, line not found in %u\n",freed,kept);}
static void dropTest(SwgGLSL&ps){
 static char const from[]="if(cmp==1||(cmp==2&&a>=ref)",to[]="(cmp==7&&a<ref))discard;";
 char*const at=ps.bytes?strstr(ps.bytes,from):nullptr,*const end=at?strstr(at,to):nullptr;
 if(!end||memchr(at,'\n',size_t(end-at))||strstr(end+1,from)){++kept;sayUntested();return;}
 memset(at,' ',size_t(end-at)+sizeof to-1);++freed;sayUntested();
}
static GLuint swgLinkInternal(const char* vn,const void* v,size_t nv,const char* pn,const void* p,size_t np,const NativeMaterial::Case* enhanced,unsigned mode,bool
#ifdef SWG_NATIVE_TERRAIN
 ,const NativeTerrain::Pair* terrain=nullptr,const TerrainOptions44* options=nullptr
#endif
 ,int cloud=0
){
 error[0]=0;
 Ahead::Key key={v,nv,p,np,samplerCubes,samplerVolumes,mode,enhanced,nullptr,cloud,{},!enhanced&&!cloud&&Rooms::pair(vn,pn),Particles::asked,untested};
#ifdef SWG_NATIVE_TERRAIN
 key.terrain=terrain;
#endif
 if(Ahead::on){
#ifdef SWG_NATIVE_TERRAIN
  if(options){
   unsigned const o[10]={options->enabled,options->landscape,options->flight,options->relief,options->continuity,
     options->variance,options->ground,unsigned(options->repeat),unsigned(options->filter),options->af};
   memcpy(key.options,o,sizeof o);
  }
#endif
  if(Ahead::Entry*e=Ahead::find(key)){
   if(Ahead::starting){Ahead::startedMode=mode;return !e->failed;}
   if(e->program){++Ahead::block.used;return Ahead::use(*e);}
   if(!e->failed){
    Ahead::Timer const wait(Ahead::block.late,Ahead::block.lateMs);
    if(Ahead::finish(*e))return Ahead::use(*e);
    error[0]=0; // linked again the ordinary way below, which reports the error
   }
  }
 }
 SwgGLSL vs,ps;vs.place=key.room||(enhanced&&NativeMaterial::wantsPlace(*enhanced));vs.room=key.room;vs.frame=enhanced&&NativeMaterial::frameFor(*enhanced,mode);ps.cubes=samplerCubes;ps.volumes=samplerVolumes;
 if((ps.cubes&ps.volumes)||((ps.cubes|ps.volumes)>>16)){fail("invalid sampler dimensions");return 0;}
 if(!(cloud?CEdge::vertex(cloud==2,vs,(const unsigned char*)v,nv):swg_convert_vs(vs,(const unsigned char*)v,nv))){fail("VS %.180s: %s",vn?vn:"?",vs.error);return 0;}
 if(!(cloud?CEdge::pixel(cloud==2,ps,(const unsigned char*)p,np):swg_convert_ps(ps,(const unsigned char*)p,np))){fail("PS %.180s: %s",pn?pn:"?",ps.error);return 0;}
 if(SkyNoise::on&&!enhanced&&SkyNoise::gradientSky(pn,(const unsigned char*)p,np)&&!SkyNoise::apply(ps)){fail("sky noise: %s",ps.error);return 0;}
#ifdef SWG_NATIVE_TERRAIN
 if(terrain)key.room=false;
#endif
 if(key.room&&!Rooms::apply(ps)){fail("room relief: %s",pn?pn:"?");return 0;}
#ifdef SWG_NATIVE_TERRAIN
 if(terrain&&(!options||enhanced||!NativeTerrain::convert(vs,ps,*terrain,*options))){
   fail("terrain signature unavailable");return 0;
 }
#endif
 if(key.form&&!Particles::apply(vs,ps,key.form)){fail("no second form: %s",pn?pn:"?");return 0;}
 if(enhanced&&!NativeMaterial::convert(ps,*enhanced,mode)){fail("material signature unavailable");return 0;}
 for(int i=0;i<16;i++){
  if(ps.samplers[i]&&(((ps.volumes>>i&1)&&ps.samplers[i]!=4)||((ps.cubes>>i&1)&&ps.samplers[i]!=3))){
   fail("sampler dimension mismatch at s%d",i);return 0;
  }
 }
 if(untested)dropTest(ps);
 unsigned role=0;if(enhanced){auto flags=NativeMaterial::policy(*enhanced,mode);role=flags.canopy?2u:flags.leaf?1u:0u;}
 if(Ahead::on&&Ahead::starting){
  if(!Ahead::start(key,vs,ps,role))return 0;
  Ahead::startedMode=mode;++Ahead::block.started;return 1;
 }
 Ahead::Timer const timer(Ahead::block.missed,Ahead::block.missedMs);
 if(Ahead::on&&!Ahead::find(key))if(Ahead::Entry*e=Ahead::start(key,vs,ps,role)){
  if(Ahead::finish(*e))return Ahead::use(*e);
  error[0]=0;
 }
 GLuint vsh=compile(GL_VERTEX_SHADER,vs);if(!vsh)return 0;
 GLuint psh=compile(GL_FRAGMENT_SHADER,ps);if(!psh){glDeleteShader(vsh);return 0;}
 GLuint id=glCreateProgram();
 if(id){glAttachShader(id,vsh);glAttachShader(id,psh);glLinkProgram(id);glDetachShader(id,vsh);glDetachShader(id,psh);}
 glDeleteShader(vsh);glDeleteShader(psh);
 if(!id){fail("glCreateProgram failed");return 0;}
 GLint ok=0;glGetProgramiv(id,GL_LINK_STATUS,&ok);
 if(!ok){glGetProgramInfoLog(id,sizeof(error),nullptr,error);glDeleteProgram(id);return 0;}
 unsigned samplers=0;for(int i=0;i<16;i++)if(ps.samplers[i])samplers|=1u<<i;
 Program*r=makeProgram(id,mode,role,samplers);
 if(!r)return 0;
 Bend::remember(*r,key);
 r->next=head;head=r;
 if(keepSources&&!cloud){r->vText=strndup(vs.bytes,vs.used);r->pText=strndup(ps.bytes,ps.used);}
 return id;
}
extern "C" void swg_program_keep_sources(int on){keepSources=on!=0;}
// Same text, with only the registers that depend on the object's transform renamed, so the arithmetic is unchanged.
static int renameRegister(std::string&s,char const*from,std::string const&to){
 int n=0;size_t const len=strlen(from);
 for(size_t at=s.find(from);at!=std::string::npos;at=s.find(from,at+to.size()),++n)s.replace(at,len,to);
 return n;
}
static GLuint makeInstanced(Program const&r){
 std::string v=r.vText,p=r.pText;
 int const registers[SWG_INSTANCE_REGISTERS]={0,1,2,3,4,5,6,40,41};
 for(int k=0;k<SWG_INSTANCE_REGISTERS;k++){
  char from[8],to[48];snprintf(from,sizeof from,"vc[%d]",registers[k]);
  snprintf(to,sizeof to,"swgI[gl_InstanceID*%d+%d]",SWG_INSTANCE_REGISTERS,k);
  renameRegister(v,from,to);
 }
 bool const light=renameRegister(p,"pc[0]","swgLight")>0;
 char block[96];snprintf(block,sizeof block,"layout(std140) uniform SwgInstances{highp vec4 swgI[%d];};\n",SWG_INSTANCE_MAX*SWG_INSTANCE_REGISTERS);
 size_t const vAt=v.find('\n'),pAt=p.find('\n'),close=v.rfind('}');
 if(vAt==std::string::npos||pAt==std::string::npos||close==std::string::npos)return 0;
 if(light){
  char copy[64];snprintf(copy,sizeof copy," swgLight=swgI[gl_InstanceID*%d+8];\n",SWG_INSTANCE_REGISTERS);
  v.insert(close,copy);p.insert(pAt+1,"flat in highp vec4 swgLight;\n");
 }
 v.insert(vAt+1,std::string(block)+(light?"flat out highp vec4 swgLight;\n":""));
 GLuint const vsh=compile(GL_VERTEX_SHADER,v.data(),v.size());if(!vsh)return 0;
 GLuint const psh=compile(GL_FRAGMENT_SHADER,p.data(),p.size());if(!psh){glDeleteShader(vsh);return 0;}
 GLuint const id=glCreateProgram();
 if(id){glAttachShader(id,vsh);glAttachShader(id,psh);glLinkProgram(id);glDetachShader(id,vsh);glDetachShader(id,psh);}
 glDeleteShader(vsh);glDeleteShader(psh);
 if(!id)return 0;
 GLint ok=0;glGetProgramiv(id,GL_LINK_STATUS,&ok);
 GLuint const at=ok?glGetUniformBlockIndex(id,"SwgInstances"):GL_INVALID_INDEX;
 if(at==GL_INVALID_INDEX){if(!ok)glGetProgramInfoLog(id,sizeof(error),nullptr,error);glDeleteProgram(id);return 0;}
 glUniformBlockBinding(id,at,0);
 unsigned samplers=0;for(int i=0;i<16;i++)if(r.sampler[i]>=0)samplers|=1u<<i;
 Program*q=makeProgram(id,r.mode,r.role,samplers);
 if(!q)return 0;
 q->next=head;head=q;
 return id;
}
extern "C" GLuint swg_program_instanced(GLuint id){
 Program*r=head;while(r&&r->id!=id)r=r->next;
 if(!r||!r->vText||!r->pText)return 0;
 if(!r->instancedTried){
  r->instancedTried=true;error[0]=0;
#ifdef SWG_INSTANCES_VERIFY
  timespec from,to;clock_gettime(CLOCK_MONOTONIC,&from);
#endif
  r->instanced=makeInstanced(*r);
#ifdef SWG_INSTANCES_VERIFY
  static int links=0;static double total=0;
  clock_gettime(CLOCK_MONOTONIC,&to);double const ms=(to.tv_sec-from.tv_sec)*1e3+(to.tv_nsec-from.tv_nsec)/1e6;
  fprintf(stderr,"SWG WebGL instanced variant %d linked in %.1f ms, %.1f ms so far\n",++links,ms,total+=ms);
#endif
  if(!r->instanced)fprintf(stderr,"SWG WebGL: no instanced variant of program %u: %.300s\n",id,error);
 }
 return r->instanced;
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
 Program*r=Bend::pick&&Bend::pick->id==id?Bend::pick:find(id);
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
 if(r->closeup>=0&&(all||memcmp(closeupNow,r->closeupHeld,sizeof closeupNow))){memcpy(r->closeupHeld,closeupNow,sizeof closeupNow);glUniform4fv(r->closeup,1,closeupNow);}
 if(r->soft>=0&&(all||memcmp(softNow,r->softHeld,sizeof softNow))){memcpy(r->softHeld,softNow,sizeof softNow);glUniform4fv(r->soft,1,softNow);}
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
 if(slots[id&1023]==*p)slots[id&1023]=nullptr; // before it can leave the list
 if(*p&&(*p)->refs>1){
  Program*r=*p;
  if(--r->refs==1){*p=r->next;r->next=nullptr;} // only the ahead list is left: stays linked, out of the search list
  return;
 }
 if(*p){
  Program*r=*p;*p=r->next;glDeleteProgram(id);swg_program_deleted(id);
  if(r->instanced)swg_program_release(r->instanced);
  freeProgram(r,false);
 }
}
// Called only after the context is gone. Never send stale names to a new GL instance.
extern "C" void swg_program_forget_all(){
 Ahead::forget();
 while(head){Program*p=head;head=head->next;freeProgram(p,true);}
 memset(slots,0,sizeof slots);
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
extern "C" void swg_material_closeup(bool on){NativeMaterial::closeup=on;}
extern "C" void swg_program_closeup(float const*v){memcpy(closeupNow,v,sizeof closeupNow);}
extern "C" void swg_program_soft(float const*v){memcpy(softNow,v,sizeof softNow);}
extern "C" void swg_material_named_relief(bool on){NativeMaterial::namedRelief=on;}
extern "C" void swg_material_families_rest(bool on){NativeMaterial::restFamilies=on;}
extern "C" void swg_material_families(bool on){NativeMaterial::moreFamilies=on;}
extern "C" void swg_material_calm(bool on){NativeMaterial::calm=on?"#define AK_CALM_HIGHLIGHTS 1\n":"";}
extern "C" void swg_material_never_darker(bool on){NativeMaterial::never=on?"#define AK_NEVER_DARKER 1\n":"";}
extern "C" void swg_material_seamless(bool on){NativeMaterial::seamless=on?"#define AK_SEAMLESS 1\n":"";}
extern "C" void swg_material_steady(bool on){NativeMaterial::steady=on;}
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

// The second form of a particle program (particles.inc). 0 where the pair has none; also where the HD materials have a program of
// their own for this picture, which the first form then keeps.
extern "C" GLuint swg_particle_link(const char* vn,const void* v,size_t nv,const char* pn,const void* p,size_t np,unsigned mode,int kind){
 const NativeMaterial::Case* mismatch=nullptr;
 if(mode&&NativeMaterial::select(pn,p,np,mode,mismatch))return 0;
 Particles::asked=kind;
 GLuint const id=swgLinkInternal(vn,v,nv,pn,p,np,nullptr,0,false);
 Particles::asked=Particles::None;
 return id;
}

extern "C" unsigned swg_leaf_role(GLuint id){
 for(Program *r=head;r;r=r->next)if(r->id==id)return r->role;
 return 0;
}

#ifdef SWG_NATIVE_TERRAIN
// Number of a lit ground program, 0 for every other program.
extern "C" int swg_terrain_kind(const char*vn,const void*v,size_t nv,const char*pn,const void*p,size_t np){
 auto const*k=NativeTerrain::select(vn,v,nv,pn,p,np);return k&&k->spec?int(k->index):0;
}
extern "C" void swg_ground_never_darker(bool on){NativeTerrain::floorOn=on;}
bool swg_ground_texts(std::string&vs,std::string&ps,TerrainOptions44 const&options){
 SwgGLSL a,b;if(!NativeTerrain::ground(a,b,options))return false;
 vs=a.bytes;ps=b.bytes;return true;
}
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
  unsigned const regular=Ahead::starting?(original?Ahead::startedMode:0u):r?r->mode:0u;
  if(!(regular&7)||regular>=4096)return;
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

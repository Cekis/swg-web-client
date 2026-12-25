#include "sharedFile/TreeFile.h"
#include <map>
#include <string>
#include <pthread.h>
#include "clientGraphics/TextureList.h"
#include <algorithm>
#if defined(SWG_NATIVE_COMPANIONS) && !defined(SWG_NATIVE_MATERIALS)
#error SWG_NATIVE_COMPANIONS requires SWG_NATIVE_MATERIALS
#endif
#ifdef SWG_NATIVE_WORLD_AF
#include "sharedFoundation/ConfigFile.h"
#endif
#include "Translator.h"
#include "SamplerModes.h"
#ifdef SWG_NATIVE_TERRAIN
#include "sharedFoundation/ConfigFile.h"
#include <strings.h>
#include "terrain44.h"
extern "C" GLuint swg_terrain_link(const char*,const void*,size_t,const char*,const void*,size_t,const TerrainOptions44*);
#endif
#ifdef SWG_NATIVE_MATERIALS
#include "sharedFoundation/ConfigFile.h"
#include <strings.h>
extern "C" unsigned swg_leaf_role(GLuint);
extern "C" void swg_material_maps(unsigned,unsigned);
extern "C" void swg_material_closeup(bool);
extern "C" void swg_program_closeup(float const*);
extern "C" GLuint swg_material_link(const char*,const void*,size_t,const char*,const void*,size_t,unsigned,bool);
#endif
// Native Gl_api resource wrappers. Only Direct3d9_ShaderImplementationData
// needs ShaderImplementation's existing friendship to inspect its passes.
extern "C" void swg_program_sky_noise(int);
namespace Web {
static void translateAhead(); // Ahead.inc
// An include file of the vertex programs, read once and kept.
static bool vertexInclude(char const*name,char const**text,size_t*length){
 static pthread_mutex_t lock=PTHREAD_MUTEX_INITIALIZER;static std::map<std::string,std::string> files;
 pthread_mutex_lock(&lock);
 std::map<std::string,std::string>::iterator f=files.find(name);
 if(f==files.end()&&TreeFile::exists(name)){
  if(AbstractFile*const a=TreeFile::open(name,AbstractFile::PriorityData,true)){
   int const n=a->length();unsigned char*const p=a->readEntireFileAndClose();delete a;
   if(p){f=files.insert(std::make_pair(std::string(name),std::string(reinterpret_cast<char const*>(p),size_t(n)))).first;delete[]p;}
  }
 }
 bool const found=f!=files.end();
 if(found){*text=f->second.data();*length=f->second.size();}
 pthread_mutex_unlock(&lock);return found;
}
struct VS final:ShaderImplementationPassVertexShaderGraphicsData {
 bool decoded=false;unsigned writes=0;
 Tag tags[8]={};int count=0;
 explicit VS(ShaderImplementationPassVertexShader const&v){
  static bool const once=(swg_program_sky_noise(ConfigFile::getKeyBool("ClientTerrain","skyNoise",false)),true);(void)once;
  auto p=v.m_text;if(!p)return;
  static bool const text=ConfigFile::getKeyBool("ClientGraphics","vertexProgramText",!swg_vertex_prepared());
  static bool const begun=text&&(swg_vertex_source_use(vertexInclude),translateAhead(),true);(void)begun;
  // The parser runs once per distinct program. No GL context required.
  SwgGLSL stage;
  decoded=swg_convert_vs(stage,reinterpret_cast<unsigned char const*>(p),v.m_textLength);
  if(decoded)writes=stage.writes;
  while(*p){
   while(*p==' '||*p=='\t'||*p=='\r'||*p=='\n')p++;
   if(strncmp(p,"//",2)==0||strncmp(p,"#define",7)==0){
    if(*p=='#'){
     p+=7;while(*p==' '||*p=='\t')p++;
     if(!strncmp(p,"vTextureCoordinateSet",21)||!strncmp(p,"textureCoordinateSet",20)){
      p+=(*p=='v'?21:20);
      char k[5]={};int n=0;
      while(n<4&&*p&&*p>' ')k[n++]=*p++;
      if(n&&count<8)tags[count++]=ConvertStringToTag(k);
     }
    }
    while(*p&&*p!='\n')p++;
   }else break;
  }
 }
};
struct PS final:ShaderImplementationPassPixelShaderProgramGraphicsData {
#ifdef SWG_NATIVE_TERRAIN
 TerrainOptions44 terrain={};
#endif
 bool decoded=false;unsigned reads=0;
 unsigned char dimension[16]={};
 DWORD const*data=nullptr;size_t length=0;
#ifdef SWG_NATIVE_MATERIALS
 unsigned materialMode=0;
#ifdef SWG_NATIVE_COMPANIONS
 unsigned companionFlags=0;
#endif
#endif
 explicit PS(ShaderImplementationPassPixelShaderProgram const&p){
#ifdef SWG_NATIVE_TERRAIN
  static const char family[]="pixel_program/terrain_dot3_ps20_blend";
  const char *path=p.m_fileName.getString();
  if(path&&!strncasecmp(path,family,sizeof(family)-1)&&ConfigFile::getKeyBool("ClientTerrain","terrainHexBlend",false)){
    auto flag=[](char const*k){return ConfigFile::getKeyBool("ClientTerrain",k,false);};
    const char *materials="NextGen/Materials";
    terrain.enabled=true;terrain.landscape=flag("terrainLandscape");terrain.patterns=flag("terrainKeepPatterns");terrain.flight=flag("terrainFlightResponse");
    terrain.relief=flag("terrainReliefFilter");terrain.continuity=flag("terrainDetailContinuity");
    terrain.variance=flag("terrainPreserveVariance");
    terrain.ground=ConfigFile::getKeyBool(materials,"groundIrradiance",false);
    terrain.repeat=ConfigFile::getKeyInt("ClientTerrain","materialRepeat",1);
    if(ConfigFile::getKeyBool(materials,"groundFilter",false)){
      int shape=ConfigFile::getKeyInt(materials,"groundFilterMode",0);
      terrain.filter=(shape>=1&&shape<=4)?shape+1:1;
    }
    terrain.af=terrainWorldAF44(ConfigFile::getKeyInt("NextGen/Renderer","anisotropyLevel",1),g.anisotropy,g.maxAnisotropy);
  }
#endif
#ifdef SWG_NATIVE_MATERIALS
  // Same creation-time gates as Direct3d9_PixelShaderProgramData::selectSurface.
  // The WebGL2 highp route supports all three profiles, including ps_2_b.
  const char *section="NextGen/Materials";
  const unsigned materialMaps=(ConfigFile::getKeyBool(section,"materialMaps",false)||ConfigFile::getKeyBool(section,"materialTable",false)?1u:0u)|(ConfigFile::getKeyBool(section,"eyeMaps",false)?2u:0u);
  const int materialShare=ConfigFile::getKeyInt(section,"materialMapPercent",50);
  swg_material_maps(materialMaps,materialShare<0?0:unsigned(materialShare));
  if(ConfigFile::getKeyBool(section,"remasterBump",false)){
   const bool brdf=ConfigFile::getKeyBool(section,"remasterBrdf",false);
   const bool lit=brdf&&ConfigFile::getKeyBool(section,"remasterLighting",false);
   materialMode=lit?3u:brdf?2u:1u;
   if(lit&&ConfigFile::getKeyBool(section,"sceneRadiance",false)){
    materialMode|=4;
    if(ConfigFile::getKeyBool(section,"farProgramLighting",false))materialMode|=8;
    if(ConfigFile::getKeyBool(section,"farAnisotropicLighting",false))materialMode|=16;
    if(ConfigFile::getKeyBool(section,"leafTransmission",false))materialMode|=32;
    if(ConfigFile::getKeyBool(section,"leafContinuity",false))materialMode|=64;
    if(ConfigFile::getKeyBool(section,"surfaceResponse",false))materialMode|=128;
    if(ConfigFile::getKeyBool(section,"canopyLighting",false))materialMode|=256;
    if(ConfigFile::getKeyBool(section,"leafProjectedLobe",false))materialMode|=512;
    if(ConfigFile::getKeyBool(section,"mipRoughness",false))materialMode|=1024;
    if(ConfigFile::getKeyBool(section,"stockMaterialFeatures",false))materialMode|=2048;
   }
  }
#ifdef SWG_NATIVE_COMPANIONS
  if(ConfigFile::getKeyInt(section,"farTreeCoverage",0)==1)companionFlags|=1;
  if(materialMode){
   if(ConfigFile::getKeyBool(section,"lampEmissionShoulder",false))companionFlags|=2;
   if(materialMode&4){
    if(ConfigFile::getKeyBool(section,"masonryIrradiance",false))companionFlags|=4;
    if(ConfigFile::getKeyBool(section,"masonryFilter",false))companionFlags|=8;
    if(ConfigFile::getKeyBool(section,"masonryInteriors",false)&&ConfigFile::getKeyBool(section,"surfaceMaskFiltering",false))companionFlags|=16;
    if(ConfigFile::getKeyBool(section,"windowIrradiance",false))companionFlags|=32;
    if(ConfigFile::getKeyBool(section,"signedMasonrySky",false))companionFlags|=64;
    if(ConfigFile::getKeyBool(section,"masonryRelief",false))companionFlags|=128;
    if(ConfigFile::getKeyBool(section,"masonryLedgeGuard",false))companionFlags|=256;
   }
  }
#endif
#endif
  if(!p.m_exe||!p.m_wasmExeLength||p.m_wasmExeLength>1048576){fail("PS","no bounded executable");return;}
  data=p.m_exe;length=p.m_wasmExeLength*4;
  SwgGLSL stage;
  decoded=swg_convert_ps(stage,reinterpret_cast<unsigned char const*>(data),length);
  if(decoded){reads=stage.reads;for(int i=0;i<16;++i)dimension[i]=static_cast<unsigned char>(stage.samplers[i]);}
 }
};
struct Pair { Pass const*p=nullptr;unsigned long long reads=1;/* 1: not asked, Demand.inc */GLuint id=0;bool attempted=false;int ground=-1; // lit ground program, 0 no, -1 not asked
 GLuint form[2]={};bool formAsked[2]={}; // the second form of a particle program, ParticleForm.inc
 bool cloud=false;unsigned cubes=0,volumes=0;
#ifdef SWG_NATIVE_MATERIALS
 unsigned leafRole=0;
#ifdef SWG_NATIVE_COMPANIONS
 GLuint extras[3]={};
 bool extrasReady=false;
#endif
#endif
};
struct Shader final:StaticShaderGraphicsData {
 StaticShader const*s=nullptr;int key=0;
 std::vector<Known> known; // by pass, filled by draws
#ifdef SWG_NATIVE_MATERIALS
 Pass const*leafPass=nullptr;
 unsigned leafRole=0;
 unsigned char leafIndex=0;
#ifdef SWG_NATIVE_COMPANIONS
 Pass const *extraPass=nullptr;
 GLuint extraId=0;
 unsigned char extraIndex=0;
#endif
#endif
 explicit Shader(StaticShader const&shader){update(shader);}
 void update(StaticShader const&shader)override{
  s=&shader;key=0;keptForget();
  if(!known.empty())std::vector<Known>().swap(known);
#ifdef SWG_NATIVE_MATERIALS
  leafPass=nullptr;
#ifdef SWG_NATIVE_COMPANIONS
  extraPass=nullptr;
#endif
#endif
  Texture const*t=nullptr;
  if(shader.getTexture(TAG(M,A,I,N),t)&&t&&texture(*t))key=Demand::orderOf(*texture(*t));
 }
 int getTextureSortKey()const override{return key;}
 ~Shader()override{if(g.shader==this)g.shader=nullptr;}
};
}
#include "ParticleForm.inc"
namespace Web { namespace Ahead { void created(Web::Pass const*); } }
class Direct3d9_ShaderImplementationData final:public ShaderImplementationGraphicsData,public Web::Living<Direct3d9_ShaderImplementationData> {
public:
 // A pixel input the vertex program never writes is 0 (COLOR0 is 1), as the reference DXVK reads it; native draws
 // those pairs (c_punchout.eft, membrane.sht, holonet.sht, intro_text.eft), so no implementation is declined here.
 std::vector<Web::Pair> passes;
 explicit Direct3d9_ShaderImplementationData(ShaderImplementation const&i){
  if(i.m_pass)for(auto*p:*i.m_pass){passes.push_back(Web::Pair());passes.back().p=p;} // by name: the other fields keep their start values
  for(auto const&a:passes)Web::Ahead::created(a.p); // R5-MATS-10
 }
 ~Direct3d9_ShaderImplementationData()override{
  for(auto &a:passes)if(a.id&&Web::g.handle&&!Web::g.lost)swg_program_release(a.id);
  for(auto &a:passes)for(GLuint id:a.form)if(id&&Web::g.handle&&!Web::g.lost)swg_program_release(id);
#ifdef SWG_NATIVE_COMPANIONS
  if(Web::g.handle&&!Web::g.lost)for(auto&a:passes)for(GLuint id:a.extras)if(id)swg_program_release(id);
#endif
 }
 static Web::Pair* get(StaticShader const&s,int pass){
  auto *impl=s.getStaticShaderTemplate().getShaderEffect().getActiveShaderImplementation();
  if(!impl||!impl->m_graphicsData)return nullptr;
  auto &list=static_cast<Direct3d9_ShaderImplementationData*>(impl->m_graphicsData)->passes;
  return unsigned(pass)<list.size()?&list[pass]:nullptr;
 }
};
namespace Web {
void color(float *v,VectorArgb const&c){vec(v,c.r,c.g,c.b,c.a);}
void scroll(float const*v){for(int j=0;j<4;j++)g.vs[47][j]=::fmodf(v[j]*g.time,1.f);}
void materialAnew(StaticShader const&s,Pass const&p,float*v);
void material(StaticShader const&s,Pass const&p,Known*known=nullptr){
 float v[4];
 if(!known){materialAnew(s,p,v);scroll(v);return;}
 Known&k=*known;
 if(k.coloured&&Knowing::how()!=2){
  memcpy(g.vs[11],k.colour,80);memcpy(g.vs[44],k.colour+20,32);memcpy(g.ps[5],k.colour+20,32);memcpy(g.ps[7],g.vs[13],16);
  if(k.moves)scroll(k.scroll);else vec(g.vs[47],0,0,0,0);
  return;
 }
 materialAnew(s,p,v);scroll(v);
 bool const moves=v[0]!=0||v[1]!=0||v[2]!=0||v[3]!=0;
 if(k.coloured){
  Knowing::count.colours++;
  float const none[4]={0,0,0,0};
  if(memcmp(g.vs[11],k.colour,80)||memcmp(g.vs[44],k.colour+20,32)||memcmp(g.ps[5],k.colour+20,32)||memcmp(g.ps[7],g.vs[13],16)||
     memcmp(v,k.scroll,16)||moves!=k.moves||(!moves&&memcmp(g.vs[47],none,16)))
   Knowing::differs(Knowing::count.coloursDiffer,"a colour",s.getShaderTemplate().getName().getString(),nullptr);
 }
 memcpy(k.colour,g.vs[11],80);memcpy(k.colour+20,g.vs[44],32);memcpy(k.scroll,v,16);k.moves=moves;k.coloured=true;
}
void materialAnew(StaticShader const&s,Pass const&p,float*moving){
 vec(g.vs[11],1,1,1,1);vec(g.vs[12],1,1,1,1);vec(g.vs[13],0,0,0,1);vec(g.vs[14],0,0,0,1);vec(g.vs[15],0,0,0,0);
 if(!p.m_materialTag){g.vs[13][3]=0;g.vs[14][3]=0;g.vs[15][0]=32;}
 if(p.m_materialTag){
  Material m;
  if(s.getMaterial(p.m_materialTag,m)){
   color(g.vs[11],m.getDiffuseColor());color(g.vs[12],m.getAmbientColor());
   color(g.vs[13],m.getSpecularColor());color(g.vs[14],m.getEmissiveColor());g.vs[15][0]=m.getSpecularPower();
  }
 }
 for(int i=0;i<2;i++){
  auto tag=i?p.m_textureFactorTag2:p.m_textureFactorTag;
  uint32 c=0xffffffffu;if(tag)s.getTextureFactor(tag,c);
  argb(g.vs[44+i],c);argb(g.ps[5+i],c);
 }
 memcpy(g.ps[7],g.vs[13],16);
 StaticShaderTemplate::TextureScroll scroll={};
 if(p.m_textureScrollTag)s.getTextureScroll(p.m_textureScrollTag,scroll);
 moving[0]=scroll.u1;moving[1]=scroll.v1;moving[2]=scroll.u2;moving[3]=scroll.v2;
}
#include "Lights.inc"
// RT-02-01: native Direct3d9_ShaderImplementationData.cpp Compare[] maps C_GreaterOrEqual to D3DCMP_NOTEQUAL and
// C_NotEqual to D3DCMP_GREATEREQUAL, for z, stencil and alpha test alike; authored .sht data renders against that.
constexpr GLenum comp[]={GL_NEVER,GL_LESS,GL_EQUAL,GL_LEQUAL,GL_GREATER,GL_NOTEQUAL,GL_GEQUAL,GL_ALWAYS};
constexpr GLenum blend[]={GL_ZERO,GL_ONE,GL_SRC_COLOR,GL_ONE_MINUS_SRC_COLOR,GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA,GL_DST_ALPHA,GL_ONE_MINUS_DST_ALPHA,GL_DST_COLOR,GL_ONE_MINUS_DST_COLOR,GL_SRC_ALPHA_SATURATE};
constexpr GLenum op[]={GL_FUNC_ADD,GL_FUNC_SUBTRACT,GL_FUNC_REVERSE_SUBTRACT,GL_MIN,GL_MAX};
constexpr GLenum st[]={GL_KEEP,GL_ZERO,GL_REPLACE,GL_INCR,GL_DECR,GL_INVERT,GL_INCR_WRAP,GL_DECR_WRAP};
bool passState(StaticShader const&s,Pass const&p){
 if(unsigned(p.m_zCompare)>7||unsigned(p.m_alphaTestFunction)>7)return fail("pass","invalid compare");
 toggle(GL_DEPTH_TEST,p.m_zEnable);glDepthMask(p.m_zWrite);glDepthFunc(comp[p.m_zCompare]);
 // VSPS draw-time state, matching the native alpha-fade override.
 // Preserve authored Z, compare, RGB write channels, blend factors and operation.
 bool const fade=g.alphaFade;
 if(fade && !(g.opacity>=0.f && g.opacity<=1.f))return fail("pass","invalid alpha fade");
 bool const writeAlpha=(p.m_writeEnable&8)!=0 && (!fade || p.m_alphaBlendEnable);
 bool const blendEnabled=fade || p.m_alphaBlendEnable;
 glColorMask(!!(p.m_writeEnable&4),!!(p.m_writeEnable&2),!!(p.m_writeEnable&1),writeAlpha);
 toggle(GL_DITHER,p.m_ditherEnable);toggle(GL_BLEND,blendEnabled);
 if(blendEnabled){
  if(unsigned(p.m_alphaBlendSource)>10||unsigned(p.m_alphaBlendDestination)>9||unsigned(p.m_alphaBlendOperation)>4)return fail("pass","invalid blend");
  glBlendFunc(blend[p.m_alphaBlendSource],blend[p.m_alphaBlendDestination]);glBlendEquation(op[p.m_alphaBlendOperation]);
 }
 toggle(GL_STENCIL_TEST,p.m_stencilEnable||BodyMark::writes(p.m_stencilEnable,p.m_zEnable&&p.m_zWrite));
 if(p.m_stencilEnable){
  GLuint write=p.m_stencilWriteMask;uint32 ref=0;if(p.m_stencilReferenceValueTag)s.getStencilReferenceValue(p.m_stencilReferenceValueTag,ref);
  auto side=[&](GLenum face,int fn,int f,int z,int a){
   if(unsigned(fn)>7||unsigned(f)>7||unsigned(z)>7||unsigned(a)>7)return false;
   GLenum compare=comp[fn];GLuint r=ref,mask=p.m_stencilMask;BodyMark::own(compare,r,mask,write);
   glStencilFuncSeparate(face,compare,GLint(r),mask);
   glStencilOpSeparate(face,st[f],st[z],st[a]);return true;
  };
  if(!side(p.m_stencilTwoSidedMode?GL_BACK:GL_FRONT_AND_BACK,p.m_stencilCompareFunction,p.m_stencilFailOperation,p.m_stencilZFailOperation,p.m_stencilPassOperation)||
    (p.m_stencilTwoSidedMode&&!side(GL_FRONT,p.m_stencilCounterClockwiseCompareFunction,p.m_stencilCounterClockwiseFailOperation,p.m_stencilCounterClockwiseZFailOperation,p.m_stencilCounterClockwisePassOperation)))
    return fail("pass","invalid stencil");
  glStencilMask(write);
 }
 BodyMark::pass(p.m_stencilEnable,p.m_zEnable&&p.m_zWrite);
 return true;
}
struct SampleCache {GLuint slot;unsigned state;};
static SampleCache samples[16]={};
// Per-context, single-level null equivalent. Never leave the previous mesh bound.
static GLuint nullStage[6]={}; // [0..2] no texture, [3..5] texture of another dimension than the shader declares
static GLenum stageTarget(int dimension) {
 return dimension==2?GL_TEXTURE_2D:dimension==3?GL_TEXTURE_CUBE_MAP:dimension==4?GL_TEXTURE_3D:0;
}
static bool bindNullStage(int slot,int dimension,bool mismatch=false) {
 GLenum const target=stageTarget(dimension);
 if(!target||unsigned(slot)>=16)return fail("null stage","bad slot or dimension");
 GLuint &cached=nullStage[dimension-2+(mismatch?3:0)];
 glActiveTexture(GL_TEXTURE0+slot);
 glBindSampler(slot,0);
 if(!cached){
  GLuint name=0;
  glDrain("null stage allocation (earlier)");
  glGenTextures(1,&name);
  if(!name)return fail("null stage","no texture name");
  glBindTexture(target,name);
  unsigned char const color[4]={0,0,0,(unsigned char)(mismatch?0:255)};
  if(target==GL_TEXTURE_3D)
   glTexImage3D(target,0,GL_RGBA8,1,1,1,0,GL_RGBA,GL_UNSIGNED_BYTE,color);
  else if(target==GL_TEXTURE_CUBE_MAP){
   for(int face=0;face<6;++face)
    glTexImage2D(GL_TEXTURE_CUBE_MAP_POSITIVE_X+face,0,GL_RGBA8,1,1,0,GL_RGBA,GL_UNSIGNED_BYTE,color);
  }else glTexImage2D(target,0,GL_RGBA8,1,1,0,GL_RGBA,GL_UNSIGNED_BYTE,color);
  glTexParameteri(target,GL_TEXTURE_MIN_FILTER,GL_LINEAR);
  glTexParameteri(target,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
  glTexParameteri(target,GL_TEXTURE_MAX_LEVEL,0);
  if(!glCheckAlways("null stage allocation")){glDeleteTextures(1,&name);return false;}
  cached=name;
 }else glBindTexture(target,cached);
 return true;
}

#ifdef SWG_NATIVE_WORLD_AF
#include "world44.inc"
#endif
#include "MaterialTable.h"
// materialTable: a picture without a map of its own gets the roughness and metal of its family, by its name. The shader
// reads a map of one value; two texels wide, because one texel means that there is none.
static GLuint familyFinish[sizeof MaterialTable::rows/sizeof MaterialTable::rows[0]]={},familySampler=0; // names on the card: forgetResources() drops them
static bool bindFamilyFinish(Tex&main,char const*name){
 if(main.finish==-2)main.finish=short(MaterialTable::find(name));
 if(main.finish<0)return false;
 GLuint&slot=familySampler;
 GLuint&id=familyFinish[main.finish];
 glActiveTexture(GL_TEXTURE15);
 if(!id){
  glGenTextures(1,&id);
  if(!id)return false;
  MaterialTable::Row const&r=MaterialTable::rows[main.finish];
  unsigned char t[16];for(int i=0;i<4;++i){t[i*4]=t[i*4+2]=0;t[i*4+1]=(unsigned char)(r.metal*255+.5f);t[i*4+3]=(unsigned char)(r.roughness*255+.5f);}
  glBindTexture(GL_TEXTURE_2D,id);
  glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA8,2,2,0,GL_RGBA,GL_UNSIGNED_BYTE,t);
  glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAX_LEVEL,0);
  if(!glCheckAlways("material table")){glDeleteTextures(1,&id);id=0;return false;}
 }else glBindTexture(GL_TEXTURE_2D,id);
 if(!slot){
  glGenSamplers(1,&slot);
  glSamplerParameteri(slot,GL_TEXTURE_MAG_FILTER,GL_NEAREST);glSamplerParameteri(slot,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
 }
 glBindSampler(15,slot);
 return true;
}
// The HD material map of the MAIN texture on unit 15. A character part can carry another MAIN texture than its
// template, so the names must still belong together. Without a map the unit gets the one-texel stage.
static GLuint materialSampler=0;
static bool bindMaterialMap(StaticShader const&s){
 SWG_KEPT(bool, on, ConfigFile::getKeyBool("NextGen/Materials","materialMaps",false)||ConfigFile::getKeyBool("NextGen/Materials","eyeMaps",false));
 SWG_KEPT(bool, table, ConfigFile::getKeyBool("NextGen/Materials","materialTable",false));
 if(!on&&!table)return true;
 StaticShaderTemplate::TextureData map={},main={};
 if(s.getTextureData(TAG(R,M,A,P),map)&&map.texture&&s.getTextureData(TAG(M,A,I,N),main)&&main.texture){
  char const*a=main.texture->getName(),*b=map.texture->getName();
  size_t n=a?strlen(a):0;
  int const eye=b&&!strncmp(b,"texture/pbr/eye/",16),folder=15+eye;
  if(b&&n>12&&(eye||!strncmp(b,"texture/pbr/rm/",15))&&!strncasecmp(b+folder,a+8,n-12)&&!strcmp(b+folder+n-12,eye?"_eye.dds":"_rm.dds")){
   Tex*t=texture(*map.texture);
   if(t&&t->valid&&t!=g.target&&!t->active&&t->type==GL_TEXTURE_2D){
    glActiveTexture(GL_TEXTURE15);Demand::unit=15;if(eye){Demand::needWhole(*t);if(Tex*m=texture(*main.texture))Demand::needWhole(*m);} /* looked at through the eye's lens */Demand::use(*t);glBindTexture(GL_TEXTURE_2D,t->id);
    GLuint&slot=materialSampler;
    if(!slot){
     glGenSamplers(1,&slot);
     glSamplerParameteri(slot,GL_TEXTURE_WRAP_S,GL_REPEAT);glSamplerParameteri(slot,GL_TEXTURE_WRAP_T,GL_REPEAT);
     glSamplerParameteri(slot,GL_TEXTURE_MAG_FILTER,GL_LINEAR);glSamplerParameteri(slot,GL_TEXTURE_MIN_FILTER,GL_LINEAR_MIPMAP_LINEAR);
    }
    glBindSampler(15,slot);return true;
   }
  }
 }
 if(table&&s.getTextureData(TAG(M,A,I,N),main)&&main.texture)
  if(Tex*m=texture(*main.texture))if(bindFamilyFinish(*m,main.texture->getName()))return true;
 return bindNullStage(15,2);
}
// Relief the HD pack holds for the MAIN texture without a shader file naming it: unit 12, same rules as the material map.
static GLuint reliefSampler=0;
static bool bindNamedRelief(StaticShader const&s){
 SWG_KEPT(bool, on, ConfigFile::getKeyBool("NextGen/Materials","reliefByName",false));
 if(!on)return true;
 StaticShaderTemplate::TextureData map={},main={};
 if(s.getTextureData(TAG(R,L,F,N),map)&&map.texture&&s.getTextureData(TAG(M,A,I,N),main)&&main.texture){
  char const*a=main.texture->getName(),*b=map.texture->getName();
  size_t const n=a?strlen(a):0;
  if(b&&n>12&&!strncasecmp(b,a,n-4)&&(!strcasecmp(b+n-4,"_w2n.dds")||!strcasecmp(b+n-4,"_w2r.dds"))){
   Tex*t=texture(*map.texture);
   if(t&&t->valid&&t!=g.target&&!t->active&&t->type==GL_TEXTURE_2D){
    glActiveTexture(GL_TEXTURE12);Demand::unit=12;Demand::use(*t);glBindTexture(GL_TEXTURE_2D,t->id);
    GLuint&slot=reliefSampler;
    if(!slot){
     glGenSamplers(1,&slot);
     glSamplerParameteri(slot,GL_TEXTURE_WRAP_S,GL_REPEAT);glSamplerParameteri(slot,GL_TEXTURE_WRAP_T,GL_REPEAT);
     glSamplerParameteri(slot,GL_TEXTURE_MAG_FILTER,GL_LINEAR);glSamplerParameteri(slot,GL_TEXTURE_MIN_FILTER,GL_LINEAR_MIPMAP_LINEAR);
     if(g.anisotropy)glSamplerParameterf(slot,0x84FE,g.maxAnisotropy<4.f?g.maxAnisotropy:4.f);
    }
    glBindSampler(12,slot);return true;
   }
  }
 }
 return bindNullStage(12,2);
}
#include "Closeup.inc"
#include "GroundPatterns.inc"
struct UnitState {
 enum Result{Bad,Missing,OtherDimension,Good};
 Tex*t=nullptr;Texture const*file=nullptr;char const*where="sampler",*why="";
 int u=0,v=0,w=0,mip=0,min=0,mag=0,af=1;unsigned key=0;
};
// What bindUnit would bind. No GL.
template<class T> UnitState::Result unitState(int unitNo,StaticShader const&s,T const&stage,bool out,PS const*pixel,UnitState&o){
 if(unitNo<0||unitNo>=16){o.why="unit out of range";return UnitState::Bad;}
 StaticShaderTemplate::TextureData td={};
 td.mipFilter=td.minificationFilter=td.magnificationFilter=StaticShaderTemplate::TF_linear;
 bool const localRecord=s.getTextureData(stage.m_textureTag,td);
 auto *t=td.texture?texture(*td.texture):nullptr;
 bool globalBound=false;
 for(auto &b:g.globals)if(b.tex&&b.tag==stage.m_textureTag){t=b.tex;globalBound=true;break;}
 if(out && pixel && !t && SwgNullStage::eligible(unitNo,unsigned(stage.m_textureTag),localRecord,
       td.texture!=nullptr,t!=nullptr,pixel->decoded,pixel->data?unsigned(pixel->data[0]):0,
       pixel->dimension[unitNo])){
  return UnitState::Missing;
 }
 if(!t||!t->valid||t==g.target||t->active){o.why="unbound texture or feedback";return UnitState::Bad;}
 if(pixel&&pixel->decoded&&pixel->data&&pixel->data[0]==0xffff0200u){
  GLenum const declared=stageTarget(pixel->dimension[unitNo]);
  // Shipped case: a_envmask_specmap_cbmp_ps20 declares s3 (ENVM, a cube map) as 2D. Native draws it, and the
  // reference DXVK reads the stage as (0,0,0,0), so draw with that instead of dropping the object.
  if(declared&&t->type!=declared){
   if(!out){o.where="shader";o.why="resource and sampler dimension mismatch";return UnitState::Bad;}
   return UnitState::OtherDimension;
  }
 }
 o.t=t;o.file=globalBound?nullptr:td.texture;
 int u=td.addressU==StaticShaderTemplate::TA_invalid?int(stage.m_textureAddressU):int(td.addressU);
 int v=td.addressV==StaticShaderTemplate::TA_invalid?int(stage.m_textureAddressV):int(td.addressV);
 int w=td.addressW==StaticShaderTemplate::TA_invalid?int(stage.m_textureAddressW):int(td.addressW);
 int mip=td.mipFilter==StaticShaderTemplate::TF_invalid?int(stage.m_textureMipFilter):int(td.mipFilter);
 int min=td.minificationFilter==StaticShaderTemplate::TF_invalid?int(stage.m_textureMinificationFilter):int(td.minificationFilter);
 int mag=td.magnificationFilter==StaticShaderTemplate::TF_invalid?int(stage.m_textureMagnificationFilter):int(td.magnificationFilter);
 if(!SamplerModes::addressOk(u)||!SamplerModes::addressOk(v)||(t->type==GL_TEXTURE_3D&&!SamplerModes::addressOk(w))||
    !SamplerModes::filterOk(mag)||!SamplerModes::filterOk(min)||!SamplerModes::filterOk(mip))
  {o.why="unsupported address or filter";return UnitState::Bad;}
 int af=g.anisotropy&&(min==3||mag==3)&&td.maxAnisotropy>1?int(fmin(td.maxAnisotropy,g.maxAnisotropy)):1;
#ifdef SWG_NATIVE_WORLD_AF
 SWG_KEPT(int, setting, ConfigFile::getKeyInt("NextGen/Renderer","anisotropyLevel",1));
 const unsigned req=World44::level(setting,g.anisotropy,g.maxAnisotropy);
 if(World44::candidate(pixel!=nullptr,localRecord,req,min,mip,mag)){
   SWG_KEPT(bool, masks, ConfigFile::getKeyBool("NextGen/Materials","surfaceMaskFiltering",false));
   if(World44::worldTextureSlot(stage.m_textureTag,td.texture,td.placeholder,globalBound,s.getShaderTemplate().getName().getString(),masks)){
     min=3;
     af=int(fmax(double(req),fmin(double(td.maxAnisotropy),double(g.maxAnisotropy))));
   }
 }
#endif
 // RT-01-05: W is only validated for volume textures; an unvalidated W must not spill into the filter bits.
 if(t->type!=GL_TEXTURE_3D)w=0;
 unsigned key=1+(u|(v<<3)|(w<<6)|(min<<9)|(mag<<12)|(mip<<15)|(af<<18));
 o.u=u;o.v=v;o.w=w;o.mip=mip;o.min=min;o.mag=mag;o.af=af;o.key=key;return UnitState::Good;
}
void setSampler(GLuint slot,UnitState const&o){
  int const u=o.u,v=o.v,w=o.w,mip=o.mip,min=o.min,mag=o.mag,af=o.af;struct{GLuint slot;}const q={slot};
  glSamplerParameteri(q.slot,GL_TEXTURE_WRAP_S,SamplerModes::glWrap(u));glSamplerParameteri(q.slot,GL_TEXTURE_WRAP_T,SamplerModes::glWrap(v));
  glSamplerParameteri(q.slot,GL_TEXTURE_WRAP_R,SamplerModes::glWrap(w));
  glSamplerParameteri(q.slot,GL_TEXTURE_MAG_FILTER,mag<2?GL_NEAREST:GL_LINEAR);
  glSamplerParameteri(q.slot,GL_TEXTURE_MIN_FILTER,!mip?(min<2?GL_NEAREST:GL_LINEAR):mip==1?(min<2?GL_NEAREST_MIPMAP_NEAREST:GL_LINEAR_MIPMAP_NEAREST):(min<2?GL_NEAREST_MIPMAP_LINEAR:GL_LINEAR_MIPMAP_LINEAR));
  if(g.anisotropy)glSamplerParameterf(q.slot,0x84fe,af);
}
namespace Knowing {
static Known*of(Shader&s,int pass){
 if(!how()||unsigned(pass)>=16)return nullptr;
 static bool const told=(ConfigFileEdition::read([]{++look;}),true);(void)told; // the settings that unitState keeps
 if(has!=g.anisotropy||cap!=g.maxAnisotropy){has=g.anisotropy;cap=g.maxAnisotropy;++look;}
 if(s.known.size()<=size_t(pass))s.known.resize(size_t(pass)+1);
 return &s.known[size_t(pass)];
}
template<class T> static void note(Known&known,int unitNo,T const&stage,UnitState const&o){
 if(unsigned(unitNo)>=Known::Units)return;
 Known::Unit&k=known.unit[unitNo];
 k.stage=nullptr;
 if(!o.file||o.t->type==GL_TEXTURE_3D)return;
 k.stage=&stage;k.tag=unsigned(stage.m_textureTag);k.bit=bitOf(k.tag);k.file=o.file;k.key=o.key;k.look=look;k.regular=regular(*o.file);
}
// What unitState() would answer, if that is Good; false: ask it.
template<class T> static bool recall(Known const&known,int unitNo,T const&stage,PS const&pixel,UnitState&o){
 if(unsigned(unitNo)>=Known::Units)return false;
 Known::Unit const&k=known.unit[unitNo];
 if(k.stage!=&stage||k.tag!=unsigned(stage.m_textureTag))return false;
 if(k.look!=look)return false;
 if(globalTags>>k.bit&1){count.global++;return false;}
 Tex*const t=texture(*k.file);
 if(!t||!t->valid||t==g.target||t->active||t->type==GL_TEXTURE_3D)return false;
 if(regular(*k.file)!=k.regular)return false;
 if(pixel.decoded&&pixel.data&&pixel.data[0]==0xffff0200u){GLenum const declared=stageTarget(pixel.dimension[unitNo]);if(declared&&t->type!=declared)return false;}
 unsigned const x=k.key-1;
 o.t=t;o.file=k.file;o.key=k.key;o.u=x&7;o.v=x>>3&7;o.w=x>>6&7;o.min=x>>9&7;o.mag=x>>12&7;o.mip=x>>15&7;o.af=int(x>>18);
 return true;
}
static void compare(UnitState const&k,UnitState const&o,UnitState::Result r,StaticShader const&s){
 count.compared++;
 if(r!=UnitState::Good||k.t!=o.t||k.file!=o.file||k.key!=o.key||k.u!=o.u||k.v!=o.v||k.w!=o.w||k.mip!=o.mip||k.min!=o.min||k.mag!=o.mag||k.af!=o.af)
  differs(count.differ,"a picture",s.getShaderTemplate().getName().getString(),k.file->getName());
}
}
template<class T> bool bindUnit(int unitNo,StaticShader const&s,T const&stage,Tex**out=nullptr,PS const*pixel=nullptr,Known*known=nullptr){
 UnitState o;auto r=UnitState::Good;
 bool const again=known&&Knowing::recall(*known,unitNo,stage,*pixel,o);
 if(known)Knowing::saw(again);
 if(!again||Knowing::how()==2){
  UnitState const k=o;o=UnitState();
  r=unitState(unitNo,s,stage,out!=nullptr,pixel,o);
  if(known){
   if(Knowing::how()==2){
    Knowing::count.asked++;if(again){Knowing::count.known++;Knowing::compare(k,o,r,s);}
    if(fmod(Knowing::count.asked,1e6)==0)Knowing::tell();
   }
   if(r==UnitState::Good)Knowing::note(*known,unitNo,stage,o);
  }
 }
 if(r==UnitState::Bad){if(out&&o.t)*out=o.t;return fail(o.where,o.why);}
 if(out)*out=o.t;
 if(r==UnitState::Missing)return bindNullStage(unitNo,SwgNullStage::stageDimension(unsigned(pixel->data[0]),pixel->dimension[unitNo]));
 if(r==UnitState::OtherDimension)return bindNullStage(unitNo,pixel->dimension[unitNo],true);
 glActiveTexture(GL_TEXTURE0+unitNo);Demand::unit=unitNo;Demand::use(*o.t);glBindTexture(o.t->type,o.t->id);
#ifdef SWG_GL07_RIVER
 River::note(unitNo,o.t->type==GL_TEXTURE_2D);
#endif
 SampleCache &q=samples[unitNo];
 if(!q.slot)glGenSamplers(1,&q.slot);
 glBindSampler(unitNo,q.slot);
 if(q.state!=o.key){q.state=o.key;setSampler(q.slot,o);}
 return true;
}
bool fixedPipeline(StaticShader const&,Pass const&,bool,int*,int,int,unsigned,bool);
#ifdef SWG_NATIVE_MATERIALS
namespace FernSheet {
static bool excludedWorldName(char const *path, bool surfaceMasks)
{
    char const *common[] = {"/ui", "/2d_", "/3d_vertex", "/pt_", "/sw_", "/must_explosion_glow",
        "/reticle", "/post_", "/smaa_", "/fxaa_", "/icon", "/font", "/hud", "cursor", "loading",
        "postprocess", "particle", "bloom", "lookup", "ng_lut", "effect/"};
    for (unsigned int i=0; i<sizeof(common)/sizeof(*common); ++i)
        if (strstr(path,common[i])) return true;
    if (!surfaceMasks)
        return strstr(path,"radar") || strstr(path,"sky_") || strstr(path,"cloud") ||
               strstr(path,"shadow") || strstr(path,"screen_");

    char const *base = strrchr(path,'/');
    base = base ? base+1 : path;
    char const *reserved[] = {"new_radar_blip","radar_","screen_","grad_sky","gradient_sky",
        "blue_sky","ig88_groundsky","sky_","cloud","must_steam_cloud","shadow",
        "frst_fern_shadow","postprocess","lut_"};
    for (unsigned int i=0; i<sizeof(reserved)/sizeof(*reserved); ++i)
        if (!strncmp(base,reserved[i],strlen(reserved[i]))) return true;
    return false;
}

struct Pair { char const * name; char const * base; char const * normal; char const * program; };
	static Pair const pairs[] = {
		{ "shader/w2a_core_razorgrass_field_ap10_pb_t1.sht", "texture/core_razorgrass_field.dds", "texture/core_razorgrass_field_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_leaves_open2_aa7_ab_t1.sht", "texture/decd_maple_leaves_open2.dds", "texture/decd_maple_leaves_open2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_leaves_open_aa7_ab_t1.sht", "texture/decd_maple_leaves_open.dds", "texture/decd_maple_leaves_open_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_sparse_a1_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_a1_spr.dds", "texture/decd_maple_sparse_a1_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_sparse_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_spr.dds", "texture/decd_maple_sparse_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_mkpod_leaves_aa7_ab_t1.sht", "texture/decd_mkpod_leaves.dds", "texture/decd_mkpod_leaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_windswept_leaf2_aa7_ab_t1.sht", "texture/decd_windswept_leaf2.dds", "texture/decd_windswept_leaf2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_windswept_leaf5_aa7_ab_t1.sht", "texture/decd_windswept_leaf5.dds", "texture/decd_windswept_leaf5_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_flow_aa7_ab_t1.sht", "texture/fern_flow.dds", "texture/fern_flow_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_giantfern_blue_spr_aa7_ab_t1.sht", "texture/fern_giantfern_blue_spr.dds", "texture/fern_giantfern_blue_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_giantleaf_aa7_ab_t1.sht", "texture/fern_giantleaf.dds", "texture/fern_giantleaf_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_giantleaf_ap10_pb_t1.sht", "texture/fern_giantleaf.dds", "texture/fern_giantleaf_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_fern_giantleafblue_aa7_ab_t1.sht", "texture/fern_giantleafblue.dds", "texture/fern_giantleafblue_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_frst_fltg_lillypad_aa7_ab_t1.sht", "texture/frst_fltg_lillypad.dds", "texture/frst_fltg_lillypad_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_nboo_decd_cambylictusleaves_a1_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", "texture/nboo_decd_cambylictusleaves_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_nboo_decd_cambylictusleaves_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves.dds", "texture/nboo_decd_cambylictusleaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_ptch_endr_ferns_a3_ap10_pb_t1.sht", "texture/ptch_endr_ferns_a3.dds", "texture/ptch_endr_ferns_a3_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_ptch_forestgroundleaf_ap10_pb_t1.sht", "texture/ptch_forestgroundleaf.dds", "texture/ptch_forestgroundleaf_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_ptch_kashyyk_fern_bottom_s02_ap10_pb_t1.sht", "texture/ptch_kashyyk_fern_bottom_s02.dds", "texture/ptch_kashyyk_fern_bottom_s02_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_ptch_kashyyk_fern_middle_s02_ap10_pb_t1.sht", "texture/ptch_kashyyk_fern_middle_s02.dds", "texture/ptch_kashyyk_fern_middle_s02_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_shrb_blueleaf_bb_aa7_ab_t1.sht", "texture/shrb_blueleaf_bb.dds", "texture/shrb_blueleaf_bb_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_shrb_blueleafa_aa7_ab_t1.sht", "texture/shrb_blueleafa.dds", "texture/shrb_blueleafa_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_swmp_shor_cattail_sm_spr_aa7_ab_t1.sht", "texture/swmp_shor_cattail_sm_spr.dds", "texture/swmp_shor_cattail_sm_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		// Approved MAIN-only equivalents and the two true reed/cattail meshes.
		{ "shader/core_razorgrass_field_ap10.sht", "texture/core_razorgrass_field.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/decd_maple_leaves_open2_aa7.sht", "texture/decd_maple_leaves_open2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_maple_leaves_open_aa7.sht", "texture/decd_maple_leaves_open.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_maple_sparse_a1_spr_aa7.sht", "texture/decd_maple_sparse_a1_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_maple_sparse_spr_aa7.sht", "texture/decd_maple_sparse_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_mkpod_leaves_aa7.sht", "texture/decd_mkpod_leaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_windswept_leaf2_aa7.sht", "texture/decd_windswept_leaf2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_windswept_leaf5_aa7.sht", "texture/decd_windswept_leaf5.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_flow_aa7.sht", "texture/fern_flow.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_giantfern_blue_spr_aa7.sht", "texture/fern_giantfern_blue_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_giantleaf_aa7.sht", "texture/fern_giantleaf.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_giantleaf_ap10.sht", "texture/fern_giantleaf.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/fern_giantleafblue_aa7.sht", "texture/fern_giantleafblue.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/frst_fltg_lillypad_aa7.sht", "texture/frst_fltg_lillypad.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/nboo_decd_cambylictusleaves_a1_aa7.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/nboo_decd_cambylictusleaves_aa7.sht", "texture/nboo_decd_cambylictusleaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_decd_mkpodtree_l2_aa7.sht", "texture/pak_decd_mkpodtree_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_decd_windswept_l2_aa7.sht", "texture/pak_decd_windswept_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_fern_giantfern_l1_aa7.sht", "texture/pak_fern_giantfern_l1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_fern_groundfern_l1_aa7.sht", "texture/pak_fern_groundfern_l1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_ptch_endr_frst_cluster_a1_l1_ap10.sht", "texture/pak_ptch_endr_frst_cluster_a1_l1.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_endr_ferns_a3_ap10.sht", "texture/ptch_endr_ferns_a3.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_forestgroundleaf_ap10.sht", "texture/ptch_forestgroundleaf.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_kashyyk_fern_bottom_s02_ap10.sht", "texture/ptch_kashyyk_fern_bottom_s02.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_kashyyk_fern_middle_s02_ap10.sht", "texture/ptch_kashyyk_fern_middle_s02.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/shrb_blueleaf_bb_aa7.sht", "texture/shrb_blueleaf_bb.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/shrb_blueleafa_aa7.sht", "texture/shrb_blueleafa.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_cluster_spr_aa7.sht", "texture/swmp_shor_cattail_cluster_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_lg_spr_aa7.sht", "texture/swmp_shor_cattail_lg_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_med_spr_aa7.sht", "texture/swmp_shor_cattail_med_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_sm_spr_aa7.sht", "texture/swmp_shor_cattail_sm_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/w2_kash_swmp_reeds_as8.sht", "texture/kash_swmp_reeds.dds", "texture/kash_swmp_reeds_w2n.dds", "pixel_program/a_simple_bump_ps20.psh" },
		{ "shader/w2_swmp_shor_cattail_as8.sht", "texture/swmp_shor_cattail.dds", "texture/swmp_shor_cattail_w2n.dds", "pixel_program/a_simple_bump_ps20.psh" },
	};
	// Canopy and branch matches are independent of the legacy leaf table.
	// Preserve the complete non-canopy fallback, including its indices.
	struct Tree { Pair match; int kind; };
	static Tree const trees[] = {
		{ { "shader/decd_dogwoodbranches_a1_aa7.sht", "texture/decd_dogwoodbranches_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_dogwoodbranches_aa7.sht", "texture/decd_dogwoodbranches.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_maple_leaves_open2_aa7.sht", "texture/decd_maple_leaves_open2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_maple_leaves_open_aa7.sht", "texture/decd_maple_leaves_open.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_maple_sparse_a1_spr_aa7.sht", "texture/decd_maple_sparse_a1_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 3 },
		{ { "shader/decd_maple_sparse_spr_aa7.sht", "texture/decd_maple_sparse_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 3 },
		{ { "shader/decd_maplebranches_a1_aa7.sht", "texture/decd_maplebranches_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_maplebranches_aa7.sht", "texture/decd_maplebranches.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_mkpod_branch_aa7.sht", "texture/decd_mkpod_branch.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_mkpod_leaves_aa7.sht", "texture/decd_mkpod_leaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_windswept_branch3_aa7.sht", "texture/decd_windswept_branch3.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_windswept_branch4_aa7.sht", "texture/decd_windswept_branch4.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_windswept_branch5_aa7.sht", "texture/decd_windswept_branch5.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_windswept_leaf2_aa7.sht", "texture/decd_windswept_leaf2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_windswept_leaf5_aa7.sht", "texture/decd_windswept_leaf5.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/nboo_decd_cambylictusleaves_a1_aa7.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/nboo_decd_cambylictusleaves_aa7.sht", "texture/nboo_decd_cambylictusleaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/pak_decd_mkpodtree_l2_aa7.sht", "texture/pak_decd_mkpodtree_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 2 },
		{ { "shader/pak_decd_windswept_l2_aa7.sht", "texture/pak_decd_windswept_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 2 },
		{ { "shader/w2a_decd_dogwoodbranches_a1_aa7_ab_t1.sht", "texture/decd_dogwoodbranches_a1.dds", "texture/decd_dogwoodbranches_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_dogwoodbranches_aa7_ab_t1.sht", "texture/decd_dogwoodbranches.dds", "texture/decd_dogwoodbranches_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_maple_leaves_open2_aa7_ab_t1.sht", "texture/decd_maple_leaves_open2.dds", "texture/decd_maple_leaves_open2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_maple_leaves_open_aa7_ab_t1.sht", "texture/decd_maple_leaves_open.dds", "texture/decd_maple_leaves_open_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_maple_sparse_a1_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_a1_spr.dds", "texture/decd_maple_sparse_a1_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 3 },
		{ { "shader/w2a_decd_maple_sparse_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_spr.dds", "texture/decd_maple_sparse_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 3 },
		{ { "shader/w2a_decd_maplebranches_a1_aa7_ab_t1.sht", "texture/decd_maplebranches_a1.dds", "texture/decd_maplebranches_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_maplebranches_aa7_ab_t1.sht", "texture/decd_maplebranches.dds", "texture/decd_maplebranches_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_mkpod_branch_aa7_ab_t1.sht", "texture/decd_mkpod_branch.dds", "texture/decd_mkpod_branch_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_mkpod_leaves_aa7_ab_t1.sht", "texture/decd_mkpod_leaves.dds", "texture/decd_mkpod_leaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_windswept_branch3_aa7_ab_t1.sht", "texture/decd_windswept_branch3.dds", "texture/decd_windswept_branch3_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_windswept_branch4_aa7_ab_t1.sht", "texture/decd_windswept_branch4.dds", "texture/decd_windswept_branch4_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_windswept_branch5_aa7_ab_t1.sht", "texture/decd_windswept_branch5.dds", "texture/decd_windswept_branch5_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_windswept_leaf2_aa7_ab_t1.sht", "texture/decd_windswept_leaf2.dds", "texture/decd_windswept_leaf2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_windswept_leaf5_aa7_ab_t1.sht", "texture/decd_windswept_leaf5.dds", "texture/decd_windswept_leaf5_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_nboo_decd_cambylictusleaves_a1_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", "texture/nboo_decd_cambylictusleaves_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_nboo_decd_cambylictusleaves_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves.dds", "texture/nboo_decd_cambylictusleaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
	};
	enum { treeFirst = 128 };
	static_assert(sizeof(trees)/sizeof(trees[0]) <= 128 && sizeof(pairs)/sizeof(pairs[0]) < treeFirst, "leaf index capacity");
	static unsigned char treeIndex(char const *name,char const *base,char const *normal,char const *program)
	{
		if (!name || !base || !program)
			return 0;
		for (size_t i=0; i<sizeof(trees)/sizeof(trees[0]); ++i)
		{
			Pair const &p = trees[i].match;
			if (!strcasecmp(name,p.name) && !strcasecmp(base,p.base) &&
				((!normal && !p.normal) || (normal && p.normal && !strcasecmp(normal,p.normal))) &&
				!strcasecmp(program,p.program))
				return static_cast<unsigned char>(i+treeFirst);
		}
		return 0;
	}
	static unsigned char classify(char const *name,char const *base,char const *normal,char const *program)
	{
		if (!name || !base || !program)
			return 0;
		for (size_t i=0; i<sizeof(pairs)/sizeof(pairs[0]); ++i)
			if (!strcasecmp(name,pairs[i].name) && !strcasecmp(base,pairs[i].base) &&
				((!normal && !pairs[i].normal) || (normal && pairs[i].normal && !strcasecmp(normal,pairs[i].normal))) && !strcasecmp(program,pairs[i].program))
				return static_cast<unsigned char>(i+1);
		return 0;
	}

	static unsigned char leafIndex(char const*name,char const*base,char const*normal,char const*program,unsigned role){
 if(role==2){
  unsigned char id=treeIndex(name,base,normal,program);
  if(id)return id;
 }
 return role?classify(name,base,normal,program):0;
}
static void leafValue(float*pixel,unsigned char index){
 if(!index)return;
 if(index>=treeFirst){
  int kind=trees[index-treeFirst].kind;
  pixel[0]=kind==1?1.f:0.f;
  pixel[1]=kind==2?1.f:0.f;
  pixel[2]=kind==3?1.f:0.f;
  pixel[3]=-38.f;
 }else pixel[3]=-37.f;
}

static bool validTexture(StaticShaderTemplate::TextureData const &td,Tag tag,char const *shaderName){
 auto *t=td.texture;
 if(!shaderName||td.placeholder||!t||t->isRenderTarget()||t->isCubeMap()||t->isVolumeMap()||t->getMipmapLevelCount()<2)return false;
 for(auto &b:g.globals)if(b.tex&&b.tag==tag)return false;
 char const *name=t->getName();
 if(!name||strncmp(name,"texture/",8)||strlen(name)<=12||strcmp(name+strlen(name)-4,".dds"))return false;
 SWG_KEPT(bool, masks, ConfigFile::getKeyBool("NextGen/Materials","surfaceMaskFiltering",false));
#ifdef SWG_NATIVE_WORLD_AF
 return !World44::excludedCached<excludedWorldName>(name,masks)&&!World44::excludedCached<excludedWorldName>(shaderName,masks);
#else
 return !excludedWorldName(name,masks)&&!excludedWorldName(shaderName,masks);
#endif
}
static unsigned char select(StaticShader const&s,Pass const&p,unsigned role){
 auto pixel=p.m_pixelShader;
 if(!role||!p.m_materialTag||!pixel||!pixel->m_program||!pixel->m_textureSamplers||
    (pixel->m_maxTextureSampler!=1&&pixel->m_maxTextureSampler!=0)||
    pixel->m_textureSamplers->size()!=size_t(pixel->m_maxTextureSampler+1))return 0;
 const char*name=s.getShaderTemplate().getName().getString();
 const char*maps[2]={nullptr,nullptr};
 for(auto *k:*pixel->m_textureSamplers){
  if(!k)return 0;
  int unit=k->m_textureIndex;Tag tag=k->m_textureTag;
  StaticShaderTemplate::TextureData td={};
  if(unit<0||unit>pixel->m_maxTextureSampler||maps[unit]||tag!=(unit?TAG(N,R,M,L):TAG(M,A,I,N))||
    !s.getTextureData(tag,td)||!validTexture(td,tag,name))return 0;
  maps[unit]=td.texture->getName();
 }
 return leafIndex(name,maps[0],maps[1],pixel->m_program->m_fileName.getString(),role);
}
static void apply(Shader&state,StaticShader const&s,Pass const&p,unsigned role){
 if(!role)return;
 if(state.leafPass!=&p||state.leafRole!=role){
  state.leafIndex=select(s,p,role);
  state.leafPass=&p;state.leafRole=role;
 }
 unsigned char i=state.leafIndex;
 // material() rewrites all of ps[7] from the current pass before every draw.
 // Keep the vertex material and its specular source independent of this tag.
 if(!i)return;
 leafValue(g.ps[7],i);
}
}
#endif
// untestedPrograms, off: a pass that never tests alpha gets a program without that test (SwgProgram.cpp, dropTest). The picture is
// the same. Asked once, before the first link: a pass keeps the program it was linked with.
extern "C" void swg_program_untested(bool);
struct Untested{
 static bool on(){static bool const v=[]{bool const b=ConfigFile::getKeyBool("NextGen/Renderer","untestedPrograms",false);fprintf(stderr,"SWG untestedPrograms %s\n",b?"on":"off");return b;}();return v;}
 explicit Untested(bool testEnabled){swg_program_untested(on()&&!testEnabled);}
 ~Untested(){swg_program_untested(false);}
};
#ifdef SWG_NATIVE_COMPANIONS
namespace FernCompanion {
extern "C" void swg_companion_link(const char*,const void*,size_t,const char*,const void*,size_t,unsigned,unsigned,GLuint,GLuint*,bool);
struct Row
	{
		char const *name;
		char const *program;
		char const *base;
		char const *normal;
		char const *detail;
		int detailFirst;
	};
	static Row const pairs[] =
	{
		{ "shader/ply_thed_window_red_aeb14.sht", "pixel_program/a_emismap_bump_ps11.psh", "texture/ply_thed_window_red.dds", "texture/thed_palace_window_a3_n.dds", NULL, 0 },
		{ "shader/thed_brick_largea_trim_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_brick_largea_trim.dds", "texture/thed_brick_largea_trim_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_brick_meda_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_brick_meda.dds", "texture/thed_brick_meda_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_concreteb_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_concreteb.dds", "texture/thed_concreteb_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_concreteb_asb13_phong1.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_concreteb.dds", "texture/thed_concreteb_n.dds", NULL, 0 },
		{ "shader/thed_overarch_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_overarch.dds", "texture/thed_overarch_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_patinaroof_trim_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_patinaroof_trim.dds", "texture/thed_patinaroof_trim_n.dds", NULL, 0 },
		{ "shader/thed_relief_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_relief.dds", "texture/thed_relief_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_stair_b_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_stair_b.dds", "texture/thed_stair_b_n.dds", NULL, 0 },
		{ "shader/thed_stone_deco_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_stone_deco.dds", "texture/thed_stone_deco_n.dds", NULL, 0 },
		{ "shader/thed_trim_c_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_trim_c.dds", "texture/thed_trim_c_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_underhanga_trim_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_underhanga_trim.dds", "texture/thed_underhanga_trim_n.dds", "texture/thed_exterior_detailmap_a.dds", 0 },
		{ "shader/w2_all_roof_trim_as9.sht", "pixel_program/a_specmap_bump_ps20.psh", "texture/all_roof_trim.dds", "texture/all_roof_trim_w2n.dds", NULL, 0 },
		{ "shader/w2_cncr_slab_sand_as8.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/cncr_slab_sand.dds", "texture/cncr_slab_sand_w2n.dds", NULL, 0 },
		{ "shader/w2_thed_roofa_tiled_as9.sht", "pixel_program/a_specmap_bump_ps20.psh", "texture/thed_roofa_tiled.dds", "texture/thed_roofa_tiled_w2n.dds", NULL, 0 },
		{ "shader/w2d_all_roof_a_ads16_t2.sht", "pixel_program/a_specmap_bump_detail_ps20.psh", "texture/all_roof_a.dds", "texture/all_roof_a_w2n.dds", "texture/corellia_metal_detail_a.dds", 1 },
		{ "shader/frn_all_light_med_ae9.sht", "pixel_program/a_emismap_ps20.psh", "texture/frn_all_light_med.dds", NULL, NULL, 0 },
		// Appended district materials share the ordinary receiver only.
		{ "shader/all_concrete_a_fallback_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/all_concrete_a_fallback.dds", "texture/corl_concrete_slum_a1_n.dds", NULL, 0 },
		{ "shader/all_tile_a_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/all_tile_a.dds", "texture/corellia_concrete_bump_n.dds", "texture/all_dirt_c.dds", 0 },
		{ "shader/stco_filler_a_base_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_a_base.dds", "texture/stco_filler_a_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/stco_filler_a_base_adb13_phong.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_a_base.dds", "texture/stco_filler_a_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/stco_filler_b_base_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_b_base.dds", "texture/stco_filler_b_bump.dds", "texture/stco_filler_b_detail.dds", 0 },
		{ "shader/stco_filler_b_base_adb13_phong.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_b_base.dds", "texture/stco_filler_b_bump.dds", "texture/stco_filler_b_detail.dds", 0 },
		{ "shader/stco_filler_c_base_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_c_base.dds", "texture/stco_filler_c_bump.dds", "texture/stco_filler_c_detail.dds", 0 },
		{ "shader/stco_filler_c_base_adb13_phong.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_c_base.dds", "texture/stco_filler_c_bump.dds", "texture/stco_filler_c_detail.dds", 0 },
		{ "shader/tato_bank_paver_lg_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/tato_bank_paver_lg.dds", "texture/tato_bank_paver_lg_n.dds", "texture/tato_bank_floor_dirt.dds", 0 },
		{ "shader/tato_bank_wall_base_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/tato_bank_wall_base.dds", "texture/stco_filler_b_bump.dds", "texture/stco_filler_b_detail.dds", 0 },
		{ "shader/tato_floor_tilea_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/tato_floor_tilea.dds", "texture/tato_tile_n.dds", "texture/tato_bank_floor_dirt.dds", 0 },
		{ "shader/thed_brick_lighta_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_brick_lighta.dds", "texture/thed_brick_lighta_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_brick_lighta_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_brick_lighta.dds", "texture/thed_brick_lighta_n.dds", NULL, 0 },
		{ "shader/thed_brick_meda_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_brick_meda.dds", "texture/thed_brick_meda_n.dds", NULL, 0 },
		{ "shader/thed_brick_medb_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_brick_medb.dds", "texture/thed_brick_meda_n.dds", NULL, 0 },
		{ "shader/thed_concreteb_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_concreteb.dds", "texture/thed_concreteb_n.dds", NULL, 0 },
		{ "shader/thed_tile_floorb_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_tile_floorb.dds", "texture/thed_tile_floorb_n.dds", "texture/tato_bank_floor_dirt.dds", 0 },
		{ "shader/w2_generic_theed_roof_as9.sht", "pixel_program/a_specmap_bump_ps20.psh", "texture/generic_theed_roof.dds", "texture/generic_theed_roof_w2n.dds", NULL, 0 },
		{ "shader/w2_thed_patinaroof_as6.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_patinaroof.dds", "texture/thed_patinaroof_w2n.dds", NULL, 0 },
		{ "shader/landingpad_side_a_asb14.sht", "pixel_program/a_specmap_bump_ps20.psh", "texture/landingpad_side_a.dds", "texture/landingpad_side_a_n.dds", NULL, 0 },
		{ "shader/w2d_landingpad_deck_a_ad8_t2.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/landingpad_deck_a.dds", "texture/landingpad_deck_a_w2n.dds", "texture/landingpad_deck_dirt_a.dds", 0 },
		{ "shader/w2_stco_brown_as8.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/stco_brown.dds", "texture/stco_brown_w2n.dds", NULL, 0 },
		{ "shader/tato_trim_pack_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/tato_trim_pack.dds", "texture/tato_trim_pack_n.dds", NULL, 0 },
		{ "shader/stco_cream_middle_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/stco_cream_middle.dds", "texture/stco_filler_c_bump.dds", NULL, 0 },
		{ "shader/thed_hospital_trim_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_hospital_trim.dds", "texture/thed_hospital_trim_n.dds", NULL, 0 },
		{ "shader/stco_filler_a_bldg7adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_buff_dirtmask_tower.dds", "texture/stco_filler_a_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/tato_starport_trim_horz_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/tato_starport_trim_horz.dds", "texture/tato_starport_trim_horz_n.dds", NULL, 0 },
		{ "shader/w2_stco_brown_as8_t2.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/stco_brown.dds", "texture/stco_brown_w2n.dds", NULL, 0 },
		{ "shader/stco_smooth_fallback_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_a_base.dds", "texture/stco_filler_a_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/tato_starport_trim_vert_asb13_phong.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/tato_starport_trim_vert.dds", "texture/tato_starport_trim_vert_n.dds", NULL, 0 },
		{ "shader/w2_thed_patina_goldtrim_as9.sht", "pixel_program/a_specmap_bump_ps20.psh", "texture/thed_patina_goldtrim.dds", "texture/thed_patina_goldtrim_w2n.dds", NULL, 0 },
		{ "shader/thed_pillar_rail_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_pillar_rail.dds", "texture/thed_pillar_rail_n.dds", NULL, 0 },
		{ "shader/tato_concretec_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/tato_concretec.dds", "texture/tato_concreted_n.dds", NULL, 0 },
		{ "shader/stco_filler_slum_base_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_slum_base.dds", "texture/stco_filler_a_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/thed_column_2tone_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_column_2tone.dds", "texture/thed_column_2tone_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/tato_shuttle_platform_concrete_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_shuttleport_base.dds", "texture/tato_concreted_n.dds", "texture/tato_concretea.dds", 0 },
		{ "shader/stco_filler_a_tatohouse_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_a_base.dds", "texture/stco_filler_b_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/stco_tato_dtlbase_a1_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_tato_dtlbase_a1.dds", "texture/stco_filler_a_bump.dds", "texture/stco_tato_dtldirt.dds", 0 },
	};
	static size_t const districtStart = 17;
	static size_t const extensionStart = districtStart+19;
	static_assert(sizeof(pairs)/sizeof(pairs[0]) == extensionStart+19, "review district boundaries");
	static size_t pairCount()
	{
		SWG_KEPT(bool, districts, ConfigFile::getKeyBool("NextGen/Materials","masonryDistricts",false));
		SWG_KEPT(bool, extend, ConfigFile::getKeyBool("NextGen/Materials","masonryDistrictTrim",false));
		return !districts ? districtStart : extend ? sizeof(pairs)/sizeof(pairs[0]) : extensionStart;
	}

	typedef ShaderImplementation::Pass::PixelShader Pixel;
	static unsigned int const reliefBit = 128;
	static_assert(sizeof(pairs)/sizeof(pairs[0]) < reliefBit, "masonry selection overflow");
	static int reliefHeight(Row const &r)
	{
		if (!strcmp(r.name,"shader/thed_patinaroof_trim_asb13.sht")) return 512;
		if (!strcmp(r.name,"shader/thed_overarch_adb13.sht") ||
			!strcmp(r.name,"shader/w2_thed_roofa_tiled_as9.sht")) return 1024;
		return 0;
	}

	// This W26 pass has no MAIN slot. It blends two painted layers
	// and carries authored interior lighting in COLOR0.
	struct Wall { char const *name; char const *map[5]; };
	static Wall const walls[] = {
		{ "shader/w26_stco_cantina_wall_c2d13.sht", { "texture/sand_cantina_interior.dds", "texture/stco_cantina_wall_detlb.dds", "texture/stco_cantina_floor_mask.dds", "texture/stco_cantina_wall_dirt.dds", "texture/sand_cantina_interior_w26n.dds" } },
		{ "shader/w26_stco_cantina_wall_fallback_arch_c2d13.sht", { "texture/stco_cantina_wall_detla.dds", "texture/stco_cantina_wall_detlb.dds", "texture/stco_cantina_wall_dirt.dds", "texture/stco_cantina_wall_dirt_arch.dds", "texture/stco_cantina_wall_detla_w26n.dds" } },
		{ "shader/w26_stco_cantina_wall_fallback_c2d13.sht", { "texture/stco_cantina_wall_detla.dds", "texture/stco_cantina_wall_detlb.dds", "texture/stco_cantina_wall_dirt.dds", "texture/stco_cantina_wall_dirt.dds", "texture/stco_cantina_wall_detla_w26n.dds" } },
		{ "shader/w26_stco_cantina_wall_fallback_strip_c2d13.sht", { "texture/stco_cantina_wall_detla.dds", "texture/stco_cantina_wall_detlb.dds", "texture/stco_cantina_wall_dirt.dds", "texture/stco_cantina_wall_dirt_horiz_strip.dds", "texture/stco_cantina_wall_detla_w26n.dds" } },
	};
	static char const wallProgram[] = "pixel_program/a_2blend_dirt_bump_ps20.psh";
	static unsigned int const firstWall=64;
	static unsigned int const lastWall=firstWall+sizeof(walls)/sizeof(walls[0])-1;
	static_assert(sizeof(pairs)/sizeof(pairs[0]) < firstWall && lastWall < reliefBit,"review wall selectors");
	static bool wallsEnabled()
	{
		SWG_KEPT(bool, enabled, ConfigFile::getKeyBool("NextGen/Materials","masonryInteriors",false) &&
			ConfigFile::getKeyBool("NextGen/Materials","surfaceMaskFiltering",false));
		return enabled;
	}
	static unsigned char wallIndex(StaticShader const &shader, Pixel const *pixel, char const *name, char const *program)
	{
		if (!wallsEnabled() || strcasecmp(program,wallProgram))
			return 0;
		Tag const tags[] = {TAG(D,T,L,A),TAG(D,T,L,B),TAG(M,A,S,K),TAG(D,I,R,T),TAG(N,R,M,L)};
		for (size_t j=0; j<sizeof(walls)/sizeof(walls[0]); ++j)
		{
			Wall const &wall=walls[j];
			if (strcasecmp(name,wall.name)) continue;
			unsigned int matched=0;
			for (Pixel::TextureSamplers::const_iterator it=pixel->m_textureSamplers->begin();
				it!=pixel->m_textureSamplers->end(); ++it)
			{
				if (!*it) return 0;
				int const i=(*it)->m_textureIndex;
				if (i<0 || i>=5 || (matched & (1u<<i)) || (*it)->m_textureTag!=tags[i])
					return 0;
				StaticShaderTemplate::TextureData m;
				if (!shader.getTextureData(tags[i],m) ||
					!FernSheet::validTexture(m,tags[i],name) ||
					strcasecmp(m.texture->getName(),wall.map[i]))
					return 0;
				if (i==4 && (m.texture->getWidth()!=1024 || m.texture->getHeight()!=1024 ||
					m.texture->getMipmapLevelCount()!=11))
					return 0;
				matched |= 1u<<i;
			}
			return matched==31u ? static_cast<unsigned char>(firstWall+j) : 0;
		}
		return 0;
	}

	static unsigned char select(StaticShader const &shader,ShaderImplementation::Pass const &pass,bool reliefReady)
	{
		Pixel const *pixel = pass.m_pixelShader;
		
		if (!pixel || !pixel->m_program || !pixel->m_textureSamplers ||
			pixel->m_maxTextureSampler < 0 || (pixel->m_maxTextureSampler > 2 && pixel->m_maxTextureSampler!=4))
			return 0;
		char const *name = shader.getShaderTemplate().getName().getString();
		char const *program = pixel->m_program->getFileName();
		if (!name || !program)
			return 0;
		if (pixel->m_maxTextureSampler==4)
			return wallIndex(shader,pixel,name,program);
		for (size_t j=0,count=pairCount(); j<count; ++j)
		{
			Row const &r = pairs[j];
			if (strcasecmp(name,r.name) || strcasecmp(program,r.program))
				continue;
			int const last = r.detail ? 2 : (r.normal ? 1 : 0);
			if (pixel->m_maxTextureSampler != last)
				return 0;
			int const height = reliefReady ? reliefHeight(r) : 0;
			bool eligible = height != 0;
			char const *expected[3] = {r.base,r.normal,r.detail};
			Tag const tags[3] = {TAG(M,A,I,N), TAG(N,R,M,L), TAG(D,E,T,A)};
			unsigned int matched = 0;
			for (Pixel::TextureSamplers::const_iterator it=pixel->m_textureSamplers->begin();
				it!=pixel->m_textureSamplers->end(); ++it)
			{
				if (!*it) return 0;
                int const slot = (*it)->m_textureIndex;
				if (slot<0 || slot>last) return 0;
				int const i = (r.detailFirst && slot) ? 3-slot : slot;
				if (i<0 || i>last || (matched & (1u<<i)) || (*it)->m_textureTag!=tags[i])
					return 0;
				StaticShaderTemplate::TextureData map;
				if (!shader.getTextureData(tags[i],map) ||
					!FernSheet::validTexture(map,tags[i],name) ||
					strcasecmp(map.texture->getName(),expected[i]))
					return 0;
				// The companion samples the relief map three 1024-wide texels
				// apart. Lower tiers and unmatched replacements keep ordinary shading.
				if (j>=districtStart && i==1 && (map.texture->getWidth()!=1024 ||
					map.texture->getHeight()!=1024 || map.texture->getMipmapLevelCount()!=11))
					return 0;
				if (eligible && (map.texture->getWidth()!=1024 || map.texture->getHeight()!=height ||
					map.texture->getMipmapLevelCount()!=11))
					eligible=false;
				matched |= 1u<<i;
			}
			return matched == ((1u<<(last+1))-1u) ? static_cast<unsigned char>((j+1) | (eligible ? reliefBit : 0u)) : 0;
		}
		return 0;
	}

	// Render-thread-only like ms_active. Never retain a PS pointer across
	// passes. The next program owns its own ordinary shader, including NULL
	// for fixed function. The implementation cache can skip that restore.
	static unsigned char const treeIndex44=127;
	static_assert(lastWall<treeIndex44 && treeIndex44<reliefBit,"tree selector collision");
	static bool treeMaterial44(StaticShader const &shader,ShaderImplementation::Pass const &pass,ShaderEffect const *effect)
	{
		Pixel const *pixel=pass.m_pixelShader;
		if (!pixel || !pixel->m_program || !pixel->m_program->getFileName() || strcasecmp(pixel->m_program->getFileName(),"pixel_program/a_modulate.psh"))
			return false;
		char const *name=shader.getShaderTemplate().getName().getString();
		Tag const mainTag=TAG(M,A,I,N);
		uint8 reference=0;
		if (!name || strcasecmp(name,"shader/radl_decd_mkpod_spr.sht") ||
			shader.getNumberOfPasses()!=1 || !effect || !effect->getName() ||
			strcasecmp(effect->getName(),"effect/e_radialflora.eft") ||
			!pass.m_vertexShader || !pass.m_vertexShader->getFilename() ||
			strcasecmp(pass.m_vertexShader->getFilename(),"vertex_program/a_colorvertex.vsh") ||
			!pass.m_zEnable || pass.m_zWrite || pass.m_zCompare!=ShaderImplementation::Pass::C_LessOrEqual ||
			!pass.m_alphaTestEnable || pass.m_alphaTestFunction!=ShaderImplementation::Pass::C_Greater ||
			pass.m_alphaTestReferenceValueTag!=mainTag || !shader.getAlphaTestReferenceValue(mainTag,reference) || reference!=1 ||
			!pass.m_alphaBlendEnable || pass.m_alphaBlendOperation!=ShaderImplementation::Pass::BO_Add ||
			pass.m_alphaBlendSource!=ShaderImplementation::Pass::B_SourceAlpha ||
			pass.m_alphaBlendDestination!=ShaderImplementation::Pass::B_InverseSourceAlpha ||
			!pixel->m_textureSamplers || pixel->m_textureSamplers->size()!=1 || pixel->m_maxTextureSampler!=0)
			return false;
		Pixel::TextureSamplers::const_iterator it=pixel->m_textureSamplers->begin();
		if (!*it || (*it)->m_textureIndex!=0 || (*it)->m_textureTag!=mainTag)
			return false;
		StaticShaderTemplate::TextureData map;
		return shader.getTextureData(mainTag,map) &&
			FernSheet::validTexture(map,mainTag,name) &&
			!strcasecmp(map.texture->getName(),"texture/decd_mkpod_spr.dds") &&
			map.texture->getWidth()==1024 && map.texture->getHeight()==1024 && map.texture->getMipmapLevelCount()==11;
	}

	
static bool ledgeSlice(int vertices,int indices){
 return (vertices==1490&&indices==1818*3)||(vertices==2683&&indices==2202*3);
}
static unsigned variantFor(unsigned char index,const GLuint ids[3],int vertices,int indices){
 if(index==0||!ids[0])return 0;
 if(!(index&reliefBit)||!ids[1])return 1;
 if(index==(6|reliefBit)&&ids[2]&&ledgeSlice(vertices,indices))return 3;
 return 2;
}
static GLuint resolve(Shader&state,Pair&pair,PS const&ps,StaticShader const&s,Pass const&p){
 if(!ps.companionFlags)return pair.id;
 if(!pair.extrasReady){
  pair.extrasReady=true;
  auto&v=*p.m_vertexShader;
  auto&f=*p.m_pixelShader->m_program;
  swg_program_sampler_cubes(pair.cubes);
  swg_program_sampler_volumes(pair.volumes);
  Untested const untested(p.m_alphaTestEnable);
  swg_companion_link(v.m_fileName.getString(),v.m_text,v.m_textLength,f.m_fileName.getString(),ps.data,ps.length,
    ps.materialMode,ps.companionFlags,pair.id,pair.extras,false);
 }
 if(!pair.extras[0])return pair.id;
 if(state.extraPass!=&p||state.extraId!=pair.extras[0]){
  state.extraPass=&p;state.extraId=pair.extras[0];
  state.extraIndex=p.m_materialTag?select(s,p,pair.extras[1]!=0):0;
  if(!state.extraIndex&&(ps.companionFlags&1)&&treeMaterial44(s,p,&s.getStaticShaderTemplate().getShaderEffect()))
    state.extraIndex=treeIndex44;
 }
 const unsigned choice=variantFor(state.extraIndex,pair.extras,g.streams[0]?g.streams[0]->count:0,g.indices?g.indices->count:0);
 if(!choice)return pair.id;
 return pair.extras[choice-1];
}
}
#endif
// The program for one shader pair, exactly as a draw asks for it. Ahead.inc uses the same function to start links early.
static GLuint linkPair(ShaderImplementationPassVertexShader const&v,ShaderImplementationPassPixelShaderProgram const&f,
  VS const&vs,PS const&ps,unsigned cubes,unsigned volumes,bool&isCloud){
  GLuint id=0;
  swg_program_sampler_cubes(cubes);swg_program_sampler_volumes(volumes);
  if(!cubes&&!volumes&&vs.count==0&&
     CEdge::cloud(v.m_fileName.getString(),v.m_text,v.m_textLength,f.m_fileName.getString(),ps.data,ps.length)){
   bool horizon=false;
#ifdef SWG_NATIVE_TERRAIN
   horizon=ConfigFile::getKeyBool("ClientTerrain","cloudHorizon",false);
#endif
   auto link=[&](bool h){return swg_cloud_link(v.m_fileName.getString(),v.m_text,v.m_textLength,
          f.m_fileName.getString(),ps.data,ps.length,h);};
   id=link(horizon);
   if(!id&&horizon)id=link(false);
   isCloud=id!=0;
  }
  if(!id){
#ifdef SWG_NATIVE_TERRAIN
  if(ps.terrain.enabled)
    id=swg_terrain_link(v.m_fileName.getString(),v.m_text,v.m_textLength,f.m_fileName.getString(),ps.data,ps.length,&ps.terrain);
  if(!id)
#endif
#ifdef SWG_NATIVE_MATERIALS
  if(ps.materialMode)
    id=swg_material_link(v.m_fileName.getString(),v.m_text,v.m_textLength,f.m_fileName.getString(),ps.data,ps.length,ps.materialMode,false);
  else
#endif
  id=swg_program_link(v.m_fileName.getString(),v.m_text,v.m_textLength,f.m_fileName.getString(),ps.data,ps.length);
  ++PerfBlock::links;
  }
  return id;
}
extern "C" void swg_program_quick(bool);
uint8 alphaReference(StaticShader const&s,Pass const&p){
 uint8 ref=0;
 if(p.m_alphaTestEnable){
  // Built-in literal tags are pass constants, not shader table references.
  // Match native PassData even for authored tags absent from a material.
  Tag const tag=p.m_alphaTestReferenceValueTag;
  switch(tag){
   case TAG(A,2,5,5):ref=255;break;
   case TAG(A,1,2,8):ref=128;break;
   case TAG(A,0,0,1):ref=1;break;
   case TAG(A,0,0,0):ref=0;break;
   default:if(!s.getAlphaTestReferenceValue(tag,ref))ref=1;break;
  }
 }
 // D3D9 truncates the authored byte after multiplication. The VSPS shader
 // already receives opacity in c42/c43, so do not multiply color again.
 if(g.alphaFade)ref=static_cast<uint8>(float(ref)*g.opacity);
 return ref;
}
unsigned fogColor(Pass const&p){return p.m_fogMode==Pass::FM_Normal?g.fogArgb:p.m_fogMode==Pass::FM_Black?0xff000000u:0xffffffffu;}
bool setupShader(bool transformed,int uvMap[8],bool points){
 static bool const &quick=SwgLive::keep("quickProgramLookup", ConfigFile::getKeyBool("NextGen/Renderer","quickProgramLookup",true));
 static bool told=!quick;if(told!=quick)swg_program_quick(told=quick);
 bendReady();
 ClipCloud::enabled=false;
 if(!g.shader||!g.shader->s||g.planeMask)return fail("shader","no shader or unsupported clip plane");
 StaticShader const&s=*g.shader->s;
 Pair*pair=Direct3d9_ShaderImplementationData::get(s,g.pass);
 if(!pair||!pair->p)return fail("shader","pass not present");
 Pass const&p=*pair->p;
 if(!passState(s,p))return false;
 Known*const known=Knowing::of(*g.shader,g.pass);
 material(s,p,known);lightData(s.obeysLightScale(),s.containsPrecalculatedVertexLighting());
 uint8 const ref=alphaReference(s,p);
 int cmp=p.m_alphaTestEnable?int(p.m_alphaTestFunction)+1:0;
 unsigned fog=fogColor(p);
 if(!p.m_vertexShader&&!p.m_pixelShader)return fixedPipeline(s,p,transformed,uvMap,cmp==6?7:cmp==7?6:cmp,ref,fog,points); // RT-02-02: Fixed.inc decodes engine order; swap to native's Compare[]
 if(!p.m_vertexShader||!p.m_pixelShader||!p.m_pixelShader->m_program)return fail("program","hybrid fixed and programmable");
 auto &v=*p.m_vertexShader;
 auto &f=*p.m_pixelShader->m_program;
 auto vs=static_cast<VS*>(v.m_graphicsData);
 auto ps=static_cast<PS*>(f.m_graphicsData);
 if(!vs||!ps||!v.m_text||!ps->data)return fail("program","missing executable");
 for(int i=0;i<vs->count;i++){
  uint8 x=0;s.getTextureCoordinateSet(vs->tags[i],x);uvMap[i]=x<8?x:0;
 }
 if(pair->reads==1)pair->reads=Demand::findReads(v.m_text,v.m_textLength,ps->data,ps->length);
 Demand::Reading const reading(pair->reads,uvMap,vs->count);
 unsigned cubes=0,volumes=0;
 if(p.m_pixelShader->m_textureSamplers)for(auto *sam:*p.m_pixelShader->m_textureSamplers){
  Tex*t=nullptr;
  if(!sam||!bindUnit(sam->m_textureIndex,s,*sam,&t,ps,known))return false;
#ifdef SWG_NATIVE_TERRAIN
  if(t&&ps->terrain.patterns)groundPattern(*t,s,*sam);
#endif
  if(!t){
   int const slot=sam->m_textureIndex;
   GLenum const declared=stageTarget(SwgNullStage::stageDimension(unsigned(ps->data[0]),ps->dimension[slot]));
   if(declared==GL_TEXTURE_CUBE_MAP)cubes|=1u<<slot;
   else if(declared==GL_TEXTURE_3D)volumes|=1u<<slot;
   else if(declared!=GL_TEXTURE_2D)return fail("shader","missing sampler dimension");
   continue;
  }
  if(t->type==GL_TEXTURE_CUBE_MAP)cubes|=1u<<sam->m_textureIndex;
  else if(t->type==GL_TEXTURE_3D)volumes|=1u<<sam->m_textureIndex;
  else if(t->type!=GL_TEXTURE_2D)return fail("shader","unknown sampler target");
 }
 if(!pair->attempted){
  pair->attempted=true;pair->cubes=cubes;
  pair->volumes=volumes;
  {Untested const untested(p.m_alphaTestEnable);pair->id=linkPair(v,f,*vs,*ps,cubes,volumes,pair->cloud);}
#ifdef SWG_NATIVE_MATERIALS
  if(pair->id&&(ps->materialMode&32u))pair->leafRole=swg_leaf_role(pair->id);
#endif
 }
 if(!pair->id)return fail("program",swg_program_error());
 if(cubes!=pair->cubes||volumes!=pair->volumes)return fail("program","sampler dimension mismatch");
#ifdef SWG_NATIVE_COMPANIONS
 GLuint const actualId=FernCompanion::resolve(*g.shader,*pair,*ps,s,p);
#endif
#ifdef SWG_NATIVE_MATERIALS
 if(pair->leafRole)FernSheet::apply(*g.shader,s,p,pair->leafRole);
 if((ps->materialMode&3)>=2&&!ps->dimension[15]&&!bindMaterialMap(s))return false;
 if(ps->materialMode&&!ps->dimension[12]&&!bindNamedRelief(s))return false;
 if(Closeup::on&&ps->materialMode&&!Closeup::bind(s))return false;
#endif
 ClipCloud::enabled=pair->cloud&&!transformed&&!points&&uvMap[0]==0&&uvMap[1]==1;
#ifdef SWG_NATIVE_COMPANIONS
 if(actualId!=pair->id)ClipCloud::enabled=false;
#endif
 swg_program_viewport(g.viewportW,g.viewportH);swg_program_target(g.target?1:0);
 swg_program_tests(g.fogEnabled,fog,cmp,ref); // RT-02: Pixel.cpp decodes D3DCMP numbering; engine index+1 already lands on native's swapped Compare[] entry
 swg_program_opacity(1.f);
 swg_program_point(points&&g.pointSprite,points?float(fmin(g.pointMax,fmax(g.pointMin,g.pointSize))):1.f);
#ifdef SWG_NATIVE_COMPANIONS
 GLuint program=actualId;
#else
 GLuint program=pair->id;
#endif
 if(ParticleForm::asked&&!points&&!transformed&&!cubes&&!volumes&&program==pair->id){
  bool const alone=ParticleForm::asked==2;
  if(!pair->formAsked[alone]){pair->formAsked[alone]=true;pair->form[alone]=ParticleForm::link(p,*vs,*ps,alone);}
  if(pair->form[alone]){
   if(!ParticleForm::bind(p))return false;
   program=pair->form[alone];uvMap[1]=1; // the second set of the particle's corners
  }
 }
 if(Instances::issue){
  GLuint const variant=ClipCloud::enabled||points||transformed||pair->leafRole||program!=pair->id?0:swg_program_instanced(program);
  Instances::ready=variant!=0;if(variant)program=variant;
 }
 if(!swg_program_bind(bendProgram(program,uvMap,vs->count),g.vs[0],68,g.ps[0],32))return fail("program",swg_program_error());
 bendUniforms();return true;
}
}
namespace Web { namespace Contact { namespace Card {
// Which picture and which least alpha the first pass of a cut-out surface is drawn with. False: not cut out.
static bool holeOf(StaticShader const&s,Buffer const&v,bool blended,Hole&h){
 Pair*pair=Direct3d9_ShaderImplementationData::get(s,0);
 if(!pair||!pair->p)return false;
 Pass const&p=*pair->p;
 bool const soft=p.m_alphaBlendEnable;
 if(soft){
  // Leaves and glass are drawn alike. Glass stays below half alpha; light, moving and mirroring surfaces are told by their program.
  if(!blended||p.m_alphaBlendSource!=ShaderImplementation::Pass::B_SourceAlpha||p.m_alphaBlendDestination!=ShaderImplementation::Pass::B_InverseSourceAlpha)return false;
  char const*name=p.m_pixelShader&&p.m_pixelShader->m_program?p.m_pixelShader->m_program->m_fileName.getString():0;
  if(!name||std::strstr(name,"emis")||std::strstr(name,"scroll")||std::strstr(name,"env")||std::strstr(name,"water"))return false;
 }
 bool const above=p.m_alphaTestFunction==ShaderImplementation::Pass::C_Greater;
 if(!soft&&!p.m_alphaTestEnable)return false;
 if(!soft&&!above&&p.m_alphaTestFunction!=ShaderImplementation::Pass::C_GreaterOrEqual)return false;
 StaticShaderTemplate::TextureData main;uint8 set=0,ref=1;
 if(!s.getTextureData(TAG(M,A,I,N),main)||!main.texture)return false;
 s.getTextureCoordinateSet(TAG(M,A,I,N),set);
 if(int(set)>=v.sets||v.dims[set]!=2||v.d.offsetTextureCoordinateSet[set]<0)return false;
 Tag const tag=p.m_alphaTestReferenceValueTag; // the same table as alphaReference(), without the fade of the current draw
 if(tag==TAG(A,2,5,5))ref=255;else if(tag==TAG(A,1,2,8))ref=128;else if(tag==TAG(A,0,0,1))ref=1;else if(tag==TAG(A,0,0,0))ref=0;
 else if(!s.getAlphaTestReferenceValue(tag,ref))ref=1;
 Gl08TextureData*t=texture(*main.texture);
 if(t&&t->valid){Demand::needWhole(*t);Demand::use(*t);} // the shadow's own scale is not known here
 if(!t||!t->valid||!t->id||t->type!=GL_TEXTURE_2D)return false;
 h.map=t->id;h.uv=v.d.offsetTextureCoordinateSet[set];h.written=t->writes+Demand::changesOf(*t);
 h.least=soft?.5f:(float(ref)+(above?.5f:-.5f))/255.f;
 return true;
}
}}}

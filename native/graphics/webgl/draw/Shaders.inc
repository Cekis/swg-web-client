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
extern "C" GLuint swg_material_link(const char*,const void*,size_t,const char*,const void*,size_t,unsigned,bool);
#endif
// Native Gl_api resource wrappers. Only Direct3d9_ShaderImplementationData
// needs ShaderImplementation's existing friendship to inspect its passes.
namespace Web {
struct VS final:ShaderImplementationPassVertexShaderGraphicsData {
 bool decoded=false;unsigned writes=0;
 Tag tags[8]={};int count=0;
 explicit VS(ShaderImplementationPassVertexShader const&v){
  auto p=v.m_text;if(!p)return;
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
    terrain.enabled=true;terrain.landscape=flag("terrainLandscape");terrain.flight=flag("terrainFlightResponse");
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
struct Pair { Pass const*p=nullptr;GLuint id=0;bool attempted=false;bool cloud=false;unsigned cubes=0,volumes=0;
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
  s=&shader;key=0;
#ifdef SWG_NATIVE_MATERIALS
  leafPass=nullptr;
#ifdef SWG_NATIVE_COMPANIONS
  extraPass=nullptr;
#endif
#endif
  Texture const*t=nullptr;
  if(shader.getTexture(TAG(M,A,I,N),t)&&t&&texture(*t))key=int(texture(*t)->id);
 }
 int getTextureSortKey()const override{return key;}
 ~Shader()override{if(g.shader==this)g.shader=nullptr;}
};
}
class Direct3d9_ShaderImplementationData final:public ShaderImplementationGraphicsData {
public:
 // This gate only declines pairs for which the very same decoder used
 // for linking proves that the fragment stage needs an unwritten varying.
 // Dimension-specific decoding and unrelated errors retain draw diagnostics.
 static bool varyingMismatch(ShaderImplementation const&i){
  if(i.m_pass)for(auto*p:*i.m_pass){
   if(!p||!p->m_vertexShader||!p->m_pixelShader||!p->m_pixelShader->m_program)continue;
   auto*v=static_cast<Web::VS const*>(p->m_vertexShader->m_graphicsData);
   auto*f=static_cast<Web::PS const*>(p->m_pixelShader->m_program->m_graphicsData);
   if(v&&f&&v->decoded&&f->decoded&&(f->reads&~v->writes)){
    std::fprintf(stderr,"WebGL: declining %s and %s (missing VS outputs %x)\n",
     p->m_vertexShader->m_fileName.getString(),p->m_pixelShader->m_program->m_fileName.getString(),f->reads&~v->writes);
    return true;
   }
  }
  return false;
 }
 std::vector<Web::Pair> passes;
 explicit Direct3d9_ShaderImplementationData(ShaderImplementation const&i){
  if(i.m_pass)for(auto*p:*i.m_pass)passes.push_back(Web::Pair{p,0,false});
 }
 ~Direct3d9_ShaderImplementationData()override{
  for(auto &a:passes)if(a.id&&Web::g.handle&&!Web::g.lost)swg_program_release(a.id);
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
void material(StaticShader const&s,Pass const&p){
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
 float v[4]={scroll.u1,scroll.v1,scroll.u2,scroll.v2};
 for(int j=0;j<4;j++)g.vs[47][j]=::fmodf(v[j]*g.time,1.f);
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
 toggle(GL_STENCIL_TEST,p.m_stencilEnable);
 if(p.m_stencilEnable){
  uint32 ref=0;if(p.m_stencilReferenceValueTag)s.getStencilReferenceValue(p.m_stencilReferenceValueTag,ref);
  auto side=[&](GLenum face,int fn,int f,int z,int a){
   if(unsigned(fn)>7||unsigned(f)>7||unsigned(z)>7||unsigned(a)>7)return false;
   glStencilFuncSeparate(face,comp[fn],ref,p.m_stencilMask);
   glStencilOpSeparate(face,st[f],st[z],st[a]);return true;
  };
  glStencilMask(p.m_stencilWriteMask);
  if(!side(p.m_stencilTwoSidedMode?GL_BACK:GL_FRONT_AND_BACK,p.m_stencilCompareFunction,p.m_stencilFailOperation,p.m_stencilZFailOperation,p.m_stencilPassOperation)||
    (p.m_stencilTwoSidedMode&&!side(GL_FRONT,p.m_stencilCounterClockwiseCompareFunction,p.m_stencilCounterClockwiseFailOperation,p.m_stencilCounterClockwiseZFailOperation,p.m_stencilCounterClockwisePassOperation)))
    return fail("pass","invalid stencil");
 }
 return true;
}
struct SampleCache {GLuint slot;unsigned state;};
static SampleCache samples[16]={};
// Per-context, single-level null equivalent. Never leave the previous mesh bound.
static GLuint nullStage[3]={};
static GLenum stageTarget(int dimension) {
 return dimension==2?GL_TEXTURE_2D:dimension==3?GL_TEXTURE_CUBE_MAP:dimension==4?GL_TEXTURE_3D:0;
}
static bool bindNullStage(int slot,int dimension) {
 GLenum const target=stageTarget(dimension);
 if(!target||unsigned(slot)>=16)return fail("null stage","bad slot or dimension");
 GLuint &cached=nullStage[dimension-2];
 glActiveTexture(GL_TEXTURE0+slot);
 glBindSampler(slot,0);
 if(!cached){
  GLuint name=0;
  glGenTextures(1,&name);
  if(!name)return fail("null stage","no texture name");
  glBindTexture(target,name);
  unsigned char const color[4]={0,0,0,255};
  if(target==GL_TEXTURE_3D)
   glTexImage3D(target,0,GL_RGBA8,1,1,1,0,GL_RGBA,GL_UNSIGNED_BYTE,color);
  else if(target==GL_TEXTURE_CUBE_MAP){
   for(int face=0;face<6;++face)
    glTexImage2D(GL_TEXTURE_CUBE_MAP_POSITIVE_X+face,0,GL_RGBA8,1,1,0,GL_RGBA,GL_UNSIGNED_BYTE,color);
  }else glTexImage2D(target,0,GL_RGBA8,1,1,0,GL_RGBA,GL_UNSIGNED_BYTE,color);
  glTexParameteri(target,GL_TEXTURE_MIN_FILTER,GL_LINEAR);
  glTexParameteri(target,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
  glTexParameteri(target,GL_TEXTURE_MAX_LEVEL,0);
  if(!glCheck("null stage allocation")){glDeleteTextures(1,&name);return false;}
  cached=name;
 }else glBindTexture(target,cached);
 return true;
}

#ifdef SWG_NATIVE_WORLD_AF
#include "world44.inc"
#endif
template<class T> bool bindUnit(int unitNo,StaticShader const&s,T const&stage,Tex**out=nullptr,PS const*pixel=nullptr){
 if(unitNo<0||unitNo>=16)return fail("sampler","unit out of range");
 StaticShaderTemplate::TextureData td={};
 td.mipFilter=td.minificationFilter=td.magnificationFilter=StaticShaderTemplate::TF_linear;
 bool const localRecord=s.getTextureData(stage.m_textureTag,td);
 auto *t=td.texture?texture(*td.texture):nullptr;
 bool globalBound=false;
 for(auto &b:g.globals)if(b.tex&&b.tag==stage.m_textureTag){t=b.tex;globalBound=true;break;}
 if(out && pixel && !t && SwgNullStage::eligible(unitNo,unsigned(stage.m_textureTag),localRecord,
       td.texture!=nullptr,t!=nullptr,pixel->decoded,pixel->data?unsigned(pixel->data[0]):0,
       pixel->dimension[unitNo])){
  *out=nullptr;
  return bindNullStage(unitNo,SwgNullStage::stageDimension(unsigned(pixel->data[0]),pixel->dimension[unitNo]));
 }
 if(!t||!t->valid||t==g.target||t->active)return fail("sampler","unbound texture or feedback");
 if(pixel&&pixel->decoded&&pixel->data&&pixel->data[0]==0xffff0200u){
  GLenum const declared=stageTarget(pixel->dimension[unitNo]);
  if(declared&&t->type!=declared)return fail("shader","resource and sampler dimension mismatch");
 }
 if(out)*out=t;
 int u=td.addressU==StaticShaderTemplate::TA_invalid?int(stage.m_textureAddressU):int(td.addressU);
 int v=td.addressV==StaticShaderTemplate::TA_invalid?int(stage.m_textureAddressV):int(td.addressV);
 int w=td.addressW==StaticShaderTemplate::TA_invalid?int(stage.m_textureAddressW):int(td.addressW);
 int mip=td.mipFilter==StaticShaderTemplate::TF_invalid?int(stage.m_textureMipFilter):int(td.mipFilter);
 int min=td.minificationFilter==StaticShaderTemplate::TF_invalid?int(stage.m_textureMinificationFilter):int(td.minificationFilter);
 int mag=td.magnificationFilter==StaticShaderTemplate::TF_invalid?int(stage.m_textureMagnificationFilter):int(td.magnificationFilter);
 if(!SamplerModes::addressOk(u)||!SamplerModes::addressOk(v)||(t->type==GL_TEXTURE_3D&&!SamplerModes::addressOk(w))||
    !SamplerModes::filterOk(mag)||!SamplerModes::filterOk(min)||!SamplerModes::filterOk(mip))
  return fail("sampler","unsupported address or filter");
 glActiveTexture(GL_TEXTURE0+unitNo);glBindTexture(t->type,t->id);
#ifdef SWG_GL07_RIVER
 River::note(unitNo,t->type==GL_TEXTURE_2D);
#endif
 SampleCache &q=samples[unitNo];
 if(!q.slot)glGenSamplers(1,&q.slot);
 glBindSampler(unitNo,q.slot);
 int af=g.anisotropy&&(min==3||mag==3)&&td.maxAnisotropy>1?int(fmin(td.maxAnisotropy,g.maxAnisotropy)):1;
#ifdef SWG_NATIVE_WORLD_AF
 static const int setting=ConfigFile::getKeyInt("NextGen/Renderer","anisotropyLevel",1);
 const unsigned req=World44::level(setting,g.anisotropy,g.maxAnisotropy);
 if(World44::candidate(pixel!=nullptr,localRecord,req,min,mip,mag)){
   static const bool masks=ConfigFile::getKeyBool("NextGen/Materials","surfaceMaskFiltering",false);
   if(World44::worldTextureSlot(stage.m_textureTag,td.texture,td.placeholder,globalBound,s.getShaderTemplate().getName().getString(),masks)){
     min=3;
     af=int(fmax(double(req),fmin(double(td.maxAnisotropy),double(g.maxAnisotropy))));
   }
 }
#endif
 // RT-01-05: W is only validated for volume textures; an unvalidated W must not spill into the filter bits.
 if(t->type!=GL_TEXTURE_3D)w=0;
 unsigned key=1+(u|(v<<3)|(w<<6)|(min<<9)|(mag<<12)|(mip<<15)|(af<<18));
 if(q.state!=key){
  q.state=key;
  glSamplerParameteri(q.slot,GL_TEXTURE_WRAP_S,SamplerModes::glWrap(u));glSamplerParameteri(q.slot,GL_TEXTURE_WRAP_T,SamplerModes::glWrap(v));
  glSamplerParameteri(q.slot,GL_TEXTURE_WRAP_R,SamplerModes::glWrap(w));
  glSamplerParameteri(q.slot,GL_TEXTURE_MAG_FILTER,mag<2?GL_NEAREST:GL_LINEAR);
  glSamplerParameteri(q.slot,GL_TEXTURE_MIN_FILTER,!mip?(min<2?GL_NEAREST:GL_LINEAR):mip==1?(min<2?GL_NEAREST_MIPMAP_NEAREST:GL_LINEAR_MIPMAP_NEAREST):(min<2?GL_NEAREST_MIPMAP_LINEAR:GL_LINEAR_MIPMAP_LINEAR));
  if(g.anisotropy)glSamplerParameterf(q.slot,0x84fe,af);
 }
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
 static bool const masks=ConfigFile::getKeyBool("NextGen/Materials","surfaceMaskFiltering",false);
 return !excludedWorldName(name,masks)&&!excludedWorldName(shaderName,masks);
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
		static bool const districts = ConfigFile::getKeyBool("NextGen/Materials","masonryDistricts",false);
		static bool const extend = ConfigFile::getKeyBool("NextGen/Materials","masonryDistrictTrim",false);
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
		static bool const enabled = ConfigFile::getKeyBool("NextGen/Materials","masonryInteriors",false) &&
			ConfigFile::getKeyBool("NextGen/Materials","surfaceMaskFiltering",false);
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
bool setupShader(bool transformed,int uvMap[8],bool points){
 ClipCloud::enabled=false;
 if(!g.shader||!g.shader->s||g.planeMask)return fail("shader","no shader or unsupported clip plane");
 StaticShader const&s=*g.shader->s;
 Pair*pair=Direct3d9_ShaderImplementationData::get(s,g.pass);
 if(!pair||!pair->p)return fail("shader","pass not present");
 Pass const&p=*pair->p;
 if(!passState(s,p))return false;
 material(s,p);lightData(s.obeysLightScale(),s.containsPrecalculatedVertexLighting());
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
 int cmp=p.m_alphaTestEnable?int(p.m_alphaTestFunction)+1:0;
 unsigned fog=p.m_fogMode==Pass::FM_Normal?g.fogArgb:p.m_fogMode==Pass::FM_Black?0xff000000u:0xffffffffu;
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
 unsigned cubes=0,volumes=0;
 if(p.m_pixelShader->m_textureSamplers)for(auto *sam:*p.m_pixelShader->m_textureSamplers){
  Tex*t=nullptr;
  if(!sam||!bindUnit(sam->m_textureIndex,s,*sam,&t,ps))return false;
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
  swg_program_sampler_cubes(cubes);swg_program_sampler_volumes(volumes);
  if(!cubes&&!volumes&&vs->count==0&&
     CEdge::cloud(v.m_fileName.getString(),v.m_text,v.m_textLength,f.m_fileName.getString(),ps->data,ps->length)){
   bool horizon=false;
#ifdef SWG_NATIVE_TERRAIN
   horizon=ConfigFile::getKeyBool("ClientTerrain","cloudHorizon",false);
#endif
   auto link=[&](bool h){return swg_cloud_link(v.m_fileName.getString(),v.m_text,v.m_textLength,
          f.m_fileName.getString(),ps->data,ps->length,h);};
   pair->id=link(horizon);
   if(!pair->id&&horizon)pair->id=link(false);
   pair->cloud=pair->id!=0;
  }
  if(!pair->id){
#ifdef SWG_NATIVE_TERRAIN
  if(ps->terrain.enabled)
    pair->id=swg_terrain_link(v.m_fileName.getString(),v.m_text,v.m_textLength,f.m_fileName.getString(),ps->data,ps->length,&ps->terrain);
  if(!pair->id)
#endif
#ifdef SWG_NATIVE_MATERIALS
  if(ps->materialMode)
    pair->id=swg_material_link(v.m_fileName.getString(),v.m_text,v.m_textLength,f.m_fileName.getString(),ps->data,ps->length,ps->materialMode,false);
  else
#endif
  pair->id=swg_program_link(v.m_fileName.getString(),v.m_text,v.m_textLength,f.m_fileName.getString(),ps->data,ps->length);
  }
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
 return swg_program_bind(actualId,g.vs[0],68,g.ps[0],32)||fail("program",swg_program_error());
#else
 return swg_program_bind(pair->id,g.vs[0],68,g.ps[0],32)||fail("program",swg_program_error());
#endif
}
}

#pragma once
#include "Interface.h"
#include "GlState.h"
class Gl08TextureData;
namespace Web {
 using Pass=ShaderImplementationPass;
 using Stage=ShaderImplementationPassStage;
 using Tex=Gl08TextureData;
 struct Buffer;
 struct Shader;
 struct Target;
 struct Context {
  EMSCRIPTEN_WEBGL_CONTEXT_HANDLE handle=0;
  bool owns=false,scene=false,lost=false,reset=false,srgb=false,floatRT=false,s3tc=false,frameError=false;
  bool wire=false,bloom=false,scissor=false;
  int width=0,height=0,w=0,h=0,viewportW=0,viewportH=0,capability=0;
  bool anisotropy=false;float maxAnisotropy=1;GlCullMode cull=GCM_none;uint32 fogArgb=0;bool fogEnabled=false;
  GlMatrix4x4 rigidModel={};
  unsigned markers=0,pixDepth=0;
  unsigned draws=0,triangles=0,lastDraws=0,errors=0,cookie=1;
  char error[192]={};
  unsigned char *lock=nullptr;
  Gl_api::CallbackFunction lostList[64]={},restoreList[64]={};
  GLuint vao=0,quad=0,remap=0;
  int quadCount=0;
  Buffer* streams[2]={};
  Buffer* indices=nullptr;
  int indexHint=32768;
  Tex *target=nullptr;
  int targetFace=0,targetMip=0;
  struct Binding {Tag tag;Tex* tex;} globals[128]={};
  Shader *shader=nullptr;
  const StaticShader* bad=nullptr;
  int pass=0;
  bool positional=false,alphaFade=false,pointSprite=false,pointScale=false;
  float opacity=1,elapsed=0,pointSize=1,pointMin=1,pointMax=64,pointA=1,pointB=0,pointC=0;
  float brightness=1,contrast=1,gamma=1;
  float vs[256][4]={},ps[224][4]={},fog[4]={};
  float planes[6][4]={};
  uint32 planeMask=0;
  GlMatrix4x4 model={},view={},projection={},prevView={},prevProjection={},prevModel={};
  struct UV { bool enabled,projected;int dimension;float transform[16]; } uv[8]={};
  float time=0;
  Tag phase=0;
  uint64 objectId=0;
  uint32 objectFlags=0;
 } g;
 bool fail(char const *op,char const *why){
  ++g.errors;g.frameError=true;
  snprintf(g.error,sizeof(g.error),"%s: %.144s",op,why?why:"unknown");
  return false;
 }
 bool glCheck(char const *op){
  const GLenum error=glGetError();if(!error)return true;
  char buf[24];snprintf(buf,sizeof(buf),"GL 0x%04x",error);return fail(op,buf);
 }
 bool inRange(int x,int len,int max){return x>=0&&len>0&&len<=max&&x<=max-len;}
 void toggle(GLenum key,bool enabled){if(enabled)glEnable(key);else glDisable(key);}
 bool setupShader(bool transformed,int uvMap[8],bool points);
 void detachTarget();
 void disposeShaders();
 void forgetResources();
}

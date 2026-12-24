#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <strings.h>
namespace NativeMaterial {
struct Case {
 const char*path;
 uint32_t bytes;
 uint64_t hash;
 const char*name;
 bool lighting,qualified;
 unsigned reads,slots,cubes;
};
#include "cases.inc"
// More lit programs of the game, drawn with the same light. [NextGen/Materials] moreMaterialFamilies, off: never looked at.
struct Family {
 Case c;
 bool closeup;    // may carry the close-up layer
 char const*text; // defines in front of the common source: samplers, varyings and what the original does with its pictures
};
#include "families.inc"
static bool moreFamilies=false;
static bool restFamilies=false; // [NextGen/Materials] shinyReliefRest (R5-OBJECTS-14): the ones from familiesFirst on
static bool steady=false;       // [NextGen/Materials] steadyFrame, see frame.inc. The rest counts only together with it: alone some of them flash more than before
static Family const*familyOf(Case const&c){
 for(auto const&f:families)if(&f.c==&c)return &f;
 return nullptr;
}
constexpr unsigned count=sizeof(cases)/sizeof(cases[0]);
#include "options.h"
static const Case* select(const char*path,const void*data,size_t bytes,unsigned mode,const Case*&mismatch){
 mismatch=nullptr;
 if(!path||!data||!(mode&3)||mode>=4096||bytes<8||bytes>1048576)return nullptr;
 for(auto &c:cases){
  if(strcasecmp(path,c.path)!=0||!policy(c,mode).enabled)continue;
  mismatch=&c;
  if(bytes!=c.bytes)continue;
  uint64_t hash=14695981039346656037ULL;
  auto*p=static_cast<const unsigned char*>(data);
  for(size_t i=0;i<bytes;++i)hash=(hash^p[i])*1099511628211ULL;
  if(hash==c.hash){mismatch=nullptr;return &c;}
 }
 if(moreFamilies&&(mode&7)==7)for(auto const&f:families){
  if(!(restFamilies&&steady)&&&f==families+familiesFirst)break;
  if(strcasecmp(path,f.c.path)||bytes!=f.c.bytes)continue;
  uint64_t hash=14695981039346656037ULL;
  auto*p=static_cast<const unsigned char*>(data);
  for(size_t i=0;i<bytes;++i)hash=(hash^p[i])*1099511628211ULL;
  if(hash==f.c.hash)return &f.c;
 }
 return nullptr;
}
}

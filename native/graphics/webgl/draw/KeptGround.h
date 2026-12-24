// Ground layers from tables: one program for the ten "spec" ground programs, textures in arrays, all layers in one call.
// This file knows only GL and plain numbers, so it is tested without the engine. KeptGround.inc connects it to the renderer.
//
// Every draw becomes a row. Rows keep the order in which they were added, and so do the layers of a tile:
//   solid layer     colour = new
//   further layer   colour = old + new          (the weights are already in the colour, as before)
// Both follow from one rule: new + old * (1 - s), s = 1 for a solid layer and 0 for the others.
// The order of the draws is never changed. Drawing the solid layers of all tiles first looks equal but is not: where two
// tiles have the same rounded depth, the added layers of one land on the other (test/kept_test.cpp found 0.5 % of pixels).
// Reading an array instead of a single picture costs 1 % per pixel, choosing among 8 arrays at every read 15 % (measured).
// So every place of the program chooses only among the few classes that place really has: colour 3, relief 3, masks 1, gloss 2.
// s is sent as alpha where the picture has no alpha, otherwise as a second colour output (dual source).
#pragma once
#include "BodyMark.inc"
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <string>
#include <vector>
namespace KeptGround {
enum {MaxTextures=6,Gloss=5,Units=9,VsRegisters=68,PsRegisters=8,SetRegisters=VsRegisters+PsRegisters+2,MaxSets=65536/(SetRegisters*16),MaxRows=4096};
struct TextureClass {int w=0,h=0,levels=0;GLenum internal=0;bool operator==(TextureClass const&o)const{return w==o.w&&h==o.h&&levels==o.levels&&internal==o.internal;}};
struct Place {int array=-1,layer=0;};
struct Mesh {GLuint vb=0,ib=0;int stride=0,position=0,normal=0,color=0,uv[4]={},sets=0;bool operator==(Mesh const&o)const{return !memcmp(this,&o,sizeof o);}};
struct Row {
 int kind=0;                     // AK_VARIANT of the program that would draw it
 Place texture[MaxTextures];GLuint sampler[MaxTextures]={};
 bool solid=false;
};
// The ten programs differ only in how many masks they read, from which texture coordinates, and which are turned round.
struct Kind {int kind,masks,textures;int uv[3];bool less[3];bool solid;};
inline Kind const* kindOf(int k){
 static Kind const kinds[]={
  {1,0,3,{},{},true},
  {3,1,4,{1},{true},true},{4,1,4,{1},{false},false},
  {6,2,5,{1,2},{true,true},true},{7,2,5,{1,2},{false,true},false},{8,1,4,{2},{false},false},
  {10,3,6,{1,2,3},{true,true,true},true},{12,3,6,{1,2,3},{false,true,true},false},{13,2,5,{2,3},{false,true},false},{14,1,4,{3},{false},false}};
 for(auto const&x:kinds)if(x.kind==k)return &x;
 return nullptr;
}
struct Counts {unsigned rows=0,calls=0,sets=0,multi=0,bytes=0,flushes=0,full=0;};
inline Counts counts;

struct Array {TextureClass kind;GLuint id=0;std::vector<bool> used;int bytes=0;};
inline std::vector<Array> arrays;
inline int megabytes=0,limitMegabytes=512;
inline bool compressed(GLenum f){return (f>=0x83f0&&f<=0x83f3)||f==0x8dbd;}
inline size_t layerBytes(TextureClass const&c){
 size_t n=0;for(int l=0;l<c.levels;l++){size_t w=c.w>>l?c.w>>l:1,h=c.h>>l?c.h>>l:1;n+=compressed(c.internal)?((w+3)/4)*((h+3)/4)*(c.internal<=0x83f1?8:16):w*h*4;}
 return n;
}
// Room for one more texture of a class. Uses the active unit; the caller binds again afterwards.
inline bool hasRoom(TextureClass const&c){for(auto&a:arrays)if(a.kind==c)for(bool u:a.used)if(!u)return true;return false;}
inline Place take(TextureClass const&c){
 for(size_t a=0;a<arrays.size();a++)if(arrays[a].kind==c)for(size_t i=0;i<arrays[a].used.size();i++)if(!arrays[a].used[i]){arrays[a].used[i]=true;return {int(a),int(i)};}
 size_t const one=layerBytes(c);int layers=int((size_t(48)<<20)/one);layers=layers<4?4:layers>64?64:layers;
 int const need=int((one*layers)>>20)+1;
 if(megabytes+need>limitMegabytes)return {};
 Array x;x.kind=c;x.used.resize(layers);x.used[0]=true;x.bytes=need;glGenTextures(1,&x.id);
 glBindTexture(GL_TEXTURE_2D_ARRAY,x.id);glTexStorage3D(GL_TEXTURE_2D_ARRAY,c.levels,c.internal,c.w,c.h,layers);
 glTexParameteri(GL_TEXTURE_2D_ARRAY,GL_TEXTURE_MAX_LEVEL,c.levels-1);
 megabytes+=need;arrays.push_back(x);return {int(arrays.size())-1,0};
}
inline void give(Place p){if(p.array>=0)arrays[p.array].used[p.layer]=false;}

struct Program {GLuint id=0;GLint raster=-1,row=-1,camera=-1;};
inline Program programs[2]; // [0] s in alpha, [1] s in a second output
inline GLuint blocks[2]={};
inline bool multiDraw=false,dualSource=false;
inline void (*multiElements)(GLsizei const*counts,int const*offsets,int n)=nullptr; // unsigned short triangles, offsets in bytes

// The list under construction.
struct Packed {uint32_t v[4];};
struct Draw {Mesh mesh;int first,count;};
inline std::vector<Draw> draws;
inline std::vector<Packed> rows;
struct Unit {int array=-1;GLuint sampler=0;};
inline Unit units[Units];
struct Seat {int first,count;};
inline Seat const seats[MaxTextures]={{0,3},{3,3},{6,1},{6,1},{6,1},{7,2}}; // colour, relief, three masks, gloss
inline std::vector<float> sets;
inline std::vector<uint64_t> setKeys;
struct Around {bool alpha=false,writeAlpha=false,dither=false;float raster[4]={},camera[16]={};}; // state shared by the whole list
inline Around around;
inline int setCount(){return int(sets.size())/(SetRegisters*4);}
inline bool pending(){return !draws.empty();}

inline bool replace(std::string&s,char const*a,char const*b,int times=1){
 size_t at=0;int n=0,k=int(strlen(a));while((at=s.find(a,at))!=std::string::npos){s.replace(at,k,b);at+=strlen(b);n++;}
 return times<0?n>0:n==times;
}
// vs: text of the four-coordinate ground program; ps: text of ground kind 12 with the game's settings. Both as they are used today.
inline bool texts(std::string&vs,std::string&ps,bool multi,bool dual,char const*&why){
 char block[200];snprintf(block,sizeof block,"layout(std140) uniform AkSets{highp vec4 akC[%d];};\n",int(MaxSets*SetRegisters));
 auto head=[&](std::string&s,std::string const&more){size_t e=s.find("precision highp int;\n");if(e==std::string::npos)return false;s.insert(e+21,more);return true;};
 // vertex stage
 char rowsText[120];snprintf(rowsText,sizeof rowsText,"layout(std140) uniform AkRows{highp uvec4 akRow[%d];};\n",int(MaxRows));
 why="vertex text";
 if(!replace(vs,"uniform vec4 vc[68];","uniform int uRow;uniform vec4 akCamera[4];flat out highp uvec4 akR;int akV;")||
    !replace(vs,"dot(vc[0],position),dot(vc[1],position),dot(vc[2],position),dot(vc[3],position)","dot(akCamera[0],position),dot(akCamera[1],position),dot(akCamera[2],position),dot(akCamera[3],position)")||!replace(vs,"vc[","akC[akV+",-1)||!replace(vs,"void main(){",multi?"void main(){akR=akRow[uRow+gl_DrawID];akV=int(akR.x&255u)*AK_SET;":"void main(){akR=akRow[uRow];akV=int(akR.x&255u)*AK_SET;"))return false;
 char set[40];snprintf(set,sizeof set,"#define AK_SET %d\n",int(SetRegisters));
 if(!head(vs,std::string(set)+block+rowsText))return false;
 if(multi&&!replace(vs,"#version 300 es\n","#version 300 es\n#extension GL_ANGLE_multi_draw : require\n"))return false;
 // pixel stage
 why="pixel text";
 std::string pick;char line[160];for(int i=0;i<Units;i++){snprintf(line,sizeof line,"uniform highp sampler2DArray akT%d;\n",i);pick+=line;}
 // The places have types of their own, so each gets functions that choose only among its own arrays: x array, y layer.
 static char const*const types[]={"ivec2","ivec3","uvec2","ivec4"};static int const seat[]={0,1,2,5};
 for(int k=0;k<4;k++){Seat const&q=seats[seat[k]];
  auto fetch=[&](char const*name,char const*more,char const*call){pick+=std::string("vec4 ")+name+"("+types[k]+" s,vec2 p"+more+"){vec3 q=vec3(p,float(s.y));";
   for(int i=0;i<q.count;i++){if(i+1<q.count){snprintf(line,sizeof line,"if(int(s.x)==%d)",i);pick+=line;}pick+="return ";snprintf(line,sizeof line,call,q.first+i);pick+=line;}pick+="}\n";};
  fetch("tex2D","","texture(akT%d,q);");fetch("tex2D",",vec2 u,vec2 v","textureGrad(akT%d,q,u,v);");fetch("akBias",",float b","texture(akT%d,q,b);");
  pick+=std::string("vec4 tex2Dbias(")+types[k]+" s,vec4 p){return akBias(s,p.xy,p.w);}\n";
 }
 if(!replace(ps,"uniform vec4 pc[32];","flat in highp uvec4 akR;\n#define akS (int(akR.x&255u)*AK_SET+68)")||!replace(ps,"uniform float uOpacity;","#define uOpacity akC[akS+9].z")||
    !replace(ps,"uniform vec4 uFog;","#define uFog akC[akS+8]")||!replace(ps,"uniform ivec2 uAlpha;","#define uAlpha ivec2(int(akC[akS+9].x),int(akC[akS+9].y))")||!replace(ps,"pc[","akC[akS+",-1)||
    !replace(ps,"precision highp sampler2D;\n",pick.c_str())||!replace(ps,"vec4 tex2D(sampler2D s,vec2 p){return texture(s,p);}\n","")||
    !replace(ps,"vec4 tex2D(sampler2D s,vec2 p,vec2 u,vec2 v){return textureGrad(s,p,u,v);}\n","")||!replace(ps,"vec4 tex2Dbias(sampler2D s,vec4 p){return texture(s,p.xy,p.w);}\n",""))return false;
 static char const*const refs[8]={"ivec2(int(akR.x>>20&3u),int(akR.y&65535u))","ivec3(int(akR.x>>22&3u),int(akR.y>>16),0)","uvec2(0u,akR.z&65535u)","uvec2(0u,akR.z>>16)","uvec2(0u,akR.w&65535u)",
  "ivec4(int(akR.x>>24&1u),int(akR.w>>16),0,0)","ivec2(0)","ivec2(0)"};
 for(int i=0;i<8;i++){char a[40],b[80];snprintf(a,sizeof a,"uniform sampler2D s%d;",i);snprintf(b,sizeof b,"#define s%d %s",i,refs[i]);if(!replace(ps,a,b))return false;}
 if(!replace(ps,"sampler2D albedo, sampler2D relief, sampler2D reflectivity","ivec2 albedo, ivec3 relief, ivec4 reflectivity"))return false;
 // bits of akR.x: 0-7 set, 8-9 masks, 10-18 three times (coordinate 2 bits, turned round 1 bit), 19 solid
 if(!replace(ps,"    return layer(f,l,sD0,sN0,map5) * mask(f,tex2D(map2,t2.xy).a) * (1. - mask(f,tex2D(map3,t3.xy).a)) * (1. - mask(f,tex2D(map4,t4.xy).a));",
  "    int masks=int(akR.x>>8&3u);vec4 o=layer(f,l,sD0,sN0,map5);\n"
  "    if(masks>0)o*=akMask(f,map2,akR.x>>10);if(masks>1)o*=akMask(f,map3,akR.x>>13);if(masks>2)o*=akMask(f,map4,akR.x>>16);\n    return o;"))return false;
 if(!replace(ps,"vec4 terrainValue(){","float akMask(Footprint f,uvec2 s,uint how){uint c=how&3u;float m=mask(f,tex2D(s,c==1u?t2.xy:c==2u?t3.xy:t4.xy).a);return (how&4u)!=0u?1. - m:m;}\nvec4 terrainValue(){"))return false;
 std::string const solid="float((akR.x>>19)&1u)";
 if(dual){if(!replace(ps,"layout(location=0) out vec4 color;","layout(location=0,index=0) out highp vec4 color;layout(location=0,index=1) out highp vec4 akKeep;")||
   !replace(ps," color=vec4(mix(",(" akKeep=vec4("+solid+");\n color=vec4(mix(").c_str())||!replace(ps,"#version 300 es\n","#version 300 es\n#extension GL_EXT_blend_func_extended : require\n"))return false;}
 else if(!replace(ps,"(1.-clamp(vf,0.,1.))),o.a);",("(1.-clamp(vf,0.,1.))),"+solid+");").c_str()))return false;
 if(!head(ps,std::string(set)+block))return false;
 why="";return true;
}
inline bool finish(Program&p,GLuint id){
 p.id=id;if(!id)return false;
 glUseProgram(id);p.raster=glGetUniformLocation(id,"uRaster");p.row=glGetUniformLocation(id,"uRow");p.camera=glGetUniformLocation(id,"akCamera[0]");
 for(int i=0;i<Units;i++){char n[8];snprintf(n,sizeof n,"akT%d",i);glUniform1i(glGetUniformLocation(id,n),i);}
 glUniformBlockBinding(id,glGetUniformBlockIndex(id,"AkSets"),0);glUniformBlockBinding(id,glGetUniformBlockIndex(id,"AkRows"),1);
 return true;
}
inline void clear(){draws.clear();rows.clear();sets.clear();setKeys.clear();for(auto&u:units)u=Unit();}
// Draws what has been collected. Leaves the state it needs behind, through the same calls as the rest of the renderer.
inline void flush(GLuint vertexArray){
 if(draws.empty())return;
 int const n=int(draws.size());Program const&p=programs[around.alpha?1:0];
 glUseProgram(p.id);glUniform4fv(p.raster,1,around.raster);glUniform4fv(p.camera,4,around.camera);
 glEnable(GL_DEPTH_TEST);glDepthMask(GL_TRUE);glDepthFunc(GL_LEQUAL);Web::BodyMark::ground();
 glColorMask(1,1,1,around.writeAlpha);if(around.dither)glEnable(GL_DITHER);else glDisable(GL_DITHER);
 glEnable(GL_BLEND);glBlendEquation(GL_FUNC_ADD);
 glBlendFunc(GL_ONE,around.alpha?0x88FB/*ONE_MINUS_SRC1_ALPHA*/:GL_ONE_MINUS_SRC_ALPHA);
 glBindVertexArray(vertexArray);
 if(!blocks[0])glGenBuffers(2,blocks);
 int const setBytes=MaxSets*SetRegisters*16;
 void const*data[2]={&sets[0],&rows[0]};size_t const used[2]={sets.size()*4,rows.size()*16};int const whole[2]={setBytes,MaxRows*16};
 for(int i=0;i<2;i++){glBindBufferBase(GL_UNIFORM_BUFFER,i,blocks[i]);glBufferData(GL_UNIFORM_BUFFER,whole[i],nullptr,GL_STREAM_DRAW);glBufferSubData(GL_UNIFORM_BUFFER,0,GLsizeiptr(used[i]),data[i]);}
 counts.bytes+=unsigned(used[0]+used[1])+8*n;
 // A seat nobody uses gets the first colour array: every unit of the program must hold an array.
 for(int i=0;i<Units;i++){Unit const&u=units[i].array<0?units[0]:units[i];glActiveTexture(GL_TEXTURE0+i);glBindTexture(GL_TEXTURE_2D_ARRAY,arrays[u.array].id);glBindSampler(i,u.sampler);}
 static std::vector<GLsizei> number;static std::vector<int> offset;number.resize(n);offset.resize(n);
 for(int i=0;i<n;i++){number[i]=draws[i].count;offset[i]=draws[i].first*2;}
 for(int i=0;i<n;){
  Mesh const m=draws[i].mesh;int e=i+1;while(e<n&&draws[e].mesh==m)e++;
  auto at=[&](int k,int size,GLenum type,bool norm,int off){glEnableVertexAttribArray(k);glBindBuffer(GL_ARRAY_BUFFER,m.vb);glVertexAttribPointer(k,size,type,norm,m.stride,reinterpret_cast<void const*>(size_t(off)));};
  at(0,3,GL_FLOAT,false,m.position);at(1,3,GL_FLOAT,false,m.normal);at(2,4,GL_UNSIGNED_BYTE,true,m.color);
  for(int k=0;k<4;k++)if(k<m.sets)at(4+k,2,GL_FLOAT,false,m.uv[k]);else{glDisableVertexAttribArray(4+k);glVertexAttrib4f(4+k,0,0,0,1);}
  static int const idle[]={3,8,9,10,11,12};for(int k:idle){glDisableVertexAttribArray(k);glVertexAttrib4f(k,0,0,0,1);}
  glBindBuffer(GL_ELEMENT_ARRAY_BUFFER,m.ib);
  if(multiDraw&&multiElements){glUniform1i(p.row,i);multiElements(&number[i],&offset[i],e-i);counts.multi++;counts.calls++;}
  else for(int k=i;k<e;k++){glUniform1i(p.row,k);glDrawElements(GL_TRIANGLES,number[k],GL_UNSIGNED_SHORT,reinterpret_cast<void const*>(size_t(offset[k])));counts.calls++;}
  i=e;
 }
 counts.rows+=n;counts.sets+=setCount();counts.flushes++;clear();
}
// Number of a constant set in the current list; -1 when there is no room.
inline int findSet(float const*vs,float const*ps,float const*fog,int compare,int reference,float opacity){
 float x[SetRegisters*4];memcpy(x,vs,VsRegisters*16);memset(x,0,64);memcpy(x+VsRegisters*4,ps,PsRegisters*16);
 float*const t=x+(VsRegisters+PsRegisters)*4;memcpy(t,fog,16);t[4]=float(compare);t[5]=float(reference);t[6]=opacity;t[7]=0;
 uint64_t key=1469598103934665603ULL;for(size_t i=0;i<sizeof x;i+=8){uint64_t w;memcpy(&w,reinterpret_cast<char const*>(x)+i,8);key=(key^w)*1099511628211ULL;key^=key>>29;}
 int const n=setCount();for(int i=n-1;i>=0;i--)if(setKeys[i]==key&&!memcmp(&sets[size_t(i)*SetRegisters*4],x,sizeof x))return i;
 if(n>=MaxSets)return -1;
 sets.insert(sets.end(),x,x+SetRegisters*4);setKeys.push_back(key);return n;
}
inline bool sameAround(Around const&a){return !memcmp(&a,&around,sizeof a);}
// False: no room; flush and try once more.
inline bool add(Row const&r,int set,Mesh const&mesh,int first,int count){
 Kind const*k=kindOf(r.kind);if(!k||set<0||set>=MaxSets||draws.size()>=MaxRows){counts.full++;return false;}
 uint32_t layer[MaxTextures]={},chosen[MaxTextures]={};Unit before[Units];memcpy(before,units,sizeof before);
 for(int i=0;i<k->textures;i++){
  int const place=i==k->textures-1?int(Gloss):i;Seat const&q=seats[place];int u=0;
  while(u<q.count&&units[q.first+u].array>=0&&!(units[q.first+u].array==r.texture[i].array&&units[q.first+u].sampler==r.sampler[i]))u++;
  if(u==q.count){memcpy(units,before,sizeof before);counts.full++;return false;}
  units[q.first+u].array=r.texture[i].array;units[q.first+u].sampler=r.sampler[i];chosen[place]=uint32_t(u);layer[place]=uint32_t(r.texture[i].layer);
 }
 Packed p={{uint32_t(set)|uint32_t(k->masks)<<8|uint32_t(r.solid)<<19|chosen[0]<<20|chosen[1]<<22|chosen[Gloss]<<24,layer[0]|layer[1]<<16,layer[2]|layer[3]<<16,layer[4]|layer[5]<<16}};
 for(int i=0;i<k->masks;i++)p.v[0]|=uint32_t(k->uv[i]|(k->less[i]?4:0))<<(10+3*i);
 rows.push_back(p);draws.push_back({mesh,first,count});return true;
}
inline void forget(){clear();arrays.clear();megabytes=0;blocks[0]=blocks[1]=0;programs[0]=programs[1]=Program{};}
}

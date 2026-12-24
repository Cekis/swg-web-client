#pragma once
#include "DirectionalTile.h"
// Observer-independent contract shared by the private WebGL port and CPU regressions.
// Source constants come from Direct3d9.cpp, DirectionalTile.h and Gl07ParityPipeline.cpp.
namespace SwgDepth {
struct Policy {
 enum { Size=256, Length=80 };
 bool enabled=false, published=false, adaptive=false;
 float intensity=0, rayScale=0, tileScale=0, score=0;
 float weight=1; // weather switch of the cast sun shadows, this frame only
 float proj[4]={}, sun[4]={}, tile[16]={};
 void begin(){
  published=false;proj[0]=score=sun[3]=0.f;weight=1.f;
 }
 void perspective(float x,float y,float q,float offset,float w){
  if(w==1.f && q>1.f && offset<0.f && x>0.f && y>0.f){
   proj[0]=-offset/q;proj[1]=-offset/(q-1.f);
   proj[2]=1.f/x;proj[3]=1.f/y;
  }
 }
 bool sane()const{
  return proj[0]>0.f && proj[1]>proj[0] && proj[1]<1.e8f &&
         proj[2]>0.f && proj[2]<100.f && proj[3]>0.f && proj[3]<100.f;
 }
 void key(float strength,float x,float y,float z,float const (&v)[4][4]){
  if(!(proj[0]>0.f && strength>score && y>0.f))return;
  for(int k=0;k<3;k++)sun[k]=v[k][0]*x+v[k][1]*y+v[k][2]*z;
  sun[3]=rayScale;score=strength;
 }
 bool edit(int index,int value){
  if(!enabled || index<5 || index>7 || value<0 || value>(index==5?150:index==6?65:60))return false;
  (index==5 ? intensity : index==6 ? rayScale : tileScale) = value*.01f;
  return true;
 }
 template<class Upload> bool submit(bool ready,float const *pixels,float const *rows,unsigned count,unsigned tris,Upload upload){
  published=false;
  if(!enabled || !(tileScale>0.f && proj[0]>0.f) || !ready)return false;
  if(!pixels && !rows && !count)return true;
  unsigned const size=AkShadow::Tile::sizeFromCount(count);
  if(!pixels || !rows || !tris || !size)return false;
  for(int i=0;i<12;++i)if(!(rows[i]>=-2.f && rows[i]<=2.f))return false;
  unsigned const span=adaptive?AkShadow::spanFromViewRows(rows):1u;
  if(!span)return false;
  for(int i=0;i<12;++i)tile[i]=rows[i];
  tile[12]=tileScale;tile[13]=1.f/size;tile[14]=1.f/(Length*span);tile[15]=float(span);
  published=upload(pixels,size);
  return published;
 }
 bool active()const{return enabled && sane() && (intensity>0.f || sun[3]>0.f || (published && tileScale>0.f));}
 bool constants(float (&c)[36],int w,int h)const{
  if(!active() || w<=0 || h<=0)return false;
  float p[36]={1.f/w,1.f/h,proj[0],proj[1],proj[2],proj[3],1.15f,intensity,
               1.15f,.018f,.23f,.62f,1.f,0.f,28.f,120.f};
  float len=sun[0]*sun[0]+sun[1]*sun[1]+sun[2]*sun[2];
  if(score>0.f && sun[3]>=0.f && len>.9f && len<1.1f){
   float scale=1.f/__builtin_sqrtf(len);
   for(int i=0;i<3;++i)p[16+i]=sun[i]*scale;
   p[19]=(sun[3]>.65f?.65f:sun[3])*weight;
  }
  if(published && tile[12]>0.f && tile[12]<=.60f)
  {
   for(int i=0;i<16;++i)p[20+i]=tile[i];
   p[32]*=weight;
  }
  for(int i=0;i<36;++i)c[i]=p[i];
  return true;
 }
};
}

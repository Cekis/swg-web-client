namespace Web {
using Byte=unsigned char;
using Bytes=std::vector<Byte>;
bool bc(TextureFormat f){return f>=TF_DXT1&&f<=TF_DXT5;}
bool high(TextureFormat f){return f==TF_ABGR_16F||f==TF_ABGR_32F;}
int unit(TextureFormat f){
 constexpr int widths[]={4,2,2,4,3,2,2,8,16,16,16,16,1,1,1,8,16};
 return unsigned(f)<TF_Count?widths[f]:0;
}
int pitch(TextureFormat f,int w){return (bc(f)?(w+3)/4:w)*unit(f);}
int rows(TextureFormat f,int h){return bc(f)?(h+3)/4:h;}
int mipDim(int n,int m){return (n>>m)>0?n>>m:1;}
Byte up(int x,int bits){return Byte((x*255+((1<<bits)-1)/2)/((1<<bits)-1));}
void color16(Byte*o,unsigned v,TextureFormat f){
 if(f==TF_ARGB_4444){
  o[0]=17*((v>>8)&15);o[1]=17*((v>>4)&15);o[2]=17*(v&15);o[3]=17*(v>>12);
 }else{
  bool r=f==TF_RGB_565;
  o[0]=up((v>>(r?11:10))&31,5);
  o[1]=up((v>>5)&(r?63:31),r?6:5);
  o[2]=up(v&31,5);
  o[3]=f==TF_ARGB_1555&&!(v&32768)?0:255;
 }
}
unsigned word(Byte const*p){return unsigned(p[0])|(unsigned(p[1])<<8);}
void block(TextureFormat f,Byte const*src,Byte*out,int w,int nx,int ny){
 const bool one=f==TF_DXT1,two=f==TF_DXT2||f==TF_DXT3;
 auto p=src+(one?0:8);
 Byte c[4][4]={},a[8]={src[0],src[1]};
 const unsigned u=word(p),v=word(p+2);
 color16(c[0],u,TF_RGB_565);color16(c[1],v,TF_RGB_565);
 for(int k=0;k<4;k++){
  int l=c[0][k],r=c[1][k];
  if(!one||u>v){c[2][k]=(2*l+r+1)/3;c[3][k]=(l+2*r+1)/3;}
  else c[2][k]=(l+r+1)/2;
 }
 uint64 alpha=0;
 if(!one&&!two){
  int d=a[0]>a[1]?7:5;
  a[7]=255;
  for(int k=1;k<d;k++)a[k+1]=((d-k)*a[0]+k*a[1]+d/2)/d;
  for(int k=0;k<6;k++)alpha|=uint64(src[k+2])<<(8*k);
 }
 for(int y=0;y<ny;y++)for(int x=0;x<nx;x++){
  int i=4*y+x;
  auto b=out+4*(w*y+x);
  memcpy(b,c[(p[4+y]>>(x*2))&3],4);
  if(!one)b[3]=two?17*((src[i>>1]>>(4*(i&1)))&15):a[(alpha>>(3*i))&7];
 }
}
bool decode(TextureFormat f,Byte const*src,int w,int h,int depth,Byte*out){
 if(!unit(f)||f==TF_P_8||high(f))return false;
 if(bc(f)){
  for(int z=0;z<depth;z++)for(int y=0;y<h;y+=4)for(int x=0;x<w;x+=4){
   block(f,src,out+4*((z*h+y)*w+x),w,w-x<4?w-x:4,h-y<4?h-y:4);src+=unit(f);
  }
  return true;
 }
 for(int i=0;i<w*h*depth;i++,out+=4,src+=unit(f)){
  if(f==TF_A_8){out[0]=out[1]=out[2]=255;out[3]=src[0];}
  else if(f==TF_L_8){out[0]=out[1]=out[2]=src[0];out[3]=255;}
  else if(unit(f)==2)color16(out,word(src),f);
  else{out[0]=src[2];out[1]=src[1];out[2]=src[0];out[3]=f==TF_ARGB_8888?src[3]:255;}
 }
 return true;
}
bool encode(TextureFormat f,Byte const*src,int count,Byte*dst){
 for(int i=0;i<count;i++,src+=4,dst+=unit(f)){
  if(f==TF_A_8)*dst=src[3];
  else if(f==TF_L_8)*dst=src[0];
  else if(f==TF_RGB_888||f==TF_XRGB_8888||f==TF_ARGB_8888){
   dst[0]=src[2];dst[1]=src[1];dst[2]=src[0];
   if(f!=TF_RGB_888)dst[3]=f==TF_ARGB_8888?src[3]:255;
  }else if(unit(f)==2){
   unsigned v=f==TF_ARGB_4444?((src[3]>>4)<<12)|((src[0]>>4)<<8)|((src[1]>>4)<<4)|(src[2]>>4):
    f==TF_RGB_565?((src[0]>>3)<<11)|((src[1]>>2)<<5)|(src[2]>>3):
    ((src[3]>>7)<<15)|((src[0]>>3)<<10)|((src[1]>>3)<<5)|(src[2]>>3);
   dst[0]=Byte(v);dst[1]=Byte(v>>8);
  }else return false;
 }
 return true;
}
GLenum s3format(TextureFormat f){
 return f==TF_DXT1?0x83f1:f==TF_DXT2||f==TF_DXT3?0x83f2:0x83f3;
}
}

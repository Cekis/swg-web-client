class Gl08TextureData final:public TextureGraphicsData {
public:
 int w,h,d,levels;
 bool render,compressed=false,valid=false;
 GLenum type,internal;
 TextureFormat format;
 GLuint id=0,fbo=0,depthBuffer=0;
 int dw=0,dh=0;
 LockData*active=nullptr;
 Web::Bytes staging;
 // The native representative-color query locks the last mip as ARGB.
 // WebGL cannot attach a BC surface to a framebuffer, so cache exactly
 // the single affected pixel, not a duplicate texture allocation.
 unsigned char first[6][4]={};bool representative[6]={};
 Gl08TextureData(int width,int height,int depth,int mips,GLenum type_,bool rt,TextureFormat const*formats,int n)
 :w(width),h(height),d(depth),levels(mips),render(rt),type(type_),internal(GL_RGBA8),format(TF_Count){
  using namespace Web;
  if(!g.handle||g.lost||w<=0||h<=0||d<=0||w>16384||h>16384||d>2048||!formats||n<1||
     (type==GL_TEXTURE_CUBE_MAP&&w!=h)||(type!=GL_TEXTURE_3D&&d!=1)){
   fail("create texture","bad dimensions or missing context");return;
  }
  int count=1;
  while((w>>count)||(h>>count)||(d>>count))++count;
  if(!levels)levels=count;
  if(levels<1||levels>count){fail("create texture","bad mip count");return;}
  for(int i=0;i<n;i++){
   auto f=formats[i];
   if(!unit(f)||f==TF_P_8||(render&&high(f)&&!g.floatRT))continue;
   format=f;break;
  }
  if(format==TF_Count){fail("create texture","no supported runtime format");return;}
  compressed=bc(format)&&type!=GL_TEXTURE_3D&&g.s3tc&&!render&&!(w%4)&&!(h%4)&&(w&(w-1))==0&&(h&(h-1))==0;
  internal=compressed?s3format(format):format==TF_ABGR_16F?GL_RGBA16F:format==TF_ABGR_32F?GL_RGBA32F:GL_RGBA8;
  if(!compressed&&bc(format))format=TF_ARGB_8888;
  glGenTextures(1,&id);
  glBindTexture(type,id);
  if(type==GL_TEXTURE_3D)glTexStorage3D(type,levels,internal,w,h,d);
  else glTexStorage2D(type,levels,internal,w,h);
  glTexParameteri(type,GL_TEXTURE_MIN_FILTER,levels==1?GL_LINEAR:GL_LINEAR_MIPMAP_LINEAR);
  glTexParameteri(type,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
  glTexParameteri(type,GL_TEXTURE_MAX_LEVEL,levels-1);
  valid=glCheck("allocate texture");
 }
 ~Gl08TextureData()override{
  using namespace Web;
  for(auto &entry:g.globals)if(entry.tex==this)entry={};
  if(g.target==this)detachTarget();
  if(!g.handle||g.lost)return;
  if(id)glDeleteTextures(1,&id);
  if(fbo)glDeleteFramebuffers(1,&fbo);
  if(depthBuffer)glDeleteRenderbuffers(1,&depthBuffer);
 }
 GLenum face(CubeFace cf)const{return type==GL_TEXTURE_CUBE_MAP?GL_TEXTURE_CUBE_MAP_POSITIVE_X+int(cf):type;}
 TextureFormat getNativeFormat()const override{return format;}
 void lock(LockData&l)override;
 void unlock(LockData&l)override;
 void copyFrom(int,TextureGraphicsData const&,int,int,int,int,int,int,int,int)override;
 static TextureGraphicsData *create(Texture const&t,TextureFormat const*formats,int n){
  return new Gl08TextureData(t.getWidth(),t.getHeight(),t.getDepth(),t.getMipmapLevelCount(),
    t.isCubeMap()?GL_TEXTURE_CUBE_MAP:t.isVolumeMap()?GL_TEXTURE_3D:GL_TEXTURE_2D,t.isRenderTarget(),formats,n);
 }
};
namespace Web {
GLuint attached(){return g.target?g.target->fbo:0;}
Tex *texture(Texture const&v){return const_cast<Tex*>(static_cast<Tex const*>(v.getGraphicsData()));}
bool canRead(Tex const&t){return t.type!=GL_TEXTURE_3D&&!t.compressed&&!high(t.format);}
bool accessFace(Tex const&t,GLenum face,int level,GLenum target,GLuint &fb){
 glGenFramebuffers(1,&fb);glBindFramebuffer(target,fb);
 glFramebufferTexture2D(target,GL_COLOR_ATTACHMENT0,face,t.id,level);
 return glCheckFramebufferStatus(target)==GL_FRAMEBUFFER_COMPLETE;
}
}
void Gl08TextureData::lock(LockData&l){
 using namespace Web;
 int m=l.m_level,x=l.m_x,y=l.m_y,z=l.m_z,width=l.m_width,height=l.m_height,depth=l.m_depth;
 if(l.m_format==TF_Native)l.m_format=format;
 auto f=l.m_format;
 if(active||!valid||unsigned(m)>=unsigned(levels)||!inRange(x,width,mipDim(w,m))||
   !inRange(y,height,mipDim(h,m))||!inRange(z,depth,mipDim(d,m))||!unit(f)||
   (type==GL_TEXTURE_CUBE_MAP&&unsigned(l.m_cubeFace)>=6)||g.target==this||
   size_t(pitch(f,width))*rows(f,height)>size_t(256*1024*1024/depth)){
  fail("texture lock","invalid lock or allocation failed");return;
 }
 int rowBytes=pitch(f,width),slice=rowBytes*rows(f,height);
 staging.resize(slice*depth);l.m_pitch=rowBytes;l.m_slicePitch=slice;l.m_pixelData=&staging[0];active=&l;
 if(l.m_readOnly){
  bool ok=false;
  int slot=type==GL_TEXTURE_CUBE_MAP?int(l.m_cubeFace):0;
  if(compressed&&representative[slot]&&m==levels-1&&x==0&&y==0&&width==1&&height==1)
   ok=encode(f,first[slot],1,&staging[0]);
  else if(canRead(*this)&&!bc(f)){
   GLuint fb=0;
   if(accessFace(*this,face(l.m_cubeFace),m,GL_FRAMEBUFFER,fb)){
    Bytes data(4*width*height);
    glReadPixels(x,y,width,height,GL_RGBA,GL_UNSIGNED_BYTE,&data[0]);
    ok=encode(f,&data[0],width*height,&staging[0]);
   }
   glBindFramebuffer(GL_FRAMEBUFFER,attached());glDeleteFramebuffers(1,&fb);
  }
  if(!ok)fail("texture read","unsupported compressed, volume or floating lock");
 }
}
void Gl08TextureData::unlock(LockData&l){
 using namespace Web;
 if(active!=&l){fail("texture unlock","unpaired lock");return;}
 if(!l.m_readOnly){
  const int x=l.m_x,y=l.m_y,z=l.m_z,m=l.m_level,width=l.m_width,height=l.m_height,depth=l.m_depth;
  GLenum target=face(l.m_cubeFace);TextureFormat f=l.m_format;
  auto *data=&staging[0];
  glBindTexture(type,id);
  if(compressed&&f==format&&!(x&3)&&!(y&3)){
   glCompressedTexSubImage2D(target,m,x,y,width,height,internal,GLsizei(staging.size()),data);
   if(!glCheck("texture upload"))valid=false;
   if(m==levels-1&&x==0&&y==0){
    int slot=type==GL_TEXTURE_CUBE_MAP?int(l.m_cubeFace):0;
    block(f,data,first[slot],1,1,1);representative[slot]=true;
   }
  }
  else if(!compressed){
   // RT-01-02: the upload type follows the immutable storage (internal), not the lock format; a rejected
   // source fails this upload only and leaves the texture usable, as a D3D9 UnlockRect would.
   GLenum component=GL_UNSIGNED_BYTE;Bytes rgba,converted;bool ok=true;
   size_t const texels=size_t(width)*height*depth;
   Upload::Source source=Upload::U8;
   if(high(f))source=f==TF_ABGR_16F?Upload::Half:Upload::Float;
   else if(texels<=64*1024*1024){
    rgba.resize(4*texels);
    if(!decode(f,data,width,height,depth,&rgba[0]))ok=fail("texture upload","unsupported source format");
    data=&rgba[0];
   }else ok=fail("texture upload","decoded bytes exceed bound");
   void const*pixels=ok?Upload::prepare(source,internal,data,4*texels,converted,component):nullptr;
   if(ok&&!pixels)ok=fail("texture upload","converted bytes exceed bound");
   if(ok){
    if(type==GL_TEXTURE_3D)glTexSubImage3D(target,m,x,y,z,width,height,depth,GL_RGBA,component,pixels);
    else glTexSubImage2D(target,m,x,y,width,height,GL_RGBA,component,pixels);
    if(!glCheck("texture upload"))valid=false;
   }
  }else fail("texture upload","incompatible BC source");
 }
 l.m_pitch=l.m_slicePitch=0;l.m_pixelData=nullptr;active=nullptr;Bytes().swap(staging);
}
void Gl08TextureData::copyFrom(int m,TextureGraphicsData const&rhs,int sx,int sy,int sw,int sh,int dx,int dy,int dw_,int dh_){
 using namespace Web;
 auto const&r=static_cast<Tex const&>(rhs);
 if(&r==this||type!=GL_TEXTURE_2D||r.type!=GL_TEXTURE_2D||r.compressed||compressed||!r.valid||!valid||
   m<0||m>=r.levels||m>=levels||!inRange(sx,sw,mipDim(r.w,m))||!inRange(sy,sh,mipDim(r.h,m))||
   !inRange(dx,dw_,mipDim(w,m))||!inRange(dy,dh_,mipDim(h,m))){
  fail("copyFrom","invalid texture region");return;
 }
 GLuint src=0,dst=0;
 if(accessFace(r,type,m,GL_READ_FRAMEBUFFER,src)&&accessFace(*this,type,m,GL_DRAW_FRAMEBUFFER,dst)){
   const bool clipped=glIsEnabled(GL_SCISSOR_TEST);
   if(clipped)glDisable(GL_SCISSOR_TEST);
   glBlitFramebuffer(sx,sy,sx+sw,sy+sh,dx,dy,dx+dw_,dy+dh_,GL_COLOR_BUFFER_BIT,GL_NEAREST);
   if(clipped)glEnable(GL_SCISSOR_TEST);
   glCheck("copyFrom");
 }else fail("copyFrom","incomplete framebuffer");
 glBindFramebuffer(GL_FRAMEBUFFER,attached());
 glDeleteFramebuffers(1,&src);glDeleteFramebuffers(1,&dst);
}

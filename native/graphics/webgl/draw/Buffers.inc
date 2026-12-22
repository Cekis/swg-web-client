// Matches Direct3d9_VertexBufferDescriptorMap order. All streams use byte
// offsets. Index objects must never be bound as ARRAY_BUFFER in WebGL2.
namespace Web {
struct Buffer {
 VertexBufferDescriptor d;
 uint8 dims[8]={};
 int sets=0,sz=0,count=0,locked=0,capacity=0;
 unsigned char *bytes=nullptr;
 GLuint id=0;
 GLenum target;
 bool dynamic=false,readOnly=false,ready=false;
 bool rangeKnown=false;Index lowest=0,highest=0; // index buffers: value range of the whole upload
 Buffer(VertexBufferFormat const &v,bool dyn,int n):count(n),target(GL_ARRAY_BUFFER),dynamic(dyn){
  auto add=[this](int8 &slot,int k){slot=int8(sz);sz+=4*k;};
  if(v.hasPosition())add(d.offsetPosition,3);
  if(v.isTransformed())add(d.offsetOoz,1);
  if(v.hasNormal())add(d.offsetNormal,3);
  if(v.hasPointSize())add(d.offsetPointSize,1);
  if(v.hasColor0())add(d.offsetColor0,1);
  if(v.hasColor1())add(d.offsetColor1,1);
  sets=v.getNumberOfTextureCoordinateSets();
  if(sets>8||(v.isTransformed()&&!v.hasPosition())){fail("vertex format","invalid descriptor");sz=0;return;}
  for(int i=0;i<sets;i++){dims[i]=uint8(v.getTextureCoordinateSetDimension(i));add(d.offsetTextureCoordinateSet[i],dims[i]);}
  if(sz<4||sz>127){fail("vertex format","stride outside native int8");sz=0;return;}
  d.vertexSize=int8(sz);
 }
 Buffer(bool dyn,int n):sz(2),count(n),target(GL_ELEMENT_ARRAY_BUFFER),dynamic(dyn){}
 // The sorter can destroy a stack vertex buffer between SetStreamSource
 // and DrawIndexedPrimitive. Like D3D, each bound stream owns a reference.
 int references=1;
 void release(){if(--references==0)delete this;}
 ~Buffer(){
  if(id&&g.handle&&!g.lost)glDeleteBuffers(1,&id);
  free(bytes);
 }
 void* lock(int n,bool ro){
  if(locked||!sz||n<1||n>(128*1024*1024)/sz){fail("buffer lock","invalid length or nested lock");return nullptr;}
  if(ro&&(!ready||n>count)){fail("buffer lock","read before upload");return nullptr;}
  if(n>capacity){
   auto *p=(unsigned char*)realloc(bytes,size_t(n)*sz);
   if(!p){fail("buffer lock","out of memory");return nullptr;}
   bytes=p;capacity=n;
  }
  locked=n;readOnly=ro;return bytes;
 }
 void unlock(int n){
  if(!locked||n<0||n>locked){fail("buffer unlock","out of range");return;}
  locked=0;
  if(readOnly)return;
  count=n;ready=false;rangeKnown=false;
  if(!n||!g.handle||g.lost)return;
  if(!id)glGenBuffers(1,&id);
  glBindBuffer(target,id);
  glBufferData(target,n*sz,bytes,dynamic?GL_STREAM_DRAW:GL_STATIC_DRAW);
  ready=true;
 }
};
void bindBuffer(Buffer*&slot,Buffer*next){
 if(slot==next)return;
 if(next)++next->references;
 if(slot)slot->release();
 slot=next;
}
void clearBuffers(){
 for(auto &slot:g.streams)bindBuffer(slot,nullptr);
 bindBuffer(g.indices,nullptr);
}
// This token is only a grouping hint, never converted back into an address.
static inline int sortToken(void const *v){
 uint64_t p=reinterpret_cast<uintptr_t>(v);
 return static_cast<int>(static_cast<uint32_t>(p^(p>>32)));
}
struct StaticVB final:StaticVertexBufferGraphicsData {
 Buffer& b;
 ~StaticVB()override{b.release();}
 StaticVB(StaticVertexBuffer const&v):b(*new Buffer(v.getFormat(),false,v.getNumberOfVertices())){}
 VertexBufferDescriptor const&getDescriptor()const override{return b.d;}
 int getSortKey()override{return b.dynamic?0:sortToken(this);}
 void*lock(bool r) override{return b.lock(b.count,r);}
 void unlock()override{b.unlock(b.locked);}
};
struct DynamicVB final:DynamicVertexBufferGraphicsData {
 Buffer& b;
 ~DynamicVB()override{b.release();}
 explicit DynamicVB(DynamicVertexBuffer const&v):b(*new Buffer(v.getFormat(),true,0)){}
 VertexBufferDescriptor const&getDescriptor()const override{return b.d;}
 int getSortKey()override{return b.dynamic?0:sortToken(this);}
 void*lock(int n,bool)override{return b.lock(n,false);}
 int getNumberOfLockableDynamicVertices(bool)override{return b.sz?((4<<20)/b.sz):0;}
 void unlock()override{b.unlock(b.locked);}
 void unlock(int n)override{b.unlock(n);}
};
struct StaticIB final:StaticIndexBufferGraphicsData {
 Buffer& b;
 ~StaticIB()override{b.release();}
 explicit StaticIB(StaticIndexBuffer const&i):b(*new Buffer(false,i.getNumberOfIndices())){}
 Index*lock(bool r)override{return (Index*)b.lock(b.count,r);}
 void unlock()override{b.unlock(b.locked);}
};
struct DynamicIB final:DynamicIndexBufferGraphicsData {
 Buffer& b;
 ~DynamicIB()override{b.release();}
 DynamicIB():b(*new Buffer(true,0)){}
 Index*lock(int n)override{return (Index*)b.lock(n,false);}
 void unlock()override{b.unlock(b.locked);}
};
struct VectorData final:VertexBufferVectorGraphicsData {
 HardwareVertexBuffer const* streams[2]={};
};
}
// Existing clientGraphics friendship provides typed access to native objects.
class Direct3d9 {
public:
 static Web::Buffer *vertex(HardwareVertexBuffer const&v){
  using namespace Web;
  return v.getType()==HardwareVertexBuffer::T_static?
    &static_cast<StaticVB*>(static_cast<StaticVertexBuffer const&>(v).m_graphicsData)->b:
    &static_cast<DynamicVB*>(static_cast<DynamicVertexBuffer const&>(v).m_graphicsData)->b;
 }
 static void setIndexBuffer(HardwareIndexBuffer const&i){
  using namespace Web;
  bindBuffer(g.indices,i.getType()==HardwareIndexBuffer::T_static?
    &static_cast<StaticIB*>(static_cast<StaticIndexBuffer const&>(i).m_graphicsData)->b:
    &static_cast<DynamicIB*>(static_cast<DynamicIndexBuffer const&>(i).m_graphicsData)->b);
 }
 static VertexBufferVectorGraphicsData *makeVector(VertexBufferVector const&v){
  auto *p=new Web::VectorData;
  if(!v.m_vertexBufferList||v.m_vertexBufferList->size()>2){Web::fail("stream vector","exceeds two streams");return p;}
  int k=0;
  for(auto *i:*v.m_vertexBufferList)p->streams[k++]=i;
  return p;
 }
 static void setVector(VertexBufferVector const&v){
  auto *p=static_cast<Web::VectorData*>(v.m_graphicsData);
  for(int i=0;i<2;i++)Web::bindBuffer(Web::g.streams[i],p&&p->streams[i]?vertex(*p->streams[i]):nullptr);
 }
 static StaticShaderGraphicsData *shader(StaticShader const&s){return s.m_graphicsData;}
};
namespace Web {
struct Attr {Buffer *b=nullptr;int offset=0,n=0;bool packed=false;};
void attribute(int i,Attr a,int base){
 if(!a.b){
  glDisableVertexAttribArray(i);
  if(i==2)glVertexAttrib4f(i,1,1,1,1);
  else glVertexAttrib4f(i,0,0,0,1);
  return;
 }
 glEnableVertexAttribArray(i);
 size_t const at=size_t(a.offset+base*a.b->sz);
 if(GlState::pointerIs(i,{a.b->id,a.n,GLenum(a.packed?GL_UNSIGNED_BYTE:GL_FLOAT),a.packed?1u:0u,a.b->sz,GLuint(at)}))return;
 glBindBuffer(GL_ARRAY_BUFFER,a.b->id);
 glVertexAttribPointer(i,a.n,a.packed?GL_UNSIGNED_BYTE:GL_FLOAT,a.packed?GL_TRUE:GL_FALSE,
                       a.b->sz,reinterpret_cast<void const*>(at));
}
int capacity(){
 if(!g.streams[0])return 0;
 int n=g.streams[0]->count;
 for(auto *b:g.streams)if(b){
   if(!b->ready||b->locked)return 0;
   if(b->count<n)n=b->count;
 }
 return n;
}
bool prepare(int base,GLenum mode){
 if(!g.scene||g.lost||!g.handle||g.wire)return fail("draw","invalid scene or mode");
 GlState::beforeDraw();
 Attr a[13]={};int k=0;
 for(auto *b:g.streams)if(b){
  auto &d=b->d;
  if(d.offsetPosition>=0)a[0]={b,d.offsetPosition,d.offsetOoz<0?3:4};
  if(d.offsetNormal>=0)a[1]={b,d.offsetNormal,3};
  if(d.offsetColor0>=0)a[2]={b,d.offsetColor0,4,true};
  if(d.offsetColor1>=0)a[3]={b,d.offsetColor1,4,true};
  if(d.offsetPointSize>=0)a[12]={b,d.offsetPointSize,1};
  for(int i=0;i<b->sets;i++){
    if(k>=8)return fail("draw","too many UVs");
    a[4+k++]={b,d.offsetTextureCoordinateSet[i],b->dims[i]};
  }
 }
 if(!a[0].b)return fail("draw","missing position");
 int map[8]={0,1,2,3,4,5,6,7};
 if(!setupShader(a[0].n==4,map,mode==GL_POINTS))return false;
 glBindVertexArray(g.vao);
 for(int i=0;i<13;i++){
   int j=i>=4&&i<12?4+map[i-4]:i;
   if(j<0||j>=13)return fail("draw","UV outside stream");
   attribute(i,a[j],base);
 }
 return true;
}
#include "DrawCloud.inc"
int elements(GLenum mode,int primitives){
 if(primitives<1||primitives>0x0fffffff)return 0;
 switch(mode){
  case GL_POINTS:return primitives;
  case GL_LINES:return primitives*2;
  case GL_LINE_STRIP:return primitives+1;
  case GL_TRIANGLES:return primitives*3;
  case GL_TRIANGLE_STRIP:case GL_TRIANGLE_FAN:return primitives+2;
  default:return 0;
 }
}
void record(GLenum mode,int n){
 ++g.draws;
 if(mode==GL_TRIANGLES)g.triangles+=n/3;
 else if(mode==GL_TRIANGLE_STRIP||mode==GL_TRIANGLE_FAN)g.triangles+=n-2;
}
void draw(GLenum mode,int start=0,int p=-1){
 int cap=capacity(),n=p==-1?cap:elements(mode,p);
 if(!n&&p==0)return;
 if(!inRange(start,n,cap)||n<elements(mode,1)){fail("draw","vertex range");return;}
 if(!prepare(0,mode))return;
 glDrawArrays(mode,start,n);record(mode,n);
}
// No early exit, so the compiler can vectorise it.
void indexRange(Index const*p,int n,Index&lowest,Index&highest){
 Index a=65535,b=0;
 for(int j=0;j<n;j++){a=p[j]<a?p[j]:a;b=p[j]>b?p[j]:b;}
 lowest=a;highest=b;
}
void indexed(GLenum mode,int base=0,int low=0,int span=-1,int first=0,int p=-1){
 Buffer *i=g.indices;
 if(p==0)return;
 if(!i||!i->ready||i->locked){fail("indexed draw","index buffer not ready");return;}
 int cap=capacity(),n=p==-1?i->count:elements(mode,p);
 if(p==-1)span=cap;
 if(!inRange(first,n,i->count)||n<elements(mode,1)||low<0||low>65535||base< -low||
    base>cap-low||span<=0||span>cap-low-base){fail("indexed draw","bad range");return;}
 // WebGL2 reserves 0xffff in UNSIGNED_SHORT draws for primitive restart.
 // Rebase on the CPU for a negative base or a legitimate native 65535.
 Index *src=reinterpret_cast<Index*>(i->bytes)+first;
 bool rebase=base<0;
 // Same test as checking each drawn index. The whole-buffer range is kept until the next upload; when it does not
 // settle the question (range too wide, or a 65535 somewhere), the drawn part is measured on its own.
 if(!i->rangeKnown&&(n==i->count||!i->dynamic)){indexRange(reinterpret_cast<Index*>(i->bytes),i->count,i->lowest,i->highest);i->rangeKnown=true;}
 Index lowest=i->lowest,highest=i->highest;
 if(!i->rangeKnown||(n!=i->count&&(lowest<low||highest>=low+span||highest==65535)))indexRange(src,n,lowest,highest);
 if(lowest<low||highest>=low+span){fail("indexed draw","out-of-range index");return;}
 rebase|=highest==65535;
 if(!prepare(rebase?0:base,mode))return;
#ifdef SWG_GL07_RIVER
 River::Draw const river(mode);
#endif
 if(!rebase&&ClipCloud::render(mode,base,src,n)){record(mode,ClipCloud::issued);return;}
 if(rebase){
   std::vector<GLuint> ix(n);
   for(int j=0;j<n;j++)ix[j]=GLuint(src[j]+base);
   if(!g.remap)glGenBuffers(1,&g.remap);
   glBindBuffer(GL_ELEMENT_ARRAY_BUFFER,g.remap);
   glBufferData(GL_ELEMENT_ARRAY_BUFFER,n*4,&ix[0],GL_STREAM_DRAW);
   glDrawElements(mode,n,GL_UNSIGNED_INT,nullptr);
 }else{
   glBindBuffer(GL_ELEMENT_ARRAY_BUFFER,i->id);
   glDrawElements(mode,n,GL_UNSIGNED_SHORT,reinterpret_cast<void const*>(2*first));
 }
 record(mode,n);
}
void quad(){
 int v=capacity();if(v<4||v%4){fail("quad","incomplete vertices");return;}
 if(!prepare(0,GL_TRIANGLES))return;
 if(!g.quad)glGenBuffers(1,&g.quad);
 glBindBuffer(GL_ELEMENT_ARRAY_BUFFER,g.quad);
 if(g.quadCount<v){
  std::vector<GLuint> idx(v/4*6);
  int k=0;const int order[]={0,1,2,0,2,3};for(int i=0;i<v;i+=4)for(int j:order)idx[k++]=i+j;
  glBufferData(GL_ELEMENT_ARRAY_BUFFER,k*4,&idx[0],GL_STATIC_DRAW);
  g.quadCount=v;
 }
 glDrawElements(GL_TRIANGLES,v/4*6,GL_UNSIGNED_INT,nullptr);record(GL_TRIANGLES,v/4*6);
}
}

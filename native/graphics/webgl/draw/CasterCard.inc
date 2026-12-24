// Sun shadow map drawn by the card (webShadowCard). Included inside Web::Contact, after Buffers.inc.
// Same box, same grid, same depth values in 0..1 and the same receiver shader as the software map:
// only the texture is a depth texture instead of an uploaded R32F one. It draws the static buffers the
// world was drawn with, so there is no copy, no budget and no caster left out.
}}
// HardwareIndexBuffer keeps its card data private; Direct3d8 is one of its declared friends and unused here.
class Direct3d8 {
public:
 static Web::Buffer &index(HardwareIndexBuffer const&i){
  using namespace Web;
  return i.getType()==HardwareIndexBuffer::T_static?
    static_cast<StaticIB*>(static_cast<StaticIndexBuffer const&>(i).m_graphicsData)->b:
    static_cast<DynamicIB*>(static_cast<DynamicIndexBuffer const&>(i).m_graphicsData)->b;
 }
};
namespace Web { namespace Contact {
namespace Card {
struct Hole {GLuint map=0;int uv=0,written=0;float least=0;}; // parts of the picture with less alpha let the sun through
struct Item {GLuint vb=0,ib=0;int offset=0,stride=0,count=0,first=0,strip=0;float rows[12]={};Hole hole;}; // compared bytewise
static_assert(sizeof(Item)==23*4,"Item has gaps");
static bool holeOf(StaticShader const&,Buffer const&,bool blended,Hole&); // Shaders.inc
struct State {
 GLuint frame=0,map=0,program=0,vao=0;GLint rows=-1;unsigned size=0;
 GLuint cutProgram=0;GLint cutRows=-1,cutLeast=-1;bool noCut=false;
 bool current=false,fresh=false,off=false; // current: this frame's map; fresh: map still holds `last`
 unsigned draws=0,kept=0;
};
static State st;
// Why this picture has no map from the card. Each reason is told once (DirectionalShadowRefusalV1).
enum Why {NotAsked,NoPicture,NoProgram,TooLarge,NoTexture,NotReady,NoCaster,Whys};
static Why why=NotAsked;static unsigned told=0;
static char const*reason(){
 static char const*const text[Whys]={"the list of casters was not accepted","no main picture","its program failed",
  "the map is larger than the card allows","its texture or frame buffer was refused","a mesh is not on the card yet","no caster it can draw"};
 if(told&(1u<<why))return 0;
 told|=1u<<why;return text[why];
}
static std::vector<Item> now,last;
static char const vertex[]=R"(#version 300 es
layout(location=0) in highp vec3 p;
uniform highp vec4 row[3];
void main(){
 highp vec4 q=vec4(p,1.);
 gl_Position=vec4(2.*vec3(dot(row[0],q),dot(row[1],q),dot(row[2],q))-1.,1.);
}
)";
static char const fragment[]="#version 300 es\nvoid main(){}\n";
static char const cutVertex[]=R"(#version 300 es
layout(location=0) in highp vec3 p;
layout(location=1) in highp vec2 t;
uniform highp vec4 row[3];
out highp vec2 uv;
void main(){
 highp vec4 q=vec4(p,1.);
 uv=t;
 gl_Position=vec4(2.*vec3(dot(row[0],q),dot(row[1],q),dot(row[2],q))-1.,1.);
}
)";
static char const cutFragment[]=R"(#version 300 es
precision highp float;
uniform sampler2D picture;
uniform highp float least;
in highp vec2 uv;
void main(){if(texture(picture,uv).a<least)discard;}
)";
// Made when the first such part casts. Without it only these parts are left out.
static bool cutReady(){
 if(st.cutProgram)return true;
 if(st.noCut)return false;
 GLuint p=glCreateProgram();GLint ok=0;
 if(p&&stage(p,GL_VERTEX_SHADER,cutVertex)&&stage(p,GL_FRAGMENT_SHADER,cutFragment)){
  glLinkProgram(p);glGetProgramiv(p,GL_LINK_STATUS,&ok);
 }
 if(ok){st.cutRows=glGetUniformLocation(p,"row[0]");st.cutLeast=glGetUniformLocation(p,"least");}
 if(!ok||st.cutRows<0||st.cutLeast<0){if(p)glDeleteProgram(p);st.noCut=true;return false;}
 st.cutProgram=p;return true;
}
static void release(){
 if(g.handle&&!g.lost){
  if(st.frame)glDeleteFramebuffers(1,&st.frame);
  if(st.map)glDeleteTextures(1,&st.map);
  if(st.vao)glDeleteVertexArrays(1,&st.vao);
  if(st.program)glDeleteProgram(st.program);
  if(st.cutProgram)glDeleteProgram(st.cutProgram);
 }
 st=State{};now.clear();last.clear();
}
static void newFrame(){st.current=false;if(!st.off)why=NotAsked;}
static bool ready(unsigned size){
 if(st.off)return false;
 if(!st.program){
  GLuint p=glCreateProgram();GLint ok=0;
  if(p&&stage(p,GL_VERTEX_SHADER,vertex)&&stage(p,GL_FRAGMENT_SHADER,fragment)){
   glLinkProgram(p);glGetProgramiv(p,GL_LINK_STATUS,&ok);
  }
  if(!ok){if(p)glDeleteProgram(p);st.off=true;why=NoProgram;return false;}
  st.program=p;st.rows=glGetUniformLocation(p,"row[0]");
  glGenVertexArrays(1,&st.vao);glGenFramebuffers(1,&st.frame);
  if(st.rows<0||!st.vao||!st.frame){release();st.off=true;why=NoProgram;return false;}
 }
 if(st.size==size)return true;
 if(size>unsigned(state(GL_MAX_TEXTURE_SIZE))){why=TooLarge;return false;}
 glDrain("shadow map (earlier)"); // an older error must not switch the card map off
 GLint const old=state(GL_TEXTURE_BINDING_2D),fb=state(GL_DRAW_FRAMEBUFFER_BINDING);
 GLint const reader=state(GL_READ_FRAMEBUFFER_BINDING);
 if(st.map)glDeleteTextures(1,&st.map);
 st.map=0;st.size=0;st.fresh=false;
 glGenTextures(1,&st.map);bindPoint(st.map);
 glTexStorage2D(GL_TEXTURE_2D,1,GL_DEPTH_COMPONENT32F,size,size);
 glBindFramebuffer(GL_FRAMEBUFFER,st.frame);
 glFramebufferTexture2D(GL_FRAMEBUFFER,GL_DEPTH_ATTACHMENT,GL_TEXTURE_2D,st.map,0);
 GLenum none=GL_NONE;glDrawBuffers(1,&none);glReadBuffer(GL_NONE);
 bool const ok=glCheckFramebufferStatus(GL_FRAMEBUFFER)==GL_FRAMEBUFFER_COMPLETE;
 glBindFramebuffer(GL_DRAW_FRAMEBUFFER,GLuint(fb));glBindFramebuffer(GL_READ_FRAMEBUFFER,GLuint(reader));
 // The map just deleted may have been bound here; bindTexture then sends 0.
 glBindTexture(GL_TEXTURE_2D,glIsTexture(GLuint(old))?GLuint(old):0);
 GLenum const error=glGetError();
 if(!ok||error!=GL_NO_ERROR){
  std::fprintf(stderr,"SWG WebGL shadow map on the card not available (0x%x)\n",error);
  release();st.off=true;why=NoTexture;return false;
 }
 st.size=size;return true;
}
static bool refused=false; // collect: a mesh could not be used
static bool collect(AkShadow::CardCaster const*c,unsigned n,bool&moving){
 Buffer::sendChanges();
 now.clear();now.reserve(n);refused=true;
 for(unsigned i=0;i<n;i++){
  if(!c[i].vertices||!c[i].indices)return false;
  Buffer&v=*Direct3d9::vertex(*c[i].vertices),&x=Direct3d8::index(*c[i].indices);
  if(!v.ready||!v.id||v.locked||v.d.offsetPosition<0||v.d.offsetOoz>=0||!x.ready||!x.id||x.locked)return false;
  if(!x.rangeKnown&&x.bytes){
   Index a=65535,b=0;auto const*p=reinterpret_cast<Index const*>(x.bytes);
   for(int j=0;j<x.count;j++){a=p[j]<a?p[j]:a;b=p[j]>b?p[j]:b;}
   x.lowest=a;x.highest=b;x.rangeKnown=true;
  }
  Hole hole;
  if(c[i].cut&&(st.noCut||!holeOf(*c[i].cut,v,c[i].blended,hole)))continue; // see-through, or a picture we cannot test
  if(!x.rangeKnown||x.highest>=v.count||x.highest==65535)return false; // 65535 restarts the primitive
  moving|=v.dynamic||x.dynamic;
  Item t;t.hole=hole;t.vb=v.id;t.ib=x.id;t.offset=v.d.offsetPosition;t.stride=v.sz;t.count=x.count;
  if(c[i].count){
   if(c[i].first<0||c[i].first>=x.count||c[i].count<0)return false;
   t.first=c[i].first;t.strip=c[i].strip;t.count=std::min(c[i].count,x.count-t.first);
  }
  if(!t.strip)t.count-=t.count%3;
  for(int j=0;j<12;j++)t.rows[j]=c[i].rows[j];
  if(t.count)now.push_back(t);
 }
 refused=false;return !now.empty();
}
static bool same(){
 if(now.size()!=last.size())return false;
 return std::memcmp(&now[0],&last[0],now.size()*sizeof(Item))==0;
}
static bool draw(AkShadow::CardCaster const*casters,unsigned count,unsigned size){
 bool moving=false;
 if(st.off)return false; // why: from the moment the card map was given up
 if(!primary()){why=NoPicture;return false;}
 if(!collect(casters,count,moving)){why=refused?NotReady:NoCaster;return false;}
 if(!ready(size))return false;
 // Nothing moved and the grid stayed: the map on the card is this frame's map, bit for bit.
 if(st.fresh&&!moving&&same()){++st.kept;return true;}
 GLenum const modes[]={GL_BLEND,GL_DEPTH_TEST,GL_STENCIL_TEST,GL_SCISSOR_TEST,GL_CULL_FACE,GL_POLYGON_OFFSET_FILL};
 GLboolean before[6],z=GL_FALSE;
 for(int i=0;i<6;i++)before[i]=glIsEnabled(modes[i]);
 glGetBooleanv(GL_DEPTH_WRITEMASK,&z);
 GLint const target=state(GL_DRAW_FRAMEBUFFER_BINDING);
 GLint vp[4];glGetIntegerv(GL_VIEWPORT,vp);
 GLint const prog=state(GL_CURRENT_PROGRAM),vao=state(GL_VERTEX_ARRAY_BINDING),array=state(GL_ARRAY_BUFFER_BINDING);
 GLint func=GL_LEQUAL;GLfloat range[2]={0,1},clearAt=1;
#if SWG_GL_STATE
 {auto const&k=GlState::s; // answered from the copy; only an unknown value asks the card
  if(k.depthFunc.known)func=GLint(k.depthFunc.v);else glGetIntegerv(GL_DEPTH_FUNC,&func);
  if(k.depthRange.known){range[0]=k.depthRange.v.a[0];range[1]=k.depthRange.v.a[1];}else glGetFloatv(GL_DEPTH_RANGE,range);
  if(k.clearDepth.known)clearAt=k.clearDepth.v;else glGetFloatv(GL_DEPTH_CLEAR_VALUE,&clearAt);}
#else
 glGetIntegerv(GL_DEPTH_FUNC,&func);glGetFloatv(GL_DEPTH_RANGE,range);glGetFloatv(GL_DEPTH_CLEAR_VALUE,&clearAt);
#endif
 glBindFramebuffer(GL_DRAW_FRAMEBUFFER,st.frame);
 for(int i=0;i<6;i++)toggle(modes[i],i==1);
 glDepthMask(GL_TRUE);glDepthFunc(GL_LESS);glDepthRangef(0.f,1.f);glClearDepthf(1.f);
 glViewport(0,0,GLsizei(size),GLsizei(size));
 glClear(GL_DEPTH_BUFFER_BIT);
 glUseProgram(st.program);glBindVertexArray(st.vao);glEnableVertexAttribArray(0);
 GLuint vb=0,ib=0;
 bool cuts=false,cut=false;
 for(auto const&t:now)cuts|=t.hole.map!=0;
 GLint unit=GL_TEXTURE0,picture=0,sampler=0;
 if(cuts){
  if(!cutReady()){
   size_t n=0;for(auto const&t:now)if(!t.hole.map)now[n++]=t;
   now.resize(n);cuts=false;
  }else{
   unit=state(GL_ACTIVE_TEXTURE);glActiveTexture(GL_TEXTURE0);
   picture=state(GL_TEXTURE_BINDING_2D);sampler=state(GL_SAMPLER_BINDING);glBindSampler(0,0);
  }
 }
 for(auto const&t:now){
  bool const holes=t.hole.map!=0;
  if(holes!=cut){
   cut=holes;glUseProgram(cut?st.cutProgram:st.program);vb=0;
   if(cut)glEnableVertexAttribArray(1);else glDisableVertexAttribArray(1);
  }
  if(t.vb!=vb){
   vb=t.vb;glBindBuffer(GL_ARRAY_BUFFER,vb);
   glVertexAttribPointer(0,3,GL_FLOAT,GL_FALSE,t.stride,reinterpret_cast<void const*>(size_t(t.offset)));
   if(cut)glVertexAttribPointer(1,2,GL_FLOAT,GL_FALSE,t.stride,reinterpret_cast<void const*>(size_t(t.hole.uv)));
  }
  if(cut){glBindTexture(GL_TEXTURE_2D,t.hole.map);glUniform1f(st.cutLeast,t.hole.least);}
  if(t.ib!=ib){ib=t.ib;glBindBuffer(GL_ELEMENT_ARRAY_BUFFER,ib);}
  glUniform4fv(cut?st.cutRows:st.rows,3,t.rows);
  glDrawElements(t.strip?GL_TRIANGLE_STRIP:GL_TRIANGLES,t.count,GL_UNSIGNED_SHORT,reinterpret_cast<void const*>(size_t(t.first)*2));
 }
 if(cuts){
  if(cut)glDisableVertexAttribArray(1);
  glBindTexture(GL_TEXTURE_2D,GLuint(picture));glBindSampler(0,GLuint(sampler));glActiveTexture(GLenum(unit));
 }
 glBindVertexArray(GLuint(vao));glUseProgram(GLuint(prog));glBindBuffer(GL_ARRAY_BUFFER,GLuint(array));
 glBindFramebuffer(GL_DRAW_FRAMEBUFFER,GLuint(target));
 glViewport(vp[0],vp[1],vp[2],vp[3]);glDepthMask(z);glDepthFunc(GLenum(func));
 glDepthRangef(range[0],range[1]);glClearDepthf(clearAt);
 for(int i=0;i<6;i++)toggle(modes[i],before[i]);
 st.draws+=unsigned(now.size());st.fresh=true;last.swap(now);
 return true;
}
}

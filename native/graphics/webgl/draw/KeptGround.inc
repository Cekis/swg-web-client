// Connects KeptGround.h to the renderer. ClientTerrain/keptGround=true switches it on; it is off otherwise.
// A lit ground draw is not sent but becomes a row; everything else, and every ground draw that does not fit, takes the
// usual path. A material goes one way with all its passes, so its layers always meet the depth of their own first layer.
#ifdef SWG_NATIVE_TERRAIN
extern "C" int swg_terrain_kind(const char*,const void*,size_t,const char*,const void*,size_t);
bool swg_ground_texts(std::string&vs,std::string&ps,TerrainOptions44 const&options);
#endif
extern "C" EM_BOOL emscripten_webgl_enable_WEBGL_multi_draw(EMSCRIPTEN_WEBGL_CONTEXT_HANDLE);
extern "C" void glMultiDrawElementsWEBGL(GLenum,GLsizei const*,GLenum,GLvoid const*const*,GLsizei);
namespace Web {
namespace Kept {
bool on=false,dual=false;
int texturesPerFrame=1;
int compareEvery=0;    // check: every so many frames each remembered pass is looked at again; 0 = off
unsigned stale=0;      // remembered passes that no longer matched, since the start
enum Stage{Closed,Asked,Compiling,Open,Broken};
Stage stage=Closed;
TerrainOptions44 options={};
GLuint shaders[2][3]={}; // two programs: vertex, pixel, program
unsigned frame=1,steps=0,since=0; // frame also moves on when a shader or picture changes; steps counts frames only
unsigned taken=0,left=0,unready=0; // draws of the last frame
struct Counter{unsigned taken=0,left=0,unready=0;} now;
std::vector<Tex*> queue;
std::map<unsigned,GLuint> samplers;
// What a pass needs besides the constants. Valid for one frame.
struct Plan {StaticShader const*s=nullptr;int pass=0;unsigned frame=0;bool good=false;KeptGround::Row row;bool writeAlpha=false,dither=false;int uv[4]={};bool pattern=false;}; // pattern: the colour picture has a man-made pattern (GroundPatterns.inc)
std::vector<Plan> plans;
void sendMulti(GLsizei const*counts,int const*offsets,int n){
 static std::vector<GLvoid const*> at;at.resize(n);for(int i=0;i<n;i++)at[i]=reinterpret_cast<GLvoid const*>(size_t(offsets[i]));
 glMultiDrawElementsWEBGL(GL_TRIANGLES,counts,GL_UNSIGNED_SHORT,&at[0],n);
}
// A vertex array of its own: attribute() keeps count of what the shared one reads from a constant buffer.
GLuint array=0;
void go(){GlState::waiting=false;Buffer::sendChanges();if(!array)glGenVertexArrays(1,&array);KeptGround::flush(array);}
// name: file the picture came from; null when it has none or changes by itself.
bool ready(Tex&t,char const*name){
 if(t.wanted==2)return true;
 if(!t.wanted){
  bool const fits=name&&!t.render&&t.type==GL_TEXTURE_2D&&t.writes==t.levels&&(KeptGround::compressed(t.internal)||t.internal==GL_RGBA8);
  if(fits){t.file=name;queue.push_back(&t);}
  t.wanted=fits?1:3;
 }
 return false;
}
#ifdef SWG_NATIVE_TERRAIN
bool describe(StaticShader const&s,int number,Plan&o){
 o.good=false;
 Pair*pair=Direct3d9_ShaderImplementationData::get(s,number);
 if(!pair||!pair->p||!pair->p->m_vertexShader||!pair->p->m_pixelShader||!pair->p->m_pixelShader->m_program)return false;
 Pass const&p=*pair->p;auto&v=*p.m_vertexShader;auto&f=*p.m_pixelShader->m_program;
 auto*vs=static_cast<VS*>(v.m_graphicsData);auto*ps=static_cast<PS*>(f.m_graphicsData);
 if(!vs||!ps||!ps->data)return false;
 if(pair->ground<0){
  pair->ground=0;TerrainOptions44 const&t=ps->terrain;
  // With this one filter and without ground light, one of today's ten programs calculates differently from the others.
  if(t.enabled&&t.landscape&&!(t.filter==5&&!t.ground)&&v.m_text)
   pair->ground=swg_terrain_kind(v.m_fileName.getString(),v.m_text,v.m_textLength,f.m_fileName.getString(),ps->data,ps->length);
 }
 auto const*kind=KeptGround::kindOf(pair->ground);if(!kind)return false;
 if(stage==Closed){options=ps->terrain;stage=Asked;}
 if(memcmp(&options,&ps->terrain,sizeof options))return false;
 // Solid layer without blending, further layers added to the picture.
 bool const add=p.m_alphaBlendEnable&&unsigned(p.m_alphaBlendSource)<11&&unsigned(p.m_alphaBlendDestination)<10&&
   blend[p.m_alphaBlendSource]==GL_ONE&&blend[p.m_alphaBlendDestination]==GL_ONE&&p.m_alphaBlendOperation==0;
 if(p.m_alphaBlendEnable?!add:!p.m_zWrite)return false;
 if(!p.m_zEnable||unsigned(p.m_zCompare)>7||comp[p.m_zCompare]!=GL_LEQUAL||p.m_stencilEnable||(p.m_writeEnable&7)!=7||
    unsigned(p.m_alphaTestFunction)>7)return false;
 o.row.kind=kind->kind;o.row.solid=!p.m_alphaBlendEnable;o.writeAlpha=(p.m_writeEnable&8)!=0;o.dither=p.m_ditherEnable;
 for(int i=0;i<4;i++){uint8 x=uint8(i);if(i<vs->count){x=0;s.getTextureCoordinateSet(vs->tags[i],x);if(x>=8)x=0;}o.uv[i]=x;}
 if(!p.m_pixelShader->m_textureSamplers)return false;
 unsigned seen=0;bool all=true;
 for(auto*sam:*p.m_pixelShader->m_textureSamplers){
  UnitState u;int const at=sam?int(sam->m_textureIndex):-1;
  if(unsigned(at)>=unsigned(kind->textures)||unitState(at,s,*sam,true,ps,u)!=UnitState::Good)return false;
  if(!ready(*u.t,u.file&&!u.file->isDynamic()?u.file->getName():nullptr)){all=false;continue;}
  if(at==0)o.pattern=ps->terrain.patterns&&groundPattern(*u.t,u.file?u.file->getName():nullptr); // a row draws one layer, its colour is unit 0
  auto&q=samplers[u.key];if(!q){glGenSamplers(1,&q);setSampler(q,u);}
  o.row.texture[at]=u.t->place;o.row.sampler[at]=q;seen|=1u<<at;
 }
 if(!all){++now.unready;return false;}
 return o.good=seen==(1u<<kind->textures)-1;
}
Plan const*plan(StaticShader const&s,int number){
 if(plans.empty())plans.resize(4096);
 size_t const at=((reinterpret_cast<size_t>(&s)>>4)*31+number)&4095;Plan&o=plans[at];
 if(o.s!=&s||o.pass!=number||o.frame!=frame){describe(s,number,o);o.s=&s;o.pass=number;o.frame=frame;}
 else if(compareEvery&&steps%unsigned(compareEvery)==0){
  Plan x;describe(s,number,x);
  bool same=x.good==o.good;
  if(same&&x.good){same=x.row.kind==o.row.kind&&x.row.solid==o.row.solid&&x.writeAlpha==o.writeAlpha&&x.dither==o.dither&&!memcmp(x.uv,o.uv,sizeof x.uv)&&x.pattern==o.pattern;
   for(int i=0;i<KeptGround::kindOf(x.row.kind)->textures;i++)same=same&&x.row.texture[i].array==o.row.texture[i].array&&x.row.texture[i].layer==o.row.texture[i].layer&&x.row.sampler[i]==o.row.sampler[i];}
  if(!same){if(!stale++)std::fprintf(stderr,"SWG kept ground: a remembered pass no longer matched its shader\n");x.s=&s;x.pass=number;x.frame=frame;o=x;}
 }
 return o.good?&o:nullptr;
}
#endif
bool link(int which,std::string const&vs,std::string const&ps){
 GLuint*o=shaders[which];o[2]=glCreateProgram();
 for(int i=0;i<2;i++){
  char const*text=(i?ps:vs).c_str();o[i]=glCreateShader(i?GL_FRAGMENT_SHADER:GL_VERTEX_SHADER);
  glShaderSource(o[i],1,&text,nullptr);glCompileShader(o[i]);glAttachShader(o[2],o[i]);
 }
 glLinkProgram(o[2]);return o[2]!=0;
}
bool finish(int which){
 GLuint*o=shaders[which];GLint ok=0;glGetProgramiv(o[2],GL_LINK_STATUS,&ok);
 if(!ok){
  char log[400]="";for(int i=0;i<2&&!log[0];i++)glGetShaderInfoLog(o[i],sizeof log,nullptr,log);
  if(!log[0])glGetProgramInfoLog(o[2],sizeof log,nullptr,log);
  std::fprintf(stderr,"SWG kept ground: program %d refused: %s\n",which,log);
 }
 for(int i=0;i<2;i++)glDeleteShader(o[i]);
 if(!ok){glDeleteProgram(o[2]);return false;}
 return KeptGround::finish(KeptGround::programs[which],o[2]);
}
void open(){
#ifdef SWG_NATIVE_TERRAIN
 if(stage==Asked){
  char const*why="no ground text";std::string vs,ps;bool good=true;
  for(int i=0;i<(dual?2:1)&&good;i++)good=swg_ground_texts(vs,ps,options)&&KeptGround::texts(vs,ps,KeptGround::multiDraw,i==1,why)&&link(i,vs,ps);
  if(!good)std::fprintf(stderr,"SWG kept ground: off, %s\n",why);
  stage=good?Compiling:Broken;since=steps;
 // The browser compiles beside us; asking at once would wait for it.
 }else if(stage==Compiling&&steps-since>=180){
  stage=finish(0)&&(!dual||finish(1))?Open:Broken;
 }
#endif
}
void load(Tex&t){
 KeptGround::TextureClass const kind={t.w,t.h,t.levels,t.internal};
 // Only a new array can run out of memory: ask for errors there in every mode, elsewhere as the other uploads do.
 size_t const before=KeptGround::arrays.size();if(!KeptGround::hasRoom(kind))glDrain("ground texture array");
 KeptGround::Place const place=KeptGround::take(kind);
 if(place.array<0){t.wanted=3;return;} // no memory left for second copies
 Tex::Copy copy;copy.kind=kind;copy.place=place;
 Tex::copy=&copy;Direct3d9::readAgain(t.file.c_str());Tex::copy=nullptr;
 // Another size than before means the file has changed or its budget has: do not mix the two.
 bool const made=KeptGround::arrays.size()==before||glCheckAlways("ground texture array");
 if(!made){auto&a=KeptGround::arrays.back();a.used.assign(a.used.size(),true);KeptGround::limitMegabytes=0;t.wanted=3;return;} // full: no more arrays
 if(copy.wrong||copy.written!=t.levels||!glCheck("ground texture layer")){KeptGround::give(place);t.wanted=3;return;}
 t.place=place;t.wanted=2;
}
}
void keptConfigure(){
#if SWG_GL_STATE && defined(SWG_NATIVE_TERRAIN)
 Kept::on=ConfigFile::getKeyBool("ClientTerrain","keptGround",false);
 if (Kept::on) SwgLive::at("keptGround", Kept::on);
 if(!Kept::on)return;
 Kept::texturesPerFrame=ConfigFile::getKeyInt("ClientTerrain","keptGroundTexturesPerFrame",1);
 Kept::compareEvery=ConfigFile::getKeyInt("ClientTerrain","keptGroundCompare",0);
 KeptGround::limitMegabytes=ConfigFile::getKeyInt("ClientTerrain","keptGroundMegabytes",512);
 KeptGround::multiDraw=ConfigFile::getKeyBool("ClientTerrain","keptGroundJoined",true)&&emscripten_webgl_enable_WEBGL_multi_draw(g.handle);
 KeptGround::multiElements=Kept::sendMulti;
 Kept::dual=emscripten_webgl_enable_extension(g.handle,"WEBGL_blend_func_extended");
 GlState::letGo=Kept::go;
#endif
}
void keptGoAll(){GlState::first();}
void keptForget(){if(Kept::on)++Kept::frame;}
void keptStep(){
 using namespace Kept;
 if(!on){taken=left=unready=0;return;} // kept ground off: report zeros, not the last frame's counts (MEASURING)
 taken=now.taken;left=now.left;unready=now.unready;now={};++frame;++steps;KeptGround::counts={};
 open();
 if(stage==Compiling||stage==Open)for(int i=0;i<texturesPerFrame&&!queue.empty();i++){Tex*t=queue.back();queue.pop_back();load(*t);}
}
void keptReleased(Tex&t){
 if(t.wanted==1){for(auto&q:Kept::queue)if(q==&t){q=Kept::queue.back();Kept::queue.pop_back();break;}}
 else if(t.wanted==2&&g.handle&&!g.lost&&size_t(t.place.array)<KeptGround::arrays.size()){ // after a closed or lost context nothing is left to give back
 GlState::first();KeptGround::give(t.place);}
 t.wanted=0;++Kept::frame;
}
// The context is gone, and every name with it.
void keptLost(){GlState::waiting=false;Kept::array=0;Kept::samplers.clear();Kept::queue.clear();KeptGround::forget();Kept::stage=Kept::Closed;}
void keptRemove(){
 GlState::waiting=false;
 for(auto&a:KeptGround::arrays)glDeleteTextures(1,&a.id);
 if(Kept::array)glDeleteVertexArrays(1,&Kept::array);
 Kept::array=0;
 for(auto&b:KeptGround::blocks)if(b)glDeleteBuffers(1,&b);
 for(auto&s:Kept::samplers)glDeleteSamplers(1,&s.second);
 for(auto&p:KeptGround::programs)if(p.id)glDeleteProgram(p.id);
 Kept::samplers.clear();Kept::queue.clear();KeptGround::forget();Kept::stage=Kept::Closed;Kept::on=false;
}
bool keptTake(GLenum mode,int base,Buffer&ib,int first,int n){
#ifdef SWG_NATIVE_TERRAIN
 using namespace Kept;
 if(!on||mode!=GL_TRIANGLES||!g.scene||g.lost||g.wire||g.planeMask||g.alphaFade||!g.shader||!g.shader->s||stage==Broken)return false;
 Buffer*vb=g.streams[0];if(!vb||g.streams[1]||vb->dynamic||!vb->id||vb->sets<1||vb->sets>4)return false;
 auto const&d=vb->d;if(d.offsetPosition<0||d.offsetOoz>=0||d.offsetNormal<0||d.offsetColor0<0)return false;
#ifdef SWG_GL07_RIVER
 if(River::r.marked)return false;
#endif
 StaticShader const&s=*g.shader->s;Plan const*mine=plan(s,g.pass);
 if(!mine){if(stage!=Closed)++now.left;return false;}
 for(int i=0;i<s.getNumberOfPasses();i++)if(i!=g.pass&&!plan(s,i)){++now.left;return false;}
 if(stage!=Open||(g.target&&!dual)){++now.left;return false;}
 KeptGround::Mesh mesh;mesh.vb=vb->id;ib.refresh();mesh.ib=ib.name();mesh.stride=vb->sz;int const from=base*vb->sz;
 mesh.position=from+d.offsetPosition;mesh.normal=from+d.offsetNormal;mesh.color=from+d.offsetColor0;mesh.sets=vb->sets;
 for(int i=0;i<4;i++){
  if(mine->uv[i]<vb->sets){if(vb->dims[mine->uv[i]]!=2){++now.left;return false;}mesh.uv[i]=from+d.offsetTextureCoordinateSet[mine->uv[i]];}
  else if(i<vb->sets){++now.left;return false;}
 }
 Pass const&p=*Direct3d9_ShaderImplementationData::get(s,g.pass)->p;
 material(s,p);if(mine->pattern)g.ps[6][0]=3.f;lightData(s.obeysLightScale(),s.containsPrecalculatedVertexLighting());
 KeptGround::Around a;memset(&a,0,sizeof a);
 // Alpha is only free where nobody keeps it: the canvas has none.
 a.alpha=g.target!=nullptr;a.writeAlpha=mine->writeAlpha;a.dither=mine->dither;
 a.raster[0]=1.f/g.viewportW;a.raster[1]=-1.f/g.viewportH;a.raster[2]=g.target?-1.f:1.f;a.raster[3]=-1.f;
 memcpy(a.camera,g.vs[0],64);
 if(KeptGround::pending()&&!KeptGround::sameAround(a))go();
 unsigned const c=fogColor(p);float fog[4];for(int i=0;i<3;i++)fog[i]=float(c>>(16-8*i)&255)/255.f;fog[3]=g.fogEnabled?1.f:0.f;
 int const compare=p.m_alphaTestEnable?int(p.m_alphaTestFunction)+1:0,reference=alphaReference(s,p);
 for(int attempt=0;attempt<2;attempt++){
  int const set=KeptGround::findSet(g.vs[0],g.ps[0],fog,compare,reference,1.f);
  if(set>=0&&KeptGround::add(mine->row,set,mesh,ib.offset()/2+first,n)){KeptGround::around=a;GlState::waiting=true;++now.taken;return true;}
  if(!KeptGround::pending())break;
  go();
 }
 ++now.left;
#endif
 return false;
}
}
// 0 draws taken, 1 lit ground draws left to the usual path, 2 passes waiting for textures, 3 textures in the queue, 4 MB of second copies, 5 remembered passes that no longer matched (keptGroundCompare)
extern "C" unsigned swg_kept_ground(int what){
 using namespace Web::Kept;return what==0?taken:what==1?left:what==2?unready:what==3?unsigned(queue.size()):what==4?unsigned(KeptGround::megabytes):stale;
}

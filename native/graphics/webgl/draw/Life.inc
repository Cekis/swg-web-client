// LOST-CARD-02 ([ClientGraphics] restoreCard, default off): the browser took the card away (driver reset, sleep, card full) and gives an
// empty one back. Every name on the card is gone then. Off, or without the direct way of showing pictures (only there does the game return
// to the event loop, and the news arrive), the page is told at once and ends the game (LOST-CARD-01).
//  1. present() notices it. The game stands still there until the card is back, at most WaitMs.
//  2. Every name is forgotten and the context is set up as at the start.
//  3. Shapes come from our memory, pictures from their files, pictures without a file from a copy kept here. What the engine draws itself
//     (screen targets, skin and clothes, bent bodies) it draws again: it hears of it through addDeviceRestoredCallback and swg_card_life().
//  4. If anything of it fails, or the card is lost again within five minutes, the page ends the game.
namespace Web { namespace Life {
enum {WaitMs=20000,AgainMs=300000,ReadMs=5000};
static double last=0,longest=0;static bool ended=false,coming=false;static unsigned life=1;
struct Counts{int shapes=0,read=0,small=0,copies=0,empty=0,failed=0;} counts;
static bool may(){static bool const on=ConfigFile::getKeyBool("ClientGraphics","restoreCard",false);return on&&SwgScreen::direct&&Demand::all.empty();}
}}
bool SwgScreen::restores(){return Web::Life::may();}
namespace Web { namespace Life {
static bool gone(){return EM_ASM_INT({return GLctx.isContextLost()?1:0;})!=0;}
// The events of a worker's canvas come to the worker, not to the page. Without preventDefault the browser never gives the card back.
static void listen(){
 if(!may())return;
 EM_ASM({
  var c=GLctx.canvas;var s=Module['swgLife']=({back:0});
  c.addEventListener('webglcontextlost',function(e){e.preventDefault();s.back=0;});
  c.addEventListener('webglcontextrestored',function(){s.back=1;});
 });
}
static bool back(){return EM_ASM_INT({return Module['swgLife']&&Module['swgLife'].back&&!GLctx.isContextLost()?1:0;})!=0;}
static bool end(bool again,char const*why){
 ended=true;g.lost=true;
 std::fprintf(stderr,"SWG WebGL: the card is lost, the page ends the game (%s)\n",why);
 SwgScreen::tellLost(again?2:0);return false;
}
static void forgetNames(){
 std::vector<Buffer*> rests;
 for(Buffer*b=Buffer::living;b;b=b->after)if(b->bend){Bend&s=*b->bend;if(s.rest)rests.push_back(s.rest);s.rest=nullptr;s.joints=s.pose=0;s.on=s.missing=s.chosen=false;s.seen=0;}
 for(Buffer*b:rests)b->release();
 for(Buffer*b=Buffer::living;b;b=b->after){
  b->id=b->layout=b->layoutKey=b->layoutIndices=b->sideLayout=0;b->layoutChanges=0;b->young=-1;b->empty=false;
  if(b->sent||b->bend)b->ready=false; // only the card had it: the engine sends it again
 }
 youngBuffers.clear();Room::emptied.clear();Room::young.clear();Room::suspects.clear();
 for(GLuint&n:Room::neutral)n=0;
 Room::ready=false;Room::reduced=0;Room::counts.blank=0;Room::poorOnes.clear();Room::credit=0;Room::inVain=false;Room::held=Room::spent=0;Room::fresh=nullptr;
 ++Knowing::look;
 for(Tex*t=Tex::living;t;t=t->after){
  if(t->missing)t->valid=true; // the old card had refused it; the new one is asked again
  t->there=t->blurred=false;t->poor=0;t->again=0; // composed stays: the engine composes it again before the next picture
  t->id=t->fbo=t->depthBuffer=0;t->fboKey=-1;t->dw=t->dh=0;t->card=0;t->cut=0;t->young=-1;t->wanted=0;t->place=KeptGround::Place();
  t->borrowed=t->missing=t->suspect=false;t->tries=0;t->tried=0;++t->changes;
 }
 cardBytes.now=0;cardBytes.count=0;
 for(Direct3d9_ShaderImplementationData*i=Direct3d9_ShaderImplementationData::living;i;i=i->after)
  for(Pair&a:i->passes){Pair n;n.p=a.p;n.reads=a.reads;n.ground=a.ground;a=n;}
}
static void drop(){
 keptLost();
 g.lost=true;g.scene=false;g.shader=nullptr;clearBuffers();g.target=nullptr;
#ifdef SWG_GL07_RIVER
#ifdef SWG_GL07_RIVER_DEPTH
 River::Depth::State const was=River::Depth::d;
#endif
 River::release(true);River::install();
#ifdef SWG_GL07_RIVER_DEPTH
 River::Depth::d.approved=was.approved;memcpy(River::Depth::d.horizon,was.horizon,sizeof was.horizon);
#endif
#endif
#ifdef SWG_CONTACT
 Contact::Card::release();Contact::release(); // not remove(): the settings stay
#endif
 Primary::drop(true);Primary::m.broken=false;Primary::m.samples=-1;Gamma::release(true);
#if defined(SWG_GRADE_PROVIDER)
 Grade::Atmosphere const sky=Grade::sky;gradeDrop(true);Grade::sky=sky;
#else
 gradeDrop(true);
#endif
 forgetResources();ParticleForm::plane=0;Layouts::forget();dropPoses(true);
 g.vao=g.quad=g.remap=0;g.quadCount=0;fromBuffer=0;depthChanges++;
#ifdef SWG_TRANSFER_PRESENT
 gate.forget();
#endif
 forgetNames();GlState::forget();
 callbacks(g.lostList);
}
// The copies of pictures that have no file.
void copy(Tex&t,GLenum target,int m,int x,int y,int z,int w,int h,int d,GLenum component,void const*data,size_t bytes){
 if(!t.copies)return;
 size_t all=bytes;Part*to=nullptr;
 bool const whole=!x&&!y&&!z&&w==mipDim(t.w,m)&&h==mipDim(t.h,m)&&(t.type!=GL_TEXTURE_3D||d==mipDim(t.d,m));
 for(size_t i=0;i<t.parts.size();){
  Part&p=t.parts[i];bool const same=p.target==target&&p.m==m;
  if(same&&p.x==x&&p.y==y&&p.z==z&&p.w==w&&p.h==h&&p.d==d){if(++p.times>16){noCopy(t);return;}to=&p;++i;continue;}
  if(same&&whole){t.parts.erase(t.parts.begin()+i);to=nullptr;i=0;continue;}
  all+=p.bytes.size();++i;
 }
 if(all>16*1024*1024||t.parts.size()>=256){noCopy(t);return;} // changes all the time, or is too much: whoever writes it does so again
 if(!to){t.parts.push_back(Part());to=&t.parts.back();}
 else if(to!=&t.parts.back()){Part p;std::swap(p,*to);t.parts.erase(t.parts.begin()+(to-&t.parts[0]));t.parts.push_back(Part());std::swap(t.parts.back(),p);to=&t.parts.back();}
 to->target=target;to->m=m;to->x=x;to->y=y;to->z=z;to->w=w;to->h=h;to->d=d;to->component=component;
 to->bytes.assign(static_cast<unsigned char const*>(data),static_cast<unsigned char const*>(data)+bytes);
}
void noCopy(Tex&t){t.copies=false;std::vector<Part>().swap(t.parts);}
static void parts(Tex&t){
 glBindTexture(t.type,t.id);
 for(Part const&p:t.parts){
  if(t.compressed)glCompressedTexSubImage2D(p.target,p.m,p.x,p.y,p.w,p.h,t.internal,GLsizei(p.bytes.size()),&p.bytes[0]);
  else if(t.type==GL_TEXTURE_3D)glTexSubImage3D(p.target,p.m,p.x,p.y,p.z,p.w,p.h,p.d,GL_RGBA,p.component,&p.bytes[0]);
  else glTexSubImage2D(p.target,p.m,p.x,p.y,p.w,p.h,GL_RGBA,p.component,&p.bytes[0]);
 }
}
// Its levels of 64 texels and less, from memory (Room.inc keeps them).
static bool small(Tex&t){
 int const base=Room::baseOf(t);size_t all=0;
 for(int m=base;m<t.levels;m++)all+=t.compressed?size_t(pitch(t.format,mipDim(t.w,m)))*rows(t.format,mipDim(t.h,m)):size_t(4)*mipDim(t.w,m)*mipDim(t.h,m);
 if(t.type!=GL_TEXTURE_2D||t.small.empty()||t.small.size()!=all||t.internal==GL_RGBA16F||t.internal==GL_RGBA32F)return false;
 Room::setCut(t,base);t.storage(false);Room::grown(t);size_t at=0;
 for(int m=base;m<t.levels;m++){
  int const w=mipDim(t.w,m),h=mipDim(t.h,m);size_t const n=t.compressed?size_t(pitch(t.format,w))*rows(t.format,h):size_t(4)*w*h;
  if(t.compressed)glCompressedTexSubImage2D(GL_TEXTURE_2D,m-base,0,0,w,h,t.internal,GLsizei(n),&t.small[at]);
  else glTexSubImage2D(GL_TEXTURE_2D,m-base,0,0,w,h,GL_RGBA,GL_UNSIGNED_BYTE,&t.small[at]);
  at+=n;
 }
 return true;
}
static bool recent(Tex const*a,Tex const*b){return a->seen!=b->seen?a->seen>b->seen:a->w*a->h>b->w*b->h;}
static void pictures(double const start){
 std::vector<Tex*> files;counts=Counts();
 for(Tex*t=Tex::living;t;t=t->after){
  if(t->later||t->levels<1||t->format==TF_Count||(!t->valid&&t->filed<0))continue; // never was one
  t->valid=true;
  if(t->filed>=0){files.push_back(t);if(t->cut||small(*t))++counts.small;else Room::blank(*t);continue;}
  t->storage(false);Room::grown(*t); // refused storage is found at the next question, and these are made again (Room.inc)
  if(t->copies&&!t->parts.empty()){parts(*t);++counts.copies;}
  else if(!t->render&&t->writes)++counts.empty;
 }
 std::sort(files.begin(),files.end(),recent);
 for(Tex*t:files){
  bool const plain=t->type==GL_TEXTURE_2D&&t->cut<t->levels; // a small version is there; it can wait until it is seen
  if(!t->cut)continue;
  if(plain&&(t->seen+120<Room::frame||emscripten_get_now()-start>ReadMs))continue;
  if(Room::again(*t,0)){++counts.read;}else ++counts.failed;
 }
 coming=Room::reduced>0;
}
// Afterwards: those that are drawn and still small, the smallest first, some in each picture.
static void more(){
 if(!coming)return;
 if(Room::careful){coming=false;return;} // no room for all of them: Room.inc sees to it
 if(!Room::reduced){coming=false;std::fprintf(stderr,"SWG WebGL: all pictures are back\n");return;}
 double const start=emscripten_get_now();
 for(int i=0;i<8&&emscripten_get_now()-start<4;i++){
  Tex*t=nullptr;
  for(Tex*x:Room::files)if(x->cut&&x->seen+2>=Room::frame&&x->tries<3&&(!x->tried||Room::frame-x->tried>=120)&&(!t||x->card<t->card))t=x;
  if(!t)return;
  if(!Room::again(*t,0))t->tried=Room::frame;
 }
}
static bool recover(){
 double const start=emscripten_get_now();bool const again=last&&start-last<AgainMs;
 last=start;
 if(again)return end(true,"again within five minutes");
 SwgScreen::tellLost(1);
 drop();
 while(!back()){
  if(emscripten_get_now()-start>WaitMs)return end(false,"it did not come back");
  if(!swg_frame_nap())return end(false,"the game thread cannot pause");
 }
 double const given=emscripten_get_now();
 g.lost=false;while(glGetError()!=GL_NO_ERROR&&!gone()){}
 openContext();emscripten_webgl_enable_extension(g.handle,"KHR_parallel_shader_compile");
 auto const mistakes=g.errors;
 bool const kept=Kept::on;if(kept)keptConfigure();
 Room::configure();
 emscripten_set_canvas_element_size(SWG_CANVAS,g.width,g.height);
 Primary::sync();resetViewport(g.width,g.height);
 for(Buffer*b=Buffer::living;b;b=b->after)
  if(!b->locked&&b->bytes&&b->count>0&&b->sz&&!b->sent&&!b->bend&&(!b->dynamic||!b->slice.serial)){b->ownStorage(b->count);b->ready=true;++counts.shapes;}
 int const shapes=counts.shapes;pictures(given);counts.shapes=shapes;
#ifdef SWG_GL07_RIVER_DEPTH
 if(River::Depth::d.approved)River::Depth::d.candidate=River::Depth::d.approved->id;
#endif
 glBindVertexArray(g.vao);clear(true,0xff000000,true,1,true,0);
 glCheckFrame("the card was filled again");
 if(gone())return end(true,"again while it was filled");
 if(g.errors!=mistakes)return end(false,"it could not be filled again");
 ++life;g.reset=true;callbacks(g.restoreList);
 double const now=emscripten_get_now();if(now-start>longest)longest=now-start;
 std::fprintf(stderr,"SWG WebGL: the card is back after %.0f ms and filled in %.0f ms: %d shapes, %d pictures read, %d small for now, %d from copies, %d written again by the engine, %d not read\n",
  given-start,now-given,counts.shapes,counts.read,Room::reduced,counts.copies,counts.empty,counts.failed);
 SwgScreen::tellLost(3);return true;
}
// At the end of present(). False: the picture is lost.
static bool after(){
 if(ended){swg_frame_yield();return false;} // the page ends the threads; until then don't spin
 if(!g.lost&&gone())return may()?recover():true; // not wanted: send() has told the page
 more();return true;
}
}}
// Rises when the card was filled again: what the engine had sent only to the card must be sent once more.
extern "C" unsigned swg_card_life(){return Web::Life::life;}
extern "C" EMSCRIPTEN_KEEPALIVE double swg_gl_restored(int what){return what==0?double(Web::Life::life-1):what==1?Web::Life::longest:what==2?double(Web::Room::reduced):0;}

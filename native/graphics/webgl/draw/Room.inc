// The card refused storage for a picture. This is for all pictures that Demand.inc doesn't look after, so for every one with the normal
// settings. Until now such a picture stayed empty for good, and its data went to address 0 (Textures.inc, lockNowhere).
//  1. Unused pictures give room, the largest first: they keep their levels of 64 texels and less, and come back when they are drawn. Those
//     levels also wait in the program's memory, so this reads no file.
//  2. The refused one is tried again; still refused, it starts at a smaller level, in the worst case with one colour.
//  3. Later, as soon as there is room, it is read again with all levels, one picture in a frame. Is there none, the largest in view give a level.
// A question for errors stops the game until the graphics process has caught up. So before the first refusal nobody asks at each picture:
// the check after a shown picture (Common.h) finds it, and everything made since the last good answer is made small at once and read again.
#include <algorithm>
namespace Web { namespace Room {
static bool ready=false;               // careful: refused once; from then on the card is asked at each new picture
static double most=0;                  // about what the card holds, 0: not known
static unsigned lastRefused=0,lastRaised=0,wait=1800;
static std::vector<Tex*> files,young,suspects; // pictures that can be read again; made since the last good answer; possibly empty
static std::vector<Buffer*> emptied;
static int reduced=0;static Tex*fresh=nullptr;static bool reading=false;static int readCut=0;
static GLuint neutral[3]={};
struct Counts{unsigned refused=0,given=0,back=0,blank=0,lines=0;double givenBytes=0,longest=0;bool told=false;} counts;
static double bytesFrom(Tex const&t,int c){return c>=t.levels?0.:double(textureBytes(t.type,t.internal,t.format,t.compressed,mipDim(t.w,c),mipDim(t.h,c),mipDim(t.d,c),t.levels-c));}
static double onCard(){return double(cardBytes.now)+KeptGround::megabytes*1048576.;}
static bool untouched(Tex const&t){return t.writes==t.levels*(t.type==GL_TEXTURE_CUBE_MAP?6:1);} // still exactly the picture of its file
static int baseOf(Tex const&t){
 int s=0;if(t.type==GL_TEXTURE_3D)return 0;
 while(s+1<t.levels&&((t.w>t.h?t.w:t.h)>>s)>64&&(t.w>>(s+1))>=4&&(t.h>>(s+1))>=4)++s;
 return s;
}
static void asked(bool full);
static void configure(){
 if(ready)return;ready=true;if(!cardAsked)cardAsked=asked;
 GLenum const kinds[3]={GL_TEXTURE_2D,GL_TEXTURE_CUBE_MAP,GL_TEXTURE_3D};unsigned char const grey[4]={128,128,128,255};
 glGenTextures(3,neutral); // made now, while there is room
 for(int i=0;i<3;i++){
  glBindTexture(kinds[i],neutral[i]);glTexParameteri(kinds[i],GL_TEXTURE_MIN_FILTER,GL_NEAREST);glTexParameteri(kinds[i],GL_TEXTURE_MAX_LEVEL,0);
  if(i==2){glTexStorage3D(kinds[i],1,GL_RGBA8,1,1,1);glTexSubImage3D(kinds[i],0,0,0,0,1,1,1,GL_RGBA,GL_UNSIGNED_BYTE,grey);continue;}
  glTexStorage2D(kinds[i],1,GL_RGBA8,1,1);
  for(int k=0;k<(i?6:1);k++)glTexSubImage2D(i?GL_TEXTURE_CUBE_MAP_POSITIVE_X+k:kinds[i],0,0,0,1,1,GL_RGBA,GL_UNSIGNED_BYTE,grey);
 }
}
static bool proved(){ // no refusal among the calls since the last question
 bool good=true;for(int i=0;i<8;i++){if(!glGetError())break;good=false;}return good;
}
static void note(){
 double const fits=onCard()*.95;if(most<=0||fits<most)most=fits;
 if(careful&&wait<14400)wait*=2; // asking for more every half minute was in vain: less often
 careful=cardFull=true;lastRefused=lastRaised=frame;++counts.refused;counts.told=false;
}
static void say(Tex const&t,char const*what){
 if(++counts.lines>40&&counts.lines%100)return;
 bool const one=t.cut>=t.levels;
 std::fprintf(stderr,"SWG WebGL: the card refused a picture of %d x %d (%s); %s %d x %d. In use %.0f MB, refused %u, unused ones made small %u (%.0f MB)\n",
  t.w,t.h,t.file.empty()?"no file":t.file.c_str(),what,one?1:mipDim(t.w,t.cut),one?1:mipDim(t.h,t.cut),onCard()/1048576.,counts.refused,counts.given,counts.givenBytes/1048576.);
}
static void setCut(Tex&t,int c){reduced+=(c>0)-(t.cut>0);counts.blank+=(c>=t.levels)-(t.cut>=t.levels);t.cut=c;}
static void takeOut(std::vector<Tex*>&v,Tex*t){for(size_t i=0;i<v.size();i++)if(v[i]==t){v[i]=v.back();v.pop_back();return;}}
static void grown(Tex&t){if(t.young<0){cardNew=true;t.young=int(young.size());young.push_back(&t);}}
static void leave(Tex&t){
 if(t.young>=0){young.back()->young=t.young;young[t.young]=young.back();young.pop_back();t.young=-1;}if(t.suspect)takeOut(suspects,&t);
 if(t.filed<0)return;
 setCut(t,0);files.back()->filed=t.filed;files[t.filed]=files.back();files.pop_back();t.filed=-1;
}
static void take(void*to,Texture&v){
 Tex&t=*static_cast<Tex*>(to),*x=texture(v);
 if(!x||x!=fresh)return;
 bool const there=proved(); // also when the storage is only made as it is written
 if(x->missing||!there){taken=2;return;}
 if(!x->valid||x->w!=t.w||x->h!=t.h||x->d!=t.d||x->levels!=t.levels||x->type!=t.type||x->internal!=t.internal||!untouched(*x))return;
 std::swap(t.id,x->id);std::swap(t.card,x->card);std::swap(t.borrowed,x->borrowed);
 for(int i=0;i<6;i++){memcpy(t.first[i],x->first[i],4);t.representative[i]=x->representative[i];}
 setCut(t,readCut);x->cut=0;++t.changes;t.valid=true;t.missing=false;taken=1;if(t.small.empty())t.small.swap(x->small);
}
// Reads the picture's file again, from level c on. False: refused (taken 2), or the file can't be read (0); then it stays as it is.
static bool again(Tex&t,int const c){
 taken=0;if(reading||t.filed<0||t.active||!g.handle||g.lost)return false;
 glDrain("texture (earlier)");
 reading=true;readCut=c;fresh=nullptr;taken=0;
 Direct3d9::readAgain(t.file.c_str(),take,&t);
 reading=false;fresh=nullptr;
 if(taken==2)note();
 if(taken==0&&t.tries<100)++t.tries;
 return taken==1;
}
static void blank(Tex&t){ // nothing of it on the card
 if(t.id&&!t.borrowed)glDeleteTextures(1,&t.id);
 if(t.card){cardBytes.now-=t.card;cardBytes.count--;t.card=0;}
 t.id=neutral[t.type==GL_TEXTURE_CUBE_MAP?1:t.type==GL_TEXTURE_3D?2:0];t.borrowed=true;t.valid=true;t.missing=false;setCut(t,t.levels);++t.changes;
}
// Called for each level as it goes to the card. Only complete rows of levels count (whole()).
static void keep(Tex&t,int m,void const*data,size_t bytes){
 if(t.type!=GL_TEXTURE_2D)return;
 int const base=baseOf(t);if(m<base)return;
 if(m==base)t.small.clear();
 if(t.small.empty()&&m==base){size_t all=0;for(int k=base;k<t.levels;k++)all+=t.compressed?size_t(pitch(t.format,mipDim(t.w,k)))*rows(t.format,mipDim(t.h,k)):size_t(4)*mipDim(t.w,k)*mipDim(t.h,k);t.small.reserve(all);}
 t.small.insert(t.small.end(),static_cast<unsigned char const*>(data),static_cast<unsigned char const*>(data)+bytes);
}
// Down to its small levels, without the file.
static void shrink(Tex&t){
 int const base=baseOf(t);size_t all=0;
 for(int m=base;m<t.levels;m++)all+=t.compressed?size_t(pitch(t.format,mipDim(t.w,m)))*rows(t.format,mipDim(t.h,m)):size_t(4)*mipDim(t.w,m)*mipDim(t.h,m);
 blank(t); // its room is needed first
 if(t.small.size()!=all||t.type!=GL_TEXTURE_2D||t.internal==GL_RGBA16F||t.internal==GL_RGBA32F)return;
 t.id=0;t.borrowed=false;setCut(t,base);t.storage(true);
 size_t at=0;
 for(int m=base;m<t.levels&&!t.missing;m++){
  int const w=mipDim(t.w,m),h=mipDim(t.h,m);size_t const n=t.compressed?size_t(pitch(t.format,w))*rows(t.format,h):size_t(4)*w*h;
  if(t.compressed)glCompressedTexSubImage2D(GL_TEXTURE_2D,m-base,0,0,w,h,t.internal,GLsizei(n),&t.small[at]);
  else glTexSubImage2D(GL_TEXTURE_2D,m-base,0,0,w,h,GL_RGBA,GL_UNSIGNED_BYTE,&t.small[at]);
  at+=n;
 }
 if(t.missing||!proved())blank(t);
}
static bool larger(Tex const*a,Tex const*b){return a->card>b->card;}
// Unused pictures give room, the largest first: not drawn for ten seconds, then for two.
static double giveRoom(double const need){
 if(!g.handle||g.lost)return 0;
 double got=0;int n=0;
 for(int unseen=600;unseen>=120&&got<need&&n<64;unseen-=480){
  std::vector<Tex*> some;
  for(Tex*t:files)if(t->card>=65536&&!t->suspect&&!t->active&&!t->whole&&t->tries<3&&t->seen+unsigned(unseen)<frame&&t->cut<baseOf(*t)&&untouched(*t))some.push_back(t);
  std::sort(some.begin(),some.end(),larger);
  for(size_t i=0;i<some.size()&&got<need&&n<64;i++,n++){
   double const had=double(some[i]->card);
   shrink(*some[i]);
   got+=had-double(some[i]->card);++counts.given;
  }
 }
 counts.givenBytes+=got;return got;
}
// It has no storage: room first, then again, then smaller.
static void help(Tex&t){
 note();
 if(giveRoom(2*bytesFrom(t,0))>0)t.storage(true);
 if(!t.missing){say(t,"others gave room, it has");return;}
 if(t.filed>=0){
  int const base=baseOf(t);
  for(int c=1;c<=base&&t.missing;c++){setCut(t,c);t.storage(true);}
  if(t.missing)blank(t);
 }
 say(t,t.filed>=0?"for now it has":"tried again when it is written, it needs");
}
static TextureGraphicsData*create(Texture const&v,TextureFormat const*formats,int n,GLenum type){
 configure();
 Tex*t=new Tex(v.getWidth(),v.getHeight(),v.getDepth(),v.getMipmapLevelCount(),type,v.isRenderTarget(),formats,n,reading?readCut:0,true);
 t->order=t->id;t->seen=frame;
 if(reading){fresh=t;return t;}
 if(!t->valid&&!t->missing)return t; // not a question of room
 char const*name=v.getName();
 if(name&&*name&&!v.isDynamic()&&!t->render){t->file=name;t->filed=int(files.size());files.push_back(t);}
 if(t->missing){help(*t);t->order=t->id;}
 else if(careful&&onCard()*.97>most)most=onCard()*.97; // confirmed: it holds more than was known
 if(t->valid&&!t->borrowed)grown(*t);
 return t;
}
// Written or drawn into by something else than its file, or drawn into a picture that stays: all levels now.
static void need(Tex&t){
 if(!t.cut||reading||(t.tried&&frame-t.tried<120))return;
 t.tried=frame;double const more=bytesFrom(t,0)-double(t.card);
 if(most>0&&onCard()+more>most)giveRoom(more);
 if(!again(t,0)&&taken==2&&giveRoom(2*more)>0)again(t,0);
}
static void retry(Tex&t){ // no file: when it is written or drawn into next time
 if(reading||!t.missing||(t.tried&&frame-t.tried<30))return;
 t.tried=frame;t.storage(true);if(t.missing){note();if(giveRoom(2*bytesFrom(t,0))>0)t.storage(true);}
}
// The answer to a question on behalf of everything since the last one.
static void asked(bool const full){
 cardNew=false;
 if(!full){
  if(young.empty()&&youngBuffers.empty())return;
  for(Tex*t:young)t->young=-1;for(Buffer*b:youngBuffers)b->young=-1;
 }else{
  note();int composed=0;
  for(Tex*t:young){t->young=-1;if(t->writes>=1000)++composed;if(t->filed>=0&&untouched(*t)&&!t->suspect){t->suspect=true;suspects.push_back(t);}}
  for(Buffer*b:youngBuffers){b->young=-1;if(!b->empty){b->empty=true;emptied.push_back(b);}}
  if(++counts.lines<=40||!(counts.lines%100))std::fprintf(stderr,"SWG WebGL: the card refused storage; %.0f MB are in use. %d pictures and %d shapes made since the last answer are sent again\n",onCard()/1048576.,int(suspects.size()),int(emptied.size()));
  // Clothes and skin, composed on the card: no file to read. They are composed again when the person is seen at another size or changes clothes.
  if(composed&&counts.lines<=40)std::fprintf(stderr,"SWG WebGL: %d composed pictures of people were made in this time and may be empty until they are composed again\n",composed);
 }
 young.clear();youngBuffers.clear();
}
static void forget(Buffer*b){for(size_t i=0;i<emptied.size();i++)if(emptied[i]==b){emptied[i]=emptied.back();emptied.pop_back();return;}}
static bool sooner(Tex const&a,Tex const&b){ // of two small ones in view
 if(a.whole!=b.whole)return a.whole;
 bool const x=a.cut>=a.levels,y=b.cut>=b.levels;return x!=y?x:a.card<b.card;
}
static double rest=0; // after a slow disk the next one waits, so that at most a fifth of the time goes there
static void work(double const start){
 if(!emptied.empty()||!suspects.empty()){ // these may be empty on the screen now
  double need=0;for(Tex*t:suspects)need+=double(t->card);giveRoom(need<64e6?need:64e6);
  std::vector<Buffer*> some;some.swap(emptied);
  for(Buffer*b:some){b->empty=false;if(b->bytes&&b->id&&b->count>0&&!b->dynamic)b->ownStorage(b->count);}
  while(!suspects.empty()){Tex*t=suspects.back();suspects.pop_back();t->suspect=false;shrink(*t);say(*t,"for now it has");}
  return;
 }
 if(!reduced){if(!counts.told&&frame-lastRefused>=120){counts.told=true;std::fprintf(stderr,"SWG WebGL: all pictures have all their levels again, %.0f MB are in use\n",onCard()/1048576.);}return;}
 if(frame-lastRefused<60||start<rest)return;
 if(frame-lastRaised>=wait){most*=1.1;lastRaised=frame;} // there may be more room by now
 Tex*t=nullptr; // drawn and small, the smallest first
 for(Tex*x:files)if(x->cut&&x->seen+2>=frame&&x->tries<3&&(!x->tried||frame-x->tried>=120)&&(!t||sooner(*x,*t)))t=x;
 if(!t)return;
 double const more=bytesFrom(*t,0)-double(t->card);
 if(onCard()+more>most)giveRoom(more);
 int const base=baseOf(*t);
 int c=0;while(c<t->cut&&onCard()+bytesFrom(*t,c)-double(t->card)>most)++c;
 if(c>base)c=t->cut;
 if(c==t->cut){ // everything on the card is in view: the largest gives a level if it stays larger than this one becomes
  int const up=t->cut>base?base:t->cut-1;Tex*big=nullptr;
  for(Tex*x:files)if(x!=t&&!x->whole&&!x->active&&x->tries<3&&x->cut<baseOf(*x)&&untouched(*x)&&(!big||x->card>big->card))big=x;
  if(!big||double(big->card)<=4.1*bytesFrom(*t,up)){t->tried=frame;return;}
  if(!again(*big,big->cut+1))t->tried=frame;
  return;
 }
 if(again(*t,c)){if(!t->cut){++counts.back;wait=1800;}t->tried=0;grown(*t);}else t->tried=frame;
}
static void step(){ // the picture has been handed over
 ++frame;
 if(!careful||!g.handle||g.lost||Tex::copy)return;
 double const start=emscripten_get_now();work(start);
 double const ms=emscripten_get_now()-start;if(ms>4)rest=start+5*ms;if(ms>counts.longest)counts.longest=ms;
}
// One with nothing on the card gets the colour of its last level, if there is room for one texel.
static void colour(Tex&t,TextureFormat const f,unsigned char const*data){
 if(!t.borrowed||t.type!=GL_TEXTURE_2D)return;
 unsigned char c[4];if(bc(f))block(f,data,c,1,1,1);else if(!decode(f,data,1,1,1,c))return;
 glDrain("texture (earlier)");GLuint id=0;glGenTextures(1,&id);glBindTexture(GL_TEXTURE_2D,id);glTexStorage2D(GL_TEXTURE_2D,1,GL_RGBA8,1,1);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAX_LEVEL,0);
 glTexSubImage2D(GL_TEXTURE_2D,0,0,0,1,1,GL_RGBA,GL_UNSIGNED_BYTE,c);
 if(proved()){t.id=id;t.borrowed=false;++t.changes;}else glDeleteTextures(1,&id);
}
}}
// 0 refusals, 1 unused pictures made small, 2 made whole again, 3 small now, 4 of them with one colour, 5 the limit in MB (0: not known), 6 MB given,
// 7 longest work of one frame in ms, 8 drawn in the last picture with fewer levels than the file has.
extern "C" EMSCRIPTEN_KEEPALIVE double swg_gl_room(int what){
 using namespace Web::Room;
 switch(what){case 0:return counts.refused;case 1:return counts.given;case 2:return counts.back;case 3:return reduced;case 4:return counts.blank;case 5:return most/1048576.;case 6:return counts.givenBytes/1048576.;case 7:return counts.longest;
  case 8:{int n=0;for(Web::Tex*t:files)if(t->cut&&t->seen+2>=frame)++n;return n;}}
 return 0;
}

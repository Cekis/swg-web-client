// R5-CLOSEUP: [NextGen/Materials] closeupLayer, default off. texture/closeup/closeup.tab says which colour texture gets which
// repeating material. The program parts are in program/closeup.inc; units 13 (colour) and 14 (relief) are free in all of them.
//   closeup 1
//   m <material>                                    files texture/closeup/<material>.dds and <material>_n.dds
//   t <texture> <material> uv|plane <a> <b> <colour> <relief>
// uv: whole repeats per texture-coordinate unit, so pieces that meet at a whole coordinate meet in the layer too.
// plane: metres per repeat on the planes of the object, for textures with uneven coordinates.
namespace Closeup {
bool on=false;
GLuint sampler=0;
struct Material{char const*name;Texture const*map[2];char state;double since;}; // state 0 not asked for, 1 on its way, 2 colour in, 3 ready, -1 absent
struct Row{char const*name;short material;float v[4];};
static std::vector<Material> materials;static std::vector<Row> rows;static unsigned char*text=nullptr;
static double lastRead=0;
static bool before(Row const&a,Row const&b){return strcasecmp(a.name,b.name)<0;}
static void drop(){
 for(size_t i=0;i<materials.size();i++)for(auto const*&t:materials[i].map)if(t){t->release();t=nullptr;}
 materials.clear();rows.clear();delete[]text;text=nullptr;on=false;
}
static bool parse(char*at){
 bool first=true;
 for(char*line=at;line&&*line;){
  char*end=strchr(line,'\n');if(end)*end++=0;
  char*f[9]={};int n=0;
  for(char*p=strtok(line," \t\r");p&&n<9;p=strtok(nullptr," \t\r"))f[n++]=p;
  line=end;
  if(!n||f[0][0]=='#')continue;
  if(first){if(n!=2||strcmp(f[0],"closeup")||strcmp(f[1],"1"))return false;first=false;continue;}
  if(!strcmp(f[0],"m")&&n==2){Material const m={f[1],{nullptr,nullptr},0,0};materials.push_back(m);continue;}
  if(strcmp(f[0],"t")||n!=8)return false;
  Row r={f[1],-1,{}};
  for(size_t i=0;i<materials.size();i++)if(!strcmp(materials[i].name,f[2]))r.material=short(i);
  for(int i=0;i<4;i++)r.v[i]=float(atof(f[4+i]));
  bool const plane=!strcmp(f[3],"plane");
  if(r.material<0||(!plane&&strcmp(f[3],"uv"))||!(r.v[0]>0)||!(r.v[1]>0)||!(r.v[2]>=0)||!(r.v[3]>=0))return false;
  if(plane){r.v[0]=-r.v[0];r.v[1]=0;}
  rows.push_back(r);
 }
 return !first&&rows.size()<32767;
}
void configure(){
 on=false;
 if(ConfigFile::getKeyBool("NextGen/Materials","closeupLayer",false)&&ConfigFile::getKeyBool("NextGen/Materials","remasterBump",false)){
  char const*const name="texture/closeup/closeup.tab";
  AbstractFile*f=TreeFile::exists(name)?TreeFile::open(name,AbstractFile::PriorityData,true):nullptr;
  if(f){
   static bool hooked=false;if(!hooked){hooked=true;TextureList::addCleanupCallbackFunction(drop);}
   drop();
   int const n=f->length();unsigned char*bytes=f->readEntireFileAndClose();delete f;
   if(bytes&&n>0){text=new unsigned char[size_t(n)+1];memcpy(text,bytes,size_t(n));text[n]=0;}
   delete[]bytes;
   if(text&&parse(reinterpret_cast<char*>(text))){std::sort(rows.begin(),rows.end(),before);on=true;}
   else{drop();fprintf(stderr,"SWG closeup: %s is not readable, layer off\n",name);}
  }
 }
 swg_material_closeup(on);
}
static bool usable(Texture const*v){Tex*t=v?texture(*v):nullptr;return t&&t->valid&&!t->active&&t->type==GL_TEXTURE_2D&&t!=g.target;}
// At most one file per 30 ms, asked for 100 ms ahead, then half a second of fading in.
static float arrive(Material&m,double now){
 if(m.state==3){float const f=float((now-m.since)/500.);return f<1.f?f:1.f;}
 if(m.state<0)return 0;
 char name[2][256];
 for(int i=0;i<2;i++)snprintf(name[i],sizeof name[i],"texture/closeup/%s%s.dds",m.name,i?"_n":"");
 if(!m.state){
  if(!TreeFile::exists(name[0])||!TreeFile::exists(name[1])){m.state=-1;return 0;}
#ifndef SWG_CLOSEUP_NO_PREFETCH
  TextureList::prefetch(name[0]);TextureList::prefetch(name[1]);
#endif
  m.state=1;m.since=now;return 0;
 }
 if(now-m.since<100.||now-lastRead<30.)return 0;
 lastRead=now;
 int const i=m.state-1;
 m.map[i]=TextureList::fetch(name[i]);
 if(!usable(m.map[i])){m.state=-1;return 0;}
 m.state=char(m.state+1);m.since=m.state==3?emscripten_get_now():m.since;
 return 0;
}
static bool none(){
 static float const zero[4]={};
 swg_program_closeup(zero);
 return bindNullStage(13,2)&&bindNullStage(14,2); // never what an earlier draw left there, it could be the picture being drawn
}
bool bind(StaticShader const&s){
 StaticShaderTemplate::TextureData main={};
 if(!s.getTextureData(TAG(M,A,I,N),main)||!main.texture)return none();
 Tex*const t=texture(*main.texture);
 if(!t)return none();
 if(t->closeup==-2){
  Row const key={main.texture->getName(),0,{}};
  t->closeup=-1;
  if(key.name&&*key.name){
   std::vector<Row>::const_iterator const i=std::lower_bound(rows.begin(),rows.end(),key,before);
   if(i!=rows.end()&&!strcasecmp(i->name,key.name))t->closeup=short(i-rows.begin());
  }
 }
 if(t->closeup<0||size_t(t->closeup)>=rows.size())return none();
 Row const&r=rows[t->closeup];
 // Skinned and otherwise rewritten vertices move inside their object, so planes would slide over them.
 if(r.v[0]<0&&(!g.streams[0]||g.streams[0]->dynamic))return none();
 Material&m=materials[r.material];
 float const arrived=arrive(m,emscripten_get_now());
 if(arrived<=0||!usable(m.map[0])||!usable(m.map[1]))return none();
 for(int i=0;i<2;i++){Demand::needWhole(*texture(*m.map[i]));Demand::use(*texture(*m.map[i]));}
 if(!Demand::complete(*texture(*m.map[0]))||!Demand::complete(*texture(*m.map[1]))){m.since=emscripten_get_now();return none();} // the shader asks for its size, and it fades in anyway
 if(!sampler){
  glGenSamplers(1,&sampler);
  glSamplerParameteri(sampler,GL_TEXTURE_WRAP_S,GL_REPEAT);glSamplerParameteri(sampler,GL_TEXTURE_WRAP_T,GL_REPEAT);
  glSamplerParameteri(sampler,GL_TEXTURE_MAG_FILTER,GL_LINEAR);glSamplerParameteri(sampler,GL_TEXTURE_MIN_FILTER,GL_LINEAR_MIPMAP_LINEAR);
  if(g.anisotropy)glSamplerParameterf(sampler,0x84FE,g.maxAnisotropy<4.f?g.maxAnisotropy:4.f);
 }
 for(int i=0;i<2;i++){glActiveTexture(GL_TEXTURE13+i);glBindTexture(GL_TEXTURE_2D,texture(*m.map[i])->id);glBindSampler(13+i,sampler);}
 float const v[4]={r.v[0],r.v[1],r.v[2]*arrived,r.v[3]*arrived};
 swg_program_closeup(v);
 return true;
}
}

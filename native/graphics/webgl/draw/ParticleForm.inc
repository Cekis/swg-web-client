// R5-EFFECTS-15: when a draw uses the second form of a particle program (program/particles.inc), and what it needs for it.
// The engine marks its draws; without a mark nothing here runs.
extern "C" GLuint swg_particle_link(const char*,const void*,size_t,const char*,const void*,size_t,unsigned,int);
extern "C" void swg_program_soft(float const*);
#ifdef SWG_CONTACT
extern "C" unsigned swg_contact_depth();
#endif
namespace Web {
static bool bindNullStage(int,int,bool);
namespace ParticleForm {
static bool wanted=false; // [ClientParticle] mixedSoftParticles at the start: only then are the programs linked ahead
static int asked=0;       // of the draw that is running: 0 the first form, + 1 mixes two pictures, + 2 fades at surfaces
static bool looked=false;static GLuint plane=0; // the world's depth of this frame, taken for the first particle that fades
static void configure(){wanted=ConfigFile::getKeyBool("ClientParticle","mixedSoftParticles",false);
#ifdef SWG_CONTACT
 Contact::reuse=wanted;
#endif
}
static void begin(){asked=0;looked=false;plane=0;}
// The pass decides how two pictures are mixed. 0: it has no second form.
static int kindOf(Pass const&p){
 typedef ShaderImplementation::Pass P;
 if(!p.m_vertexShader||!p.m_pixelShader||!p.m_pixelShader->m_program||!p.m_alphaBlendEnable||p.m_alphaBlendOperation!=P::BO_Add||!(p.m_writeEnable&15)||p.m_zWrite)return 0;
 int const from=p.m_alphaBlendSource,to=p.m_alphaBlendDestination;
 if(from==P::B_SourceColor&&to==P::B_One)return 1;
 if(from==P::B_SourceAlpha&&(to==P::B_InverseSourceAlpha||to==P::B_One))return 2;
 if(from==P::B_One&&to==P::B_One)return 3;
 return 0;
}
// The programs the particle materials use; other blended materials never ask for a second form.
static bool ofParticles(Pass const&p){
 char const*const name=p.m_vertexShader?p.m_vertexShader->m_fileName.getString():nullptr;
 return name&&(strstr(name,"/a_vertexlit")||strstr(name,"/a_nolighting_vcolor")||strstr(name,"/e_bloom_mask_pass"));
}
// alone: only the fade, one picture less to read; what most particles need.
static GLuint link(Pass const&p,VS const&vs,PS const&ps,bool alone){
 int const kind=kindOf(p);
 if(!kind||vs.count>1||!p.m_vertexShader->m_text||!ps.data)return 0;
 swg_program_sampler_cubes(0);swg_program_sampler_volumes(0);
 return swg_particle_link(p.m_vertexShader->m_fileName.getString(),p.m_vertexShader->m_text,p.m_vertexShader->m_textLength,
   p.m_pixelShader->m_program->m_fileName.getString(),ps.data,ps.length,ps.materialMode,alone?kind+4:kind);
}
// Fire, flashes and beams keep their strength up to the edge; smoke and dust fade over their whole depth.
static bool glows(Pass const&p){
 char const*const name=p.m_pixelShader->m_program->m_fileName.getString();
 return p.m_alphaBlendDestination==ShaderImplementation::Pass::B_One||(name&&strstr(name,"emis"));
}
// The depth picture on unit 14 and what turns it into metres. Without one the form only mixes.
static bool bind(Pass const&p){
 float soft[4]={0,0,0,0};
#ifdef SWG_CONTACT
 float const (&m)[4][4]=g.projection.matrix;
 if((asked&2)&&p.m_zEnable&&!g.target&&g.viewportW==g.width&&g.viewportH==g.height&&m[3][2]==1.f&&m[3][3]==0.f&&m[2][3]<0.f&&m[1][1]>0.f){
  // Once in a frame. Things below water come before the water is drawn; they fade only if a copy is there already, so that the
  // one copy is taken with the water in it. Where more is drawn after the copy, its depth can only be too far: less fade, never more.
  if(!looked&&g.phase!=TAG(W,B,L,W)){looked=true;plane=swg_contact_depth();}
  if(plane){soft[0]=m[2][2];soft[1]=m[2][3];soft[2]=2.f/(m[1][1]*g.height);soft[3]=glows(p)?.25f:1;}
 }
#endif
 swg_program_soft(soft);
 if(!soft[3])return bindNullStage(14,2,false);
 glActiveTexture(GL_TEXTURE14);glBindTexture(GL_TEXTURE_2D,plane);glBindSampler(14,0);
 return true;
}
}}
extern "C" void SetParticleFormV1(int form){Web::ParticleForm::asked=form;}

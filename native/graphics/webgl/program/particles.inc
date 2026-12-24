// R5-EFFECTS-15. The second form of the particle programs, HD particles only ([ClientParticle] mixedSoftParticles, off: never linked).
// The program of the material stays as it is; two things are added around it:
//  - its one picture is the mean of two neighbouring pictures of the sheet, by a share from the vertex. The mean is taken of what the
//    card adds up in the end, so it lies exactly between the two drawn alone: squares where the material adds colour times itself,
//    colour with its cover multiplied in where it covers;
//  - it fades where it cuts through the world. A cut shows as a hard line only where a surface goes through the particle at an angle.
//    Where the surface lies along the particle (a flash on a wall in front of the viewer) there is no line and nothing is taken away.
#include <string>
namespace Particles {
// What glows changes over in half the time (f, .5 stays .5): the mean of two fires has fewer bright spots than either.
// How the material is mixed into the picture. None: it has no second form.
enum Kind {None,Square,Cover,Plain,Alone=4}; // + Alone: only the fade, for the many particles without a sheet that can be mixed
static int asked=None; // for the link that is running
static char const vertexIn[]="flat out highp vec4 swgForm;\n"; // from the first picture to the second, share of the second, depth of the fade in metres
static char const pixelIn[]=R"SWGFORM(flat in highp vec4 swgForm;
uniform highp vec4 uSoft; // depth to metres (two values), width of a pixel in one metre distance, share of the fade depth: 0 off, less than 1 for what glows
uniform highp sampler2D s14;
)SWGFORM";
static char const sheetText[]=R"SWGFORM(vec4 swgSheet(vec2 uv){
 vec4 a=texture(s0,uv),b=texture(s0,uv+swgForm.xy);
 float f=swgForm.z;
)SWGFORM";
static char const*const means[]={"",
 " f=smoothstep(.25,.75,f);vec4 m=vec4(sqrt(mix(a.rgb*a.rgb,b.rgb*b.rgb,f)),mix(a.a,b.a,f));\n",
 " vec4 m=mix(vec4(a.rgb*a.a,a.a),vec4(b.rgb*b.a,b.a),f);m.rgb/=max(m.a,1e-4);\n",
 " f=smoothstep(.25,.75,f);vec4 m=mix(a,b,f);\n"};
static char const sheetEnd[]=" return f>0.?m:a;\n}\n";
static char const softText[]=R"SWGFORM(float swgWorld(ivec2 at){return uSoft.y/(texelFetch(s14,at,0).r-uSoft.x);}
// How far the surface moves from pixel to pixel: the calmer of both sides, so that the edge of a post does not count as steep. A jump
// deeper than the whole fade is an edge as well.
float swgStep(float a,float b,float deep){
 float d=min(abs(a),abs(b));
 return d*(1.-smoothstep(.5,1.,d/deep));
}
float swgSoft(){
 float deep=uSoft.w*swgForm.w;if(deep<=0.)return 1.;
 ivec2 at=ivec2(gl_FragCoord.xy);float here=uSoft.y/(gl_FragCoord.z-uSoft.x),far=swgWorld(at),gap=far-here;
 // One neighbour is in the same block of four pixels and known already, the other one is read.
 vec2 own=vec2(dFdx(here),dFdy(here)),in4=vec2(dFdx(gap),dFdy(gap));
 if(gap>=deep)return 1.;
 ivec2 out4=(at&1)*2-1;
 // How steeply the surface goes through the particle: metres of depth for one metre across the picture.
 vec2 side=vec2(swgWorld(at+ivec2(out4.x,0)),swgWorld(at+ivec2(0,out4.y)))-far-vec2(out4)*own;
 float steep=length(vec2(swgStep(in4.x,side.x,deep),swgStep(in4.y,side.y,deep)))/(here*uSoft.z);
 // Far away one step of the depth buffer is more than the fade is deep: no fade there, or it would flicker.
 float wide=deep*smoothstep(.1,.6,steep)*clamp(-uSoft.y*deep*4.2e6/(here*here)-1.,0.,1.);
 return wide>0.?smoothstep(0.,1.,gap/wide):1.;
}
)SWGFORM";
static char const*const fades[]={""," color.rgb*=sqrt(swgSoft());\n"," color.a*=swgSoft();\n"," color*=swgSoft();\n"};
// Only programs that look at one picture, unit 0. False leaves the pair without a second form; the caller then draws the first.
static bool apply(SwgGLSL&vs,SwgGLSL&ps,int kind){
 for(int i=1;i<16;i++)if(ps.samplers[i])return false;
 bool const alone=kind&Alone;kind&=3;
 if(!kind||ps.samplers[0]!=2)return false;
 std::string v(vs.bytes,vs.used),p(ps.bytes,ps.used);
 char const at[]="void main(){",look[]="texture(s0,";
 size_t const vTop=v.find('\n'),vEnd=v.rfind('}'),pMain=p.find(at),pEnd=p.rfind('}');
 size_t used=pMain==std::string::npos?pMain:p.find(look,pMain);
 if(vTop==std::string::npos||vEnd==std::string::npos||used==std::string::npos||pEnd==std::string::npos)return false;
 v.insert(vEnd," swgForm=uv1;\n");v.insert(vTop+1,vertexIn);
 p.insert(pEnd,fades[kind]);
 if(!alone)for(;used!=std::string::npos;used=p.find(look,used))p.replace(used,sizeof look-1,"swgSheet(");
 p.insert(pMain,std::string(pixelIn)+(alone?std::string():std::string(sheetText)+means[kind]+sheetEnd)+softText);
 ps.samplers[14]=2;vs.used=ps.used=0;
 return vs.emit("%s",v.c_str())&&ps.emit("%s",p.c_str());
}
}

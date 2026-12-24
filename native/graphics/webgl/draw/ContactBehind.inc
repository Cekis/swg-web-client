// The variant of the contact program's last function for sceneContactBehind (see Contact.inc).
static char const behindMain[]=R"SSAO(uniform highp sampler2D gSolid;
uniform highp sampler2D gDone;
uniform float gBehind;
void main(){
 vec2 pix=vec2(gl_FragCoord.x,1./gInvResNearFar.y-gl_FragCoord.y);
 result=nativeContact(pix*gInvResNearFar.xy,floor(pix));
 if(gBehind>0.&&result.x<1.){
  ivec2 at=ivec2(gl_FragCoord.xy);
  vec3 done=texelFetch(gDone,at,0).rgb;
  result.rgb=1.-(1.-result.rgb)*min(vec3(1.),texelFetch(gSolid,at,0).rgb/max(done,vec3(1./1023.)));
 }
}
)SSAO";
// The shipped program text stays untouched (it is compared with native); the variant is made from it.
static std::string behindText(char const *program){
 std::string s(program);
 std::string::size_type const at=s.rfind("void main(){"),end=s.rfind('}');
 s.replace(at,end+1-at,behindMain);
 return s;
}
// The sorter names every phase when it draws it, empty or not: opening a cell draws ENV..PREA of the cell around it,
// closing one draws all phases. So ENV opens a level, and ALPH, the first see-through phase, comes only when one closes.
// The first outermost cell of a frame is the sky, the second the world: true once, just before its see-through things.
struct Cells {
 int open=0,worlds=0;
 bool solidDone(bool opens){
  if(opens){++open;return false;}
  if(open<1)return false;
  bool const world=--open==1&&++worlds==2;
  if(open)--open;
  return world;
 }
};

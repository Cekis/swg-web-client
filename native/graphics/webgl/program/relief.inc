// [NextGen/Materials] reliefByName, off: never looked at. Relief of the HD pack that no shader file names, on unit 12, for programs whose
// original has no relief at all. The models carry no tangents there, so the picture's directions come from the change across the
// screen, as in closeup.inc. Red and green are the slope along +u and +v (alpha is the height; measured on 39 pictures).
static bool namedRelief=false;
static char const reliefSource[]=R"SWGRELIEF(#define AK_NAMED_RELIEF 1
precision highp float;
precision highp int;
uniform highp sampler2D s12;
#ifndef AK_CLOSEUP
in vec3 akPlace,akFacing; // object space
#endif
vec3 akRelief(vec3 N,vec2 uv){
 vec4 q=texture(s12,uv);
 vec2 ux=dFdx(uv),uy=dFdy(uv);
 vec3 px=dFdx(akPlace),py=dFdy(akPlace);
 if(q.r+q.g<=0.)return N; // no picture: the unit holds one black texel
 vec3 n=q.rgb*2.-1.;
 if(q.b<=0.)n.z=sqrt(max(0.,1.-dot(n.xy,n.xy))); // two-channel picture
 float turn=ux.x*uy.y-ux.y*uy.x<0.?-1.:1.;
 vec3 T=(px*uy.y-py*ux.y)*turn,B=(py*ux.x-px*uy.x)*turn;
 N*=inversesqrt(max(dot(N,N),1e-20));
 T-=N*dot(N,T);B-=N*dot(N,B);
 T*=inversesqrt(max(dot(T,T),1e-20));B*=inversesqrt(max(dot(B,B),1e-20));
 vec3 bent=N*max(n.z,.1)+T*n.x+B*n.y;
 return bent*inversesqrt(max(dot(bent,bent),1e-20));
}
)SWGRELIEF";
static bool reliefFor(const Case&c){
 if(!namedRelief||c.slots>>12&1)return false;
 if(Family const*f=familyOf(c))return f->closeup&&strstr(f->text,"OBJ_NORMAL");
 return !strncmp(c.name,"AK_OBJ_",7)||!strcmp(c.name,"AK_FAR_ALPHA")||!strcmp(c.name,"AK_FAR_PUNCHOUT");
}
static bool wantsPlace(const Case&c){return closeupFor(c)||reliefFor(c);}

// [NextGen/Materials] steadyFrame (R5-OBJECTS-13), fixed for the whole run: "" or this text in front of the HD programs with relief.
// Their vertex programs give light and highlight direction in the frame of the relief, corner by corner. Where that frame turns between
// two corners (mirrored pictures, the poles of a ball, coarse round things) the sideways parts cancel; made length 1 again, what is left
// points straight out of the surface: a star at the corner. How far both lean out of the surface needs no frame, so that part is worked out
// for every pixel. The sideways part stays as blended, short where it cancels: relief fades there instead of turning over.
// (the switch itself, "steady", stands in select.h)
static char const frameSource[]=R"SWGFRAME(#define AK_STEADY 1
precision highp float;
precision highp int;
in vec3 akUp,akLook; // object space: normal, and the way to the eye
float akAcross; // light against highlight direction, needs no frame either
vec3 akTilt(vec3 v,float z){return vec3(v.xy*min(1.,sqrt(max(0.,1.-z*z)/max(dot(v.xy,v.xy),1e-8))),z);}
)SWGFRAME";
static bool frameFor(const Case&c,unsigned mode){
 if(!steady||(mode&3)<2||!strcmp(c.name,"AK_LAMP_BULB")||!strcmp(c.name,"AK_TREE_COVERAGE"))return false;
 if(Family const*f=familyOf(c))return !strstr(f->text,"OBJ_NORMAL");
 return strncmp(c.name,"AK_OBJ_",7)&&strncmp(c.name,"AK_FAR_",7)&&strcmp(c.name,"AK_HULL_LOD");
}

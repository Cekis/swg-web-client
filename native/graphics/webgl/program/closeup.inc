// R5-CLOSEUP: a repeating material over an existing colour texture, only where a pixel shows less than one of its texels.
// Goes in front of the HD material programs when [NextGen/Materials] closeupLayer is on; off, no program text changes.
static bool closeup=false;
static char const closeupSource[]=R"SWGCLOSE(#define AK_CLOSEUP 1
precision highp float;
precision highp int;
uniform vec4 uClose; // xy: repeats per texture-coordinate unit, or x<0: minus metres per repeat on object planes. z colour, w relief. 0: no layer
uniform highp sampler2D s13; // colour around mean grey
uniform highp sampler2D s14; // slope in rg
in vec3 akPlace,akFacing; // object space
vec3 akSlope=vec3(0.);
const float akDown=1.; // the relief maps' second axis runs along +v (measured on 1,214 shipped mesh parts: 0.997)
vec3 akUnit(vec3 v){return v*inversesqrt(max(dot(v,v),1e-20));}
vec3 akCloseup(highp sampler2D map,vec2 uv,bool objectNormal){
 vec2 ux=dFdx(uv),uy=dFdy(uv);
 vec3 px=dFdx(akPlace),py=dFdy(akPlace);
 vec2 size=vec2(textureSize(map,0));
 float area=ux.x*uy.y-ux.y*uy.x;
 float weight=1.-smoothstep(.5,1.,sqrt(abs(area)*size.x*size.y));
 if(uClose.x==0.||weight<=0.)return vec3(1.);
 bool planes=uClose.x<0.;
 vec2 at=uv*uClose.xy,atX=ux*uClose.xy,atY=uy*uClose.xy;
 vec3 U=vec3(0.),V=vec3(0.);
 if(planes){
  // One plane per pixel. The layer is neutral grey where two planes meet, so the change shows no line.
  vec3 a=abs(akFacing);
  float first=max(a.x,max(a.y,a.z)),second=a.x+a.y+a.z-first-min(a.x,min(a.y,a.z));
  weight*=smoothstep(.02,.12,(first-second)/max(first,1e-6));
  if(a.y==first){U.x=1.;V.z=1.;}else if(a.x==first){U.z=1.;V.y=-1.;}else{U.x=1.;V.y=-1.;}
  float k=-1./uClose.x;
  at=vec2(dot(akPlace,U),dot(akPlace,V))*k;atX=vec2(dot(px,U),dot(px,V))*k;atY=vec2(dot(py,U),dot(py,V))*k;
 }
 vec2 slope=(textureGrad(s14,at,atX,atY).rg*2.-1.)*weight*uClose.w;
 if(planes||objectNormal){
  float turn=area<0.?-1.:1.;
  vec3 T=akUnit((px*uy.y-py*ux.y)*turn),B=akUnit((py*ux.x-px*uy.x)*turn)*akDown;
  if(!planes)akSlope=T*slope.x+B*slope.y;
  else{
   akSlope=U*slope.x+V*slope.y*akDown;
   if(!objectNormal)akSlope=vec3(dot(akSlope,T),dot(akSlope,B),0.);
  }
 }else akSlope.xy=slope;
 return mix(vec3(1.),textureGrad(s13,at,atX,atY).rgb*2.,weight*uClose.z);
}
)SWGCLOSE";
// Opaque lit surfaces. Leaves, hair, see-through, windows, lamps, signs with glow and cockpits stay out.
static bool closeupFor(const Case&c){
 if(!closeup)return false;
 static char const*const out[]={"AK_BLEND","AK_CUTOUT","AK_TINT_BLEND","AK_HAIR_COMP","AK_EMIT_COMP","AK_COCKPIT_COMP",
  "AK_WINDOW_EMISSIVE","AK_FAR_ALPHA","AK_FAR_PUNCHOUT","AK_LAMP_BULB","AK_TREE_COVERAGE"};
 for(char const*n:out)if(!strcmp(c.name,n))return false;
 if(Family const*f=familyOf(c))return f->closeup;
 return !(c.slots&0x6000u);
}

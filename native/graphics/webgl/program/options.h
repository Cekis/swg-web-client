// [NextGen/Materials] calmHighlights (R5-FILAMENT-06), fixed for the whole run: "" or the define.
static char const*calm="";
// The low two bits retain the original native bump -> BRDF -> lighting chain.
// Other bits are opt-ins, effective only after native prerequisites.
struct Policies {
 bool enabled=false,radiance=false,continuity=false,leaf=false,response=false,canopy=false,sheetLobe=false,mip=false;
};
static Policies policy(const Case&c,unsigned mode){
 Policies p;
 const unsigned core=mode&3u;
 if(!core||mode>=4096||(c.lighting&&core!=3))return p;
 const char*n=c.name;
 p.radiance=core==3&&(mode&4);
 if(!strncmp(n,"AK_FAR_",7)&&(!p.radiance||!(mode&8)||(!strcmp(n,"AK_FAR_COLOR2_ANISO")&&!(mode&16))))return p;
 // Companion state for approved window draws is independent of the ordinary pass.
 if(!strcmp(n,"AK_WINDOW_EMISSIVE"))return p;
 p.enabled=true;
 bool sheets=p.radiance&&(mode&32);
 bool nearLeaf=!strcmp(n,"AK_BLEND")||!strcmp(n,"AK_CUTOUT");
 p.continuity=sheets&&(mode&64)&&(nearLeaf||!strcmp(n,"AK_BASE")||!strcmp(n,"AK_FAR_ALPHA")||!strcmp(n,"AK_FAR_PUNCHOUT"));
 p.leaf=sheets&&(nearLeaf||p.continuity);
 p.response=p.radiance&&(mode&128)&&(p.leaf||!strcmp(n,"AK_DETAIL")||!strcmp(n,"AK_DIRT"));
 p.canopy=p.continuity&&p.response&&(mode&256)&&(!strcmp(n,"AK_BLEND")||!strcmp(n,"AK_FAR_ALPHA"));
 p.sheetLobe=p.continuity&&(mode&512);
 p.mip=p.radiance&&(mode&1024)&&(!c.lighting||(c.qualified&&(mode&2048)))&&(!strcmp(n,"AK_SPEC")||!strcmp(n,"AK_SPEC_DETAIL"));
 return p;
}
// [NextGen/Materials] seamlessSkin (R5-SHADERS-10), fixed for the whole run: "" or the define.
static char const*seamless="";
// [NextGen/Materials] neverDarker (R5-SHADERS-11), fixed for the whole run: "" or the define.
static char const*never="";

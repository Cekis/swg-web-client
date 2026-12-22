 const Policies p=policy(c,mode);
 unsigned level=mode&3;
 if(!p.enabled)return false;
 stage.used=0;
 stage.reads=c.reads;
 return stage.emit("#version 300 es\n#define %s 1\n%s%s%s%s%s%s%s%s%s%s",c.name,
  level>=2?"#define AK_BRDF 1\n":"", level==3?"#define AK_LIGHTING 1\n":"",
  p.radiance?"#define AK_SCENE_RADIANCE 1\n":"",
  p.continuity?"#define AK_LEAF_CONTINUITY 1\n":p.leaf?"#define AK_LEAF_TRANSMISSION 1\n":"",
  p.response?"#define AK_SURFACE_RESPONSE 1\n":"",
  p.mip?"#define AK_MIP_ROUGHNESS 1\n":"",
  p.sheetLobe?"#define AK_SHEET_LOBE 1\n":"",
  p.canopy?"#define AK_CANOPY 1\n":"",
  "",source);

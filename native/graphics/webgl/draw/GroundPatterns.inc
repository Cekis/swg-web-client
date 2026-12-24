// R5-PAVING: ground pictures with a man-made pattern. Measured by PAVING/tools/pattern.py and looked at one by one (PAVING/patterns.tsv).
// ClientTerrain/terrainKeepPatterns=true draws such a layer once, at its own place and size (program/terrain44ps.inc, patterned()).
// Told to the program per colour picture in pixel constant 6, which no ground program of the game reads and material() writes anew
// for every draw. A picture that is not in the list counts as natural ground. Whole paths in small letters.
static char const*const groundPatternNames[]={
 "texture/corellia_concrete_a.dds","texture/corellia_concrete_b.dds",
 "texture/rock_tato_floor_tile.dds","texture/rock_tato_floor_tile_a1.dds","texture/rock_tato_floor_tile_dk.dds","texture/rock_tato_floor_tile_dk_a1.dds",
 "texture/rock_tato_road.dds","texture/rock_tato_road_a1.dds",
 "texture/thed_brick_streetile.dds","texture/thed_brick_streetile_a1.dds","texture/thed_cobblestone.dds","texture/thed_cobblestone_a1.dds",
 "texture/thed_street_tilesquare.dds","texture/thed_street_tilesquare_a1.dds","texture/thed_street_tilesquare_a2.dds"};
static bool groundPattern(Tex&t,char const*name){
 if(t.pattern<0){
  t.pattern=0;
  if(name)for(auto const*n:groundPatternNames){
   char const*a=name,*b=n;while(*b&&(*a=='\\'?'/':*a>='A'&&*a<='Z'?*a+32:*a)==*b)a++,b++;
   if(!*a&&!*b){t.pattern=1;break;}
  }
 }
 return t.pattern>0;
}
template<class S> static void groundPattern(Tex&t,StaticShader const&s,S const&stage){
 static signed char const slot[6]={0,-1,1,2,-1,3}; // units that hold a colour picture in one of the ground programs
 int const unit=stage.m_textureIndex;if(unsigned(unit)>=6||slot[unit]<0)return;
 if(t.pattern<0){StaticShaderTemplate::TextureData td={};groundPattern(t,s.getTextureData(stage.m_textureTag,td)&&td.texture?td.texture->getName():nullptr);}
 if(t.pattern>0)g.ps[6][slot[unit]]=3.f;
}

// Made by HD-FILES/tables/tools/material_table.py from pbr_materials.json, sha256 ac4f93548d05c30c6f67674d944f9c990f78b5812752b822f0d99e674ae65d88. Do not edit.
// Roughness and metal of a surface by the name of its colour picture, for pictures without a material map of their own.
// Order as in the file: the 33 named materials (whole name, then longest part), then the 13 rules, lowest number first.
// Families eye, water, glass and light have their own programs; unnamed ones stay as they are: row -1.
#pragma once
#include <cstring>
namespace MaterialTable {
struct Row{float roughness,metal;};
struct Named{char const*key;short row;};
struct Rule{short row;char const*words;};
static Row const rows[]={{0.3f,0.94f},{0.88f,0.0f},{0.78f,0.0f},{0.72f,0.0f},{0.89f,0.0f},{0.54f,0.0f},{0.46f,0.0f},{0.62f,0.0f},{0.28f,0.16f},{0.34f,0.0f},{0.26f,0.85f},{0.34f,0.72f},{0.18f,0.0f},{0.22f,0.0f},{0.44f,0.0f},{0.28f,0.22f},{0.9f,0.0f},{0.2f,0.0f},{0.14f,0.0f},{0.18f,1.0f},{0.08f,1.0f},{0.2f,1.0f},{0.24f,1.0f},{0.26f,1.0f},{0.3f,1.0f},{0.32f,0.95f},{0.56f,0.0f}};
static Named const named[]={{"av21_windshield",-1},{"ab1_windshield",-1},{"hum_m_eye",-1},{"hum_f_eye",-1},{"wke_m_eye",-1},{"wke_eye",-1},{"blistmok_eye",-1},{"toydarian_eye",-1},{"watto_eye",-1},{"hum_m_mouth",9},{"hum_f_mouth",9},{"armor_mandalorian",10},{"armor_bounty_hunter",11},{"armor_stormtrooper",12},{"armor_clonetrooper",13},{"armor_chitin",14},{"armor_bone",7},{"armor_composite",15},{"lightsaber_blade",-1},{"lava",-1},{"magma",-1},{"tat_stucco",16},{"nab_marble",17},{"theed_marble",12},{"obsidian",18},{"beskar",19},{"chrome",20},{"gold",21},{"copper",22},{"brass",23},{"bronze",24},{"durasteel",25},{"alpha_hair",26}};
static Rule const rules[]={
{-1,"|eye|eyes|eyeball|iris|pupil|cornea|sclera|"},
{-1,"|emis|emissive|glow|neon|laser|plasma|saberblade|saber_blade|holo|hologram|beacon|thruster|exhaust|flare|flame|fire|lava|magma|molten|monitor|screen|display|consolelit|console_lit|lantern|lamp|lightbulb|forcefield|energy|spark|bloom|led|"},
{-1,"|water|wtr|river|ocean|sea|lake|pond|puddle|waterfall|pool|stream|swampw|swamp_w|ripple|foam|caustic|liquid|slime|acidpool|acid_pool|"},
{-1,"|glass|gls|window|windshield|transparisteel|viewport|visor|cockpitglass|cockpit_glass|canopyglass|canopy_glass|mirror|crystal|lens|bottle|jar|vial|tubeclear|tube_clear|"},
{7,"|foliage|leaf|leaves|grass|grss|plant|fern|bush|shrub|vine|flower|petal|moss|frond|ivy|weed|flora|palm|pine|canopy|hedge|kelp|seaweed|reed|branchleaf|branch_leaf|treeleaf|tree_leaf|"},
{8,"|armor|armour|stormtrooper|clonetrooper|clone|trooper|plastoid|plasteel|composite|helmet|helm|chestplate|chest_plate|bicep|bracer|leggings|greaves|pauldron|carapace|chitin|ris|ubese|mandalorian|mando|speeder|swoop|bike|plastic|vinyl|rubber|enamel|ceramic|porcelain|painted|"},
{5,"|leather|lthr|hide|suede|boot|boots|belt|holster|saddle|glove|gloves|strap|pouch|bandolier|satchel|harness|whip|"},
{4,"|cloth|fabric|robe|robes|cloak|cape|tunic|shirt|pants|trouser|vest|skirt|dress|curtain|drape|banner|flag|rug|carpet|velvet|silk|felt|cotton|wool|linen|canvas|tarp|tent|awning|tapestr|bed|pillow|blanket|cushion|sash|scarf|hat|hood|jacket|coat|bodysuit|uniform|bandana|"},
{6,"|skin|flesh|head|face|torso|hand|hands|arm|arms|leg|legs|foot|feet|neck|ear|ears|lip|lips|mouth|teeth|tongue|hum|twi|zab|rod|wke|trn|mon|ith|sull|bith|bothan|keldor|togruta|chiss|devaronian|nautolan|ewok|gungan|sullustan|trandoshan|wookiee|rodian|zabrak|twilek|moncal|creature|beast|hideorg|hide_org|"},
{0,"|metal|mtl|steel|durasteel|beskar|iron|chrome|aluminum|aluminium|titanium|brass|bronze|copper|gold|silver|tin|lead|alloy|droid|chassis|hull|grate|grating|pipe|pipes|vent|duct|turret|barrel|blaster|rifle|pistol|carbine|weapon|wp|hilt|saberhilt|saber_hilt|blademetal|blade_metal|sword|knife|axe|console|panel|bulkhead|hatch|airlock|girder|beam|rivet|bolt|gear|cog|engine|reactor|ship|fighter|xwing|ywing|bwing|awing|tie|yt1300|shuttle|starship|frigate|corvette|destroyer|walker|atat|atst|atpt|scaffold|rail|railing|ladder|tank|cratemetal|crate_metal|doormetal|door_metal|floormetal|floor_metal|wallmetal|wall_metal|ab1|arc170|z95|gunboat|"},
{1,"|sandstone|tat|tatooine|dune|desert|mos|stucco|adobe|plaster|mud|clay|sand|terracotta|lok|dathomirdirt|dathomir_dirt|tato|sandstone|sand_stone|sandwall|sand_wall|sandfloor|sand_floor|dirtdry|dirt_dry|"},
{3,"|wood|wd|bark|plank|planks|timber|log|logs|lumber|branch|trunk|cork|bamboo|wicker|crate|barrelwood|barrel_wood|tablewood|table_wood|chairwood|chair_wood|benchwood|bench_wood|doorwood|door_wood|floorwood|floor_wood|wallwood|wall_wood|dock|pier|treebark|tree_bark|"},
{2,"|stone|rock|granite|marble|concrete|brick|cliff|cave|boulder|slate|ruin|ruins|temple|obsidian|basalt|cobble|asphalt|pavement|sidewalk|road|street|plaza|tile|tiles|ceramictile|ceramic_tile|mountain|terrain|ground|dirt|soil|gravel|pebble|wallext|wall_ext|floorext|floor_ext|masonry|cement|limestone|quartz|mineral|naboo|theed|coruscant|corellia|endor|yavin|dantooine|talus|rori|kashyyyk|mustafar|"},
};
static int const bodyRule=8;static char const bodies[]="|hum|twi|zab|rod|wke|trn|mon|ith|sull|bith|bothan|chiss|ewok|gungan|abyssin|devaronian|nautolan|keldor|togruta|aqu|bar|dvr|grn|hutt|nik|qur|snv|tla|trd|vkp|wee|"; // NAME..._body of these people is skin
inline bool gap(char c){return c=='_'||c=='-'||c=='/';}
inline bool ends(char c){return !c||gap(c)||c=='.'||(c>='0'&&c<='9');}
inline bool word(char const*n,char const*w,size_t l){
 for(char const*p=n;(p=strstr(p,w));++p){
  if((p==n||gap(p[-1]))&&ends(p[l]))return true;
 }
 return false;
}
template<class T> inline bool each(char const*list,T test){
 char w[40];
 for(char const*p=list+1;*p;){
  size_t const l=strcspn(p,"|");
  if(l<sizeof w){memcpy(w,p,l);w[l]=0;if(test(w,l))return true;}
  p+=l+1;
 }
 return false;
}
// name: texture/x.dds in any case. The row, or -1.
inline int find(char const*name){
 char n[256];size_t l=0;
 for(;name&&name[l]&&l<sizeof n-1;++l){char c=name[l];n[l]=c=='\\'?'/':c>='A'&&c<='Z'?char(c+32):c;}
 n[l]=0;if(!l||l==sizeof n-1)return -1;
 char*stem=n;for(char*p=n;*p;++p)if(*p=='/')stem=p+1;
 char base[256];strcpy(base,stem);if(char*dot=strrchr(base,'.'))*dot=0;
 Named const*best=nullptr;size_t most=0;
 for(Named const&m:named)if(!strcmp(base,m.key))return m.row;
 for(Named const&m:named){size_t const k=strlen(m.key);if(k>most&&strstr(base,m.key)){best=&m;most=k;}}
 if(best)return best->row;
 int at=0;
 for(Rule const&r:rules){
  if(each(r.words,[&](char const*w,size_t k){return word(stem,w,k);}))return r.row;
  if(at++==bodyRule)for(char const*b=stem;(b=strstr(b,"_body"));++b){
   if(!ends(b[5]))continue;
   char const*from=b;while(from>stem&&((from[-1]>='a'&&from[-1]<='z')||(from[-1]>='0'&&from[-1]<='9')||from[-1]=='_'))--from;
   for(char const*p=from;p<b;++p)if((p==stem||gap(p[-1]))&&each(bodies,[&](char const*w,size_t k){return !strncmp(p,w,k)&&p+k<=b;}))return r.row;
  }
 }
 return -1;
}
}

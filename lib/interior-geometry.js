import { createHash } from 'node:crypto';
import { portablePath } from './portable-props.js';
import { correctSubdivision } from './subdivision.js';
import { originalFixtureSurface, originalPunchout } from './original-fixture.js';

// These paired L0 streams failed the interior survey. Select them by
// appearance, then require the exact two meshes and their child topology.
// Keep the generic, connected and Historical resources independent.
const hash=b=>b && createHash('sha256').update(b).digest('hex');
const surfaces=new Map([
  ['dsdebris_conduit',[
    'f2a20aff3a558e6373af4adba81a7ef062af3f52051b975ae2f4c67a6544a1bf',
    '8796fde197288ecb3568cc73fd3699ae77fd17f94909505027052ffcc8f3e7af',[0, 1]]],
  ['edb_con_tato_jar_guts_s01',[
    'bdf40fba545a4a48d1a8357ed46906b91d629802c8e4308ccf6c7e5b425d2147',
    '1e9709883df3a84d3b2dea4cf2c8fc612d8f073031b3f1ac4883a440c8dba70d',[0, 1, 2, 3]]],
  ['eqp_tool_engineering_analysis_board',[
    '3ce3c70007489418d51591dd8725cce85e615ce2b958ef3a02f2eeee688005bd',
    'fcd2775a5dc46d50b3b97b8572845fa7414305e7e4362536ffcfb13534b68c2e',[0]]],
  ['frn_all_data_terminal_wall_s2',[
    '6672e883f5131ffc6a29a8e6a9d69646b78736e81fab7359e60ea75507ea1912',
    '2ec2e3a885fac0962aff9f13a099ff41593f923e98180809fadc2392b154dfb9',[0]]],
  ['thm_all_tankfarm_s01',[
    '0dcebd39d13707d55112debdcedbe3001105186fc37ccbd6d8a2885cd4a8c3c7',
    '1ae6ca8b4be23cc033bff6bb2724a6a2500de69ee985c64561961a277fb00b92',[0, 1, 2, 3]]],
  ['wp_mle_2h_sword_kashyyk',[
    '7c315ec830dcf625d7f3a8c3a8cbe63f2d5727943d6f2ea6e8f2bdce29bf3d92',
    '5d39fdc2c75d7e807999c71153309da4e56104d43b477e501b78f1b128f3515b',[0]]],
  ['wp_mle_2h_sword_s03',[
    '11481eeadfad59568f6b35892b9de7521a2d3b6178163e1baa9f7c67b726a3d3',
    '2a3c55e553d589bec713147c6de416f82494093c0b4dbaff4e0e3a798c517f2d',[0]]],
  ['wp_mle_axe_vibroax',[
    '338671eb4a3a9e77d4ba2bcedf6dcaa8f77721c64c0eba82f19b27902a9f8146',
    '308992f6d6c75fc844a3a36816ba21a9ad071d9fc6ca025d0b81c6af742a0fa0',[0]]],
  ['wp_mle_lance_kashyyk_bladestick',[
    'f4cdf80fe8bc00e68ebff4793f7abcf11dab435bc512fa101366d7dd7c627077',
    'a05126c895421ff9bf7480d93abf37ff759b596077c9be082ef3662d39726135',[0]]],
  ['wp_mle_lance_massassi',[
    '1c9cf7465d2179c50aabd676bec52071b05be3f0f848ab5a1602f73c1849e581',
    'f0852c64c82e7dde157317f2b704e78ccd988bda5809a910b136be6cfd1135ab',[0, 1]]],
  ['wp_mle_sword_massassi',[
    '42d5fe7e8ecdbdc186b7000684ebb080b3144562cca1060e060147194aace514',
    '5550b6ff6648d3aeabfa57dc9b26ede8fa98db251aa2ca628937cdd5809ac54f',[0, 1]]],
  ['wp_mle_sword_rantok',[
    '4dfd3a261fbee13c03caec4cdc9b1c86794b959bf91f8222928a51d0cbdfab6e',
    '191d7b42076d727568651d7015320eca823e49c8bb5a78db078e88b8d6f05207',[0]]],
]);
const prefix='fitted:appearance/';
const tank='thm_all_tankfarm_s01';
export function fittedPath(source){
  if(typeof source!=='string'||!source.startsWith(prefix)||!source.endsWith('.apt'))return;
  const name=source.slice(prefix.length,-4);
  if(surfaces.has(name))return source.slice('fitted:'.length);
}
export function fitInterior(room,lookup,register){
  for(const prop of room.props||[]){
    if(prop.previewModel)continue;
    const key='fitted:'+lookup(prop.template);
    if(!fittedPath(key))continue;
    prop.previewModel=register(key);
    const simple=room.environment && portablePath('portable:'+fittedPath(key));
    if((key===prefix+tank+'.apt' || simple) && room.lights?.length)prop.localLighting=true;
  }
}
export function fittedMesh(source,resolved,hd,readBase){
  if(!hd||!fittedPath(source))return;
  const name=source.slice(prefix.length,-4);
  if(resolved!=='appearance/mesh/'+name+'_l0.msh')return;
  const [before,after,slots]=surfaces.get(name);
  if(hash(hd)!==after)return;
  try{
    const base=readBase(resolved);
    if(hash(base)!==before)return;
    return correctSubdivision(base,hd,slots);
  }catch{return;}
}

// The face plates of the tank are an alpha-tested sheet. The metal uses
// MAIN.a as gloss, the second UV set for detail, and the third for DOT3.
const shaders=new Map([
  ['shader/w2a_thm_all_tankfarm_s01_details_ap10_pb_t1.sht','2cc044af5133ff22705dfb42693aba008c6e9d2b5ee8dff5df827b9ab8f8831b'],
  ['shader/w2d_garage_tank_farm_b_ads16_t2.sht','44fabf4a8feef771b6422c51e8c17f30a2bd9c742468c34230c073b5fe863bd1'],
  ['shader/w2d_garage_tank_a_ads16_t2.sht','3d2220eb90ac5b7c8139c9af65ef61cdecfd33ff6bafc28ebecc170c210b337e'],
  ['shader/w2d_mine_tank_grey_ads16_t2.sht','8b7ede21d8cf6f7560aac7255ab52451dd4105bf7decb090a82751cb2950910a']
]);
export function tankSurface(source,read,register,name,vertices,count,flags){
  if(source!==prefix+tank+'.apt'||!shaders.has(name))return;
  const shader=read(name);
  if(hash(shader)!==shaders.get(name))return;
  const layer=originalFixtureSurface(shader,vertices,count,flags,read,register,true);
  const f=layer?.fixture;
  if(f?.family==='a_specmap_bump_detail')return {texture:layer.texture,metalPanel:f};
  if(f?.family==='a_punchout_bump'){
    const p=originalPunchout(shader,read,true);
    if(p?.alpha===128 && p.clamp==='clampUV' && register(p.main)===layer.texture)
      return {texture:layer.texture,cutout:true,punchout:{alpha:p.alpha,clamp:p.clamp},plate:f};
  }
}

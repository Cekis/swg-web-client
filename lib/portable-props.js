import {createHash} from 'node:crypto';
import {chunks} from './iff.js';
import {recoverFrame} from './recover-frame.js';
import {propFrame} from './tangent-frame.js';

// Exterior actors, decorated shells, particle components and mixed passes
// stay on their existing paths. Each digest covers a complete single-pass
// L0 mesh, its named SSHT and the linked effect, in that order.
const members=new Map([
  ['con_gen_energy_gas',['1ccd80160e3881a91f0b02ab0b23394dbd8aa8ed883a2870576dc96f8fb50230',1024]],
  ['con_gen_energy_liquid',['440246b764dfaf4c232d2da52e8f279bfdc504f9080eaa4ccfb6c2d4833b0c23',1024]],
  ['con_gen_energy_solid',['83c6cc81bce5021c49c569254accaa155dd9660439eed30209fe7c771914a866',1024]],
  ['con_gen_inorganic_chemicals',['3631450642ebedacb49b47f44d26ac6ab7493092033e583b4fe2646208c16bf6',2048]],
  ['con_gen_inorganic_gas',['cc433c712d3b45db3a3254c5c505225d2cbb0edb3f893595460db49d710ec397',2048]],
  ['con_gen_inorganic_minerals',['d0cb354f8e2e5ab675e4a5fd19de70cf9f071a5981ab3c6fac91d5dd4f63517f',2048]],
  ['con_gen_organic_food',['b5a8819a00986e2e230229c7bfdaa7e8c387ad5faa025bc6029761b8e199ebea',2048]],
  ['dsdebris_chunksmalla',['ae5f35f215e54e5164576d1209a49fd542c3e21eca31b00aef1a1de04fb1719e',2048]],
  ['dsdebris_tube',['7f3d623ba7d41001ecda102fbe8a4a3ab9767c5db1b8cafb549bcf9940dfaeeb',2048]],
  ['edb_con_barrel_lg_s1',['790a95939294f6644acf74175ca65b37a76582c46dd76d690f7bc702e910c9c5',1024]],
  ['eqp_comp_ion_cannon',['ba9aae9d33db25e086a6868da0262fda93c6f5c11286e5a4b329ec39a6a278db',2048]],
  ['eqp_data_disk',['18a0b1b454cd17c6cf4e3e32e6ae5a26fa7cccb025885bdb22c124f9fb5c1c75',512]],
  ['eqp_medic_stimpack_sm_s1',['8f3e8cac75b5086d6834fa34f2f46176353083bbcbad7351b499bc65bfa8770c',2048]],
  ['eqp_repair_equipment',['a80d39be1f8df08190519ef80102b4aa40e5c8915eb2ce67fe02f6f87280a57f',2048]],
  ['eqp_tool_datapad',['022239aa91c7d72b6dc156b1ded5fb091c5b06003f4b0734cb68c92be068c2cd',2048]],
  ['eqp_tool_engineering_analysis_board',['56d8851bf2a7709492997de6a91cb95ff1dccca2f2cfa304e51d37f520814f50',512]],
  ['frn_all_chep_armoire_s01',['92af3098711ef66e842012de04fa63971a2720e616c9a8da3d5076aa9ae292df',1024]],
  ['frn_all_chep_cabinet_s01',['2a741a90a967d7e7b2fad42eb50bb35b976f63b457d82a78c90d658d888c9c32',2048]],
  ['frn_all_chep_coffee_table_s01',['76bffeab7f9b4e61e6c0f5d36f24a719b39b5421dd6599b1ccec2584124d75ee',1024]],
  ['frn_all_lamp_candlestick_tbl_s2',['589b33bbb5657bd5cfef10d026bed31d75211269487567537a0c251ed21a8b96',512]],
  ['frn_all_lamp_free_s1',['c8dbfffe828fc493d4a5c68a090e2fd93835aad6befe45fab3c8952741d8eb30',2048]],
  ['frn_all_trophy_uller',['15d7cd7bb84b336ce3ed1a1517d4b7d4109f3eada0a6c6b5d88ff763adc0a121',2048]],
  ['frn_all_trophy_walluga',['6148ed8a644a286c381f6a0345fde379ad28fcf6040e2c3eb4665715416f6b50',2048]],
  ['frn_imp_tbl_s1',['f896c24a7eaf8744653a8a38440c40dd049dc03904a0b25284f0f47aceb0018c',2048]],
  ['frn_kash_table_operating',['d9bb3ba64260ea881746976e154b1fafe82d27806dd54623916e21c5f034b160',2048]],
  ['poi_all_skeleton_bith_head',['02c14f488baa221870a0931602a70d556d672d1d6bd97eb9adc5d996385b9b10',2048]],
  ['poi_all_skeleton_bith_headandbody',['116a46f281c4833fcd14313f5ab8d147ef4428a1a0ac808b1fb1c641df3e9a59',2048]],
  ['poi_all_skeleton_human_body',['8f85165ffd8951a7c3105b27789d592100c712d22e814094d4f6c1364701824d',2048]],
  ['poi_all_skeleton_human_head',['3170a2b5c4a72f30c4b5105bb56a73d22f459788eef85a482d7b1222e9b2ffa8',2048]],
  ['poi_all_skeleton_human_headandbody',['9767791f5e5a8139bb92cad72a41b94aa4410df5422e3d8de69c95e831aaced6',1024]],
  ['poi_all_skeleton_ithorian_headandbody',['60161ab2d078bee8b024d92e917eec76242ed1cf98d58041ad3f2ee5c272e7fd',2048]],
  ['poi_powerdroidbody',['d883d28545be56599e0d7edfd43e9805399cf74854c00c40ee77262303488ad0',2048]],
  ['poi_powerdroidleg',['531508613767a640e636c622b61ccd456322e731197effc6d63d3b52b9c2dbe6',1024]],
  ['poi_tato_skel_grtr_krayt_spine_s01',['90c967805d446ef1ecc5776f5e9f849108873ec7cd9a667bc57937e07dd3714a',2048]],
  ['poi_tato_skel_grtr_krayt_spine_s02',['3813d11d726a3a7a43c8ee5a65bd70b637bfcd98365cc16a9584f501d1875051',2048]],
  ['poi_tato_skel_grtr_krayt_spine_s03',['bfe4bf49d8a248ef13821cfdc271a0b0160dd9462c9ea8b2dfeb5861016f1fee',2048]],
  ['poi_tato_skel_krayt_head_s01',['86765f562357e8f1f798a7e7d9c6cc61b6aecb1739f31de9fe1cd888a9536744',2048]],
  ['poi_tato_skel_krayt_head_s02',['6d85fd82efde21ba8c013ff53a58614aeb7058c5cb5f40815f60229c15a1b83f',2048]],
  ['thm_all_cave_column_a2',['c908ac491fd4b044c72d4ed16890ef26efb55129c34061cfea715f1d0f67f46f',1024]],
  ['thm_all_cave_stalagtite_b2',['693c03d9269140706eea8530517e9ebd64d39744ec65cdf30078b0da8cc38ebc',1024]],
  ['thm_all_humanoid_bone_pile_s01',['470cf93f492dde5eb0b468490b54fc838d1b99fb1bf12cf28891d523a214054d',1024]],
  ['thm_all_humanoid_bone_pile_s02',['733f6ec9faeada02c61f6a21f262991d190e1e071ccc92cbe5816d81b9c49302',2048]],
  ['thm_all_humanoid_bone_skull',['6552dbbdc3bd381bbd764d0e142d06606c5673f9a4098022e92216a0775f9f0d',2048]],
  ['thm_all_humanoid_bone_spine',['b8bf22b9a1af9413f84b5199f28d8142684b71e28b1b0557391eadfddc511d21',2048]],
  ['thm_all_imprv_trash_pile_s01',['2ee55dabf9672ad7cefd3428a2da2f77b5b72e0a381f34ba0312f9c100074af7',1024]],
  ['thm_endr_cage_bamboo',['5e6549465eb9a92ab3e9cc9c0f4c41c4b2ec41769dc1722c97e2638b5eee307e',1024]],
  ['thm_prp_decryptor_imperial',['8c377ff42fec11940dc32ebe5c155a130c219abe575cab0eeab9881c5382d78d',2048]],
  ['thm_prp_junk_s2',['1f2dd900890f23fb49f6fa2386a1eb23332b9715b43df73b2f82f955305aa328',2048]],
  ['thm_prp_junk_s5',['160066573a86b72cd398d8b5b12e42a3390b80175ced303733781e3f412b3e05',2048]],
  ['thm_prp_junk_s8',['b51e16e3b704980c05648a91619aee09fe99b96ca885d1ce7d9711d865e48a5c',2048]],
  ['thm_prp_tank_gas',['90c56692243ff9d7395bf343d78c9b159856a1c49414d6b10831c370d54581bc',2048]],
  ['thm_tato_debris_s05',['d8ce902e340914f3fe407330afef16bde3369d01aab6d931308ca4ae87393587',2048]],
  ['thm_tato_debris_s06',['f2720d7739110adc33509c03d98ca32e6421dffce2f31efaf7bd6298b561aafc',2048]],
  ['thm_tato_debris_s07',['df1c7bb7661ac10cdfd5358f18b5efdfedb849a33a87734dbf45678250b48947',2048]],
  ['thm_tato_debris_s09',['c7c94b8068186e1922fd843cdcfbef0a20acab7d3937db9dea8666111e0cdaa3',2048]],
  ['wp_carbine_e11_combined',['2df1f3f2092bdd78d41859a28855dd4a87447c90d941fcb1c3d1e34612ad5e7d',2048]]
]);
// Only these two identity-transform bodies from sectional.js. Their whole
// wrapper chains are already pinned there. Never register a separate model
// alias, infer a light source, or admit the accompanying particle systems.
const bodies=new Map([
  ['furnished:appearance/frn_all_lamp_candlestick_tbl_s2_lit.apt',
    ['844e91095e507e5ea0808269df9d30eefeb1bd78050b3b3fa595decedef6aaa1',512]],
  ['furnished:appearance/frn_all_lamp_free_s1_lit.apt',
    ['aa8758181fb8c334556df41a3703b58f2ce5eb221b986556fa38f21480635064',2048]],
]);
const prefix='portable:appearance/';
export function portablePath(source){
  if(typeof source!=='string'||!source.startsWith(prefix)||!source.endsWith('.apt'))return;
  const stem=source.slice(prefix.length,-4);
  if(members.has(stem))return source.slice('portable:'.length);
}

// Share the geometry key across cells, even through doorways. Keep the
// material's light and fog references local to the prop's own room.
export function localProps(room,lookup,register){
  if(!room.lights?.length || !room.environment)return;
  for(const prop of room.props||[]){
    if(prop.previewModel)continue;
    const key='portable:'+lookup(prop.template);
    if(!portablePath(key))continue;
    prop.previewModel=register(key);
    prop.localLighting=true;
  }
}

const name=b=>b.toString('latin1').split('\0')[0].toLowerCase().replaceAll('\\','/');
export function portableSubset(source,mesh,read,register,shader,vertices,count,flags,indices){
  const entry=bodies.get(source) || (portablePath(source) && members.get(source.slice(prefix.length,-4)));
  if(!mesh || !entry)return;
  const [expected,size]=entry;
  const sh=read(shader);
  if(!sh)return;
  let effect,slot,normal,main;
  chunks(sh,(t,d,p,form)=>{
    if(form)return;
    if(t==='DATA'&&p.includes('TXM '))slot=d.toString('latin1',0,4);
    if(t!=='NAME')return;
    if(p.at(-2)==='SSHT')effect=name(d);
    else if(p.includes('TXM ')){
      if(slot==='LMRN')normal=name(d);
      if(slot==='NIAM')main=name(d);
    }
  });
  const bump=effect==='effect/a_simple_bump.eft';
  if(!main || (bump?(!normal||flags!==0xd205):(effect!=='effect/a_envmask.eft'||flags!==0x1105)))return;
  const program=read(effect);
  if(!program || createHash('sha256').update(mesh).update(sh).update(program).digest('hex')!==expected)return;
  // TCSS and MATL are covered by the pin. These are opaque, white, UV0
  // materials. The bump pass uses RGB, with a mirrored DOT3 frame at UV1.
  // Stock and HD both carry the same rotated barrel normals. Recover
  // only after matching the whole mesh/material/effect identity above.
  const lostFrame=source===prefix+'edb_con_barrel_lg_s1.apt';
  const basis=lostFrame?recoverFrame(vertices,count,indices):propFrame(vertices,count,bump);
  if(!basis)return;
  return {portable:{size,basis,bump,...(bump&&{normal:register(normal)})}};
}

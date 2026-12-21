import {createHash} from 'node:crypto';
import {chunks} from './iff.js';
import {propFrame} from './tangent-frame.js';

// Only the four-SKU local bunker preview. Placement, portal lighting and
// canonical mesh bytes must match before trying a material. A changed
// derivative, actor, room shell or mixed shader keeps its own reader.
const digest=data=>data && createHash('sha256').update(data).digest('hex');
const prefix='sku-static:';
const meshes=new Map([
  ['con_gen_energy_gas','4717262f791fdb34e93ff2d9208a93662d6e7793224cdce9018595d5dd8d43fa'],
  ['con_gen_energy_liquid','d13d5e66eb5cdfd6482dd671a262dc18f686266d53b820fa3eba3bd16b90c968'],
  ['con_gen_energy_solid','84024a96092c024ace63c93d29e6b1fdacfdc43c015e14893c9a0ea02fcf31e7'],
  ['con_gen_inorganic_chemicals','5dff881cee8747d05574794e59eca90fe9842b743282c9e6c3db9b612bad0917'],
  ['con_gen_inorganic_gas','beaa54aab6d45e254dce344e2a3b9f778a872fb59bd622b737c9d388f9c23c4f'],
  ['con_gen_inorganic_minerals','7f119e1908b93e50a3a1861e9af81f6c73b62c1ab86ba0883c7af4194893347c'],
  ['con_gen_organic_food','2970b66737be32f5e23ad98e85b5f32f04110b149d9f1a3715ddba8feb9086da'],
  ['dsdebris_chunksmalla','8d3a97164fd64ccbefd33a6f9747439dbb28d4ccd5962c96896bc8f56e47eb4e'],
  ['dsdebris_conduit','f2a20aff3a558e6373af4adba81a7ef062af3f52051b975ae2f4c67a6544a1bf'],
  ['dsdebris_tube','add38aa984f7614d521eab48f12106d285ef24a7f654266ead013d93649fae17'],
  ['dsdebris_tubesmall','56bc630a1678d0c959b8ceea881270c3795b9d485eaec49a35a4cd8a9f49f345'],
  ['edb_con_barrel_lg_s1','f0d731fb27e0077a990f3fc37fb570540d1156ead8e885ed3f73b38399df77b9'],
  ['edb_con_tato_jar_guts_s01','bdf40fba545a4a48d1a8357ed46906b91d629802c8e4308ccf6c7e5b425d2147'],
  ['eqp_comp_generator_turbine','9fcad39028a6ef1094eb28a7c63c9a341dce74c9fa295cfac687bc3f8fb51334'],
  ['eqp_comp_ion_cannon','da536f781f36e6b90a5b62e9c9ed7784e2a75126d2754b5771606fcae98a10ce'],
  ['eqp_comp_radical_enhancements','8ab3d05e589aa6fe47973fa8b3ab5b9a9e2f153f2c7dcfca6073d0c49cab90c3'],
  ['eqp_data_disk','531146e916142acb2decaf34ac3b644034420f5181b10b716a6a04509ed45c11'],
  ['eqp_datapad_s2','d5d919cfc40405dfceb9bb0d569ee7517dbd7a976438986142a1af860698d525'],
  ['eqp_diagnostic_screen','3e66170e8dcb48c0e58295b920d189dbe057793845ca982788bf8485f1fa88db'],
  ['eqp_medic_bacta_tank','19112e6a248baf29fed9466a460c277f7fb8f40501d09ce24975dcdef7a91a5e'],
  ['eqp_medic_bacta_tank_advanced','686ee435207cda376bfa7f2d05886864a90a87346b8dfb972213c6ad85aca1d9'],
  ['eqp_medic_medical_console','e7d63c05dc83486b9837443d78374255bdf79470b02d7921628b4ec6b9aab933'],
  ['eqp_repair_equipment','79e4a01d73a12c3003a31eab867a36d09be2321e890e20fef3ba79f4158e36c1'],
  ['eqp_security_scanner','aaf9e2cdd4d925c4bee354a30db255147d650241cff93171ffb4ed4413cfe079'],
  ['eqp_tool_datapad','007b5846fa45b8ebbaa5e1b1a657e80125488d59dab30c9961e8656c8e63dfa0'],
  ['eqp_tool_engineering_analysis_board','3ce3c70007489418d51591dd8725cce85e615ce2b958ef3a02f2eeee688005bd'],
  ['eqp_tool_sensor_beacon','54bc09e5ef0bc884eb2ae003ab51150b401511c8c75cf0352d2cec4a3ffdb5bf'],
  ['frn_all_chep_armoire_s01','49063aedd46070501daf9fedc5ae209fd7f5f72b1ce68db9be0a2dbe5e147696'],
  ['frn_all_chep_cabinet_s01','260e0b36683d17c15751667c3b8ef08a6096f7119397bde03e4354c2d1ac1c53'],
  ['frn_all_chep_coffee_table_s01','33dd53fe66b558f30523bb253222aa439d7de8514ef31a257574f7b02f20fa38'],
  ['frn_all_data_terminal_free_s1','8c7cfe861e3403e4720b4b88100ca88e987719bae115765d3a032715ff148745'],
  ['frn_all_data_terminal_wall_s1','526e43724d6a4f44c9cb2e572ab76894040b8bf31a629ca9b1b28e3d228fcb3d'],
  ['frn_all_data_terminal_wall_s2','6672e883f5131ffc6a29a8e6a9d69646b78736e81fab7359e60ea75507ea1912'],
  ['frn_all_data_terminal_wall_s3','5d88f7c90c5c94c8a92e10f42b96a1abe00a1d7be91690abbe182707e59d09bf'],
  ['frn_all_lamp_candlestick_tbl_s2','85ddc4374d906a981148362eb9ddc745a39d471120bbcce89519dd296b1ed3fb'],
  ['frn_all_lamp_free_s1','25529b5ac9ffcfa3e710277a76d1aef943d2a403204d2e68ff3b54451649da7b'],
  ['frn_all_lamp_free_s3','9c765025b59c5871634afe7b2a8c467dc6cc4f48f38ed5211f6f67d441604c83'],
  ['frn_imp_data_terminal_s1','c82230e4b3571ae265b8c56ba136a96adcd4fd68339ef9640fd4838bc601c4cb'],
  ['frn_imp_data_terminal_s3','07b65efc8d0a6d0ce971cc2a330c30ee5559959a86941593e39f45c00b4c4b7f'],
  ['frn_tech_command_console_s01','89a467cce5bb4b27422135067162746797eac3cad68805c8d143a8dc6e712d49'],
  ['mun_all_military_wall_weak_impl_s01','7c3035cce0992171d41c79e3b8aa937acf5540db5bff49caf3220a6ebde6faa5'],
  ['poi_all_impl_bunker_pillar_s01','d9a747acdb74801bb38876d2bfa131c1f8e650ce837beeb4c43124b63c9c4800'],
  ['poi_all_impl_bunker_pillar_s02','c061dc882cd26b290132864f07d1148a894e3cd6069a9797118ea6b0b74aeab6'],
  ['poi_all_impl_bunker_pillar_s03','7448cddbc5acac387339bdb3b7fe61b0d8600b7c58a3e3bc030a674cde8302e1'],
  ['poi_all_impl_bunker_pillar_s04','9412f91997708a02a23fcbd3e2d30b76416b9cf03d9caac6f9f380dead165f36'],
  ['poi_all_impl_crate_big_s01','55ad488a2cbabebff6df3b6d1f492b7f2966182e669f5e5580a962852bb4184d'],
  ['poi_all_skeleton_bith_head','5a3d806ecbd839b7536ef9e854faf1982dc2fd0fb5905be01f7c7b855acfb013'],
  ['poi_all_skeleton_bith_headandbody','5af4718b854fc7ad461e3b76c72c01d4e997a69d6e10d788a45031aafd8e14da'],
  ['poi_all_skeleton_human_body','649cdab0e18fa955e5a115aa39ba55e0064f53181dfbb82502e891a5c6d6c553'],
  ['poi_all_skeleton_human_head','c72cc332a745e581e934fdbab742c7b93539c546c75cc26e372fe988ad4351c8'],
  ['poi_all_skeleton_human_headandbody','38af7fdd18efb5d71cdd4321a2af3d3cf0ee6df527d5fe516bcffed0d8925dfc'],
  ['poi_all_skeleton_ithorian_headandbody','eee534cd439a293483132f446d82f7ac1fb41ee36b922df131bde2072218c1aa'],
  ['poi_droideka_powerdown','496bd142d4adee659461931e75e7a51d4a051b6237ba093d0330a2b1d1882d1b'],
  ['poi_lemedical_powerdown','a9e3d394c246257b45cbffbf728c29ea8e69de9ea12ee81642af8bf8690901d5'],
  ['poi_powerdroidbody','7053593ac23c45f68203e9df76b5396aefc64062ad5c50bc4403ba5427eac4a8'],
  ['poi_powerdroidleg','d8e31fe57ede13a60c89ce944daa0af8170c398d6b02b7d38dfe520dbfd9935e'],
  ['poi_r3_head','9fe7c1a3c4cdca0d08d22f067cbaf05450fd458e449eaf8eb1b2565518a43b15'],
  ['poi_r3_powerdown','8c8d956d2e457178f12368529db77ef2f08154d67c2a7000e0818a631a7c4d55'],
  ['thm_all_cave_column_a2','69e317f95c211e4a7895a669479e012ff98b69e5a16bd13bd5ffaaf1fc302db8'],
  ['thm_all_cave_column_damprock_a2','b144cce9c41c211babae8f2026fce3e2cf993b5638ad0ade2df25d095ee23e5e'],
  ['thm_all_cave_stalagtite_b2','8cb1086160a6552f94f0bc9beb8ca8b174733a14112a80c1cf6dc84c75d117f9'],
  ['thm_all_cave_stalagtite_damprock_c3','c95eae5bdbb295380a6cef126daedd9e2de4dbd58fb45d7d5c27aa2140995993'],
  ['thm_all_cavewall_damprock_a1','47d163bfcac62d5025ee1ecfa9ba89ce8adc107da7aa3ff80bce585159aac290'],
  ['thm_all_humanoid_bone_pile_s01','bd57fcee0035a5c07254eb7e31e2cab415ea99be7d1fb76d05edb4ade45f0caa'],
  ['thm_all_humanoid_bone_pile_s02','b50c7006e331e0d4a12b7999a62551921733bea35f79dfbdeae8700812be77c4'],
  ['thm_all_humanoid_bone_skull','986229958a100a4212851565fe9f39463aee50443ffaeec6cbe54e4eb7968afa'],
  ['thm_all_humanoid_bone_spine','780ac5b6585c8750aa1c5554460e094fb6bc2f7aab9b08e84ebf21994ded68c7'],
  ['thm_all_tankfarm_s01','0dcebd39d13707d55112debdcedbe3001105186fc37ccbd6d8a2885cd4a8c3c7'],
  ['thm_corl_power_arial_prime','3663d11da3c645066d316f347b0760b982cd7ba92f48ce5a1916ba6e35eb200f'],
  ['thm_corl_power_arial_thin','2c4b1a4f5845a3b0983d22f34e759bf8d561c8c88162649d052739a164d11a50'],
  ['thm_corl_power_box_node','f0190fc24847e4fca7d69d6c5e62c08727358e71fd71c005e65319af16c7ed45'],
  ['thm_corl_power_connector','d157b5834d44613998b72d5c1d667bfda7ece31df01c42891eaefea1f27430e7'],
  ['thm_endr_cage_bamboo','fc051295a595b3dbf907eeb8fbba055237030b64f8c7a5fbd90902f584870300'],
  ['thm_prp_decryptor_imperial','f0f84d801d65b9dca530922dd8fd2f7c9f074b457ee9cebc74f8969a07005dbe'],
  ['thm_prp_junk_s1','41b13031e81c2015df900b27bc7a01a91156fba880892748ae3ee4ec208a18da'],
  ['thm_prp_junk_s2','f278f3ee257e78c9cb99c87e20d2fc8edd9dd269dd15f784cd7f5c68bf2d24c9'],
  ['thm_prp_junk_s5','a572c78ee25b7bbe14141af7a3a0dd960c0f884e3aaede35e6e0e5f1f735fc5c'],
  ['thm_prp_junk_s8','5af4990b2100f1fe677419c8c9ce60d4e04469d3ce2f32f14a93633a528e4a9e'],
  ['thm_prp_tank_gas','3ac6d635b39a55cba55080a2d2bdf235177fe6f160525492fe09bc54c391c538'],
  ['thm_tato_cave_rock_lrg','c880d345c6ecd16b535e1225895948cc932e93299e88ff6c1d30a1cebe352200'],
  ['thm_tato_cave_rock_med','790e805673ad19ccdcd307365bf2923c39bd1c821e7dda4185d4ab503f73237e'],
  ['thm_tato_debris_s05','93bc748a3f146ea0da04617064bc87d5e0064949e76527c814781db1edcaceb1'],
  ['thm_tato_debris_s06','0692e56af589b8465e799859bdaf803a29d6e8cbc437582c625267db78a3cc78'],
  ['thm_tato_debris_s07','186cc3c0ef39045b4f65a8829c63d64f2714fcd63da7c8e5d9ddcc392a6faded'],
  ['thm_tato_debris_s08','099c15988d6721d14bb42c67b52de9292e7029961aef1371101300a9b88e1e9e'],
  ['thm_tato_debris_s09','6453f748674b478ad37901611adfd4c28b6f9ee6a8f04f5a3b2348c478ef3b5a'],
  ['thm_tato_imprv_palette_s01','24b7870e6c8924a8646edd76c50f67acde0f1d89f0ad0e9a42e6da3a6eeae98d'],
  ['wp_carbine_e11_combined','1ac51fab628e75354a4abe49b787a979a73d8d5af2b21e9e457fbd4c13cb8654'],
  ['wp_mle_axe_vibroax','338671eb4a3a9e77d4ba2bcedf6dcaa8f77721c64c0eba82f19b27902a9f8146']
]);
const programs=new Map([
  ['a_detail_specmap','190e1165af6d02a7edc77327f01c13441a21c36b955a1c85a032a33abc50fd6b'],
  ['a_punchout','2a98670f85924ec32877f9b3b51576ee49642a2602de8cf08d6122bec5c98fdc'],
  ['a_simple','883d8493d89906f620e849da19922a716380cd1673d45e8638b9c82c1e9c0bfc'],
  ['a_spec','fb01907ad7993ead874a0b6ed7abc6038d9f2736d07ae88abae89ca4f35cdc56'],
  ['a_specmap','8cda0bc8fc25d4950003eb8272ddcb52bea21262507c395d3ed375ad4d941496']
]);
const name=b=>b.toString('latin1').split('\0',1)[0].replaceAll('\\','/').toLowerCase();

export function originalLayout(pob,layout){
  return digest(pob)==='8d89f782b54053b9e77c2e0d18dc549d99aa694a8958ed311c265c5d63756e85' &&
    digest(layout)==='784116103d724b169270b65f817d81da0ddc946f89d45d6b07af69ac3f08c914';
}
function known(path){
  return typeof path==='string' && path.startsWith('appearance/') && path.endsWith('.apt') &&
    meshes.get(path.slice(11,-4));
}
export function originalProps(room,lookup,register){
  if(!room.lights?.length)return;
  for(const prop of room.props||[]){
    if(prop.previewModel)continue;
    const path=lookup(prop.template);
    if(known(path)){
      prop.previewModel=register(prefix+path);
      prop.localLighting=true;
      prop.originalStatic=true;
    }
  }
}

export function originalPropPath(source){
  if(typeof source!=='string'||!source.startsWith(prefix))return;
  const path=source.slice(prefix.length);
  if(known(path))return path;
}

// MAIN is on UV0. The original specular map reuses MAIN.a, whereas
// a_spec has no mask. Only a_detail_specmap reads UV1.
function subset(read,register,raw,v,count,flags){
  if(!raw || raw.toString('ascii',8,12)!=='SSHT' ||
     !(flags===0x1105 || flags===0x5205) || !count)return;
  const stride=flags===0x1105?32:40;
  if(v.length!==count*stride)return;
  let effect,mat,uv,slot,invalid=false;
  const maps=new Map(),samplers=new Map();
  chunks(raw,(t,b,p,form)=>{
    if(form)return;
    if(t==='MATL'){
      if(mat || b.length!==68){invalid=true;return;}
      mat=Array.from({length:17},(_,i)=>b.readFloatLE(i*4));
    }else if(t==='0000' && p.at(-1)==='TCSS'){
      if(uv)invalid=true;
      uv=b.toString('hex');
    }else if(t==='DATA' && p.includes('TXM ')){
      slot=b.toString('ascii',0,4);
      if(samplers.has(slot))invalid=true;
      samplers.set(slot,b.subarray(4).toString('hex'));
    }else if(t==='NAME' && p.includes('TXM ')){
      const path=name(b);
      if(!slot || maps.has(slot) || !/^texture\/[a-z0-9_-]+\.dds$/.test(path))invalid=true;
      maps.set(slot,path);
    }else if(t==='NAME' && p.at(-2)==='SSHT'){
      if(effect)invalid=true;
      effect=name(b);
    }
  });
  if(invalid || !mat || !mat.every(Number.isFinite) ||
     mat.slice(0,13).join()!=='1,1,1,1,1,1,1,1,0,0,0,0,1' ||
     !mat.slice(13,16).every(x=>x>=0&&x<=1) || mat[16]<=0 || mat[16]>128)return;
  const family=/^effect\/(a_[a-z_]+)\.eft$/.exec(effect)?.[1];
  if(!programs.has(family) || digest(read(effect))!==programs.get(family))return;
  const panel=family==='a_detail_specmap',masked=panel || family==='a_specmap';
  const main=maps.get('NIAM'),sampler=samplers.get('NIAM');
  if(!main || maps.size!==1+Number(masked)+Number(panel) || samplers.size!==maps.size ||
     uv!==(panel?'41544544014e49414d004345505300':'4e49414d00') ||
     (masked && (maps.get('CEPS')!==main || samplers.get('CEPS')!=='00000000020202')) ||
     (panel && (stride!==40 || !maps.has('ATED') || samplers.get('ATED')!=='00000000020202')))return;
  const address=sampler==='00020000020202'?'clampU':sampler==='00020200020202'?'clampUV':null;
  if(address ? !(address==='clampU'?family==='a_simple':family==='a_punchout') :
     sampler!=='00000000020202')return;
  const primary=stride===32?v:Buffer.alloc(count*32);
  const detail=panel && Buffer.alloc(count*8);
  if(stride===40)for(let i=0;i<count;i++){
    v.copy(primary,32*i,40*i,40*i+32);
    if(detail) v.copy(detail,8*i,40*i+32,40*i+40);
  }
  const basis=propFrame(primary,count,false);
  if(!basis)return;
  const originalProp={family,basis,address,specular:mat.slice(13,16),power:mat[16]};
  if(panel){
    originalProp.uv1=detail.toString('base64');
    originalProp.detail=register(maps.get('ATED'));
  }
  return {originalProp};
}

export function originalSubsets(path,mesh,read,register){
  if(!mesh || !known(path) || digest(mesh)!==known(path))return;
  return (shader,v,count,flags)=>subset(read,register,read(shader),v,count,flags);
}

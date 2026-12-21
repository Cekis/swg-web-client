import {createHash} from 'node:crypto';
import {chunks} from './iff.js';
import {paletteColor} from './characters.js';
import {propFrame} from './tangent-frame.js';
import {originalFixtureSurface} from './original-fixture.js';

// Each SHA covers the mounted L0 mesh before topology correction, the
// named SHT and its EFT. Keep individual material slots independent.
const sources=new Map([
  ['con_gen_energy_radioactive_lg', [
    ['shader/con_gen_energy_radioactive_arsd24.sht','e72979b83b1ba05b4ccf9a50256f6ac02955a4de2f683bca327fde649b6cde81'],
  ]],
  ['frn_desk_radar_topology_screen', [
    ['shader/w2_thm_yavn_masstemple_silverpipe_cs9.sht','01bacac1ea24eb0ca7461d8046c3e2b12e35242a3dfe690a955cf092f1dfe190'],
    ['shader/thm_yavn_masstemple_warroom_bigscreen_caes23.sht','546d7207f62a2aa2827a3aba6654d9494bb6451b06333a5373df035b407d6062'],
    ['shader/w2_thm_yavn_masstemple_warroom_central_cs8.sht','b0fc1cf5d467668f317d118b15c919c16979436a0a6051d7140187bd53a0b3bd'],
  ]],
  ['frn_kash_myyydril_cave_lantern', [
    ['shader/frn_kash_myyydril_cave_lantern_ascaeb34.sht','26b9c7328bfbcc2a3bfb8098f76182247d45d24fc2770f21737c172c2e9e13c1'],
  ]],
  ['mun_all_imprv_streetlamp_sm_s01', [
    ['shader/mun_all_imprv_streetlamp_sm_s01_ai6.sht','0dcfa2a89ba8cf047776d2ccd41dbd16038edac450e49c11ab279aa98c08a775'],
  ]],
  ['sayormi_tent_mobile', [
    ['shader/sayormi_tent_asc13.sht','ac7b73597468d62ad9533be9344678b3140f65bf5c7b52489438bf5290a8fb5c'],
  ]],
  ['eqp_comp_drink', [
    ['shader/eqp_comp_drink_aaes20.sht','5e56cc80f17e350ee0ef10d521116a13c708806d1ef64359b7e49d159504cedd'],
  ]],
  ['thm_prp_junk_s1', [
    ['shader/w2d_debris_plate_a_ads16_t2.sht','fa2f0d0bb3f62081d8283fc036e38623d4a0df9d3eeff632ad2d2b65ec9fc6b2'],
    ['shader/w2d_debris_engine_a_ads16_t2.sht','913b32b8db5b5c75a363cee4759ddbc1c0d6d2956d59d6621c7f000e70e6da96'],
    ['shader/w2d_debris_plate_b_ads16_t2.sht','4bf7a9721fe6239c3be847954c28abe0c6f1049453cfd230b9db6b7a710619af'],
  ]],
  ['eqp_comp_generator_turbine', [
    ['shader/eqp_comp_generator_turbine_ap10.sht','a6de2395f636936c817469aa0eb595e69d372ed7ea038031e4a626bc14a2596f'],
    ['shader/eqp_comp_generator_turbine_as9.sht','40af97ab85df592fc2985243cfd5514fc34e38d0ad541fd0134ce2f144f0a245'],
  ]],
  ['frn_all_trophy_mouf', [
    ['shader/moufhair_trophy.sht','596233910f614d31b59a451a204e73c62b93e5bbdde6822be72bb5401289af38'],
    ['shader/mouf_trophy.sht','fd70a3c7aa341902c2053c6e81ca2861310c9e12ef2c9480dd9a1fe668432640'],
  ]],
  ['frn_all_trophy_webweaver', [
    ['shader/webweaver_trophy.sht','57781a8e306bac63dffe3fa8bfc24b305c81f22176f337681f0b8886bb0a28c1'],
    ['shader/webweaver_trophy_eye.sht','b5093eea81afff5bc953b7d1d9f47e70d91962f1452ba85d905aebff51918faf'],
  ]],
  ['frn_tech_console_table', [
    ['shader/frn_tech_console_table_asae23.sht','a96dc9e3469f08b70708f23f6886c348370693a247eca6da4e968f69ab578a73'],
  ]],
  ['mun_all_imprv_streetlamp_lg_s02', [
    ['shader/mun_all_imprv_streetlamp_lg_s02_ae9.sht','8f28e3a251be4bb9335f1b3cdfa2c0fda373ab130a57f7c2e869b66e0d041496'],
  ]],
  ['poi_protocolarm', [
    ['shader/lom_all_aes17.sht','9dd853b194148fdd88e3a57f26e52578a1bcd48c74e1c2379d07d9e4b8fc1ca3'],
  ]],
  ['poi_protocolleg', [
    ['shader/lom_all_aes17.sht','d85f4e9313d6715771b96a05be6ffd43a14677db23672a1abde1071b81630a8f'],
  ]],
  ['wp_mle_2h_sword_axe_s01', [
    ['shader/axe_2h_a_aes17.sht','9d13bb66107c39f8e8c8dedd7cabe149de019a203c5182152fb106b8ecf45391'],
  ]],
  ['wp_mle_2h_sword_kashyyk', [
    ['shader/kashyyk_sword_aes17.sht','f5f5fc9b9fd591821060b6d98947cb4ded3a770d93ddfacb3c80a0e45142e743'],
  ]],
  ['wp_mle_2h_sword_s03', [
    ['shader/sword2h_c_aes17.sht','4e8787af7f03e14812024c76a533b057e834170df38d227d14b6cbdc6ef3f8d5'],
  ]],
  ['wp_mle_lance_kashyyk_bladestick', [
    ['shader/bladestick_a_aes17.sht','7ce4165480a2b5ef4f26801def3cc9946f8baa06ac0b6ee02ae86af79994db09'],
  ]],
  ['wp_mle_lance_massassi', [
    ['shader/massassi_lance_aes17.sht','47b4dec3bb99dfc7180e89eaa4aa2283e07f2a3ddc74fd4b5163b6e85a73847b'],
    ['shader/w2r_massassi_lance_asa15_phong_t1.sht','0b15852c327c67d9a0d73aa7dd67a2eceada6848d41a94dc20cbc66dcb68cc29'],
  ]],
  ['wp_mle_lance_nightsister', [
    ['shader/lance_nightsister_a_aes17.sht','463eebdb8fe18cadd005199861826f3c9e1a8dfe383d99e9df1b751d81bb5872'],
  ]],
  ['wp_mle_sword_massassi', [
    ['shader/massassi_sword_main_aes17.sht','a6d9cfe359f0b9f0be9973a89cd2102d6d9c469307a3d64769c889cdb900eefa'],
    ['shader/w2r_massassi_sword_main_asa15_phong_t1.sht','219a6257da4259710e87b766a2fcf1165c424053f3a1403965a5ce0338ddb72e'],
  ]],
  ['wp_mle_sword_rantok', [
    ['shader/rantok_sword_a_aes17.sht','89cd0fbef9082226e86b9f08da2b398e5adfe6b4855d334c6c307aa3238fe382'],
  ]],
  ['poi_bunk_mine_conc_door', [
    ['shader/w2d_bunk_mine_rust_panel_ad8_t2.sht','57d5b5d31fd804b564b03120efa992eb69df913654beb818a087bd2e2e0eb03c'],
  ]],
  ['frn_sordaan_armory', [
    ['shader/frn_sordaan_armory_asc14.sht','48cd0224a40ad304c95c7953300ecec255722a23fa7ad9434df334bd9afcc33e'],
  ]],
  ['myyydril_cave_egg_sac', [
    ['shader/myyydril_cave_egg_sacs_aesc22.sht','db7a92fa87220e935ec17fa81388c1edf9fb476a4cb7d7a2a74c78ff19607b06'],
  ]],
  ['myyydril_cave_egg_sac_cluster', [
    ['shader/myyydril_cave_egg_sacs_aesc22.sht','d03731af7fd0433e71feb125e10e783280a4bb25c493d636c74ef3313b93e8e4'],
  ]],
  ['myyydril_cave_egg_sac_hang', [
    ['shader/myyydril_cave_egg_sacs_aesc22.sht','88c7139a83f49c1e717a25e5d8e61f956df89198bce9cf44339a26a2386e2202'],
  ]],
  ['myyydril_cave_egg_sac_hatched', [
    ['shader/myyydril_cave_egg_sacs_aesc22.sht','41189c13fad1f1af2b94196bc51015c7dcd07b8b65ce5840b626a61620f0a435'],
  ]],
  ['poi_r2_head', [
    ['shader/astromechs_making_hueable04_r2light_aef11.sht','9a22aab0077036e8a874a53e508638d27871da0f40bd42b8d1c3367a878bb10d'],
    ['shader/am_head_r2_s01_hces24.sht','7cc55759a68464f8e7ab8c4c21fb2d60d4852619b654c17a0a3e9eee192d5fce'],
  ]],
  ['poi_r2_leg', [
    ['shader/astromech_body_hcsb21.sht','46dfd26b4a7a622b6a29fd146cddda2714703d328787ad996d2005d53f94b4a4'],
  ]],
  ['poi_r2_torso', [
    ['shader/astromech_body_hcsb21.sht','f5e389b9c6df17a333076dd467da1552a42e486a4a1e806915a1ce3b6df8012f'],
  ]],
  ['poi_r5_head', [
    ['shader/am_head_r5_s01_hcsb21.sht','6083e706267b1e8132982b270f612bb9be11e835c9bbf54cf2292340010318ef'],
    ['shader/am_head_r5_s01_hcsb_top21.sht','6083e706267b1e8132982b270f612bb9be11e835c9bbf54cf2292340010318ef'],
  ]],
  ['poi_r5_leg', [
    ['shader/astromech_body_hcsb21.sht','d36687092ffcef3bf979b694954a9bae672a17f392d8e50d424ac486e2adeab1'],
  ]],
  ['poi_r5_torso', [
    ['shader/astromech_body_hcsb21.sht','7d7511ff834a295111249a5f3274d9fa22e8590a8365b73bc063efd84b13dc73'],
  ]],
  ['poi_ra7_powerdown', [
    ['shader/ra7_all_hue_hces24.sht','a7484509db9daf4e3a2c86446c2fa377802432541f8bbce70c886cba84de1d36'],
  ]],
  ['poi_tato_skel_krayt_arm_s01', [
    ['shader/w2d_poi_krayt_bones_ad8_t2.sht','58628b028e297733b135b01c61feab1cbb27c64b85940b92717dd50426d44cbd'],
  ]],
  ['poi_tato_skel_krayt_arm_s02', [
    ['shader/w2d_poi_krayt_bones_ad8_t2.sht','451e70b97ff4ec49c8792ed6c18d3b498d014075e6e5b738148e85adfcab37bc'],
  ]],
  ['poi_tato_skel_krayt_foot', [
    ['shader/w2d_poi_krayt_bones_ad8_t2.sht','871533fb6f4b81e28126deab47dfbf055bda224616170c623d735190ead7d943'],
    ['shader/w2d_poi_krayt_skull_ad8_t2.sht','679e174b1a31a579f689fb2956536d40f9df7daa793346af34727dc7a5253932'],
  ]],
  ['poi_tato_skel_krayt_leg_s01', [
    ['shader/w2d_poi_krayt_bones_ad8_t2.sht','f33cdb9efeb8618a81452cbf972bbf80b6442bae9c92ca1dfdeb65b11640eb25'],
    ['shader/w2d_poi_krayt_skull_ad8_t2.sht','2d00ce768cec0bcf74d6d0fb3f505314a1b7131092f0d2b241c13a095ac32326'],
  ]],
  ['poi_tato_skel_krayt_leg_s02', [
    ['shader/w2d_poi_krayt_bones_ad8_t2.sht','5f9559414312a6fcad89f9c64ac7f28a8d33e5584d4233a344ae261acb984eb9'],
    ['shader/w2d_poi_krayt_skull_ad8_t2.sht','e530711e25eff614cb3975ccb9cfb521c10fa26f018c44cd035bf74dc0dfd847'],
  ]],
  ['poi_tato_skel_krayt_ribcage', [
    ['shader/w2d_poi_krayt_skull_ad8_t2.sht','3e9d079dbb1505db5fecad5acf65e4b956a12a56ebb679806ff6cc418492cb0d'],
    ['shader/w2d_poi_krayt_bones_ad8_t2.sht','1b0d8fca87b37958c5afb79a88f3f6fbf08832bcca6045a59131ce44721f36c1'],
  ]],
  ['poi_tato_skel_krayt_tail', [
    ['shader/w2d_poi_krayt_skull_ad8_t2.sht','a9c696870ffb94cdccfb0d41ca978e5e9814b347f6c638a94bc2823d647b5e89'],
  ]],
  ['thm_kash_column_wood', [
    ['shader/woodcolumn_asc14.sht','591afa4cd1dce00e5cbdcca366b03af481b4739dfd87d8d597d99024e9bfb03a'],
  ]],
  // Non-prelit opaque programs. Each matched pass takes UV0 MAIN;
  // a_specmap_bump takes UV0 NRML and DOT3 set 1. MAIN.a is gloss.
  ['dsdebris_tubesmall', [
    ['shader/w2_yavin_dsgun_b_as9.sht','a4a43cba486d3b4a18749abf9b921d05d811d897ffb2e29e2c85bc16c99b92fe'],
  ]],
  ['eqp_datapad_s2', [
    ['shader/w2_eqp_datapad_s2_as9.sht','1fabd46323552585b678d37ae85ffc8633149a1c0a8164fb01e9db71149b45d7'],
  ]],
  ['eqp_medic_bacta_tank', [
    ['shader/eqp_medic_bacta_tank_gel_ha7.sht','571c4da0301370acd1fd31745c054897f32af3a8441bd9e567556f44461a5cb4'],
    ['shader/eqp_medic_bacta_tank_gel_aaes20.sht','5a8d5de5e3b96fb5d08ad7c425f0c05a3b555c304ae6135e20ce4c557858e225'],
    ['shader/w2_eqp_medic_bacta_tank_base_as9.sht','667b823343a4578b82eb72678774a4b7716fb052b64dab8e83e9d99cb810d804'],
  ]],
  ['eqp_medic_bacta_tank_advanced', [
    ['shader/eqp_medic_bacta_tank_advanced_s01_aaes20.sht','2545a737647c735f6e7c9adc3539303afc34176e9d8e3ab7afaa8f0cf780c91f'],
    ['shader/eqp_medic_bacta_tank_advanced_s01_ha7.sht','6e51e53d04e960958f8839b1598d60b45d883998b1bb961492b00565d5216d00'],
    ['shader/w2_eqp_medic_bacta_tank_advanced_s01_as9.sht','10cb712b1742a6b3cd05ee544001d594625c495a96c4b4ebc1afc0a1bb37ca5b'],
  ]],
  ['eqp_tool_sensor_beacon', [
    ['shader/w2_sensor_beacon_as9.sht','252a99a85064fb5a9e70252d43c343f118460e2c9f263e4f097ad84ed3d20e5c'],
  ]],
  ['frn_all_lamp_free_s3', [
    ['shader/w2_frn_all_lamp_free_s03_as9.sht','96bb0ea3803ed68e9879fbc2d4ce668b33b9efd1199ea67e82bae7c48689f400'],
  ]],
  ['mun_all_military_wall_weak_impl_s01', [
    ['shader/w2d_impl_concrete_a_ad8_t2.sht','93044fc8e83cbd83ee5b14199647a4cb78b79dcc209c577b5c659724110ca52b'],
    ['shader/w2_impl_metal_a_as9_phong.sht','e303474ba94c079bd6407944917516789d12482bafb21c8ec85c6e392a42f9d2'],
  ]],
  ['poi_all_construction_metal_pile', [
    ['shader/poi_all_construction_metal_pile_128_asb14.sht','523dc401e661be82a837d6182deb04c6e63027b865bc90970e6e449b72c4f51f'],
  ]],
  ['poi_droideka_powerdown', [
    ['shader/droideka.sht','802a28ef34ce559174e10dcb6c66922bad8daf89bb8a38fe63fcceb2c33c012b'],
    ['shader/droideka_glow.sht','a470d16871408353e943e0a8185a5836186f94fbeeb16dc522ba58fea6de506f'],
  ]],
  ['poi_lemedical_powerdown', [
    ['shader/w2_le_repair_droid_as9.sht','90b194b0b0e7fa0bd197d6e0b7c548dd75a1704f420ef7aad02d60c6114c80a5'],
  ]],
  ['poi_r2_powerdown', [
    ['shader/astromechs_astromechs_making_hueable04_r2light_aef11.sht','e1a380b5becdff09d8b011d3350d782bb35f7755a1be81b7f47ffe0723a3fefb'],
    ['shader/astromechs_am_head_r2_s01_hces24.sht','023b2903b1ec31bf6a0b6169c91ea7e0df4539d7c3caa868a8d2ccfdc170cc18'],
    ['shader/astromechs_astromech_body_hcsb21.sht','e5d9f560ae551577a777a0d45c0c33ac52bcb07d3e250ae705cd3289de37a499'],
    ['shader/astromechs_astromech_body_asb14.sht','2a6882d7c8c8995cd41a91a944af0c8fd50bb8fde8b3050abfdcbe6dc2a757a5'],
  ]],
  ['poi_r3_powerdown', [
    ['shader/astromechs_am_head_r3_s01_haces30.sht','2b99c6bf189d1994520c73ba83dd25ed1f99ce0048bbc736dc8269d5d992ea1c'],
    ['shader/astromechs_astromech_body_hcsb21.sht','07278c124ff7471f23c0127a080c2fa0853f9d260ce8d5f52c040e5b29849598'],
    ['shader/astromechs_am_head_r3_s01_as8.sht','f887bd9a56b873131aac45e7b977332e964d6221eb0d8e9e3d10bf5e265b8314'],
    ['shader/astromechs_astromech_body_asb14.sht','8d76f3b694c94d99bf0c8b1ececbcf77231c08e8add6274d8512a527a34737e5'],
  ]],
  ['poi_r4_powerdown', [
    ['shader/astromechs_am_head_r4_s01_hcsb21.sht','bc1e68b7eb38650705a6b6c7c0117ad26cba7a8c82ad9587bc0b517d11f5cab5'],
    ['shader/astromechs_astromech_body_hcsb21.sht','fd6dc08aadd04b26831637b6908fbffca084237aa647c897213a1d31ccbc91ca'],
    ['shader/astromechs_astromech_body_asb14.sht','27241993ce9602c9f701e4e00a3cbf0870d59e1f382a28649ef9377786078b2b'],
  ]],
  ['poi_r5_powerdown', [
    ['shader/astromechs_am_head_r5_s01_hcsb21.sht','1f7f98042cbe1f657ea60457da21e7ba41c95bb7d67f3076d4f85362e817712b'],
    ['shader/astromechs_am_head_r5_s01_hcsb_top21.sht','1f7f98042cbe1f657ea60457da21e7ba41c95bb7d67f3076d4f85362e817712b'],
    ['shader/astromechs_astromech_body_hcsb21.sht','c7a4203235ba98cf3e5f3d250f6b05d24eb4fe82fe9aa8aba70d85b8875bb511'],
    ['shader/astromechs_astromech_body_asb14.sht','a894ec34d3050d1b6a36e433828aa3d4391f3861462d9962659d4de51d0c005e'],
  ]],
  ['thm_dant_lizard_skull', [
    ['shader/thm_dant_lizard_skull_asb14.sht','b4675f861bed128690066463746ee7557b5c3e1e591e5c4650e709b0b55e96b7'],
  ]],
  ['thm_tato_debris_s08', [
    ['shader/w2_tatt_metl_floor_roundgrate_as8.sht','87eac6263e3fcfcf2e0d70ddc729a7d07e8e3a9cae83b6cbab204283c7612ebd'],
    ['shader/w2_ins_all_metl_horz_streaks_as9.sht','c826c93875da475ebe8e74dcbc9a54e1596c807d3aa06ea9fc4b24a9ac787dec'],
    ['shader/w2_generic_metal_as9.sht','b005a62d10cbe67fd1b906910538587ecb01a981a96aa8314dd9bf4d2a38c851'],
  ]],
  ['wp_mle_axe_vibroax', [
    ['shader/w2_axehead_clan_as9.sht','9f84ade96aef5d65cd9f09c56775e84d0190329ea8f10b87937f0d4f37456b37'],
  ]],
  ['poi_all_impl_crate_big_s01', [
    ['shader/w2_impl_int_wall_metal_ad8_t2.sht','e17428cfdb09eb04b2ed0d6432cdfc88ca529696c454cf9deb7db8bc35cb0424'],
    ['shader/w2_impl_int_details_bunker_a_ad8_t2.sht','57ce65c521ed1d8e1f20da46e8fb89f4c8082a5b2d04e9dd78bb2361fbc77350'],
    ['shader/w2_impl_int_wall_b_vents_ad8_t2.sht','2aaba813bef42b26134698e2b56e4317cc88c2d720adf7d73627c2ae7cef9ef2'],
  ]],
  ['poi_all_impl_bunker_pillar_s04', [
    ['shader/w2_impl_int_wall_metal_ad8_t2.sht','47b013f71cbb03eff3a34f9df4fece23164f4c6d597959212488992c56391378'],
    ['shader/w2_impl_int_details_bunker_a_ad8_t2.sht','dbb69b31b4d00c3427a507f8a5068b16cfe4b9113121cb2c6e60372528842bf7'],
    ['shader/w2_impl_int_wall_b_vents_ad8_t2.sht','96c8536640fb16242301e458df9cd2d2007dded8d55305a36b022af1bc74ce20'],
  ]],
  ['thm_dant_jedi_temple_pillar', [
    ['shader/jedi_pillar_a2db18.sht','8eb7d8692e7e639aca049c46d4cb928019dfddd0f9bc74210514236d98bcbf9d'],
    ['shader/jedi_stone_fallback_a2db18.sht','f8d5dcdfe6747fba9ada674d6c6cf2af0a1b6c06303eee600e407dd167cca7af'],
    ['shader/jedi_stairs_fallback_a2db18.sht','b1278e1d23c04d2ca53a89c6766f5720f845d5cf1b6ce5602a0267667f75d945'],
  ]],
  ['thm_dant_jedi_temple_pillar_med', [
    ['shader/jedi_stone_fallback_a2db18.sht','19bd598593e4cbb68edb16a636565cd4e0403e7b466fa3aaa548620e6778428b'],
    ['shader/jedi_pillar_a2db18.sht','ce5a7d9bdcdb01aa58556b683ccd7be0bf4c6ddc422a7e86a9b13ca960e06ac4'],
    ['shader/jedi_stairs_fallback_a2db18.sht','93e1731f492cd9df5e2163e20d921d17458b33cb88668bfa4a7999e2447b59d3'],
  ]],
  ['thm_dant_jedi_temple_pillar_fallen', [
    ['shader/jedi_stone_fallback_a2db18.sht','263adf1430fc12ae56d2fc5606246c7238d86adf19150972b644dbe5229d96d8'],
    ['shader/jedi_pillar_a2db18.sht','c5d87ff6216253ccf1ed0830af59c839ecd979531dc4cc1736f8ddbdd28e8a6c'],
  ]],
  ['thm_dant_jedi_temple_pillar_sm', [
    ['shader/jedi_pillar_a2db18.sht','00c3acfd00b72776db394b2ad94e55ea3509fc54c690bf87b3ee9dee9b4d5d7c'],
    ['shader/jedi_stone_fallback_a2db18.sht','6046fc550fd7db8904f87513b9b9e4e0c799b4ad34d1dfa516e71dd99ad77bb0'],
    ['shader/jedi_stairs_fallback_a2db18.sht','d737e72db428df5d94533ab807934797504214267f3f6805adb9caab77d8f571'],
  ]],
  // The security scanner and stationary terminal faces use the original
  // single-sampler a_emisadd pass. Their opaque cases stay independent.
  ['eqp_security_scanner', [
    ['shader/eqp_security_scanner_base.sht','6a5c53b7268f6a6cb8e0b15760ac0d777bfe091e9f0cd32738d053431ca2287b'],
    ['shader/eqp_security_scanner_scrn.sht','7163f86d2b2628075b8e6889488030e4339b30fc9f23ab803221fe8dffaf91c8'],
  ]],
  ['frn_tech_console_tableglobe', [
    ['shader/frn_tech_console_table_asae23.sht','beea4f355d9770fdb55634a1692e7b05bb17798c0b6da6354e094ddede828768'],
    ['shader/frn_tech_console_tableglobe_screen_ae9.sht','083a94ab3994d5d648d3d06986612390a24ebc2ba9251268bcd6542102aabcc8'],
  ]],
  ['frn_all_data_terminal_wall_s1', [
    ['shader/w2_frn_all_data_terminal_wall_s1_base.sht','6a47e792510785c6902aab2ee8aa616fb523e8a7d2b0b178f3c5b4f15eb747e5'],
    ['shader/frn_all_data_terminal_wall_s1_scr.sht','6ff924f94739d37810ba61675e2b059f694b60336e7e7f055622061f76701753'],
  ]],
  ['eqp_medic_medical_console', [
    ['shader/w2_eqp_medic_medical_console_base.sht','17a33463112a8d20e3471c2b5e251113b154cba956cc472733a04521ecdb407e'],
    ['shader/eqp_medic_medical_console_scrn.sht','468240b81c0265058ac8f30516813657101e12d7dc64c1c8f4323f9e153244f6'],
  ]],
  ['frn_all_data_terminal_wall_s2', [
    ['shader/w2_frn_all_data_terminal_wall_s2_base.sht','1cf3339434fe10c362b37410457211721ff1132b208e5f43506acfc110b69dbe'],
    ['shader/frn_all_data_terminal_wall_s2_scr.sht','fe5939823c3a1abf5bab4e54a46da063cdc73529f719589d1a5a3e66cb2e0391'],
  ]],
  ['frn_imp_data_terminal_s1', [
    ['shader/w2_frn_imp_data_terminal_s1_base.sht','41ece5e5ea890680ef33849aaab9b5ecd251af39a4f87526e05f7d1efe1219e8'],
    ['shader/frn_imp_data_terminal_s1_scr.sht','ed18967d809ca6e0afcce1db7ac3142bcb9bad97faa4b7e4b2f5ea4690dcfa0c'],
  ]],
  ['frn_imp_data_terminal_s3', [
    ['shader/w2_frn_imp_data_terminal_s3_base.sht','0e76e18edfee5641dba24e52ef5e93c7f7afb788037c9df203ed66771596fa19'],
    ['shader/frn_imp_data_terminal_s3_scr.sht','8f211675500fda0052d53c2b4b88eb91ac3a8db0ed22c1aea8af5a69ed56c657'],
  ]],
  ['frn_all_data_terminal_wall_s3', [
    ['shader/frn_all_data_terminal_wall_s3_base.sht','6710f9d8f068d93c41b6817781bc7bea393aa81472b3f52b93d5cbef86c8aa8d'],
    ['shader/frn_all_data_terminal_wall_s3_scr.sht','747b8bab9313156b350697dc8b8e0e63c0b370655fd277b27e825c0f0acecc2b'],
  ]],
  ['frn_all_data_terminal_free_s1', [
    ['shader/w2_frn_all_data_terminal_free_s1_base.sht','f2783b8136d87b86564f26df71337e6276ad4a75df5a515c8581bfd055144afc'],
    ['shader/frn_all_data_terminal_free_s1_scr.sht','41dfe43fd25444a3efe6cc62abe9ae7c36fdbcbb89acb71b28f690f79d9603b6'],
  ]],
  ['eqp_medic_medpack_lg_s1', [
    ['shader/w2c_eqp_medic_medpack_lg_s1_hc8.sht','ca1d108eca20ca6a5bc28e06beb1d38ab5289e833aad274ba1d82666e1deb4a7'],
    ['shader/eqp_medic_medpack_lg_s1_gel_aas15.sht','889383c471decc8ddcea3a5571d54b6a0cd3256ba0733ecb48d544f96fc95261'],
  ]],
  ['edb_con_ration_kit_lg', [
    ['shader/edb_con_ration_kit_lg.sht','6409f951c2c0093afbbe6372041a85a970cdedf30e2bd66eabb5dccfc5f3dad9'],
  ]],
  ['thm_tato_cave_rock_med', [
    ['shader/w2_rock_cave_gray_walla_sloped_asb13.sht','ea1413dc9b1bdbbb4cc7f81098d2423819bb75ade4ae3d1c02572870bb902ffa'],
  ]],
  ['thm_corl_power_box_node', [
    ['shader/power_bluelight_b_aaef17.sht','448e51333c42235173ba788d5b6262b6b70f6901f67c594bd6cdfdb045bd55bf'],
    ['shader/w2d_power_grill_a_ads16_t2.sht','5389652a295b481cc681adc7d9158ee41b1c801dcf67fdd4ba0142cf228d336d'],
    ['shader/w2d_power_box_side_a_ads16_phong_t2.sht','0e29bfabe0e8a3a3d45c435fa299d7311a1d0dc120f46909fa6f90a9f37ef770'],
  ]],
  ['eqp_mun_ballot_box', [
    ['shader/eqp_mun_ballot_box_base.sht','7fe949c496cc81d52b7db144fe4c679ec6f69a830104c8d809ff6d3549282987'],
    ['shader/w2a_eqp_mun_ballot_box_wire_ab_t1.sht','01fa9b81c306f11661afe4f75b3155d2c795819058d702c550f28de9eb6fb30f'],
  ]],
  ['poi_lair_web_s05', [
    ['shader/poi_lair_web_aas15.sht','a93efe4a212aae51868e94fe65b3c81bded6ec4525befae0cb4d0f5dd7293eaf'],
  ]],
  ['frn_all_chair_metal_s1', [
    ['shader/frn_all_chair_metal_s1_aes17.sht','a6688aee7ae49ec3b83e43fbe58dabaa8530d863d4a5e068474aa6d12c6e91cc'],
  ]],
  ['frn_tech_command_console_s01', [
    ['shader/bunker_console_impl_s01_ae9.sht','ac753f02bc5554005715f4006710df5351c687ea10c6905bb603b350a5cfaf23'],
    ['shader/w2_impl_int_details_bunker_a_as8_phong.sht','490d682eb1a5e32fc32934980e99b5085366bb487f9d74ad2240e00fadbc614d'],
  ]],
  ['thm_tato_cave_rock_lrg', [
    ['shader/w2_rock_cave_gray_walla_sloped_asb13.sht','31f1dc355d0c985cbba83b3c5262c29cd7d636e0b395c4a168ca9190f6df126b'],
  ]],
  ['thm_all_cave_stalagtite_damprock_c3', [
    ['shader/w2_thm_all_cave_rockwall_damprock_a1_cave_rock_damp_wall_blend_as8.sht','c6c1834f3ca33ec7d8e0ef2eddb72aa796f269efce146a5bb5023c6ede77e170'],
  ]],
  ['poi_all_impl_bunker_pillar_s01', [
    ['shader/w2_impl_int_wall_b_vents_as8.sht','233b1d421567cfb659feb804603fda4428e57b79ea0c81fca8c0cd07ffdd2f48'],
    ['shader/w2_impl_floor_a_edged_as8.sht','360ecbe3bcbb095231803d523d4780256d6de9cab773995c8633b4b16bd9d439'],
    ['shader/w2_impl_int_wall_b_blank_as8.sht','78496fbe86db99bdf499e6651ce809f9dcbad5ed0e63c3941af3c98ad23da8ab'],
  ]],
  ['poi_all_impl_bunker_pillar_s02', [
    ['shader/w2_impl_floor_a_edged_as8.sht','d0f762e76f9a56d6bfbd96558227f1bf35a3dc87a01a309405a31ad5a1d778f3'],
    ['shader/w2_impl_int_wall_b_vents_as8.sht','cccecbedbc80009f1634825e7b292ba8fef825c7976a6bc21ad81a02d638eb51'],
    ['shader/w2_impl_int_wall_b_blank_as8.sht','222c6cc3080eed3c8ed7adc743e97ef1c7bc857e413399a2e3c7f3993b49cf84'],
  ]],
  ['dsdebris_conduit', [
    ['shader/w2_yavin_dsgun_a_as9.sht','3c60fc7f06e0ba5009a232304518d83ab8fa0de559adcec696bd8b0d2891919f'],
    ['shader/w2a_radl_dsdebris_wires_aa7_ab_t1.sht','ef82f625bf8efd6275ed711609a2a58468e3db074620c57aa29651031cd7611b'],
  ]],
  ['poi_lair_web_base', [
    ['shader/w2_decd_hollybark_as8.sht','13312bb9c7f9b89ff11534d881aad383ebc09a23c7a39848b182afbe9625667e'],
    ['shader/poi_lair_web_base_aasa21.sht','ec0dbb7f24c05762e37ec49f28b689965f70057ea13b4e27c1f6497923219737'],
  ]],
  ['thm_all_cavewall_damprock_a1', [
    ['shader/w2_thm_all_cave_rockwall_damprock_a1_cave_rock_damp_floor_as8.sht','60462a5891510645d6bc2c20ba207b85a8c23b2c9ec507b60b2aae9d96bfbf49'],
    ['shader/w2_thm_all_cave_rockwall_damprock_a1_cave_rock_damp_roof_as8.sht','a982611008c0a97efe36de921feea9100033c5ed2e5c906da10ebee44805e578'],
    ['shader/w2_thm_all_cave_rockwall_damprock_a1_cave_rock_damp_wall_as8.sht','841dd5f55ba0bc778b6b3d37c24b045587093ed815948a5d22c25f39937e2dd0'],
    ['shader/w2_thm_all_cave_rockwall_damprock_a1_cave_rock_damp_wall_blend_as8.sht','287b41c1c1b345b7235a16e7a291e9b790853f4dd523478d8d652897f51ef13b'],
  ]],
  ['thm_tato_imprv_palette_s01', [
    ['shader/w2_thm_tatt_mtl_rustb_as8.sht','07a56fcaf0cb1defcff018a4b59cb2087dff23421c8d946b1cea97954a46069e'],
    ['shader/w2_metl_paneled_edges_as8.sht','d10b77651aaced559238595339ec76a0f0a37b78ddf58ea1a01b4b49f0fc0b40'],
    ['shader/w2_metl_paneled_darkbrown_as8.sht','701d2999f8675b52cccc85426e0b4cab0bfc36bb8f2fbd9002b0677517a7a418'],
  ]],
  ['eqp_diagnostic_screen', [
    ['shader/diagnostic_screen.sht','afd6deea73ec3a6756bf664b007e71907ee4737a3a1848dcfe9f5b0d9cd41909'],
    ['shader/w2a_diagnostic_screen_screen_ab_t1.sht','7852dcc6b193141e73e57302d43d13e65c36283853dd634415945a45716b7df4'],
  ]],
  ['poi_r3_head', [
    ['shader/am_head_r3_s01_haces30.sht','372f7526be34e06c04117fba1466ebd0da23e1482fc34d23e5d501ba808ec75e'],
    ['shader/w2_am_head_r3_s01_as8.sht','8ea29f421d12dc4cada1ec5ed0ae0a92949b28b9b9612663f3c16f4677ed4f2b'],
  ]],
  ['thm_corl_power_connector', [
    ['shader/w2d_power_tank_a_ads16_phong_t2.sht','423bd2f0c230261b83e5534089fdade041bc5c73c6706f9f5bfbfa8c946de23d'],
    ['shader/w2d_power_connector_a_ads16_phong_t2.sht','87bd99c90ccdde4c04461610f414543a400738789720e9710b37cdc74c54e813'],
    ['shader/w2d_power_grill_a_ads16_t2.sht','edd7c97d261b1fe11f98b0598cacc546ba8e52e87f09ce1ff8d04965a2a19e74'],
    ['shader/power_bluelight_b_aaef17.sht','b7ab8edf9abe069aff2cfc5aa71ab6889e3044e2d914174591225dc8bca670be'],
  ]],
  ['thm_corl_power_arial_prime', [
    ['shader/w2d_power_antennae_body_a_ads16_phong_t2.sht','0295f173da12bc632f5b4828620a3ceccfd55a579c415e22defaaab8f6ba5420'],
    ['shader/w2a_power_antennae_a_aa7_ab_t1.sht','9bd99c85206e4fa7f4924606b45df01911eb8be1652a2d7e76519c5d5d81fe07'],
    ['shader/power_bluelight_b_aaef17.sht','f4f500a0683935b4b165e8ecdb692e588f8183b78d82889a8f8613125749387c'],
  ]],
  ['thm_corl_power_arial_thin', [
    ['shader/w2a_power_ring_a_ap10_pb_t1.sht','cc7e4ee5f53b5c3ab9bdc7966ed1865d4786e6df65e9261fcce5c02dac8b1535'],
    ['shader/power_bluelight_b_aaef17.sht','a717e69390fd702ce12af2f105f73466ba2f7b6ef58fd234f62cacb72659ca16'],
    ['shader/w2d_power_antennae_body_a_ads16_phong_t2.sht','e7b59618e9f75f4ff35b7f2ba8b854a2c9c2a6d931fbb2fdc6bee661291df38e'],
    ['shader/w2a_power_antennae_a_aa7_ab_t1.sht','0568a5dfe99b94298c575ba362590f21ca58098e31445d0fe9b1eea53a7aa99c'],
  ]],
  ['edb_con_tato_jar_guts_s01', [
    ['shader/jabb_glass_a_aaes20.sht','74e6e455faf722eb0b1e7c9352e517f6f2c7dcc260747792081beb7e3740bc4b'],
    ['shader/jabba_metal_pole_aes17.sht','ad161baec56acc18421a37c1ff923283009f4052797d7ba62b133c307e07f80f'],
    ['shader/w2_meat_b_as8.sht','ac7336daf4d3592779862d66396902445ac06a4b33ad609c6bfc3ace32fd790c'],
    ['shader/w2a_jabb_glass_c_aa7_ab_t1.sht','3e4f171c87ea841cd0b6c3c8008ad75452c94638888a124d1d02e644bea9cc12'],
  ]],
  ['eqp_comp_radical_enhancements', [
    ['shader/w2_eqp_comp_radical_enhancements_as9.sht','c7ca99afebd4c725fef5379ace961bd5eb27957035b6e3a3e5b7cef6d1478593'],
    ['shader/eqp_comp_radical_enhancements_aasa21.sht','e86d64f46b702f784e2940260c96f34357d8bd95227f7aaedd8968b0caef0330'],
  ]],
  ['poi_all_impl_bunker_pillar_s03', [
    ['shader/w2a_impl_int_wall_parts_01_ap10_pb_t1.sht','f10f535a4f24ab428bf210560b75a8d605f9e812cc9ceba06709b8697a27c12f'],
    ['shader/w2_impl_int_wall_b_blank_as8.sht','4589cb628bbffb1047cc898af4bd6b533cf41af3c65512c28f58c7d0559a7db8'],
    ['shader/w2_impl_floor_a_edged_as8.sht','966886a8b9463fc9f8ae7415e5577f0a6f02972aacb69cc02108605d3567f306'],
    ['shader/w2_impl_int_wall_b_vents_as8.sht','bc91cdedbcd27cb14c4f00e03337d3f6b8528f0f9b392ff101ae2c9b0ae22876'],
  ]],
  ['thm_corl_power_transformer_s02', [
    ['shader/thm_corl_power_transformer_combo_asbe22.sht','3d647114fd78d9faa95607347bb6509a8e8651c1cd52e83d6c93e8b1bcc17bd9'],
  ]],
  ['eqp_bacta_tank_lg', [
    ['shader/thm_newbie_bactatank_asbe22.sht','b4dc7dae64d29ac808313b06bde8a60f6d401ebf8d18a350253965467a08a9e3'],
    ['shader/newbie_tank_alpha_aa7.sht','64511be9154d302890c54bf26f689b7d479d7c2c32d866afccf065aebca31a71'],
    ['shader/newbie_tank_window_alpha_aa7.sht','053fc92890de6f3c7f6f4a1a633ca23a74054bf710c9b3a2ea03646a37de09d0'],
  ]],
  ['myyydril_cave_slime_stripb', [
    ['shader/myyydril_slime_hang_hasc20.sht','c2ff34c13bf6a11f9c26b0951c0dcf346d51816e7b3aade8a3f5c1856e65bfb3'],
  ]],
  ['myyydril_cave_slime_stripa', [
    ['shader/myyydril_slime_hang_s02_hasc20.sht','0e3114a20dc2f24cb229671f0a093b20904d4191d1af982aae6143bdd60d44c5'],
  ]],
  ['myyydril_cave_slime_canopy', [
    ['shader/myyydril_slime_hang_s02_hasc20.sht','0526711565cf79b004369a795ccc9f835f5f6c1a925133db8bf716952ff1c189'],
  ]],
  ['thm_all_cave_column_damprock_a2', [
    ['shader/w2_thm_all_cave_rockwall_damprock_a1_cave_rock_damp_wall_blend_as8.sht','41778c8ed6c7b3358be76b8d5f4417f9baea86b98f6314b2ae4c4b7b078c3d0b'],
  ]],
  ['myyydril_cave_slime_stripc', [
    ['shader/myyydril_slime_hang_s02_hasc20.sht','a55e71ffd9b9f433e552063aa9c620bdd91a37a5346453c3389e364f1b3aeee1'],
  ]],
]);
const prefix='sector:';
function slots(path){
  if(typeof path==='string' && path.startsWith('appearance/') && path.endsWith('.apt'))
    return sources.get(path.slice(11,-4));
}
export function sectorPath(key){
  if(typeof key!=='string'||!key.startsWith(prefix))return;
  const path=key.slice(prefix.length);
  if(slots(path))return path;
}

export function sectorProps(room,lookup,register){
  if(!room.lights?.length || !room.environment)return;
  for(const prop of room.props||[]){
    const path=lookup(prop.template);
    if(!slots(path))continue;
    // Static scenery uses the SSHT's REP0. Inventory and resource items
    // can replace this image at runtime and do not share this route.
    if(path==='appearance/con_gen_energy_radioactive_lg.apt' &&
       (prop.template!=='object/static/item/shared_item_container_energy_radioactive.iff' ||
        ![3,10,13].includes(room.index)))continue;
    if(path==='appearance/frn_desk_radar_topology_screen.apt' &&
       (room.index!==22||room.name!=='bedroom'||prop.template!=='object/tangible/furniture/all/shared_frn_all_desk_radar_topology_screen.iff'))continue;
    // Fitted meshes and the original Transition 6 keep their geometry
    // keys. The extra state belongs to the light rig of the owning cell.
    if(!prop.previewModel)prop.previewModel=register(prefix+path);
    prop.localLighting=true;
  }
}

// XYZ, normal, four float2 coordinate sets, then DOT3. Keep UV0
// in the ordinary stream so an unavailable sampler can fall back to A.
export function layeredFrame(v,count,flags){
  if(flags!==0x355505 || !Buffer.isBuffer(v) || !Number.isInteger(count) ||
     count<1 || count>65535 || v.length!==count*72)return;
  const frame=Buffer.alloc(count*48),uv=Buffer.alloc(count*24);
  for(let i=0;i<count;i++){
    const src=72*i,dst=48*i;
    for(let j=0;j<56;j+=4)if(!Number.isFinite(v.readFloatLE(src+j)))return;
    v.copy(frame,dst,src,src+32);
    v.copy(uv,24*i,src+32,src+56);
    // One stock stair corner has a tiny but finite tangent. Retain
    // its direction and parity. Reject singular or parallel frames.
    const length=Math.hypot(v.readFloatLE(src+56),v.readFloatLE(src+60),v.readFloatLE(src+64));
    if(!Number.isFinite(length) || length<1e-8)return;
    for(let j=0;j<12;j+=4)frame.writeFloatLE(v.readFloatLE(src+56+j)/length,dst+32+j);
    frame.writeFloatLE(v.readFloatLE(src+68),dst+44);
  }
  const basis=propFrame(frame,count,true);
  if(basis)return {basis,uv:uv.toString('base64')};
}

const filename=b=>b.toString('latin1').split('\0')[0].toLowerCase().replaceAll('\\','/');
// Only called after the mesh, SHT and EFT have matched the opaque L0 set.
// Uncustomized interior props carry palette defaults in TFAC. Actor palettes
// and their live overrides use a different path.
function opaqueProp(family,sh,v,count,flags,maps,mat,read,register){
  const detail=family==='a_detail_bump';
  const glass=family==='h_alpha_color2_envmask_specmap';
  const hair=family==='h_alpha_color2_specmap_cbmp';
  const lamp=family==='a_specmap_cbmp_aniso_emismap_bloom';
  const dyed=glass||hair||family.startsWith('h_color2_');
  const dome=glass||family==='h_color2_envmask_specmap';
  const packed=lamp||family.endsWith('_cbmp');
  const reflective=hair||family==='a_envmask_specmap_cbmp'||family==='h_color2_specmap_cbmp';
  if(!Number.isInteger(count) || count<1 || count>65535 ||
      flags!==(dome ? 0x1105 : detail ? 0x35305 : 0xd205))return;
  // The tent has two nonzero short directions at indices 132 and 138.
  // The astromech bodies have 11 (R4 has 35) very short authored
  // tangents. Normalize their direction before SNORM storage. Preserve
  // sign, then apply the same perpendicularity check as full-length DOT3.
  if((family==='h_color2_specmap_bump' && [472,936,1571].includes(count)) ||
     (family==='a_simple_cbmp' && count===275)){
    if(v.length!==48*count)return;
    v=Buffer.from(v);
    for(let i=32;i<v.length;i+=48){
      const length=Math.hypot(v.readFloatLE(i),v.readFloatLE(i+4),v.readFloatLE(i+8));
      if(!Number.isFinite(length)||length<1e-8)return;
      if(length<=1e-5)for(let j=0;j<12;j+=4)v.writeFloatLE(v.readFloatLE(i+j)/length,i+j);
    }
  }
  const basis=propFrame(v,count,!dome,detail);
  if(!basis)return;
  const data={family,basis};
  if(dyed){
    const factors={};
    chunks(sh,(tag,b,path,form)=>{
      if(form || tag!=='PAL ' || !path.includes('TFAC'))return;
      const end=b.indexOf(0),at=end+6;
      if(end<1 || at+5>b.length)return;
      const file=b.toString('latin1',at,b.length-5);
      const slot=b.toString('ascii',end+2,at);
      factors[slot]=paletteColor(read(file),b.readInt32LE(b.length-4));
    });
    // The medical pack and trophy hair have a PAL for MAIN only. HUEB is the
    // authored static white TFNS factor, not a second palette index.
    if(family==='h_color2_bump' || hair)factors.BEUH=0xffffff;
    if(!Number.isInteger(factors.NIAM)||!Number.isInteger(factors.BEUH))return;
    data.colors=[factors.NIAM,factors.BEUH];
  }
  if(detail){
    // VTXA 0x35305 has MAIN + NRML on set zero, DETA on set one,
    // and the authored DOT3 vector and handedness on set two.
    const uv=Buffer.alloc(8*count);
    for(let i=0;i<count;i++){
      const pos=56*i+32;
      if(!Number.isFinite(v.readFloatLE(pos))||!Number.isFinite(v.readFloatLE(pos+4)))return;
      v.copy(uv,i*8,pos,pos+8);
    }
    data.uv=uv.toString('base64');
  }else{
    data.shine=[52,56,60].map(i=>mat.readFloatLE(i));
    data.power=mat.readFloatLE(64);
  }
  const names=[maps.NIAM];
  if(!dome)names.push(packed?maps.MRNC:maps.LMRN);
  if(dome||reflective||detail)names.push(detail?maps.ATED:dome&&!glass?maps.KSAM:maps.CEPS);
  if(glass||hair)names.push(maps.BEUH);
  if(lamp)names.push(maps.SIME);
  if(!names.every(Boolean))return;
  const keys=names.map(n=>register(n));
  if(!keys.every(Boolean)||new Set(keys).size!==keys.length)return;
  if(!dome)data.normal=keys[1];
  if(dome||reflective)data.spec=keys[dome?1:2];
  if(detail||hair||lamp||glass)data.layers=[keys.at(-1)];
  return {texture:keys[0],sector:data};
}

export function sectorSubset(path,mesh,read,register,name,v,count,flags){
  const pin=slots(path)?.find(([file])=>name===file)?.[1];
  if(!pin || !mesh)return;
  const sh=read(name);
  if(!sh)return;
  let slot,effect,mat,clampU=false,normalClamp=false;
  const maps={};
  chunks(sh,(tag,b,f,form)=>{
    if(form)return;
    if(tag==='MATL' && b.length===68)mat=b;
    if(f.includes('TXM ')){
      if(tag==='DATA'){
        slot=b.toString('ascii',0,4);
        if(slot==='NIAM')clampU=b[5]===2;
        if(slot==='LMRN')normalClamp=b.length===11 && b[5]===2 && b[6]===2;
      }
      if(tag==='NAME')maps[slot]=filename(b);
    }else if(tag==='NAME'&&f.at(-2)==='SSHT')effect=filename(b);
  });
  const program=effect&&read(effect);
  if(path==='appearance/frn_desk_radar_topology_screen.apt'){
    // The HD silverpipe refers to a missing W2 effect. Only its installed
    // SKU counterpart uses precisely the same MAIN=SPEC, UV0 and MATL.
    // This pin includes both shader templates and the stock c_specmap.
    const pipe=effect==='effect/w2_c_specmap_bump.eft';
    const pane=effect==='effect/c_alpha_envmask_specmap.eft';
    const rail=effect==='effect/w2_c_simple_bump.eft';
    if(!mat || !(pipe||pane||rail) || !maps.NIAM ||
       count!==(pipe?144:pane?18:60) || flags!==(pane?0x110d:0xd20d))return;
    const sha=createHash('sha256').update(mesh).update(sh);
    if(pipe){
      const stock=read('shader/thm_yavn_masstemple_silverpipe_cs9.sht');
      const fallback=read('effect/c_specmap.eft');
      if(program || !stock || !fallback)return;
      sha.update(stock).update(fallback);
    }else{
      if(!program)return;
      sha.update(program);
    }
    if(sha.digest('hex')!==pin)return;
    const stride=pane?36:52;
    if(v.length!==count*stride)return;
    const frame=Buffer.alloc((rail?48:32)*count);
    for(let i=0;i<count;i++){
      const start=i*stride,dst=i*(rail?48:32);
      v.copy(frame,dst,start,start+24);
      v.copy(frame,dst+24,start+28,start+(rail?52:36));
    }
    const basis=propFrame(frame,count,rail);
    if(!basis)return;
    const texture=register(maps.NIAM);
    const sector={family:'radar',basis,surface:pipe?1:pane?2:3};
    if(!texture)return;
    if(rail){
      sector.normal=register(maps.LMRN);
      if(!sector.normal||sector.normal===texture)return;
    }else{
      sector.shine=[52,56,60].map(at=>mat.readFloatLE(at));
      sector.power=mat.readFloatLE(64);
      if(pane){
        sector.mask=register(maps.KSAM);
        if(!sector.mask||sector.mask===texture)return;
      }
    }
    return {texture,sector};
  }
  if(!mat || !program || createHash('sha256').update(mesh).update(sh).update(program).digest('hex')!==pin)return;
  const family=effect.slice(7,-4);
  if(family==='a_replace0_specmap_decal'){
    // VTXA 0003 has position, normal and two distinct float2 sets.
    // SSHT TCSS identifies MAIN=0 and REP0=1. Only REP0 clamps.
    if(flags!==0x5205 || count!==1105 || !Buffer.isBuffer(v) || v.length!==40*count ||
       maps.NIAM!=='texture/con_gen_energy_radioactive.dds' ||
       maps['0PER']!=='texture/test_ui_res_cereal.dds')return;
    const frame=Buffer.alloc(count*32),uv=Buffer.alloc(count*8);
    for(let i=0;i<count;i++){
      const start=40*i;
      if(!Number.isFinite(v.readFloatLE(start+32)) || !Number.isFinite(v.readFloatLE(start+36)))return;
      v.copy(frame,i*32,start,start+32);
      v.copy(uv,i*8,start+32,start+40);
    }
    const basis=propFrame(frame,count,false);
    if(!basis)return;
    const texture=register(maps.NIAM),layer=register(maps['0PER']);
    if(!texture || !layer || texture===layer)return;
    return {texture,sector:{family,basis,uv:uv.toString('base64'),layers:[layer],
      shine:[52,56,60].map(i=>mat.readFloatLE(i)),power:mat.readFloatLE(64)}};
  }
  if(['h_color2_specmap_bump','h_color2_envmask_specmap','a_specmap_cbmp',
      'a_envmask_specmap_cbmp','a_detail_bump','h_color2_bump','h_color2_specmap_cbmp',
      'a_simple_cbmp','a_specmap_cbmp_aniso_emismap_bloom','h_alpha_color2_envmask_specmap',
      'h_alpha_color2_specmap_cbmp'].includes(family))
    return opaqueProp(family,sh,v,count,flags,maps,mat,read,register);
  if(family==='a_2blend_dirt_bump'){
    // Pinned PTXM order: DTLA/DTLB/MASK/DIRT/NRML on sets 0/1/2/3/0.
    const frame=layeredFrame(v,count,flags);
    const names=[maps.ALTD,maps.BLTD,maps.KSAM,maps.TRID,maps.LMRN];
    if(!frame || maps.NIAM!==maps.ALTD || !names.every(Boolean))return;
    const keys=names.map(n=>register(n));
    if(!keys.every(Boolean) || new Set(keys).size!==5)return;
    const [texture,second,mask,dirt,normal]=keys;
    return {texture,sector:{family,...frame,normal,layers:[second,mask,dirt]}};
  }
  if(family==='a_specmap_bump_detail'){
    const layer=originalFixtureSurface(sh,v,count,flags,read,register,true);
    if(layer?.fixture?.family===family)return {texture:layer.texture,metalPanel:layer.fixture};
    return;
  }
  // a_specmap_bump_emismap_ps20 uses MAIN.a for gloss and NRML.a
  // for emission. Its optional LKUP belongs to another implementation.
  const emitting=family==='a_specmap_bump_emismap';
  const bump=emitting||family==='a_punchout_bump'||family==='a_specmap_bump_aniso'||family==='a_simple_bump'||family==='a_alpha_bump'||family==='a_specmap_bump';
  // These pinned L0s retain a spare second UV, but the verified MAIN
  // and NRML both use UV0. DOT3 is the final four floats in set 2.
  const spare=flags===0x35305 && family==='a_simple_bump' &&
    (path==='appearance/poi_all_impl_crate_big_s01.apt' ||
     path==='appearance/poi_all_impl_bunker_pillar_s04.apt');
  // Two nonzero DOT3 vectors on the pinned skull have length ~7e-6.
  // Keep their directions and handedness. Never invent a missing frame.
  if(path==='appearance/thm_dant_lizard_skull.apt' && family==='a_specmap_bump'){
    if(flags!==0xd205 || count!==428 || v.length!==48*count)return;
    v=Buffer.from(v);
    for(let i=0;i<count;i++){
      const at=48*i+32;
      const len=Math.hypot(v.readFloatLE(at),v.readFloatLE(at+4),v.readFloatLE(at+8));
      if(!Number.isFinite(len) || len<1e-8)return;
      if(len>=.98)continue;
      for(let j=0;j<12;j+=4)v.writeFloatLE(v.readFloatLE(at+j)/len,at+j);
    }
  }
  const basis=(spare || flags===(bump?0xd205:0x1105)) && propFrame(v,count,bump,spare);
  if(!basis || !maps.NIAM)return;
  const texture=register(maps.NIAM);
  const data={family,basis,...(clampU&&{clampU:true})};
  // Only the approved fitted specimen jar has both nested sheets.
  if(path==='appearance/edb_con_tato_jar_guts_s01.apt'){
    if(family==='a_alpha_bump' && count===420 && name==='shader/w2a_jabb_glass_c_aa7_ab_t1.sht')data.jar='inner';
    if(family==='a_alpha_envmask_spec' && count===1620 && name==='shader/jabb_glass_a_aaes20.sht')data.jar='outer';
  }
  // These two validated a_alpha slots are separate concentric layers.
  if(family==='a_alpha' && path==='appearance/eqp_bacta_tank_lg.apt'){
    if(count===36 && name==='shader/newbie_tank_alpha_aa7.sht')data.tube='liquid';
    if(count===26 && name==='shader/newbie_tank_window_alpha_aa7.sht')data.tube='window';
  }
  if(family==='h_alpha'){
    // Both tank gels use the authored MAIN palette default. No texture
    // factor from a wearable or another copy of this model is consulted.
    chunks(sh,(tag,b,f,form)=>{
      if(form || tag!=='PAL ' || !f.includes('TFAC'))return;
      const at=b.indexOf(0)+6;
      if(at<7 || at+5>b.length || b.toString('ascii',at-4,at)!=='NIAM')return;
      const file=b.toString('latin1',at,b.length-5);
      const pal=read(file);
      if(pal)data.dye=paletteColor(pal,b.readInt32LE(b.length-4));
    });
    if(!Number.isInteger(data.dye))return;
  }
  if(family==='a_alpha_envmask_spec' || family==='a_alpha_envmask_spec_collide'){
    // MASK can use MAIN itself. The second pass is additive and reads
    // neither alpha channel, so preserve separate coverage and shine.
    if(!maps.KSAM || !(data.spec=register(maps.KSAM)))return;
    data.shine=[52,56,60].map(i=>mat.readFloatLE(i));
    data.power=mat.readFloatLE(64);
  }
  if(family==='a_irid'){
    // IRID is a dedicated cubemap, not the cell environment.
    if(!maps.DIRI || !(data.irid=register(maps.DIRI)))return;
  }
  if(bump)data.normal=register(maps.LMRN);
  if(family==='a_simple')data.emission=[36,40,44].map(i=>mat.readFloatLE(i));
  if(emitting && normalClamp)data.normalClamp=true;
  if(emitting || maps.CEPS || family==='a_specmap_bump' || family==='a_specmap_bump_aniso'){
    if(maps.CEPS)data.spec=register(maps.CEPS);
    data.shine=[52,56,60].map(i=>mat.readFloatLE(i));
    data.power=mat.readFloatLE(64);
  }
  if(!texture || (emitting && texture===data.normal) || (bump&&!data.normal) || (maps.CEPS&&!data.spec))return;
  return {texture,sector:data};
}

// The preview has no connected object stream for paired portal leaves.
// Bind only this authored POB and its SKU door_style row. That row has
// no frame, mirrored second appearance, delta (-.9,0,0), .15 s travel,
// spring/smoothness 1 and radius 32. The POB supplies the full transform.
export function bunkerDoors(pob,table,rooms,read,register){
  try{
    const pinned=(b,h)=>Buffer.isBuffer(b)&&createHash('sha256').update(b).digest('hex')===h;
    if(!pinned(pob,'8d89f782b54053b9e77c2e0d18dc549d99aa694a8958ed311c265c5d63756e85') ||
       !pinned(table,'c4c572debd51dc9d77e57e7d5a8d6741a01a03caf00bf31601180a05551536b7'))return;
    const path='appearance/poi_bunk_mine_conc_door.apt';
    if(!pinned(read(path),'a9346b826a3a6ca9643724f675ad15c672b2397ac502ab6c9cddd287bfdb0b60'))return;
    const entries=[];
    let cell=-1;
    chunks(pob,(tag,b,p,form)=>{
      if(form&&tag==='CELL')cell++;
      if(form||tag!=='0004'||p.at(-1)!=='PRTL'||b.length!==83||!b[0]||!b[34]||
         b.toString('ascii',10,34)!=='poi_bunk_mine_conc_door\0')return;
      const other=b.readInt32LE(6),id=b.readInt32LE(1);
      if(!rooms[cell]?.links?.includes(other)||!rooms[other]?.links?.includes(cell))return;
      const matrix=Array.from({length:12},(_,i)=>b.readFloatLE(35+4*i));
      entries.push({cell,id,other,matrix});
    });
    if(entries.length!==20)return;
    const model=register(prefix+path);
    if(!model)return;
    for(const {cell,id,other,matrix} of entries)(rooms[cell].doors??=[]).push({id,other,model,matrix});
  }catch{ /* An incomplete portal retains its existing opening. */ }
}

// Measured unobstructed sightlines, grouped by the intermediate cell.
// Each pair is visible in both directions unless a single direction is
// specified. This is one extra hop, never a recursive portal walk.
const passages=[
  [1,2,3],[13,12,15],[11,12,19],[15,16,17],[27,28,29],[30,29,33],
  [36,37,38],[38,39,40],
  [35,34,33,false],[32,31,30,false],[5,4,44,false],[34,33,29],[34,33,36],[37,38,39],
  // A door at the second gate can still be open after backing out of
  // the middle room. These views only use that room's cached neighbors.
  [6,5,4,false],[24,25,26],[30,31,32,false],[33,34,35,false],[44,4,5,false]
];

export function bunkerPassages(pob,rooms,source){
  if(!Buffer.isBuffer(pob)||rooms.length!==45 ||
     createHash('sha256').update(pob).digest('hex')!=='8d89f782b54053b9e77c2e0d18dc549d99aa694a8958ed311c265c5d63756e85')return;
  const bounds=[],links=new Map();
  let cell=-1;
  chunks(pob,(tag,b,p,form)=>{
    if(form && tag==='CELL')cell++;
    if(form)return;
    if(p.includes('PRTS')){
      const points=Array.from({length:12},(_,i)=>b.readFloatLE(4+i*4));
      const axes=[0,1,2].map(i=>points.filter((_,k)=>k%3===i));
      const center=axes.map(v=>(Math.max(...v)+Math.min(...v))/2);
      const extent=axes.map(v=>(Math.max(...v)-Math.min(...v))/2);
      bounds.push({center,extent});
    }else if(p.at(-1)==='PRTL' && tag==='0004' && b[0]){
      links.set(cell+':'+b.readInt32LE(6),{id:b.readInt32LE(1),door:b.length!==60});
    }
  });
  const valid=i=>{
    const r=rooms[i];
    return r?.index===i && r.model && r.fog?.enabled && r.lights?.length &&
      source(r.model)==='prelit:appearance/mesh/poi_all_bunker_mad_bio_s01_r'+i+'_'+r.name+'_mesh_r'+i+'.msh';
  };
  const result=new Map();
  function add(a,b,c){
    if(!valid(a)||!valid(b)||!valid(c))return;
    const near=rooms[a],mid=rooms[b],far=rooms[c];
    if(!near.links.includes(b)||near.links.includes(c)||!mid.links.includes(a)||
        !mid.links.includes(c)||!far.links.includes(b))return;
    const entry=links.get(a+':'+b),exit=links.get(b+':'+c);
    if(!entry||!exit||!bounds[entry.id]||!bounds[exit.id])return;
    const list=result.get(a)||[];
    if(list.length>=2||list.some(r=>r.index===c))return;
    list.push({index:c,model:far.model,lights:far.lights,fog:far.fog,
      entry:bounds[entry.id],...bounds[exit.id],
      ...(exit.door?{heldDoor:exit.id}:{}),
      // At two deep bends select the inward strata. The new cave
      // view reuses wall, rock, roof and floor maps already resident.
      // R27 is Hall 8. Skip its outward light casing and fixtures.
      ...(c===27?{sections:[2,3,4,5,6,7,8]}:c===1?{sections:[2,3,4,5,6]}:a===38&&c===36?{sections:[0,1,3,4,5,6]}:{})});
    result.set(a,list);
  }
  for(const [a,b,c,both=true] of passages){
    add(a,b,c);
    if(both)add(c,b,a);
  }
  return result;
}

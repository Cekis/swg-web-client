import {createHash} from 'node:crypto';
import {chunks} from './iff.js';
import {propFrame} from './tangent-frame.js';
import {originalFixtureSurface} from './original-fixture.js';

// Each SHA covers the mounted L0 mesh before topology correction, the
// named SHT and its EFT. Keep individual material slots independent.
const sources=new Map([
  // Non-prelit opaque programs. Each matched pass takes UV0 MAIN;
  // a_specmap_bump takes UV0 NRML and DOT3 set 1. MAIN.a is gloss.
  ['dsdebris_tubesmall', [
    ['shader/w2_yavin_dsgun_b_as9.sht','a4a43cba486d3b4a18749abf9b921d05d811d897ffb2e29e2c85bc16c99b92fe'],
  ]],
  ['eqp_datapad_s2', [
    ['shader/w2_eqp_datapad_s2_as9.sht','1fabd46323552585b678d37ae85ffc8633149a1c0a8164fb01e9db71149b45d7'],
  ]],
  ['eqp_medic_bacta_tank', [
    ['shader/w2_eqp_medic_bacta_tank_base_as9.sht','667b823343a4578b82eb72678774a4b7716fb052b64dab8e83e9d99cb810d804'],
  ]],
  ['eqp_medic_bacta_tank_advanced', [
    ['shader/w2_eqp_medic_bacta_tank_advanced_s01_as9.sht','10cb712b1742a6b3cd05ee544001d594625c495a96c4b4ebc1afc0a1bb37ca5b'],
  ]],
  ['eqp_tool_sensor_beacon', [
    ['shader/w2_sensor_beacon_as9.sht','252a99a85064fb5a9e70252d43c343f118460e2c9f263e4f097ad84ed3d20e5c'],
  ]],
  ['frn_all_lamp_free_s3', [
    ['shader/w2_frn_all_lamp_free_s03_as9.sht','96bb0ea3803ed68e9879fbc2d4ce668b33b9efd1199ea67e82bae7c48689f400'],
  ]],
  ['mun_all_military_wall_weak_impl_s01', [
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
    ['shader/astromechs_astromech_body_asb14.sht','2a6882d7c8c8995cd41a91a944af0c8fd50bb8fde8b3050abfdcbe6dc2a757a5'],
  ]],
  ['poi_r3_powerdown', [
    ['shader/astromechs_am_head_r3_s01_as8.sht','f887bd9a56b873131aac45e7b977332e964d6221eb0d8e9e3d10bf5e265b8314'],
    ['shader/astromechs_astromech_body_asb14.sht','8d76f3b694c94d99bf0c8b1ececbcf77231c08e8add6274d8512a527a34737e5'],
  ]],
  ['poi_r4_powerdown', [
    ['shader/astromechs_astromech_body_asb14.sht','27241993ce9602c9f701e4e00a3cbf0870d59e1f382a28649ef9377786078b2b'],
  ]],
  ['poi_r5_powerdown', [
    ['shader/astromechs_astromech_body_asb14.sht','a894ec34d3050d1b6a36e433828aa3d4391f3861462d9962659d4de51d0c005e'],
  ]],
  ['thm_dant_lizard_skull', [
    ['shader/thm_dant_lizard_skull_asb14.sht','b4675f861bed128690066463746ee7557b5c3e1e591e5c4650e709b0b55e96b7'],
  ]],
  ['thm_tato_debris_s08', [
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
    ['shader/eqp_security_scanner_scrn.sht','7163f86d2b2628075b8e6889488030e4339b30fc9f23ab803221fe8dffaf91c8'],
  ]],
  ['frn_tech_console_tableglobe', [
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
    ['shader/frn_all_data_terminal_wall_s3_scr.sht','747b8bab9313156b350697dc8b8e0e63c0b370655fd277b27e825c0f0acecc2b'],
  ]],
  ['frn_all_data_terminal_free_s1', [
    ['shader/w2_frn_all_data_terminal_free_s1_base.sht','f2783b8136d87b86564f26df71337e6276ad4a75df5a515c8581bfd055144afc'],
    ['shader/frn_all_data_terminal_free_s1_scr.sht','41dfe43fd25444a3efe6cc62abe9ae7c36fdbcbb89acb71b28f690f79d9603b6'],
  ]],
  ['eqp_medic_medpack_lg_s1', [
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
    ['shader/power_bluelight_b_aaef17.sht','a717e69390fd702ce12af2f105f73466ba2f7b6ef58fd234f62cacb72659ca16'],
    ['shader/w2d_power_antennae_body_a_ads16_phong_t2.sht','e7b59618e9f75f4ff35b7f2ba8b854a2c9c2a6d931fbb2fdc6bee661291df38e'],
    ['shader/w2a_power_antennae_a_aa7_ab_t1.sht','0568a5dfe99b94298c575ba362590f21ca58098e31445d0fe9b1eea53a7aa99c'],
  ]],
  ['edb_con_tato_jar_guts_s01', [
    ['shader/w2_meat_b_as8.sht','ac7336daf4d3592779862d66396902445ac06a4b33ad609c6bfc3ace32fd790c'],
    ['shader/w2a_jabb_glass_c_aa7_ab_t1.sht','3e4f171c87ea841cd0b6c3c8008ad75452c94638888a124d1d02e644bea9cc12'],
  ]],
  ['eqp_comp_radical_enhancements', [
    ['shader/w2_eqp_comp_radical_enhancements_as9.sht','c7ca99afebd4c725fef5379ace961bd5eb27957035b6e3a3e5b7cef6d1478593'],
    ['shader/eqp_comp_radical_enhancements_aasa21.sht','e86d64f46b702f784e2940260c96f34357d8bd95227f7aaedd8968b0caef0330'],
  ]],
  ['poi_all_impl_bunker_pillar_s03', [
    ['shader/w2_impl_int_wall_b_blank_as8.sht','4589cb628bbffb1047cc898af4bd6b533cf41af3c65512c28f58c7d0559a7db8'],
    ['shader/w2_impl_floor_a_edged_as8.sht','966886a8b9463fc9f8ae7415e5577f0a6f02972aacb69cc02108605d3567f306'],
    ['shader/w2_impl_int_wall_b_vents_as8.sht','bc91cdedbcd27cb14c4f00e03337d3f6b8528f0f9b392ff101ae2c9b0ae22876'],
  ]],
  ['eqp_bacta_tank_lg', [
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
export function sectorSubset(path,mesh,read,register,name,v,count,flags){
  const pin=slots(path)?.find(([file])=>name===file)?.[1];
  if(!pin || !mesh)return;
  const sh=read(name);
  if(!sh)return;
  let slot,effect,mat,clampU=false;
  const maps={};
  chunks(sh,(tag,b,f,form)=>{
    if(form)return;
    if(tag==='MATL' && b.length===68)mat=b;
    if(f.includes('TXM ')){
      if(tag==='DATA'){
        slot=b.toString('ascii',0,4);
        if(slot==='NIAM')clampU=b[5]===2;
      }
      if(tag==='NAME')maps[slot]=filename(b);
    }else if(tag==='NAME'&&f.at(-2)==='SSHT')effect=filename(b);
  });
  const program=effect&&read(effect);
  if(!mat || !program || createHash('sha256').update(mesh).update(sh).update(program).digest('hex')!==pin)return;
  const family=effect.slice(7,-4);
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
  const bump=family==='a_simple_bump'||family==='a_alpha_bump'||family==='a_specmap_bump';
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
  if(bump)data.normal=register(maps.LMRN);
  if(family==='a_simple')data.emission=[36,40,44].map(i=>mat.readFloatLE(i));
  if(maps.CEPS || family==='a_specmap_bump'){
    if(maps.CEPS)data.spec=register(maps.CEPS);
    data.shine=[52,56,60].map(i=>mat.readFloatLE(i));
    data.power=mat.readFloatLE(64);
  }
  if(!texture || (bump&&!data.normal) || (maps.CEPS&&!data.spec))return;
  return {texture,sector:data};
}

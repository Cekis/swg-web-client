static bool excludedWorldName(char const *path, bool surfaceMasks)
{
    char const *common[] = {"/ui", "/2d_", "/3d_vertex", "/pt_", "/sw_", "/must_explosion_glow",
        "/reticle", "/post_", "/smaa_", "/fxaa_", "/icon", "/font", "/hud", "cursor", "loading",
        "postprocess", "particle", "bloom", "lookup", "ng_lut", "effect/"};
    for (unsigned int i=0; i<sizeof(common)/sizeof(*common); ++i)
        if (strstr(path,common[i])) return true;
    if (!surfaceMasks)
        return strstr(path,"radar") || strstr(path,"sky_") || strstr(path,"cloud") ||
               strstr(path,"shadow") || strstr(path,"screen_");

    char const *base = strrchr(path,'/');
    base = base ? base+1 : path;
    char const *reserved[] = {"new_radar_blip","radar_","screen_","grad_sky","gradient_sky",
        "blue_sky","ig88_groundsky","sky_","cloud","must_steam_cloud","shadow",
        "frst_fern_shadow","postprocess","lut_"};
    for (unsigned int i=0; i<sizeof(reserved)/sizeof(*reserved); ++i)
        if (!strncmp(base,reserved[i],strlen(reserved[i]))) return true;
    return false;
}

struct Pair { char const * name; char const * base; char const * normal; char const * program; };
	static Pair const pairs[] = {
		{ "shader/w2a_core_razorgrass_field_ap10_pb_t1.sht", "texture/core_razorgrass_field.dds", "texture/core_razorgrass_field_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_leaves_open2_aa7_ab_t1.sht", "texture/decd_maple_leaves_open2.dds", "texture/decd_maple_leaves_open2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_leaves_open_aa7_ab_t1.sht", "texture/decd_maple_leaves_open.dds", "texture/decd_maple_leaves_open_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_sparse_a1_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_a1_spr.dds", "texture/decd_maple_sparse_a1_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_sparse_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_spr.dds", "texture/decd_maple_sparse_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_mkpod_leaves_aa7_ab_t1.sht", "texture/decd_mkpod_leaves.dds", "texture/decd_mkpod_leaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_windswept_leaf2_aa7_ab_t1.sht", "texture/decd_windswept_leaf2.dds", "texture/decd_windswept_leaf2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_windswept_leaf5_aa7_ab_t1.sht", "texture/decd_windswept_leaf5.dds", "texture/decd_windswept_leaf5_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_flow_aa7_ab_t1.sht", "texture/fern_flow.dds", "texture/fern_flow_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_giantfern_blue_spr_aa7_ab_t1.sht", "texture/fern_giantfern_blue_spr.dds", "texture/fern_giantfern_blue_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_giantleaf_aa7_ab_t1.sht", "texture/fern_giantleaf.dds", "texture/fern_giantleaf_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_giantleaf_ap10_pb_t1.sht", "texture/fern_giantleaf.dds", "texture/fern_giantleaf_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_fern_giantleafblue_aa7_ab_t1.sht", "texture/fern_giantleafblue.dds", "texture/fern_giantleafblue_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_frst_fltg_lillypad_aa7_ab_t1.sht", "texture/frst_fltg_lillypad.dds", "texture/frst_fltg_lillypad_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_nboo_decd_cambylictusleaves_a1_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", "texture/nboo_decd_cambylictusleaves_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_nboo_decd_cambylictusleaves_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves.dds", "texture/nboo_decd_cambylictusleaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_ptch_endr_ferns_a3_ap10_pb_t1.sht", "texture/ptch_endr_ferns_a3.dds", "texture/ptch_endr_ferns_a3_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_ptch_forestgroundleaf_ap10_pb_t1.sht", "texture/ptch_forestgroundleaf.dds", "texture/ptch_forestgroundleaf_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_ptch_kashyyk_fern_bottom_s02_ap10_pb_t1.sht", "texture/ptch_kashyyk_fern_bottom_s02.dds", "texture/ptch_kashyyk_fern_bottom_s02_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_ptch_kashyyk_fern_middle_s02_ap10_pb_t1.sht", "texture/ptch_kashyyk_fern_middle_s02.dds", "texture/ptch_kashyyk_fern_middle_s02_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_shrb_blueleaf_bb_aa7_ab_t1.sht", "texture/shrb_blueleaf_bb.dds", "texture/shrb_blueleaf_bb_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_shrb_blueleafa_aa7_ab_t1.sht", "texture/shrb_blueleafa.dds", "texture/shrb_blueleafa_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_swmp_shor_cattail_sm_spr_aa7_ab_t1.sht", "texture/swmp_shor_cattail_sm_spr.dds", "texture/swmp_shor_cattail_sm_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		// Approved MAIN-only equivalents and the two true reed/cattail meshes.
		{ "shader/core_razorgrass_field_ap10.sht", "texture/core_razorgrass_field.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/decd_maple_leaves_open2_aa7.sht", "texture/decd_maple_leaves_open2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_maple_leaves_open_aa7.sht", "texture/decd_maple_leaves_open.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_maple_sparse_a1_spr_aa7.sht", "texture/decd_maple_sparse_a1_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_maple_sparse_spr_aa7.sht", "texture/decd_maple_sparse_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_mkpod_leaves_aa7.sht", "texture/decd_mkpod_leaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_windswept_leaf2_aa7.sht", "texture/decd_windswept_leaf2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_windswept_leaf5_aa7.sht", "texture/decd_windswept_leaf5.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_flow_aa7.sht", "texture/fern_flow.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_giantfern_blue_spr_aa7.sht", "texture/fern_giantfern_blue_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_giantleaf_aa7.sht", "texture/fern_giantleaf.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_giantleaf_ap10.sht", "texture/fern_giantleaf.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/fern_giantleafblue_aa7.sht", "texture/fern_giantleafblue.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/frst_fltg_lillypad_aa7.sht", "texture/frst_fltg_lillypad.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/nboo_decd_cambylictusleaves_a1_aa7.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/nboo_decd_cambylictusleaves_aa7.sht", "texture/nboo_decd_cambylictusleaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_decd_mkpodtree_l2_aa7.sht", "texture/pak_decd_mkpodtree_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_decd_windswept_l2_aa7.sht", "texture/pak_decd_windswept_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_fern_giantfern_l1_aa7.sht", "texture/pak_fern_giantfern_l1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_fern_groundfern_l1_aa7.sht", "texture/pak_fern_groundfern_l1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_ptch_endr_frst_cluster_a1_l1_ap10.sht", "texture/pak_ptch_endr_frst_cluster_a1_l1.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_endr_ferns_a3_ap10.sht", "texture/ptch_endr_ferns_a3.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_forestgroundleaf_ap10.sht", "texture/ptch_forestgroundleaf.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_kashyyk_fern_bottom_s02_ap10.sht", "texture/ptch_kashyyk_fern_bottom_s02.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_kashyyk_fern_middle_s02_ap10.sht", "texture/ptch_kashyyk_fern_middle_s02.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/shrb_blueleaf_bb_aa7.sht", "texture/shrb_blueleaf_bb.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/shrb_blueleafa_aa7.sht", "texture/shrb_blueleafa.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_cluster_spr_aa7.sht", "texture/swmp_shor_cattail_cluster_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_lg_spr_aa7.sht", "texture/swmp_shor_cattail_lg_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_med_spr_aa7.sht", "texture/swmp_shor_cattail_med_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_sm_spr_aa7.sht", "texture/swmp_shor_cattail_sm_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/w2_kash_swmp_reeds_as8.sht", "texture/kash_swmp_reeds.dds", "texture/kash_swmp_reeds_w2n.dds", "pixel_program/a_simple_bump_ps20.psh" },
		{ "shader/w2_swmp_shor_cattail_as8.sht", "texture/swmp_shor_cattail.dds", "texture/swmp_shor_cattail_w2n.dds", "pixel_program/a_simple_bump_ps20.psh" },
	};
	// Canopy and branch matches are independent of the legacy leaf table.
	// Preserve the complete non-canopy fallback, including its indices.
	struct Tree { Pair match; int kind; };
	static Tree const trees[] = {
		{ { "shader/decd_dogwoodbranches_a1_aa7.sht", "texture/decd_dogwoodbranches_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_dogwoodbranches_aa7.sht", "texture/decd_dogwoodbranches.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_maple_leaves_open2_aa7.sht", "texture/decd_maple_leaves_open2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_maple_leaves_open_aa7.sht", "texture/decd_maple_leaves_open.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_maple_sparse_a1_spr_aa7.sht", "texture/decd_maple_sparse_a1_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 3 },
		{ { "shader/decd_maple_sparse_spr_aa7.sht", "texture/decd_maple_sparse_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 3 },
		{ { "shader/decd_maplebranches_a1_aa7.sht", "texture/decd_maplebranches_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_maplebranches_aa7.sht", "texture/decd_maplebranches.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_mkpod_branch_aa7.sht", "texture/decd_mkpod_branch.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_mkpod_leaves_aa7.sht", "texture/decd_mkpod_leaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_windswept_branch3_aa7.sht", "texture/decd_windswept_branch3.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_windswept_branch4_aa7.sht", "texture/decd_windswept_branch4.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_windswept_branch5_aa7.sht", "texture/decd_windswept_branch5.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_windswept_leaf2_aa7.sht", "texture/decd_windswept_leaf2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_windswept_leaf5_aa7.sht", "texture/decd_windswept_leaf5.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/nboo_decd_cambylictusleaves_a1_aa7.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/nboo_decd_cambylictusleaves_aa7.sht", "texture/nboo_decd_cambylictusleaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/pak_decd_mkpodtree_l2_aa7.sht", "texture/pak_decd_mkpodtree_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 2 },
		{ { "shader/pak_decd_windswept_l2_aa7.sht", "texture/pak_decd_windswept_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 2 },
		{ { "shader/w2a_decd_dogwoodbranches_a1_aa7_ab_t1.sht", "texture/decd_dogwoodbranches_a1.dds", "texture/decd_dogwoodbranches_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_dogwoodbranches_aa7_ab_t1.sht", "texture/decd_dogwoodbranches.dds", "texture/decd_dogwoodbranches_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_maple_leaves_open2_aa7_ab_t1.sht", "texture/decd_maple_leaves_open2.dds", "texture/decd_maple_leaves_open2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_maple_leaves_open_aa7_ab_t1.sht", "texture/decd_maple_leaves_open.dds", "texture/decd_maple_leaves_open_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_maple_sparse_a1_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_a1_spr.dds", "texture/decd_maple_sparse_a1_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 3 },
		{ { "shader/w2a_decd_maple_sparse_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_spr.dds", "texture/decd_maple_sparse_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 3 },
		{ { "shader/w2a_decd_maplebranches_a1_aa7_ab_t1.sht", "texture/decd_maplebranches_a1.dds", "texture/decd_maplebranches_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_maplebranches_aa7_ab_t1.sht", "texture/decd_maplebranches.dds", "texture/decd_maplebranches_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_mkpod_branch_aa7_ab_t1.sht", "texture/decd_mkpod_branch.dds", "texture/decd_mkpod_branch_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_mkpod_leaves_aa7_ab_t1.sht", "texture/decd_mkpod_leaves.dds", "texture/decd_mkpod_leaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_windswept_branch3_aa7_ab_t1.sht", "texture/decd_windswept_branch3.dds", "texture/decd_windswept_branch3_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_windswept_branch4_aa7_ab_t1.sht", "texture/decd_windswept_branch4.dds", "texture/decd_windswept_branch4_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_windswept_branch5_aa7_ab_t1.sht", "texture/decd_windswept_branch5.dds", "texture/decd_windswept_branch5_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_windswept_leaf2_aa7_ab_t1.sht", "texture/decd_windswept_leaf2.dds", "texture/decd_windswept_leaf2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_windswept_leaf5_aa7_ab_t1.sht", "texture/decd_windswept_leaf5.dds", "texture/decd_windswept_leaf5_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_nboo_decd_cambylictusleaves_a1_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", "texture/nboo_decd_cambylictusleaves_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_nboo_decd_cambylictusleaves_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves.dds", "texture/nboo_decd_cambylictusleaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
	};
	enum { treeFirst = 128 };
	static_assert(sizeof(trees)/sizeof(trees[0]) <= 128 && sizeof(pairs)/sizeof(pairs[0]) < treeFirst, "leaf index capacity");
	static unsigned char treeIndex(char const *name,char const *base,char const *normal,char const *program)
	{
		if (!name || !base || !program)
			return 0;
		for (size_t i=0; i<sizeof(trees)/sizeof(trees[0]); ++i)
		{
			Pair const &p = trees[i].match;
			if (!strcasecmp(name,p.name) && !strcasecmp(base,p.base) &&
				((!normal && !p.normal) || (normal && p.normal && !strcasecmp(normal,p.normal))) &&
				!strcasecmp(program,p.program))
				return static_cast<unsigned char>(i+treeFirst);
		}
		return 0;
	}
	static unsigned char classify(char const *name,char const *base,char const *normal,char const *program)
	{
		if (!name || !base || !program)
			return 0;
		for (size_t i=0; i<sizeof(pairs)/sizeof(pairs[0]); ++i)
			if (!strcasecmp(name,pairs[i].name) && !strcasecmp(base,pairs[i].base) &&
				((!normal && !pairs[i].normal) || (normal && pairs[i].normal && !strcasecmp(normal,pairs[i].normal))) && !strcasecmp(program,pairs[i].program))
				return static_cast<unsigned char>(i+1);
		return 0;
	}

	static unsigned char leafIndex(char const*name,char const*base,char const*normal,char const*program,unsigned role){
 if(role==2){
  unsigned char id=treeIndex(name,base,normal,program);
  if(id)return id;
 }
 return role?classify(name,base,normal,program):0;
}
static void leafValue(float*pixel,unsigned char index){
 if(!index)return;
 if(index>=treeFirst){
  int kind=trees[index-treeFirst].kind;
  pixel[0]=kind==1?1.f:0.f;
  pixel[1]=kind==2?1.f:0.f;
  pixel[2]=kind==3?1.f:0.f;
  pixel[3]=-38.f;
 }else pixel[3]=-37.f;
}

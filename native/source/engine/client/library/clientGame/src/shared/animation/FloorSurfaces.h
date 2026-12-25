// ============================================================================
//
// FloorSurfaces.h
//
// The sound of a step in rooms the original says nothing about. It gives 109 of 269 buildings no row in
// datatables/interior/interior.iff; all of them sound like bare rock. Where the picture on the floor is one the HD floor
// table (footstep_surface_map.json) knows, the room is listed here. [ClientAudio] footstepsFromFloor, default off.
//
// ============================================================================

#ifndef INCLUDED_FloorSurfaces_H
#define INCLUDED_FloorSurfaces_H

#include <string.h>

namespace FloorSurfaces
{
	struct Room { char const *building; char const *room; char const *surface; };

	static Room const rooms[] =
	{
		// Made by HD-FILES/tables/tools/floor_rows.py from the floors, meshes and materials of the original buildings and footstep_surface_map.json. Do not edit.
		// Rooms the original has no row for in datatables/interior/interior.iff. building, room, surface // share of the floor, main picture
		{"blacksun_transport_player","engineering","metal"}, // 0.74 blacksun_transport_player_grate.dds
		{"blacksun_transport_player","hall1","metal"}, // 0.68 blacksun_transport_player_grate.dds
		{"blacksun_transport_player","hall2","metal"}, // 0.68 blacksun_transport_player_grate.dds
		{"blacksun_transport_player","hall3","metal"}, // 0.61 blacksun_transport_player_grate.dds
		{"blacksun_transport_player","hall4","metal"}, // 0.63 blacksun_transport_player_grate.dds
		{"blacksun_transport_player","hall5","metal"}, // 0.65 blacksun_transport_player_grate.dds
		{"blacksun_transport_player","hall6","metal"}, // 0.65 blacksun_transport_player_grate.dds
		{"corellian_corvette_2005e3","bridge66","metal"}, // 1.00 corv_gray_metal_seam_2005e3.dds
		{"corellian_corvette_2005e3","elevator57","metal"}, // 1.00 corv_floor_gray_2005e3.dds
		{"corellian_corvette_2005e3","elevator_e3","metal"}, // 1.00 corv_floor_gray_2005e3.dds
		{"corellian_corvette_2005e3","hall61","metal"}, // 1.00 corv_floor_gray_2005e3.dds
		{"corellian_corvette_2005e3","hall62","metal"}, // 1.00 corv_floor_gray_2005e3.dds
		{"corellian_corvette_2005e3","officerquarters64","metal"}, // 1.00 corv_floor_gray_2005e3.dds
		{"corellian_corvette_2005e3","officerquarters65","metal"}, // 1.00 corv_floor_gray_2005e3.dds
		{"heroic_nightsister_dungeon","r1","stone"}, // 1.00 ns_stone_floor_01.dds
		{"ply_all_dant_small_mud_hut","r1","mud"}, // 1.00 dant_mudhut_mud_s01.dds
		{"ply_all_dath_mtn_clan_hut","r1","stone"}, // 1.00 dath_singing_stone.dds
		{"ply_all_sail_barge","interior","metal"}, // 1.00 jabbas_sail_barge_dirt_metalplate.dds
		{"ply_corl_cantina_s01","cantina","stone"}, // 0.62 intr_cptl_marble_a1.dds
		{"ply_corl_cantina_s01","foyer","stone"}, // 1.00 intr_cptl_marble_a1.dds
		{"ply_nboo_cantina_s01","foyer","stone"}, // 0.93 thed_marble_floor_lighta.dds
		{"ply_tato_house_sm_s01_window","foyer","stone"}, // 1.00 ply_window_house_tatt_stco_player_floor.dds
		{"ply_tato_house_sm_s01_window","hall","stone"}, // 0.99 ply_window_house_tatt_stco_player_floor.dds
		{"ply_tato_house_sm_s01_window","livingroom","stone"}, // 1.00 ply_window_house_tatt_stco_player_floor.dds
		{"ply_tato_house_sm_s01_window_hue","foyer","stone"}, // 1.00 ply_tato_house_window_interior_floor.dds
		{"ply_tato_house_sm_s01_window_hue","hall","stone"}, // 0.99 ply_tato_house_window_interior_floor.dds
		{"ply_tato_house_sm_s01_window_hue","livingroom","stone"}, // 1.00 ply_tato_house_window_interior_floor.dds
		{"ply_yt1300_house","elevator","metal"}, // 0.91 yt1300_grate.dds
		{"ply_yt1300_house","lounge","metal"}, // 0.62 yt1300_grate.dds
		{"poi_all_barn","entry","stone"}, // 1.00 poi_all_barn_concrete.dds
		{"poi_aurilia_rodian_hut","room","metal"}, // 0.97 poi_aurilia_rodian_hut_grate.dds
		{"thm_all_cave_flatland_s01_ice","r1","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s01_ice","r10","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s01_ice","r11","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s01_ice","r2","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s01_ice","r3","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s01_ice","r4","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s01_ice","r5","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s01_ice","r6","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s01_ice","r7","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s01_ice","r8","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s01_ice","r9","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s02_ice","r1","snow"}, // 0.99 cave_ice_floor.dds
		{"thm_all_cave_flatland_s02_ice","r10","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s02_ice","r11","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s02_ice","r2","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s02_ice","r3","snow"}, // 0.99 cave_ice_floor.dds
		{"thm_all_cave_flatland_s02_ice","r4","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s02_ice","r5","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s02_ice","r6","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s02_ice","r7","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s02_ice","r8","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s02_ice","r9","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r1","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r10","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r11","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r12","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r13","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r14","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r15","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r16","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r17","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r18","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r19","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r2","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r20","snow"}, // 0.99 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r21","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r22","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r23","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r24","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r25","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r26","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r27","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r28","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r29","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r3","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r4","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r5","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r6","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r7","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r8","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_flatland_s03_ice","r9","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s01_ice","r1","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s01_ice","r10","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s01_ice","r11","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s01_ice","r2","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s01_ice","r3","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s01_ice","r4","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s01_ice","r5","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s01_ice","r6","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s01_ice","r7","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s01_ice","r8","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s01_ice","r9","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s02_ice","r1","snow"}, // 0.99 cave_ice_floor.dds
		{"thm_all_cave_s02_ice","r10","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s02_ice","r11","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s02_ice","r2","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s02_ice","r3","snow"}, // 0.99 cave_ice_floor.dds
		{"thm_all_cave_s02_ice","r4","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s02_ice","r5","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s02_ice","r6","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s02_ice","r7","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s02_ice","r8","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s02_ice","r9","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r1","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r10","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r11","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r12","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r13","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r14","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r15","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r16","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r17","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r18","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r19","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r2","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r20","snow"}, // 0.99 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r21","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r22","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r23","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r24","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r25","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r26","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r27","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r28","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r29","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r3","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r4","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r5","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r6","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r7","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r8","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_all_cave_s03_ice","r9","snow"}, // 1.00 cave_ice_floor.dds
		{"thm_nboo_block_bldg_32x16_s01","foyer1","stone"}, // 1.00 thed_marble_greylight.dds
		{"thm_nboo_block_bldg_32x16_s02","foyer1","stone"}, // 1.00 thed_marble_greylight.dds
		{"thm_nboo_block_bldg_32x16_s02","foyer2","stone"}, // 1.00 thed_marble_greylight.dds
		{"thm_nboo_block_bldg_64x32_s01","foyer1","stone"}, // 1.00 thed_marble_greylight.dds
		{"thm_nboo_block_bldg_64x32_s01","foyer2","stone"}, // 1.00 thed_marble_greylight.dds
		{"thm_nboo_block_bldg_64x32_s02","foyer1","stone"}, // 1.00 thed_marble_greylight.dds
		{"thm_nboo_block_bldg_64x32_s02","foyer2","stone"}, // 1.00 thed_marble_greylight.dds
		{"thm_nboo_thed_imprv_building_s04","foyer1","stone"}, // 1.00 thed_marble_greylight.dds
		{"thm_nboo_thed_imprv_building_s10","foyer1","stone"}, // 1.00 thed_marble_greylight.dds
		{"thm_nboo_thed_imprv_building_s10","foyer2","stone"}, // 1.00 thed_marble_greylight.dds
		{"thm_tato_fallen_star","cafe","metal"}, // 0.97 despot_metal_panel_square.dds
		{"thm_tato_fallen_star","foyer01","metal"}, // 1.00 despot_metal_panel_square.dds
		{"thm_tato_fallen_star","foyer02","metal"}, // 1.00 despot_metal_panel_square.dds
		{"thm_tato_fallen_star","fresher01","metal"}, // 1.00 despot_metal_panel_square.dds
		{"thm_tato_fallen_star","fresher02","metal"}, // 1.00 despot_metal_panel_square.dds
		{"thm_tato_fallen_star","guest01","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","guest02","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","guest03","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","guest04","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","guest05","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","guest06","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","guest07","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","hall01","metal"}, // 1.00 despot_metl_floor_decor.dds
		{"thm_tato_fallen_star","hall02","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","hall03","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","hall04","metal"}, // 0.95 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","hall05","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","kitchen","metal"}, // 1.00 despot_metal_panel_square.dds
		{"thm_tato_fallen_star","lobby01","metal"}, // 1.00 despot_metal_panel_square.dds
		{"thm_tato_fallen_star","lobby02","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","lounge01","metal"}, // 1.00 despot_metal_panel_square.dds
		{"thm_tato_fallen_star","meeting01","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","meeting02","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","meeting03","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_tato_fallen_star","meeting04","metal"}, // 1.00 despot_metl_floor_base.dds
		{"thm_yavn_palace_woolamander","altar_hallway1","stone"}, // 1.00 exarkun_intr_stone_a.dds
		{"thm_yavn_palace_woolamander","altar_hallway2","stone"}, // 1.00 exarkun_intr_stone_a.dds
		{"thm_yavn_palace_woolamander","altar_hallway3","stone"}, // 1.00 exarkun_intr_stone_a.dds
		{"thm_yavn_palace_woolamander","altar_wing","stone"}, // 0.99 exarkun_intr_stone_a.dds
		{"thm_yavn_palace_woolamander","entrance","stone"}, // 1.00 exarkun_intr_stone_a.dds
		{"thm_yavn_palace_woolamander","entrance2","stone"}, // 1.00 exarkun_intr_stone_a.dds
		{"thm_yavn_palace_woolamander","soulroom","stone"}, // 1.00 exarkun_intr_stone_a.dds
		{"thm_yavn_palace_woolamander","statue_hallway","stone"}, // 1.00 exarkun_intr_stone_a.dds
		{"thm_yavn_palace_woolamander","statue_wing_1","stone"}, // 1.00 exarkun_intr_stone_a.dds
		{"thm_yavn_palace_woolamander","statue_wing_2","stone"}, // 1.00 exarkun_intr_stone_a.dds
	};

	inline bool same(char const *a, char const *b)
	{
		for (; *a && *b; ++a, ++b)
			if ((*a >= 'A' && *a <= 'Z' ? *a + 32 : *a) != *b)
				return false;
		return *a == *b;
	}

	// The surface of a room, or 0. The list is in small letters.
	inline char const *find(char const *building, char const *room)
	{
		if (building && room)
			for (size_t i = 0; i < sizeof(rooms) / sizeof(rooms[0]); ++i)
				if (same(building, rooms[i].building) && same(room, rooms[i].room))
					return rooms[i].surface;
		return 0;
	}
}

#endif

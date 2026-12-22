// ======================================================================
//
// test_audio_catalog.cpp
//
// Standalone unit test for AudioCatalogData (VS 2013 v120 / C++11 clean).
// Zero external test framework dependency.
//
// ======================================================================

#include "AudioCatalogData.h"

#include <math.h>
#include <stdio.h>
#include <string.h>

using namespace swg::nextgen::audio;
using namespace swg::nextgen::audio::catalog;

namespace
{

int g_passed = 0;
int g_failed = 0;

void check(bool cond, const char * expr, int line)
{
	if (cond)
	{
		++g_passed;
	}
	else
	{
		++g_failed;
		fprintf(stderr, "FAIL [line %d]: %s\n", line, expr);
	}
}

#define CHECK(expr) check((expr), #expr, __LINE__)

bool nearEq(float a, float b, float eps)
{
	return fabsf(a - b) <= eps;
}

void testTableInvariants()
{
	size_t pobCount = 0u;
	const PobAudioPreset * pobs = getAllPobPresets(&pobCount);
	CHECK(pobs != NULL);
	CHECK(pobCount == 269u);

	size_t roomTotalCount = 0u;
	const PobRoomPreset * rooms = getAllPobRooms(&roomTotalCount);
	CHECK(rooms != NULL);
	CHECK(roomTotalCount == 3089u);

	for (size_t i = 0u; i < pobCount; ++i)
	{
		const PobAudioPreset & p = pobs[i];
		if (i > 0u)
			CHECK(strcmp(pobs[i - 1u].pobName, p.pobName) < 0);

		CHECK(lookupRoomPresetByPob(p.pobPath) == &p);
		CHECK(lookupRoomPresetByPob(p.pobName) == &p);
		CHECK(static_cast<int>(p.preset) >= 0 && p.preset < RT_notSupported);
		CHECK(static_cast<int>(p.defaultSurface) >= 0 && p.defaultSurface < FS_count);
		CHECK(static_cast<size_t>(p.firstRoomIndex) + static_cast<size_t>(p.roomCountInTable) <= roomTotalCount);
		CHECK(p.efx.decayTime >= 0.1f && p.efx.decayTime <= 20.0f);
		CHECK(p.efx.density >= 0.0f && p.efx.density <= 1.0f);
		CHECK(p.efx.diffusion >= 0.0f && p.efx.diffusion <= 1.0f);
		CHECK(p.efx.gainHF >= 0.0f && p.efx.gainHF <= 1.0f);
		CHECK(p.efx.airAbsorptionGainHF >= 0.892f && p.efx.airAbsorptionGainHF <= 1.0f);
		CHECK(p.efx.roomRolloffFactor >= 0.0f && p.efx.roomRolloffFactor <= 10.0f);
		CHECK(p.steamAudio.irProfile != NULL && p.steamAudio.irProfile[0] != '\0');
	}

	size_t trnCount = 0u;
	const TrnZonePreset * trns = getAllTrnPresets(&trnCount);
	CHECK(trns != NULL);
	CHECK(trnCount == 68u);

	for (size_t i = 0u; i < trnCount; ++i)
	{
		const TrnZonePreset & t = trns[i];
		if (i > 0u)
			CHECK(strcmp(trns[i - 1u].planetKey, t.planetKey) < 0);

		CHECK(lookupZonePresetByTrn(t.terrainPath) == &t);
		CHECK(lookupZonePresetByTrn(t.planetKey) == &t);
		CHECK(static_cast<int>(t.preset) >= 0 && t.preset < RT_notSupported);
		CHECK(static_cast<int>(t.defaultSurface) >= 0 && t.defaultSurface < FS_count);
		CHECK(t.efx.decayTime >= 0.1f && t.efx.decayTime <= 20.0f);
		CHECK(t.irProfile != NULL && t.irProfile[0] != '\0');
	}

	size_t surfCount = 0u;
	const FootstepSurfaceInfo * surfs = getAllFootstepSurfaces(&surfCount);
	CHECK(surfs != NULL);
	CHECK(surfCount == 13u);
	CHECK(surfCount == static_cast<size_t>(FS_count));
	for (size_t i = 0u; i < surfCount; ++i)
	{
		CHECK(static_cast<size_t>(surfs[i].surface) == i);
		CHECK(surfs[i].name != NULL && surfs[i].name[0] != '\0');
		CHECK(surfs[i].swgSampleToken != NULL && surfs[i].swgSampleToken[0] != '\0');
		CHECK(surfs[i].steamAudioMaterial != NULL && surfs[i].steamAudioMaterial[0] != '\0');
		CHECK(surfs[i].lowpassHz >= 500u && surfs[i].lowpassHz <= 24000u);
		CHECK(surfs[i].hardness >= 0.0f && surfs[i].hardness <= 1.0f);
	}

	CHECK(getExplicitPrefixRuleCount() == 75u);
	CHECK(getSourceMatchedDdsCount() == 2334u);
}

void testKeyInteriors()
{
	// Tansarii Point Station starting hangar
	const PobAudioPreset * tansarii = lookupRoomPresetByPob("thm_npe_hangar_start.pob");
	CHECK(tansarii != NULL);
	if (tansarii != NULL)
	{
		CHECK(tansarii->preset == RT_hangar);
		CHECK(strcmp(tansarii->archetype, "hangar") == 0);
		CHECK(tansarii->roomCount == 6u);
		CHECK(tansarii->defaultSurface == FS_metal);
		CHECK(tansarii->efx.decayTime > 10.0f);
		CHECK(lookupRoomPresetByPob("APPEARANCE\\THM_NPE_HANGAR_START.POB") == tansarii);
		CHECK(lookupRoomPresetByPob("appearance/thm_npe_hangar_start.pob") == tansarii);
		CHECK(lookupRoomPresetByPob("thm_npe_hangar_start") == tansarii);

		const PobRoomPreset * medRoom = lookupCellPresetByPob(tansarii, "MEDICALROOM");
		CHECK(medRoom != NULL);
		if (medRoom != NULL)
			CHECK(medRoom->preset == RT_generic);
		CHECK(lookupCellPresetByPob(tansarii, "no_such_cell_99") == NULL);
	}
	CHECK(lookupCellPresetByPob(NULL, "hangar") == NULL);

	// Nova Orion station
	const PobAudioPreset * novaOrion = lookupRoomPresetByPob("thm_spc_nebula_orion_station.pob");
	CHECK(novaOrion != NULL);
	if (novaOrion != NULL)
	{
		CHECK(novaOrion->preset == RT_stoneCorridor);
		CHECK(strcmp(novaOrion->archetype, "station") == 0);
		CHECK(novaOrion->roomCount == 31u);
		CHECK(novaOrion->efx.decayTime > 2.0f);
	}

	// Nova Orion hangar
	const PobAudioPreset * novaHangar = lookupRoomPresetByPob("thm_spc_nebula_orion_hangar.pob");
	CHECK(novaHangar != NULL);
	if (novaHangar != NULL)
		CHECK(novaHangar->preset == RT_hangar);

	// Cantina
	const PobAudioPreset * cantina = lookupRoomPresetByPob("ply_tato_cantina_s01.pob");
	CHECK(cantina != NULL);
	if (cantina != NULL)
	{
		CHECK(cantina->preset == RT_auditorium);
		CHECK(strcmp(cantina->archetype, "cantina") == 0);
	}

	const PobAudioPreset * thmCantina = lookupRoomPresetByPob("thm_all_cantina.pob");
	CHECK(thmCantina != NULL);
	if (thmCantina != NULL)
		CHECK(thmCantina->preset == RT_auditorium);

	// Cave
	const PobAudioPreset * cave = lookupRoomPresetByPob("poi_all_cave_mining_s01.pob");
	CHECK(cave != NULL);
	if (cave != NULL)
	{
		CHECK(cave->preset == RT_cave);
		CHECK(strcmp(cave->archetype, "cave") == 0);
	}

	// Unknown / null / empty fallback
	CHECK(lookupRoomPresetByPob("does_not_exist_12345.pob") == NULL);
	CHECK(lookupRoomPresetByPob("") == NULL);
	CHECK(lookupRoomPresetByPob(NULL) == NULL);
}

void testZones()
{
	// Tatooine
	const TrnZonePreset * tatooine = lookupZonePresetByTrn("terrain/tatooine.trn");
	CHECK(tatooine != NULL);
	if (tatooine != NULL)
	{
		CHECK(tatooine->preset == RT_plain);
		CHECK(tatooine->defaultSurface == FS_sand);
		CHECK(strcmp(tatooine->biome, "desert_dunes_canyons") == 0);
		CHECK(tatooine->openAir);
		CHECK(lookupZonePresetByTrn("TATOOINE.TRN") == tatooine);
		CHECK(lookupZonePresetByTrn("tatooine") == tatooine);
	}

	// Hoth: absent from client-x64's 68 .trn files (must return NULL fallback safely)
	const TrnZonePreset * hoth = lookupZonePresetByTrn("hoth.trn");
	CHECK(hoth == NULL);

	// Space sector
	const TrnZonePreset * spaceNova = lookupZonePresetByTrn("terrain/space_nova_orion.trn");
	CHECK(spaceNova != NULL);
	if (spaceNova != NULL)
	{
		CHECK(spaceNova->preset == RT_paddedCell);
		CHECK(spaceNova->defaultSurface == FS_metal);
	}

	// Unknown / null / empty fallback
	CHECK(lookupZonePresetByTrn("terrain/unknown_planet.trn") == NULL);
	CHECK(lookupZonePresetByTrn("") == NULL);
	CHECK(lookupZonePresetByTrn(NULL) == NULL);
}

void testFootstepSurfaces()
{
	bool matched = false;

	// Requested core surfaces: sand, metal, grate, water
	CHECK(lookupFootstepSurfaceByTexture("texture/tato_sand_01.dds", &matched) == FS_sand && matched);
	CHECK(lookupFootstepSurfaceByTexture("sand_dune_02", &matched) == FS_sand && matched);
	CHECK(lookupFootstepSurfaceByTexture("imp_metal_floor_01.dds", &matched) == FS_metal && matched);
	CHECK(lookupFootstepSurfaceByTexture("texture/asteroid_floorgrate.dds", &matched) == FS_grate && matched);
	CHECK(lookupFootstepSurfaceByTexture("TEXTURE\\ASTEROID_GRATE01.DDS", &matched) == FS_grate && matched);
	CHECK(lookupFootstepSurfaceByTexture("atat_house_metal_grate.dds", &matched) == FS_grate && matched); // grate > metal priority
	CHECK(lookupFootstepSurfaceByTexture("water_ripple_01.dds", &matched) == FS_water && matched);

	// Hoth snow texture prefix rule
	CHECK(lookupFootstepSurfaceByTexture("hoth_snow_01.dds", &matched) == FS_snow && matched);
	CHECK(lookupFootstepSurfaceByTexture("hoth_ice_floor.dds", &matched) == FS_snow && matched);

	// Additional classes
	CHECK(lookupFootstepSurfaceByTexture("frn_all_rug_nym.dds", &matched) == FS_carpet && matched);
	CHECK(lookupFootstepSurfaceByTexture("all_glass_a.dds", &matched) == FS_glass && matched);
	CHECK(lookupFootstepSurfaceByTexture("dant_mud_01.dds", &matched) == FS_mud && matched);
	CHECK(lookupFootstepSurfaceByTexture("all_concrete_01.dds", &matched) == FS_concrete && matched);
	CHECK(lookupFootstepSurfaceByTexture("kash_wood_bark.dds", &matched) == FS_wood && matched);
	CHECK(lookupFootstepSurfaceByTexture("trn_grass_01.dds", &matched) == FS_grass && matched);
	CHECK(lookupFootstepSurfaceByTexture("thed_cobble_01.dds", &matched) == FS_stone && matched);
	CHECK(lookupFootstepSurfaceByTexture("trn_dirt_01.dds", &matched) == FS_dirt && matched);

	// Exclude substring guard
	CHECK(lookupFootstepSurfaceByTexture("armor_metal_01.dds", &matched) == FS_stone && !matched);
	CHECK(lookupFootstepSurfaceByTexture("ui_window_frame.dds", &matched) == FS_stone && !matched);

	// Unknown / empty / NULL fallback -> FS_stone, matched == false
	CHECK(lookupFootstepSurfaceByTexture("totally_unknown_surface_xyz.dds", &matched) == FS_stone && !matched);
	CHECK(lookupFootstepSurfaceByTexture("", &matched) == FS_stone && !matched);
	CHECK(lookupFootstepSurfaceByTexture(NULL, &matched) == FS_stone && !matched);

	// Name & interior.iff alias lookup
	CHECK(footstepSurfaceFromName("metal", &matched) == FS_metal && matched);
	CHECK(footstepSurfaceFromName("ROCK", &matched) == FS_stone && matched);
	CHECK(footstepSurfaceFromName("carpet", &matched) == FS_carpet && matched);
	CHECK(footstepSurfaceFromName("bogus", &matched) == FS_stone && !matched);
	CHECK(strcmp(getFootstepSurfaceName(FS_grate), "grate") == 0);
	CHECK(strcmp(getFootstepSurfaceName(FS_count), "unknown") == 0);
	CHECK(getFootstepSurfaceInfo(FS_count).surface == FS_fallback);
}

void testRoomTypeNamesAndEfxApply()
{
	// Round-trip all 26 valid RoomType enums (with & without RT_ prefix)
	for (int i = 0; i < static_cast<int>(RT_notSupported); ++i)
	{
		const RoomType rt = static_cast<RoomType>(i);
		const char * name = roomTypeToName(rt);
		CHECK(name != NULL);
		CHECK(roomTypeFromName(name) == rt);
		CHECK(roomTypeFromName(name + 3) == rt); // bare name without "RT_"
	}

	CHECK(roomTypeFromName("rt_hangar") == RT_hangar);
	CHECK(roomTypeFromName("HANGAR") == RT_hangar);
	CHECK(roomTypeFromName("livingrRoom") == RT_livingRoom); // known interior.iff typo
	CHECK(roomTypeFromName("RT_livingrRoom") == RT_livingRoom);
	CHECK(roomTypeFromName("RT_notSupported") == RT_notSupported);
	CHECK(roomTypeFromName("unknown_room_type") == RT_notSupported);
	CHECK(roomTypeFromName("RT_") == RT_notSupported);
	CHECK(roomTypeFromName("") == RT_notSupported);
	CHECK(roomTypeFromName(NULL) == RT_notSupported);
	CHECK(strcmp(roomTypeToName(static_cast<RoomType>(999)), "RT_notSupported") == 0);

	// applyCoreEfxToPreset preserves 13 non-core fields and overrides 8 core fields
	EaxReverbPreset base;
	memset(&base, 0, sizeof(base));
	base.gain = 0.42f;
	base.gainLF = 0.91f;
	base.decayHFRatio = 0.77f;
	base.decayLFRatio = 1.05f;
	base.reflectionsDelay = 0.02f;
	base.lateReverbDelay = 0.03f;
	base.echoTime = 0.25f;
	base.echoDepth = 0.1f;
	base.modulationTime = 0.3f;
	base.modulationDepth = 0.05f;
	base.hfReference = 5000.0f;
	base.lfReference = 250.0f;
	base.decayHFLimit = 1;

	const PobAudioPreset * tansarii = lookupRoomPresetByPob("thm_npe_hangar_start.pob");
	CHECK(tansarii != NULL);
	if (tansarii != NULL)
	{
		const EaxReverbPreset merged = applyCoreEfxToPreset(base, tansarii->efx);
		CHECK(nearEq(merged.decayTime, tansarii->efx.decayTime, 1e-5f));
		CHECK(nearEq(merged.density, tansarii->efx.density, 1e-5f));
		CHECK(nearEq(merged.diffusion, tansarii->efx.diffusion, 1e-5f));
		CHECK(nearEq(merged.gainHF, tansarii->efx.gainHF, 1e-5f));
		CHECK(nearEq(merged.reflectionsGain, tansarii->efx.reflectionsGain, 1e-5f));
		CHECK(nearEq(merged.lateReverbGain, tansarii->efx.lateReverbGain, 1e-5f));
		CHECK(nearEq(merged.airAbsorptionGainHF, tansarii->efx.airAbsorptionGainHF, 1e-5f));
		CHECK(nearEq(merged.roomRolloffFactor, tansarii->efx.roomRolloffFactor, 1e-5f));

		CHECK(nearEq(merged.gain, 0.42f, 1e-5f));
		CHECK(nearEq(merged.gainLF, 0.91f, 1e-5f));
		CHECK(nearEq(merged.decayHFRatio, 0.77f, 1e-5f));
		CHECK(nearEq(merged.decayLFRatio, 1.05f, 1e-5f));
		CHECK(nearEq(merged.reflectionsDelay, 0.02f, 1e-5f));
		CHECK(nearEq(merged.lateReverbDelay, 0.03f, 1e-5f));
		CHECK(nearEq(merged.echoTime, 0.25f, 1e-5f));
		CHECK(nearEq(merged.echoDepth, 0.1f, 1e-5f));
		CHECK(nearEq(merged.modulationTime, 0.3f, 1e-5f));
		CHECK(nearEq(merged.modulationDepth, 0.05f, 1e-5f));
		CHECK(nearEq(merged.hfReference, 5000.0f, 1e-5f));
		CHECK(nearEq(merged.lfReference, 250.0f, 1e-5f));
		CHECK(merged.decayHFLimit == 1);
	}
}

} // anonymous namespace

int main()
{
	testTableInvariants();
	testKeyInteriors();
	testZones();
	testFootstepSurfaces();
	testRoomTypeNamesAndEfxApply();

	printf("AudioCatalogData tests: %d passed, %d failed\n", g_passed, g_failed);
	return (g_failed == 0) ? 0 : 1;
}

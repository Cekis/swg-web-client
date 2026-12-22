// ======================================================================
//
// test_nextgen_config.cpp
//
// Comprehensive unit test suite for NextGenConfig, presets, validation,
// round-trip serialization, live-reload watcher, and overlay metadata.
// Strict C++11 (VS2013 v120 compatible).
//
// ======================================================================

#include "../NextGenConfig.h"
#include "../NextGenConfigOverlaySpec.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <string>
#include <vector>

#if !defined(_WIN32)
#  include <unistd.h>
#endif

using namespace swg::nextgen::config;

namespace
{

int g_failures = 0;

void check(bool cond, const char* expr, int line)
{
	if (!cond)
	{
		std::cerr << "[FAIL] Line " << line << ": " << expr << "\n";
		++g_failures;
	}
}

#define CHECK(expr) check((expr), #expr, __LINE__)

bool nearF(float a, float b, float eps = 1e-4f)
{
	return std::fabs(a - b) <= eps;
}

struct ListenerState
{
	int      calls;
	uint32_t lastDirty;
	std::string lastPreset;

	ListenerState() : calls(0), lastDirty(DIRTY_NONE) {}
};

void onReload(const NextGenConfig& cfg, uint32_t dirty, void* userData)
{
	ListenerState* st = static_cast<ListenerState*>(userData);
	++st->calls;
	st->lastDirty = dirty;
	st->lastPreset = cfg.presetName;
}

void testDefaults()
{
	NextGenConfig cfg;
	NextGenConfigLoader::setDefaults(cfg);
	std::vector<ConfigDiagnostic> diags;
	size_t clamped = NextGenConfigLoader::validateAndClamp(cfg, diags);
	CHECK(clamped == 0);
	CHECK(diags.empty());
	CHECK(cfg.schemaVersion == NEXTGEN_CONFIG_SCHEMA_VERSION);
	CHECK(cfg.renderer.mode == RENDERER_GL07_D3D9EX);
	CHECK(cfg.post.tonemapOperator == TONEMAP_ACES);
	CHECK(cfg.post.aaMode == AA_SMAA);
	CHECK(cfg.shadowsAo.shadowMode == SHADOW_CSM);
	CHECK(cfg.shadowsAo.aoMode == AO_SSAO);
	CHECK(!cfg.envWater.enableFoliageWind);
	CHECK(!cfg.envWater.enableProjectedDecals);
	CHECK(!cfg.post.enableHalation);
	CHECK(!cfg.gameFeel.enableImpactFrames);
	CHECK(!cfg.audioAnim.audioLodEnabled);
	CHECK(!cfg.audioAnim.audioVariationEnabled);
	CHECK(!cfg.renderer.enableFramePacingTelemetry);
	CHECK(cfg.renderer.targetFpsLimit == 0);
}

void testAllPresets(const std::string& presetDir)
{
	// 1. stock_safe
	{
		NextGenConfig cfg;
		LoadReport rep;
		bool ok = NextGenConfigLoader::loadFromFile(presetDir + "/nextgen_stock_safe.cfg", cfg, rep);
		CHECK(ok && rep.ok);
		CHECK(rep.keysUnknown == 0);
		CHECK(rep.valuesClamped == 0);
		CHECK(rep.diagnostics.empty());
		CHECK(cfg.presetName == "stock_safe");
		CHECK(cfg.renderer.mode == RENDERER_GL07_D3D9EX);
		CHECK(nearF(cfg.renderer.uiScalingFactor, 1.0f));
		CHECK(!cfg.renderer.enableHardwareInstancing);
		CHECK(!cfg.post.enableHdr);
		CHECK(cfg.post.tonemapOperator == TONEMAP_NONE);
		CHECK(cfg.post.aaMode == AA_OFF);
		CHECK(cfg.shadowsAo.shadowMode == SHADOW_CLASSIC);
		CHECK(cfg.shadowsAo.aoMode == AO_OFF);
		CHECK(cfg.audioAnim.audioBackend == AUDIO_LEGACY);
		CHECK(!cfg.envWater.enableFoliageWind);
		CHECK(!cfg.envWater.enableProjectedDecals);
		CHECK(!cfg.post.enableHalation);
		CHECK(!cfg.gameFeel.enableImpactFrames);
		CHECK(!cfg.audioAnim.audioLodEnabled);
		CHECK(!cfg.audioAnim.audioVariationEnabled);
		CHECK(!cfg.renderer.enableFramePacingTelemetry);
		CHECK(cfg.renderer.targetFpsLimit == 0);
		CHECK(!cfg.gl08.rtShadows);
	}

	// 2. classic_parity
	{
		NextGenConfig cfg;
		LoadReport rep;
		bool ok = NextGenConfigLoader::loadFromFile(presetDir + "/nextgen_classic_parity.cfg", cfg, rep);
		CHECK(ok && rep.ok);
		CHECK(rep.keysUnknown == 0);
		CHECK(rep.valuesClamped == 0);
		CHECK(rep.diagnostics.empty());
		CHECK(cfg.presetName == "classic_parity");
		CHECK(cfg.renderer.mode == RENDERER_GL07_D3D9EX);
		CHECK(nearF(cfg.renderer.uiScalingFactor, 2.25f));
		CHECK(cfg.renderer.anisotropyLevel == 16);
		CHECK(cfg.post.enableHdr);
		CHECK(cfg.post.tonemapOperator == TONEMAP_ACES);
		CHECK(cfg.post.enableBloom);
		CHECK(cfg.post.aaMode == AA_SMAA);
		CHECK(cfg.shadowsAo.shadowMode == SHADOW_CSM);
		CHECK(cfg.shadowsAo.cloudShadows);
		CHECK(cfg.shadowsAo.aoMode == AO_SSAO);
		CHECK(!cfg.envWater.enableFoliageWind);
		CHECK(!cfg.envWater.enableProjectedDecals);
	}

	// 3. gl07_ultra
	{
		NextGenConfig cfg;
		LoadReport rep;
		bool ok = NextGenConfigLoader::loadFromFile(presetDir + "/nextgen_gl07_ultra.cfg", cfg, rep);
		CHECK(ok && rep.ok);
		CHECK(rep.keysUnknown == 0);
		CHECK(rep.valuesClamped == 0);
		CHECK(rep.diagnostics.empty());
		CHECK(cfg.presetName == "gl07_ultra");
		CHECK(cfg.renderer.mode == RENDERER_GL07_D3D9EX);
		CHECK(cfg.shadowsAo.pcss);
		CHECK(cfg.shadowsAo.contactShadows);
		CHECK(cfg.shadowsAo.aoMode == AO_GTAO);
		CHECK(cfg.envWater.ssrMode == SSR_HIZ);
		CHECK(cfg.envWater.boxProjectedProbes);
		CHECK(cfg.envWater.physicalSky);
		CHECK(cfg.envWater.volumetricFog);
		CHECK(cfg.envWater.godRays);
		CHECK(cfg.envWater.gerstnerWaves);
		CHECK(cfg.envWater.waterCaustics);
		CHECK(cfg.envWater.waterRefraction);
		CHECK(cfg.envWater.enableFoliageWind);
		CHECK(cfg.envWater.enableProjectedDecals);
		CHECK(cfg.audioAnim.audioBackend == AUDIO_OPENAL_STEAM);
		CHECK(cfg.audioAnim.hrtf);
		CHECK(cfg.audioAnim.footIk);
		CHECK(cfg.audioAnim.cpuCloth);
		CHECK(cfg.gameFeel.traumaShake);
		CHECK(cfg.gameFeel.cosmeticHitStop);
		CHECK(cfg.gameFeel.xinputRumble);
	}

	// 4. gl08_rtx4080
	{
		NextGenConfig cfg;
		LoadReport rep;
		bool ok = NextGenConfigLoader::loadFromFile(presetDir + "/nextgen_gl08_rtx4080.cfg", cfg, rep);
		CHECK(ok && rep.ok);
		CHECK(rep.keysUnknown == 0);
		CHECK(rep.valuesClamped == 0);
		CHECK(rep.diagnostics.empty());
		CHECK(cfg.presetName == "gl08_rtx4080");
		CHECK(cfg.renderer.mode == RENDERER_GL08_VULKAN);
		CHECK(cfg.post.tonemapOperator == TONEMAP_AGX);
		CHECK(cfg.post.aaMode == AA_DLSS);
		CHECK(cfg.shadowsAo.shadowMode == SHADOW_RT);
		CHECK(cfg.shadowsAo.aoMode == AO_RTAO);
		CHECK(cfg.envWater.ssrMode == SSR_RT);
		CHECK(cfg.envWater.enableFoliageWind);
		CHECK(cfg.envWater.enableProjectedDecals);
		CHECK(cfg.gl08.clusteredLighting);
		CHECK(cfg.gl08.volumetricClouds);
		CHECK(cfg.gl08.froxelFog);
		CHECK(cfg.gl08.fftOcean);
		CHECK(cfg.gl08.rtShadows);
		CHECK(cfg.gl08.rtReflections);
		CHECK(cfg.gl08.ddgi);
		CHECK(cfg.gl08.nrd);
		CHECK(cfg.gl08.frameGen == FRAMEGEN_DLSS_FG);
	}
}

void testParserEdgeCases()
{
	std::string ini;
	ini.push_back(static_cast<char>(0xEF));
	ini.push_back(static_cast<char>(0xBB));
	ini.push_back(static_cast<char>(0xBF));
	ini += "presetName = \"custom_edge\" ; inline comment\r\n"
	       "# full-line hash comment\r\n"
	       "[ClientUserInterface]\r\n"
	       "uiScalingFactor = 1.75\r\n"
	       "[ClientGraphics/PostProcessing]\r\n"
	       "enableAutoExposure = yes\r\n"
	       "enableAnamorphic = on\r\n"
	       "lutTexture = \"texture/lut#01.dds\" # keep hash inside quotes\r\n"
	       "tonemapOperator = FILMIC\r\n"
	       "[NextGen/EnvironmentWater]\r\n"
	       "foliageWind = yes\r\n"
	       "projectedDecals = on\r\n"
	       "[NextGen/Unknown]\r\n"
	       "ignoredKey = 123\r\n";

	NextGenConfig cfg;
	LoadReport rep;
	bool ok = NextGenConfigLoader::loadFromString(ini, cfg, rep);
	CHECK(ok && rep.ok);
	CHECK(cfg.presetName == "custom_edge");
	CHECK(nearF(cfg.renderer.uiScalingFactor, 1.75f));
	CHECK(cfg.post.autoExposure);
	CHECK(cfg.post.anamorphic);
	CHECK(cfg.post.lutTexture == "texture/lut#01.dds");
	CHECK(cfg.post.tonemapOperator == TONEMAP_FILMIC);
	CHECK(cfg.envWater.enableFoliageWind);
	CHECK(cfg.envWater.enableProjectedDecals);
	CHECK(rep.keysUnknown == 1);

	// Malformed section header must fail cleanly without overwriting outConfig
	NextGenConfig sentinel = cfg;
	LoadReport badRep;
	bool badOk = NextGenConfigLoader::loadFromString("[BrokenSection\nuiScalingFactor=3.0\n", sentinel, badRep);
	CHECK(!badOk && !badRep.ok);
	CHECK(nearF(sentinel.renderer.uiScalingFactor, 1.75f));
}

void testValidationAndCrossFieldGates()
{
	std::string ini =
		"[NextGen/Renderer]\n"
		"rendererMode=gl07\n"
		"uiScalingFactor=99.0\n"
		"anisotropyLevel=12\n"
		"[NextGen/PostProcessing]\n"
		"aaMode=dlss\n"
		"whiteBalanceKelvin=500\n"
		"[NextGen/ShadowsAO]\n"
		"shadowMode=rt\n"
		"shadowAtlasSize=3000\n"
		"aoMode=rtao\n"
		"[NextGen/EnvironmentWater]\n"
		"ssrMode=rt\n"
		"[NextGen/AudioAnimation]\n"
		"audioBackend=legacy\n"
		"hrtf=true\n"
		"[NextGen/Gl08Vulkan]\n"
		"rtShadows=true\n"
		"fftOcean=true\n"
		"frameGen=fsr3\n";

	NextGenConfig cfg;
	LoadReport rep;
	bool ok = NextGenConfigLoader::loadFromString(ini, cfg, rep);
	CHECK(ok && rep.ok);
	CHECK(rep.valuesClamped >= 9);
	CHECK(nearF(cfg.renderer.uiScalingFactor, 4.0f));
	CHECK(cfg.renderer.anisotropyLevel == 8 || cfg.renderer.anisotropyLevel == 16);
	CHECK(cfg.post.aaMode == AA_SMAA);
	CHECK(nearF(cfg.post.whiteBalanceKelvin, 2000.0f));
	CHECK(cfg.shadowsAo.shadowMode == SHADOW_CSM);
	CHECK(cfg.shadowsAo.shadowAtlasSize == 2048 || cfg.shadowsAo.shadowAtlasSize == 4096);
	CHECK(cfg.shadowsAo.aoMode == AO_GTAO);
	CHECK(cfg.envWater.ssrMode == SSR_HIZ);
	CHECK(!cfg.audioAnim.hrtf);
	CHECK(!cfg.gl08.rtShadows);
	CHECK(!cfg.gl08.fftOcean);
	CHECK(cfg.gl08.frameGen == FRAMEGEN_OFF);
}

void testRoundTripAndDiff(const std::string& presetPath)
{
	NextGenConfig orig;
	LoadReport rep1;
	CHECK(NextGenConfigLoader::loadFromFile(presetPath, orig, rep1));

	std::string dumped = NextGenConfigLoader::serializeToString(orig);
	NextGenConfig reloaded;
	LoadReport rep2;
	CHECK(NextGenConfigLoader::loadFromString(dumped, reloaded, rep2));
	CHECK(rep2.keysUnknown == 0);
	CHECK(rep2.valuesClamped == 0);
	CHECK(NextGenConfigLoader::computeDiffFlags(orig, reloaded) == DIRTY_NONE);

	NextGenConfig mod = orig;
	mod.gameFeel.traumaShake = !orig.gameFeel.traumaShake;
	uint32_t d1 = NextGenConfigLoader::computeDiffFlags(orig, mod);
	CHECK((d1 & DIRTY_GAME_FEEL) != 0);
	CHECK((d1 & DIRTY_REQUIRES_RESTART) == 0);

	mod.renderer.mode = RENDERER_GL07_D3D9EX;
	uint32_t d2 = NextGenConfigLoader::computeDiffFlags(orig, mod);
	CHECK((d2 & DIRTY_RENDERER) != 0);
	CHECK((d2 & DIRTY_REQUIRES_RESTART) != 0);

	NextGenConfig envMod1 = orig;
	envMod1.envWater.enableFoliageWind = !orig.envWater.enableFoliageWind;
	uint32_t d3 = NextGenConfigLoader::computeDiffFlags(orig, envMod1);
	CHECK((d3 & DIRTY_ENV_WATER) != 0);
	CHECK((d3 & DIRTY_REQUIRES_RESTART) == 0);

	NextGenConfig envMod2 = orig;
	envMod2.envWater.enableProjectedDecals = !orig.envWater.enableProjectedDecals;
	uint32_t d4 = NextGenConfigLoader::computeDiffFlags(orig, envMod2);
	CHECK((d4 & DIRTY_ENV_WATER) != 0);
	CHECK((d4 & DIRTY_REQUIRES_RESTART) == 0);
}

void testLiveReloadWatcher()
{
	const std::string tmpPath = "/tmp/nextgen_config_watcher_test.cfg";
	{
		NextGenConfig init;
		init.presetName = "watch_v1";
		init.post.bloomIntensity = 0.25f;
		CHECK(NextGenConfigLoader::saveToFile(tmpPath, init));
	}

	NextGenConfigWatcher watcher;
	ListenerState st;
	CHECK(watcher.addListener(&onReload, &st));

	LoadReport rep;
	CHECK(watcher.attach(tmpPath, &rep));
	CHECK(st.calls == 1);
	CHECK(st.lastPreset == "watch_v1");
	CHECK(watcher.getReloadCount() == 1);

	// No change -> poll must not reload
	CHECK(!watcher.poll(0.6f, 0.5f));
	CHECK(st.calls == 1);

	// Update file with different size & content
	{
		NextGenConfig v2 = watcher.getConfig();
		v2.presetName = "watch_v2_longer_name";
		v2.post.bloomIntensity = 0.85f;
		v2.envWater.godRays = true;
		CHECK(NextGenConfigLoader::saveToFile(tmpPath, v2));
	}

	CHECK(watcher.poll(0.6f, 0.5f));
	CHECK(st.calls == 2);
	CHECK(st.lastPreset == "watch_v2_longer_name");
	CHECK((st.lastDirty & DIRTY_POST_PROCESSING) != 0);
	CHECK((st.lastDirty & DIRTY_ENV_WATER) != 0);
	CHECK((st.lastDirty & DIRTY_GAME_FEEL) == 0);
	CHECK(nearF(watcher.getConfig().post.bloomIntensity, 0.85f));

	// Malformed write must preserve previous valid config
	{
		std::ofstream ofs(tmpPath.c_str(), std::ios::out | std::ios::binary | std::ios::trunc);
		ofs << "[UnclosedHeader\nbloomIntensity=9.9\n";
	}
	CHECK(!watcher.forceReload());
	CHECK(watcher.getConfig().presetName == "watch_v2_longer_name");
	CHECK(nearF(watcher.getConfig().post.bloomIntensity, 0.85f));

	// In-memory edit path (ImGui overlay)
	NextGenConfig edit = watcher.getConfig();
	edit.gameFeel.cameraLag = true;
	uint32_t memDirty = watcher.applyInMemory(edit);
	CHECK((memDirty & DIRTY_GAME_FEEL) != 0);
	CHECK(st.calls == 3);

	std::remove(tmpPath.c_str());
}

void testOverlaySpec()
{
	size_t controlCount = 0;
	const OverlayControlSpec* controls = getOverlayControlSpecs(controlCount);
	CHECK(controls != 0 && controlCount >= 50);

	for (size_t i = 0; i < controlCount; ++i)
	{
		const OverlayControlSpec& c = controls[i];
		CHECK(c.tab >= TAB_RENDERER && c.tab < TAB_COUNT);
		CHECK(c.section != 0 && c.key != 0 && c.label != 0 && c.tooltip != 0);
		CHECK(c.wave >= 1 && c.wave <= 4);
		if (c.kind == WIDGET_SLIDER_FLOAT || c.kind == WIDGET_SLIDER_INT || c.kind == WIDGET_POW2_INT)
			CHECK(c.minVal <= c.maxVal);
		if (c.kind == WIDGET_COMBO)
			CHECK(c.enumOptions != 0);
	}

	size_t metricCount = 0;
	const OverlayTelemetryMetricSpec* metrics = getOverlayTelemetryMetrics(metricCount);
	CHECK(metrics != 0 && metricCount >= 8);

	size_t hotkeyCount = 0;
	const OverlayHotkeySpec* hotkeys = getOverlayHotkeys(hotkeyCount);
	CHECK(hotkeys != 0 && hotkeyCount >= 4);
}

void testHardeningFindings()
{
	// H2: parseIntVal overflow & embedded NUL rejection
	{
		std::string ini =
			"[NextGen/Renderer]\n"
			"dynamicVertexBufferSizeMB=32\n"
			"dynamicVertexBufferSizeMB=2147483648\n"
			"dynamicVertexBufferSizeMB=-2147483649\n"
			"dynamicVertexBufferSizeMB=99999999999999999999\n";
		ini += "dynamicVertexBufferSizeMB=";
		ini += "128";
		ini.push_back('\0');
		ini += "99\n";

		NextGenConfig cfg;
		LoadReport rep;
		CHECK(NextGenConfigLoader::loadFromString(ini, cfg, rep));
		CHECK(cfg.renderer.dynamicVertexBufferSizeMB == 32);
		CHECK(rep.diagnostics.size() == 4);
	}

	// H3: non-regular file (directory) and >4 MiB file rejected
	{
		NextGenConfig cfg;
		LoadReport rep;
		CHECK(!NextGenConfigLoader::loadFromFile("/tmp", cfg, rep));
		CHECK(!rep.ok);

		const std::string bigPath = "/tmp/nextgen_config_big_test.cfg";
		{
			std::ofstream ofs(bigPath.c_str(), std::ios::out | std::ios::binary | std::ios::trunc);
			CHECK(ofs.is_open());
			std::string chunk(65536, ' ');
			for (int i = 0; i < 65; ++i) // 65 * 64 KiB = 4.0625 MiB > 4 MiB
				ofs.write(chunk.data(), static_cast<std::streamsize>(chunk.size()));
		}
		LoadReport bigRep;
		CHECK(!NextGenConfigLoader::loadFromFile(bigPath, cfg, bigRep));
		CHECK(!bigRep.ok);
		std::remove(bigPath.c_str());
	}

	// H3: diagnostics capped at 256 & string fields capped at 128 chars
	{
		std::string manyUnknown = "[NextGen]\n";
		manyUnknown += "presetName=" + std::string(200, 'A') + "\n";
		manyUnknown += "lutTexture=" + std::string(200, 'B') + "\n";
		for (int i = 0; i < 320; ++i)
		{
			char buf[64];
			std::sprintf(buf, "unknownKey%d=1\n", i);
			manyUnknown += buf;
		}
		NextGenConfig cfg;
		LoadReport rep;
		CHECK(NextGenConfigLoader::loadFromString(manyUnknown, cfg, rep));
		CHECK(cfg.presetName.size() == 128);
		CHECK(cfg.post.lutTexture.size() == 128);
		CHECK(rep.diagnostics.size() <= 256);
		CHECK(rep.keysUnknown == 320);

		// Also verify validateAndClamp caps direct in-memory oversized strings
		cfg.presetName = std::string(250, 'X');
		cfg.post.lutTexture = std::string(250, 'Y');
		std::vector<ConfigDiagnostic> diags;
		size_t clamped = NextGenConfigLoader::validateAndClamp(cfg, diags);
		CHECK(clamped == 2);
		CHECK(cfg.presetName.size() == 128);
		CHECK(cfg.post.lutTexture.size() == 128);
	}

	// H4: serializeToString strips \r, \n, \0 from presetName and lutTexture
	{
		NextGenConfig cfg;
		cfg.renderer.mode = RENDERER_GL07_D3D9EX;
		cfg.presetName = "safe\n[NextGen/Renderer]\r\nrendererMode=gl08";
		cfg.presetName.push_back('\0');
		cfg.presetName += "tail";
		cfg.post.lutTexture = "lut\r\nexposureEV=8.0";
		cfg.post.lutTexture.push_back('\0');
		cfg.post.lutTexture += ".dds";

		std::string text = NextGenConfigLoader::serializeToString(cfg);
		CHECK(text.find('\0') == std::string::npos);
		CHECK(text.find('\r') == std::string::npos);

		NextGenConfig reloaded;
		LoadReport rep;
		CHECK(NextGenConfigLoader::loadFromString(text, reloaded, rep));
		CHECK(reloaded.renderer.mode == RENDERER_GL07_D3D9EX);
		CHECK(nearF(reloaded.post.exposureEV, cfg.post.exposureEV));
		CHECK(reloaded.presetName.find('\n') == std::string::npos);
		CHECK(reloaded.presetName.find('\r') == std::string::npos);
		CHECK(reloaded.post.lutTexture.find('\n') == std::string::npos);
		CHECK(reloaded.post.lutTexture.find('\r') == std::string::npos);
	}

	// M7: atomic saveToFile leaves no .tmp behind and fails cleanly on bad paths
	{
		const std::string outPath = "/tmp/nextgen_config_atomic_test.cfg";
		const std::string tmpPath = outPath + ".tmp";
		NextGenConfig cfg;
		cfg.presetName = "atomic_ok";
		CHECK(NextGenConfigLoader::saveToFile(outPath, cfg));
		{
			std::ifstream checkTmp(tmpPath.c_str(), std::ios::in | std::ios::binary);
			CHECK(!checkTmp.is_open());
		}
		NextGenConfig loaded;
		LoadReport rep;
		CHECK(NextGenConfigLoader::loadFromFile(outPath, loaded, rep));
		CHECK(loaded.presetName == "atomic_ok");
		std::remove(outPath.c_str());

		CHECK(!NextGenConfigLoader::saveToFile("", cfg));
		CHECK(!NextGenConfigLoader::saveToFile("/tmp/nonexistent_dir_w5h1/test.cfg", cfg));
	}

	// M4: CR-only (\r) line endings
	{
		std::string crOnly =
			"[NextGen]\r"
			"presetName=cr_only_test\r"
			"[NextGen/PostProcessing]\r"
			"enableHdr=true\r"
			"exposureEV=1.5\r"
			"lutTexture=cr_lut.dds\r";
		NextGenConfig cfg;
		LoadReport rep;
		CHECK(NextGenConfigLoader::loadFromString(crOnly, cfg, rep));
		CHECK(rep.ok);
		CHECK(rep.keysUnknown == 0);
		CHECK(cfg.presetName == "cr_only_test");
		CHECK(cfg.post.enableHdr);
		CHECK(nearF(cfg.post.exposureEV, 1.5f));
		CHECK(cfg.post.lutTexture == "cr_lut.dds");
	}
}

void testWave51KillSwitches()
{
	// 1. INI parsing (canonical names)
	{
		std::string ini =
			"[NextGen/Renderer]\n"
			"enableFramePacingTelemetry=true\n"
			"targetFpsLimit=144\n"
			"[NextGen/PostProcessing]\n"
			"enableHalation=true\n"
			"[NextGen/AudioAnimation]\n"
			"audioLodEnabled=true\n"
			"audioVariationEnabled=true\n"
			"[NextGen/GameFeel]\n"
			"enableImpactFrames=true\n";

		NextGenConfig cfg;
		LoadReport rep;
		CHECK(NextGenConfigLoader::loadFromString(ini, cfg, rep));
		CHECK(rep.ok);
		CHECK(rep.keysUnknown == 0);
		CHECK(rep.valuesClamped == 0);
		CHECK(cfg.renderer.enableFramePacingTelemetry);
		CHECK(cfg.renderer.targetFpsLimit == 144);
		CHECK(cfg.post.enableHalation);
		CHECK(cfg.audioAnim.audioLodEnabled);
		CHECK(cfg.audioAnim.audioVariationEnabled);
		CHECK(cfg.gameFeel.enableImpactFrames);

		// Round-trip serialization
		std::string dumped = NextGenConfigLoader::serializeToString(cfg);
		NextGenConfig reloaded;
		LoadReport rep2;
		CHECK(NextGenConfigLoader::loadFromString(dumped, reloaded, rep2));
		CHECK(rep2.ok);
		CHECK(rep2.keysUnknown == 0);
		CHECK(rep2.valuesClamped == 0);
		CHECK(NextGenConfigLoader::computeDiffFlags(cfg, reloaded) == DIRTY_NONE);
		CHECK(reloaded.renderer.enableFramePacingTelemetry);
		CHECK(reloaded.renderer.targetFpsLimit == 144);
		CHECK(reloaded.post.enableHalation);
		CHECK(reloaded.audioAnim.audioLodEnabled);
		CHECK(reloaded.audioAnim.audioVariationEnabled);
		CHECK(reloaded.gameFeel.enableImpactFrames);
	}

	// 2. Clamping of targetFpsLimit to [0, 1000]
	{
		NextGenConfig cfg;
		LoadReport rep;
		CHECK(NextGenConfigLoader::loadFromString("[NextGen/Renderer]\ntargetFpsLimit=-5\n", cfg, rep));
		CHECK(rep.valuesClamped == 1);
		CHECK(cfg.renderer.targetFpsLimit == 0);

		LoadReport repHi;
		CHECK(NextGenConfigLoader::loadFromString("[NextGen/Renderer]\ntargetFpsLimit=2500\n", cfg, repHi));
		CHECK(repHi.valuesClamped == 1);
		CHECK(cfg.renderer.targetFpsLimit == 1000);

		LoadReport repMin;
		CHECK(NextGenConfigLoader::loadFromString("[NextGen/Renderer]\ntargetFpsLimit=0\n", cfg, repMin));
		CHECK(repMin.valuesClamped == 0);
		CHECK(cfg.renderer.targetFpsLimit == 0);

		LoadReport repMax;
		CHECK(NextGenConfigLoader::loadFromString("[NextGen/Renderer]\ntargetFpsLimit=1000\n", cfg, repMax));
		CHECK(repMax.valuesClamped == 0);
		CHECK(cfg.renderer.targetFpsLimit == 1000);
	}

	// 3. Aliases and case/separator-insensitive parsing
	{
		std::string ini =
			"[NextGen/Renderer]\n"
			"frame_pacing_telemetry=yes\n"
			"fps-limit=60\n"
			"[NextGen/PostProcessing]\n"
			"halation=on\n"
			"[NextGen/AudioAnimation]\n"
			"audio_lod=1\n"
			"audio-variation=true\n"
			"[NextGen/GameFeel]\n"
			"impact_frames=yes\n";
		NextGenConfig cfg;
		LoadReport rep;
		CHECK(NextGenConfigLoader::loadFromString(ini, cfg, rep));
		CHECK(rep.ok);
		CHECK(rep.keysUnknown == 0);
		CHECK(cfg.renderer.enableFramePacingTelemetry);
		CHECK(cfg.renderer.targetFpsLimit == 60);
		CHECK(cfg.post.enableHalation);
		CHECK(cfg.audioAnim.audioLodEnabled);
		CHECK(cfg.audioAnim.audioVariationEnabled);
		CHECK(cfg.gameFeel.enableImpactFrames);
	}

	// 4. Dirty flags (all live-reloadable, no DIRTY_REQUIRES_RESTART)
	{
		NextGenConfig base;
		NextGenConfigLoader::setDefaults(base);

		NextGenConfig m1 = base;
		m1.post.enableHalation = true;
		CHECK(NextGenConfigLoader::computeDiffFlags(base, m1) == DIRTY_POST_PROCESSING);

		NextGenConfig m2 = base;
		m2.gameFeel.enableImpactFrames = true;
		CHECK(NextGenConfigLoader::computeDiffFlags(base, m2) == DIRTY_GAME_FEEL);

		NextGenConfig m3 = base;
		m3.audioAnim.audioLodEnabled = true;
		CHECK(NextGenConfigLoader::computeDiffFlags(base, m3) == DIRTY_AUDIO_ANIMATION);

		NextGenConfig m4 = base;
		m4.audioAnim.audioVariationEnabled = true;
		CHECK(NextGenConfigLoader::computeDiffFlags(base, m4) == DIRTY_AUDIO_ANIMATION);

		NextGenConfig m5 = base;
		m5.renderer.enableFramePacingTelemetry = true;
		CHECK(NextGenConfigLoader::computeDiffFlags(base, m5) == DIRTY_RENDERER);

		NextGenConfig m6 = base;
		m6.renderer.targetFpsLimit = 120;
		CHECK(NextGenConfigLoader::computeDiffFlags(base, m6) == DIRTY_RENDERER);
	}
}

} // anonymous namespace

int main(int argc, char** argv)
{
	std::string presetDir = "presets";
	if (argc >= 2)
		presetDir = argv[1];

	testDefaults();
	testAllPresets(presetDir);
	testParserEdgeCases();
	testValidationAndCrossFieldGates();
	testRoundTripAndDiff(presetDir + "/nextgen_gl08_rtx4080.cfg");
	testLiveReloadWatcher();
	testOverlaySpec();
	testHardeningFindings();
	testWave51KillSwitches();

	if (g_failures == 0)
	{
		std::cout << "ALL_TESTS_PASSED\n";
		return 0;
	}
	std::cerr << "TEST_FAILURES: " << g_failures << "\n";
	return 1;
}

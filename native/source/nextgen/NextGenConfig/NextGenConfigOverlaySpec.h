// ======================================================================
//
// NextGenConfigOverlaySpec.h
//
// Declarative ImGui / Debug Overlay specification for SWG Next-Gen.
// Zero ImGui header dependency — pure VS2013 (v120) C++11 metadata table
// so the live runtime overlay (e.g. F10 toggle inside CuiIoWin / Present
// hook), CLI config validators, and preset editors all share one schema.
//
// Default overlay hotkeys:
//   - Toggle Overlay      : F10
//   - Force Config Reload : Ctrl+Shift+R
//   - Toggle Perf HUD     : F11
//   - Cycle Debug View    : Ctrl+F11
//
// ======================================================================

#ifndef INCLUDED_NextGenConfigOverlaySpec_H
#define INCLUDED_NextGenConfigOverlaySpec_H

#include "NextGenConfig.h"

namespace swg
{
namespace nextgen
{
namespace config
{

enum OverlayWidgetKind
{
	WIDGET_CHECKBOX = 0,
	WIDGET_SLIDER_FLOAT,
	WIDGET_SLIDER_INT,
	WIDGET_COMBO,
	WIDGET_TEXT_PATH,
	WIDGET_POW2_INT
};

enum OverlayTabId
{
	TAB_RENDERER = 0,
	TAB_POST_PROCESSING,
	TAB_SHADOWS_AO,
	TAB_ENV_WATER,
	TAB_AUDIO_ANIMATION,
	TAB_GAME_FEEL,
	TAB_GL08_VULKAN,
	TAB_TELEMETRY_DIAG,
	TAB_COUNT
};

struct OverlayControlSpec
{
	OverlayTabId      tab;
	const char*       section;
	const char*       key;
	const char*       label;
	const char*       tooltip;
	OverlayWidgetKind kind;
	float             minVal;
	float             maxVal;
	float             step;
	const char*       enumOptions; // pipe-delimited for WIDGET_COMBO
	int               wave;        // 1..4
	bool              requiresRestart;
	bool              gl08Only;
};

struct OverlayTelemetryMetricSpec
{
	const char* id;
	const char* label;
	const char* unit;
	const char* source;
};

struct OverlayHotkeySpec
{
	const char* action;
	const char* defaultBinding;
	const char* notes;
};

inline const char* getOverlayTabTitle(OverlayTabId tab)
{
	switch (tab)
	{
	case TAB_RENDERER:        return "Renderer";
	case TAB_POST_PROCESSING: return "HDR & Post";
	case TAB_SHADOWS_AO:      return "Shadows & AO";
	case TAB_ENV_WATER:       return "Sky & Water";
	case TAB_AUDIO_ANIMATION: return "Audio & Anim";
	case TAB_GAME_FEEL:       return "Game Feel";
	case TAB_GL08_VULKAN:     return "Vulkan gl08";
	case TAB_TELEMETRY_DIAG:  return "Telemetry";
	default:                  return "Unknown";
	}
}

inline const OverlayHotkeySpec* getOverlayHotkeys(size_t& outCount)
{
	static const OverlayHotkeySpec kHotkeys[] =
	{
		{ "toggle_overlay",      "F10",          "Open/close the Next-Gen ImGui configuration overlay" },
		{ "reload_config",       "Ctrl+Shift+R", "Invoke NextGenConfigWatcher::forceReload()" },
		{ "toggle_perf_hud",     "F11",          "Show compact frame time / draw call / VRAM HUD" },
		{ "cycle_debug_view",    "Ctrl+F11",     "Cycle off/albedo/normal/roughness/depth/ao/csm/bloom/motion" },
		{ "reset_to_preset",     "Ctrl+Shift+0", "Revert unsaved in-memory edits to the active preset file" }
	};
	outCount = sizeof(kHotkeys) / sizeof(kHotkeys[0]);
	return kHotkeys;
}

inline const OverlayTelemetryMetricSpec* getOverlayTelemetryMetrics(size_t& outCount)
{
	static const OverlayTelemetryMetricSpec kMetrics[] =
	{
		{ "frame_ms",           "Frame Time",         "ms",   "Graphics::present wall-clock delta" },
		{ "gpu_ms",             "GPU Time",           "ms",   "D3D9Ex timestamp query / VkQueryPool" },
		{ "draw_calls",         "Draw Calls",         "",     "gl07 / gl08 per-frame submission counter" },
		{ "instanced_batches",  "Instanced Batches",  "",     "Hardware instancing batch count" },
		{ "state_cache_hits",   "State Cache Hit %",  "%",    "gl07 SM3.0 state/shader cache" },
		{ "vram_mb",            "VRAM Used",          "MB",   "DXGI / VMA budget query" },
		{ "exposure_ev100",     "Adapted Exposure",   "EV",   "Auto-exposure 1x1 ping-pong readback" },
		{ "shadow_atlas_px",    "Shadow Atlas",       "px",   "Active CSM/RT shadow atlas dimension" },
		{ "audio_voices",       "Active Voices",      "",     "AudioNextGenBackend active sources" },
		{ "config_reload_cnt",  "Config Reloads",     "",     "NextGenConfigWatcher::getReloadCount()" },
		{ "gl08_abi_status",    "gl08 Core Status",   "",     "Gl08Shim::getCoreStatus()" }
	};
	outCount = sizeof(kMetrics) / sizeof(kMetrics[0]);
	return kMetrics;
}

inline const OverlayControlSpec* getOverlayControlSpecs(size_t& outCount)
{
	static const OverlayControlSpec kControls[] =
	{
		// Renderer
		{ TAB_RENDERER, "NextGen/Renderer", "rendererMode",              "Renderer Backend",        "gl07 (D3D9Ex SM3.0) or gl08 (Vulkan 1.3 via ABI firewall).", WIDGET_COMBO,        0.0f,    1.0f,    1.0f,   "gl07|gl08", 1, true,  false },
		{ TAB_RENDERER, "NextGen/Renderer", "uiScalingFactor",           "UI Scaling Factor",       "HiDPI multiplier applied to CuiManager layout.",             WIDGET_SLIDER_FLOAT, 0.5f,    4.0f,    0.05f,  0,           1, false, false },
		{ TAB_RENDERER, "NextGen/Renderer", "enableHardwareInstancing",  "Hardware Instancing",     "Batch static props/foliage via SM3.0/Vulkan instancing.",    WIDGET_CHECKBOX,     0.0f,    1.0f,    1.0f,   0,           1, true,  false },
		{ TAB_RENDERER, "NextGen/Renderer", "dynamicVertexBufferSizeMB", "Dynamic VB Size (MB)",    "Ring-buffered dynamic vertex buffer budget.",                WIDGET_SLIDER_INT,   8.0f,    1024.0f, 8.0f,   0,           1, true,  false },
		{ TAB_RENDERER, "NextGen/Renderer", "anisotropyLevel",           "Anisotropic Filtering",   "Max anisotropic filtering level (power of two).",            WIDGET_POW2_INT,     1.0f,    16.0f,   1.0f,   "1|2|4|8|16", 1, false, false },

		// HDR & Post-Processing
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "enableHdr",           "HDR Render Targets",      "Use TF_ABGR_16F HDR scene buffers.",                         WIDGET_CHECKBOX,     0.0f,    1.0f,     1.0f,   0,                      1, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "tonemapOperator",     "Tonemap Operator",        "HDR-to-SDR display mapping curve.",                          WIDGET_COMBO,        0.0f,    3.0f,     1.0f,   "none|aces|filmic|agx", 1, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "exposureEV",          "Exposure Bias (EV)",      "Manual EV compensation offset.",                             WIDGET_SLIDER_FLOAT, -8.0f,   8.0f,     0.05f,  0,                      1, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "autoExposure",        "Auto Exposure",           "Temporal log-luminance eye adaptation.",                     WIDGET_CHECKBOX,     0.0f,    1.0f,     1.0f,   0,                      1, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "enableBloom",         "HDR Bloom",               "Dual-Kawase HDR bloom pyramid.",                             WIDGET_CHECKBOX,     0.0f,    1.0f,     1.0f,   0,                      1, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "bloomIntensity",      "Bloom Intensity",         "Composite weight for bloom pyramid.",                        WIDGET_SLIDER_FLOAT, 0.0f,    4.0f,     0.01f,  0,                      1, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "bloomThreshold",      "Bloom Threshold",         "Soft-knee HDR luminance threshold.",                         WIDGET_SLIDER_FLOAT, 0.0f,    16.0f,    0.05f,  0,                      1, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "bloomKnee",           "Bloom Soft Knee",         "Transition width around bloom threshold.",                   WIDGET_SLIDER_FLOAT, 0.0f,    1.0f,     0.01f,  0,                      1, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "anamorphic",          "Anamorphic Bloom",        "Horizontal flare stretch for bright specular peaks.",        WIDGET_CHECKBOX,     0.0f,    1.0f,     1.0f,   0,                      2, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "lutTexture",          "Color LUT Texture",       "Optional 3D/strip LUT resource path.",                       WIDGET_TEXT_PATH,    0.0f,    0.0f,     0.0f,   0,                      2, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "aaMode",              "Anti-Aliasing / Upscaler","DLSS/FSR3/XeSS require rendererMode=gl08.",                 WIDGET_COMBO,        0.0f,    6.0f,     1.0f,   "off|fxaa|smaa|taa|dlss|fsr3|xess", 2, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "enableDof",           "Depth of Field",          "Thin-lens CoC bokeh DoF pass.",                              WIDGET_CHECKBOX,     0.0f,    1.0f,     1.0f,   0,                      2, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "dofFocusDist",        "DoF Focus Distance (m)",  "Focus plane distance in meters.",                            WIDGET_SLIDER_FLOAT, 0.25f,   2000.0f,  0.5f,   0,                      2, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "dofFStop",            "DoF Aperture (f-stop)",   "Lower values produce stronger background blur.",             WIDGET_SLIDER_FLOAT, 0.95f,   22.0f,    0.1f,   0,                      2, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "enableCas",           "Sharpening (CAS)",        "Contrast-Adaptive Sharpening pass.",                         WIDGET_CHECKBOX,     0.0f,    1.0f,     1.0f,   0,                      1, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "casStrength",         "CAS Strength",            "Sharpening factor in [0, 1].",                               WIDGET_SLIDER_FLOAT, 0.0f,    1.0f,     0.01f,  0,                      1, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "vignetteStrength",    "Vignette Strength",       "Subtle radial corner darkening.",                            WIDGET_SLIDER_FLOAT, 0.0f,    1.0f,     0.01f,  0,                      1, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "whiteBalanceKelvin",  "White Balance (K)",       "Color temperature adaptation (6500K neutral).",              WIDGET_SLIDER_FLOAT, 2000.0f, 12000.0f, 50.0f,  0,                      2, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "filmGrain",           "Film Grain",              "Subtle post-tonemap grain amount.",                          WIDGET_SLIDER_FLOAT, 0.0f,    1.0f,     0.01f,  0,                      2, false, false },
		{ TAB_POST_PROCESSING, "NextGen/PostProcessing", "chromaticAberration", "Chromatic Aberration",    "Subtle edge RGB dispersion.",                                WIDGET_SLIDER_FLOAT, 0.0f,    1.0f,     0.01f,  0,                      2, false, false },

		// Shadows & AO
		{ TAB_SHADOWS_AO, "NextGen/ShadowsAO", "shadowMode",      "Shadow Mode",        "off/classic/csm/rt (rt requires gl08).",           WIDGET_COMBO,        0.0f,   3.0f,    1.0f,  "off|classic|csm|rt",   2, false, false },
		{ TAB_SHADOWS_AO, "NextGen/ShadowsAO", "shadowAtlasSize", "Shadow Atlas Size",  "Shadow map resolution (power of two).",            WIDGET_POW2_INT,     512.0f, 8192.0f, 512.0f, "512|1024|2048|4096|8192", 2, true,  false },
		{ TAB_SHADOWS_AO, "NextGen/ShadowsAO", "csmCascadeCount", "CSM Cascade Count",  "Number of directional shadow cascades (1..4).",    WIDGET_SLIDER_INT,   1.0f,   4.0f,    1.0f,  0,                      2, false, false },
		{ TAB_SHADOWS_AO, "NextGen/ShadowsAO", "csmMaxDistance",  "CSM Max Distance",   "Far split distance in meters.",                    WIDGET_SLIDER_FLOAT, 20.0f,  2000.0f, 5.0f,  0,                      2, false, false },
		{ TAB_SHADOWS_AO, "NextGen/ShadowsAO", "pcss",            "Soft Shadows (PCSS)","Percentage-Closer Soft Shadows penumbra filter.",  WIDGET_CHECKBOX,     0.0f,   1.0f,    1.0f,  0,                      2, false, false },
		{ TAB_SHADOWS_AO, "NextGen/ShadowsAO", "contactShadows",  "Contact Shadows",    "Screen-space micro-detail shadows.",               WIDGET_CHECKBOX,     0.0f,   1.0f,    1.0f,  0,                      2, false, false },
		{ TAB_SHADOWS_AO, "NextGen/ShadowsAO", "cloudShadows",    "Cloud Shadows",      "Projected drifting cloud shadow map on terrain.",  WIDGET_CHECKBOX,     0.0f,   1.0f,    1.0f,  0,                      2, false, false },
		{ TAB_SHADOWS_AO, "NextGen/ShadowsAO", "aoMode",          "AO Mode",            "off/ssao/gtao/rtao (rtao requires gl08).",         WIDGET_COMBO,        0.0f,   3.0f,    1.0f,  "off|ssao|gtao|rtao",   2, false, false },
		{ TAB_SHADOWS_AO, "NextGen/ShadowsAO", "aoIntensity",     "AO Intensity",       "Darkening strength for ambient occlusion.",        WIDGET_SLIDER_FLOAT, 0.0f,   3.0f,    0.05f, 0,                      2, false, false },
		{ TAB_SHADOWS_AO, "NextGen/ShadowsAO", "aoRadius",        "AO Radius (m)",      "World-space sampling radius in meters.",           WIDGET_SLIDER_FLOAT, 0.05f,  10.0f,   0.05f, 0,                      2, false, false },

		// Reflections, Sky & Water
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "ssrMode",                "Screen-Space Reflections", "off/basic/hiz/rt (rt requires gl08).",        WIDGET_COMBO,    0.0f, 3.0f, 1.0f, "off|basic|hiz|rt", 2, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "boxProjectedProbes",     "Box-Projected Probes",     "Parallax-corrected interior/local cubemaps.", WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  2, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "planarWaterReflections", "Planar Water Reflections", "Mirror reflection pass for water bodies.",    WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  2, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "physicalSky",            "Physical Sky Atmosphere",  "Rayleigh/Mie atmospheric scattering dome.",   WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  2, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "volumetricFog",          "Volumetric Fog",           "Height & scattering-aware distance fog.",     WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  2, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "godRays",                "God Rays (Light Shafts)",  "Screen-space crepuscular sun shafts.",        WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  2, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "gerstnerWaves",          "Gerstner Water Waves",     "Vertex-displaced directional wave spectrum.", WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  2, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "waterCaustics",          "Water Caustics",           "Projected animated underwater caustics.",     WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  2, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "waterRefraction",        "Water Refraction",         "Depth-tinted underwater refraction pass.",    WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  2, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "wetness",                "Surface Wetness",          "Rain-driven roughness/albedo darkening.",     WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  3, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "snowAccumulation",       "Snow Accumulation",        "Up-vector snow accumulation shader blend.",   WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  3, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "enableFoliageWind",      "Foliage Wind",             "Procedural wind sway for grass and flora.",   WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  3, false, false },
		{ TAB_ENV_WATER, "NextGen/EnvironmentWater", "enableProjectedDecals",  "Projected Decals",         "Screen-space/terrain projected combat decals.",WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                  3, false, false },

		// Audio & Animation
		{ TAB_AUDIO_ANIMATION, "NextGen/AudioAnimation", "audioBackend",      "Audio Backend",       "legacy (Miles) or openal_steam (x64 native).", WIDGET_COMBO,    0.0f, 1.0f, 1.0f, "legacy|openal_steam", 3, true,  false },
		{ TAB_AUDIO_ANIMATION, "NextGen/AudioAnimation", "hrtf",              "HRTF Spatial Audio",  "OpenAL Soft HRTF binaural panning.",           WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                     3, false, false },
		{ TAB_AUDIO_ANIMATION, "NextGen/AudioAnimation", "convolutionReverb", "Convolution Reverb",  "Steam Audio acoustic room reverb.",            WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                     3, false, false },
		{ TAB_AUDIO_ANIMATION, "NextGen/AudioAnimation", "doppler",           "Doppler Shift",       "Velocity-based doppler pitch shift.",          WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                     3, false, false },
		{ TAB_AUDIO_ANIMATION, "NextGen/AudioAnimation", "footIk",            "Foot IK Solver",      "Terrain-conforming bipedal foot placement.",  WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                     3, false, false },
		{ TAB_AUDIO_ANIMATION, "NextGen/AudioAnimation", "secondaryMotion",   "Secondary Motion",    "Spring-damped capes, hair, lekku, accessories.",WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                     3, false, false },
		{ TAB_AUDIO_ANIMATION, "NextGen/AudioAnimation", "cpuCloth",          "CPU Cloth Simulation","Verlet/XPBD cosmetic cloth solver.",           WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                     3, false, false },
		{ TAB_AUDIO_ANIMATION, "NextGen/AudioAnimation", "cosmeticRagdoll",   "Cosmetic Ragdoll",    "Client-only ragdoll impulse on death.",        WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                     3, false, false },
		{ TAB_AUDIO_ANIMATION, "NextGen/AudioAnimation", "dynamicMorphs",     "Dynamic Morphs",      "Facial expression & blink morph blending.",    WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                     3, false, false },
		{ TAB_AUDIO_ANIMATION, "NextGen/AudioAnimation", "eyeSkinShaders",    "Eye & Skin Shaders",  "Subsurface-inspired skin & cornea specular.",  WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,                     3, false, false },

		// Game Feel
		{ TAB_GAME_FEEL, "NextGen/GameFeel", "traumaShake",          "Trauma Camera Shake",  "Non-linear trauma^2 Perlin rotational shake.", WIDGET_CHECKBOX,     0.0f, 1.0f, 1.0f,  0, 3, false, false },
		{ TAB_GAME_FEEL, "NextGen/GameFeel", "traumaShakeIntensity", "Shake Intensity",      "Global multiplier for trauma shake amplitude.",WIDGET_SLIDER_FLOAT, 0.0f, 2.0f, 0.05f, 0, 3, false, false },
		{ TAB_GAME_FEEL, "NextGen/GameFeel", "cameraLag",            "Camera Follow Lag",    "Critically-damped position/yaw/pitch smooth.", WIDGET_CHECKBOX,     0.0f, 1.0f, 1.0f,  0, 3, false, false },
		{ TAB_GAME_FEEL, "NextGen/GameFeel", "cameraLookAhead",      "Camera Look-Ahead",    "Velocity & combat-target bounded lead.",       WIDGET_CHECKBOX,     0.0f, 1.0f, 1.0f,  0, 3, false, false },
		{ TAB_GAME_FEEL, "NextGen/GameFeel", "cosmeticHitStop",      "Cosmetic Hit-Stop",    "Visual-only 2-4 frame alter() freeze.",        WIDGET_CHECKBOX,     0.0f, 1.0f, 1.0f,  0, 3, false, false },
		{ TAB_GAME_FEEL, "NextGen/GameFeel", "xinputRumble",         "XInput Haptics",       "Controller rumble feedback envelopes.",        WIDGET_CHECKBOX,     0.0f, 1.0f, 1.0f,  0, 3, false, false },

		// Vulkan gl08 RT / Compute
		{ TAB_GL08_VULKAN, "NextGen/Gl08Vulkan", "clusteredLighting", "Clustered Lighting", "Compute-culled 3D light clusters.",                WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,               4, false, true },
		{ TAB_GL08_VULKAN, "NextGen/Gl08Vulkan", "volumetricClouds",  "Volumetric Clouds",  "Raymarched multi-layer volumetric cloud dome.",    WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,               4, false, true },
		{ TAB_GL08_VULKAN, "NextGen/Gl08Vulkan", "froxelFog",         "Froxel Fog",         "Compute froxel volumetric scattering grid.",       WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,               4, false, true },
		{ TAB_GL08_VULKAN, "NextGen/Gl08Vulkan", "fftOcean",          "FFT Ocean",          "GPU compute Phillips/JONSWAP ocean simulation.",   WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,               4, false, true },
		{ TAB_GL08_VULKAN, "NextGen/Gl08Vulkan", "rtShadows",         "RT Shadows",         "VK_KHR_ray_query inline ray-traced sun shadows.",  WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,               4, false, true },
		{ TAB_GL08_VULKAN, "NextGen/Gl08Vulkan", "rtReflections",     "RT Reflections",     "VK_KHR_ray_query glossy/mirror reflections.",      WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,               4, false, true },
		{ TAB_GL08_VULKAN, "NextGen/Gl08Vulkan", "ddgi",              "DDGI Global Illum.", "Dynamic diffuse global illumination probe grid.",  WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,               4, false, true },
		{ TAB_GL08_VULKAN, "NextGen/Gl08Vulkan", "nrd",               "NRD Denoiser",       "NVIDIA Real-Time Denoiser for RT passes.",         WIDGET_CHECKBOX, 0.0f, 1.0f, 1.0f, 0,               4, false, true },
		{ TAB_GL08_VULKAN, "NextGen/Gl08Vulkan", "frameGen",          "Frame Generation",   "Optical-flow / motion-vector frame interpolation.",WIDGET_COMBO,    0.0f, 2.0f, 1.0f, "off|dlss|fsr3", 4, false, true }
	};
	outCount = sizeof(kControls) / sizeof(kControls[0]);
	return kControls;
}

} // namespace config
} // namespace nextgen
} // namespace swg

#endif // INCLUDED_NextGenConfigOverlaySpec_H

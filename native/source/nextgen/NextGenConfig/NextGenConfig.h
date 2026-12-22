// ======================================================================
//
// NextGenConfig.h
//
// Unified runtime configuration, INI parser, validator, serializer,
// diff tracker, and live-reload watcher covering all 4 SWG Next-Gen waves:
//   - Renderer (gl07 D3D9Ex / gl08 Vulkan 1.3), UI scaling, instancing
//   - HDR / Tonemap / Bloom / AA / DoF / Color Grading
//   - Shadows & Ambient Occlusion
//   - Reflections, Physical Sky, Fog, Water & Weather Surfaces
//   - Audio (Legacy / OpenAL Soft + Steam Audio) & Skeleton/Shader Animation
//   - Game Feel (Trauma Shake, Camera Dynamics, Cosmetic Hit-Stop, Haptics)
//   - Vulkan gl08 Compute & Hardware Ray Tracing (VK_KHR_ray_query, DDGI, NRD)
//
// Strict VS2013 (v120) / C++11 compatible. Zero external dependencies.
// Compatible with SWG `user.cfg`-style INI sections and standalone presets.
//
// ======================================================================

#ifndef INCLUDED_NextGenConfig_H
#define INCLUDED_NextGenConfig_H

#include <stdint.h>
#include <stddef.h>
#include <string>
#include <vector>

namespace swg
{
namespace nextgen
{
namespace config
{

// ======================================================================
// Schema version & bitmask dirty flags for targeted subsystem reload
// ======================================================================

enum ConfigConstants
{
	NEXTGEN_CONFIG_SCHEMA_VERSION = 1,
	NEXTGEN_CONFIG_MAX_CALLBACKS  = 32
};

enum ConfigDirtyFlags
{
	DIRTY_NONE             = 0,
	DIRTY_RENDERER         = (1u << 0),
	DIRTY_POST_PROCESSING  = (1u << 1),
	DIRTY_SHADOWS_AO       = (1u << 2),
	DIRTY_ENV_WATER        = (1u << 3),
	DIRTY_AUDIO_ANIMATION  = (1u << 4),
	DIRTY_GAME_FEEL        = (1u << 5),
	DIRTY_GL08_VULKAN      = (1u << 6),
	DIRTY_REQUIRES_RESTART = (1u << 16),
	DIRTY_ALL              = DIRTY_RENDERER
	                       | DIRTY_POST_PROCESSING
	                       | DIRTY_SHADOWS_AO
	                       | DIRTY_ENV_WATER
	                       | DIRTY_AUDIO_ANIMATION
	                       | DIRTY_GAME_FEEL
	                       | DIRTY_GL08_VULKAN
};

// ======================================================================
// Strongly-typed enums for all config domains
// ======================================================================

enum RendererMode
{
	RENDERER_GL07_D3D9EX = 0, // gl07_r.dll (D3D9Ex SM3.0)
	RENDERER_GL08_VULKAN = 1  // gl08_r.dll -> gl08_core.dll (Vulkan 1.3)
};

enum TonemapOperator
{
	TONEMAP_NONE   = 0,
	TONEMAP_ACES   = 1,
	TONEMAP_FILMIC = 2,
	TONEMAP_AGX    = 3
};

enum AntiAliasingMode
{
	AA_OFF  = 0,
	AA_FXAA = 1,
	AA_SMAA = 2,
	AA_TAA  = 3,
	AA_DLSS = 4,
	AA_FSR3 = 5,
	AA_XESS = 6
};

enum ShadowMode
{
	SHADOW_OFF     = 0,
	SHADOW_CLASSIC = 1,
	SHADOW_CSM     = 2,
	SHADOW_RT      = 3
};

enum AoMode
{
	AO_OFF  = 0,
	AO_SSAO = 1,
	AO_GTAO = 2,
	AO_RTAO = 3
};

enum SsrMode
{
	SSR_OFF   = 0,
	SSR_BASIC = 1,
	SSR_HIZ   = 2,
	SSR_RT    = 3
};

enum AudioBackendMode
{
	AUDIO_LEGACY       = 0,
	AUDIO_OPENAL_STEAM = 1
};

enum FrameGenMode
{
	FRAMEGEN_OFF      = 0,
	FRAMEGEN_DLSS_FG  = 1,
	FRAMEGEN_FSR3_FG  = 2
};

// ======================================================================
// Per-domain config POD-friendly structs
// ======================================================================

struct RendererConfig
{
	RendererMode mode;
	float        uiScalingFactor;
	bool         enableHardwareInstancing;
	int          dynamicVertexBufferSizeMB;
	int          anisotropyLevel;
	bool         enableFramePacingTelemetry;
	int          targetFpsLimit;

	RendererConfig()
		: mode(RENDERER_GL07_D3D9EX)
		, uiScalingFactor(1.0f)
		, enableHardwareInstancing(true)
		, dynamicVertexBufferSizeMB(64)
		, anisotropyLevel(16)
		, enableFramePacingTelemetry(false)
		, targetFpsLimit(0)
	{
	}
};

struct PostProcessingConfig
{
	bool             enableHdr;
	TonemapOperator  tonemapOperator;
	float            exposureEV;
	bool             autoExposure;
	bool             enableBloom;
	float            bloomIntensity;
	float            bloomThreshold;
	float            bloomKnee;
	bool             anamorphic;
	std::string      lutTexture;
	AntiAliasingMode aaMode;
	bool             enableDof;
	float            dofFocusDist;
	float            dofFStop;
	bool             enableCas;
	float            casStrength;
	float            vignetteStrength;
	float            whiteBalanceKelvin;
	float            filmGrain;
	float            chromaticAberration;
	bool             enableHalation;

	PostProcessingConfig()
		: enableHdr(true)
		, tonemapOperator(TONEMAP_ACES)
		, exposureEV(0.0f)
		, autoExposure(true)
		, enableBloom(true)
		, bloomIntensity(0.35f)
		, bloomThreshold(1.0f)
		, bloomKnee(0.5f)
		, anamorphic(false)
		, lutTexture("")
		, aaMode(AA_SMAA)
		, enableDof(false)
		, dofFocusDist(20.0f)
		, dofFStop(2.8f)
		, enableCas(true)
		, casStrength(0.35f)
		, vignetteStrength(0.15f)
		, whiteBalanceKelvin(6500.0f)
		, filmGrain(0.0f)
		, chromaticAberration(0.0f)
		, enableHalation(false)
	{
	}
};

struct ShadowsAoConfig
{
	ShadowMode shadowMode;
	int        shadowAtlasSize;
	int        csmCascadeCount;
	float      csmMaxDistance;
	bool       pcss;
	bool       contactShadows;
	bool       cloudShadows;
	AoMode     aoMode;
	float      aoIntensity;
	float      aoRadius;

	ShadowsAoConfig()
		: shadowMode(SHADOW_CSM)
		, shadowAtlasSize(2048)
		, csmCascadeCount(3)
		, csmMaxDistance(180.0f)
		, pcss(false)
		, contactShadows(false)
		, cloudShadows(true)
		, aoMode(AO_SSAO)
		, aoIntensity(1.0f)
		, aoRadius(0.75f)
	{
	}
};

struct EnvironmentWaterConfig
{
	SsrMode ssrMode;
	bool    boxProjectedProbes;
	bool    planarWaterReflections;
	bool    physicalSky;
	bool    volumetricFog;
	bool    godRays;
	bool    gerstnerWaves;
	bool    waterCaustics;
	bool    waterRefraction;
	bool    wetness;
	bool    snowAccumulation;
	bool    enableFoliageWind;
	bool    enableProjectedDecals;

	EnvironmentWaterConfig()
		: ssrMode(SSR_OFF)
		, boxProjectedProbes(false)
		, planarWaterReflections(true)
		, physicalSky(true)
		, volumetricFog(false)
		, godRays(false)
		, gerstnerWaves(false)
		, waterCaustics(false)
		, waterRefraction(false)
		, wetness(false)
		, snowAccumulation(false)
		, enableFoliageWind(false)
		, enableProjectedDecals(false)
	{
	}
};

struct AudioAnimationConfig
{
	AudioBackendMode audioBackend;
	bool             hrtf;
	bool             convolutionReverb;
	bool             doppler;
	bool             footIk;
	bool             secondaryMotion;
	bool             cpuCloth;
	bool             cosmeticRagdoll;
	bool             dynamicMorphs;
	bool             eyeSkinShaders;
	bool             audioLodEnabled;
	bool             audioVariationEnabled;

	AudioAnimationConfig()
		: audioBackend(AUDIO_LEGACY)
		, hrtf(false)
		, convolutionReverb(false)
		, doppler(false)
		, footIk(false)
		, secondaryMotion(false)
		, cpuCloth(false)
		, cosmeticRagdoll(false)
		, dynamicMorphs(false)
		, eyeSkinShaders(false)
		, audioLodEnabled(false)
		, audioVariationEnabled(false)
	{
	}
};

struct GameFeelConfig
{
	bool  traumaShake;
	float traumaShakeIntensity;
	bool  cameraLag;
	bool  cameraLookAhead;
	bool  cosmeticHitStop;
	bool  xinputRumble;
	bool  enableImpactFrames;

	GameFeelConfig()
		: traumaShake(false)
		, traumaShakeIntensity(1.0f)
		, cameraLag(false)
		, cameraLookAhead(false)
		, cosmeticHitStop(false)
		, xinputRumble(false)
		, enableImpactFrames(false)
	{
	}
};

struct Gl08VulkanConfig
{
	bool         clusteredLighting;
	bool         volumetricClouds;
	bool         froxelFog;
	bool         fftOcean;
	bool         rtShadows;
	bool         rtReflections;
	bool         ddgi;
	bool         nrd;
	FrameGenMode frameGen;

	Gl08VulkanConfig()
		: clusteredLighting(false)
		, volumetricClouds(false)
		, froxelFog(false)
		, fftOcean(false)
		, rtShadows(false)
		, rtReflections(false)
		, ddgi(false)
		, nrd(false)
		, frameGen(FRAMEGEN_OFF)
	{
	}
};

// ======================================================================
// Master unified config struct
// ======================================================================

struct NextGenConfig
{
	uint32_t               schemaVersion;
	std::string            presetName;
	RendererConfig         renderer;
	PostProcessingConfig   post;
	ShadowsAoConfig        shadowsAo;
	EnvironmentWaterConfig envWater;
	AudioAnimationConfig   audioAnim;
	GameFeelConfig         gameFeel;
	Gl08VulkanConfig       gl08;

	NextGenConfig()
		: schemaVersion(NEXTGEN_CONFIG_SCHEMA_VERSION)
		, presetName("default")
	{
	}
};

// ======================================================================
// Diagnostics report for parsing, validation, and reload operations
// ======================================================================

struct ConfigDiagnostic
{
	int         lineNumber;
	bool        isError;
	std::string section;
	std::string key;
	std::string message;

	ConfigDiagnostic()
		: lineNumber(0)
		, isError(false)
	{
	}

	ConfigDiagnostic(int line, bool err, const std::string& sec, const std::string& k, const std::string& msg)
		: lineNumber(line)
		, isError(err)
		, section(sec)
		, key(k)
		, message(msg)
	{
	}
};

struct LoadReport
{
	bool                          ok;
	size_t                        keysApplied;
	size_t                        keysUnknown;
	size_t                        valuesClamped;
	uint64_t                      contentHash;
	std::vector<ConfigDiagnostic> diagnostics;

	LoadReport()
		: ok(false)
		, keysApplied(0)
		, keysUnknown(0)
		, valuesClamped(0)
		, contentHash(0)
	{
	}
};

// ======================================================================
// Enum <-> string conversion helpers
// ======================================================================

const char* rendererModeToString(RendererMode v);
bool        parseRendererMode(const std::string& s, RendererMode& out);

const char* tonemapOperatorToString(TonemapOperator v);
bool        parseTonemapOperator(const std::string& s, TonemapOperator& out);

const char* antiAliasingModeToString(AntiAliasingMode v);
bool        parseAntiAliasingMode(const std::string& s, AntiAliasingMode& out);

const char* shadowModeToString(ShadowMode v);
bool        parseShadowMode(const std::string& s, ShadowMode& out);

const char* aoModeToString(AoMode v);
bool        parseAoMode(const std::string& s, AoMode& out);

const char* ssrModeToString(SsrMode v);
bool        parseSsrMode(const std::string& s, SsrMode& out);

const char* audioBackendModeToString(AudioBackendMode v);
bool        parseAudioBackendMode(const std::string& s, AudioBackendMode& out);

const char* frameGenModeToString(FrameGenMode v);
bool        parseFrameGenMode(const std::string& s, FrameGenMode& out);

// ======================================================================
// Core loader / validator / serializer / differ
// ======================================================================

class NextGenConfigLoader
{
public:
	static void        setDefaults(NextGenConfig& outConfig);
	static uint64_t    computeFnv1a64(const char* data, size_t length);

	// Parses INI content into outConfig.
	// If preserveExisting is false, outConfig is reset to defaults first.
	// Supports:
	//   - Standard sections: [NextGen], [NextGen/Renderer],
	//     [NextGen/PostProcessing], [NextGen/ShadowsAO],
	//     [NextGen/EnvironmentWater], [NextGen/AudioAnimation],
	//     [NextGen/GameFeel], [NextGen/Gl08Vulkan]
	//   - SWG interop aliases: [ClientGraphics/PostProcessing],
	//     [ClientGraphics], [ClientUserInterface], [ClientAudio]
	//   - Flat keys without section headers (treated as [NextGen])
	//   - Comments starting with ';' or '#' (including inline after whitespace)
	//   - UTF-8 BOM, CRLF/LF/CR endings, quoted string values
	//   - Boolean forms: true/false, 1/0, yes/no, on/off (case-insensitive)
	//   - Key-name aliases from W1-14 (e.g. enableAutoExposure, enableAnamorphic)
	static bool loadFromString(const std::string& iniText,
	                           NextGenConfig& outConfig,
	                           LoadReport& outReport,
	                           bool preserveExisting = false);

	static bool loadFromFile(const std::string& filePath,
	                         NextGenConfig& outConfig,
	                         LoadReport& outReport,
	                         bool preserveExisting = false);

	// Clamps numeric ranges and enforces cross-field safety rules
	// (e.g., disables RT/Vulkan-only toggles when renderer mode is gl07,
	// forces shadowAtlasSize to a power-of-two in [512, 8192], etc.).
	static size_t validateAndClamp(NextGenConfig& config,
	                               std::vector<ConfigDiagnostic>& outDiagnostics);

	static uint32_t computeDiffFlags(const NextGenConfig& prev,
	                                 const NextGenConfig& next);

	static std::string serializeToString(const NextGenConfig& config);
	static bool        saveToFile(const std::string& filePath,
	                              const NextGenConfig& config);
};

// ======================================================================
// Live-reload file watcher & callback dispatcher
// ======================================================================

typedef void (*ConfigReloadCallback)(const NextGenConfig& config,
                                     uint32_t dirtyFlags,
                                     void* userData);

struct CallbackEntry
{
	ConfigReloadCallback fn;
	void*                userData;

	CallbackEntry() : fn(0), userData(0) {}
};

class NextGenConfigWatcher
{
public:
	NextGenConfigWatcher();

	// Starts watching filePath and immediately loads it if present.
	// Returns true if the initial load succeeded.
	bool attach(const std::string& filePath, LoadReport* outInitialReport = 0);
	void detach();

	bool isAttached() const;
	const std::string& getFilePath() const;

	const NextGenConfig& getConfig() const;
	NextGenConfig&       getMutableConfig();

	uint32_t getLastDirtyFlags() const;
	uint32_t getReloadCount() const;
	uint64_t getLastContentHash() const;

	// Polls disk at most once every pollIntervalSeconds (accumulates dt).
	// On file change, parses into a staging config; commits atomically and
	// invokes listeners only when load succeeds. Returns true if reloaded.
	bool poll(float dt, float pollIntervalSeconds = 0.5f, LoadReport* outReport = 0);

	// Forces an immediate reload attempt regardless of mtime/hash.
	bool forceReload(LoadReport* outReport = 0);

	// Applies an in-memory config edit (e.g. from ImGui overlay), validates,
	// computes dirty flags, and notifies listeners.
	uint32_t applyInMemory(const NextGenConfig& nextConfig,
	                       std::vector<ConfigDiagnostic>* outDiagnostics = 0);

	bool addListener(ConfigReloadCallback fn, void* userData);
	void removeListener(ConfigReloadCallback fn, void* userData);
	void clearListeners();

private:
	struct FileStamp
	{
		bool     exists;
		uint64_t mtime;
		uint64_t size;

		FileStamp() : exists(false), mtime(0), size(0) {}
	};

	static bool queryFileStamp(const std::string& path, FileStamp& outStamp);
	void        notifyListeners(uint32_t dirtyFlags);

	std::string   m_filePath;
	bool          m_attached;
	NextGenConfig m_config;
	FileStamp     m_lastStamp;
	uint64_t      m_lastHash;
	float         m_pollAccum;
	uint32_t      m_lastDirtyFlags;
	uint32_t      m_reloadCount;
	CallbackEntry m_listeners[NEXTGEN_CONFIG_MAX_CALLBACKS];
	size_t        m_listenerCount;
};

} // namespace config
} // namespace nextgen
} // namespace swg

#endif // INCLUDED_NextGenConfig_H

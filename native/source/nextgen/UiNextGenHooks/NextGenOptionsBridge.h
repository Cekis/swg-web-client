// ======================================================================
//
// NextGenOptionsBridge.h
//
// Standalone, VS2013 (v120) / C++11 clean options bridge connecting
// SWG's SwgCuiOptGraphics UI page to Next-Gen presets, toggles,
// validation/clamping, dirty-flag dispatch, and INI persistence.
//
// Key & section names align 1:1 with:
//   - src/nextgen/NextGenConfig/NextGenConfig.h/.cpp (W2-16)
//   - ClientGraphics/PostProcessing aliases (W1-14)
//   - ClientUserInterface/uiScalingFactor (W1-12 / W2-02)
//   - WorldFxNextGen extension keys: enableFoliageWind, enableProjectedDecals
//
// Zero external dependencies. Zero SWG engine headers required.
// Safe to compile standalone or drop into swgClientUserInterface (Wave 3).
//
// ======================================================================

#ifndef INCLUDED_NextGenOptionsBridge_H
#define INCLUDED_NextGenOptionsBridge_H

#include <stddef.h>
#include <stdint.h>
#include <string>
#include <vector>

namespace swg
{
namespace nextgen
{
namespace uihooks
{

// ======================================================================
// Constants & exact INI section/key names (aligned with W2-16 NextGenConfig)
// ======================================================================

enum BridgeConstants
{
	BRIDGE_SCHEMA_VERSION = 1,
	BRIDGE_MAX_LISTENERS  = 16
};

struct NextGenIniKeys
{
	static const char* const kDefaultConfigFile;

	// Sections
	static const char* const kSecMeta;
	static const char* const kSecRenderer;
	static const char* const kSecPostProcessing;
	static const char* const kSecShadowsAo;
	static const char* const kSecEnvWater;
	static const char* const kSecAudioAnim;
	static const char* const kSecGameFeel;
	static const char* const kSecGl08Vulkan;

	// [NextGen]
	static const char* const kSchemaVersion;
	static const char* const kPresetName;

	// [NextGen/Renderer]
	static const char* const kRendererMode;
	static const char* const kUiScalingFactor;
	static const char* const kEnableHardwareInstancing;
	static const char* const kDynamicVertexBufferSizeMB;
	static const char* const kAnisotropyLevel;

	// [NextGen/PostProcessing]
	static const char* const kEnableHdr;
	static const char* const kTonemapOperator;
	static const char* const kExposureEV;
	static const char* const kAutoExposure;
	static const char* const kEnableBloom;
	static const char* const kBloomIntensity;
	static const char* const kBloomThreshold;
	static const char* const kBloomKnee;
	static const char* const kAnamorphic;
	static const char* const kLutTexture;
	static const char* const kAaMode;
	static const char* const kEnableDof;
	static const char* const kDofFocusDist;
	static const char* const kDofFStop;
	static const char* const kEnableCas;
	static const char* const kCasStrength;
	static const char* const kVignetteStrength;
	static const char* const kWhiteBalanceKelvin;
	static const char* const kFilmGrain;
	static const char* const kChromaticAberration;

	// [NextGen/ShadowsAO]
	static const char* const kShadowMode;
	static const char* const kShadowAtlasSize;
	static const char* const kCsmCascadeCount;
	static const char* const kCsmMaxDistance;
	static const char* const kPcss;
	static const char* const kContactShadows;
	static const char* const kCloudShadows;
	static const char* const kAoMode;
	static const char* const kAoIntensity;
	static const char* const kAoRadius;

	// [NextGen/EnvironmentWater]
	static const char* const kSsrMode;
	static const char* const kBoxProjectedProbes;
	static const char* const kPlanarWaterReflections;
	static const char* const kPhysicalSky;
	static const char* const kVolumetricFog;
	static const char* const kGodRays;
	static const char* const kGerstnerWaves;
	static const char* const kWaterCaustics;
	static const char* const kWaterRefraction;
	static const char* const kWetness;
	static const char* const kSnowAccumulation;
	// Wave 3 extension keys (not yet in W2-16 NextGenConfig; preserved verbatim)
	static const char* const kEnableFoliageWind;
	static const char* const kEnableProjectedDecals;

	// [NextGen/AudioAnimation]
	static const char* const kAudioBackend;
	static const char* const kHrtf;
	static const char* const kConvolutionReverb;
	static const char* const kDoppler;
	static const char* const kFootIk;
	static const char* const kSecondaryMotion;
	static const char* const kCpuCloth;
	static const char* const kCosmeticRagdoll;
	static const char* const kDynamicMorphs;
	static const char* const kEyeSkinShaders;

	// [NextGen/GameFeel]
	static const char* const kTraumaShake;
	static const char* const kTraumaShakeIntensity;
	static const char* const kCameraLag;
	static const char* const kCameraLookAhead;
	static const char* const kCosmeticHitStop;
	static const char* const kXInputRumble;

	// [NextGen/Gl08Vulkan]
	static const char* const kClusteredLighting;
	static const char* const kVolumetricClouds;
	static const char* const kFroxelFog;
	static const char* const kFftOcean;
	static const char* const kRtShadows;
	static const char* const kRtReflections;
	static const char* const kDdgi;
	static const char* const kNrd;
	static const char* const kFrameGen;
};

// ======================================================================
// Dirty bitmask (matches swg::nextgen::config::ConfigDirtyFlags bit-for-bit)
// ======================================================================

enum OptionDirtyFlags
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
// Strongly-typed enums (aligned 1:1 with W2-16 NextGenConfig)
// ======================================================================

enum NextGenPreset
{
	PRESET_VANILLA_PLUS     = 0,
	PRESET_CLASSIC_PARITY   = 1,
	PRESET_AKILLEEZ_ULTRA   = 2,
	PRESET_RTX_NEXTGEN_GL08 = 3,
	PRESET_COUNT            = 4,
	PRESET_CUSTOM           = 4
};

enum RendererBackend
{
	BACKEND_GL07_D3D9EX = 0, // gl07_r.dll (D3D9Ex SM3.0)
	BACKEND_GL08_VULKAN = 1  // gl08_r.dll -> gl08_core.dll (Vulkan 1.3)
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
	FRAMEGEN_OFF     = 0,
	FRAMEGEN_DLSS_FG = 1,
	FRAMEGEN_FSR3_FG = 2
};

// ======================================================================
// Flat snapshot of all Next-Gen options exposed to SwgCuiOptGraphics
// ======================================================================

struct NextGenOptionsState
{
	uint32_t         schemaVersion;
	std::string      presetName;

	// Renderer / Backend
	RendererBackend  rendererMode;
	float            uiScalingFactor;          // UI slider clamped to [1.0, 3.0]
	bool             enableHardwareInstancing; // D3D9Ex/SM3.0 instancing path
	int              dynamicVertexBufferSizeMB;
	int              anisotropyLevel;

	// Post-processing / HDR / Tonemap / Bloom / AA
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

	// Shadows & AO
	ShadowMode       shadowMode;
	int              shadowAtlasSize;
	int              csmCascadeCount;
	float            csmMaxDistance;
	bool             pcss;
	bool             contactShadows;
	bool             cloudShadows;
	AoMode           aoMode;
	float            aoIntensity;
	float            aoRadius;

	// Environment, Reflections, Sky, Water, WorldFX
	SsrMode          ssrMode;
	bool             boxProjectedProbes;
	bool             planarWaterReflections;
	bool             physicalSky;
	bool             volumetricFog;
	bool             godRays;
	bool             gerstnerWaves;
	bool             waterCaustics;
	bool             waterRefraction;
	bool             wetness;
	bool             snowAccumulation;
	bool             enableFoliageWind;     // Wave 3 extension key
	bool             enableProjectedDecals; // Wave 3 extension key

	// Audio & Animation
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

	// Game Feel (Camera & Haptics)
	bool             traumaShake;
	float            traumaShakeIntensity;
	bool             cameraLag;
	bool             cameraLookAhead;
	bool             cosmeticHitStop;
	bool             xinputRumble;

	// Vulkan gl08 compute / RT
	bool             clusteredLighting;
	bool             volumetricClouds;
	bool             froxelFog;
	bool             fftOcean;
	bool             rtShadows;
	bool             rtReflections;
	bool             ddgi;
	bool             nrd;
	FrameGenMode     frameGen;

	NextGenOptionsState();
};

// ======================================================================
// Diagnostics returned by load / validate operations
// ======================================================================

struct BridgeDiagnostic
{
	int         lineNumber;
	bool        isError;
	std::string section;
	std::string key;
	std::string message;

	BridgeDiagnostic();
	BridgeDiagnostic(int line, bool err, const std::string& sec, const std::string& k, const std::string& msg);
};

// ======================================================================
// Enum <-> string conversion helpers (aligned 1:1 with W2-16)
// ======================================================================

const char* presetToDisplayName(NextGenPreset preset);
const char* presetToKeyName(NextGenPreset preset);
bool        parsePresetName(const std::string& s, NextGenPreset& out);

const char* rendererBackendToString(RendererBackend v);
bool        parseRendererBackend(const std::string& s, RendererBackend& out);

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
// Callback invoked when apply() commits a changed state
// ======================================================================

typedef void (*OptionsApplyCallback)(const NextGenOptionsState& state,
                                     uint32_t dirtyFlags,
                                     void* userData);

// ======================================================================
// Main Bridge Class
// ======================================================================

class NextGenOptionsBridge
{
public:
	static const float kUiScaleMin;
	static const float kUiScaleMax;
	static const float kUiScaleDefault;

	NextGenOptionsBridge();

	// Global singleton used by static SwgCuiOptBase callback shims
	static NextGenOptionsBridge& global();

	// Preset builders (pure) & active preset management
	static NextGenOptionsState buildPreset(NextGenPreset preset);
	static NextGenOptionsState getDefaultState();
	static NextGenPreset       detectMatchingPreset(const NextGenOptionsState& state);

	NextGenPreset getActivePreset() const;
	void          applyPreset(NextGenPreset preset);
	void          resetDefaults();

	// State access & validation
	const NextGenOptionsState& getState() const;
	const NextGenOptionsState& getAppliedState() const;
	NextGenOptionsState&       getMutableState();

	static size_t   validateAndClamp(NextGenOptionsState& state,
	                                 std::vector<BridgeDiagnostic>* outDiagnostics = 0);
	static uint32_t computeDiffFlags(const NextGenOptionsState& prev,
	                                 const NextGenOptionsState& next);

	// SwgCuiOpt / SwgCuiOptBase transaction lifecycle
	void     storeRevertSnapshot();
	void     revert();
	uint32_t getPendingDirtyFlags() const;
	bool     requiresRestart() const;
	uint32_t apply(std::vector<BridgeDiagnostic>* outDiagnostics = 0);

	// Listener registration (for runtime subsystem sync / NextGenConfigWatcher)
	bool addApplyListener(OptionsApplyCallback fn, void* userData);
	void removeApplyListener(OptionsApplyCallback fn, void* userData);
	void clearApplyListeners();

	// Persistence (defaults to nextgen.cfg; never touches user.cfg unless caller asks)
	void               setConfigPath(const std::string& path);
	const std::string& getConfigPath() const;

	static std::string serializeToIniString(const NextGenOptionsState& state);
	static bool        loadFromIniString(const std::string& iniText,
	                                     NextGenOptionsState& outState,
	                                     std::vector<BridgeDiagnostic>* outDiagnostics = 0,
	                                     bool preserveExisting = false);

	bool loadFromFile(const std::string& path = std::string(),
	                  std::vector<BridgeDiagnostic>* outDiagnostics = 0);
	bool saveToFile(const std::string& path = std::string()) const;

	// ------------------------------------------------------------------
	// Convenience instance getters / setters for all requested toggles
	// ------------------------------------------------------------------

	// Renderer / D3D9Ex / SM3.0 / Backend (gl07 vs gl08)
	void            setRendererBackend(RendererBackend backend);
	RendererBackend getRendererBackend() const;

	void setD3D9ExSm30Enabled(bool enabled);
	bool getD3D9ExSm30Enabled() const;

	void setHardwareInstancingEnabled(bool enabled);
	bool getHardwareInstancingEnabled() const;

	void setAnisotropyLevel(int level);
	int  getAnisotropyLevel() const;

	// CSM Shadows
	void       setShadowMode(ShadowMode mode);
	ShadowMode getShadowMode() const;
	void       setCsmShadowsEnabled(bool enabled);
	bool       getCsmShadowsEnabled() const;
	void       setShadowAtlasSize(int size);
	int        getShadowAtlasSize() const;
	void       setCsmCascadeCount(int cascades);
	int        getCsmCascadeCount() const;
	void       setCsmMaxDistance(float distance);
	float      getCsmMaxDistance() const;
	void       setPcssEnabled(bool enabled);
	bool       getPcssEnabled() const;
	void       setContactShadowsEnabled(bool enabled);
	bool       getContactShadowsEnabled() const;
	void       setCloudShadowsEnabled(bool enabled);
	bool       getCloudShadowsEnabled() const;

	// SSAO / GTAO
	void   setAoMode(AoMode mode);
	AoMode getAoMode() const;
	void   setSsaoGtaoEnabled(bool enabled);
	bool   getSsaoGtaoEnabled() const;
	void   setAoIntensity(float intensity);
	float  getAoIntensity() const;
	void   setAoRadius(float radius);
	float  getAoRadius() const;

	// HDR / ACES Tone Mapping
	void            setHdrEnabled(bool enabled);
	bool            getHdrEnabled() const;
	void            setTonemapOperator(TonemapOperator op);
	TonemapOperator getTonemapOperator() const;
	void            setHdrAcesEnabled(bool enabled);
	bool            getHdrAcesEnabled() const;
	void            setExposureEV(float ev);
	float           getExposureEV() const;
	void            setAutoExposureEnabled(bool enabled);
	bool            getAutoExposureEnabled() const;

	// Bloom
	void  setBloomEnabled(bool enabled);
	bool  getBloomEnabled() const;
	void  setBloomIntensity(float intensity);
	float getBloomIntensity() const;
	void  setBloomThreshold(float threshold);
	float getBloomThreshold() const;
	void  setBloomKnee(float knee);
	float getBloomKnee() const;
	void  setAnamorphicBloomEnabled(bool enabled);
	bool  getAnamorphicBloomEnabled() const;

	// Anti-Aliasing (FXAA / SMAA / TAA / Upscalers)
	void             setAaMode(AntiAliasingMode mode);
	AntiAliasingMode getAaMode() const;
	void             setFxaaSmaaEnabled(bool enabled);
	bool             getFxaaSmaaEnabled() const;

	// SSR / Probes / Water
	void    setSsrMode(SsrMode mode);
	SsrMode getSsrMode() const;
	void    setSsrProbesEnabled(bool enabled);
	bool    getSsrProbesEnabled() const;
	void    setBoxProjectedProbesEnabled(bool enabled);
	bool    getBoxProjectedProbesEnabled() const;
	void    setPlanarWaterReflectionsEnabled(bool enabled);
	bool    getPlanarWaterReflectionsEnabled() const;

	// Volumetric Atmosphere
	void setVolumetricAtmosphereEnabled(bool enabled);
	bool getVolumetricAtmosphereEnabled() const;
	void setPhysicalSkyEnabled(bool enabled);
	bool getPhysicalSkyEnabled() const;
	void setVolumetricFogEnabled(bool enabled);
	bool getVolumetricFogEnabled() const;
	void setGodRaysEnabled(bool enabled);
	bool getGodRaysEnabled() const;

	// Foliage Wind & Projected Decals (WorldFxNextGen)
	void setFoliageWindEnabled(bool enabled);
	bool getFoliageWindEnabled() const;
	void setProjectedDecalsEnabled(bool enabled);
	bool getProjectedDecalsEnabled() const;

	// UI Scale (1.0 - 3.0)
	void  setUiScale(float scale);
	float getUiScale() const;

	// Audio EFX / HRTF
	void             setAudioBackend(AudioBackendMode backend);
	AudioBackendMode getAudioBackend() const;
	void             setAudioEfxHrtfEnabled(bool enabled);
	bool             getAudioEfxHrtfEnabled() const;
	void             setHrtfEnabled(bool enabled);
	bool             getHrtfEnabled() const;
	void             setConvolutionReverbEnabled(bool enabled);
	bool             getConvolutionReverbEnabled() const;
	void             setDopplerEnabled(bool enabled);
	bool             getDopplerEnabled() const;

	// Game Feel Camera / Haptics
	void  setGameFeelCameraEnabled(bool enabled);
	bool  getGameFeelCameraEnabled() const;
	void  setGameFeelHapticsEnabled(bool enabled);
	bool  getGameFeelHapticsEnabled() const;
	void  setTraumaShakeEnabled(bool enabled);
	bool  getTraumaShakeEnabled() const;
	void  setTraumaShakeIntensity(float intensity);
	float getTraumaShakeIntensity() const;
	void  setCameraLagEnabled(bool enabled);
	bool  getCameraLagEnabled() const;
	void  setCameraLookAheadEnabled(bool enabled);
	bool  getCameraLookAheadEnabled() const;
	void  setCosmeticHitStopEnabled(bool enabled);
	bool  getCosmeticHitStopEnabled() const;
	void  setXInputRumbleEnabled(bool enabled);
	bool  getXInputRumbleEnabled() const;

	// ------------------------------------------------------------------
	// Static SwgCuiOptBase-compatible callback shims
	// (Plug directly into registerCheckbox / registerSlider / combo boxes)
	// ------------------------------------------------------------------
	static void  staticSetPresetIndex(int index);
	static int   staticGetPresetIndex();
	static int   staticGetPresetIndexDefault();

	static void  staticSetBackendGl08(bool enabled);
	static bool  staticGetBackendGl08();
	static bool  staticGetBackendGl08Default();

	static void  staticSetD3D9ExSm30(bool enabled);
	static bool  staticGetD3D9ExSm30();
	static bool  staticGetD3D9ExSm30Default();

	static void  staticSetCsmShadows(bool enabled);
	static bool  staticGetCsmShadows();
	static bool  staticGetCsmShadowsDefault();

	static void  staticSetSsaoGtao(bool enabled);
	static bool  staticGetSsaoGtao();
	static bool  staticGetSsaoGtaoDefault();

	static void  staticSetAoModeIndex(int index);
	static int   staticGetAoModeIndex();
	static int   staticGetAoModeIndexDefault();

	static void  staticSetHdrAces(bool enabled);
	static bool  staticGetHdrAces();
	static bool  staticGetHdrAcesDefault();

	static void  staticSetBloom(bool enabled);
	static bool  staticGetBloom();
	static bool  staticGetBloomDefault();

	static void  staticSetFxaaSmaa(bool enabled);
	static bool  staticGetFxaaSmaa();
	static bool  staticGetFxaaSmaaDefault();

	static void  staticSetAaModeIndex(int index);
	static int   staticGetAaModeIndex();
	static int   staticGetAaModeIndexDefault();

	static void  staticSetSsrProbes(bool enabled);
	static bool  staticGetSsrProbes();
	static bool  staticGetSsrProbesDefault();

	static void  staticSetVolumetricAtmosphere(bool enabled);
	static bool  staticGetVolumetricAtmosphere();
	static bool  staticGetVolumetricAtmosphereDefault();

	static void  staticSetFoliageWind(bool enabled);
	static bool  staticGetFoliageWind();
	static bool  staticGetFoliageWindDefault();

	static void  staticSetProjectedDecals(bool enabled);
	static bool  staticGetProjectedDecals();
	static bool  staticGetProjectedDecalsDefault();

	static void  staticSetUiScale(float scale);
	static float staticGetUiScale();
	static float staticGetUiScaleDefault();

	static void  staticSetAudioEfxHrtf(bool enabled);
	static bool  staticGetAudioEfxHrtf();
	static bool  staticGetAudioEfxHrtfDefault();

	static void  staticSetGameFeelCamera(bool enabled);
	static bool  staticGetGameFeelCamera();
	static bool  staticGetGameFeelCameraDefault();

	static void  staticSetGameFeelHaptics(bool enabled);
	static bool  staticGetGameFeelHaptics();
	static bool  staticGetGameFeelHapticsDefault();

private:
	struct ListenerEntry
	{
		OptionsApplyCallback fn;
		void*                userData;

		ListenerEntry() : fn(0), userData(0) {}
	};

	void refreshPresetLabel();
	void notifyListeners(uint32_t dirtyFlags);

	std::string         m_configPath;
	NextGenOptionsState m_state;
	NextGenOptionsState m_appliedState;
	NextGenOptionsState m_revertSnapshot;
	ListenerEntry       m_listeners[BRIDGE_MAX_LISTENERS];
	size_t              m_listenerCount;
};

} // namespace uihooks
} // namespace nextgen
} // namespace swg

#endif // INCLUDED_NextGenOptionsBridge_H

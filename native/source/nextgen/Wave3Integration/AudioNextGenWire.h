// ======================================================================
//
// AudioNextGenWire.h
//
// Standalone Wave 3 wire-up header connecting clientAudio / clientTerrain
// / clientGame to swg::nextgen::audio::AudioNextGenBackend.
//
// Strict VS2013 (v120) / C++11 compatible. Zero hard SDK dependencies.
// Do NOT alter existing live engine files until Wave 1 merges; see
// audio_wave3.diff and AudioWireGuide.md for exact line-verified hooks.
//
// ======================================================================

#ifndef INCLUDED_AudioNextGenWire_H
#define INCLUDED_AudioNextGenWire_H

#include "../AudioNextGen/AudioNextGenBackend.h"
#include "../AudioNextGen/catalog/AudioCatalogData.h"
#include <math.h>

namespace swg
{
namespace nextgen
{
namespace wave3
{

struct AudioWireConfig
{
	bool  enableNextGenBackend;
	bool  enableInteriorReverb;
	bool  enableListenerDoppler;
	bool  enableWaterAmbience;
	bool  preferCatalogPresets;
	float dopplerTeleportThresholdMeters;
	float dopplerMaxSpeedMps;
	float waterFadeDistanceMeters;

	AudioWireConfig()
		: enableNextGenBackend(true)
		, enableInteriorReverb(true)
		, enableListenerDoppler(true)
		, enableWaterAmbience(true)
		, preferCatalogPresets(true)
		, dopplerTeleportThresholdMeters(25.0f)
		, dopplerMaxSpeedMps(120.0f)
		, waterFadeDistanceMeters(48.0f)
	{
	}
};

// Safe enum cast from SWG Audio::RoomType / InteriorEnvironmentBlock::getRoomType()
// int value into nextgen audio::RoomType.
inline audio::RoomType mapSwgRoomType(int swgRoomTypeInt)
{
	if (swgRoomTypeInt < static_cast<int>(audio::RT_alley) ||
		swgRoomTypeInt >= static_cast<int>(audio::RT_notSupported))
	{
		return audio::RT_generic;
	}
	return static_cast<audio::RoomType>(swgRoomTypeInt);
}

// Catalog lookup forwarders (AudioCatalogData: 269 .pob interiors, 3089 cells,
// 68 .trn zones, 13 footstep surfaces; zero runtime parse, zero heap allocs).
inline const audio::catalog::PobAudioPreset * lookupRoomPresetByPob(const char * pobPathOrName)
{
	return audio::catalog::lookupRoomPresetByPob(pobPathOrName);
}

inline const audio::catalog::TrnZonePreset * lookupZonePresetByTrn(const char * trnPathOrName)
{
	return audio::catalog::lookupZonePresetByTrn(trnPathOrName);
}

inline audio::catalog::FootstepSurface lookupFootstepSurfaceByTexture(
	const char * texturePathOrStem,
	bool *       outMatched = NULL)
{
	return audio::catalog::lookupFootstepSurfaceByTexture(texturePathOrStem, outMatched);
}

inline bool containsIgnoreCaseAscii(const char * haystack, const char * needle)
{
	if (!haystack || !needle || !needle[0])
		return false;
	for (const char * p = haystack; *p != '\0'; ++p)
	{
		const char * a = p;
		const char * b = needle;
		while (*a != '\0' && *b != '\0')
		{
			char ca = *a;
			char cb = *b;
			if (ca >= 'A' && ca <= 'Z') ca = static_cast<char>(ca + ('a' - 'A'));
			if (cb >= 'A' && cb <= 'Z') cb = static_cast<char>(cb + ('a' - 'A'));
			if (ca != cb)
				break;
			++a;
			++b;
		}
		if (*b == '\0')
			return true;
	}
	return false;
}

// Prefers accurate .pob catalog preset over interior.iff's skewed rt=22 (sewerPipe)
// default (259/265 rows). Downgrades unmatched non-sewer sewerPipe to RT_generic.
inline audio::RoomType sanitizeInteriorIffRoomType(
	const char * pobPathOrName,
	int          interiorIffRoomTypeInt)
{
	const audio::catalog::PobAudioPreset * pob = lookupRoomPresetByPob(pobPathOrName);
	if (pob != NULL)
		return pob->preset;

	const audio::RoomType mapped = mapSwgRoomType(interiorIffRoomTypeInt);
	if (mapped == audio::RT_sewerPipe &&
	    !containsIgnoreCaseAscii(pobPathOrName, "sewer") &&
	    !containsIgnoreCaseAscii(pobPathOrName, "drain") &&
	    !containsIgnoreCaseAscii(pobPathOrName, "cistern"))
	{
		return audio::RT_generic;
	}
	return mapped;
}

// Compute clamped listener velocity from current and previous world positions
// for SoundObject3d::alter(float const deltaTime).
// Fixes SoundObject3d.cpp:37 hardcoded (0.0f, 0.0f, 0.0f) Doppler vector.
inline audio::Vec3 computeSafeListenerVelocity(
	float curX, float curY, float curZ,
	float prevX, float prevY, float prevZ,
	float deltaTimeSeconds,
	float teleportThresholdMeters,
	float maxSpeedMps)
{
	return audio::AudioNextGenBackend::computeClampedDopplerVelocity(
		audio::Vec3(curX, curY, curZ),
		audio::Vec3(prevX, prevY, prevZ),
		deltaTimeSeconds,
		teleportThresholdMeters,
		maxSpeedMps);
}

// Lightweight singleton wire bridge used by Audio.cpp, GroundEnvironment.cpp,
// SoundObject3d.cpp, and GameMusicManager.cpp.
class AudioNextGenWireBridge
{
public:
	static AudioNextGenWireBridge & instance()
	{
		static AudioNextGenWireBridge s_instance;
		return s_instance;
	}

	bool initialize(const audio::AudioBackendConfig & backendCfg, const AudioWireConfig & wireCfg)
	{
		m_wireConfig = wireCfg;
		if (!m_wireConfig.enableNextGenBackend)
			return false;
		m_lastRoomType = audio::RT_generic;
		m_usingPobPreset = false;
		return m_backend.initialize(backendCfg);
	}

	void shutdown()
	{
		m_usingPobPreset = false;
		m_backend.shutdown();
	}

	bool isActive() const
	{
		return m_wireConfig.enableNextGenBackend && m_backend.isInitialized();
	}

	audio::AudioNextGenBackend & getBackend() { return m_backend; }
	const audio::AudioNextGenBackend & getBackend() const { return m_backend; }
	const AudioWireConfig & getConfig() const { return m_wireConfig; }

	// Hook target: GroundEnvironment.cpp:1558-1565
	// Prefer onInteriorPobChanged() whenever the current cell's .pob path is known.
	// Call whenever interior block changes (or reset to RT_plain/RT_generic when returning to world cell).
	void onInteriorRoomTypeChanged(int swgRoomTypeInt)
	{
		if (!m_wireConfig.enableInteriorReverb)
			return;
		audio::RoomType const mapped = mapSwgRoomType(swgRoomTypeInt);
		if (m_wireConfig.preferCatalogPresets && m_usingPobPreset && mapped == audio::RT_sewerPipe)
			return;
		if (mapped == m_lastRoomType && !m_usingPobPreset)
			return;
		m_usingPobPreset = false;
		m_lastRoomType = mapped;
		if (m_backend.isInitialized())
			m_backend.setRoomType(mapped);
	}

	// Catalog-backed interior hook: prefers AudioCatalogData .pob (+ optional cell)
	// EFX preset over interior.iff's skewed sewerPipe default.
	bool onInteriorPobChanged(
		const char * pobPathOrName,
		const char * cellName = NULL,
		int          fallbackSwgRoomTypeInt = static_cast<int>(audio::RT_generic))
	{
		if (!m_wireConfig.enableInteriorReverb)
			return false;
		const audio::RoomType fallback = mapSwgRoomType(fallbackSwgRoomTypeInt);
		if (m_wireConfig.preferCatalogPresets)
		{
			const bool hit = m_backend.setRoomTypeByPob(pobPathOrName, cellName, fallback);
			m_usingPobPreset = hit;
			m_lastRoomType = m_backend.getRoomType();
			return hit;
		}
		m_usingPobPreset = false;
		m_lastRoomType = fallback;
		m_backend.setRoomType(fallback);
		return false;
	}

	// Catalog-backed exterior/zone hook: applies AudioCatalogData .trn EFX preset.
	bool onZoneTrnChanged(
		const char * trnPathOrName,
		int          fallbackSwgRoomTypeInt = static_cast<int>(audio::RT_plain))
	{
		if (!m_wireConfig.enableInteriorReverb)
			return false;
		const audio::RoomType fallback = mapSwgRoomType(fallbackSwgRoomTypeInt);
		if (m_wireConfig.preferCatalogPresets)
		{
			const bool hit = m_backend.setZoneTypeByTrn(trnPathOrName, fallback);
			m_usingPobPreset = false;
			m_lastRoomType = m_backend.getRoomType();
			return hit;
		}
		m_usingPobPreset = false;
		m_lastRoomType = fallback;
		m_backend.setRoomType(fallback);
		return false;
	}

	void clearActivePobPreset()
	{
		m_usingPobPreset = false;
	}

	bool isUsingPobPreset() const
	{
		return m_usingPobPreset;
	}

	const audio::catalog::PobAudioPreset * lookupRoomPresetByPob(const char * pobPathOrName) const
	{
		return wave3::lookupRoomPresetByPob(pobPathOrName);
	}

	const audio::catalog::TrnZonePreset * lookupZonePresetByTrn(const char * trnPathOrName) const
	{
		return wave3::lookupZonePresetByTrn(trnPathOrName);
	}

	audio::catalog::FootstepSurface lookupFootstepSurfaceByTexture(
		const char * texturePathOrStem,
		bool *       outMatched = NULL) const
	{
		return wave3::lookupFootstepSurfaceByTexture(texturePathOrStem, outMatched);
	}

	// Hook target: Audio.cpp:3868 (Audio::setRoomType)
	void mirrorSetRoomType(int swgRoomTypeInt)
	{
		audio::RoomType const mapped = mapSwgRoomType(swgRoomTypeInt);
		if (m_wireConfig.preferCatalogPresets && m_usingPobPreset && mapped == audio::RT_sewerPipe)
			return;
		m_usingPobPreset = false;
		m_lastRoomType = mapped;
		if (m_backend.isInitialized())
			m_backend.setRoomType(mapped);
	}

	// Hook target: Audio.cpp:3987 (Audio::setSampleEffectsLevel)
	// Converts SWG effectLevel [0..1] into wet reverb send / occlusion hint.
	void mirrorSampleEffectsLevel(audio::VoiceHandle voice, float effectLevel)
	{
		if (!m_backend.isInitialized() || voice == audio::INVALID_VOICE_HANDLE)
			return;
		float clamped = effectLevel;
		if (clamped < 0.0f) clamped = 0.0f;
		if (clamped > 1.0f) clamped = 1.0f;
		// SWG uses 1.0 = dry, 0.0 = fully occluded/attenuated via AIL_set_sample_reverb_levels(dry, 0.0).
		float const occlusion = 1.0f - clamped;
		m_backend.setVoiceManualOcclusion(voice, occlusion, occlusion * 0.5f);
	}

	audio::RoomType getLastRoomType() const { return m_lastRoomType; }

private:
	AudioNextGenWireBridge()
		: m_lastRoomType(audio::RT_generic)
		, m_usingPobPreset(false)
	{
	}

	AudioNextGenWireBridge(const AudioNextGenWireBridge &);
	AudioNextGenWireBridge & operator=(const AudioNextGenWireBridge &);

	audio::AudioNextGenBackend m_backend;
	AudioWireConfig            m_wireConfig;
	audio::RoomType            m_lastRoomType;
	bool                       m_usingPobPreset;
};

} // namespace wave3
} // namespace nextgen
} // namespace swg

#endif // INCLUDED_AudioNextGenWire_H

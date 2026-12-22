// ======================================================================
//
// AbCaptureHarness.cpp
//
// Standalone VS2013 Update 5 (v120) C++98/C++11 implementation of the
// A/B Capture Harness state machine (Wave 5.2 Item #14).
//
// Zero heap allocations, zero GPU/D3D9 dependencies, strict NaN safety.
//
// ======================================================================

#include "AbCaptureHarness.h"

#include <stdarg.h>
#include <stdio.h>
#include <string.h>

namespace Gl07Parity
{

namespace
{

// 64-bit FNV-1a constants built without ULL suffixes for C++98 -Wpedantic
// and VS2013 Update 5 (v120) cleanliness.
uint64_t fnv1aOffsetBasis()
{
	return (static_cast<uint64_t>(0xcbf29ce4u) << 32) | static_cast<uint64_t>(0x84222325u);
}

uint64_t fnv1aPrime()
{
	return (static_cast<uint64_t>(0x00000100u) << 32) | static_cast<uint64_t>(0x000001b3u);
}

// Strict IEEE-754 finite check using memcpy (zero UB, safe under -Wpedantic,
// C++98, C++11, and VS2013 v120).
bool isFiniteFloatBits(float value)
{
	uint32_t bits = 0u;
	memcpy(&bits, &value, sizeof(bits));
	return (bits & 0x7f800000u) != 0x7f800000u;
}

bool isNaNFloatBits(float value)
{
	uint32_t bits = 0u;
	memcpy(&bits, &value, sizeof(bits));
	return ((bits & 0x7f800000u) == 0x7f800000u) && ((bits & 0x007fffffu) != 0u);
}

bool isNegativeFloatBits(float value)
{
	uint32_t bits = 0u;
	memcpy(&bits, &value, sizeof(bits));
	return (bits & 0x80000000u) != 0u;
}

// Cross-platform null-terminated formatted write compatible with VS2013 v120
// (_vsnprintf does not guarantee null termination on truncation).
// Returns true iff the formatted output fit completely inside outBuf.
bool safeSnprintf(char * outBuf, size_t outBufSize, char const * fmt, ...)
{
	if (outBuf == NULL || outBufSize == 0)
		return false;

	outBuf[0] = '\0';

	va_list args;
	va_start(args, fmt);
#if defined(_MSC_VER) && (_MSC_VER < 1900)
	int written = _vsnprintf(outBuf, outBufSize - 1, fmt, args);
#else
	int written = vsnprintf(outBuf, outBufSize, fmt, args);
#endif
	va_end(args);

	outBuf[outBufSize - 1] = '\0';

	if (written < 0)
		return false;

	return static_cast<size_t>(written) < outBufSize;
}

void copySafeString(char * dst, size_t dstSize, char const * src)
{
	if (dst == NULL || dstSize == 0)
		return;

	if (src == NULL)
	{
		dst[0] = '\0';
		return;
	}

	size_t i = 0;
	while (i + 1 < dstSize && src[i] != '\0')
	{
		dst[i] = src[i];
		++i;
	}
	dst[i] = '\0';
}

char sanitizeAsciiIdentChar(unsigned char c)
{
	if (c >= 'A' && c <= 'Z')
		return static_cast<char>(c - 'A' + 'a');
	if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-')
		return static_cast<char>(c);
	return '_';
}

void formatUint64Dec(uint64_t value, char * outBuf, size_t outBufSize)
{
	if (outBuf == NULL || outBufSize == 0)
		return;

	char tmp[24];
	size_t n = 0;
	if (value == 0u)
	{
		tmp[n++] = '0';
	}
	else
	{
		while (value > 0u && n < sizeof(tmp))
		{
			tmp[n++] = static_cast<char>('0' + (value % 10u));
			value /= 10u;
		}
	}

	size_t i = 0;
	while (i + 1 < outBufSize && n > 0)
	{
		outBuf[i++] = tmp[--n];
	}
	outBuf[i] = '\0';
}

void formatUint64Hex16(uint64_t value, char * outBuf, size_t outBufSize)
{
	static char const kHex[] = "0123456789abcdef";
	if (outBuf == NULL || outBufSize == 0)
		return;

	if (outBufSize < 17)
	{
		outBuf[0] = '\0';
		return;
	}

	for (int shift = 60, i = 0; shift >= 0; shift -= 4, ++i)
	{
		outBuf[i] = kHex[static_cast<size_t>((value >> shift) & 0x0fu)];
	}
	outBuf[16] = '\0';
}

void clearPairMetadata(AbCapturePairMetadata & meta)
{
	memset(&meta, 0, sizeof(meta));
}

void clearDirective(AbCaptureFrameDirective & d)
{
	memset(&d, 0, sizeof(d));
	d.phase = AB_PHASE_IDLE;
	d.slot  = AB_SLOT_NONE;
}

} // anonymous namespace

// ======================================================================
// Free helpers
// ======================================================================

void initDefaultAbCaptureCameraMeta(AbCaptureCameraMeta & outMeta)
{
	memset(&outMeta, 0, sizeof(outMeta));
	outMeta.pos[0]            = 0.0f;
	outMeta.pos[1]            = 0.0f;
	outMeta.pos[2]            = 0.0f;
	outMeta.yawDeg            = 0.0f;
	outMeta.pitchDeg          = 0.0f;
	outMeta.fovDeg            = 60.0f;
	outMeta.configHashFnv1a64 = 0u;
	copySafeString(outMeta.presetName, sizeof(outMeta.presetName), "default");
	copySafeString(outMeta.rendererTag, sizeof(outMeta.rendererTag), "gl07");
}

// ======================================================================
// AbCapturePairMetadata
// ======================================================================

bool AbCapturePairMetadata::formatJson(char * outBuf, size_t outBufSize) const
{
	if (outBuf == NULL || outBufSize == 0)
		return false;

	char startFrameStr[24];
	char frameAStr[24];
	char frameBStr[24];
	char cfgHashStr[20];
	char tagHashStr[20];

	formatUint64Dec(startFrameIndex, startFrameStr, sizeof(startFrameStr));
	formatUint64Dec(frameIndexA, frameAStr, sizeof(frameAStr));
	formatUint64Dec(frameIndexB, frameBStr, sizeof(frameBStr));
	formatUint64Hex16(configHashFnv1a64, cfgHashStr, sizeof(cfgHashStr));
	formatUint64Hex16(deterministicTagHash, tagHashStr, sizeof(tagHashStr));

	return safeSnprintf(
		outBuf,
		outBufSize,
		"{\n"
		"  \"schema\": \"swg_nextgen_abcap_v1\",\n"
		"  \"valid\": %s,\n"
		"  \"pair_id\": %u,\n"
		"  \"trigger_counter\": %u,\n"
		"  \"settle_frames\": %u,\n"
		"  \"start_frame_index\": %s,\n"
		"  \"frame_index_a\": %s,\n"
		"  \"frame_index_b\": %s,\n"
		"  \"scene_tag\": \"%s\",\n"
		"  \"preset_name\": \"%s\",\n"
		"  \"renderer\": \"%s\",\n"
		"  \"config_hash_fnv1a64\": \"0x%s\",\n"
		"  \"deterministic_tag_hash\": \"0x%s\",\n"
		"  \"ab_capture_split\": %.6f,\n"
		"  \"camera\": {\n"
		"    \"pos\": [%.4f, %.4f, %.4f],\n"
		"    \"yaw_deg\": %.4f,\n"
		"    \"pitch_deg\": %.4f,\n"
		"    \"fov_deg\": %.4f\n"
		"  },\n"
		"  \"tag_a\": \"%s\",\n"
		"  \"tag_b\": \"%s\",\n"
		"  \"filename_a\": \"%s\",\n"
		"  \"filename_b\": \"%s\",\n"
		"  \"filename_json\": \"%s\"\n"
		"}\n",
		valid ? "true" : "false",
		static_cast<unsigned int>(pairId),
		static_cast<unsigned int>(triggerCounter),
		static_cast<unsigned int>(settleFramesUsed),
		startFrameStr,
		frameAStr,
		frameBStr,
		sceneTag,
		presetName,
		rendererTag,
		cfgHashStr,
		tagHashStr,
		static_cast<double>(AbCaptureHarness::sanitizeSplitRatio(splitRatio)),
		static_cast<double>(AbCaptureHarness::sanitizeFiniteFloat(camPos[0], 0.0f)),
		static_cast<double>(AbCaptureHarness::sanitizeFiniteFloat(camPos[1], 0.0f)),
		static_cast<double>(AbCaptureHarness::sanitizeFiniteFloat(camPos[2], 0.0f)),
		static_cast<double>(AbCaptureHarness::sanitizeFiniteFloat(camYawDeg, 0.0f)),
		static_cast<double>(AbCaptureHarness::sanitizeFiniteFloat(camPitchDeg, 0.0f)),
		static_cast<double>(AbCaptureHarness::sanitizeFiniteFloat(camFovDeg, 60.0f)),
		tagA,
		tagB,
		filenameA,
		filenameB,
		filenameJson
	);
}

// ======================================================================
// AbCaptureHarness static utilities
// ======================================================================

float AbCaptureHarness::sanitizeSplitRatio(float value)
{
	if (isNaNFloatBits(value))
		return 0.0f;
	if (!isFiniteFloatBits(value))
		return isNegativeFloatBits(value) ? 0.0f : 1.0f;
	if (value < 0.0f)
		return 0.0f;
	if (value > 1.0f)
		return 1.0f;
	// Normalize -0.0f to +0.0f.
	if (value == 0.0f)
		return 0.0f;
	return value;
}

float AbCaptureHarness::sanitizeFiniteFloat(float value, float fallback)
{
	if (!isFiniteFloatBits(value))
		return fallback;
	if (value == 0.0f)
		return 0.0f;
	return value;
}

void AbCaptureHarness::sanitizeIdentifier(char const * src, char * dst, size_t dstSize, char const * fallback)
{
	if (dst == NULL || dstSize == 0)
		return;

	char const * effectiveFallback = (fallback != NULL && fallback[0] != '\0') ? fallback : "scene";

	if (src == NULL || src[0] == '\0')
	{
		copySafeString(dst, dstSize, effectiveFallback);
		return;
	}

	size_t out = 0;
	bool   prevUnderscore = false;
	for (size_t i = 0; src[i] != '\0' && out + 1 < dstSize; ++i)
	{
		char ch = sanitizeAsciiIdentChar(static_cast<unsigned char>(src[i]));
		if (ch == '_')
		{
			if (out == 0 || prevUnderscore)
				continue;
			prevUnderscore = true;
		}
		else
		{
			prevUnderscore = false;
		}
		dst[out++] = ch;
	}

	// Trim trailing underscore/dash-only artifacts.
	while (out > 0 && dst[out - 1] == '_')
		--out;

	if (out == 0)
	{
		copySafeString(dst, dstSize, effectiveFallback);
		return;
	}

	dst[out] = '\0';
}

uint64_t AbCaptureHarness::computeFnv1a64(void const * data, size_t len)
{
	return hashCombineFnv1a64(fnv1aOffsetBasis(), data, len);
}

uint64_t AbCaptureHarness::hashCombineFnv1a64(uint64_t seed, void const * data, size_t len)
{
	if (data == NULL || len == 0)
		return seed;

	unsigned char const * bytes = static_cast<unsigned char const *>(data);
	uint64_t              hash  = seed;
	uint64_t const        prime = fnv1aPrime();

	for (size_t i = 0; i < len; ++i)
	{
		hash ^= static_cast<uint64_t>(bytes[i]);
		hash *= prime;
	}
	return hash;
}

// ======================================================================
// AbCaptureHarness methods
// ======================================================================

AbCaptureHarness::AbCaptureHarness()
	: m_enabled(false)
	, m_autoAlternate(false)
	, m_startFrameLatched(false)
	, m_mode(AB_MODE_OFF)
	, m_phase(AB_PHASE_IDLE)
	, m_abCaptureSplit(0.0f)
	, m_settleFrames(1u)
	, m_settleRemaining(0u)
	, m_triggerCounter(0u)
	, m_rejectedTriggers(0u)
	, m_pairId(0u)
	, m_completedPairCount(0u)
	, m_startFrameIndex(0u)
	, m_frameIndexA(0u)
{
	initDefaultAbCaptureCameraMeta(m_defaultMeta);
	initDefaultAbCaptureCameraMeta(m_activeMeta);
	copySafeString(m_sceneTag, sizeof(m_sceneTag), "scene");
	clearPairMetadata(m_lastCompletedPair);
}

void AbCaptureHarness::setEnabled(bool enabled)
{
	m_enabled = enabled;
	if (!m_enabled)
	{
		m_phase             = AB_PHASE_IDLE;
		m_settleRemaining   = 0u;
		m_startFrameLatched = false;
	}
}

void AbCaptureHarness::setMode(AbCaptureMode mode)
{
	if (mode != AB_MODE_OFF && mode != AB_MODE_SPLIT_SCREEN && mode != AB_MODE_ALTERNATING_PAIR)
		mode = AB_MODE_OFF;

	m_mode = mode;
	if (m_mode == AB_MODE_OFF)
	{
		m_phase             = AB_PHASE_IDLE;
		m_settleRemaining   = 0u;
		m_startFrameLatched = false;
	}
}

void AbCaptureHarness::setAbCaptureSplit(float ratio)
{
	m_abCaptureSplit = sanitizeSplitRatio(ratio);
}

float AbCaptureHarness::getEffectiveSplit() const
{
	if (!m_enabled || m_mode != AB_MODE_SPLIT_SCREEN)
		return 0.0f;
	return sanitizeSplitRatio(m_abCaptureSplit);
}

void AbCaptureHarness::setSettleFrames(uint32_t settleFrames)
{
	if (settleFrames > ABCAP_MAX_SETTLE_FRAMES)
		settleFrames = ABCAP_MAX_SETTLE_FRAMES;
	m_settleFrames = settleFrames;
}

void AbCaptureHarness::setAutoAlternate(bool autoAlternate)
{
	m_autoAlternate = autoAlternate;
}

void AbCaptureHarness::setDefaultMetadata(char const * presetName, char const * rendererTag, uint64_t configHashFnv1a64)
{
	sanitizeIdentifier(presetName, m_defaultMeta.presetName, sizeof(m_defaultMeta.presetName), "default");
	sanitizeIdentifier(rendererTag, m_defaultMeta.rendererTag, sizeof(m_defaultMeta.rendererTag), "gl07");
	m_defaultMeta.configHashFnv1a64 = configHashFnv1a64;
}

bool AbCaptureHarness::triggerAbCap(char const * sceneLabel)
{
	if (!m_enabled)
	{
		++m_rejectedTriggers;
		return false;
	}

	if (m_phase == AB_PHASE_SETTLE || m_phase == AB_PHASE_CAPTURE_A || m_phase == AB_PHASE_CAPTURE_B)
	{
		++m_rejectedTriggers;
		return false;
	}

	// Ensure mode allows capture when explicitly triggered while enabled.
	if (m_mode == AB_MODE_OFF)
		m_mode = AB_MODE_ALTERNATING_PAIR;

	startNextPair(sceneLabel, true);
	return true;
}

void AbCaptureHarness::cancelCapture()
{
	m_phase             = AB_PHASE_IDLE;
	m_settleRemaining   = 0u;
	m_startFrameLatched = false;
}

void AbCaptureHarness::reset()
{
	m_enabled            = false;
	m_autoAlternate      = false;
	m_startFrameLatched  = false;
	m_mode               = AB_MODE_OFF;
	m_phase              = AB_PHASE_IDLE;
	m_abCaptureSplit     = 0.0f;
	m_settleFrames       = 1u;
	m_settleRemaining    = 0u;
	m_triggerCounter     = 0u;
	m_rejectedTriggers   = 0u;
	m_pairId             = 0u;
	m_completedPairCount = 0u;
	m_startFrameIndex    = 0u;
	m_frameIndexA        = 0u;

	initDefaultAbCaptureCameraMeta(m_defaultMeta);
	initDefaultAbCaptureCameraMeta(m_activeMeta);
	copySafeString(m_sceneTag, sizeof(m_sceneTag), "scene");
	clearPairMetadata(m_lastCompletedPair);
}

void AbCaptureHarness::startNextPair(char const * sceneLabel, bool incrementTrigger)
{
	if (incrementTrigger)
		++m_triggerCounter;
	++m_pairId;

	sanitizeIdentifier(sceneLabel, m_sceneTag, sizeof(m_sceneTag), "scene");
	m_activeMeta        = m_defaultMeta;
	m_startFrameIndex   = 0u;
	m_frameIndexA       = 0u;
	m_startFrameLatched = false;

	if (m_settleFrames > 0u)
	{
		m_settleRemaining = m_settleFrames;
		m_phase           = AB_PHASE_SETTLE;
	}
	else
	{
		m_settleRemaining = 0u;
		m_phase           = AB_PHASE_CAPTURE_A;
	}
}

void AbCaptureHarness::applyCameraMeta(AbCaptureCameraMeta const * meta)
{
	if (meta == NULL)
		return;

	m_activeMeta.pos[0]            = sanitizeFiniteFloat(meta->pos[0], m_activeMeta.pos[0]);
	m_activeMeta.pos[1]            = sanitizeFiniteFloat(meta->pos[1], m_activeMeta.pos[1]);
	m_activeMeta.pos[2]            = sanitizeFiniteFloat(meta->pos[2], m_activeMeta.pos[2]);
	m_activeMeta.yawDeg            = sanitizeFiniteFloat(meta->yawDeg, m_activeMeta.yawDeg);
	m_activeMeta.pitchDeg          = sanitizeFiniteFloat(meta->pitchDeg, m_activeMeta.pitchDeg);
	m_activeMeta.fovDeg            = sanitizeFiniteFloat(meta->fovDeg, 60.0f);
	m_activeMeta.configHashFnv1a64 = meta->configHashFnv1a64;

	if (meta->presetName[0] != '\0')
		sanitizeIdentifier(meta->presetName, m_activeMeta.presetName, sizeof(m_activeMeta.presetName), "default");
	if (meta->rendererTag[0] != '\0')
		sanitizeIdentifier(meta->rendererTag, m_activeMeta.rendererTag, sizeof(m_activeMeta.rendererTag), "gl07");
}

void AbCaptureHarness::formatCaptureTag(
	char *       outBuf,
	size_t       outBufSize,
	uint32_t     pairId,
	uint32_t     triggerId,
	char const * sceneTag,
	char         slotChar
) const
{
	safeSnprintf(
		outBuf,
		outBufSize,
		"abcap_p%04u_t%04u_%s_%c",
		static_cast<unsigned int>(pairId),
		static_cast<unsigned int>(triggerId),
		sceneTag,
		slotChar
	);
}

void AbCaptureHarness::finalizePair(uint64_t frameIndexB)
{
	AbCapturePairMetadata & m = m_lastCompletedPair;
	clearPairMetadata(m);

	m.pairId            = m_pairId;
	m.triggerCounter    = m_triggerCounter;
	m.settleFramesUsed  = m_settleFrames;
	m.startFrameIndex   = m_startFrameIndex;
	m.frameIndexA       = m_frameIndexA;
	m.frameIndexB       = frameIndexB;
	m.configHashFnv1a64 = m_activeMeta.configHashFnv1a64;
	m.splitRatio        = sanitizeSplitRatio(m_abCaptureSplit);
	m.camPos[0]         = sanitizeFiniteFloat(m_activeMeta.pos[0], 0.0f);
	m.camPos[1]         = sanitizeFiniteFloat(m_activeMeta.pos[1], 0.0f);
	m.camPos[2]         = sanitizeFiniteFloat(m_activeMeta.pos[2], 0.0f);
	m.camYawDeg         = sanitizeFiniteFloat(m_activeMeta.yawDeg, 0.0f);
	m.camPitchDeg       = sanitizeFiniteFloat(m_activeMeta.pitchDeg, 0.0f);
	m.camFovDeg         = sanitizeFiniteFloat(m_activeMeta.fovDeg, 60.0f);

	copySafeString(m.sceneTag, sizeof(m.sceneTag), m_sceneTag);
	copySafeString(m.presetName, sizeof(m.presetName), m_activeMeta.presetName);
	copySafeString(m.rendererTag, sizeof(m.rendererTag), m_activeMeta.rendererTag);

	formatCaptureTag(m.tagA, sizeof(m.tagA), m.pairId, m.triggerCounter, m.sceneTag, 'A');
	formatCaptureTag(m.tagB, sizeof(m.tagB), m.pairId, m.triggerCounter, m.sceneTag, 'B');

	safeSnprintf(
		m.filenameA,
		sizeof(m.filenameA),
		"capture_%s_p%04u_A.png",
		m.sceneTag,
		static_cast<unsigned int>(m.pairId)
	);
	safeSnprintf(
		m.filenameB,
		sizeof(m.filenameB),
		"capture_%s_p%04u_B.png",
		m.sceneTag,
		static_cast<unsigned int>(m.pairId)
	);
	safeSnprintf(
		m.filenameJson,
		sizeof(m.filenameJson),
		"capture_%s_p%04u.json",
		m.sceneTag,
		static_cast<unsigned int>(m.pairId)
	);

	// Deterministic tag hash independent of wall-clock time or memory addresses.
	uint64_t h = computeFnv1a64(&m.pairId, sizeof(m.pairId));
	h = hashCombineFnv1a64(h, &m.triggerCounter, sizeof(m.triggerCounter));
	h = hashCombineFnv1a64(h, m.sceneTag, strlen(m.sceneTag));
	h = hashCombineFnv1a64(h, m.presetName, strlen(m.presetName));
	h = hashCombineFnv1a64(h, m.rendererTag, strlen(m.rendererTag));
	h = hashCombineFnv1a64(h, &m.configHashFnv1a64, sizeof(m.configHashFnv1a64));
	h = hashCombineFnv1a64(h, m.tagA, strlen(m.tagA));
	h = hashCombineFnv1a64(h, m.tagB, strlen(m.tagB));
	m.deterministicTagHash = h;
	m.valid                = true;

	++m_completedPairCount;
	m_phase             = AB_PHASE_COMPLETE;
	m_startFrameLatched = false;
}

void AbCaptureHarness::advanceFrame(
	uint64_t                   frameIndex,
	AbCaptureFrameDirective &  outDirective,
	AbCaptureCameraMeta const * cameraMeta
)
{
	clearDirective(outDirective);
	outDirective.frameIndex     = frameIndex;
	outDirective.triggerCounter = m_triggerCounter;
	outDirective.pairId         = m_pairId;

	if (!m_enabled || m_mode == AB_MODE_OFF)
		return;

	float const effectiveSplit      = getEffectiveSplit();
	outDirective.effectiveSplit     = effectiveSplit;
	outDirective.splitOverlayActive = (m_mode == AB_MODE_SPLIT_SCREEN) && (effectiveSplit > 0.0f) && (effectiveSplit < 1.0f);

	// Clear one-frame COMPLETE phase on subsequent tick (and optionally loop in auto-alternate mode).
	if (m_phase == AB_PHASE_COMPLETE)
	{
		if (m_mode == AB_MODE_ALTERNATING_PAIR && m_autoAlternate)
		{
			startNextPair(m_sceneTag, false);
			outDirective.pairId = m_pairId;
		}
		else
		{
			m_phase = AB_PHASE_IDLE;
		}
	}
	else if (m_phase == AB_PHASE_IDLE && m_mode == AB_MODE_ALTERNATING_PAIR && m_autoAlternate)
	{
		startNextPair(m_sceneTag, false);
		outDirective.pairId = m_pairId;
	}

	switch (m_phase)
	{
	case AB_PHASE_IDLE:
	case AB_PHASE_COMPLETE:
		outDirective.phase = m_phase;
		outDirective.slot  = AB_SLOT_NONE;
		break;

	case AB_PHASE_SETTLE:
		if (!m_startFrameLatched)
		{
			m_startFrameIndex   = frameIndex;
			m_startFrameLatched = true;
			applyCameraMeta(cameraMeta);
		}
		outDirective.phase              = AB_PHASE_SETTLE;
		outDirective.slot               = AB_SLOT_NONE;
		outDirective.holdCameraBookmark = true;
		formatCaptureTag(
			outDirective.captureTag,
			sizeof(outDirective.captureTag),
			m_pairId,
			m_triggerCounter,
			m_sceneTag,
			'S'
		);

		if (m_settleRemaining > 0u)
			--m_settleRemaining;
		if (m_settleRemaining == 0u)
			m_phase = AB_PHASE_CAPTURE_A;
		break;

	case AB_PHASE_CAPTURE_A:
		if (!m_startFrameLatched)
		{
			m_startFrameIndex   = frameIndex;
			m_startFrameLatched = true;
			applyCameraMeta(cameraMeta);
		}
		m_frameIndexA = frameIndex;

		outDirective.phase                  = AB_PHASE_CAPTURE_A;
		outDirective.slot                   = AB_SLOT_BASELINE_A;
		outDirective.captureFrame           = true;
		outDirective.forceBaselineParityOff = true;
		outDirective.holdCameraBookmark     = true;
		formatCaptureTag(
			outDirective.captureTag,
			sizeof(outDirective.captureTag),
			m_pairId,
			m_triggerCounter,
			m_sceneTag,
			'A'
		);

		m_phase = AB_PHASE_CAPTURE_B;
		break;

	case AB_PHASE_CAPTURE_B:
		// Lock camera metadata captured at start of pair; only update if still unset.
		if (!m_startFrameLatched)
		{
			m_startFrameIndex   = frameIndex;
			m_startFrameLatched = true;
			applyCameraMeta(cameraMeta);
		}

		outDirective.phase                  = AB_PHASE_CAPTURE_B;
		outDirective.slot                   = AB_SLOT_CANDIDATE_B;
		outDirective.captureFrame           = true;
		outDirective.forceCandidateParityOn = true;
		outDirective.holdCameraBookmark     = true;
		outDirective.pairJustCompleted      = true;
		formatCaptureTag(
			outDirective.captureTag,
			sizeof(outDirective.captureTag),
			m_pairId,
			m_triggerCounter,
			m_sceneTag,
			'B'
		);

		finalizePair(frameIndex);
		break;
	}
}

} // namespace Gl07Parity

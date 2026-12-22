// ======================================================================
//
// AbCaptureHarness.h
//
// Standalone VS2013 Update 5 (v120) C++98/C++11 A/B Capture Harness
// state machine for Wave 5.2 Item #14.
//
// Supports:
//   - Disabled-by-default kill switch (`enabled == false`, zero overhead).
//   - Interactive split-screen wipe compare (`abCaptureSplit` in [0.0..1.0],
//     Frame A left / Frame B right).
//   - Deterministic alternating-frame paired capture triggered by `/abcap`
//     (optional fixed-camera settle frames -> Frame A baseline -> Frame B
//     candidate -> complete metadata snapshot -> idle).
//   - Optional continuous alternating-frame A/B mode (`autoAlternate`).
//   - Deterministic paired metadata tags and zero-alloc JSON serialization.
//
// ARCHITECTURAL GUARANTEES:
//   - Zero heap allocations anywhere (fixed-size buffers only).
//   - Zero GPU / D3D9 / Windows SDK / engine dependencies.
//   - Strictly VS2013 Update 5 (v120), C++98, and C++11 compliant.
//   - Full NaN / +/-Inf / out-of-range sanitization via IEEE-754 bit checks.
//
// ======================================================================

#ifndef INCLUDED_Gl07RuntimeHooks_AbCaptureHarness_H
#define INCLUDED_Gl07RuntimeHooks_AbCaptureHarness_H

#include <stddef.h>
#include <stdint.h>

namespace Gl07Parity
{

// ----------------------------------------------------------------------
// Fixed buffer limits (zero dynamic allocation).
// ----------------------------------------------------------------------
static const size_t   ABCAP_SCENE_TAG_MAX     = 48;
static const size_t   ABCAP_PRESET_NAME_MAX   = 48;
static const size_t   ABCAP_RENDERER_TAG_MAX  = 24;
static const size_t   ABCAP_CAPTURE_TAG_MAX   = 96;
static const size_t   ABCAP_FILENAME_MAX      = 128;
static const uint32_t ABCAP_MAX_SETTLE_FRAMES = 16;

// ----------------------------------------------------------------------
// Operating mode.
// ----------------------------------------------------------------------
enum AbCaptureMode
{
	AB_MODE_OFF              = 0, // Normal play (disabled)
	AB_MODE_SPLIT_SCREEN     = 1, // Live wipe split using abCaptureSplit [0..1]
	AB_MODE_ALTERNATING_PAIR = 2  // Paired A/B capture (triggered or auto-alternating)
};

// ----------------------------------------------------------------------
// State machine phase.
// ----------------------------------------------------------------------
enum AbCapturePhase
{
	AB_PHASE_IDLE      = 0,
	AB_PHASE_SETTLE    = 1, // Hold fixed camera bookmark before Frame A
	AB_PHASE_CAPTURE_A = 2, // Frame A: Baseline (Gl07ParityPipeline disabled)
	AB_PHASE_CAPTURE_B = 3, // Frame B: Candidate (active preset / GL08 enabled)
	AB_PHASE_COMPLETE  = 4  // Pair finalized; metadata snapshot ready
};

// ----------------------------------------------------------------------
// Active frame capture slot.
// ----------------------------------------------------------------------
enum AbCaptureSlot
{
	AB_SLOT_NONE        = 0,
	AB_SLOT_BASELINE_A  = 1,
	AB_SLOT_CANDIDATE_B = 2
};

// ----------------------------------------------------------------------
// Optional camera / environment metadata attached to a capture pair.
// ----------------------------------------------------------------------
struct AbCaptureCameraMeta
{
	float    pos[3];
	float    yawDeg;
	float    pitchDeg;
	float    fovDeg;
	uint64_t configHashFnv1a64;
	char     presetName[ABCAP_PRESET_NAME_MAX];
	char     rendererTag[ABCAP_RENDERER_TAG_MAX];
};

void initDefaultAbCaptureCameraMeta(AbCaptureCameraMeta & outMeta);

// ----------------------------------------------------------------------
// Per-frame directive emitted by advanceFrame() for gl07_r / gl08_r.
// ----------------------------------------------------------------------
struct AbCaptureFrameDirective
{
	AbCapturePhase phase;
	AbCaptureSlot  slot;
	uint64_t       frameIndex;
	uint32_t       triggerCounter;
	uint32_t       pairId;
	float          effectiveSplit;          // [0..1], 0.0f when split overlay inactive
	bool           captureFrame;            // true on CAPTURE_A and CAPTURE_B
	bool           forceBaselineParityOff;  // true on CAPTURE_A
	bool           forceCandidateParityOn;  // true on CAPTURE_B
	bool           holdCameraBookmark;      // true on SETTLE / CAPTURE_A / CAPTURE_B
	bool           splitOverlayActive;      // true when split-screen overlay should render
	bool           pairJustCompleted;       // true on the frame finalizing the A/B pair
	char           captureTag[ABCAP_CAPTURE_TAG_MAX];
};

// ----------------------------------------------------------------------
// Deterministic paired capture metadata snapshot (sidecar JSON source).
// ----------------------------------------------------------------------
struct AbCapturePairMetadata
{
	uint32_t pairId;
	uint32_t triggerCounter;
	uint32_t settleFramesUsed;
	uint64_t startFrameIndex;
	uint64_t frameIndexA;
	uint64_t frameIndexB;
	uint64_t configHashFnv1a64;
	uint64_t deterministicTagHash;
	float    splitRatio;
	float    camPos[3];
	float    camYawDeg;
	float    camPitchDeg;
	float    camFovDeg;
	char     sceneTag[ABCAP_SCENE_TAG_MAX];
	char     presetName[ABCAP_PRESET_NAME_MAX];
	char     rendererTag[ABCAP_RENDERER_TAG_MAX];
	char     tagA[ABCAP_CAPTURE_TAG_MAX];
	char     tagB[ABCAP_CAPTURE_TAG_MAX];
	char     filenameA[ABCAP_FILENAME_MAX];
	char     filenameB[ABCAP_FILENAME_MAX];
	char     filenameJson[ABCAP_FILENAME_MAX];
	bool     valid;

	// Deterministic zero-alloc JSON serialization.
	// Returns true if the entire JSON object fit in outBuf (null-terminated).
	// Returns false if outBuf is NULL, outBufSize is 0, or output was truncated.
	bool formatJson(char * outBuf, size_t outBufSize) const;
};

// ----------------------------------------------------------------------
// Zero-allocation A/B Capture Harness state machine.
//
// Default state:
//   - enabled         = false  (strict kill switch)
//   - mode            = AB_MODE_OFF
//   - phase           = AB_PHASE_IDLE
//   - abCaptureSplit  = 0.0f   (clamped [0..1])
//   - settleFrames    = 1      (3-frame hold: SETTLE -> A -> B -> COMPLETE)
//   - autoAlternate   = false  (one-shot /abcap pairs unless opted in)
//   - triggerCounter  = 0
// ----------------------------------------------------------------------
class AbCaptureHarness
{
public:

	AbCaptureHarness();

	// Kill switch. Disabling immediately returns the state machine to IDLE
	// and zeroes effectiveSplit without erasing historical counters.
	void setEnabled(bool enabled);
	bool isEnabled() const { return m_enabled; }

	// Operating mode selection.
	void          setMode(AbCaptureMode mode);
	AbCaptureMode getMode() const { return m_mode; }

	// Interactive split wipe ratio (`abCaptureSplit`).
	// Sanitized strictly into [0.0f .. 1.0f]:
	//   NaN -> 0.0f, -Inf -> 0.0f, +Inf -> 1.0f, <0 -> 0.0f, >1 -> 1.0f.
	void  setAbCaptureSplit(float ratio);
	float getAbCaptureSplit() const { return m_abCaptureSplit; }

	// Effective split ratio for shader constant binding:
	// returns m_abCaptureSplit when enabled && mode == AB_MODE_SPLIT_SCREEN,
	// otherwise 0.0f.
	float getEffectiveSplit() const;

	// Number of fixed-camera settle frames before Frame A (clamped [0..16]).
	// Default 1 => 3-frame hold (SETTLE, CAPTURE_A, CAPTURE_B).
	// Set to 0 for direct 2-frame alternating capture (CAPTURE_A, CAPTURE_B).
	void     setSettleFrames(uint32_t settleFrames);
	uint32_t getSettleFrames() const { return m_settleFrames; }

	// When true in AB_MODE_ALTERNATING_PAIR, pairs run continuously across
	// frames without requiring repeated /abcap triggers. Defaults to false.
	void setAutoAlternate(bool autoAlternate);
	bool isAutoAlternate() const { return m_autoAlternate; }

	// Default preset/renderer labels used when advanceFrame() receives NULL meta.
	void setDefaultMetadata(char const * presetName, char const * rendererTag, uint64_t configHashFnv1a64);

	// `/abcap` trigger command.
	// Returns false if disabled (kill switch off) or if a capture pair is
	// currently in flight (SETTLE / CAPTURE_A / CAPTURE_B).
	// On success: increments triggerCounter and pairId, sanitizes sceneLabel,
	// and enters SETTLE (if settleFrames > 0) or CAPTURE_A.
	bool triggerAbCap(char const * sceneLabel = NULL);

	// Aborts any active capture sequence and returns phase to IDLE.
	void cancelCapture();

	// Resets all state, counters, and metadata back to default disabled state.
	void reset();

	// Advances the state machine by exactly one frame and fills outDirective.
	void advanceFrame(
		uint64_t                   frameIndex,
		AbCaptureFrameDirective &  outDirective,
		AbCaptureCameraMeta const * cameraMeta = NULL
	);

	// State / telemetry accessors.
	AbCapturePhase getPhase() const              { return m_phase; }
	uint32_t       getTriggerCounter() const     { return m_triggerCounter; }
	uint32_t       getRejectedTriggers() const   { return m_rejectedTriggers; }
	uint32_t       getCurrentPairId() const      { return m_pairId; }
	uint32_t       getCompletedPairCount() const { return m_completedPairCount; }
	uint32_t       getSettleRemaining() const    { return m_settleRemaining; }
	char const *   getActiveSceneTag() const     { return m_sceneTag; }

	// Most recently completed paired capture metadata snapshot.
	AbCapturePairMetadata const & getLastCompletedPair() const { return m_lastCompletedPair; }

	// Deterministic helper utilities (pure, zero-alloc, NaN-safe).
	static float    sanitizeSplitRatio(float value);
	static float    sanitizeFiniteFloat(float value, float fallback);
	static void     sanitizeIdentifier(char const * src, char * dst, size_t dstSize, char const * fallback);
	static uint64_t computeFnv1a64(void const * data, size_t len);
	static uint64_t hashCombineFnv1a64(uint64_t seed, void const * data, size_t len);

private:

	void startNextPair(char const * sceneLabel, bool incrementTrigger);
	void finalizePair(uint64_t frameIndexB);
	void formatCaptureTag(char * outBuf, size_t outBufSize, uint32_t pairId, uint32_t triggerId, char const * sceneTag, char slotChar) const;
	void applyCameraMeta(AbCaptureCameraMeta const * meta);

	bool                  m_enabled;
	bool                  m_autoAlternate;
	bool                  m_startFrameLatched;
	AbCaptureMode         m_mode;
	AbCapturePhase        m_phase;
	float                 m_abCaptureSplit;
	uint32_t              m_settleFrames;
	uint32_t              m_settleRemaining;
	uint32_t              m_triggerCounter;
	uint32_t              m_rejectedTriggers;
	uint32_t              m_pairId;
	uint32_t              m_completedPairCount;
	uint64_t              m_startFrameIndex;
	uint64_t              m_frameIndexA;
	AbCaptureCameraMeta   m_defaultMeta;
	AbCaptureCameraMeta   m_activeMeta;
	char                  m_sceneTag[ABCAP_SCENE_TAG_MAX];
	AbCapturePairMetadata m_lastCompletedPair;
};

} // namespace Gl07Parity

#endif // INCLUDED_Gl07RuntimeHooks_AbCaptureHarness_H

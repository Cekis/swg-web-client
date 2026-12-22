// ======================================================================
//
// test_ab_capture_harness.cpp
//
// Standalone unit test suite for AbCaptureHarness (Wave 5.2 Item #14).
// Verifies:
//   - Disabled-by-default kill switch & zero overhead
//   - abCaptureSplit [0..1] clamping and NaN / +/-Inf / -0.0f safety
//   - Split-screen mode directives
//   - /abcap trigger counter, overlapping trigger rejection, kill-switch gate
//   - 3-frame settled paired capture (SETTLE -> CAPTURE_A -> CAPTURE_B -> COMPLETE -> IDLE)
//   - 2-frame zero-settle alternating paired capture
//   - Continuous auto-alternate mode
//   - Deterministic paired metadata tags, FNV-1a hashes, and JSON formatting
//   - Identifier sanitization against path traversal / JSON injection chars
//   - Cancel, disable mid-capture, and reset transitions
//
// ======================================================================

#include "../AbCaptureHarness.h"

#include <limits>
#include <math.h>
#include <stdio.h>
#include <string.h>

using namespace Gl07Parity;

static int g_failures = 0;

#define CHECK(cond)                                                              \
	do                                                                           \
	{                                                                            \
		if (!(cond))                                                             \
		{                                                                        \
			fprintf(stderr, "FAIL [%s:%d]: %s\n", __FILE__, __LINE__, #cond);    \
			++g_failures;                                                        \
		}                                                                        \
	} while (0)

#define CHECK_NEAR(a, b, eps)                                                    \
	do                                                                           \
	{                                                                            \
		double _va = static_cast<double>(a);                                     \
		double _vb = static_cast<double>(b);                                     \
		if (fabs(_va - _vb) > static_cast<double>(eps))                          \
		{                                                                        \
			fprintf(stderr, "FAIL [%s:%d]: %s (got %.8f, expected %.8f)\n",      \
				__FILE__, __LINE__, #a, _va, _vb);                               \
			++g_failures;                                                        \
		}                                                                        \
	} while (0)

static void testDisabledByDefault()
{
	AbCaptureHarness h;
	CHECK(!h.isEnabled());
	CHECK(h.getMode() == AB_MODE_OFF);
	CHECK(h.getPhase() == AB_PHASE_IDLE);
	CHECK_NEAR(h.getAbCaptureSplit(), 0.0f, 1e-6f);
	CHECK_NEAR(h.getEffectiveSplit(), 0.0f, 1e-6f);
	CHECK(h.getSettleFrames() == 1u);
	CHECK(!h.isAutoAlternate());
	CHECK(h.getTriggerCounter() == 0u);
	CHECK(h.getRejectedTriggers() == 0u);
	CHECK(h.getCompletedPairCount() == 0u);
	CHECK(!h.getLastCompletedPair().valid);

	// /abcap must be rejected when kill switch is disabled.
	CHECK(!h.triggerAbCap("mos_eisley"));
	CHECK(h.getTriggerCounter() == 0u);
	CHECK(h.getRejectedTriggers() == 1u);
	CHECK(h.getPhase() == AB_PHASE_IDLE);

	AbCaptureFrameDirective d;
	h.advanceFrame(42u, d);
	CHECK(d.phase == AB_PHASE_IDLE);
	CHECK(d.slot == AB_SLOT_NONE);
	CHECK(!d.captureFrame);
	CHECK(!d.forceBaselineParityOff);
	CHECK(!d.forceCandidateParityOn);
	CHECK(!d.holdCameraBookmark);
	CHECK(!d.splitOverlayActive);
	CHECK(!d.pairJustCompleted);
	CHECK_NEAR(d.effectiveSplit, 0.0f, 1e-6f);
	CHECK(d.frameIndex == 42u);
}

static void testSplitSanitizationAndOverlay()
{
	AbCaptureHarness h;
	float const qnan   = std::numeric_limits<float>::quiet_NaN();
	float const posInf = std::numeric_limits<float>::infinity();
	float const negInf = -std::numeric_limits<float>::infinity();

	h.setAbCaptureSplit(qnan);
	CHECK_NEAR(h.getAbCaptureSplit(), 0.0f, 1e-6f);

	h.setAbCaptureSplit(negInf);
	CHECK_NEAR(h.getAbCaptureSplit(), 0.0f, 1e-6f);

	h.setAbCaptureSplit(posInf);
	CHECK_NEAR(h.getAbCaptureSplit(), 1.0f, 1e-6f);

	h.setAbCaptureSplit(-2.5f);
	CHECK_NEAR(h.getAbCaptureSplit(), 0.0f, 1e-6f);

	h.setAbCaptureSplit(1.75f);
	CHECK_NEAR(h.getAbCaptureSplit(), 1.0f, 1e-6f);

	h.setAbCaptureSplit(-0.0f);
	CHECK_NEAR(h.getAbCaptureSplit(), 0.0f, 1e-6f);

	h.setAbCaptureSplit(0.42f);
	CHECK_NEAR(h.getAbCaptureSplit(), 0.42f, 1e-6f);
	// Still disabled => effective split must be 0.
	CHECK_NEAR(h.getEffectiveSplit(), 0.0f, 1e-6f);

	h.setEnabled(true);
	h.setMode(AB_MODE_SPLIT_SCREEN);
	CHECK_NEAR(h.getEffectiveSplit(), 0.42f, 1e-6f);

	AbCaptureFrameDirective d;
	h.advanceFrame(100u, d);
	CHECK(d.splitOverlayActive);
	CHECK_NEAR(d.effectiveSplit, 0.42f, 1e-6f);
	CHECK(!d.captureFrame);

	// Edge values 0.0 and 1.0 deactivate the wipe overlay.
	h.setAbCaptureSplit(0.0f);
	h.advanceFrame(101u, d);
	CHECK(!d.splitOverlayActive);

	h.setAbCaptureSplit(1.0f);
	h.advanceFrame(102u, d);
	CHECK(!d.splitOverlayActive);

	// Disabling returns effective split to 0.
	h.setAbCaptureSplit(0.5f);
	h.setEnabled(false);
	CHECK_NEAR(h.getEffectiveSplit(), 0.0f, 1e-6f);
}

static void testThreeFramePairedCaptureAndDeterminism()
{
	AbCaptureHarness h1;
	AbCaptureHarness h2;

	uint64_t const cfgHash = (static_cast<uint64_t>(0x12345678u) << 32) | static_cast<uint64_t>(0x9abcdef0u);

	h1.setEnabled(true);
	h1.setDefaultMetadata("filmic_nextgen", "gl07", cfgHash);
	h2.setEnabled(true);
	h2.setDefaultMetadata("filmic_nextgen", "gl07", cfgHash);

	AbCaptureCameraMeta cam;
	initDefaultAbCaptureCameraMeta(cam);
	cam.pos[0] = 123.5f;
	cam.pos[1] = std::numeric_limits<float>::quiet_NaN(); // must be sanitized!
	cam.pos[2] = -456.25f;
	cam.yawDeg = 90.0f;
	cam.pitchDeg = -std::numeric_limits<float>::infinity(); // must be sanitized!
	cam.fovDeg = 72.0f;
	cam.configHashFnv1a64 = cfgHash;
	strcpy(cam.presetName, "filmic_nextgen");
	strcpy(cam.rendererTag, "gl07");

	// Trigger with dirty string to test identifier sanitization.
	CHECK(h1.triggerAbCap("../Mos Eisley/Plaza!\"2026"));
	CHECK(h2.triggerAbCap("../Mos Eisley/Plaza!\"2026"));
	CHECK(h1.getTriggerCounter() == 1u);
	CHECK(h1.getPhase() == AB_PHASE_SETTLE);

	// Overlapping trigger must be rejected.
	CHECK(!h1.triggerAbCap("ignored_overlap"));
	CHECK(h1.getTriggerCounter() == 1u);
	CHECK(h1.getRejectedTriggers() == 1u);

	AbCaptureFrameDirective d;

	// Frame 1: SETTLE
	h1.advanceFrame(10u, d, &cam);
	CHECK(d.phase == AB_PHASE_SETTLE);
	CHECK(d.slot == AB_SLOT_NONE);
	CHECK(!d.captureFrame);
	CHECK(d.holdCameraBookmark);
	CHECK(!d.pairJustCompleted);
	CHECK(strcmp(d.captureTag, "abcap_p0001_t0001_mos_eisley_plaza_2026_S") == 0);

	// Frame 2: CAPTURE_A (Baseline, parity OFF)
	h1.advanceFrame(11u, d, &cam);
	CHECK(d.phase == AB_PHASE_CAPTURE_A);
	CHECK(d.slot == AB_SLOT_BASELINE_A);
	CHECK(d.captureFrame);
	CHECK(d.forceBaselineParityOff);
	CHECK(!d.forceCandidateParityOn);
	CHECK(d.holdCameraBookmark);
	CHECK(!d.pairJustCompleted);
	CHECK(strcmp(d.captureTag, "abcap_p0001_t0001_mos_eisley_plaza_2026_A") == 0);

	// Frame 3: CAPTURE_B (Candidate, parity ON -> completes pair)
	h1.advanceFrame(12u, d, &cam);
	CHECK(d.phase == AB_PHASE_CAPTURE_B);
	CHECK(d.slot == AB_SLOT_CANDIDATE_B);
	CHECK(d.captureFrame);
	CHECK(!d.forceBaselineParityOff);
	CHECK(d.forceCandidateParityOn);
	CHECK(d.holdCameraBookmark);
	CHECK(d.pairJustCompleted);
	CHECK(strcmp(d.captureTag, "abcap_p0001_t0001_mos_eisley_plaza_2026_B") == 0);
	CHECK(h1.getPhase() == AB_PHASE_COMPLETE);
	CHECK(h1.getCompletedPairCount() == 1u);

	// Frame 4: transitions back to IDLE.
	h1.advanceFrame(13u, d, &cam);
	CHECK(d.phase == AB_PHASE_IDLE);
	CHECK(!d.captureFrame);
	CHECK(!d.holdCameraBookmark);

	// Run identical sequence on h2 and verify exact deterministic hash & tags.
	h2.advanceFrame(10u, d, &cam);
	h2.advanceFrame(11u, d, &cam);
	h2.advanceFrame(12u, d, &cam);

	AbCapturePairMetadata const & m1 = h1.getLastCompletedPair();
	AbCapturePairMetadata const & m2 = h2.getLastCompletedPair();
	CHECK(m1.valid);
	CHECK(m1.pairId == 1u);
	CHECK(m1.triggerCounter == 1u);
	CHECK(m1.startFrameIndex == 10u);
	CHECK(m1.frameIndexA == 11u);
	CHECK(m1.frameIndexB == 12u);
	CHECK(m1.deterministicTagHash != 0u);
	CHECK(m1.deterministicTagHash == m2.deterministicTagHash);
	CHECK(strcmp(m1.tagA, m2.tagA) == 0);
	CHECK(strcmp(m1.tagB, m2.tagB) == 0);
	CHECK(strcmp(m1.filenameA, "capture_mos_eisley_plaza_2026_p0001_A.png") == 0);
	CHECK(strcmp(m1.filenameB, "capture_mos_eisley_plaza_2026_p0001_B.png") == 0);
	CHECK(strcmp(m1.filenameJson, "capture_mos_eisley_plaza_2026_p0001.json") == 0);
	CHECK_NEAR(m1.camPos[0], 123.5f, 1e-4f);
	CHECK_NEAR(m1.camPos[1], 0.0f, 1e-4f);
	CHECK_NEAR(m1.camPos[2], -456.25f, 1e-4f);
	CHECK_NEAR(m1.camPitchDeg, 0.0f, 1e-4f);
	CHECK_NEAR(m1.camFovDeg, 72.0f, 1e-4f);

	// JSON formatting (both normal and truncation check).
	char jsonBuf[1024];
	CHECK(m1.formatJson(jsonBuf, sizeof(jsonBuf)));
	CHECK(strstr(jsonBuf, "\"schema\": \"swg_nextgen_abcap_v1\"") != NULL);
	CHECK(strstr(jsonBuf, "\"pair_id\": 1") != NULL);
	CHECK(strstr(jsonBuf, "\"frame_index_a\": 11") != NULL);
	CHECK(strstr(jsonBuf, "\"frame_index_b\": 12") != NULL);
	CHECK(strstr(jsonBuf, "\"config_hash_fnv1a64\": \"0x123456789abcdef0\"") != NULL);
	CHECK(strstr(jsonBuf, "NaN") == NULL);
	CHECK(strstr(jsonBuf, "inf") == NULL);

	char tinyBuf[16];
	CHECK(!m1.formatJson(tinyBuf, sizeof(tinyBuf)));
	CHECK(tinyBuf[sizeof(tinyBuf) - 1] == '\0');
	CHECK(!m1.formatJson(NULL, 128));
	CHECK(!m1.formatJson(jsonBuf, 0));
}

static void testZeroSettleAndAutoAlternateAndCancel()
{
	AbCaptureHarness h;
	h.setEnabled(true);
	h.setMode(AB_MODE_ALTERNATING_PAIR);
	h.setSettleFrames(0u);
	h.setAutoAlternate(true);

	AbCaptureFrameDirective d;
	// Pair 1 A
	h.advanceFrame(1u, d);
	CHECK(d.phase == AB_PHASE_CAPTURE_A);
	CHECK(d.slot == AB_SLOT_BASELINE_A);
	CHECK(d.pairId == 1u);
	// Pair 1 B
	h.advanceFrame(2u, d);
	CHECK(d.phase == AB_PHASE_CAPTURE_B);
	CHECK(d.slot == AB_SLOT_CANDIDATE_B);
	CHECK(d.pairJustCompleted);
	CHECK(d.pairId == 1u);
	// Pair 2 A immediately
	h.advanceFrame(3u, d);
	CHECK(d.phase == AB_PHASE_CAPTURE_A);
	CHECK(d.slot == AB_SLOT_BASELINE_A);
	CHECK(d.pairId == 2u);
	CHECK(h.getCompletedPairCount() == 1u);

	h.setAutoAlternate(false);
	h.cancelCapture();
	CHECK(h.getPhase() == AB_PHASE_IDLE);

	// Settle clamping to [0..ABCAP_MAX_SETTLE_FRAMES].
	h.setSettleFrames(999u);
	CHECK(h.getSettleFrames() == ABCAP_MAX_SETTLE_FRAMES);

	// Disabling mid-capture drops phase back to IDLE.
	h.setSettleFrames(2u);
	CHECK(h.triggerAbCap("naboo_theed"));
	CHECK(h.getPhase() == AB_PHASE_SETTLE);
	h.setEnabled(false);
	CHECK(h.getPhase() == AB_PHASE_IDLE);

	h.reset();
	CHECK(!h.isEnabled());
	CHECK(h.getTriggerCounter() == 0u);
	CHECK(h.getCompletedPairCount() == 0u);
	CHECK(h.getCurrentPairId() == 0u);
	CHECK(!h.getLastCompletedPair().valid);
}

static void testIdentifierSanitizationAndFnv1a()
{
	char out[16];
	AbCaptureHarness::sanitizeIdentifier(NULL, out, sizeof(out), "fallback");
	CHECK(strcmp(out, "fallback") == 0);

	AbCaptureHarness::sanitizeIdentifier("///!!!", out, sizeof(out), "fallback");
	CHECK(strcmp(out, "fallback") == 0);

	AbCaptureHarness::sanitizeIdentifier("Corellia--Coronet 01", out, sizeof(out), "fallback");
	CHECK(strcmp(out, "corellia--coron") == 0); // truncated safely at 15 chars + NUL

	// Standard FNV-1a 64-bit test vector for "foobar" = 0x85944171f73967e8
	uint64_t const got = AbCaptureHarness::computeFnv1a64("foobar", 6);
	uint64_t const exp = (static_cast<uint64_t>(0x85944171u) << 32) | static_cast<uint64_t>(0xf73967e8u);
	CHECK(got == exp);
}

int main()
{
	testDisabledByDefault();
	testSplitSanitizationAndOverlay();
	testThreeFramePairedCaptureAndDeterminism();
	testZeroSettleAndAutoAlternateAndCancel();
	testIdentifierSanitizationAndFnv1a();

	if (g_failures == 0)
	{
		printf("PASS: test_ab_capture_harness (all assertions passed)\n");
		return 0;
	}
	fprintf(stderr, "FAIL: test_ab_capture_harness (%d failure(s))\n", g_failures);
	return 1;
}

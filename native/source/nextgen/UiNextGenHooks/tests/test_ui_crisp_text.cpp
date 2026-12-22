// ======================================================================
//
// test_ui_crisp_text.cpp
//
// Standalone unit test suite for UiCrispTextScaler (Wave 5.2 Item #11).
// Zero external test framework dependencies; C++11 / VS2013 compliant.
//
// ======================================================================

#include "../UiCrispTextScaler.h"

#include <limits>
#include <math.h>
#include <stdio.h>
#include <string.h>

using swg::nextgen::uihooks::COLOR_BLIND_DEUTERANOPIA;
using swg::nextgen::uihooks::COLOR_BLIND_NEUTRAL;
using swg::nextgen::uihooks::COLOR_BLIND_PROTANOPIA;
using swg::nextgen::uihooks::COLOR_BLIND_TRITANOPIA;
using swg::nextgen::uihooks::ColorBlindMode;
using swg::nextgen::uihooks::DISPLAY_ABOVE_4K;
using swg::nextgen::uihooks::DISPLAY_BELOW_1080P;
using swg::nextgen::uihooks::DISPLAY_QHD_1440P;
using swg::nextgen::uihooks::DISPLAY_STANDARD_1080P;
using swg::nextgen::uihooks::DISPLAY_SUPER_ULTRAWIDE;
using swg::nextgen::uihooks::DISPLAY_UHD_4K;
using swg::nextgen::uihooks::DISPLAY_ULTRAWIDE;
using swg::nextgen::uihooks::DISPLAY_UNKNOWN;
using swg::nextgen::uihooks::UiColorRgba;
using swg::nextgen::uihooks::UiCrispTextConfig;
using swg::nextgen::uihooks::UiCrispTextScaler;
using swg::nextgen::uihooks::UiMargins;
using swg::nextgen::uihooks::UiPalette;
using swg::nextgen::uihooks::UiPoint;
using swg::nextgen::uihooks::UiRect;
using swg::nextgen::uihooks::UiScaleSnapshot;

namespace
{

int g_failures = 0;
int g_checks   = 0;

bool approxEq(float a, float b, float eps)
{
	return fabsf(a - b) <= eps;
}

void checkTrue(bool cond, const char* expr, int line)
{
	++g_checks;
	if (!cond)
	{
		++g_failures;
		printf("FAIL [line %d]: %s\n", line, expr);
	}
}

void checkApprox(float actual, float expected, float eps, const char* label, int line)
{
	++g_checks;
	if (!approxEq(actual, expected, eps))
	{
		++g_failures;
		printf("FAIL [line %d]: %s (actual=%.6f, expected=%.6f, eps=%.6f)\n",
		       line, label, static_cast<double>(actual), static_cast<double>(expected), static_cast<double>(eps));
	}
}

bool isNotNegativeZero(float v)
{
	return (v != 0.0f) || !signbit(v);
}

#define EXPECT_TRUE(cond) checkTrue((cond), #cond, __LINE__)
#define EXPECT_APPROX(a, e, eps) checkApprox((a), (e), (eps), #a, __LINE__)

float makeNaN()
{
	return std::numeric_limits<float>::quiet_NaN();
}

float makePosInf()
{
	return std::numeric_limits<float>::infinity();
}

float makeNegInf()
{
	return -std::numeric_limits<float>::infinity();
}

float colorDistance(const UiColorRgba& a, const UiColorRgba& b)
{
	const float dr = static_cast<float>(a.r) - static_cast<float>(b.r);
	const float dg = static_cast<float>(a.g) - static_cast<float>(b.g);
	const float db = static_cast<float>(a.b) - static_cast<float>(b.b);
	return sqrtf(dr * dr + dg * dg + db * db);
}

void testAutoDpiScalingAndClassification()
{
	// 1080p baseline
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(1920.0f, 1080.0f) == DISPLAY_STANDARD_1080P);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(1920.0f, 1080.0f), 1.0f, 1e-4f);

	// Below 1080p clamps to 1.0f
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(1280.0f, 720.0f) == DISPLAY_BELOW_1080P);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(1280.0f, 720.0f), 1.0f, 1e-4f);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(1024.0f, 768.0f), 1.0f, 1e-4f);

	// 1440p QHD
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(2560.0f, 1440.0f) == DISPLAY_QHD_1440P);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(2560.0f, 1440.0f), 1440.0f / 1080.0f, 1e-4f);

	// 4K UHD
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(3840.0f, 2160.0f) == DISPLAY_UHD_4K);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(3840.0f, 2160.0f), 2.0f, 1e-4f);

	// Ultrawide 21:9 (height-matched, does not blow up horizontally)
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(2560.0f, 1080.0f) == DISPLAY_ULTRAWIDE);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(2560.0f, 1080.0f), 1.0f, 1e-4f);
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(3440.0f, 1440.0f) == DISPLAY_ULTRAWIDE);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(3440.0f, 1440.0f), 1440.0f / 1080.0f, 1e-4f);
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(5120.0f, 2160.0f) == DISPLAY_ULTRAWIDE);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(5120.0f, 2160.0f), 2.0f, 1e-4f);

	// Super-ultrawide 32:9
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(3840.0f, 1080.0f) == DISPLAY_SUPER_ULTRAWIDE);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(3840.0f, 1080.0f), 1.0f, 1e-4f);
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(5120.0f, 1440.0f) == DISPLAY_SUPER_ULTRAWIDE);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(5120.0f, 1440.0f), 1440.0f / 1080.0f, 1e-4f);

	// 5K & 8K strict clamp to [1.0f, 2.5f]
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(5120.0f, 2880.0f) == DISPLAY_ABOVE_4K);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(5120.0f, 2880.0f), 2.5f, 1e-4f);
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(7680.0f, 4320.0f) == DISPLAY_ABOVE_4K);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(7680.0f, 4320.0f), 2.5f, 1e-4f);

	// Narrow / portrait viewport does not blow up UI
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(1080.0f, 1920.0f), 1.0f, 1e-4f);

	// OS DPI hint takes max and still clamps to [1.0f, 2.5f]
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(1920.0f, 1080.0f, 1.5f), 1.5f, 1e-4f);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(3840.0f, 2160.0f, 1.25f), 2.0f, 1e-4f);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(1920.0f, 1080.0f, 4.0f), 2.5f, 1e-4f);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(1920.0f, 1080.0f, -2.0f), 1.0f, 1e-4f);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(1920.0f, 1080.0f, makeNaN()), 1.0f, 1e-4f);

	// Invalid / zero viewports
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(0.0f, 0.0f) == DISPLAY_UNKNOWN);
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(-1920.0f, 1080.0f) == DISPLAY_UNKNOWN);
	EXPECT_TRUE(UiCrispTextScaler::classifyDisplay(makeNaN(), 1080.0f) == DISPLAY_UNKNOWN);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(0.0f, 0.0f), 1.0f, 1e-4f);
	EXPECT_APPROX(UiCrispTextScaler::computeAutoDpiScale(makePosInf(), makeNegInf()), 1.0f, 1e-4f);
}

void testManualOverrideAndCrispMode()
{
	UiCrispTextScaler scaler;
	EXPECT_TRUE(scaler.isEnabled());
	EXPECT_TRUE(scaler.isCrispTextMode());
	EXPECT_TRUE(!scaler.isUsingManualScale());

	// Auto mode on 4K -> 2.0x
	EXPECT_APPROX(scaler.resolveScale(3840.0f, 2160.0f), 2.0f, 1e-4f);
	EXPECT_APPROX(scaler.resolveFontSizePx(14.0f, 3840.0f, 2160.0f), 28.0f, 1e-4f);

	// Auto mode on 1440p -> crisp snaps font size 14 * 1.3333 = 18.67 -> 19.0px
	EXPECT_APPROX(scaler.resolveFontSizePx(14.0f, 2560.0f, 1440.0f), 19.0f, 1e-4f);

	// Turn off crispTextMode -> fractional font size preserved
	scaler.setCrispTextMode(false);
	EXPECT_APPROX(scaler.resolveFontSizePx(14.0f, 2560.0f, 1440.0f), 14.0f * (1440.0f / 1080.0f), 1e-3f);
	EXPECT_APPROX(scaler.snapGlyphCoord(12.5f), 12.5f, 1e-4f);

	// Re-enable crispTextMode and test manual override clamping
	scaler.setCrispTextMode(true);
	scaler.setManualUiScalingFactor(1.75f);
	EXPECT_TRUE(scaler.isUsingManualScale());
	EXPECT_APPROX(scaler.resolveScale(1920.0f, 1080.0f), 1.75f, 1e-4f);
	EXPECT_APPROX(scaler.resolveScale(3840.0f, 2160.0f), 1.75f, 1e-4f);

	scaler.setManualUiScalingFactor(0.25f);
	EXPECT_APPROX(scaler.getManualUiScalingFactor(), 1.0f, 1e-4f);
	scaler.setManualUiScalingFactor(5.0f);
	EXPECT_APPROX(scaler.getManualUiScalingFactor(), 2.5f, 1e-4f);
	scaler.setManualUiScalingFactor(makeNaN());
	EXPECT_APPROX(scaler.getManualUiScalingFactor(), 1.0f, 1e-4f);
	scaler.setManualUiScalingFactor(makePosInf());
	EXPECT_APPROX(scaler.getManualUiScalingFactor(), 1.0f, 1e-4f);

	// Kill switch disables scaling & snapping cleanly
	scaler.setManualUiScalingFactor(2.0f);
	scaler.setEnabled(false);
	EXPECT_APPROX(scaler.resolveScale(3840.0f, 2160.0f), 1.0f, 1e-4f);
	EXPECT_APPROX(scaler.snapGlyphCoord(10.5f), 10.5f, 1e-4f);
	EXPECT_TRUE(scaler.getActivePalette().mode == COLOR_BLIND_NEUTRAL);
	UiColorRgba raw(100, 100, 100, 180);
	UiColorRgba passthrough = scaler.remapUiColor(raw, UiColorRgba(100, 100, 100, 255));
	EXPECT_TRUE(passthrough.r == 100 && passthrough.g == 100 && passthrough.b == 100 && passthrough.a == 180);

	// Clear manual override returns to auto
	scaler.setEnabled(true);
	scaler.clearManualUiScalingFactor();
	EXPECT_TRUE(!scaler.isUsingManualScale());
	EXPECT_APPROX(scaler.resolveScale(3840.0f, 2160.0f), 2.0f, 1e-4f);

	// Snapshot check
	UiScaleSnapshot snap = scaler.buildSnapshot(3440.0f, 1440.0f);
	EXPECT_TRUE(snap.displayClass == DISPLAY_ULTRAWIDE);
	EXPECT_APPROX(snap.effectiveScale, 1440.0f / 1080.0f, 1e-4f);
	EXPECT_TRUE(!snap.usedManualScale);
	EXPECT_TRUE(snap.crispTextMode);
	EXPECT_APPROX(snap.safeArea.width, 3440.0f, 1e-3f);
	EXPECT_APPROX(snap.safeArea.height, 1440.0f, 1e-3f);
}

void testPixelGridSnapping()
{
	// Half-texel & fractional snapping
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(0.0f), 0.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(10.5f), 11.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(10.49f), 10.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(10.51f), 11.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(10.25f), 10.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(10.75f), 11.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(-0.5f), 0.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(-1.5f), -1.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(-2.6f), -3.0f, 0.0f);

	// Classic float32 precision edge case: largest float strictly less than 0.5f
	const float justBelowHalf = nextafterf(0.5f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(justBelowHalf), 0.0f, 0.0f);

	// Signed zero normalization
	EXPECT_TRUE(isNotNegativeZero(UiCrispTextScaler::snapToPixelGrid(-0.0f)));
	EXPECT_TRUE(isNotNegativeZero(UiCrispTextScaler::snapToPixelGrid(-0.2f)));

	// NaN / Inf sanitization
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(makeNaN()), 0.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(makePosInf()), 0.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::snapToPixelGrid(makeNegInf()), 0.0f, 0.0f);

	// Point and glyph rect snapping
	UiPoint pt = UiCrispTextScaler::snapPointToPixelGrid(UiPoint(15.5f, 42.3f), true);
	EXPECT_APPROX(pt.x, 16.0f, 0.0f);
	EXPECT_APPROX(pt.y, 42.0f, 0.0f);

	UiRect glyph = UiCrispTextScaler::snapGlyphRectToPixelGrid(UiRect(10.4f, 20.6f, 8.5f, 16.2f), true);
	EXPECT_APPROX(glyph.x, 10.0f, 0.0f);
	EXPECT_APPROX(glyph.y, 21.0f, 0.0f);
	EXPECT_APPROX(glyph.width, 9.0f, 0.0f);
	EXPECT_APPROX(glyph.height, 16.0f, 0.0f);

	// Negative / NaN glyph rect sanitized
	UiRect badGlyph = UiCrispTextScaler::snapGlyphRectToPixelGrid(UiRect(makeNaN(), -5.4f, -12.0f, makePosInf()), true);
	EXPECT_APPROX(badGlyph.x, 0.0f, 0.0f);
	EXPECT_APPROX(badGlyph.y, -5.0f, 0.0f);
	EXPECT_APPROX(badGlyph.width, 0.0f, 0.0f);
	EXPECT_APPROX(badGlyph.height, 0.0f, 0.0f);

	// Sub-pixel mode keeps fractional coordinates
	UiRect softGlyph = UiCrispTextScaler::snapGlyphRectToPixelGrid(UiRect(10.5f, 20.25f, 8.5f, 16.75f), false);
	EXPECT_APPROX(softGlyph.x, 10.5f, 1e-4f);
	EXPECT_APPROX(softGlyph.y, 20.25f, 1e-4f);
	EXPECT_APPROX(softGlyph.width, 8.5f, 1e-4f);
	EXPECT_APPROX(softGlyph.height, 16.75f, 1e-4f);

	// Font size edge cases
	EXPECT_APPROX(UiCrispTextScaler::computeScaledFontSizePx(0.0f, 2.0f, true), 0.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::computeScaledFontSizePx(-12.0f, 2.0f, true), 0.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::computeScaledFontSizePx(makeNaN(), 2.0f, true), 0.0f, 0.0f);
	EXPECT_APPROX(UiCrispTextScaler::computeScaledFontSizePx(0.2f, 1.0f, true), 1.0f, 0.0f);
}

void testSafeAreaAndOverscanClamping()
{
	// 5% title-safe on 1920x1080 -> 96px X, 54px Y insets
	UiRect safe = UiCrispTextScaler::computeSafeAreaRect(1920.0f, 1080.0f, UiCrispTextScaler::kTitleSafeOverscan);
	EXPECT_APPROX(safe.x, 96.0f, 1e-3f);
	EXPECT_APPROX(safe.y, 54.0f, 1e-3f);
	EXPECT_APPROX(safe.width, 1728.0f, 1e-3f);
	EXPECT_APPROX(safe.height, 972.0f, 1e-3f);

	// Overscan clamped to [0.0f, 0.25f]
	UiRect overSafe = UiCrispTextScaler::computeSafeAreaRect(1000.0f, 1000.0f, 0.9f);
	EXPECT_APPROX(overSafe.x, 250.0f, 1e-3f);
	EXPECT_APPROX(overSafe.width, 500.0f, 1e-3f);
	UiRect negSafe = UiCrispTextScaler::computeSafeAreaRect(1000.0f, 1000.0f, -0.5f);
	EXPECT_APPROX(negSafe.x, 0.0f, 1e-3f);
	EXPECT_APPROX(negSafe.width, 1000.0f, 1e-3f);

	// Clamp off-screen top-left and bottom-right HUD panels into safe area
	UiRect clampedTL = UiCrispTextScaler::clampRectToSafeArea(UiRect(-100.0f, -50.0f, 300.0f, 120.0f), safe);
	EXPECT_APPROX(clampedTL.x, safe.x, 1e-3f);
	EXPECT_APPROX(clampedTL.y, safe.y, 1e-3f);
	EXPECT_APPROX(clampedTL.width, 300.0f, 1e-3f);
	EXPECT_APPROX(clampedTL.height, 120.0f, 1e-3f);

	UiRect clampedBR = UiCrispTextScaler::clampRectToSafeArea(UiRect(2000.0f, 1200.0f, 300.0f, 120.0f), safe);
	EXPECT_APPROX(clampedBR.x + clampedBR.width, safe.x + safe.width, 1e-3f);
	EXPECT_APPROX(clampedBR.y + clampedBR.height, safe.y + safe.height, 1e-3f);

	// Oversized HUD panel shrinks to fit safe area exactly
	UiRect clampedBig = UiCrispTextScaler::clampRectToSafeArea(UiRect(0.0f, 0.0f, 5000.0f, 3000.0f), safe);
	EXPECT_APPROX(clampedBig.x, safe.x, 1e-3f);
	EXPECT_APPROX(clampedBig.y, safe.y, 1e-3f);
	EXPECT_APPROX(clampedBig.width, safe.width, 1e-3f);
	EXPECT_APPROX(clampedBig.height, safe.height, 1e-3f);

	// Asymmetric margins
	UiRect asym = UiCrispTextScaler::computeSafeAreaRect(1920.0f, 1080.0f, UiMargins(40.0f, 20.0f, 60.0f, 30.0f));
	EXPECT_APPROX(asym.x, 40.0f, 1e-3f);
	EXPECT_APPROX(asym.y, 20.0f, 1e-3f);
	EXPECT_APPROX(asym.width, 1820.0f, 1e-3f);
	EXPECT_APPROX(asym.height, 1030.0f, 1e-3f);

	// Overlapping asymmetric margins collapse safely without negative size
	UiRect collapsed = UiCrispTextScaler::computeSafeAreaRect(100.0f, 100.0f, UiMargins(80.0f, 80.0f, 80.0f, 80.0f));
	EXPECT_APPROX(collapsed.width, 0.0f, 1e-3f);
	EXPECT_APPROX(collapsed.height, 0.0f, 1e-3f);

	// Ultrawide centered 16:9 HUD safe area on 3440x1440
	UiRect uwSafe = UiCrispTextScaler::computeCenteredAspectSafeArea(3440.0f, 1440.0f, 0.0f, UiCrispTextScaler::kStandardHudAspect);
	EXPECT_APPROX(uwSafe.width, 2560.0f, 1e-2f);
	EXPECT_APPROX(uwSafe.height, 1440.0f, 1e-2f);
	EXPECT_APPROX(uwSafe.x, (3440.0f - 2560.0f) * 0.5f, 1e-2f);

	// Zero / NaN viewport & NaN rect clamping
	UiRect zeroSafe = UiCrispTextScaler::computeSafeAreaRect(0.0f, 1080.0f, 0.05f);
	EXPECT_APPROX(zeroSafe.width, 0.0f, 0.0f);
	EXPECT_APPROX(zeroSafe.height, 0.0f, 0.0f);

	UiRect nanClamped = UiCrispTextScaler::clampRectToViewport(
		UiRect(makeNaN(), makePosInf(), makeNegInf(), -50.0f),
		1920.0f, 1080.0f, makeNaN());
	EXPECT_APPROX(nanClamped.x, 0.0f, 0.0f);
	EXPECT_APPROX(nanClamped.y, 0.0f, 0.0f);
	EXPECT_APPROX(nanClamped.width, 0.0f, 0.0f);
	EXPECT_APPROX(nanClamped.height, 0.0f, 0.0f);
}

void testWcagLuminanceAndContrast()
{
	const UiColorRgba black(0, 0, 0, 255);
	const UiColorRgba white(255, 255, 255, 255);
	const UiColorRgba midGray(119, 119, 119, 255);

	EXPECT_APPROX(UiCrispTextScaler::computeRelativeLuminance(black), 0.0f, 1e-5f);
	EXPECT_APPROX(UiCrispTextScaler::computeRelativeLuminance(white), 1.0f, 1e-5f);
	EXPECT_APPROX(UiCrispTextScaler::computeContrastRatio(white, black), 21.0f, 1e-3f);
	EXPECT_APPROX(UiCrispTextScaler::computeContrastRatio(black, white), 21.0f, 1e-3f);
	EXPECT_APPROX(UiCrispTextScaler::computeContrastRatio(midGray, midGray), 1.0f, 1e-4f);

	EXPECT_TRUE(UiCrispTextScaler::meetsWcagAA(white, black));
	EXPECT_TRUE(UiCrispTextScaler::meetsWcagAAA(white, black));
	EXPECT_TRUE(!UiCrispTextScaler::meetsWcagAA(midGray, midGray));
	EXPECT_TRUE(!UiCrispTextScaler::meetsWcagAALarge(midGray, midGray));

	// ARGB round-trip
	const UiColorRgba sample(0x12, 0x34, 0x56, 0xAB);
	const uint32_t packed = UiCrispTextScaler::packArgb(sample);
	EXPECT_TRUE(packed == 0xAB123456u);
	const UiColorRgba unpacked = UiCrispTextScaler::unpackArgb(packed);
	EXPECT_TRUE(unpacked.r == sample.r && unpacked.g == sample.g && unpacked.b == sample.b && unpacked.a == sample.a);
}

void testColorBlindPalettesAndRemapper()
{
	const ColorBlindMode modes[4] = {
		COLOR_BLIND_NEUTRAL,
		COLOR_BLIND_PROTANOPIA,
		COLOR_BLIND_DEUTERANOPIA,
		COLOR_BLIND_TRITANOPIA
	};

	const char* expectedNames[4] = { "neutral", "protanopia", "deuteranopia", "tritanopia" };

	for (int i = 0; i < 4; ++i)
	{
		const ColorBlindMode m = modes[i];
		EXPECT_TRUE(strcmp(UiCrispTextScaler::colorBlindModeName(m), expectedNames[i]) == 0);

		const UiPalette pal = UiCrispTextScaler::getPalette(m);
		EXPECT_TRUE(pal.mode == m);
		EXPECT_TRUE(UiCrispTextScaler::validatePaletteContrast(pal, 4.5f));
		EXPECT_TRUE(UiCrispTextScaler::computeContrastRatio(pal.textPrimary, pal.background) >= 7.0f);
		EXPECT_TRUE(UiCrispTextScaler::computeContrastRatio(pal.textPrimary, pal.surface) >= 7.0f);

		// Even when viewed under simulated CVD, friendly vs. hostile must remain distinct.
		const UiColorRgba simFriendly = UiCrispTextScaler::simulateColorBlindness(pal.friendly, m);
		const UiColorRgba simHostile  = UiCrispTextScaler::simulateColorBlindness(pal.hostile, m);
		EXPECT_TRUE(colorDistance(simFriendly, simHostile) > 100.0f);
	}

	// Neutral remapping is exact identity
	const UiColorRgba src(210, 65, 90, 200);
	const UiColorRgba neu = UiCrispTextScaler::remapColorForMode(src, COLOR_BLIND_NEUTRAL);
	EXPECT_TRUE(neu.r == src.r && neu.g == src.g && neu.b == src.b && neu.a == src.a);

	// Neutral grays stay preserved (<= 1 LSB rounding) across all CVD modes and preserve alpha
	const UiColorRgba gray(128, 128, 128, 177);
	for (int i = 1; i < 4; ++i)
	{
		const UiColorRgba remapped = UiCrispTextScaler::remapColorForMode(gray, modes[i]);
		EXPECT_TRUE(abs(static_cast<int>(remapped.r) - 128) <= 1);
		EXPECT_TRUE(abs(static_cast<int>(remapped.g) - 128) <= 1);
		EXPECT_TRUE(abs(static_cast<int>(remapped.b) - 128) <= 1);
		EXPECT_TRUE(remapped.a == 177);
	}

	// Remapper increases perceptual separation for red vs. green (protan/deutan) and blue vs. yellow (tritan)
	const UiColorRgba pureRed(255, 0, 0, 255);
	const UiColorRgba pureGreen(0, 255, 0, 255);
	const UiColorRgba pureBlue(0, 0, 255, 255);
	const UiColorRgba pureYellow(255, 255, 0, 255);

	const UiColorRgba proR = UiCrispTextScaler::remapColorForMode(pureRed, COLOR_BLIND_PROTANOPIA);
	const UiColorRgba proG = UiCrispTextScaler::remapColorForMode(pureGreen, COLOR_BLIND_PROTANOPIA);
	EXPECT_TRUE(colorDistance(
		UiCrispTextScaler::simulateColorBlindness(proR, COLOR_BLIND_PROTANOPIA),
		UiCrispTextScaler::simulateColorBlindness(proG, COLOR_BLIND_PROTANOPIA)) > 80.0f);

	const UiColorRgba deuR = UiCrispTextScaler::remapColorForMode(pureRed, COLOR_BLIND_DEUTERANOPIA);
	const UiColorRgba deuG = UiCrispTextScaler::remapColorForMode(pureGreen, COLOR_BLIND_DEUTERANOPIA);
	EXPECT_TRUE(colorDistance(
		UiCrispTextScaler::simulateColorBlindness(deuR, COLOR_BLIND_DEUTERANOPIA),
		UiCrispTextScaler::simulateColorBlindness(deuG, COLOR_BLIND_DEUTERANOPIA)) > 80.0f);

	const UiColorRgba triB = UiCrispTextScaler::remapColorForMode(pureBlue, COLOR_BLIND_TRITANOPIA);
	const UiColorRgba triY = UiCrispTextScaler::remapColorForMode(pureYellow, COLOR_BLIND_TRITANOPIA);
	EXPECT_TRUE(colorDistance(triB, triY) > 120.0f);

	// enforceMinContrast guarantees >= 4.5:1 against EVERY sRGB gray background!
	for (int bg = 0; bg <= 255; ++bg)
	{
		const UiColorRgba bgColor(static_cast<uint8_t>(bg), static_cast<uint8_t>(bg), static_cast<uint8_t>(bg), 255);
		const UiColorRgba lowContrast(static_cast<uint8_t>(bg), static_cast<uint8_t>(bg), static_cast<uint8_t>(bg), 210);
		const UiColorRgba fixed = UiCrispTextScaler::enforceMinContrast(lowContrast, bgColor, 4.5f);
		EXPECT_TRUE(UiCrispTextScaler::computeContrastRatio(fixed, bgColor) >= 4.5f);
		EXPECT_TRUE(fixed.a == 210);
	}

	// remapColorWithContrast preserves AA on hostile low-contrast input
	const UiColorRgba darkRed(90, 20, 20, 255);
	const UiColorRgba darkBg(20, 24, 32, 255);
	const UiColorRgba safeColor = UiCrispTextScaler::remapColorWithContrast(darkRed, darkBg, COLOR_BLIND_DEUTERANOPIA, 4.5f);
	EXPECT_TRUE(UiCrispTextScaler::computeContrastRatio(safeColor, darkBg) >= 4.5f);

	// Invalid enum sanitization
	EXPECT_TRUE(UiCrispTextScaler::sanitizeColorBlindMode(-5) == COLOR_BLIND_NEUTRAL);
	EXPECT_TRUE(UiCrispTextScaler::sanitizeColorBlindMode(99) == COLOR_BLIND_NEUTRAL);
	EXPECT_TRUE(UiCrispTextScaler::getPalette(static_cast<ColorBlindMode>(99)).mode == COLOR_BLIND_NEUTRAL);
}

void testConfigSanitization()
{
	UiCrispTextConfig dirty;
	dirty.uiScalingFactor  = makeNaN();
	dirty.useManualScale   = true;
	dirty.crispTextMode    = true;
	dirty.overscanFraction = makePosInf();
	dirty.osDpiScaleHint   = makeNegInf();
	dirty.colorBlindMode   = static_cast<ColorBlindMode>(42);
	dirty.enabled          = true;

	UiCrispTextScaler scaler(dirty);
	const UiCrispTextConfig& clean = scaler.getConfig();
	EXPECT_APPROX(clean.uiScalingFactor, 1.0f, 0.0f);
	EXPECT_APPROX(clean.overscanFraction, 0.0f, 0.0f);
	EXPECT_APPROX(clean.osDpiScaleHint, 0.0f, 0.0f);
	EXPECT_TRUE(clean.colorBlindMode == COLOR_BLIND_NEUTRAL);
	EXPECT_APPROX(scaler.resolveScale(0.0f, -10.0f), 1.0f, 0.0f);
}

} // anonymous namespace

int main()
{
	testAutoDpiScalingAndClassification();
	testManualOverrideAndCrispMode();
	testPixelGridSnapping();
	testSafeAreaAndOverscanClamping();
	testWcagLuminanceAndContrast();
	testColorBlindPalettesAndRemapper();
	testConfigSanitization();

	if (g_failures == 0)
	{
		printf("PASS: %d/%d checks passed\n", g_checks, g_checks);
		return 0;
	}
	printf("FAIL: %d/%d checks failed\n", g_failures, g_checks);
	return 1;
}

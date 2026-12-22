// ======================================================================
//
// UiCrispTextScaler.cpp
//
// Wave 5.2 Item #11 — Readable 4K UI & Crisp Text Scaler.
// Zero heap allocations, zero GPU usage, zero external SDKs,
// strictly VS2013 Update 5 (v120), C++98, and C++11 compliant.
//
// ======================================================================

#include "UiCrispTextScaler.h"

#include <float.h>
#include <math.h>
#include <stddef.h>
#include <string.h>

namespace swg
{
namespace nextgen
{
namespace uihooks
{

// ======================================================================
// Static constants
// ======================================================================

const float UiCrispTextScaler::kReferenceWidth         = 1920.0f;
const float UiCrispTextScaler::kReferenceHeight        = 1080.0f;
const float UiCrispTextScaler::kMinScaleFactor         = 1.0f;
const float UiCrispTextScaler::kMaxScaleFactor         = 2.5f;

const float UiCrispTextScaler::kMaxOverscanFraction    = 0.25f;
const float UiCrispTextScaler::kActionSafeOverscan     = 0.035f;
const float UiCrispTextScaler::kTitleSafeOverscan      = 0.05f;
const float UiCrispTextScaler::kStandardHudAspect      = 16.0f / 9.0f;

const float UiCrispTextScaler::kWcagAALargeMinContrast = 3.0f;
const float UiCrispTextScaler::kWcagAAMinContrast      = 4.5f;
const float UiCrispTextScaler::kWcagAAAMinContrast     = 7.0f;

// ======================================================================
// Internal file-scope helpers (zero allocation, C++98/C++11/v120 clean)
// ======================================================================

namespace
{

static float clampFloat(float value, float minVal, float maxVal)
{
	if (value < minVal)
	{
		return minVal;
	}
	if (value > maxVal)
	{
		return maxVal;
	}
	return value;
}

static double clampDouble01(double value)
{
	if (value < 0.0)
	{
		return 0.0;
	}
	if (value > 1.0)
	{
		return 1.0;
	}
	return value;
}

static uint8_t float01ToByte(double value)
{
	const double clamped = clampDouble01(value);
	const int    scaled  = static_cast<int>(floor(clamped * 255.0 + 0.5));
	if (scaled < 0)
	{
		return 0;
	}
	if (scaled > 255)
	{
		return 255;
	}
	return static_cast<uint8_t>(scaled);
}

static double srgbByteToLinear(uint8_t channel)
{
	const double s = static_cast<double>(channel) / 255.0;
	if (s <= 0.04045)
	{
		return s / 12.92;
	}
	return pow((s + 0.055) / 1.055, 2.4);
}

static double linearToSrgb01(double linearVal)
{
	const double c = clampDouble01(linearVal);
	if (c <= 0.0031308)
	{
		return c * 12.92;
	}
	return 1.055 * pow(c, 1.0 / 2.4) - 0.055;
}

static double linearLuminance(double rLin, double gLin, double bLin)
{
	return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
}

static double contrastRatioFromLuminance(double lumA, double lumB)
{
	const double hi = (lumA >= lumB) ? lumA : lumB;
	const double lo = (lumA >= lumB) ? lumB : lumA;
	return (hi + 0.05) / (lo + 0.05);
}

// Machado et al. (2009) physiologically validated severity-1.0 simulation
// matrices in linear sRGB. Every row sums to 1.0000, preserving neutral grays.
static void applyMachadoMatrix(ColorBlindMode mode,
                               double rIn, double gIn, double bIn,
                               double& rOut, double& gOut, double& bOut)
{
	switch (mode)
	{
	case COLOR_BLIND_PROTANOPIA:
		rOut =  0.152286 * rIn + 1.052583 * gIn - 0.204868 * bIn;
		gOut =  0.114503 * rIn + 0.786281 * gIn + 0.099216 * bIn;
		bOut = -0.003882 * rIn - 0.048116 * gIn + 1.051998 * bIn;
		break;

	case COLOR_BLIND_DEUTERANOPIA:
		rOut =  0.367322 * rIn + 0.860646 * gIn - 0.227968 * bIn;
		gOut =  0.280085 * rIn + 0.672501 * gIn + 0.047413 * bIn;
		bOut = -0.011820 * rIn + 0.042940 * gIn + 0.968881 * bIn;
		break;

	case COLOR_BLIND_TRITANOPIA:
		rOut =  1.255528 * rIn - 0.076749 * gIn - 0.178779 * bIn;
		gOut = -0.078411 * rIn + 0.930809 * gIn + 0.147602 * bIn;
		bOut =  0.004733 * rIn + 0.691367 * gIn + 0.303900 * bIn;
		break;

	case COLOR_BLIND_NEUTRAL:
	default:
		rOut = rIn;
		gOut = gIn;
		bOut = bIn;
		break;
	}
}

static double normalizeSignedZero(double v)
{
	return (v == 0.0) ? 0.0 : v;
}

static float normalizeSignedZeroF(float v)
{
	return (v == 0.0f) ? 0.0f : v;
}

static int readRawColorBlindMode(const ColorBlindMode& mode)
{
	int raw = 0;
	const size_t n = (sizeof(ColorBlindMode) < sizeof(raw)) ? sizeof(ColorBlindMode) : sizeof(raw);
	memcpy(&raw, &mode, n);
	return raw;
}

static UiColorRgba blendTowardLinearTarget(double rLin, double gLin, double bLin,
                                           double targetLin, double t, uint8_t alpha)
{
	const double r = rLin + (targetLin - rLin) * t;
	const double g = gLin + (targetLin - gLin) * t;
	const double b = bLin + (targetLin - bLin) * t;
	return UiColorRgba(
		float01ToByte(linearToSrgb01(r)),
		float01ToByte(linearToSrgb01(g)),
		float01ToByte(linearToSrgb01(b)),
		alpha);
}

static bool searchContrastTowardTarget(double rLin, double gLin, double bLin,
                                       double bgLum, double targetLin, double minRatio,
                                       uint8_t alpha, UiColorRgba& outColor)
{
	const UiColorRgba extreme = blendTowardLinearTarget(rLin, gLin, bLin, targetLin, 1.0, alpha);
	const double extremeLum = linearLuminance(
		srgbByteToLinear(extreme.r),
		srgbByteToLinear(extreme.g),
		srgbByteToLinear(extreme.b));

	if (contrastRatioFromLuminance(extremeLum, bgLum) < minRatio)
	{
		return false;
	}

	// Binary search for the smallest blend step toward white or black that meets
	// minRatio after 8-bit sRGB quantization, preserving original hue as closely
	// as possible.
	double lo = 0.0;
	double hi = 1.0;
	UiColorRgba best = extreme;

	for (int iter = 0; iter < 16; ++iter)
	{
		const double mid = 0.5 * (lo + hi);
		const UiColorRgba candidate = blendTowardLinearTarget(rLin, gLin, bLin, targetLin, mid, alpha);
		const double candLum = linearLuminance(
			srgbByteToLinear(candidate.r),
			srgbByteToLinear(candidate.g),
			srgbByteToLinear(candidate.b));

		if (contrastRatioFromLuminance(candLum, bgLum) >= minRatio)
		{
			best = candidate;
			hi   = mid;
		}
		else
		{
			lo = mid;
		}
	}

	outColor = best;
	return true;
}

} // anonymous namespace

// ======================================================================
// Construction & configuration
// ======================================================================

UiCrispTextScaler::UiCrispTextScaler()
	: m_config()
{
}

UiCrispTextScaler::UiCrispTextScaler(const UiCrispTextConfig& config)
	: m_config(sanitizeConfig(config))
{
}

void UiCrispTextScaler::setConfig(const UiCrispTextConfig& config)
{
	m_config = sanitizeConfig(config);
}

void UiCrispTextScaler::reset()
{
	m_config = UiCrispTextConfig();
}

void UiCrispTextScaler::setEnabled(bool enabled)
{
	m_config.enabled = enabled;
}

void UiCrispTextScaler::setManualUiScalingFactor(float factor)
{
	m_config.useManualScale  = true;
	m_config.uiScalingFactor = sanitizeScaleFactor(factor);
}

void UiCrispTextScaler::clearManualUiScalingFactor()
{
	m_config.useManualScale  = false;
	m_config.uiScalingFactor = kMinScaleFactor;
}

void UiCrispTextScaler::setCrispTextMode(bool crisp)
{
	m_config.crispTextMode = crisp;
}

void UiCrispTextScaler::setOverscanFraction(float fraction)
{
	m_config.overscanFraction = sanitizeOverscanFraction(fraction);
}

void UiCrispTextScaler::setOsDpiScaleHint(float hint)
{
	if (!isFiniteFloat(hint) || hint <= 0.0f)
	{
		m_config.osDpiScaleHint = 0.0f;
	}
	else
	{
		m_config.osDpiScaleHint = clampFloat(hint, kMinScaleFactor, kMaxScaleFactor);
	}
}

void UiCrispTextScaler::setConstrainUltrawideHud(bool constrain)
{
	m_config.constrainUltrawideHud = constrain;
}

void UiCrispTextScaler::setColorBlindMode(ColorBlindMode mode)
{
	m_config.colorBlindMode = sanitizeColorBlindMode(readRawColorBlindMode(mode));
}

void UiCrispTextScaler::setEnforceHighContrast(bool enforce)
{
	m_config.enforceHighContrast = enforce;
}

// ======================================================================
// Instance convenience methods
// ======================================================================

float UiCrispTextScaler::resolveScale(float viewportWidth, float viewportHeight) const
{
	return computeEffectiveScale(m_config, viewportWidth, viewportHeight);
}

float UiCrispTextScaler::resolveFontSizePx(float baseFontSizePx, float viewportWidth, float viewportHeight) const
{
	const float scale = computeEffectiveScale(m_config, viewportWidth, viewportHeight);
	return computeScaledFontSizePx(baseFontSizePx, scale, m_config.enabled && m_config.crispTextMode);
}

UiScaleSnapshot UiCrispTextScaler::buildSnapshot(float viewportWidth, float viewportHeight) const
{
	UiScaleSnapshot snap;
	snap.viewportWidth   = sanitizeViewportDimension(viewportWidth);
	snap.viewportHeight  = sanitizeViewportDimension(viewportHeight);
	snap.displayClass    = classifyDisplay(snap.viewportWidth, snap.viewportHeight);
	snap.autoDpiScale    = computeAutoDpiScale(snap.viewportWidth, snap.viewportHeight, m_config.osDpiScaleHint);
	snap.effectiveScale  = computeEffectiveScale(m_config, snap.viewportWidth, snap.viewportHeight);
	snap.usedManualScale = m_config.enabled && m_config.useManualScale;
	snap.crispTextMode   = m_config.enabled && m_config.crispTextMode;
	snap.safeArea        = computeActiveSafeArea(snap.viewportWidth, snap.viewportHeight);
	return snap;
}

float UiCrispTextScaler::snapGlyphCoord(float coord) const
{
	return snapToPixelGrid(coord, m_config.enabled && m_config.crispTextMode);
}

UiPoint UiCrispTextScaler::snapGlyphPoint(const UiPoint& pt) const
{
	return snapPointToPixelGrid(pt, m_config.enabled && m_config.crispTextMode);
}

UiRect UiCrispTextScaler::snapGlyphRect(const UiRect& rect) const
{
	return snapGlyphRectToPixelGrid(rect, m_config.enabled && m_config.crispTextMode);
}

UiRect UiCrispTextScaler::computeActiveSafeArea(float viewportWidth, float viewportHeight) const
{
	if (!m_config.enabled)
	{
		return computeSafeAreaRect(viewportWidth, viewportHeight, 0.0f);
	}
	if (m_config.constrainUltrawideHud)
	{
		return computeCenteredAspectSafeArea(viewportWidth, viewportHeight, m_config.overscanFraction, kStandardHudAspect);
	}
	return computeSafeAreaRect(viewportWidth, viewportHeight, m_config.overscanFraction);
}

UiRect UiCrispTextScaler::clampHudRect(const UiRect& rect, float viewportWidth, float viewportHeight) const
{
	const UiRect safe = computeActiveSafeArea(viewportWidth, viewportHeight);
	return clampRectToSafeArea(rect, safe);
}

UiPalette UiCrispTextScaler::getActivePalette() const
{
	if (!m_config.enabled)
	{
		return getPalette(COLOR_BLIND_NEUTRAL);
	}
	return getPalette(m_config.colorBlindMode);
}

UiColorRgba UiCrispTextScaler::remapUiColor(const UiColorRgba& fg, const UiColorRgba& bg) const
{
	if (!m_config.enabled)
	{
		return fg;
	}
	if (m_config.enforceHighContrast)
	{
		return remapColorWithContrast(fg, bg, m_config.colorBlindMode, kWcagAAMinContrast);
	}
	return remapColorForMode(fg, m_config.colorBlindMode);
}

// ======================================================================
// Sanitization helpers
// ======================================================================

bool UiCrispTextScaler::isFiniteFloat(float value)
{
	// False for NaN, +Inf, and -Inf; true for all finite IEEE-754 floats.
	return (value >= -FLT_MAX) && (value <= FLT_MAX);
}

float UiCrispTextScaler::sanitizeFloat(float value, float fallback)
{
	if (!isFiniteFloat(value))
	{
		return isFiniteFloat(fallback) ? normalizeSignedZeroF(fallback) : 0.0f;
	}
	return normalizeSignedZeroF(value);
}

float UiCrispTextScaler::sanitizeViewportDimension(float dim)
{
	if (!isFiniteFloat(dim) || dim <= 0.0f)
	{
		return 0.0f;
	}
	return normalizeSignedZeroF(dim);
}

float UiCrispTextScaler::sanitizeScaleFactor(float scale)
{
	if (!isFiniteFloat(scale) || scale <= 0.0f)
	{
		return kMinScaleFactor;
	}
	return clampFloat(scale, kMinScaleFactor, kMaxScaleFactor);
}

float UiCrispTextScaler::sanitizeOverscanFraction(float fraction)
{
	if (!isFiniteFloat(fraction) || fraction <= 0.0f)
	{
		return 0.0f;
	}
	return clampFloat(fraction, 0.0f, kMaxOverscanFraction);
}

ColorBlindMode UiCrispTextScaler::sanitizeColorBlindMode(int mode)
{
	if (mode < static_cast<int>(COLOR_BLIND_NEUTRAL) || mode >= static_cast<int>(COLOR_BLIND_MODE_COUNT))
	{
		return COLOR_BLIND_NEUTRAL;
	}
	return static_cast<ColorBlindMode>(mode);
}

UiCrispTextConfig UiCrispTextScaler::sanitizeConfig(const UiCrispTextConfig& config)
{
	UiCrispTextConfig out;
	out.uiScalingFactor       = sanitizeScaleFactor(config.uiScalingFactor);
	out.useManualScale        = config.useManualScale;
	out.crispTextMode         = config.crispTextMode;
	out.overscanFraction      = sanitizeOverscanFraction(config.overscanFraction);
	if (!isFiniteFloat(config.osDpiScaleHint) || config.osDpiScaleHint <= 0.0f)
	{
		out.osDpiScaleHint = 0.0f;
	}
	else
	{
		out.osDpiScaleHint = clampFloat(config.osDpiScaleHint, kMinScaleFactor, kMaxScaleFactor);
	}
	out.constrainUltrawideHud = config.constrainUltrawideHud;
	out.colorBlindMode        = sanitizeColorBlindMode(readRawColorBlindMode(config.colorBlindMode));
	out.enforceHighContrast   = config.enforceHighContrast;
	out.enabled               = config.enabled;
	return out;
}

// ======================================================================
// Display classification & DPI scaling
// ======================================================================

DisplayClass UiCrispTextScaler::classifyDisplay(float viewportWidth, float viewportHeight)
{
	const float w = sanitizeViewportDimension(viewportWidth);
	const float h = sanitizeViewportDimension(viewportHeight);
	if (w <= 0.0f || h <= 0.0f)
	{
		return DISPLAY_UNKNOWN;
	}

	const float aspect = w / h;
	if (aspect >= 3.1f)
	{
		return DISPLAY_SUPER_ULTRAWIDE;
	}
	if (aspect >= 2.1f)
	{
		return DISPLAY_ULTRAWIDE;
	}

	if (h < 1000.0f)
	{
		return DISPLAY_BELOW_1080P;
	}
	if (h <= 1260.0f)
	{
		return DISPLAY_STANDARD_1080P;
	}
	if (h <= 1650.0f)
	{
		return DISPLAY_QHD_1440P;
	}
	if (h <= 2400.0f)
	{
		return DISPLAY_UHD_4K;
	}
	return DISPLAY_ABOVE_4K;
}

float UiCrispTextScaler::computeAutoDpiScale(float viewportWidth, float viewportHeight, float osDpiScaleHint)
{
	const float w = sanitizeViewportDimension(viewportWidth);
	const float h = sanitizeViewportDimension(viewportHeight);

	float resScale = kMinScaleFactor;
	if (w > 0.0f && h > 0.0f)
	{
		const float scaleW = w / kReferenceWidth;
		const float scaleH = h / kReferenceHeight;
		// Aspect-preserving HUD scale: matches height/1080 for 16:9, 21:9, and 32:9
		// while preventing oversized UI on narrow or portrait windows.
		const float rawScale = (scaleW < scaleH) ? scaleW : scaleH;
		resScale = sanitizeScaleFactor(rawScale);
	}

	if (isFiniteFloat(osDpiScaleHint) && osDpiScaleHint > 0.0f)
	{
		const float hint = sanitizeScaleFactor(osDpiScaleHint);
		if (hint > resScale)
		{
			resScale = hint;
		}
	}

	return clampFloat(resScale, kMinScaleFactor, kMaxScaleFactor);
}

float UiCrispTextScaler::computeEffectiveScale(const UiCrispTextConfig& config,
                                               float viewportWidth,
                                               float viewportHeight)
{
	if (!config.enabled)
	{
		return kMinScaleFactor;
	}

	if (config.useManualScale)
	{
		return sanitizeScaleFactor(config.uiScalingFactor);
	}

	return computeAutoDpiScale(viewportWidth, viewportHeight, config.osDpiScaleHint);
}

float UiCrispTextScaler::computeScaledFontSizePx(float baseFontSizePx, float effectiveScale, bool crispTextMode)
{
	if (!isFiniteFloat(baseFontSizePx) || baseFontSizePx <= 0.0f)
	{
		return 0.0f;
	}

	const float scale  = sanitizeScaleFactor(effectiveScale);
	const float scaled = baseFontSizePx * scale;
	if (!isFiniteFloat(scaled) || scaled <= 0.0f)
	{
		return 0.0f;
	}

	if (!crispTextMode)
	{
		return normalizeSignedZeroF(scaled);
	}

	const float snapped = snapToPixelGrid(scaled);
	return (snapped < 1.0f) ? 1.0f : snapped;
}

// ======================================================================
// Pixel-grid glyph snapping
// ======================================================================

float UiCrispTextScaler::snapToPixelGrid(float value)
{
	if (!isFiniteFloat(value))
	{
		return 0.0f;
	}

	// Perform rounding in double precision so values just under x.5 (such as
	// 0.49999997f) do not round up to 0.5f+0.5f due to float32 precision loss.
	const double snapped = normalizeSignedZero(floor(static_cast<double>(value) + 0.5));
	const float  result  = static_cast<float>(snapped);
	if (!isFiniteFloat(result))
	{
		return 0.0f;
	}
	return normalizeSignedZeroF(result);
}

float UiCrispTextScaler::snapToPixelGrid(float value, bool crispTextMode)
{
	if (!crispTextMode)
	{
		return sanitizeFloat(value, 0.0f);
	}
	return snapToPixelGrid(value);
}

UiPoint UiCrispTextScaler::snapPointToPixelGrid(const UiPoint& pt, bool crispTextMode)
{
	return UiPoint(
		snapToPixelGrid(pt.x, crispTextMode),
		snapToPixelGrid(pt.y, crispTextMode));
}

UiRect UiCrispTextScaler::snapGlyphRectToPixelGrid(const UiRect& rect, bool crispTextMode)
{
	const float sx = sanitizeFloat(rect.x, 0.0f);
	const float sy = sanitizeFloat(rect.y, 0.0f);
	float       sw = sanitizeFloat(rect.width, 0.0f);
	float       sh = sanitizeFloat(rect.height, 0.0f);
	if (sw < 0.0f)
	{
		sw = 0.0f;
	}
	if (sh < 0.0f)
	{
		sh = 0.0f;
	}

	if (!crispTextMode)
	{
		return UiRect(sx, sy, sw, sh);
	}

	// Snap origin and size independently so glyph dimensions stay stable
	// across sub-pixel translations without shimmering width/height.
	return UiRect(
		snapToPixelGrid(sx),
		snapToPixelGrid(sy),
		snapToPixelGrid(sw),
		snapToPixelGrid(sh));
}

// ======================================================================
// Safe-area / overscan rect clamping
// ======================================================================

UiRect UiCrispTextScaler::computeSafeAreaRect(float viewportWidth,
                                              float viewportHeight,
                                              float overscanFraction)
{
	const float w = sanitizeViewportDimension(viewportWidth);
	const float h = sanitizeViewportDimension(viewportHeight);
	if (w <= 0.0f || h <= 0.0f)
	{
		return UiRect(0.0f, 0.0f, 0.0f, 0.0f);
	}

	const float inset   = sanitizeOverscanFraction(overscanFraction);
	const float marginX = w * inset;
	const float marginY = h * inset;
	float       safeW   = w - 2.0f * marginX;
	float       safeH   = h - 2.0f * marginY;
	if (safeW < 0.0f)
	{
		safeW = 0.0f;
	}
	if (safeH < 0.0f)
	{
		safeH = 0.0f;
	}

	return UiRect(marginX, marginY, safeW, safeH);
}

UiRect UiCrispTextScaler::computeSafeAreaRect(float viewportWidth,
                                              float viewportHeight,
                                              const UiMargins& margins)
{
	const float w = sanitizeViewportDimension(viewportWidth);
	const float h = sanitizeViewportDimension(viewportHeight);
	if (w <= 0.0f || h <= 0.0f)
	{
		return UiRect(0.0f, 0.0f, 0.0f, 0.0f);
	}

	float left   = sanitizeFloat(margins.left, 0.0f);
	float top    = sanitizeFloat(margins.top, 0.0f);
	float right  = sanitizeFloat(margins.right, 0.0f);
	float bottom = sanitizeFloat(margins.bottom, 0.0f);

	if (left < 0.0f)   { left   = 0.0f; }
	if (top < 0.0f)    { top    = 0.0f; }
	if (right < 0.0f)  { right  = 0.0f; }
	if (bottom < 0.0f) { bottom = 0.0f; }

	if (left + right >= w)
	{
		const float center = 0.5f * w;
		left  = center;
		right = w - center;
	}
	if (top + bottom >= h)
	{
		const float center = 0.5f * h;
		top    = center;
		bottom = h - center;
	}

	float safeW = w - left - right;
	float safeH = h - top - bottom;
	if (safeW < 0.0f) { safeW = 0.0f; }
	if (safeH < 0.0f) { safeH = 0.0f; }

	return UiRect(left, top, safeW, safeH);
}

UiRect UiCrispTextScaler::computeCenteredAspectSafeArea(float viewportWidth,
                                                        float viewportHeight,
                                                        float overscanFraction,
                                                        float maxAspectRatio)
{
	UiRect base = computeSafeAreaRect(viewportWidth, viewportHeight, overscanFraction);
	if (base.width <= 0.0f || base.height <= 0.0f)
	{
		return base;
	}
	if (!isFiniteFloat(maxAspectRatio) || maxAspectRatio <= 0.0f)
	{
		return base;
	}

	const float maxWidth = base.height * maxAspectRatio;
	if (isFiniteFloat(maxWidth) && maxWidth > 0.0f && base.width > maxWidth)
	{
		const float excess = base.width - maxWidth;
		base.x    += 0.5f * excess;
		base.width = maxWidth;
	}

	return base;
}

UiRect UiCrispTextScaler::clampRectToSafeArea(const UiRect& rect, const UiRect& safeArea)
{
	const float sx = sanitizeFloat(safeArea.x, 0.0f);
	const float sy = sanitizeFloat(safeArea.y, 0.0f);
	float       sw = sanitizeFloat(safeArea.width, 0.0f);
	float       sh = sanitizeFloat(safeArea.height, 0.0f);
	if (sw <= 0.0f || sh <= 0.0f)
	{
		return UiRect(sx, sy, 0.0f, 0.0f);
	}

	float rx = sanitizeFloat(rect.x, sx);
	float ry = sanitizeFloat(rect.y, sy);
	float rw = sanitizeFloat(rect.width, 0.0f);
	float rh = sanitizeFloat(rect.height, 0.0f);
	if (rw < 0.0f) { rw = 0.0f; }
	if (rh < 0.0f) { rh = 0.0f; }

	if (rw > sw) { rw = sw; }
	if (rh > sh) { rh = sh; }

	const float maxX = sx + (sw - rw);
	const float maxY = sy + (sh - rh);

	rx = clampFloat(rx, sx, maxX);
	ry = clampFloat(ry, sy, maxY);

	return UiRect(normalizeSignedZeroF(rx), normalizeSignedZeroF(ry), rw, rh);
}

UiRect UiCrispTextScaler::clampRectToViewport(const UiRect& rect,
                                              float viewportWidth,
                                              float viewportHeight,
                                              float overscanFraction)
{
	const UiRect safe = computeSafeAreaRect(viewportWidth, viewportHeight, overscanFraction);
	return clampRectToSafeArea(rect, safe);
}

// ======================================================================
// Color packing / unpacking
// ======================================================================

uint32_t UiCrispTextScaler::packArgb(const UiColorRgba& color)
{
	return (static_cast<uint32_t>(color.a) << 24)
	     | (static_cast<uint32_t>(color.r) << 16)
	     | (static_cast<uint32_t>(color.g) <<  8)
	     |  static_cast<uint32_t>(color.b);
}

UiColorRgba UiCrispTextScaler::unpackArgb(uint32_t argb)
{
	return UiColorRgba(
		static_cast<uint8_t>((argb >> 16) & 0xFFu),
		static_cast<uint8_t>((argb >>  8) & 0xFFu),
		static_cast<uint8_t>( argb        & 0xFFu),
		static_cast<uint8_t>((argb >> 24) & 0xFFu));
}

// ======================================================================
// WCAG 2.1 relative luminance & contrast ratio
// ======================================================================

float UiCrispTextScaler::computeRelativeLuminance(const UiColorRgba& color)
{
	const double lum = linearLuminance(
		srgbByteToLinear(color.r),
		srgbByteToLinear(color.g),
		srgbByteToLinear(color.b));
	return static_cast<float>(clampDouble01(lum));
}

float UiCrispTextScaler::computeContrastRatio(const UiColorRgba& fg, const UiColorRgba& bg)
{
	const double lumFg = linearLuminance(
		srgbByteToLinear(fg.r),
		srgbByteToLinear(fg.g),
		srgbByteToLinear(fg.b));
	const double lumBg = linearLuminance(
		srgbByteToLinear(bg.r),
		srgbByteToLinear(bg.g),
		srgbByteToLinear(bg.b));
	return static_cast<float>(contrastRatioFromLuminance(lumFg, lumBg));
}

bool UiCrispTextScaler::meetsWcagAALarge(const UiColorRgba& fg, const UiColorRgba& bg)
{
	return computeContrastRatio(fg, bg) >= kWcagAALargeMinContrast;
}

bool UiCrispTextScaler::meetsWcagAA(const UiColorRgba& fg, const UiColorRgba& bg)
{
	return computeContrastRatio(fg, bg) >= kWcagAAMinContrast;
}

bool UiCrispTextScaler::meetsWcagAAA(const UiColorRgba& fg, const UiColorRgba& bg)
{
	return computeContrastRatio(fg, bg) >= kWcagAAAMinContrast;
}

// ======================================================================
// Color-blind high-contrast palettes & remapper
// ======================================================================

const char* UiCrispTextScaler::colorBlindModeName(ColorBlindMode mode)
{
	switch (sanitizeColorBlindMode(readRawColorBlindMode(mode)))
	{
	case COLOR_BLIND_PROTANOPIA:   return "protanopia";
	case COLOR_BLIND_DEUTERANOPIA: return "deuteranopia";
	case COLOR_BLIND_TRITANOPIA:   return "tritanopia";
	case COLOR_BLIND_NEUTRAL:
	default:                       return "neutral";
	}
}

UiPalette UiCrispTextScaler::getPalette(ColorBlindMode mode)
{
	const ColorBlindMode safeMode = sanitizeColorBlindMode(readRawColorBlindMode(mode));
	UiPalette pal;
	pal.mode = safeMode;

	switch (safeMode)
	{
	case COLOR_BLIND_PROTANOPIA:
		pal.background    = UiColorRgba( 12,  16,  24, 255);
		pal.surface       = UiColorRgba( 24,  32,  46, 255);
		pal.textPrimary   = UiColorRgba(244, 246, 250, 255);
		pal.textSecondary = UiColorRgba(182, 194, 210, 255);
		pal.border        = UiColorRgba(124, 142, 168, 255);
		pal.friendly      = UiColorRgba( 86, 188, 255, 255); // Sky blue
		pal.hostile       = UiColorRgba(255, 196,  64, 255); // Amber/gold
		pal.warning       = UiColorRgba(255, 232, 130, 255); // Pale yellow
		pal.neutral       = UiColorRgba(188, 198, 214, 255); // Cool light gray
		pal.accent        = UiColorRgba(116, 216, 255, 255); // Cyan
		pal.highlight     = UiColorRgba(255, 212, 102, 255); // Warm gold
		break;

	case COLOR_BLIND_DEUTERANOPIA:
		pal.background    = UiColorRgba( 12,  16,  24, 255);
		pal.surface       = UiColorRgba( 24,  32,  46, 255);
		pal.textPrimary   = UiColorRgba(244, 246, 250, 255);
		pal.textSecondary = UiColorRgba(182, 194, 210, 255);
		pal.border        = UiColorRgba(124, 142, 168, 255);
		pal.friendly      = UiColorRgba( 78, 182, 255, 255); // Blue
		pal.hostile       = UiColorRgba(255, 178,  72, 255); // Orange-amber
		pal.warning       = UiColorRgba(255, 230, 128, 255); // Bright yellow
		pal.neutral       = UiColorRgba(186, 198, 216, 255); // Light slate
		pal.accent        = UiColorRgba(122, 218, 255, 255); // Bright cyan
		pal.highlight     = UiColorRgba(255, 204, 108, 255); // Amber highlight
		break;

	case COLOR_BLIND_TRITANOPIA:
		pal.background    = UiColorRgba( 12,  16,  24, 255);
		pal.surface       = UiColorRgba( 24,  32,  46, 255);
		pal.textPrimary   = UiColorRgba(244, 246, 250, 255);
		pal.textSecondary = UiColorRgba(182, 194, 210, 255);
		pal.border        = UiColorRgba(124, 142, 168, 255);
		pal.friendly      = UiColorRgba( 72, 224, 214, 255); // Teal/cyan
		pal.hostile       = UiColorRgba(255, 104, 124, 255); // Coral red
		pal.warning       = UiColorRgba(255, 164, 196, 255); // Rose pink
		pal.neutral       = UiColorRgba(194, 200, 210, 255); // Neutral silver
		pal.accent        = UiColorRgba(110, 238, 228, 255); // Bright aqua
		pal.highlight     = UiColorRgba(255, 142, 158, 255); // Salmon highlight
		break;

	case COLOR_BLIND_NEUTRAL:
	default:
		pal.background    = UiColorRgba( 12,  16,  24, 255);
		pal.surface       = UiColorRgba( 24,  32,  46, 255);
		pal.textPrimary   = UiColorRgba(240, 244, 248, 255);
		pal.textSecondary = UiColorRgba(176, 190, 206, 255);
		pal.border        = UiColorRgba(118, 138, 162, 255);
		pal.friendly      = UiColorRgba( 86, 214, 138, 255); // Green
		pal.hostile       = UiColorRgba(255, 112, 112, 255); // Red
		pal.warning       = UiColorRgba(255, 206,  84, 255); // Gold
		pal.neutral       = UiColorRgba(168, 196, 224, 255); // Cool blue-gray
		pal.accent        = UiColorRgba( 96, 190, 255, 255); // Sky blue
		pal.highlight     = UiColorRgba(148, 224, 255, 255); // Ice blue
		break;
	}

	return pal;
}

bool UiCrispTextScaler::validatePaletteContrast(const UiPalette& palette, float minRatio)
{
	const float target = (!isFiniteFloat(minRatio) || minRatio <= 0.0f)
		? kWcagAAMinContrast
		: clampFloat(minRatio, 1.0f, 21.0f);

	const UiColorRgba fgRoles[9] = {
		palette.textPrimary,
		palette.textSecondary,
		palette.border,
		palette.friendly,
		palette.hostile,
		palette.warning,
		palette.neutral,
		palette.accent,
		palette.highlight
	};

	for (int i = 0; i < 9; ++i)
	{
		if (computeContrastRatio(fgRoles[i], palette.background) < target)
		{
			return false;
		}
		if (computeContrastRatio(fgRoles[i], palette.surface) < target)
		{
			return false;
		}
	}

	return true;
}

UiColorRgba UiCrispTextScaler::simulateColorBlindness(const UiColorRgba& input, ColorBlindMode mode)
{
	const ColorBlindMode safeMode = sanitizeColorBlindMode(readRawColorBlindMode(mode));
	if (safeMode == COLOR_BLIND_NEUTRAL)
	{
		return input;
	}

	const double rLin = srgbByteToLinear(input.r);
	const double gLin = srgbByteToLinear(input.g);
	const double bLin = srgbByteToLinear(input.b);

	double rSim = rLin;
	double gSim = gLin;
	double bSim = bLin;
	applyMachadoMatrix(safeMode, rLin, gLin, bLin, rSim, gSim, bSim);

	return UiColorRgba(
		float01ToByte(linearToSrgb01(rSim)),
		float01ToByte(linearToSrgb01(gSim)),
		float01ToByte(linearToSrgb01(bSim)),
		input.a);
}

UiColorRgba UiCrispTextScaler::remapColorForMode(const UiColorRgba& input, ColorBlindMode mode)
{
	const ColorBlindMode safeMode = sanitizeColorBlindMode(readRawColorBlindMode(mode));
	if (safeMode == COLOR_BLIND_NEUTRAL)
	{
		return input;
	}

	const double rLin = srgbByteToLinear(input.r);
	const double gLin = srgbByteToLinear(input.g);
	const double bLin = srgbByteToLinear(input.b);

	double rSim = rLin;
	double gSim = gLin;
	double bSim = bLin;
	applyMachadoMatrix(safeMode, rLin, gLin, bLin, rSim, gSim, bSim);

	rSim = clampDouble01(rSim);
	gSim = clampDouble01(gSim);
	bSim = clampDouble01(bSim);

	const double errR = rLin - rSim;
	const double errG = gLin - gSim;
	const double errB = bLin - bSim;

	double shiftR = 0.0;
	double shiftG = 0.0;
	double shiftB = 0.0;

	if (safeMode == COLOR_BLIND_PROTANOPIA || safeMode == COLOR_BLIND_DEUTERANOPIA)
	{
		// Redistribute lost red-green signal into green and blue channels.
		shiftR = 0.0;
		shiftG = 0.7 * errR + errG;
		shiftB = 0.7 * errR + errB;
	}
	else
	{
		// Tritanopia: redistribute lost blue-yellow signal into red and green.
		shiftR = errR + 0.7 * errB;
		shiftG = errG + 0.7 * errB;
		shiftB = 0.0;
	}

	return UiColorRgba(
		float01ToByte(linearToSrgb01(rLin + shiftR)),
		float01ToByte(linearToSrgb01(gLin + shiftG)),
		float01ToByte(linearToSrgb01(bLin + shiftB)),
		input.a);
}

UiColorRgba UiCrispTextScaler::enforceMinContrast(const UiColorRgba& fg,
                                                    const UiColorRgba& bg,
                                                    float minRatio)
{
	const double target = (!isFiniteFloat(minRatio) || minRatio <= 0.0f)
		? static_cast<double>(kWcagAAMinContrast)
		: static_cast<double>(clampFloat(minRatio, 1.0f, 21.0f));

	const double rLin  = srgbByteToLinear(fg.r);
	const double gLin  = srgbByteToLinear(fg.g);
	const double bLin  = srgbByteToLinear(fg.b);
	const double fgLum = linearLuminance(rLin, gLin, bLin);
	const double bgLum = linearLuminance(
		srgbByteToLinear(bg.r),
		srgbByteToLinear(bg.g),
		srgbByteToLinear(bg.b));

	if (contrastRatioFromLuminance(fgLum, bgLum) >= target)
	{
		return fg;
	}

	const double whiteContrast = contrastRatioFromLuminance(1.0, bgLum);
	const double blackContrast = contrastRatioFromLuminance(0.0, bgLum);

	// Try the direction with greater contrast headroom first; fall back to the
	// opposite direction if needed. White vs. black guarantees >= 4.60:1 against
	// every possible sRGB background color.
	const double primaryTarget   = (whiteContrast >= blackContrast) ? 1.0 : 0.0;
	const double secondaryTarget = (whiteContrast >= blackContrast) ? 0.0 : 1.0;

	UiColorRgba result = fg;
	if (searchContrastTowardTarget(rLin, gLin, bLin, bgLum, primaryTarget, target, fg.a, result))
	{
		return result;
	}
	if (searchContrastTowardTarget(rLin, gLin, bLin, bgLum, secondaryTarget, target, fg.a, result))
	{
		return result;
	}

	return (whiteContrast >= blackContrast)
		? UiColorRgba(255, 255, 255, fg.a)
		: UiColorRgba(  0,   0,   0, fg.a);
}

UiColorRgba UiCrispTextScaler::remapColorWithContrast(const UiColorRgba& fg,
                                                      const UiColorRgba& bg,
                                                      ColorBlindMode mode,
                                                      float minRatio)
{
	const UiColorRgba remapped = remapColorForMode(fg, mode);
	return enforceMinContrast(remapped, bg, minRatio);
}

} // namespace uihooks
} // namespace nextgen
} // namespace swg

// ======================================================================
//
// UiCrispTextScaler.h
//
// Wave 5.2 Item #11 — Readable 4K UI & Crisp Text Scaler.
//
// Provides:
//   - Auto DPI scale computation for 1080p / 1440p / 4K / ultrawide
//     viewports clamped strictly to [1.0f, 2.5f], with manual
//     `uiScalingFactor` override and `crispTextMode` toggle.
//   - Pixel-grid glyph snapping (`snapToPixelGrid`) to prevent blurry
//     half-texel font filtering.
//   - Safe-area / overscan rect clamping keeping HUD elements inside
//     the visible viewport (with optional ultrawide aspect constraint).
//   - Color-blind high-contrast UI palette remapper (neutral /
//     protanopia / deuteranopia / tritanopia) using Machado (2009)
//     linear-RGB Daltonization and WCAG 2.1 relative-luminance
//     contrast ratio verification (>= 4.5:1 AA).
//   - Full NaN, Inf, negative, and zero-viewport sanitization.
//
// ARCHITECTURAL GUARANTEES:
//   - 100% client-side, zero GPU usage, zero external SDKs.
//   - Zero heap allocations (pure POD / inline value types).
//   - Strictly VS2013 Update 5 (v120), C++98, and C++11 compliant.
//
// ======================================================================

#ifndef INCLUDED_UiNextGenHooks_UiCrispTextScaler_H
#define INCLUDED_UiNextGenHooks_UiCrispTextScaler_H

#include <stdint.h>

namespace swg
{
namespace nextgen
{
namespace uihooks
{

// ======================================================================
// Enumerations
// ======================================================================

enum DisplayClass
{
	DISPLAY_UNKNOWN         = 0,
	DISPLAY_BELOW_1080P     = 1,
	DISPLAY_STANDARD_1080P  = 2,
	DISPLAY_QHD_1440P       = 3,
	DISPLAY_UHD_4K          = 4,
	DISPLAY_ULTRAWIDE       = 5,
	DISPLAY_SUPER_ULTRAWIDE = 6,
	DISPLAY_ABOVE_4K        = 7
};

enum ColorBlindMode
{
	COLOR_BLIND_NEUTRAL      = 0,
	COLOR_BLIND_PROTANOPIA   = 1,
	COLOR_BLIND_DEUTERANOPIA = 2,
	COLOR_BLIND_TRITANOPIA   = 3,
	COLOR_BLIND_MODE_COUNT   = 4
};

// ======================================================================
// POD geometry, color, palette, and configuration structs
// ======================================================================

struct UiPoint
{
	float x;
	float y;

	UiPoint()
		: x(0.0f)
		, y(0.0f)
	{
	}

	UiPoint(float inX, float inY)
		: x(inX)
		, y(inY)
	{
	}
};

struct UiRect
{
	float x;
	float y;
	float width;
	float height;

	UiRect()
		: x(0.0f)
		, y(0.0f)
		, width(0.0f)
		, height(0.0f)
	{
	}

	UiRect(float inX, float inY, float inWidth, float inHeight)
		: x(inX)
		, y(inY)
		, width(inWidth)
		, height(inHeight)
	{
	}
};

struct UiMargins
{
	float left;
	float top;
	float right;
	float bottom;

	UiMargins()
		: left(0.0f)
		, top(0.0f)
		, right(0.0f)
		, bottom(0.0f)
	{
	}

	UiMargins(float inLeft, float inTop, float inRight, float inBottom)
		: left(inLeft)
		, top(inTop)
		, right(inRight)
		, bottom(inBottom)
	{
	}
};

struct UiColorRgba
{
	uint8_t r;
	uint8_t g;
	uint8_t b;
	uint8_t a;

	UiColorRgba()
		: r(0)
		, g(0)
		, b(0)
		, a(255)
	{
	}

	UiColorRgba(uint8_t inR, uint8_t inG, uint8_t inB, uint8_t inA)
		: r(inR)
		, g(inG)
		, b(inB)
		, a(inA)
	{
	}

	UiColorRgba(uint8_t inR, uint8_t inG, uint8_t inB)
		: r(inR)
		, g(inG)
		, b(inB)
		, a(255)
	{
	}
};

struct UiPalette
{
	ColorBlindMode mode;
	UiColorRgba    background;
	UiColorRgba    surface;
	UiColorRgba    textPrimary;
	UiColorRgba    textSecondary;
	UiColorRgba    border;
	UiColorRgba    friendly;
	UiColorRgba    hostile;
	UiColorRgba    warning;
	UiColorRgba    neutral;
	UiColorRgba    accent;
	UiColorRgba    highlight;

	UiPalette()
		: mode(COLOR_BLIND_NEUTRAL)
		, background(12, 16, 24, 255)
		, surface(24, 32, 46, 255)
		, textPrimary(240, 244, 248, 255)
		, textSecondary(176, 190, 206, 255)
		, border(118, 138, 162, 255)
		, friendly(86, 214, 138, 255)
		, hostile(255, 112, 112, 255)
		, warning(255, 206, 84, 255)
		, neutral(168, 196, 224, 255)
		, accent(96, 190, 255, 255)
		, highlight(148, 224, 255, 255)
	{
	}
};

struct UiCrispTextConfig
{
	float          uiScalingFactor;       // Manual override factor; clamped to [1.0f, 2.5f]
	bool           useManualScale;        // True -> use uiScalingFactor; false -> auto DPI scale
	bool           crispTextMode;         // True -> snap glyphs & font sizes to pixel grid
	float          overscanFraction;      // Per-edge inset fraction in [0.0f, 0.25f]
	float          osDpiScaleHint;        // Optional OS DPI scale hint (0.0f = unused)
	bool           constrainUltrawideHud; // True -> center HUD safe area within 16:9 on ultrawide
	ColorBlindMode colorBlindMode;        // Active palette / remapping mode
	bool           enforceHighContrast;   // True -> guarantee WCAG AA (>= 4.5:1) when remapping
	bool           enabled;               // Safe kill switch (default: true)

	UiCrispTextConfig()
		: uiScalingFactor(1.0f)
		, useManualScale(false)
		, crispTextMode(true)
		, overscanFraction(0.0f)
		, osDpiScaleHint(0.0f)
		, constrainUltrawideHud(false)
		, colorBlindMode(COLOR_BLIND_NEUTRAL)
		, enforceHighContrast(true)
		, enabled(true)
	{
	}
};

struct UiScaleSnapshot
{
	DisplayClass displayClass;
	float        viewportWidth;
	float        viewportHeight;
	float        autoDpiScale;
	float        effectiveScale;
	bool         usedManualScale;
	bool         crispTextMode;
	UiRect       safeArea;

	UiScaleSnapshot()
		: displayClass(DISPLAY_UNKNOWN)
		, viewportWidth(0.0f)
		, viewportHeight(0.0f)
		, autoDpiScale(1.0f)
		, effectiveScale(1.0f)
		, usedManualScale(false)
		, crispTextMode(true)
		, safeArea()
	{
	}
};

// ======================================================================
// UiCrispTextScaler
// ======================================================================

class UiCrispTextScaler
{
public:

	// Scaling constants
	static const float kReferenceWidth;
	static const float kReferenceHeight;
	static const float kMinScaleFactor;
	static const float kMaxScaleFactor;

	// Safe-area / overscan constants
	static const float kMaxOverscanFraction;
	static const float kActionSafeOverscan;
	static const float kTitleSafeOverscan;
	static const float kStandardHudAspect;

	// WCAG 2.1 contrast thresholds
	static const float kWcagAALargeMinContrast;
	static const float kWcagAAMinContrast;
	static const float kWcagAAAMinContrast;

	// Construction
	UiCrispTextScaler();
	explicit UiCrispTextScaler(const UiCrispTextConfig& config);

	// Configuration accessors
	void                     setConfig(const UiCrispTextConfig& config);
	const UiCrispTextConfig& getConfig() const { return m_config; }
	void                     reset();

	void setEnabled(bool enabled);
	bool isEnabled() const { return m_config.enabled; }

	void  setManualUiScalingFactor(float factor);
	void  clearManualUiScalingFactor();
	bool  isUsingManualScale() const { return m_config.useManualScale; }
	float getManualUiScalingFactor() const { return m_config.uiScalingFactor; }

	void setCrispTextMode(bool crisp);
	bool isCrispTextMode() const { return m_config.crispTextMode; }

	void  setOverscanFraction(float fraction);
	float getOverscanFraction() const { return m_config.overscanFraction; }

	void  setOsDpiScaleHint(float hint);
	float getOsDpiScaleHint() const { return m_config.osDpiScaleHint; }

	void setConstrainUltrawideHud(bool constrain);
	bool isUltrawideHudConstrained() const { return m_config.constrainUltrawideHud; }

	void           setColorBlindMode(ColorBlindMode mode);
	ColorBlindMode getColorBlindMode() const { return m_config.colorBlindMode; }

	void setEnforceHighContrast(bool enforce);
	bool isHighContrastEnforced() const { return m_config.enforceHighContrast; }

	// Instance convenience helpers (respect active m_config and `enabled`)
	float           resolveScale(float viewportWidth, float viewportHeight) const;
	float           resolveFontSizePx(float baseFontSizePx, float viewportWidth, float viewportHeight) const;
	UiScaleSnapshot buildSnapshot(float viewportWidth, float viewportHeight) const;
	float           snapGlyphCoord(float coord) const;
	UiPoint         snapGlyphPoint(const UiPoint& pt) const;
	UiRect          snapGlyphRect(const UiRect& rect) const;
	UiRect          computeActiveSafeArea(float viewportWidth, float viewportHeight) const;
	UiRect          clampHudRect(const UiRect& rect, float viewportWidth, float viewportHeight) const;
	UiPalette       getActivePalette() const;
	UiColorRgba     remapUiColor(const UiColorRgba& fg, const UiColorRgba& bg) const;

	// ------------------------------------------------------------------
	// Stateless pure utilities
	// ------------------------------------------------------------------

	// Sanitization helpers
	static bool              isFiniteFloat(float value);
	static float             sanitizeFloat(float value, float fallback);
	static float             sanitizeViewportDimension(float dim);
	static float             sanitizeScaleFactor(float scale);
	static float             sanitizeOverscanFraction(float fraction);
	static ColorBlindMode    sanitizeColorBlindMode(int mode);
	static UiCrispTextConfig sanitizeConfig(const UiCrispTextConfig& config);

	// Display classification & DPI scaling
	static DisplayClass classifyDisplay(float viewportWidth, float viewportHeight);
	static float        computeAutoDpiScale(float viewportWidth, float viewportHeight, float osDpiScaleHint = 0.0f);
	static float        computeEffectiveScale(const UiCrispTextConfig& config, float viewportWidth, float viewportHeight);
	static float        computeScaledFontSizePx(float baseFontSizePx, float effectiveScale, bool crispTextMode);

	// Pixel-grid glyph snapping (prevents blurry half-texel font filtering)
	static float   snapToPixelGrid(float value);
	static float   snapToPixelGrid(float value, bool crispTextMode);
	static UiPoint snapPointToPixelGrid(const UiPoint& pt, bool crispTextMode);
	static UiRect  snapGlyphRectToPixelGrid(const UiRect& rect, bool crispTextMode);

	// Safe-area / overscan rect clamping
	static UiRect computeSafeAreaRect(float viewportWidth, float viewportHeight, float overscanFraction);
	static UiRect computeSafeAreaRect(float viewportWidth, float viewportHeight, const UiMargins& margins);
	static UiRect computeCenteredAspectSafeArea(float viewportWidth, float viewportHeight, float overscanFraction, float maxAspectRatio);
	static UiRect clampRectToSafeArea(const UiRect& rect, const UiRect& safeArea);
	static UiRect clampRectToViewport(const UiRect& rect, float viewportWidth, float viewportHeight, float overscanFraction);

	// Color packing / unpacking helpers (0xAARRGGBB)
	static uint32_t    packArgb(const UiColorRgba& color);
	static UiColorRgba unpackArgb(uint32_t argb);

	// WCAG 2.1 relative luminance & contrast helpers
	static float computeRelativeLuminance(const UiColorRgba& color);
	static float computeContrastRatio(const UiColorRgba& fg, const UiColorRgba& bg);
	static bool  meetsWcagAALarge(const UiColorRgba& fg, const UiColorRgba& bg);
	static bool  meetsWcagAA(const UiColorRgba& fg, const UiColorRgba& bg);
	static bool  meetsWcagAAA(const UiColorRgba& fg, const UiColorRgba& bg);

	// Color-blind high-contrast palettes & remapper
	static const char* colorBlindModeName(ColorBlindMode mode);
	static UiPalette   getPalette(ColorBlindMode mode);
	static bool        validatePaletteContrast(const UiPalette& palette, float minRatio = 4.5f);
	static UiColorRgba simulateColorBlindness(const UiColorRgba& input, ColorBlindMode mode);
	static UiColorRgba remapColorForMode(const UiColorRgba& input, ColorBlindMode mode);
	static UiColorRgba enforceMinContrast(const UiColorRgba& fg, const UiColorRgba& bg, float minRatio = 4.5f);
	static UiColorRgba remapColorWithContrast(const UiColorRgba& fg, const UiColorRgba& bg, ColorBlindMode mode, float minRatio = 4.5f);

private:

	UiCrispTextConfig m_config;
};

} // namespace uihooks
} // namespace nextgen
} // namespace swg

#endif // INCLUDED_UiNextGenHooks_UiCrispTextScaler_H

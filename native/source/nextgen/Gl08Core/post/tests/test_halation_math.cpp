// ============================================================================
// test_halation_math.cpp
// Standalone CPU-only unit test mirroring Gl08Core/post/shaders/halation_scatter.frag
//
// Zero GPU / Vulkan dependency. Verifies:
//   1. strength == 0.0 (default) bit-identical passthrough (incl. negative, -0.0, HDR, alpha)
//   2. negative / NaN strength & force-disable kill-switch passthrough
//   3. soft quadratic HDR thresholding (exact zero below threshold-knee, C1 knee, monotonicity)
//   4. warm red-orange emulsion tint & spectral radial falloff (R > G > B, G/R & B/R drop with r)
//   5. spatial scatter around an HDR impulse (symmetry, radial decay, zero outside radius, clamp)
//   6. zero NaN/Inf/negative outputs on adversarial HDR, negative, Inf, and NaN inputs
//   7. flat sub-threshold image unchanged with strength > 0.0
//   8. linear scaling with strength below maxContribution clamp
// ============================================================================

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <limits>
#include <vector>

namespace halation_ref
{

inline constexpr float kHalationMaxHdr      = 65000.0f;
inline constexpr float kHalationMaxStrength = 8.0f;
inline constexpr float kHalationMaxRadiusPx = 64.0f;
inline constexpr float kHalationMaxFalloff  = 16.0f;
inline constexpr float kHalationMaxTint     = 4.0f;
inline constexpr float kHalationMaxDecay    = 8.0f;
inline constexpr float kTwoPi               = 6.28318530718f;

inline constexpr int kRingCount = 2;
inline constexpr int kTapsPerRing = 8;
inline constexpr std::array<float, kRingCount> kRingNormRadii{0.42f, 1.00f};
inline constexpr std::array<float, kRingCount> kRingAngleOffsets{0.0f, 0.3926990817f};

struct Vec2
{
    float x = 0.0f;
    float y = 0.0f;
};

struct Vec3
{
    float r = 0.0f;
    float g = 0.0f;
    float b = 0.0f;
};

struct Vec4
{
    float r = 0.0f;
    float g = 0.0f;
    float b = 0.0f;
    float a = 1.0f;
};

struct HalationPushConstants
{
    Vec2  invResolution{0.0f, 0.0f};
    float strength        = 0.0f; // Default: completely disabled
    float threshold       = 1.5f;
    float knee            = 0.5f;
    float radiusPx        = 8.0f;
    float falloff         = 2.2f;
    float maxContribution = 4.0f;
    Vec4  tintAndDecay{1.00f, 0.28f, 0.06f, 1.0f};
};
static_assert(sizeof(HalationPushConstants) == 48u, "Must match GLSL push_constant layout (48 bytes)");

inline float sanitizeFiniteNonNeg(float x, float fallbackVal, float maxVal) noexcept
{
    if (std::isnan(x))
    {
        return fallbackVal;
    }
    if (std::isinf(x))
    {
        return (x > 0.0f) ? maxVal : 0.0f;
    }
    return std::clamp(x, 0.0f, maxVal);
}

inline Vec3 sanitizeHdrRgb(Vec3 c) noexcept
{
    return Vec3{
        sanitizeFiniteNonNeg(c.r, 0.0f, kHalationMaxHdr),
        sanitizeFiniteNonNeg(c.g, 0.0f, kHalationMaxHdr),
        sanitizeFiniteNonNeg(c.b, 0.0f, kHalationMaxHdr),
    };
}

inline Vec3 extractHalationHighlight(Vec3 c, float safeThresh, float safeKnee) noexcept
{
    const float peak = std::max(c.r, std::max(c.g, c.b));
    if (!(peak > 1e-5f))
    {
        return Vec3{0.0f, 0.0f, 0.0f};
    }

    float soft = std::clamp(peak - safeThresh + safeKnee, 0.0f, 2.0f * safeKnee);
    soft = (soft * soft) / std::max(4.0f * safeKnee, 1e-4f);
    const float excess = std::max(soft, peak - safeThresh);
    const float weight = std::clamp(excess / peak, 0.0f, 1.0f);
    return Vec3{c.r * weight, c.g * weight, c.b * weight};
}

inline Vec3 halationRingTint(Vec3 safeTint, float rNorm, float safeDecay) noexcept
{
    const float rn = std::clamp(rNorm, 0.0f, 1.0f);
    return Vec3{
        safeTint.r,
        safeTint.g * std::exp(-rn * 1.4f * safeDecay),
        safeTint.b * std::exp(-rn * 3.0f * safeDecay),
    };
}

struct Image2D
{
    int width = 0;
    int height = 0;
    std::vector<Vec4> pixels;

    Vec4 sampleLinearClamp(Vec2 uv) const noexcept
    {
        const float u = std::clamp(uv.x, 0.0f, 1.0f);
        const float v = std::clamp(uv.y, 0.0f, 1.0f);
        const float fx = std::clamp(u * static_cast<float>(width) - 0.5f, 0.0f, static_cast<float>(width - 1));
        const float fy = std::clamp(v * static_cast<float>(height) - 0.5f, 0.0f, static_cast<float>(height - 1));

        const int x0 = static_cast<int>(std::floor(fx));
        const int y0 = static_cast<int>(std::floor(fy));
        const int x1 = std::min(x0 + 1, width - 1);
        const int y1 = std::min(y0 + 1, height - 1);
        const float tx = fx - static_cast<float>(x0);
        const float ty = fy - static_cast<float>(y0);

        const auto lerp4 = [](Vec4 a, Vec4 b, float t) noexcept -> Vec4 {
            return Vec4{
                a.r + (b.r - a.r) * t,
                a.g + (b.g - a.g) * t,
                a.b + (b.b - a.b) * t,
                a.a + (b.a - a.a) * t,
            };
        };

        const Vec4 p00 = pixels[static_cast<std::size_t>(y0 * width + x0)];
        const Vec4 p10 = pixels[static_cast<std::size_t>(y0 * width + x1)];
        const Vec4 p01 = pixels[static_cast<std::size_t>(y1 * width + x0)];
        const Vec4 p11 = pixels[static_cast<std::size_t>(y1 * width + x1)];
        return lerp4(lerp4(p00, p10, tx), lerp4(p01, p11, tx), ty);
    }

    Vec4 texel(int x, int y) const noexcept
    {
        return pixels[static_cast<std::size_t>(y * width + x)];
    }
};

inline Vec4 runHalationFragment(
    const Image2D& img,
    Vec2 vUv,
    const HalationPushConstants& pc,
    uint32_t specForceDisable = 0u) noexcept
{
    const Vec4 baseSample = img.sampleLinearClamp(vUv);

    if (specForceDisable != 0u || !(pc.strength > 0.0f))
    {
        return baseSample;
    }

    const float safeInvW     = sanitizeFiniteNonNeg(pc.invResolution.x, 0.0f, 1.0f);
    const float safeInvH     = sanitizeFiniteNonNeg(pc.invResolution.y, 0.0f, 1.0f);
    const float safeRadiusPx = sanitizeFiniteNonNeg(pc.radiusPx, 0.0f, kHalationMaxRadiusPx);
    if (!(safeInvW > 0.0f) || !(safeInvH > 0.0f) || !(safeRadiusPx > 0.0f))
    {
        return baseSample;
    }

    const float safeStrength   = sanitizeFiniteNonNeg(pc.strength, 0.0f, kHalationMaxStrength);
    const float safeThresh     = sanitizeFiniteNonNeg(pc.threshold, 1.5f, kHalationMaxHdr);
    const float safeKnee       = std::max(sanitizeFiniteNonNeg(pc.knee, 0.5f, kHalationMaxHdr), 1e-4f);
    const float safeFalloff    = sanitizeFiniteNonNeg(pc.falloff, 2.2f, kHalationMaxFalloff);
    const float safeMaxContrib = sanitizeFiniteNonNeg(pc.maxContribution, 4.0f, kHalationMaxHdr);
    const float safeDecay      = sanitizeFiniteNonNeg(pc.tintAndDecay.a, 1.0f, kHalationMaxDecay);
    const Vec3  safeTint{
        sanitizeFiniteNonNeg(pc.tintAndDecay.r, 1.00f, kHalationMaxTint),
        sanitizeFiniteNonNeg(pc.tintAndDecay.g, 0.28f, kHalationMaxTint),
        sanitizeFiniteNonNeg(pc.tintAndDecay.b, 0.06f, kHalationMaxTint),
    };

    if (!(safeStrength > 0.0f) || !(safeMaxContrib > 0.0f))
    {
        return baseSample;
    }

    const Vec2 invRes{safeInvW, safeInvH};
    const Vec2 safeUv{std::clamp(vUv.x, 0.0f, 1.0f), std::clamp(vUv.y, 0.0f, 1.0f)};

    Vec3  scatterAccum{0.0f, 0.0f, 0.0f};
    float weightSum = 0.0f;

    for (int ring = 0; ring < kRingCount; ++ring)
    {
        const float rNorm    = kRingNormRadii[static_cast<std::size_t>(ring)];
        const float rPx      = rNorm * safeRadiusPx;
        const float ringW    = std::exp(-rNorm * safeFalloff);
        const Vec3  ringTint = halationRingTint(safeTint, rNorm, safeDecay);
        const float angleOff = kRingAngleOffsets[static_cast<std::size_t>(ring)];

        for (int i = 0; i < kTapsPerRing; ++i)
        {
            const float angle = angleOff + (static_cast<float>(i) / static_cast<float>(kTapsPerRing)) * kTwoPi;
            const Vec2 dir{std::cos(angle), std::sin(angle)};
            const Vec2 tapUv{
                std::clamp(safeUv.x + dir.x * (rPx * invRes.x), 0.0f, 1.0f),
                std::clamp(safeUv.y + dir.y * (rPx * invRes.y), 0.0f, 1.0f),
            };

            const Vec4 tapSample = img.sampleLinearClamp(tapUv);
            const Vec3 hdrTap    = sanitizeHdrRgb(Vec3{tapSample.r, tapSample.g, tapSample.b});
            const Vec3 highlight = extractHalationHighlight(hdrTap, safeThresh, safeKnee);

            scatterAccum.r += highlight.r * ringTint.r * ringW;
            scatterAccum.g += highlight.g * ringTint.g * ringW;
            scatterAccum.b += highlight.b * ringTint.b * ringW;
            weightSum      += ringW;
        }
    }

    const Vec3 normScatter = (weightSum > 1e-6f)
        ? Vec3{scatterAccum.r / weightSum, scatterAccum.g / weightSum, scatterAccum.b / weightSum}
        : Vec3{0.0f, 0.0f, 0.0f};
    const Vec3 halation{
        std::min(normScatter.r * safeStrength, safeMaxContrib),
        std::min(normScatter.g * safeStrength, safeMaxContrib),
        std::min(normScatter.b * safeStrength, safeMaxContrib),
    };
    const Vec3 baseRgb = sanitizeHdrRgb(Vec3{baseSample.r, baseSample.g, baseSample.b});

    return Vec4{
        std::min(baseRgb.r + halation.r, kHalationMaxHdr),
        std::min(baseRgb.g + halation.g, kHalationMaxHdr),
        std::min(baseRgb.b + halation.b, kHalationMaxHdr),
        baseSample.a,
    };
}

} // namespace halation_ref

static int g_passed = 0;
static int g_failed = 0;

static void check(bool cond, const char* msg)
{
    if (cond)
    {
        ++g_passed;
    }
    else
    {
        ++g_failed;
        std::printf("  [FAIL] %s\n", msg);
    }
}

static bool bitEqualVec4(const halation_ref::Vec4& a, const halation_ref::Vec4& b) noexcept
{
    return std::memcmp(&a, &b, sizeof(halation_ref::Vec4)) == 0;
}

static bool isFiniteNonNeg(const halation_ref::Vec4& v) noexcept
{
    return std::isfinite(v.r) && v.r >= 0.0f &&
           std::isfinite(v.g) && v.g >= 0.0f &&
           std::isfinite(v.b) && v.b >= 0.0f &&
           std::isfinite(v.a);
}

int main()
{
    using namespace halation_ref;

    const float qnan = std::numeric_limits<float>::quiet_NaN();
    const float pinf = std::numeric_limits<float>::infinity();
    const float ninf = -std::numeric_limits<float>::infinity();

    std::printf("=== Gl08Core Halation Scatter CPU Math Unit Tests ===\n");

    // ------------------------------------------------------------------------
    // Test 1: strength == 0.0 (default) bit-identical identity
    // ------------------------------------------------------------------------
    {
        Image2D img{4, 4, std::vector<Vec4>(16, Vec4{0.0f, 0.0f, 0.0f, 1.0f})};
        img.pixels[0] = Vec4{12.5f, 3.25f, 0.125f, 0.73f};
        img.pixels[5] = Vec4{-0.5f, -0.0f, 100.0f, 0.42f};
        img.pixels[10] = Vec4{70000.0f, 0.00001f, 2.0f, 0.99f};

        HalationPushConstants pc{}; // default strength == 0.0f
        check(pc.strength == 0.0f, "Default push-constant strength must be 0.0");
        pc.invResolution = {0.25f, 0.25f};

        for (int y = 0; y < img.height; ++y)
        {
            for (int x = 0; x < img.width; ++x)
            {
                const Vec2 uv{(x + 0.5f) / 4.0f, (y + 0.5f) / 4.0f};
                const Vec4 expected = img.sampleLinearClamp(uv);
                const Vec4 actual = runHalationFragment(img, uv, pc);
                check(bitEqualVec4(actual, expected), "strength==0.0 must be bit-identical");
            }
        }
    }

    // ------------------------------------------------------------------------
    // Test 2: negative / NaN strength & static kill-switch passthrough
    // ------------------------------------------------------------------------
    {
        Image2D img{4, 4, std::vector<Vec4>(16, Vec4{25.0f, 25.0f, 25.0f, 0.5f})};
        const Vec2 uv{0.5f, 0.5f};
        const Vec4 expected = img.sampleLinearClamp(uv);

        HalationPushConstants pcNeg{};
        pcNeg.invResolution = {0.25f, 0.25f};
        pcNeg.strength = -1.5f;
        check(bitEqualVec4(runHalationFragment(img, uv, pcNeg), expected), "negative strength passthrough");

        HalationPushConstants pcNan{};
        pcNan.invResolution = {0.25f, 0.25f};
        pcNan.strength = qnan;
        check(bitEqualVec4(runHalationFragment(img, uv, pcNan), expected), "NaN strength passthrough");

        HalationPushConstants pcForceOff{};
        pcForceOff.invResolution = {0.25f, 0.25f};
        pcForceOff.strength = 2.0f;
        check(bitEqualVec4(runHalationFragment(img, uv, pcForceOff, 1u), expected), "kSpecForceDisableHalation passthrough");
    }

    // ------------------------------------------------------------------------
    // Test 3: Soft quadratic highlight threshold & monotonicity
    // ------------------------------------------------------------------------
    {
        const float thresh = 1.5f;
        const float knee = 0.5f;

        const Vec3 zeroBelow = extractHalationHighlight(Vec3{0.99f, 0.5f, 0.2f}, thresh, knee);
        check(zeroBelow.r == 0.0f && zeroBelow.g == 0.0f && zeroBelow.b == 0.0f, "Strictly zero below threshold-knee");

        const Vec3 exactEdge = extractHalationHighlight(Vec3{1.0f, 1.0f, 1.0f}, thresh, knee);
        check(exactEdge.r == 0.0f && exactEdge.g == 0.0f && exactEdge.b == 0.0f, "Zero right at threshold-knee");

        // C1 continuity check at peak == threshold + knee
        const Vec3 atKneeTop = extractHalationHighlight(Vec3{2.0f, 2.0f, 2.0f}, thresh, knee);
        check(std::fabs(atKneeTop.r - 0.5f) < 1e-5f, "Continuous knee top equals peak - threshold (0.5)");

        // Monotonic increase across [0.0, 100.0]
        float prevR = -1.0f;
        for (float v : {0.0f, 0.5f, 1.0f, 1.25f, 1.5f, 1.75f, 2.0f, 5.0f, 20.0f, 100.0f})
        {
            const Vec3 h = extractHalationHighlight(Vec3{v, v * 0.5f, v * 0.25f}, thresh, knee);
            check(std::isfinite(h.r) && std::isfinite(h.g) && std::isfinite(h.b), "Highlight extraction finite");
            check(h.r >= prevR, "Highlight extraction monotonically non-decreasing");
            prevR = h.r;
        }
        check(prevR > 95.0f, "Extreme HDR highlight retains strong linear excess energy");
    }

    // ------------------------------------------------------------------------
    // Test 4: Warm red-orange tint & spectral radial falloff
    // ------------------------------------------------------------------------
    {
        const Vec3 baseTint{1.00f, 0.28f, 0.06f};
        const Vec3 inner = halationRingTint(baseTint, 0.42f, 1.0f);
        const Vec3 outer = halationRingTint(baseTint, 1.00f, 1.0f);

        check(inner.r > inner.g && inner.g > inner.b && inner.b > 0.0f, "Inner ring warm red-orange ordering (R>G>B>0)");
        check(outer.r > outer.g && outer.g > outer.b && outer.b > 0.0f, "Outer ring deep red ordering (R>G>B>0)");
        check(inner.r == outer.r, "Red channel preserved across emulsion scatter distance");
        check((outer.g / outer.r) < (inner.g / inner.r), "Green/Red ratio falls with scatter distance");
        check((outer.b / outer.r) < (inner.b / inner.r), "Blue/Red ratio falls with scatter distance");
        check((outer.b / outer.g) < (inner.b / inner.g), "Blue attenuates faster than green (redward shift)");
    }

    // ------------------------------------------------------------------------
    // Test 5: Spatial scatter on synthetic HDR impulse image (33x33)
    // ------------------------------------------------------------------------
    {
        constexpr int W = 33;
        constexpr int H = 33;
        Image2D img{W, H, std::vector<Vec4>(W * H, Vec4{0.0f, 0.0f, 0.0f, 1.0f})};
        // White HDR impulse at center (16, 16) + 1-ring neighbors for reliable tap coverage
        for (int dy = -1; dy <= 1; ++dy)
        {
            for (int dx = -1; dx <= 1; ++dx)
            {
                img.pixels[static_cast<std::size_t>((16 + dy) * W + (16 + dx))] = Vec4{30.0f, 30.0f, 30.0f, 1.0f};
            }
        }

        HalationPushConstants pc{};
        pc.invResolution = {1.0f / W, 1.0f / H};
        pc.strength = 0.65f;
        pc.threshold = 1.5f;
        pc.knee = 0.5f;
        pc.radiusPx = 6.0f;
        pc.falloff = 2.2f;
        pc.maxContribution = 4.0f;

        const Vec2 uvNear{(16.5f + 2.52f) / W, 16.5f / H}; // inner ring (0.42 * 6.0) hits center core
        const float outerAng = kRingAngleOffsets[1];       // pi/8 matches outer ring tap direction
        const Vec2 uvFar{
            (16.5f + std::cos(outerAng) * 6.0f) / W,
            (16.5f + std::sin(outerAng) * 6.0f) / H,
        };
        const Vec2 uvOut{0.5f / W, 0.5f / H};              // far corner, strictly zero

        const Vec4 nearPx = runHalationFragment(img, uvNear, pc);
        const Vec4 farPx  = runHalationFragment(img, uvFar, pc);
        const Vec4 outPx  = runHalationFragment(img, uvOut, pc);

        check(nearPx.r > 0.05f, "Near neighbor receives significant red halation");
        check(nearPx.r > nearPx.g && nearPx.g > nearPx.b, "Near scatter is warm red-orange");
        check(farPx.r > 0.0f && farPx.r < nearPx.r, "Halation decays radially from inner to outer ring");
        check(farPx.r > farPx.g && farPx.g > farPx.b, "Outer scatter remains red-dominant");
        check((farPx.g / farPx.r) < (nearPx.g / nearPx.r), "Outer scatter shifts redder than inner scatter");
        check(outPx.r == 0.0f && outPx.g == 0.0f && outPx.b == 0.0f, "Pixels well outside radius receive zero halation");

        // Isotropy / symmetry check (-x vs +x vs -y vs +y)
        const Vec4 symL = runHalationFragment(img, Vec2{(16 - 2.0f + 0.5f) / W, 16.5f / H}, pc);
        const Vec4 symR = runHalationFragment(img, Vec2{(16 + 2.0f + 0.5f) / W, 16.5f / H}, pc);
        const Vec4 symU = runHalationFragment(img, Vec2{16.5f / W, (16 - 2.0f + 0.5f) / H}, pc);
        const Vec4 symD = runHalationFragment(img, Vec2{16.5f / W, (16 + 2.0f + 0.5f) / H}, pc);
        check(std::fabs(symL.r - symR.r) < 1e-4f, "Horizontal symmetry L == R");
        check(std::fabs(symU.r - symD.r) < 1e-4f, "Vertical symmetry U == D");
        check(std::fabs(symR.r - symD.r) < 1e-4f, "Isotropic symmetry R == D");
    }

    // ------------------------------------------------------------------------
    // Test 6: Energy clamp & linearity with strength
    // ------------------------------------------------------------------------
    {
        Image2D img{8, 8, std::vector<Vec4>(64, Vec4{10.0f, 10.0f, 10.0f, 1.0f})};
        HalationPushConstants pc{};
        pc.invResolution = {1.0f / 8.0f, 1.0f / 8.0f};
        pc.strength = 0.25f;
        pc.maxContribution = 100.0f;

        const Vec4 s1 = runHalationFragment(img, Vec2{0.5f, 0.5f}, pc);
        pc.strength = 0.50f;
        const Vec4 s2 = runHalationFragment(img, Vec2{0.5f, 0.5f}, pc);
        const float h1 = s1.r - 10.0f;
        const float h2 = s2.r - 10.0f;
        check(std::fabs(h2 - 2.0f * h1) < 1e-4f, "Halation scales linearly with strength below clamp");

        // Clamp test on ultra-bright uniform HDR frame
        Image2D extreme{8, 8, std::vector<Vec4>(64, Vec4{5000.0f, 5000.0f, 5000.0f, 1.0f})};
        pc.strength = 4.0f;
        pc.maxContribution = 2.5f;
        const Vec4 clamped = runHalationFragment(extreme, Vec2{0.5f, 0.5f}, pc);
        check(std::fabs((clamped.r - 5000.0f) - 2.5f) < 1e-3f, "Halation contribution strictly clamped to maxContribution");
    }

    // ------------------------------------------------------------------------
    // Test 7: Adversarial NaN / Inf / negative HDR inputs & push constants
    // ------------------------------------------------------------------------
    {
        Image2D bad{4, 4, std::vector<Vec4>(16, Vec4{qnan, pinf, ninf, 0.8f})};
        bad.pixels[5] = Vec4{-50.0f, 1e30f, -1e30f, 0.8f};
        bad.pixels[6] = Vec4{qnan, qnan, qnan, 0.8f};
        bad.pixels[9] = Vec4{pinf, pinf, pinf, 0.8f};

        HalationPushConstants pc{};
        pc.invResolution = {0.25f, 0.25f};
        pc.strength = 1.0f;
        pc.threshold = qnan;
        pc.knee = ninf;
        pc.radiusPx = 4.0f;
        pc.falloff = qnan;
        pc.maxContribution = pinf;
        pc.tintAndDecay = Vec4{qnan, -2.0f, pinf, qnan};

        for (int y = 0; y < bad.height; ++y)
        {
            for (int x = 0; x < bad.width; ++x)
            {
                const Vec2 uv{(x + 0.5f) / 4.0f, (y + 0.5f) / 4.0f};
                const Vec4 out = runHalationFragment(bad, uv, pc);
                check(isFiniteNonNeg(out), "Adversarial NaN/Inf/negative inputs produce finite non-negative output");
            }
        }

        // Zero invResolution safe passthrough
        HalationPushConstants pcZeroRes{};
        pcZeroRes.invResolution = {0.0f, 0.0f};
        pcZeroRes.strength = 1.0f;
        const Vec4 safePass = runHalationFragment(bad, Vec2{0.125f, 0.125f}, pcZeroRes);
        check(bitEqualVec4(safePass, bad.sampleLinearClamp(Vec2{0.125f, 0.125f})), "Zero invResolution falls back cleanly");
    }

    // ------------------------------------------------------------------------
    // Test 8: Flat sub-threshold image unchanged even when strength > 0.0
    // ------------------------------------------------------------------------
    {
        Image2D flat{8, 8, std::vector<Vec4>(64, Vec4{0.4f, 0.6f, 0.8f, 1.0f})};
        HalationPushConstants pc{};
        pc.invResolution = {1.0f / 8.0f, 1.0f / 8.0f};
        pc.strength = 1.0f;
        pc.threshold = 1.5f;
        pc.knee = 0.5f;

        const Vec4 out = runHalationFragment(flat, Vec2{0.5f, 0.5f}, pc);
        check(out.r == 0.4f && out.g == 0.6f && out.b == 0.8f && out.a == 1.0f, "Flat sub-threshold image unchanged");
    }

    std::printf("RESULT: %d passed, %d failed\n", g_passed, g_failed);
    return (g_failed == 0) ? 0 : 1;
}

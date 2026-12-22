#version 460
// ============================================================================
// halation_scatter.frag
// SWG NextGen Gl08Core Optional Photographic Emulsion Halation Scatter Pass
// (Vulkan 1.3 / SPIR-V 1.6)
//
// Models back-scattered red-orange film emulsion halation around extreme HDR
// highlights. Longer red wavelengths penetrate the emulsion base and scatter
// further than green/blue, yielding a warm orange inner halo grading into a
// deeper crimson-red outer tail.
//
// ABI & Safety Guarantees:
//   - Standalone optional post-process shader (zero changes to ABI v1,
//     gl08_c_abi.h, existing descriptor bindings, or the 18-shader manifest).
//   - Default strength == 0.0 (and any strength <= 0.0 or NaN) immediately
//     returns the input texel bit-identically with zero extra texture taps.
//   - Specialization constant 0 (kSpecForceDisableHalation) allows static
//     compile-time elimination of the pass when non-zero.
//   - All active-path HDR inputs and push-constant parameters are sanitized
//     against NaN, Inf, and negative values.
// ============================================================================

layout(location = 0) in vec2 vUv;
layout(location = 0) out vec4 oColor;

// Optional static kill-switch (default 0u = runtime pc.strength controls pass).
layout(constant_id = 0) const uint kSpecForceDisableHalation = 0u;

// Full-screen linear HDR scene color input.
layout(set = 0, binding = 0) uniform sampler2D uHdrScene;

// Exact 48-byte push-constant block (well within Vulkan 128-byte minimum).
layout(push_constant) uniform HalationPushConstants {
    vec2  invResolution;   // offset  0 ( 8B): (1.0 / width, 1.0 / height)
    float strength;        // offset  8 ( 4B): 0.0 = disabled (bit-identical passthrough)
    float threshold;       // offset 12 ( 4B): HDR peak threshold (recommended: 1.5)
    float knee;            // offset 16 ( 4B): soft quadratic knee width (recommended: 0.5)
    float radiusPx;        // offset 20 ( 4B): outer scatter radius in pixels (recommended: 8.0)
    float falloff;         // offset 24 ( 4B): radial exp attenuation rate (recommended: 2.2)
    float maxContribution; // offset 28 ( 4B): per-channel energy clamp on scatter (recommended: 4.0)
    vec4  tintAndDecay;    // offset 32 (16B): rgb=emulsion tint (1.0, 0.28, 0.06), a=spectralDecay (1.0)
} pc;

const float kHalationMaxHdr      = 65000.0;
const float kHalationMaxStrength = 8.0;
const float kHalationMaxRadiusPx = 64.0;
const float kHalationMaxFalloff  = 16.0;
const float kHalationMaxTint     = 4.0;
const float kHalationMaxDecay    = 8.0;
const float kTwoPi               = 6.28318530718;

// 2 concentric 8-tap rings (16 total taps). Outer ring rotated by half-step
// (22.5 deg) for isotropic circular scatter without grid/cross artifacts.
const int   kRingCount = 2;
const int   kTapsPerRing = 8;
const float kRingNormRadii[2] = float[2](0.42, 1.00);
const float kRingAngleOffsets[2] = float[2](0.0, 0.3926990817); // 0, pi/8

float sanitizeFiniteNonNeg(float x, float fallbackVal, float maxVal)
{
    if (isnan(x))
    {
        return fallbackVal;
    }
    if (isinf(x))
    {
        return (x > 0.0) ? maxVal : 0.0;
    }
    return clamp(x, 0.0, maxVal);
}

vec3 sanitizeHdrRgb(vec3 c)
{
    return vec3(
        sanitizeFiniteNonNeg(c.r, 0.0, kHalationMaxHdr),
        sanitizeFiniteNonNeg(c.g, 0.0, kHalationMaxHdr),
        sanitizeFiniteNonNeg(c.b, 0.0, kHalationMaxHdr));
}

// Soft quadratic highlight extraction above threshold with C1 knee continuity.
// Strictly returns vec3(0.0) for pixels with peak <= (threshold - knee).
vec3 extractHalationHighlight(vec3 c, float safeThresh, float safeKnee)
{
    const float peak = max(c.r, max(c.g, c.b));
    if (!(peak > 1e-5))
    {
        return vec3(0.0);
    }

    float soft = clamp(peak - safeThresh + safeKnee, 0.0, 2.0 * safeKnee);
    soft = (soft * soft) / max(4.0 * safeKnee, 1e-4);
    const float excess = max(soft, peak - safeThresh);
    const float weight = clamp(excess / peak, 0.0, 1.0);
    return c * weight;
}

// Spectral emulsion scatter tint: shorter wavelengths (G, B) attenuate faster
// with radial distance than red, grading orange near the core to deep red outside.
vec3 halationRingTint(vec3 safeTint, float rNorm, float safeDecay)
{
    const float rn = clamp(rNorm, 0.0, 1.0);
    return vec3(
        safeTint.r,
        safeTint.g * exp(-rn * 1.4 * safeDecay),
        safeTint.b * exp(-rn * 3.0 * safeDecay));
}

void main()
{
    const vec4 baseSample = texture(uHdrScene, vUv);

    // Disabled path: return exact unmodified texel (bit-identical passthrough).
    // !(x > 0.0) catches 0.0, negative values, and NaN in a single branch.
    if (kSpecForceDisableHalation != 0u || !(pc.strength > 0.0))
    {
        oColor = baseSample;
        return;
    }

    const float safeInvW = sanitizeFiniteNonNeg(pc.invResolution.x, 0.0, 1.0);
    const float safeInvH = sanitizeFiniteNonNeg(pc.invResolution.y, 0.0, 1.0);
    const float safeRadiusPx = sanitizeFiniteNonNeg(pc.radiusPx, 0.0, kHalationMaxRadiusPx);
    if (!(safeInvW > 0.0) || !(safeInvH > 0.0) || !(safeRadiusPx > 0.0))
    {
        oColor = baseSample;
        return;
    }

    const float safeStrength = sanitizeFiniteNonNeg(pc.strength, 0.0, kHalationMaxStrength);
    const float safeThresh   = sanitizeFiniteNonNeg(pc.threshold, 1.5, kHalationMaxHdr);
    const float safeKnee     = max(sanitizeFiniteNonNeg(pc.knee, 0.5, kHalationMaxHdr), 1e-4);
    const float safeFalloff  = sanitizeFiniteNonNeg(pc.falloff, 2.2, kHalationMaxFalloff);
    const float safeMaxContrib = sanitizeFiniteNonNeg(pc.maxContribution, 4.0, kHalationMaxHdr);
    const float safeDecay    = sanitizeFiniteNonNeg(pc.tintAndDecay.a, 1.0, kHalationMaxDecay);
    const vec3  safeTint     = vec3(
        sanitizeFiniteNonNeg(pc.tintAndDecay.r, 1.00, kHalationMaxTint),
        sanitizeFiniteNonNeg(pc.tintAndDecay.g, 0.28, kHalationMaxTint),
        sanitizeFiniteNonNeg(pc.tintAndDecay.b, 0.06, kHalationMaxTint));

    if (!(safeStrength > 0.0) || !(safeMaxContrib > 0.0))
    {
        oColor = baseSample;
        return;
    }

    const vec2 invRes = vec2(safeInvW, safeInvH);
    const vec2 safeUv = clamp(vUv, vec2(0.0), vec2(1.0));

    vec3  scatterAccum = vec3(0.0);
    float weightSum    = 0.0;

    for (int ring = 0; ring < kRingCount; ++ring)
    {
        const float rNorm    = kRingNormRadii[ring];
        const float rPx      = rNorm * safeRadiusPx;
        const float ringW    = exp(-rNorm * safeFalloff);
        const vec3  ringTint = halationRingTint(safeTint, rNorm, safeDecay);
        const float angleOff = kRingAngleOffsets[ring];

        for (int i = 0; i < kTapsPerRing; ++i)
        {
            const float angle = angleOff + (float(i) / float(kTapsPerRing)) * kTwoPi;
            const vec2 dir    = vec2(cos(angle), sin(angle));
            const vec2 tapUv  = clamp(safeUv + dir * (rPx * invRes), vec2(0.0), vec2(1.0));

            const vec3 hdrTap    = sanitizeHdrRgb(texture(uHdrScene, tapUv).rgb);
            const vec3 highlight = extractHalationHighlight(hdrTap, safeThresh, safeKnee);

            scatterAccum += highlight * ringTint * ringW;
            weightSum    += ringW;
        }
    }

    const vec3 normalizedScatter = (weightSum > 1e-6) ? (scatterAccum / weightSum) : vec3(0.0);
    const vec3 halation = min(normalizedScatter * safeStrength, vec3(safeMaxContrib));
    const vec3 baseRgb  = sanitizeHdrRgb(baseSample.rgb);

    oColor = vec4(min(baseRgb + halation, vec3(kHalationMaxHdr)), baseSample.a);
}

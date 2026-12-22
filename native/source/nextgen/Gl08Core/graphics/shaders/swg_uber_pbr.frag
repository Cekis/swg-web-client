#version 460
// ============================================================================
// swg_uber_pbr.frag
// SWG NextGen Gl08Core Uber-PBR Fragment Shader (Vulkan 1.3 / SPIR-V 1.6)
//
// Features:
//   - Bindless albedo, normal, and specular/ORM texture sampling (set 0)
//   - Cook-Torrance GGX PBR (GGX NDF, Smith-Schlick GGX G, Fresnel-Schlick F)
//   - Derivative-based cotangent frame (no vertex tangent stream required)
//   - Alpha-test option (specialization constant + runtime push flag)
//   - CSHD / hue customization tint option
//   - ACES filmic tonemapping + optional linear-to-sRGB encoding
//   - Safe defaults when bindless frame SSBO or textures are unbound (0xFFFFFFFF)
// ============================================================================

#extension GL_EXT_nonuniform_qualifier : require

layout(location = 0) in vec3 vWorldPos;
layout(location = 1) in vec3 vWorldNormal;
layout(location = 2) in vec2 vUv;

layout(location = 0) out vec4 oColor;

// Specialization constant 0: static variant flags (OR'd with pc.flagsAndBuffers.x)
layout(constant_id = 0) const uint kSpecFeatureFlags = 0u;

const float kPi                   = 3.14159265359;
const float kPbrMinRoughness      = 0.045;       // Matches pbr_ggx_core_inc.hlsl::kPbrMinRough & vk_pbr_materials.hpp
const uint  kInvalidBindlessIndex = 0xFFFFFFFFu;

// Feature flags (mirrored in src/d3d9_to_spirv_bridge.hpp)
const uint kFlagAlphaTest           = (1u << 0);
const uint kFlagNormalMap           = (1u << 1);
const uint kFlagSpecularMap         = (1u << 2);
const uint kFlagHueCustomize        = (1u << 3);
const uint kFlagUseFrameBuffer      = (1u << 4);
const uint kFlagEnableAces          = (1u << 5);
const uint kFlagEncodeSrgb          = (1u << 6);
const uint kFlagSpecularIsOrm       = (1u << 7);
const uint kFlagTwoSided            = (1u << 8);
const uint kFlagUsePbrMaterialTable = (1u << 9); // Matches PBR_INTEGRATION_NOTE.md (W4-56)

// Exact 128-byte push-constant block matching gl08_core_api.cpp default layout.
layout(push_constant) uniform SwgUberPbrPushConstants {
    mat4  mvp;             // offset   0 (64B)
    uvec4 texIndices;      // offset  64 (16B): x=albedo, y=normal, z=spec/ORM, w=sampler
    vec4  baseColorHue;    // offset  80 (16B): rgb=base color / CSHD hue tint, a=opacity
    vec4  pbrAlphaParams;  // offset  96 (16B): x=metallic, y=roughness, z=normalScale, w=alphaCutoff
    uvec4 flagsAndBuffers; // offset 112 (16B): x=featureFlags, y=frameSsboIdx, z=instanceIdx, w=pbrMaterialPacked ((familyId << 24) | (pbrSsboIdx & 0x00FFFFFFu))
} pc;

struct SwgFrameData {
    mat4 viewProj;
    mat4 model;
    mat4 normalMatrix;
    vec4 cameraPosExposure;
    vec4 sunDirIntensity;
    vec4 sunColor;
    vec4 ambientColor;
    vec4 hueTintSecondary;
};

// Exact 64-byte std430 mirror of swg::nextgen::gl08::PbrMaterialGpuEntry (W4-33 / W4-56).
struct PbrMaterialGpuEntry {
    vec4  coreParams;     // offset  0: x=roughness, y=metallic, z=F0, w=anisotropy
    vec4  coatSheen;      // offset 16: x=clearCoat, y=clearCoatRoughness, z=sheen, w=sheenRoughness
    vec4  filmEmissive;   // offset 32: x=thinFilmWeight, y=thinFilmThicknessNm, z=thinFilmIOR, w=emissiveScale
    vec4  sssBoundsMeta;  // offset 48: x=sss, y=roughnessMin, z=roughnessMax, w=uintBitsToFloat(packedMeta)
};

// Matches VkBindlessManager (set 0):
//   binding 0: SAMPLED_IMAGE array
//   binding 2: SAMPLER array
//   binding 3: STORAGE_BUFFER array
layout(set = 0, binding = 0) uniform texture2D gBindlessTextures[];
layout(set = 0, binding = 2) uniform sampler   gBindlessSamplers[];
layout(set = 0, binding = 3, std430) readonly buffer SwgFrameBufferTable {
    SwgFrameData data;
} gFrameBuffers[];
layout(set = 0, binding = 3, std430) readonly buffer PbrMaterialTable {
    PbrMaterialGpuEntry entries[];
} gPbrMaterialTables[];

vec4 sampleBindless(uint texIdx, uint sampIdx, vec2 uv)
{
    return texture(
        sampler2D(
            gBindlessTextures[nonuniformEXT(texIdx)],
            gBindlessSamplers[nonuniformEXT(sampIdx)]),
        uv);
}

// Compute tangent-space basis without requiring precomputed vertex tangents.
vec3 applyDerivativeNormalMap(vec3 N, vec3 worldPos, vec2 uv, vec3 mapN, float normalScale)
{
    const vec3 dp1 = dFdx(worldPos);
    const vec3 dp2 = dFdy(worldPos);
    const vec2 duv1 = dFdx(uv);
    const vec2 duv2 = dFdy(uv);

    const vec3 dp2perp = cross(dp2, N);
    const vec3 dp1perp = cross(N, dp1);
    vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
    vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;

    const float invMax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
    const mat3 tbn = mat3(T * invMax, B * invMax, N);

    vec3 tangentN = mapN * 2.0 - 1.0;
    tangentN.xy *= normalScale;
    const vec3 perturbed = tbn * tangentN;
    const float pLenSq = dot(perturbed, perturbed);
    return (pLenSq > 1e-10) ? (perturbed * inversesqrt(pLenSq)) : N;
}

float distributionGGX(float NdotH, float roughness)
{
    const float a = roughness * roughness;
    const float a2 = a * a;
    const float denom = (NdotH * NdotH) * (a2 - 1.0) + 1.0;
    return a2 / max(kPi * denom * denom, 1e-7);
}

float geometrySchlickGGX(float NdotX, float roughness)
{
    const float r = roughness + 1.0;
    const float k = (r * r) * 0.125;
    return NdotX / max(NdotX * (1.0 - k) + k, 1e-7);
}

float geometrySmith(float NdotV, float NdotL, float roughness)
{
    return geometrySchlickGGX(NdotV, roughness) * geometrySchlickGGX(NdotL, roughness);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0)
{
    const float t = clamp(1.0 - cosTheta, 0.0, 1.0);
    const float t2 = t * t;
    return F0 + (1.0 - F0) * (t2 * t2 * t);
}

// ACES Filmic Tonemapping (Krzysztof Narkowicz 2015 approximation)
vec3 acesFilm(vec3 x)
{
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / max(x * (c * x + d) + e, vec3(1e-5)), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c)
{
    c = clamp(c, 0.0, 1.0);
    const vec3 lo = c * 12.92;
    const vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, greaterThan(c, vec3(0.0031308)));
}

void main()
{
    const uint flags     = kSpecFeatureFlags | pc.flagsAndBuffers.x;
    const uint albedoIdx = pc.texIndices.x;
    const uint normalIdx = pc.texIndices.y;
    const uint specIdx   = pc.texIndices.z;
    const uint sampIdx   = pc.texIndices.w;
    const uint frameIdx  = pc.flagsAndBuffers.y;

    const bool hasSampler     = (sampIdx != kInvalidBindlessIndex);
    const bool useFrameBuffer = ((flags & kFlagUseFrameBuffer) != 0u) && (frameIdx != kInvalidBindlessIndex);

    // ------------------------------------------------------------------------
    // Frame / Lighting Parameters (bindless SSBO or deterministic defaults)
    // ------------------------------------------------------------------------
    vec3  camPos           = vec3(0.0, 2.0, 5.0);
    float exposure         = 1.0;
    vec3  sunDir           = normalize(vec3(0.45, 0.80, 0.39));
    float sunIntensity     = 3.0;
    vec3  sunColor         = vec3(1.0, 0.96, 0.88);
    vec3  ambientSky       = vec3(0.18, 0.22, 0.30);
    float ambientScale     = 1.0;
    float groundBounce     = 0.35;
    vec3  secondaryHueTint = vec3(1.0);
    float hueStrength      = 1.0;

    if (useFrameBuffer)
    {
        const uint fIdx = nonuniformEXT(frameIdx);
        const SwgFrameData f = gFrameBuffers[fIdx].data;
        camPos           = f.cameraPosExposure.xyz;
        exposure         = max(f.cameraPosExposure.w, 1e-4);
        const float slSq = dot(f.sunDirIntensity.xyz, f.sunDirIntensity.xyz);
        sunDir           = (slSq > 1e-10) ? (f.sunDirIntensity.xyz * inversesqrt(slSq)) : sunDir;
        sunIntensity     = max(f.sunDirIntensity.w, 0.0);
        sunColor         = max(f.sunColor.rgb, vec3(0.0));
        ambientScale     = max(f.sunColor.w, 0.0);
        ambientSky       = max(f.ambientColor.rgb, vec3(0.0));
        groundBounce     = clamp(f.ambientColor.w, 0.0, 1.0);
        secondaryHueTint = max(f.hueTintSecondary.rgb, vec3(0.0));
        hueStrength      = clamp(f.hueTintSecondary.w, 0.0, 1.0);
    }

    // ------------------------------------------------------------------------
    // Albedo + Alpha Test + CSHD Hue Customization
    // ------------------------------------------------------------------------
    vec4 albedoSample = vec4(1.0);
    if (hasSampler && albedoIdx != kInvalidBindlessIndex)
    {
        albedoSample = sampleBindless(albedoIdx, sampIdx, vUv);
    }

    const float alpha = albedoSample.a * pc.baseColorHue.a;
    if ((flags & kFlagAlphaTest) != 0u)
    {
        const float cutoff = (pc.pbrAlphaParams.w > 0.0) ? pc.pbrAlphaParams.w : 0.5;
        if (alpha < cutoff)
        {
            discard;
        }
    }

    vec3 baseColor = albedoSample.rgb * pc.baseColorHue.rgb;
    if ((flags & kFlagHueCustomize) != 0u)
    {
        // Luminance-preserving tint compatible with SWG CSHD customization masks.
        const float luma = dot(albedoSample.rgb, vec3(0.2126, 0.7152, 0.0722));
        const vec3 tintMix = mix(pc.baseColorHue.rgb, secondaryHueTint, clamp(albedoSample.a * 0.5, 0.0, 1.0));
        baseColor = mix(baseColor, tintMix * max(luma, 0.05), hueStrength);
    }

    // ------------------------------------------------------------------------
    // Normal (geometry + optional bindless tangent-space normal map)
    // ------------------------------------------------------------------------
    vec3 N = normalize(vWorldNormal);
    if (((flags & kFlagTwoSided) != 0u) && !gl_FrontFacing)
    {
        N = -N;
    }

    if (((flags & kFlagNormalMap) != 0u) && hasSampler && (normalIdx != kInvalidBindlessIndex))
    {
        const float normalScale = (pc.pbrAlphaParams.z > 0.0) ? pc.pbrAlphaParams.z : 1.0;
        const vec3 sampledNormal = sampleBindless(normalIdx, sampIdx, vUv).xyz;
        N = applyDerivativeNormalMap(N, vWorldPos, vUv, sampledNormal, normalScale);
    }

    // ------------------------------------------------------------------------
    // Specular / ORM (AO, Roughness, Metallic)
    // ------------------------------------------------------------------------
    float ao        = 1.0;
    float metallic  = clamp(pc.pbrAlphaParams.x, 0.0, 1.0);
    float roughness = clamp(pc.pbrAlphaParams.y, kPbrMinRoughness, 1.0);
    vec3  specTint  = vec3(0.04);

    if (((flags & kFlagSpecularMap) != 0u) && hasSampler && (specIdx != kInvalidBindlessIndex))
    {
        const vec4 specSample = sampleBindless(specIdx, sampIdx, vUv);
        if ((flags & kFlagSpecularIsOrm) != 0u)
        {
            // glTF ORM packing matching Gl08MaterialDesc::tex_orm
            ao        = clamp(specSample.r, 0.0, 1.0);
            roughness = clamp(specSample.g * max(pc.pbrAlphaParams.y, kPbrMinRoughness), kPbrMinRoughness, 1.0);
            metallic  = clamp(specSample.b * pc.pbrAlphaParams.x, 0.0, 1.0);
        }
        else
        {
            // Legacy SWG specular map: rgb = spec intensity/tint, a = glossiness
            specTint  = mix(vec3(0.04), specSample.rgb, 0.5);
            roughness = clamp(1.0 - specSample.a * 0.9, kPbrMinRoughness, 1.0);
            metallic  = clamp(max(metallic, dot(specSample.rgb, vec3(0.299, 0.587, 0.114)) * 0.5), 0.0, 1.0);
        }
    }

    // ------------------------------------------------------------------------
    // Optional Bindless PBR Material Family Table (W4-56 / set 0, binding 3)
    // flagsAndBuffers.w = (familyId << 24) | (pbrSsboIdx & 0x00FFFFFFu)
    // Safe fallback when 0u or 0xFFFFFFFFu (kInvalidBindlessIndex).
    // ------------------------------------------------------------------------
    const uint pbrPacked   = pc.flagsAndBuffers.w;
    const uint pbrSsboIdx  = (pbrPacked & 0x00FFFFFFu);
    const uint pbrFamilyId = (pbrPacked >> 24u) & 0xFFu;
    const bool usePbrTable =
        ((flags & kFlagUsePbrMaterialTable) != 0u) &&
        (pbrPacked != 0u) &&
        (pbrPacked != kInvalidBindlessIndex) &&
        (pbrSsboIdx != 0x00FFFFFFu);

    float roughnessMin  = kPbrMinRoughness;
    float roughnessMax  = 1.0;
    float clearCoat     = 0.0;
    float emissiveScale = 0.0;

    if (usePbrTable)
    {
        const PbrMaterialGpuEntry m = gPbrMaterialTables[nonuniformEXT(pbrSsboIdx)].entries[pbrFamilyId];

        roughness     = m.coreParams.x;
        metallic      = m.coreParams.y;
        specTint      = vec3(m.coreParams.z);
        clearCoat     = m.coatSheen.x;
        emissiveScale = m.filmEmissive.w;
        roughnessMin  = max(m.sssBoundsMeta.y, kPbrMinRoughness);
        roughnessMax  = clamp(m.sssBoundsMeta.z, roughnessMin, 1.0);
        roughness     = clamp(roughness, roughnessMin, roughnessMax);
    }

    // ------------------------------------------------------------------------
    // Cook-Torrance GGX Direct Lighting
    // ------------------------------------------------------------------------
    const vec3 toCam = camPos - vWorldPos;
    const float vLenSq = dot(toCam, toCam);
    const vec3 V = (vLenSq > 1e-10) ? (toCam * inversesqrt(vLenSq)) : vec3(0.0, 0.0, 1.0);
    const vec3 L = sunDir;
    const vec3 H = normalize(V + L);

    const float NdotV = max(dot(N, V), 1e-4);
    const float NdotL = max(dot(N, L), 0.0);
    const float NdotH = max(dot(N, H), 0.0);
    const float HdotV = max(dot(H, V), 0.0);

    const vec3 F0 = mix(specTint, baseColor, metallic);
    const float D = distributionGGX(NdotH, roughness);
    const float G = geometrySmith(NdotV, NdotL, roughness);
    const vec3  F = fresnelSchlick(HdotV, F0);

    const vec3 numerator = D * G * F;
    const float denominator = max(4.0 * NdotV * NdotL, 1e-4);
    const vec3 specular = numerator / denominator;

    const vec3 kS = F;
    const vec3 kD = (vec3(1.0) - kS) * (1.0 - metallic);
    const vec3 radiance = sunColor * sunIntensity;
    const vec3 directLo = (kD * baseColor / kPi + specular) * radiance * NdotL;

    // Hemisphere ambient fill scaled by AO
    const float hemi = N.y * 0.5 + 0.5;
    const vec3 ambientGround = ambientSky * groundBounce;
    const vec3 ambient = mix(ambientGround, ambientSky, hemi) * baseColor * (1.0 - 0.5 * metallic) * ao * ambientScale;

    vec3 color = (directLo + ambient) * exposure;

    // ------------------------------------------------------------------------
    // ACES Filmic Tonemap & Optional sRGB Encoding
    // ------------------------------------------------------------------------
    if ((flags & kFlagEnableAces) != 0u)
    {
        color = acesFilm(color);
    }
    if ((flags & kFlagEncodeSrgb) != 0u)
    {
        color = linearToSrgb(color);
    }

    oColor = vec4(color, alpha);
}

// ======================================================================
//
// rt_common.glsl
//
// Shared GLSL 4.60 structs and helpers for SWG Next-Gen Gl08Core/rt/
// inline VK_KHR_ray_query compute passes and DDGI probe atlases.
//
// ======================================================================

#ifndef SWG_RT_COMMON_GLSL
#define SWG_RT_COMMON_GLSL

const float RT_PI     = 3.14159265358979323846;
const float RT_TWO_PI = 6.28318530717958647692;
const float RT_EPS    = 1e-5;

const uint RT_MASK_OPAQUE          = 0x01u;
const uint RT_MASK_ALPHA_TESTED    = 0x02u;
const uint RT_MASK_DYNAMIC_SKINNED = 0x04u;
const uint RT_MASK_SHADOW_CASTER   = 0x08u;
const uint RT_MASK_EMISSIVE        = 0x10u;
const uint RT_MASK_FOLIAGE         = 0x20u;

const uint RT_MASK_PRIMARY_SHADOW  = RT_MASK_OPAQUE | RT_MASK_ALPHA_TESTED | RT_MASK_DYNAMIC_SKINNED | RT_MASK_SHADOW_CASTER | RT_MASK_FOLIAGE;
const uint RT_MASK_PRIMARY_RAY     = RT_MASK_OPAQUE | RT_MASK_ALPHA_TESTED | RT_MASK_DYNAMIC_SKINNED | RT_MASK_EMISSIVE | RT_MASK_FOLIAGE;

const uint INST_FLAG_ALPHA_TESTED    = 1u << 0;
const uint INST_FLAG_DYNAMIC_SKINNED = 1u << 1;
const uint INST_FLAG_DOUBLE_SIDED    = 1u << 2;
const uint INST_FLAG_FOLIAGE         = 1u << 3;
const uint INST_FLAG_EMISSIVE        = 1u << 4;
const uint INST_FLAG_HAS_OMM         = 1u << 5;

const uint LIGHT_TYPE_POINT = 0u;
const uint LIGHT_TYPE_SPOT  = 1u;

struct InstanceGpuData {
    vec4 worldToObject[3];
    vec4 prevObjectToWorld[3];
    vec4 baseColorAlphaRef;
    vec4 pbrParams; // x = roughness, y = metallic, z = emissiveFlag, w = unused
    uint flags;
    uint bindlessAlbedoTex;
    uint objectId;
    uint pad0;
};

struct LocalLightGpu {
    vec4 positionRadius;   // xyz = world pos, w = emitter radius (soft shadow)
    vec4 directionRange;   // xyz = spot dir (norm), w = max range
    vec4 colorIntensity;   // rgb = linear color, w = intensity
    vec4 coneAndType;      // x = cosInner, y = cosOuter, z = uintBitsAsFloat(type), w = castShadow (>0.5)
};

struct RtCameraUniforms {
    mat4 view;
    mat4 proj;
    mat4 invView;
    mat4 invProj;
    mat4 viewProj;
    mat4 invViewProj;
    vec4 cameraPosNear;    // xyz = world cam pos, w = nearPlane
    vec4 sunDirHalfAngle;  // xyz = direction TO sun (normalized), w = sin(angularRadius)
    vec4 sunColorIntensity;// rgb = linear sun radiance, w = intensity
    vec4 skyZenith;        // rgb = zenith radiance, w = ambientStrength
    vec4 skyHorizon;       // rgb = horizon radiance, w = farPlane
    uvec4 frameInfo;       // x = width, y = height, z = frameIndex, w = localLightCount
    vec4 params;           // x = isReversedZ (>0.5), y = shadowMaxDist, z = rtaoRadius, w = ssrMaxRoughness
};

struct DdgiGridUniforms {
    vec4 originAndSpacing;   // xyz = grid min corner, w = uniform probe spacing
    ivec4 probeCounts;       // xyz = grid dims (e.g. 16, 8, 16), w = raysPerProbe
    ivec4 scrollOffset;      // xyz = toroidal wrap offset, w = atlas probesPerRow
    vec4 blendParams;        // x = hysteresis, y = normalBias, z = viewBias, w = maxRayDist
    vec4 sunDirAndIntensity; // xyz = TO sun dir, w = intensity
    vec4 sunColorAndSky;     // rgb = sun color, w = sky intensity
    uvec4 frameAndFlags;     // x = frameIndex, y = irrTileSize (10), z = visTileSize (18), w = irradianceBounceEnabled
    mat4 rayRotation;        // Random orthogonal rotation matrix updated each frame
};

// ----------------------------------------------------------------------
// Hashing & low-discrepancy noise
// ----------------------------------------------------------------------

float interleavedGradientNoise(vec2 pixel, uint frameIndex) {
    vec2 p = pixel + float(frameIndex & 63u) * vec2(47.0, 17.0);
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

vec2 hash22(uvec2 p, uint seed) {
    uint h = p.x * 0x27d4eb2du ^ p.y * 0x165667b1u ^ seed * 0x9e3779b9u;
    h ^= h >> 15u;
    h *= 0x85ebca6bu;
    h ^= h >> 13u;
    uint h2 = h * 0xc2b2ae35u;
    h2 ^= h2 >> 16u;
    return vec2(float(h & 0x00FFFFFFu), float(h2 & 0x00FFFFFFu)) / float(0x01000000u);
}

vec3 safeNormalize(vec3 v, vec3 fallback) {
    float lenSq = dot(v, v);
    if (!(lenSq > 1e-12) || isinf(lenSq)) {
        return fallback;
    }
    return v * inversesqrt(lenSq);
}

ivec3 wrapGridCoord(ivec3 c, ivec3 dims) {
    ivec3 m = c % dims;
    return mix(m, m + dims, lessThan(m, ivec3(0)));
}

vec3 sphericalFibonacci(uint i, uint n) {
    float denom = max(float(n), 1.0);
    float phi = RT_TWO_PI * fract(float(i) * 0.6180339887498948);
    float cosTheta = clamp(1.0 - (2.0 * float(i) + 1.0) / denom, -1.0, 1.0);
    float sinTheta = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));
    return vec3(cos(phi) * sinTheta, cosTheta, sin(phi) * sinTheta);
}

// ----------------------------------------------------------------------
// Orthonormal basis & sampling
// ----------------------------------------------------------------------

void buildOnb(vec3 n, out vec3 t, out vec3 b) {
    float s = (n.z >= 0.0) ? 1.0 : -1.0;
    float a = -1.0 / (s + n.z);
    float k = n.x * n.y * a;
    t = vec3(1.0 + s * n.x * n.x * a, s * k, -s * n.x);
    b = vec3(k, s + n.y * n.y * a, -n.y);
}

vec3 sampleConeDirection(vec3 dir, float sinHalfAngle, vec2 u) {
    vec3 d = safeNormalize(dir, vec3(0.0, 1.0, 0.0));
    if (sinHalfAngle <= 1e-5) {
        return d;
    }
    float safeSin = clamp(sinHalfAngle, 0.0, 1.0);
    float cosMax = sqrt(max(0.0, 1.0 - safeSin * safeSin));
    float cosTheta = mix(cosMax, 1.0, clamp(u.x, 0.0, 1.0));
    float sinTheta = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));
    float phi = RT_TWO_PI * u.y;
    vec3 t, b;
    buildOnb(d, t, b);
    return safeNormalize(t * (cos(phi) * sinTheta) + b * (sin(phi) * sinTheta) + d * cosTheta, d);
}

vec3 sampleCosineHemisphere(vec3 n, vec2 u) {
    vec3 nn = safeNormalize(n, vec3(0.0, 1.0, 0.0));
    float ux = clamp(u.x, 0.0, 1.0);
    float r = sqrt(ux);
    float phi = RT_TWO_PI * u.y;
    vec3 local = vec3(r * cos(phi), r * sin(phi), sqrt(max(0.0, 1.0 - ux)));
    vec3 t, b;
    buildOnb(nn, t, b);
    return safeNormalize(t * local.x + b * local.y + nn * local.z, nn);
}

vec3 sampleGgxVndf(vec3 wo, float roughness, vec2 u, vec3 n) {
    vec3 nn = safeNormalize(n, vec3(0.0, 1.0, 0.0));
    vec3 woSafe = safeNormalize(wo, nn);
    float a = max(0.002, roughness * roughness);
    vec3 t, b;
    buildOnb(nn, t, b);
    vec3 V = safeNormalize(vec3(dot(woSafe, t), dot(woSafe, b), max(0.001, dot(woSafe, nn))), vec3(0.0, 0.0, 1.0));

    vec3 Vh = safeNormalize(vec3(a * V.x, a * V.y, V.z), vec3(0.0, 0.0, 1.0));
    float lensq = Vh.x * Vh.x + Vh.y * Vh.y;
    vec3 T1 = (lensq > 1e-12) ? vec3(-Vh.y, Vh.x, 0.0) * inversesqrt(lensq) : vec3(1.0, 0.0, 0.0);
    vec3 T2 = cross(Vh, T1);

    float r = sqrt(clamp(u.x, 0.0, 1.0));
    float phi = RT_TWO_PI * u.y;
    float t1 = r * cos(phi);
    float t2 = r * sin(phi);
    float s = 0.5 * (1.0 + Vh.z);
    t2 = mix(sqrt(max(0.0, 1.0 - t1 * t1)), t2, s);

    vec3 Nh = t1 * T1 + t2 * T2 + sqrt(max(0.0, 1.0 - t1 * t1 - t2 * t2)) * Vh;
    vec3 hLocal = safeNormalize(vec3(a * Nh.x, a * Nh.y, max(0.0, Nh.z)), vec3(0.0, 0.0, 1.0));
    return safeNormalize(t * hLocal.x + b * hLocal.y + nn * hLocal.z, nn);
}

// ----------------------------------------------------------------------
// Octahedral encoding/decoding (for DDGI probe atlases)
// ----------------------------------------------------------------------

vec2 signNotZero(vec2 v) {
    return vec2((v.x >= 0.0) ? 1.0 : -1.0, (v.y >= 0.0) ? 1.0 : -1.0);
}

vec2 octEncode(vec3 n) {
    float l1 = abs(n.x) + abs(n.y) + abs(n.z);
    vec2 p = n.xy * (1.0 / max(l1, 1e-6));
    if (n.z < 0.0) {
        p = (1.0 - abs(p.yx)) * signNotZero(p);
    }
    return p; // [-1, 1]
}

vec3 octDecode(vec2 e) {
    vec3 v = vec3(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
    if (v.z < 0.0) {
        v.xy = (1.0 - abs(v.yx)) * signNotZero(v.xy);
    }
    return safeNormalize(v, vec3(0.0, 1.0, 0.0));
}

// ----------------------------------------------------------------------
// Depth & position reconstruction
// ----------------------------------------------------------------------

bool isSkyDepth(float depth, bool reversedZ) {
    return reversedZ ? (depth <= 1e-6) : (depth >= 1.0 - 1e-6);
}

vec3 reconstructWorldPos(vec2 uv, float depth, mat4 invViewProj) {
    vec4 ndc = vec4(uv * 2.0 - 1.0, depth, 1.0);
    vec4 world = invViewProj * ndc;
    float wSign = (world.w >= 0.0) ? 1.0 : -1.0;
    return world.xyz / (max(abs(world.w), 1e-6) * wSign);
}

vec3 skyRadianceFallback(vec3 dir, vec3 zenith, vec3 horizon, vec3 sunDir, vec3 sunColor) {
    vec3 safeDir = safeNormalize(dir, vec3(0.0, 1.0, 0.0));
    vec3 safeSun = safeNormalize(sunDir, vec3(0.0, 1.0, 0.0));
    float h = clamp(safeDir.y * 0.5 + 0.5, 0.0, 1.0);
    float up = clamp(safeDir.y, 0.0, 1.0);
    float skyT = (up > 0.0) ? pow(up, 0.55) : 0.0;
    vec3 sky = mix(horizon, zenith, skyT);
    if (safeDir.y < 0.0) {
        sky *= mix(1.0, 0.25, clamp(-safeDir.y, 0.0, 1.0));
    }
    float sunDot = max(0.0, dot(safeDir, safeSun));
    if (sunDot > 0.0) {
        sky += sunColor * pow(sunDot, 256.0) * 1.5;
    }
    return sky * (0.65 + 0.35 * h);
}

// Luminance helper (Rec.709)
float luminance709(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

// Probe index -> world position
vec3 ddgiProbeWorldPos(ivec3 gridCoord, DdgiGridUniforms grid) {
    return grid.originAndSpacing.xyz + vec3(gridCoord) * grid.originAndSpacing.w;
}

// Toroidal wrapped atlas coordinate for a probe
ivec2 ddgiProbeAtlasOrigin(int flatIdx, int probesPerRow, int tileSize) {
    int col = flatIdx % probesPerRow;
    int row = flatIdx / probesPerRow;
    return ivec2(col * tileSize, row * tileSize);
}

#endif // SWG_RT_COMMON_GLSL

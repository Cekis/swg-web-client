#version 460
// ============================================================================
// swg_uber_pbr.vert
// SWG NextGen Gl08Core Uber-PBR Vertex Shader (Vulkan 1.3 / SPIR-V 1.6)
//
// Inputs:
//   location 0: vec3 inPosition (object-space position)
//   location 1: vec3 inNormal   (object-space normal)
//   location 2: vec2 inUv       (primary UV set)
//
// Transform modes:
//   - Default (push-constant fast path, 128-byte range matching gl08_core_api):
//       gl_Position = pc.mvp * vec4(inPosition, 1.0)
//   - Optional bindless frame SSBO mode (FLAG_USE_FRAME_BUFFER + valid index):
//       worldPos    = frame.model * vec4(inPosition, 1.0)
//       gl_Position = frame.viewProj * worldPos
// ============================================================================

#extension GL_EXT_nonuniform_qualifier : require

layout(location = 0) in vec3 inPosition;
layout(location = 1) in vec3 inNormal;
layout(location = 2) in vec2 inUv;

layout(location = 0) out vec3 vWorldPos;
layout(location = 1) out vec3 vWorldNormal;
layout(location = 2) out vec2 vUv;

// Specialization constant 0: static variant flags (OR'd with pc.flagsAndBuffers.x)
layout(constant_id = 0) const uint kSpecFeatureFlags = 0u;

const uint kInvalidBindlessIndex = 0xFFFFFFFFu;
const uint kFlagUseFrameBuffer   = (1u << 4);

// Exact 128-byte push-constant block matching gl08_core_api.cpp default layout.
layout(push_constant) uniform SwgUberPbrPushConstants {
    mat4  mvp;             // offset   0 (64B)
    uvec4 texIndices;      // offset  64 (16B): x=albedo, y=normal, z=spec/ORM, w=sampler
    vec4  baseColorHue;    // offset  80 (16B): rgb=base color / CSHD hue tint, a=opacity
    vec4  pbrAlphaParams;  // offset  96 (16B): x=metallic, y=roughness, z=normalScale, w=alphaCutoff
    uvec4 flagsAndBuffers; // offset 112 (16B): x=featureFlags, y=frameSsboIdx, z=instanceIdx, w=reserved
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

// Matches VkBindlessManager set 0, binding 3 (VK_DESCRIPTOR_TYPE_STORAGE_BUFFER).
layout(set = 0, binding = 3, std430) readonly buffer SwgFrameBufferTable {
    SwgFrameData data;
} gFrameBuffers[];

void main()
{
    const uint flags = kSpecFeatureFlags | pc.flagsAndBuffers.x;
    const uint frameIdx = pc.flagsAndBuffers.y;
    const bool useFrameBuffer = ((flags & kFlagUseFrameBuffer) != 0u) && (frameIdx != kInvalidBindlessIndex);

    vec4 worldPos;
    vec3 worldNormal;

    if (useFrameBuffer)
    {
        const uint idx = nonuniformEXT(frameIdx);
        const mat4 model = gFrameBuffers[idx].data.model;
        const mat4 viewProj = gFrameBuffers[idx].data.viewProj;
        const mat3 normalMat = mat3(gFrameBuffers[idx].data.normalMatrix);

        worldPos = model * vec4(inPosition, 1.0);
        worldNormal = normalMat * inNormal;
        gl_Position = viewProj * worldPos;
    }
    else
    {
        worldPos = vec4(inPosition, 1.0);
        worldNormal = inNormal;
        gl_Position = pc.mvp * worldPos;
    }

    const float nLenSq = dot(worldNormal, worldNormal);
    vWorldNormal = (nLenSq > 1e-10) ? (worldNormal * inversesqrt(nLenSq)) : vec3(0.0, 1.0, 0.0);
    vWorldPos = worldPos.xyz;
    vUv = inUv;
}

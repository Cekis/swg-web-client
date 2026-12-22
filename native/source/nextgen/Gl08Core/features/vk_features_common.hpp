// ======================================================================
//
// vk_features_common.hpp
//
// Shared C++20 types, alignment helpers, math utilities, Vulkan 1.3
// include guard, and optional dynamic loader hooks for Gl08Core modern
// compute features:
//   - Clustered/Tiled Lighting + ReSTIR DI
//   - Unified Upscalers (DLSS/Streamline, FSR 3, XeSS, TSR, TAA, CAS)
//   - Froxel Fog, Volumetric Clouds, Phillips FFT Ocean
//   - Hi-Z Depth Pyramid, Meshlet/Cluster Indirect Culling, GPU Particles
//
// Coordinate / depth conventions:
//   - World space matches SWG (left-handed, Y-up, meters)
//   - Clip space follows Vulkan (Y-down optional flag, Z in [0, 1])
//   - Reverse-Z is the default depth convention (near = 1.0, far = 0.0)
//
// ======================================================================

#ifndef INCLUDED_GL08_VK_FEATURES_COMMON_HPP
#define INCLUDED_GL08_VK_FEATURES_COMMON_HPP

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string>
#include <string_view>
#include <type_traits>
#include <vector>

#ifndef SWG_GL08_HAS_VULKAN
#  if defined(SWG_GL08_FORCE_NO_VULKAN)
#    define SWG_GL08_HAS_VULKAN 0
#  elif defined(__has_include) && __has_include(<vulkan/vulkan.h>)
#    define SWG_GL08_HAS_VULKAN 1
#  else
#    define SWG_GL08_HAS_VULKAN 0
#  endif
#endif

#if SWG_GL08_HAS_VULKAN
#  ifndef VK_NO_PROTOTYPES
#    define VK_NO_PROTOTYPES 1
#  endif
#  include <vulkan/vulkan.h>
#endif

namespace swg::nextgen::gl08::features
{

// ----------------------------------------------------------------------
// Result / status reporting
// ----------------------------------------------------------------------

enum class FeatureStatus : uint32_t
{
    Ok = 0,
    InvalidArgument,
    NotInitialized,
    Unsupported,
    OutOfMemory,
    VulkanError,
    ProviderUnavailable,
    FallbackActive
};

struct FeatureResult
{
    FeatureStatus status = FeatureStatus::Ok;
    int32_t vkResult = 0; // Mirrors VkResult when VulkanError
    const char * message = "";

    [[nodiscard]] constexpr bool ok() const noexcept
    {
        return status == FeatureStatus::Ok || status == FeatureStatus::FallbackActive;
    }

    [[nodiscard]] constexpr explicit operator bool() const noexcept
    {
        return ok();
    }

    static constexpr FeatureResult success() noexcept { return {}; }

    static constexpr FeatureResult fallback(const char * msg) noexcept
    {
        return { FeatureStatus::FallbackActive, 0, msg };
    }

    static constexpr FeatureResult fail(FeatureStatus s, const char * msg, int32_t vr = 0) noexcept
    {
        return { s, vr, msg };
    }
};

// ----------------------------------------------------------------------
// Alignment and numeric helpers
// ----------------------------------------------------------------------

inline constexpr float kPi = 3.14159265358979323846f;
inline constexpr float kTwoPi = 6.28318530717958647692f;
inline constexpr float kInvPi = 0.31830988618379067154f;

template <typename T>
[[nodiscard]] constexpr T alignUp(T value, T alignment) noexcept
{
    return (alignment <= T{1}) ? value : ((value + alignment - T{1}) / alignment) * alignment;
}

[[nodiscard]] constexpr uint32_t divRoundUp(uint32_t value, uint32_t groupSize) noexcept
{
    return (value + groupSize - 1u) / groupSize;
}

[[nodiscard]] inline uint32_t computeMipCount(uint32_t width, uint32_t height) noexcept
{
    uint32_t maxDim = std::max(width, height);
    uint32_t mips = 1u;
    while (maxDim > 1u)
    {
        maxDim >>= 1u;
        ++mips;
    }
    return mips;
}

[[nodiscard]] inline float halton(uint32_t index, uint32_t base) noexcept
{
    float f = 1.0f;
    float r = 0.0f;
    uint32_t i = index;
    while (i > 0u)
    {
        f /= static_cast<float>(base);
        r += f * static_cast<float>(i % base);
        i /= base;
    }
    return r;
}

// ----------------------------------------------------------------------
// GPU-aligned POD math types (std430 / std140 friendly)
// ----------------------------------------------------------------------

struct alignas(8) Vec2
{
    float x = 0.0f;
    float y = 0.0f;

    constexpr Vec2() = default;
    constexpr Vec2(float ix, float iy) : x(ix), y(iy) {}
};

struct Vec3
{
    float x = 0.0f;
    float y = 0.0f;
    float z = 0.0f;

    constexpr Vec3() = default;
    constexpr Vec3(float ix, float iy, float iz) : x(ix), y(iy), z(iz) {}

    [[nodiscard]] constexpr Vec3 operator+(const Vec3 & o) const noexcept { return { x + o.x, y + o.y, z + o.z }; }
    [[nodiscard]] constexpr Vec3 operator-(const Vec3 & o) const noexcept { return { x - o.x, y - o.y, z - o.z }; }
    [[nodiscard]] constexpr Vec3 operator*(float s) const noexcept { return { x * s, y * s, z * s }; }

    [[nodiscard]] constexpr float dot(const Vec3 & o) const noexcept { return x * o.x + y * o.y + z * o.z; }
    [[nodiscard]] constexpr Vec3 cross(const Vec3 & o) const noexcept
    {
        return {
            y * o.z - z * o.y,
            z * o.x - x * o.z,
            x * o.y - y * o.x
        };
    }

    [[nodiscard]] float length() const noexcept { return std::sqrt(dot(*this)); }
    [[nodiscard]] Vec3 normalized() const noexcept
    {
        const float len = length();
        if (len <= 1e-8f) return { 0.0f, 0.0f, 0.0f };
        const float inv = 1.0f / len;
        return { x * inv, y * inv, z * inv };
    }
};

struct alignas(16) Vec4
{
    float x = 0.0f;
    float y = 0.0f;
    float z = 0.0f;
    float w = 0.0f;

    constexpr Vec4() = default;
    constexpr Vec4(float ix, float iy, float iz, float iw) : x(ix), y(iy), z(iz), w(iw) {}
    constexpr Vec4(const Vec3 & v, float iw) : x(v.x), y(v.y), z(v.z), w(iw) {}
};

struct alignas(16) UVec4
{
    uint32_t x = 0u;
    uint32_t y = 0u;
    uint32_t z = 0u;
    uint32_t w = 0u;

    constexpr UVec4() = default;
    constexpr UVec4(uint32_t ix, uint32_t iy, uint32_t iz, uint32_t iw) : x(ix), y(iy), z(iz), w(iw) {}
};

// Column-major 4x4 matrix matching GLSL mat4.
struct alignas(16) Mat4
{
    float m[16] = {
        1.0f, 0.0f, 0.0f, 0.0f,
        0.0f, 1.0f, 0.0f, 0.0f,
        0.0f, 0.0f, 1.0f, 0.0f,
        0.0f, 0.0f, 0.0f, 1.0f
    };

    static constexpr Mat4 identity() noexcept { return Mat4{}; }

    [[nodiscard]] constexpr float at(uint32_t col, uint32_t row) const noexcept
    {
        return m[col * 4u + row];
    }

    [[nodiscard]] constexpr float & at(uint32_t col, uint32_t row) noexcept
    {
        return m[col * 4u + row];
    }

    [[nodiscard]] constexpr Vec4 mul(const Vec4 & v) const noexcept
    {
        return {
            at(0, 0) * v.x + at(1, 0) * v.y + at(2, 0) * v.z + at(3, 0) * v.w,
            at(0, 1) * v.x + at(1, 1) * v.y + at(2, 1) * v.z + at(3, 1) * v.w,
            at(0, 2) * v.x + at(1, 2) * v.y + at(2, 2) * v.z + at(3, 2) * v.w,
            at(0, 3) * v.x + at(1, 3) * v.y + at(2, 3) * v.z + at(3, 3) * v.w
        };
    }

    [[nodiscard]] constexpr Mat4 operator*(const Mat4 & rhs) const noexcept
    {
        Mat4 out{};
        for (uint32_t c = 0; c < 4u; ++c)
        {
            for (uint32_t r = 0; r < 4u; ++r)
            {
                out.at(c, r) =
                    at(0, r) * rhs.at(c, 0) +
                    at(1, r) * rhs.at(c, 1) +
                    at(2, r) * rhs.at(c, 2) +
                    at(3, r) * rhs.at(c, 3);
            }
        }
        return out;
    }
};

// Extract normalized Gribb-Hartmann frustum planes from column-major viewProj.
// Vulkan clip depth [0, 1]: near z >= 0, far z <= w (for reverse-Z the caller
// passes the reverse-Z viewProj matrix directly; plane signs point inward).
inline std::array<Vec4, 6> extractFrustumPlanesVulkan(const Mat4 & vp) noexcept
{
    auto row = [&](uint32_t r) -> Vec4 {
        return { vp.at(0, r), vp.at(1, r), vp.at(2, r), vp.at(3, r) };
    };
    auto add = [](const Vec4 & a, const Vec4 & b) -> Vec4 {
        return { a.x + b.x, a.y + b.y, a.z + b.z, a.w + b.w };
    };
    auto sub = [](const Vec4 & a, const Vec4 & b) -> Vec4 {
        return { a.x - b.x, a.y - b.y, a.z - b.z, a.w - b.w };
    };
    auto normalizePlane = [](const Vec4 & p) -> Vec4 {
        const float len = std::sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
        if (len <= 1e-8f) return { 0.0f, 0.0f, 0.0f, 0.0f };
        const float inv = 1.0f / len;
        return { p.x * inv, p.y * inv, p.z * inv, p.w * inv };
    };

    const Vec4 r0 = row(0);
    const Vec4 r1 = row(1);
    const Vec4 r2 = row(2);
    const Vec4 r3 = row(3);

    return {
        normalizePlane(add(r3, r0)), // Left
        normalizePlane(sub(r3, r0)), // Right
        normalizePlane(add(r3, r1)), // Bottom
        normalizePlane(sub(r3, r1)), // Top
        normalizePlane(r2),          // Near (Vulkan z >= 0)
        normalizePlane(sub(r3, r2))  // Far  (Vulkan z <= w)
    };
}

// ----------------------------------------------------------------------
// Vulkan 1.3 helpers (compiled only when <vulkan/vulkan.h> is available)
// ----------------------------------------------------------------------

#if SWG_GL08_HAS_VULKAN

// Dynamic Vulkan 1.3 dispatch table for Gl08Core compute feature modules.
// Keeps features/*.cpp free of direct vk* link-time imports under VK_NO_PROTOTYPES=1.
struct FeatureVkDispatch
{
    PFN_vkCreateDescriptorSetLayout vkCreateDescriptorSetLayout = nullptr;
    PFN_vkDestroyDescriptorSetLayout vkDestroyDescriptorSetLayout = nullptr;
    PFN_vkCreatePipelineLayout vkCreatePipelineLayout = nullptr;
    PFN_vkDestroyPipelineLayout vkDestroyPipelineLayout = nullptr;
    PFN_vkCreateShaderModule vkCreateShaderModule = nullptr;
    PFN_vkDestroyShaderModule vkDestroyShaderModule = nullptr;
    PFN_vkCreateComputePipelines vkCreateComputePipelines = nullptr;
    PFN_vkDestroyPipeline vkDestroyPipeline = nullptr;
    PFN_vkCmdPipelineBarrier2 vkCmdPipelineBarrier2 = nullptr;
    PFN_vkCmdPipelineBarrier2KHR vkCmdPipelineBarrier2KHR = nullptr;
    PFN_vkCmdFillBuffer vkCmdFillBuffer = nullptr;
    PFN_vkCmdBindPipeline vkCmdBindPipeline = nullptr;
    PFN_vkCmdBindDescriptorSets vkCmdBindDescriptorSets = nullptr;
    PFN_vkCmdPushConstants vkCmdPushConstants = nullptr;
    PFN_vkCmdDispatch vkCmdDispatch = nullptr;

    [[nodiscard]] bool isValid() const noexcept
    {
        return vkCreateDescriptorSetLayout != nullptr &&
               vkDestroyDescriptorSetLayout != nullptr &&
               vkCreatePipelineLayout != nullptr &&
               vkDestroyPipelineLayout != nullptr &&
               vkCreateShaderModule != nullptr &&
               vkDestroyShaderModule != nullptr &&
               vkCreateComputePipelines != nullptr &&
               vkDestroyPipeline != nullptr &&
               (vkCmdPipelineBarrier2 != nullptr || vkCmdPipelineBarrier2KHR != nullptr) &&
               vkCmdFillBuffer != nullptr &&
               vkCmdBindPipeline != nullptr &&
               vkCmdBindDescriptorSets != nullptr &&
               vkCmdPushConstants != nullptr &&
               vkCmdDispatch != nullptr;
    }

    bool load(VkDevice device, PFN_vkGetDeviceProcAddr getDeviceProcAddr) noexcept
    {
        *this = {};
        if (device == VK_NULL_HANDLE || getDeviceProcAddr == nullptr)
        {
            return false;
        }
        auto loadFn = [&](auto & outFn, const char * name) noexcept {
            outFn = reinterpret_cast<std::remove_reference_t<decltype(outFn)>>(
                getDeviceProcAddr(device, name));
        };
        loadFn(vkCreateDescriptorSetLayout, "vkCreateDescriptorSetLayout");
        loadFn(vkDestroyDescriptorSetLayout, "vkDestroyDescriptorSetLayout");
        loadFn(vkCreatePipelineLayout, "vkCreatePipelineLayout");
        loadFn(vkDestroyPipelineLayout, "vkDestroyPipelineLayout");
        loadFn(vkCreateShaderModule, "vkCreateShaderModule");
        loadFn(vkDestroyShaderModule, "vkDestroyShaderModule");
        loadFn(vkCreateComputePipelines, "vkCreateComputePipelines");
        loadFn(vkDestroyPipeline, "vkDestroyPipeline");
        loadFn(vkCmdPipelineBarrier2, "vkCmdPipelineBarrier2");
        if (vkCmdPipelineBarrier2 == nullptr)
        {
            loadFn(vkCmdPipelineBarrier2KHR, "vkCmdPipelineBarrier2KHR");
        }
        loadFn(vkCmdFillBuffer, "vkCmdFillBuffer");
        loadFn(vkCmdBindPipeline, "vkCmdBindPipeline");
        loadFn(vkCmdBindDescriptorSets, "vkCmdBindDescriptorSets");
        loadFn(vkCmdPushConstants, "vkCmdPushConstants");
        loadFn(vkCmdDispatch, "vkCmdDispatch");
        return isValid();
    }

    void cmdPipelineBarrier2(VkCommandBuffer cmd, const VkDependencyInfo * dep) const noexcept
    {
        if (vkCmdPipelineBarrier2 != nullptr)
        {
            vkCmdPipelineBarrier2(cmd, dep);
        }
        else if (vkCmdPipelineBarrier2KHR != nullptr)
        {
            vkCmdPipelineBarrier2KHR(cmd, dep);
        }
    }
};

inline FeatureVkDispatch & mutableActiveFeatureVkDispatch() noexcept
{
    static FeatureVkDispatch s_dispatch{};
    return s_dispatch;
}

inline const FeatureVkDispatch & activeFeatureVkDispatch() noexcept
{
    return mutableActiveFeatureVkDispatch();
}

inline void setFeatureVkDispatch(const FeatureVkDispatch & dispatch) noexcept
{
    mutableActiveFeatureVkDispatch() = dispatch;
}

inline bool loadFeatureVkDispatch(VkDevice device, PFN_vkGetDeviceProcAddr getDeviceProcAddr) noexcept
{
    return mutableActiveFeatureVkDispatch().load(device, getDeviceProcAddr);
}

struct PipelineSpec
{
    VkDevice device = VK_NULL_HANDLE;
    VkDescriptorSetLayout setLayout = VK_NULL_HANDLE;
    VkPipelineLayout pipelineLayout = VK_NULL_HANDLE;
    VkPipeline pipeline = VK_NULL_HANDLE;

    void destroy(const FeatureVkDispatch * dispatch = nullptr) noexcept
    {
        if (device == VK_NULL_HANDLE) return;
        const FeatureVkDispatch & vk = (dispatch != nullptr) ? *dispatch : activeFeatureVkDispatch();
        if (pipeline != VK_NULL_HANDLE && vk.vkDestroyPipeline != nullptr)
            vk.vkDestroyPipeline(device, pipeline, nullptr);
        if (pipelineLayout != VK_NULL_HANDLE && vk.vkDestroyPipelineLayout != nullptr)
            vk.vkDestroyPipelineLayout(device, pipelineLayout, nullptr);
        if (setLayout != VK_NULL_HANDLE && vk.vkDestroyDescriptorSetLayout != nullptr)
            vk.vkDestroyDescriptorSetLayout(device, setLayout, nullptr);
        pipeline = VK_NULL_HANDLE;
        pipelineLayout = VK_NULL_HANDLE;
        setLayout = VK_NULL_HANDLE;
    }
};

inline FeatureResult createComputePipelineFromSpirv(
    VkDevice device,
    const uint32_t * spirvWords,
    size_t spirvWordCount,
    VkDescriptorSetLayout setLayout,
    const VkPushConstantRange * pushConstants,
    uint32_t pushConstantCount,
    const char * entryPoint,
    VkPipelineCache pipelineCache,
    VkPipelineLayout & outLayout,
    VkPipeline & outPipeline,
    const FeatureVkDispatch * dispatch = nullptr) noexcept
{
    if (device == VK_NULL_HANDLE || spirvWords == nullptr || spirvWordCount == 0)
    {
        return FeatureResult::fail(FeatureStatus::InvalidArgument, "Invalid compute pipeline arguments");
    }

    const FeatureVkDispatch & vk = (dispatch != nullptr) ? *dispatch : activeFeatureVkDispatch();
    if (vk.vkCreatePipelineLayout == nullptr || vk.vkDestroyPipelineLayout == nullptr ||
        vk.vkCreateShaderModule == nullptr || vk.vkDestroyShaderModule == nullptr ||
        vk.vkCreateComputePipelines == nullptr)
    {
        return FeatureResult::fail(FeatureStatus::NotInitialized, "FeatureVkDispatch not loaded");
    }

    VkPipelineLayoutCreateInfo layoutInfo{};
    layoutInfo.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO;
    layoutInfo.setLayoutCount = (setLayout != VK_NULL_HANDLE) ? 1u : 0u;
    layoutInfo.pSetLayouts = (setLayout != VK_NULL_HANDLE) ? &setLayout : nullptr;
    layoutInfo.pushConstantRangeCount = pushConstantCount;
    layoutInfo.pPushConstantRanges = pushConstants;

    VkResult vr = vk.vkCreatePipelineLayout(device, &layoutInfo, nullptr, &outLayout);
    if (vr != VK_SUCCESS)
    {
        return FeatureResult::fail(FeatureStatus::VulkanError, "vkCreatePipelineLayout failed", static_cast<int32_t>(vr));
    }

    VkShaderModuleCreateInfo moduleInfo{};
    moduleInfo.sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO;
    moduleInfo.codeSize = spirvWordCount * sizeof(uint32_t);
    moduleInfo.pCode = spirvWords;

    VkShaderModule shaderModule = VK_NULL_HANDLE;
    vr = vk.vkCreateShaderModule(device, &moduleInfo, nullptr, &shaderModule);
    if (vr != VK_SUCCESS)
    {
        vk.vkDestroyPipelineLayout(device, outLayout, nullptr);
        outLayout = VK_NULL_HANDLE;
        return FeatureResult::fail(FeatureStatus::VulkanError, "vkCreateShaderModule failed", static_cast<int32_t>(vr));
    }

    VkPipelineShaderStageCreateInfo stageInfo{};
    stageInfo.sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
    stageInfo.stage = VK_SHADER_STAGE_COMPUTE_BIT;
    stageInfo.module = shaderModule;
    stageInfo.pName = (entryPoint != nullptr) ? entryPoint : "main";

    VkComputePipelineCreateInfo pipeInfo{};
    pipeInfo.sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO;
    pipeInfo.stage = stageInfo;
    pipeInfo.layout = outLayout;

    vr = vk.vkCreateComputePipelines(device, pipelineCache, 1u, &pipeInfo, nullptr, &outPipeline);
    vk.vkDestroyShaderModule(device, shaderModule, nullptr);
    if (vr != VK_SUCCESS)
    {
        vk.vkDestroyPipelineLayout(device, outLayout, nullptr);
        outLayout = VK_NULL_HANDLE;
        return FeatureResult::fail(FeatureStatus::VulkanError, "vkCreateComputePipelines failed", static_cast<int32_t>(vr));
    }

    return FeatureResult::success();
}

inline void cmdBufferBarrier2(
    VkCommandBuffer cmd,
    VkBuffer buffer,
    VkDeviceSize offset,
    VkDeviceSize size,
    VkPipelineStageFlags2 srcStage,
    VkAccessFlags2 srcAccess,
    VkPipelineStageFlags2 dstStage,
    VkAccessFlags2 dstAccess,
    const FeatureVkDispatch * dispatch = nullptr) noexcept
{
    VkBufferMemoryBarrier2 barrier{};
    barrier.sType = VK_STRUCTURE_TYPE_BUFFER_MEMORY_BARRIER_2;
    barrier.srcStageMask = srcStage;
    barrier.srcAccessMask = srcAccess;
    barrier.dstStageMask = dstStage;
    barrier.dstAccessMask = dstAccess;
    barrier.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.buffer = buffer;
    barrier.offset = offset;
    barrier.size = size;

    VkDependencyInfo dep{};
    dep.sType = VK_STRUCTURE_TYPE_DEPENDENCY_INFO;
    dep.bufferMemoryBarrierCount = 1u;
    dep.pBufferMemoryBarriers = &barrier;
    const FeatureVkDispatch & vk = (dispatch != nullptr) ? *dispatch : activeFeatureVkDispatch();
    vk.cmdPipelineBarrier2(cmd, &dep);
}

inline void cmdImageBarrier2(
    VkCommandBuffer cmd,
    VkImage image,
    VkImageAspectFlags aspect,
    uint32_t baseMip,
    uint32_t levelCount,
    VkImageLayout oldLayout,
    VkImageLayout newLayout,
    VkPipelineStageFlags2 srcStage,
    VkAccessFlags2 srcAccess,
    VkPipelineStageFlags2 dstStage,
    VkAccessFlags2 dstAccess,
    const FeatureVkDispatch * dispatch = nullptr) noexcept
{
    VkImageMemoryBarrier2 barrier{};
    barrier.sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2;
    barrier.srcStageMask = srcStage;
    barrier.srcAccessMask = srcAccess;
    barrier.dstStageMask = dstStage;
    barrier.dstAccessMask = dstAccess;
    barrier.oldLayout = oldLayout;
    barrier.newLayout = newLayout;
    barrier.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.image = image;
    barrier.subresourceRange.aspectMask = aspect;
    barrier.subresourceRange.baseMipLevel = baseMip;
    barrier.subresourceRange.levelCount = levelCount;
    barrier.subresourceRange.baseArrayLayer = 0u;
    barrier.subresourceRange.layerCount = 1u;

    VkDependencyInfo dep{};
    dep.sType = VK_STRUCTURE_TYPE_DEPENDENCY_INFO;
    dep.imageMemoryBarrierCount = 1u;
    dep.pImageMemoryBarriers = &barrier;
    const FeatureVkDispatch & vk = (dispatch != nullptr) ? *dispatch : activeFeatureVkDispatch();
    vk.cmdPipelineBarrier2(cmd, &dep);
}

#endif // SWG_GL08_HAS_VULKAN

static_assert(sizeof(Vec2) == 8 && alignof(Vec2) == 8);
static_assert(sizeof(Vec3) == 12);
static_assert(sizeof(Vec4) == 16 && alignof(Vec4) == 16);
static_assert(sizeof(UVec4) == 16 && alignof(UVec4) == 16);
static_assert(sizeof(Mat4) == 64 && alignof(Mat4) == 16);

} // namespace swg::nextgen::gl08::features

#endif // INCLUDED_GL08_VK_FEATURES_COMMON_HPP

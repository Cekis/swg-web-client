// ======================================================================
//
// vk_rt_dispatch.hpp
//
// Dynamic Vulkan 1.3 + Ray Tracing extension dispatch table, capability
// probing, math POD types, and lightweight GPU resource helpers for
// SWG Next-Gen Gl08Core/rt/.
//
// Strictly C++20, zero static Vulkan loader link requirement (all entry
// points resolved via vkGetDeviceProcAddr / vkGetInstanceProcAddr) so
// the module loads cleanly under Proton winevulkan targeting RTX 4080.
//
// ======================================================================

#ifndef SWG_NEXTGEN_GL08_RT_DISPATCH_HPP
#define SWG_NEXTGEN_GL08_RT_DISPATCH_HPP

#include <vulkan/vulkan.h>

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace swg::nextgen::gl08::rt {

// ----------------------------------------------------------------------
// Constants & instance visibility masks
// ----------------------------------------------------------------------

inline constexpr uint32_t kDefaultFramesInFlight = 3;

inline constexpr uint32_t kMaskOpaque         = 0x01u;
inline constexpr uint32_t kMaskAlphaTested    = 0x02u;
inline constexpr uint32_t kMaskDynamicSkinned = 0x04u;
inline constexpr uint32_t kMaskShadowCaster   = 0x08u;
inline constexpr uint32_t kMaskEmissive       = 0x10u;
inline constexpr uint32_t kMaskFoliage        = 0x20u;
inline constexpr uint32_t kMaskAllVisible     = 0xFFu;

inline constexpr uint32_t kMaskPrimaryShadow  = kMaskOpaque | kMaskAlphaTested | kMaskDynamicSkinned | kMaskShadowCaster | kMaskFoliage;
inline constexpr uint32_t kMaskPrimaryRay     = kMaskOpaque | kMaskAlphaTested | kMaskDynamicSkinned | kMaskEmissive | kMaskFoliage;

// ----------------------------------------------------------------------
// Minimal POD math types (column-major Mat4 matching GLSL/Vulkan)
// ----------------------------------------------------------------------

struct Vec2 {
    float x = 0.0f;
    float y = 0.0f;
};

struct Vec3 {
    float x = 0.0f;
    float y = 0.0f;
    float z = 0.0f;

    [[nodiscard]] constexpr Vec3 operator+(const Vec3& r) const noexcept { return {x + r.x, y + r.y, z + r.z}; }
    [[nodiscard]] constexpr Vec3 operator-(const Vec3& r) const noexcept { return {x - r.x, y - r.y, z - r.z}; }
    [[nodiscard]] constexpr Vec3 operator*(float s) const noexcept { return {x * s, y * s, z * s}; }
};

struct Vec4 {
    float x = 0.0f;
    float y = 0.0f;
    float z = 0.0f;
    float w = 0.0f;
};

struct Mat4 {
    // Column-major: m[col * 4 + row]
    float m[16] = {
        1.0f, 0.0f, 0.0f, 0.0f,
        0.0f, 1.0f, 0.0f, 0.0f,
        0.0f, 0.0f, 1.0f, 0.0f,
        0.0f, 0.0f, 0.0f, 1.0f
    };

    [[nodiscard]] static constexpr Mat4 identity() noexcept { return Mat4{}; }
    [[nodiscard]] bool isFinite() const noexcept;
    [[nodiscard]] float determinant3x3() const noexcept;
    [[nodiscard]] VkTransformMatrixKHR toVkTransform() const noexcept;
};

[[nodiscard]] constexpr float dot(const Vec3& a, const Vec3& b) noexcept {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}

[[nodiscard]] inline uint64_t alignUp(uint64_t value, uint64_t alignment) noexcept {
    if (alignment <= 1) {
        return value;
    }
    const uint64_t mask = alignment - 1;
    return (value + mask) & ~mask;
}

[[nodiscard]] inline VkDeviceSize alignUpVk(VkDeviceSize value, VkDeviceSize alignment) noexcept {
    return static_cast<VkDeviceSize>(alignUp(static_cast<uint64_t>(value), static_cast<uint64_t>(alignment)));
}

// ----------------------------------------------------------------------
// Device capability snapshot
// ----------------------------------------------------------------------

struct RtCapabilities {
    // Feature booleans
    bool hasBufferDeviceAddress = false;
    bool hasAccelerationStructure = false;
    bool hasRayQuery = false;
    bool hasDeferredHostOperations = false;
    bool hasOpacityMicromap = false;
    bool hasOpacityMicromap2State = false;
    bool hasDynamicRendering = false;
    bool hasSynchronization2 = false;
    bool hasTimelineSemaphore = false;
    bool hasScalarBlockLayout = false;
    bool hasDescriptorIndexing = false;
    bool hasShaderFloat16 = false;
    bool hasSubgroupBasic = false;

    // Vulkan limits & RT properties
    VkDeviceSize minAccelStructScratchOffsetAlignment = 256;
    uint64_t maxGeometryCount = 0;
    uint64_t maxInstanceCount = 0;
    uint64_t maxPrimitiveCount = 0;
    uint32_t maxMicromapSubdivisionLevel = 0;
    uint32_t maxPerStageDescriptorAccelStructs = 0;
    uint32_t maxComputeSharedMemorySize = 0;

    // Adapter identity metadata (for diagnostics / Proton winevulkan logs)
    uint32_t vendorId = 0;
    uint32_t deviceId = 0;
    uint32_t apiVersion = 0;
    uint32_t driverVersion = 0;
    std::string deviceName;

    [[nodiscard]] bool isHardwareRtReady() const noexcept {
        return hasBufferDeviceAddress && hasAccelerationStructure && hasRayQuery;
    }

    [[nodiscard]] bool isOpacityMicromapReady() const noexcept {
        return isHardwareRtReady() && hasOpacityMicromap && hasOpacityMicromap2State;
    }

    [[nodiscard]] bool isNvidia() const noexcept { return vendorId == 0x10DEu; }
};

// ----------------------------------------------------------------------
// Dynamic Vulkan 1.3 + RT function table
// ----------------------------------------------------------------------

struct VkRtDispatch {
    VkInstance instance = VK_NULL_HANDLE;
    VkPhysicalDevice physicalDevice = VK_NULL_HANDLE;
    VkDevice device = VK_NULL_HANDLE;
    VkPhysicalDeviceMemoryProperties memoryProperties{};
    RtCapabilities caps{};

    // Loader entry points supplied by host (Gl08Core)
    PFN_vkGetDeviceProcAddr pfnGetDeviceProcAddr = nullptr;

    // Core Vulkan 1.0/1.1/1.2/1.3 device functions
    PFN_vkCreateBuffer vkCreateBuffer = nullptr;
    PFN_vkDestroyBuffer vkDestroyBuffer = nullptr;
    PFN_vkGetBufferMemoryRequirements vkGetBufferMemoryRequirements = nullptr;
    PFN_vkAllocateMemory vkAllocateMemory = nullptr;
    PFN_vkFreeMemory vkFreeMemory = nullptr;
    PFN_vkBindBufferMemory vkBindBufferMemory = nullptr;
    PFN_vkMapMemory vkMapMemory = nullptr;
    PFN_vkUnmapMemory vkUnmapMemory = nullptr;
    PFN_vkFlushMappedMemoryRanges vkFlushMappedMemoryRanges = nullptr;
    PFN_vkInvalidateMappedMemoryRanges vkInvalidateMappedMemoryRanges = nullptr;

    PFN_vkCreateImage vkCreateImage = nullptr;
    PFN_vkDestroyImage vkDestroyImage = nullptr;
    PFN_vkGetImageMemoryRequirements vkGetImageMemoryRequirements = nullptr;
    PFN_vkBindImageMemory vkBindImageMemory = nullptr;
    PFN_vkCreateImageView vkCreateImageView = nullptr;
    PFN_vkDestroyImageView vkDestroyImageView = nullptr;
    PFN_vkCreateSampler vkCreateSampler = nullptr;
    PFN_vkDestroySampler vkDestroySampler = nullptr;

    PFN_vkCreateShaderModule vkCreateShaderModule = nullptr;
    PFN_vkDestroyShaderModule vkDestroyShaderModule = nullptr;
    PFN_vkCreateDescriptorSetLayout vkCreateDescriptorSetLayout = nullptr;
    PFN_vkDestroyDescriptorSetLayout vkDestroyDescriptorSetLayout = nullptr;
    PFN_vkCreateDescriptorPool vkCreateDescriptorPool = nullptr;
    PFN_vkDestroyDescriptorPool vkDestroyDescriptorPool = nullptr;
    PFN_vkAllocateDescriptorSets vkAllocateDescriptorSets = nullptr;
    PFN_vkFreeDescriptorSets vkFreeDescriptorSets = nullptr;
    PFN_vkUpdateDescriptorSets vkUpdateDescriptorSets = nullptr;
    PFN_vkCreatePipelineLayout vkCreatePipelineLayout = nullptr;
    PFN_vkDestroyPipelineLayout vkDestroyPipelineLayout = nullptr;
    PFN_vkCreateComputePipelines vkCreateComputePipelines = nullptr;
    PFN_vkDestroyPipeline vkDestroyPipeline = nullptr;

    PFN_vkCreateQueryPool vkCreateQueryPool = nullptr;
    PFN_vkDestroyQueryPool vkDestroyQueryPool = nullptr;
    PFN_vkGetQueryPoolResults vkGetQueryPoolResults = nullptr;
    PFN_vkCmdResetQueryPool vkCmdResetQueryPool = nullptr;

    PFN_vkCmdBindPipeline vkCmdBindPipeline = nullptr;
    PFN_vkCmdBindDescriptorSets vkCmdBindDescriptorSets = nullptr;
    PFN_vkCmdPushConstants vkCmdPushConstants = nullptr;
    PFN_vkCmdDispatch vkCmdDispatch = nullptr;
    PFN_vkCmdCopyBuffer vkCmdCopyBuffer = nullptr;
    PFN_vkCmdPipelineBarrier vkCmdPipelineBarrier = nullptr;
    PFN_vkCmdPipelineBarrier2 vkCmdPipelineBarrier2 = nullptr;

    // VK_KHR_buffer_device_address (core 1.2 or KHR)
    PFN_vkGetBufferDeviceAddress vkGetBufferDeviceAddress = nullptr;

    // VK_KHR_acceleration_structure
    PFN_vkCreateAccelerationStructureKHR vkCreateAccelerationStructureKHR = nullptr;
    PFN_vkDestroyAccelerationStructureKHR vkDestroyAccelerationStructureKHR = nullptr;
    PFN_vkGetAccelerationStructureBuildSizesKHR vkGetAccelerationStructureBuildSizesKHR = nullptr;
    PFN_vkGetAccelerationStructureDeviceAddressKHR vkGetAccelerationStructureDeviceAddressKHR = nullptr;
    PFN_vkCmdBuildAccelerationStructuresKHR vkCmdBuildAccelerationStructuresKHR = nullptr;
    PFN_vkCmdCopyAccelerationStructureKHR vkCmdCopyAccelerationStructureKHR = nullptr;
    PFN_vkCmdWriteAccelerationStructuresPropertiesKHR vkCmdWriteAccelerationStructuresPropertiesKHR = nullptr;

    // VK_EXT_opacity_micromap (optional)
    PFN_vkCreateMicromapEXT vkCreateMicromapEXT = nullptr;
    PFN_vkDestroyMicromapEXT vkDestroyMicromapEXT = nullptr;
    PFN_vkGetMicromapBuildSizesEXT vkGetMicromapBuildSizesEXT = nullptr;
    PFN_vkCmdBuildMicromapsEXT vkCmdBuildMicromapsEXT = nullptr;
    PFN_vkCmdWriteMicromapsPropertiesEXT vkCmdWriteMicromapsPropertiesEXT = nullptr;

    // Optional debug naming (VK_EXT_debug_utils)
    PFN_vkSetDebugUtilsObjectNameEXT vkSetDebugUtilsObjectNameEXT = nullptr;

    // Optional sync2 fallback loader (KHR suffix if core 1.3 entry is absent)
    PFN_vkCmdPipelineBarrier2KHR vkCmdPipelineBarrier2KHR = nullptr;

    // Logging hook (optional; silent if unset)
    std::function<void(int /*severity 0=info,1=warn,2=err*/, std::string_view)> logFn;

    [[nodiscard]] bool load(
        VkInstance inInstance,
        VkPhysicalDevice inPhysicalDevice,
        VkDevice inDevice,
        PFN_vkGetInstanceProcAddr getInstanceProcAddr,
        PFN_vkGetDeviceProcAddr getDeviceProcAddr,
        const RtCapabilities& probedCaps);

    [[nodiscard]] bool isValid() const noexcept {
        return device != VK_NULL_HANDLE &&
               vkCreateBuffer != nullptr &&
               vkDestroyBuffer != nullptr &&
               vkAllocateMemory != nullptr &&
               vkFreeMemory != nullptr;
    }

    void logInfo(std::string_view msg) const { if (logFn) logFn(0, msg); }
    void logWarn(std::string_view msg) const { if (logFn) logFn(1, msg); }
    void logError(std::string_view msg) const { if (logFn) logFn(2, msg); }

    void setObjectName(VkObjectType type, uint64_t handle, const char* name) const;
    void cmdPipelineBarrier2Compat(VkCommandBuffer cmd, const VkDependencyInfo& dep) const;
};

// Probe physical device for Vulkan 1.3 + RT + OMM capabilities.
// Queries vkGetPhysicalDeviceFeatures2 / Properties2 dynamically.
[[nodiscard]] RtCapabilities probeRtCapabilities(
    VkPhysicalDevice physicalDevice,
    PFN_vkGetInstanceProcAddr getInstanceProcAddr,
    VkInstance instance,
    std::span<const std::string_view> enabledDeviceExtensions = {});

// ----------------------------------------------------------------------
// Lightweight GPU buffer / image wrappers (owned by caller)
// ----------------------------------------------------------------------

struct GpuBuffer {
    VkBuffer buffer = VK_NULL_HANDLE;
    VkDeviceMemory memory = VK_NULL_HANDLE;
    VkDeviceAddress deviceAddress = 0;
    VkDeviceSize size = 0;
    void* mapped = nullptr;

    [[nodiscard]] bool valid() const noexcept { return buffer != VK_NULL_HANDLE; }
};

struct GpuImage {
    VkImage image = VK_NULL_HANDLE;
    VkDeviceMemory memory = VK_NULL_HANDLE;
    VkImageView view = VK_NULL_HANDLE;
    VkFormat format = VK_FORMAT_UNDEFINED;
    uint32_t width = 0;
    uint32_t height = 0;
    uint32_t depth = 1;
    uint32_t mipLevels = 1;
    VkImageLayout layout = VK_IMAGE_LAYOUT_UNDEFINED;

    [[nodiscard]] bool valid() const noexcept {
        return image != VK_NULL_HANDLE && view != VK_NULL_HANDLE;
    }
};

// Callback used by RT passes and SVGF denoiser to load compiled SPIR-V bytecode.
using SpirvLoaderFn = std::function<std::vector<uint32_t>(std::string_view shaderName)>;

[[nodiscard]] uint32_t findMemoryType(
    const VkPhysicalDeviceMemoryProperties& memProps,
    uint32_t typeFilter,
    VkMemoryPropertyFlags properties);

[[nodiscard]] VkResult createGpuBuffer(
    const VkRtDispatch& d,
    VkDeviceSize size,
    VkBufferUsageFlags usage,
    VkMemoryPropertyFlags memoryFlags,
    bool allocateDeviceAddress,
    GpuBuffer& outBuffer,
    const char* debugName = nullptr);

void destroyGpuBuffer(const VkRtDispatch& d, GpuBuffer& buf);

[[nodiscard]] VkResult createGpuImage2D(
    const VkRtDispatch& d,
    uint32_t width,
    uint32_t height,
    VkFormat format,
    VkImageUsageFlags usage,
    GpuImage& outImage,
    const char* debugName = nullptr);

void destroyGpuImage(const VkRtDispatch& d, GpuImage& img);

[[nodiscard]] VkShaderModule createShaderModuleFromSpirv(
    const VkRtDispatch& d,
    std::span<const uint32_t> spirv,
    const char* debugName = nullptr);

void transitionImageLayout(
    const VkRtDispatch& d,
    VkCommandBuffer cmd,
    GpuImage& img,
    VkImageLayout newLayout,
    VkPipelineStageFlags2 srcStage,
    VkAccessFlags2 srcAccess,
    VkPipelineStageFlags2 dstStage,
    VkAccessFlags2 dstAccess);

void insertMemoryBarrier(
    const VkRtDispatch& d,
    VkCommandBuffer cmd,
    VkPipelineStageFlags2 srcStage,
    VkAccessFlags2 srcAccess,
    VkPipelineStageFlags2 dstStage,
    VkAccessFlags2 dstAccess);

void insertBufferBarrier(
    const VkRtDispatch& d,
    VkCommandBuffer cmd,
    VkBuffer buffer,
    VkDeviceSize offset,
    VkDeviceSize size,
    VkPipelineStageFlags2 srcStage,
    VkAccessFlags2 srcAccess,
    VkPipelineStageFlags2 dstStage,
    VkAccessFlags2 dstAccess);

// Check helper for FNV-1a hashing
[[nodiscard]] inline uint64_t hashCombine64(uint64_t seed, uint64_t value) noexcept {
    constexpr uint64_t kPrime = 0x100000001b3ULL;
    seed ^= value + 0x9e3779b97f4a7c15ULL + (seed << 6u) + (seed >> 2u);
    seed *= kPrime;
    return seed;
}

} // namespace swg::nextgen::gl08::rt

#endif // SWG_NEXTGEN_GL08_RT_DISPATCH_HPP

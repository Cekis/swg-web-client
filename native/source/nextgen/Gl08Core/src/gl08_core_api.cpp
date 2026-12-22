#include "gl08_core_state.hpp"
#include "../features/vk_features_common.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <limits>
#include <memory>
#include <mutex>
#include <span>
#include <sstream>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

#if defined(_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#endif

namespace swg::nextgen::gl08
{

// ---------------------------------------------------------------------------
// Thread-safe last-error storage
// ---------------------------------------------------------------------------

namespace
{

std::mutex g_errorMutex;
std::string g_lastError;

std::mutex g_registryMutex;
uint64_t g_nextDeviceHandle = 1u;
std::unordered_map<Gl08DeviceHandle, std::unique_ptr<Gl08DeviceState>> g_devices;

// Safe lookup — caller receives raw pointer; callers should lock state->mutex
// while mutating state. Devices are only erased in api_remove().
Gl08DeviceState* getDevice(Gl08DeviceHandle handle) noexcept
{
    if (handle == GL08_INVALID_HANDLE)
    {
        setLastError("Invalid device handle (GL08_INVALID_HANDLE)");
        return nullptr;
    }
    std::lock_guard<std::mutex> lock(g_registryMutex);
    auto it = g_devices.find(handle);
    if (it == g_devices.end())
    {
        setLastError("Unknown or destroyed device handle");
        return nullptr;
    }
    return it->second.get();
}

template <typename T>
bool checkInputStruct(const T* ptr, const char* name) noexcept
{
    if (!ptr)
    {
        setLastError(std::string("Null pointer argument: ") + name);
        return false;
    }
    if (ptr->struct_size != 0u && ptr->struct_size < sizeof(T))
    {
        setLastError(std::string("struct_size mismatch for ") + name);
        return false;
    }
    return true;
}

// ---------------------------------------------------------------------------
// Format & enum conversion helpers
// ---------------------------------------------------------------------------

VkFormat toVkFormat(Gl08TextureFormat fmt) noexcept
{
    switch (fmt)
    {
    case GL08_FMT_ARGB_8888:      return VK_FORMAT_B8G8R8A8_UNORM;
    case GL08_FMT_XRGB_8888:      return VK_FORMAT_B8G8R8A8_UNORM;
    case GL08_FMT_ARGB_4444:      return VK_FORMAT_B4G4R4A4_UNORM_PACK16;
    case GL08_FMT_ARGB_1555:      return VK_FORMAT_A1R5G5B5_UNORM_PACK16;
    case GL08_FMT_RGB_565:        return VK_FORMAT_R5G6B5_UNORM_PACK16;
    case GL08_FMT_RGB_555:        return VK_FORMAT_A1R5G5B5_UNORM_PACK16;
    case GL08_FMT_RGB_888:        return VK_FORMAT_R8G8B8_UNORM;
    case GL08_FMT_DXT1:           return VK_FORMAT_BC1_RGBA_UNORM_BLOCK;
    case GL08_FMT_DXT1_SRGB:      return VK_FORMAT_BC1_RGBA_SRGB_BLOCK;
    case GL08_FMT_DXT2:
    case GL08_FMT_DXT3:           return VK_FORMAT_BC2_UNORM_BLOCK;
    case GL08_FMT_DXT4:
    case GL08_FMT_DXT5:           return VK_FORMAT_BC3_UNORM_BLOCK;
    case GL08_FMT_DXT5_SRGB:      return VK_FORMAT_BC3_SRGB_BLOCK;
    case GL08_FMT_A8:
    case GL08_FMT_L8:
    case GL08_FMT_P8:             return VK_FORMAT_R8_UNORM;
    case GL08_FMT_RGBA_16F:       return VK_FORMAT_R16G16B16A16_SFLOAT;
    case GL08_FMT_RGBA_32F:       return VK_FORMAT_R32G32B32A32_SFLOAT;
    case GL08_FMT_BC4_UNORM:      return VK_FORMAT_BC4_UNORM_BLOCK;
    case GL08_FMT_BC5_UNORM:      return VK_FORMAT_BC5_UNORM_BLOCK;
    case GL08_FMT_BC6H_UF16:      return VK_FORMAT_BC6H_UFLOAT_BLOCK;
    case GL08_FMT_BC7_UNORM:      return VK_FORMAT_BC7_UNORM_BLOCK;
    case GL08_FMT_BC7_SRGB:       return VK_FORMAT_BC7_SRGB_BLOCK;
    case GL08_FMT_R16F:           return VK_FORMAT_R16_SFLOAT;
    case GL08_FMT_RG16F:          return VK_FORMAT_R16G16_SFLOAT;
    case GL08_FMT_R32F:           return VK_FORMAT_R32_SFLOAT;
    case GL08_FMT_RG32F:          return VK_FORMAT_R32G32_SFLOAT;
    case GL08_FMT_R11G11B10F:     return VK_FORMAT_B10G11R11_UFLOAT_PACK32;
    case GL08_FMT_RGBA_8888_SRGB: return VK_FORMAT_R8G8B8A8_SRGB;
    case GL08_FMT_D32F:           return VK_FORMAT_D32_SFLOAT;
    case GL08_FMT_D24S8:          return VK_FORMAT_D24_UNORM_S8_UINT;
    case GL08_FMT_R32_UINT:       return VK_FORMAT_R32_UINT;
    default:                      return VK_FORMAT_UNDEFINED;
    }
}

bool isDepthFormat(Gl08TextureFormat fmt) noexcept
{
    return fmt == GL08_FMT_D32F || fmt == GL08_FMT_D24S8;
}

bool hasStencilComponent(Gl08TextureFormat fmt) noexcept
{
    return fmt == GL08_FMT_D24S8;
}

VkShaderStageFlagBits toVkShaderStage(Gl08ShaderStage stage) noexcept
{
    switch (stage)
    {
    case GL08_STAGE_VERTEX:      return VK_SHADER_STAGE_VERTEX_BIT;
    case GL08_STAGE_PIXEL:       return VK_SHADER_STAGE_FRAGMENT_BIT;
    case GL08_STAGE_COMPUTE:     return VK_SHADER_STAGE_COMPUTE_BIT;
    case GL08_STAGE_RAYGEN:      return VK_SHADER_STAGE_RAYGEN_BIT_KHR;
    case GL08_STAGE_CLOSEST_HIT: return VK_SHADER_STAGE_CLOSEST_HIT_BIT_KHR;
    case GL08_STAGE_ANY_HIT:     return VK_SHADER_STAGE_ANY_HIT_BIT_KHR;
    case GL08_STAGE_MISS:        return VK_SHADER_STAGE_MISS_BIT_KHR;
    default:                     return VK_SHADER_STAGE_VERTEX_BIT;
    }
}

VkSampleCountFlagBits toVkSampleCount(uint32_t samples) noexcept
{
    switch (samples)
    {
    case 2:  return VK_SAMPLE_COUNT_2_BIT;
    case 4:  return VK_SAMPLE_COUNT_4_BIT;
    case 8:  return VK_SAMPLE_COUNT_8_BIT;
    case 16: return VK_SAMPLE_COUNT_16_BIT;
    default: return VK_SAMPLE_COUNT_1_BIT;
    }
}

VkPrimitiveTopology toVkTopology(Gl08PrimitiveTopology topo) noexcept
{
    switch (topo)
    {
    case GL08_TOPO_POINT_LIST:     return VK_PRIMITIVE_TOPOLOGY_POINT_LIST;
    case GL08_TOPO_LINE_LIST:      return VK_PRIMITIVE_TOPOLOGY_LINE_LIST;
    case GL08_TOPO_LINE_STRIP:     return VK_PRIMITIVE_TOPOLOGY_LINE_STRIP;
    case GL08_TOPO_TRIANGLE_LIST:  return VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST;
    case GL08_TOPO_TRIANGLE_STRIP: return VK_PRIMITIVE_TOPOLOGY_TRIANGLE_STRIP;
    case GL08_TOPO_TRIANGLE_FAN:   return VK_PRIMITIVE_TOPOLOGY_TRIANGLE_FAN;
    case GL08_TOPO_QUAD_LIST:      return VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST;
    default:                       return VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST;
    }
}

VkPolygonMode toVkPolygonMode(Gl08FillMode mode) noexcept
{
    // VkDeviceContext does not enable fillModeNonSolid yet; keep FILL so
    // wireframe requests never trigger Vulkan validation errors.
    (void)mode;
    return VK_POLYGON_MODE_FILL;
}

VkCullModeFlags toVkCullMode(Gl08CullMode mode) noexcept
{
    switch (mode)
    {
    case GL08_CULL_NONE: return VK_CULL_MODE_NONE;
    case GL08_CULL_CW:   return VK_CULL_MODE_FRONT_BIT;
    case GL08_CULL_CCW:  return VK_CULL_MODE_BACK_BIT;
    default:             return VK_CULL_MODE_BACK_BIT;
    }
}

VkFormat toVkVertexFormat(Gl08VertexAttribFormat fmt) noexcept
{
    switch (fmt)
    {
    case GL08_ATTR_FLOAT1:   return VK_FORMAT_R32_SFLOAT;
    case GL08_ATTR_FLOAT2:   return VK_FORMAT_R32G32_SFLOAT;
    case GL08_ATTR_FLOAT3:   return VK_FORMAT_R32G32B32_SFLOAT;
    case GL08_ATTR_FLOAT4:   return VK_FORMAT_R32G32B32A32_SFLOAT;
    case GL08_ATTR_RGBA8_UN: return VK_FORMAT_R8G8B8A8_UNORM;
    case GL08_ATTR_UBYTE4:   return VK_FORMAT_R8G8B8A8_UINT;
    case GL08_ATTR_SHORT2N:  return VK_FORMAT_R16G16_SNORM;
    case GL08_ATTR_HALF2:    return VK_FORMAT_R16G16_SFLOAT;
    case GL08_ATTR_HALF4:    return VK_FORMAT_R16G16B16A16_SFLOAT;
    default:                 return VK_FORMAT_UNDEFINED;
    }
}

VkRect2D computeActiveScissorRect(const ActiveFrameState& frame) noexcept
{
    VkRect2D sc{};
    if (frame.scissorEnabled)
    {
        sc.offset = {std::max(0, frame.scissorRect.x), std::max(0, frame.scissorRect.y)};
        sc.extent = {
            static_cast<uint32_t>(std::max(1, frame.scissorRect.width)),
            static_cast<uint32_t>(std::max(1, frame.scissorRect.height))
        };
    }
    else
    {
        sc.offset = {0, 0};
        sc.extent = {
            static_cast<uint32_t>(std::max(1.0f, frame.viewport.width)),
            static_cast<uint32_t>(std::max(1.0f, frame.viewport.height))
        };
    }
    return sc;
}

VkClearColorValue argbToClearColor(uint32_t argb) noexcept
{
    VkClearColorValue c{};
    c.float32[0] = static_cast<float>((argb >> 16) & 0xFFu) / 255.0f;
    c.float32[1] = static_cast<float>((argb >> 8) & 0xFFu) / 255.0f;
    c.float32[2] = static_cast<float>(argb & 0xFFu) / 255.0f;
    c.float32[3] = static_cast<float>((argb >> 24) & 0xFFu) / 255.0f;
    return c;
}

uint32_t queryLocalVideoMemoryMb(const Gl08DeviceState& state) noexcept
{
    const auto& base = state.deviceCtx.dispatch();
    if (!base.vkGetPhysicalDeviceMemoryProperties || state.deviceCtx.physicalDevice() == VK_NULL_HANDLE)
        return 0u;

    VkPhysicalDeviceMemoryProperties memProps{};
    base.vkGetPhysicalDeviceMemoryProperties(state.deviceCtx.physicalDevice(), &memProps);
    uint64_t totalDeviceLocal = 0;
    for (uint32_t i = 0; i < memProps.memoryHeapCount; ++i)
    {
        if (memProps.memoryHeaps[i].flags & VK_MEMORY_HEAP_DEVICE_LOCAL_BIT)
            totalDeviceLocal += memProps.memoryHeaps[i].size;
    }
    return static_cast<uint32_t>(totalDeviceLocal / (1024ull * 1024ull));
}

void populateCapabilitiesLocked(Gl08DeviceState& state) noexcept
{
    const FeatureCapabilities& fc = state.deviceCtx.capabilities();
    auto& ext = state.extReport;
    ext.khrDynamicRendering = fc.dynamicRendering;
    ext.khrSynchronization2 = fc.synchronization2;
    ext.extDescriptorIndexing = fc.descriptorIndexing;
    ext.khrBufferDeviceAddress = fc.bufferDeviceAddress;
    ext.khrAccelerationStructure = fc.accelerationStructureEnabled;
    ext.khrRayQuery = fc.rayQueryEnabled;
    ext.extOpacityMicromap = fc.opacityMicromapEnabled;
    ext.khrFragmentShadingRate = fc.fragmentShadingRateEnabled;

    Gl08DeviceCaps& caps = state.cachedCaps;
    std::memset(&caps, 0, sizeof(caps));
    caps.struct_size = static_cast<uint32_t>(sizeof(Gl08DeviceCaps));
    caps.vulkan_api_version = fc.apiVersion;
    caps.shader_capability = 0x00000300; // SM 3.0+ compatible baseline for legacy SWG queries
    caps.video_memory_mb = static_cast<int32_t>(queryLocalVideoMemoryMb(state));
    caps.max_vertex_streams = static_cast<int32_t>(GL08_MAX_VERTEX_STREAMS);
    caps.supports_mipmapped_cubemaps = GL08_TRUE;
    caps.supports_scissor_rect = GL08_TRUE;
    caps.supports_hw_cursor = GL08_TRUE;
    caps.supports_two_sided_stencil = GL08_TRUE;
    caps.supports_stream_offsets = GL08_TRUE;
    caps.supports_dynamic_textures = GL08_TRUE;
    caps.supports_antialias = GL08_TRUE;
    caps.supports_ray_query = fc.rayQueryEnabled ? GL08_TRUE : GL08_FALSE;
    caps.supports_accel_struct = fc.accelerationStructureEnabled ? GL08_TRUE : GL08_FALSE;
    caps.supports_opacity_micromap = fc.opacityMicromapEnabled ? GL08_TRUE : GL08_FALSE;
    caps.supports_mesh_shaders = GL08_FALSE;
    caps.supports_bindless_descriptors =
        (fc.descriptorIndexing && fc.descriptorUpdateAfterBind &&
         fc.runtimeDescriptorArray && fc.descriptorBindingPartiallyBound)
            ? GL08_TRUE
            : GL08_FALSE;

    // Upscalers / Reflex SDK bridges are not hard-linked into the core DLL yet;
    // built-in fallbacks (TAA / Spatial CAS / SVGF) remain safely toggleable.
    caps.supports_dlss = GL08_FALSE;
    caps.supports_dlss_rr = GL08_FALSE;
    caps.supports_dlss_fg = GL08_FALSE;
    caps.supports_fsr3 = GL08_FALSE;
    caps.supports_xess = GL08_FALSE;
    caps.supports_reflex = GL08_FALSE;
    caps.running_under_wine_proton = fc.wineVulkanDetected ? GL08_TRUE : GL08_FALSE;

    std::strncpy(caps.adapter_name, fc.deviceName, sizeof(caps.adapter_name) - 1);
    caps.adapter_name[sizeof(caps.adapter_name) - 1] = '\0';
}

// ---------------------------------------------------------------------------
// Immediate one-shot command buffer helper (staging copies / transitions)
// ---------------------------------------------------------------------------

bool ensureImmediateResourcesLocked(Gl08DeviceState& state) noexcept
{
    if (state.immediateCmdPool != VK_NULL_HANDLE &&
        state.immediateCmdBuf != VK_NULL_HANDLE &&
        state.immediateFence != VK_NULL_HANDLE)
    {
        return true;
    }

    const auto& base = state.deviceCtx.dispatch();
    VkDevice dev = state.deviceCtx.device();
    if (dev == VK_NULL_HANDLE || !base.vkCreateCommandPool ||
        !base.vkAllocateCommandBuffers || !base.vkCreateFence)
    {
        return false;
    }

    VkCommandPoolCreateInfo poolCi{};
    poolCi.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO;
    poolCi.flags = VK_COMMAND_POOL_CREATE_TRANSIENT_BIT | VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT;
    poolCi.queueFamilyIndex = state.deviceCtx.queueFamilies().graphics;
    if (base.vkCreateCommandPool(dev, &poolCi, nullptr, &state.immediateCmdPool) != VK_SUCCESS)
        return false;

    VkCommandBufferAllocateInfo allocCi{};
    allocCi.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO;
    allocCi.commandPool = state.immediateCmdPool;
    allocCi.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
    allocCi.commandBufferCount = 1;
    if (base.vkAllocateCommandBuffers(dev, &allocCi, &state.immediateCmdBuf) != VK_SUCCESS)
        return false;

    VkFenceCreateInfo fenceCi{};
    fenceCi.sType = VK_STRUCTURE_TYPE_FENCE_CREATE_INFO;
    if (base.vkCreateFence(dev, &fenceCi, nullptr, &state.immediateFence) != VK_SUCCESS)
        return false;

    return true;
}

template <typename Fn>
bool submitImmediateCommandsLocked(Gl08DeviceState& state, Fn&& recordFn)
{
    if (!ensureImmediateResourcesLocked(state))
        return false;

    const auto& base = state.deviceCtx.dispatch();
    VkDevice dev = state.deviceCtx.device();
    if (!base.vkResetCommandBuffer || !base.vkBeginCommandBuffer || !base.vkEndCommandBuffer ||
        !base.vkResetFences || !base.vkWaitForFences || !base.vkQueueSubmit2)
    {
        return false;
    }

    base.vkResetCommandBuffer(state.immediateCmdBuf, 0);
    VkCommandBufferBeginInfo bi{};
    bi.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
    bi.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
    if (base.vkBeginCommandBuffer(state.immediateCmdBuf, &bi) != VK_SUCCESS)
        return false;

    recordFn(state.immediateCmdBuf);

    if (base.vkEndCommandBuffer(state.immediateCmdBuf) != VK_SUCCESS)
        return false;

    base.vkResetFences(dev, 1, &state.immediateFence);

    VkCommandBufferSubmitInfo cmdInfo{};
    cmdInfo.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_SUBMIT_INFO;
    cmdInfo.commandBuffer = state.immediateCmdBuf;

    VkSubmitInfo2 submitInfo{};
    submitInfo.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO_2;
    submitInfo.commandBufferInfoCount = 1;
    submitInfo.pCommandBufferInfos = &cmdInfo;

    VkResult submitRes = VK_SUCCESS;
    {
        std::lock_guard<std::mutex> qLock(state.deviceCtx.graphicsQueue().submitMutex);
        submitRes = base.vkQueueSubmit2(state.deviceCtx.graphicsQueue().handle, 1, &submitInfo, state.immediateFence);
    }
    if (submitRes != VK_SUCCESS)
        return false;

    return base.vkWaitForFences(dev, 1, &state.immediateFence, VK_TRUE, UINT64_MAX) == VK_SUCCESS;
}

// ---------------------------------------------------------------------------
// Low-level buffer / image allocation helpers
// ---------------------------------------------------------------------------

VkResult allocateBufferRawLocked(
    Gl08DeviceState& state,
    VkDeviceSize size,
    VkBufferUsageFlags usage,
    VkMemoryPropertyFlags memFlags,
    bool allocateDeviceAddress,
    VkBuffer& outBuffer,
    VkDeviceMemory& outMemory,
    VkDeviceAddress& outAddress) noexcept
{
    outBuffer = VK_NULL_HANDLE;
    outMemory = VK_NULL_HANDLE;
    outAddress = 0;

    if (!state.extraVk.hasBufferOps() || size == 0)
        return VK_ERROR_INITIALIZATION_FAILED;

    VkDevice dev = state.deviceCtx.device();
    VkBufferCreateInfo bci{};
    bci.sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO;
    bci.size = size;
    bci.usage = usage;
    bci.sharingMode = VK_SHARING_MODE_EXCLUSIVE;

    VkResult res = state.extraVk.vkCreateBuffer(dev, &bci, nullptr, &outBuffer);
    if (res != VK_SUCCESS)
        return res;

    VkMemoryRequirements req{};
    state.extraVk.vkGetBufferMemoryRequirements(dev, outBuffer, &req);

    uint32_t memType = state.deviceCtx.findMemoryType(req.memoryTypeBits, memFlags);
    if (memType == UINT32_MAX && (memFlags & VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT))
        memType = state.deviceCtx.findMemoryType(req.memoryTypeBits, VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT);
    if (memType == UINT32_MAX)
    {
        state.extraVk.vkDestroyBuffer(dev, outBuffer, nullptr);
        outBuffer = VK_NULL_HANDLE;
        return VK_ERROR_OUT_OF_DEVICE_MEMORY;
    }

    VkMemoryAllocateFlagsInfo flagsInfo{};
    flagsInfo.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_FLAGS_INFO;
    flagsInfo.flags = VK_MEMORY_ALLOCATE_DEVICE_ADDRESS_BIT;

    VkMemoryAllocateInfo mai{};
    mai.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO;
    mai.allocationSize = req.size;
    mai.memoryTypeIndex = memType;
    if (allocateDeviceAddress)
        mai.pNext = &flagsInfo;

    res = state.extraVk.vkAllocateMemory(dev, &mai, nullptr, &outMemory);
    if (res != VK_SUCCESS)
    {
        state.extraVk.vkDestroyBuffer(dev, outBuffer, nullptr);
        outBuffer = VK_NULL_HANDLE;
        return res;
    }

    res = state.extraVk.vkBindBufferMemory(dev, outBuffer, outMemory, 0);
    if (res != VK_SUCCESS)
    {
        state.extraVk.vkFreeMemory(dev, outMemory, nullptr);
        state.extraVk.vkDestroyBuffer(dev, outBuffer, nullptr);
        outMemory = VK_NULL_HANDLE;
        outBuffer = VK_NULL_HANDLE;
        return res;
    }

    if (allocateDeviceAddress && state.deviceCtx.dispatch().vkGetBufferDeviceAddress)
    {
        VkBufferDeviceAddressInfo bdai{};
        bdai.sType = VK_STRUCTURE_TYPE_BUFFER_DEVICE_ADDRESS_INFO;
        bdai.buffer = outBuffer;
        outAddress = state.deviceCtx.dispatch().vkGetBufferDeviceAddress(dev, &bdai);
    }

    return VK_SUCCESS;
}

void cmdImageBarrier2Locked(
    const Gl08DeviceState& state,
    VkCommandBuffer cmd,
    VkImage image,
    VkImageAspectFlags aspect,
    uint32_t baseMip,
    uint32_t mipCount,
    uint32_t baseLayer,
    uint32_t layerCount,
    VkImageLayout oldLayout,
    VkImageLayout newLayout,
    VkPipelineStageFlags2 srcStage,
    VkAccessFlags2 srcAccess,
    VkPipelineStageFlags2 dstStage,
    VkAccessFlags2 dstAccess) noexcept
{
    const auto& base = state.deviceCtx.dispatch();
    if (!base.vkCmdPipelineBarrier2 || image == VK_NULL_HANDLE)
        return;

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
    barrier.subresourceRange.levelCount = mipCount;
    barrier.subresourceRange.baseArrayLayer = baseLayer;
    barrier.subresourceRange.layerCount = layerCount;

    VkDependencyInfo dep{};
    dep.sType = VK_STRUCTURE_TYPE_DEPENDENCY_INFO;
    dep.imageMemoryBarrierCount = 1;
    dep.pImageMemoryBarriers = &barrier;
    base.vkCmdPipelineBarrier2(cmd, &dep);
}

void endDynamicRenderingIfActiveLocked(Gl08DeviceState& state) noexcept
{
    if (!state.frame.renderingActive)
        return;
    const auto& base = state.deviceCtx.dispatch();
    if (base.vkCmdEndRendering && state.frame.graphicsCmd != VK_NULL_HANDLE)
        base.vkCmdEndRendering(state.frame.graphicsCmd);
    state.frame.renderingActive = false;
}

void beginDynamicRenderingIfNeededLocked(Gl08DeviceState& state, bool forceClear) noexcept
{
    if (state.frame.renderingActive || !state.frame.inScene || state.frame.graphicsCmd == VK_NULL_HANDLE)
        return;

    const auto& base = state.deviceCtx.dispatch();
    if (!base.vkCmdBeginRendering)
        return;

    VkCommandBuffer cmd = state.frame.graphicsCmd;
    const SwapchainState& sw = state.deviceCtx.swapchain();

    VkRect2D renderArea{{0, 0}, sw.extent};
    std::array<VkRenderingAttachmentInfo, GL08_MAX_MRT_TARGETS> colorAttachments{};
    uint32_t colorCount = 0;
    VkRenderingAttachmentInfo depthAttachment{};
    bool hasDepth = false;
    bool hasStencil = false;

    if (state.frame.colorTargetCount > 0)
    {
        for (uint32_t i = 0; i < state.frame.colorTargetCount; ++i)
        {
            auto it = state.textures.find(state.frame.colorTargets[i]);
            if (it == state.textures.end() || it->second.view == VK_NULL_HANDLE)
                continue;
            TextureResource& tex = it->second;
            if (colorCount == 0)
            {
                renderArea.offset = {0, 0};
                renderArea.extent = {tex.width, tex.height};
            }
            if (tex.currentLayout != VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL)
            {
                cmdImageBarrier2Locked(
                    state, cmd, tex.image, tex.aspect, 0, tex.mipLevels, 0, tex.arrayLayers,
                    tex.currentLayout, VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
                    VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, 0,
                    VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
                    VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT | VK_ACCESS_2_COLOR_ATTACHMENT_READ_BIT);
                tex.currentLayout = VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL;
            }
            VkRenderingAttachmentInfo& att = colorAttachments[colorCount++];
            att.sType = VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO;
            att.imageView = tex.view;
            att.imageLayout = VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL;
            att.loadOp = (forceClear && state.frame.pendingClearColor)
                ? VK_ATTACHMENT_LOAD_OP_CLEAR
                : VK_ATTACHMENT_LOAD_OP_LOAD;
            att.storeOp = VK_ATTACHMENT_STORE_OP_STORE;
            if (forceClear && state.frame.pendingClearColor)
                att.clearValue.color = argbToClearColor(state.frame.pendingClearColorArgb);
        }
    }
    else if (sw.isValid() && state.frame.swapchainImageIndex < sw.imageViews.size())
    {
        VkImage img = sw.images[state.frame.swapchainImageIndex];
        if (!state.frame.swapchainTransitionedToColor)
        {
            cmdImageBarrier2Locked(
                state, cmd, img, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1,
                VK_IMAGE_LAYOUT_UNDEFINED, VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
                VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, 0,
                VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
                VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT);
            state.frame.swapchainTransitionedToColor = true;
        }
        VkRenderingAttachmentInfo& att = colorAttachments[colorCount++];
        att.sType = VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO;
        att.imageView = sw.imageViews[state.frame.swapchainImageIndex];
        att.imageLayout = VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL;
        att.loadOp = (forceClear && state.frame.pendingClearColor)
            ? VK_ATTACHMENT_LOAD_OP_CLEAR
            : VK_ATTACHMENT_LOAD_OP_LOAD;
        att.storeOp = VK_ATTACHMENT_STORE_OP_STORE;
        if (forceClear && state.frame.pendingClearColor)
            att.clearValue.color = argbToClearColor(state.frame.pendingClearColorArgb);
    }

    if (state.frame.depthTarget != GL08_INVALID_HANDLE)
    {
        auto it = state.textures.find(state.frame.depthTarget);
        if (it != state.textures.end() && it->second.view != VK_NULL_HANDLE)
        {
            TextureResource& tex = it->second;
            if (colorCount == 0)
            {
                renderArea.offset = {0, 0};
                renderArea.extent = {tex.width, tex.height};
            }
            if (tex.currentLayout != VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL)
            {
                cmdImageBarrier2Locked(
                    state, cmd, tex.image, tex.aspect, 0, tex.mipLevels, 0, tex.arrayLayers,
                    tex.currentLayout, VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL,
                    VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, 0,
                    VK_PIPELINE_STAGE_2_EARLY_FRAGMENT_TESTS_BIT,
                    VK_ACCESS_2_DEPTH_STENCIL_ATTACHMENT_READ_BIT | VK_ACCESS_2_DEPTH_STENCIL_ATTACHMENT_WRITE_BIT);
                tex.currentLayout = VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL;
            }
            depthAttachment.sType = VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO;
            depthAttachment.imageView = tex.view;
            depthAttachment.imageLayout = VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL;
            depthAttachment.loadOp = (forceClear && state.frame.pendingClearDepth)
                ? VK_ATTACHMENT_LOAD_OP_CLEAR
                : VK_ATTACHMENT_LOAD_OP_LOAD;
            depthAttachment.storeOp = VK_ATTACHMENT_STORE_OP_STORE;
            depthAttachment.clearValue.depthStencil.depth = state.frame.pendingClearDepthVal;
            depthAttachment.clearValue.depthStencil.stencil = state.frame.pendingClearStencilVal;
            hasDepth = true;
            hasStencil = (tex.aspect & VK_IMAGE_ASPECT_STENCIL_BIT) != 0;
        }
    }

    if (colorCount == 0 && !hasDepth)
        return;

    VkRenderingInfo ri{};
    ri.sType = VK_STRUCTURE_TYPE_RENDERING_INFO;
    ri.renderArea = renderArea;
    ri.layerCount = 1;
    ri.colorAttachmentCount = colorCount;
    ri.pColorAttachments = colorCount > 0 ? colorAttachments.data() : nullptr;
    ri.pDepthAttachment = hasDepth ? &depthAttachment : nullptr;
    ri.pStencilAttachment = hasStencil ? &depthAttachment : nullptr;

    base.vkCmdBeginRendering(cmd, &ri);
    state.frame.renderingActive = true;
    if (forceClear)
    {
        state.frame.pendingClearColor = false;
        state.frame.pendingClearDepth = false;
        state.frame.pendingClearStencil = false;
    }
}

uint32_t resolveTextureBindlessIdxLocked(const Gl08DeviceState& state, Gl08TextureHandle h) noexcept
{
    if (h == GL08_INVALID_HANDLE)
        return kInvalidBindlessIndex;
    auto it = state.textures.find(h);
    if (it == state.textures.end())
        return kInvalidBindlessIndex;
    return it->second.bindlessSampled.index;
}

bool createDefaultSamplerLocked(Gl08DeviceState& state) noexcept
{
    if (!state.extraVk.vkCreateSampler)
        return false;

    VkSamplerCreateInfo sci{};
    sci.sType = VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO;
    sci.magFilter = VK_FILTER_LINEAR;
    sci.minFilter = VK_FILTER_LINEAR;
    sci.mipmapMode = VK_SAMPLER_MIPMAP_MODE_LINEAR;
    sci.addressModeU = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
    sci.addressModeV = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
    sci.addressModeW = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
    sci.maxLod = VK_LOD_CLAMP_NONE;

    if (state.extraVk.vkCreateSampler(state.deviceCtx.device(), &sci, nullptr, &state.defaultLinearSampler) != VK_SUCCESS)
        return false;

    if (state.bindless.isInitialized())
        state.defaultLinearSamplerBindless = state.bindless.registerSampler(state.defaultLinearSampler);
    return true;
}

bool createDefaultPipelineLayoutLocked(Gl08DeviceState& state) noexcept
{
    const auto& base = state.deviceCtx.dispatch();
    VkDevice dev = state.deviceCtx.device();
    if (dev == VK_NULL_HANDLE || !base.vkCreatePipelineLayout)
        return false;

    // Attach bindless set = 0 descriptor layout when available + Vulkan 1.3
    // guaranteed 128-byte push-constant range so bufferless shaders and PBR
    // uber shaders (swg_uber_pbr.frag) share a single default pipeline layout.
    VkDescriptorSetLayout setLayouts[1]{};
    uint32_t setLayoutCount = 0u;
    if (state.bindless.isInitialized() && state.bindless.layout() != VK_NULL_HANDLE)
    {
        setLayouts[0] = state.bindless.layout();
        setLayoutCount = 1u;
    }

    VkPushConstantRange pcRange{};
    pcRange.stageFlags = VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT;
    pcRange.offset = 0;
    pcRange.size = 128;

    VkPipelineLayoutCreateInfo plci{};
    plci.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO;
    plci.setLayoutCount = setLayoutCount;
    plci.pSetLayouts = (setLayoutCount > 0u) ? setLayouts : nullptr;
    plci.pushConstantRangeCount = 1;
    plci.pPushConstantRanges = &pcRange;

    if (base.vkCreatePipelineLayout(dev, &plci, nullptr, &state.defaultPipelineLayout) != VK_SUCCESS)
    {
        state.defaultPipelineLayout = VK_NULL_HANDLE;
        return false;
    }
    return true;
}

std::filesystem::path getCurrentModuleDirectory()
{
#if defined(_WIN32)
    static const uint8_t kModuleAnchor = 0;
    HMODULE hMod = nullptr;
    if (GetModuleHandleExW(
            GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
            reinterpret_cast<LPCWSTR>(&kModuleAnchor),
            &hMod) &&
        hMod != nullptr)
    {
        std::vector<wchar_t> buf(MAX_PATH);
        for (;;)
        {
            const DWORD len = GetModuleFileNameW(hMod, buf.data(), static_cast<DWORD>(buf.size()));
            if (len == 0u)
                break;
            if (len < buf.size())
                return std::filesystem::path(buf.data(), buf.data() + len).parent_path();
            if (buf.size() >= 32768u)
                break;
            buf.resize(buf.size() * 2u);
        }
    }
#endif
    return {};
}

bool uploadAndBindPbrTableLocked(
    Gl08DeviceState& state,
    std::span<const PbrMaterialGpuEntry> entries,
    std::string* outError)
{
    PbrSsboBuffer nextSsbo{};
    if (!VkPbrMaterials::uploadToSsbo(
            state.deviceCtx.dispatch(),
            state.deviceCtx.physicalDevice(),
            state.deviceCtx.device(),
            entries,
            nextSsbo,
            outError))
    {
        return false;
    }

    // Retire previous SSBO safely across frames in flight.
    if (state.pbrMaterialSsbo.isValid())
    {
        RetiredGpuObject retired{};
        retired.retireFrame = state.deviceCtx.frameNumber() + state.deviceCtx.framesInFlight();
        retired.buffer = state.pbrMaterialSsbo.buffer;
        retired.memory = state.pbrMaterialSsbo.memory;
        state.retiredObjects.push_back(retired);
        state.pbrMaterialSsbo = {};
    }
    state.pbrMaterialSsbo = nextSsbo;

    if (state.bindless.isInitialized())
    {
        if (state.pbrMaterialSsboBindless.isValid())
        {
            state.bindless.updateStorageBuffer(
                state.pbrMaterialSsboBindless,
                state.pbrMaterialSsbo.buffer,
                0,
                VK_WHOLE_SIZE);
        }
        else
        {
            state.pbrMaterialSsboBindless = state.bindless.registerStorageBuffer(
                state.pbrMaterialSsbo.buffer,
                0,
                VK_WHOLE_SIZE);
        }
        state.bindless.flushPendingUpdates();
    }
    return true;
}

void tryLoadDefaultPbrSidecarLocked(Gl08DeviceState& state)
{
    // Search order: env override -> next to DLL -> cwd-relative defaults
    std::vector<std::filesystem::path> candidates;
    if (const char* envPath = std::getenv("SWG_PBR_MATERIALS_PATH"))
    {
        if (envPath[0] != '\0')
            candidates.emplace_back(envPath);
    }

    const std::filesystem::path moduleDir = getCurrentModuleDirectory();
    if (!moduleDir.empty())
    {
        candidates.push_back(moduleDir / "pbr_materials.json");
        candidates.push_back(moduleDir / "shaders_nextgen" / "pbr_materials.json");
    }

    candidates.emplace_back("pbr_materials.json");
    candidates.emplace_back("shaders_nextgen/pbr_materials.json");
    candidates.emplace_back("remaster/w5/pbr_materials.json");

    std::string err;
    for (const auto& path : candidates)
    {
        std::error_code ec;
        if (!std::filesystem::is_regular_file(path, ec))
            continue;
        if (!state.pbrMaterials.loadFromFile(path, &err))
        {
            state.emitLog(1, "VkPbrMaterials load failed for '" + path.string() + "': " + err);
            continue;
        }
        std::vector<PbrMaterialGpuEntry> table;
        if (!state.pbrMaterials.buildGpuTable(table) ||
            !uploadAndBindPbrTableLocked(state, table, &err))
        {
            state.emitLog(1, "VkPbrMaterials SSBO upload failed for '" + path.string() + "': " + err);
            state.pbrMaterials.clear();
            continue;
        }
        state.pbrGpuTable = std::move(table);
        state.pbrMaterialSourcePath = path.string();
        state.emitLog(
            0,
            "VkPbrMaterials loaded " + std::to_string(state.pbrMaterialSsbo.entryCount) +
                " families (" + std::to_string(state.pbrMaterialSsbo.sizeBytes) +
                " B) from " + state.pbrMaterialSourcePath +
                " | ssboBindless=" + std::to_string(state.pbrMaterialSsboBindless.index));
        return;
    }

    state.emitLog(0, "VkPbrMaterials sidecar not found; continuing with push-constant PBR defaults");
}

bool bindAndPrepareGraphicsDrawLocked(Gl08DeviceState& state, Gl08PrimitiveTopology topo)
{
    if (!state.frame.inScene || state.frame.graphicsCmd == VK_NULL_HANDLE)
        return false;

    beginDynamicRenderingIfNeededLocked(state, false);
    if (!state.frame.renderingActive)
        return false;

    if (state.defaultPipelineLayout == VK_NULL_HANDLE ||
        !state.extraVk.vkCmdBindPipeline ||
        !state.extraVk.vkCmdSetViewport ||
        !state.extraVk.vkCmdSetScissor)
    {
        return false;
    }

    if (state.frame.boundVertexShader == GL08_INVALID_HANDLE)
        return false;

    auto vsIt = state.shaders.find(state.frame.boundVertexShader);
    if (vsIt == state.shaders.end() || vsIt->second.stage != GL08_STAGE_VERTEX)
        return false;

    GraphicsPsoDesc psoDesc{};
    psoDesc.layout = state.defaultPipelineLayout;
    psoDesc.debugName = vsIt->second.debugName;

    PsoShaderStageDesc vsStage{};
    vsStage.stage = VK_SHADER_STAGE_VERTEX_BIT;
    vsStage.entryPoint = vsIt->second.entryPoint.empty() ? "main" : vsIt->second.entryPoint;
    vsStage.spirvKey = vsIt->second.spirvKey;
    psoDesc.stages.push_back(std::move(vsStage));

    if (state.frame.boundPixelShader != GL08_INVALID_HANDLE)
    {
        auto fsIt = state.shaders.find(state.frame.boundPixelShader);
        if (fsIt == state.shaders.end() || fsIt->second.stage != GL08_STAGE_PIXEL)
            return false;

        PsoShaderStageDesc fsStage{};
        fsStage.stage = VK_SHADER_STAGE_FRAGMENT_BIT;
        fsStage.entryPoint = fsIt->second.entryPoint.empty() ? "main" : fsIt->second.entryPoint;
        fsStage.spirvKey = fsIt->second.spirvKey;
        psoDesc.stages.push_back(std::move(fsStage));
    }

    // Match active dynamic rendering attachment formats & sample count.
    const SwapchainState& sw = state.deviceCtx.swapchain();
    VkSampleCountFlagBits samples = VK_SAMPLE_COUNT_1_BIT;
    bool haveSamples = false;

    if (state.frame.colorTargetCount > 0)
    {
        for (uint32_t i = 0; i < state.frame.colorTargetCount; ++i)
        {
            auto it = state.textures.find(state.frame.colorTargets[i]);
            if (it == state.textures.end() || it->second.view == VK_NULL_HANDLE)
                continue;
            if (!haveSamples)
            {
                samples = it->second.samples;
                haveSamples = true;
            }
            psoDesc.colorAttachmentFormats.push_back(it->second.format);
        }
    }
    else if (sw.isValid() && state.frame.swapchainImageIndex < sw.imageViews.size())
    {
        psoDesc.colorAttachmentFormats.push_back(sw.format);
        haveSamples = true;
    }

    if (state.frame.depthTarget != GL08_INVALID_HANDLE)
    {
        auto it = state.textures.find(state.frame.depthTarget);
        if (it != state.textures.end() && it->second.view != VK_NULL_HANDLE)
        {
            if (!haveSamples)
                samples = it->second.samples;
            psoDesc.depthAttachmentFormat = it->second.format;
            if (it->second.aspect & VK_IMAGE_ASPECT_STENCIL_BIT)
                psoDesc.stencilAttachmentFormat = it->second.format;
        }
    }

    if (psoDesc.colorAttachmentFormats.empty() && psoDesc.depthAttachmentFormat == VK_FORMAT_UNDEFINED)
        return false;

    psoDesc.samples = samples;
    psoDesc.depthTestEnable = (psoDesc.depthAttachmentFormat != VK_FORMAT_UNDEFINED);
    psoDesc.depthWriteEnable = psoDesc.depthTestEnable;
    psoDesc.stencilTestEnable = false;

    psoDesc.topology = toVkTopology(topo);
    psoDesc.polygonMode = toVkPolygonMode(state.frame.fillMode);
    psoDesc.cullMode = toVkCullMode(state.frame.cullMode);
    psoDesc.frontFace = VK_FRONT_FACE_COUNTER_CLOCKWISE;

    psoDesc.colorBlendAttachments.reserve(psoDesc.colorAttachmentFormats.size());
    for (size_t i = 0; i < psoDesc.colorAttachmentFormats.size(); ++i)
    {
        VkPipelineColorBlendAttachmentState blend{};
        blend.blendEnable = VK_FALSE;
        blend.colorWriteMask =
            VK_COLOR_COMPONENT_R_BIT | VK_COLOR_COMPONENT_G_BIT |
            VK_COLOR_COMPONENT_B_BIT | VK_COLOR_COMPONENT_A_BIT;
        psoDesc.colorBlendAttachments.push_back(blend);
    }

    // Optional vertex input layout from bound vertex declaration & streams.
    // Leaving boundVertexDecl invalid supports vertex-ID shaders with no VBO.
    std::array<bool, GL08_MAX_VERTEX_STREAMS> streamUsed{};
    if (state.frame.boundVertexDecl != GL08_INVALID_HANDLE)
    {
        auto declIt = state.vertexDecls.find(state.frame.boundVertexDecl);
        if (declIt == state.vertexDecls.end())
            return false;

        const auto& elems = declIt->second.elements;
        psoDesc.vertexAttributes.reserve(elems.size());
        for (size_t i = 0; i < elems.size(); ++i)
        {
            const Gl08VertexElement& el = elems[i];
            if (el.stream >= GL08_MAX_VERTEX_STREAMS)
                return false;
            const VkFormat vkFmt = toVkVertexFormat(el.format);
            if (vkFmt == VK_FORMAT_UNDEFINED)
                return false;

            VkVertexInputAttributeDescription attr{};
            attr.location = static_cast<uint32_t>(i);
            attr.binding = el.stream;
            attr.format = vkFmt;
            attr.offset = el.offset_bytes;
            psoDesc.vertexAttributes.push_back(attr);
            streamUsed[el.stream] = true;
        }

        for (uint32_t s = 0; s < GL08_MAX_VERTEX_STREAMS; ++s)
        {
            if (!streamUsed[s])
                continue;
            if (s >= state.frame.boundVertexStreamCount ||
                state.frame.boundVertexStreams[s].buffer == GL08_INVALID_HANDLE)
            {
                return false;
            }
            if (state.buffers.find(state.frame.boundVertexStreams[s].buffer) == state.buffers.end())
                return false;

            VkVertexInputBindingDescription binding{};
            binding.binding = s;
            binding.stride = state.frame.boundVertexStreams[s].stride_bytes;
            binding.inputRate = VK_VERTEX_INPUT_RATE_VERTEX;
            psoDesc.vertexBindings.push_back(binding);
        }
    }

    VkPipeline pipeline = state.psoCache.getGraphicsPipeline(psoDesc);
    if (pipeline == VK_NULL_HANDLE)
        return false;

    VkCommandBuffer cmd = state.frame.graphicsCmd;
    if (pipeline != state.frame.lastBoundGraphicsPipeline)
    {
        state.extraVk.vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_GRAPHICS, pipeline);
        state.frame.lastBoundGraphicsPipeline = pipeline;
    }

    if (state.bindless.isInitialized() &&
        state.bindless.descriptorSet() != VK_NULL_HANDLE &&
        state.extraVk.vkCmdBindDescriptorSets)
    {
        const VkDescriptorSet bindlessSet = state.bindless.descriptorSet();
        state.extraVk.vkCmdBindDescriptorSets(
            cmd,
            VK_PIPELINE_BIND_POINT_GRAPHICS,
            state.defaultPipelineLayout,
            0u,
            1u,
            &bindlessSet,
            0u,
            nullptr);
    }

    // Ensure referenced vertex buffers are bound on the active command buffer
    // (covers streams bound before api_begin_scene()).
    if (!psoDesc.vertexBindings.empty() && state.extraVk.vkCmdBindVertexBuffers)
    {
        for (const auto& binding : psoDesc.vertexBindings)
        {
            const Gl08VertexStreamBinding& stream = state.frame.boundVertexStreams[binding.binding];
            auto bufIt = state.buffers.find(stream.buffer);
            if (bufIt == state.buffers.end() || bufIt->second.buffer == VK_NULL_HANDLE)
                return false;
            const VkDeviceSize offset = stream.byte_offset;
            state.extraVk.vkCmdBindVertexBuffers(cmd, binding.binding, 1, &bufIt->second.buffer, &offset);
        }
    }

    state.extraVk.vkCmdSetViewport(cmd, 0, 1, &state.frame.viewport);
    const VkRect2D sc = computeActiveScissorRect(state.frame);
    state.extraVk.vkCmdSetScissor(cmd, 0, 1, &sc);
    return true;
}

bool bindActiveIndexBufferLocked(Gl08DeviceState& state) noexcept
{
    if (state.frame.boundIndexBuffer == GL08_INVALID_HANDLE || !state.extraVk.vkCmdBindIndexBuffer)
        return false;
    auto it = state.buffers.find(state.frame.boundIndexBuffer);
    if (it == state.buffers.end() || it->second.buffer == VK_NULL_HANDLE)
        return false;
    const VkIndexType idxType = (state.frame.boundIndexFormat == GL08_INDEX_U32)
        ? VK_INDEX_TYPE_UINT32
        : VK_INDEX_TYPE_UINT16;
    state.extraVk.vkCmdBindIndexBuffer(state.frame.graphicsCmd, it->second.buffer, state.frame.boundIndexOffset, idxType);
    return true;
}

void harvestTimestampsLocked(Gl08DeviceState& state, uint32_t completedFrameIndex)
{
    const auto& ts = state.deviceCtx.timestamps();
    std::vector<uint64_t> ticks;
    if (!ts.readFrameRaw(state.deviceCtx.dispatch(), state.deviceCtx.device(), completedFrameIndex, ticks))
        return;
    if (ticks.size() < 2)
        return;

    state.lastGpuTimestamps.clear();
    const uint32_t pairs = static_cast<uint32_t>(ticks.size() / 2);
    state.lastGpuTimestamps.reserve(pairs);
    for (uint32_t i = 0; i < pairs; ++i)
    {
        const uint64_t t0 = ticks[i * 2];
        const uint64_t t1 = ticks[i * 2 + 1];
        if (t1 < t0)
            continue;
        Gl08GpuTimestampEntry entry{};
        std::snprintf(entry.name, sizeof(entry.name), "FrameScope_%u", i);
        entry.phase = GL08_PHASE_PRE_FRAME;
        entry.start_ticks = t0;
        entry.end_ticks = t1;
        entry.duration_ms = ts.ticksToMilliseconds(t0, t1);
        state.lastGpuTimestamps.push_back(entry);
    }

    if (!state.lastGpuTimestamps.empty())
    {
        state.reflex.gpuRenderTimeUs = static_cast<uint64_t>(state.lastGpuTimestamps.front().duration_ms * 1000.0);
    }
}

// ---------------------------------------------------------------------------
// 1. Lifecycle & Device/Swapchain
// ---------------------------------------------------------------------------

Gl08Result GL08_CALL api_verify(void)
{
    try
    {
        // Lightweight probe: check that Vulkan loader can be opened dynamically.
        VkDeviceConfig cfg{};
        cfg.requireSwapchain = false;
        cfg.enableValidation = false;
        cfg.enableRayTracingIfAvailable = false;
        cfg.enableOpacityMicromapIfAvailable = false;
        cfg.enableVrsIfAvailable = false;

        VkDeviceContext probe;
        if (!probe.initialize(cfg))
        {
            setLastError("Vulkan 1.3 device verification failed (loader/driver unavailable)");
            return GL08_ERR_INIT_FAILED;
        }
        probe.shutdown();
        setLastError("");
        return GL08_OK;
    }
    catch (...)
    {
        setLastError("Exception caught during gl08 verify()");
        return GL08_ERR_INTERNAL;
    }
}

Gl08Result GL08_CALL api_install(const Gl08InstallDesc* desc, Gl08DeviceHandle* out_device)
{
    if (!out_device)
    {
        setLastError("install(): out_device is null");
        return GL08_ERR_INVALID_ARG;
    }
    *out_device = GL08_INVALID_HANDLE;

    if (!checkInputStruct(desc, "Gl08InstallDesc"))
        return GL08_ERR_INVALID_ARG;

    if (desc->abi_version != 0u && desc->abi_version != GL08_ABI_VERSION)
    {
        setLastError("install(): Gl08InstallDesc.abi_version mismatch");
        return GL08_ERR_ABI_VERSION_MISMATCH;
    }

    try
    {
        auto state = std::make_unique<Gl08DeviceState>();
        state->installDesc = *desc;
        state->onLog = desc->on_log;
        state->logUserData = desc->on_log_user_data;
        state->windowed = (desc->windowed != GL08_FALSE);

        state->features.rayTracingRequested = (desc->enable_ray_tracing != GL08_FALSE);
        state->features.opacityMicromapRequested = (desc->enable_opacity_micromap != GL08_FALSE);
        state->features.nrdRequested = (desc->enable_nrd != GL08_FALSE);
        state->features.reflexRequested = (desc->enable_reflex != GL08_FALSE);

        VkDeviceConfig cfg{};
        cfg.enableValidation = (desc->enable_validation != GL08_FALSE);
        cfg.enableRayTracingIfAvailable = state->features.rayTracingRequested;
        cfg.enableOpacityMicromapIfAvailable = state->features.opacityMicromapRequested;
        cfg.enableVrsIfAvailable = true;
        cfg.framesInFlight = kMaxFramesInFlight;
        cfg.timestampQueriesPerFrame = 256;
        cfg.swapchain.width = desc->width > 0 ? static_cast<uint32_t>(desc->width) : 1280u;
        cfg.swapchain.height = desc->height > 0 ? static_cast<uint32_t>(desc->height) : 720u;
        cfg.swapchain.vsync = (desc->enable_vsync != GL08_FALSE);
        cfg.swapchain.preferHdr10 = (desc->enable_hdr_swapchain != GL08_FALSE);

        Gl08DeviceState* rawState = state.get();
        cfg.logger = [rawState](LogSeverity sev, std::string_view msg) {
            int32_t level = 0;
            if (sev == LogSeverity::Warn)
                level = 1;
            else if (sev == LogSeverity::Error)
                level = 2;
            rawState->emitLog(level, msg);
        };

#if defined(_WIN32)
        if (desc->native_hwnd != 0u)
        {
            cfg.requireSwapchain = true;
            const uint64_t hwndVal = desc->native_hwnd;
            const uint64_t hinstVal = desc->native_hinstance;
            cfg.createSurface = [hwndVal, hinstVal](const VulkanDispatch& d, VkInstance inst) -> VkSurfaceKHR {
                if (!d.vkCreateWin32SurfaceKHR)
                    return VK_NULL_HANDLE;
                VkWin32SurfaceCreateInfoKHR ci{};
                ci.sType = VK_STRUCTURE_TYPE_WIN32_SURFACE_CREATE_INFO_KHR;
                ci.hwnd = reinterpret_cast<HWND>(static_cast<uintptr_t>(hwndVal));
                ci.hinstance = hinstVal != 0u
                    ? reinterpret_cast<HINSTANCE>(static_cast<uintptr_t>(hinstVal))
                    : GetModuleHandleA(nullptr);
                VkSurfaceKHR surface = VK_NULL_HANDLE;
                if (d.vkCreateWin32SurfaceKHR(inst, &ci, nullptr, &surface) != VK_SUCCESS)
                    return VK_NULL_HANDLE;
                return surface;
            };
        }
        else
        {
            cfg.requireSwapchain = false;
        }
#else
        cfg.requireSwapchain = false;
#endif

        if (!state->deviceCtx.initialize(cfg))
        {
            setLastError("install(): VkDeviceContext::initialize failed");
            return GL08_ERR_INIT_FAILED;
        }

        state->extraVk.load(state->deviceCtx.dispatch(), state->deviceCtx.device());
        if (!features::loadFeatureVkDispatch(state->deviceCtx.device(), state->deviceCtx.dispatch().vkGetDeviceProcAddr))
            state->emitLog(1, "features::loadFeatureVkDispatch reported missing optional Vulkan 1.3 entry points");
        populateCapabilitiesLocked(*state);

        // Toggle active runtime features safely based on actually probed device capabilities
        const FeatureCapabilities& fc = state->deviceCtx.capabilities();
        state->features.rayTracingActive =
            state->features.rayTracingRequested && fc.accelerationStructureEnabled && fc.rayQueryEnabled;
        state->features.opacityMicromapActive =
            state->features.opacityMicromapRequested && fc.opacityMicromapEnabled;
        state->features.nrdActive =
            state->features.nrdRequested && (state->cachedCaps.supports_ray_query != GL08_FALSE);
        state->features.reflexActive =
            state->features.reflexRequested && (state->cachedCaps.supports_reflex != GL08_FALSE);

        // Initialize bindless descriptor manager (graceful degradation if unsupported)
        if (state->cachedCaps.supports_bindless_descriptors != GL08_FALSE)
        {
            BindlessConfig bcfg{};
            bcfg.maxSampledImages = std::min(65536u, std::max(1024u, fc.maxUpdateAfterBindSampledImages));
            bcfg.maxStorageImages = std::min(8192u, std::max(256u, fc.maxUpdateAfterBindStorageImages));
            bcfg.maxSamplers = std::min(2048u, std::max(64u, fc.maxUpdateAfterBindSamplers));
            bcfg.maxStorageBuffers = std::min(16384u, std::max(256u, fc.maxUpdateAfterBindStorageBuffers));
            if (!state->bindless.initialize(state->deviceCtx, bcfg))
                state->emitLog(1, "Bindless descriptor pool init failed; continuing without bindless table");
        }

        // Initialize persistent PSO & SPIR-V module cache
        PsoCacheConfig pcfg{};
        pcfg.asyncWorkerThreads = 1;
        pcfg.loadFromDiskOnInit = true;
        pcfg.saveToDiskOnShutdown = true;
        pcfg.enableSpirvDiskCache = true;
        if (!state->psoCache.initialize(state->deviceCtx, pcfg))
            state->emitLog(1, "PSO cache init failed; continuing with uncached fallback");

        createDefaultSamplerLocked(*state);
        if (!createDefaultPipelineLayoutLocked(*state))
            state->emitLog(1, "Default graphics VkPipelineLayout creation failed; draw calls will be skipped");

        tryLoadDefaultPbrSidecarLocked(*state);

        // Initialize Wave 4 RT frame driver (graceful fallback if disabled, no RT exts, or missing SPVs)
        {
            std::vector<std::string_view> enabledRtExts;
            if (fc.accelerationStructureEnabled)
            {
                enabledRtExts.emplace_back(VK_KHR_ACCELERATION_STRUCTURE_EXTENSION_NAME);
                enabledRtExts.emplace_back(VK_KHR_DEFERRED_HOST_OPERATIONS_EXTENSION_NAME);
            }
            if (fc.rayQueryEnabled)
                enabledRtExts.emplace_back(VK_KHR_RAY_QUERY_EXTENSION_NAME);
            if (fc.opacityMicromapEnabled)
                enabledRtExts.emplace_back(VK_EXT_OPACITY_MICROMAP_EXTENSION_NAME);

            VkRtFrameDriverInitInfo rtInfo{};
            rtInfo.instance = state->deviceCtx.instance();
            rtInfo.physicalDevice = state->deviceCtx.physicalDevice();
            rtInfo.device = state->deviceCtx.device();
            rtInfo.getInstanceProcAddr = state->deviceCtx.dispatch().vkGetInstanceProcAddr;
            rtInfo.getDeviceProcAddr = state->deviceCtx.dispatch().vkGetDeviceProcAddr;
            rtInfo.enabledDeviceExtensions = enabledRtExts;
            rtInfo.config.enabled = state->features.rayTracingActive;
            rtInfo.config.enableOpacityMicromap = state->features.opacityMicromapActive;
            rtInfo.config.framesInFlight = state->deviceCtx.framesInFlight();
            rtInfo.config.initialWidth = cfg.swapchain.width;
            rtInfo.config.initialHeight = cfg.swapchain.height;
            rtInfo.config.logFn = [rawState](int sev, std::string_view msg) {
                rawState->emitLog(sev, msg);
            };
            if (!state->rtDriver.init(rtInfo))
            {
                state->emitLog(
                    0,
                    std::string("VkRtFrameDriver fallback active: ") +
                        std::string(rtDriverStatusName(state->rtDriver.status())));
            }
        }

        // Initialize Wave 4 modern features frame driver (graceful degradation if SPVs/ops absent)
        {
            FeaturesFrameDriverConfig fcfg{};
            fcfg.toggles.enableClusteredLighting = state->features.clusteredLightingEnabled;
            fcfg.toggles.enableGpuParticles = state->features.particlesEnabled;
            fcfg.toggles.enableFroxelFog = state->features.atmosphereEnabled;
            fcfg.toggles.enableVolumetricClouds = state->features.atmosphereEnabled;
            fcfg.toggles.enableFftOcean = state->features.atmosphereEnabled;
            fcfg.strictShaderLoading = false;
            fcfg.pipelineCache = state->psoCache.pipelineCache();
            fcfg.dispatch = &features::activeFeatureVkDispatch();

            const features::FeatureResult fRes = state->featuresDriver.init(
                state->deviceCtx.device(),
                state->deviceCtx.dispatch().vkGetDeviceProcAddr,
                fcfg);
            if (!fRes.ok())
            {
                state->emitLog(
                    1,
                    std::string("VkFeaturesFrameDriver init warning: ") +
                        ((fRes.message && fRes.message[0] != '\0') ? fRes.message : "unknown"));
            }
        }

        // Initialize viewport/scissor defaults
        state->frame.viewport = {
            0.0f, 0.0f,
            static_cast<float>(cfg.swapchain.width),
            static_cast<float>(cfg.swapchain.height),
            0.0f, 1.0f
        };
        state->frame.scissorRect = {
            0, 0,
            static_cast<int32_t>(cfg.swapchain.width),
            static_cast<int32_t>(cfg.swapchain.height)
        };

        std::ostringstream oss;
        oss << "gl08_core initialized: " << state->cachedCaps.adapter_name
            << " | winevulkan=" << (fc.wineVulkanDetected ? "yes" : "no")
            << " | dynRender=" << (fc.dynamicRendering ? 1 : 0)
            << " sync2=" << (fc.synchronization2 ? 1 : 0)
            << " descIdx=" << (fc.descriptorIndexing ? 1 : 0)
            << " bda=" << (fc.bufferDeviceAddress ? 1 : 0)
            << " as=" << (fc.accelerationStructureEnabled ? 1 : 0)
            << " rq=" << (fc.rayQueryEnabled ? 1 : 0)
            << " omm=" << (fc.opacityMicromapEnabled ? 1 : 0)
            << " fsr=" << (fc.fragmentShadingRateEnabled ? 1 : 0)
            << " rtDrv=" << rtDriverStatusName(state->rtDriver.status())
            << " featDrv=" << (state->featuresDriver.isInitialized() ? 1 : 0)
            << " featSpv=" << state->featuresDriver.loadedShaderCount() << "/" << kFeatureShaderSlotCount
            << " featPso=" << state->featuresDriver.readyPipelineCount();
        state->emitLog(0, oss.str());

        Gl08DeviceHandle handle = GL08_INVALID_HANDLE;
        {
            std::lock_guard<std::mutex> lock(g_registryMutex);
            handle = g_nextDeviceHandle++;
            g_devices.emplace(handle, std::move(state));
        }

        *out_device = handle;
        setLastError("");
        return GL08_OK;
    }
    catch (const std::bad_alloc&)
    {
        setLastError("install(): out of memory");
        return GL08_ERR_OUT_OF_MEMORY;
    }
    catch (...)
    {
        setLastError("install(): unexpected internal exception");
        return GL08_ERR_INTERNAL;
    }
}

void GL08_CALL api_remove(Gl08DeviceHandle device)
{
    std::unique_ptr<Gl08DeviceState> owned;
    bool noneLeft = false;
    {
        std::lock_guard<std::mutex> lock(g_registryMutex);
        auto it = g_devices.find(device);
        if (it == g_devices.end())
            return;
        owned = std::move(it->second);
        g_devices.erase(it);
        noneLeft = g_devices.empty();
    }
    if (owned)
        owned->shutdown();
    if (noneLeft)
        features::setFeatureVkDispatch({});
}

Gl08Result GL08_CALL api_get_caps(Gl08DeviceHandle device, Gl08DeviceCaps* out_caps)
{
    if (!out_caps)
    {
        setLastError("get_caps(): out_caps is null");
        return GL08_ERR_INVALID_ARG;
    }
    if (out_caps->struct_size != 0u && out_caps->struct_size < sizeof(Gl08DeviceCaps))
    {
        setLastError("get_caps(): out_caps->struct_size too small");
        return GL08_ERR_INVALID_ARG;
    }
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    *out_caps = state->cachedCaps;
    out_caps->struct_size = static_cast<uint32_t>(sizeof(Gl08DeviceCaps));
    return GL08_OK;
}

void GL08_CALL api_display_mode_changed(Gl08DeviceHandle device)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->deviceReset.store(true, std::memory_order_release);
}

void GL08_CALL api_flush_resources(Gl08DeviceHandle device, Gl08Bool full_reset)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->deviceCtx.waitIdle();
    const uint64_t frameNum = state->deviceCtx.frameNumber();
    state->flushRetiredUpTo(UINT64_MAX, true);
    if (state->bindless.isInitialized())
    {
        state->bindless.collectRetiredSlots(frameNum);
        state->bindless.flushPendingUpdates();
    }
    if (full_reset != GL08_FALSE)
    {
        state->psoCache.waitForAllPrecache();
        state->psoCache.savePipelineCacheToDisk();
    }
}

Gl08Bool GL08_CALL api_was_device_reset(Gl08DeviceHandle device)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_FALSE;
    return state->deviceReset.exchange(false, std::memory_order_acq_rel) ? GL08_TRUE : GL08_FALSE;
}

void GL08_CALL api_register_device_callbacks(
    Gl08DeviceHandle device,
    Gl08SimpleCallbackFn on_lost,
    Gl08SimpleCallbackFn on_restored,
    void* user_data)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->onLost = on_lost;
    state->onRestored = on_restored;
    state->deviceCbUserData = user_data;
}

Gl08Result GL08_CALL api_resize(Gl08DeviceHandle device, int32_t width, int32_t height)
{
    if (width <= 0 || height <= 0)
    {
        setLastError("resize(): width and height must be positive");
        return GL08_ERR_INVALID_ARG;
    }
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    state->deviceCtx.waitIdle();

    if (state->deviceCtx.surface() != VK_NULL_HANDLE)
    {
        SwapchainConfig sc{};
        sc.width = static_cast<uint32_t>(width);
        sc.height = static_cast<uint32_t>(height);
        sc.vsync = (state->installDesc.enable_vsync != GL08_FALSE);
        sc.preferHdr10 = (state->installDesc.enable_hdr_swapchain != GL08_FALSE);
        if (!state->deviceCtx.createOrRecreateSwapchain(sc))
        {
            setLastError("resize(): swapchain recreation failed");
            return GL08_ERR_INTERNAL;
        }
    }

    state->installDesc.width = width;
    state->installDesc.height = height;
    state->frame.viewport.width = static_cast<float>(width);
    state->frame.viewport.height = static_cast<float>(height);
    state->frame.scissorRect = {0, 0, width, height};
    if (state->rtDriver.isActive())
    {
        if (!state->rtDriver.resize(static_cast<uint32_t>(width), static_cast<uint32_t>(height)))
            state->emitLog(1, "VkRtFrameDriver::resize failed; continuing with previous RT target extent");
    }
    state->deviceReset.store(true, std::memory_order_release);
    if (state->onRestored)
        state->onRestored(state->deviceCbUserData);
    return GL08_OK;
}

Gl08Result GL08_CALL api_set_windowed_mode(Gl08DeviceHandle device, Gl08Bool windowed)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    state->windowed = (windowed != GL08_FALSE);
    state->installDesc.windowed = windowed;
    if (state->installDesc.on_windowed_changed)
        state->installDesc.on_windowed_changed(windowed, state->installDesc.on_windowed_user_data);
    return GL08_OK;
}

void GL08_CALL api_set_gamma(Gl08DeviceHandle device, float brightness, float contrast, float gamma)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->brightness = brightness;
    state->contrast = contrast;
    state->gamma = std::max(0.1f, gamma);
}

void GL08_CALL api_update_frame(Gl08DeviceHandle device, float elapsed_seconds)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.elapsedSeconds = elapsed_seconds;
}

Gl08Result GL08_CALL api_begin_scene(Gl08DeviceHandle device)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    if (state->frame.inScene)
        return GL08_OK;

    const FrameBeginResult fbr = state->deviceCtx.beginFrame();
    if (fbr.swapchainOutOfDate)
    {
        state->deviceReset.store(true, std::memory_order_release);
        if (state->onLost)
            state->onLost(state->deviceCbUserData);
        setLastError("begin_scene(): swapchain out of date");
        return GL08_ERR_DEVICE_LOST;
    }
    if (!fbr.ok)
    {
        setLastError("begin_scene(): VkDeviceContext::beginFrame failed");
        return GL08_ERR_INTERNAL;
    }

    const uint64_t frameNum = state->deviceCtx.frameNumber();
    const uint64_t fif = state->deviceCtx.framesInFlight();
    if (frameNum >= fif)
    {
        const uint64_t completed = frameNum - fif;
        state->flushRetiredUpTo(completed, false);
        if (state->bindless.isInitialized())
            state->bindless.collectRetiredSlots(completed);
    }
    if (state->bindless.isInitialized())
        state->bindless.flushPendingUpdates();

    harvestTimestampsLocked(*state, fbr.frameIndex);

    state->frame.inScene = true;
    state->frame.renderingActive = false;
    state->frame.swapchainTransitionedToColor = false;
    state->frame.lastBoundGraphicsPipeline = VK_NULL_HANDLE;
    state->frame.frameIndex = fbr.frameIndex;
    state->frame.swapchainImageIndex = fbr.swapchainImageIndex;
    state->frame.graphicsCmd = fbr.graphicsCmd;
    state->frame.computeCmd = fbr.computeCmd;
    state->frame.transferCmd = fbr.transferCmd;

    state->frame.frameBeginTsSlot = state->deviceCtx.timestamps().allocateSlot(fbr.frameIndex);
    if (state->frame.frameBeginTsSlot != UINT32_MAX)
    {
        state->deviceCtx.timestamps().writeTimestamp(
            state->deviceCtx.dispatch(),
            fbr.graphicsCmd,
            VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT,
            fbr.frameIndex,
            state->frame.frameBeginTsSlot);
    }

    return GL08_OK;
}

Gl08Result GL08_CALL api_end_scene(Gl08DeviceHandle device)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->frame.inScene)
        return GL08_OK;

    endDynamicRenderingIfActiveLocked(*state);

    const SwapchainState& sw = state->deviceCtx.swapchain();
    if (sw.isValid() && state->frame.swapchainImageIndex < sw.images.size())
    {
        VkImage img = sw.images[state->frame.swapchainImageIndex];
        const VkImageLayout oldLayout = state->frame.swapchainTransitionedToColor
            ? VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
            : VK_IMAGE_LAYOUT_UNDEFINED;
        cmdImageBarrier2Locked(
            *state, state->frame.graphicsCmd, img, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1,
            oldLayout, VK_IMAGE_LAYOUT_PRESENT_SRC_KHR,
            VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
            VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT,
            VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, 0);
    }

    state->frame.frameEndTsSlot = state->deviceCtx.timestamps().allocateSlot(state->frame.frameIndex);
    if (state->frame.frameEndTsSlot != UINT32_MAX)
    {
        state->deviceCtx.timestamps().writeTimestamp(
            state->deviceCtx.dispatch(),
            state->frame.graphicsCmd,
            VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT,
            state->frame.frameIndex,
            state->frame.frameEndTsSlot);
    }

    const VkResult res = state->deviceCtx.submitGraphics(state->frame.frameIndex, state->frame.swapchainImageIndex);
    state->frame.inScene = false;
    state->frame.lastBoundGraphicsPipeline = VK_NULL_HANDLE;
    state->frame.graphicsCmd = VK_NULL_HANDLE;
    state->frame.computeCmd = VK_NULL_HANDLE;
    state->frame.transferCmd = VK_NULL_HANDLE;

    if (res == VK_ERROR_DEVICE_LOST)
    {
        state->deviceReset.store(true, std::memory_order_release);
        if (state->onLost)
            state->onLost(state->deviceCbUserData);
        setLastError("end_scene(): VK_ERROR_DEVICE_LOST");
        return GL08_ERR_DEVICE_LOST;
    }
    if (res != VK_SUCCESS)
    {
        setLastError("end_scene(): vkQueueSubmit2 failed");
        return GL08_ERR_INTERNAL;
    }
    return GL08_OK;
}

Gl08Result GL08_CALL api_present(Gl08DeviceHandle device)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    const VkResult res = state->deviceCtx.presentFrame(state->frame.frameIndex, state->frame.swapchainImageIndex);
    if (res == VK_ERROR_OUT_OF_DATE_KHR || res == VK_SUBOPTIMAL_KHR)
    {
        if (res == VK_ERROR_OUT_OF_DATE_KHR)
            state->deviceReset.store(true, std::memory_order_release);
        return GL08_OK;
    }
    if (res == VK_ERROR_DEVICE_LOST)
    {
        state->deviceReset.store(true, std::memory_order_release);
        if (state->onLost)
            state->onLost(state->deviceCbUserData);
        setLastError("present(): VK_ERROR_DEVICE_LOST");
        return GL08_ERR_DEVICE_LOST;
    }
    if (res != VK_SUCCESS)
    {
        setLastError("present(): vkQueuePresentKHR failed");
        return GL08_ERR_INTERNAL;
    }
    return GL08_OK;
}

Gl08Result GL08_CALL api_present_to_window(Gl08DeviceHandle device, uint64_t hwnd, int32_t width, int32_t height)
{
    if (hwnd == 0u || width <= 0 || height <= 0)
    {
        setLastError("present_to_window(): invalid hwnd/dimensions");
        return GL08_ERR_INVALID_ARG;
    }
    // Single-swapchain core presents to the primary window; secondary HWND swapchains require ABI v2.
    return api_present(device);
}

Gl08Result GL08_CALL api_lock_back_buffer(Gl08DeviceHandle device, Gl08PixelRect* out_rect, const Gl08Rect* sub_rect)
{
    if (!out_rect)
    {
        setLastError("lock_back_buffer(): out_rect is null");
        return GL08_ERR_INVALID_ARG;
    }
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    const SwapchainState& sw = state->deviceCtx.swapchain();
    if (!sw.isValid() || state->frame.swapchainImageIndex >= sw.images.size())
    {
        setLastError("lock_back_buffer(): no active swapchain");
        return GL08_ERR_UNSUPPORTED;
    }
    if (state->frame.backbufferLocked)
    {
        setLastError("lock_back_buffer(): backbuffer already locked");
        return GL08_ERR_INVALID_ARG;
    }

    const int32_t rx = sub_rect ? std::max(0, sub_rect->x) : 0;
    const int32_t ry = sub_rect ? std::max(0, sub_rect->y) : 0;
    const uint32_t rw = sub_rect && sub_rect->width > 0 ? static_cast<uint32_t>(sub_rect->width) : sw.extent.width;
    const uint32_t rh = sub_rect && sub_rect->height > 0 ? static_cast<uint32_t>(sub_rect->height) : sw.extent.height;
    const VkDeviceSize bytes = static_cast<VkDeviceSize>(rw) * static_cast<VkDeviceSize>(rh) * 4u;

    if (state->frame.backbufferReadback.buffer == VK_NULL_HANDLE || state->frame.backbufferReadback.size < bytes)
    {
        if (state->frame.backbufferReadback.buffer != VK_NULL_HANDLE)
        {
            if (state->frame.backbufferReadback.mappedPtr && state->extraVk.vkUnmapMemory)
                state->extraVk.vkUnmapMemory(state->deviceCtx.device(), state->frame.backbufferReadback.memory);
            state->extraVk.vkDestroyBuffer(state->deviceCtx.device(), state->frame.backbufferReadback.buffer, nullptr);
            state->extraVk.vkFreeMemory(state->deviceCtx.device(), state->frame.backbufferReadback.memory, nullptr);
            state->frame.backbufferReadback = {};
        }

        const VkResult ares = allocateBufferRawLocked(
            *state, bytes,
            VK_BUFFER_USAGE_TRANSFER_DST_BIT,
            VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
            false,
            state->frame.backbufferReadback.buffer,
            state->frame.backbufferReadback.memory,
            state->frame.backbufferReadback.deviceAddress);
        if (ares != VK_SUCCESS)
        {
            setLastError("lock_back_buffer(): readback buffer allocation failed");
            return GL08_ERR_OUT_OF_MEMORY;
        }
        state->frame.backbufferReadback.size = bytes;
    }

    VkImage srcImg = sw.images[state->frame.swapchainImageIndex];
    const bool copyOk = submitImmediateCommandsLocked(*state, [&](VkCommandBuffer cmd) {
        cmdImageBarrier2Locked(
            *state, cmd, srcImg, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1,
            VK_IMAGE_LAYOUT_PRESENT_SRC_KHR, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
            VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, 0,
            VK_PIPELINE_STAGE_2_TRANSFER_BIT, VK_ACCESS_2_TRANSFER_READ_BIT);

        if (state->extraVk.vkCmdCopyImageToBuffer)
        {
            VkBufferImageCopy region{};
            region.imageSubresource.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
            region.imageSubresource.layerCount = 1;
            region.imageOffset = {rx, ry, 0};
            region.imageExtent = {rw, rh, 1};
            state->extraVk.vkCmdCopyImageToBuffer(
                cmd, srcImg, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                state->frame.backbufferReadback.buffer, 1, &region);
        }

        cmdImageBarrier2Locked(
            *state, cmd, srcImg, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1,
            VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, VK_IMAGE_LAYOUT_PRESENT_SRC_KHR,
            VK_PIPELINE_STAGE_2_TRANSFER_BIT, VK_ACCESS_2_TRANSFER_READ_BIT,
            VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, 0);
    });
    if (!copyOk)
    {
        setLastError("lock_back_buffer(): GPU readback copy failed");
        return GL08_ERR_INTERNAL;
    }

    void* ptr = nullptr;
    if (!state->extraVk.vkMapMemory ||
        state->extraVk.vkMapMemory(state->deviceCtx.device(), state->frame.backbufferReadback.memory, 0, bytes, 0, &ptr) != VK_SUCCESS)
    {
        setLastError("lock_back_buffer(): vkMapMemory failed");
        return GL08_ERR_INTERNAL;
    }
    state->frame.backbufferReadback.mappedPtr = ptr;
    state->frame.backbufferLocked = true;

    out_rect->pixels = ptr;
    out_rect->pitch_bytes = static_cast<int32_t>(rw * 4u);
    out_rect->width = static_cast<int32_t>(rw);
    out_rect->height = static_cast<int32_t>(rh);
    out_rect->format = static_cast<uint32_t>(GL08_FMT_ARGB_8888);
    return GL08_OK;
}

Gl08Result GL08_CALL api_unlock_back_buffer(Gl08DeviceHandle device)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->frame.backbufferLocked)
        return GL08_OK;
    if (state->frame.backbufferReadback.mappedPtr && state->extraVk.vkUnmapMemory)
    {
        state->extraVk.vkUnmapMemory(state->deviceCtx.device(), state->frame.backbufferReadback.memory);
        state->frame.backbufferReadback.mappedPtr = nullptr;
    }
    state->frame.backbufferLocked = false;
    return GL08_OK;
}

Gl08Result GL08_CALL api_screenshot(Gl08DeviceHandle device, Gl08ScreenshotFormat /*fmt*/, int32_t /*quality*/, const char* path)
{
    if (!path || path[0] == '\0')
    {
        setLastError("screenshot(): path is null or empty");
        return GL08_ERR_INVALID_ARG;
    }
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    setLastError("screenshot(): image encoder not yet wired in gl08_core");
    return GL08_ERR_UNSUPPORTED;
}

// ---------------------------------------------------------------------------
// 2. Static & Dynamic Vertex / Index / Storage Buffers
// ---------------------------------------------------------------------------

Gl08Result GL08_CALL api_create_buffer(Gl08DeviceHandle device, const Gl08BufferDesc* desc, Gl08BufferHandle* out_buffer)
{
    if (!out_buffer)
    {
        setLastError("create_buffer(): out_buffer is null");
        return GL08_ERR_INVALID_ARG;
    }
    *out_buffer = GL08_INVALID_HANDLE;
    if (!checkInputStruct(desc, "Gl08BufferDesc") || desc->byte_size == 0)
    {
        setLastError("create_buffer(): invalid Gl08BufferDesc");
        return GL08_ERR_INVALID_ARG;
    }

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    try
    {
        VkBufferUsageFlags usage = VK_BUFFER_USAGE_TRANSFER_DST_BIT | VK_BUFFER_USAGE_TRANSFER_SRC_BIT;
        switch (desc->type)
        {
        case GL08_BUFFER_VERTEX_STATIC:
        case GL08_BUFFER_VERTEX_DYNAMIC:
            usage |= VK_BUFFER_USAGE_VERTEX_BUFFER_BIT;
            break;
        case GL08_BUFFER_INDEX_STATIC:
        case GL08_BUFFER_INDEX_DYNAMIC:
            usage |= VK_BUFFER_USAGE_INDEX_BUFFER_BIT;
            break;
        case GL08_BUFFER_STORAGE:
            usage |= VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
            break;
        case GL08_BUFFER_UNIFORM:
            usage |= VK_BUFFER_USAGE_UNIFORM_BUFFER_BIT;
            break;
        case GL08_BUFFER_INDIRECT_ARGS:
            usage |= VK_BUFFER_USAGE_INDIRECT_BUFFER_BIT | VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
            break;
        case GL08_BUFFER_RT_SCRATCH:
            usage |= VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
            break;
        default:
            break;
        }

        const bool wantBda = state->deviceCtx.capabilities().bufferDeviceAddress;
        if (wantBda)
            usage |= VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT;
        if (state->deviceCtx.capabilities().accelerationStructureEnabled &&
            (desc->type == GL08_BUFFER_VERTEX_STATIC || desc->type == GL08_BUFFER_VERTEX_DYNAMIC ||
             desc->type == GL08_BUFFER_INDEX_STATIC || desc->type == GL08_BUFFER_INDEX_DYNAMIC))
        {
            usage |= VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR;
        }

        const bool hostVisible = (desc->cpu_writable != GL08_FALSE) ||
                                 desc->type == GL08_BUFFER_VERTEX_DYNAMIC ||
                                 desc->type == GL08_BUFFER_INDEX_DYNAMIC ||
                                 desc->type == GL08_BUFFER_UNIFORM;

        const VkMemoryPropertyFlags memFlags = hostVisible
            ? (VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT)
            : VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT;

        BufferResource res{};
        res.size = desc->byte_size;
        res.usage = usage;
        res.memFlags = memFlags;
        res.type = desc->type;
        res.strideBytes = desc->stride_bytes;
        res.cpuWritable = hostVisible;

        const VkResult vkr = allocateBufferRawLocked(
            *state, desc->byte_size, usage, memFlags, wantBda,
            res.buffer, res.memory, res.deviceAddress);
        if (vkr != VK_SUCCESS)
        {
            setLastError("create_buffer(): Vulkan buffer allocation failed");
            return (vkr == VK_ERROR_OUT_OF_DEVICE_MEMORY || vkr == VK_ERROR_OUT_OF_HOST_MEMORY)
                ? GL08_ERR_OUT_OF_MEMORY
                : GL08_ERR_INTERNAL;
        }

        if (desc->initial_data)
        {
            if (hostVisible && state->extraVk.vkMapMemory && state->extraVk.vkUnmapMemory)
            {
                void* mapped = nullptr;
                if (state->extraVk.vkMapMemory(state->deviceCtx.device(), res.memory, 0, desc->byte_size, 0, &mapped) == VK_SUCCESS)
                {
                    std::memcpy(mapped, desc->initial_data, static_cast<size_t>(desc->byte_size));
                    state->extraVk.vkUnmapMemory(state->deviceCtx.device(), res.memory);
                }
            }
            else
            {
                VkBuffer staging = VK_NULL_HANDLE;
                VkDeviceMemory stagingMem = VK_NULL_HANDLE;
                VkDeviceAddress stagingAddr = 0;
                if (allocateBufferRawLocked(
                        *state, desc->byte_size, VK_BUFFER_USAGE_TRANSFER_SRC_BIT,
                        VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
                        false, staging, stagingMem, stagingAddr) == VK_SUCCESS)
                {
                    void* mapped = nullptr;
                    if (state->extraVk.vkMapMemory(state->deviceCtx.device(), stagingMem, 0, desc->byte_size, 0, &mapped) == VK_SUCCESS)
                    {
                        std::memcpy(mapped, desc->initial_data, static_cast<size_t>(desc->byte_size));
                        state->extraVk.vkUnmapMemory(state->deviceCtx.device(), stagingMem);
                        submitImmediateCommandsLocked(*state, [&](VkCommandBuffer cmd) {
                            if (state->extraVk.vkCmdCopyBuffer)
                            {
                                VkBufferCopy region{0, 0, desc->byte_size};
                                state->extraVk.vkCmdCopyBuffer(cmd, staging, res.buffer, 1, &region);
                            }
                        });
                    }
                    state->extraVk.vkDestroyBuffer(state->deviceCtx.device(), staging, nullptr);
                    state->extraVk.vkFreeMemory(state->deviceCtx.device(), stagingMem, nullptr);
                }
            }
        }

        if (state->bindless.isInitialized() && (usage & VK_BUFFER_USAGE_STORAGE_BUFFER_BIT))
            res.bindlessHandle = state->bindless.registerStorageBuffer(res.buffer, 0, VK_WHOLE_SIZE);

        if (desc->debug_name)
            state->deviceCtx.setDebugObjectName(VK_OBJECT_TYPE_BUFFER, reinterpret_cast<uint64_t>(res.buffer), desc->debug_name);

        const Gl08BufferHandle handle = state->allocateHandle();
        state->buffers.emplace(handle, res);
        *out_buffer = handle;
        return GL08_OK;
    }
    catch (const std::bad_alloc&)
    {
        setLastError("create_buffer(): out of memory");
        return GL08_ERR_OUT_OF_MEMORY;
    }
    catch (...)
    {
        setLastError("create_buffer(): internal exception");
        return GL08_ERR_INTERNAL;
    }
}

void GL08_CALL api_destroy_buffer(Gl08DeviceHandle device, Gl08BufferHandle buffer)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || buffer == GL08_INVALID_HANDLE)
        return;

    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->buffers.find(buffer);
    if (it == state->buffers.end())
        return;

    BufferResource& res = it->second;
    if (res.mappedPtr && state->extraVk.vkUnmapMemory)
        state->extraVk.vkUnmapMemory(state->deviceCtx.device(), res.memory);

    const uint64_t frameNum = state->deviceCtx.frameNumber();
    if (res.bindlessHandle.isValid() && state->bindless.isInitialized())
        state->bindless.unregisterStorageBuffer(res.bindlessHandle, frameNum);

    RetiredGpuObject obj{};
    obj.retireFrame = frameNum;
    obj.buffer = res.buffer;
    obj.memory = res.memory;
    state->retiredObjects.push_back(obj);
    state->buffers.erase(it);
}

Gl08Result GL08_CALL api_map_buffer(Gl08DeviceHandle device, Gl08BufferHandle buffer, uint64_t offset, uint64_t size, void** out_ptr)
{
    if (!out_ptr)
    {
        setLastError("map_buffer(): out_ptr is null");
        return GL08_ERR_INVALID_ARG;
    }
    *out_ptr = nullptr;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->buffers.find(buffer);
    if (it == state->buffers.end())
    {
        setLastError("map_buffer(): unknown buffer handle");
        return GL08_ERR_INVALID_ARG;
    }
    BufferResource& res = it->second;
    if (offset >= res.size || (size != 0 && offset + size > res.size))
    {
        setLastError("map_buffer(): map range out of bounds");
        return GL08_ERR_INVALID_ARG;
    }
    const VkDeviceSize mapSize = (size == 0) ? (res.size - offset) : size;
    if (!state->extraVk.vkMapMemory)
    {
        setLastError("map_buffer(): vkMapMemory unavailable");
        return GL08_ERR_UNSUPPORTED;
    }
    if (state->extraVk.vkMapMemory(state->deviceCtx.device(), res.memory, offset, mapSize, 0, out_ptr) != VK_SUCCESS)
    {
        setLastError("map_buffer(): vkMapMemory failed");
        return GL08_ERR_INTERNAL;
    }
    res.mappedPtr = *out_ptr;
    res.mappedOffset = offset;
    res.mappedSize = mapSize;
    return GL08_OK;
}

void GL08_CALL api_unmap_buffer(Gl08DeviceHandle device, Gl08BufferHandle buffer)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;

    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->buffers.find(buffer);
    if (it == state->buffers.end() || !it->second.mappedPtr)
        return;
    if (state->extraVk.vkUnmapMemory)
        state->extraVk.vkUnmapMemory(state->deviceCtx.device(), it->second.memory);
    it->second.mappedPtr = nullptr;
}

Gl08Result GL08_CALL api_upload_buffer(Gl08DeviceHandle device, Gl08BufferHandle buffer, uint64_t offset, uint64_t size, const void* data)
{
    if (!data || size == 0)
    {
        setLastError("upload_buffer(): invalid data/size");
        return GL08_ERR_INVALID_ARG;
    }
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->buffers.find(buffer);
    if (it == state->buffers.end())
    {
        setLastError("upload_buffer(): unknown buffer handle");
        return GL08_ERR_INVALID_ARG;
    }
    BufferResource& res = it->second;
    if (offset + size > res.size)
    {
        setLastError("upload_buffer(): write range out of bounds");
        return GL08_ERR_INVALID_ARG;
    }

    if (res.cpuWritable && state->extraVk.vkMapMemory && state->extraVk.vkUnmapMemory)
    {
        void* mapped = nullptr;
        if (state->extraVk.vkMapMemory(state->deviceCtx.device(), res.memory, offset, size, 0, &mapped) != VK_SUCCESS)
        {
            setLastError("upload_buffer(): vkMapMemory failed");
            return GL08_ERR_INTERNAL;
        }
        std::memcpy(mapped, data, static_cast<size_t>(size));
        state->extraVk.vkUnmapMemory(state->deviceCtx.device(), res.memory);
        return GL08_OK;
    }

    VkBuffer staging = VK_NULL_HANDLE;
    VkDeviceMemory stagingMem = VK_NULL_HANDLE;
    VkDeviceAddress stagingAddr = 0;
    if (allocateBufferRawLocked(
            *state, size, VK_BUFFER_USAGE_TRANSFER_SRC_BIT,
            VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
            false, staging, stagingMem, stagingAddr) != VK_SUCCESS)
    {
        setLastError("upload_buffer(): staging allocation failed");
        return GL08_ERR_OUT_OF_MEMORY;
    }

    void* mapped = nullptr;
    bool ok = false;
    if (state->extraVk.vkMapMemory(state->deviceCtx.device(), stagingMem, 0, size, 0, &mapped) == VK_SUCCESS)
    {
        std::memcpy(mapped, data, static_cast<size_t>(size));
        state->extraVk.vkUnmapMemory(state->deviceCtx.device(), stagingMem);
        ok = submitImmediateCommandsLocked(*state, [&](VkCommandBuffer cmd) {
            if (state->extraVk.vkCmdCopyBuffer)
            {
                VkBufferCopy region{0, offset, size};
                state->extraVk.vkCmdCopyBuffer(cmd, staging, res.buffer, 1, &region);
            }
        });
    }
    state->extraVk.vkDestroyBuffer(state->deviceCtx.device(), staging, nullptr);
    state->extraVk.vkFreeMemory(state->deviceCtx.device(), stagingMem, nullptr);
    return ok ? GL08_OK : GL08_ERR_INTERNAL;
}

Gl08Result GL08_CALL api_create_vertex_decl(Gl08DeviceHandle device, const Gl08VertexDeclDesc* desc, Gl08VertexDeclHandle* out_decl)
{
    if (!out_decl)
        return GL08_ERR_INVALID_ARG;
    *out_decl = GL08_INVALID_HANDLE;
    if (!checkInputStruct(desc, "Gl08VertexDeclDesc") || (desc->element_count > 0 && !desc->elements))
        return GL08_ERR_INVALID_ARG;

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    try
    {
        VertexDeclResource decl{};
        if (desc->element_count > 0)
            decl.elements.assign(desc->elements, desc->elements + desc->element_count);
        const Gl08VertexDeclHandle handle = state->allocateHandle();
        state->vertexDecls.emplace(handle, std::move(decl));
        *out_decl = handle;
        return GL08_OK;
    }
    catch (...)
    {
        setLastError("create_vertex_decl(): allocation failed");
        return GL08_ERR_OUT_OF_MEMORY;
    }
}

void GL08_CALL api_destroy_vertex_decl(Gl08DeviceHandle device, Gl08VertexDeclHandle decl)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || decl == GL08_INVALID_HANDLE)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->vertexDecls.erase(decl);
}

void GL08_CALL api_bind_vertex_decl(Gl08DeviceHandle device, Gl08VertexDeclHandle decl)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.boundVertexDecl = decl;
}

void GL08_CALL api_bind_vertex_streams(Gl08DeviceHandle device, uint32_t stream_count, const Gl08VertexStreamBinding* streams)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    const uint32_t count = std::min(stream_count, GL08_MAX_VERTEX_STREAMS);
    state->frame.boundVertexStreamCount = count;

    std::array<VkBuffer, GL08_MAX_VERTEX_STREAMS> vkBufs{};
    std::array<VkDeviceSize, GL08_MAX_VERTEX_STREAMS> vkOffsets{};
    uint32_t validCount = 0;
    for (uint32_t i = 0; i < count; ++i)
    {
        state->frame.boundVertexStreams[i] = streams ? streams[i] : Gl08VertexStreamBinding{};
        if (streams && streams[i].buffer != GL08_INVALID_HANDLE)
        {
            auto it = state->buffers.find(streams[i].buffer);
            if (it != state->buffers.end())
            {
                vkBufs[i] = it->second.buffer;
                vkOffsets[i] = streams[i].byte_offset;
                validCount = i + 1;
            }
        }
    }

    if (validCount > 0 && state->frame.inScene && state->frame.graphicsCmd != VK_NULL_HANDLE &&
        state->extraVk.vkCmdBindVertexBuffers)
    {
        bool allValid = true;
        for (uint32_t i = 0; i < validCount; ++i)
            allValid = allValid && (vkBufs[i] != VK_NULL_HANDLE);
        if (allValid)
            state->extraVk.vkCmdBindVertexBuffers(state->frame.graphicsCmd, 0, validCount, vkBufs.data(), vkOffsets.data());
    }
}

void GL08_CALL api_bind_index_buffer(Gl08DeviceHandle device, Gl08BufferHandle buffer, uint64_t offset, Gl08IndexFormat fmt)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.boundIndexBuffer = buffer;
    state->frame.boundIndexOffset = offset;
    state->frame.boundIndexFormat = fmt;

    if (buffer != GL08_INVALID_HANDLE && state->frame.inScene && state->frame.graphicsCmd != VK_NULL_HANDLE &&
        state->extraVk.vkCmdBindIndexBuffer)
    {
        auto it = state->buffers.find(buffer);
        if (it != state->buffers.end())
        {
            const VkIndexType idxType = (fmt == GL08_INDEX_U32) ? VK_INDEX_TYPE_UINT32 : VK_INDEX_TYPE_UINT16;
            state->extraVk.vkCmdBindIndexBuffer(state->frame.graphicsCmd, it->second.buffer, offset, idxType);
        }
    }
}

// ---------------------------------------------------------------------------
// 3. Textures, Cubemaps, Volume Textures & Render Targets
// ---------------------------------------------------------------------------

Gl08Result GL08_CALL api_create_texture(Gl08DeviceHandle device, const Gl08TextureDesc* desc, Gl08TextureHandle* out_tex)
{
    if (!out_tex)
        return GL08_ERR_INVALID_ARG;
    *out_tex = GL08_INVALID_HANDLE;
    if (!checkInputStruct(desc, "Gl08TextureDesc") || desc->width == 0 || desc->height == 0)
        return GL08_ERR_INVALID_ARG;

    const VkFormat vkFmt = toVkFormat(desc->format);
    if (vkFmt == VK_FORMAT_UNDEFINED)
    {
        setLastError("create_texture(): unsupported Gl08TextureFormat");
        return GL08_ERR_UNSUPPORTED;
    }

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->extraVk.hasImageOps() || !state->deviceCtx.dispatch().vkCreateImageView)
    {
        setLastError("create_texture(): Vulkan image entry points unavailable");
        return GL08_ERR_UNSUPPORTED;
    }

    try
    {
        TextureResource tex{};
        tex.format = vkFmt;
        tex.gl08Format = desc->format;
        tex.dimension = desc->dimension;
        tex.flags = desc->flags;
        tex.width = desc->width;
        tex.height = desc->height;
        tex.depth = (desc->dimension == GL08_TEX_3D) ? std::max(1u, desc->depth_or_layers) : 1u;
        tex.arrayLayers = (desc->dimension == GL08_TEX_CUBE)
            ? 6u
            : ((desc->dimension == GL08_TEX_2D_ARRAY) ? std::max(1u, desc->depth_or_layers) : 1u);
        tex.mipLevels = std::max(1u, desc->mip_levels);
        tex.samples = toVkSampleCount(desc->sample_count);

        const bool isDepth = isDepthFormat(desc->format) || (desc->flags & GL08_TEX_FLAG_DEPTH_STENCIL);
        tex.aspect = isDepth ? VK_IMAGE_ASPECT_DEPTH_BIT : VK_IMAGE_ASPECT_COLOR_BIT;
        if (isDepth && hasStencilComponent(desc->format))
            tex.aspect |= VK_IMAGE_ASPECT_STENCIL_BIT;

        tex.imageType = (desc->dimension == GL08_TEX_3D) ? VK_IMAGE_TYPE_3D : VK_IMAGE_TYPE_2D;

        VkImageUsageFlags usage = VK_IMAGE_USAGE_SAMPLED_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT;
        if (desc->flags & GL08_TEX_FLAG_RENDER_TARGET)
            usage |= VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT;
        if (isDepth)
            usage |= VK_IMAGE_USAGE_DEPTH_STENCIL_ATTACHMENT_BIT;
        if (desc->flags & GL08_TEX_FLAG_UAV_STORAGE)
            usage |= VK_IMAGE_USAGE_STORAGE_BIT;
        tex.usage = usage;

        VkImageCreateInfo ici{};
        ici.sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO;
        ici.flags = (desc->dimension == GL08_TEX_CUBE)
            ? static_cast<VkImageCreateFlags>(VK_IMAGE_CREATE_CUBE_COMPATIBLE_BIT)
            : VkImageCreateFlags{0};
        ici.imageType = tex.imageType;
        ici.format = vkFmt;
        ici.extent = {tex.width, tex.height, tex.depth};
        ici.mipLevels = tex.mipLevels;
        ici.arrayLayers = tex.arrayLayers;
        ici.samples = tex.samples;
        ici.tiling = VK_IMAGE_TILING_OPTIMAL;
        ici.usage = usage;
        ici.sharingMode = VK_SHARING_MODE_EXCLUSIVE;
        ici.initialLayout = VK_IMAGE_LAYOUT_UNDEFINED;

        VkDevice dev = state->deviceCtx.device();
        if (state->extraVk.vkCreateImage(dev, &ici, nullptr, &tex.image) != VK_SUCCESS)
        {
            setLastError("create_texture(): vkCreateImage failed");
            return GL08_ERR_INTERNAL;
        }

        VkMemoryRequirements req{};
        state->extraVk.vkGetImageMemoryRequirements(dev, tex.image, &req);
        const uint32_t memType = state->deviceCtx.findMemoryType(req.memoryTypeBits, VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
        if (memType == UINT32_MAX)
        {
            state->extraVk.vkDestroyImage(dev, tex.image, nullptr);
            setLastError("create_texture(): no suitable device-local memory type");
            return GL08_ERR_OUT_OF_MEMORY;
        }

        VkMemoryAllocateInfo mai{};
        mai.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO;
        mai.allocationSize = req.size;
        mai.memoryTypeIndex = memType;
        if (state->extraVk.vkAllocateMemory(dev, &mai, nullptr, &tex.memory) != VK_SUCCESS)
        {
            state->extraVk.vkDestroyImage(dev, tex.image, nullptr);
            setLastError("create_texture(): vkAllocateMemory failed");
            return GL08_ERR_OUT_OF_MEMORY;
        }

        if (state->extraVk.vkBindImageMemory(dev, tex.image, tex.memory, 0) != VK_SUCCESS)
        {
            state->extraVk.vkFreeMemory(dev, tex.memory, nullptr);
            state->extraVk.vkDestroyImage(dev, tex.image, nullptr);
            setLastError("create_texture(): vkBindImageMemory failed");
            return GL08_ERR_INTERNAL;
        }

        VkImageViewCreateInfo ivci{};
        ivci.sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO;
        ivci.image = tex.image;
        switch (desc->dimension)
        {
        case GL08_TEX_CUBE:     ivci.viewType = VK_IMAGE_VIEW_TYPE_CUBE; break;
        case GL08_TEX_3D:       ivci.viewType = VK_IMAGE_VIEW_TYPE_3D; break;
        case GL08_TEX_2D_ARRAY: ivci.viewType = VK_IMAGE_VIEW_TYPE_2D_ARRAY; break;
        default:                ivci.viewType = VK_IMAGE_VIEW_TYPE_2D; break;
        }
        ivci.format = vkFmt;
        ivci.subresourceRange.aspectMask = isDepth ? VK_IMAGE_ASPECT_DEPTH_BIT : VK_IMAGE_ASPECT_COLOR_BIT;
        ivci.subresourceRange.baseMipLevel = 0;
        ivci.subresourceRange.levelCount = tex.mipLevels;
        ivci.subresourceRange.baseArrayLayer = 0;
        ivci.subresourceRange.layerCount = tex.arrayLayers;

        if (state->deviceCtx.dispatch().vkCreateImageView(dev, &ivci, nullptr, &tex.view) != VK_SUCCESS)
        {
            state->extraVk.vkFreeMemory(dev, tex.memory, nullptr);
            state->extraVk.vkDestroyImage(dev, tex.image, nullptr);
            setLastError("create_texture(): vkCreateImageView failed");
            return GL08_ERR_INTERNAL;
        }

        if (state->bindless.isInitialized())
        {
            tex.bindlessSampled = state->bindless.registerSampledImage(tex.view, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL);
            if (usage & VK_IMAGE_USAGE_STORAGE_BIT)
                tex.bindlessStorage = state->bindless.registerStorageImage(tex.view, VK_IMAGE_LAYOUT_GENERAL);
        }

        if (desc->debug_name)
            state->deviceCtx.setDebugObjectName(VK_OBJECT_TYPE_IMAGE, reinterpret_cast<uint64_t>(tex.image), desc->debug_name);

        const Gl08TextureHandle handle = state->allocateHandle();
        state->textures.emplace(handle, tex);
        *out_tex = handle;
        return GL08_OK;
    }
    catch (const std::bad_alloc&)
    {
        setLastError("create_texture(): out of memory");
        return GL08_ERR_OUT_OF_MEMORY;
    }
    catch (...)
    {
        setLastError("create_texture(): internal exception");
        return GL08_ERR_INTERNAL;
    }
}

void GL08_CALL api_destroy_texture(Gl08DeviceHandle device, Gl08TextureHandle tex)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || tex == GL08_INVALID_HANDLE)
        return;

    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->textures.find(tex);
    if (it == state->textures.end())
        return;

    TextureResource& r = it->second;
    const uint64_t frameNum = state->deviceCtx.frameNumber();
    if (r.bindlessSampled.isValid() && state->bindless.isInitialized())
        state->bindless.unregisterSampledImage(r.bindlessSampled, frameNum);
    if (r.bindlessStorage.isValid() && state->bindless.isInitialized())
        state->bindless.unregisterStorageImage(r.bindlessStorage, frameNum);

    RetiredGpuObject obj{};
    obj.retireFrame = frameNum;
    obj.imageView = r.view;
    obj.image = r.image;
    obj.memory = r.memory;
    state->retiredObjects.push_back(obj);
    state->textures.erase(it);
}

Gl08Result GL08_CALL api_upload_texture(Gl08DeviceHandle device, Gl08TextureHandle tex, const Gl08TextureUploadDesc* upload)
{
    if (!checkInputStruct(upload, "Gl08TextureUploadDesc") || !upload->data || upload->data_size_bytes == 0)
    {
        setLastError("upload_texture(): invalid upload descriptor");
        return GL08_ERR_INVALID_ARG;
    }

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->textures.find(tex);
    if (it == state->textures.end())
    {
        setLastError("upload_texture(): unknown texture handle");
        return GL08_ERR_INVALID_ARG;
    }
    TextureResource& r = it->second;

    VkBuffer staging = VK_NULL_HANDLE;
    VkDeviceMemory stagingMem = VK_NULL_HANDLE;
    VkDeviceAddress stagingAddr = 0;
    if (allocateBufferRawLocked(
            *state, upload->data_size_bytes, VK_BUFFER_USAGE_TRANSFER_SRC_BIT,
            VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
            false, staging, stagingMem, stagingAddr) != VK_SUCCESS)
    {
        setLastError("upload_texture(): staging buffer allocation failed");
        return GL08_ERR_OUT_OF_MEMORY;
    }

    void* mapped = nullptr;
    bool ok = false;
    if (state->extraVk.vkMapMemory(state->deviceCtx.device(), stagingMem, 0, upload->data_size_bytes, 0, &mapped) == VK_SUCCESS)
    {
        std::memcpy(mapped, upload->data, upload->data_size_bytes);
        state->extraVk.vkUnmapMemory(state->deviceCtx.device(), stagingMem);

        const VkImageLayout targetLayout = (r.usage & VK_IMAGE_USAGE_STORAGE_BIT)
            ? VK_IMAGE_LAYOUT_GENERAL
            : VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;

        ok = submitImmediateCommandsLocked(*state, [&](VkCommandBuffer cmd) {
            cmdImageBarrier2Locked(
                *state, cmd, r.image, r.aspect, upload->mip_level, 1, upload->array_layer_or_face, 1,
                r.currentLayout, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
                VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, 0,
                VK_PIPELINE_STAGE_2_TRANSFER_BIT, VK_ACCESS_2_TRANSFER_WRITE_BIT);

            if (state->extraVk.vkCmdCopyBufferToImage)
            {
                VkBufferImageCopy region{};
                region.imageSubresource.aspectMask = r.aspect;
                region.imageSubresource.mipLevel = upload->mip_level;
                region.imageSubresource.baseArrayLayer = upload->array_layer_or_face;
                region.imageSubresource.layerCount = 1;
                region.imageOffset = {
                    static_cast<int32_t>(upload->dst_x),
                    static_cast<int32_t>(upload->dst_y),
                    static_cast<int32_t>(upload->dst_z)
                };
                region.imageExtent = {
                    std::max(1u, upload->width),
                    std::max(1u, upload->height),
                    std::max(1u, upload->depth)
                };
                state->extraVk.vkCmdCopyBufferToImage(
                    cmd, staging, r.image, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &region);
            }

            cmdImageBarrier2Locked(
                *state, cmd, r.image, r.aspect, upload->mip_level, 1, upload->array_layer_or_face, 1,
                VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, targetLayout,
                VK_PIPELINE_STAGE_2_TRANSFER_BIT, VK_ACCESS_2_TRANSFER_WRITE_BIT,
                VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT | VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT,
                VK_ACCESS_2_SHADER_READ_BIT);
        });
        if (ok)
            r.currentLayout = targetLayout;
    }

    state->extraVk.vkDestroyBuffer(state->deviceCtx.device(), staging, nullptr);
    state->extraVk.vkFreeMemory(state->deviceCtx.device(), stagingMem, nullptr);
    return ok ? GL08_OK : GL08_ERR_INTERNAL;
}

void GL08_CALL api_set_render_targets(
    Gl08DeviceHandle device,
    uint32_t color_count,
    const Gl08TextureHandle* color_targets,
    const Gl08CubeFace* cube_faces,
    const uint32_t* mip_levels,
    Gl08TextureHandle depth_target)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    endDynamicRenderingIfActiveLocked(*state);

    const uint32_t count = std::min(color_count, GL08_MAX_MRT_TARGETS);
    state->frame.colorTargetCount = count;
    for (uint32_t i = 0; i < count; ++i)
    {
        state->frame.colorTargets[i] = color_targets ? color_targets[i] : GL08_INVALID_HANDLE;
        state->frame.colorCubeFaces[i] = cube_faces ? cube_faces[i] : GL08_CUBE_NONE;
        state->frame.colorMipLevels[i] = mip_levels ? mip_levels[i] : 0u;
    }
    state->frame.depthTarget = depth_target;
}

Gl08Result GL08_CALL api_copy_render_target_to_texture(Gl08DeviceHandle device, Gl08TextureHandle dst_tex)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->textures.find(dst_tex);
    if (it == state->textures.end())
    {
        setLastError("copy_render_target_to_texture(): unknown destination texture");
        return GL08_ERR_INVALID_ARG;
    }
    const SwapchainState& sw = state->deviceCtx.swapchain();
    if (!sw.isValid() || state->frame.swapchainImageIndex >= sw.images.size() || !state->extraVk.vkCmdCopyImage)
    {
        setLastError("copy_render_target_to_texture(): active render target unavailable");
        return GL08_ERR_UNSUPPORTED;
    }

    TextureResource& dst = it->second;
    VkImage srcImg = sw.images[state->frame.swapchainImageIndex];
    const VkImageLayout srcOld = state->frame.swapchainTransitionedToColor
        ? VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
        : VK_IMAGE_LAYOUT_PRESENT_SRC_KHR;

    auto recordCopy = [&](VkCommandBuffer cmd) {
        cmdImageBarrier2Locked(
            *state, cmd, srcImg, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1,
            srcOld, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
            VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT, VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT,
            VK_PIPELINE_STAGE_2_TRANSFER_BIT, VK_ACCESS_2_TRANSFER_READ_BIT);
        cmdImageBarrier2Locked(
            *state, cmd, dst.image, dst.aspect, 0, 1, 0, 1,
            dst.currentLayout, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
            VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, 0,
            VK_PIPELINE_STAGE_2_TRANSFER_BIT, VK_ACCESS_2_TRANSFER_WRITE_BIT);

        VkImageCopy region{};
        region.srcSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
        region.dstSubresource = {dst.aspect, 0, 0, 1};
        region.extent = {std::min(sw.extent.width, dst.width), std::min(sw.extent.height, dst.height), 1};
        state->extraVk.vkCmdCopyImage(
            cmd, srcImg, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
            dst.image, VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &region);

        cmdImageBarrier2Locked(
            *state, cmd, dst.image, dst.aspect, 0, 1, 0, 1,
            VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
            VK_PIPELINE_STAGE_2_TRANSFER_BIT, VK_ACCESS_2_TRANSFER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
        cmdImageBarrier2Locked(
            *state, cmd, srcImg, VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1,
            VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, srcOld,
            VK_PIPELINE_STAGE_2_TRANSFER_BIT, VK_ACCESS_2_TRANSFER_READ_BIT,
            VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT, VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT);
    };

    if (state->frame.inScene && state->frame.graphicsCmd != VK_NULL_HANDLE)
    {
        endDynamicRenderingIfActiveLocked(*state);
        recordCopy(state->frame.graphicsCmd);
        dst.currentLayout = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
        return GL08_OK;
    }

    const bool ok = submitImmediateCommandsLocked(*state, recordCopy);
    if (ok)
        dst.currentLayout = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
    return ok ? GL08_OK : GL08_ERR_INTERNAL;
}

void GL08_CALL api_set_global_texture(Gl08DeviceHandle device, uint32_t swg_tag, Gl08TextureHandle tex)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (tex == GL08_INVALID_HANDLE)
        state->globalTextures.erase(swg_tag);
    else
        state->globalTextures[swg_tag] = tex;
}

void GL08_CALL api_release_all_global_textures(Gl08DeviceHandle device)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->globalTextures.clear();
}

Gl08Result GL08_CALL api_set_mouse_cursor(Gl08DeviceHandle device, Gl08TextureHandle tex, int32_t hotspot_x, int32_t hotspot_y)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->cursorTexture = tex;
    state->cursorHotspotX = hotspot_x;
    state->cursorHotspotY = hotspot_y;
    return GL08_OK;
}

Gl08Result GL08_CALL api_show_mouse_cursor(Gl08DeviceHandle device, Gl08Bool visible)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->cursorVisible = (visible != GL08_FALSE);
    return GL08_OK;
}

// ---------------------------------------------------------------------------
// 4. Shaders & PBR / CSHD Materials
// ---------------------------------------------------------------------------

Gl08Result GL08_CALL api_create_shader(Gl08DeviceHandle device, const Gl08ShaderDesc* desc, Gl08ShaderHandle* out_shader)
{
    if (!out_shader)
        return GL08_ERR_INVALID_ARG;
    *out_shader = GL08_INVALID_HANDLE;
    if (!checkInputStruct(desc, "Gl08ShaderDesc") || !desc->bytecode_data || desc->bytecode_size == 0)
        return GL08_ERR_INVALID_ARG;

    if (desc->bytecode_kind == GL08_BYTECODE_SPIRV)
    {
        if ((desc->bytecode_size % sizeof(uint32_t)) != 0)
        {
            setLastError("create_shader(): SPIR-V bytecode_size must be a multiple of 4");
            return GL08_ERR_INVALID_ARG;
        }
    }
    else if (desc->bytecode_kind != GL08_BYTECODE_D3D9_SM1_3)
    {
        setLastError("create_shader(): only GL08_BYTECODE_SPIRV and GL08_BYTECODE_D3D9_SM1_3 are supported by gl08_core");
        return GL08_ERR_UNSUPPORTED;
    }

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    try
    {
        D3d9BridgeResult bridgeRes{};
        std::span<const uint32_t> wordSpan{};
        uint64_t spirvKey = 0u;
        std::string entryPoint = desc->entry_point ? desc->entry_point : "main";

        if (desc->bytecode_kind == GL08_BYTECODE_SPIRV)
        {
            const auto* words = reinterpret_cast<const uint32_t*>(desc->bytecode_data);
            const size_t wordCount = static_cast<size_t>(desc->bytecode_size / sizeof(uint32_t));
            wordSpan = std::span<const uint32_t>(words, wordCount);
            const std::span<const uint8_t> byteSpan(
                reinterpret_cast<const uint8_t*>(desc->bytecode_data),
                static_cast<size_t>(desc->bytecode_size));
            spirvKey = VkPsoCache::hashBytes(byteSpan);
        }
        else
        {
            // GL08_BYTECODE_D3D9_SM1_3 -> resolve via Wave 4 D3d9ToSpirvBridge
            bridgeRes = resolveD3d9ShaderToSpirv(*desc);
            if (!bridgeRes.ok || bridgeRes.spirvSpan().empty())
            {
                setLastError(bridgeRes.error.empty()
                    ? "create_shader(): D3D9 SM1-3 to SPIR-V bridge failed"
                    : bridgeRes.error);
                return bridgeRes.status != GL08_OK ? bridgeRes.status : GL08_ERR_SHADER_COMPILE_FAILED;
            }
            wordSpan = bridgeRes.spirvSpan();
            if (bridgeRes.spirvKey != 0u)
            {
                spirvKey = bridgeRes.spirvKey;
            }
            else
            {
                const std::span<const uint8_t> spvBytes(
                    reinterpret_cast<const uint8_t*>(wordSpan.data()),
                    wordSpan.size_bytes());
                spirvKey = VkPsoCache::hashBytes(spvBytes);
            }
            if (!bridgeRes.entryPoint.empty())
                entryPoint = bridgeRes.entryPoint;
        }

        std::lock_guard<std::mutex> lock(state->mutex);

        state->psoCache.storeSpirvToDisk(spirvKey, wordSpan);
        VkShaderModule mod = state->psoCache.getOrCreateShaderModule(spirvKey, wordSpan);
        if (mod == VK_NULL_HANDLE)
        {
            setLastError("create_shader(): VkPsoCache failed to create VkShaderModule");
            return GL08_ERR_SHADER_COMPILE_FAILED;
        }

        ShaderResource sr{};
        sr.stage = desc->stage;
        sr.bytecodeKind = desc->bytecode_kind;
        sr.spirvKey = spirvKey;
        sr.module = mod;
        sr.entryPoint = std::move(entryPoint);
        sr.debugName = desc->debug_name ? desc->debug_name : "";

        if (!sr.debugName.empty())
            state->deviceCtx.setDebugObjectName(VK_OBJECT_TYPE_SHADER_MODULE, reinterpret_cast<uint64_t>(mod), sr.debugName);

        const Gl08ShaderHandle handle = state->allocateHandle();
        state->shaders.emplace(handle, std::move(sr));
        *out_shader = handle;
        return GL08_OK;
    }
    catch (...)
    {
        setLastError("create_shader(): internal exception");
        return GL08_ERR_INTERNAL;
    }
}

void GL08_CALL api_destroy_shader(Gl08DeviceHandle device, Gl08ShaderHandle shader)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || shader == GL08_INVALID_HANDLE)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (state->frame.boundVertexShader == shader)
        state->frame.boundVertexShader = GL08_INVALID_HANDLE;
    if (state->frame.boundPixelShader == shader)
        state->frame.boundPixelShader = GL08_INVALID_HANDLE;
    // VkShaderModule itself is cached and owned by VkPsoCache.
    state->shaders.erase(shader);
}

Gl08Result GL08_CALL api_create_material(Gl08DeviceHandle device, const Gl08MaterialDesc* desc, Gl08MaterialHandle* out_mat)
{
    if (!out_mat)
        return GL08_ERR_INVALID_ARG;
    *out_mat = GL08_INVALID_HANDLE;
    if (!checkInputStruct(desc, "Gl08MaterialDesc"))
        return GL08_ERR_INVALID_ARG;

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    try
    {
        MaterialResource mr{};
        mr.desc = *desc;
        mr.desc.shader_template_path = nullptr;
        mr.shaderTemplatePath = desc->shader_template_path ? desc->shader_template_path : "";
        mr.albedoBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_albedo);
        mr.normalBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_normal);
        mr.ormBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_orm);
        mr.emissiveBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_emissive);
        mr.detailNormalBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_detail_normal);
        mr.subsurfaceBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_subsurface);

        const Gl08MaterialHandle handle = state->allocateHandle();
        state->materials.emplace(handle, std::move(mr));
        *out_mat = handle;
        return GL08_OK;
    }
    catch (...)
    {
        setLastError("create_material(): allocation failed");
        return GL08_ERR_OUT_OF_MEMORY;
    }
}

Gl08Result GL08_CALL api_update_material(Gl08DeviceHandle device, Gl08MaterialHandle mat, const Gl08MaterialDesc* desc)
{
    if (!checkInputStruct(desc, "Gl08MaterialDesc"))
        return GL08_ERR_INVALID_ARG;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->materials.find(mat);
    if (it == state->materials.end())
    {
        setLastError("update_material(): unknown material handle");
        return GL08_ERR_INVALID_ARG;
    }
    MaterialResource& mr = it->second;
    mr.desc = *desc;
    mr.desc.shader_template_path = nullptr;
    if (desc->shader_template_path)
        mr.shaderTemplatePath = desc->shader_template_path;
    mr.albedoBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_albedo);
    mr.normalBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_normal);
    mr.ormBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_orm);
    mr.emissiveBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_emissive);
    mr.detailNormalBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_detail_normal);
    mr.subsurfaceBindlessIdx = resolveTextureBindlessIdxLocked(*state, desc->tex_subsurface);
    if (state->frame.boundMaterial == mat)
    {
        state->frame.boundVertexShader = mr.desc.vertex_shader;
        state->frame.boundPixelShader = mr.desc.pixel_shader;
    }
    return GL08_OK;
}

void GL08_CALL api_destroy_material(Gl08DeviceHandle device, Gl08MaterialHandle mat)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || mat == GL08_INVALID_HANDLE)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->materials.erase(mat);
}

void GL08_CALL api_bind_material(Gl08DeviceHandle device, Gl08MaterialHandle mat, int32_t pass_index)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.boundMaterial = mat;
    state->frame.boundMaterialPass = pass_index;
    if (mat == GL08_INVALID_HANDLE)
    {
        state->frame.boundVertexShader = GL08_INVALID_HANDLE;
        state->frame.boundPixelShader = GL08_INVALID_HANDLE;
        return;
    }
    auto it = state->materials.find(mat);
    if (it != state->materials.end())
    {
        state->frame.boundVertexShader = it->second.desc.vertex_shader;
        state->frame.boundPixelShader = it->second.desc.pixel_shader;
    }
    else
    {
        state->frame.boundVertexShader = GL08_INVALID_HANDLE;
        state->frame.boundPixelShader = GL08_INVALID_HANDLE;
    }
}

// ---------------------------------------------------------------------------
// 5. Render Phases, Raster State, Camera, Object Context & Lights
// ---------------------------------------------------------------------------

void GL08_CALL api_begin_phase(Gl08DeviceHandle device, Gl08RenderPhase phase)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || static_cast<uint32_t>(phase) >= static_cast<uint32_t>(GL08_PHASE_COUNT))
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.currentPhase = phase;
    state->frame.inPhase[phase] = true;
}

void GL08_CALL api_end_phase(Gl08DeviceHandle device, Gl08RenderPhase phase)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || static_cast<uint32_t>(phase) >= static_cast<uint32_t>(GL08_PHASE_COUNT))
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    endDynamicRenderingIfActiveLocked(*state);
    state->frame.inPhase[phase] = false;
}

void GL08_CALL api_set_fill_mode(Gl08DeviceHandle device, Gl08FillMode mode)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.fillMode = mode;
}

void GL08_CALL api_set_cull_mode(Gl08DeviceHandle device, Gl08CullMode mode)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.cullMode = mode;
}

void GL08_CALL api_set_viewport(Gl08DeviceHandle device, int32_t x, int32_t y, int32_t w, int32_t h, float min_z, float max_z)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    VkViewport vp{};
    vp.x = static_cast<float>(x);
    vp.y = static_cast<float>(y);
    vp.width = static_cast<float>(std::max(1, w));
    vp.height = static_cast<float>(std::max(1, h));
    vp.minDepth = min_z;
    vp.maxDepth = max_z;
    state->frame.viewport = vp;

    if (state->frame.inScene && state->frame.graphicsCmd != VK_NULL_HANDLE && state->extraVk.vkCmdSetViewport)
        state->extraVk.vkCmdSetViewport(state->frame.graphicsCmd, 0, 1, &vp);
}

void GL08_CALL api_set_scissor(Gl08DeviceHandle device, Gl08Bool enabled, const Gl08Rect* rect)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.scissorEnabled = (enabled != GL08_FALSE);
    if (rect)
        state->frame.scissorRect = *rect;

    if (state->frame.inScene && state->frame.graphicsCmd != VK_NULL_HANDLE && state->extraVk.vkCmdSetScissor)
    {
        const VkRect2D sc = computeActiveScissorRect(state->frame);
        state->extraVk.vkCmdSetScissor(state->frame.graphicsCmd, 0, 1, &sc);
    }
}

void GL08_CALL api_clear_viewport(
    Gl08DeviceHandle device,
    Gl08Bool clear_color,
    uint32_t color_argb,
    Gl08Bool clear_depth,
    float depth_val,
    Gl08Bool clear_stencil,
    uint32_t stencil_val)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.pendingClearColor = (clear_color != GL08_FALSE);
    state->frame.pendingClearColorArgb = color_argb;
    state->frame.pendingClearDepth = (clear_depth != GL08_FALSE);
    state->frame.pendingClearDepthVal = depth_val;
    state->frame.pendingClearStencil = (clear_stencil != GL08_FALSE);
    state->frame.pendingClearStencilVal = stencil_val;

    if (!state->frame.inScene || state->frame.graphicsCmd == VK_NULL_HANDLE)
        return;

    if (!state->frame.renderingActive)
    {
        beginDynamicRenderingIfNeededLocked(*state, true);
        return;
    }

    if (!state->extraVk.vkCmdClearAttachments)
        return;

    std::vector<VkClearAttachment> attachments;
    if (clear_color != GL08_FALSE)
    {
        VkClearAttachment ca{};
        ca.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
        ca.colorAttachment = 0;
        ca.clearValue.color = argbToClearColor(color_argb);
        attachments.push_back(ca);
    }
    if (clear_depth != GL08_FALSE || clear_stencil != GL08_FALSE)
    {
        VkClearAttachment da{};
        da.aspectMask = 0;
        if (clear_depth != GL08_FALSE)
            da.aspectMask |= VK_IMAGE_ASPECT_DEPTH_BIT;
        if (clear_stencil != GL08_FALSE)
            da.aspectMask |= VK_IMAGE_ASPECT_STENCIL_BIT;
        da.clearValue.depthStencil.depth = depth_val;
        da.clearValue.depthStencil.stencil = stencil_val;
        attachments.push_back(da);
    }
    if (!attachments.empty())
    {
        VkClearRect rect{};
        rect.rect.offset = {static_cast<int32_t>(state->frame.viewport.x), static_cast<int32_t>(state->frame.viewport.y)};
        rect.rect.extent = {
            static_cast<uint32_t>(std::max(1.0f, state->frame.viewport.width)),
            static_cast<uint32_t>(std::max(1.0f, state->frame.viewport.height))
        };
        rect.baseArrayLayer = 0;
        rect.layerCount = 1;
        state->extraVk.vkCmdClearAttachments(
            state->frame.graphicsCmd,
            static_cast<uint32_t>(attachments.size()),
            attachments.data(),
            1,
            &rect);
    }
}

void GL08_CALL api_set_point_sprite_state(
    Gl08DeviceHandle device,
    float size,
    float min_size,
    float max_size,
    Gl08Bool scale_enable,
    float a,
    float b,
    float c,
    Gl08Bool sprite_enable)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.pointSize = size;
    state->frame.pointMinSize = min_size;
    state->frame.pointMaxSize = max_size;
    state->frame.pointScaleEnable = (scale_enable != GL08_FALSE);
    state->frame.pointScaleA = a;
    state->frame.pointScaleB = b;
    state->frame.pointScaleC = c;
    state->frame.pointSpriteEnable = (sprite_enable != GL08_FALSE);
}

void GL08_CALL api_set_camera(Gl08DeviceHandle device, const Gl08CameraState* camera)
{
    if (!camera)
        return;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.camera = *camera;
}

void GL08_CALL api_set_fog(Gl08DeviceHandle device, const Gl08FogState* fog)
{
    if (!fog)
        return;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.fog = *fog;
    state->features.atmosphereEnabled = (fog->enabled != GL08_FALSE);
}

void GL08_CALL api_set_object_context(Gl08DeviceHandle device, const Gl08ObjectContext* obj_ctx)
{
    if (!obj_ctx)
        return;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.objectCtx = *obj_ctx;
}

void GL08_CALL api_set_lights(Gl08DeviceHandle device, uint32_t light_count, const Gl08LightDesc* lights)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (light_count == 0 || !lights)
        state->frame.lights.clear();
    else
        state->frame.lights.assign(lights, lights + light_count);
}

void GL08_CALL api_set_vs_user_constant(Gl08DeviceHandle device, int32_t index, float c0, float c1, float c2, float c3)
{
    if (index < 0 || index >= 256)
        return;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->frame.vsUserConstants[static_cast<size_t>(index)] = {c0, c1, c2, c3};
}

void GL08_CALL api_set_ps_user_constants(Gl08DeviceHandle device, const Gl08Vec4* constants, int32_t count)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (!constants || count <= 0)
        state->frame.psUserConstants.clear();
    else
        state->frame.psUserConstants.assign(constants, constants + count);
}

void GL08_CALL api_set_bloom_enabled(Gl08DeviceHandle device, Gl08Bool enabled)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->features.bloomEnabled = (enabled != GL08_FALSE);
}

void GL08_CALL api_set_antialias_enabled(Gl08DeviceHandle device, Gl08Bool enabled)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->features.antialiasEnabled = (enabled != GL08_FALSE);
}

// ---------------------------------------------------------------------------
// 6. Draw Calls
// ---------------------------------------------------------------------------

void GL08_CALL api_draw(Gl08DeviceHandle device, Gl08PrimitiveTopology topo, uint32_t vertex_start, uint32_t vertex_count)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || vertex_count == 0)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->frame.inScene || state->frame.graphicsCmd == VK_NULL_HANDLE)
        return;
    if (!bindAndPrepareGraphicsDrawLocked(*state, topo))
        return;
    if (state->extraVk.vkCmdDraw)
        state->extraVk.vkCmdDraw(state->frame.graphicsCmd, vertex_count, 1, vertex_start, 0);
}

void GL08_CALL api_draw_indexed(Gl08DeviceHandle device, Gl08PrimitiveTopology topo, uint32_t index_count, uint32_t start_index, int32_t base_vertex)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || index_count == 0)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->frame.inScene || state->frame.graphicsCmd == VK_NULL_HANDLE)
        return;
    if (!bindAndPrepareGraphicsDrawLocked(*state, topo))
        return;
    if (!bindActiveIndexBufferLocked(*state))
        return;
    if (state->extraVk.vkCmdDrawIndexed)
        state->extraVk.vkCmdDrawIndexed(state->frame.graphicsCmd, index_count, 1, start_index, base_vertex, 0);
}

void GL08_CALL api_draw_indexed_instanced(Gl08DeviceHandle device, Gl08PrimitiveTopology topo, const Gl08DrawIndexedInstancedDesc* desc)
{
    if (!desc || desc->index_count_per_instance == 0 || desc->instance_count == 0)
        return;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->frame.inScene || state->frame.graphicsCmd == VK_NULL_HANDLE)
        return;
    if (!bindAndPrepareGraphicsDrawLocked(*state, topo))
        return;
    if (!bindActiveIndexBufferLocked(*state))
        return;
    if (state->extraVk.vkCmdDrawIndexed)
    {
        state->extraVk.vkCmdDrawIndexed(
            state->frame.graphicsCmd,
            desc->index_count_per_instance,
            desc->instance_count,
            desc->start_index,
            desc->base_vertex,
            desc->start_instance);
    }
}

void GL08_CALL api_draw_indexed_indirect(
    Gl08DeviceHandle device,
    Gl08PrimitiveTopology topo,
    Gl08BufferHandle args_buffer,
    uint64_t args_offset,
    uint32_t draw_count,
    uint32_t stride_bytes)
{
    if (args_buffer == GL08_INVALID_HANDLE || draw_count == 0)
        return;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->frame.inScene || state->frame.graphicsCmd == VK_NULL_HANDLE)
        return;
    if (!bindAndPrepareGraphicsDrawLocked(*state, topo))
        return;
    if (!bindActiveIndexBufferLocked(*state))
        return;
    auto argsIt = state->buffers.find(args_buffer);
    if (argsIt == state->buffers.end() || argsIt->second.buffer == VK_NULL_HANDLE)
        return;
    if (state->extraVk.vkCmdDrawIndexedIndirect)
    {
        state->extraVk.vkCmdDrawIndexedIndirect(
            state->frame.graphicsCmd,
            argsIt->second.buffer,
            args_offset,
            draw_count,
            stride_bytes);
    }
}

// ---------------------------------------------------------------------------
// 7. Ray Tracing: BLAS / TLAS / VK_KHR_ray_query / VK_EXT_opacity_micromap
// ---------------------------------------------------------------------------

Gl08Result GL08_CALL api_create_opacity_micromap(Gl08DeviceHandle device, const Gl08OmmBuildDesc* desc, Gl08OmmHandle* out_omm)
{
    if (!out_omm)
        return GL08_ERR_INVALID_ARG;
    *out_omm = GL08_INVALID_HANDLE;
    if (!checkInputStruct(desc, "Gl08OmmBuildDesc"))
        return GL08_ERR_INVALID_ARG;

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->features.opacityMicromapActive || !state->deviceCtx.dispatch().vkCreateMicromapEXT)
    {
        setLastError("create_opacity_micromap(): VK_EXT_opacity_micromap unavailable or disabled");
        return GL08_ERR_UNSUPPORTED;
    }

    OmmResource omm{};
    omm.format = desc->format;
    omm.subdivisionLevel = desc->subdivision_level;
    omm.triangleCount = desc->triangle_count;
    const Gl08OmmHandle handle = state->allocateHandle();
    state->omms.emplace(handle, omm);
    *out_omm = handle;
    return GL08_OK;
}

void GL08_CALL api_destroy_opacity_micromap(Gl08DeviceHandle device, Gl08OmmHandle omm)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || omm == GL08_INVALID_HANDLE)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->omms.find(omm);
    if (it == state->omms.end())
        return;
    RetiredGpuObject obj{};
    obj.retireFrame = state->deviceCtx.frameNumber();
    obj.micromap = it->second.micromap;
    obj.buffer = it->second.buffer;
    obj.memory = it->second.memory;
    state->retiredObjects.push_back(obj);
    state->omms.erase(it);
}

Gl08Result GL08_CALL api_build_blas(Gl08DeviceHandle device, const Gl08BlasBuildDesc* desc, Gl08BlasHandle* out_blas)
{
    if (!out_blas)
        return GL08_ERR_INVALID_ARG;
    *out_blas = GL08_INVALID_HANDLE;
    if (!checkInputStruct(desc, "Gl08BlasBuildDesc"))
        return GL08_ERR_INVALID_ARG;

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->features.rayTracingActive || !state->deviceCtx.dispatch().vkCreateAccelerationStructureKHR)
    {
        setLastError("build_blas(): VK_KHR_acceleration_structure unavailable or disabled");
        return GL08_ERR_UNSUPPORTED;
    }

    auto vbIt = state->buffers.find(desc->vertex_buffer);
    if (vbIt == state->buffers.end())
    {
        setLastError("build_blas(): unknown vertex_buffer handle");
        return GL08_ERR_INVALID_ARG;
    }

    BlasResource blas{};
    blas.isOpaque = (desc->is_opaque != GL08_FALSE);
    blas.allowUpdate = (desc->allow_update != GL08_FALSE);
    blas.vertexCount = desc->vertex_count;
    blas.indexCount = desc->index_count;
    blas.ommHandle = desc->opacity_micromap;

    const auto& base = state->deviceCtx.dispatch();
    if (base.vkGetAccelerationStructureBuildSizesKHR && vbIt->second.deviceAddress != 0)
    {
        VkAccelerationStructureGeometryTrianglesDataKHR tri{};
        tri.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_TRIANGLES_DATA_KHR;
        tri.vertexFormat = VK_FORMAT_R32G32B32_SFLOAT;
        tri.vertexData.deviceAddress = vbIt->second.deviceAddress + desc->vertex_byte_offset;
        tri.vertexStride = desc->vertex_stride_bytes;
        tri.maxVertex = desc->vertex_count > 0 ? (desc->vertex_count - 1u) : 0u;

        uint32_t primCount = desc->vertex_count / 3u;
        if (desc->index_buffer != GL08_INVALID_HANDLE)
        {
            auto ibIt = state->buffers.find(desc->index_buffer);
            if (ibIt != state->buffers.end() && ibIt->second.deviceAddress != 0)
            {
                tri.indexType = (desc->index_format == GL08_INDEX_U32) ? VK_INDEX_TYPE_UINT32 : VK_INDEX_TYPE_UINT16;
                tri.indexData.deviceAddress = ibIt->second.deviceAddress + desc->index_byte_offset;
                primCount = desc->index_count / 3u;
            }
        }

        VkAccelerationStructureGeometryKHR geom{};
        geom.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR;
        geom.geometryType = VK_GEOMETRY_TYPE_TRIANGLES_KHR;
        geom.flags = blas.isOpaque
            ? static_cast<VkGeometryFlagsKHR>(VK_GEOMETRY_OPAQUE_BIT_KHR)
            : VkGeometryFlagsKHR{0};
        geom.geometry.triangles = tri;

        VkAccelerationStructureBuildGeometryInfoKHR bgi{};
        bgi.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR;
        bgi.type = VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR;
        bgi.flags = (desc->prefer_fast_build != GL08_FALSE)
            ? VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_BUILD_BIT_KHR
            : VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_TRACE_BIT_KHR;
        if (blas.allowUpdate)
            bgi.flags |= VK_BUILD_ACCELERATION_STRUCTURE_ALLOW_UPDATE_BIT_KHR;
        bgi.geometryCount = 1;
        bgi.pGeometries = &geom;

        VkAccelerationStructureBuildSizesInfoKHR sizes{};
        sizes.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_SIZES_INFO_KHR;
        base.vkGetAccelerationStructureBuildSizesKHR(
            state->deviceCtx.device(), VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR,
            &bgi, &primCount, &sizes);

        VkDeviceAddress bufAddr = 0;
        if (allocateBufferRawLocked(
                *state, sizes.accelerationStructureSize,
                VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_STORAGE_BIT_KHR | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT, true,
                blas.buffer, blas.memory, bufAddr) != VK_SUCCESS)
        {
            setLastError("build_blas(): AS backing buffer allocation failed");
            return GL08_ERR_OUT_OF_MEMORY;
        }

        VkAccelerationStructureCreateInfoKHR asci{};
        asci.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_CREATE_INFO_KHR;
        asci.buffer = blas.buffer;
        asci.size = sizes.accelerationStructureSize;
        asci.type = VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR;
        if (base.vkCreateAccelerationStructureKHR(state->deviceCtx.device(), &asci, nullptr, &blas.handle) != VK_SUCCESS)
        {
            state->extraVk.vkDestroyBuffer(state->deviceCtx.device(), blas.buffer, nullptr);
            state->extraVk.vkFreeMemory(state->deviceCtx.device(), blas.memory, nullptr);
            setLastError("build_blas(): vkCreateAccelerationStructureKHR failed");
            return GL08_ERR_INTERNAL;
        }

        if (base.vkGetAccelerationStructureDeviceAddressKHR)
        {
            VkAccelerationStructureDeviceAddressInfoKHR dai{};
            dai.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_DEVICE_ADDRESS_INFO_KHR;
            dai.accelerationStructure = blas.handle;
            blas.deviceAddress = base.vkGetAccelerationStructureDeviceAddressKHR(state->deviceCtx.device(), &dai);
        }

        VkBuffer scratchBuf = VK_NULL_HANDLE;
        VkDeviceMemory scratchMem = VK_NULL_HANDLE;
        VkDeviceAddress scratchAddr = 0;
        if (allocateBufferRawLocked(
                *state, std::max<VkDeviceSize>(sizes.buildScratchSize, 256u),
                VK_BUFFER_USAGE_STORAGE_BUFFER_BIT | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT, true,
                scratchBuf, scratchMem, scratchAddr) == VK_SUCCESS)
        {
            bgi.mode = VK_BUILD_ACCELERATION_STRUCTURE_MODE_BUILD_KHR;
            bgi.dstAccelerationStructure = blas.handle;
            bgi.scratchData.deviceAddress = scratchAddr;

            VkAccelerationStructureBuildRangeInfoKHR range{};
            range.primitiveCount = primCount;
            const VkAccelerationStructureBuildRangeInfoKHR* pRange = &range;

            submitImmediateCommandsLocked(*state, [&](VkCommandBuffer cmd) {
                if (base.vkCmdBuildAccelerationStructuresKHR)
                    base.vkCmdBuildAccelerationStructuresKHR(cmd, 1, &bgi, &pRange);
            });

            state->extraVk.vkDestroyBuffer(state->deviceCtx.device(), scratchBuf, nullptr);
            state->extraVk.vkFreeMemory(state->deviceCtx.device(), scratchMem, nullptr);
        }
    }

    const Gl08BlasHandle handle = state->allocateHandle();
    state->blases.emplace(handle, blas);
    *out_blas = handle;
    return GL08_OK;
}

Gl08Result GL08_CALL api_update_blas(Gl08DeviceHandle device, Gl08BlasHandle blas, const Gl08BlasBuildDesc* desc)
{
    if (!checkInputStruct(desc, "Gl08BlasBuildDesc"))
        return GL08_ERR_INVALID_ARG;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->features.rayTracingActive)
        return GL08_ERR_UNSUPPORTED;
    auto it = state->blases.find(blas);
    if (it == state->blases.end())
    {
        setLastError("update_blas(): unknown BLAS handle");
        return GL08_ERR_INVALID_ARG;
    }
    if (!it->second.allowUpdate)
    {
        setLastError("update_blas(): BLAS was not created with allow_update");
        return GL08_ERR_INVALID_ARG;
    }
    it->second.vertexCount = desc->vertex_count;
    it->second.indexCount = desc->index_count;
    return GL08_OK;
}

void GL08_CALL api_destroy_blas(Gl08DeviceHandle device, Gl08BlasHandle blas)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || blas == GL08_INVALID_HANDLE)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->blases.find(blas);
    if (it == state->blases.end())
        return;
    RetiredGpuObject obj{};
    obj.retireFrame = state->deviceCtx.frameNumber();
    obj.accelStruct = it->second.handle;
    obj.buffer = it->second.buffer;
    obj.memory = it->second.memory;
    state->retiredObjects.push_back(obj);
    state->blases.erase(it);
}

Gl08Result GL08_CALL api_build_tlas(Gl08DeviceHandle device, uint32_t instance_count, const Gl08TlasInstance* /*instances*/, Gl08TlasHandle* out_tlas)
{
    if (!out_tlas)
        return GL08_ERR_INVALID_ARG;
    *out_tlas = GL08_INVALID_HANDLE;

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->features.rayTracingActive || !state->deviceCtx.dispatch().vkCreateAccelerationStructureKHR)
    {
        setLastError("build_tlas(): VK_KHR_acceleration_structure unavailable or disabled");
        return GL08_ERR_UNSUPPORTED;
    }

    TlasResource tlas{};
    tlas.instanceCount = instance_count;
    const Gl08TlasHandle handle = state->allocateHandle();
    state->tlases.emplace(handle, tlas);
    *out_tlas = handle;
    return GL08_OK;
}

Gl08Result GL08_CALL api_update_tlas(Gl08DeviceHandle device, Gl08TlasHandle tlas, uint32_t instance_count, const Gl08TlasInstance* /*instances*/)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->features.rayTracingActive)
        return GL08_ERR_UNSUPPORTED;
    auto it = state->tlases.find(tlas);
    if (it == state->tlases.end())
    {
        setLastError("update_tlas(): unknown TLAS handle");
        return GL08_ERR_INVALID_ARG;
    }
    it->second.instanceCount = instance_count;
    return GL08_OK;
}

void GL08_CALL api_destroy_tlas(Gl08DeviceHandle device, Gl08TlasHandle tlas)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || tlas == GL08_INVALID_HANDLE)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->tlases.find(tlas);
    if (it == state->tlases.end())
        return;
    const uint64_t frameNum = state->deviceCtx.frameNumber();
    RetiredGpuObject obj{};
    obj.retireFrame = frameNum;
    obj.accelStruct = it->second.handle;
    obj.buffer = it->second.buffer;
    obj.memory = it->second.memory;
    state->retiredObjects.push_back(obj);
    if (it->second.instanceBuffer != VK_NULL_HANDLE)
    {
        RetiredGpuObject instObj{};
        instObj.retireFrame = frameNum;
        instObj.buffer = it->second.instanceBuffer;
        instObj.memory = it->second.instanceMemory;
        state->retiredObjects.push_back(instObj);
    }
    state->tlases.erase(it);
}

Gl08Result GL08_CALL api_dispatch_ray_query_pass(Gl08DeviceHandle device, const Gl08RayQueryDispatchDesc* desc)
{
    if (!checkInputStruct(desc, "Gl08RayQueryDispatchDesc"))
        return GL08_ERR_INVALID_ARG;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->features.rayTracingActive || !state->deviceCtx.capabilities().rayQueryEnabled)
    {
        setLastError("dispatch_ray_query_pass(): VK_KHR_ray_query unavailable or disabled");
        return GL08_ERR_UNSUPPORTED;
    }
    if (state->tlases.find(desc->tlas) == state->tlases.end())
    {
        setLastError("dispatch_ray_query_pass(): unknown TLAS handle");
        return GL08_ERR_INVALID_ARG;
    }
    // Safe toggle/dispatch boundary: full inline ray-query shader pipelines live in Gl08Core/rt/.
    return GL08_OK;
}

// ---------------------------------------------------------------------------
// 8. NRD Real-Time Denoiser
// ---------------------------------------------------------------------------

Gl08Result GL08_CALL api_create_denoiser(Gl08DeviceHandle device, const Gl08DenoiserInitDesc* desc, Gl08DenoiserHandle* out_denoiser)
{
    if (!out_denoiser)
        return GL08_ERR_INVALID_ARG;
    *out_denoiser = GL08_INVALID_HANDLE;
    if (!checkInputStruct(desc, "Gl08DenoiserInitDesc") || desc->render_width == 0 || desc->render_height == 0)
        return GL08_ERR_INVALID_ARG;

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    DenoiserResource dr{};
    dr.initDesc = *desc;
    dr.active = state->features.nrdActive && (desc->algorithm != GL08_NRD_NONE);
    const Gl08DenoiserHandle handle = state->allocateHandle();
    state->denoisers.emplace(handle, dr);
    *out_denoiser = handle;
    return GL08_OK;
}

Gl08Result GL08_CALL api_dispatch_denoiser(Gl08DeviceHandle device, Gl08DenoiserHandle denoiser, const Gl08DenoiserDispatchDesc* desc)
{
    if (!checkInputStruct(desc, "Gl08DenoiserDispatchDesc"))
        return GL08_ERR_INVALID_ARG;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;
    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->denoisers.find(denoiser);
    if (it == state->denoisers.end())
    {
        setLastError("dispatch_denoiser(): unknown denoiser handle");
        return GL08_ERR_INVALID_ARG;
    }
    return it->second.active ? GL08_OK : GL08_ERR_UNSUPPORTED;
}

void GL08_CALL api_destroy_denoiser(Gl08DeviceHandle device, Gl08DenoiserHandle denoiser)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || denoiser == GL08_INVALID_HANDLE)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->denoisers.erase(denoiser);
}

// ---------------------------------------------------------------------------
// 9. DLSS / FSR3 / XeSS & NVIDIA Reflex
// ---------------------------------------------------------------------------

Gl08Result GL08_CALL api_create_upscaler(Gl08DeviceHandle device, const Gl08UpscalerInitDesc* desc, Gl08UpscalerHandle* out_upscaler)
{
    if (!out_upscaler)
        return GL08_ERR_INVALID_ARG;
    *out_upscaler = GL08_INVALID_HANDLE;
    if (!checkInputStruct(desc, "Gl08UpscalerInitDesc") || desc->output_width == 0 || desc->output_height == 0)
        return GL08_ERR_INVALID_ARG;

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    // Vendor SDK upscalers report unsupported when not linked; safe handle is still issued
    // so callers can query/toggle cleanly without crashing.
    UpscalerResource ur{};
    ur.initDesc = *desc;
    ur.active = (desc->type == GL08_UPSCALER_NONE) ? false : state->features.upscalerActive;
    const Gl08UpscalerHandle handle = state->allocateHandle();
    state->upscalers.emplace(handle, ur);
    *out_upscaler = handle;
    return GL08_OK;
}

Gl08Result GL08_CALL api_dispatch_upscaler(Gl08DeviceHandle device, Gl08UpscalerHandle upscaler, const Gl08UpscalerDispatchDesc* desc)
{
    if (!checkInputStruct(desc, "Gl08UpscalerDispatchDesc"))
        return GL08_ERR_INVALID_ARG;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;
    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->upscalers.find(upscaler);
    if (it == state->upscalers.end())
    {
        setLastError("dispatch_upscaler(): unknown upscaler handle");
        return GL08_ERR_INVALID_ARG;
    }
    return it->second.active ? GL08_OK : GL08_ERR_UNSUPPORTED;
}

void GL08_CALL api_destroy_upscaler(Gl08DeviceHandle device, Gl08UpscalerHandle upscaler)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || upscaler == GL08_INVALID_HANDLE)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->upscalers.erase(upscaler);
}

Gl08Result GL08_CALL api_reflex_sleep(Gl08DeviceHandle device)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (!state->features.reflexActive)
        return GL08_OK; // Graceful no-op when Streamline/Reflex is inactive
    return GL08_OK;
}

Gl08Result GL08_CALL api_reflex_set_marker(Gl08DeviceHandle device, Gl08ReflexMarker marker, uint64_t frame_id)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;
    std::lock_guard<std::mutex> lock(state->mutex);
    const uint64_t now = Gl08DeviceState::nowMicroseconds();
    state->reflex.lastFrameId = frame_id;
    switch (marker)
    {
    case GL08_REFLEX_SIMULATION_START:   state->reflex.simStartUs = now; break;
    case GL08_REFLEX_SIMULATION_END:     state->reflex.simEndUs = now; break;
    case GL08_REFLEX_RENDERSUBMIT_START: state->reflex.renderSubmitStartUs = now; break;
    case GL08_REFLEX_RENDERSUBMIT_END:   state->reflex.renderSubmitEndUs = now; break;
    case GL08_REFLEX_PRESENT_START:      state->reflex.presentStartUs = now; break;
    case GL08_REFLEX_PRESENT_END:        state->reflex.presentEndUs = now; break;
    default: break;
    }
    return GL08_OK;
}

Gl08Result GL08_CALL api_reflex_get_latency_report(Gl08DeviceHandle device, Gl08ReflexLatencyReport* out_report)
{
    if (!out_report)
        return GL08_ERR_INVALID_ARG;
    if (out_report->struct_size != 0u && out_report->struct_size < sizeof(Gl08ReflexLatencyReport))
        return GL08_ERR_INVALID_ARG;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    out_report->struct_size = static_cast<uint32_t>(sizeof(Gl08ReflexLatencyReport));
    out_report->frame_id = state->reflex.lastFrameId;
    out_report->sim_start_us = state->reflex.simStartUs;
    out_report->sim_end_us = state->reflex.simEndUs;
    out_report->render_submit_start_us = state->reflex.renderSubmitStartUs;
    out_report->render_submit_end_us = state->reflex.renderSubmitEndUs;
    out_report->present_start_us = state->reflex.presentStartUs;
    out_report->present_end_us = state->reflex.presentEndUs;
    out_report->gpu_render_time_us = state->reflex.gpuRenderTimeUs;
    return GL08_OK;
}

// ---------------------------------------------------------------------------
// 10. Render Graph & GPU Timestamp Profiling / Debug Markers
// ---------------------------------------------------------------------------

Gl08Result GL08_CALL api_render_graph_create(Gl08DeviceHandle device, Gl08RenderGraphHandle* out_graph)
{
    if (!out_graph)
        return GL08_ERR_INVALID_ARG;
    *out_graph = GL08_INVALID_HANDLE;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    try
    {
        RenderGraphResource rg{};
        rg.graph = std::make_unique<RenderGraph>();
        const Gl08RenderGraphHandle handle = state->allocateHandle();
        state->renderGraphs.emplace(handle, std::move(rg));
        *out_graph = handle;
        return GL08_OK;
    }
    catch (...)
    {
        setLastError("render_graph_create(): allocation failed");
        return GL08_ERR_OUT_OF_MEMORY;
    }
}

void GL08_CALL api_render_graph_destroy(Gl08DeviceHandle device, Gl08RenderGraphHandle graph)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state || graph == GL08_INVALID_HANDLE)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    state->renderGraphs.erase(graph);
}

Gl08Result GL08_CALL api_render_graph_compile_and_execute(Gl08DeviceHandle device, Gl08RenderGraphHandle graph)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    auto it = state->renderGraphs.find(graph);
    if (it == state->renderGraphs.end() || !it->second.graph)
    {
        setLastError("render_graph_compile_and_execute(): unknown render graph handle");
        return GL08_ERR_INVALID_ARG;
    }

    RenderGraph& rg = *it->second.graph;
    RgCompileOptions opts{};
    opts.enableDeadPassCulling = true;
    opts.enableTransientAliasing = true;
    opts.enableAsyncComputeSplitting = state->deviceCtx.queueFamilies().hasDedicatedAsyncCompute;
    opts.graphicsQueueFamily = state->deviceCtx.queueFamilies().graphics;
    opts.computeQueueFamily = state->deviceCtx.queueFamilies().compute;
    opts.transferQueueFamily = state->deviceCtx.queueFamilies().transfer;

    if (!rg.compile(opts))
    {
        setLastError("render_graph_compile_and_execute(): compile failed: " + rg.stats().errorMessage);
        return GL08_ERR_INTERNAL;
    }
    it->second.compiled = true;

    if (state->frame.inScene && state->frame.graphicsCmd != VK_NULL_HANDLE)
    {
        endDynamicRenderingIfActiveLocked(*state);
        if (!rg.executeSingleCommandBuffer(
                state->deviceCtx.dispatch(),
                state->frame.graphicsCmd,
                &state->deviceCtx.timestamps(),
                state->frame.frameIndex,
                state->deviceCtx.capabilities().debugUtilsEnabled))
        {
            setLastError("render_graph_compile_and_execute(): execution failed");
            return GL08_ERR_INTERNAL;
        }
    }
    return GL08_OK;
}

void GL08_CALL api_marker_set(Gl08DeviceHandle device, const char* utf8_name)
{
    if (!utf8_name)
        return;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (state->frame.inScene && state->frame.graphicsCmd != VK_NULL_HANDLE)
    {
        state->deviceCtx.beginDebugLabel(state->frame.graphicsCmd, utf8_name);
        state->deviceCtx.endDebugLabel(state->frame.graphicsCmd);
    }
}

void GL08_CALL api_marker_begin(Gl08DeviceHandle device, const char* utf8_name)
{
    if (!utf8_name)
        return;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (state->frame.inScene && state->frame.graphicsCmd != VK_NULL_HANDLE)
    {
        state->deviceCtx.beginDebugLabel(state->frame.graphicsCmd, utf8_name);
        ++state->frame.debugLabelDepth;
    }
}

void GL08_CALL api_marker_end(Gl08DeviceHandle device)
{
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return;
    std::lock_guard<std::mutex> lock(state->mutex);
    if (state->frame.inScene && state->frame.graphicsCmd != VK_NULL_HANDLE && state->frame.debugLabelDepth > 0)
    {
        state->deviceCtx.endDebugLabel(state->frame.graphicsCmd);
        --state->frame.debugLabelDepth;
    }
}

uint32_t GL08_CALL api_get_gpu_timestamps(Gl08DeviceHandle device, uint32_t max_entries, Gl08GpuTimestampEntry* out_entries)
{
    if (max_entries == 0 || !out_entries)
        return 0u;
    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return 0u;
    std::lock_guard<std::mutex> lock(state->mutex);
    const uint32_t count = std::min(max_entries, static_cast<uint32_t>(state->lastGpuTimestamps.size()));
    for (uint32_t i = 0; i < count; ++i)
        out_entries[i] = state->lastGpuTimestamps[i];
    return count;
}

} // namespace

// ---------------------------------------------------------------------------
// Internal error string helpers
// ---------------------------------------------------------------------------

void setLastError(std::string_view message) noexcept
{
    try
    {
        std::lock_guard<std::mutex> lock(g_errorMutex);
        g_lastError.assign(message);
    }
    catch (...)
    {
    }
}

std::string getLastError() noexcept
{
    try
    {
        std::lock_guard<std::mutex> lock(g_errorMutex);
        return g_lastError;
    }
    catch (...)
    {
        return {};
    }
}

} // namespace swg::nextgen::gl08

// ---------------------------------------------------------------------------
// Single Exported DLL Handshake Entrypoint
// ---------------------------------------------------------------------------

extern "C" GL08_CORE_EXPORT Gl08Result GL08_CALL gl08_core_get_api(uint32_t requested_abi_version, Gl08CoreApi* out_api)
{
    using namespace swg::nextgen::gl08;

    if (!out_api)
    {
        setLastError("gl08_core_get_api(): out_api is null");
        return GL08_ERR_INVALID_ARG;
    }

    // Gl08Shim zeroes out_api before calling; accept either 0 or >= sizeof(Gl08CoreApi).
    if (out_api->struct_size != 0u && out_api->struct_size < sizeof(Gl08CoreApi))
    {
        setLastError("gl08_core_get_api(): out_api->struct_size is smaller than sizeof(Gl08CoreApi)");
        return GL08_ERR_INVALID_ARG;
    }

    if (requested_abi_version != GL08_ABI_VERSION)
    {
        out_api->struct_size = static_cast<uint32_t>(sizeof(Gl08CoreApi));
        out_api->abi_version = GL08_ABI_VERSION;
        setLastError("gl08_core_get_api(): ABI version mismatch");
        return GL08_ERR_ABI_VERSION_MISMATCH;
    }

    std::memset(out_api, 0, sizeof(Gl08CoreApi));
    out_api->struct_size = static_cast<uint32_t>(sizeof(Gl08CoreApi));
    out_api->abi_version = GL08_ABI_VERSION;

    // 1. Lifecycle & Device/Swapchain
    out_api->verify                    = &api_verify;
    out_api->install                   = &api_install;
    out_api->remove                    = &api_remove;
    out_api->get_caps                  = &api_get_caps;
    out_api->display_mode_changed      = &api_display_mode_changed;
    out_api->flush_resources           = &api_flush_resources;
    out_api->was_device_reset          = &api_was_device_reset;
    out_api->register_device_callbacks = &api_register_device_callbacks;
    out_api->resize                    = &api_resize;
    out_api->set_windowed_mode         = &api_set_windowed_mode;
    out_api->set_gamma                 = &api_set_gamma;
    out_api->update_frame              = &api_update_frame;
    out_api->begin_scene               = &api_begin_scene;
    out_api->end_scene                 = &api_end_scene;
    out_api->present                   = &api_present;
    out_api->present_to_window         = &api_present_to_window;
    out_api->lock_back_buffer          = &api_lock_back_buffer;
    out_api->unlock_back_buffer        = &api_unlock_back_buffer;
    out_api->screenshot                = &api_screenshot;

    // 2. Static & Dynamic Vertex / Index / Storage Buffers
    out_api->create_buffer       = &api_create_buffer;
    out_api->destroy_buffer      = &api_destroy_buffer;
    out_api->map_buffer          = &api_map_buffer;
    out_api->unmap_buffer        = &api_unmap_buffer;
    out_api->upload_buffer       = &api_upload_buffer;
    out_api->create_vertex_decl  = &api_create_vertex_decl;
    out_api->destroy_vertex_decl = &api_destroy_vertex_decl;
    out_api->bind_vertex_decl    = &api_bind_vertex_decl;
    out_api->bind_vertex_streams = &api_bind_vertex_streams;
    out_api->bind_index_buffer   = &api_bind_index_buffer;

    // 3. Textures, Cubemaps, Volume Textures & Render Targets
    out_api->create_texture                = &api_create_texture;
    out_api->destroy_texture               = &api_destroy_texture;
    out_api->upload_texture                = &api_upload_texture;
    out_api->set_render_targets            = &api_set_render_targets;
    out_api->copy_render_target_to_texture = &api_copy_render_target_to_texture;
    out_api->set_global_texture            = &api_set_global_texture;
    out_api->release_all_global_textures   = &api_release_all_global_textures;
    out_api->set_mouse_cursor              = &api_set_mouse_cursor;
    out_api->show_mouse_cursor             = &api_show_mouse_cursor;

    // 4. Shaders & PBR / CSHD Materials
    out_api->create_shader    = &api_create_shader;
    out_api->destroy_shader   = &api_destroy_shader;
    out_api->create_material  = &api_create_material;
    out_api->update_material  = &api_update_material;
    out_api->destroy_material = &api_destroy_material;
    out_api->bind_material    = &api_bind_material;

    // 5. Render Phases, Raster State, Camera, Object Context & Lights
    out_api->begin_phase            = &api_begin_phase;
    out_api->end_phase              = &api_end_phase;
    out_api->set_fill_mode          = &api_set_fill_mode;
    out_api->set_cull_mode          = &api_set_cull_mode;
    out_api->set_viewport           = &api_set_viewport;
    out_api->set_scissor            = &api_set_scissor;
    out_api->clear_viewport         = &api_clear_viewport;
    out_api->set_point_sprite_state = &api_set_point_sprite_state;
    out_api->set_camera             = &api_set_camera;
    out_api->set_fog                = &api_set_fog;
    out_api->set_object_context     = &api_set_object_context;
    out_api->set_lights             = &api_set_lights;
    out_api->set_vs_user_constant   = &api_set_vs_user_constant;
    out_api->set_ps_user_constants  = &api_set_ps_user_constants;
    out_api->set_bloom_enabled      = &api_set_bloom_enabled;
    out_api->set_antialias_enabled  = &api_set_antialias_enabled;

    // 6. Draw Calls
    out_api->draw                   = &api_draw;
    out_api->draw_indexed           = &api_draw_indexed;
    out_api->draw_indexed_instanced = &api_draw_indexed_instanced;
    out_api->draw_indexed_indirect  = &api_draw_indexed_indirect;

    // 7. Ray Tracing: BLAS / TLAS / VK_KHR_ray_query / VK_EXT_opacity_micromap
    out_api->create_opacity_micromap  = &api_create_opacity_micromap;
    out_api->destroy_opacity_micromap = &api_destroy_opacity_micromap;
    out_api->build_blas               = &api_build_blas;
    out_api->update_blas              = &api_update_blas;
    out_api->destroy_blas             = &api_destroy_blas;
    out_api->build_tlas               = &api_build_tlas;
    out_api->update_tlas              = &api_update_tlas;
    out_api->destroy_tlas             = &api_destroy_tlas;
    out_api->dispatch_ray_query_pass  = &api_dispatch_ray_query_pass;

    // 8. NRD Real-Time Denoiser
    out_api->create_denoiser   = &api_create_denoiser;
    out_api->dispatch_denoiser = &api_dispatch_denoiser;
    out_api->destroy_denoiser  = &api_destroy_denoiser;

    // 9. DLSS / FSR3 / XeSS & NVIDIA Reflex
    out_api->create_upscaler           = &api_create_upscaler;
    out_api->dispatch_upscaler         = &api_dispatch_upscaler;
    out_api->destroy_upscaler          = &api_destroy_upscaler;
    out_api->reflex_sleep              = &api_reflex_sleep;
    out_api->reflex_set_marker         = &api_reflex_set_marker;
    out_api->reflex_get_latency_report = &api_reflex_get_latency_report;

    // 10. Render Graph & GPU Timestamp Profiling / Debug Markers
    out_api->render_graph_create              = &api_render_graph_create;
    out_api->render_graph_destroy             = &api_render_graph_destroy;
    out_api->render_graph_compile_and_execute = &api_render_graph_compile_and_execute;
    out_api->marker_set                       = &api_marker_set;
    out_api->marker_begin                     = &api_marker_begin;
    out_api->marker_end                       = &api_marker_end;
    out_api->get_gpu_timestamps               = &api_get_gpu_timestamps;

    // Defensive check: ensure zero null pointers in the returned vtable
    const auto* ptrs = reinterpret_cast<const uintptr_t*>(reinterpret_cast<const uint8_t*>(out_api) + offsetof(Gl08CoreApi, verify));
    const size_t ptrCount = (sizeof(Gl08CoreApi) - offsetof(Gl08CoreApi, verify)) / sizeof(uintptr_t);
    for (size_t i = 0; i < ptrCount; ++i)
    {
        if (ptrs[i] == 0u)
        {
            setLastError("gl08_core_get_api(): internal error — unset function pointer in Gl08CoreApi");
            return GL08_ERR_INTERNAL;
        }
    }

    setLastError("");
    return GL08_OK;
}

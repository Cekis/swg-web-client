#pragma once

#ifndef GL08_CORE_BUILDING_DLL
#define GL08_CORE_BUILDING_DLL 1
#endif

#ifndef VK_NO_PROTOTYPES
#define VK_NO_PROTOTYPES 1
#endif

#if defined(_WIN32) && !defined(VK_USE_PLATFORM_WIN32_KHR)
#define VK_USE_PLATFORM_WIN32_KHR 1
#endif

#include "../../Gl08Abi/gl08_c_abi.h"
#include "d3d9_to_spirv_bridge.hpp"
#include "vk_bindless.hpp"
#include "vk_device.hpp"
#include "vk_features_frame_driver.hpp"
#include "vk_pbr_materials.hpp"
#include "vk_pso_cache.hpp"
#include "vk_render_graph.hpp"
#include "vk_rt_frame_driver.hpp"

#include <array>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <deque>
#include <memory>
#include <mutex>
#include <span>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace swg::nextgen::gl08
{

// ---------------------------------------------------------------------------
// Thread-safe last-error reporting
// ---------------------------------------------------------------------------

void setLastError(std::string_view message) noexcept;
std::string getLastError() noexcept;

// ---------------------------------------------------------------------------
// Supplementary Vulkan 1.3 device entry points (VK_NO_PROTOTYPES-safe)
//
// vk_device.hpp intentionally keeps a compact dispatch table. Extra core
// memory/buffer/image/draw/ray-tracing entry points needed by gl08_core_api.cpp
// are resolved dynamically through vkGetDeviceProcAddr so winevulkan
// (vulkan-1.dll) and native libvulkan.so.1 work identically without static
// loader imports or edits to vk_device.*.
// ---------------------------------------------------------------------------

struct ExtraVulkanProcs
{
    // Physical device / instance helper
    PFN_vkGetPhysicalDeviceMemoryProperties vkGetPhysicalDeviceMemoryProperties = nullptr;

    // Memory & buffer
    PFN_vkCreateBuffer vkCreateBuffer = nullptr;
    PFN_vkDestroyBuffer vkDestroyBuffer = nullptr;
    PFN_vkGetBufferMemoryRequirements vkGetBufferMemoryRequirements = nullptr;
    PFN_vkBindBufferMemory vkBindBufferMemory = nullptr;
    PFN_vkAllocateMemory vkAllocateMemory = nullptr;
    PFN_vkFreeMemory vkFreeMemory = nullptr;
    PFN_vkMapMemory vkMapMemory = nullptr;
    PFN_vkUnmapMemory vkUnmapMemory = nullptr;
    PFN_vkFlushMappedMemoryRanges vkFlushMappedMemoryRanges = nullptr;
    PFN_vkInvalidateMappedMemoryRanges vkInvalidateMappedMemoryRanges = nullptr;

    // Image & sampler
    PFN_vkCreateImage vkCreateImage = nullptr;
    PFN_vkDestroyImage vkDestroyImage = nullptr;
    PFN_vkGetImageMemoryRequirements vkGetImageMemoryRequirements = nullptr;
    PFN_vkBindImageMemory vkBindImageMemory = nullptr;
    PFN_vkCreateSampler vkCreateSampler = nullptr;
    PFN_vkDestroySampler vkDestroySampler = nullptr;

    // Transfer & render commands
    PFN_vkCmdCopyBuffer vkCmdCopyBuffer = nullptr;
    PFN_vkCmdCopyBufferToImage vkCmdCopyBufferToImage = nullptr;
    PFN_vkCmdCopyImageToBuffer vkCmdCopyImageToBuffer = nullptr;
    PFN_vkCmdCopyImage vkCmdCopyImage = nullptr;
    PFN_vkCmdBlitImage vkCmdBlitImage = nullptr;
    PFN_vkCmdBindPipeline vkCmdBindPipeline = nullptr;
    PFN_vkCmdBindDescriptorSets vkCmdBindDescriptorSets = nullptr;
    PFN_vkCmdBindVertexBuffers vkCmdBindVertexBuffers = nullptr;
    PFN_vkCmdBindIndexBuffer vkCmdBindIndexBuffer = nullptr;
    PFN_vkCmdSetViewport vkCmdSetViewport = nullptr;
    PFN_vkCmdSetScissor vkCmdSetScissor = nullptr;
    PFN_vkCmdSetLineWidth vkCmdSetLineWidth = nullptr;
    PFN_vkCmdClearAttachments vkCmdClearAttachments = nullptr;
    PFN_vkCmdClearColorImage vkCmdClearColorImage = nullptr;
    PFN_vkCmdPushConstants vkCmdPushConstants = nullptr;
    PFN_vkCmdDraw vkCmdDraw = nullptr;
    PFN_vkCmdDrawIndexed vkCmdDrawIndexed = nullptr;
    PFN_vkCmdDrawIndexedIndirect vkCmdDrawIndexedIndirect = nullptr;

    // Optional RT / OMM helpers not present in VulkanDispatch
    PFN_vkGetMicromapBuildSizesEXT vkGetMicromapBuildSizesEXT = nullptr;
    PFN_vkCmdCopyAccelerationStructureKHR vkCmdCopyAccelerationStructureKHR = nullptr;

    void load(const VulkanDispatch& base, VkDevice device) noexcept
    {
        vkGetPhysicalDeviceMemoryProperties = base.vkGetPhysicalDeviceMemoryProperties;
        if (!base.vkGetDeviceProcAddr || device == VK_NULL_HANDLE)
            return;

        auto loadFn = [&](auto& outFn, const char* name) noexcept {
            using Fn = std::remove_reference_t<decltype(outFn)>;
            outFn = reinterpret_cast<Fn>(base.vkGetDeviceProcAddr(device, name));
        };

        loadFn(vkCreateBuffer, "vkCreateBuffer");
        loadFn(vkDestroyBuffer, "vkDestroyBuffer");
        loadFn(vkGetBufferMemoryRequirements, "vkGetBufferMemoryRequirements");
        loadFn(vkBindBufferMemory, "vkBindBufferMemory");
        loadFn(vkAllocateMemory, "vkAllocateMemory");
        loadFn(vkFreeMemory, "vkFreeMemory");
        loadFn(vkMapMemory, "vkMapMemory");
        loadFn(vkUnmapMemory, "vkUnmapMemory");
        loadFn(vkFlushMappedMemoryRanges, "vkFlushMappedMemoryRanges");
        loadFn(vkInvalidateMappedMemoryRanges, "vkInvalidateMappedMemoryRanges");

        loadFn(vkCreateImage, "vkCreateImage");
        loadFn(vkDestroyImage, "vkDestroyImage");
        loadFn(vkGetImageMemoryRequirements, "vkGetImageMemoryRequirements");
        loadFn(vkBindImageMemory, "vkBindImageMemory");
        loadFn(vkCreateSampler, "vkCreateSampler");
        loadFn(vkDestroySampler, "vkDestroySampler");

        loadFn(vkCmdCopyBuffer, "vkCmdCopyBuffer");
        loadFn(vkCmdCopyBufferToImage, "vkCmdCopyBufferToImage");
        loadFn(vkCmdCopyImageToBuffer, "vkCmdCopyImageToBuffer");
        loadFn(vkCmdCopyImage, "vkCmdCopyImage");
        loadFn(vkCmdBlitImage, "vkCmdBlitImage");
        loadFn(vkCmdBindPipeline, "vkCmdBindPipeline");
        loadFn(vkCmdBindDescriptorSets, "vkCmdBindDescriptorSets");
        loadFn(vkCmdBindVertexBuffers, "vkCmdBindVertexBuffers");
        loadFn(vkCmdBindIndexBuffer, "vkCmdBindIndexBuffer");
        loadFn(vkCmdSetViewport, "vkCmdSetViewport");
        loadFn(vkCmdSetScissor, "vkCmdSetScissor");
        loadFn(vkCmdSetLineWidth, "vkCmdSetLineWidth");
        loadFn(vkCmdClearAttachments, "vkCmdClearAttachments");
        loadFn(vkCmdClearColorImage, "vkCmdClearColorImage");
        loadFn(vkCmdPushConstants, "vkCmdPushConstants");
        loadFn(vkCmdDraw, "vkCmdDraw");
        loadFn(vkCmdDrawIndexed, "vkCmdDrawIndexed");
        loadFn(vkCmdDrawIndexedIndirect, "vkCmdDrawIndexedIndirect");

        loadFn(vkGetMicromapBuildSizesEXT, "vkGetMicromapBuildSizesEXT");
        loadFn(vkCmdCopyAccelerationStructureKHR, "vkCmdCopyAccelerationStructureKHR");
    }

    [[nodiscard]] bool hasBufferOps() const noexcept
    {
        return vkCreateBuffer && vkDestroyBuffer && vkGetBufferMemoryRequirements &&
               vkBindBufferMemory && vkAllocateMemory && vkFreeMemory;
    }

    [[nodiscard]] bool hasImageOps() const noexcept
    {
        return vkCreateImage && vkDestroyImage && vkGetImageMemoryRequirements &&
               vkBindImageMemory && vkAllocateMemory && vkFreeMemory;
    }
};

// ---------------------------------------------------------------------------
// Tracked feature flags & extension summary
// ---------------------------------------------------------------------------

struct FeatureToggles
{
    bool rayTracingRequested = false;
    bool rayTracingActive = false;
    bool opacityMicromapRequested = false;
    bool opacityMicromapActive = false;
    bool nrdRequested = false;
    bool nrdActive = false;
    bool upscalerActive = false;
    bool atmosphereEnabled = true;
    bool particlesEnabled = true;
    bool clusteredLightingEnabled = true;
    bool bloomEnabled = false;
    bool antialiasEnabled = false;
    bool reflexRequested = false;
    bool reflexActive = false;
};

struct ExtensionSupportReport
{
    bool khrDynamicRendering = false;
    bool khrSynchronization2 = false;
    bool extDescriptorIndexing = false;
    bool khrBufferDeviceAddress = false;
    bool khrAccelerationStructure = false;
    bool khrRayQuery = false;
    bool extOpacityMicromap = false;
    bool khrFragmentShadingRate = false;
};

// ---------------------------------------------------------------------------
// Resource records (opaque 64-bit handles -> entries)
// ---------------------------------------------------------------------------

struct BufferResource
{
    VkBuffer buffer = VK_NULL_HANDLE;
    VkDeviceMemory memory = VK_NULL_HANDLE;
    VkDeviceSize size = 0;
    VkDeviceAddress deviceAddress = 0;
    VkBufferUsageFlags usage = 0;
    VkMemoryPropertyFlags memFlags = 0;
    Gl08BufferType type = GL08_BUFFER_VERTEX_STATIC;
    uint32_t strideBytes = 0;
    bool cpuWritable = false;
    void* mappedPtr = nullptr;
    uint64_t mappedOffset = 0;
    uint64_t mappedSize = 0;
    BindlessBufferHandle bindlessHandle{};
};

struct TextureResource
{
    VkImage image = VK_NULL_HANDLE;
    VkDeviceMemory memory = VK_NULL_HANDLE;
    VkImageView view = VK_NULL_HANDLE;
    VkFormat format = VK_FORMAT_UNDEFINED;
    VkImageType imageType = VK_IMAGE_TYPE_2D;
    VkImageAspectFlags aspect = VK_IMAGE_ASPECT_COLOR_BIT;
    VkImageUsageFlags usage = 0;
    VkImageLayout currentLayout = VK_IMAGE_LAYOUT_UNDEFINED;
    uint32_t width = 1;
    uint32_t height = 1;
    uint32_t depth = 1;
    uint32_t mipLevels = 1;
    uint32_t arrayLayers = 1;
    uint32_t flags = 0;
    Gl08TextureDimension dimension = GL08_TEX_2D;
    Gl08TextureFormat gl08Format = GL08_FMT_ARGB_8888;
    VkSampleCountFlagBits samples = VK_SAMPLE_COUNT_1_BIT;
    BindlessTextureHandle bindlessSampled{};
    BindlessStorageImageHandle bindlessStorage{};
};

struct VertexDeclResource
{
    std::vector<Gl08VertexElement> elements;
};

struct ShaderResource
{
    Gl08ShaderStage stage = GL08_STAGE_VERTEX;
    Gl08ShaderBytecodeKind bytecodeKind = GL08_BYTECODE_SPIRV;
    uint64_t spirvKey = 0;
    VkShaderModule module = VK_NULL_HANDLE;
    std::string entryPoint = "main";
    std::string debugName;
};

struct MaterialResource
{
    Gl08MaterialDesc desc{};
    std::string shaderTemplatePath;
    uint32_t albedoBindlessIdx = kInvalidBindlessIndex;
    uint32_t normalBindlessIdx = kInvalidBindlessIndex;
    uint32_t ormBindlessIdx = kInvalidBindlessIndex;
    uint32_t emissiveBindlessIdx = kInvalidBindlessIndex;
    uint32_t detailNormalBindlessIdx = kInvalidBindlessIndex;
    uint32_t subsurfaceBindlessIdx = kInvalidBindlessIndex;
};

struct OmmResource
{
    VkMicromapEXT micromap = VK_NULL_HANDLE;
    VkBuffer buffer = VK_NULL_HANDLE;
    VkDeviceMemory memory = VK_NULL_HANDLE;
    Gl08OmmFormat format = GL08_OMM_FORMAT_2_STATE;
    uint32_t subdivisionLevel = 0;
    uint32_t triangleCount = 0;
};

struct BlasResource
{
    VkAccelerationStructureKHR handle = VK_NULL_HANDLE;
    VkBuffer buffer = VK_NULL_HANDLE;
    VkDeviceMemory memory = VK_NULL_HANDLE;
    VkDeviceAddress deviceAddress = 0;
    bool isOpaque = true;
    bool allowUpdate = false;
    uint32_t vertexCount = 0;
    uint32_t indexCount = 0;
    Gl08OmmHandle ommHandle = GL08_INVALID_HANDLE;
};

struct TlasResource
{
    VkAccelerationStructureKHR handle = VK_NULL_HANDLE;
    VkBuffer buffer = VK_NULL_HANDLE;
    VkDeviceMemory memory = VK_NULL_HANDLE;
    VkBuffer instanceBuffer = VK_NULL_HANDLE;
    VkDeviceMemory instanceMemory = VK_NULL_HANDLE;
    VkDeviceAddress deviceAddress = 0;
    uint32_t instanceCount = 0;
};

struct DenoiserResource
{
    Gl08DenoiserInitDesc initDesc{};
    bool active = false;
};

struct UpscalerResource
{
    Gl08UpscalerInitDesc initDesc{};
    bool active = false;
};

struct RenderGraphResource
{
    std::unique_ptr<RenderGraph> graph;
    bool compiled = false;
};

// Deferred GPU resource destruction entry (reclaimed once retireFrame + framesInFlight have passed)
struct RetiredGpuObject
{
    uint64_t retireFrame = 0;
    VkBuffer buffer = VK_NULL_HANDLE;
    VkImage image = VK_NULL_HANDLE;
    VkImageView imageView = VK_NULL_HANDLE;
    VkDeviceMemory memory = VK_NULL_HANDLE;
    VkAccelerationStructureKHR accelStruct = VK_NULL_HANDLE;
    VkMicromapEXT micromap = VK_NULL_HANDLE;
    VkSampler sampler = VK_NULL_HANDLE;
};

// ---------------------------------------------------------------------------
// Active frame & dynamic rendering state
// ---------------------------------------------------------------------------

struct ActiveFrameState
{
    bool inScene = false;
    bool renderingActive = false;
    bool inPhase[GL08_PHASE_COUNT]{};
    Gl08RenderPhase currentPhase = GL08_PHASE_PRE_FRAME;
    uint32_t frameIndex = 0;
    uint32_t swapchainImageIndex = 0;
    VkCommandBuffer graphicsCmd = VK_NULL_HANDLE;
    VkCommandBuffer computeCmd = VK_NULL_HANDLE;
    VkCommandBuffer transferCmd = VK_NULL_HANDLE;
    bool swapchainTransitionedToColor = false;

    // Last bound raster & draw state
    Gl08FillMode fillMode = GL08_FILL_SOLID;
    Gl08CullMode cullMode = GL08_CULL_CCW;
    VkViewport viewport{0.0f, 0.0f, 1280.0f, 720.0f, 0.0f, 1.0f};
    bool scissorEnabled = false;
    Gl08Rect scissorRect{0, 0, 1280, 720};
    Gl08VertexDeclHandle boundVertexDecl = GL08_INVALID_HANDLE;
    std::array<Gl08VertexStreamBinding, GL08_MAX_VERTEX_STREAMS> boundVertexStreams{};
    uint32_t boundVertexStreamCount = 0;
    Gl08BufferHandle boundIndexBuffer = GL08_INVALID_HANDLE;
    uint64_t boundIndexOffset = 0;
    Gl08IndexFormat boundIndexFormat = GL08_INDEX_U16;
    Gl08MaterialHandle boundMaterial = GL08_INVALID_HANDLE;
    int32_t boundMaterialPass = 0;
    Gl08ShaderHandle boundVertexShader = GL08_INVALID_HANDLE;
    Gl08ShaderHandle boundPixelShader = GL08_INVALID_HANDLE;
    VkPipeline lastBoundGraphicsPipeline = VK_NULL_HANDLE;

    // Active render targets (empty = swapchain backbuffer)
    std::array<Gl08TextureHandle, GL08_MAX_MRT_TARGETS> colorTargets{};
    std::array<Gl08CubeFace, GL08_MAX_MRT_TARGETS> colorCubeFaces{};
    std::array<uint32_t, GL08_MAX_MRT_TARGETS> colorMipLevels{};
    uint32_t colorTargetCount = 0;
    Gl08TextureHandle depthTarget = GL08_INVALID_HANDLE;

    // Scene parameters
    Gl08CameraState camera{};
    Gl08FogState fog{};
    Gl08ObjectContext objectCtx{};
    std::vector<Gl08LightDesc> lights;
    std::array<Gl08Vec4, 256> vsUserConstants{};
    std::vector<Gl08Vec4> psUserConstants;
    float pointSize = 1.0f;
    float pointMinSize = 1.0f;
    float pointMaxSize = 64.0f;
    bool pointScaleEnable = false;
    bool pointSpriteEnable = false;
    float pointScaleA = 1.0f;
    float pointScaleB = 0.0f;
    float pointScaleC = 0.0f;

    // Pending clear (applied on vkCmdBeginRendering if not yet rendering)
    bool pendingClearColor = false;
    bool pendingClearDepth = false;
    bool pendingClearStencil = false;
    uint32_t pendingClearColorArgb = 0;
    float pendingClearDepthVal = 0.0f;
    uint32_t pendingClearStencilVal = 0;

    // Backbuffer CPU lock staging
    BufferResource backbufferReadback{};
    bool backbufferLocked = false;

    // Frame timing & debug labels
    float elapsedSeconds = 0.0f;
    uint32_t frameBeginTsSlot = UINT32_MAX;
    uint32_t frameEndTsSlot = UINT32_MAX;
    uint32_t debugLabelDepth = 0;
};

struct ReflexTimingState
{
    uint64_t lastFrameId = 0;
    uint64_t simStartUs = 0;
    uint64_t simEndUs = 0;
    uint64_t renderSubmitStartUs = 0;
    uint64_t renderSubmitEndUs = 0;
    uint64_t presentStartUs = 0;
    uint64_t presentEndUs = 0;
    uint64_t gpuRenderTimeUs = 0;
};

// ---------------------------------------------------------------------------
// Complete per-device state owned by gl08_core
// ---------------------------------------------------------------------------

struct Gl08DeviceState
{
    std::mutex mutex;

    VkDeviceContext deviceCtx;
    ExtraVulkanProcs extraVk;
    VkBindlessManager bindless;
    VkPsoCache psoCache;
    VkRtFrameDriver rtDriver;
    VkFeaturesFrameDriver featuresDriver;

    Gl08DeviceCaps cachedCaps{};
    ExtensionSupportReport extReport{};
    FeatureToggles features{};
    ActiveFrameState frame{};
    ReflexTimingState reflex{};

    // Device configuration & callbacks
    Gl08InstallDesc installDesc{};
    Gl08SimpleCallbackFn onLost = nullptr;
    Gl08SimpleCallbackFn onRestored = nullptr;
    void* deviceCbUserData = nullptr;
    Gl08LogCallbackFn onLog = nullptr;
    void* logUserData = nullptr;
    std::atomic<bool> deviceReset{false};
    bool windowed = true;
    float brightness = 0.0f;
    float contrast = 1.0f;
    float gamma = 1.0f;

    // Default sampler registered in bindless table
    VkSampler defaultLinearSampler = VK_NULL_HANDLE;
    BindlessSamplerHandle defaultLinearSamplerBindless{};

    // PBR material sidecar (W4-33) & GPU SSBO registered in bindless binding 3
    VkPbrMaterials pbrMaterials;
    PbrSsboBuffer pbrMaterialSsbo{};
    BindlessBufferHandle pbrMaterialSsboBindless{};
    std::string pbrMaterialSourcePath;
    std::vector<PbrMaterialGpuEntry> pbrGpuTable;

    // Default graphics pipeline layout (bindless set 0 when active + 128B push-constant range)
    VkPipelineLayout defaultPipelineLayout = VK_NULL_HANDLE;

    // Immediate upload command pool/fence
    VkCommandPool immediateCmdPool = VK_NULL_HANDLE;
    VkCommandBuffer immediateCmdBuf = VK_NULL_HANDLE;
    VkFence immediateFence = VK_NULL_HANDLE;

    // Cursor & global textures
    Gl08TextureHandle cursorTexture = GL08_INVALID_HANDLE;
    int32_t cursorHotspotX = 0;
    int32_t cursorHotspotY = 0;
    bool cursorVisible = true;
    std::unordered_map<uint32_t, Gl08TextureHandle> globalTextures;

    // Resource handle maps (0 is always GL08_INVALID_HANDLE)
    uint64_t nextHandle = 1u;
    std::unordered_map<Gl08BufferHandle, BufferResource> buffers;
    std::unordered_map<Gl08TextureHandle, TextureResource> textures;
    std::unordered_map<Gl08VertexDeclHandle, VertexDeclResource> vertexDecls;
    std::unordered_map<Gl08ShaderHandle, ShaderResource> shaders;
    std::unordered_map<Gl08MaterialHandle, MaterialResource> materials;
    std::unordered_map<Gl08OmmHandle, OmmResource> omms;
    std::unordered_map<Gl08BlasHandle, BlasResource> blases;
    std::unordered_map<Gl08TlasHandle, TlasResource> tlases;
    std::unordered_map<Gl08DenoiserHandle, DenoiserResource> denoisers;
    std::unordered_map<Gl08UpscalerHandle, UpscalerResource> upscalers;
    std::unordered_map<Gl08RenderGraphHandle, RenderGraphResource> renderGraphs;

    // Deferred GPU object retirement
    std::deque<RetiredGpuObject> retiredObjects;

    // Cached GPU timestamp results from completed frames
    std::vector<Gl08GpuTimestampEntry> lastGpuTimestamps;

    // Monotonic timestamp helper (µs)
    static uint64_t nowMicroseconds() noexcept
    {
        const auto now = std::chrono::steady_clock::now().time_since_epoch();
        return static_cast<uint64_t>(std::chrono::duration_cast<std::chrono::microseconds>(now).count());
    }

    uint64_t allocateHandle() noexcept { return nextHandle++; }

    void emitLog(int32_t level, std::string_view msg) const noexcept
    {
        if (onLog)
        {
            std::string owned(msg);
            onLog(level, owned.c_str(), logUserData);
        }
    }

    void destroyRetiredImmediate(const RetiredGpuObject& obj) noexcept
    {
        const auto& base = deviceCtx.dispatch();
        VkDevice dev = deviceCtx.device();
        if (dev == VK_NULL_HANDLE)
            return;
        if (obj.accelStruct != VK_NULL_HANDLE && base.vkDestroyAccelerationStructureKHR)
            base.vkDestroyAccelerationStructureKHR(dev, obj.accelStruct, nullptr);
        if (obj.micromap != VK_NULL_HANDLE && base.vkDestroyMicromapEXT)
            base.vkDestroyMicromapEXT(dev, obj.micromap, nullptr);
        if (obj.imageView != VK_NULL_HANDLE && base.vkDestroyImageView)
            base.vkDestroyImageView(dev, obj.imageView, nullptr);
        if (obj.image != VK_NULL_HANDLE && extraVk.vkDestroyImage)
            extraVk.vkDestroyImage(dev, obj.image, nullptr);
        if (obj.buffer != VK_NULL_HANDLE && extraVk.vkDestroyBuffer)
            extraVk.vkDestroyBuffer(dev, obj.buffer, nullptr);
        if (obj.sampler != VK_NULL_HANDLE && extraVk.vkDestroySampler)
            extraVk.vkDestroySampler(dev, obj.sampler, nullptr);
        if (obj.memory != VK_NULL_HANDLE && extraVk.vkFreeMemory)
            extraVk.vkFreeMemory(dev, obj.memory, nullptr);
    }

    void flushRetiredUpTo(uint64_t completedFrame, bool forceAll = false) noexcept
    {
        while (!retiredObjects.empty())
        {
            const RetiredGpuObject& front = retiredObjects.front();
            if (!forceAll && front.retireFrame > completedFrame)
                break;
            destroyRetiredImmediate(front);
            retiredObjects.pop_front();
        }
    }

    void shutdown() noexcept
    {
        std::lock_guard<std::mutex> lock(mutex);
        VkDevice dev = deviceCtx.device();
        const auto& base = deviceCtx.dispatch();

        if (dev != VK_NULL_HANDLE)
            deviceCtx.waitIdle();

        // 1. Render graphs & high-level feature wrappers
        renderGraphs.clear();
        upscalers.clear();
        denoisers.clear();

        // 2. Ray-tracing acceleration structures & OMMs
        for (auto& [h, tlas] : tlases)
        {
            (void)h;
            if (dev != VK_NULL_HANDLE)
            {
                if (tlas.handle != VK_NULL_HANDLE && base.vkDestroyAccelerationStructureKHR)
                    base.vkDestroyAccelerationStructureKHR(dev, tlas.handle, nullptr);
                if (tlas.instanceBuffer != VK_NULL_HANDLE && extraVk.vkDestroyBuffer)
                    extraVk.vkDestroyBuffer(dev, tlas.instanceBuffer, nullptr);
                if (tlas.instanceMemory != VK_NULL_HANDLE && extraVk.vkFreeMemory)
                    extraVk.vkFreeMemory(dev, tlas.instanceMemory, nullptr);
                if (tlas.buffer != VK_NULL_HANDLE && extraVk.vkDestroyBuffer)
                    extraVk.vkDestroyBuffer(dev, tlas.buffer, nullptr);
                if (tlas.memory != VK_NULL_HANDLE && extraVk.vkFreeMemory)
                    extraVk.vkFreeMemory(dev, tlas.memory, nullptr);
            }
        }
        tlases.clear();

        for (auto& [h, blas] : blases)
        {
            (void)h;
            if (dev != VK_NULL_HANDLE)
            {
                if (blas.handle != VK_NULL_HANDLE && base.vkDestroyAccelerationStructureKHR)
                    base.vkDestroyAccelerationStructureKHR(dev, blas.handle, nullptr);
                if (blas.buffer != VK_NULL_HANDLE && extraVk.vkDestroyBuffer)
                    extraVk.vkDestroyBuffer(dev, blas.buffer, nullptr);
                if (blas.memory != VK_NULL_HANDLE && extraVk.vkFreeMemory)
                    extraVk.vkFreeMemory(dev, blas.memory, nullptr);
            }
        }
        blases.clear();

        for (auto& [h, omm] : omms)
        {
            (void)h;
            if (dev != VK_NULL_HANDLE)
            {
                if (omm.micromap != VK_NULL_HANDLE && base.vkDestroyMicromapEXT)
                    base.vkDestroyMicromapEXT(dev, omm.micromap, nullptr);
                if (omm.buffer != VK_NULL_HANDLE && extraVk.vkDestroyBuffer)
                    extraVk.vkDestroyBuffer(dev, omm.buffer, nullptr);
                if (omm.memory != VK_NULL_HANDLE && extraVk.vkFreeMemory)
                    extraVk.vkFreeMemory(dev, omm.memory, nullptr);
            }
        }
        omms.clear();

        // 3. Materials, shaders, vertex decls
        materials.clear();
        shaders.clear(); // VkShaderModule lifetimes are owned by VkPsoCache
        vertexDecls.clear();
        globalTextures.clear();

        // 4. Backbuffer readback staging buffer
        if (frame.backbufferReadback.buffer != VK_NULL_HANDLE && dev != VK_NULL_HANDLE)
        {
            if (frame.backbufferReadback.mappedPtr && extraVk.vkUnmapMemory)
                extraVk.vkUnmapMemory(dev, frame.backbufferReadback.memory);
            if (extraVk.vkDestroyBuffer)
                extraVk.vkDestroyBuffer(dev, frame.backbufferReadback.buffer, nullptr);
            if (extraVk.vkFreeMemory)
                extraVk.vkFreeMemory(dev, frame.backbufferReadback.memory, nullptr);
            frame.backbufferReadback = {};
        }

        // 5. Default sampler
        if (defaultLinearSampler != VK_NULL_HANDLE)
        {
            if (defaultLinearSamplerBindless.isValid() && bindless.isInitialized())
                bindless.unregisterSampler(defaultLinearSamplerBindless, deviceCtx.frameNumber());
            if (dev != VK_NULL_HANDLE && extraVk.vkDestroySampler)
                extraVk.vkDestroySampler(dev, defaultLinearSampler, nullptr);
            defaultLinearSampler = VK_NULL_HANDLE;
            defaultLinearSamplerBindless = {};
        }

        // 6. Textures
        for (auto& [h, tex] : textures)
        {
            (void)h;
            if (tex.bindlessSampled.isValid() && bindless.isInitialized())
                bindless.unregisterSampledImage(tex.bindlessSampled, deviceCtx.frameNumber());
            if (tex.bindlessStorage.isValid() && bindless.isInitialized())
                bindless.unregisterStorageImage(tex.bindlessStorage, deviceCtx.frameNumber());
            if (dev != VK_NULL_HANDLE)
            {
                if (tex.view != VK_NULL_HANDLE && base.vkDestroyImageView)
                    base.vkDestroyImageView(dev, tex.view, nullptr);
                if (tex.image != VK_NULL_HANDLE && extraVk.vkDestroyImage)
                    extraVk.vkDestroyImage(dev, tex.image, nullptr);
                if (tex.memory != VK_NULL_HANDLE && extraVk.vkFreeMemory)
                    extraVk.vkFreeMemory(dev, tex.memory, nullptr);
            }
        }
        textures.clear();

        // 7. Buffers
        for (auto& [h, buf] : buffers)
        {
            (void)h;
            if (buf.bindlessHandle.isValid() && bindless.isInitialized())
                bindless.unregisterStorageBuffer(buf.bindlessHandle, deviceCtx.frameNumber());
            if (dev != VK_NULL_HANDLE)
            {
                if (buf.mappedPtr && extraVk.vkUnmapMemory)
                    extraVk.vkUnmapMemory(dev, buf.memory);
                if (buf.buffer != VK_NULL_HANDLE && extraVk.vkDestroyBuffer)
                    extraVk.vkDestroyBuffer(dev, buf.buffer, nullptr);
                if (buf.memory != VK_NULL_HANDLE && extraVk.vkFreeMemory)
                    extraVk.vkFreeMemory(dev, buf.memory, nullptr);
            }
        }
        buffers.clear();

        // 8. Deferred destruction queue
        flushRetiredUpTo(UINT64_MAX, true);

        // 9. Immediate upload command resources
        if (dev != VK_NULL_HANDLE)
        {
            if (immediateFence != VK_NULL_HANDLE && base.vkDestroyFence)
            {
                base.vkDestroyFence(dev, immediateFence, nullptr);
                immediateFence = VK_NULL_HANDLE;
            }
            if (immediateCmdPool != VK_NULL_HANDLE && base.vkDestroyCommandPool)
            {
                base.vkDestroyCommandPool(dev, immediateCmdPool, nullptr);
                immediateCmdPool = VK_NULL_HANDLE;
                immediateCmdBuf = VK_NULL_HANDLE;
            }
        }

        // 10. Subsystems in reverse initialization order
        featuresDriver.shutdown();
        rtDriver.shutdown();
        psoCache.shutdown();
        if (dev != VK_NULL_HANDLE && defaultPipelineLayout != VK_NULL_HANDLE && base.vkDestroyPipelineLayout)
        {
            base.vkDestroyPipelineLayout(dev, defaultPipelineLayout, nullptr);
            defaultPipelineLayout = VK_NULL_HANDLE;
        }
        // Release PBR material SSBO before bindless & device shutdown
        if (pbrMaterialSsboBindless.isValid() && bindless.isInitialized())
        {
            bindless.unregisterStorageBuffer(pbrMaterialSsboBindless, deviceCtx.frameNumber());
            pbrMaterialSsboBindless = {};
        }
        if (pbrMaterialSsbo.isValid())
        {
            VkPbrMaterials::destroySsbo(base, dev, pbrMaterialSsbo);
        }
        pbrGpuTable.clear();
        pbrMaterialSourcePath.clear();
        pbrMaterials.clear();

        bindless.shutdown();
        deviceCtx.shutdown();

        frame = {};
        lastGpuTimestamps.clear();
    }
};

} // namespace swg::nextgen::gl08

#pragma once

#include "vk_device.hpp"

#include <cstdint>
#include <functional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace swg::nextgen::gl08
{

inline constexpr uint32_t kInvalidRgHandle = UINT32_MAX;

struct RgTextureHandle
{
    uint32_t index = kInvalidRgHandle;
    [[nodiscard]] bool isValid() const noexcept { return index != kInvalidRgHandle; }
    bool operator==(const RgTextureHandle&) const noexcept = default;
};

struct RgBufferHandle
{
    uint32_t index = kInvalidRgHandle;
    [[nodiscard]] bool isValid() const noexcept { return index != kInvalidRgHandle; }
    bool operator==(const RgBufferHandle&) const noexcept = default;
};

enum class RgQueueType : uint8_t
{
    Graphics,
    AsyncCompute,
    Transfer
};

enum class RgAccessType : uint8_t
{
    Read,
    Write,
    ReadWrite
};

struct RgTextureDesc
{
    std::string name;
    uint32_t width = 1;
    uint32_t height = 1;
    uint32_t depth = 1;
    uint32_t mipLevels = 1;
    uint32_t arrayLayers = 1;
    VkFormat format = VK_FORMAT_R8G8B8A8_UNORM;
    VkSampleCountFlagBits samples = VK_SAMPLE_COUNT_1_BIT;
    VkImageUsageFlags usage = 0;
    VkImageAspectFlags aspect = VK_IMAGE_ASPECT_COLOR_BIT;
    VkDeviceSize estimatedSizeBytes = 0; // 0 = auto-estimate from format & dims
    uint32_t alignment = 65536;
    uint32_t aliasClass = 0; // 0 = auto-derived from aspect/samples

    // External (imported) image fields
    bool isExternal = false;
    VkImage externalImage = VK_NULL_HANDLE;
    VkImageView externalView = VK_NULL_HANDLE;
    VkImageLayout initialLayout = VK_IMAGE_LAYOUT_UNDEFINED;
    VkPipelineStageFlags2 initialStage = VK_PIPELINE_STAGE_2_NONE;
    VkAccessFlags2 initialAccess = VK_ACCESS_2_NONE;
    VkImageLayout finalLayout = VK_IMAGE_LAYOUT_UNDEFINED;
    VkPipelineStageFlags2 finalStage = VK_PIPELINE_STAGE_2_NONE;
    VkAccessFlags2 finalAccess = VK_ACCESS_2_NONE;
};

struct RgBufferDesc
{
    std::string name;
    VkDeviceSize size = 0;
    VkBufferUsageFlags usage = 0;
    uint32_t alignment = 256;
    uint32_t aliasClass = 0;

    bool isExternal = false;
    VkBuffer externalBuffer = VK_NULL_HANDLE;
    VkPipelineStageFlags2 initialStage = VK_PIPELINE_STAGE_2_NONE;
    VkAccessFlags2 initialAccess = VK_ACCESS_2_NONE;
    VkPipelineStageFlags2 finalStage = VK_PIPELINE_STAGE_2_NONE;
    VkAccessFlags2 finalAccess = VK_ACCESS_2_NONE;
};

struct RgTextureAccess
{
    RgTextureHandle handle{};
    RgAccessType accessType = RgAccessType::Read;
    VkPipelineStageFlags2 stage = VK_PIPELINE_STAGE_2_NONE;
    VkAccessFlags2 access = VK_ACCESS_2_NONE;
    VkImageLayout layout = VK_IMAGE_LAYOUT_GENERAL;
    VkImageSubresourceRange subresource{VK_IMAGE_ASPECT_COLOR_BIT, 0, VK_REMAINING_MIP_LEVELS, 0, VK_REMAINING_ARRAY_LAYERS};
};

struct RgBufferAccess
{
    RgBufferHandle handle{};
    RgAccessType accessType = RgAccessType::Read;
    VkPipelineStageFlags2 stage = VK_PIPELINE_STAGE_2_NONE;
    VkAccessFlags2 access = VK_ACCESS_2_NONE;
    VkDeviceSize offset = 0;
    VkDeviceSize size = VK_WHOLE_SIZE;
};

struct RgFallbackSrcSync
{
    VkPipelineStageFlags2 srcStage = VK_PIPELINE_STAGE_2_NONE;
    VkAccessFlags2 srcAccess = VK_ACCESS_2_NONE;
};

struct RgPassBarrierSet
{
    std::vector<VkMemoryBarrier2> memoryBarriers;
    std::vector<VkImageMemoryBarrier2> imageBarriers;
    std::vector<VkBufferMemoryBarrier2> bufferBarriers;

    [[nodiscard]] bool empty() const noexcept
    {
        return memoryBarriers.empty() && imageBarriers.empty() && bufferBarriers.empty();
    }
};

struct RgSemaphoreHandoff
{
    uint32_t producerPassIndex = kInvalidRgHandle;
    uint32_t consumerPassIndex = kInvalidRgHandle;
    RgQueueType producerQueue = RgQueueType::Graphics;
    RgQueueType consumerQueue = RgQueueType::AsyncCompute;
    uint64_t timelineValue = 0;
    VkPipelineStageFlags2 signalStage = VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT;
    VkPipelineStageFlags2 waitStage = VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT;
};

struct RgAliasSlot
{
    uint32_t slotIndex = 0;
    bool isTexture = true;
    uint32_t aliasClass = 0;
    VkDeviceSize sizeBytes = 0;
    uint32_t alignment = 0;
    std::vector<uint32_t> resourceIndices;
    std::vector<std::pair<uint32_t, uint32_t>> lifetimeIntervals; // [firstOrderPos, lastOrderPos]
};

struct RgPassTimingScope
{
    uint32_t passIndex = kInvalidRgHandle;
    std::string passName;
    RgQueueType queueType = RgQueueType::Graphics;
    uint32_t beginSlot = UINT32_MAX;
    uint32_t endSlot = UINT32_MAX;
    double durationMs = 0.0;
};

struct RgExecutionBatch
{
    RgQueueType queueType = RgQueueType::Graphics;
    std::vector<uint32_t> passIndices;
    std::vector<RgSemaphoreHandoff> waits;
    std::vector<RgSemaphoreHandoff> signals;
};

struct RgCompiledStats
{
    uint32_t totalPasses = 0;
    uint32_t activePasses = 0;
    uint32_t culledPasses = 0;
    uint32_t totalImageBarriers = 0;
    uint32_t totalBufferBarriers = 0;
    uint32_t crossQueueHandoffs = 0;
    uint32_t executionBatches = 0;
    uint32_t transientAliasSlots = 0;
    VkDeviceSize unaliasedTransientBytes = 0;
    VkDeviceSize aliasedTransientBytes = 0;
    VkDeviceSize estimatedMemorySavedBytes = 0;
    bool hasCycle = false;
    std::string errorMessage;
};

class RenderGraph;
struct RgPassContext;

using RgPassExecuteFn = std::function<void(const RgPassContext&)>;

struct RgPassData
{
    std::string name;
    RgQueueType queueType = RgQueueType::Graphics;
    bool sideEffect = false;
    bool culled = false;
    std::vector<RgTextureAccess> textureAccesses;
    std::vector<RgBufferAccess> bufferAccesses;
    RgPassExecuteFn executeFn;
    RgPassBarrierSet preBarriers;
    std::vector<uint32_t> preImageBarrierResources;
    std::vector<uint32_t> preBufferBarrierResources;
    std::vector<RgFallbackSrcSync> preImageBarrierFallbackSrc;
    std::vector<RgFallbackSrcSync> preBufferBarrierFallbackSrc;
    RgPassBarrierSet postReleaseBarriers;
    std::vector<uint32_t> postReleaseImageBarrierResources;
    std::vector<uint32_t> postReleaseBufferBarrierResources;
    std::vector<uint32_t> dependencies; // producer pass indices
    std::vector<uint32_t> dependents;   // consumer pass indices
    uint32_t topoPosition = UINT32_MAX;
};

struct RgPassContext
{
    VkCommandBuffer cmd = VK_NULL_HANDLE;
    const VulkanDispatch* dispatch = nullptr;
    const RenderGraph* graph = nullptr;
    uint32_t frameIndex = 0;
    uint32_t passIndex = kInvalidRgHandle;
    RgQueueType queueType = RgQueueType::Graphics;

    [[nodiscard]] VkImage resolveImage(RgTextureHandle handle) const noexcept;
    [[nodiscard]] VkImageView resolveImageView(RgTextureHandle handle) const noexcept;
    [[nodiscard]] VkBuffer resolveBuffer(RgBufferHandle handle) const noexcept;
};

struct RgResourceEntry
{
    bool isTexture = true;
    RgTextureDesc texDesc{};
    RgBufferDesc bufDesc{};
    VkImage resolvedImage = VK_NULL_HANDLE;
    VkImageView resolvedView = VK_NULL_HANDLE;
    VkBuffer resolvedBuffer = VK_NULL_HANDLE;
    uint32_t aliasSlotIndex = kInvalidRgHandle;
    uint32_t firstUsePos = UINT32_MAX;
    uint32_t lastUsePos = 0;
    bool usedByActivePass = false;
};

class RgPassBuilder
{
public:
    RgPassBuilder& readTexture(
        RgTextureHandle handle,
        VkPipelineStageFlags2 stage,
        VkAccessFlags2 access,
        VkImageLayout layout,
        VkImageSubresourceRange subresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, VK_REMAINING_MIP_LEVELS, 0, VK_REMAINING_ARRAY_LAYERS});
    RgPassBuilder& writeTexture(
        RgTextureHandle handle,
        VkPipelineStageFlags2 stage,
        VkAccessFlags2 access,
        VkImageLayout layout,
        VkImageSubresourceRange subresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, VK_REMAINING_MIP_LEVELS, 0, VK_REMAINING_ARRAY_LAYERS});
    RgPassBuilder& readWriteTexture(
        RgTextureHandle handle,
        VkPipelineStageFlags2 stage,
        VkAccessFlags2 access,
        VkImageLayout layout,
        VkImageSubresourceRange subresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, VK_REMAINING_MIP_LEVELS, 0, VK_REMAINING_ARRAY_LAYERS});

    RgPassBuilder& readBuffer(
        RgBufferHandle handle,
        VkPipelineStageFlags2 stage,
        VkAccessFlags2 access,
        VkDeviceSize offset = 0,
        VkDeviceSize size = VK_WHOLE_SIZE);
    RgPassBuilder& writeBuffer(
        RgBufferHandle handle,
        VkPipelineStageFlags2 stage,
        VkAccessFlags2 access,
        VkDeviceSize offset = 0,
        VkDeviceSize size = VK_WHOLE_SIZE);
    RgPassBuilder& readWriteBuffer(
        RgBufferHandle handle,
        VkPipelineStageFlags2 stage,
        VkAccessFlags2 access,
        VkDeviceSize offset = 0,
        VkDeviceSize size = VK_WHOLE_SIZE);

    RgPassBuilder& setSideEffect(bool value = true);
    RgPassBuilder& setQueue(RgQueueType queue);

private:
    friend class RenderGraph;
    explicit RgPassBuilder(RgPassData& pass) : m_pass(pass) {}
    RgPassData& m_pass;
};

struct RgCompileOptions
{
    bool enableDeadPassCulling = true;
    bool enableTransientAliasing = true;
    bool enableAsyncComputeSplitting = true;
    uint32_t graphicsQueueFamily = 0;
    uint32_t computeQueueFamily = 0;
    uint32_t transferQueueFamily = 0;
};

struct RgExecuteCallbacks
{
    // Optional hooks to obtain physical VkImage/VkImageView/VkBuffer for transient alias slots before execute.
    std::function<void(const RgAliasSlot&)> prepareAliasSlot;
};

class RenderGraph
{
public:
    RenderGraph() = default;
    ~RenderGraph() = default;

    RenderGraph(const RenderGraph&) = delete;
    RenderGraph& operator=(const RenderGraph&) = delete;

    void reset();

    [[nodiscard]] RgTextureHandle createTransientTexture(const RgTextureDesc& desc);
    [[nodiscard]] RgTextureHandle importTexture(const RgTextureDesc& desc, VkImage image, VkImageView view = VK_NULL_HANDLE);
    [[nodiscard]] RgBufferHandle createTransientBuffer(const RgBufferDesc& desc);
    [[nodiscard]] RgBufferHandle importBuffer(const RgBufferDesc& desc, VkBuffer buffer);

    void bindExternalTexture(RgTextureHandle handle, VkImage image, VkImageView view = VK_NULL_HANDLE);
    void bindExternalBuffer(RgBufferHandle handle, VkBuffer buffer);

    uint32_t addPass(
        std::string_view name,
        RgQueueType queueType,
        const std::function<void(RgPassBuilder&)>& setupFn,
        RgPassExecuteFn executeFn);

    bool compile(const RgCompileOptions& options = {});

    // Records all passes in the selected batch (or single graphics command buffer when no dedicated async queue).
    bool executeSingleCommandBuffer(
        const VulkanDispatch& dispatch,
        VkCommandBuffer cmd,
        TimestampQueryPool* timestamps,
        uint32_t frameIndex,
        bool emitDebugLabels = false,
        const RgExecuteCallbacks& callbacks = {});

    // Records each ExecutionBatch into its corresponding queue command buffer and emits timeline semaphore infos.
    bool executeBatches(
        VkDeviceContext& deviceCtx,
        uint32_t frameIndex,
        VkSemaphore timelineSemaphore,
        uint64_t baseTimelineValue,
        std::vector<VkSemaphoreSubmitInfo>& outGraphicsWaits,
        std::vector<VkSemaphoreSubmitInfo>& outGraphicsSignals,
        bool emitDebugLabels = false,
        const RgExecuteCallbacks& callbacks = {});

    std::vector<RgPassTimingScope> collectPassTimings(
        const VulkanDispatch& dispatch,
        VkDevice device,
        const TimestampQueryPool& timestamps,
        uint32_t frameIndex);

    [[nodiscard]] VkImage resolveImage(RgTextureHandle handle) const noexcept;
    [[nodiscard]] VkImageView resolveImageView(RgTextureHandle handle) const noexcept;
    [[nodiscard]] VkBuffer resolveBuffer(RgBufferHandle handle) const noexcept;

    [[nodiscard]] const RgCompiledStats& stats() const noexcept { return m_stats; }
    [[nodiscard]] std::span<const uint32_t> sortedPasses() const noexcept { return m_sortedPasses; }
    [[nodiscard]] const RgPassBarrierSet& passBarriers(uint32_t passIndex) const noexcept;
    [[nodiscard]] const RgPassBarrierSet& epilogueBarriers() const noexcept { return m_epilogueBarriers; }
    [[nodiscard]] std::span<const RgAliasSlot> aliasSlots() const noexcept { return m_aliasSlots; }
    [[nodiscard]] std::span<const RgSemaphoreHandoff> crossQueueHandoffs() const noexcept { return m_handoffs; }
    [[nodiscard]] std::span<const RgExecutionBatch> executionBatches() const noexcept { return m_batches; }
    [[nodiscard]] std::string_view passName(uint32_t passIndex) const noexcept;

    [[nodiscard]] std::string dumpSummary() const;
    [[nodiscard]] std::string dumpDot() const;

private:
    friend class RgPassBuilder;
    friend struct RgPassContext;

    uint32_t queueFamilyFor(RgQueueType queue, const RgCompileOptions& opts) const noexcept;
    static VkDeviceSize estimateTextureBytes(const RgTextureDesc& desc) noexcept;
    static uint32_t deriveTextureAliasClass(const RgTextureDesc& desc) noexcept;

    std::vector<RgResourceEntry> m_resources;
    std::vector<RgPassData> m_passes;
    std::vector<uint32_t> m_sortedPasses;
    std::vector<RgAliasSlot> m_aliasSlots;
    std::vector<RgSemaphoreHandoff> m_handoffs;
    std::vector<RgExecutionBatch> m_batches;
    std::vector<RgPassTimingScope> m_frameTimings;
    RgPassBarrierSet m_epilogueBarriers;
    std::vector<uint32_t> m_epilogueImageBarrierResources;
    std::vector<uint32_t> m_epilogueBufferBarrierResources;
    RgPassBarrierSet m_emptyBarriers;
    RgCompiledStats m_stats{};
    bool m_compiled = false;
};

} // namespace swg::nextgen::gl08

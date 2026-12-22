#include "vk_render_graph.hpp"

#include <algorithm>
#include <limits>
#include <queue>
#include <sstream>
#include <unordered_set>

namespace swg::nextgen::gl08
{
namespace
{

constexpr bool isWriteAccess(RgAccessType type) noexcept
{
    return type == RgAccessType::Write || type == RgAccessType::ReadWrite;
}

constexpr const char* queueTypeName(RgQueueType q) noexcept
{
    switch (q)
    {
    case RgQueueType::Graphics: return "Graphics";
    case RgQueueType::AsyncCompute: return "AsyncCompute";
    case RgQueueType::Transfer: return "Transfer";
    }
    return "Unknown";
}

constexpr uint32_t bytesPerPixelApprox(VkFormat fmt) noexcept
{
    switch (fmt)
    {
    case VK_FORMAT_R8_UNORM:
    case VK_FORMAT_R8_UINT:
    case VK_FORMAT_S8_UINT:
        return 1;
    case VK_FORMAT_R16_SFLOAT:
    case VK_FORMAT_R16_UNORM:
    case VK_FORMAT_R8G8_UNORM:
    case VK_FORMAT_D16_UNORM:
        return 2;
    case VK_FORMAT_R8G8B8A8_UNORM:
    case VK_FORMAT_R8G8B8A8_SRGB:
    case VK_FORMAT_B8G8R8A8_UNORM:
    case VK_FORMAT_B8G8R8A8_SRGB:
    case VK_FORMAT_A2B10G10R10_UNORM_PACK32:
    case VK_FORMAT_B10G11R11_UFLOAT_PACK32:
    case VK_FORMAT_R32_SFLOAT:
    case VK_FORMAT_D32_SFLOAT:
    case VK_FORMAT_D24_UNORM_S8_UINT:
        return 4;
    case VK_FORMAT_R16G16B16A16_SFLOAT:
    case VK_FORMAT_R16G16B16A16_UNORM:
    case VK_FORMAT_R32G32_SFLOAT:
    case VK_FORMAT_D32_SFLOAT_S8_UINT:
        return 8;
    case VK_FORMAT_R32G32B32A32_SFLOAT:
        return 16;
    default:
        return 4;
    }
}

void emitBarrierSet(const VulkanDispatch& dispatch, VkCommandBuffer cmd, const RgPassBarrierSet& set)
{
    if (set.empty() || !dispatch.vkCmdPipelineBarrier2)
        return;

    VkDependencyInfo dep{};
    dep.sType = VK_STRUCTURE_TYPE_DEPENDENCY_INFO;
    dep.memoryBarrierCount = static_cast<uint32_t>(set.memoryBarriers.size());
    dep.pMemoryBarriers = set.memoryBarriers.empty() ? nullptr : set.memoryBarriers.data();
    dep.bufferMemoryBarrierCount = static_cast<uint32_t>(set.bufferBarriers.size());
    dep.pBufferMemoryBarriers = set.bufferBarriers.empty() ? nullptr : set.bufferBarriers.data();
    dep.imageMemoryBarrierCount = static_cast<uint32_t>(set.imageBarriers.size());
    dep.pImageMemoryBarriers = set.imageBarriers.empty() ? nullptr : set.imageBarriers.data();
    dispatch.vkCmdPipelineBarrier2(cmd, &dep);
}

RgPassBarrierSet resolveBarrierSetHandles(
    const RenderGraph& graph,
    const RgPassBarrierSet& src,
    const std::vector<uint32_t>& imageResources,
    const std::vector<uint32_t>& bufferResources,
    bool forceSingleQueue = false,
    const std::vector<RgFallbackSrcSync>* imageFallbackSrc = nullptr,
    const std::vector<RgFallbackSrcSync>* bufferFallbackSrc = nullptr)
{
    RgPassBarrierSet resolved = src;
    for (size_t bi = 0; bi < resolved.imageBarriers.size(); ++bi)
    {
        auto& b = resolved.imageBarriers[bi];
        if (b.image == VK_NULL_HANDLE && bi < imageResources.size())
            b.image = graph.resolveImage(RgTextureHandle{imageResources[bi]});
        if (forceSingleQueue && b.srcQueueFamilyIndex != b.dstQueueFamilyIndex)
        {
            b.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
            b.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
            if (imageFallbackSrc && bi < imageFallbackSrc->size())
            {
                b.srcStageMask = (*imageFallbackSrc)[bi].srcStage;
                b.srcAccessMask = (*imageFallbackSrc)[bi].srcAccess;
            }
        }
    }
    for (size_t bi = 0; bi < resolved.bufferBarriers.size(); ++bi)
    {
        auto& b = resolved.bufferBarriers[bi];
        if (b.buffer == VK_NULL_HANDLE && bi < bufferResources.size())
            b.buffer = graph.resolveBuffer(RgBufferHandle{bufferResources[bi]});
        if (forceSingleQueue && b.srcQueueFamilyIndex != b.dstQueueFamilyIndex)
        {
            b.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
            b.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
            if (bufferFallbackSrc && bi < bufferFallbackSrc->size())
            {
                b.srcStageMask = (*bufferFallbackSrc)[bi].srcStage;
                b.srcAccessMask = (*bufferFallbackSrc)[bi].srcAccess;
            }
        }
    }
    return resolved;
}

void addUniqueEdge(RgPassData& producer, RgPassData& consumer, uint32_t producerIdx, uint32_t consumerIdx)
{
    if (producerIdx == consumerIdx)
        return;
    if (std::find(consumer.dependencies.begin(), consumer.dependencies.end(), producerIdx) == consumer.dependencies.end())
        consumer.dependencies.push_back(producerIdx);
    if (std::find(producer.dependents.begin(), producer.dependents.end(), consumerIdx) == producer.dependents.end())
        producer.dependents.push_back(consumerIdx);
}

} // namespace

// ---------------------------------------------------------------------------
// RgPassContext
// ---------------------------------------------------------------------------

VkImage RgPassContext::resolveImage(RgTextureHandle handle) const noexcept
{
    return graph ? graph->resolveImage(handle) : VK_NULL_HANDLE;
}

VkImageView RgPassContext::resolveImageView(RgTextureHandle handle) const noexcept
{
    return graph ? graph->resolveImageView(handle) : VK_NULL_HANDLE;
}

VkBuffer RgPassContext::resolveBuffer(RgBufferHandle handle) const noexcept
{
    return graph ? graph->resolveBuffer(handle) : VK_NULL_HANDLE;
}

// ---------------------------------------------------------------------------
// RgPassBuilder
// ---------------------------------------------------------------------------

RgPassBuilder& RgPassBuilder::readTexture(
    RgTextureHandle handle,
    VkPipelineStageFlags2 stage,
    VkAccessFlags2 access,
    VkImageLayout layout,
    VkImageSubresourceRange subresource)
{
    if (handle.isValid())
        m_pass.textureAccesses.push_back({handle, RgAccessType::Read, stage, access, layout, subresource});
    return *this;
}

RgPassBuilder& RgPassBuilder::writeTexture(
    RgTextureHandle handle,
    VkPipelineStageFlags2 stage,
    VkAccessFlags2 access,
    VkImageLayout layout,
    VkImageSubresourceRange subresource)
{
    if (handle.isValid())
        m_pass.textureAccesses.push_back({handle, RgAccessType::Write, stage, access, layout, subresource});
    return *this;
}

RgPassBuilder& RgPassBuilder::readWriteTexture(
    RgTextureHandle handle,
    VkPipelineStageFlags2 stage,
    VkAccessFlags2 access,
    VkImageLayout layout,
    VkImageSubresourceRange subresource)
{
    if (handle.isValid())
        m_pass.textureAccesses.push_back({handle, RgAccessType::ReadWrite, stage, access, layout, subresource});
    return *this;
}

RgPassBuilder& RgPassBuilder::readBuffer(
    RgBufferHandle handle,
    VkPipelineStageFlags2 stage,
    VkAccessFlags2 access,
    VkDeviceSize offset,
    VkDeviceSize size)
{
    if (handle.isValid())
        m_pass.bufferAccesses.push_back({handle, RgAccessType::Read, stage, access, offset, size});
    return *this;
}

RgPassBuilder& RgPassBuilder::writeBuffer(
    RgBufferHandle handle,
    VkPipelineStageFlags2 stage,
    VkAccessFlags2 access,
    VkDeviceSize offset,
    VkDeviceSize size)
{
    if (handle.isValid())
        m_pass.bufferAccesses.push_back({handle, RgAccessType::Write, stage, access, offset, size});
    return *this;
}

RgPassBuilder& RgPassBuilder::readWriteBuffer(
    RgBufferHandle handle,
    VkPipelineStageFlags2 stage,
    VkAccessFlags2 access,
    VkDeviceSize offset,
    VkDeviceSize size)
{
    if (handle.isValid())
        m_pass.bufferAccesses.push_back({handle, RgAccessType::ReadWrite, stage, access, offset, size});
    return *this;
}

RgPassBuilder& RgPassBuilder::setSideEffect(bool value)
{
    m_pass.sideEffect = value;
    return *this;
}

RgPassBuilder& RgPassBuilder::setQueue(RgQueueType queue)
{
    m_pass.queueType = queue;
    return *this;
}

// ---------------------------------------------------------------------------
// RenderGraph
// ---------------------------------------------------------------------------

void RenderGraph::reset()
{
    m_resources.clear();
    m_passes.clear();
    m_sortedPasses.clear();
    m_aliasSlots.clear();
    m_handoffs.clear();
    m_batches.clear();
    m_frameTimings.clear();
    m_epilogueBarriers.memoryBarriers.clear();
    m_epilogueBarriers.imageBarriers.clear();
    m_epilogueBarriers.bufferBarriers.clear();
    m_epilogueImageBarrierResources.clear();
    m_epilogueBufferBarrierResources.clear();
    m_stats = {};
    m_compiled = false;
}

uint32_t RenderGraph::queueFamilyFor(RgQueueType queue, const RgCompileOptions& opts) const noexcept
{
    switch (queue)
    {
    case RgQueueType::Graphics: return opts.graphicsQueueFamily;
    case RgQueueType::AsyncCompute: return opts.computeQueueFamily;
    case RgQueueType::Transfer: return opts.transferQueueFamily;
    }
    return opts.graphicsQueueFamily;
}

VkDeviceSize RenderGraph::estimateTextureBytes(const RgTextureDesc& desc) noexcept
{
    if (desc.estimatedSizeBytes > 0)
        return desc.estimatedSizeBytes;

    const VkDeviceSize bpp = bytesPerPixelApprox(desc.format);
    VkDeviceSize base = static_cast<VkDeviceSize>(std::max(1u, desc.width)) *
                        static_cast<VkDeviceSize>(std::max(1u, desc.height)) *
                        static_cast<VkDeviceSize>(std::max(1u, desc.depth)) *
                        static_cast<VkDeviceSize>(std::max(1u, desc.arrayLayers)) *
                        static_cast<VkDeviceSize>(std::max(1u, static_cast<uint32_t>(desc.samples))) *
                        bpp;
    if (desc.mipLevels > 1)
        base = (base * 4) / 3; // mip pyramid approximation
    const VkDeviceSize align = std::max<VkDeviceSize>(1, desc.alignment);
    return ((base + align - 1) / align) * align;
}

uint32_t RenderGraph::deriveTextureAliasClass(const RgTextureDesc& desc) noexcept
{
    if (desc.aliasClass != 0)
        return desc.aliasClass;

    // Separate color vs depth/stencil and multisampled vs single-sampled memory classes.
    uint32_t cls = 1u;
    if (desc.aspect & (VK_IMAGE_ASPECT_DEPTH_BIT | VK_IMAGE_ASPECT_STENCIL_BIT))
        cls |= 0x10u;
    if (desc.samples != VK_SAMPLE_COUNT_1_BIT)
        cls |= 0x20u;
    return cls;
}

RgTextureHandle RenderGraph::createTransientTexture(const RgTextureDesc& desc)
{
    RgResourceEntry entry{};
    entry.isTexture = true;
    entry.texDesc = desc;
    entry.texDesc.isExternal = false;
    entry.texDesc.estimatedSizeBytes = estimateTextureBytes(entry.texDesc);
    entry.texDesc.aliasClass = deriveTextureAliasClass(entry.texDesc);
    const uint32_t idx = static_cast<uint32_t>(m_resources.size());
    m_resources.push_back(std::move(entry));
    return RgTextureHandle{idx};
}

RgTextureHandle RenderGraph::importTexture(const RgTextureDesc& desc, VkImage image, VkImageView view)
{
    RgResourceEntry entry{};
    entry.isTexture = true;
    entry.texDesc = desc;
    entry.texDesc.isExternal = true;
    entry.texDesc.externalImage = image;
    entry.texDesc.externalView = view;
    entry.resolvedImage = image;
    entry.resolvedView = view;
    const uint32_t idx = static_cast<uint32_t>(m_resources.size());
    m_resources.push_back(std::move(entry));
    return RgTextureHandle{idx};
}

RgBufferHandle RenderGraph::createTransientBuffer(const RgBufferDesc& desc)
{
    RgResourceEntry entry{};
    entry.isTexture = false;
    entry.bufDesc = desc;
    entry.bufDesc.isExternal = false;
    const uint32_t idx = static_cast<uint32_t>(m_resources.size());
    m_resources.push_back(std::move(entry));
    return RgBufferHandle{idx};
}

RgBufferHandle RenderGraph::importBuffer(const RgBufferDesc& desc, VkBuffer buffer)
{
    RgResourceEntry entry{};
    entry.isTexture = false;
    entry.bufDesc = desc;
    entry.bufDesc.isExternal = true;
    entry.bufDesc.externalBuffer = buffer;
    entry.resolvedBuffer = buffer;
    const uint32_t idx = static_cast<uint32_t>(m_resources.size());
    m_resources.push_back(std::move(entry));
    return RgBufferHandle{idx};
}

void RenderGraph::bindExternalTexture(RgTextureHandle handle, VkImage image, VkImageView view)
{
    if (handle.index < m_resources.size() && m_resources[handle.index].isTexture)
    {
        auto& entry = m_resources[handle.index];
        entry.texDesc.externalImage = image;
        entry.texDesc.externalView = view;
        entry.resolvedImage = image;
        entry.resolvedView = view;
    }
}

void RenderGraph::bindExternalBuffer(RgBufferHandle handle, VkBuffer buffer)
{
    if (handle.index < m_resources.size() && !m_resources[handle.index].isTexture)
    {
        auto& entry = m_resources[handle.index];
        entry.bufDesc.externalBuffer = buffer;
        entry.resolvedBuffer = buffer;
    }
}

uint32_t RenderGraph::addPass(
    std::string_view name,
    RgQueueType queueType,
    const std::function<void(RgPassBuilder&)>& setupFn,
    RgPassExecuteFn executeFn)
{
    RgPassData pass{};
    pass.name = std::string(name);
    pass.queueType = queueType;
    pass.executeFn = std::move(executeFn);

    if (setupFn)
    {
        RgPassBuilder builder(pass);
        setupFn(builder);
    }

    const uint32_t idx = static_cast<uint32_t>(m_passes.size());
    m_passes.push_back(std::move(pass));
    m_compiled = false;
    return idx;
}

bool RenderGraph::compile(const RgCompileOptions& options)
{
    m_sortedPasses.clear();
    m_aliasSlots.clear();
    m_handoffs.clear();
    m_batches.clear();
    m_epilogueBarriers.memoryBarriers.clear();
    m_epilogueBarriers.imageBarriers.clear();
    m_epilogueBarriers.bufferBarriers.clear();
    m_epilogueImageBarrierResources.clear();
    m_epilogueBufferBarrierResources.clear();
    m_stats = {};
    m_stats.totalPasses = static_cast<uint32_t>(m_passes.size());
    m_compiled = false;

    for (auto& res : m_resources)
    {
        res.aliasSlotIndex = kInvalidRgHandle;
        res.firstUsePos = UINT32_MAX;
        res.lastUsePos = 0;
        res.usedByActivePass = false;
    }

    for (auto& pass : m_passes)
    {
        pass.culled = false;
        pass.dependencies.clear();
        pass.dependents.clear();
        pass.preBarriers.memoryBarriers.clear();
        pass.preBarriers.imageBarriers.clear();
        pass.preBarriers.bufferBarriers.clear();
        pass.preImageBarrierResources.clear();
        pass.preBufferBarrierResources.clear();
        pass.preImageBarrierFallbackSrc.clear();
        pass.preBufferBarrierFallbackSrc.clear();
        pass.postReleaseBarriers.memoryBarriers.clear();
        pass.postReleaseBarriers.imageBarriers.clear();
        pass.postReleaseBarriers.bufferBarriers.clear();
        pass.postReleaseImageBarrierResources.clear();
        pass.postReleaseBufferBarrierResources.clear();
        pass.topoPosition = UINT32_MAX;
    }

    // 1. Build resource hazard DAG (RAW, WAR, WAW) in declared pass order.
    struct ResourceTrack
    {
        uint32_t lastWriter = kInvalidRgHandle;
        std::vector<uint32_t> readersSinceWrite;
    };
    std::vector<ResourceTrack> tracks(m_resources.size());

    auto registerAccess = [&](uint32_t resIdx, uint32_t passIdx, RgAccessType type)
    {
        if (resIdx >= tracks.size())
            return;
        auto& track = tracks[resIdx];
        if (isWriteAccess(type))
        {
            if (track.lastWriter != kInvalidRgHandle)
                addUniqueEdge(m_passes[track.lastWriter], m_passes[passIdx], track.lastWriter, passIdx);
            for (uint32_t r : track.readersSinceWrite)
                addUniqueEdge(m_passes[r], m_passes[passIdx], r, passIdx);
            track.readersSinceWrite.clear();
            track.lastWriter = passIdx;
        }
        else
        {
            if (track.lastWriter != kInvalidRgHandle)
                addUniqueEdge(m_passes[track.lastWriter], m_passes[passIdx], track.lastWriter, passIdx);
            track.readersSinceWrite.push_back(passIdx);
        }
    };

    for (uint32_t pi = 0; pi < m_passes.size(); ++pi)
    {
        const auto& pass = m_passes[pi];
        for (const auto& ta : pass.textureAccesses)
            registerAccess(ta.handle.index, pi, ta.accessType);
        for (const auto& ba : pass.bufferAccesses)
            registerAccess(ba.handle.index, pi, ba.accessType);
    }

    // 2. Dead-pass culling (reverse reachability from side-effect & external-write passes).
    if (options.enableDeadPassCulling)
    {
        std::vector<bool> keep(m_passes.size(), false);
        std::queue<uint32_t> q;

        for (uint32_t pi = 0; pi < m_passes.size(); ++pi)
        {
            const auto& pass = m_passes[pi];
            bool touchesExternalWrite = pass.sideEffect;
            if (!touchesExternalWrite)
            {
                for (const auto& ta : pass.textureAccesses)
                {
                    if (isWriteAccess(ta.accessType) &&
                        ta.handle.index < m_resources.size() &&
                        m_resources[ta.handle.index].texDesc.isExternal)
                    {
                        touchesExternalWrite = true;
                        break;
                    }
                }
            }
            if (!touchesExternalWrite)
            {
                for (const auto& ba : pass.bufferAccesses)
                {
                    if (isWriteAccess(ba.accessType) &&
                        ba.handle.index < m_resources.size() &&
                        m_resources[ba.handle.index].bufDesc.isExternal)
                    {
                        touchesExternalWrite = true;
                        break;
                    }
                }
            }

            if (touchesExternalWrite)
            {
                keep[pi] = true;
                q.push(pi);
            }
        }

        while (!q.empty())
        {
            const uint32_t cur = q.front();
            q.pop();
            for (uint32_t dep : m_passes[cur].dependencies)
            {
                if (!keep[dep])
                {
                    keep[dep] = true;
                    q.push(dep);
                }
            }
        }

        for (uint32_t pi = 0; pi < m_passes.size(); ++pi)
        {
            m_passes[pi].culled = !keep[pi];
            if (m_passes[pi].culled)
                ++m_stats.culledPasses;
        }
    }

    // 3. Topological sort (Kahn's algorithm) preferring same-queue clustering.
    uint32_t activeCount = 0;
    std::vector<uint32_t> indegree(m_passes.size(), 0);
    for (uint32_t pi = 0; pi < m_passes.size(); ++pi)
    {
        if (m_passes[pi].culled)
            continue;
        ++activeCount;
        for (uint32_t dep : m_passes[pi].dependencies)
        {
            if (!m_passes[dep].culled)
                ++indegree[pi];
        }
    }

    std::vector<uint32_t> ready;
    ready.reserve(activeCount);
    for (uint32_t pi = 0; pi < m_passes.size(); ++pi)
    {
        if (!m_passes[pi].culled && indegree[pi] == 0)
            ready.push_back(pi);
    }

    RgQueueType lastQueue = RgQueueType::Graphics;
    while (!ready.empty())
    {
        // Pick a ready pass matching lastQueue if available (minimizes cross-queue switches), else lowest index.
        auto bestIt = ready.begin();
        for (auto it = ready.begin(); it != ready.end(); ++it)
        {
            const bool itMatches = (m_passes[*it].queueType == lastQueue);
            const bool bestMatches = (m_passes[*bestIt].queueType == lastQueue);
            if ((itMatches && !bestMatches) || (itMatches == bestMatches && *it < *bestIt))
                bestIt = it;
        }

        const uint32_t cur = *bestIt;
        ready.erase(bestIt);

        m_passes[cur].topoPosition = static_cast<uint32_t>(m_sortedPasses.size());
        m_sortedPasses.push_back(cur);
        lastQueue = m_passes[cur].queueType;

        for (uint32_t next : m_passes[cur].dependents)
        {
            if (m_passes[next].culled)
                continue;
            if (--indegree[next] == 0)
                ready.push_back(next);
        }
    }

    if (m_sortedPasses.size() != activeCount)
    {
        m_stats.hasCycle = true;
        m_stats.errorMessage = "RenderGraph cycle detected during topological sort";
        return false;
    }

    m_stats.activePasses = activeCount;

    // 4. Compute transient resource lifetimes & assign aliasing slots.
    for (uint32_t orderPos = 0; orderPos < m_sortedPasses.size(); ++orderPos)
    {
        const auto& pass = m_passes[m_sortedPasses[orderPos]];
        auto touch = [&](uint32_t resIdx)
        {
            if (resIdx >= m_resources.size())
                return;
            auto& res = m_resources[resIdx];
            res.usedByActivePass = true;
            res.firstUsePos = std::min(res.firstUsePos, orderPos);
            res.lastUsePos = std::max(res.lastUsePos, orderPos);
        };
        for (const auto& ta : pass.textureAccesses)
            touch(ta.handle.index);
        for (const auto& ba : pass.bufferAccesses)
            touch(ba.handle.index);
    }

    if (options.enableTransientAliasing)
    {
        std::vector<uint32_t> transientIndices;
        for (uint32_t ri = 0; ri < m_resources.size(); ++ri)
        {
            const auto& res = m_resources[ri];
            const bool isExternal = res.isTexture ? res.texDesc.isExternal : res.bufDesc.isExternal;
            if (!isExternal && res.usedByActivePass)
                transientIndices.push_back(ri);
        }

        std::sort(transientIndices.begin(), transientIndices.end(), [&](uint32_t a, uint32_t b) {
            if (m_resources[a].firstUsePos != m_resources[b].firstUsePos)
                return m_resources[a].firstUsePos < m_resources[b].firstUsePos;
            return m_resources[a].lastUsePos < m_resources[b].lastUsePos;
        });

        for (uint32_t ri : transientIndices)
        {
            auto& res = m_resources[ri];
            const VkDeviceSize sizeBytes = res.isTexture ? res.texDesc.estimatedSizeBytes : res.bufDesc.size;
            const uint32_t align = res.isTexture ? res.texDesc.alignment : res.bufDesc.alignment;
            const uint32_t cls = res.isTexture ? res.texDesc.aliasClass : res.bufDesc.aliasClass;

            m_stats.unaliasedTransientBytes += sizeBytes;

            uint32_t chosenSlot = kInvalidRgHandle;
            for (auto& slot : m_aliasSlots)
            {
                if (slot.isTexture != res.isTexture || slot.aliasClass != cls)
                    continue;
                bool overlaps = false;
                for (const auto& interval : slot.lifetimeIntervals)
                {
                    if (!(res.lastUsePos < interval.first || res.firstUsePos > interval.second))
                    {
                        overlaps = true;
                        break;
                    }
                }
                if (!overlaps)
                {
                    chosenSlot = slot.slotIndex;
                    break;
                }
            }

            if (chosenSlot == kInvalidRgHandle)
            {
                RgAliasSlot slot{};
                slot.slotIndex = static_cast<uint32_t>(m_aliasSlots.size());
                slot.isTexture = res.isTexture;
                slot.aliasClass = cls;
                slot.sizeBytes = sizeBytes;
                slot.alignment = align;
                slot.resourceIndices.push_back(ri);
                slot.lifetimeIntervals.emplace_back(res.firstUsePos, res.lastUsePos);
                res.aliasSlotIndex = slot.slotIndex;
                m_aliasSlots.push_back(std::move(slot));
            }
            else
            {
                auto& slot = m_aliasSlots[chosenSlot];
                slot.sizeBytes = std::max(slot.sizeBytes, sizeBytes);
                slot.alignment = std::max(slot.alignment, align);
                slot.resourceIndices.push_back(ri);
                slot.lifetimeIntervals.emplace_back(res.firstUsePos, res.lastUsePos);
                res.aliasSlotIndex = slot.slotIndex;
            }
        }

        m_stats.transientAliasSlots = static_cast<uint32_t>(m_aliasSlots.size());
        for (const auto& slot : m_aliasSlots)
            m_stats.aliasedTransientBytes += slot.sizeBytes;
        if (m_stats.unaliasedTransientBytes > m_stats.aliasedTransientBytes)
            m_stats.estimatedMemorySavedBytes = m_stats.unaliasedTransientBytes - m_stats.aliasedTransientBytes;
    }

    // 5. Generate synchronization2 barriers & cross-queue timeline semaphore handoffs.
    struct ResourceSyncState
    {
        VkPipelineStageFlags2 stage = VK_PIPELINE_STAGE_2_NONE;
        VkAccessFlags2 access = VK_ACCESS_2_NONE;
        VkImageLayout layout = VK_IMAGE_LAYOUT_UNDEFINED;
        uint32_t queueFamily = VK_QUEUE_FAMILY_IGNORED;
        uint32_t lastPassIndex = kInvalidRgHandle;
        RgQueueType lastQueue = RgQueueType::Graphics;
        bool initialized = false;
    };

    std::vector<ResourceSyncState> syncStates(m_resources.size());
    struct AliasSlotSyncState
    {
        uint32_t ownerResourceIndex = kInvalidRgHandle;
        VkPipelineStageFlags2 lastStage = VK_PIPELINE_STAGE_2_NONE;
        VkAccessFlags2 lastAccess = VK_ACCESS_2_NONE;
        uint32_t lastPassIndex = kInvalidRgHandle;
        RgQueueType lastQueue = RgQueueType::Graphics;
    };
    std::vector<AliasSlotSyncState> aliasSyncStates(m_aliasSlots.size());
    for (uint32_t ri = 0; ri < m_resources.size(); ++ri)
    {
        const auto& res = m_resources[ri];
        auto& st = syncStates[ri];
        if (res.isTexture && res.texDesc.isExternal)
        {
            st.stage = res.texDesc.initialStage;
            st.access = res.texDesc.initialAccess;
            st.layout = res.texDesc.initialLayout;
            st.queueFamily = options.graphicsQueueFamily;
            st.initialized = true;
        }
        else if (!res.isTexture && res.bufDesc.isExternal)
        {
            st.stage = res.bufDesc.initialStage;
            st.access = res.bufDesc.initialAccess;
            st.queueFamily = options.graphicsQueueFamily;
            st.initialized = true;
        }
    }

    uint64_t nextTimelineVal = 1;
    auto recordHandoff = [&](uint32_t producerPass, uint32_t consumerPass, VkPipelineStageFlags2 srcStage, VkPipelineStageFlags2 dstStage)
    {
        if (producerPass == kInvalidRgHandle || producerPass == consumerPass)
            return;
        const RgQueueType prodQ = m_passes[producerPass].queueType;
        const RgQueueType consQ = m_passes[consumerPass].queueType;
        if (prodQ == consQ)
            return;

        // Deduplicate handoff between exact same pair of passes
        for (const auto& h : m_handoffs)
        {
            if (h.producerPassIndex == producerPass && h.consumerPassIndex == consumerPass)
                return;
        }

        RgSemaphoreHandoff h{};
        h.producerPassIndex = producerPass;
        h.consumerPassIndex = consumerPass;
        h.producerQueue = prodQ;
        h.consumerQueue = consQ;
        h.timelineValue = nextTimelineVal++;
        h.signalStage = (srcStage == VK_PIPELINE_STAGE_2_NONE) ? VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT : srcStage;
        h.waitStage = (dstStage == VK_PIPELINE_STAGE_2_NONE) ? VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT : dstStage;
        m_handoffs.push_back(h);
    };

    auto recordAliasTransition = [&](uint32_t resIdx, uint32_t passIdx, RgQueueType passQueue, VkPipelineStageFlags2 dstStage)
    {
        const auto& res = m_resources[resIdx];
        if (res.aliasSlotIndex == kInvalidRgHandle || res.aliasSlotIndex >= aliasSyncStates.size())
            return;

        auto& aliasSt = aliasSyncStates[res.aliasSlotIndex];
        if (aliasSt.ownerResourceIndex != kInvalidRgHandle && aliasSt.ownerResourceIndex != resIdx)
        {
            const bool crossQueueAlias = (aliasSt.lastPassIndex != kInvalidRgHandle && aliasSt.lastQueue != passQueue);
            VkMemoryBarrier2 mb{};
            mb.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER_2;
            mb.srcStageMask = (!crossQueueAlias && aliasSt.lastStage != VK_PIPELINE_STAGE_2_NONE)
                ? aliasSt.lastStage
                : VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT;
            mb.srcAccessMask = VK_ACCESS_2_MEMORY_WRITE_BIT;
            mb.dstStageMask = (dstStage != VK_PIPELINE_STAGE_2_NONE)
                ? dstStage
                : VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT;
            mb.dstAccessMask = VK_ACCESS_2_MEMORY_READ_BIT | VK_ACCESS_2_MEMORY_WRITE_BIT;
            m_passes[passIdx].preBarriers.memoryBarriers.push_back(mb);

            if (options.enableAsyncComputeSplitting && crossQueueAlias)
            {
                recordHandoff(aliasSt.lastPassIndex, passIdx, aliasSt.lastStage, dstStage);
            }
        }
        aliasSt.ownerResourceIndex = resIdx;
        aliasSt.lastStage = dstStage;
        aliasSt.lastPassIndex = passIdx;
        aliasSt.lastQueue = passQueue;
    };

    for (uint32_t pi : m_sortedPasses)
    {
        auto& pass = m_passes[pi];
        const uint32_t curQueueFamily = queueFamilyFor(pass.queueType, options);

        // Textures
        for (const auto& ta : pass.textureAccesses)
        {
            if (ta.handle.index >= m_resources.size())
                continue;
            const auto& res = m_resources[ta.handle.index];
            auto& st = syncStates[ta.handle.index];

            recordAliasTransition(ta.handle.index, pi, pass.queueType, ta.stage);

            const bool queueTransfer = options.enableAsyncComputeSplitting &&
                                       st.initialized &&
                                       st.queueFamily != VK_QUEUE_FAMILY_IGNORED &&
                                       st.queueFamily != curQueueFamily;
            const bool layoutChanged = (st.layout != ta.layout);
            const bool writeHazard = isWriteAccess(ta.accessType) || (st.access & (
                VK_ACCESS_2_SHADER_WRITE_BIT |
                VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT |
                VK_ACCESS_2_DEPTH_STENCIL_ATTACHMENT_WRITE_BIT |
                VK_ACCESS_2_TRANSFER_WRITE_BIT |
                VK_ACCESS_2_SHADER_STORAGE_WRITE_BIT));

            if (!st.initialized || layoutChanged || writeHazard || queueTransfer)
            {
                VkImageMemoryBarrier2 acquireBarrier{};
                acquireBarrier.sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2;
                acquireBarrier.srcStageMask = queueTransfer ? VK_PIPELINE_STAGE_2_NONE : st.stage;
                acquireBarrier.srcAccessMask = queueTransfer ? VK_ACCESS_2_NONE : st.access;
                acquireBarrier.dstStageMask = ta.stage;
                acquireBarrier.dstAccessMask = ta.access;
                acquireBarrier.oldLayout = st.layout;
                acquireBarrier.newLayout = ta.layout;
                acquireBarrier.srcQueueFamilyIndex = queueTransfer ? st.queueFamily : VK_QUEUE_FAMILY_IGNORED;
                acquireBarrier.dstQueueFamilyIndex = queueTransfer ? curQueueFamily : VK_QUEUE_FAMILY_IGNORED;
                acquireBarrier.image = res.resolvedImage;
                acquireBarrier.subresourceRange = ta.subresource;

                if (queueTransfer && st.lastPassIndex != kInvalidRgHandle)
                {
                    VkImageMemoryBarrier2 releaseBarrier = acquireBarrier;
                    releaseBarrier.srcStageMask = st.stage;
                    releaseBarrier.srcAccessMask = st.access;
                    releaseBarrier.dstStageMask = VK_PIPELINE_STAGE_2_NONE;
                    releaseBarrier.dstAccessMask = VK_ACCESS_2_NONE;
                    m_passes[st.lastPassIndex].postReleaseBarriers.imageBarriers.push_back(releaseBarrier);
                    m_passes[st.lastPassIndex].postReleaseImageBarrierResources.push_back(ta.handle.index);
                    recordHandoff(st.lastPassIndex, pi, st.stage, ta.stage);
                }

                pass.preBarriers.imageBarriers.push_back(acquireBarrier);
                pass.preImageBarrierResources.push_back(ta.handle.index);
                pass.preImageBarrierFallbackSrc.push_back({st.stage, st.access});
                ++m_stats.totalImageBarriers;
            }
            else if (options.enableAsyncComputeSplitting && st.lastPassIndex != kInvalidRgHandle && st.lastQueue != pass.queueType)
            {
                recordHandoff(st.lastPassIndex, pi, st.stage, ta.stage);
            }

            st.stage = ta.stage;
            st.access = ta.access;
            st.layout = ta.layout;
            st.queueFamily = curQueueFamily;
            st.lastPassIndex = pi;
            st.lastQueue = pass.queueType;
            st.initialized = true;
            if (res.aliasSlotIndex != kInvalidRgHandle && res.aliasSlotIndex < aliasSyncStates.size())
                aliasSyncStates[res.aliasSlotIndex].lastAccess = ta.access;
        }

        // Buffers
        for (const auto& ba : pass.bufferAccesses)
        {
            if (ba.handle.index >= m_resources.size())
                continue;
            const auto& res = m_resources[ba.handle.index];
            auto& st = syncStates[ba.handle.index];

            recordAliasTransition(ba.handle.index, pi, pass.queueType, ba.stage);

            const bool queueTransfer = options.enableAsyncComputeSplitting &&
                                       st.initialized &&
                                       st.queueFamily != VK_QUEUE_FAMILY_IGNORED &&
                                       st.queueFamily != curQueueFamily;
            const bool writeHazard = isWriteAccess(ba.accessType) || (st.access & (
                VK_ACCESS_2_SHADER_WRITE_BIT |
                VK_ACCESS_2_TRANSFER_WRITE_BIT |
                VK_ACCESS_2_SHADER_STORAGE_WRITE_BIT));

            if (st.initialized && (writeHazard || queueTransfer))
            {
                VkBufferMemoryBarrier2 acquireBarrier{};
                acquireBarrier.sType = VK_STRUCTURE_TYPE_BUFFER_MEMORY_BARRIER_2;
                acquireBarrier.srcStageMask = queueTransfer ? VK_PIPELINE_STAGE_2_NONE : st.stage;
                acquireBarrier.srcAccessMask = queueTransfer ? VK_ACCESS_2_NONE : st.access;
                acquireBarrier.dstStageMask = ba.stage;
                acquireBarrier.dstAccessMask = ba.access;
                acquireBarrier.srcQueueFamilyIndex = queueTransfer ? st.queueFamily : VK_QUEUE_FAMILY_IGNORED;
                acquireBarrier.dstQueueFamilyIndex = queueTransfer ? curQueueFamily : VK_QUEUE_FAMILY_IGNORED;
                acquireBarrier.buffer = res.resolvedBuffer;
                acquireBarrier.offset = ba.offset;
                acquireBarrier.size = ba.size;

                if (queueTransfer && st.lastPassIndex != kInvalidRgHandle)
                {
                    VkBufferMemoryBarrier2 releaseBarrier = acquireBarrier;
                    releaseBarrier.srcStageMask = st.stage;
                    releaseBarrier.srcAccessMask = st.access;
                    releaseBarrier.dstStageMask = VK_PIPELINE_STAGE_2_NONE;
                    releaseBarrier.dstAccessMask = VK_ACCESS_2_NONE;
                    m_passes[st.lastPassIndex].postReleaseBarriers.bufferBarriers.push_back(releaseBarrier);
                    m_passes[st.lastPassIndex].postReleaseBufferBarrierResources.push_back(ba.handle.index);
                    recordHandoff(st.lastPassIndex, pi, st.stage, ba.stage);
                }

                pass.preBarriers.bufferBarriers.push_back(acquireBarrier);
                pass.preBufferBarrierResources.push_back(ba.handle.index);
                pass.preBufferBarrierFallbackSrc.push_back({st.stage, st.access});
                ++m_stats.totalBufferBarriers;
            }
            else if (options.enableAsyncComputeSplitting && st.lastPassIndex != kInvalidRgHandle && st.lastQueue != pass.queueType)
            {
                recordHandoff(st.lastPassIndex, pi, st.stage, ba.stage);
            }

            st.stage = ba.stage;
            st.access = ba.access;
            st.queueFamily = curQueueFamily;
            st.lastPassIndex = pi;
            st.lastQueue = pass.queueType;
            st.initialized = true;
            if (res.aliasSlotIndex != kInvalidRgHandle && res.aliasSlotIndex < aliasSyncStates.size())
                aliasSyncStates[res.aliasSlotIndex].lastAccess = ba.access;
        }
    }

    // Epilogue transitions for imported textures requesting a final layout (e.g. PRESENT_SRC_KHR).
    for (uint32_t ri = 0; ri < m_resources.size(); ++ri)
    {
        const auto& res = m_resources[ri];
        const auto& st = syncStates[ri];
        if (!res.isTexture || !res.texDesc.isExternal || !st.initialized)
            continue;
        if (res.texDesc.finalLayout != VK_IMAGE_LAYOUT_UNDEFINED && st.layout != res.texDesc.finalLayout)
        {
            VkImageMemoryBarrier2 b{};
            b.sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2;
            b.srcStageMask = st.stage;
            b.srcAccessMask = st.access;
            b.dstStageMask = res.texDesc.finalStage;
            b.dstAccessMask = res.texDesc.finalAccess;
            b.oldLayout = st.layout;
            b.newLayout = res.texDesc.finalLayout;
            b.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
            b.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
            b.image = res.resolvedImage;
            b.subresourceRange = {res.texDesc.aspect, 0, res.texDesc.mipLevels, 0, res.texDesc.arrayLayers};
            m_epilogueBarriers.imageBarriers.push_back(b);
            m_epilogueImageBarrierResources.push_back(ri);
            ++m_stats.totalImageBarriers;
        }
    }

    // 6. Partition sorted passes into contiguous ExecutionBatches per queue.
    for (uint32_t pi : m_sortedPasses)
    {
        const RgQueueType q = options.enableAsyncComputeSplitting ? m_passes[pi].queueType : RgQueueType::Graphics;
        if (m_batches.empty() || m_batches.back().queueType != q)
        {
            RgExecutionBatch batch{};
            batch.queueType = q;
            m_batches.push_back(std::move(batch));
        }
        m_batches.back().passIndices.push_back(pi);
    }

    // Attach handoff waits/signals to their batches
    for (const auto& h : m_handoffs)
    {
        for (auto& batch : m_batches)
        {
            if (std::find(batch.passIndices.begin(), batch.passIndices.end(), h.producerPassIndex) != batch.passIndices.end())
                batch.signals.push_back(h);
            if (std::find(batch.passIndices.begin(), batch.passIndices.end(), h.consumerPassIndex) != batch.passIndices.end())
                batch.waits.push_back(h);
        }
    }

    m_stats.crossQueueHandoffs = static_cast<uint32_t>(m_handoffs.size());
    m_stats.executionBatches = static_cast<uint32_t>(m_batches.size());
    m_compiled = true;
    return true;
}

bool RenderGraph::executeSingleCommandBuffer(
    const VulkanDispatch& dispatch,
    VkCommandBuffer cmd,
    TimestampQueryPool* timestamps,
    uint32_t frameIndex,
    bool emitDebugLabels,
    const RgExecuteCallbacks& callbacks)
{
    if (!m_compiled || cmd == VK_NULL_HANDLE)
        return false;

    if (callbacks.prepareAliasSlot)
    {
        for (const auto& slot : m_aliasSlots)
            callbacks.prepareAliasSlot(slot);
    }

    m_frameTimings.clear();
    m_frameTimings.reserve(m_sortedPasses.size());

    for (uint32_t pi : m_sortedPasses)
    {
        const auto& pass = m_passes[pi];
        if (emitDebugLabels && dispatch.vkCmdBeginDebugUtilsLabelEXT)
        {
            VkDebugUtilsLabelEXT label{};
            label.sType = VK_STRUCTURE_TYPE_DEBUG_UTILS_LABEL_EXT;
            label.pLabelName = pass.name.c_str();
            label.color[0] = (pass.queueType == RgQueueType::AsyncCompute) ? 0.9f : 0.2f;
            label.color[1] = 0.7f;
            label.color[2] = (pass.queueType == RgQueueType::Transfer) ? 0.3f : 1.0f;
            label.color[3] = 1.0f;
            dispatch.vkCmdBeginDebugUtilsLabelEXT(cmd, &label);
        }

        // Refresh image/buffer handles in pre-barriers and collapse QFOT barriers onto the single graphics queue.
        RgPassBarrierSet resolved = resolveBarrierSetHandles(
            *this,
            pass.preBarriers,
            pass.preImageBarrierResources,
            pass.preBufferBarrierResources,
            true,
            &pass.preImageBarrierFallbackSrc,
            &pass.preBufferBarrierFallbackSrc);

        emitBarrierSet(dispatch, cmd, resolved);

        RgPassTimingScope timing{};
        timing.passIndex = pi;
        timing.passName = pass.name;
        timing.queueType = pass.queueType;

        const bool canWriteTimestamps = (timestamps != nullptr && timestamps->handle() != VK_NULL_HANDLE);
        if (canWriteTimestamps)
        {
            timing.beginSlot = timestamps->allocateSlot(frameIndex);
            if (timing.beginSlot != UINT32_MAX)
                timestamps->writeTimestamp(dispatch, cmd, VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, frameIndex, timing.beginSlot);
        }

        if (pass.executeFn)
        {
            RgPassContext ctx{};
            ctx.cmd = cmd;
            ctx.dispatch = &dispatch;
            ctx.graph = this;
            ctx.frameIndex = frameIndex;
            ctx.passIndex = pi;
            ctx.queueType = pass.queueType;
            pass.executeFn(ctx);
        }

        if (canWriteTimestamps)
        {
            timing.endSlot = timestamps->allocateSlot(frameIndex);
            if (timing.endSlot != UINT32_MAX)
                timestamps->writeTimestamp(dispatch, cmd, VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, frameIndex, timing.endSlot);
        }

        m_frameTimings.push_back(std::move(timing));

        if (emitDebugLabels && dispatch.vkCmdEndDebugUtilsLabelEXT)
            dispatch.vkCmdEndDebugUtilsLabelEXT(cmd);
    }

    RgPassBarrierSet resolvedEpilogue = resolveBarrierSetHandles(
        *this,
        m_epilogueBarriers,
        m_epilogueImageBarrierResources,
        m_epilogueBufferBarrierResources,
        true);
    emitBarrierSet(dispatch, cmd, resolvedEpilogue);
    return true;
}

bool RenderGraph::executeBatches(
    VkDeviceContext& deviceCtx,
    uint32_t frameIndex,
    VkSemaphore timelineSemaphore,
    uint64_t baseTimelineValue,
    std::vector<VkSemaphoreSubmitInfo>& outGraphicsWaits,
    std::vector<VkSemaphoreSubmitInfo>& outGraphicsSignals,
    bool emitDebugLabels,
    const RgExecuteCallbacks& callbacks)
{
    if (!m_compiled)
        return false;

    outGraphicsWaits.clear();
    outGraphicsSignals.clear();

    const bool hasDedicatedAsync = deviceCtx.queueFamilies().hasDedicatedAsyncCompute;
    const bool hasDedicatedTransfer = deviceCtx.queueFamilies().hasDedicatedTransfer;

    // Detect interleaved multi-batch usage on the same queue (e.g. G -> C -> G); a single CB per queue
    // cannot both signal mid-CB and wait later in one vkQueueSubmit2, so fall back cleanly to graphics CB.
    bool seenGraphicsBatch = false, seenComputeBatch = false, seenTransferBatch = false;
    bool queueInterleaved = false;
    RgQueueType prevBatchQueue = RgQueueType::Graphics;
    for (size_t bi = 0; bi < m_batches.size(); ++bi)
    {
        const RgQueueType q = m_batches[bi].queueType;
        if (bi > 0 && q != prevBatchQueue)
        {
            if ((q == RgQueueType::Graphics && seenGraphicsBatch) ||
                (q == RgQueueType::AsyncCompute && seenComputeBatch) ||
                (q == RgQueueType::Transfer && seenTransferBatch))
            {
                queueInterleaved = true;
                break;
            }
        }
        if (q == RgQueueType::Graphics) seenGraphicsBatch = true;
        else if (q == RgQueueType::AsyncCompute) seenComputeBatch = true;
        else if (q == RgQueueType::Transfer) seenTransferBatch = true;
        prevBatchQueue = q;
    }

    if ((!hasDedicatedAsync && !hasDedicatedTransfer) || queueInterleaved)
    {
        return executeSingleCommandBuffer(
            deviceCtx.dispatch(),
            deviceCtx.frameSync(frameIndex).graphicsCmd,
            &deviceCtx.timestamps(),
            frameIndex,
            emitDebugLabels,
            callbacks);
    }

    if (callbacks.prepareAliasSlot)
    {
        for (const auto& slot : m_aliasSlots)
            callbacks.prepareAliasSlot(slot);
    }

    const VulkanDispatch& dispatch = deviceCtx.dispatch();
    auto& sync = deviceCtx.frameSync(frameIndex);
    m_frameTimings.clear();

    // Record graphics passes into sync.graphicsCmd, async compute into sync.computeCmd, transfer into sync.transferCmd.
    bool computeBegun = false;
    bool transferBegun = false;

    VkCommandBufferBeginInfo beginInfo{};
    beginInfo.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
    beginInfo.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;

    std::vector<VkSemaphoreSubmitInfo> computeWaits;
    std::vector<VkSemaphoreSubmitInfo> computeSignals;
    std::vector<VkSemaphoreSubmitInfo> transferWaits;
    std::vector<VkSemaphoreSubmitInfo> transferSignals;

    for (const auto& batch : m_batches)
    {
        VkCommandBuffer cmd = sync.graphicsCmd;
        auto* waitsVec = &outGraphicsWaits;
        auto* sigsVec = &outGraphicsSignals;

        if (batch.queueType == RgQueueType::AsyncCompute && hasDedicatedAsync)
        {
            cmd = sync.computeCmd;
            waitsVec = &computeWaits;
            sigsVec = &computeSignals;
            if (!computeBegun)
            {
                if (dispatch.vkBeginCommandBuffer(cmd, &beginInfo) != VK_SUCCESS)
                    return false;
                computeBegun = true;
            }
        }
        else if (batch.queueType == RgQueueType::Transfer && hasDedicatedTransfer)
        {
            cmd = sync.transferCmd;
            waitsVec = &transferWaits;
            sigsVec = &transferSignals;
            if (!transferBegun)
            {
                if (dispatch.vkBeginCommandBuffer(cmd, &beginInfo) != VK_SUCCESS)
                    return false;
                transferBegun = true;
            }
        }

        for (const auto& w : batch.waits)
        {
            if (timelineSemaphore == VK_NULL_HANDLE)
                continue;
            VkSemaphoreSubmitInfo si{};
            si.sType = VK_STRUCTURE_TYPE_SEMAPHORE_SUBMIT_INFO;
            si.semaphore = timelineSemaphore;
            si.value = baseTimelineValue + w.timelineValue;
            si.stageMask = w.waitStage;
            waitsVec->push_back(si);
        }

        for (const auto& s : batch.signals)
        {
            if (timelineSemaphore == VK_NULL_HANDLE)
                continue;
            VkSemaphoreSubmitInfo si{};
            si.sType = VK_STRUCTURE_TYPE_SEMAPHORE_SUBMIT_INFO;
            si.semaphore = timelineSemaphore;
            si.value = baseTimelineValue + s.timelineValue;
            si.stageMask = s.signalStage;
            sigsVec->push_back(si);
        }

        const bool canWriteTimestamps =
            (cmd == sync.graphicsCmd) &&
            (deviceCtx.capabilities().timestampValidBits > 0) &&
            (deviceCtx.timestamps().handle() != VK_NULL_HANDLE);

        for (uint32_t pi : batch.passIndices)
        {
            const auto& pass = m_passes[pi];
            if (emitDebugLabels && dispatch.vkCmdBeginDebugUtilsLabelEXT)
                deviceCtx.beginDebugLabel(cmd, pass.name);

            RgPassBarrierSet resolvedPre = resolveBarrierSetHandles(
                *this,
                pass.preBarriers,
                pass.preImageBarrierResources,
                pass.preBufferBarrierResources,
                false);
            emitBarrierSet(dispatch, cmd, resolvedPre);

            RgPassTimingScope timing{};
            timing.passIndex = pi;
            timing.passName = pass.name;
            timing.queueType = pass.queueType;

            if (canWriteTimestamps)
            {
                timing.beginSlot = deviceCtx.timestamps().allocateSlot(frameIndex);
                if (timing.beginSlot != UINT32_MAX)
                    deviceCtx.timestamps().writeTimestamp(dispatch, cmd, VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, frameIndex, timing.beginSlot);
            }

            if (pass.executeFn)
            {
                RgPassContext ctx{};
                ctx.cmd = cmd;
                ctx.dispatch = &dispatch;
                ctx.graph = this;
                ctx.frameIndex = frameIndex;
                ctx.passIndex = pi;
                ctx.queueType = pass.queueType;
                pass.executeFn(ctx);
            }

            if (canWriteTimestamps)
            {
                timing.endSlot = deviceCtx.timestamps().allocateSlot(frameIndex);
                if (timing.endSlot != UINT32_MAX)
                    deviceCtx.timestamps().writeTimestamp(dispatch, cmd, VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, frameIndex, timing.endSlot);
            }

            RgPassBarrierSet resolvedPost = resolveBarrierSetHandles(
                *this,
                pass.postReleaseBarriers,
                pass.postReleaseImageBarrierResources,
                pass.postReleaseBufferBarrierResources,
                false);
            emitBarrierSet(dispatch, cmd, resolvedPost);
            m_frameTimings.push_back(std::move(timing));

            if (emitDebugLabels && dispatch.vkCmdEndDebugUtilsLabelEXT)
                deviceCtx.endDebugLabel(cmd);
        }
    }

    RgPassBarrierSet resolvedEpilogue = resolveBarrierSetHandles(
        *this,
        m_epilogueBarriers,
        m_epilogueImageBarrierResources,
        m_epilogueBufferBarrierResources,
        false);
    emitBarrierSet(dispatch, sync.graphicsCmd, resolvedEpilogue);

    if (transferBegun)
    {
        dispatch.vkEndCommandBuffer(sync.transferCmd);
        deviceCtx.submitTransfer(frameIndex, transferWaits, transferSignals);
    }
    if (computeBegun)
    {
        dispatch.vkEndCommandBuffer(sync.computeCmd);
        deviceCtx.submitAsyncCompute(frameIndex, computeWaits, computeSignals);
    }

    return true;
}

std::vector<RgPassTimingScope> RenderGraph::collectPassTimings(
    const VulkanDispatch& dispatch,
    VkDevice device,
    const TimestampQueryPool& timestamps,
    uint32_t frameIndex)
{
    std::vector<uint64_t> ticks;
    if (!timestamps.readFrameRaw(dispatch, device, frameIndex, ticks))
        return m_frameTimings;

    for (auto& scope : m_frameTimings)
    {
        if (scope.beginSlot < ticks.size() && scope.endSlot < ticks.size())
            scope.durationMs = timestamps.ticksToMilliseconds(ticks[scope.beginSlot], ticks[scope.endSlot]);
    }
    return m_frameTimings;
}

VkImage RenderGraph::resolveImage(RgTextureHandle handle) const noexcept
{
    if (handle.index < m_resources.size() && m_resources[handle.index].isTexture)
        return m_resources[handle.index].resolvedImage;
    return VK_NULL_HANDLE;
}

VkImageView RenderGraph::resolveImageView(RgTextureHandle handle) const noexcept
{
    if (handle.index < m_resources.size() && m_resources[handle.index].isTexture)
        return m_resources[handle.index].resolvedView;
    return VK_NULL_HANDLE;
}

VkBuffer RenderGraph::resolveBuffer(RgBufferHandle handle) const noexcept
{
    if (handle.index < m_resources.size() && !m_resources[handle.index].isTexture)
        return m_resources[handle.index].resolvedBuffer;
    return VK_NULL_HANDLE;
}

const RgPassBarrierSet& RenderGraph::passBarriers(uint32_t passIndex) const noexcept
{
    if (passIndex < m_passes.size())
        return m_passes[passIndex].preBarriers;
    return m_emptyBarriers;
}

std::string_view RenderGraph::passName(uint32_t passIndex) const noexcept
{
    if (passIndex < m_passes.size())
        return m_passes[passIndex].name;
    return {};
}

std::string RenderGraph::dumpSummary() const
{
    std::ostringstream oss;
    oss << "RenderGraph passes: active=" << m_stats.activePasses
        << " culled=" << m_stats.culledPasses
        << " total=" << m_stats.totalPasses
        << " | barriers: img=" << m_stats.totalImageBarriers
        << " buf=" << m_stats.totalBufferBarriers
        << " | handoffs=" << m_stats.crossQueueHandoffs
        << " batches=" << m_stats.executionBatches
        << " | aliasSlots=" << m_stats.transientAliasSlots
        << " savedBytes=" << m_stats.estimatedMemorySavedBytes << "\n";
    for (uint32_t pi : m_sortedPasses)
    {
        const auto& p = m_passes[pi];
        oss << "  [" << p.topoPosition << "] " << p.name
            << " (" << queueTypeName(p.queueType) << ")"
            << " imgBarriers=" << p.preBarriers.imageBarriers.size()
            << " bufBarriers=" << p.preBarriers.bufferBarriers.size() << "\n";
    }
    return oss.str();
}

std::string RenderGraph::dumpDot() const
{
    std::ostringstream oss;
    oss << "digraph RenderGraph {\n  rankdir=LR;\n";
    for (uint32_t pi = 0; pi < m_passes.size(); ++pi)
    {
        const auto& p = m_passes[pi];
        const char* color = p.culled ? "gray"
            : (p.queueType == RgQueueType::AsyncCompute) ? "orange"
            : (p.queueType == RgQueueType::Transfer) ? "green" : "lightblue";
        oss << "  p" << pi << " [label=\"" << p.name << "\\n(" << queueTypeName(p.queueType) << ")\", style=filled, fillcolor=" << color << "];\n";
    }
    for (uint32_t pi = 0; pi < m_passes.size(); ++pi)
    {
        for (uint32_t next : m_passes[pi].dependents)
            oss << "  p" << pi << " -> p" << next << ";\n";
    }
    oss << "}\n";
    return oss.str();
}

} // namespace swg::nextgen::gl08

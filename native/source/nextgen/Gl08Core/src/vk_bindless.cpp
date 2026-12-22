#include "vk_bindless.hpp"

#include <algorithm>
#include <array>

namespace swg::nextgen::gl08
{

// ---------------------------------------------------------------------------
// FreeListSlotAllocator
// ---------------------------------------------------------------------------

void FreeListSlotAllocator::initialize(uint32_t capacity)
{
    m_slots.assign(capacity, SlotMeta{});
    m_freeList.clear();
    m_freeList.reserve(capacity);
    m_retired.clear();
    m_activeCount = 0;
    m_highWater = 0;
}

void FreeListSlotAllocator::reset()
{
    const uint32_t cap = static_cast<uint32_t>(m_slots.size());
    initialize(cap);
}

bool FreeListSlotAllocator::allocate(uint32_t& outIndex, uint32_t& outGeneration)
{
    uint32_t idx = kInvalidBindlessIndex;
    if (!m_freeList.empty())
    {
        idx = m_freeList.back();
        m_freeList.pop_back();
    }
    else if (m_highWater < m_slots.size())
    {
        idx = m_highWater++;
    }
    else
    {
        return false;
    }

    auto& meta = m_slots[idx];
    meta.alive = true;
    meta.retired = false;
    ++m_activeCount;

    outIndex = idx;
    outGeneration = meta.generation;
    return true;
}

bool FreeListSlotAllocator::release(uint32_t index, uint32_t generation)
{
    if (index >= m_slots.size())
        return false;

    auto& meta = m_slots[index];
    if (!meta.alive || meta.generation != generation)
        return false;

    meta.alive = false;
    meta.retired = false;
    ++meta.generation;
    if (meta.generation == 0)
        meta.generation = 1; // avoid 0 sentinel confusion

    if (m_activeCount > 0)
        --m_activeCount;

    m_freeList.push_back(index);
    return true;
}

bool FreeListSlotAllocator::retire(uint32_t index, uint32_t generation, uint64_t retireFrame)
{
    if (index >= m_slots.size())
        return false;

    auto& meta = m_slots[index];
    if (!meta.alive || meta.retired || meta.generation != generation)
        return false;

    meta.retired = true;
    m_retired.push_back(RetiredEntry{index, generation, retireFrame});
    return true;
}

uint32_t FreeListSlotAllocator::collectRetired(uint64_t completedFrame)
{
    uint32_t reclaimed = 0;
    while (!m_retired.empty() && m_retired.front().retireFrame <= completedFrame)
    {
        const RetiredEntry entry = m_retired.front();
        m_retired.pop_front();
        if (release(entry.index, entry.generation))
            ++reclaimed;
    }
    return reclaimed;
}

bool FreeListSlotAllocator::isAlive(uint32_t index, uint32_t generation) const noexcept
{
    if (index >= m_slots.size())
        return false;
    const auto& meta = m_slots[index];
    return meta.alive && !meta.retired && meta.generation == generation;
}

// ---------------------------------------------------------------------------
// VkBindlessManager
// ---------------------------------------------------------------------------

VkBindlessManager::~VkBindlessManager()
{
    shutdown();
}

bool VkBindlessManager::initialize(const VkDeviceContext& deviceCtx, const BindlessConfig& config)
{
    shutdown();

    if (!deviceCtx.isInitialized())
        return false;

    const auto& caps = deviceCtx.capabilities();
    if (!caps.descriptorIndexing || !caps.descriptorUpdateAfterBind)
        return false;

    m_dispatch = &deviceCtx.dispatch();
    m_device = deviceCtx.device();
    m_deferUpdates = config.allowDeferredUpdates;

    // Clamp requested capacities to reported hardware update-after-bind limits.
    const auto clampCap = [](uint32_t requested, uint32_t hwLimit, uint32_t fallback) -> uint32_t
    {
        const uint32_t limit = (hwLimit > 0) ? hwLimit : fallback;
        // Reserve modest headroom for non-bindless descriptor bindings if driver shares budget.
        return std::max(1u, std::min(requested, limit));
    };

    const uint32_t capSampled = clampCap(config.maxSampledImages, caps.maxUpdateAfterBindSampledImages, 65536u);
    const uint32_t capStorageImg = clampCap(config.maxStorageImages, caps.maxUpdateAfterBindStorageImages, 8192u);
    const uint32_t capSamplers = clampCap(config.maxSamplers, caps.maxUpdateAfterBindSamplers, 2048u);
    const uint32_t capStorageBuf = clampCap(config.maxStorageBuffers, caps.maxUpdateAfterBindStorageBuffers, 16384u);

    std::array<VkDescriptorSetLayoutBinding, 4> bindings{};

    bindings[0].binding = kBindlessBindingSampledImages;
    bindings[0].descriptorType = VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE;
    bindings[0].descriptorCount = capSampled;
    bindings[0].stageFlags = config.stageFlags;

    bindings[1].binding = kBindlessBindingStorageImages;
    bindings[1].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
    bindings[1].descriptorCount = capStorageImg;
    bindings[1].stageFlags = config.stageFlags;

    bindings[2].binding = kBindlessBindingSamplers;
    bindings[2].descriptorType = VK_DESCRIPTOR_TYPE_SAMPLER;
    bindings[2].descriptorCount = capSamplers;
    bindings[2].stageFlags = config.stageFlags;

    bindings[3].binding = kBindlessBindingStorageBuffers;
    bindings[3].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
    bindings[3].descriptorCount = capStorageBuf;
    bindings[3].stageFlags = config.stageFlags;

    VkDescriptorBindingFlags commonFlags =
        VK_DESCRIPTOR_BINDING_UPDATE_AFTER_BIND_BIT |
        VK_DESCRIPTOR_BINDING_PARTIALLY_BOUND_BIT;
    if (caps.descriptorBindingUpdateUnusedWhilePending)
        commonFlags |= VK_DESCRIPTOR_BINDING_UPDATE_UNUSED_WHILE_PENDING_BIT;

    std::array<VkDescriptorBindingFlags, 4> bindingFlags{
        commonFlags,
        commonFlags,
        commonFlags,
        commonFlags
    };

    VkDescriptorSetLayoutBindingFlagsCreateInfo flagsInfo{};
    flagsInfo.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_BINDING_FLAGS_CREATE_INFO;
    flagsInfo.bindingCount = static_cast<uint32_t>(bindingFlags.size());
    flagsInfo.pBindingFlags = bindingFlags.data();

    VkDescriptorSetLayoutCreateInfo layoutCi{};
    layoutCi.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    layoutCi.pNext = &flagsInfo;
    layoutCi.flags = VK_DESCRIPTOR_SET_LAYOUT_CREATE_UPDATE_AFTER_BIND_POOL_BIT;
    layoutCi.bindingCount = static_cast<uint32_t>(bindings.size());
    layoutCi.pBindings = bindings.data();

    if (m_dispatch->vkCreateDescriptorSetLayout(m_device, &layoutCi, nullptr, &m_setLayout) != VK_SUCCESS)
    {
        shutdown();
        return false;
    }

    std::array<VkDescriptorPoolSize, 4> poolSizes{};
    poolSizes[0] = {VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE, capSampled};
    poolSizes[1] = {VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, capStorageImg};
    poolSizes[2] = {VK_DESCRIPTOR_TYPE_SAMPLER, capSamplers};
    poolSizes[3] = {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, capStorageBuf};

    VkDescriptorPoolCreateInfo poolCi{};
    poolCi.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO;
    poolCi.flags = VK_DESCRIPTOR_POOL_CREATE_UPDATE_AFTER_BIND_BIT | VK_DESCRIPTOR_POOL_CREATE_FREE_DESCRIPTOR_SET_BIT;
    poolCi.maxSets = 1;
    poolCi.poolSizeCount = static_cast<uint32_t>(poolSizes.size());
    poolCi.pPoolSizes = poolSizes.data();

    if (m_dispatch->vkCreateDescriptorPool(m_device, &poolCi, nullptr, &m_pool) != VK_SUCCESS)
    {
        shutdown();
        return false;
    }

    VkDescriptorSetAllocateInfo allocInfo{};
    allocInfo.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO;
    allocInfo.descriptorPool = m_pool;
    allocInfo.descriptorSetCount = 1;
    allocInfo.pSetLayouts = &m_setLayout;

    if (m_dispatch->vkAllocateDescriptorSets(m_device, &allocInfo, &m_descriptorSet) != VK_SUCCESS)
    {
        shutdown();
        return false;
    }

    std::lock_guard<std::mutex> lock(m_mutex);
    m_sampledImageSlots.initialize(capSampled);
    m_storageImageSlots.initialize(capStorageImg);
    m_samplerSlots.initialize(capSamplers);
    m_storageBufferSlots.initialize(capStorageBuf);
    m_pendingWrites.clear();
    m_totalFlushes = 0;
    m_totalWritesSubmitted = 0;

    return true;
}

void VkBindlessManager::shutdown()
{
    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_device != VK_NULL_HANDLE && m_dispatch)
    {
        if (m_pool != VK_NULL_HANDLE && m_dispatch->vkDestroyDescriptorPool)
            m_dispatch->vkDestroyDescriptorPool(m_device, m_pool, nullptr);
        if (m_setLayout != VK_NULL_HANDLE && m_dispatch->vkDestroyDescriptorSetLayout)
            m_dispatch->vkDestroyDescriptorSetLayout(m_device, m_setLayout, nullptr);
    }

    m_descriptorSet = VK_NULL_HANDLE;
    m_pool = VK_NULL_HANDLE;
    m_setLayout = VK_NULL_HANDLE;
    m_device = VK_NULL_HANDLE;
    m_dispatch = nullptr;
    m_pendingWrites.clear();
}

void VkBindlessManager::queueImageWriteLocked(
    uint32_t binding,
    uint32_t arrayElement,
    VkDescriptorType type,
    VkSampler sampler,
    VkImageView imageView,
    VkImageLayout layout)
{
    PendingWrite pw{};
    pw.binding = binding;
    pw.arrayElement = arrayElement;
    pw.type = type;
    pw.imageInfo.sampler = sampler;
    pw.imageInfo.imageView = imageView;
    pw.imageInfo.imageLayout = layout;
    m_pendingWrites.push_back(pw);

    if (!m_deferUpdates)
        flushPendingUpdatesLocked();
}

void VkBindlessManager::queueBufferWriteLocked(
    uint32_t binding,
    uint32_t arrayElement,
    VkBuffer buffer,
    VkDeviceSize offset,
    VkDeviceSize range)
{
    PendingWrite pw{};
    pw.binding = binding;
    pw.arrayElement = arrayElement;
    pw.type = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
    pw.bufferInfo.buffer = buffer;
    pw.bufferInfo.offset = offset;
    pw.bufferInfo.range = range;
    m_pendingWrites.push_back(pw);

    if (!m_deferUpdates)
        flushPendingUpdatesLocked();
}

void VkBindlessManager::flushPendingUpdatesLocked()
{
    if (m_pendingWrites.empty() || !m_dispatch || !m_dispatch->vkUpdateDescriptorSets || m_descriptorSet == VK_NULL_HANDLE)
        return;

    std::vector<VkWriteDescriptorSet> writes;
    writes.reserve(m_pendingWrites.size());

    for (const auto& pw : m_pendingWrites)
    {
        VkWriteDescriptorSet w{};
        w.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET;
        w.dstSet = m_descriptorSet;
        w.dstBinding = pw.binding;
        w.dstArrayElement = pw.arrayElement;
        w.descriptorCount = 1;
        w.descriptorType = pw.type;

        if (pw.type == VK_DESCRIPTOR_TYPE_STORAGE_BUFFER)
            w.pBufferInfo = &pw.bufferInfo;
        else
            w.pImageInfo = &pw.imageInfo;

        writes.push_back(w);
    }

    m_dispatch->vkUpdateDescriptorSets(
        m_device,
        static_cast<uint32_t>(writes.size()),
        writes.data(),
        0,
        nullptr);

    m_totalWritesSubmitted += writes.size();
    ++m_totalFlushes;
    m_pendingWrites.clear();
}

void VkBindlessManager::flushPendingUpdates()
{
    std::lock_guard<std::mutex> lock(m_mutex);
    flushPendingUpdatesLocked();
}

BindlessTextureHandle VkBindlessManager::registerSampledImage(VkImageView view, VkImageLayout layout)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    BindlessTextureHandle handle{};
    if (!m_sampledImageSlots.allocate(handle.index, handle.generation))
        return {};
    queueImageWriteLocked(kBindlessBindingSampledImages, handle.index, VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE, VK_NULL_HANDLE, view, layout);
    return handle;
}

BindlessStorageImageHandle VkBindlessManager::registerStorageImage(VkImageView view, VkImageLayout layout)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    BindlessStorageImageHandle handle{};
    if (!m_storageImageSlots.allocate(handle.index, handle.generation))
        return {};
    queueImageWriteLocked(kBindlessBindingStorageImages, handle.index, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, VK_NULL_HANDLE, view, layout);
    return handle;
}

BindlessSamplerHandle VkBindlessManager::registerSampler(VkSampler sampler)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    BindlessSamplerHandle handle{};
    if (!m_samplerSlots.allocate(handle.index, handle.generation))
        return {};
    queueImageWriteLocked(kBindlessBindingSamplers, handle.index, VK_DESCRIPTOR_TYPE_SAMPLER, sampler, VK_NULL_HANDLE, VK_IMAGE_LAYOUT_UNDEFINED);
    return handle;
}

BindlessBufferHandle VkBindlessManager::registerStorageBuffer(VkBuffer buffer, VkDeviceSize offset, VkDeviceSize range)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    BindlessBufferHandle handle{};
    if (!m_storageBufferSlots.allocate(handle.index, handle.generation))
        return {};
    queueBufferWriteLocked(kBindlessBindingStorageBuffers, handle.index, buffer, offset, range);
    return handle;
}

bool VkBindlessManager::updateSampledImage(BindlessTextureHandle handle, VkImageView view, VkImageLayout layout)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_sampledImageSlots.isAlive(handle.index, handle.generation))
        return false;
    queueImageWriteLocked(kBindlessBindingSampledImages, handle.index, VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE, VK_NULL_HANDLE, view, layout);
    return true;
}

bool VkBindlessManager::updateStorageImage(BindlessStorageImageHandle handle, VkImageView view, VkImageLayout layout)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_storageImageSlots.isAlive(handle.index, handle.generation))
        return false;
    queueImageWriteLocked(kBindlessBindingStorageImages, handle.index, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, VK_NULL_HANDLE, view, layout);
    return true;
}

bool VkBindlessManager::updateSampler(BindlessSamplerHandle handle, VkSampler sampler)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_samplerSlots.isAlive(handle.index, handle.generation))
        return false;
    queueImageWriteLocked(kBindlessBindingSamplers, handle.index, VK_DESCRIPTOR_TYPE_SAMPLER, sampler, VK_NULL_HANDLE, VK_IMAGE_LAYOUT_UNDEFINED);
    return true;
}

bool VkBindlessManager::updateStorageBuffer(BindlessBufferHandle handle, VkBuffer buffer, VkDeviceSize offset, VkDeviceSize range)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    if (!m_storageBufferSlots.isAlive(handle.index, handle.generation))
        return false;
    queueBufferWriteLocked(kBindlessBindingStorageBuffers, handle.index, buffer, offset, range);
    return true;
}

bool VkBindlessManager::unregisterSampledImage(BindlessTextureHandle handle, uint64_t currentFrame)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    return m_sampledImageSlots.retire(handle.index, handle.generation, currentFrame);
}

bool VkBindlessManager::unregisterStorageImage(BindlessStorageImageHandle handle, uint64_t currentFrame)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    return m_storageImageSlots.retire(handle.index, handle.generation, currentFrame);
}

bool VkBindlessManager::unregisterSampler(BindlessSamplerHandle handle, uint64_t currentFrame)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    return m_samplerSlots.retire(handle.index, handle.generation, currentFrame);
}

bool VkBindlessManager::unregisterStorageBuffer(BindlessBufferHandle handle, uint64_t currentFrame)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    return m_storageBufferSlots.retire(handle.index, handle.generation, currentFrame);
}

uint32_t VkBindlessManager::collectRetiredSlots(uint64_t completedFrame)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    uint32_t count = 0;
    count += m_sampledImageSlots.collectRetired(completedFrame);
    count += m_storageImageSlots.collectRetired(completedFrame);
    count += m_samplerSlots.collectRetired(completedFrame);
    count += m_storageBufferSlots.collectRetired(completedFrame);
    return count;
}

BindlessStats VkBindlessManager::stats() const
{
    std::lock_guard<std::mutex> lock(m_mutex);
    BindlessStats s{};
    s.sampledImageCapacity = m_sampledImageSlots.capacity();
    s.sampledImageActive = m_sampledImageSlots.activeCount();
    s.sampledImageRetired = m_sampledImageSlots.pendingRetiredCount();

    s.storageImageCapacity = m_storageImageSlots.capacity();
    s.storageImageActive = m_storageImageSlots.activeCount();
    s.storageImageRetired = m_storageImageSlots.pendingRetiredCount();

    s.samplerCapacity = m_samplerSlots.capacity();
    s.samplerActive = m_samplerSlots.activeCount();
    s.samplerRetired = m_samplerSlots.pendingRetiredCount();

    s.storageBufferCapacity = m_storageBufferSlots.capacity();
    s.storageBufferActive = m_storageBufferSlots.activeCount();
    s.storageBufferRetired = m_storageBufferSlots.pendingRetiredCount();

    s.pendingWriteCount = static_cast<uint32_t>(m_pendingWrites.size());
    s.totalFlushes = m_totalFlushes;
    s.totalWritesSubmitted = m_totalWritesSubmitted;
    return s;
}

} // namespace swg::nextgen::gl08

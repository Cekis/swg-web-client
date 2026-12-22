#pragma once

#include "vk_device.hpp"

#include <cstdint>
#include <deque>
#include <mutex>
#include <vector>

namespace swg::nextgen::gl08
{

inline constexpr uint32_t kInvalidBindlessIndex = UINT32_MAX;

inline constexpr uint32_t kBindlessBindingSampledImages = 0;
inline constexpr uint32_t kBindlessBindingStorageImages = 1;
inline constexpr uint32_t kBindlessBindingSamplers = 2;
inline constexpr uint32_t kBindlessBindingStorageBuffers = 3;

enum class BindlessCategory : uint8_t
{
    SampledImage,
    StorageImage,
    Sampler,
    StorageBuffer
};

template <BindlessCategory Category>
struct BindlessHandle
{
    uint32_t index = kInvalidBindlessIndex;
    uint32_t generation = 0;

    [[nodiscard]] bool isValid() const noexcept { return index != kInvalidBindlessIndex; }
    bool operator==(const BindlessHandle&) const noexcept = default;
};

using BindlessTextureHandle = BindlessHandle<BindlessCategory::SampledImage>;
using BindlessStorageImageHandle = BindlessHandle<BindlessCategory::StorageImage>;
using BindlessSamplerHandle = BindlessHandle<BindlessCategory::Sampler>;
using BindlessBufferHandle = BindlessHandle<BindlessCategory::StorageBuffer>;

class FreeListSlotAllocator
{
public:
    FreeListSlotAllocator() = default;

    void initialize(uint32_t capacity);
    void reset();

    [[nodiscard]] bool allocate(uint32_t& outIndex, uint32_t& outGeneration);
    bool release(uint32_t index, uint32_t generation);
    bool retire(uint32_t index, uint32_t generation, uint64_t retireFrame);
    uint32_t collectRetired(uint64_t completedFrame);

    [[nodiscard]] bool isAlive(uint32_t index, uint32_t generation) const noexcept;
    [[nodiscard]] uint32_t capacity() const noexcept { return static_cast<uint32_t>(m_slots.size()); }
    [[nodiscard]] uint32_t activeCount() const noexcept { return m_activeCount; }
    [[nodiscard]] uint32_t highWaterMark() const noexcept { return m_highWater; }
    [[nodiscard]] uint32_t pendingRetiredCount() const noexcept { return static_cast<uint32_t>(m_retired.size()); }

private:
    struct SlotMeta
    {
        uint32_t generation = 1;
        bool alive = false;
        bool retired = false;
    };

    struct RetiredEntry
    {
        uint32_t index = 0;
        uint32_t generation = 0;
        uint64_t retireFrame = 0;
    };

    std::vector<SlotMeta> m_slots;
    std::vector<uint32_t> m_freeList;
    std::deque<RetiredEntry> m_retired;
    uint32_t m_activeCount = 0;
    uint32_t m_highWater = 0;
};

struct BindlessConfig
{
    uint32_t maxSampledImages = 65536;
    uint32_t maxStorageImages = 8192;
    uint32_t maxSamplers = 2048;
    uint32_t maxStorageBuffers = 16384;
    VkShaderStageFlags stageFlags = VK_SHADER_STAGE_ALL;
    bool allowDeferredUpdates = true;
};

struct BindlessStats
{
    uint32_t sampledImageCapacity = 0;
    uint32_t sampledImageActive = 0;
    uint32_t sampledImageRetired = 0;

    uint32_t storageImageCapacity = 0;
    uint32_t storageImageActive = 0;
    uint32_t storageImageRetired = 0;

    uint32_t samplerCapacity = 0;
    uint32_t samplerActive = 0;
    uint32_t samplerRetired = 0;

    uint32_t storageBufferCapacity = 0;
    uint32_t storageBufferActive = 0;
    uint32_t storageBufferRetired = 0;

    uint32_t pendingWriteCount = 0;
    uint64_t totalFlushes = 0;
    uint64_t totalWritesSubmitted = 0;
};

class VkBindlessManager
{
public:
    VkBindlessManager() = default;
    ~VkBindlessManager();

    VkBindlessManager(const VkBindlessManager&) = delete;
    VkBindlessManager& operator=(const VkBindlessManager&) = delete;

    bool initialize(const VkDeviceContext& deviceCtx, const BindlessConfig& config = {});
    void shutdown();

    // Allocation + descriptor registration
    [[nodiscard]] BindlessTextureHandle registerSampledImage(
        VkImageView view,
        VkImageLayout layout = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL);
    [[nodiscard]] BindlessStorageImageHandle registerStorageImage(
        VkImageView view,
        VkImageLayout layout = VK_IMAGE_LAYOUT_GENERAL);
    [[nodiscard]] BindlessSamplerHandle registerSampler(VkSampler sampler);
    [[nodiscard]] BindlessBufferHandle registerStorageBuffer(
        VkBuffer buffer,
        VkDeviceSize offset = 0,
        VkDeviceSize range = VK_WHOLE_SIZE);

    // In-place descriptor updates (for update-after-bind streaming/mip replacement)
    bool updateSampledImage(
        BindlessTextureHandle handle,
        VkImageView view,
        VkImageLayout layout = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL);
    bool updateStorageImage(
        BindlessStorageImageHandle handle,
        VkImageView view,
        VkImageLayout layout = VK_IMAGE_LAYOUT_GENERAL);
    bool updateSampler(BindlessSamplerHandle handle, VkSampler sampler);
    bool updateStorageBuffer(
        BindlessBufferHandle handle,
        VkBuffer buffer,
        VkDeviceSize offset = 0,
        VkDeviceSize range = VK_WHOLE_SIZE);

    // Deferred retirement (safe across frames-in-flight!)
    bool unregisterSampledImage(BindlessTextureHandle handle, uint64_t currentFrame);
    bool unregisterStorageImage(BindlessStorageImageHandle handle, uint64_t currentFrame);
    bool unregisterSampler(BindlessSamplerHandle handle, uint64_t currentFrame);
    bool unregisterStorageBuffer(BindlessBufferHandle handle, uint64_t currentFrame);

    // Reclaims slots retired at or before completedFrame.
    uint32_t collectRetiredSlots(uint64_t completedFrame);

    // Flushes queued vkUpdateDescriptorSets writes to the GPU.
    void flushPendingUpdates();

    [[nodiscard]] VkDescriptorSetLayout layout() const noexcept { return m_setLayout; }
    [[nodiscard]] VkDescriptorPool pool() const noexcept { return m_pool; }
    [[nodiscard]] VkDescriptorSet descriptorSet() const noexcept { return m_descriptorSet; }
    [[nodiscard]] bool isInitialized() const noexcept { return m_descriptorSet != VK_NULL_HANDLE; }
    [[nodiscard]] BindlessStats stats() const;

private:
    struct PendingWrite
    {
        uint32_t binding = 0;
        uint32_t arrayElement = 0;
        VkDescriptorType type = VK_DESCRIPTOR_TYPE_MAX_ENUM;
        VkDescriptorImageInfo imageInfo{};
        VkDescriptorBufferInfo bufferInfo{};
    };

    void queueImageWriteLocked(
        uint32_t binding,
        uint32_t arrayElement,
        VkDescriptorType type,
        VkSampler sampler,
        VkImageView imageView,
        VkImageLayout layout);
    void queueBufferWriteLocked(
        uint32_t binding,
        uint32_t arrayElement,
        VkBuffer buffer,
        VkDeviceSize offset,
        VkDeviceSize range);
    void flushPendingUpdatesLocked();

    const VulkanDispatch* m_dispatch = nullptr;
    VkDevice m_device = VK_NULL_HANDLE;
    VkDescriptorSetLayout m_setLayout = VK_NULL_HANDLE;
    VkDescriptorPool m_pool = VK_NULL_HANDLE;
    VkDescriptorSet m_descriptorSet = VK_NULL_HANDLE;
    bool m_deferUpdates = true;

    mutable std::mutex m_mutex;
    FreeListSlotAllocator m_sampledImageSlots;
    FreeListSlotAllocator m_storageImageSlots;
    FreeListSlotAllocator m_samplerSlots;
    FreeListSlotAllocator m_storageBufferSlots;

    std::vector<PendingWrite> m_pendingWrites;
    uint64_t m_totalFlushes = 0;
    uint64_t m_totalWritesSubmitted = 0;
};

} // namespace swg::nextgen::gl08

#pragma once

#include "vk_device.hpp"

#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <filesystem>
#include <functional>
#include <mutex>
#include <shared_mutex>
#include <span>
#include <string>
#include <string_view>
#include <thread>
#include <unordered_map>
#include <vector>

namespace swg::nextgen::gl08
{

inline constexpr uint32_t kSpirvMagicNumber = 0x07230203u;
inline constexpr uint32_t kPsoCacheFormatVersion = 1u;

enum class PsoStatus : uint8_t
{
    Unknown,
    Pending,
    Compiling,
    Ready,
    Failed
};

enum class PsoPriority : uint8_t
{
    Background = 0,
    Normal = 1,
    High = 2
};

struct PsoShaderStageDesc
{
    VkShaderStageFlagBits stage = VK_SHADER_STAGE_VERTEX_BIT;
    std::string entryPoint = "main";
    uint64_t spirvKey = 0;
    std::vector<uint32_t> spirvCode; // optional inline code; if empty, fetched from SPIR-V disk cache
};

struct GraphicsPsoDesc
{
    std::string debugName;
    VkPipelineLayout layout = VK_NULL_HANDLE;
    std::vector<PsoShaderStageDesc> stages;

    // Vertex input
    std::vector<VkVertexInputBindingDescription> vertexBindings;
    std::vector<VkVertexInputAttributeDescription> vertexAttributes;

    // Input assembly / rasterization / multisample / depth-stencil
    VkPrimitiveTopology topology = VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST;
    VkPolygonMode polygonMode = VK_POLYGON_MODE_FILL;
    VkCullModeFlags cullMode = VK_CULL_MODE_BACK_BIT;
    VkFrontFace frontFace = VK_FRONT_FACE_COUNTER_CLOCKWISE;
    bool depthBiasEnable = false;
    float depthBiasConstant = 0.0f;
    float depthBiasSlope = 0.0f;

    VkSampleCountFlagBits samples = VK_SAMPLE_COUNT_1_BIT;
    bool depthTestEnable = true;
    bool depthWriteEnable = true;
    VkCompareOp depthCompareOp = VK_COMPARE_OP_GREATER_OR_EQUAL; // reversed-Z friendly default
    bool stencilTestEnable = false;

    // Color attachments & dynamic rendering formats (Vulkan 1.3 dynamic rendering)
    std::vector<VkFormat> colorAttachmentFormats;
    std::vector<VkPipelineColorBlendAttachmentState> colorBlendAttachments;
    VkFormat depthAttachmentFormat = VK_FORMAT_UNDEFINED;
    VkFormat stencilAttachmentFormat = VK_FORMAT_UNDEFINED;

    // Dynamic states (defaults to viewport + scissor)
    std::vector<VkDynamicState> dynamicStates{
        VK_DYNAMIC_STATE_VIEWPORT,
        VK_DYNAMIC_STATE_SCISSOR
    };
};

struct ComputePsoDesc
{
    std::string debugName;
    VkPipelineLayout layout = VK_NULL_HANDLE;
    PsoShaderStageDesc stage{};
};

struct PsoCacheConfig
{
    std::filesystem::path cacheDirectory = "cache/gl08_pso";
    std::string pipelineCacheFilename = "vk_pipeline_cache.bin";
    uint32_t asyncWorkerThreads = 1;
    bool loadFromDiskOnInit = true;
    bool saveToDiskOnShutdown = true;
    bool enableSpirvDiskCache = true;
};

struct PsoCacheStats
{
    uint64_t pipelineHits = 0;
    uint64_t pipelineMisses = 0;
    uint64_t pipelinesCompiled = 0;
    uint64_t pipelinesFailed = 0;
    uint32_t queuedPrecacheJobs = 0;
    uint32_t cachedPipelineCount = 0;
    uint64_t pipelineCacheDiskBytes = 0;

    uint64_t spirvCacheHits = 0;
    uint64_t spirvCacheMisses = 0;
    uint64_t spirvDiskReads = 0;
    uint64_t spirvDiskWrites = 0;
    uint32_t cachedShaderModuleCount = 0;
    bool loadedExistingPipelineCache = false;
};

class VkPsoCache
{
public:
    VkPsoCache() = default;
    ~VkPsoCache();

    VkPsoCache(const VkPsoCache&) = delete;
    VkPsoCache& operator=(const VkPsoCache&) = delete;

    bool initialize(const VkDeviceContext& deviceCtx, const PsoCacheConfig& config = {});
    void shutdown();

    // Deterministic content hashing helpers
    [[nodiscard]] static uint64_t hashBytes(std::span<const uint8_t> bytes, uint64_t seed = 14695981039346656037ull) noexcept;
    [[nodiscard]] static uint64_t computeSpirvKey(
        std::string_view logicalName,
        VkShaderStageFlagBits stage,
        std::string_view entryPoint,
        std::string_view defines = {}) noexcept;
    [[nodiscard]] static uint64_t computeGraphicsKey(const GraphicsPsoDesc& desc) noexcept;
    [[nodiscard]] static uint64_t computeComputeKey(const ComputePsoDesc& desc) noexcept;

    // Persistent VkPipelineCache disk serialization
    bool loadPipelineCacheFromDisk();
    bool savePipelineCacheToDisk();
    bool mergePipelineCaches(std::span<const VkPipelineCache> sources);

    // SPIR-V disk cache + VkShaderModule cache
    bool storeSpirvToDisk(uint64_t key, std::span<const uint32_t> spirvWords);
    bool loadSpirvFromDisk(uint64_t key, std::vector<uint32_t>& outWords);
    [[nodiscard]] VkShaderModule getOrCreateShaderModule(uint64_t key, std::span<const uint32_t> spirvWords = {});
    void clearShaderModuleCache();

    // Async background pipeline precaching queue
    uint64_t enqueueGraphicsPrecache(const GraphicsPsoDesc& desc, PsoPriority priority = PsoPriority::Background);
    uint64_t enqueueComputePrecache(const ComputePsoDesc& desc, PsoPriority priority = PsoPriority::Background);
    void waitForAllPrecache();

    // Synchronous lookup / creation
    [[nodiscard]] VkPipeline getGraphicsPipeline(const GraphicsPsoDesc& desc);
    [[nodiscard]] VkPipeline getComputePipeline(const ComputePsoDesc& desc);
    [[nodiscard]] VkPipeline findPipeline(uint64_t key) const;
    [[nodiscard]] PsoStatus pipelineStatus(uint64_t key) const;

    [[nodiscard]] VkPipelineCache pipelineCache() const noexcept { return m_pipelineCache; }
    [[nodiscard]] bool isInitialized() const noexcept { return m_pipelineCache != VK_NULL_HANDLE; }
    [[nodiscard]] PsoCacheStats stats() const;

private:
    struct PsoCacheFileHeader
    {
        char magic[8]; // "GL08PSOC"
        uint32_t version = kPsoCacheFormatVersion;
        uint32_t vendorId = 0;
        uint32_t deviceId = 0;
        uint32_t driverVersion = 0;
        uint8_t pipelineCacheUuid[VK_UUID_SIZE]{};
        uint64_t payloadSize = 0;
        uint64_t payloadChecksum = 0;
    };

    struct PrecacheJob
    {
        uint64_t key = 0;
        PsoPriority priority = PsoPriority::Background;
        uint64_t sequence = 0;
        bool isCompute = false;
        GraphicsPsoDesc graphicsDesc{};
        ComputePsoDesc computeDesc{};
    };

    struct PipelineEntry
    {
        VkPipeline pipeline = VK_NULL_HANDLE;
        PsoStatus status = PsoStatus::Unknown;
    };

    void workerLoop();
    VkPipeline compileGraphicsPipeline(const GraphicsPsoDesc& desc);
    VkPipeline compileComputePipeline(const ComputePsoDesc& desc);
    [[nodiscard]] std::filesystem::path pipelineCachePath() const;
    [[nodiscard]] std::filesystem::path spirvPath(uint64_t key) const;
    static bool isValidSpirv(std::span<const uint32_t> words) noexcept;
    static bool writeFileAtomic(const std::filesystem::path& target, std::span<const uint8_t> data);

    const VulkanDispatch* m_dispatch = nullptr;
    VkDevice m_device = VK_NULL_HANDLE;
    FeatureCapabilities m_deviceCaps{};
    PsoCacheConfig m_config{};
    VkPipelineCache m_pipelineCache = VK_NULL_HANDLE;

    // Lock ordering: always acquire m_shaderModuleMutex BEFORE m_mutex (never the reverse).
    // Shared lock is held across vkCreate*Pipelines so clearShaderModuleCache() cannot destroy
    // in-use VkShaderModule handles on async workers or concurrent callers (GL08-013).
    mutable std::shared_mutex m_shaderModuleMutex;
    mutable std::mutex m_mutex;
    std::unordered_map<uint64_t, PipelineEntry> m_pipelines;
    std::unordered_map<uint64_t, VkShaderModule> m_shaderModules;
    std::unordered_map<uint64_t, std::vector<uint32_t>> m_spirvMemoryCache;

    std::vector<PrecacheJob> m_jobQueue;
    std::condition_variable m_queueCv;
    std::condition_variable m_idleCv;
    std::vector<std::thread> m_workers;
    uint32_t m_activeWorkers = 0;
    uint64_t m_nextSequence = 1;
    std::atomic<bool> m_stopWorkers{false};

    mutable std::atomic<uint64_t> m_hits{0};
    mutable std::atomic<uint64_t> m_misses{0};
    std::atomic<uint64_t> m_compiled{0};
    std::atomic<uint64_t> m_failed{0};
    std::atomic<uint64_t> m_diskBytes{0};
    std::atomic<uint64_t> m_spirvHits{0};
    std::atomic<uint64_t> m_spirvMisses{0};
    std::atomic<uint64_t> m_spirvDiskReads{0};
    std::atomic<uint64_t> m_spirvDiskWrites{0};
    bool m_loadedExistingCache = false;
};

} // namespace swg::nextgen::gl08

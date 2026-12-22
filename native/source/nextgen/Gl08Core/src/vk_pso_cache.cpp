#include "vk_pso_cache.hpp"

#include <algorithm>
#include <cstring>
#include <fstream>
#include <iomanip>
#include <sstream>

namespace swg::nextgen::gl08
{
namespace
{

constexpr char kCacheMagic[8] = {'G', 'L', '0', '8', 'P', 'S', 'O', 'C'};

template <typename T>
void hashPod(uint64_t& h, const T& value) noexcept
{
    const auto* ptr = reinterpret_cast<const uint8_t*>(&value);
    h = VkPsoCache::hashBytes(std::span<const uint8_t>(ptr, sizeof(T)), h);
}

void hashString(uint64_t& h, std::string_view str) noexcept
{
    const auto len = static_cast<uint64_t>(str.size());
    hashPod(h, len);
    if (!str.empty())
    {
        h = VkPsoCache::hashBytes(
            std::span<const uint8_t>(reinterpret_cast<const uint8_t*>(str.data()), str.size()), h);
    }
}

} // namespace

// ---------------------------------------------------------------------------
// Static hashing & validation helpers
// ---------------------------------------------------------------------------

uint64_t VkPsoCache::hashBytes(std::span<const uint8_t> bytes, uint64_t seed) noexcept
{
    uint64_t h = seed;
    for (uint8_t b : bytes)
    {
        h ^= static_cast<uint64_t>(b);
        h *= 1099511628211ull;
    }
    return h;
}

uint64_t VkPsoCache::computeSpirvKey(
    std::string_view logicalName,
    VkShaderStageFlagBits stage,
    std::string_view entryPoint,
    std::string_view defines) noexcept
{
    uint64_t h = 14695981039346656037ull;
    hashString(h, logicalName);
    const auto stageU32 = static_cast<uint32_t>(stage);
    hashPod(h, stageU32);
    hashString(h, entryPoint);
    hashString(h, defines);
    return h;
}

uint64_t VkPsoCache::computeGraphicsKey(const GraphicsPsoDesc& desc) noexcept
{
    uint64_t h = 14695981039346656037ull;
    const auto layoutVal = reinterpret_cast<uint64_t>(desc.layout);
    hashPod(h, layoutVal);

    const auto stageCount = static_cast<uint32_t>(desc.stages.size());
    hashPod(h, stageCount);
    for (const auto& s : desc.stages)
    {
        const auto stageU32 = static_cast<uint32_t>(s.stage);
        hashPod(h, stageU32);
        hashString(h, s.entryPoint);
        if (s.spirvKey != 0)
        {
            hashPod(h, s.spirvKey);
        }
        else if (!s.spirvCode.empty())
        {
            h = hashBytes(
                std::span<const uint8_t>(
                    reinterpret_cast<const uint8_t*>(s.spirvCode.data()),
                    s.spirvCode.size() * sizeof(uint32_t)),
                h);
        }
    }

    for (const auto& vb : desc.vertexBindings)
        hashPod(h, vb);
    for (const auto& va : desc.vertexAttributes)
        hashPod(h, va);

    hashPod(h, desc.topology);
    hashPod(h, desc.polygonMode);
    hashPod(h, desc.cullMode);
    hashPod(h, desc.frontFace);
    hashPod(h, desc.depthBiasEnable);
    hashPod(h, desc.depthBiasConstant);
    hashPod(h, desc.depthBiasSlope);
    hashPod(h, desc.samples);
    hashPod(h, desc.depthTestEnable);
    hashPod(h, desc.depthWriteEnable);
    hashPod(h, desc.depthCompareOp);
    hashPod(h, desc.stencilTestEnable);

    for (VkFormat fmt : desc.colorAttachmentFormats)
        hashPod(h, fmt);
    for (const auto& blend : desc.colorBlendAttachments)
        hashPod(h, blend);
    hashPod(h, desc.depthAttachmentFormat);
    hashPod(h, desc.stencilAttachmentFormat);
    for (VkDynamicState ds : desc.dynamicStates)
        hashPod(h, ds);

    return h;
}

uint64_t VkPsoCache::computeComputeKey(const ComputePsoDesc& desc) noexcept
{
    uint64_t h = 14695981039346656037ull;
    const auto layoutVal = reinterpret_cast<uint64_t>(desc.layout);
    hashPod(h, layoutVal);
    const auto stageU32 = static_cast<uint32_t>(desc.stage.stage);
    hashPod(h, stageU32);
    hashString(h, desc.stage.entryPoint);
    if (desc.stage.spirvKey != 0)
    {
        hashPod(h, desc.stage.spirvKey);
    }
    else if (!desc.stage.spirvCode.empty())
    {
        h = hashBytes(
            std::span<const uint8_t>(
                reinterpret_cast<const uint8_t*>(desc.stage.spirvCode.data()),
                desc.stage.spirvCode.size() * sizeof(uint32_t)),
            h);
    }
    return h;
}

bool VkPsoCache::isValidSpirv(std::span<const uint32_t> words) noexcept
{
    return !words.empty() && words[0] == kSpirvMagicNumber;
}

bool VkPsoCache::writeFileAtomic(const std::filesystem::path& target, std::span<const uint8_t> data)
{
    std::error_code ec;
    if (target.has_parent_path())
        std::filesystem::create_directories(target.parent_path(), ec);

    std::filesystem::path tmp = target;
    tmp += ".tmp";

    {
        std::ofstream out(tmp, std::ios::binary | std::ios::trunc);
        if (!out)
            return false;
        if (!data.empty())
            out.write(reinterpret_cast<const char*>(data.data()), static_cast<std::streamsize>(data.size()));
        out.flush();
        if (!out.good())
        {
            out.close();
            std::filesystem::remove(tmp, ec);
            return false;
        }
        out.close();
        if (out.fail())
        {
            std::filesystem::remove(tmp, ec);
            return false;
        }
    }

    std::filesystem::rename(tmp, target, ec);
    if (ec)
    {
        // Windows / cross-filesystem fallback: remove old and retry rename.
        std::filesystem::remove(target, ec);
        ec.clear();
        std::filesystem::rename(tmp, target, ec);
        if (ec)
        {
            std::filesystem::remove(tmp, ec);
            return false;
        }
    }
    return true;
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

VkPsoCache::~VkPsoCache()
{
    shutdown();
}

std::filesystem::path VkPsoCache::pipelineCachePath() const
{
    return m_config.cacheDirectory / m_config.pipelineCacheFilename;
}

std::filesystem::path VkPsoCache::spirvPath(uint64_t key) const
{
    std::ostringstream oss;
    oss << std::hex << std::setfill('0') << std::setw(16) << key << ".spv";
    return m_config.cacheDirectory / "spirv" / oss.str();
}

bool VkPsoCache::initialize(const VkDeviceContext& deviceCtx, const PsoCacheConfig& config)
{
    shutdown();

    if (!deviceCtx.isInitialized())
        return false;

    m_dispatch = &deviceCtx.dispatch();
    m_device = deviceCtx.device();
    m_deviceCaps = deviceCtx.capabilities();
    m_config = config;

    std::error_code ec;
    std::filesystem::create_directories(m_config.cacheDirectory, ec);
    if (m_config.enableSpirvDiskCache)
        std::filesystem::create_directories(m_config.cacheDirectory / "spirv", ec);

    m_loadedExistingCache = false;
    if (m_config.loadFromDiskOnInit)
        m_loadedExistingCache = loadPipelineCacheFromDisk();

    if (m_pipelineCache == VK_NULL_HANDLE)
    {
        if (!m_dispatch || !m_dispatch->vkCreatePipelineCache)
        {
            shutdown();
            return false;
        }
        VkPipelineCacheCreateInfo ci{};
        ci.sType = VK_STRUCTURE_TYPE_PIPELINE_CACHE_CREATE_INFO;
        if (m_dispatch->vkCreatePipelineCache(m_device, &ci, nullptr, &m_pipelineCache) != VK_SUCCESS)
        {
            shutdown();
            return false;
        }
    }

    m_stopWorkers.store(false, std::memory_order_release);
    const uint32_t workerCount = m_config.asyncWorkerThreads;
    m_workers.reserve(workerCount);
    for (uint32_t i = 0; i < workerCount; ++i)
    {
        m_workers.emplace_back([this]() { workerLoop(); });
    }

    return true;
}

void VkPsoCache::shutdown()
{
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_stopWorkers.store(true, std::memory_order_release);
    }
    m_queueCv.notify_all();

    for (auto& t : m_workers)
    {
        if (t.joinable())
            t.join();
    }
    m_workers.clear();

    if (m_config.saveToDiskOnShutdown && m_pipelineCache != VK_NULL_HANDLE)
        savePipelineCacheToDisk();

    std::unique_lock<std::shared_mutex> shaderLock(m_shaderModuleMutex);
    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_device != VK_NULL_HANDLE && m_dispatch)
    {
        for (auto& [key, entry] : m_pipelines)
        {
            if (entry.pipeline != VK_NULL_HANDLE && m_dispatch->vkDestroyPipeline)
                m_dispatch->vkDestroyPipeline(m_device, entry.pipeline, nullptr);
        }
        for (auto& [key, mod] : m_shaderModules)
        {
            if (mod != VK_NULL_HANDLE && m_dispatch->vkDestroyShaderModule)
                m_dispatch->vkDestroyShaderModule(m_device, mod, nullptr);
        }
        if (m_pipelineCache != VK_NULL_HANDLE && m_dispatch->vkDestroyPipelineCache)
            m_dispatch->vkDestroyPipelineCache(m_device, m_pipelineCache, nullptr);
    }

    m_pipelines.clear();
    m_shaderModules.clear();
    m_spirvMemoryCache.clear();
    m_jobQueue.clear();
    m_pipelineCache = VK_NULL_HANDLE;
    m_device = VK_NULL_HANDLE;
    m_dispatch = nullptr;
}

// ---------------------------------------------------------------------------
// VkPipelineCache disk serialization
// ---------------------------------------------------------------------------

bool VkPsoCache::loadPipelineCacheFromDisk()
{
    if (!m_dispatch || !m_dispatch->vkCreatePipelineCache || m_device == VK_NULL_HANDLE)
        return false;

    const auto path = pipelineCachePath();
    std::ifstream in(path, std::ios::binary | std::ios::ate);
    if (!in)
        return false;

    const std::streamoff rawSize = in.tellg();
    if (rawSize < 0 || static_cast<uint64_t>(rawSize) < sizeof(PsoCacheFileHeader))
        return false;
    const auto fileSize = static_cast<size_t>(rawSize);

    in.seekg(0, std::ios::beg);
    PsoCacheFileHeader hdr{};
    in.read(reinterpret_cast<char*>(&hdr), sizeof(hdr));
    if (!in.good())
        return false;

    if (std::memcmp(hdr.magic, kCacheMagic, sizeof(kCacheMagic)) != 0 ||
        hdr.version != kPsoCacheFormatVersion ||
        hdr.vendorId != m_deviceCaps.vendorId ||
        hdr.deviceId != m_deviceCaps.deviceId ||
        hdr.driverVersion != m_deviceCaps.driverVersion ||
        std::memcmp(hdr.pipelineCacheUuid, m_deviceCaps.pipelineCacheUuid, VK_UUID_SIZE) != 0)
    {
        return false;
    }

    if (static_cast<uint64_t>(fileSize - sizeof(PsoCacheFileHeader)) != hdr.payloadSize)
        return false;

    std::vector<uint8_t> payload(static_cast<size_t>(hdr.payloadSize));
    if (!payload.empty())
    {
        in.read(reinterpret_cast<char*>(payload.data()), static_cast<std::streamsize>(payload.size()));
        if (!in.good())
            return false;
    }

    if (hashBytes(payload) != hdr.payloadChecksum)
        return false;

    VkPipelineCacheCreateInfo ci{};
    ci.sType = VK_STRUCTURE_TYPE_PIPELINE_CACHE_CREATE_INFO;
    ci.initialDataSize = payload.size();
    ci.pInitialData = payload.empty() ? nullptr : payload.data();

    VkPipelineCache loadedCache = VK_NULL_HANDLE;
    if (m_dispatch->vkCreatePipelineCache(m_device, &ci, nullptr, &loadedCache) != VK_SUCCESS)
        return false;

    if (m_pipelineCache != VK_NULL_HANDLE && m_dispatch->vkDestroyPipelineCache)
        m_dispatch->vkDestroyPipelineCache(m_device, m_pipelineCache, nullptr);

    m_pipelineCache = loadedCache;
    m_diskBytes.store(static_cast<uint64_t>(fileSize), std::memory_order_relaxed);
    return true;
}

bool VkPsoCache::savePipelineCacheToDisk()
{
    if (m_pipelineCache == VK_NULL_HANDLE || !m_dispatch || !m_dispatch->vkGetPipelineCacheData)
        return false;

    std::vector<uint8_t> payload;
    constexpr int kMaxAttempts = 3;
    bool fetched = false;
    for (int attempt = 0; attempt < kMaxAttempts; ++attempt)
    {
        size_t dataSize = 0;
        if (m_dispatch->vkGetPipelineCacheData(m_device, m_pipelineCache, &dataSize, nullptr) != VK_SUCCESS)
            return false;

        payload.resize(dataSize);
        if (dataSize == 0)
        {
            fetched = true;
            break;
        }

        const VkResult res = m_dispatch->vkGetPipelineCacheData(m_device, m_pipelineCache, &dataSize, payload.data());
        if (res == VK_SUCCESS)
        {
            payload.resize(dataSize);
            fetched = true;
            break;
        }
        if (res != VK_INCOMPLETE)
            return false;
    }
    if (!fetched)
        return false;

    PsoCacheFileHeader hdr{};
    std::memcpy(hdr.magic, kCacheMagic, sizeof(kCacheMagic));
    hdr.version = kPsoCacheFormatVersion;
    hdr.vendorId = m_deviceCaps.vendorId;
    hdr.deviceId = m_deviceCaps.deviceId;
    hdr.driverVersion = m_deviceCaps.driverVersion;
    std::memcpy(hdr.pipelineCacheUuid, m_deviceCaps.pipelineCacheUuid, VK_UUID_SIZE);
    hdr.payloadSize = static_cast<uint64_t>(payload.size());
    hdr.payloadChecksum = hashBytes(payload);

    std::vector<uint8_t> fileData(sizeof(hdr) + payload.size());
    std::memcpy(fileData.data(), &hdr, sizeof(hdr));
    if (!payload.empty())
        std::memcpy(fileData.data() + sizeof(hdr), payload.data(), payload.size());

    if (!writeFileAtomic(pipelineCachePath(), fileData))
        return false;

    m_diskBytes.store(static_cast<uint64_t>(fileData.size()), std::memory_order_relaxed);
    return true;
}

bool VkPsoCache::mergePipelineCaches(std::span<const VkPipelineCache> sources)
{
    if (m_pipelineCache == VK_NULL_HANDLE || sources.empty() || !m_dispatch || !m_dispatch->vkMergePipelineCaches)
        return false;

    return m_dispatch->vkMergePipelineCaches(
        m_device,
        m_pipelineCache,
        static_cast<uint32_t>(sources.size()),
        sources.data()) == VK_SUCCESS;
}

// ---------------------------------------------------------------------------
// SPIR-V disk cache & VkShaderModule cache
// ---------------------------------------------------------------------------

bool VkPsoCache::storeSpirvToDisk(uint64_t key, std::span<const uint32_t> spirvWords)
{
    if (!isValidSpirv(spirvWords))
        return false;

    {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_spirvMemoryCache[key].assign(spirvWords.begin(), spirvWords.end());
    }

    if (!m_config.enableSpirvDiskCache)
        return true;

    const std::span<const uint8_t> bytes(
        reinterpret_cast<const uint8_t*>(spirvWords.data()),
        spirvWords.size() * sizeof(uint32_t));
    if (!writeFileAtomic(spirvPath(key), bytes))
        return false;

    m_spirvDiskWrites.fetch_add(1, std::memory_order_relaxed);
    return true;
}

bool VkPsoCache::loadSpirvFromDisk(uint64_t key, std::vector<uint32_t>& outWords)
{
    outWords.clear();
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_spirvMemoryCache.find(key);
        if (it != m_spirvMemoryCache.end())
        {
            outWords = it->second;
            m_spirvHits.fetch_add(1, std::memory_order_relaxed);
            return true;
        }
    }

    if (!m_config.enableSpirvDiskCache)
    {
        m_spirvMisses.fetch_add(1, std::memory_order_relaxed);
        return false;
    }

    const auto path = spirvPath(key);
    std::ifstream in(path, std::ios::binary | std::ios::ate);
    if (!in)
    {
        m_spirvMisses.fetch_add(1, std::memory_order_relaxed);
        return false;
    }

    const std::streamoff rawSize = in.tellg();
    if (rawSize <= 0 || (static_cast<uint64_t>(rawSize) % sizeof(uint32_t)) != 0)
    {
        m_spirvMisses.fetch_add(1, std::memory_order_relaxed);
        return false;
    }
    const auto byteSize = static_cast<size_t>(rawSize);

    in.seekg(0, std::ios::beg);
    outWords.resize(byteSize / sizeof(uint32_t));
    in.read(reinterpret_cast<char*>(outWords.data()), static_cast<std::streamsize>(byteSize));
    if (!in.good() || !isValidSpirv(outWords))
    {
        outWords.clear();
        m_spirvMisses.fetch_add(1, std::memory_order_relaxed);
        return false;
    }

    m_spirvDiskReads.fetch_add(1, std::memory_order_relaxed);
    m_spirvHits.fetch_add(1, std::memory_order_relaxed);

    {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_spirvMemoryCache[key] = outWords;
    }
    return true;
}

VkShaderModule VkPsoCache::getOrCreateShaderModule(uint64_t key, std::span<const uint32_t> spirvWords)
{
    if (!m_dispatch || !m_dispatch->vkCreateShaderModule || m_device == VK_NULL_HANDLE)
        return VK_NULL_HANDLE;

    {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_shaderModules.find(key);
        if (it != m_shaderModules.end())
        {
            m_spirvHits.fetch_add(1, std::memory_order_relaxed);
            return it->second;
        }
    }

    std::vector<uint32_t> loadedWords;
    std::span<const uint32_t> codeSpan = spirvWords;
    if (codeSpan.empty())
    {
        if (!loadSpirvFromDisk(key, loadedWords))
            return VK_NULL_HANDLE;
        codeSpan = loadedWords;
    }
    else
    {
        storeSpirvToDisk(key, codeSpan);
    }

    if (!isValidSpirv(codeSpan))
        return VK_NULL_HANDLE;

    VkShaderModuleCreateInfo ci{};
    ci.sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO;
    ci.codeSize = codeSpan.size() * sizeof(uint32_t);
    ci.pCode = codeSpan.data();

    VkShaderModule mod = VK_NULL_HANDLE;
    if (m_dispatch->vkCreateShaderModule(m_device, &ci, nullptr, &mod) != VK_SUCCESS)
        return VK_NULL_HANDLE;

    std::lock_guard<std::mutex> lock(m_mutex);
    auto [it, inserted] = m_shaderModules.emplace(key, mod);
    if (!inserted)
    {
        m_dispatch->vkDestroyShaderModule(m_device, mod, nullptr);
        return it->second;
    }
    return mod;
}

void VkPsoCache::clearShaderModuleCache()
{
    // GL08-013: Exclusive lock waits for all active async PSO worker and foreground compilations
    // to finish using cached VkShaderModule handles before destroying them.
    // Lock ordering: m_shaderModuleMutex MUST be acquired before m_mutex.
    std::unique_lock<std::shared_mutex> shaderLock(m_shaderModuleMutex);
    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_device != VK_NULL_HANDLE && m_dispatch && m_dispatch->vkDestroyShaderModule)
    {
        for (auto& [key, mod] : m_shaderModules)
        {
            if (mod != VK_NULL_HANDLE)
                m_dispatch->vkDestroyShaderModule(m_device, mod, nullptr);
        }
    }
    m_shaderModules.clear();
}

// ---------------------------------------------------------------------------
// Pipeline compilation (dynamic rendering graphics + compute)
// ---------------------------------------------------------------------------

VkPipeline VkPsoCache::compileGraphicsPipeline(const GraphicsPsoDesc& desc)
{
    if (!m_dispatch || !m_dispatch->vkCreateGraphicsPipelines || desc.stages.empty())
        return VK_NULL_HANDLE;

    // GL08-013: Hold shared lock across shader module lookup and vkCreateGraphicsPipelines()
    // so clearShaderModuleCache() cannot destroy modules mid-compilation.
    std::shared_lock<std::shared_mutex> shaderLock(m_shaderModuleMutex);

    std::vector<VkPipelineShaderStageCreateInfo> stageInfos;
    stageInfos.reserve(desc.stages.size());

    for (const auto& s : desc.stages)
    {
        const uint64_t modKey = (s.spirvKey != 0)
            ? s.spirvKey
            : hashBytes(std::span<const uint8_t>(
                  reinterpret_cast<const uint8_t*>(s.spirvCode.data()),
                  s.spirvCode.size() * sizeof(uint32_t)));
        VkShaderModule mod = getOrCreateShaderModule(modKey, s.spirvCode);
        if (mod == VK_NULL_HANDLE)
            return VK_NULL_HANDLE;

        VkPipelineShaderStageCreateInfo si{};
        si.sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
        si.stage = s.stage;
        si.module = mod;
        si.pName = s.entryPoint.c_str();
        stageInfos.push_back(si);
    }

    VkPipelineVertexInputStateCreateInfo vertexInput{};
    vertexInput.sType = VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO;
    vertexInput.vertexBindingDescriptionCount = static_cast<uint32_t>(desc.vertexBindings.size());
    vertexInput.pVertexBindingDescriptions = desc.vertexBindings.empty() ? nullptr : desc.vertexBindings.data();
    vertexInput.vertexAttributeDescriptionCount = static_cast<uint32_t>(desc.vertexAttributes.size());
    vertexInput.pVertexAttributeDescriptions = desc.vertexAttributes.empty() ? nullptr : desc.vertexAttributes.data();

    VkPipelineInputAssemblyStateCreateInfo inputAssembly{};
    inputAssembly.sType = VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO;
    inputAssembly.topology = desc.topology;

    VkPipelineViewportStateCreateInfo viewportState{};
    viewportState.sType = VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO;
    viewportState.viewportCount = 1;
    viewportState.scissorCount = 1;

    VkPipelineRasterizationStateCreateInfo raster{};
    raster.sType = VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO;
    raster.polygonMode = desc.polygonMode;
    raster.cullMode = desc.cullMode;
    raster.frontFace = desc.frontFace;
    raster.depthBiasEnable = desc.depthBiasEnable ? VK_TRUE : VK_FALSE;
    raster.depthBiasConstantFactor = desc.depthBiasConstant;
    raster.depthBiasSlopeFactor = desc.depthBiasSlope;
    raster.lineWidth = 1.0f;

    VkPipelineMultisampleStateCreateInfo msaa{};
    msaa.sType = VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO;
    msaa.rasterizationSamples = desc.samples;

    VkPipelineDepthStencilStateCreateInfo depthStencil{};
    depthStencil.sType = VK_STRUCTURE_TYPE_PIPELINE_DEPTH_STENCIL_STATE_CREATE_INFO;
    depthStencil.depthTestEnable = desc.depthTestEnable ? VK_TRUE : VK_FALSE;
    depthStencil.depthWriteEnable = desc.depthWriteEnable ? VK_TRUE : VK_FALSE;
    depthStencil.depthCompareOp = desc.depthCompareOp;
    depthStencil.stencilTestEnable = desc.stencilTestEnable ? VK_TRUE : VK_FALSE;

    std::vector<VkPipelineColorBlendAttachmentState> blendStates = desc.colorBlendAttachments;
    if (blendStates.size() < desc.colorAttachmentFormats.size())
    {
        VkPipelineColorBlendAttachmentState defaultBlend{};
        defaultBlend.colorWriteMask =
            VK_COLOR_COMPONENT_R_BIT | VK_COLOR_COMPONENT_G_BIT |
            VK_COLOR_COMPONENT_B_BIT | VK_COLOR_COMPONENT_A_BIT;
        blendStates.resize(desc.colorAttachmentFormats.size(), defaultBlend);
    }

    VkPipelineColorBlendStateCreateInfo colorBlend{};
    colorBlend.sType = VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO;
    colorBlend.attachmentCount = static_cast<uint32_t>(blendStates.size());
    colorBlend.pAttachments = blendStates.empty() ? nullptr : blendStates.data();

    VkPipelineDynamicStateCreateInfo dynamicState{};
    dynamicState.sType = VK_STRUCTURE_TYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO;
    dynamicState.dynamicStateCount = static_cast<uint32_t>(desc.dynamicStates.size());
    dynamicState.pDynamicStates = desc.dynamicStates.empty() ? nullptr : desc.dynamicStates.data();

    // Vulkan 1.3 Dynamic Rendering info (no VkRenderPass required!)
    VkPipelineRenderingCreateInfo renderingInfo{};
    renderingInfo.sType = VK_STRUCTURE_TYPE_PIPELINE_RENDERING_CREATE_INFO;
    renderingInfo.colorAttachmentCount = static_cast<uint32_t>(desc.colorAttachmentFormats.size());
    renderingInfo.pColorAttachmentFormats = desc.colorAttachmentFormats.empty() ? nullptr : desc.colorAttachmentFormats.data();
    renderingInfo.depthAttachmentFormat = desc.depthAttachmentFormat;
    renderingInfo.stencilAttachmentFormat = desc.stencilAttachmentFormat;

    VkGraphicsPipelineCreateInfo pci{};
    pci.sType = VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO;
    pci.pNext = &renderingInfo;
    pci.stageCount = static_cast<uint32_t>(stageInfos.size());
    pci.pStages = stageInfos.data();
    pci.pVertexInputState = &vertexInput;
    pci.pInputAssemblyState = &inputAssembly;
    pci.pViewportState = &viewportState;
    pci.pRasterizationState = &raster;
    pci.pMultisampleState = &msaa;
    pci.pDepthStencilState = &depthStencil;
    pci.pColorBlendState = &colorBlend;
    pci.pDynamicState = &dynamicState;
    pci.layout = desc.layout;

    VkPipeline pipeline = VK_NULL_HANDLE;
    const VkResult res = m_dispatch->vkCreateGraphicsPipelines(
        m_device,
        m_pipelineCache,
        1,
        &pci,
        nullptr,
        &pipeline);
    return (res == VK_SUCCESS) ? pipeline : VK_NULL_HANDLE;
}

VkPipeline VkPsoCache::compileComputePipeline(const ComputePsoDesc& desc)
{
    if (!m_dispatch || !m_dispatch->vkCreateComputePipelines)
        return VK_NULL_HANDLE;

    // GL08-013: Hold shared lock across shader module lookup and vkCreateComputePipelines()
    // so clearShaderModuleCache() cannot destroy modules mid-compilation.
    std::shared_lock<std::shared_mutex> shaderLock(m_shaderModuleMutex);

    const uint64_t modKey = (desc.stage.spirvKey != 0)
        ? desc.stage.spirvKey
        : hashBytes(std::span<const uint8_t>(
              reinterpret_cast<const uint8_t*>(desc.stage.spirvCode.data()),
              desc.stage.spirvCode.size() * sizeof(uint32_t)));
    VkShaderModule mod = getOrCreateShaderModule(modKey, desc.stage.spirvCode);
    if (mod == VK_NULL_HANDLE)
        return VK_NULL_HANDLE;

    VkComputePipelineCreateInfo pci{};
    pci.sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO;
    pci.stage.sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
    pci.stage.stage = VK_SHADER_STAGE_COMPUTE_BIT;
    pci.stage.module = mod;
    pci.stage.pName = desc.stage.entryPoint.c_str();
    pci.layout = desc.layout;

    VkPipeline pipeline = VK_NULL_HANDLE;
    const VkResult res = m_dispatch->vkCreateComputePipelines(
        m_device,
        m_pipelineCache,
        1,
        &pci,
        nullptr,
        &pipeline);
    return (res == VK_SUCCESS) ? pipeline : VK_NULL_HANDLE;
}

// ---------------------------------------------------------------------------
// Async precaching queue
// ---------------------------------------------------------------------------

void VkPsoCache::workerLoop()
{
    while (true)
    {
        PrecacheJob job{};
        {
            std::unique_lock<std::mutex> lock(m_mutex);
            m_queueCv.wait(lock, [this]() {
                return m_stopWorkers.load(std::memory_order_acquire) || !m_jobQueue.empty();
            });

            if (m_jobQueue.empty())
            {
                if (m_stopWorkers.load(std::memory_order_acquire))
                    return;
                continue;
            }

            // Pick highest priority (and earliest sequence within same priority).
            auto bestIt = m_jobQueue.begin();
            for (auto it = m_jobQueue.begin(); it != m_jobQueue.end(); ++it)
            {
                if (static_cast<uint8_t>(it->priority) > static_cast<uint8_t>(bestIt->priority) ||
                    (it->priority == bestIt->priority && it->sequence < bestIt->sequence))
                {
                    bestIt = it;
                }
            }
            job = std::move(*bestIt);
            m_jobQueue.erase(bestIt);

            auto& entry = m_pipelines[job.key];
            if (entry.status == PsoStatus::Ready || entry.status == PsoStatus::Failed)
                continue;

            entry.status = PsoStatus::Compiling;
            ++m_activeWorkers;
        }

        VkPipeline pipeline = job.isCompute
            ? compileComputePipeline(job.computeDesc)
            : compileGraphicsPipeline(job.graphicsDesc);

        {
            std::lock_guard<std::mutex> lock(m_mutex);
            auto& entry = m_pipelines[job.key];
            if (pipeline != VK_NULL_HANDLE)
            {
                if (entry.pipeline == VK_NULL_HANDLE)
                {
                    entry.pipeline = pipeline;
                    entry.status = PsoStatus::Ready;
                    m_compiled.fetch_add(1, std::memory_order_relaxed);
                }
                else
                {
                    // Another thread finished this key first; discard duplicate.
                    m_dispatch->vkDestroyPipeline(m_device, pipeline, nullptr);
                }
            }
            else
            {
                entry.status = PsoStatus::Failed;
                m_failed.fetch_add(1, std::memory_order_relaxed);
            }

            if (m_activeWorkers > 0)
                --m_activeWorkers;
            if (m_activeWorkers == 0 && m_jobQueue.empty())
                m_idleCv.notify_all();
        }
    }
}

uint64_t VkPsoCache::enqueueGraphicsPrecache(const GraphicsPsoDesc& desc, PsoPriority priority)
{
    const uint64_t key = computeGraphicsKey(desc);
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_pipelines.find(key);
        if (it != m_pipelines.end() && it->second.status != PsoStatus::Unknown)
            return key;

        m_pipelines[key] = PipelineEntry{VK_NULL_HANDLE, PsoStatus::Pending};

        if (m_workers.empty())
        {
            // No background workers configured; compile inline when requested via getGraphicsPipeline().
            PrecacheJob job{};
            job.key = key;
            job.priority = priority;
            job.sequence = m_nextSequence++;
            job.isCompute = false;
            job.graphicsDesc = desc;
            m_jobQueue.push_back(std::move(job));
            return key;
        }

        PrecacheJob job{};
        job.key = key;
        job.priority = priority;
        job.sequence = m_nextSequence++;
        job.isCompute = false;
        job.graphicsDesc = desc;
        m_jobQueue.push_back(std::move(job));
    }
    m_queueCv.notify_one();
    return key;
}

uint64_t VkPsoCache::enqueueComputePrecache(const ComputePsoDesc& desc, PsoPriority priority)
{
    const uint64_t key = computeComputeKey(desc);
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_pipelines.find(key);
        if (it != m_pipelines.end() && it->second.status != PsoStatus::Unknown)
            return key;

        m_pipelines[key] = PipelineEntry{VK_NULL_HANDLE, PsoStatus::Pending};

        PrecacheJob job{};
        job.key = key;
        job.priority = priority;
        job.sequence = m_nextSequence++;
        job.isCompute = true;
        job.computeDesc = desc;
        m_jobQueue.push_back(std::move(job));
    }
    m_queueCv.notify_one();
    return key;
}

void VkPsoCache::waitForAllPrecache()
{
    std::unique_lock<std::mutex> lock(m_mutex);
    if (m_workers.empty())
    {
        // Drain inline if single-threaded mode.
        while (!m_jobQueue.empty())
        {
            PrecacheJob job = std::move(m_jobQueue.back());
            m_jobQueue.pop_back();
            lock.unlock();
            VkPipeline p = job.isCompute ? compileComputePipeline(job.computeDesc) : compileGraphicsPipeline(job.graphicsDesc);
            lock.lock();
            auto& entry = m_pipelines[job.key];
            if (p != VK_NULL_HANDLE)
            {
                entry.pipeline = p;
                entry.status = PsoStatus::Ready;
                m_compiled.fetch_add(1, std::memory_order_relaxed);
            }
            else
            {
                entry.status = PsoStatus::Failed;
                m_failed.fetch_add(1, std::memory_order_relaxed);
            }
        }
        return;
    }

    m_idleCv.wait(lock, [this]() { return m_jobQueue.empty() && m_activeWorkers == 0; });
}

VkPipeline VkPsoCache::getGraphicsPipeline(const GraphicsPsoDesc& desc)
{
    const uint64_t key = computeGraphicsKey(desc);
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_pipelines.find(key);
        if (it != m_pipelines.end() && it->second.status == PsoStatus::Ready)
        {
            m_hits.fetch_add(1, std::memory_order_relaxed);
            return it->second.pipeline;
        }
    }

    m_misses.fetch_add(1, std::memory_order_relaxed);
    VkPipeline pipeline = compileGraphicsPipeline(desc);

    std::lock_guard<std::mutex> lock(m_mutex);
    auto& entry = m_pipelines[key];
    if (entry.status == PsoStatus::Ready && entry.pipeline != VK_NULL_HANDLE)
    {
        if (pipeline != VK_NULL_HANDLE)
            m_dispatch->vkDestroyPipeline(m_device, pipeline, nullptr);
        return entry.pipeline;
    }

    if (pipeline != VK_NULL_HANDLE)
    {
        entry.pipeline = pipeline;
        entry.status = PsoStatus::Ready;
        m_compiled.fetch_add(1, std::memory_order_relaxed);
    }
    else
    {
        entry.status = PsoStatus::Failed;
        m_failed.fetch_add(1, std::memory_order_relaxed);
    }
    return entry.pipeline;
}

VkPipeline VkPsoCache::getComputePipeline(const ComputePsoDesc& desc)
{
    const uint64_t key = computeComputeKey(desc);
    {
        std::lock_guard<std::mutex> lock(m_mutex);
        auto it = m_pipelines.find(key);
        if (it != m_pipelines.end() && it->second.status == PsoStatus::Ready)
        {
            m_hits.fetch_add(1, std::memory_order_relaxed);
            return it->second.pipeline;
        }
    }

    m_misses.fetch_add(1, std::memory_order_relaxed);
    VkPipeline pipeline = compileComputePipeline(desc);

    std::lock_guard<std::mutex> lock(m_mutex);
    auto& entry = m_pipelines[key];
    if (entry.status == PsoStatus::Ready && entry.pipeline != VK_NULL_HANDLE)
    {
        if (pipeline != VK_NULL_HANDLE)
            m_dispatch->vkDestroyPipeline(m_device, pipeline, nullptr);
        return entry.pipeline;
    }

    if (pipeline != VK_NULL_HANDLE)
    {
        entry.pipeline = pipeline;
        entry.status = PsoStatus::Ready;
        m_compiled.fetch_add(1, std::memory_order_relaxed);
    }
    else
    {
        entry.status = PsoStatus::Failed;
        m_failed.fetch_add(1, std::memory_order_relaxed);
    }
    return entry.pipeline;
}

VkPipeline VkPsoCache::findPipeline(uint64_t key) const
{
    std::lock_guard<std::mutex> lock(m_mutex);
    auto it = m_pipelines.find(key);
    if (it != m_pipelines.end() && it->second.status == PsoStatus::Ready)
    {
        m_hits.fetch_add(1, std::memory_order_relaxed);
        return it->second.pipeline;
    }
    m_misses.fetch_add(1, std::memory_order_relaxed);
    return VK_NULL_HANDLE;
}

PsoStatus VkPsoCache::pipelineStatus(uint64_t key) const
{
    std::lock_guard<std::mutex> lock(m_mutex);
    auto it = m_pipelines.find(key);
    return (it != m_pipelines.end()) ? it->second.status : PsoStatus::Unknown;
}

PsoCacheStats VkPsoCache::stats() const
{
    std::lock_guard<std::mutex> lock(m_mutex);
    PsoCacheStats s{};
    s.pipelineHits = m_hits.load(std::memory_order_relaxed);
    s.pipelineMisses = m_misses.load(std::memory_order_relaxed);
    s.pipelinesCompiled = m_compiled.load(std::memory_order_relaxed);
    s.pipelinesFailed = m_failed.load(std::memory_order_relaxed);
    s.queuedPrecacheJobs = static_cast<uint32_t>(m_jobQueue.size());
    s.cachedPipelineCount = static_cast<uint32_t>(m_pipelines.size());
    s.pipelineCacheDiskBytes = m_diskBytes.load(std::memory_order_relaxed);
    s.spirvCacheHits = m_spirvHits.load(std::memory_order_relaxed);
    s.spirvCacheMisses = m_spirvMisses.load(std::memory_order_relaxed);
    s.spirvDiskReads = m_spirvDiskReads.load(std::memory_order_relaxed);
    s.spirvDiskWrites = m_spirvDiskWrites.load(std::memory_order_relaxed);
    s.cachedShaderModuleCount = static_cast<uint32_t>(m_shaderModules.size());
    s.loadedExistingPipelineCache = m_loadedExistingCache;
    return s;
}

} // namespace swg::nextgen::gl08

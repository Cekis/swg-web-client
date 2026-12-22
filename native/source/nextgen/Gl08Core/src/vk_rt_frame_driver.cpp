// ======================================================================
//
// vk_rt_frame_driver.cpp
//
// Implementation of VkRtFrameDriver: standalone C++20 orchestrator for
// all Gl08Core/rt/ subsystems and all 7 validated rt/*.spv shaders.
//
// ======================================================================

#include "vk_rt_frame_driver.hpp"

#include <algorithm>
#include <string>

namespace swg::nextgen::gl08
{

namespace
{

constexpr std::string_view stripSuffix(std::string_view value, std::string_view suffix) noexcept
{
    if (value.size() >= suffix.size() &&
        value.substr(value.size() - suffix.size()) == suffix)
    {
        return value.substr(0u, value.size() - suffix.size());
    }
    return value;
}

constexpr std::string_view stripLeadingDir(std::string_view value) noexcept
{
    const std::size_t slash = value.find_last_of('/');
    if (slash != std::string_view::npos)
    {
        return value.substr(slash + 1u);
    }
    return value;
}

} // namespace

std::string_view rtDriverStatusName(RtDriverStatus status) noexcept
{
    switch (status)
    {
    case RtDriverStatus::Uninitialized:          return "Uninitialized";
    case RtDriverStatus::Active:                 return "Active";
    case RtDriverStatus::DisabledByConfig:       return "DisabledByConfig";
    case RtDriverStatus::FallbackNoRtExtensions: return "FallbackNoRtExtensions";
    case RtDriverStatus::FallbackShadersMissing: return "FallbackShadersMissing";
    case RtDriverStatus::FallbackInitFailed:     return "FallbackInitFailed";
    }
    return "Unknown";
}

VkRtFrameDriver::~VkRtFrameDriver()
{
    shutdown();
}

std::optional<std::size_t> VkRtFrameDriver::rtShaderSlotIndex(SpvShaderId id) noexcept
{
    for (std::size_t i = 0u; i < kRtSpvShaderCount; ++i)
    {
        if (kRtSpvShaderIds[i] == id)
        {
            return i;
        }
    }
    return std::nullopt;
}

std::optional<SpvShaderId> VkRtFrameDriver::resolveRtShaderId(std::string_view request) noexcept
{
    if (request.empty())
    {
        return std::nullopt;
    }

    auto tryMatch = [](std::string_view candidate) noexcept -> std::optional<SpvShaderId> {
        const auto id = findSpvShaderByName(candidate);
        if (!id.has_value())
        {
            return std::nullopt;
        }
        const SpvShaderInfo* info = tryGetSpvShaderInfo(*id);
        if (info == nullptr || info->subdir != "rt")
        {
            return std::nullopt;
        }
        return id;
    };

    if (const auto exact = tryMatch(request); exact.has_value())
    {
        return exact;
    }

    // Handle pass-local filenames such as "rt_shadows.comp.spv" or "svgf_temporal.spv".
    const std::string_view strippedCompSpv = stripSuffix(request, ".comp.spv");
    if (strippedCompSpv.size() != request.size())
    {
        if (const auto id = tryMatch(strippedCompSpv); id.has_value())
        {
            return id;
        }
        if (const auto id = tryMatch(stripLeadingDir(strippedCompSpv)); id.has_value())
        {
            return id;
        }
    }

    const std::string_view strippedSpv = stripSuffix(request, ".spv");
    if (strippedSpv.size() != request.size())
    {
        if (const auto id = tryMatch(strippedSpv); id.has_value())
        {
            return id;
        }
        if (const auto id = tryMatch(stripLeadingDir(strippedSpv)); id.has_value())
        {
            return id;
        }
    }

    return tryMatch(stripLeadingDir(request));
}

RtSpvLoadReport VkRtFrameDriver::preloadAndValidateRtShaders(
    const std::filesystem::path& overrideDir,
    std::array<std::vector<uint32_t>, kRtSpvShaderCount>* outWords)
{
    RtSpvLoadReport report{};

    for (std::size_t i = 0u; i < kRtSpvShaderCount; ++i)
    {
        const SpvShaderId id = kRtSpvShaderIds[i];
        const SpvShaderInfo& info = getSpvShaderInfo(id);

        RtSpvShaderStatus& entry = report.shaders[i];
        entry.id = id;
        entry.canonicalName = info.name;

        SpvLoadResult loaded = loadSpvShader(id, overrideDir);
        entry.errorCode = loaded.errorCode;
        entry.resolvedPath = loaded.resolvedPath.string();

        if (!loaded.ok)
        {
            entry.loaded = false;
            entry.error = loaded.error;
            if (outWords != nullptr)
            {
                (*outWords)[i].clear();
            }
            continue;
        }

        entry.loaded = true;
        entry.byteSize = loaded.byteSize();
        entry.versionMajor = loaded.versionMajor();
        entry.versionMinor = loaded.versionMinor();
        ++report.loadedCount;

        if (outWords != nullptr)
        {
            (*outWords)[i] = std::move(loaded.words);
        }
    }

    return report;
}

bool VkRtFrameDriver::hasRequiredRtEntryPoints() const noexcept
{
    return m_dispatch.isValid() &&
           m_dispatch.vkCreateShaderModule != nullptr &&
           m_dispatch.vkDestroyShaderModule != nullptr &&
           m_dispatch.vkCreateDescriptorSetLayout != nullptr &&
           m_dispatch.vkDestroyDescriptorSetLayout != nullptr &&
           m_dispatch.vkCreateDescriptorPool != nullptr &&
           m_dispatch.vkDestroyDescriptorPool != nullptr &&
           m_dispatch.vkAllocateDescriptorSets != nullptr &&
           m_dispatch.vkUpdateDescriptorSets != nullptr &&
           m_dispatch.vkCreatePipelineLayout != nullptr &&
           m_dispatch.vkDestroyPipelineLayout != nullptr &&
           m_dispatch.vkCreateComputePipelines != nullptr &&
           m_dispatch.vkDestroyPipeline != nullptr &&
           m_dispatch.vkCmdBindPipeline != nullptr &&
           m_dispatch.vkCmdBindDescriptorSets != nullptr &&
           m_dispatch.vkCmdDispatch != nullptr &&
           m_dispatch.vkGetBufferDeviceAddress != nullptr &&
           m_dispatch.vkCreateAccelerationStructureKHR != nullptr &&
           m_dispatch.vkDestroyAccelerationStructureKHR != nullptr &&
           m_dispatch.vkGetAccelerationStructureBuildSizesKHR != nullptr &&
           m_dispatch.vkGetAccelerationStructureDeviceAddressKHR != nullptr &&
           m_dispatch.vkCmdBuildAccelerationStructuresKHR != nullptr;
}

bool VkRtFrameDriver::hasRequiredOmmEntryPoints() const noexcept
{
    return m_dispatch.caps.isOpacityMicromapReady() &&
           m_dispatch.vkCreateMicromapEXT != nullptr &&
           m_dispatch.vkDestroyMicromapEXT != nullptr &&
           m_dispatch.vkGetMicromapBuildSizesEXT != nullptr &&
           m_dispatch.vkCmdBuildMicromapsEXT != nullptr;
}

rt::SpirvLoaderFn VkRtFrameDriver::makeSpirvLoader() const
{
    return [this](std::string_view shaderName) -> std::vector<uint32_t> {
        const auto id = resolveRtShaderId(shaderName);
        if (!id.has_value())
        {
            log(2, "VkRtFrameDriver: unrecognized RT shader request '" + std::string(shaderName) + "'.");
            return {};
        }

        const auto slot = rtShaderSlotIndex(*id);
        if (!slot.has_value() || m_spvCache[*slot].empty())
        {
            log(2, "VkRtFrameDriver: RT shader not preloaded '" + std::string(shaderName) + "'.");
            return {};
        }

        return m_spvCache[*slot];
    };
}

void VkRtFrameDriver::log(int severity, std::string_view message) const
{
    if (m_cfg.logFn)
    {
        m_cfg.logFn(severity, message);
    }
}

bool VkRtFrameDriver::init(const VkRtFrameDriverInitInfo& info)
{
    // Always start from a clean slate (supports safe re-initialization).
    shutdown();

    m_cfg = info.config;
    m_cfg.framesInFlight = std::max(1u, m_cfg.framesInFlight);

    if (!m_cfg.enabled)
    {
        m_status = RtDriverStatus::DisabledByConfig;
        log(0, "VkRtFrameDriver: disabled by configuration; raster fallback active.");
        return false;
    }

    if (info.device == VK_NULL_HANDLE || info.getDeviceProcAddr == nullptr)
    {
        m_status = RtDriverStatus::FallbackInitFailed;
        log(2, "VkRtFrameDriver: invalid Vulkan device or vkGetDeviceProcAddr; raster fallback active.");
        return false;
    }

    // Step 1: Probe capabilities before loading the RT dispatch table so devices
    // without hardware RT extensions fail fast into FallbackNoRtExtensions.
    rt::RtCapabilities caps{};
    if (info.preProbedCaps.has_value())
    {
        caps = *info.preProbedCaps;
    }
    else if (info.physicalDevice != VK_NULL_HANDLE && info.getInstanceProcAddr != nullptr)
    {
        caps = rt::probeRtCapabilities(
            info.physicalDevice,
            info.getInstanceProcAddr,
            info.instance,
            info.enabledDeviceExtensions);
    }

    if (!caps.isHardwareRtReady())
    {
        const std::string reason =
            "VkRtFrameDriver: hardware RT unavailable (bda=" +
            std::to_string(caps.hasBufferDeviceAddress ? 1 : 0) +
            ", as=" + std::to_string(caps.hasAccelerationStructure ? 1 : 0) +
            ", rq=" + std::to_string(caps.hasRayQuery ? 1 : 0) +
            "); raster fallback active.";
        shutdown();
        m_status = RtDriverStatus::FallbackNoRtExtensions;
        log(1, reason);
        return false;
    }

    m_dispatch.logFn = m_cfg.logFn;
    if (!m_dispatch.load(
            info.instance,
            info.physicalDevice,
            info.device,
            info.getInstanceProcAddr,
            info.getDeviceProcAddr,
            caps))
    {
        shutdown();
        m_status = RtDriverStatus::FallbackInitFailed;
        log(2, "VkRtFrameDriver: failed to load Vulkan RT dispatch table; raster fallback active.");
        return false;
    }

    if (!m_dispatch.caps.isHardwareRtReady() || !hasRequiredRtEntryPoints())
    {
        const std::string reason =
            "VkRtFrameDriver: required RT entry points unavailable (bda=" +
            std::to_string(m_dispatch.caps.hasBufferDeviceAddress ? 1 : 0) +
            ", as=" + std::to_string(m_dispatch.caps.hasAccelerationStructure ? 1 : 0) +
            ", rq=" + std::to_string(m_dispatch.caps.hasRayQuery ? 1 : 0) +
            ", entryPoints=" + std::to_string(hasRequiredRtEntryPoints() ? 1 : 0) +
            "); raster fallback active.";
        shutdown();
        m_status = RtDriverStatus::FallbackNoRtExtensions;
        log(1, reason);
        return false;
    }

    // Step 2: Preload and validate all 7 rt/*.spv shaders via vk_spv_loader.hpp.
    m_spvReport = preloadAndValidateRtShaders(m_cfg.spvOverrideDir, &m_spvCache);
    if (!m_spvReport.allLoaded())
    {
        for (const RtSpvShaderStatus& entry : m_spvReport.shaders)
        {
            if (!entry.loaded)
            {
                log(2, "VkRtFrameDriver: failed to load RT shader '" +
                           std::string(entry.canonicalName) + "': " + entry.error);
            }
        }
        const RtSpvLoadReport preservedReport = m_spvReport;
        shutdown();
        m_spvReport = preservedReport;
        m_status = RtDriverStatus::FallbackShadersMissing;
        log(1, "VkRtFrameDriver: missing/invalid rt/*.spv shader(s); raster fallback active.");
        return false;
    }

    const rt::SpirvLoaderFn spvLoader = makeSpirvLoader();

    // Step 3: Static BLAS cache.
    if (m_cfg.enableStaticBlas)
    {
        if (!m_staticBlasCache.init(
                &m_dispatch,
                m_cfg.staticBlasVramBudgetBytes,
                m_cfg.staticBlasScratchPoolBytes,
                m_cfg.maxPendingCompactions))
        {
            shutdown();
            m_status = RtDriverStatus::FallbackInitFailed;
            log(2, "VkRtFrameDriver: StaticBlasCache::init failed; raster fallback active.");
            return false;
        }
        m_staticBlasReady = true;
    }

    // Step 4: Dynamic BLAS ring for CPU-skinned meshes.
    if (m_cfg.enableDynamicBlas)
    {
        if (!m_dynamicBlasRing.init(
                &m_dispatch,
                m_cfg.framesInFlight,
                m_cfg.dynamicBlasScratchPerFrameBytes,
                m_cfg.dynamicBlasUploadPerFrameBytes))
        {
            shutdown();
            m_status = RtDriverStatus::FallbackInitFailed;
            log(2, "VkRtFrameDriver: DynamicBlasRing::init failed; raster fallback active.");
            return false;
        }
        m_dynamicBlasReady = true;
    }

    // Step 5: Optional Opacity Micromap builder (graceful fallback if OMM is absent).
    if (m_cfg.enableOpacityMicromap && hasRequiredOmmEntryPoints())
    {
        if (m_ommBuilder.init(&m_dispatch, m_cfg.ommScratchBudgetBytes))
        {
            m_ommActive = true;
        }
        else
        {
            m_ommBuilder.destroy();
            m_ommActive = false;
            log(1, "VkRtFrameDriver: OpacityMicromapBuilder::init failed; falling back to alpha-test ray query.");
        }
    }
    else if (m_cfg.enableOpacityMicromap)
    {
        log(0, "VkRtFrameDriver: VK_EXT_opacity_micromap absent; alpha-tested foliage will use ray-query fallback.");
    }

    // Step 6: Per-frame TLAS builder.
    if (!m_tlasBuilder.init(&m_dispatch, m_cfg.maxTlasInstances, m_cfg.framesInFlight))
    {
        shutdown();
        m_status = RtDriverStatus::FallbackInitFailed;
        log(2, "VkRtFrameDriver: TlasBuilder::init failed; raster fallback active.");
        return false;
    }
    m_tlasReady = true;

    // Step 7: RT Shadows pass.
    if (m_cfg.enableShadows && m_cfg.shadows.enabled)
    {
        rt::RtShadowsConfig shadowCfg = m_cfg.shadows;
        shadowCfg.enabled = true;
        if (!m_shadows.init(&m_dispatch, spvLoader, shadowCfg))
        {
            shutdown();
            m_status = RtDriverStatus::FallbackInitFailed;
            log(2, "VkRtFrameDriver: RtShadowsPass::init failed; raster fallback active.");
            return false;
        }
    }

    // Step 8: RT Reflections pass.
    if (m_cfg.enableReflections && m_cfg.reflections.enabled)
    {
        rt::RtReflectionsConfig reflCfg = m_cfg.reflections;
        reflCfg.enabled = true;
        if (!m_reflections.init(&m_dispatch, spvLoader, reflCfg))
        {
            shutdown();
            m_status = RtDriverStatus::FallbackInitFailed;
            log(2, "VkRtFrameDriver: RtReflectionsPass::init failed; raster fallback active.");
            return false;
        }
    }

    // Step 9: RT Ambient Occlusion pass.
    if (m_cfg.enableRtao && m_cfg.rtao.enabled)
    {
        rt::RtAoConfig rtaoCfg = m_cfg.rtao;
        rtaoCfg.enabled = true;
        if (!m_rtao.init(&m_dispatch, spvLoader, rtaoCfg))
        {
            shutdown();
            m_status = RtDriverStatus::FallbackInitFailed;
            log(2, "VkRtFrameDriver: RtAoPass::init failed; raster fallback active.");
            return false;
        }
    }

    // Step 10: DDGI probe volume pass.
    if (m_cfg.enableDdgi && m_cfg.ddgi.enabled)
    {
        rt::DdgiConfig ddgiCfg = m_cfg.ddgi;
        ddgiCfg.enabled = true;
        if (!m_ddgi.init(&m_dispatch, spvLoader, ddgiCfg))
        {
            shutdown();
            m_status = RtDriverStatus::FallbackInitFailed;
            log(2, "VkRtFrameDriver: DdgiPass::init failed; raster fallback active.");
            return false;
        }
    }

    // Step 11: Temporal/spatial SVGF denoiser.
    if (m_cfg.enableSvgfDenoise)
    {
        if (!m_svgf.init(&m_dispatch, spvLoader, m_cfg.svgf))
        {
            shutdown();
            m_status = RtDriverStatus::FallbackInitFailed;
            log(2, "VkRtFrameDriver: SvgfDenoiser::init failed; raster fallback active.");
            return false;
        }
    }

    m_status = RtDriverStatus::Active;

    // Optional initial allocation of resolution-dependent targets.
    if (m_cfg.initialWidth > 0u && m_cfg.initialHeight > 0u)
    {
        if (!resize(m_cfg.initialWidth, m_cfg.initialHeight))
        {
            shutdown();
            m_status = RtDriverStatus::FallbackInitFailed;
            log(2, "VkRtFrameDriver: initial resize failed; raster fallback active.");
            return false;
        }
    }

    log(0, "VkRtFrameDriver: active (7/7 rt/*.spv loaded, omm=" +
               std::to_string(m_ommActive ? 1 : 0) + ").");
    return true;
}

bool VkRtFrameDriver::resize(uint32_t width, uint32_t height)
{
    if (m_status == RtDriverStatus::Uninitialized || width == 0u || height == 0u)
    {
        return false;
    }

    bool ok = true;
    if (m_shadows.isReady())
    {
        ok &= m_shadows.resize(width, height);
    }
    if (m_reflections.isReady())
    {
        ok &= m_reflections.resize(width, height);
    }
    if (m_rtao.isReady())
    {
        ok &= m_rtao.resize(width, height);
    }
    if (m_svgf.isReady())
    {
        ok &= m_svgf.resize(width, height);
    }

    if (ok)
    {
        m_width = width;
        m_height = height;
    }
    else
    {
        log(2, "VkRtFrameDriver: resize(" + std::to_string(width) + "x" +
                   std::to_string(height) + ") failed.");
    }
    return ok;
}

VkRtFrameOutputs VkRtFrameDriver::recordFrame(VkCommandBuffer cmd, const VkRtFrameInputs& inputs)
{
    VkRtFrameOutputs out{};
    out.frameIndex = inputs.frameIndex;
    out.ommActive = m_ommActive;

    if (!isActive() || !m_tlasReady || cmd == VK_NULL_HANDLE ||
        inputs.width == 0u || inputs.height == 0u)
    {
        return out;
    }

    if (m_width != inputs.width || m_height != inputs.height)
    {
        if (!resize(inputs.width, inputs.height))
        {
            return out;
        }
    }

    out.active = true;

    // 1. Optional Opacity Micromap maintenance & builds.
    if (m_ommActive)
    {
        if (m_cfg.ommEvictionAgeFrames > 0u && inputs.frameIndex > m_cfg.ommEvictionAgeFrames)
        {
            m_ommBuilder.evictOlderThan(inputs.frameIndex - m_cfg.ommEvictionAgeFrames);
        }
        for (const rt::OmmBuildRequest& req : inputs.ommBuildRequests)
        {
            (void)m_ommBuilder.getOrBuild(cmd, inputs.frameIndex, req);
        }
    }

    // 2. Static BLAS cache maintenance & optional synchronous builds.
    if (m_staticBlasReady)
    {
        m_staticBlasCache.beginFrame(inputs.frameIndex, cmd);
        for (const rt::StaticBlasBuildDesc& desc : inputs.staticBlasRequests)
        {
            (void)m_staticBlasCache.getOrBuild(cmd, inputs.frameIndex, desc);
        }
    }

    // 3. Dynamic skinned BLAS ring builds/refits + post-build barrier before TLAS.
    if (m_dynamicBlasReady)
    {
        m_dynamicBlasRing.beginFrame(inputs.frameIndex);
        if (m_cfg.dynamicBlasPruneAgeFrames > 0u && inputs.frameIndex > m_cfg.dynamicBlasPruneAgeFrames)
        {
            m_dynamicBlasRing.pruneUnused(inputs.frameIndex - m_cfg.dynamicBlasPruneAgeFrames);
        }
        for (const rt::DynamicSkinnedMeshDesc& mesh : inputs.dynamicSkinnedMeshes)
        {
            (void)m_dynamicBlasRing.buildOrRefit(cmd, mesh);
        }
        if (!inputs.dynamicSkinnedMeshes.empty())
        {
            m_dynamicBlasRing.insertPostBuildBarrier(cmd);
        }
    }

    // 4. TLAS update (explicitly filters ShadowVolume and 2D UI transformed draws).
    const bool tlasBuilt = m_tlasBuilder.buildFrame(cmd, inputs.frameIndex, inputs.instances);
    out.tlasStats = m_tlasBuilder.lastStats();
    const VkAccelerationStructureKHR tlas = m_tlasBuilder.currentTlas();
    if (!tlasBuilt || tlas == VK_NULL_HANDLE)
    {
        return out;
    }

    const rt::GpuBuffer& metaBuffer = m_tlasBuilder.currentMetadataBuffer();
    if (!metaBuffer.valid() || metaBuffer.size == 0u)
    {
        return out;
    }

    out.tlasValid = true;
    out.tlas = tlas;

    const uint32_t frameIndex32 = static_cast<uint32_t>(inputs.frameIndex);

    rt::RtPassFrameInputs passIn{};
    passIn.width = inputs.width;
    passIn.height = inputs.height;
    passIn.frameIndex = frameIndex32;
    passIn.tlas = tlas;
    passIn.instanceMetadataBuffer = metaBuffer.buffer;
    passIn.instanceMetadataSize = metaBuffer.size;
    passIn.depthView = inputs.depthView;
    passIn.normalRoughnessView = inputs.normalRoughnessView;
    passIn.sceneColorView = inputs.sceneColorView;
    passIn.linearClampSampler = inputs.linearClampSampler;
    passIn.camera = inputs.camera;
    passIn.localLights = inputs.localLights;

    const bool hasBaseGbuffer =
        inputs.depthView != VK_NULL_HANDLE &&
        inputs.normalRoughnessView != VK_NULL_HANDLE &&
        inputs.linearClampSampler != VK_NULL_HANDLE;

    // 5. RT compute passes (shadows, reflections, RTAO, DDGI).
    if (m_cfg.enableShadows && m_shadows.isReady() && hasBaseGbuffer)
    {
        m_shadows.record(cmd, passIn);
        if (m_shadows.outputImage().valid())
        {
            out.shadowsRaw = &m_shadows.outputImage();
            out.shadowsExecuted = true;
        }
    }

    if (m_cfg.enableReflections && m_reflections.isReady() &&
        hasBaseGbuffer && inputs.sceneColorView != VK_NULL_HANDLE)
    {
        m_reflections.record(cmd, passIn);
        if (m_reflections.outputImage().valid())
        {
            out.reflectionsRaw = &m_reflections.outputImage();
            out.reflectionsExecuted = true;
        }
    }

    if (m_cfg.enableRtao && m_rtao.isReady() && hasBaseGbuffer)
    {
        m_rtao.record(cmd, passIn);
        if (m_rtao.outputImage().valid())
        {
            out.rtaoRaw = &m_rtao.outputImage();
            out.rtaoExecuted = true;
        }
    }

    if (m_cfg.enableDdgi && m_ddgi.isReady())
    {
        m_ddgi.updateVolumeOrigin(inputs.ddgiFocusWorldPos);
        m_ddgi.record(
            cmd,
            frameIndex32,
            tlas,
            metaBuffer.buffer,
            metaBuffer.size,
            inputs.sunDir,
            inputs.sunColor,
            inputs.sunIntensity,
            inputs.skyIntensity,
            inputs.resetHistory);
        out.ddgiIrradianceAtlas = &m_ddgi.irradianceAtlas();
        out.ddgiVisibilityAtlas = &m_ddgi.visibilityAtlas();
        out.ddgiGridUniformBuffer = &m_ddgi.gridUniformBuffer();
        out.ddgiExecuted = true;
    }

    // 6. SVGF temporal/spatial denoising for screen-space RT signals.
    const bool canDenoise =
        m_cfg.enableSvgfDenoise &&
        m_svgf.isReady() &&
        hasBaseGbuffer &&
        inputs.motionVectorsView != VK_NULL_HANDLE;

    if (canDenoise)
    {
        rt::DenoiserFrameInputs dnIn{};
        dnIn.width = inputs.width;
        dnIn.height = inputs.height;
        dnIn.frameIndex = frameIndex32;
        dnIn.deltaTimeSec = inputs.deltaTimeSec;
        dnIn.resetHistory = inputs.resetHistory;
        dnIn.isReversedZ = inputs.isReversedZ;
        dnIn.nearPlane = inputs.nearPlane;
        dnIn.farPlane = inputs.farPlane;
        dnIn.view = inputs.camera.view;
        dnIn.proj = inputs.camera.proj;
        dnIn.viewPrev = inputs.prevView;
        dnIn.projPrev = inputs.prevProj;
        dnIn.jitter = inputs.jitter;
        dnIn.jitterPrev = inputs.jitterPrev;
        dnIn.motionVectorScale = inputs.motionVectorScale;
        dnIn.depthView = inputs.depthView;
        dnIn.normalRoughnessView = inputs.normalRoughnessView;
        dnIn.motionVectorsView = inputs.motionVectorsView;
        dnIn.linearClampSampler = inputs.linearClampSampler;
        dnIn.prevDepthView = inputs.prevDepthView;
        dnIn.prevNormalRoughnessView = inputs.prevNormalRoughnessView;

        if (out.shadowsExecuted && out.shadowsRaw != nullptr)
        {
            out.shadowsDenoised = &m_svgf.denoise(cmd, rt::DenoiseSignal::Shadow, dnIn, *out.shadowsRaw);
            out.svgfExecuted = true;
        }
        if (out.reflectionsExecuted && out.reflectionsRaw != nullptr)
        {
            out.reflectionsDenoised = &m_svgf.denoise(cmd, rt::DenoiseSignal::SpecularReflection, dnIn, *out.reflectionsRaw);
            out.svgfExecuted = true;
        }
        if (out.rtaoExecuted && out.rtaoRaw != nullptr)
        {
            out.rtaoDenoised = &m_svgf.denoise(cmd, rt::DenoiseSignal::AmbientOcclusion, dnIn, *out.rtaoRaw);
            out.svgfExecuted = true;
        }
    }

    return out;
}

void VkRtFrameDriver::shutdown() noexcept
{
    // Strict reverse initialization order:
    //   11. SvgfDenoiser
    //   10. DdgiPass
    //    9. RtAoPass
    //    8. RtReflectionsPass
    //    7. RtShadowsPass
    //    6. TlasBuilder
    //    5. OpacityMicromapBuilder
    //    4. DynamicBlasRing
    //    3. StaticBlasCache
    //    2. Preloaded SPIR-V cache
    //    1. Dynamic Vulkan RT dispatch table

    m_svgf.destroy();
    m_ddgi.destroy();
    m_rtao.destroy();
    m_reflections.destroy();
    m_shadows.destroy();

    m_tlasBuilder.destroy();
    m_tlasReady = false;

    m_ommBuilder.destroy();
    m_ommActive = false;

    m_dynamicBlasRing.destroy();
    m_dynamicBlasReady = false;

    m_staticBlasCache.destroy();
    m_staticBlasReady = false;

    for (auto& words : m_spvCache)
    {
        words.clear();
        words.shrink_to_fit();
    }
    m_spvReport = RtSpvLoadReport{};

    m_dispatch = rt::VkRtDispatch{};
    m_width = 0u;
    m_height = 0u;
    m_status = RtDriverStatus::Uninitialized;
}

} // namespace swg::nextgen::gl08

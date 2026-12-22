// ======================================================================
//
// vk_features_frame_driver.cpp
//
// Standalone C++20 orchestrator for Gl08Core features/ subsystems:
//   - GpuCullAndParticlesSystem (Hi-Z, indirect cull, GPU particles)
//   - ClusteredLightingSystem (clustered light culling + ReSTIR DI)
//   - AtmosphereOceanComputeSystem (froxel fog, clouds, FFT ocean)
//   - UpscalerAdapter (DLSS/FSR3/XeSS/TSR + TAA/SpatialCAS fallback + FG)
//
// Loads all 7 validated features/*.spv shaders via vk_spv_loader.hpp,
// degrades gracefully when features are disabled or upscaler providers
// are unavailable, and tears down in strict reverse initialization order.
//
// ======================================================================

#include "vk_features_frame_driver.hpp"

#include <algorithm>
#include <vector>

namespace swg::nextgen::gl08
{

namespace
{

FeatureShaderStatus makeInvalidShaderStatus()
{
    FeatureShaderStatus s{};
    s.slot = FeatureShaderSlot::Count;
    s.spvId = SpvShaderId::Count;
    return s;
}

const FeatureShaderStatus kInvalidFeatureShaderStatus = makeInvalidShaderStatus();

void tallyPassOutcome(FeaturesFrameReport & report, FeaturePassOutcome outcome) noexcept
{
    switch (outcome)
    {
        case FeaturePassOutcome::Executed:
            ++report.executedPassCount;
            break;
        case FeaturePassOutcome::ExecutedFallback:
            ++report.executedPassCount;
            ++report.fallbackPassCount;
            break;
        case FeaturePassOutcome::SkippedDisabled:
        case FeaturePassOutcome::SkippedUnavailable:
        case FeaturePassOutcome::SkippedMissingInputs:
            ++report.skippedPassCount;
            break;
        case FeaturePassOutcome::Failed:
            ++report.failedPassCount;
            break;
    }
}

void mergeResult(features::FeatureResult & dst, const features::FeatureResult & src) noexcept
{
    if (!src.ok())
    {
        dst = src;
    }
    else if (dst.status == features::FeatureStatus::Ok &&
             src.status == features::FeatureStatus::FallbackActive)
    {
        dst = src;
    }
}

} // namespace

VkFeaturesFrameDriver::~VkFeaturesFrameDriver() noexcept
{
    shutdown();
}

void VkFeaturesFrameDriver::registerUpscalerProvider(
    std::shared_ptr<features::IUpscalerProvider> provider)
{
    upscaler_.registerProvider(std::move(provider));
}

void VkFeaturesFrameDriver::registerFrameGenProvider(
    std::shared_ptr<features::IFrameGenProvider> provider)
{
    upscaler_.registerFrameGenProvider(std::move(provider));
}

void VkFeaturesFrameDriver::resetShaderStatuses() noexcept
{
    for (std::size_t i = 0u; i < kFeatureShaderSlotCount; ++i)
    {
        const auto slot = static_cast<FeatureShaderSlot>(i);
        FeatureShaderStatus & st = shaderStatuses_[i];
        st = {};
        st.slot = slot;
        st.spvId = toSpvShaderId(slot);
        loadedSpvs_[i] = {};
    }
}

bool VkFeaturesFrameDriver::isSlotEnabled(FeatureShaderSlot slot) const noexcept
{
    const FeaturesToggleConfig & t = config_.toggles;
    switch (slot)
    {
        case FeatureShaderSlot::HizBuild:         return t.enableHiZ;
        case FeatureShaderSlot::CullIndirect:     return t.enableIndirectCull;
        case FeatureShaderSlot::ClusteredCull:    return t.enableClusteredLighting;
        case FeatureShaderSlot::FroxelFog:        return t.enableFroxelFog;
        case FeatureShaderSlot::VolumetricClouds: return t.enableVolumetricClouds;
        case FeatureShaderSlot::FftOcean:         return t.enableFftOcean;
        case FeatureShaderSlot::GpuParticles:     return t.enableGpuParticles;
        default:                                  return false;
    }
}

features::FeatureResult VkFeaturesFrameDriver::configureSubsystems(
    const FeaturesFrameDriverConfig & config) noexcept
{
    features::FeatureResult overall = features::FeatureResult::success();

    // 1. GpuCullAndParticlesSystem
    if (config.toggles.enableGpuParticles)
    {
        const auto res = gpuCullParticles_.configureParticles(config.maxParticles);
        if (!res.ok())
        {
            if (config.strictShaderLoading) return res;
            config_.toggles.enableGpuParticles = false;
            mergeResult(overall, features::FeatureResult::fallback("Invalid maxParticles; GPU particles disabled"));
        }
    }
    initStages_ |= kStageGpuCullConfigured;

    // 2. ClusteredLightingSystem
    if (config.toggles.enableClusteredLighting)
    {
        const auto res = clusteredLighting_.configure(config.clustered);
        if (!res.ok())
        {
            if (config.strictShaderLoading) return res;
            config_.toggles.enableClusteredLighting = false;
            mergeResult(overall, features::FeatureResult::fallback("Invalid ClusteredLightingConfig; clustered lighting disabled"));
        }
    }
    initStages_ |= kStageClusteredConfigured;

    // 3. AtmosphereOceanComputeSystem
    if (config.toggles.enableFroxelFog)
    {
        const auto res = atmosphereOcean_.configureFog(config.froxelFog);
        if (!res.ok())
        {
            if (config.strictShaderLoading) return res;
            config_.toggles.enableFroxelFog = false;
            mergeResult(overall, features::FeatureResult::fallback("Invalid FroxelFogConfig; froxel fog disabled"));
        }
    }
    if (config.toggles.enableVolumetricClouds)
    {
        const auto res = atmosphereOcean_.configureClouds(config.clouds);
        if (!res.ok())
        {
            if (config.strictShaderLoading) return res;
            config_.toggles.enableVolumetricClouds = false;
            mergeResult(overall, features::FeatureResult::fallback("Invalid VolumetricCloudsConfig; volumetric clouds disabled"));
        }
    }
    if (config.toggles.enableFftOcean)
    {
        const auto res = atmosphereOcean_.configureOcean(config.ocean);
        if (!res.ok())
        {
            if (config.strictShaderLoading) return res;
            config_.toggles.enableFftOcean = false;
            mergeResult(overall, features::FeatureResult::fallback("Invalid FftOceanConfig; FFT ocean disabled"));
        }
    }
    initStages_ |= kStageAtmosphereConfigured;

    return overall;
}

features::FeatureResult VkFeaturesFrameDriver::loadFeatureShaders(
    const FeaturesFrameDriverConfig & config) noexcept
{
    features::FeatureResult overall = features::FeatureResult::success();

    for (std::size_t i = 0u; i < kFeatureShaderSlotCount; ++i)
    {
        const auto slot = static_cast<FeatureShaderSlot>(i);
        FeatureShaderStatus & st = shaderStatuses_[i];
        st.enabled = isSlotEnabled(slot);

        if (!st.enabled && !config.preloadAllFeatureShaders)
        {
            continue;
        }

        SpvLoadResult loaded = loadSpvShader(st.spvId, config.spvOverrideDir);
        st.loaded = loaded.ok;
        st.loadError = loaded.errorCode;
        st.wordCount = loaded.words.size();
        st.versionMajor = loaded.versionMajor();
        st.versionMinor = loaded.versionMinor();
        st.resolvedPath = loaded.resolvedPath;
        st.error = loaded.error;

        if (loaded.ok)
        {
            loadedSpvs_[i] = std::move(loaded);
        }
        else if (st.enabled)
        {
            if (config.strictShaderLoading)
            {
                return features::FeatureResult::fail(
                    features::FeatureStatus::Unsupported,
                    "Required features/*.spv shader failed to load");
            }
            mergeResult(
                overall,
                features::FeatureResult::fallback("One or more features/*.spv shaders unavailable; degrading gracefully"));
        }
    }

    initStages_ |= kStageSpvLoaded;
    return overall;
}

features::FeatureResult VkFeaturesFrameDriver::initHeadless(
    const FeaturesFrameDriverConfig & config) noexcept
{
    shutdown();
    config_ = config;
    resetShaderStatuses();

    features::FeatureResult overall = configureSubsystems(config_);
    if (!overall.ok())
    {
        shutdown();
        return overall;
    }

    const auto spvRes = loadFeatureShaders(config_);
    if (!spvRes.ok())
    {
        shutdown();
        return spvRes;
    }
    mergeResult(overall, spvRes);

    if (config_.toggles.enableUpscaler)
    {
        features::UpscalerConfig upCfg = config_.upscaler;
        if (!config_.toggles.enableFrameGen)
        {
            upCfg.requestedFrameGen = features::FrameGenBackend::Disabled;
        }
        const auto upRes = upscaler_.initialize(upCfg);
        if (!upRes.ok())
        {
            if (config_.strictShaderLoading)
            {
                shutdown();
                return upRes;
            }
            mergeResult(overall, features::FeatureResult::fallback("Upscaler initialization failed; running without upscaler"));
        }
        else
        {
            initStages_ |= kStageUpscalerInitialized;
            mergeResult(overall, upRes);
        }
    }

    initialized_ = true;
    vulkanReady_ = false;
    return overall;
}

#if SWG_GL08_HAS_VULKAN

features::FeatureResult VkFeaturesFrameDriver::init(
    VkDevice device,
    PFN_vkGetDeviceProcAddr getDeviceProcAddr,
    const FeaturesFrameDriverConfig & config) noexcept
{
    shutdown();
    config_ = config;
    resetShaderStatuses();

    features::FeatureResult overall = configureSubsystems(config_);
    if (!overall.ok())
    {
        shutdown();
        return overall;
    }

    // Resolve Vulkan 1.3 dynamic dispatch for all features/ modules.
    bool dispatchReady = false;
    if (device != VK_NULL_HANDLE)
    {
        if (config_.dispatch != nullptr && config_.dispatch->isValid())
        {
            features::setFeatureVkDispatch(*config_.dispatch);
            dispatchReady = true;
        }
        else if (getDeviceProcAddr != nullptr)
        {
            dispatchReady = features::loadFeatureVkDispatch(device, getDeviceProcAddr);
        }
        else
        {
            dispatchReady = features::activeFeatureVkDispatch().isValid();
        }
    }

    if (!dispatchReady)
    {
        if (config_.strictShaderLoading)
        {
            shutdown();
            return features::FeatureResult::fail(
                features::FeatureStatus::NotInitialized,
                "Valid VkDevice and FeatureVkDispatch required for strict init");
        }
        mergeResult(
            overall,
            features::FeatureResult::fallback("Vulkan dispatch unavailable; running in headless/fallback mode"));
    }

    const auto spvRes = loadFeatureShaders(config_);
    if (!spvRes.ok())
    {
        shutdown();
        return spvRes;
    }
    mergeResult(overall, spvRes);

    if (dispatchReady)
    {
        device_ = device;
        pipelineCache_ = config_.pipelineCache;

        // Stage A: GpuCullAndParticlesSystem layouts + pipelines
        const bool needGpuCullGroup =
            config_.toggles.enableHiZ ||
            config_.toggles.enableIndirectCull ||
            config_.toggles.enableGpuParticles;
        if (needGpuCullGroup)
        {
            const auto lr = gpuCullParticles_.createDescriptorLayouts(device_);
            if (!lr.ok())
            {
                if (config_.strictShaderLoading)
                {
                    shutdown();
                    return lr;
                }
                mergeResult(overall, features::FeatureResult::fallback("GpuCullAndParticles layouts failed; group disabled"));
            }
            else
            {
                initStages_ |= kStageGpuCullVulkan;

                const auto buildGpuCullPipe = [&](FeatureShaderSlot slot, auto && builder) noexcept {
                    const std::size_t idx = static_cast<std::size_t>(slot);
                    if (!shaderStatuses_[idx].enabled || !shaderStatuses_[idx].loaded) return true;
                    const auto pr = builder(
                        device_,
                        loadedSpvs_[idx].words.data(),
                        loadedSpvs_[idx].words.size(),
                        pipelineCache_);
                    if (pr.ok())
                    {
                        shaderStatuses_[idx].pipelineReady = true;
                        return true;
                    }
                    shaderStatuses_[idx].error = pr.message;
                    if (config_.strictShaderLoading)
                    {
                        overall = pr;
                        return false;
                    }
                    mergeResult(overall, features::FeatureResult::fallback("GpuCullAndParticles pipeline creation degraded"));
                    return true;
                };

                if (!buildGpuCullPipe(FeatureShaderSlot::HizBuild,
                        [this](VkDevice d, const uint32_t * w, std::size_t n, VkPipelineCache c) {
                            return gpuCullParticles_.createHiZPipeline(d, w, n, c);
                        }) ||
                    !buildGpuCullPipe(FeatureShaderSlot::CullIndirect,
                        [this](VkDevice d, const uint32_t * w, std::size_t n, VkPipelineCache c) {
                            return gpuCullParticles_.createCullPipeline(d, w, n, c);
                        }) ||
                    !buildGpuCullPipe(FeatureShaderSlot::GpuParticles,
                        [this](VkDevice d, const uint32_t * w, std::size_t n, VkPipelineCache c) {
                            return gpuCullParticles_.createParticlePipeline(d, w, n, c);
                        }))
                {
                    const auto failRes = overall;
                    shutdown();
                    return failRes;
                }
            }
        }

        // Stage B: ClusteredLightingSystem layouts + pipeline
        if (config_.toggles.enableClusteredLighting)
        {
            const auto lr = clusteredLighting_.createDescriptorLayouts(device_);
            if (!lr.ok())
            {
                if (config_.strictShaderLoading)
                {
                    shutdown();
                    return lr;
                }
                mergeResult(overall, features::FeatureResult::fallback("ClusteredLighting layouts failed; group disabled"));
            }
            else
            {
                initStages_ |= kStageClusteredVulkan;
                const std::size_t idx = static_cast<std::size_t>(FeatureShaderSlot::ClusteredCull);
                if (shaderStatuses_[idx].enabled && shaderStatuses_[idx].loaded)
                {
                    const auto pr = clusteredLighting_.createCullPipeline(
                        device_,
                        loadedSpvs_[idx].words.data(),
                        loadedSpvs_[idx].words.size(),
                        pipelineCache_);
                    if (pr.ok())
                    {
                        shaderStatuses_[idx].pipelineReady = true;
                    }
                    else
                    {
                        shaderStatuses_[idx].error = pr.message;
                        if (config_.strictShaderLoading)
                        {
                            shutdown();
                            return pr;
                        }
                        mergeResult(overall, features::FeatureResult::fallback("ClusteredCull pipeline creation degraded"));
                    }
                }
            }
        }

        // Stage C: AtmosphereOceanComputeSystem layouts + pipelines
        const bool needAtmoGroup =
            config_.toggles.enableFroxelFog ||
            config_.toggles.enableVolumetricClouds ||
            config_.toggles.enableFftOcean;
        if (needAtmoGroup)
        {
            const auto lr = atmosphereOcean_.createDescriptorLayouts(device_);
            if (!lr.ok())
            {
                if (config_.strictShaderLoading)
                {
                    shutdown();
                    return lr;
                }
                mergeResult(overall, features::FeatureResult::fallback("AtmosphereOcean layouts failed; group disabled"));
            }
            else
            {
                initStages_ |= kStageAtmosphereVulkan;

                const auto buildAtmoPipe = [&](FeatureShaderSlot slot, auto && builder) noexcept {
                    const std::size_t idx = static_cast<std::size_t>(slot);
                    if (!shaderStatuses_[idx].enabled || !shaderStatuses_[idx].loaded) return true;
                    const auto pr = builder(
                        device_,
                        loadedSpvs_[idx].words.data(),
                        loadedSpvs_[idx].words.size(),
                        pipelineCache_);
                    if (pr.ok())
                    {
                        shaderStatuses_[idx].pipelineReady = true;
                        return true;
                    }
                    shaderStatuses_[idx].error = pr.message;
                    if (config_.strictShaderLoading)
                    {
                        overall = pr;
                        return false;
                    }
                    mergeResult(overall, features::FeatureResult::fallback("AtmosphereOcean pipeline creation degraded"));
                    return true;
                };

                if (!buildAtmoPipe(FeatureShaderSlot::FroxelFog,
                        [this](VkDevice d, const uint32_t * w, std::size_t n, VkPipelineCache c) {
                            return atmosphereOcean_.createFogPipeline(d, w, n, c);
                        }) ||
                    !buildAtmoPipe(FeatureShaderSlot::VolumetricClouds,
                        [this](VkDevice d, const uint32_t * w, std::size_t n, VkPipelineCache c) {
                            return atmosphereOcean_.createCloudPipeline(d, w, n, c);
                        }) ||
                    !buildAtmoPipe(FeatureShaderSlot::FftOcean,
                        [this](VkDevice d, const uint32_t * w, std::size_t n, VkPipelineCache c) {
                            return atmosphereOcean_.createOceanPipeline(d, w, n, c);
                        }))
                {
                    const auto failRes = overall;
                    shutdown();
                    return failRes;
                }
            }
        }

        // Stage D: Upscaler fallback descriptor layout
        if (config_.toggles.enableUpscaler)
        {
            const auto lr = upscaler_.createFallbackDescriptorLayout(device_);
            if (lr.ok())
            {
                initStages_ |= kStageUpscalerVulkan;
            }
            else if (config_.strictShaderLoading)
            {
                shutdown();
                return lr;
            }
            else
            {
                mergeResult(overall, features::FeatureResult::fallback("Upscaler fallback layout unavailable"));
            }
        }

        vulkanReady_ = true;
    }

    // Initialize UpscalerAdapter (falls back gracefully to TAA/SpatialCAS
    // when no vendor SDK provider is registered or available).
    if (config_.toggles.enableUpscaler)
    {
        features::UpscalerConfig upCfg = config_.upscaler;
        if (!config_.toggles.enableFrameGen)
        {
            upCfg.requestedFrameGen = features::FrameGenBackend::Disabled;
        }
        const auto upRes = upscaler_.initialize(upCfg);
        if (!upRes.ok())
        {
            if (config_.strictShaderLoading)
            {
                shutdown();
                return upRes;
            }
            mergeResult(overall, features::FeatureResult::fallback("Upscaler init failed; degraded gracefully"));
        }
        else
        {
            initStages_ |= kStageUpscalerInitialized;
            mergeResult(overall, upRes);
        }
    }

    initialized_ = true;
    return overall;
}

FeaturesFrameReport VkFeaturesFrameDriver::recordFrame(
    VkCommandBuffer cmd,
    const FeaturesFrameInputs & inputs) noexcept
{
    FeaturesFrameReport report{};
    report.frameIndex = inputs.frameIndex;

    if (!initialized_)
    {
        report.overallResult = features::FeatureResult::fail(
            features::FeatureStatus::NotInitialized,
            "VkFeaturesFrameDriver not initialized");
        return report;
    }

    const FeaturesToggleConfig & cfgT = config_.toggles;
    const FeaturesToggleConfig & frmT = inputs.toggles;
    const bool hasCmd = (cmd != VK_NULL_HANDLE) && vulkanReady_;

    // ------------------------------------------------------------------
    // 1. Hi-Z Depth Pyramid Build
    // ------------------------------------------------------------------
    if (!cfgT.enableHiZ || !frmT.enableHiZ)
    {
        report.hizBuild = FeaturePassOutcome::SkippedDisabled;
    }
    else if (!hasCmd || !isPipelineReady(FeatureShaderSlot::HizBuild))
    {
        report.hizBuild = FeaturePassOutcome::SkippedUnavailable;
    }
    else if (inputs.hiZBaseWidth == 0u || inputs.hiZBaseHeight == 0u || inputs.hiZMipSets.empty())
    {
        report.hizBuild = FeaturePassOutcome::SkippedMissingInputs;
    }
    else
    {
        const auto mips = features::computeHiZMipChain(inputs.hiZBaseWidth, inputs.hiZBaseHeight);
        std::size_t mipLimit = std::min(mips.size(), inputs.hiZMipSets.size());
        if (inputs.hiZMaxMipLevels > 0u)
        {
            mipLimit = std::min(mipLimit, static_cast<std::size_t>(inputs.hiZMaxMipLevels));
        }

        uint32_t recorded = 0u;
        for (std::size_t i = 0u; i < mipLimit; ++i)
        {
            const VkDescriptorSet set = inputs.hiZMipSets[i];
            if (set == VK_NULL_HANDLE) continue;

            features::HiZPushConstants pc{};
            pc.passMode = (i == 0u) ? 0u : 1u;
            pc.srcWidth = (i == 0u) ? inputs.hiZBaseWidth : mips[i - 1u].width;
            pc.srcHeight = (i == 0u) ? inputs.hiZBaseHeight : mips[i - 1u].height;
            pc.dstWidth = mips[i].width;
            pc.dstHeight = mips[i].height;
            pc.reverseZ = inputs.reverseZ ? 1u : 0u;

            gpuCullParticles_.recordHiZStep(cmd, set, inputs.hiZImage, static_cast<uint32_t>(i), pc);
            ++recorded;
        }
        report.hiZMipsRecorded = recorded;
        report.hizBuild = (recorded > 0u)
            ? FeaturePassOutcome::Executed
            : FeaturePassOutcome::SkippedMissingInputs;
    }
    tallyPassOutcome(report, report.hizBuild);

    // ------------------------------------------------------------------
    // 2. Indirect Meshlet / Cluster Culling
    // ------------------------------------------------------------------
    if (!cfgT.enableIndirectCull || !frmT.enableIndirectCull)
    {
        report.indirectCull = FeaturePassOutcome::SkippedDisabled;
    }
    else if (!hasCmd || !isPipelineReady(FeatureShaderSlot::CullIndirect))
    {
        report.indirectCull = FeaturePassOutcome::SkippedUnavailable;
    }
    else if (inputs.cullSet == VK_NULL_HANDLE || inputs.meshletCount == 0u)
    {
        report.indirectCull = FeaturePassOutcome::SkippedMissingInputs;
    }
    else
    {
        gpuCullParticles_.recordMeshletCull(
            cmd,
            inputs.cullSet,
            inputs.indirectCmdBuffer,
            inputs.drawCountBuffer,
            inputs.meshletCount,
            inputs.resetDrawCount);
        report.indirectCull = FeaturePassOutcome::Executed;
    }
    tallyPassOutcome(report, report.indirectCull);

    // ------------------------------------------------------------------
    // 3. Clustered Light Culling
    // ------------------------------------------------------------------
    if (!cfgT.enableClusteredLighting || !frmT.enableClusteredLighting)
    {
        report.clusteredCull = FeaturePassOutcome::SkippedDisabled;
    }
    else if (!hasCmd || !isPipelineReady(FeatureShaderSlot::ClusteredCull))
    {
        report.clusteredCull = FeaturePassOutcome::SkippedUnavailable;
    }
    else if (inputs.clusterCullSet == VK_NULL_HANDLE)
    {
        report.clusteredCull = FeaturePassOutcome::SkippedMissingInputs;
    }
    else
    {
        features::ClusterCullPushConstants pc = inputs.clusterPush;
        if (pc.lightCount == 0u)
        {
            pc.lightCount = clusteredLighting_.activeLightCount();
        }
        clusteredLighting_.recordClusterCull(
            cmd,
            inputs.clusterCullSet,
            inputs.clusterHeaderBuffer,
            inputs.lightIndexBuffer,
            inputs.clusterCounterBuffer,
            pc);
        report.clusteredCull = FeaturePassOutcome::Executed;
    }
    tallyPassOutcome(report, report.clusteredCull);

    // ------------------------------------------------------------------
    // 4. Froxel Volumetric Fog
    // ------------------------------------------------------------------
    if (!cfgT.enableFroxelFog || !frmT.enableFroxelFog)
    {
        report.froxelFog = FeaturePassOutcome::SkippedDisabled;
    }
    else if (!hasCmd || !isPipelineReady(FeatureShaderSlot::FroxelFog))
    {
        report.froxelFog = FeaturePassOutcome::SkippedUnavailable;
    }
    else if (inputs.fogSet == VK_NULL_HANDLE)
    {
        report.froxelFog = FeaturePassOutcome::SkippedMissingInputs;
    }
    else
    {
        atmosphereOcean_.recordFroxelFog(
            cmd,
            inputs.fogSet,
            inputs.fogScatterVolume,
            inputs.fogIntegratedVolume,
            static_cast<uint32_t>(inputs.frameIndex & 0xFFFFFFFFull),
            inputs.resetHistory,
            inputs.fogHasCloudShadow);
        report.froxelFog = FeaturePassOutcome::Executed;
    }
    tallyPassOutcome(report, report.froxelFog);

    // ------------------------------------------------------------------
    // 5. Volumetric Clouds (+ optional cloud-shadow bake)
    // ------------------------------------------------------------------
    if (!cfgT.enableVolumetricClouds || !frmT.enableVolumetricClouds)
    {
        report.volumetricClouds = FeaturePassOutcome::SkippedDisabled;
    }
    else if (!hasCmd || !isPipelineReady(FeatureShaderSlot::VolumetricClouds))
    {
        report.volumetricClouds = FeaturePassOutcome::SkippedUnavailable;
    }
    else if (inputs.cloudSet == VK_NULL_HANDLE)
    {
        report.volumetricClouds = FeaturePassOutcome::SkippedMissingInputs;
    }
    else
    {
        atmosphereOcean_.recordVolumetricClouds(
            cmd,
            inputs.cloudSet,
            inputs.cloudOutput,
            inputs.cloudShadowMap,
            static_cast<uint32_t>(inputs.frameIndex & 0xFFFFFFFFull),
            inputs.resetHistory,
            inputs.bakeCloudShadow);
        report.volumetricClouds = FeaturePassOutcome::Executed;
    }
    tallyPassOutcome(report, report.volumetricClouds);

    // ------------------------------------------------------------------
    // 6. Phillips-Spectrum FFT Ocean
    // ------------------------------------------------------------------
    if (!cfgT.enableFftOcean || !frmT.enableFftOcean)
    {
        report.fftOcean = FeaturePassOutcome::SkippedDisabled;
    }
    else if (!hasCmd || !isPipelineReady(FeatureShaderSlot::FftOcean))
    {
        report.fftOcean = FeaturePassOutcome::SkippedUnavailable;
    }
    else if (inputs.oceanSet == VK_NULL_HANDLE)
    {
        report.fftOcean = FeaturePassOutcome::SkippedMissingInputs;
    }
    else
    {
        atmosphereOcean_.recordOceanFftUpdate(
            cmd,
            inputs.oceanSet,
            inputs.oceanDisplacementImage,
            inputs.oceanNormalFoamImage,
            inputs.timeSeconds);
        report.fftOcean = FeaturePassOutcome::Executed;
    }
    tallyPassOutcome(report, report.fftOcean);

    // ------------------------------------------------------------------
    // 7. GPU Compute Particles
    // ------------------------------------------------------------------
    if (!cfgT.enableGpuParticles || !frmT.enableGpuParticles)
    {
        report.gpuParticles = FeaturePassOutcome::SkippedDisabled;
    }
    else if (!hasCmd || !isPipelineReady(FeatureShaderSlot::GpuParticles))
    {
        report.gpuParticles = FeaturePassOutcome::SkippedUnavailable;
    }
    else if (inputs.particleSet == VK_NULL_HANDLE)
    {
        report.gpuParticles = FeaturePassOutcome::SkippedMissingInputs;
    }
    else
    {
        const uint32_t seed = (inputs.particleFrameSeed != 0u)
            ? inputs.particleFrameSeed
            : static_cast<uint32_t>((inputs.frameIndex * 1664525ull + 1013904223ull) & 0xFFFFFFFFull);
        gpuCullParticles_.recordParticleStep(
            cmd,
            inputs.particleSet,
            inputs.particleCountersBuffer,
            inputs.particleIndirectDrawBuffer,
            inputs.particleEmitCount,
            seed);
        report.gpuParticles = FeaturePassOutcome::Executed;
    }
    tallyPassOutcome(report, report.gpuParticles);

    // ------------------------------------------------------------------
    // 8. Upscaler (+ TAA/SpatialCAS fallback) & optional Frame Generation
    // ------------------------------------------------------------------
    if (!cfgT.enableUpscaler || !frmT.enableUpscaler)
    {
        report.upscaler = FeaturePassOutcome::SkippedDisabled;
    }
    else if ((initStages_ & kStageUpscalerInitialized) == 0u)
    {
        report.upscaler = FeaturePassOutcome::SkippedUnavailable;
    }
    else
    {
        features::UpscalerInputs upIn = inputs.upscalerInputs;
        upIn.frameIndex = inputs.frameIndex;
        upIn.resetHistory = upIn.resetHistory || inputs.resetHistory;
        upIn.reverseZ = inputs.reverseZ;
        if (upIn.cmd == VK_NULL_HANDLE)
        {
            upIn.cmd = cmd;
        }

        const auto upRes = upscaler_.evaluate(upIn);
        report.activeUpscalerBackend = upscaler_.activeBackend();
        report.upscalerFallbackUsed = upscaler_.usingFallback() ||
            (upRes.status == features::FeatureStatus::FallbackActive);

        if (!upRes.ok())
        {
            report.upscaler = FeaturePassOutcome::Failed;
            mergeResult(report.overallResult, upRes);
        }
        else if (upRes.status == features::FeatureStatus::FallbackActive || upscaler_.usingFallback())
        {
            const bool casOnly = (upscaler_.activeBackend() == features::UpscalerBackend::SpatialCas);
            if (hasCmd &&
                inputs.upscalerFallbackPipeline != VK_NULL_HANDLE &&
                inputs.upscalerFallbackPipelineLayout != VK_NULL_HANDLE &&
                inputs.upscalerFallbackSet != VK_NULL_HANDLE)
            {
                upscaler_.recordFallbackDispatch(
                    cmd,
                    inputs.upscalerFallbackPipeline,
                    inputs.upscalerFallbackPipelineLayout,
                    inputs.upscalerFallbackSet,
                    upIn,
                    casOnly);
            }
            report.upscaler = FeaturePassOutcome::ExecutedFallback;
            mergeResult(report.overallResult, upRes);
        }
        else
        {
            report.upscaler = FeaturePassOutcome::Executed;
        }
    }
    tallyPassOutcome(report, report.upscaler);

    // Optional Frame Generation hook.
    if (!cfgT.enableFrameGen || !frmT.enableFrameGen || !inputs.runFrameGen)
    {
        report.frameGen = FeaturePassOutcome::SkippedDisabled;
    }
    else if ((initStages_ & kStageUpscalerInitialized) == 0u)
    {
        report.frameGen = FeaturePassOutcome::SkippedUnavailable;
    }
    else
    {
        features::FrameGenInputs fgIn = inputs.frameGenInputs;
        fgIn.frameIndex = inputs.frameIndex;
        fgIn.resetHistory = fgIn.resetHistory || inputs.resetHistory;
        if (fgIn.cmd == VK_NULL_HANDLE)
        {
            fgIn.cmd = cmd;
        }

        const auto fgRes = upscaler_.dispatchFrameGeneration(fgIn);
        report.activeFrameGenBackend = upscaler_.activeFrameGen();
        if (!fgRes.ok())
        {
            report.frameGen = FeaturePassOutcome::Failed;
            mergeResult(report.overallResult, fgRes);
        }
        else if (fgRes.status == features::FeatureStatus::FallbackActive)
        {
            report.frameGen = FeaturePassOutcome::SkippedUnavailable;
            mergeResult(report.overallResult, fgRes);
        }
        else
        {
            report.frameGen = FeaturePassOutcome::Executed;
        }
    }
    tallyPassOutcome(report, report.frameGen);

    ++recordedFrameCount_;
    return report;
}

#else // !SWG_GL08_HAS_VULKAN

features::FeatureResult VkFeaturesFrameDriver::init(
    const FeaturesFrameDriverConfig & config) noexcept
{
    return initHeadless(config);
}

FeaturesFrameReport VkFeaturesFrameDriver::recordFrame(
    const FeaturesFrameInputs & inputs) noexcept
{
    FeaturesFrameReport report{};
    report.frameIndex = inputs.frameIndex;
    if (!initialized_)
    {
        report.overallResult = features::FeatureResult::fail(
            features::FeatureStatus::NotInitialized,
            "VkFeaturesFrameDriver not initialized");
        return report;
    }

    report.hizBuild = (config_.toggles.enableHiZ && inputs.toggles.enableHiZ)
        ? FeaturePassOutcome::SkippedUnavailable : FeaturePassOutcome::SkippedDisabled;
    report.indirectCull = (config_.toggles.enableIndirectCull && inputs.toggles.enableIndirectCull)
        ? FeaturePassOutcome::SkippedUnavailable : FeaturePassOutcome::SkippedDisabled;
    report.clusteredCull = (config_.toggles.enableClusteredLighting && inputs.toggles.enableClusteredLighting)
        ? FeaturePassOutcome::SkippedUnavailable : FeaturePassOutcome::SkippedDisabled;
    report.froxelFog = (config_.toggles.enableFroxelFog && inputs.toggles.enableFroxelFog)
        ? FeaturePassOutcome::SkippedUnavailable : FeaturePassOutcome::SkippedDisabled;
    report.volumetricClouds = (config_.toggles.enableVolumetricClouds && inputs.toggles.enableVolumetricClouds)
        ? FeaturePassOutcome::SkippedUnavailable : FeaturePassOutcome::SkippedDisabled;
    report.fftOcean = (config_.toggles.enableFftOcean && inputs.toggles.enableFftOcean)
        ? FeaturePassOutcome::SkippedUnavailable : FeaturePassOutcome::SkippedDisabled;
    report.gpuParticles = (config_.toggles.enableGpuParticles && inputs.toggles.enableGpuParticles)
        ? FeaturePassOutcome::SkippedUnavailable : FeaturePassOutcome::SkippedDisabled;

    tallyPassOutcome(report, report.hizBuild);
    tallyPassOutcome(report, report.indirectCull);
    tallyPassOutcome(report, report.clusteredCull);
    tallyPassOutcome(report, report.froxelFog);
    tallyPassOutcome(report, report.volumetricClouds);
    tallyPassOutcome(report, report.fftOcean);
    tallyPassOutcome(report, report.gpuParticles);

    if (config_.toggles.enableUpscaler && inputs.toggles.enableUpscaler &&
        (initStages_ & kStageUpscalerInitialized) != 0u)
    {
        const auto upRes = upscaler_.evaluate(inputs.upscalerInputs);
        report.activeUpscalerBackend = upscaler_.activeBackend();
        report.upscalerFallbackUsed = upscaler_.usingFallback() ||
            (upRes.status == features::FeatureStatus::FallbackActive);
        report.upscaler = upRes.ok()
            ? (report.upscalerFallbackUsed ? FeaturePassOutcome::ExecutedFallback : FeaturePassOutcome::Executed)
            : FeaturePassOutcome::Failed;
        mergeResult(report.overallResult, upRes);
    }
    else
    {
        report.upscaler = (config_.toggles.enableUpscaler && inputs.toggles.enableUpscaler)
            ? FeaturePassOutcome::SkippedUnavailable : FeaturePassOutcome::SkippedDisabled;
    }
    tallyPassOutcome(report, report.upscaler);

    if (config_.toggles.enableFrameGen && inputs.toggles.enableFrameGen && inputs.runFrameGen &&
        (initStages_ & kStageUpscalerInitialized) != 0u)
    {
        const auto fgRes = upscaler_.dispatchFrameGeneration(inputs.frameGenInputs);
        report.activeFrameGenBackend = upscaler_.activeFrameGen();
        report.frameGen = fgRes.ok()
            ? (fgRes.status == features::FeatureStatus::FallbackActive
                ? FeaturePassOutcome::SkippedUnavailable : FeaturePassOutcome::Executed)
            : FeaturePassOutcome::Failed;
        mergeResult(report.overallResult, fgRes);
    }
    else
    {
        report.frameGen = (config_.toggles.enableFrameGen && inputs.toggles.enableFrameGen && inputs.runFrameGen)
            ? FeaturePassOutcome::SkippedUnavailable : FeaturePassOutcome::SkippedDisabled;
    }
    tallyPassOutcome(report, report.frameGen);

    ++recordedFrameCount_;
    return report;
}

#endif // SWG_GL08_HAS_VULKAN

void VkFeaturesFrameDriver::shutdown() noexcept
{
    // Deterministic reverse-order shutdown matching init():
    //   1. UpscalerAdapter::shutdown()
    //   2. UpscalerAdapter::destroyVulkan()
    //   3. AtmosphereOceanComputeSystem::destroyVulkan()
    //   4. ClusteredLightingSystem::destroyVulkan()
    //   5. GpuCullAndParticlesSystem::destroyVulkan()
    //   6. Release loaded SPV blobs and reset state flags.

    if ((initStages_ & kStageUpscalerInitialized) != 0u)
    {
        upscaler_.shutdown();
    }

#if SWG_GL08_HAS_VULKAN
    if ((initStages_ & kStageUpscalerVulkan) != 0u)
    {
        upscaler_.destroyVulkan();
    }
    if ((initStages_ & kStageAtmosphereVulkan) != 0u)
    {
        atmosphereOcean_.destroyVulkan();
    }
    if ((initStages_ & kStageClusteredVulkan) != 0u)
    {
        clusteredLighting_.destroyVulkan();
    }
    if ((initStages_ & kStageGpuCullVulkan) != 0u)
    {
        gpuCullParticles_.destroyVulkan();
    }
    device_ = VK_NULL_HANDLE;
    pipelineCache_ = VK_NULL_HANDLE;
#endif

    if ((initStages_ & kStageClusteredConfigured) != 0u)
    {
        clusteredLighting_.clearLights();
    }

    if (initStages_ != kStageNone || initialized_)
    {
        ++shutdownSequenceCount_;
    }

    resetShaderStatuses();
    initStages_ = kStageNone;
    vulkanReady_ = false;
    initialized_ = false;
}

const FeatureShaderStatus & VkFeaturesFrameDriver::shaderStatus(
    FeatureShaderSlot slot) const noexcept
{
    const std::size_t idx = static_cast<std::size_t>(slot);
    return (idx < kFeatureShaderSlotCount) ? shaderStatuses_[idx] : kInvalidFeatureShaderStatus;
}

uint32_t VkFeaturesFrameDriver::loadedShaderCount() const noexcept
{
    uint32_t count = 0u;
    for (const FeatureShaderStatus & st : shaderStatuses_)
    {
        if (st.loaded) ++count;
    }
    return count;
}

uint32_t VkFeaturesFrameDriver::readyPipelineCount() const noexcept
{
    uint32_t count = 0u;
    for (const FeatureShaderStatus & st : shaderStatuses_)
    {
        if (st.pipelineReady) ++count;
    }
    return count;
}

bool VkFeaturesFrameDriver::isShaderLoaded(FeatureShaderSlot slot) const noexcept
{
    return shaderStatus(slot).loaded;
}

bool VkFeaturesFrameDriver::isPipelineReady(FeatureShaderSlot slot) const noexcept
{
    return shaderStatus(slot).pipelineReady;
}

} // namespace swg::nextgen::gl08

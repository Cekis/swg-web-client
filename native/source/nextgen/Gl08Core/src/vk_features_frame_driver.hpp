// ======================================================================
//
// vk_features_frame_driver.hpp
//
// Standalone C++20 frame orchestrator for Gl08Core modern compute
// features, coordinating all four features/ subsystems and loading all
// 7 validated features/*.spv compute shaders via vk_spv_loader.hpp:
//
//   1. GpuCullAndParticlesSystem
//        - features/hiz_build.spv
//        - features/cull_indirect.spv
//        - features/gpu_particles.spv
//   2. ClusteredLightingSystem
//        - features/clustered_cull.spv
//   3. AtmosphereOceanComputeSystem
//        - features/froxel_fog.spv
//        - features/volumetric_clouds.spv
//        - features/fft_ocean.spv
//   4. UpscalerAdapter
//        - Pluggable DLSS/SL, FSR3, XeSS, TSR providers + TAA/SpatialCAS
//          fallback + optional DLSS-FG / FSR3-FG frame generation
//
// Per-frame recording order:
//   Hi-Z build -> indirect cull -> clustered cull -> froxel fog ->
//   volumetric clouds -> FFT ocean -> GPU particles -> upscaler (+ FG)
//
// Shutdown order is strictly the reverse of initialization order.
// Individual feature toggles and unavailable upscaler providers degrade
// gracefully without aborting the driver.
//
// ======================================================================

#ifndef INCLUDED_GL08_VK_FEATURES_FRAME_DRIVER_HPP
#define INCLUDED_GL08_VK_FEATURES_FRAME_DRIVER_HPP

#include "vk_spv_loader.hpp"

#include "vk_atmosphere_ocean_compute.hpp"
#include "vk_clustered_lighting.hpp"
#include "vk_gpu_cull_particles.hpp"
#include "vk_upscalers.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <memory>
#include <span>
#include <string>
#include <string_view>

namespace swg::nextgen::gl08
{

// The 7 validated features/*.spv compute shaders managed by this driver.
enum class FeatureShaderSlot : uint8_t
{
    HizBuild = 0u,
    CullIndirect,
    ClusteredCull,
    FroxelFog,
    VolumetricClouds,
    FftOcean,
    GpuParticles,

    Count
};

inline constexpr std::size_t kFeatureShaderSlotCount =
    static_cast<std::size_t>(FeatureShaderSlot::Count);

inline constexpr std::array<SpvShaderId, kFeatureShaderSlotCount> kFeatureShaderIds{{
    SpvShaderId::HizBuild,
    SpvShaderId::CullIndirect,
    SpvShaderId::ClusteredCull,
    SpvShaderId::FroxelFog,
    SpvShaderId::VolumetricClouds,
    SpvShaderId::FftOcean,
    SpvShaderId::GpuParticles,
}};

[[nodiscard]] constexpr SpvShaderId toSpvShaderId(FeatureShaderSlot slot) noexcept
{
    const std::size_t idx = static_cast<std::size_t>(slot);
    return (idx < kFeatureShaderSlotCount) ? kFeatureShaderIds[idx] : SpvShaderId::Count;
}

[[nodiscard]] constexpr std::string_view toString(FeatureShaderSlot slot) noexcept
{
    switch (slot)
    {
        case FeatureShaderSlot::HizBuild:         return "hiz_build";
        case FeatureShaderSlot::CullIndirect:     return "cull_indirect";
        case FeatureShaderSlot::ClusteredCull:    return "clustered_cull";
        case FeatureShaderSlot::FroxelFog:        return "froxel_fog";
        case FeatureShaderSlot::VolumetricClouds: return "volumetric_clouds";
        case FeatureShaderSlot::FftOcean:         return "fft_ocean";
        case FeatureShaderSlot::GpuParticles:     return "gpu_particles";
        default:                                  return "unknown";
    }
}

// Per-feature runtime enable toggles.
struct FeaturesToggleConfig
{
    bool enableHiZ = true;
    bool enableIndirectCull = true;
    bool enableClusteredLighting = true;
    bool enableFroxelFog = true;
    bool enableVolumetricClouds = true;
    bool enableFftOcean = true;
    bool enableGpuParticles = true;
    bool enableUpscaler = true;
    bool enableFrameGen = false;
};

// Initialization configuration for VkFeaturesFrameDriver.
struct FeaturesFrameDriverConfig
{
    FeaturesToggleConfig toggles{};
    features::ClusteredLightingConfig clustered{};
    features::FroxelFogConfig froxelFog{};
    features::VolumetricCloudsConfig clouds{};
    features::FftOceanConfig ocean{};
    features::UpscalerConfig upscaler{};
    uint32_t maxParticles = features::kDefaultMaxParticles;

    // Optional override search directory passed to vk_spv_loader.hpp.
    // Empty falls back to $SWG_GL08_SPV_DIR -> "compiled_spv" -> "./shaders/spv".
    std::filesystem::path spvOverrideDir{};

    // When false (default), missing/invalid shaders or unavailable upscaler
    // providers degrade gracefully per feature. When true, init() rolls back
    // and fails if any enabled feature shader or Vulkan dispatch fails.
    bool strictShaderLoading = false;

    // When true, init() also loads all 7 features/*.spv shaders even for
    // disabled features (still without creating disabled pipelines) for
    // validation/pre-warm checks.
    bool preloadAllFeatureShaders = false;

#if SWG_GL08_HAS_VULKAN
    VkPipelineCache pipelineCache = VK_NULL_HANDLE;
    // Optional pre-populated FeatureVkDispatch. If null, init() loads via
    // getDeviceProcAddr or reuses an already valid activeFeatureVkDispatch().
    const features::FeatureVkDispatch * dispatch = nullptr;
#endif
};

// Diagnostic state for a single features/*.spv shader slot.
struct FeatureShaderStatus
{
    FeatureShaderSlot slot = FeatureShaderSlot::Count;
    SpvShaderId spvId = SpvShaderId::Count;
    bool enabled = false;
    bool loaded = false;
    bool pipelineReady = false;
    SpvLoadError loadError = SpvLoadError::None;
    std::size_t wordCount = 0u;
    uint32_t versionMajor = 0u;
    uint32_t versionMinor = 0u;
    std::filesystem::path resolvedPath{};
    std::string error{};
};

// Outcome of a single pass inside recordFrame().
enum class FeaturePassOutcome : uint8_t
{
    SkippedDisabled = 0u,
    SkippedUnavailable,
    SkippedMissingInputs,
    Executed,
    ExecutedFallback,
    Failed
};

[[nodiscard]] constexpr const char * toString(FeaturePassOutcome outcome) noexcept
{
    switch (outcome)
    {
        case FeaturePassOutcome::SkippedDisabled:      return "SkippedDisabled";
        case FeaturePassOutcome::SkippedUnavailable:   return "SkippedUnavailable";
        case FeaturePassOutcome::SkippedMissingInputs: return "SkippedMissingInputs";
        case FeaturePassOutcome::Executed:             return "Executed";
        case FeaturePassOutcome::ExecutedFallback:     return "ExecutedFallback";
        case FeaturePassOutcome::Failed:               return "Failed";
        default:                                       return "Unknown";
    }
}

// Per-frame report returned by recordFrame().
struct FeaturesFrameReport
{
    uint64_t frameIndex = 0u;
    FeaturePassOutcome hizBuild = FeaturePassOutcome::SkippedDisabled;
    FeaturePassOutcome indirectCull = FeaturePassOutcome::SkippedDisabled;
    FeaturePassOutcome clusteredCull = FeaturePassOutcome::SkippedDisabled;
    FeaturePassOutcome froxelFog = FeaturePassOutcome::SkippedDisabled;
    FeaturePassOutcome volumetricClouds = FeaturePassOutcome::SkippedDisabled;
    FeaturePassOutcome fftOcean = FeaturePassOutcome::SkippedDisabled;
    FeaturePassOutcome gpuParticles = FeaturePassOutcome::SkippedDisabled;
    FeaturePassOutcome upscaler = FeaturePassOutcome::SkippedDisabled;
    FeaturePassOutcome frameGen = FeaturePassOutcome::SkippedDisabled;

    uint32_t hiZMipsRecorded = 0u;
    uint32_t executedPassCount = 0u;
    uint32_t fallbackPassCount = 0u;
    uint32_t skippedPassCount = 0u;
    uint32_t failedPassCount = 0u;

    features::UpscalerBackend activeUpscalerBackend = features::UpscalerBackend::SpatialCas;
    features::FrameGenBackend activeFrameGenBackend = features::FrameGenBackend::Disabled;
    bool upscalerFallbackUsed = false;

    features::FeatureResult overallResult = features::FeatureResult::success();
};

// Per-frame inputs for all orchestrated stages. Any stage whose required
// Vulkan handles/descriptor sets are null is skipped gracefully.
struct FeaturesFrameInputs
{
    uint64_t frameIndex = 0u;
    float timeSeconds = 0.0f;
    bool resetHistory = false;
    bool reverseZ = true;

    // Override toggles for this frame (logical AND with init config toggles).
    FeaturesToggleConfig toggles{};

    // 1. Hi-Z Depth Pyramid
    uint32_t hiZBaseWidth = 0u;
    uint32_t hiZBaseHeight = 0u;
    uint32_t hiZMaxMipLevels = 0u; // 0 = full mip chain
#if SWG_GL08_HAS_VULKAN
    VkImage hiZImage = VK_NULL_HANDLE;
    std::span<const VkDescriptorSet> hiZMipSets{};
#endif

    // 2. Indirect Meshlet/Cluster Culling
    uint32_t meshletCount = 0u;
    bool resetDrawCount = true;
#if SWG_GL08_HAS_VULKAN
    VkDescriptorSet cullSet = VK_NULL_HANDLE;
    VkBuffer indirectCmdBuffer = VK_NULL_HANDLE;
    VkBuffer drawCountBuffer = VK_NULL_HANDLE;
#endif

    // 3. Clustered Lighting Culling
    features::ClusterCullPushConstants clusterPush{};
#if SWG_GL08_HAS_VULKAN
    VkDescriptorSet clusterCullSet = VK_NULL_HANDLE;
    VkBuffer clusterHeaderBuffer = VK_NULL_HANDLE;
    VkBuffer lightIndexBuffer = VK_NULL_HANDLE;
    VkBuffer clusterCounterBuffer = VK_NULL_HANDLE;
#endif

    // 4. Froxel Volumetric Fog
    bool fogHasCloudShadow = false;
#if SWG_GL08_HAS_VULKAN
    VkDescriptorSet fogSet = VK_NULL_HANDLE;
    VkImage fogScatterVolume = VK_NULL_HANDLE;
    VkImage fogIntegratedVolume = VK_NULL_HANDLE;
#endif

    // 5. Volumetric Clouds (+ optional cloud-shadow bake)
    bool bakeCloudShadow = true;
#if SWG_GL08_HAS_VULKAN
    VkDescriptorSet cloudSet = VK_NULL_HANDLE;
    VkImage cloudOutput = VK_NULL_HANDLE;
    VkImage cloudShadowMap = VK_NULL_HANDLE;
#endif

    // 6. Phillips-Spectrum FFT Ocean
#if SWG_GL08_HAS_VULKAN
    VkDescriptorSet oceanSet = VK_NULL_HANDLE;
    VkImage oceanDisplacementImage = VK_NULL_HANDLE;
    VkImage oceanNormalFoamImage = VK_NULL_HANDLE;
#endif

    // 7. GPU Particles
    uint32_t particleEmitCount = 0u;
    uint32_t particleFrameSeed = 0u;
#if SWG_GL08_HAS_VULKAN
    VkDescriptorSet particleSet = VK_NULL_HANDLE;
    VkBuffer particleCountersBuffer = VK_NULL_HANDLE;
    VkBuffer particleIndirectDrawBuffer = VK_NULL_HANDLE;
#endif

    // 8. Upscaler & optional Frame Generation
    features::UpscalerInputs upscalerInputs{};
    features::FrameGenInputs frameGenInputs{};
    bool runFrameGen = false;
#if SWG_GL08_HAS_VULKAN
    // Optional built-in TAA/SpatialCAS fallback compute pipeline supplied by caller.
    VkPipeline upscalerFallbackPipeline = VK_NULL_HANDLE;
    VkPipelineLayout upscalerFallbackPipelineLayout = VK_NULL_HANDLE;
    VkDescriptorSet upscalerFallbackSet = VK_NULL_HANDLE;
#endif
};

// Standalone orchestrator for all Gl08Core features/ subsystems.
class VkFeaturesFrameDriver
{
public:
    VkFeaturesFrameDriver() = default;
    ~VkFeaturesFrameDriver() noexcept;

    VkFeaturesFrameDriver(const VkFeaturesFrameDriver &) = delete;
    VkFeaturesFrameDriver & operator=(const VkFeaturesFrameDriver &) = delete;

    // Optional vendor SDK provider registration prior to init().
    void registerUpscalerProvider(std::shared_ptr<features::IUpscalerProvider> provider);
    void registerFrameGenProvider(std::shared_ptr<features::IFrameGenProvider> provider);

    // Initialize subsystems, load FeatureVkDispatch, load all 7 features/*.spv
    // shaders via vk_spv_loader.hpp, and build Vulkan descriptor layouts and
    // compute pipelines. Safe to call again (shuts down previous state first).
#if SWG_GL08_HAS_VULKAN
    [[nodiscard]] features::FeatureResult init(
        VkDevice device,
        PFN_vkGetDeviceProcAddr getDeviceProcAddr,
        const FeaturesFrameDriverConfig & config = {}) noexcept;
#else
    [[nodiscard]] features::FeatureResult init(
        const FeaturesFrameDriverConfig & config = {}) noexcept;
#endif

    // CPU-only configuration & SPV pre-load (no Vulkan device required).
    [[nodiscard]] features::FeatureResult initHeadless(
        const FeaturesFrameDriverConfig & config = {}) noexcept;

    // Record all enabled feature passes in deterministic order:
    //   Hi-Z -> indirect cull -> clustered cull -> froxel fog ->
    //   volumetric clouds -> FFT ocean -> GPU particles -> upscaler (+ FG).
#if SWG_GL08_HAS_VULKAN
    [[nodiscard]] FeaturesFrameReport recordFrame(
        VkCommandBuffer cmd,
        const FeaturesFrameInputs & inputs) noexcept;
#else
    [[nodiscard]] FeaturesFrameReport recordFrame(
        const FeaturesFrameInputs & inputs) noexcept;
#endif

    // Deterministic reverse-order teardown of all subsystems and SPV cache.
    void shutdown() noexcept;

    // State & diagnostics queries.
    [[nodiscard]] bool isInitialized() const noexcept { return initialized_; }
    [[nodiscard]] bool isVulkanReady() const noexcept { return vulkanReady_; }
    [[nodiscard]] const FeaturesFrameDriverConfig & config() const noexcept { return config_; }
    [[nodiscard]] const FeaturesToggleConfig & toggles() const noexcept { return config_.toggles; }
    void setToggles(const FeaturesToggleConfig & toggles) noexcept { config_.toggles = toggles; }

    [[nodiscard]] const std::array<FeatureShaderStatus, kFeatureShaderSlotCount> &
    shaderStatuses() const noexcept { return shaderStatuses_; }
    [[nodiscard]] const FeatureShaderStatus & shaderStatus(FeatureShaderSlot slot) const noexcept;
    [[nodiscard]] uint32_t loadedShaderCount() const noexcept;
    [[nodiscard]] uint32_t readyPipelineCount() const noexcept;
    [[nodiscard]] bool isShaderLoaded(FeatureShaderSlot slot) const noexcept;
    [[nodiscard]] bool isPipelineReady(FeatureShaderSlot slot) const noexcept;

#if SWG_GL08_HAS_VULKAN
    [[nodiscard]] const features::FeatureVkDispatch & dispatch() const noexcept
    {
        return features::activeFeatureVkDispatch();
    }
#endif

    // Direct subsystem accessors for resource binding / CPU staging.
    [[nodiscard]] features::ClusteredLightingSystem & clusteredLighting() noexcept { return clusteredLighting_; }
    [[nodiscard]] const features::ClusteredLightingSystem & clusteredLighting() const noexcept { return clusteredLighting_; }

    [[nodiscard]] features::AtmosphereOceanComputeSystem & atmosphereOcean() noexcept { return atmosphereOcean_; }
    [[nodiscard]] const features::AtmosphereOceanComputeSystem & atmosphereOcean() const noexcept { return atmosphereOcean_; }

    [[nodiscard]] features::GpuCullAndParticlesSystem & gpuCullParticles() noexcept { return gpuCullParticles_; }
    [[nodiscard]] const features::GpuCullAndParticlesSystem & gpuCullParticles() const noexcept { return gpuCullParticles_; }

    [[nodiscard]] features::UpscalerAdapter & upscaler() noexcept { return upscaler_; }
    [[nodiscard]] const features::UpscalerAdapter & upscaler() const noexcept { return upscaler_; }

    [[nodiscard]] uint64_t recordedFrameCount() const noexcept { return recordedFrameCount_; }
    [[nodiscard]] uint32_t shutdownSequenceCount() const noexcept { return shutdownSequenceCount_; }

private:
    enum InitStage : uint32_t
    {
        kStageNone = 0u,
        kStageGpuCullConfigured = 1u << 0u,
        kStageClusteredConfigured = 1u << 1u,
        kStageAtmosphereConfigured = 1u << 2u,
        kStageSpvLoaded = 1u << 3u,
        kStageGpuCullVulkan = 1u << 4u,
        kStageClusteredVulkan = 1u << 5u,
        kStageAtmosphereVulkan = 1u << 6u,
        kStageUpscalerVulkan = 1u << 7u,
        kStageUpscalerInitialized = 1u << 8u,
    };

    [[nodiscard]] bool isSlotEnabled(FeatureShaderSlot slot) const noexcept;
    [[nodiscard]] features::FeatureResult configureSubsystems(const FeaturesFrameDriverConfig & config) noexcept;
    [[nodiscard]] features::FeatureResult loadFeatureShaders(const FeaturesFrameDriverConfig & config) noexcept;
    void resetShaderStatuses() noexcept;

    FeaturesFrameDriverConfig config_{};
    features::GpuCullAndParticlesSystem gpuCullParticles_{};
    features::ClusteredLightingSystem clusteredLighting_{};
    features::AtmosphereOceanComputeSystem atmosphereOcean_{};
    features::UpscalerAdapter upscaler_{};

    std::array<FeatureShaderStatus, kFeatureShaderSlotCount> shaderStatuses_{};
    std::array<SpvLoadResult, kFeatureShaderSlotCount> loadedSpvs_{};

    uint32_t initStages_ = kStageNone;
    uint32_t shutdownSequenceCount_ = 0u;
    uint64_t recordedFrameCount_ = 0u;
    bool initialized_ = false;
    bool vulkanReady_ = false;

#if SWG_GL08_HAS_VULKAN
    VkDevice device_ = VK_NULL_HANDLE;
    VkPipelineCache pipelineCache_ = VK_NULL_HANDLE;
#endif
};

} // namespace swg::nextgen::gl08

#endif // INCLUDED_GL08_VK_FEATURES_FRAME_DRIVER_HPP

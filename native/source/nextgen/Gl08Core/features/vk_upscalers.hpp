// ======================================================================
//
// vk_upscalers.hpp
//
// Unified Vulkan 1.3 Upscaler & Frame Generation adapter for Gl08Core.
// Wraps vendor/temporal backends behind pluggable provider interfaces so
// no hard SDK link dependency is required:
//   - NVIDIA DLSS Super Resolution / Streamline (SL)
//   - AMD FidelityFX Super Resolution 3 (FSR 3)
//   - Intel XeSS
//   - Unreal-style Temporal Super Resolution (TSR)
//   - Built-in TAA fallback (history + reactive + variance clipping)
//   - Built-in Spatial CAS fallback (Contrast Adaptive Sharpening)
//   - Frame Generation hooks (DLSS-FG / FSR 3 FG) with optical flow,
//     HUD-less color, UI overlay, depth, and RG16F motion vectors.
//
// Automatic fallback order when a requested provider is unavailable or
// returns failure:
//   requested -> Taa (if registered / pipeline ready) -> SpatialCas
//
// ======================================================================

#ifndef INCLUDED_GL08_VK_UPSCALERS_HPP
#define INCLUDED_GL08_VK_UPSCALERS_HPP

#include "vk_features_common.hpp"

#include <memory>

namespace swg::nextgen::gl08::features
{

enum class UpscalerBackend : uint32_t
{
    Auto = 0u,
    Dlss,        // NVIDIA DLSS / Streamline
    Fsr3,        // AMD FSR 3 Super Resolution
    Xess,        // Intel XeSS
    Tsr,         // Temporal Super Resolution
    Taa,         // Built-in Temporal Anti-Aliasing fallback
    SpatialCas   // Built-in Spatial Contrast Adaptive Sharpening fallback
};

enum class FrameGenBackend : uint32_t
{
    Disabled = 0u,
    Auto,
    DlssFg,      // NVIDIA Streamline DLSS Frame Generation
    Fsr3Fg       // AMD FSR 3 Frame Generation
};

enum class UpscalerQuality : uint32_t
{
    NativeAA = 0u,      // 1.00x
    Quality,            // 1.50x
    Balanced,           // 1.70x
    Performance,        // 2.00x
    UltraPerformance    // 3.00x
};

// Describes the RG16F screen-space motion vector buffer contract.
struct MotionVectorParams
{
    // Format contract: VK_FORMAT_R16G16_SFLOAT (RG16F).
    Vec2 scale{ 1.0f, 1.0f };             // Converts stored RG16F value to pixel or UV delta
    bool inUvSpace = false;               // false = render pixels, true = normalized [0..1] UV delta
    bool invertY = false;                 // true if +Y in MV texture points opposite to screen UV +Y
    bool includesCameraJitter = false;    // true if MV needs (currJitter - prevJitter) removed
    bool highPrecisionVelocity = true;    // RG16F signed half-float expected
};

struct UpscalerCapabilities
{
    UpscalerBackend backend = UpscalerBackend::SpatialCas;
    bool supportsReactiveMask = false;
    bool supportsTransparencyCompositionMask = false;
    bool supportsAutoExposureTexture = false;
    bool supportsHdrInput = true;
    bool supportsReverseZ = true;
    bool supportsDynamicResolution = false;
    uint32_t minRenderWidth = 64u;
    uint32_t minRenderHeight = 64u;
    float maxUpscaleRatio = 3.0f;
    const char * providerName = "Unknown";
};

struct UpscalerConfig
{
    UpscalerBackend requestedBackend = UpscalerBackend::Auto;
    FrameGenBackend requestedFrameGen = FrameGenBackend::Disabled;
    UpscalerQuality quality = UpscalerQuality::Quality;
    uint32_t displayWidth = 1920u;
    uint32_t displayHeight = 1080u;
    uint32_t renderWidth = 0u;   // 0 = auto-compute from quality preset
    uint32_t renderHeight = 0u;
    bool hdrInput = true;
    bool reverseZ = true;
    bool infiniteFarPlane = false;
    bool autoExposure = false;
    bool enableSharpening = true;
    float sharpness = 0.25f;     // [0..1]
    MotionVectorParams motionVectors{};
};

// Per-frame render inputs passed to the active upscaler.
struct UpscalerInputs
{
    uint64_t frameIndex = 0u;
    uint32_t renderWidth = 1280u;
    uint32_t renderHeight = 720u;
    uint32_t displayWidth = 1920u;
    uint32_t displayHeight = 1080u;

    Vec2 jitterOffsetPixels{ 0.0f, 0.0f }; // Sub-pixel offset in render space [-0.5, +0.5]
    Vec2 motionVectorScale{ 1.0f, 1.0f };
    float deltaTimeSeconds = 1.0f / 60.0f;
    float cameraNear = 0.1f;
    float cameraFar = 4096.0f;
    float cameraFovYRad = 1.04719755f;     // 60 deg
    float preExposure = 1.0f;
    float exposureValue = 1.0f;
    float sharpness = 0.25f;
    bool resetHistory = false;
    bool reverseZ = true;

#if SWG_GL08_HAS_VULKAN
    VkCommandBuffer cmd = VK_NULL_HANDLE;
    VkImage colorInput = VK_NULL_HANDLE;
    VkImageView colorInputView = VK_NULL_HANDLE;
    VkImage depthInput = VK_NULL_HANDLE;
    VkImageView depthInputView = VK_NULL_HANDLE;
    VkImage motionVectorsRg16f = VK_NULL_HANDLE;   // Required format: VK_FORMAT_R16G16_SFLOAT
    VkImageView motionVectorsView = VK_NULL_HANDLE;
    VkImage reactiveMask = VK_NULL_HANDLE;         // Optional R8_UNORM transparency/particle mask
    VkImageView reactiveMaskView = VK_NULL_HANDLE;
    VkImage transparencyMask = VK_NULL_HANDLE;     // Optional R8_UNORM / composition mask
    VkImageView transparencyMaskView = VK_NULL_HANDLE;
    VkImage exposureInput = VK_NULL_HANDLE;        // Optional 1x1 R32_SFLOAT / R16_SFLOAT
    VkImageView exposureInputView = VK_NULL_HANDLE;
    VkImage colorOutput = VK_NULL_HANDLE;
    VkImageView colorOutputView = VK_NULL_HANDLE;
    VkImage historyBuffer = VK_NULL_HANDLE;        // Used by built-in TAA/TSR fallback
    VkImageView historyBufferView = VK_NULL_HANDLE;
    VkFormat colorFormat = VK_FORMAT_R16G16B16A16_SFLOAT;
    VkFormat depthFormat = VK_FORMAT_D32_SFLOAT;
    VkFormat motionVectorFormat = VK_FORMAT_R16G16_SFLOAT;
#endif
};

// Per-frame inputs for Frame Generation (DLSS-FG / FSR 3 FG).
struct FrameGenInputs
{
    uint64_t frameIndex = 0u;
    uint32_t displayWidth = 1920u;
    uint32_t displayHeight = 1080u;
    float deltaTimeSeconds = 1.0f / 60.0f;
    float cameraNear = 0.1f;
    float cameraFar = 4096.0f;
    float cameraFovYRad = 1.04719755f;
    Vec2 jitterOffsetPixels{ 0.0f, 0.0f };
    Mat4 viewMatrix = Mat4::identity();
    Mat4 projMatrix = Mat4::identity();
    Mat4 prevViewProjInv = Mat4::identity();
    bool resetHistory = false;
    bool uiRenderedSeparately = true;

#if SWG_GL08_HAS_VULKAN
    VkCommandBuffer cmd = VK_NULL_HANDLE;
    VkImage hudlessColor = VK_NULL_HANDLE;
    VkImageView hudlessColorView = VK_NULL_HANDLE;
    VkImage uiOverlay = VK_NULL_HANDLE;
    VkImageView uiOverlayView = VK_NULL_HANDLE;
    VkImage depthInput = VK_NULL_HANDLE;
    VkImageView depthInputView = VK_NULL_HANDLE;
    VkImage motionVectorsRg16f = VK_NULL_HANDLE;
    VkImageView motionVectorsView = VK_NULL_HANDLE;
    VkImage backbufferOutput = VK_NULL_HANDLE;
    VkImageView backbufferOutputView = VK_NULL_HANDLE;
#endif
};

// Push-constant block (48 bytes) for built-in TAA / Spatial CAS fallback pass.
struct FallbackUpscalePushConstants
{
    Vec2 renderSize{ 1280.0f, 720.0f };
    Vec2 displaySize{ 1920.0f, 1080.0f };
    Vec2 jitterOffset{ 0.0f, 0.0f };
    Vec2 motionScale{ 1.0f, 1.0f };
    float sharpness = 0.25f;
    float preExposure = 1.0f;
    uint32_t flags = 0u;       // bit0: resetHistory, bit1: reverseZ, bit2: hasReactive, bit3: casOnly
    uint32_t frameIndex = 0u;
};

static_assert(sizeof(FallbackUpscalePushConstants) == 48);

// ----------------------------------------------------------------------
// Pluggable vendor provider interfaces
// ----------------------------------------------------------------------

class IUpscalerProvider
{
public:
    virtual ~IUpscalerProvider() = default;
    [[nodiscard]] virtual UpscalerBackend backend() const noexcept = 0;
    [[nodiscard]] virtual UpscalerCapabilities queryCapabilities() const noexcept = 0;
    [[nodiscard]] virtual bool isAvailable() const noexcept = 0;
    [[nodiscard]] virtual FeatureResult initialize(const UpscalerConfig & config) noexcept = 0;
    [[nodiscard]] virtual FeatureResult evaluate(const UpscalerInputs & inputs) noexcept = 0;
    virtual void shutdown() noexcept = 0;
};

class IFrameGenProvider
{
public:
    virtual ~IFrameGenProvider() = default;
    [[nodiscard]] virtual FrameGenBackend backend() const noexcept = 0;
    [[nodiscard]] virtual bool isAvailable() const noexcept = 0;
    [[nodiscard]] virtual FeatureResult initialize(const UpscalerConfig & config) noexcept = 0;
    [[nodiscard]] virtual FeatureResult dispatch(const FrameGenInputs & inputs) noexcept = 0;
    virtual void shutdown() noexcept = 0;
};

// ----------------------------------------------------------------------
// Quality / jitter / LOD bias utilities
// ----------------------------------------------------------------------

[[nodiscard]] float getUpscaleRatioForQuality(UpscalerQuality quality) noexcept;

void computeRecommendedRenderResolution(
    uint32_t displayWidth,
    uint32_t displayHeight,
    UpscalerQuality quality,
    uint32_t & outRenderWidth,
    uint32_t & outRenderHeight) noexcept;

// Standard mip bias formula: log2(renderWidth / displayWidth) - 1.0.
[[nodiscard]] float computeRecommendedMipLodBias(
    uint32_t renderWidth,
    uint32_t displayWidth,
    float extraBias = 0.0f) noexcept;

// Halton(2, 3) jitter phase length: ceil(8 * (displayWidth / renderWidth)^2).
[[nodiscard]] uint32_t computeJitterPhaseCount(uint32_t renderWidth, uint32_t displayWidth) noexcept;

// Sub-pixel jitter offset in render pixels [-0.5, +0.5].
[[nodiscard]] Vec2 computeHaltonJitter(uint64_t frameIndex, uint32_t phaseCount) noexcept;

[[nodiscard]] const char * toString(UpscalerBackend backend) noexcept;
[[nodiscard]] const char * toString(FrameGenBackend backend) noexcept;
[[nodiscard]] const char * toString(UpscalerQuality quality) noexcept;

// ----------------------------------------------------------------------
// UpscalerAdapter
// ----------------------------------------------------------------------

class UpscalerAdapter
{
public:
    UpscalerAdapter() = default;
    ~UpscalerAdapter();

    UpscalerAdapter(const UpscalerAdapter &) = delete;
    UpscalerAdapter & operator=(const UpscalerAdapter &) = delete;

    // Register optional vendor SDK provider wrappers (DLSS/SL, FSR 3, XeSS, TSR).
    void registerProvider(std::shared_ptr<IUpscalerProvider> provider);
    void registerFrameGenProvider(std::shared_ptr<IFrameGenProvider> provider);

    // Select & initialize best available upscaler + frame-gen backend.
    [[nodiscard]] FeatureResult initialize(const UpscalerConfig & config) noexcept;
    void shutdown() noexcept;

    // Execute upscaler; falls back cleanly to TAA or Spatial CAS on failure.
    [[nodiscard]] FeatureResult evaluate(const UpscalerInputs & inputs) noexcept;

    // Execute frame generation hook if active; returns FallbackActive no-op when unavailable.
    [[nodiscard]] FeatureResult dispatchFrameGeneration(const FrameGenInputs & inputs) noexcept;

    // Helpers for current frame state.
    [[nodiscard]] UpscalerBackend activeBackend() const noexcept { return activeBackend_; }
    [[nodiscard]] FrameGenBackend activeFrameGen() const noexcept { return activeFrameGen_; }
    [[nodiscard]] const UpscalerConfig & config() const noexcept { return config_; }
    [[nodiscard]] Vec2 currentJitter() const noexcept;
    [[nodiscard]] float currentMipLodBias() const noexcept;
    [[nodiscard]] bool usingFallback() const noexcept
    {
        return activeBackend_ == UpscalerBackend::Taa || activeBackend_ == UpscalerBackend::SpatialCas;
    }

#if SWG_GL08_HAS_VULKAN
    // Create descriptor set layout for built-in TAA / Spatial CAS fallback pass:
    //   binding 0: colorInput (SAMPLED_IMAGE or COMBINED_IMAGE_SAMPLER)
    //   binding 1: depthInput
    //   binding 2: motionVectorsRg16f
    //   binding 3: reactiveMask
    //   binding 4: historyInput
    //   binding 5: colorOutput (STORAGE_IMAGE)
    [[nodiscard]] FeatureResult createFallbackDescriptorLayout(VkDevice device) noexcept;

    // Record built-in TAA/CAS fallback dispatch when no vendor provider ran.
    void recordFallbackDispatch(
        VkCommandBuffer cmd,
        VkPipeline fallbackPipeline,
        VkPipelineLayout fallbackPipelineLayout,
        VkDescriptorSet fallbackSet,
        const UpscalerInputs & inputs,
        bool casOnly) const noexcept;

    void destroyVulkan() noexcept;
    [[nodiscard]] VkDescriptorSetLayout fallbackSetLayout() const noexcept { return fallbackSetLayout_; }
#endif

private:
    [[nodiscard]] std::shared_ptr<IUpscalerProvider> findProvider(UpscalerBackend backend) const noexcept;
    [[nodiscard]] std::shared_ptr<IFrameGenProvider> findFrameGenProvider(FrameGenBackend backend) const noexcept;
    [[nodiscard]] std::vector<UpscalerBackend> buildFallbackChain(UpscalerBackend requested) const;

    UpscalerConfig config_{};
    std::vector<std::shared_ptr<IUpscalerProvider>> providers_{};
    std::vector<std::shared_ptr<IFrameGenProvider>> frameGenProviders_{};
    std::shared_ptr<IUpscalerProvider> activeProvider_{};
    std::shared_ptr<IFrameGenProvider> activeFrameGenProvider_{};
    UpscalerBackend activeBackend_ = UpscalerBackend::SpatialCas;
    FrameGenBackend activeFrameGen_ = FrameGenBackend::Disabled;
    uint32_t jitterPhaseCount_ = 8u;
    uint64_t frameCounter_ = 0u;
    bool initialized_ = false;

#if SWG_GL08_HAS_VULKAN
    VkDevice device_ = VK_NULL_HANDLE;
    VkDescriptorSetLayout fallbackSetLayout_ = VK_NULL_HANDLE;
#endif
};

} // namespace swg::nextgen::gl08::features

#endif // INCLUDED_GL08_VK_UPSCALERS_HPP

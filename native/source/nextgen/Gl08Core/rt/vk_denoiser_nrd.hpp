// ======================================================================
//
// vk_denoiser_nrd.hpp
//
// Pluggable RT denoiser layer for SWG Next-Gen Gl08Core/rt/:
//   - NrdDenoiserWrapper: Clean adapter for NVIDIA NRD
//     (ReBLUR / ReLAX / SIGMA) supporting compile-time SDK link
//     (#ifdef SWG_GL08_WITH_NRD) or runtime function-table hooks
//     (NrdExternalHooks) consuming depth, world normals, roughness,
//     and per-object/camera motion vectors.
//   - SvgfDenoiser: Full Vulkan compute temporal/spatial SVGF fallback
//     (svgf_temporal.comp + multi-iteration Edge-Avoiding A-Trous
//      wavelet filter svgf_atrous.comp).
//   - VkDenoiser: Unified facade that selects NRD when available or
//     falls back seamlessly to SVGF.
//
// ======================================================================

#ifndef SWG_NEXTGEN_GL08_VK_DENOISER_NRD_HPP
#define SWG_NEXTGEN_GL08_VK_DENOISER_NRD_HPP

#include "vk_rt_dispatch.hpp"

#include <array>
#include <cstdint>
#include <string_view>

namespace swg::nextgen::gl08::rt {

// ----------------------------------------------------------------------
// Denoiser enums & frame contract
// ----------------------------------------------------------------------

enum class DenoiserBackendKind : uint32_t {
    Auto         = 0, // Prefer NVIDIA NRD (ReBLUR/ReLAX/SIGMA), fall back to SVGF
    NvidiaNrd    = 1,
    SvgfFallback = 2,
};

enum class NrdMethod : uint32_t {
    Reblur = 0, // Default for glossy reflections, RTAO, diffuse GI
    Relax  = 1, // Unbiased diffuse/specular fallback
    Sigma  = 2, // Penumbra-aware directional/local shadows
};

enum class DenoiseSignal : uint32_t {
    Shadow             = 0, // SIGMA or scalar SVGF (R = sunVis, G = localVis, B = hitDist)
    SpecularReflection = 1, // ReBLUR/ReLAX or RGB SVGF (RGB = radiance, A = hitDist)
    AmbientOcclusion   = 2, // ReBLUR or scalar SVGF (R = ao, G = normHitDist)
    DiffuseGi          = 3, // ReBLUR/ReLAX or RGB SVGF (RGB = irradiance, A = hitDist)
    Count              = 4,
};

struct DenoiserFrameInputs {
    uint32_t width = 0;
    uint32_t height = 0;
    uint32_t frameIndex = 0;
    float deltaTimeSec = 1.0f / 60.0f;
    bool resetHistory = false;
    bool isReversedZ = false;
    float nearPlane = 0.1f;
    float farPlane = 2000.0f;

    // Camera matrices (current + previous frame)
    Mat4 view = Mat4::identity();
    Mat4 proj = Mat4::identity();
    Mat4 viewPrev = Mat4::identity();
    Mat4 projPrev = Mat4::identity();
    Vec2 jitter{};
    Vec2 jitterPrev{};
    Vec2 motionVectorScale{1.0f, 1.0f}; // Converts texture MV to [-1..1] UV delta

    // Required G-buffer views (SHADER_READ_ONLY_OPTIMAL)
    VkImageView depthView = VK_NULL_HANDLE;
    VkImageView normalRoughnessView = VK_NULL_HANDLE;
    VkImageView motionVectorsView = VK_NULL_HANDLE;
    VkSampler linearClampSampler = VK_NULL_HANDLE;

    // Previous-frame G-buffer snapshots (used by SVGF temporal reprojection).
    // If VK_NULL_HANDLE, SvgfDenoiser snapshots internal history views.
    VkImageView prevDepthView = VK_NULL_HANDLE;
    VkImageView prevNormalRoughnessView = VK_NULL_HANDLE;
};

struct SvgfConfig {
    uint32_t atrousIterations = 4;    // 1..5 (step sizes 1, 2, 4, 8, 16)
    float alphaColor = 0.05f;
    float alphaMoments = 0.20f;
    float depthThreshold = 0.05f;
    float normalThreshold = 0.85f;
    float phiColor = 4.0f;
    float phiNormal = 128.0f;
    float phiDepth = 1.0f;
};

struct NrdConfig {
    NrdMethod reflectionMethod = NrdMethod::Reblur;
    NrdMethod diffuseGiMethod  = NrdMethod::Reblur;
    NrdMethod aoMethod         = NrdMethod::Reblur;
    NrdMethod shadowMethod     = NrdMethod::Sigma;

    float reblurMaxAccumulatedFrameNum = 30.0f;
    float reblurMaxFastAccumulatedFrameNum = 6.0f;
    float relaxDiffuseMaxAccumulatedFrameNum = 30.0f;
    float relaxSpecularMaxAccumulatedFrameNum = 30.0f;
    float sigmaLightDirection[3] = {0.0f, 1.0f, 0.0f};
    float sigmaPlaneDistanceSensitivity = 0.02f;
    float splitScreen = 0.0f; // 0 = full denoised
    bool enableAntiFirefly = true;
    bool enableValidationOverlay = false;
};

// ----------------------------------------------------------------------
// Runtime pluggable NVIDIA NRD hook table (allows loading an external
// NRD DLL/bridge without hard compile-time dependency on the NRD SDK).
// ----------------------------------------------------------------------

struct NrdDispatchParams {
    DenoiseSignal signal = DenoiseSignal::Shadow;
    NrdMethod method = NrdMethod::Reblur;
    const DenoiserFrameInputs* frame = nullptr;
    const NrdConfig* config = nullptr;
    VkImageView noisyInputView = VK_NULL_HANDLE;
    VkImageView denoisedOutputView = VK_NULL_HANDLE;
    VkImage noisyInputImage = VK_NULL_HANDLE;
    VkImage denoisedOutputImage = VK_NULL_HANDLE;
};

struct NrdExternalHooks {
    void* userData = nullptr;
    bool (*create)(void* userData, const VkRtDispatch* dispatch, uint32_t width, uint32_t height, const NrdConfig* cfg) = nullptr;
    void (*destroy)(void* userData) = nullptr;
    bool (*resize)(void* userData, uint32_t width, uint32_t height) = nullptr;
    bool (*dispatch)(void* userData, VkCommandBuffer cmd, const NrdDispatchParams* params) = nullptr;

    [[nodiscard]] bool isComplete() const noexcept {
        return create != nullptr && destroy != nullptr && resize != nullptr && dispatch != nullptr;
    }
};

// ----------------------------------------------------------------------
// NVIDIA NRD Wrapper (ReBLUR / ReLAX / SIGMA)
// ----------------------------------------------------------------------

class NrdDenoiserWrapper {
public:
    NrdDenoiserWrapper() = default;
    ~NrdDenoiserWrapper();

    NrdDenoiserWrapper(const NrdDenoiserWrapper&) = delete;
    NrdDenoiserWrapper& operator=(const NrdDenoiserWrapper&) = delete;

    // Optional external hooks may be supplied before init() to integrate a
    // dynamically loaded NRD bridge (e.g. NRD + NRI Vulkan wrapper).
    void setExternalHooks(const NrdExternalHooks& hooks) noexcept { m_hooks = hooks; }

    [[nodiscard]] bool init(
        const VkRtDispatch* dispatch,
        uint32_t width,
        uint32_t height,
        const NrdConfig& cfg = {});
    void destroy();
    [[nodiscard]] bool resize(uint32_t width, uint32_t height);

    [[nodiscard]] bool isAvailable() const noexcept;
    [[nodiscard]] bool isInitialized() const noexcept { return m_initialized; }

    [[nodiscard]] NrdMethod methodForSignal(DenoiseSignal signal) const noexcept;

    [[nodiscard]] bool denoise(
        VkCommandBuffer cmd,
        DenoiseSignal signal,
        const DenoiserFrameInputs& frame,
        const GpuImage& noisyInput,
        GpuImage& denoisedOutput);

    void setConfig(const NrdConfig& cfg) noexcept { m_cfg = cfg; }
    [[nodiscard]] const NrdConfig& config() const noexcept { return m_cfg; }

private:
    const VkRtDispatch* m_dispatch = nullptr;
    NrdConfig m_cfg{};
    NrdExternalHooks m_hooks{};
    bool m_initialized = false;
    uint32_t m_width = 0;
    uint32_t m_height = 0;
};

// ----------------------------------------------------------------------
// Temporal/Spatial SVGF Fallback Compute Denoiser
// ----------------------------------------------------------------------

class SvgfDenoiser {
public:
    SvgfDenoiser() = default;
    ~SvgfDenoiser();

    SvgfDenoiser(const SvgfDenoiser&) = delete;
    SvgfDenoiser& operator=(const SvgfDenoiser&) = delete;

    [[nodiscard]] bool init(
        const VkRtDispatch* dispatch,
        const SpirvLoaderFn& loadSpirv,
        const SvgfConfig& cfg = {});
    void destroy();
    [[nodiscard]] bool resize(uint32_t width, uint32_t height);

    [[nodiscard]] bool isReady() const noexcept {
        return m_temporalPipeline != VK_NULL_HANDLE && m_atrousPipeline != VK_NULL_HANDLE;
    }

    // Runs temporal reprojection + moments + multi-iteration A-Trous wavelet filter.
    // Returns reference to the denoised output image (owned by SvgfDenoiser).
    [[nodiscard]] const GpuImage& denoise(
        VkCommandBuffer cmd,
        DenoiseSignal signal,
        const DenoiserFrameInputs& frame,
        const GpuImage& noisyInput);

    void setConfig(const SvgfConfig& cfg) noexcept { m_cfg = cfg; }
    [[nodiscard]] const SvgfConfig& config() const noexcept { return m_cfg; }

private:
    static constexpr uint32_t kFrames = kDefaultFramesInFlight;
    static constexpr uint32_t kMaxAtrousIterations = 5;

    struct SignalHistory {
        std::array<GpuImage, 2> signal{};   // Ping-pong temporal history (RGB + variance)
        std::array<GpuImage, 2> moments{};  // Ping-pong moments (m1, m2, historyLen)
        std::array<GpuImage, 2> atrous{};   // Ping-pong spatial filter targets
        std::array<VkDescriptorSet, kFrames> temporalSets{};
        std::array<std::array<VkDescriptorSet, kMaxAtrousIterations>, kFrames> atrousSets{};
        uint32_t historyIndex = 0;
        bool hasHistory = false;
    };

    const VkRtDispatch* m_dispatch = nullptr;
    SvgfConfig m_cfg{};
    uint32_t m_width = 0;
    uint32_t m_height = 0;

    VkDescriptorPool m_pool = VK_NULL_HANDLE;
    VkDescriptorSetLayout m_temporalDsl = VK_NULL_HANDLE;
    VkPipelineLayout m_temporalLayout = VK_NULL_HANDLE;
    VkPipeline m_temporalPipeline = VK_NULL_HANDLE;

    VkDescriptorSetLayout m_atrousDsl = VK_NULL_HANDLE;
    VkPipelineLayout m_atrousLayout = VK_NULL_HANDLE;
    VkPipeline m_atrousPipeline = VK_NULL_HANDLE;

    std::array<SignalHistory, static_cast<size_t>(DenoiseSignal::Count)> m_signals{};
    GpuImage m_fallbackEmpty{};

    [[nodiscard]] bool allocateSignalImages(SignalHistory& sh, uint32_t width, uint32_t height, const char* tag);
    void freeSignalImages(SignalHistory& sh);
};

// ----------------------------------------------------------------------
// Unified Facade (NRD with automatic SVGF fallback)
// ----------------------------------------------------------------------

class VkDenoiser {
public:
    VkDenoiser() = default;
    ~VkDenoiser() { destroy(); }

    void setNrdExternalHooks(const NrdExternalHooks& hooks) noexcept {
        m_nrd.setExternalHooks(hooks);
    }

    [[nodiscard]] bool init(
        const VkRtDispatch* dispatch,
        const SpirvLoaderFn& loadSpirv,
        uint32_t width,
        uint32_t height,
        DenoiserBackendKind preferred = DenoiserBackendKind::Auto,
        const NrdConfig& nrdCfg = {},
        const SvgfConfig& svgfCfg = {});
    void destroy();
    [[nodiscard]] bool resize(uint32_t width, uint32_t height);

    // Denoises `noisyInput` and returns a pointer to the resolved denoised image
    // (either NRD-allocated target or SVGF's internal ping-pong output).
    [[nodiscard]] const GpuImage* denoise(
        VkCommandBuffer cmd,
        DenoiseSignal signal,
        const DenoiserFrameInputs& frame,
        const GpuImage& noisyInput);

    [[nodiscard]] DenoiserBackendKind activeBackend() const noexcept { return m_activeBackend; }
    [[nodiscard]] std::string_view activeBackendName() const noexcept;
    [[nodiscard]] uint64_t historyResetCount() const noexcept { return m_historyResets; }

    NrdDenoiserWrapper& nrd() noexcept { return m_nrd; }
    SvgfDenoiser& svgf() noexcept { return m_svgf; }

private:
    const VkRtDispatch* m_dispatch = nullptr;
    DenoiserBackendKind m_activeBackend = DenoiserBackendKind::SvgfFallback;
    NrdDenoiserWrapper m_nrd;
    SvgfDenoiser m_svgf;
    std::array<GpuImage, static_cast<size_t>(DenoiseSignal::Count)> m_nrdOutputs{};
    uint64_t m_historyResets = 0;
};

} // namespace swg::nextgen::gl08::rt

#endif // SWG_NEXTGEN_GL08_VK_DENOISER_NRD_HPP

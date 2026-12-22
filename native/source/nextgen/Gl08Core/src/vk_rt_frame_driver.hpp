// ======================================================================
//
// vk_rt_frame_driver.hpp
//
// Standalone C++20 frame orchestrator for all Gl08Core/rt/ subsystems:
//   - rt::StaticBlasCache
//   - rt::DynamicBlasRing
//   - rt::OpacityMicromapBuilder (optional; graceful fallback if absent)
//   - rt::TlasBuilder
//   - rt::RtShadowsPass
//   - rt::RtReflectionsPass
//   - rt::RtAoPass
//   - rt::DdgiPass
//   - rt::SvgfDenoiser
//
// Loads and validates all 7 compiled rt/*.spv compute shaders via
// vk_spv_loader.hpp, adapting pass-local "*.comp.spv" lookup names to
// canonical SpvShaderId entries.
//
// Lifecycle:
//   init() -> [resize()] -> recordFrame() ... -> shutdown()
//
// When ray tracing extensions are unavailable, toggled off, or any
// required rt/*.spv shader cannot be loaded, init() cleans up any
// partial state and leaves the driver in a deterministic fallback state
// so callers continue rendering cleanly on the raster path.
//
// ======================================================================

#ifndef SWG_NEXTGEN_GL08_VK_RT_FRAME_DRIVER_HPP
#define SWG_NEXTGEN_GL08_VK_RT_FRAME_DRIVER_HPP

#include "vk_denoiser_nrd.hpp"
#include "vk_rt_accel.hpp"
#include "vk_rt_dispatch.hpp"
#include "vk_rt_passes.hpp"
#include "vk_spv_loader.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <functional>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace swg::nextgen::gl08
{

inline constexpr std::array<SpvShaderId, 7> kRtSpvShaderIds{{
    SpvShaderId::RtDdgiTrace,
    SpvShaderId::RtDdgiUpdate,
    SpvShaderId::RtReflections,
    SpvShaderId::RtRtao,
    SpvShaderId::RtShadows,
    SpvShaderId::SvgfAtrous,
    SpvShaderId::SvgfTemporal,
}};

inline constexpr std::size_t kRtSpvShaderCount = kRtSpvShaderIds.size();

enum class RtDriverStatus : uint8_t
{
    Uninitialized = 0,
    Active,
    DisabledByConfig,
    FallbackNoRtExtensions,
    FallbackShadersMissing,
    FallbackInitFailed,
};

[[nodiscard]] std::string_view rtDriverStatusName(RtDriverStatus status) noexcept;

struct RtSpvShaderStatus
{
    SpvShaderId id = SpvShaderId::Count;
    std::string_view canonicalName{};
    bool loaded = false;
    SpvLoadError errorCode = SpvLoadError::None;
    std::size_t byteSize = 0u;
    uint32_t versionMajor = 0u;
    uint32_t versionMinor = 0u;
    std::string resolvedPath{};
    std::string error{};
};

struct RtSpvLoadReport
{
    std::array<RtSpvShaderStatus, kRtSpvShaderCount> shaders{};
    std::size_t loadedCount = 0u;
    std::size_t requiredCount = kRtSpvShaderCount;

    [[nodiscard]] bool allLoaded() const noexcept
    {
        return loadedCount == requiredCount;
    }
};

struct VkRtFrameDriverConfig
{
    bool enabled = true;
    bool enableStaticBlas = true;
    bool enableDynamicBlas = true;
    bool enableOpacityMicromap = true;
    bool enableShadows = true;
    bool enableReflections = true;
    bool enableRtao = true;
    bool enableDdgi = true;
    bool enableSvgfDenoise = true;

    uint32_t framesInFlight = rt::kDefaultFramesInFlight;
    uint32_t initialWidth = 0u;
    uint32_t initialHeight = 0u;

    uint32_t maxTlasInstances = 16384u;
    VkDeviceSize staticBlasVramBudgetBytes = 512ull * 1024ull * 1024ull;
    VkDeviceSize staticBlasScratchPoolBytes = 32ull * 1024ull * 1024ull;
    uint32_t maxPendingCompactions = 128u;
    VkDeviceSize dynamicBlasScratchPerFrameBytes = 16ull * 1024ull * 1024ull;
    VkDeviceSize dynamicBlasUploadPerFrameBytes = 16ull * 1024ull * 1024ull;
    VkDeviceSize ommScratchBudgetBytes = 8ull * 1024ull * 1024ull;

    uint64_t ommEvictionAgeFrames = 240u;
    uint64_t dynamicBlasPruneAgeFrames = 120u;

    // Optional override directory for vk_spv_loader.hpp (empty uses SWG_GL08_SPV_DIR / compiled_spv).
    std::filesystem::path spvOverrideDir{};

    rt::RtShadowsConfig shadows{};
    rt::RtReflectionsConfig reflections{};
    rt::RtAoConfig rtao{};
    rt::DdgiConfig ddgi{};
    rt::SvgfConfig svgf{};

    std::function<void(int /*severity 0=info,1=warn,2=err*/, std::string_view)> logFn{};
};

struct VkRtFrameDriverInitInfo
{
    VkInstance instance = VK_NULL_HANDLE;
    VkPhysicalDevice physicalDevice = VK_NULL_HANDLE;
    VkDevice device = VK_NULL_HANDLE;
    PFN_vkGetInstanceProcAddr getInstanceProcAddr = nullptr;
    PFN_vkGetDeviceProcAddr getDeviceProcAddr = nullptr;
    std::span<const std::string_view> enabledDeviceExtensions{};

    // Optional pre-probed capabilities. When omitted, init() probes via rt::probeRtCapabilities().
    std::optional<rt::RtCapabilities> preProbedCaps{};

    VkRtFrameDriverConfig config{};
};

struct VkRtFrameInputs
{
    uint64_t frameIndex = 0u;
    uint32_t width = 0u;
    uint32_t height = 0u;
    float deltaTimeSec = 1.0f / 60.0f;
    bool resetHistory = false;
    bool isReversedZ = false;
    float nearPlane = 0.1f;
    float farPlane = 2000.0f;

    // Optional per-frame geometry maintenance submitted before TLAS update.
    std::span<const rt::OmmBuildRequest> ommBuildRequests{};
    std::span<const rt::StaticBlasBuildDesc> staticBlasRequests{};
    std::span<const rt::DynamicSkinnedMeshDesc> dynamicSkinnedMeshes{};

    // Instances submitted to TlasBuilder (ShadowVolume & 2D UI draws are filtered automatically).
    std::span<const rt::DrawInstanceDesc> instances{};

    // G-buffer & sampling views (must be in VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL).
    VkImageView depthView = VK_NULL_HANDLE;
    VkImageView normalRoughnessView = VK_NULL_HANDLE;
    VkImageView sceneColorView = VK_NULL_HANDLE;
    VkImageView motionVectorsView = VK_NULL_HANDLE;
    VkImageView prevDepthView = VK_NULL_HANDLE;
    VkImageView prevNormalRoughnessView = VK_NULL_HANDLE;
    VkSampler linearClampSampler = VK_NULL_HANDLE;

    // Camera, lighting, and DDGI volume parameters.
    rt::RtCameraUniforms camera{};
    rt::Mat4 prevView = rt::Mat4::identity();
    rt::Mat4 prevProj = rt::Mat4::identity();
    rt::Vec2 jitter{};
    rt::Vec2 jitterPrev{};
    rt::Vec2 motionVectorScale{1.0f, 1.0f};
    std::span<const rt::LocalLightGpu> localLights{};
    rt::Vec3 ddgiFocusWorldPos{};
    rt::Vec3 sunDir{0.0f, 1.0f, 0.0f};
    rt::Vec3 sunColor{1.0f, 0.96f, 0.90f};
    float sunIntensity = 4.0f;
    float skyIntensity = 1.0f;
};

struct VkRtFrameOutputs
{
    bool active = false;
    bool tlasValid = false;
    bool ommActive = false;
    uint64_t frameIndex = 0u;

    VkAccelerationStructureKHR tlas = VK_NULL_HANDLE;
    rt::TlasFilterStats tlasStats{};

    const rt::GpuImage* shadowsRaw = nullptr;
    const rt::GpuImage* shadowsDenoised = nullptr;
    const rt::GpuImage* reflectionsRaw = nullptr;
    const rt::GpuImage* reflectionsDenoised = nullptr;
    const rt::GpuImage* rtaoRaw = nullptr;
    const rt::GpuImage* rtaoDenoised = nullptr;

    // DDGI maintains temporal hysteresis & Chebyshev visibility filtering in probe-atlas space.
    const rt::GpuImage* ddgiIrradianceAtlas = nullptr;
    const rt::GpuImage* ddgiVisibilityAtlas = nullptr;
    const rt::GpuBuffer* ddgiGridUniformBuffer = nullptr;

    bool shadowsExecuted = false;
    bool reflectionsExecuted = false;
    bool rtaoExecuted = false;
    bool ddgiExecuted = false;
    bool svgfExecuted = false;

    [[nodiscard]] const rt::GpuImage* effectiveShadows() const noexcept
    {
        return shadowsDenoised != nullptr ? shadowsDenoised : shadowsRaw;
    }

    [[nodiscard]] const rt::GpuImage* effectiveReflections() const noexcept
    {
        return reflectionsDenoised != nullptr ? reflectionsDenoised : reflectionsRaw;
    }

    [[nodiscard]] const rt::GpuImage* effectiveRtao() const noexcept
    {
        return rtaoDenoised != nullptr ? rtaoDenoised : rtaoRaw;
    }
};

class VkRtFrameDriver
{
public:
    VkRtFrameDriver() = default;
    ~VkRtFrameDriver();

    // Non-copyable & non-movable because rt/ subsystems retain &m_dispatch.
    VkRtFrameDriver(const VkRtFrameDriver&) = delete;
    VkRtFrameDriver& operator=(const VkRtFrameDriver&) = delete;
    VkRtFrameDriver(VkRtFrameDriver&&) = delete;
    VkRtFrameDriver& operator=(VkRtFrameDriver&&) = delete;

    // Normalizes canonical names ("rt/rt_shadows", "rt/rt_shadows.spv"), bare names
    // ("rt_shadows"), and pass-local names ("rt_shadows.comp.spv") to SpvShaderId.
    [[nodiscard]] static std::optional<SpvShaderId> resolveRtShaderId(std::string_view request) noexcept;

    // Preloads and validates all 7 rt/*.spv shaders via vk_spv_loader.hpp without
    // requiring a live Vulkan device.
    [[nodiscard]] static RtSpvLoadReport preloadAndValidateRtShaders(
        const std::filesystem::path& overrideDir = {},
        std::array<std::vector<uint32_t>, kRtSpvShaderCount>* outWords = nullptr);

    // Initializes the Vulkan RT dispatch table, loads all 7 rt/*.spv shaders, and
    // brings up all enabled rt/ subsystems. Returns true when active; on fallback
    // (disabled, missing RT extensions, missing shaders, or init error) cleans up
    // any partial state, records the reason in status(), and returns false.
    [[nodiscard]] bool init(const VkRtFrameDriverInitInfo& info);

    // Resizes screen-resolution RT targets (shadows, reflections, RTAO) and SVGF history.
    [[nodiscard]] bool resize(uint32_t width, uint32_t height);

    // Records a full RT frame:
    //   OMM/BLAS maintenance -> TLAS update -> RT shadows/reflections/AO/DDGI -> SVGF denoise.
    // Returns an inactive VkRtFrameOutputs when the driver is in fallback mode or inputs are incomplete.
    [[nodiscard]] VkRtFrameOutputs recordFrame(VkCommandBuffer cmd, const VkRtFrameInputs& inputs);

    // Deterministic reverse-order shutdown of all subsystems. Safe to call repeatedly.
    void shutdown() noexcept;

    // Status & diagnostics
    [[nodiscard]] RtDriverStatus status() const noexcept { return m_status; }
    [[nodiscard]] bool isActive() const noexcept { return m_status == RtDriverStatus::Active; }
    [[nodiscard]] bool isFallback() const noexcept { return m_status != RtDriverStatus::Active; }
    [[nodiscard]] bool isOpacityMicromapActive() const noexcept { return m_ommActive; }
    [[nodiscard]] const VkRtFrameDriverConfig& config() const noexcept { return m_cfg; }
    [[nodiscard]] const rt::RtCapabilities& capabilities() const noexcept { return m_dispatch.caps; }
    [[nodiscard]] const RtSpvLoadReport& spvReport() const noexcept { return m_spvReport; }
    [[nodiscard]] uint32_t width() const noexcept { return m_width; }
    [[nodiscard]] uint32_t height() const noexcept { return m_height; }

    // Direct subsystem accessors (for callers building BLAS/OMM handles externally)
    [[nodiscard]] const rt::VkRtDispatch& dispatch() const noexcept { return m_dispatch; }
    [[nodiscard]] rt::StaticBlasCache& staticBlasCache() noexcept { return m_staticBlasCache; }
    [[nodiscard]] const rt::StaticBlasCache& staticBlasCache() const noexcept { return m_staticBlasCache; }
    [[nodiscard]] rt::DynamicBlasRing& dynamicBlasRing() noexcept { return m_dynamicBlasRing; }
    [[nodiscard]] const rt::DynamicBlasRing& dynamicBlasRing() const noexcept { return m_dynamicBlasRing; }
    [[nodiscard]] rt::OpacityMicromapBuilder& opacityMicromapBuilder() noexcept { return m_ommBuilder; }
    [[nodiscard]] const rt::OpacityMicromapBuilder& opacityMicromapBuilder() const noexcept { return m_ommBuilder; }
    [[nodiscard]] rt::TlasBuilder& tlasBuilder() noexcept { return m_tlasBuilder; }
    [[nodiscard]] const rt::TlasBuilder& tlasBuilder() const noexcept { return m_tlasBuilder; }
    [[nodiscard]] rt::RtShadowsPass& shadowsPass() noexcept { return m_shadows; }
    [[nodiscard]] const rt::RtShadowsPass& shadowsPass() const noexcept { return m_shadows; }
    [[nodiscard]] rt::RtReflectionsPass& reflectionsPass() noexcept { return m_reflections; }
    [[nodiscard]] const rt::RtReflectionsPass& reflectionsPass() const noexcept { return m_reflections; }
    [[nodiscard]] rt::RtAoPass& rtaoPass() noexcept { return m_rtao; }
    [[nodiscard]] const rt::RtAoPass& rtaoPass() const noexcept { return m_rtao; }
    [[nodiscard]] rt::DdgiPass& ddgiPass() noexcept { return m_ddgi; }
    [[nodiscard]] const rt::DdgiPass& ddgiPass() const noexcept { return m_ddgi; }
    [[nodiscard]] rt::SvgfDenoiser& svgfDenoiser() noexcept { return m_svgf; }
    [[nodiscard]] const rt::SvgfDenoiser& svgfDenoiser() const noexcept { return m_svgf; }

private:
    static std::optional<std::size_t> rtShaderSlotIndex(SpvShaderId id) noexcept;
    [[nodiscard]] bool hasRequiredRtEntryPoints() const noexcept;
    [[nodiscard]] bool hasRequiredOmmEntryPoints() const noexcept;
    [[nodiscard]] rt::SpirvLoaderFn makeSpirvLoader() const;
    void log(int severity, std::string_view message) const;

    VkRtFrameDriverConfig m_cfg{};
    RtDriverStatus m_status = RtDriverStatus::Uninitialized;
    uint32_t m_width = 0u;
    uint32_t m_height = 0u;

    // 1. Dynamic dispatch & capabilities
    rt::VkRtDispatch m_dispatch{};

    // 2. Preloaded & validated rt/*.spv binaries
    RtSpvLoadReport m_spvReport{};
    std::array<std::vector<uint32_t>, kRtSpvShaderCount> m_spvCache{};

    // 3-6. Acceleration structure & OMM subsystems
    rt::StaticBlasCache m_staticBlasCache{};
    rt::DynamicBlasRing m_dynamicBlasRing{};
    rt::OpacityMicromapBuilder m_ommBuilder{};
    rt::TlasBuilder m_tlasBuilder{};

    // 7-10. Hardware RT compute passes
    rt::RtShadowsPass m_shadows{};
    rt::RtReflectionsPass m_reflections{};
    rt::RtAoPass m_rtao{};
    rt::DdgiPass m_ddgi{};

    // 11. Temporal/spatial SVGF denoiser
    rt::SvgfDenoiser m_svgf{};

    // Subsystem readiness flags
    bool m_staticBlasReady = false;
    bool m_dynamicBlasReady = false;
    bool m_ommActive = false;
    bool m_tlasReady = false;
};

} // namespace swg::nextgen::gl08

#endif // SWG_NEXTGEN_GL08_VK_RT_FRAME_DRIVER_HPP

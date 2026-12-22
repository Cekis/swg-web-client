// ======================================================================
//
// vk_rt_passes.hpp
//
// Inline VK_KHR_ray_query compute passes for SWG Next-Gen Gl08Core/rt/:
//   1. RtShadowsPass     - Directional sun + spot/point soft shadows
//   2. RtReflectionsPass - Hybrid SSR fallback + GGX VNDF RT reflections
//   3. RtAoPass          - Cosine-weighted hemisphere RTAO
//   4. DdgiPass          - Toroidal scrolling DDGI probe grid tracing
//                          + octahedral irradiance (8x8+border) &
//                          Chebyshev visibility (16x16+border) atlases
//
// Each pass loads its compiled SPIR-V via SpirvLoaderFn, manages its own
// descriptor sets, push constants, output targets, and Sync2 barriers.
//
// ======================================================================

#ifndef SWG_NEXTGEN_GL08_VK_RT_PASSES_HPP
#define SWG_NEXTGEN_GL08_VK_RT_PASSES_HPP

#include "vk_rt_accel.hpp"

#include <array>
#include <cstdint>
#include <span>

namespace swg::nextgen::gl08::rt {

// ----------------------------------------------------------------------
// Shared GPU uniform / SSBO layouts matching rt_common.glsl (std140/430)
// ----------------------------------------------------------------------

struct alignas(16) LocalLightGpu {
    Vec4 positionRadius{};    // xyz = world pos, w = emitter radius
    Vec4 directionRange{};    // xyz = normalized spot dir, w = range
    Vec4 colorIntensity{};    // rgb = linear color, w = intensity
    Vec4 coneAndType{};       // x = cosInner, y = cosOuter, z = uintBitsAsFloat(type), w = castShadow
};

struct alignas(16) RtCameraUniforms {
    Mat4 view = Mat4::identity();
    Mat4 proj = Mat4::identity();
    Mat4 invView = Mat4::identity();
    Mat4 invProj = Mat4::identity();
    Mat4 viewProj = Mat4::identity();
    Mat4 invViewProj = Mat4::identity();
    Vec4 cameraPosNear{0.0f, 0.0f, 0.0f, 0.1f};
    Vec4 sunDirHalfAngle{0.0f, 1.0f, 0.0f, 0.0093f};
    Vec4 sunColorIntensity{1.0f, 0.96f, 0.90f, 4.0f};
    Vec4 skyZenith{0.18f, 0.34f, 0.65f, 0.35f};
    Vec4 skyHorizon{0.55f, 0.62f, 0.72f, 2000.0f};
    uint32_t frameInfo[4] = {0, 0, 0, 0}; // width, height, frameIndex, localLightCount
    Vec4 params{0.0f, 250.0f, 2.5f, 0.45f}; // isReversedZ, shadowMaxDist, rtaoRadius, ssrMaxRoughness
};

struct alignas(16) DdgiGridUniforms {
    Vec4 originAndSpacing{0.0f, 0.0f, 0.0f, 4.0f};
    int32_t probeCounts[4] = {16, 8, 16, 128}; // x, y, z, raysPerProbe
    int32_t scrollOffset[4] = {0, 0, 0, 64};   // sx, sy, sz, probesPerRow
    Vec4 blendParams{0.97f, 0.15f, 0.35f, 120.0f}; // hysteresis, normalBias, viewBias, maxRayDist
    Vec4 sunDirAndIntensity{0.0f, 1.0f, 0.0f, 4.0f};
    Vec4 sunColorAndSky{1.0f, 0.96f, 0.90f, 1.0f};
    uint32_t frameAndFlags[4] = {0, 10, 18, 1}; // frameIndex, irrTile, visTile, multiBounce
    Mat4 rayRotation = Mat4::identity();
};

// ----------------------------------------------------------------------
// Per-frame common input bindings for RT passes
// ----------------------------------------------------------------------

struct RtPassFrameInputs {
    uint32_t width = 0;
    uint32_t height = 0;
    uint32_t frameIndex = 0;

    VkAccelerationStructureKHR tlas = VK_NULL_HANDLE;
    VkBuffer instanceMetadataBuffer = VK_NULL_HANDLE;
    VkDeviceSize instanceMetadataSize = 0;

    VkImageView depthView = VK_NULL_HANDLE;
    VkImageView normalRoughnessView = VK_NULL_HANDLE;
    VkImageView sceneColorView = VK_NULL_HANDLE; // Used by hybrid SSR reflections
    VkSampler linearClampSampler = VK_NULL_HANDLE;

    RtCameraUniforms camera{};
    std::span<const LocalLightGpu> localLights{};
};

// ----------------------------------------------------------------------
// Pass configurations
// ----------------------------------------------------------------------

struct RtShadowsConfig {
    bool enabled = true;
    bool enableSoftSun = true;
    uint32_t maxLocalLights = 64;
    uint32_t maxLocalLightsPerPixel = 8;
    float normalBias = 0.06f;
    float minT = 0.02f;
};

struct RtReflectionsConfig {
    bool enabled = true;
    bool enableSsrFallback = true;
    float maxRayDist = 180.0f;
    float normalBias = 0.05f;
    float ssrThickness = 0.35f;
    uint32_t ssrMaxSteps = 32;
};

struct RtAoConfig {
    bool enabled = true;
    uint32_t samplesPerPixel = 2;
    float radius = 2.5f;
    float normalBias = 0.04f;
    float power = 1.25f;
};

struct DdgiConfig {
    bool enabled = true;
    bool enableMultiBounce = true;
    int32_t probeCountX = 16;
    int32_t probeCountY = 8;
    int32_t probeCountZ = 16;
    float probeSpacing = 4.0f;
    uint32_t raysPerProbe = 128;
    uint32_t probesPerRow = 64;
    float hysteresis = 0.97f;
    float normalBias = 0.15f;
    float maxRayDist = 120.0f;
    float depthSharpness = 50.0f;
    float backfaceThreshold = 0.25f;
};

// ----------------------------------------------------------------------
// Individual pass classes
// ----------------------------------------------------------------------

class RtShadowsPass {
public:
    RtShadowsPass() = default;
    ~RtShadowsPass();

    [[nodiscard]] bool init(const VkRtDispatch* dispatch, const SpirvLoaderFn& loadSpirv, const RtShadowsConfig& cfg = {});
    void destroy();
    [[nodiscard]] bool resize(uint32_t width, uint32_t height);
    void record(VkCommandBuffer cmd, const RtPassFrameInputs& in);

    void setConfig(const RtShadowsConfig& cfg) noexcept { m_cfg = cfg; }
    [[nodiscard]] const RtShadowsConfig& config() const noexcept { return m_cfg; }
    [[nodiscard]] const GpuImage& outputImage() const noexcept { return m_output; }
    [[nodiscard]] bool isReady() const noexcept { return m_pipeline != VK_NULL_HANDLE; }

private:
    static constexpr uint32_t kFrames = kDefaultFramesInFlight;

    const VkRtDispatch* m_dispatch = nullptr;
    RtShadowsConfig m_cfg{};
    VkDescriptorSetLayout m_dsl = VK_NULL_HANDLE;
    VkDescriptorPool m_pool = VK_NULL_HANDLE;
    std::array<VkDescriptorSet, kFrames> m_sets{};
    VkPipelineLayout m_layout = VK_NULL_HANDLE;
    VkPipeline m_pipeline = VK_NULL_HANDLE;
    std::array<GpuBuffer, kFrames> m_camUbos{};
    std::array<GpuBuffer, kFrames> m_lightSsbos{};
    GpuImage m_output{}; // RGBA16F: sunVis, localVis, penumbraHitDist, confidence
};

class RtReflectionsPass {
public:
    RtReflectionsPass() = default;
    ~RtReflectionsPass();

    [[nodiscard]] bool init(const VkRtDispatch* dispatch, const SpirvLoaderFn& loadSpirv, const RtReflectionsConfig& cfg = {});
    void destroy();
    [[nodiscard]] bool resize(uint32_t width, uint32_t height);
    void record(VkCommandBuffer cmd, const RtPassFrameInputs& in);

    void setConfig(const RtReflectionsConfig& cfg) noexcept { m_cfg = cfg; }
    [[nodiscard]] const RtReflectionsConfig& config() const noexcept { return m_cfg; }
    [[nodiscard]] const GpuImage& outputImage() const noexcept { return m_output; }
    [[nodiscard]] bool isReady() const noexcept { return m_pipeline != VK_NULL_HANDLE; }

private:
    static constexpr uint32_t kFrames = kDefaultFramesInFlight;

    const VkRtDispatch* m_dispatch = nullptr;
    RtReflectionsConfig m_cfg{};
    VkDescriptorSetLayout m_dsl = VK_NULL_HANDLE;
    VkDescriptorPool m_pool = VK_NULL_HANDLE;
    std::array<VkDescriptorSet, kFrames> m_sets{};
    VkPipelineLayout m_layout = VK_NULL_HANDLE;
    VkPipeline m_pipeline = VK_NULL_HANDLE;
    std::array<GpuBuffer, kFrames> m_camUbos{};
    GpuImage m_output{}; // RGBA16F: radiance.rgb, hitDist.a
};

class RtAoPass {
public:
    RtAoPass() = default;
    ~RtAoPass();

    [[nodiscard]] bool init(const VkRtDispatch* dispatch, const SpirvLoaderFn& loadSpirv, const RtAoConfig& cfg = {});
    void destroy();
    [[nodiscard]] bool resize(uint32_t width, uint32_t height);
    void record(VkCommandBuffer cmd, const RtPassFrameInputs& in);

    void setConfig(const RtAoConfig& cfg) noexcept { m_cfg = cfg; }
    [[nodiscard]] const RtAoConfig& config() const noexcept { return m_cfg; }
    [[nodiscard]] const GpuImage& outputImage() const noexcept { return m_output; }
    [[nodiscard]] bool isReady() const noexcept { return m_pipeline != VK_NULL_HANDLE; }

private:
    static constexpr uint32_t kFrames = kDefaultFramesInFlight;

    const VkRtDispatch* m_dispatch = nullptr;
    RtAoConfig m_cfg{};
    VkDescriptorSetLayout m_dsl = VK_NULL_HANDLE;
    VkDescriptorPool m_pool = VK_NULL_HANDLE;
    std::array<VkDescriptorSet, kFrames> m_sets{};
    VkPipelineLayout m_layout = VK_NULL_HANDLE;
    VkPipeline m_pipeline = VK_NULL_HANDLE;
    std::array<GpuBuffer, kFrames> m_camUbos{};
    GpuImage m_output{}; // RG16F: ao.r, normHitDist.g
};

class DdgiPass {
public:
    DdgiPass() = default;
    ~DdgiPass();

    [[nodiscard]] bool init(const VkRtDispatch* dispatch, const SpirvLoaderFn& loadSpirv, const DdgiConfig& cfg = {});
    void destroy();

    // Scroll probe volume to stay centered around focusWorldPos (player/camera).
    void updateVolumeOrigin(const Vec3& focusWorldPos);

    void record(
        VkCommandBuffer cmd,
        uint32_t frameIndex,
        VkAccelerationStructureKHR tlas,
        VkBuffer instanceMetadataBuffer,
        VkDeviceSize instanceMetadataSize,
        const Vec3& sunDir,
        const Vec3& sunColor,
        float sunIntensity,
        float skyIntensity,
        bool resetHistory = false);

    [[nodiscard]] const DdgiConfig& config() const noexcept { return m_cfg; }
    [[nodiscard]] const GpuImage& irradianceAtlas() const noexcept { return m_irradianceAtlas; }
    [[nodiscard]] const GpuImage& visibilityAtlas() const noexcept { return m_visibilityAtlas; }
    [[nodiscard]] const GpuBuffer& gridUniformBuffer() const noexcept { return m_gridUbos[m_lastFrameSlot]; }
    [[nodiscard]] bool isReady() const noexcept {
        return m_tracePipeline != VK_NULL_HANDLE && m_updatePipeline != VK_NULL_HANDLE;
    }

private:
    static constexpr uint32_t kFrames = kDefaultFramesInFlight;

    const VkRtDispatch* m_dispatch = nullptr;
    DdgiConfig m_cfg{};
    DdgiGridUniforms m_grid{};
    VkSampler m_linearSampler = VK_NULL_HANDLE;

    // Trace pipeline
    VkDescriptorSetLayout m_traceDsl = VK_NULL_HANDLE;
    VkDescriptorPool m_pool = VK_NULL_HANDLE;
    std::array<VkDescriptorSet, kFrames> m_traceSets{};
    VkPipelineLayout m_traceLayout = VK_NULL_HANDLE;
    VkPipeline m_tracePipeline = VK_NULL_HANDLE;

    // Update pipeline (shared for irradiance 8x8 and visibility 16x16 passes)
    VkDescriptorSetLayout m_updateDsl = VK_NULL_HANDLE;
    std::array<VkDescriptorSet, kFrames> m_updateSets{};
    VkPipelineLayout m_updateLayout = VK_NULL_HANDLE;
    VkPipeline m_updatePipeline = VK_NULL_HANDLE;

    std::array<GpuBuffer, kFrames> m_gridUbos{};
    uint32_t m_lastFrameSlot = 0;
    GpuImage m_rayData{};          // RGBA16F: width=raysPerProbe, height=totalProbes
    GpuImage m_irradianceAtlas{};  // RGBA16F: 10x10 tile per probe (8x8 + 1px border)
    GpuImage m_visibilityAtlas{};  // RG16F:   18x18 tile per probe (16x16 + 1px border)
    bool m_firstFrame = true;
    int32_t m_gridCellOrigin[3] = {0, 0, 0};

    [[nodiscard]] static Mat4 buildRandomRotation(uint32_t frameIndex) noexcept;
};

// ----------------------------------------------------------------------
// Convenience container aggregating all 4 hardware RT passes
// ----------------------------------------------------------------------

class VkRtPassSuite {
public:
    RtShadowsPass shadows;
    RtReflectionsPass reflections;
    RtAoPass rtao;
    DdgiPass ddgi;

    [[nodiscard]] bool initAll(
        const VkRtDispatch* dispatch,
        const SpirvLoaderFn& loadSpirv,
        const RtShadowsConfig& shadowCfg = {},
        const RtReflectionsConfig& reflCfg = {},
        const RtAoConfig& rtaoCfg = {},
        const DdgiConfig& ddgiCfg = {});
    [[nodiscard]] bool resize(uint32_t width, uint32_t height);
    void destroy();
};

} // namespace swg::nextgen::gl08::rt

#endif // SWG_NEXTGEN_GL08_VK_RT_PASSES_HPP

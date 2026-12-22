// ======================================================================
//
// vk_atmosphere_ocean_compute.hpp
//
// Vulkan 1.3 compute modules for:
//   1. 3D Froxel Volumetric Fog (inject + temporal reprojection + accumulate)
//   2. Temporal Raymarched Worley/Perlin Volumetric Clouds + Cloud-Shadow Bake
//   3. Phillips-Spectrum FFT Ocean (CPU H0 spectrum + GPU butterfly FFT +
//      displacement / normal / Jacobian foam resolve)
//
// ======================================================================

#ifndef INCLUDED_GL08_VK_ATMOSPHERE_OCEAN_COMPUTE_HPP
#define INCLUDED_GL08_VK_ATMOSPHERE_OCEAN_COMPUTE_HPP

#include "vk_features_common.hpp"

namespace swg::nextgen::gl08::features
{

// ----------------------------------------------------------------------
// 1. Froxel Volumetric Fog
// ----------------------------------------------------------------------

inline constexpr uint32_t kDefaultFroxelWidth = 160u;
inline constexpr uint32_t kDefaultFroxelHeight = 90u;
inline constexpr uint32_t kDefaultFroxelDepth = 64u;

struct FroxelFogConfig
{
    uint32_t width = kDefaultFroxelWidth;
    uint32_t height = kDefaultFroxelHeight;
    uint32_t depth = kDefaultFroxelDepth;
    float nearPlane = 0.25f;
    float maxDistance = 256.0f;
    float globalDensity = 0.012f;
    float heightFalloff = 0.045f;
    float baseHeight = 0.0f;
    float anisotropyG = 0.62f;       // Henyey-Greenstein phase g
    float temporalBlend = 0.90f;     // History weight [0..0.98]
    bool reverseZ = true;
};

struct alignas(16) FroxelFogParams
{
    Mat4 invViewProj = Mat4::identity();
    Mat4 prevViewProj = Mat4::identity();
    Vec4 sunDirIntensity{ 0.0f, 0.707f, 0.707f, 3.0f };
    Vec4 sunColor{ 1.0f, 0.96f, 0.88f, 1.0f };
    Vec4 ambientColorDensity{ 0.14f, 0.19f, 0.28f, 0.012f };
    Vec4 heightFogParams{ 0.0f, 0.045f, 0.62f, 0.90f };    // x: baseH, y: falloff, z: HG g, w: temporalBlend
    Vec4 depthParams{ 0.25f, 256.0f, 0.0f, 0.0f };         // x: near, y: far, z: cloudShadowScale, w: time
    UVec4 froxelDims{ kDefaultFroxelWidth, kDefaultFroxelHeight, kDefaultFroxelDepth, 0u };
};

struct FroxelFogPushConstants
{
    uint32_t passMode = 0u;   // 0 = inject + temporal, 1 = front-to-back accumulate
    uint32_t frameIndex = 0u;
    uint32_t resetHistory = 0u;
    uint32_t hasCloudShadow = 0u;
};

static_assert(sizeof(FroxelFogParams) == 224 && alignof(FroxelFogParams) == 16);
static_assert(sizeof(FroxelFogPushConstants) == 16);

// ----------------------------------------------------------------------
// 2. Volumetric Clouds + Cloud-Shadow Bake
// ----------------------------------------------------------------------

inline constexpr uint32_t kDefaultCloudShadowSize = 512u;

struct VolumetricCloudsConfig
{
    uint32_t renderWidth = 960u;     // Typically half-res with temporal upsample
    uint32_t renderHeight = 540u;
    uint32_t shadowMapSize = kDefaultCloudShadowSize;
    float cloudBaseAltitude = 1400.0f;
    float cloudTopAltitude = 4200.0f;
    float coverage = 0.52f;
    float densityScale = 0.045f;
    float windSpeed = 12.0f;
    Vec2 windDirection{ 0.8f, 0.6f };
    float shadowWorldSpan = 8192.0f;
    uint32_t primarySteps = 48u;
    uint32_t lightSteps = 6u;
};

struct alignas(16) VolumetricCloudParams
{
    Mat4 invViewProj = Mat4::identity();
    Mat4 prevViewProj = Mat4::identity();
    Vec4 cameraPosTime{ 0.0f, 20.0f, 0.0f, 0.0f };
    Vec4 sunDirIntensity{ 0.0f, 0.707f, 0.707f, 4.0f };
    Vec4 sunColor{ 1.0f, 0.96f, 0.90f, 1.0f };
    Vec4 altitudeCoverage{ 1400.0f, 4200.0f, 0.52f, 0.045f }; // base, top, coverage, density
    Vec4 windAndShadow{ 0.8f, 0.6f, 12.0f, 8192.0f };         // dir.xy, speed, shadowWorldSpan
    UVec4 resolutionSteps{ 960u, 540u, 48u, 6u };             // renderW, renderH, raySteps, lightSteps
};

struct VolumetricCloudPushConstants
{
    uint32_t passMode = 0u;    // 0 = temporal cloud raymarch, 1 = 2D cloud-shadow bake
    uint32_t frameIndex = 0u;
    uint32_t resetHistory = 0u;
    uint32_t shadowSize = kDefaultCloudShadowSize;
};

static_assert(sizeof(VolumetricCloudParams) == 224 && alignof(VolumetricCloudParams) == 16);
static_assert(sizeof(VolumetricCloudPushConstants) == 16);

// ----------------------------------------------------------------------
// 3. Phillips-Spectrum FFT Ocean
// ----------------------------------------------------------------------

inline constexpr uint32_t kOceanFftResolution = 256u;

struct FftOceanConfig
{
    uint32_t resolution = kOceanFftResolution; // Power of 2, shader specialized for 256
    float patchSizeMeters = 256.0f;
    float windSpeed = 14.0f;
    Vec2 windDirection{ 0.866f, 0.5f };
    float phillipsAmplitude = 0.00055f;
    float smallWaveDamping = 0.001f;
    float choppiness = 1.35f;
    float foamThreshold = 0.25f;
    float gravity = 9.81f;
    uint32_t rngSeed = 0x57474F43u; // "WGOC"
};

// Packed initial spectrum sample: xy = H0(k), zw = conj(H0(-k)).
struct alignas(16) OceanSpectrumSample
{
    float h0Real = 0.0f;
    float h0Imag = 0.0f;
    float h0ConjNegReal = 0.0f;
    float h0ConjNegImag = 0.0f;
};

struct FftOceanPushConstants
{
    uint32_t passMode = 0u;       // 0 = evolve spectrum, 1 = butterfly FFT, 2 = resolve disp/normal/jacobian
    uint32_t fftAxis = 0u;        // 0 = horizontal, 1 = vertical
    uint32_t resolution = kOceanFftResolution;
    float timeSeconds = 0.0f;
    float patchSize = 256.0f;
    float choppiness = 1.35f;
    float foamThreshold = 0.25f;
    float gravity = 9.81f;
};

static_assert(sizeof(OceanSpectrumSample) == 16 && alignof(OceanSpectrumSample) == 16);
static_assert(sizeof(FftOceanPushConstants) == 32);

// Pure C++20 Phillips spectrum generator for CPU initialization / tests.
[[nodiscard]] float evaluatePhillipsSpectrum(
    float kx,
    float ky,
    const FftOceanConfig & config) noexcept;

[[nodiscard]] std::vector<OceanSpectrumSample> generatePhillipsInitialSpectrum(
    const FftOceanConfig & config);

// ----------------------------------------------------------------------
// AtmosphereOceanComputeSystem
// ----------------------------------------------------------------------

class AtmosphereOceanComputeSystem
{
public:
    AtmosphereOceanComputeSystem() = default;
    ~AtmosphereOceanComputeSystem();

    AtmosphereOceanComputeSystem(const AtmosphereOceanComputeSystem &) = delete;
    AtmosphereOceanComputeSystem & operator=(const AtmosphereOceanComputeSystem &) = delete;

    [[nodiscard]] FeatureResult configureFog(const FroxelFogConfig & config) noexcept;
    [[nodiscard]] FeatureResult configureClouds(const VolumetricCloudsConfig & config) noexcept;
    [[nodiscard]] FeatureResult configureOcean(const FftOceanConfig & config) noexcept;

    [[nodiscard]] const FroxelFogConfig & fogConfig() const noexcept { return fogConfig_; }
    [[nodiscard]] const VolumetricCloudsConfig & cloudsConfig() const noexcept { return cloudsConfig_; }
    [[nodiscard]] const FftOceanConfig & oceanConfig() const noexcept { return oceanConfig_; }

    [[nodiscard]] UVec4 computeFroxelDispatchGroups() const noexcept;
    [[nodiscard]] UVec4 computeCloudDispatchGroups() const noexcept;
    [[nodiscard]] UVec4 computeCloudShadowDispatchGroups() const noexcept;

#if SWG_GL08_HAS_VULKAN
    [[nodiscard]] FeatureResult createDescriptorLayouts(VkDevice device) noexcept;

    [[nodiscard]] FeatureResult createFogPipeline(
        VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache = VK_NULL_HANDLE) noexcept;
    [[nodiscard]] FeatureResult createCloudPipeline(
        VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache = VK_NULL_HANDLE) noexcept;
    [[nodiscard]] FeatureResult createOceanPipeline(
        VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache = VK_NULL_HANDLE) noexcept;

    // Records inject+temporal pass, barrier2, then front-to-back accumulate pass.
    void recordFroxelFog(
        VkCommandBuffer cmd,
        VkDescriptorSet fogSet,
        VkImage scatterVolume,
        VkImage integratedVolume,
        uint32_t frameIndex,
        bool resetHistory,
        bool hasCloudShadow) const noexcept;

    // Records cloud-shadow bake and/or temporal volumetric cloud raymarch.
    void recordVolumetricClouds(
        VkCommandBuffer cmd,
        VkDescriptorSet cloudSet,
        VkImage cloudOutput,
        VkImage cloudShadowMap,
        uint32_t frameIndex,
        bool resetHistory,
        bool bakeShadow) const noexcept;

    // Records full Phillips FFT ocean update: evolve -> horizontal FFT -> vertical FFT -> resolve.
    void recordOceanFftUpdate(
        VkCommandBuffer cmd,
        VkDescriptorSet oceanSet,
        VkImage displacementImage,
        VkImage normalFoamImage,
        float timeSeconds) const noexcept;

    void destroyVulkan() noexcept;

    [[nodiscard]] VkDescriptorSetLayout fogSetLayout() const noexcept { return fogSetLayout_; }
    [[nodiscard]] VkDescriptorSetLayout cloudSetLayout() const noexcept { return cloudSetLayout_; }
    [[nodiscard]] VkDescriptorSetLayout oceanSetLayout() const noexcept { return oceanSetLayout_; }
#endif

private:
    FroxelFogConfig fogConfig_{};
    VolumetricCloudsConfig cloudsConfig_{};
    FftOceanConfig oceanConfig_{};

#if SWG_GL08_HAS_VULKAN
    VkDevice device_ = VK_NULL_HANDLE;
    VkDescriptorSetLayout fogSetLayout_ = VK_NULL_HANDLE;
    VkPipelineLayout fogPipelineLayout_ = VK_NULL_HANDLE;
    VkPipeline fogPipeline_ = VK_NULL_HANDLE;

    VkDescriptorSetLayout cloudSetLayout_ = VK_NULL_HANDLE;
    VkPipelineLayout cloudPipelineLayout_ = VK_NULL_HANDLE;
    VkPipeline cloudPipeline_ = VK_NULL_HANDLE;

    VkDescriptorSetLayout oceanSetLayout_ = VK_NULL_HANDLE;
    VkPipelineLayout oceanPipelineLayout_ = VK_NULL_HANDLE;
    VkPipeline oceanPipeline_ = VK_NULL_HANDLE;
#endif
};

} // namespace swg::nextgen::gl08::features

#endif // INCLUDED_GL08_VK_ATMOSPHERE_OCEAN_COMPUTE_HPP

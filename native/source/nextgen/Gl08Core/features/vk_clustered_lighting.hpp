// ======================================================================
//
// vk_clustered_lighting.hpp
//
// Vulkan 1.3 3D frustum clustered light culling for up to 1,024 lights
// (point, spot, and LTC rect/area lights) plus ReSTIR DI reservoir
// descriptor layout and CPU/GPU packing utilities.
//
// Shader binding map (Descriptor Set 0 — clustered_cull.comp):
//   binding 0 : UniformBuffer  ClusterCullParams
//   binding 1 : StorageBuffer  GpuLight[kMaxLights]          (readonly)
//   binding 2 : StorageBuffer  ClusterAabb[totalClusters]    (read/write)
//   binding 3 : StorageBuffer  ClusterLightHeader[clusters]  (writeonly)
//   binding 4 : StorageBuffer  uint32_t lightIndices[]       (writeonly)
//   binding 5 : StorageBuffer  uint32_t globalIndexCounter   (read/write)
//
// ReSTIR DI descriptor set layout (Descriptor Set 1 — shading/resampling):
//   binding 0 : StorageBuffer  ReservoirDI[]  (temporal prev, readonly)
//   binding 1 : StorageBuffer  ReservoirDI[]  (current/output, read/write)
//   binding 2 : CombinedImageSampler ltcMat   (LTC inverse transform LUT)
//   binding 3 : CombinedImageSampler ltcAmp   (LTC amplitude/fresnel LUT)
//   binding 4 : StorageBuffer  GpuLight[kMaxLights]          (readonly)
//   binding 5 : StorageBuffer  ClusterLightHeader[clusters]  (readonly)
//   binding 6 : StorageBuffer  uint32_t lightIndices[]       (readonly)
//
// ======================================================================

#ifndef INCLUDED_GL08_VK_CLUSTERED_LIGHTING_HPP
#define INCLUDED_GL08_VK_CLUSTERED_LIGHTING_HPP

#include "vk_features_common.hpp"

namespace swg::nextgen::gl08::features
{

inline constexpr uint32_t kClusterMaxLights = 1024u;
inline constexpr uint32_t kDefaultClusterCountX = 16u;
inline constexpr uint32_t kDefaultClusterCountY = 9u;
inline constexpr uint32_t kDefaultClusterCountZ = 24u;
inline constexpr uint32_t kDefaultMaxLightsPerCluster = 128u;
inline constexpr uint32_t kInvalidLightIndex = 0xFFFFFFFFu;

enum class LightType : uint32_t
{
    Point = 0u,
    Spot = 1u,
    RectAreaLtc = 2u
};

enum LightFlags : uint32_t
{
    kLightFlagNone = 0u,
    kLightFlagCastShadow = 1u << 0u,
    kLightFlagTwoSidedArea = 1u << 1u,
    kLightFlagVolumetric = 1u << 2u,
    kLightFlagRestirCandidate = 1u << 3u
};

// 96-byte std430 GPU light record supporting Point, Spot, and LTC Rect lights.
struct alignas(16) GpuLight
{
    Vec4 positionRadius{};     // xyz: world pos, w: influence radius
    Vec4 colorIntensity{};     // rgb: linear color, w: luminous intensity
    Vec4 directionCosOuter{};  // xyz: spot dir / rect normal, w: cos(outer) or rect halfWidth
    Vec4 tangentCosInner{};    // xyz: rect tangent U, w: cos(inner) or rect halfHeight
    Vec4 bitangentShadow{};    // xyz: rect bitangent V, w: shadow slot index (<0 = none)
    UVec4 typeAndFlags{};      // x: LightType, y: LightFlags, z: cookie/ies idx, w: reserved
};

// 32-byte view-space cluster AABB.
struct alignas(16) ClusterAabb
{
    Vec4 minBounds{};
    Vec4 maxBounds{};
};

// 8-byte per-cluster slice into the flattened light index buffer.
struct ClusterLightHeader
{
    uint32_t offset = 0u;
    uint32_t count = 0u;
};

// 48-byte ReSTIR DI reservoir per screen pixel.
struct alignas(16) ReservoirDI
{
    uint32_t lightIndex = kInvalidLightIndex;
    uint32_t sampleCount = 0u;    // M
    float weightSum = 0.0f;       // w_sum
    float targetPdf = 0.0f;       // p_hat(y)
    float finalWeight = 0.0f;     // W = w_sum / max(M * p_hat(y), eps)
    uint32_t ageAndFlags = 0u;    // [0..15]: temporal age, [16..31]: flags
    uint32_t rngState = 0u;       // PCG state
    uint32_t reserved = 0u;
    Vec4 hitPosDepth{};           // xyz: world hit pos, w: linear view depth
};

// 176-byte std140 UBO for clustered_cull.comp.
struct alignas(16) ClusterCullParams
{
    Mat4 viewMatrix = Mat4::identity();
    Mat4 invProjMatrix = Mat4::identity();
    UVec4 clusterDims{ kDefaultClusterCountX, kDefaultClusterCountY, kDefaultClusterCountZ, 0u };
    Vec4 screenAndDepth{ 1920.0f, 1080.0f, 0.1f, 4096.0f };
    UVec4 flags{ kDefaultMaxLightsPerCluster, 1u, 0u, 0u }; // x: maxPerCluster, y: reverseZ, z: mode (0=cull,1=buildAabb), w: frameSeed
};

// Small push-constant block (16 bytes) for per-dispatch specialization.
struct ClusterCullPushConstants
{
    uint32_t mode = 0u;           // 0 = build AABBs + cull, 1 = build AABBs only, 2 = cull only
    uint32_t lightOffset = 0u;
    uint32_t lightCount = 0u;
    uint32_t resetCounter = 1u;
};

// Configuration for the clustered lighting grid & ReSTIR DI buffers.
struct ClusteredLightingConfig
{
    uint32_t clusterX = kDefaultClusterCountX;
    uint32_t clusterY = kDefaultClusterCountY;
    uint32_t clusterZ = kDefaultClusterCountZ;
    uint32_t maxLights = kClusterMaxLights;
    uint32_t maxLightsPerCluster = kDefaultMaxLightsPerCluster;
    uint32_t renderWidth = 1920u;
    uint32_t renderHeight = 1080u;
    float nearPlane = 0.1f;
    float farPlane = 4096.0f;
    bool reverseZ = true;
    bool enableRestirDI = true;
    uint32_t restirTemporalCap = 20u;
    uint32_t restirSpatialSamples = 5u;
};

// Buffer sizing report (bytes) for engine allocator integration.
struct ClusteredBufferSizes
{
    size_t lightBufferBytes = 0u;
    size_t clusterAabbBytes = 0u;
    size_t clusterHeaderBytes = 0u;
    size_t lightIndexBytes = 0u;
    size_t counterBytes = 0u;
    size_t restirReservoirBytes = 0u; // Per ping-pong buffer
    uint32_t totalClusters = 0u;
    uint32_t totalLightIndexSlots = 0u;
};

static_assert(sizeof(GpuLight) == 96 && alignof(GpuLight) == 16);
static_assert(sizeof(ClusterAabb) == 32 && alignof(ClusterAabb) == 16);
static_assert(sizeof(ClusterLightHeader) == 8);
static_assert(sizeof(ReservoirDI) == 48 && alignof(ReservoirDI) == 16);
static_assert(sizeof(ClusterCullParams) == 176 && alignof(ClusterCullParams) == 16);
static_assert(sizeof(ClusterCullPushConstants) == 16);

// ----------------------------------------------------------------------
// Helper builders (pure C++20, usable on both CPU tests and GPU upload)
// ----------------------------------------------------------------------

[[nodiscard]] GpuLight makePointLight(
    const Vec3 & position,
    float radius,
    const Vec3 & color,
    float intensity,
    uint32_t flags = kLightFlagRestirCandidate,
    int32_t shadowSlot = -1) noexcept;

[[nodiscard]] GpuLight makeSpotLight(
    const Vec3 & position,
    const Vec3 & direction,
    float range,
    float innerAngleRad,
    float outerAngleRad,
    const Vec3 & color,
    float intensity,
    uint32_t flags = kLightFlagRestirCandidate,
    int32_t shadowSlot = -1) noexcept;

[[nodiscard]] GpuLight makeRectAreaLightLtc(
    const Vec3 & position,
    const Vec3 & normal,
    const Vec3 & tangent,
    float halfWidth,
    float halfHeight,
    const Vec3 & color,
    float intensity,
    bool twoSided = false,
    uint32_t flags = kLightFlagRestirCandidate) noexcept;

// Conservative bounding sphere radius for a rect area light given intensity cutoff.
[[nodiscard]] float computeRectLightInfluenceRadius(
    float halfWidth,
    float halfHeight,
    float intensity,
    float minIrradianceThreshold = 0.01f) noexcept;

// Exponential Z-slice index [0, clusterZ - 1] matching clustered_cull.comp.
[[nodiscard]] uint32_t computeClusterSliceZ(
    float linearViewDepth,
    float nearPlane,
    float farPlane,
    uint32_t clusterZ) noexcept;

// ----------------------------------------------------------------------
// ClusteredLightingSystem
// ----------------------------------------------------------------------

class ClusteredLightingSystem
{
public:
    ClusteredLightingSystem() = default;
    ~ClusteredLightingSystem();

    ClusteredLightingSystem(const ClusteredLightingSystem &) = delete;
    ClusteredLightingSystem & operator=(const ClusteredLightingSystem &) = delete;

    [[nodiscard]] FeatureResult configure(const ClusteredLightingConfig & config) noexcept;
    [[nodiscard]] const ClusteredLightingConfig & config() const noexcept { return config_; }
    [[nodiscard]] ClusteredBufferSizes computeBufferSizes() const noexcept;

    // CPU-side light staging (clamped to kClusterMaxLights / config.maxLights).
    void clearLights() noexcept;
    [[nodiscard]] FeatureResult addLight(const GpuLight & light) noexcept;
    [[nodiscard]] const std::vector<GpuLight> & stagedLights() const noexcept { return stagedLights_; }
    [[nodiscard]] uint32_t activeLightCount() const noexcept { return static_cast<uint32_t>(stagedLights_.size()); }

    // Build UBO matching the current camera/config.
    [[nodiscard]] ClusterCullParams buildCullParams(
        const Mat4 & viewMatrix,
        const Mat4 & invProjMatrix,
        uint32_t frameIndex) const noexcept;

    // Compute dispatch group counts for local_size (4, 4, 4).
    [[nodiscard]] UVec4 computeCullDispatchGroups() const noexcept;

#if SWG_GL08_HAS_VULKAN
    // Create Descriptor Set 0 (cull compute) and Descriptor Set 1 (ReSTIR DI + shading).
    [[nodiscard]] FeatureResult createDescriptorLayouts(VkDevice device) noexcept;

    // Build clustered_cull.comp compute pipeline from compiled SPIR-V words.
    [[nodiscard]] FeatureResult createCullPipeline(
        VkDevice device,
        const uint32_t * spirvWords,
        size_t spirvWordCount,
        VkPipelineCache pipelineCache = VK_NULL_HANDLE) noexcept;

    // Record clustered light culling pass (with Vulkan 1.3 pipeline barrier2).
    void recordClusterCull(
        VkCommandBuffer cmd,
        VkDescriptorSet cullDescriptorSet,
        VkBuffer clusterHeaderBuffer,
        VkBuffer lightIndexBuffer,
        VkBuffer counterBuffer,
        const ClusterCullPushConstants & push) const noexcept;

    void destroyVulkan() noexcept;

    [[nodiscard]] VkDescriptorSetLayout cullSetLayout() const noexcept { return cullSetLayout_; }
    [[nodiscard]] VkDescriptorSetLayout restirSetLayout() const noexcept { return restirSetLayout_; }
    [[nodiscard]] VkPipelineLayout cullPipelineLayout() const noexcept { return cullPipelineLayout_; }
    [[nodiscard]] VkPipeline cullPipeline() const noexcept { return cullPipeline_; }
#endif

private:
    ClusteredLightingConfig config_{};
    std::vector<GpuLight> stagedLights_{};
    bool configured_ = false;

#if SWG_GL08_HAS_VULKAN
    VkDevice device_ = VK_NULL_HANDLE;
    VkDescriptorSetLayout cullSetLayout_ = VK_NULL_HANDLE;
    VkDescriptorSetLayout restirSetLayout_ = VK_NULL_HANDLE;
    VkPipelineLayout cullPipelineLayout_ = VK_NULL_HANDLE;
    VkPipeline cullPipeline_ = VK_NULL_HANDLE;
#endif
};

} // namespace swg::nextgen::gl08::features

#endif // INCLUDED_GL08_VK_CLUSTERED_LIGHTING_HPP

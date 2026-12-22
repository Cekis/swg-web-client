// ======================================================================
//
// vk_gpu_cull_particles.hpp
//
// Vulkan 1.3 GPU-driven rendering & compute FX modules:
//   1. Hi-Z Depth Pyramid builder (reverse-Z min / standard-Z max)
//   2. Meshlet / Cluster Frustum + Backface Cone + Hi-Z Indirect Culling
//      emitting VkDrawIndexedIndirectCommand[] + atomic drawCount for
//      vkCmdDrawIndexedIndirectCount
//   3. 100k+ GPU Compute Particle Simulator (dead/alive free-lists,
//      emitter cone burst/rate, curl-like turbulence, depth collision,
//      indirect billboard draw args)
//
// ======================================================================

#ifndef INCLUDED_GL08_VK_GPU_CULL_PARTICLES_HPP
#define INCLUDED_GL08_VK_GPU_CULL_PARTICLES_HPP

#include "vk_features_common.hpp"

namespace swg::nextgen::gl08::features
{

// ----------------------------------------------------------------------
// 1. Hi-Z Depth Pyramid
// ----------------------------------------------------------------------

struct HiZPushConstants
{
    uint32_t passMode = 0u;     // 0 = depth -> mip0, 1 = srcMip -> dstMip
    uint32_t srcWidth = 0u;
    uint32_t srcHeight = 0u;
    uint32_t dstWidth = 0u;
    uint32_t dstHeight = 0u;
    uint32_t reverseZ = 1u;     // 1 = min reduction (reverse-Z), 0 = max reduction
    uint32_t pad0 = 0u;
    uint32_t pad1 = 0u;
};

struct HiZMipInfo
{
    uint32_t width = 1u;
    uint32_t height = 1u;
};

static_assert(sizeof(HiZPushConstants) == 32);

[[nodiscard]] std::vector<HiZMipInfo> computeHiZMipChain(uint32_t baseWidth, uint32_t baseHeight);

// ----------------------------------------------------------------------
// 2. Meshlet / Cluster Indirect Culling
// ----------------------------------------------------------------------

// 64-byte std430 meshlet/cluster descriptor for cull_indirect.comp.
struct alignas(16) MeshletCullBounds
{
    Vec4 boundingSphere{};    // xyz: world center, w: radius
    Vec4 coneAxisCutoff{};    // xyz: unit cone axis, w: sin/cos backface cutoff (<= -1 disables cone cull)
    Vec4 aabbMin{};           // xyz: world AABB min, w: lodError
    Vec4 aabbMax{};           // xyz: world AABB max, w: pad
    UVec4 drawCmd{};          // x: indexCount, y: firstIndex, z: vertexOffset (int32 cast), w: firstInstance/materialId
};

// Matches VkDrawIndexedIndirectCommand (20 bytes).
struct DrawIndexedIndirectCmd
{
    uint32_t indexCount = 0u;
    uint32_t instanceCount = 0u;
    uint32_t firstIndex = 0u;
    int32_t vertexOffset = 0;
    uint32_t firstInstance = 0u;
};

// 256-byte std140 UBO for cull_indirect.comp.
struct alignas(16) CullUniforms
{
    Mat4 viewProj = Mat4::identity();
    Vec4 frustumPlanes[6]{};  // Normalized inward-facing Gribb-Hartmann planes
    Vec4 cameraPosNear{};     // xyz: world camera pos, w: nearPlane
    Vec4 hiZDimensions{};     // x: hiZWidth, y: hiZHeight, z: hiZMipCount, w: screenMaxError
    UVec4 countsAndFlags{};   // x: meshletCount, y: maxDrawCommands, z: flags, w: reverseZ
};

enum CullFlags : uint32_t
{
    kCullFlagFrustum = 1u << 0u,
    kCullFlagBackfaceCone = 1u << 1u,
    kCullFlagHiZOcclusion = 1u << 2u,
    kCullFlagAll = kCullFlagFrustum | kCullFlagBackfaceCone | kCullFlagHiZOcclusion
};

static_assert(sizeof(MeshletCullBounds) == 80 && alignof(MeshletCullBounds) == 16);
static_assert(sizeof(DrawIndexedIndirectCmd) == 20);
static_assert(sizeof(CullUniforms) == 208 && alignof(CullUniforms) == 16);

// ----------------------------------------------------------------------
// 3. 100k+ GPU Compute Particle Simulator
// ----------------------------------------------------------------------

inline constexpr uint32_t kDefaultMaxParticles = 131072u; // 128k
inline constexpr uint32_t kMaxSupportedParticles = 1048576u; // 1M

// 64-byte std430 GPU particle record.
struct alignas(16) GpuParticle
{
    Vec4 posAge{};       // xyz: world pos, w: age seconds
    Vec4 velLifetime{};  // xyz: velocity, w: max lifetime seconds
    Vec4 color{};        // rgba: current linear color
    Vec4 sizeFlags{};    // x: size, y: rotationRad, z: angularVel, w: flags/alive
};

// 16-byte atomic counters buffer.
struct ParticleCounters
{
    uint32_t aliveCount = 0u;
    uint32_t aliveNextCount = 0u;
    uint32_t deadCount = kDefaultMaxParticles;
    uint32_t emitCount = 0u;
};

// Matches VkDrawIndirectCommand (16 bytes) for billboard instanced draw.
struct DrawIndirectCmd
{
    uint32_t vertexCount = 6u;
    uint32_t instanceCount = 0u;
    uint32_t firstVertex = 0u;
    uint32_t firstInstance = 0u;
};

// 144-byte std140 UBO for gpu_particles.comp.
struct alignas(16) ParticleSimParams
{
    Mat4 viewProj = Mat4::identity();
    Vec4 emitterPosRadius{ 0.0f, 1.0f, 0.0f, 0.5f };
    Vec4 emitterDirSpread{ 0.0f, 1.0f, 0.0f, 0.45f }; // xyz: dir, w: cone angle rad
    Vec4 speedLifetime{ 2.0f, 6.0f, 1.5f, 4.0f };     // minSpeed, maxSpeed, minLife, maxLife
    Vec4 gravityDrag{ 0.0f, -9.81f, 0.0f, 0.15f };    // xyz: gravity, w: linear drag
    Vec4 windTurbulence{ 1.0f, 0.0f, 0.5f, 1.25f };   // xyz: wind, w: turbulence strength
    Vec4 startColor{ 1.0f, 0.72f, 0.28f, 1.0f };
    Vec4 endColor{ 0.45f, 0.12f, 0.04f, 0.0f };
    Vec4 simTiming{ 1.0f / 60.0f, 0.0f, 0.25f, 0.35f }; // dt, timeSec, startSize, endSize
    Vec4 depthParams{ 0.1f, 4096.0f, 0.45f, 0.0f };     // near, far, bounce, softThickness
    UVec4 capacityFlags{ kDefaultMaxParticles, 0u, 1u, 0u }; // maxParticles, emitBudget, reverseZ, enableDepthCollision
};

struct ParticlePushConstants
{
    uint32_t passMode = 0u;      // 0 = emit, 1 = simulate + compact, 2 = finalize indirect args
    uint32_t emitCount = 0u;
    uint32_t maxParticles = kDefaultMaxParticles;
    uint32_t frameSeed = 0u;
};

static_assert(sizeof(GpuParticle) == 64 && alignof(GpuParticle) == 16);
static_assert(sizeof(ParticleCounters) == 16);
static_assert(sizeof(DrawIndirectCmd) == 16);
static_assert(sizeof(ParticleSimParams) == 224 && alignof(ParticleSimParams) == 16);
static_assert(sizeof(ParticlePushConstants) == 16);

// ----------------------------------------------------------------------
// GpuCullAndParticlesSystem
// ----------------------------------------------------------------------

class GpuCullAndParticlesSystem
{
public:
    GpuCullAndParticlesSystem() = default;
    ~GpuCullAndParticlesSystem();

    GpuCullAndParticlesSystem(const GpuCullAndParticlesSystem &) = delete;
    GpuCullAndParticlesSystem & operator=(const GpuCullAndParticlesSystem &) = delete;

    [[nodiscard]] FeatureResult configureParticles(uint32_t maxParticles) noexcept;
    [[nodiscard]] uint32_t maxParticles() const noexcept { return maxParticles_; }
    [[nodiscard]] size_t computeParticleBufferBytes() const noexcept;

    [[nodiscard]] CullUniforms buildCullUniforms(
        const Mat4 & viewProj,
        const Vec3 & cameraPos,
        float nearPlane,
        uint32_t hiZWidth,
        uint32_t hiZHeight,
        uint32_t hiZMipCount,
        uint32_t meshletCount,
        uint32_t maxDrawCommands,
        uint32_t cullFlags = kCullFlagAll,
        bool reverseZ = true) const noexcept;

#if SWG_GL08_HAS_VULKAN
    [[nodiscard]] FeatureResult createDescriptorLayouts(VkDevice device) noexcept;

    [[nodiscard]] FeatureResult createHiZPipeline(
        VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache = VK_NULL_HANDLE) noexcept;
    [[nodiscard]] FeatureResult createCullPipeline(
        VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache = VK_NULL_HANDLE) noexcept;
    [[nodiscard]] FeatureResult createParticlePipeline(
        VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache = VK_NULL_HANDLE) noexcept;

    // Record a single Hi-Z pyramid reduction step (passMode=0 for mip0, 1 for dstMip).
    void recordHiZStep(
        VkCommandBuffer cmd,
        VkDescriptorSet hizSet,
        VkImage hizImage,
        uint32_t dstMip,
        const HiZPushConstants & pc) const noexcept;

    // Record meshlet/cluster GPU culling + barriers ready for vkCmdDrawIndexedIndirectCount.
    void recordMeshletCull(
        VkCommandBuffer cmd,
        VkDescriptorSet cullSet,
        VkBuffer indirectCmdBuffer,
        VkBuffer drawCountBuffer,
        uint32_t meshletCount,
        bool resetDrawCount = true) const noexcept;

    // Record GPU particle emit -> simulate/compact -> finalize indirect draw args.
    void recordParticleStep(
        VkCommandBuffer cmd,
        VkDescriptorSet particleSet,
        VkBuffer countersBuffer,
        VkBuffer indirectDrawBuffer,
        uint32_t emitCount,
        uint32_t frameSeed) const noexcept;

    void destroyVulkan() noexcept;

    [[nodiscard]] VkDescriptorSetLayout hiZSetLayout() const noexcept { return hizSetLayout_; }
    [[nodiscard]] VkDescriptorSetLayout cullSetLayout() const noexcept { return cullSetLayout_; }
    [[nodiscard]] VkDescriptorSetLayout particleSetLayout() const noexcept { return particleSetLayout_; }
#endif

private:
    uint32_t maxParticles_ = kDefaultMaxParticles;

#if SWG_GL08_HAS_VULKAN
    VkDevice device_ = VK_NULL_HANDLE;
    VkDescriptorSetLayout hizSetLayout_ = VK_NULL_HANDLE;
    VkPipelineLayout hizPipelineLayout_ = VK_NULL_HANDLE;
    VkPipeline hizPipeline_ = VK_NULL_HANDLE;

    VkDescriptorSetLayout cullSetLayout_ = VK_NULL_HANDLE;
    VkPipelineLayout cullPipelineLayout_ = VK_NULL_HANDLE;
    VkPipeline cullPipeline_ = VK_NULL_HANDLE;

    VkDescriptorSetLayout particleSetLayout_ = VK_NULL_HANDLE;
    VkPipelineLayout particlePipelineLayout_ = VK_NULL_HANDLE;
    VkPipeline particlePipeline_ = VK_NULL_HANDLE;
#endif
};

} // namespace swg::nextgen::gl08::features

#endif // INCLUDED_GL08_VK_GPU_CULL_PARTICLES_HPP

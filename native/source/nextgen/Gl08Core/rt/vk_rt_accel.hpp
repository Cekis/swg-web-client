// ======================================================================
//
// vk_rt_accel.hpp
//
// Vulkan 1.3 Acceleration Structure & Opacity Micromap subsystem for
// SWG Next-Gen Gl08Core/rt/:
//   - Persistent Static BLAS Cache keyed by (vbHandle, ibHandle, topology)
//     for float3 pos @ offset 0, uint16 (or uint32) indices, with
//     triangle-strip -> triangle-list conversion and AS compaction.
//   - Fast-build / in-place refit Dynamic BLAS Ring for CPU-skinned SWG
//     meshes (SoftwareBlendSkeletalShaderPrimitive).
//   - VK_EXT_opacity_micromap (OMM) builder for alpha-tested foliage
//     with graceful fallback when OMM is absent (e.g. older winevulkan).
//   - Per-frame TLAS Builder explicitly filtering out ShadowVolume and
//     2D UI / screen-space transformed draws (isTransformed == true),
//     producing VkAccelerationStructureInstanceKHR + GPU metadata SSBO.
//
// ======================================================================

#ifndef SWG_NEXTGEN_GL08_VK_RT_ACCEL_HPP
#define SWG_NEXTGEN_GL08_VK_RT_ACCEL_HPP

#include "vk_rt_dispatch.hpp"

#include <array>
#include <cstdint>
#include <list>
#include <optional>
#include <span>
#include <unordered_map>
#include <vector>

namespace swg::nextgen::gl08::rt {

// ----------------------------------------------------------------------
// Topology & index format descriptors
// ----------------------------------------------------------------------

enum class RtTopology : uint32_t {
    TriangleList  = 0,
    TriangleStrip = 1,
    TriangleFan   = 2,
};

enum class RtIndexFormat : uint32_t {
    None   = 0,
    Uint16 = 1,
    Uint32 = 2,
};

// ----------------------------------------------------------------------
// Opacity Micromap (VK_EXT_opacity_micromap) descriptors
// ----------------------------------------------------------------------

enum class OmmFormat : uint32_t {
    TwoState  = 1, // VK_OPACITY_MICROMAP_FORMAT_2_STATE_EXT (1 bit/micro-tri)
    FourState = 2, // VK_OPACITY_MICROMAP_FORMAT_4_STATE_EXT (2 bits/micro-tri)
};

// Micro-triangle state encodings matching Vulkan spec (2-bit values).
inline constexpr uint8_t kOmmStateTransparent        = 0u;
inline constexpr uint8_t kOmmStateOpaque             = 1u;
inline constexpr uint8_t kOmmStateUnknownTransparent = 2u;
inline constexpr uint8_t kOmmStateUnknownOpaque      = 3u;

struct OmmKey {
    uint64_t textureHandle = 0;
    uint64_t ibHandle = 0;
    uint32_t alphaRefQuantized = 128; // 0..255
    uint32_t subdivisionLevel = 2;    // 0..5 (level 2 = 16 micro-tris)
    OmmFormat format = OmmFormat::TwoState;

    [[nodiscard]] bool operator==(const OmmKey& o) const noexcept {
        return textureHandle == o.textureHandle &&
               ibHandle == o.ibHandle &&
               alphaRefQuantized == o.alphaRefQuantized &&
               subdivisionLevel == o.subdivisionLevel &&
               format == o.format;
    }
};

struct OmmKeyHash {
    [[nodiscard]] size_t operator()(const OmmKey& k) const noexcept {
        uint64_t h = 0xcbf29ce484222325ULL;
        h = hashCombine64(h, k.textureHandle);
        h = hashCombine64(h, k.ibHandle);
        h = hashCombine64(h, static_cast<uint64_t>(k.alphaRefQuantized) | (static_cast<uint64_t>(k.subdivisionLevel) << 16u));
        h = hashCombine64(h, static_cast<uint64_t>(k.format));
        return static_cast<size_t>(h);
    }
};

struct OmmTextureViewCpu {
    const uint8_t* pixels = nullptr; // Tightly packed or rowStrideBytes
    uint32_t width = 0;
    uint32_t height = 0;
    uint32_t rowStrideBytes = 0;
    uint32_t bytesPerPixel = 4;      // 4 = RGBA8 (alpha @ +3), 1 = A8
    uint32_t alphaByteOffset = 3;
    bool wrapU = true;
    bool wrapV = true;
};

struct OmmBuildRequest {
    OmmKey key{};
    OmmTextureViewCpu texture{};
    std::span<const Vec2> uvs{};             // Indexed by triangle vertex index
    std::span<const uint32_t> triIndices{};  // Already converted triangle-list indices (3 * triCount)
    float alphaRef = 0.5f;                   // [0..1]
};

struct OmmEntry {
    OmmKey key{};
    VkMicromapEXT micromap = VK_NULL_HANDLE;
    GpuBuffer micromapBuffer{};
    GpuBuffer indexBuffer{}; // uint32_t per-triangle micromap index
    uint32_t triangleCount = 0;
    uint32_t subdivisionLevel = 0;
    OmmFormat format = OmmFormat::TwoState;
    uint64_t lastUsedFrame = 0;
    VkDeviceSize allocatedBytes = 0;

    [[nodiscard]] bool valid() const noexcept { return micromap != VK_NULL_HANDLE; }
};

class OpacityMicromapBuilder {
public:
    OpacityMicromapBuilder() = default;
    ~OpacityMicromapBuilder();

    OpacityMicromapBuilder(const OpacityMicromapBuilder&) = delete;
    OpacityMicromapBuilder& operator=(const OpacityMicromapBuilder&) = delete;

    [[nodiscard]] bool init(const VkRtDispatch* dispatch, VkDeviceSize scratchBudgetBytes = 8ull * 1024ull * 1024ull);
    void destroy();

    [[nodiscard]] bool isSupported() const noexcept {
        return m_dispatch != nullptr && m_dispatch->caps.isOpacityMicromapReady();
    }

    // Returns cached or newly built OMM handle. If VK_EXT_opacity_micromap is
    // unsupported or input is invalid, returns nullptr so caller falls back
    // to non-opaque ray-query alpha testing.
    [[nodiscard]] const OmmEntry* getOrBuild(
        VkCommandBuffer cmd,
        uint64_t frameIndex,
        const OmmBuildRequest& req);

    [[nodiscard]] const OmmEntry* find(const OmmKey& key) const;
    void evictOlderThan(uint64_t minFrameToKeep);

    // Helper: compute barycentric (u, v) center of micro-triangle index along
    // Vulkan's hierarchical curve ordering at subdivision level L.
    static void microTriangleBarycentric(
        uint32_t microTriIndex,
        uint32_t subdivisionLevel,
        float& outBaryU,
        float& outBaryV) noexcept;

    [[nodiscard]] size_t cachedCount() const noexcept { return m_cache.size(); }
    [[nodiscard]] VkDeviceSize totalBytes() const noexcept { return m_totalBytes; }

private:
    const VkRtDispatch* m_dispatch = nullptr;
    std::unordered_map<OmmKey, OmmEntry, OmmKeyHash> m_cache;
    GpuBuffer m_scratchBuffer{};
    VkDeviceSize m_scratchOffset = 0;
    VkDeviceSize m_totalBytes = 0;
    struct PendingStaging {
        uint64_t frameIndex = 0;
        GpuBuffer buf{};
    };
    struct RetiredMicromap {
        uint64_t retireFrame = 0;
        VkMicromapEXT micromap = VK_NULL_HANDLE;
        GpuBuffer micromapBuffer{};
        GpuBuffer indexBuffer{};
    };
    std::vector<PendingStaging> m_pendingStaging;
    std::vector<RetiredMicromap> m_retired;
    uint64_t m_currentFrame = 0;

    [[nodiscard]] VkDeviceSize allocScratch(VkDeviceSize size, VkDeviceSize alignment);
    void flushRetired(uint64_t frameIndex);
};

// ----------------------------------------------------------------------
// Persistent Static BLAS Cache
// ----------------------------------------------------------------------

struct StaticBlasKey {
    uint64_t vbHandle = 0;
    uint64_t ibHandle = 0;
    RtTopology topology = RtTopology::TriangleList;

    [[nodiscard]] bool operator==(const StaticBlasKey& o) const noexcept {
        return vbHandle == o.vbHandle && ibHandle == o.ibHandle && topology == o.topology;
    }
};

struct StaticBlasKeyHash {
    [[nodiscard]] size_t operator()(const StaticBlasKey& k) const noexcept {
        uint64_t h = 0xcbf29ce484222325ULL;
        h = hashCombine64(h, k.vbHandle);
        h = hashCombine64(h, k.ibHandle);
        h = hashCombine64(h, static_cast<uint64_t>(k.topology));
        return static_cast<size_t>(h);
    }
};

struct StaticBlasBuildDesc {
    StaticBlasKey key{};

    // Source vertex data (float3 position strictly at byte offset 0)
    const uint8_t* vertexData = nullptr;
    uint32_t vertexCount = 0;
    uint32_t vertexStride = 12; // >= 12 bytes (float3 pos @ offset 0)

    // Source index data (typically uint16 SWG index buffers; uint32 also accepted)
    const void* indexData = nullptr;
    uint32_t indexCount = 0;
    RtIndexFormat indexFormat = RtIndexFormat::Uint16;
    bool enablePrimitiveRestart = true; // 0xFFFF for uint16, 0xFFFFFFFF for uint32

    // Material / foliage flags
    bool opaque = true;
    bool alphaTestedFoliage = false;
    bool allowCompaction = true;

    // Optional OMM (if alphaTestedFoliage == true and OMM builder is enabled)
    const OmmEntry* opacityMicromap = nullptr;
};

struct BlasHandle {
    VkAccelerationStructureKHR handle = VK_NULL_HANDLE;
    VkDeviceAddress deviceAddress = 0;
    uint32_t triangleCount = 0;
    bool hasOpacityMicromap = false;
    bool isDynamic = false;

    [[nodiscard]] bool valid() const noexcept {
        return handle != VK_NULL_HANDLE && deviceAddress != 0;
    }
};

struct StaticBlasEntry {
    StaticBlasKey key{};
    BlasHandle blas{};
    GpuBuffer asBuffer{};
    GpuBuffer vertexBuffer{};
    GpuBuffer indexBuffer{};
    VkDeviceSize allocatedBytes = 0;
    uint64_t lastUsedFrame = 0;
    uint32_t vertexCount = 0;
    uint32_t vertexStride = 0;
    uint32_t triangleCount = 0;
    bool compactionRequested = false;
    bool compacted = false;
    uint32_t compactionQuerySlot = UINT32_MAX;
    std::list<StaticBlasKey>::iterator lruIt;
};

// Pure CPU topology conversion helper: converts TriangleStrip or TriangleFan
// (uint16 or uint32) into a clean TriangleList, skipping degenerate triangles
// and honoring primitive restart markers while maintaining consistent winding.
void convertToTriangleList(
    const void* indexData,
    uint32_t indexCount,
    RtIndexFormat indexFormat,
    RtTopology topology,
    bool enablePrimitiveRestart,
    std::vector<uint32_t>& outTriangleList);

class StaticBlasCache {
public:
    StaticBlasCache() = default;
    ~StaticBlasCache();

    StaticBlasCache(const StaticBlasCache&) = delete;
    StaticBlasCache& operator=(const StaticBlasCache&) = delete;

    [[nodiscard]] bool init(
        const VkRtDispatch* dispatch,
        VkDeviceSize vramBudgetBytes = 512ull * 1024ull * 1024ull,
        VkDeviceSize scratchPoolBytes = 32ull * 1024ull * 1024ull,
        uint32_t maxPendingCompactions = 128);
    void destroy();

    // Must be called once at frame start after the prior frame's fence completes.
    // Reclaims staging memory, applies completed AS compactions, and enforces LRU budget.
    void beginFrame(uint64_t frameIndex, VkCommandBuffer cmd);

    // Lookup without building; updates LRU recency.
    [[nodiscard]] BlasHandle find(const StaticBlasKey& key, uint64_t frameIndex);

    // Returns existing cached BLAS or builds a new one synchronously into cmd.
    [[nodiscard]] BlasHandle getOrBuild(VkCommandBuffer cmd, uint64_t frameIndex, const StaticBlasBuildDesc& desc);

    // Explicitly invalidate a mesh entry (e.g. VB/IB destroyed by SWG).
    void invalidate(const StaticBlasKey& key);
    void invalidateByVertexBuffer(uint64_t vbHandle);
    void clear();

    [[nodiscard]] size_t entryCount() const noexcept { return m_entries.size(); }
    [[nodiscard]] VkDeviceSize usedBytes() const noexcept { return m_usedBytes; }
    [[nodiscard]] uint64_t buildCount() const noexcept { return m_totalBuilds; }
    [[nodiscard]] uint64_t cacheHitCount() const noexcept { return m_totalHits; }
    [[nodiscard]] uint64_t compactionCount() const noexcept { return m_totalCompactions; }
    [[nodiscard]] uint64_t compactionBytesSaved() const noexcept { return m_totalBytesSaved; }
    [[nodiscard]] bool isCompactionEnabled() const noexcept { return canCompactBlas(); }

private:
    const VkRtDispatch* m_dispatch = nullptr;
    VkDeviceSize m_vramBudgetBytes = 512ull * 1024ull * 1024ull;
    VkDeviceSize m_usedBytes = 0;

    std::unordered_map<StaticBlasKey, StaticBlasEntry, StaticBlasKeyHash> m_entries;
    std::list<StaticBlasKey> m_lruList;

    // Linear scratch arena reset every beginFrame
    GpuBuffer m_scratchPool{};
    VkDeviceSize m_scratchOffset = 0;

    // Compaction query pool
    VkQueryPool m_compactionQueryPool = VK_NULL_HANDLE;
    uint32_t m_maxPendingCompactions = 128;
    struct PendingCompaction {
        StaticBlasKey key;
        uint32_t querySlot = 0;
        uint64_t submitFrame = 0;
        bool orphaned = false;
    };
    std::vector<PendingCompaction> m_pendingCompactions;
    std::vector<uint32_t> m_freeQuerySlots;

    // Deferred destruction queue (kept alive until kDefaultFramesInFlight pass)
    struct RetiredResource {
        uint64_t retireFrame = 0;
        VkAccelerationStructureKHR as = VK_NULL_HANDLE;
        GpuBuffer buf{};
    };
    std::vector<RetiredResource> m_retired;

    uint64_t m_currentFrame = 0;
    uint64_t m_totalBuilds = 0;
    uint64_t m_totalHits = 0;
    uint64_t m_totalCompactions = 0;
    uint64_t m_totalBytesSaved = 0;

    [[nodiscard]] bool canCompactBlas() const noexcept;
    [[nodiscard]] bool tryCompactEntry(
        VkCommandBuffer cmd,
        uint64_t frameIndex,
        StaticBlasEntry& entry,
        uint64_t compactedSize);
    [[nodiscard]] VkDeviceSize allocScratch(VkDeviceSize size, VkDeviceSize alignment);
    void processCompactions(VkCommandBuffer cmd, uint64_t frameIndex);
    void enforceBudget(uint64_t frameIndex);
    void retireEntryResources(StaticBlasEntry& entry, uint64_t frameIndex);
    void flushRetired(uint64_t frameIndex);
};

// ----------------------------------------------------------------------
// Dynamic BLAS Ring for CPU-skinned SWG meshes
// (SoftwareBlendSkeletalShaderPrimitive)
// ----------------------------------------------------------------------

struct DynamicSkinnedMeshDesc {
    uint64_t primitiveId = 0;               // Stable ID of SoftwareBlendSkeletalShaderPrimitive
    const Vec3* skinnedPositions = nullptr; // float3 positions after CPU blend
    uint32_t vertexCount = 0;
    uint32_t vertexStride = sizeof(Vec3);   // >= 12 bytes (pos @ offset 0)
    const void* indexData = nullptr;
    uint32_t indexCount = 0;
    RtIndexFormat indexFormat = RtIndexFormat::Uint16;
    RtTopology topology = RtTopology::TriangleList;
    bool opaque = true;
};

class DynamicBlasRing {
public:
    DynamicBlasRing() = default;
    ~DynamicBlasRing();

    DynamicBlasRing(const DynamicBlasRing&) = delete;
    DynamicBlasRing& operator=(const DynamicBlasRing&) = delete;

    [[nodiscard]] bool init(
        const VkRtDispatch* dispatch,
        uint32_t framesInFlight = kDefaultFramesInFlight,
        VkDeviceSize scratchPerFrameBytes = 16ull * 1024ull * 1024ull,
        VkDeviceSize uploadPerFrameBytes = 16ull * 1024ull * 1024ull);
    void destroy();

    // Advance ring slot and reset linear scratch/upload cursors for this frame.
    void beginFrame(uint64_t frameIndex);

    // Uploads skinned float3 positions into the current ring slot and emits either
    // a FAST_BUILD (first appearance / topology change) or an in-place REFIT
    // (VK_BUILD_ACCELERATION_STRUCTURE_MODE_UPDATE_KHR) into cmd.
    [[nodiscard]] BlasHandle buildOrRefit(VkCommandBuffer cmd, const DynamicSkinnedMeshDesc& desc);

    // Batch barrier after all dynamic BLAS builds/refits before TLAS build.
    void insertPostBuildBarrier(VkCommandBuffer cmd) const;

    // Garbage-collect dynamic slots unused for more than kMaxStaleFrames.
    void pruneUnused(uint64_t minFrameToKeep);

    [[nodiscard]] uint64_t refitCount() const noexcept { return m_totalRefits; }
    [[nodiscard]] uint64_t rebuildCount() const noexcept { return m_totalRebuilds; }

private:
    struct SlotEntry {
        uint64_t primitiveId = 0;
        RtTopology topology = RtTopology::TriangleList;
        uint32_t vertexCount = 0;
        uint32_t triangleCount = 0;
        bool hasValidBuild = false;
        uint64_t lastUsedFrame = 0;

        VkAccelerationStructureKHR handle = VK_NULL_HANDLE;
        VkDeviceAddress deviceAddress = 0;
        GpuBuffer asBuffer{};
        GpuBuffer indexBuffer{};
        VkDeviceSize vertexCapacity = 0;
        VkDeviceSize indexCapacity = 0;
    };

    struct FrameRing {
        GpuBuffer scratchBuffer{};
        VkDeviceSize scratchOffset = 0;
        GpuBuffer uploadBuffer{}; // Host-visible mapped float3 + index staging
        VkDeviceSize uploadOffset = 0;
        std::unordered_map<uint64_t, SlotEntry> slots;
    };

    const VkRtDispatch* m_dispatch = nullptr;
    std::vector<FrameRing> m_frames;
    uint32_t m_frameCursor = 0;
    uint64_t m_currentFrame = 0;
    uint64_t m_totalRefits = 0;
    uint64_t m_totalRebuilds = 0;

    [[nodiscard]] VkDeviceSize allocScratch(FrameRing& ring, VkDeviceSize size, VkDeviceSize alignment);
    [[nodiscard]] VkDeviceSize allocUpload(FrameRing& ring, VkDeviceSize size, VkDeviceSize alignment, void*& outPtr);
};

// ----------------------------------------------------------------------
// Per-frame TLAS Builder + GPU Instance Metadata SSBO
// ----------------------------------------------------------------------

enum InstanceFlagsBits : uint32_t {
    kInstFlagNone           = 0u,
    kInstFlagAlphaTested    = 1u << 0,
    kInstFlagDynamicSkinned = 1u << 1,
    kInstFlagDoubleSided    = 1u << 2,
    kInstFlagFoliage        = 1u << 3,
    kInstFlagEmissive       = 1u << 4,
    kInstFlagHasOmm         = 1u << 5,
};

struct DrawInstanceDesc {
    BlasHandle blas{};
    Mat4 worldTransform = Mat4::identity();
    Mat4 prevWorldTransform = Mat4::identity();

    // Filtering predicates directly matching SWG draw state
    bool isTransformed = false;  // 2D UI / HUD / screen-space quad -> EXCLUDED
    bool isShadowVolume = false; // SWG ShadowVolume extrusion -> EXCLUDED
    bool isPostProcessQuad = false;
    bool visible = true;

    // Mask & material classification
    bool castShadows = true;
    bool opaque = true;
    bool alphaTested = false;
    bool doubleSided = false;
    bool foliage = false;
    bool emissive = false;
    float alphaRef = 0.5f;
    float roughness = 0.5f;
    float metallic = 0.0f;
    Vec3 baseColorTint{1.0f, 1.0f, 1.0f};
    uint32_t bindlessAlbedoTex = 0;
    uint64_t vbHandle = 0;
    uint64_t ibHandle = 0;
    uint32_t objectId = 0;
};

// GPU layout matching rt_common.glsl `InstanceGpuData` (std430, 160 bytes)
struct alignas(16) InstanceGpuData {
    float worldToObject[12];  // Row-major 3x4 inverse (optional or zero if unused)
    float prevObjectToWorld[12];
    Vec4 baseColorAlphaRef;   // rgb = tint, a = alphaRef
    Vec4 pbrParams;           // x = roughness, y = metallic, z = emissiveFlag, w = unused
    uint32_t flags;           // InstanceFlagsBits
    uint32_t bindlessAlbedoTex;
    uint32_t objectId;
    uint32_t pad0;
};

struct TlasFilterStats {
    uint32_t totalSubmitted = 0;
    uint32_t accepted = 0;
    uint32_t filteredTransformedUi = 0;
    uint32_t filteredShadowVolumes = 0;
    uint32_t filteredPostProcess = 0;
    uint32_t filteredHidden = 0;
    uint32_t filteredInvalidBlas = 0;
    uint32_t filteredDegenerateTransform = 0;
};

class TlasBuilder {
public:
    TlasBuilder() = default;
    ~TlasBuilder();

    TlasBuilder(const TlasBuilder&) = delete;
    TlasBuilder& operator=(const TlasBuilder&) = delete;

    [[nodiscard]] bool init(
        const VkRtDispatch* dispatch,
        uint32_t maxInstances = 16384,
        uint32_t framesInFlight = kDefaultFramesInFlight);
    void destroy();

    // Filters submitted instances (removing ShadowVolume and isTransformed 2D UI),
    // uploads VkAccelerationStructureInstanceKHR + InstanceGpuData SSBO for the
    // active frame slot, and records vkCmdBuildAccelerationStructuresKHR + barrier.
    [[nodiscard]] bool buildFrame(
        VkCommandBuffer cmd,
        uint64_t frameIndex,
        std::span<const DrawInstanceDesc> instances);

    [[nodiscard]] VkAccelerationStructureKHR currentTlas() const noexcept { return m_currentTlas; }
    [[nodiscard]] VkDeviceAddress currentTlasAddress() const noexcept { return m_currentTlasAddress; }
    [[nodiscard]] const GpuBuffer& currentMetadataBuffer() const noexcept {
        return m_frames[m_frameCursor].metadataBuffer;
    }
    [[nodiscard]] const TlasFilterStats& lastStats() const noexcept { return m_lastStats; }
    [[nodiscard]] uint32_t maxInstances() const noexcept { return m_maxInstances; }

private:
    struct FrameSlot {
        VkAccelerationStructureKHR tlas = VK_NULL_HANDLE;
        VkDeviceAddress tlasAddress = 0;
        GpuBuffer tlasBuffer{};
        GpuBuffer scratchBuffer{};
        GpuBuffer instanceBuffer{};
        GpuBuffer metadataBuffer{};
    };

    const VkRtDispatch* m_dispatch = nullptr;
    uint32_t m_maxInstances = 0;
    std::vector<FrameSlot> m_frames;
    uint32_t m_frameCursor = 0;
    VkAccelerationStructureKHR m_currentTlas = VK_NULL_HANDLE;
    VkDeviceAddress m_currentTlasAddress = 0;
    TlasFilterStats m_lastStats{};

    std::vector<VkAccelerationStructureInstanceKHR> m_cpuInstances;
    std::vector<InstanceGpuData> m_cpuMetadata;
};

} // namespace swg::nextgen::gl08::rt

#endif // SWG_NEXTGEN_GL08_VK_RT_ACCEL_HPP

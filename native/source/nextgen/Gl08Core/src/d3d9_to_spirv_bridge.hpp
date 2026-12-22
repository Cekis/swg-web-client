#pragma once

#include "../../Gl08Abi/gl08_c_abi.h"

#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <memory>
#include <mutex>
#include <span>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace swg::nextgen::gl08
{

// ---------------------------------------------------------------------------
// Uber-PBR feature flags (must stay bit-exact with swg_uber_pbr.{vert,frag})
// ---------------------------------------------------------------------------

enum class SwgShaderFeatureFlag : uint32_t
{
    None            = 0u,
    AlphaTest       = (1u << 0), // Discard when albedo.a < alphaCutoff
    NormalMap       = (1u << 1), // Derivative cotangent-frame normal mapping
    SpecularMap     = (1u << 2), // Bindless specular or ORM texture sampling
    HueCustomize    = (1u << 3), // SWG CSHD / palette hue customization tint
    UseFrameBuffer  = (1u << 4), // Read transforms/lights from bindless SSBO (set 0, binding 3)
    EnableAces      = (1u << 5), // ACES filmic tonemapping
    EncodeSrgb      = (1u << 6), // Linear-to-sRGB encode in fragment shader
    SpecularIsOrm   = (1u << 7), // Interpret spec map as glTF ORM (R=AO, G=Roughness, B=Metallic)
    TwoSided        = (1u << 8), // Flip normal for back-facing fragments
};

constexpr uint32_t toFlagBits(SwgShaderFeatureFlag flag) noexcept
{
    return static_cast<uint32_t>(flag);
}

constexpr uint32_t operator|(SwgShaderFeatureFlag a, SwgShaderFeatureFlag b) noexcept
{
    return static_cast<uint32_t>(a) | static_cast<uint32_t>(b);
}

constexpr uint32_t operator|(uint32_t a, SwgShaderFeatureFlag b) noexcept
{
    return a | static_cast<uint32_t>(b);
}

constexpr bool hasFlag(uint32_t mask, SwgShaderFeatureFlag flag) noexcept
{
    return (mask & static_cast<uint32_t>(flag)) != 0u;
}

// ---------------------------------------------------------------------------
// Push-constant & SSBO ABI shared with graphics/shaders/swg_uber_pbr.*
// ---------------------------------------------------------------------------

inline constexpr uint32_t kUberPbrSpecConstFeatureFlags = 0u;
inline constexpr uint32_t kUberPbrInvalidBindlessIndex  = 0xFFFFFFFFu;
inline constexpr std::string_view kUberPbrVertRelativePath = "graphics/swg_uber_pbr_vert.spv";
inline constexpr std::string_view kUberPbrFragRelativePath = "graphics/swg_uber_pbr_frag.spv";
inline constexpr std::string_view kUberPbrEntryPoint = "main";

// Exact 128-byte push-constant layout matching gl08_core_api.cpp default pipeline layout.
struct alignas(16) SwgUberPbrPushConstants
{
    float mvp[16]{};            // offset   0 (64B)
    uint32_t texIndices[4]{     // offset  64 (16B): x=albedo, y=normal, z=spec/ORM, w=sampler
        kUberPbrInvalidBindlessIndex,
        kUberPbrInvalidBindlessIndex,
        kUberPbrInvalidBindlessIndex,
        kUberPbrInvalidBindlessIndex
    };
    float baseColorHue[4]{1.0f, 1.0f, 1.0f, 1.0f};      // offset  80 (16B)
    float pbrAlphaParams[4]{0.0f, 0.65f, 1.0f, 0.5f};   // offset  96 (16B): metallic, roughness, normalScale, alphaCutoff
    uint32_t flagsAndBuffers[4]{                        // offset 112 (16B): flags, frameSsboIdx, instanceIdx, reserved
        toFlagBits(SwgShaderFeatureFlag::EnableAces),
        kUberPbrInvalidBindlessIndex,
        0u,
        0u
    };
};
static_assert(sizeof(SwgUberPbrPushConstants) == 128u, "SwgUberPbrPushConstants must be exactly 128 bytes");

// Optional per-frame lighting/camera/transform block stored in VkBindlessManager binding 3.
struct alignas(16) SwgUberPbrFrameData
{
    float viewProj[16]{};
    float model[16]{};
    float normalMatrix[16]{};
    float cameraPosExposure[4]{0.0f, 2.0f, 5.0f, 1.0f};
    float sunDirIntensity[4]{0.45f, 0.80f, 0.39f, 3.0f};
    float sunColor[4]{1.0f, 0.96f, 0.88f, 1.0f};
    float ambientColor[4]{0.18f, 0.22f, 0.30f, 0.35f};
    float hueTintSecondary[4]{1.0f, 1.0f, 1.0f, 1.0f};
};
static_assert(sizeof(SwgUberPbrFrameData) == 272u, "SwgUberPbrFrameData must match std430 layout (272 bytes)");

// ---------------------------------------------------------------------------
// D3D9 SM1-3 analysis & bridge result structures
// ---------------------------------------------------------------------------

struct D3d9ShaderAnalysis
{
    Gl08ShaderStage stage = GL08_STAGE_PIXEL;
    uint8_t smMajor = 0u;
    uint8_t smMinor = 0u;
    bool validHeader = false;
    bool truncated = false;
    bool usedDebugNameHeuristics = false;

    uint32_t instructionCount = 0u;
    uint32_t commentTokenCount = 0u;
    uint32_t samplerCount = 0u;
    uint32_t textureSampleCount = 0u;
    uint32_t texKillCount = 0u;
    uint32_t powCount = 0u;
    uint32_t litCount = 0u;
    uint32_t dp3Count = 0u;
    uint32_t nrmCount = 0u;
    uint32_t lrpCount = 0u;
    uint32_t cmpCount = 0u;
    uint32_t texBemCount = 0u;

    bool hasAlphaTest = false;
    bool hasNormalMap = false;
    bool hasSpecularMap = false;
    bool hasHueCustomize = false;
    bool hasTwoSided = false;

    uint32_t featureFlags = 0u; // SwgShaderFeatureFlag bitmask
    std::vector<std::string> constantHints;
};

struct D3d9BridgeResult
{
    bool ok = false;
    Gl08Result status = GL08_ERR_UNSUPPORTED;

    uint64_t bytecodeHash = 0u;     // FNV-1a 64-bit hash of raw D3D9 bytecode
    uint64_t variantKey = 0u;       // Hash of (stage, featureFlags, baseSpvHash)
    uint64_t spirvKey = 0u;         // Hash of actual SPIR-V binary bytes
    uint32_t specializationFlags = 0u; // Value for layout(constant_id = 0)
    bool cacheHit = false;

    Gl08ShaderStage stage = GL08_STAGE_PIXEL;
    std::string entryPoint = std::string(kUberPbrEntryPoint);
    std::filesystem::path sourcePath;
    D3d9ShaderAnalysis analysis{};
    std::shared_ptr<const std::vector<uint32_t>> spirvWords;
    std::string error;

    explicit operator bool() const noexcept { return ok; }

    [[nodiscard]] std::span<const uint32_t> spirvSpan() const noexcept
    {
        if (!spirvWords)
        {
            return {};
        }
        return std::span<const uint32_t>(spirvWords->data(), spirvWords->size());
    }
};

struct D3d9BridgeStats
{
    uint64_t cacheHits = 0u;
    uint64_t cacheMisses = 0u;
    uint64_t uniqueBytecodeCount = 0u;
    uint64_t uniqueVariantCount = 0u;
    uint64_t baseModuleLoads = 0u;
    uint64_t unsupportedStageCount = 0u;
    uint64_t malformedHeaderCount = 0u;
};

// ---------------------------------------------------------------------------
// D3D9 SM1-3 -> SPIR-V Uber-PBR bridge & thread-safe variant cache
// ---------------------------------------------------------------------------

class D3d9ToSpirvBridge
{
public:
    D3d9ToSpirvBridge() = default;
    explicit D3d9ToSpirvBridge(std::filesystem::path overrideSpvDir);

    D3d9ToSpirvBridge(const D3d9ToSpirvBridge&) = delete;
    D3d9ToSpirvBridge& operator=(const D3d9ToSpirvBridge&) = delete;

    // Deterministic FNV-1a 64-bit hash (matches VkPsoCache::hashBytes seed).
    [[nodiscard]] static uint64_t hashBytes(
        std::span<const uint8_t> bytes,
        uint64_t seed = 14695981039346656037ull) noexcept;

    [[nodiscard]] static uint64_t computeVariantKey(
        Gl08ShaderStage stage,
        uint32_t featureFlags,
        uint64_t baseSpvHash = 0u) noexcept;

    // Pure heuristic analyzer (no filesystem I/O, safe for offline inspection/tests).
    [[nodiscard]] static D3d9ShaderAnalysis analyzeBytecode(
        std::span<const uint8_t> bytecode,
        Gl08ShaderStage stageHint = GL08_STAGE_PIXEL,
        std::string_view debugName = {});

    void setOverrideSpvDir(std::filesystem::path overrideSpvDir);
    [[nodiscard]] std::filesystem::path overrideSpvDir() const;

    // Eagerly loads & validates swg_uber_pbr_vert.spv and swg_uber_pbr_frag.spv.
    bool preloadBaseModules(std::string* outError = nullptr);

    // Translates (or returns cached mapping for) a D3D9 SM1-3 bytecode blob.
    [[nodiscard]] D3d9BridgeResult translate(
        std::span<const uint8_t> bytecode,
        Gl08ShaderStage stageHint = GL08_STAGE_PIXEL,
        std::string_view debugName = {});

    [[nodiscard]] D3d9BridgeResult translate(const Gl08ShaderDesc& desc);

    // Clears cached bytecode->variant entries (retains or clears base SPIR-V too).
    void clearCache(bool clearBaseModules = false);

    [[nodiscard]] D3d9BridgeStats stats() const;

private:
    struct CachedBaseModule
    {
        std::shared_ptr<const std::vector<uint32_t>> words;
        uint64_t spirvKey = 0u;
        std::filesystem::path sourcePath;
    };

    struct CachedVariantEntry
    {
        uint64_t variantKey = 0u;
        Gl08ShaderStage stage = GL08_STAGE_PIXEL;
        uint32_t featureFlags = 0u;
        std::shared_ptr<const std::vector<uint32_t>> words;
        uint64_t spirvKey = 0u;
        std::filesystem::path sourcePath;
    };

    struct CachedBytecodeEntry
    {
        uint64_t bytecodeHash = 0u;
        uint64_t variantKey = 0u;
        D3d9ShaderAnalysis analysis{};
    };

    bool loadBaseModuleLocked(Gl08ShaderStage stage, CachedBaseModule& outModule, std::string& outError);

    mutable std::mutex m_mutex;
    std::filesystem::path m_overrideSpvDir;

    CachedBaseModule m_vertBase{};
    CachedBaseModule m_fragBase{};

    std::unordered_map<uint64_t, CachedBytecodeEntry> m_bytecodeCache;
    std::unordered_map<uint64_t, CachedVariantEntry> m_variantCache;

    uint64_t m_cacheHits = 0u;
    uint64_t m_cacheMisses = 0u;
    uint64_t m_baseModuleLoads = 0u;
    uint64_t m_unsupportedStageCount = 0u;
    uint64_t m_malformedHeaderCount = 0u;
};

// Process-wide default bridge instance for gl08_core_api.cpp integration.
[[nodiscard]] D3d9ToSpirvBridge& getDefaultD3d9ToSpirvBridge();

// Convenience wrapper matching api_create_shader(GL08_BYTECODE_D3D9_SM1_3) inputs.
[[nodiscard]] D3d9BridgeResult resolveD3d9ShaderToSpirv(
    const Gl08ShaderDesc& desc,
    const std::filesystem::path& overrideSpvDir = {});

} // namespace swg::nextgen::gl08

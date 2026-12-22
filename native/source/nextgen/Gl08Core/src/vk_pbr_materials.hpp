#pragma once

#include "vk_device.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <mutex>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <type_traits>
#include <unordered_map>
#include <vector>

namespace swg::nextgen::gl08
{

// ---------------------------------------------------------------------------
// Constants matching shaders_nextgen/worldfx/pbr_ggx_core_inc.hlsl
// ---------------------------------------------------------------------------

inline constexpr uint32_t kPbrMaterialTableSchemaVersion = 1u;
inline constexpr uint32_t kPbrDefaultFamilyId = 0u;
inline constexpr uint32_t kPbrExpectedFamilyCount = 14u;
inline constexpr uint32_t kPbrMaxFamilyCount = 256u;

inline constexpr float kPbrMinRoughness = 0.045f;      // kPbrMinRough
inline constexpr float kPbrMinSheenRoughness = 0.04f;  // D_Charlie lower bound
inline constexpr float kPbrMaxAnisotropy = 0.95f;      // evaluateAnisoSpecular clamp
inline constexpr float kPbrDefaultDielectricF0 = 0.04f;
inline constexpr float kPbrDefaultThinFilmThicknessNm = 380.0f;
inline constexpr float kPbrDefaultThinFilmIOR = 1.45f;

// Packed metadata bit layout inside PbrMaterialGpuEntry::packedMeta
inline constexpr uint32_t kPbrMetaFamilyIdMask = 0x000000FFu;
inline constexpr uint32_t kPbrFlagF0FromAlbedo = 1u << 8;
inline constexpr uint32_t kPbrFlagSpecMapInvertToRoughness = 1u << 9;
inline constexpr uint32_t kPbrFlagAlphaCutout = 1u << 10;
inline constexpr uint32_t kPbrFlagHasSss = 1u << 11;
inline constexpr uint32_t kPbrFlagIsOverride = 1u << 12;
inline constexpr uint32_t kPbrMetaFlagsMask = 0x0000FF00u;
inline constexpr uint32_t kPbrMetaBlendModeShift = 16u;
inline constexpr uint32_t kPbrMetaBlendModeMask = 0x000F0000u;

inline constexpr std::size_t kPbrDefaultStemCacheCapacity = 65536u;

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

enum class PbrBlendMode : uint8_t
{
    Opaque = 0,
    Cutout = 1,
    Translucent = 2,
    Additive = 3
};

enum class PbrMatchMethod : uint8_t
{
    Fallback = 0,
    Pattern = 1,
    CuratedSubstring = 2,
    CuratedExact = 3
};

// ---------------------------------------------------------------------------
// GPU-aligned 64-byte SSBO entry matching pbr_ggx_core_inc.hlsl::PbrSurface
// ---------------------------------------------------------------------------

struct alignas(64) PbrMaterialGpuEntry
{
    // Row 0 (offset 0..15): Core Cook-Torrance GGX / PbrSurface parameters
    float roughness = 0.68f;
    float metallic = 0.0f;
    float specularDielectric = kPbrDefaultDielectricF0; // F0
    float anisotropy = 0.0f;

    // Row 1 (offset 16..31): Clear Coat & Charlie/Neubelt Sheen lobes
    float clearCoat = 0.0f;
    float clearCoatRoughness = 0.25f;
    float sheen = 0.0f;
    float sheenRoughness = 0.5f;

    // Row 2 (offset 32..47): Thin-Film Airy iridescence & HDR emissive scale
    float thinFilmWeight = 0.0f;
    float thinFilmThicknessNm = 0.0f;
    float thinFilmIOR = kPbrDefaultThinFilmIOR;
    float emissiveScale = 0.0f;

    // Row 3 (offset 48..63): SSS scalar, roughness bounds, packed metadata
    float sss = 0.0f;
    float roughnessMin = 0.42f;
    float roughnessMax = 0.90f;
    uint32_t packedMeta = kPbrFlagSpecMapInvertToRoughness;

    [[nodiscard]] static constexpr uint32_t packMeta(
        uint32_t familyId,
        uint32_t flags,
        PbrBlendMode blendMode) noexcept
    {
        return (familyId & kPbrMetaFamilyIdMask) |
               (flags & kPbrMetaFlagsMask) |
               ((static_cast<uint32_t>(blendMode) << kPbrMetaBlendModeShift) & kPbrMetaBlendModeMask);
    }

    [[nodiscard]] constexpr uint32_t familyId() const noexcept
    {
        return packedMeta & kPbrMetaFamilyIdMask;
    }

    [[nodiscard]] constexpr uint32_t flags() const noexcept
    {
        return packedMeta & kPbrMetaFlagsMask;
    }

    [[nodiscard]] constexpr PbrBlendMode blendMode() const noexcept
    {
        return static_cast<PbrBlendMode>((packedMeta & kPbrMetaBlendModeMask) >> kPbrMetaBlendModeShift);
    }

    [[nodiscard]] constexpr bool hasFlag(uint32_t flagBit) const noexcept
    {
        return (packedMeta & flagBit) != 0u;
    }
};

static_assert(sizeof(PbrMaterialGpuEntry) == 64u, "PbrMaterialGpuEntry must be 64 bytes");
static_assert(alignof(PbrMaterialGpuEntry) == 64u, "PbrMaterialGpuEntry must be 64-byte aligned");
static_assert(std::is_standard_layout_v<PbrMaterialGpuEntry>, "PbrMaterialGpuEntry must be standard layout");
static_assert(std::is_trivially_copyable_v<PbrMaterialGpuEntry>, "PbrMaterialGpuEntry must be trivially copyable");
static_assert(offsetof(PbrMaterialGpuEntry, clearCoat) == 16u, "Row 1 offset mismatch");
static_assert(offsetof(PbrMaterialGpuEntry, thinFilmWeight) == 32u, "Row 2 offset mismatch");
static_assert(offsetof(PbrMaterialGpuEntry, sss) == 48u, "Row 3 offset mismatch");

// ---------------------------------------------------------------------------
// CPU-side sidecar definitions (1:1 with remaster/w5/pbr_materials.json)
// ---------------------------------------------------------------------------

struct PbrMaterialFamily
{
    uint32_t id = kPbrDefaultFamilyId;
    std::string name;
    std::string displayName;
    float roughness = 0.68f;
    float roughnessMin = 0.42f;
    float roughnessMax = 0.90f;
    float metallic = 0.0f;
    float f0 = kPbrDefaultDielectricF0;
    bool f0FromAlbedo = false;
    float sss = 0.0f;
    std::array<float, 3> sssRadiusRgb{0.0f, 0.0f, 0.0f};
    float coat = 0.0f;
    float clearCoatRoughness = 0.25f;
    float sheen = 0.0f;
    float sheenRoughness = 0.5f;
    float anisotropy = 0.0f;
    float ior = 1.5f;
    float thinFilmWeight = 0.0f;
    float thinFilmThicknessNm = 0.0f;
    float thinFilmIOR = kPbrDefaultThinFilmIOR;
    float emissiveScale = 0.0f;
    bool specMapInvertToRoughness = true;
    bool alphaCutout = false;
    PbrBlendMode blendMode = PbrBlendMode::Opaque;
    std::string notes;
};

struct PbrCuratedOverride
{
    std::string key; // normalized lowercase stem key
    uint32_t familyId = kPbrDefaultFamilyId;
    std::optional<float> roughness;
    std::optional<float> metallic;
    std::optional<float> f0;
    std::optional<float> sss;
    std::optional<float> coat;
    std::optional<float> clearCoatRoughness;
    std::optional<float> sheen;
    std::optional<float> sheenRoughness;
    std::optional<float> anisotropy;
    std::optional<float> thinFilmWeight;
    std::optional<float> thinFilmThicknessNm;
    std::optional<float> thinFilmIOR;
    std::optional<float> emissiveScale;
    std::optional<bool> alphaCutout;
    std::optional<PbrBlendMode> blendMode;
};

struct PbrShaderTagHint
{
    std::string tag; // uppercase SWG shader tag (e.g. "EMIS", "ENVM", "IRID")
    std::string role;
    std::optional<bool> linearize;
    std::optional<bool> dxt5nm;
    std::optional<bool> roughnessFromInvertedLuminance;
    std::optional<uint32_t> familyBiasId;
    std::optional<float> emissiveScale;
    std::optional<float> roughnessDelta;
    std::optional<float> coatBias;
    std::optional<float> thinFilmWeight;
};

struct PbrPixelProgramRule
{
    std::string contains; // lowercase substring match on pixel program name
    std::optional<float> emissiveScale;
    std::optional<bool> bloom;
    std::optional<float> roughnessDelta;
    std::optional<float> coatBias;
    std::optional<float> anisotropyBias;
    std::optional<bool> useSpecMapRoughness;
    std::optional<bool> alphaCutout;
    std::optional<PbrBlendMode> blendMode;
};

struct PbrClassifyResult
{
    uint32_t familyId = kPbrDefaultFamilyId;
    PbrMatchMethod method = PbrMatchMethod::Fallback;
    int32_t matchedRulePriority = -1;
    std::string_view matchedKey; // valid until next load*()/clear()
    PbrMaterialGpuEntry resolvedEntry{};
};

struct PbrSsboBuffer
{
    VkBuffer buffer = VK_NULL_HANDLE;
    VkDeviceMemory memory = VK_NULL_HANDLE;
    VkDeviceSize sizeBytes = 0;
    uint32_t entryCount = 0;
    bool hostCoherent = false;

    [[nodiscard]] bool isValid() const noexcept
    {
        return buffer != VK_NULL_HANDLE && memory != VK_NULL_HANDLE;
    }
};

// ---------------------------------------------------------------------------
// VkPbrMaterials — standalone zero-external-dep loader & O(1) classifier
// ---------------------------------------------------------------------------

class VkPbrMaterials
{
public:
    VkPbrMaterials() = default;

    // Load sidecar JSON from disk or in-memory string.
    bool loadFromFile(const std::filesystem::path& path, std::string* outError = nullptr);
    bool loadFromJson(std::string_view jsonText, std::string* outError = nullptr);
    void clear();

    [[nodiscard]] bool isLoaded() const noexcept { return m_loaded; }
    [[nodiscard]] uint32_t schemaVersion() const noexcept { return m_schemaVersion; }
    [[nodiscard]] uint32_t defaultFamilyId() const noexcept { return m_defaultFamilyId; }
    [[nodiscard]] uint32_t familyCount() const noexcept { return static_cast<uint32_t>(m_families.size()); }

    [[nodiscard]] const PbrMaterialFamily& family(uint32_t id) const noexcept;
    [[nodiscard]] const PbrMaterialFamily* findFamily(std::string_view nameOrAlias) const noexcept;
    [[nodiscard]] uint32_t familyIdOrDefault(std::string_view nameOrAlias) const noexcept;

    [[nodiscard]] const std::vector<PbrMaterialFamily>& families() const noexcept { return m_families; }
    [[nodiscard]] const std::vector<PbrCuratedOverride>& curatedOverrides() const noexcept { return m_curatedOverrides; }
    [[nodiscard]] const std::unordered_map<std::string, PbrShaderTagHint>& shaderTagHints() const noexcept { return m_tagHints; }
    [[nodiscard]] const std::vector<PbrPixelProgramRule>& pixelProgramRules() const noexcept { return m_pixelProgramRules; }
    [[nodiscard]] const PbrShaderTagHint* findShaderTagHint(std::string_view tag) const noexcept;

    // O(1) stem classification (exact override hash -> Aho-Corasick substring ->
    // tokenized priority hash index -> cached result -> default_dielectric).
    [[nodiscard]] uint32_t classifyFamilyId(std::string_view stem) const;
    [[nodiscard]] PbrClassifyResult classifyStem(
        std::string_view stem,
        std::span<const std::string_view> shaderTags = {},
        std::string_view pixelProgram = {}) const;
    [[nodiscard]] PbrMaterialGpuEntry resolveEntry(
        std::string_view stem,
        std::span<const std::string_view> shaderTags = {},
        std::string_view pixelProgram = {}) const;

    void clearClassificationCache() const;
    [[nodiscard]] std::size_t classificationCacheSize() const;

    // GPU table generation & validation
    [[nodiscard]] static PbrMaterialGpuEntry toGpuEntry(
        const PbrMaterialFamily& fam,
        uint32_t extraFlags = 0u) noexcept;
    [[nodiscard]] std::vector<PbrMaterialGpuEntry> buildGpuTable() const;
    bool buildGpuTable(std::vector<PbrMaterialGpuEntry>& outTable) const;

    [[nodiscard]] static bool validateGpuEntry(
        const PbrMaterialGpuEntry& entry,
        std::string* outError = nullptr) noexcept;
    [[nodiscard]] static bool validateGpuTable(
        std::span<const PbrMaterialGpuEntry> table,
        std::string* outError = nullptr);

    // Vulkan SSBO upload via VulkanDispatch (-DVK_NO_PROTOTYPES=1 safe).
    // Resolves buffer/memory entry points dynamically through dispatch.vkGetDeviceProcAddr.
    bool uploadToSsbo(
        const VulkanDispatch& dispatch,
        VkPhysicalDevice physicalDevice,
        VkDevice device,
        PbrSsboBuffer& outSsbo,
        std::string* outError = nullptr) const;
    static bool uploadToSsbo(
        const VulkanDispatch& dispatch,
        VkPhysicalDevice physicalDevice,
        VkDevice device,
        std::span<const PbrMaterialGpuEntry> entries,
        PbrSsboBuffer& outSsbo,
        std::string* outError = nullptr);
    static void destroySsbo(
        const VulkanDispatch& dispatch,
        VkDevice device,
        PbrSsboBuffer& ssbo) noexcept;

private:
    struct TokenRuleEntry
    {
        int32_t priority = INT32_MAX;
        uint32_t familyId = kPbrDefaultFamilyId;
        std::string token; // owned stable string for matchedKey
    };

    struct CompoundBodyRule
    {
        int32_t priority = INT32_MAX;
        uint32_t familyId = kPbrDefaultFamilyId;
        std::string suffix; // e.g. "_body"
        std::vector<std::string> prefixes;
    };

    struct AcNode
    {
        std::array<int32_t, 128> next{};
        int32_t fail = 0;
        int32_t bestOverrideIdx = -1; // longest curated override ending at or reachable via dict link
        std::size_t bestOverrideLen = 0;

        AcNode() noexcept { next.fill(-1); }
    };

    struct CachedStemClassification
    {
        uint32_t familyId = kPbrDefaultFamilyId;
        PbrMatchMethod method = PbrMatchMethod::Fallback;
        int32_t matchedRulePriority = -1;
        int32_t overrideIndex = -1;
        std::string_view matchedKey;
    };

    [[nodiscard]] CachedStemClassification classifyStemBase(std::string_view stem) const;
    [[nodiscard]] CachedStemClassification computeStemBase(
        std::string_view rawLower,
        std::string_view baseStem) const;
    void buildCuratedAutomaton();
    void registerPatternToken(int32_t priority, uint32_t familyId, const std::string& token);
    void applyCuratedOverride(PbrMaterialGpuEntry& entry, const PbrCuratedOverride& ov) const noexcept;
    void applyShaderModifiers(
        PbrMaterialGpuEntry& entry,
        uint32_t& inOutFamilyId,
        PbrMatchMethod baseMethod,
        std::span<const std::string_view> shaderTags,
        std::string_view pixelProgram) const;

    bool m_loaded = false;
    uint32_t m_schemaVersion = 0;
    uint32_t m_defaultFamilyId = kPbrDefaultFamilyId;

    std::vector<PbrMaterialFamily> m_families;
    std::unordered_map<std::string, uint32_t> m_familyNameToId;

    std::vector<PbrCuratedOverride> m_curatedOverrides;
    std::unordered_map<std::string, std::size_t> m_curatedExact;
    std::vector<AcNode> m_curatedAc;

    std::unordered_map<std::string, TokenRuleEntry> m_tokenIndex;
    std::vector<CompoundBodyRule> m_compoundRules;

    std::unordered_map<std::string, PbrShaderTagHint> m_tagHints;
    std::vector<PbrPixelProgramRule> m_pixelProgramRules;

    mutable std::mutex m_cacheMutex;
    mutable std::unordered_map<std::string, CachedStemClassification> m_stemCache;
};

} // namespace swg::nextgen::gl08

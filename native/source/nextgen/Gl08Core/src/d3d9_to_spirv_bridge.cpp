#include "d3d9_to_spirv_bridge.hpp"
#include "vk_spv_loader.hpp"

#include <algorithm>
#include <array>
#include <cctype>
#include <cstring>
#include <unordered_set>

namespace swg::nextgen::gl08
{

namespace
{

// Exact D3D9 shader bytecode constants (from Microsoft d3d9types.h)
constexpr uint32_t kD3d9VertexVersionType = 0xFFFEu;
constexpr uint32_t kD3d9PixelVersionType  = 0xFFFFu;

constexpr uint32_t kD3d9OpNop           = 0u;
constexpr uint32_t kD3d9OpMov           = 1u;
constexpr uint32_t kD3d9OpDp3           = 8u;
constexpr uint32_t kD3d9OpSlt           = 12u;
constexpr uint32_t kD3d9OpSge           = 13u;
constexpr uint32_t kD3d9OpLit           = 16u;
constexpr uint32_t kD3d9OpLrp           = 18u;
constexpr uint32_t kD3d9OpDcl           = 31u;
constexpr uint32_t kD3d9OpPow           = 32u;
constexpr uint32_t kD3d9OpNrm           = 36u;
constexpr uint32_t kD3d9OpIf            = 40u;
constexpr uint32_t kD3d9OpIfc           = 41u;
constexpr uint32_t kD3d9OpTexCoord      = 64u;
constexpr uint32_t kD3d9OpTexKill       = 65u;
constexpr uint32_t kD3d9OpTex           = 66u;
constexpr uint32_t kD3d9OpTexBem        = 67u;
constexpr uint32_t kD3d9OpTexBemL       = 68u;
constexpr uint32_t kD3d9OpTexM3x2Tex    = 72u;
constexpr uint32_t kD3d9OpTexM3x3Tex    = 74u;
constexpr uint32_t kD3d9OpTexM3x3Spec   = 76u;
constexpr uint32_t kD3d9OpTexM3x3VSpec  = 77u;
constexpr uint32_t kD3d9OpDef           = 81u;
constexpr uint32_t kD3d9OpTexDp3Tex     = 83u;
constexpr uint32_t kD3d9OpTexDp3        = 85u;
constexpr uint32_t kD3d9OpTexM3x3       = 86u;
constexpr uint32_t kD3d9OpCmp           = 88u;
constexpr uint32_t kD3d9OpBem           = 89u;
constexpr uint32_t kD3d9OpTexLdd        = 93u;
constexpr uint32_t kD3d9OpTexLdl        = 95u;
constexpr uint32_t kD3d9OpPhase         = 0xFFFDu;
constexpr uint32_t kD3d9OpComment       = 0xFFFEu;
constexpr uint32_t kD3d9OpEnd           = 0xFFFFu;

constexpr uint32_t kD3d9RegTypeSampler  = 10u; // D3DSPR_SAMPLER
constexpr uint32_t kD3d9ParamBit        = 0x80000000u;

constexpr uint32_t kMaxD3d9TokensToScan = 65536u;
constexpr std::size_t kMaxConstantHints = 16u;

inline uint64_t fnv1aUpdateU64(uint64_t hash, uint64_t value) noexcept
{
    for (int i = 0; i < 8; ++i)
    {
        hash ^= (value >> (i * 8)) & 0xFFu;
        hash *= 1099511628211ull;
    }
    return hash;
}

inline uint32_t readLeU32(const uint8_t* ptr) noexcept
{
    return static_cast<uint32_t>(ptr[0]) |
           (static_cast<uint32_t>(ptr[1]) << 8u) |
           (static_cast<uint32_t>(ptr[2]) << 16u) |
           (static_cast<uint32_t>(ptr[3]) << 24u);
}

inline uint32_t extractRegisterType(uint32_t paramToken) noexcept
{
    // D3DSPR_* is split across bits [30:28] and [12:11]
    return ((paramToken >> 28u) & 0x7u) | ((paramToken >> 8u) & 0x18u);
}

inline std::string toLowerAscii(std::string_view input)
{
    std::string out;
    out.reserve(input.size());
    for (char c : input)
    {
        out.push_back(static_cast<char>(std::tolower(static_cast<unsigned char>(c))));
    }
    return out;
}

inline bool containsAny(std::string_view haystack, std::initializer_list<std::string_view> needles) noexcept
{
    for (std::string_view needle : needles)
    {
        if (haystack.find(needle) != std::string_view::npos)
        {
            return true;
        }
    }
    return false;
}

void pushUniqueHint(std::vector<std::string>& hints, std::string_view hint)
{
    if (hints.size() >= kMaxConstantHints)
    {
        return;
    }
    for (const std::string& existing : hints)
    {
        if (existing == hint)
        {
            return;
        }
    }
    hints.emplace_back(hint);
}

void applyKeywordHeuristics(std::string_view lowerText, D3d9ShaderAnalysis& analysis, bool recordHints)
{
    if (containsAny(lowerText, {"alphatest", "alpha_test", "alpharef", "alpha_ref", "alphacutoff", "alpha_cutoff", "clip", "texkill", "cutout"}))
    {
        analysis.hasAlphaTest = true;
        if (recordHints) pushUniqueHint(analysis.constantHints, "alpha_test");
    }
    if (containsAny(lowerText, {"normalmap", "normal_map", "bumpmap", "bump_map", "dot3", "tangent", "nrm", "_n.", "norm_"}))
    {
        analysis.hasNormalMap = true;
        if (recordHints) pushUniqueHint(analysis.constantHints, "normal_map");
    }
    if (containsAny(lowerText, {"specular", "specmap", "spec_map", "spec_", "shininess", "gloss", "roughness", "metallic", "orm", "_s."}))
    {
        analysis.hasSpecularMap = true;
        if (recordHints) pushUniqueHint(analysis.constantHints, "specular_map");
    }
    if (containsAny(lowerText, {"_orm", "orm_map", "ormmap", "occlusionroughnessmetallic"}))
    {
        analysis.hasSpecularMap = true;
        analysis.featureFlags |= toFlagBits(SwgShaderFeatureFlag::SpecularIsOrm);
        if (recordHints) pushUniqueHint(analysis.constantHints, "orm_pack");
    }
    if (containsAny(lowerText, {"hue", "cshd", "palette", "customiz", "tintcolor", "tint_color", "indexcolor"}))
    {
        analysis.hasHueCustomize = true;
        if (recordHints) pushUniqueHint(analysis.constantHints, "hue_customize");
    }
    if (containsAny(lowerText, {"twosided", "two_sided", "doublesided", "double_sided", "cullnone", "cull_none"}))
    {
        analysis.hasTwoSided = true;
        if (recordHints) pushUniqueHint(analysis.constantHints, "two_sided");
    }
}

void scanCommentBlockForKeywords(const uint8_t* data, std::size_t byteCount, D3d9ShaderAnalysis& analysis)
{
    if (!data || byteCount == 0u)
    {
        return;
    }

    // Extract contiguous printable ASCII identifiers inside CTAB / fxc comments.
    std::string run;
    run.reserve(64u);
    auto flushRun = [&]()
    {
        if (run.size() >= 3u)
        {
            applyKeywordHeuristics(toLowerAscii(run), analysis, true);
        }
        run.clear();
    };

    for (std::size_t i = 0u; i < byteCount; ++i)
    {
        const unsigned char ch = static_cast<unsigned char>(data[i]);
        if (std::isalnum(ch) || ch == '_' || ch == '.')
        {
            if (run.size() < 96u)
            {
                run.push_back(static_cast<char>(ch));
            }
        }
        else
        {
            flushRun();
        }
    }
    flushRun();
}

uint32_t buildFinalFeatureFlags(const D3d9ShaderAnalysis& analysis) noexcept
{
    uint32_t flags = analysis.featureFlags | toFlagBits(SwgShaderFeatureFlag::EnableAces);
    if (analysis.hasAlphaTest)
    {
        flags |= toFlagBits(SwgShaderFeatureFlag::AlphaTest);
    }
    if (analysis.hasNormalMap)
    {
        flags |= toFlagBits(SwgShaderFeatureFlag::NormalMap);
    }
    if (analysis.hasSpecularMap)
    {
        flags |= toFlagBits(SwgShaderFeatureFlag::SpecularMap);
    }
    if (analysis.hasHueCustomize)
    {
        flags |= toFlagBits(SwgShaderFeatureFlag::HueCustomize);
    }
    if (analysis.hasTwoSided)
    {
        flags |= toFlagBits(SwgShaderFeatureFlag::TwoSided);
    }
    return flags;
}

std::string_view relativePathForStage(Gl08ShaderStage stage) noexcept
{
    switch (stage)
    {
    case GL08_STAGE_VERTEX:
        return kUberPbrVertRelativePath;
    case GL08_STAGE_PIXEL:
        return kUberPbrFragRelativePath;
    default:
        return {};
    }
}

bool isSupportedStage(Gl08ShaderStage stage) noexcept
{
    return stage == GL08_STAGE_VERTEX || stage == GL08_STAGE_PIXEL;
}

} // namespace

// ---------------------------------------------------------------------------
// D3d9ToSpirvBridge
// ---------------------------------------------------------------------------

D3d9ToSpirvBridge::D3d9ToSpirvBridge(std::filesystem::path overrideSpvDir)
    : m_overrideSpvDir(std::move(overrideSpvDir))
{
}

uint64_t D3d9ToSpirvBridge::hashBytes(std::span<const uint8_t> bytes, uint64_t seed) noexcept
{
    uint64_t h = seed;
    for (uint8_t b : bytes)
    {
        h ^= static_cast<uint64_t>(b);
        h *= 1099511628211ull;
    }
    return h;
}

uint64_t D3d9ToSpirvBridge::computeVariantKey(
    Gl08ShaderStage stage,
    uint32_t featureFlags,
    uint64_t baseSpvHash) noexcept
{
    uint64_t h = 14695981039346656037ull;
    h = fnv1aUpdateU64(h, static_cast<uint64_t>(stage));
    h = fnv1aUpdateU64(h, static_cast<uint64_t>(featureFlags));
    h = fnv1aUpdateU64(h, baseSpvHash);
    return h;
}

D3d9ShaderAnalysis D3d9ToSpirvBridge::analyzeBytecode(
    std::span<const uint8_t> bytecode,
    Gl08ShaderStage stageHint,
    std::string_view debugName)
{
    D3d9ShaderAnalysis analysis{};
    analysis.stage = stageHint;

    // Apply optional debug-name heuristics first (complementary to bytecode tokens).
    if (!debugName.empty())
    {
        const uint32_t beforeMask =
            (analysis.hasAlphaTest ? 1u : 0u) |
            (analysis.hasNormalMap ? 2u : 0u) |
            (analysis.hasSpecularMap ? 4u : 0u) |
            (analysis.hasHueCustomize ? 8u : 0u) |
            (analysis.hasTwoSided ? 16u : 0u) |
            (analysis.featureFlags << 8u);

        applyKeywordHeuristics(toLowerAscii(debugName), analysis, true);

        const uint32_t afterMask =
            (analysis.hasAlphaTest ? 1u : 0u) |
            (analysis.hasNormalMap ? 2u : 0u) |
            (analysis.hasSpecularMap ? 4u : 0u) |
            (analysis.hasHueCustomize ? 8u : 0u) |
            (analysis.hasTwoSided ? 16u : 0u) |
            (analysis.featureFlags << 8u);

        analysis.usedDebugNameHeuristics = (afterMask != beforeMask);
    }

    if (bytecode.size() < sizeof(uint32_t))
    {
        analysis.truncated = !bytecode.empty();
        analysis.featureFlags = buildFinalFeatureFlags(analysis);
        return analysis;
    }

    const uint32_t wordCount = static_cast<uint32_t>(bytecode.size() / sizeof(uint32_t));
    const uint32_t versionToken = readLeU32(bytecode.data());
    const uint32_t shaderType = (versionToken >> 16u) & 0xFFFFu;
    const uint8_t major = static_cast<uint8_t>((versionToken >> 8u) & 0xFFu);
    const uint8_t minor = static_cast<uint8_t>(versionToken & 0xFFu);

    const bool knownType = (shaderType == kD3d9VertexVersionType || shaderType == kD3d9PixelVersionType);
    const bool validSmRange = (major >= 1u && major <= 3u);

    if (!knownType || !validSmRange)
    {
        analysis.validHeader = false;
        analysis.featureFlags = buildFinalFeatureFlags(analysis);
        return analysis;
    }

    analysis.validHeader = true;
    analysis.smMajor = major;
    analysis.smMinor = minor;
    analysis.stage = (shaderType == kD3d9VertexVersionType) ? GL08_STAGE_VERTEX : GL08_STAGE_PIXEL;

    std::unordered_set<uint32_t> samplerRegs;
    uint32_t idx = 1u;
    const uint32_t limit = std::min(wordCount, kMaxD3d9TokensToScan);
    bool sawEnd = false;

    while (idx < limit)
    {
        const uint32_t token = readLeU32(bytecode.data() + static_cast<std::size_t>(idx) * 4u);
        ++idx;

        const uint32_t opcode = token & 0xFFFFu;

        if (opcode == kD3d9OpEnd)
        {
            sawEnd = true;
            break;
        }

        if (opcode == kD3d9OpComment)
        {
            const uint32_t commentWords = (token >> 16u) & 0x7FFFu;
            if (commentWords > (wordCount - idx))
            {
                analysis.truncated = true;
                break;
            }
            const std::size_t byteOffset = static_cast<std::size_t>(idx) * 4u;
            const std::size_t byteLen = static_cast<std::size_t>(commentWords) * 4u;
            scanCommentBlockForKeywords(bytecode.data() + byteOffset, byteLen, analysis);
            analysis.commentTokenCount += commentWords;
            idx += commentWords;
            continue;
        }

        if (opcode == kD3d9OpNop || opcode == kD3d9OpPhase)
        {
            continue;
        }

        // Determine parameter token count for this instruction.
        uint32_t paramCount = 0u;
        if (major >= 2u)
        {
            paramCount = (token >> 24u) & 0x0Fu;
            if (paramCount > (wordCount - idx))
            {
                analysis.truncated = true;
                break;
            }
        }
        else
        {
            if (opcode == kD3d9OpDef)
            {
                paramCount = 5u;
                if (paramCount > (wordCount - idx))
                {
                    analysis.truncated = true;
                    break;
                }
            }
            else
            {
                while ((idx + paramCount) < limit && paramCount < 16u)
                {
                    const uint32_t lookahead = readLeU32(bytecode.data() + static_cast<std::size_t>(idx + paramCount) * 4u);
                    if ((lookahead & kD3d9ParamBit) == 0u)
                    {
                        break;
                    }
                    ++paramCount;
                }
            }
        }

        ++analysis.instructionCount;

        // Inspect instruction opcodes heuristically.
        switch (opcode)
        {
        case kD3d9OpTexKill:
            ++analysis.texKillCount;
            analysis.hasAlphaTest = true;
            break;

        case kD3d9OpTex:
        case kD3d9OpTexLdd:
        case kD3d9OpTexLdl:
            ++analysis.textureSampleCount;
            if (paramCount >= 3u)
            {
                const uint32_t samplerParam = readLeU32(bytecode.data() + static_cast<std::size_t>(idx + 2u) * 4u);
                if (extractRegisterType(samplerParam) == kD3d9RegTypeSampler)
                {
                    samplerRegs.insert(samplerParam & 0x7FFu);
                }
            }
            break;

        case kD3d9OpTexBem:
        case kD3d9OpTexBemL:
        case kD3d9OpBem:
        case kD3d9OpTexM3x2Tex:
        case kD3d9OpTexM3x3Tex:
        case kD3d9OpTexDp3Tex:
        case kD3d9OpTexDp3:
        case kD3d9OpTexM3x3:
            ++analysis.texBemCount;
            ++analysis.textureSampleCount;
            analysis.hasNormalMap = true;
            break;

        case kD3d9OpTexM3x3Spec:
        case kD3d9OpTexM3x3VSpec:
            ++analysis.texBemCount;
            ++analysis.textureSampleCount;
            analysis.hasNormalMap = true;
            analysis.hasSpecularMap = true;
            break;

        case kD3d9OpPow:
            ++analysis.powCount;
            analysis.hasSpecularMap = true;
            break;

        case kD3d9OpLit:
            ++analysis.litCount;
            analysis.hasSpecularMap = true;
            break;

        case kD3d9OpDp3:
            ++analysis.dp3Count;
            break;

        case kD3d9OpNrm:
            ++analysis.nrmCount;
            break;

        case kD3d9OpLrp:
            ++analysis.lrpCount;
            break;

        case kD3d9OpCmp:
        case kD3d9OpSlt:
        case kD3d9OpSge:
        case kD3d9OpIf:
        case kD3d9OpIfc:
            ++analysis.cmpCount;
            break;

        case kD3d9OpDcl:
            if (paramCount >= 2u)
            {
                const uint32_t dstParam = readLeU32(bytecode.data() + static_cast<std::size_t>(idx + 1u) * 4u);
                if (extractRegisterType(dstParam) == kD3d9RegTypeSampler)
                {
                    samplerRegs.insert(dstParam & 0x7FFu);
                }
            }
            break;

        case kD3d9OpTexCoord:
        case kD3d9OpMov:
        default:
            break;
        }

        idx += paramCount;
    }

    if (!sawEnd && idx >= wordCount)
    {
        analysis.truncated = true;
    }

    analysis.samplerCount = static_cast<uint32_t>(samplerRegs.size());

    // Multi-signal pixel shader heuristics (conservative to avoid false positives).
    if (analysis.stage == GL08_STAGE_PIXEL)
    {
        // 2+ samplers combined with dot3/normalize strongly implies tangent-space normal mapping.
        if (analysis.samplerCount >= 2u && (analysis.dp3Count >= 1u || analysis.nrmCount >= 1u))
        {
            analysis.hasNormalMap = true;
        }
        // 3+ samplers or (pow/lit + texture sampling) strongly implies specular/ORM map.
        if (analysis.samplerCount >= 3u || (analysis.textureSampleCount >= 2u && (analysis.powCount >= 1u || analysis.litCount >= 1u)))
        {
            analysis.hasSpecularMap = true;
        }
        // Multiple lerps with texture sampling and no CTAB hint suggests hue/customization blending.
        if (!analysis.hasHueCustomize && analysis.lrpCount >= 2u && analysis.textureSampleCount >= 1u)
        {
            analysis.hasHueCustomize = true;
        }
    }

    analysis.featureFlags = buildFinalFeatureFlags(analysis);
    return analysis;
}

void D3d9ToSpirvBridge::setOverrideSpvDir(std::filesystem::path overrideSpvDir)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    if (m_overrideSpvDir != overrideSpvDir)
    {
        m_overrideSpvDir = std::move(overrideSpvDir);
        m_vertBase = {};
        m_fragBase = {};
        m_bytecodeCache.clear();
        m_variantCache.clear();
    }
}

std::filesystem::path D3d9ToSpirvBridge::overrideSpvDir() const
{
    std::lock_guard<std::mutex> lock(m_mutex);
    return m_overrideSpvDir;
}

bool D3d9ToSpirvBridge::loadBaseModuleLocked(
    Gl08ShaderStage stage,
    CachedBaseModule& outModule,
    std::string& outError)
{
    CachedBaseModule& slot = (stage == GL08_STAGE_VERTEX) ? m_vertBase : m_fragBase;
    if (slot.words && !slot.words->empty())
    {
        outModule = slot;
        return true;
    }

    const std::string_view relPath = relativePathForStage(stage);
    if (relPath.empty())
    {
        outError = "Unsupported shader stage for swg_uber_pbr bridge";
        return false;
    }

    SpvLoadResult loaded = loadSpvByRelativePath(relPath, m_overrideSpvDir);
    if (!loaded.ok || loaded.words.empty())
    {
        outError = loaded.error.empty()
            ? ("Failed to load SPIR-V base module: " + std::string(relPath))
            : loaded.error;
        return false;
    }

    const auto* rawBytes = reinterpret_cast<const uint8_t*>(loaded.words.data());
    const std::size_t byteSize = loaded.words.size() * sizeof(uint32_t);
    slot.spirvKey = hashBytes(std::span<const uint8_t>(rawBytes, byteSize));
    slot.sourcePath = std::move(loaded.resolvedPath);
    slot.words = std::make_shared<const std::vector<uint32_t>>(std::move(loaded.words));
    ++m_baseModuleLoads;

    outModule = slot;
    return true;
}

bool D3d9ToSpirvBridge::preloadBaseModules(std::string* outError)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    CachedBaseModule vert{};
    CachedBaseModule frag{};
    std::string err;

    if (!loadBaseModuleLocked(GL08_STAGE_VERTEX, vert, err))
    {
        if (outError) *outError = err;
        return false;
    }
    if (!loadBaseModuleLocked(GL08_STAGE_PIXEL, frag, err))
    {
        if (outError) *outError = err;
        return false;
    }
    return true;
}

D3d9BridgeResult D3d9ToSpirvBridge::translate(
    std::span<const uint8_t> bytecode,
    Gl08ShaderStage stageHint,
    std::string_view debugName)
{
    D3d9BridgeResult result{};
    if (bytecode.empty())
    {
        result.status = GL08_ERR_INVALID_ARG;
        result.error = "D3D9 bytecode span is empty";
        return result;
    }

    const uint64_t bytecodeHash = hashBytes(bytecode);

    std::lock_guard<std::mutex> lock(m_mutex);

    // Fast path: exact D3D9 bytecode hash hit.
    // Valid SM1-3 headers are authoritative for stage; headerless fallback blobs must also match stageHint.
    if (auto bcIt = m_bytecodeCache.find(bytecodeHash);
        bcIt != m_bytecodeCache.end() &&
        (bcIt->second.analysis.validHeader || bcIt->second.analysis.stage == stageHint))
    {
        auto varIt = m_variantCache.find(bcIt->second.variantKey);
        if (varIt != m_variantCache.end() && varIt->second.words && !varIt->second.words->empty())
        {
            ++m_cacheHits;
            result.ok = true;
            result.status = GL08_OK;
            result.bytecodeHash = bytecodeHash;
            result.variantKey = varIt->second.variantKey;
            result.spirvKey = varIt->second.spirvKey;
            result.specializationFlags = varIt->second.featureFlags;
            result.cacheHit = true;
            result.stage = varIt->second.stage;
            result.entryPoint = std::string(kUberPbrEntryPoint);
            result.sourcePath = varIt->second.sourcePath;
            result.analysis = bcIt->second.analysis;
            result.spirvWords = varIt->second.words;
            return result;
        }
    }

    ++m_cacheMisses;

    D3d9ShaderAnalysis analysis = analyzeBytecode(bytecode, stageHint, debugName);
    if (!analysis.validHeader)
    {
        ++m_malformedHeaderCount;
    }

    if (!isSupportedStage(analysis.stage))
    {
        ++m_unsupportedStageCount;
        result.status = GL08_ERR_UNSUPPORTED;
        result.bytecodeHash = bytecodeHash;
        result.analysis = std::move(analysis);
        result.error = "D3D9 SM1-3 bridge only supports vertex and pixel shader stages";
        return result;
    }

    CachedBaseModule baseMod{};
    std::string loadErr;
    if (!loadBaseModuleLocked(analysis.stage, baseMod, loadErr))
    {
        result.status = GL08_ERR_SHADER_COMPILE_FAILED;
        result.bytecodeHash = bytecodeHash;
        result.analysis = std::move(analysis);
        result.error = std::move(loadErr);
        return result;
    }

    const uint64_t variantKey = computeVariantKey(analysis.stage, analysis.featureFlags, baseMod.spirvKey);

    auto [varIt, inserted] = m_variantCache.try_emplace(variantKey);
    if (inserted)
    {
        varIt->second.variantKey = variantKey;
        varIt->second.stage = analysis.stage;
        varIt->second.featureFlags = analysis.featureFlags;
        varIt->second.words = baseMod.words;
        varIt->second.spirvKey = baseMod.spirvKey;
        varIt->second.sourcePath = baseMod.sourcePath;
    }

    CachedBytecodeEntry bcEntry{};
    bcEntry.bytecodeHash = bytecodeHash;
    bcEntry.variantKey = variantKey;
    bcEntry.analysis = analysis;
    m_bytecodeCache[bytecodeHash] = std::move(bcEntry);

    result.ok = true;
    result.status = GL08_OK;
    result.bytecodeHash = bytecodeHash;
    result.variantKey = variantKey;
    result.spirvKey = varIt->second.spirvKey;
    result.specializationFlags = varIt->second.featureFlags;
    result.cacheHit = false;
    result.stage = analysis.stage;
    result.entryPoint = std::string(kUberPbrEntryPoint);
    result.sourcePath = varIt->second.sourcePath;
    result.analysis = std::move(analysis);
    result.spirvWords = varIt->second.words;
    return result;
}

D3d9BridgeResult D3d9ToSpirvBridge::translate(const Gl08ShaderDesc& desc)
{
    if (!desc.bytecode_data || desc.bytecode_size == 0u)
    {
        D3d9BridgeResult result{};
        result.status = GL08_ERR_INVALID_ARG;
        result.error = "Gl08ShaderDesc bytecode_data is null or bytecode_size is 0";
        return result;
    }

    if (desc.bytecode_kind != GL08_BYTECODE_D3D9_SM1_3)
    {
        D3d9BridgeResult result{};
        result.status = GL08_ERR_UNSUPPORTED;
        result.error = "D3d9ToSpirvBridge only handles GL08_BYTECODE_D3D9_SM1_3";
        return result;
    }

    const std::span<const uint8_t> bytes(
        static_cast<const uint8_t*>(desc.bytecode_data),
        static_cast<std::size_t>(desc.bytecode_size));
    const std::string_view debugName = desc.debug_name ? std::string_view(desc.debug_name) : std::string_view{};
    return translate(bytes, desc.stage, debugName);
}

void D3d9ToSpirvBridge::clearCache(bool clearBaseModules)
{
    std::lock_guard<std::mutex> lock(m_mutex);
    m_bytecodeCache.clear();
    m_variantCache.clear();
    if (clearBaseModules)
    {
        m_vertBase = {};
        m_fragBase = {};
    }
}

D3d9BridgeStats D3d9ToSpirvBridge::stats() const
{
    std::lock_guard<std::mutex> lock(m_mutex);
    D3d9BridgeStats s{};
    s.cacheHits = m_cacheHits;
    s.cacheMisses = m_cacheMisses;
    s.uniqueBytecodeCount = static_cast<uint64_t>(m_bytecodeCache.size());
    s.uniqueVariantCount = static_cast<uint64_t>(m_variantCache.size());
    s.baseModuleLoads = m_baseModuleLoads;
    s.unsupportedStageCount = m_unsupportedStageCount;
    s.malformedHeaderCount = m_malformedHeaderCount;
    return s;
}

D3d9ToSpirvBridge& getDefaultD3d9ToSpirvBridge()
{
    static D3d9ToSpirvBridge s_bridge;
    return s_bridge;
}

D3d9BridgeResult resolveD3d9ShaderToSpirv(
    const Gl08ShaderDesc& desc,
    const std::filesystem::path& overrideSpvDir)
{
    D3d9ToSpirvBridge& bridge = getDefaultD3d9ToSpirvBridge();
    if (!overrideSpvDir.empty())
    {
        bridge.setOverrideSpvDir(overrideSpvDir);
    }
    return bridge.translate(desc);
}

} // namespace swg::nextgen::gl08

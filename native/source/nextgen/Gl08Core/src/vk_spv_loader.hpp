#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace swg::nextgen::gl08
{

// Named kSpvMagic (not kSpirvMagicNumber) to avoid ODR/redefinition clashes
// if a translation unit also includes vk_pso_cache.hpp.
inline constexpr uint32_t kSpvMagic = 0x07230203u;
inline constexpr std::size_t kSpvHeaderBytes = 20u; // magic, version, generator, bound, schema
inline constexpr std::size_t kSpvDefaultMaxFileBytes = 16u * 1024u * 1024u;
inline constexpr std::string_view kSpvEnvVar = "SWG_GL08_SPV_DIR";
inline constexpr std::string_view kSpvDefaultDir = "compiled_spv";
inline constexpr std::string_view kSpvFallbackDir = "./shaders/spv";

enum class SpvShaderId : uint8_t
{
    // rt/ (7 shaders)
    RtDdgiTrace = 0,
    RtDdgiUpdate,
    RtReflections,
    RtRtao,
    RtShadows,
    SvgfAtrous,
    SvgfTemporal,

    // features/ (7 shaders)
    ClusteredCull,
    CullIndirect,
    FftOcean,
    FroxelFog,
    GpuParticles,
    HizBuild,
    VolumetricClouds,

    Count
};

inline constexpr std::size_t kSpvShaderCount = static_cast<std::size_t>(SpvShaderId::Count);

struct SpvShaderInfo
{
    SpvShaderId id = SpvShaderId::Count;
    std::string_view name;
    std::string_view subdir;
    std::string_view relativePath;
    std::string_view entryPoint;
    bool usesRayQuery = false;
    uint32_t pushConstantBytes = 0u;
};

inline constexpr std::array<SpvShaderInfo, kSpvShaderCount> kSpvShaders{{
    // rt/
    {SpvShaderId::RtDdgiTrace,      "rt/rt_ddgi_trace",            "rt",       "rt/rt_ddgi_trace.spv",            "main", true,   0u},
    {SpvShaderId::RtDdgiUpdate,     "rt/rt_ddgi_update",           "rt",       "rt/rt_ddgi_update.spv",           "main", false, 16u},
    {SpvShaderId::RtReflections,    "rt/rt_reflections",           "rt",       "rt/rt_reflections.spv",           "main", true,  24u},
    {SpvShaderId::RtRtao,           "rt/rt_rtao",                  "rt",       "rt/rt_rtao.spv",                  "main", true,  16u},
    {SpvShaderId::RtShadows,        "rt/rt_shadows",               "rt",       "rt/rt_shadows.spv",               "main", true,  16u},
    {SpvShaderId::SvgfAtrous,       "rt/svgf_atrous",              "rt",       "rt/svgf_atrous.spv",              "main", false, 32u},
    {SpvShaderId::SvgfTemporal,     "rt/svgf_temporal",            "rt",       "rt/svgf_temporal.spv",            "main", false, 32u},

    // features/
    {SpvShaderId::ClusteredCull,    "features/clustered_cull",     "features", "features/clustered_cull.spv",     "main", false, 16u},
    {SpvShaderId::CullIndirect,     "features/cull_indirect",      "features", "features/cull_indirect.spv",      "main", false,  0u},
    {SpvShaderId::FftOcean,         "features/fft_ocean",          "features", "features/fft_ocean.spv",          "main", false, 32u},
    {SpvShaderId::FroxelFog,        "features/froxel_fog",         "features", "features/froxel_fog.spv",         "main", false, 16u},
    {SpvShaderId::GpuParticles,     "features/gpu_particles",      "features", "features/gpu_particles.spv",      "main", false, 16u},
    {SpvShaderId::HizBuild,         "features/hiz_build",          "features", "features/hiz_build.spv",          "main", false, 32u},
    {SpvShaderId::VolumetricClouds, "features/volumetric_clouds",  "features", "features/volumetric_clouds.spv",  "main", false, 16u},
}};

inline constexpr SpvShaderInfo kInvalidSpvShaderInfo{};

constexpr std::size_t spvShaderCount() noexcept
{
    return kSpvShaderCount;
}

constexpr std::span<const SpvShaderInfo> allSpvShaders() noexcept
{
    return std::span<const SpvShaderInfo>(kSpvShaders.data(), kSpvShaders.size());
}

constexpr const SpvShaderInfo* tryGetSpvShaderInfo(SpvShaderId id) noexcept
{
    const std::size_t idx = static_cast<std::size_t>(id);
    if (idx >= kSpvShaderCount)
    {
        return nullptr;
    }
    return &kSpvShaders[idx];
}

constexpr const SpvShaderInfo& getSpvShaderInfo(SpvShaderId id) noexcept
{
    const SpvShaderInfo* info = tryGetSpvShaderInfo(id);
    return info != nullptr ? *info : kInvalidSpvShaderInfo;
}

constexpr std::string_view spvShaderName(SpvShaderId id) noexcept
{
    return getSpvShaderInfo(id).name;
}

constexpr std::string_view spvShaderRelativePath(SpvShaderId id) noexcept
{
    return getSpvShaderInfo(id).relativePath;
}

constexpr std::optional<SpvShaderId> findSpvShaderByName(std::string_view query) noexcept
{
    if (query.empty())
    {
        return std::nullopt;
    }

    for (const SpvShaderInfo& info : kSpvShaders)
    {
        if (query == info.name || query == info.relativePath)
        {
            return info.id;
        }
        const std::size_t slash = info.name.find('/');
        if (slash != std::string_view::npos && query == info.name.substr(slash + 1u))
        {
            return info.id;
        }
    }
    return std::nullopt;
}

enum class SpvLoadError : uint8_t
{
    None = 0,
    UnknownShader,
    NotFound,
    NotRegularFile,
    FileTooLarge,
    IoError,
    HeaderTooShort,
    UnalignedSize,
    InvalidMagic
};

struct SpvLoadResult
{
    bool ok = false;
    SpvLoadError errorCode = SpvLoadError::None;
    std::vector<uint32_t> words;
    std::filesystem::path resolvedPath;
    uint32_t spirvVersionRaw = 0u;
    std::string error;

    explicit operator bool() const noexcept { return ok; }
    std::size_t byteSize() const noexcept { return words.size() * sizeof(uint32_t); }
    uint32_t versionMajor() const noexcept { return (spirvVersionRaw >> 16u) & 0xFFu; }
    uint32_t versionMinor() const noexcept { return (spirvVersionRaw >> 8u) & 0xFFu; }
};

inline SpvLoadError validateSpirvBytes(const void* data, std::size_t byteSize, std::string* outError = nullptr)
{
    if (byteSize < kSpvHeaderBytes)
    {
        if (outError != nullptr)
        {
            *outError = "SPIR-V binary too small for 20-byte header (" + std::to_string(byteSize) + " bytes)";
        }
        return SpvLoadError::HeaderTooShort;
    }
    if ((byteSize % sizeof(uint32_t)) != 0u)
    {
        if (outError != nullptr)
        {
            *outError = "SPIR-V binary size is not 4-byte word-aligned (" + std::to_string(byteSize) + " bytes)";
        }
        return SpvLoadError::UnalignedSize;
    }
    if (data == nullptr)
    {
        if (outError != nullptr)
        {
            *outError = "SPIR-V data pointer is null";
        }
        return SpvLoadError::IoError;
    }

    uint32_t magic = 0u;
    std::memcpy(&magic, data, sizeof(magic));
    if (magic != kSpvMagic)
    {
        if (outError != nullptr)
        {
            *outError = "Invalid SPIR-V magic number (expected 0x07230203)";
        }
        return SpvLoadError::InvalidMagic;
    }

    return SpvLoadError::None;
}

inline std::optional<std::filesystem::path> getSpvEnvSearchDir()
{
#if defined(_MSC_VER)
    char* raw = nullptr;
    std::size_t len = 0u;
    if (_dupenv_s(&raw, &len, "SWG_GL08_SPV_DIR") != 0 || raw == nullptr)
    {
        return std::nullopt;
    }
    std::string value(raw);
    std::free(raw);
    if (value.empty())
    {
        return std::nullopt;
    }
    return std::filesystem::path(value);
#else
    const char* raw = std::getenv("SWG_GL08_SPV_DIR");
    if (raw == nullptr || raw[0] == '\0')
    {
        return std::nullopt;
    }
    return std::filesystem::path(raw);
#endif
}

inline std::vector<std::filesystem::path> getSpvSearchDirs(const std::filesystem::path& overrideDir = {})
{
    std::vector<std::filesystem::path> dirs;
    dirs.reserve(4u);

    if (!overrideDir.empty())
    {
        dirs.push_back(overrideDir);
    }
    if (auto envDir = getSpvEnvSearchDir(); envDir.has_value())
    {
        dirs.push_back(std::move(*envDir));
    }
    dirs.emplace_back(kSpvDefaultDir);
    dirs.emplace_back(kSpvFallbackDir);
    return dirs;
}

inline std::optional<std::filesystem::path> resolveSpvPath(
    std::string_view relativePath,
    const std::filesystem::path& overrideDir = {})
{
    if (relativePath.empty())
    {
        return std::nullopt;
    }

    const std::filesystem::path rel(relativePath);
    if (rel.is_absolute())
    {
        std::error_code ec;
        if (std::filesystem::is_regular_file(rel, ec) && !ec)
        {
            return rel;
        }
        return std::nullopt;
    }

    for (const std::filesystem::path& baseDir : getSpvSearchDirs(overrideDir))
    {
        const std::filesystem::path candidate = baseDir / rel;
        std::error_code ec;
        if (std::filesystem::is_regular_file(candidate, ec) && !ec)
        {
            return candidate;
        }
    }
    return std::nullopt;
}

inline SpvLoadResult loadSpvFile(
    const std::filesystem::path& path,
    std::size_t maxFileBytes = kSpvDefaultMaxFileBytes)
{
    SpvLoadResult result;
    result.resolvedPath = path;

    std::error_code ec;
    if (!std::filesystem::is_regular_file(path, ec) || ec)
    {
        result.errorCode = std::filesystem::exists(path, ec) && !ec
            ? SpvLoadError::NotRegularFile
            : SpvLoadError::NotFound;
        result.error = result.errorCode == SpvLoadError::NotRegularFile
            ? "SPIR-V path is not a regular file: " + path.string()
            : "SPIR-V file not found: " + path.string();
        return result;
    }

    const uintmax_t rawSize = std::filesystem::file_size(path, ec);
    if (ec)
    {
        result.errorCode = SpvLoadError::IoError;
        result.error = "Failed to query SPIR-V file size: " + path.string();
        return result;
    }
    if (rawSize > static_cast<uintmax_t>(maxFileBytes))
    {
        result.errorCode = SpvLoadError::FileTooLarge;
        result.error = "SPIR-V file exceeds max size limit: " + path.string();
        return result;
    }

    const std::size_t byteSize = static_cast<std::size_t>(rawSize);
    if (byteSize < kSpvHeaderBytes)
    {
        result.errorCode = SpvLoadError::HeaderTooShort;
        result.error = "SPIR-V file too small for 20-byte header (" + std::to_string(byteSize) + " bytes): " + path.string();
        return result;
    }
    if ((byteSize % sizeof(uint32_t)) != 0u)
    {
        result.errorCode = SpvLoadError::UnalignedSize;
        result.error = "SPIR-V file size is not 4-byte word-aligned (" + std::to_string(byteSize) + " bytes): " + path.string();
        return result;
    }

    std::ifstream file(path, std::ios::binary);
    if (!file.is_open())
    {
        result.errorCode = SpvLoadError::IoError;
        result.error = "Failed to open SPIR-V file: " + path.string();
        return result;
    }

    std::vector<uint32_t> words(byteSize / sizeof(uint32_t));
    file.read(reinterpret_cast<char*>(words.data()), static_cast<std::streamsize>(byteSize));
    if (!file || static_cast<std::size_t>(file.gcount()) != byteSize)
    {
        result.errorCode = SpvLoadError::IoError;
        result.error = "Failed to read full SPIR-V file: " + path.string();
        return result;
    }

    const SpvLoadError valErr = validateSpirvBytes(words.data(), byteSize, &result.error);
    if (valErr != SpvLoadError::None)
    {
        result.errorCode = valErr;
        result.error += ": " + path.string();
        return result;
    }

    result.spirvVersionRaw = words[1];
    result.words = std::move(words);
    result.ok = true;
    result.errorCode = SpvLoadError::None;
    return result;
}

inline SpvLoadResult loadSpvByRelativePath(
    std::string_view relativePath,
    const std::filesystem::path& overrideDir = {},
    std::size_t maxFileBytes = kSpvDefaultMaxFileBytes)
{
    const auto resolved = resolveSpvPath(relativePath, overrideDir);
    if (!resolved.has_value())
    {
        SpvLoadResult result;
        result.errorCode = SpvLoadError::NotFound;
        result.error = "SPIR-V shader not found in search paths: " + std::string(relativePath);
        return result;
    }
    return loadSpvFile(*resolved, maxFileBytes);
}

inline SpvLoadResult loadSpvShader(
    SpvShaderId id,
    const std::filesystem::path& overrideDir = {},
    std::size_t maxFileBytes = kSpvDefaultMaxFileBytes)
{
    const SpvShaderInfo* info = tryGetSpvShaderInfo(id);
    if (info == nullptr)
    {
        SpvLoadResult result;
        result.errorCode = SpvLoadError::UnknownShader;
        result.error = "Unknown SpvShaderId";
        return result;
    }
    return loadSpvByRelativePath(info->relativePath, overrideDir, maxFileBytes);
}

inline SpvLoadResult loadSpvShaderByName(
    std::string_view name,
    const std::filesystem::path& overrideDir = {},
    std::size_t maxFileBytes = kSpvDefaultMaxFileBytes)
{
    const auto id = findSpvShaderByName(name);
    if (!id.has_value())
    {
        SpvLoadResult result;
        result.errorCode = SpvLoadError::UnknownShader;
        result.error = "Unknown SPIR-V shader name: " + std::string(name);
        return result;
    }
    return loadSpvShader(*id, overrideDir, maxFileBytes);
}

inline std::array<SpvLoadResult, kSpvShaderCount> loadAllSpvShaders(
    const std::filesystem::path& overrideDir = {},
    std::size_t maxFileBytes = kSpvDefaultMaxFileBytes)
{
    std::array<SpvLoadResult, kSpvShaderCount> results;
    for (std::size_t i = 0u; i < kSpvShaderCount; ++i)
    {
        results[i] = loadSpvShader(static_cast<SpvShaderId>(i), overrideDir, maxFileBytes);
    }
    return results;
}

} // namespace swg::nextgen::gl08

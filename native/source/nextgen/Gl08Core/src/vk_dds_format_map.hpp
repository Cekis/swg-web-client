#ifndef SWG_NEXTGEN_GL08_VK_DDS_FORMAT_MAP_HPP
#define SWG_NEXTGEN_GL08_VK_DDS_FORMAT_MAP_HPP

// Zero-external-dependency, VK_NO_PROTOTYPES=1 safe C++20 helper mapping
// SWG D3D9 texture formats to Vulkan VkFormat values, with overflow-checked
// block-size / row-pitch / mip-byte calculations and safe VkBufferImageCopy
// staging-offset tables.

#include <vulkan/vulkan.h>

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <optional>
#include <span>
#include <string_view>
#include <vector>

namespace swg::nextgen::gl08
{

// ---------------------------------------------------------------------------
// DDS / D3D9 constants
// ---------------------------------------------------------------------------

inline constexpr uint32_t makeFourCc(char a, char b, char c, char d) noexcept
{
    return static_cast<uint32_t>(static_cast<uint8_t>(a)) |
           (static_cast<uint32_t>(static_cast<uint8_t>(b)) << 8u) |
           (static_cast<uint32_t>(static_cast<uint8_t>(c)) << 16u) |
           (static_cast<uint32_t>(static_cast<uint8_t>(d)) << 24u);
}

inline constexpr uint32_t kDdsMagic                    = makeFourCc('D', 'D', 'S', ' ');
inline constexpr std::size_t kDdsHeaderBytes         = 128u; // 4B magic + 124B DDS_HEADER
inline constexpr std::size_t kDdsDx10HeaderExtraBytes = 20u; // DDS_HEADER_DXT10

inline constexpr uint32_t kDdsPfAlphaPixels          = 0x00000001u;
inline constexpr uint32_t kDdsPfFourCc               = 0x00000004u;
inline constexpr uint32_t kDdsPfRgb                  = 0x00000040u;

inline constexpr uint32_t kDdsCaps2Cubemap           = 0x00000200u;
inline constexpr uint32_t kDdsCaps2CubemapAllFaces   = 0x0000FC00u;
inline constexpr uint32_t kDdsCaps2Volume            = 0x00200000u;

inline constexpr uint32_t kD3DFmtR8G8B8              = 20u;
inline constexpr uint32_t kD3DFmtA8R8G8B8            = 21u;
inline constexpr uint32_t kD3DFmtA16B16G16R16F       = 113u;
inline constexpr uint32_t kD3DFmtA32B32G32R32F       = 116u;

inline constexpr uint32_t kFourCcDxt1                = makeFourCc('D', 'X', 'T', '1');
inline constexpr uint32_t kFourCcDxt3                = makeFourCc('D', 'X', 'T', '3');
inline constexpr uint32_t kFourCcDxt5                = makeFourCc('D', 'X', 'T', '5');
inline constexpr uint32_t kFourCcIntz                = makeFourCc('I', 'N', 'T', 'Z');
inline constexpr uint32_t kFourCcDx10                = makeFourCc('D', 'X', '1', '0');

inline constexpr uint64_t kDefaultStagingOffsetAlignment = 16u;
inline constexpr uint32_t kMaxSupportedMipLevels         = 32u;

// ---------------------------------------------------------------------------
// Overflow-checked arithmetic helpers
// ---------------------------------------------------------------------------

constexpr bool checkedMul(uint64_t a, uint64_t b, uint64_t& out) noexcept
{
    if (a == 0u || b == 0u)
    {
        out = 0u;
        return true;
    }
    if (a > (std::numeric_limits<uint64_t>::max)() / b)
    {
        return false;
    }
    out = a * b;
    return true;
}

constexpr bool checkedAdd(uint64_t a, uint64_t b, uint64_t& out) noexcept
{
    if (a > (std::numeric_limits<uint64_t>::max)() - b)
    {
        return false;
    }
    out = a + b;
    return true;
}

constexpr uint64_t gcdU64(uint64_t a, uint64_t b) noexcept
{
    while (b != 0u)
    {
        const uint64_t r = a % b;
        a = b;
        b = r;
    }
    return a;
}

constexpr bool checkedLcmU64(uint64_t a, uint64_t b, uint64_t& out) noexcept
{
    if (a == 0u || b == 0u)
    {
        out = 0u;
        return true;
    }
    const uint64_t g = gcdU64(a, b);
    return checkedMul(a / g, b, out);
}

constexpr bool checkedAlignUp(uint64_t value, uint64_t alignment, uint64_t& out) noexcept
{
    if (alignment == 0u)
    {
        return false;
    }
    if (alignment == 1u)
    {
        out = value;
        return true;
    }
    const uint64_t rem = value % alignment;
    if (rem == 0u)
    {
        out = value;
        return true;
    }
    return checkedAdd(value, alignment - rem, out);
}

// ---------------------------------------------------------------------------
// SWG D3D9 texture format table
// ---------------------------------------------------------------------------

enum class SwgD3D9Format : uint32_t
{
    Unknown = 0,
    Dxt1,
    Dxt3,
    Dxt5,
    A8R8G8B8,
    R8G8B8,
    Fp16,
    Fp32,
    Intz,
    Count
};

inline constexpr std::size_t kSwgD3D9FormatCount = static_cast<std::size_t>(SwgD3D9Format::Count);

struct VkDdsFormatInfo
{
    SwgD3D9Format format                 = SwgD3D9Format::Unknown;
    std::string_view name                = "UNKNOWN";
    uint32_t d3d9Format                  = 0u;
    uint32_t fourCc                      = 0u;
    VkFormat vkFormat                    = VK_FORMAT_UNDEFINED;
    VkFormat vkFormatSrgb                = VK_FORMAT_UNDEFINED;
    VkFormat vkFormatFallback            = VK_FORMAT_UNDEFINED;
    VkImageAspectFlags aspectMask        = VK_IMAGE_ASPECT_NONE;
    uint32_t blockWidth                  = 0u;
    uint32_t blockHeight                 = 0u;
    uint32_t blockBytes                  = 0u;
    uint32_t bitsPerTexel                = 0u;
    uint32_t minBufferCopyAlignment      = 0u; // satisfies both blockBytes and Vulkan 4B depth/safe alignment
    bool isCompressed                    = false;
    bool isDepthStencil                  = false;
    bool isFloatingPoint                 = false;
    bool hasAlpha                        = false;
    bool requiresCpuExpandForOptimalSample = false;

    constexpr bool isValid() const noexcept
    {
        return format != SwgD3D9Format::Unknown &&
               vkFormat != VK_FORMAT_UNDEFINED &&
               blockWidth > 0u &&
               blockHeight > 0u &&
               blockBytes > 0u;
    }
};

// D3D9 little-endian memory layouts:
// - D3DFMT_A8R8G8B8 (masks R=00FF0000 G=0000FF00 B=000000FF A=FF000000) -> bytes [B,G,R,A] = VK_FORMAT_B8G8R8A8_UNORM
// - D3DFMT_R8G8B8   (masks R=00FF0000 G=0000FF00 B=000000FF)            -> bytes [B,G,R]   = VK_FORMAT_B8G8R8_UNORM
//   (most desktop GPUs do not support 24-bit optimal sampled images; vkFormatFallback = VK_FORMAT_B8G8R8A8_UNORM)
// - D3DFMT_A16B16G16R16F (SWG TF_ABGR_16F) -> VK_FORMAT_R16G16B16A16_SFLOAT (8B/texel)
// - D3DFMT_A32B32G32R32F (SWG TF_ABGR_32F) -> VK_FORMAT_R32G32B32A32_SFLOAT (16B/texel)
// - INTZ -> VK_FORMAT_D24_UNORM_S8_UINT (4B/texel, fallback VK_FORMAT_D32_SFLOAT_S8_UINT for GPUs without D24S8)
inline constexpr std::array<VkDdsFormatInfo, kSwgD3D9FormatCount> kSwgD3D9Formats{{
    {
        SwgD3D9Format::Unknown, "UNKNOWN", 0u, 0u,
        VK_FORMAT_UNDEFINED, VK_FORMAT_UNDEFINED, VK_FORMAT_UNDEFINED,
        VK_IMAGE_ASPECT_NONE,
        0u, 0u, 0u, 0u, 0u,
        false, false, false, false, false
    },
    {
        SwgD3D9Format::Dxt1, "DXT1", kFourCcDxt1, kFourCcDxt1,
        VK_FORMAT_BC1_RGBA_UNORM_BLOCK, VK_FORMAT_BC1_RGBA_SRGB_BLOCK, VK_FORMAT_BC1_RGBA_UNORM_BLOCK,
        VK_IMAGE_ASPECT_COLOR_BIT,
        4u, 4u, 8u, 4u, 8u,
        true, false, false, true, false
    },
    {
        SwgD3D9Format::Dxt3, "DXT3", kFourCcDxt3, kFourCcDxt3,
        VK_FORMAT_BC2_UNORM_BLOCK, VK_FORMAT_BC2_SRGB_BLOCK, VK_FORMAT_BC2_UNORM_BLOCK,
        VK_IMAGE_ASPECT_COLOR_BIT,
        4u, 4u, 16u, 8u, 16u,
        true, false, false, true, false
    },
    {
        SwgD3D9Format::Dxt5, "DXT5", kFourCcDxt5, kFourCcDxt5,
        VK_FORMAT_BC3_UNORM_BLOCK, VK_FORMAT_BC3_SRGB_BLOCK, VK_FORMAT_BC3_UNORM_BLOCK,
        VK_IMAGE_ASPECT_COLOR_BIT,
        4u, 4u, 16u, 8u, 16u,
        true, false, false, true, false
    },
    {
        SwgD3D9Format::A8R8G8B8, "A8R8G8B8", kD3DFmtA8R8G8B8, 0u,
        VK_FORMAT_B8G8R8A8_UNORM, VK_FORMAT_B8G8R8A8_SRGB, VK_FORMAT_B8G8R8A8_UNORM,
        VK_IMAGE_ASPECT_COLOR_BIT,
        1u, 1u, 4u, 32u, 4u,
        false, false, false, true, false
    },
    {
        SwgD3D9Format::R8G8B8, "R8G8B8", kD3DFmtR8G8B8, 0u,
        VK_FORMAT_B8G8R8_UNORM, VK_FORMAT_B8G8R8_SRGB, VK_FORMAT_B8G8R8A8_UNORM,
        VK_IMAGE_ASPECT_COLOR_BIT,
        1u, 1u, 3u, 24u, 12u,
        false, false, false, false, true
    },
    {
        SwgD3D9Format::Fp16, "FP16", kD3DFmtA16B16G16R16F, kD3DFmtA16B16G16R16F,
        VK_FORMAT_R16G16B16A16_SFLOAT, VK_FORMAT_UNDEFINED, VK_FORMAT_R16G16B16A16_SFLOAT,
        VK_IMAGE_ASPECT_COLOR_BIT,
        1u, 1u, 8u, 64u, 8u,
        false, false, true, true, false
    },
    {
        SwgD3D9Format::Fp32, "FP32", kD3DFmtA32B32G32R32F, kD3DFmtA32B32G32R32F,
        VK_FORMAT_R32G32B32A32_SFLOAT, VK_FORMAT_UNDEFINED, VK_FORMAT_R32G32B32A32_SFLOAT,
        VK_IMAGE_ASPECT_COLOR_BIT,
        1u, 1u, 16u, 128u, 16u,
        false, false, true, true, false
    },
    {
        SwgD3D9Format::Intz, "INTZ", kFourCcIntz, kFourCcIntz,
        VK_FORMAT_D24_UNORM_S8_UINT, VK_FORMAT_UNDEFINED, VK_FORMAT_D32_SFLOAT_S8_UINT,
        VK_IMAGE_ASPECT_DEPTH_BIT | VK_IMAGE_ASPECT_STENCIL_BIT,
        1u, 1u, 4u, 32u, 4u,
        false, true, false, false, false
    },
}};

constexpr std::span<const VkDdsFormatInfo> allSwgD3D9Formats() noexcept
{
    return std::span<const VkDdsFormatInfo>(kSwgD3D9Formats.data(), kSwgD3D9Formats.size());
}

constexpr const VkDdsFormatInfo* tryGetDdsFormatInfo(SwgD3D9Format fmt) noexcept
{
    const std::size_t idx = static_cast<std::size_t>(fmt);
    if (idx >= kSwgD3D9FormatCount)
    {
        return nullptr;
    }
    return &kSwgD3D9Formats[idx];
}

constexpr const VkDdsFormatInfo& getDdsFormatInfo(SwgD3D9Format fmt) noexcept
{
    const VkDdsFormatInfo* info = tryGetDdsFormatInfo(fmt);
    return info != nullptr ? *info : kSwgD3D9Formats[0];
}

constexpr VkFormat ddsFormatToVkFormat(SwgD3D9Format fmt, bool srgb = false) noexcept
{
    const VkDdsFormatInfo& info = getDdsFormatInfo(fmt);
    if (srgb && info.vkFormatSrgb != VK_FORMAT_UNDEFINED)
    {
        return info.vkFormatSrgb;
    }
    return info.vkFormat;
}

constexpr SwgD3D9Format ddsFormatFromFourCc(uint32_t fourCc) noexcept
{
    switch (fourCc)
    {
    case kFourCcDxt1:          return SwgD3D9Format::Dxt1;
    case kFourCcDxt3:          return SwgD3D9Format::Dxt3;
    case kFourCcDxt5:          return SwgD3D9Format::Dxt5;
    case kFourCcIntz:          return SwgD3D9Format::Intz;
    case kD3DFmtA16B16G16R16F: return SwgD3D9Format::Fp16;
    case kD3DFmtA32B32G32R32F: return SwgD3D9Format::Fp32;
    default:                   return SwgD3D9Format::Unknown;
    }
}

constexpr SwgD3D9Format ddsFormatFromD3D9Format(uint32_t d3d9Fmt) noexcept
{
    switch (d3d9Fmt)
    {
    case kD3DFmtA8R8G8B8:      return SwgD3D9Format::A8R8G8B8;
    case kD3DFmtR8G8B8:        return SwgD3D9Format::R8G8B8;
    case kD3DFmtA16B16G16R16F: return SwgD3D9Format::Fp16;
    case kD3DFmtA32B32G32R32F: return SwgD3D9Format::Fp32;
    case kFourCcDxt1:          return SwgD3D9Format::Dxt1;
    case kFourCcDxt3:          return SwgD3D9Format::Dxt3;
    case kFourCcDxt5:          return SwgD3D9Format::Dxt5;
    case kFourCcIntz:          return SwgD3D9Format::Intz;
    default:                   return SwgD3D9Format::Unknown;
    }
}

constexpr SwgD3D9Format ddsFormatFromPixelFormat(
    uint32_t pfFlags,
    uint32_t fourCc,
    uint32_t rgbBitCount,
    uint32_t rMask,
    uint32_t gMask,
    uint32_t bMask,
    uint32_t aMask) noexcept
{
    if ((pfFlags & kDdsPfFourCc) != 0u)
    {
        return ddsFormatFromFourCc(fourCc);
    }
    if ((pfFlags & kDdsPfRgb) != 0u)
    {
        if (rgbBitCount == 32u &&
            rMask == 0x00FF0000u &&
            gMask == 0x0000FF00u &&
            bMask == 0x000000FFu &&
            ((pfFlags & kDdsPfAlphaPixels) == 0u || aMask == 0xFF000000u))
        {
            return (aMask == 0xFF000000u) ? SwgD3D9Format::A8R8G8B8 : SwgD3D9Format::Unknown;
        }
        if (rgbBitCount == 24u &&
            rMask == 0x00FF0000u &&
            gMask == 0x0000FF00u &&
            bMask == 0x000000FFu &&
            aMask == 0x00000000u)
        {
            return SwgD3D9Format::R8G8B8;
        }
    }
    return SwgD3D9Format::Unknown;
}

constexpr SwgD3D9Format ddsFormatFromName(std::string_view name) noexcept
{
    if (name == "DXT1" || name == "dxt1" || name == "BC1") return SwgD3D9Format::Dxt1;
    if (name == "DXT3" || name == "dxt3" || name == "BC2") return SwgD3D9Format::Dxt3;
    if (name == "DXT5" || name == "dxt5" || name == "BC3") return SwgD3D9Format::Dxt5;
    if (name == "A8R8G8B8" || name == "a8r8g8b8" || name == "BGRA8") return SwgD3D9Format::A8R8G8B8;
    if (name == "R8G8B8" || name == "r8g8b8" || name == "BGR8") return SwgD3D9Format::R8G8B8;
    if (name == "FP16" || name == "fp16" || name == "A16B16G16R16F" || name == "ABGR_16F") return SwgD3D9Format::Fp16;
    if (name == "FP32" || name == "fp32" || name == "A32B32G32R32F" || name == "ABGR_32F") return SwgD3D9Format::Fp32;
    if (name == "INTZ" || name == "intz") return SwgD3D9Format::Intz;
    return SwgD3D9Format::Unknown;
}

// ---------------------------------------------------------------------------
// Minimal zero-UB little-endian DDS header parser
// ---------------------------------------------------------------------------

struct VkDdsHeaderSummary
{
    SwgD3D9Format format       = SwgD3D9Format::Unknown;
    uint32_t width             = 0u;
    uint32_t height            = 0u;
    uint32_t depth             = 1u;
    uint32_t mipLevels         = 1u;
    uint32_t arrayLayers       = 1u;
    uint32_t headerPitchOrSize = 0u;
    uint32_t pfFlags           = 0u;
    uint32_t fourCc            = 0u;
    uint32_t rgbBitCount       = 0u;
    uint32_t rMask             = 0u;
    uint32_t gMask             = 0u;
    uint32_t bMask             = 0u;
    uint32_t aMask             = 0u;
    std::size_t payloadOffset  = kDdsHeaderBytes;
    bool isCubemap             = false;
    bool isVolume              = false;
    bool hasDx10Header         = false;
};

namespace detail
{

constexpr uint32_t readU32Le(std::span<const uint8_t> bytes, std::size_t offset) noexcept
{
    return static_cast<uint32_t>(bytes[offset]) |
           (static_cast<uint32_t>(bytes[offset + 1u]) << 8u) |
           (static_cast<uint32_t>(bytes[offset + 2u]) << 16u) |
           (static_cast<uint32_t>(bytes[offset + 3u]) << 24u);
}

constexpr uint32_t popcountU32(uint32_t v) noexcept
{
    uint32_t c = 0u;
    while (v != 0u)
    {
        v &= (v - 1u);
        ++c;
    }
    return c;
}

} // namespace detail

inline std::optional<VkDdsHeaderSummary> parseDdsHeader(std::span<const uint8_t> bytes) noexcept
{
    if (bytes.size() < kDdsHeaderBytes)
    {
        return std::nullopt;
    }
    if (detail::readU32Le(bytes, 0u) != kDdsMagic)
    {
        return std::nullopt;
    }
    if (detail::readU32Le(bytes, 4u) != 124u || detail::readU32Le(bytes, 76u) != 32u)
    {
        return std::nullopt;
    }

    VkDdsHeaderSummary hdr{};
    hdr.height            = detail::readU32Le(bytes, 12u);
    hdr.width             = detail::readU32Le(bytes, 16u);
    hdr.headerPitchOrSize = detail::readU32Le(bytes, 20u);
    const uint32_t rawDepth = detail::readU32Le(bytes, 24u);
    const uint32_t rawMips  = detail::readU32Le(bytes, 28u);
    hdr.pfFlags           = detail::readU32Le(bytes, 80u);
    hdr.fourCc            = detail::readU32Le(bytes, 84u);
    hdr.rgbBitCount       = detail::readU32Le(bytes, 88u);
    hdr.rMask             = detail::readU32Le(bytes, 92u);
    hdr.gMask             = detail::readU32Le(bytes, 96u);
    hdr.bMask             = detail::readU32Le(bytes, 100u);
    hdr.aMask             = detail::readU32Le(bytes, 104u);
    const uint32_t caps2  = detail::readU32Le(bytes, 112u);

    if (hdr.width == 0u || hdr.height == 0u)
    {
        return std::nullopt;
    }

    hdr.isVolume  = (caps2 & kDdsCaps2Volume) != 0u && rawDepth > 1u;
    hdr.depth     = hdr.isVolume ? rawDepth : 1u;
    hdr.mipLevels = (rawMips > 0u) ? rawMips : 1u;

    if ((caps2 & kDdsCaps2Cubemap) != 0u)
    {
        hdr.isCubemap = true;
        const uint32_t faceBits = (caps2 & kDdsCaps2CubemapAllFaces) >> 10u;
        const uint32_t faces = detail::popcountU32(faceBits);
        hdr.arrayLayers = (faces > 0u) ? faces : 6u;
    }
    else
    {
        hdr.arrayLayers = 1u;
    }

    if ((hdr.pfFlags & kDdsPfFourCc) != 0u && hdr.fourCc == kFourCcDx10)
    {
        hdr.hasDx10Header = true;
        hdr.payloadOffset = kDdsHeaderBytes + kDdsDx10HeaderExtraBytes;
        if (bytes.size() < hdr.payloadOffset)
        {
            return std::nullopt;
        }
        const uint32_t dxgiFormat = detail::readU32Le(bytes, 128u);
        const uint32_t arraySize  = detail::readU32Le(bytes, 140u);
        if (!hdr.isCubemap && arraySize > 1u)
        {
            hdr.arrayLayers = arraySize;
        }
        // Minimal DXGI_FORMAT mapping for our 8 supported formats
        switch (dxgiFormat)
        {
        case 71u: case 72u: hdr.format = SwgD3D9Format::Dxt1; break;      // BC1_UNORM(_SRGB)
        case 74u: case 75u: hdr.format = SwgD3D9Format::Dxt3; break;      // BC2_UNORM(_SRGB)
        case 77u: case 78u: hdr.format = SwgD3D9Format::Dxt5; break;      // BC3_UNORM(_SRGB)
        case 87u: case 91u: hdr.format = SwgD3D9Format::A8R8G8B8; break;  // B8G8R8A8_UNORM(_SRGB)
        case 10u:           hdr.format = SwgD3D9Format::Fp16; break;      // R16G16B16A16_FLOAT
        case 2u:            hdr.format = SwgD3D9Format::Fp32; break;      // R32G32B32A32_FLOAT
        case 45u:           hdr.format = SwgD3D9Format::Intz; break;      // D24_UNORM_S8_UINT
        default:            hdr.format = SwgD3D9Format::Unknown; break;
        }
        return hdr;
    }

    hdr.payloadOffset = kDdsHeaderBytes;
    hdr.format = ddsFormatFromPixelFormat(
        hdr.pfFlags, hdr.fourCc, hdr.rgbBitCount, hdr.rMask, hdr.gMask, hdr.bMask, hdr.aMask);
    return hdr;
}

// ---------------------------------------------------------------------------
// Mip layout & safe staging-copy offset tables
// ---------------------------------------------------------------------------

struct VkDdsMipLevelLayout
{
    uint32_t mipLevel       = 0u;
    uint32_t width          = 0u;
    uint32_t height         = 0u;
    uint32_t depth          = 0u;
    uint64_t blocksX        = 0u;
    uint64_t blocksY        = 0u;
    uint64_t rowPitchBytes  = 0u;
    uint64_t slicePitchBytes = 0u;
    uint64_t mipBytes       = 0u;
    uint64_t ddsOffset      = 0u; // packed offset relative to start of pixel payload
    uint64_t stagingOffset  = 0u; // aligned offset within Vulkan staging buffer
};

struct VkDdsStagingCopyEntry
{
    uint32_t mipLevel       = 0u;
    uint32_t arrayLayer     = 0u;
    uint32_t width          = 0u;
    uint32_t height         = 0u;
    uint32_t depth          = 0u;
    uint64_t rowPitchBytes  = 0u;
    uint64_t slicePitchBytes = 0u;
    uint64_t byteSize       = 0u;
    uint64_t ddsOffset      = 0u;
    uint64_t stagingOffset  = 0u;

    constexpr VkBufferImageCopy toVkBufferImageCopy(VkImageAspectFlags aspectMask) const noexcept
    {
        VkBufferImageCopy region{};
        region.bufferOffset                    = stagingOffset;
        region.bufferRowLength                 = 0u; // tightly packed ceil(width / blockW)
        region.bufferImageHeight               = 0u; // tightly packed ceil(height / blockH)
        region.imageSubresource.aspectMask     = aspectMask;
        region.imageSubresource.mipLevel       = mipLevel;
        region.imageSubresource.baseArrayLayer = arrayLayer;
        region.imageSubresource.layerCount     = 1u;
        region.imageOffset                     = {0, 0, 0};
        region.imageExtent                     = {width, height, depth};
        return region;
    }
};

struct VkDdsStagingCopyTable
{
    SwgD3D9Format format                 = SwgD3D9Format::Unknown;
    VkFormat vkFormat                    = VK_FORMAT_UNDEFINED;
    VkImageAspectFlags aspectMask        = VK_IMAGE_ASPECT_NONE;
    uint32_t baseWidth                   = 0u;
    uint32_t baseHeight                  = 0u;
    uint32_t baseDepth                   = 1u;
    uint32_t mipLevels                   = 0u;
    uint32_t arrayLayers                 = 0u;
    uint64_t offsetAlignment             = 0u;
    uint64_t totalPackedBytes            = 0u;
    uint64_t totalStagingBytes           = 0u;
    std::vector<VkDdsStagingCopyEntry> entries;

    std::vector<VkBufferImageCopy> toVkBufferImageCopies() const
    {
        std::vector<VkBufferImageCopy> copies;
        copies.reserve(entries.size());
        for (const VkDdsStagingCopyEntry& entry : entries)
        {
            copies.push_back(entry.toVkBufferImageCopy(aspectMask));
        }
        return copies;
    }

    bool validate(uint64_t availablePayloadBytes) const noexcept
    {
        if (entries.empty() || offsetAlignment == 0u)
        {
            return false;
        }
        if (totalPackedBytes > availablePayloadBytes)
        {
            return false;
        }
        for (const VkDdsStagingCopyEntry& e : entries)
        {
            if (e.width == 0u || e.height == 0u || e.depth == 0u || e.byteSize == 0u)
            {
                return false;
            }
            if ((e.stagingOffset % offsetAlignment) != 0u)
            {
                return false;
            }
            uint64_t packedEnd = 0u;
            uint64_t stagingEnd = 0u;
            if (!checkedAdd(e.ddsOffset, e.byteSize, packedEnd) || packedEnd > totalPackedBytes)
            {
                return false;
            }
            if (!checkedAdd(e.stagingOffset, e.byteSize, stagingEnd) || stagingEnd > totalStagingBytes)
            {
                return false;
            }
        }
        return true;
    }
};

struct VkDdsMipCalc
{
    static constexpr uint32_t mipExtent(uint32_t baseExtent, uint32_t mipLevel) noexcept
    {
        if (baseExtent == 0u)
        {
            return 0u;
        }
        if (mipLevel >= 32u)
        {
            return 1u;
        }
        const uint32_t shifted = baseExtent >> mipLevel;
        return shifted > 0u ? shifted : 1u;
    }

    static constexpr uint32_t maxMipLevels(
        uint32_t width,
        uint32_t height,
        uint32_t depth = 1u) noexcept
    {
        if (width == 0u || height == 0u || depth == 0u)
        {
            return 0u;
        }
        uint32_t maxDim = (std::max)({width, height, depth});
        uint32_t levels = 1u;
        while (maxDim > 1u)
        {
            maxDim >>= 1u;
            ++levels;
        }
        return levels;
    }

    static constexpr uint64_t calcBlockCount(uint32_t extent, uint32_t blockDim) noexcept
    {
        if (extent == 0u || blockDim == 0u)
        {
            return 0u;
        }
        return (static_cast<uint64_t>(extent) + static_cast<uint64_t>(blockDim) - 1u) /
               static_cast<uint64_t>(blockDim);
    }

    static constexpr bool calcSafeCopyAlignment(
        const VkDdsFormatInfo& info,
        uint64_t requestedAlignment,
        uint64_t& outAlignment) noexcept
    {
        if (!info.isValid())
        {
            return false;
        }
        const uint64_t minAlign = static_cast<uint64_t>(info.minBufferCopyAlignment);
        if (requestedAlignment == 0u)
        {
            outAlignment = minAlign;
            return true;
        }
        return checkedLcmU64(minAlign, requestedAlignment, outAlignment);
    }

    static constexpr bool calcMipLayout(
        const VkDdsFormatInfo& info,
        uint32_t baseWidth,
        uint32_t baseHeight,
        uint32_t baseDepth,
        uint32_t mipLevel,
        VkDdsMipLevelLayout& out) noexcept
    {
        if (!info.isValid() || baseWidth == 0u || baseHeight == 0u || baseDepth == 0u)
        {
            return false;
        }

        const uint32_t w = mipExtent(baseWidth, mipLevel);
        const uint32_t h = mipExtent(baseHeight, mipLevel);
        const uint32_t d = mipExtent(baseDepth, mipLevel);

        const uint64_t bx = calcBlockCount(w, info.blockWidth);
        const uint64_t by = calcBlockCount(h, info.blockHeight);

        uint64_t rowPitch = 0u;
        uint64_t slicePitch = 0u;
        uint64_t mipBytes = 0u;

        if (!checkedMul(bx, static_cast<uint64_t>(info.blockBytes), rowPitch) ||
            !checkedMul(rowPitch, by, slicePitch) ||
            !checkedMul(slicePitch, static_cast<uint64_t>(d), mipBytes))
        {
            return false;
        }

        out.mipLevel        = mipLevel;
        out.width           = w;
        out.height          = h;
        out.depth           = d;
        out.blocksX         = bx;
        out.blocksY         = by;
        out.rowPitchBytes   = rowPitch;
        out.slicePitchBytes = slicePitch;
        out.mipBytes        = mipBytes;
        out.ddsOffset       = 0u;
        out.stagingOffset   = 0u;
        return true;
    }

    static constexpr bool calcMipLayout(
        SwgD3D9Format fmt,
        uint32_t baseWidth,
        uint32_t baseHeight,
        uint32_t mipLevel,
        VkDdsMipLevelLayout& out,
        uint32_t baseDepth = 1u) noexcept
    {
        return calcMipLayout(getDdsFormatInfo(fmt), baseWidth, baseHeight, baseDepth, mipLevel, out);
    }

    static constexpr std::optional<uint64_t> calcRowPitchBytes(
        SwgD3D9Format fmt,
        uint32_t width) noexcept
    {
        const VkDdsFormatInfo& info = getDdsFormatInfo(fmt);
        if (!info.isValid() || width == 0u)
        {
            return std::nullopt;
        }
        uint64_t rowPitch = 0u;
        if (!checkedMul(calcBlockCount(width, info.blockWidth), static_cast<uint64_t>(info.blockBytes), rowPitch))
        {
            return std::nullopt;
        }
        return rowPitch;
    }

    static constexpr std::optional<uint64_t> calcSlicePitchBytes(
        SwgD3D9Format fmt,
        uint32_t width,
        uint32_t height) noexcept
    {
        VkDdsMipLevelLayout layout{};
        if (!calcMipLayout(getDdsFormatInfo(fmt), width, height, 1u, 0u, layout))
        {
            return std::nullopt;
        }
        return layout.slicePitchBytes;
    }

    static constexpr std::optional<uint64_t> calcMipBytes(
        SwgD3D9Format fmt,
        uint32_t baseWidth,
        uint32_t baseHeight,
        uint32_t mipLevel,
        uint32_t baseDepth = 1u) noexcept
    {
        VkDdsMipLevelLayout layout{};
        if (!calcMipLayout(getDdsFormatInfo(fmt), baseWidth, baseHeight, baseDepth, mipLevel, layout))
        {
            return std::nullopt;
        }
        return layout.mipBytes;
    }

    static constexpr std::optional<uint64_t> calcTotalPackedBytes(
        SwgD3D9Format fmt,
        uint32_t baseWidth,
        uint32_t baseHeight,
        uint32_t mipLevels,
        uint32_t baseDepth = 1u,
        uint32_t arrayLayers = 1u) noexcept
    {
        const VkDdsFormatInfo& info = getDdsFormatInfo(fmt);
        if (!info.isValid() || baseWidth == 0u || baseHeight == 0u ||
            baseDepth == 0u || mipLevels == 0u || arrayLayers == 0u)
        {
            return std::nullopt;
        }
        const uint32_t maxLevels = maxMipLevels(baseWidth, baseHeight, baseDepth);
        if (mipLevels > maxLevels || mipLevels > kMaxSupportedMipLevels)
        {
            return std::nullopt;
        }

        uint64_t perLayer = 0u;
        for (uint32_t mip = 0u; mip < mipLevels; ++mip)
        {
            VkDdsMipLevelLayout layout{};
            if (!calcMipLayout(info, baseWidth, baseHeight, baseDepth, mip, layout))
            {
                return std::nullopt;
            }
            if (!checkedAdd(perLayer, layout.mipBytes, perLayer))
            {
                return std::nullopt;
            }
        }

        uint64_t total = 0u;
        if (!checkedMul(perLayer, static_cast<uint64_t>(arrayLayers), total))
        {
            return std::nullopt;
        }
        return total;
    }

    static inline std::optional<std::vector<VkDdsMipLevelLayout>> buildMipChain(
        SwgD3D9Format fmt,
        uint32_t baseWidth,
        uint32_t baseHeight,
        uint32_t mipLevels,
        uint32_t baseDepth = 1u,
        uint64_t stagingAlignment = kDefaultStagingOffsetAlignment)
    {
        const VkDdsFormatInfo& info = getDdsFormatInfo(fmt);
        if (!info.isValid() || baseWidth == 0u || baseHeight == 0u ||
            baseDepth == 0u || mipLevels == 0u)
        {
            return std::nullopt;
        }
        const uint32_t maxLevels = maxMipLevels(baseWidth, baseHeight, baseDepth);
        if (mipLevels > maxLevels || mipLevels > kMaxSupportedMipLevels)
        {
            return std::nullopt;
        }

        uint64_t effectiveAlign = 0u;
        if (!calcSafeCopyAlignment(info, stagingAlignment, effectiveAlign))
        {
            return std::nullopt;
        }

        std::vector<VkDdsMipLevelLayout> chain;
        chain.reserve(mipLevels);

        uint64_t ddsCursor = 0u;
        uint64_t stagingCursor = 0u;
        for (uint32_t mip = 0u; mip < mipLevels; ++mip)
        {
            VkDdsMipLevelLayout layout{};
            if (!calcMipLayout(info, baseWidth, baseHeight, baseDepth, mip, layout))
            {
                return std::nullopt;
            }
            uint64_t alignedStaging = 0u;
            if (!checkedAlignUp(stagingCursor, effectiveAlign, alignedStaging))
            {
                return std::nullopt;
            }
            layout.ddsOffset     = ddsCursor;
            layout.stagingOffset = alignedStaging;

            if (!checkedAdd(ddsCursor, layout.mipBytes, ddsCursor) ||
                !checkedAdd(alignedStaging, layout.mipBytes, stagingCursor))
            {
                return std::nullopt;
            }
            chain.push_back(layout);
        }
        return chain;
    }

    static inline std::optional<VkDdsStagingCopyTable> buildStagingCopyTable(
        SwgD3D9Format fmt,
        uint32_t baseWidth,
        uint32_t baseHeight,
        uint32_t mipLevels,
        uint32_t baseDepth = 1u,
        uint32_t arrayLayers = 1u,
        uint64_t stagingAlignment = kDefaultStagingOffsetAlignment)
    {
        const VkDdsFormatInfo& info = getDdsFormatInfo(fmt);
        if (!info.isValid() || baseWidth == 0u || baseHeight == 0u ||
            baseDepth == 0u || mipLevels == 0u || arrayLayers == 0u)
        {
            return std::nullopt;
        }
        const uint32_t maxLevels = maxMipLevels(baseWidth, baseHeight, baseDepth);
        if (mipLevels > maxLevels || mipLevels > kMaxSupportedMipLevels)
        {
            return std::nullopt;
        }

        uint64_t effectiveAlign = 0u;
        if (!calcSafeCopyAlignment(info, stagingAlignment, effectiveAlign))
        {
            return std::nullopt;
        }

        uint64_t entryCount = 0u;
        if (!checkedMul(static_cast<uint64_t>(arrayLayers), static_cast<uint64_t>(mipLevels), entryCount) ||
            entryCount > (std::numeric_limits<std::size_t>::max)())
        {
            return std::nullopt;
        }

        VkDdsStagingCopyTable table{};
        table.format          = info.format;
        table.vkFormat        = info.vkFormat;
        table.aspectMask      = info.aspectMask;
        table.baseWidth       = baseWidth;
        table.baseHeight      = baseHeight;
        table.baseDepth       = baseDepth;
        table.mipLevels       = mipLevels;
        table.arrayLayers     = arrayLayers;
        table.offsetAlignment = effectiveAlign;
        table.entries.reserve(static_cast<std::size_t>(entryCount));

        // DDS stores faces/layers sequentially, each containing its full mip chain.
        uint64_t ddsCursor = 0u;
        uint64_t stagingCursor = 0u;
        for (uint32_t layer = 0u; layer < arrayLayers; ++layer)
        {
            for (uint32_t mip = 0u; mip < mipLevels; ++mip)
            {
                VkDdsMipLevelLayout layout{};
                if (!calcMipLayout(info, baseWidth, baseHeight, baseDepth, mip, layout))
                {
                    return std::nullopt;
                }
                uint64_t alignedStaging = 0u;
                if (!checkedAlignUp(stagingCursor, effectiveAlign, alignedStaging))
                {
                    return std::nullopt;
                }

                VkDdsStagingCopyEntry entry{};
                entry.mipLevel        = mip;
                entry.arrayLayer      = layer;
                entry.width           = layout.width;
                entry.height          = layout.height;
                entry.depth           = layout.depth;
                entry.rowPitchBytes   = layout.rowPitchBytes;
                entry.slicePitchBytes = layout.slicePitchBytes;
                entry.byteSize        = layout.mipBytes;
                entry.ddsOffset       = ddsCursor;
                entry.stagingOffset   = alignedStaging;

                if (!checkedAdd(ddsCursor, layout.mipBytes, ddsCursor) ||
                    !checkedAdd(alignedStaging, layout.mipBytes, stagingCursor))
                {
                    return std::nullopt;
                }
                table.entries.push_back(entry);
            }
        }

        table.totalPackedBytes  = ddsCursor;
        table.totalStagingBytes = stagingCursor;
        return table;
    }

    static inline std::optional<VkDdsStagingCopyTable> buildStagingCopyTableFromHeader(
        const VkDdsHeaderSummary& header,
        uint64_t stagingAlignment = kDefaultStagingOffsetAlignment)
    {
        return buildStagingCopyTable(
            header.format,
            header.width,
            header.height,
            header.mipLevels,
            header.depth,
            header.arrayLayers,
            stagingAlignment);
    }
};

} // namespace swg::nextgen::gl08

#endif // SWG_NEXTGEN_GL08_VK_DDS_FORMAT_MAP_HPP

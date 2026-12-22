// ======================================================================
//
// vk_rt_accel.cpp
//
// Implementation of Persistent Static BLAS Cache, Dynamic BLAS Ring,
// VK_EXT_opacity_micromap Builder, and Per-Frame TLAS Builder.
//
// ======================================================================

#include "vk_rt_accel.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <limits>

namespace swg::nextgen::gl08::rt {

// ----------------------------------------------------------------------
// CPU Topology Conversion (strip/fan -> list with restart & degeneracy)
// ----------------------------------------------------------------------

void convertToTriangleList(
    const void* indexData,
    uint32_t indexCount,
    RtIndexFormat indexFormat,
    RtTopology topology,
    bool enablePrimitiveRestart,
    std::vector<uint32_t>& outTriangleList)
{
    outTriangleList.clear();
    if (indexData == nullptr || indexCount < 3 || indexFormat == RtIndexFormat::None) {
        return;
    }

    const uint32_t restartVal = (indexFormat == RtIndexFormat::Uint16) ? 0xFFFFu : 0xFFFFFFFFu;
    const auto readIdx = [&](uint32_t i) -> uint32_t {
        if (indexFormat == RtIndexFormat::Uint16) {
            return static_cast<const uint16_t*>(indexData)[i];
        }
        return static_cast<const uint32_t*>(indexData)[i];
    };

    if (topology == RtTopology::TriangleList) {
        const uint32_t triCount = indexCount / 3u;
        outTriangleList.reserve(static_cast<size_t>(triCount) * 3u);
        for (uint32_t t = 0; t < triCount; ++t) {
            const uint32_t i0 = readIdx(t * 3u + 0u);
            const uint32_t i1 = readIdx(t * 3u + 1u);
            const uint32_t i2 = readIdx(t * 3u + 2u);
            if (enablePrimitiveRestart && (i0 == restartVal || i1 == restartVal || i2 == restartVal)) {
                continue;
            }
            if (i0 == i1 || i1 == i2 || i0 == i2) {
                continue;
            }
            outTriangleList.push_back(i0);
            outTriangleList.push_back(i1);
            outTriangleList.push_back(i2);
        }
        return;
    }

    if (topology == RtTopology::TriangleStrip) {
        outTriangleList.reserve(static_cast<size_t>(indexCount - 2u) * 3u);
        uint32_t runLength = 0;
        uint32_t v0 = 0, v1 = 0;
        for (uint32_t i = 0; i < indexCount; ++i) {
            const uint32_t idx = readIdx(i);
            if (enablePrimitiveRestart && idx == restartVal) {
                runLength = 0;
                continue;
            }
            if (runLength == 0) {
                v0 = idx;
                runLength = 1;
            } else if (runLength == 1) {
                v1 = idx;
                runLength = 2;
            } else {
                const uint32_t v2 = idx;
                // Skip degenerate strip stitching triangles
                if (v0 != v1 && v1 != v2 && v0 != v2) {
                    const bool odd = ((runLength - 2u) & 1u) != 0u;
                    if (!odd) {
                        outTriangleList.push_back(v0);
                        outTriangleList.push_back(v1);
                        outTriangleList.push_back(v2);
                    } else {
                        outTriangleList.push_back(v1);
                        outTriangleList.push_back(v0);
                        outTriangleList.push_back(v2);
                    }
                }
                v0 = v1;
                v1 = v2;
                ++runLength;
            }
        }
        return;
    }

    if (topology == RtTopology::TriangleFan) {
        outTriangleList.reserve(static_cast<size_t>(indexCount - 2u) * 3u);
        uint32_t runLength = 0;
        uint32_t hub = 0, prev = 0;
        for (uint32_t i = 0; i < indexCount; ++i) {
            const uint32_t idx = readIdx(i);
            if (enablePrimitiveRestart && idx == restartVal) {
                runLength = 0;
                continue;
            }
            if (runLength == 0) {
                hub = idx;
                runLength = 1;
            } else if (runLength == 1) {
                prev = idx;
                runLength = 2;
            } else {
                const uint32_t cur = idx;
                if (hub != prev && prev != cur && hub != cur) {
                    outTriangleList.push_back(hub);
                    outTriangleList.push_back(prev);
                    outTriangleList.push_back(cur);
                }
                prev = cur;
                ++runLength;
            }
        }
    }
}

namespace {

[[nodiscard]] float sampleAlphaCpu(const OmmTextureViewCpu& tex, float u, float v) noexcept {
    if (tex.pixels == nullptr || tex.width == 0 || tex.height == 0 || tex.bytesPerPixel == 0) {
        return 1.0f;
    }
    if (tex.wrapU) {
        u -= std::floor(u);
    } else {
        u = std::clamp(u, 0.0f, 1.0f);
    }
    if (tex.wrapV) {
        v -= std::floor(v);
    } else {
        v = std::clamp(v, 0.0f, 1.0f);
    }

    const uint32_t x = std::min(tex.width - 1u, static_cast<uint32_t>(u * static_cast<float>(tex.width)));
    const uint32_t y = std::min(tex.height - 1u, static_cast<uint32_t>(v * static_cast<float>(tex.height)));
    const uint32_t stride = (tex.rowStrideBytes > 0) ? tex.rowStrideBytes : (tex.width * tex.bytesPerPixel);
    const uint32_t alphaOff = (tex.bytesPerPixel == 1u) ? 0u : std::min(tex.alphaByteOffset, tex.bytesPerPixel - 1u);
    const uint8_t a = tex.pixels[static_cast<size_t>(y) * stride + static_cast<size_t>(x) * tex.bytesPerPixel + alphaOff];
    return static_cast<float>(a) / 255.0f;
}

[[nodiscard]] bool invertAffine3x4(const Mat4& m, float out[12]) noexcept {
    const float a00 = m.m[0], a01 = m.m[4], a02 = m.m[8],  tx = m.m[12];
    const float a10 = m.m[1], a11 = m.m[5], a12 = m.m[9],  ty = m.m[13];
    const float a20 = m.m[2], a21 = m.m[6], a22 = m.m[10], tz = m.m[14];

    const float det = a00 * (a11 * a22 - a12 * a21) -
                      a01 * (a10 * a22 - a12 * a20) +
                      a02 * (a10 * a21 - a11 * a20);
    if (std::fabs(det) < 1e-8f) {
        return false;
    }
    const float invDet = 1.0f / det;

    const float r00 = (a11 * a22 - a12 * a21) * invDet;
    const float r01 = (a02 * a21 - a01 * a22) * invDet;
    const float r02 = (a01 * a12 - a02 * a11) * invDet;

    const float r10 = (a12 * a20 - a10 * a22) * invDet;
    const float r11 = (a00 * a22 - a02 * a20) * invDet;
    const float r12 = (a02 * a10 - a00 * a12) * invDet;

    const float r20 = (a10 * a21 - a11 * a20) * invDet;
    const float r21 = (a01 * a20 - a00 * a21) * invDet;
    const float r22 = (a00 * a11 - a01 * a10) * invDet;

    out[0] = r00; out[1] = r01; out[2]  = r02; out[3]  = -(r00 * tx + r01 * ty + r02 * tz);
    out[4] = r10; out[5] = r11; out[6]  = r12; out[7]  = -(r10 * tx + r11 * ty + r12 * tz);
    out[8] = r20; out[9] = r21; out[10] = r22; out[11] = -(r20 * tx + r21 * ty + r22 * tz);
    return true;
}

void writeRowMajor3x4(const Mat4& m, float out[12]) noexcept {
    out[0] = m.m[0]; out[1] = m.m[4]; out[2]  = m.m[8];  out[3]  = m.m[12];
    out[4] = m.m[1]; out[5] = m.m[5]; out[6]  = m.m[9];  out[7]  = m.m[13];
    out[8] = m.m[2]; out[9] = m.m[6]; out[10] = m.m[10]; out[11] = m.m[14];
}

void packBit(std::vector<uint8_t>& buf, size_t bitOffset, uint32_t bitCount, uint8_t value) noexcept {
    const size_t byteIdx = bitOffset >> 3u;
    const uint32_t shift = static_cast<uint32_t>(bitOffset & 7u);
    const uint8_t mask = static_cast<uint8_t>((1u << bitCount) - 1u);
    buf[byteIdx] = static_cast<uint8_t>((buf[byteIdx] & ~(mask << shift)) | ((value & mask) << shift));
}

[[nodiscard]] bool hasCompactionDispatch(const VkRtDispatch& d) noexcept {
    return d.vkCreateQueryPool != nullptr &&
           d.vkDestroyQueryPool != nullptr &&
           d.vkGetQueryPoolResults != nullptr &&
           d.vkCmdResetQueryPool != nullptr &&
           d.vkCmdWriteAccelerationStructuresPropertiesKHR != nullptr &&
           d.vkCmdCopyAccelerationStructureKHR != nullptr &&
           d.vkCreateAccelerationStructureKHR != nullptr &&
           d.vkDestroyAccelerationStructureKHR != nullptr &&
           d.vkGetAccelerationStructureDeviceAddressKHR != nullptr;
}

} // namespace

// ----------------------------------------------------------------------
// OpacityMicromapBuilder (VK_EXT_opacity_micromap)
// ----------------------------------------------------------------------

OpacityMicromapBuilder::~OpacityMicromapBuilder() {
    destroy();
}

bool OpacityMicromapBuilder::init(const VkRtDispatch* dispatch, VkDeviceSize scratchBudgetBytes) {
    destroy();
    m_dispatch = dispatch;
    if (!isSupported()) {
        return false;
    }
    const VkResult res = createGpuBuffer(
        *m_dispatch,
        scratchBudgetBytes,
        VK_BUFFER_USAGE_STORAGE_BUFFER_BIT | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
        VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT,
        true,
        m_scratchBuffer,
        "OMM_Scratch");
    if (res != VK_SUCCESS) {
        m_dispatch = nullptr;
        return false;
    }
    m_scratchOffset = 0;
    return true;
}

void OpacityMicromapBuilder::destroy() {
    if (m_dispatch != nullptr && m_dispatch->isValid()) {
        for (auto& [k, entry] : m_cache) {
            if (entry.micromap != VK_NULL_HANDLE && m_dispatch->vkDestroyMicromapEXT != nullptr) {
                m_dispatch->vkDestroyMicromapEXT(m_dispatch->device, entry.micromap, nullptr);
            }
            destroyGpuBuffer(*m_dispatch, entry.micromapBuffer);
            destroyGpuBuffer(*m_dispatch, entry.indexBuffer);
        }
        for (auto& r : m_retired) {
            if (r.micromap != VK_NULL_HANDLE && m_dispatch->vkDestroyMicromapEXT != nullptr) {
                m_dispatch->vkDestroyMicromapEXT(m_dispatch->device, r.micromap, nullptr);
            }
            destroyGpuBuffer(*m_dispatch, r.micromapBuffer);
            destroyGpuBuffer(*m_dispatch, r.indexBuffer);
        }
        for (auto& st : m_pendingStaging) {
            destroyGpuBuffer(*m_dispatch, st.buf);
        }
        destroyGpuBuffer(*m_dispatch, m_scratchBuffer);
    }
    m_cache.clear();
    m_retired.clear();
    m_pendingStaging.clear();
    m_totalBytes = 0;
    m_scratchOffset = 0;
    m_currentFrame = 0;
    m_dispatch = nullptr;
}

void OpacityMicromapBuilder::flushRetired(uint64_t frameIndex) {
    if (m_dispatch == nullptr || !m_dispatch->isValid() || frameIndex < kDefaultFramesInFlight) {
        return;
    }
    const uint64_t safeCutoff = frameIndex - kDefaultFramesInFlight;
    auto stIt = std::remove_if(m_pendingStaging.begin(), m_pendingStaging.end(), [&](PendingStaging& st) {
        if (st.frameIndex <= safeCutoff) {
            destroyGpuBuffer(*m_dispatch, st.buf);
            return true;
        }
        return false;
    });
    m_pendingStaging.erase(stIt, m_pendingStaging.end());

    auto retIt = std::remove_if(m_retired.begin(), m_retired.end(), [&](RetiredMicromap& r) {
        if (r.retireFrame <= safeCutoff) {
            if (r.micromap != VK_NULL_HANDLE && m_dispatch->vkDestroyMicromapEXT != nullptr) {
                m_dispatch->vkDestroyMicromapEXT(m_dispatch->device, r.micromap, nullptr);
            }
            destroyGpuBuffer(*m_dispatch, r.micromapBuffer);
            destroyGpuBuffer(*m_dispatch, r.indexBuffer);
            return true;
        }
        return false;
    });
    m_retired.erase(retIt, m_retired.end());
}

VkDeviceSize OpacityMicromapBuilder::allocScratch(VkDeviceSize size, VkDeviceSize alignment) {
    const VkDeviceSize aligned = alignUpVk(m_scratchOffset, std::max<VkDeviceSize>(256, alignment));
    if (aligned + size > m_scratchBuffer.size) {
        m_scratchOffset = 0;
        if (size > m_scratchBuffer.size) {
            return std::numeric_limits<VkDeviceSize>::max();
        }
        m_scratchOffset = size;
        return 0;
    }
    m_scratchOffset = aligned + size;
    return aligned;
}

void OpacityMicromapBuilder::microTriangleBarycentric(
    uint32_t microTriIndex,
    uint32_t subdivisionLevel,
    float& outBaryU,
    float& outBaryV) noexcept
{
    // Hierarchical bird-curve decoding matching VK_EXT_opacity_micromap spec
    // Section "Micro-triangle Barycentric Coordinates".
    uint32_t x = 0;
    uint32_t y = 0;
    bool flip = false;
    for (uint32_t lvl = 0; lvl < subdivisionLevel; ++lvl) {
        const uint32_t code = (microTriIndex >> (lvl * 2u)) & 0x3u;
        const uint32_t half = 1u << lvl;
        switch (code) {
            case 0u:
                // Bottom-left sub-triangle
                break;
            case 1u:
                // Center inverted sub-triangle
                x = half - 1u - x;
                y = half - 1u - y;
                x += half;
                flip = !flip;
                break;
            case 2u:
                // Top sub-triangle
                y += half;
                break;
            case 3u:
                // Bottom-right sub-triangle
                x += half;
                break;
        }
    }
    const uint32_t gridN = 1u << subdivisionLevel;
    const float invN = 1.0f / static_cast<float>(gridN);
    // Offset toward triangle centroid (1/3, 1/3) or inverted (2/3, 2/3)
    const float c = flip ? (2.0f / 3.0f) : (1.0f / 3.0f);
    outBaryU = (static_cast<float>(x) + c) * invN;
    outBaryV = (static_cast<float>(y) + c) * invN;
    const float sum = outBaryU + outBaryV;
    if (sum > 1.0f) {
        outBaryU /= sum;
        outBaryV /= sum;
    }
}

const OmmEntry* OpacityMicromapBuilder::find(const OmmKey& key) const {
    const auto it = m_cache.find(key);
    return (it != m_cache.end()) ? &it->second : nullptr;
}

void OpacityMicromapBuilder::evictOlderThan(uint64_t minFrameToKeep) {
    if (m_dispatch == nullptr) {
        return;
    }
    for (auto it = m_cache.begin(); it != m_cache.end(); ) {
        if (it->second.lastUsedFrame < minFrameToKeep) {
            const uint64_t retireFrame = std::max(m_currentFrame, it->second.lastUsedFrame);
            m_retired.push_back({ retireFrame, it->second.micromap, it->second.micromapBuffer, it->second.indexBuffer });
            m_totalBytes = (m_totalBytes > it->second.allocatedBytes) ? (m_totalBytes - it->second.allocatedBytes) : 0;
            it = m_cache.erase(it);
        } else {
            ++it;
        }
    }
    flushRetired(m_currentFrame);
}

const OmmEntry* OpacityMicromapBuilder::getOrBuild(
    VkCommandBuffer cmd,
    uint64_t frameIndex,
    const OmmBuildRequest& req)
{
    if (!isSupported() || req.texture.pixels == nullptr || req.uvs.empty() || req.triIndices.size() < 3) {
        return nullptr;
    }

    m_currentFrame = std::max(m_currentFrame, frameIndex);
    flushRetired(frameIndex);

    if (const auto it = m_cache.find(req.key); it != m_cache.end()) {
        it->second.lastUsedFrame = frameIndex;
        return &it->second;
    }

    const uint32_t maxLevel = std::max<uint32_t>(1u, m_dispatch->caps.maxMicromapSubdivisionLevel);
    const uint32_t level = std::min(req.key.subdivisionLevel, maxLevel);
    const uint32_t microTriCount = 1u << (level * 2u);
    const uint32_t bitsPerMicroTri = (req.key.format == OmmFormat::TwoState) ? 1u : 2u;
    const uint32_t bytesPerTri = (microTriCount * bitsPerMicroTri + 7u) / 8u;
    const uint32_t triCount = static_cast<uint32_t>(req.triIndices.size() / 3u);

    std::vector<uint8_t> packedData(static_cast<size_t>(triCount) * bytesPerTri, 0u);
    std::vector<VkMicromapTriangleEXT> triDescs(triCount);
    std::vector<uint32_t> triIndexMap(triCount);

    for (uint32_t t = 0; t < triCount; ++t) {
        const uint32_t i0 = req.triIndices[t * 3u + 0u];
        const uint32_t i1 = req.triIndices[t * 3u + 1u];
        const uint32_t i2 = req.triIndices[t * 3u + 2u];
        if (i0 >= req.uvs.size() || i1 >= req.uvs.size() || i2 >= req.uvs.size()) {
            return nullptr;
        }
        const Vec2 uv0 = req.uvs[i0];
        const Vec2 uv1 = req.uvs[i1];
        const Vec2 uv2 = req.uvs[i2];
        const size_t baseBit = static_cast<size_t>(t) * bytesPerTri * 8u;

        for (uint32_t m = 0; m < microTriCount; ++m) {
            float bu = 0.0f, bv = 0.0f;
            microTriangleBarycentric(m, level, bu, bv);
            const float bw = 1.0f - bu - bv;

            // Sample 3 sub-corners + center conservatively to prevent thin foliage cutout holes.
            const float uC = uv0.x * bw + uv1.x * bu + uv2.x * bv;
            const float vC = uv0.y * bw + uv1.y * bu + uv2.y * bv;
            const float aC = sampleAlphaCpu(req.texture, uC, vC);

            uint8_t state = kOmmStateOpaque;
            if (req.key.format == OmmFormat::TwoState) {
                state = (aC >= req.alphaRef) ? kOmmStateOpaque : kOmmStateTransparent;
            } else {
                const float eps = 0.08f;
                if (aC >= req.alphaRef + eps) {
                    state = kOmmStateOpaque;
                } else if (aC <= req.alphaRef - eps) {
                    state = kOmmStateTransparent;
                } else {
                    state = (aC >= req.alphaRef) ? kOmmStateUnknownOpaque : kOmmStateUnknownTransparent;
                }
            }
            packBit(packedData, baseBit + static_cast<size_t>(m) * bitsPerMicroTri, bitsPerMicroTri, state);
        }

        triDescs[t].dataOffset = t * bytesPerTri;
        triDescs[t].subdivisionLevel = static_cast<uint16_t>(level);
        triDescs[t].format = static_cast<uint16_t>(req.key.format);
        triIndexMap[t] = t;
    }

    VkMicromapUsageEXT usage{};
    usage.count = triCount;
    usage.subdivisionLevel = level;
    usage.format = static_cast<uint32_t>(req.key.format);

    VkMicromapBuildInfoEXT buildInfo{};
    buildInfo.sType = VK_STRUCTURE_TYPE_MICROMAP_BUILD_INFO_EXT;
    buildInfo.type = VK_MICROMAP_TYPE_OPACITY_MICROMAP_EXT;
    buildInfo.flags = VK_BUILD_MICROMAP_PREFER_FAST_TRACE_BIT_EXT;
    buildInfo.mode = VK_BUILD_MICROMAP_MODE_BUILD_EXT;
    buildInfo.usageCountsCount = 1;
    buildInfo.pUsageCounts = &usage;

    VkMicromapBuildSizesInfoEXT sizeInfo{};
    sizeInfo.sType = VK_STRUCTURE_TYPE_MICROMAP_BUILD_SIZES_INFO_EXT;
    m_dispatch->vkGetMicromapBuildSizesEXT(
        m_dispatch->device,
        VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR,
        &buildInfo,
        &sizeInfo);

    const VkDeviceSize scratchOff = allocScratch(sizeInfo.buildScratchSize, 256);
    if (scratchOff == std::numeric_limits<VkDeviceSize>::max()) {
        return nullptr;
    }

    // Upload data + triangle descriptor staging buffers
    GpuBuffer dataBuf{};
    GpuBuffer triBuf{};
    if (createGpuBuffer(
            *m_dispatch,
            packedData.size(),
            VK_BUFFER_USAGE_MICROMAP_BUILD_INPUT_READ_ONLY_BIT_EXT | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
            VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
            true, dataBuf, "OMM_DataStaging") != VK_SUCCESS ||
        createGpuBuffer(
            *m_dispatch,
            triDescs.size() * sizeof(VkMicromapTriangleEXT),
            VK_BUFFER_USAGE_MICROMAP_BUILD_INPUT_READ_ONLY_BIT_EXT | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
            VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
            true, triBuf, "OMM_TriStaging") != VK_SUCCESS)
    {
        destroyGpuBuffer(*m_dispatch, dataBuf);
        destroyGpuBuffer(*m_dispatch, triBuf);
        return nullptr;
    }
    std::memcpy(dataBuf.mapped, packedData.data(), packedData.size());
    std::memcpy(triBuf.mapped, triDescs.data(), triDescs.size() * sizeof(VkMicromapTriangleEXT));

    OmmEntry entry{};
    entry.key = req.key;
    entry.triangleCount = triCount;
    entry.subdivisionLevel = level;
    entry.format = req.key.format;
    entry.lastUsedFrame = frameIndex;

    if (createGpuBuffer(
            *m_dispatch,
            sizeInfo.micromapSize,
            VK_BUFFER_USAGE_MICROMAP_STORAGE_BIT_EXT | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
            VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT,
            true, entry.micromapBuffer, "OMM_Storage") != VK_SUCCESS ||
        createGpuBuffer(
            *m_dispatch,
            triIndexMap.size() * sizeof(uint32_t),
            VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
            VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
            true, entry.indexBuffer, "OMM_IndexMap") != VK_SUCCESS)
    {
        destroyGpuBuffer(*m_dispatch, dataBuf);
        destroyGpuBuffer(*m_dispatch, triBuf);
        destroyGpuBuffer(*m_dispatch, entry.micromapBuffer);
        destroyGpuBuffer(*m_dispatch, entry.indexBuffer);
        return nullptr;
    }
    std::memcpy(entry.indexBuffer.mapped, triIndexMap.data(), triIndexMap.size() * sizeof(uint32_t));

    VkMicromapCreateInfoEXT mci{};
    mci.sType = VK_STRUCTURE_TYPE_MICROMAP_CREATE_INFO_EXT;
    mci.buffer = entry.micromapBuffer.buffer;
    mci.offset = 0;
    mci.size = sizeInfo.micromapSize;
    mci.type = VK_MICROMAP_TYPE_OPACITY_MICROMAP_EXT;

    if (m_dispatch->vkCreateMicromapEXT(m_dispatch->device, &mci, nullptr, &entry.micromap) != VK_SUCCESS) {
        destroyGpuBuffer(*m_dispatch, dataBuf);
        destroyGpuBuffer(*m_dispatch, triBuf);
        destroyGpuBuffer(*m_dispatch, entry.micromapBuffer);
        destroyGpuBuffer(*m_dispatch, entry.indexBuffer);
        return nullptr;
    }

    buildInfo.dstMicromap = entry.micromap;
    buildInfo.data.deviceAddress = dataBuf.deviceAddress;
    buildInfo.triangleArray.deviceAddress = triBuf.deviceAddress;
    buildInfo.triangleArrayStride = sizeof(VkMicromapTriangleEXT);
    buildInfo.scratchData.deviceAddress = m_scratchBuffer.deviceAddress + scratchOff;

    m_dispatch->vkCmdBuildMicromapsEXT(cmd, 1, &buildInfo);
    insertMemoryBarrier(
        *m_dispatch,
        cmd,
        VK_PIPELINE_STAGE_2_MICROMAP_BUILD_BIT_EXT,
        VK_ACCESS_2_MICROMAP_WRITE_BIT_EXT,
        VK_PIPELINE_STAGE_2_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
        VK_ACCESS_2_MICROMAP_READ_BIT_EXT);

    entry.allocatedBytes = sizeInfo.micromapSize + entry.indexBuffer.size;
    m_totalBytes += entry.allocatedBytes;
    m_pendingStaging.push_back({ frameIndex, dataBuf });
    m_pendingStaging.push_back({ frameIndex, triBuf });

    auto [it, inserted] = m_cache.emplace(req.key, std::move(entry));
    (void)inserted;
    return &it->second;
}

// ----------------------------------------------------------------------
// StaticBlasCache
// ----------------------------------------------------------------------

StaticBlasCache::~StaticBlasCache() {
    destroy();
}

bool StaticBlasCache::init(
    const VkRtDispatch* dispatch,
    VkDeviceSize vramBudgetBytes,
    VkDeviceSize scratchPoolBytes,
    uint32_t maxPendingCompactions)
{
    destroy();
    if (dispatch == nullptr || !dispatch->caps.isHardwareRtReady()) {
        return false;
    }
    m_dispatch = dispatch;
    m_vramBudgetBytes = vramBudgetBytes;
    m_maxPendingCompactions = std::max<uint32_t>(16u, maxPendingCompactions);

    const VkResult res = createGpuBuffer(
        *m_dispatch,
        scratchPoolBytes,
        VK_BUFFER_USAGE_STORAGE_BUFFER_BIT | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
        VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT,
        true,
        m_scratchPool,
        "StaticBLAS_ScratchPool");
    if (res != VK_SUCCESS) {
        m_dispatch = nullptr;
        return false;
    }

    if (hasCompactionDispatch(*m_dispatch)) {
        VkQueryPoolCreateInfo qpci{};
        qpci.sType = VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO;
        qpci.queryType = VK_QUERY_TYPE_ACCELERATION_STRUCTURE_COMPACTED_SIZE_KHR;
        qpci.queryCount = m_maxPendingCompactions;
        if (m_dispatch->vkCreateQueryPool(m_dispatch->device, &qpci, nullptr, &m_compactionQueryPool) == VK_SUCCESS) {
            m_freeQuerySlots.reserve(m_maxPendingCompactions);
            for (uint32_t i = m_maxPendingCompactions; i > 0; --i) {
                m_freeQuerySlots.push_back(i - 1u);
            }
        } else {
            m_dispatch->logWarn("StaticBlasCache: failed to create compaction query pool; BLAS compaction disabled.");
        }
    } else {
        m_dispatch->logWarn("StaticBlasCache: missing Vulkan dispatch entry point(s) for BLAS compaction; compaction disabled.");
    }
    return true;
}

bool StaticBlasCache::canCompactBlas() const noexcept {
    return m_compactionQueryPool != VK_NULL_HANDLE &&
           m_dispatch != nullptr &&
           hasCompactionDispatch(*m_dispatch);
}

bool StaticBlasCache::tryCompactEntry(
    VkCommandBuffer cmd,
    uint64_t frameIndex,
    StaticBlasEntry& entry,
    uint64_t compactedSize)
{
    if (cmd == VK_NULL_HANDLE || !canCompactBlas() || entry.compacted || !entry.blas.valid()) {
        return false;
    }

    const VkDeviceSize oldBytes = entry.asBuffer.size;
    char logBuf[256];

    if (compactedSize == 0) {
        std::snprintf(
            logBuf, sizeof(logBuf),
            "StaticBlasCache: compaction query returned 0 bytes (orig=%llu B, vb=0x%llx, ib=0x%llx); keeping original BLAS.",
            static_cast<unsigned long long>(oldBytes),
            static_cast<unsigned long long>(entry.key.vbHandle),
            static_cast<unsigned long long>(entry.key.ibHandle));
        m_dispatch->logInfo(logBuf);
        return false;
    }

    if (compactedSize >= oldBytes) {
        std::snprintf(
            logBuf, sizeof(logBuf),
            "StaticBlasCache: BLAS did not shrink (orig=%llu B, compacted=%llu B, vb=0x%llx, ib=0x%llx); keeping original BLAS.",
            static_cast<unsigned long long>(oldBytes),
            static_cast<unsigned long long>(compactedSize),
            static_cast<unsigned long long>(entry.key.vbHandle),
            static_cast<unsigned long long>(entry.key.ibHandle));
        m_dispatch->logInfo(logBuf);
        return false;
    }

    GpuBuffer compactBuf{};
    if (createGpuBuffer(
            *m_dispatch,
            compactedSize,
            VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_STORAGE_BIT_KHR | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
            VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT,
            true,
            compactBuf,
            "StaticBLAS_Compacted") != VK_SUCCESS)
    {
        std::snprintf(
            logBuf, sizeof(logBuf),
            "StaticBlasCache: failed to allocate compacted BLAS buffer (%llu B vs orig=%llu B); keeping original BLAS.",
            static_cast<unsigned long long>(compactedSize),
            static_cast<unsigned long long>(oldBytes));
        m_dispatch->logWarn(logBuf);
        return false;
    }

    VkAccelerationStructureCreateInfoKHR asci{};
    asci.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_CREATE_INFO_KHR;
    asci.buffer = compactBuf.buffer;
    asci.offset = 0;
    asci.size = compactedSize;
    asci.type = VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR;

    VkAccelerationStructureKHR compactAs = VK_NULL_HANDLE;
    if (m_dispatch->vkCreateAccelerationStructureKHR(m_dispatch->device, &asci, nullptr, &compactAs) != VK_SUCCESS) {
        destroyGpuBuffer(*m_dispatch, compactBuf);
        std::snprintf(
            logBuf, sizeof(logBuf),
            "StaticBlasCache: vkCreateAccelerationStructureKHR failed for compacted BLAS (%llu B vs orig=%llu B); keeping original BLAS.",
            static_cast<unsigned long long>(compactedSize),
            static_cast<unsigned long long>(oldBytes));
        m_dispatch->logWarn(logBuf);
        return false;
    }

    VkAccelerationStructureDeviceAddressInfoKHR dai{};
    dai.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_DEVICE_ADDRESS_INFO_KHR;
    dai.accelerationStructure = compactAs;
    const VkDeviceAddress compactAddr =
        m_dispatch->vkGetAccelerationStructureDeviceAddressKHR(m_dispatch->device, &dai);
    if (compactAddr == 0) {
        m_dispatch->vkDestroyAccelerationStructureKHR(m_dispatch->device, compactAs, nullptr);
        destroyGpuBuffer(*m_dispatch, compactBuf);
        m_dispatch->logWarn("StaticBlasCache: compacted BLAS returned null device address; keeping original BLAS.");
        return false;
    }

    VkCopyAccelerationStructureInfoKHR copyInfo{};
    copyInfo.sType = VK_STRUCTURE_TYPE_COPY_ACCELERATION_STRUCTURE_INFO_KHR;
    copyInfo.src = entry.blas.handle;
    copyInfo.dst = compactAs;
    copyInfo.mode = VK_COPY_ACCELERATION_STRUCTURE_MODE_COMPACT_KHR;
    m_dispatch->vkCmdCopyAccelerationStructureKHR(cmd, &copyInfo);

    m_retired.push_back({ frameIndex, entry.blas.handle, entry.asBuffer });

    const VkDeviceSize savedBytes = oldBytes - compactedSize;
    entry.blas.handle = compactAs;
    entry.blas.deviceAddress = compactAddr;
    entry.asBuffer = compactBuf;
    entry.allocatedBytes = (entry.allocatedBytes > savedBytes) ? (entry.allocatedBytes - savedBytes) : 0;
    m_usedBytes = (m_usedBytes > savedBytes) ? (m_usedBytes - savedBytes) : 0;
    entry.compacted = true;
    entry.compactionQuerySlot = UINT32_MAX;
    ++m_totalCompactions;
    m_totalBytesSaved += savedBytes;

    const double savedPct = (oldBytes > 0)
        ? (100.0 * static_cast<double>(savedBytes) / static_cast<double>(oldBytes))
        : 0.0;
    std::snprintf(
        logBuf, sizeof(logBuf),
        "StaticBlasCache: compacted BLAS (orig=%llu B -> compacted=%llu B, saved=%llu B [%.1f%%], vb=0x%llx, ib=0x%llx).",
        static_cast<unsigned long long>(oldBytes),
        static_cast<unsigned long long>(compactedSize),
        static_cast<unsigned long long>(savedBytes),
        savedPct,
        static_cast<unsigned long long>(entry.key.vbHandle),
        static_cast<unsigned long long>(entry.key.ibHandle));
    m_dispatch->logInfo(logBuf);
    return true;
}

void StaticBlasCache::destroy() {
    if (m_dispatch != nullptr && m_dispatch->isValid()) {
        clear();
        for (auto& r : m_retired) {
            if (r.as != VK_NULL_HANDLE && m_dispatch->vkDestroyAccelerationStructureKHR != nullptr) {
                m_dispatch->vkDestroyAccelerationStructureKHR(m_dispatch->device, r.as, nullptr);
            }
            destroyGpuBuffer(*m_dispatch, r.buf);
        }
        if (m_compactionQueryPool != VK_NULL_HANDLE && m_dispatch->vkDestroyQueryPool != nullptr) {
            m_dispatch->vkDestroyQueryPool(m_dispatch->device, m_compactionQueryPool, nullptr);
        }
        destroyGpuBuffer(*m_dispatch, m_scratchPool);
    }
    m_retired.clear();
    m_pendingCompactions.clear();
    m_freeQuerySlots.clear();
    m_compactionQueryPool = VK_NULL_HANDLE;
    m_dispatch = nullptr;
}

void StaticBlasCache::clear() {
    if (m_dispatch != nullptr && m_dispatch->isValid()) {
        for (auto& [k, entry] : m_entries) {
            retireEntryResources(entry, m_currentFrame);
        }
        // Release completed compaction query slots immediately; mark any still-in-flight
        // queries orphaned so processCompactions() recycles them once ready without
        // colliding with newly rebuilt entries sharing the same StaticBlasKey.
        for (auto it = m_pendingCompactions.begin(); it != m_pendingCompactions.end(); ) {
            bool readyToRecycle = (m_compactionQueryPool == VK_NULL_HANDLE || m_dispatch->vkGetQueryPoolResults == nullptr);
            if (!readyToRecycle) {
                uint64_t compactedSize = 0;
                const VkResult qres = m_dispatch->vkGetQueryPoolResults(
                    m_dispatch->device,
                    m_compactionQueryPool,
                    it->querySlot,
                    1,
                    sizeof(uint64_t),
                    &compactedSize,
                    sizeof(uint64_t),
                    VK_QUERY_RESULT_64_BIT);
                readyToRecycle = (qres != VK_NOT_READY);
            }
            if (readyToRecycle) {
                m_freeQuerySlots.push_back(it->querySlot);
                it = m_pendingCompactions.erase(it);
            } else {
                it->orphaned = true;
                ++it;
            }
        }
    } else {
        m_pendingCompactions.clear();
        m_freeQuerySlots.clear();
    }
    m_entries.clear();
    m_lruList.clear();
    m_usedBytes = 0;
}

VkDeviceSize StaticBlasCache::allocScratch(VkDeviceSize size, VkDeviceSize alignment) {
    const VkDeviceSize align = std::max(alignment, m_dispatch->caps.minAccelStructScratchOffsetAlignment);
    const VkDeviceSize aligned = alignUpVk(m_scratchOffset, align);
    if (aligned + size > m_scratchPool.size) {
        return std::numeric_limits<VkDeviceSize>::max();
    }
    m_scratchOffset = aligned + size;
    return aligned;
}

void StaticBlasCache::beginFrame(uint64_t frameIndex, VkCommandBuffer cmd) {
    if (m_dispatch == nullptr) {
        return;
    }
    m_currentFrame = frameIndex;
    m_scratchOffset = 0;
    flushRetired(frameIndex);
    processCompactions(cmd, frameIndex);
    enforceBudget(frameIndex);
}

void StaticBlasCache::flushRetired(uint64_t frameIndex) {
    if (frameIndex <= kDefaultFramesInFlight) {
        return;
    }
    const uint64_t safeFrame = frameIndex - kDefaultFramesInFlight;
    auto it = std::remove_if(m_retired.begin(), m_retired.end(), [&](RetiredResource& r) {
        if (r.retireFrame <= safeFrame) {
            if (r.as != VK_NULL_HANDLE && m_dispatch->vkDestroyAccelerationStructureKHR != nullptr) {
                m_dispatch->vkDestroyAccelerationStructureKHR(m_dispatch->device, r.as, nullptr);
            }
            destroyGpuBuffer(*m_dispatch, r.buf);
            return true;
        }
        return false;
    });
    m_retired.erase(it, m_retired.end());
}

void StaticBlasCache::processCompactions(VkCommandBuffer cmd, uint64_t frameIndex) {
    if (cmd == VK_NULL_HANDLE || !canCompactBlas() ||
        m_pendingCompactions.empty() || frameIndex <= kDefaultFramesInFlight) {
        return;
    }
    const uint64_t readyFrame = frameIndex - kDefaultFramesInFlight;
    bool issuedAnyCopy = false;

    for (auto it = m_pendingCompactions.begin(); it != m_pendingCompactions.end(); ) {
        if (it->submitFrame > readyFrame) {
            ++it;
            continue;
        }
        uint64_t compactedSize = 0;
        const VkResult qres = m_dispatch->vkGetQueryPoolResults(
            m_dispatch->device,
            m_compactionQueryPool,
            it->querySlot,
            1,
            sizeof(uint64_t),
            &compactedSize,
            sizeof(uint64_t),
            VK_QUERY_RESULT_64_BIT);

        if (qres == VK_NOT_READY) {
            ++it;
            continue;
        }

        if (!it->orphaned) {
            if (qres == VK_SUCCESS) {
                const auto eit = m_entries.find(it->key);
                if (eit != m_entries.end() &&
                    !eit->second.compacted &&
                    eit->second.compactionQuerySlot == it->querySlot)
                {
                    if (tryCompactEntry(cmd, frameIndex, eit->second, compactedSize)) {
                        issuedAnyCopy = true;
                    }
                }
            } else {
                char logBuf[192];
                std::snprintf(
                    logBuf, sizeof(logBuf),
                    "StaticBlasCache: compaction query failed (VkResult=%d, vb=0x%llx, ib=0x%llx); keeping original BLAS.",
                    static_cast<int>(qres),
                    static_cast<unsigned long long>(it->key.vbHandle),
                    static_cast<unsigned long long>(it->key.ibHandle));
                m_dispatch->logWarn(logBuf);
            }
        }
        if (!it->orphaned) {
            if (auto eit = m_entries.find(it->key); eit != m_entries.end() && eit->second.compactionQuerySlot == it->querySlot) {
                eit->second.compactionQuerySlot = UINT32_MAX;
            }
        }
        m_freeQuerySlots.push_back(it->querySlot);
        it = m_pendingCompactions.erase(it);
    }

    if (issuedAnyCopy) {
        insertMemoryBarrier(
            *m_dispatch,
            cmd,
            VK_PIPELINE_STAGE_2_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
            VK_ACCESS_2_ACCELERATION_STRUCTURE_WRITE_BIT_KHR,
            VK_PIPELINE_STAGE_2_ACCELERATION_STRUCTURE_BUILD_BIT_KHR | VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT,
            VK_ACCESS_2_ACCELERATION_STRUCTURE_READ_BIT_KHR);
    }
}

void StaticBlasCache::retireEntryResources(StaticBlasEntry& entry, uint64_t frameIndex) {
    m_retired.push_back({ frameIndex, entry.blas.handle, entry.asBuffer });
    m_retired.push_back({ frameIndex, VK_NULL_HANDLE, entry.vertexBuffer });
    m_retired.push_back({ frameIndex, VK_NULL_HANDLE, entry.indexBuffer });
    entry.blas = BlasHandle{};
    entry.asBuffer = GpuBuffer{};
    entry.vertexBuffer = GpuBuffer{};
    entry.indexBuffer = GpuBuffer{};
    m_usedBytes = (m_usedBytes > entry.allocatedBytes) ? (m_usedBytes - entry.allocatedBytes) : 0;
}

void StaticBlasCache::enforceBudget(uint64_t frameIndex) {
    while (m_usedBytes > m_vramBudgetBytes && !m_lruList.empty()) {
        const StaticBlasKey victimKey = m_lruList.back();
        auto it = m_entries.find(victimKey);
        if (it == m_entries.end()) {
            m_lruList.pop_back();
            continue;
        }
        // Avoid evicting meshes used this exact frame.
        if (it->second.lastUsedFrame + 2u >= frameIndex) {
            break;
        }
        retireEntryResources(it->second, frameIndex);
        m_lruList.pop_back();
        m_entries.erase(it);
    }
}

BlasHandle StaticBlasCache::find(const StaticBlasKey& key, uint64_t frameIndex) {
    auto it = m_entries.find(key);
    if (it == m_entries.end()) {
        return BlasHandle{};
    }
    it->second.lastUsedFrame = frameIndex;
    m_lruList.splice(m_lruList.begin(), m_lruList, it->second.lruIt);
    ++m_totalHits;
    return it->second.blas;
}

void StaticBlasCache::invalidate(const StaticBlasKey& key) {
    auto it = m_entries.find(key);
    if (it == m_entries.end()) {
        return;
    }
    retireEntryResources(it->second, m_currentFrame);
    m_lruList.erase(it->second.lruIt);
    m_entries.erase(it);
}

void StaticBlasCache::invalidateByVertexBuffer(uint64_t vbHandle) {
    for (auto it = m_entries.begin(); it != m_entries.end(); ) {
        if (it->first.vbHandle == vbHandle) {
            retireEntryResources(it->second, m_currentFrame);
            m_lruList.erase(it->second.lruIt);
            it = m_entries.erase(it);
        } else {
            ++it;
        }
    }
}

BlasHandle StaticBlasCache::getOrBuild(
    VkCommandBuffer cmd,
    uint64_t frameIndex,
    const StaticBlasBuildDesc& desc)
{
    if (m_dispatch == nullptr || !m_dispatch->caps.isHardwareRtReady()) {
        return BlasHandle{};
    }

    if (const BlasHandle cached = find(desc.key, frameIndex); cached.valid()) {
        return cached;
    }

    if (desc.vertexData == nullptr || desc.vertexCount < 3 || desc.vertexStride < 12) {
        return BlasHandle{};
    }

    // Convert strip/fan or uint16 indices into clean uint32 triangle list for BLAS.
    std::vector<uint32_t> triIndices;
    if (desc.indexData != nullptr && desc.indexCount >= 3 && desc.indexFormat != RtIndexFormat::None) {
        convertToTriangleList(
            desc.indexData,
            desc.indexCount,
            desc.indexFormat,
            desc.key.topology,
            desc.enablePrimitiveRestart,
            triIndices);
    } else {
        // Non-indexed fallback
        const uint32_t count = (desc.vertexCount / 3u) * 3u;
        triIndices.resize(count);
        for (uint32_t i = 0; i < count; ++i) {
            triIndices[i] = i;
        }
    }
    if (triIndices.size() < 3) {
        return BlasHandle{};
    }
    const uint32_t triCount = static_cast<uint32_t>(triIndices.size() / 3u);

    // Pack tightly as float3 positions (position @ offset 0 from source stride).
    std::vector<Vec3> positions(desc.vertexCount);
    for (uint32_t v = 0; v < desc.vertexCount; ++v) {
        std::memcpy(&positions[v], desc.vertexData + static_cast<size_t>(v) * desc.vertexStride, sizeof(Vec3));
    }

    StaticBlasEntry entry{};
    entry.key = desc.key;
    entry.vertexCount = desc.vertexCount;
    entry.vertexStride = sizeof(Vec3);
    entry.triangleCount = triCount;
    entry.lastUsedFrame = frameIndex;

    const VkDeviceSize vbBytes = positions.size() * sizeof(Vec3);
    const VkDeviceSize ibBytes = triIndices.size() * sizeof(uint32_t);
    const VkBufferUsageFlags inputUsage =
        VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR |
        VK_BUFFER_USAGE_STORAGE_BUFFER_BIT |
        VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT;

    if (createGpuBuffer(*m_dispatch, vbBytes, inputUsage,
            VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
            true, entry.vertexBuffer, "StaticBLAS_VB") != VK_SUCCESS ||
        createGpuBuffer(*m_dispatch, ibBytes, inputUsage,
            VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
            true, entry.indexBuffer, "StaticBLAS_IB") != VK_SUCCESS)
    {
        destroyGpuBuffer(*m_dispatch, entry.vertexBuffer);
        destroyGpuBuffer(*m_dispatch, entry.indexBuffer);
        return BlasHandle{};
    }
    std::memcpy(entry.vertexBuffer.mapped, positions.data(), vbBytes);
    std::memcpy(entry.indexBuffer.mapped, triIndices.data(), ibBytes);

    VkAccelerationStructureTrianglesOpacityMicromapEXT ommLink{};
    const bool attachOmm = (desc.opacityMicromap != nullptr && desc.opacityMicromap->valid() &&
                            m_dispatch->caps.isOpacityMicromapReady());

    VkAccelerationStructureGeometryKHR geom{};
    geom.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR;
    geom.geometryType = VK_GEOMETRY_TYPE_TRIANGLES_KHR;
    geom.flags = (desc.opaque && !desc.alphaTestedFoliage)
        ? static_cast<VkGeometryFlagsKHR>(VK_GEOMETRY_OPAQUE_BIT_KHR)
        : VkGeometryFlagsKHR{0};
    geom.geometry.triangles.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_TRIANGLES_DATA_KHR;
    geom.geometry.triangles.vertexFormat = VK_FORMAT_R32G32B32_SFLOAT;
    geom.geometry.triangles.vertexData.deviceAddress = entry.vertexBuffer.deviceAddress;
    geom.geometry.triangles.vertexStride = sizeof(Vec3);
    geom.geometry.triangles.maxVertex = desc.vertexCount - 1u;
    geom.geometry.triangles.indexType = VK_INDEX_TYPE_UINT32;
    geom.geometry.triangles.indexData.deviceAddress = entry.indexBuffer.deviceAddress;

    if (attachOmm) {
        ommLink.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_TRIANGLES_OPACITY_MICROMAP_EXT;
        ommLink.indexType = VK_INDEX_TYPE_UINT32;
        ommLink.indexBuffer.deviceAddress = desc.opacityMicromap->indexBuffer.deviceAddress;
        ommLink.indexStride = sizeof(uint32_t);
        ommLink.baseTriangle = 0;
        ommLink.micromap = desc.opacityMicromap->micromap;
        geom.geometry.triangles.pNext = &ommLink;
    }

    VkBuildAccelerationStructureFlagsKHR buildFlags = VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_TRACE_BIT_KHR;
    const bool requestCompaction =
        desc.allowCompaction &&
        canCompactBlas() &&
        cmd != VK_NULL_HANDLE &&
        !m_freeQuerySlots.empty();
    if (requestCompaction) {
        buildFlags |= VK_BUILD_ACCELERATION_STRUCTURE_ALLOW_COMPACTION_BIT_KHR;
    }

    VkAccelerationStructureBuildGeometryInfoKHR buildInfo{};
    buildInfo.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR;
    buildInfo.type = VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR;
    buildInfo.flags = buildFlags;
    buildInfo.mode = VK_BUILD_ACCELERATION_STRUCTURE_MODE_BUILD_KHR;
    buildInfo.geometryCount = 1;
    buildInfo.pGeometries = &geom;

    VkAccelerationStructureBuildSizesInfoKHR sizeInfo{};
    sizeInfo.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_SIZES_INFO_KHR;
    m_dispatch->vkGetAccelerationStructureBuildSizesKHR(
        m_dispatch->device,
        VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR,
        &buildInfo,
        &triCount,
        &sizeInfo);

    const VkDeviceSize scratchOff = allocScratch(sizeInfo.buildScratchSize, 256);
    if (scratchOff == std::numeric_limits<VkDeviceSize>::max()) {
        destroyGpuBuffer(*m_dispatch, entry.vertexBuffer);
        destroyGpuBuffer(*m_dispatch, entry.indexBuffer);
        m_dispatch->logWarn("StaticBlasCache: scratch pool exhausted for frame; deferring mesh build.");
        return BlasHandle{};
    }

    if (createGpuBuffer(
            *m_dispatch,
            sizeInfo.accelerationStructureSize,
            VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_STORAGE_BIT_KHR | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
            VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT,
            true,
            entry.asBuffer,
            "StaticBLAS_AS") != VK_SUCCESS)
    {
        destroyGpuBuffer(*m_dispatch, entry.vertexBuffer);
        destroyGpuBuffer(*m_dispatch, entry.indexBuffer);
        return BlasHandle{};
    }

    VkAccelerationStructureCreateInfoKHR asci{};
    asci.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_CREATE_INFO_KHR;
    asci.buffer = entry.asBuffer.buffer;
    asci.offset = 0;
    asci.size = sizeInfo.accelerationStructureSize;
    asci.type = VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR;

    if (m_dispatch->vkCreateAccelerationStructureKHR(m_dispatch->device, &asci, nullptr, &entry.blas.handle) != VK_SUCCESS) {
        destroyGpuBuffer(*m_dispatch, entry.asBuffer);
        destroyGpuBuffer(*m_dispatch, entry.vertexBuffer);
        destroyGpuBuffer(*m_dispatch, entry.indexBuffer);
        return BlasHandle{};
    }

    buildInfo.dstAccelerationStructure = entry.blas.handle;
    buildInfo.scratchData.deviceAddress = m_scratchPool.deviceAddress + scratchOff;

    VkAccelerationStructureBuildRangeInfoKHR range{};
    range.primitiveCount = triCount;
    range.primitiveOffset = 0;
    range.firstVertex = 0;
    range.transformOffset = 0;
    const VkAccelerationStructureBuildRangeInfoKHR* pRange = &range;

    m_dispatch->vkCmdBuildAccelerationStructuresKHR(cmd, 1, &buildInfo, &pRange);

    insertMemoryBarrier(
        *m_dispatch,
        cmd,
        VK_PIPELINE_STAGE_2_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
        VK_ACCESS_2_ACCELERATION_STRUCTURE_WRITE_BIT_KHR,
        VK_PIPELINE_STAGE_2_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
        VK_ACCESS_2_ACCELERATION_STRUCTURE_READ_BIT_KHR);

    if (requestCompaction)
    {
        const uint32_t slot = m_freeQuerySlots.back();
        m_freeQuerySlots.pop_back();
        m_dispatch->vkCmdResetQueryPool(cmd, m_compactionQueryPool, slot, 1);
        m_dispatch->vkCmdWriteAccelerationStructuresPropertiesKHR(
            cmd,
            1,
            &entry.blas.handle,
            VK_QUERY_TYPE_ACCELERATION_STRUCTURE_COMPACTED_SIZE_KHR,
            m_compactionQueryPool,
            slot);
        entry.compactionRequested = true;
        entry.compactionQuerySlot = slot;
        m_pendingCompactions.push_back({ desc.key, slot, frameIndex, false });
    }

    VkAccelerationStructureDeviceAddressInfoKHR dai{};
    dai.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_DEVICE_ADDRESS_INFO_KHR;
    dai.accelerationStructure = entry.blas.handle;
    entry.blas.deviceAddress = m_dispatch->vkGetAccelerationStructureDeviceAddressKHR(m_dispatch->device, &dai);
    entry.blas.triangleCount = triCount;
    entry.blas.hasOpacityMicromap = attachOmm;
    entry.blas.isDynamic = false;

    entry.allocatedBytes = entry.asBuffer.size + entry.vertexBuffer.size + entry.indexBuffer.size;
    m_usedBytes += entry.allocatedBytes;
    ++m_totalBuilds;

    m_lruList.push_front(desc.key);
    entry.lruIt = m_lruList.begin();

    BlasHandle result = entry.blas;
    m_entries.emplace(desc.key, std::move(entry));
    return result;
}

// ----------------------------------------------------------------------
// DynamicBlasRing (CPU-skinned SWG meshes)
// ----------------------------------------------------------------------

DynamicBlasRing::~DynamicBlasRing() {
    destroy();
}

bool DynamicBlasRing::init(
    const VkRtDispatch* dispatch,
    uint32_t framesInFlight,
    VkDeviceSize scratchPerFrameBytes,
    VkDeviceSize uploadPerFrameBytes)
{
    destroy();
    if (dispatch == nullptr || !dispatch->caps.isHardwareRtReady()) {
        return false;
    }
    m_dispatch = dispatch;
    const uint32_t count = std::max<uint32_t>(1u, framesInFlight);
    m_frames.resize(count);

    for (uint32_t i = 0; i < count; ++i) {
        if (createGpuBuffer(
                *m_dispatch,
                scratchPerFrameBytes,
                VK_BUFFER_USAGE_STORAGE_BUFFER_BIT | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT,
                true,
                m_frames[i].scratchBuffer,
                "DynamicBLAS_Scratch") != VK_SUCCESS ||
            createGpuBuffer(
                *m_dispatch,
                uploadPerFrameBytes,
                VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
                true,
                m_frames[i].uploadBuffer,
                "DynamicBLAS_Upload") != VK_SUCCESS)
        {
            destroy();
            return false;
        }
    }
    return true;
}

void DynamicBlasRing::destroy() {
    if (m_dispatch != nullptr && m_dispatch->isValid()) {
        for (auto& ring : m_frames) {
            for (auto& [id, slot] : ring.slots) {
                if (slot.handle != VK_NULL_HANDLE && m_dispatch->vkDestroyAccelerationStructureKHR != nullptr) {
                    m_dispatch->vkDestroyAccelerationStructureKHR(m_dispatch->device, slot.handle, nullptr);
                }
                destroyGpuBuffer(*m_dispatch, slot.asBuffer);
                destroyGpuBuffer(*m_dispatch, slot.indexBuffer);
            }
            destroyGpuBuffer(*m_dispatch, ring.scratchBuffer);
            destroyGpuBuffer(*m_dispatch, ring.uploadBuffer);
        }
    }
    m_frames.clear();
    m_dispatch = nullptr;
}

void DynamicBlasRing::beginFrame(uint64_t frameIndex) {
    if (m_frames.empty()) {
        return;
    }
    m_currentFrame = frameIndex;
    m_frameCursor = static_cast<uint32_t>(frameIndex % m_frames.size());
    m_frames[m_frameCursor].scratchOffset = 0;
    m_frames[m_frameCursor].uploadOffset = 0;
}

VkDeviceSize DynamicBlasRing::allocScratch(FrameRing& ring, VkDeviceSize size, VkDeviceSize alignment) {
    const VkDeviceSize align = std::max(alignment, m_dispatch->caps.minAccelStructScratchOffsetAlignment);
    const VkDeviceSize aligned = alignUpVk(ring.scratchOffset, align);
    if (aligned + size > ring.scratchBuffer.size) {
        return std::numeric_limits<VkDeviceSize>::max();
    }
    ring.scratchOffset = aligned + size;
    return aligned;
}

VkDeviceSize DynamicBlasRing::allocUpload(FrameRing& ring, VkDeviceSize size, VkDeviceSize alignment, void*& outPtr) {
    const VkDeviceSize aligned = alignUpVk(ring.uploadOffset, alignment);
    if (aligned + size > ring.uploadBuffer.size) {
        outPtr = nullptr;
        return std::numeric_limits<VkDeviceSize>::max();
    }
    ring.uploadOffset = aligned + size;
    outPtr = static_cast<uint8_t*>(ring.uploadBuffer.mapped) + aligned;
    return aligned;
}

BlasHandle DynamicBlasRing::buildOrRefit(VkCommandBuffer cmd, const DynamicSkinnedMeshDesc& desc) {
    if (m_dispatch == nullptr || m_frames.empty() || desc.skinnedPositions == nullptr || desc.vertexCount < 3) {
        return BlasHandle{};
    }

    FrameRing& ring = m_frames[m_frameCursor];
    SlotEntry& slot = ring.slots[desc.primitiveId];

    // Upload current frame's CPU-blended positions into linear ring upload buffer.
    const VkDeviceSize vbBytes = static_cast<VkDeviceSize>(desc.vertexCount) * sizeof(Vec3);
    void* vbDst = nullptr;
    const VkDeviceSize vbOff = allocUpload(ring, vbBytes, 16, vbDst);
    if (vbOff == std::numeric_limits<VkDeviceSize>::max()) {
        return BlasHandle{};
    }
    if (desc.vertexStride == sizeof(Vec3)) {
        std::memcpy(vbDst, desc.skinnedPositions, vbBytes);
    } else {
        const auto* srcBytes = reinterpret_cast<const uint8_t*>(desc.skinnedPositions);
        auto* dstVec = static_cast<Vec3*>(vbDst);
        for (uint32_t i = 0; i < desc.vertexCount; ++i) {
            std::memcpy(&dstVec[i], srcBytes + static_cast<size_t>(i) * desc.vertexStride, sizeof(Vec3));
        }
    }

    const bool topologyChanged =
        !slot.hasValidBuild ||
        slot.topology != desc.topology ||
        slot.vertexCount != desc.vertexCount;

    uint32_t triCount = slot.triangleCount;
    if (topologyChanged) {
        std::vector<uint32_t> triIndices;
        if (desc.indexData != nullptr && desc.indexCount >= 3 && desc.indexFormat != RtIndexFormat::None) {
            convertToTriangleList(desc.indexData, desc.indexCount, desc.indexFormat, desc.topology, true, triIndices);
        } else {
            const uint32_t cnt = (desc.vertexCount / 3u) * 3u;
            triIndices.resize(cnt);
            for (uint32_t i = 0; i < cnt; ++i) {
                triIndices[i] = i;
            }
        }
        if (triIndices.size() < 3) {
            return BlasHandle{};
        }
        triCount = static_cast<uint32_t>(triIndices.size() / 3u);

        const VkDeviceSize ibBytes = triIndices.size() * sizeof(uint32_t);
        if (slot.indexCapacity < ibBytes || !slot.indexBuffer.valid()) {
            destroyGpuBuffer(*m_dispatch, slot.indexBuffer);
            if (createGpuBuffer(
                    *m_dispatch,
                    ibBytes,
                    VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                    VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
                    true,
                    slot.indexBuffer,
                    "DynamicBLAS_IB") != VK_SUCCESS) {
                return BlasHandle{};
            }
            slot.indexCapacity = ibBytes;
        }
        std::memcpy(slot.indexBuffer.mapped, triIndices.data(), ibBytes);
    }

    VkAccelerationStructureGeometryKHR geom{};
    geom.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR;
    geom.geometryType = VK_GEOMETRY_TYPE_TRIANGLES_KHR;
    geom.flags = desc.opaque
        ? static_cast<VkGeometryFlagsKHR>(VK_GEOMETRY_OPAQUE_BIT_KHR)
        : VkGeometryFlagsKHR{0};
    geom.geometry.triangles.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_TRIANGLES_DATA_KHR;
    geom.geometry.triangles.vertexFormat = VK_FORMAT_R32G32B32_SFLOAT;
    geom.geometry.triangles.vertexData.deviceAddress = ring.uploadBuffer.deviceAddress + vbOff;
    geom.geometry.triangles.vertexStride = sizeof(Vec3);
    geom.geometry.triangles.maxVertex = desc.vertexCount - 1u;
    geom.geometry.triangles.indexType = VK_INDEX_TYPE_UINT32;
    geom.geometry.triangles.indexData.deviceAddress = slot.indexBuffer.deviceAddress;

    const bool canRefit = (!topologyChanged && slot.handle != VK_NULL_HANDLE && slot.triangleCount == triCount);

    VkAccelerationStructureBuildGeometryInfoKHR buildInfo{};
    buildInfo.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR;
    buildInfo.type = VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR;
    buildInfo.flags = VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_BUILD_BIT_KHR |
                      VK_BUILD_ACCELERATION_STRUCTURE_ALLOW_UPDATE_BIT_KHR;
    buildInfo.mode = canRefit
        ? VK_BUILD_ACCELERATION_STRUCTURE_MODE_UPDATE_KHR
        : VK_BUILD_ACCELERATION_STRUCTURE_MODE_BUILD_KHR;
    buildInfo.geometryCount = 1;
    buildInfo.pGeometries = &geom;

    VkAccelerationStructureBuildSizesInfoKHR sizeInfo{};
    sizeInfo.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_SIZES_INFO_KHR;
    m_dispatch->vkGetAccelerationStructureBuildSizesKHR(
        m_dispatch->device,
        VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR,
        &buildInfo,
        &triCount,
        &sizeInfo);

    const VkDeviceSize scratchNeed = canRefit ? sizeInfo.updateScratchSize : sizeInfo.buildScratchSize;
    const VkDeviceSize scratchOff = allocScratch(ring, scratchNeed, 256);
    if (scratchOff == std::numeric_limits<VkDeviceSize>::max()) {
        return BlasHandle{};
    }

    if (!canRefit) {
        if (slot.asBuffer.size < sizeInfo.accelerationStructureSize || slot.handle == VK_NULL_HANDLE) {
            if (slot.handle != VK_NULL_HANDLE) {
                m_dispatch->vkDestroyAccelerationStructureKHR(m_dispatch->device, slot.handle, nullptr);
                slot.handle = VK_NULL_HANDLE;
            }
            destroyGpuBuffer(*m_dispatch, slot.asBuffer);
            if (createGpuBuffer(
                    *m_dispatch,
                    sizeInfo.accelerationStructureSize,
                    VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_STORAGE_BIT_KHR | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                    VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT,
                    true,
                    slot.asBuffer,
                    "DynamicBLAS_AS") != VK_SUCCESS) {
                return BlasHandle{};
            }
            VkAccelerationStructureCreateInfoKHR asci{};
            asci.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_CREATE_INFO_KHR;
            asci.buffer = slot.asBuffer.buffer;
            asci.offset = 0;
            asci.size = sizeInfo.accelerationStructureSize;
            asci.type = VK_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL_KHR;
            if (m_dispatch->vkCreateAccelerationStructureKHR(m_dispatch->device, &asci, nullptr, &slot.handle) != VK_SUCCESS) {
                return BlasHandle{};
            }
            VkAccelerationStructureDeviceAddressInfoKHR dai{};
            dai.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_DEVICE_ADDRESS_INFO_KHR;
            dai.accelerationStructure = slot.handle;
            slot.deviceAddress = m_dispatch->vkGetAccelerationStructureDeviceAddressKHR(m_dispatch->device, &dai);
        }
        ++m_totalRebuilds;
    } else {
        buildInfo.srcAccelerationStructure = slot.handle;
        ++m_totalRefits;
    }

    buildInfo.dstAccelerationStructure = slot.handle;
    buildInfo.scratchData.deviceAddress = ring.scratchBuffer.deviceAddress + scratchOff;

    VkAccelerationStructureBuildRangeInfoKHR range{};
    range.primitiveCount = triCount;
    const VkAccelerationStructureBuildRangeInfoKHR* pRange = &range;
    m_dispatch->vkCmdBuildAccelerationStructuresKHR(cmd, 1, &buildInfo, &pRange);

    slot.primitiveId = desc.primitiveId;
    slot.topology = desc.topology;
    slot.vertexCount = desc.vertexCount;
    slot.triangleCount = triCount;
    slot.vertexCapacity = std::max(slot.vertexCapacity, vbBytes);
    slot.hasValidBuild = true;
    slot.lastUsedFrame = m_currentFrame;

    BlasHandle out{};
    out.handle = slot.handle;
    out.deviceAddress = slot.deviceAddress;
    out.triangleCount = triCount;
    out.isDynamic = true;
    return out;
}

void DynamicBlasRing::insertPostBuildBarrier(VkCommandBuffer cmd) const {
    if (m_dispatch == nullptr) {
        return;
    }
    insertMemoryBarrier(
        *m_dispatch,
        cmd,
        VK_PIPELINE_STAGE_2_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
        VK_ACCESS_2_ACCELERATION_STRUCTURE_WRITE_BIT_KHR,
        VK_PIPELINE_STAGE_2_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
        VK_ACCESS_2_ACCELERATION_STRUCTURE_READ_BIT_KHR);
}

void DynamicBlasRing::pruneUnused(uint64_t minFrameToKeep) {
    if (m_dispatch == nullptr || !m_dispatch->isValid()) {
        return;
    }
    for (auto& ring : m_frames) {
        for (auto it = ring.slots.begin(); it != ring.slots.end(); ) {
            if (it->second.lastUsedFrame < minFrameToKeep) {
                if (it->second.handle != VK_NULL_HANDLE) {
                    m_dispatch->vkDestroyAccelerationStructureKHR(m_dispatch->device, it->second.handle, nullptr);
                }
                destroyGpuBuffer(*m_dispatch, it->second.asBuffer);
                destroyGpuBuffer(*m_dispatch, it->second.indexBuffer);
                it = ring.slots.erase(it);
            } else {
                ++it;
            }
        }
    }
}

// ----------------------------------------------------------------------
// TlasBuilder
// ----------------------------------------------------------------------

TlasBuilder::~TlasBuilder() {
    destroy();
}

bool TlasBuilder::init(const VkRtDispatch* dispatch, uint32_t maxInstances, uint32_t framesInFlight) {
    destroy();
    if (dispatch == nullptr || !dispatch->caps.isHardwareRtReady() || maxInstances == 0) {
        return false;
    }
    m_dispatch = dispatch;
    const uint64_t hwLimit = (dispatch->caps.maxInstanceCount > 0) ? dispatch->caps.maxInstanceCount : maxInstances;
    m_maxInstances = static_cast<uint32_t>(std::min<uint64_t>(maxInstances, hwLimit));

    // Query maximum TLAS + scratch size up front to eliminate per-frame allocations.
    VkAccelerationStructureGeometryKHR geom{};
    geom.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR;
    geom.geometryType = VK_GEOMETRY_TYPE_INSTANCES_KHR;
    geom.geometry.instances.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_INSTANCES_DATA_KHR;
    geom.geometry.instances.arrayOfPointers = VK_FALSE;

    VkAccelerationStructureBuildGeometryInfoKHR buildInfo{};
    buildInfo.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR;
    buildInfo.type = VK_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL_KHR;
    buildInfo.flags = VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_TRACE_BIT_KHR;
    buildInfo.geometryCount = 1;
    buildInfo.pGeometries = &geom;

    VkAccelerationStructureBuildSizesInfoKHR sizeInfo{};
    sizeInfo.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_SIZES_INFO_KHR;
    m_dispatch->vkGetAccelerationStructureBuildSizesKHR(
        m_dispatch->device,
        VK_ACCELERATION_STRUCTURE_BUILD_TYPE_DEVICE_KHR,
        &buildInfo,
        &m_maxInstances,
        &sizeInfo);

    const uint32_t count = std::max<uint32_t>(1u, framesInFlight);
    m_frames.resize(count);
    m_cpuInstances.reserve(m_maxInstances);
    m_cpuMetadata.reserve(m_maxInstances);

    for (uint32_t i = 0; i < count; ++i) {
        FrameSlot& f = m_frames[i];
        const VkDeviceSize instBytes = static_cast<VkDeviceSize>(m_maxInstances) * sizeof(VkAccelerationStructureInstanceKHR);
        const VkDeviceSize metaBytes = static_cast<VkDeviceSize>(m_maxInstances) * sizeof(InstanceGpuData);
        if (createGpuBuffer(
                *m_dispatch,
                sizeInfo.accelerationStructureSize,
                VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_STORAGE_BIT_KHR | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT,
                true, f.tlasBuffer, "TLAS_AS") != VK_SUCCESS ||
            createGpuBuffer(
                *m_dispatch,
                std::max<VkDeviceSize>(256, sizeInfo.buildScratchSize),
                VK_BUFFER_USAGE_STORAGE_BUFFER_BIT | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT,
                true, f.scratchBuffer, "TLAS_Scratch") != VK_SUCCESS ||
            createGpuBuffer(
                *m_dispatch,
                instBytes,
                VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR | VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
                true, f.instanceBuffer, "TLAS_Instances") != VK_SUCCESS ||
            createGpuBuffer(
                *m_dispatch,
                metaBytes,
                VK_BUFFER_USAGE_STORAGE_BUFFER_BIT,
                VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT,
                false, f.metadataBuffer, "TLAS_InstanceMeta") != VK_SUCCESS)
        {
            destroy();
            return false;
        }

        VkAccelerationStructureCreateInfoKHR asci{};
        asci.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_CREATE_INFO_KHR;
        asci.buffer = f.tlasBuffer.buffer;
        asci.offset = 0;
        asci.size = sizeInfo.accelerationStructureSize;
        asci.type = VK_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL_KHR;
        if (m_dispatch->vkCreateAccelerationStructureKHR(m_dispatch->device, &asci, nullptr, &f.tlas) != VK_SUCCESS) {
            destroy();
            return false;
        }
        VkAccelerationStructureDeviceAddressInfoKHR dai{};
        dai.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_DEVICE_ADDRESS_INFO_KHR;
        dai.accelerationStructure = f.tlas;
        f.tlasAddress = m_dispatch->vkGetAccelerationStructureDeviceAddressKHR(m_dispatch->device, &dai);
    }

    return true;
}

void TlasBuilder::destroy() {
    if (m_dispatch != nullptr && m_dispatch->isValid()) {
        for (auto& f : m_frames) {
            if (f.tlas != VK_NULL_HANDLE && m_dispatch->vkDestroyAccelerationStructureKHR != nullptr) {
                m_dispatch->vkDestroyAccelerationStructureKHR(m_dispatch->device, f.tlas, nullptr);
            }
            destroyGpuBuffer(*m_dispatch, f.tlasBuffer);
            destroyGpuBuffer(*m_dispatch, f.scratchBuffer);
            destroyGpuBuffer(*m_dispatch, f.instanceBuffer);
            destroyGpuBuffer(*m_dispatch, f.metadataBuffer);
        }
    }
    m_frames.clear();
    m_currentTlas = VK_NULL_HANDLE;
    m_currentTlasAddress = 0;
    m_dispatch = nullptr;
}

bool TlasBuilder::buildFrame(
    VkCommandBuffer cmd,
    uint64_t frameIndex,
    std::span<const DrawInstanceDesc> instances)
{
    if (m_dispatch == nullptr || m_frames.empty()) {
        return false;
    }

    m_frameCursor = static_cast<uint32_t>(frameIndex % m_frames.size());
    FrameSlot& slot = m_frames[m_frameCursor];

    m_cpuInstances.clear();
    m_cpuMetadata.clear();
    TlasFilterStats stats{};
    stats.totalSubmitted = static_cast<uint32_t>(instances.size());

    for (const auto& d : instances) {
        if (!d.visible) {
            ++stats.filteredHidden;
            continue;
        }
        // Strictly filter out 2D UI / screen-space transformed draws (SWG VertexBuffer::isTransformed).
        if (d.isTransformed) {
            ++stats.filteredTransformedUi;
            continue;
        }
        // Strictly filter out SWG ShadowVolume stencil extrusion geometry.
        if (d.isShadowVolume) {
            ++stats.filteredShadowVolumes;
            continue;
        }
        if (d.isPostProcessQuad) {
            ++stats.filteredPostProcess;
            continue;
        }
        if (!d.blas.valid()) {
            ++stats.filteredInvalidBlas;
            continue;
        }
        if (!d.worldTransform.isFinite() || std::fabs(d.worldTransform.determinant3x3()) < 1e-7f) {
            ++stats.filteredDegenerateTransform;
            continue;
        }
        if (m_cpuInstances.size() >= m_maxInstances) {
            break;
        }

        const uint32_t customIdx = static_cast<uint32_t>(m_cpuInstances.size()) & 0x00FFFFFFu;

        uint32_t mask = 0u;
        if (d.alphaTested) {
            mask |= kMaskAlphaTested;
        } else if (d.opaque) {
            mask |= kMaskOpaque;
        }
        if (d.blas.isDynamic) {
            mask |= kMaskDynamicSkinned;
        }
        if (d.castShadows) {
            mask |= kMaskShadowCaster;
        }
        if (d.foliage) {
            mask |= kMaskFoliage;
        }
        if (d.emissive) {
            mask |= kMaskEmissive;
        }

        VkGeometryInstanceFlagsKHR instFlags = 0u;
        if (d.doubleSided) {
            instFlags |= VK_GEOMETRY_INSTANCE_TRIANGLE_FACING_CULL_DISABLE_BIT_KHR;
        }
        if (d.opaque && !d.alphaTested) {
            instFlags |= VK_GEOMETRY_INSTANCE_FORCE_OPAQUE_BIT_KHR;
        } else if (d.alphaTested && !d.blas.hasOpacityMicromap) {
            instFlags |= VK_GEOMETRY_INSTANCE_FORCE_NO_OPAQUE_BIT_KHR;
        }

        VkAccelerationStructureInstanceKHR vkInst{};
        vkInst.transform = d.worldTransform.toVkTransform();
        vkInst.instanceCustomIndex = customIdx;
        vkInst.mask = mask;
        vkInst.instanceShaderBindingTableRecordOffset = 0;
        vkInst.flags = instFlags;
        vkInst.accelerationStructureReference = d.blas.deviceAddress;
        m_cpuInstances.push_back(vkInst);

        InstanceGpuData meta{};
        if (!invertAffine3x4(d.worldTransform, meta.worldToObject)) {
            writeRowMajor3x4(Mat4::identity(), meta.worldToObject);
        }
        writeRowMajor3x4(d.prevWorldTransform.isFinite() ? d.prevWorldTransform : d.worldTransform, meta.prevObjectToWorld);
        meta.baseColorAlphaRef = { d.baseColorTint.x, d.baseColorTint.y, d.baseColorTint.z, d.alphaRef };
        meta.pbrParams = { d.roughness, d.metallic, d.emissive ? 1.0f : 0.0f, 0.0f };
        uint32_t mflags = kInstFlagNone;
        if (d.alphaTested) mflags |= kInstFlagAlphaTested;
        if (d.blas.isDynamic) mflags |= kInstFlagDynamicSkinned;
        if (d.doubleSided) mflags |= kInstFlagDoubleSided;
        if (d.foliage) mflags |= kInstFlagFoliage;
        if (d.emissive) mflags |= kInstFlagEmissive;
        if (d.blas.hasOpacityMicromap) mflags |= kInstFlagHasOmm;
        meta.flags = mflags;
        meta.bindlessAlbedoTex = d.bindlessAlbedoTex;
        meta.objectId = d.objectId;
        m_cpuMetadata.push_back(meta);
    }

    stats.accepted = static_cast<uint32_t>(m_cpuInstances.size());
    m_lastStats = stats;

    if (!m_cpuInstances.empty()) {
        std::memcpy(
            slot.instanceBuffer.mapped,
            m_cpuInstances.data(),
            m_cpuInstances.size() * sizeof(VkAccelerationStructureInstanceKHR));
        std::memcpy(
            slot.metadataBuffer.mapped,
            m_cpuMetadata.data(),
            m_cpuMetadata.size() * sizeof(InstanceGpuData));
    }

    VkAccelerationStructureGeometryKHR geom{};
    geom.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_KHR;
    geom.geometryType = VK_GEOMETRY_TYPE_INSTANCES_KHR;
    geom.geometry.instances.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_GEOMETRY_INSTANCES_DATA_KHR;
    geom.geometry.instances.arrayOfPointers = VK_FALSE;
    geom.geometry.instances.data.deviceAddress = slot.instanceBuffer.deviceAddress;

    VkAccelerationStructureBuildGeometryInfoKHR buildInfo{};
    buildInfo.sType = VK_STRUCTURE_TYPE_ACCELERATION_STRUCTURE_BUILD_GEOMETRY_INFO_KHR;
    buildInfo.type = VK_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL_KHR;
    buildInfo.flags = VK_BUILD_ACCELERATION_STRUCTURE_PREFER_FAST_TRACE_BIT_KHR;
    buildInfo.mode = VK_BUILD_ACCELERATION_STRUCTURE_MODE_BUILD_KHR;
    buildInfo.dstAccelerationStructure = slot.tlas;
    buildInfo.geometryCount = 1;
    buildInfo.pGeometries = &geom;
    buildInfo.scratchData.deviceAddress = slot.scratchBuffer.deviceAddress;

    VkAccelerationStructureBuildRangeInfoKHR range{};
    range.primitiveCount = stats.accepted;
    const VkAccelerationStructureBuildRangeInfoKHR* pRange = &range;

    m_dispatch->vkCmdBuildAccelerationStructuresKHR(cmd, 1, &buildInfo, &pRange);

    insertMemoryBarrier(
        *m_dispatch,
        cmd,
        VK_PIPELINE_STAGE_2_ACCELERATION_STRUCTURE_BUILD_BIT_KHR,
        VK_ACCESS_2_ACCELERATION_STRUCTURE_WRITE_BIT_KHR,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT,
        VK_ACCESS_2_ACCELERATION_STRUCTURE_READ_BIT_KHR | VK_ACCESS_2_SHADER_STORAGE_READ_BIT);

    m_currentTlas = slot.tlas;
    m_currentTlasAddress = slot.tlasAddress;
    return true;
}

} // namespace swg::nextgen::gl08::rt

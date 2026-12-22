// ======================================================================
//
// vk_rt_dispatch.cpp
//
// Implementation of dynamic Vulkan 1.3 + Ray Tracing dispatch loading,
// device capability probing, and GPU buffer/image/barrier helpers.
//
// ======================================================================

#include "vk_rt_dispatch.hpp"

#include <algorithm>
#include <cstring>
#include <limits>
#include <unordered_set>

namespace swg::nextgen::gl08::rt {

bool Mat4::isFinite() const noexcept {
    for (float v : m) {
        if (!std::isfinite(v)) {
            return false;
        }
    }
    return true;
}

float Mat4::determinant3x3() const noexcept {
    const float a00 = m[0], a01 = m[4], a02 = m[8];
    const float a10 = m[1], a11 = m[5], a12 = m[9];
    const float a20 = m[2], a21 = m[6], a22 = m[10];
    return a00 * (a11 * a22 - a12 * a21) -
           a01 * (a10 * a22 - a12 * a20) +
           a02 * (a10 * a21 - a11 * a20);
}

VkTransformMatrixKHR Mat4::toVkTransform() const noexcept {
    // Column-major Mat4 -> row-major 3x4 VkTransformMatrixKHR
    VkTransformMatrixKHR out{};
    out.matrix[0][0] = m[0];  out.matrix[0][1] = m[4]; out.matrix[0][2] = m[8];  out.matrix[0][3] = m[12];
    out.matrix[1][0] = m[1];  out.matrix[1][1] = m[5]; out.matrix[1][2] = m[9];  out.matrix[1][3] = m[13];
    out.matrix[2][0] = m[2];  out.matrix[2][1] = m[6]; out.matrix[2][2] = m[10]; out.matrix[2][3] = m[14];
    return out;
}

namespace {

template <typename FnPtr>
void loadDeviceFn(VkDevice device, PFN_vkGetDeviceProcAddr loader, const char* name, FnPtr& outFn) {
    outFn = reinterpret_cast<FnPtr>(loader(device, name));
}

template <typename FnPtr>
void loadInstanceFn(VkInstance instance, PFN_vkGetInstanceProcAddr loader, const char* name, FnPtr& outFn) {
    outFn = reinterpret_cast<FnPtr>(loader(instance, name));
}

} // namespace

RtCapabilities probeRtCapabilities(
    VkPhysicalDevice physicalDevice,
    PFN_vkGetInstanceProcAddr getInstanceProcAddr,
    VkInstance instance,
    std::span<const std::string_view> enabledDeviceExtensions)
{
    RtCapabilities caps{};
    if (physicalDevice == VK_NULL_HANDLE || getInstanceProcAddr == nullptr) {
        return caps;
    }

    PFN_vkGetPhysicalDeviceProperties2 pfnProps2 = nullptr;
    PFN_vkGetPhysicalDeviceFeatures2 pfnFeats2 = nullptr;
    PFN_vkEnumerateDeviceExtensionProperties pfnEnumExt = nullptr;
    loadInstanceFn(instance, getInstanceProcAddr, "vkGetPhysicalDeviceProperties2", pfnProps2);
    loadInstanceFn(instance, getInstanceProcAddr, "vkGetPhysicalDeviceFeatures2", pfnFeats2);
    loadInstanceFn(instance, getInstanceProcAddr, "vkEnumerateDeviceExtensionProperties", pfnEnumExt);

    if (pfnProps2 == nullptr || pfnFeats2 == nullptr) {
        return caps;
    }

    // Build set of available (or explicitly enabled) device extensions.
    std::unordered_set<std::string> availExt;
    if (!enabledDeviceExtensions.empty()) {
        for (std::string_view e : enabledDeviceExtensions) {
            availExt.emplace(e);
        }
    } else if (pfnEnumExt != nullptr) {
        uint32_t extCount = 0;
        if (pfnEnumExt(physicalDevice, nullptr, &extCount, nullptr) == VK_SUCCESS && extCount > 0) {
            std::vector<VkExtensionProperties> props(extCount);
            if (pfnEnumExt(physicalDevice, nullptr, &extCount, props.data()) == VK_SUCCESS) {
                for (const auto& ep : props) {
                    availExt.emplace(ep.extensionName);
                }
            }
        }
    }

    const bool extAccelStruct = availExt.contains(VK_KHR_ACCELERATION_STRUCTURE_EXTENSION_NAME);
    const bool extRayQuery = availExt.contains(VK_KHR_RAY_QUERY_EXTENSION_NAME);
    const bool extDeferred = availExt.contains(VK_KHR_DEFERRED_HOST_OPERATIONS_EXTENSION_NAME);
    const bool extOmm = availExt.contains(VK_EXT_OPACITY_MICROMAP_EXTENSION_NAME);
    const bool extBda = availExt.contains(VK_KHR_BUFFER_DEVICE_ADDRESS_EXTENSION_NAME);

    // Query feature chain
    VkPhysicalDeviceOpacityMicromapFeaturesEXT ommFeats{};
    ommFeats.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_OPACITY_MICROMAP_FEATURES_EXT;

    VkPhysicalDeviceRayQueryFeaturesKHR rqFeats{};
    rqFeats.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_RAY_QUERY_FEATURES_KHR;

    VkPhysicalDeviceAccelerationStructureFeaturesKHR asFeats{};
    asFeats.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_FEATURES_KHR;

    VkPhysicalDeviceVulkan13Features vk13Feats{};
    vk13Feats.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_3_FEATURES;

    VkPhysicalDeviceVulkan12Features vk12Feats{};
    vk12Feats.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES;

    VkPhysicalDeviceVulkan11Features vk11Feats{};
    vk11Feats.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_1_FEATURES;

    VkPhysicalDeviceFeatures2 feats2{};
    feats2.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2;

    void** tail = &feats2.pNext;
    *tail = &vk11Feats; tail = &vk11Feats.pNext;
    *tail = &vk12Feats; tail = &vk12Feats.pNext;
    *tail = &vk13Feats; tail = &vk13Feats.pNext;
    if (extAccelStruct) { *tail = &asFeats; tail = &asFeats.pNext; }
    if (extRayQuery)    { *tail = &rqFeats; tail = &rqFeats.pNext; }
    if (extOmm)         { *tail = &ommFeats; tail = &ommFeats.pNext; }

    pfnFeats2(physicalDevice, &feats2);

    caps.hasBufferDeviceAddress = (vk12Feats.bufferDeviceAddress == VK_TRUE) || extBda;
    caps.hasAccelerationStructure = extAccelStruct && (asFeats.accelerationStructure == VK_TRUE);
    caps.hasRayQuery = extRayQuery && (rqFeats.rayQuery == VK_TRUE);
    caps.hasDeferredHostOperations = extDeferred;
    caps.hasOpacityMicromap = extOmm && (ommFeats.micromap == VK_TRUE);
    caps.hasDynamicRendering = (vk13Feats.dynamicRendering == VK_TRUE);
    caps.hasSynchronization2 = (vk13Feats.synchronization2 == VK_TRUE);
    caps.hasTimelineSemaphore = (vk12Feats.timelineSemaphore == VK_TRUE);
    caps.hasScalarBlockLayout = (vk12Feats.scalarBlockLayout == VK_TRUE);
    caps.hasDescriptorIndexing = (vk12Feats.descriptorIndexing == VK_TRUE);
    caps.hasShaderFloat16 = (vk12Feats.shaderFloat16 == VK_TRUE);

    // Query property chain
    VkPhysicalDeviceOpacityMicromapPropertiesEXT ommProps{};
    ommProps.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_OPACITY_MICROMAP_PROPERTIES_EXT;

    VkPhysicalDeviceAccelerationStructurePropertiesKHR asProps{};
    asProps.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_PROPERTIES_KHR;

    VkPhysicalDeviceSubgroupProperties sgProps{};
    sgProps.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_SUBGROUP_PROPERTIES;

    VkPhysicalDeviceProperties2 props2{};
    props2.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PROPERTIES_2;

    tail = &props2.pNext;
    *tail = &sgProps; tail = &sgProps.pNext;
    if (extAccelStruct) { *tail = &asProps; tail = &asProps.pNext; }
    if (extOmm)         { *tail = &ommProps; tail = &ommProps.pNext; }

    pfnProps2(physicalDevice, &props2);

    caps.vendorId = props2.properties.vendorID;
    caps.deviceId = props2.properties.deviceID;
    caps.apiVersion = props2.properties.apiVersion;
    caps.driverVersion = props2.properties.driverVersion;
    caps.deviceName = props2.properties.deviceName;
    caps.maxComputeSharedMemorySize = props2.properties.limits.maxComputeSharedMemorySize;
    caps.hasSubgroupBasic = (sgProps.supportedOperations & VK_SUBGROUP_FEATURE_BASIC_BIT) != 0;

    if (extAccelStruct) {
        caps.minAccelStructScratchOffsetAlignment =
            std::max<VkDeviceSize>(16, asProps.minAccelerationStructureScratchOffsetAlignment);
        caps.maxGeometryCount = asProps.maxGeometryCount;
        caps.maxInstanceCount = asProps.maxInstanceCount;
        caps.maxPrimitiveCount = asProps.maxPrimitiveCount;
        caps.maxPerStageDescriptorAccelStructs = asProps.maxPerStageDescriptorAccelerationStructures;
    }

    if (extOmm) {
        caps.maxMicromapSubdivisionLevel = ommProps.maxOpacity2StateSubdivisionLevel;
        caps.hasOpacityMicromap2State = caps.hasOpacityMicromap && (ommProps.maxOpacity2StateSubdivisionLevel > 0);
    }

    return caps;
}

bool VkRtDispatch::load(
    VkInstance inInstance,
    VkPhysicalDevice inPhysicalDevice,
    VkDevice inDevice,
    PFN_vkGetInstanceProcAddr getInstanceProcAddr,
    PFN_vkGetDeviceProcAddr getDeviceProcAddr,
    const RtCapabilities& probedCaps)
{
    if (inDevice == VK_NULL_HANDLE || getDeviceProcAddr == nullptr) {
        return false;
    }

    instance = inInstance;
    physicalDevice = inPhysicalDevice;
    device = inDevice;
    pfnGetDeviceProcAddr = getDeviceProcAddr;
    caps = probedCaps;

    if (getInstanceProcAddr != nullptr && inPhysicalDevice != VK_NULL_HANDLE) {
        PFN_vkGetPhysicalDeviceMemoryProperties pfnMemProps = nullptr;
        loadInstanceFn(inInstance, getInstanceProcAddr, "vkGetPhysicalDeviceMemoryProperties", pfnMemProps);
        if (pfnMemProps != nullptr) {
            pfnMemProps(inPhysicalDevice, &memoryProperties);
        }
        loadInstanceFn(inInstance, getInstanceProcAddr, "vkSetDebugUtilsObjectNameEXT", vkSetDebugUtilsObjectNameEXT);
    }

    // Core 1.0 - 1.3 device entry points
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreateBuffer", vkCreateBuffer);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroyBuffer", vkDestroyBuffer);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkGetBufferMemoryRequirements", vkGetBufferMemoryRequirements);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkAllocateMemory", vkAllocateMemory);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkFreeMemory", vkFreeMemory);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkBindBufferMemory", vkBindBufferMemory);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkMapMemory", vkMapMemory);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkUnmapMemory", vkUnmapMemory);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkFlushMappedMemoryRanges", vkFlushMappedMemoryRanges);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkInvalidateMappedMemoryRanges", vkInvalidateMappedMemoryRanges);

    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreateImage", vkCreateImage);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroyImage", vkDestroyImage);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkGetImageMemoryRequirements", vkGetImageMemoryRequirements);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkBindImageMemory", vkBindImageMemory);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreateImageView", vkCreateImageView);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroyImageView", vkDestroyImageView);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreateSampler", vkCreateSampler);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroySampler", vkDestroySampler);

    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreateShaderModule", vkCreateShaderModule);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroyShaderModule", vkDestroyShaderModule);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreateDescriptorSetLayout", vkCreateDescriptorSetLayout);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroyDescriptorSetLayout", vkDestroyDescriptorSetLayout);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreateDescriptorPool", vkCreateDescriptorPool);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroyDescriptorPool", vkDestroyDescriptorPool);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkAllocateDescriptorSets", vkAllocateDescriptorSets);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkFreeDescriptorSets", vkFreeDescriptorSets);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkUpdateDescriptorSets", vkUpdateDescriptorSets);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreatePipelineLayout", vkCreatePipelineLayout);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroyPipelineLayout", vkDestroyPipelineLayout);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreateComputePipelines", vkCreateComputePipelines);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroyPipeline", vkDestroyPipeline);

    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreateQueryPool", vkCreateQueryPool);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroyQueryPool", vkDestroyQueryPool);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkGetQueryPoolResults", vkGetQueryPoolResults);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdResetQueryPool", vkCmdResetQueryPool);

    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdBindPipeline", vkCmdBindPipeline);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdBindDescriptorSets", vkCmdBindDescriptorSets);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdPushConstants", vkCmdPushConstants);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdDispatch", vkCmdDispatch);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdCopyBuffer", vkCmdCopyBuffer);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdPipelineBarrier", vkCmdPipelineBarrier);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdPipelineBarrier2", vkCmdPipelineBarrier2);
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdPipelineBarrier2KHR", vkCmdPipelineBarrier2KHR);

    // Buffer device address (core 1.2 or KHR)
    loadDeviceFn(device, pfnGetDeviceProcAddr, "vkGetBufferDeviceAddress", vkGetBufferDeviceAddress);
    if (vkGetBufferDeviceAddress == nullptr) {
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkGetBufferDeviceAddressKHR", vkGetBufferDeviceAddress);
    }

    // VK_KHR_acceleration_structure
    if (caps.hasAccelerationStructure) {
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreateAccelerationStructureKHR", vkCreateAccelerationStructureKHR);
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroyAccelerationStructureKHR", vkDestroyAccelerationStructureKHR);
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkGetAccelerationStructureBuildSizesKHR", vkGetAccelerationStructureBuildSizesKHR);
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkGetAccelerationStructureDeviceAddressKHR", vkGetAccelerationStructureDeviceAddressKHR);
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdBuildAccelerationStructuresKHR", vkCmdBuildAccelerationStructuresKHR);
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdCopyAccelerationStructureKHR", vkCmdCopyAccelerationStructureKHR);
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdWriteAccelerationStructuresPropertiesKHR", vkCmdWriteAccelerationStructuresPropertiesKHR);
    }

    // VK_EXT_opacity_micromap (optional)
    if (caps.hasOpacityMicromap) {
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCreateMicromapEXT", vkCreateMicromapEXT);
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkDestroyMicromapEXT", vkDestroyMicromapEXT);
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkGetMicromapBuildSizesEXT", vkGetMicromapBuildSizesEXT);
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdBuildMicromapsEXT", vkCmdBuildMicromapsEXT);
        loadDeviceFn(device, pfnGetDeviceProcAddr, "vkCmdWriteMicromapsPropertiesEXT", vkCmdWriteMicromapsPropertiesEXT);
    }

    if (caps.hasOpacityMicromap &&
        (vkCreateMicromapEXT == nullptr || vkCmdBuildMicromapsEXT == nullptr || vkGetMicromapBuildSizesEXT == nullptr)) {
        caps.hasOpacityMicromap = false;
        caps.hasOpacityMicromap2State = false;
        logWarn("VkRtDispatch: VK_EXT_opacity_micromap advertised but entry points missing; falling back to alpha-test ray query.");
    }

    return isValid();
}

void VkRtDispatch::setObjectName(VkObjectType type, uint64_t handle, const char* name) const {
    if (vkSetDebugUtilsObjectNameEXT == nullptr || name == nullptr || handle == 0) {
        return;
    }
    VkDebugUtilsObjectNameInfoEXT info{};
    info.sType = VK_STRUCTURE_TYPE_DEBUG_UTILS_OBJECT_NAME_INFO_EXT;
    info.objectType = type;
    info.objectHandle = handle;
    info.pObjectName = name;
    vkSetDebugUtilsObjectNameEXT(device, &info);
}

void VkRtDispatch::cmdPipelineBarrier2Compat(VkCommandBuffer cmd, const VkDependencyInfo& dep) const {
    if (vkCmdPipelineBarrier2 != nullptr) {
        vkCmdPipelineBarrier2(cmd, &dep);
        return;
    }
    if (vkCmdPipelineBarrier2KHR != nullptr) {
        vkCmdPipelineBarrier2KHR(cmd, &dep);
        return;
    }
    // Conservative Vulkan 1.0 fallback when sync2 is unavailable.
    std::vector<VkMemoryBarrier> memB;
    memB.reserve(dep.memoryBarrierCount);
    for (uint32_t i = 0; i < dep.memoryBarrierCount; ++i) {
        VkMemoryBarrier mb{};
        mb.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER;
        mb.srcAccessMask = static_cast<VkAccessFlags>(dep.pMemoryBarriers[i].srcAccessMask & 0xFFFFFFFFULL);
        mb.dstAccessMask = static_cast<VkAccessFlags>(dep.pMemoryBarriers[i].dstAccessMask & 0xFFFFFFFFULL);
        memB.push_back(mb);
    }
    std::vector<VkBufferMemoryBarrier> bufB;
    bufB.reserve(dep.bufferMemoryBarrierCount);
    for (uint32_t i = 0; i < dep.bufferMemoryBarrierCount; ++i) {
        const auto& src = dep.pBufferMemoryBarriers[i];
        VkBufferMemoryBarrier bb{};
        bb.sType = VK_STRUCTURE_TYPE_BUFFER_MEMORY_BARRIER;
        bb.srcAccessMask = static_cast<VkAccessFlags>(src.srcAccessMask & 0xFFFFFFFFULL);
        bb.dstAccessMask = static_cast<VkAccessFlags>(src.dstAccessMask & 0xFFFFFFFFULL);
        bb.srcQueueFamilyIndex = src.srcQueueFamilyIndex;
        bb.dstQueueFamilyIndex = src.dstQueueFamilyIndex;
        bb.buffer = src.buffer;
        bb.offset = src.offset;
        bb.size = src.size;
        bufB.push_back(bb);
    }
    std::vector<VkImageMemoryBarrier> imgB;
    imgB.reserve(dep.imageMemoryBarrierCount);
    for (uint32_t i = 0; i < dep.imageMemoryBarrierCount; ++i) {
        const auto& src = dep.pImageMemoryBarriers[i];
        VkImageMemoryBarrier ib{};
        ib.sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER;
        ib.srcAccessMask = static_cast<VkAccessFlags>(src.srcAccessMask & 0xFFFFFFFFULL);
        ib.dstAccessMask = static_cast<VkAccessFlags>(src.dstAccessMask & 0xFFFFFFFFULL);
        ib.oldLayout = src.oldLayout;
        ib.newLayout = src.newLayout;
        ib.srcQueueFamilyIndex = src.srcQueueFamilyIndex;
        ib.dstQueueFamilyIndex = src.dstQueueFamilyIndex;
        ib.image = src.image;
        ib.subresourceRange = src.subresourceRange;
        imgB.push_back(ib);
    }
    vkCmdPipelineBarrier(
        cmd,
        VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
        VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
        0,
        static_cast<uint32_t>(memB.size()), memB.empty() ? nullptr : memB.data(),
        static_cast<uint32_t>(bufB.size()), bufB.empty() ? nullptr : bufB.data(),
        static_cast<uint32_t>(imgB.size()), imgB.empty() ? nullptr : imgB.data());
}

uint32_t findMemoryType(
    const VkPhysicalDeviceMemoryProperties& memProps,
    uint32_t typeFilter,
    VkMemoryPropertyFlags properties)
{
    for (uint32_t i = 0; i < memProps.memoryTypeCount; ++i) {
        if ((typeFilter & (1u << i)) != 0u &&
            (memProps.memoryTypes[i].propertyFlags & properties) == properties) {
            return i;
        }
    }
    return std::numeric_limits<uint32_t>::max();
}

VkResult createGpuBuffer(
    const VkRtDispatch& d,
    VkDeviceSize size,
    VkBufferUsageFlags usage,
    VkMemoryPropertyFlags memoryFlags,
    bool allocateDeviceAddress,
    GpuBuffer& outBuffer,
    const char* debugName)
{
    destroyGpuBuffer(d, outBuffer);
    if (!d.isValid() || size == 0) {
        return VK_ERROR_INITIALIZATION_FAILED;
    }

    if (allocateDeviceAddress) {
        usage |= VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT;
    }

    VkBufferCreateInfo bci{};
    bci.sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO;
    bci.size = size;
    bci.usage = usage;
    bci.sharingMode = VK_SHARING_MODE_EXCLUSIVE;

    VkResult res = d.vkCreateBuffer(d.device, &bci, nullptr, &outBuffer.buffer);
    if (res != VK_SUCCESS) {
        return res;
    }

    VkMemoryRequirements req{};
    d.vkGetBufferMemoryRequirements(d.device, outBuffer.buffer, &req);

    const uint32_t memType = findMemoryType(d.memoryProperties, req.memoryTypeBits, memoryFlags);
    if (memType == std::numeric_limits<uint32_t>::max()) {
        destroyGpuBuffer(d, outBuffer);
        return VK_ERROR_OUT_OF_DEVICE_MEMORY;
    }

    VkMemoryAllocateFlagsInfo allocFlags{};
    allocFlags.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_FLAGS_INFO;
    allocFlags.flags = VK_MEMORY_ALLOCATE_DEVICE_ADDRESS_BIT;

    VkMemoryAllocateInfo mai{};
    mai.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO;
    mai.allocationSize = req.size;
    mai.memoryTypeIndex = memType;
    if (allocateDeviceAddress) {
        mai.pNext = &allocFlags;
    }

    res = d.vkAllocateMemory(d.device, &mai, nullptr, &outBuffer.memory);
    if (res != VK_SUCCESS) {
        destroyGpuBuffer(d, outBuffer);
        return res;
    }

    res = d.vkBindBufferMemory(d.device, outBuffer.buffer, outBuffer.memory, 0);
    if (res != VK_SUCCESS) {
        destroyGpuBuffer(d, outBuffer);
        return res;
    }

    outBuffer.size = size;

    if ((memoryFlags & VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT) != 0u) {
        if (d.vkMapMemory == nullptr) {
            destroyGpuBuffer(d, outBuffer);
            return VK_ERROR_INITIALIZATION_FAILED;
        }
        res = d.vkMapMemory(d.device, outBuffer.memory, 0, size, 0, &outBuffer.mapped);
        if (res != VK_SUCCESS || outBuffer.mapped == nullptr) {
            outBuffer.mapped = nullptr;
            destroyGpuBuffer(d, outBuffer);
            return (res != VK_SUCCESS) ? res : VK_ERROR_MEMORY_MAP_FAILED;
        }
    }

    if (allocateDeviceAddress && d.vkGetBufferDeviceAddress != nullptr) {
        VkBufferDeviceAddressInfo bda{};
        bda.sType = VK_STRUCTURE_TYPE_BUFFER_DEVICE_ADDRESS_INFO;
        bda.buffer = outBuffer.buffer;
        outBuffer.deviceAddress = d.vkGetBufferDeviceAddress(d.device, &bda);
    }

    if (debugName != nullptr) {
        d.setObjectName(VK_OBJECT_TYPE_BUFFER, reinterpret_cast<uint64_t>(outBuffer.buffer), debugName);
    }
    return VK_SUCCESS;
}

void destroyGpuBuffer(const VkRtDispatch& d, GpuBuffer& buf) {
    if (!d.isValid()) {
        buf = GpuBuffer{};
        return;
    }
    if (buf.mapped != nullptr && buf.memory != VK_NULL_HANDLE && d.vkUnmapMemory != nullptr) {
        d.vkUnmapMemory(d.device, buf.memory);
    }
    if (buf.buffer != VK_NULL_HANDLE) {
        d.vkDestroyBuffer(d.device, buf.buffer, nullptr);
    }
    if (buf.memory != VK_NULL_HANDLE) {
        d.vkFreeMemory(d.device, buf.memory, nullptr);
    }
    buf = GpuBuffer{};
}

VkResult createGpuImage2D(
    const VkRtDispatch& d,
    uint32_t width,
    uint32_t height,
    VkFormat format,
    VkImageUsageFlags usage,
    GpuImage& outImage,
    const char* debugName)
{
    destroyGpuImage(d, outImage);
    if (!d.isValid() || width == 0 || height == 0) {
        return VK_ERROR_INITIALIZATION_FAILED;
    }

    VkImageCreateInfo ici{};
    ici.sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO;
    ici.imageType = VK_IMAGE_TYPE_2D;
    ici.format = format;
    ici.extent = { width, height, 1 };
    ici.mipLevels = 1;
    ici.arrayLayers = 1;
    ici.samples = VK_SAMPLE_COUNT_1_BIT;
    ici.tiling = VK_IMAGE_TILING_OPTIMAL;
    ici.usage = usage;
    ici.sharingMode = VK_SHARING_MODE_EXCLUSIVE;
    ici.initialLayout = VK_IMAGE_LAYOUT_UNDEFINED;

    VkResult res = d.vkCreateImage(d.device, &ici, nullptr, &outImage.image);
    if (res != VK_SUCCESS) {
        return res;
    }

    VkMemoryRequirements req{};
    d.vkGetImageMemoryRequirements(d.device, outImage.image, &req);

    const uint32_t memType = findMemoryType(d.memoryProperties, req.memoryTypeBits, VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
    if (memType == std::numeric_limits<uint32_t>::max()) {
        destroyGpuImage(d, outImage);
        return VK_ERROR_OUT_OF_DEVICE_MEMORY;
    }

    VkMemoryAllocateInfo mai{};
    mai.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO;
    mai.allocationSize = req.size;
    mai.memoryTypeIndex = memType;

    res = d.vkAllocateMemory(d.device, &mai, nullptr, &outImage.memory);
    if (res != VK_SUCCESS) {
        destroyGpuImage(d, outImage);
        return res;
    }

    res = d.vkBindImageMemory(d.device, outImage.image, outImage.memory, 0);
    if (res != VK_SUCCESS) {
        destroyGpuImage(d, outImage);
        return res;
    }

    VkImageViewCreateInfo vci{};
    vci.sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO;
    vci.image = outImage.image;
    vci.viewType = VK_IMAGE_VIEW_TYPE_2D;
    vci.format = format;
    vci.subresourceRange.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    vci.subresourceRange.baseMipLevel = 0;
    vci.subresourceRange.levelCount = 1;
    vci.subresourceRange.baseArrayLayer = 0;
    vci.subresourceRange.layerCount = 1;

    res = d.vkCreateImageView(d.device, &vci, nullptr, &outImage.view);
    if (res != VK_SUCCESS) {
        destroyGpuImage(d, outImage);
        return res;
    }

    outImage.format = format;
    outImage.width = width;
    outImage.height = height;
    outImage.depth = 1;
    outImage.mipLevels = 1;
    outImage.layout = VK_IMAGE_LAYOUT_UNDEFINED;

    if (debugName != nullptr) {
        d.setObjectName(VK_OBJECT_TYPE_IMAGE, reinterpret_cast<uint64_t>(outImage.image), debugName);
    }
    return VK_SUCCESS;
}

void destroyGpuImage(const VkRtDispatch& d, GpuImage& img) {
    if (!d.isValid()) {
        img = GpuImage{};
        return;
    }
    if (img.view != VK_NULL_HANDLE) {
        d.vkDestroyImageView(d.device, img.view, nullptr);
    }
    if (img.image != VK_NULL_HANDLE) {
        d.vkDestroyImage(d.device, img.image, nullptr);
    }
    if (img.memory != VK_NULL_HANDLE) {
        d.vkFreeMemory(d.device, img.memory, nullptr);
    }
    img = GpuImage{};
}

VkShaderModule createShaderModuleFromSpirv(
    const VkRtDispatch& d,
    std::span<const uint32_t> spirv,
    const char* debugName)
{
    if (!d.isValid() || spirv.empty()) {
        return VK_NULL_HANDLE;
    }
    VkShaderModuleCreateInfo ci{};
    ci.sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO;
    ci.codeSize = spirv.size() * sizeof(uint32_t);
    ci.pCode = spirv.data();
    VkShaderModule mod = VK_NULL_HANDLE;
    if (d.vkCreateShaderModule(d.device, &ci, nullptr, &mod) != VK_SUCCESS) {
        return VK_NULL_HANDLE;
    }
    if (debugName != nullptr) {
        d.setObjectName(VK_OBJECT_TYPE_SHADER_MODULE, reinterpret_cast<uint64_t>(mod), debugName);
    }
    return mod;
}

void transitionImageLayout(
    const VkRtDispatch& d,
    VkCommandBuffer cmd,
    GpuImage& img,
    VkImageLayout newLayout,
    VkPipelineStageFlags2 srcStage,
    VkAccessFlags2 srcAccess,
    VkPipelineStageFlags2 dstStage,
    VkAccessFlags2 dstAccess)
{
    if (!img.valid() || (img.layout == newLayout && srcAccess == 0)) {
        return;
    }
    VkImageMemoryBarrier2 barrier{};
    barrier.sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2;
    barrier.srcStageMask = srcStage;
    barrier.srcAccessMask = srcAccess;
    barrier.dstStageMask = dstStage;
    barrier.dstAccessMask = dstAccess;
    barrier.oldLayout = img.layout;
    barrier.newLayout = newLayout;
    barrier.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.image = img.image;
    barrier.subresourceRange.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
    barrier.subresourceRange.baseMipLevel = 0;
    barrier.subresourceRange.levelCount = img.mipLevels;
    barrier.subresourceRange.baseArrayLayer = 0;
    barrier.subresourceRange.layerCount = 1;

    VkDependencyInfo dep{};
    dep.sType = VK_STRUCTURE_TYPE_DEPENDENCY_INFO;
    dep.imageMemoryBarrierCount = 1;
    dep.pImageMemoryBarriers = &barrier;
    d.cmdPipelineBarrier2Compat(cmd, dep);
    img.layout = newLayout;
}

void insertMemoryBarrier(
    const VkRtDispatch& d,
    VkCommandBuffer cmd,
    VkPipelineStageFlags2 srcStage,
    VkAccessFlags2 srcAccess,
    VkPipelineStageFlags2 dstStage,
    VkAccessFlags2 dstAccess)
{
    VkMemoryBarrier2 barrier{};
    barrier.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER_2;
    barrier.srcStageMask = srcStage;
    barrier.srcAccessMask = srcAccess;
    barrier.dstStageMask = dstStage;
    barrier.dstAccessMask = dstAccess;

    VkDependencyInfo dep{};
    dep.sType = VK_STRUCTURE_TYPE_DEPENDENCY_INFO;
    dep.memoryBarrierCount = 1;
    dep.pMemoryBarriers = &barrier;
    d.cmdPipelineBarrier2Compat(cmd, dep);
}

void insertBufferBarrier(
    const VkRtDispatch& d,
    VkCommandBuffer cmd,
    VkBuffer buffer,
    VkDeviceSize offset,
    VkDeviceSize size,
    VkPipelineStageFlags2 srcStage,
    VkAccessFlags2 srcAccess,
    VkPipelineStageFlags2 dstStage,
    VkAccessFlags2 dstAccess)
{
    VkBufferMemoryBarrier2 barrier{};
    barrier.sType = VK_STRUCTURE_TYPE_BUFFER_MEMORY_BARRIER_2;
    barrier.srcStageMask = srcStage;
    barrier.srcAccessMask = srcAccess;
    barrier.dstStageMask = dstStage;
    barrier.dstAccessMask = dstAccess;
    barrier.srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED;
    barrier.buffer = buffer;
    barrier.offset = offset;
    barrier.size = size;

    VkDependencyInfo dep{};
    dep.sType = VK_STRUCTURE_TYPE_DEPENDENCY_INFO;
    dep.bufferMemoryBarrierCount = 1;
    dep.pBufferMemoryBarriers = &barrier;
    d.cmdPipelineBarrier2Compat(cmd, dep);
}

} // namespace swg::nextgen::gl08::rt

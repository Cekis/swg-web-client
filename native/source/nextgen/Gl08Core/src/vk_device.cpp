#include "vk_device.hpp"

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <iomanip>
#include <limits>
#include <set>
#include <sstream>

#if defined(_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <dlfcn.h>
#endif

namespace swg::nextgen::gl08
{
namespace
{

template <typename FnPtr>
void loadGlobalFn(PFN_vkGetInstanceProcAddr gipa, FnPtr& outFn, const char* name) noexcept
{
    outFn = reinterpret_cast<FnPtr>(gipa(nullptr, name));
}

template <typename FnPtr>
void loadInstanceFn(PFN_vkGetInstanceProcAddr gipa, VkInstance instance, FnPtr& outFn, const char* name) noexcept
{
    outFn = reinterpret_cast<FnPtr>(gipa(instance, name));
}

template <typename FnPtr>
void loadDeviceFn(
    PFN_vkGetDeviceProcAddr gdpa,
    PFN_vkGetInstanceProcAddr gipa,
    VkDevice device,
    VkInstance /*instance*/,
    FnPtr& outFn,
    const char* name) noexcept
{
    PFN_vkVoidFunction fn = gdpa ? gdpa(device, name) : nullptr;
    if (!fn && gipa)
    {
        // Note: fallback uses device? No, vkGetInstanceProcAddr expects instance, handled by wrapper below.
        outFn = nullptr;
        return;
    }
    outFn = reinterpret_cast<FnPtr>(fn);
}

bool hasExtension(const std::vector<VkExtensionProperties>& exts, const char* name) noexcept
{
    for (const auto& ext : exts)
    {
        if (std::strcmp(ext.extensionName, name) == 0)
            return true;
    }
    return false;
}

bool hasLayer(const std::vector<VkLayerProperties>& layers, const char* name) noexcept
{
    for (const auto& layer : layers)
    {
        if (std::strcmp(layer.layerName, name) == 0)
            return true;
    }
    return false;
}

bool detectWineVulkanEnv() noexcept
{
    if (std::getenv("WINE_VK_USE_FSR") != nullptr ||
        std::getenv("WINEPREFIX") != nullptr ||
        std::getenv("STEAM_COMPAT_DATA_PATH") != nullptr ||
        std::getenv("PROTON_LOG") != nullptr)
    {
        return true;
    }
#if defined(_WIN32)
    HMODULE ntdll = GetModuleHandleA("ntdll.dll");
    if (ntdll != nullptr && GetProcAddress(ntdll, "wine_get_version") != nullptr)
        return true;
#endif
    return false;
}

VKAPI_ATTR VkBool32 VKAPI_CALL debugUtilsCallback(
    VkDebugUtilsMessageSeverityFlagBitsEXT severity,
    VkDebugUtilsMessageTypeFlagsEXT /*type*/,
    const VkDebugUtilsMessengerCallbackDataEXT* data,
    void* userData)
{
    auto* logger = static_cast<LogCallback*>(userData);
    if (!logger || !(*logger) || !data || !data->pMessage)
        return VK_FALSE;

    LogSeverity level = LogSeverity::Info;
    if (severity & VK_DEBUG_UTILS_MESSAGE_SEVERITY_ERROR_BIT_EXT)
        level = LogSeverity::Error;
    else if (severity & VK_DEBUG_UTILS_MESSAGE_SEVERITY_WARNING_BIT_EXT)
        level = LogSeverity::Warn;
    else if (severity & VK_DEBUG_UTILS_MESSAGE_SEVERITY_VERBOSE_BIT_EXT)
        level = LogSeverity::Trace;

    (*logger)(level, data->pMessage);
    return VK_FALSE;
}

VkPipelineStageFlagBits toLegacyPipelineStage(VkPipelineStageFlags2 stage2) noexcept
{
    if (stage2 & VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT)
        return VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT;
    if (stage2 & VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT)
        return VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT;
    if (stage2 & VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT)
        return VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT;
    if (stage2 & VK_PIPELINE_STAGE_2_TRANSFER_BIT)
        return VK_PIPELINE_STAGE_TRANSFER_BIT;
    if (stage2 & VK_PIPELINE_STAGE_2_ALL_GRAPHICS_BIT)
        return VK_PIPELINE_STAGE_ALL_GRAPHICS_BIT;
    if (stage2 & VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT)
        return VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT;
    return VK_PIPELINE_STAGE_ALL_COMMANDS_BIT;
}

} // namespace

// ---------------------------------------------------------------------------
// VulkanDispatch
// ---------------------------------------------------------------------------

bool VulkanDispatch::loadGlobal(PFN_vkGetInstanceProcAddr loaderProcAddr)
{
    if (!loaderProcAddr)
        return false;

    vkGetInstanceProcAddr = loaderProcAddr;
    loadGlobalFn(loaderProcAddr, vkEnumerateInstanceVersion, "vkEnumerateInstanceVersion");
    loadGlobalFn(loaderProcAddr, vkEnumerateInstanceExtensionProperties, "vkEnumerateInstanceExtensionProperties");
    loadGlobalFn(loaderProcAddr, vkEnumerateInstanceLayerProperties, "vkEnumerateInstanceLayerProperties");
    loadGlobalFn(loaderProcAddr, vkCreateInstance, "vkCreateInstance");

    return vkCreateInstance != nullptr && vkEnumerateInstanceExtensionProperties != nullptr;
}

void VulkanDispatch::loadInstance(VkInstance instance)
{
    if (!vkGetInstanceProcAddr || instance == VK_NULL_HANDLE)
        return;

    auto gipa = vkGetInstanceProcAddr;
    loadInstanceFn(gipa, instance, vkGetDeviceProcAddr, "vkGetDeviceProcAddr");
    loadInstanceFn(gipa, instance, vkDestroyInstance, "vkDestroyInstance");
    loadInstanceFn(gipa, instance, vkEnumeratePhysicalDevices, "vkEnumeratePhysicalDevices");
    loadInstanceFn(gipa, instance, vkGetPhysicalDeviceProperties, "vkGetPhysicalDeviceProperties");
    loadInstanceFn(gipa, instance, vkGetPhysicalDeviceProperties2, "vkGetPhysicalDeviceProperties2");
    loadInstanceFn(gipa, instance, vkGetPhysicalDeviceFeatures, "vkGetPhysicalDeviceFeatures");
    loadInstanceFn(gipa, instance, vkGetPhysicalDeviceFeatures2, "vkGetPhysicalDeviceFeatures2");
    loadInstanceFn(gipa, instance, vkGetPhysicalDeviceMemoryProperties, "vkGetPhysicalDeviceMemoryProperties");
    loadInstanceFn(gipa, instance, vkGetPhysicalDeviceMemoryProperties2, "vkGetPhysicalDeviceMemoryProperties2");
    if (!vkGetPhysicalDeviceMemoryProperties2)
        loadInstanceFn(gipa, instance, vkGetPhysicalDeviceMemoryProperties2, "vkGetPhysicalDeviceMemoryProperties2KHR");
    loadInstanceFn(gipa, instance, vkGetPhysicalDeviceQueueFamilyProperties, "vkGetPhysicalDeviceQueueFamilyProperties");
    loadInstanceFn(gipa, instance, vkEnumerateDeviceExtensionProperties, "vkEnumerateDeviceExtensionProperties");
    loadInstanceFn(gipa, instance, vkCreateDevice, "vkCreateDevice");

    loadInstanceFn(gipa, instance, vkDestroySurfaceKHR, "vkDestroySurfaceKHR");
    loadInstanceFn(gipa, instance, vkGetPhysicalDeviceSurfaceSupportKHR, "vkGetPhysicalDeviceSurfaceSupportKHR");
    loadInstanceFn(gipa, instance, vkGetPhysicalDeviceSurfaceCapabilitiesKHR, "vkGetPhysicalDeviceSurfaceCapabilitiesKHR");
    loadInstanceFn(gipa, instance, vkGetPhysicalDeviceSurfaceFormatsKHR, "vkGetPhysicalDeviceSurfaceFormatsKHR");
    loadInstanceFn(gipa, instance, vkGetPhysicalDeviceSurfacePresentModesKHR, "vkGetPhysicalDeviceSurfacePresentModesKHR");

#if defined(VK_USE_PLATFORM_WIN32_KHR)
    loadInstanceFn(gipa, instance, vkCreateWin32SurfaceKHR, "vkCreateWin32SurfaceKHR");
#endif

    loadInstanceFn(gipa, instance, vkCreateDebugUtilsMessengerEXT, "vkCreateDebugUtilsMessengerEXT");
    loadInstanceFn(gipa, instance, vkDestroyDebugUtilsMessengerEXT, "vkDestroyDebugUtilsMessengerEXT");
}

void VulkanDispatch::loadDevice(VkDevice device)
{
    if (!vkGetDeviceProcAddr || device == VK_NULL_HANDLE)
        return;

    auto gdpa = vkGetDeviceProcAddr;
    auto gipa = vkGetInstanceProcAddr;

    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyDevice, "vkDestroyDevice");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkGetDeviceQueue, "vkGetDeviceQueue");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDeviceWaitIdle, "vkDeviceWaitIdle");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkQueueSubmit, "vkQueueSubmit");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkQueueSubmit2, "vkQueueSubmit2");
    if (!vkQueueSubmit2)
        loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkQueueSubmit2, "vkQueueSubmit2KHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkQueueWaitIdle, "vkQueueWaitIdle");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkQueuePresentKHR, "vkQueuePresentKHR");

    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateSwapchainKHR, "vkCreateSwapchainKHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroySwapchainKHR, "vkDestroySwapchainKHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkGetSwapchainImagesKHR, "vkGetSwapchainImagesKHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkAcquireNextImageKHR, "vkAcquireNextImageKHR");

    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateImageView, "vkCreateImageView");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyImageView, "vkDestroyImageView");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkGetBufferDeviceAddress, "vkGetBufferDeviceAddress");
    if (!vkGetBufferDeviceAddress)
        loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkGetBufferDeviceAddress, "vkGetBufferDeviceAddressKHR");

    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateCommandPool, "vkCreateCommandPool");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyCommandPool, "vkDestroyCommandPool");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkResetCommandPool, "vkResetCommandPool");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkAllocateCommandBuffers, "vkAllocateCommandBuffers");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkFreeCommandBuffers, "vkFreeCommandBuffers");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkBeginCommandBuffer, "vkBeginCommandBuffer");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkEndCommandBuffer, "vkEndCommandBuffer");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkResetCommandBuffer, "vkResetCommandBuffer");

    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateFence, "vkCreateFence");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyFence, "vkDestroyFence");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkWaitForFences, "vkWaitForFences");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkResetFences, "vkResetFences");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkGetFenceStatus, "vkGetFenceStatus");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateSemaphore, "vkCreateSemaphore");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroySemaphore, "vkDestroySemaphore");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkWaitSemaphores, "vkWaitSemaphores");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkSignalSemaphore, "vkSignalSemaphore");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkGetSemaphoreCounterValue, "vkGetSemaphoreCounterValue");

    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateQueryPool, "vkCreateQueryPool");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyQueryPool, "vkDestroyQueryPool");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkResetQueryPool, "vkResetQueryPool");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkGetQueryPoolResults, "vkGetQueryPoolResults");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdResetQueryPool, "vkCmdResetQueryPool");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdWriteTimestamp, "vkCmdWriteTimestamp");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdWriteTimestamp2, "vkCmdWriteTimestamp2");
    if (!vkCmdWriteTimestamp2)
        loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdWriteTimestamp2, "vkCmdWriteTimestamp2KHR");

    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdPipelineBarrier2, "vkCmdPipelineBarrier2");
    if (!vkCmdPipelineBarrier2)
        loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdPipelineBarrier2, "vkCmdPipelineBarrier2KHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdBeginRendering, "vkCmdBeginRendering");
    if (!vkCmdBeginRendering)
        loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdBeginRendering, "vkCmdBeginRenderingKHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdEndRendering, "vkCmdEndRendering");
    if (!vkCmdEndRendering)
        loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdEndRendering, "vkCmdEndRenderingKHR");

    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateDescriptorSetLayout, "vkCreateDescriptorSetLayout");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyDescriptorSetLayout, "vkDestroyDescriptorSetLayout");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateDescriptorPool, "vkCreateDescriptorPool");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyDescriptorPool, "vkDestroyDescriptorPool");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkResetDescriptorPool, "vkResetDescriptorPool");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkAllocateDescriptorSets, "vkAllocateDescriptorSets");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkUpdateDescriptorSets, "vkUpdateDescriptorSets");

    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreatePipelineLayout, "vkCreatePipelineLayout");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyPipelineLayout, "vkDestroyPipelineLayout");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreatePipelineCache, "vkCreatePipelineCache");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyPipelineCache, "vkDestroyPipelineCache");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkGetPipelineCacheData, "vkGetPipelineCacheData");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkMergePipelineCaches, "vkMergePipelineCaches");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateShaderModule, "vkCreateShaderModule");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyShaderModule, "vkDestroyShaderModule");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateGraphicsPipelines, "vkCreateGraphicsPipelines");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateComputePipelines, "vkCreateComputePipelines");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyPipeline, "vkDestroyPipeline");

    // Optional extensions
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkSetDebugUtilsObjectNameEXT, "vkSetDebugUtilsObjectNameEXT");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdBeginDebugUtilsLabelEXT, "vkCmdBeginDebugUtilsLabelEXT");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdEndDebugUtilsLabelEXT, "vkCmdEndDebugUtilsLabelEXT");

    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdSetFragmentShadingRateKHR, "vkCmdSetFragmentShadingRateKHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateAccelerationStructureKHR, "vkCreateAccelerationStructureKHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyAccelerationStructureKHR, "vkDestroyAccelerationStructureKHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkGetAccelerationStructureBuildSizesKHR, "vkGetAccelerationStructureBuildSizesKHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdBuildAccelerationStructuresKHR, "vkCmdBuildAccelerationStructuresKHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkGetAccelerationStructureDeviceAddressKHR, "vkGetAccelerationStructureDeviceAddressKHR");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCreateMicromapEXT, "vkCreateMicromapEXT");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkDestroyMicromapEXT, "vkDestroyMicromapEXT");
    loadDeviceFn(gdpa, gipa, device, VK_NULL_HANDLE, vkCmdBuildMicromapsEXT, "vkCmdBuildMicromapsEXT");
}

// ---------------------------------------------------------------------------
// TimestampQueryPool
// ---------------------------------------------------------------------------

bool TimestampQueryPool::initialize(
    const VulkanDispatch& dispatch,
    VkDevice device,
    uint32_t framesInFlight,
    uint32_t queriesPerFrame,
    float timestampPeriodNs,
    uint32_t timestampValidBits)
{
    if (framesInFlight == 0 || queriesPerFrame == 0 || timestampValidBits == 0 || !dispatch.vkCreateQueryPool)
        return false;

    m_framesInFlight = framesInFlight;
    m_queriesPerFrame = queriesPerFrame;
    m_timestampPeriodNs = timestampPeriodNs;
    m_timestampValidBits = timestampValidBits;
    m_frameCursors.assign(framesInFlight, 0u);

    VkQueryPoolCreateInfo ci{};
    ci.sType = VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO;
    ci.queryType = VK_QUERY_TYPE_TIMESTAMP;
    ci.queryCount = framesInFlight * queriesPerFrame;

    return dispatch.vkCreateQueryPool(device, &ci, nullptr, &m_pool) == VK_SUCCESS;
}

void TimestampQueryPool::destroy(const VulkanDispatch& dispatch, VkDevice device)
{
    if (m_pool != VK_NULL_HANDLE && dispatch.vkDestroyQueryPool)
    {
        dispatch.vkDestroyQueryPool(device, m_pool, nullptr);
        m_pool = VK_NULL_HANDLE;
    }
    m_frameCursors.clear();
    m_framesInFlight = 0;
    m_queriesPerFrame = 0;
}

void TimestampQueryPool::resetFrame(const VulkanDispatch& dispatch, VkCommandBuffer cmd, uint32_t frameIndex)
{
    if (m_pool == VK_NULL_HANDLE || frameIndex >= m_framesInFlight)
        return;

    m_frameCursors[frameIndex] = 0u;
    if (dispatch.vkCmdResetQueryPool)
    {
        dispatch.vkCmdResetQueryPool(cmd, m_pool, frameIndex * m_queriesPerFrame, m_queriesPerFrame);
    }
}

uint32_t TimestampQueryPool::allocateSlot(uint32_t frameIndex)
{
    if (frameIndex >= m_frameCursors.size())
        return UINT32_MAX;

    uint32_t& cursor = m_frameCursors[frameIndex];
    if (cursor >= m_queriesPerFrame)
        return UINT32_MAX;

    return cursor++;
}

void TimestampQueryPool::writeTimestamp(
    const VulkanDispatch& dispatch,
    VkCommandBuffer cmd,
    VkPipelineStageFlags2 stage,
    uint32_t frameIndex,
    uint32_t slotIndex)
{
    if (m_pool == VK_NULL_HANDLE || frameIndex >= m_framesInFlight || slotIndex >= m_queriesPerFrame)
        return;

    const uint32_t queryIndex = frameIndex * m_queriesPerFrame + slotIndex;
    if (dispatch.vkCmdWriteTimestamp2)
    {
        dispatch.vkCmdWriteTimestamp2(cmd, stage, m_pool, queryIndex);
    }
    else if (dispatch.vkCmdWriteTimestamp)
    {
        dispatch.vkCmdWriteTimestamp(cmd, toLegacyPipelineStage(stage), m_pool, queryIndex);
    }
}

bool TimestampQueryPool::readFrameRaw(
    const VulkanDispatch& dispatch,
    VkDevice device,
    uint32_t frameIndex,
    std::vector<uint64_t>& outTicks) const
{
    outTicks.clear();
    if (m_pool == VK_NULL_HANDLE || frameIndex >= m_framesInFlight || !dispatch.vkGetQueryPoolResults)
        return false;

    const uint32_t count = m_frameCursors[frameIndex];
    if (count == 0)
        return true;

    outTicks.resize(count, 0);
    const VkResult res = dispatch.vkGetQueryPoolResults(
        device,
        m_pool,
        frameIndex * m_queriesPerFrame,
        count,
        count * sizeof(uint64_t),
        outTicks.data(),
        sizeof(uint64_t),
        VK_QUERY_RESULT_64_BIT);

    return res == VK_SUCCESS || res == VK_NOT_READY;
}

double TimestampQueryPool::ticksToMilliseconds(uint64_t startTicks, uint64_t endTicks) const noexcept
{
    if (m_timestampValidBits == 0 || m_timestampPeriodNs <= 0.0f)
        return 0.0;

    const uint64_t mask = (m_timestampValidBits >= 64)
        ? std::numeric_limits<uint64_t>::max()
        : ((uint64_t{1} << m_timestampValidBits) - 1ull);

    const uint64_t delta = (endTicks - startTicks) & mask;
    return (static_cast<double>(delta) * static_cast<double>(m_timestampPeriodNs)) * 1.0e-6;
}

// ---------------------------------------------------------------------------
// VkDeviceContext
// ---------------------------------------------------------------------------

VkDeviceContext::~VkDeviceContext()
{
    shutdown();
}

void VkDeviceContext::log(LogSeverity severity, std::string_view message) const
{
    if (m_logger)
        m_logger(severity, message);
}

bool VkDeviceContext::loadVulkanLoader(PFN_vkGetInstanceProcAddr overrideProc)
{
    if (overrideProc)
        return m_dispatch.loadGlobal(overrideProc);

#if defined(_WIN32)
    HMODULE mod = LoadLibraryA("vulkan-1.dll");
    if (!mod)
    {
        log(LogSeverity::Error, "Failed to load vulkan-1.dll (winevulkan / Windows Vulkan loader)");
        return false;
    }
    m_vulkanModule = static_cast<void*>(mod);
    auto gipa = reinterpret_cast<PFN_vkGetInstanceProcAddr>(GetProcAddress(mod, "vkGetInstanceProcAddr"));
#else
    void* mod = dlopen("libvulkan.so.1", RTLD_NOW | RTLD_LOCAL);
    if (!mod)
        mod = dlopen("libvulkan.so", RTLD_NOW | RTLD_LOCAL);
    if (!mod)
    {
        log(LogSeverity::Error, "Failed to load libvulkan.so.1");
        return false;
    }
    m_vulkanModule = mod;
    auto gipa = reinterpret_cast<PFN_vkGetInstanceProcAddr>(dlsym(mod, "vkGetInstanceProcAddr"));
#endif

    if (!gipa)
    {
        log(LogSeverity::Error, "Failed to resolve vkGetInstanceProcAddr from Vulkan loader");
        unloadVulkanLoader();
        return false;
    }

    return m_dispatch.loadGlobal(gipa);
}

void VkDeviceContext::unloadVulkanLoader()
{
    if (!m_vulkanModule)
        return;

#if defined(_WIN32)
    FreeLibrary(static_cast<HMODULE>(m_vulkanModule));
#else
    dlclose(m_vulkanModule);
#endif
    m_vulkanModule = nullptr;
}

bool VkDeviceContext::createInstance(const VkDeviceConfig& config)
{
    uint32_t instanceVersion = VK_API_VERSION_1_0;
    if (m_dispatch.vkEnumerateInstanceVersion)
        m_dispatch.vkEnumerateInstanceVersion(&instanceVersion);

    const uint32_t targetApi = (instanceVersion >= VK_API_VERSION_1_3) ? VK_API_VERSION_1_3 : instanceVersion;

    uint32_t extCount = 0;
    m_dispatch.vkEnumerateInstanceExtensionProperties(nullptr, &extCount, nullptr);
    std::vector<VkExtensionProperties> availableExts(extCount);
    if (extCount > 0)
        m_dispatch.vkEnumerateInstanceExtensionProperties(nullptr, &extCount, availableExts.data());

    uint32_t layerCount = 0;
    std::vector<VkLayerProperties> availableLayers;
    if (m_dispatch.vkEnumerateInstanceLayerProperties)
    {
        m_dispatch.vkEnumerateInstanceLayerProperties(&layerCount, nullptr);
        availableLayers.resize(layerCount);
        if (layerCount > 0)
            m_dispatch.vkEnumerateInstanceLayerProperties(&layerCount, availableLayers.data());
    }

    std::vector<const char*> enabledExts;
    if (hasExtension(availableExts, VK_KHR_SURFACE_EXTENSION_NAME))
        enabledExts.push_back(VK_KHR_SURFACE_EXTENSION_NAME);
#if defined(VK_USE_PLATFORM_WIN32_KHR)
    if (hasExtension(availableExts, VK_KHR_WIN32_SURFACE_EXTENSION_NAME))
        enabledExts.push_back(VK_KHR_WIN32_SURFACE_EXTENSION_NAME);
#endif

    std::vector<const char*> enabledLayers;
    const bool enableDebugUtils = config.enableValidation && hasExtension(availableExts, VK_EXT_DEBUG_UTILS_EXTENSION_NAME);
    if (enableDebugUtils)
    {
        enabledExts.push_back(VK_EXT_DEBUG_UTILS_EXTENSION_NAME);
        m_caps.hasDebugUtilsExt = true;
        m_caps.debugUtilsEnabled = true;
    }
    if (config.enableValidation && hasLayer(availableLayers, "VK_LAYER_KHRONOS_validation"))
    {
        enabledLayers.push_back("VK_LAYER_KHRONOS_validation");
    }

    VkApplicationInfo appInfo{};
    appInfo.sType = VK_STRUCTURE_TYPE_APPLICATION_INFO;
    appInfo.pApplicationName = config.appName.c_str();
    appInfo.applicationVersion = config.appVersion;
    appInfo.pEngineName = config.engineName.c_str();
    appInfo.engineVersion = config.engineVersion;
    appInfo.apiVersion = targetApi;

    VkInstanceCreateInfo ci{};
    ci.sType = VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO;
    ci.pApplicationInfo = &appInfo;
    ci.enabledExtensionCount = static_cast<uint32_t>(enabledExts.size());
    ci.ppEnabledExtensionNames = enabledExts.empty() ? nullptr : enabledExts.data();
    ci.enabledLayerCount = static_cast<uint32_t>(enabledLayers.size());
    ci.ppEnabledLayerNames = enabledLayers.empty() ? nullptr : enabledLayers.data();

    const VkResult res = m_dispatch.vkCreateInstance(&ci, nullptr, &m_instance);
    if (res != VK_SUCCESS)
    {
        log(LogSeverity::Error, "vkCreateInstance failed");
        return false;
    }

    m_dispatch.loadInstance(m_instance);

    if (enableDebugUtils && m_dispatch.vkCreateDebugUtilsMessengerEXT)
    {
        VkDebugUtilsMessengerCreateInfoEXT msgCi{};
        msgCi.sType = VK_STRUCTURE_TYPE_DEBUG_UTILS_MESSENGER_CREATE_INFO_EXT;
        msgCi.messageSeverity =
            VK_DEBUG_UTILS_MESSAGE_SEVERITY_WARNING_BIT_EXT |
            VK_DEBUG_UTILS_MESSAGE_SEVERITY_ERROR_BIT_EXT;
        msgCi.messageType =
            VK_DEBUG_UTILS_MESSAGE_TYPE_GENERAL_BIT_EXT |
            VK_DEBUG_UTILS_MESSAGE_TYPE_VALIDATION_BIT_EXT |
            VK_DEBUG_UTILS_MESSAGE_TYPE_PERFORMANCE_BIT_EXT;
        msgCi.pfnUserCallback = debugUtilsCallback;
        msgCi.pUserData = &m_logger;
        m_dispatch.vkCreateDebugUtilsMessengerEXT(m_instance, &msgCi, nullptr, &m_debugMessenger);
    }

    return true;
}

void VkDeviceContext::probeCapabilities(VkPhysicalDevice device, bool checkExtensions)
{
    FeatureCapabilities caps{};
    caps.wineVulkanDetected = detectWineVulkanEnv();

    VkPhysicalDeviceProperties2 props2{};
    props2.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PROPERTIES_2;

    VkPhysicalDeviceDescriptorIndexingProperties indexingProps{};
    indexingProps.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_DESCRIPTOR_INDEXING_PROPERTIES;
    props2.pNext = &indexingProps;

    if (m_dispatch.vkGetPhysicalDeviceProperties2)
    {
        m_dispatch.vkGetPhysicalDeviceProperties2(device, &props2);
    }
    else
    {
        m_dispatch.vkGetPhysicalDeviceProperties(device, &props2.properties);
    }

    const auto& p = props2.properties;
    caps.apiVersion = p.apiVersion;
    caps.vendorId = p.vendorID;
    caps.deviceId = p.deviceID;
    caps.driverVersion = p.driverVersion;
    std::memcpy(caps.pipelineCacheUuid, p.pipelineCacheUUID, VK_UUID_SIZE);
    std::memcpy(caps.deviceName, p.deviceName, VK_MAX_PHYSICAL_DEVICE_NAME_SIZE - 1);
    caps.deviceName[VK_MAX_PHYSICAL_DEVICE_NAME_SIZE - 1] = '\0';
    caps.timestampPeriodNs = p.limits.timestampPeriod;

    caps.maxUpdateAfterBindSampledImages = indexingProps.maxDescriptorSetUpdateAfterBindSampledImages;
    caps.maxUpdateAfterBindStorageImages = indexingProps.maxDescriptorSetUpdateAfterBindStorageImages;
    caps.maxUpdateAfterBindSamplers = indexingProps.maxDescriptorSetUpdateAfterBindSamplers;
    caps.maxUpdateAfterBindStorageBuffers = indexingProps.maxDescriptorSetUpdateAfterBindStorageBuffers;
    caps.maxPerStageUpdateAfterBindResources = indexingProps.maxPerStageDescriptorUpdateAfterBindSampledImages;

    // Query queue timestamp valid bits from graphics queue family
    const QueueFamilySelection qf = selectQueueFamilies(device);
    if (qf.graphics != kInvalidQueueFamily)
    {
        uint32_t qCount = 0;
        m_dispatch.vkGetPhysicalDeviceQueueFamilyProperties(device, &qCount, nullptr);
        std::vector<VkQueueFamilyProperties> qProps(qCount);
        m_dispatch.vkGetPhysicalDeviceQueueFamilyProperties(device, &qCount, qProps.data());
        if (qf.graphics < qProps.size())
            caps.timestampValidBits = qProps[qf.graphics].timestampValidBits;
    }

    // Enumerate device extensions
    std::vector<VkExtensionProperties> deviceExts;
    if (checkExtensions && m_dispatch.vkEnumerateDeviceExtensionProperties)
    {
        uint32_t extCount = 0;
        m_dispatch.vkEnumerateDeviceExtensionProperties(device, nullptr, &extCount, nullptr);
        deviceExts.resize(extCount);
        if (extCount > 0)
            m_dispatch.vkEnumerateDeviceExtensionProperties(device, nullptr, &extCount, deviceExts.data());
    }

    caps.hasAccelerationStructureExt = hasExtension(deviceExts, VK_KHR_ACCELERATION_STRUCTURE_EXTENSION_NAME);
    caps.hasRayQueryExt = hasExtension(deviceExts, VK_KHR_RAY_QUERY_EXTENSION_NAME);
    caps.hasOpacityMicromapExt = hasExtension(deviceExts, VK_EXT_OPACITY_MICROMAP_EXTENSION_NAME);
    caps.hasFragmentShadingRateExt = hasExtension(deviceExts, VK_KHR_FRAGMENT_SHADING_RATE_EXTENSION_NAME);
    caps.hasMemoryBudgetExt = hasExtension(deviceExts, VK_EXT_MEMORY_BUDGET_EXTENSION_NAME);

    // Probe feature chain
    VkPhysicalDeviceVulkan13Features feat13{};
    feat13.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_3_FEATURES;

    VkPhysicalDeviceVulkan12Features feat12{};
    feat12.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES;
    feat13.pNext = &feat12;

    VkPhysicalDeviceAccelerationStructureFeaturesKHR featAS{};
    featAS.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_FEATURES_KHR;

    VkPhysicalDeviceRayQueryFeaturesKHR featRQ{};
    featRQ.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_RAY_QUERY_FEATURES_KHR;

    VkPhysicalDeviceOpacityMicromapFeaturesEXT featOMM{};
    featOMM.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_OPACITY_MICROMAP_FEATURES_EXT;

    VkPhysicalDeviceFragmentShadingRateFeaturesKHR featFSR{};
    featFSR.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FRAGMENT_SHADING_RATE_FEATURES_KHR;

    void** tail = &feat12.pNext;
    if (caps.hasAccelerationStructureExt)
    {
        *tail = &featAS;
        tail = &featAS.pNext;
    }
    if (caps.hasRayQueryExt)
    {
        *tail = &featRQ;
        tail = &featRQ.pNext;
    }
    if (caps.hasOpacityMicromapExt)
    {
        *tail = &featOMM;
        tail = &featOMM.pNext;
    }
    if (caps.hasFragmentShadingRateExt)
    {
        *tail = &featFSR;
        tail = &featFSR.pNext;
    }

    VkPhysicalDeviceFeatures2 feat2{};
    feat2.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2;
    feat2.pNext = &feat13;

    if (m_dispatch.vkGetPhysicalDeviceFeatures2)
    {
        m_dispatch.vkGetPhysicalDeviceFeatures2(device, &feat2);
    }

    caps.dynamicRendering =
        (feat13.dynamicRendering == VK_TRUE) || hasExtension(deviceExts, VK_KHR_DYNAMIC_RENDERING_EXTENSION_NAME);
    caps.synchronization2 =
        (feat13.synchronization2 == VK_TRUE) || hasExtension(deviceExts, VK_KHR_SYNCHRONIZATION_2_EXTENSION_NAME);
    caps.bufferDeviceAddress =
        (feat12.bufferDeviceAddress == VK_TRUE) || hasExtension(deviceExts, VK_KHR_BUFFER_DEVICE_ADDRESS_EXTENSION_NAME);
    caps.timelineSemaphore = (feat12.timelineSemaphore == VK_TRUE);
    caps.descriptorIndexing =
        (feat12.descriptorIndexing == VK_TRUE) || hasExtension(deviceExts, VK_EXT_DESCRIPTOR_INDEXING_EXTENSION_NAME);

    caps.descriptorUpdateAfterBind =
        (feat12.descriptorBindingSampledImageUpdateAfterBind == VK_TRUE) &&
        (feat12.descriptorBindingStorageImageUpdateAfterBind == VK_TRUE) &&
        (feat12.descriptorBindingStorageBufferUpdateAfterBind == VK_TRUE);
    caps.runtimeDescriptorArray = (feat12.runtimeDescriptorArray == VK_TRUE);
    caps.descriptorBindingPartiallyBound = (feat12.descriptorBindingPartiallyBound == VK_TRUE);
    caps.descriptorBindingVariableDescriptorCount = (feat12.descriptorBindingVariableDescriptorCount == VK_TRUE);
    caps.descriptorBindingUpdateUnusedWhilePending = (feat12.descriptorBindingUpdateUnusedWhilePending == VK_TRUE);

    caps.hasAccelerationStructureExt = caps.hasAccelerationStructureExt && (featAS.accelerationStructure == VK_TRUE);
    caps.hasRayQueryExt = caps.hasRayQueryExt && (featRQ.rayQuery == VK_TRUE);
    caps.hasOpacityMicromapExt = caps.hasOpacityMicromapExt && (featOMM.micromap == VK_TRUE);
    caps.hasFragmentShadingRateExt = caps.hasFragmentShadingRateExt &&
        (featFSR.attachmentFragmentShadingRate == VK_TRUE || featFSR.pipelineFragmentShadingRate == VK_TRUE);
    caps.attachmentFragmentShadingRate = (featFSR.attachmentFragmentShadingRate == VK_TRUE);
    caps.primitiveFragmentShadingRate = (featFSR.primitiveFragmentShadingRate == VK_TRUE);
    caps.pipelineFragmentShadingRate = (featFSR.pipelineFragmentShadingRate == VK_TRUE);

    caps.hasDebugUtilsExt = m_caps.hasDebugUtilsExt;
    caps.debugUtilsEnabled = m_caps.debugUtilsEnabled;
    m_caps = caps;
}

QueueFamilySelection VkDeviceContext::selectQueueFamilies(VkPhysicalDevice device) const
{
    QueueFamilySelection sel{};

    uint32_t qCount = 0;
    m_dispatch.vkGetPhysicalDeviceQueueFamilyProperties(device, &qCount, nullptr);
    if (qCount == 0)
        return sel;

    std::vector<VkQueueFamilyProperties> props(qCount);
    m_dispatch.vkGetPhysicalDeviceQueueFamilyProperties(device, &qCount, props.data());

    // 1. Graphics queue (prefer one that also supports present when surface exists)
    for (uint32_t i = 0; i < qCount; ++i)
    {
        if (props[i].queueCount == 0)
            continue;
        if (props[i].queueFlags & VK_QUEUE_GRAPHICS_BIT)
        {
            VkBool32 supportsPresent = VK_FALSE;
            if (m_surface != VK_NULL_HANDLE && m_dispatch.vkGetPhysicalDeviceSurfaceSupportKHR)
                m_dispatch.vkGetPhysicalDeviceSurfaceSupportKHR(device, i, m_surface, &supportsPresent);

            if (sel.graphics == kInvalidQueueFamily || (supportsPresent == VK_TRUE && sel.present == kInvalidQueueFamily))
            {
                sel.graphics = i;
                if (supportsPresent == VK_TRUE)
                    sel.present = i;
            }
        }
    }

    // Fallback present queue if graphics family cannot present
    if (m_surface != VK_NULL_HANDLE && sel.present == kInvalidQueueFamily && m_dispatch.vkGetPhysicalDeviceSurfaceSupportKHR)
    {
        for (uint32_t i = 0; i < qCount; ++i)
        {
            VkBool32 supportsPresent = VK_FALSE;
            m_dispatch.vkGetPhysicalDeviceSurfaceSupportKHR(device, i, m_surface, &supportsPresent);
            if (supportsPresent == VK_TRUE)
            {
                sel.present = i;
                break;
            }
        }
    }

    // 2. Async Compute queue: prefer dedicated compute-only family (no graphics bit)
    for (uint32_t i = 0; i < qCount; ++i)
    {
        if (props[i].queueCount == 0)
            continue;
        const VkQueueFlags flags = props[i].queueFlags;
        if ((flags & VK_QUEUE_COMPUTE_BIT) && !(flags & VK_QUEUE_GRAPHICS_BIT))
        {
            sel.compute = i;
            sel.hasDedicatedAsyncCompute = true;
            break;
        }
    }
    if (sel.compute == kInvalidQueueFamily)
    {
        sel.compute = sel.graphics;
        sel.hasDedicatedAsyncCompute = (sel.graphics != kInvalidQueueFamily && props[sel.graphics].queueCount > 1);
    }

    // 3. Dedicated Transfer queue: prefer transfer-only family (no graphics, no compute)
    for (uint32_t i = 0; i < qCount; ++i)
    {
        if (props[i].queueCount == 0)
            continue;
        const VkQueueFlags flags = props[i].queueFlags;
        if ((flags & VK_QUEUE_TRANSFER_BIT) && !(flags & VK_QUEUE_GRAPHICS_BIT) && !(flags & VK_QUEUE_COMPUTE_BIT))
        {
            sel.transfer = i;
            sel.hasDedicatedTransfer = true;
            break;
        }
    }
    if (sel.transfer == kInvalidQueueFamily)
    {
        for (uint32_t i = 0; i < qCount; ++i)
        {
            if (props[i].queueCount == 0 || i == sel.graphics || i == sel.compute)
                continue;
            if (props[i].queueFlags & VK_QUEUE_TRANSFER_BIT)
            {
                sel.transfer = i;
                sel.hasDedicatedTransfer = true;
                break;
            }
        }
    }
    if (sel.transfer == kInvalidQueueFamily)
    {
        sel.transfer = sel.graphics;
        sel.hasDedicatedTransfer = false;
    }

    return sel;
}

bool VkDeviceContext::pickPhysicalDevice(bool requireSwapchain)
{
    uint32_t devCount = 0;
    if (m_dispatch.vkEnumeratePhysicalDevices(m_instance, &devCount, nullptr) != VK_SUCCESS || devCount == 0)
    {
        log(LogSeverity::Error, "No Vulkan physical devices found");
        return false;
    }

    std::vector<VkPhysicalDevice> devices(devCount);
    m_dispatch.vkEnumeratePhysicalDevices(m_instance, &devCount, devices.data());

    VkPhysicalDevice bestDevice = VK_NULL_HANDLE;
    int64_t bestScore = -1;

    for (VkPhysicalDevice dev : devices)
    {
        VkPhysicalDeviceProperties props{};
        m_dispatch.vkGetPhysicalDeviceProperties(dev, &props);

        const QueueFamilySelection qf = selectQueueFamilies(dev);
        if (qf.graphics == kInvalidQueueFamily)
            continue;
        if (requireSwapchain && m_surface != VK_NULL_HANDLE && qf.present == kInvalidQueueFamily)
            continue;

        uint32_t extCount = 0;
        m_dispatch.vkEnumerateDeviceExtensionProperties(dev, nullptr, &extCount, nullptr);
        std::vector<VkExtensionProperties> exts(extCount);
        if (extCount > 0)
            m_dispatch.vkEnumerateDeviceExtensionProperties(dev, nullptr, &extCount, exts.data());

        if (requireSwapchain && !hasExtension(exts, VK_KHR_SWAPCHAIN_EXTENSION_NAME))
            continue;

        int64_t score = 0;
        if (props.deviceType == VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU)
            score += 10000;
        else if (props.deviceType == VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU)
            score += 1000;

        if (props.apiVersion >= VK_API_VERSION_1_3)
            score += 5000;
        if (props.vendorID == 0x10DE) // NVIDIA (e.g. RTX 4080)
            score += 500;
        if (hasExtension(exts, VK_KHR_RAY_QUERY_EXTENSION_NAME))
            score += 200;
        if (hasExtension(exts, VK_KHR_ACCELERATION_STRUCTURE_EXTENSION_NAME))
            score += 200;
        if (hasExtension(exts, VK_EXT_OPACITY_MICROMAP_EXTENSION_NAME))
            score += 100;
        if (hasExtension(exts, VK_KHR_FRAGMENT_SHADING_RATE_EXTENSION_NAME))
            score += 100;
        if (qf.hasDedicatedAsyncCompute)
            score += 150;
        if (qf.hasDedicatedTransfer)
            score += 100;

        if (score > bestScore)
        {
            bestScore = score;
            bestDevice = dev;
        }
    }

    if (bestDevice == VK_NULL_HANDLE)
    {
        log(LogSeverity::Error, "No suitable Vulkan physical device found");
        return false;
    }

    m_physicalDevice = bestDevice;
    m_dispatch.vkGetPhysicalDeviceMemoryProperties(m_physicalDevice, &m_memoryProps);
    m_queueFamilies = selectQueueFamilies(m_physicalDevice);
    probeCapabilities(m_physicalDevice, true);

    std::ostringstream oss;
    oss << "Selected GPU: " << m_caps.deviceName
        << " (API " << VK_API_VERSION_MAJOR(m_caps.apiVersion) << "."
        << VK_API_VERSION_MINOR(m_caps.apiVersion) << "."
        << VK_API_VERSION_PATCH(m_caps.apiVersion)
        << ", winevulkan=" << (m_caps.wineVulkanDetected ? "yes" : "no")
        << ", asyncCompute=" << (m_queueFamilies.hasDedicatedAsyncCompute ? "dedicated" : "shared")
        << ", transfer=" << (m_queueFamilies.hasDedicatedTransfer ? "dedicated" : "shared") << ")";
    log(LogSeverity::Info, oss.str());

    return true;
}

bool VkDeviceContext::createLogicalDevice(const VkDeviceConfig& config)
{
    uint32_t qCount = 0;
    m_dispatch.vkGetPhysicalDeviceQueueFamilyProperties(m_physicalDevice, &qCount, nullptr);
    std::vector<VkQueueFamilyProperties> qProps(qCount);
    m_dispatch.vkGetPhysicalDeviceQueueFamilyProperties(m_physicalDevice, &qCount, qProps.data());

    // Build queue create infos with unique family indices
    std::set<uint32_t> uniqueFamilies;
    uniqueFamilies.insert(m_queueFamilies.graphics);
    uniqueFamilies.insert(m_queueFamilies.compute);
    uniqueFamilies.insert(m_queueFamilies.transfer);
    if (m_queueFamilies.present != kInvalidQueueFamily)
        uniqueFamilies.insert(m_queueFamilies.present);

    std::array<float, 2> queuePriorities{1.0f, 0.8f};
    std::vector<VkDeviceQueueCreateInfo> queueInfos;
    queueInfos.reserve(uniqueFamilies.size());

    uint32_t computeQueueIndex = 0;
    for (uint32_t family : uniqueFamilies)
    {
        uint32_t count = 1;
        if (family == m_queueFamilies.graphics &&
            m_queueFamilies.compute == m_queueFamilies.graphics &&
            qProps[family].queueCount > 1)
        {
            count = 2;
            computeQueueIndex = 1;
        }
        VkDeviceQueueCreateInfo qci{};
        qci.sType = VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO;
        qci.queueFamilyIndex = family;
        qci.queueCount = count;
        qci.pQueuePriorities = queuePriorities.data();
        queueInfos.push_back(qci);
    }

    // Extensions
    uint32_t extCount = 0;
    m_dispatch.vkEnumerateDeviceExtensionProperties(m_physicalDevice, nullptr, &extCount, nullptr);
    std::vector<VkExtensionProperties> availableExts(extCount);
    if (extCount > 0)
        m_dispatch.vkEnumerateDeviceExtensionProperties(m_physicalDevice, nullptr, &extCount, availableExts.data());

    std::vector<const char*> enabledExts;
    if (config.requireSwapchain && hasExtension(availableExts, VK_KHR_SWAPCHAIN_EXTENSION_NAME))
        enabledExts.push_back(VK_KHR_SWAPCHAIN_EXTENSION_NAME);

    if (m_caps.hasMemoryBudgetExt &&
        m_caps.apiVersion >= VK_API_VERSION_1_1 &&
        m_dispatch.vkGetPhysicalDeviceMemoryProperties2 &&
        hasExtension(availableExts, VK_EXT_MEMORY_BUDGET_EXTENSION_NAME))
    {
        enabledExts.push_back(VK_EXT_MEMORY_BUDGET_EXTENSION_NAME);
        m_caps.memoryBudgetEnabled = true;
    }

    // Feature structs
    VkPhysicalDeviceFeatures coreFeatures{};
    coreFeatures.samplerAnisotropy = VK_TRUE;
    coreFeatures.shaderInt64 = VK_TRUE;
    coreFeatures.multiDrawIndirect = VK_TRUE;

    VkPhysicalDeviceVulkan13Features feat13{};
    feat13.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_3_FEATURES;
    feat13.dynamicRendering = m_caps.dynamicRendering ? VK_TRUE : VK_FALSE;
    feat13.synchronization2 = m_caps.synchronization2 ? VK_TRUE : VK_FALSE;
    feat13.maintenance4 = VK_TRUE;

    VkPhysicalDeviceVulkan12Features feat12{};
    feat12.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES;
    feat12.bufferDeviceAddress = m_caps.bufferDeviceAddress ? VK_TRUE : VK_FALSE;
    feat12.timelineSemaphore = m_caps.timelineSemaphore ? VK_TRUE : VK_FALSE;
    feat12.descriptorIndexing = m_caps.descriptorIndexing ? VK_TRUE : VK_FALSE;
    feat12.descriptorBindingSampledImageUpdateAfterBind = m_caps.descriptorUpdateAfterBind ? VK_TRUE : VK_FALSE;
    feat12.descriptorBindingStorageImageUpdateAfterBind = m_caps.descriptorUpdateAfterBind ? VK_TRUE : VK_FALSE;
    feat12.descriptorBindingStorageBufferUpdateAfterBind = m_caps.descriptorUpdateAfterBind ? VK_TRUE : VK_FALSE;
    feat12.descriptorBindingPartiallyBound = m_caps.descriptorBindingPartiallyBound ? VK_TRUE : VK_FALSE;
    feat12.descriptorBindingVariableDescriptorCount = m_caps.descriptorBindingVariableDescriptorCount ? VK_TRUE : VK_FALSE;
    feat12.descriptorBindingUpdateUnusedWhilePending = m_caps.descriptorBindingUpdateUnusedWhilePending ? VK_TRUE : VK_FALSE;
    feat12.runtimeDescriptorArray = m_caps.runtimeDescriptorArray ? VK_TRUE : VK_FALSE;
    feat12.shaderSampledImageArrayNonUniformIndexing = m_caps.descriptorIndexing ? VK_TRUE : VK_FALSE;
    feat12.shaderStorageImageArrayNonUniformIndexing = m_caps.descriptorIndexing ? VK_TRUE : VK_FALSE;
    feat12.shaderStorageBufferArrayNonUniformIndexing = m_caps.descriptorIndexing ? VK_TRUE : VK_FALSE;
    feat13.pNext = &feat12;

    void** tail = &feat12.pNext;

    VkPhysicalDeviceAccelerationStructureFeaturesKHR featAS{};
    featAS.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_ACCELERATION_STRUCTURE_FEATURES_KHR;
    VkPhysicalDeviceRayQueryFeaturesKHR featRQ{};
    featRQ.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_RAY_QUERY_FEATURES_KHR;
    VkPhysicalDeviceOpacityMicromapFeaturesEXT featOMM{};
    featOMM.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_OPACITY_MICROMAP_FEATURES_EXT;
    VkPhysicalDeviceFragmentShadingRateFeaturesKHR featFSR{};
    featFSR.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FRAGMENT_SHADING_RATE_FEATURES_KHR;

    if (config.enableRayTracingIfAvailable && m_caps.hasAccelerationStructureExt && m_caps.bufferDeviceAddress)
    {
        enabledExts.push_back(VK_KHR_ACCELERATION_STRUCTURE_EXTENSION_NAME);
        if (hasExtension(availableExts, VK_KHR_DEFERRED_HOST_OPERATIONS_EXTENSION_NAME))
            enabledExts.push_back(VK_KHR_DEFERRED_HOST_OPERATIONS_EXTENSION_NAME);
        featAS.accelerationStructure = VK_TRUE;
        *tail = &featAS;
        tail = &featAS.pNext;
        m_caps.accelerationStructureEnabled = true;

        if (m_caps.hasRayQueryExt)
        {
            enabledExts.push_back(VK_KHR_RAY_QUERY_EXTENSION_NAME);
            featRQ.rayQuery = VK_TRUE;
            *tail = &featRQ;
            tail = &featRQ.pNext;
            m_caps.rayQueryEnabled = true;
        }

        if (config.enableOpacityMicromapIfAvailable && m_caps.hasOpacityMicromapExt)
        {
            enabledExts.push_back(VK_EXT_OPACITY_MICROMAP_EXTENSION_NAME);
            featOMM.micromap = VK_TRUE;
            *tail = &featOMM;
            tail = &featOMM.pNext;
            m_caps.opacityMicromapEnabled = true;
        }
    }

    if (config.enableVrsIfAvailable && m_caps.hasFragmentShadingRateExt)
    {
        enabledExts.push_back(VK_KHR_FRAGMENT_SHADING_RATE_EXTENSION_NAME);
        featFSR.attachmentFragmentShadingRate = m_caps.attachmentFragmentShadingRate ? VK_TRUE : VK_FALSE;
        featFSR.primitiveFragmentShadingRate = m_caps.primitiveFragmentShadingRate ? VK_TRUE : VK_FALSE;
        featFSR.pipelineFragmentShadingRate = m_caps.pipelineFragmentShadingRate ? VK_TRUE : VK_FALSE;
        *tail = &featFSR;
        tail = &featFSR.pNext;
        m_caps.fragmentShadingRateEnabled = true;
    }

    VkDeviceCreateInfo dci{};
    dci.sType = VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO;
    dci.pNext = &feat13;
    dci.queueCreateInfoCount = static_cast<uint32_t>(queueInfos.size());
    dci.pQueueCreateInfos = queueInfos.data();
    dci.enabledExtensionCount = static_cast<uint32_t>(enabledExts.size());
    dci.ppEnabledExtensionNames = enabledExts.empty() ? nullptr : enabledExts.data();
    dci.pEnabledFeatures = &coreFeatures;

    const VkResult res = m_dispatch.vkCreateDevice(m_physicalDevice, &dci, nullptr, &m_device);
    if (res != VK_SUCCESS)
    {
        log(LogSeverity::Error, "vkCreateDevice failed");
        return false;
    }

    m_dispatch.loadDevice(m_device);

    m_graphicsQueue.familyIndex = m_queueFamilies.graphics;
    m_graphicsQueue.queueIndex = 0;
    m_graphicsQueue.dedicated = true;
    m_dispatch.vkGetDeviceQueue(m_device, m_graphicsQueue.familyIndex, m_graphicsQueue.queueIndex, &m_graphicsQueue.handle);

    m_computeQueue.familyIndex = m_queueFamilies.compute;
    m_computeQueue.queueIndex = (m_queueFamilies.compute == m_queueFamilies.graphics) ? computeQueueIndex : 0;
    m_computeQueue.dedicated = m_queueFamilies.hasDedicatedAsyncCompute;
    m_dispatch.vkGetDeviceQueue(m_device, m_computeQueue.familyIndex, m_computeQueue.queueIndex, &m_computeQueue.handle);

    m_transferQueue.familyIndex = m_queueFamilies.transfer;
    m_transferQueue.queueIndex = 0;
    m_transferQueue.dedicated = m_queueFamilies.hasDedicatedTransfer;
    m_dispatch.vkGetDeviceQueue(m_device, m_transferQueue.familyIndex, m_transferQueue.queueIndex, &m_transferQueue.handle);

    return true;
}

bool VkDeviceContext::createFrameSyncObjects(uint32_t framesInFlight)
{
    m_frames.resize(framesInFlight);

    VkFenceCreateInfo fenceCi{};
    fenceCi.sType = VK_STRUCTURE_TYPE_FENCE_CREATE_INFO;
    fenceCi.flags = VK_FENCE_CREATE_SIGNALED_BIT;

    VkSemaphoreCreateInfo binSemCi{};
    binSemCi.sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO;

    VkSemaphoreTypeCreateInfo timelineTypeCi{};
    timelineTypeCi.sType = VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO;
    timelineTypeCi.semaphoreType = VK_SEMAPHORE_TYPE_TIMELINE;
    timelineTypeCi.initialValue = 0;

    VkSemaphoreCreateInfo timelineSemCi{};
    timelineSemCi.sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO;
    timelineSemCi.pNext = &timelineTypeCi;

    auto createPoolAndCmd = [&](uint32_t familyIndex, VkCommandPool& outPool, VkCommandBuffer& outCmd) -> bool
    {
        VkCommandPoolCreateInfo poolCi{};
        poolCi.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO;
        poolCi.flags = VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT;
        poolCi.queueFamilyIndex = familyIndex;
        if (m_dispatch.vkCreateCommandPool(m_device, &poolCi, nullptr, &outPool) != VK_SUCCESS)
            return false;

        VkCommandBufferAllocateInfo allocInfo{};
        allocInfo.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO;
        allocInfo.commandPool = outPool;
        allocInfo.level = VK_COMMAND_BUFFER_LEVEL_PRIMARY;
        allocInfo.commandBufferCount = 1;
        return m_dispatch.vkAllocateCommandBuffers(m_device, &allocInfo, &outCmd) == VK_SUCCESS;
    };

    for (uint32_t i = 0; i < framesInFlight; ++i)
    {
        FrameSyncState& f = m_frames[i];
        if (m_dispatch.vkCreateFence(m_device, &fenceCi, nullptr, &f.inFlightFence) != VK_SUCCESS)
            return false;
        if (m_dispatch.vkCreateFence(m_device, &fenceCi, nullptr, &f.computeInFlightFence) != VK_SUCCESS)
            return false;
        if (m_dispatch.vkCreateFence(m_device, &fenceCi, nullptr, &f.transferInFlightFence) != VK_SUCCESS)
            return false;
        if (m_dispatch.vkCreateSemaphore(m_device, &binSemCi, nullptr, &f.imageAcquiredSemaphore) != VK_SUCCESS)
            return false;
        if (m_caps.timelineSemaphore)
        {
            if (m_dispatch.vkCreateSemaphore(m_device, &timelineSemCi, nullptr, &f.asyncComputeTimeline) != VK_SUCCESS)
                return false;
        }
        if (!createPoolAndCmd(m_graphicsQueue.familyIndex, f.graphicsPool, f.graphicsCmd))
            return false;
        if (!createPoolAndCmd(m_computeQueue.familyIndex, f.computePool, f.computeCmd))
            return false;
        if (!createPoolAndCmd(m_transferQueue.familyIndex, f.transferPool, f.transferCmd))
            return false;
    }

    return true;
}

void VkDeviceContext::destroyFrameSyncObjects()
{
    for (auto& f : m_frames)
    {
        if (f.inFlightFence != VK_NULL_HANDLE && m_dispatch.vkDestroyFence)
            m_dispatch.vkDestroyFence(m_device, f.inFlightFence, nullptr);
        if (f.computeInFlightFence != VK_NULL_HANDLE && m_dispatch.vkDestroyFence)
            m_dispatch.vkDestroyFence(m_device, f.computeInFlightFence, nullptr);
        if (f.transferInFlightFence != VK_NULL_HANDLE && m_dispatch.vkDestroyFence)
            m_dispatch.vkDestroyFence(m_device, f.transferInFlightFence, nullptr);
        if (f.imageAcquiredSemaphore != VK_NULL_HANDLE && m_dispatch.vkDestroySemaphore)
            m_dispatch.vkDestroySemaphore(m_device, f.imageAcquiredSemaphore, nullptr);
        if (f.asyncComputeTimeline != VK_NULL_HANDLE && m_dispatch.vkDestroySemaphore)
            m_dispatch.vkDestroySemaphore(m_device, f.asyncComputeTimeline, nullptr);
        if (f.graphicsPool != VK_NULL_HANDLE && m_dispatch.vkDestroyCommandPool)
            m_dispatch.vkDestroyCommandPool(m_device, f.graphicsPool, nullptr);
        if (f.computePool != VK_NULL_HANDLE && m_dispatch.vkDestroyCommandPool)
            m_dispatch.vkDestroyCommandPool(m_device, f.computePool, nullptr);
        if (f.transferPool != VK_NULL_HANDLE && m_dispatch.vkDestroyCommandPool)
            m_dispatch.vkDestroyCommandPool(m_device, f.transferPool, nullptr);
    }
    m_frames.clear();
}

void VkDeviceContext::recreateAcquireSemaphore(FrameSyncState& f)
{
    if (m_device == VK_NULL_HANDLE)
        return;

    if (f.imageAcquiredSemaphore != VK_NULL_HANDLE && m_dispatch.vkDestroySemaphore)
    {
        m_dispatch.vkDestroySemaphore(m_device, f.imageAcquiredSemaphore, nullptr);
        f.imageAcquiredSemaphore = VK_NULL_HANDLE;
    }

    if (m_dispatch.vkCreateSemaphore)
    {
        VkSemaphoreCreateInfo semCi{};
        semCi.sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO;
        if (m_dispatch.vkCreateSemaphore(m_device, &semCi, nullptr, &f.imageAcquiredSemaphore) != VK_SUCCESS)
        {
            f.imageAcquiredSemaphore = VK_NULL_HANDLE;
            log(LogSeverity::Error, "Failed to recreate imageAcquiredSemaphore");
        }
    }
    f.imageAcquiredPending = false;
}

void VkDeviceContext::recoverAcquiredSemaphore(FrameSyncState& f)
{
    if (!f.imageAcquiredPending)
        return;

    // Drain the pending acquire signal via a 0-CB submit when possible so we avoid a full device waitIdle().
    if (f.imageAcquiredSemaphore != VK_NULL_HANDLE &&
        m_dispatch.vkQueueSubmit2 &&
        m_dispatch.vkQueueWaitIdle &&
        m_graphicsQueue.handle != VK_NULL_HANDLE)
    {
        VkSemaphoreSubmitInfo waitInfo{};
        waitInfo.sType = VK_STRUCTURE_TYPE_SEMAPHORE_SUBMIT_INFO;
        waitInfo.semaphore = f.imageAcquiredSemaphore;
        waitInfo.stageMask = VK_PIPELINE_STAGE_2_ALL_COMMANDS_BIT;

        VkSubmitInfo2 submitInfo{};
        submitInfo.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO_2;
        submitInfo.waitSemaphoreInfoCount = 1;
        submitInfo.pWaitSemaphoreInfos = &waitInfo;

        std::lock_guard<std::mutex> lock(m_graphicsQueue.submitMutex);
        const VkResult drainRes = m_dispatch.vkQueueSubmit2(m_graphicsQueue.handle, 1, &submitInfo, VK_NULL_HANDLE);
        if (drainRes == VK_SUCCESS)
        {
            const VkResult idleRes = m_dispatch.vkQueueWaitIdle(m_graphicsQueue.handle);
            if (idleRes == VK_SUCCESS)
            {
                f.imageAcquiredPending = false;
                return;
            }
            log(LogSeverity::Warn, "recoverAcquiredSemaphore: vkQueueWaitIdle failed; recreating semaphore");
        }
        else
        {
            log(LogSeverity::Warn, "recoverAcquiredSemaphore: drain vkQueueSubmit2 failed; recreating semaphore");
        }
    }

    waitIdle();
    recreateAcquireSemaphore(f);
}

void VkDeviceContext::recreateFenceSignaledLocked(VkFence& fence, std::string_view label)
{
    if (m_device == VK_NULL_HANDLE)
        return;

    if (fence != VK_NULL_HANDLE && m_dispatch.vkDestroyFence)
    {
        m_dispatch.vkDestroyFence(m_device, fence, nullptr);
        fence = VK_NULL_HANDLE;
    }

    if (m_dispatch.vkCreateFence)
    {
        VkFenceCreateInfo fenceCi{};
        fenceCi.sType = VK_STRUCTURE_TYPE_FENCE_CREATE_INFO;
        fenceCi.flags = VK_FENCE_CREATE_SIGNALED_BIT;
        if (m_dispatch.vkCreateFence(m_device, &fenceCi, nullptr, &fence) != VK_SUCCESS)
        {
            fence = VK_NULL_HANDLE;
            std::string msg = "Failed to recreate signaled fence: ";
            msg.append(label);
            log(LogSeverity::Error, msg);
        }
    }
}

bool VkDeviceContext::initialize(const VkDeviceConfig& config)
{
    if (isInitialized())
        shutdown();

    m_logger = config.logger;

    if (!loadVulkanLoader(config.instanceProcAddr))
        return false;

    if (!createInstance(config))
    {
        shutdown();
        return false;
    }

    if (config.externalSurface != VK_NULL_HANDLE)
    {
        m_surface = config.externalSurface;
        m_ownsSurface = false;
    }
    else if (config.createSurface)
    {
        m_surface = config.createSurface(m_dispatch, m_instance);
        m_ownsSurface = (m_surface != VK_NULL_HANDLE);
    }

    if (!pickPhysicalDevice(config.requireSwapchain))
    {
        shutdown();
        return false;
    }

    if (!createLogicalDevice(config))
    {
        shutdown();
        return false;
    }

    const uint32_t framesInFlight = std::max(1u, config.framesInFlight);
    if (!createFrameSyncObjects(framesInFlight))
    {
        log(LogSeverity::Error, "Failed to create frame synchronization objects");
        shutdown();
        return false;
    }

    if (config.timestampQueriesPerFrame > 0 && m_caps.timestampValidBits > 0)
    {
        m_timestamps.initialize(
            m_dispatch,
            m_device,
            framesInFlight,
            config.timestampQueriesPerFrame,
            m_caps.timestampPeriodNs,
            m_caps.timestampValidBits);
    }

    if (config.requireSwapchain && m_surface != VK_NULL_HANDLE)
    {
        if (!createOrRecreateSwapchain(config.swapchain))
        {
            log(LogSeverity::Error, "Failed to create initial swapchain");
            shutdown();
            return false;
        }
    }

    if (m_caps.memoryBudgetEnabled)
    {
        uint64_t usedBytes = 0;
        uint64_t budgetBytes = 0;
        if (queryVramBudget(usedBytes, budgetBytes))
        {
            const double usedMiB = static_cast<double>(usedBytes) / (1024.0 * 1024.0);
            const double budgetMiB = static_cast<double>(budgetBytes) / (1024.0 * 1024.0);
            const double pct = (budgetBytes > 0)
                ? (static_cast<double>(usedBytes) * 100.0 / static_cast<double>(budgetBytes))
                : 0.0;
            std::ostringstream vramOss;
            vramOss << std::fixed << std::setprecision(1)
                    << "VRAM budget (VK_EXT_memory_budget): "
                    << usedMiB << " / " << budgetMiB << " MiB (" << pct << "%)";
            log(LogSeverity::Info, vramOss.str());
        }
    }

    return true;
}

void VkDeviceContext::shutdown()
{
    if (m_device != VK_NULL_HANDLE)
    {
        waitIdle();
        destroySwapchain();
        m_timestamps.destroy(m_dispatch, m_device);
        destroyFrameSyncObjects();
        if (m_dispatch.vkDestroyDevice)
            m_dispatch.vkDestroyDevice(m_device, nullptr);
        m_device = VK_NULL_HANDLE;
    }

    if (m_surface != VK_NULL_HANDLE && m_ownsSurface && m_dispatch.vkDestroySurfaceKHR)
    {
        m_dispatch.vkDestroySurfaceKHR(m_instance, m_surface, nullptr);
    }
    m_surface = VK_NULL_HANDLE;
    m_ownsSurface = false;

    if (m_debugMessenger != VK_NULL_HANDLE && m_dispatch.vkDestroyDebugUtilsMessengerEXT)
    {
        m_dispatch.vkDestroyDebugUtilsMessengerEXT(m_instance, m_debugMessenger, nullptr);
        m_debugMessenger = VK_NULL_HANDLE;
    }

    if (m_instance != VK_NULL_HANDLE && m_dispatch.vkDestroyInstance)
    {
        m_dispatch.vkDestroyInstance(m_instance, nullptr);
        m_instance = VK_NULL_HANDLE;
    }

    m_physicalDevice = VK_NULL_HANDLE;
    m_graphicsQueue.handle = VK_NULL_HANDLE;
    m_computeQueue.handle = VK_NULL_HANDLE;
    m_transferQueue.handle = VK_NULL_HANDLE;
    m_currentFrame = 0;
    m_frameNumber = 0;
    m_vramBudgetWarned.store(false, std::memory_order_relaxed);

    unloadVulkanLoader();
}

bool VkDeviceContext::createOrRecreateSwapchain(const SwapchainConfig& config)
{
    if (m_surface == VK_NULL_HANDLE ||
        !m_dispatch.vkCreateSwapchainKHR ||
        !m_dispatch.vkGetPhysicalDeviceSurfaceCapabilitiesKHR ||
        !m_dispatch.vkGetPhysicalDeviceSurfaceFormatsKHR ||
        !m_dispatch.vkGetPhysicalDeviceSurfacePresentModesKHR ||
        !m_dispatch.vkGetSwapchainImagesKHR ||
        !m_dispatch.vkCreateImageView ||
        !m_dispatch.vkCreateSemaphore)
        return false;

    waitIdle();

    VkSurfaceCapabilitiesKHR surfCaps{};
    if (m_dispatch.vkGetPhysicalDeviceSurfaceCapabilitiesKHR(m_physicalDevice, m_surface, &surfCaps) != VK_SUCCESS)
        return false;

    uint32_t fmtCount = 0;
    if (m_dispatch.vkGetPhysicalDeviceSurfaceFormatsKHR(m_physicalDevice, m_surface, &fmtCount, nullptr) != VK_SUCCESS || fmtCount == 0)
        return false;
    std::vector<VkSurfaceFormatKHR> formats(fmtCount);
    const VkResult fmtRes = m_dispatch.vkGetPhysicalDeviceSurfaceFormatsKHR(m_physicalDevice, m_surface, &fmtCount, formats.data());
    if (fmtRes != VK_SUCCESS && fmtRes != VK_INCOMPLETE)
        return false;
    formats.resize(fmtCount);

    uint32_t modeCount = 0;
    if (m_dispatch.vkGetPhysicalDeviceSurfacePresentModesKHR(m_physicalDevice, m_surface, &modeCount, nullptr) != VK_SUCCESS)
        return false;
    std::vector<VkPresentModeKHR> modes(modeCount);
    if (modeCount > 0)
    {
        const VkResult modeRes = m_dispatch.vkGetPhysicalDeviceSurfacePresentModesKHR(m_physicalDevice, m_surface, &modeCount, modes.data());
        if (modeRes != VK_SUCCESS && modeRes != VK_INCOMPLETE)
            return false;
        modes.resize(modeCount);
    }

    if (formats.empty())
        return false;

    // Validate imageUsage against surface capabilities (GL08-014)
    const VkImageUsageFlags supportedUsage = config.usage & surfCaps.supportedUsageFlags;
    if (supportedUsage == 0)
    {
        log(LogSeverity::Error, "createOrRecreateSwapchain: no requested swapchain imageUsage flags are supported by surface");
        return false;
    }
    if (supportedUsage != config.usage)
    {
        log(LogSeverity::Warn, "createOrRecreateSwapchain: masking unsupported swapchain imageUsage flags against VkSurfaceCapabilitiesKHR");
    }

    // Validate compositeAlpha against surface capabilities (GL08-014)
    VkCompositeAlphaFlagBitsKHR compositeAlpha = VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR;
    if ((surfCaps.supportedCompositeAlpha & compositeAlpha) == 0)
    {
        constexpr std::array<VkCompositeAlphaFlagBitsKHR, 4> kAlphaCandidates{
            VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR,
            VK_COMPOSITE_ALPHA_PRE_MULTIPLIED_BIT_KHR,
            VK_COMPOSITE_ALPHA_POST_MULTIPLIED_BIT_KHR,
            VK_COMPOSITE_ALPHA_INHERIT_BIT_KHR
        };
        bool foundAlpha = false;
        for (VkCompositeAlphaFlagBitsKHR candidate : kAlphaCandidates)
        {
            if (surfCaps.supportedCompositeAlpha & candidate)
            {
                compositeAlpha = candidate;
                foundAlpha = true;
                break;
            }
        }
        if (!foundAlpha)
        {
            log(LogSeverity::Error, "createOrRecreateSwapchain: surface reports no supported compositeAlpha flags");
            return false;
        }
        log(LogSeverity::Warn, "createOrRecreateSwapchain: OPAQUE compositeAlpha unsupported; using surface-supported fallback");
    }

    // Choose surface format
    VkSurfaceFormatKHR chosenFormat = formats[0];
    if (config.preferHdr10)
    {
        for (const auto& f : formats)
        {
            if (f.format == VK_FORMAT_A2B10G10R10_UNORM_PACK32 &&
                f.colorSpace == VK_COLOR_SPACE_HDR10_ST2084_EXT)
            {
                chosenFormat = f;
                break;
            }
        }
    }
    else
    {
        for (const auto& f : formats)
        {
            if (f.format == config.preferredFormat && f.colorSpace == config.preferredColorSpace)
            {
                chosenFormat = f;
                break;
            }
        }
    }

    // Choose present mode
    VkPresentModeKHR chosenMode = VK_PRESENT_MODE_FIFO_KHR;
    if (!config.vsync)
    {
        for (VkPresentModeKHR m : modes)
        {
            if (m == VK_PRESENT_MODE_MAILBOX_KHR)
            {
                chosenMode = m;
                break;
            }
            if (m == VK_PRESENT_MODE_IMMEDIATE_KHR)
            {
                chosenMode = m;
            }
        }
    }

    // Choose extent
    VkExtent2D extent{};
    if (surfCaps.currentExtent.width != UINT32_MAX)
    {
        extent = surfCaps.currentExtent;
    }
    else
    {
        extent.width = std::clamp(config.width, surfCaps.minImageExtent.width, surfCaps.maxImageExtent.width);
        extent.height = std::clamp(config.height, surfCaps.minImageExtent.height, surfCaps.maxImageExtent.height);
    }

    if (extent.width == 0 || extent.height == 0)
        return false;

    uint32_t imageCount = std::max(config.minImageCount, surfCaps.minImageCount);
    if (surfCaps.maxImageCount > 0 && imageCount > surfCaps.maxImageCount)
        imageCount = surfCaps.maxImageCount;

    VkSwapchainKHR oldSwapchain = m_swapchain.swapchain;

    VkSwapchainCreateInfoKHR sci{};
    sci.sType = VK_STRUCTURE_TYPE_SWAPCHAIN_CREATE_INFO_KHR;
    sci.surface = m_surface;
    sci.minImageCount = imageCount;
    sci.imageFormat = chosenFormat.format;
    sci.imageColorSpace = chosenFormat.colorSpace;
    sci.imageExtent = extent;
    sci.imageArrayLayers = 1;
    sci.imageUsage = supportedUsage;
    sci.preTransform = surfCaps.currentTransform;
    sci.compositeAlpha = compositeAlpha;
    sci.presentMode = chosenMode;
    sci.clipped = VK_TRUE;
    sci.oldSwapchain = oldSwapchain;

    std::array<uint32_t, 2> sharingFamilies{m_queueFamilies.graphics, m_queueFamilies.present};
    if (m_queueFamilies.present != kInvalidQueueFamily && m_queueFamilies.present != m_queueFamilies.graphics)
    {
        sci.imageSharingMode = VK_SHARING_MODE_CONCURRENT;
        sci.queueFamilyIndexCount = 2;
        sci.pQueueFamilyIndices = sharingFamilies.data();
    }
    else
    {
        sci.imageSharingMode = VK_SHARING_MODE_EXCLUSIVE;
    }

    VkSwapchainKHR newSwapchain = VK_NULL_HANDLE;
    const VkResult res = m_dispatch.vkCreateSwapchainKHR(m_device, &sci, nullptr, &newSwapchain);
    if (res != VK_SUCCESS)
    {
        // GL08-014: Keep the existing swapchain, views, and semaphores intact on failure.
        log(LogSeverity::Error, "createOrRecreateSwapchain: vkCreateSwapchainKHR failed; keeping previous swapchain");
        return false;
    }

    SwapchainState newState{};
    newState.swapchain = newSwapchain;
    newState.format = chosenFormat.format;
    newState.colorSpace = chosenFormat.colorSpace;
    newState.presentMode = chosenMode;
    newState.extent = extent;

    uint32_t actualCount = 0;
    const VkResult countRes = m_dispatch.vkGetSwapchainImagesKHR(m_device, newSwapchain, &actualCount, nullptr);
    if (countRes != VK_SUCCESS || actualCount == 0)
    {
        log(LogSeverity::Error, "createOrRecreateSwapchain: vkGetSwapchainImagesKHR (count) failed");
        destroySwapchainState(newState);
        return false;
    }

    newState.images.resize(actualCount);
    const VkResult imgRes = m_dispatch.vkGetSwapchainImagesKHR(m_device, newSwapchain, &actualCount, newState.images.data());
    if (imgRes != VK_SUCCESS && imgRes != VK_INCOMPLETE)
    {
        log(LogSeverity::Error, "createOrRecreateSwapchain: vkGetSwapchainImagesKHR (images) failed");
        destroySwapchainState(newState);
        return false;
    }
    newState.images.resize(actualCount);

    newState.imageViews.resize(actualCount, VK_NULL_HANDLE);
    newState.renderFinishedSemaphores.resize(actualCount, VK_NULL_HANDLE);

    VkSemaphoreCreateInfo semCi{};
    semCi.sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO;

    for (uint32_t i = 0; i < actualCount; ++i)
    {
        VkImageViewCreateInfo ivCi{};
        ivCi.sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO;
        ivCi.image = newState.images[i];
        ivCi.viewType = VK_IMAGE_VIEW_TYPE_2D;
        ivCi.format = chosenFormat.format;
        ivCi.subresourceRange.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
        ivCi.subresourceRange.baseMipLevel = 0;
        ivCi.subresourceRange.levelCount = 1;
        ivCi.subresourceRange.baseArrayLayer = 0;
        ivCi.subresourceRange.layerCount = 1;

        if (m_dispatch.vkCreateImageView(m_device, &ivCi, nullptr, &newState.imageViews[i]) != VK_SUCCESS)
        {
            log(LogSeverity::Error, "createOrRecreateSwapchain: vkCreateImageView failed; cleaning up partial swapchain");
            destroySwapchainState(newState);
            return false;
        }
        if (m_dispatch.vkCreateSemaphore(m_device, &semCi, nullptr, &newState.renderFinishedSemaphores[i]) != VK_SUCCESS)
        {
            log(LogSeverity::Error, "createOrRecreateSwapchain: vkCreateSemaphore failed; cleaning up partial swapchain");
            destroySwapchainState(newState);
            return false;
        }
    }

    // Tear down old views/semaphores/swapchain only after the new swapchain is completely initialized.
    destroySwapchainState(m_swapchain);
    m_swapchain = std::move(newState);

    // Since waitIdle() completed and old swapchain is destroyed, reset any pending acquire semaphores to unsignaled.
    for (auto& f : m_frames)
    {
        if (f.imageAcquiredPending)
            recreateAcquireSemaphore(f);
    }

    return true;
}

void VkDeviceContext::destroySwapchainState(SwapchainState& state)
{
    if (m_device == VK_NULL_HANDLE)
    {
        state = {};
        return;
    }

    for (VkImageView view : state.imageViews)
    {
        if (view != VK_NULL_HANDLE && m_dispatch.vkDestroyImageView)
            m_dispatch.vkDestroyImageView(m_device, view, nullptr);
    }
    for (VkSemaphore sem : state.renderFinishedSemaphores)
    {
        if (sem != VK_NULL_HANDLE && m_dispatch.vkDestroySemaphore)
            m_dispatch.vkDestroySemaphore(m_device, sem, nullptr);
    }
    if (state.swapchain != VK_NULL_HANDLE && m_dispatch.vkDestroySwapchainKHR)
        m_dispatch.vkDestroySwapchainKHR(m_device, state.swapchain, nullptr);

    state = {};
}

void VkDeviceContext::destroySwapchain()
{
    destroySwapchainState(m_swapchain);
}

FrameBeginResult VkDeviceContext::beginFrame()
{
    FrameBeginResult out{};
    if (!isInitialized() || m_frames.empty())
        return out;

    if (!m_dispatch.vkWaitForFences ||
        !m_dispatch.vkResetCommandBuffer ||
        !m_dispatch.vkBeginCommandBuffer)
    {
        log(LogSeverity::Error, "beginFrame: missing required Vulkan command/fence dispatch pointers");
        return out;
    }

    const uint32_t fi = m_currentFrame;
    FrameSyncState& f = m_frames[fi];

    if (f.inFlightFence == VK_NULL_HANDLE)
    {
        log(LogSeverity::Error, "beginFrame: inFlightFence is null");
        return out;
    }

    const VkResult waitRes = m_dispatch.vkWaitForFences(m_device, 1, &f.inFlightFence, VK_TRUE, UINT64_MAX);
    if (waitRes != VK_SUCCESS)
    {
        log(LogSeverity::Error, "beginFrame: vkWaitForFences(inFlightFence) failed");
        return out;
    }

    // GL08-008: Wait for any in-flight async compute or transfer submission before resetting its command buffer.
    if (f.computeSubmitted)
    {
        if (f.computeInFlightFence == VK_NULL_HANDLE)
        {
            log(LogSeverity::Error, "beginFrame: computeInFlightFence is null while computeSubmitted is true");
            return out;
        }
        const VkResult compWaitRes = m_dispatch.vkWaitForFences(m_device, 1, &f.computeInFlightFence, VK_TRUE, UINT64_MAX);
        if (compWaitRes != VK_SUCCESS)
        {
            log(LogSeverity::Error, "beginFrame: vkWaitForFences(computeInFlightFence) failed");
            return out;
        }
        f.computeSubmitted = false;
    }
    if (f.transferSubmitted)
    {
        if (f.transferInFlightFence == VK_NULL_HANDLE)
        {
            log(LogSeverity::Error, "beginFrame: transferInFlightFence is null while transferSubmitted is true");
            return out;
        }
        const VkResult xferWaitRes = m_dispatch.vkWaitForFences(m_device, 1, &f.transferInFlightFence, VK_TRUE, UINT64_MAX);
        if (xferWaitRes != VK_SUCCESS)
        {
            log(LogSeverity::Error, "beginFrame: vkWaitForFences(transferInFlightFence) failed");
            return out;
        }
        f.transferSubmitted = false;
    }

    // GL08-002: Recover any binary acquire semaphore left signaled from a previous aborted frame.
    if (f.imageAcquiredPending)
        recoverAcquiredSemaphore(f);

    uint32_t imageIndex = 0;
    if (m_swapchain.isValid())
    {
        if (!m_dispatch.vkAcquireNextImageKHR || f.imageAcquiredSemaphore == VK_NULL_HANDLE)
        {
            log(LogSeverity::Error, "beginFrame: vkAcquireNextImageKHR or imageAcquiredSemaphore is null");
            return out;
        }

        const VkResult acq = m_dispatch.vkAcquireNextImageKHR(
            m_device,
            m_swapchain.swapchain,
            UINT64_MAX,
            f.imageAcquiredSemaphore,
            VK_NULL_HANDLE,
            &imageIndex);

        if (acq == VK_ERROR_OUT_OF_DATE_KHR)
        {
            out.swapchainOutOfDate = true;
            return out;
        }
        if (acq != VK_SUCCESS && acq != VK_SUBOPTIMAL_KHR)
        {
            log(LogSeverity::Error, "beginFrame: vkAcquireNextImageKHR failed");
            return out;
        }
        f.imageAcquiredPending = true;
    }

    // GL08-002: Defer vkResetFences() until immediately before vkQueueSubmit2() so failures here cannot deadlock.
    const VkResult resetGfxRes = m_dispatch.vkResetCommandBuffer(f.graphicsCmd, 0);
    if (resetGfxRes != VK_SUCCESS)
    {
        log(LogSeverity::Error, "beginFrame: vkResetCommandBuffer(graphicsCmd) failed");
        recoverAcquiredSemaphore(f);
        return out;
    }
    const VkResult resetCmpRes = m_dispatch.vkResetCommandBuffer(f.computeCmd, 0);
    if (resetCmpRes != VK_SUCCESS)
    {
        log(LogSeverity::Error, "beginFrame: vkResetCommandBuffer(computeCmd) failed");
        recoverAcquiredSemaphore(f);
        return out;
    }
    const VkResult resetXfrRes = m_dispatch.vkResetCommandBuffer(f.transferCmd, 0);
    if (resetXfrRes != VK_SUCCESS)
    {
        log(LogSeverity::Error, "beginFrame: vkResetCommandBuffer(transferCmd) failed");
        recoverAcquiredSemaphore(f);
        return out;
    }

    VkCommandBufferBeginInfo bi{};
    bi.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
    bi.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;

    if (m_dispatch.vkBeginCommandBuffer(f.graphicsCmd, &bi) != VK_SUCCESS)
    {
        log(LogSeverity::Error, "beginFrame: vkBeginCommandBuffer(graphicsCmd) failed");
        recoverAcquiredSemaphore(f);
        return out;
    }

    m_timestamps.resetFrame(m_dispatch, f.graphicsCmd, fi);

    out.ok = true;
    out.frameIndex = fi;
    out.swapchainImageIndex = imageIndex;
    out.graphicsCmd = f.graphicsCmd;
    out.computeCmd = f.computeCmd;
    out.transferCmd = f.transferCmd;
    return out;
}

VkResult VkDeviceContext::submitGraphics(
    uint32_t frameIndex,
    uint32_t swapchainImageIndex,
    std::span<const VkSemaphoreSubmitInfo> extraWaits,
    std::span<const VkSemaphoreSubmitInfo> extraSignals)
{
    if (!isInitialized() || frameIndex >= m_frames.size())
    {
        log(LogSeverity::Error, "submitGraphics: device not initialized or invalid frameIndex");
        return VK_ERROR_INITIALIZATION_FAILED;
    }
    if (!m_dispatch.vkEndCommandBuffer ||
        !m_dispatch.vkResetFences ||
        !m_dispatch.vkQueueSubmit2 ||
        m_graphicsQueue.handle == VK_NULL_HANDLE)
    {
        log(LogSeverity::Error, "submitGraphics: missing required Vulkan dispatch pointers or graphics queue handle");
        return VK_ERROR_INITIALIZATION_FAILED;
    }

    FrameSyncState& f = m_frames[frameIndex];
    const VkResult endRes = m_dispatch.vkEndCommandBuffer(f.graphicsCmd);
    if (endRes != VK_SUCCESS)
    {
        log(LogSeverity::Error, "submitGraphics: vkEndCommandBuffer failed");
        recoverAcquiredSemaphore(f);
        return endRes;
    }

    std::vector<VkSemaphoreSubmitInfo> waits(extraWaits.begin(), extraWaits.end());
    std::vector<VkSemaphoreSubmitInfo> signals(extraSignals.begin(), extraSignals.end());

    bool waitedOnAcquire = false;
    if (m_swapchain.isValid() && swapchainImageIndex < m_swapchain.renderFinishedSemaphores.size())
    {
        if (f.imageAcquiredPending)
        {
            VkSemaphoreSubmitInfo acqWait{};
            acqWait.sType = VK_STRUCTURE_TYPE_SEMAPHORE_SUBMIT_INFO;
            acqWait.semaphore = f.imageAcquiredSemaphore;
            acqWait.stageMask = VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT | VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT;
            waits.push_back(acqWait);
            waitedOnAcquire = true;
        }

        // GL08-006: Cover both graphics rendering and transfer blit/copy writes to the swapchain image.
        VkSemaphoreSubmitInfo doneSig{};
        doneSig.sType = VK_STRUCTURE_TYPE_SEMAPHORE_SUBMIT_INFO;
        doneSig.semaphore = m_swapchain.renderFinishedSemaphores[swapchainImageIndex];
        doneSig.stageMask = VK_PIPELINE_STAGE_2_ALL_GRAPHICS_BIT | VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT;
        signals.push_back(doneSig);
    }

    VkCommandBufferSubmitInfo cmdInfo{};
    cmdInfo.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_SUBMIT_INFO;
    cmdInfo.commandBuffer = f.graphicsCmd;

    VkSubmitInfo2 submitInfo{};
    submitInfo.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO_2;
    submitInfo.waitSemaphoreInfoCount = static_cast<uint32_t>(waits.size());
    submitInfo.pWaitSemaphoreInfos = waits.empty() ? nullptr : waits.data();
    submitInfo.commandBufferInfoCount = 1;
    submitInfo.pCommandBufferInfos = &cmdInfo;
    submitInfo.signalSemaphoreInfoCount = static_cast<uint32_t>(signals.size());
    submitInfo.pSignalSemaphoreInfos = signals.empty() ? nullptr : signals.data();

    std::unique_lock<std::mutex> lock(m_graphicsQueue.submitMutex);
    if (f.inFlightFence == VK_NULL_HANDLE)
    {
        log(LogSeverity::Error, "submitGraphics: inFlightFence is null");
        return VK_ERROR_INITIALIZATION_FAILED;
    }

    // GL08-002: Reset fence right before vkQueueSubmit2().
    const VkResult resetRes = m_dispatch.vkResetFences(m_device, 1, &f.inFlightFence);
    if (resetRes != VK_SUCCESS)
    {
        log(LogSeverity::Error, "submitGraphics: vkResetFences failed");
        return resetRes;
    }

    const VkResult submitRes = m_dispatch.vkQueueSubmit2(m_graphicsQueue.handle, 1, &submitInfo, f.inFlightFence);
    if (submitRes != VK_SUCCESS)
    {
        log(LogSeverity::Error, "submitGraphics: vkQueueSubmit2 failed");
        if (submitRes != VK_ERROR_DEVICE_LOST)
        {
            if (m_dispatch.vkQueueWaitIdle)
                m_dispatch.vkQueueWaitIdle(m_graphicsQueue.handle);
            recreateFenceSignaledLocked(f.inFlightFence, "inFlightFence");
            lock.unlock();
            if (waitedOnAcquire)
                recoverAcquiredSemaphore(f);
        }
        else
        {
            f.imageAcquiredPending = false;
        }
        return submitRes;
    }

    if (waitedOnAcquire)
        f.imageAcquiredPending = false;
    return VK_SUCCESS;
}

VkResult VkDeviceContext::submitAsyncCompute(
    uint32_t frameIndex,
    std::span<const VkSemaphoreSubmitInfo> waits,
    std::span<const VkSemaphoreSubmitInfo> signals)
{
    if (!isInitialized() || frameIndex >= m_frames.size())
    {
        log(LogSeverity::Error, "submitAsyncCompute: device not initialized or invalid frameIndex");
        return VK_ERROR_INITIALIZATION_FAILED;
    }
    if (!m_dispatch.vkQueueSubmit2 ||
        !m_dispatch.vkResetFences ||
        !m_dispatch.vkWaitForFences ||
        m_computeQueue.handle == VK_NULL_HANDLE)
    {
        log(LogSeverity::Error, "submitAsyncCompute: missing required Vulkan dispatch pointers or compute queue handle");
        return VK_ERROR_INITIALIZATION_FAILED;
    }

    FrameSyncState& f = m_frames[frameIndex];
    VkCommandBufferSubmitInfo cmdInfo{};
    cmdInfo.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_SUBMIT_INFO;
    cmdInfo.commandBuffer = f.computeCmd;

    VkSubmitInfo2 submitInfo{};
    submitInfo.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO_2;
    submitInfo.waitSemaphoreInfoCount = static_cast<uint32_t>(waits.size());
    submitInfo.pWaitSemaphoreInfos = waits.empty() ? nullptr : waits.data();
    submitInfo.commandBufferInfoCount = 1;
    submitInfo.pCommandBufferInfos = &cmdInfo;
    submitInfo.signalSemaphoreInfoCount = static_cast<uint32_t>(signals.size());
    submitInfo.pSignalSemaphoreInfos = signals.empty() ? nullptr : signals.data();

    std::lock_guard<std::mutex> lock(m_computeQueue.submitMutex);
    if (f.computeInFlightFence == VK_NULL_HANDLE)
    {
        log(LogSeverity::Error, "submitAsyncCompute: computeInFlightFence is null");
        return VK_ERROR_INITIALIZATION_FAILED;
    }
    if (f.computeSubmitted)
    {
        const VkResult waitRes = m_dispatch.vkWaitForFences(m_device, 1, &f.computeInFlightFence, VK_TRUE, UINT64_MAX);
        if (waitRes != VK_SUCCESS)
        {
            log(LogSeverity::Error, "submitAsyncCompute: vkWaitForFences failed before re-submit");
            return waitRes;
        }
        f.computeSubmitted = false;
    }

    const VkResult resetRes = m_dispatch.vkResetFences(m_device, 1, &f.computeInFlightFence);
    if (resetRes != VK_SUCCESS)
    {
        log(LogSeverity::Error, "submitAsyncCompute: vkResetFences failed");
        return resetRes;
    }

    const VkResult submitRes = m_dispatch.vkQueueSubmit2(m_computeQueue.handle, 1, &submitInfo, f.computeInFlightFence);
    if (submitRes != VK_SUCCESS)
    {
        log(LogSeverity::Error, "submitAsyncCompute: vkQueueSubmit2 failed");
        if (submitRes != VK_ERROR_DEVICE_LOST)
        {
            if (m_dispatch.vkQueueWaitIdle)
                m_dispatch.vkQueueWaitIdle(m_computeQueue.handle);
            recreateFenceSignaledLocked(f.computeInFlightFence, "computeInFlightFence");
        }
        f.computeSubmitted = false;
        return submitRes;
    }

    f.computeSubmitted = true;
    return VK_SUCCESS;
}

VkResult VkDeviceContext::submitTransfer(
    uint32_t frameIndex,
    std::span<const VkSemaphoreSubmitInfo> waits,
    std::span<const VkSemaphoreSubmitInfo> signals)
{
    if (!isInitialized() || frameIndex >= m_frames.size())
    {
        log(LogSeverity::Error, "submitTransfer: device not initialized or invalid frameIndex");
        return VK_ERROR_INITIALIZATION_FAILED;
    }
    if (!m_dispatch.vkQueueSubmit2 ||
        !m_dispatch.vkResetFences ||
        !m_dispatch.vkWaitForFences ||
        m_transferQueue.handle == VK_NULL_HANDLE)
    {
        log(LogSeverity::Error, "submitTransfer: missing required Vulkan dispatch pointers or transfer queue handle");
        return VK_ERROR_INITIALIZATION_FAILED;
    }

    FrameSyncState& f = m_frames[frameIndex];
    VkCommandBufferSubmitInfo cmdInfo{};
    cmdInfo.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_SUBMIT_INFO;
    cmdInfo.commandBuffer = f.transferCmd;

    VkSubmitInfo2 submitInfo{};
    submitInfo.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO_2;
    submitInfo.waitSemaphoreInfoCount = static_cast<uint32_t>(waits.size());
    submitInfo.pWaitSemaphoreInfos = waits.empty() ? nullptr : waits.data();
    submitInfo.commandBufferInfoCount = 1;
    submitInfo.pCommandBufferInfos = &cmdInfo;
    submitInfo.signalSemaphoreInfoCount = static_cast<uint32_t>(signals.size());
    submitInfo.pSignalSemaphoreInfos = signals.empty() ? nullptr : signals.data();

    std::lock_guard<std::mutex> lock(m_transferQueue.submitMutex);
    if (f.transferInFlightFence == VK_NULL_HANDLE)
    {
        log(LogSeverity::Error, "submitTransfer: transferInFlightFence is null");
        return VK_ERROR_INITIALIZATION_FAILED;
    }
    if (f.transferSubmitted)
    {
        const VkResult waitRes = m_dispatch.vkWaitForFences(m_device, 1, &f.transferInFlightFence, VK_TRUE, UINT64_MAX);
        if (waitRes != VK_SUCCESS)
        {
            log(LogSeverity::Error, "submitTransfer: vkWaitForFences failed before re-submit");
            return waitRes;
        }
        f.transferSubmitted = false;
    }

    const VkResult resetRes = m_dispatch.vkResetFences(m_device, 1, &f.transferInFlightFence);
    if (resetRes != VK_SUCCESS)
    {
        log(LogSeverity::Error, "submitTransfer: vkResetFences failed");
        return resetRes;
    }

    const VkResult submitRes = m_dispatch.vkQueueSubmit2(m_transferQueue.handle, 1, &submitInfo, f.transferInFlightFence);
    if (submitRes != VK_SUCCESS)
    {
        log(LogSeverity::Error, "submitTransfer: vkQueueSubmit2 failed");
        if (submitRes != VK_ERROR_DEVICE_LOST)
        {
            if (m_dispatch.vkQueueWaitIdle)
                m_dispatch.vkQueueWaitIdle(m_transferQueue.handle);
            recreateFenceSignaledLocked(f.transferInFlightFence, "transferInFlightFence");
        }
        f.transferSubmitted = false;
        return submitRes;
    }

    f.transferSubmitted = true;
    return VK_SUCCESS;
}

VkResult VkDeviceContext::presentFrame(uint32_t /*frameIndex*/, uint32_t swapchainImageIndex)
{
    if (!isInitialized() || m_frames.empty())
    {
        log(LogSeverity::Error, "presentFrame: device not initialized or frames empty");
        return VK_ERROR_INITIALIZATION_FAILED;
    }

    VkResult res = VK_SUCCESS;
    if (m_swapchain.isValid() && swapchainImageIndex < m_swapchain.renderFinishedSemaphores.size())
    {
        if (!m_dispatch.vkQueuePresentKHR || m_graphicsQueue.handle == VK_NULL_HANDLE)
        {
            log(LogSeverity::Error, "presentFrame: missing vkQueuePresentKHR dispatch pointer or graphics queue handle");
            return VK_ERROR_INITIALIZATION_FAILED;
        }

        VkPresentInfoKHR pi{};
        pi.sType = VK_STRUCTURE_TYPE_PRESENT_INFO_KHR;
        pi.waitSemaphoreCount = 1;
        pi.pWaitSemaphores = &m_swapchain.renderFinishedSemaphores[swapchainImageIndex];
        pi.swapchainCount = 1;
        pi.pSwapchains = &m_swapchain.swapchain;
        pi.pImageIndices = &swapchainImageIndex;

        std::lock_guard<std::mutex> lock(m_graphicsQueue.submitMutex);
        res = m_dispatch.vkQueuePresentKHR(m_graphicsQueue.handle, &pi);
        if (res != VK_SUCCESS && res != VK_SUBOPTIMAL_KHR && res != VK_ERROR_OUT_OF_DATE_KHR)
        {
            log(LogSeverity::Error, "presentFrame: vkQueuePresentKHR failed");
        }
    }

    m_currentFrame = (m_currentFrame + 1u) % static_cast<uint32_t>(m_frames.size());
    ++m_frameNumber;
    if (m_caps.memoryBudgetEnabled &&
        !m_vramBudgetWarned.load(std::memory_order_relaxed) &&
        (m_frameNumber % 120u) == 0u)
    {
        uint64_t usedBytes = 0;
        uint64_t budgetBytes = 0;
        (void)queryVramBudget(usedBytes, budgetBytes);
    }
    return res;
}

void VkDeviceContext::waitIdle() const
{
    if (m_device != VK_NULL_HANDLE && m_dispatch.vkDeviceWaitIdle)
        m_dispatch.vkDeviceWaitIdle(m_device);
}

uint32_t VkDeviceContext::findMemoryType(uint32_t typeBits, VkMemoryPropertyFlags requiredFlags) const noexcept
{
    for (uint32_t i = 0; i < m_memoryProps.memoryTypeCount; ++i)
    {
        const bool typeMatches = (typeBits & (1u << i)) != 0;
        const bool flagsMatch = (m_memoryProps.memoryTypes[i].propertyFlags & requiredFlags) == requiredFlags;
        if (typeMatches && flagsMatch)
            return i;
    }
    return UINT32_MAX;
}

bool VkDeviceContext::queryVramBudget(uint64_t& usedBytes, uint64_t& budgetBytes) const
{
    usedBytes = 0;
    budgetBytes = 0;

    if (!m_caps.memoryBudgetEnabled ||
        m_physicalDevice == VK_NULL_HANDLE ||
        !m_dispatch.vkGetPhysicalDeviceMemoryProperties2)
    {
        return false;
    }

    VkPhysicalDeviceMemoryBudgetPropertiesEXT budgetProps{};
    budgetProps.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MEMORY_BUDGET_PROPERTIES_EXT;

    VkPhysicalDeviceMemoryProperties2 memProps2{};
    memProps2.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MEMORY_PROPERTIES_2;
    memProps2.pNext = &budgetProps;

    m_dispatch.vkGetPhysicalDeviceMemoryProperties2(m_physicalDevice, &memProps2);

    const uint32_t heapCount = std::min(
        memProps2.memoryProperties.memoryHeapCount,
        static_cast<uint32_t>(VK_MAX_MEMORY_HEAPS));

    uint64_t totalUsed = 0;
    uint64_t totalBudget = 0;
    for (uint32_t i = 0; i < heapCount; ++i)
    {
        if (memProps2.memoryProperties.memoryHeaps[i].flags & VK_MEMORY_HEAP_DEVICE_LOCAL_BIT)
        {
            totalUsed += budgetProps.heapUsage[i];
            totalBudget += budgetProps.heapBudget[i];
        }
    }

    if (totalBudget == 0)
        return false;

    usedBytes = totalUsed;
    budgetBytes = totalBudget;

    if (static_cast<double>(totalUsed) > static_cast<double>(totalBudget) * 0.85 &&
        !m_vramBudgetWarned.exchange(true, std::memory_order_relaxed))
    {
        const double usedMiB = static_cast<double>(totalUsed) / (1024.0 * 1024.0);
        const double budgetMiB = static_cast<double>(totalBudget) / (1024.0 * 1024.0);
        const double pct = static_cast<double>(totalUsed) * 100.0 / static_cast<double>(totalBudget);
        std::ostringstream oss;
        oss << std::fixed << std::setprecision(1)
            << "VRAM residency warning: usage crossed 85% of budget ("
            << usedMiB << " / " << budgetMiB << " MiB, " << pct << "%)";
        log(LogSeverity::Warn, oss.str());
    }

    return true;
}

void VkDeviceContext::setDebugObjectName(VkObjectType type, uint64_t handle, std::string_view name) const
{
    if (!m_caps.debugUtilsEnabled || !m_dispatch.vkSetDebugUtilsObjectNameEXT || handle == 0)
        return;

    std::string owned(name);
    VkDebugUtilsObjectNameInfoEXT info{};
    info.sType = VK_STRUCTURE_TYPE_DEBUG_UTILS_OBJECT_NAME_INFO_EXT;
    info.objectType = type;
    info.objectHandle = handle;
    info.pObjectName = owned.c_str();
    m_dispatch.vkSetDebugUtilsObjectNameEXT(m_device, &info);
}

void VkDeviceContext::beginDebugLabel(VkCommandBuffer cmd, std::string_view name, const std::array<float, 4>& rgba) const
{
    if (!m_caps.debugUtilsEnabled || !m_dispatch.vkCmdBeginDebugUtilsLabelEXT)
        return;

    std::string owned(name);
    VkDebugUtilsLabelEXT label{};
    label.sType = VK_STRUCTURE_TYPE_DEBUG_UTILS_LABEL_EXT;
    label.pLabelName = owned.c_str();
    std::memcpy(label.color, rgba.data(), sizeof(float) * 4);
    m_dispatch.vkCmdBeginDebugUtilsLabelEXT(cmd, &label);
}

void VkDeviceContext::endDebugLabel(VkCommandBuffer cmd) const
{
    if (!m_caps.debugUtilsEnabled || !m_dispatch.vkCmdEndDebugUtilsLabelEXT)
        return;

    m_dispatch.vkCmdEndDebugUtilsLabelEXT(cmd);
}

} // namespace swg::nextgen::gl08

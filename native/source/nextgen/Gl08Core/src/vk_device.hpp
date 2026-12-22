#pragma once

#ifndef VK_NO_PROTOTYPES
#define VK_NO_PROTOTYPES
#endif

#if defined(_WIN32) && !defined(VK_USE_PLATFORM_WIN32_KHR)
#define VK_USE_PLATFORM_WIN32_KHR
#endif

#include <vulkan/vulkan.h>

#include <array>
#include <atomic>
#include <cstdint>
#include <functional>
#include <mutex>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace swg::nextgen::gl08
{

inline constexpr uint32_t kMaxFramesInFlight = 3;
inline constexpr uint32_t kInvalidQueueFamily = UINT32_MAX;

enum class LogSeverity : uint8_t
{
    Trace,
    Info,
    Warn,
    Error
};

using LogCallback = std::function<void(LogSeverity severity, std::string_view message)>;

struct VulkanDispatch
{
    // Global entry points (loaded via dynamic loader / vkGetInstanceProcAddr(nullptr, ...))
    PFN_vkGetInstanceProcAddr vkGetInstanceProcAddr = nullptr;
    PFN_vkGetDeviceProcAddr vkGetDeviceProcAddr = nullptr;
    PFN_vkEnumerateInstanceVersion vkEnumerateInstanceVersion = nullptr;
    PFN_vkEnumerateInstanceExtensionProperties vkEnumerateInstanceExtensionProperties = nullptr;
    PFN_vkEnumerateInstanceLayerProperties vkEnumerateInstanceLayerProperties = nullptr;
    PFN_vkCreateInstance vkCreateInstance = nullptr;

    // Instance entry points
    PFN_vkDestroyInstance vkDestroyInstance = nullptr;
    PFN_vkEnumeratePhysicalDevices vkEnumeratePhysicalDevices = nullptr;
    PFN_vkGetPhysicalDeviceProperties vkGetPhysicalDeviceProperties = nullptr;
    PFN_vkGetPhysicalDeviceProperties2 vkGetPhysicalDeviceProperties2 = nullptr;
    PFN_vkGetPhysicalDeviceFeatures vkGetPhysicalDeviceFeatures = nullptr;
    PFN_vkGetPhysicalDeviceFeatures2 vkGetPhysicalDeviceFeatures2 = nullptr;
    PFN_vkGetPhysicalDeviceMemoryProperties vkGetPhysicalDeviceMemoryProperties = nullptr;
    PFN_vkGetPhysicalDeviceMemoryProperties2 vkGetPhysicalDeviceMemoryProperties2 = nullptr;
    PFN_vkGetPhysicalDeviceQueueFamilyProperties vkGetPhysicalDeviceQueueFamilyProperties = nullptr;
    PFN_vkEnumerateDeviceExtensionProperties vkEnumerateDeviceExtensionProperties = nullptr;
    PFN_vkCreateDevice vkCreateDevice = nullptr;
    PFN_vkDestroySurfaceKHR vkDestroySurfaceKHR = nullptr;
    PFN_vkGetPhysicalDeviceSurfaceSupportKHR vkGetPhysicalDeviceSurfaceSupportKHR = nullptr;
    PFN_vkGetPhysicalDeviceSurfaceCapabilitiesKHR vkGetPhysicalDeviceSurfaceCapabilitiesKHR = nullptr;
    PFN_vkGetPhysicalDeviceSurfaceFormatsKHR vkGetPhysicalDeviceSurfaceFormatsKHR = nullptr;
    PFN_vkGetPhysicalDeviceSurfacePresentModesKHR vkGetPhysicalDeviceSurfacePresentModesKHR = nullptr;
#if defined(VK_USE_PLATFORM_WIN32_KHR)
    PFN_vkCreateWin32SurfaceKHR vkCreateWin32SurfaceKHR = nullptr;
#endif

    // Optional debug utils instance/device entry points
    PFN_vkCreateDebugUtilsMessengerEXT vkCreateDebugUtilsMessengerEXT = nullptr;
    PFN_vkDestroyDebugUtilsMessengerEXT vkDestroyDebugUtilsMessengerEXT = nullptr;
    PFN_vkSetDebugUtilsObjectNameEXT vkSetDebugUtilsObjectNameEXT = nullptr;
    PFN_vkCmdBeginDebugUtilsLabelEXT vkCmdBeginDebugUtilsLabelEXT = nullptr;
    PFN_vkCmdEndDebugUtilsLabelEXT vkCmdEndDebugUtilsLabelEXT = nullptr;

    // Core device entry points (Vulkan 1.3)
    PFN_vkDestroyDevice vkDestroyDevice = nullptr;
    PFN_vkGetDeviceQueue vkGetDeviceQueue = nullptr;
    PFN_vkDeviceWaitIdle vkDeviceWaitIdle = nullptr;
    PFN_vkQueueSubmit vkQueueSubmit = nullptr;
    PFN_vkQueueSubmit2 vkQueueSubmit2 = nullptr;
    PFN_vkQueueWaitIdle vkQueueWaitIdle = nullptr;
    PFN_vkQueuePresentKHR vkQueuePresentKHR = nullptr;

    // Swapchain
    PFN_vkCreateSwapchainKHR vkCreateSwapchainKHR = nullptr;
    PFN_vkDestroySwapchainKHR vkDestroySwapchainKHR = nullptr;
    PFN_vkGetSwapchainImagesKHR vkGetSwapchainImagesKHR = nullptr;
    PFN_vkAcquireNextImageKHR vkAcquireNextImageKHR = nullptr;

    // Resources & views
    PFN_vkCreateImageView vkCreateImageView = nullptr;
    PFN_vkDestroyImageView vkDestroyImageView = nullptr;
    PFN_vkGetBufferDeviceAddress vkGetBufferDeviceAddress = nullptr;

    // Command pools & buffers
    PFN_vkCreateCommandPool vkCreateCommandPool = nullptr;
    PFN_vkDestroyCommandPool vkDestroyCommandPool = nullptr;
    PFN_vkResetCommandPool vkResetCommandPool = nullptr;
    PFN_vkAllocateCommandBuffers vkAllocateCommandBuffers = nullptr;
    PFN_vkFreeCommandBuffers vkFreeCommandBuffers = nullptr;
    PFN_vkBeginCommandBuffer vkBeginCommandBuffer = nullptr;
    PFN_vkEndCommandBuffer vkEndCommandBuffer = nullptr;
    PFN_vkResetCommandBuffer vkResetCommandBuffer = nullptr;

    // Synchronization
    PFN_vkCreateFence vkCreateFence = nullptr;
    PFN_vkDestroyFence vkDestroyFence = nullptr;
    PFN_vkWaitForFences vkWaitForFences = nullptr;
    PFN_vkResetFences vkResetFences = nullptr;
    PFN_vkGetFenceStatus vkGetFenceStatus = nullptr;
    PFN_vkCreateSemaphore vkCreateSemaphore = nullptr;
    PFN_vkDestroySemaphore vkDestroySemaphore = nullptr;
    PFN_vkWaitSemaphores vkWaitSemaphores = nullptr;
    PFN_vkSignalSemaphore vkSignalSemaphore = nullptr;
    PFN_vkGetSemaphoreCounterValue vkGetSemaphoreCounterValue = nullptr;

    // Queries / timestamps
    PFN_vkCreateQueryPool vkCreateQueryPool = nullptr;
    PFN_vkDestroyQueryPool vkDestroyQueryPool = nullptr;
    PFN_vkResetQueryPool vkResetQueryPool = nullptr;
    PFN_vkGetQueryPoolResults vkGetQueryPoolResults = nullptr;
    PFN_vkCmdResetQueryPool vkCmdResetQueryPool = nullptr;
    PFN_vkCmdWriteTimestamp vkCmdWriteTimestamp = nullptr;
    PFN_vkCmdWriteTimestamp2 vkCmdWriteTimestamp2 = nullptr;

    // Barriers & dynamic rendering
    PFN_vkCmdPipelineBarrier2 vkCmdPipelineBarrier2 = nullptr;
    PFN_vkCmdBeginRendering vkCmdBeginRendering = nullptr;
    PFN_vkCmdEndRendering vkCmdEndRendering = nullptr;

    // Descriptors
    PFN_vkCreateDescriptorSetLayout vkCreateDescriptorSetLayout = nullptr;
    PFN_vkDestroyDescriptorSetLayout vkDestroyDescriptorSetLayout = nullptr;
    PFN_vkCreateDescriptorPool vkCreateDescriptorPool = nullptr;
    PFN_vkDestroyDescriptorPool vkDestroyDescriptorPool = nullptr;
    PFN_vkResetDescriptorPool vkResetDescriptorPool = nullptr;
    PFN_vkAllocateDescriptorSets vkAllocateDescriptorSets = nullptr;
    PFN_vkUpdateDescriptorSets vkUpdateDescriptorSets = nullptr;

    // Pipelines & shaders
    PFN_vkCreatePipelineLayout vkCreatePipelineLayout = nullptr;
    PFN_vkDestroyPipelineLayout vkDestroyPipelineLayout = nullptr;
    PFN_vkCreatePipelineCache vkCreatePipelineCache = nullptr;
    PFN_vkDestroyPipelineCache vkDestroyPipelineCache = nullptr;
    PFN_vkGetPipelineCacheData vkGetPipelineCacheData = nullptr;
    PFN_vkMergePipelineCaches vkMergePipelineCaches = nullptr;
    PFN_vkCreateShaderModule vkCreateShaderModule = nullptr;
    PFN_vkDestroyShaderModule vkDestroyShaderModule = nullptr;
    PFN_vkCreateGraphicsPipelines vkCreateGraphicsPipelines = nullptr;
    PFN_vkCreateComputePipelines vkCreateComputePipelines = nullptr;
    PFN_vkDestroyPipeline vkDestroyPipeline = nullptr;

    // Optional hardware extensions
    PFN_vkCmdSetFragmentShadingRateKHR vkCmdSetFragmentShadingRateKHR = nullptr;
    PFN_vkCreateAccelerationStructureKHR vkCreateAccelerationStructureKHR = nullptr;
    PFN_vkDestroyAccelerationStructureKHR vkDestroyAccelerationStructureKHR = nullptr;
    PFN_vkGetAccelerationStructureBuildSizesKHR vkGetAccelerationStructureBuildSizesKHR = nullptr;
    PFN_vkCmdBuildAccelerationStructuresKHR vkCmdBuildAccelerationStructuresKHR = nullptr;
    PFN_vkGetAccelerationStructureDeviceAddressKHR vkGetAccelerationStructureDeviceAddressKHR = nullptr;
    PFN_vkCreateMicromapEXT vkCreateMicromapEXT = nullptr;
    PFN_vkDestroyMicromapEXT vkDestroyMicromapEXT = nullptr;
    PFN_vkCmdBuildMicromapsEXT vkCmdBuildMicromapsEXT = nullptr;

    bool loadGlobal(PFN_vkGetInstanceProcAddr loaderProcAddr);
    void loadInstance(VkInstance instance);
    void loadDevice(VkDevice device);
};

struct FeatureCapabilities
{
    uint32_t apiVersion = 0;
    uint32_t vendorId = 0;
    uint32_t deviceId = 0;
    uint32_t driverVersion = 0;
    uint8_t pipelineCacheUuid[VK_UUID_SIZE]{};
    char deviceName[VK_MAX_PHYSICAL_DEVICE_NAME_SIZE]{};

    float timestampPeriodNs = 0.0f;
    uint32_t timestampValidBits = 0;
    bool wineVulkanDetected = false;

    // Vulkan 1.3 / core promoted features
    bool dynamicRendering = false;
    bool synchronization2 = false;
    bool bufferDeviceAddress = false;
    bool timelineSemaphore = false;
    bool descriptorIndexing = false;

    // Bindless descriptor indexing capabilities
    bool descriptorUpdateAfterBind = false;
    bool runtimeDescriptorArray = false;
    bool descriptorBindingPartiallyBound = false;
    bool descriptorBindingVariableDescriptorCount = false;
    bool descriptorBindingUpdateUnusedWhilePending = false;
    uint32_t maxUpdateAfterBindSampledImages = 0;
    uint32_t maxUpdateAfterBindStorageImages = 0;
    uint32_t maxUpdateAfterBindSamplers = 0;
    uint32_t maxUpdateAfterBindStorageBuffers = 0;
    uint32_t maxPerStageUpdateAfterBindResources = 0;

    // Optional extensions (supported vs enabled)
    bool hasAccelerationStructureExt = false;
    bool accelerationStructureEnabled = false;
    bool hasRayQueryExt = false;
    bool rayQueryEnabled = false;
    bool hasOpacityMicromapExt = false;
    bool opacityMicromapEnabled = false;
    bool hasFragmentShadingRateExt = false;
    bool fragmentShadingRateEnabled = false;
    bool attachmentFragmentShadingRate = false;
    bool primitiveFragmentShadingRate = false;
    bool pipelineFragmentShadingRate = false;
    bool hasDebugUtilsExt = false;
    bool debugUtilsEnabled = false;
    bool hasMemoryBudgetExt = false;
    bool memoryBudgetEnabled = false;
};

struct QueueFamilySelection
{
    uint32_t graphics = kInvalidQueueFamily;
    uint32_t compute = kInvalidQueueFamily;
    uint32_t transfer = kInvalidQueueFamily;
    uint32_t present = kInvalidQueueFamily;

    bool hasDedicatedAsyncCompute = false;
    bool hasDedicatedTransfer = false;
};

struct DeviceQueueHandle
{
    VkQueue handle = VK_NULL_HANDLE;
    uint32_t familyIndex = kInvalidQueueFamily;
    uint32_t queueIndex = 0;
    bool dedicated = false;
    std::mutex submitMutex;
};

struct SwapchainConfig
{
    uint32_t width = 1920;
    uint32_t height = 1080;
    uint32_t minImageCount = 3;
    bool vsync = false;
    bool preferHdr10 = false;
    VkFormat preferredFormat = VK_FORMAT_B8G8R8A8_SRGB;
    VkColorSpaceKHR preferredColorSpace = VK_COLOR_SPACE_SRGB_NONLINEAR_KHR;
    VkImageUsageFlags usage = VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT;
};

struct SwapchainState
{
    VkSwapchainKHR swapchain = VK_NULL_HANDLE;
    VkFormat format = VK_FORMAT_UNDEFINED;
    VkColorSpaceKHR colorSpace = VK_COLOR_SPACE_SRGB_NONLINEAR_KHR;
    VkPresentModeKHR presentMode = VK_PRESENT_MODE_FIFO_KHR;
    VkExtent2D extent{0, 0};
    std::vector<VkImage> images;
    std::vector<VkImageView> imageViews;
    std::vector<VkSemaphore> renderFinishedSemaphores;

    [[nodiscard]] bool isValid() const noexcept { return swapchain != VK_NULL_HANDLE; }
};

struct FrameSyncState
{
    VkFence inFlightFence = VK_NULL_HANDLE;
    VkFence computeInFlightFence = VK_NULL_HANDLE;
    VkFence transferInFlightFence = VK_NULL_HANDLE;
    VkSemaphore imageAcquiredSemaphore = VK_NULL_HANDLE;
    VkSemaphore asyncComputeTimeline = VK_NULL_HANDLE;
    uint64_t nextComputeTimelineValue = 1;
    bool imageAcquiredPending = false;
    bool computeSubmitted = false;
    bool transferSubmitted = false;

    VkCommandPool graphicsPool = VK_NULL_HANDLE;
    VkCommandBuffer graphicsCmd = VK_NULL_HANDLE;
    VkCommandPool computePool = VK_NULL_HANDLE;
    VkCommandBuffer computeCmd = VK_NULL_HANDLE;
    VkCommandPool transferPool = VK_NULL_HANDLE;
    VkCommandBuffer transferCmd = VK_NULL_HANDLE;
};

class TimestampQueryPool
{
public:
    TimestampQueryPool() = default;
    ~TimestampQueryPool() = default;

    TimestampQueryPool(const TimestampQueryPool&) = delete;
    TimestampQueryPool& operator=(const TimestampQueryPool&) = delete;

    bool initialize(
        const VulkanDispatch& dispatch,
        VkDevice device,
        uint32_t framesInFlight,
        uint32_t queriesPerFrame,
        float timestampPeriodNs,
        uint32_t timestampValidBits);
    void destroy(const VulkanDispatch& dispatch, VkDevice device);

    void resetFrame(const VulkanDispatch& dispatch, VkCommandBuffer cmd, uint32_t frameIndex);
    uint32_t allocateSlot(uint32_t frameIndex);
    void writeTimestamp(
        const VulkanDispatch& dispatch,
        VkCommandBuffer cmd,
        VkPipelineStageFlags2 stage,
        uint32_t frameIndex,
        uint32_t slotIndex);

    [[nodiscard]] bool readFrameRaw(
        const VulkanDispatch& dispatch,
        VkDevice device,
        uint32_t frameIndex,
        std::vector<uint64_t>& outTicks) const;
    [[nodiscard]] double ticksToMilliseconds(uint64_t startTicks, uint64_t endTicks) const noexcept;

    [[nodiscard]] VkQueryPool handle() const noexcept { return m_pool; }
    [[nodiscard]] uint32_t queriesPerFrame() const noexcept { return m_queriesPerFrame; }
    [[nodiscard]] uint32_t usedCount(uint32_t frameIndex) const noexcept
    {
        return (frameIndex < m_frameCursors.size()) ? m_frameCursors[frameIndex] : 0u;
    }

private:
    VkQueryPool m_pool = VK_NULL_HANDLE;
    uint32_t m_framesInFlight = 0;
    uint32_t m_queriesPerFrame = 0;
    float m_timestampPeriodNs = 0.0f;
    uint32_t m_timestampValidBits = 0;
    std::vector<uint32_t> m_frameCursors;
};

struct VkDeviceConfig
{
    std::string appName = "SWG-NextGen-GL08";
    uint32_t appVersion = VK_MAKE_API_VERSION(0, 1, 0, 0);
    std::string engineName = "Gl08Core";
    uint32_t engineVersion = VK_MAKE_API_VERSION(0, 1, 0, 0);

    // Optional caller-provided loader entry point. If null, loads vulkan-1.dll / libvulkan.so.1 dynamically.
    PFN_vkGetInstanceProcAddr instanceProcAddr = nullptr;

    // Optional pre-created surface (if null and createSurface is provided, invoked after instance creation).
    VkSurfaceKHR externalSurface = VK_NULL_HANDLE;
    std::function<VkSurfaceKHR(const VulkanDispatch&, VkInstance)> createSurface;

    bool enableValidation = false;
    bool enableRayTracingIfAvailable = true;
    bool enableOpacityMicromapIfAvailable = true;
    bool enableVrsIfAvailable = true;
    bool requireSwapchain = true;

    uint32_t framesInFlight = kMaxFramesInFlight;
    uint32_t timestampQueriesPerFrame = 256;
    SwapchainConfig swapchain{};
    LogCallback logger;
};

struct FrameBeginResult
{
    bool ok = false;
    bool swapchainOutOfDate = false;
    uint32_t frameIndex = 0;
    uint32_t swapchainImageIndex = 0;
    VkCommandBuffer graphicsCmd = VK_NULL_HANDLE;
    VkCommandBuffer computeCmd = VK_NULL_HANDLE;
    VkCommandBuffer transferCmd = VK_NULL_HANDLE;
};

class VkDeviceContext
{
public:
    VkDeviceContext() = default;
    ~VkDeviceContext();

    VkDeviceContext(const VkDeviceContext&) = delete;
    VkDeviceContext& operator=(const VkDeviceContext&) = delete;

    bool initialize(const VkDeviceConfig& config);
    void shutdown();

    bool createOrRecreateSwapchain(const SwapchainConfig& config);
    void destroySwapchain();

    FrameBeginResult beginFrame();
    VkResult submitGraphics(
        uint32_t frameIndex,
        uint32_t swapchainImageIndex,
        std::span<const VkSemaphoreSubmitInfo> extraWaits = {},
        std::span<const VkSemaphoreSubmitInfo> extraSignals = {});
    VkResult submitAsyncCompute(
        uint32_t frameIndex,
        std::span<const VkSemaphoreSubmitInfo> waits,
        std::span<const VkSemaphoreSubmitInfo> signals);
    VkResult submitTransfer(
        uint32_t frameIndex,
        std::span<const VkSemaphoreSubmitInfo> waits,
        std::span<const VkSemaphoreSubmitInfo> signals);
    VkResult presentFrame(uint32_t frameIndex, uint32_t swapchainImageIndex);
    void waitIdle() const;

    [[nodiscard]] uint32_t findMemoryType(uint32_t typeBits, VkMemoryPropertyFlags requiredFlags) const noexcept;
    [[nodiscard]] bool queryVramBudget(uint64_t& usedBytes, uint64_t& budgetBytes) const;
    void setDebugObjectName(VkObjectType type, uint64_t handle, std::string_view name) const;
    void beginDebugLabel(VkCommandBuffer cmd, std::string_view name, const std::array<float, 4>& rgba = {0.2f, 0.7f, 1.0f, 1.0f}) const;
    void endDebugLabel(VkCommandBuffer cmd) const;

    [[nodiscard]] bool isInitialized() const noexcept { return m_device != VK_NULL_HANDLE; }
    [[nodiscard]] const VulkanDispatch& dispatch() const noexcept { return m_dispatch; }
    [[nodiscard]] VkInstance instance() const noexcept { return m_instance; }
    [[nodiscard]] VkPhysicalDevice physicalDevice() const noexcept { return m_physicalDevice; }
    [[nodiscard]] VkDevice device() const noexcept { return m_device; }
    [[nodiscard]] VkSurfaceKHR surface() const noexcept { return m_surface; }
    [[nodiscard]] const FeatureCapabilities& capabilities() const noexcept { return m_caps; }
    [[nodiscard]] const QueueFamilySelection& queueFamilies() const noexcept { return m_queueFamilies; }
    [[nodiscard]] DeviceQueueHandle& graphicsQueue() noexcept { return m_graphicsQueue; }
    [[nodiscard]] DeviceQueueHandle& computeQueue() noexcept { return m_computeQueue; }
    [[nodiscard]] DeviceQueueHandle& transferQueue() noexcept { return m_transferQueue; }
    [[nodiscard]] const DeviceQueueHandle& graphicsQueue() const noexcept { return m_graphicsQueue; }
    [[nodiscard]] const DeviceQueueHandle& computeQueue() const noexcept { return m_computeQueue; }
    [[nodiscard]] const DeviceQueueHandle& transferQueue() const noexcept { return m_transferQueue; }
    [[nodiscard]] const SwapchainState& swapchain() const noexcept { return m_swapchain; }
    [[nodiscard]] TimestampQueryPool& timestamps() noexcept { return m_timestamps; }
    [[nodiscard]] const TimestampQueryPool& timestamps() const noexcept { return m_timestamps; }
    [[nodiscard]] uint32_t framesInFlight() const noexcept { return static_cast<uint32_t>(m_frames.size()); }
    [[nodiscard]] uint32_t currentFrameIndex() const noexcept { return m_currentFrame; }
    [[nodiscard]] uint64_t frameNumber() const noexcept { return m_frameNumber; }
    [[nodiscard]] FrameSyncState& frameSync(uint32_t frameIndex) noexcept { return m_frames[frameIndex]; }
    [[nodiscard]] const FrameSyncState& frameSync(uint32_t frameIndex) const noexcept { return m_frames[frameIndex]; }

private:
    bool loadVulkanLoader(PFN_vkGetInstanceProcAddr overrideProc);
    void unloadVulkanLoader();
    bool createInstance(const VkDeviceConfig& config);
    bool pickPhysicalDevice(bool requireSwapchain);
    void probeCapabilities(VkPhysicalDevice device, bool checkExtensions);
    QueueFamilySelection selectQueueFamilies(VkPhysicalDevice device) const;
    bool createLogicalDevice(const VkDeviceConfig& config);
    bool createFrameSyncObjects(uint32_t framesInFlight);
    void destroyFrameSyncObjects();
    void destroySwapchainState(SwapchainState& state);
    void recreateAcquireSemaphore(FrameSyncState& f);
    void recoverAcquiredSemaphore(FrameSyncState& f);
    void recreateFenceSignaledLocked(VkFence& fence, std::string_view label);
    void log(LogSeverity severity, std::string_view message) const;

    void* m_vulkanModule = nullptr;
    VulkanDispatch m_dispatch{};
    VkInstance m_instance = VK_NULL_HANDLE;
    VkDebugUtilsMessengerEXT m_debugMessenger = VK_NULL_HANDLE;
    VkSurfaceKHR m_surface = VK_NULL_HANDLE;
    bool m_ownsSurface = false;
    VkPhysicalDevice m_physicalDevice = VK_NULL_HANDLE;
    VkPhysicalDeviceMemoryProperties m_memoryProps{};
    VkDevice m_device = VK_NULL_HANDLE;

    FeatureCapabilities m_caps{};
    QueueFamilySelection m_queueFamilies{};
    DeviceQueueHandle m_graphicsQueue{};
    DeviceQueueHandle m_computeQueue{};
    DeviceQueueHandle m_transferQueue{};
    SwapchainState m_swapchain{};
    TimestampQueryPool m_timestamps{};

    std::vector<FrameSyncState> m_frames;
    uint32_t m_currentFrame = 0;
    uint64_t m_frameNumber = 0;
    mutable std::atomic<bool> m_vramBudgetWarned{false};
    LogCallback m_logger;
};

} // namespace swg::nextgen::gl08

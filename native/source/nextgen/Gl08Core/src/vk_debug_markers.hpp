#ifndef SWG_NEXTGEN_GL08_VK_DEBUG_MARKERS_HPP
#define SWG_NEXTGEN_GL08_VK_DEBUG_MARKERS_HPP

// ======================================================================
//
// vk_debug_markers.hpp
//
// Header-only VK_EXT_debug_utils label, marker, and object-naming helper
// for clean RenderDoc and NVIDIA Nsight GPU pass profiling on RTX 4080.
//
// Properties:
//   - C++20, zero external dependencies (Vulkan headers + STL only)
//   - VK_NO_PROTOTYPES=1 safe (all entry points loaded via function ptrs)
//   - Automatic zero-cost no-op when VK_EXT_debug_utils is disabled/absent
//   - Zero heap allocations for label/object names up to 511 bytes
//   - Exception-safe and -fno-exceptions compatible
//   - Guaranteed balanced Begin/End debug labels via RAII ScopedCmdLabel
//     and ScopedQueueLabel
//
// ======================================================================

#include <vulkan/vulkan_core.h>

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string_view>
#include <type_traits>
#include <utility>

namespace swg::nextgen::gl08
{

using DebugColor = std::array<float, 4>;

enum class DebugPassCategory : uint8_t
{
    Default = 0,
    RenderGraph,
    RenderGraphCompute,
    RenderGraphTransfer,
    RT,
    RtAccel,
    RtDenoise,
    Features,
    UI,
};

// Distinct RGBA palette tuned for quick visual scanning in RenderDoc & Nsight.
// RenderGraph colors match existing vk_render_graph.cpp queue label hues.
namespace debug_colors
{

inline constexpr DebugColor kDefault            {0.65f, 0.65f, 0.70f, 1.00f};

// RenderGraph passes
inline constexpr DebugColor kRenderGraph        {0.20f, 0.70f, 1.00f, 1.00f};
inline constexpr DebugColor kRenderGraphCompute {0.90f, 0.70f, 1.00f, 1.00f};
inline constexpr DebugColor kRenderGraphTransfer{0.20f, 0.70f, 0.30f, 1.00f};

// Ray Tracing (BLAS/TLAS, ray query passes, SVGf/NRD denoising)
inline constexpr DebugColor kRT                 {0.85f, 0.25f, 0.95f, 1.00f};
inline constexpr DebugColor kRtAccel            {0.68f, 0.20f, 0.90f, 1.00f};
inline constexpr DebugColor kRtDenoise          {0.96f, 0.45f, 0.78f, 1.00f};

// Next-gen rendering features (clustered cull, Hi-Z, ocean, fog, clouds, particles)
inline constexpr DebugColor kFeatures           {0.25f, 0.85f, 0.55f, 1.00f};

// UI / HUD / overlay / present
inline constexpr DebugColor kUI                 {1.00f, 0.72f, 0.15f, 1.00f};

[[nodiscard]] constexpr DebugColor forCategory(DebugPassCategory category) noexcept
{
    switch (category)
    {
    case DebugPassCategory::RenderGraph:         return kRenderGraph;
    case DebugPassCategory::RenderGraphCompute:  return kRenderGraphCompute;
    case DebugPassCategory::RenderGraphTransfer: return kRenderGraphTransfer;
    case DebugPassCategory::RT:                  return kRT;
    case DebugPassCategory::RtAccel:             return kRtAccel;
    case DebugPassCategory::RtDenoise:           return kRtDenoise;
    case DebugPassCategory::Features:            return kFeatures;
    case DebugPassCategory::UI:                  return kUI;
    case DebugPassCategory::Default:
    default:                                     return kDefault;
    }
}

[[nodiscard]] constexpr DebugColor renderGraph() noexcept         { return kRenderGraph; }
[[nodiscard]] constexpr DebugColor renderGraphCompute() noexcept  { return kRenderGraphCompute; }
[[nodiscard]] constexpr DebugColor renderGraphTransfer() noexcept { return kRenderGraphTransfer; }
[[nodiscard]] constexpr DebugColor rt() noexcept                  { return kRT; }
[[nodiscard]] constexpr DebugColor rtAccel() noexcept             { return kRtAccel; }
[[nodiscard]] constexpr DebugColor rtDenoise() noexcept           { return kRtDenoise; }
[[nodiscard]] constexpr DebugColor features() noexcept            { return kFeatures; }
[[nodiscard]] constexpr DebugColor ui() noexcept                  { return kUI; }

[[nodiscard]] constexpr DebugColor makeColor(float r, float g, float b, float a = 1.0f) noexcept
{
    return DebugColor{r, g, b, a};
}

} // namespace debug_colors

namespace detail
{

inline constexpr std::size_t kDebugInlineNameCapacity = 512u;

struct InlineCString
{
    char storage[kDebugInlineNameCapacity]{};
    const char* ptr = nullptr;

    explicit InlineCString(std::string_view sv) noexcept
    {
        if (sv.empty())
        {
            ptr = nullptr;
            return;
        }
        const std::size_t count = (std::min)(sv.size(), kDebugInlineNameCapacity - 1u);
        std::memcpy(storage, sv.data(), count);
        storage[count] = '\0';
        ptr = storage;
    }

    [[nodiscard]] const char* c_str() const noexcept { return ptr; }
    [[nodiscard]] bool empty() const noexcept { return ptr == nullptr || ptr[0] == '\0'; }
};

template <typename FnT>
inline void loadDebugUtilsFn(
    VkInstance instance,
    VkDevice device,
    PFN_vkGetInstanceProcAddr gipa,
    PFN_vkGetDeviceProcAddr gdpa,
    FnT& outFn,
    const char* name) noexcept
{
    static_assert(std::is_pointer_v<FnT>, "Vulkan function pointer type required");
    static_assert(sizeof(FnT) == sizeof(PFN_vkVoidFunction), "Function pointer size mismatch");

    PFN_vkVoidFunction proc = nullptr;
    if (gdpa != nullptr && device != VK_NULL_HANDLE)
    {
        proc = gdpa(device, name);
    }
    if (proc == nullptr && gipa != nullptr && instance != VK_NULL_HANDLE)
    {
        proc = gipa(instance, name);
    }

    if (proc != nullptr)
    {
        std::memcpy(&outFn, &proc, sizeof(FnT));
    }
    else
    {
        outFn = nullptr;
    }
}

[[nodiscard]] inline VkDebugUtilsLabelEXT makeLabelInfo(const char* name, const DebugColor& color) noexcept
{
    VkDebugUtilsLabelEXT info{};
    info.sType = VK_STRUCTURE_TYPE_DEBUG_UTILS_LABEL_EXT;
    info.pNext = nullptr;
    info.pLabelName = name;
    std::memcpy(info.color, color.data(), sizeof(float) * 4u);
    return info;
}

template <typename VkHandleT>
[[nodiscard]] inline uint64_t debugObjectHandleToUint64(VkHandleT handle) noexcept
{
    if constexpr (std::is_pointer_v<VkHandleT>)
    {
        return static_cast<uint64_t>(reinterpret_cast<std::uintptr_t>(handle));
    }
    else
    {
        return static_cast<uint64_t>(handle);
    }
}

} // namespace detail

// Lightweight runtime wrapper around VK_EXT_debug_utils label & object-naming
// commands. All methods are safe, noexcept no-ops when disabled or when the
// relevant entry point is unavailable.
class VkDebugMarkers
{
public:
    VkDebugMarkers() noexcept = default;

    // Resolve VK_EXT_debug_utils entry points via vkGetDeviceProcAddr with
    // fallback to vkGetInstanceProcAddr. If extensionEnabled is false or no
    // device/proc loader is provided, remains disabled (all calls are no-ops).
    void init(
        VkInstance instance,
        VkDevice device,
        PFN_vkGetInstanceProcAddr gipa,
        PFN_vkGetDeviceProcAddr gdpa,
        bool extensionEnabled) noexcept
    {
        reset();
        if (!extensionEnabled || device == VK_NULL_HANDLE || (gipa == nullptr && gdpa == nullptr))
        {
            return;
        }

        m_device = device;
        detail::loadDebugUtilsFn(instance, device, gipa, gdpa, m_cmdBeginLabel,    "vkCmdBeginDebugUtilsLabelEXT");
        detail::loadDebugUtilsFn(instance, device, gipa, gdpa, m_cmdEndLabel,      "vkCmdEndDebugUtilsLabelEXT");
        detail::loadDebugUtilsFn(instance, device, gipa, gdpa, m_cmdInsertLabel,   "vkCmdInsertDebugUtilsLabelEXT");
        detail::loadDebugUtilsFn(instance, device, gipa, gdpa, m_queueBeginLabel,  "vkQueueBeginDebugUtilsLabelEXT");
        detail::loadDebugUtilsFn(instance, device, gipa, gdpa, m_queueEndLabel,    "vkQueueEndDebugUtilsLabelEXT");
        detail::loadDebugUtilsFn(instance, device, gipa, gdpa, m_queueInsertLabel, "vkQueueInsertDebugUtilsLabelEXT");
        detail::loadDebugUtilsFn(instance, device, gipa, gdpa, m_setObjectName,    "vkSetDebugUtilsObjectNameEXT");
        detail::loadDebugUtilsFn(instance, device, gipa, gdpa, m_setObjectTag,     "vkSetDebugUtilsObjectTagEXT");

        m_enabled = hasAnyEntryPoint();
    }

    // Bind directly to pre-loaded function pointers (e.g. from VulkanDispatch
    // or unit-test mocks). Remains disabled if enabled is false, device is null,
    // or all supplied pointers are null.
    void initFromPointers(
        VkDevice device,
        PFN_vkCmdBeginDebugUtilsLabelEXT cmdBeginFn,
        PFN_vkCmdEndDebugUtilsLabelEXT cmdEndFn,
        PFN_vkCmdInsertDebugUtilsLabelEXT cmdInsertFn,
        PFN_vkSetDebugUtilsObjectNameEXT setObjectNameFn,
        bool enabled = true,
        PFN_vkQueueBeginDebugUtilsLabelEXT queueBeginFn = nullptr,
        PFN_vkQueueEndDebugUtilsLabelEXT queueEndFn = nullptr,
        PFN_vkQueueInsertDebugUtilsLabelEXT queueInsertFn = nullptr,
        PFN_vkSetDebugUtilsObjectTagEXT setObjectTagFn = nullptr) noexcept
    {
        reset();
        if (!enabled || device == VK_NULL_HANDLE)
        {
            return;
        }

        m_device = device;
        m_cmdBeginLabel = cmdBeginFn;
        m_cmdEndLabel = cmdEndFn;
        m_cmdInsertLabel = cmdInsertFn;
        m_queueBeginLabel = queueBeginFn;
        m_queueEndLabel = queueEndFn;
        m_queueInsertLabel = queueInsertFn;
        m_setObjectName = setObjectNameFn;
        m_setObjectTag = setObjectTagFn;

        m_enabled = hasAnyEntryPoint();
    }

    void reset() noexcept
    {
        m_device = VK_NULL_HANDLE;
        m_enabled = false;
        m_cmdBeginLabel = nullptr;
        m_cmdEndLabel = nullptr;
        m_cmdInsertLabel = nullptr;
        m_queueBeginLabel = nullptr;
        m_queueEndLabel = nullptr;
        m_queueInsertLabel = nullptr;
        m_setObjectName = nullptr;
        m_setObjectTag = nullptr;
    }

    [[nodiscard]] bool isEnabled() const noexcept { return m_enabled; }
    [[nodiscard]] bool canLabelCommands() const noexcept
    {
        return m_enabled && m_cmdBeginLabel != nullptr && m_cmdEndLabel != nullptr;
    }
    [[nodiscard]] bool canInsertCommandMarkers() const noexcept
    {
        return m_enabled && m_cmdInsertLabel != nullptr;
    }
    [[nodiscard]] bool canLabelQueues() const noexcept
    {
        return m_enabled && m_queueBeginLabel != nullptr && m_queueEndLabel != nullptr;
    }
    [[nodiscard]] bool canInsertQueueMarkers() const noexcept
    {
        return m_enabled && m_queueInsertLabel != nullptr;
    }
    [[nodiscard]] bool canNameObjects() const noexcept
    {
        return m_enabled && m_device != VK_NULL_HANDLE && m_setObjectName != nullptr;
    }
    [[nodiscard]] bool canTagObjects() const noexcept
    {
        return m_enabled && m_device != VK_NULL_HANDLE && m_setObjectTag != nullptr;
    }
    [[nodiscard]] VkDevice device() const noexcept { return m_device; }

    // ------------------------------------------------------------------
    // Command buffer labels & markers
    // ------------------------------------------------------------------

    [[nodiscard]] bool tryBeginCmdLabel(
        VkCommandBuffer cmd,
        const char* name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        if (!canLabelCommands() || cmd == VK_NULL_HANDLE || name == nullptr || name[0] == '\0')
        {
            return false;
        }
        const VkDebugUtilsLabelEXT info = detail::makeLabelInfo(name, color);
        m_cmdBeginLabel(cmd, &info);
        return true;
    }

    [[nodiscard]] bool tryBeginCmdLabel(
        VkCommandBuffer cmd,
        std::string_view name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        if (!canLabelCommands() || cmd == VK_NULL_HANDLE || name.empty())
        {
            return false;
        }
        const detail::InlineCString cstr(name);
        if (cstr.empty())
        {
            return false;
        }
        const VkDebugUtilsLabelEXT info = detail::makeLabelInfo(cstr.c_str(), color);
        m_cmdBeginLabel(cmd, &info);
        return true;
    }

    void beginCmdLabel(
        VkCommandBuffer cmd,
        const char* name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        (void)tryBeginCmdLabel(cmd, name, color);
    }

    void beginCmdLabel(
        VkCommandBuffer cmd,
        std::string_view name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        (void)tryBeginCmdLabel(cmd, name, color);
    }

    void beginCmdLabel(
        VkCommandBuffer cmd,
        std::string_view name,
        DebugPassCategory category) const noexcept
    {
        (void)tryBeginCmdLabel(cmd, name, debug_colors::forCategory(category));
    }

    void endCmdLabel(VkCommandBuffer cmd) const noexcept
    {
        if (!canLabelCommands() || cmd == VK_NULL_HANDLE)
        {
            return;
        }
        m_cmdEndLabel(cmd);
    }

    void insertCmdLabel(
        VkCommandBuffer cmd,
        const char* name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        if (!canInsertCommandMarkers() || cmd == VK_NULL_HANDLE || name == nullptr || name[0] == '\0')
        {
            return;
        }
        const VkDebugUtilsLabelEXT info = detail::makeLabelInfo(name, color);
        m_cmdInsertLabel(cmd, &info);
    }

    void insertCmdLabel(
        VkCommandBuffer cmd,
        std::string_view name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        if (!canInsertCommandMarkers() || cmd == VK_NULL_HANDLE || name.empty())
        {
            return;
        }
        const detail::InlineCString cstr(name);
        if (cstr.empty())
        {
            return;
        }
        const VkDebugUtilsLabelEXT info = detail::makeLabelInfo(cstr.c_str(), color);
        m_cmdInsertLabel(cmd, &info);
    }

    void insertCmdLabel(
        VkCommandBuffer cmd,
        std::string_view name,
        DebugPassCategory category) const noexcept
    {
        insertCmdLabel(cmd, name, debug_colors::forCategory(category));
    }

    // ------------------------------------------------------------------
    // Queue labels & markers
    // ------------------------------------------------------------------

    [[nodiscard]] bool tryBeginQueueLabel(
        VkQueue queue,
        const char* name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        if (!canLabelQueues() || queue == VK_NULL_HANDLE || name == nullptr || name[0] == '\0')
        {
            return false;
        }
        const VkDebugUtilsLabelEXT info = detail::makeLabelInfo(name, color);
        m_queueBeginLabel(queue, &info);
        return true;
    }

    [[nodiscard]] bool tryBeginQueueLabel(
        VkQueue queue,
        std::string_view name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        if (!canLabelQueues() || queue == VK_NULL_HANDLE || name.empty())
        {
            return false;
        }
        const detail::InlineCString cstr(name);
        if (cstr.empty())
        {
            return false;
        }
        const VkDebugUtilsLabelEXT info = detail::makeLabelInfo(cstr.c_str(), color);
        m_queueBeginLabel(queue, &info);
        return true;
    }

    void beginQueueLabel(
        VkQueue queue,
        const char* name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        (void)tryBeginQueueLabel(queue, name, color);
    }

    void beginQueueLabel(
        VkQueue queue,
        std::string_view name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        (void)tryBeginQueueLabel(queue, name, color);
    }

    void beginQueueLabel(
        VkQueue queue,
        std::string_view name,
        DebugPassCategory category) const noexcept
    {
        (void)tryBeginQueueLabel(queue, name, debug_colors::forCategory(category));
    }

    void endQueueLabel(VkQueue queue) const noexcept
    {
        if (!canLabelQueues() || queue == VK_NULL_HANDLE)
        {
            return;
        }
        m_queueEndLabel(queue);
    }

    void insertQueueLabel(
        VkQueue queue,
        const char* name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        if (!canInsertQueueMarkers() || queue == VK_NULL_HANDLE || name == nullptr || name[0] == '\0')
        {
            return;
        }
        const VkDebugUtilsLabelEXT info = detail::makeLabelInfo(name, color);
        m_queueInsertLabel(queue, &info);
    }

    void insertQueueLabel(
        VkQueue queue,
        std::string_view name,
        const DebugColor& color = debug_colors::kDefault) const noexcept
    {
        if (!canInsertQueueMarkers() || queue == VK_NULL_HANDLE || name.empty())
        {
            return;
        }
        const detail::InlineCString cstr(name);
        if (cstr.empty())
        {
            return;
        }
        const VkDebugUtilsLabelEXT info = detail::makeLabelInfo(cstr.c_str(), color);
        m_queueInsertLabel(queue, &info);
    }

    void insertQueueLabel(
        VkQueue queue,
        std::string_view name,
        DebugPassCategory category) const noexcept
    {
        insertQueueLabel(queue, name, debug_colors::forCategory(category));
    }

    // ------------------------------------------------------------------
    // Object naming & tagging
    // ------------------------------------------------------------------

    void setObjectName(VkObjectType objectType, uint64_t handle, const char* name) const noexcept
    {
        if (!canNameObjects() || handle == 0u || name == nullptr || name[0] == '\0')
        {
            return;
        }
        VkDebugUtilsObjectNameInfoEXT info{};
        info.sType = VK_STRUCTURE_TYPE_DEBUG_UTILS_OBJECT_NAME_INFO_EXT;
        info.pNext = nullptr;
        info.objectType = objectType;
        info.objectHandle = handle;
        info.pObjectName = name;
        (void)m_setObjectName(m_device, &info);
    }

    void setObjectName(VkObjectType objectType, uint64_t handle, std::string_view name) const noexcept
    {
        if (!canNameObjects() || handle == 0u || name.empty())
        {
            return;
        }
        const detail::InlineCString cstr(name);
        if (cstr.empty())
        {
            return;
        }
        setObjectName(objectType, handle, cstr.c_str());
    }

    void setObjectName(VkObjectType, std::nullptr_t, std::string_view) const noexcept
    {
    }

    template <typename VkHandleT>
        requires ((std::is_pointer_v<VkHandleT> || std::is_integral_v<VkHandleT>) &&
                  !std::is_same_v<std::remove_cv_t<VkHandleT>, uint64_t> &&
                  !std::is_same_v<std::remove_cv_t<VkHandleT>, bool>)
    void setObjectName(VkObjectType objectType, VkHandleT handle, const char* name) const noexcept
    {
        setObjectName(objectType, detail::debugObjectHandleToUint64(handle), name);
    }

    template <typename VkHandleT>
        requires ((std::is_pointer_v<VkHandleT> || std::is_integral_v<VkHandleT>) &&
                  !std::is_same_v<std::remove_cv_t<VkHandleT>, uint64_t> &&
                  !std::is_same_v<std::remove_cv_t<VkHandleT>, bool>)
    void setObjectName(VkObjectType objectType, VkHandleT handle, std::string_view name) const noexcept
    {
        setObjectName(objectType, detail::debugObjectHandleToUint64(handle), name);
    }

    void setObjectTag(
        VkObjectType objectType,
        uint64_t handle,
        uint64_t tagName,
        std::size_t tagSize,
        const void* tagData) const noexcept
    {
        if (!canTagObjects() || handle == 0u || tagSize == 0u || tagData == nullptr)
        {
            return;
        }
        VkDebugUtilsObjectTagInfoEXT info{};
        info.sType = VK_STRUCTURE_TYPE_DEBUG_UTILS_OBJECT_TAG_INFO_EXT;
        info.pNext = nullptr;
        info.objectType = objectType;
        info.objectHandle = handle;
        info.tagName = tagName;
        info.tagSize = tagSize;
        info.pTag = tagData;
        (void)m_setObjectTag(m_device, &info);
    }

private:
    [[nodiscard]] bool hasAnyEntryPoint() const noexcept
    {
        return m_cmdBeginLabel != nullptr ||
               m_cmdEndLabel != nullptr ||
               m_cmdInsertLabel != nullptr ||
               m_queueBeginLabel != nullptr ||
               m_queueEndLabel != nullptr ||
               m_queueInsertLabel != nullptr ||
               m_setObjectName != nullptr ||
               m_setObjectTag != nullptr;
    }

    VkDevice m_device = VK_NULL_HANDLE;
    bool m_enabled = false;

    PFN_vkCmdBeginDebugUtilsLabelEXT m_cmdBeginLabel = nullptr;
    PFN_vkCmdEndDebugUtilsLabelEXT m_cmdEndLabel = nullptr;
    PFN_vkCmdInsertDebugUtilsLabelEXT m_cmdInsertLabel = nullptr;
    PFN_vkQueueBeginDebugUtilsLabelEXT m_queueBeginLabel = nullptr;
    PFN_vkQueueEndDebugUtilsLabelEXT m_queueEndLabel = nullptr;
    PFN_vkQueueInsertDebugUtilsLabelEXT m_queueInsertLabel = nullptr;
    PFN_vkSetDebugUtilsObjectNameEXT m_setObjectName = nullptr;
    PFN_vkSetDebugUtilsObjectTagEXT m_setObjectTag = nullptr;
};

// RAII scoped command-buffer debug label. Guarantees vkCmdEndDebugUtilsLabelEXT
// is called if and only if the matching vkCmdBeginDebugUtilsLabelEXT was emitted.
class [[nodiscard]] ScopedCmdLabel
{
public:
    ScopedCmdLabel() noexcept = default;

    ScopedCmdLabel(
        const VkDebugMarkers& markers,
        VkCommandBuffer cmd,
        const char* name,
        const DebugColor& color = debug_colors::kDefault) noexcept
        : m_markers(&markers), m_cmd(cmd)
    {
        m_active = m_markers->tryBeginCmdLabel(m_cmd, name, color);
    }

    ScopedCmdLabel(
        const VkDebugMarkers& markers,
        VkCommandBuffer cmd,
        std::string_view name,
        const DebugColor& color = debug_colors::kDefault) noexcept
        : m_markers(&markers), m_cmd(cmd)
    {
        m_active = m_markers->tryBeginCmdLabel(m_cmd, name, color);
    }

    ScopedCmdLabel(
        const VkDebugMarkers& markers,
        VkCommandBuffer cmd,
        const char* name,
        DebugPassCategory category) noexcept
        : ScopedCmdLabel(markers, cmd, name, debug_colors::forCategory(category))
    {
    }

    ScopedCmdLabel(
        const VkDebugMarkers& markers,
        VkCommandBuffer cmd,
        std::string_view name,
        DebugPassCategory category) noexcept
        : ScopedCmdLabel(markers, cmd, name, debug_colors::forCategory(category))
    {
    }

    ScopedCmdLabel(
        const VkDebugMarkers* markers,
        VkCommandBuffer cmd,
        const char* name,
        const DebugColor& color = debug_colors::kDefault) noexcept
        : m_markers(markers), m_cmd(cmd)
    {
        if (m_markers != nullptr)
        {
            m_active = m_markers->tryBeginCmdLabel(m_cmd, name, color);
        }
    }

    ScopedCmdLabel(
        const VkDebugMarkers* markers,
        VkCommandBuffer cmd,
        std::string_view name,
        const DebugColor& color = debug_colors::kDefault) noexcept
        : m_markers(markers), m_cmd(cmd)
    {
        if (m_markers != nullptr)
        {
            m_active = m_markers->tryBeginCmdLabel(m_cmd, name, color);
        }
    }

    ScopedCmdLabel(
        const VkDebugMarkers* markers,
        VkCommandBuffer cmd,
        std::string_view name,
        DebugPassCategory category) noexcept
        : ScopedCmdLabel(markers, cmd, name, debug_colors::forCategory(category))
    {
    }

    ~ScopedCmdLabel() noexcept
    {
        end();
    }

    ScopedCmdLabel(const ScopedCmdLabel&) = delete;
    ScopedCmdLabel& operator=(const ScopedCmdLabel&) = delete;

    ScopedCmdLabel(ScopedCmdLabel&& other) noexcept
        : m_markers(std::exchange(other.m_markers, nullptr)),
          m_cmd(std::exchange(other.m_cmd, VK_NULL_HANDLE)),
          m_active(std::exchange(other.m_active, false))
    {
    }

    ScopedCmdLabel& operator=(ScopedCmdLabel&& other) noexcept
    {
        if (this != &other)
        {
            end();
            m_markers = std::exchange(other.m_markers, nullptr);
            m_cmd = std::exchange(other.m_cmd, VK_NULL_HANDLE);
            m_active = std::exchange(other.m_active, false);
        }
        return *this;
    }

    void end() noexcept
    {
        if (m_active && m_markers != nullptr)
        {
            m_markers->endCmdLabel(m_cmd);
        }
        m_active = false;
        m_markers = nullptr;
        m_cmd = VK_NULL_HANDLE;
    }

    [[nodiscard]] bool isActive() const noexcept { return m_active; }

private:
    const VkDebugMarkers* m_markers = nullptr;
    VkCommandBuffer m_cmd = VK_NULL_HANDLE;
    bool m_active = false;
};

// RAII scoped queue debug label (useful for frame/submission scopes in Nsight).
class [[nodiscard]] ScopedQueueLabel
{
public:
    ScopedQueueLabel() noexcept = default;

    ScopedQueueLabel(
        const VkDebugMarkers& markers,
        VkQueue queue,
        const char* name,
        const DebugColor& color = debug_colors::kDefault) noexcept
        : m_markers(&markers), m_queue(queue)
    {
        m_active = m_markers->tryBeginQueueLabel(m_queue, name, color);
    }

    ScopedQueueLabel(
        const VkDebugMarkers& markers,
        VkQueue queue,
        std::string_view name,
        const DebugColor& color = debug_colors::kDefault) noexcept
        : m_markers(&markers), m_queue(queue)
    {
        m_active = m_markers->tryBeginQueueLabel(m_queue, name, color);
    }

    ScopedQueueLabel(
        const VkDebugMarkers& markers,
        VkQueue queue,
        std::string_view name,
        DebugPassCategory category) noexcept
        : ScopedQueueLabel(markers, queue, name, debug_colors::forCategory(category))
    {
    }

    ~ScopedQueueLabel() noexcept
    {
        end();
    }

    ScopedQueueLabel(const ScopedQueueLabel&) = delete;
    ScopedQueueLabel& operator=(const ScopedQueueLabel&) = delete;

    ScopedQueueLabel(ScopedQueueLabel&& other) noexcept
        : m_markers(std::exchange(other.m_markers, nullptr)),
          m_queue(std::exchange(other.m_queue, VK_NULL_HANDLE)),
          m_active(std::exchange(other.m_active, false))
    {
    }

    ScopedQueueLabel& operator=(ScopedQueueLabel&& other) noexcept
    {
        if (this != &other)
        {
            end();
            m_markers = std::exchange(other.m_markers, nullptr);
            m_queue = std::exchange(other.m_queue, VK_NULL_HANDLE);
            m_active = std::exchange(other.m_active, false);
        }
        return *this;
    }

    void end() noexcept
    {
        if (m_active && m_markers != nullptr)
        {
            m_markers->endQueueLabel(m_queue);
        }
        m_active = false;
        m_markers = nullptr;
        m_queue = VK_NULL_HANDLE;
    }

    [[nodiscard]] bool isActive() const noexcept { return m_active; }

private:
    const VkDebugMarkers* m_markers = nullptr;
    VkQueue m_queue = VK_NULL_HANDLE;
    bool m_active = false;
};

} // namespace swg::nextgen::gl08

#endif // SWG_NEXTGEN_GL08_VK_DEBUG_MARKERS_HPP

// ======================================================================
//
// vk_upscalers.cpp
//
// Implementation of the unified Vulkan 1.3 Upscaler & Frame Generation
// adapter with graceful fallback to TAA / Spatial CAS.
//
// ======================================================================

#include "vk_upscalers.hpp"

namespace swg::nextgen::gl08::features
{

// ----------------------------------------------------------------------
// Quality / jitter / LOD bias utilities
// ----------------------------------------------------------------------

float getUpscaleRatioForQuality(UpscalerQuality quality) noexcept
{
    switch (quality)
    {
        case UpscalerQuality::NativeAA:         return 1.0f;
        case UpscalerQuality::Quality:          return 1.5f;
        case UpscalerQuality::Balanced:         return 1.7f;
        case UpscalerQuality::Performance:      return 2.0f;
        case UpscalerQuality::UltraPerformance: return 3.0f;
        default:                                return 1.5f;
    }
}

void computeRecommendedRenderResolution(
    uint32_t displayWidth,
    uint32_t displayHeight,
    UpscalerQuality quality,
    uint32_t & outRenderWidth,
    uint32_t & outRenderHeight) noexcept
{
    const float ratio = std::max(getUpscaleRatioForQuality(quality), 1.0f);
    const uint32_t w = static_cast<uint32_t>(std::round(static_cast<float>(displayWidth) / ratio));
    const uint32_t h = static_cast<uint32_t>(std::round(static_cast<float>(displayHeight) / ratio));
    outRenderWidth = std::max(64u, std::min(w, displayWidth));
    outRenderHeight = std::max(64u, std::min(h, displayHeight));
}

float computeRecommendedMipLodBias(
    uint32_t renderWidth,
    uint32_t displayWidth,
    float extraBias) noexcept
{
    if (renderWidth == 0u || displayWidth == 0u) return extraBias;
    const float ratio = static_cast<float>(renderWidth) / static_cast<float>(displayWidth);
    return std::log2(std::max(ratio, 1e-4f)) - 1.0f + extraBias;
}

uint32_t computeJitterPhaseCount(uint32_t renderWidth, uint32_t displayWidth) noexcept
{
    if (renderWidth == 0u || displayWidth == 0u) return 8u;
    const float scale = static_cast<float>(displayWidth) / static_cast<float>(renderWidth);
    const uint32_t count = static_cast<uint32_t>(std::ceil(8.0f * scale * scale));
    return std::clamp(count, 8u, 64u);
}

Vec2 computeHaltonJitter(uint64_t frameIndex, uint32_t phaseCount) noexcept
{
    const uint32_t phases = std::max(phaseCount, 1u);
    const uint32_t idx = static_cast<uint32_t>(frameIndex % phases) + 1u;
    return { halton(idx, 2u) - 0.5f, halton(idx, 3u) - 0.5f };
}

const char * toString(UpscalerBackend backend) noexcept
{
    switch (backend)
    {
        case UpscalerBackend::Auto:       return "Auto";
        case UpscalerBackend::Dlss:       return "DLSS/Streamline";
        case UpscalerBackend::Fsr3:       return "FSR3";
        case UpscalerBackend::Xess:       return "XeSS";
        case UpscalerBackend::Tsr:        return "TSR";
        case UpscalerBackend::Taa:        return "TAA";
        case UpscalerBackend::SpatialCas: return "SpatialCAS";
        default:                          return "Unknown";
    }
}

const char * toString(FrameGenBackend backend) noexcept
{
    switch (backend)
    {
        case FrameGenBackend::Disabled: return "Disabled";
        case FrameGenBackend::Auto:     return "Auto";
        case FrameGenBackend::DlssFg:   return "DLSS-FG";
        case FrameGenBackend::Fsr3Fg:   return "FSR3-FG";
        default:                        return "Unknown";
    }
}

const char * toString(UpscalerQuality quality) noexcept
{
    switch (quality)
    {
        case UpscalerQuality::NativeAA:         return "NativeAA";
        case UpscalerQuality::Quality:          return "Quality";
        case UpscalerQuality::Balanced:         return "Balanced";
        case UpscalerQuality::Performance:      return "Performance";
        case UpscalerQuality::UltraPerformance: return "UltraPerformance";
        default:                                return "Unknown";
    }
}

// ----------------------------------------------------------------------
// UpscalerAdapter
// ----------------------------------------------------------------------

UpscalerAdapter::~UpscalerAdapter()
{
    shutdown();
#if SWG_GL08_HAS_VULKAN
    destroyVulkan();
#endif
}

void UpscalerAdapter::registerProvider(std::shared_ptr<IUpscalerProvider> provider)
{
    if (!provider) return;
    for (auto & existing : providers_)
    {
        if (existing->backend() == provider->backend())
        {
            existing = std::move(provider);
            return;
        }
    }
    providers_.push_back(std::move(provider));
}

void UpscalerAdapter::registerFrameGenProvider(std::shared_ptr<IFrameGenProvider> provider)
{
    if (!provider) return;
    for (auto & existing : frameGenProviders_)
    {
        if (existing->backend() == provider->backend())
        {
            existing = std::move(provider);
            return;
        }
    }
    frameGenProviders_.push_back(std::move(provider));
}

std::shared_ptr<IUpscalerProvider> UpscalerAdapter::findProvider(UpscalerBackend backend) const noexcept
{
    for (const auto & p : providers_)
    {
        if (p && p->backend() == backend) return p;
    }
    return nullptr;
}

std::shared_ptr<IFrameGenProvider> UpscalerAdapter::findFrameGenProvider(FrameGenBackend backend) const noexcept
{
    for (const auto & p : frameGenProviders_)
    {
        if (p && p->backend() == backend) return p;
    }
    return nullptr;
}

std::vector<UpscalerBackend> UpscalerAdapter::buildFallbackChain(UpscalerBackend requested) const
{
    std::vector<UpscalerBackend> chain;
    auto pushUnique = [&](UpscalerBackend b) {
        if (std::find(chain.begin(), chain.end(), b) == chain.end())
        {
            chain.push_back(b);
        }
    };

    if (requested == UpscalerBackend::Auto)
    {
        pushUnique(UpscalerBackend::Dlss);
        pushUnique(UpscalerBackend::Fsr3);
        pushUnique(UpscalerBackend::Xess);
        pushUnique(UpscalerBackend::Tsr);
    }
    else
    {
        pushUnique(requested);
    }

    pushUnique(UpscalerBackend::Taa);
    pushUnique(UpscalerBackend::SpatialCas);
    return chain;
}

FeatureResult UpscalerAdapter::initialize(const UpscalerConfig & config) noexcept
{
    if (config.displayWidth == 0u || config.displayHeight == 0u)
    {
        return FeatureResult::fail(FeatureStatus::InvalidArgument, "Invalid display dimensions for upscaler");
    }

    shutdown();
    config_ = config;
    config_.sharpness = std::clamp(config_.sharpness, 0.0f, 1.0f);

    if (config_.renderWidth == 0u || config_.renderHeight == 0u)
    {
        computeRecommendedRenderResolution(
            config_.displayWidth,
            config_.displayHeight,
            config_.quality,
            config_.renderWidth,
            config_.renderHeight);
    }

    jitterPhaseCount_ = computeJitterPhaseCount(config_.renderWidth, config_.displayWidth);
    initialized_ = true;

    const auto chain = buildFallbackChain(config_.requestedBackend);
    bool fallbackUsed = false;

    for (size_t i = 0u; i < chain.size(); ++i)
    {
        const UpscalerBackend candidate = chain[i];
        auto provider = findProvider(candidate);
        if (provider && provider->isAvailable())
        {
            const FeatureResult res = provider->initialize(config_);
            if (res.ok())
            {
                activeProvider_ = std::move(provider);
                activeBackend_ = candidate;
                fallbackUsed = (config_.requestedBackend != UpscalerBackend::Auto &&
                                candidate != config_.requestedBackend);
                break;
            }
        }
    }

    if (!activeProvider_)
    {
        // Graceful built-in fallback: TAA if caller requested temporal, else SpatialCAS.
        activeBackend_ = (config_.requestedBackend == UpscalerBackend::SpatialCas)
            ? UpscalerBackend::SpatialCas
            : UpscalerBackend::Taa;
        fallbackUsed = (config_.requestedBackend != UpscalerBackend::Auto &&
                        config_.requestedBackend != activeBackend_);
    }

    // Optional Frame Generation hook.
    activeFrameGen_ = FrameGenBackend::Disabled;
    if (config_.requestedFrameGen != FrameGenBackend::Disabled)
    {
        const std::array<FrameGenBackend, 2> fgOrder = (config_.requestedFrameGen == FrameGenBackend::Fsr3Fg)
            ? std::array<FrameGenBackend, 2>{ FrameGenBackend::Fsr3Fg, FrameGenBackend::DlssFg }
            : std::array<FrameGenBackend, 2>{ FrameGenBackend::DlssFg, FrameGenBackend::Fsr3Fg };

        for (FrameGenBackend candidate : fgOrder)
        {
            if (config_.requestedFrameGen != FrameGenBackend::Auto &&
                candidate != config_.requestedFrameGen)
            {
                continue;
            }
            auto fg = findFrameGenProvider(candidate);
            if (fg && fg->isAvailable() && fg->initialize(config_).ok())
            {
                activeFrameGenProvider_ = std::move(fg);
                activeFrameGen_ = candidate;
                break;
            }
        }
    }

    return fallbackUsed
        ? FeatureResult::fallback("Requested upscaler unavailable; using fallback backend")
        : FeatureResult::success();
}

void UpscalerAdapter::shutdown() noexcept
{
    if (activeFrameGenProvider_)
    {
        activeFrameGenProvider_->shutdown();
        activeFrameGenProvider_.reset();
    }
    if (activeProvider_)
    {
        activeProvider_->shutdown();
        activeProvider_.reset();
    }
    activeBackend_ = UpscalerBackend::SpatialCas;
    activeFrameGen_ = FrameGenBackend::Disabled;
    initialized_ = false;
    frameCounter_ = 0u;
}

FeatureResult UpscalerAdapter::evaluate(const UpscalerInputs & inputs) noexcept
{
    if (!initialized_)
    {
        return FeatureResult::fail(FeatureStatus::NotInitialized, "UpscalerAdapter not initialized");
    }

    frameCounter_ = inputs.frameIndex;

#if SWG_GL08_HAS_VULKAN
    if (inputs.motionVectorFormat != VK_FORMAT_R16G16_SFLOAT)
    {
        return FeatureResult::fail(FeatureStatus::InvalidArgument, "Motion vectors must use RG16F (VK_FORMAT_R16G16_SFLOAT)");
    }
#endif

    if (activeProvider_)
    {
        const FeatureResult res = activeProvider_->evaluate(inputs);
        if (res.ok()) return res;

        // Runtime failure degrades cleanly to built-in TAA/CAS path.
        activeProvider_->shutdown();
        activeProvider_.reset();
        activeBackend_ = UpscalerBackend::Taa;
        return FeatureResult::fallback("Active upscaler failed at runtime; degraded to built-in TAA");
    }

    return FeatureResult::fallback("Using built-in TAA/SpatialCAS fallback path");
}

FeatureResult UpscalerAdapter::dispatchFrameGeneration(const FrameGenInputs & inputs) noexcept
{
    if (!initialized_)
    {
        return FeatureResult::fail(FeatureStatus::NotInitialized, "UpscalerAdapter not initialized");
    }
    if (!activeFrameGenProvider_)
    {
        return FeatureResult::fallback("Frame generation inactive or provider unavailable");
    }
    return activeFrameGenProvider_->dispatch(inputs);
}

Vec2 UpscalerAdapter::currentJitter() const noexcept
{
    if (activeBackend_ == UpscalerBackend::SpatialCas)
    {
        return { 0.0f, 0.0f };
    }
    return computeHaltonJitter(frameCounter_, jitterPhaseCount_);
}

float UpscalerAdapter::currentMipLodBias() const noexcept
{
    return computeRecommendedMipLodBias(config_.renderWidth, config_.displayWidth);
}

#if SWG_GL08_HAS_VULKAN

FeatureResult UpscalerAdapter::createFallbackDescriptorLayout(VkDevice device) noexcept
{
    if (device == VK_NULL_HANDLE)
    {
        return FeatureResult::fail(FeatureStatus::InvalidArgument, "Null VkDevice");
    }
    destroyVulkan();
    device_ = device;

    const std::array<VkDescriptorSetLayoutBinding, 6> bindings = {{
        { 0u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // colorInput
        { 1u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // depthInput
        { 2u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // motionVectorsRg16f
        { 3u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // reactiveMask
        { 4u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // historyInput
        { 5u, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE,          1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }  // colorOutput
    }};

    VkDescriptorSetLayoutCreateInfo info{};
    info.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    info.bindingCount = static_cast<uint32_t>(bindings.size());
    info.pBindings = bindings.data();

    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (vk.vkCreateDescriptorSetLayout == nullptr)
    {
        return FeatureResult::fail(FeatureStatus::NotInitialized, "FeatureVkDispatch not loaded");
    }

    const VkResult vr = vk.vkCreateDescriptorSetLayout(device_, &info, nullptr, &fallbackSetLayout_);
    if (vr != VK_SUCCESS)
    {
        return FeatureResult::fail(FeatureStatus::VulkanError, "Failed creating fallback upscaler layout", static_cast<int32_t>(vr));
    }
    return FeatureResult::success();
}

void UpscalerAdapter::recordFallbackDispatch(
    VkCommandBuffer cmd,
    VkPipeline fallbackPipeline,
    VkPipelineLayout fallbackPipelineLayout,
    VkDescriptorSet fallbackSet,
    const UpscalerInputs & inputs,
    bool casOnly) const noexcept
{
    if (cmd == VK_NULL_HANDLE || fallbackPipeline == VK_NULL_HANDLE) return;

    FallbackUpscalePushConstants pc{};
    pc.renderSize = { static_cast<float>(inputs.renderWidth), static_cast<float>(inputs.renderHeight) };
    pc.displaySize = { static_cast<float>(inputs.displayWidth), static_cast<float>(inputs.displayHeight) };
    pc.jitterOffset = inputs.jitterOffsetPixels;
    pc.motionScale = inputs.motionVectorScale;
    pc.sharpness = std::clamp(inputs.sharpness, 0.0f, 1.0f);
    pc.preExposure = std::max(inputs.preExposure, 1e-4f);
    pc.flags =
        (inputs.resetHistory ? 1u : 0u) |
        (inputs.reverseZ ? 2u : 0u) |
        (inputs.reactiveMaskView != VK_NULL_HANDLE ? 4u : 0u) |
        (casOnly ? 8u : 0u);
    pc.frameIndex = static_cast<uint32_t>(inputs.frameIndex & 0xFFFFFFFFull);

    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (vk.vkCmdBindPipeline == nullptr || vk.vkCmdBindDescriptorSets == nullptr ||
        vk.vkCmdPushConstants == nullptr || vk.vkCmdDispatch == nullptr)
    {
        return;
    }

    vk.vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, fallbackPipeline);
    vk.vkCmdBindDescriptorSets(
        cmd,
        VK_PIPELINE_BIND_POINT_COMPUTE,
        fallbackPipelineLayout,
        0u,
        1u,
        &fallbackSet,
        0u,
        nullptr);
    vk.vkCmdPushConstants(
        cmd,
        fallbackPipelineLayout,
        VK_SHADER_STAGE_COMPUTE_BIT,
        0u,
        sizeof(FallbackUpscalePushConstants),
        &pc);

    vk.vkCmdDispatch(
        cmd,
        divRoundUp(inputs.displayWidth, 8u),
        divRoundUp(inputs.displayHeight, 8u),
        1u);

    if (inputs.colorOutput != VK_NULL_HANDLE)
    {
        cmdImageBarrier2(
            cmd,
            inputs.colorOutput,
            VK_IMAGE_ASPECT_COLOR_BIT,
            0u,
            1u,
            VK_IMAGE_LAYOUT_GENERAL,
            VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT,
            VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT | VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
            VK_ACCESS_2_SHADER_READ_BIT);
    }
}

void UpscalerAdapter::destroyVulkan() noexcept
{
    if (device_ == VK_NULL_HANDLE) return;
    if (fallbackSetLayout_ != VK_NULL_HANDLE)
    {
        const FeatureVkDispatch & vk = activeFeatureVkDispatch();
        if (vk.vkDestroyDescriptorSetLayout != nullptr)
        {
            vk.vkDestroyDescriptorSetLayout(device_, fallbackSetLayout_, nullptr);
        }
        fallbackSetLayout_ = VK_NULL_HANDLE;
    }
    device_ = VK_NULL_HANDLE;
}

#endif // SWG_GL08_HAS_VULKAN

} // namespace swg::nextgen::gl08::features

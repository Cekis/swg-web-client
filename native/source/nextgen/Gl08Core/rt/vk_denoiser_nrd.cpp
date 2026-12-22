// ======================================================================
//
// vk_denoiser_nrd.cpp
//
// Implementation of NrdDenoiserWrapper (ReBLUR/ReLAX/SIGMA adapter),
// SvgfDenoiser (Vulkan compute temporal + Edge-Avoiding A-Trous), and
// VkDenoiser unified facade.
//
// ======================================================================

#include "vk_denoiser_nrd.hpp"

#include <algorithm>
#include <string>

#if defined(SWG_GL08_WITH_NRD)
#  include <NRD.h>
#endif

namespace swg::nextgen::gl08::rt {

namespace {

[[nodiscard]] uint32_t divUp(uint32_t n, uint32_t d) noexcept {
    return (n + d - 1u) / d;
}

[[nodiscard]] bool isScalarDenoiseSignal(DenoiseSignal s) noexcept {
    return s == DenoiseSignal::Shadow || s == DenoiseSignal::AmbientOcclusion;
}

[[nodiscard]] const char* signalDebugName(DenoiseSignal s) noexcept {
    switch (s) {
        case DenoiseSignal::Shadow:             return "Shadow";
        case DenoiseSignal::SpecularReflection: return "Reflection";
        case DenoiseSignal::AmbientOcclusion:   return "RTAO";
        case DenoiseSignal::DiffuseGi:          return "DiffuseGI";
        default:                                return "Unknown";
    }
}

[[nodiscard]] VkDescriptorSetLayoutBinding makeBinding(uint32_t binding, VkDescriptorType type) {
    VkDescriptorSetLayoutBinding b{};
    b.binding = binding;
    b.descriptorType = type;
    b.descriptorCount = 1;
    b.stageFlags = VK_SHADER_STAGE_COMPUTE_BIT;
    return b;
}

[[nodiscard]] VkWriteDescriptorSet writeImg(
    VkDescriptorSet set,
    uint32_t binding,
    VkDescriptorType type,
    const VkDescriptorImageInfo* info)
{
    VkWriteDescriptorSet w{};
    w.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET;
    w.dstSet = set;
    w.dstBinding = binding;
    w.descriptorCount = 1;
    w.descriptorType = type;
    w.pImageInfo = info;
    return w;
}

[[nodiscard]] bool createComputePipeline(
    const VkRtDispatch& d,
    VkDescriptorSetLayout dsl,
    uint32_t pushSize,
    const SpirvLoaderFn& loadSpirv,
    std::string_view shaderName,
    VkPipelineLayout& outLayout,
    VkPipeline& outPipeline)
{
    if (!loadSpirv) {
        return false;
    }
    const std::vector<uint32_t> spv = loadSpirv(shaderName);
    if (spv.empty()) {
        d.logWarn("SvgfDenoiser: missing SPIR-V for shader " + std::string(shaderName));
        return false;
    }
    VkShaderModule mod = createShaderModuleFromSpirv(d, spv);
    if (mod == VK_NULL_HANDLE) {
        return false;
    }

    VkPushConstantRange pcr{};
    pcr.stageFlags = VK_SHADER_STAGE_COMPUTE_BIT;
    pcr.offset = 0;
    pcr.size = pushSize;

    VkPipelineLayoutCreateInfo plci{};
    plci.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO;
    plci.setLayoutCount = 1;
    plci.pSetLayouts = &dsl;
    plci.pushConstantRangeCount = 1;
    plci.pPushConstantRanges = &pcr;
    if (d.vkCreatePipelineLayout(d.device, &plci, nullptr, &outLayout) != VK_SUCCESS) {
        d.vkDestroyShaderModule(d.device, mod, nullptr);
        return false;
    }

    VkComputePipelineCreateInfo cpci{};
    cpci.sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO;
    cpci.stage.sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
    cpci.stage.stage = VK_SHADER_STAGE_COMPUTE_BIT;
    cpci.stage.module = mod;
    cpci.stage.pName = "main";
    cpci.layout = outLayout;

    const VkResult res = d.vkCreateComputePipelines(d.device, VK_NULL_HANDLE, 1, &cpci, nullptr, &outPipeline);
    d.vkDestroyShaderModule(d.device, mod, nullptr);
    return res == VK_SUCCESS;
}

} // namespace

// ----------------------------------------------------------------------
// NrdDenoiserWrapper
// ----------------------------------------------------------------------

NrdDenoiserWrapper::~NrdDenoiserWrapper() {
    destroy();
}

bool NrdDenoiserWrapper::isAvailable() const noexcept {
#if defined(SWG_GL08_WITH_NRD)
    return true;
#else
    return m_hooks.isComplete();
#endif
}

NrdMethod NrdDenoiserWrapper::methodForSignal(DenoiseSignal signal) const noexcept {
    switch (signal) {
        case DenoiseSignal::Shadow:             return m_cfg.shadowMethod;
        case DenoiseSignal::SpecularReflection: return m_cfg.reflectionMethod;
        case DenoiseSignal::AmbientOcclusion:   return m_cfg.aoMethod;
        case DenoiseSignal::DiffuseGi:          return m_cfg.diffuseGiMethod;
        default:                                return NrdMethod::Reblur;
    }
}

bool NrdDenoiserWrapper::init(
    const VkRtDispatch* dispatch,
    uint32_t width,
    uint32_t height,
    const NrdConfig& cfg)
{
    destroy();
    m_dispatch = dispatch;
    m_cfg = cfg;
    m_width = width;
    m_height = height;

    if (m_dispatch == nullptr || width == 0 || height == 0) {
        return false;
    }

    if (m_hooks.isComplete()) {
        m_initialized = m_hooks.create(m_hooks.userData, m_dispatch, width, height, &m_cfg);
        if (m_initialized) {
            m_dispatch->logInfo("NrdDenoiserWrapper: initialized via external NRD hooks (ReBLUR/ReLAX/SIGMA).");
        }
        return m_initialized;
    }

#if defined(SWG_GL08_WITH_NRD)
    // Compile-time SDK integration point: bind nrd::CreateInstance and
    // allocate NRD Vulkan transient/permanent pools when SWG_GL08_WITH_NRD
    // is enabled in CMake.
    m_dispatch->logWarn("NrdDenoiserWrapper: SWG_GL08_WITH_NRD defined without runtime NRI/Vulkan pool hooks; supply NrdExternalHooks.");
    m_initialized = false;
    return false;
#else
    m_dispatch->logInfo("NrdDenoiserWrapper: NVIDIA NRD SDK not linked and no hooks supplied; falling back to SVGF.");
    m_initialized = false;
    return false;
#endif
}

void NrdDenoiserWrapper::destroy() {
    if (m_initialized && m_hooks.destroy != nullptr) {
        m_hooks.destroy(m_hooks.userData);
    }
    m_initialized = false;
    m_dispatch = nullptr;
    m_width = 0;
    m_height = 0;
}

bool NrdDenoiserWrapper::resize(uint32_t width, uint32_t height) {
    if (!m_initialized || width == 0 || height == 0) {
        return false;
    }
    if (m_width == width && m_height == height) {
        return true;
    }
    m_width = width;
    m_height = height;
    if (m_hooks.resize != nullptr) {
        return m_hooks.resize(m_hooks.userData, width, height);
    }
    return false;
}

bool NrdDenoiserWrapper::denoise(
    VkCommandBuffer cmd,
    DenoiseSignal signal,
    const DenoiserFrameInputs& frame,
    const GpuImage& noisyInput,
    GpuImage& denoisedOutput)
{
    if (!m_initialized || !m_hooks.isComplete() || !noisyInput.valid() || !denoisedOutput.valid()) {
        return false;
    }

    NrdDispatchParams params{};
    params.signal = signal;
    params.method = methodForSignal(signal);
    params.frame = &frame;
    params.config = &m_cfg;
    params.noisyInputView = noisyInput.view;
    params.denoisedOutputView = denoisedOutput.view;
    params.noisyInputImage = noisyInput.image;
    params.denoisedOutputImage = denoisedOutput.image;
    return m_hooks.dispatch(m_hooks.userData, cmd, &params);
}

// ----------------------------------------------------------------------
// SvgfDenoiser
// ----------------------------------------------------------------------

SvgfDenoiser::~SvgfDenoiser() {
    destroy();
}

bool SvgfDenoiser::init(
    const VkRtDispatch* dispatch,
    const SpirvLoaderFn& loadSpirv,
    const SvgfConfig& cfg)
{
    destroy();
    if (dispatch == nullptr || !dispatch->isValid()) {
        return false;
    }
    m_dispatch = dispatch;
    m_cfg = cfg;

    // Temporal descriptor set layout (matches svgf_temporal.comp)
    const std::array<VkDescriptorSetLayoutBinding, 10> tempBindings = {{
        makeBinding(0, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(1, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(2, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(3, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(4, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(5, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(6, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(7, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(8, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE),
        makeBinding(9, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE),
    }};
    VkDescriptorSetLayoutCreateInfo tdsl{};
    tdsl.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    tdsl.bindingCount = static_cast<uint32_t>(tempBindings.size());
    tdsl.pBindings = tempBindings.data();
    if (m_dispatch->vkCreateDescriptorSetLayout(m_dispatch->device, &tdsl, nullptr, &m_temporalDsl) != VK_SUCCESS) {
        destroy();
        return false;
    }

    // A-Trous descriptor set layout (matches svgf_atrous.comp)
    const std::array<VkDescriptorSetLayoutBinding, 4> atrousBindings = {{
        makeBinding(0, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(1, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(2, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(3, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE),
    }};
    VkDescriptorSetLayoutCreateInfo adsl{};
    adsl.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    adsl.bindingCount = static_cast<uint32_t>(atrousBindings.size());
    adsl.pBindings = atrousBindings.data();
    if (m_dispatch->vkCreateDescriptorSetLayout(m_dispatch->device, &adsl, nullptr, &m_atrousDsl) != VK_SUCCESS) {
        destroy();
        return false;
    }

    const uint32_t numSignals = static_cast<uint32_t>(DenoiseSignal::Count);
    const std::array<VkDescriptorPoolSize, 2> poolSizes = {{
        {VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, numSignals * kFrames * (8u + kMaxAtrousIterations * 3u)},
        {VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, numSignals * kFrames * (2u + kMaxAtrousIterations * 1u)},
    }};
    VkDescriptorPoolCreateInfo dpci{};
    dpci.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO;
    dpci.maxSets = numSignals * kFrames * (1u + kMaxAtrousIterations);
    dpci.poolSizeCount = static_cast<uint32_t>(poolSizes.size());
    dpci.pPoolSizes = poolSizes.data();
    if (m_dispatch->vkCreateDescriptorPool(m_dispatch->device, &dpci, nullptr, &m_pool) != VK_SUCCESS) {
        destroy();
        return false;
    }

    std::array<VkDescriptorSetLayout, kFrames> tdsls{};
    tdsls.fill(m_temporalDsl);
    std::array<VkDescriptorSetLayout, kMaxAtrousIterations> adsls{};
    adsls.fill(m_atrousDsl);

    for (auto& sh : m_signals) {
        VkDescriptorSetAllocateInfo dsai{};
        dsai.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO;
        dsai.descriptorPool = m_pool;
        dsai.descriptorSetCount = kFrames;
        dsai.pSetLayouts = tdsls.data();
        if (m_dispatch->vkAllocateDescriptorSets(m_dispatch->device, &dsai, sh.temporalSets.data()) != VK_SUCCESS) {
            destroy();
            return false;
        }
        dsai.descriptorSetCount = kMaxAtrousIterations;
        dsai.pSetLayouts = adsls.data();
        for (uint32_t f = 0; f < kFrames; ++f) {
            if (m_dispatch->vkAllocateDescriptorSets(m_dispatch->device, &dsai, sh.atrousSets[f].data()) != VK_SUCCESS) {
                destroy();
                return false;
            }
        }
    }

    struct TemporalPush {
        uint32_t width, height, resetHistory, isScalarSignal;
        float alphaColor, alphaMoments, depthThreshold, normalThreshold;
    };
    struct AtrousPush {
        uint32_t width, height;
        int32_t stepSize;
        uint32_t isScalarSignal;
        float phiColor, phiNormal, phiDepth, pad0;
    };

    if (!createComputePipeline(*m_dispatch, m_temporalDsl, sizeof(TemporalPush), loadSpirv, "svgf_temporal.comp.spv", m_temporalLayout, m_temporalPipeline) ||
        !createComputePipeline(*m_dispatch, m_atrousDsl, sizeof(AtrousPush), loadSpirv, "svgf_atrous.comp.spv", m_atrousLayout, m_atrousPipeline)) {
        destroy();
        return false;
    }
    return true;
}

void SvgfDenoiser::destroy() {
    if (m_dispatch != nullptr && m_dispatch->isValid()) {
        for (auto& sh : m_signals) {
            freeSignalImages(sh);
        }
        if (m_temporalPipeline != VK_NULL_HANDLE) m_dispatch->vkDestroyPipeline(m_dispatch->device, m_temporalPipeline, nullptr);
        if (m_temporalLayout != VK_NULL_HANDLE) m_dispatch->vkDestroyPipelineLayout(m_dispatch->device, m_temporalLayout, nullptr);
        if (m_atrousPipeline != VK_NULL_HANDLE) m_dispatch->vkDestroyPipeline(m_dispatch->device, m_atrousPipeline, nullptr);
        if (m_atrousLayout != VK_NULL_HANDLE) m_dispatch->vkDestroyPipelineLayout(m_dispatch->device, m_atrousLayout, nullptr);
        if (m_pool != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorPool(m_dispatch->device, m_pool, nullptr);
        if (m_temporalDsl != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorSetLayout(m_dispatch->device, m_temporalDsl, nullptr);
        if (m_atrousDsl != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorSetLayout(m_dispatch->device, m_atrousDsl, nullptr);
    }
    for (auto& sh : m_signals) {
        sh.temporalSets.fill(VK_NULL_HANDLE);
        for (auto& frameSets : sh.atrousSets) {
            frameSets.fill(VK_NULL_HANDLE);
        }
    }
    m_temporalPipeline = VK_NULL_HANDLE;
    m_temporalLayout = VK_NULL_HANDLE;
    m_atrousPipeline = VK_NULL_HANDLE;
    m_atrousLayout = VK_NULL_HANDLE;
    m_pool = VK_NULL_HANDLE;
    m_temporalDsl = VK_NULL_HANDLE;
    m_atrousDsl = VK_NULL_HANDLE;
    m_width = 0;
    m_height = 0;
    m_dispatch = nullptr;
}

bool SvgfDenoiser::allocateSignalImages(SignalHistory& sh, uint32_t width, uint32_t height, const char* tag) {
    const VkImageUsageFlags usage = VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_SAMPLED_BIT;
    for (int i = 0; i < 2; ++i) {
        const std::string suffix = std::string(tag) + (i == 0 ? "_0" : "_1");
        if (createGpuImage2D(*m_dispatch, width, height, VK_FORMAT_R16G16B16A16_SFLOAT, usage, sh.signal[i], ("SVGF_Sig_" + suffix).c_str()) != VK_SUCCESS ||
            createGpuImage2D(*m_dispatch, width, height, VK_FORMAT_R16G16B16A16_SFLOAT, usage, sh.moments[i], ("SVGF_Mom_" + suffix).c_str()) != VK_SUCCESS ||
            createGpuImage2D(*m_dispatch, width, height, VK_FORMAT_R16G16B16A16_SFLOAT, usage, sh.atrous[i], ("SVGF_Atr_" + suffix).c_str()) != VK_SUCCESS) {
            return false;
        }
    }
    sh.historyIndex = 0;
    sh.hasHistory = false;
    return true;
}

void SvgfDenoiser::freeSignalImages(SignalHistory& sh) {
    for (int i = 0; i < 2; ++i) {
        destroyGpuImage(*m_dispatch, sh.signal[i]);
        destroyGpuImage(*m_dispatch, sh.moments[i]);
        destroyGpuImage(*m_dispatch, sh.atrous[i]);
    }
    sh.hasHistory = false;
}

bool SvgfDenoiser::resize(uint32_t width, uint32_t height) {
    if (m_dispatch == nullptr || width == 0 || height == 0) {
        return false;
    }
    m_width = width;
    m_height = height;
    for (size_t i = 0; i < m_signals.size(); ++i) {
        freeSignalImages(m_signals[i]);
        if (!allocateSignalImages(m_signals[i], width, height, signalDebugName(static_cast<DenoiseSignal>(i)))) {
            return false;
        }
    }
    return true;
}

const GpuImage& SvgfDenoiser::denoise(
    VkCommandBuffer cmd,
    DenoiseSignal signal,
    const DenoiserFrameInputs& frame,
    const GpuImage& noisyInput)
{
    const size_t idx = static_cast<size_t>(signal);
    if (!isReady() || m_dispatch == nullptr || idx >= m_signals.size() || !noisyInput.valid() ||
        frame.width == 0 || frame.height == 0 ||
        frame.depthView == VK_NULL_HANDLE || frame.normalRoughnessView == VK_NULL_HANDLE ||
        frame.motionVectorsView == VK_NULL_HANDLE || frame.linearClampSampler == VK_NULL_HANDLE) {
        return noisyInput;
    }

    if (m_width != frame.width || m_height != frame.height) {
        if (!resize(frame.width, frame.height)) {
            return noisyInput;
        }
    }

    SignalHistory& sh = m_signals[idx];
    const uint32_t frameSlot = frame.frameIndex % kFrames;
    VkDescriptorSet temporalSet = sh.temporalSets[frameSlot];
    const uint32_t prevIdx = sh.historyIndex;
    const uint32_t curIdx = prevIdx ^ 1u;
    const bool doReset = frame.resetHistory || !sh.hasHistory;

    const VkImageView prevDepth = (frame.prevDepthView != VK_NULL_HANDLE) ? frame.prevDepthView : frame.depthView;
    const VkImageView prevNR = (frame.prevNormalRoughnessView != VK_NULL_HANDLE) ? frame.prevNormalRoughnessView : frame.normalRoughnessView;

    // 1. Temporal reprojection pass
    transitionImageLayout(*m_dispatch, cmd, sh.signal[prevIdx], VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
    transitionImageLayout(*m_dispatch, cmd, sh.moments[prevIdx], VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
    transitionImageLayout(*m_dispatch, cmd, sh.signal[curIdx], VK_IMAGE_LAYOUT_GENERAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT);
    transitionImageLayout(*m_dispatch, cmd, sh.moments[curIdx], VK_IMAGE_LAYOUT_GENERAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT);

    VkDescriptorImageInfo curSigInfo{frame.linearClampSampler, noisyInput.view, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo prevSigInfo{frame.linearClampSampler, sh.signal[prevIdx].view, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo prevMomInfo{frame.linearClampSampler, sh.moments[prevIdx].view, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo mvInfo{frame.linearClampSampler, frame.motionVectorsView, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo depthInfo{frame.linearClampSampler, frame.depthView, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo prevDepthInfo{frame.linearClampSampler, prevDepth, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo nrInfo{frame.linearClampSampler, frame.normalRoughnessView, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo prevNrInfo{frame.linearClampSampler, prevNR, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo outSigInfo{VK_NULL_HANDLE, sh.signal[curIdx].view, VK_IMAGE_LAYOUT_GENERAL};
    VkDescriptorImageInfo outMomInfo{VK_NULL_HANDLE, sh.moments[curIdx].view, VK_IMAGE_LAYOUT_GENERAL};

    const std::array<VkWriteDescriptorSet, 10> tempWrites = {{
        writeImg(temporalSet, 0, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &curSigInfo),
        writeImg(temporalSet, 1, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &prevSigInfo),
        writeImg(temporalSet, 2, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &prevMomInfo),
        writeImg(temporalSet, 3, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &mvInfo),
        writeImg(temporalSet, 4, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &depthInfo),
        writeImg(temporalSet, 5, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &prevDepthInfo),
        writeImg(temporalSet, 6, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &nrInfo),
        writeImg(temporalSet, 7, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &prevNrInfo),
        writeImg(temporalSet, 8, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, &outSigInfo),
        writeImg(temporalSet, 9, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, &outMomInfo),
    }};
    m_dispatch->vkUpdateDescriptorSets(m_dispatch->device, static_cast<uint32_t>(tempWrites.size()), tempWrites.data(), 0, nullptr);

    struct TemporalPush {
        uint32_t width, height, resetHistory, isScalarSignal;
        float alphaColor, alphaMoments, depthThreshold, normalThreshold;
    };
    const uint32_t isScalar = isScalarDenoiseSignal(signal) ? 1u : 0u;
    const TemporalPush tpc{
        frame.width, frame.height, doReset ? 1u : 0u, isScalar,
        m_cfg.alphaColor, m_cfg.alphaMoments, m_cfg.depthThreshold, m_cfg.normalThreshold
    };

    const uint32_t gx = divUp(frame.width, 8u);
    const uint32_t gy = divUp(frame.height, 8u);

    m_dispatch->vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_temporalPipeline);
    m_dispatch->vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_temporalLayout, 0, 1, &temporalSet, 0, nullptr);
    m_dispatch->vkCmdPushConstants(cmd, m_temporalLayout, VK_SHADER_STAGE_COMPUTE_BIT, 0, sizeof(tpc), &tpc);
    m_dispatch->vkCmdDispatch(cmd, gx, gy, 1u);

    // Prepare temporal output for A-Trous pass 0 input.
    transitionImageLayout(*m_dispatch, cmd, sh.signal[curIdx], VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);

    // 2. Multi-iteration Edge-Avoiding A-Trous Wavelet filter
    const uint32_t iterations = std::clamp(m_cfg.atrousIterations, 1u, kMaxAtrousIterations);
    m_dispatch->vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_atrousPipeline);

    struct AtrousPush {
        uint32_t width, height;
        int32_t stepSize;
        uint32_t isScalarSignal;
        float phiColor, phiNormal, phiDepth, pad0;
    };

    GpuImage* lastOut = &sh.signal[curIdx];
    for (uint32_t iter = 0; iter < iterations; ++iter) {
        const uint32_t dstIdx = iter & 1u;
        GpuImage& srcImg = (iter == 0) ? sh.signal[curIdx] : sh.atrous[dstIdx ^ 1u];
        GpuImage& dstImg = sh.atrous[dstIdx];

        transitionImageLayout(*m_dispatch, cmd, dstImg, VK_IMAGE_LAYOUT_GENERAL,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT);

        VkDescriptorImageInfo inInfo{frame.linearClampSampler, srcImg.view, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
        VkDescriptorImageInfo outInfo{VK_NULL_HANDLE, dstImg.view, VK_IMAGE_LAYOUT_GENERAL};
        VkDescriptorSet set = sh.atrousSets[frameSlot][iter];

        const std::array<VkWriteDescriptorSet, 4> awrites = {{
            writeImg(set, 0, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &inInfo),
            writeImg(set, 1, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &depthInfo),
            writeImg(set, 2, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &nrInfo),
            writeImg(set, 3, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, &outInfo),
        }};
        m_dispatch->vkUpdateDescriptorSets(m_dispatch->device, static_cast<uint32_t>(awrites.size()), awrites.data(), 0, nullptr);

        const AtrousPush apc{
            frame.width, frame.height,
            static_cast<int32_t>(1u << iter),
            isScalar,
            m_cfg.phiColor, m_cfg.phiNormal, m_cfg.phiDepth, 0.0f
        };
        m_dispatch->vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_atrousLayout, 0, 1, &set, 0, nullptr);
        m_dispatch->vkCmdPushConstants(cmd, m_atrousLayout, VK_SHADER_STAGE_COMPUTE_BIT, 0, sizeof(apc), &apc);
        m_dispatch->vkCmdDispatch(cmd, gx, gy, 1u);

        transitionImageLayout(*m_dispatch, cmd, dstImg, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
        lastOut = &dstImg;
    }

    sh.historyIndex = curIdx;
    sh.hasHistory = true;
    return *lastOut;
}

// ----------------------------------------------------------------------
// VkDenoiser Unified Facade
// ----------------------------------------------------------------------

bool VkDenoiser::init(
    const VkRtDispatch* dispatch,
    const SpirvLoaderFn& loadSpirv,
    uint32_t width,
    uint32_t height,
    DenoiserBackendKind preferred,
    const NrdConfig& nrdCfg,
    const SvgfConfig& svgfCfg)
{
    destroy();
    m_dispatch = dispatch;
    if (dispatch == nullptr) {
        return false;
    }

    bool nrdOk = false;
    if (preferred == DenoiserBackendKind::Auto || preferred == DenoiserBackendKind::NvidiaNrd) {
        nrdOk = m_nrd.init(dispatch, width, height, nrdCfg);
        if (nrdOk) {
            for (size_t i = 0; i < m_nrdOutputs.size(); ++i) {
                const VkFormat fmt = (static_cast<DenoiseSignal>(i) == DenoiseSignal::AmbientOcclusion)
                    ? VK_FORMAT_R16G16_SFLOAT
                    : VK_FORMAT_R16G16B16A16_SFLOAT;
                if (createGpuImage2D(*dispatch, width, height, fmt,
                        VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_SAMPLED_BIT,
                        m_nrdOutputs[i], "NRD_Out") != VK_SUCCESS) {
                    nrdOk = false;
                    m_nrd.destroy();
                    break;
                }
            }
        }
    }

    if (nrdOk) {
        m_activeBackend = DenoiserBackendKind::NvidiaNrd;
        return true;
    }

    if (preferred == DenoiserBackendKind::NvidiaNrd) {
        dispatch->logWarn("VkDenoiser: NvidiaNrd explicitly requested but unavailable; falling back to SVGF.");
    }

    if (!m_svgf.init(dispatch, loadSpirv, svgfCfg) || !m_svgf.resize(width, height)) {
        return false;
    }
    m_activeBackend = DenoiserBackendKind::SvgfFallback;
    return true;
}

void VkDenoiser::destroy() {
    m_nrd.destroy();
    m_svgf.destroy();
    if (m_dispatch != nullptr && m_dispatch->isValid()) {
        for (auto& img : m_nrdOutputs) {
            destroyGpuImage(*m_dispatch, img);
        }
    }
    m_dispatch = nullptr;
    m_activeBackend = DenoiserBackendKind::SvgfFallback;
}

bool VkDenoiser::resize(uint32_t width, uint32_t height) {
    if (m_activeBackend == DenoiserBackendKind::NvidiaNrd) {
        bool ok = m_nrd.resize(width, height);
        for (size_t i = 0; i < m_nrdOutputs.size(); ++i) {
            const VkFormat fmt = (static_cast<DenoiseSignal>(i) == DenoiseSignal::AmbientOcclusion)
                ? VK_FORMAT_R16G16_SFLOAT
                : VK_FORMAT_R16G16B16A16_SFLOAT;
            ok &= (createGpuImage2D(*m_dispatch, width, height, fmt,
                VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_SAMPLED_BIT,
                m_nrdOutputs[i], "NRD_Out") == VK_SUCCESS);
        }
        return ok;
    }
    return m_svgf.resize(width, height);
}

const GpuImage* VkDenoiser::denoise(
    VkCommandBuffer cmd,
    DenoiseSignal signal,
    const DenoiserFrameInputs& frame,
    const GpuImage& noisyInput)
{
    if (frame.resetHistory) {
        ++m_historyResets;
    }
    if (m_activeBackend == DenoiserBackendKind::NvidiaNrd) {
        const size_t idx = static_cast<size_t>(signal);
        if (idx < m_nrdOutputs.size() && m_nrd.denoise(cmd, signal, frame, noisyInput, m_nrdOutputs[idx])) {
            return &m_nrdOutputs[idx];
        }
    }
    return &m_svgf.denoise(cmd, signal, frame, noisyInput);
}

std::string_view VkDenoiser::activeBackendName() const noexcept {
    return (m_activeBackend == DenoiserBackendKind::NvidiaNrd)
        ? "NVIDIA NRD (ReBLUR/ReLAX/SIGMA)"
        : "SVGF Fallback (Temporal + A-Trous)";
}

} // namespace swg::nextgen::gl08::rt

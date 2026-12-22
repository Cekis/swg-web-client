// ======================================================================
//
// vk_rt_passes.cpp
//
// Implementation of inline VK_KHR_ray_query compute passes:
//   RtShadowsPass, RtReflectionsPass, RtAoPass, DdgiPass, VkRtPassSuite
//
// ======================================================================

#include "vk_rt_passes.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>

namespace swg::nextgen::gl08::rt {

namespace {

[[nodiscard]] VkDescriptorSetLayoutBinding makeBinding(
    uint32_t binding,
    VkDescriptorType type,
    VkShaderStageFlags stageFlags = VK_SHADER_STAGE_COMPUTE_BIT)
{
    VkDescriptorSetLayoutBinding b{};
    b.binding = binding;
    b.descriptorType = type;
    b.descriptorCount = 1;
    b.stageFlags = stageFlags;
    return b;
}

[[nodiscard]] bool createComputePipelineHelper(
    const VkRtDispatch& d,
    VkDescriptorSetLayout dsl,
    uint32_t pushConstantSize,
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
        d.logWarn("VkRtPasses: missing SPIR-V for shader " + std::string(shaderName));
        return false;
    }
    VkShaderModule mod = createShaderModuleFromSpirv(d, spv);
    if (mod == VK_NULL_HANDLE) {
        return false;
    }

    VkPushConstantRange pcr{};
    pcr.stageFlags = VK_SHADER_STAGE_COMPUTE_BIT;
    pcr.offset = 0;
    pcr.size = pushConstantSize;

    VkPipelineLayoutCreateInfo plci{};
    plci.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO;
    plci.setLayoutCount = 1;
    plci.pSetLayouts = &dsl;
    if (pushConstantSize > 0) {
        plci.pushConstantRangeCount = 1;
        plci.pPushConstantRanges = &pcr;
    }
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

[[nodiscard]] VkWriteDescriptorSet writeTlas(
    VkDescriptorSet set,
    uint32_t binding,
    const VkWriteDescriptorSetAccelerationStructureKHR* asInfo)
{
    VkWriteDescriptorSet w{};
    w.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET;
    w.pNext = asInfo;
    w.dstSet = set;
    w.dstBinding = binding;
    w.descriptorCount = 1;
    w.descriptorType = VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR;
    return w;
}

[[nodiscard]] VkWriteDescriptorSet writeBuffer(
    VkDescriptorSet set,
    uint32_t binding,
    VkDescriptorType type,
    const VkDescriptorBufferInfo* info)
{
    VkWriteDescriptorSet w{};
    w.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET;
    w.dstSet = set;
    w.dstBinding = binding;
    w.descriptorCount = 1;
    w.descriptorType = type;
    w.pBufferInfo = info;
    return w;
}

[[nodiscard]] VkWriteDescriptorSet writeImage(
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

[[nodiscard]] uint32_t divUp(uint32_t n, uint32_t d) noexcept {
    return (n + d - 1u) / d;
}

} // namespace

// ----------------------------------------------------------------------
// RtShadowsPass
// ----------------------------------------------------------------------

RtShadowsPass::~RtShadowsPass() { destroy(); }

bool RtShadowsPass::init(const VkRtDispatch* dispatch, const SpirvLoaderFn& loadSpirv, const RtShadowsConfig& cfg) {
    destroy();
    if (dispatch == nullptr || !dispatch->caps.isHardwareRtReady()) {
        return false;
    }
    m_dispatch = dispatch;
    m_cfg = cfg;

    const std::array<VkDescriptorSetLayoutBinding, 7> bindings = {{
        makeBinding(0, VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR),
        makeBinding(1, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER),
        makeBinding(2, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER),
        makeBinding(3, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER),
        makeBinding(4, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(5, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(6, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE),
    }};
    VkDescriptorSetLayoutCreateInfo dslci{};
    dslci.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    dslci.bindingCount = static_cast<uint32_t>(bindings.size());
    dslci.pBindings = bindings.data();
    if (m_dispatch->vkCreateDescriptorSetLayout(m_dispatch->device, &dslci, nullptr, &m_dsl) != VK_SUCCESS) {
        destroy();
        return false;
    }

    const std::array<VkDescriptorPoolSize, 5> poolSizes = {{
        {VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR, kFrames},
        {VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, kFrames},
        {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 2u * kFrames},
        {VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 2u * kFrames},
        {VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, kFrames},
    }};
    VkDescriptorPoolCreateInfo dpci{};
    dpci.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO;
    dpci.maxSets = kFrames;
    dpci.poolSizeCount = static_cast<uint32_t>(poolSizes.size());
    dpci.pPoolSizes = poolSizes.data();
    if (m_dispatch->vkCreateDescriptorPool(m_dispatch->device, &dpci, nullptr, &m_pool) != VK_SUCCESS) {
        destroy();
        return false;
    }

    std::array<VkDescriptorSetLayout, kFrames> dsls{};
    dsls.fill(m_dsl);
    VkDescriptorSetAllocateInfo dsai{};
    dsai.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO;
    dsai.descriptorPool = m_pool;
    dsai.descriptorSetCount = kFrames;
    dsai.pSetLayouts = dsls.data();
    if (m_dispatch->vkAllocateDescriptorSets(m_dispatch->device, &dsai, m_sets.data()) != VK_SUCCESS) {
        destroy();
        return false;
    }

    struct ShadowPush { uint32_t maxLocalLightsPerPixel; float normalBias; float minT; uint32_t enableSoftSun; };
    if (!createComputePipelineHelper(*m_dispatch, m_dsl, sizeof(ShadowPush), loadSpirv, "rt_shadows.comp.spv", m_layout, m_pipeline)) {
        destroy();
        return false;
    }

    const VkDeviceSize lightBytes = std::max<uint32_t>(1u, m_cfg.maxLocalLights) * sizeof(LocalLightGpu);
    for (uint32_t i = 0; i < kFrames; ++i) {
        if (createGpuBuffer(*m_dispatch, sizeof(RtCameraUniforms), VK_BUFFER_USAGE_UNIFORM_BUFFER_BIT,
                VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT, false, m_camUbos[i], "RtShadows_Cam") != VK_SUCCESS ||
            createGpuBuffer(*m_dispatch, lightBytes, VK_BUFFER_USAGE_STORAGE_BUFFER_BIT,
                VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT, false, m_lightSsbos[i], "RtShadows_Lights") != VK_SUCCESS)
        {
            destroy();
            return false;
        }
    }
    return true;
}

void RtShadowsPass::destroy() {
    if (m_dispatch != nullptr && m_dispatch->isValid()) {
        if (m_pipeline != VK_NULL_HANDLE) m_dispatch->vkDestroyPipeline(m_dispatch->device, m_pipeline, nullptr);
        if (m_layout != VK_NULL_HANDLE) m_dispatch->vkDestroyPipelineLayout(m_dispatch->device, m_layout, nullptr);
        if (m_pool != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorPool(m_dispatch->device, m_pool, nullptr);
        if (m_dsl != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorSetLayout(m_dispatch->device, m_dsl, nullptr);
        for (uint32_t i = 0; i < kFrames; ++i) {
            destroyGpuBuffer(*m_dispatch, m_camUbos[i]);
            destroyGpuBuffer(*m_dispatch, m_lightSsbos[i]);
        }
        destroyGpuImage(*m_dispatch, m_output);
    }
    m_pipeline = VK_NULL_HANDLE;
    m_layout = VK_NULL_HANDLE;
    m_pool = VK_NULL_HANDLE;
    m_dsl = VK_NULL_HANDLE;
    m_sets.fill(VK_NULL_HANDLE);
    m_dispatch = nullptr;
}

bool RtShadowsPass::resize(uint32_t width, uint32_t height) {
    if (m_dispatch == nullptr || width == 0 || height == 0) {
        return false;
    }
    return createGpuImage2D(
        *m_dispatch, width, height, VK_FORMAT_R16G16B16A16_SFLOAT,
        VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_SAMPLED_BIT,
        m_output, "RtShadows_Out") == VK_SUCCESS;
}

void RtShadowsPass::record(VkCommandBuffer cmd, const RtPassFrameInputs& in) {
    if (!m_cfg.enabled || !isReady() || !m_output.valid() ||
        in.width == 0 || in.height == 0 ||
        in.tlas == VK_NULL_HANDLE || in.depthView == VK_NULL_HANDLE ||
        in.normalRoughnessView == VK_NULL_HANDLE || in.linearClampSampler == VK_NULL_HANDLE ||
        in.instanceMetadataBuffer == VK_NULL_HANDLE || in.instanceMetadataSize == 0) {
        return;
    }

    const uint32_t slot = in.frameIndex % kFrames;
    GpuBuffer& camUbo = m_camUbos[slot];
    GpuBuffer& lightSsbo = m_lightSsbos[slot];
    VkDescriptorSet set = m_sets[slot];
    if (camUbo.mapped == nullptr || camUbo.buffer == VK_NULL_HANDLE ||
        lightSsbo.mapped == nullptr || lightSsbo.buffer == VK_NULL_HANDLE ||
        set == VK_NULL_HANDLE) {
        return;
    }

    RtCameraUniforms cam = in.camera;
    cam.frameInfo[0] = in.width;
    cam.frameInfo[1] = in.height;
    cam.frameInfo[2] = in.frameIndex;
    const uint32_t lightCount = static_cast<uint32_t>(std::min<size_t>(in.localLights.size(), m_cfg.maxLocalLights));
    cam.frameInfo[3] = lightCount;
    std::memcpy(camUbo.mapped, &cam, sizeof(cam));
    if (lightCount > 0) {
        std::memcpy(lightSsbo.mapped, in.localLights.data(), lightCount * sizeof(LocalLightGpu));
    }

    transitionImageLayout(*m_dispatch, cmd, m_output, VK_IMAGE_LAYOUT_GENERAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT);

    VkWriteDescriptorSetAccelerationStructureKHR asInfo{};
    asInfo.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET_ACCELERATION_STRUCTURE_KHR;
    asInfo.accelerationStructureCount = 1;
    asInfo.pAccelerationStructures = &in.tlas;

    VkDescriptorBufferInfo camInfo{camUbo.buffer, 0, sizeof(RtCameraUniforms)};
    VkDescriptorBufferInfo metaInfo{in.instanceMetadataBuffer, 0, in.instanceMetadataSize};
    VkDescriptorBufferInfo lightInfo{lightSsbo.buffer, 0, lightSsbo.size};
    VkDescriptorImageInfo depthInfo{in.linearClampSampler, in.depthView, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo normInfo{in.linearClampSampler, in.normalRoughnessView, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo outInfo{VK_NULL_HANDLE, m_output.view, VK_IMAGE_LAYOUT_GENERAL};

    const std::array<VkWriteDescriptorSet, 7> writes = {{
        writeTlas(set, 0, &asInfo),
        writeBuffer(set, 1, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, &camInfo),
        writeBuffer(set, 2, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, &metaInfo),
        writeBuffer(set, 3, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, &lightInfo),
        writeImage(set, 4, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &depthInfo),
        writeImage(set, 5, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &normInfo),
        writeImage(set, 6, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, &outInfo),
    }};
    m_dispatch->vkUpdateDescriptorSets(m_dispatch->device, static_cast<uint32_t>(writes.size()), writes.data(), 0, nullptr);

    struct ShadowPush { uint32_t maxLocalLightsPerPixel; float normalBias; float minT; uint32_t enableSoftSun; };
    const ShadowPush pc{m_cfg.maxLocalLightsPerPixel, m_cfg.normalBias, m_cfg.minT, m_cfg.enableSoftSun ? 1u : 0u};

    m_dispatch->vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_pipeline);
    m_dispatch->vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_layout, 0, 1, &set, 0, nullptr);
    m_dispatch->vkCmdPushConstants(cmd, m_layout, VK_SHADER_STAGE_COMPUTE_BIT, 0, sizeof(pc), &pc);
    m_dispatch->vkCmdDispatch(cmd, divUp(in.width, 8u), divUp(in.height, 8u), 1u);

    transitionImageLayout(*m_dispatch, cmd, m_output, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
}

// ----------------------------------------------------------------------
// RtReflectionsPass
// ----------------------------------------------------------------------

RtReflectionsPass::~RtReflectionsPass() { destroy(); }

bool RtReflectionsPass::init(const VkRtDispatch* dispatch, const SpirvLoaderFn& loadSpirv, const RtReflectionsConfig& cfg) {
    destroy();
    if (dispatch == nullptr || !dispatch->caps.isHardwareRtReady()) {
        return false;
    }
    m_dispatch = dispatch;
    m_cfg = cfg;

    const std::array<VkDescriptorSetLayoutBinding, 7> bindings = {{
        makeBinding(0, VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR),
        makeBinding(1, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER),
        makeBinding(2, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER),
        makeBinding(3, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(4, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(5, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(6, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE),
    }};
    VkDescriptorSetLayoutCreateInfo dslci{};
    dslci.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    dslci.bindingCount = static_cast<uint32_t>(bindings.size());
    dslci.pBindings = bindings.data();
    if (m_dispatch->vkCreateDescriptorSetLayout(m_dispatch->device, &dslci, nullptr, &m_dsl) != VK_SUCCESS) {
        destroy();
        return false;
    }

    const std::array<VkDescriptorPoolSize, 5> poolSizes = {{
        {VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR, kFrames},
        {VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, kFrames},
        {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, kFrames},
        {VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 3u * kFrames},
        {VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, kFrames},
    }};
    VkDescriptorPoolCreateInfo dpci{};
    dpci.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO;
    dpci.maxSets = kFrames;
    dpci.poolSizeCount = static_cast<uint32_t>(poolSizes.size());
    dpci.pPoolSizes = poolSizes.data();
    if (m_dispatch->vkCreateDescriptorPool(m_dispatch->device, &dpci, nullptr, &m_pool) != VK_SUCCESS) {
        destroy();
        return false;
    }

    std::array<VkDescriptorSetLayout, kFrames> dsls{};
    dsls.fill(m_dsl);
    VkDescriptorSetAllocateInfo dsai{};
    dsai.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO;
    dsai.descriptorPool = m_pool;
    dsai.descriptorSetCount = kFrames;
    dsai.pSetLayouts = dsls.data();
    if (m_dispatch->vkAllocateDescriptorSets(m_dispatch->device, &dsai, m_sets.data()) != VK_SUCCESS) {
        destroy();
        return false;
    }

    struct ReflPush { float maxRayDist; float normalBias; float ssrThickness; uint32_t ssrMaxSteps; uint32_t enableSsrFallback; uint32_t pad0; };
    if (!createComputePipelineHelper(*m_dispatch, m_dsl, sizeof(ReflPush), loadSpirv, "rt_reflections.comp.spv", m_layout, m_pipeline)) {
        destroy();
        return false;
    }
    for (uint32_t i = 0; i < kFrames; ++i) {
        if (createGpuBuffer(*m_dispatch, sizeof(RtCameraUniforms), VK_BUFFER_USAGE_UNIFORM_BUFFER_BIT,
                VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT, false, m_camUbos[i], "RtRefl_Cam") != VK_SUCCESS) {
            destroy();
            return false;
        }
    }
    return true;
}

void RtReflectionsPass::destroy() {
    if (m_dispatch != nullptr && m_dispatch->isValid()) {
        if (m_pipeline != VK_NULL_HANDLE) m_dispatch->vkDestroyPipeline(m_dispatch->device, m_pipeline, nullptr);
        if (m_layout != VK_NULL_HANDLE) m_dispatch->vkDestroyPipelineLayout(m_dispatch->device, m_layout, nullptr);
        if (m_pool != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorPool(m_dispatch->device, m_pool, nullptr);
        if (m_dsl != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorSetLayout(m_dispatch->device, m_dsl, nullptr);
        for (uint32_t i = 0; i < kFrames; ++i) {
            destroyGpuBuffer(*m_dispatch, m_camUbos[i]);
        }
        destroyGpuImage(*m_dispatch, m_output);
    }
    m_pipeline = VK_NULL_HANDLE;
    m_layout = VK_NULL_HANDLE;
    m_pool = VK_NULL_HANDLE;
    m_dsl = VK_NULL_HANDLE;
    m_sets.fill(VK_NULL_HANDLE);
    m_dispatch = nullptr;
}

bool RtReflectionsPass::resize(uint32_t width, uint32_t height) {
    if (m_dispatch == nullptr || width == 0 || height == 0) {
        return false;
    }
    return createGpuImage2D(
        *m_dispatch, width, height, VK_FORMAT_R16G16B16A16_SFLOAT,
        VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_SAMPLED_BIT,
        m_output, "RtReflections_Out") == VK_SUCCESS;
}

void RtReflectionsPass::record(VkCommandBuffer cmd, const RtPassFrameInputs& in) {
    if (!m_cfg.enabled || !isReady() || !m_output.valid() ||
        in.width == 0 || in.height == 0 ||
        in.tlas == VK_NULL_HANDLE || in.depthView == VK_NULL_HANDLE ||
        in.normalRoughnessView == VK_NULL_HANDLE || in.sceneColorView == VK_NULL_HANDLE ||
        in.linearClampSampler == VK_NULL_HANDLE ||
        in.instanceMetadataBuffer == VK_NULL_HANDLE || in.instanceMetadataSize == 0) {
        return;
    }

    const uint32_t slot = in.frameIndex % kFrames;
    GpuBuffer& camUbo = m_camUbos[slot];
    VkDescriptorSet set = m_sets[slot];
    if (camUbo.mapped == nullptr || camUbo.buffer == VK_NULL_HANDLE || set == VK_NULL_HANDLE) {
        return;
    }

    RtCameraUniforms cam = in.camera;
    cam.frameInfo[0] = in.width;
    cam.frameInfo[1] = in.height;
    cam.frameInfo[2] = in.frameIndex;
    std::memcpy(camUbo.mapped, &cam, sizeof(cam));

    transitionImageLayout(*m_dispatch, cmd, m_output, VK_IMAGE_LAYOUT_GENERAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT);

    VkWriteDescriptorSetAccelerationStructureKHR asInfo{};
    asInfo.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET_ACCELERATION_STRUCTURE_KHR;
    asInfo.accelerationStructureCount = 1;
    asInfo.pAccelerationStructures = &in.tlas;

    VkDescriptorBufferInfo camInfo{camUbo.buffer, 0, sizeof(RtCameraUniforms)};
    VkDescriptorBufferInfo metaInfo{in.instanceMetadataBuffer, 0, in.instanceMetadataSize};
    VkDescriptorImageInfo depthInfo{in.linearClampSampler, in.depthView, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo normInfo{in.linearClampSampler, in.normalRoughnessView, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo colorInfo{in.linearClampSampler, in.sceneColorView, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo outInfo{VK_NULL_HANDLE, m_output.view, VK_IMAGE_LAYOUT_GENERAL};

    const std::array<VkWriteDescriptorSet, 7> writes = {{
        writeTlas(set, 0, &asInfo),
        writeBuffer(set, 1, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, &camInfo),
        writeBuffer(set, 2, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, &metaInfo),
        writeImage(set, 3, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &depthInfo),
        writeImage(set, 4, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &normInfo),
        writeImage(set, 5, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &colorInfo),
        writeImage(set, 6, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, &outInfo),
    }};
    m_dispatch->vkUpdateDescriptorSets(m_dispatch->device, static_cast<uint32_t>(writes.size()), writes.data(), 0, nullptr);

    struct ReflPush { float maxRayDist; float normalBias; float ssrThickness; uint32_t ssrMaxSteps; uint32_t enableSsrFallback; uint32_t pad0; };
    const ReflPush pc{m_cfg.maxRayDist, m_cfg.normalBias, m_cfg.ssrThickness, m_cfg.ssrMaxSteps, m_cfg.enableSsrFallback ? 1u : 0u, 0u};

    m_dispatch->vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_pipeline);
    m_dispatch->vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_layout, 0, 1, &set, 0, nullptr);
    m_dispatch->vkCmdPushConstants(cmd, m_layout, VK_SHADER_STAGE_COMPUTE_BIT, 0, sizeof(pc), &pc);
    m_dispatch->vkCmdDispatch(cmd, divUp(in.width, 8u), divUp(in.height, 8u), 1u);

    transitionImageLayout(*m_dispatch, cmd, m_output, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
}

// ----------------------------------------------------------------------
// RtAoPass
// ----------------------------------------------------------------------

RtAoPass::~RtAoPass() { destroy(); }

bool RtAoPass::init(const VkRtDispatch* dispatch, const SpirvLoaderFn& loadSpirv, const RtAoConfig& cfg) {
    destroy();
    if (dispatch == nullptr || !dispatch->caps.isHardwareRtReady()) {
        return false;
    }
    m_dispatch = dispatch;
    m_cfg = cfg;

    const std::array<VkDescriptorSetLayoutBinding, 6> bindings = {{
        makeBinding(0, VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR),
        makeBinding(1, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER),
        makeBinding(2, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER),
        makeBinding(3, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(4, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(5, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE),
    }};
    VkDescriptorSetLayoutCreateInfo dslci{};
    dslci.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    dslci.bindingCount = static_cast<uint32_t>(bindings.size());
    dslci.pBindings = bindings.data();
    if (m_dispatch->vkCreateDescriptorSetLayout(m_dispatch->device, &dslci, nullptr, &m_dsl) != VK_SUCCESS) {
        destroy();
        return false;
    }

    const std::array<VkDescriptorPoolSize, 5> poolSizes = {{
        {VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR, kFrames},
        {VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, kFrames},
        {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, kFrames},
        {VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 2u * kFrames},
        {VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, kFrames},
    }};
    VkDescriptorPoolCreateInfo dpci{};
    dpci.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO;
    dpci.maxSets = kFrames;
    dpci.poolSizeCount = static_cast<uint32_t>(poolSizes.size());
    dpci.pPoolSizes = poolSizes.data();
    if (m_dispatch->vkCreateDescriptorPool(m_dispatch->device, &dpci, nullptr, &m_pool) != VK_SUCCESS) {
        destroy();
        return false;
    }

    std::array<VkDescriptorSetLayout, kFrames> dsls{};
    dsls.fill(m_dsl);
    VkDescriptorSetAllocateInfo dsai{};
    dsai.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO;
    dsai.descriptorPool = m_pool;
    dsai.descriptorSetCount = kFrames;
    dsai.pSetLayouts = dsls.data();
    if (m_dispatch->vkAllocateDescriptorSets(m_dispatch->device, &dsai, m_sets.data()) != VK_SUCCESS) {
        destroy();
        return false;
    }

    struct RtaoPush { uint32_t samplesPerPixel; float radius; float normalBias; float power; };
    if (!createComputePipelineHelper(*m_dispatch, m_dsl, sizeof(RtaoPush), loadSpirv, "rt_rtao.comp.spv", m_layout, m_pipeline)) {
        destroy();
        return false;
    }
    for (uint32_t i = 0; i < kFrames; ++i) {
        if (createGpuBuffer(*m_dispatch, sizeof(RtCameraUniforms), VK_BUFFER_USAGE_UNIFORM_BUFFER_BIT,
                VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT, false, m_camUbos[i], "Rtao_Cam") != VK_SUCCESS) {
            destroy();
            return false;
        }
    }
    return true;
}

void RtAoPass::destroy() {
    if (m_dispatch != nullptr && m_dispatch->isValid()) {
        if (m_pipeline != VK_NULL_HANDLE) m_dispatch->vkDestroyPipeline(m_dispatch->device, m_pipeline, nullptr);
        if (m_layout != VK_NULL_HANDLE) m_dispatch->vkDestroyPipelineLayout(m_dispatch->device, m_layout, nullptr);
        if (m_pool != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorPool(m_dispatch->device, m_pool, nullptr);
        if (m_dsl != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorSetLayout(m_dispatch->device, m_dsl, nullptr);
        for (uint32_t i = 0; i < kFrames; ++i) {
            destroyGpuBuffer(*m_dispatch, m_camUbos[i]);
        }
        destroyGpuImage(*m_dispatch, m_output);
    }
    m_pipeline = VK_NULL_HANDLE;
    m_layout = VK_NULL_HANDLE;
    m_pool = VK_NULL_HANDLE;
    m_dsl = VK_NULL_HANDLE;
    m_sets.fill(VK_NULL_HANDLE);
    m_dispatch = nullptr;
}

bool RtAoPass::resize(uint32_t width, uint32_t height) {
    if (m_dispatch == nullptr || width == 0 || height == 0) {
        return false;
    }
    return createGpuImage2D(
        *m_dispatch, width, height, VK_FORMAT_R16G16_SFLOAT,
        VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_SAMPLED_BIT,
        m_output, "Rtao_Out") == VK_SUCCESS;
}

void RtAoPass::record(VkCommandBuffer cmd, const RtPassFrameInputs& in) {
    if (!m_cfg.enabled || !isReady() || !m_output.valid() ||
        in.width == 0 || in.height == 0 ||
        in.tlas == VK_NULL_HANDLE || in.depthView == VK_NULL_HANDLE ||
        in.normalRoughnessView == VK_NULL_HANDLE || in.linearClampSampler == VK_NULL_HANDLE ||
        in.instanceMetadataBuffer == VK_NULL_HANDLE || in.instanceMetadataSize == 0) {
        return;
    }

    const uint32_t slot = in.frameIndex % kFrames;
    GpuBuffer& camUbo = m_camUbos[slot];
    VkDescriptorSet set = m_sets[slot];
    if (camUbo.mapped == nullptr || camUbo.buffer == VK_NULL_HANDLE || set == VK_NULL_HANDLE) {
        return;
    }

    RtCameraUniforms cam = in.camera;
    cam.frameInfo[0] = in.width;
    cam.frameInfo[1] = in.height;
    cam.frameInfo[2] = in.frameIndex;
    std::memcpy(camUbo.mapped, &cam, sizeof(cam));

    transitionImageLayout(*m_dispatch, cmd, m_output, VK_IMAGE_LAYOUT_GENERAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT);

    VkWriteDescriptorSetAccelerationStructureKHR asInfo{};
    asInfo.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET_ACCELERATION_STRUCTURE_KHR;
    asInfo.accelerationStructureCount = 1;
    asInfo.pAccelerationStructures = &in.tlas;

    VkDescriptorBufferInfo camInfo{camUbo.buffer, 0, sizeof(RtCameraUniforms)};
    VkDescriptorBufferInfo metaInfo{in.instanceMetadataBuffer, 0, in.instanceMetadataSize};
    VkDescriptorImageInfo depthInfo{in.linearClampSampler, in.depthView, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo normInfo{in.linearClampSampler, in.normalRoughnessView, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo outInfo{VK_NULL_HANDLE, m_output.view, VK_IMAGE_LAYOUT_GENERAL};

    const std::array<VkWriteDescriptorSet, 6> writes = {{
        writeTlas(set, 0, &asInfo),
        writeBuffer(set, 1, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, &camInfo),
        writeBuffer(set, 2, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, &metaInfo),
        writeImage(set, 3, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &depthInfo),
        writeImage(set, 4, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &normInfo),
        writeImage(set, 5, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, &outInfo),
    }};
    m_dispatch->vkUpdateDescriptorSets(m_dispatch->device, static_cast<uint32_t>(writes.size()), writes.data(), 0, nullptr);

    struct RtaoPush { uint32_t samplesPerPixel; float radius; float normalBias; float power; };
    const RtaoPush pc{m_cfg.samplesPerPixel, m_cfg.radius, m_cfg.normalBias, m_cfg.power};

    m_dispatch->vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_pipeline);
    m_dispatch->vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_layout, 0, 1, &set, 0, nullptr);
    m_dispatch->vkCmdPushConstants(cmd, m_layout, VK_SHADER_STAGE_COMPUTE_BIT, 0, sizeof(pc), &pc);
    m_dispatch->vkCmdDispatch(cmd, divUp(in.width, 8u), divUp(in.height, 8u), 1u);

    transitionImageLayout(*m_dispatch, cmd, m_output, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
}

// ----------------------------------------------------------------------
// DdgiPass (Dynamic Diffuse Global Illumination)
// ----------------------------------------------------------------------

DdgiPass::~DdgiPass() { destroy(); }

Mat4 DdgiPass::buildRandomRotation(uint32_t frameIndex) noexcept {
    // Low-discrepancy golden-ratio Euler rotation per frame (avoids temporal strobing).
    const float a = static_cast<float>(frameIndex) * 2.39996323f;
    const float b = static_cast<float>(frameIndex) * 1.19998161f;
    const float ca = std::cos(a), sa = std::sin(a);
    const float cb = std::cos(b), sb = std::sin(b);

    Mat4 r = Mat4::identity();
    r.m[0] = ca;        r.m[4] = sa * sb; r.m[8]  = sa * cb;
    r.m[1] = 0.0f;      r.m[5] = cb;      r.m[9]  = -sb;
    r.m[2] = -sa;       r.m[6] = ca * sb; r.m[10] = ca * cb;
    return r;
}

bool DdgiPass::init(const VkRtDispatch* dispatch, const SpirvLoaderFn& loadSpirv, const DdgiConfig& cfg) {
    destroy();
    if (dispatch == nullptr || !dispatch->caps.isHardwareRtReady()) {
        return false;
    }
    m_dispatch = dispatch;
    m_cfg = cfg;

    constexpr uint32_t kIrrTile = 10u; // 8x8 + 1px octahedral wrap border
    constexpr uint32_t kVisTile = 18u; // 16x16 + 1px octahedral wrap border
    const uint32_t totalProbes = static_cast<uint32_t>(m_cfg.probeCountX * m_cfg.probeCountY * m_cfg.probeCountZ);
    const uint32_t probesPerRow = std::max<uint32_t>(1u, m_cfg.probesPerRow);
    const uint32_t rows = divUp(totalProbes, probesPerRow);

    if (createGpuImage2D(*m_dispatch, m_cfg.raysPerProbe, totalProbes, VK_FORMAT_R16G16B16A16_SFLOAT,
            VK_IMAGE_USAGE_STORAGE_BIT, m_rayData, "DDGI_RayData") != VK_SUCCESS ||
        createGpuImage2D(*m_dispatch, probesPerRow * kIrrTile, rows * kIrrTile, VK_FORMAT_R16G16B16A16_SFLOAT,
            VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_SAMPLED_BIT, m_irradianceAtlas, "DDGI_IrradianceAtlas") != VK_SUCCESS ||
        createGpuImage2D(*m_dispatch, probesPerRow * kVisTile, rows * kVisTile, VK_FORMAT_R16G16_SFLOAT,
            VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_SAMPLED_BIT, m_visibilityAtlas, "DDGI_VisibilityAtlas") != VK_SUCCESS)
    {
        destroy();
        return false;
    }

    for (uint32_t i = 0; i < kFrames; ++i) {
        if (createGpuBuffer(*m_dispatch, sizeof(DdgiGridUniforms), VK_BUFFER_USAGE_UNIFORM_BUFFER_BIT,
                VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT, false, m_gridUbos[i], "DDGI_GridUbo") != VK_SUCCESS)
        {
            destroy();
            return false;
        }
    }

    VkSamplerCreateInfo sci{};
    sci.sType = VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO;
    sci.magFilter = VK_FILTER_LINEAR;
    sci.minFilter = VK_FILTER_LINEAR;
    sci.addressModeU = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
    sci.addressModeV = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
    sci.addressModeW = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE;
    if (m_dispatch->vkCreateSampler(m_dispatch->device, &sci, nullptr, &m_linearSampler) != VK_SUCCESS) {
        destroy();
        return false;
    }

    // Trace descriptor set layout
    const std::array<VkDescriptorSetLayoutBinding, 6> traceBindings = {{
        makeBinding(0, VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR),
        makeBinding(1, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER),
        makeBinding(2, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER),
        makeBinding(3, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(4, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER),
        makeBinding(5, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE),
    }};
    VkDescriptorSetLayoutCreateInfo tdsl{};
    tdsl.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    tdsl.bindingCount = static_cast<uint32_t>(traceBindings.size());
    tdsl.pBindings = traceBindings.data();
    if (m_dispatch->vkCreateDescriptorSetLayout(m_dispatch->device, &tdsl, nullptr, &m_traceDsl) != VK_SUCCESS) {
        destroy();
        return false;
    }

    // Update descriptor set layout
    const std::array<VkDescriptorSetLayoutBinding, 4> updBindings = {{
        makeBinding(0, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER),
        makeBinding(1, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE),
        makeBinding(2, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE),
        makeBinding(3, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE),
    }};
    VkDescriptorSetLayoutCreateInfo udsl{};
    udsl.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    udsl.bindingCount = static_cast<uint32_t>(updBindings.size());
    udsl.pBindings = updBindings.data();
    if (m_dispatch->vkCreateDescriptorSetLayout(m_dispatch->device, &udsl, nullptr, &m_updateDsl) != VK_SUCCESS) {
        destroy();
        return false;
    }

    const std::array<VkDescriptorPoolSize, 5> poolSizes = {{
        {VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR, kFrames},
        {VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, 2u * kFrames},
        {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, kFrames},
        {VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 2u * kFrames},
        {VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, 4u * kFrames},
    }};
    VkDescriptorPoolCreateInfo dpci{};
    dpci.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO;
    dpci.maxSets = 2u * kFrames;
    dpci.poolSizeCount = static_cast<uint32_t>(poolSizes.size());
    dpci.pPoolSizes = poolSizes.data();
    if (m_dispatch->vkCreateDescriptorPool(m_dispatch->device, &dpci, nullptr, &m_pool) != VK_SUCCESS) {
        destroy();
        return false;
    }

    std::array<VkDescriptorSetLayout, kFrames> traceDsls{};
    traceDsls.fill(m_traceDsl);
    std::array<VkDescriptorSetLayout, kFrames> updateDsls{};
    updateDsls.fill(m_updateDsl);
    VkDescriptorSetAllocateInfo dsai{};
    dsai.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO;
    dsai.descriptorPool = m_pool;
    dsai.descriptorSetCount = kFrames;
    dsai.pSetLayouts = traceDsls.data();
    if (m_dispatch->vkAllocateDescriptorSets(m_dispatch->device, &dsai, m_traceSets.data()) != VK_SUCCESS) {
        destroy();
        return false;
    }
    dsai.pSetLayouts = updateDsls.data();
    if (m_dispatch->vkAllocateDescriptorSets(m_dispatch->device, &dsai, m_updateSets.data()) != VK_SUCCESS) {
        destroy();
        return false;
    }
    m_lastFrameSlot = 0;

    struct DdgiUpdatePush { uint32_t isVisibilityPass; float depthSharpness; float backfaceThreshold; uint32_t resetHistory; };
    if (!createComputePipelineHelper(*m_dispatch, m_traceDsl, 0, loadSpirv, "rt_ddgi_trace.comp.spv", m_traceLayout, m_tracePipeline) ||
        !createComputePipelineHelper(*m_dispatch, m_updateDsl, sizeof(DdgiUpdatePush), loadSpirv, "rt_ddgi_update.comp.spv", m_updateLayout, m_updatePipeline)) {
        destroy();
        return false;
    }

    m_grid.probeCounts[0] = m_cfg.probeCountX;
    m_grid.probeCounts[1] = m_cfg.probeCountY;
    m_grid.probeCounts[2] = m_cfg.probeCountZ;
    m_grid.probeCounts[3] = static_cast<int32_t>(m_cfg.raysPerProbe);
    m_grid.scrollOffset[3] = static_cast<int32_t>(probesPerRow);
    m_grid.blendParams = {m_cfg.hysteresis, m_cfg.normalBias, 0.35f, m_cfg.maxRayDist};
    m_grid.frameAndFlags[1] = kIrrTile;
    m_grid.frameAndFlags[2] = kVisTile;
    m_grid.frameAndFlags[3] = m_cfg.enableMultiBounce ? 1u : 0u;
    m_firstFrame = true;
    return true;
}

void DdgiPass::destroy() {
    if (m_dispatch != nullptr && m_dispatch->isValid()) {
        if (m_tracePipeline != VK_NULL_HANDLE) m_dispatch->vkDestroyPipeline(m_dispatch->device, m_tracePipeline, nullptr);
        if (m_traceLayout != VK_NULL_HANDLE) m_dispatch->vkDestroyPipelineLayout(m_dispatch->device, m_traceLayout, nullptr);
        if (m_updatePipeline != VK_NULL_HANDLE) m_dispatch->vkDestroyPipeline(m_dispatch->device, m_updatePipeline, nullptr);
        if (m_updateLayout != VK_NULL_HANDLE) m_dispatch->vkDestroyPipelineLayout(m_dispatch->device, m_updateLayout, nullptr);
        if (m_pool != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorPool(m_dispatch->device, m_pool, nullptr);
        if (m_traceDsl != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorSetLayout(m_dispatch->device, m_traceDsl, nullptr);
        if (m_updateDsl != VK_NULL_HANDLE) m_dispatch->vkDestroyDescriptorSetLayout(m_dispatch->device, m_updateDsl, nullptr);
        if (m_linearSampler != VK_NULL_HANDLE) m_dispatch->vkDestroySampler(m_dispatch->device, m_linearSampler, nullptr);
        for (uint32_t i = 0; i < kFrames; ++i) {
            destroyGpuBuffer(*m_dispatch, m_gridUbos[i]);
        }
        destroyGpuImage(*m_dispatch, m_rayData);
        destroyGpuImage(*m_dispatch, m_irradianceAtlas);
        destroyGpuImage(*m_dispatch, m_visibilityAtlas);
    }
    m_tracePipeline = VK_NULL_HANDLE;
    m_traceLayout = VK_NULL_HANDLE;
    m_updatePipeline = VK_NULL_HANDLE;
    m_updateLayout = VK_NULL_HANDLE;
    m_pool = VK_NULL_HANDLE;
    m_traceDsl = VK_NULL_HANDLE;
    m_updateDsl = VK_NULL_HANDLE;
    m_traceSets.fill(VK_NULL_HANDLE);
    m_updateSets.fill(VK_NULL_HANDLE);
    m_lastFrameSlot = 0;
    m_linearSampler = VK_NULL_HANDLE;
    m_dispatch = nullptr;
}

void DdgiPass::updateVolumeOrigin(const Vec3& focusWorldPos) {
    const float s = std::max(0.25f, m_cfg.probeSpacing);
    const int32_t newCell[3] = {
        static_cast<int32_t>(std::floor(focusWorldPos.x / s)) - m_cfg.probeCountX / 2,
        static_cast<int32_t>(std::floor(focusWorldPos.y / s)) - m_cfg.probeCountY / 2,
        static_cast<int32_t>(std::floor(focusWorldPos.z / s)) - m_cfg.probeCountZ / 2,
    };
    if (!m_firstFrame) {
        m_grid.scrollOffset[0] += (newCell[0] - m_gridCellOrigin[0]);
        m_grid.scrollOffset[1] += (newCell[1] - m_gridCellOrigin[1]);
        m_grid.scrollOffset[2] += (newCell[2] - m_gridCellOrigin[2]);
    }
    m_gridCellOrigin[0] = newCell[0];
    m_gridCellOrigin[1] = newCell[1];
    m_gridCellOrigin[2] = newCell[2];
    m_grid.originAndSpacing = {
        static_cast<float>(newCell[0]) * s,
        static_cast<float>(newCell[1]) * s,
        static_cast<float>(newCell[2]) * s,
        s
    };
}

void DdgiPass::record(
    VkCommandBuffer cmd,
    uint32_t frameIndex,
    VkAccelerationStructureKHR tlas,
    VkBuffer instanceMetadataBuffer,
    VkDeviceSize instanceMetadataSize,
    const Vec3& sunDir,
    const Vec3& sunColor,
    float sunIntensity,
    float skyIntensity,
    bool resetHistory)
{
    if (!m_cfg.enabled || !isReady() || tlas == VK_NULL_HANDLE ||
        instanceMetadataBuffer == VK_NULL_HANDLE || instanceMetadataSize == 0 ||
        m_linearSampler == VK_NULL_HANDLE) {
        return;
    }

    const uint32_t slot = frameIndex % kFrames;
    GpuBuffer& gridUbo = m_gridUbos[slot];
    VkDescriptorSet traceSet = m_traceSets[slot];
    VkDescriptorSet updateSet = m_updateSets[slot];
    if (gridUbo.mapped == nullptr || gridUbo.buffer == VK_NULL_HANDLE ||
        traceSet == VK_NULL_HANDLE || updateSet == VK_NULL_HANDLE) {
        return;
    }
    m_lastFrameSlot = slot;

    m_grid.frameAndFlags[0] = frameIndex;
    m_grid.frameAndFlags[3] = m_cfg.enableMultiBounce ? 1u : 0u;
    m_grid.sunDirAndIntensity = {sunDir.x, sunDir.y, sunDir.z, sunIntensity};
    m_grid.sunColorAndSky = {sunColor.x, sunColor.y, sunColor.z, skyIntensity};
    m_grid.rayRotation = buildRandomRotation(frameIndex);
    std::memcpy(gridUbo.mapped, &m_grid, sizeof(m_grid));

    const bool doReset = resetHistory || m_firstFrame;
    m_firstFrame = false;

    // 1. Transition atlases for reading previous frame bounce + rayData for writing.
    transitionImageLayout(*m_dispatch, cmd, m_irradianceAtlas, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
    transitionImageLayout(*m_dispatch, cmd, m_visibilityAtlas, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
    transitionImageLayout(*m_dispatch, cmd, m_rayData, VK_IMAGE_LAYOUT_GENERAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT);

    VkWriteDescriptorSetAccelerationStructureKHR asInfo{};
    asInfo.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET_ACCELERATION_STRUCTURE_KHR;
    asInfo.accelerationStructureCount = 1;
    asInfo.pAccelerationStructures = &tlas;

    VkDescriptorBufferInfo gridInfo{gridUbo.buffer, 0, sizeof(DdgiGridUniforms)};
    VkDescriptorBufferInfo metaInfo{instanceMetadataBuffer, 0, instanceMetadataSize};
    VkDescriptorImageInfo prevIrrInfo{m_linearSampler, m_irradianceAtlas.view, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo prevVisInfo{m_linearSampler, m_visibilityAtlas.view, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
    VkDescriptorImageInfo rayInfo{VK_NULL_HANDLE, m_rayData.view, VK_IMAGE_LAYOUT_GENERAL};

    const std::array<VkWriteDescriptorSet, 6> traceWrites = {{
        writeTlas(traceSet, 0, &asInfo),
        writeBuffer(traceSet, 1, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, &gridInfo),
        writeBuffer(traceSet, 2, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, &metaInfo),
        writeImage(traceSet, 3, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &prevIrrInfo),
        writeImage(traceSet, 4, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, &prevVisInfo),
        writeImage(traceSet, 5, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, &rayInfo),
    }};
    m_dispatch->vkUpdateDescriptorSets(m_dispatch->device, static_cast<uint32_t>(traceWrites.size()), traceWrites.data(), 0, nullptr);

    const uint32_t totalProbes = static_cast<uint32_t>(m_cfg.probeCountX * m_cfg.probeCountY * m_cfg.probeCountZ);
    m_dispatch->vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_tracePipeline);
    m_dispatch->vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_traceLayout, 0, 1, &traceSet, 0, nullptr);
    m_dispatch->vkCmdDispatch(cmd, divUp(m_cfg.raysPerProbe, 64u), totalProbes, 1u);

    // Barrier: rayData write -> read; atlases -> GENERAL write
    insertMemoryBarrier(*m_dispatch, cmd,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
    transitionImageLayout(*m_dispatch, cmd, m_irradianceAtlas, VK_IMAGE_LAYOUT_GENERAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT | VK_ACCESS_2_SHADER_READ_BIT);
    transitionImageLayout(*m_dispatch, cmd, m_visibilityAtlas, VK_IMAGE_LAYOUT_GENERAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT | VK_ACCESS_2_SHADER_READ_BIT);

    VkDescriptorImageInfo irrGenInfo{VK_NULL_HANDLE, m_irradianceAtlas.view, VK_IMAGE_LAYOUT_GENERAL};
    VkDescriptorImageInfo visGenInfo{VK_NULL_HANDLE, m_visibilityAtlas.view, VK_IMAGE_LAYOUT_GENERAL};
    const std::array<VkWriteDescriptorSet, 4> updWrites = {{
        writeBuffer(updateSet, 0, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, &gridInfo),
        writeImage(updateSet, 1, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, &rayInfo),
        writeImage(updateSet, 2, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, &irrGenInfo),
        writeImage(updateSet, 3, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, &visGenInfo),
    }};
    m_dispatch->vkUpdateDescriptorSets(m_dispatch->device, static_cast<uint32_t>(updWrites.size()), updWrites.data(), 0, nullptr);

    struct DdgiUpdatePush { uint32_t isVisibilityPass; float depthSharpness; float backfaceThreshold; uint32_t resetHistory; };

    m_dispatch->vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_updatePipeline);
    m_dispatch->vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, m_updateLayout, 0, 1, &updateSet, 0, nullptr);

    // 2a. Irradiance atlas update (8x8 inner texels -> 1 workgroup per probe)
    const DdgiUpdatePush irrPc{0u, m_cfg.depthSharpness, m_cfg.backfaceThreshold, doReset ? 1u : 0u};
    m_dispatch->vkCmdPushConstants(cmd, m_updateLayout, VK_SHADER_STAGE_COMPUTE_BIT, 0, sizeof(irrPc), &irrPc);
    m_dispatch->vkCmdDispatch(cmd, 1u, 1u, totalProbes);

    // 2b. Chebyshev visibility atlas update (16x16 inner texels -> 2x2 workgroups per probe)
    const DdgiUpdatePush visPc{1u, m_cfg.depthSharpness, m_cfg.backfaceThreshold, doReset ? 1u : 0u};
    m_dispatch->vkCmdPushConstants(cmd, m_updateLayout, VK_SHADER_STAGE_COMPUTE_BIT, 0, sizeof(visPc), &visPc);
    m_dispatch->vkCmdDispatch(cmd, 2u, 2u, totalProbes);

    // 3. Transition atlases back to SHADER_READ_ONLY_OPTIMAL for lighting pass consumption.
    transitionImageLayout(*m_dispatch, cmd, m_irradianceAtlas, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT | VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
    transitionImageLayout(*m_dispatch, cmd, m_visibilityAtlas, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
        VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT | VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
}

// ----------------------------------------------------------------------
// VkRtPassSuite
// ----------------------------------------------------------------------

bool VkRtPassSuite::initAll(
    const VkRtDispatch* dispatch,
    const SpirvLoaderFn& loadSpirv,
    const RtShadowsConfig& shadowCfg,
    const RtReflectionsConfig& reflCfg,
    const RtAoConfig& rtaoCfg,
    const DdgiConfig& ddgiCfg)
{
    bool ok = true;
    if (shadowCfg.enabled) ok &= shadows.init(dispatch, loadSpirv, shadowCfg);
    if (reflCfg.enabled)   ok &= reflections.init(dispatch, loadSpirv, reflCfg);
    if (rtaoCfg.enabled)   ok &= rtao.init(dispatch, loadSpirv, rtaoCfg);
    if (ddgiCfg.enabled)   ok &= ddgi.init(dispatch, loadSpirv, ddgiCfg);
    return ok;
}

bool VkRtPassSuite::resize(uint32_t width, uint32_t height) {
    bool ok = true;
    if (shadows.isReady())     ok &= shadows.resize(width, height);
    if (reflections.isReady()) ok &= reflections.resize(width, height);
    if (rtao.isReady())        ok &= rtao.resize(width, height);
    return ok;
}

void VkRtPassSuite::destroy() {
    shadows.destroy();
    reflections.destroy();
    rtao.destroy();
    ddgi.destroy();
}

} // namespace swg::nextgen::gl08::rt

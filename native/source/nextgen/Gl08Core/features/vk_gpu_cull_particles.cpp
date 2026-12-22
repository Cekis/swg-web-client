// ======================================================================
//
// vk_gpu_cull_particles.cpp
//
// Implementation of Hi-Z pyramid planning, meshlet/cluster GPU culling
// for vkCmdDrawIndexedIndirectCount, and 100k+ GPU particle dispatch.
//
// ======================================================================

#include "vk_gpu_cull_particles.hpp"

namespace swg::nextgen::gl08::features
{

std::vector<HiZMipInfo> computeHiZMipChain(uint32_t baseWidth, uint32_t baseHeight)
{
    std::vector<HiZMipInfo> mips;
    uint32_t w = std::max(baseWidth, 1u);
    uint32_t h = std::max(baseHeight, 1u);
    while (true)
    {
        mips.push_back({ w, h });
        if (w == 1u && h == 1u) break;
        w = std::max(w >> 1u, 1u);
        h = std::max(h >> 1u, 1u);
    }
    return mips;
}

GpuCullAndParticlesSystem::~GpuCullAndParticlesSystem()
{
#if SWG_GL08_HAS_VULKAN
    destroyVulkan();
#endif
}

FeatureResult GpuCullAndParticlesSystem::configureParticles(uint32_t maxParticles) noexcept
{
    if (maxParticles == 0u || maxParticles > kMaxSupportedParticles)
    {
        return FeatureResult::fail(FeatureStatus::InvalidArgument, "maxParticles must be in [1, 1048576]");
    }
    maxParticles_ = maxParticles;
    return FeatureResult::success();
}

size_t GpuCullAndParticlesSystem::computeParticleBufferBytes() const noexcept
{
    return static_cast<size_t>(maxParticles_) * sizeof(GpuParticle);
}

CullUniforms GpuCullAndParticlesSystem::buildCullUniforms(
    const Mat4 & viewProj,
    const Vec3 & cameraPos,
    float nearPlane,
    uint32_t hiZWidth,
    uint32_t hiZHeight,
    uint32_t hiZMipCount,
    uint32_t meshletCount,
    uint32_t maxDrawCommands,
    uint32_t cullFlags,
    bool reverseZ) const noexcept
{
    CullUniforms u{};
    u.viewProj = viewProj;
    const auto planes = extractFrustumPlanesVulkan(viewProj);
    for (size_t i = 0; i < 6u; ++i)
    {
        u.frustumPlanes[i] = planes[i];
    }
    u.cameraPosNear = { cameraPos.x, cameraPos.y, cameraPos.z, std::max(nearPlane, 1e-4f) };
    u.hiZDimensions = {
        static_cast<float>(std::max(hiZWidth, 1u)),
        static_cast<float>(std::max(hiZHeight, 1u)),
        static_cast<float>(std::max(hiZMipCount, 1u)),
        1.0f
    };
    u.countsAndFlags = {
        meshletCount,
        maxDrawCommands,
        cullFlags,
        reverseZ ? 1u : 0u
    };
    return u;
}

#if SWG_GL08_HAS_VULKAN

FeatureResult GpuCullAndParticlesSystem::createDescriptorLayouts(VkDevice device) noexcept
{
    if (device == VK_NULL_HANDLE)
    {
        return FeatureResult::fail(FeatureStatus::InvalidArgument, "Null VkDevice");
    }
    destroyVulkan();
    device_ = device;

    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (vk.vkCreateDescriptorSetLayout == nullptr)
    {
        return FeatureResult::fail(FeatureStatus::NotInitialized, "FeatureVkDispatch not loaded");
    }

    // 1. Hi-Z build descriptor set layout
    const std::array<VkDescriptorSetLayoutBinding, 2> hizBindings = {{
        { 0u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // srcDepth / srcMip
        { 1u, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE,          1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }  // dstMip (R32F)
    }};
    VkDescriptorSetLayoutCreateInfo hizInfo{};
    hizInfo.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    hizInfo.bindingCount = static_cast<uint32_t>(hizBindings.size());
    hizInfo.pBindings = hizBindings.data();
    VkResult vr = vk.vkCreateDescriptorSetLayout(device_, &hizInfo, nullptr, &hizSetLayout_);
    if (vr != VK_SUCCESS)
    {
        return FeatureResult::fail(FeatureStatus::VulkanError, "Failed creating Hi-Z set layout", static_cast<int32_t>(vr));
    }

    // 2. Meshlet/cluster cull descriptor set layout
    const std::array<VkDescriptorSetLayoutBinding, 5> cullBindings = {{
        { 0u, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // CullUniforms
        { 1u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // MeshletCullBounds[]
        { 2u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // VkDrawIndexedIndirectCommand[]
        { 3u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // uint32_t drawCount
        { 4u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }  // Hi-Z pyramid
    }};
    VkDescriptorSetLayoutCreateInfo cullInfo{};
    cullInfo.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    cullInfo.bindingCount = static_cast<uint32_t>(cullBindings.size());
    cullInfo.pBindings = cullBindings.data();
    vr = vk.vkCreateDescriptorSetLayout(device_, &cullInfo, nullptr, &cullSetLayout_);
    if (vr != VK_SUCCESS)
    {
        destroyVulkan();
        return FeatureResult::fail(FeatureStatus::VulkanError, "Failed creating meshlet cull set layout", static_cast<int32_t>(vr));
    }

    // 3. GPU particle simulation descriptor set layout
    const std::array<VkDescriptorSetLayoutBinding, 8> partBindings = {{
        { 0u, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // ParticleSimParams
        { 1u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // GpuParticle[]
        { 2u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // aliveList[]
        { 3u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // aliveNextList[]
        { 4u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // deadList[]
        { 5u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // ParticleCounters
        { 6u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // DrawIndirectCmd
        { 7u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }  // Scene depth
    }};
    VkDescriptorSetLayoutCreateInfo partInfo{};
    partInfo.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    partInfo.bindingCount = static_cast<uint32_t>(partBindings.size());
    partInfo.pBindings = partBindings.data();
    vr = vk.vkCreateDescriptorSetLayout(device_, &partInfo, nullptr, &particleSetLayout_);
    if (vr != VK_SUCCESS)
    {
        destroyVulkan();
        return FeatureResult::fail(FeatureStatus::VulkanError, "Failed creating GPU particle set layout", static_cast<int32_t>(vr));
    }

    return FeatureResult::success();
}

FeatureResult GpuCullAndParticlesSystem::createHiZPipeline(
    VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache) noexcept
{
    if (hizSetLayout_ == VK_NULL_HANDLE)
    {
        auto lr = createDescriptorLayouts(device);
        if (!lr.ok()) return lr;
    }
    VkPushConstantRange pc{ VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(HiZPushConstants) };
    return createComputePipelineFromSpirv(
        device_, spirv, wordCount, hizSetLayout_, &pc, 1u, "main", cache, hizPipelineLayout_, hizPipeline_);
}

FeatureResult GpuCullAndParticlesSystem::createCullPipeline(
    VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache) noexcept
{
    if (cullSetLayout_ == VK_NULL_HANDLE)
    {
        auto lr = createDescriptorLayouts(device);
        if (!lr.ok()) return lr;
    }
    return createComputePipelineFromSpirv(
        device_, spirv, wordCount, cullSetLayout_, nullptr, 0u, "main", cache, cullPipelineLayout_, cullPipeline_);
}

FeatureResult GpuCullAndParticlesSystem::createParticlePipeline(
    VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache) noexcept
{
    if (particleSetLayout_ == VK_NULL_HANDLE)
    {
        auto lr = createDescriptorLayouts(device);
        if (!lr.ok()) return lr;
    }
    VkPushConstantRange pc{ VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(ParticlePushConstants) };
    return createComputePipelineFromSpirv(
        device_, spirv, wordCount, particleSetLayout_, &pc, 1u, "main", cache, particlePipelineLayout_, particlePipeline_);
}

void GpuCullAndParticlesSystem::recordHiZStep(
    VkCommandBuffer cmd,
    VkDescriptorSet hizSet,
    VkImage hizImage,
    uint32_t dstMip,
    const HiZPushConstants & pc) const noexcept
{
    if (cmd == VK_NULL_HANDLE || hizPipeline_ == VK_NULL_HANDLE) return;

    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (vk.vkCmdBindPipeline == nullptr || vk.vkCmdBindDescriptorSets == nullptr ||
        vk.vkCmdPushConstants == nullptr || vk.vkCmdDispatch == nullptr)
    {
        return;
    }

    vk.vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, hizPipeline_);
    vk.vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, hizPipelineLayout_, 0u, 1u, &hizSet, 0u, nullptr);
    vk.vkCmdPushConstants(cmd, hizPipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
    vk.vkCmdDispatch(cmd, divRoundUp(pc.dstWidth, 8u), divRoundUp(pc.dstHeight, 8u), 1u);

    if (hizImage != VK_NULL_HANDLE)
    {
        cmdImageBarrier2(
            cmd, hizImage, VK_IMAGE_ASPECT_COLOR_BIT, dstMip, 1u,
            VK_IMAGE_LAYOUT_GENERAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
    }
}

void GpuCullAndParticlesSystem::recordMeshletCull(
    VkCommandBuffer cmd,
    VkDescriptorSet cullSet,
    VkBuffer indirectCmdBuffer,
    VkBuffer drawCountBuffer,
    uint32_t meshletCount,
    bool resetDrawCount) const noexcept
{
    if (cmd == VK_NULL_HANDLE || cullPipeline_ == VK_NULL_HANDLE || meshletCount == 0u) return;

    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (vk.vkCmdBindPipeline == nullptr || vk.vkCmdBindDescriptorSets == nullptr ||
        vk.vkCmdDispatch == nullptr)
    {
        return;
    }

    if (resetDrawCount && drawCountBuffer != VK_NULL_HANDLE)
    {
        if (vk.vkCmdFillBuffer != nullptr)
        {
            vk.vkCmdFillBuffer(cmd, drawCountBuffer, 0u, sizeof(uint32_t), 0u);
        }
        cmdBufferBarrier2(
            cmd, drawCountBuffer, 0u, sizeof(uint32_t),
            VK_PIPELINE_STAGE_2_TRANSFER_BIT, VK_ACCESS_2_TRANSFER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT | VK_ACCESS_2_SHADER_WRITE_BIT,
            &vk);
    }

    vk.vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, cullPipeline_);
    vk.vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, cullPipelineLayout_, 0u, 1u, &cullSet, 0u, nullptr);
    vk.vkCmdDispatch(cmd, divRoundUp(meshletCount, 64u), 1u, 1u);

    // Prepare buffers for vkCmdDrawIndexedIndirectCount.
    if (indirectCmdBuffer != VK_NULL_HANDLE)
    {
        cmdBufferBarrier2(
            cmd, indirectCmdBuffer, 0u, VK_WHOLE_SIZE,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_DRAW_INDIRECT_BIT, VK_ACCESS_2_INDIRECT_COMMAND_READ_BIT);
    }
    if (drawCountBuffer != VK_NULL_HANDLE)
    {
        cmdBufferBarrier2(
            cmd, drawCountBuffer, 0u, sizeof(uint32_t),
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_DRAW_INDIRECT_BIT, VK_ACCESS_2_INDIRECT_COMMAND_READ_BIT);
    }
}

void GpuCullAndParticlesSystem::recordParticleStep(
    VkCommandBuffer cmd,
    VkDescriptorSet particleSet,
    VkBuffer countersBuffer,
    VkBuffer indirectDrawBuffer,
    uint32_t emitCount,
    uint32_t frameSeed) const noexcept
{
    if (cmd == VK_NULL_HANDLE || particlePipeline_ == VK_NULL_HANDLE) return;

    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (vk.vkCmdBindPipeline == nullptr || vk.vkCmdBindDescriptorSets == nullptr ||
        vk.vkCmdPushConstants == nullptr || vk.vkCmdDispatch == nullptr)
    {
        return;
    }

    vk.vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, particlePipeline_);
    vk.vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, particlePipelineLayout_, 0u, 1u, &particleSet, 0u, nullptr);

    auto computeBarrier = [&]() {
        VkMemoryBarrier2 mb{};
        mb.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER_2;
        mb.srcStageMask = VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT;
        mb.srcAccessMask = VK_ACCESS_2_SHADER_WRITE_BIT;
        mb.dstStageMask = VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT;
        mb.dstAccessMask = VK_ACCESS_2_SHADER_READ_BIT | VK_ACCESS_2_SHADER_WRITE_BIT;
        VkDependencyInfo dep{};
        dep.sType = VK_STRUCTURE_TYPE_DEPENDENCY_INFO;
        dep.memoryBarrierCount = 1u;
        dep.pMemoryBarriers = &mb;
        vk.cmdPipelineBarrier2(cmd, &dep);
    };

    ParticlePushConstants pc{};
    pc.maxParticles = maxParticles_;
    pc.frameSeed = frameSeed;

    // Pass 0: Emit new particles
    if (emitCount > 0u)
    {
        pc.passMode = 0u;
        pc.emitCount = emitCount;
        vk.vkCmdPushConstants(cmd, particlePipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
        vk.vkCmdDispatch(cmd, divRoundUp(emitCount, 64u), 1u, 1u);
        computeBarrier();
    }

    // Pass 1: Simulate + compact surviving particles
    pc.passMode = 1u;
    pc.emitCount = 0u;
    vk.vkCmdPushConstants(cmd, particlePipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
    vk.vkCmdDispatch(cmd, divRoundUp(maxParticles_, 64u), 1u, 1u);
    computeBarrier();

    // Pass 2: Finalize counters + indirect draw args
    pc.passMode = 2u;
    vk.vkCmdPushConstants(cmd, particlePipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
    vk.vkCmdDispatch(cmd, 1u, 1u, 1u);

    if (countersBuffer != VK_NULL_HANDLE)
    {
        cmdBufferBarrier2(
            cmd, countersBuffer, 0u, sizeof(ParticleCounters),
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT | VK_ACCESS_2_SHADER_WRITE_BIT);
    }
    if (indirectDrawBuffer != VK_NULL_HANDLE)
    {
        cmdBufferBarrier2(
            cmd, indirectDrawBuffer, 0u, sizeof(DrawIndirectCmd),
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_DRAW_INDIRECT_BIT, VK_ACCESS_2_INDIRECT_COMMAND_READ_BIT);
    }
}

void GpuCullAndParticlesSystem::destroyVulkan() noexcept
{
    if (device_ == VK_NULL_HANDLE) return;
    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    auto destroyPipe = [&](VkPipeline & p, VkPipelineLayout & pl, VkDescriptorSetLayout & sl) {
        if (p != VK_NULL_HANDLE && vk.vkDestroyPipeline != nullptr)
            vk.vkDestroyPipeline(device_, p, nullptr);
        if (pl != VK_NULL_HANDLE && vk.vkDestroyPipelineLayout != nullptr)
            vk.vkDestroyPipelineLayout(device_, pl, nullptr);
        if (sl != VK_NULL_HANDLE && vk.vkDestroyDescriptorSetLayout != nullptr)
            vk.vkDestroyDescriptorSetLayout(device_, sl, nullptr);
        p = VK_NULL_HANDLE;
        pl = VK_NULL_HANDLE;
        sl = VK_NULL_HANDLE;
    };
    destroyPipe(hizPipeline_, hizPipelineLayout_, hizSetLayout_);
    destroyPipe(cullPipeline_, cullPipelineLayout_, cullSetLayout_);
    destroyPipe(particlePipeline_, particlePipelineLayout_, particleSetLayout_);
    device_ = VK_NULL_HANDLE;
}

#endif // SWG_GL08_HAS_VULKAN

} // namespace swg::nextgen::gl08::features

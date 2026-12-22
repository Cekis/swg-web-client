// ======================================================================
//
// vk_clustered_lighting.cpp
//
// Implementation of Vulkan 1.3 clustered light culling + ReSTIR DI
// descriptor layout management and CPU staging helpers.
//
// ======================================================================

#include "vk_clustered_lighting.hpp"

namespace swg::nextgen::gl08::features
{

namespace
{
constexpr uint32_t kCullGroupX = 4u;
constexpr uint32_t kCullGroupY = 4u;
constexpr uint32_t kCullGroupZ = 4u;
} // namespace

// ----------------------------------------------------------------------
// Light builder helpers
// ----------------------------------------------------------------------

GpuLight makePointLight(
    const Vec3 & position,
    float radius,
    const Vec3 & color,
    float intensity,
    uint32_t flags,
    int32_t shadowSlot) noexcept
{
    GpuLight l{};
    l.positionRadius = { position.x, position.y, position.z, std::max(radius, 0.01f) };
    l.colorIntensity = { color.x, color.y, color.z, std::max(intensity, 0.0f) };
    l.bitangentShadow = { 0.0f, 0.0f, 0.0f, static_cast<float>(shadowSlot) };
    l.typeAndFlags = { static_cast<uint32_t>(LightType::Point), flags, 0u, 0u };
    return l;
}

GpuLight makeSpotLight(
    const Vec3 & position,
    const Vec3 & direction,
    float range,
    float innerAngleRad,
    float outerAngleRad,
    const Vec3 & color,
    float intensity,
    uint32_t flags,
    int32_t shadowSlot) noexcept
{
    const Vec3 dir = direction.normalized();
    const float outerClamped = std::clamp(outerAngleRad, 0.001f, kPi * 0.499f);
    const float innerClamped = std::clamp(innerAngleRad, 0.0f, outerClamped);

    GpuLight l{};
    l.positionRadius = { position.x, position.y, position.z, std::max(range, 0.01f) };
    l.colorIntensity = { color.x, color.y, color.z, std::max(intensity, 0.0f) };
    l.directionCosOuter = { dir.x, dir.y, dir.z, std::cos(outerClamped) };
    l.tangentCosInner = { 0.0f, 0.0f, 0.0f, std::cos(innerClamped) };
    l.bitangentShadow = { 0.0f, 0.0f, 0.0f, static_cast<float>(shadowSlot) };
    l.typeAndFlags = { static_cast<uint32_t>(LightType::Spot), flags, 0u, 0u };
    return l;
}

float computeRectLightInfluenceRadius(
    float halfWidth,
    float halfHeight,
    float intensity,
    float minIrradianceThreshold) noexcept
{
    const float hw = std::max(halfWidth, 0.01f);
    const float hh = std::max(halfHeight, 0.01f);
    const float diag = std::sqrt(hw * hw + hh * hh);
    const float thresh = std::max(minIrradianceThreshold, 1e-4f);
    const float area = 4.0f * hw * hh;
    const float attenRange = std::sqrt(std::max(intensity * std::max(area, 0.1f) * kInvPi, 0.0f) / thresh);
    return diag + std::max(attenRange, 0.5f);
}

GpuLight makeRectAreaLightLtc(
    const Vec3 & position,
    const Vec3 & normal,
    const Vec3 & tangent,
    float halfWidth,
    float halfHeight,
    const Vec3 & color,
    float intensity,
    bool twoSided,
    uint32_t flags) noexcept
{
    const Vec3 n = normal.normalized();
    Vec3 t = tangent - n * tangent.dot(n);
    t = t.normalized();
    const Vec3 b = n.cross(t).normalized();

    const float hw = std::max(halfWidth, 0.01f);
    const float hh = std::max(halfHeight, 0.01f);
    const float radius = computeRectLightInfluenceRadius(hw, hh, intensity);
    const uint32_t finalFlags = twoSided ? (flags | kLightFlagTwoSidedArea) : flags;

    GpuLight l{};
    l.positionRadius = { position.x, position.y, position.z, radius };
    l.colorIntensity = { color.x, color.y, color.z, std::max(intensity, 0.0f) };
    l.directionCosOuter = { n.x, n.y, n.z, hw };
    l.tangentCosInner = { t.x, t.y, t.z, hh };
    l.bitangentShadow = { b.x, b.y, b.z, -1.0f };
    l.typeAndFlags = { static_cast<uint32_t>(LightType::RectAreaLtc), finalFlags, 0u, 0u };
    return l;
}

uint32_t computeClusterSliceZ(
    float linearViewDepth,
    float nearPlane,
    float farPlane,
    uint32_t clusterZ) noexcept
{
    if (clusterZ == 0u) return 0u;
    const float n = std::max(nearPlane, 1e-4f);
    const float f = std::max(farPlane, n + 1e-3f);
    const float d = std::clamp(linearViewDepth, n, f);
    const float ratio = std::log(f / n);
    if (ratio <= 1e-6f) return 0u;
    const float slice = (std::log(d / n) / ratio) * static_cast<float>(clusterZ);
    const uint32_t idx = static_cast<uint32_t>(std::max(0.0f, std::floor(slice)));
    return std::min(idx, clusterZ - 1u);
}

// ----------------------------------------------------------------------
// ClusteredLightingSystem
// ----------------------------------------------------------------------

ClusteredLightingSystem::~ClusteredLightingSystem()
{
#if SWG_GL08_HAS_VULKAN
    destroyVulkan();
#endif
}

FeatureResult ClusteredLightingSystem::configure(const ClusteredLightingConfig & config) noexcept
{
    if (config.clusterX == 0u || config.clusterY == 0u || config.clusterZ == 0u ||
        config.renderWidth == 0u || config.renderHeight == 0u ||
        config.maxLights == 0u || config.maxLights > kClusterMaxLights ||
        config.maxLightsPerCluster == 0u ||
        config.nearPlane <= 0.0f || config.farPlane <= config.nearPlane)
    {
        return FeatureResult::fail(FeatureStatus::InvalidArgument, "Invalid ClusteredLightingConfig");
    }

    config_ = config;
    stagedLights_.reserve(config_.maxLights);
    configured_ = true;
    return FeatureResult::success();
}

ClusteredBufferSizes ClusteredLightingSystem::computeBufferSizes() const noexcept
{
    ClusteredBufferSizes s{};
    s.totalClusters = config_.clusterX * config_.clusterY * config_.clusterZ;
    s.totalLightIndexSlots = s.totalClusters * config_.maxLightsPerCluster;

    s.lightBufferBytes = static_cast<size_t>(config_.maxLights) * sizeof(GpuLight);
    s.clusterAabbBytes = static_cast<size_t>(s.totalClusters) * sizeof(ClusterAabb);
    s.clusterHeaderBytes = static_cast<size_t>(s.totalClusters) * sizeof(ClusterLightHeader);
    s.lightIndexBytes = static_cast<size_t>(s.totalLightIndexSlots) * sizeof(uint32_t);
    s.counterBytes = sizeof(uint32_t) * 4u; // aligned atomic counter block
    if (config_.enableRestirDI)
    {
        const size_t pixels = static_cast<size_t>(config_.renderWidth) * static_cast<size_t>(config_.renderHeight);
        s.restirReservoirBytes = pixels * sizeof(ReservoirDI);
    }
    return s;
}

void ClusteredLightingSystem::clearLights() noexcept
{
    stagedLights_.clear();
}

FeatureResult ClusteredLightingSystem::addLight(const GpuLight & light) noexcept
{
    if (!configured_)
    {
        return FeatureResult::fail(FeatureStatus::NotInitialized, "ClusteredLightingSystem not configured");
    }
    if (stagedLights_.size() >= config_.maxLights)
    {
        return FeatureResult::fail(FeatureStatus::OutOfMemory, "Clustered light capacity (1024) reached");
    }
    stagedLights_.push_back(light);
    return FeatureResult::success();
}

ClusterCullParams ClusteredLightingSystem::buildCullParams(
    const Mat4 & viewMatrix,
    const Mat4 & invProjMatrix,
    uint32_t frameIndex) const noexcept
{
    ClusterCullParams p{};
    p.viewMatrix = viewMatrix;
    p.invProjMatrix = invProjMatrix;
    p.clusterDims = {
        config_.clusterX,
        config_.clusterY,
        config_.clusterZ,
        static_cast<uint32_t>(stagedLights_.size())
    };
    p.screenAndDepth = {
        static_cast<float>(config_.renderWidth),
        static_cast<float>(config_.renderHeight),
        config_.nearPlane,
        config_.farPlane
    };
    p.flags = {
        config_.maxLightsPerCluster,
        config_.reverseZ ? 1u : 0u,
        0u,
        frameIndex * 1664525u + 1013904223u
    };
    return p;
}

UVec4 ClusteredLightingSystem::computeCullDispatchGroups() const noexcept
{
    return {
        divRoundUp(config_.clusterX, kCullGroupX),
        divRoundUp(config_.clusterY, kCullGroupY),
        divRoundUp(config_.clusterZ, kCullGroupZ),
        0u
    };
}

#if SWG_GL08_HAS_VULKAN

FeatureResult ClusteredLightingSystem::createDescriptorLayouts(VkDevice device) noexcept
{
    if (device == VK_NULL_HANDLE)
    {
        return FeatureResult::fail(FeatureStatus::InvalidArgument, "Null VkDevice");
    }

    destroyVulkan();
    device_ = device;

    // Set 0: clustered_cull.comp
    const std::array<VkDescriptorSetLayoutBinding, 6> cullBindings = {{
        { 0u, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr },
        { 1u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr },
        { 2u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr },
        { 3u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr },
        { 4u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr },
        { 5u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }
    }};

    VkDescriptorSetLayoutCreateInfo cullInfo{};
    cullInfo.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    cullInfo.bindingCount = static_cast<uint32_t>(cullBindings.size());
    cullInfo.pBindings = cullBindings.data();

    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (vk.vkCreateDescriptorSetLayout == nullptr || vk.vkDestroyDescriptorSetLayout == nullptr)
    {
        return FeatureResult::fail(FeatureStatus::NotInitialized, "FeatureVkDispatch not loaded");
    }

    VkResult vr = vk.vkCreateDescriptorSetLayout(device_, &cullInfo, nullptr, &cullSetLayout_);
    if (vr != VK_SUCCESS)
    {
        return FeatureResult::fail(FeatureStatus::VulkanError, "Failed creating cluster cull set layout", static_cast<int32_t>(vr));
    }

    // Set 1: ReSTIR DI reservoirs + LTC area-light LUTs + culled lists
    const VkShaderStageFlags shadeStages = VK_SHADER_STAGE_COMPUTE_BIT | VK_SHADER_STAGE_FRAGMENT_BIT;
    const std::array<VkDescriptorSetLayoutBinding, 7> restirBindings = {{
        { 0u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, shadeStages, nullptr },          // prev reservoirs
        { 1u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, shadeStages, nullptr },          // current reservoirs
        { 2u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, shadeStages, nullptr },  // LTC matrix LUT
        { 3u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, shadeStages, nullptr },  // LTC amplitude LUT
        { 4u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, shadeStages, nullptr },          // GpuLight[]
        { 5u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, shadeStages, nullptr },          // ClusterLightHeader[]
        { 6u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, shadeStages, nullptr }           // lightIndices[]
    }};

    VkDescriptorSetLayoutCreateInfo restirInfo{};
    restirInfo.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    restirInfo.bindingCount = static_cast<uint32_t>(restirBindings.size());
    restirInfo.pBindings = restirBindings.data();

    vr = vk.vkCreateDescriptorSetLayout(device_, &restirInfo, nullptr, &restirSetLayout_);
    if (vr != VK_SUCCESS)
    {
        vk.vkDestroyDescriptorSetLayout(device_, cullSetLayout_, nullptr);
        cullSetLayout_ = VK_NULL_HANDLE;
        return FeatureResult::fail(FeatureStatus::VulkanError, "Failed creating ReSTIR DI set layout", static_cast<int32_t>(vr));
    }

    return FeatureResult::success();
}

FeatureResult ClusteredLightingSystem::createCullPipeline(
    VkDevice device,
    const uint32_t * spirvWords,
    size_t spirvWordCount,
    VkPipelineCache pipelineCache) noexcept
{
    if (cullSetLayout_ == VK_NULL_HANDLE)
    {
        auto lr = createDescriptorLayouts(device);
        if (!lr.ok()) return lr;
    }

    VkPushConstantRange pcRange{};
    pcRange.stageFlags = VK_SHADER_STAGE_COMPUTE_BIT;
    pcRange.offset = 0u;
    pcRange.size = sizeof(ClusterCullPushConstants);

    return createComputePipelineFromSpirv(
        device_,
        spirvWords,
        spirvWordCount,
        cullSetLayout_,
        &pcRange,
        1u,
        "main",
        pipelineCache,
        cullPipelineLayout_,
        cullPipeline_);
}

void ClusteredLightingSystem::recordClusterCull(
    VkCommandBuffer cmd,
    VkDescriptorSet cullDescriptorSet,
    VkBuffer clusterHeaderBuffer,
    VkBuffer lightIndexBuffer,
    VkBuffer counterBuffer,
    const ClusterCullPushConstants & push) const noexcept
{
    if (cmd == VK_NULL_HANDLE || cullPipeline_ == VK_NULL_HANDLE) return;

    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (vk.vkCmdBindPipeline == nullptr || vk.vkCmdBindDescriptorSets == nullptr ||
        vk.vkCmdPushConstants == nullptr || vk.vkCmdDispatch == nullptr)
    {
        return;
    }

    if (push.resetCounter != 0u && counterBuffer != VK_NULL_HANDLE)
    {
        if (vk.vkCmdFillBuffer != nullptr)
        {
            vk.vkCmdFillBuffer(cmd, counterBuffer, 0u, sizeof(uint32_t) * 4u, 0u);
        }
        cmdBufferBarrier2(
            cmd,
            counterBuffer,
            0u,
            sizeof(uint32_t) * 4u,
            VK_PIPELINE_STAGE_2_TRANSFER_BIT,
            VK_ACCESS_2_TRANSFER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT,
            VK_ACCESS_2_SHADER_READ_BIT | VK_ACCESS_2_SHADER_WRITE_BIT,
            &vk);
    }

    vk.vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, cullPipeline_);
    vk.vkCmdBindDescriptorSets(
        cmd,
        VK_PIPELINE_BIND_POINT_COMPUTE,
        cullPipelineLayout_,
        0u,
        1u,
        &cullDescriptorSet,
        0u,
        nullptr);
    vk.vkCmdPushConstants(
        cmd,
        cullPipelineLayout_,
        VK_SHADER_STAGE_COMPUTE_BIT,
        0u,
        sizeof(ClusterCullPushConstants),
        &push);

    const UVec4 groups = computeCullDispatchGroups();
    vk.vkCmdDispatch(cmd, groups.x, groups.y, groups.z);

    if (clusterHeaderBuffer != VK_NULL_HANDLE)
    {
        cmdBufferBarrier2(
            cmd,
            clusterHeaderBuffer,
            0u,
            VK_WHOLE_SIZE,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT,
            VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT | VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
            VK_ACCESS_2_SHADER_READ_BIT);
    }
    if (lightIndexBuffer != VK_NULL_HANDLE)
    {
        cmdBufferBarrier2(
            cmd,
            lightIndexBuffer,
            0u,
            VK_WHOLE_SIZE,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT,
            VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT | VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
            VK_ACCESS_2_SHADER_READ_BIT);
    }
}

void ClusteredLightingSystem::destroyVulkan() noexcept
{
    if (device_ == VK_NULL_HANDLE) return;
    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (cullPipeline_ != VK_NULL_HANDLE && vk.vkDestroyPipeline != nullptr)
        vk.vkDestroyPipeline(device_, cullPipeline_, nullptr);
    if (cullPipelineLayout_ != VK_NULL_HANDLE && vk.vkDestroyPipelineLayout != nullptr)
        vk.vkDestroyPipelineLayout(device_, cullPipelineLayout_, nullptr);
    if (restirSetLayout_ != VK_NULL_HANDLE && vk.vkDestroyDescriptorSetLayout != nullptr)
        vk.vkDestroyDescriptorSetLayout(device_, restirSetLayout_, nullptr);
    if (cullSetLayout_ != VK_NULL_HANDLE && vk.vkDestroyDescriptorSetLayout != nullptr)
        vk.vkDestroyDescriptorSetLayout(device_, cullSetLayout_, nullptr);

    cullPipeline_ = VK_NULL_HANDLE;
    cullPipelineLayout_ = VK_NULL_HANDLE;
    restirSetLayout_ = VK_NULL_HANDLE;
    cullSetLayout_ = VK_NULL_HANDLE;
    device_ = VK_NULL_HANDLE;
}

#endif // SWG_GL08_HAS_VULKAN

} // namespace swg::nextgen::gl08::features

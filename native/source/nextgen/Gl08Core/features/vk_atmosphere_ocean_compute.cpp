// ======================================================================
//
// vk_atmosphere_ocean_compute.cpp
//
// Implementation of froxel volumetric fog, volumetric clouds (+ shadow
// bake), and Phillips-spectrum FFT ocean compute modules.
//
// ======================================================================

#include "vk_atmosphere_ocean_compute.hpp"

namespace swg::nextgen::gl08::features
{

namespace
{
// Deterministic PCG32 + Box-Muller Gaussian pair for Phillips H0(k).
struct Pcg32
{
    uint64_t state = 0x853c49e6748fea9bull;
    uint64_t inc = 0xda3e39cb94b95bdbull;

    explicit Pcg32(uint32_t seed) noexcept
    {
        state = 0u;
        inc = (static_cast<uint64_t>(seed) << 1u) | 1u;
        nextU32();
        state += static_cast<uint64_t>(seed) * 0x9e3779b97f4a7c15ull;
        nextU32();
    }

    uint32_t nextU32() noexcept
    {
        const uint64_t old = state;
        state = old * 6364136223846793005ull + inc;
        const uint32_t xorshifted = static_cast<uint32_t>(((old >> 18u) ^ old) >> 27u);
        const uint32_t rot = static_cast<uint32_t>(old >> 59u);
        return (xorshifted >> rot) | (xorshifted << ((32u - rot) & 31u));
    }

    float nextUnit() noexcept
    {
        return std::max(static_cast<float>(nextU32()) * (1.0f / 4294967296.0f), 1e-6f);
    }

    Vec2 nextGaussianPair() noexcept
    {
        const float u1 = nextUnit();
        const float u2 = nextUnit();
        const float mag = std::sqrt(-2.0f * std::log(u1));
        const float ang = kTwoPi * u2;
        return { mag * std::cos(ang), mag * std::sin(ang) };
    }
};

constexpr bool isPowerOfTwo(uint32_t v) noexcept
{
    return v != 0u && (v & (v - 1u)) == 0u;
}

Vec2 evalH0(int32_t nx, int32_t nz, const FftOceanConfig & cfg, Pcg32 & rng) noexcept
{
    const float kx = kTwoPi * static_cast<float>(nx) / cfg.patchSizeMeters;
    const float kz = kTwoPi * static_cast<float>(nz) / cfg.patchSizeMeters;
    const float ph = evaluatePhillipsSpectrum(kx, kz, cfg);
    const float amp = std::sqrt(ph * 0.5f);
    const Vec2 g = rng.nextGaussianPair();
    return { g.x * amp, g.y * amp };
}
} // namespace

// ----------------------------------------------------------------------
// Phillips-spectrum math
// ----------------------------------------------------------------------

float evaluatePhillipsSpectrum(float kx, float ky, const FftOceanConfig & config) noexcept
{
    const float kLenSq = kx * kx + ky * ky;
    if (kLenSq < 1e-8f) return 0.0f;

    const float kLen = std::sqrt(kLenSq);
    const float kLen4 = kLenSq * kLenSq;
    const float g = std::max(config.gravity, 0.1f);
    const float windSpeed = std::max(config.windSpeed, 0.01f);
    const float L = (windSpeed * windSpeed) / g; // Largest possible wave from wind

    const Vec2 kNorm{ kx / kLen, ky / kLen };
    const Vec3 wDir3 = Vec3{ config.windDirection.x, config.windDirection.y, 0.0f }.normalized();
    const float kDotW = kNorm.x * wDir3.x + kNorm.y * wDir3.y;
    const float directional = kDotW * kDotW;

    const float dampL = std::max(config.smallWaveDamping, 0.0f) * config.patchSizeMeters;
    const float dampTerm = std::exp(-kLenSq * dampL * dampL);
    const float phillips = config.phillipsAmplitude * (std::exp(-1.0f / (kLenSq * L * L)) / kLen4) * directional * dampTerm;
    return std::max(phillips, 0.0f);
}

std::vector<OceanSpectrumSample> generatePhillipsInitialSpectrum(const FftOceanConfig & config)
{
    const uint32_t N = config.resolution;
    if (!isPowerOfTwo(N) || config.patchSizeMeters <= 0.0f)
    {
        return {};
    }

    std::vector<OceanSpectrumSample> out(static_cast<size_t>(N) * static_cast<size_t>(N));
    Pcg32 rng(config.rngSeed);
    const int32_t halfN = static_cast<int32_t>(N / 2u);

    for (uint32_t z = 0u; z < N; ++z)
    {
        const int32_t nz = static_cast<int32_t>(z) - halfN;
        for (uint32_t x = 0u; x < N; ++x)
        {
            const int32_t nx = static_cast<int32_t>(x) - halfN;
            const Vec2 h0 = evalH0(nx, nz, config, rng);
            const Vec2 h0Neg = evalH0(-nx, -nz, config, rng);

            OceanSpectrumSample & s = out[static_cast<size_t>(z) * N + x];
            s.h0Real = h0.x;
            s.h0Imag = h0.y;
            s.h0ConjNegReal = h0Neg.x;
            s.h0ConjNegImag = -h0Neg.y;
        }
    }
    return out;
}

// ----------------------------------------------------------------------
// AtmosphereOceanComputeSystem
// ----------------------------------------------------------------------

AtmosphereOceanComputeSystem::~AtmosphereOceanComputeSystem()
{
#if SWG_GL08_HAS_VULKAN
    destroyVulkan();
#endif
}

FeatureResult AtmosphereOceanComputeSystem::configureFog(const FroxelFogConfig & config) noexcept
{
    if (config.width == 0u || config.height == 0u || config.depth == 0u ||
        config.nearPlane <= 0.0f || config.maxDistance <= config.nearPlane)
    {
        return FeatureResult::fail(FeatureStatus::InvalidArgument, "Invalid FroxelFogConfig");
    }
    fogConfig_ = config;
    return FeatureResult::success();
}

FeatureResult AtmosphereOceanComputeSystem::configureClouds(const VolumetricCloudsConfig & config) noexcept
{
    if (config.renderWidth == 0u || config.renderHeight == 0u || config.shadowMapSize == 0u ||
        config.cloudTopAltitude <= config.cloudBaseAltitude)
    {
        return FeatureResult::fail(FeatureStatus::InvalidArgument, "Invalid VolumetricCloudsConfig");
    }
    cloudsConfig_ = config;
    return FeatureResult::success();
}

FeatureResult AtmosphereOceanComputeSystem::configureOcean(const FftOceanConfig & config) noexcept
{
    if (!isPowerOfTwo(config.resolution) || config.patchSizeMeters <= 0.0f || config.windSpeed <= 0.0f)
    {
        return FeatureResult::fail(FeatureStatus::InvalidArgument, "Invalid FftOceanConfig");
    }
    oceanConfig_ = config;
    return FeatureResult::success();
}

UVec4 AtmosphereOceanComputeSystem::computeFroxelDispatchGroups() const noexcept
{
    return { divRoundUp(fogConfig_.width, 8u), divRoundUp(fogConfig_.height, 8u), 1u, 0u };
}

UVec4 AtmosphereOceanComputeSystem::computeCloudDispatchGroups() const noexcept
{
    return { divRoundUp(cloudsConfig_.renderWidth, 8u), divRoundUp(cloudsConfig_.renderHeight, 8u), 1u, 0u };
}

UVec4 AtmosphereOceanComputeSystem::computeCloudShadowDispatchGroups() const noexcept
{
    return { divRoundUp(cloudsConfig_.shadowMapSize, 8u), divRoundUp(cloudsConfig_.shadowMapSize, 8u), 1u, 0u };
}

#if SWG_GL08_HAS_VULKAN

FeatureResult AtmosphereOceanComputeSystem::createDescriptorLayouts(VkDevice device) noexcept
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

    // 1. Froxel fog descriptor set layout
    const std::array<VkDescriptorSetLayoutBinding, 4> fogBindings = {{
        { 0u, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // FroxelFogParams
        { 1u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // prevScatterVolume
        { 2u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // cloudShadowMap
        { 3u, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE,          2u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }  // [0]=scatter, [1]=integrated
    }};
    VkDescriptorSetLayoutCreateInfo fogInfo{};
    fogInfo.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    fogInfo.bindingCount = static_cast<uint32_t>(fogBindings.size());
    fogInfo.pBindings = fogBindings.data();
    VkResult vr = vk.vkCreateDescriptorSetLayout(device_, &fogInfo, nullptr, &fogSetLayout_);
    if (vr != VK_SUCCESS)
    {
        return FeatureResult::fail(FeatureStatus::VulkanError, "Failed creating froxel fog layout", static_cast<int32_t>(vr));
    }

    // 2. Volumetric clouds descriptor set layout
    const std::array<VkDescriptorSetLayoutBinding, 4> cloudBindings = {{
        { 0u, VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER,         1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // VolumetricCloudParams
        { 1u, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // prevCloudHistory
        { 2u, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE,          1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // cloudOutput RGBA16F
        { 3u, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE,          1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }  // cloudShadowMap RGBA16F
    }};
    VkDescriptorSetLayoutCreateInfo cloudInfo{};
    cloudInfo.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    cloudInfo.bindingCount = static_cast<uint32_t>(cloudBindings.size());
    cloudInfo.pBindings = cloudBindings.data();
    vr = vk.vkCreateDescriptorSetLayout(device_, &cloudInfo, nullptr, &cloudSetLayout_);
    if (vr != VK_SUCCESS)
    {
        destroyVulkan();
        return FeatureResult::fail(FeatureStatus::VulkanError, "Failed creating volumetric cloud layout", static_cast<int32_t>(vr));
    }

    // 3. FFT ocean descriptor set layout
    const std::array<VkDescriptorSetLayoutBinding, 5> oceanBindings = {{
        { 0u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // H0 spectrum
        { 1u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // height/slope complex ping-pong
        { 2u, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // displacement complex ping-pong
        { 3u, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE,  1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }, // displacement RGBA16F (dx,dy,dz,J)
        { 4u, VK_DESCRIPTOR_TYPE_STORAGE_IMAGE,  1u, VK_SHADER_STAGE_COMPUTE_BIT, nullptr }  // normalFoam RGBA16F (nx,ny,nz,foam)
    }};
    VkDescriptorSetLayoutCreateInfo oceanInfo{};
    oceanInfo.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    oceanInfo.bindingCount = static_cast<uint32_t>(oceanBindings.size());
    oceanInfo.pBindings = oceanBindings.data();
    vr = vk.vkCreateDescriptorSetLayout(device_, &oceanInfo, nullptr, &oceanSetLayout_);
    if (vr != VK_SUCCESS)
    {
        destroyVulkan();
        return FeatureResult::fail(FeatureStatus::VulkanError, "Failed creating FFT ocean layout", static_cast<int32_t>(vr));
    }

    return FeatureResult::success();
}

FeatureResult AtmosphereOceanComputeSystem::createFogPipeline(
    VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache) noexcept
{
    if (fogSetLayout_ == VK_NULL_HANDLE)
    {
        auto lr = createDescriptorLayouts(device);
        if (!lr.ok()) return lr;
    }
    VkPushConstantRange pc{ VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(FroxelFogPushConstants) };
    return createComputePipelineFromSpirv(
        device_, spirv, wordCount, fogSetLayout_, &pc, 1u, "main", cache, fogPipelineLayout_, fogPipeline_);
}

FeatureResult AtmosphereOceanComputeSystem::createCloudPipeline(
    VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache) noexcept
{
    if (cloudSetLayout_ == VK_NULL_HANDLE)
    {
        auto lr = createDescriptorLayouts(device);
        if (!lr.ok()) return lr;
    }
    VkPushConstantRange pc{ VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(VolumetricCloudPushConstants) };
    return createComputePipelineFromSpirv(
        device_, spirv, wordCount, cloudSetLayout_, &pc, 1u, "main", cache, cloudPipelineLayout_, cloudPipeline_);
}

FeatureResult AtmosphereOceanComputeSystem::createOceanPipeline(
    VkDevice device, const uint32_t * spirv, size_t wordCount, VkPipelineCache cache) noexcept
{
    if (oceanSetLayout_ == VK_NULL_HANDLE)
    {
        auto lr = createDescriptorLayouts(device);
        if (!lr.ok()) return lr;
    }
    VkPushConstantRange pc{ VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(FftOceanPushConstants) };
    return createComputePipelineFromSpirv(
        device_, spirv, wordCount, oceanSetLayout_, &pc, 1u, "main", cache, oceanPipelineLayout_, oceanPipeline_);
}

void AtmosphereOceanComputeSystem::recordFroxelFog(
    VkCommandBuffer cmd,
    VkDescriptorSet fogSet,
    VkImage scatterVolume,
    VkImage integratedVolume,
    uint32_t frameIndex,
    bool resetHistory,
    bool hasCloudShadow) const noexcept
{
    if (cmd == VK_NULL_HANDLE || fogPipeline_ == VK_NULL_HANDLE) return;

    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (vk.vkCmdBindPipeline == nullptr || vk.vkCmdBindDescriptorSets == nullptr ||
        vk.vkCmdPushConstants == nullptr || vk.vkCmdDispatch == nullptr)
    {
        return;
    }

    vk.vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, fogPipeline_);
    vk.vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, fogPipelineLayout_, 0u, 1u, &fogSet, 0u, nullptr);

    // Pass 0: Inject + temporal reprojection across all Z slices.
    FroxelFogPushConstants pc{ 0u, frameIndex, resetHistory ? 1u : 0u, hasCloudShadow ? 1u : 0u };
    vk.vkCmdPushConstants(cmd, fogPipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
    const UVec4 g = computeFroxelDispatchGroups();
    vk.vkCmdDispatch(cmd, g.x, g.y, fogConfig_.depth);

    if (scatterVolume != VK_NULL_HANDLE)
    {
        cmdImageBarrier2(
            cmd, scatterVolume, VK_IMAGE_ASPECT_COLOR_BIT, 0u, 1u,
            VK_IMAGE_LAYOUT_GENERAL, VK_IMAGE_LAYOUT_GENERAL,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT,
            &vk);
    }

    // Pass 1: Front-to-back transmittance/in-scattering prefix sum.
    pc.passMode = 1u;
    vk.vkCmdPushConstants(cmd, fogPipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
    vk.vkCmdDispatch(cmd, g.x, g.y, 1u);

    if (integratedVolume != VK_NULL_HANDLE)
    {
        cmdImageBarrier2(
            cmd, integratedVolume, VK_IMAGE_ASPECT_COLOR_BIT, 0u, 1u,
            VK_IMAGE_LAYOUT_GENERAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT | VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
    }
}

void AtmosphereOceanComputeSystem::recordVolumetricClouds(
    VkCommandBuffer cmd,
    VkDescriptorSet cloudSet,
    VkImage cloudOutput,
    VkImage cloudShadowMap,
    uint32_t frameIndex,
    bool resetHistory,
    bool bakeShadow) const noexcept
{
    if (cmd == VK_NULL_HANDLE || cloudPipeline_ == VK_NULL_HANDLE) return;

    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (vk.vkCmdBindPipeline == nullptr || vk.vkCmdBindDescriptorSets == nullptr ||
        vk.vkCmdPushConstants == nullptr || vk.vkCmdDispatch == nullptr)
    {
        return;
    }

    vk.vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, cloudPipeline_);
    vk.vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, cloudPipelineLayout_, 0u, 1u, &cloudSet, 0u, nullptr);

    VolumetricCloudPushConstants pc{};
    pc.frameIndex = frameIndex;
    pc.resetHistory = resetHistory ? 1u : 0u;
    pc.shadowSize = cloudsConfig_.shadowMapSize;

    if (bakeShadow)
    {
        pc.passMode = 1u;
        vk.vkCmdPushConstants(cmd, cloudPipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
        const UVec4 sg = computeCloudShadowDispatchGroups();
        vk.vkCmdDispatch(cmd, sg.x, sg.y, 1u);
        if (cloudShadowMap != VK_NULL_HANDLE)
        {
            cmdImageBarrier2(
                cmd, cloudShadowMap, VK_IMAGE_ASPECT_COLOR_BIT, 0u, 1u,
                VK_IMAGE_LAYOUT_GENERAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
                VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
                VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT | VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT,
                &vk);
        }
    }

    pc.passMode = 0u;
    vk.vkCmdPushConstants(cmd, cloudPipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
    const UVec4 cg = computeCloudDispatchGroups();
    vk.vkCmdDispatch(cmd, cg.x, cg.y, 1u);
    if (cloudOutput != VK_NULL_HANDLE)
    {
        cmdImageBarrier2(
            cmd, cloudOutput, VK_IMAGE_ASPECT_COLOR_BIT, 0u, 1u,
            VK_IMAGE_LAYOUT_GENERAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT | VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
    }
}

void AtmosphereOceanComputeSystem::recordOceanFftUpdate(
    VkCommandBuffer cmd,
    VkDescriptorSet oceanSet,
    VkImage displacementImage,
    VkImage normalFoamImage,
    float timeSeconds) const noexcept
{
    if (cmd == VK_NULL_HANDLE || oceanPipeline_ == VK_NULL_HANDLE) return;

    const FeatureVkDispatch & vk = activeFeatureVkDispatch();
    if (vk.vkCmdBindPipeline == nullptr || vk.vkCmdBindDescriptorSets == nullptr ||
        vk.vkCmdPushConstants == nullptr || vk.vkCmdDispatch == nullptr)
    {
        return;
    }

    vk.vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, oceanPipeline_);
    vk.vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, oceanPipelineLayout_, 0u, 1u, &oceanSet, 0u, nullptr);

    FftOceanPushConstants pc{};
    pc.resolution = oceanConfig_.resolution;
    pc.timeSeconds = timeSeconds;
    pc.patchSize = oceanConfig_.patchSizeMeters;
    pc.choppiness = oceanConfig_.choppiness;
    pc.foamThreshold = oceanConfig_.foamThreshold;
    pc.gravity = oceanConfig_.gravity;

    auto memoryBarrier = [&]() {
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

    // Pass 0: Time-evolve Phillips spectrum H(k, t)
    pc.passMode = 0u;
    vk.vkCmdPushConstants(cmd, oceanPipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
    vk.vkCmdDispatch(cmd, 1u, oceanConfig_.resolution, 1u);
    memoryBarrier();

    // Pass 1a: Horizontal FFT (one workgroup per row)
    pc.passMode = 1u;
    pc.fftAxis = 0u;
    vk.vkCmdPushConstants(cmd, oceanPipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
    vk.vkCmdDispatch(cmd, 1u, oceanConfig_.resolution, 1u);
    memoryBarrier();

    // Pass 1b: Vertical FFT (one workgroup per column)
    pc.fftAxis = 1u;
    vk.vkCmdPushConstants(cmd, oceanPipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
    vk.vkCmdDispatch(cmd, 1u, oceanConfig_.resolution, 1u);
    memoryBarrier();

    // Pass 2: Resolve displacement + Jacobian + normals + foam
    pc.passMode = 2u;
    vk.vkCmdPushConstants(cmd, oceanPipelineLayout_, VK_SHADER_STAGE_COMPUTE_BIT, 0u, sizeof(pc), &pc);
    vk.vkCmdDispatch(cmd, 1u, oceanConfig_.resolution, 1u);

    if (displacementImage != VK_NULL_HANDLE)
    {
        cmdImageBarrier2(
            cmd, displacementImage, VK_IMAGE_ASPECT_COLOR_BIT, 0u, 1u,
            VK_IMAGE_LAYOUT_GENERAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_VERTEX_SHADER_BIT | VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
    }
    if (normalFoamImage != VK_NULL_HANDLE)
    {
        cmdImageBarrier2(
            cmd, normalFoamImage, VK_IMAGE_ASPECT_COLOR_BIT, 0u, 1u,
            VK_IMAGE_LAYOUT_GENERAL, VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
            VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT, VK_ACCESS_2_SHADER_WRITE_BIT,
            VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT, VK_ACCESS_2_SHADER_READ_BIT);
    }
}

void AtmosphereOceanComputeSystem::destroyVulkan() noexcept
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
    destroyPipe(fogPipeline_, fogPipelineLayout_, fogSetLayout_);
    destroyPipe(cloudPipeline_, cloudPipelineLayout_, cloudSetLayout_);
    destroyPipe(oceanPipeline_, oceanPipelineLayout_, oceanSetLayout_);
    device_ = VK_NULL_HANDLE;
}

#endif // SWG_GL08_HAS_VULKAN

} // namespace swg::nextgen::gl08::features

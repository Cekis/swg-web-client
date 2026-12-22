# `VkPbrMaterials` (`W4-33`) Integration Note for `Gl08Core`

Exact copy-paste integration steps to wire `VkPbrMaterials` ([vk_pbr_materials.hpp](file://${SWG_NEXTGEN_SRC}/nextgen/Gl08Core/src/vk_pbr_materials.hpp), [vk_pbr_materials.cpp](file://${SWG_NEXTGEN_SRC}/nextgen/Gl08Core/src/vk_pbr_materials.cpp)) into:

1. `Gl08Core/src/gl08_core_state.hpp` (device-owned loader, SSBO, and bindless handle)
2. `Gl08Core/src/gl08_core_api.cpp` (`pbr_materials.json` SSBO upload in `api_install()`, bindless set 0 layout/binding, `api_set_pbr_material_table` ABI v2 slot 94, and `gl08_core_get_api` v1/v2 handshake)
3. `Gl08Core/graphics/shaders/swg_uber_pbr.frag` (`set = 0, binding = 3` `std430` SSBO binding matching `PbrMaterialGpuEntry`)

> **Build system note:** Both [build_gl08_core.sh](file://${SWG_NEXTGEN_SRC}/nextgen/Gl08Core/build_gl08_core.sh) (`SOURCES=(src/*.cpp rt/*.cpp features/*.cpp)`) and [CMakeLists.txt](file://${SWG_NEXTGEN_SRC}/nextgen/Gl08Core/CMakeLists.txt) (`GLOB_RECURSE src/*.cpp`) already pick up `vk_pbr_materials.cpp` automatically with zero build-file edits.

---

## 0. Current Baseline & Contract Alignment

| Component | Path | Current State |
| --- | --- | --- |
| Sidecar JSON | `${HOME}/Games/SWGClassic/remaster/w5/pbr_materials.json` | Schema v1, 14 families `0..13`, alias `plastic/armor -> 13`, 33 curated overrides, 23 tag hints, 11 pixel program rules, 13 pattern rules |
| PBR loader | `Gl08Core/src/vk_pbr_materials.{hpp,cpp}` | `PbrMaterialGpuEntry` = 64 B (`alignas(64)`), 14 entries = 896 B, `-DVK_NO_PROTOTYPES=1` safe |
| HLSL contract | `shaders_nextgen/worldfx/pbr_ggx_core_inc.hlsl` | Defines `PbrSurface` & physical clamps (`kPbrMinRough = 0.045`, `kPbrDielectricF0 = 0.04`, `anisotropy` `[-0.95, 0.95]`, `sheenRoughness` `[0.04, 1.0]`, `thinFilmIOR >= 1.01`). Does **not** hardcode family IDs `0..13` |
| Vulkan fragment shader | `Gl08Core/graphics/shaders/swg_uber_pbr.frag` | `set = 0`: binding 0 (`gBindlessTextures[]`), binding 2 (`gBindlessSamplers[]`), binding 3 (`gFrameBuffers[]`); 128 B push constants with `flagsAndBuffers.w` reserved. Does **not** yet declare `gPbrMaterialTables[]` or read family IDs `0..13`; clamps roughness lower bound to `0.04` (vs HLSL `0.045`) |
| Pipeline layout | `Gl08Core/src/gl08_core_api.cpp:712-740` | `createDefaultPipelineLayoutLocked()` currently sets `setLayoutCount = 0; pSetLayouts = nullptr;` — **must** attach `state.bindless.layout()` and bind `state.bindless.descriptorSet()` in `bindAndPrepareGraphicsDrawLocked()` before `swg_uber_pbr.frag` can read `set = 0` |
| ABI v2 | `Gl08Abi/gl08_c_abi.h:1067-1214` | `Gl08CoreApiV2` slot 94 = `set_pbr_material_table` (offset `760` x64 / `384` x86); `Gl08PbrMaterialEntry` = 88 B; `Gl08PbrMaterialTableDesc` = 24 B x64 / 20 B x86 |
| `gl08_core_api.cpp` handshake | `Gl08Core/src/gl08_core_api.cpp:3829-3981` | Currently exports v1 only (`GL08_ABI_VERSION == 1u`); rejects `requested_abi_version == 2u` |

### Key Flag & Struct Differences Between `Gl08PbrMaterialEntry` (88 B) and `PbrMaterialGpuEntry` (64 B)

| Field / Bit | `Gl08PbrMaterialEntry` (ABI v2 CPU input) | `PbrMaterialGpuEntry` (GPU SSBO `std430`) |
| --- | --- | --- |
| Size / Align | `88 B` (`#pragma pack(push, 4)` / `GL08_STATIC_ASSERT`) | `64 B`, `alignas(64)` |
| `stem_hash` (`uint64_t`) | Present (FNV-1a 64-bit, `0` = family default) | Not stored in GPU table (CPU classifier maps stem -> entry) |
| `ior`, `sss_radius_rgb[3]` | Present | Not stored in 64 B GPU entry |
| `roughnessMin`, `roughnessMax` | Not present | Row 3 offsets `52`, `56` (populated from `kPbrMinRoughness..1.0f` for ABI overrides) |
| `F0_FROM_ALBEDO` | `GL08_PBR_FLAG_F0_FROM_ALBEDO = 1u << 0` | `kPbrFlagF0FromAlbedo = 1u << 8` (in `packedMeta`) |
| `SPEC_INVERT_TO_ROUGH` | `GL08_PBR_FLAG_SPEC_INVERT_TO_ROUGH = 1u << 1` | `kPbrFlagSpecMapInvertToRoughness = 1u << 9` (in `packedMeta`) |
| `ALPHA_CUTOUT` | `GL08_PBR_FLAG_ALPHA_CUTOUT = 1u << 2` | `kPbrFlagAlphaCutout = 1u << 10` (in `packedMeta`) |
| `TWO_SIDED` | `GL08_PBR_FLAG_TWO_SIDED = 1u << 3` | Not in `packedMeta`; maps to shader push/spec flag `kFlagTwoSided = 1u << 8` |
| `HAS_SSS` / `IS_OVERRIDE` | Implicit (`sss > 0`) | `kPbrFlagHasSss = 1u << 11`, `kPbrFlagIsOverride = 1u << 12` |

---

## 1. Edit `Gl08Core/src/gl08_core_state.hpp`

### 1a. Include `vk_pbr_materials.hpp` (after line 20)

```cpp
#include "vk_bindless.hpp"
#include "vk_device.hpp"
#include "vk_features_frame_driver.hpp"
#include "vk_pbr_materials.hpp"
#include "vk_pso_cache.hpp"
```

### 1b. Add PBR state fields to `Gl08DeviceState` (after `defaultLinearSamplerBindless` at line 466)

```cpp
    // PBR material sidecar (W4-33) & GPU SSBO registered in bindless binding 3
    VkPbrMaterials pbrMaterials;
    PbrSsboBuffer pbrMaterialSsbo{};
    BindlessBufferHandle pbrMaterialSsboBindless{};
    std::string pbrMaterialSourcePath;
    std::vector<PbrMaterialGpuEntry> pbrGpuTable;
    std::unordered_map<uint64_t, uint32_t> pbrStemHashToGpuIndex; // optional ABI v2 overrides
```

### 1c. Destroy PBR SSBO in `Gl08DeviceState::shutdown()` (before `bindless.shutdown()` at line 714)

```cpp
        // Release PBR material SSBO before bindless & device shutdown
        if (pbrMaterialSsboBindless.isValid() && bindless.isInitialized())
        {
            bindless.unregisterStorageBuffer(pbrMaterialSsboBindless, deviceCtx.frameNumber());
            pbrMaterialSsboBindless = {};
        }
        if (pbrMaterialSsbo.isValid())
        {
            VkPbrMaterials::destroySsbo(base, dev, pbrMaterialSsbo);
        }
        pbrGpuTable.clear();
        pbrStemHashToGpuIndex.clear();
        pbrMaterials.clear();
```

---

## 2. Edit `Gl08Core/src/gl08_core_api.cpp`

### 2a. Add helper functions in the anonymous namespace

```cpp
PbrMaterialGpuEntry gl08PbrEntryToGpuEntry(const Gl08PbrMaterialEntry& src) noexcept
{
    PbrMaterialGpuEntry dst{};
    dst.roughness = std::clamp(src.roughness, kPbrMinRoughness, 1.0f);
    dst.metallic = std::clamp(src.metallic, 0.0f, 1.0f);
    dst.specularDielectric = std::clamp(src.f0, 0.0f, 1.0f);
    dst.anisotropy = std::clamp(src.anisotropy, -kPbrMaxAnisotropy, kPbrMaxAnisotropy);
    dst.clearCoat = std::clamp(src.coat, 0.0f, 1.0f);
    dst.clearCoatRoughness = std::clamp(src.clearcoat_roughness, kPbrMinRoughness, 1.0f);
    dst.sheen = std::clamp(src.sheen, 0.0f, 1.0f);
    dst.sheenRoughness = std::clamp(src.sheen_roughness, kPbrMinSheenRoughness, 1.0f);
    dst.thinFilmWeight = std::clamp(src.thin_film_weight, 0.0f, 1.0f);
    dst.thinFilmThicknessNm = std::max(src.thin_film_thickness_nm, 0.0f);
    dst.thinFilmIOR = std::max(src.thin_film_ior, 1.01f);
    dst.emissiveScale = std::max(src.emissive_scale, 0.0f);
    dst.sss = std::clamp(src.sss, 0.0f, 1.0f);
    dst.roughnessMin = kPbrMinRoughness;
    dst.roughnessMax = 1.0f;

    uint32_t flags = 0u;
    if ((src.flags & GL08_PBR_FLAG_F0_FROM_ALBEDO) != 0u)
        flags |= kPbrFlagF0FromAlbedo;
    if ((src.flags & GL08_PBR_FLAG_SPEC_INVERT_TO_ROUGH) != 0u)
        flags |= kPbrFlagSpecMapInvertToRoughness;
    if ((src.flags & GL08_PBR_FLAG_ALPHA_CUTOUT) != 0u)
        flags |= kPbrFlagAlphaCutout;
    if (dst.sss > 0.0f)
        flags |= kPbrFlagHasSss;

    const PbrBlendMode blend =
        (src.flags & GL08_PBR_FLAG_ALPHA_CUTOUT) != 0u
            ? PbrBlendMode::Cutout
            : PbrBlendMode::Opaque;

    dst.packedMeta = PbrMaterialGpuEntry::packMeta(src.family_id, flags, blend);
    return dst;
}

bool uploadAndBindPbrTableLocked(
    Gl08DeviceState& state,
    std::span<const PbrMaterialGpuEntry> entries,
    std::string* outError)
{
    PbrSsboBuffer nextSsbo{};
    if (!VkPbrMaterials::uploadToSsbo(
            state.deviceCtx.dispatch(),
            state.deviceCtx.physicalDevice(),
            state.deviceCtx.device(),
            entries,
            nextSsbo,
            outError))
    {
        return false;
    }

    // Retire old SSBO safely across frames in flight.
    if (state.pbrMaterialSsbo.isValid())
    {
        RetiredGpuObject retired{};
        retired.retireFrame = state.deviceCtx.frameNumber() + state.deviceCtx.framesInFlight();
        retired.buffer = state.pbrMaterialSsbo.buffer;
        retired.memory = state.pbrMaterialSsbo.memory;
        state.retiredObjects.push_back(retired);
        state.pbrMaterialSsbo = {};
    }
    state.pbrMaterialSsbo = nextSsbo;

    if (state.bindless.isInitialized())
    {
        if (state.pbrMaterialSsboBindless.isValid())
        {
            state.bindless.updateStorageBuffer(
                state.pbrMaterialSsboBindless,
                state.pbrMaterialSsbo.buffer,
                0,
                VK_WHOLE_SIZE);
        }
        else
        {
            state.pbrMaterialSsboBindless = state.bindless.registerStorageBuffer(
                state.pbrMaterialSsbo.buffer,
                0,
                VK_WHOLE_SIZE);
        }
        state.bindless.flushPendingUpdates();
    }
    return true;
}

void tryLoadDefaultPbrSidecarLocked(Gl08DeviceState& state)
{
    // Search order: env override -> beside executable/cwd -> staging default
    std::vector<std::filesystem::path> candidates;
    if (const char* envPath = std::getenv("SWG_PBR_MATERIALS_JSON"))
    {
        if (envPath[0] != '\0')
            candidates.emplace_back(envPath);
    }
    candidates.emplace_back("shaders_nextgen/pbr_materials.json");
    candidates.emplace_back("pbr_materials.json");
    candidates.emplace_back("remaster/w5/pbr_materials.json");

    std::string err;
    for (const auto& path : candidates)
    {
        std::error_code ec;
        if (!std::filesystem::is_regular_file(path, ec))
            continue;
        if (!state.pbrMaterials.loadFromFile(path, &err))
        {
            state.emitLog(1, "VkPbrMaterials load failed for '" + path.string() + "': " + err);
            continue;
        }
        std::vector<PbrMaterialGpuEntry> table;
        if (!state.pbrMaterials.buildGpuTable(table) ||
            !uploadAndBindPbrTableLocked(state, table, &err))
        {
            state.emitLog(1, "VkPbrMaterials SSBO upload failed: " + err);
            continue;
        }
        state.pbrGpuTable = std::move(table);
        state.pbrMaterialSourcePath = path.string();
        state.emitLog(
            0,
            "VkPbrMaterials loaded " + std::to_string(state.pbrMaterialSsbo.entryCount) +
                " families (" + std::to_string(state.pbrMaterialSsbo.sizeBytes) +
                " B) from " + state.pbrMaterialSourcePath +
                " | ssboBindless=" + std::to_string(state.pbrMaterialSsboBindless.index));
        return;
    }

    state.emitLog(0, "VkPbrMaterials sidecar not found; continuing with push-constant PBR defaults");
}
```

> **Note:** Add `#include <cstdlib>` and `#include <filesystem>` at the top of `gl08_core_api.cpp` if not already included.

### 2b. Attach `state.bindless.layout()` in `createDefaultPipelineLayoutLocked()` (lines 727–733)

```cpp
    VkDescriptorSetLayout setLayouts[1]{};
    uint32_t setLayoutCount = 0u;
    if (state.bindless.isInitialized() && state.bindless.layout() != VK_NULL_HANDLE)
    {
        setLayouts[0] = state.bindless.layout();
        setLayoutCount = 1u;
    }

    VkPipelineLayoutCreateInfo plci{};
    plci.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO;
    plci.setLayoutCount = setLayoutCount;
    plci.pSetLayouts = (setLayoutCount > 0u) ? setLayouts : nullptr;
    plci.pushConstantRangeCount = 1;
    plci.pPushConstantRanges = &pcRange;
```

And inside `bindAndPrepareGraphicsDrawLocked()` right after `vkCmdBindPipeline` (after line 910):

```cpp
    if (state.bindless.isInitialized() &&
        state.bindless.descriptorSet() != VK_NULL_HANDLE &&
        state.extraVk.vkCmdBindDescriptorSets)
    {
        const VkDescriptorSet bindlessSet = state.bindless.descriptorSet();
        state.extraVk.vkCmdBindDescriptorSets(
            cmd,
            VK_PIPELINE_BIND_POINT_GRAPHICS,
            state.defaultPipelineLayout,
            0u,
            1u,
            &bindlessSet,
            0u,
            nullptr);
    }
```

### 2c. Upload `pbr_materials.json` inside `api_install()` (after `createDefaultPipelineLayoutLocked(*state)` at line 1140)

```cpp
        tryLoadDefaultPbrSidecarLocked(*state);
```

### 2d. Add `api_set_pbr_material_table` (ABI v2 slot 94)

```cpp
Gl08Result GL08_CALL api_set_pbr_material_table(
    Gl08DeviceHandle device,
    const Gl08PbrMaterialTableDesc* desc)
{
    if (!checkInputStruct(desc, "Gl08PbrMaterialTableDesc"))
        return GL08_ERR_INVALID_ARG;
    if (desc->schema_version != kPbrMaterialTableSchemaVersion)
    {
        setLastError("set_pbr_material_table(): unsupported schema_version (expected 1)");
        return GL08_ERR_INVALID_ARG;
    }
    if (desc->entry_count == 0u || !desc->entries || desc->entry_count > kPbrMaxFamilyCount)
    {
        setLastError("set_pbr_material_table(): invalid entry_count or null entries");
        return GL08_ERR_INVALID_ARG;
    }

    Gl08DeviceState* state = getDevice(device);
    if (!state)
        return GL08_ERR_INVALID_ARG;

    std::lock_guard<std::mutex> lock(state->mutex);
    try
    {
        std::vector<PbrMaterialGpuEntry> table;
        table.reserve(desc->entry_count);
        std::unordered_map<uint64_t, uint32_t> stemMap;
        stemMap.reserve(desc->entry_count);

        for (uint32_t i = 0; i < desc->entry_count; ++i)
        {
            const Gl08PbrMaterialEntry& src = desc->entries[i];
            table.push_back(gl08PbrEntryToGpuEntry(src));
            if (src.stem_hash != 0u)
                stemMap[src.stem_hash] = i;
        }

        // validateGpuTable() requires entry[i].familyId() == i; keep that contract
        // strictly for contiguous family tables (0..N-1). If stem overrides are
        // supplied with non-monotonic family_id values, validate each entry individually
        // and upload directly (or split family table vs override table).
        std::string err;
        for (std::size_t i = 0; i < table.size(); ++i)
        {
            if (!VkPbrMaterials::validateGpuEntry(table[i], &err))
            {
                setLastError("set_pbr_material_table(): Entry[" + std::to_string(i) + "]: " + err);
                return GL08_ERR_INVALID_ARG;
            }
        }

        if (!uploadAndBindPbrTableLocked(*state, table, &err))
        {
            setLastError("set_pbr_material_table(): " + err);
            return GL08_ERR_INTERNAL;
        }

        state->pbrGpuTable = std::move(table);
        state->pbrStemHashToGpuIndex = std::move(stemMap);
        return GL08_OK;
    }
    catch (...)
    {
        setLastError("set_pbr_material_table(): internal exception");
        return GL08_ERR_OUT_OF_MEMORY;
    }
}
```

> **Important subtlety:** `VkPbrMaterials::validateGpuTable()` checks `table[i].familyId() == i` (see `vk_pbr_materials.cpp:1995`). For the contiguous 14-family table (`0..13`), that always holds. If an ABI v2 caller passes arbitrary `stem_hash` overrides sharing the same `family_id`, either store overrides in a separate SSBO / appended range, or relax that check for the override pass while preserving `table[i].familyId() == i` for slots `0..13`.

### 2e. Expose slot 94 in `gl08_core_get_api` (keyed strictly off `requested_abi_version`)

Per `Gl08Abi/gl08_c_abi.h:1050-1062`:
- `requested_abi_version == GL08_ABI_VERSION_1 (1u)`: populate `Gl08CoreApi` prefix only (`slots 0..88`, `struct_size = GL08_CORE_API_V1_SIZE`, `abi_version = 1u`).
- `requested_abi_version == GL08_ABI_VERSION_2 (2u)`: populate `Gl08CoreApiV2` (`slots 0..95`, `struct_size = GL08_CORE_API_V2_SIZE`, `abi_version = 2u`), setting:

```cpp
    if (requested_abi_version == GL08_ABI_VERSION_2)
    {
        auto* out_v2 = reinterpret_cast<Gl08CoreApiV2*>(out_api);
        out_v2->base.struct_size = static_cast<uint32_t>(sizeof(Gl08CoreApiV2));
        out_v2->base.abi_version = GL08_ABI_VERSION_2;
        out_v2->set_depth_bias            = &api_set_depth_bias;
        out_v2->set_clip_plane            = &api_set_clip_plane;
        out_v2->set_clip_plane_enable     = &api_set_clip_plane_enable;
        out_v2->get_primary_depth_texture = &api_get_primary_depth_texture;
        out_v2->copy_texture_region       = &api_copy_texture_region;
        out_v2->set_pbr_material_table    = &api_set_pbr_material_table;
        out_v2->set_upscaler_mode         = &api_set_upscaler_mode;
    }
```

- Never key write size off `out_api->struct_size`, because v1 callers zero-init `Gl08CoreApi` before calling `gl08_core_get_api(1u, &api)`.

---

## 3. Edit `Gl08Core/graphics/shaders/swg_uber_pbr.frag`

`swg_uber_pbr.frag` already uses `set = 0, binding = 3` for `VK_DESCRIPTOR_TYPE_STORAGE_BUFFER` (`gFrameBuffers[]`), matching `VkBindlessManager::kBindlessBindingStorageBuffers`. Aliasing the same binding with a second typed buffer array requires **zero** descriptor-set layout changes in `VkBindlessManager`:

### 3a. Add `PbrMaterialGpuEntry` mirror & flag (after line 39 & line 69)

```glsl
const uint kFlagUsePbrMaterialTable = (1u << 9); // add to SwgShaderFeatureFlag in d3d9_to_spirv_bridge.hpp

// Exact 64-byte std430 mirror of swg::nextgen::gl08::PbrMaterialGpuEntry
struct PbrMaterialGpuEntry {
    vec4  coreParams;     // offset  0: x=roughness, y=metallic, z=F0, w=anisotropy
    vec4  coatSheen;      // offset 16: x=clearCoat, y=clearCoatRoughness, z=sheen, w=sheenRoughness
    vec4  filmEmissive;   // offset 32: x=thinFilmWeight, y=thinFilmThicknessNm, z=thinFilmIOR, w=emissiveScale
    vec4  sssBoundsMeta;  // offset 48: x=sss, y=roughnessMin, z=roughnessMax, w=uintBitsToFloat(packedMeta)
};

layout(set = 0, binding = 3, std430) readonly buffer PbrMaterialTable {
    PbrMaterialGpuEntry entries[];
} gPbrMaterialTables[];
```

### 3b. Read `flagsAndBuffers.w` in `main()`

Pack `pc.flagsAndBuffers.w` as `(familyId << 24) | (pbrSsboBindlessIdx & 0x00FFFFFFu)` (with `0xFFFFFFFFu` meaning unbound):

```glsl
    const uint pbrPacked = pc.flagsAndBuffers.w;
    const bool usePbrTable =
        ((flags & kFlagUsePbrMaterialTable) != 0u) &&
        (pbrPacked != kInvalidBindlessIndex);

    float roughnessMin = 0.045; // align with pbr_ggx_core_inc.hlsl::kPbrMinRough
    float roughnessMax = 1.0;
    float clearCoat = 0.0;
    float emissiveScale = 0.0;

    if (usePbrTable)
    {
        const uint pbrSsboIdx = (pbrPacked & 0x00FFFFFFu);
        const uint familyId   = (pbrPacked >> 24u) & 0xFFu;
        const PbrMaterialGpuEntry m = gPbrMaterialTables[nonuniformEXT(pbrSsboIdx)].entries[familyId];

        roughness    = m.coreParams.x;
        metallic     = m.coreParams.y;
        specTint     = vec3(m.coreParams.z);
        clearCoat    = m.coatSheen.x;
        emissiveScale = m.filmEmissive.w;
        roughnessMin = max(m.sssBoundsMeta.y, 0.045);
        roughnessMax = clamp(m.sssBoundsMeta.z, roughnessMin, 1.0);
        roughness    = clamp(roughness, roughnessMin, roughnessMax);
    }
```

> **Note:** After editing `swg_uber_pbr.frag`, rebuild via `Gl08Core/compiled_spv/compile_all.sh` and refresh `compiled_spv/spv_manifest.json` (`swg_uber_pbr_frag.spv` hash will change). Also align line 241's fallback roughness clamp `0.04` -> `0.045` if strict parity with `kPbrMinRough` is desired.

---

## 4. Standalone `g++ -std=c++20 -Werror` Verification Results

Verified with:

```bash
GL08=${SWG_NEXTGEN_SRC}/nextgen/Gl08Core
SCRATCH=${HOME}/.gemini/antigravity/brain/0e7625b2-1a74-4c0c-860b-31a9b754e49a/scratch
g++ -std=c++20 -O2 -Wall -Wextra -Werror -Wpedantic -DVK_NO_PROTOTYPES=1 \
  -I"${GL08}/../Gl08Abi" \
  -I"${GL08}/third_party/Vulkan-Headers/include" \
  -I"${GL08}/src" \
  "${SCRATCH}/verify_pbr_contract.cpp" \
  "${GL08}/src/vk_pbr_materials.cpp" \
  -o "${SCRATCH}/verify_pbr_contract" && "${SCRATCH}/verify_pbr_contract"
```

Result: **`PASS: 285/285 checks passed`** (0 warnings, 0 errors).

| ID | Family | Roughness (range) | Metallic | F0 | Coat | Sheen | Aniso | Thin Film | Emissive | SSS | IOR |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | `default_dielectric` | `0.68` (`0.42..0.90`) | `0.00` | `0.040` | `0.00` | `0.00` | `0.00` | `0.00` | `0.0` | `0.00` | `1.500` |
| 1 | `metal` | `0.30` (`0.10..0.62`) | `0.94` | `0.040` | `0.00` | `0.00` | `0.28` | `0.00` | `0.0` | `0.00` | `2.500` |
| 2 | `sandstone` | `0.88` (`0.74..0.98`) | `0.00` | `0.045` | `0.00` | `0.08` | `0.00` | `0.00` | `0.0` | `0.00` | `1.540` |
| 3 | `stone` | `0.78` (`0.45..0.95`) | `0.00` | `0.052` | `0.00` | `0.00` | `0.00` | `0.00` | `0.0` | `0.00` | `1.600` |
| 4 | `wood` | `0.72` (`0.45..0.92`) | `0.00` | `0.040` | `0.08` | `0.00` | `0.22` | `0.00` | `0.0` | `0.00` | `1.500` |
| 5 | `fabric` | `0.89` (`0.76..0.98`) | `0.00` | `0.032` | `0.00` | `0.48` | `0.14` | `0.00` | `0.0` | `0.08` | `1.420` |
| 6 | `leather` | `0.54` (`0.34..0.78`) | `0.00` | `0.044` | `0.18` | `0.12` | `0.00` | `0.00` | `0.0` | `0.02` | `1.520` |
| 7 | `skin` | `0.46` (`0.30..0.68`) | `0.00` | `0.028` | `0.10` | `0.16` | `0.00` | `0.00` | `0.0` | `0.45` | `1.400` |
| 8 | `eye` | `0.06` (`0.045..0.14`) | `0.00` | `0.025` | `1.00` | `0.00` | `0.00` | `0.08` | `0.0` | `0.18` | `1.380` |
| 9 | `foliage` | `0.62` (`0.40..0.86`) | `0.00` | `0.036` | `0.06` | `0.14` | `0.00` | `0.00` | `0.0` | `0.38` | `1.460` |
| 10 | `water` | `0.05` (`0.045..0.16`) | `0.00` | `0.020` | `0.90` | `0.00` | `0.00` | `0.00` | `0.0` | `0.12` | `1.333` |
| 11 | `glass` | `0.06` (`0.045..0.22`) | `0.00` | `0.042` | `0.95` | `0.00` | `0.00` | `0.15` | `0.0` | `0.00` | `1.520` |
| 12 | `emissive` | `0.28` (`0.08..0.65`) | `0.00` | `0.040` | `0.00` | `0.00` | `0.00` | `0.00` | `1.8` | `0.00` | `1.450` |
| 13 | `plastic_armor` | `0.28` (`0.14..0.52`) | `0.16` | `0.048` | `0.72` | `0.00` | `0.00` | `0.10` | `0.0` | `0.00` | `1.540` |

### Summary of Contract Verification Findings
- Contiguous family IDs `0..13` (`14` entries, `896 B`) and alias `plastic/armor -> 13` load cleanly and pass `validateGpuTable()`.
- All 14 families satisfy every physical clamp/domain invariant in `pbr_ggx_core_inc.hlsl` (`kPbrMinRough = 0.045`, `kPbrDielectricF0 = 0.04`, `anisotropy` in `[-0.95, 0.95]`, `sheenRoughness` in `[0.04, 1.0]`, `thinFilmIOR >= 1.01`).
- Neither `pbr_ggx_core_inc.hlsl` nor `swg_uber_pbr.frag` currently hardcodes family IDs `0..13`; `swg_uber_pbr.frag` does not yet declare `gPbrMaterialTables[]` and clamps roughness to `0.04` (vs `0.045` in HLSL & `vk_pbr_materials.hpp`).
- `gl08_core_api.cpp` currently creates `defaultPipelineLayout` with `setLayoutCount = 0`; Step 2b above must be applied alongside the SSBO upload so `swg_uber_pbr.frag` can bind `set = 0`.
- `Gl08PbrMaterialEntry` (88 B ABI v2) → `PbrMaterialGpuEntry` (64 B GPU SSBO) flag-bit remapping passes `validateGpuTable()` for all 14 families.

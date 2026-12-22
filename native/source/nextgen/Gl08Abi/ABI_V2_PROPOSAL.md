# `gl08_c_abi.h` — ABI v2 Append-Only Proposal

> **Status:** Draft proposal (read-only review — `gl08_c_abi.h` has **not** been modified).  
> **Source baseline:** [`gl08_c_abi.h`](file://${SWG_NEXTGEN_SRC}/nextgen/Gl08Abi/gl08_c_abi.h) (`GL08_ABI_VERSION = 1u`, 1041 lines).  
> **Gap inputs:**
> - [`w2_09_gl08_v120_shim.json`](file://${HOME}/Games/SWGClassic/remaster/staging/nextgen_reports/w2_09_gl08_v120_shim.json) + [`Gl08Shim/README.md`](file://${SWG_NEXTGEN_SRC}/nextgen/Gl08Shim/README.md) + [`Gl08Shim.cpp`](file://${SWG_NEXTGEN_SRC}/nextgen/Gl08Shim/Gl08Shim.cpp) + [`Gl08GraphicsData.cpp`](file://${SWG_NEXTGEN_SRC}/nextgen/Gl08Shim/Gl08GraphicsData.cpp)
> - [`w3_21_gl08_smoke_harness.json`](file://${HOME}/Games/SWGClassic/remaster/staging/nextgen_reports/w3_21_gl08_smoke_harness.json)
> - [`w2_13_v22_and_pbr_sidecar.json`](file://${HOME}/Games/SWGClassic/remaster/staging/nextgen_reports/w2_13_v22_and_pbr_sidecar.json) + [`pbr_materials.json`](file://${HOME}/Games/SWGClassic/remaster/w5/pbr_materials.json)
> - [`vk_upscalers.hpp`](file://${SWG_NEXTGEN_SRC}/nextgen/Gl08Core/features/vk_upscalers.hpp)

---

## 1. Verified ABI v1 Baseline

Verified by compiling pure-C99 layout probes against the unmodified `gl08_c_abi.h` with `gcc` 16.2.1 (`x86_64-linux`), `x86_64-w64-mingw32-gcc` 16.2.0 (`pe-x86-64`), and `i686-w64-mingw32-gcc` 16.2.0 (`pe-i386`, under `#pragma pack(push, 8)`):

| Constant / Structure | x64 (Linux & MinGW) | x86 (Win32 MinGW) | Notes |
| :--- | ---: | ---: | :--- |
| `GL08_ABI_VERSION` | `1u` | `1u` | Exact match |
| `sizeof(void *)` | `8` | `4` | Affects pointer-bearing structs |
| `sizeof(Gl08DeviceCaps)` | **`224`** (`0xE0`) | **`224`** (`0xE0`) | Fixed-width POD; identical on x86/x64 |
| `sizeof(Gl08CoreApi)` | **`720`** (`0x2D0`) | **`364`** (`0x16C`) | 2 × `uint32_t` header (8 B) + 89 fn ptrs |

### 1.1 `Gl08DeviceCaps` v1 — All 25 Fields Verified Exact

| # | Field | Type | Offset (x86 & x64) | Size |
| ---: | :--- | :--- | ---: | ---: |
| 0 | `struct_size` | `uint32_t` | 0 | 4 |
| 1 | `vulkan_api_version` | `uint32_t` | 4 | 4 |
| 2 | `shader_capability` | `int32_t` | 8 | 4 |
| 3 | `video_memory_mb` | `int32_t` | 12 | 4 |
| 4 | `max_vertex_streams` | `int32_t` | 16 | 4 |
| 5 | `supports_mipmapped_cubemaps` | `Gl08Bool` | 20 | 4 |
| 6 | `supports_scissor_rect` | `Gl08Bool` | 24 | 4 |
| 7 | `supports_hw_cursor` | `Gl08Bool` | 28 | 4 |
| 8 | `supports_two_sided_stencil` | `Gl08Bool` | 32 | 4 |
| 9 | `supports_stream_offsets` | `Gl08Bool` | 36 | 4 |
| 10 | `supports_dynamic_textures` | `Gl08Bool` | 40 | 4 |
| 11 | `supports_antialias` | `Gl08Bool` | 44 | 4 |
| 12 | `supports_ray_query` | `Gl08Bool` | 48 | 4 |
| 13 | `supports_accel_struct` | `Gl08Bool` | 52 | 4 |
| 14 | `supports_opacity_micromap` | `Gl08Bool` | 56 | 4 |
| 15 | `supports_mesh_shaders` | `Gl08Bool` | 60 | 4 |
| 16 | `supports_bindless_descriptors` | `Gl08Bool` | 64 | 4 |
| 17 | `supports_dlss` | `Gl08Bool` | 68 | 4 |
| 18 | `supports_dlss_rr` | `Gl08Bool` | 72 | 4 |
| 19 | `supports_dlss_fg` | `Gl08Bool` | 76 | 4 |
| 20 | `supports_fsr3` | `Gl08Bool` | 80 | 4 |
| 21 | `supports_xess` | `Gl08Bool` | 84 | 4 |
| 22 | `supports_reflex` | `Gl08Bool` | 88 | 4 |
| 23 | `running_under_wine_proton` | `Gl08Bool` | 92 | 4 |
| 24 | `adapter_name[128]` | `char[128]` | 96 | 128 |
| | **End of v1** | | **224** | |

### 1.2 `Gl08CoreApi` v1 — All 91 Fields (2 Header + 89 Slots) Verified Exact

| Slot | Field | Section | Offset (x64) | Offset (x86) |
| ---: | :--- | :--- | ---: | ---: |
| — | `struct_size` | Header | 0 | 0 |
| — | `abi_version` | Header | 4 | 4 |
| 0 | `verify` | 1. Lifecycle & Device/Swapchain | 8 | 8 |
| 1 | `install` | 1. Lifecycle & Device/Swapchain | 16 | 12 |
| 2 | `remove` | 1. Lifecycle & Device/Swapchain | 24 | 16 |
| 3 | `get_caps` | 1. Lifecycle & Device/Swapchain | 32 | 20 |
| 4 | `display_mode_changed` | 1. Lifecycle & Device/Swapchain | 40 | 24 |
| 5 | `flush_resources` | 1. Lifecycle & Device/Swapchain | 48 | 28 |
| 6 | `was_device_reset` | 1. Lifecycle & Device/Swapchain | 56 | 32 |
| 7 | `register_device_callbacks` | 1. Lifecycle & Device/Swapchain | 64 | 36 |
| 8 | `resize` | 1. Lifecycle & Device/Swapchain | 72 | 40 |
| 9 | `set_windowed_mode` | 1. Lifecycle & Device/Swapchain | 80 | 44 |
| 10 | `set_gamma` | 1. Lifecycle & Device/Swapchain | 88 | 48 |
| 11 | `update_frame` | 1. Lifecycle & Device/Swapchain | 96 | 52 |
| 12 | `begin_scene` | 1. Lifecycle & Device/Swapchain | 104 | 56 |
| 13 | `end_scene` | 1. Lifecycle & Device/Swapchain | 112 | 60 |
| 14 | `present` | 1. Lifecycle & Device/Swapchain | 120 | 64 |
| 15 | `present_to_window` | 1. Lifecycle & Device/Swapchain | 128 | 68 |
| 16 | `lock_back_buffer` | 1. Lifecycle & Device/Swapchain | 136 | 72 |
| 17 | `unlock_back_buffer` | 1. Lifecycle & Device/Swapchain | 144 | 76 |
| 18 | `screenshot` | 1. Lifecycle & Device/Swapchain | 152 | 80 |
| 19 | `create_buffer` | 2. Buffers & Vertex Layouts | 160 | 84 |
| 20 | `destroy_buffer` | 2. Buffers & Vertex Layouts | 168 | 88 |
| 21 | `map_buffer` | 2. Buffers & Vertex Layouts | 176 | 92 |
| 22 | `unmap_buffer` | 2. Buffers & Vertex Layouts | 184 | 96 |
| 23 | `upload_buffer` | 2. Buffers & Vertex Layouts | 192 | 100 |
| 24 | `create_vertex_decl` | 2. Buffers & Vertex Layouts | 200 | 104 |
| 25 | `destroy_vertex_decl` | 2. Buffers & Vertex Layouts | 208 | 108 |
| 26 | `bind_vertex_decl` | 2. Buffers & Vertex Layouts | 216 | 112 |
| 27 | `bind_vertex_streams` | 2. Buffers & Vertex Layouts | 224 | 116 |
| 28 | `bind_index_buffer` | 2. Buffers & Vertex Layouts | 232 | 120 |
| 29 | `create_texture` | 3. Textures & Render Targets | 240 | 124 |
| 30 | `destroy_texture` | 3. Textures & Render Targets | 248 | 128 |
| 31 | `upload_texture` | 3. Textures & Render Targets | 256 | 132 |
| 32 | `set_render_targets` | 3. Textures & Render Targets | 264 | 136 |
| 33 | `copy_render_target_to_texture` | 3. Textures & Render Targets | 272 | 140 |
| 34 | `set_global_texture` | 3. Textures & Render Targets | 280 | 144 |
| 35 | `release_all_global_textures` | 3. Textures & Render Targets | 288 | 148 |
| 36 | `set_mouse_cursor` | 3. Textures & Render Targets | 296 | 152 |
| 37 | `show_mouse_cursor` | 3. Textures & Render Targets | 304 | 156 |
| 38 | `create_shader` | 4. Shaders & Materials | 312 | 160 |
| 39 | `destroy_shader` | 4. Shaders & Materials | 320 | 164 |
| 40 | `create_material` | 4. Shaders & Materials | 328 | 168 |
| 41 | `update_material` | 4. Shaders & Materials | 336 | 172 |
| 42 | `destroy_material` | 4. Shaders & Materials | 344 | 176 |
| 43 | `bind_material` | 4. Shaders & Materials | 352 | 180 |
| 44 | `begin_phase` | 5. Phases, State, Camera, Lights | 360 | 184 |
| 45 | `end_phase` | 5. Phases, State, Camera, Lights | 368 | 188 |
| 46 | `set_fill_mode` | 5. Phases, State, Camera, Lights | 376 | 192 |
| 47 | `set_cull_mode` | 5. Phases, State, Camera, Lights | 384 | 196 |
| 48 | `set_viewport` | 5. Phases, State, Camera, Lights | 392 | 200 |
| 49 | `set_scissor` | 5. Phases, State, Camera, Lights | 400 | 204 |
| 50 | `clear_viewport` | 5. Phases, State, Camera, Lights | 408 | 208 |
| 51 | `set_point_sprite_state` | 5. Phases, State, Camera, Lights | 416 | 212 |
| 52 | `set_camera` | 5. Phases, State, Camera, Lights | 424 | 216 |
| 53 | `set_fog` | 5. Phases, State, Camera, Lights | 432 | 220 |
| 54 | `set_object_context` | 5. Phases, State, Camera, Lights | 440 | 224 |
| 55 | `set_lights` | 5. Phases, State, Camera, Lights | 448 | 228 |
| 56 | `set_vs_user_constant` | 5. Phases, State, Camera, Lights | 456 | 232 |
| 57 | `set_ps_user_constants` | 5. Phases, State, Camera, Lights | 464 | 236 |
| 58 | `set_bloom_enabled` | 5. Phases, State, Camera, Lights | 472 | 240 |
| 59 | `set_antialias_enabled` | 5. Phases, State, Camera, Lights | 480 | 244 |
| 60 | `draw` | 6. Draw Calls | 488 | 248 |
| 61 | `draw_indexed` | 6. Draw Calls | 496 | 252 |
| 62 | `draw_indexed_instanced` | 6. Draw Calls | 504 | 256 |
| 63 | `draw_indexed_indirect` | 6. Draw Calls | 512 | 260 |
| 64 | `create_opacity_micromap` | 7. Ray Tracing | 520 | 264 |
| 65 | `destroy_opacity_micromap` | 7. Ray Tracing | 528 | 268 |
| 66 | `build_blas` | 7. Ray Tracing | 536 | 272 |
| 67 | `update_blas` | 7. Ray Tracing | 544 | 276 |
| 68 | `destroy_blas` | 7. Ray Tracing | 552 | 280 |
| 69 | `build_tlas` | 7. Ray Tracing | 560 | 284 |
| 70 | `update_tlas` | 7. Ray Tracing | 568 | 288 |
| 71 | `destroy_tlas` | 7. Ray Tracing | 576 | 292 |
| 72 | `dispatch_ray_query_pass` | 7. Ray Tracing | 584 | 296 |
| 73 | `create_denoiser` | 8. NRD Denoiser | 592 | 300 |
| 74 | `dispatch_denoiser` | 8. NRD Denoiser | 600 | 304 |
| 75 | `destroy_denoiser` | 8. NRD Denoiser | 608 | 308 |
| 76 | `create_upscaler` | 9. Upscaler & Reflex | 616 | 312 |
| 77 | `dispatch_upscaler` | 9. Upscaler & Reflex | 624 | 316 |
| 78 | `destroy_upscaler` | 9. Upscaler & Reflex | 632 | 320 |
| 79 | `reflex_sleep` | 9. Upscaler & Reflex | 640 | 324 |
| 80 | `reflex_set_marker` | 9. Upscaler & Reflex | 648 | 328 |
| 81 | `reflex_get_latency_report` | 9. Upscaler & Reflex | 656 | 332 |
| 82 | `render_graph_create` | 10. Render Graph & Profiling | 664 | 336 |
| 83 | `render_graph_destroy` | 10. Render Graph & Profiling | 672 | 340 |
| 84 | `render_graph_compile_and_execute` | 10. Render Graph & Profiling | 680 | 344 |
| 85 | `marker_set` | 10. Render Graph & Profiling | 688 | 348 |
| 86 | `marker_begin` | 10. Render Graph & Profiling | 696 | 352 |
| 87 | `marker_end` | 10. Render Graph & Profiling | 704 | 356 |
| 88 | `get_gpu_timestamps` | 10. Render Graph & Profiling | 712 | 360 |
| | **End of v1** | | **720** | **364** |

### 1.3 Other v1 POD Struct Sizes (Reference, x64 Linux)

`Gl08Vec2=8`, `Gl08Vec3=12`, `Gl08Vec4=16`, `Gl08Mat3x4=48`, `Gl08Mat4x4=64`, `Gl08Rect=16`, `Gl08SH9=144`, `Gl08InstallDesc=136`, `Gl08BufferDesc=40`, `Gl08VertexElement=16`, `Gl08VertexDeclDesc=16`, `Gl08VertexStreamBinding=24`, `Gl08TextureDesc=48`, `Gl08TextureUploadDesc=56`, `Gl08PixelRect=24`, `Gl08ShaderDesc=48`, `Gl08MaterialDesc=200`, `Gl08CameraState=304`, `Gl08FogState=24`, `Gl08ObjectContext=168`, `Gl08LightDesc=244`, `Gl08DrawIndexedInstancedDesc=24`, `Gl08OmmBuildDesc=56`, `Gl08BlasBuildDesc=88`, `Gl08TlasInstance=120`, `Gl08RayQueryDispatchDesc=48`, `Gl08DenoiserInitDesc=20`, `Gl08DenoiserDispatchDesc=88`, `Gl08UpscalerInitDesc=44`, `Gl08UpscalerDispatchDesc=96`, `Gl08ReflexLatencyReport=72`, `Gl08GpuTimestampEntry=96`.

---

## 2. Backwards-Compatibility Rules for `GL08_ABI_VERSION = 2`

Every v2 addition **must** be strictly **append-only**:

1. **Zero reordering, removal, or signature changes** to any v1 field or slot (`Gl08DeviceCaps[0..223]`, `Gl08CoreApi[0..719]` on x64 / `[0..363]` on x86).
2. **Versioned size constants** defined alongside `GL08_ABI_VERSION = 2u`:
   ```c
   #define GL08_ABI_VERSION_1       1u
   #define GL08_ABI_VERSION_2       2u
   #define GL08_ABI_VERSION         GL08_ABI_VERSION_2

   #define GL08_DEVICE_CAPS_V1_SIZE 224u
   #define GL08_DEVICE_CAPS_V2_SIZE 256u
   ```
   (And `GL08_CORE_API_V1_SIZE` = `720u` on x64 / `364u` on x86; `GL08_CORE_API_V2_SIZE` = `776u` on x64 / `392u` on x86.)
3. **Handshake rule for `gl08_core_get_api(uint32_t requested_abi_version, Gl08CoreApi * out_api)`:**
   - **Important finding from `Gl08Shim.cpp:363-364`:** v1 callers execute `memset(&s_coreApi, 0, sizeof(s_coreApi))` and do **not** pre-fill `out_api->struct_size`. A v2 `gl08_core.dll` must therefore key its write size off `requested_abi_version`, never off `out_api->struct_size`.
   - When `requested_abi_version == 1u`: write **only** the v1 prefix (slots `0..88`, `720` B x64 / `364` B x86), set `out_api->abi_version = 1u`, `out_api->struct_size = GL08_CORE_API_V1_SIZE`, and return `GL08_OK`. This preserves 100% compatibility with unmodified v1 `Gl08Shim.cpp:367` (`s_coreApi.abi_version != GL08_ABI_VERSION`) **and** v1 `gl08_smoke_test.c` (`api.struct_size == 720`).
   - When `requested_abi_version == 2u`: populate all v1 + v2 slots, set `out_api->abi_version = 2u`, `out_api->struct_size = GL08_CORE_API_V2_SIZE`, and return `GL08_OK`.
   - For any other value (`0u` or `> 2u`): return `GL08_ERR_ABI_VERSION_MISMATCH` without writing past `struct_size`/`abi_version`.
4. **Caller-sized rule for `get_caps(device, Gl08DeviceCaps * out_caps)`:**
   - Both `Gl08Shim.cpp:585-586` and `gl08_smoke_test.c:724-725` zero-init `Gl08DeviceCaps` and set `out_caps->struct_size = sizeof(Gl08DeviceCaps)` (`224` for v1) prior to calling `get_caps`.
   - If `out_caps == NULL` or `out_caps->struct_size < GL08_DEVICE_CAPS_V1_SIZE`: return `GL08_ERR_INVALID_ARG`.
   - If `out_caps->struct_size < GL08_DEVICE_CAPS_V2_SIZE`: write only the first `224` bytes and leave `out_caps->struct_size = GL08_DEVICE_CAPS_V1_SIZE`.
   - If `out_caps->struct_size >= GL08_DEVICE_CAPS_V2_SIZE`: write all `256` bytes and set `out_caps->struct_size = GL08_DEVICE_CAPS_V2_SIZE`.
5. **Graceful v2 shim -> v1 core fallback:** A v2 `gl08_r.dll` shim may optionally retry `gl08_core_get_api(1u, ...)` if `2u` returns `GL08_ERR_ABI_VERSION_MISMATCH`, leaving all v2 function pointers `NULL` and treating them as optional/cached just as `W2-09` does today.

---

## 3. Proposed Append-Only `Gl08DeviceCaps` Additions (from `W3-21`)

Appended immediately after `char adapter_name[128]` (offset `224`). Total v2 size: **`256` bytes (`0x100`)** on both x86 and x64 (zero internal or trailing padding, 64-byte aligned).

| # | Field | Type | Offset | Source / Vulkan Mapping |
| ---: | :--- | :--- | ---: | :--- |
| 25 | `pci_vendor_id` | `uint32_t` | 224 | `VkPhysicalDeviceProperties::vendorID` (e.g. `0x10DE` NVIDIA) |
| 26 | `pci_device_id` | `uint32_t` | 228 | `VkPhysicalDeviceProperties::deviceID` (e.g. `0x2704` RTX 4080) |
| 27 | `driver_version_raw` | `uint32_t` | 232 | `VkPhysicalDeviceProperties::driverVersion` (e.g. `0x9B154080` = `620.85.2.0`) |
| 28 | `has_dynamic_rendering` | `Gl08Bool` | 236 | `VK_KHR_dynamic_rendering` (or Vulkan 1.3 core) |
| 29 | `has_synchronization2` | `Gl08Bool` | 240 | `VK_KHR_synchronization2` (or Vulkan 1.3 core) |
| 30 | `has_buffer_device_address` | `Gl08Bool` | 244 | `VK_KHR_buffer_device_address` (or Vulkan 1.2 core) |
| 31 | `has_fragment_shading_rate` | `Gl08Bool` | 248 | `VK_KHR_fragment_shading_rate` |
| 32 | `has_nvx_binary_import` | `Gl08Bool` | 252 | `VK_NVX_binary_import` (DLSS / Streamline prereq) |
| | **End of v2** | | **256** | **+32 bytes over v1 (`224 -> 256`)** |

### 3.1 Coverage Check vs. All 9 `W3-21` Target Vulkan Extensions

| `W3-21` Extension | `Gl08DeviceCaps` Field | ABI Version |
| :--- | :--- | :--- |
| `VK_KHR_dynamic_rendering` | `has_dynamic_rendering` (offset 236) | v2 |
| `VK_KHR_synchronization2` | `has_synchronization2` (offset 240) | v2 |
| `VK_EXT_descriptor_indexing` | `supports_bindless_descriptors` (offset 64) | **v1 (existing)** |
| `VK_KHR_buffer_device_address` | `has_buffer_device_address` (offset 244) | v2 |
| `VK_KHR_acceleration_structure` | `supports_accel_struct` (offset 52) | **v1 (existing)** |
| `VK_KHR_ray_query` | `supports_ray_query` (offset 48) | **v1 (existing)** |
| `VK_EXT_opacity_micromap` | `supports_opacity_micromap` (offset 56) | **v1 (existing)** |
| `VK_KHR_fragment_shading_rate` | `has_fragment_shading_rate` (offset 248) | v2 |
| `VK_NVX_binary_import` | `has_nvx_binary_import` (offset 252) | v2 |

Zero duplication, 9/9 covered. Note: `GL08_DEVICE_CAPS_V2_SIZE` matches `static_assert` on both x86 and x64.

---

## 4. Proposed Supporting Pure-C POD Types for New v2 Hooks

```c
/* Append-only values for Gl08UpscalerType (existing FORCE_U32 keeps width at 32 bits) */
/*
 * GL08_UPSCALER_TSR         = 6,   // Temporal Super Resolution
 * GL08_UPSCALER_TAA         = 7,   // Built-in TAA fallback
 * GL08_UPSCALER_SPATIAL_CAS = 8,   // Built-in Spatial CAS fallback
 * GL08_UPSCALER_AUTO        = 9,   // Backend auto-select (matches vk_upscalers.hpp)
 */

#pragma pack(push, 8)

typedef enum Gl08PbrMaterialFlags
{
	GL08_PBR_FLAG_NONE                 = 0u,
	GL08_PBR_FLAG_F0_FROM_ALBEDO       = (1u << 0),
	GL08_PBR_FLAG_SPEC_INVERT_TO_ROUGH = (1u << 1),
	GL08_PBR_FLAG_ALPHA_CUTOUT         = (1u << 2),
	GL08_PBR_FLAG_TWO_SIDED            = (1u << 3)
} Gl08PbrMaterialFlags;

/* Maps directly to pbr_materials.json (schema_version = 1) / PbrSurface */
typedef struct Gl08PbrMaterialEntry
{
	uint64_t stem_hash;              /* FNV-1a 64-bit hash of lowercase stem (0 = family default) */
	uint32_t family_id;              /* 0=default_dielectric, 1..13 per pbr_materials.json */
	uint32_t flags;                  /* Gl08PbrMaterialFlags bitmask */
	float    roughness;
	float    metallic;
	float    f0;
	float    ior;
	float    sss;
	float    sss_radius_rgb[3];
	float    coat;
	float    clearcoat_roughness;
	float    sheen;
	float    sheen_roughness;
	float    anisotropy;
	float    thin_film_weight;
	float    thin_film_thickness_nm;
	float    thin_film_ior;
	float    emissive_scale;
	uint32_t _pad0;
} Gl08PbrMaterialEntry;
GL08_STATIC_ASSERT(sizeof(Gl08PbrMaterialEntry) == 88, Gl08PbrMaterialEntry_size);

typedef struct Gl08PbrMaterialTableDesc
{
	uint32_t                     struct_size;
	uint32_t                     schema_version; /* 1 for swg_nextgen_pbr_materials_sidecar */
	uint32_t                     entry_count;
	uint32_t                     _pad0;
	const Gl08PbrMaterialEntry * entries;
} Gl08PbrMaterialTableDesc;
/* sizeof: 24 on x64, 20 on x86 (pointer-bearing, matches Gl08VertexDeclDesc convention) */

typedef enum Gl08UpscalerModeFlags
{
	GL08_UPSCALER_MODE_NONE              = 0u,
	GL08_UPSCALER_MODE_HDR_INPUT         = (1u << 0),
	GL08_UPSCALER_MODE_REVERSE_Z         = (1u << 1),
	GL08_UPSCALER_MODE_AUTO_EXPOSURE     = (1u << 2),
	GL08_UPSCALER_MODE_ENABLE_SHARPENING = (1u << 3),
	GL08_UPSCALER_MODE_ENABLE_FRAME_GEN  = (1u << 4)
} Gl08UpscalerModeFlags;

typedef struct Gl08UpscalerModeDesc
{
	uint32_t            struct_size;
	Gl08UpscalerType    type;        /* GL08_UPSCALER_NONE..AUTO */
	Gl08UpscalerQuality quality;     /* GL08_QUALITY_NATIVE_AA..ULTRA_PERF */
	uint32_t            flags;       /* Gl08UpscalerModeFlags bitmask */
	uint32_t            output_width;
	uint32_t            output_height;
	float               sharpness;   /* [0..1] */
	uint32_t            _pad0;
} Gl08UpscalerModeDesc;
GL08_STATIC_ASSERT(sizeof(Gl08UpscalerModeDesc) == 32, Gl08UpscalerModeDesc_size);

/* Tracked in Gl08GraphicsData.cpp:1155 & Gl08Shim/README.md:96 */
typedef struct Gl08TextureCopyRegionDesc
{
	uint32_t struct_size;
	uint32_t src_mip_level;
	uint32_t src_array_layer_or_face;
	int32_t  src_x;
	int32_t  src_y;
	int32_t  src_z;
	uint32_t src_width;
	uint32_t src_height;
	uint32_t src_depth;
	uint32_t dst_mip_level;
	uint32_t dst_array_layer_or_face;
	int32_t  dst_x;
	int32_t  dst_y;
	int32_t  dst_z;
	uint32_t dst_width;
	uint32_t dst_height;
	uint32_t dst_depth;
	Gl08Bool filter_linear;          /* 0 = nearest, 1 = linear blit */
} Gl08TextureCopyRegionDesc;
GL08_STATIC_ASSERT(sizeof(Gl08TextureCopyRegionDesc) == 72, Gl08TextureCopyRegionDesc_size);

#pragma pack(pop)
```

---

## 5. Proposed Append-Only `Gl08CoreApi` Vtable Slots

Appended immediately after slot 88 (`get_gpu_timestamps`). Total v2 size: **`776` bytes (`0x308`)** on x64 / **`392` bytes (`0x188`)** on x86 (96 function pointers + 2 × `uint32_t` header).

| Slot | Field | Origin | Signature | Offset (x64) | Offset (x86) |
| ---: | :--- | :--- | :--- | ---: | ---: |
| 89 | `set_depth_bias` | `W2-09` (`setDepthBias`) | `void (GL08_CALL *)(Gl08DeviceHandle device, float bias, float slope_scale_bias)` | 720 | 364 |
| 90 | `set_clip_plane` | `W2-09` (`setClipPlane`) | `void (GL08_CALL *)(Gl08DeviceHandle device, int32_t index, const float plane[4])` | 728 | 368 |
| 91 | `set_clip_plane_enable` | `W2-09` (`setClipPlaneEnable`) | `void (GL08_CALL *)(Gl08DeviceHandle device, uint32_t mask)` | 736 | 372 |
| 92 | `get_primary_depth_texture` | `W2-09` (`getPrimaryDepthTexture`) | `Gl08TextureHandle (GL08_CALL *)(Gl08DeviceHandle device)` | 744 | 376 |
| 93 | `copy_texture_region` | `W2-09` (`Gl08GraphicsData.cpp:1155`, bonus) | `Gl08Result (GL08_CALL *)(Gl08DeviceHandle device, Gl08TextureHandle src_tex, Gl08TextureHandle dst_tex, const Gl08TextureCopyRegionDesc * region)` | 752 | 380 |
| 94 | `set_pbr_material_table` | NextGen PBR hook (`pbr_materials.json`) | `Gl08Result (GL08_CALL *)(Gl08DeviceHandle device, const Gl08PbrMaterialTableDesc * desc)` | 760 | 384 |
| 95 | `set_upscaler_mode` | NextGen upscaler hook (`vk_upscalers.hpp`) | `Gl08Result (GL08_CALL *)(Gl08DeviceHandle device, const Gl08UpscalerModeDesc * desc)` | 768 | 388 |
| | **End of v2** | | | **776** | **392** |

### Design Notes for Each New Slot

1. **`set_depth_bias(device, bias, slope_scale_bias)`:** Maps directly to dynamic `vkCmdSetDepthBias(cmd, bias, 0.0f, slope_scale_bias)` + `vkCmdSetDepthBiasEnable` (replacing local caching at `Gl08Shim.cpp:1561`).
2. **`set_clip_plane(device, index, plane[4])` & `set_clip_plane_enable(device, mask)`:** Preserves SWG's 6 user clip planes (`[0..5]`, `mask` bits `0..5`) for water reflection/refraction and portal clipping; core uploads them into the per-frame camera/scene UBO or SPIR-V `ClipDistance` array (replacing local caching at `Gl08Shim.cpp:1568-1579`).
3. **`get_primary_depth_texture(device)`:** Intentionally returns **`Gl08TextureHandle`** (64-bit opaque handle), **never** a C++ `Texture *`, preserving the strict pure-C ABI firewall. Returns `GL08_INVALID_HANDLE` before install or if no primary depth buffer exists. `Gl08Shim` maps the returned handle back to a cached SWG `Texture *` wrapper.
4. **`copy_texture_region(device, src_tex, dst_tex, region)`:** Optional bonus slot directly addressing the gap noted in `Gl08GraphicsData.cpp:1155` and `Gl08Shim/README.md:96` (`Gl08TextureData::copyFrom`). Core maps equal-size same-format copies to `vkCmdCopyImage` and scaled/filtered copies to `vkCmdBlitImage`.
5. **`set_pbr_material_table(device, desc)`:** Uploads a flat, parsed sidecar table (from `pbr_materials.json`, 13 families + `default_dielectric` fallback) to `gl08_core.dll` so zero JSON parsing or `.sht` mutation is required across the ABI boundary. Passing `desc == NULL` or `entry_count == 0` resets core to `default_dielectric` defaults. Core copies the entries synchronously during the call; caller retains ownership of `desc->entries`.
6. **`set_upscaler_mode(device, desc)`:** High-level runtime toggle complementing the low-level v1 `create_upscaler` / `dispatch_upscaler` / `destroy_upscaler` slots (slots `76..78`). Lets the shim / config layer (`NextGenConfig`) switch backend, quality preset, HDR/reverse-Z/auto-exposure/frame-gen flags, and sharpening without manually managing `Gl08UpscalerHandle` lifetimes; core owns fallback resolution (`requested -> TAA -> SpatialCAS` per `vk_upscalers.hpp`).

---

## 6. Verification Summary

- Proposed v2 structs and append-only wrapper layouts (`Gl08DeviceCapsV2`, `Gl08CoreApiV2`, `Gl08PbrMaterialEntry`, `Gl08PbrMaterialTableDesc`, `Gl08UpscalerModeDesc`, `Gl08TextureCopyRegionDesc`) were compile-checked with `-std=c99 -Wall -Wextra -Werror` against the **unmodified** `gl08_c_abi.h` using:
  - `gcc` 16.2.1 (`x86_64-linux`): **PASS** (`sizeof(Gl08DeviceCapsV2)=256`, `sizeof(Gl08CoreApiV2)=776`)
  - `x86_64-w64-mingw32-gcc` 16.2.0 (`pe-x86-64`): **PASS** (`sizeof(Gl08DeviceCapsV2)=256`, `sizeof(Gl08CoreApiV2)=776`)
  - `i686-w64-mingw32-gcc` 16.2.0 (`pe-i386`): **PASS** (`sizeof(Gl08DeviceCapsV2)=256`, `sizeof(Gl08CoreApiV2)=392`)
- **Files untouched:** `gl08_c_abi.h`, all `Gl08Core/` / `Gl08Shim/` / `Gl08SmokeTest/` sources, `user.cfg`, and `SwgClient_r.exe`.

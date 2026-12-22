/* ==========================================================================
 *
 * test_gl08_abi_v1_layout.c
 *
 * Permanent pure-C99 ABI v1 layout regression test for gl08_c_abi.h.
 *
 * Guards against accidental ABI drift across x64 (LP64 / LLP64) and x86
 * (ILP32 / Win32) toolchains by enforcing BOTH compile-time static asserts
 * and runtime checks with explicit diagnostics for:
 *   - GL08_ABI_VERSION == 1
 *   - Fixed-width scalar, handle, and enum sizes
 *   - sizeof(Gl08CoreApi) == 720 (x64) / 364 (x86)
 *   - Exact offsetof for header fields and ALL 89 function pointer slots
 *   - sizeof(Gl08DeviceCaps) == 224 (both x64 and x86) + all 25 fields
 *   - Exact sizeof / key offsetof for cross-boundary POD structures
 *
 * Build & run examples:
 *   gcc -std=c99 -Wall -Wextra -Werror test_gl08_abi_v1_layout.c -o test_gl08_abi_v1_layout
 *   x86_64-w64-mingw32-gcc -std=c99 -Wall -Wextra -Werror test_gl08_abi_v1_layout.c -o test_x64.exe
 *   i686-w64-mingw32-gcc -std=c99 -Wall -Wextra -Werror test_gl08_abi_v1_layout.c -o test_x86.exe
 *
 * ========================================================================== */

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

#include "../gl08_c_abi.h"

/* --------------------------------------------------------------------------
 * Target Architecture Detection
 * -------------------------------------------------------------------------- */

#if defined(_WIN64) || defined(__x86_64__) || defined(__aarch64__) || defined(__LP64__) || defined(_M_X64) || defined(_M_ARM64)
#  define GL08_TEST_PTR_SIZE       8u
#  define GL08_TEST_CORE_API_SIZE  720u
#  define GL08_TEST_ARCH_NAME      "x64"
#elif defined(_WIN32) || defined(__i386__) || defined(__ILP32__) || defined(_M_IX86)
#  define GL08_TEST_PTR_SIZE       4u
#  define GL08_TEST_CORE_API_SIZE  364u
#  define GL08_TEST_ARCH_NAME      "x86"
#else
#  error "Unsupported target architecture for test_gl08_abi_v1_layout.c"
#endif

#define GL08_TEST_CORE_API_SLOTS   89u
#define GL08_TEST_CORE_API_HDR     8u
#define GL08_TEST_DEVICE_CAPS_SIZE 224u

#define GL08_TEST_SLOT_OFFSET(idx) \
	(GL08_TEST_CORE_API_HDR + ((size_t)(idx) * GL08_TEST_PTR_SIZE))

/* --------------------------------------------------------------------------
 * Compile-Time Assertions (file scope to avoid -Wunused-local-typedefs)
 * -------------------------------------------------------------------------- */

/* ABI version & fundamental sizes */
GL08_STATIC_ASSERT(GL08_ABI_VERSION == 1u, abi_version_v1);
GL08_STATIC_ASSERT(sizeof(void *) == GL08_TEST_PTR_SIZE, ptr_size_matches_arch);
GL08_STATIC_ASSERT(sizeof(Gl08Bool) == 4u, bool_size_4);
GL08_STATIC_ASSERT(GL08_TEST_CORE_API_HDR + GL08_TEST_CORE_API_SLOTS * 8u == 720u, core_api_x64_formula);
GL08_STATIC_ASSERT(GL08_TEST_CORE_API_HDR + GL08_TEST_CORE_API_SLOTS * 4u == 364u, core_api_x86_formula);

/* Opaque handles (always 64-bit) */
GL08_STATIC_ASSERT(sizeof(Gl08DeviceHandle) == 8u, handle_device_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08BufferHandle) == 8u, handle_buffer_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08TextureHandle) == 8u, handle_texture_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08VertexDeclHandle) == 8u, handle_vertex_decl_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08ShaderHandle) == 8u, handle_shader_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08MaterialHandle) == 8u, handle_material_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08BlasHandle) == 8u, handle_blas_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08TlasHandle) == 8u, handle_tlas_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08OmmHandle) == 8u, handle_omm_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08DenoiserHandle) == 8u, handle_denoiser_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08UpscalerHandle) == 8u, handle_upscaler_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08RenderGraphHandle) == 8u, handle_render_graph_size_8);

/* Enumerations (all forced to 32-bit width) */
GL08_STATIC_ASSERT(sizeof(Gl08Result) == 4u, enum_result_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08FillMode) == 4u, enum_fill_mode_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08CullMode) == 4u, enum_cull_mode_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08PrimitiveTopology) == 4u, enum_topo_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08BufferType) == 4u, enum_buffer_type_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08IndexFormat) == 4u, enum_index_fmt_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08TextureFormat) == 4u, enum_tex_fmt_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08TextureDimension) == 4u, enum_tex_dim_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08CubeFace) == 4u, enum_cube_face_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08ShaderStage) == 4u, enum_shader_stage_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08ShaderBytecodeKind) == 4u, enum_bytecode_kind_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08RenderPhase) == 4u, enum_render_phase_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08LightType) == 4u, enum_light_type_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08ScreenshotFormat) == 4u, enum_screenshot_fmt_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08DenoiserAlgorithm) == 4u, enum_denoiser_alg_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08UpscalerType) == 4u, enum_upscaler_type_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08UpscalerQuality) == 4u, enum_upscaler_quality_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08ReflexMarker) == 4u, enum_reflex_marker_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08OmmFormat) == 4u, enum_omm_format_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08VertexSemantic) == 4u, enum_vertex_sem_size_4);
GL08_STATIC_ASSERT(sizeof(Gl08VertexAttribFormat) == 4u, enum_vertex_attrib_fmt_size_4);

/* Gl08CoreApi size, header, and all 89 function pointer slots */
GL08_STATIC_ASSERT(sizeof(Gl08CoreApi) == GL08_TEST_CORE_API_SIZE, core_api_size);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, struct_size) == 0u, core_api_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, abi_version) == 4u, core_api_abi_version_off);

#define GL08_CORE_API_SLOT_LIST(X) \
	/* 1. Lifecycle & Device/Swapchain (0..18) */ \
	X( 0, verify) \
	X( 1, install) \
	X( 2, remove) \
	X( 3, get_caps) \
	X( 4, display_mode_changed) \
	X( 5, flush_resources) \
	X( 6, was_device_reset) \
	X( 7, register_device_callbacks) \
	X( 8, resize) \
	X( 9, set_windowed_mode) \
	X(10, set_gamma) \
	X(11, update_frame) \
	X(12, begin_scene) \
	X(13, end_scene) \
	X(14, present) \
	X(15, present_to_window) \
	X(16, lock_back_buffer) \
	X(17, unlock_back_buffer) \
	X(18, screenshot) \
	/* 2. Static & Dynamic Vertex / Index / Storage Buffers (19..28) */ \
	X(19, create_buffer) \
	X(20, destroy_buffer) \
	X(21, map_buffer) \
	X(22, unmap_buffer) \
	X(23, upload_buffer) \
	X(24, create_vertex_decl) \
	X(25, destroy_vertex_decl) \
	X(26, bind_vertex_decl) \
	X(27, bind_vertex_streams) \
	X(28, bind_index_buffer) \
	/* 3. Textures, Cubemaps, Volume Textures & Render Targets (29..37) */ \
	X(29, create_texture) \
	X(30, destroy_texture) \
	X(31, upload_texture) \
	X(32, set_render_targets) \
	X(33, copy_render_target_to_texture) \
	X(34, set_global_texture) \
	X(35, release_all_global_textures) \
	X(36, set_mouse_cursor) \
	X(37, show_mouse_cursor) \
	/* 4. Shaders & PBR / CSHD Materials (38..43) */ \
	X(38, create_shader) \
	X(39, destroy_shader) \
	X(40, create_material) \
	X(41, update_material) \
	X(42, destroy_material) \
	X(43, bind_material) \
	/* 5. Render Phases, Raster State, Camera, Object Context & Lights (44..59) */ \
	X(44, begin_phase) \
	X(45, end_phase) \
	X(46, set_fill_mode) \
	X(47, set_cull_mode) \
	X(48, set_viewport) \
	X(49, set_scissor) \
	X(50, clear_viewport) \
	X(51, set_point_sprite_state) \
	X(52, set_camera) \
	X(53, set_fog) \
	X(54, set_object_context) \
	X(55, set_lights) \
	X(56, set_vs_user_constant) \
	X(57, set_ps_user_constants) \
	X(58, set_bloom_enabled) \
	X(59, set_antialias_enabled) \
	/* 6. Draw Calls (60..63) */ \
	X(60, draw) \
	X(61, draw_indexed) \
	X(62, draw_indexed_instanced) \
	X(63, draw_indexed_indirect) \
	/* 7. Ray Tracing: BLAS / TLAS / VK_KHR_ray_query / VK_EXT_opacity_micromap (64..72) */ \
	X(64, create_opacity_micromap) \
	X(65, destroy_opacity_micromap) \
	X(66, build_blas) \
	X(67, update_blas) \
	X(68, destroy_blas) \
	X(69, build_tlas) \
	X(70, update_tlas) \
	X(71, destroy_tlas) \
	X(72, dispatch_ray_query_pass) \
	/* 8. NRD Real-Time Denoiser (73..75) */ \
	X(73, create_denoiser) \
	X(74, dispatch_denoiser) \
	X(75, destroy_denoiser) \
	/* 9. DLSS / FSR3 / XeSS & NVIDIA Reflex (76..81) */ \
	X(76, create_upscaler) \
	X(77, dispatch_upscaler) \
	X(78, destroy_upscaler) \
	X(79, reflex_sleep) \
	X(80, reflex_set_marker) \
	X(81, reflex_get_latency_report) \
	/* 10. Render Graph & GPU Timestamp Profiling / Debug Markers (82..88) */ \
	X(82, render_graph_create) \
	X(83, render_graph_destroy) \
	X(84, render_graph_compile_and_execute) \
	X(85, marker_set) \
	X(86, marker_begin) \
	X(87, marker_end) \
	X(88, get_gpu_timestamps)

#define GL08_STATIC_ASSERT_CORE_SLOT(idx, field) \
	GL08_STATIC_ASSERT(offsetof(Gl08CoreApi, field) == GL08_TEST_SLOT_OFFSET(idx), core_api_slot_##idx##_##field);

GL08_CORE_API_SLOT_LIST(GL08_STATIC_ASSERT_CORE_SLOT)
#undef GL08_STATIC_ASSERT_CORE_SLOT

GL08_STATIC_ASSERT(
	offsetof(Gl08CoreApi, get_gpu_timestamps) + GL08_TEST_PTR_SIZE == sizeof(Gl08CoreApi),
	core_api_no_trailing_padding);

/* Gl08DeviceCaps size (224 on both x64 and x86) and all 25 fields */
GL08_STATIC_ASSERT(sizeof(Gl08DeviceCaps) == GL08_TEST_DEVICE_CAPS_SIZE, device_caps_size_224);

#define GL08_DEVICE_CAPS_FIELD_LIST(X) \
	X(struct_size,                   0u) \
	X(vulkan_api_version,            4u) \
	X(shader_capability,             8u) \
	X(video_memory_mb,              12u) \
	X(max_vertex_streams,           16u) \
	X(supports_mipmapped_cubemaps,  20u) \
	X(supports_scissor_rect,        24u) \
	X(supports_hw_cursor,           28u) \
	X(supports_two_sided_stencil,   32u) \
	X(supports_stream_offsets,      36u) \
	X(supports_dynamic_textures,    40u) \
	X(supports_antialias,           44u) \
	X(supports_ray_query,           48u) \
	X(supports_accel_struct,        52u) \
	X(supports_opacity_micromap,    56u) \
	X(supports_mesh_shaders,        60u) \
	X(supports_bindless_descriptors,64u) \
	X(supports_dlss,                68u) \
	X(supports_dlss_rr,             72u) \
	X(supports_dlss_fg,             76u) \
	X(supports_fsr3,                80u) \
	X(supports_xess,                84u) \
	X(supports_reflex,              88u) \
	X(running_under_wine_proton,    92u) \
	X(adapter_name,                 96u)

#define GL08_STATIC_ASSERT_CAPS_FIELD(field, off) \
	GL08_STATIC_ASSERT(offsetof(Gl08DeviceCaps, field) == (off), device_caps_off_##field);

GL08_DEVICE_CAPS_FIELD_LIST(GL08_STATIC_ASSERT_CAPS_FIELD)
#undef GL08_STATIC_ASSERT_CAPS_FIELD

GL08_STATIC_ASSERT(
	offsetof(Gl08DeviceCaps, adapter_name) + 128u == sizeof(Gl08DeviceCaps),
	device_caps_adapter_name_ends_struct);

/* Core POD math & cross-boundary struct sizes */
GL08_STATIC_ASSERT(sizeof(Gl08Vec2) == 8u, vec2_size_8);
GL08_STATIC_ASSERT(sizeof(Gl08Vec3) == 12u, vec3_size_12);
GL08_STATIC_ASSERT(sizeof(Gl08Vec4) == 16u, vec4_size_16);
GL08_STATIC_ASSERT(sizeof(Gl08Mat3x4) == 48u, mat3x4_size_48);
GL08_STATIC_ASSERT(sizeof(Gl08Mat4x4) == 64u, mat4x4_size_64);
GL08_STATIC_ASSERT(sizeof(Gl08Rect) == 16u, rect_size_16);
GL08_STATIC_ASSERT(sizeof(Gl08SH9) == 144u, sh9_size_144);
GL08_STATIC_ASSERT(sizeof(Gl08VertexElement) == 16u, vertex_element_size_16);
GL08_STATIC_ASSERT(sizeof(Gl08VertexStreamBinding) == 24u, vertex_stream_binding_size_24);
GL08_STATIC_ASSERT(sizeof(Gl08FogState) == 24u, fog_state_size_24);
GL08_STATIC_ASSERT(sizeof(Gl08DrawIndexedInstancedDesc) == 24u, draw_indexed_inst_size_24);
GL08_STATIC_ASSERT(sizeof(Gl08TlasInstance) == 120u, tlas_instance_size_120);

/* Pointer-free descriptor structs (invariant between x64 and x86) */
GL08_STATIC_ASSERT(sizeof(Gl08CameraState) == 304u, camera_state_size_304);
GL08_STATIC_ASSERT(sizeof(Gl08ObjectContext) == 168u, object_context_size_168);
GL08_STATIC_ASSERT(sizeof(Gl08LightDesc) == 244u, light_desc_size_244);
GL08_STATIC_ASSERT(sizeof(Gl08RayQueryDispatchDesc) == 48u, ray_query_dispatch_size_48);
GL08_STATIC_ASSERT(sizeof(Gl08DenoiserInitDesc) == 20u, denoiser_init_size_20);
GL08_STATIC_ASSERT(sizeof(Gl08DenoiserDispatchDesc) == 88u, denoiser_dispatch_size_88);
GL08_STATIC_ASSERT(sizeof(Gl08UpscalerInitDesc) == 44u, upscaler_init_size_44);
GL08_STATIC_ASSERT(sizeof(Gl08UpscalerDispatchDesc) == 96u, upscaler_dispatch_size_96);
GL08_STATIC_ASSERT(sizeof(Gl08ReflexLatencyReport) == 72u, reflex_latency_report_size_72);
GL08_STATIC_ASSERT(sizeof(Gl08GpuTimestampEntry) == 96u, gpu_timestamp_entry_size_96);

/* Pointer-containing descriptor structs (arch-specific sizes) */
#if GL08_TEST_PTR_SIZE == 8u
GL08_STATIC_ASSERT(sizeof(Gl08InstallDesc) == 136u, install_desc_size_x64);
GL08_STATIC_ASSERT(sizeof(Gl08BufferDesc) == 40u, buffer_desc_size_x64);
GL08_STATIC_ASSERT(sizeof(Gl08VertexDeclDesc) == 16u, vertex_decl_desc_size_x64);
GL08_STATIC_ASSERT(sizeof(Gl08TextureDesc) == 48u, texture_desc_size_x64);
GL08_STATIC_ASSERT(sizeof(Gl08TextureUploadDesc) == 56u, texture_upload_desc_size_x64);
GL08_STATIC_ASSERT(sizeof(Gl08PixelRect) == 24u, pixel_rect_size_x64);
GL08_STATIC_ASSERT(sizeof(Gl08ShaderDesc) == 48u, shader_desc_size_x64);
GL08_STATIC_ASSERT(sizeof(Gl08MaterialDesc) == 200u, material_desc_size_x64);
GL08_STATIC_ASSERT(sizeof(Gl08OmmBuildDesc) == 56u, omm_build_desc_size_x64);
GL08_STATIC_ASSERT(sizeof(Gl08BlasBuildDesc) == 88u, blas_build_desc_size_x64);
#else
GL08_STATIC_ASSERT(sizeof(Gl08InstallDesc) == 120u, install_desc_size_x86);
GL08_STATIC_ASSERT(sizeof(Gl08BufferDesc) == 32u, buffer_desc_size_x86);
GL08_STATIC_ASSERT(sizeof(Gl08VertexDeclDesc) == 12u, vertex_decl_desc_size_x86);
GL08_STATIC_ASSERT(sizeof(Gl08TextureDesc) == 40u, texture_desc_size_x86);
GL08_STATIC_ASSERT(sizeof(Gl08TextureUploadDesc) == 52u, texture_upload_desc_size_x86);
GL08_STATIC_ASSERT(sizeof(Gl08PixelRect) == 20u, pixel_rect_size_x86);
GL08_STATIC_ASSERT(sizeof(Gl08ShaderDesc) == 40u, shader_desc_size_x86);
GL08_STATIC_ASSERT(sizeof(Gl08MaterialDesc) == 200u, material_desc_size_x86);
GL08_STATIC_ASSERT(sizeof(Gl08OmmBuildDesc) == 36u, omm_build_desc_size_x86);
GL08_STATIC_ASSERT(sizeof(Gl08BlasBuildDesc) == 88u, blas_build_desc_size_x86);
#endif

/* Key field offsets across major cross-boundary structs */
GL08_STATIC_ASSERT(offsetof(Gl08InstallDesc, struct_size) == 0u, install_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08InstallDesc, abi_version) == 4u, install_abi_version_off);
GL08_STATIC_ASSERT(offsetof(Gl08InstallDesc, native_hwnd) == 8u, install_native_hwnd_off);
GL08_STATIC_ASSERT(offsetof(Gl08InstallDesc, native_hinstance) == 16u, install_native_hinstance_off);
GL08_STATIC_ASSERT(offsetof(Gl08InstallDesc, on_windowed_changed) == 104u, install_cb_windowed_off);
GL08_STATIC_ASSERT(offsetof(Gl08InstallDesc, on_log_user_data) == 104u + 3u * GL08_TEST_PTR_SIZE, install_cb_log_user_data_off);

GL08_STATIC_ASSERT(offsetof(Gl08MaterialDesc, struct_size) == 0u, material_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08MaterialDesc, material_hash) == 8u, material_hash_off);
GL08_STATIC_ASSERT(offsetof(Gl08MaterialDesc, domain_flags) == 16u, material_domain_flags_off);
GL08_STATIC_ASSERT(offsetof(Gl08MaterialDesc, vertex_shader) == 24u, material_vs_off);
GL08_STATIC_ASSERT(offsetof(Gl08MaterialDesc, base_color_factor) == 88u, material_base_color_off);
GL08_STATIC_ASSERT(offsetof(Gl08MaterialDesc, shader_template_path) == 192u, material_sht_path_off);

GL08_STATIC_ASSERT(offsetof(Gl08CameraState, struct_size) == 0u, camera_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08CameraState, world_to_camera) == 8u, camera_w2c_off);
GL08_STATIC_ASSERT(offsetof(Gl08CameraState, projection) == 104u, camera_proj_off);
GL08_STATIC_ASSERT(offsetof(Gl08CameraState, camera_cut) == 296u, camera_cut_off);

GL08_STATIC_ASSERT(offsetof(Gl08ObjectContext, struct_size) == 0u, objctx_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08ObjectContext, instance_id) == 8u, objctx_instance_id_off);
GL08_STATIC_ASSERT(offsetof(Gl08ObjectContext, obj_to_world) == 24u, objctx_o2w_off);
GL08_STATIC_ASSERT(offsetof(Gl08ObjectContext, object_flags) == 164u, objctx_flags_off);

GL08_STATIC_ASSERT(offsetof(Gl08LightDesc, struct_size) == 0u, light_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08LightDesc, type) == 4u, light_type_off);
GL08_STATIC_ASSERT(offsetof(Gl08LightDesc, ambient_sh) == 100u, light_ambient_sh_off);

GL08_STATIC_ASSERT(offsetof(Gl08TlasInstance, transform) == 0u, tlas_transform_off);
GL08_STATIC_ASSERT(offsetof(Gl08TlasInstance, prev_transform) == 48u, tlas_prev_transform_off);
GL08_STATIC_ASSERT(offsetof(Gl08TlasInstance, instance_custom_index) == 96u, tlas_custom_idx_off);
GL08_STATIC_ASSERT(offsetof(Gl08TlasInstance, blas) == 112u, tlas_blas_off);

GL08_STATIC_ASSERT(offsetof(Gl08VertexStreamBinding, buffer) == 0u, vsb_buffer_off);
GL08_STATIC_ASSERT(offsetof(Gl08VertexStreamBinding, byte_offset) == 8u, vsb_offset_off);
GL08_STATIC_ASSERT(offsetof(Gl08VertexStreamBinding, stride_bytes) == 16u, vsb_stride_off);

GL08_STATIC_ASSERT(offsetof(Gl08ReflexLatencyReport, frame_id) == 8u, reflex_frame_id_off);
GL08_STATIC_ASSERT(offsetof(Gl08ReflexLatencyReport, gpu_render_time_us) == 64u, reflex_gpu_time_off);

GL08_STATIC_ASSERT(offsetof(Gl08GpuTimestampEntry, name) == 0u, ts_name_off);
GL08_STATIC_ASSERT(offsetof(Gl08GpuTimestampEntry, phase) == 64u, ts_phase_off);
GL08_STATIC_ASSERT(offsetof(Gl08GpuTimestampEntry, duration_ms) == 72u, ts_duration_off);
GL08_STATIC_ASSERT(offsetof(Gl08GpuTimestampEntry, start_ticks) == 80u, ts_start_off);
GL08_STATIC_ASSERT(offsetof(Gl08GpuTimestampEntry, end_ticks) == 88u, ts_end_off);

/* --------------------------------------------------------------------------
 * ABI v2 Append-Only Compile-Time Assertions
 * -------------------------------------------------------------------------- */

#if GL08_TEST_PTR_SIZE == 8u
#  define GL08_TEST_CORE_API_V2_SIZE      776u
#  define GL08_TEST_PBR_TABLE_DESC_SIZE    24u
#else
#  define GL08_TEST_CORE_API_V2_SIZE      392u
#  define GL08_TEST_PBR_TABLE_DESC_SIZE    20u
#endif

#define GL08_TEST_CORE_API_V2_NEW_SLOTS    7u
#define GL08_TEST_CORE_API_V2_TOTAL_SLOTS 96u
#define GL08_TEST_DEVICE_CAPS_V2_SIZE    256u

/* Version & size macros */
GL08_STATIC_ASSERT(GL08_ABI_VERSION_1 == 1u, abi_version_1_const);
GL08_STATIC_ASSERT(GL08_ABI_VERSION_2 == 2u, abi_version_2_const);
GL08_STATIC_ASSERT(GL08_ABI_VERSION == GL08_ABI_VERSION_1, abi_version_stays_v1_compat);
GL08_STATIC_ASSERT(GL08_DEVICE_CAPS_V1_SIZE == 224u, caps_v1_size_macro);
GL08_STATIC_ASSERT(GL08_DEVICE_CAPS_V2_SIZE == 256u, caps_v2_size_macro);
GL08_STATIC_ASSERT(GL08_CORE_API_V1_SIZE == GL08_TEST_CORE_API_SIZE, core_api_v1_size_macro);
GL08_STATIC_ASSERT(GL08_CORE_API_V2_SIZE == GL08_TEST_CORE_API_V2_SIZE, core_api_v2_size_macro);
GL08_STATIC_ASSERT(GL08_TEST_CORE_API_HDR + GL08_TEST_CORE_API_V2_TOTAL_SLOTS * 8u == 776u, core_api_v2_x64_formula);
GL08_STATIC_ASSERT(GL08_TEST_CORE_API_HDR + GL08_TEST_CORE_API_V2_TOTAL_SLOTS * 4u == 392u, core_api_v2_x86_formula);

/* Append-only Gl08UpscalerType values */
GL08_STATIC_ASSERT(GL08_UPSCALER_TSR == 6, upscaler_tsr_val);
GL08_STATIC_ASSERT(GL08_UPSCALER_TAA == 7, upscaler_taa_val);
GL08_STATIC_ASSERT(GL08_UPSCALER_SPATIAL_CAS == 8, upscaler_cas_val);
GL08_STATIC_ASSERT(GL08_UPSCALER_AUTO == 9, upscaler_auto_val);
GL08_STATIC_ASSERT(sizeof(Gl08UpscalerType) == 4u, enum_upscaler_type_still_4);

/* Gl08DeviceCapsV2 prefix & all 8 appended fields */
GL08_STATIC_ASSERT(sizeof(Gl08DeviceCapsV2) == GL08_TEST_DEVICE_CAPS_V2_SIZE, device_caps_v2_size_256);
GL08_STATIC_ASSERT(offsetof(Gl08DeviceCapsV2, base) == 0u, device_caps_v2_base_off);
GL08_STATIC_ASSERT(sizeof(((Gl08DeviceCapsV2 *)0)->base) == GL08_TEST_DEVICE_CAPS_SIZE, device_caps_v2_base_size);

#define GL08_DEVICE_CAPS_V2_FIELD_LIST(X) \
	X(pci_vendor_id,             224u) \
	X(pci_device_id,             228u) \
	X(driver_version_raw,        232u) \
	X(has_dynamic_rendering,     236u) \
	X(has_synchronization2,      240u) \
	X(has_buffer_device_address, 244u) \
	X(has_fragment_shading_rate, 248u) \
	X(has_nvx_binary_import,     252u)

#define GL08_STATIC_ASSERT_CAPS_V2_FIELD(field, off) \
	GL08_STATIC_ASSERT(offsetof(Gl08DeviceCapsV2, field) == (off), device_caps_v2_off_##field);

GL08_DEVICE_CAPS_V2_FIELD_LIST(GL08_STATIC_ASSERT_CAPS_V2_FIELD)
#undef GL08_STATIC_ASSERT_CAPS_V2_FIELD

GL08_STATIC_ASSERT(
	offsetof(Gl08DeviceCapsV2, has_nvx_binary_import) + sizeof(Gl08Bool) == sizeof(Gl08DeviceCapsV2),
	device_caps_v2_no_trailing_padding);

/* Gl08CoreApiV2 prefix & all 7 appended function pointer slots (89..95) */
GL08_STATIC_ASSERT(sizeof(Gl08CoreApiV2) == GL08_TEST_CORE_API_V2_SIZE, core_api_v2_size);
GL08_STATIC_ASSERT(offsetof(Gl08CoreApiV2, base) == 0u, core_api_v2_base_off);
GL08_STATIC_ASSERT(sizeof(((Gl08CoreApiV2 *)0)->base) == GL08_TEST_CORE_API_SIZE, core_api_v2_base_size);

#define GL08_CORE_API_V2_SLOT_LIST(X) \
	X(89, set_depth_bias) \
	X(90, set_clip_plane) \
	X(91, set_clip_plane_enable) \
	X(92, get_primary_depth_texture) \
	X(93, copy_texture_region) \
	X(94, set_pbr_material_table) \
	X(95, set_upscaler_mode)

#define GL08_STATIC_ASSERT_CORE_V2_SLOT(idx, field) \
	GL08_STATIC_ASSERT(offsetof(Gl08CoreApiV2, field) == GL08_TEST_SLOT_OFFSET(idx), core_api_v2_slot_##idx##_##field);

GL08_CORE_API_V2_SLOT_LIST(GL08_STATIC_ASSERT_CORE_V2_SLOT)
#undef GL08_STATIC_ASSERT_CORE_V2_SLOT

GL08_STATIC_ASSERT(
	offsetof(Gl08CoreApiV2, set_upscaler_mode) + GL08_TEST_PTR_SIZE == sizeof(Gl08CoreApiV2),
	core_api_v2_no_trailing_padding);

/* Supporting v2 POD structs */
GL08_STATIC_ASSERT(sizeof(Gl08PbrMaterialEntry) == 88u, pbr_material_entry_size_88);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, stem_hash) == 0u, pbr_entry_stem_hash_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, family_id) == 8u, pbr_entry_family_id_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, flags) == 12u, pbr_entry_flags_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, roughness) == 16u, pbr_entry_roughness_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, metallic) == 20u, pbr_entry_metallic_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, f0) == 24u, pbr_entry_f0_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, ior) == 28u, pbr_entry_ior_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, sss) == 32u, pbr_entry_sss_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, sss_radius_rgb) == 36u, pbr_entry_sss_rgb_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, coat) == 48u, pbr_entry_coat_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, clearcoat_roughness) == 52u, pbr_entry_coat_rough_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, sheen) == 56u, pbr_entry_sheen_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, sheen_roughness) == 60u, pbr_entry_sheen_rough_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, anisotropy) == 64u, pbr_entry_aniso_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, thin_film_weight) == 68u, pbr_entry_tf_weight_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, thin_film_thickness_nm) == 72u, pbr_entry_tf_thick_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, thin_film_ior) == 76u, pbr_entry_tf_ior_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, emissive_scale) == 80u, pbr_entry_emissive_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialEntry, _pad0) == 84u, pbr_entry_pad0_off);

GL08_STATIC_ASSERT(sizeof(Gl08PbrMaterialTableDesc) == GL08_TEST_PBR_TABLE_DESC_SIZE, pbr_table_desc_size);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialTableDesc, struct_size) == 0u, pbr_table_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialTableDesc, schema_version) == 4u, pbr_table_schema_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialTableDesc, entry_count) == 8u, pbr_table_count_off);
GL08_STATIC_ASSERT(offsetof(Gl08PbrMaterialTableDesc, entries) == 16u, pbr_table_entries_off);

GL08_STATIC_ASSERT(sizeof(Gl08UpscalerModeDesc) == 32u, upscaler_mode_desc_size_32);
GL08_STATIC_ASSERT(offsetof(Gl08UpscalerModeDesc, struct_size) == 0u, upsc_mode_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08UpscalerModeDesc, type) == 4u, upsc_mode_type_off);
GL08_STATIC_ASSERT(offsetof(Gl08UpscalerModeDesc, quality) == 8u, upsc_mode_quality_off);
GL08_STATIC_ASSERT(offsetof(Gl08UpscalerModeDesc, flags) == 12u, upsc_mode_flags_off);
GL08_STATIC_ASSERT(offsetof(Gl08UpscalerModeDesc, output_width) == 16u, upsc_mode_out_w_off);
GL08_STATIC_ASSERT(offsetof(Gl08UpscalerModeDesc, output_height) == 20u, upsc_mode_out_h_off);
GL08_STATIC_ASSERT(offsetof(Gl08UpscalerModeDesc, sharpness) == 24u, upsc_mode_sharpness_off);
GL08_STATIC_ASSERT(offsetof(Gl08UpscalerModeDesc, _pad0) == 28u, upsc_mode_pad0_off);

GL08_STATIC_ASSERT(sizeof(Gl08TextureCopyRegionDesc) == 72u, tex_copy_region_desc_size_72);
GL08_STATIC_ASSERT(offsetof(Gl08TextureCopyRegionDesc, struct_size) == 0u, tex_copy_struct_size_off);
GL08_STATIC_ASSERT(offsetof(Gl08TextureCopyRegionDesc, src_mip_level) == 4u, tex_copy_src_mip_off);
GL08_STATIC_ASSERT(offsetof(Gl08TextureCopyRegionDesc, src_x) == 12u, tex_copy_src_x_off);
GL08_STATIC_ASSERT(offsetof(Gl08TextureCopyRegionDesc, src_width) == 24u, tex_copy_src_w_off);
GL08_STATIC_ASSERT(offsetof(Gl08TextureCopyRegionDesc, dst_mip_level) == 36u, tex_copy_dst_mip_off);
GL08_STATIC_ASSERT(offsetof(Gl08TextureCopyRegionDesc, dst_x) == 44u, tex_copy_dst_x_off);
GL08_STATIC_ASSERT(offsetof(Gl08TextureCopyRegionDesc, dst_width) == 56u, tex_copy_dst_w_off);
GL08_STATIC_ASSERT(offsetof(Gl08TextureCopyRegionDesc, filter_linear) == 68u, tex_copy_filter_off);

/* --------------------------------------------------------------------------
 * Runtime Verification Helpers
 * -------------------------------------------------------------------------- */

static int g_checks = 0;
static int g_failures = 0;

static void check_eq(const char * label, size_t actual, size_t expected)
{
	g_checks++;
	if (actual != expected)
	{
		g_failures++;
		fprintf(stderr, "FAIL: %s: got %lu, expected %lu\n",
			label, (unsigned long)actual, (unsigned long)expected);
	}
}

int main(void)
{
	unsigned int slot_count = 0u;

	check_eq("GL08_ABI_VERSION", (size_t)GL08_ABI_VERSION, 1u);
	check_eq("sizeof(void*)", sizeof(void *), GL08_TEST_PTR_SIZE);
	check_eq("sizeof(Gl08Bool)", sizeof(Gl08Bool), 4u);

	/* Gl08CoreApi header & size */
	check_eq("sizeof(Gl08CoreApi)", sizeof(Gl08CoreApi), GL08_TEST_CORE_API_SIZE);
	check_eq("offsetof(Gl08CoreApi, struct_size)", offsetof(Gl08CoreApi, struct_size), 0u);
	check_eq("offsetof(Gl08CoreApi, abi_version)", offsetof(Gl08CoreApi, abi_version), 4u);

	/* All 89 Gl08CoreApi function pointer slots */
#define GL08_RT_CHECK_CORE_SLOT(idx, field) \
	do { \
		slot_count++; \
		check_eq("offsetof(Gl08CoreApi, " #field ")", offsetof(Gl08CoreApi, field), GL08_TEST_SLOT_OFFSET(idx)); \
	} while (0);

	GL08_CORE_API_SLOT_LIST(GL08_RT_CHECK_CORE_SLOT)
#undef GL08_RT_CHECK_CORE_SLOT

	check_eq("Gl08CoreApi slot count", (size_t)slot_count, GL08_TEST_CORE_API_SLOTS);
	check_eq("Gl08CoreApi end == sizeof",
		offsetof(Gl08CoreApi, get_gpu_timestamps) + GL08_TEST_PTR_SIZE,
		sizeof(Gl08CoreApi));

	/* Gl08DeviceCaps size & all 25 fields */
	check_eq("sizeof(Gl08DeviceCaps)", sizeof(Gl08DeviceCaps), GL08_TEST_DEVICE_CAPS_SIZE);

#define GL08_RT_CHECK_CAPS_FIELD(field, off) \
	check_eq("offsetof(Gl08DeviceCaps, " #field ")", offsetof(Gl08DeviceCaps, field), (off));

	GL08_DEVICE_CAPS_FIELD_LIST(GL08_RT_CHECK_CAPS_FIELD)
#undef GL08_RT_CHECK_CAPS_FIELD

	/* Key POD struct sizes & offsets */
	check_eq("sizeof(Gl08InstallDesc)", sizeof(Gl08InstallDesc), (GL08_TEST_PTR_SIZE == 8u) ? 136u : 120u);
	check_eq("offsetof(Gl08InstallDesc, abi_version)", offsetof(Gl08InstallDesc, abi_version), 4u);
	check_eq("offsetof(Gl08InstallDesc, native_hwnd)", offsetof(Gl08InstallDesc, native_hwnd), 8u);
	check_eq("offsetof(Gl08InstallDesc, on_windowed_changed)", offsetof(Gl08InstallDesc, on_windowed_changed), 104u);
	check_eq("sizeof(Gl08MaterialDesc)", sizeof(Gl08MaterialDesc), 200u);
	check_eq("offsetof(Gl08MaterialDesc, material_hash)", offsetof(Gl08MaterialDesc, material_hash), 8u);
	check_eq("offsetof(Gl08MaterialDesc, shader_template_path)", offsetof(Gl08MaterialDesc, shader_template_path), 192u);
	check_eq("sizeof(Gl08CameraState)", sizeof(Gl08CameraState), 304u);
	check_eq("offsetof(Gl08CameraState, projection)", offsetof(Gl08CameraState, projection), 104u);
	check_eq("offsetof(Gl08CameraState, camera_cut)", offsetof(Gl08CameraState, camera_cut), 296u);
	check_eq("sizeof(Gl08ObjectContext)", sizeof(Gl08ObjectContext), 168u);
	check_eq("offsetof(Gl08ObjectContext, instance_id)", offsetof(Gl08ObjectContext, instance_id), 8u);
	check_eq("sizeof(Gl08LightDesc)", sizeof(Gl08LightDesc), 244u);
	check_eq("offsetof(Gl08LightDesc, ambient_sh)", offsetof(Gl08LightDesc, ambient_sh), 100u);
	check_eq("sizeof(Gl08TlasInstance)", sizeof(Gl08TlasInstance), 120u);
	check_eq("offsetof(Gl08TlasInstance, blas)", offsetof(Gl08TlasInstance, blas), 112u);
	check_eq("sizeof(Gl08VertexStreamBinding)", sizeof(Gl08VertexStreamBinding), 24u);
	check_eq("sizeof(Gl08FogState)", sizeof(Gl08FogState), 24u);
	check_eq("sizeof(Gl08DrawIndexedInstancedDesc)", sizeof(Gl08DrawIndexedInstancedDesc), 24u);
	check_eq("sizeof(Gl08ReflexLatencyReport)", sizeof(Gl08ReflexLatencyReport), 72u);
	check_eq("sizeof(Gl08GpuTimestampEntry)", sizeof(Gl08GpuTimestampEntry), 96u);

	/* ABI v2 append-only checks */
	unsigned int v2_slot_count = 0u;
	check_eq("GL08_ABI_VERSION_1", (size_t)GL08_ABI_VERSION_1, 1u);
	check_eq("GL08_ABI_VERSION_2", (size_t)GL08_ABI_VERSION_2, 2u);
	check_eq("GL08_DEVICE_CAPS_V1_SIZE", (size_t)GL08_DEVICE_CAPS_V1_SIZE, 224u);
	check_eq("GL08_DEVICE_CAPS_V2_SIZE", (size_t)GL08_DEVICE_CAPS_V2_SIZE, 256u);
	check_eq("GL08_CORE_API_V1_SIZE", (size_t)GL08_CORE_API_V1_SIZE, GL08_TEST_CORE_API_SIZE);
	check_eq("GL08_CORE_API_V2_SIZE", (size_t)GL08_CORE_API_V2_SIZE, GL08_TEST_CORE_API_V2_SIZE);
	check_eq("GL08_UPSCALER_TSR", (size_t)GL08_UPSCALER_TSR, 6u);
	check_eq("GL08_UPSCALER_TAA", (size_t)GL08_UPSCALER_TAA, 7u);
	check_eq("GL08_UPSCALER_SPATIAL_CAS", (size_t)GL08_UPSCALER_SPATIAL_CAS, 8u);
	check_eq("GL08_UPSCALER_AUTO", (size_t)GL08_UPSCALER_AUTO, 9u);

	/* Gl08DeviceCapsV2 prefix & all 8 appended fields */
	check_eq("sizeof(Gl08DeviceCapsV2)", sizeof(Gl08DeviceCapsV2), GL08_TEST_DEVICE_CAPS_V2_SIZE);
	check_eq("offsetof(Gl08DeviceCapsV2, base)", offsetof(Gl08DeviceCapsV2, base), 0u);
#define GL08_RT_CHECK_CAPS_V2_FIELD(field, off) \
	check_eq("offsetof(Gl08DeviceCapsV2, " #field ")", offsetof(Gl08DeviceCapsV2, field), (off));
	GL08_DEVICE_CAPS_V2_FIELD_LIST(GL08_RT_CHECK_CAPS_V2_FIELD)
#undef GL08_RT_CHECK_CAPS_V2_FIELD

	/* Gl08CoreApiV2 prefix & all 7 appended slots (89..95) */
	check_eq("sizeof(Gl08CoreApiV2)", sizeof(Gl08CoreApiV2), GL08_TEST_CORE_API_V2_SIZE);
	check_eq("offsetof(Gl08CoreApiV2, base)", offsetof(Gl08CoreApiV2, base), 0u);
#define GL08_RT_CHECK_CORE_V2_SLOT(idx, field) \
	do { \
		v2_slot_count++; \
		check_eq("offsetof(Gl08CoreApiV2, " #field ")", offsetof(Gl08CoreApiV2, field), GL08_TEST_SLOT_OFFSET(idx)); \
	} while (0);
	GL08_CORE_API_V2_SLOT_LIST(GL08_RT_CHECK_CORE_V2_SLOT)
#undef GL08_RT_CHECK_CORE_V2_SLOT
	check_eq("Gl08CoreApiV2 appended slot count", (size_t)v2_slot_count, GL08_TEST_CORE_API_V2_NEW_SLOTS);
	check_eq("Gl08CoreApiV2 total slot count", (size_t)(slot_count + v2_slot_count), GL08_TEST_CORE_API_V2_TOTAL_SLOTS);
	check_eq("Gl08CoreApiV2 end == sizeof",
		offsetof(Gl08CoreApiV2, set_upscaler_mode) + GL08_TEST_PTR_SIZE,
		sizeof(Gl08CoreApiV2));

	/* Supporting v2 POD structs */
	check_eq("sizeof(Gl08PbrMaterialEntry)", sizeof(Gl08PbrMaterialEntry), 88u);
	check_eq("offsetof(Gl08PbrMaterialEntry, sss_radius_rgb)", offsetof(Gl08PbrMaterialEntry, sss_radius_rgb), 36u);
	check_eq("offsetof(Gl08PbrMaterialEntry, emissive_scale)", offsetof(Gl08PbrMaterialEntry, emissive_scale), 80u);
	check_eq("sizeof(Gl08PbrMaterialTableDesc)", sizeof(Gl08PbrMaterialTableDesc), GL08_TEST_PBR_TABLE_DESC_SIZE);
	check_eq("offsetof(Gl08PbrMaterialTableDesc, entries)", offsetof(Gl08PbrMaterialTableDesc, entries), 16u);
	check_eq("sizeof(Gl08UpscalerModeDesc)", sizeof(Gl08UpscalerModeDesc), 32u);
	check_eq("offsetof(Gl08UpscalerModeDesc, sharpness)", offsetof(Gl08UpscalerModeDesc, sharpness), 24u);
	check_eq("sizeof(Gl08TextureCopyRegionDesc)", sizeof(Gl08TextureCopyRegionDesc), 72u);
	check_eq("offsetof(Gl08TextureCopyRegionDesc, dst_mip_level)", offsetof(Gl08TextureCopyRegionDesc, dst_mip_level), 36u);
	check_eq("offsetof(Gl08TextureCopyRegionDesc, filter_linear)", offsetof(Gl08TextureCopyRegionDesc, filter_linear), 68u);

	if (g_failures != 0)
	{
		fprintf(stderr, "GL08 ABI v1+v2 layout test FAILED (%s): %d/%d checks failed\n",
			GL08_TEST_ARCH_NAME, g_failures, g_checks);
		return 1;
	}

	printf("PASS: GL08 ABI v1+v2 layout (%s, ptr=%lu, GL08_ABI_VERSION=%u [v2=%u], CoreApi=%lu [%u slots] / V2=%lu [%u slots], DeviceCaps=%lu / V2=%lu): %d/%d checks passed\n",
		GL08_TEST_ARCH_NAME,
		(unsigned long)sizeof(void *),
		(unsigned int)GL08_ABI_VERSION,
		(unsigned int)GL08_ABI_VERSION_2,
		(unsigned long)sizeof(Gl08CoreApi),
		slot_count,
		(unsigned long)sizeof(Gl08CoreApiV2),
		slot_count + v2_slot_count,
		(unsigned long)sizeof(Gl08DeviceCaps),
		(unsigned long)sizeof(Gl08DeviceCapsV2),
		g_checks,
		g_checks);
	return 0;
}

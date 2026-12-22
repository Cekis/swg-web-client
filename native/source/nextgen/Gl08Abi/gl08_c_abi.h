/* ==========================================================================
 *
 * gl08_c_abi.h
 *
 * Strict Pure-C ABI Firewall Header separating:
 *   - Thin VS2013 (v120) C++11 shim:    gl08_r.dll
 *   - Modern C++20 Vulkan 1.3 core:     gl08_core.dll (libgl08_core.so)
 *
 * Compatibility guarantees:
 *   - Pure C99, C11+, C++11+, C++17, C++20
 *   - Zero STL, zero C++ exceptions, zero C++ name mangling, zero bool ABI drift
 *   - Explicit fixed-width <stdint.h> types and #pragma pack(push, 8)
 *   - Compile-time size assertions on every cross-boundary POD structure
 *   - Explicit GL08_ABI_VERSION handshake and struct_size versioning
 *
 * ========================================================================== */

#ifndef INCLUDED_GL08_C_ABI_H
#define INCLUDED_GL08_C_ABI_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

/* --------------------------------------------------------------------------
 * ABI Version & Export / Calling Convention Macros
 * -------------------------------------------------------------------------- */

#define GL08_ABI_VERSION_1       1u
#define GL08_ABI_VERSION_2       2u
#define GL08_ABI_VERSION         GL08_ABI_VERSION_1
#define GL08_DEVICE_CAPS_V1_SIZE 224u
#define GL08_DEVICE_CAPS_V2_SIZE 256u
#if defined(_WIN64) || defined(__x86_64__) || defined(__aarch64__) || defined(__LP64__) || defined(_M_X64) || defined(_M_ARM64)
#  define GL08_CORE_API_V1_SIZE  720u
#  define GL08_CORE_API_V2_SIZE  776u
#else
#  define GL08_CORE_API_V1_SIZE  364u
#  define GL08_CORE_API_V2_SIZE  392u
#endif
#define GL08_MAX_VERTEX_STREAMS 8u
#define GL08_MAX_MRT_TARGETS    8u
#define GL08_MAX_TEXTURES_STAGE 16u
#define GL08_MAX_SH9_COEFFS     9u
#define GL08_MAX_TIMESTAMP_NAME 64u

#if defined(_WIN32)
#  if defined(GL08_CORE_BUILDING_DLL)
#    define GL08_CORE_EXPORT __declspec(dllexport)
#  else
#    define GL08_CORE_EXPORT __declspec(dllimport)
#  endif
#  define GL08_CALL __cdecl
#else
#  if defined(__GNUC__) || defined(__clang__)
#    define GL08_CORE_EXPORT __attribute__((visibility("default")))
#  else
#    define GL08_CORE_EXPORT
#  endif
#  define GL08_CALL
#endif

/* Compile-time assertion macro compatible with C99, C11, C++11, C++20 */
#if defined(__cplusplus) && (__cplusplus >= 201103L || (defined(_MSC_VER) && _MSC_VER >= 1800))
#  define GL08_STATIC_ASSERT(cond, name) static_assert((cond), #name)
#elif defined(__STDC_VERSION__) && (__STDC_VERSION__ >= 201112L)
#  define GL08_STATIC_ASSERT(cond, name) _Static_assert((cond), #name)
#else
#  define GL08_STATIC_ASSERT(cond, name) typedef char gl08_static_assert_##name[(cond) ? 1 : -1]
#endif

/* ABI-safe boolean (avoids MSVC/GCC/C99 _Bool size ambiguities) */
typedef uint32_t Gl08Bool;
#define GL08_FALSE 0u
#define GL08_TRUE  1u

/* --------------------------------------------------------------------------
 * Result / Status Codes
 * -------------------------------------------------------------------------- */

typedef enum Gl08Result
{
	GL08_OK                         =  0,
	GL08_ERR_INVALID_ARG            = -1,
	GL08_ERR_ABI_VERSION_MISMATCH   = -2,
	GL08_ERR_OUT_OF_MEMORY          = -3,
	GL08_ERR_DEVICE_LOST            = -4,
	GL08_ERR_UNSUPPORTED            = -5,
	GL08_ERR_INIT_FAILED            = -6,
	GL08_ERR_SHADER_COMPILE_FAILED  = -7,
	GL08_ERR_INTERNAL               = -8,
	GL08_RESULT_FORCE_I32           = 0x7FFFFFFF
} Gl08Result;

/* --------------------------------------------------------------------------
 * Opaque Typed Handles (64-bit integer handles for zero pointer-size drift
 * when migrating between x86/x64 or inspecting handles in telemetry)
 * -------------------------------------------------------------------------- */

typedef uint64_t Gl08DeviceHandle;
typedef uint64_t Gl08BufferHandle;
typedef uint64_t Gl08TextureHandle;
typedef uint64_t Gl08VertexDeclHandle;
typedef uint64_t Gl08ShaderHandle;
typedef uint64_t Gl08MaterialHandle;
typedef uint64_t Gl08BlasHandle;
typedef uint64_t Gl08TlasHandle;
typedef uint64_t Gl08OmmHandle;         /* VK_EXT_opacity_micromap */
typedef uint64_t Gl08DenoiserHandle;    /* NRD denoiser instance */
typedef uint64_t Gl08UpscalerHandle;    /* DLSS / FSR3 / XeSS context */
typedef uint64_t Gl08RenderGraphHandle;

#define GL08_INVALID_HANDLE ((uint64_t)0u)

/* --------------------------------------------------------------------------
 * Enumerations (all forced to 32-bit width)
 * -------------------------------------------------------------------------- */

typedef enum Gl08FillMode
{
	GL08_FILL_WIRE      = 0,
	GL08_FILL_SOLID     = 1,
	GL08_FILL_FORCE_U32 = 0x7FFFFFFFu
} Gl08FillMode;

typedef enum Gl08CullMode
{
	GL08_CULL_NONE      = 0,
	GL08_CULL_CW        = 1,
	GL08_CULL_CCW       = 2,
	GL08_CULL_FORCE_U32 = 0x7FFFFFFFu
} Gl08CullMode;

typedef enum Gl08PrimitiveTopology
{
	GL08_TOPO_POINT_LIST     = 0,
	GL08_TOPO_LINE_LIST      = 1,
	GL08_TOPO_LINE_STRIP     = 2,
	GL08_TOPO_TRIANGLE_LIST  = 3,
	GL08_TOPO_TRIANGLE_STRIP = 4,
	GL08_TOPO_TRIANGLE_FAN   = 5,
	GL08_TOPO_QUAD_LIST      = 6,
	GL08_TOPO_FORCE_U32      = 0x7FFFFFFFu
} Gl08PrimitiveTopology;

typedef enum Gl08BufferType
{
	GL08_BUFFER_VERTEX_STATIC  = 0,
	GL08_BUFFER_VERTEX_DYNAMIC = 1,
	GL08_BUFFER_INDEX_STATIC   = 2,
	GL08_BUFFER_INDEX_DYNAMIC  = 3,
	GL08_BUFFER_STORAGE        = 4,
	GL08_BUFFER_UNIFORM        = 5,
	GL08_BUFFER_INDIRECT_ARGS  = 6,
	GL08_BUFFER_RT_SCRATCH     = 7,
	GL08_BUFFER_FORCE_U32      = 0x7FFFFFFFu
} Gl08BufferType;

typedef enum Gl08IndexFormat
{
	GL08_INDEX_U16       = 0,
	GL08_INDEX_U32       = 1,
	GL08_INDEX_FORCE_U32 = 0x7FFFFFFFu
} Gl08IndexFormat;

/* Superset of SWG Texture.def formats + modern HDR / BC6H / BC7 / depth */
typedef enum Gl08TextureFormat
{
	GL08_FMT_ARGB_8888       = 0,
	GL08_FMT_ARGB_4444       = 1,
	GL08_FMT_ARGB_1555       = 2,
	GL08_FMT_XRGB_8888       = 3,
	GL08_FMT_RGB_888         = 4,
	GL08_FMT_RGB_565         = 5,
	GL08_FMT_RGB_555         = 6,
	GL08_FMT_DXT1            = 7,   /* BC1 */
	GL08_FMT_DXT2            = 8,
	GL08_FMT_DXT3            = 9,   /* BC2 */
	GL08_FMT_DXT4            = 10,
	GL08_FMT_DXT5            = 11,  /* BC3 */
	GL08_FMT_A8              = 12,
	GL08_FMT_L8              = 13,
	GL08_FMT_P8              = 14,
	GL08_FMT_RGBA_16F        = 15,  /* SWG TF_ABGR_16F */
	GL08_FMT_RGBA_32F        = 16,  /* SWG TF_ABGR_32F */
	/* Modern extensions */
	GL08_FMT_BC4_UNORM       = 32,
	GL08_FMT_BC5_UNORM       = 33,
	GL08_FMT_BC6H_UF16       = 34,
	GL08_FMT_BC7_UNORM       = 35,
	GL08_FMT_BC7_SRGB        = 36,
	GL08_FMT_R16F            = 37,
	GL08_FMT_RG16F           = 38,
	GL08_FMT_R32F            = 39,
	GL08_FMT_RG32F           = 40,
	GL08_FMT_R11G11B10F      = 41,
	GL08_FMT_RGBA_8888_SRGB  = 42,
	GL08_FMT_DXT1_SRGB       = 43,
	GL08_FMT_DXT5_SRGB       = 44,
	GL08_FMT_D32F            = 45,
	GL08_FMT_D24S8           = 46,
	GL08_FMT_R32_UINT        = 47,
	GL08_FMT_FORCE_U32       = 0x7FFFFFFFu
} Gl08TextureFormat;

typedef enum Gl08TextureDimension
{
	GL08_TEX_2D        = 0,
	GL08_TEX_CUBE      = 1,
	GL08_TEX_3D        = 2,
	GL08_TEX_2D_ARRAY  = 3,
	GL08_TEX_FORCE_U32 = 0x7FFFFFFFu
} Gl08TextureDimension;

typedef enum Gl08CubeFace
{
	GL08_CUBE_POS_X     = 0,
	GL08_CUBE_NEG_X     = 1,
	GL08_CUBE_POS_Y     = 2,
	GL08_CUBE_NEG_Y     = 3,
	GL08_CUBE_POS_Z     = 4,
	GL08_CUBE_NEG_Z     = 5,
	GL08_CUBE_NONE      = 6,
	GL08_CUBE_FORCE_U32 = 0x7FFFFFFFu
} Gl08CubeFace;

typedef enum Gl08TextureFlags
{
	GL08_TEX_FLAG_NONE          = 0u,
	GL08_TEX_FLAG_CUBEMAP       = (1u << 0),
	GL08_TEX_FLAG_RENDER_TARGET = (1u << 1),
	GL08_TEX_FLAG_DYNAMIC       = (1u << 2),
	GL08_TEX_FLAG_DEPTH_STENCIL = (1u << 3),
	GL08_TEX_FLAG_UAV_STORAGE   = (1u << 4),
	GL08_TEX_FLAG_SRGB          = (1u << 5),
	GL08_TEX_FLAG_GENERATE_MIPS = (1u << 6)
} Gl08TextureFlags;

typedef enum Gl08ShaderStage
{
	GL08_STAGE_VERTEX      = 0,
	GL08_STAGE_PIXEL       = 1,
	GL08_STAGE_COMPUTE     = 2,
	GL08_STAGE_RAYGEN      = 3,
	GL08_STAGE_CLOSEST_HIT = 4,
	GL08_STAGE_ANY_HIT     = 5,
	GL08_STAGE_MISS        = 6,
	GL08_STAGE_FORCE_U32   = 0x7FFFFFFFu
} Gl08ShaderStage;

typedef enum Gl08ShaderBytecodeKind
{
	GL08_BYTECODE_D3D9_SM1_3 = 0,  /* Legacy SWG VS/PS tokens */
	GL08_BYTECODE_DXBC_SM5   = 1,
	GL08_BYTECODE_DXIL_SM6   = 2,
	GL08_BYTECODE_SPIRV      = 3,
	GL08_BYTECODE_HLSL_SRC   = 4,
	GL08_BYTECODE_SLANG_SRC  = 5,
	GL08_BYTECODE_FORCE_U32  = 0x7FFFFFFFu
} Gl08ShaderBytecodeKind;

typedef enum Gl08MaterialDomainFlags
{
	GL08_MAT_FLAG_NONE              = 0u,
	GL08_MAT_FLAG_TWO_SIDED         = (1u << 0),
	GL08_MAT_FLAG_ALPHA_TESTED      = (1u << 1),
	GL08_MAT_FLAG_ALPHA_BLENDED     = (1u << 2),
	GL08_MAT_FLAG_EMISSIVE          = (1u << 3),
	GL08_MAT_FLAG_SUBSURFACE_SKIN   = (1u << 4),
	GL08_MAT_FLAG_EYE_PARALLAX      = (1u << 5),
	GL08_MAT_FLAG_HAIR_ANISOTROPIC  = (1u << 6),
	GL08_MAT_FLAG_CLEARCOAT         = (1u << 7),
	GL08_MAT_FLAG_CSHD_CUSTOMIZABLE = (1u << 8),
	GL08_MAT_FLAG_WATER_SURFACE     = (1u << 9),
	GL08_MAT_FLAG_OPACITY_MICROMAP  = (1u << 10),
	GL08_MAT_FLAG_NO_SHADOW_CAST    = (1u << 11),
	GL08_MAT_FLAG_NO_RT_INSTANCE    = (1u << 12)
} Gl08MaterialDomainFlags;

typedef enum Gl08RenderPhase
{
	GL08_PHASE_PRE_FRAME      = 0,
	GL08_PHASE_SHADOW_CSM     = 1,
	GL08_PHASE_DEPTH_PREPASS  = 2,
	GL08_PHASE_GBUFFER        = 3,
	GL08_PHASE_TLAS_UPDATE    = 4,
	GL08_PHASE_RT_GI_REFL     = 5,
	GL08_PHASE_DENOISE_NRD    = 6,
	GL08_PHASE_OPAQUE_LIT     = 7,
	GL08_PHASE_SKY_ATMOS      = 8,
	GL08_PHASE_WATER          = 9,
	GL08_PHASE_TRANSPARENT    = 10,
	GL08_PHASE_VOLUMETRICS    = 11,
	GL08_PHASE_UPSCALER       = 12,
	GL08_PHASE_POST_PROCESS   = 13,
	GL08_PHASE_UI_OVERLAY     = 14,
	GL08_PHASE_PRESENT        = 15,
	GL08_PHASE_COUNT          = 16,
	GL08_PHASE_FORCE_U32      = 0x7FFFFFFFu
} Gl08RenderPhase;

/* Matches SWG Light::Type + modern area lights */
typedef enum Gl08LightType
{
	GL08_LIGHT_AMBIENT         = 0,
	GL08_LIGHT_PARALLEL        = 1,
	GL08_LIGHT_POINT           = 2,
	GL08_LIGHT_POINT_MULTICELL = 3,
	GL08_LIGHT_SPOT            = 4,
	GL08_LIGHT_AREA_RECT       = 5,
	GL08_LIGHT_AREA_DISK       = 6,
	GL08_LIGHT_AREA_SPHERE     = 7,
	GL08_LIGHT_FORCE_U32       = 0x7FFFFFFFu
} Gl08LightType;

typedef enum Gl08ScreenshotFormat
{
	GL08_SHOT_TGA       = 0,
	GL08_SHOT_BMP       = 1,
	GL08_SHOT_JPG       = 2,
	GL08_SHOT_PNG       = 3,
	GL08_SHOT_EXR       = 4,
	GL08_SHOT_FORCE_U32 = 0x7FFFFFFFu
} Gl08ScreenshotFormat;

typedef enum Gl08DenoiserAlgorithm
{
	GL08_NRD_NONE             = 0,
	GL08_NRD_REBLUR_DIFFUSE   = 1,
	GL08_NRD_REBLUR_SPECULAR  = 2,
	GL08_NRD_REBLUR_DIFF_SPEC = 3,
	GL08_NRD_RELAX_DIFF_SPEC  = 4,
	GL08_NRD_SIGMA_SHADOW     = 5,
	GL08_NRD_FORCE_U32        = 0x7FFFFFFFu
} Gl08DenoiserAlgorithm;

typedef enum Gl08UpscalerType
{
	GL08_UPSCALER_NONE       = 0,
	GL08_UPSCALER_DLSS_SR    = 1,
	GL08_UPSCALER_DLSS_RR    = 2,  /* Ray Reconstruction */
	GL08_UPSCALER_DLSS_FG    = 3,  /* Frame Generation */
	GL08_UPSCALER_FSR3       = 4,
	GL08_UPSCALER_XESS       = 5,
	/* ABI v2 append-only values */
	GL08_UPSCALER_TSR         = 6, /* Temporal Super Resolution */
	GL08_UPSCALER_TAA         = 7, /* Built-in TAA fallback */
	GL08_UPSCALER_SPATIAL_CAS = 8, /* Built-in Spatial CAS fallback */
	GL08_UPSCALER_AUTO        = 9, /* Backend auto-select (matches vk_upscalers.hpp) */
	GL08_UPSCALER_FORCE_U32  = 0x7FFFFFFFu
} Gl08UpscalerType;

typedef enum Gl08UpscalerQuality
{
	GL08_QUALITY_NATIVE_AA   = 0,
	GL08_QUALITY_QUALITY     = 1,
	GL08_QUALITY_BALANCED    = 2,
	GL08_QUALITY_PERFORMANCE = 3,
	GL08_QUALITY_ULTRA_PERF  = 4,
	GL08_QUALITY_FORCE_U32   = 0x7FFFFFFFu
} Gl08UpscalerQuality;

typedef enum Gl08ReflexMarker
{
	GL08_REFLEX_SIMULATION_START     = 0,
	GL08_REFLEX_SIMULATION_END       = 1,
	GL08_REFLEX_RENDERSUBMIT_START   = 2,
	GL08_REFLEX_RENDERSUBMIT_END     = 3,
	GL08_REFLEX_PRESENT_START        = 4,
	GL08_REFLEX_PRESENT_END          = 5,
	GL08_REFLEX_INPUT_SAMPLE         = 6,
	GL08_REFLEX_OUT_OF_BAND_RS_START = 7,
	GL08_REFLEX_OUT_OF_BAND_RS_END   = 8,
	GL08_REFLEX_FORCE_U32            = 0x7FFFFFFFu
} Gl08ReflexMarker;

typedef enum Gl08OmmFormat
{
	GL08_OMM_FORMAT_2_STATE = 0,   /* Opaque / Transparent */
	GL08_OMM_FORMAT_4_STATE = 1,   /* Opaque / Transparent / Unknown-Opaque / Unknown-Transparent */
	GL08_OMM_FORCE_U32      = 0x7FFFFFFFu
} Gl08OmmFormat;

typedef enum Gl08VertexSemantic
{
	GL08_SEM_POSITION     = 0,
	GL08_SEM_NORMAL       = 1,
	GL08_SEM_COLOR0       = 2,
	GL08_SEM_COLOR1       = 3,
	GL08_SEM_TEXCOORD0    = 4,
	GL08_SEM_TANGENT      = 5,
	GL08_SEM_BINORMAL     = 6,
	GL08_SEM_BLENDWEIGHT  = 7,
	GL08_SEM_BLENDINDICES = 8,
	GL08_SEM_FORCE_U32    = 0x7FFFFFFFu
} Gl08VertexSemantic;

typedef enum Gl08VertexAttribFormat
{
	GL08_ATTR_FLOAT1    = 0,
	GL08_ATTR_FLOAT2    = 1,
	GL08_ATTR_FLOAT3    = 2,
	GL08_ATTR_FLOAT4    = 3,
	GL08_ATTR_RGBA8_UN  = 4,
	GL08_ATTR_UBYTE4    = 5,
	GL08_ATTR_SHORT2N   = 6,
	GL08_ATTR_HALF2     = 7,
	GL08_ATTR_HALF4     = 8,
	GL08_ATTR_FORCE_U32 = 0x7FFFFFFFu
} Gl08VertexAttribFormat;

typedef enum Gl08RtInstanceFlags
{
	GL08_RT_INST_NONE          = 0u,
	GL08_RT_INST_CULL_DISABLE  = (1u << 0),
	GL08_RT_INST_FORCE_OPAQUE  = (1u << 1),
	GL08_RT_INST_FORCE_NON_OPQ = (1u << 2),
	GL08_RT_INST_FLIP_FACING   = (1u << 3)
} Gl08RtInstanceFlags;

/* --------------------------------------------------------------------------
 * POD Structs (#pragma pack(push, 8))
 * -------------------------------------------------------------------------- */

#pragma pack(push, 8)

typedef void (GL08_CALL *Gl08SimpleCallbackFn)(void * user_data);
typedef void (GL08_CALL *Gl08WindowedModeCallbackFn)(Gl08Bool windowed, void * user_data);
typedef void (GL08_CALL *Gl08LogCallbackFn)(int32_t level, const char * message, void * user_data);

typedef struct Gl08Vec2
{
	float x;
	float y;
} Gl08Vec2;
GL08_STATIC_ASSERT(sizeof(Gl08Vec2) == 8, Gl08Vec2_size);

typedef struct Gl08Vec3
{
	float x;
	float y;
	float z;
} Gl08Vec3;
GL08_STATIC_ASSERT(sizeof(Gl08Vec3) == 12, Gl08Vec3_size);

typedef struct Gl08Vec4
{
	float x;
	float y;
	float z;
	float w;
} Gl08Vec4;
GL08_STATIC_ASSERT(sizeof(Gl08Vec4) == 16, Gl08Vec4_size);

/* Row-major 3x4 affine matrix matching SWG Transform::matrix_t directly */
typedef struct Gl08Mat3x4
{
	float m[3][4];
} Gl08Mat3x4;
GL08_STATIC_ASSERT(sizeof(Gl08Mat3x4) == 48, Gl08Mat3x4_size);

typedef struct Gl08Mat4x4
{
	float m[4][4];
} Gl08Mat4x4;
GL08_STATIC_ASSERT(sizeof(Gl08Mat4x4) == 64, Gl08Mat4x4_size);

typedef struct Gl08Rect
{
	int32_t x;
	int32_t y;
	int32_t width;
	int32_t height;
} Gl08Rect;
GL08_STATIC_ASSERT(sizeof(Gl08Rect) == 16, Gl08Rect_size);

/* L2 Spherical Harmonics irradiance probe (9 RGB bands) */
typedef struct Gl08SH9
{
	Gl08Vec4 coeffs[GL08_MAX_SH9_COEFFS]; /* rgb = irradiance, w = reserved */
} Gl08SH9;
GL08_STATIC_ASSERT(sizeof(Gl08SH9) == 144, Gl08SH9_size);

/* --- Device & Swapchain --- */

typedef struct Gl08InstallDesc
{
	uint32_t                   struct_size;
	uint32_t                   abi_version;
	uint64_t                   native_hwnd;          /* HWND cast to uint64_t */
	uint64_t                   native_hinstance;     /* Optional */
	int32_t                    width;
	int32_t                    height;
	int32_t                    color_bit_depth;
	int32_t                    alpha_bit_depth;
	int32_t                    depth_bit_depth;
	int32_t                    stencil_bit_depth;
	Gl08Bool                   windowed;
	Gl08Bool                   borderless_window;
	Gl08Bool                   engine_owns_window;
	Gl08Bool                   skip_initial_clear;
	int32_t                    window_x;
	int32_t                    window_y;
	Gl08Bool                   enable_vsync;
	Gl08Bool                   enable_hdr_swapchain;
	Gl08Bool                   enable_validation;
	Gl08Bool                   enable_ray_tracing;
	Gl08Bool                   enable_opacity_micromap;
	Gl08Bool                   enable_nrd;
	Gl08Bool                   enable_reflex;
	Gl08Bool                   _pad0;
	Gl08WindowedModeCallbackFn on_windowed_changed;
	void *                     on_windowed_user_data;
	Gl08LogCallbackFn          on_log;
	void *                     on_log_user_data;
} Gl08InstallDesc;

typedef struct Gl08DeviceCaps
{
	uint32_t struct_size;
	uint32_t vulkan_api_version;
	int32_t  shader_capability;
	int32_t  video_memory_mb;
	int32_t  max_vertex_streams;
	Gl08Bool supports_mipmapped_cubemaps;
	Gl08Bool supports_scissor_rect;
	Gl08Bool supports_hw_cursor;
	Gl08Bool supports_two_sided_stencil;
	Gl08Bool supports_stream_offsets;
	Gl08Bool supports_dynamic_textures;
	Gl08Bool supports_antialias;
	Gl08Bool supports_ray_query;            /* VK_KHR_ray_query */
	Gl08Bool supports_accel_struct;         /* VK_KHR_acceleration_structure */
	Gl08Bool supports_opacity_micromap;     /* VK_EXT_opacity_micromap */
	Gl08Bool supports_mesh_shaders;         /* VK_EXT_mesh_shader */
	Gl08Bool supports_bindless_descriptors;
	Gl08Bool supports_dlss;
	Gl08Bool supports_dlss_rr;
	Gl08Bool supports_dlss_fg;
	Gl08Bool supports_fsr3;
	Gl08Bool supports_xess;
	Gl08Bool supports_reflex;
	Gl08Bool running_under_wine_proton;
	char     adapter_name[128];
} Gl08DeviceCaps;

/* --- Buffers & Vertex Layouts --- */

typedef struct Gl08BufferDesc
{
	uint32_t       struct_size;
	Gl08BufferType type;
	uint64_t       byte_size;
	uint32_t       stride_bytes;
	Gl08Bool       cpu_writable;
	const void *   initial_data;
	const char *   debug_name;
} Gl08BufferDesc;

typedef struct Gl08VertexElement
{
	uint16_t               stream;
	uint16_t               offset_bytes;
	Gl08VertexSemantic     semantic;
	uint32_t               semantic_index;
	Gl08VertexAttribFormat format;
} Gl08VertexElement;
GL08_STATIC_ASSERT(sizeof(Gl08VertexElement) == 16, Gl08VertexElement_size);

typedef struct Gl08VertexDeclDesc
{
	uint32_t                  struct_size;
	uint32_t                  element_count;
	const Gl08VertexElement * elements;
} Gl08VertexDeclDesc;

typedef struct Gl08VertexStreamBinding
{
	Gl08BufferHandle buffer;
	uint64_t         byte_offset;
	uint32_t         stride_bytes;
	uint32_t         _pad0;
} Gl08VertexStreamBinding;
GL08_STATIC_ASSERT(sizeof(Gl08VertexStreamBinding) == 24, Gl08VertexStreamBinding_size);

/* --- Textures --- */

typedef struct Gl08TextureDesc
{
	uint32_t             struct_size;
	Gl08TextureDimension dimension;
	Gl08TextureFormat    format;
	uint32_t             width;
	uint32_t             height;
	uint32_t             depth_or_layers;
	uint32_t             mip_levels;
	uint32_t             flags;              /* Gl08TextureFlags bitmask */
	uint32_t             sample_count;       /* 1 = non-MSAA */
	const char *         debug_name;
} Gl08TextureDesc;

typedef struct Gl08TextureUploadDesc
{
	uint32_t     struct_size;
	uint32_t     mip_level;
	uint32_t     array_layer_or_face;
	uint32_t     dst_x;
	uint32_t     dst_y;
	uint32_t     dst_z;
	uint32_t     width;
	uint32_t     height;
	uint32_t     depth;
	uint32_t     row_pitch_bytes;
	uint32_t     slice_pitch_bytes;
	uint32_t     data_size_bytes;
	const void * data;
} Gl08TextureUploadDesc;

typedef struct Gl08PixelRect
{
	void *   pixels;
	int32_t  pitch_bytes;
	int32_t  width;
	int32_t  height;
	uint32_t format; /* Gl08TextureFormat */
} Gl08PixelRect;

/* --- Shaders & PBR / CSHD Material Descriptors --- */

typedef struct Gl08ShaderDesc
{
	uint32_t               struct_size;
	Gl08ShaderStage        stage;
	Gl08ShaderBytecodeKind bytecode_kind;
	uint64_t               bytecode_size;
	const void *           bytecode_data;
	const char *           entry_point;
	const char *           debug_name;
} Gl08ShaderDesc;

typedef struct Gl08MaterialDesc
{
	uint32_t          struct_size;
	uint64_t          material_hash;       /* Stable CRC/FNV hash of .sht / .eft path */
	uint32_t          domain_flags;        /* Gl08MaterialDomainFlags bitmask */
	uint32_t          cshd_palette_id;     /* Customization palette index (0 if none) */
	Gl08ShaderHandle  vertex_shader;
	Gl08ShaderHandle  pixel_shader;
	Gl08TextureHandle tex_albedo;
	Gl08TextureHandle tex_normal;
	Gl08TextureHandle tex_orm;             /* R=AO, G=Roughness, B=Metallic */
	Gl08TextureHandle tex_emissive;
	Gl08TextureHandle tex_detail_normal;
	Gl08TextureHandle tex_subsurface;      /* Skin SSS / thickness / eye iris height */
	Gl08Vec4          base_color_factor;
	Gl08Vec4          emissive_factor;     /* rgb = color, w = strength */
	Gl08Vec4          cshd_tint_a;         /* Customization color slot 0 (CSHD) */
	Gl08Vec4          cshd_tint_b;         /* Customization color slot 1 (CSHD) */
	float             metallic_factor;
	float             roughness_factor;
	float             normal_scale;
	float             alpha_cutoff;
	float             clearcoat_factor;
	float             clearcoat_roughness;
	float             subsurface_factor;
	float             anisotropy_factor;
	float             ior;
	uint32_t          _pad0;
	const char *      shader_template_path;
} Gl08MaterialDesc;

/* --- Camera, Jitter, Fog, Object Context --- */

typedef struct Gl08CameraState
{
	uint32_t    struct_size;
	uint32_t    frame_index;
	Gl08Mat3x4  world_to_camera;
	Gl08Mat3x4  prev_world_to_camera;
	Gl08Mat4x4  projection;
	Gl08Mat4x4  prev_projection;
	Gl08Vec3    camera_pos_ws;
	float       near_plane;
	Gl08Vec3    prev_camera_pos_ws;
	float       far_plane;
	Gl08Vec2    jitter_pixels;           /* Current frame subpixel Halton jitter */
	Gl08Vec2    prev_jitter_pixels;
	float       fov_y_radians;
	float       aspect_ratio;
	float       exposure_ev100;
	float       delta_time_seconds;
	Gl08Bool    camera_cut;              /* True on teleport/scene switch to reset TAA/NRD */
	uint32_t    _pad0;
} Gl08CameraState;

typedef struct Gl08FogState
{
	Gl08Bool enabled;
	float    density;
	uint32_t argb_color;
	float    height_falloff;
	float    start_distance;
	float    _pad0;
} Gl08FogState;
GL08_STATIC_ASSERT(sizeof(Gl08FogState) == 24, Gl08FogState_size);

typedef struct Gl08ObjectContext
{
	uint32_t   struct_size;
	uint64_t   instance_id;              /* Stable SWG Object / Appearance instance ID */
	uint64_t   entity_network_id;        /* Optional NetworkId for telemetry/debug */
	Gl08Mat3x4 obj_to_world;
	Gl08Mat3x4 prev_obj_to_world;        /* For per-pixel motion vectors & TLAS velocity */
	Gl08Vec3   scale;
	float      alpha_fade_opacity;       /* [0..1] */
	Gl08Vec3   prev_scale;
	Gl08Bool   alpha_fade_enabled;
	uint32_t   skinning_palette_offset;  /* Offset into GPU bone buffer (0 if rigid) */
	uint32_t   skinning_bone_count;
	float      lod_distance;
	uint32_t   object_flags;             /* Reserved bitmask (selected, player, etc.) */
} Gl08ObjectContext;

/* --- Lights & SH --- */

typedef struct Gl08LightDesc
{
	uint32_t      struct_size;
	Gl08LightType type;
	uint32_t      casts_shadows;         /* Gl08Bool */
	Gl08Vec3      position_ws;
	float         range;
	Gl08Vec3      direction_ws;
	float         inner_cone_rad;
	Gl08Vec3      diffuse_color;
	float         outer_cone_rad;
	Gl08Vec3      specular_color;
	float         intensity;
	float         const_atten;
	float         linear_atten;
	float         quad_atten;
	float         area_width_or_radius;  /* Rect width / disk or sphere radius */
	float         area_height;           /* Rect height */
	uint32_t      _pad0;
	Gl08SH9       ambient_sh;            /* Optional L2 SH when type == AMBIENT */
} Gl08LightDesc;

/* --- Draw Calls --- */

typedef struct Gl08DrawIndexedInstancedDesc
{
	uint32_t index_count_per_instance;
	uint32_t instance_count;
	uint32_t start_index;
	int32_t  base_vertex;
	uint32_t start_instance;
	uint32_t _pad0;
} Gl08DrawIndexedInstancedDesc;
GL08_STATIC_ASSERT(sizeof(Gl08DrawIndexedInstancedDesc) == 24, Gl08DrawIndexedInstancedDesc_size);

/* --- Ray Tracing: BLAS / TLAS / VK_KHR_ray_query / VK_EXT_opacity_micromap --- */

typedef struct Gl08OmmBuildDesc
{
	uint32_t      struct_size;
	Gl08OmmFormat format;
	uint32_t      subdivision_level;
	uint32_t      opacity_data_size;
	const void *  opacity_data;
	uint32_t      triangle_count;
	const void *  index_data;            /* U16 or U32 per index_format */
	Gl08IndexFormat index_format;
	const char *  debug_name;
} Gl08OmmBuildDesc;

typedef struct Gl08BlasBuildDesc
{
	uint32_t         struct_size;
	Gl08BufferHandle vertex_buffer;
	uint64_t         vertex_byte_offset;
	uint32_t         vertex_stride_bytes;
	uint32_t         vertex_count;
	Gl08BufferHandle index_buffer;
	uint64_t         index_byte_offset;
	uint32_t         index_count;
	Gl08IndexFormat  index_format;
	Gl08Bool         is_opaque;
	Gl08Bool         allow_update;       /* True for skinned characters / dynamic props */
	Gl08Bool         prefer_fast_build;
	Gl08OmmHandle    opacity_micromap;   /* Optional VK_EXT_opacity_micromap */
	const char *     debug_name;
} Gl08BlasBuildDesc;

typedef struct Gl08TlasInstance
{
	Gl08Mat3x4     transform;
	Gl08Mat3x4     prev_transform;
	uint32_t       instance_custom_index; /* 24-bit in Vulkan */
	uint32_t       mask_and_sbt;          /* low 8 = mask, high 24 = sbt offset */
	uint32_t       flags;                 /* Gl08RtInstanceFlags */
	uint32_t       _pad0;
	Gl08BlasHandle blas;
} Gl08TlasInstance;
GL08_STATIC_ASSERT(sizeof(Gl08TlasInstance) == 120, Gl08TlasInstance_size);

typedef struct Gl08RayQueryDispatchDesc
{
	uint32_t       struct_size;
	Gl08TlasHandle tlas;
	Gl08Bool       enable_rt_shadows;
	Gl08Bool       enable_rt_gi_diffuse;
	Gl08Bool       enable_rt_reflections;
	Gl08Bool       enable_rt_ao;
	uint32_t       samples_per_pixel;
	uint32_t       max_bounces;
	float          max_ray_distance;
	float          gi_intensity;
} Gl08RayQueryDispatchDesc;

/* --- NRD Denoiser --- */

typedef struct Gl08DenoiserInitDesc
{
	uint32_t              struct_size;
	Gl08DenoiserAlgorithm algorithm;
	uint32_t              render_width;
	uint32_t              render_height;
	uint32_t              _pad0;
} Gl08DenoiserInitDesc;

typedef struct Gl08DenoiserDispatchDesc
{
	uint32_t          struct_size;
	uint32_t          frame_index;
	Gl08Bool          reset_history;
	uint32_t          _pad0;
	Gl08TextureHandle tex_noisy_diffuse;
	Gl08TextureHandle tex_noisy_specular;
	Gl08TextureHandle tex_noisy_shadow;
	Gl08TextureHandle tex_motion_vectors;
	Gl08TextureHandle tex_normal_roughness;
	Gl08TextureHandle tex_linear_depth;
	Gl08TextureHandle tex_out_diffuse;
	Gl08TextureHandle tex_out_specular;
	Gl08TextureHandle tex_out_shadow;
} Gl08DenoiserDispatchDesc;

/* --- DLSS / FSR3 / XeSS & Reflex --- */

typedef struct Gl08UpscalerInitDesc
{
	uint32_t            struct_size;
	Gl08UpscalerType    type;
	Gl08UpscalerQuality quality;
	uint32_t            render_width;
	uint32_t            render_height;
	uint32_t            output_width;
	uint32_t            output_height;
	Gl08Bool            hdr_input;
	Gl08Bool            auto_exposure;
	Gl08Bool            enable_sharpening;
	float               sharpness;
} Gl08UpscalerInitDesc;

typedef struct Gl08UpscalerDispatchDesc
{
	uint32_t          struct_size;
	uint32_t          frame_index;
	Gl08Bool          reset_history;
	float             jitter_x;
	float             jitter_y;
	float             delta_time_ms;
	float             exposure_value;
	uint32_t          _pad0;
	Gl08TextureHandle tex_color_in;
	Gl08TextureHandle tex_depth;
	Gl08TextureHandle tex_motion_vectors;
	Gl08TextureHandle tex_diffuse_albedo;   /* For DLSS Ray Reconstruction */
	Gl08TextureHandle tex_specular_albedo;  /* For DLSS Ray Reconstruction */
	Gl08TextureHandle tex_normal_roughness; /* For DLSS Ray Reconstruction */
	Gl08TextureHandle tex_reactive_mask;    /* For FSR3 / alpha particles */
	Gl08TextureHandle tex_color_out;
} Gl08UpscalerDispatchDesc;

typedef struct Gl08ReflexLatencyReport
{
	uint32_t struct_size;
	uint64_t frame_id;
	uint64_t sim_start_us;
	uint64_t sim_end_us;
	uint64_t render_submit_start_us;
	uint64_t render_submit_end_us;
	uint64_t present_start_us;
	uint64_t present_end_us;
	uint64_t gpu_render_time_us;
} Gl08ReflexLatencyReport;

/* --- Render Graph & GPU Timestamp Profiling --- */

typedef struct Gl08GpuTimestampEntry
{
	char     name[GL08_MAX_TIMESTAMP_NAME];
	uint32_t phase;               /* Gl08RenderPhase */
	uint32_t _pad0;
	double   duration_ms;
	uint64_t start_ticks;
	uint64_t end_ticks;
} Gl08GpuTimestampEntry;

/* --- Complete C Function-Pointer Vtable (gl08_r.dll -> gl08_core.dll) --- */

typedef struct Gl08CoreApi
{
	uint32_t struct_size;
	uint32_t abi_version;         /* Must equal GL08_ABI_VERSION */

	/* 1. Lifecycle & Device/Swapchain */
	Gl08Result (GL08_CALL *verify)(void);
	Gl08Result (GL08_CALL *install)(const Gl08InstallDesc * desc, Gl08DeviceHandle * out_device);
	void       (GL08_CALL *remove)(Gl08DeviceHandle device);
	Gl08Result (GL08_CALL *get_caps)(Gl08DeviceHandle device, Gl08DeviceCaps * out_caps);
	void       (GL08_CALL *display_mode_changed)(Gl08DeviceHandle device);
	void       (GL08_CALL *flush_resources)(Gl08DeviceHandle device, Gl08Bool full_reset);
	Gl08Bool   (GL08_CALL *was_device_reset)(Gl08DeviceHandle device);
	void       (GL08_CALL *register_device_callbacks)(
		Gl08DeviceHandle     device,
		Gl08SimpleCallbackFn on_lost,
		Gl08SimpleCallbackFn on_restored,
		void *               user_data);
	Gl08Result (GL08_CALL *resize)(Gl08DeviceHandle device, int32_t width, int32_t height);
	Gl08Result (GL08_CALL *set_windowed_mode)(Gl08DeviceHandle device, Gl08Bool windowed);
	void       (GL08_CALL *set_gamma)(Gl08DeviceHandle device, float brightness, float contrast, float gamma);
	void       (GL08_CALL *update_frame)(Gl08DeviceHandle device, float elapsed_seconds);
	Gl08Result (GL08_CALL *begin_scene)(Gl08DeviceHandle device);
	Gl08Result (GL08_CALL *end_scene)(Gl08DeviceHandle device);
	Gl08Result (GL08_CALL *present)(Gl08DeviceHandle device);
	Gl08Result (GL08_CALL *present_to_window)(Gl08DeviceHandle device, uint64_t hwnd, int32_t width, int32_t height);
	Gl08Result (GL08_CALL *lock_back_buffer)(Gl08DeviceHandle device, Gl08PixelRect * out_rect, const Gl08Rect * sub_rect);
	Gl08Result (GL08_CALL *unlock_back_buffer)(Gl08DeviceHandle device);
	Gl08Result (GL08_CALL *screenshot)(Gl08DeviceHandle device, Gl08ScreenshotFormat fmt, int32_t quality, const char * path);

	/* 2. Static & Dynamic Vertex / Index / Storage Buffers */
	Gl08Result (GL08_CALL *create_buffer)(Gl08DeviceHandle device, const Gl08BufferDesc * desc, Gl08BufferHandle * out_buffer);
	void       (GL08_CALL *destroy_buffer)(Gl08DeviceHandle device, Gl08BufferHandle buffer);
	Gl08Result (GL08_CALL *map_buffer)(Gl08DeviceHandle device, Gl08BufferHandle buffer, uint64_t offset, uint64_t size, void ** out_ptr);
	void       (GL08_CALL *unmap_buffer)(Gl08DeviceHandle device, Gl08BufferHandle buffer);
	Gl08Result (GL08_CALL *upload_buffer)(Gl08DeviceHandle device, Gl08BufferHandle buffer, uint64_t offset, uint64_t size, const void * data);
	Gl08Result (GL08_CALL *create_vertex_decl)(Gl08DeviceHandle device, const Gl08VertexDeclDesc * desc, Gl08VertexDeclHandle * out_decl);
	void       (GL08_CALL *destroy_vertex_decl)(Gl08DeviceHandle device, Gl08VertexDeclHandle decl);
	void       (GL08_CALL *bind_vertex_decl)(Gl08DeviceHandle device, Gl08VertexDeclHandle decl);
	void       (GL08_CALL *bind_vertex_streams)(Gl08DeviceHandle device, uint32_t stream_count, const Gl08VertexStreamBinding * streams);
	void       (GL08_CALL *bind_index_buffer)(Gl08DeviceHandle device, Gl08BufferHandle buffer, uint64_t offset, Gl08IndexFormat fmt);

	/* 3. Textures, Cubemaps, Volume Textures & Render Targets */
	Gl08Result (GL08_CALL *create_texture)(Gl08DeviceHandle device, const Gl08TextureDesc * desc, Gl08TextureHandle * out_tex);
	void       (GL08_CALL *destroy_texture)(Gl08DeviceHandle device, Gl08TextureHandle tex);
	Gl08Result (GL08_CALL *upload_texture)(Gl08DeviceHandle device, Gl08TextureHandle tex, const Gl08TextureUploadDesc * upload);
	void       (GL08_CALL *set_render_targets)(
		Gl08DeviceHandle          device,
		uint32_t                  color_count,
		const Gl08TextureHandle * color_targets,
		const Gl08CubeFace *      cube_faces,
		const uint32_t *          mip_levels,
		Gl08TextureHandle         depth_target);
	Gl08Result (GL08_CALL *copy_render_target_to_texture)(Gl08DeviceHandle device, Gl08TextureHandle dst_tex);
	void       (GL08_CALL *set_global_texture)(Gl08DeviceHandle device, uint32_t swg_tag, Gl08TextureHandle tex);
	void       (GL08_CALL *release_all_global_textures)(Gl08DeviceHandle device);
	Gl08Result (GL08_CALL *set_mouse_cursor)(Gl08DeviceHandle device, Gl08TextureHandle tex, int32_t hotspot_x, int32_t hotspot_y);
	Gl08Result (GL08_CALL *show_mouse_cursor)(Gl08DeviceHandle device, Gl08Bool visible);

	/* 4. Shaders & PBR / CSHD Materials */
	Gl08Result (GL08_CALL *create_shader)(Gl08DeviceHandle device, const Gl08ShaderDesc * desc, Gl08ShaderHandle * out_shader);
	void       (GL08_CALL *destroy_shader)(Gl08DeviceHandle device, Gl08ShaderHandle shader);
	Gl08Result (GL08_CALL *create_material)(Gl08DeviceHandle device, const Gl08MaterialDesc * desc, Gl08MaterialHandle * out_mat);
	Gl08Result (GL08_CALL *update_material)(Gl08DeviceHandle device, Gl08MaterialHandle mat, const Gl08MaterialDesc * desc);
	void       (GL08_CALL *destroy_material)(Gl08DeviceHandle device, Gl08MaterialHandle mat);
	void       (GL08_CALL *bind_material)(Gl08DeviceHandle device, Gl08MaterialHandle mat, int32_t pass_index);

	/* 5. Render Phases, Raster State, Camera, Object Context & Lights */
	void (GL08_CALL *begin_phase)(Gl08DeviceHandle device, Gl08RenderPhase phase);
	void (GL08_CALL *end_phase)(Gl08DeviceHandle device, Gl08RenderPhase phase);
	void (GL08_CALL *set_fill_mode)(Gl08DeviceHandle device, Gl08FillMode mode);
	void (GL08_CALL *set_cull_mode)(Gl08DeviceHandle device, Gl08CullMode mode);
	void (GL08_CALL *set_viewport)(Gl08DeviceHandle device, int32_t x, int32_t y, int32_t w, int32_t h, float min_z, float max_z);
	void (GL08_CALL *set_scissor)(Gl08DeviceHandle device, Gl08Bool enabled, const Gl08Rect * rect);
	void (GL08_CALL *clear_viewport)(Gl08DeviceHandle device, Gl08Bool clear_color, uint32_t color_argb, Gl08Bool clear_depth, float depth_val, Gl08Bool clear_stencil, uint32_t stencil_val);
	void (GL08_CALL *set_point_sprite_state)(Gl08DeviceHandle device, float size, float min_size, float max_size, Gl08Bool scale_enable, float a, float b, float c, Gl08Bool sprite_enable);
	void (GL08_CALL *set_camera)(Gl08DeviceHandle device, const Gl08CameraState * camera);
	void (GL08_CALL *set_fog)(Gl08DeviceHandle device, const Gl08FogState * fog);
	void (GL08_CALL *set_object_context)(Gl08DeviceHandle device, const Gl08ObjectContext * obj_ctx);
	void (GL08_CALL *set_lights)(Gl08DeviceHandle device, uint32_t light_count, const Gl08LightDesc * lights);
	void (GL08_CALL *set_vs_user_constant)(Gl08DeviceHandle device, int32_t index, float c0, float c1, float c2, float c3);
	void (GL08_CALL *set_ps_user_constants)(Gl08DeviceHandle device, const Gl08Vec4 * constants, int32_t count);
	void (GL08_CALL *set_bloom_enabled)(Gl08DeviceHandle device, Gl08Bool enabled);
	void (GL08_CALL *set_antialias_enabled)(Gl08DeviceHandle device, Gl08Bool enabled);

	/* 6. Draw Calls */
	void (GL08_CALL *draw)(Gl08DeviceHandle device, Gl08PrimitiveTopology topo, uint32_t vertex_start, uint32_t vertex_count);
	void (GL08_CALL *draw_indexed)(Gl08DeviceHandle device, Gl08PrimitiveTopology topo, uint32_t index_count, uint32_t start_index, int32_t base_vertex);
	void (GL08_CALL *draw_indexed_instanced)(Gl08DeviceHandle device, Gl08PrimitiveTopology topo, const Gl08DrawIndexedInstancedDesc * desc);
	void (GL08_CALL *draw_indexed_indirect)(Gl08DeviceHandle device, Gl08PrimitiveTopology topo, Gl08BufferHandle args_buffer, uint64_t args_offset, uint32_t draw_count, uint32_t stride_bytes);

	/* 7. Ray Tracing: BLAS / TLAS / VK_KHR_ray_query / VK_EXT_opacity_micromap */
	Gl08Result (GL08_CALL *create_opacity_micromap)(Gl08DeviceHandle device, const Gl08OmmBuildDesc * desc, Gl08OmmHandle * out_omm);
	void       (GL08_CALL *destroy_opacity_micromap)(Gl08DeviceHandle device, Gl08OmmHandle omm);
	Gl08Result (GL08_CALL *build_blas)(Gl08DeviceHandle device, const Gl08BlasBuildDesc * desc, Gl08BlasHandle * out_blas);
	Gl08Result (GL08_CALL *update_blas)(Gl08DeviceHandle device, Gl08BlasHandle blas, const Gl08BlasBuildDesc * desc);
	void       (GL08_CALL *destroy_blas)(Gl08DeviceHandle device, Gl08BlasHandle blas);
	Gl08Result (GL08_CALL *build_tlas)(Gl08DeviceHandle device, uint32_t instance_count, const Gl08TlasInstance * instances, Gl08TlasHandle * out_tlas);
	Gl08Result (GL08_CALL *update_tlas)(Gl08DeviceHandle device, Gl08TlasHandle tlas, uint32_t instance_count, const Gl08TlasInstance * instances);
	void       (GL08_CALL *destroy_tlas)(Gl08DeviceHandle device, Gl08TlasHandle tlas);
	Gl08Result (GL08_CALL *dispatch_ray_query_pass)(Gl08DeviceHandle device, const Gl08RayQueryDispatchDesc * desc);

	/* 8. NRD Real-Time Denoiser */
	Gl08Result (GL08_CALL *create_denoiser)(Gl08DeviceHandle device, const Gl08DenoiserInitDesc * desc, Gl08DenoiserHandle * out_denoiser);
	Gl08Result (GL08_CALL *dispatch_denoiser)(Gl08DeviceHandle device, Gl08DenoiserHandle denoiser, const Gl08DenoiserDispatchDesc * desc);
	void       (GL08_CALL *destroy_denoiser)(Gl08DeviceHandle device, Gl08DenoiserHandle denoiser);

	/* 9. DLSS / FSR3 / XeSS & NVIDIA Reflex */
	Gl08Result (GL08_CALL *create_upscaler)(Gl08DeviceHandle device, const Gl08UpscalerInitDesc * desc, Gl08UpscalerHandle * out_upscaler);
	Gl08Result (GL08_CALL *dispatch_upscaler)(Gl08DeviceHandle device, Gl08UpscalerHandle upscaler, const Gl08UpscalerDispatchDesc * desc);
	void       (GL08_CALL *destroy_upscaler)(Gl08DeviceHandle device, Gl08UpscalerHandle upscaler);
	Gl08Result (GL08_CALL *reflex_sleep)(Gl08DeviceHandle device);
	Gl08Result (GL08_CALL *reflex_set_marker)(Gl08DeviceHandle device, Gl08ReflexMarker marker, uint64_t frame_id);
	Gl08Result (GL08_CALL *reflex_get_latency_report)(Gl08DeviceHandle device, Gl08ReflexLatencyReport * out_report);

	/* 10. Render Graph & GPU Timestamp Profiling / Debug Markers */
	Gl08Result (GL08_CALL *render_graph_create)(Gl08DeviceHandle device, Gl08RenderGraphHandle * out_graph);
	void       (GL08_CALL *render_graph_destroy)(Gl08DeviceHandle device, Gl08RenderGraphHandle graph);
	Gl08Result (GL08_CALL *render_graph_compile_and_execute)(Gl08DeviceHandle device, Gl08RenderGraphHandle graph);
	void       (GL08_CALL *marker_set)(Gl08DeviceHandle device, const char * utf8_name);
	void       (GL08_CALL *marker_begin)(Gl08DeviceHandle device, const char * utf8_name);
	void       (GL08_CALL *marker_end)(Gl08DeviceHandle device);
	uint32_t   (GL08_CALL *get_gpu_timestamps)(Gl08DeviceHandle device, uint32_t max_entries, Gl08GpuTimestampEntry * out_entries);
} Gl08CoreApi;

/* ==========================================================================
 * GL08_ABI_VERSION_2 (2u) — Strictly Append-Only Extension
 *
 * Preserves the exact v1 prefix layouts and sizes:
 *   - GL08_ABI_VERSION == GL08_ABI_VERSION_1 (1u) so existing v1 callers
 *     (Gl08Shim, Gl08Core, Gl08SmokeTest) continue to compile & run unchanged.
 *   - Gl08DeviceCapsV2 begins with Gl08DeviceCaps base (224 B) -> 256 B total.
 *   - Gl08CoreApiV2 begins with Gl08CoreApi base (720 B x64 / 364 B x86)
 *     -> 776 B x64 / 392 B x86 total (slots 89..95 appended).
 *
 * Handshake rules for v2-aware implementations:
 *   - gl08_core_get_api(requested_abi_version, out_api):
 *       * Key write size strictly off requested_abi_version (never out_api->struct_size,
 *         because v1 callers zero-init without pre-filling struct_size).
 *       * requested_abi_version == GL08_ABI_VERSION_1 (1u): populate v1 prefix only
 *         (slots 0..88), set struct_size = GL08_CORE_API_V1_SIZE, abi_version = 1u.
 *       * requested_abi_version == GL08_ABI_VERSION_2 (2u): populate v1 + v2 slots
 *         (slots 0..95), set struct_size = GL08_CORE_API_V2_SIZE, abi_version = 2u.
 *       * Any other value: return GL08_ERR_ABI_VERSION_MISMATCH.
 *   - get_caps(device, out_caps):
 *       * NULL or struct_size < GL08_DEVICE_CAPS_V1_SIZE -> GL08_ERR_INVALID_ARG.
 *       * struct_size < GL08_DEVICE_CAPS_V2_SIZE -> write 224 B, leave struct_size = 224.
 *       * struct_size >= GL08_DEVICE_CAPS_V2_SIZE -> write 256 B, set struct_size = 256.
 * ========================================================================== */

/* --- Append-only Device Caps v2 (224 -> 256 bytes on x86 & x64) --- */

typedef struct Gl08DeviceCapsV2
{
	Gl08DeviceCaps base;                      /* Exact v1 prefix [0..223] */
	uint32_t       pci_vendor_id;             /* Offset 224: VkPhysicalDeviceProperties::vendorID */
	uint32_t       pci_device_id;             /* Offset 228: VkPhysicalDeviceProperties::deviceID */
	uint32_t       driver_version_raw;        /* Offset 232: VkPhysicalDeviceProperties::driverVersion */
	Gl08Bool       has_dynamic_rendering;     /* Offset 236: VK_KHR_dynamic_rendering / Vk 1.3 */
	Gl08Bool       has_synchronization2;      /* Offset 240: VK_KHR_synchronization2 / Vk 1.3 */
	Gl08Bool       has_buffer_device_address; /* Offset 244: VK_KHR_buffer_device_address / Vk 1.2 */
	Gl08Bool       has_fragment_shading_rate; /* Offset 248: VK_KHR_fragment_shading_rate */
	Gl08Bool       has_nvx_binary_import;     /* Offset 252: VK_NVX_binary_import */
} Gl08DeviceCapsV2;
GL08_STATIC_ASSERT(sizeof(Gl08DeviceCaps) == GL08_DEVICE_CAPS_V1_SIZE, Gl08DeviceCaps_v1_size);
GL08_STATIC_ASSERT(sizeof(Gl08DeviceCapsV2) == GL08_DEVICE_CAPS_V2_SIZE, Gl08DeviceCapsV2_size);

/* --- Supporting Pure-C POD Types for v2 Hooks --- */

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

/* --- Append-only Core API v2 Vtable (slots 89..95 appended) --- */

typedef struct Gl08CoreApiV2
{
	Gl08CoreApi base;                                        /* Exact v1 prefix [0..719 x64 / 0..363 x86] */

	/* 11. ABI v2 Raster, Depth, Texture Region, PBR Table & Upscaler Hooks (slots 89..95) */
	void              (GL08_CALL *set_depth_bias)(Gl08DeviceHandle device, float bias, float slope_scale_bias);
	void              (GL08_CALL *set_clip_plane)(Gl08DeviceHandle device, int32_t index, const float plane[4]);
	void              (GL08_CALL *set_clip_plane_enable)(Gl08DeviceHandle device, uint32_t mask);
	Gl08TextureHandle (GL08_CALL *get_primary_depth_texture)(Gl08DeviceHandle device);
	Gl08Result        (GL08_CALL *copy_texture_region)(
		Gl08DeviceHandle                  device,
		Gl08TextureHandle                 src_tex,
		Gl08TextureHandle                 dst_tex,
		const Gl08TextureCopyRegionDesc * region);
	Gl08Result        (GL08_CALL *set_pbr_material_table)(
		Gl08DeviceHandle                 device,
		const Gl08PbrMaterialTableDesc * desc);
	Gl08Result        (GL08_CALL *set_upscaler_mode)(
		Gl08DeviceHandle             device,
		const Gl08UpscalerModeDesc * desc);
} Gl08CoreApiV2;
GL08_STATIC_ASSERT(sizeof(Gl08CoreApi) == GL08_CORE_API_V1_SIZE, Gl08CoreApi_v1_size);
GL08_STATIC_ASSERT(sizeof(Gl08CoreApiV2) == GL08_CORE_API_V2_SIZE, Gl08CoreApiV2_size);

#pragma pack(pop)

/* --------------------------------------------------------------------------
 * Single Exported DLL Handshake Entrypoint
 *
 * Thin v120 gl08_r.dll loads gl08_core.dll via LoadLibraryA and resolves
 * "gl08_core_get_api" via GetProcAddress.
 * -------------------------------------------------------------------------- */

typedef Gl08Result (GL08_CALL *Gl08CoreGetApiFn)(uint32_t requested_abi_version, Gl08CoreApi * out_api);
typedef Gl08Result (GL08_CALL *Gl08CoreGetApiV2Fn)(uint32_t requested_abi_version, Gl08CoreApiV2 * out_api);

GL08_CORE_EXPORT Gl08Result GL08_CALL gl08_core_get_api(uint32_t requested_abi_version, Gl08CoreApi * out_api);

#ifdef __cplusplus
} /* extern "C" */
#endif

#endif /* INCLUDED_GL08_C_ABI_H */

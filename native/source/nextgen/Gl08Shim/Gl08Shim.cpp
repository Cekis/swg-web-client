// ======================================================================
//
// Gl08Shim.cpp
//
// Thin VS2013 (v120) C++11 ABI-firewall shim (`gl08_r.dll`).
// Dynamically loads `gl08_core.dll` via LoadLibraryA("gl08_core.dll"),
// performs strict GL08_ABI_VERSION handshake via `gl08_core_get_api`,
// implements the complete `Gl_api` vtable (including all 10 NextGen
// extension pointers), and degrades gracefully with diagnostics if
// `gl08_core.dll` is absent or ABI-mismatched.
//
// Strict VS2013 (v120) C++11 compliance; ZERO modern Vulkan headers.
//
// ======================================================================

#include "Gl08Shim.h"
#include "Gl08GraphicsData.h"

#include "clientGraphics/Light.h"
#include "clientGraphics/ShaderCapability.h"
#include "sharedMath/PackedArgb.h"
#include "sharedMath/Transform.h"
#include "sharedMath/Vector.h"
#include "sharedMath/VectorArgb.h"
#include "sharedMath/VectorRgba.h"

#include <algorithm>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

#if defined(_WIN32)
#  ifndef WIN32_LEAN_AND_MEAN
#    define WIN32_LEAN_AND_MEAN
#  endif
#  ifndef NOMINMAX
#    define NOMINMAX
#  endif
#  include <windows.h>
#endif

// ======================================================================
// Internal State
// ======================================================================

namespace Gl08ShimNamespace
{
	static const char * const kCoreDllName       = "gl08_core.dll";
	static const char * const kCoreEntrypoint    = "gl08_core_get_api";
	static const char * const kShimLogFile       = "gl08_shim.log";
	static const int          kMaxClipPlanes     = 6;

	static Gl_api              s_glApi;
	static bool                s_glApiInitialized  = false;

#if defined(_WIN32)
	static HMODULE             s_coreModule        = NULL;
#endif
	static Gl08CoreApi         s_coreApi;
	static Gl08DeviceHandle    s_device            = GL08_INVALID_HANDLE;
	static Gl08DeviceCaps      s_deviceCaps;
	static Gl08ShimCoreStatus  s_coreStatus        = GL08_SHIM_CORE_UNLOADED;
	static uint32_t            s_reportedAbiVer    = 0u;
	static bool                s_fallbackNullCore  = false;
	static bool                s_installed         = false;

	// Window / backbuffer dimensions
	static int                 s_backbufferWidth   = 1280;
	static int                 s_backbufferHeight  = 720;
	static void              (*s_windowedModeChanged)(bool windowed) = NULL;

	// Device lost / restored callback fan-out
	static std::vector<Gl_api::CallbackFunction> s_lostCallbacks;
	static std::vector<Gl_api::CallbackFunction> s_restoredCallbacks;

	// Cached camera & frame state for Gl08CameraState marshaling
	static Gl08CameraState     s_cameraState;
	static uint32_t            s_frameIndex        = 0u;
	static float               s_lastDeltaSeconds  = 1.0f / 60.0f;
	static bool                s_hasPrevCamera     = false;

	// Cached object context for Gl08ObjectContext marshaling
	static Gl08ObjectContext   s_objectCtx;

	// Cached point-sprite state (SWG sets individual scalars; ABI takes struct call)
	struct PointSpriteState
	{
		float size;
		float minSize;
		float maxSize;
		bool  scaleEnable;
		float scaleA;
		float scaleB;
		float scaleC;
		bool  spriteEnable;
	};
	static PointSpriteState    s_pointState = { 1.0f, 1.0f, 64.0f, false, 1.0f, 0.0f, 0.0f, false };

	// Cached render phase state
	static bool                s_inPhase           = false;
	static Gl08RenderPhase     s_currentPhase      = GL08_PHASE_PRE_FRAME;

	// Cached raster/clip state (pending ABI v2 forwarding slots)
	static float               s_depthBias         = 0.0f;
	static float               s_slopeScaleBias    = 0.0f;
	static float               s_clipPlanes[kMaxClipPlanes][4];
	static uint32_t            s_clipPlaneMask     = 0u;
	static Texture *           s_primaryDepthTex   = NULL;

	// Bound vertex/index tracking for draw call vertex/index count translation
	static int                 s_boundVertexCount  = 0;
	static int                 s_boundIndexCount   = 0;
	static Gl08VertexStreamBinding s_boundStream0;
	static Gl08BufferHandle    s_instanceBuffer    = GL08_INVALID_HANDLE;
	static uint64_t            s_instanceBufBytes  = 0u;

	// Video capture buffer fallback (PRODUCTION == 0)
	static int                 s_videoBufWidth     = 0;
	static int                 s_videoBufHeight    = 0;
	static std::vector<uint8_t> s_videoBufData;

	// Debug stats
#ifdef _DEBUG
	static bool                s_debugTexturesEnabled   = true;
	static bool                s_debugShowMipmapLevels  = false;
	static bool *              s_debugBadVbVsFlag       = NULL;
	static int                 s_debugVertices          = 0;
	static int                 s_debugPoints            = 0;
	static int                 s_debugLines             = 0;
	static int                 s_debugTriangles         = 0;
	static int                 s_debugCalls             = 0;
#endif

	// ------------------------------------------------------------------
	// Utility helpers
	// ------------------------------------------------------------------

	static void copyTransform(Gl08Mat3x4 & dst, const Transform & src)
	{
		const Transform::matrix_t & m = src.getMatrix();
		for (int r = 0; r < 3; ++r)
		{
			for (int c = 0; c < 4; ++c)
				dst.m[r][c] = m[r][c];
		}
	}

	static void copyMatrix4x4(Gl08Mat4x4 & dst, const GlMatrix4x4 & src)
	{
		std::memcpy(dst.m, src.matrix, sizeof(dst.m));
	}

	static void setIdentity3x4(Gl08Mat3x4 & dst)
	{
		std::memset(&dst, 0, sizeof(dst));
		dst.m[0][0] = 1.0f;
		dst.m[1][1] = 1.0f;
		dst.m[2][2] = 1.0f;
	}

	static void setIdentity4x4(Gl08Mat4x4 & dst)
	{
		std::memset(&dst, 0, sizeof(dst));
		dst.m[0][0] = 1.0f;
		dst.m[1][1] = 1.0f;
		dst.m[2][2] = 1.0f;
		dst.m[3][3] = 1.0f;
	}

	static bool isEnvFlagEnabled(const char * name)
	{
		const char * val = std::getenv(name);
		return val && (val[0] == '1' || val[0] == 'y' || val[0] == 'Y' || val[0] == 't' || val[0] == 'T');
	}

	static const char * logLevelName(int32_t level)
	{
		switch (level)
		{
		case 0:  return "INFO";
		case 1:  return "WARN";
		case 2:  return "ERR ";
		default: return "DBG ";
		}
	}

	static void writeLogLine(int32_t level, const char * msg)
	{
		char line[1024];
		_snprintf(line, sizeof(line), "[gl08_r][%s] %s\n", logLevelName(level), msg ? msg : "");
		line[sizeof(line) - 1] = '\0';

#if defined(_WIN32)
		OutputDebugStringA(line);
#endif
		FILE * fp = std::fopen(kShimLogFile, "a");
		if (fp)
		{
			std::fputs(line, fp);
			std::fclose(fp);
		}
	}

	static void GL08_CALL coreLogTrampoline(int32_t level, const char * message, void * /*user_data*/)
	{
		writeLogLine(level, message);
	}

	static void GL08_CALL coreWindowedChangedTrampoline(Gl08Bool windowed, void * /*user_data*/)
	{
		if (s_windowedModeChanged)
			s_windowedModeChanged(windowed != GL08_FALSE);
	}

	static void GL08_CALL coreDeviceLostTrampoline(void * /*user_data*/)
	{
		for (size_t i = 0; i < s_lostCallbacks.size(); ++i)
		{
			if (s_lostCallbacks[i])
				s_lostCallbacks[i]();
		}
	}

	static void GL08_CALL coreDeviceRestoredTrampoline(void * /*user_data*/)
	{
		for (size_t i = 0; i < s_restoredCallbacks.size(); ++i)
		{
			if (s_restoredCallbacks[i])
				s_restoredCallbacks[i]();
		}
	}

	static void resetCachedState()
	{
		std::memset(&s_cameraState, 0, sizeof(s_cameraState));
		s_cameraState.struct_size = static_cast<uint32_t>(sizeof(s_cameraState));
		setIdentity3x4(s_cameraState.world_to_camera);
		setIdentity3x4(s_cameraState.prev_world_to_camera);
		setIdentity4x4(s_cameraState.projection);
		setIdentity4x4(s_cameraState.prev_projection);
		s_cameraState.near_plane = 0.25f;
		s_cameraState.far_plane = 4096.0f;
		s_cameraState.aspect_ratio = 16.0f / 9.0f;
		s_cameraState.delta_time_seconds = s_lastDeltaSeconds;

		std::memset(&s_objectCtx, 0, sizeof(s_objectCtx));
		s_objectCtx.struct_size = static_cast<uint32_t>(sizeof(s_objectCtx));
		setIdentity3x4(s_objectCtx.obj_to_world);
		setIdentity3x4(s_objectCtx.prev_obj_to_world);
		s_objectCtx.scale.x = s_objectCtx.scale.y = s_objectCtx.scale.z = 1.0f;
		s_objectCtx.prev_scale.x = s_objectCtx.prev_scale.y = s_objectCtx.prev_scale.z = 1.0f;
		s_objectCtx.alpha_fade_opacity = 1.0f;

		std::memset(&s_boundStream0, 0, sizeof(s_boundStream0));
		std::memset(s_clipPlanes, 0, sizeof(s_clipPlanes));
		s_clipPlaneMask = 0u;
		s_depthBias = 0.0f;
		s_slopeScaleBias = 0.0f;
		s_hasPrevCamera = false;
		s_inPhase = false;
		s_currentPhase = GL08_PHASE_PRE_FRAME;
	}

	static bool hasCoreDevice()
	{
		return (s_coreStatus == GL08_SHIM_CORE_LOADED_OK) && (s_device != GL08_INVALID_HANDLE);
	}

	static uint32_t primitiveToVertexCount(Gl08PrimitiveTopology topo, int primitiveCount)
	{
		if (primitiveCount <= 0)
			return 0u;
		const uint32_t p = static_cast<uint32_t>(primitiveCount);
		switch (topo)
		{
		case GL08_TOPO_POINT_LIST:     return p;
		case GL08_TOPO_LINE_LIST:      return p * 2u;
		case GL08_TOPO_LINE_STRIP:     return p + 1u;
		case GL08_TOPO_TRIANGLE_LIST:  return p * 3u;
		case GL08_TOPO_TRIANGLE_STRIP: return p + 2u;
		case GL08_TOPO_TRIANGLE_FAN:   return p + 2u;
		case GL08_TOPO_QUAD_LIST:      return p * 4u;
		default:                       return 0u;
		}
	}

	static Gl08RenderPhase mapPhaseTag(Tag phase)
	{
		switch (phase)
		{
		case TAG(C,S,M,S):
		case TAG(S,H,A,D): return GL08_PHASE_SHADOW_CSM;
		case TAG(D,P,T,H):
		case TAG(Z,P,R,E): return GL08_PHASE_DEPTH_PREPASS;
		case TAG(G,B,U,F): return GL08_PHASE_GBUFFER;
		case TAG(T,L,A,S): return GL08_PHASE_TLAS_UPDATE;
		case TAG(R,T,G,I): return GL08_PHASE_RT_GI_REFL;
		case TAG(N,R,D,0): return GL08_PHASE_DENOISE_NRD;
		case TAG(M,A,I,N): return GL08_PHASE_OPAQUE_LIT;
		case TAG(S,K,Y,0):
		case TAG(E,N,V,R): return GL08_PHASE_SKY_ATMOS;
		case TAG(W,A,T,R): return GL08_PHASE_WATER;
		case TAG(A,L,P,H):
		case TAG(T,R,N,S): return GL08_PHASE_TRANSPARENT;
		case TAG(V,O,L,M): return GL08_PHASE_VOLUMETRICS;
		case TAG(U,P,S,C): return GL08_PHASE_UPSCALER;
		case TAG(P,O,S,T): return GL08_PHASE_POST_PROCESS;
		case TAG(U,I,0,0):
		case TAG(U,I,2,D): return GL08_PHASE_UI_OVERLAY;
		default:
			if (static_cast<uint32_t>(phase) < static_cast<uint32_t>(GL08_PHASE_COUNT))
				return static_cast<Gl08RenderPhase>(phase);
			return GL08_PHASE_OPAQUE_LIT;
		}
	}

	static bool ensureCoreLoaded()
	{
		if (s_coreStatus == GL08_SHIM_CORE_LOADED_OK)
			return true;

		if (s_fallbackNullCore)
			return true;

		// Allow explicit env-var null-core bring-up mode (e.g., CI / ABI check)
		if (isEnvFlagEnabled("GL08_SHIM_ALLOW_FALLBACK_NULL_CORE"))
			s_fallbackNullCore = true;

#if defined(_WIN32)
		if (!s_coreModule)
		{
			s_coreModule = LoadLibraryA(kCoreDllName);
			if (!s_coreModule)
			{
				const DWORD err = GetLastError();
				s_coreStatus = GL08_SHIM_CORE_DLL_MISSING;
				gl08Log(s_fallbackNullCore ? 1 : 2,
					"Failed to LoadLibraryA(\"%s\") (Win32 error %lu).%s",
					kCoreDllName,
					static_cast<unsigned long>(err),
					s_fallbackNullCore ? " Running in null-core fallback mode." : "");
				return s_fallbackNullCore;
			}
		}

		Gl08CoreGetApiFn getCoreApi = reinterpret_cast<Gl08CoreGetApiFn>(
			GetProcAddress(s_coreModule, kCoreEntrypoint));
		if (!getCoreApi)
		{
			s_coreStatus = GL08_SHIM_CORE_ENTRYPOINT_MISSING;
			gl08Log(s_fallbackNullCore ? 1 : 2,
				"GetProcAddress(\"%s\", \"%s\") returned NULL.%s",
				kCoreDllName,
				kCoreEntrypoint,
				s_fallbackNullCore ? " Running in null-core fallback mode." : "");
			FreeLibrary(s_coreModule);
			s_coreModule = NULL;
			return s_fallbackNullCore;
		}

		std::memset(&s_coreApi, 0, sizeof(s_coreApi));
		const Gl08Result res = getCoreApi(GL08_ABI_VERSION, &s_coreApi);
		s_reportedAbiVer = s_coreApi.abi_version;

		if (res == GL08_ERR_ABI_VERSION_MISMATCH || s_coreApi.abi_version != GL08_ABI_VERSION)
		{
			s_coreStatus = GL08_SHIM_CORE_ABI_MISMATCH;
			gl08Log(s_fallbackNullCore ? 1 : 2,
				"ABI version mismatch loading %s: shim requested v%u, core reported v%u (result=%d).%s",
				kCoreDllName,
				static_cast<unsigned>(GL08_ABI_VERSION),
				static_cast<unsigned>(s_coreApi.abi_version),
				static_cast<int>(res),
				s_fallbackNullCore ? " Running in null-core fallback mode." : "");
			std::memset(&s_coreApi, 0, sizeof(s_coreApi));
			FreeLibrary(s_coreModule);
			s_coreModule = NULL;
			return s_fallbackNullCore;
		}

		if (res != GL08_OK || s_coreApi.struct_size < sizeof(Gl08CoreApi))
		{
			s_coreStatus = GL08_SHIM_CORE_INIT_FAILED;
			gl08Log(s_fallbackNullCore ? 1 : 2,
				"Invalid Gl08CoreApi returned by %s (result=%d, struct_size=%u, expected>=%u).%s",
				kCoreDllName,
				static_cast<int>(res),
				static_cast<unsigned>(s_coreApi.struct_size),
				static_cast<unsigned>(sizeof(Gl08CoreApi)),
				s_fallbackNullCore ? " Running in null-core fallback mode." : "");
			std::memset(&s_coreApi, 0, sizeof(s_coreApi));
			FreeLibrary(s_coreModule);
			s_coreModule = NULL;
			return s_fallbackNullCore;
		}

		s_coreStatus = GL08_SHIM_CORE_LOADED_OK;
		gl08Log(0, "Loaded %s successfully (ABI v%u, Gl08CoreApi size=%u).",
			kCoreDllName,
			static_cast<unsigned>(s_coreApi.abi_version),
			static_cast<unsigned>(s_coreApi.struct_size));
		return true;
#else
		s_coreStatus = GL08_SHIM_CORE_DLL_MISSING;
		gl08Log(1, "Non-Win32 build: %s dynamic loading unavailable.%s",
			kCoreDllName,
			s_fallbackNullCore ? " Running in null-core fallback mode." : "");
		return s_fallbackNullCore;
#endif
	}

	static void unloadCoreDll()
	{
		std::memset(&s_coreApi, 0, sizeof(s_coreApi));
		s_device = GL08_INVALID_HANDLE;
#if defined(_WIN32)
		if (s_coreModule)
		{
			FreeLibrary(s_coreModule);
			s_coreModule = NULL;
		}
#endif
		if (s_coreStatus == GL08_SHIM_CORE_LOADED_OK)
			s_coreStatus = GL08_SHIM_CORE_UNLOADED;
	}

	static void recordDrawStats(Gl08PrimitiveTopology topo, int primitiveCount)
	{
#ifdef _DEBUG
		if (primitiveCount <= 0)
			return;
		++s_debugCalls;
		switch (topo)
		{
		case GL08_TOPO_POINT_LIST:
			s_debugPoints += primitiveCount;
			s_debugVertices += primitiveCount;
			break;
		case GL08_TOPO_LINE_LIST:
			s_debugLines += primitiveCount;
			s_debugVertices += primitiveCount * 2;
			break;
		case GL08_TOPO_LINE_STRIP:
			s_debugLines += primitiveCount;
			s_debugVertices += primitiveCount + 1;
			break;
		case GL08_TOPO_TRIANGLE_LIST:
			s_debugTriangles += primitiveCount;
			s_debugVertices += primitiveCount * 3;
			break;
		case GL08_TOPO_TRIANGLE_STRIP:
		case GL08_TOPO_TRIANGLE_FAN:
			s_debugTriangles += primitiveCount;
			s_debugVertices += primitiveCount + 2;
			break;
		case GL08_TOPO_QUAD_LIST:
			s_debugTriangles += primitiveCount * 2;
			s_debugVertices += primitiveCount * 4;
			break;
		default:
			break;
		}
#else
		(void)topo;
		(void)primitiveCount;
#endif
	}

	static void flushPointSpriteState()
	{
		if (hasCoreDevice() && s_coreApi.set_point_sprite_state)
		{
			s_coreApi.set_point_sprite_state(
				s_device,
				s_pointState.size,
				s_pointState.minSize,
				s_pointState.maxSize,
				s_pointState.scaleEnable ? GL08_TRUE : GL08_FALSE,
				s_pointState.scaleA,
				s_pointState.scaleB,
				s_pointState.scaleC,
				s_pointState.spriteEnable ? GL08_TRUE : GL08_FALSE);
		}
	}

	static void flushCameraState()
	{
		if (hasCoreDevice() && s_coreApi.set_camera)
			s_coreApi.set_camera(s_device, &s_cameraState);
	}

	static void flushObjectContext()
	{
		if (hasCoreDevice() && s_coreApi.set_object_context)
			s_coreApi.set_object_context(s_device, &s_objectCtx);
	}

	static void dispatchDraw(Gl08PrimitiveTopology topo, int startVertex, int primitiveCount)
	{
		if (primitiveCount <= 0)
			return;
		recordDrawStats(topo, primitiveCount);
		if (hasCoreDevice() && s_coreApi.draw)
			s_coreApi.draw(s_device, topo, static_cast<uint32_t>(startVertex), primitiveToVertexCount(topo, primitiveCount));
	}

	static void dispatchDrawIndexed(Gl08PrimitiveTopology topo, int baseIndex, int startIndex, int primitiveCount)
	{
		if (primitiveCount <= 0)
			return;
		recordDrawStats(topo, primitiveCount);
		if (hasCoreDevice() && s_coreApi.draw_indexed)
			s_coreApi.draw_indexed(s_device, topo, primitiveToVertexCount(topo, primitiveCount), static_cast<uint32_t>(startIndex), baseIndex);
	}

	static void convertUtf16ToUtf8(const WCHAR * src, char * dst, size_t dstBytes)
	{
		if (!dst || dstBytes == 0u)
			return;
		dst[0] = '\0';
		if (!src)
			return;
#if defined(_WIN32)
		WideCharToMultiByte(CP_UTF8, 0, src, -1, dst, static_cast<int>(dstBytes), NULL, NULL);
		dst[dstBytes - 1u] = '\0';
#else
		size_t i = 0u;
		while (i + 1u < dstBytes && src[i] != 0)
		{
			dst[i] = (src[i] < 128) ? static_cast<char>(src[i]) : '?';
			++i;
		}
		dst[i] = '\0';
#endif
	}

	// ==================================================================
	// Gl_api Callback Implementations
	// ==================================================================

	static bool api_verify()
	{
		if (!ensureCoreLoaded())
			return false;

		if (s_coreStatus != GL08_SHIM_CORE_LOADED_OK)
			return s_fallbackNullCore;

		if (!s_coreApi.verify)
		{
			gl08Log(2, "gl08_core.dll missing verify() callback.");
			return s_fallbackNullCore;
		}

		const Gl08Result res = s_coreApi.verify();
		if (res != GL08_OK)
		{
			gl08Log(s_fallbackNullCore ? 1 : 2, "gl08_core.verify() failed with result %d.", static_cast<int>(res));
			return s_fallbackNullCore;
		}

		return true;
	}

	static bool api_install(Gl_install * glInstall)
	{
		if (!glInstall)
		{
			gl08Log(2, "install() called with NULL Gl_install descriptor.");
			return false;
		}

		if (!ensureCoreLoaded())
			return false;

		Gl08VertexDescriptorCache::install();
		Gl08HandleRegistry::install();
		resetCachedState();

		s_backbufferWidth = (glInstall->width > 0) ? glInstall->width : 1280;
		s_backbufferHeight = (glInstall->height > 0) ? glInstall->height : 720;
		s_windowedModeChanged = glInstall->windowedModeChanged;
		std::memset(&s_deviceCaps, 0, sizeof(s_deviceCaps));
		s_deviceCaps.struct_size = static_cast<uint32_t>(sizeof(s_deviceCaps));

		if (s_coreStatus == GL08_SHIM_CORE_LOADED_OK && s_coreApi.install)
		{
			Gl08InstallDesc desc;
			std::memset(&desc, 0, sizeof(desc));
			desc.struct_size             = static_cast<uint32_t>(sizeof(desc));
			desc.abi_version             = GL08_ABI_VERSION;
			desc.native_hwnd             = static_cast<uint64_t>(reinterpret_cast<uintptr_t>(glInstall->window));
			desc.native_hinstance        = 0u;
			desc.width                   = static_cast<int32_t>(glInstall->width);
			desc.height                  = static_cast<int32_t>(glInstall->height);
			desc.color_bit_depth         = static_cast<int32_t>(glInstall->colorBufferBitDepth);
			desc.alpha_bit_depth         = static_cast<int32_t>(glInstall->alphaBufferBitDepth);
			desc.depth_bit_depth         = static_cast<int32_t>(glInstall->zBufferBitDepth);
			desc.stencil_bit_depth       = static_cast<int32_t>(glInstall->stencilBufferBitDepth);
			desc.windowed                = glInstall->windowed ? GL08_TRUE : GL08_FALSE;
			desc.borderless_window       = glInstall->borderlessWindow ? GL08_TRUE : GL08_FALSE;
			desc.engine_owns_window      = glInstall->engineOwnsWindow ? GL08_TRUE : GL08_FALSE;
			desc.skip_initial_clear      = glInstall->skipInitialClearViewport ? GL08_TRUE : GL08_FALSE;
			desc.window_x                = static_cast<int32_t>(glInstall->windowX);
			desc.window_y                = static_cast<int32_t>(glInstall->windowY);
			desc.enable_vsync            = GL08_FALSE;
			desc.enable_hdr_swapchain    = GL08_FALSE;
#ifdef _DEBUG
			desc.enable_validation       = GL08_TRUE;
#else
			desc.enable_validation       = isEnvFlagEnabled("GL08_VALIDATION") ? GL08_TRUE : GL08_FALSE;
#endif
			desc.enable_ray_tracing      = GL08_TRUE;
			desc.enable_opacity_micromap = GL08_TRUE;
			desc.enable_nrd              = GL08_TRUE;
			desc.enable_reflex           = GL08_TRUE;
			desc.on_windowed_changed     = coreWindowedChangedTrampoline;
			desc.on_windowed_user_data   = NULL;
			desc.on_log                  = coreLogTrampoline;
			desc.on_log_user_data        = NULL;

			const Gl08Result res = s_coreApi.install(&desc, &s_device);
			if (res != GL08_OK || s_device == GL08_INVALID_HANDLE)
			{
				s_coreStatus = GL08_SHIM_CORE_INIT_FAILED;
				gl08Log(s_fallbackNullCore ? 1 : 2, "gl08_core.install() failed (result=%d).", static_cast<int>(res));
				s_device = GL08_INVALID_HANDLE;
				if (!s_fallbackNullCore)
				{
					Gl08HandleRegistry::remove();
					Gl08VertexDescriptorCache::remove();
					return false;
				}
			}
			else
			{
				if (s_coreApi.get_caps)
					s_coreApi.get_caps(s_device, &s_deviceCaps);
				if (s_coreApi.register_device_callbacks)
				{
					s_coreApi.register_device_callbacks(
						s_device,
						coreDeviceLostTrampoline,
						coreDeviceRestoredTrampoline,
						NULL);
				}
				gl08Log(0, "gl08_core initialized: adapter=\"%s\" vram=%dMB RT=%u OMM=%u DLSS=%u FSR3=%u Wine=%u",
					s_deviceCaps.adapter_name,
					static_cast<int>(s_deviceCaps.video_memory_mb),
					static_cast<unsigned>(s_deviceCaps.supports_ray_query),
					static_cast<unsigned>(s_deviceCaps.supports_opacity_micromap),
					static_cast<unsigned>(s_deviceCaps.supports_dlss),
					static_cast<unsigned>(s_deviceCaps.supports_fsr3),
					static_cast<unsigned>(s_deviceCaps.running_under_wine_proton));
			}
		}

		s_installed = true;
		return true;
	}

	static void api_remove()
	{
		if (s_instanceBuffer != GL08_INVALID_HANDLE)
		{
			if (hasCoreDevice() && s_coreApi.destroy_buffer)
				s_coreApi.destroy_buffer(s_device, s_instanceBuffer);
			s_instanceBuffer = GL08_INVALID_HANDLE;
			s_instanceBufBytes = 0u;
		}

		Gl08VertexDescriptorCache::invalidateDeviceHandles();

		if (hasCoreDevice() && s_coreApi.remove)
			s_coreApi.remove(s_device);
		s_device = GL08_INVALID_HANDLE;

		Gl08VertexDescriptorCache::remove();
		Gl08HandleRegistry::remove();

		s_lostCallbacks.clear();
		s_restoredCallbacks.clear();
		s_videoBufData.clear();
		s_primaryDepthTex = NULL;
		s_windowedModeChanged = NULL;
		s_installed = false;

		unloadCoreDll();
	}

	static void api_displayModeChanged()
	{
		if (hasCoreDevice() && s_coreApi.display_mode_changed)
			s_coreApi.display_mode_changed(s_device);
	}

	static int api_getShaderCapability()
	{
		if (s_coreStatus == GL08_SHIM_CORE_LOADED_OK && s_deviceCaps.shader_capability > 0)
			return static_cast<int>(s_deviceCaps.shader_capability);
		return ShaderCapability(2, 0);
	}

	static bool api_requiresVertexAndPixelShaders()
	{
		return true;
	}

	static void api_getOtherAdapterRects(stdvector<RECT>::fwd & rects)
	{
		rects.clear();
	}

	static int api_getVideoMemoryInMegabytes()
	{
		if (s_coreStatus == GL08_SHIM_CORE_LOADED_OK && s_deviceCaps.video_memory_mb > 0)
			return static_cast<int>(s_deviceCaps.video_memory_mb);
		return 1024;
	}

	static void api_flushResources(bool fullReset)
	{
		if (hasCoreDevice() && s_coreApi.flush_resources)
			s_coreApi.flush_resources(s_device, fullReset ? GL08_TRUE : GL08_FALSE);
	}

	static bool api_isGdiVisible()
	{
		return false;
	}

	static bool api_wasDeviceReset()
	{
		if (hasCoreDevice() && s_coreApi.was_device_reset)
			return s_coreApi.was_device_reset(s_device) != GL08_FALSE;
		return false;
	}

	static void api_addDeviceLostCallback(Gl_api::CallbackFunction cb)
	{
		if (cb && std::find(s_lostCallbacks.begin(), s_lostCallbacks.end(), cb) == s_lostCallbacks.end())
			s_lostCallbacks.push_back(cb);
	}

	static void api_removeDeviceLostCallback(Gl_api::CallbackFunction cb)
	{
		s_lostCallbacks.erase(std::remove(s_lostCallbacks.begin(), s_lostCallbacks.end(), cb), s_lostCallbacks.end());
	}

	static void api_addDeviceRestoredCallback(Gl_api::CallbackFunction cb)
	{
		if (cb && std::find(s_restoredCallbacks.begin(), s_restoredCallbacks.end(), cb) == s_restoredCallbacks.end())
			s_restoredCallbacks.push_back(cb);
	}

	static void api_removeDeviceRestoredCallback(Gl_api::CallbackFunction cb)
	{
		s_restoredCallbacks.erase(std::remove(s_restoredCallbacks.begin(), s_restoredCallbacks.end(), cb), s_restoredCallbacks.end());
	}

#ifdef _DEBUG
	static void api_setTexturesEnabled(bool enabled) { s_debugTexturesEnabled = enabled; }
	static void api_showMipmapLevels(bool enabled)   { s_debugShowMipmapLevels = enabled; }
	static bool api_getShowMipmapLevels()            { return s_debugShowMipmapLevels; }
	static void api_setBadVertexBufferVertexShaderCombination(bool * flag, const char * /*debugAppearanceName*/) { s_debugBadVbVsFlag = flag; }
	static void api_getRenderedVerticesPointsLinesTrianglesCalls(int & v, int & p, int & l, int & t, int & c)
	{
		v = s_debugVertices;
		p = s_debugPoints;
		l = s_debugLines;
		t = s_debugTriangles;
		c = s_debugCalls;
	}
#endif

	static bool api_supportsMipmappedCubeMaps()  { return hasCoreDevice() ? (s_deviceCaps.supports_mipmapped_cubemaps != GL08_FALSE) : true; }
	static bool api_supportsScissorRect()        { return hasCoreDevice() ? (s_deviceCaps.supports_scissor_rect != GL08_FALSE) : true; }
	static bool api_supportsHardwareMouseCursor(){ return hasCoreDevice() ? (s_deviceCaps.supports_hw_cursor != GL08_FALSE) : true; }
	static bool api_supportsTwoSidedStencil()    { return hasCoreDevice() ? (s_deviceCaps.supports_two_sided_stencil != GL08_FALSE) : true; }
	static bool api_supportsStreamOffsets()      { return hasCoreDevice() ? (s_deviceCaps.supports_stream_offsets != GL08_FALSE) : true; }
	static bool api_supportsDynamicTextures()    { return hasCoreDevice() ? (s_deviceCaps.supports_dynamic_textures != GL08_FALSE) : true; }

	static void api_setBrightnessContrastGamma(float brightness, float contrast, float gamma)
	{
		if (hasCoreDevice() && s_coreApi.set_gamma)
			s_coreApi.set_gamma(s_device, brightness, contrast, gamma);
	}

	static void api_resize(int newWidth, int newHeight)
	{
		if (newWidth > 0)  s_backbufferWidth = newWidth;
		if (newHeight > 0) s_backbufferHeight = newHeight;
		if (hasCoreDevice() && s_coreApi.resize)
			s_coreApi.resize(s_device, static_cast<int32_t>(newWidth), static_cast<int32_t>(newHeight));
	}

	static void api_setWindowedMode(bool windowed)
	{
		if (hasCoreDevice() && s_coreApi.set_windowed_mode)
			s_coreApi.set_windowed_mode(s_device, windowed ? GL08_TRUE : GL08_FALSE);
	}

	static void api_setFillMode(GlFillMode mode)
	{
		if (hasCoreDevice() && s_coreApi.set_fill_mode)
			s_coreApi.set_fill_mode(s_device, gl08ToFillMode(mode));
	}

	static void api_setCullMode(GlCullMode mode)
	{
		if (hasCoreDevice() && s_coreApi.set_cull_mode)
			s_coreApi.set_cull_mode(s_device, gl08ToCullMode(mode));
	}

	static void api_setPointSize(real size)             { s_pointState.size = size; flushPointSpriteState(); }
	static void api_setPointSizeMax(real size)          { s_pointState.maxSize = size; flushPointSpriteState(); }
	static void api_setPointSizeMin(real size)          { s_pointState.minSize = size; flushPointSpriteState(); }
	static void api_setPointScaleEnable(bool enable)    { s_pointState.scaleEnable = enable; flushPointSpriteState(); }
	static void api_setPointScaleFactor(real A, real B, real C)
	{
		s_pointState.scaleA = A;
		s_pointState.scaleB = B;
		s_pointState.scaleC = C;
		flushPointSpriteState();
	}
	static void api_setPointSpriteEnable(bool enable)   { s_pointState.spriteEnable = enable; flushPointSpriteState(); }

	static void api_clearViewport(bool clearColor, uint32 colorValue, bool clearDepth, real depthValue, bool clearStencil, uint32 stencilValue)
	{
		if (hasCoreDevice() && s_coreApi.clear_viewport)
		{
			s_coreApi.clear_viewport(
				s_device,
				clearColor ? GL08_TRUE : GL08_FALSE,
				static_cast<uint32_t>(colorValue),
				clearDepth ? GL08_TRUE : GL08_FALSE,
				static_cast<float>(depthValue),
				clearStencil ? GL08_TRUE : GL08_FALSE,
				static_cast<uint32_t>(stencilValue));
		}
	}

	static void api_update(float elapsedTime)
	{
		s_lastDeltaSeconds = elapsedTime;
		s_cameraState.delta_time_seconds = elapsedTime;
		if (hasCoreDevice() && s_coreApi.update_frame)
			s_coreApi.update_frame(s_device, elapsedTime);
	}

	static void api_beginScene()
	{
#ifdef _DEBUG
		s_debugVertices = 0;
		s_debugPoints = 0;
		s_debugLines = 0;
		s_debugTriangles = 0;
		s_debugCalls = 0;
#endif
		s_cameraState.frame_index = s_frameIndex++;
		s_inPhase = false;
		if (hasCoreDevice() && s_coreApi.begin_scene)
			s_coreApi.begin_scene(s_device);
	}

	static void api_endScene()
	{
		if (s_inPhase && hasCoreDevice() && s_coreApi.end_phase)
			s_coreApi.end_phase(s_device, s_currentPhase);
		s_inPhase = false;

		if (hasCoreDevice() && s_coreApi.end_scene)
			s_coreApi.end_scene(s_device);
	}

	static bool api_lockBackBuffer(Gl_pixelRect & outRect, const RECT * subRect)
	{
		if (!hasCoreDevice() || !s_coreApi.lock_back_buffer)
			return false;

		Gl08Rect r;
		const Gl08Rect * pRect = NULL;
		if (subRect)
		{
			r.x = static_cast<int32_t>(subRect->left);
			r.y = static_cast<int32_t>(subRect->top);
			r.width = static_cast<int32_t>(subRect->right - subRect->left);
			r.height = static_cast<int32_t>(subRect->bottom - subRect->top);
			pRect = &r;
		}

		Gl08PixelRect pr;
		std::memset(&pr, 0, sizeof(pr));
		if (s_coreApi.lock_back_buffer(s_device, &pr, pRect) != GL08_OK)
			return false;

		outRect.pixels = pr.pixels;
		outRect.pitch = static_cast<unsigned>(pr.pitch_bytes);
		outRect.colorBits = 32u;
		outRect.alphaBits = 8u;
		return true;
	}

	static bool api_unlockBackBuffer()
	{
		if (hasCoreDevice() && s_coreApi.unlock_back_buffer)
			return s_coreApi.unlock_back_buffer(s_device) == GL08_OK;
		return false;
	}

	static bool api_present()
	{
		if (hasCoreDevice() && s_coreApi.present)
			return s_coreApi.present(s_device) == GL08_OK;
		return s_fallbackNullCore;
	}

	static bool api_presentToWindow(HWND window, int width, int height)
	{
		if (hasCoreDevice() && s_coreApi.present_to_window)
		{
			return s_coreApi.present_to_window(
				s_device,
				static_cast<uint64_t>(reinterpret_cast<uintptr_t>(window)),
				static_cast<int32_t>(width),
				static_cast<int32_t>(height)) == GL08_OK;
		}
		return s_fallbackNullCore;
	}

	static void api_setRenderTarget(Texture * texture, CubeFace cubeFace, int mipmapLevel)
	{
		if (!hasCoreDevice() || !s_coreApi.set_render_targets)
			return;

		if (!texture)
		{
			s_coreApi.set_render_targets(s_device, 0u, NULL, NULL, NULL, GL08_INVALID_HANDLE);
			return;
		}

		Gl08TextureHandle handle = GL08_INVALID_HANDLE;
		const TextureGraphicsData * gd = texture->getGraphicsData();
		if (gd)
			handle = static_cast<const Gl08TextureData *>(gd)->getTextureHandle();

		const Gl08CubeFace face = gl08ToCubeFace(cubeFace);
		const uint32_t mip = static_cast<uint32_t>((mipmapLevel > 0) ? mipmapLevel : 0);
		s_coreApi.set_render_targets(s_device, 1u, &handle, &face, &mip, GL08_INVALID_HANDLE);
	}

	static bool api_copyRenderTargetToNonRenderTargetTexture()
	{
		if (hasCoreDevice() && s_coreApi.copy_render_target_to_texture)
			return s_coreApi.copy_render_target_to_texture(s_device, GL08_INVALID_HANDLE) == GL08_OK;
		return s_fallbackNullCore;
	}

	static bool api_screenShot(GlScreenShotFormat format, int quality, const char * fileName)
	{
		if (hasCoreDevice() && s_coreApi.screenshot && fileName)
			return s_coreApi.screenshot(s_device, gl08ToScreenshotFormat(format), static_cast<int32_t>(quality), fileName) == GL08_OK;
		return s_fallbackNullCore;
	}

	static ShaderImplementationGraphicsData * api_createShaderImplementationGraphicsData(const ShaderImplementation & shaderImpl)
	{
		return new Gl08ShaderImplementationData(shaderImpl);
	}

	static StaticShaderGraphicsData * api_createStaticShaderGraphicsData(const StaticShader & shader)
	{
		return new Gl08StaticShaderData(shader);
	}

	static void api_setBadVertexShaderStaticShader(const StaticShader * /*shader*/)
	{
	}

	static void api_setStaticShader(const StaticShader & shader, int pass)
	{
		if (!hasCoreDevice() || !s_coreApi.bind_material)
			return;

		Gl08StaticShaderData * data = Gl08HandleRegistry::findStaticShader(&shader);
		if (data && data->getMaterialHandle() != GL08_INVALID_HANDLE)
			s_coreApi.bind_material(s_device, data->getMaterialHandle(), static_cast<int32_t>(pass));
	}

	static bool api_setMouseCursor(const Texture & mouseCursorTexture, int hotSpotX, int hotSpotY)
	{
		if (!hasCoreDevice() || !s_coreApi.set_mouse_cursor)
			return s_fallbackNullCore;

		Gl08TextureHandle handle = GL08_INVALID_HANDLE;
		if (mouseCursorTexture.getGraphicsData())
			handle = static_cast<const Gl08TextureData *>(mouseCursorTexture.getGraphicsData())->getTextureHandle();

		return s_coreApi.set_mouse_cursor(s_device, handle, static_cast<int32_t>(hotSpotX), static_cast<int32_t>(hotSpotY)) == GL08_OK;
	}

	static bool api_showMouseCursor(bool cursorVisible)
	{
		if (hasCoreDevice() && s_coreApi.show_mouse_cursor)
			return s_coreApi.show_mouse_cursor(s_device, cursorVisible ? GL08_TRUE : GL08_FALSE) == GL08_OK;
		return s_fallbackNullCore;
	}

	static void api_setViewport(int x, int y, int width, int height, real minZ, real maxZ)
	{
		if (hasCoreDevice() && s_coreApi.set_viewport)
		{
			s_coreApi.set_viewport(
				s_device,
				static_cast<int32_t>(x),
				static_cast<int32_t>(y),
				static_cast<int32_t>(width),
				static_cast<int32_t>(height),
				static_cast<float>(minZ),
				static_cast<float>(maxZ));
		}
	}

	static void api_setScissorRect(bool enabled, int x, int y, int width, int height)
	{
		if (hasCoreDevice() && s_coreApi.set_scissor)
		{
			Gl08Rect r;
			r.x = static_cast<int32_t>(x);
			r.y = static_cast<int32_t>(y);
			r.width = static_cast<int32_t>(width);
			r.height = static_cast<int32_t>(height);
			s_coreApi.set_scissor(s_device, enabled ? GL08_TRUE : GL08_FALSE, &r);
		}
	}

	static void api_setWorldToCameraTransform(const Transform & worldToCamera, const Vector & cameraPosition)
	{
		if (!s_hasPrevCamera)
		{
			copyTransform(s_cameraState.prev_world_to_camera, worldToCamera);
			s_cameraState.prev_camera_pos_ws.x = cameraPosition.x;
			s_cameraState.prev_camera_pos_ws.y = cameraPosition.y;
			s_cameraState.prev_camera_pos_ws.z = cameraPosition.z;
			s_hasPrevCamera = true;
		}
		else
		{
			s_cameraState.prev_world_to_camera = s_cameraState.world_to_camera;
			s_cameraState.prev_camera_pos_ws = s_cameraState.camera_pos_ws;
		}

		copyTransform(s_cameraState.world_to_camera, worldToCamera);
		s_cameraState.camera_pos_ws.x = cameraPosition.x;
		s_cameraState.camera_pos_ws.y = cameraPosition.y;
		s_cameraState.camera_pos_ws.z = cameraPosition.z;
		flushCameraState();
	}

	static void api_setProjectionMatrix(const GlMatrix4x4 & projectionMatrix)
	{
		s_cameraState.prev_projection = s_cameraState.projection;
		copyMatrix4x4(s_cameraState.projection, projectionMatrix);
		flushCameraState();
	}

	static void api_setFog(bool enabled, real density, const PackedArgb & color)
	{
		if (hasCoreDevice() && s_coreApi.set_fog)
		{
			Gl08FogState fog;
			std::memset(&fog, 0, sizeof(fog));
			fog.enabled = enabled ? GL08_TRUE : GL08_FALSE;
			fog.density = static_cast<float>(density);
			fog.argb_color = static_cast<uint32_t>(color.getArgb());
			s_coreApi.set_fog(s_device, &fog);
		}
	}

	static void api_setObjectToWorldTransformAndScale(const Transform & objectToWorld, const Vector & scale)
	{
		copyTransform(s_objectCtx.obj_to_world, objectToWorld);
		s_objectCtx.scale.x = scale.x;
		s_objectCtx.scale.y = scale.y;
		s_objectCtx.scale.z = scale.z;
		flushObjectContext();
	}

	static void api_setGlobalTexture(Tag tag, const Texture & texture)
	{
		if (!hasCoreDevice() || !s_coreApi.set_global_texture)
			return;

		Gl08TextureHandle handle = GL08_INVALID_HANDLE;
		if (texture.getGraphicsData())
			handle = static_cast<const Gl08TextureData *>(texture.getGraphicsData())->getTextureHandle();
		s_coreApi.set_global_texture(s_device, static_cast<uint32_t>(tag), handle);
	}

	static void api_releaseAllGlobalTextures()
	{
		if (hasCoreDevice() && s_coreApi.release_all_global_textures)
			s_coreApi.release_all_global_textures(s_device);
	}

	static void api_setTextureTransform(int /*stage*/, bool /*enabled*/, int /*dimension*/, bool /*projected*/, const real * /*transform*/)
	{
		// Note: fixed-function texture matrix transforms are handled in modern
		// shader constants; ABI v2 may add an explicit slot if needed.
	}

	static void api_setVertexShaderUserConstants(int index, float c0, float c1, float c2, float c3)
	{
		if (hasCoreDevice() && s_coreApi.set_vs_user_constant)
			s_coreApi.set_vs_user_constant(s_device, static_cast<int32_t>(index), c0, c1, c2, c3);
	}

	static void api_setPixelShaderUserConstants(VectorRgba const * constants, int count)
	{
		if (!hasCoreDevice() || !s_coreApi.set_ps_user_constants || !constants || count <= 0)
			return;

		std::vector<Gl08Vec4> pod(static_cast<size_t>(count));
		for (int i = 0; i < count; ++i)
		{
			pod[i].x = constants[i].r;
			pod[i].y = constants[i].g;
			pod[i].z = constants[i].b;
			pod[i].w = constants[i].a;
		}
		s_coreApi.set_ps_user_constants(s_device, &pod[0], static_cast<int32_t>(count));
	}

	static void api_setAlphaFadeOpacity(bool enabled, float opacity)
	{
		s_objectCtx.alpha_fade_enabled = enabled ? GL08_TRUE : GL08_FALSE;
		s_objectCtx.alpha_fade_opacity = opacity;
		flushObjectContext();
	}

	static void api_setLights(const stdvector<const Light *>::fwd & lightList)
	{
		if (!hasCoreDevice() || !s_coreApi.set_lights)
			return;

		if (lightList.empty())
		{
			s_coreApi.set_lights(s_device, 0u, NULL);
			return;
		}

		std::vector<Gl08LightDesc> pod;
		pod.reserve(lightList.size());

		for (size_t i = 0; i < lightList.size(); ++i)
		{
			const Light * l = lightList[i];
			if (!l)
				continue;

			Gl08LightDesc d;
			std::memset(&d, 0, sizeof(d));
			d.struct_size = static_cast<uint32_t>(sizeof(d));

			switch (l->getType())
			{
			case Light::T_ambient:         d.type = GL08_LIGHT_AMBIENT; break;
			case Light::T_parallel:        d.type = GL08_LIGHT_PARALLEL; break;
			case Light::T_point_multicell: d.type = GL08_LIGHT_POINT_MULTICELL; break;
			case Light::T_spot:            d.type = GL08_LIGHT_SPOT; break;
			case Light::T_point:
			default:                       d.type = GL08_LIGHT_POINT; break;
			}

			const Vector pos = l->getPosition_w();
			const Vector dir = l->getObjectFrameK_w();
			const VectorArgb & diff = l->getScaledDiffuseColor();
			const VectorArgb & spec = l->getScaledSpecularColor();

			d.position_ws.x = pos.x;
			d.position_ws.y = pos.y;
			d.position_ws.z = pos.z;
			d.range = l->getRange();

			d.direction_ws.x = dir.x;
			d.direction_ws.y = dir.y;
			d.direction_ws.z = dir.z;
			d.inner_cone_rad = l->getSpotTheta();
			d.outer_cone_rad = l->getSpotPhi();

			d.diffuse_color.x = diff.r;
			d.diffuse_color.y = diff.g;
			d.diffuse_color.z = diff.b;
			d.specular_color.x = spec.r;
			d.specular_color.y = spec.g;
			d.specular_color.z = spec.b;
			d.intensity = l->getScaledDiffuseIntensity();

			d.const_atten = l->getConstantAttenuation();
			d.linear_atten = l->getLinearAttenuation();
			d.quad_atten = l->getQuadraticAttenuation();
			d.casts_shadows = (d.type == GL08_LIGHT_PARALLEL) ? 1u : 0u;

			pod.push_back(d);
		}

		s_coreApi.set_lights(
			s_device,
			static_cast<uint32_t>(pod.size()),
			pod.empty() ? NULL : &pod[0]);
	}

	static StaticVertexBufferGraphicsData * api_createStaticVertexBufferData(const StaticVertexBuffer & vb)
	{
		return new Gl08StaticVertexBufferData(vb);
	}

	static DynamicVertexBufferGraphicsData * api_createDynamicVertexBufferData(const DynamicVertexBuffer & vb)
	{
		return new Gl08DynamicVertexBufferData(vb);
	}

	static VertexBufferVectorGraphicsData * api_createVertexBufferVectorData(VertexBufferVector const & vbVec)
	{
		return new Gl08VertexBufferVectorData(vbVec);
	}

	static void api_setVertexBuffer(HardwareVertexBuffer const & vb)
	{
		if (!hasCoreDevice())
			return;

		Gl08VertexStreamBinding stream;
		std::memset(&stream, 0, sizeof(stream));
		Gl08VertexDeclHandle decl = GL08_INVALID_HANDLE;

		if (vb.getType() == HardwareVertexBuffer::T_static)
		{
			Gl08StaticVertexBufferData * data = Gl08HandleRegistry::findStaticVB(&vb);
			if (!data)
				return;
			stream.buffer = data->getBufferHandle();
			stream.byte_offset = 0u;
			stream.stride_bytes = data->getStrideBytes();
			decl = data->getVertexDeclHandle();
			s_boundVertexCount = data->getVertexCount();
		}
		else
		{
			Gl08DynamicVertexBufferData * data = Gl08HandleRegistry::findDynamicVB(&vb);
			if (!data)
				return;
			stream.buffer = data->getBufferHandle();
			stream.byte_offset = data->getCurrentByteOffset();
			stream.stride_bytes = data->getStrideBytes();
			decl = data->getVertexDeclHandle();
			s_boundVertexCount = data->getCurrentVertexCount();
		}

		if (s_coreApi.bind_vertex_decl && decl != GL08_INVALID_HANDLE)
			s_coreApi.bind_vertex_decl(s_device, decl);
		if (s_coreApi.bind_vertex_streams && stream.buffer != GL08_INVALID_HANDLE)
		{
			s_boundStream0 = stream;
			s_coreApi.bind_vertex_streams(s_device, 1u, &stream);
		}
	}

	static void api_setVertexBufferVector(VertexBufferVector const & vbVec)
	{
		if (!hasCoreDevice() || !s_coreApi.bind_vertex_streams)
			return;

		Gl08VertexBufferVectorData * data = Gl08HandleRegistry::findVBVector(&vbVec);
		if (!data)
			return;

		Gl08VertexStreamBinding streams[GL08_MAX_VERTEX_STREAMS];
		const uint32_t count = data->buildStreamBindings(streams, GL08_MAX_VERTEX_STREAMS);
		if (count > 0u)
			s_coreApi.bind_vertex_streams(s_device, count, streams);
	}

	static StaticIndexBufferGraphicsData * api_createStaticIndexBufferData(const StaticIndexBuffer & ib)
	{
		return new Gl08StaticIndexBufferData(ib);
	}

	static DynamicIndexBufferGraphicsData * api_createDynamicIndexBufferData()
	{
		return new Gl08DynamicIndexBufferData();
	}

	static void api_setIndexBuffer(const HardwareIndexBuffer & ib)
	{
		if (!hasCoreDevice() || !s_coreApi.bind_index_buffer)
			return;

		if (ib.getType() == HardwareIndexBuffer::T_static)
		{
			Gl08StaticIndexBufferData * data = Gl08HandleRegistry::findStaticIB(&ib);
			if (!data)
				return;
			s_boundIndexCount = data->getIndexCount();
			s_coreApi.bind_index_buffer(s_device, data->getBufferHandle(), 0u, GL08_INDEX_U16);
		}
		else
		{
			Gl08DynamicIndexBufferData * data = Gl08HandleRegistry::findDynamicIB(&ib);
			if (!data)
				return;
			s_boundIndexCount = data->getCurrentIndexCount();
			s_coreApi.bind_index_buffer(s_device, data->getBufferHandle(), data->getCurrentByteOffset(), GL08_INDEX_U16);
		}
	}

	static void api_setDynamicIndexBufferSize(int numberOfIndices)
	{
		Gl08DynamicIndexBufferData::setDefaultCapacityIndices(numberOfIndices);
	}

	static void api_getOneToOneUVMapping(int textureWidth, int textureHeight, real & u0, real & v0, real & u1, real & v1)
	{
		// Vulkan uses pixel-center origin with zero D3D9 half-texel shift.
		(void)textureWidth;
		(void)textureHeight;
		u0 = 0.0f;
		v0 = 0.0f;
		u1 = 1.0f;
		v1 = 1.0f;
	}

	static TextureGraphicsData * api_createTextureData(const Texture & texture, const TextureFormat * runtimeFormats, int numberOfRuntimeFormats)
	{
		return new Gl08TextureData(texture, runtimeFormats, numberOfRuntimeFormats);
	}

	static ShaderImplementationPassVertexShaderGraphicsData * api_createVertexShaderData(ShaderImplementationPassVertexShader const & vs)
	{
		return new Gl08VertexShaderData(vs);
	}

	static ShaderImplementationPassPixelShaderProgramGraphicsData * api_createPixelShaderProgramData(ShaderImplementationPassPixelShaderProgram const & ps)
	{
		return new Gl08PixelShaderProgramData(ps);
	}

	// Non-indexed full draws
	static void api_drawPointList()     { if (s_boundVertexCount > 0) { recordDrawStats(GL08_TOPO_POINT_LIST, s_boundVertexCount); if (hasCoreDevice() && s_coreApi.draw) s_coreApi.draw(s_device, GL08_TOPO_POINT_LIST, 0u, static_cast<uint32_t>(s_boundVertexCount)); } }
	static void api_drawLineList()      { if (s_boundVertexCount >= 2) { dispatchDraw(GL08_TOPO_LINE_LIST, 0, s_boundVertexCount / 2); } }
	static void api_drawLineStrip()     { if (s_boundVertexCount >= 2) { dispatchDraw(GL08_TOPO_LINE_STRIP, 0, s_boundVertexCount - 1); } }
	static void api_drawTriangleList()  { if (s_boundVertexCount >= 3) { dispatchDraw(GL08_TOPO_TRIANGLE_LIST, 0, s_boundVertexCount / 3); } }
	static void api_drawTriangleStrip() { if (s_boundVertexCount >= 3) { dispatchDraw(GL08_TOPO_TRIANGLE_STRIP, 0, s_boundVertexCount - 2); } }
	static void api_drawTriangleFan()   { if (s_boundVertexCount >= 3) { dispatchDraw(GL08_TOPO_TRIANGLE_FAN, 0, s_boundVertexCount - 2); } }
	static void api_drawQuadList()      { if (s_boundVertexCount >= 4) { dispatchDraw(GL08_TOPO_QUAD_LIST, 0, s_boundVertexCount / 4); } }

	// Indexed full draws
	static void api_drawIndexedPointList()     { if (s_boundIndexCount > 0) { dispatchDrawIndexed(GL08_TOPO_POINT_LIST, 0, 0, s_boundIndexCount); } }
	static void api_drawIndexedLineList()      { if (s_boundIndexCount >= 2) { dispatchDrawIndexed(GL08_TOPO_LINE_LIST, 0, 0, s_boundIndexCount / 2); } }
	static void api_drawIndexedLineStrip()     { if (s_boundIndexCount >= 2) { dispatchDrawIndexed(GL08_TOPO_LINE_STRIP, 0, 0, s_boundIndexCount - 1); } }
	static void api_drawIndexedTriangleList()  { if (s_boundIndexCount >= 3) { dispatchDrawIndexed(GL08_TOPO_TRIANGLE_LIST, 0, 0, s_boundIndexCount / 3); } }
	static void api_drawIndexedTriangleStrip() { if (s_boundIndexCount >= 3) { dispatchDrawIndexed(GL08_TOPO_TRIANGLE_STRIP, 0, 0, s_boundIndexCount - 2); } }
	static void api_drawIndexedTriangleFan()   { if (s_boundIndexCount >= 3) { dispatchDrawIndexed(GL08_TOPO_TRIANGLE_FAN, 0, 0, s_boundIndexCount - 2); } }

	// Partial non-indexed draws
	static void api_drawPartialPointList(int sv, int pc)     { dispatchDraw(GL08_TOPO_POINT_LIST, sv, pc); }
	static void api_drawPartialLineList(int sv, int pc)      { dispatchDraw(GL08_TOPO_LINE_LIST, sv, pc); }
	static void api_drawPartialLineStrip(int sv, int pc)     { dispatchDraw(GL08_TOPO_LINE_STRIP, sv, pc); }
	static void api_drawPartialTriangleList(int sv, int pc)  { dispatchDraw(GL08_TOPO_TRIANGLE_LIST, sv, pc); }
	static void api_drawPartialTriangleStrip(int sv, int pc) { dispatchDraw(GL08_TOPO_TRIANGLE_STRIP, sv, pc); }
	static void api_drawPartialTriangleFan(int sv, int pc)   { dispatchDraw(GL08_TOPO_TRIANGLE_FAN, sv, pc); }

	// Partial indexed draws
	static void api_drawPartialIndexedPointList(int base, int /*minV*/, int /*numV*/, int start, int pc)     { dispatchDrawIndexed(GL08_TOPO_POINT_LIST, base, start, pc); }
	static void api_drawPartialIndexedLineList(int base, int /*minV*/, int /*numV*/, int start, int pc)      { dispatchDrawIndexed(GL08_TOPO_LINE_LIST, base, start, pc); }
	static void api_drawPartialIndexedLineStrip(int base, int /*minV*/, int /*numV*/, int start, int pc)     { dispatchDrawIndexed(GL08_TOPO_LINE_STRIP, base, start, pc); }
	static void api_drawPartialIndexedTriangleList(int base, int /*minV*/, int /*numV*/, int start, int pc)  { dispatchDrawIndexed(GL08_TOPO_TRIANGLE_LIST, base, start, pc); }
	static void api_drawPartialIndexedTriangleStrip(int base, int /*minV*/, int /*numV*/, int start, int pc) { dispatchDrawIndexed(GL08_TOPO_TRIANGLE_STRIP, base, start, pc); }
	static void api_drawPartialIndexedTriangleFan(int base, int /*minV*/, int /*numV*/, int start, int pc)   { dispatchDrawIndexed(GL08_TOPO_TRIANGLE_FAN, base, start, pc); }

	static void api_optimizeIndexBuffer(WORD * /*indices*/, int /*numIndices*/)
	{
		// No-op: modern GPUs + gl08_core BLAS/mesh cache handle vertex locality internally.
	}

	static int api_getMaximumVertexBufferStreamCount()
	{
		if (s_coreStatus == GL08_SHIM_CORE_LOADED_OK && s_deviceCaps.max_vertex_streams > 0)
			return static_cast<int>(s_deviceCaps.max_vertex_streams);
		return static_cast<int>(GL08_MAX_VERTEX_STREAMS);
	}

	static void api_setBloomEnabled(bool enabled)
	{
		if (hasCoreDevice() && s_coreApi.set_bloom_enabled)
			s_coreApi.set_bloom_enabled(s_device, enabled ? GL08_TRUE : GL08_FALSE);
	}

	static void api_pixSetMarker(WCHAR const * markerName)
	{
		if (hasCoreDevice() && s_coreApi.marker_set)
		{
			char utf8[256];
			convertUtf16ToUtf8(markerName, utf8, sizeof(utf8));
			s_coreApi.marker_set(s_device, utf8);
		}
	}

	static void api_pixBeginEvent(WCHAR const * eventName)
	{
		if (hasCoreDevice() && s_coreApi.marker_begin)
		{
			char utf8[256];
			convertUtf16ToUtf8(eventName, utf8, sizeof(utf8));
			s_coreApi.marker_begin(s_device, utf8);
		}
	}

	static void api_pixEndEvent(WCHAR const * /*eventName*/)
	{
		if (hasCoreDevice() && s_coreApi.marker_end)
			s_coreApi.marker_end(s_device);
	}

	static bool api_writeImage(
		char const *           /*file*/,
		int const              /*width*/,
		int const              /*height*/,
		int const              /*pitch*/,
		int const *            /*pixelsARGB*/,
		bool const             /*alphaExtend*/,
		Gl_imageFormat const   /*imageFormat*/,
		Rectangle2d const *    /*subRect*/)
	{
		// Tracked for optional PNG/TGA CPU writer helper in Wave 5.
		return false;
	}

	static bool api_supportsAntialias()
	{
		return hasCoreDevice() ? (s_deviceCaps.supports_antialias != GL08_FALSE) : true;
	}

	static void api_setAntialiasEnabled(bool enabled)
	{
		if (hasCoreDevice() && s_coreApi.set_antialias_enabled)
			s_coreApi.set_antialias_enabled(s_device, enabled ? GL08_TRUE : GL08_FALSE);
	}

#if PRODUCTION == 0
	static bool api_createVideoBuffers(int width, int height)
	{
		if (width <= 0 || height <= 0)
			return false;
		s_videoBufWidth = width;
		s_videoBufHeight = height;
		s_videoBufData.resize(static_cast<size_t>(width) * static_cast<size_t>(height) * 4u);
		return true;
	}

	static void api_fillVideoBuffers()
	{
	}

	static bool api_getVideoBufferData(void * buffer, size_t bufferSize)
	{
		if (!buffer || s_videoBufData.empty() || bufferSize < s_videoBufData.size())
			return false;
		std::memcpy(buffer, &s_videoBufData[0], s_videoBufData.size());
		return true;
	}

	static void api_releaseVideoBuffers()
	{
		s_videoBufData.clear();
		s_videoBufWidth = 0;
		s_videoBufHeight = 0;
	}
#endif
}
using namespace Gl08ShimNamespace;

// ======================================================================
// Shared Helpers Called by Gl08GraphicsData.cpp
// ======================================================================

Gl08CoreBinding gl08GetCoreBinding()
{
	Gl08CoreBinding binding;
	binding.api = (s_coreStatus == GL08_SHIM_CORE_LOADED_OK) ? &s_coreApi : NULL;
	binding.device = s_device;
	return binding;
}

void gl08Log(int32_t level, const char * fmt, ...)
{
	char buffer[960];
	va_list args;
	va_start(args, fmt);
	_vsnprintf(buffer, sizeof(buffer), fmt ? fmt : "", args);
	va_end(args);
	buffer[sizeof(buffer) - 1] = '\0';
	writeLogLine(level, buffer);
}

// ======================================================================
// Gl08Shim Public Methods & All 10 NextGen Extensions
// ======================================================================

Gl08ShimCoreStatus Gl08Shim::getCoreStatus()             { return s_coreStatus; }
bool               Gl08Shim::isCoreAvailable()           { return s_coreStatus == GL08_SHIM_CORE_LOADED_OK; }
bool               Gl08Shim::isFallbackModeActive()      { return s_fallbackNullCore; }
uint32_t           Gl08Shim::getReportedCoreAbiVersion() { return s_reportedAbiVer; }
bool               Gl08Shim::verify()                    { return api_verify(); }
bool               Gl08Shim::install(Gl_install * inst)  { return api_install(inst); }
void               Gl08Shim::remove()                    { api_remove(); }

// 1. beginRenderPhase
void Gl08Shim::beginRenderPhase(Tag phase)
{
	const Gl08RenderPhase mapped = mapPhaseTag(phase);
	if (s_inPhase && s_currentPhase != mapped && hasCoreDevice() && s_coreApi.end_phase)
		s_coreApi.end_phase(s_device, s_currentPhase);

	s_currentPhase = mapped;
	s_inPhase = true;
	if (hasCoreDevice() && s_coreApi.begin_phase)
		s_coreApi.begin_phase(s_device, mapped);
}

// 2. setDepthOnlyTarget
void Gl08Shim::setDepthOnlyTarget(Texture * depthTex, int width, int height)
{
	if (!hasCoreDevice() || !s_coreApi.set_render_targets)
		return;

	Gl08TextureHandle depthHandle = GL08_INVALID_HANDLE;
	if (depthTex && depthTex->getGraphicsData())
		depthHandle = static_cast<const Gl08TextureData *>(depthTex->getGraphicsData())->getTextureHandle();

	s_coreApi.set_render_targets(s_device, 0u, NULL, NULL, NULL, depthHandle);
	if (s_coreApi.set_viewport && width > 0 && height > 0)
		s_coreApi.set_viewport(s_device, 0, 0, static_cast<int32_t>(width), static_cast<int32_t>(height), 0.0f, 1.0f);
}

// 3. restorePrimaryRenderTarget
void Gl08Shim::restorePrimaryRenderTarget()
{
	if (!hasCoreDevice())
		return;

	if (s_coreApi.set_render_targets)
		s_coreApi.set_render_targets(s_device, 0u, NULL, NULL, NULL, GL08_INVALID_HANDLE);
	if (s_coreApi.set_viewport)
		s_coreApi.set_viewport(s_device, 0, 0, static_cast<int32_t>(s_backbufferWidth), static_cast<int32_t>(s_backbufferHeight), 0.0f, 1.0f);
}

// 4. setDepthBias (cached locally; ABI v2 slot documented in README.md)
void Gl08Shim::setDepthBias(float bias, float slopeScaleBias)
{
	s_depthBias = bias;
	s_slopeScaleBias = slopeScaleBias;
}

// 5. setClipPlane (cached locally; ABI v2 slot documented in README.md)
void Gl08Shim::setClipPlane(int index, const float plane[4])
{
	if (index < 0 || index >= kMaxClipPlanes || !plane)
		return;
	std::memcpy(s_clipPlanes[index], plane, sizeof(float) * 4);
}

// 6. setClipPlaneEnable (cached locally; ABI v2 slot documented in README.md)
void Gl08Shim::setClipPlaneEnable(uint32 mask)
{
	s_clipPlaneMask = static_cast<uint32_t>(mask);
}

// 7. drawIndexedInstanced
void Gl08Shim::drawIndexedInstanced(int instanceCount, const void * instanceData, int instanceStride)
{
	if (instanceCount <= 0 || s_boundIndexCount <= 0)
		return;

	recordDrawStats(GL08_TOPO_TRIANGLE_LIST, (s_boundIndexCount / 3) * instanceCount);

	if (!hasCoreDevice() || !s_coreApi.draw_indexed_instanced)
		return;

	// Upload transient per-instance payload if provided (bound as stream 1)
	if (instanceData && instanceStride > 0 && s_coreApi.create_buffer && s_coreApi.upload_buffer)
	{
		const uint64_t requiredBytes = static_cast<uint64_t>(instanceCount) * static_cast<uint64_t>(instanceStride);
		if (s_instanceBuffer == GL08_INVALID_HANDLE || s_instanceBufBytes < requiredBytes)
		{
			if (s_instanceBuffer != GL08_INVALID_HANDLE && s_coreApi.destroy_buffer)
				s_coreApi.destroy_buffer(s_device, s_instanceBuffer);

			uint64_t allocBytes = (std::max)(requiredBytes, static_cast<uint64_t>(64u * 1024u));
			Gl08BufferDesc desc;
			std::memset(&desc, 0, sizeof(desc));
			desc.struct_size = static_cast<uint32_t>(sizeof(desc));
			desc.type = GL08_BUFFER_STORAGE;
			desc.byte_size = allocBytes;
			desc.stride_bytes = static_cast<uint32_t>(instanceStride);
			desc.cpu_writable = GL08_TRUE;
			desc.debug_name = "SWG_InstanceData";

			if (s_coreApi.create_buffer(s_device, &desc, &s_instanceBuffer) == GL08_OK)
				s_instanceBufBytes = allocBytes;
			else
			{
				s_instanceBuffer = GL08_INVALID_HANDLE;
				s_instanceBufBytes = 0u;
			}
		}

		if (s_instanceBuffer != GL08_INVALID_HANDLE)
		{
			s_coreApi.upload_buffer(s_device, s_instanceBuffer, 0u, requiredBytes, instanceData);
			if (s_coreApi.bind_vertex_streams)
			{
				Gl08VertexStreamBinding streams[2];
				streams[0] = s_boundStream0;
				streams[1].buffer = s_instanceBuffer;
				streams[1].byte_offset = 0u;
				streams[1].stride_bytes = static_cast<uint32_t>(instanceStride);
				streams[1]._pad0 = 0u;
				s_coreApi.bind_vertex_streams(s_device, 2u, streams);
			}
		}
	}

	Gl08DrawIndexedInstancedDesc drawDesc;
	std::memset(&drawDesc, 0, sizeof(drawDesc));
	drawDesc.index_count_per_instance = static_cast<uint32_t>(s_boundIndexCount);
	drawDesc.instance_count = static_cast<uint32_t>(instanceCount);
	drawDesc.start_index = 0u;
	drawDesc.base_vertex = 0;
	drawDesc.start_instance = 0u;
	s_coreApi.draw_indexed_instanced(s_device, GL08_TOPO_TRIANGLE_LIST, &drawDesc);
}

// 8. setObjectContext
void Gl08Shim::setObjectContext(uint64 instanceId, const Transform & prevObjToWorld, const Vector & prevScale, uint32 flags)
{
	s_objectCtx.instance_id = static_cast<uint64_t>(instanceId);
	copyTransform(s_objectCtx.prev_obj_to_world, prevObjToWorld);
	s_objectCtx.prev_scale.x = prevScale.x;
	s_objectCtx.prev_scale.y = prevScale.y;
	s_objectCtx.prev_scale.z = prevScale.z;
	s_objectCtx.object_flags = static_cast<uint32_t>(flags);
	flushObjectContext();
}

// 9. setPreviousCameraTransform
void Gl08Shim::setPreviousCameraTransform(const Transform & prevWorldToCamera, const GlMatrix4x4 & prevProj)
{
	copyTransform(s_cameraState.prev_world_to_camera, prevWorldToCamera);
	copyMatrix4x4(s_cameraState.prev_projection, prevProj);
	s_hasPrevCamera = true;
	flushCameraState();
}

// 10. getPrimaryDepthTexture (cached; ABI v2 getter documented in README.md)
Texture * Gl08Shim::getPrimaryDepthTexture()
{
	return s_primaryDepthTex;
}

// ======================================================================
// Exported GetApi() Entrypoint
// ======================================================================

Gl_api const * GetApi()
{
	if (!s_glApiInitialized)
	{
		std::memset(&s_glApi, 0, sizeof(s_glApi));

		s_glApi.verify                                    = api_verify;
		s_glApi.install                                   = api_install;
		s_glApi.remove                                    = api_remove;
		s_glApi.displayModeChanged                        = api_displayModeChanged;
		s_glApi.getShaderCapability                       = api_getShaderCapability;
		s_glApi.requiresVertexAndPixelShaders             = api_requiresVertexAndPixelShaders;
		s_glApi.getOtherAdapterRects                      = api_getOtherAdapterRects;
		s_glApi.getVideoMemoryInMegabytes                 = api_getVideoMemoryInMegabytes;
		s_glApi.flushResources                            = api_flushResources;
		s_glApi.isGdiVisible                              = api_isGdiVisible;
		s_glApi.wasDeviceReset                            = api_wasDeviceReset;
		s_glApi.addDeviceLostCallback                     = api_addDeviceLostCallback;
		s_glApi.removeDeviceLostCallback                  = api_removeDeviceLostCallback;
		s_glApi.addDeviceRestoredCallback                 = api_addDeviceRestoredCallback;
		s_glApi.removeDeviceRestoredCallback              = api_removeDeviceRestoredCallback;

#ifdef _DEBUG
		s_glApi.setTexturesEnabled                        = api_setTexturesEnabled;
		s_glApi.showMipmapLevels                          = api_showMipmapLevels;
		s_glApi.getShowMipmapLevels                       = api_getShowMipmapLevels;
		s_glApi.setBadVertexBufferVertexShaderCombination = api_setBadVertexBufferVertexShaderCombination;
		s_glApi.getRenderedVerticesPointsLinesTrianglesCalls = api_getRenderedVerticesPointsLinesTrianglesCalls;
#endif

		s_glApi.supportsMipmappedCubeMaps                 = api_supportsMipmappedCubeMaps;
		s_glApi.supportsScissorRect                       = api_supportsScissorRect;
		s_glApi.supportsHardwareMouseCursor               = api_supportsHardwareMouseCursor;
		s_glApi.supportsTwoSidedStencil                   = api_supportsTwoSidedStencil;
		s_glApi.supportsStreamOffsets                     = api_supportsStreamOffsets;
		s_glApi.supportsDynamicTextures                   = api_supportsDynamicTextures;

		s_glApi.setBrightnessContrastGamma                = api_setBrightnessContrastGamma;
		s_glApi.resize                                    = api_resize;
		s_glApi.setWindowedMode                           = api_setWindowedMode;
		s_glApi.setFillMode                               = api_setFillMode;
		s_glApi.setCullMode                               = api_setCullMode;

		s_glApi.setPointSize                              = api_setPointSize;
		s_glApi.setPointSizeMax                           = api_setPointSizeMax;
		s_glApi.setPointSizeMin                           = api_setPointSizeMin;
		s_glApi.setPointScaleEnable                       = api_setPointScaleEnable;
		s_glApi.setPointScaleFactor                       = api_setPointScaleFactor;
		s_glApi.setPointSpriteEnable                      = api_setPointSpriteEnable;

		s_glApi.clearViewport                             = api_clearViewport;
		s_glApi.update                                    = api_update;
		s_glApi.beginScene                                = api_beginScene;
		s_glApi.endScene                                  = api_endScene;
		s_glApi.lockBackBuffer                            = api_lockBackBuffer;
		s_glApi.unlockBackBuffer                          = api_unlockBackBuffer;
		s_glApi.present                                   = api_present;
		s_glApi.presentToWindow                           = api_presentToWindow;
		s_glApi.setRenderTarget                           = api_setRenderTarget;
		s_glApi.copyRenderTargetToNonRenderTargetTexture  = api_copyRenderTargetToNonRenderTargetTexture;
		s_glApi.screenShot                                = api_screenShot;

		s_glApi.createShaderImplementationGraphicsData    = api_createShaderImplementationGraphicsData;
		s_glApi.createStaticShaderGraphicsData            = api_createStaticShaderGraphicsData;
		s_glApi.setBadVertexShaderStaticShader            = api_setBadVertexShaderStaticShader;
		s_glApi.setStaticShader                           = api_setStaticShader;

		s_glApi.setMouseCursor                            = api_setMouseCursor;
		s_glApi.showMouseCursor                           = api_showMouseCursor;

		s_glApi.setViewport                               = api_setViewport;
		s_glApi.setScissorRect                            = api_setScissorRect;
		s_glApi.setWorldToCameraTransform                 = api_setWorldToCameraTransform;
		s_glApi.setProjectionMatrix                       = api_setProjectionMatrix;
		s_glApi.setFog                                    = api_setFog;
		s_glApi.setObjectToWorldTransformAndScale         = api_setObjectToWorldTransformAndScale;
		s_glApi.setGlobalTexture                          = api_setGlobalTexture;
		s_glApi.releaseAllGlobalTextures                  = api_releaseAllGlobalTextures;
		s_glApi.setTextureTransform                       = api_setTextureTransform;
		s_glApi.setVertexShaderUserConstants              = api_setVertexShaderUserConstants;
		s_glApi.setPixelShaderUserConstants               = api_setPixelShaderUserConstants;
		s_glApi.setAlphaFadeOpacity                       = api_setAlphaFadeOpacity;
		s_glApi.setLights                                 = api_setLights;

		s_glApi.createStaticVertexBufferData              = api_createStaticVertexBufferData;
		s_glApi.createDynamicVertexBufferData             = api_createDynamicVertexBufferData;
		s_glApi.createVertexBufferVectorData              = api_createVertexBufferVectorData;
		s_glApi.setVertexBuffer                           = api_setVertexBuffer;
		s_glApi.setVertexBufferVector                     = api_setVertexBufferVector;

		s_glApi.createStaticIndexBufferData               = api_createStaticIndexBufferData;
		s_glApi.createDynamicIndexBufferData              = api_createDynamicIndexBufferData;
		s_glApi.setIndexBuffer                            = api_setIndexBuffer;
		s_glApi.setDynamicIndexBufferSize                 = api_setDynamicIndexBufferSize;

		s_glApi.getOneToOneUVMapping                      = api_getOneToOneUVMapping;
		s_glApi.createTextureData                         = api_createTextureData;
		s_glApi.createVertexShaderData                    = api_createVertexShaderData;
		s_glApi.createPixelShaderProgramData              = api_createPixelShaderProgramData;

		s_glApi.drawPointList                             = api_drawPointList;
		s_glApi.drawLineList                              = api_drawLineList;
		s_glApi.drawLineStrip                             = api_drawLineStrip;
		s_glApi.drawTriangleList                          = api_drawTriangleList;
		s_glApi.drawTriangleStrip                         = api_drawTriangleStrip;
		s_glApi.drawTriangleFan                           = api_drawTriangleFan;
		s_glApi.drawQuadList                              = api_drawQuadList;

		s_glApi.drawIndexedPointList                      = api_drawIndexedPointList;
		s_glApi.drawIndexedLineList                       = api_drawIndexedLineList;
		s_glApi.drawIndexedLineStrip                      = api_drawIndexedLineStrip;
		s_glApi.drawIndexedTriangleList                   = api_drawIndexedTriangleList;
		s_glApi.drawIndexedTriangleStrip                  = api_drawIndexedTriangleStrip;
		s_glApi.drawIndexedTriangleFan                    = api_drawIndexedTriangleFan;

		s_glApi.drawPartialPointList                      = api_drawPartialPointList;
		s_glApi.drawPartialLineList                       = api_drawPartialLineList;
		s_glApi.drawPartialLineStrip                      = api_drawPartialLineStrip;
		s_glApi.drawPartialTriangleList                   = api_drawPartialTriangleList;
		s_glApi.drawPartialTriangleStrip                  = api_drawPartialTriangleStrip;
		s_glApi.drawPartialTriangleFan                    = api_drawPartialTriangleFan;

		s_glApi.drawPartialIndexedPointList               = api_drawPartialIndexedPointList;
		s_glApi.drawPartialIndexedLineList                = api_drawPartialIndexedLineList;
		s_glApi.drawPartialIndexedLineStrip               = api_drawPartialIndexedLineStrip;
		s_glApi.drawPartialIndexedTriangleList            = api_drawPartialIndexedTriangleList;
		s_glApi.drawPartialIndexedTriangleStrip           = api_drawPartialIndexedTriangleStrip;
		s_glApi.drawPartialIndexedTriangleFan             = api_drawPartialIndexedTriangleFan;
		s_glApi.optimizeIndexBuffer                       = api_optimizeIndexBuffer;

		s_glApi.getMaximumVertexBufferStreamCount         = api_getMaximumVertexBufferStreamCount;
		s_glApi.setBloomEnabled                           = api_setBloomEnabled;
		s_glApi.pixSetMarker                              = api_pixSetMarker;
		s_glApi.pixBeginEvent                             = api_pixBeginEvent;
		s_glApi.pixEndEvent                               = api_pixEndEvent;
		s_glApi.writeImage                                = api_writeImage;
		s_glApi.supportsAntialias                         = api_supportsAntialias;
		s_glApi.setAntialiasEnabled                       = api_setAntialiasEnabled;

#if PRODUCTION == 0
		s_glApi.createVideoBuffers                        = api_createVideoBuffers;
		s_glApi.fillVideoBuffers                          = api_fillVideoBuffers;
		s_glApi.getVideoBufferData                        = api_getVideoBufferData;
		s_glApi.releaseVideoBuffers                       = api_releaseVideoBuffers;
#endif

		// All 10 NextGen extension pointers
		s_glApi.beginRenderPhase                          = Gl08Shim::beginRenderPhase;
		s_glApi.setDepthOnlyTarget                        = Gl08Shim::setDepthOnlyTarget;
		s_glApi.restorePrimaryRenderTarget                = Gl08Shim::restorePrimaryRenderTarget;
		s_glApi.setDepthBias                              = Gl08Shim::setDepthBias;
		s_glApi.setClipPlane                              = Gl08Shim::setClipPlane;
		s_glApi.setClipPlaneEnable                        = Gl08Shim::setClipPlaneEnable;
		s_glApi.drawIndexedInstanced                      = Gl08Shim::drawIndexedInstanced;
		s_glApi.setObjectContext                          = Gl08Shim::setObjectContext;
		s_glApi.setPreviousCameraTransform                = Gl08Shim::setPreviousCameraTransform;
		s_glApi.getPrimaryDepthTexture                    = Gl08Shim::getPrimaryDepthTexture;

		s_glApiInitialized = true;
	}

	return &s_glApi;
}

// ======================================================================
//
// Gl08Shim.h
//
// Thin VS2013 (v120) C++11 ABI-firewall shim (`gl08_r.dll`) exposing
// SWG's legacy `Gl_api` via `GetApi()` and marshaling pure-C POD structs
// across the firewall into `gl08_core.dll` (`gl08_c_abi.h`, ABI v1).
//
// ZERO modern Vulkan headers, ZERO STL crossing the DLL boundary,
// strict VS2013 (v120) C++11 compatibility.
//
// ======================================================================

#ifndef INCLUDED_Gl08Shim_H
#define INCLUDED_Gl08Shim_H

// ======================================================================

#include "../Gl08Abi/gl08_c_abi.h"
#include "clientGraphics/Gl_dll.def"

// ======================================================================

#if defined(_WIN32)
#  if defined(GL08_SHIM_EXPORTS)
#    define GL08_SHIM_EXPORT __declspec(dllexport)
#  else
#    define GL08_SHIM_EXPORT __declspec(dllimport)
#  endif
#else
#  define GL08_SHIM_EXPORT
#endif

// ======================================================================
// Single Exported Entrypoint Required by clientGraphics/Graphics.cpp
// ======================================================================

extern "C" GL08_SHIM_EXPORT Gl_api const * GetApi();

// ======================================================================
// Shim Diagnostics & Lifecycle State Inspection
// ======================================================================

enum Gl08ShimCoreStatus
{
	GL08_SHIM_CORE_UNLOADED = 0,
	GL08_SHIM_CORE_LOADED_OK,
	GL08_SHIM_CORE_DLL_MISSING,
	GL08_SHIM_CORE_ENTRYPOINT_MISSING,
	GL08_SHIM_CORE_ABI_MISMATCH,
	GL08_SHIM_CORE_INIT_FAILED
};

class Gl08Shim
{
public:
	static Gl08ShimCoreStatus getCoreStatus();
	static bool               isCoreAvailable();
	static bool               isFallbackModeActive();
	static uint32_t           getReportedCoreAbiVersion();

	static bool               verify();
	static bool               install(Gl_install * glInstall);
	static void               remove();

	// NextGen extension entrypoints (all 10 pointers in Gl_api)
	static void      beginRenderPhase(Tag phase);
	static void      setDepthOnlyTarget(Texture * depthTex, int width, int height);
	static void      restorePrimaryRenderTarget();
	static void      setDepthBias(float bias, float slopeScaleBias);
	static void      setClipPlane(int index, const float plane[4]);
	static void      setClipPlaneEnable(uint32 mask);
	static void      drawIndexedInstanced(int instanceCount, const void * instanceData, int instanceStride);
	static void      setObjectContext(uint64 instanceId, const Transform & prevObjToWorld, const Vector & prevScale, uint32 flags);
	static void      setPreviousCameraTransform(const Transform & prevWorldToCamera, const GlMatrix4x4 & prevProj);
	static Texture * getPrimaryDepthTexture();

private:
	Gl08Shim();
};

// ======================================================================

#endif // INCLUDED_Gl08Shim_H

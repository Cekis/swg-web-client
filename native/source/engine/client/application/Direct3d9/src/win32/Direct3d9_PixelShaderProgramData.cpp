// ======================================================================
//
// Direct3d9_PixelShaderProgramData.cpp
// Copyright 2002, Sony Online Entertainment Inc.
// All Rights Reserved.
//
// ======================================================================

#include "FirstDirect3d9.h"
#include "Direct3d9_PixelShaderProgramData.h"

#ifdef VSPS

#include "Direct3d9.h"
#include "ConfigDirect3d9.h"
#include "Direct3d9_ShaderCache.h"
#include "clientGraphics/ShaderCapability.h"
#include "fileInterface/AbstractFile.h"
#include "sharedFile/TreeFile.h"
#include "sharedFoundation/ConfigFile.h"

#include <float.h>
#include <stdio.h>
#include <string.h>
#include <vector>
#include <d3dx9.h>
#include <d3dx9shader.h>

// ======================================================================

namespace Direct3d9_PixelShaderProgramDataNamespace
{
	const DWORD cms_ps30VersionToken = 0xFFFF0300u;

	class NextGenIncludeHandler : public ID3DXInclude
	{
	public:
		virtual HRESULT STDMETHODCALLTYPE Open(D3DXINCLUDE_TYPE, LPCSTR pFileName, LPCVOID, LPCVOID * ppData, UINT * pBytes)
		{
			if (!pFileName || !ppData || !pBytes)
				return E_INVALIDARG;

			if (strncmp(pFileName, "../../", 6) == 0)
				pFileName += 6;

			AbstractFile * file = TreeFile::open(pFileName, AbstractFile::PriorityData, true);
			if (!file)
				return STG_E_FILENOTFOUND;

			*pBytes = static_cast<UINT>(file->length());
			*ppData = file->readEntireFileAndClose();
			delete file;
			return S_OK;
		}

		virtual HRESULT STDMETHODCALLTYPE Close(LPCVOID pData)
		{
			delete [] (const_cast<byte *>(reinterpret_cast<byte const *>(pData)));
			return S_OK;
		}
	};

	uint64 hashD3dxDefines(std::vector<D3DXMACRO> const & defines, char const * entryPoint)
	{
		uint64 hash = Direct3d9_ShaderCache::hashString(entryPoint ? entryPoint : "");
		for (size_t i = 0; i < defines.size(); ++i)
		{
			if (!defines[i].Name)
				break;
			hash = Direct3d9_ShaderCache::hashMacro(defines[i].Name, defines[i].Definition, hash);
		}
		return hash;
	}

	void copyErrorMessage(ID3DXBuffer * errorBufferObj, char * outBuffer, unsigned int outBufferSize)
	{
		if (!outBuffer || outBufferSize == 0)
			return;

		if (!errorBufferObj || !errorBufferObj->GetBufferPointer())
		{
			outBuffer[0] = '\0';
			return;
		}

		char const * msg = static_cast<char const *>(errorBufferObj->GetBufferPointer());
		size_t const msgLen = strlen(msg);
		size_t const copyLen = (msgLen < static_cast<size_t>(outBufferSize) - 1) ? msgLen : (static_cast<size_t>(outBufferSize) - 1);
		if (copyLen > 0)
			memcpy(outBuffer, msg, copyLen);
		outBuffer[copyLen] = '\0';
	}

	bool deviceSupportsPixelShaderVersion(DWORD versionMajor, DWORD versionMinor)
	{
		IDirect3DDevice9 * device = Direct3d9::getDevice();
		if (!device)
			return false;

		D3DCAPS9 caps;
		if (FAILED(device->GetDeviceCaps(&caps)))
			return false;

		DWORD const required = ((versionMajor & 0xFFu) << 8) | (versionMinor & 0xFFu);
		return (caps.PixelShaderVersion & 0xFFFFu) >= required;
	}
}
using namespace Direct3d9_PixelShaderProgramDataNamespace;

// ======================================================================

bool Direct3d9_PixelShaderProgramData::supportsShaderModel3()
{
	return deviceSupportsPixelShaderVersion(3, 0);
}

// ----------------------------------------------------------------------

IDirect3DPixelShader9 * Direct3d9_PixelShaderProgramData::compileNextGenPS(
	char const * hlsl,
	char const * entryPoint,
	char const * profile,
	Direct3d9_ShaderCache::Macro const * defines,
	unsigned long compileFlags,
	char * errorBuffer,
	unsigned int errorBufferSize)
{
	if (errorBuffer && errorBufferSize > 0)
		errorBuffer[0] = '\0';

	if (!hlsl || hlsl[0] == '\0')
		return NULL;

	IDirect3DDevice9 * device = Direct3d9::getDevice();
	if (!device)
		return NULL;

	char const * effectiveEntry = (entryPoint && entryPoint[0] != '\0') ? entryPoint : "main";
	char const * effectiveProfile = (profile && profile[0] != '\0') ? profile : "ps_3_0";

	bool const wantsSm3 = (strncmp(effectiveProfile, "ps_3_", 5) == 0);
	if (wantsSm3 && !supportsShaderModel3())
	{
		if (errorBuffer && errorBufferSize > 0)
		{
			_snprintf(errorBuffer, errorBufferSize, "Device does not support %s", effectiveProfile);
			errorBuffer[errorBufferSize - 1] = '\0';
		}
		DEBUG_REPORT_LOG_PRINT(true, ("Direct3d9_PixelShaderProgramData::compileNextGenPS: device does not support %s\n", effectiveProfile));
		return NULL;
	}

	std::vector<D3DXMACRO> d3dxDefines;
	if (defines)
	{
		for (size_t i = 0; defines[i].name != NULL; ++i)
		{
			D3DXMACRO m;
			m.Name = defines[i].name;
			m.Definition = defines[i].definition;
			d3dxDefines.push_back(m);
		}
	}
	{
		D3DXMACRO terminator = { NULL, NULL };
		d3dxDefines.push_back(terminator);
	}

	size_t const hlslLen = strlen(hlsl);
	uint64 const definesHash = hashD3dxDefines(d3dxDefines, effectiveEntry);
	Direct3d9_ShaderCache::CacheKey const cacheKey = Direct3d9_ShaderCache::makeKey(
		hlsl,
		hlslLen,
		effectiveProfile,
		definesHash,
		static_cast<uint32>(compileFlags));

	std::vector<uint8> cachedBytecode;
	if (Direct3d9_ShaderCache::load(cacheKey, cachedBytecode))
	{
		IDirect3DPixelShader9 * cachedShader = NULL;
		HRESULT const hr = device->CreatePixelShader(reinterpret_cast<DWORD const *>(&cachedBytecode[0]), &cachedShader);
		if (SUCCEEDED(hr) && cachedShader)
			return cachedShader;
		DEBUG_REPORT_LOG_PRINT(true, ("Direct3d9_PixelShaderProgramData::compileNextGenPS: cached shader rejected (0x%08lx), recompiling\n", static_cast<unsigned long>(hr)));
	}

	NextGenIncludeHandler includeHandler;
	ID3DXBuffer * compiledShader = NULL;
	ID3DXBuffer * error = NULL;
	HRESULT const result = D3DXCompileShader(
		hlsl,
		static_cast<UINT>(hlslLen),
		&d3dxDefines[0],
		&includeHandler,
		effectiveEntry,
		effectiveProfile,
		static_cast<DWORD>(compileFlags),
		&compiledShader,
		&error,
		NULL);

	_clearfp();

	if (error)
	{
		copyErrorMessage(error, errorBuffer, errorBufferSize);
		DEBUG_REPORT_LOG_PRINT(true, ("%s", static_cast<char const *>(error->GetBufferPointer())));
		error->Release();
	}

	if (FAILED(result) || !compiledShader)
	{
		if (compiledShader)
			compiledShader->Release();
		return NULL;
	}

	void const * bytecodePtr = compiledShader->GetBufferPointer();
	size_t const bytecodeSize = static_cast<size_t>(compiledShader->GetBufferSize());
	Direct3d9_ShaderCache::store(cacheKey, bytecodePtr, bytecodeSize);

	IDirect3DPixelShader9 * pixelShader = NULL;
	HRESULT const hresult = device->CreatePixelShader(reinterpret_cast<DWORD const *>(bytecodePtr), &pixelShader);
	compiledShader->Release();

	if (FAILED(hresult))
	{
		DEBUG_REPORT_LOG_PRINT(true, ("Direct3d9_PixelShaderProgramData::compileNextGenPS: CreatePixelShader failed (0x%08lx)\n", static_cast<unsigned long>(hresult)));
		return NULL;
	}

	return pixelShader;
}

// ======================================================================

// Only replace the inspected W2 or Source c5 ABI programs. Program names alone are
// insufficient since other packs ship different alpha and tint conventions.
// Keep ps_2_0 to pair with the existing vertex shaders, including COLOR0
// radiosity from W2 interior meshes and the VS-managed fog output.
namespace
{
	struct SurfaceProgram
	{
		char const * path;
		UINT length;
		uint64 fingerprint;
		char const * variant;
		bool requiresLighting;
		bool qualifiedStock;
	};

	SurfaceProgram const surfaces[] =
	{
		{ "pixel_program/a_simple_bump_ps20.psh", 528, 0x23806e92ae98d58aULL, "AK_BASE" },
		{ "pixel_program/a_detail_bump_ps20.psh", 616, 0xc835d99c0a1701e3ULL, "AK_DETAIL" },
		{ "pixel_program/a_2blend_dirt_bump_ps20.psh", 772, 0x35a3c2be9577c709ULL, "AK_DIRT" },
		{ "pixel_program/a_alpha_bump_ps20.psh", 532, 0xe07c37323078ed6dULL, "AK_BLEND" },
		{ "pixel_program/a_punchout_bump_ps20.psh", 556, 0xe7868d10933fabefULL, "AK_CUTOUT" },
		{ "pixel_program/a_specmap_bump_ps20.psh", 912, 0x44994cb2f0a45568ULL, "AK_SPEC" },
		{ "pixel_program/a_specmap_bump_detail_ps20.psh", 996, 0x087b0bc5e0e2122fULL, "AK_SPEC_DETAIL" },
		{ "pixel_program/w2_c_spec_bump_ps20.psh", 888, 0x272edced5a126768ULL, "AK_SPEC_FULL" },
		{ "pixel_program/h_alpha_bump_ps20.psh", 584, 0x0d7d2e24ff89fa18ULL, "AK_TINT_BLEND" },
		{ "pixel_program/h_simple_bump_ps20.psh", 580, 0x876785bbf53a86c0ULL, "AK_TINT" },
		{ "pixel_program/h_color2_bump_ps20.psh", 664, 0x5d72b52f1be774ecULL, "AK_HUE" },
		{ "pixel_program/h_specmap_bump_ps20.psh", 960, 0x754910548a226ad0ULL, "AK_TINT_SPEC" },
		{ "pixel_program/h_color2_specmap_bump_ps20.psh", 1044, 0x08bd207b62afe589ULL, "AK_HUE_SPEC" },
		{ "pixel_program/h_color2_specmap_cbmp_ps20.psh", 1196, 0x2cdead3f770d5cccULL, "AK_HUE_COMP" },
		{ "pixel_program/h_color2_specmap_bump_aniso_ps20.psh", 1192, 0xdb2414c6a57025ceULL, "AK_HUE_ANISO" },
		{ "pixel_program/h_specmap_bump_aniso_ps20.psh", 1108, 0xb4566a0285c1dc3fULL, "AK_TINT_ANISO" },
		{ "pixel_program/h_specmap_cbmp_ps20.psh", 1052, 0xc172fdccbf100478ULL, "AK_TINT_COMP" },
		{ "pixel_program/a_specmap_cbmp_ps20.psh", 1004, 0xbc7f73b1e3cac47bULL, "AK_SPEC_COMP" },
		{ "pixel_program/a_envmask_specmap_cbmp_ps20.psh", 1344, 0x9de006794bf9a31cULL, "AK_ENV_COMP" },
		{ "pixel_program/h_alpha_color2_cbmp_ps20.psh", 1176, 0xe339e30cd0f9ccd2ULL, "AK_HAIR_COMP" },
		{ "pixel_program/a_specmap_bump_aniso_ps20.psh", 1060, 0xfaeaf15384b4b1e7ULL, "AK_SPEC_ANISO" },
		{ "pixel_program/a_specmap_cbmp_emismap_bloom_ps20.psh", 1128, 0x6a48e855322579d7ULL, "AK_EMIT_COMP" },
		// Source PEXE identities. Only eligible under the lighting opt-in.
		// Ship livery uses two independent coverage masks and a third
		// reflectance map. Never route these programs through AK_HUE_COMP.
		{ "pixel_program/h_color2w_specmap_cbmp_ps20.psh", 1428, 0xf3d659e4d6c0ebaaULL, "AK_HULL_COMP", true },
		{ "pixel_program/h_color2w_specmap_cbmp_emismap_ps20.psh", 1500, 0x7fdf1c1968dee8ddULL, "AK_HULL_EMIT", true },
		{ "pixel_program/h_color2w_specmap_ps20.psh", 1228, 0x1a68bf7c8081a0d6ULL, "AK_HULL_LOD", true },
		{ "pixel_program/a_specmap_cbmp_emismap_vcolor_bloom_ps20.psh", 1244, 0x424621e1f34d90b2ULL, "AK_COCKPIT_COMP", true },
		{ "pixel_program/a_simple_bump_ps20.psh", 664, 0x32f8f173a9a3e34cULL, "AK_BASE", true, true },
		{ "pixel_program/a_detail_bump_ps20.psh", 752, 0x68753e447445f4aeULL, "AK_DETAIL", true, true },
		{ "pixel_program/a_2blend_dirt_bump_ps20.psh", 908, 0x94bd80fe74ae75f0ULL, "AK_DIRT", true, true },
		{ "pixel_program/a_alpha_bump_ps20.psh", 668, 0x2f847ff47bbe7964ULL, "AK_BLEND", true },
		{ "pixel_program/a_punchout_bump_ps20.psh", 692, 0x6ef6f6f61a674082ULL, "AK_CUTOUT", true },
		{ "pixel_program/a_specmap_bump_ps20.psh", 1012, 0x12c28970833a8730ULL, "AK_SPEC", true, true },
		{ "pixel_program/a_specmap_bump_detail_ps20.psh", 1100, 0x51fda7d1595bdbcbULL, "AK_SPEC_DETAIL", true, true },
		{ "pixel_program/h_alpha_bump_ps20.psh", 720, 0x774473831c7c5aa1ULL, "AK_TINT_BLEND", true },
		{ "pixel_program/h_simple_bump_ps20.psh", 716, 0xe2304a66e8f421d5ULL, "AK_TINT", true },
		{ "pixel_program/h_color2_bump_ps20.psh", 800, 0x05ccc67ad6ee5f65ULL, "AK_HUE", true },
		{ "pixel_program/h_specmap_bump_ps20.psh", 1060, 0x7749727a3d4ceaaeULL, "AK_TINT_SPEC", true },
		{ "pixel_program/h_color2_specmap_bump_ps20.psh", 1144, 0xfba9fa89dd9b1852ULL, "AK_HUE_SPEC", true },
		{ "pixel_program/h_color2_specmap_cbmp_ps20.psh", 1296, 0x1fc2d35fe8532b66ULL, "AK_HUE_COMP", true },
		{ "pixel_program/h_color2_specmap_bump_aniso_ps20.psh", 1304, 0xa10e1a2a03df8157ULL, "AK_HUE_ANISO", true },
		{ "pixel_program/h_specmap_bump_aniso_ps20.psh", 1220, 0xa7074c6089326188ULL, "AK_TINT_ANISO", true },
		{ "pixel_program/h_specmap_cbmp_ps20.psh", 1152, 0xa336d7861c26eb98ULL, "AK_TINT_COMP", true },
		{ "pixel_program/a_specmap_cbmp_ps20.psh", 1104, 0x7405ef4269eb11abULL, "AK_SPEC_COMP", true },
		{ "pixel_program/a_envmask_specmap_cbmp_ps20.psh", 1460, 0x65a9ad1ba0bbc4d6ULL, "AK_ENV_COMP", true },
		{ "pixel_program/h_alpha_color2_cbmp_ps20.psh", 1276, 0x3302edb8dcea36d6ULL, "AK_HAIR_COMP", true },
		{ "pixel_program/a_specmap_bump_aniso_ps20.psh", 1172, 0x7e50cd66315cc31bULL, "AK_SPEC_ANISO", true },
		{ "pixel_program/a_specmap_cbmp_emismap_bloom_ps20.psh", 1228, 0xd1daac3dd82116d7ULL, "AK_EMIT_COMP", true },
		// VS1.1 supplies a biased light vector in t2, unlike the usual VS2 path.
		{ "pixel_program/a_emismap_bump_ps11.psh", 648, 0x448d90080fa4e670ULL, "AK_WINDOW_EMISSIVE", true },
		// Non-bump stock programs, also supplied by the hemisphere archive.
		{ "pixel_program/a_alpha_pp_ps20.psh", 612, 0xe581b04e40b3c33aULL, "AK_FAR_ALPHA", true },
		{ "pixel_program/a_punchout_ps20.psh", 636, 0xf62f9b9261ef7794ULL, "AK_FAR_PUNCHOUT", true },
		{ "pixel_program/a_2blend_dirt_ps20.psh", 852, 0xfc96354b7e281b3dULL, "AK_FAR_DIRT", true },
		{ "pixel_program/h_color2_specmap_aniso_ps20.psh", 1264, 0xbacf45fde3798d06ULL, "AK_FAR_COLOR2_ANISO", true },
		{ "pixel_program/a_simple_pp_ps20.psh", 608, 0x8e91af9ae34a6212ULL, "AK_OBJ_A_SIMPLE_PP", true },
		{ "pixel_program/h_simple_pp_ps20.psh", 660, 0x3774b73c93c8ed75ULL, "AK_OBJ_H_SIMPLE_PP", true },
		{ "pixel_program/h_color2_pp_ps20.psh", 744, 0x4b81fdebab4e56e2ULL, "AK_OBJ_H_COLOR2_PP", true },
		{ "pixel_program/a_detail_pp_ps20.psh", 696, 0x7e7a3dfe374d82a7ULL, "AK_OBJ_A_DETAIL_PP", true },
		{ "pixel_program/a_spec_pp_ps20.psh", 892, 0x19f86f927a7eaf65ULL, "AK_OBJ_A_SPEC_PP", true },
		{ "pixel_program/h_spec_pp_ps20.psh", 944, 0x3f8ebeae5fdfa796ULL, "AK_OBJ_H_SPEC_PP", true },
		{ "pixel_program/a_specmap_pp_ps20.psh", 968, 0x07c4dd0d209e2bebULL, "AK_OBJ_A_SPECMAP_PP", true },
		{ "pixel_program/h_specmap_pp_ps20.psh", 1116, 0xe8a883feff5bf300ULL, "AK_OBJ_H_SPECMAP_PP", true },
		{ "pixel_program/h_color2_specmap_pp_ps20.psh", 1104, 0xa891616c773f47eaULL, "AK_OBJ_H_COLOR2_SPECMAP_PP", true },
		{ "pixel_program/a_detail_specmap_ps20.psh", 1068, 0x1bdbfc8ff8f70dd8ULL, "AK_OBJ_A_DETAIL_SPECMAP", true },
		{ "pixel_program/a_envmask_specmap_ps20.psh", 1168, 0x2c981b10681913b3ULL, "AK_OBJ_A_ENVMASK_SPECMAP", true },
		{ "pixel_program/h_envmask_specmap_ps20.psh", 1220, 0x227c91baede012edULL, "AK_OBJ_H_ENVMASK_SPECMAP", true },
		{ "pixel_program/a_envmask_spec_ps20.psh", 1092, 0x89b4690d206e3b09ULL, "AK_OBJ_A_ENVMASK_SPEC", true },
		{ "pixel_program/h_specmap_aniso_ps20.psh", 1180, 0x745c78bb99340a51ULL, "AK_OBJ_H_SPECMAP_ANISO", true },
	};

	// At most one trace record per installed program. An async loader may
	// create and retire programs while the render thread changes state.
	void * volatile pendingSurfaceBinds[sizeof(surfaces) / sizeof(surfaces[0])] = {};

	void logSurface(char const * event, SurfaceProgram const & entry, char const * reason = "")
	{
		FILE * f = fopen("material.log", "a");
		if (f)
		{
			fprintf(f, "%s %s %s %s\n", event, entry.variant, entry.path, reason);
			fclose(f);
		}
	}

	void * volatile leafPrograms[sizeof(surfaces) / sizeof(surfaces[0])] = {};
	void * volatile canopyPrograms[sizeof(surfaces) / sizeof(surfaces[0])] = {};

	char const surfaceSource[] = R"AKPS(
#if defined(AK_HULL_COMP) || defined(AK_HULL_EMIT) || defined(AK_HULL_LOD)
#define HULL_SURFACE 1
#endif
#if defined(AK_LIGHTING) && (defined(HULL_SURFACE) || defined(AK_COCKPIT_COMP) || defined(AK_BASE) || defined(AK_DETAIL))
#define RADIANCE_SURFACE 1
#endif
#ifndef AK_SIGNED_SKY
#define AK_SIGNED_SKY 0
#endif
#ifndef AK_SHEET_LOBE
#define AK_SHEET_LOBE 0
#endif
#ifndef AK_MASONRY_IRRADIANCE
#define AK_MASONRY_IRRADIANCE 0
#endif
#if AK_MASONRY_IRRADIANCE && defined(AK_SCENE_RADIANCE) && defined(AK_BRDF) && defined(AK_LIGHTING) && (defined(AK_BASE) || defined(AK_DETAIL) || defined(AK_SPEC) || defined(AK_SPEC_DETAIL) || defined(AK_WINDOW_EMISSIVE))
#define AK_RECEIVER 1
#endif
#ifndef AK_MASONRY_FILTER
#define AK_MASONRY_FILTER 0
#endif
#if AK_MASONRY_FILTER && defined(AK_SCENE_RADIANCE) && defined(AK_BRDF) && defined(AK_LIGHTING) && (defined(AK_BASE) || defined(AK_DETAIL) || defined(AK_SPEC) || defined(AK_SPEC_DETAIL) || defined(AK_WINDOW_EMISSIVE))
#define AK_SURFACE_FILTER 1
#endif
// Only mapped opaque surfaces with a verified RGB relief channel.
// Keep foliage, paint, tinted costumes, ship decals and cubemaps separate.
#if defined(AK_SCENE_RADIANCE) && defined(AK_LIGHTING) && defined(AK_BRDF) && (defined(AK_BASE) || defined(AK_DETAIL) || defined(AK_DIRT) || defined(AK_SPEC_DETAIL) || defined(AK_CARVED))
#define AK_RELIEF_LIGHT 1
#endif
// Stock cutouts and blends have no normal sampler. Object-space
// inputs also apply to the unbumped two-detail dirt program.
#if defined(AK_FAR_ALPHA) || defined(AK_FAR_PUNCHOUT) || defined(AK_FAR_DIRT)
#define OBJ_NORMAL 1
#elif defined(AK_FAR_COLOR2_ANISO)
#define AK_OBJ_H_COLOR2_SPECMAP_PP 1
#define ANISO_LOBE 1
#endif
// Non-bump programs provide the geometric normal in object space.
// Do not interpret the detail, specular or cubemap slot as a normal.
#if defined(AK_OBJ_A_DETAIL_SPECMAP) || defined(AK_OBJ_A_DETAIL_PP)
#define OBJ_DETAIL 1
#endif
#if defined(AK_OBJ_A_ENVMASK_SPECMAP) || defined(AK_OBJ_H_ENVMASK_SPECMAP) || defined(AK_OBJ_A_ENVMASK_SPEC)
#define OBJ_CUBE 1
#endif
#if defined(AK_OBJ_A_SPEC_PP) || defined(AK_OBJ_H_SPEC_PP) || defined(AK_OBJ_A_ENVMASK_SPEC)
#define OBJ_UNMASKED 1
#endif
#if defined(AK_HULL_LOD) || defined(OBJ_CUBE) || defined(OBJ_UNMASKED) || defined(AK_OBJ_A_SPECMAP_PP) || defined(AK_OBJ_H_SPECMAP_PP) || defined(AK_OBJ_H_COLOR2_SPECMAP_PP) || defined(AK_OBJ_A_DETAIL_SPECMAP) || defined(AK_OBJ_H_SPECMAP_ANISO)
#define OBJ_SPEC 1
#define HAS_SPEC 1
#endif
#if defined(OBJ_SPEC) || defined(OBJ_DETAIL) || defined(AK_OBJ_A_SIMPLE_PP) || defined(AK_OBJ_H_SIMPLE_PP) || defined(AK_OBJ_H_COLOR2_PP)
#define OBJ_NORMAL 1
#endif
#if defined(AK_HUE_COMP) || defined(AK_TINT_COMP) || defined(AK_SPEC_COMP) || defined(AK_ENV_COMP) || defined(AK_HAIR_COMP) || defined(AK_EMIT_COMP) || defined(AK_HULL_COMP) || defined(AK_HULL_EMIT) || defined(AK_COCKPIT_COMP)
#define COMPRESSED_NORMAL 1
#endif
#if defined(AK_OBJ_H_SPECMAP_ANISO) || defined(AK_HUE_ANISO) || defined(AK_TINT_ANISO) || defined(AK_SPEC_ANISO)
#define ANISO_LOBE 1
#endif
#if defined(COMPRESSED_NORMAL) || defined(ANISO_LOBE) || defined(AK_SPEC) || defined(AK_SPEC_FULL) || defined(AK_SPEC_DETAIL) || defined(AK_TINT_SPEC) || defined(AK_HUE_SPEC)
#define HAS_SPEC 1
#endif
// Restrict paint response to two-hue materials that carry a separate
// reflectance channel. The object's colour alpha remains a palette mix.
#if defined(AK_LIGHTING) && (defined(AK_HUE_SPEC) || defined(AK_HUE_ANISO) || defined(AK_HUE_COMP) || defined(AK_OBJ_H_COLOR2_SPECMAP_PP))
#define PAINT_SURFACE 1
#endif
#if defined(AK_LIGHTING) && (defined(AK_SPEC_DETAIL) || defined(AK_OBJ_A_DETAIL_SPECMAP))
#define DETAIL_SURFACE 1
#endif
// RGB-only energy accounting for opaque, non-emissive materials. Leave
// cubemaps, ship paint, cutouts, bloom assets and their alpha contract alone.
#if defined(AK_SCENE_RADIANCE) && defined(AK_LIGHTING) && defined(AK_BRDF) && defined(HAS_SPEC) && !defined(HULL_SURFACE) && !defined(AK_COCKPIT_COMP) && !defined(AK_HAIR_COMP) && !defined(AK_EMIT_COMP) && !defined(AK_ENV_COMP) && !defined(OBJ_CUBE)
#define AK_SURFACE_ENERGY 1
#endif
float4 localDirection : register(c0);
float4 keyDiffuse     : register(c1);
float4 keySpecular    : register(c2);
float4 tangentMinusDiffuse : register(c3); // alpha retains bloom enabled
float4 tangentMinusBack    : register(c4); // alpha retains scene time
float4 tintA          : register(c5);
float4 tintB          : register(c6);
float4 materialSpec   : register(c7);
sampler2D baseMap : register(s0);
#if defined(OBJ_NORMAL)
#if defined(AK_FAR_DIRT)
sampler2D secondMap : register(s1);
sampler2D maskMap : register(s2);
sampler2D dirtMap : register(s3);
#elif defined(AK_HULL_LOD)
sampler2D hueMap : register(s1);
sampler2D specMap : register(s2);
#elif defined(OBJ_DETAIL)
sampler2D detailMap : register(s1);
#ifdef OBJ_SPEC
sampler2D specMap : register(s2);
#endif
#elif defined(OBJ_SPEC) && !defined(OBJ_UNMASKED)
sampler2D specMap : register(s1);
#endif
#ifdef AK_OBJ_A_ENVMASK_SPEC
samplerCUBE environmentMap : register(s1);
#elif defined(OBJ_CUBE)
samplerCUBE environmentMap : register(s2);
#endif
#elif defined(AK_DIRT)
sampler2D secondMap : register(s1);
sampler2D maskMap : register(s2);
sampler2D dirtMap : register(s3);
sampler2D reliefMap : register(s4);
#elif defined(AK_SPEC_DETAIL)
sampler2D detailMap : register(s1);
sampler2D reliefMap : register(s2);
#elif defined(AK_ENV_COMP)
sampler2D specMap : register(s1);
sampler2D reliefMap : register(s2);
samplerCUBE environmentMap : register(s3);
#else
sampler2D reliefMap : register(s1);
#if defined(AK_HULL_COMP) || defined(AK_HULL_EMIT)
sampler2D hueMap : register(s2);
sampler2D specMap : register(s3);
#ifdef AK_HULL_EMIT
sampler2D emissionMap : register(s4);
#endif
#elif defined(AK_DETAIL)
sampler2D detailMap : register(s2);
#elif defined(AK_HUE_COMP) || defined(AK_HAIR_COMP)
sampler2D specMap : register(s2);
#ifdef AK_HAIR_COMP
sampler2D hueMap : register(s3);
#endif
#elif defined(AK_EMIT_COMP) || defined(AK_COCKPIT_COMP)
sampler2D emissionMap : register(s2);
#endif
#endif

#ifdef AK_BRDF
// GGX with correlated visibility. Preserve the Legacy material register
// contract rather than treating the hue and specular masks as ORM data.
// Legacy COLOR/TEXCOORD varyings have a half vector instead of a view
// vector. No ORM, probe or new constants are assumed for these effects.
float surfaceRoughness(float mask)
{
	float width2 = 2.0 / (max(1.0, localDirection.w) + 2.0);
	return clamp(sqrt(sqrt(width2)) + 0.17 * (1.0 - mask), 0.32, 0.9);
}

float3 surfaceSpecular(float3 N, float3 L, float3 H, float mask, float roughness,
                       float3 otherLights, out float3 diffuseLoss)
{
	float ndl = saturate(dot(N,L));
	float ndh = saturate(dot(N,H));
	float vdh = saturate(dot(L,H));
	// The stock VS passes H = normalize(V + L). Invert the reflection
	// before clamping cosines so a back-facing view cannot produce a glint.
	float viewCos = dot(N, 2.0 * vdh * H - L);
	float ndv = saturate(viewCos);
	float a = roughness * roughness;
	float a2 = a * a;
	float denom = ndh * ndh * (a2 - 1.0) + 1.0;
	float D = a2 / (3.14159265 * denom * denom);
	// Joint Smith visibility times N.L. Guard simultaneous grazing angles.
	float2 c = float2(ndl, ndv);
	float2 projected = sqrt(a2 + (1.0 - a2) * c*c);
	float visibility = 0.5 * ndl / max(dot(c, projected.yx), 0.0001);
	float3 f0 = saturate(materialSpec.rgb) * 0.16;
	float f = 1.0 - vdh;
	float grazing = saturate(50.0 * max(f0.r, max(f0.g, f0.b)));
	float3 F = lerp(f0, grazing, f*f*f*f*f);
	// Fade the last two degrees of perturbed normals to suppress the
	// discontinuity when a bump tilts away from the viewer.
	float visible = saturate(ndv * 32.0);
	diffuseLoss = F * (mask * ndl * visible);
	float3 response = F * (D * visibility);
#ifdef ANISO_LOBE
	// Keep a secondary off-axis lobe from the two-hue armor/cloth shader.
	float peak = 1.0 - abs(1.0 - 1.25 * ndh);
	response += f0 * (max(0.0, pow(peak, max(0.15, localDirection.w * 0.15)) - 0.15) * ndl);
#endif
	return mask * (otherLights + keySpecular.rgb * (visible * response));
}
#endif

float4 main(float3 indirect : COLOR0,
#ifdef HAS_SPEC
            float3 vertexSpecular : COLOR1,
#endif
            float2 baseUV : TEXCOORD0,
#if defined(AK_FAR_DIRT)
            float2 secondUV : TEXCOORD1, float2 maskUV : TEXCOORD2,
            float2 dirtUV : TEXCOORD3, float3 N : TEXCOORD4
#elif defined(AK_OBJ_A_DETAIL_SPECMAP)
            float2 detailUV : TEXCOORD1, float2 specUV : TEXCOORD2,
            float3 N : TEXCOORD3, float3 H : TEXCOORD4
#elif defined(AK_OBJ_A_DETAIL_PP)
            float2 detailUV : TEXCOORD1, float3 N : TEXCOORD2
#elif defined(OBJ_CUBE)
            float3 N : TEXCOORD1, float3 viewer : TEXCOORD2, float3 H : TEXCOORD3
#elif defined(OBJ_SPEC)
            float3 N : TEXCOORD1, float3 H : TEXCOORD2
#elif defined(OBJ_NORMAL)
            float3 N : TEXCOORD1
#elif defined(AK_DIRT)
            float2 secondUV : TEXCOORD1, float2 maskUV : TEXCOORD2,
            float2 dirtUV : TEXCOORD3, float2 reliefUV : TEXCOORD4,
            float3 L : TEXCOORD5
#elif defined(AK_SPEC_DETAIL)
            float2 detailUV : TEXCOORD1, float2 reliefUV : TEXCOORD2,
            float3 L : TEXCOORD3, float3 H : TEXCOORD4
#elif defined(AK_DETAIL)
            float2 reliefUV : TEXCOORD1, float2 detailUV : TEXCOORD2,
            float3 L : TEXCOORD3
#else
            float2 reliefUV : TEXCOORD1, float3 L : TEXCOORD2
#ifdef HAS_SPEC
            , float3 H : TEXCOORD3
#ifdef AK_COCKPIT_COMP
            , float3 cabinColor : TEXCOORD4
#elif defined(AK_ENV_COMP)
            , float3 viewer : TEXCOORD4, float3 row0 : TEXCOORD5,
            float3 row1 : TEXCOORD6, float3 row2 : TEXCOORD7
#endif
#endif
#endif
            ) : COLOR0
{
	float4 base = tex2D(baseMap, baseUV);
#ifdef AK_WINDOW_EMISSIVE
	// The paired a_simple_bump_vs11_for_ps11 explicitly packs L into [0,1].
	L = L * 2.0 - 1.0;
#endif
#ifdef AK_SURFACE_FILTER
	// Retain authored edges, average fine-scale chatter within the same
	// material. Never blur a fade, hue or coverage channel together with RGB.
	float3 lower = tex2Dbias(baseMap,float4(baseUV,0.0,1.35)).rgb;
	float contrast = abs(dot(base.rgb-lower,float3(.2126,.7152,.0722)));
	base.rgb = lerp(base.rgb,lower,.58*saturate(1.25-4.5*contrast));
#endif
#ifdef OBJ_NORMAL
	float3 L = localDirection.xyz;
#else
	float4 relief = tex2D(reliefMap, reliefUV);
#endif
#if defined(AK_CUTOUT) || defined(AK_FAR_PUNCHOUT)
	clip(base.a - 0.5);
#endif
#if defined(OBJ_DETAIL) || defined(AK_DETAIL) || defined(AK_SPEC_DETAIL)
#ifdef AK_SURFACE_FILTER
	base.rgb *= tex2Dbias(detailMap,float4(detailUV,0.0,.40)).rgb;
#else
	base.rgb *= tex2D(detailMap, detailUV).rgb;
#endif
#elif defined(AK_DIRT) || defined(AK_FAR_DIRT)
#ifdef AK_W26_INTERIOR
	// Only DTLA matches reliefMap. Use the same coverage for the
	// colour, tangent frame and recesses without reading the mask twice.
	float wallWeight = tex2D(maskMap,maskUV).a;
	base.rgb = lerp(tex2D(secondMap,secondUV).rgb,base.rgb,wallWeight);
#elif defined(AK_SURFACE_FILTER)
	float3 second = tex2D(secondMap, secondUV).rgb;
	float3 secondLow = tex2Dbias(secondMap,float4(secondUV,0.0,1.35)).rgb;
	float delta = abs(dot(second-secondLow,float3(.2126,.7152,.0722)));
	second = lerp(second,secondLow,.58*saturate(1.25-4.5*delta));
	base.rgb = lerp(second,base.rgb,tex2D(maskMap,maskUV).a);
#else
	base.rgb = lerp(tex2D(secondMap, secondUV).rgb, base.rgb, tex2D(maskMap, maskUV).a);
#endif
	base.rgb *= tex2D(dirtMap, dirtUV).rgb;
#endif
#if defined(HULL_SURFACE)
	// Unpainted metal (both masks zero) keeps its original albedo.
	float hueB = tex2D(hueMap,baseUV).a;
	base.rgb *= lerp(1.0, tintA.rgb, base.a) * lerp(1.0, tintB.rgb, hueB);
#elif defined(AK_HAIR_COMP)
	float hue = tex2D(hueMap, baseUV).a;
	base.rgb *= lerp(tintA.rgb, tintB.rgb, hue);
#elif defined(AK_OBJ_H_COLOR2_SPECMAP_PP) || defined(AK_OBJ_H_COLOR2_PP) || defined(AK_HUE) || defined(AK_HUE_SPEC) || defined(AK_HUE_ANISO) || defined(AK_HUE_COMP)
	base.rgb *= lerp(tintA.rgb, tintB.rgb, base.a);
#elif defined(AK_OBJ_H_SIMPLE_PP) || defined(AK_OBJ_H_SPEC_PP) || defined(AK_OBJ_H_SPECMAP_PP) || defined(AK_OBJ_H_ENVMASK_SPECMAP) || defined(AK_OBJ_H_SPECMAP_ANISO)
	base.rgb *= tintA.rgb;
#elif defined(AK_TINT) || defined(AK_TINT_SPEC) || defined(AK_TINT_BLEND) || defined(AK_TINT_ANISO) || defined(AK_TINT_COMP)
	base.rgb *= tintA.rgb;
#endif

	// Use the authored normal and the same signed hemispheric interpolation
	// as the Source pixel_program/include/functions.inc. DOT3 vertex shaders
	// leave the key out of COLOR0 and the light manager supplies its deltas.
#ifdef COMPRESSED_NORMAL
	// DXT5nm stores x in alpha and y in green. Block compression can
	// push a sample outside the unit disk, so clamp before sqrt.
	float2 xy = relief.ag * 2.0 - 1.0;
	float3 N = float3(xy, sqrt(saturate(1.0 - dot(xy,xy))));
#elif !defined(OBJ_NORMAL)
	float3 N = relief.rgb * 2.0 - 1.0;
#endif
#if defined(AK_MIP_ROUGHNESS) && defined(AK_SURFACE_ENERGY) && (defined(AK_SPEC) || defined(AK_SPEC_DETAIL))
#define AK_FILTERED_VARIANCE 1
	// These W2 programs have RGB normals. Read the lost vector length
	// before modifying N. Averaged unit normals carry their unresolved
	// angular variance in 1 - |mean N|^2. Ignore 8-bit rounding and
	// bound the contribution from mixed or partially covered texels.
	float filteredVariance = clamp(0.995 - dot(N,N), 0.0, 0.12);
#endif
#if defined(PAINT_SURFACE) && !defined(OBJ_NORMAL)
	// Recover shallow slopes lost to filtered normal maps. Never change a
	// flat or geometric normal. The alpha reflectance channel stays intact.
	N.xy *= 1.08;
#endif
#if defined(AK_RELIEF_LIGHT)
#if defined(AK_CARVED)
	// Existing displacement in RGBN.a tracks the large relief on the
	// stone and the 2:1 copper fascia. Tile alpha is never used as height.
#if defined(AK_DETAIL)
	float2 stepUV = float2(6.0,6.0)/1024.0;
#elif defined(AK_BASE)
	float2 stepUV = float2(4.0,8.0)/1024.0;
#else
	float2 stepUV = float2(3.0,3.0)/1024.0;
#endif
)AKPS"
	R"AKPS(	float4 broad = tex2Dbias(reliefMap,float4(reliefUV,0.0,1.0));
	float4 leftR = tex2Dbias(reliefMap,float4(reliefUV-float2(stepUV.x,0),0,1.30));
	float4 rightR = tex2Dbias(reliefMap,float4(reliefUV+float2(stepUV.x,0),0,1.30));
	float4 topR = tex2Dbias(reliefMap,float4(reliefUV-float2(0,stepUV.y),0,1.30));
	float4 bottomR = tex2Dbias(reliefMap,float4(reliefUV+float2(0,stepUV.y),0,1.30));
	float2 meanSlope = broad.rg*2.0-1.0;
	float2 deltaSlope = N.xy-meanSlope;
	float variation = saturate(6.0*dot(deltaSlope,deltaSlope));
	float2 smoothSlope = lerp(N.xy,meanSlope,0.48*variation);
	float2 lipA = float2(leftR.r,topR.g)*2.0-1.0;
	float2 lipB = 1.0-float2(rightR.r,bottomR.g)*2.0;
	// Suppress isolated texture borders, independent of wrap/clamp. The
	// wider stencil never displaces a UV or samples the color map.
	float2 bounds = 0.5-abs(frac(reliefUV)-0.5);
	float2 supported = saturate(bounds/stepUV-1.0);
	float2 inward = saturate(min(lipA,lipB)-0.016)*supported;
	float2 reliefDelta = 0;
#if !defined(AK_SPEC)
	float2 hA = float2(leftR.a,topR.a)-broad.a;
	float2 hB = float2(rightR.a,bottomR.a)-broad.a;
	float2 gradient = hA-hB;
	// A broad bevel must slope in the authored direction at both scales.
	// Limit the recovered tilt and retire it on steep or incoherent detail.
	float2 agree = saturate(80.0*gradient*meanSlope);
	reliefDelta = clamp(0.55*gradient,-0.19,0.19)*agree*supported;
	float2 wallsA = saturate((hA-0.025)*3.3)*saturate(5.0*max(lipA,meanSlope))*supported;
	float2 wallsB = saturate((hB-0.025)*3.3)*saturate(5.0*max(lipB,-meanSlope))*supported;
#else
	// Tiles use paired RGB-facing lips. A flat face or a lone step
	// cannot create a seam shadow.
	float2 wallsA = saturate(inward*2.25);
	float2 wallsB = wallsA;
#endif
	float reliefWeight = saturate(1.0-variation-1.65*dot(smoothSlope,smoothSlope));
	float agreement = saturate(35.0*dot(N.xy,meanSlope));
	N.xy = smoothSlope + (0.36*meanSlope*agreement + reliefDelta)*reliefWeight;
#else
	// Sample the existing material footprint, not screen depth. At 1024
	// this spans three texels either side of a joint. A wider mip suppresses
	// one-texel chatter. The fixed UV radius fades naturally with distance.
	float2 radius = float2(0.0029296875,0.0);
#if defined(AK_SURFACE_RESPONSE) && (defined(AK_DETAIL) || defined(AK_DIRT))
	// The existing five relief taps also carry smoothed height in alpha
	// on the observed masonry. Require matching normal slopes before using
	// height. Flat or absent height and uncorrelated masks get no support.
	float4 westH  = tex2Dbias(reliefMap,float4(reliefUV-radius.xy,0.0,0.85));
	float4 eastH  = tex2Dbias(reliefMap,float4(reliefUV+radius.xy,0.0,0.85));
	float4 northH = tex2Dbias(reliefMap,float4(reliefUV-radius.yx,0.0,0.85));
	float4 southH = tex2Dbias(reliefMap,float4(reliefUV+radius.yx,0.0,0.85));
	float2 west = westH.rg, east = eastH.rg, north = northH.rg, south = southH.rg;
#else
	float2 west  = tex2Dbias(reliefMap,float4(reliefUV-radius.xy,0.0,0.85)).rg;
	float2 east  = tex2Dbias(reliefMap,float4(reliefUV+radius.xy,0.0,0.85)).rg;
)AKPS"
	R"AKPS(	float2 north = tex2Dbias(reliefMap,float4(reliefUV-radius.yx,0.0,0.85)).rg;
	float2 south = tex2Dbias(reliefMap,float4(reliefUV+radius.yx,0.0,0.85)).rg;
#endif
	// Inward facing normal pairs identify recesses. A uniform tilt,
	// isolated texture border or single bevel cannot close a horizon.
	float2 inward = saturate(min(float2(west.x,north.y),1.0-float2(east.x,south.y))*2.0-1.016);
	float cavity = saturate(2.8 * (inward.x+inward.y));
	// Blend out the unresolved part of a slope and retain the direction
	// of a coherent bevel. No boost to an isolated one-sample spike.
	float4 wideRelief = tex2Dbias(reliefMap,float4(reliefUV,0.0,1.0));
	float2 wideSlope = wideRelief.rg * 2.0 - 1.0;
	float2 residual = N.xy - wideSlope;
	float variation = saturate(6.0 * dot(residual,residual));
	float alignmentWeight = saturate(35.0 * dot(N.xy,wideSlope));
	float2 reliefSlope = lerp(N.xy,wideSlope,0.54 * variation);
	float bevel = alignmentWeight * saturate(1.0 - variation - 1.65 * dot(reliefSlope,reliefSlope));
#ifdef AK_SURFACE_FILTER
	// Let long coherent bevels carry highlights without amplifying
	// quantization on otherwise flat stucco.
	N.xy = reliefSlope * (1.0 + 0.30 * bevel);
#else
	N.xy = reliefSlope * (1.0 + 0.68 * bevel);
#endif
#endif
#elif defined(RADIANCE_SURFACE) && !defined(OBJ_NORMAL)
	// Retain shallow authored slopes at close range. Blend back to the
	// original slopes on steep bevels and at high spatial frequency.
	// ps_2_b does not guarantee explicit derivatives. Estimate the lost
	// detail from a one-mip wider sample on the same authored normal map.
	float4 wideNormal = tex2Dbias(reliefMap, float4(reliefUV,0.0,1.0));
#ifdef COMPRESSED_NORMAL
	float2 slopeDelta = N.xy - (wideNormal.ag * 2.0 - 1.0);
#else
	float2 slopeDelta = N.xy - (wideNormal.rg * 2.0 - 1.0);
#endif
	float variance = min(1.0, 2.0 * dot(slopeDelta,slopeDelta));
	float coherent = saturate(1.0 - 5.0 * variance - 1.8 * dot(N.xy,N.xy));
	N.xy *= 1.0 + 0.32 * coherent;
#endif
#ifdef AK_W26_INTERIOR
	// The second coat carries no authored relief. Blend toward the
	// geometric normal where that coat covers the underlying plaster.
	N = lerp(float3(0.0,0.0,1.0),N,wallWeight);
#endif
	N *= rsqrt(max(dot(N,N), 0.0001));
#ifdef AK_BRDF
	L *= rsqrt(max(dot(L,L), 0.0001));
#endif
	float facing = clamp(dot(N,L), -1.0, 1.0);
#ifdef AK_LIGHTING
	// Legacy ramps are display-referred. Interpolate squared radiances,
	// preserving the authored front and back colors. Use a broad diffuse
	// sky lobe estimated from the two shadow-facing directional samples.
	// No constant ambient pedestal, no added light in unlit interiors.
	float3 front = max(0.0, keyDiffuse.rgb);
	float3 tangent = max(0.0, keyDiffuse.rgb + tangentMinusDiffuse.rgb);
	float3 back = max(0.0, tangent - tangentMinusBack.rgb);
#ifdef AK_RECEIVER
	// The paired tangent frame carries the geometric sun angle in L.z.
	// The non-bump dirt variant instead has an object-space normal.
#ifdef OBJ_NORMAL
	float plane = facing;
#else
	float plane = L.z;
#endif
#if AK_SIGNED_SKY && (defined(AK_BASE) || defined(AK_DETAIL)) && !defined(AK_CARVED)
	// The horizon used to depend only on the triangle. A recessed side
	// facing away from the key then lost the mapped normal entirely.
	// Use the signed tilt for sky visibility as well as sun incidence.
	// Attenuate noisy slopes with the existing wider-mip comparison.
	float mapped = lerp(plane,facing,0.84-0.48*variation);
	float sun = saturate(mapped)*saturate(1.0+5.0*plane);
	float3 field = lerp(tangent*tangent,back*back,saturate(-mapped));
#else
	float sun = saturate(lerp(plane,facing,.72))*saturate(1.0+5.0*plane);
	float3 field = lerp(tangent*tangent,back*back,saturate(-plane));
#endif
	float3 sky = sqrt(field);
	float3 hemi = lerp(field,front*front,sun);
	float3 bounce = 0;
#else
	float3 sky = 0.65 * tangent + 0.35 * back;
#ifdef AK_W26_INTERIOR
	// COLOR0 already contains baked cell radiosity plus local lights.
	// Leave the directional ramp intact without a second outdoor bounce.
	float3 bounce = 0;
#else
	float3 bounce = sky * (0.48 + 0.22 * (1.0 - abs(facing)));
#endif
	float3 hemi = lerp(tangent*tangent, front*front, saturate(facing))
		+ (back*back - tangent*tangent) * saturate(-facing);
#endif
	float3 key = sqrt(max(0.0, hemi + bounce*bounce));
#if defined(AK_LEAF_TRANSMISSION) && !defined(AK_LEAF_CONTINUITY) && defined(AK_SCENE_RADIANCE) && defined(AK_BRDF) && (defined(AK_BLEND) || defined(AK_CUTOUT))
	// Only the approved MAIN/NRML pass receives this private c7.w marker.
	// The same two samples and authored coverage are used for every pass.
	if (materialSpec.a == -37.0)
	{
		// Thin sheets transmit a portion of direct light from behind.
		// Subtract the tangent floor so a uniform ambient field is unchanged.
		float3 directEnergy = max(0.0, front*front - tangent*tangent);
		float side = saturate(1.0 - abs(facing));
#ifdef AK_SURFACE_RESPONSE
		// Transmission is broader than the relief on the lit side. A thin sheet
		// follows the card normal for part of its path. Let darker pigments
		// absorb a larger share of through-light. No use of alpha as thickness.
		float sheet = lerp(facing, L.z, 0.55);
		float rear = saturate(-sheet);
		float through = 0.56 * rear + 0.10 * side * side;
		float3 pigment = 0.20 + 0.80 * saturate(2.5 * base.rgb);
#else
		float through = 0.34 * saturate(-facing) + 0.075 * side * side;
		float3 pigment = 0.50 + 0.50 * saturate(2.0 * base.rgb);
#endif
		key = sqrt(max(0.0, hemi + bounce*bounce + directEnergy * pigment * through));
	}
#endif
#ifdef AK_RELIEF_LIGHT
#ifdef AK_CARVED
	// A source aimed across a rim loses direct radiance only on the
	// opposite side. A fully lit cap retains its incident key energy.
	float2 opposed = min(wallsA,wallsB);
	float trench = saturate(dot(opposed,float2(.70,.70)) + dot(inward,float2(1.3,1.3)));
	float obscured = dot(wallsA,saturate(-L.xy)) + dot(wallsB,saturate(L.xy));
	float blocker = saturate(obscured-0.32*saturate(L.z));
	float keyAccess = 1.0 - max(0.64*blocker,0.24*trench);
	float skyAccess = 1.0 - max(0.46*trench,0.18*saturate(dot(wallsA+wallsB,float2(.5,.5))));
#ifdef AK_DETAIL
	// The approved 1024-square overarch contains a single long inset.
	// Interrogate the four authored lips in the existing alpha map.
	// Only their excess above this fragment can obscure its sky or sun.
)AKPS"
	R"AKPS(	float2 cell = frac(reliefUV)*1024.0;
	float4 gap = float4(cell.x-69.0,955.0-cell.x,cell.y-137.0,371.0-cell.y);
	float margin = min(min(gap.x,gap.y),min(gap.z,gap.w));
	float inset = saturate(margin*0.18)*saturate(1.0-4.0*broad.a);
#ifdef AK_LEDGE_GUARD
	// The ledges borrow only the low center of the recess atlas. The
	// unwrapped second UV distinguishes their disconnected charts.
	// Suppress only the long-range lip test. Keep all local relief.
	float houseLow = min(.060-abs(detailUV.y-.374),detailUV.x-.12);
	float houseHigh = min(.066-abs(detailUV.y-.775),detailUV.x-.45);
	float capitol = min(.021-abs(detailUV.y-.586),detailUV.x+2.67);
	float ledge = min(.915-abs(baseUV.x),max(capitol,max(houseLow,houseHigh)));
	inset *= 1.0-saturate(250.0*ledge);
#endif
	float4 lip;
	lip.x = tex2D(reliefMap,float2(63.5/1024.0,reliefUV.y)).a;
	lip.y = tex2D(reliefMap,float2(960.5/1024.0,reliefUV.y)).a;
	lip.z = tex2D(reliefMap,float2(reliefUV.x,131.5/1024.0)).a;
	lip.w = tex2D(reliefMap,float2(reliefUV.x,374.5/1024.0)).a;
	// Broad penumbra for a shallow reveal. Limit the effect on the
	// most distant interior and fade it smoothly before the UV border.
	float4 rise = saturate(1.35*(lip-broad.a-0.14));
	float4 rangeUV = max(gap,0.0)*(1.0/34.0);
	float4 azimuth = saturate(float4(-L.x,L.x,-L.y,L.y));
	float4 silhouette = saturate(3.0*(azimuth*rise-rangeUV*saturate(L.z)));
	float4 aperture = rise/(1.0+rangeUV*rangeUV);
	float shade = dot(silhouette*aperture,float4(.55,.55,.55,.55));
	keyAccess = min(keyAccess,1.0-inset*min(.60,shade));
	skyAccess = min(skyAccess,1.0-inset*min(.36,dot(aperture,float4(.26,.26,.26,.26))));
#endif
#else
	// A recess loses broad irradiance even away from the sun. Only the
	// portion of the tangent light aimed across the groove sees its lip.
	// Apply visibility to squared light, not albedo or bloom coverage.
	float horizon = saturate(4.0 * (dot(abs(L.xy),inward) - max(0.0,L.z)));
	float keyAccess = 1.0 - cavity * (0.22 + 0.44 * horizon);
	float skyAccess = 1.0 - 0.55 * cavity;
#if defined(AK_SURFACE_RESPONSE) && (defined(AK_DETAIL) || defined(AK_DIRT))
	// A single raised edge can screen a grazing key even if it has no
	// opposing lip. The earlier paired-slope term only recognized grooves.
	// Directions below are ordered west, east, north, south in tangent UV.
	float4 neighbors = float4(westH.a,eastH.a,northH.a,southH.a);
	float4 slopes = float4(west.x,1.0-east.x,north.y,1.0-south.y)*2.0-1.0;
	float4 ridges = saturate((neighbors-wideRelief.a-0.025)*4.0) * saturate(slopes*5.0);
	float4 aim = saturate(float4(-L.x,L.x,-L.y,L.y));
	float blocker = saturate(dot(ridges,aim)-0.48*saturate(L.z));
	float enclosure = saturate(dot(ridges,float4(.5,.5,.5,.5)));
	// Intersect visibility instead of multiplying the two cavity estimates.
	keyAccess = min(keyAccess,1.0-0.58*blocker);
	skyAccess = min(skyAccess,1.0-0.40*enclosure);
#endif
#endif
#ifdef AK_W26_INTERIOR
	keyAccess = lerp(1.0,keyAccess,wallWeight);
	skyAccess = lerp(1.0,skyAccess,wallWeight);
#endif
	// Separate the excess over the tangent floor. A recess screens the
	// broad sky and bounced light even when the key is below the horizon.
#ifdef AK_RECEIVER
	float3 beam = max(0.0,front*front-field) * sun;
#else
	float3 beam = max(0.0,front*front - tangent*tangent) * saturate(facing);
#endif
	key = sqrt(beam*keyAccess + (max(0.0,hemi-beam) + bounce*bounce)*skyAccess);
#ifndef AK_W26_INTERIOR
	indirect *= sqrt(skyAccess);
#endif
#endif
#if defined(AK_LEAF_CONTINUITY) && defined(AK_SCENE_RADIANCE) && defined(AK_BRDF) && !defined(AK_RECEIVER) && !defined(AK_SURFACE_FILTER) && (defined(AK_BLEND) || defined(AK_CUTOUT) || defined(AK_BASE) || defined(AK_FAR_ALPHA) || defined(AK_FAR_PUNCHOUT))
	// Only a verified template/slot pair uploads this marker. The object
	// variant supplies an object-space light, so its z is not a sheet angle.
	if (materialSpec.a == -37.0)
	{
#ifdef OBJ_NORMAL
		float sheet = facing;
#else
		float sheet = lerp(facing,L.z,0.55);
#endif
		// Broaden the cosine near grazing for leaves with unresolved
		// orientations. Split one incident budget across front and back.
		float broad = sqrt(0.10 + 0.90*sheet*sheet);
		float forward = 0.5*(broad+sheet);
		float reverse = 0.5*(broad-sheet);
		float3 pigment = 0.42 + 0.58*saturate(2.5*base.rgb);
		float3 coefficient = forward + 0.66*reverse*pigment;
#if AK_SHEET_LOBE
		// The broad projected cosine integrates to 0.596, versus 0.5
		// for a plane. Retain the grazing fill, redistribute the excess
		// at both peaks. Blend a fraction toward the spherical mean.
		// The base supplies pigment once. Avoid a second saturated tint
		// on the transmitted fraction of strongly colored foliage.
		float reflectance = dot(pigment,float3(.2126,.7152,.0722));
		float3 through = 0.66*lerp(pigment,reflectance.xxx,0.65);
		float3 projected = forward + reverse*through;
		coefficient = 0.72*projected + (0.28*0.25)*(1.0+through);
#endif
		float3 direct = max(0.0,front*front-tangent*tangent);
		// The existing key already includes the direct front cosine.
		// Preserve sky, back and local lights. Opaque reeds also retain
		// relief visibility, applied to both sides of the blade.
#ifdef AK_RELIEF_LIGHT
		direct *= keyAccess;
#endif
		key = sqrt(max(0.0,key*key + direct*(coefficient-saturate(facing))));
	}
#if defined(AK_CANOPY) && (defined(AK_BLEND) || defined(AK_FAR_ALPHA))
	// Only exact, non-specular tree pairs may supply these c7 flags.
	// Integrate unresolved normals toward a broad distribution instead of
	// pointing every sub-leaf in a whole sprite along its single normal.
	if (materialSpec.a == -38.0)
	{
		float wood = materialSpec.r;
		float packedTree = materialSpec.g;
		float sprite = materialSpec.b;
#ifdef OBJ_NORMAL
		float sheet = facing;
#else
		float sheet = lerp(facing,L.z,0.55);
#endif
		float broad = sqrt(0.24 + 0.76*sheet*sheet);
		float3 trans = 0.58 * (0.50 + 0.50*saturate(2.5*base.rgb));
		float3 cosine = 0.5 * ((broad + sheet) + (broad - sheet) * trans);
		// The spherical mean of each signed cosine lobe is 1/4.
		float spread = 0.26 + 0.24*(1.0-base.a) + 0.24*(packedTree+sprite);
		float3 incident = lerp(cosine,0.25*(1.0+trans),spread);
		// A woody ribbon represents an opaque round twig. Backfaces get
		// the same distribution as front faces, without leaf transmission.
		incident = lerp(incident,0.20+0.48*abs(sheet),wood);
		float3 direct = max(0.0,front*front-tangent*tangent);
		key = sqrt(max(0.0,hemi + bounce*bounce + direct*(incident-saturate(facing))));

		// Retain baked veins and seasonal hue. Compress only the bright
		// yellow-green excess, not the orange leaves or the whole scene.
		float y = dot(base.rgb,float3(0.2126,0.7152,0.0722));
		float yellow = saturate(4.0*(min(base.r,base.g)-base.b-0.08)) *
			saturate(8.0*(base.g-base.r+0.04)) * saturate(4.0*(y-0.25));
		float dark = saturate(1.0-2.0*y);
		float gain = 1.0 + (0.36 + 0.18*wood + 0.16*sprite)*dark*dark
			- 0.16*yellow - 0.24*packedTree*saturate(4.0*(y-0.42));
		base.rgb = lerp(base.rgb,y.xxx,0.22*yellow)*gain;
	}
#endif
#endif
#else
	float3 key = keyDiffuse.rgb + (1.0 - max(0.0, facing)) * tangentMinusDiffuse.rgb
		+ min(0.0, facing) * tangentMinusBack.rgb;
#endif
#ifdef AK_EMIT_COMP
	float emission = tex2D(emissionMap, baseUV).a;
	key += emission;
#endif
#ifdef AK_BRDF
#if defined(RADIANCE_SURFACE)
	// COLOR0 already includes the cockpit/nearby point lights. Accumulate
	// in the same squared-light approximation as the hemisphere above.
	// A single source keeps its intensity, two bright lights no longer
	// flatten the surface as soon as their display values sum to one.
	float3 irradiance = indirect*indirect + key*key;
#ifdef AK_COCKPIT_COMP
	// The cockpit mesh modulates diffuse with vertex colour but never
	// its instrument illumination. Only the cockpit uses emissive bloom.
	irradiance *= cabinColor*cabinColor;
#endif
#if defined(AK_COCKPIT_COMP) || defined(AK_HULL_EMIT)
	float emission = tex2D(emissionMap,baseUV).a;
	irradiance += emission*emission;
#endif
	float3 rgb = base.rgb * sqrt(irradiance);
#else
	// Keep light above unity until the LDR shoulder, or a bright material
	// loses relief before specular is even added.
	// Match terrain, plaster and nearby fixtures. Tints and energy
    // losses remain in their original material branches.
#if defined(AK_SCENE_RADIANCE) && !defined(AK_EMIT_COMP)
#ifdef AK_WINDOW_EMISSIVE
	// MAIN.a is emission. Keep the authored emissive floor and fade in c2.a.
	float3 rgb = base.rgb * sqrt(indirect*indirect + key*key + base.a*base.a);
#else
    float3 rgb = base.rgb * sqrt(indirect*indirect + key*key);
#endif
#else
    float3 rgb = base.rgb * max(0.0, indirect + key);
#endif
#endif
#else
	float3 rgb = base.rgb * saturate(indirect + key);
#endif
#if defined(AK_ENV_COMP) && !defined(AK_BRDF)
	// Source ENVM binds a cubemap. Sample reflection in world space.
	float3 normalWorld = N.x * row0 + N.y * row1 + N.z * row2;
	float3 reflected = reflect(-normalize(viewer), normalWorld);
	rgb = lerp(rgb, texCUBE(environmentMap, reflected).rgb, base.a);
#endif
	float alpha = keySpecular.a;
#if defined(AK_CUTOUT) || defined(AK_BLEND) || defined(AK_TINT_BLEND) || defined(AK_FAR_ALPHA) || defined(AK_FAR_PUNCHOUT)
	alpha *= base.a;
#elif defined(HAS_SPEC)
#ifdef OBJ_UNMASKED
	float mask = 1.0;
#elif defined(AK_OBJ_A_DETAIL_SPECMAP)
	float mask = tex2D(specMap, specUV).a;
#elif defined(HULL_SURFACE) || defined(OBJ_SPEC) || defined(AK_HUE_COMP) || defined(AK_HAIR_COMP) || defined(AK_ENV_COMP)
	float mask = tex2D(specMap, baseUV).a;
#elif defined(AK_HUE_SPEC) || defined(AK_HUE_ANISO)
	float mask = relief.a;
#elif defined(AK_SPEC_FULL)
	float mask = 1.0;
#else
	float mask = base.a;
#endif
	// Keep both material and vertex specular. Suppress direct highlights on
	// the unlit side without suppressing contributions from other lights.
	H *= rsqrt(max(dot(H,H), 0.0001));
#ifdef AK_BRDF
	float roughness = surfaceRoughness(mask);
#ifdef AK_FILTERED_VARIANCE
	// Use the larger estimate of GGX alpha squared. The wider mip
	// measures some of the same energy, so never add both estimates.
#ifdef AK_RELIEF_LIGHT
	filteredVariance = max(filteredVariance, 0.085 * variation);
#endif
	float widthSquared = roughness * roughness;
	roughness = min(0.90, sqrt(sqrt(widthSquared * widthSquared + filteredVariance)));
#elif defined(AK_RELIEF_LIGHT)
	// Gloss on the metal-detail family uses the existing MAIN alpha.
	// A widening footprint broadens the lobe over unresolved seams.
	roughness = min(0.90,sqrt(sqrt(roughness*roughness*roughness*roughness + 0.085 * variation)));
#endif
#if defined(AK_HULL_COMP) || defined(AK_HULL_EMIT) || defined(AK_COCKPIT_COMP)
	// Broaden the GGX footprint on unresolved seams rather than adding
	// contrast to a subpixel highlight. A flat surface keeps its power.
	roughness = min(0.90,sqrt(sqrt(roughness*roughness*roughness*roughness + 0.16 * variance)));
#endif
#ifdef PAINT_SURFACE
	// The two-hue maps already contain painted highlight and shade. Share
	// direct light between diffuse and the reflective finish. Avoid adding
	// the full environment colour to a deeply saturated paint layer.
	float3 paint = base.rgb / max(0.05, max(base.r,max(base.g,base.b)));
	float finish = sqrt(mask) * saturate(2.0 * max(materialSpec.r,max(materialSpec.g,materialSpec.b)));
	float3 paintKey = tangent + saturate(facing)*(front-tangent) + saturate(-facing)*(back-tangent);
	float3 paintLight = lerp(key, paintKey, finish) * (1.0 - 0.36 * finish * saturate(facing));
	#ifdef AK_SCENE_RADIANCE
    rgb = base.rgb * sqrt(indirect*indirect + paintLight*paintLight);
#ifdef AK_SURFACE_ENERGY
	key = paintLight;
#endif
#else
    rgb = base.rgb * max(0.0, indirect + paintLight);
#endif
#elif defined(DETAIL_SURFACE)
	// A rough specular detail material sees the broad key even near the
	// terminator. Blend squared light at grazing angles. Preserve the
	// front and back poles and leave zero-mask samples unchanged.
	float spread = 0.30 * roughness * sqrt(mask) * (1.0 - abs(facing));
	#ifdef AK_RELIEF_LIGHT
	float3 wrapped = sqrt(max(0.0, lerp(key*key,front*front*keyAccess,spread)));
#else
	float3 wrapped = sqrt(max(0.0, lerp(key*key,front*front,spread)));
#endif
	#ifdef AK_SCENE_RADIANCE
    rgb = base.rgb * sqrt(indirect*indirect + wrapped*wrapped);
#ifdef AK_SURFACE_ENERGY
	key = wrapped;
#endif
#else
    rgb = base.rgb * max(0.0, indirect + wrapped);
#endif
#endif
	float3 diffuseLoss;
	float3 spec = surfaceSpecular(N,L,H,mask,roughness,vertexSpecular,diffuseLoss);
#if defined(AK_LIGHTING) && !defined(OBJ_CUBE) && !defined(AK_ENV_COMP)
	// Where ENVM is absent, approximate broad reflected sky from c1/c3/c4.
	// Use the existing surface mask. MAIN.a is often hue, not reflectance.
	float3 view = 2.0 * saturate(dot(L,H)) * H - L;
	float nv = saturate(dot(N,view));
	float rim = 1.0 - nv;
	float3 f0 = saturate(materialSpec.rgb) * 0.16;
	float3 fSky = lerp(f0, max(f0, 1.0 - roughness), rim*rim*rim*rim*rim);
	float alignment = saturate(dot(reflect(-view,N),L));
	float3 reflectedSky = lerp(sky, front, 0.40 * alignment * alignment);
#ifdef AK_RELIEF_LIGHT
	reflectedSky *= sqrt(skyAccess);
#endif
#ifdef PAINT_SURFACE
	// Tint the broad return only. The dielectric highlight remains the
	// colour of the key. Suppress the broad return on dark unpainted trim.
	reflectedSky *= lerp(float3(0.12,0.12,0.12),paint,0.88) * (0.4 + 0.6 * finish);
#endif
	// One transfer for the indirect reflection. Preserve disabled masks and
	// keep the reflected energy out of emissive/bloom alpha.
	float3 reflection = sqrt(max(0.0, fSky)) * reflectedSky
		* (mask * (1.0 - 0.60 * roughness) * saturate(nv * 16.0));
	reflection *= saturate(50.0 * max(f0.r,max(f0.g,f0.b)));
	rgb = sqrt(rgb*rgb + reflection*reflection);
#endif
	// Only direct diffuse shares energy with this lobe. Keep the vertex
	// lights, hemisphere fill and emissive terms independent.
	#ifdef AK_SURFACE_ENERGY
)AKPS"
	R"AKPS(	// GGX returns an energy fraction. Only remove the reflected part of
	// the direct beam. Never subtract from ambient, reflection or COLOR0.
	float3 incident = max(0.0,front*front - tangent*tangent);
	float3 vertexReturn = mask * vertexSpecular;
	float3 beamReturn = max(0.0,spec - vertexReturn) * keySpecular.rgb;
#ifdef AK_RECEIVER
	beamReturn *= saturate(1.0+5.0*plane);
#endif
#ifdef AK_RELIEF_LIGHT
	incident *= keyAccess;
	beamReturn *= keyAccess;
#endif
	float3 spent = base.rgb * base.rgb * min(key*key,incident*diffuseLoss);
	// COLOR1 is display-referred. The directional lobe already has one
	// factor of keySpecular, so multiply only its light by itself above.
	float3 specEnergy = vertexReturn*vertexReturn + beamReturn;
	float bloomScale = tangentMinusDiffuse.a > 0.0 ? 0.25 : 1.0;
	rgb = sqrt(max(0.0,rgb*rgb - spent) + bloomScale * specEnergy);
#else
	rgb = max(0.0, rgb - base.rgb * keyDiffuse.rgb * diffuseLoss);
#endif
#if defined(AK_ENV_COMP) || defined(OBJ_CUBE)
#ifdef OBJ_CUBE
	// The legacy visor passes both viewer and N in object space.
	float3 nWorld = N;
#else
	// ENVM has its own reflection coverage in MAIN.a. Orthonormality of
	// interpolated basis rows is not guaranteed. Normalize in world space.
	float3 nWorld = N.x * row0 + N.y * row1 + N.z * row2;
	nWorld *= rsqrt(max(dot(nWorld,nWorld), 0.0001));
#endif
	viewer *= rsqrt(max(dot(viewer,viewer), 0.0001));
	float3 reflected = reflect(-viewer,nWorld);
	float angle = 1.0 - saturate(dot(viewer,nWorld));
	float falloff = lerp(1.0 - 0.65 * roughness, 1.0, angle*angle*angle*angle*angle);
	// Positive bias softens reflection detail only when the cube has mips.
	float3 environment = texCUBEbias(environmentMap, float4(reflected, 3.0 * roughness * roughness)).rgb;
	rgb = lerp(rgb, environment, base.a * falloff);
#endif
#else
#ifdef ANISO_LOBE
	// Preserve the authored off-axis cloth and hair highlight.
	float peak = 1.0 - abs(1.0 - 1.25 * saturate(dot(H,N)));
	float shine = max(0.0, pow(peak, localDirection.w * 0.15) - 0.15) * saturate(facing);
#else
	float lobe = pow(saturate(dot(H,N)), max(1.0, localDirection.w));
	float shine = lobe * saturate(facing * 5.0);
#endif
	float3 spec = mask * (vertexSpecular + keySpecular.rgb * materialSpec.rgb * shine);
#endif
	#ifndef AK_SURFACE_ENERGY
	rgb += spec * (tangentMinusDiffuse.a > 0.0 ? 0.50 : 1.0);
#endif
#ifdef AK_HAIR_COMP
	alpha = saturate(base.a + hue) * keySpecular.a;
#else
#ifdef AK_FAR_COLOR2_ANISO
	// Stock bloom alpha comes from the authored off-axis lobe before
	// RGB scaling, independently of the new material's reflected light.
	float stockPeak = 1.0 - abs(1.0 - 1.25 * saturate(dot(H,N)));
	float stockLobe = max(0.0, pow(stockPeak, localDirection.w * 0.15) - 0.15);
	stockLobe *= saturate(dot(localDirection.xyz,N));
	float3 glowSource = (stockLobe * keySpecular.rgb * materialSpec.rgb + vertexSpecular) * mask;
	float glow = dot(glowSource, float3(0.30,0.59,0.11)) * (tangentMinusDiffuse.a > 0.0 ? 0.65 : 1.0);
#else
	float glow = dot(spec, float3(0.30,0.59,0.11)) * (tangentMinusDiffuse.a > 0.0 ? 0.65 : 1.0);
#endif
#if defined(AK_EMIT_COMP) || defined(AK_COCKPIT_COMP)
	glow += emission * tintA.r;
#endif
	alpha = keyDiffuse.a > 0.0 ? keySpecular.a : glow;
#endif
#endif
#ifdef AK_BRDF
	// Preserve hue and midtones while fitting legacy additive highlights
	// in the LDR main target. Apply before quantization, leave alpha alone.
	float peakRgb = max(rgb.r,max(rgb.g,rgb.b));
	float over = max(0.0, peakRgb - 0.76);
	rgb *= (peakRgb - over + over / (1.0 + over / 0.24)) / max(0.00001, peakRgb);
#endif
	return float4(rgb, alpha);
}
)AKPS";

	// Dedicated alternate on this one PS1.1 program. Its original remains
	// authoritative for every ordinary bind. No header, layout or global override.
	bool treeCoverageWanted44()
	{
		return ConfigFile::getKeyInt("NextGen/Materials","farTreeCoverage",0)==1;
	}

	void buildTreeCoverage44(DWORD const *program, IDirect3DPixelShader9 *original, IDirect3DPixelShader9 *&companion)
	{
		if (!treeCoverageWanted44() || !deviceSupportsPixelShaderVersion(2,0) || !program || !original || companion ||
			program[0]!=0xffff0101u || D3DXGetShaderSize(program)!=48u ||
			Direct3d9_ShaderCache::fnv1a64(program,48u)!=0x49bab1c3f62ee2f3ULL)
			return;
		static char const source[]=R"AKTREE(// Exact mkpod card only. Preserve COLOR0 lighting, MAIN mask and global fade.
sampler2D mainMap : register(s0);
float4 alphaFade : register(c2);
float4 main(float4 color : COLOR0, float2 uv : TEXCOORD0) : COLOR0
{
    float4 texel = tex2D(mainMap,uv);
    float radius = 1.15 * abs(uv.x - 0.48) + 0.63 * max(0.78 - uv.y,0.0);
    float phase = 0.10 * saturate(radius / 0.14) + 0.90 * saturate((radius - 0.17) / 0.32);
    float coverage = saturate((color.a - 0.73 * phase) / 0.27);
    return float4(texel.rgb * color.rgb, texel.a * coverage * alphaFade.a);
}
)AKTREE";
		Direct3d9_ShaderCache::Macro const defs[]={{NULL,NULL}};
		char error[512]={};
		companion=Direct3d9_PixelShaderProgramData::compileNextGenPS(source,"main","ps_2_0",defs,0,error,sizeof(error));
		if (ConfigFile::getKeyBool("NextGen/Materials","materialTrace",false))
		{
			FILE *out=fopen("material.log","a");
			if (out)
			{
				fprintf(out,"mkpod-coverage %s %.300s\n",companion ? "created" : "fallback",error);
				fclose(out);
			}
		}
	}

	void selectSurface(char const * path, DWORD const * program, IDirect3DPixelShader9 *& original, IDirect3DPixelShader9 *& companion, IDirect3DPixelShader9 *& relief, IDirect3DPixelShader9 *& ledge)
	{
		if (!path || !original || !ConfigFile::getKeyBool("NextGen/Materials", "remasterBump", false))
			return;
		// Preserve the ordinary shader. Only the exact camp-light template
		// may use this companion, even when other draws share its program.
		if (!_stricmp(path,"pixel_program/a_emismap_ps20.psh"))
		{
			if (!ConfigFile::getKeyBool("NextGen/Materials","lampEmissionShoulder",false))
				return;
			static SurfaceProgram const bulb = { "pixel_program/a_emismap_ps20.psh", 648, 0xbb46cf43e610d8fbULL, "AK_LAMP_BULB", false };
			bool const trace=ConfigFile::getKeyBool("NextGen/Materials","materialTrace",false);
			if (!program || D3DXGetShaderSize(program)!=bulb.length ||
				Direct3d9_ShaderCache::fnv1a64(program,bulb.length)!=bulb.fingerprint)
			{
				if (trace) logSurface("bulb-fallback",bulb,"unverified executable");
				return;
			}
			static char const source[]=R"AKBULB(// Verified single MAIN, COLOR0 diffuse, object-space normal and c2.a fade.
// Preserve the source hemisphere and the unmodified unlit fraction when dark.
float4 lightDirection : register(c0);
float4 front : register(c1);
float4 alphaFade : register(c2);
float4 tangentMinusFront : register(c3);
float4 tangentMinusBack : register(c4);
sampler2D diffuseMap : register(s0);
float4 main(float3 diffuse : COLOR0, float2 uv : TEXCOORD0, float3 normal : TEXCOORD1) : COLOR
{
    float4 texel = tex2D(diffuseMap,uv);
    float facing = dot(lightDirection.xyz,normalize(normal));
    float3 lit = saturate(diffuse + front.rgb + tangentMinusFront.rgb * (1.0-max(0.0,facing))
                          + tangentMinusBack.rgb * min(0.0,facing));
    // Compress the brightest self-lit part before the display transfer.
    // All channels share one gain. Never change the unmasked casing.
    float peak = max(texel.r,max(texel.g,texel.b));
    float excess = max(0.0,peak-0.70);
    float shoulder = excess * excess / (0.22 + excess);
    float emission = 1.0 - shoulder / max(0.70,peak);
    return float4(texel.rgb * lerp(lit,emission.xxx,texel.a),alphaFade.a);
}
)AKBULB";
			Direct3d9_ShaderCache::Macro const defs[] = { { NULL, NULL } };
			char error[512]={};
			companion=Direct3d9_PixelShaderProgramData::compileNextGenPS(source,"main","ps_2_0",defs,0,error,sizeof(error));
			if (trace) logSurface(companion ? "bulb-created" : "bulb-fallback",bulb,error);
			return;
		}
		SurfaceProgram const * mismatch = NULL;
		for (size_t i = 0; i < sizeof(surfaces) / sizeof(surfaces[0]); ++i)
		{
			SurfaceProgram const & entry = surfaces[i];
			if (_stricmp(entry.path, path) != 0)
				continue;
			bool const trace = ConfigFile::getKeyBool("NextGen/Materials", "materialTrace", false);
			bool const brdf = ConfigFile::getKeyBool("NextGen/Materials", "remasterBrdf", false)
				&& Direct3d9_PixelShaderProgramData::supportsShaderModel3();
			bool const lighting = brdf && ConfigFile::getKeyBool("NextGen/Materials", "remasterLighting", false);
			// The first entries are W2. An inspected stock counterpart can
			// share the path but never the executable length or fingerprint.
			if (entry.requiresLighting && !lighting)
				continue;
			if (D3DXGetShaderSize(program) != entry.length ||
				Direct3d9_ShaderCache::fnv1a64(program, entry.length) != entry.fingerprint)
			{
				if (trace)
					mismatch = &entry;
				continue;
			}
			// Extended SM2 preserves the original VS2 linkage and TEXCOORD
			// declarations while allowing more than 64 arithmetic instructions.
			bool const radiance = lighting && ConfigFile::getKeyBool("NextGen/Materials","sceneRadiance",false);
			// Program-wide, not a distance test. A near asset can share
			// one of these object-normal shaders. Only static pass identity tags leaves.
			if (!strncmp(entry.variant, "AK_FAR_", 7))
			{
				if (!radiance || !ConfigFile::getKeyBool("NextGen/Materials", "farProgramLighting", false))
					return;
				if (!strcmp(entry.variant, "AK_FAR_COLOR2_ANISO") &&
					!ConfigFile::getKeyBool("NextGen/Materials", "farAnisotropicLighting", false))
					return;
			}
			bool const window = !strcmp(entry.variant,"AK_WINDOW_EMISSIVE");
			bool const receiver = radiance && (window || !strcmp(entry.variant,"AK_BASE") ||
				!strcmp(entry.variant,"AK_DETAIL") || !strcmp(entry.variant,"AK_SPEC") || !strcmp(entry.variant,"AK_SPEC_DETAIL"));
			bool const masonry = receiver && ConfigFile::getKeyBool("NextGen/Materials","masonryIrradiance",false);
			bool const soften = receiver && ConfigFile::getKeyBool("NextGen/Materials","masonryFilter",false);
			if (window && (!masonry || !ConfigFile::getKeyBool("NextGen/Materials","windowIrradiance",false)))
				return;
			bool const sheets = radiance && ConfigFile::getKeyBool("NextGen/Materials","leafTransmission",false);
			bool const nearLeaf = !strcmp(entry.variant,"AK_BLEND") || !strcmp(entry.variant,"AK_CUTOUT");
			bool const continuity = sheets && (nearLeaf || !strcmp(entry.variant,"AK_BASE") ||
				!strcmp(entry.variant,"AK_FAR_ALPHA") || !strcmp(entry.variant,"AK_FAR_PUNCHOUT")) &&
				ConfigFile::getKeyBool("NextGen/Materials","leafContinuity",false);
			bool const leaf = sheets && (nearLeaf || continuity);
			bool const response = radiance && (leaf || !strcmp(entry.variant,"AK_DETAIL") || !strcmp(entry.variant,"AK_DIRT")) &&
				ConfigFile::getKeyBool("NextGen/Materials","surfaceResponse",false);
			// Five stock PEXEs match the W2 2D samplers, RGB signs and
			// VS interpolants. Preserve the lighting and file identity checks.
			bool const stock = entry.requiresLighting && entry.qualifiedStock && radiance &&
				ConfigFile::getKeyBool("NextGen/Materials","stockMaterialFeatures",false);
			bool const qualified = !entry.requiresLighting || stock;
			if (stock && trace)
				logSurface("stock-qualified",entry,"stock-ps20");
			bool const mipRoughness = radiance && qualified &&
				(!strcmp(entry.variant,"AK_SPEC") || !strcmp(entry.variant,"AK_SPEC_DETAIL")) &&
				ConfigFile::getKeyBool("NextGen/Materials","mipRoughness",false);
			// Stop at the first null macro. Buildings must not require a leaf marker.
			bool canopy = continuity && response && brdf && lighting &&
				(!strcmp(entry.variant,"AK_BLEND") || !strcmp(entry.variant,"AK_FAR_ALPHA")) &&
				ConfigFile::getKeyBool("NextGen/Materials","canopyLighting",false);
			bool const signedSky = masonry && (!strcmp(entry.variant,"AK_BASE") || !strcmp(entry.variant,"AK_DETAIL")) &&
				ConfigFile::getKeyBool("NextGen/Materials","signedMasonrySky",false);
			bool const sheetLobe = continuity && brdf && lighting &&
				ConfigFile::getKeyBool("NextGen/Materials","leafProjectedLobe",false);
			Direct3d9_ShaderCache::Macro defines[] = {
				{ entry.variant, "1" }, { brdf ? "AK_BRDF" : NULL, "1" },
				{ lighting ? "AK_LIGHTING" : NULL, "1" }, { radiance ? "AK_SCENE_RADIANCE" : NULL,"1" },
				{ "AK_MASONRY_IRRADIANCE", window && masonry ? "1" : "0" },
				{ "AK_MASONRY_FILTER", window && soften ? "1" : "0" },
				{ "AK_SIGNED_SKY", "0" }, { "AK_SHEET_LOBE", sheetLobe ? "1" : "0" },
				{ continuity ? "AK_LEAF_CONTINUITY" : leaf ? "AK_LEAF_TRANSMISSION" : (response ? "AK_SURFACE_RESPONSE" : (mipRoughness ? "AK_MIP_ROUGHNESS" : NULL)), "1" },
				{ leaf && response ? "AK_SURFACE_RESPONSE" : NULL, "1" },
				{ canopy ? "AK_CANOPY" : NULL, "1" }, { NULL, NULL } };
			char error[512] = {};
			IDirect3DPixelShader9 * replacement = Direct3d9_PixelShaderProgramData::compileNextGenPS(
				surfaceSource, "main", brdf ? "ps_2_b" : "ps_2_0", defines, 0, error, sizeof(error));
			if (sheetLobe && trace)
				logSurface(replacement ? "sheet-lobe-created" : "sheet-lobe-fallback",entry,
					replacement ? "continuity" : (error[0] ? error : "compile or create failed"));
			if (!replacement && sheetLobe)
			{
				defines[7].definition = "0";
				error[0] = 0;
				replacement = Direct3d9_PixelShaderProgramData::compileNextGenPS(
					surfaceSource, "main", "ps_2_b", defines, 0, error, sizeof(error));
			}
			if (!replacement && canopy)
			{
				if (trace)
					logSurface("canopy-fallback",entry,error[0] ? error : "compile or create failed");
				canopy = false;
				defines[sizeof(defines)/sizeof(defines[0])-2].name = NULL;
				error[0] = 0;
				replacement = Direct3d9_PixelShaderProgramData::compileNextGenPS(
					surfaceSource, "main", "ps_2_b", defines, 0, error, sizeof(error));
			}
			if (!replacement)
			{
				if (trace)
					logSurface("fallback", entry, error[0] ? error : "compile or create failed");
				return;
			}
			// Keep one ordinary shader per executable. These three programs
			// serve vegetation, equipment and buildings in the same frame.
			if (window)
			{
				companion = replacement;
				if (trace) logSurface("companion",entry,"window");
				return;
			}
			// The stock AK_DIRT shares this path but has a different PEXE.
			if (response && qualified && !strcmp(entry.variant,"AK_DIRT") &&
				ConfigFile::getKeyBool("NextGen/Materials","masonryInteriors",false) &&
				ConfigFile::getKeyBool("NextGen/Materials","surfaceMaskFiltering",false))
			{
				Direct3d9_ShaderCache::Macro const wall[] = {
					{ "AK_DIRT","1" }, { "AK_BRDF","1" }, { "AK_LIGHTING","1" },
					{ "AK_SCENE_RADIANCE","1" }, { "AK_SURFACE_RESPONSE","1" },
					{ "AK_W26_INTERIOR","1" }, { NULL,NULL } };
				error[0]=0;
				companion = Direct3d9_PixelShaderProgramData::compileNextGenPS(
					surfaceSource, "main", "ps_2_b", wall, 0, error, sizeof(error));
				if (trace)
					logSurface(companion ? "interior-created" : "interior-fallback",entry,
						companion ? "radiosity" : (error[0] ? error : "compile or create failed"));
			}
			else if (masonry || soften)
			{
				defines[4].definition = masonry ? "1" : "0";
				defines[5].definition = soften ? "1" : "0";
				defines[6].definition = signedSky ? "1" : "0";
				defines[7].definition = "0"; // This companion never shades leaves.
				error[0] = 0;
				companion = Direct3d9_PixelShaderProgramData::compileNextGenPS(
					surfaceSource, "main", "ps_2_b", defines, 0, error, sizeof(error));
				if (signedSky && trace)
					logSurface(companion ? "signed-sky-created" : "signed-sky-fallback",entry,
						companion ? "masonry" : (error[0] ? error : "compile or create failed"));
				if (!companion && signedSky)
				{
					defines[6].definition = "0";
					error[0] = 0;
					companion = Direct3d9_PixelShaderProgramData::compileNextGenPS(
						surfaceSource, "main", "ps_2_b", defines, 0, error, sizeof(error));
				}
				if (trace)
					logSurface(companion ? "companion" : "companion-fallback", entry,
						companion ? (masonry ? (soften ? "both" : "irradiance") : "filter")
						          : (error[0] ? error : "compile or create failed"));
				// Build the exact three relief families only when qualified.
				// Failed qualification retains the original masonry companion.
				if (companion && masonry && soften && qualified &&
					(!strcmp(entry.variant,"AK_DETAIL") || !strcmp(entry.variant,"AK_BASE") || !strcmp(entry.variant,"AK_SPEC")) &&
					ConfigFile::getKeyBool("NextGen/Materials","masonryRelief",false))
				{
					Direct3d9_ShaderCache::Macro const extra[] = {
						{ entry.variant,"1" }, { "AK_BRDF","1" }, { "AK_LIGHTING","1" },
						{ "AK_SCENE_RADIANCE","1" }, { "AK_MASONRY_IRRADIANCE","1" },
						{ "AK_MASONRY_FILTER","1" }, { "AK_CARVED","1" },
						{ mipRoughness ? "AK_MIP_ROUGHNESS" : NULL,"1" }, { NULL,NULL } };
					error[0]=0;
					relief = Direct3d9_PixelShaderProgramData::compileNextGenPS(
						surfaceSource, "main", "ps_2_b", extra, 0, error, sizeof(error));
					if (trace)
						logSurface(relief ? "relief-created" : "relief-fallback",entry,
							relief ? "masonry" : (error[0] ? error : "compile or create failed"));
					if (relief && !strcmp(entry.variant,"AK_DETAIL") &&
						ConfigFile::getKeyBool("NextGen/Materials","masonryLedgeGuard",false))
					{
						Direct3d9_ShaderCache::Macro const guard[] = {
							{ entry.variant,"1" }, { "AK_BRDF","1" }, { "AK_LIGHTING","1" },
							{ "AK_SCENE_RADIANCE","1" }, { "AK_MASONRY_IRRADIANCE","1" },
							{ "AK_MASONRY_FILTER","1" }, { "AK_CARVED","1" },
							{ "AK_LEDGE_GUARD","1" }, { NULL,NULL } };
						error[0]=0;
						ledge = Direct3d9_PixelShaderProgramData::compileNextGenPS(
							surfaceSource, "main", "ps_2_b", guard, 0, error, sizeof(error));
						if (trace)
							logSurface(ledge ? "ledge-created" : "ledge-fallback",entry,
								ledge ? "overarch" : (error[0] ? error : "compile or create failed"));
					}
				}
			}
			original->Release();
			original = replacement;
			if (canopy)
				InterlockedExchangePointer(&canopyPrograms[i], replacement);
			if (leaf)
				InterlockedExchangePointer(&leafPrograms[i], replacement);
			if (trace)
			{
				logSurface("created", entry, canopy ? "canopy-ps2b" : continuity ? "leaf-continuity-ps2b" : mipRoughness ? "mip-roughness-ps2b" : response ? (leaf ? "leaf-response-ps2b" : "height-response-ps2b") : leaf ? "leaf-ps2b" : lighting ? "lighting-paint-ps2b" : brdf ? "brdf-joint-ps2b" : "hemi-ps20");
				InterlockedExchangePointer(&pendingSurfaceBinds[i], replacement);
			}
			return;
		}
		if (mismatch)
			logSurface("fallback", *mismatch, "different executable");
	}
}

#include "Direct3d9_TerrainBlend.h"

bool direct3d9LeafActive(ShaderImplementation::Pass::PixelShader::Program const *program)
{
	if (!program || !program->m_graphicsData)
		return false;
	IDirect3DPixelShader9 * shader = static_cast<Direct3d9_PixelShaderProgramData const *>(program->m_graphicsData)->getPixelShader();
	if (shader)
		for (size_t i = 0; i < sizeof(leafPrograms)/sizeof(leafPrograms[0]); ++i)
			if (leafPrograms[i] == shader)
				return true;
	return false;
}

bool direct3d9CanopyActive(ShaderImplementation::Pass::PixelShader::Program const *program)
{
	if (!program || !program->m_graphicsData)
		return false;
	IDirect3DPixelShader9 * shader = static_cast<Direct3d9_PixelShaderProgramData const *>(program->m_graphicsData)->getPixelShader();
	if (shader)
		for (size_t i = 0; i < sizeof(canopyPrograms)/sizeof(canopyPrograms[0]); ++i)
			if (canopyPrograms[i] == shader)
				return true;
	return false;
}

void direct3d9TraceSurfaceBind(IDirect3DPixelShader9 * shader)
{
	if (!shader)
		return;
	consumeTerrainBind(shader, true);
	for (size_t i = 0; i < sizeof(surfaces) / sizeof(surfaces[0]); ++i)
	{
		IDirect3DPixelShader9 * expected = shader;
		if (pendingSurfaceBinds[i] == shader &&
			InterlockedCompareExchangePointer(&pendingSurfaceBinds[i], NULL, expected) == expected)
			logSurface("bound", surfaces[i]);
	}
}

Direct3d9_PixelShaderProgramData::Direct3d9_PixelShaderProgramData(ShaderImplementation::Pass::PixelShader::Program const & pixelShaderProgram)
: ShaderImplementationPassPixelShaderProgramGraphicsData(),
	m_pixelShader(NULL),
	m_mirrorTerrain44(NULL),
	m_mirrorMask44(NULL),
	m_mirrorPasses44(0),
	m_terrainVariant44(0),
	m_masonryShader(NULL),
	m_reliefShader(NULL),
	m_ledgeShader(NULL),
	m_shaderVersionToken(0),
	m_isShaderModel3(false)
{
#ifdef _DEBUG
	if (ConfigDirect3d9::getCreateShaders())
#endif
	{
		if (Direct3d9::supportsPixelShaders() && pixelShaderProgram.m_exe)
		{
			DWORD const versionToken = pixelShaderProgram.m_exe[0];
			m_shaderVersionToken = static_cast<uint32>(versionToken);

			bool const hasPixelShaderToken = ((versionToken & 0xFFFF0000u) == 0xFFFF0000u);
			DWORD const tokenMajor = hasPixelShaderToken ? ((versionToken >> 8) & 0xFFu) : static_cast<DWORD>(pixelShaderProgram.getVersionMajor());
			DWORD const tokenMinor = hasPixelShaderToken ? (versionToken & 0xFFu) : static_cast<DWORD>(pixelShaderProgram.getVersionMinor());

			bool const isSm3 = (versionToken == cms_ps30VersionToken) || (tokenMajor >= 3);
			m_isShaderModel3 = isSm3;

			if (isSm3)
			{
				if (!deviceSupportsPixelShaderVersion(tokenMajor, tokenMinor))
				{
					DEBUG_FATAL(true, ("%s requires pixel shader %lu.%lu which is not supported by this device", pixelShaderProgram.getFileName(), static_cast<unsigned long>(tokenMajor), static_cast<unsigned long>(tokenMinor)));
					DEBUG_REPORT_LOG_PRINT(true, ("Direct3d9_PixelShaderProgramData: %s requires unsupported ps_%lu_%lu\n", pixelShaderProgram.getFileName(), static_cast<unsigned long>(tokenMajor), static_cast<unsigned long>(tokenMinor)));
					return;
				}
			}
			else
			{
#ifdef _DEBUG
				int const pixelShaderVersionRequested = ShaderCapability(pixelShaderProgram.getVersionMajor(), pixelShaderProgram.getVersionMinor());
				DEBUG_FATAL(pixelShaderVersionRequested > Direct3d9::getShaderCapability(), ("%s is compiled for %d.%d but we only support %d.%d", pixelShaderProgram.getFileName(), GetShaderCapabilityMajor(pixelShaderVersionRequested), GetShaderCapabilityMinor(pixelShaderVersionRequested), GetShaderCapabilityMajor(Direct3d9::getShaderCapability()), GetShaderCapabilityMinor(Direct3d9::getShaderCapability())));
#endif
			}

			HRESULT const hresult = Direct3d9::getDevice()->CreatePixelShader(pixelShaderProgram.m_exe, &m_pixelShader);
			FATAL_DX_HR("CreatePixelShader failed %s", hresult);
			// A TreeFile open alone is not shader creation. Keep this out of
			// the draw loop and inspect bytecode only after native creation.
			char const * const auditPath=pixelShaderProgram.getFileName();
			if (auditPath && (!_stricmp(auditPath,"pixel_program/a_2blend_dirt_ps20.psh") ||
				!_stricmp(auditPath,"pixel_program/a_detail_pp_ps20.psh") ||
				!_stricmp(auditPath,"pixel_program/a_emismap_bump_ps11.psh")) &&
				ConfigFile::getKeyBool("NextGen/Materials","materialTrace",false))
			{
				unsigned const bytes=SUCCEEDED(hresult) ? D3DXGetShaderSize(pixelShaderProgram.m_exe) : 0;
				FILE *out=fopen("surface-load.log","a");
				if (out)
				{
					fprintf(out,"path=%s token=%08x hr=%08x bytes=%u fingerprint=%016I64x\n",
						auditPath,static_cast<unsigned>(versionToken),static_cast<unsigned>(hresult),bytes,
						bytes ? Direct3d9_ShaderCache::fnv1a64(pixelShaderProgram.m_exe,bytes) : 0ULL);
					fclose(out);
				}
			}
			if (SUCCEEDED(hresult) && versionToken == 0xFFFF0200u)
			{
				selectSurface(pixelShaderProgram.getFileName(), pixelShaderProgram.m_exe, m_pixelShader, m_masonryShader, m_reliefShader, m_ledgeShader);
				selectTerrainProgram(pixelShaderProgram.getFileName(), pixelShaderProgram.m_exe, m_pixelShader, m_mirrorTerrain44, m_mirrorMask44, m_mirrorPasses44, m_terrainVariant44);
			}
			else if (SUCCEEDED(hresult) && versionToken == 0xFFFF0101u)
			{
				// The emissive window is a PS1.1 pair. Only its verified
				// fingerprint may obtain a companion. Masonry::select also
				// requires the exact template and texture slot identities.
				char const * const path=pixelShaderProgram.getFileName();
				if (path && !_stricmp(path,"pixel_program/a_emismap_bump_ps11.psh") &&
					ConfigFile::getKeyBool("NextGen/Materials","windowIrradiance",false))
					selectSurface(path,pixelShaderProgram.m_exe,m_pixelShader, m_masonryShader, m_reliefShader, m_ledgeShader);
				else if (path && !_stricmp(path,"pixel_program/a_modulate.psh"))
					buildTreeCoverage44(pixelShaderProgram.m_exe,m_pixelShader,m_masonryShader);
				else
					selectCloudHorizon(path,pixelShaderProgram.m_exe,m_pixelShader);
			}
		}
	}
}

// ----------------------------------------------------------------------

Direct3d9_PixelShaderProgramData::~Direct3d9_PixelShaderProgramData()
{
	if (m_mirrorTerrain44)
		m_mirrorTerrain44->Release();
	if (m_mirrorMask44) m_mirrorMask44->Release();
	if (m_pixelShader)
	{
		if (m_ledgeShader)
			m_ledgeShader->Release();
		if (m_reliefShader)
			m_reliefShader->Release();
		if (m_masonryShader)
			m_masonryShader->Release();
		consumeTerrainBind(m_pixelShader, false);
		for (size_t i = 0; i < sizeof(surfaces) / sizeof(surfaces[0]); ++i)
		{
			IDirect3DPixelShader9 * expected = m_pixelShader;
			InterlockedCompareExchangePointer(&pendingSurfaceBinds[i], NULL, expected);
			InterlockedCompareExchangePointer(&leafPrograms[i], NULL, expected);
			InterlockedCompareExchangePointer(&canopyPrograms[i], NULL, expected);
		}
		m_pixelShader->Release();
	}
}

// ======================================================================

#endif

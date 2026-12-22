// ======================================================================
//
// Direct3d9_StaticShaderData.cpp
// copyright (c) 2001 Sony Online Entertainment
//
// ======================================================================

#include "FirstDirect3d9.h"
#include "Direct3d9_StaticShaderData.h"

#include "Direct3d9.h"
#include "Direct3d9_LightManager.h"
#include "Direct3d9_Metrics.h"
#include "Direct3d9_PixelShaderConstantRegisters.h"
#include "Direct3d9_PixelShaderProgramData.h"
#include "Direct3d9_ShaderImplementationData.h"
#include "Direct3d9_StateCache.h"
#include "Direct3d9_TextureData.h"
#include "Direct3d9_VertexShaderConstantRegisters.h"
#include "Direct3d9_VertexShaderData.h"

#include "clientGraphics/Material.h"
#include "clientGraphics/ShaderEffect.h"
#include "clientGraphics/ShaderImplementation.h"
#include "sharedDebug/DataLint.h"
#include "sharedDebug/DebugFlags.h"
#include "sharedFoundation/Os.h"
#include "sharedFoundation/ConfigFile.h"
#include "clientGraphics/Texture.h"
#include <string.h>
#include "sharedFoundation/CrcLowerString.h"

#include <d3d9.h>
#include <d3dx9.h>
#include <stdio.h>

#ifdef _DEBUG
#include <string>
#endif

// ======================================================================

namespace Direct3d9_StaticShaderDataNamespace
{
	const Tag TAG_A255 = TAG(A,2,5,5);
	const Tag TAG_A128 = TAG(A,1,2,8);
	const Tag TAG_A001 = TAG(A,0,0,1);
	const Tag TAG_A000 = TAG(A,0,0,0);

	static const D3DTEXTUREADDRESS TextureAddress[] =
	{
		D3DTADDRESS_WRAP,                          // TA_wrap
		D3DTADDRESS_MIRROR,                        // TA_mirror
		D3DTADDRESS_CLAMP,                         // TA_clamp
		D3DTADDRESS_BORDER,                        // TA_border
		D3DTADDRESS_MIRRORONCE,                    // TA_mirrorOnce

		D3DTADDRESS_WRAP,                          // TA_invalid
	};

	static const D3DTEXTUREFILTERTYPE TextureFilter[] =
	{
		D3DTEXF_NONE,                              // TF_none
		D3DTEXF_POINT,                             // TF_point
		D3DTEXF_LINEAR,                            // TF_linear
		D3DTEXF_ANISOTROPIC,                       // TF_anisotropic
		D3DTEXF_NONE,                              // TF_flatCubic
		D3DTEXF_NONE,                              // TF_gaussianCubic

		D3DTEXF_LINEAR                             // TF_invalid
	};

#ifdef FFP

	static const D3DTRANSFORMSTATETYPE TransformLookup[] =
	{
		D3DTS_TEXTURE0,
		D3DTS_TEXTURE1,
		D3DTS_TEXTURE2,
		D3DTS_TEXTURE3,
		D3DTS_TEXTURE4,
		D3DTS_TEXTURE5,
		D3DTS_TEXTURE6,
		D3DTS_TEXTURE7,
	};

	static D3DMATRIX ms_textureTransformMatrix;

#endif

	Direct3d9_StaticShaderData const * ms_active;	
	int                                ms_pass;	
#ifdef _DEBUG
	bool                               ms_disableStaticShaderCaching;
#endif
	bool                               ms_usesVertexShader;
}
using namespace Direct3d9_StaticShaderDataNamespace;

#ifdef _DEBUG
bool                                             Direct3d9_StaticShaderData::Pass::ms_useDefaultMaterial;
Direct3d9_StaticShaderData::Pass::PaddedMaterial Direct3d9_StaticShaderData::Pass::ms_defaultMaterial;
Direct3d9_StaticShaderData::Pass::PaddedMaterial Direct3d9_StaticShaderData::Pass::ms_debugMaterial;
#ifdef VSPS
VectorRgba                                       Direct3d9_StaticShaderData::Pass::ms_debugTextureFactorData[2];
#endif
#endif

// ======================================================================

#ifdef _DEBUG

static const char *ConvertTagToStaticString(Tag tag)
{
	static char buffer[5];
	ConvertTagToString(tag, buffer);
	return buffer;
}

#endif

// ======================================================================

Direct3d9_StaticShaderData::Stage::Stage()
:
	m_placeholder(false),
#ifdef _FFP
	m_textureCoordinateSetValid(false),
	m_textureScrollValid(false),
#endif
	m_texture(NULL)
#ifdef FFP
	,
	m_textureCoordinateSet(0)
#endif
{
#ifdef FFP
	m_textureScroll[0] = 0.0f;
	m_textureScroll[1] = 0.0f;
#endif
}

// ----------------------------------------------------------------------

#ifdef FFP

void Direct3d9_StaticShaderData::Stage::construct(const StaticShader &shader, const ShaderImplementation::Pass &pass, const ShaderImplementation::Pass::Stage &stage)
{
	if (stage.m_textureTag)
	{
		StaticShaderTemplate::TextureData textureData;
		bool result = shader.getTextureData(stage.m_textureTag, textureData);
		if (!result)
		{
			DEBUG_WARNING(true, ("%s Could not get texture data for [%s]", shader.getShaderTemplate().getName().getString(), ConvertTagToStaticString(stage.m_textureTag)));

			textureData.placeholder         = false;
			textureData.addressU            = StaticShaderTemplate::TA_wrap;
			textureData.addressV            = StaticShaderTemplate::TA_wrap;
			textureData.addressW            = StaticShaderTemplate::TA_wrap;
			textureData.mipFilter           = StaticShaderTemplate::TF_linear;
			textureData.minificationFilter  = StaticShaderTemplate::TF_linear;
			textureData.magnificationFilter = StaticShaderTemplate::TF_linear;
			textureData.maxAnisotropy       = 1;
			textureData.texture             = 0;
		}

		if (Direct3d9_TextureData::isGlobalTexture(stage.m_textureTag))
		{
			m_placeholder = false;
			m_texture = Direct3d9_TextureData::getGlobalTexture(stage.m_textureTag);
		}
		else
		{
			m_placeholder = textureData.placeholder;
			if (textureData.texture)
				m_texture = reinterpret_cast<Direct3d9_TextureData const * const *>(textureData.texture->getGraphicsDataAddress());
			else
				m_texture = NULL;
		}

		const uint count = 7;
		m_samplerStates.reserve(count);
		m_samplerStates.clear();

#define TA(a,b) StaticShaderTemplate::TextureAddress a = textureData.a != StaticShaderTemplate::TA_invalid ? textureData.a : static_cast<StaticShaderTemplate::TextureAddress>(stage.b)

		TA(addressU, m_textureAddressU);
		TA(addressV, m_textureAddressV);
		TA(addressW, m_textureAddressW);

#undef TA

		DEBUG_WARNING(DataLint::isEnabled () && (addressU == StaticShaderTemplate::TA_invalid || addressV == StaticShaderTemplate::TA_invalid || addressW == StaticShaderTemplate::TA_invalid), ("Old shader %s with new effect", shader.getStaticShaderTemplate().getName().getString()));

#define TF(f,g) StaticShaderTemplate::TextureFilter f  = textureData.f != StaticShaderTemplate::TF_invalid ? textureData.f : static_cast<StaticShaderTemplate::TextureFilter>(stage.g)

		TF(mipFilter,           m_textureMipFilter);
		TF(minificationFilter,  m_textureMinificationFilter);
		TF(magnificationFilter, m_textureMagnificationFilter);

#undef TF

		m_samplerStates.push_back(SamplerState(D3DSAMP_MAXANISOTROPY, clamp(static_cast<DWORD>(1), static_cast<DWORD>(textureData.maxAnisotropy), Direct3d9::getMaxAnisotropy())));

#define TSSM(tss, v, m) m_samplerStates.push_back(SamplerState(tss, m[v]))

		TSSM(D3DSAMP_ADDRESSU,   addressU,             TextureAddress);
		TSSM(D3DSAMP_ADDRESSV,   addressV,             TextureAddress);
		TSSM(D3DSAMP_ADDRESSW,   addressW,             TextureAddress);
		TSSM(D3DSAMP_MIPFILTER,  mipFilter,            TextureFilter);
		TSSM(D3DSAMP_MINFILTER,  minificationFilter,   TextureFilter);
		TSSM(D3DSAMP_MAGFILTER,  magnificationFilter,  TextureFilter);

#undef TSSM

		uint8 textureCoordinateSet;
		result = shader.getTextureCoordinateSet(stage.m_textureCoordinateSetTag, textureCoordinateSet);
		// E3Hack DEBUG_FATAL(!result, ("Could not get texture coordinate set"));
		if (!result)
			textureCoordinateSet = 1;

		m_textureCoordinateSet      = textureCoordinateSet;
		m_textureCoordinateSetValid = true;

		switch (stage.m_textureCoordinateGeneration)
		{
			case ShaderImplementation::Pass::Stage::CG_passThru:
				m_textureCoordinateSet |= D3DTSS_TCI_PASSTHRU;
				m_textureScrollValid = false;
				break;

			case ShaderImplementation::Pass::Stage::CG_cameraSpaceNormal:
				m_textureCoordinateSet |= D3DTSS_TCI_CAMERASPACENORMAL;
				m_textureScrollValid = false;
				break;

			case ShaderImplementation::Pass::Stage::CG_cameraSpacePosition:
				m_textureCoordinateSet |= D3DTSS_TCI_CAMERASPACEPOSITION;
				m_textureScrollValid = false;
				break;

			case ShaderImplementation::Pass::Stage::CG_cameraSpaceReflectionVector:
				m_textureCoordinateSet |= D3DTSS_TCI_CAMERASPACEREFLECTIONVECTOR;
				m_textureScrollValid = false;
				break;

			case ShaderImplementation::Pass::Stage::CG_scroll1:
				m_textureCoordinateSet |= D3DTSS_TCI_PASSTHRU;
				{
					StaticShaderTemplate::TextureScroll textureScroll;
					if (shader.getTextureScroll(pass.m_textureScrollTag, textureScroll))
					{
						m_textureScrollValid = true;
						m_textureScroll[0] = textureScroll.u1;
						m_textureScroll[1] = textureScroll.v1;
					}
					else
					{
						DEBUG_WARNING(true, ("Could not find texture scroll tag %s in shader %s", ConvertTagToStaticString(pass.m_textureScrollTag), shader.getName()));
						m_textureScrollValid = false;
					}
				}
				break;

			case ShaderImplementation::Pass::Stage::CG_scroll2:
				m_textureCoordinateSet |= D3DTSS_TCI_PASSTHRU;
				{
					StaticShaderTemplate::TextureScroll textureScroll;
					if (shader.getTextureScroll(pass.m_textureScrollTag, textureScroll))
					{
						m_textureScrollValid = true;
						m_textureScroll[0] = textureScroll.u2;
						m_textureScroll[1] = textureScroll.v2;
					}
					else
					{
						DEBUG_WARNING(true, ("Could not find texture scroll tag %s in shader %s", ConvertTagToStaticString(pass.m_textureScrollTag), shader.getName()));
						m_textureScrollValid = false;
					}
				}
				break;
		}
	}
	else
	{
		m_placeholder = false;
		m_texture = NULL;
		m_textureCoordinateSet = 0;
		m_textureCoordinateSetValid = false;
		m_textureScrollValid = false;
	}
}

#endif

// ----------------------------------------------------------------------

// Match the eight terrain blend templates and their exact pass families.
// Other shader families can use the same AUX and NRM tags.
static int terrainBlendLayer(char const *name)
{
    static char const prefix[] = "shader/terrain_dot3_blend";
    if (!name || strncmp(name,prefix,sizeof(prefix)-1))
        return -1;
    char const *p = name + (sizeof(prefix)-1);
    if (*p < '0' || *p > '3' || (strcmp(p+1,".sht") && strcmp(p+1,"_spec.sht")))
        return -1;
    return *p - '0';
}

#ifdef VSPS

// Keep render resources out of the world filter. The older substring test
// mistook e.g. a radar mast, a TV face and Corellian towers for UI or sky.
static bool excludedWorldName(char const *path, bool surfaceMasks)
{
    char const *common[] = {"/ui", "/2d_", "/3d_vertex", "/pt_", "/sw_", "/must_explosion_glow",
        "/reticle", "/post_", "/smaa_", "/fxaa_", "/icon", "/font", "/hud", "cursor", "loading",
        "postprocess", "particle", "bloom", "lookup", "ng_lut", "effect/"};
    for (unsigned int i=0; i<sizeof(common)/sizeof(*common); ++i)
        if (strstr(path,common[i])) return true;
    if (!surfaceMasks)
        return strstr(path,"radar") || strstr(path,"sky_") || strstr(path,"cloud") ||
               strstr(path,"shadow") || strstr(path,"screen_");

    char const *base = strrchr(path,'/');
    base = base ? base+1 : path;
    char const *reserved[] = {"new_radar_blip","radar_","screen_","grad_sky","gradient_sky",
        "blue_sky","ig88_groundsky","sky_","cloud","must_steam_cloud","shadow",
        "frst_fern_shadow","postprocess","lut_"};
    for (unsigned int i=0; i<sizeof(reserved)/sizeof(*reserved); ++i)
        if (!strncmp(base,reserved[i],strlen(reserved[i]))) return true;
    return false;
}

static bool worldTextureSlot(Tag tag, Texture const *texture, bool placeholder, bool global, char const *shaderName)
{
    if (placeholder || global || !texture || texture->isRenderTarget() || texture->isCubeMap() || texture->isVolumeMap() ||
        texture->getMipmapLevelCount() < 2 || !shaderName)
        return false;
    char const *name = texture->getName();
    if (!name || strncmp(name,"texture/",8)) return false;
    size_t const length = strlen(name);
    if (length <= 12 || strcmp(name + length - 4,".dds")) return false;
    static bool const surfaceMasks = ConfigFile::getKeyBool("NextGen/Materials","surfaceMaskFiltering",false);
    switch (tag)
    {
        case TAG(E,M,I,S): case TAG(M,A,S,K): case TAG(H,U,E,B):
            if (!surfaceMasks) return false;
            break;
        case TAG(L,V,L,0): case TAG(L,V,L,1): case TAG(L,V,L,2): case TAG(L,V,L,3):
        case TAG(N,R,M,0): case TAG(N,R,M,1): case TAG(N,R,M,2): case TAG(N,R,M,3):
        case TAG(A,U,X,0): case TAG(A,U,X,1): case TAG(A,U,X,2): case TAG(A,U,X,3):
            if (terrainBlendLayer(shaderName) < 0) return false;
            break;
        case TAG(M,A,I,N): case TAG(N,R,M,L): case TAG(D,E,T,A): case TAG(S,P,E,C):
        case TAG(C,N,R,M): case TAG(D,T,L,A): case TAG(D,T,L,B): case TAG(D,I,R,T): case TAG(D,C,A,L):
            break;
        default: return false;
    }
    return !excludedWorldName(name,surfaceMasks) && !excludedWorldName(shaderName,surfaceMasks);
}

void Direct3d9_StaticShaderData::Stage::construct(const StaticShader &shader, const ShaderImplementation::Pass::PixelShader::TextureSampler &textureSampler)
{
	if (textureSampler.m_textureTag)
	{
		StaticShaderTemplate::TextureData textureData;
		const bool result = shader.getTextureData(textureSampler.m_textureTag, textureData);
		if (!result)
		{
			DEBUG_WARNING(true, ("%s Could not get texture data for [%s]", shader.getShaderTemplate().getName().getString(), ConvertTagToStaticString(textureSampler.m_textureTag)));

			textureData.placeholder         = false;
			textureData.addressU            = StaticShaderTemplate::TA_wrap;
			textureData.addressV            = StaticShaderTemplate::TA_wrap;
			textureData.addressW            = StaticShaderTemplate::TA_wrap;
			textureData.mipFilter           = StaticShaderTemplate::TF_linear;
			textureData.minificationFilter  = StaticShaderTemplate::TF_linear;
			textureData.magnificationFilter = StaticShaderTemplate::TF_linear;
			textureData.maxAnisotropy       = 1;
			textureData.texture             = 0;
		}

		if (Direct3d9_TextureData::isGlobalTexture(textureSampler.m_textureTag))
		{
			m_placeholder = false;
			m_texture = Direct3d9_TextureData::getGlobalTexture(textureSampler.m_textureTag);
		}
		else
		{
			m_placeholder = textureData.placeholder;
			if (textureData.texture)
				m_texture = reinterpret_cast<Direct3d9_TextureData const * const *>(textureData.texture->getGraphicsDataAddress());
			else
				m_texture = NULL;
		}

		const uint count = 7;
		m_samplerStates.reserve(count);
		m_samplerStates.clear();

#define TA(a,b) StaticShaderTemplate::TextureAddress a = textureData.a != StaticShaderTemplate::TA_invalid ? textureData.a : static_cast<StaticShaderTemplate::TextureAddress>(textureSampler.b)

		TA(addressU, m_textureAddressU);
		TA(addressV, m_textureAddressV);
		TA(addressW, m_textureAddressW);

#undef TA

		DEBUG_WARNING(DataLint::isEnabled () && (addressU == StaticShaderTemplate::TA_invalid || addressV == StaticShaderTemplate::TA_invalid || addressW == StaticShaderTemplate::TA_invalid), ("Old shader %s with new effect", shader.getStaticShaderTemplate().getName().getString()));

#define TF(f,g) StaticShaderTemplate::TextureFilter f  = textureData.f != StaticShaderTemplate::TF_invalid ? textureData.f : static_cast<StaticShaderTemplate::TextureFilter>(textureSampler.g)

		TF(mipFilter,           m_textureMipFilter);
		TF(minificationFilter,  m_textureMinificationFilter);
		TF(magnificationFilter, m_textureMagnificationFilter);

#undef TF

		DWORD level = clamp(static_cast<DWORD>(1),static_cast<DWORD>(textureData.maxAnisotropy),Direct3d9::getMaxAnisotropy());
        DWORD const requested = Direct3d9::getWorldAnisotropy();
        if (result && requested > 1 && minificationFilter == StaticShaderTemplate::TF_linear &&
            mipFilter == StaticShaderTemplate::TF_linear && magnificationFilter == StaticShaderTemplate::TF_linear &&
            worldTextureSlot(textureSampler.m_textureTag,textureData.texture,textureData.placeholder,
                Direct3d9_TextureData::isGlobalTexture(textureSampler.m_textureTag),shader.getShaderTemplate().getName().getString()))
        {
            minificationFilter = StaticShaderTemplate::TF_anisotropic;
            if (level < requested) level = requested;
            static bool const trace = ConfigFile::getKeyBool("NextGen/Materials","materialTrace",false);
            static int remaining=256;
            if (trace && remaining>0)
            {
                --remaining;
                FILE *log=fopen("sampler.log","a");
                if (log)
                {
                    fprintf(log,"configured level=%lu tag=%08lx texture=%s\n",static_cast<unsigned long>(level),static_cast<unsigned long>(textureSampler.m_textureTag),textureData.texture->getName());
                    fclose(log);
                }
            }
        }
        m_samplerStates.push_back(SamplerState(D3DSAMP_MAXANISOTROPY,level));

#define TSSM(tss, v, m) m_samplerStates.push_back(SamplerState(tss, m[v]))

		TSSM(D3DSAMP_ADDRESSU,   addressU,             TextureAddress);
		TSSM(D3DSAMP_ADDRESSV,   addressV,             TextureAddress);
		TSSM(D3DSAMP_ADDRESSW,   addressW,             TextureAddress);
		TSSM(D3DSAMP_MIPFILTER,  mipFilter,            TextureFilter);
		TSSM(D3DSAMP_MINFILTER,  minificationFilter,   TextureFilter);
		TSSM(D3DSAMP_MAGFILTER,  magnificationFilter,  TextureFilter);

#undef TSSM
	}
	else
	{
		m_placeholder = false;
		m_texture = NULL;
	}

#ifdef FFP
	// texture coordinates may be used without textures with the texcoord pixel shader instruction
	m_textureCoordinateSet      = 0;
	m_textureCoordinateSetValid = false;
#endif
}

#endif

// ----------------------------------------------------------------------

bool Direct3d9_StaticShaderData::Stage::getTextureSortKey(int &value) const
{
	if (m_texture)
	{
		value = reinterpret_cast<int>((*m_texture)->getBaseTexture());
		return true;
	}

	return false;
}

// ----------------------------------------------------------------------

// Optional readback for successful legacy static-shader draws. No setters,
// retained COM references, device hooks or changes to the state cache.
namespace MaterialSamplerTrace
{
	struct Sample
	{
		Tag tag;
		DWORD expected[4];
		size_t identity;
		char texture[192];
	};
	static Sample slots[16];
	// Keep the original 320 successful-draw ceiling. Reserve separate
	// space for physical cards, miners, buildings and multi-layer terrain.
	enum { categoryCount = 11 };
	static int selectedFrame = -1, selectedPass, bucket;
	static int budget[categoryCount] = {40,12,12,20,24,16,36,36,36,40,48};
	static int lastFrame[categoryCount] = {-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1};
	static char lastShader[categoryCount][192];
	static char shaderPath[192];
	static D3DSAMPLERSTATETYPE const states[4] =
		{D3DSAMP_MINFILTER,D3DSAMP_MAGFILTER,D3DSAMP_MIPFILTER,D3DSAMP_MAXANISOTROPY};

	static bool enabled()
	{
		static bool const active = ConfigFile::getKeyBool("NextGen/Materials","samplerDrawTrace",false) &&
			!ConfigFile::getKeyBool("Direct3d9","usePureDevice",false);
		return active;
	}

	static void reset()
	{
		selectedFrame = -1;
		memset(slots,0,sizeof slots);
	}

	static void expect(int stage, D3DSAMPLERSTATETYPE state, DWORD value)
	{
		if (stage < 0 || stage >= 16)
			return;
		for (int j=0; j<4; ++j)
			if (states[j] == state)
				slots[stage].expected[j] = value;
	}

	static void copyPath(char (&dst)[192], char const *source)
	{
		if (!source || !*source) source = "-";
		size_t n = strlen(source);
		if (n >= sizeof dst) n = sizeof dst-1;
		memcpy(dst,source,n);
		dst[n] = 0;
	}

	static int category(char const *name)
	{
		int const blend = terrainBlendLayer(name);
		if (blend >= 0)
			return blend ? 10 : 0;
		if (strstr(name,"/post_") || strstr(name,"/2d_") || strstr(name,"/smaa_") || strstr(name,"/fxaa_")) return 1;
		if (strstr(name,"/ui") || strstr(name,"/icon") || strstr(name,"/hud") || strstr(name,"/reticle") || strstr(name,"/font")) return 2;
		if (strstr(name,"/pt_") || strstr(name,"/sw_") || strstr(name,"/must_explosion_glow")) return 3;
		if (strstr(name,"sky") || strstr(name,"cloud") || strstr(name,"/water") || strstr(name,"/wter_") ||
			strstr(name,"/sun") || strstr(name,"/moon") || strstr(name,"/celestial")) return 5;
		if (strstr(name,"/radl_")) return 6;
		if (strstr(name,"fern_") || strstr(name,"decd_") || strstr(name,"swmp_") || strstr(name,"ptch_") ||
			strstr(name,"shrb_") || strstr(name,"leaf_") || strstr(name,"kash_swamp") || strstr(name,"succ_")) return 7;
		if (strstr(name,"ins_all_metl_") || strstr(name,"ins_ming_") || strstr(name,"ins_all_min_")) return 8;
		if (strstr(name,"thed_") || strstr(name,"stco_") || strstr(name,"concrete") || strstr(name,"cncr_") ||
			strstr(name,"intr_") || strstr(name,"tatt_") || strstr(name,"ply_house") || strstr(name,"_wall_")) return 9;
		return 4;
	}

	void select(StaticShader const &shader, int pass, int frame)
	{
		selectedFrame = -1;
		if (!enabled() || frame%31)
			return;
		char const *name = shader.getShaderTemplate().getName().getString();
		if (!name || !*name) return;
		bucket = category(name);
		if (!budget[bucket] || lastFrame[bucket] == frame)
			return;
		// Give the next material a turn, without permanently excluding a
		// category that only draws a single shader.
		if (frame >= 31 && lastFrame[bucket] == frame-31 && !strcmp(lastShader[bucket],name))
			return;
		bool any = false;
		for (int i=0; i<16; ++i)
		{
			Sample &s = slots[i];
			s.identity = 0;
			if (!s.tag || !s.expected[3] || Direct3d9_TextureData::isGlobalTexture(s.tag))
				continue;
			StaticShaderTemplate::TextureData data;
			if (!shader.getTextureData(s.tag,data) || !data.texture || data.placeholder)
				continue;
			Direct3d9_TextureData const *gpu = static_cast<Direct3d9_TextureData const *>(data.texture->getGraphicsData());
			if (!gpu || !gpu->getBaseTexture())
				continue;
			s.identity = reinterpret_cast<size_t>(gpu->getBaseTexture());
			copyPath(s.texture,data.texture->getName());
			any = true;
		}
		if (!any) return;
		copyPath(shaderPath,name);
		selectedFrame = frame;
		selectedPass = pass;
	}

	void readDraw(IDirect3DDevice9 *device, int frame, HRESULT result, int route)
	{
		if (frame != selectedFrame || frame < 0 || result != D3D_OK || !device)
			return;
		selectedFrame = -1;
		lastFrame[bucket] = frame;
		copyPath(lastShader[bucket],shaderPath);
		--budget[bucket];
		FILE *log = fopen("sampler-draw.tsv","a");
		if (!log) return;
		for (int i=0; i<16; ++i)
		{
			Sample const &s = slots[i];
			if (!s.identity) continue;
			IDirect3DBaseTexture9 *bound = NULL;
			HRESULT const lookup = device->GetTexture(i,&bound);
			bool const matched = SUCCEEDED(lookup) && bound && reinterpret_cast<size_t>(bound) == s.identity;
			if (bound) bound->Release();
			DWORD actual[4] = {};
			int valid = 0;
			for (int j=0; j<4; ++j)
				if (SUCCEEDED(device->GetSamplerState(i,states[j],actual+j)))
					valid |= 1<<j;
			fprintf(log,"%d\t%d\t%d\t%d\t%d\t%08lx\t%d\t%d\t%lu,%lu,%lu,%lu\t%lu,%lu,%lu,%lu\t%s\t%s\n",
				frame,route,bucket,selectedPass,i,static_cast<unsigned long>(s.tag),
				FAILED(lookup) ? -1 : int(matched),valid,
				s.expected[0],s.expected[1],s.expected[2],s.expected[3],
				actual[0],actual[1],actual[2],actual[3],shaderPath,s.texture);
		}
		fclose(log);
	}
}

void Direct3d9_StaticShaderData::Stage::apply(int stage) const
{
	if (m_placeholder)
	{
		DEBUG_WARNING(true, ("Trying to render with a place holder texture"));
		const_cast<Stage*>(this)->m_placeholder = false;
	}

	if (m_texture)
	{
		Direct3d9_StateCache::setTexture(stage, *m_texture);

		const SamplerStates::const_iterator end = m_samplerStates.end();
		for (SamplerStates::const_iterator i = m_samplerStates.begin(); i != end; ++i)
		{
			const SamplerState &sampler = *i;
			Direct3d9_StateCache::setSamplerState(stage, sampler.state, sampler.value);
			if (MaterialSamplerTrace::enabled()) MaterialSamplerTrace::expect(stage,sampler.state,sampler.value);
		}
	}
	else
		Direct3d9_StateCache::setTexture(stage, NULL);

#ifdef FFP
#ifdef VSPS
	if (stage < 8)
#endif
	{

		if (m_textureCoordinateSetValid)
			Direct3d9_StateCache::setTextureStageState(stage, D3DTSS_TEXCOORDINDEX, m_textureCoordinateSet);

		if (m_textureScrollValid)
		{
			float const currentTime = Direct3d9::getCurrentTime();
			double junk;
			ms_textureTransformMatrix._31 = static_cast<float>(modf(m_textureScroll[0] * currentTime, &junk));
			ms_textureTransformMatrix._32 = static_cast<float>(modf(m_textureScroll[1] * currentTime, &junk));
			Direct3d9_StateCache::setTextureStageState(stage, D3DTSS_TEXTURETRANSFORMFLAGS, D3DTTFF_COUNT2);
			const HRESULT hresult = Direct3d9::getDevice()->SetTransform(TransformLookup[stage], &ms_textureTransformMatrix);
			FATAL_DX_HR("SetTransform(view) failed %s", hresult);
		}
		else
		{
			Direct3d9_StateCache::setTextureStageState(stage, D3DTSS_TEXTURETRANSFORMFLAGS, D3DTTFF_DISABLE);
		}
	}
#endif
}

// ======================================================================

void Direct3d9_StaticShaderData::Pass::install()
{
#ifdef FFP
	ms_textureTransformMatrix._11 = 1.0f;
	ms_textureTransformMatrix._12 = 0.0f;
	ms_textureTransformMatrix._13 = 0.0f;
	ms_textureTransformMatrix._14 = 0.0f;
	ms_textureTransformMatrix._21 = 0.0f;
	ms_textureTransformMatrix._22 = 1.0f;
	ms_textureTransformMatrix._23 = 0.0f;
	ms_textureTransformMatrix._24 = 0.0f;
	ms_textureTransformMatrix._31 = 0.0f;
	ms_textureTransformMatrix._32 = 0.0f;
	ms_textureTransformMatrix._33 = 1.0f;
	ms_textureTransformMatrix._34 = 0.0f;
	ms_textureTransformMatrix._41 = 0.0f;
	ms_textureTransformMatrix._42 = 0.0f;
	ms_textureTransformMatrix._43 = 0.0f;
	ms_textureTransformMatrix._44 = 1.0f;
#endif

#ifdef _DEBUG
	DEBUG_FATAL(PSCR_textureFactor + 1 != PSCR_textureFactor2, ("constants not next to each other"));

	DebugFlags::registerFlag(ms_useDefaultMaterial, "Direct3d9", "useDefaultMaterial");

	ms_defaultMaterial.material.Ambient.r  = 1.0f;
	ms_defaultMaterial.material.Ambient.g  = 1.0f;
	ms_defaultMaterial.material.Ambient.b  = 1.0f;
	ms_defaultMaterial.material.Ambient.a  = 1.0f;

	ms_defaultMaterial.material.Diffuse.r  = 1.0f;
	ms_defaultMaterial.material.Diffuse.g  = 1.0f;
	ms_defaultMaterial.material.Diffuse.b  = 1.0f;
	ms_defaultMaterial.material.Diffuse.a  = 1.0f;

	ms_defaultMaterial.material.Emissive.r = 0.0f;
	ms_defaultMaterial.material.Emissive.g = 0.0f;
	ms_defaultMaterial.material.Emissive.b = 0.0f;
	ms_defaultMaterial.material.Emissive.a = 0.0f;

	ms_defaultMaterial.material.Specular.r = 0.0f;
	ms_defaultMaterial.material.Specular.g = 0.0f;
	ms_defaultMaterial.material.Specular.b = 0.0f;
	ms_defaultMaterial.material.Specular.a = 0.0f;

	ms_defaultMaterial.material.Power      = 32.0f;
	ms_defaultMaterial.pad1                =  0.0f;
	ms_defaultMaterial.pad2                =  0.0f;
	ms_defaultMaterial.pad3                =  0.0f;

	ms_debugMaterial.material.Ambient.r  = 100.0f;
	ms_debugMaterial.material.Ambient.g  =   0.0f;
	ms_debugMaterial.material.Ambient.b  = 100.0f;
	ms_debugMaterial.material.Ambient.a  =   1.0f;

	ms_debugMaterial.material.Diffuse.r  = 100.0f;
	ms_debugMaterial.material.Diffuse.g  =   0.0f;
	ms_debugMaterial.material.Diffuse.b  = 100.0f;
	ms_debugMaterial.material.Diffuse.a  =   1.0f;

	ms_debugMaterial.material.Emissive.r = 100.0f;
	ms_debugMaterial.material.Emissive.g =   0.0f;
	ms_debugMaterial.material.Emissive.b = 100.0f;
	ms_debugMaterial.material.Emissive.a =   1.0f;

	ms_debugMaterial.material.Specular.r = 100.0f;
	ms_debugMaterial.material.Specular.g =   0.0f;
	ms_debugMaterial.material.Specular.b = 100.0f;
	ms_debugMaterial.material.Specular.a =   1.0f;

	ms_debugMaterial.material.Power      =  32.0f;
	ms_debugMaterial.pad1                =   0.0f;
	ms_debugMaterial.pad2                =   0.0f;
	ms_debugMaterial.pad3                =   0.0f;

#ifdef VSPS
	ms_debugTextureFactorData[0].r = 1.0f;
	ms_debugTextureFactorData[0].g = 0.0f;
	ms_debugTextureFactorData[0].b = 1.0f;
	ms_debugTextureFactorData[0].a = 1.0f;

	ms_debugTextureFactorData[1].r = 1.0f;
	ms_debugTextureFactorData[1].g = 0.0f;
	ms_debugTextureFactorData[1].b = 1.0f;
	ms_debugTextureFactorData[1].a = 1.0f;
#endif
#endif
}

// ----------------------------------------------------------------------

#ifdef VSPS
bool direct3d9LeafActive(ShaderImplementation::Pass::PixelShader::Program const *program);
bool direct3d9CanopyActive(ShaderImplementation::Pass::PixelShader::Program const *program);
#ifndef FFP
bool direct3d9LedgeSlice();
#endif
namespace Masonry
{
	struct Row
	{
		char const *name;
		char const *program;
		char const *base;
		char const *normal;
		char const *detail;
		int detailFirst;
	};
	static Row const pairs[] =
	{
		{ "shader/ply_thed_window_red_aeb14.sht", "pixel_program/a_emismap_bump_ps11.psh", "texture/ply_thed_window_red.dds", "texture/thed_palace_window_a3_n.dds", NULL, 0 },
		{ "shader/thed_brick_largea_trim_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_brick_largea_trim.dds", "texture/thed_brick_largea_trim_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_brick_meda_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_brick_meda.dds", "texture/thed_brick_meda_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_concreteb_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_concreteb.dds", "texture/thed_concreteb_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_concreteb_asb13_phong1.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_concreteb.dds", "texture/thed_concreteb_n.dds", NULL, 0 },
		{ "shader/thed_overarch_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_overarch.dds", "texture/thed_overarch_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_patinaroof_trim_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_patinaroof_trim.dds", "texture/thed_patinaroof_trim_n.dds", NULL, 0 },
		{ "shader/thed_relief_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_relief.dds", "texture/thed_relief_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_stair_b_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_stair_b.dds", "texture/thed_stair_b_n.dds", NULL, 0 },
		{ "shader/thed_stone_deco_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_stone_deco.dds", "texture/thed_stone_deco_n.dds", NULL, 0 },
		{ "shader/thed_trim_c_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_trim_c.dds", "texture/thed_trim_c_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_underhanga_trim_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_underhanga_trim.dds", "texture/thed_underhanga_trim_n.dds", "texture/thed_exterior_detailmap_a.dds", 0 },
		{ "shader/w2_all_roof_trim_as9.sht", "pixel_program/a_specmap_bump_ps20.psh", "texture/all_roof_trim.dds", "texture/all_roof_trim_w2n.dds", NULL, 0 },
		{ "shader/w2_cncr_slab_sand_as8.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/cncr_slab_sand.dds", "texture/cncr_slab_sand_w2n.dds", NULL, 0 },
		{ "shader/w2_thed_roofa_tiled_as9.sht", "pixel_program/a_specmap_bump_ps20.psh", "texture/thed_roofa_tiled.dds", "texture/thed_roofa_tiled_w2n.dds", NULL, 0 },
		{ "shader/w2d_all_roof_a_ads16_t2.sht", "pixel_program/a_specmap_bump_detail_ps20.psh", "texture/all_roof_a.dds", "texture/all_roof_a_w2n.dds", "texture/corellia_metal_detail_a.dds", 1 },
		{ "shader/frn_all_light_med_ae9.sht", "pixel_program/a_emismap_ps20.psh", "texture/frn_all_light_med.dds", NULL, NULL, 0 },
		// Appended district materials share the ordinary receiver only.
		{ "shader/all_concrete_a_fallback_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/all_concrete_a_fallback.dds", "texture/corl_concrete_slum_a1_n.dds", NULL, 0 },
		{ "shader/all_tile_a_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/all_tile_a.dds", "texture/corellia_concrete_bump_n.dds", "texture/all_dirt_c.dds", 0 },
		{ "shader/stco_filler_a_base_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_a_base.dds", "texture/stco_filler_a_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/stco_filler_a_base_adb13_phong.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_a_base.dds", "texture/stco_filler_a_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/stco_filler_b_base_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_b_base.dds", "texture/stco_filler_b_bump.dds", "texture/stco_filler_b_detail.dds", 0 },
		{ "shader/stco_filler_b_base_adb13_phong.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_b_base.dds", "texture/stco_filler_b_bump.dds", "texture/stco_filler_b_detail.dds", 0 },
		{ "shader/stco_filler_c_base_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_c_base.dds", "texture/stco_filler_c_bump.dds", "texture/stco_filler_c_detail.dds", 0 },
		{ "shader/stco_filler_c_base_adb13_phong.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_c_base.dds", "texture/stco_filler_c_bump.dds", "texture/stco_filler_c_detail.dds", 0 },
		{ "shader/tato_bank_paver_lg_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/tato_bank_paver_lg.dds", "texture/tato_bank_paver_lg_n.dds", "texture/tato_bank_floor_dirt.dds", 0 },
		{ "shader/tato_bank_wall_base_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/tato_bank_wall_base.dds", "texture/stco_filler_b_bump.dds", "texture/stco_filler_b_detail.dds", 0 },
		{ "shader/tato_floor_tilea_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/tato_floor_tilea.dds", "texture/tato_tile_n.dds", "texture/tato_bank_floor_dirt.dds", 0 },
		{ "shader/thed_brick_lighta_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_brick_lighta.dds", "texture/thed_brick_lighta_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/thed_brick_lighta_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_brick_lighta.dds", "texture/thed_brick_lighta_n.dds", NULL, 0 },
		{ "shader/thed_brick_meda_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_brick_meda.dds", "texture/thed_brick_meda_n.dds", NULL, 0 },
		{ "shader/thed_brick_medb_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_brick_medb.dds", "texture/thed_brick_meda_n.dds", NULL, 0 },
		{ "shader/thed_concreteb_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_concreteb.dds", "texture/thed_concreteb_n.dds", NULL, 0 },
		{ "shader/thed_tile_floorb_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_tile_floorb.dds", "texture/thed_tile_floorb_n.dds", "texture/tato_bank_floor_dirt.dds", 0 },
		{ "shader/w2_generic_theed_roof_as9.sht", "pixel_program/a_specmap_bump_ps20.psh", "texture/generic_theed_roof.dds", "texture/generic_theed_roof_w2n.dds", NULL, 0 },
		{ "shader/w2_thed_patinaroof_as6.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_patinaroof.dds", "texture/thed_patinaroof_w2n.dds", NULL, 0 },
		{ "shader/landingpad_side_a_asb14.sht", "pixel_program/a_specmap_bump_ps20.psh", "texture/landingpad_side_a.dds", "texture/landingpad_side_a_n.dds", NULL, 0 },
		{ "shader/w2d_landingpad_deck_a_ad8_t2.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/landingpad_deck_a.dds", "texture/landingpad_deck_a_w2n.dds", "texture/landingpad_deck_dirt_a.dds", 0 },
		{ "shader/w2_stco_brown_as8.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/stco_brown.dds", "texture/stco_brown_w2n.dds", NULL, 0 },
		{ "shader/tato_trim_pack_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/tato_trim_pack.dds", "texture/tato_trim_pack_n.dds", NULL, 0 },
		{ "shader/stco_cream_middle_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/stco_cream_middle.dds", "texture/stco_filler_c_bump.dds", NULL, 0 },
		{ "shader/thed_hospital_trim_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_hospital_trim.dds", "texture/thed_hospital_trim_n.dds", NULL, 0 },
		{ "shader/stco_filler_a_bldg7adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_buff_dirtmask_tower.dds", "texture/stco_filler_a_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/tato_starport_trim_horz_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/tato_starport_trim_horz.dds", "texture/tato_starport_trim_horz_n.dds", NULL, 0 },
		{ "shader/w2_stco_brown_as8_t2.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/stco_brown.dds", "texture/stco_brown_w2n.dds", NULL, 0 },
		{ "shader/stco_smooth_fallback_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_a_base.dds", "texture/stco_filler_a_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/tato_starport_trim_vert_asb13_phong.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/tato_starport_trim_vert.dds", "texture/tato_starport_trim_vert_n.dds", NULL, 0 },
		{ "shader/w2_thed_patina_goldtrim_as9.sht", "pixel_program/a_specmap_bump_ps20.psh", "texture/thed_patina_goldtrim.dds", "texture/thed_patina_goldtrim_w2n.dds", NULL, 0 },
		{ "shader/thed_pillar_rail_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/thed_pillar_rail.dds", "texture/thed_pillar_rail_n.dds", NULL, 0 },
		{ "shader/tato_concretec_asb13.sht", "pixel_program/a_simple_bump_ps20.psh", "texture/tato_concretec.dds", "texture/tato_concreted_n.dds", NULL, 0 },
		{ "shader/stco_filler_slum_base_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_slum_base.dds", "texture/stco_filler_a_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/thed_column_2tone_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/thed_column_2tone.dds", "texture/thed_column_2tone_n.dds", "texture/thed_brick_detail_wash.dds", 0 },
		{ "shader/tato_shuttle_platform_concrete_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_shuttleport_base.dds", "texture/tato_concreted_n.dds", "texture/tato_concretea.dds", 0 },
		{ "shader/stco_filler_a_tatohouse_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_filler_a_base.dds", "texture/stco_filler_b_bump.dds", "texture/stco_filler_a_detail.dds", 0 },
		{ "shader/stco_tato_dtlbase_a1_adb13.sht", "pixel_program/a_detail_bump_ps20.psh", "texture/stco_tato_dtlbase_a1.dds", "texture/stco_filler_a_bump.dds", "texture/stco_tato_dtldirt.dds", 0 },
	};
	static size_t const districtStart = 17;
	static size_t const extensionStart = districtStart+19;
	static_assert(sizeof(pairs)/sizeof(pairs[0]) == extensionStart+19, "review district boundaries");
	static size_t pairCount()
	{
		static bool const districts = ConfigFile::getKeyBool("NextGen/Materials","masonryDistricts",false);
		static bool const extend = ConfigFile::getKeyBool("NextGen/Materials","masonryDistrictTrim",false);
		return !districts ? districtStart : extend ? sizeof(pairs)/sizeof(pairs[0]) : extensionStart;
	}

	typedef ShaderImplementation::Pass::PixelShader Pixel;
	static Direct3d9_PixelShaderProgramData const *owner(Pixel const *pixel)
	{
		return pixel && pixel->m_program
			? static_cast<Direct3d9_PixelShaderProgramData const *>(pixel->m_program->m_graphicsData)
			: NULL;
	}

	// The high bit belongs to an exact tuple with the verified mip dimensions.
	static unsigned int const reliefBit = 128;
	static_assert(sizeof(pairs)/sizeof(pairs[0]) < reliefBit, "masonry selection overflow");
	static int reliefHeight(Row const &r)
	{
		if (!strcmp(r.name,"shader/thed_patinaroof_trim_asb13.sht")) return 512;
		if (!strcmp(r.name,"shader/thed_overarch_adb13.sht") ||
			!strcmp(r.name,"shader/w2_thed_roofa_tiled_as9.sht")) return 1024;
		return 0;
	}

	// This W26 pass has no MAIN slot. It blends two painted layers
	// and carries authored interior lighting in COLOR0.
	struct Wall { char const *name; char const *map[5]; };
	static Wall const walls[] = {
		{ "shader/w26_stco_cantina_wall_c2d13.sht", { "texture/sand_cantina_interior.dds", "texture/stco_cantina_wall_detlb.dds", "texture/stco_cantina_floor_mask.dds", "texture/stco_cantina_wall_dirt.dds", "texture/sand_cantina_interior_w26n.dds" } },
		{ "shader/w26_stco_cantina_wall_fallback_arch_c2d13.sht", { "texture/stco_cantina_wall_detla.dds", "texture/stco_cantina_wall_detlb.dds", "texture/stco_cantina_wall_dirt.dds", "texture/stco_cantina_wall_dirt_arch.dds", "texture/stco_cantina_wall_detla_w26n.dds" } },
		{ "shader/w26_stco_cantina_wall_fallback_c2d13.sht", { "texture/stco_cantina_wall_detla.dds", "texture/stco_cantina_wall_detlb.dds", "texture/stco_cantina_wall_dirt.dds", "texture/stco_cantina_wall_dirt.dds", "texture/stco_cantina_wall_detla_w26n.dds" } },
		{ "shader/w26_stco_cantina_wall_fallback_strip_c2d13.sht", { "texture/stco_cantina_wall_detla.dds", "texture/stco_cantina_wall_detlb.dds", "texture/stco_cantina_wall_dirt.dds", "texture/stco_cantina_wall_dirt_horiz_strip.dds", "texture/stco_cantina_wall_detla_w26n.dds" } },
	};
	static char const wallProgram[] = "pixel_program/a_2blend_dirt_bump_ps20.psh";
	static unsigned int const firstWall=64;
	static unsigned int const lastWall=firstWall+sizeof(walls)/sizeof(walls[0])-1;
	static_assert(sizeof(pairs)/sizeof(pairs[0]) < firstWall && lastWall < reliefBit,"review wall selectors");
	static bool wallsEnabled()
	{
		static bool const enabled = ConfigFile::getKeyBool("NextGen/Materials","masonryInteriors",false) &&
			ConfigFile::getKeyBool("NextGen/Materials","surfaceMaskFiltering",false);
		return enabled;
	}
	static unsigned char wallIndex(StaticShader const &shader, Pixel const *pixel, char const *name, char const *program)
	{
		if (!wallsEnabled() || _stricmp(program,wallProgram))
			return 0;
		Tag const tags[] = {TAG(D,T,L,A),TAG(D,T,L,B),TAG(M,A,S,K),TAG(D,I,R,T),TAG(N,R,M,L)};
		for (size_t j=0; j<sizeof(walls)/sizeof(walls[0]); ++j)
		{
			Wall const &wall=walls[j];
			if (_stricmp(name,wall.name)) continue;
			unsigned int matched=0;
			for (Pixel::TextureSamplers::const_iterator it=pixel->m_textureSamplers->begin();
				it!=pixel->m_textureSamplers->end(); ++it)
			{
				if (!*it) return 0;
				int const i=(*it)->m_textureIndex;
				if (i<0 || i>=5 || (matched & (1u<<i)) || (*it)->m_textureTag!=tags[i])
					return 0;
				StaticShaderTemplate::TextureData m;
				if (!shader.getTextureData(tags[i],m) ||
					!worldTextureSlot(tags[i],m.texture,m.placeholder,Direct3d9_TextureData::isGlobalTexture(tags[i]),name) ||
					_stricmp(m.texture->getName(),wall.map[i]))
					return 0;
				if (i==4 && (m.texture->getWidth()!=1024 || m.texture->getHeight()!=1024 ||
					m.texture->getMipmapLevelCount()!=11))
					return 0;
				matched |= 1u<<i;
			}
			return matched==31u ? static_cast<unsigned char>(firstWall+j) : 0;
		}
		return 0;
	}

	static unsigned char select(StaticShader const &shader,ShaderImplementation::Pass const &pass)
	{
		Pixel const *pixel = pass.m_pixelShader;
		Direct3d9_PixelShaderProgramData const *data = owner(pixel);
		if (!data || !data->getMasonryShader() || !pixel->m_textureSamplers ||
			pixel->m_maxTextureSampler < 0 || (pixel->m_maxTextureSampler > 2 && pixel->m_maxTextureSampler!=4))
			return 0;
		char const *name = shader.getShaderTemplate().getName().getString();
		char const *program = pixel->m_program->getFileName();
		if (!name || !program)
			return 0;
		if (pixel->m_maxTextureSampler==4)
			return wallIndex(shader,pixel,name,program);
		for (size_t j=0,count=pairCount(); j<count; ++j)
		{
			Row const &r = pairs[j];
			if (_stricmp(name,r.name) || _stricmp(program,r.program))
				continue;
			int const last = r.detail ? 2 : (r.normal ? 1 : 0);
			if (pixel->m_maxTextureSampler != last)
				return 0;
			int const height = data->getReliefShader() ? reliefHeight(r) : 0;
			bool eligible = height != 0;
			char const *expected[3] = {r.base,r.normal,r.detail};
			Tag const tags[3] = {TAG(M,A,I,N), TAG(N,R,M,L), TAG(D,E,T,A)};
			unsigned int matched = 0;
			for (Pixel::TextureSamplers::const_iterator it=pixel->m_textureSamplers->begin();
				it!=pixel->m_textureSamplers->end(); ++it)
			{
				int const slot = (*it)->m_textureIndex;
				if (slot<0 || slot>last) return 0;
				int const i = (r.detailFirst && slot) ? 3-slot : slot;
				if (i<0 || i>last || (matched & (1u<<i)) || (*it)->m_textureTag!=tags[i])
					return 0;
				StaticShaderTemplate::TextureData map;
				if (!shader.getTextureData(tags[i],map) ||
					!worldTextureSlot(tags[i],map.texture,map.placeholder,Direct3d9_TextureData::isGlobalTexture(tags[i]),name) ||
					_stricmp(map.texture->getName(),expected[i]))
					return 0;
				// The companion samples the relief map three 1024-wide texels
				// apart. Lower tiers and unmatched replacements keep ordinary shading.
				if (j>=districtStart && i==1 && (map.texture->getWidth()!=1024 ||
					map.texture->getHeight()!=1024 || map.texture->getMipmapLevelCount()!=11))
					return 0;
				if (eligible && (map.texture->getWidth()!=1024 || map.texture->getHeight()!=height ||
					map.texture->getMipmapLevelCount()!=11))
					eligible=false;
				matched |= 1u<<i;
			}
			return matched == ((1u<<(last+1))-1u) ? static_cast<unsigned char>((j+1) | (eligible ? reliefBit : 0u)) : 0;
		}
		return 0;
	}

	// Render-thread-only like ms_active. Never retain a PS pointer across
	// passes. The next program owns its own ordinary shader, including NULL
	// for fixed function. The implementation cache can skip that restore.
	static bool active = false;
	static IDirect3DPixelShader9 *taggedShader(Direct3d9_PixelShaderProgramData const *data,unsigned int index)
	{
#ifndef FFP
		// Row 6 is the verified 1024-square overarch only. Re-evaluate the
		// slice for every bind, even when both implementation caches hit.
		if (index==6 && data->getLedgeShader() && direct3d9LedgeSlice())
			return data->getLedgeShader();
#else
		(void)index;
#endif
		return data->getReliefShader();
	}

	// Use a disjoint value in the existing companion selector. This path
	// never indexes the masonry table or uses its high-bit relief tag.
	static unsigned char const treeIndex44=127;
	static_assert(lastWall<treeIndex44 && treeIndex44<reliefBit,"tree selector collision");
	static bool treeProgram44(Pixel const *pixel,Direct3d9_PixelShaderProgramData const *data)
	{
		return data && data->getPixelShader() && data->getMasonryShader() &&
			data->getPixelShader()!=data->getMasonryShader() && pixel && pixel->m_program &&
			pixel->m_program->getFileName() && !_stricmp(pixel->m_program->getFileName(),"pixel_program/a_modulate.psh");
	}

	static bool treeMaterial44(StaticShader const &shader,ShaderImplementation::Pass const &pass,ShaderEffect const *effect)
	{
		Pixel const *pixel=pass.m_pixelShader;
		if (!treeProgram44(pixel,owner(pixel)))
			return false;
		char const *name=shader.getShaderTemplate().getName().getString();
		Tag const mainTag=TAG(M,A,I,N);
		uint8 reference=0;
		if (!name || _stricmp(name,"shader/radl_decd_mkpod_spr.sht") ||
			shader.getNumberOfPasses()!=1 || !effect || !effect->getName() ||
			_stricmp(effect->getName(),"effect/e_radialflora.eft") ||
			!pass.m_vertexShader || !pass.m_vertexShader->getFilename() ||
			_stricmp(pass.m_vertexShader->getFilename(),"vertex_program/a_colorvertex.vsh") ||
			!pass.m_zEnable || pass.m_zWrite || pass.m_zCompare!=ShaderImplementation::Pass::C_LessOrEqual ||
			!pass.m_alphaTestEnable || pass.m_alphaTestFunction!=ShaderImplementation::Pass::C_Greater ||
			pass.m_alphaTestReferenceValueTag!=mainTag || !shader.getAlphaTestReferenceValue(mainTag,reference) || reference!=1 ||
			!pass.m_alphaBlendEnable || pass.m_alphaBlendOperation!=ShaderImplementation::Pass::BO_Add ||
			pass.m_alphaBlendSource!=ShaderImplementation::Pass::B_SourceAlpha ||
			pass.m_alphaBlendDestination!=ShaderImplementation::Pass::B_InverseSourceAlpha ||
			!pixel->m_textureSamplers || pixel->m_textureSamplers->size()!=1 || pixel->m_maxTextureSampler!=0)
			return false;
		Pixel::TextureSamplers::const_iterator it=pixel->m_textureSamplers->begin();
		if (!*it || (*it)->m_textureIndex!=0 || (*it)->m_textureTag!=mainTag)
			return false;
		StaticShaderTemplate::TextureData map;
		return shader.getTextureData(mainTag,map) &&
			worldTextureSlot(mainTag,map.texture,map.placeholder,Direct3d9_TextureData::isGlobalTexture(mainTag),name) &&
			!_stricmp(map.texture->getName(),"texture/decd_mkpod_spr.dds") &&
			map.texture->getWidth()==1024 && map.texture->getHeight()==1024 && map.texture->getMipmapLevelCount()==11;
	}

	static void bindTree44(Pixel const *pixel,Direct3d9_PixelShaderProgramData const *data)
	{
		static bool const configured=ConfigFile::getKeyInt("NextGen/Materials","farTreeCoverage",0)==1;
		active=configured && treeProgram44(pixel,data);
		IDirect3DPixelShader9 *chosen=active ? data->getMasonryShader() : (data ? data->getPixelShader() : NULL);
		Direct3d9_StateCache::setPixelShader(chosen);
	}

	static void bind(Pixel const *pixel,unsigned char index)
	{
		Direct3d9_PixelShaderProgramData const *data = owner(pixel);
		if (index==treeIndex44)
		{
			bindTree44(pixel,data);
			return;
		}
		if (index>=firstWall && index<=lastWall)
		{
			active = data && wallsEnabled() && data->getPixelShader() && data->getMasonryShader() &&
				pixel->m_program->getFileName() && !_stricmp(pixel->m_program->getFileName(),wallProgram);
			Direct3d9_StateCache::setPixelShader(active ? data->getMasonryShader() : (data ? data->getPixelShader() : NULL));
			static bool const traceWalls=ConfigFile::getKeyBool("NextGen/Materials","materialTrace",false);
			static bool seenWall[sizeof(walls)/sizeof(walls[0])] = {};
			if (active && traceWalls && !seenWall[index-firstWall])
			{
				Wall const &w=walls[index-firstWall];
				FILE *f=fopen("material.log","a");
				if (f)
				{
					fprintf(f,"interior-pass %s %s %s %s %s %s %s\n",w.name,wallProgram,w.map[0],w.map[1],w.map[2],w.map[3],w.map[4]);
					fclose(f);
					seenWall[index-firstWall]=true;
				}
			}
			return;
		}
		bool const tagged = (index & reliefBit) != 0;
		index = static_cast<unsigned char>(index & (reliefBit-1));
		bool const exact = data && index && index<=pairCount() &&
			data->getPixelShader() && data->getMasonryShader() && pixel->m_program->getFileName() &&
			!_stricmp(pixel->m_program->getFileName(),pairs[index-1].program);
		active = exact;
		bool const detailed = exact && tagged && reliefHeight(pairs[index-1])!=0 && data->getReliefShader();
		Direct3d9_StateCache::setPixelShader(detailed ? taggedShader(data,index) :
			exact ? data->getMasonryShader() : (data ? data->getPixelShader() : NULL));
		static bool const trace = ConfigFile::getKeyBool("NextGen/Materials","materialTrace",false);
		static bool seen[sizeof(pairs)/sizeof(pairs[0])] = {};
		if (!trace || !exact || seen[index-1])
			return;
		seen[index-1] = true;
		Row const &r = pairs[index-1];
		FILE *out = fopen("material.log","a");
		if (out)
		{
			if (detailed) fprintf(out,"relief-pass %s %s %s %s %s\n",r.name,r.program,r.base,r.normal,r.detail ? r.detail : "-");
			if (!r.normal) fprintf(out,"bulb-pass %s %s %s\n",r.name,r.program,r.base);
			else fprintf(out,"masonry-pass %s %s %s %s %s\n",r.name,r.program,r.base,r.normal,r.detail ? r.detail : "-");
			fclose(out);
		}
	}
}

#if defined(VSPS) && !defined(FFP)
// Render-thread diagnostics only. Each pre-apply candidate is either consumed
// by one accepted draw or cancelled when the next pass or frame begins.
namespace MasonryAudit
{
	using namespace Masonry;
	static_assert(lastWall==67 && districtStart==17 && extensionStart==36 && sizeof(pairs)/sizeof(pairs[0])==55,"review audit index");
	bool readPS(IDirect3DPixelShader9 *,unsigned &);
	bool readVS(IDirect3DVertexShader9 *,unsigned &);
	bool pending=false;
	static bool linked=false;
	static int stamp=-1, selectedPass, remaining;
	static unsigned row, serial[68], due[68];
	static unsigned picked, n, maps, tags;
	static char const *name, *path, *expected[5];
	static size_t identities[5], intended;
	static bool fresh=true, freshCarved=true, carved=false;
	// Separate probe bank preserves the original 23-row schedule when off.
	static bool trimBank()
	{
		static bool const trim=ConfigFile::getKeyBool("NextGen/Materials","masonryTrimTrace",false);
		return trim;
	}
	static int remainingCarved=0;
	static Tag slot(unsigned i)
	{
		static Tag const main[] = {TAG(M,A,I,N),TAG(N,R,M,L),TAG(D,E,T,A)};
		static Tag const wall[] = {TAG(D,T,L,A),TAG(D,T,L,B),TAG(M,A,S,K),TAG(D,I,R,T),TAG(N,R,M,L)};
		return n==5 ? wall[i] : main[i];
	}

	void begin(StaticShader const &shader, int pass, int frame, bool mirror)
	{
		pending=linked=false;
		if (mirror || frame<0 || pass<0 || frame%29) return;
		if (stamp!=frame)
		{
			stamp=frame;
			remaining=3; remainingCarved=5;
		}
		static bool const traceCarved=ConfigFile::getKeyBool("NextGen/Materials","masonryCarvedTrace",false);
		static bool const traceDistricts=ConfigFile::getKeyBool("NextGen/Materials","masonryDrawTrace",false);
		bool const sampleCarved=traceCarved && remainingCarved;
		bool const sampleOthers=traceDistricts && remaining;
		if (!sampleCarved && !sampleOthers) return;
		char const *s=shader.getShaderTemplate().getName().getString();
		if (!s || !*s) return;
		row=0;
		bool const trim=trimBank();
		size_t const last=trim ? sizeof(pairs)/sizeof(pairs[0]) : extensionStart;
		for (size_t j=sampleCarved?0:districtStart; j<(sampleOthers ? last : districtStart); ++j)
		{
			Row const &r=pairs[j];
			if (trim && j>=districtStart && j<extensionStart) continue;
			if (j<districtStart && j!=5 && j!=6 && j!=14) continue;
			if (_stricmp(s,r.name)) continue;
			row=static_cast<unsigned>(j+1);
			name=r.name;
			path=r.program;
			n=r.detail ? 3 : 2;
			expected[0]=r.base;
			expected[1]=r.normal;
			expected[2]=r.detail;
			break;
		}
		if (!row && sampleOthers && !trim)
		{
			for (size_t j=0; j<sizeof(walls)/sizeof(walls[0]); ++j)
			{
				if (_stricmp(s,walls[j].name)) continue;
				row=firstWall+static_cast<unsigned>(j);
				name=walls[j].name;
				path=wallProgram;
				n=5;
				for (unsigned i=0; i<n; ++i) expected[i]=walls[j].map[i];
				break;
			}
		}
		if (!row) return;
		carved=row<=districtStart;
		if (row!=6 && (serial[row]>=64 || static_cast<unsigned>(frame)<due[row])) return;
		maps=tags=0;
		picked=0;
		intended=0;
		selectedPass=pass;
		for (unsigned i=0; i<n; ++i)
		{
			identities[i]=0;
			StaticShaderTemplate::TextureData data;
			Tag const t=slot(i);
			if (!shader.getTextureData(t,data) || !data.texture || data.placeholder ||
				Direct3d9_TextureData::isGlobalTexture(t)) continue;
			char const *texturePath=data.texture->getName();
			if (!texturePath || _stricmp(texturePath,expected[i])) continue;
			Direct3d9_TextureData const *gpu=static_cast<Direct3d9_TextureData const *>(data.texture->getGraphicsData());
			if (!gpu || !gpu->getBaseTexture()) continue;
			identities[i]=reinterpret_cast<size_t>(gpu->getBaseTexture());
			maps|=1u<<i;
		}
		pending=true;
	}

	void applied(Pixel const *pixel, unsigned char choice, int pass)
	{
		picked=choice;
		Direct3d9_PixelShaderProgramData const *data=owner(pixel);
		if (pass!=selectedPass || !data || !pixel->m_textureSamplers ||
			!pixel->m_program->getFileName() || _stricmp(path,pixel->m_program->getFileName()) ||
			pixel->m_maxTextureSampler!=static_cast<int>(n)-1) return;
		for (Pixel::TextureSamplers::const_iterator it=pixel->m_textureSamplers->begin();
			it!=pixel->m_textureSamplers->end(); ++it)
		{
			if (!*it) return;
			unsigned i=static_cast<unsigned>((*it)->m_textureIndex);
			if (i>=n || (tags&(1u<<i)) || (*it)->m_textureTag!=slot(i)) return;
			tags|=1u<<i;
		}
		if (choice && choice!=row && !(carved && choice==(row|reliefBit))) return;
		intended=reinterpret_cast<size_t>((choice & reliefBit) ? taggedShader(data,row) :
			choice ? data->getMasonryShader() : data->getPixelShader());
		linked=intended && tags==((1u<<n)-1u);
	}

	void draw(IDirect3DDevice9 *device,int frame,bool mirror,HRESULT result,unsigned route,unsigned count,unsigned vertices,unsigned primitiveType)
	{
		pending=false;
		if (mirror || frame!=stamp || result!=D3D_OK || !device || !count) return;
		int &limit=carved ? remainingCarved : remaining;
		unsigned bucket=row;
		if (row==6 && route==1 && primitiveType==D3DPT_TRIANGLELIST)
		{
			if (vertices==1490u && count==1818u) bucket=62;
			if (vertices==2683u && count==2202u) bucket=63;
		}
		if (!limit || serial[bucket]>=64 || static_cast<unsigned>(frame)<due[bucket]) return;
		--limit;
		due[bucket]=static_cast<unsigned>(frame)+8u*29u;
		++serial[bucket];
		unsigned bound=0, psHash=0, vsHash=0, proof=linked ? 1u : 0u;
		IDirect3DPixelShader9 *ps=NULL;
		IDirect3DVertexShader9 *vs=NULL;
		if (device->GetPixelShader(&ps)==S_OK && ps)
		{
			if (reinterpret_cast<size_t>(ps)==intended) proof|=2u;
			if (readPS(ps,psHash)) proof|=4u;
		}
		if (device->GetVertexShader(&vs)==S_OK && vs && readVS(vs,vsHash)) proof|=8u;
		if (ps) ps->Release();
		if (vs) vs->Release();
		for (unsigned i=0; i<n; ++i)
		{
			IDirect3DBaseTexture9 *actual=NULL;
			if (device->GetTexture(i,&actual)==S_OK && actual && reinterpret_cast<size_t>(actual)==identities[i])
				bound|=1u<<i;
			if (actual) actual->Release();
		}
		bool &clear=carved ? freshCarved : fresh;
		FILE *log=fopen(carved ? "carved-draw.tsv" : trimBank() ? "trim-draw.tsv" : "masonry-draw.tsv",clear ? "w" : "a");
		if (!log) return;
		clear=false;
		fprintf(log,"%d\t%u\t%d\t%u\t%u\t%u\t%u\t%u\t%u\t%u\t%u\t%u\t%u\t%08x\t%08x\t%s\t%s",
			frame,static_cast<unsigned>(GetTickCount()),selectedPass,route,count,row,serial[bucket],
			picked,n,tags,maps,bound,proof,vsHash,psHash,name,path);
		for (unsigned i=0; i<n; ++i) fprintf(log,"\t%s",expected[i]);
		if (carved) fprintf(log,"\t%u\t%u\t%u",vertices,primitiveType,bucket);
		fputc('\n',log);
		fclose(log);
	}
}
#endif

namespace LeafTransmission
{
	// Exact W2 template and sampler pairs recorded in the isolated Rori lab.
	// A foliage-looking name alone cannot opt in sheets, sprites or weapons.
	struct Pair { char const * name; char const * base; char const * normal; char const * program; };
	static Pair const pairs[] = {
		{ "shader/w2a_core_razorgrass_field_ap10_pb_t1.sht", "texture/core_razorgrass_field.dds", "texture/core_razorgrass_field_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_leaves_open2_aa7_ab_t1.sht", "texture/decd_maple_leaves_open2.dds", "texture/decd_maple_leaves_open2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_leaves_open_aa7_ab_t1.sht", "texture/decd_maple_leaves_open.dds", "texture/decd_maple_leaves_open_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_sparse_a1_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_a1_spr.dds", "texture/decd_maple_sparse_a1_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_maple_sparse_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_spr.dds", "texture/decd_maple_sparse_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_mkpod_leaves_aa7_ab_t1.sht", "texture/decd_mkpod_leaves.dds", "texture/decd_mkpod_leaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_windswept_leaf2_aa7_ab_t1.sht", "texture/decd_windswept_leaf2.dds", "texture/decd_windswept_leaf2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_decd_windswept_leaf5_aa7_ab_t1.sht", "texture/decd_windswept_leaf5.dds", "texture/decd_windswept_leaf5_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_flow_aa7_ab_t1.sht", "texture/fern_flow.dds", "texture/fern_flow_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_giantfern_blue_spr_aa7_ab_t1.sht", "texture/fern_giantfern_blue_spr.dds", "texture/fern_giantfern_blue_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_giantleaf_aa7_ab_t1.sht", "texture/fern_giantleaf.dds", "texture/fern_giantleaf_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_fern_giantleaf_ap10_pb_t1.sht", "texture/fern_giantleaf.dds", "texture/fern_giantleaf_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_fern_giantleafblue_aa7_ab_t1.sht", "texture/fern_giantleafblue.dds", "texture/fern_giantleafblue_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_frst_fltg_lillypad_aa7_ab_t1.sht", "texture/frst_fltg_lillypad.dds", "texture/frst_fltg_lillypad_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_nboo_decd_cambylictusleaves_a1_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", "texture/nboo_decd_cambylictusleaves_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_nboo_decd_cambylictusleaves_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves.dds", "texture/nboo_decd_cambylictusleaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_ptch_endr_ferns_a3_ap10_pb_t1.sht", "texture/ptch_endr_ferns_a3.dds", "texture/ptch_endr_ferns_a3_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_ptch_forestgroundleaf_ap10_pb_t1.sht", "texture/ptch_forestgroundleaf.dds", "texture/ptch_forestgroundleaf_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_ptch_kashyyk_fern_bottom_s02_ap10_pb_t1.sht", "texture/ptch_kashyyk_fern_bottom_s02.dds", "texture/ptch_kashyyk_fern_bottom_s02_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_ptch_kashyyk_fern_middle_s02_ap10_pb_t1.sht", "texture/ptch_kashyyk_fern_middle_s02.dds", "texture/ptch_kashyyk_fern_middle_s02_w2n.dds", "pixel_program/a_punchout_bump_ps20.psh" },
		{ "shader/w2a_shrb_blueleaf_bb_aa7_ab_t1.sht", "texture/shrb_blueleaf_bb.dds", "texture/shrb_blueleaf_bb_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_shrb_blueleafa_aa7_ab_t1.sht", "texture/shrb_blueleafa.dds", "texture/shrb_blueleafa_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		{ "shader/w2a_swmp_shor_cattail_sm_spr_aa7_ab_t1.sht", "texture/swmp_shor_cattail_sm_spr.dds", "texture/swmp_shor_cattail_sm_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" },
		// Approved MAIN-only equivalents and the two true reed/cattail meshes.
		{ "shader/core_razorgrass_field_ap10.sht", "texture/core_razorgrass_field.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/decd_maple_leaves_open2_aa7.sht", "texture/decd_maple_leaves_open2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_maple_leaves_open_aa7.sht", "texture/decd_maple_leaves_open.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_maple_sparse_a1_spr_aa7.sht", "texture/decd_maple_sparse_a1_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_maple_sparse_spr_aa7.sht", "texture/decd_maple_sparse_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_mkpod_leaves_aa7.sht", "texture/decd_mkpod_leaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_windswept_leaf2_aa7.sht", "texture/decd_windswept_leaf2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/decd_windswept_leaf5_aa7.sht", "texture/decd_windswept_leaf5.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_flow_aa7.sht", "texture/fern_flow.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_giantfern_blue_spr_aa7.sht", "texture/fern_giantfern_blue_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_giantleaf_aa7.sht", "texture/fern_giantleaf.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/fern_giantleaf_ap10.sht", "texture/fern_giantleaf.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/fern_giantleafblue_aa7.sht", "texture/fern_giantleafblue.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/frst_fltg_lillypad_aa7.sht", "texture/frst_fltg_lillypad.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/nboo_decd_cambylictusleaves_a1_aa7.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/nboo_decd_cambylictusleaves_aa7.sht", "texture/nboo_decd_cambylictusleaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_decd_mkpodtree_l2_aa7.sht", "texture/pak_decd_mkpodtree_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_decd_windswept_l2_aa7.sht", "texture/pak_decd_windswept_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_fern_giantfern_l1_aa7.sht", "texture/pak_fern_giantfern_l1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_fern_groundfern_l1_aa7.sht", "texture/pak_fern_groundfern_l1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/pak_ptch_endr_frst_cluster_a1_l1_ap10.sht", "texture/pak_ptch_endr_frst_cluster_a1_l1.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_endr_ferns_a3_ap10.sht", "texture/ptch_endr_ferns_a3.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_forestgroundleaf_ap10.sht", "texture/ptch_forestgroundleaf.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_kashyyk_fern_bottom_s02_ap10.sht", "texture/ptch_kashyyk_fern_bottom_s02.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/ptch_kashyyk_fern_middle_s02_ap10.sht", "texture/ptch_kashyyk_fern_middle_s02.dds", NULL, "pixel_program/a_punchout_ps20.psh" },
		{ "shader/shrb_blueleaf_bb_aa7.sht", "texture/shrb_blueleaf_bb.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/shrb_blueleafa_aa7.sht", "texture/shrb_blueleafa.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_cluster_spr_aa7.sht", "texture/swmp_shor_cattail_cluster_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_lg_spr_aa7.sht", "texture/swmp_shor_cattail_lg_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_med_spr_aa7.sht", "texture/swmp_shor_cattail_med_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/swmp_shor_cattail_sm_spr_aa7.sht", "texture/swmp_shor_cattail_sm_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" },
		{ "shader/w2_kash_swmp_reeds_as8.sht", "texture/kash_swmp_reeds.dds", "texture/kash_swmp_reeds_w2n.dds", "pixel_program/a_simple_bump_ps20.psh" },
		{ "shader/w2_swmp_shor_cattail_as8.sht", "texture/swmp_shor_cattail.dds", "texture/swmp_shor_cattail_w2n.dds", "pixel_program/a_simple_bump_ps20.psh" },
	};
	// Canopy and branch matches are independent of the legacy leaf table.
	// Preserve the complete non-canopy fallback, including its indices.
	struct Tree { Pair match; int kind; };
	static Tree const trees[] = {
		{ { "shader/decd_dogwoodbranches_a1_aa7.sht", "texture/decd_dogwoodbranches_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_dogwoodbranches_aa7.sht", "texture/decd_dogwoodbranches.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_maple_leaves_open2_aa7.sht", "texture/decd_maple_leaves_open2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_maple_leaves_open_aa7.sht", "texture/decd_maple_leaves_open.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_maple_sparse_a1_spr_aa7.sht", "texture/decd_maple_sparse_a1_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 3 },
		{ { "shader/decd_maple_sparse_spr_aa7.sht", "texture/decd_maple_sparse_spr.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 3 },
		{ { "shader/decd_maplebranches_a1_aa7.sht", "texture/decd_maplebranches_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_maplebranches_aa7.sht", "texture/decd_maplebranches.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_mkpod_branch_aa7.sht", "texture/decd_mkpod_branch.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_mkpod_leaves_aa7.sht", "texture/decd_mkpod_leaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_windswept_branch3_aa7.sht", "texture/decd_windswept_branch3.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_windswept_branch4_aa7.sht", "texture/decd_windswept_branch4.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_windswept_branch5_aa7.sht", "texture/decd_windswept_branch5.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 1 },
		{ { "shader/decd_windswept_leaf2_aa7.sht", "texture/decd_windswept_leaf2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/decd_windswept_leaf5_aa7.sht", "texture/decd_windswept_leaf5.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/nboo_decd_cambylictusleaves_a1_aa7.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/nboo_decd_cambylictusleaves_aa7.sht", "texture/nboo_decd_cambylictusleaves.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 0 },
		{ { "shader/pak_decd_mkpodtree_l2_aa7.sht", "texture/pak_decd_mkpodtree_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 2 },
		{ { "shader/pak_decd_windswept_l2_aa7.sht", "texture/pak_decd_windswept_l2.dds", NULL, "pixel_program/a_alpha_pp_ps20.psh" }, 2 },
		{ { "shader/w2a_decd_dogwoodbranches_a1_aa7_ab_t1.sht", "texture/decd_dogwoodbranches_a1.dds", "texture/decd_dogwoodbranches_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_dogwoodbranches_aa7_ab_t1.sht", "texture/decd_dogwoodbranches.dds", "texture/decd_dogwoodbranches_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_maple_leaves_open2_aa7_ab_t1.sht", "texture/decd_maple_leaves_open2.dds", "texture/decd_maple_leaves_open2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_maple_leaves_open_aa7_ab_t1.sht", "texture/decd_maple_leaves_open.dds", "texture/decd_maple_leaves_open_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_maple_sparse_a1_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_a1_spr.dds", "texture/decd_maple_sparse_a1_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 3 },
		{ { "shader/w2a_decd_maple_sparse_spr_aa7_ab_t1.sht", "texture/decd_maple_sparse_spr.dds", "texture/decd_maple_sparse_spr_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 3 },
		{ { "shader/w2a_decd_maplebranches_a1_aa7_ab_t1.sht", "texture/decd_maplebranches_a1.dds", "texture/decd_maplebranches_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_maplebranches_aa7_ab_t1.sht", "texture/decd_maplebranches.dds", "texture/decd_maplebranches_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_mkpod_branch_aa7_ab_t1.sht", "texture/decd_mkpod_branch.dds", "texture/decd_mkpod_branch_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_mkpod_leaves_aa7_ab_t1.sht", "texture/decd_mkpod_leaves.dds", "texture/decd_mkpod_leaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_windswept_branch3_aa7_ab_t1.sht", "texture/decd_windswept_branch3.dds", "texture/decd_windswept_branch3_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_windswept_branch4_aa7_ab_t1.sht", "texture/decd_windswept_branch4.dds", "texture/decd_windswept_branch4_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_windswept_branch5_aa7_ab_t1.sht", "texture/decd_windswept_branch5.dds", "texture/decd_windswept_branch5_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 1 },
		{ { "shader/w2a_decd_windswept_leaf2_aa7_ab_t1.sht", "texture/decd_windswept_leaf2.dds", "texture/decd_windswept_leaf2_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_decd_windswept_leaf5_aa7_ab_t1.sht", "texture/decd_windswept_leaf5.dds", "texture/decd_windswept_leaf5_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_nboo_decd_cambylictusleaves_a1_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves_a1.dds", "texture/nboo_decd_cambylictusleaves_a1_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
		{ { "shader/w2a_nboo_decd_cambylictusleaves_aa7_ab_t1.sht", "texture/nboo_decd_cambylictusleaves.dds", "texture/nboo_decd_cambylictusleaves_w2n.dds", "pixel_program/a_alpha_bump_ps20.psh" }, 0 },
	};
	enum { treeFirst = 128 };
	static_assert(sizeof(trees)/sizeof(trees[0]) <= 128 && sizeof(pairs)/sizeof(pairs[0]) < treeFirst, "leaf index capacity");
	static unsigned char treeIndex(char const *name,char const *base,char const *normal,char const *program)
	{
		if (!name || !base || !program)
			return 0;
		for (size_t i=0; i<sizeof(trees)/sizeof(trees[0]); ++i)
		{
			Pair const &p = trees[i].match;
			if (!_stricmp(name,p.name) && !_stricmp(base,p.base) &&
				((!normal && !p.normal) || (normal && p.normal && !_stricmp(normal,p.normal))) &&
				!_stricmp(program,p.program))
				return static_cast<unsigned char>(i+treeFirst);
		}
		return 0;
	}
	static unsigned char classify(char const *name,char const *base,char const *normal,char const *program)
	{
		if (!name || !base || !program)
			return 0;
		for (size_t i=0; i<sizeof(pairs)/sizeof(pairs[0]); ++i)
			if (!_stricmp(name,pairs[i].name) && !_stricmp(base,pairs[i].base) &&
				((!normal && !pairs[i].normal) || (normal && pairs[i].normal && !_stricmp(normal,pairs[i].normal))) && !_stricmp(program,pairs[i].program))
				return static_cast<unsigned char>(i+1);
		return 0;
	}

	static unsigned char select(StaticShader const &shader, ShaderImplementation::Pass const &pass)
	{
		static bool const enabled = ConfigFile::getKeyBool("NextGen/Materials","leafTransmission",false);
		ShaderImplementation::Pass::PixelShader const *pixel = pass.m_pixelShader;
		if (!enabled || !pixel || !pixel->m_textureSamplers ||
			(pixel->m_maxTextureSampler!=1 && pixel->m_maxTextureSampler!=0) ||
			pixel->m_textureSamplers->size()!=static_cast<size_t>(pixel->m_maxTextureSampler+1) || !direct3d9LeafActive(pixel->m_program))
			return 0;
		char const *name = shader.getShaderTemplate().getName().getString();
		char const *maps[2] = {0,0};
		typedef ShaderImplementation::Pass::PixelShader::TextureSamplers Bindings;
		for (Bindings::const_iterator k=pixel->m_textureSamplers->begin(); k!=pixel->m_textureSamplers->end(); ++k)
		{
			int const index = (*k)->m_textureIndex;
			Tag const tag = (*k)->m_textureTag;
			StaticShaderTemplate::TextureData data;
			if (index<0 || index>pixel->m_maxTextureSampler || maps[index] || tag!=(index ? TAG(N,R,M,L) : TAG(M,A,I,N)) ||
				!shader.getTextureData(tag,data) || !worldTextureSlot(tag,data.texture,data.placeholder,
					Direct3d9_TextureData::isGlobalTexture(tag),name))
				return 0;
			maps[index] = data.texture->getName();
		}
		if (direct3d9CanopyActive(pixel->m_program))
		{
			unsigned char const id = treeIndex(name,maps[0],maps[1],pixel->m_program->getFileName());
			if (id)
				return id;
		}
		return classify(name,maps[0],maps[1],pixel->m_program->getFileName());
	}

	// This follows the existing render-thread-only static-pass cache.
	// Restore the authored color when a pass inherits rather than loading c7.
	static D3DCOLORVALUE prior;
	static bool tagged = false;
	static void beginPass(bool writesMaterial)
	{
		if (tagged && !writesMaterial)
			Direct3d9_StateCache::setPixelShaderConstants(PSCR_materialSpecularColor, &prior, 1);
		tagged = false;
	}
	static void upload(D3DCOLORVALUE const &original, unsigned char index)
	{
		D3DCOLORVALUE value = original;
		if (index)
		{
			prior = original;
			tagged = true;
			if (index >= treeFirst)
			{
				int const kind = trees[index-treeFirst].kind;
				value.r = kind == 1 ? 1.f : 0.f;
				value.g = kind == 2 ? 1.f : 0.f;
				value.b = kind == 3 ? 1.f : 0.f;
				value.a = -38.f;
			}
			else
				value.a = -37.0f;
		}
		Direct3d9_StateCache::setPixelShaderConstants(PSCR_materialSpecularColor, &value, 1);
	}
	static void trace(unsigned char index)
	{
		static bool seen[256] = {};
		static bool const trace = ConfigFile::getKeyBool("NextGen/Materials","materialTrace",false);
		if (!trace || !index || seen[index]) return;
		seen[index] = true;
		Pair const &p = index >= treeFirst ? trees[index-treeFirst].match : pairs[index-1];
		FILE *f = fopen("material.log","a");
		if (f)
		{
			if (index >= treeFirst)
				fprintf(f,"canopy-pass %d %s %s %s %s\n",trees[index-treeFirst].kind,p.name,p.base,p.normal ? p.normal : "-",p.program);
			if (index < treeFirst || classify(p.name,p.base,p.normal,p.program))
				fprintf(f,"leaf-pass %s %s %s %s\n",p.name,p.base,p.normal ? p.normal : "-",p.program);
			fclose(f);
		}
	}
}
#endif

void Direct3d9_StaticShaderData::Pass::construct(const StaticShader &shader, const ShaderImplementation::Pass &pass)
{
#if defined(FFP) && defined(VSPS)
	if (pass.m_vertexShader)
#endif
	{
#if defined(VSPS)
		// pack the requested texture coordinate sets into uint32. Since each texture coordinate set index can only be a value between
		// 0 and 7, we can fit this into 3 bits.  Since D3D9 only supports 8 texture coordinate sets, this requires a total of 24 bits.
		// We process them in reverse order so we can index into the list by right-shifting.
		uint32 textureCoordinateSetKey = 0;
		ShaderImplementation::Pass::VertexShader const & vertexShader = *pass.m_vertexShader;
		Direct3d9_VertexShaderData const * vertexShaderData = safe_cast<Direct3d9_VertexShaderData const *>(vertexShader.m_graphicsData);
		Direct3d9_VertexShaderData::TextureCoordinateSetTags const * textureCoordinateSetTags = vertexShaderData->getTextureCoordinateSetTags();
		if (textureCoordinateSetTags)
		{
			const int numberOfTextureCoordinateSetTags = textureCoordinateSetTags->size();
			DEBUG_FATAL(numberOfTextureCoordinateSetTags > 8, ("too many texture coordinate sets"));
			for (int i = 0; i < numberOfTextureCoordinateSetTags ; ++i)
			{
				uint8 textureCoordinate = 0;
				if (!shader.getTextureCoordinateSet((*textureCoordinateSetTags)[i], textureCoordinate))
				{
					DEBUG_WARNING(true, ("Missing texture coordinate set tag %s for shader %s, defaulting to 0", ConvertTagToStaticString((*textureCoordinateSetTags)[i]), shader.getShaderTemplate().getName().getString()));
					textureCoordinate = 0;
				}
				
				if (textureCoordinate > 7)
				{
					DEBUG_WARNING(true, ("shader [%s]: texture coordinate out of range 0/%d/7, resetting to 0", shader.getName() ? shader.getName() : "<NULL shader name>", static_cast<int>(textureCoordinate)));
					textureCoordinate = 0;
				}

				textureCoordinateSetKey = textureCoordinateSetKey | (textureCoordinate << (i * 3));
			}
		}

#if PRODUCTION == 0
		m_textureCoordinateSetKey = textureCoordinateSetKey;
		m_vertexShader = pass.m_vertexShader;
#else
		m_vertexShader = vertexShaderData->getVertexShader(textureCoordinateSetKey);
#endif

#endif
	}
#if defined(FFP) && defined(VSPS)
	else
	{
		m_vertexShader = false;
	}
#endif

	if (pass.m_materialTag)
	{
		Material material;
		const bool result = shader.getMaterial(pass.m_materialTag, material);
		if (result)
		{
			m_material.material.Ambient.r  = material.getAmbientColor().r;
			m_material.material.Ambient.g  = material.getAmbientColor().g;
			m_material.material.Ambient.b  = material.getAmbientColor().b;
			m_material.material.Ambient.a  = material.getAmbientColor().a;

			m_material.material.Diffuse.r  = material.getDiffuseColor().r;
			m_material.material.Diffuse.g  = material.getDiffuseColor().g;
			m_material.material.Diffuse.b  = material.getDiffuseColor().b;
			m_material.material.Diffuse.a  = material.getDiffuseColor().a;

			m_material.material.Emissive.r = material.getEmissiveColor().r;
			m_material.material.Emissive.g = material.getEmissiveColor().g;
			m_material.material.Emissive.b = material.getEmissiveColor().b;
			m_material.material.Emissive.a = material.getEmissiveColor().a;

			m_material.material.Specular.r = material.getSpecularColor().r;
			m_material.material.Specular.g = material.getSpecularColor().g;
			m_material.material.Specular.b = material.getSpecularColor().b;
			m_material.material.Specular.a = material.getSpecularColor().a;

			m_material.material.Power      = material.getSpecularPower();
			m_material.pad1                = 0.0f;
			m_material.pad2                = 0.0f;
			m_material.pad3                = 0.0f;
		}
		else
		{
			DEBUG_WARNING(true, ("Could not find material tag %s in shader %s", ConvertTagToStaticString(pass.m_materialTag), shader.getName()));
			m_material.material.Ambient.r  = 1.0;
			m_material.material.Ambient.g  = 1.0;
			m_material.material.Ambient.b  = 1.0;
			m_material.material.Ambient.a  = 1.0;

			m_material.material.Diffuse.r  = 1.0;
			m_material.material.Diffuse.g  = 1.0;
			m_material.material.Diffuse.b  = 1.0;
			m_material.material.Diffuse.a  = 1.0;

			m_material.material.Emissive.r = 0.0;
			m_material.material.Emissive.g = 0.0;
			m_material.material.Emissive.b = 0.0;
			m_material.material.Emissive.a = 1.0;

			m_material.material.Specular.r = 0.0;
			m_material.material.Specular.g = 0.0;
			m_material.material.Specular.b = 0.0;
			m_material.material.Specular.a = 1.0;

			m_material.material.Power      = 0.0;
			m_material.pad1                = 0.0f;
			m_material.pad2                = 0.0f;
			m_material.pad3                = 0.0f;
		}

		m_materialValid       = true;
	}
	else
		m_materialValid = false;

	#ifdef VSPS
	m_leafIndex = m_materialValid ? LeafTransmission::select(shader,pass) : 0;
	m_masonryIndex = m_materialValid ? Masonry::select(shader,pass) : 0;
	if (!m_masonryIndex && Masonry::treeMaterial44(shader,pass,shader.getStaticShaderTemplate().m_effect))
		m_masonryIndex = Masonry::treeIndex44;
#endif
	m_textureFactorValid = false;
	if (pass.m_textureFactorTag)
	{
		uint32 textureFactor = 0;
		const bool result = shader.getTextureFactor(pass.m_textureFactorTag, textureFactor);
		if (result)
		{
			m_textureFactorValid = true;

#ifdef FFP
			m_textureFactor = textureFactor;
#endif

#ifdef VSPS
			m_textureFactorData[0].r = static_cast<float>((textureFactor >> 16) & 0xff) / 255.0f;
			m_textureFactorData[0].g = static_cast<float>((textureFactor >>  8) & 0xff) / 255.0f;
			m_textureFactorData[0].b = static_cast<float>((textureFactor >>  0) & 0xff) / 255.0f;
			m_textureFactorData[0].a = static_cast<float>((textureFactor >> 24) & 0xff) / 255.0f;
#endif
		}
		else
			DEBUG_WARNING(true, ("Could not find texture factor %s in %s", ConvertTagToStaticString(pass.m_textureFactorTag), shader.getShaderTemplate().getName().getString()));
	}
	if (pass.m_textureFactorTag2)
	{
#if defined(FFP) && defined(VSPS)
		WARNING(!m_vertexShader, ("Shader has textureFactor2 but uses FFP"));
#endif
		WARNING(!pass.m_textureFactorTag, ("Shader has textureFactor2 but no textureFactor"));

#ifdef VSPS

		uint32 textureFactor2 = 0;
		const bool result = shader.getTextureFactor(pass.m_textureFactorTag2, textureFactor2);
		if (result)
		{
			m_textureFactorValid = true;

			m_textureFactorData[1].r = static_cast<float>((textureFactor2 >> 16) & 0xff) / 255.0f;
			m_textureFactorData[1].g = static_cast<float>((textureFactor2 >>  8) & 0xff) / 255.0f;
			m_textureFactorData[1].b = static_cast<float>((textureFactor2 >>  0) & 0xff) / 255.0f;
			m_textureFactorData[1].a = static_cast<float>((textureFactor2 >> 24) & 0xff) / 255.0f;
		}
		else
			DEBUG_WARNING(true, ("Could not find texture factor %s in %s", ConvertTagToStaticString(pass.m_textureFactorTag), shader.getShaderTemplate().getName().getString()));
#endif
	}

	if (pass.m_textureScrollTag)
	{
		StaticShaderTemplate::TextureScroll textureScroll;
		if (shader.getTextureScroll(pass.m_textureScrollTag, textureScroll))
		{
			m_textureScrollValid = true;
			m_textureScroll[0] = textureScroll.u1;
			m_textureScroll[1] = textureScroll.v1;
			m_textureScroll[2] = textureScroll.u2;
			m_textureScroll[3] = textureScroll.v2;
		}
		else
		{
			DEBUG_WARNING(true, ("Could not find texture scroll tag %s for shader %s", ConvertTagToStaticString(pass.m_textureScrollTag), shader.getName()));
			m_textureScrollValid = true;
			m_textureScroll[0] = 0.0f;
			m_textureScroll[1] = 0.0f;
			m_textureScroll[2] = 0.0f;
			m_textureScroll[3] = 0.0f;
		}
	}
	else
	{
#ifdef _DEBUG
		m_textureScrollValid = false;
		m_textureScroll[0] = 0.0f;
		m_textureScroll[1] = 0.0f;
		m_textureScroll[2] = 0.0f;
		m_textureScroll[3] = 0.0f;
#endif

		m_textureScrollValid = false;
	}

	if (pass.m_alphaTestEnable)
	{
		m_alphaTestReferenceValueValid = true;
		if (pass.m_alphaTestReferenceValueTag == TAG_A255)
			m_alphaTestReferenceValue = 255;
		else
			if (pass.m_alphaTestReferenceValueTag == TAG_A128)
				m_alphaTestReferenceValue = 128;
			else
				if (pass.m_alphaTestReferenceValueTag == TAG_A001)
					m_alphaTestReferenceValue = 1;
				else
					if (pass.m_alphaTestReferenceValueTag == TAG_A000)
						m_alphaTestReferenceValue = 0;
					else
						if (!shader.getAlphaTestReferenceValue(pass.m_alphaTestReferenceValueTag, m_alphaTestReferenceValue))
						{
							// @todo @e3hack put this back in
							DEBUG_WARNING(true, ("Could not find alpha reference value %s for shader %s, defaulting to 1", ConvertTagToStaticString(pass.m_alphaTestReferenceValueTag), shader.getName()));
							m_alphaTestReferenceValue = 1;
						}
	}
	else
		m_alphaTestReferenceValueValid = false;

	if (pass.m_stencilEnable)
	{
		const bool result = shader.getStencilReferenceValue(pass.m_stencilReferenceValueTag, m_stencilReferenceValue);
		if (result)
			m_stencilReferenceValueValid = true;
		else
			DEBUG_WARNING(true, ("Could not find stencil reference value"));
	}
	else
		m_stencilReferenceValueValid = false;

	m_fullAmbient = shader.containsPrecalculatedVertexLighting();
	m_fogMode = pass.m_fogMode;

#if defined(FFP) && defined(VSPS)
	if (pass.m_pixelShader)
#endif
	{
#ifdef VSPS
		// construct the shared data for each texture texture sample ("stage")
		// not all source texture stages have to exist, but we'll create all the destination "stages" so that the rendering code can be more simple.
		m_stage.resize(pass.m_pixelShader->m_maxTextureSampler + 1);
		ShaderImplementation::Pass::PixelShader::TextureSamplers::const_iterator end = pass.m_pixelShader->m_textureSamplers->end();
		for (ShaderImplementation::Pass::PixelShader::TextureSamplers::const_iterator i = pass.m_pixelShader->m_textureSamplers->begin(); i != end; ++i)
			m_stage[(*i)->m_textureIndex].construct(shader, **i);
#endif
	}
#if defined(FFP) && defined(VSPS)
	else
#endif
	{
#if FFP
		m_stage.resize(pass.m_stage->size());
		ShaderImplementation::Pass::Stages::const_iterator j = pass.m_stage->begin();
		const Stages::iterator end = m_stage.end();
		for (Stages::iterator i = m_stage.begin(); i != end; ++i, ++j)
			i->construct(shader, pass, **j);
#endif
	}
}

// ----------------------------------------------------------------------

bool Direct3d9_StaticShaderData::Pass::getTextureSortKey(int &value) const
{
	Stages::const_iterator end = m_stage.end();
	for (Stages::const_iterator i = m_stage.begin(); i != end; ++i)
		if (i->getTextureSortKey(value))
			return true;

	return false;
}

// ----------------------------------------------------------------------

bool Direct3d9_StaticShaderData::Pass::apply() const
{
#ifdef FFP
	IDirect3DDevice9  *device = Direct3d9::getDevice();
#endif

#ifdef VSPS
#if PRODUCTION == 0
	IDirect3DVertexShader9 * vertexShader = m_vertexShader == 0 ?
		0 : static_cast<Direct3d9_VertexShaderData const *>(m_vertexShader->m_graphicsData)->getVertexShader(m_textureCoordinateSetKey);
	Direct3d9_StateCache::setVertexShader(vertexShader);
#else
	Direct3d9_StateCache::setVertexShader(m_vertexShader);
#endif
#endif
#ifdef VSPS
	LeafTransmission::beginPass(m_materialValid);
#endif
	if (m_materialValid)
	{
#ifdef _DEBUG
		if (ms_useDefaultMaterial)
		{
#ifdef FFP
			const HRESULT hresult = device->SetMaterial(&ms_defaultMaterial.material);
			FATAL_DX_HR("SetMaterial failed %s", hresult);
#endif

#ifdef VSPS
			DEBUG_FATAL(sizeof(m_material) != sizeof(float) * 4 * 5, ("PaddedMaterial size is wrong %d/%d", sizeof(m_material), sizeof(float) * 4 * 5));
			Direct3d9_StateCache::setVertexShaderConstants(VSCR_material, &ms_defaultMaterial, 5);
			Direct3d9_StateCache::setPixelShaderConstants(PSCR_materialSpecularColor, &ms_defaultMaterial.material.Specular, 1);
			Direct3d9_StateCache::setSpecularPower(ms_defaultMaterial.material.Power);
#endif
		}
		else
#endif
		{
#ifdef FFP
			const HRESULT hresult = device->SetMaterial(&m_material.material);
			FATAL_DX_HR("SetMaterial failed %s", hresult);
#endif

#ifdef VSPS
			DEBUG_FATAL(sizeof(m_material) != sizeof(float) * 4 * 5, ("PaddedMaterial size is wrong %d/%d", sizeof(m_material), sizeof(float) * 4 * 5));
			Direct3d9_StateCache::setVertexShaderConstants(VSCR_material, &m_material, 5);
			LeafTransmission::upload(m_material.material.Specular,m_leafIndex);
			if (m_leafIndex)
				LeafTransmission::trace(m_leafIndex);
			Direct3d9_StateCache::setSpecularPower(m_material.material.Power);
#endif
		}

#ifdef _DEBUG
		Direct3d9_Metrics::setMaterialCalls += 1;
#endif
	}
#if DEBUG_LEVEL == DEBUG_LEVEL_DEBUG
	else
	{
#ifdef FFP
		const HRESULT hresult = device->SetMaterial(&ms_debugMaterial.material);
		FATAL_DX_HR("SetMaterial failed %s", hresult);
#endif

#ifdef VSPS
		DEBUG_FATAL(sizeof(m_material) != sizeof(float) * 4 * 5, ("PaddedMaterial size is wrong %d/%d", sizeof(m_material), sizeof(float) * 4 * 5));
		Direct3d9_StateCache::setVertexShaderConstants(VSCR_material, &ms_debugMaterial, 5);
		Direct3d9_StateCache::setPixelShaderConstants(PSCR_materialSpecularColor, &ms_debugMaterial.material.Specular, 1);
		Direct3d9_StateCache::setSpecularPower(ms_debugMaterial.material.Power);
#endif
	}
#endif

	if (m_textureFactorValid)
	{
#ifdef FFP
		Direct3d9_StateCache::setRenderState(D3DRS_TEXTUREFACTOR, m_textureFactor);
#endif
#ifdef VSPS
		Direct3d9_StateCache::setVertexShaderConstants(VSCR_textureFactor, &m_textureFactorData, 2);
		Direct3d9_StateCache::setPixelShaderConstants(PSCR_textureFactor, &m_textureFactorData, 2);
#endif
	}
#if DEBUG_LEVEL == DEBUG_LEVEL_DEBUG
	else
	{
#ifdef FFP
		Direct3d9_StateCache::setRenderState(D3DRS_TEXTUREFACTOR, static_cast<DWORD>(0xffff00ff));
#endif
#ifdef VSPS
		Direct3d9_StateCache::setVertexShaderConstants(VSCR_textureFactor, &ms_debugTextureFactorData, 2);
		Direct3d9_StateCache::setPixelShaderConstants(PSCR_textureFactor, &ms_debugTextureFactorData, 2);
#endif
	}
#endif

	if (m_textureScrollValid)
	{
#ifdef VSPS
		float scroll[4];
		float const currentTime = Direct3d9::getCurrentTime();
		double junk;
		scroll[0] = static_cast<float>(modf(m_textureScroll[0] * currentTime, &junk));
		scroll[1] = static_cast<float>(modf(m_textureScroll[1] * currentTime, &junk));
		scroll[2] = static_cast<float>(modf(m_textureScroll[2] * currentTime, &junk));
		scroll[3] = static_cast<float>(modf(m_textureScroll[3] * currentTime, &junk));
		Direct3d9_StateCache::setVertexShaderConstants(VSCR_textureScroll, scroll, 1);
#endif
	}

	if (m_alphaTestReferenceValueValid)
		Direct3d9::setAlphaTestReferenceValue(m_alphaTestReferenceValue);

	if (m_stencilReferenceValueValid)
		Direct3d9_StateCache::setRenderState(D3DRS_STENCILREF, m_stencilReferenceValue);

	switch (m_fogMode)
	{
		case ShaderImplementation::Pass::FM_Normal:
 			Direct3d9_StateCache::setRenderState(D3DRS_FOGCOLOR, Direct3d9::getFogColor());
			break;

		case ShaderImplementation::Pass::FM_Black:
 			Direct3d9_StateCache::setRenderState(D3DRS_FOGCOLOR, 0);
			break;

		case ShaderImplementation::Pass::FM_White:
 			Direct3d9_StateCache::setRenderState(D3DRS_FOGCOLOR, static_cast<DWORD>(0xffffffff));
			break;

		default:
			DEBUG_FATAL(true, ("Unknown fog mode"));
	}

	int stageNumber = 0;
	Stages::const_iterator end = m_stage.end();
	for (Stages::const_iterator i = m_stage.begin(); i != end; ++i, ++stageNumber)
		i->apply(stageNumber);

	Direct3d9_LightManager::setFullAmbientOn(m_fullAmbient);

#if defined(FFP) && defined(VSPS)
	return m_vertexShader != NULL;
#endif
#ifdef FFP
	return false;
#endif
#ifdef VSPS
	return true;
#endif
}

// ======================================================================

#if defined(VSPS) && !defined(FFP)
// Opt in explicitly. Diagnostic selectors have separate configuration and
// no authority over ordinary composition. The caller checks the current tier.
bool Direct3d9_StaticShaderData::wantsTerrainComposition44()
{
	static bool const requested =
		ConfigFile::getKeyBool("NextGen/PostProcessing","waterMirrorTerrainComposition",false) &&
		ConfigFile::getKeyBool("NextGen/PostProcessing","waterMirror",false) &&
		ConfigFile::getKeyBool("ClientTerrain","terrainHexBlend",false) &&
		!ConfigFile::getKeyBool("Direct3d9","usePureDevice",false) &&
		ConfigFile::getKeyInt("NextGen/PostProcessing","waterMirrorTerrain44",0)==0;
	return requested;
}

// Classify on construction and on every material update. Every pass has
// to be complete before the first draw can admit a later layer.
bool Direct3d9_StaticShaderData::completeTerrain44(StaticShader const &shader) const
{
	size_t const count=m_pass.size();
	if ((count!=2 && count!=3) || !m_implementation || !m_implementation->m_pass ||
		m_implementation->m_pass->size()!=count) return false;
	char const *const name=shader.getShaderTemplate().getName().getString();
	if (!name || _stricmp(name,count==2 ? "shader/terrain_dot3_blend1_spec.sht" :
		"shader/terrain_dot3_blend2_spec.sht")) return false;
	char const *const vertex=count==2 ? "vertex_program/terrain_dot3_vs20_blend1_spec.vsh" :
		"vertex_program/terrain_dot3_vs20_blend2_spec.vsh";

	typedef ShaderImplementation::Pass Pass44;
	typedef Pass44::PixelShader Pixel44;
	static Tag const slots[5][5]={
		{TAG(L,V,L,0),TAG(N,R,M,0),TAG(A,L,P,1),TAG(A,U,X,0),0},
		{TAG(L,V,L,1),TAG(N,R,M,1),TAG(A,L,P,1),TAG(A,U,X,1),0},
		{TAG(L,V,L,0),TAG(N,R,M,0),TAG(A,L,P,1),TAG(A,L,P,2),TAG(A,U,X,0)},
		{TAG(L,V,L,1),TAG(N,R,M,1),TAG(A,L,P,1),TAG(A,L,P,2),TAG(A,U,X,1)},
		{TAG(L,V,L,2),TAG(N,R,M,2),TAG(A,L,P,2),TAG(A,U,X,2),0}
	};
	for (size_t i=0;i<count;++i)
	{
		Pass44 const *const pass=(*m_implementation->m_pass)[i];
		if (!pass || !pass->m_vertexShader || !pass->m_vertexShader->getFilename() ||
			_stricmp(pass->m_vertexShader->getFilename(),vertex) || pass->isHeat() ||
			!pass->m_zEnable || pass->m_zWrite!=(i==0) || pass->m_zCompare!=Pass44::C_LessOrEqual ||
			pass->m_stencilEnable || pass->m_alphaTestEnable || pass->m_writeEnable!=15 ||
			pass->m_fogMode!=(i==0 ? Pass44::FM_Normal : Pass44::FM_Black) ||
			pass->m_alphaBlendEnable!=(i!=0) || (i!=0 && (pass->m_alphaBlendOperation!=Pass44::BO_Add ||
			pass->m_alphaBlendSource!=Pass44::B_One || pass->m_alphaBlendDestination!=Pass44::B_One)))
			return false;
		Pixel44 const *const pixel=pass->m_pixelShader;
		Direct3d9_PixelShaderProgramData const *const owner=Masonry::owner(pixel);
		unsigned const variant=(count==2 ? 3u : 6u)+static_cast<unsigned>(i);
		if (!owner || owner->terrainVariant44()!=variant || !owner->getPixelShader()) return false;
		Tag const *const wanted=slots[(count==2 ? 0u : 2u)+i];
		unsigned const n=wanted[4] ? 5u : 4u;
		if (!pixel->m_textureSamplers || pixel->m_textureSamplers->size()!=n ||
			pixel->m_maxTextureSampler!=static_cast<int>(n)-1) return false;
		unsigned used=0;
		for (Pixel44::TextureSamplers::const_iterator it=pixel->m_textureSamplers->begin();
			it!=pixel->m_textureSamplers->end();++it)
		{
			if (!*it) return false;
			unsigned const index=static_cast<unsigned>((*it)->m_textureIndex);
			if (index>=n || (used&(1u<<index)) || (*it)->m_textureTag!=wanted[index]) return false;
			StaticShaderTemplate::TextureData map;
			if (!shader.getTextureData(wanted[index],map) || map.placeholder || !map.texture) return false;
			used|=1u<<index;
		}
	}
	return true;
}

// Only a fingerprinted terrain replacement is labelled. Exclude matte terrain,
// including variant 11 which shares blend3 pass1's ordinal.
Direct3d9_StaticShaderData const *Direct3d9_StaticShaderData::terrainPass44(int count, int pass, IDirect3DPixelShader9 *&expected)
{
	expected = NULL;
	if (count < 2 || count > 4 || pass < 0 || pass >= count || !ms_active || ms_pass != pass ||
		!ms_active->m_implementation || !ms_active->m_implementation->m_pass ||
		ms_active->m_pass.size() != static_cast<unsigned>(count) ||
		ms_active->m_implementation->m_pass->size() != static_cast<unsigned>(count))
		return NULL;
	static unsigned const variants[3][4] = {{3,4,0,0},{6,7,8,0},{10,12,13,14}};
	ShaderImplementation::Pass const *const layer = (*ms_active->m_implementation->m_pass)[pass];
	Direct3d9_PixelShaderProgramData const *const owner = layer ? Masonry::owner(layer->m_pixelShader) : NULL;
	if (!owner || owner->terrainVariant44() != variants[count-2][pass])
		return NULL;
	expected = owner->getPixelShader();
	return expected ? ms_active : NULL;
}
#endif
void Direct3d9_StaticShaderData::install()
{
	Pass::install();
#ifdef _DEBUG
	DebugFlags::registerFlag(ms_disableStaticShaderCaching, "Direct3d9", "disableStaticShaderCaching");
#endif
}

// ----------------------------------------------------------------------

void Direct3d9_StaticShaderData::beginFrame()
{
	ms_active = NULL;
	ms_pass = -1;
}

// ----------------------------------------------------------------------

Direct3d9_StaticShaderData::Direct3d9_StaticShaderData(const StaticShader &shader)
: StaticShaderGraphicsData(),
	m_implementation(shader.getStaticShaderTemplate().m_effect->m_implementation)
#if defined(VSPS) && !defined(FFP)
	,m_terrainRevision44(0)
	,m_completeTerrain44(false)
#endif
{
	construct(shader);
}

// ----------------------------------------------------------------------

Direct3d9_StaticShaderData::~Direct3d9_StaticShaderData()
{
	if (ms_active == this)
		ms_active = NULL;
}

// ----------------------------------------------------------------------

void Direct3d9_StaticShaderData::construct(const StaticShader &shader)
{
	m_pass.resize(m_implementation->m_pass->size());
	ShaderImplementation::Passes::const_iterator j = m_implementation->m_pass->begin();
	const Passes::iterator end = m_pass.end();
	for (Passes::iterator i = m_pass.begin(); i != end; ++i, ++j)
		i->construct(shader, **j);
#if defined(VSPS) && !defined(FFP)
	if (wantsTerrainComposition44())
	{
		if (++m_terrainRevision44==0u) ++m_terrainRevision44;
		m_completeTerrain44=completeTerrain44(shader);
	}
#endif
}

// ----------------------------------------------------------------------

int Direct3d9_StaticShaderData::getTextureSortKey() const
{
	const Passes::const_iterator end = m_pass.end();
	for (Passes::const_iterator i = m_pass.begin(); i != end; ++i)
	{
		int value = 0;
		if (i->getTextureSortKey(value))
			return value;
	}

	return 0;
}

// ----------------------------------------------------------------------

void Direct3d9_StaticShaderData::update(const StaticShader &shader)
{
	construct(shader);

	// if you change the active shader, make sure it gets updated
	if (ms_active == this)
	{
		ms_active = NULL;
		apply(ms_pass);
	}
}

// ----------------------------------------------------------------------

bool Direct3d9_StaticShaderData::apply(int pass) const
{
	if (
#ifdef _DEBUG
		ms_disableStaticShaderCaching ||  
#endif
		ms_active != this || ms_pass != pass)
	{
		ms_active = this;
		ms_pass = pass;
		static_cast<const Direct3d9_ShaderImplementationData *>(m_implementation->m_graphicsData)->apply(pass);
		if (MaterialSamplerTrace::enabled())
		{
			MaterialSamplerTrace::reset();
#ifdef VSPS
			ShaderImplementation::Pass::PixelShader const *pixel = (*m_implementation->m_pass)[pass]->m_pixelShader;
			if (pixel && pixel->m_textureSamplers)
			{
				typedef ShaderImplementation::Pass::PixelShader::TextureSamplers Bindings;
				for (Bindings::const_iterator k=pixel->m_textureSamplers->begin(); k!=pixel->m_textureSamplers->end(); ++k)
				{
					int const index = (*k)->m_textureIndex;
					if (index>=0 && index<16)
						MaterialSamplerTrace::slots[index].tag=(*k)->m_textureTag;
				}
			}
#endif
		}
		ms_usesVertexShader = m_pass[pass].apply();
	}
#ifdef _DEBUG
	else
	{
		Direct3d9_Metrics::reusedStaticShaders += 1;		
	}
#endif

#ifdef VSPS
	// An implementation cache hit can still switch a slab to a reed.
	// Reapply after both caches, including recovery from a reset.
	unsigned char const choice = m_pass[pass].getMasonryIndex();
	if (choice || Masonry::active)
		Masonry::bind((*m_implementation->m_pass)[pass]->m_pixelShader,choice);
#ifndef FFP
	if (MasonryAudit::pending)
		MasonryAudit::applied((*m_implementation->m_pass)[pass]->m_pixelShader,choice,pass);
#endif
#endif
	return ms_usesVertexShader;
}

// ======================================================================

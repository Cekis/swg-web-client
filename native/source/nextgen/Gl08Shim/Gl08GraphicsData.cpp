// ======================================================================
//
// Gl08GraphicsData.cpp
//
// Lightweight *GraphicsData wrapper subclasses forwarding SWG resource
// operations across the pure-C ABI firewall into gl08_core.dll.
//
// Strict VS2013 (v120) C++11 compliance; zero Vulkan headers.
//
// ======================================================================

#include "Gl08GraphicsData.h"

#include "clientGraphics/Material.h"
#ifdef GL08_SHIM_HAS_SHADER_FRIEND
#include "clientGraphics/ShaderEffect.h"
#endif
#include "clientGraphics/StaticShaderTemplate.h"
#include "sharedFoundation/CrcString.h"

#include <algorithm>
#include <cstring>
#include <map>

// ======================================================================
// Internal Helpers
// ======================================================================

namespace Gl08GraphicsDataNamespace
{
	static const uint64_t kDefaultDynamicVbBytes   = 4u * 1024u * 1024u;
	static const uint64_t kDefaultDynamicIbIndices = 256u * 1024u;
	static uint64_t       s_dynamicIbDefaultIndices = kDefaultDynamicIbIndices;

	static long           s_nextStaticVbSortKey  = 1;
	static long           s_nextDynamicVbSortKey = 1;
	static int            s_nextTextureSortKey   = 1;

	static const Tag kTagMAIN = TAG(M,A,I,N);
	static const Tag kTagNRML = TAG(N,R,M,L);
	static const Tag kTagSPEC = TAG(S,P,E,C);
	static const Tag kTagEMIS = TAG(E,M,I,S);
	static const Tag kTagDETA = TAG(D,E,T,A);
	static const Tag kTagSUBS = TAG(S,U,B,S);

	static uint64_t fnv1a64(const char * text)
	{
		uint64_t hash = 14695981039346656037ULL;
		if (!text)
			return hash;
		for (const unsigned char * p = reinterpret_cast<const unsigned char *>(text); *p != 0; ++p)
		{
			hash ^= static_cast<uint64_t>(*p);
			hash *= 1099511628211ULL;
		}
		return hash;
	}

	static uint64_t alignUp(uint64_t value, uint64_t alignment)
	{
		if (alignment <= 1u)
			return value;
		const uint64_t rem = value % alignment;
		return rem == 0u ? value : (value + (alignment - rem));
	}

	struct DescriptorEntry
	{
		VertexBufferDescriptor desc;
		Gl08VertexDeclHandle   decl;
		DescriptorEntry() : decl(GL08_INVALID_HANDLE) {}
	};

	static std::map<uint32_t, DescriptorEntry> * s_descriptorMap = NULL;

	static std::map<const void *, Gl08StaticVertexBufferData *>  * s_staticVbMap      = NULL;
	static std::map<const void *, Gl08DynamicVertexBufferData *> * s_dynamicVbMap     = NULL;
	static std::map<const void *, Gl08VertexBufferVectorData *>  * s_vbVectorMap      = NULL;
	static std::map<const void *, Gl08StaticIndexBufferData *>   * s_staticIbMap      = NULL;
	static std::map<const void *, Gl08DynamicIndexBufferData *>  * s_dynamicIbMap     = NULL;
	static std::map<const void *, Gl08TextureData *>             * s_textureMap       = NULL;
	static std::map<const void *, Gl08StaticShaderData *>        * s_staticShaderMap  = NULL;
	static std::map<const void *, Gl08ShaderImplementationData *> * s_shaderImplMap   = NULL;
	static std::map<const void *, Gl08VertexShaderData *>        * s_vertexShaderMap  = NULL;
	static std::map<const void *, Gl08PixelShaderProgramData *>  * s_pixelShaderMap   = NULL;

	static Gl08TextureHandle lookupTextureHandle(const StaticShader & shader, Tag tag)
	{
		StaticShaderTemplate::TextureData texData;
		std::memset(&texData, 0, sizeof(texData));
		if (!shader.getTextureData(tag, texData) || !texData.texture)
			return GL08_INVALID_HANDLE;

		Gl08TextureData * wrapper = Gl08HandleRegistry::findTexture(texData.texture);
		if (wrapper)
			return wrapper->getTextureHandle();

		const TextureGraphicsData * base = texData.texture->getGraphicsData();
		if (base)
			return static_cast<const Gl08TextureData *>(base)->getTextureHandle();

		return GL08_INVALID_HANDLE;
	}

#ifdef GL08_SHIM_HAS_SHADER_FRIEND
	static Gl08ShaderHandle lookupVertexShaderHandle(const ShaderImplementationPassVertexShader * vs)
	{
		if (!vs)
			return GL08_INVALID_HANDLE;

		Gl08VertexShaderData * wrapper = Gl08HandleRegistry::findVertexShader(vs);
		if (wrapper)
			return wrapper->getShaderHandle();

		if (vs->m_graphicsData)
			return static_cast<const Gl08VertexShaderData *>(vs->m_graphicsData)->getShaderHandle();

		return GL08_INVALID_HANDLE;
	}

	static Gl08ShaderHandle lookupPixelShaderHandle(const ShaderImplementationPassPixelShaderProgram * psProgram)
	{
		if (!psProgram)
			return GL08_INVALID_HANDLE;

		Gl08PixelShaderProgramData * wrapper = Gl08HandleRegistry::findPixelShader(psProgram);
		if (wrapper)
			return wrapper->getShaderHandle();

		if (psProgram->m_graphicsData)
			return static_cast<const Gl08PixelShaderProgramData *>(psProgram->m_graphicsData)->getShaderHandle();

		return GL08_INVALID_HANDLE;
	}
#endif

	static VertexBufferDescriptor buildDescriptor(const VertexBufferFormat & format)
	{
		VertexBufferDescriptor d;

		if (format.hasPosition())
		{
			d.offsetPosition = d.vertexSize;
			d.vertexSize = static_cast<int8>(d.vertexSize + static_cast<int8>(sizeof(float) * 3));
			if (format.isTransformed())
			{
				d.offsetOoz = d.vertexSize;
				d.vertexSize = static_cast<int8>(d.vertexSize + static_cast<int8>(sizeof(float)));
			}
		}

		if (format.hasNormal())
		{
			d.offsetNormal = d.vertexSize;
			d.vertexSize = static_cast<int8>(d.vertexSize + static_cast<int8>(sizeof(float) * 3));
		}

		if (format.hasPointSize())
		{
			d.offsetPointSize = d.vertexSize;
			d.vertexSize = static_cast<int8>(d.vertexSize + static_cast<int8>(sizeof(float)));
		}

		if (format.hasColor0())
		{
			d.offsetColor0 = d.vertexSize;
			d.vertexSize = static_cast<int8>(d.vertexSize + static_cast<int8>(sizeof(uint32_t)));
		}

		if (format.hasColor1())
		{
			d.offsetColor1 = d.vertexSize;
			d.vertexSize = static_cast<int8>(d.vertexSize + static_cast<int8>(sizeof(uint32_t)));
		}

		const int tcCount = format.getNumberOfTextureCoordinateSets();
		for (int i = 0; i < tcCount && i < VertexBufferFormat::MAX_TEXTURE_COORDINATE_SETS; ++i)
		{
			const int dim = format.getTextureCoordinateSetDimension(i);
			d.offsetTextureCoordinateSet[i] = d.vertexSize;
			d.vertexSize = static_cast<int8>(d.vertexSize + static_cast<int8>(sizeof(float) * dim));
		}

		return d;
	}
}
using namespace Gl08GraphicsDataNamespace;

// ======================================================================
// Enum Conversion Helpers
// ======================================================================

Gl08TextureFormat gl08ToTextureFormat(TextureFormat format)
{
	switch (format)
	{
	case TF_ARGB_8888: return GL08_FMT_ARGB_8888;
	case TF_ARGB_4444: return GL08_FMT_ARGB_4444;
	case TF_ARGB_1555: return GL08_FMT_ARGB_1555;
	case TF_XRGB_8888: return GL08_FMT_XRGB_8888;
	case TF_RGB_888:   return GL08_FMT_RGB_888;
	case TF_RGB_565:   return GL08_FMT_RGB_565;
	case TF_RGB_555:   return GL08_FMT_RGB_555;
	case TF_DXT1:      return GL08_FMT_DXT1;
	case TF_DXT2:      return GL08_FMT_DXT2;
	case TF_DXT3:      return GL08_FMT_DXT3;
	case TF_DXT4:      return GL08_FMT_DXT4;
	case TF_DXT5:      return GL08_FMT_DXT5;
	case TF_A_8:       return GL08_FMT_A8;
	case TF_L_8:       return GL08_FMT_L8;
	case TF_P_8:       return GL08_FMT_P8;
	case TF_ABGR_16F:  return GL08_FMT_RGBA_16F;
	case TF_ABGR_32F:  return GL08_FMT_RGBA_32F;
	default:           return GL08_FMT_ARGB_8888;
	}
}

TextureFormat gl08FromTextureFormat(Gl08TextureFormat format)
{
	switch (format)
	{
	case GL08_FMT_ARGB_8888: return TF_ARGB_8888;
	case GL08_FMT_ARGB_4444: return TF_ARGB_4444;
	case GL08_FMT_ARGB_1555: return TF_ARGB_1555;
	case GL08_FMT_XRGB_8888: return TF_XRGB_8888;
	case GL08_FMT_RGB_888:   return TF_RGB_888;
	case GL08_FMT_RGB_565:   return TF_RGB_565;
	case GL08_FMT_RGB_555:   return TF_RGB_555;
	case GL08_FMT_DXT1:      return TF_DXT1;
	case GL08_FMT_DXT2:      return TF_DXT2;
	case GL08_FMT_DXT3:      return TF_DXT3;
	case GL08_FMT_DXT4:      return TF_DXT4;
	case GL08_FMT_DXT5:      return TF_DXT5;
	case GL08_FMT_A8:        return TF_A_8;
	case GL08_FMT_L8:        return TF_L_8;
	case GL08_FMT_P8:        return TF_P_8;
	case GL08_FMT_RGBA_16F:  return TF_ABGR_16F;
	case GL08_FMT_RGBA_32F:  return TF_ABGR_32F;
	default:                 return TF_ARGB_8888;
	}
}

Gl08CubeFace gl08ToCubeFace(CubeFace face)
{
	switch (face)
	{
	case CF_positiveX: return GL08_CUBE_POS_X;
	case CF_negativeX: return GL08_CUBE_NEG_X;
	case CF_positiveY: return GL08_CUBE_POS_Y;
	case CF_negativeY: return GL08_CUBE_NEG_Y;
	case CF_positiveZ: return GL08_CUBE_POS_Z;
	case CF_negativeZ: return GL08_CUBE_NEG_Z;
	case CF_none:
	default:           return GL08_CUBE_NONE;
	}
}

Gl08FillMode gl08ToFillMode(GlFillMode mode)
{
	return (mode == GFM_wire) ? GL08_FILL_WIRE : GL08_FILL_SOLID;
}

Gl08CullMode gl08ToCullMode(GlCullMode mode)
{
	switch (mode)
	{
	case GCM_clockwise:        return GL08_CULL_CW;
	case GCM_counterClockwise: return GL08_CULL_CCW;
	case GCM_none:
	default:                   return GL08_CULL_NONE;
	}
}

Gl08ScreenshotFormat gl08ToScreenshotFormat(GlScreenShotFormat fmt)
{
	switch (fmt)
	{
	case GSSF_bmp: return GL08_SHOT_BMP;
	case GSSF_jpg: return GL08_SHOT_JPG;
	case GSSF_tga:
	default:       return GL08_SHOT_TGA;
	}
}

uint32_t gl08EstimateTextureSliceBytes(TextureFormat format, uint32_t width, uint32_t height, uint32_t * outRowPitch)
{
	const uint32_t w = (width > 0u) ? width : 1u;
	const uint32_t h = (height > 0u) ? height : 1u;
	uint32_t rowPitch = 0u;
	uint32_t sliceBytes = 0u;

	switch (format)
	{
	case TF_DXT1:
	case TF_DXT2:
	case TF_DXT3:
	case TF_DXT4:
	case TF_DXT5:
		{
			const uint32_t blockSize = (format == TF_DXT1) ? 8u : 16u;
			const uint32_t blocksW = (w + 3u) / 4u;
			const uint32_t blocksH = (h + 3u) / 4u;
			rowPitch = blocksW * blockSize;
			sliceBytes = rowPitch * blocksH;
		}
		break;
	case TF_A_8:
	case TF_L_8:
	case TF_P_8:
		rowPitch = w;
		sliceBytes = rowPitch * h;
		break;
	case TF_ARGB_4444:
	case TF_ARGB_1555:
	case TF_RGB_565:
	case TF_RGB_555:
		rowPitch = w * 2u;
		sliceBytes = rowPitch * h;
		break;
	case TF_RGB_888:
		rowPitch = w * 3u;
		sliceBytes = rowPitch * h;
		break;
	case TF_ABGR_16F:
		rowPitch = w * 8u;
		sliceBytes = rowPitch * h;
		break;
	case TF_ABGR_32F:
		rowPitch = w * 16u;
		sliceBytes = rowPitch * h;
		break;
	case TF_ARGB_8888:
	case TF_XRGB_8888:
	default:
		rowPitch = w * 4u;
		sliceBytes = rowPitch * h;
		break;
	}

	if (outRowPitch)
		*outRowPitch = rowPitch;
	return sliceBytes;
}

uint32_t gl08BuildVertexElements(
	const VertexBufferFormat &     format,
	const VertexBufferDescriptor & desc,
	uint16_t                       stream,
	Gl08VertexElement *            outElements,
	uint32_t                       maxElements)
{
	uint32_t count = 0u;
	if (!outElements || maxElements == 0u)
		return 0u;

	if (format.hasPosition() && desc.offsetPosition >= 0 && count < maxElements)
	{
		Gl08VertexElement & e = outElements[count++];
		e.stream = stream;
		e.offset_bytes = static_cast<uint16_t>(desc.offsetPosition);
		e.semantic = GL08_SEM_POSITION;
		e.semantic_index = 0u;
		e.format = format.isTransformed() ? GL08_ATTR_FLOAT4 : GL08_ATTR_FLOAT3;
	}

	if (format.hasNormal() && desc.offsetNormal >= 0 && count < maxElements)
	{
		Gl08VertexElement & e = outElements[count++];
		e.stream = stream;
		e.offset_bytes = static_cast<uint16_t>(desc.offsetNormal);
		e.semantic = GL08_SEM_NORMAL;
		e.semantic_index = 0u;
		e.format = GL08_ATTR_FLOAT3;
	}

	if (format.hasColor0() && desc.offsetColor0 >= 0 && count < maxElements)
	{
		Gl08VertexElement & e = outElements[count++];
		e.stream = stream;
		e.offset_bytes = static_cast<uint16_t>(desc.offsetColor0);
		e.semantic = GL08_SEM_COLOR0;
		e.semantic_index = 0u;
		e.format = GL08_ATTR_RGBA8_UN;
	}

	if (format.hasColor1() && desc.offsetColor1 >= 0 && count < maxElements)
	{
		Gl08VertexElement & e = outElements[count++];
		e.stream = stream;
		e.offset_bytes = static_cast<uint16_t>(desc.offsetColor1);
		e.semantic = GL08_SEM_COLOR1;
		e.semantic_index = 0u;
		e.format = GL08_ATTR_RGBA8_UN;
	}

	const int tcCount = format.getNumberOfTextureCoordinateSets();
	for (int i = 0; i < tcCount && i < VertexBufferFormat::MAX_TEXTURE_COORDINATE_SETS && count < maxElements; ++i)
	{
		if (desc.offsetTextureCoordinateSet[i] < 0)
			continue;

		Gl08VertexElement & e = outElements[count++];
		e.stream = stream;
		e.offset_bytes = static_cast<uint16_t>(desc.offsetTextureCoordinateSet[i]);
		e.semantic = GL08_SEM_TEXCOORD0;
		e.semantic_index = static_cast<uint32_t>(i);

		const int dim = format.getTextureCoordinateSetDimension(i);
		switch (dim)
		{
		case 1:  e.format = GL08_ATTR_FLOAT1; break;
		case 2:  e.format = GL08_ATTR_FLOAT2; break;
		case 3:  e.format = GL08_ATTR_FLOAT3; break;
		case 4:  e.format = GL08_ATTR_FLOAT4; break;
		default: e.format = GL08_ATTR_FLOAT2; break;
		}
	}

	return count;
}

// ======================================================================
// Gl08VertexDescriptorCache
// ======================================================================

void Gl08VertexDescriptorCache::install()
{
	if (!s_descriptorMap)
		s_descriptorMap = new std::map<uint32_t, DescriptorEntry>();
}

void Gl08VertexDescriptorCache::remove()
{
	invalidateDeviceHandles();
	delete s_descriptorMap;
	s_descriptorMap = NULL;
}

const VertexBufferDescriptor & Gl08VertexDescriptorCache::getDescriptor(const VertexBufferFormat & format)
{
	if (!s_descriptorMap)
		install();

	const uint32_t key = format.getFlags();
	std::map<uint32_t, DescriptorEntry>::iterator it = s_descriptorMap->find(key);
	if (it == s_descriptorMap->end())
	{
		DescriptorEntry entry;
		entry.desc = buildDescriptor(format);
		it = s_descriptorMap->insert(std::make_pair(key, entry)).first;
	}
	return it->second.desc;
}

Gl08VertexDeclHandle Gl08VertexDescriptorCache::getVertexDecl(const VertexBufferFormat & format)
{
	if (!s_descriptorMap)
		install();

	const uint32_t key = format.getFlags();
	std::map<uint32_t, DescriptorEntry>::iterator it = s_descriptorMap->find(key);
	if (it == s_descriptorMap->end())
	{
		DescriptorEntry entry;
		entry.desc = buildDescriptor(format);
		it = s_descriptorMap->insert(std::make_pair(key, entry)).first;
	}

	if (it->second.decl == GL08_INVALID_HANDLE)
	{
		const Gl08CoreBinding core = gl08GetCoreBinding();
		if (core.api && core.device != GL08_INVALID_HANDLE && core.api->create_vertex_decl)
		{
			Gl08VertexElement elements[16];
			const uint32_t count = gl08BuildVertexElements(format, it->second.desc, 0u, elements, 16u);

			Gl08VertexDeclDesc declDesc;
			std::memset(&declDesc, 0, sizeof(declDesc));
			declDesc.struct_size = static_cast<uint32_t>(sizeof(declDesc));
			declDesc.element_count = count;
			declDesc.elements = elements;

			Gl08VertexDeclHandle handle = GL08_INVALID_HANDLE;
			if (core.api->create_vertex_decl(core.device, &declDesc, &handle) == GL08_OK)
				it->second.decl = handle;
		}
	}

	return it->second.decl;
}

void Gl08VertexDescriptorCache::invalidateDeviceHandles()
{
	if (!s_descriptorMap)
		return;

	const Gl08CoreBinding core = gl08GetCoreBinding();
	for (std::map<uint32_t, DescriptorEntry>::iterator it = s_descriptorMap->begin(); it != s_descriptorMap->end(); ++it)
	{
		if (it->second.decl != GL08_INVALID_HANDLE)
		{
			if (core.api && core.device != GL08_INVALID_HANDLE && core.api->destroy_vertex_decl)
				core.api->destroy_vertex_decl(core.device, it->second.decl);
			it->second.decl = GL08_INVALID_HANDLE;
		}
	}
}

// ======================================================================
// Gl08HandleRegistry
// ======================================================================

void Gl08HandleRegistry::install()
{
	if (!s_staticVbMap)     s_staticVbMap     = new std::map<const void *, Gl08StaticVertexBufferData *>();
	if (!s_dynamicVbMap)    s_dynamicVbMap    = new std::map<const void *, Gl08DynamicVertexBufferData *>();
	if (!s_vbVectorMap)     s_vbVectorMap     = new std::map<const void *, Gl08VertexBufferVectorData *>();
	if (!s_staticIbMap)     s_staticIbMap     = new std::map<const void *, Gl08StaticIndexBufferData *>();
	if (!s_dynamicIbMap)    s_dynamicIbMap    = new std::map<const void *, Gl08DynamicIndexBufferData *>();
	if (!s_textureMap)      s_textureMap      = new std::map<const void *, Gl08TextureData *>();
	if (!s_staticShaderMap) s_staticShaderMap = new std::map<const void *, Gl08StaticShaderData *>();
	if (!s_shaderImplMap)   s_shaderImplMap   = new std::map<const void *, Gl08ShaderImplementationData *>();
	if (!s_vertexShaderMap) s_vertexShaderMap = new std::map<const void *, Gl08VertexShaderData *>();
	if (!s_pixelShaderMap)  s_pixelShaderMap  = new std::map<const void *, Gl08PixelShaderProgramData *>();
}

void Gl08HandleRegistry::remove()
{
	delete s_staticVbMap;     s_staticVbMap     = NULL;
	delete s_dynamicVbMap;    s_dynamicVbMap    = NULL;
	delete s_vbVectorMap;     s_vbVectorMap     = NULL;
	delete s_staticIbMap;     s_staticIbMap     = NULL;
	delete s_dynamicIbMap;    s_dynamicIbMap    = NULL;
	delete s_textureMap;      s_textureMap      = NULL;
	delete s_staticShaderMap; s_staticShaderMap = NULL;
	delete s_shaderImplMap;   s_shaderImplMap   = NULL;
	delete s_vertexShaderMap; s_vertexShaderMap = NULL;
	delete s_pixelShaderMap;  s_pixelShaderMap  = NULL;
}

template <typename T>
static void regInsert(std::map<const void *, T *> * map, const void * key, T * value)
{
	if (map && key)
		(*map)[key] = value;
}

template <typename T>
static void regErase(std::map<const void *, T *> * map, const void * key)
{
	if (map && key)
		map->erase(key);
}

template <typename T>
static T * regFind(std::map<const void *, T *> * map, const void * key)
{
	if (!map || !key)
		return NULL;
	typename std::map<const void *, T *>::iterator it = map->find(key);
	return (it != map->end()) ? it->second : NULL;
}

void Gl08HandleRegistry::registerStaticVB(const StaticVertexBuffer * k, Gl08StaticVertexBufferData * d)   { regInsert(s_staticVbMap, k, d); }
void Gl08HandleRegistry::unregisterStaticVB(const StaticVertexBuffer * k)                                  { regErase(s_staticVbMap, k); }
Gl08StaticVertexBufferData * Gl08HandleRegistry::findStaticVB(const HardwareVertexBuffer * k)              { return regFind(s_staticVbMap, k); }

void Gl08HandleRegistry::registerDynamicVB(const DynamicVertexBuffer * k, Gl08DynamicVertexBufferData * d) { regInsert(s_dynamicVbMap, k, d); }
void Gl08HandleRegistry::unregisterDynamicVB(const DynamicVertexBuffer * k)                                { regErase(s_dynamicVbMap, k); }
Gl08DynamicVertexBufferData * Gl08HandleRegistry::findDynamicVB(const HardwareVertexBuffer * k)            { return regFind(s_dynamicVbMap, k); }

void Gl08HandleRegistry::registerVBVector(const VertexBufferVector * k, Gl08VertexBufferVectorData * d)    { regInsert(s_vbVectorMap, k, d); }
void Gl08HandleRegistry::unregisterVBVector(const VertexBufferVector * k)                                  { regErase(s_vbVectorMap, k); }
Gl08VertexBufferVectorData * Gl08HandleRegistry::findVBVector(const VertexBufferVector * k)                { return regFind(s_vbVectorMap, k); }

void Gl08HandleRegistry::registerStaticIB(const StaticIndexBuffer * k, Gl08StaticIndexBufferData * d)      { regInsert(s_staticIbMap, k, d); }
void Gl08HandleRegistry::unregisterStaticIB(const StaticIndexBuffer * k)                                   { regErase(s_staticIbMap, k); }
Gl08StaticIndexBufferData * Gl08HandleRegistry::findStaticIB(const HardwareIndexBuffer * k)                { return regFind(s_staticIbMap, k); }

void Gl08HandleRegistry::registerDynamicIB(const DynamicIndexBuffer * k, Gl08DynamicIndexBufferData * d)   { regInsert(s_dynamicIbMap, k, d); }
void Gl08HandleRegistry::unregisterDynamicIB(const DynamicIndexBuffer * k)                                 { regErase(s_dynamicIbMap, k); }
Gl08DynamicIndexBufferData * Gl08HandleRegistry::findDynamicIB(const HardwareIndexBuffer * k)              { return regFind(s_dynamicIbMap, k); }

void Gl08HandleRegistry::registerTexture(const Texture * k, Gl08TextureData * d)                           { regInsert(s_textureMap, k, d); }
void Gl08HandleRegistry::unregisterTexture(const Texture * k)                                              { regErase(s_textureMap, k); }
Gl08TextureData * Gl08HandleRegistry::findTexture(const Texture * k)                                       { return regFind(s_textureMap, k); }

void Gl08HandleRegistry::registerStaticShader(const StaticShader * k, Gl08StaticShaderData * d)            { regInsert(s_staticShaderMap, k, d); }
void Gl08HandleRegistry::unregisterStaticShader(const StaticShader * k)                                    { regErase(s_staticShaderMap, k); }
Gl08StaticShaderData * Gl08HandleRegistry::findStaticShader(const StaticShader * k)                        { return regFind(s_staticShaderMap, k); }

void Gl08HandleRegistry::registerShaderImpl(const ShaderImplementation * k, Gl08ShaderImplementationData * d) { regInsert(s_shaderImplMap, k, d); }
void Gl08HandleRegistry::unregisterShaderImpl(const ShaderImplementation * k)                                 { regErase(s_shaderImplMap, k); }
Gl08ShaderImplementationData * Gl08HandleRegistry::findShaderImpl(const ShaderImplementation * k)             { return regFind(s_shaderImplMap, k); }

void Gl08HandleRegistry::registerVertexShader(const ShaderImplementationPassVertexShader * k, Gl08VertexShaderData * d) { regInsert(s_vertexShaderMap, k, d); }
void Gl08HandleRegistry::unregisterVertexShader(const ShaderImplementationPassVertexShader * k)                         { regErase(s_vertexShaderMap, k); }
Gl08VertexShaderData * Gl08HandleRegistry::findVertexShader(const ShaderImplementationPassVertexShader * k)             { return regFind(s_vertexShaderMap, k); }

void Gl08HandleRegistry::registerPixelShader(const ShaderImplementationPassPixelShaderProgram * k, Gl08PixelShaderProgramData * d) { regInsert(s_pixelShaderMap, k, d); }
void Gl08HandleRegistry::unregisterPixelShader(const ShaderImplementationPassPixelShaderProgram * k)                               { regErase(s_pixelShaderMap, k); }
Gl08PixelShaderProgramData * Gl08HandleRegistry::findPixelShader(const ShaderImplementationPassPixelShaderProgram * k)               { return regFind(s_pixelShaderMap, k); }

// ======================================================================
// Gl08StaticVertexBufferData
// ======================================================================

Gl08StaticVertexBufferData::Gl08StaticVertexBufferData(const StaticVertexBuffer & vertexBuffer)
	: m_vertexBuffer(vertexBuffer)
	, m_descriptor(Gl08VertexDescriptorCache::getDescriptor(vertexBuffer.getFormat()))
	, m_handle(GL08_INVALID_HANDLE)
	, m_declHandle(Gl08VertexDescriptorCache::getVertexDecl(vertexBuffer.getFormat()))
	, m_byteSize(0u)
	, m_vertexCount(vertexBuffer.getNumberOfVertices())
	, m_sortKey(static_cast<int>(s_nextStaticVbSortKey++))
	, m_mappedDirectly(false)
	, m_lockedReadOnly(false)
{
	const uint32_t stride = (m_descriptor.vertexSize > 0) ? static_cast<uint32_t>(m_descriptor.vertexSize) : 1u;
	m_byteSize = static_cast<uint64_t>((m_vertexCount > 0) ? m_vertexCount : 1) * static_cast<uint64_t>(stride);

	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (core.api && core.device != GL08_INVALID_HANDLE && core.api->create_buffer)
	{
		Gl08BufferDesc desc;
		std::memset(&desc, 0, sizeof(desc));
		desc.struct_size = static_cast<uint32_t>(sizeof(desc));
		desc.type = GL08_BUFFER_VERTEX_STATIC;
		desc.byte_size = m_byteSize;
		desc.stride_bytes = stride;
		desc.cpu_writable = GL08_FALSE;
		desc.debug_name = "SWG_StaticVB";

		const Gl08Result res = core.api->create_buffer(core.device, &desc, &m_handle);
		if (res != GL08_OK)
			gl08Log(2, "Gl08StaticVertexBufferData: create_buffer failed (%d, bytes=%llu)", static_cast<int>(res), static_cast<unsigned long long>(m_byteSize));
	}

	Gl08HandleRegistry::registerStaticVB(&m_vertexBuffer, this);
}

Gl08StaticVertexBufferData::~Gl08StaticVertexBufferData()
{
	Gl08HandleRegistry::unregisterStaticVB(&m_vertexBuffer);

	if (m_handle != GL08_INVALID_HANDLE)
	{
		const Gl08CoreBinding core = gl08GetCoreBinding();
		if (core.api && core.device != GL08_INVALID_HANDLE && core.api->destroy_buffer)
			core.api->destroy_buffer(core.device, m_handle);
		m_handle = GL08_INVALID_HANDLE;
	}
}

const VertexBufferDescriptor & Gl08StaticVertexBufferData::getDescriptor() const
{
	return m_descriptor;
}

int Gl08StaticVertexBufferData::getSortKey()
{
	return m_sortKey;
}

void * Gl08StaticVertexBufferData::lock(bool readOnly)
{
	m_lockedReadOnly = readOnly;
	m_mappedDirectly = false;

	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (m_handle != GL08_INVALID_HANDLE && core.api && core.device != GL08_INVALID_HANDLE && core.api->map_buffer)
	{
		void * ptr = NULL;
		if (core.api->map_buffer(core.device, m_handle, 0u, m_byteSize, &ptr) == GL08_OK && ptr != NULL)
		{
			m_mappedDirectly = true;
			return ptr;
		}
	}

	if (m_staging.size() != static_cast<size_t>(m_byteSize))
		m_staging.resize(static_cast<size_t>(m_byteSize));
	return m_staging.empty() ? NULL : &m_staging[0];
}

void Gl08StaticVertexBufferData::unlock()
{
	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (m_mappedDirectly)
	{
		if (m_handle != GL08_INVALID_HANDLE && core.api && core.device != GL08_INVALID_HANDLE && core.api->unmap_buffer)
			core.api->unmap_buffer(core.device, m_handle);
		m_mappedDirectly = false;
		return;
	}

	if (!m_lockedReadOnly && m_handle != GL08_INVALID_HANDLE && !m_staging.empty() && core.api && core.device != GL08_INVALID_HANDLE && core.api->upload_buffer)
	{
		core.api->upload_buffer(core.device, m_handle, 0u, static_cast<uint64_t>(m_staging.size()), &m_staging[0]);
	}
}

// ======================================================================
// Gl08DynamicVertexBufferData
// ======================================================================

Gl08DynamicVertexBufferData::Gl08DynamicVertexBufferData(const DynamicVertexBuffer & vertexBuffer)
	: m_vertexBuffer(vertexBuffer)
	, m_descriptor(Gl08VertexDescriptorCache::getDescriptor(vertexBuffer.getFormat()))
	, m_handle(GL08_INVALID_HANDLE)
	, m_declHandle(Gl08VertexDescriptorCache::getVertexDecl(vertexBuffer.getFormat()))
	, m_capacityBytes(0u)
	, m_writeCursorBytes(0u)
	, m_pendingByteOffset(0u)
	, m_pendingByteSize(0u)
	, m_boundByteOffset(0u)
	, m_lastVertexCount(0)
	, m_sortKey(static_cast<int>(s_nextDynamicVbSortKey++))
	, m_mappedDirectly(false)
{
	ensureCapacity(kDefaultDynamicVbBytes);
	Gl08HandleRegistry::registerDynamicVB(&m_vertexBuffer, this);
}

Gl08DynamicVertexBufferData::~Gl08DynamicVertexBufferData()
{
	Gl08HandleRegistry::unregisterDynamicVB(&m_vertexBuffer);

	if (m_handle != GL08_INVALID_HANDLE)
	{
		const Gl08CoreBinding core = gl08GetCoreBinding();
		if (core.api && core.device != GL08_INVALID_HANDLE && core.api->destroy_buffer)
			core.api->destroy_buffer(core.device, m_handle);
		m_handle = GL08_INVALID_HANDLE;
	}
}

void Gl08DynamicVertexBufferData::ensureCapacity(uint64_t requiredBytes)
{
	if (requiredBytes <= m_capacityBytes && m_handle != GL08_INVALID_HANDLE)
		return;

	uint64_t newCap = (m_capacityBytes > 0u) ? m_capacityBytes : kDefaultDynamicVbBytes;
	while (newCap < requiredBytes)
		newCap *= 2u;

	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (m_handle != GL08_INVALID_HANDLE && core.api && core.device != GL08_INVALID_HANDLE && core.api->destroy_buffer)
	{
		core.api->destroy_buffer(core.device, m_handle);
		m_handle = GL08_INVALID_HANDLE;
	}

	m_capacityBytes = newCap;
	m_writeCursorBytes = 0u;
	m_boundByteOffset = 0u;

	if (core.api && core.device != GL08_INVALID_HANDLE && core.api->create_buffer)
	{
		Gl08BufferDesc desc;
		std::memset(&desc, 0, sizeof(desc));
		desc.struct_size = static_cast<uint32_t>(sizeof(desc));
		desc.type = GL08_BUFFER_VERTEX_DYNAMIC;
		desc.byte_size = m_capacityBytes;
		desc.stride_bytes = static_cast<uint32_t>((m_descriptor.vertexSize > 0) ? m_descriptor.vertexSize : 1);
		desc.cpu_writable = GL08_TRUE;
		desc.debug_name = "SWG_DynamicVB";

		if (core.api->create_buffer(core.device, &desc, &m_handle) != GL08_OK)
			m_handle = GL08_INVALID_HANDLE;
	}
}

void * Gl08DynamicVertexBufferData::lock(int numberOfVertices, bool forceDiscard)
{
	const uint32_t stride = (m_descriptor.vertexSize > 0) ? static_cast<uint32_t>(m_descriptor.vertexSize) : 1u;
	const uint64_t reqBytes = static_cast<uint64_t>((numberOfVertices > 0) ? numberOfVertices : 1) * static_cast<uint64_t>(stride);

	if (reqBytes > m_capacityBytes)
		ensureCapacity(reqBytes);

	const uint64_t alignedCursor = alignUp(m_writeCursorBytes, stride);
	if (forceDiscard || alignedCursor + reqBytes > m_capacityBytes)
		m_pendingByteOffset = 0u;
	else
		m_pendingByteOffset = alignedCursor;

	m_pendingByteSize = reqBytes;
	m_lastVertexCount = numberOfVertices;
	m_mappedDirectly = false;

	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (m_handle != GL08_INVALID_HANDLE && core.api && core.device != GL08_INVALID_HANDLE && core.api->map_buffer)
	{
		void * ptr = NULL;
		if (core.api->map_buffer(core.device, m_handle, m_pendingByteOffset, reqBytes, &ptr) == GL08_OK && ptr != NULL)
		{
			m_mappedDirectly = true;
			return ptr;
		}
	}

	if (m_staging.size() < static_cast<size_t>(reqBytes))
		m_staging.resize(static_cast<size_t>(reqBytes));
	return m_staging.empty() ? NULL : &m_staging[0];
}

void Gl08DynamicVertexBufferData::unlock()
{
	unlock(m_lastVertexCount);
}

void Gl08DynamicVertexBufferData::unlock(int numberOfVertices)
{
	const uint32_t stride = (m_descriptor.vertexSize > 0) ? static_cast<uint32_t>(m_descriptor.vertexSize) : 1u;
	const uint64_t commitBytes = (std::min)(
		m_pendingByteSize,
		static_cast<uint64_t>((numberOfVertices > 0) ? numberOfVertices : 0) * static_cast<uint64_t>(stride));

	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (m_mappedDirectly)
	{
		if (m_handle != GL08_INVALID_HANDLE && core.api && core.device != GL08_INVALID_HANDLE && core.api->unmap_buffer)
			core.api->unmap_buffer(core.device, m_handle);
		m_mappedDirectly = false;
	}
	else if (commitBytes > 0u && m_handle != GL08_INVALID_HANDLE && !m_staging.empty() && core.api && core.device != GL08_INVALID_HANDLE && core.api->upload_buffer)
	{
		core.api->upload_buffer(core.device, m_handle, m_pendingByteOffset, commitBytes, &m_staging[0]);
	}

	m_boundByteOffset = m_pendingByteOffset;
	m_lastVertexCount = numberOfVertices;
	m_writeCursorBytes = m_pendingByteOffset + commitBytes;
}

const VertexBufferDescriptor & Gl08DynamicVertexBufferData::getDescriptor() const
{
	return m_descriptor;
}

int Gl08DynamicVertexBufferData::getNumberOfLockableDynamicVertices(bool withDiscard)
{
	const uint64_t stride = static_cast<uint64_t>((m_descriptor.vertexSize > 0) ? m_descriptor.vertexSize : 1);
	if (withDiscard)
		return static_cast<int>(m_capacityBytes / stride);

	const uint64_t alignedCursor = alignUp(m_writeCursorBytes, stride);
	if (alignedCursor >= m_capacityBytes)
		return 0;
	return static_cast<int>((m_capacityBytes - alignedCursor) / stride);
}

int Gl08DynamicVertexBufferData::getSortKey()
{
	return m_sortKey;
}

// ======================================================================
// Gl08VertexBufferVectorData
// ======================================================================

Gl08VertexBufferVectorData::Gl08VertexBufferVectorData(const VertexBufferVector & vbVector)
	: m_vbVector(vbVector)
	, m_streamCount(0u)
{
	std::memset(m_streams, 0, sizeof(m_streams));
	Gl08HandleRegistry::registerVBVector(&m_vbVector, this);
}

Gl08VertexBufferVectorData::~Gl08VertexBufferVectorData()
{
	Gl08HandleRegistry::unregisterVBVector(&m_vbVector);
}

uint32_t Gl08VertexBufferVectorData::buildStreamBindings(Gl08VertexStreamBinding * outStreams, uint32_t maxStreams) const
{
	if (!outStreams || maxStreams == 0u)
		return 0u;
	const uint32_t count = (std::min)(m_streamCount, maxStreams);
	if (count > 0u)
		std::memcpy(outStreams, m_streams, sizeof(Gl08VertexStreamBinding) * count);
	return count;
}

void Gl08VertexBufferVectorData::setStreamBuffer(uint32_t streamIndex, Gl08BufferHandle buffer, uint64_t byteOffset, uint32_t strideBytes)
{
	if (streamIndex >= GL08_MAX_VERTEX_STREAMS)
		return;
	m_streams[streamIndex].buffer = buffer;
	m_streams[streamIndex].byte_offset = byteOffset;
	m_streams[streamIndex].stride_bytes = strideBytes;
	m_streams[streamIndex]._pad0 = 0u;
	if (streamIndex + 1u > m_streamCount)
		m_streamCount = streamIndex + 1u;
}

// ======================================================================
// Gl08StaticIndexBufferData
// ======================================================================

Gl08StaticIndexBufferData::Gl08StaticIndexBufferData(const StaticIndexBuffer & indexBuffer)
	: m_indexBuffer(indexBuffer)
	, m_handle(GL08_INVALID_HANDLE)
	, m_byteSize(0u)
	, m_indexCount(indexBuffer.getNumberOfIndices())
	, m_mappedDirectly(false)
	, m_lockedReadOnly(false)
{
	m_byteSize = static_cast<uint64_t>((m_indexCount > 0) ? m_indexCount : 1) * static_cast<uint64_t>(sizeof(Index));

	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (core.api && core.device != GL08_INVALID_HANDLE && core.api->create_buffer)
	{
		Gl08BufferDesc desc;
		std::memset(&desc, 0, sizeof(desc));
		desc.struct_size = static_cast<uint32_t>(sizeof(desc));
		desc.type = GL08_BUFFER_INDEX_STATIC;
		desc.byte_size = m_byteSize;
		desc.stride_bytes = static_cast<uint32_t>(sizeof(Index));
		desc.cpu_writable = GL08_FALSE;
		desc.debug_name = "SWG_StaticIB";

		if (core.api->create_buffer(core.device, &desc, &m_handle) != GL08_OK)
			m_handle = GL08_INVALID_HANDLE;
	}

	Gl08HandleRegistry::registerStaticIB(&m_indexBuffer, this);
}

Gl08StaticIndexBufferData::~Gl08StaticIndexBufferData()
{
	Gl08HandleRegistry::unregisterStaticIB(&m_indexBuffer);

	if (m_handle != GL08_INVALID_HANDLE)
	{
		const Gl08CoreBinding core = gl08GetCoreBinding();
		if (core.api && core.device != GL08_INVALID_HANDLE && core.api->destroy_buffer)
			core.api->destroy_buffer(core.device, m_handle);
		m_handle = GL08_INVALID_HANDLE;
	}
}

Index * Gl08StaticIndexBufferData::lock(bool readOnly)
{
	m_lockedReadOnly = readOnly;
	m_mappedDirectly = false;

	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (m_handle != GL08_INVALID_HANDLE && core.api && core.device != GL08_INVALID_HANDLE && core.api->map_buffer)
	{
		void * ptr = NULL;
		if (core.api->map_buffer(core.device, m_handle, 0u, m_byteSize, &ptr) == GL08_OK && ptr != NULL)
		{
			m_mappedDirectly = true;
			return static_cast<Index *>(ptr);
		}
	}

	if (m_staging.size() != static_cast<size_t>(m_byteSize))
		m_staging.resize(static_cast<size_t>(m_byteSize));
	return m_staging.empty() ? NULL : reinterpret_cast<Index *>(&m_staging[0]);
}

void Gl08StaticIndexBufferData::unlock()
{
	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (m_mappedDirectly)
	{
		if (m_handle != GL08_INVALID_HANDLE && core.api && core.device != GL08_INVALID_HANDLE && core.api->unmap_buffer)
			core.api->unmap_buffer(core.device, m_handle);
		m_mappedDirectly = false;
		return;
	}

	if (!m_lockedReadOnly && m_handle != GL08_INVALID_HANDLE && !m_staging.empty() && core.api && core.device != GL08_INVALID_HANDLE && core.api->upload_buffer)
	{
		core.api->upload_buffer(core.device, m_handle, 0u, static_cast<uint64_t>(m_staging.size()), &m_staging[0]);
	}
}

// ======================================================================
// Gl08DynamicIndexBufferData
// ======================================================================

void Gl08DynamicIndexBufferData::setDefaultCapacityIndices(int numberOfIndices)
{
	if (numberOfIndices > 0)
		s_dynamicIbDefaultIndices = static_cast<uint64_t>(numberOfIndices);
}

Gl08DynamicIndexBufferData::Gl08DynamicIndexBufferData()
	: m_handle(GL08_INVALID_HANDLE)
	, m_capacityBytes(0u)
	, m_writeCursorBytes(0u)
	, m_pendingByteOffset(0u)
	, m_pendingByteSize(0u)
	, m_boundByteOffset(0u)
	, m_lastIndexCount(0)
	, m_mappedDirectly(false)
{
	ensureCapacity(s_dynamicIbDefaultIndices * static_cast<uint64_t>(sizeof(Index)));
}

Gl08DynamicIndexBufferData::~Gl08DynamicIndexBufferData()
{
	if (m_handle != GL08_INVALID_HANDLE)
	{
		const Gl08CoreBinding core = gl08GetCoreBinding();
		if (core.api && core.device != GL08_INVALID_HANDLE && core.api->destroy_buffer)
			core.api->destroy_buffer(core.device, m_handle);
		m_handle = GL08_INVALID_HANDLE;
	}
}

void Gl08DynamicIndexBufferData::ensureCapacity(uint64_t requiredBytes)
{
	if (requiredBytes <= m_capacityBytes && m_handle != GL08_INVALID_HANDLE)
		return;

	uint64_t newCap = (m_capacityBytes > 0u) ? m_capacityBytes : (s_dynamicIbDefaultIndices * static_cast<uint64_t>(sizeof(Index)));
	while (newCap < requiredBytes)
		newCap *= 2u;

	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (m_handle != GL08_INVALID_HANDLE && core.api && core.device != GL08_INVALID_HANDLE && core.api->destroy_buffer)
	{
		core.api->destroy_buffer(core.device, m_handle);
		m_handle = GL08_INVALID_HANDLE;
	}

	m_capacityBytes = newCap;
	m_writeCursorBytes = 0u;
	m_boundByteOffset = 0u;

	if (core.api && core.device != GL08_INVALID_HANDLE && core.api->create_buffer)
	{
		Gl08BufferDesc desc;
		std::memset(&desc, 0, sizeof(desc));
		desc.struct_size = static_cast<uint32_t>(sizeof(desc));
		desc.type = GL08_BUFFER_INDEX_DYNAMIC;
		desc.byte_size = m_capacityBytes;
		desc.stride_bytes = static_cast<uint32_t>(sizeof(Index));
		desc.cpu_writable = GL08_TRUE;
		desc.debug_name = "SWG_DynamicIB";

		if (core.api->create_buffer(core.device, &desc, &m_handle) != GL08_OK)
			m_handle = GL08_INVALID_HANDLE;
	}
}

Index * Gl08DynamicIndexBufferData::lock(int numberOfIndices)
{
	const uint64_t reqBytes = static_cast<uint64_t>((numberOfIndices > 0) ? numberOfIndices : 1) * static_cast<uint64_t>(sizeof(Index));
	if (reqBytes > m_capacityBytes)
		ensureCapacity(reqBytes);

	const uint64_t alignedCursor = alignUp(m_writeCursorBytes, sizeof(Index));
	m_pendingByteOffset = (alignedCursor + reqBytes > m_capacityBytes) ? 0u : alignedCursor;
	m_pendingByteSize = reqBytes;
	m_lastIndexCount = numberOfIndices;
	m_mappedDirectly = false;

	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (m_handle != GL08_INVALID_HANDLE && core.api && core.device != GL08_INVALID_HANDLE && core.api->map_buffer)
	{
		void * ptr = NULL;
		if (core.api->map_buffer(core.device, m_handle, m_pendingByteOffset, reqBytes, &ptr) == GL08_OK && ptr != NULL)
		{
			m_mappedDirectly = true;
			return static_cast<Index *>(ptr);
		}
	}

	if (m_staging.size() < static_cast<size_t>(reqBytes))
		m_staging.resize(static_cast<size_t>(reqBytes));
	return m_staging.empty() ? NULL : reinterpret_cast<Index *>(&m_staging[0]);
}

void Gl08DynamicIndexBufferData::unlock()
{
	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (m_mappedDirectly)
	{
		if (m_handle != GL08_INVALID_HANDLE && core.api && core.device != GL08_INVALID_HANDLE && core.api->unmap_buffer)
			core.api->unmap_buffer(core.device, m_handle);
		m_mappedDirectly = false;
	}
	else if (m_pendingByteSize > 0u && m_handle != GL08_INVALID_HANDLE && !m_staging.empty() && core.api && core.device != GL08_INVALID_HANDLE && core.api->upload_buffer)
	{
		core.api->upload_buffer(core.device, m_handle, m_pendingByteOffset, m_pendingByteSize, &m_staging[0]);
	}

	m_boundByteOffset = m_pendingByteOffset;
	m_writeCursorBytes = m_pendingByteOffset + m_pendingByteSize;
}

// ======================================================================
// Gl08TextureData
// ======================================================================

Gl08TextureData::Gl08TextureData(const Texture & texture, const TextureFormat * runtimeFormats, int numberOfRuntimeFormats)
	: m_texture(texture)
	, m_handle(GL08_INVALID_HANDLE)
	, m_nativeFormat((runtimeFormats && numberOfRuntimeFormats > 0) ? runtimeFormats[0] : TF_ARGB_8888)
	, m_width(static_cast<uint32_t>((texture.getWidth() > 0) ? texture.getWidth() : 1))
	, m_height(static_cast<uint32_t>((texture.getHeight() > 0) ? texture.getHeight() : 1))
	, m_depth(static_cast<uint32_t>((texture.getDepth() > 0) ? texture.getDepth() : 1))
	, m_mipLevels(static_cast<uint32_t>((texture.getMipmapLevelCount() > 0) ? texture.getMipmapLevelCount() : 1))
	, m_lockRowPitch(0u)
	, m_lockSlicePitch(0u)
	, m_lockArrayLayer(0u)
{
	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (core.api && core.device != GL08_INVALID_HANDLE && core.api->create_texture)
	{
		Gl08TextureDesc desc;
		std::memset(&desc, 0, sizeof(desc));
		desc.struct_size = static_cast<uint32_t>(sizeof(desc));

		if (texture.isCubeMap())
		{
			desc.dimension = GL08_TEX_CUBE;
			desc.depth_or_layers = 6u;
		}
		else if (texture.isVolumeMap())
		{
			desc.dimension = GL08_TEX_3D;
			desc.depth_or_layers = m_depth;
		}
		else
		{
			desc.dimension = GL08_TEX_2D;
			desc.depth_or_layers = 1u;
		}

		desc.format = gl08ToTextureFormat(m_nativeFormat);
		desc.width = m_width;
		desc.height = m_height;
		desc.mip_levels = m_mipLevels;
		desc.sample_count = 1u;

		uint32_t flags = GL08_TEX_FLAG_NONE;
		if (texture.isCubeMap())      flags |= GL08_TEX_FLAG_CUBEMAP;
		if (texture.isRenderTarget()) flags |= GL08_TEX_FLAG_RENDER_TARGET;
		if (texture.isDynamic())      flags |= GL08_TEX_FLAG_DYNAMIC;
		desc.flags = flags;
		desc.debug_name = texture.getName();

		const Gl08Result res = core.api->create_texture(core.device, &desc, &m_handle);
		if (res != GL08_OK)
			gl08Log(2, "Gl08TextureData: create_texture failed (%d) for '%s'", static_cast<int>(res), desc.debug_name ? desc.debug_name : "<unnamed>");
	}

	Gl08HandleRegistry::registerTexture(&m_texture, this);
}

Gl08TextureData::~Gl08TextureData()
{
	Gl08HandleRegistry::unregisterTexture(&m_texture);

	if (m_handle != GL08_INVALID_HANDLE)
	{
		const Gl08CoreBinding core = gl08GetCoreBinding();
		if (core.api && core.device != GL08_INVALID_HANDLE && core.api->destroy_texture)
			core.api->destroy_texture(core.device, m_handle);
		m_handle = GL08_INVALID_HANDLE;
	}
}

TextureFormat Gl08TextureData::getNativeFormat() const
{
	return m_nativeFormat;
}

void Gl08TextureData::copyFrom(
	int                         surfaceLevel,
	TextureGraphicsData const & rhs,
	int                         srcX,
	int                         srcY,
	int                         srcWidth,
	int                         srcHeight,
	int                         dstX,
	int                         dstY,
	int                         dstWidth,
	int                         dstHeight)
{
	// Note: gl08_c_abi.h v1 provides upload_texture & copy_render_target_to_texture
	// but no generic GPU texture-to-texture region blit yet. Tracked in README.md
	// for GL08_ABI_VERSION 2 (copy_texture_region).
	(void)surfaceLevel;
	(void)rhs;
	(void)srcX;
	(void)srcY;
	(void)srcWidth;
	(void)srcHeight;
	(void)dstX;
	(void)dstY;
	(void)dstWidth;
	(void)dstHeight;
}

void Gl08TextureData::lock(LockData & lockData)
{
	const uint32_t w = static_cast<uint32_t>((lockData.getWidth() > 0) ? lockData.getWidth() : 1);
	const uint32_t h = static_cast<uint32_t>((lockData.getHeight() > 0) ? lockData.getHeight() : 1);
	const uint32_t d = static_cast<uint32_t>((lockData.getDepth() > 0) ? lockData.getDepth() : 1);

	const uint32_t sliceBytes = gl08EstimateTextureSliceBytes(lockData.getFormat(), w, h, &m_lockRowPitch);
	m_lockSlicePitch = sliceBytes;
	m_lockArrayLayer = 0u;
	const uint32_t totalBytes = sliceBytes * d;

	m_lockStaging.resize(static_cast<size_t>(totalBytes));

#ifdef GL08_SHIM_HAS_TEXTURE_FRIEND
	// Requires `friend class Gl08TextureData;` on TextureGraphicsData::LockData
	// in clientGraphics/Texture.h (documented in Gl08Shim/README.md).
	lockData.m_pitch = static_cast<int>(m_lockRowPitch);
	lockData.m_slicePitch = static_cast<int>(m_lockSlicePitch);
	lockData.m_pixelData = m_lockStaging.empty() ? NULL : &m_lockStaging[0];
	if (lockData.m_cubeFace != CF_none)
		m_lockArrayLayer = static_cast<uint32_t>(gl08ToCubeFace(lockData.m_cubeFace));
#else
	static bool s_warned = false;
	if (!s_warned)
	{
		s_warned = true;
		gl08Log(1, "Gl08TextureData::lock: compile with GL08_SHIM_HAS_TEXTURE_FRIEND after adding friend class Gl08TextureData to Texture.h");
	}
#endif
}

void Gl08TextureData::unlock(LockData & lockData)
{
	if (!lockData.isReadOnly() && m_handle != GL08_INVALID_HANDLE && !m_lockStaging.empty())
	{
		const Gl08CoreBinding core = gl08GetCoreBinding();
		if (core.api && core.device != GL08_INVALID_HANDLE && core.api->upload_texture)
		{
			Gl08TextureUploadDesc upload;
			std::memset(&upload, 0, sizeof(upload));
			upload.struct_size = static_cast<uint32_t>(sizeof(upload));
			upload.mip_level = static_cast<uint32_t>((lockData.getLevel() > 0) ? lockData.getLevel() : 0);
			upload.array_layer_or_face = m_lockArrayLayer;
			upload.dst_x = static_cast<uint32_t>((lockData.getX() > 0) ? lockData.getX() : 0);
			upload.dst_y = static_cast<uint32_t>((lockData.getY() > 0) ? lockData.getY() : 0);
			upload.dst_z = static_cast<uint32_t>((lockData.getZ() > 0) ? lockData.getZ() : 0);
			upload.width = static_cast<uint32_t>((lockData.getWidth() > 0) ? lockData.getWidth() : 1);
			upload.height = static_cast<uint32_t>((lockData.getHeight() > 0) ? lockData.getHeight() : 1);
			upload.depth = static_cast<uint32_t>((lockData.getDepth() > 0) ? lockData.getDepth() : 1);
			upload.row_pitch_bytes = m_lockRowPitch;
			upload.slice_pitch_bytes = m_lockSlicePitch;
			upload.data_size_bytes = static_cast<uint32_t>(m_lockStaging.size());
			upload.data = &m_lockStaging[0];

			core.api->upload_texture(core.device, m_handle, &upload);
		}
	}

#ifdef GL08_SHIM_HAS_TEXTURE_FRIEND
	lockData.m_pixelData = NULL;
	lockData.m_pitch = 0;
	lockData.m_slicePitch = 0;
#endif
	m_lockStaging.clear();
}

// ======================================================================
// Shader Wrappers
// ======================================================================

Gl08ShaderImplementationData::Gl08ShaderImplementationData(const ShaderImplementation & shaderImplementation)
	: m_implementation(shaderImplementation)
	, m_templateHash(fnv1a64(shaderImplementation.getName()))
	, m_passCount(0)
	, m_isOpaqueSolid(false)
{
	// ShaderImplementation::getNumberOfPasses() and isOpaqueSolid() are
	// non-inline, non-DLLEXPORT methods defined in clientGraphics.lib (not
	// linked by renderer DLLs, matching Direct3d9_vsps.vcxproj). Avoid
	// calling them directly; exact values require friend access in
	// ShaderImplementation.h (like Direct3d9_ShaderImplementationData) or
	// DLL exports. getName() is inline in ShaderImplementation.h.
	Gl08HandleRegistry::registerShaderImpl(&m_implementation, this);
}

Gl08ShaderImplementationData::~Gl08ShaderImplementationData()
{
	Gl08HandleRegistry::unregisterShaderImpl(&m_implementation);
}

Gl08VertexShaderData::Gl08VertexShaderData(const ShaderImplementationPassVertexShader & vertexShader)
	: m_vertexShader(vertexShader)
	, m_handle(GL08_INVALID_HANDLE)
{
	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (core.api && core.device != GL08_INVALID_HANDLE && core.api->create_shader && vertexShader.m_text && vertexShader.m_textLength > 0)
	{
		Gl08ShaderDesc desc;
		std::memset(&desc, 0, sizeof(desc));
		desc.struct_size = static_cast<uint32_t>(sizeof(desc));
		desc.stage = GL08_STAGE_VERTEX;
		desc.bytecode_kind = GL08_BYTECODE_D3D9_SM1_3;
		desc.bytecode_size = static_cast<uint64_t>(vertexShader.m_textLength);
		desc.bytecode_data = vertexShader.m_text;
		desc.entry_point = "main";
		desc.debug_name = vertexShader.m_fileName.getString();

		if (core.api->create_shader(core.device, &desc, &m_handle) != GL08_OK)
			m_handle = GL08_INVALID_HANDLE;
	}

	Gl08HandleRegistry::registerVertexShader(&m_vertexShader, this);
}

Gl08VertexShaderData::~Gl08VertexShaderData()
{
	Gl08HandleRegistry::unregisterVertexShader(&m_vertexShader);

	if (m_handle != GL08_INVALID_HANDLE)
	{
		const Gl08CoreBinding core = gl08GetCoreBinding();
		if (core.api && core.device != GL08_INVALID_HANDLE && core.api->destroy_shader)
			core.api->destroy_shader(core.device, m_handle);
		m_handle = GL08_INVALID_HANDLE;
	}
}

Gl08PixelShaderProgramData::Gl08PixelShaderProgramData(const ShaderImplementationPassPixelShaderProgram & pixelShaderProgram)
	: m_pixelShaderProgram(pixelShaderProgram)
	, m_handle(GL08_INVALID_HANDLE)
{
	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (core.api && core.device != GL08_INVALID_HANDLE && core.api->create_shader && pixelShaderProgram.m_exe)
	{
		// Scan D3D9 token stream up to END token (0x0000FFFF) to measure byte size
		const DWORD * tokens = pixelShaderProgram.m_exe;
		size_t dwordCount = 0u;
		while (dwordCount < 16384u)
		{
			const DWORD t = tokens[dwordCount++];
			if (t == 0x0000FFFFu)
				break;
		}

		Gl08ShaderDesc desc;
		std::memset(&desc, 0, sizeof(desc));
		desc.struct_size = static_cast<uint32_t>(sizeof(desc));
		desc.stage = GL08_STAGE_PIXEL;
		desc.bytecode_kind = GL08_BYTECODE_D3D9_SM1_3;
		desc.bytecode_size = static_cast<uint64_t>(dwordCount * sizeof(DWORD));
		desc.bytecode_data = tokens;
		desc.entry_point = "main";
		desc.debug_name = pixelShaderProgram.m_fileName.getString();

		if (core.api->create_shader(core.device, &desc, &m_handle) != GL08_OK)
			m_handle = GL08_INVALID_HANDLE;
	}

	Gl08HandleRegistry::registerPixelShader(&m_pixelShaderProgram, this);
}

Gl08PixelShaderProgramData::~Gl08PixelShaderProgramData()
{
	Gl08HandleRegistry::unregisterPixelShader(&m_pixelShaderProgram);

	if (m_handle != GL08_INVALID_HANDLE)
	{
		const Gl08CoreBinding core = gl08GetCoreBinding();
		if (core.api && core.device != GL08_INVALID_HANDLE && core.api->destroy_shader)
			core.api->destroy_shader(core.device, m_handle);
		m_handle = GL08_INVALID_HANDLE;
	}
}

// ======================================================================
// Gl08StaticShaderData
// ======================================================================

Gl08StaticShaderData::Gl08StaticShaderData(const StaticShader & shader)
	: m_shader(shader)
	, m_materialHandle(GL08_INVALID_HANDLE)
	, m_materialHash(0u)
	, m_textureSortKey(s_nextTextureSortKey++)
{
	Gl08MaterialDesc desc;
	populateMaterialDesc(shader, desc);
	m_materialHash = desc.material_hash;

	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (core.api && core.device != GL08_INVALID_HANDLE && core.api->create_material)
	{
		if (core.api->create_material(core.device, &desc, &m_materialHandle) != GL08_OK)
			m_materialHandle = GL08_INVALID_HANDLE;
	}

	Gl08HandleRegistry::registerStaticShader(&m_shader, this);
}

Gl08StaticShaderData::~Gl08StaticShaderData()
{
	Gl08HandleRegistry::unregisterStaticShader(&m_shader);

	if (m_materialHandle != GL08_INVALID_HANDLE)
	{
		const Gl08CoreBinding core = gl08GetCoreBinding();
		if (core.api && core.device != GL08_INVALID_HANDLE && core.api->destroy_material)
			core.api->destroy_material(core.device, m_materialHandle);
		m_materialHandle = GL08_INVALID_HANDLE;
	}
}

void Gl08StaticShaderData::update(const StaticShader & shader)
{
	Gl08MaterialDesc desc;
	populateMaterialDesc(shader, desc);
	m_materialHash = desc.material_hash;

	const Gl08CoreBinding core = gl08GetCoreBinding();
	if (m_materialHandle != GL08_INVALID_HANDLE && core.api && core.device != GL08_INVALID_HANDLE && core.api->update_material)
	{
		core.api->update_material(core.device, m_materialHandle, &desc);
	}
}

int Gl08StaticShaderData::getTextureSortKey() const
{
	return m_textureSortKey;
}

void Gl08StaticShaderData::populateMaterialDesc(const StaticShader & shader, Gl08MaterialDesc & outDesc)
{
	std::memset(&outDesc, 0, sizeof(outDesc));
	outDesc.struct_size = static_cast<uint32_t>(sizeof(outDesc));

	const char * templateName = shader.getStaticShaderTemplate().getName().getString();
	outDesc.shader_template_path = templateName;
	outDesc.material_hash = fnv1a64(templateName);

	// Shader program handles (safe 0 / GL08_INVALID_HANDLE fallback when absent).
	outDesc.vertex_shader = GL08_INVALID_HANDLE;
	outDesc.pixel_shader  = GL08_INVALID_HANDLE;

#ifdef GL08_SHIM_HAS_SHADER_FRIEND
	// Mirrors Direct3d9_StaticShaderData's friend traversal because
	// StaticShaderTemplate::getShaderEffect() and
	// ShaderEffect::getActiveShaderImplementation() are non-inline, non-DLLEXPORT
	// methods in clientGraphics.lib (not linked by renderer DLLs; see W4-07).
	// Enable GL08_SHIM_HAS_SHADER_FRIEND after adding
	// `friend class Gl08StaticShaderData;` to StaticShaderTemplate.h,
	// ShaderEffect.h, and ShaderImplementation.h.
	const StaticShaderTemplate & sst = shader.getStaticShaderTemplate();
	const ShaderEffect * effect = sst.m_effect;
	const ShaderImplementation * impl = effect ? effect->m_implementation : NULL;
	if (impl && impl->m_pass && !impl->m_pass->empty())
	{
		// Keep VS and PS paired from the same pass (first pass yielding a valid handle).
		for (size_t i = 0u; i < impl->m_pass->size(); ++i)
		{
			const ShaderImplementation::Pass * pass = (*impl->m_pass)[i];
			if (!pass)
				continue;

			const Gl08ShaderHandle vsHandle = lookupVertexShaderHandle(pass->m_vertexShader);
			const Gl08ShaderHandle psHandle = (pass->m_pixelShader && pass->m_pixelShader->m_program)
				? lookupPixelShaderHandle(pass->m_pixelShader->m_program)
				: GL08_INVALID_HANDLE;

			if (vsHandle != GL08_INVALID_HANDLE || psHandle != GL08_INVALID_HANDLE)
			{
				outDesc.vertex_shader = vsHandle;
				outDesc.pixel_shader  = psHandle;
				break;
			}
		}
	}
#endif

	// Standard SWG texture slots -> PBR material handles
	outDesc.tex_albedo        = lookupTextureHandle(shader, kTagMAIN);
	outDesc.tex_normal        = lookupTextureHandle(shader, kTagNRML);
	outDesc.tex_orm           = lookupTextureHandle(shader, kTagSPEC);
	outDesc.tex_emissive      = lookupTextureHandle(shader, kTagEMIS);
	outDesc.tex_detail_normal = lookupTextureHandle(shader, kTagDETA);
	outDesc.tex_subsurface    = lookupTextureHandle(shader, kTagSUBS);

	// Default PBR factors
	outDesc.base_color_factor.x = 1.0f;
	outDesc.base_color_factor.y = 1.0f;
	outDesc.base_color_factor.z = 1.0f;
	outDesc.base_color_factor.w = 1.0f;
	outDesc.metallic_factor = 0.0f;
	outDesc.roughness_factor = 0.7f;
	outDesc.normal_scale = 1.0f;
	outDesc.ior = 1.5f;

	Material mat;
	if (shader.getMaterial(kTagMAIN, mat))
	{
		const VectorArgb & diff = mat.getDiffuseColor();
		const VectorArgb & emis = mat.getEmissiveColor();
		outDesc.base_color_factor.x = diff.r;
		outDesc.base_color_factor.y = diff.g;
		outDesc.base_color_factor.z = diff.b;
		outDesc.base_color_factor.w = diff.a;
		outDesc.emissive_factor.x = emis.r;
		outDesc.emissive_factor.y = emis.g;
		outDesc.emissive_factor.z = emis.b;
		outDesc.emissive_factor.w = (emis.r > 0.0f || emis.g > 0.0f || emis.b > 0.0f) ? 1.0f : 0.0f;
		if (outDesc.emissive_factor.w > 0.0f)
			outDesc.domain_flags |= GL08_MAT_FLAG_EMISSIVE;
	}

	uint8 alphaRef = 0u;
	if (shader.getAlphaTestReferenceValue(kTagMAIN, alphaRef))
	{
		outDesc.alpha_cutoff = static_cast<float>(alphaRef) / 255.0f;
		outDesc.domain_flags |= GL08_MAT_FLAG_ALPHA_TESTED;
	}

	if (shader.obeysCustomizationData())
		outDesc.domain_flags |= GL08_MAT_FLAG_CSHD_CUSTOMIZABLE;

	if (!shader.getStaticShaderTemplate().castsShadows())
		outDesc.domain_flags |= GL08_MAT_FLAG_NO_SHADOW_CAST;
}

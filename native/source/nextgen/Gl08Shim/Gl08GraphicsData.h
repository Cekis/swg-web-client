// ======================================================================
//
// Gl08GraphicsData.h
//
// Lightweight *GraphicsData wrapper subclasses for the thin VS2013 (v120)
// gl08_r.dll ABI-firewall shim.
//
// Every resource object stores ONLY pure POD 64-bit handles owned by
// gl08_core.dll (via ../Gl08Abi/gl08_c_abi.h). Zero Vulkan headers,
// zero modern C++20 types, strict VS2013 (v120) C++11 compliance.
//
// ======================================================================

#ifndef INCLUDED_Gl08GraphicsData_H
#define INCLUDED_Gl08GraphicsData_H

// ======================================================================

#include "../Gl08Abi/gl08_c_abi.h"

#include "clientGraphics/DynamicIndexBuffer.h"
#include "clientGraphics/DynamicVertexBuffer.h"
#include "clientGraphics/Graphics.def"
#include "clientGraphics/ShaderImplementation.h"
#include "clientGraphics/StaticIndexBuffer.h"
#include "clientGraphics/StaticShader.h"
#include "clientGraphics/StaticVertexBuffer.h"
#include "clientGraphics/Texture.def"
#include "clientGraphics/Texture.h"
#include "clientGraphics/VertexBufferDescriptor.h"
#include "clientGraphics/VertexBufferFormat.h"
#include "clientGraphics/VertexBufferVector.h"
#include "sharedFoundation/Tag.h"

#include <stdint.h>
#include <vector>

// ======================================================================
// Core-API Context Access (implemented in Gl08Shim.cpp)
// ======================================================================

struct Gl08CoreBinding
{
	const Gl08CoreApi * api;
	Gl08DeviceHandle    device;
};

Gl08CoreBinding gl08GetCoreBinding();
void            gl08Log(int32_t level, const char * fmt, ...);

// ======================================================================
// Enum Conversion Helpers (SWG -> Pure-C ABI v1)
// ======================================================================

Gl08TextureFormat    gl08ToTextureFormat(TextureFormat format);
TextureFormat        gl08FromTextureFormat(Gl08TextureFormat format);
Gl08CubeFace         gl08ToCubeFace(CubeFace face);
Gl08FillMode         gl08ToFillMode(GlFillMode mode);
Gl08CullMode         gl08ToCullMode(GlCullMode mode);
Gl08ScreenshotFormat gl08ToScreenshotFormat(GlScreenShotFormat fmt);
uint32_t             gl08EstimateTextureSliceBytes(TextureFormat format, uint32_t width, uint32_t height, uint32_t * outRowPitch);
uint32_t             gl08BuildVertexElements(const VertexBufferFormat & format, const VertexBufferDescriptor & desc, uint16_t stream, Gl08VertexElement * outElements, uint32_t maxElements);

// ======================================================================
// Vertex Buffer Descriptor & Declaration Cache
//
// Computes SWG-compatible VertexBufferDescriptor byte layouts (matching
// Direct3d9_VertexBufferDescriptorMap) and caches Gl08VertexDeclHandle
// objects created by gl08_core.dll.
// ======================================================================

class Gl08VertexDescriptorCache
{
public:
	static void install();
	static void remove();

	static const VertexBufferDescriptor & getDescriptor(const VertexBufferFormat & format);
	static Gl08VertexDeclHandle           getVertexDecl(const VertexBufferFormat & format);
	static void                           invalidateDeviceHandles();

private:
	Gl08VertexDescriptorCache();
};

// ======================================================================
// Side-Table Handle Registry
//
// Maps SWG engine buffer/shader/vector pointers to their Gl08*Data
// wrappers without modifying existing engine headers to add friend
// declarations. (When integrating into the SWG build, README.md documents
// the optional friend-class declarations for zero-lookup access.)
// ======================================================================

class Gl08StaticVertexBufferData;
class Gl08DynamicVertexBufferData;
class Gl08VertexBufferVectorData;
class Gl08StaticIndexBufferData;
class Gl08DynamicIndexBufferData;
class Gl08TextureData;
class Gl08StaticShaderData;
class Gl08ShaderImplementationData;
class Gl08VertexShaderData;
class Gl08PixelShaderProgramData;

class Gl08HandleRegistry
{
public:
	static void install();
	static void remove();

	static void registerStaticVB(const StaticVertexBuffer * key, Gl08StaticVertexBufferData * data);
	static void unregisterStaticVB(const StaticVertexBuffer * key);
	static Gl08StaticVertexBufferData * findStaticVB(const HardwareVertexBuffer * key);

	static void registerDynamicVB(const DynamicVertexBuffer * key, Gl08DynamicVertexBufferData * data);
	static void unregisterDynamicVB(const DynamicVertexBuffer * key);
	static Gl08DynamicVertexBufferData * findDynamicVB(const HardwareVertexBuffer * key);

	static void registerVBVector(const VertexBufferVector * key, Gl08VertexBufferVectorData * data);
	static void unregisterVBVector(const VertexBufferVector * key);
	static Gl08VertexBufferVectorData * findVBVector(const VertexBufferVector * key);

	static void registerStaticIB(const StaticIndexBuffer * key, Gl08StaticIndexBufferData * data);
	static void unregisterStaticIB(const StaticIndexBuffer * key);
	static Gl08StaticIndexBufferData * findStaticIB(const HardwareIndexBuffer * key);

	static void registerDynamicIB(const DynamicIndexBuffer * key, Gl08DynamicIndexBufferData * data);
	static void unregisterDynamicIB(const DynamicIndexBuffer * key);
	static Gl08DynamicIndexBufferData * findDynamicIB(const HardwareIndexBuffer * key);

	static void registerTexture(const Texture * key, Gl08TextureData * data);
	static void unregisterTexture(const Texture * key);
	static Gl08TextureData * findTexture(const Texture * key);

	static void registerStaticShader(const StaticShader * key, Gl08StaticShaderData * data);
	static void unregisterStaticShader(const StaticShader * key);
	static Gl08StaticShaderData * findStaticShader(const StaticShader * key);

	static void registerShaderImpl(const ShaderImplementation * key, Gl08ShaderImplementationData * data);
	static void unregisterShaderImpl(const ShaderImplementation * key);
	static Gl08ShaderImplementationData * findShaderImpl(const ShaderImplementation * key);

	static void registerVertexShader(const ShaderImplementationPassVertexShader * key, Gl08VertexShaderData * data);
	static void unregisterVertexShader(const ShaderImplementationPassVertexShader * key);
	static Gl08VertexShaderData * findVertexShader(const ShaderImplementationPassVertexShader * key);

	static void registerPixelShader(const ShaderImplementationPassPixelShaderProgram * key, Gl08PixelShaderProgramData * data);
	static void unregisterPixelShader(const ShaderImplementationPassPixelShaderProgram * key);
	static Gl08PixelShaderProgramData * findPixelShader(const ShaderImplementationPassPixelShaderProgram * key);

private:
	Gl08HandleRegistry();
};

// ======================================================================
// StaticVertexBuffer Wrapper
// ======================================================================

class Gl08StaticVertexBufferData : public StaticVertexBufferGraphicsData
{
public:
	explicit Gl08StaticVertexBufferData(const StaticVertexBuffer & vertexBuffer);
	virtual ~Gl08StaticVertexBufferData() override;

	virtual const VertexBufferDescriptor & getDescriptor() const override;
	virtual int                            getSortKey() override;
	virtual void *                         lock(bool readOnly) override;
	virtual void                           unlock() override;

	Gl08BufferHandle     getBufferHandle() const     { return m_handle; }
	Gl08VertexDeclHandle getVertexDeclHandle() const { return m_declHandle; }
	uint32_t             getStrideBytes() const      { return static_cast<uint32_t>(m_descriptor.vertexSize); }
	uint64_t             getByteSize() const         { return m_byteSize; }
	int                  getVertexCount() const      { return m_vertexCount; }

private:
	Gl08StaticVertexBufferData(const Gl08StaticVertexBufferData &);
	Gl08StaticVertexBufferData & operator=(const Gl08StaticVertexBufferData &);

	const StaticVertexBuffer &     m_vertexBuffer;
	const VertexBufferDescriptor & m_descriptor;
	Gl08BufferHandle               m_handle;
	Gl08VertexDeclHandle           m_declHandle;
	uint64_t                       m_byteSize;
	int                            m_vertexCount;
	int                            m_sortKey;
	bool                           m_mappedDirectly;
	bool                           m_lockedReadOnly;
	std::vector<uint8_t>           m_staging;
};

// ======================================================================
// DynamicVertexBuffer Wrapper
// ======================================================================

class Gl08DynamicVertexBufferData : public DynamicVertexBufferGraphicsData
{
public:
	explicit Gl08DynamicVertexBufferData(const DynamicVertexBuffer & vertexBuffer);
	virtual ~Gl08DynamicVertexBufferData() override;

	virtual void *                         lock(int numberOfVertices, bool forceDiscard) override;
	virtual void                           unlock() override;
	virtual void                           unlock(int numberOfVertices) override;
	virtual const VertexBufferDescriptor & getDescriptor() const override;
	virtual int                            getNumberOfLockableDynamicVertices(bool withDiscard) override;
	virtual int                            getSortKey() override;

	Gl08BufferHandle     getBufferHandle() const     { return m_handle; }
	Gl08VertexDeclHandle getVertexDeclHandle() const { return m_declHandle; }
	uint32_t             getStrideBytes() const      { return static_cast<uint32_t>(m_descriptor.vertexSize); }
	uint64_t             getCurrentByteOffset() const { return m_boundByteOffset; }
	int                  getCurrentVertexCount() const { return m_lastVertexCount; }

private:
	Gl08DynamicVertexBufferData(const Gl08DynamicVertexBufferData &);
	Gl08DynamicVertexBufferData & operator=(const Gl08DynamicVertexBufferData &);

	void ensureCapacity(uint64_t requiredBytes);

	const DynamicVertexBuffer &    m_vertexBuffer;
	const VertexBufferDescriptor & m_descriptor;
	Gl08BufferHandle               m_handle;
	Gl08VertexDeclHandle           m_declHandle;
	uint64_t                       m_capacityBytes;
	uint64_t                       m_writeCursorBytes;
	uint64_t                       m_pendingByteOffset;
	uint64_t                       m_pendingByteSize;
	uint64_t                       m_boundByteOffset;
	int                            m_lastVertexCount;
	int                            m_sortKey;
	bool                           m_mappedDirectly;
	std::vector<uint8_t>           m_staging;
};

// ======================================================================
// VertexBufferVector Wrapper (Multi-Stream Bindings)
// ======================================================================

class Gl08VertexBufferVectorData : public VertexBufferVectorGraphicsData
{
public:
	explicit Gl08VertexBufferVectorData(const VertexBufferVector & vbVector);
	virtual ~Gl08VertexBufferVectorData() override;

	const VertexBufferVector & getVector() const { return m_vbVector; }

	// Populated lazily or explicitly when multi-stream friend access is enabled
	uint32_t buildStreamBindings(Gl08VertexStreamBinding * outStreams, uint32_t maxStreams) const;
	void     setStreamBuffer(uint32_t streamIndex, Gl08BufferHandle buffer, uint64_t byteOffset, uint32_t strideBytes);

private:
	Gl08VertexBufferVectorData(const Gl08VertexBufferVectorData &);
	Gl08VertexBufferVectorData & operator=(const Gl08VertexBufferVectorData &);

	const VertexBufferVector & m_vbVector;
	Gl08VertexStreamBinding    m_streams[GL08_MAX_VERTEX_STREAMS];
	uint32_t                   m_streamCount;
};

// ======================================================================
// StaticIndexBuffer Wrapper
// ======================================================================

class Gl08StaticIndexBufferData : public StaticIndexBufferGraphicsData
{
public:
	explicit Gl08StaticIndexBufferData(const StaticIndexBuffer & indexBuffer);
	virtual ~Gl08StaticIndexBufferData() override;

	virtual Index * lock(bool readOnly) override;
	virtual void    unlock() override;

	Gl08BufferHandle getBufferHandle() const { return m_handle; }
	uint64_t         getByteSize() const     { return m_byteSize; }
	int              getIndexCount() const   { return m_indexCount; }

private:
	Gl08StaticIndexBufferData(const Gl08StaticIndexBufferData &);
	Gl08StaticIndexBufferData & operator=(const Gl08StaticIndexBufferData &);

	const StaticIndexBuffer & m_indexBuffer;
	Gl08BufferHandle          m_handle;
	uint64_t                  m_byteSize;
	int                       m_indexCount;
	bool                      m_mappedDirectly;
	bool                      m_lockedReadOnly;
	std::vector<uint8_t>      m_staging;
};

// ======================================================================
// DynamicIndexBuffer Wrapper
// ======================================================================

class Gl08DynamicIndexBufferData : public DynamicIndexBufferGraphicsData
{
public:
	Gl08DynamicIndexBufferData();
	virtual ~Gl08DynamicIndexBufferData() override;

	virtual Index * lock(int numberOfIndices) override;
	virtual void    unlock() override;

	Gl08BufferHandle getBufferHandle() const      { return m_handle; }
	uint64_t         getCurrentByteOffset() const { return m_boundByteOffset; }
	int              getCurrentIndexCount() const { return m_lastIndexCount; }

	static void setDefaultCapacityIndices(int numberOfIndices);

private:
	Gl08DynamicIndexBufferData(const Gl08DynamicIndexBufferData &);
	Gl08DynamicIndexBufferData & operator=(const Gl08DynamicIndexBufferData &);

	void ensureCapacity(uint64_t requiredBytes);

	Gl08BufferHandle     m_handle;
	uint64_t             m_capacityBytes;
	uint64_t             m_writeCursorBytes;
	uint64_t             m_pendingByteOffset;
	uint64_t             m_pendingByteSize;
	uint64_t             m_boundByteOffset;
	int                  m_lastIndexCount;
	bool                 m_mappedDirectly;
	std::vector<uint8_t> m_staging;
};

// ======================================================================
// Texture Wrapper
// ======================================================================

class Gl08TextureData : public TextureGraphicsData
{
public:
	Gl08TextureData(const Texture & texture, const TextureFormat * runtimeFormats, int numberOfRuntimeFormats);
	virtual ~Gl08TextureData() override;

	virtual void copyFrom(
		int                         surfaceLevel,
		TextureGraphicsData const & rhs,
		int                         srcX,
		int                         srcY,
		int                         srcWidth,
		int                         srcHeight,
		int                         dstX,
		int                         dstY,
		int                         dstWidth,
		int                         dstHeight) override;

	Gl08TextureHandle getTextureHandle() const { return m_handle; }
	TextureFormat     getFormat() const        { return m_nativeFormat; }
	uint32_t          getWidth() const         { return m_width; }
	uint32_t          getHeight() const        { return m_height; }
	uint32_t          getDepth() const         { return m_depth; }
	uint32_t          getMipLevels() const     { return m_mipLevels; }

private:
	virtual TextureFormat getNativeFormat() const override;
	virtual void          lock(LockData & lockData) override;
	virtual void          unlock(LockData & lockData) override;

	Gl08TextureData(const Gl08TextureData &);
	Gl08TextureData & operator=(const Gl08TextureData &);

	const Texture &      m_texture;
	Gl08TextureHandle    m_handle;
	TextureFormat        m_nativeFormat;
	uint32_t             m_width;
	uint32_t             m_height;
	uint32_t             m_depth;
	uint32_t             m_mipLevels;
	std::vector<uint8_t> m_lockStaging;
	uint32_t             m_lockRowPitch;
	uint32_t             m_lockSlicePitch;
	uint32_t             m_lockArrayLayer;
};

// ======================================================================
// Shader Wrapper Subclasses
// ======================================================================

class Gl08ShaderImplementationData : public ShaderImplementationGraphicsData
{
public:
	explicit Gl08ShaderImplementationData(const ShaderImplementation & shaderImplementation);
	virtual ~Gl08ShaderImplementationData() override;

	uint64_t getTemplateHash() const { return m_templateHash; }
	int      getPassCount() const    { return m_passCount; }
	bool     isOpaqueSolid() const   { return m_isOpaqueSolid; }

private:
	const ShaderImplementation & m_implementation;
	uint64_t                     m_templateHash;
	int                          m_passCount;
	bool                         m_isOpaqueSolid;
};

class Gl08VertexShaderData : public ShaderImplementationPassVertexShaderGraphicsData
{
public:
	explicit Gl08VertexShaderData(const ShaderImplementationPassVertexShader & vertexShader);
	virtual ~Gl08VertexShaderData() override;

	Gl08ShaderHandle getShaderHandle() const { return m_handle; }

private:
	const ShaderImplementationPassVertexShader & m_vertexShader;
	Gl08ShaderHandle                             m_handle;
};

class Gl08PixelShaderProgramData : public ShaderImplementationPassPixelShaderProgramGraphicsData
{
public:
	explicit Gl08PixelShaderProgramData(const ShaderImplementationPassPixelShaderProgram & pixelShaderProgram);
	virtual ~Gl08PixelShaderProgramData() override;

	Gl08ShaderHandle getShaderHandle() const { return m_handle; }

private:
	const ShaderImplementationPassPixelShaderProgram & m_pixelShaderProgram;
	Gl08ShaderHandle                                   m_handle;
};

class Gl08StaticShaderData : public StaticShaderGraphicsData
{
public:
	explicit Gl08StaticShaderData(const StaticShader & shader);
	virtual ~Gl08StaticShaderData() override;

	virtual void update(const StaticShader & shader) override;
	virtual int  getTextureSortKey() const override;

	Gl08MaterialHandle getMaterialHandle() const { return m_materialHandle; }
	uint64_t           getMaterialHash() const   { return m_materialHash; }

private:
	Gl08StaticShaderData(const Gl08StaticShaderData &);
	Gl08StaticShaderData & operator=(const Gl08StaticShaderData &);

	void populateMaterialDesc(const StaticShader & shader, Gl08MaterialDesc & outDesc);

	const StaticShader & m_shader;
	Gl08MaterialHandle   m_materialHandle;
	uint64_t             m_materialHash;
	int                  m_textureSortKey;
};

// ======================================================================

#endif // INCLUDED_Gl08GraphicsData_H

// ======================================================================
//
// Direct3d9_PixelShaderProgramData.h
// Copyright 2002, Sony Online Entertainment Inc.
// All Rights Reserved.
//
// ======================================================================

#ifndef INCLUDED_Direct3d9_PixelShaderProgramData_H
#define INCLUDED_Direct3d9_PixelShaderProgramData_H

#ifdef VSPS

// ======================================================================

struct IDirect3DPixelShader9;

#include "Direct3d9_ShaderCache.h"
#include "clientGraphics/ShaderImplementation.h"

// ======================================================================

class Direct3d9_PixelShaderProgramData : public ShaderImplementationPassPixelShaderProgramGraphicsData
{
public:

	static bool supportsShaderModel3();
	static IDirect3DPixelShader9 * compileNextGenPS(
		char const * hlsl,
		char const * entryPoint = "main",
		char const * profile = "ps_3_0",
		Direct3d9_ShaderCache::Macro const * defines = NULL,
		unsigned long compileFlags = 0,
		char * errorBuffer = NULL,
		unsigned int errorBufferSize = 0
	);

public:

	Direct3d9_PixelShaderProgramData(ShaderImplementation::Pass::PixelShader::Program const & pixelShaderProgram);
	virtual ~Direct3d9_PixelShaderProgramData();

	IDirect3DPixelShader9 * getPixelShader() const;
	unsigned terrainVariant44() const { return m_terrainVariant44; }
	IDirect3DPixelShader9 * mirrorTerrain44(unsigned passes, unsigned mode) const
	{
		return passes == m_mirrorPasses44 ? (mode == 2u ? m_mirrorMask44 : m_mirrorTerrain44) : NULL;
	}
	IDirect3DPixelShader9 * getLedgeShader() const { return m_ledgeShader; }
	IDirect3DPixelShader9 * getReliefShader() const { return m_reliefShader; }
	IDirect3DPixelShader9 * getMasonryShader() const { return m_masonryShader; }
	bool                    isShaderModel3() const;
	uint32                  getShaderVersionToken() const;

private:

	IDirect3DPixelShader9 * m_pixelShader;
	IDirect3DPixelShader9 * m_mirrorTerrain44;
	IDirect3DPixelShader9 * m_mirrorMask44;
	unsigned m_mirrorPasses44;
	unsigned m_terrainVariant44;
	IDirect3DPixelShader9 * m_masonryShader;
	IDirect3DPixelShader9 * m_reliefShader;
	IDirect3DPixelShader9 * m_ledgeShader;
	uint32                  m_shaderVersionToken;
	bool                    m_isShaderModel3;
};

// ======================================================================

inline IDirect3DPixelShader9 * Direct3d9_PixelShaderProgramData::getPixelShader() const
{
	return m_pixelShader;
}

// ----------------------------------------------------------------------

inline bool Direct3d9_PixelShaderProgramData::isShaderModel3() const
{
	return m_isShaderModel3;
}

// ----------------------------------------------------------------------

inline uint32 Direct3d9_PixelShaderProgramData::getShaderVersionToken() const
{
	return m_shaderVersionToken;
}

// ======================================================================

#endif
#endif

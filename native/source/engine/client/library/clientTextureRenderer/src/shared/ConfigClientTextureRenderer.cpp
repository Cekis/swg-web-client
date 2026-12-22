// ======================================================================
//
// ConfigClientTextureRenderer.cpp
// Copyright 2002 Sony Online Entertainment, Inc.
// All Rights Reserved.
//
// ======================================================================

#include "clientTextureRenderer/FirstClientTextureRenderer.h"
#include "clientTextureRenderer/ConfigClientTextureRenderer.h"

#include "sharedFoundation/ConfigFile.h"

//===================================================================

namespace
{
	bool  s_disableTextureBaking;
	int   s_bakedTextureMaxDimension = 2048;
	bool  s_linearizePaletteDyes = false;

	int sanitizeBakedTextureMaxDimension(int value)
	{
		if (value < 256)
			return 256;
		if (value > 4096)
			return 4096;

		int powerOfTwo = 256;
		while ((powerOfTwo << 1) <= value)
			powerOfTwo <<= 1;

		return powerOfTwo;
	}
}

//===================================================================

#define KEY_BOOL(a,b)     (s_ ## a = ConfigFile::getKeyBool("ClientTextureRenderer", #a, b))
// #define REGISTER_BOOL(a)   DebugFlags::registerFlag(s_ ## a, "ClientAnimation", #a)
#define KEY_INT(a,b)      (s_ ## a = ConfigFile::getKeyInt("ClientTextureRenderer", #a, b))
// #define KEY_FLOAT(a,b)  (s_ ## a = ConfigFile::getKeyFloat("ClientAnimation", #a, b))
// #define KEY_STRING(a,b) (s_ ## a = ConfigFile::getKeyString("ClientAnimation", #a, b))

//===================================================================

void ConfigClientTextureRenderer::install(void)
{
	KEY_BOOL(disableTextureBaking, false);
	KEY_INT(bakedTextureMaxDimension, 2048);
	s_bakedTextureMaxDimension = sanitizeBakedTextureMaxDimension(s_bakedTextureMaxDimension);
	KEY_BOOL(linearizePaletteDyes, false);
}

// ----------------------------------------------------------------------

bool ConfigClientTextureRenderer::getDisableTextureBaking()
{
	return s_disableTextureBaking;
}

// ----------------------------------------------------------------------

int ConfigClientTextureRenderer::getBakedTextureMaxDimension()
{
	return s_bakedTextureMaxDimension;
}

// ----------------------------------------------------------------------

bool ConfigClientTextureRenderer::getLinearizePaletteDyes()
{
	return s_linearizePaletteDyes;
}

//===================================================================

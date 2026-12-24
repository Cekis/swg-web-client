// ======================================================================
//
// DetailError.h
//
// Detail level by the error that can be seen. The rebuilt levels of the remaster are named <mesh>_p1.msh to _p9.msh, and
// their detail file gives the distance from which each stays below half a pixel, for a picture 3840 wide seen under 60
// degrees. Files with other levels carry the distances of 2003, which say nothing about pixels.
//
// ======================================================================

#ifndef INCLUDED_DetailError_H
#define INCLUDED_DetailError_H

#include <ctype.h>
#include <float.h>
#include <string.h>

namespace DetailError
{
	// Pixels per metre at one metre in the picture the distances were measured for: 1920 / tan(30 degrees).
	float const cms_measuredPixelsPerMetre = 3325.5376f;
	float const cms_measuredPixels = 0.5f;

	// The error that the player's setting allows. 0 is off. Everything that makes no sense is off as well; above one pixel
	// the levels were never looked at.
	inline float allowed(float const pixels)
	{
		return pixels > 0.0f && pixels <= 1.0f ? pixels : 0.0f;
	}

	// 1 to 9 for a rebuilt level, the higher the rougher; 0 for every other file.
	inline int getNumber(char const *const meshName)
	{
		size_t const length = meshName ? strlen(meshName) : 0;
		if (length < 7)
			return 0;
		char const *const end = meshName + length - 7; // _p1.msh
		bool const measured = end[0] == '_' && tolower(static_cast<unsigned char>(end[1])) == 'p' && end[2] >= '1' && end[2] <= '9' &&
			end[3] == '.' && tolower(static_cast<unsigned char>(end[4])) == 'm' && tolower(static_cast<unsigned char>(end[5])) == 's' && tolower(static_cast<unsigned char>(end[6])) == 'h';
		return measured ? end[2] - '0' : 0;
	}

	inline bool isMeasured(char const *const meshName)
	{
		return getNumber(meshName) > 0;
	}

	// Whether all distances of a file can be right. One that cannot be makes all of them doubtful: then the finest level
	// is shown, as for files without measured levels. nearest and farthest as in the file, numbers from getNumber().
	inline bool areValid(float const *const nearest, float const *const farthest, int const *const numbers, int const numberOfLevels, float const radius)
	{
		if (numberOfLevels < 2 || !(radius > 0.0f && radius <= FLT_MAX))
			return false;
		int const finest = numberOfLevels - 1;
		if (numbers[finest] != 0 || nearest[finest] != 0.0f)
			return false;
		for (int level = 0; level < finest; ++level)
		{
			bool const inOrder = numbers[level] > numbers[level + 1] && nearest[level] > nearest[level + 1] && nearest[level] < farthest[level] && nearest[level] == farthest[level + 1];
			// nearer than the radius the error would be less than nothing
			if (!inOrder || !(nearest[level] >= radius && farthest[level] <= FLT_MAX))
				return false;
		}
		return true;
	}

	// A measured distance is the radius of the model plus a part that grows with the picture. Only that part may shrink.
	inline float limit(float const measured, float const radius, float const stretch)
	{
		return stretch >= 1.0f ? measured * stretch : measured * stretch + radius * (1.0f - stretch);
	}

	// nearest[level]: the measured distance from which the level will do. 0 is the roughest; the last is the finest.
	// stretch: how much larger things are than in the picture that was measured. A rougher level than the present one
	// starts 5 percent further out, so that standing on the border changes nothing. Without sound numbers: the finest.
	inline int choose(float const *const nearest, int const numberOfLevels, int const current, float const distance, float const radius, float const stretch)
	{
		if (!(stretch > 0.0f && stretch <= FLT_MAX) || !(radius >= 0.0f && radius <= FLT_MAX) || !(distance >= 0.0f && distance <= FLT_MAX))
			return numberOfLevels - 1;
		for (int level = 0; level < numberOfLevels - 1; ++level)
			if (nearest[level] > 0.0f && distance >= limit(nearest[level], radius, stretch) * (level < current ? 1.05f : 1.0f))
				return level;
		return numberOfLevels - 1;
	}
}

#endif

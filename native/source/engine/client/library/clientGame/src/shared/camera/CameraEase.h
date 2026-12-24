// ======================================================================
//
// CameraEase.h
//
// Share of the remaining way the chase camera covers in one frame. At 60 frames a second and below this is the
// original's arithmetic; above, FrameRule keeps the same speed.
//
// ======================================================================

#ifndef INCLUDED_CameraEase_H
#define INCLUDED_CameraEase_H

#include "sharedFoundation/FrameRule.h"

#include <cmath>

// ======================================================================

namespace CameraEase
{
	// The original's share is the frame time itself. A quickSpeed (per second) other than 0 is the HD ease instead.
	inline float share(float const quickSpeed, float const elapsedTime)
	{
		if (quickSpeed > 0.0f)
			return 1.0f - static_cast<float>(std::exp(-quickSpeed * (elapsedTime < 0.0f ? 0.0f : elapsedTime > 0.10f ? 0.10f : elapsedTime)));
		return FrameRule::isPartial() ? FrameRule::blend(1.0f / 60.0f) : elapsedTime;
	}
}

// ======================================================================

#endif

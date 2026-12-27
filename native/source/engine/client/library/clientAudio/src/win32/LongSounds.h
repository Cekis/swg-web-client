// ============================================================================
//
// LongSounds.h
//
// Reads long 2d sounds (above ClientAudio/maxCached2dSampleSize) on a thread of its own, ahead of their start.
//
// ============================================================================

#ifndef INCLUDED_LongSounds_H
#define INCLUDED_LongSounds_H

#ifdef SWG_MINIAUDIO

#include "GameAudio.h"

//-----------------------------------------------------------------------------
// Game thread only. A sound whose file is not ready in time is read by the caller as before, so nothing starts late
// or in another order because of this.
class LongSounds
{
public:

	static void    install(bool enabled);
	static void    remove();

	static void    request(char const *path, int bytes);
	static bool    isPending(char const *path);

	// The prepared stream, now owned by the caller, or NULL: not asked for, not ready or not a sound.
	static HSTREAM take(char const *path);

	// Drops what nobody took.
	static void    alter(float deltaTime);
};

#endif
#endif // INCLUDED_LongSounds_H

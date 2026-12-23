// ======================================================================
//
// AsynchronousLoader.h
// Copyright 2002 Sony Online Entertainment
// All Rights Reserved.
//
// ======================================================================

#ifndef INCLUDED_AsynchronousLoader_H
#define INCLUDED_AsynchronousLoader_H

// ======================================================================

class AsynchronousLoader
{
public:

	typedef void        (*Callback)(void *data);
	typedef const void *(*FetchFunction)(const char *fileName);
	typedef void        (*ReleaseFunction)(const void *resource);
#ifdef __EMSCRIPTEN__
	typedef float       (*DistanceFunction)(const void *data, float reach);
#endif

public:

	static void install(const char *fileName);
	static bool isInstalled();

	static void disable();
	static void enable();
	static bool isEnabled();
	static bool isIdle();

	static void bindFetchReleaseFunctions(const char *extension, FetchFunction fetchFunction, ReleaseFunction releaseFunction);

	static void add(const char *fileName, Callback callback, void *data);
	static void remove(Callback callback, void *data);
	static void processCallbacks();
#ifdef __EMSCRIPTEN__
	// for requests with this callback: FrameBudget::urgency() of the nearest object that waits for the file. reach: how far
	// the mesh and its collision shape reach from the object's origin, or below 0 when that isn't known.
	static void setDistanceFunction(Callback callback, DistanceFunction function);
#endif
};

// ======================================================================

#endif

// ======================================================================
//
// ShaderEffectList.h
// copyright (c) 2001 Sony Online Entertainment
//
// ======================================================================

#ifndef INCLUDED_ShaderEffectList_H
#define INCLUDED_ShaderEffectList_H

#include "sharedFile/FileEdition.h"
#include <string>
#include <vector>

// ======================================================================

class CrcString;
class Iff;
class ShaderEffect;
class StringCompare;
class RecursiveMutex;

// ======================================================================

class ShaderEffectList
{
	friend class ShaderEffect;

public:

	// The player switches: files that are the same in both editions change over; the others keep their edition until released.
	static int                   changeEdition(FileEdition::Type edition);
	static void                  listOthers(FileEdition::Type edition, std::vector<std::string> &names);

	static void install();
	static void assignAsynchronousLoaderFunctions();
	
	static const ShaderEffect *fetch(Iff &iff);
	static const ShaderEffect *fetch(const char *name);
	static const ShaderEffect *fetch(CrcString const &name);

private:

	static void remove();

	static const void           *asynchronousLoaderFetchNoCreate(const char *fileName);
	static void                  asynchronousLoaderRelease(const void *shaderEffect);

	static const ShaderEffect *fetch(CrcString const &fileName, bool create);
	static const ShaderEffect *fetch(CrcString const &fileName, Iff &iff);
	static void                remove(const ShaderEffect *shaderEffect);

	static void                enterCriticalSection();
	static void                leaveCriticalSection();
};

// ======================================================================

#endif


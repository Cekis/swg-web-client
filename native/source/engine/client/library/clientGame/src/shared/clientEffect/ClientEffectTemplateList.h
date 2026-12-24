// ======================================================================
//
// ClientEffectTemplateList.h
// Copyright 2002 Sony Online Entertainment Inc.
// All Rights Reserved.
// 
// ======================================================================


#ifndef INCLUDED_ClientEffectTemplateList_H
#define INCLUDED_ClientEffectTemplateList_H

#include "sharedFile/FileEdition.h"
#include <string>
#include <vector>

// ======================================================================

class CellProperty;
class ClientEffect;
class ClientEffectTemplate;
class CrcLowerString;
class Iff;
class FileEditionKey;
class Object;
class Transform;
class Vector;

// ======================================================================

/** This class maintains a list of all active client effect templates and provides the 
 *  interface for all other game systems to create an manipulate ClientEffectTemplates.
 */
class ClientEffectTemplateList
{
	//allow ClientEffectTemplate private access (specifically to stopTracking())
	friend ClientEffectTemplate;

public:

	// The player switches: files that are the same in both editions change over; the others keep their edition until released.
	static int                   changeEdition(FileEdition::Type edition);
	static void                  listOthers(FileEdition::Type edition, std::vector<std::string> &names);

	static void install();
	static void remove();

	static const ClientEffectTemplate* fetch(const CrcLowerString& filename);

	static ClientEffect*         createClientEffect(const CrcLowerString& filename, const CellProperty* cell, const Vector& position, const Vector& up);
	static ClientEffect*         createClientEffect(const CrcLowerString& filename, Object* object, const CrcLowerString& hardPointName);
	static ClientEffect*         createClientEffect(const CrcLowerString& filename, Object* object, Transform const & transform);

private:
	static void stopTracking(const ClientEffectTemplate* clientEffectTemplate);

private:
	//disabled
	ClientEffectTemplateList();
	ClientEffectTemplateList(const ClientEffectTemplateList&);
	ClientEffectTemplateList& operator=(const ClientEffectTemplateList&);

private:
	typedef stdmap<FileEditionKey, ClientEffectTemplate*>::fwd  TemplateMap;

	static bool         ms_installed;
	///a container holding all currently loaded ClientEffectTemplates
	static TemplateMap* ms_templates;
};

// ======================================================================

#endif

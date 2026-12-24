// ======================================================================
// AppearancePreload.cpp
// ======================================================================

#include "sharedObject/FirstSharedObject.h"
#include "sharedObject/AppearancePreload.h"

#include "sharedFoundation/ConfigFile.h"
#include "sharedObject/AppearanceTemplate.h"
#include "sharedObject/AppearanceTemplateList.h"

#include <set>

namespace AppearancePreloadNamespace
{
	std::set<EditionPreload *> ms_originals;
	std::set<EditionPreload *> ms_all;        // game thread only; for changeAll, so empty unless the player can switch the edition
}

using namespace AppearancePreloadNamespace;

// ======================================================================

EditionPreload::EditionPreload ()
{
	static bool const switchable = ConfigFile::getKeyBool ("EditionSwap", "button", false);
	if (switchable)
		IGNORE_RETURN (ms_all.insert (this));
}

// ----------------------------------------------------------------------

void EditionPreload::changeAll ()
{
	ms_originals = ms_all;
}

// ----------------------------------------------------------------------

EditionPreload::~EditionPreload ()
{
	IGNORE_RETURN (ms_all.erase (this));
	IGNORE_RETURN (ms_originals.erase (this));
}

// ----------------------------------------------------------------------

void EditionPreload::waitForChange ()
{
	IGNORE_RETURN (ms_originals.insert (this));
}

// ----------------------------------------------------------------------

bool EditionPreload::changeNext (FileEdition::Type const edition)
{
	if (ms_originals.empty ())
		return false;

	EditionPreload * const next = *ms_originals.begin ();
	ms_originals.erase (ms_originals.begin ());
	next->change (edition);
	return true;
}

// ----------------------------------------------------------------------

int EditionPreload::getNumberOfOriginals ()
{
	return static_cast<int> (ms_originals.size ());
}

// ======================================================================

AppearancePreload::AppearancePreload (char const * const fileName) :
	EditionPreload (),
	m_found (false),
	m_template (AppearanceTemplateList::fetchWorld (fileName, m_found))
{
	m_template->preloadAssets ();

	FileEdition::Type edition;
	if (FileEdition::isWorldOriginal () && AppearanceTemplateList::getEdition (m_template, edition) && edition == FileEdition::Original)
		waitForChange ();
}

// ----------------------------------------------------------------------

AppearancePreload::~AppearancePreload ()
{
	AppearanceTemplateList::release (m_template);
}

// ----------------------------------------------------------------------

void AppearancePreload::change (FileEdition::Type const edition)
{
	FileEdition::Scope const editionScope (edition);
	AppearanceTemplate const * const oldTemplate = m_template;
	m_template = AppearanceTemplateList::fetch (oldTemplate->getName ());
	m_template->preloadAssets ();
	AppearanceTemplateList::release (oldTemplate);
}

// ======================================================================

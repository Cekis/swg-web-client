// ======================================================================
// AppearanceRegister.cpp
// ======================================================================

#include "sharedObject/FirstSharedObject.h"
#include "sharedObject/AppearanceRegister.h"

#include <map>
#include <vector>

namespace AppearanceRegisterNamespace
{
	struct Place
	{
		int          index;
		unsigned int number;
	};

	typedef std::map<Appearance const *, Place> Places;

	bool                      ms_enabled;
	unsigned int              ms_lastNumber;
	std::vector<Appearance *> ms_list;
	Places                    ms_places;
}

using namespace AppearanceRegisterNamespace;

// ======================================================================

void AppearanceRegister::enable ()
{
	ms_enabled = true;
}

// ----------------------------------------------------------------------

void AppearanceRegister::add (Appearance * const appearance)
{
	if (!ms_enabled)
		return;

	Place place;
	place.index = static_cast<int> (ms_list.size ());
	place.number = ++ms_lastNumber;
	if (ms_places.insert (Places::value_type (appearance, place)).second)
		ms_list.push_back (appearance);
}

// ----------------------------------------------------------------------

void AppearanceRegister::remove (Appearance * const appearance)
{
	Places::iterator const i = ms_places.find (appearance);
	if (i == ms_places.end ())
		return;

	int const index = i->second.index;
	ms_places.erase (i);
	if (index != static_cast<int> (ms_list.size ()) - 1)
	{
		ms_list [index] = ms_list.back ();
		ms_places [ms_list [index]].index = index;
	}
	ms_list.pop_back ();
}

// ----------------------------------------------------------------------

int AppearanceRegister::getCount ()
{
	return static_cast<int> (ms_list.size ());
}

// ----------------------------------------------------------------------

Appearance * AppearanceRegister::get (int const index)
{
	return ms_list [index];
}

// ----------------------------------------------------------------------

unsigned int AppearanceRegister::getNumber (Appearance const * const appearance)
{
	Places::const_iterator const i = ms_places.find (appearance);
	return i == ms_places.end () ? 0 : i->second.number;
}

// ======================================================================

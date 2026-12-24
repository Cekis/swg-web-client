// ======================================================================
// FileEditionKey.h
//
// Key for a list of loaded files: the name and the edition it was read in.
// ======================================================================

#ifndef INCLUDED_FileEditionKey_H
#define INCLUDED_FileEditionKey_H

#include "sharedFile/FileEdition.h"
#include "sharedFoundation/CrcString.h"

class FileEditionKey
{
public:

	// Not explicit: a list that looks up &name gets the edition of the load that asks.
	FileEditionKey (CrcString const * name) : m_name (name), m_edition (FileEdition::getCurrent ()) {}
	FileEditionKey (CrcString const * name, FileEdition::Type edition) : m_name (name), m_edition (edition) {}

	CrcString const *  getName () const { return m_name; }
	FileEdition::Type  getEdition () const { return m_edition; }

	bool operator< (FileEditionKey const & rhs) const
	{
		return m_edition != rhs.m_edition ? m_edition < rhs.m_edition : *m_name < *rhs.m_name;
	}

	// Finds a loaded object itself. Objects are released outside their load, so the current
	// edition says nothing about them.
	template <class Map, class Object>
	static typename Map::iterator find (Map & map, CrcString const & name, Object const * object)
	{
		typename Map::iterator it = map.find (FileEditionKey (&name, FileEdition::Hd));
		if (it == map.end () || it->second != object)
		{
			it = map.find (FileEditionKey (&name, FileEdition::Original));
			if (it != map.end () && it->second != object)
				it = map.end ();
		}
		return it;
	}

	// The player switches: gives the loaded objects of a list the other edition in one go. Decide says for each object
	// whether it can stay: bool operator() (CrcString const & name, Object * object). One that cannot keeps its edition and
	// goes when its last user goes. Returns the number of those.
	template <class Map, class Decide>
	static int changeAll (Map & map, FileEdition::Type const edition, Decide & decide)
	{
		Map changed;
		for (typename Map::iterator i = map.begin (); i != map.end (); ++i)
			if (i->first.getEdition () == edition)
				changed.insert (*i);

		int kept = 0;
		for (typename Map::iterator i = map.begin (); i != map.end (); ++i)
		{
			if (i->first.getEdition () == edition)
				continue;
			FileEditionKey const key (i->first.getName (), edition);
			if (changed.find (key) == changed.end () && decide (*i->first.getName (), i->second))
				changed.insert (typename Map::value_type (key, i->second));
			else
			{
				changed.insert (*i);
				++kept;
			}
		}
		map.swap (changed);
		return kept;
	}

	// The entries that do not have this edition; for the comparison with a fresh start.
	template <class Map, class Names>
	static void listOthers (Map const & map, FileEdition::Type const edition, Names & names)
	{
		for (typename Map::const_iterator i = map.begin (); i != map.end (); ++i)
			if (i->first.getEdition () != edition)
				names.push_back (i->first.getName ()->getString ());
	}

private:

	CrcString const *  m_name;
	FileEdition::Type  m_edition;
};

// ======================================================================

#endif

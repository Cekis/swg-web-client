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

private:

	CrcString const *  m_name;
	FileEdition::Type  m_edition;
};

// ======================================================================

#endif

// ======================================================================
// AppearancePreload.h
//
// Files that are held in memory ahead of the objects that need them. While a
// world is entered with its original files they are held in the original
// edition; once the world is shown they are exchanged one by one.
// ======================================================================

#ifndef INCLUDED_AppearancePreload_H
#define INCLUDED_AppearancePreload_H

#include "sharedFile/FileEdition.h"

class AppearanceTemplate;

// ======================================================================

class EditionPreload
{
public:

	static void changeAll ();                           // the player switches: every one there is
	static bool changeNext (FileEdition::Type edition); // exchanges one; false: none is left
	static int  getNumberOfOriginals ();                // held only until they are exchanged

	virtual ~EditionPreload ();

protected:

	EditionPreload ();

	void         waitForChange ();
	virtual void change (FileEdition::Type edition) = 0;

private:

	EditionPreload (EditionPreload const &);
	EditionPreload & operator= (EditionPreload const &);
};

// ======================================================================

class AppearancePreload : public EditionPreload
{
public:

	explicit AppearancePreload (char const * fileName);
	virtual ~AppearancePreload ();

	bool isFound () const { return m_found; }

protected:

	virtual void change (FileEdition::Type edition);

private:

	bool                       m_found;
	AppearanceTemplate const * m_template;
};

// ======================================================================

#endif

// ======================================================================
// AppearanceRegister.h
//
// All appearances that exist, whoever owns them: buildings, rooms, doors,
// plants, props. Switching between original and HD needs to find them.
// Off unless enabled, and then it costs nothing. Game thread only.
// ======================================================================

#ifndef INCLUDED_AppearanceRegister_H
#define INCLUDED_AppearanceRegister_H

class Appearance;

class AppearanceRegister
{
public:

	static void         enable ();

	static void         add (Appearance * appearance);
	static void         remove (Appearance * appearance);

	// The order changes when an appearance goes away.
	static int          getCount ();
	static Appearance * get (int index);

	// The number differs for each appearance, also for one that reuses the memory of another.
	// 0: this appearance is not in the register (any more).
	static unsigned int getNumber (Appearance const * appearance);
};

#endif

// ======================================================================
// FileEdition.h
//
// Original or HD: which files a load reads. The edition belongs to the load,
// not to the program, because both kinds of objects are on screen while the
// player switches.
// ======================================================================

#ifndef INCLUDED_FileEdition_H
#define INCLUDED_FileEdition_H

class FileEdition
{
public:

	enum Type { Original, Hd };

	// What the player chose. New loads that nobody asked for in a given edition use it.
	// Any thread may read it; only the game thread sets it, between two frames.
	static Type getChoice ();
	static void setChoice (Type edition);

	// The edition of the load that runs on this thread now; the choice when there is none.
	static Type getCurrent ();

	// The edition for a new object that starts with this file: the choice, but Original while the
	// check says that not all HD files of the object are there. No check: all of them are there.
	typedef bool (*ReadyCheck) (char const * fileName);
	static void setReadyCheck (ReadyCheck check);
	static bool isReady (char const * fileName);
	static Type getForObject (char const * fileName);

	static bool hasHdFiles ();

	// What the two editions have under this name. Same: also when neither has it.
	enum Difference { Same, Different, OnlyHd };
	static Difference compare (char const * fileName);
	static bool exists (char const * fileName, Type edition);

	// While a world is entered in HD: its buildings, props, plants and ground start with their original
	// files and get the HD ones once the world is shown (EditionSwap). Only for loads that say they are
	// for the world; all others are HD from the start. Game thread only.
	static void setWorldOriginal (bool original);
	static bool isWorldOriginal ();
	static Type getForWorldObject (char const * fileName);

	// Sets the edition for everything loaded in this block, on this thread only. May nest.
	// An Hd load never takes the original of a file that an HD pack contains but that is not there
	// yet: load the whole object as Original first and swap it once all its files are ready.
	class Scope
	{
	public:
		explicit Scope (Type edition);
		~Scope ();
	private:
		Scope (Scope const &);
		Scope & operator= (Scope const &);
		int const m_previous;
	};
};

// ======================================================================

#endif

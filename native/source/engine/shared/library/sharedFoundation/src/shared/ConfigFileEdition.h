// ======================================================================
// ConfigFileEdition.h
//
// The settings of both editions in one run. HD has settings files that a
// start with the original files does not read. With "@edition_live.cfg" on the
// command line, every file named after it counts only for HD, and the settings
// are kept twice: just as a start in Original finds them, and just as a start
// in HD does. ConfigFile answers for the edition the player chose, also while a
// single object is loaded with the files of the other one (FileEdition::Scope).
//
// Without that word on the command line there is one set, as ever.
// ======================================================================

#ifndef INCLUDED_ConfigFileEdition_H
#define INCLUDED_ConfigFileEdition_H

namespace ConfigFileEdition
{
	bool hasBoth ();
	bool isOriginal ();         // the edition that answers now
	bool beginsOriginal ();     // [EditionSwap] beginOriginal: the player's choice at the start

	typedef bool (*Check) ();
	void setCheck (Check isOriginal);   // until then the edition of the start answers

	// Within its block, on this thread, the settings of this edition answer.
	class Scope
	{
	public:
		explicit Scope (bool original);
		~Scope ();
	private:
		Scope (Scope const &);
		Scope & operator= (Scope const &);
		int const m_previous;
	};

	// For settings that are read once and kept. The function reads them all; it runs now, and again for the
	// new edition each time the player switches, in the same order. What a function needs from another one it
	// calls comes first: a function is entered in the list when it has ended.
	typedef void (*Read) ();
	void read (Read function);
	void readAgain ();
	bool isReadingAgain ();
	int  getNumberOfReaders ();
}

// A setting that a function reads the first time it runs and keeps:
//   SWG_KEPT(int, haze, clamp(5, ConfigFile::getKeyInt("ClientTerrain", "distanceFogPercent", 100), 100));
#define SWG_KEPT(type, name, ...) \
	static type name; \
	static bool const name##IsKept = (ConfigFileEdition::read([] { name = __VA_ARGS__; }), true); \
	(void)name##IsKept

// ======================================================================

#endif

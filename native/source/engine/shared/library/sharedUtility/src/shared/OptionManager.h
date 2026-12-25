//===================================================================
//
// OptionManager.h
// asommers
//
// copyright 2002, sony online entertainment
//
//===================================================================

#ifndef INCLUDED_OptionManager_H
#define INCLUDED_OptionManager_H

//===================================================================

class Iff;

//===================================================================

class OptionManager
{
public:

	OptionManager ();
	~OptionManager ();

	static void setOptionManagersEnabled(bool enabled);

	void load (char const * fileName);
	void save (char const * fileName);

	void registerOption (bool & variable, char const * section, char const * name, const int version = 0);
	void registerOption (float & variable, char const * section, char const * name, const int version = 0);
	void registerOption (int & variable, char const * section, char const * name, const int version = 0);
	void registerOption (std::string & variable, char const * section, char const * name, const int version = 0);
	void registerOption (Unicode::String & variable, char const * section, char const * name, const int version = 0);

	float findFloat(char const * section, char const * name, float defaultValue, const int version = 0);

	// Both editions in one run (ConfigFileEdition.h). Before the switch: remembers what the player chose himself, as
	// saving and loading the file would, and gives every option the value it has in the code. After the switch: finds
	// all of them as a start in the new edition does, first those that a ConfigFileEdition::read function registers.
	// Each edition has its own choices about the picture. Those of the other one wait in the second file, where the
	// page keeps them between two starts; from the first switch on, saving writes both files.
	void rememberChoices (char const * secondFileName);
	void readAgain ();

private:

	class Option
	{
		friend class OptionManager;

	public:

		enum Type
		{
			T_bool,
			T_float,
			T_int,
			T_stdString,
			T_unicodeString
		};

	public:

		explicit Option (Type type);
		~Option ();
		Option (Option const & rhs);

		Type getType () const;

		void debugDump (char const * operation) const;

		Option & operator= (Option const & rhs);

	public:

		int m_version;
		char const * m_name;
		char const * m_section;

		union
		{
			bool *        m_bool;
			float *       m_float;
			int *         m_int;
			std::string * m_stdString;
			void *        m_void;
			Unicode::String * m_unicodeString;
		};

	private:

		Option ();

	private:

		Type m_type;

		// Only with both editions: the value without a choice of the player, the value found at the last registration,
		// and whether that one was the player's.
		double m_shipped;
		double m_found;
		bool   m_chosen;
		double m_start;      // the value in the code, before the option was registered the first time
		bool   m_readAgain;
		bool   m_rests;      // the edition of now keeps the option of this name in another variable
	};

	typedef stdvector<Option>::fwd OptionList;

private:

	OptionManager (OptionManager const &);
	OptionManager & operator= (OptionManager const &);

	void load (Iff & iff);
	void save (Iff & iff);

	void loadVersion (Iff & iff, const int version);

	bool        findBool (char const * section, char const * name, bool defaultValue, const int version = 0);
	int         findInt (char const * section, char const * name, int defaultValue, const int version = 0);
	std::string findStdString (char const * section, char const * name, std::string const & defaultValue, const int version = 0);
	Unicode::String findUnicodeString (char const * section, char const * name, Unicode::String const & defaultValue, const int version = 0);
	bool        registerAgain (Option & option);
	void        findAgain (Option & option);
	void        found (Option const & option, double shipped);
	bool        isChosen (Option const & option) const;
	Option *    findSaved (Option const & option);
	void        exchangeOwn (char const * secondFileName);
	void        saveSecond () const;
	void        copyOptionListIntersection (const OptionList & src, OptionList & dst);
	void        clearSavedLists ();

private:

	OptionList * const m_registeredOptionList;
	OptionList * const m_savedOptionList;
	OptionManager *    m_second;            // the choices of the other edition; 0 until the first switch
	char const *       m_secondFileName;

	typedef stdvector<char*>::fwd StringList;
	StringList * const m_stringList;

	typedef stdvector<bool*>::fwd BoolList;
	BoolList * const m_boolList;

	typedef stdvector<float*>::fwd FloatList;
	FloatList * const m_floatList;

	typedef stdvector<int*>::fwd IntList;
	IntList * const m_intList;

	typedef stdvector<std::string*>::fwd StdStringList;
	StdStringList * const m_stdStringList;

	typedef stdvector<Unicode::String*>::fwd UnicodeStringList;
	UnicodeStringList * const m_unicodeStringList;
};

//===================================================================

#endif

//===================================================================
//
// OptionManager.cpp
// asommers
//
// copyright 2002, sony online entertainment
//
//===================================================================

#include "sharedUtility/FirstSharedUtility.h"
#include "sharedUtility/OptionManager.h"

#include "sharedFoundation/ConfigFile.h"
#include "sharedFoundation/ConfigFileEdition.h"
#include "sharedFoundation/PointerDeleter.h"
#include "sharedFile/Iff.h"
#include "sharedFile/SettingsWriter.h"
#include "sharedFile/TreeFile.h"
#include "sharedUtility/ConfigSharedUtility.h"
#include "UnicodeUtils.h"

#include <algorithm>
#include <map>
#include <vector>
#include <string>

//===================================================================
// OptionManagerNamespace
//===================================================================

namespace OptionManagerNamespace
{
	const Tag TAG_BOOL = TAG (B,O,O,L);
	const Tag TAG_FLT  = TAG3 (F,L,T);
	const Tag TAG_INT  = TAG3 (I,N,T);
	const Tag TAG_OPTN = TAG (O,P,T,N);
	const Tag TAG_STDS = TAG (S,T,D,S);
	const Tag TAG_UNIS = TAG (U,N,I,S);

	bool ms_optionManagersEnabled = true;
	bool ms_searchingAgain = false;   // after a switch of the edition

	// The choices that each edition has for itself: OPTIONS_OWN of the page (boot.mjs), the same names.
	struct Name { char const * section; char const * name; };
	Name const cs_own [] =
	{
		{"SharedUtility/WorldSnapshot", "detailLevelBias"},
		{"ClientObject", "forceLowDetailLevels"},
		{"ClientObject", "forceHighDetailLevels"},
		{"ClientObject", "detailLevelBias"},
		{"ClientObject", "crossFadeEnabled"},
		{"ClientObject", "fadeInEnabled"},
		{"ClientObject", "renderShadows"},
		{"ClientObject", "meshShadows"},
		{"ClientObject", "skeletalShadows"},
		{"ClientObject", "shadowDetailLevel"},
		{"ClientObject", "volumetricShadowDistanceLevel"},
		{"ClientSkeletalAnimation", "lodBias"},
		{"ClientTerrain", "staticNonCollidableFloraEnabled"},
		{"ClientTerrain", "staticNonCollidableFloraDistance"},
		{"ClientTerrain", "dynamicNearFloraEnabled"},
		{"ClientTerrain", "dynamicNearFloraDistance"},
		{"ClientTerrain", "dynamicFarFloraEnabled"},
		{"ClientTerrain", "specularTerrainEnabled"},
		{"ClientTerrain", "deferredSpecularTerrainEnabled"},
		{"RemasterFlora", "staticNonCollidableFloraDistance"},
		{"RemasterFlora", "dynamicNearFloraDistance"},
		{"ClientProceduralTerrainAppearance_LevelOfDetail", "threshold"},
		{"ClientProceduralTerrainAppearance_LevelOfDetail", "forceHighThreshold"},
		{"ClientProceduralTerrainAppearance_LevelOfDetail", "useHeightBias"},
		{"ClientGraphics/Antialias", "enable"},
		{"ClientGraphics/PostProcessingEffectsManager", "enable"},
		{"ClientGame/Bloom", "enable"},
		{"ClientGraphics", "brightness"},
		{"ClientGraphics", "contrast"},
		{"ClientGraphics", "gamma"},
		{"Game", "groundBrightness"},
		{"Game", "groundContrast"},
		{"Game", "groundGamma"},
		{"ClientGame", "cameraFarPlane"}
	};

	char const * const cs_note = "PageOptions";   // the page's notes in the second file: live 1 HD, 0 Classic: whose choices the first file has

	bool isOnlyInHd (char const * const section)
	{
		return !strcmp (section, "RemasterFlora");
	}

	bool isOwn (char const * const section, char const * const name)
	{
		for (unsigned int i = 0; i < sizeof (cs_own) / sizeof (cs_own [0]); ++i)
			if (!strcmp (cs_own [i].section, section) && !strcmp (cs_own [i].name, name))
				return true;
		return false;
	}

	// Does a line in a settings file (remaster_gfx.cfg and the others) name this option?
	// Asked before the option is looked up the first time, because looking up an option
	// that no file names adds a line for it (ConfigFile::getKeyFloat, overrideLazyAdds).
	bool namedInSettingsFile (char const * const section, char const * const name)
	{
		typedef std::map<std::string, bool> Named;
		static Named namedInEdition [2];
		Named & named = namedInEdition [ConfigFileEdition::isOriginal () ? 1 : 0];

		if (!section || !name || !ConfigFile::isInstalled ())
			return false;

		std::string const key = std::string (section) + '\n' + name;
		Named::const_iterator const known = named.find (key);
		if (known != named.end ())
			return known->second;

		ConfigFile::Section * const lines = ConfigFile::getSection (section);
		ConfigFile::Key * const line = lines ? lines->findKey (name) : 0;
		return named [key] = line && !line->getLazyAdd ();
	}

	bool namedForHd (char const * const section, char const * const name)
	{
		ConfigFileEdition::Scope const answer (false);
		return namedInSettingsFile (section, name);
	}
}

using namespace OptionManagerNamespace;

// The shipped value of an option: the line in the settings file, or the original
// game's default when no file names it. Never what the player saved.
bool akhdShippedOption (char const * const section, char const * const name, bool const original)
{
	return namedInSettingsFile (section, name) ? ConfigFile::getKeyBool (section, name, original) : original;
}

int akhdShippedOption (char const * const section, char const * const name, int const original)
{
	return namedInSettingsFile (section, name) ? ConfigFile::getKeyInt (section, name, original) : original;
}

float akhdShippedOption (char const * const section, char const * const name, float const original)
{
	return namedInSettingsFile (section, name) ? ConfigFile::getKeyFloat (section, name, original) : original;
}

//===================================================================
// PUBLIC Option
//===================================================================

OptionManager::Option::Option (Option::Type const type) :
	m_version (0),
	m_name (0),
	m_section (0),
	m_void (0),
	m_type (type),
	m_shipped (0.0),
	m_found (0.0),
	m_chosen (false),
	m_start (0.0),
	m_readAgain (false),
	m_rests (false)
{
}

//-------------------------------------------------------------------

OptionManager::Option::~Option ()
{
}

//-------------------------------------------------------------------

OptionManager::Option::Option (Option const & rhs) :
	m_version (rhs.m_version),
	m_name (rhs.m_name),
	m_section (rhs.m_section),
	m_void (rhs.m_void),
	m_type (rhs.m_type),
	m_shipped (rhs.m_shipped),
	m_found (rhs.m_found),
	m_chosen (rhs.m_chosen),
	m_start (rhs.m_start),
	m_readAgain (rhs.m_readAgain),
	m_rests (rhs.m_rests)
{
}

//----------------------------------------------------------------------

OptionManager::Option & OptionManager::Option::operator= (Option const & rhs)
{
	m_version  = rhs.m_version;
	m_name     = rhs.m_name;
	m_section  = rhs.m_section;
	m_void     = rhs.m_void;
	m_type     = rhs.m_type;
	m_shipped  = rhs.m_shipped;
	m_found    = rhs.m_found;
	m_chosen   = rhs.m_chosen;
	m_start    = rhs.m_start;
	m_readAgain = rhs.m_readAgain;
	m_rests    = rhs.m_rests;

	return *this;
}

//-------------------------------------------------------------------

OptionManager::Option::Type OptionManager::Option::getType () const
{
	return m_type;
}

//-------------------------------------------------------------------

void OptionManager::Option::debugDump (char const * operation) const
{
	UNREF(operation);

	switch (m_type)
	{
	case T_bool:
		DEBUG_REPORT_LOG (true, ("OptionManager::Option %s (ver %d) [%s] %s=%s\n", operation, m_version, m_section, m_name, *m_bool ? "true" : "false"));
		break;

	case T_float:
		DEBUG_REPORT_LOG (true, ("OptionManager::Option %s (ver %d) [%s] %s=%1.5f\n", operation, m_version, m_section, m_name, *m_float));
		break;

	case T_int:
		DEBUG_REPORT_LOG (true, ("OptionManager::Option %s (ver %d) [%s] %s=%i\n", operation, m_version, m_section, m_name, *m_int));
		break;

	case T_stdString:
		DEBUG_REPORT_LOG (true, ("OptionManager::Option %s (ver %d) [%s] %s=%s\n", operation, m_version, m_section, m_name, m_stdString->c_str ()));
		break;

	case T_unicodeString:
		DEBUG_REPORT_LOG (true, ("OptionManager::Option %s (ver %d) [%s] %s=%s\n", operation, m_version, m_section, m_name, Unicode::wideToNarrow(*m_unicodeString).c_str ()));
		break;

	default:
		break;
	}
}

//===================================================================
// STATIC PUBLIC OptionManager
//===================================================================

void OptionManager::setOptionManagersEnabled(bool enabled)
{
	ms_optionManagersEnabled = enabled;
}

//----------------------------------------------------------------------


OptionManager::OptionManager () :
	m_registeredOptionList (new OptionList),
	m_savedOptionList (new OptionList),
	m_second (0),
	m_secondFileName (0),
	m_stringList (new StringList),
	m_boolList (new BoolList),
	m_floatList (new FloatList),
	m_intList (new IntList),
	m_stdStringList (new StdStringList),
	m_unicodeStringList (new UnicodeStringList)
{
}

//-------------------------------------------------------------------

OptionManager::~OptionManager ()
{
	clearSavedLists ();

	delete m_second;   // the two hold values of each other
	delete m_registeredOptionList;
	delete m_savedOptionList;
	delete m_stringList;
	delete m_boolList;
	delete m_floatList;
	delete m_intList;
	delete m_stdStringList;
	delete m_unicodeStringList;
}

//-------------------------------------------------------------------

void OptionManager::load (char const * const fileName)
{
	if (!ms_optionManagersEnabled)
		return;

	SettingsWriter::flush ();   // the file may still wait to be written

	if (TreeFile::exists(fileName))
	{
		if (Iff::isValid(fileName))
		{
			Iff iff;
			if (iff.open (fileName, true))
			{
				if (iff.getCurrentName() == TAG_OPTN)
				{
					load (iff);
				}
				else
				{
					REPORT_LOG (true, ("OptionManager::load: %s not a valid options Iff\n", fileName));
				}
			}
		}
		else
		{
			REPORT_LOG (true, ("OptionManager::load: %s not a valid Iff\n", fileName));
		}
	}
	else
	{
		REPORT_LOG (true, ("OptionManager::load: %s not found\n", fileName));
	}

	if (ConfigSharedUtility::getLogOptionManager())
	{
		OptionList::iterator iter = m_savedOptionList->begin ();
		for (; iter != m_savedOptionList->end (); ++iter)
			iter->debugDump ("load");
	}
}

//-------------------------------------------------------------------

void OptionManager::save (char const * const fileName)
{
	if (!ms_optionManagersEnabled)
		return;

	Iff iff (1024);
	save (iff);
	if (!SettingsWriter::write (fileName, iff.getRawData (), iff.getRawDataSize (), false))
		DEBUG_REPORT_LOG (true, ("OptionManager::save: could not write %s\n", fileName));
	if (m_second)
		saveSecond ();

	if (ConfigSharedUtility::getLogOptionManager())
	{
		OptionList::iterator iter = m_registeredOptionList->begin ();
		for (; iter != m_registeredOptionList->end (); ++iter)
			iter->debugDump ("save");
	}
}

//----------------------------------------------------------------------

void OptionManager::clearSavedLists ()
{
	m_savedOptionList->clear ();

	std::for_each (m_stringList->begin (), m_stringList->end (), ArrayPointerDeleter ());
	m_stringList->clear ();

	std::for_each (m_boolList->begin (), m_boolList->end (), PointerDeleter ());
	m_boolList->clear ();

	std::for_each (m_floatList->begin (), m_floatList->end (), PointerDeleter ());
	m_floatList->clear ();

	std::for_each (m_intList->begin (), m_intList->end (), PointerDeleter ());
	m_intList->clear ();

	std::for_each (m_stdStringList->begin (), m_stdStringList->end (), PointerDeleter ());
	m_stdStringList->clear ();

	std::for_each (m_unicodeStringList->begin (), m_unicodeStringList->end (), PointerDeleter ());
	m_unicodeStringList->clear ();
}

//-------------------------------------------------------------------

void OptionManager::registerOption (bool & variable, char const * const section, char const * const name, const int version)
{
	Option option (Option::T_bool);
	option.m_bool    = &variable;
	option.m_section = section;
	option.m_name    = name;
	option.m_version = version;
	option.m_start   = variable;
	double const shipped = ConfigFileEdition::hasBoth () ? static_cast<double> (akhdShippedOption (section, name, variable)) : 0.0;
	if (!registerAgain (option))
		m_registeredOptionList->push_back (option);

	variable = findBool (section, name, variable, version);
	found (option, shipped);
}

//-------------------------------------------------------------------

void OptionManager::registerOption (float & variable, char const * const section, char const * const name, const int version)
{
	Option option (Option::T_float);
	option.m_float   = &variable;
	option.m_section = section;
	option.m_name    = name;
	option.m_version = version;
	option.m_start   = variable;
	double const shipped = ConfigFileEdition::hasBoth () ? static_cast<double> (akhdShippedOption (section, name, variable)) : 0.0;
	if (!registerAgain (option))
		m_registeredOptionList->push_back (option);

	variable = findFloat (section, name, variable, version);
	found (option, shipped);
}

//-------------------------------------------------------------------

void OptionManager::registerOption (int & variable, char const * const section, char const * const name, const int version)
{
	Option option (Option::T_int);
	option.m_int     = &variable;
	option.m_section = section;
	option.m_name    = name;
	option.m_version = version;
	option.m_start   = variable;
	double const shipped = ConfigFileEdition::hasBoth () ? static_cast<double> (akhdShippedOption (section, name, variable)) : 0.0;
	if (!registerAgain (option))
		m_registeredOptionList->push_back (option);

	variable = findInt (section, name, variable, version);
	found (option, shipped);
}

//----------------------------------------------------------------------

void OptionManager::registerOption (std::string & variable, char const * const section, char const * const name, const int version)
{
	Option option (Option::T_stdString);
	option.m_stdString  = &variable;
	option.m_section    = section;
	option.m_name       = name;
	option.m_version    = version;
	if (registerAgain (option))
		return;
	m_registeredOptionList->push_back (option);

	variable = findStdString (section, name, variable, version);
}


//----------------------------------------------------------------------

void OptionManager::registerOption (Unicode::String & variable, char const * const section, char const * const name, const int version)
{
	Option option (Option::T_unicodeString);
	option.m_unicodeString = &variable;
	option.m_section    = section;
	option.m_name       = name;
	option.m_version    = version;
	if (registerAgain (option))
		return;
	m_registeredOptionList->push_back (option);

	variable = findUnicodeString (section, name, variable, version);
}

//===================================================================
// STATIC PRIVATE OptionManager
//===================================================================

bool OptionManager::findBool (char const * const section, char const * const name, bool const defaultValue, const int version)
{
	bool value = defaultValue;

	bool saved = false;
	bool const shipped = namedInSettingsFile (section, name);
	OptionList::iterator iter = m_savedOptionList->begin ();
	for (; iter != m_savedOptionList->end (); ++iter)
	{
		const Option& option = *iter;
		if (option.getType () == Option::T_bool && strcmp (section, option.m_section) == 0 && strcmp (name, option.m_name) == 0 && option.m_version == version)
		{
			value = *option.m_bool;
			saved = true;
			break;
		}
	}

	// The settings file is only the default: what the player saved wins over it.
	if (saved && shipped)
		return value;

	// The first search wrote its result into the settings, as a line that no file has. It is not the value of now.
	if (ms_searchingAgain && !shipped)
		return value;

	if (section && name && ConfigFile::isInstalled ())
		return ConfigFile::getKeyBool (section, name, value, true);

	return value;
}

//----------------------------------------------------------------------

float OptionManager::findFloat (char const * const section, char const * const name, float const defaultValue, const int version)
{
	float value = defaultValue;

	bool saved = false;
	bool const shipped = namedInSettingsFile (section, name);
	OptionList::iterator iter = m_savedOptionList->begin ();
	for (; iter != m_savedOptionList->end (); ++iter)
	{
		const Option& option = *iter;
		if (option.getType () == Option::T_float && strcmp (section, option.m_section) == 0 && strcmp (name, option.m_name) == 0 && option.m_version == version)
		{
			value = *option.m_float;
			saved = true;
			break;
		}
	}

	// The settings file is only the default: what the player saved wins over it.
	if (saved && shipped)
		return value;

	// The first search wrote its result into the settings, as a line that no file has. It is not the value of now.
	if (ms_searchingAgain && !shipped)
		return value;

	if (section && name && ConfigFile::isInstalled ())
		return ConfigFile::getKeyFloat (section, name, value, true);

	return value;
}

//----------------------------------------------------------------------

int OptionManager::findInt (char const * const section, char const * const name, int const defaultValue, const int version)
{
	int value = defaultValue;

	bool saved = false;
	bool const shipped = namedInSettingsFile (section, name);
	OptionList::iterator iter = m_savedOptionList->begin ();
	for (; iter != m_savedOptionList->end (); ++iter)
	{
		const Option& option = *iter;
		if (option.getType () == Option::T_int && strcmp (section, option.m_section) == 0 && strcmp (name, option.m_name) == 0 && option.m_version == version)
		{
			value = *option.m_int;
			saved = true;
			break;
		}
	}

	// The settings file is only the default: what the player saved wins over it.
	if (saved && shipped)
		return value;

	// The first search wrote its result into the settings, as a line that no file has. It is not the value of now.
	if (ms_searchingAgain && !shipped)
		return value;

	if (section && name && ConfigFile::isInstalled ())
		return ConfigFile::getKeyInt (section, name, value, true);

	return value;
}

//----------------------------------------------------------------------

std::string OptionManager::findStdString (char const * const section, char const * const name, std::string const & defaultValue, const int version)
{
	std::string value = defaultValue;

	bool saved = false;
	bool const shipped = namedInSettingsFile (section, name);
	OptionList::iterator iter = m_savedOptionList->begin ();
	for (; iter != m_savedOptionList->end (); ++iter)
	{
		const Option& option = *iter;
		if (option.getType () == Option::T_stdString && strcmp (section, option.m_section) == 0 && strcmp (name, option.m_name) == 0 && option.m_version == version)
		{
			NOT_NULL (option.m_stdString);
			value = *option.m_stdString;
			saved = true;
			break;
		}
	}

	// The settings file is only the default: what the player saved wins over it.
	if (saved && shipped)
		return value;

	if (section && name && ConfigFile::isInstalled ())
	{
		const char * const str = ConfigFile::getKeyString (section, name, value.c_str (), true);
		if (str)
			return std::string (str);
	}

	return value;
}

//----------------------------------------------------------------------

Unicode::String OptionManager::findUnicodeString (char const * const section, char const * const name, Unicode::String const & defaultValue, const int version)
{
	Unicode::String value = defaultValue;

	OptionList::iterator iter = m_savedOptionList->begin ();
	for (; iter != m_savedOptionList->end (); ++iter)
	{
		const Option& option = *iter;
		if (option.getType () == Option::T_unicodeString && strcmp (section, option.m_section) == 0 && strcmp (name, option.m_name) == 0 && option.m_version == version)
		{
			NOT_NULL (option.m_unicodeString);
			value = *option.m_unicodeString;
			break;
		}
	}

	// No config file search for Unicode::String

	return value;
}

//----------------------------------------------------------------------

namespace OptionManagerNamespace
{
	template <class Option> double getNumber (Option const & option)
	{
		switch (option.getType ())
		{
		case Option::T_bool:  return *option.m_bool ? 1.0 : 0.0;
		case Option::T_float: return *option.m_float;
		case Option::T_int:   return *option.m_int;
		default:              return 0.0;
		}
	}
}

//-------------------------------------------------------------------
// True: this variable is in the list already (both editions, after a switch).

bool OptionManager::registerAgain (Option & option)
{
	if (!ConfigFileEdition::isReadingAgain ())
		return false;

	OptionList::iterator iter = m_registeredOptionList->begin ();
	for (; iter != m_registeredOptionList->end (); ++iter)
		if (iter->m_void == option.m_void && !strcmp (iter->m_section, option.m_section) && !strcmp (iter->m_name, option.m_name))
			return true;
	return false;
}

//-------------------------------------------------------------------

void OptionManager::found (Option const & option, double const shipped)
{
	if (!ConfigFileEdition::hasBoth ())
		return;

	OptionList::iterator iter = m_registeredOptionList->begin ();
	for (; iter != m_registeredOptionList->end (); ++iter)
		if (iter->m_void == option.m_void && !strcmp (iter->m_section, option.m_section) && !strcmp (iter->m_name, option.m_name))
		{
			iter->m_shipped = shipped;
			iter->m_found   = getNumber (option);
			iter->m_chosen  = findSaved (option) != 0;
			iter->m_readAgain = true;
			return;
		}
}

//-------------------------------------------------------------------
// The player changed it since, or it was his before.

bool OptionManager::isChosen (Option const & option) const
{
	double const value = getNumber (option);
	return value == option.m_found ? option.m_chosen : value != option.m_shipped;
}

//-------------------------------------------------------------------

OptionManager::Option * OptionManager::findSaved (Option const & option)
{
	OptionList::iterator iter = m_savedOptionList->begin ();
	for (; iter != m_savedOptionList->end (); ++iter)
		if (iter->getType () == option.getType () && iter->m_version == option.m_version && !strcmp (iter->m_section, option.m_section) && !strcmp (iter->m_name, option.m_name))
			return &*iter;
	return 0;
}

//-------------------------------------------------------------------

// The value of an option that no ConfigFileEdition::read function registers again.

void OptionManager::findAgain (Option & option)
{
	double shipped = 0.0;
	switch (option.getType ())
	{
	case Option::T_bool:
		shipped = akhdShippedOption (option.m_section, option.m_name, *option.m_bool);
		*option.m_bool = findBool (option.m_section, option.m_name, *option.m_bool, option.m_version);
		break;
	case Option::T_float:
		shipped = akhdShippedOption (option.m_section, option.m_name, *option.m_float);
		*option.m_float = findFloat (option.m_section, option.m_name, *option.m_float, option.m_version);
		break;
	case Option::T_int:
		shipped = akhdShippedOption (option.m_section, option.m_name, *option.m_int);
		*option.m_int = findInt (option.m_section, option.m_name, *option.m_int, option.m_version);
		break;
	default:
		return;
	}
	found (option, shipped);
}

//-------------------------------------------------------------------

void OptionManager::readAgain ()
{
	ms_searchingAgain = true;
	ConfigFileEdition::readAgain ();
	OptionList::iterator iter = m_registeredOptionList->begin ();
	for (; iter != m_registeredOptionList->end (); ++iter)
	{
		// The editions may keep one option in different variables. The variable of the other edition can have a second
		// use in this one, so it is left alone, and what is in it is neither remembered nor saved.
		iter->m_rests = isOnlyInHd (iter->m_section) && ConfigFileEdition::isOriginal ();
		OptionList::const_iterator other = m_registeredOptionList->begin ();
		for (; !iter->m_readAgain && !iter->m_rests && other != m_registeredOptionList->end (); ++other)
			iter->m_rests = other->m_readAgain && other->m_void != iter->m_void && !strcmp (other->m_section, iter->m_section) && !strcmp (other->m_name, iter->m_name);

		if (!iter->m_readAgain && !iter->m_rests)
			findAgain (*iter);
	}
	ms_searchingAgain = false;
}

//-------------------------------------------------------------------

void OptionManager::rememberChoices (char const * const secondFileName)
{
	OptionList::iterator iter = m_registeredOptionList->begin ();
	for (; iter != m_registeredOptionList->end (); ++iter)
	{
		Option const & option = *iter;
		if (option.getType () > Option::T_int || option.m_rests)
			continue;

		Option * const saved = findSaved (option);
		// The value that this edition's settings files ship is left out, as in save ().
		if (!isChosen (option) || (getNumber (option) == option.m_shipped && namedInSettingsFile (option.m_section, option.m_name)))
		{
			if (saved)
				m_savedOptionList->erase (m_savedOptionList->begin () + (saved - &m_savedOptionList->front ()));
			continue;
		}

		// the list keeps its own copies, as after loading the file
		Option copy (option);
		if (!saved)
		{
			copy.m_section = DuplicateString (option.m_section);
			copy.m_name    = DuplicateString (option.m_name);
			m_stringList->push_back (const_cast<char*> (copy.m_section));
			m_stringList->push_back (const_cast<char*> (copy.m_name));
		}
		switch (option.getType ())
		{
		case Option::T_bool:
			if (saved) *saved->m_bool = *option.m_bool;
			else       m_boolList->push_back (copy.m_bool = new bool (*option.m_bool));
			break;
		case Option::T_float:
			if (saved) *saved->m_float = *option.m_float;
			else       m_floatList->push_back (copy.m_float = new float (*option.m_float));
			break;
		default:
			if (saved) *saved->m_int = *option.m_int;
			else       m_intList->push_back (copy.m_int = new int (*option.m_int));
			break;
		}
		if (!saved)
			m_savedOptionList->push_back (copy);
	}
	exchangeOwn (secondFileName);

	// backwards: of a variable with two names the first registration saw the value in the code
	OptionList::reverse_iterator back = m_registeredOptionList->rbegin ();
	for (; back != m_registeredOptionList->rend (); ++back)
	{
		back->m_readAgain = false;
		switch (back->getType ())
		{
		case Option::T_bool:  *back->m_bool  = back->m_start != 0.0; break;
		case Option::T_float: *back->m_float = static_cast<float> (back->m_start); break;
		case Option::T_int:   *back->m_int   = static_cast<int> (back->m_start); break;
		default: break;
		}
	}
}

//-------------------------------------------------------------------
// What the edition of now has for itself goes to the second list, what waited there comes here.

void OptionManager::exchangeOwn (char const * const secondFileName)
{
	Option live (Option::T_int);
	live.m_section = cs_note;
	live.m_name    = "live";
	if (!m_second)
	{
		m_second = new OptionManager;
		m_secondFileName = secondFileName;
		m_second->load (secondFileName);
		Option const * const note = m_second->findSaved (live);
		if (note && *note->m_int != (ConfigFileEdition::isOriginal () ? 0 : 1))   // it waits for this edition, not for the other
			m_second->m_savedOptionList->clear ();
	}

	OptionList here, there;
	OptionList * const lists [2] = {m_savedOptionList, m_second->m_savedOptionList};
	for (int i = 0; i < 2; ++i)
		for (OptionList::const_iterator iter = lists [i]->begin (); iter != lists [i]->end (); ++iter)
			if (isOwn (iter->m_section, iter->m_name))
				(i ? here : there).push_back (*iter);
			else if (!i)
				here.push_back (*iter);
			else if (!strcmp (iter->m_section, cs_note) && strcmp (iter->m_name, "live"))
				there.push_back (*iter);   // the page's other notes
	m_savedOptionList->swap (here);
	m_second->m_savedOptionList->swap (there);
}

//-------------------------------------------------------------------

void OptionManager::saveSecond () const
{
	int const live = ConfigFileEdition::isOriginal () ? 0 : 1;
	Iff iff (1024);
	iff.insertForm (TAG_OPTN);
	iff.insertForm (TAG_0003);

		iff.insertChunk (TAG_INT);
			iff.insertChunkData (live);
			iff.insertChunkString (cs_note);
			iff.insertChunkString ("live");
			iff.insertChunkData (static_cast<int> (0));
		iff.exitChunk (TAG_INT);

		for (OptionList::const_iterator iter = m_second->m_savedOptionList->begin (); iter != m_second->m_savedOptionList->end (); ++iter)
		{
			Tag const tag = iter->getType () == Option::T_bool ? TAG_BOOL : iter->getType () == Option::T_float ? TAG_FLT : TAG_INT;
			iff.insertChunk (tag);
				if (tag == TAG_BOOL)
					iff.insertChunkData (static_cast<int8> (*iter->m_bool ? 1 : 0));
				else if (tag == TAG_FLT)
					iff.insertChunkData (*iter->m_float);
				else
					iff.insertChunkData (*iter->m_int);
				iff.insertChunkString (iter->m_section);
				iff.insertChunkString (iter->m_name);
				iff.insertChunkData (iter->m_version);
			iff.exitChunk (tag);
		}

	iff.exitForm (TAG_0003);
	iff.exitForm (TAG_OPTN);
	if (!SettingsWriter::write (m_secondFileName, iff.getRawData (), iff.getRawDataSize (), false))
		DEBUG_REPORT_LOG (true, ("OptionManager::saveSecond: could not write %s\n", m_secondFileName));
}

//-------------------------------------------------------------------

void OptionManager::load (Iff & iff)
{
	iff.enterForm (TAG_OPTN);

		int version = 0;

		switch (iff.getCurrentName ())
		{
		case TAG_0000:
		case TAG_0001:
			WARNING (true, ("OptionManager::load: detected old version (below 0002), skipping load..."));
			break;

		// loading of version 0002 still supported in order to convert to version 0003 on save
		case TAG_0002:
			version = 2;
			break;

		case TAG_0003:
			version = 3;
			break;

		default:
			{
				char tagBuffer [5];
				ConvertTagToString (iff.getCurrentName (), tagBuffer);

				char buffer [128];
				iff.formatLocation (buffer, sizeof (buffer));
				DEBUG_FATAL (true, ("OptionManager::load - invalid version %s/%s", buffer, tagBuffer));
			}
			break;
		}

		if (version >= 2)
		{
			loadVersion(iff, version);
		}

	iff.exitForm (TAG_OPTN, true);
}

//-------------------------------------------------------------------

void OptionManager::save (Iff & iff)
{
	iff.insertForm (TAG_OPTN);

		iff.insertForm (TAG_0003);

			OptionList::iterator iter = m_registeredOptionList->begin ();
			for (; iter != m_registeredOptionList->end (); ++iter)
			{
				const Option& option = *iter;
				if (option.m_rests)
					continue;

				// Both editions: what is not a choice of the player in one must not become a saved one in the other.
				if (ConfigFileEdition::hasBoth () && option.getType () <= Option::T_int && !isChosen (option) && namedForHd (option.m_section, option.m_name))
					continue;

				// The shipped value is not a choice of the player. It is left out, so that a
				// later version can ship another one.
				if (namedInSettingsFile (option.m_section, option.m_name) &&
					((option.getType () == Option::T_bool && *option.m_bool == akhdShippedOption (option.m_section, option.m_name, false)) ||
					 (option.getType () == Option::T_float && *option.m_float == akhdShippedOption (option.m_section, option.m_name, 0.f)) ||
					 (option.getType () == Option::T_int && *option.m_int == akhdShippedOption (option.m_section, option.m_name, 0))))
					continue;

				switch (option.getType ())
				{
				case Option::T_bool:
					{
						iff.insertChunk (TAG_BOOL);

							iff.insertChunkData (static_cast<int8> (*option.m_bool ? 1 : 0));
							iff.insertChunkString (option.m_section);
							iff.insertChunkString (option.m_name);
							iff.insertChunkData (option.m_version);

						iff.exitChunk (TAG_BOOL);
					}
					break;

				case Option::T_float:
					{
						iff.insertChunk (TAG_FLT);

							iff.insertChunkData (*option.m_float);
							iff.insertChunkString (option.m_section);
							iff.insertChunkString (option.m_name);
							iff.insertChunkData (option.m_version);

						iff.exitChunk (TAG_FLT);
					}
					break;

				case Option::T_int:
					{
						iff.insertChunk (TAG_INT);

							iff.insertChunkData (*option.m_int);
							iff.insertChunkString (option.m_section);
							iff.insertChunkString (option.m_name);
							iff.insertChunkData (option.m_version);

						iff.exitChunk (TAG_INT);
					}
					break;

				case Option::T_stdString:
					{
						iff.insertChunk (TAG_STDS);

							iff.insertChunkString (option.m_stdString->c_str ());
							iff.insertChunkString (option.m_section);
							iff.insertChunkString (option.m_name);
							iff.insertChunkData (option.m_version);

						iff.exitChunk (TAG_STDS);
					}
					break;

				case Option::T_unicodeString:
					{
						iff.insertChunk (TAG_UNIS);

							iff.insertChunkString (*option.m_unicodeString);
							iff.insertChunkString (option.m_section);
							iff.insertChunkString (option.m_name);
							iff.insertChunkData (option.m_version);

						iff.exitChunk (TAG_UNIS);
					}
					break;

				default:
					break;
				}
			}

		iff.exitForm (TAG_0003);

	iff.exitForm (TAG_OPTN);
}

//-------------------------------------------------------------------

void OptionManager::loadVersion(Iff & iff, const int version)
{
	clearSavedLists ();

	Tag versionTag = iff.getCurrentName();

	iff.enterForm (versionTag);

		while (iff.getNumberOfBlocksLeft ())
		{
			switch (iff.getCurrentName ())
			{
			case TAG_BOOL:
				{
					iff.enterChunk (TAG_BOOL);

						Option option (Option::T_bool);
						option.m_bool    = new bool;
						*option.m_bool   = iff.read_bool8 ();
						option.m_section = iff.read_string ();
						option.m_name    = iff.read_string ();
						if (version > 2)
						{
							option.m_version = iff.read_int32 ();
						}
						m_savedOptionList->push_back (option);

						//-- save these for deleting later
						m_stringList->push_back (const_cast<char*> (option.m_section));
						m_stringList->push_back (const_cast<char*> (option.m_name));
						m_boolList->push_back (option.m_bool);

					iff.exitChunk (TAG_BOOL);
				}
				break;

			case TAG_FLT:
				{
					iff.enterChunk (TAG_FLT);

						Option option (Option::T_float);
						option.m_float   = new float;
						*option.m_float  = iff.read_float ();
						option.m_section = iff.read_string ();
						option.m_name    = iff.read_string ();
						if (version > 2)
						{
							option.m_version = iff.read_int32 ();
						}
						m_savedOptionList->push_back (option);

						//-- save these for deleting later
						m_stringList->push_back (const_cast<char*> (option.m_section));
						m_stringList->push_back (const_cast<char*> (option.m_name));
						m_floatList->push_back (option.m_float);

					iff.exitChunk (TAG_FLT);
				}
				break;

			case TAG_INT:
				{
					iff.enterChunk (TAG_INT);

						Option option (Option::T_int);
						option.m_int     = new int;
						*option.m_int    = iff.read_int32 ();
						option.m_section = iff.read_string ();
						option.m_name    = iff.read_string ();
						if (version > 2)
						{
							option.m_version = iff.read_int32 ();
						}
						m_savedOptionList->push_back (option);

						//-- save these for deleting later
						m_stringList->push_back (const_cast<char*> (option.m_section));
						m_stringList->push_back (const_cast<char*> (option.m_name));
						m_intList->push_back (option.m_int);

					iff.exitChunk (TAG_INT);
				}
				break;

			case TAG_STDS:
				{
					iff.enterChunk (TAG_STDS);

						Option option (Option::T_stdString);
						option.m_stdString  = new std::string;
						*option.m_stdString = iff.read_stdstring ();
						option.m_section    = iff.read_string ();
						option.m_name       = iff.read_string ();
						if (version > 2)
						{
							option.m_version = iff.read_int32 ();
						}
						m_savedOptionList->push_back (option);

						//-- save these for deleting later
						m_stringList->push_back (const_cast<char*> (option.m_section));
						m_stringList->push_back (const_cast<char*> (option.m_name));
						m_stdStringList->push_back (option.m_stdString);

					iff.exitChunk (TAG_STDS);
				}
				break;

			case TAG_UNIS:
				{
					iff.enterChunk (TAG_UNIS);

						Option option (Option::T_unicodeString);
						option.m_unicodeString  = new Unicode::String;
						*option.m_unicodeString = iff.read_unicodeString ();
						option.m_section    = iff.read_string ();
						option.m_name       = iff.read_string ();
						if (version > 2)
						{
							option.m_version = iff.read_int32 ();
						}
						m_savedOptionList->push_back (option);

						//-- save these for deleting later
						m_stringList->push_back (const_cast<char*> (option.m_section));
						m_stringList->push_back (const_cast<char*> (option.m_name));
						m_unicodeStringList->push_back (option.m_unicodeString);

					iff.exitChunk (TAG_UNIS);
				}
				break;

			default:
				{
					iff.enterChunk ();
					iff.exitChunk (true);
				}
			}
		}
		
	iff.exitForm (versionTag);

	//-- copy the loaded values into any registered values

	copyOptionListIntersection (*m_savedOptionList, *m_registeredOptionList);
}

//----------------------------------------------------------------------

	/*
	* Copy the values of options that are shared by both lists.
	* The size of dst is unchanged.
	*/

	void OptionManager::copyOptionListIntersection (const OptionList & src, OptionList & dst)
	{
		for (OptionList::const_iterator it = src.begin (); it != src.end (); ++it)
		{
			const Option & sopt = *it;

			for (OptionList::iterator rit = dst.begin (); rit != dst.end (); ++rit)
			{
				const Option & dopt = *rit;

				if (dopt.m_name    && sopt.m_name    && !strcmp (dopt.m_name, sopt.m_name) &&
					dopt.m_section && sopt.m_section && !strcmp (dopt.m_section, sopt.m_section) &&
					dopt.m_type == sopt.m_type &&
					dopt.m_version == sopt.m_version) // default value takes precedence when version changes
				{
					switch (dopt.m_type)
					{
					case Option::T_bool:
						NOT_NULL (dopt.m_bool);
						NOT_NULL (sopt.m_bool);
						*dopt.m_bool = *sopt.m_bool;
						break;
					case Option::T_float:
						NOT_NULL (dopt.m_float);
						NOT_NULL (sopt.m_float);
						*dopt.m_float = *sopt.m_float;
						break;
					case Option::T_int:
						NOT_NULL (dopt.m_int);
						NOT_NULL (sopt.m_int);
						*dopt.m_int = *sopt.m_int;
						break;
					case Option::T_stdString:
						NOT_NULL (dopt.m_stdString);
						NOT_NULL (sopt.m_stdString);
						*dopt.m_stdString = *sopt.m_stdString;
						break;
					case Option::T_unicodeString:
						NOT_NULL (dopt.m_unicodeString);
						NOT_NULL (sopt.m_unicodeString);
						*dopt.m_unicodeString = *sopt.m_unicodeString;
						break;
					}
				}
			}
		}
	}
//===================================================================

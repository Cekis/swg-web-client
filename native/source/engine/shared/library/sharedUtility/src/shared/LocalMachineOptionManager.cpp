// ======================================================================
//
// LocalMachineOptionManager.cpp
// asommers
//
// copyright 2003, sony online entertainment
//
// ======================================================================

#include "sharedUtility/FirstSharedUtility.h"
#include "sharedUtility/LocalMachineOptionManager.h"

#include "sharedFoundation/ExitChain.h"
#include "sharedFoundation/ConfigFile.h"
#include <cstring>
#include "sharedUtility/OptionManager.h"

// ======================================================================
// LocalMachineOptionManagerNamespace
// ======================================================================

namespace LocalMachineOptionManagerNamespace
{
	char const * const cms_fileName = "local_machine_options.iff";
	char const * const cms_secondFileName = "local_machine_options.other.iff";   // OPTIONS_OTHER of the page

	bool               ms_installed;
	OptionManager *    ms_optionManager;
}

using namespace LocalMachineOptionManagerNamespace;

// The normal local-machine keys retain their exact original registration.
// These aliases are a lab opt-in for specific menu choices. A fresh install
// always starts from profile defaults. Cancel must not arm the next start.
namespace RemasterPresetStorage
{
	bool enabled = false;
	bool selected = false;
	bool committed = false;
	bool restore = false;
	char const * const sectionName = "RemasterGraphicsPreset";

	void install()
	{
		selected = committed = restore = false;
		enabled = ConfigFile::isInstalled() &&
			ConfigFile::getKeyBool("ClientGame", "remasterPresetPersistence", false) &&
			ConfigFile::getKeyBool("NextGen/PostProcessing", "sceneGrade", false) &&
			!ConfigFile::getSection(sectionName); // reserve exclusively for the IFF
		if (!enabled) return;
		ms_optionManager->registerOption(committed, sectionName, "accepted", 0);
		restore = committed;
	}

	template<typename T>
	void alias(T & value, char const * name, T low, T high)
	{
		T const original=value;
		ms_optionManager->registerOption(value, sectionName, name, 0);
		if (!restore || !(value>=low && value<=high)) value=original;
	}

	void bind(bool & value, char const * section, char const * name)
	{
		// An explicitly disabled feature stays disabled.
		if ((!strcmp(section,"ClientTerrain") &&
			(!strcmp(name,"dynamicFarFloraEnabled") || !strcmp(name,"dynamicNearFloraEnabled") ||
			 !strcmp(name,"staticNonCollidableFloraEnabled") || !strcmp(name,"deferredSpecularTerrainEnabled"))) ||
			(!strcmp(section,"ClientObject") && !strcmp(name,"renderShadows")))
			alias(value,name,false,value);
	}

	void bind(int & value, char const * section, char const * name)
	{
		// Only None or Simple. Never restore volume or mesh shadows.
		if (!strcmp(section,"ClientObject") && !strcmp(name,"skeletalShadows"))
			alias(value,name,0,1);
	}

	void bind(float & value, char const * section, char const * name)
	{
		if (!strcmp(section,"ClientGame"))
		{
			if (!strcmp(name,"cameraFarPlane")) alias(value,name,1024.f,value<4096.f ? value : 4096.f);
			else if (!strcmp(name,"cameraFieldOfView")) alias(value,name,60.f,120.f);
		}
		else if (!strcmp(section,"ClientUserInterface") && !strcmp(name,"playerCameraHeight"))
			alias(value,name,1.4f,3.5f);
		else if (!strcmp(section,"ClientProceduralTerrainAppearance_LevelOfDetail"))
		{
			if (!strcmp(name,"forceHighThreshold")) alias(value,name,1.f,value<30.f ? value : 30.f);
			else if (!strcmp(name,"threshold")) alias(value,name,1.f,value<8.f ? value : 8.f);
		}
		else if (!strcmp(section,"Game") && (!strcmp(name,"groundBrightness") ||
			!strcmp(name,"groundContrast") || !strcmp(name,"groundGamma")))
			alias(value,name,0.5f,1.5f);
	}
}

void akhdTentativeGraphicsPreset()
{
	RemasterPresetStorage::selected=RemasterPresetStorage::enabled;
}

void akhdFinishGraphicsPreset(bool accept)
{
	using namespace RemasterPresetStorage;
	if (selected && accept) committed=true;
	selected=false;
}


// ======================================================================
// STATIC PUBLIC LocalMachineOptionManager
// ======================================================================

void LocalMachineOptionManager::install ()
{
	DEBUG_FATAL (ms_installed, ("LocalMachineOptionManager::install: already installed"));
	ms_installed = true;

	ms_optionManager = new OptionManager;
	ms_optionManager->load (cms_fileName);
	RemasterPresetStorage::install();

	ExitChain::add (remove, "LocalMachineOptionManager::remove");
}

// ----------------------------------------------------------------------

void LocalMachineOptionManager::remove ()
{
	DEBUG_FATAL (!ms_installed, ("LocalMachineOptionManager::remove: not installed"));
	ms_installed = false;

	delete ms_optionManager;
	ms_optionManager = 0;
}

// ----------------------------------------------------------------------

void LocalMachineOptionManager::save ()
{
	DEBUG_FATAL (!ms_installed, ("LocalMachineOptionManager::save: not installed"));
	ms_optionManager->save (cms_fileName);
}

// ----------------------------------------------------------------------

void LocalMachineOptionManager::rememberChoices ()
{
	DEBUG_FATAL (!ms_installed, ("LocalMachineOptionManager::rememberChoices: not installed"));
	ms_optionManager->rememberChoices (cms_secondFileName);
}

// ----------------------------------------------------------------------

void LocalMachineOptionManager::readAgain ()
{
	DEBUG_FATAL (!ms_installed, ("LocalMachineOptionManager::readAgain: not installed"));
	ms_optionManager->readAgain ();
}

// ----------------------------------------------------------------------

void LocalMachineOptionManager::registerOption (bool & variable, char const * const section, char const * const name, const int version)
{
	DEBUG_FATAL (!ms_installed, ("LocalMachineOptionManager::registerOption: not installed"));
	ms_optionManager->registerOption (variable, section, name, version);
	if (RemasterPresetStorage::enabled && !version && section && name)
		RemasterPresetStorage::bind(variable,section,name);
}

// ----------------------------------------------------------------------

void LocalMachineOptionManager::registerOption (float & variable, char const * const section, char const * const name, const int version)
{
	DEBUG_FATAL (!ms_installed, ("LocalMachineOptionManager::registerOption: not installed"));
	ms_optionManager->registerOption (variable, section, name, version);
	if (RemasterPresetStorage::enabled && !version && section && name)
		RemasterPresetStorage::bind(variable,section,name);
}

// ----------------------------------------------------------------------

void LocalMachineOptionManager::registerOption (int & variable, char const * const section, char const * const name, const int version)
{
	DEBUG_FATAL (!ms_installed, ("LocalMachineOptionManager::registerOption: not installed"));
	ms_optionManager->registerOption (variable, section, name, version);
	if (RemasterPresetStorage::enabled && !version && section && name)
		RemasterPresetStorage::bind(variable,section,name);
}

// ----------------------------------------------------------------------

void LocalMachineOptionManager::registerOption (std::string & variable, char const * const section, char const * const name, const int version)
{
	DEBUG_FATAL (!ms_installed, ("LocalMachineOptionManager::registerOption: not installed"));
	ms_optionManager->registerOption (variable, section, name, version);
}

// ----------------------------------------------------------------------

void LocalMachineOptionManager::registerOption (Unicode::String & variable, char const * const section, char const * const name, const int version)
{
	DEBUG_FATAL (!ms_installed, ("LocalMachineOptionManager::registerOption: not installed"));
	ms_optionManager->registerOption (variable, section, name, version);
}

// ----------------------------------------------------------------------

float LocalMachineOptionManager::findFloat(char const * const section, char const * const name, float const defaultValue)
{
	DEBUG_FATAL (!ms_installed, ("LocalMachineOptionManager::findFloat: not installed"));
	return ms_optionManager->findFloat (section, name, defaultValue);
}

// ======================================================================

// ======================================================================
// EditionSwap.cpp
// ======================================================================

#include "clientGame/FirstClientGame.h"
#include "clientGame/EditionSwap.h"

#include "EditionSharpen.h"
#include "EditionSwapQueue.h"
#include "clientGame/Game.h"
#include "clientObject/ComponentAppearance.h"
#include "clientObject/ComponentAppearanceTemplate.h"
#include "clientObject/DetailAppearance.h"
#include "clientObject/DetailAppearanceTemplate.h"
#include "clientObject/GameCamera.h"
#include "clientObject/MeshAppearance.h"
#include "clientParticle/SwooshAppearance.h"
#include "clientTerrain/ClientProceduralTerrainAppearance.h"
#include "clientUserInterface/CuiLoadingManager.h"
#include "sharedCollision/CollisionProperty.h"
#include "sharedCollision/Floor.h"
#include "sharedFile/AsynchronousLoader.h"
#include "sharedFile/TreeFile.h"
#include "sharedFoundation/ConfigFile.h"
#include "sharedFoundation/FrameBudget.h"
#include "sharedFoundation/JobTrace.h"
#include "sharedMemoryManager/MemoryManager.h"
#include "sharedObject/AlterScheduler.h"
#include "sharedObject/AppearancePreload.h"
#include "sharedObject/AppearanceRegister.h"
#include "sharedObject/AppearanceTemplate.h"
#include "sharedObject/AppearanceTemplateList.h"
#include "sharedObject/Object.h"
#include "sharedObject/ObjectList.h"
#include "sharedTerrain/TerrainObject.h"

#include <algorithm>
#include <cstdio>
#include <emscripten.h>
#include <vector>

// ======================================================================

namespace EditionSwapNamespace
{
	double const cs_budget = 2.0;       // milliseconds per frame
	double const cs_leastBudget = 0.5;  // when loads have used up FrameBudget
	double const cs_loadBudget = 8.0;   // behind the load screen
	double const cs_groundWait = 1000.0;
	double const cs_rescan = 1000.0;
	int const    cs_maximumWaiting = 8; // the only objects that are in memory twice

	FileEdition::Type ms_edition;       // the wanted one
	double            ms_nextGround;
	bool              ms_groundSettled;
	double            ms_longestUpdate;
	double            ms_longestLoadStep;
	bool              ms_onlySharpen;   // never back to the original files

	// For finding a stop or a crash in an exchange. Players see none of it: these run only with flips, sharpen or trace.
	int               ms_pictures;
	bool              ms_tellGround;
	bool              ms_tellObjects;
	bool              ms_tellFiles;

	void tellStep (char const * const what, int const number)
	{
		printf ("EDITIONSTEP %s to=%s number=%d frame=%d bytes=%.0f\n", what, ms_edition == FileEdition::Hd ? "hd" : "original", number, ms_pictures, static_cast<double> (MemoryManager::getCurrentNumberOfBytesAllocated ()));
	}

	// ------------------------------------------------------------------
	// An object, its parts and their detail levels are one whole: they are prepared,
	// complete and shown together.

	int shownLevel (DetailAppearance const & oldVersion, DetailAppearance const & newVersion)
	{
		int const level = oldVersion.getCurrentDetailLevel ();
		return level < 0 ? 0 : std::min (level, newVersion.getDetailLevelCount () - 1);
	}

	Appearance * getPart (ComponentAppearance const & whole, int const index)
	{
		return const_cast<Object *> (whole.getObjectList ().getObject (index))->getAppearance ();
	}

	// Whether an appearance can be made without loading a mesh at once; has the missing ones loaded.
	bool isPrepared (AppearanceTemplate const * const appearanceTemplate)
	{
		if (DetailAppearanceTemplate const * const detail = dynamic_cast<DetailAppearanceTemplate const *> (appearanceTemplate))
			return detail->prepare () && isPrepared (detail->fetchLevel (0));

		bool prepared = true;
		if (ComponentAppearanceTemplate const * const whole = dynamic_cast<ComponentAppearanceTemplate const *> (appearanceTemplate))
			for (int i = 0; i < whole->getNumberOfComponents (); ++i)
				prepared = isPrepared (whole->getAppearanceTemplate (i)) && prepared;
		return prepared;
	}

	// Loads the level that is on screen, and says whether it is all there.
	bool isComplete (Appearance const * const oldVersion, Appearance const * const newVersion)
	{
		if (DetailAppearance const * const newDetail = newVersion->asDetailAppearance ())
		{
			DetailAppearance const * const oldDetail = oldVersion ? oldVersion->asDetailAppearance () : 0;
			int const level = oldDetail ? shownLevel (*oldDetail, *newDetail) : 0;
			Appearance const * const oldPart = oldDetail && oldDetail->getCurrentDetailLevel () >= 0 ? oldDetail->getAppearance (oldDetail->getCurrentDetailLevel ()) : 0;
			bool const first = newDetail->isLoaded ();
			DetailAppearanceTemplate const * const newTemplate = dynamic_cast<DetailAppearanceTemplate const *> (newDetail->getAppearanceTemplate ());
			if (newTemplate && !isPrepared (newTemplate->fetchLevel (level)))
				return false;
			return isComplete (oldPart, newDetail->getAppearance (level)) && first;
		}

		if (ComponentAppearance const * const newWhole = newVersion->asComponentAppearance ())
		{
			ComponentAppearance const * const oldWhole = oldVersion ? oldVersion->asComponentAppearance () : 0;
			int const count = newWhole->getObjectList ().getNumberOfObjects ();
			bool const same = oldWhole && oldWhole->getObjectList ().getNumberOfObjects () == count;
			bool complete = true;
			for (int i = 0; i < count; ++i)
				complete = isComplete (same ? getPart (*oldWhole, i) : 0, getPart (*newWhole, i)) && complete;
			return complete;
		}

		return newVersion->isLoaded ();
	}

	bool isFading (Appearance const * const appearance)
	{
		if (DetailAppearance const * const detail = appearance->asDetailAppearance ())
			return detail->isFading ();

		if (ComponentAppearance const * const whole = appearance->asComponentAppearance ())
			for (int i = 0; i < whole->getObjectList ().getNumberOfObjects (); ++i)
				if (isFading (getPart (*whole, i)))
					return true;

		return false;
	}

	// The level that the old version shows. It has to be read before the old version is deleted.
	typedef std::vector<int> Levels;

	void getLevels (Appearance const * const oldVersion, Appearance const * const newVersion, Levels & levels)
	{
		if (DetailAppearance const * const newDetail = newVersion->asDetailAppearance ())
		{
			DetailAppearance const * const oldDetail = oldVersion ? oldVersion->asDetailAppearance () : 0;
			bool const shown = oldDetail && oldDetail->getCurrentDetailLevel () >= 0;
			int const level = oldDetail ? shownLevel (*oldDetail, *newDetail) : 0;
			levels.push_back (level);
			getLevels (shown ? oldDetail->getAppearance (oldDetail->getCurrentDetailLevel ()) : 0, newDetail->getAppearance (level), levels);
		}
		else if (ComponentAppearance const * const newWhole = newVersion->asComponentAppearance ())
		{
			ComponentAppearance const * const oldWhole = oldVersion ? oldVersion->asComponentAppearance () : 0;
			int const count = newWhole->getObjectList ().getNumberOfObjects ();
			bool const same = oldWhole && oldWhole->getObjectList ().getNumberOfObjects () == count;
			for (int i = 0; i < count; ++i)
				getLevels (same ? getPart (*oldWhole, i) : 0, getPart (*newWhole, i), levels);
		}
	}

	void showAtOnce (Appearance * const appearance, Levels::const_iterator & level)
	{
		if (DetailAppearance * const detail = appearance->asDetailAppearance ())
		{
			int const shown = *level++;
			detail->showAtOnce (shown);
			showAtOnce (const_cast<Appearance *> (detail->getAppearance (shown)), level);
		}
		else if (ComponentAppearance * const whole = appearance->asComponentAppearance ())
		{
			for (int i = 0; i < whole->getObjectList ().getNumberOfObjects (); ++i)
				showAtOnce (getPart (*whole, i), level);
		}
		else if (MeshAppearance * const mesh = dynamic_cast<MeshAppearance *> (appearance))
			mesh->showAtOnce ();
	}

	// A picture that the game has put on the old version.
	void takeSetTexture (Appearance const * const oldVersion, Appearance * const newVersion)
	{
		if (!oldVersion)
			return;

		if (DetailAppearance * const newDetail = newVersion->asDetailAppearance ())
		{
			if (DetailAppearance const * const oldDetail = oldVersion->asDetailAppearance ())
				newDetail->takeDetailSettings (*oldDetail);
		}
		else if (ComponentAppearance const * const newWhole = newVersion->asComponentAppearance ())
		{
			ComponentAppearance const * const oldWhole = oldVersion->asComponentAppearance ();
			int const count = newWhole->getObjectList ().getNumberOfObjects ();
			if (oldWhole && oldWhole->getObjectList ().getNumberOfObjects () == count)
				for (int i = 0; i < count; ++i)
					takeSetTexture (getPart (*oldWhole, i), getPart (*newWhole, i));
		}
		else if (MeshAppearance * const newMesh = dynamic_cast<MeshAppearance *> (newVersion))
		{
			if (MeshAppearance const * const oldMesh = dynamic_cast<MeshAppearance const *> (oldVersion))
				newMesh->takeSetTexture (*oldMesh);
		}
	}

	// ------------------------------------------------------------------

	class World
	{
	public:

		World () : m_original (0), m_counting (0) {}

		// All originals that the last whole scan came across, also those that cannot change now:
		// without an owner, or not the one that their object shows.
		int getOriginals () const { return m_original; }

		struct Item
		{
			Appearance * appearance;
			unsigned int number;
			bool operator== (Item const & rhs) const { return number == rhs.number; }
		};

		struct Next
		{
			Next () : appearance (0), whole (0) {}
			Appearance * appearance;
			AppearanceTemplate const * whole; // until the appearance can be made
		};

		int count () { return AppearanceRegister::getCount (); }
		double now () { return emscripten_get_now (); }

		bool look (int const index, Item & item, float & distance)
		{
			Appearance * const appearance = AppearanceRegister::get (index);
			countOriginal (*appearance);
			if (!hasToChange (*appearance))
				return false;

			item.appearance = appearance;
			item.number = AppearanceRegister::getNumber (appearance);

			Object const * const owner = appearance->getOwner ();
			Camera const * const camera = Game::getCamera ();
			distance = owner->isInWorld () && camera ? owner->getPosition_w ().magnitudeBetweenSquared (camera->getPosition_w ()) : 1e30f;
			return true;
		}

		void startLooking () { m_counting = 0; }
		void looked () { m_original = m_counting; }

		bool isValid (Item const & item)
		{
			return AppearanceRegister::getNumber (item.appearance) == item.number && hasToChange (*item.appearance);
		}

		bool hasFiles (Item const & item)
		{
			return ms_edition == FileEdition::Original || FileEdition::isReady (item.appearance->getAppearanceTemplateName ());
		}

		bool make (Item const & item, Next & next)
		{
			FileEdition::Scope const editionScope (ms_edition);

			AsynchronousLoader::PatientScope const patientScope;

			// a name that this edition does not have: the default model would stand there instead
			char const * const name = item.appearance->getAppearanceTemplateName ();
			if (!TreeFile::exists (name))
				return false;

			JobTrace::Scope const trace ("exchange makes", name, true);
			next.whole = AppearanceTemplateList::fetch (name);
			makeWhenPrepared (next);
			return true;
		}

		bool isComplete (Item const & item, Next & next)
		{
			FileEdition::Scope const editionScope (ms_edition);
			AsynchronousLoader::PatientScope const patientScope; // for the level on screen
			JobTrace::Scope const trace ("exchange completes", item.appearance->getAppearanceTemplateName (), true);
			if (!makeWhenPrepared (next))
				return false;
			bool const complete = EditionSwapNamespace::isComplete (item.appearance, next.appearance);
			return complete && !(item.appearance->getOwner ()->isInWorld () && isFading (item.appearance));
		}

		void show (Item const & item, Next & made)
		{
			Appearance * const next = made.appearance;
			JobTrace::Scope const trace ("exchange shows", next->getAppearanceTemplateName (), true);
			FileEdition::Scope const editionScope (ms_edition);

			Appearance * const oldVersion = item.appearance;
			Object * const owner = oldVersion->getOwner ();

			Levels levels;
			getLevels (oldVersion, next, levels);

			next->takeSettings (*oldVersion);
			takeSetTexture (oldVersion, next);

			CollisionProperty * const collision = owner->getCollisionProperty ();
			if (collision)
				if (Floor * const floor = collision->getFloor ())
					floor->replaceAppearance (oldVersion, next);
			passTrails (*owner, oldVersion, next);

			owner->replaceAppearance (next);

			// a player must not stand differently now than after a restart
			if (collision)
				collision->appearanceReplaced ();

			if (owner->isInWorld ())
			{
				Levels::const_iterator level = levels.begin ();
				showAtOnce (next, level);
				if (AlterScheduler::findObject (owner))
					owner->scheduleForAlter ();
			}
		}

		void drop (Next & next)
		{
			delete next.appearance;
			AppearanceTemplateList::release (next.whole);
			next = Next ();
		}

	private:

		// The trails of a weapon, a thrown weapon and a ship are children of the object, and ask its appearance for their
		// hardpoints in every frame: a weapon's until it has faded after the swing, a ship's as long as the ship exists.
		static void passTrails (Object & owner, Appearance const * const oldVersion, Appearance const * const newVersion)
		{
			for (int i = 0; i < owner.getNumberOfChildObjects (); ++i)
				if (Appearance * const appearance = owner.getChildObject (i)->getAppearance ())
					if (SwooshAppearance * const trail = appearance->asSwooshAppearance ())
						trail->replaceHardPointAppearance (oldVersion, newVersion);
		}

		static bool makeWhenPrepared (Next & next)
		{
			if (next.appearance)
				return true;
			if (!isPrepared (next.whole))
				return false;

			next.appearance = next.whole->createAppearance ();
			AppearanceTemplateList::release (next.whole);
			next.whole = 0;
			return true;
		}

		static bool isOfThisKind (Appearance const & appearance)
		{
			return appearance.asDetailAppearance () || appearance.asComponentAppearance () || dynamic_cast<MeshAppearance const *> (&appearance);
		}

		static bool isOriginal (Appearance const * const appearance)
		{
			FileEdition::Type edition;
			return appearance && appearance->getAppearanceTemplate () && AppearanceTemplateList::getEdition (appearance->getAppearanceTemplate (), edition) && edition == FileEdition::Original;
		}

		void countOriginal (Appearance const & appearance)
		{
			if (!ms_onlySharpen)
				return;

			// the detail levels of an original are not counted beside it
			Object const * const owner = appearance.getOwner ();
			if (isOriginal (&appearance) && (!owner || owner->getAppearance () == &appearance || !isOriginal (owner->getAppearance ())))
				++m_counting;
		}

		static bool hasToChange (Appearance const & appearance)
		{
			Object const * const owner = appearance.getOwner ();
			if (!owner || owner->getAppearance () != &appearance || !appearance.getAppearanceTemplate ())
				return false;

			FileEdition::Type edition;
			if (!isOfThisKind (appearance) || !AppearanceTemplateList::getEdition (appearance.getAppearanceTemplate (), edition) || edition == ms_edition)
				return false;

			// what a character wears or holds changes together with the character, but that one has been HD all along
			if (ms_onlySharpen)
				return true;
			for (Object const * parent = owner->getAttachedTo (); parent; parent = parent->getAttachedTo ())
				if (parent->getAppearance () && parent->getAppearance ()->asSkeletalAppearance2 ())
					return false;

			return true;
		}

		int m_original;
		int m_counting;
	};

	World                     ms_world;
	EditionSwapQueue<World> * ms_queue;

	ClientProceduralTerrainAppearance * getGround ()
	{
		TerrainObject * const terrain = TerrainObject::getInstance ();
		return terrain ? dynamic_cast<ClientProceduralTerrainAppearance *> (terrain->getAppearance ()) : 0;
	}

	bool changeGroundNext (ClientProceduralTerrainAppearance & ground)
	{
		JobTrace::Scope const trace ("exchange", "ground", true);
		return ground.changeEditionNext (ms_edition);
	}

	void tellBegin ()
	{
		tellStep ("begins", AppearanceRegister::getCount ());
		ms_tellGround = ms_tellObjects = ms_tellFiles = true;
	}

	// ------------------------------------------------------------------

	class SharpenWorld
	{
	public:

		double now () { return ms_world.now (); }
		void setOriginal (bool const original) { FileEdition::setWorldOriginal (original); }
		bool isSettled () { return EditionSwap::isSettled (); }
		int  getLeft () { return EditionSwap::getStillOriginal (); }
		void drop () { ms_queue->drop (); }

		bool isShown ()
		{
			return Game::getScene () && !Game::isSceneLoading () && !CuiLoadingManager::isLoadingScreenVisible ();
		}

		void begin ()
		{
			tellBegin ();
			ms_queue->restart ();
			ms_queue->clearNumbers ();
			lookAtGround ();
		}

		void lookAgain ()
		{
			ms_queue->lookAgain ();
			lookAtGround ();
		}

		bool changeGround ()
		{
			ClientProceduralTerrainAppearance * const ground = Game::getScene () ? getGround () : 0;
			for (double const end = now () + cs_loadBudget; ground && !ground->hasEdition (FileEdition::Hd); )
			{
				if (!changeGroundNext (*ground))
					return false; // its files are not there yet
				if (now () >= end)
					return true;
			}
			return false;
		}

		// after the objects: these are needed later, objects on screen now
		bool changePreload ()
		{
			AsynchronousLoader::PatientScope const patientScope;
			double const begin = now ();
			while (!AsynchronousLoader::hasPatientRequests () && EditionPreload::changeNext (FileEdition::Hd) && now () < begin + cs_budget) {}
			ms_longestUpdate = std::max (ms_longestUpdate, now () - begin);
			// what the last ones asked for is still on its way; other loads don't count, there may be new ones all the time
			return EditionPreload::getNumberOfOriginals () > 0 || AsynchronousLoader::hasPatientRequests ();
		}

	private:

		void lookAtGround ()
		{
			ms_groundSettled = false;
			ms_nextGround = 0.0;
		}
	};

	double const                   cs_timeForNewObjects = 60000.0;
	double const                   cs_reportTime = 5000.0;
	SharpenWorld                   ms_sharpenWorld;
	EditionSharpen<SharpenWorld> * ms_sharpen;
	bool                           ms_budgetWasOn;
	bool                           ms_budgetRuns;

	// Only while the player is in a world in which objects are exchanged.
	void useFrameBudget (bool const use)
	{
		if (use == ms_budgetRuns)
			return;
		if (use)
			ms_budgetWasOn = FrameBudget::isOn ();
		ms_budgetRuns = use;
		FrameBudget::setOn (use || ms_budgetWasOn);
	}

	double                         ms_nextReport;

	void reportSharpen ()
	{
		bool const ends = ms_sharpen->getState () == EditionSharpen<SharpenWorld>::Idle;
		if (!ends && ms_world.now () < ms_nextReport)
			return;

		ms_nextReport = ms_world.now () + cs_reportTime;
		ms_longestLoadStep = std::max (ms_longestLoadStep, AsynchronousLoader::takeLongestPatientStep ());
		printf ("SHARPEN %s ms=%.0f changed=%d still_original=%d objects=%d ground=%d held=%d longest_ms=%.1f longest_load_ms=%.1f bytes=%.0f\n", ends ? "done" : "runs",
			ends ? ms_sharpen->getTime () : ms_world.now () - ms_sharpen->getBegin (), ms_queue->getShown (), EditionSwap::getStillOriginal (), ms_world.getOriginals (), ms_groundSettled ? 0 : 1,
			EditionPreload::getNumberOfOriginals (), ms_longestUpdate, ms_longestLoadStep, static_cast<double> (MemoryManager::getCurrentNumberOfBytesAllocated ()));
	}

	// ------------------------------------------------------------------
	// For test builds: changes back and forth by itself and writes a line for each change.

	int    ms_flipsLeft;
	double ms_flipPause;   // milliseconds between a finished change and the next one
	double ms_flipTime;    // of the next change
	double ms_flipBegin;
	bool   ms_flipRuns;

	void updateFlips ()
	{
		if (!ms_flipsLeft || !getGround ())
			return;

		double const now = ms_world.now ();
		if (ms_flipTime == 0.0)
			ms_flipTime = now + ms_flipPause;

		if (ms_flipRuns)
		{
			if (!EditionSwap::isSettled ())
				return;
			printf ("EDITIONSWAP to=%s ms=%.0f objects=%d longest_ms=%.1f all=%d bytes=%.0f\n", ms_edition == FileEdition::Hd ? "hd" : "original",
				now - ms_flipBegin, ms_queue->getShown (), ms_longestUpdate, AppearanceRegister::getCount (), static_cast<double> (MemoryManager::getCurrentNumberOfBytesAllocated ()));
			ms_flipRuns = false;
			ms_flipTime = now + ms_flipPause;
			--ms_flipsLeft;
		}
		else if (now >= ms_flipTime)
		{
			ms_flipRuns = true;
			ms_flipBegin = now;
			ms_longestUpdate = 0.0;
			EditionSwap::start (ms_edition == FileEdition::Hd ? FileEdition::Original : FileEdition::Hd);
		}
	}
}

using namespace EditionSwapNamespace;

// What every thread did last, for the page: it works after the game's thread has gone. Empty when nothing was noted.
extern "C" EMSCRIPTEN_KEEPALIVE char const * swg_job_trace ()
{
	return JobTrace::text ();
}

// The renderer's marks: it does not know the engine's headers. store: 256 bytes that live from begin to end.
extern "C" void swg_job_mark (char const * const kind, char const * const name, void * const store, int const begin)
{
	typedef char Fits [sizeof (JobTrace::Scope) <= 256 ? 1 : -1];
	if (begin)
		new (store) JobTrace::Scope (kind, name, true);
	else
		static_cast<JobTrace::Scope *> (store)->~Scope ();
}

// ======================================================================

void EditionSwap::install ()
{
	// a player who has the original version, or no HD files, has nothing to sharpen
	JobTrace::on (ConfigFile::getKeyBool ("EditionSwap", "trace", false));
	ms_onlySharpen = ConfigFile::getKeyBool ("EditionSwap", "sharpen", false) && FileEdition::getChoice () == FileEdition::Hd && FileEdition::hasHdFiles ();
	ms_flipsLeft = ms_onlySharpen ? 0 : ConfigFile::getKeyInt ("EditionSwap", "flips", 0);
	if (!ms_onlySharpen && !ms_flipsLeft)
		return;

	JobTrace::on (true);
	AppearanceRegister::enable ();
	ms_edition = FileEdition::getChoice ();
	ms_queue = new EditionSwapQueue<World> (ms_world, cs_maximumWaiting, cs_rescan);
	if (ms_onlySharpen)
		ms_sharpen = new EditionSharpen<SharpenWorld> (ms_sharpenWorld, cs_timeForNewObjects);
	ms_flipPause = 1000.0 * ConfigFile::getKeyInt ("EditionSwap", "seconds", 30);
}

// ----------------------------------------------------------------------

void EditionSwap::start (FileEdition::Type const edition)
{
	if (!ms_queue || ms_onlySharpen || edition == ms_edition)
		return;

	ms_edition = edition;
	tellBegin ();
	JobTrace::Scope const trace ("exchange", "begins", true);
	ms_nextGround = 0.0;
	FileEdition::setChoice (edition);
	ms_queue->restart ();
	ms_queue->clearNumbers ();
}

// ----------------------------------------------------------------------

void EditionSwap::update ()
{
	JobTrace::picture (++ms_pictures);
	if (!ms_queue)
		return;

	updateFlips ();

	if (ms_sharpen)
	{
		bool const wasIdle = ms_sharpen->getState () == EditionSharpen<SharpenWorld>::Idle;
		bool const runs = ms_sharpen->update ();
		useFrameBudget (ms_sharpen->getState () == EditionSharpen<SharpenWorld>::Sharpening);
		if (runs || (!wasIdle && ms_sharpen->getState () == EditionSharpen<SharpenWorld>::Idle))
			reportSharpen ();
		if (!runs)
			return;
	}

	double const begin = ms_world.now ();
	double const end = begin + std::min (cs_budget, std::max (cs_leastBudget, FrameBudget::getLeft ()));

	// the ground first: it is on screen everywhere, and it changes in one go
	if (ms_world.now () >= ms_nextGround)
		if (ClientProceduralTerrainAppearance * const ground = getGround ())
			while (ms_world.now () < end)
				if (!changeGroundNext (*ground))
				{
					ms_nextGround = ms_world.now () + cs_groundWait;
					ms_groundSettled = ground->hasEdition (ms_edition);
					if (ms_groundSettled && ms_tellGround)
					{
						ms_tellGround = false;
						tellStep ("ground done", 0);
					}
					break;
				}

	double const left = end - ms_world.now ();
	if (left > 0.0)
	{
		JobTrace::Scope const trace ("exchange", "objects", true);
		ms_queue->step (left);
	}
	if (ms_tellObjects && ms_queue->isSettled ())
	{
		ms_tellObjects = false;
		tellStep ("objects done", ms_queue->getShown ());
	}
	if (ms_tellFiles && !ms_tellObjects && AsynchronousLoader::isIdle ())
	{
		ms_tellFiles = false;
		tellStep ("files and pictures done", 0);
	}
	ms_longestUpdate = std::max (ms_longestUpdate, ms_world.now () - begin);
}

// ----------------------------------------------------------------------

bool EditionSwap::isSettled ()
{
	ClientProceduralTerrainAppearance const * const ground = getGround ();
	return !ms_queue || (ms_queue->isSettled () && (!ground || (ms_groundSettled && ground->hasEdition (ms_edition))));
}

// ----------------------------------------------------------------------

void EditionSwap::enterWorld ()
{
	if (ms_sharpen)
	{
		ms_longestUpdate = 0.0;
		ms_longestLoadStep = 0.0;
		IGNORE_RETURN (AsynchronousLoader::takeLongestPatientStep ());
		ms_nextReport = 0.0;
		ms_sharpen->enter ();
		useFrameBudget (false);
	}
	else if (ms_queue)
		ms_queue->drop ();
}

// ----------------------------------------------------------------------

bool EditionSwap::isReadyToShow ()
{
	return !ms_sharpen || ms_sharpen->isReadyToShow ();
}

// ----------------------------------------------------------------------

void EditionSwap::leaveWorld ()
{
	if (ms_sharpen)
	{
		ms_sharpen->leave ();
		useFrameBudget (false);
	}
	else if (ms_queue)
		ms_queue->drop ();
}

// ----------------------------------------------------------------------

int EditionSwap::getStillOriginal ()
{
	if (!ms_sharpen || ms_sharpen->getState () == EditionSharpen<SharpenWorld>::Idle)
		return 0;

	return ms_world.getOriginals () + (getGround () && !ms_groundSettled ? 1 : 0) + EditionPreload::getNumberOfOriginals ();
}

// ======================================================================

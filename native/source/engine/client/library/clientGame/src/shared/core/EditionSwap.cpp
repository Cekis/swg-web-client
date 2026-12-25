// ======================================================================
// EditionSwap.cpp
// ======================================================================

#include "clientGame/FirstClientGame.h"
#include "clientGame/EditionSwap.h"

#include "EditionCover.h"
#include "EditionSharpen.h"
#include "EditionSwapQueue.h"
#include "clientGame/ClientEffectTemplateList.h"
#include "clientGame/CreatureObject.h"
#include "clientGame/Game.h"
#include "clientGame/GroundScene.h"
#include "clientGraphics/ShaderEffectList.h"
#include "clientGraphics/ShaderImplementation.h"
#include "clientGraphics/ShaderTemplateList.h"
#include "clientGraphics/StaticShader.h"
#include "clientGraphics/Texture.h"
#include "clientGraphics/TextureList.h"
#include "clientObject/ComponentAppearance.h"
#include "clientObject/ComponentAppearanceTemplate.h"
#include "clientObject/DetailAppearance.h"
#include "clientObject/DetailAppearanceTemplate.h"
#include "clientObject/GameCamera.h"
#include "clientObject/MeshAppearance.h"
#include "clientParticle/ParticleEffectAppearance.h"
#include "clientParticle/SwooshAppearance.h"
#include "clientSkeletalAnimation/MeshGeneratorTemplateList.h"
#include "clientSkeletalAnimation/SkeletalAppearance2.h"
#include "clientTerrain/ClientProceduralTerrainAppearance.h"
#include "clientTextureRenderer/TextureRendererList.h"
#include "clientUserInterface/CuiLoadingManager.h"
#include "clientUserInterface/CuiSystemMessageManager.h"
#include "sharedCollision/CollisionProperty.h"
#include "sharedCollision/Floor.h"
#include "sharedFile/AsynchronousLoader.h"
#include "sharedFile/TreeFile.h"
#include "sharedFoundation/ConfigFile.h"
#include "sharedFoundation/FrameBudget.h"
#include "sharedFoundation/JobTrace.h"
#include "clientGame/ShipStation.h"
#include "sharedMath/Rectangle2d.h"
#include "sharedMemoryManager/MemoryManager.h"
#include "sharedObject/AlterScheduler.h"
#include "sharedObject/AppearancePreload.h"
#include "sharedObject/AppearanceRegister.h"
#include "sharedObject/AppearanceTemplate.h"
#include "sharedObject/AppearanceTemplateList.h"
#include "sharedObject/CellProperty.h"
#include "sharedObject/Object.h"
#include "sharedObject/ObjectList.h"
#include "sharedTerrain/TerrainObject.h"
#include "sharedUtility/LocalMachineOptionManager.h"
#include "UnicodeUtils.h"

#include <algorithm>
#include <cstdio>
#include <emscripten.h>
#include <set>
#include <string>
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
	bool              ms_button;        // the player can switch
	std::set<unsigned int> ms_cannotChange; // objects whose file the wanted edition does not have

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
		else if (ParticleEffectAppearance * const newEffect = newVersion->asParticleEffectAppearance ())
		{
			if (ParticleEffectAppearance const * const oldEffect = oldVersion->asParticleEffectAppearance ())
				newEffect->takeEffectSettings (*oldEffect);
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

		// All of them in one go. A scan in slices misses one whose place in the register changes when another object goes.
		int countLeft ()
		{
			int left = 0;
			for (int i = AppearanceRegister::getCount () - 1; i >= 0; --i)
				if (hasToChange (*AppearanceRegister::get (i)))
					++left;
			return left;
		}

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
			{
				if (ms_button)
					IGNORE_RETURN (ms_cannotChange.insert (item.number));
				return false;
			}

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
			if (appearance.asDetailAppearance () || appearance.asComponentAppearance () || dynamic_cast<MeshAppearance const *> (&appearance))
				return true;

			// effects that end do so with their old files; what a musician or dancer has is held by others too
			ParticleEffectAppearance const * const effect = ms_button ? appearance.asParticleEffectAppearance () : 0;
			return effect && effect->isInfiniteLooping () && !isOnPerson (*appearance.getOwner ());
		}

		static bool isOnPerson (Object const & object)
		{
			for (Object const * parent = object.getAttachedTo (); parent; parent = parent->getAttachedTo ())
				if (parent->getAppearance () && parent->getAppearance ()->asSkeletalAppearance2 ())
					return true;
			return false;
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

			if (!ms_cannotChange.empty () && ms_cannotChange.count (AppearanceRegister::getNumber (&appearance)))
				return false;

			// what a character wears or holds changes together with the character: that one has been HD all along, or
			// has changed already
			return ms_onlySharpen || ms_button || !isOnPerson (*owner);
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
	// The player's switch. Everything that is loaded either changes its files in place, and whoever holds it goes on
	// with it, or belongs to objects that get a new version.

	int const    cs_coverWaiting = 64;
	int const    cs_picturesAtATime = 64;

	class CoverWorld;
	extern CoverWorld ms_coverWorld;
	void tellListener ();

	EditionSwap::DialogCheck ms_dialogCheck;
	EditionSwap::Listener    ms_listener;
	bool                     ms_asked;
	bool                     ms_rest;    // a switch ended before everything was exchanged

	class CoverWorld
	{
	public:

		CoverWorld () : m_running (0), m_programsLeft (false), m_plantsAsked (false), m_groundAsked (false), m_kept (0), m_pictures (0), m_steps (0), m_left (0), m_goesBack (false), m_begin (0.0), m_loadTime (0.0), m_longest (0.0) {}

		double now () { return ms_world.now (); }
		bool   mayChange () { return EditionSwap::canChange () == EditionSwap::Yes; }
		void   progress (int const percent) { CuiLoadingManager::setFullscreenLoadingPercent (percent); }
		bool   isQuiet () { return AsynchronousLoader::isIdle (); }

		void cover (bool const show)
		{
			CuiLoadingManager::setFullscreenLoadingEnabled (show);
			if (show)
				CuiLoadingManager::setFullscreenLoadingString (Unicode::narrowToWide (ms_edition == FileEdition::Hd ? "Changing to Classic" : "Changing to HD"));
			else
			{
				GroundScene::endLookRound (dynamic_cast<GroundScene *> (Game::getScene ()));
				tellListener ();
			}
		}

		void change ()
		{
			FileEdition::Type const edition = ms_edition == FileEdition::Hd ? FileEdition::Original : FileEdition::Hd;
			ms_queue->drop ();
			ms_edition = edition;
			ms_cannotChange.clear ();
			if (!m_goesBack)
			{
				m_begin = now ();
				m_longest = 0.0;
			}
			double const begin = now ();

			// people first: they give back their meshes and skins, and build them again when they are drawn
			for (int i = 0; i < AppearanceRegister::getCount (); ++i)
				if (SkeletalAppearance2 * const person = AppearanceRegister::get (i)->asSkeletalAppearance2 ())
					person->changeEdition (edition);

			LocalMachineOptionManager::rememberChoices ();
			FileEdition::setChoice (edition);
			LocalMachineOptionManager::readAgain ();
			GroundScene::setCameraFarPlane (GroundScene::getCameraFarPlane ());
			GroundScene::setCameraFarPlaneSpace (GroundScene::getCameraFarPlaneSpace ());
			Game::setBrightness (Game::getBrightness ());
			Game::setContrast (Game::getContrast ());
			Game::setGamma (Game::getGamma ());

			m_toLoad.clear ();
			m_kept = ShaderImplementation::changeEdition (edition);
			m_kept += ShaderEffectList::changeEdition (edition);
			m_kept += TextureList::changeEdition (edition, m_toLoad);
			m_kept += ShaderTemplateList::changeEdition (edition);
			m_kept += MeshGeneratorTemplateList::changeEdition (edition);
			m_kept += TextureRendererList::changeEdition (edition);
			m_kept += AppearanceTemplateList::changeEdition (edition);
			m_kept += ClientEffectTemplateList::changeEdition (edition);
			m_programsLeft = true;
			m_pictures = static_cast<int> (m_toLoad.size ());
			m_longest = std::max (m_longest, now () - begin);
		}

		int getToLoad () { return static_cast<int> (m_toLoad.size ()) + m_running + (m_programsLeft ? 1 : 0); }

		void load (double const budget)
		{
			double const begin = now ();
			while (!m_toLoad.empty () && m_running < cs_picturesAtATime)
			{
				Texture const * const texture = m_toLoad.back ();
				m_toLoad.pop_back ();
				if (!AsynchronousLoader::isEnabled () || texture->getReferenceCount () == 1)
				{
					TextureList::loadAgain (texture, ms_edition);
					if (now () >= begin + budget)
						break;
					continue;
				}
				m_runningPictures.insert (texture);
				++m_running;
				FileEdition::Scope const editionScope (ms_edition);
				AsynchronousLoader::addFile (texture->getName (), pictureIsThere, const_cast<Texture *> (texture));
			}
			while (m_programsLeft && now () < begin + budget)
				m_programsLeft = ShaderImplementation::makeNextAgain ();
			m_longest = std::max (m_longest, now () - begin);
		}

		void finishLoading ()
		{
			while (!m_runningPictures.empty ())
			{
				Texture const * const texture = *m_runningPictures.begin ();
				AsynchronousLoader::remove (pictureIsThere, const_cast<Texture *> (texture));
				pictureIsThere (const_cast<Texture *> (texture));
			}
			for (; !m_toLoad.empty (); m_toLoad.pop_back ())
				TextureList::loadAgain (m_toLoad.back (), ms_edition);
			while (m_programsLeft)
				m_programsLeft = ShaderImplementation::makeNextAgain ();
		}

		void loaded ()
		{
			if (ClientProceduralTerrainAppearance const * const ground = getGround ())
				ground->updateAllShaders ();
			else
				StaticShader::updateAll ();
			m_loadTime = now () - m_begin;
			m_plantsAsked = false;
			m_groundAsked = false;
			ms_groundSettled = false;
			EditionPreload::changeAll ();
			ms_queue->setMaximumWaiting (cs_coverWaiting);
			ms_queue->restart ();
			ms_queue->clearNumbers ();
		}

		bool exchange (double const budget)
		{
			double const begin = now ();
			double const end = begin + budget;
			bool const more = exchangeUntil (end);
			m_longest = std::max (m_longest, now () - begin);
			return more;
		}

		int getExchanged ()
		{
			int const all = ms_queue->getShown () + ms_queue->getLeft ();
			return all > 0 ? 100 * ms_queue->getShown () / all : 0;
		}

		int getDone () { return ms_queue->getShown () + m_steps; }

		void refused ()
		{
			printf ("EDITION to=%s complete=0 stays=%s reason=loads_do_not_end\n", getName (getOther ()), getName (ms_edition));
			tellPlayer ("The game is still loading. %s stays.", ms_edition);
		}

		void goesBack ()
		{
			m_goesBack = true;
			m_left = ms_queue->getLeft () + (ms_groundSettled ? 0 : 1);
			printf ("EDITION to=%s complete=0 back=%s reason=does_not_end left=%d ground=%d ms=%.0f\n", getName (ms_edition), getName (getOther ()), m_left, ms_groundSettled ? 1 : 0, now () - m_begin);
			ms_queue->drop ();
		}

		void beginLooking ()
		{
			// given up in the middle: what is drawn next must not be half and half
			if (ClientProceduralTerrainAppearance * const ground = getGround ())
				ground->finishEditionExchange (ms_edition);
			ms_queue->setMaximumWaiting (cs_maximumWaiting);
			Game::garbageCollect (true);
			GroundScene::lookRound ();
		}

		bool isLooking () { return GroundScene::isLookingRound (); }

		void end (bool const complete)
		{
			// one that arrived in the last pictures is exchanged in view
			ms_rest = !complete || ms_world.countLeft () > 0;
			if (ms_rest)
				ms_queue->lookAgain ();
			changePeople ();
			if (m_goesBack)
				tellPlayer ("Not everything could be changed. %s is in use again.", ms_edition);
			ms_queue->setMaximumWaiting (cs_maximumWaiting);
			if (ms_edition == FileEdition::Hd)
				allowSharpen ();
			report (complete);
			m_goesBack = false;
		}

		static FileEdition::Type getOther () { return ms_edition == FileEdition::Hd ? FileEdition::Original : FileEdition::Hd; }
		static char const * getName (FileEdition::Type const edition) { return edition == FileEdition::Hd ? "HD" : "Classic"; }

	private:

		static void pictureIsThere (void * const data);

		static void tellPlayer (char const * const text, FileEdition::Type const stays)
		{
			char message [128];
			snprintf (message, sizeof (message), text, getName (stays));
			CuiSystemMessageManager::sendFakeSystemMessage (Unicode::narrowToWide (message));
		}

		bool exchangeUntil (double const end)
		{
			if (ClientProceduralTerrainAppearance * const ground = getGround ())
			{
				if (!m_plantsAsked)
				{
					ground->plantAgain ();
					m_plantsAsked = true;
				}
				while (now () < end && ground->changeEditionNext (ms_edition, EditionSwap::isDrawingStopped ()))
					++m_steps;
				if (now () >= end || !ground->hasEdition (ms_edition))
					return true;
				ms_groundSettled = true;
				if (!m_groundAsked)
				{
					float const everywhere = 65536.0f;
					ground->setLevelOfDetailThreshold (ground->getLevelOfDetailThreshold ());
					ground->setHighLevelOfDetailThreshold (ground->getHighLevelOfDetailThreshold ());
					ground->invalidateRegion (Rectangle2d (-everywhere, -everywhere, everywhere, everywhere));
					m_groundAsked = true;
				}
			}

			if (ms_queue->isAtRest () && !ms_queue->isSettled ())
				ms_queue->lookAgain ();
			ms_queue->step (end - now ());
			if (!ms_queue->isSettled ())
				return true;
			if (ms_world.countLeft () > 0)
			{
				ms_queue->lookAgain ();
				return true;
			}

			while (EditionPreload::changeNext (ms_edition))
			{
				++m_steps;
				if (now () >= end)
					return true;
			}
			changePeople ();
			return getGround () && getGround ()->isRebuilding ();
		}

		// One who was still being loaded for the other edition arrives with it.
		static void changePeople ()
		{
			for (int i = 0; i < AppearanceRegister::getCount (); ++i)
				if (SkeletalAppearance2 * const person = AppearanceRegister::get (i)->asSkeletalAppearance2 ())
					if (person->getFileEdition () != ms_edition)
						person->changeEdition (ms_edition);
		}

		// What stands in the world and still has the old files. Effects that end by themselves, and those on people, are counted apart.
		static int getOldInWorld (int & effects, std::string & names)
		{
			int old = 0;
			for (int i = 0; i < AppearanceRegister::getCount (); ++i)
			{
				Appearance const & appearance = *AppearanceRegister::get (i);
				Object const * const owner = appearance.getOwner ();
				if (!owner || !owner->isInWorld () || owner->getAppearance () != &appearance || !appearance.getAppearanceTemplate ())
					continue;
				FileEdition::Type edition = ms_edition;
				if (SkeletalAppearance2 const * const person = appearance.asSkeletalAppearance2 ())
					edition = person->getFileEdition ();
				else
					IGNORE_RETURN (AppearanceTemplateList::getEdition (appearance.getAppearanceTemplate (), edition));
				if (edition == ms_edition || ms_cannotChange.count (AppearanceRegister::getNumber (&appearance)))
					continue;
				if (appearance.asParticleEffectAppearance () || appearance.asSwooshAppearance ())
				{
					++effects;
					continue;
				}
				if (++old <= 5)
				{
					names += ' ';
					names += appearance.getAppearanceTemplateName ();
				}
			}
			return old;
		}

		static void allowSharpen ()
		{
			if (!ms_sharpen && ConfigFile::getKeyBool ("EditionSwap", "sharpen", false))
			{
				ms_onlySharpen = true;
				ms_sharpen = new EditionSharpen<SharpenWorld> (ms_sharpenWorld, cs_timeForNewObjects);
			}
		}

		// What still has the old files is listed by name: at the end nothing may be there that a fresh start does not have.
		void report (bool const ended)
		{
			int effects = 0;
			std::string names;
			int const old = getOldInWorld (effects, names);
			bool const complete = ended && old == 0;
			typedef void (*List) (FileEdition::Type, std::vector<std::string> &);
			struct Kind { char const * name; List list; } const kinds [] =
			{
				{ "programs", ShaderImplementation::listOthers },
				{ "effects", ShaderEffectList::listOthers },
				{ "pictures", TextureList::listOthers },
				{ "shaders", ShaderTemplateList::listOthers },
				{ "meshes_of_people", MeshGeneratorTemplateList::listOthers },
				{ "skins", TextureRendererList::listOthers },
				{ "models", AppearanceTemplateList::listOthers },
				{ "client_effects", ClientEffectTemplateList::listOthers }
			};

			// going back is told as such: the line for the edition that was asked for has said complete=0
			printf ("EDITION %s=%s complete=%d ms=%.0f load_ms=%.0f longest_ms=%.1f pictures=%d objects=%d old_in_world=%d ending_effects=%d only_other=%d kept_at_first=%d bytes=%.0f\n", m_goesBack ? "returned" : "to", getName (ms_edition),
				complete ? 1 : 0, now () - m_begin, m_loadTime, m_longest, m_pictures, ms_queue->getShown (), old, effects, static_cast<int> (ms_cannotChange.size ()), m_kept, static_cast<double> (MemoryManager::getCurrentNumberOfBytesAllocated ()));
			if (old)
				printf ("EDITION old in_world=%d%s\n", old, names.c_str ());
			for (unsigned int i = 0; i < sizeof (kinds) / sizeof (kinds [0]); ++i)
			{
				std::vector<std::string> names;
				kinds [i].list (ms_edition, names);
				if (names.empty ())
					continue;
				printf ("EDITION kept %s=%d", kinds [i].name, static_cast<int> (names.size ()));
				for (unsigned int j = 0; j < names.size () && j < 5; ++j)
					printf (" %s", names [j].c_str ());
				printf ("\n");
			}
		}

	private:

		std::vector<Texture const *> m_toLoad;          // each is held once by this list
		std::set<Texture const *>    m_runningPictures; // so are these
		int                          m_running;
		bool                         m_programsLeft;
		bool                         m_plantsAsked;
		bool                         m_groundAsked;
		int                          m_kept;
		int                          m_pictures;
		int                          m_steps;  // of the ground and of files held in memory
		int                          m_left;
		bool                         m_goesBack;
		double                       m_begin;
		double                       m_loadTime;
		double                       m_longest;
	};

	CoverWorld                 ms_coverWorld;
	EditionCover<CoverWorld> * ms_cover;

	void CoverWorld::pictureIsThere (void * const data)
	{
		Texture const * const texture = static_cast<Texture const *> (data);
		if (!ms_coverWorld.m_runningPictures.erase (texture))
			return;
		--ms_coverWorld.m_running;
		TextureList::loadAgain (texture, ms_edition);
	}

	void tellListener ()
	{
		if (ms_listener)
			ms_listener (ms_edition);
	}

	void leaveCover ()
	{
		ms_asked = false;
		ms_rest = false;
		if (ms_cover)
			ms_cover->leave ();
	}

	bool isFlying (CreatureObject const & player)
	{
		if (Game::isSpace () && player.getShipStation () != ShipStation::ShipStation_None)
			return true;
		TerrainObject const * const terrain = TerrainObject::getConstInstance ();
		float height = 0.0f;
		return player.isRidingMount () && terrain && terrain->getHeight (player.getPosition_w (), height) && player.getPosition_w ().y > height + 6.0f;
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

namespace EditionSwapNamespace
{
	// ------------------------------------------------------------------
	// For tests: the same way as the options window, with the same refusals.

	int volatile     ms_hook;            // 1 Classic, 2 HD, 3 the other one
	int              ms_switchesLeft;
	double           ms_switchTime;

	void askForTest (FileEdition::Type const edition)
	{
		static char const * const answers [] = { "yes", "same_edition", "no_files", "no_world", "still_loading", "combat", "dead", "flying", "dialog" };
		EditionSwap::Answer const answer = EditionSwap::ask (edition);
		printf ("EDITION asked=%s answer=%s\n", edition == FileEdition::Hd ? "HD" : "Classic", answers [answer]);
	}

	void updateTests ()
	{
		FileEdition::Type const other = ms_edition == FileEdition::Hd ? FileEdition::Original : FileEdition::Hd;
		if (int const hook = __atomic_exchange_n (&ms_hook, 0, __ATOMIC_ACQ_REL))
			askForTest (hook == 3 ? other : hook == 2 ? FileEdition::Hd : FileEdition::Original);

		if (ms_switchesLeft <= 0)
			return;
		double const now = ms_world.now ();
		if (EditionSwap::canChange () != EditionSwap::Yes || ms_cover->getState () != EditionCover<CoverWorld>::Idle)
			ms_switchTime = now + ms_flipPause;
		else if (now >= ms_switchTime)
		{
			--ms_switchesLeft;
			askForTest (other);
			ms_switchTime = now + ms_flipPause;
		}
	}
}

using namespace EditionSwapNamespace;

// From the page, on any thread. 1 HD, 0 Classic, below 0 the other one. False: this start cannot switch.
extern "C" EMSCRIPTEN_KEEPALIVE int swg_edition_ask (int const edition)
{
	if (!ms_button)
		return 0;
	__atomic_store_n (&ms_hook, edition < 0 ? 3 : edition ? 2 : 1, __ATOMIC_RELEASE);
	return 1;
}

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
	ms_button = !ms_flipsLeft && FileEdition::hasHdFiles () && ConfigFile::getKeyBool ("EditionSwap", "button", false);
	if (!ms_onlySharpen && !ms_flipsLeft && !ms_button)
		return;

	JobTrace::on (true);
	AppearanceRegister::enable ();
	ms_edition = FileEdition::getChoice ();
	ms_queue = new EditionSwapQueue<EditionSwapNamespace::World> (ms_world, cs_maximumWaiting, cs_rescan);
	if (ms_onlySharpen)
		ms_sharpen = new EditionSharpen<SharpenWorld> (ms_sharpenWorld, cs_timeForNewObjects);
	if (ms_button)
		ms_cover = new EditionCover<CoverWorld> (ms_coverWorld);
	ms_switchesLeft = ms_button ? ConfigFile::getKeyInt ("EditionSwap", "switches", 0) : 0;
	ms_flipPause = 1000.0 * ConfigFile::getKeyInt ("EditionSwap", "seconds", 30);
}

// ----------------------------------------------------------------------

void EditionSwap::start (FileEdition::Type const edition)
{
	if (!ms_queue || ms_onlySharpen || ms_button || edition == ms_edition)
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

	if (ms_cover)
	{
		updateTests ();
		if (ms_asked)
		{
			ms_asked = false;
			if (!ms_cover->start ())
				tellListener ();
		}
		ms_cover->update ();
		if (ms_cover->getState () != EditionCover<CoverWorld>::Idle)
			return;
		ms_rest = ms_rest && !isSettled ();
	}

	if (ms_rest)
	{
	}
	else if (ms_sharpen)
	{
		bool const wasIdle = ms_sharpen->getState () == EditionSharpen<SharpenWorld>::Idle;
		bool const runs = ms_sharpen->update ();
		useFrameBudget (ms_sharpen->getState () == EditionSharpen<SharpenWorld>::Sharpening);
		if (runs || (!wasIdle && ms_sharpen->getState () == EditionSharpen<SharpenWorld>::Idle))
			reportSharpen ();
		if (!runs)
			return;
	}
	else if (ms_button)
		return;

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
	leaveCover ();
	if (ms_sharpen && ms_edition == FileEdition::Hd)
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
	leaveCover ();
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

bool EditionSwap::hasButton ()
{
	return ms_button;
}

// ----------------------------------------------------------------------

EditionSwap::Answer EditionSwap::canChange ()
{
	if (!ms_button)
		return NoFiles;

	CreatureObject const * const player = Game::getPlayerCreature ();
	if (!Game::getScene () || !player || !player->isInWorld ())
		return NoWorld;
	bool const covered = ms_cover->getState () != EditionCover<CoverWorld>::Idle;
	if (Game::isSceneLoading () || (!covered && CuiLoadingManager::getFullscreenLoadingEnabled ()) || ms_rest || (ms_sharpen && ms_sharpen->getState () != EditionSharpen<SharpenWorld>::Idle))
		return StillLoading;
	if (player->isDead () || player->isIncapacitated ())
		return Dead;
	if (player->isInCombat ())
		return Combat;
	if (isFlying (*player))
		return Flying;
	if (ms_dialogCheck && ms_dialogCheck ())
		return Dialog;
	return Yes;
}

// ----------------------------------------------------------------------

EditionSwap::Answer EditionSwap::ask (FileEdition::Type const edition)
{
	if (ms_button && edition == ms_edition)
		return SameEdition;
	Answer const answer = canChange ();
	ms_asked = answer == Yes;
	return answer;
}

// ----------------------------------------------------------------------

bool EditionSwap::goBack ()
{
	return ms_cover && ms_cover->goBack ();
}

// ----------------------------------------------------------------------

bool EditionSwap::isDrawingStopped ()
{
	return ms_cover && ms_cover->isDrawingStopped ();
}

// ----------------------------------------------------------------------

void EditionSwap::setDialogCheck (DialogCheck const check)
{
	ms_dialogCheck = check;
}

// ----------------------------------------------------------------------

void EditionSwap::setListener (Listener const listener)
{
	ms_listener = listener;
}

// ======================================================================

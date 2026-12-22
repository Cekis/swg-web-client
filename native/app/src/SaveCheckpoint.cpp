// ======================================================================
//
// SaveCheckpoint.cpp  (Claude FILES lane, R2-FILES-01; browser only)
//
// Natively the window's X ends Game::run and ClientMain.cpp:500-515 then
// saves the player's settings, chat history and options. A browser tab is
// gone before that chain can write a file, so the page asks for the same
// chain earlier, without closing (library_swg_win32.js "close": leave
// prompt, page gone, page hidden). Win32User.cpp calls this on the game
// thread from Os::update, at the start of a frame.
//
// The calls and their order are ClientMain's; then ~GroundScene's character
// preview, which native reaches later in the same shutdown. The buffered
// chat-log lines (ChatLogManager::remove) go first, outside the hold.
//
// ======================================================================

#include "FirstSwgClient.h"

#include "clientGame/ChatLogManager.h"
#include "clientGame/Game.h"
#include "clientGame/GroundScene.h"
#include "clientUserInterface/CuiCachedAvatarManager.h"
#include "clientUserInterface/CuiChatHistory.h"
#include "clientUserInterface/CuiSettings.h"
#include "clientUserInterface/CuiWorkspace.h"
#include "sharedUtility/CurrentUserOptionManager.h"
#include "sharedUtility/LocalMachineOptionManager.h"
#include "swgClientUserInterface/SwgCuiChatWindow.h"
#include "swgClientUserInterface/SwgCuiHudFactory.h"

#include <emscripten/emscripten.h>
#include <typeinfo>

extern "C" void swg_userfs_hold(int on);           // library_swg_userfs.js: what is written goes to the store only, whole or not at all
void swgBrowserCheckpointCuiSettings(bool begin);     // patches/ CuiSettings.cpp
void swgBrowserCheckpointCuiChatHistory(bool begin);  // patches/ CuiChatHistory.cpp

// Counters for tests and the page: [0] saves run, [1] requests refused (not in the world), [2] last save, microseconds.
static int s_saveStats[4];
extern "C" EMSCRIPTEN_KEEPALIVE int *swg_save_stats() { return s_saveStats; }

extern "C" void swg_browser_save_checkpoint()
{
	// Only with a character fully in the world and its HUD built: before that the settings maps are empty or belong to
	// another character (SwgCuiHudFactory::createHudIfNeeded loads them), and while zoning they are being replaced.
	CuiWorkspace * const workspace = CuiWorkspace::getGameWorkspace();
	if (Game::isOver() || !dynamic_cast<GroundScene *>(Game::getScene()) || Game::isSceneLoading() ||
	    !Game::getPlayerCreature() || !workspace || SwgCuiHudFactory::shouldCreateInterface())
	{
		++s_saveStats[1];
		return;
	}

	double const start = emscripten_get_now();
	ChatLogManager::flush();   // appends, as its own flush every 50 lines does: stays in the session's files
	swg_userfs_hold(1);
	swgBrowserCheckpointCuiSettings(true);
	swgBrowserCheckpointCuiChatHistory(true);

	workspace->saveAllSettings();
	SwgCuiChatWindow * const chatWindow = safe_cast<SwgCuiChatWindow *>(workspace->findMediatorByType(typeid(SwgCuiChatWindow)));
	if (chatWindow != NULL)
		chatWindow->saveSettings();
	CuiSettings::save();
	CuiChatHistory::save();
	CurrentUserOptionManager::save();
	LocalMachineOptionManager::save();
	IGNORE_RETURN(CuiCachedAvatarManager::saveScenePlayer());

	swgBrowserCheckpointCuiChatHistory(false);
	swgBrowserCheckpointCuiSettings(false);
	swg_userfs_hold(0);
	s_saveStats[2] = static_cast<int>((emscripten_get_now() - start) * 1000.0);
	++s_saveStats[0];
}

// ======================================================================

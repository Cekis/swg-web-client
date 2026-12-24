// ======================================================================
// EditionSwap.h
//
// Original <-> HD while the game runs: buildings, rooms, doors, props, plants
// and the ground. Not: characters, effects, sky, water and the interface.
//
// [EditionSwap] sharpen=1: enter a world with its original files and exchange
// them for HD once it is shown, see EditionSharpen.h. What cannot be exchanged
// is HD from the start.
// [EditionSwap] button=1: the player can switch between Classic and HD in the
// options window while he stands in the world, see EditionCover.h. This covers
// everything: also people, effects, sky, water, the interface and settings.
// [EditionSwap] switches=N, seconds=S: for test builds, with button=1: asks for the
// other edition N times, S seconds after the world is shown or the last one ended.
// swg_edition_ask (1 HD, 0 Classic, -1 the other one) does it once, from the page.
// [EditionSwap] flips, seconds: for test builds, changes back and forth.
// Without these lines nothing here runs.
// ======================================================================

#ifndef INCLUDED_EditionSwap_H
#define INCLUDED_EditionSwap_H

#include "sharedFile/FileEdition.h"

class EditionSwap
{
public:

	static void install ();                        // before the first appearance exists
	static void start (FileEdition::Type edition); // between two frames
	static void update ();                         // once per frame, before drawing
	static bool isSettled ();                      // everything it covers has the chosen edition

	static void enterWorld ();                     // before the first file of a world is read
	static bool isReadyToShow ();                  // false: the load screen has to stay a little longer
	static void leaveWorld ();                     // before the objects of a world are deleted
	static int  getStillOriginal ();               // objects, ground and files held in memory; 0 at the end

	enum Answer { Yes, SameEdition, NoFiles, NoWorld, StillLoading, Combat, Dead, Flying, Dialog };
	static bool   hasButton ();
	static Answer canChange ();                    // now, to the other edition
	static Answer ask (FileEdition::Type edition); // Yes: the page comes up in the next frame
	static bool   goBack ();                       // "back" on the loading page; false: the page is not up for a switch
	static bool   isDrawingStopped ();             // the world is between the editions

	typedef bool (*DialogCheck) ();                // true: a trade or a server's window is open
	typedef void (*Listener) (FileEdition::Type);  // a switch has ended or was taken back: this edition is in use
	static void   setDialogCheck (DialogCheck check);
	static void   setListener (Listener listener);
};

#endif

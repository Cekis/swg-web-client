// ======================================================================
// EditionSwap.h
//
// Original <-> HD while the game runs: buildings, rooms, doors, props, plants
// and the ground. Not: characters, effects, sky, water and the interface.
//
// [EditionSwap] sharpen=1: enter a world with its original files and exchange
// them for HD once it is shown, see EditionSharpen.h. What cannot be exchanged
// is HD from the start.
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
};

#endif

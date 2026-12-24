// ======================================================================
//
// SmallFiles.cpp
//
// ======================================================================

#include "sharedFile/FirstSharedFile.h"
#include "sharedFile/SmallFiles.h"

#ifdef __EMSCRIPTEN__

#include "sharedFile/OsFile.h"
#include "sharedFile/TreeFile.h"
#include "sharedCompression/ZlibCompressor.h"
#include "sharedFoundation/ConfigFile.h"
#include "sharedSynchronization/Mutex.h"

#include <algorithm>
#include <emscripten.h>
#include <stdlib.h>
#include <string.h>

// ======================================================================

namespace SmallFilesNamespace
{
	int const cms_largestFile = 64 * 1024;
	int const cms_largestAnimation = 256 * 1024;    // the calm moods, conversation among them, are the longest ones
	int const cms_largestGap = 32 * 1024;           // fetched along rather than asking twice
	int const cms_largestRequest = 512 * 1024;      // what the server gives at once
	int const cms_entriesPerCall = 4096;
	int const cms_pauseMilliseconds = 5;            // between two requests
	int const cms_maximumFailures = 3;
	int const cms_largestRead = 4 * 1024 * 1024;

	// Kinds that lead to other files. Of the .iff files only object templates and tables.
	char const * const cms_kinds[] =
	{
		"apt", "ash", "cdf", "cef", "cmp", "eft", "ffe", "ilf", "inc", "lat", "lay", "lmg", "lod", "lsb", "ltn", "mkr", "pal", "pln",
		"pob", "prt", "psh", "pst", "sat", "sfp", "sht", "skt", "snd", "spr", "swh", "trt", "vsh"
	};

	// How each kind of creature stands, turns, walks and runs. All others come with the table of its kind.
	char const * const cms_firstAnimations[] =
	{
		"_idl_stand_breathe.ans", "_std_turn_left.ans", "_std_turn_right.ans", "_loc_walk.ans", "_loc_jog.ans", "_loc_run.ans"
	};

	// Read whole when the inventory opens for the first time. Up to 2 MB each, and in some game folders beside the archives.
	char const * const cms_itemTexts[] = { "string/en/static_item_n.stf", "string/en/static_item_d.stf" };

	struct Request
	{
		int first;
		int last;
		int bytes;   // of the files, without the gaps
	};

	// All of this belongs to the fetching thread that does the idle work, one at a time.
	enum Phase { P_wait, P_list, P_plan, P_fetch };
	Phase           ms_phase;
	int             ms_node;
	int             ms_entry;
	int             ms_failures;

	// Files that are fetched together: first the list, then the requests, the most useful one first.
	struct Set
	{
		OsFile::Piece * pieces;
		int             numberOfPieces;
		int             capacity;
		Request *       requests;
		int             numberOfRequests;
		int             nextRequest;
	};
	Set             ms_small;
	Set             ms_interfaceSounds;   // before the small files
	Set             ms_sounds;            // after them

	int const       cms_sets = 3;
	Set * const     ms_sets[cms_sets] = { &ms_interfaceSounds, &ms_small, &ms_sounds };
	int             ms_nextSet;
	int64           ms_soundRoom;         // bytes that are left of the limit
	Set *           ms_wantedFor;         // of the file isWanted() was asked about last

	Set             ms_animations;     // of the table that is on its turn
	int64           ms_animationRoom;

	int const       cms_tables = 256;
	int const       cms_tableName = 128;
	Mutex           ms_tableMutex;     // for the next two; a table's name stays, so it is taken only once
	char            ms_tables[cms_tables][cms_tableName];
	int             ms_numberOfTables;
	int             ms_nextTable;

	int             ms_animationLimit; // bytes, 0 = off
	int             ms_limit;          // bytes, 0 = off
	int             ms_soundLimit;     // bytes, 0 = off
	int             ms_delay;          // milliseconds
	double          ms_startAt;
	bool            ms_started;        // game thread

	bool isSmallFile(char const *name);
	Set *getSoundSet(char const *name);
	bool isWanted(char const *name, int bytes);
	void add(Set &set, int archive, int offset, int bytes);
	void addWanted(int archive, int offset, int bytes);
	void addItemTexts();
	int  comparePieces(void const *left, void const *right);
	int  compareRequests(void const *left, void const *right);
	bool plan(Set &set, int64 room);
	int64 getMemory(Set const &set);
	bool fetchNext(Set &set);
	bool readTable(char const *name);
	int  workOnAnimations();
	int  work();
}
using namespace SmallFilesNamespace;

// ======================================================================

void SmallFiles::install()
{
	int const megabytes = ConfigFile::getKeyInt("SharedFile", "smallFilesMB", 64);   // 0 = off
	ms_limit = (megabytes < 0 ? 0 : megabytes > 256 ? 256 : megabytes) * 1024 * 1024;
	int const sounds = ConfigFile::getKeyInt("SharedFile", "soundsMB", 0);   // 0 = off; meant: 56
	ms_soundLimit = (sounds < 0 ? 0 : sounds > 256 ? 256 : sounds) * 1024 * 1024;
	ms_soundRoom = ms_soundLimit;
	int const animations = ConfigFile::getKeyInt("SharedFile", "animationsMB", 48);   // 0 = off
	ms_animationLimit = (animations < 0 ? 0 : animations > 256 ? 256 : animations) * 1024 * 1024;
	ms_animationRoom = ms_animationLimit;
	ms_delay = ConfigFile::getKeyInt("SharedFile", "smallFilesDelay", 10) * 1000;   // seconds of play before the first request
}

// ----------------------------------------------------------------------

void SmallFiles::start()
{
	OsFile::setPlaying();
	if (ms_started || (!ms_limit && !ms_soundLimit && !ms_animationLimit))
		return;
	ms_startAt = emscripten_get_now() + ms_delay;
	ms_started = OsFile::setIdleWork(work);
}

// ----------------------------------------------------------------------

void SmallFiles::stop()
{
	if (ms_started)
		OsFile::setIdleWork(NULL);
	ms_animationLimit = 0;
}

// ----------------------------------------------------------------------

void SmallFiles::addAnimationTable(char const * const fileName)
{
	if (!ms_animationLimit || strlen(fileName) >= static_cast<size_t>(cms_tableName))
		return;

	ms_tableMutex.enter();
		bool isNew = ms_numberOfTables < cms_tables;
		for (int i = 0; isNew && i < ms_numberOfTables; ++i)
			isNew = strcmp(ms_tables[i], fileName) != 0;
		if (isNew)
			strcpy(ms_tables[ms_numberOfTables++], fileName);
	ms_tableMutex.leave();

	// before the start it waits in the list
	if (isNew && ms_started)
		IGNORE_RETURN(OsFile::setIdleWork(work));
}

// ----------------------------------------------------------------------

bool SmallFiles::isInArchive(char const * const fileName)
{
	int archive = -1;
	int offset = 0;
	int bytes = 0;
	int length = 0;
	return TreeFile::findStoredFile(fileName, archive, offset, bytes, length) && archive >= 0 && bytes > 0 && length > 0;
}

// ----------------------------------------------------------------------

bool SmallFiles::isInMemory(char const * const fileName)
{
	int archive = -1;
	int offset = 0;
	int bytes = 0;
	int length = 0;
	return TreeFile::findStoredFile(fileName, archive, offset, bytes, length) && archive >= 0 && bytes > 0 && OsFile::isInMemory(archive, offset, bytes);
}

// ----------------------------------------------------------------------

bool SmallFiles::readFile(char const * const fileName, byte *&data, int &length)
{
	int archive = -1;
	int offset = 0;
	int bytes = 0;
	if (!TreeFile::findStoredFile(fileName, archive, offset, bytes, length) || archive < 0 || bytes <= 0 || length <= 0 || length > cms_largestRead)
		return false;
	byte * const stored = new byte[static_cast<size_t>(bytes)];
	bool ok = OsFile::readArchive(archive, offset, stored, bytes) == bytes;
	if (ok && bytes == length)
	{
		data = stored;
		return true;
	}
	if (ok)
	{
		data = new byte[static_cast<size_t>(length)];
		ok = ZlibCompressor().expand(stored, bytes, data, length) == length;
		if (!ok)
		{
			delete [] data;
			data = NULL;
		}
	}
	delete [] stored;
	return ok;
}

// ======================================================================

// The short sounds of every place: interface, steps, doors, weapons, blows, things and voices. The noises of creatures and
// the ambience of single planets are left out.

Set *SmallFilesNamespace::getSoundSet(char const * const name)
{
	static char const * const kinds[] = { "wep_", "cbt_", "item_", "pl_", "fs_", "str_", "exp_" };

	if (!strncmp(name, "voice/", 6))
		return &ms_sounds;
	if (strncmp(name, "sample/", 7) != 0)
		return NULL;
	char const * const sound = name + 7;
	if (!strncmp(sound, "ui_", 3) || !strncmp(sound, "sys_", 4))
		return &ms_interfaceSounds;
	for (size_t i = 0; i < sizeof(kinds) / sizeof(kinds[0]); ++i)
		if (!strncmp(sound, kinds[i], strlen(kinds[i])))
			return &ms_sounds;
	return strstr(sound, "_fs_") || strstr(sound, "footstep") || strstr(sound, "door_") ? &ms_sounds : NULL;
}

// ----------------------------------------------------------------------

bool SmallFilesNamespace::isWanted(char const * const name, int const bytes)
{
	if (bytes <= 0 || bytes > cms_largestFile)
		return false;
	ms_wantedFor = ms_soundLimit ? getSoundSet(name) : NULL;
	if (!ms_wantedFor && ms_limit && isSmallFile(name))
		ms_wantedFor = &ms_small;
	return ms_wantedFor != NULL;
}

// ----------------------------------------------------------------------

bool SmallFilesNamespace::isSmallFile(char const * const name)
{
	char const * const dot = strrchr(name, '.');
	if (!dot)
		return false;
	if (!strcmp(dot + 1, "iff"))
		return !strncmp(name, "object/", 7) || !strncmp(name, "datatables/", 11);
	for (size_t i = 0; i < sizeof(cms_kinds) / sizeof(cms_kinds[0]); ++i)
		if (!strcmp(dot + 1, cms_kinds[i]))
			return true;
	size_t const length = strlen(name);
	for (size_t i = 0; !strcmp(dot + 1, "ans") && i < sizeof(cms_firstAnimations) / sizeof(cms_firstAnimations[0]); ++i)
	{
		size_t const end = strlen(cms_firstAnimations[i]);
		if (length > end && !strcmp(name + length - end, cms_firstAnimations[i]))
			return true;
	}
	return false;
}

// ----------------------------------------------------------------------

void SmallFilesNamespace::add(Set &set, int const archive, int const offset, int const bytes)
{
	if (set.numberOfPieces == set.capacity)
	{
		int const capacity = set.capacity ? set.capacity * 2 : 1024;
		void * const larger = realloc(set.pieces, sizeof(OsFile::Piece) * static_cast<size_t>(capacity));
		if (!larger)
			return;
		set.pieces = static_cast<OsFile::Piece *>(larger);
		set.capacity = capacity;
	}
	OsFile::Piece &piece = set.pieces[set.numberOfPieces++];
	piece.archive = archive;
	piece.offset = offset;
	piece.length = bytes;
	piece.bytes = NULL;
}

// ----------------------------------------------------------------------

void SmallFilesNamespace::addWanted(int const archive, int const offset, int const bytes)
{
	if (!OsFile::isKept(archive, offset))   // it may have come with an animation table
		add(*ms_wantedFor, archive, offset, bytes);
}

// ----------------------------------------------------------------------

void SmallFilesNamespace::addItemTexts()
{
	for (size_t i = 0; i < sizeof(cms_itemTexts) / sizeof(cms_itemTexts[0]); ++i)
	{
		int archive = -1;
		int offset = 0;
		int bytes = 0;
		int length = 0;
		if (!TreeFile::findStoredFile(cms_itemTexts[i], archive, offset, bytes, length))
		{
			OsFile * const file = OsFile::open(cms_itemTexts[i]);
			archive = file ? file->getArchive() : -1;   // -1: the player's own file, already here
			bytes = file ? file->length() : 0;
			offset = 0;
			delete file;
		}
		if (archive >= 0 && bytes > 0 && bytes <= cms_largestRead)
			add(ms_small, archive, offset, bytes);
	}
}

// ----------------------------------------------------------------------

int SmallFilesNamespace::comparePieces(void const * const left, void const * const right)
{
	OsFile::Piece const &l = *static_cast<OsFile::Piece const *>(left);
	OsFile::Piece const &r = *static_cast<OsFile::Piece const *>(right);
	if (l.archive != r.archive)
		return l.archive < r.archive ? -1 : 1;
	return l.offset < r.offset ? -1 : l.offset > r.offset ? 1 : 0;
}

// ----------------------------------------------------------------------
// The request that brings the most files goes first: 200 of about 5000 bring three quarters.

int SmallFilesNamespace::compareRequests(void const * const left, void const * const right)
{
	Request const &l = *static_cast<Request const *>(left);
	Request const &r = *static_cast<Request const *>(right);
	int const files = (r.last - r.first) - (l.last - l.first);
	return files ? files : l.first - r.first;
}

// ----------------------------------------------------------------------

bool SmallFilesNamespace::plan(Set &set, int64 room)
{
	if (!set.numberOfPieces)
		return false;
	qsort(set.pieces, static_cast<size_t>(set.numberOfPieces), sizeof(OsFile::Piece), comparePieces);
	set.requests = static_cast<Request *>(malloc(sizeof(Request) * static_cast<size_t>(set.numberOfPieces)));
	if (!set.requests)
		return false;

	// a table names some files several times
	int different = 1;
	for (int i = 1; i < set.numberOfPieces; ++i)
		if (comparePieces(&set.pieces[different - 1], &set.pieces[i]) != 0)
			set.pieces[different++] = set.pieces[i];
	set.numberOfPieces = different;

	int end = 0;
	for (int i = 0; i < set.numberOfPieces; ++i)
	{
		OsFile::Piece const &piece = set.pieces[i];
		Request * const open = set.numberOfRequests ? &set.requests[set.numberOfRequests - 1] : NULL;
		if (open && set.pieces[open->first].archive == piece.archive && piece.offset - end <= cms_largestGap &&
			piece.offset + piece.length - set.pieces[open->first].offset <= cms_largestRequest)
		{
			open->last = i;
			open->bytes += piece.length;
			end = std::max(end, piece.offset + piece.length);
			continue;
		}
		Request const request = { i, i, piece.length };
		set.requests[set.numberOfRequests++] = request;
		end = piece.offset + piece.length;
	}
	qsort(set.requests, static_cast<size_t>(set.numberOfRequests), sizeof(Request), compareRequests);

	// The list counts as well
	void * const smaller = realloc(set.pieces, sizeof(OsFile::Piece) * static_cast<size_t>(set.numberOfPieces));
	if (smaller)
		set.pieces = static_cast<OsFile::Piece *>(smaller);
	room -= static_cast<int64>(sizeof(OsFile::Piece)) * set.numberOfPieces;
	int kept = 0;
	for (int i = 0; i < set.numberOfRequests; ++i)
		if (set.requests[i].bytes <= room)
		{
			room -= set.requests[i].bytes;
			set.requests[kept++] = set.requests[i];
		}
	set.numberOfRequests = kept;
	return kept > 0 && OsFile::addKeptPieces(set.pieces, set.numberOfPieces);
}

// ----------------------------------------------------------------------
// Of a planned set.

int64 SmallFilesNamespace::getMemory(Set const &set)
{
	int64 bytes = static_cast<int64>(sizeof(OsFile::Piece)) * set.numberOfPieces;
	for (int i = 0; i < set.numberOfRequests; ++i)
		bytes += set.requests[i].bytes;
	return bytes;
}

// ----------------------------------------------------------------------
// False after the last one. A server that does not answer three times in a row is left alone.

bool SmallFilesNamespace::fetchNext(Set &set)
{
	Request const &request = set.requests[set.nextRequest++];
	if (OsFile::keepPieces(set.pieces + request.first, request.last - request.first + 1))
		ms_failures = 0;
	else if (++ms_failures == cms_maximumFailures)
		return false;
	return set.nextRequest < set.numberOfRequests;
}

// ----------------------------------------------------------------------
// Names stand in the table as zero-terminated text with their folder.

bool SmallFilesNamespace::readTable(char const * const name)
{
	int archive = -1;
	int offset = 0;
	int bytes = 0;
	int length = 0;
	byte *data = NULL;
	bool const ok = SmallFiles::readFile(name, data, length);

	static char const folder[] = "appearance/animation/";
	int const folderLength = static_cast<int>(sizeof(folder)) - 1;
	for (int i = 0; ok && i < length - folderLength; ++i)
	{
		if (data[i] != 'a' || memcmp(data + i, folder, static_cast<size_t>(folderLength)) != 0)
			continue;
		char const * const file = reinterpret_cast<char const *>(data + i);
		int const fileLength = static_cast<int>(strnlen(file, static_cast<size_t>(length - i)));
		i += fileLength;
		int unpacked = 0;
		if (i < length && fileLength < cms_tableName && !strcmp(file + fileLength - 4, ".ans") &&
			TreeFile::findStoredFile(file, archive, offset, bytes, unpacked) && archive >= 0 && bytes > 0 && bytes <= cms_largestAnimation && !OsFile::isKept(archive, offset))
			add(ms_animations, archive, offset, bytes);
	}
	delete [] data;
	return ok;
}

// ----------------------------------------------------------------------
// -1: nothing to do.

int SmallFilesNamespace::workOnAnimations()
{
	if (ms_animations.requests)
	{
		if (fetchNext(ms_animations))
			return 0;
		free(ms_animations.requests);
		memset(&ms_animations, 0, sizeof(ms_animations));
	}

	char name[cms_tableName];
	ms_tableMutex.enter();
		bool const some = ms_nextTable < ms_numberOfTables;
		if (some)
			strcpy(name, ms_tables[ms_nextTable++]);
	ms_tableMutex.leave();
	if (!some)
		return -1;

	ms_failures = 0;
	IGNORE_RETURN(readTable(name));
	if (plan(ms_animations, ms_animationRoom))
	{
		ms_animationRoom -= getMemory(ms_animations);
		return 0;
	}
	free(ms_animations.pieces);
	free(ms_animations.requests);
	memset(&ms_animations, 0, sizeof(ms_animations));
	return 0;
}

// ----------------------------------------------------------------------
// See OsFile::setIdleWork.

int SmallFilesNamespace::work()
{
	if (ms_animationLimit)
	{
		int const next = workOnAnimations();
		if (next >= 0)
			return next;
	}
	if (ms_nextSet == cms_sets)
		return -1;

	switch (ms_phase)
	{
	case P_wait:
		{
			double const left = ms_startAt - emscripten_get_now();
			if (left > 0.0)
				return static_cast<int>(left) + 1;
			ms_phase = P_list;
			return 0;
		}

	case P_list:
		{
			int const entries = TreeFile::listStoredFiles(ms_node, ms_entry, ms_entry + cms_entriesPerCall, isWanted, addWanted);
			ms_entry += cms_entriesPerCall;
			if (entries < 0)
			{
				if (ms_limit)
					addItemTexts();
				ms_phase = P_plan;
			}
			else if (ms_entry >= entries)
			{
				ms_entry = 0;
				++ms_node;
			}
			return 1;
		}

	case P_plan:
		if (plan(*ms_sets[ms_nextSet], ms_nextSet == 1 ? ms_limit : ms_soundRoom))
		{
			if (ms_nextSet != 1)
				ms_soundRoom -= getMemory(*ms_sets[ms_nextSet]);
			ms_phase = P_fetch;
			return 0;
		}
		return ++ms_nextSet < cms_sets ? 0 : -1;

	case P_fetch:
	default:
		{
			Set &set = *ms_sets[ms_nextSet];
			if (fetchNext(set))
				return cms_pauseMilliseconds;
			free(set.requests);
			set.requests = NULL;
			ms_failures = 0;
			ms_phase = P_plan;
			return ++ms_nextSet < cms_sets ? 0 : -1;
		}
	}
}

#endif
// ======================================================================

//
// AsynchronousLoader.cpp
// Copyright 2002 Sony Online Entertainment
// All Rights Reserved
//
// ======================================================================

#include "sharedFile/FirstSharedFile.h"
#include "sharedFile/AsynchronousLoader.h"

#include "sharedDebug/DebugFlags.h"
#include "sharedFile/ConfigSharedFile.h"
#ifdef __EMSCRIPTEN__
#include "sharedFile/FileStreamer.h"
#endif
#include "sharedFile/Iff.h"
#include "sharedFile/MemoryFile.h"
#include "sharedFile/TreeFile.h"
#include "sharedFoundation/Clock.h"
#include "sharedFoundation/ExitChain.h"
#include "sharedFoundation/Os.h"
#include "sharedFoundation/MemoryBlockManagerMacros.h"
#include "sharedFoundation/MemoryBlockManager.h"
#include "sharedSynchronization/Mutex.h"
#include "sharedSynchronization/Semaphore.h"
#include "sharedThread/RunThread.h"
#include "sharedThread/ThreadHandle.h"

#include <deque>
#include <string>
#include <vector>
#include <map>

#if defined(_DEBUG) || defined(__EMSCRIPTEN__)
#include <algorithm>
#include <math.h>
#endif
#ifdef __EMSCRIPTEN__
#include <string.h>
#include <strings.h>
#include "sharedFoundation/ConfigFile.h"
#include "sharedFoundation/FrameBudget.h"
#endif

// ======================================================================

const Tag TAG_ASYN = TAG(A,S,Y,N);
const Tag TAG_EXTN = TAG(E,X,T,N);
const Tag TAG_LOAD = TAG(L,O,A,D);

// ======================================================================

namespace AsynchronousLoaderNamespace
{
	struct ExtensionFunctions
	{
		char                                *extension;
		AsynchronousLoader::FetchFunction    fetchFunction;
		AsynchronousLoader::ReleaseFunction  releaseFunction;
	};
	typedef stdvector<ExtensionFunctions>::fwd ExtensionFunctionsList;

	struct FileRecord
	{
	public:
		int8          alreadyCached;
		const int8    extensionFunctionsIndex;
		const char    fileName[2];

	private:
		FileRecord();
		FileRecord &operator =(const FileRecord &);
	};
	typedef stdvector<FileRecord *>::fwd FileRecordList;

	class FileMapComparison
	{
	public:
		bool operator ()(const char *lhs, const char *rhs) const;
	};

	typedef stdmap<const char *, FileRecordList *, FileMapComparison>::fwd  FileMap;

	struct CachedFile
	{
		FileRecord   *fileRecord;
		AbstractFile *file;
		const void   *resource;
	};
	typedef stdvector<CachedFile>::fwd   CachedFiles;
	typedef stdvector<CachedFiles*>::fwd CachedFilesPool;

	struct Request
	{
		FileRecordList                 *fileRecordList;
		AsynchronousLoader::Callback    callback;
		void                           *data;
		CachedFiles                    *cachedFiles;
#ifdef __EMSCRIPTEN__
		double                          completedAt;
		float                           urgency;
		float                           reach;      // see AsynchronousLoader::setDistanceFunction
#endif
	};
	typedef stddeque<Request *>::fwd  Requests;

	void remove();
	void submitRequest(Request *request);
	void threadRoutine();

#ifdef __EMSCRIPTEN__
	// Browser build: the list was built from the stock files, so it misses the shaders and textures that a replaced
	// mesh or shader names. The loader thread reads those names from the file itself, loads what they name, and hands
	// every file over unpacked. The game thread then neither reads nor inflates them.
	typedef std::map<const char *, FileRecord *, FileMapComparison> NamedRecords;
	NamedRecords                                ms_namedRecords;       // loader thread only, until it has exited
	std::vector<char *>                         ms_addedRecords;
	bool                                        ms_loadNamedFiles = false;
	bool                                        ms_unpackFiles = false;
	int                                         ms_shaderExtension = -1;
	int                                         ms_textureExtension = -1;

	bool                                        ms_removing = false;
	bool                                        ms_reading = false;     // the loader thread works on the first pending request
	double                                      ms_waitLimitMs = 500.0;

	AsynchronousLoader::Callback                ms_distanceCallback = NULL;
	AsynchronousLoader::DistanceFunction        ms_distanceFunction = NULL;

	Request *takeCompletedRequest();
	float distanceOf(Request const *request, bool loaded);
	float reachOfMesh(byte const *data, int size);
	bool goesFirst(Request const *a, Request const *b);
	void sortPending();
	bool readerIsBlocked();
	// [SharedFile] prefetchFiles: while one file is read, the next ones are already on their way, up to a bound: what was
	// fetched has to stay in the block cache (96 MB, shared with everything else) until it is read.
	struct Ahead
	{
		FileRecord *fileRecord;
		void const *resource;    // in memory already, with a reference for this request
		int         bytes;       // on their way
	};
	typedef std::vector<Ahead> AheadList;
	int const                                   cms_prefetchBytes = 16 * 1024 * 1024;     // start nothing more above this
	int const                                   cms_prefetchRequests = 4;
	AheadList                                   ms_firstFiles;         // loader thread only: of the next requests

	void prefetchNextFiles(std::vector<FileRecord *> const &records, size_t current, AheadList &ahead);

	void indexRecords();
	void addNamedFiles(byte const *data, int length, std::vector<FileRecord *> &records);
#endif

#ifdef _DEBUG
	static void debugReport();
#endif

	bool                                        ms_installed;
#ifdef _DEBUG
	bool                                        ms_debugDisable;
	bool                                        ms_debugReport;
	bool                                        ms_suspendThread;
	bool                                        ms_threadIsSuspended;
	bool                                        ms_suspendCallbacks;
	int                                         ms_numberOfRequests;
	int                                         ms_numberOfPendingRequests;
	int                                         ms_numberOfCompletedRequests;
	int                                         ms_numberOfSubmittedRequests;
	int                                         ms_numberOfRetiredRequests;
	int                                         ms_numberOfFetchedResources;
	int                                         ms_numberOfAlreadyCachedFiles;
#endif
	int                                         ms_numberOfCachedBytes;
	int                                         ms_numberOfPostponedRequests;
	int const                                   cms_postponeThreshold = 128 * 1024 * 1024;
	int                                         ms_enabled;
	ThreadHandle                                ms_threadHandle;
	Semaphore                                   ms_eventsPending;
	Mutex                                       ms_mutex;
	Requests                                    ms_pendingRequests;
	Requests                                    ms_completedRequests;
	char                                       *ms_fileData;
	FileMap                                     ms_fileMap;
	ExtensionFunctionsList                      ms_extensionFunctionsList;
	CachedFilesPool                             ms_cachedFilesPool;
	MemoryBlockManager           *ms_requestMemoryBlockManager;
}
using namespace AsynchronousLoaderNamespace;

// ======================================================================

bool AsynchronousLoaderNamespace::FileMapComparison::operator()(const char *lhs, const char *rhs) const
{
	return strcmp(lhs, rhs) < 0;
}

// ======================================================================

#ifdef __EMSCRIPTEN__

// Game thread only: the owners belong to it. 0 for requests that can't tell a distance. A mesh brings its collision shape
// along, so a loaded one counts from its edge, and one whose size isn't known counts as near: it never waits.
float AsynchronousLoaderNamespace::distanceOf(Request const * const request, bool const loaded)
{
	if (!request->callback || !ms_distanceFunction || request->callback != ms_distanceCallback || (loaded && request->reach < 0.0f))
		return 0.0f;
	return (*ms_distanceFunction)(request->data, loaded ? request->reach : 0.0f);
}

// ----------------------------------------------------------------------
// How far a mesh file's bounds and collision shape reach from the origin, or -1 when they aren't plain boxes or spheres.

namespace AsynchronousLoaderNamespace
{
	struct Block
	{
		byte const *p, *end;     // contents
		char const *name;        // form type or chunk name
		byte const *next;
	};

	bool readBlock(byte const *p, byte const *end, Block &b)
	{
		if (end - p < 8)
			return false;
		unsigned const size = (unsigned(p[0 + 4]) << 24) | (p[5] << 16) | (p[6] << 8) | p[7];
		if (size > static_cast<size_t>(end - p - 8))
			return false;
		bool const form = memcmp(p, "FORM", 4) == 0;
		if (form && size < 4)
			return false;
		b.name = reinterpret_cast<char const *>(form ? p + 8 : p);
		b.p = p + (form ? 12 : 8);
		b.next = b.end = p + 8 + size;
		return true;
	}

	bool isNamed(Block const &b, char const *name) { return memcmp(b.name, name, 4) == 0; }

	float length(float const *v) { return sqrtf(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]); }

	float reachOfExtent(Block const &extent)
	{
		if (isNamed(extent, "NULL"))
			return 0.0f;
		bool const box = isNamed(extent, "EXBX");
		Block version, b;
		if ((!box && !isNamed(extent, "EXSP")) || !readBlock(extent.p, extent.end, version))
			return -1.0f;
		for (byte const *p = version.p; readBlock(p, version.end, b); p = b.next)
		{
			float v[6];
			if (box && isNamed(b, "BOX ") && b.end - b.p >= 24)
			{
				memcpy(v, b.p, 24);
				float corner[3];
				for (int i = 0; i < 3; ++i)
				{
					if (!(v[i] >= v[i + 3]))
						return -1.0f;
					corner[i] = std::max(fabsf(v[i]), fabsf(v[i + 3]));
				}
				return length(corner);
			}
			if (!box && isNamed(b, "SPHR") && b.end - b.p >= 16)
			{
				memcpy(v, b.p, 16);
				return length(v) + v[3];
			}
		}
		return -1.0f;
	}
}

float AsynchronousLoaderNamespace::reachOfMesh(byte const * const data, int const size)
{
	Block mesh, version, appearance, contents, extent, collision;
	if (!readBlock(data, data + size, mesh) || !isNamed(mesh, "MESH") || !readBlock(mesh.p, mesh.end, version) || (!isNamed(version, "0004") && !isNamed(version, "0005")))
		return -1.0f;
	if (!readBlock(version.p, version.end, appearance) || !isNamed(appearance, "APPR") || !readBlock(appearance.p, appearance.end, contents) || !isNamed(contents, "0003"))
		return -1.0f;
	if (!readBlock(contents.p, contents.end, extent) || isNamed(extent, "NULL") || !readBlock(extent.next, contents.end, collision))
		return -1.0f;
	float const a = reachOfExtent(extent), b = reachOfExtent(collision);
	return a < 0.0f || b < 0.0f ? -1.0f : std::max(a, b);
}

// ----------------------------------------------------------------------

bool AsynchronousLoaderNamespace::goesFirst(Request const * const a, Request const * const b)
{
	return FrameBudget::isNear(a->urgency) && !FrameBudget::isNear(b->urgency);
}

// ----------------------------------------------------------------------
// Read near things first; the rest keeps the native order, because a mesh that seems far may be a large one that reaches
// the player: its size isn't known before it is read. Call with ms_mutex held. The request being read stays first; the one
// that ends the thread, last.

void AsynchronousLoaderNamespace::sortPending()
{
	Requests::iterator const first = ms_pendingRequests.begin() + (ms_reading && !ms_pendingRequests.empty() ? 1 : 0);
	Requests::iterator last = first;
	for (; last != ms_pendingRequests.end() && (*last)->fileRecordList; ++last)
		(*last)->urgency = distanceOf(*last, false);
	std::stable_sort(first, last, goesFirst);
}

// ----------------------------------------------------------------------
// Finished loads that wait must not keep the next files from being read: one of those may be something the player can touch.
// So when their memory stops the reader, they run at once, as they do without a budget. Call with ms_mutex held.

bool AsynchronousLoaderNamespace::readerIsBlocked()
{
	return ms_numberOfPostponedRequests > 0 && ms_numberOfCachedBytes > cms_postponeThreshold;
}

// ----------------------------------------------------------------------
// Frame budget (off by default): the next request to finish now, or NULL. Call with ms_mutex held and
// ms_completedRequests not empty. Requests whose owner can't tell a distance (skinned meshes of players and creatures),
// cancelled ones and everything near the player go first and never wait. The rest: nearest first, within the budget.

AsynchronousLoaderNamespace::Request *AsynchronousLoaderNamespace::takeCompletedRequest()
{
	Requests::iterator best = ms_completedRequests.begin();
	if (!ms_removing && FrameBudget::isOn())
	{
		Requests::iterator const end = ms_completedRequests.end();
		Requests::iterator oldest = best;
		for (Requests::iterator i = best; i != end; ++i)
		{
			Request * const request = *i;
			if (request->urgency < 0.0f)
				request->urgency = distanceOf(request, true);
			if (!request->callback || FrameBudget::isNear(request->urgency))
			{
				best = i;
				oldest = end;
				break;
			}
			if (request->urgency < (*best)->urgency)
				best = i;
			if (request->completedAt < (*oldest)->completedAt)
				oldest = i;
		}
		if (oldest != end)
		{
			double const waited = FrameBudget::clock() - (*oldest)->completedAt;
			if (!readerIsBlocked() && !FrameBudget::allow(FrameBudget::K_finishedLoad, static_cast<int>(ms_completedRequests.size()), waited, ms_waitLimitMs))
				return NULL;
			if (FrameBudget::mustRun(waited, ms_waitLimitMs))
				best = oldest;
		}
	}
	Request * const request = *best;
	ms_completedRequests.erase(best);
	return request;
}

// ----------------------------------------------------------------------
// One record per file name, as in the list: alreadyCached must be shared by every request that wants the file.
void AsynchronousLoaderNamespace::indexRecords()
{
	for (FileMap::iterator i = ms_fileMap.begin(); i != ms_fileMap.end(); ++i)
		for (FileRecordList::iterator j = i->second->begin(); j != i->second->end(); ++j)
			ms_namedRecords.insert(NamedRecords::value_type((*j)->fileName, *j));

	for (size_t i = 0; i < ms_extensionFunctionsList.size(); ++i)
	{
		if (strcmp(ms_extensionFunctionsList[i].extension, "sht") == 0)
			ms_shaderExtension = static_cast<int>(i);
		else if (strcmp(ms_extensionFunctionsList[i].extension, "dds") == 0)
			ms_textureExtension = static_cast<int>(i);
	}
}

// ----------------------------------------------------------------------
// Append the records of the shaders and textures named in an unpacked .msh, .mgn or .sht file.
// A name that is not a file costs one failed lookup; one that is missed loads on the game thread as before.

void AsynchronousLoaderNamespace::addNamedFiles(byte const * const data, int const length, std::vector<FileRecord *> &records)
{
	static char const * const roots[2] = { "shader", "texture" };
	int const extensions[2] = { ms_shaderExtension, ms_textureExtension };

	for (int end = 5; end < length; ++end)
	{
		if (data[end] != '\0' || data[end - 4] != '.')
			continue;

		char const * const suffix = reinterpret_cast<char const *>(data + end - 3);
		int const kind = strcasecmp(suffix, "sht") == 0 ? 0 : strcasecmp(suffix, "dds") == 0 ? 1 : -1;
		if (kind < 0 || extensions[kind] < 0)
			continue;

		int const rootLength = static_cast<int>(strlen(roots[kind]));
		int first = end;
		while (first > 0 && data[first - 1] > ' ' && data[first - 1] < 127 && end - first < Os::MAX_PATH_LENGTH - 1)
			--first;
		// the byte before a name can be a printable part of the chunk length
		while (first < end && !(strncasecmp(reinterpret_cast<char const *>(data + first), roots[kind], rootLength) == 0 && (data[first + rootLength] == '/' || data[first + rootLength] == '\\')))
			++first;
		if (first == end)
			continue;

		char name[Os::MAX_PATH_LENGTH];
		TreeFile::fixUpFileName(reinterpret_cast<char const *>(data + first), name);

		NamedRecords::iterator found = ms_namedRecords.find(name);
		if (found == ms_namedRecords.end())
		{
			// same layout as the records in the list
			char * const memory = new char[2 + strlen(name) + 1];
			memory[0] = 0;
			memory[1] = static_cast<char>(extensions[kind]);
			strcpy(memory + 2, name);
			ms_addedRecords.push_back(memory);
			FileRecord * const record = reinterpret_cast<FileRecord *>(memory);
			found = ms_namedRecords.insert(NamedRecords::value_type(record->fileName, record)).first;
		}
		if (std::find(records.begin(), records.end(), found->second) == records.end())
			records.push_back(found->second);
	}
}

// ----------------------------------------------------------------------
// The file at current is about to be read: name the ones after it, then the first file of the next requests.
// ahead[i] belongs to records[i]. Which files are read, in which order and by whom stays as it is.

void AsynchronousLoaderNamespace::prefetchNextFiles(std::vector<FileRecord *> const &records, size_t const current, AheadList &ahead)
{
	Ahead const nothing = { NULL, NULL, 0 };
	if (ahead.size() <= current)
		ahead.resize(current + 1, nothing);

	int bytes = 0;
	for (size_t i = current + 1; i < ahead.size(); ++i)
		bytes += ahead[i].bytes;

	while (ahead.size() < records.size())
	{
		if (bytes >= cms_prefetchBytes)
			return;

		Ahead next = nothing;
		next.fileRecord = records[ahead.size()];
		if (!next.fileRecord->alreadyCached)
		{
			AsynchronousLoader::FetchFunction const fetchFunction = ms_extensionFunctionsList[next.fileRecord->extensionFunctionsIndex].fetchFunction;
			if (fetchFunction)
				next.resource = fetchFunction(next.fileRecord->fileName);
			if (!next.resource)
				next.bytes = TreeFile::prefetch(next.fileRecord->fileName);
			if (next.bytes < 0)
				return;
		}
		bytes += next.bytes;
		ahead.push_back(next);
	}

	AheadList first;
	ms_mutex.enter();
		for (size_t i = 1; i < ms_pendingRequests.size() && static_cast<int>(first.size()) < cms_prefetchRequests && ms_pendingRequests[i]->fileRecordList; ++i)
			if (ms_pendingRequests[i]->callback)
			{
				Ahead next = nothing;
				next.fileRecord = ms_pendingRequests[i]->fileRecordList->front();
				first.push_back(next);
			}
	ms_mutex.leave();

	size_t kept = 0;
	for (; kept < first.size(); ++kept)
	{
		Ahead &next = first[kept];
		size_t i = 0;
		while (i < ms_firstFiles.size() && ms_firstFiles[i].fileRecord != next.fileRecord)
			++i;
		if (i < ms_firstFiles.size())
			next.bytes = ms_firstFiles[i].bytes;
		else if (bytes >= cms_prefetchBytes)
			break;
		else if (!next.fileRecord->alreadyCached && !ms_extensionFunctionsList[next.fileRecord->extensionFunctionsIndex].fetchFunction)
			next.bytes = TreeFile::prefetch(next.fileRecord->fileName);
		if (next.bytes < 0)
			break;
		bytes += next.bytes;
	}
	first.resize(kept, nothing);
	ms_firstFiles.swap(first);
}

#endif

// ======================================================================

void AsynchronousLoader::install(const char *fileName)
{
	DEBUG_FATAL(ms_installed, ("Already installed"));

	if (!ConfigSharedFile::getEnableAsynchronousLoader())
		return;

	Iff iff;
	if (!iff.open(fileName, true))
	{
		DEBUG_WARNING(true, ("Could not load asynchronous data file %s\n", fileName));
		ms_installed = false;
		return;
	}

	// add to exit chain
	ExitChain::add(&AsynchronousLoaderNamespace::remove, "AsynchronousLoader::remove");

	// load all the data
	iff.enterForm(TAG_ASYN);
		iff.enterForm(TAG_0001);

			// read all the names
			iff.enterChunk(TAG_NAME);
				ms_fileData = iff.read_char(iff.getChunkLengthTotal());
			iff.exitChunk(TAG_NAME);

			iff.enterChunk(TAG_EXTN);
				const int numberOfExtensions = iff.getChunkLengthTotal(sizeof(int32));
				ms_extensionFunctionsList.reserve(numberOfExtensions);
				ExtensionFunctions extensionFunctions;
				extensionFunctions.extension = NULL;
				extensionFunctions.fetchFunction = NULL;
				extensionFunctions.releaseFunction = NULL;
				for (int i = 0; i < numberOfExtensions; ++i)
				{
					extensionFunctions.extension = ms_fileData + iff.read_int32();

					// hack to deal with bad data where the extension pointed at the entire file name instead of just the exception
					char * const dot = strrchr(extensionFunctions.extension, '.');
					if (dot)
						extensionFunctions.extension = dot + 1;

					ms_extensionFunctionsList.push_back(extensionFunctions);
				}
			iff.exitChunk(TAG_EXTN);

			// read all the asynchronous loading records
			iff.enterChunk(TAG_LOAD);
				while (iff.getChunkLengthLeft())
				{
					const int32 count = iff.read_int32();
					FileRecordList *fileRecordList = new FileRecordList;
					fileRecordList->reserve(count);

					for (int i = 0; i < count; ++i)
						fileRecordList->push_back(reinterpret_cast<FileRecord *>(ms_fileData + iff.read_int32()));

					const bool result = ms_fileMap.insert(FileMap::value_type(fileRecordList->front()->fileName, fileRecordList)).second;
					UNREF(result);
					DEBUG_FATAL(!result, ("item was already present"));
				}
			iff.exitChunk(TAG_LOAD);

		iff.exitForm(TAG_0001);
	iff.exitForm(TAG_ASYN);

#ifdef __EMSCRIPTEN__
	// Both are off unless set. Off: load exactly the listed files and leave them packed, as the native client does
	ms_loadNamedFiles = ConfigFile::getKeyBool("SharedFile", "asynchronousLoaderNamedFiles", false);
	ms_unpackFiles = ConfigFile::getKeyBool("SharedFile", "asynchronousLoaderUnpack", false);
	ms_waitLimitMs = ConfigFile::getKeyInt("SharedFile", "asynchronousLoaderWaitLimitMs", 500);
#endif

	ms_requestMemoryBlockManager = new MemoryBlockManager("AsynchronousLoader::Request", true, sizeof(Request), 0, 0, 0);

	ms_threadHandle = runNamedThread("AsynchronousLoader", threadRoutine);
	switch (ConfigSharedFile::getAsynchronousLoaderPriority())
	{
		case -2: ms_threadHandle->setPriority(Thread::kIdle);     break;
		case -1: ms_threadHandle->setPriority(Thread::kLow);      break;
		case  0: ms_threadHandle->setPriority(Thread::kNormal);   break;
		case  1: ms_threadHandle->setPriority(Thread::kHigh);     break;
		case  2: ms_threadHandle->setPriority(Thread::kCritical); break;
		default: ms_threadHandle->setPriority(Thread::kNormal);   break;
	};

#ifdef _DEBUG
	DebugFlags::registerFlag(ms_debugDisable,     "SharedFile", "runtimeDisableAsynchronousLoader");
	DebugFlags::registerFlag(ms_debugReport,      "SharedFile", "reportAsynchronousLoader", &debugReport);
	DebugFlags::registerFlag(ms_suspendCallbacks, "SharedFile", "suspendAsynchronousLoaderCallbacks");
	DebugFlags::registerFlag(ms_suspendThread,    "SharedFile", "suspendAsynchronousLoaderThread");
#endif

	ms_installed = true;
	ms_enabled = 0;
}

// ----------------------------------------------------------------------

void AsynchronousLoaderNamespace::remove()
{
	DEBUG_FATAL(!ms_installed, ("not installed"));
#ifdef __EMSCRIPTEN__
	ms_removing = true;
#endif
	Request *request = reinterpret_cast<Request*>(ms_requestMemoryBlockManager->allocate());
	request->fileRecordList = NULL;
	request->callback = NULL;
	request->data = NULL;
	request->cachedFiles = NULL;

	submitRequest(request);

	// wait for all the requests to be serviced
	bool empty = false;
	while (!empty)
	{
		Os::sleep(250);
		AsynchronousLoader::processCallbacks();

		ms_mutex.enter();
			empty = ms_pendingRequests.empty() && ms_completedRequests.empty();
		ms_mutex.leave();
	}

	// make sure the thread is dead
	ms_threadHandle->wait();

#ifdef __EMSCRIPTEN__
	ms_namedRecords.clear();
	for (size_t i = 0; i < ms_addedRecords.size(); ++i)
		delete [] ms_addedRecords[i];
	ms_addedRecords.clear();
#endif

	delete [] ms_fileData;

	const FileMap::iterator iEnd = ms_fileMap.end();
	for (FileMap::iterator i = ms_fileMap.begin(); i != iEnd; ++i)
		delete i->second;
	ms_fileMap.clear();

	const CachedFilesPool::iterator jEnd = ms_cachedFilesPool.end();
	for (CachedFilesPool::iterator j = ms_cachedFilesPool.begin(); j != jEnd; ++j)
		delete *j;
	ms_cachedFilesPool.clear();

	delete ms_requestMemoryBlockManager;
	ms_requestMemoryBlockManager = NULL;
}

// ----------------------------------------------------------------------

bool AsynchronousLoader::isInstalled()
{
	return ms_installed;
}

// ----------------------------------------------------------------------

bool AsynchronousLoader::isEnabled()
{
#ifdef _DEBUG
	if (ms_debugDisable)
		return false;
#endif

	return ms_installed && ms_enabled == 0;
}

// ----------------------------------------------------------------------

bool AsynchronousLoader::isIdle()
{
	ms_mutex.enter();
		bool const idle = ms_pendingRequests.empty() && ms_completedRequests.empty();
	ms_mutex.leave();

	return idle;
}

// ----------------------------------------------------------------------

void AsynchronousLoader::disable()
{
	--ms_enabled;
}

// ----------------------------------------------------------------------

void AsynchronousLoader::enable()
{
	++ms_enabled;
	DEBUG_FATAL(ms_enabled > 0, ("AsynchronousLoader::enable enabled too many times"));
}

// ----------------------------------------------------------------------

#ifdef _DEBUG

void AsynchronousLoaderNamespace::debugReport()
{
	DEBUG_REPORT_LOG_PRINT(true, ("%5.2f=fps %3d=sub %3d=pend %3d=comp %3d=ret %3d=pst %5d=kb\n", Clock::framesPerSecond(), ms_numberOfSubmittedRequests, ms_numberOfPendingRequests, ms_numberOfCompletedRequests, ms_numberOfRetiredRequests, ms_numberOfPostponedRequests, ms_numberOfCachedBytes / 1024));
	ms_numberOfSubmittedRequests = 0;
	ms_numberOfRetiredRequests = 0;
	ms_numberOfFetchedResources = 0;
}

#endif

// ----------------------------------------------------------------------

void AsynchronousLoader::bindFetchReleaseFunctions(const char *extension, FetchFunction fetchFunction, ReleaseFunction releaseFunction)
{
	DEBUG_FATAL((fetchFunction != 0) ^ (releaseFunction != 0), ("Must supply both a fetch & release function, or neither"));

	ExtensionFunctionsList::iterator iEnd = ms_extensionFunctionsList.end();
	for (ExtensionFunctionsList::iterator i = ms_extensionFunctionsList.begin(); i != iEnd; ++i)
	{
		ExtensionFunctions &extensionFunctions = *i;

		if (strcmp(extensionFunctions.extension, extension) == 0)
		{
			extensionFunctions.fetchFunction = fetchFunction;
			extensionFunctions.releaseFunction = releaseFunction;
			return;
		}
	}
}

// ----------------------------------------------------------------------

void AsynchronousLoader::add(const char *fileName, Callback callback, void *data)
{
	DEBUG_FATAL(!isEnabled(), ("AsynchronousLoader not enabled"));
	NOT_NULL(callback);

	char buffer[Os::MAX_PATH_LENGTH];
	TreeFile::fixUpFileName(fileName, buffer);

	const FileMap::const_iterator i = ms_fileMap.find(buffer);
	if (i != ms_fileMap.end())
	{
		Request *request = reinterpret_cast<Request*>(ms_requestMemoryBlockManager->allocate());
		request->fileRecordList = i->second;
		request->callback = callback;
		request->data = data;
		request->cachedFiles = NULL;
#ifdef __EMSCRIPTEN__
		request->urgency = -1.0f;
		request->reach = -1.0f;
#endif
		submitRequest(request);
	}
	else
	{
		// couldn't find the file, can't asynchronously load it.
		(*callback)(data);
	}
}

// ----------------------------------------------------------------------

void AsynchronousLoader::remove(Callback callback, void *data)
{
	ms_mutex.enter();

		{
			Requests::iterator iEnd = ms_pendingRequests.end();
			for (Requests::iterator i = ms_pendingRequests.begin(); i != iEnd; ++i)
				if ((*i)->callback == callback && (*i)->data == data)
				{
					(*i)->callback = NULL;
					(*i)->data = NULL;
				}
		}

		{
			Requests::iterator iEnd = ms_completedRequests.end();
			for (Requests::iterator i = ms_completedRequests.begin(); i != iEnd; ++i)
				if ((*i)->callback == callback && (*i)->data == data)
				{
					(*i)->callback = NULL;
					(*i)->data = NULL;
				}
		}

	ms_mutex.leave();
}

// ----------------------------------------------------------------------

void AsynchronousLoaderNamespace::submitRequest(Request *request)
{
	ms_mutex.enter();
		ms_pendingRequests.push_back(request);
#ifdef _DEBUG
		++ms_numberOfRequests;
		++ms_numberOfPendingRequests;
		++ms_numberOfSubmittedRequests;
#endif
	ms_mutex.leave();

	ms_eventsPending.signal();
}

// ----------------------------------------------------------------------

void AsynchronousLoaderNamespace::threadRoutine()
{
#ifdef __EMSCRIPTEN__
	if (ms_loadNamedFiles)
		indexRecords();
#endif

	// loop until a quit request is processed
	for (;;)
	{
		// wait until there is a request to processs
		ms_eventsPending.wait();

		bool postpone = false;

		// get the request to service
		ms_mutex.enter();

			Request *request = ms_pendingRequests.front();
			const FileRecordList *fileRecordList = request->fileRecordList;

#ifdef __EMSCRIPTEN__
			// Stops starting new reads at 128 MB, with a frame budget at 256 MB (finished loads may wait then; see readerIsBlocked()).
			// Not a ceiling: the mesh being read is still finished with all its files, so more than this can be held.
			if (fileRecordList && ms_numberOfCachedBytes > (FrameBudget::isOn() ? 2 : 1) * cms_postponeThreshold)
#else
			if (fileRecordList && ms_numberOfCachedBytes > cms_postponeThreshold)
#endif
			{
				postpone = true;
				ms_numberOfPostponedRequests += 1;
			}
#ifdef __EMSCRIPTEN__
			ms_reading = !postpone;
#endif

		ms_mutex.leave();

		if (postpone)
			continue;

		int bytes = 0;

		// make sure the request is still pending
		if (fileRecordList && request->callback)
		{
			// load all the resource
#ifdef __EMSCRIPTEN__
			std::vector<FileRecord *> records(fileRecordList->begin(), fileRecordList->end());
			AheadList ahead;
			for (size_t j = 0; j < records.size(); ++j)
			{
				FileRecord *fileRecord = records[j];
				if (TreeFile::isPrefetching())
					prefetchNextFiles(records, j, ahead);
#else
			const FileRecordList::const_iterator jEnd = fileRecordList->end();
			for (FileRecordList::const_iterator j = fileRecordList->begin(); j != jEnd; ++j)
			{
				FileRecord *fileRecord = *j;
#endif

				CachedFile cachedFile;
				cachedFile.fileRecord = fileRecord;
				cachedFile.file = NULL;
				cachedFile.resource = NULL;
#ifdef __EMSCRIPTEN__
				if (j < ahead.size())
					cachedFile.resource = ahead[j].resource;
#endif

				// check if the resource is already loaded
				if (cachedFile.resource || !fileRecord->alreadyCached)
				{
					// try to increase the reference count on the resource
					const ExtensionFunctions &extensionFunctions = ms_extensionFunctionsList[fileRecord->extensionFunctionsIndex];
					if (!cachedFile.resource && extensionFunctions.fetchFunction)
					{
						cachedFile.resource = extensionFunctions.fetchFunction(fileRecord->fileName);
#ifdef _DEBUG
						++ms_numberOfFetchedResources;
#endif
					}

					// othersize, try to open the file
					if (!cachedFile.resource)
					{
						AbstractFile *file = TreeFile::open(fileRecord->fileName, AbstractFile::PriorityLow, true);
						if (file)
						{
#ifdef __EMSCRIPTEN__
							char const * const extension = extensionFunctions.extension;
							bool const namesFiles = ms_loadNamedFiles && (strcmp(extension, "msh") == 0 || strcmp(extension, "mgn") == 0 || strcmp(extension, "sht") == 0);
							if (namesFiles || ms_unpackFiles)
							{
								int const length = file->length();
								byte * const data = file->readEntireFileAndClose();
								delete file;
								if (request->reach < 0.0f && strcmp(extension, "msh") == 0)
									request->reach = reachOfMesh(data, length);
								if (namesFiles)
									addNamedFiles(data, length, records);
								bytes += length;
								cachedFile.file = new MemoryFile(data, length);
							}
							else
#endif
							if (file->isZlibCompressed())
							{
								bytes += file->getZlibCompressedLength();
								cachedFile.file = file;
							}
							else
							{
								bytes += file->length();
								MemoryFile *memoryFile = new MemoryFile(file);
								cachedFile.file = memoryFile;
								delete file;
							}

							// mark the file as already loaded
							if (extensionFunctions.fetchFunction)
							{
								ms_mutex.enter();
									fileRecord->alreadyCached = true;
								ms_mutex.leave();
							}
						}
					}

					// add the file to the loaded list
					if (cachedFile.file || cachedFile.resource)
					{
						if (!request->cachedFiles)
						{
							// first try to get one from the pool
							ms_mutex.enter();

								if (!ms_cachedFilesPool.empty())
								{
									request->cachedFiles = ms_cachedFilesPool.back();
									ms_cachedFilesPool.pop_back();
								}

							ms_mutex.leave();
						}

						if (!request->cachedFiles)
						{
							// if that didn't work, we have to allocate a new one
							request->cachedFiles = new CachedFiles;
						}

						request->cachedFiles->push_back(cachedFile);
					}
				}
#ifdef _DEBUG
				else
					++ms_numberOfAlreadyCachedFiles;
#endif
			}

			// DEBUG_REPORT_LOG_PRINT(true, ("Async loading done %s (%d)\n", request->fileName, request->cachedFiles.size()));
		}

		// move the request to the completed queue
		ms_mutex.enter();

			ms_pendingRequests.pop_front();
#ifdef __EMSCRIPTEN__
			ms_reading = false;
			request->completedAt = FrameBudget::clock();
			request->urgency = -1.0f;
#endif
			ms_completedRequests.push_back(request);

#ifdef _DEBUG
			--ms_numberOfPendingRequests;
			++ms_numberOfCompletedRequests;
#endif
			ms_numberOfCachedBytes += bytes;

		ms_mutex.leave();

		// a request of no files signals thread termination
		if (!fileRecordList)
 			break;
	}
}

// ----------------------------------------------------------------------

#ifdef __EMSCRIPTEN__
void AsynchronousLoader::setDistanceFunction(Callback const callback, DistanceFunction const function)
{
	ms_distanceCallback = callback;
	ms_distanceFunction = function;
}

// ----------------------------------------------------------------------

#endif
void AsynchronousLoader::processCallbacks()
{
#if defined(_DEBUG) && defined(_WIN32)
	if (ms_suspendThread != ms_threadIsSuspended)
	{
		if (ms_suspendThread)
			ms_threadHandle->suspend();
		else
			ms_threadHandle->resume();

		ms_threadIsSuspended = ms_suspendThread;
	}
#endif

#ifdef _DEBUG
	if (!ms_suspendCallbacks)
#endif
	{
		int callbacksAllowed = ConfigSharedFile::getAsynchronousLoaderCallbacksPerFrame();

#ifdef __EMSCRIPTEN__
		// the player and the objects have moved since the last frame
		if (FrameBudget::isOn())
		{
			ms_mutex.enter();
				for (Requests::iterator i = ms_completedRequests.begin(); i != ms_completedRequests.end(); ++i)
					(*i)->urgency = distanceOf(*i, true);
				sortPending();
			ms_mutex.leave();
		}
#endif

		// look for completed requests to service
		for (;;)
		{
			ms_mutex.enter();

				if (ms_completedRequests.empty())
				{
					ms_mutex.leave();
					break;
				}

#ifdef __EMSCRIPTEN__
				Request *request = takeCompletedRequest();
				if (!request)
				{
					ms_mutex.leave();
					break;
				}
#else
				Request *request = ms_completedRequests.front();
				ms_completedRequests.pop_front();
#endif

			ms_mutex.leave();

			int bytes = 0;
#ifdef __EMSCRIPTEN__
			bool const timed = FrameBudget::isOn() && request->callback;
			double const start = timed ? FrameBudget::now() : 0.0;
			double const waited = timed ? FrameBudget::clock() - request->completedAt : 0.0;
#endif

			if (request->callback)
			{
				// add all the preloaded files into the TreeFile cache
				if (request->cachedFiles)
				{
					const CachedFiles::iterator iEnd = request->cachedFiles->end();
					for (CachedFiles::iterator i = request->cachedFiles->begin(); i != iEnd; ++i)
					{
						CachedFile &cachedFile = *i;
						if (cachedFile.file)
						{
							if (cachedFile.file->isZlibCompressed())
								bytes += cachedFile.file->getZlibCompressedLength();
							else
								bytes += cachedFile.file->length();
							TreeFile::addCachedFile(cachedFile.fileRecord->fileName, cachedFile.file);
							cachedFile.file = NULL;
						}
					}
				}

				// allow the object to load
				(*request->callback)(request->data);

				// pitch the loaded files
				TreeFile::clearCachedFiles();
			}
#ifdef __EMSCRIPTEN__
			FileStreamer::serviceWait(); // the whole queue may take minutes in this one frame
#endif

			// free any resources that this asynchronous load still owns
			if (request->cachedFiles)
			{
				const CachedFiles::iterator iEnd = request->cachedFiles->end();
				for (CachedFiles::iterator i = request->cachedFiles->begin(); i != iEnd; ++i)
				{
					CachedFile &cachedFile = *i;

					ms_mutex.enter();
						cachedFile.fileRecord->alreadyCached = false;
					ms_mutex.leave();

					if (cachedFile.file)
					{
						if (cachedFile.file->isZlibCompressed())
							bytes += cachedFile.file->getZlibCompressedLength();
						else
							bytes += cachedFile.file->length();
						delete cachedFile.file;
						cachedFile.file = NULL;
					}

					if (cachedFile.resource)
					{
						ms_extensionFunctionsList[cachedFile.fileRecord->extensionFunctionsIndex].releaseFunction(cachedFile.resource);
						cachedFile.resource = NULL;
					}
				}
				request->cachedFiles->clear();

				ms_mutex.enter();

					ms_cachedFilesPool.push_back(request->cachedFiles);
					request->cachedFiles = NULL;

				ms_mutex.leave();
			}

			ms_mutex.enter();
	#ifdef _DEBUG
				--ms_numberOfCompletedRequests;
				++ms_numberOfRetiredRequests;
	#endif
				ms_numberOfCachedBytes -= bytes;
			ms_mutex.leave();

#ifdef __EMSCRIPTEN__
			if (timed)
				FrameBudget::done(FrameBudget::K_finishedLoad, FrameBudget::now() - start, waited, ms_waitLimitMs);
#endif

			// free the request
			ms_requestMemoryBlockManager->free(request);

			if (callbacksAllowed && --callbacksAllowed == 0)
				break;
		}
	}

	{
		ms_mutex.enter();
			int postponed = ms_numberOfPostponedRequests;
			ms_numberOfPostponedRequests = 0;
		ms_mutex.leave();

		while (postponed)
		{
			ms_eventsPending.signal();
			postponed--;
		}
	}
}

// ======================================================================

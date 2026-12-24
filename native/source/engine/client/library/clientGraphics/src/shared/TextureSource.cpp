// ======================================================================
//
// TextureSource.cpp  (browser client)
//
// Where the bytes of a picture come from whose large levels aren't on the card (the renderer's Demand.inc, [ClientGraphics]
// demandDds). They were read and unpacked once already when the texture was loaded. That memory is kept: most pictures that are
// drawn at all are drawn right away. What nobody asked for moves, a little per frame, into ArrayBuffers outside the heap: the
// heap can't shrink, an ArrayBuffer goes back to the computer. When these are too many, the ones that have waited longest go;
// they are read again by the AsynchronousLoader, with the reader and the unpacking threads all loads use.
// Game thread only.
//
// ======================================================================

#include "clientGraphics/FirstClientGraphics.h"

#ifdef __EMSCRIPTEN__

#include "sharedFile/AsynchronousLoader.h"
#include "sharedFile/FileEdition.h"
#include "sharedFile/TreeFile.h"
#include "sharedFoundation/ConfigFile.h"
#include "sharedFoundation/FrameBudget.h"

#include <emscripten.h>
#include <list>
#include <string>

// ======================================================================

// A Map keeps the order in which its entries were put in: the first one has waited longest.
// It counts as there once its last byte is.
EM_JS(int, swg_parked_put, (double id, void const *from, double at, double bytes, double all, double most), {
	var s = globalThis.swgParked || (globalThis.swgParked = { map: new Map(), bytes: 0, next: null });
	if (!at) {
		if (all > most) return 0;
		for (var e of s.map) { if (s.bytes + all <= most) break; s.bytes -= e[1].length; s.map.delete(e[0]); }
		try { s.next = new Uint8Array(all); } catch (e) { s.next = null; }
	}
	if (!s.next) return 0;
	s.next.set(HEAPU8.subarray(Number(from), Number(from) + bytes), at);
	if (at + bytes === all) { s.map.set(id, s.next); s.bytes += all; s.next = null; }
	return 1;
});
EM_JS(int, swg_parked_has, (double id), { var s = globalThis.swgParked; return s && s.map.has(id) ? 1 : 0; });
EM_JS(void, swg_parked_get, (double id, double at, int bytes, void *to), {
	HEAPU8.set(globalThis.swgParked.map.get(id).subarray(at, at + bytes), Number(to));
});
EM_JS(void, swg_parked_drop, (double id), {
	var s = globalThis.swgParked, old = s && s.map.get(id);
	if (old) { s.bytes -= old.length; s.map.delete(id); }
});
EM_JS(void, swg_parked_limit, (double most), {
	var s = globalThis.swgParked;
	if (s) for (var e of s.map) { if (s.bytes <= most) break; s.bytes -= e[1].length; s.map.delete(e[0]); }
});
EM_JS(double, swg_parked_bytes, (), { return globalThis.swgParked ? globalThis.swgParked.bytes : 0; });
EM_JS(double, swg_parked_computer_gib, (), {
	var n = typeof navigator !== 'undefined' ? navigator.deviceMemory : 0;
	return n > 0 ? n : 8;
});

// ======================================================================

namespace TextureSourceNamespace
{
	struct Source
	{
		std::string       name;
		int               start;
		int               length;
		FileEdition::Type edition;
		double            id;
		byte             *file;  // the whole file while it is in the heap; its bytes begin at start
		unsigned          since; // the frame it came
		double            moved; // so much of it is outside already
		bool              asked;
		bool              failed;
	};

	std::list<Source *> ms_inHeap; // oldest first
	double   ms_heapBytes;
	unsigned ms_frame;
	double ms_lastId;
	double ms_most;      // bytes that may wait now
	int    ms_readAgain; // for measuring

	double most(bool const entering)
	{
		static double const play = ConfigFile::getKeyInt("ClientGraphics", "demandKeepMb", 256) * 1048576.0;
		static double const enter = ConfigFile::getKeyInt("ClientGraphics", "demandKeepEnteringMb", 0) * 1048576.0;
		if (!entering)
			return play;
		if (enter > 0.0)
			return enter;
		double const gib = swg_parked_computer_gib();
		return (gib >= 16.0 ? 3072.0 : gib >= 8.0 ? 1536.0 : 512.0) * 1048576.0;
	}

	void take(Source &source, byte * const file)
	{
		source.file = file;
		source.since = ms_frame;
		source.moved = 0.0;
		ms_heapBytes += source.length;
		ms_inHeap.push_back(&source);
	}

	void freeFile(Source &source)
	{
		delete [] source.file;
		source.file = NULL;
		ms_heapBytes -= source.length;
		ms_inHeap.remove(&source);
	}

	void drop(Source &source)
	{
		if (source.file)
			freeFile(source);
		swg_parked_drop(source.id);
	}

	bool isThere(Source const &source)
	{
		return source.file || swg_parked_has(source.id);
	}

	bool read(Source &source)
	{
		FileEdition::Scope const edition(source.edition);
		AbstractFile * const file = TreeFile::open(source.name.c_str(), AbstractFile::PriorityData, true);
		if (!file)
			return false;
		bool good = file->length() == source.start + source.length;
		if (good)
		{
			byte * const bytes = file->readEntireFileAndClose();
			good = bytes != NULL;
			if (good)
				take(source, bytes);
		}
		delete file;
		++ms_readAgain;
		return good;
	}

	void loaded(void * const data)
	{
		Source &source = *static_cast<Source *>(data);
		source.asked = false;
		source.failed = !isThere(source) && !read(source);
	}
}
using namespace TextureSourceNamespace;

// ======================================================================

// file: new [], belongs to the source from now on
extern "C" void *swg_texture_source_new(char const * const name, int const start, int const length, byte * const file)
{
	Source * const source = new Source;
	source->name = name;
	source->start = start;
	source->length = length;
	source->edition = FileEdition::getCurrent();
	source->id = ++ms_lastId;
	source->asked = false;
	source->failed = false;
	if (ms_most <= 0.0)
		ms_most = most(true);
	take(*source, file);
	return source;
}

// how: 0 only look, 1 have it read, 2 read it now. 1: there, 0: not yet, -1: the last attempt failed.
extern "C" int swg_texture_source_ask(void * const data, int const how)
{
	Source &source = *static_cast<Source *>(data);
	if (isThere(source))
		return 1;
	if (how == 2)
		return read(source) ? 1 : -1;
	if (source.asked || !how)
		return 0;
	if (source.failed)
	{
		source.failed = false;
		return -1;
	}
	if (!AsynchronousLoader::isEnabled())
		return read(source) ? 1 : -1;
	source.asked = true;
	FileEdition::Scope const edition(source.edition);
	AsynchronousLoader::addFile(source.name.c_str(), loaded, &source);
	return isThere(source) ? 1 : 0;
}

extern "C" void swg_texture_source_copy(void * const data, double const at, int const bytes, void * const to)
{
	Source const &source = *static_cast<Source const *>(data);
	if (source.file)
		memcpy(to, source.file + source.start + static_cast<size_t>(at), bytes);
	else
		swg_parked_get(source.id, at, bytes, to);
}

extern "C" void swg_texture_source_used(void * const data)
{
	drop(*static_cast<Source *>(data));
}

extern "C" void swg_texture_source_delete(void * const data)
{
	Source * const source = static_cast<Source *>(data);
	if (source->asked)
		AsynchronousLoader::remove(loaded, source);
	drop(*source);
	delete source;
}

// Once a frame: moves what has waited out of the heap.
extern "C" void swg_texture_source_frame(int const entering, int const busy)
{
	++ms_frame;
	double const now = most(entering != 0);
	if (now < ms_most)
		swg_parked_limit(now);
	ms_most = now;

	// Behind the loading picture up to 64 MB wait in the heap, and what is more moves at once. In the game a picture moves that
	// wasn't drawn for ten frames, 1 MB per frame, and none while pictures go to the card, unless too many wait.
	double left = entering ? 1.0e15 : busy && ms_heapBytes < 128.0 * 1048576.0 ? 0.0 : 1048576.0;
	while (left > 0.0 && !ms_inHeap.empty() && (entering ? ms_heapBytes > 64.0 * 1048576.0 : ms_frame - ms_inHeap.front()->since > 10))
	{
		Source &source = *ms_inHeap.front();
		double const rest = source.length - source.moved;
		double const bytes = rest < left ? rest : left;
		bool const kept = swg_parked_put(source.id, source.file + source.start + static_cast<size_t>(source.moved), source.moved, bytes, source.length, ms_most) != 0;
		source.moved += bytes;
		left -= bytes;
		if (kept && source.moved < source.length)
			break;
		freeFile(source);
	}
}

// What this frame has left for work that may wait, after what the loader and the exchange took of it.
extern "C" double swg_texture_source_time(double const spentMs)
{
	if (spentMs > 0.0)
		FrameBudget::done(FrameBudget::K_exchange, spentMs, 0.0, 1.0);
	return FrameBudget::getLeft();
}

// For measuring. 0: bytes that wait, in and outside the heap, 1: files read a second time
extern "C" char const *swg_texture_source_name(void * const data)
{
	return static_cast<Source const *>(data)->name.c_str();
}

extern "C" EMSCRIPTEN_KEEPALIVE double swg_texture_source_count(int const what)
{
	return what ? ms_readAgain : swg_parked_bytes() + ms_heapBytes;
}

#endif

// ======================================================================

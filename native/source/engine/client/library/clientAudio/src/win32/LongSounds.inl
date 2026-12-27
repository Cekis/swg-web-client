// ============================================================================
//
// LongSounds.inl: included by Audio.cpp
//
// ============================================================================

#include "LongSounds.h"

#ifdef SWG_MINIAUDIO

#include "sharedFile/TreeFile.h"
#include "sharedSynchronization/Mutex.h"
#include "sharedSynchronization/Semaphore.h"
#include "sharedThread/RunThread.h"
#include "sharedThread/ThreadHandle.h"

#include <list>
#include <string>

// ============================================================================

namespace LongSoundsNamespace
{
	enum State
	{
		S_queued,
		S_reading,
		S_ready
	};

	struct Entry
	{
		std::string path;
		int         bytes;
		State       state;
		bool        dropped;   // nobody wants it any more; the thread deletes it
		HSTREAM     stream;
		float       age;
	};

	typedef std::list<Entry *> EntryList;

	int const   s_maxEntries = 8;
	int const   s_maxBytes = 32 * 1024 * 1024;
	float const s_maxAge = 120.0f;

	bool                       s_enabled = false;
	bool                       s_stop = false;
	int                        s_bytes = 0;      // of the entries in s_entries
	EntryList                  s_entries;        // oldest first
	EntryList                  s_queue;          // for the thread
	Mutex *                    s_mutex = NULL;
	Semaphore *                s_work = NULL;
	FuncPtrThreadZero::Handle *s_thread = NULL;

	void                threadRoutine();
	EntryList::iterator find(char const *path);
	void                drop(EntryList::iterator it);
}

using namespace LongSoundsNamespace;

// ----------------------------------------------------------------------------

void LongSoundsNamespace::threadRoutine()
{
	for (;;)
	{
		s_work->wait();

		Entry *entry = NULL;
		{
			s_mutex->enter();
			if (s_stop)
			{
				s_mutex->leave();
				return;
			}
			if (!s_queue.empty())
			{
				entry = s_queue.front();
				s_queue.pop_front();
				entry->state = S_reading;
			}
			s_mutex->leave();
		}

		if (entry == NULL)
			continue;

		HSTREAM stream = NULL;
		AbstractFile *file = TreeFile::open(entry->path.c_str(), AbstractFile::PriorityLow, true);

		if (file != NULL)
		{
			int const bytes = file->length();
			byte *data = file->readEntireFileAndClose();
			delete file;
			stream = GameAudio::prepareStream(data, static_cast<unsigned int>(bytes));
		}

		s_mutex->enter();
		entry->stream = stream;
		entry->state = S_ready;
		bool const dropped = entry->dropped;
		s_mutex->leave();

		if (dropped)
		{
			GameAudio::discardStream(stream);
			delete entry;
		}
	}
}

// ----------------------------------------------------------------------------

EntryList::iterator LongSoundsNamespace::find(char const *path)
{
	EntryList::iterator it = s_entries.begin();
	while (it != s_entries.end() && (*it)->path != path)
		++it;
	return it;
}

// ----------------------------------------------------------------------------
// The mutex is held.

void LongSoundsNamespace::drop(EntryList::iterator it)
{
	Entry * const entry = *it;
	s_entries.erase(it);
	s_bytes -= entry->bytes;

	if (entry->state == S_reading)
	{
		entry->dropped = true;
		return;
	}

	if (entry->state == S_queued)
		s_queue.remove(entry);

	GameAudio::discardStream(entry->stream);
	delete entry;
}

// ============================================================================

void LongSounds::install(bool const enabled)
{
	s_enabled = enabled;
}

// ----------------------------------------------------------------------------

void LongSounds::remove()
{
	s_enabled = false;

	if (s_mutex == NULL)
		return;

	s_mutex->enter();
	s_stop = true;
	s_mutex->leave();
	s_work->signal();
	(*s_thread)->wait();
	delete s_thread;
	s_thread = NULL;

	// The thread has ended: nothing is being read any more

	while (!s_entries.empty())
		drop(s_entries.begin());

	delete s_work;
	s_work = NULL;
	delete s_mutex;
	s_mutex = NULL;
	s_stop = false;
}

// ----------------------------------------------------------------------------

void LongSounds::request(char const * const path, int const bytes)
{
	if (!s_enabled || bytes > s_maxBytes)
		return;

	if (s_mutex == NULL)
	{
		// The thread starts with the first long sound that can be asked for early

		s_mutex = new Mutex;
		s_work = new Semaphore;
		s_thread = new FuncPtrThreadZero::Handle(runNamedThread("LongSounds", threadRoutine));
	}

	s_mutex->enter();

	bool wanted = (find(path) == s_entries.end());

	if (wanted)
	{
		while (!s_entries.empty() && (static_cast<int>(s_entries.size()) >= s_maxEntries || s_bytes + bytes > s_maxBytes))
			drop(s_entries.begin());

		Entry * const entry = new Entry;
		entry->path = path;
		entry->bytes = bytes;
		entry->state = S_queued;
		entry->dropped = false;
		entry->stream = NULL;
		entry->age = 0.0f;
		s_entries.push_back(entry);
		s_queue.push_back(entry);
		s_bytes += bytes;
	}

	s_mutex->leave();

	if (wanted)
		s_work->signal();
}

// ----------------------------------------------------------------------------

bool LongSounds::isPending(char const * const path)
{
	if (s_mutex == NULL)
		return false;

	s_mutex->enter();
	EntryList::iterator const it = find(path);
	bool const result = (it != s_entries.end()) && ((*it)->state != S_ready);
	s_mutex->leave();
	return result;
}

// ----------------------------------------------------------------------------

HSTREAM LongSounds::take(char const * const path)
{
	if (s_mutex == NULL)
		return NULL;

	HSTREAM result = NULL;

	s_mutex->enter();
	EntryList::iterator const it = find(path);

	if (it != s_entries.end())
	{
		if ((*it)->state == S_ready)
		{
			result = (*it)->stream;
			(*it)->stream = NULL;
		}

		drop(it);
	}

	s_mutex->leave();
	return result;
}

// ----------------------------------------------------------------------------

void LongSounds::alter(float const deltaTime)
{
	if (s_entries.empty())
		return;

	s_mutex->enter();

	for (EntryList::iterator it = s_entries.begin(); it != s_entries.end();)
	{
		EntryList::iterator const current = it++;
		(*current)->age += deltaTime;
		if ((*current)->age > s_maxAge)
			drop(current);
	}

	s_mutex->leave();
}

#endif
// ============================================================================

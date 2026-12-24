// ======================================================================
// EditionSwapQueue.h
//
// Changes objects from one edition (original or HD) to the other while the game runs.
//
// - Nearest first. The old version stays on screen until the new one is complete.
// - Each step has a time budget. No operation begins after it is used up.
// - Only a few new versions wait at a time, so memory for both editions is
//   needed only for those.
// - An object whose files are not there yet keeps its old version, for as
//   long as it takes, and does not hold up the others.
//
// World supplies the engine side:
//   typedef Item, Next (copyable; Next is a handle to a new version)
//   int    count ()                          objects to look through
//   bool   look (int, Item &, float &)       true: this one still has the wrong edition; its distance
//   void   startLooking ()                   a scan begins, or begins anew
//   void   looked ()                         every object has been looked at
//   bool   isValid (Item const &)            the same object is still there, unchanged
//   bool   hasFiles (Item const &)           all files of its new version are there
//   bool   make (Item const &, Next &)       begins the new version; false: this one cannot change
//   bool   isComplete (Item const &, Next &) the new version can be shown now, without a hole
//   void   show (Item const &, Next &)       replaces the old version
//   void   drop (Next &)                     throws a new version away
//   double now ()                            milliseconds
// ======================================================================

#ifndef INCLUDED_EditionSwapQueue_H
#define INCLUDED_EditionSwapQueue_H

#include <algorithm>
#include <vector>

template <class World>
class EditionSwapQueue
{
public:

	EditionSwapQueue (World & world, int maximumWaiting, double rescanTime) :
		m_world (world), m_maximumWaiting (maximumWaiting), m_rescanTime (rescanTime),
		m_scanning (false), m_settled (true), m_scanIndex (0), m_scanEnd (0.0), m_shown (0), m_left (0), m_longest (0.0)
	{
	}

	~EditionSwapQueue () { dropAll (); }

	// The wanted edition changed: whatever was begun for the previous one is thrown away.
	void restart ()
	{
		dropAll ();
		m_found.clear ();
		m_settled = false;
		beginScan ();
	}

	// Something may have changed since the last scan: settled only after a new whole one.
	void lookAgain ()
	{
		m_settled = false;
		beginScan ();
	}

	void drop ()
	{
		dropAll ();
		m_found.clear ();
		m_scanning = false;
		m_settled = true;
	}

	void step (double const budget)
	{
		double const begin = m_world.now ();
		double const end = begin + budget;

		// new versions that are ready come first: they free the memory of the old ones
		for (unsigned int i = 0; i < m_waiting.size (); )
		{
			Waiting & waiting = m_waiting [i];
			bool const valid = m_world.isValid (waiting.item);
			bool const late = m_world.now () - waiting.begin >= cs_giveUpTime * m_rescanTime;
			if (valid && (m_world.now () >= end || !m_world.isComplete (waiting.item, waiting.next)) && !late)
			{
				++i;
				continue;
			}
			if (valid && m_world.isComplete (waiting.item, waiting.next))
			{
				m_world.show (waiting.item, waiting.next);
				++m_shown;
			}
			else
			{
				if (valid)
					m_late.push_back (waiting.item); // its place is needed; it comes again after the others
				m_world.drop (waiting.next);
			}
			m_waiting.erase (m_waiting.begin () + i);
		}

		// Look again for objects that arrived or whose files were missing; sooner when nothing is
		// left to do, later while the order still holds, because the player has moved by then.
		if (!m_scanning && m_world.now () - m_scanEnd >= (m_order.empty () ? 1 : cs_orderTime) * m_rescanTime)
			beginScan ();

		while (m_scanning && m_world.now () < end)
			scanSome ();

		while (!m_order.empty () && static_cast<int> (m_waiting.size ()) < m_maximumWaiting && m_world.now () < end)
		{
			Waiting waiting;
			waiting.item = m_order.back ().item;
			m_order.pop_back ();
			if (!m_world.isValid (waiting.item) || isWaiting (waiting.item))
				continue;
			if (!m_world.hasFiles (waiting.item))
				continue; // the next scan finds it again
			waiting.begin = m_world.now ();
			if (m_world.make (waiting.item, waiting.next))
				m_waiting.push_back (waiting);
		}

		double const used = m_world.now () - begin;
		if (used > m_longest)
			m_longest = used;
	}

	// True once a whole scan found nothing left to change. getLeft: what the last whole scan found.
	bool   isSettled () const { return m_settled; }
	int    getWaiting () const { return static_cast<int> (m_waiting.size ()); }
	int    getShown () const { return m_shown; }
	bool   isAtRest () const { return !m_scanning && m_order.empty () && m_waiting.empty (); }
	void   setMaximumWaiting (int const maximumWaiting) { m_maximumWaiting = maximumWaiting; }
	int    getLeft () const { return m_left; }
	double getLongestStep () const { return m_longest; }
	void   clearNumbers () { m_shown = 0; m_longest = 0.0; }

private:

	struct Found
	{
		typename World::Item item;
		float distance;
		bool late;
		bool operator< (Found const & rhs) const // nearest at the end
		{
			return late != rhs.late ? late : distance > rhs.distance;
		}
	};

	struct Waiting
	{
		typename World::Item item;
		typename World::Next next;
		double begin;
	};

	enum { cs_scanSlice = 128, cs_orderTime = 3, cs_giveUpTime = 20 };

	EditionSwapQueue (EditionSwapQueue const &);
	EditionSwapQueue & operator= (EditionSwapQueue const &);

	void beginScan ()
	{
		m_scanning = true;
		m_scanIndex = 0;
		m_found.clear ();
		m_world.startLooking ();
	}

	void scanSome ()
	{
		int const count = m_world.count ();
		for (int i = 0; i < cs_scanSlice && m_scanIndex < count; ++i, ++m_scanIndex)
		{
			Found found;
			if (!m_world.look (m_scanIndex, found.item, found.distance))
				continue;
			found.late = contains (m_late, found.item);
			m_found.push_back (found);
		}
		if (m_scanIndex < count)
			return;

		m_world.looked ();
		std::sort (m_found.begin (), m_found.end ());
		m_order.swap (m_found);
		m_found.clear ();
		m_scanning = false;
		m_scanEnd = m_world.now ();
		m_settled = m_order.empty ();
		if (m_settled)
			m_late.clear ();
		m_left = static_cast<int> (m_order.size ());
	}

	static bool contains (std::vector<typename World::Item> const & items, typename World::Item const & item)
	{
		for (unsigned int i = 0; i < items.size (); ++i)
			if (items [i] == item)
				return true;
		return false;
	}

	bool isWaiting (typename World::Item const & item) const
	{
		for (unsigned int i = 0; i < m_waiting.size (); ++i)
			if (m_waiting [i].item == item)
				return true;
		return false;
	}

	void dropAll ()
	{
		for (unsigned int i = 0; i < m_waiting.size (); ++i)
			m_world.drop (m_waiting [i].next);
		m_waiting.clear ();
		m_order.clear ();
		m_late.clear ();
	}

private:

	World &              m_world;
	int                  m_maximumWaiting;
	double const         m_rescanTime;
	std::vector<Found>   m_found;   // of the scan that runs now
	std::vector<Found>   m_order;   // of the last whole scan
	std::vector<Waiting> m_waiting; // new versions that are not complete yet
	std::vector<typename World::Item> m_late; // did not become complete in time
	bool                 m_scanning;
	bool                 m_settled;
	int                  m_scanIndex;
	double               m_scanEnd;
	int                  m_shown;
	int                  m_left;
	double               m_longest;
};

#endif

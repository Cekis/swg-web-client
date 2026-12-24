// ======================================================================
//
// DetailWanted.h
//
// Detail levels that objects in view have asked for. Making one can read a file, so it is not done while drawing but
// before the next frame, nearest first. Kept apart from DetailAppearance so that it can be tested alone.
//
// ======================================================================

#ifndef INCLUDED_DetailWanted_H
#define INCLUDED_DetailWanted_H

#include <algorithm>
#include <vector>

template <class T>
class DetailWanted
{
public:

	struct Entry
	{
		T    *item;
		int   level;
		float distance;
		bool operator <(Entry const &rhs) const { return distance < rhs.distance; }
	};

	bool isEmpty() const { return m_entries.empty(); }

	void want(T *const item, int const level, float const distance)
	{
		for (size_t i = 0; i < m_entries.size(); ++i)
			if (m_entries[i].item == item && m_entries[i].level == level)
			{
				m_entries[i].distance = std::min(m_entries[i].distance, distance);
				return;
			}
		Entry entry;
		entry.item = item;
		entry.level = level;
		entry.distance = distance;
		m_entries.push_back(entry);
	}

	void forget(T const *const item)
	{
		size_t kept = 0;
		for (size_t i = 0; i < m_entries.size(); ++i)
			if (m_entries[i].item != item)
				m_entries[kept++] = m_entries[i];
		m_entries.erase(m_entries.begin() + kept, m_entries.end());
	}

	bool takeNearest(Entry &nearest)
	{
		if (m_entries.empty())
			return false;
		typename std::vector<Entry>::iterator const i = std::min_element(m_entries.begin(), m_entries.end());
		nearest = *i;
		m_entries.erase(i);
		return true;
	}

private:

	std::vector<Entry> m_entries;
};

#endif

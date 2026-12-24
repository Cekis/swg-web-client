//======================================================================
//
// CuiPictureSizes.h
//
// The original sizes of the interface pictures we ship larger. The interface files and the game cut, tile and place these
// pictures in original pixels, so a canvas keeps the original size and only the texture behind it is larger. The sizes come
// from ui/akhd_picture_sizes.txt in the same pack as the pictures, never from a guess. Needs no engine header.
//
// One picture per line: name, width and height, apart by tabs or blanks. Lines starting with # are notes.
//
//======================================================================

#ifndef INCLUDED_CuiPictureSizes_H
#define INCLUDED_CuiPictureSizes_H

#include <map>
#include <string>

//----------------------------------------------------------------------

class CuiPictureSizes
{
public:

	// Returns the number of pictures. A line that is not understood is left out.
	int read (char const * const text, int const length)
	{
		int at = 0;
		while (at < length)
		{
			int end = at;
			while (end < length && text [end] != '\n' && text [end] != '\r')
				++end;

			std::string const name = word (text, at, end);
			int const width  = number (word (text, at, end));
			int const height = number (word (text, at, end));
			if (!name.empty () && name [0] != '#' && width > 0 && height > 0 && word (text, at, end).empty ())
				m_sizes [name] = Size (width, height);

			at = end + 1;
		}
		return static_cast<int>(m_sizes.size ());
	}

	bool isEmpty () const { return m_sizes.empty (); }

	// Changes width and height from the size of the texture to the original size, only when the picture is listed and the
	// texture is the same whole number of times larger both ways. Returns that number, 0 when nothing was changed.
	int apply (char const * const name, long & width, long & height) const
	{
		if (!name || m_sizes.empty ())
			return 0;

		SizeMap::const_iterator const it = m_sizes.find (name);
		if (it == m_sizes.end ())
			return 0;

		long const factor = width / it->second.first;
		if (factor < 2 || width != it->second.first * factor || height != it->second.second * factor)
			return 0;

		width  = it->second.first;
		height = it->second.second;
		return static_cast<int>(factor);
	}

private:

	typedef std::pair<long, long>       Size;
	typedef std::map<std::string, Size> SizeMap;

	static std::string word (char const * const text, int & at, int const end)
	{
		while (at < end && (text [at] == ' ' || text [at] == '\t'))
			++at;
		int const start = at;
		while (at < end && text [at] != ' ' && text [at] != '\t')
			++at;
		return std::string (text + start, static_cast<size_t>(at - start));
	}

	static int number (std::string const & digits)
	{
		int value = 0;
		for (size_t i = 0; i < digits.size (); ++i)
		{
			if (digits [i] < '0' || digits [i] > '9' || value > 16384)
				return 0;
			value = value * 10 + (digits [i] - '0');
		}
		return value;
	}

	SizeMap m_sizes;
};

//======================================================================

#endif

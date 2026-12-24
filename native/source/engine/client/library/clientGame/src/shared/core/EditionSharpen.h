// ======================================================================
// EditionSharpen.h
//
// Enter a world with its original files, then exchange them for HD while the
// player is in it.
//
// Entering:   the load screen is up; what can be exchanged later loads its
//             original files. The ground gets its HD files already here: it is
//             everywhere on screen, and its exchange is long.
// Sharpening: the world is shown; EditionSwapQueue exchanges, nearest first.
//             New objects still start with the original files, so that they
//             do not wait for the ones that are being exchanged, until
//             everything has been exchanged once or the time is over. After
//             that new objects load HD at once.
// Idle:       nothing original is left, or there is no world.
//
// World supplies the engine side:
//   void   setOriginal (bool)   what new objects of the world load
//   bool   isShown ()           the load screen is gone
//   bool   changeGround ()      goes on with the ground's exchange; false: complete, or not possible now
//   void   begin ()             look for objects to exchange, from the start
//   void   lookAgain ()         a new whole search; isSettled () is false until it ends
//   bool   isSettled ()         a whole search found nothing to exchange
//   bool   changePreload ()     exchanges one file set held in memory; false: none is left
//   int    getLeft ()           how many are still original, whatever the reason
//   void   drop ()              throw begun versions away
//   double now ()               milliseconds
// ======================================================================

#ifndef INCLUDED_EditionSharpen_H
#define INCLUDED_EditionSharpen_H

template <class World>
class EditionSharpen
{
public:

	enum State { Idle, Entering, Sharpening };

	EditionSharpen (World & world, double timeForNewObjects) :
		m_world (world), m_timeForNewObjects (timeForNewObjects), m_state (Idle), m_newOriginal (false), m_groundRuns (false), m_begin (0.0), m_time (0.0)
	{
	}

	// before the first file of a world is read; also when another world is still there
	void enter ()
	{
		m_world.drop ();
		setOriginal (true);
		m_state = Entering;
		m_groundRuns = false;
		m_time = 0.0;
	}

	// before the objects of the world are deleted
	void leave ()
	{
		m_world.drop ();
		setOriginal (false);
		m_state = Idle;
	}

	// Once per frame. True: objects are to be exchanged in this frame.
	bool update ()
	{
		if (m_state == Entering)
		{
			if (!m_world.isShown ())
			{
				m_groundRuns = m_world.changeGround ();
				return false;
			}
			m_state = Sharpening;
			m_begin = m_world.now ();
			m_world.begin ();
		}

		if (m_state != Sharpening)
			return false;

		if (m_newOriginal)
		{
			if (!m_world.isSettled () && m_world.now () - m_begin < m_timeForNewObjects)
				return true;
			setOriginal (false);
			m_world.lookAgain (); // for those that were made since the last search
			return true;
		}

		if (!m_world.isSettled () || m_world.changePreload () || m_world.getLeft () > 0)
			return true;

		m_state = Idle;
		m_time = m_world.now () - m_begin;
		return false;
	}

	State  getState () const { return m_state; }
	bool   isReadyToShow () const { return m_state != Entering || !m_groundRuns; }
	double getBegin () const { return m_begin; }
	double getTime () const { return m_time; }   // of the whole exchange; 0 until it is complete

private:

	EditionSharpen (EditionSharpen const &);
	EditionSharpen & operator= (EditionSharpen const &);

	void setOriginal (bool const original)
	{
		m_newOriginal = original;
		m_world.setOriginal (original);
	}

private:

	World &      m_world;
	double const m_timeForNewObjects;
	State        m_state;
	bool         m_newOriginal;
	bool         m_groundRuns;
	double       m_begin;
	double       m_time;
};

#endif

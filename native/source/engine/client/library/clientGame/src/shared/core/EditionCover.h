// ======================================================================
// EditionCover.h
//
// The player switches between Classic and HD while standing in the world.
// The loading page covers the exchange, so that nobody sees half of it.
//
// Covering:  the page is up and nothing has changed yet; the player can still
//            go back. Lasts until older loads have ended.
// Loading:   settings and the names of all loaded files have changed in one
//            step; pictures and shader programs are loaded again. No way back.
// Changing:  ground, plants, buildings and props are exchanged.
// Looking:   the world is drawn once in all directions behind the page, so
//            that everything the player sees next is there.
//
// Never half and half: when older loads do not end, nothing is changed. When the
// exchange stands still or takes too long, everything goes back to the edition
// it came from, behind the same page. Only if that does not end either, the rest
// is exchanged in view.
//
// World supplies the engine side:
//   bool   mayChange ()         false: combat, a dialog ... began in the meantime
//   void   cover (bool)         shows or takes away the page
//   void   progress (int)       percent, for the page
//   bool   isQuiet ()           no load of the old edition runs any more
//   void   change ()            the one step
//   int    getToLoad ()         pictures and programs left
//   void   load (double)        goes on with them, about so many milliseconds
//   void   finishLoading ()     all of them now
//   void   loaded ()
//   bool   exchange (double)    goes on with the objects; false: all are exchanged
//   int    getExchanged ()      percent, a guess
//   int    getDone ()           grows with everything that is exchanged
//   void   refused ()           nothing was changed, older loads did not end
//   void   goesBack ()          the exchange did not end; ends what it began. change () follows, the other way
//   void   beginLooking ()
//   bool   isLooking ()
//   void   end (bool complete)
//   double now ()               milliseconds
// ======================================================================

#ifndef INCLUDED_EditionCover_H
#define INCLUDED_EditionCover_H

template <class World>
class EditionCover
{
public:

	enum State { Idle, Covering, Loading, Changing, Looking, Returning };

	explicit EditionCover (World & world) :
		m_world (world), m_state (Idle), m_begin (0.0), m_stateBegin (0.0), m_frames (0), m_toLoad (0), m_done (0), m_lastProgress (0.0), m_complete (true), m_goesBack (false)
	{
	}

	bool start ()
	{
		if (m_state != Idle || !m_world.mayChange ())
			return false;
		m_begin = m_world.now ();
		m_complete = true;
		m_goesBack = false;
		enter (Covering);
		m_world.cover (true);
		m_world.progress (0);
		return true;
	}

	// The player's "back" on the page. False: this page is not ours. Once the change has begun it is ours but does nothing.
	bool goBack ()
	{
		if (m_state == Idle)
			return false;
		if (m_state == Covering)
			stop ();
		return true;
	}

	// The world goes away. What has begun is brought to its end, so that no loaded file is left between the editions.
	void leave ()
	{
		if (m_state == Idle)
			return;
		if (m_state == Loading)
		{
			m_world.finishLoading ();
			m_world.loaded ();
		}
		bool const changed = m_state != Covering;
		stop ();
		if (changed)
			m_world.end (true); // no objects are left that could have the old files
	}

	// Once per frame.
	void update ()
	{
		++m_frames;
		switch (m_state)
		{
		case Idle:
			return;

		case Covering:
			if (!m_world.mayChange ())
			{
				stop ();
				return;
			}
			if (m_frames < cs_leastFrames || time () < cs_backTime)
				return;
			if (!m_world.isQuiet ())
			{
				if (time () < cs_quietTime)
					return;
				stop ();
				m_world.refused ();
				return;
			}
			change ();
			return;

		case Loading:
			if (m_world.getToLoad () > 0 && time () >= cs_loadTime)
				m_world.finishLoading ();
			if (m_world.getToLoad () > 0)
			{
				m_world.load (cs_budget);
				m_world.progress (cs_loadPercent * (m_toLoad - m_world.getToLoad ()) / (m_toLoad > 0 ? m_toLoad : 1));
				return;
			}
			m_world.loaded ();
			m_done = m_world.getDone ();
			m_lastProgress = m_world.now ();
			enter (Changing);
			return;

		case Changing:
			if (m_world.exchange (cs_budget))
			{
				m_world.progress (cs_loadPercent + (cs_changePercent - cs_loadPercent) * m_world.getExchanged () / 100);
				if (m_world.getDone () != m_done)
				{
					m_done = m_world.getDone ();
					m_lastProgress = m_world.now ();
				}
				if (time () < cs_changeTime && m_world.now () - m_lastProgress < cs_standTime)
					return;
				m_complete = false;
				if (!m_goesBack)
				{
					m_goesBack = true;
					m_complete = true;
					m_world.goesBack ();
					m_world.progress (0);
					enter (Returning);
					return;
				}
			}
			m_world.progress (cs_changePercent);
			m_world.beginLooking ();
			enter (Looking);
			return;

		case Returning:
			// loads that are still on their way belong to the edition that is left
			if (m_world.isQuiet () || time () >= cs_quietTime)
				change ();
			return;

		case Looking:
			if (m_world.isLooking () && time () < cs_lookTime)
				return;
			m_world.progress (100);
			stop ();
			m_world.end (m_complete);
			return;
		}
	}

	bool   isGoingBack () const { return m_goesBack; }
	State  getState () const { return m_state; }
	bool   isDrawingStopped () const { return m_state == Loading || m_state == Changing || m_state == Returning; }
	double getBegin () const { return m_begin; }

	enum
	{
		cs_leastFrames = 3,      // the page has been drawn
		cs_backTime = 1000,      // milliseconds; long enough to press "back"
		cs_quietTime = 20000,
		cs_loadTime = 60000,     // then all that is left at once
		cs_changeTime = 60000,
		cs_standTime = 15000,    // nothing was exchanged for so long
		cs_lookTime = 15000,
		cs_budget = 30,
		cs_loadPercent = 50,
		cs_changePercent = 90
	};

private:

	EditionCover (EditionCover const &);
	EditionCover & operator= (EditionCover const &);

	double time () { return m_world.now () - m_stateBegin; }

	void change ()
	{
		m_world.change ();
		m_toLoad = m_world.getToLoad ();
		enter (Loading);
	}

	void enter (State const state)
	{
		m_state = state;
		m_stateBegin = m_world.now ();
		m_frames = 0;
	}

	void stop ()
	{
		m_state = Idle;
		m_world.cover (false);
	}

private:

	World & m_world;
	State   m_state;
	double  m_begin;
	double  m_stateBegin;
	int     m_frames;
	int     m_toLoad;
	int     m_done;
	double  m_lastProgress;
	bool    m_complete;
	bool    m_goesBack;
};

#endif

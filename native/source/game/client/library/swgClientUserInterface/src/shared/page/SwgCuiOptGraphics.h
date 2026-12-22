//======================================================================
//
// SwgCuiOptGraphics.h
// copyright (c) 2003 Sony Online Entertainment
//
//======================================================================

#ifndef INCLUDED_SwgCuiOptGraphics_H
#define INCLUDED_SwgCuiOptGraphics_H

#include "swgClientUserInterface/SwgCuiOptBase.h"

class UICheckbox;
class UIComboBox;
class UISliderbar;

//======================================================================

class SwgCuiOptGraphics : 
public SwgCuiOptBase
{
public:
	explicit SwgCuiOptGraphics (UIPage & page);
	~SwgCuiOptGraphics () {}

	void                       performActivate ();
	void                       performDeactivate ();
	void                       update (float elapsed);
	void                       queryWidgetValues ();
	void                       resetDefaults (bool confirmed);
	bool                       isRefreshingNextGen () const { return m_refreshingNextGen; }

private:

	enum
	{
		NextGenCheckboxCount = 14
	};

	void                       OnGenericSelectionChanged (UIWidget * context);
	UIComboBox *               quickSelector ();
	void                       refreshQuickPreset ();
	void                       refreshNextGenWidgets ();
	void                       refreshRemasterReadouts ();
	void                       refreshHdFiles ();
	void                       hideWithoutEffect ();

	SwgCuiOptGraphics & operator=(const SwgCuiOptGraphics & rhs);
	SwgCuiOptGraphics            (const SwgCuiOptGraphics & rhs);

	UISliderbar * m_sliderBrightness;
	UISliderbar * m_sliderContrast;
	UISliderbar * m_sliderGamma;

	UIComboBox *  m_comboNextGenPreset;
	UICheckbox *  m_nextGenCheckboxes[NextGenCheckboxCount];
	UISliderbar * m_sliderNextGenUiScale;
	bool          m_refreshingNextGen;
};

//======================================================================

#endif

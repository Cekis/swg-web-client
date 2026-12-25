//======================================================================
//
// SwgCuiOptTerrain.cpp
// copyright (c) 2003 Sony Online Entertainment
//
//======================================================================

#include "swgClientUserInterface/FirstSwgClientUserInterface.h"
#include "swgClientUserInterface/SwgCuiOptTerrain.h"

#include "UICheckbox.h"
#include "UIData.h"
#include "UIPage.h"
#include "UISliderbar.h"
#include "UIText.h"
#include <cstdio>
#include "sharedFoundation/ConfigFile.h"
#include "clientObject/ShadowVolume.h"
#include "clientTerrain/ClientProceduralTerrainAppearance.h"
#include "clientTerrain/ConfigClientTerrain.h"
#include "sharedTerrain/TerrainObject.h"

//======================================================================

extern float akhdShippedOption(char const *section, char const *name, float original);

namespace
{
	bool rangeMenu()
	{
		return ConfigFile::getKeyBool("ClientGame", "remasterMenuFeedback",
			ConfigFile::getKeyBool("NextGen/PostProcessing", "sceneGrade", false));
	}

	float profileRadius(char const *key, float minimum, float fallback)
	{
		float const value = ConfigFile::getKeyFloat("ClientTerrain", key, fallback);
		return value >= minimum && value <= 640.f ? value : fallback;
	}

	float nearDefault()
	{
		return profileRadius("dynamicNearFloraDistance", 16.f, ConfigClientTerrain::getDynamicNearFloraDistanceDefault());
	}

	float brushDefault()
	{
		return profileRadius("staticNonCollidableFloraDistance", 32.f, ConfigClientTerrain::getStaticNonCollidableFloraDistanceDefault());
	}

	// No extra dependency on the remaster UI in a stock installation.
	UIText * findArea(UISliderbar const & slider)
	{
		UIBaseObject const * row = slider.GetParent();
		return row ? static_cast<UIText *>(row->GetObjectFromPath("area",TUIText)) : 0;
	}

	// The long range belongs to the remaster settings, not to the page art: the shipped page has no "area" text, and its
	// 64 m / 128 m ends kept a player who moved a slider from ever getting the configured distance back.
	bool longRange(UISliderbar const & slider)
	{
		return rangeMenu() || findArea(slider);
	}

	// A slider that ends below the shipped value would lower it at the first touch.
	float atLeast (float const end, float const shipped)
	{
		return shipped > end ? shipped : end;
	}

	float shippedHighThreshold ()
	{
		return akhdShippedOption ("ClientProceduralTerrainAppearance_LevelOfDetail", "forceHighThreshold", ConfigClientTerrain::getHighLevelOfDetailThreshold ());
	}

	float shippedThreshold ()
	{
		return akhdShippedOption ("ClientProceduralTerrainAppearance_LevelOfDetail", "threshold", ConfigClientTerrain::getThreshold ());
	}

	typedef float (*DefaultFunc) ();

	float highEndAllowed () { return atLeast (ClientProceduralTerrainAppearance::getMaximumThresholdHigh (), shippedHighThreshold ()); }
	float highEnd        () { return atLeast (30.0f, shippedHighThreshold ()); }
	float lowEndAllowed  () { return atLeast (ClientProceduralTerrainAppearance::getMaximumThreshold (), shippedThreshold ()); }
	float lowEnd         () { return atLeast (8.0f, shippedThreshold ()); }
	float grassEnd       (UISliderbar const & slider) { return longRange (slider) ? 640.f : 64.f; }
	float brushEnd       (UISliderbar const & slider) { return longRange (slider) ? 640.f : 128.f; }

	DefaultFunc grassDefault () { return rangeMenu () ? nearDefault : ConfigClientTerrain::getDynamicNearFloraDistanceDefault; }
	DefaultFunc bushDefault  () { return rangeMenu () ? brushDefault : ConfigClientTerrain::getStaticNonCollidableFloraDistanceDefault; }

	// Show the area of the requested disk, not a frame-rate prediction.
	void updateRange(SwgCuiOptBase const &, UISliderbar const & slider)
	{
		UIText * legend = findArea(slider);
		if (!legend)
			return;
		bool const grass = slider.GetParent()->IsName("nearRadialDistance");
		float const distance = grass ? ClientProceduralTerrainAppearance::getDynamicNearFloraDistance() :
			ClientProceduralTerrainAppearance::getStaticNonCollidableFloraDistance();
		float const reference = grass ? 128.f : 192.f;
		float const ratio = distance / reference;
		char line[96];
		std::sprintf(line,"%.0f m   /   %.2fx area",distance,ratio*ratio);
		legend->SetLocalText(Unicode::narrowToWide(line));
		std::sprintf(line,"%.0f m   /   %.2fx the area at %.0f m",distance,ratio*ratio,reference);
		const_cast<UISliderbar &>(slider).SetLocalTooltip(Unicode::narrowToWide(line));
	}
}

SwgCuiOptTerrain::SwgCuiOptTerrain (UIPage & page) :
SwgCuiOptBase ("SwgCuiOptTerrain", page)
{
	UISliderbar * slider = 0;
	UICheckbox * checkbox = 0;

	getCodeDataObject (TUISliderbar, slider, "sliderTerrainThresholdHigh");
	registerSlider (*slider, TerrainObject::setHighLevelOfDetailThreshold, TerrainObject::getHighLevelOfDetailThreshold, shippedHighThreshold, 1.f, highEndAllowed (), highEnd ());

	getCodeDataObject (TUISliderbar, slider, "sliderTerrainThreshold");
	registerSlider (*slider, TerrainObject::setLevelOfDetailThreshold, TerrainObject::getLevelOfDetailThreshold, shippedThreshold, 1.f, lowEndAllowed (), lowEnd ());

	getCodeDataObject (TUICheckbox, checkbox, "checkFloraFarRadial");
	registerCheckbox (*checkbox, ClientProceduralTerrainAppearance::setDynamicFarFloraEnabled, ClientProceduralTerrainAppearance::getDynamicFarFloraEnabled, ConfigClientTerrain::getDynamicFarFloraEnabled);

	getCodeDataObject (TUICheckbox, checkbox, "checkFloraNearRadial");
	registerCheckbox (*checkbox, ClientProceduralTerrainAppearance::setDynamicNearFloraEnabled, ClientProceduralTerrainAppearance::getDynamicNearFloraEnabled, ConfigClientTerrain::getDynamicNearFloraEnabled);

	getCodeDataObject (TUICheckbox, checkbox, "checkFloraNonCollidable");
	registerCheckbox (*checkbox, ClientProceduralTerrainAppearance::setStaticNonCollidableFloraEnabled, ClientProceduralTerrainAppearance::getStaticNonCollidableFloraEnabled, ConfigClientTerrain::getStaticNonCollidableFloraEnabled);

	getCodeDataObject (TUISliderbar, slider, "sliderFloraNearRadialDistance");
	registerSlider (*slider, ClientProceduralTerrainAppearance::setDynamicNearFloraDistance, ClientProceduralTerrainAppearance::getDynamicNearFloraDistance, grassDefault (), 16.f, grassEnd (*slider), static_cast<SliderFuncFloat>(0), updateRange);
	updateRange(*this,*slider);

	getCodeDataObject (TUISliderbar, slider, "sliderFloraNonCollidableDistance");
	registerSlider (*slider, ClientProceduralTerrainAppearance::setStaticNonCollidableFloraDistance, ClientProceduralTerrainAppearance::getStaticNonCollidableFloraDistance, bushDefault (), 32.f, brushEnd (*slider), static_cast<SliderFuncFloat>(0), updateRange);
	updateRange(*this,*slider);

	getCodeDataObject (TUICheckbox, checkbox, "checkSpecular");
	registerCheckbox (*checkbox, ClientProceduralTerrainAppearance::setDeferredSpecularTerrainEnabled, ClientProceduralTerrainAppearance::getDeferredSpecularTerrainEnabled, ClientProceduralTerrainAppearance::getSpecularTerrainCapable);

	UISliderbar * ranges = 0;
	getCodeDataObject(TUISliderbar, ranges, "sliderFloraNearRadialDistance", true);
	if (rangeMenu() && ranges && findArea(*ranges))
	{
		checkbox->SetLocalText(Unicode::narrowToWide("Specular terrain lighting (reload terrain)"));
		checkbox->SetLocalTooltip(Unicode::narrowToWide("Takes effect when the terrain is loaded again."));
	}

	if (!ClientProceduralTerrainAppearance::getSpecularTerrainCapable())
	{
		checkbox->SetEnabled(false);
		checkbox->SetChecked(false);
	}
	else
		checkbox->SetEnabled(true);
}

//======================================================================

void SwgCuiOptTerrain::performActivate()
{
	// The page was built in the edition the game started in; the player may have changed it since.
	UISliderbar * slider = 0;
	getCodeDataObject (TUISliderbar, slider, "sliderTerrainThresholdHigh");
	setSliderRange (*slider, shippedHighThreshold, highEndAllowed (), highEnd ());
	getCodeDataObject (TUISliderbar, slider, "sliderTerrainThreshold");
	setSliderRange (*slider, shippedThreshold, lowEndAllowed (), lowEnd ());
	getCodeDataObject (TUISliderbar, slider, "sliderFloraNearRadialDistance");
	setSliderRange (*slider, grassDefault (), grassEnd (*slider), grassEnd (*slider));
	getCodeDataObject (TUISliderbar, slider, "sliderFloraNonCollidableDistance");
	setSliderRange (*slider, bushDefault (), brushEnd (*slider), brushEnd (*slider));

	SwgCuiOptBase::performActivate();
}

//======================================================================

void SwgCuiOptTerrain::queryWidgetValues()
{
	SwgCuiOptBase::queryWidgetValues();
	if (!rangeMenu()) return;
	char const * const ranges[] = {"sliderFloraNearRadialDistance", "sliderFloraNonCollidableDistance"};
	for (int i = 0; i < 2; ++i)
	{
		UISliderbar *slider = 0;
		getCodeDataObject(TUISliderbar, slider, ranges[i], true);
		if (slider) updateRange(*this, *slider);
	}
}

void SwgCuiOptTerrain::resetDefaults(bool confirmed)
{
	SwgCuiOptBase::resetDefaults(confirmed);
	// SliderData resets without notifications. Read the exact float back,
	// never round-trip the display tick (0..100) into the terrain manager.
	if (confirmed && rangeMenu()) queryWidgetValues();
}

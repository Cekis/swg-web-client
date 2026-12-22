# UiNextGenHooks — Wave 3 Wire-Up Specification

Standalone helper: `src/nextgen/UiNextGenHooks/NextGenOptionsBridge.{h,cpp}`  
Target toolchain: VS2013 (`v120`, C++11 subset), zero external dependencies.  
Config target: `nextgen.cfg` (default; **never** overwrites `user.cfg` unless caller explicitly passes a path).

---

## 1. Key-Name Alignment Summary

Every section, key, enum string, and dirty flag matches `src/nextgen/NextGenConfig/NextGenConfig.{h,cpp}` (`W2-16`) verbatim, plus `W1-14` aliases (`[ClientGraphics/PostProcessing]`, `enableAutoExposure`, `enableAnamorphic`) and `W1-12`/`W2-02` `[ClientUserInterface] uiScalingFactor`.

| UI Control (`ui_options.inc`) | INI Section | Exact Key(s) | Values / Range | Notes |
|---|---|---|---|---|
| `comboNextGenPreset` | `[NextGen]` | `presetName` | `vanilla_plus`, `classic_parity`, `akilleez_ultra`, `rtx_nextgen_gl08`, `custom` | Display labels: `Vanilla+`, `Classic Parity`, `Akilleez Ultra`, `RTX NextGen (gl08)`. Preserves user `uiScalingFactor` when switching. |
| `checkNextGenGl08` | `[NextGen/Renderer]` | `rendererMode` | `gl07` \| `gl08` | Sets `DIRTY_REQUIRES_RESTART`. Downgrading to `gl07` auto-clamps RT/upscaler/Vulkan toggles. |
| `checkNextGenD3D9ExSm30` | `[NextGen/Renderer]` | `enableHardwareInstancing` | `true` \| `false` | Forces `rendererMode=gl07` when enabled; `DIRTY_REQUIRES_RESTART`. |
| `sliderNextGenUiScale` | `[NextGen/Renderer]` | `uiScalingFactor` | `1.0` – `3.0` (UI clamp) | Engine (`W1-12`/`W2-02`, `ConfigClientUserInterface.cpp:208-214`) allows `0.5` – `4.0`. |
| `checkNextGenCsmShadows` | `[NextGen/ShadowsAO]` | `shadowMode` | `off` \| `classic` \| `csm` \| `rt` | Also controls `shadowAtlasSize`, `csmCascadeCount`, `csmMaxDistance`, `pcss`, `contactShadows`, `cloudShadows`. |
| `checkNextGenSsaoGtao` | `[NextGen/ShadowsAO]` | `aoMode` | `off` \| `ssao` \| `gtao` \| `rtao` | Optional `comboNextGenAoMode` supported via `staticSetAoModeIndex`. |
| `checkNextGenHdrAces` | `[NextGen/PostProcessing]` | `enableHdr`, `tonemapOperator` | `bool`; `none` \| `aces` \| `filmic` \| `agx` | Also writes `exposureEV`, `autoExposure` (parses `W1-14` alias `enableAutoExposure`). |
| `checkNextGenBloom` | `[NextGen/PostProcessing]` | `enableBloom` | `true` \| `false` | Also writes `bloomIntensity`, `bloomThreshold`, `bloomKnee`, `anamorphic` (parses `enableAnamorphic`). |
| `checkNextGenFxaaSmaa` | `[NextGen/PostProcessing]` | `aaMode` | `off` \| `fxaa` \| `smaa` \| `taa` \| `dlss` \| `fsr3` \| `xess` | Optional `comboNextGenAaMode` supported via `staticSetAaModeIndex`. |
| `checkNextGenSsrProbes` | `[NextGen/EnvironmentWater]` | `ssrMode`, `boxProjectedProbes` | `off` \| `basic` \| `hiz` \| `rt`; `bool` | Toggle sets `ssrMode=hiz` (`rt` on `gl08`) + `boxProjectedProbes=true`. |
| `checkNextGenVolumetricAtmo` | `[NextGen/EnvironmentWater]` | `physicalSky`, `volumetricFog`, `godRays` | `bool` | On `gl08`, also toggles `volumetricClouds` & `froxelFog` in `[NextGen/Gl08Vulkan]`. |
| `checkNextGenFoliageWind` | `[NextGen/EnvironmentWater]` | `enableFoliageWind` | `true` \| `false` | **Wave 3 extension key** (add to `W2-16` `NextGenConfig` during integration). |
| `checkNextGenProjectedDecals` | `[NextGen/EnvironmentWater]` | `enableProjectedDecals` | `true` \| `false` | **Wave 3 extension key** (add to `W2-16` `NextGenConfig` during integration). |
| `checkNextGenAudioEfxHrtf` | `[NextGen/AudioAnimation]` | `audioBackend`, `hrtf`, `convolutionReverb`, `doppler` | `legacy` \| `openal_steam`; `bool` | Switching to `legacy` clears spatial flags. Backend change sets `DIRTY_REQUIRES_RESTART`. |
| `checkNextGenGameFeelCamera` | `[NextGen/GameFeel]` | `traumaShake`, `cameraLag`, `cameraLookAhead`, `cosmeticHitStop` | `bool` | Paired with `traumaShakeIntensity` (`[0.0, 2.0]`). |
| `checkNextGenGameFeelHaptics` | `[NextGen/GameFeel]` | `xinputRumble` | `true` \| `false` | Drives `GameFeelNextGen/XInputHaptics`. |

### Known Compatibility Notes for Wave 3
1. **Extension keys for `W2-16` (`src/nextgen/NextGenConfig/NextGenConfig.{h,cpp}`):** Add `bool enableFoliageWind;` and `bool enableProjectedDecals;` to `EnvironmentWaterConfig`, `dispatchKey()` (`SEC_ENV_WATER`), `computeDiffFlags()` (`DIRTY_ENV_WATER`), and `serializeToString()`. Verified via cross-test: `NextGenConfigLoader::loadFromString()` currently accepts all other keys from `NextGenOptionsBridge::serializeToIniString()` with `valuesClamped == 0` and `keysUnknown == 2`.
2. **Legacy AA vs Post-Processing mutual exclusion:** `SwgCuiOptGraphics.cpp:262-266` has `DEBUG_FATAL(PostProcessingEffectsManager::isEnabled() && PostProcessingEffectsManager::getAntialiasEnabled(), ...)` and `ui_options.inc:870-902` hard-couples `checkEnableAntialias` to disable `checkEnablePostProcess`/`checkEnableBloom`. Keep that guard for legacy MSAA only; Next-Gen SMAA/FXAA (`aaMode`) runs **inside** the HDR post-processing stack and is NOT mutually exclusive with HDR/Bloom.
3. **`user.cfg` protection:** `NextGenOptionsBridge` defaults to `"nextgen.cfg"`. Do not point it at `user.cfg` unless an explicit opt-in migration is requested.
4. **No `SwgCuiOptGraphics.h` changes strictly required** unless adding a restart-required label or cached `UIComboBox *`.

---

## 2. Minimal Diffs

### 2.1 `src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOptGraphics.h`

Existing lines 11-35: no mandatory changes; optional `UIComboBox` forward declaration if holding a pointer for refresh.

### 2.2 `src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOptGraphics.cpp`

Verified target lines:
- Includes end at line 39 (`#include "clientUserInterface/CuiPreferences.h"`).
- `SwgCuiOptGraphicsNamespace` closes at line 149.
- Constructor body ends at line 325 (right after `checkOffsetCamera` at lines 321-322).
- `performActivate()` is at lines 329-337.

```diff
--- a/src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOptGraphics.cpp
+++ b/src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOptGraphics.cpp
@@ -10,6 +10,7 @@
 
 #include "UICheckbox.h"
+#include "UIComboBox.h"
 #include "UIData.h"
 #include "UIPage.h"
 #include "UISliderbar.h"
@@ -36,6 +37,7 @@
 #include "clientSkeletalAnimation/SkeletalAppearance2.h"
 #include "clientUserInterface/ConfigClientUserInterface.h"
 #include "clientUserInterface/CuiPreferences.h"
+#include "nextgen/UiNextGenHooks/NextGenOptionsBridge.h"
 
 
 //======================================================================
@@ -145,6 +147,26 @@ namespace SwgCuiOptGraphicsNamespace
 		return ParticleEffectAppearance::getGlobalUserLimit();
 	}
 
+	void setNextGenPresetCombo(const SwgCuiOptBase & base, const UIComboBox &, int index)
+	{
+		using swg::nextgen::uihooks::NextGenOptionsBridge;
+		NextGenOptionsBridge::staticSetPresetIndex(index);
+		// Refresh sibling checkboxes/sliders so the newly applied preset reflects immediately.
+		const_cast<SwgCuiOptBase &>(base).queryWidgetValues();
+	}
+
+	int getNextGenPresetCombo(const SwgCuiOptBase &, const UIComboBox &)
+	{
+		return swg::nextgen::uihooks::NextGenOptionsBridge::staticGetPresetIndex();
+	}
+
+	int getNextGenPresetComboDefault(const SwgCuiOptBase &, const UIComboBox &)
+	{
+		return swg::nextgen::uihooks::NextGenOptionsBridge::staticGetPresetIndexDefault();
+	}
+
 	// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
 }
 
@@ -320,8 +342,41 @@ SwgCuiOptGraphics::SwgCuiOptGraphics (UIPage & page) :
 	//-- camera offset
 	getCodeDataObject (TUICheckbox, checkbox, "checkOffsetCamera");
 	registerCheckbox (*checkbox, FreeChaseCamera::setOffsetCamera, FreeChaseCamera::getOffsetCamera, ConfigClientUserInterface::getOffsetCamera);
 
+	//-- Next-Gen Options (all lookups optional=true so legacy ui_options.inc keeps working)
+	using swg::nextgen::uihooks::NextGenOptionsBridge;
+	UIComboBox * combo = 0;
+	getCodeDataObject(TUIComboBox, combo, "comboNextGenPreset", true);
+	if (combo)
+		registerComboBox(*combo, setNextGenPresetCombo, getNextGenPresetCombo, getNextGenPresetComboDefault);
+
+	#define REGISTER_NEXTGEN_CHECK(widgetName, suffix) \
+		checkbox = 0; \
+		getCodeDataObject(TUICheckbox, checkbox, widgetName, true); \
+		if (checkbox) \
+			registerCheckbox(*checkbox, NextGenOptionsBridge::staticSet##suffix, NextGenOptionsBridge::staticGet##suffix, NextGenOptionsBridge::staticGet##suffix##Default)
+
+	REGISTER_NEXTGEN_CHECK("checkNextGenGl08",            BackendGl08);
+	REGISTER_NEXTGEN_CHECK("checkNextGenD3D9ExSm30",      D3D9ExSm30);
+	REGISTER_NEXTGEN_CHECK("checkNextGenCsmShadows",      CsmShadows);
+	REGISTER_NEXTGEN_CHECK("checkNextGenSsaoGtao",        SsaoGtao);
+	REGISTER_NEXTGEN_CHECK("checkNextGenHdrAces",         HdrAces);
+	REGISTER_NEXTGEN_CHECK("checkNextGenBloom",           Bloom);
+	REGISTER_NEXTGEN_CHECK("checkNextGenFxaaSmaa",        FxaaSmaa);
+	REGISTER_NEXTGEN_CHECK("checkNextGenSsrProbes",       SsrProbes);
+	REGISTER_NEXTGEN_CHECK("checkNextGenVolumetricAtmo",  VolumetricAtmosphere);
+	REGISTER_NEXTGEN_CHECK("checkNextGenFoliageWind",     FoliageWind);
+	REGISTER_NEXTGEN_CHECK("checkNextGenProjectedDecals", ProjectedDecals);
+	REGISTER_NEXTGEN_CHECK("checkNextGenAudioEfxHrtf",    AudioEfxHrtf);
+	REGISTER_NEXTGEN_CHECK("checkNextGenGameFeelCamera",  GameFeelCamera);
+	REGISTER_NEXTGEN_CHECK("checkNextGenGameFeelHaptics", GameFeelHaptics);
+	#undef REGISTER_NEXTGEN_CHECK
+
+	slider = 0;
+	getCodeDataObject(TUISliderbar, slider, "sliderNextGenUiScale", true);
+	if (slider)
+		registerSlider(*slider, NextGenOptionsBridge::staticSetUiScale, NextGenOptionsBridge::staticGetUiScale, NextGenOptionsBridge::staticGetUiScaleDefault, NextGenOptionsBridge::kUiScaleMin, NextGenOptionsBridge::kUiScaleMax);
 
 }
```

### 2.3 `src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOpt.cpp`

Verified target lines:
- `performActivate()`: lines 174-186 (`storeRevertData()` loop at lines 176-181).
- `close()`: lines 219-247 (`save()` branch at lines 223-228, `revert()` branch at lines 229-237).

```diff
--- a/src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOpt.cpp
+++ b/src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOpt.cpp
@@ -30,6 +30,7 @@
 #include "swgClientUserInterface/SwgCuiOptTerrain.h"
 #include "swgClientUserInterface/SwgCuiOptUi.h"
 #include "swgClientUserInterface/SwgCuiOptVoice.h"
+#include "nextgen/UiNextGenHooks/NextGenOptionsBridge.h"
 #include <map>
 #include <vector>
 
@@ -180,6 +181,7 @@ void SwgCuiOpt::performActivate   ()
 			base->storeRevertData ();
 	}
 
+	swg::nextgen::uihooks::NextGenOptionsBridge::global().storeRevertSnapshot ();
 	m_keepSettings = true;
 	CuiManager::requestPointer (true);
 	OnTabbedPaneChanged (m_tabs);
@@ -225,6 +227,8 @@ bool SwgCuiOpt::close()
 		CuiSettings::save();
 		CurrentUserOptionManager::save ();
 		LocalMachineOptionManager::save ();
+		swg::nextgen::uihooks::NextGenOptionsBridge::global().apply (0);
+		swg::nextgen::uihooks::NextGenOptionsBridge::global().saveToFile ();
 	}
 	else
 	{
@@ -234,6 +238,7 @@ bool SwgCuiOpt::close()
 			if(base)
 				base->revert ();
 		}
+		swg::nextgen::uihooks::NextGenOptionsBridge::global().revert ();
 	}
```

> **Startup load hook (Wave 3):** Call `NextGenOptionsBridge::global().loadFromFile("nextgen.cfg");` once during client init (after `ConfigClientGraphics::install()` and `ConfigClientUserInterface::install()`, before creating `SwgCuiOpt`), and register subsystem `OptionsApplyCallback` listeners for `DIRTY_RENDERER`, `DIRTY_POST_PROCESSING`, `DIRTY_SHADOWS_AO`, `DIRTY_ENV_WATER`, `DIRTY_AUDIO_ANIMATION`, `DIRTY_GAME_FEEL`, and `DIRTY_GL08_VULKAN`.

### 2.4 `${SWG_LAB}/game/client/ui/ui_options.inc`

(Identical file at `${SWG_LAB}/game/client-x64/ui/ui_options.inc`; apply the same patch to both.)

Verified target lines:
- `graphics` page `CodeData`: lines 588-629 (insert before closing `/>` at line 629).
- `graphics` scrollable `comp`: line 678 (`ScrollExtent='493,1274'` -> bump height to `493,1720`).
- End of `graphics` `comp` children: line 1886 (`</Composite>`).

```diff
--- a/ui/ui_options.inc
+++ b/ui/ui_options.inc
@@ -625,6 +625,22 @@
 							sliderScreenshotQuality='main.comp.screenshotType.slider'
 							sliderShadowDetail='main.comp.shadow.Detail.slider'
 							sliderStaticLodBias='main.comp.staticLodBias.slider'
 							sliderWorldDetailBias='main.comp.worldDetailBias.slider'
+							comboNextGenPreset='main.comp.nextGenPreset.combo'
+							checkNextGenGl08='main.comp.checkNextGenGl08'
+							checkNextGenD3D9ExSm30='main.comp.checkNextGenD3D9ExSm30'
+							checkNextGenCsmShadows='main.comp.checkNextGenCsmShadows'
+							checkNextGenSsaoGtao='main.comp.checkNextGenSsaoGtao'
+							checkNextGenHdrAces='main.comp.checkNextGenHdrAces'
+							checkNextGenBloom='main.comp.checkNextGenBloom'
+							checkNextGenFxaaSmaa='main.comp.checkNextGenFxaaSmaa'
+							checkNextGenSsrProbes='main.comp.checkNextGenSsrProbes'
+							checkNextGenVolumetricAtmo='main.comp.checkNextGenVolumetricAtmo'
+							checkNextGenFoliageWind='main.comp.checkNextGenFoliageWind'
+							checkNextGenProjectedDecals='main.comp.checkNextGenProjectedDecals'
+							checkNextGenAudioEfxHrtf='main.comp.checkNextGenAudioEfxHrtf'
+							checkNextGenGameFeelCamera='main.comp.checkNextGenGameFeelCamera'
+							checkNextGenGameFeelHaptics='main.comp.checkNextGenGameFeelHaptics'
+							sliderNextGenUiScale='main.comp.nextGenUiScale.slider'
 						/>
@@ -675,7 +691,7 @@
 								PackSize='a,a'
 								Padding='Both'
 								RStyleDefault='/Styles.New.whitebox.rs_default'
-								ScrollExtent='493,1274'
+								ScrollExtent='493,1720'
 								ScrollSizeLine='1,16'
 								Size='493,500'
 								Spacing='4'
@@ -1883,6 +1899,55 @@
 										UpperLimit='100'
 									>
 									</Sliderbar>
 								</Composite>
+								<Page BackgroundOpacity='1.00' MaximumSize='16384,22' MinimumSize='0,22' Name='spacerNextGen' PackSize='a,f' RStyleDefault='/Styles.spacer.rs_default' ScrollExtent='207,22' Size='207,22' />
+								<Text Font='bold_12' LocalText='Next-Gen Graphics &amp; Experience' MaxLines='1' MinimumSize='0,19' Name='labelNextGen' PackSize='a,f' PalText='header' ScrollExtent='481,19' Size='481,19' TextColor='#97FFFF'>Next-Gen Graphics &amp; Experience</Text>
+								<Page MaximumSize='16384,33' MinimumSize='0,22' Name='nextGenPreset' PackSize='a,f' ScrollExtent='481,22' Size='481,22'>
+									<ComboBox BackgroundOpacity='0.70' ButtonMargin='2,2,2,0' ButtonStyle='/Styles.New.buttons.combo_arrow.style' ButtonWidth='10' DataSource='ds' DropDownHeight='160' ListStyle='/Styles.list.combo.style_all' Location='160,1' MinimumSize='0,19' Name='combo' PackSize='a' RStyleDefault='/Styles.New.combo.combo1.rs_default' ScrollbarStyle='/Styles.scrollbar.default.vHud3.style' ScrollbarWidth='13' ScrollExtent='320,19' Size='320,19' TextboxMargin='0,1,0,0' TextboxStyle='/Styles.textbox.combo.Style_new' />
+									<DataSource Name='ds'>
+										<Data Name='VanillaPlus' Text='Vanilla+' />
+										<Data Name='ClassicParity' Text='Classic Parity' />
+										<Data Name='AkilleezUltra' Text='Akilleez Ultra' />
+										<Data Name='RtxNextGenGl08' Text='RTX NextGen (gl08)' />
+									</DataSource>
+									<Text Font='bold_12' LocalText='Next-Gen Preset' MaxLines='1' MinimumSize='0,19' Name='label' PackSize='f,f' PalText='header' ScrollExtent='155,19' Size='155,19' TextColor='#97FFFF'>Next-Gen Preset</Text>
+								</Page>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenGl08' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style' Tooltip='Use Vulkan 1.3 backend (gl08) instead of D3D9Ex (gl07). Restart required.'>Use Vulkan Backend (gl08) [Restart]</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenD3D9ExSm30' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style' Tooltip='Enable D3D9Ex / Shader Model 3.0 hardware instancing path. Restart required.'>D3D9Ex / SM3.0 Instancing [Restart]</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenCsmShadows' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style'>CSM Cascaded Shadows</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenSsaoGtao' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style'>SSAO / GTAO Ambient Occlusion</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenHdrAces' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style'>HDR / ACES Tone Mapping</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenBloom' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style'>HDR Bloom</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenFxaaSmaa' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style'>FXAA / SMAA Anti-Aliasing</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenSsrProbes' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style'>SSR &amp; Box-Projected Probes</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenVolumetricAtmo' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style'>Volumetric Atmosphere &amp; God Rays</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenFoliageWind' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style'>Foliage Wind &amp; Interactors</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenProjectedDecals' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style'>Projected World Decals</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenAudioEfxHrtf' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style' Tooltip='OpenAL Soft / Steam Audio EFX Reverb &amp; HRTF. Restart required.'>Audio EFX / HRTF [Restart]</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenGameFeelCamera' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style'>Game Feel Camera &amp; Hit-Stop</Checkbox>
+								<Checkbox Color='#96F4FC' MaximumSize='16384,20' MinimumSize='0,19' Name='checkNextGenGameFeelHaptics' PackSize='a,f' PalColor='text1' ScrollExtent='481,19' Size='481,19' Style='/Styles.New.Checkbox2.Style'>Game Feel XInput Haptics</Checkbox>
+								<Page MaximumSize='16384,34' MinimumSize='0,34' Name='nextGenUiScale' PackSize='a,f' ScrollExtent='481,34' Size='481,34'>
+									<Text Font='bold_12' LocalText='UI Scale (1.0 - 3.0)' MaxLines='1' MinimumSize='0,19' Name='label' PackSize='a,f' PalText='header' ScrollExtent='481,19' Size='481,19' TextColor='#97FFFF'>UI Scale (1.0 - 3.0)</Text>
+									<Sliderbar Location='0,20' Name='slider' OnDisable='opacity=0.3' OnEnable='opacity=1.0' PackSize='a,f' ScrollExtent='481,14' Size='481,14' Style='/Styles.New.Slider.default.horizontal.style_test' UpperLimit='100' />
+								</Page>
 							</Composite>
```

### 2.5 `src/game/client/library/swgClientUserInterface/build/win32/swgClientUserInterface.vcxproj`

Verified target lines: 734 (`SwgCuiOptGraphics.cpp`) and 1178 (`SwgCuiOptGraphics.h`). Also ensure `..\..\..\..\nextgen` is in `AdditionalIncludeDirectories` (or copy headers into `src/shared/page/`).

```diff
--- a/src/game/client/library/swgClientUserInterface/build/win32/swgClientUserInterface.vcxproj
+++ b/src/game/client/library/swgClientUserInterface/build/win32/swgClientUserInterface.vcxproj
@@ -733,6 +733,7 @@
     </ClCompile>
     <ClCompile Include="..\..\src\shared\page\SwgCuiOptGraphics.cpp">
       <Optimization Condition="'$(Configuration)|$(Platform)'=='Optimized|Win32'">MaxSpeed</Optimization>
     </ClCompile>
+    <ClCompile Include="..\..\..\..\..\nextgen\UiNextGenHooks\NextGenOptionsBridge.cpp" />
     <ClCompile Include="..\..\src\shared\page\SwgCuiOptKeymap.cpp" />
@@ -1177,6 +1178,7 @@
     <ClInclude Include="..\..\src\shared\page\SwgCuiOptControls.h" />
     <ClInclude Include="..\..\src\shared\page\SwgCuiOptGraphics.h" />
+    <ClInclude Include="..\..\..\..\..\nextgen\UiNextGenHooks\NextGenOptionsBridge.h" />
     <ClInclude Include="..\..\src\shared\page\SwgCuiOptKeymap.h" />
```

---

## 3. Integration Checklist (Wave 3)
1. Add `enableFoliageWind` and `enableProjectedDecals` to `NextGenConfig.{h,cpp}` (`W2-16`).
2. Add `NextGenOptionsBridge.{h,cpp}` to `swgClientUserInterface.vcxproj` (and add `src/nextgen` to include paths).
3. Apply diffs 2.2, 2.3, and 2.4 (both `game/client/ui/ui_options.inc` and `game/client-x64/ui/ui_options.inc`).
4. Note `SwgCuiOptBase::ComboBoxData` (`SwgCuiOptBase.cpp:578-712`): `getCodeDataObject(..., optional=true)` ensures missing XML controls cleanly no-op during incremental rollouts.
5. Verify `SwgCuiOptGraphics.cpp:262-266` legacy MSAA/PostProcess `DEBUG_FATAL` does not fire when HDR/ACES + SMAA/FXAA are both enabled.
6. Confirm restart prompt appears whenever `NextGenOptionsBridge::global().requiresRestart()` returns `true` (`rendererMode`, `enableHardwareInstancing`, `dynamicVertexBufferSizeMB`, `shadowAtlasSize`, `audioBackend`).

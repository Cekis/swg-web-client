# Design guide for the HD look

[Back to the overview](README.md)

Draft 1. For anyone, person or agent, who builds a window or effect that is missing from the HD look.

**Two looks matter.** The *classic look* is the original game. The *HD look* is the remaster. The names are not final (see section 6).

**The goal.** Everything looks at least as good as the original, and better is welcome. Everything behaves the same.

**Three facts to know first**

1. **The HD look has no interface art of its own yet.** None of its 28 archives holds a layout, font or `ui_` texture. HD windows are the classic windows drawn at twice the size. So "HD" for a window means: the classic design, sharper, with the same layout.
2. **The world does have an HD look:** larger textures, finer models, longer view, a colour grade and river reflections.
3. **You cannot switch between the two looks while playing yet.** Most parts are chosen at start. Section 5 shows what is missing.

**How values are marked**

| Mark | Meaning |
|---|---|
| read | Taken directly from the named file |
| measured | Counted or compared by a script over the files |
| inferred | A conclusion nobody wrote down; check it before relying on it |

Nothing here was checked in a running game. Layout line numbers refer to the unpacked game files; `ui_options.inc` means the HD copy unless marked classic. World facts come from the audit reports and carry their ids (MOD-MAT, MOD-GEO, MOD-KEEP, MOD-UIFX). Where native HD and the browser differ, native HD wins.

---

## 1. The interface

### 1.1 Colours

Windows take colours by **role**, such as `text1`, from a colour set called a palette. There are 15 ground palettes and 15 space palettes with the same names (measured, `ui_styles.inc:43166-46217` and `63260-66465`). Players pick one in the options.

- The code starts new players on `Destroyer` (read, `ConfigClientUserInterface.cpp:231`).
- The layout files are written with the values of `Alpha_Blue` (read, `ui_root.ui`).
- In space, a palette that isn't marked for space falls back to `Alpha_Blue` (read, `CuiPreferences.cpp:319,1872`).

**Always name the role. The hex value next to it is only a fallback.** A window with fixed colours stays blue when the player picks another palette.

All values read. Ground palettes: `ui_styles.inc:45127` and `46217`. Space palette: `65320`.

| Role | Use | Destroyer, ground | Alpha_Blue, ground | Destroyer, space |
|---|---|---|---|---|
| `text1` | Body text | `#D5E6E3` | `#96F4FC` | `#94D6D6` |
| `header` | Headings and labels | `#94D6D6` | `#97FFFF` | `#94D6D6` |
| `titletext` | Window title | `#1E2C2D` | `#00354F` | `#94D6D6` |
| `contrast1` | Accent | `#FFE21A` | `#62FF15` | `#FFE21A` |
| `contrast2` | Second accent | `#E1FF0F` | `#FF7417` | `#E1FF0F` |
| `highlight` | Highlight | `#7BC4C4` | `#00FFFF` | `#7BC4C4` |
| `line1` | Lines and borders | `#9AD6CE` | `#1CFFFF` | `#6BCBC7` |
| `back1` | Main background | `#437E83` | `#00D6FB` | `#437E83` |
| `back2` | Inner frame | `#326063` | `#01687E` | `#326063` |
| `back3` | Deeper background | `#22423F` | `#03546B` | `#22423F` |
| `back4` | Deepest background | `#356262` | `#00505E` | `#356262` |
| `listtext` | Text of the selected row | `#E3EDEE` | `#003842` | `#E3EDEE` |
| `listback` | Selected row | `#507A79` | `#35CBD7` | `#51888C` |
| `listline` | Outline of the selected row | `#FFFFFF` | `#37FD06` | `#7EBCC2` |
| `icondefault` | Icon | `#55D7D7` | `#54E4FE` | `#B4E2E1` |
| `iconhover` | Icon under the pointer | `#AAD2D5` | `#86FF00` | `#AAD2D5` |
| `icondisabled` | Icon, off | `#437E83` | `#01687E` | `#437E83` |
| `health` | Health | `#FF0000` | `#FF0000` | `#FF0000` |

The "use" column is inferred from the role names and from where the layouts use them.

### 1.2 Fonts

Layouts ask for a logical font, such as `bold_12`. The game picks the real one (read, `ui_textstylemanager.inc`).

| Logical name | Real font | Sizes loaded, in pixels |
|---|---|---|
| `default` | Verdana | 12, 13, 14, 16, 17, 18, 20, 22 |
| `bold` | Verdana Bold | 12, 13, 14, 16, 17, 18, 20, 22, 24 |
| `fixed` | Lucida Console | 12, 14 |
| `starwars` | Star Wars logo font | 12, 18, 21, 26, 32, 56 |
| `aurabesh` | Aurabesh | 12, 18, 24 |

- A missing size moves towards 14 until one is found (read, `UITextStyleManager.cpp:300-320`). `bold_11` shows as 12, `bold_15` as 14 and `bold_19` as 18 (inferred from that rule and the list).
- The most used are `bold_11` (713 times), `bold_13` (581) and `bold_12` (556) (measured, all layouts). `bold_11` and `bold_12` give the same letters.
- **Use:** `bold_12` for labels and headings, `normal_12` for tooltips, `fixed_14` for typed text (read, section 1.4).
- Letters are pictures. At scale 2.0 a 12-pixel letter is stretched to 24 pixels, so it looks soft at 4K (inferred, [UIFX-16](interface-sound-input.md#uifx-16) and -23).

### 1.3 Spacing, borders and transparency

All in interface units. One unit is one pixel of the original art.

| Item | Value | Mark and source |
|---|---|---|
| Button height | 19 (459 of 609 standard buttons) | measured, all layouts |
| Label and checkbox row | 19 | read, `ui_options.inc:1903-1928` |
| Slider | 14 high, below a 19 high label | read, `ui_options.inc:1929-1931` |
| Scroll bar | 11 wide | read, `ui_options.inc:1934` |
| Window edge to content | 10 left, 28 from the top | read, `ui_options.inc:68` |
| Page heading | 19 high; its box starts at 20 | read, `ui_options.inc:671,1947` |
| Text inside buttons | 3 left and right | read, `ui_styles.inc:30280` |
| Text inside text boxes and tooltips | 8 on all sides | read, `ui_styles.inc:70475,71197` |
| Drop-down row | 19 high, padding 4 and 2 | read, `ui_styles.inc:25784` |
| Pop-up menu row | 20 high | read, `ui_styles.inc:46486` |
| Tooltip width | 245 at most | read, `ui_styles.inc:71197` |

**Borders are nine-piece frames,** not lines drawn by code: four corners, four sides and a centre, cut from the sheet `ui_rebel_final` (read, `ui_styles.inc:34962` and others).

**A standard content page has three layers** (read, `ui_options.inc:1947-1982`):

| Layer | Frame | Colour written in the file | Opacity |
|---|---|---|---|
| Outline | `/Styles.New.whiteOutline.rs_default` | `#1CFFFF` | 0.90 |
| Fill | `/Styles.New.whitebox.rs_default` | `#00D6FB` | 0.20 |
| Inner frame | `/Styles.New.fatFrameInside.rs_default` | `#01687E` | 0.70 |

These match `line1`, `back1` and `back2` in `Alpha_Blue`. Across all layouts the most common background opacities are 1.00, 0.70, 0.80 and 0.50 (measured). Tooltips use 0.80 (read).

### 1.4 Controls and their states

**Standard button and tab:** `/Styles.New.buttons.hud.style` (read, `ui_styles.inc:30280`). The options tabs use the same style; the open tab is shown by a different state (read, `ui_options.inc:212`).

| State | Frame | Text role | Destroyer | Alpha_Blue |
|---|---|---|---|---|
| Normal | `default.rs` | `textdefault` | `#BEC8CB` | `#2FF4FF` |
| Pointer over | `hover.rs` | `texthover` | `#000000` | `#18393D` |
| Selected | `selected.rs` | `textselected` | `#000000` | `#D2FDFF` |
| Pressed or active | `activated.rs` | `textactivated` | `#C9DEDE` | `#00393E` |
| Off | `disabled.rs` | `textdisabled` | `#9EB4AE` | `#028BA8` |

An active button keeps its active frame under the pointer. A selected one changes to the hover frame (read).

| Control | Style | Notes (read) |
|---|---|---|
| Checkbox | `/Styles.New.Checkbox2.Style` | text starts at 26 |
| Radio button | `/Styles.New.RadioButton.Style` | text starts at 28 |
| Slider | `/Styles.New.Slider.default.horizontal.style_test` | 12-wide arrows, 26-long thumb |
| Scroll bar | `/Styles.scrollbar.default.vHud4.style` | 8-long arrows |
| Text box | `/Styles.textbox.default.Style` | `fixed_14`, green caret `#00FF00`, 2 wide |
| Close button | `/Styles.Frame.buttonClose.style` | roles `closeNormal`, `closeHover`, `closeActivated` |
| Tooltip | `/Styles.tooltip.default.style` | `normal_12`, role `text1` |
| Pop-up menu | `/Styles.popupmenu.default.style` | uses the standard button |

### 1.5 Icons and new art

- Layouts cut icons from picture sheets by pixel position. The largest is `ui_rebel_final` with 2,176 pieces, then `ui_rebel_icons` with 1,055 (measured, `ui_styles.inc`).
- Icons are tinted by the palette. Draw interface icons so that they still read in any palette colour (inferred).
- **Sharper sheets do not work yet.** A sheet's size in pixels is also its size in interface units, so a sheet twice as large would show the wrong pieces. Only loading screens have an exception (read, [UIFX-14](interface-sound-input.md#uifx-14) and -15).
- Item icons in bags are live 3D views: 22.5 degree lens and two lights (read, [UIFX-122](interface-sound-input.md#uifx-122)). Don't replace them with pictures without a side-by-side check.

### 1.6 Size on screen

The scale is `uiScalingFactor=2.0` under `[ClientUserInterface]` (read, `remaster_gfx.cfg:73-74`). The classic value is 1.0 (read, `ConfigClientUserInterface.cpp:208`). The accepted range is 0.5 to 4.0.

| Screen | Scale | Room for windows, in units | Verdict |
|---|---|---|---|
| 3840 x 2160 | 2.0 (HD) | 1920 x 1080 | Fits (measured sum) |
| 1920 x 1080 | 2.0 (HD) | 960 x 540 | Too tight |
| 1920 x 1080 | 1.0 (classic) | 1920 x 1080 | Fits |

At 960 x 540, 39 of 164 resizable pages open larger than the screen, and 21 cannot even be shrunk to fit (measured from their sizes; includes loading screens and unused samples). The options window opens at 651 x 622 and shrinks to 630 x 490 (read, `ui_options.inc:10`).

**Rule:** design for 1920 x 1080 units. Keep the smallest window size at or below 960 x 540 where the classic window allows it. Names over heads and speech bubbles are not scaled (read, [UIFX-17](interface-sound-input.md#uifx-17)).

### 1.7 Motion

Interface motion is written for 60 steps a second (read, [UIFX-18](interface-sound-input.md#uifx-18), [KEEP-76](feel-and-preservation.md#keep-76)). At low frame rates it runs slower than it should; that is an open question in the KEEP report.

| Effect | Value (read, `ui_effectors.inc`) |
|---|---|
| Normal fade: `/Effectors.FadeFull`, `FadeOut`, `FadeHalf` | speed 2 |
| Slow, medium and fast fades: `/Effectors.opacity.slow`, `.med`, `.fast` | speed 1, 4 and 8 |
| Window opening from the middle: `scale.scaleMiddleOut` | 0.40 s |
| Opening from a side: `scale.scaleRighttoLeft`, `scale.scaleBottomUp` | 0.60 s |
| Slow and fast turning: `rotation.cycle.slow`, `.fast` | 12 s and 3 s a turn |

Use these by name. Don't invent new timings.

### 1.8 Sound cues

| Moment | Sound | Mark |
|---|---|---|
| Pointer over a control | `ui_rollover` | read, 165 uses |
| Button released | `ui_deselect` | read, 170 uses |
| Back and forward arrows | `ui_button_arrow_back`, `ui_button_arrow_forward` | read |
| Typing in a text box | `ui_keyboard_clicking` | read |
| Window sliding open | `item_microwelder_start.snd` | read, `ui_effectors.inc` |

A control that uses a standard style gets its sounds from the style. Only add a sound where the classic window has one.

---

## 2. World and effects

These are the settings of the installed native HD game. Our test setup uses other values and is not the reference here.

### 2.1 What makes the HD world

| Part | Classic default in the code | HD | Source (read) |
|---|---|---|---|
| Object detail bias | 1 | 2 | `remaster_gfx.cfg:25` |
| Character detail bias | 1 | 2 | `:35` |
| Fine ground distance, threshold | 4.5, 4 | 22, 8 | `:55-56` |
| Far ground radius | off | 8,192 m | `:39` |
| Ground texture repeat | 1 | 2 | `:41` |
| Grass distance | 32 m | 288 m | `:48` |
| Bush distance | 64 m | 1,024 m; the browser gives 64 m | `:46`, [GEO-46](world.md#geo-46) |
| Character texture size | normal | doubled | `:89` |
| Fade between detail levels | off | on | `:26` |
| View distance | 8,192 m in today's source | 8,192 m | `:67` |

Today's source already contains HD defaults, such as the view distance. So "classic default" is not always what the original game shipped with.

### 2.2 Light

- One sun or moon at 22.5 degrees from straight up, a fill light at 45 and a bounce light opposite. That is the shipped look, even though a comment names 12 degrees ([KEEP-64](feel-and-preservation.md#keep-64)).
- Colours over the day come from painted strips with 256 steps ([KEEP-63](feel-and-preservation.md#keep-63), [GEO-125](world.md#geo-125)). Never replace them with calculated light.
- HD adds 18 % sky light, which brightens shaded sides (read, `remaster_gfx.cfg:43`; [MAT-103](materials-and-rendering.md#mat-103)).
- The main light is worked out per pixel, the other lights per corner ([MAT-43](materials-and-rendering.md#mat-43)). Rooms allow 32 lights ([MAT-42](materials-and-rendering.md#mat-42)).
- Weather and area changes blend over 5 s ([KEEP-65](feel-and-preservation.md#keep-65)).

### 2.3 Fog

Painted fog colours, with strength growing with the square of the distance ([MAT-52](materials-and-rendering.md#mat-52)). HD keeps 9 % of the outdoor strength, so far hills stay clear (read, `remaster_gfx.cfg:38`; [MAT-102](materials-and-rendering.md#mat-102)). Glowing effects fade to black in fog, not to the fog colour ([MAT-53](materials-and-rendering.md#mat-53)).

### 2.4 Shadows

- Full outline shadows for characters, creatures and objects, up to 512 m (read, `remaster_gfx.cfg:28-32`; [GEO-93](world.md#geo-93)).
- Darkness follows the time of day, up to 0.70 ([KEEP-126](feel-and-preservation.md#keep-126)). It is one flat layer over the scene ([MAT-117](materials-and-rendering.md#mat-117)).
- Never draw fewer shadows than native HD at the same settings ([KEEP-125](feel-and-preservation.md#keep-125)).

### 2.5 Water

Rivers get mirrored scenery and matching colour, an HD addition ([MAT-69](materials-and-rendering.md#mat-69)). Waves have their own clock ([KEEP-68](feel-and-preservation.md#keep-68)). Their speed, height and look stay the same; they may be updated less often if speed needs it, which Akilleez has allowed.

### 2.6 Colour, sharpness and glow

| Setting | HD value (read, `remaster_gfx.cfg:77-82`) |
|---|---|
| Colour grade | on |
| Sharpening | 27 % |
| Exposure | -0.04 |
| Saturation | 104 % |
| Contrast | 100 % |

- Bloom, heat shimmer and film grain are off ([MAT-66](materials-and-rendering.md#mat-66), [MAT-11](materials-and-rendering.md#mat-11), [KEEP-70](feel-and-preservation.md#keep-70)). Don't design an effect that needs bloom to look right.
- Brightness, contrast and gamma come at the very end and include the interface ([KEEP-69](feel-and-preservation.md#keep-69)). Blending stays in the original colour space. Linear-light maths would change every see-through surface.
- The grade works on the scene. Pick interface colours from the palette and don't pre-correct them (inferred).

### 2.7 Particles and other effects

- Curves for size, speed and colour are art. Copy the numbers exactly ([UIFX-144](interface-sound-input.md#uifx-144), [KEEP-42](feel-and-preservation.md#keep-42)).
- New particles are spread along the emitter's path, so moving effects don't spurt ([UIFX-80](interface-sound-input.md#uifx-80)).
- Draw order is far to near by emitter ([UIFX-76](interface-sound-input.md#uifx-76)). HD art may raise texture size, but must keep the 1, 4 or 16 picture layout of animated sheets ([UIFX-146](interface-sound-input.md#uifx-146)).
- At most 2,048 flat particles at once (read; [UIFX-72](interface-sound-input.md#uifx-72)).
- Lightning takes a new shape 12 times a second ([KEEP-134](feel-and-preservation.md#keep-134)). Holograms flicker between two colours ([KEEP-135](feel-and-preservation.md#keep-135)).
- Things fade in over one second, and detail changes cross-fade in two halves ([KEEP-62](feel-and-preservation.md#keep-62)).
- Ground marks, wet surfaces and new weather surfaces exist but are off. They are new looks, so ask first ([UIFX-147](interface-sound-input.md#uifx-147), -149).

---

## 3. Rules

1. **At least as good as the original.** If a piece can't match it, use the classic piece until it can.
2. **Better is welcome** in sharpness, texture size, model detail, distance and smoothness.
3. **Behaviour is 1:1.** Same clicks, keys, order, delays, messages to the server, limits and texts.
4. **Same window names and widget names.** The code finds every part by its path. A renamed part is a broken window.
5. **Same layout and click areas,** in interface units.
6. **No detail lost:** not in resolution, view distance, model detail, shadows or number of effects.
7. **Colours by role,** so that all 30 palettes keep working.
8. **Texts come from the string tables,** never typed into the layout, so that translations keep working.
9. **Both looks must work from the same code.** An HD version adds files or values; it doesn't change what the classic look does.
10. **A new idea is a question, not a default.** Anything that adds a look the original never had is switched off until Akilleez agrees.

### What may never change

The full list is the KEEP report (145 entries). The ones that matter most here:

- Order of window drawing, and see-through things drawn far to near ([KEEP-60](feel-and-preservation.md#keep-60)).
- The fixed groups below water, water, above water ([KEEP-59](feel-and-preservation.md#keep-59)).
- Up to four grounds blended by painted masks, in order ([KEEP-55](feel-and-preservation.md#keep-55)). Don't regroup them.
- Painted day colours, light angles and five-second changes ([KEEP-63](feel-and-preservation.md#keep-63) to -65).
- Terrain shape and plant positions, which must match for every player ([KEEP-50](feel-and-preservation.md#keep-50), -52).
- Brightness curve and blending space ([KEEP-69](feel-and-preservation.md#keep-69)).
- Name ranges, radar ranges, dot order and chat fading ([KEEP-119](feel-and-preservation.md#keep-119), -111, -121).
- Double-click time, key repeat, tooltip delay and sound priority.
- Text and message lengths the server expects.

---

## 4. Recipe

### 4.1 A window

1. **Find the classic file.** Note its window name, every widget name, position, size and command.
2. **Copy it as it is.** Compare the copy with the original by script: no difference yet.
3. **Replace fixed colours with roles.** Keep the old hex value as the fallback.
4. **Use standard styles** for buttons, checkboxes, sliders, scroll bars and close buttons (section 1.4). If the classic window has its own style, keep it.
5. **Set fonts by logical name,** using a size that exists.
6. **Leave art at its original size** until sheets can have a logical size (section 1.5). Prepare sharper art as a separate sheet with the same proportions and the same piece positions, multiplied by one whole number.
7. **Add new rows only at the end of a list,** or where the player expects them. Move the rest by the same amount.
8. **Take motion and sound from the style** or from section 1.7.
9. **Run the checklist** (4.4), then compare pictures of both looks at 1080p and 4K with three palettes: `Destroyer`, `Alpha_Blue` and one very different, such as `Rebel`.

### 4.2 An effect

1. Write down the classic numbers: curves, counts, lifetimes, distances, blend mode, draw order, sound.
2. Keep all of them. Change only textures, model detail and, if asked, the maximum distance.
3. Compare both looks frame by frame at 30 and 60 frames a second, by day, by night and in fog.
4. Check that it works with bloom off.

### 4.3 Worked example: the options window

It exists in both versions: the classic `ui_options.inc` and the HD copy. This is a real comparison (measured by script).

| Aspect | Classic | HD | Lesson |
|---|---|---|---|
| Named parts | 902 | 872 | 59 removed, 29 added |
| Removed | Voice page with its tab and data | none of it left | All 59 belong to voice chat. Nothing else is missing |
| Sizes | | | No shared part changed its size |
| Label font | `bold_11` | `bold_12`, 106 places | Same letters on screen, because 11 falls back to 12 |
| Row positions | | 77 rows moved down 23 or 24, one moved up 23 | Rows shift together, so spacing survives |
| Length of the graphics list | 1,251 | 1,720 | The page scrolls; the window keeps its size |
| New heading | | role `header`, `bold_12`, fallback `#97FFFF` | Right: role plus fallback |
| New checkboxes | | 15, each 481 x 19 with the standard style | Right: they match the old rows |
| New slider | | label 19 high, slider 14 high at 20 | Right |

**What the HD version got wrong, so don't copy it:**

- Its new headings and labels are typed in English inside the layout, against rule 8.
- 11 of the 15 new checkboxes have no tooltip.
- The interface scale slider does nothing, on native or in the browser ([UIFX-154](interface-sound-input.md#uifx-154)).
- Several new checkboxes and the preset list have no effect in the browser ([UIFX-106](interface-sound-input.md#uifx-106), -156, HDNG-44). **Never show a control that does nothing.**

**How to build that section today:** keep the heading, rows and slider as they are; move the texts to the string table; give each row a tooltip that says what it does and whether it needs a restart; and leave out or grey out rows that have no effect.

### 4.4 Checklist a tool can test

"Classic" is the original file; "HD" is the new one.

| # | Test | Passes when |
|---|---|---|
| 1 | Names | Every classic widget path exists in HD, except paths on a written list of agreed removals |
| 2 | Data links | Every path in the window's `CodeData` block leads to a part that exists |
| 3 | Sizes | Size, smallest size and largest size are equal for all shared parts |
| 4 | Order | Shared parts have the same drawing order |
| 5 | Positions | Shared parts are in the same place, or a whole group moved by the same amount |
| 6 | Commands | Every press and key command is equal |
| 7 | Colours | Each new part with a colour also names a role, and the role exists in all 30 palettes |
| 8 | Fonts | Each new part's font size is in the list of section 1.2 |
| 9 | Texts | New visible texts start with `@` and exist in the string table |
| 10 | Tooltips | Every new control has one |
| 11 | Styles | Each style path leads to a style that exists |
| 12 | Fit | The smallest size is at most 960 x 540, or no larger than the classic one |
| 13 | Art | Each new sheet has the same proportions as the classic one and is a whole number of times larger |
| 14 | Effects | Curves, counts, lifetimes and distances equal the classic ones |
| 15 | No dead controls | Changing each control changes a value that the running renderer or game reads |
| 16 | Way back | Switching HD off gives the same picture as before HD was installed |

The HD options window fails tests 9, 10 and 15. It passes test 1 only if the voice page is on the list of agreed removals. The other tests were not all run.

---

## 5. Switching between the looks

### 5.1 What makes up each look today

| Part | Classic | HD |
|---|---|---|
| Start command | no extra settings files | adds `custom.cfg` and `remaster_gfx.cfg` (read, launch scripts) |
| Art | original archives | 28 more: 23 with textures, 5 with models and materials (measured) |
| Interface scale | 1.0 | 2.0 |
| Interface art | original | the same |
| Scene | code defaults | section 2 |

Some loose files in the game folder, including the options window, are used by both. So a clean classic look also needs those files set aside.

### 5.2 What can change while playing

| Part | Native HD | Browser |
|---|---|---|
| Palette | Live (read, `CuiPreferences.cpp:1850-1910`) | Live, same code |
| View, bush and grass distance, detail bias, shadows, fades, particle limit, field of view | Live from the options | Live, same code |
| Sharpness, exposure, shadow lift, saturation, contrast | The code supports it live, but the shipped menu has no sliders for it | The same |
| Colour table strength | As above, if the table is loaded | As above |
| Contact, sun and caster shading | Needs a renderer newer than the installed one | Refused: the setting that enables them is off |
| Water and mirror controls | Not in the shipped menu | Refused: the renderer knows only the first 12 controls and the shadow-map size |
| Screen size and texture limit | Restart | Not offered |
| Interface scale | Restart; it is read when the interface starts | The same |
| Fog strength, sky light, far ground, ground repeat, character texture size | Restart; read once | The same |
| HD textures and models | Restart; the list of archives is made at start | The same |
| "Next-Gen Preset" list and its checkboxes | Written to a file and read at start; largely covered by the scene grade | **Nothing** (HDNG-44, [UIFX-156](interface-sound-input.md#uifx-156)) |
| Interface scale slider | **Nothing** ([UIFX-154](interface-sound-input.md#uifx-154)) | **Nothing** |
| The five quality presets, Economy to Cinematic | Not in the shipped menu | Not in the shipped menu ([UIFX-100](interface-sound-input.md#uifx-100)) |

"Live" and "restart" come from reading the code, not from trying it. After a restart, any value named in a settings file replaces the player's saved choice ([UIFX-155](interface-sound-input.md#uifx-155)).

### 5.3 The smallest set of changes for a real switch

**Step 1: one switch, scene and scale only.** No new art is needed.

1. Add one saved setting for the look, with two values.
2. Keep two lists of values, one per look, and apply them through the functions the options menu already uses. Don't store them as player changes.
3. Turn the values that are read once into values that can be set: fog strength, sky light and ground repeat. Ground pieces that are already built must be rebuilt after a change.
4. Let the interface take a new scale while playing. A full interface reload already exists behind a developer command (read, `SwgCuiCommandParserUI.cpp:685`, `CuiManager.cpp:710`), and it reads the scale again. Public builds leave the command out, and open windows would close (inferred).

**Step 2: interface art.**

5. Give picture sheets a logical size, so that sharper sheets fit the old layouts ([UIFX-14](interface-sound-input.md#uifx-14)).
6. Swap sheets by name. The game already does this when moving between ground and space: `replaceCanvasTexturesByName` reloads one sheet in every place that uses it (read, `SwgCuiHudFactory.cpp:246-250`, `UIManager.cpp:2208`). The same call can swap classic and HD sheets.

**Step 3: world art.**

7. Textures and models need either a restart or both versions available under different names. The simplest honest version: the switch changes everything else at once and says "world art changes after a restart".

**Before any of it:** remove or grey out the controls that do nothing, so that the new switch isn't mistaken for one of them.

**How to prove it works:** record the settings and a picture at a fixed spot, switch to the other look and back, and compare. Both must equal the first recording.

---

## 6. Open choices for Akilleez

| # | Choice | Recommendation |
|---|---|---|
| 1 | Names of the two looks. "Legacy", "Classic" and "Standard" were all suggested | **Classic** and **HD**. "Standard" could mean either one |
| 2 | What does HD mean for windows: sharper classic art, or a new design? | Sharper classic art, same design. A new design would be a third look |
| 3 | Sharper letters, with the same shapes and widths? | Yes, first. It is the softest part of the picture at 4K |
| 4 | Interface scale at each screen size | Screen height divided by 1,080, never below 1. That keeps 2.0 at 4K and gives 1.0 at 1080p. Players can change it |
| 5 | Should the switch work at once, or after a restart? | At once for everything except world textures and models |
| 6 | Which native version is the reference for bushes, shadows, fog and sky light? | The installed HD game: 1,024 m, outline shadows, 9 % and 18 % |
| 7 | Bloom and heat shimmer: off in HD, part of the original look | Compare pictures first. If the original showed them, HD should too |
| 8 | Starting palette in the HD look | Keep `Destroyer`, so that new players see the same colours in both looks |

---

## 7. What this draft doesn't cover

- No screenshots were taken or compared. Colours are the file values, before the brightness curve.
- Special windows, such as gambling, crafting and the space cockpit, have their own styles that aren't listed here.
- Japanese and other fonts aren't covered.
- The checklist is a specification. There is no tool for it yet.

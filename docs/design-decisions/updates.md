# Updates: corrections, numbers and findings

[Back to the overview](README.md). This page is updated after each round of work, newest first. Entries in the area files are corrected in place, and the correction is noted here.

**Read every frame time with its setup.** Unless a line says otherwise, frame times on this page and in the audit come from our **test browser**: no window, forced onto the Vulkan graphics path, no display scaling, low priority, and next to other jobs on a shared computer. That is not desktop Chrome. "Before and after" in the same setup is still useful. The frame rate a player gets has not been measured yet.

## 22 December 2026, round 3

### Status

- Two builds from tonight passed their test groups and the parity check: 176 open parity items, 139 of them visible to players, none added. One more visible gap, the small-plant distance, is known but not yet counted there. Neither build is a download yet.
- **First desktop play test:** Akilleez played one of tonight's builds in desktop Chrome. It felt much faster, but the music played in fast forward and the character seemed to sprint. That is a bug, so the impression does not count as a speed result. No frame times were recorded.
- **Music too fast (open):** Chrome gives its sound thread no usable timer. The game then decides the sound device has stalled and plays the music forward itself, on top of normal playback. Found by reading the code and checking Chrome's sound thread; the fix and its test are in progress.
- **Movement too fast (open):** cause not known yet. The game clock and the walking speed are being measured against real time.
- A frame recorder for normal play is on this branch: add `?perf=1` to the page address. With current builds it records how smoothly the page updates, not the game's own frame rate.

### New findings (test browser)

- 81% of the graphics calls in a recorded frame were redundant. Removing them left every pixel identical. Patches cut the calls from about 270,000 to 59,000 a frame. They are not in either build, because their picture check in the real game is not finished.
- Copying the finished picture back costs about 24 ms a frame.

## 22 December 2026, round 2

### Status

- The seven-area reading pass is finished: 1,054 decisions.
- A new test build passed its test groups and the parity check: 176 open parity items, 139 of them visible to players, 7 closed and none added. It has not been played in a browser yet and is not a download.

### Corrections

| Earlier statement | Correct now | Entry |
| --- | --- | --- |
| Frame times were given as if they applied to a player's Chrome | They describe the test browser only. Some gains may be smaller, or missing, on Chrome's default graphics path | all timings |
| Native also stops small plants at 64 m | The installed HD game should show them to 1,024 m, because its older program lacks the newer limit. The browser stops at 64 m. This is a real gap, found by reading and not yet seen in the game | [GEO-46](world.md#geo-46) |
| Shadows end at 128 m | The installed HD game and the browser are both set to 512 m for full shadows and 256 m for simple ones | [GEO-93](world.md#geo-93) |
| The "Cinematic" preset lowers every distance | In the browser it raises small plants from 64 to 224 m, and lowers the view from 8,192 to 3,072 m and grass from 288 to 160 m. The shipped menu does not list it | [UIFX-100](interface-sound-input.md#uifx-100) |
| The two interface scale settings conflict | They do not. The size is 2.0 on both, and the scale slider does nothing on either | [UIFX-154](interface-sound-input.md#uifx-154) |
| Background loading makes play smoother | True on Rori, mixed in a city. The change is on hold, see below | [LOAD-21](loading-and-memory.md#load-21) |

### What counts as visual parity

The picture must look at least as good as the original, and better still counts. Something is a gap if it looks worse, looks nothing like it did, is missing, or behaves differently. Behaviour stays the same as native.

### New findings

- **Two looks in one client.** The "Next-Gen Preset" list in the game's menu shows and saves a choice, but has no effect on the picture in the browser. The choice between the original and the HD edition is made before the game starts. [UIFX-156](interface-sound-input.md#uifx-156)
- **Design guide, first draft.** The [design guide](design-guide.md) gives the rules, values and steps for building a missing window or effect in the HD look, and the smallest set of changes for a switch while playing. It comes from reading files, not from a running game.
- **The HD look has no interface art of its own.** None of its 28 archives holds a layout, a font or an interface picture. HD windows are the classic ones at twice the size, so letters look soft at 4K. [UIFX-16](interface-sound-input.md#uifx-16)
- **Interface scale at 1080p.** At the HD scale of 2.0, 39 of 164 resizable pages open larger than a 1920 x 1080 screen. [UIFX-154](interface-sound-input.md#uifx-154)
- **Ground borders.** The original developers wrote a softer blend between ground types and left it switched off because it needed more blending. [GEO-143](world.md#geo-143)
- **Animations.** Every second stored joint rotation is dropped when an animation loads. [GEO-159](world.md#geo-159)
- **Identical objects.** On Rori, 747 solid plant and object draws per frame use only 18 combinations of model and material. Grouping neighbours would need about 80 draws, or 18 if they were sorted (estimates). [GEO-80](world.md#geo-80), [PORT-44](browser-port-and-network.md#port-44)

### Numbers: Rori, standing, 4K, test browser

| Measure | Before | After | Status |
| --- | --- | --- | --- |
| Graphics calls per frame, with repeated calls skipped | 272,761 | 61,329 | Counted. Picture check not passed yet |
| Game thread per frame, same change | 104.8 ms | 70.2 ms | Measured, three paired runs |
| Browser graphics process per frame, same change | 46.1 ms | 40.3 ms | Measured, medians. The three patched runs ranged from 37.8 to 43.8 ms |
| Ground drawn in one pass, draws per frame | 4,068 | 2,647 | Counted. 0.3% of pixels differ, by 3 of 255 at most |
| Ground drawn in one pass, graphics card time | 10.35 ms | 9.85 ms | Measured, too small to call a gain |

About 21.6 ms of the graphics process's 40.3 ms is unexplained. Copying the finished picture back is one suspect. [PORT-01](browser-port-and-network.md#port-01)

### Estimated path to 30 frames per second, test browser

Each row includes the rows above it. The savings overlap, so treat the later rows as the hopeful case. 30 frames per second needs both columns under 33 ms.

| After this step | Game thread | Graphics process |
| --- | --- | --- |
| Repeated calls skipped | 70.2 ms, measured | 40.3 ms, measured |
| Picture shown directly | 70.2 ms | unknown |
| Drawing moved to its own thread | about 59 ms | 40.3 ms |
| Ground kept on the card, one pass per tile | about 36 ms | about 33 ms |
| Identical objects drawn together | about 32 ms | about 30 ms |
| Grass movement on the card | about 26 ms | about 30 ms |

45 frames per second has not been shown to be reachable.

### Numbers: walking through a city (Restuss), one run each, test browser

| Background loading | Before | After |
| --- | --- | --- |
| Longest frame while moving | 1,798 ms | 842 ms |
| Unpacking on the game thread while moving | 2,330 ms | 264 ms |
| Time until the scene is ready | 41.6 s | 55.9 s |

26 of 69 models also finished more than 100 ms later. The test used an older build with a weaker file cache, and all file reads were slower in the second run, so this is not yet a fair comparison. Three alternating pairs will follow. [LOAD-21](loading-and-memory.md#load-21)

### In progress

- Measuring each difference between the test browser and desktop Chrome, starting with the graphics path.
- An opt-in frame recorder for normal play that stays on the player's own computer.

# Why the game was built this way, and what still makes sense

A decision-by-decision audit of the Akilleez HD Remaster client, on native x64 and in the browser. 1054 decisions in seven areas, 22 December 2026. This is a first pass and is still being extended.

**On this page:** [Summary](#summary) · [Why things were done this way](#why-things-were-done-this-way) · [What to modernise first](#what-to-modernise-first) · [What must not change](#what-must-not-change) · [Decisions for Akilleez](#decisions-for-akilleez) · [Everything that no longer makes sense](#everything-that-no-longer-makes-sense) · [What was not covered](#what-was-not-covered) · [How to read the full record](#how-to-read-the-full-record)

**Latest:** [corrections, numbers and findings from each round](updates.md) · [Design guide for the HD look, first draft](design-guide.md)

**Full record:** [Feel and preservation baseline](feel-and-preservation.md) · [World: terrain, plants, objects, space](world.md) · [Materials, shaders and render passes](materials-and-rendering.md) · [Engine core, threads and simulation](engine-core.md) · [Loading, files and memory](loading-and-memory.md) · [Interface, sound, effects and input](interface-sound-input.md) · [Browser port, network and movement](browser-port-and-network.md)

## Summary

**The short answer: most of what makes the game look and feel the way it does still makes sense. Most of what is outdated is how the work gets done.** We recorded 1054 design decisions, with the reason for each one where it could be found.

“Partly” usually means the result is right but the method is old: keep what the player sees, and change how it is made.

| Area | Decisions | Yes | Partly | No | Unknown |
| --- | --- | --- | --- | --- | --- |
| [Feel and preservation baseline](feel-and-preservation.md) | 145 | 94 | 39 | 11 | 1 |
| [World: terrain, plants, objects, space](world.md) | 173 | 93 | 48 | 27 | 5 |
| [Materials, shaders and render passes](materials-and-rendering.md) | 141 | 33 | 72 | 33 | 3 |
| [Engine core, threads and simulation](engine-core.md) | 142 | 53 | 46 | 35 | 8 |
| [Loading, files and memory](loading-and-memory.md) | 110 | 50 | 40 | 19 | 1 |
| [Interface, sound, effects and input](interface-sound-input.md) | 159 | 75 | 56 | 22 | 6 |
| [Browser port, network and movement](browser-port-and-network.md) | 184 | 98 | 53 | 30 | 3 |
| Total | 1054 | 496 | 354 | 177 | 27 |

### What we learned

- The layers of the ground are art. Drawing them in separate passes was a limit of old graphics cards. A first test draws every layer in one pass, in the same order, and matches today’s picture almost exactly on one recorded frame. [MAT-02](materials-and-rendering.md#mat-02), [GEO-20](world.md#geo-20), [KEEP-56](feel-and-preservation.md#keep-56)
- Our own browser port causes some of the largest measured costs. It copies Windows habits that are cheap there and slow in a browser. [PORT-01](browser-port-and-network.md#port-01), [PORT-07](browser-port-and-network.md#port-07), [PORT-11](browser-port-and-network.md#port-11), [PORT-39](browser-port-and-network.md#port-39)
- Identical trees and plants are drawn one at a time. They are 1,411 of the 4,063 draws in the frame we counted. [GEO-80](world.md#geo-80), [PORT-44](browser-port-and-network.md#port-44)
- Several effects move by a fixed step per frame. They run slower at a low frame rate and faster at a high one, on native too. [KEEP-76](feel-and-preservation.md#keep-76), [KEEP-01](feel-and-preservation.md#keep-01), [CORE-07](engine-core.md#core-07), [CORE-18](engine-core.md#core-18)
- Some HD settings do not do what they say in the browser. Bushes are set to 1,024 m, but the newer source we build from accepts at most 640 m and falls back to 64 m. The installed native HD program is older and has no such check, so it should show them at 1,024 m. [GEO-46](world.md#geo-46), [UIFX-100](interface-sound-input.md#uifx-100), [UIFX-101](interface-sound-input.md#uifx-101)
- Old size rules act differently at 4K. Characters vanish while still about 20 pixels tall, and stars stay 2 pixels wide. [GEO-100](world.md#geo-100), [GEO-131](world.md#geo-131)

### How far to trust this

- **It is a first pass by all seven auditors.** Several systems were only partly read or not reached. The coverage chapter names them.
- **It comes from reading.** The auditors read source code, settings and game data. They changed nothing and tested almost nothing in a running game.
- **The reasons are often our best reading.** The original authors rarely wrote down why. Many entries say whether a reason was stated, counted from the code, or inferred.
- **Timings are for ranking only.** They come from our test browser, not from desktop Chrome, and nearly all from one still view on Rori at 4K on a shared computer. Towns, crowds, fights and space were not measured. Savings overlap, so they must not be added up.
- **The plant distance still needs a look in the game.** The 1,024 m on native and 64 m in the browser come from reading code and settings. [GEO-46](world.md#geo-46), [UIFX-100](interface-sound-input.md#uifx-100)

### The ground test

The same recorded frame on Rori at 4K. Drawing every layer in one pass changed 0.3% of the pixels, nearly all by one step out of 255, and by three at most. Noon, night, rain and other planets are still to be tested.

## Why things were done this way

| Kind of reason | Decisions | What it means |
| --- | --- | --- |
| **Art** | 106 | Made to look that way |
| **Experience** | 263 | How the game feels or plays |
| **Limit** | 454 | Forced by the computers or tools of the time |
| **Port** | 205 | Added by the browser port or the HD work |
| **Unknown** | 26 | No reason found yet |

Of the 106 art decisions, 1 is judged outdated. Of the 454 decisions forced by old limits, 117 are.

#### Graphics cards could only do a little work per pixel

One shader program could hold 64 arithmetic instructions. One shiny ground layer already used 47 to 52 of them, so each layer became its own pass. The limit is gone; the look it produced should stay. [MAT-02](materials-and-rendering.md#mat-02), [MAT-03](materials-and-rendering.md#mat-03), [GEO-20](world.md#geo-20)

#### Processors and cards were weak at crowds

Characters are bent on the processor, small ones get simpler joints, and tiny ones are not drawn. The likely reason is that cards of the time could hold only a few dozen bones per draw. [GEO-102](world.md#geo-102), [MAT-80](materials-and-rendering.md#mat-80), [CORE-36](engine-core.md#core-36), [CORE-37](engine-core.md#core-37), [GEO-100](world.md#geo-100)

#### Memory and disks were small and slow

Files are packed, loaded one at a time and thrown away as soon as nobody uses them. A fixed list says what to load early, and many HD files are not on it. [LOAD-15](loading-and-memory.md#load-15), [LOAD-20](loading-and-memory.md#load-20), [LOAD-21](loading-and-memory.md#load-21), [LOAD-36](loading-and-memory.md#load-36), [UIFX-13](interface-sound-input.md#uifx-13)

#### Screens were small

Sizes are counted in pixels or as a share of the screen. On a 768-line screen, one percent was 8 pixels. At 4K it is about 22. [GEO-100](world.md#geo-100), [GEO-131](world.md#geo-131), [UIFX-14](interface-sound-input.md#uifx-14), [UIFX-17](interface-sound-input.md#uifx-17)

#### The game was written for about 60 frames a second

Some code moves one step per frame, and some drops the leftover part of a millisecond. The first version of this source capped the game at 60. A community change raised that to 144 in 2016, and nobody adjusted these effects. [KEEP-76](feel-and-preservation.md#keep-76), [KEEP-01](feel-and-preservation.md#keep-01), [CORE-07](engine-core.md#core-07), [CORE-18](engine-core.md#core-18), [UIFX-18](interface-sound-input.md#uifx-18)

#### Networks were slow

Small messages are joined for up to 50 ms, traffic is handled 20 times a second, and lost packets are resent slowly. These choices cost delay, not speed. [PORT-114](browser-port-and-network.md#port-114), [PORT-117](browser-port-and-network.md#port-117), [PORT-124](browser-port-and-network.md#port-124)

#### The server has to agree

Movement checks, packet formats and position rates must match the server. They look old but cannot change on the client alone. [CORE-55](engine-core.md#core-55), [CORE-56](engine-core.md#core-56), [PORT-120](browser-port-and-network.md#port-120), [PORT-130](browser-port-and-network.md#port-130)

#### The world is built from seeds

Terrain, plants and asteroids come from random numbers drawn in an exact order. Faster maths or another order would move the world. [KEEP-50](feel-and-preservation.md#keep-50), [KEEP-51](feel-and-preservation.md#keep-51), [KEEP-52](feel-and-preservation.md#keep-52), [CORE-80](engine-core.md#core-80)

#### We copied Windows into the browser

The port repeats what Direct3D and Windows do: it sets everything again for each draw, asks the card for errors, and copies the finished picture back. That was a safe way to get it right first. It is slow now. [PORT-01](browser-port-and-network.md#port-01), [PORT-07](browser-port-and-network.md#port-07), [PORT-12](browser-port-and-network.md#port-12), [PORT-39](browser-port-and-network.md#port-39)

## What to modernise first

These change how the work is done, not what the player sees. The figures are the auditors’ own, from the Rori view. Several items overlap, so they cannot be added together.

| Change | What we know about the gain | Decisions |
| --- | --- | --- |
| Show the finished picture directly, without copying it back | Reading it back takes about 6 ms on the card. In the lab the wait was 66.6 ms, but the test browser’s own setup added to that. | [PORT-01](browser-port-and-network.md#port-01), [MAT-64](materials-and-rendering.md#mat-64) |
| Send only what changed for each draw | About 270,000 graphics calls per frame, for about 4,060 draws. Roughly 51,000 remain after removing repeats. | [PORT-07](browser-port-and-network.md#port-07), [PORT-08](browser-port-and-network.md#port-08), [PORT-09](browser-port-and-network.md#port-09), [PORT-23](browser-port-and-network.md#port-23), [MAT-88](materials-and-rendering.md#mat-88) |
| Remember which surfaces are water or terrain | Their names are searched as text while drawing: 8.98 ms measured for one search, 15 to 17 ms for all of them in another profile. | [PORT-11](browser-port-and-network.md#port-11), [CORE-73](engine-core.md#core-73) |
| Stop asking the card for errors in normal play | 4.7 ms per frame measured, plus 0.73 ms for reading settings back. | [PORT-39](browser-port-and-network.md#port-39), [PORT-12](browser-port-and-network.md#port-12) |
| Keep the ground on the card instead of copying it each frame | 22.9 ms is the ground lane’s figure for the present cost. It aims for about 3 ms. | [GEO-28](world.md#geo-28), [GEO-29](world.md#geo-29) |
| Draw all ground layers in one pass | 4,068 draws became 2,647 in a replayed frame. The largest pixel difference was 3 of 255. No saving in time is proven yet. | [MAT-02](materials-and-rendering.md#mat-02), [MAT-03](materials-and-rendering.md#mat-03), [KEEP-56](feel-and-preservation.md#keep-56) |
| Skip plants that do not move | 3.35 ms per frame measured for updating them, 2.26 ms for testing each one against the mouse. | [CORE-51](engine-core.md#core-51), [CORE-52](engine-core.md#core-52) |
| Draw identical objects together | Up to about 1,000 fewer draws, by estimate. | [GEO-80](world.md#geo-80), [PORT-44](browser-port-and-network.md#port-44) |
| Move grass movement to the card | Up to most of 9.5 ms per frame. Not measured. | [GEO-61](world.md#geo-61) |
| Load more in the background, a little per frame | 36 rocks finishing together gave one frame of 1,375 ms in a test. More than half of all meshes miss the early-load list. | [LOAD-21](loading-and-memory.md#load-21), [LOAD-24](loading-and-memory.md#load-24), [GEO-13](world.md#geo-13) |
| Lay out names and chat only when they change | Not measured. Most likely to matter in crowds and fights. | [UIFX-28](interface-sound-input.md#uifx-28), [UIFX-29](interface-sound-input.md#uifx-29), [UIFX-45](interface-sound-input.md#uifx-45) |
| Bend characters on the card | Not known. A crowd has to be measured first. | [GEO-102](world.md#geo-102), [MAT-80](materials-and-rendering.md#mat-80) |

## What must not change

These may look old or strange, but the game depends on them.

- **The ground:** up to four layers per tile, their order, their masks and the way each is clamped. [GEO-20](world.md#geo-20), [GEO-36](world.md#geo-36), [MAT-02](materials-and-rendering.md#mat-02), [KEEP-55](feel-and-preservation.md#keep-55)
- **The world’s shape:** terrain rules, seeds, plant positions, and the order of random numbers. [KEEP-50](feel-and-preservation.md#keep-50), [KEEP-51](feel-and-preservation.md#keep-51), [KEEP-52](feel-and-preservation.md#keep-52), [CORE-80](engine-core.md#core-80)
- **Drawing order:** below water, water, above water, then see-through things from far to near. [KEEP-59](feel-and-preservation.md#keep-59), [KEEP-60](feel-and-preservation.md#keep-60)
- **Brightness and blending:** brightness, contrast and gamma come last, and the swapped compare rules stay. [KEEP-69](feel-and-preservation.md#keep-69), [MAT-90](materials-and-rendering.md#mat-90), [PORT-14](browser-port-and-network.md#port-14)
- **The order of work in a frame:** objects first, then cameras. [KEEP-03](feel-and-preservation.md#keep-03), [CORE-01](engine-core.md#core-01)
- **Particles:** the same simple steps, curves and lightning flicker. [KEEP-42](feel-and-preservation.md#keep-42)
- **Animation data:** rotations are packed in a form the art was made in. [CORE-45](engine-core.md#core-45)
- **Interface timing:** 60 steps a second is the right speed. Only the link to the frame rate is in question. [UIFX-18](interface-sound-input.md#uifx-18)
- **Agreement with the server:** movement checks, packet format, clock steps and position rate. [CORE-55](engine-core.md#core-55), [CORE-56](engine-core.md#core-56), [PORT-68](browser-port-and-network.md#port-68), [PORT-120](browser-port-and-network.md#port-120), [PORT-121](browser-port-and-network.md#port-121), [PORT-130](browser-port-and-network.md#port-130)
- **Sound:** the 22,050 Hz mix is how the game sounds. [UIFX-56](interface-sound-input.md#uifx-56), [PORT-96](browser-port-and-network.md#port-96)

## Decisions for Akilleez

Everything here could change how the game looks, sounds or feels, so nothing changes without your answer. The auditors’ overlapping questions are merged. The recommendations are Claude’s.

| # | Question | Recommendation | Decisions |
| --- | --- | --- | --- |
|  | **Timing and feel** |  |  |
| 1 | Should effects that move once per frame follow real time instead? This covers fades, turret zoom, cockpit look, throttle, stopping, weapon trails, item previews, tilting to slopes and the feet of other characters. | **Yes, matched to 60 frames a second.** The original game was capped at 60. Nothing would change at 60. Above 60, most of these would become slower than today. See the table under the questions. | [KEEP-12](feel-and-preservation.md#keep-12), [KEEP-14](feel-and-preservation.md#keep-14), [KEEP-15](feel-and-preservation.md#keep-15), [KEEP-20](feel-and-preservation.md#keep-20), [KEEP-21](feel-and-preservation.md#keep-21), [KEEP-27](feel-and-preservation.md#keep-27), [KEEP-44](feel-and-preservation.md#keep-44), [KEEP-76](feel-and-preservation.md#keep-76), [KEEP-78](feel-and-preservation.md#keep-78), [KEEP-92](feel-and-preservation.md#keep-92), [KEEP-145](feel-and-preservation.md#keep-145), [CORE-30](engine-core.md#core-30), [CORE-31](engine-core.md#core-31), [CORE-34](engine-core.md#core-34), [PORT-135](browser-port-and-network.md#port-135) |
| 2 | *No answer needed.* Delayed effects lose part of every frame: a delay of 0.75 s takes about 1.0 s at 45 fps, and may never end above 60. | **Leave it.** The main effect that uses this is switched off by default. Fix it only if that effect is turned on. | [CORE-07](engine-core.md#core-07) |
| 3 | Should world time stop losing part of every millisecond? The world runs about 4% slow at 60 fps today. | **Keep it until native’s clock is measured.** Changing it alters every movement speed. The browser seems to lose about 1% more on its own; if native does not, that part is our bug to fix. | [KEEP-01](feel-and-preservation.md#keep-01), [CORE-18](engine-core.md#core-18), [CORE-13](engine-core.md#core-13), [PORT-72](browser-port-and-network.md#port-72) |
| 4 | Should mouse sensitivity be fixed? The setting works only for diagonal moves, and slow moves are rounded down. | **Fix the diagonal fault.** Decide on the rounding after trying it. | [UIFX-91](interface-sound-input.md#uifx-91), [UIFX-92](interface-sound-input.md#uifx-92) |
|  | **Distance and detail** |  |  |
| 5 | The browser draws bushes and small plants to 64 m, while the installed native HD should reach 1,024 m. Should the browser match it? | **Yes, once identical plants are drawn together.** 1,024 m has about 250 times as many plant spots as 64 m, so it is too slow today. | [GEO-46](world.md#geo-46) |
| 6 | The top preset cuts the view from 8,192 m to 3,072 m, and the “Defaults” button cuts grass from 288 m to 32 m. Should both use the shipped distances? | **Yes.** The best preset should not make the view shorter. The presets are not in the shipped menu yet, so there is time. | [UIFX-100](interface-sound-input.md#uifx-100), [UIFX-101](interface-sound-input.md#uifx-101) |
| 7 | Should trees and houses appear beyond 512 m? | **Yes, later,** when drawing is cheaper. | [GEO-140](world.md#geo-140) |
| 8 | Should distant characters stay visible longer and bend smoothly? | **Yes, after characters are bent on the card.** | [GEO-100](world.md#geo-100), [GEO-101](world.md#geo-101), [CORE-36](engine-core.md#core-36), [CORE-37](engine-core.md#core-37), [MAT-81](materials-and-rendering.md#mat-81) |
| 9 | Should small plants stay in the same place each time you return? | **Keep as shipped.** It is the original behaviour. | [GEO-48](world.md#geo-48) |
| 10 | Should stars grow with the screen, so they look the same size at 4K as before? | **Yes.** It brings back the original look. | [GEO-131](world.md#geo-131) |
|  | **Light, shadow and picture** |  |  |
| 11 | May all ground layers be drawn in one pass, with nothing regrouped? Every layer, mask and the tile order stay. | **Yes, if the pictures match everywhere.** One frame matches so far. You will see comparisons before it ships. | [MAT-02](materials-and-rendering.md#mat-02), [MAT-03](materials-and-rendering.md#mat-03), [KEEP-56](feel-and-preservation.md#keep-56), [GEO-20](world.md#geo-20) |
| 12 | Which native version is the reference: the installed HD game or our newer test setup? They disagree on shadows, fog strength, sky light, fades, and plant and grass distance. | **The installed HD game,** because it is what players have. The test setup’s sun shadow could be an option later; it could cost up to 2.9 ms per frame. | [MAT-54](materials-and-rendering.md#mat-54), [MAT-37](materials-and-rendering.md#mat-37), [MAT-102](materials-and-rendering.md#mat-102), [MAT-103](materials-and-rendering.md#mat-103), [MAT-121](materials-and-rendering.md#mat-121), [MAT-57](materials-and-rendering.md#mat-57), [MAT-60](materials-and-rendering.md#mat-60), [CORE-132](engine-core.md#core-132), [GEO-93](world.md#geo-93) |
| 13 | Should bloom and heat shimmer be on? Both are original effects and both are off in HD. | **Look at pictures first,** then choose. Both cost time. | [MAT-66](materials-and-rendering.md#mat-66), [MAT-11](materials-and-rendering.md#mat-11), [UIFX-103](interface-sound-input.md#uifx-103) |
| 14 | Should dense models get their missing shadows back? | **Yes,** after listing which models are affected. | [GEO-92](world.md#geo-92) |
| 15 | Should lights beyond the limits show up? | **Count first.** We do not know whether any place goes over 32. | [MAT-41](materials-and-rendering.md#mat-41), [MAT-42](materials-and-rendering.md#mat-42), [GEO-81](world.md#geo-81) |
| 16 | May the underwater part of rocks and plants show through the water’s edge? | **Yes, if a picture check looks right.** Other objects already do this. | [MAT-34](materials-and-rendering.md#mat-34) |
| 17 | Would you like optional picture upgrades: fog and lamp light per pixel, softer leaf edges, less banding in the sky? | **Not by default.** They could be options later. | [MAT-05](materials-and-rendering.md#mat-05), [MAT-22](materials-and-rendering.md#mat-22), [MAT-35](materials-and-rendering.md#mat-35), [MAT-43](materials-and-rendering.md#mat-43), [MAT-44](materials-and-rendering.md#mat-44), [MAT-52](materials-and-rendering.md#mat-52), [MAT-68](materials-and-rendering.md#mat-68) |
| 18 | Should two odd original behaviours stay: fog added twice on four see-through effects, and shine over cut-out holes? | **Keep both.** | [MAT-08](materials-and-rendering.md#mat-08), [MAT-09](materials-and-rendering.md#mat-09) |
| 19 | Do you see far surfaces flicker on native? | **Only study it if you do.** | [GEO-138](world.md#geo-138) |
|  | **Loading** |  |  |
| 20 | May finished objects appear a few frames later, with the nearest first, so play is smoother? | **Yes, during play only.** Loading screens would still load everything at once. | [LOAD-24](loading-and-memory.md#load-24), [LOAD-25](loading-and-memory.md#load-25), [LOAD-65](loading-and-memory.md#load-65), [CORE-05](engine-core.md#core-05), [CORE-84](engine-core.md#core-84), [KEEP-48](feel-and-preservation.md#keep-48), [LOAD-21](loading-and-memory.md#load-21), [PORT-139](browser-port-and-network.md#port-139) |
| 21 | Should the loading bar move more evenly? | **Yes.** Screens, tips and their order stay the same. | [LOAD-32](loading-and-memory.md#load-32) |
|  | **Interface** |  |  |
| 22 | Should names and speech bubbles grow with the interface at 4K? Should fonts and art be redrawn sharper? | **Yes to larger names.** Redrawn fonts or art would be a separate project. | [UIFX-14](interface-sound-input.md#uifx-14), [UIFX-16](interface-sound-input.md#uifx-16), [UIFX-17](interface-sound-input.md#uifx-17), [UIFX-23](interface-sound-input.md#uifx-23) |
| 23 | Should the radar be finer, and show new creatures sooner? | **Finer picture, yes. Sooner, no,** because it changes what players know in a fight. | [UIFX-34](interface-sound-input.md#uifx-34), [UIFX-37](interface-sound-input.md#uifx-37) |
| 24 | Should chat keep more than 1,000 lines? | **Not until adding a line is cheap.** | [UIFX-44](interface-sound-input.md#uifx-44) |
| 25 | Should menus use the system’s own pointer with the game’s picture? | **Yes.** The pointer would follow the hand at once. | [UIFX-95](interface-sound-input.md#uifx-95), [PORT-43](browser-port-and-network.md#port-43) |
| 26 | Should options that do nothing in the browser be greyed out? | **Yes.** | [UIFX-106](interface-sound-input.md#uifx-106), [UIFX-156](interface-sound-input.md#uifx-156) |
|  | **Effects and sound** |  |  |
| 27 | Should big fights show more than 2,048 particles, and smoke beyond 200 m? | **Yes, once particles are cheaper to draw.** | [UIFX-72](interface-sound-input.md#uifx-72), [UIFX-73](interface-sound-input.md#uifx-73), [UIFX-83](interface-sound-input.md#uifx-83), [UIFX-87](interface-sound-input.md#uifx-87) |
| 28 | Should 64 sounds play at once instead of 32? | **Yes.** The game already offers it. | [UIFX-49](interface-sound-input.md#uifx-49), [UIFX-52](interface-sound-input.md#uifx-52) |
| 29 | Which speaker setup should new players get? Today it is 5.1. | **Follow the player’s system,** or use stereo. | [UIFX-65](interface-sound-input.md#uifx-65) |
| 30 | Was silent water the original experience? | **You may know this better than the code does.** No reason was found. | [UIFX-67](interface-sound-input.md#uifx-67) |
| 31 | Do you want an optional brighter sound mix? | **Not now.** Keep 22,050 Hz as the default. | [UIFX-56](interface-sound-input.md#uifx-56), [PORT-96](browser-port-and-network.md#port-96) |
|  | **Network and tools** |  |  |
| 32 | Should the browser handle network traffic every frame instead of 20 times a second? | **Test it on our own server first.** It could react up to 50 ms sooner each way. | [CORE-04](engine-core.md#core-04), [PORT-124](browser-port-and-network.md#port-124), [PORT-123](browser-port-and-network.md#port-123) |
| 33 | Should small messages leave sooner, and lost ones be resent sooner? | **Test on our own server first.** The server would get more, smaller packets. | [PORT-114](browser-port-and-network.md#port-114), [PORT-117](browser-port-and-network.md#port-117), [PORT-126](browser-port-and-network.md#port-126) |
| 34 | Should debug text stay in the player’s browser console? | **Only behind a switch.** | [PORT-93](browser-port-and-network.md#port-93) |
| 35 | May music and movies decode with faster code, if the difference is tiny? | **Yes, with a set tolerance.** | [PORT-99](browser-port-and-network.md#port-99) |
|  | **Added later** |  |  |
| 36 | Should buildings and props unload once you are far away? The code meant to do this, but its distance is always 0, so they stay until you leave the planet, on native too. | **Confirm it with a 2 km walk first.** Then unload well beyond the distance where they can be seen, so nothing visibly disappears. | [CORE-123](engine-core.md#core-123), [GEO-142](world.md#geo-142) |
| 37 | Would you like to see softer borders between ground types? The original developers wrote them and called them better looking, but switched them off because of the cost. | **Keep the shipped borders.** Look at a test picture before deciding on an option. | [GEO-143](world.md#geo-143) |
| 38 | Would you like to see the full animations? The game drops every second stored joint position when it loads them. | **Yes, side by side first.** The full motion is original art that is already in the files. | [GEO-159](world.md#geo-159) |
| 39 | Should the interface scale slider work? It does nothing today, on native either. | **Yes.** A slider that does nothing is a fault. Keep today’s size as the starting point. | [UIFX-154](interface-sound-input.md#uifx-154) |
| 40 | Are ground marks and wet surfaces wanted? Both are new looks, and both are off. | **Leave them off.** They are not part of the original look. | [UIFX-147](interface-sound-input.md#uifx-147), [UIFX-149](interface-sound-input.md#uifx-149) |

#### What question 1 means in numbers

Today’s speed at three steady frame rates. Following time at 60 would give the “60” column at every rate. These are calculated from the code, not timed in the game.

| Effect | Measure | 30 fps | 60 fps | 144 fps | Decision |
| --- | --- | --- | --- | --- | --- |
| Mouse turn start-up | ms to half | 92 | 46 | 19.15 | [KEEP-12](feel-and-preservation.md#keep-12) |
| Turret zoom | ms to half | 219 | 110 | 46 | [KEEP-14](feel-and-preservation.md#keep-14) |
| Cockpit look, full stick | rad/s | 3.00 | 6.00 | 14.40 | [KEEP-15](feel-and-preservation.md#keep-15) |
| Creature stopping | ms to half speed | 80 | 40 | 16.73 | [KEEP-20](feel-and-preservation.md#keep-20) |
| Walk cycle of others | ms to half | 1144 | 572 | 238 | [KEEP-21](feel-and-preservation.md#keep-21) |
| Held throttle, empty to full | s after the 0.2 s delay | 2.00 | 1.38 | 0.85 | [KEEP-27](feel-and-preservation.md#keep-27) |
| Weapon trail ending | ms to half speed | 80 | 40 | 16.73 | [KEEP-44](feel-and-preservation.md#keep-44) |
| Interface slide or fade meant for 0.5 s | s | 1.00 | 0.50 | 0.50 | [KEEP-76](feel-and-preservation.md#keep-76) |
| Item preview spin, 50 down to 5 | s | 0.73 | 0.37 | 0.15 | [KEEP-78](feel-and-preservation.md#keep-78) |
| Placement view pan | m/s | 60 | 120 | 288 | [KEEP-145](feel-and-preservation.md#keep-145) |
| Body tilt to a slope | ms to half | 80 | 40 | 16.73 | [KEEP-92](feel-and-preservation.md#keep-92) |

#### Smaller points

These entries also mention a choice for you. My recommendation is to leave all of them as they are for now.

- [KEEP-35](feel-and-preservation.md#keep-35) Unseen characters stop choosing new animations after 30 frames
- [KEEP-40](feel-and-preservation.md#keep-40) Thrown sword is tested once per frame
- [KEEP-143](feel-and-preservation.md#keep-143) At most 16 to 64 sounds, best first
- [GEO-15](world.md#geo-15) At most five detail steps when the world starts
- [GEO-62](world.md#geo-62) Grass sorted back to front in 10 rings
- [GEO-128](world.md#geo-128) Fog adapts to the view distance
- [MAT-26](materials-and-rendering.md#mat-26) HDR and shader 3 post effects can never switch on
- [MAT-70](materials-and-rendering.md#mat-70) Mouse cursor: card-drawn by default, drawn by the game in HD
- [MAT-106](materials-and-rendering.md#mat-106) Sky banding from eight-bit gradients
- [MAT-107](materials-and-rendering.md#mat-107) Cloud sheet border hidden by a replacement program in HD
- [MAT-117](materials-and-rendering.md#mat-117) One flat dark layer over all shadowed pixels
- [MAT-122](materials-and-rendering.md#mat-122) Four savings for that shadow map exist but are off
- [MAT-123](materials-and-rendering.md#mat-123) The two HD sets use different shadow systems
- [MAT-125](materials-and-rendering.md#mat-125) Lighting worked out per corner in most programs
- [MAT-126](materials-and-rendering.md#mat-126) Fog worked out per corner by 201 programs
- [MAT-138](materials-and-rendering.md#mat-138) Contact shading reads depth 34 times per pixel
- [MAT-141](materials-and-rendering.md#mat-141) Newer shadow, shading, sky and reflection code is present but off
- [CORE-57](engine-core.md#core-57) Test against walls in the next room left out as too costly
- [CORE-102](engine-core.md#core-102) Mouse flying: the cursor is a stick, with a dead zone of 4 pixels
- [CORE-103](engine-core.md#core-103) Held throttle key moves the throttle once per frame
- [CORE-107](engine-core.md#core-107) Lean, pitch and hover height follow by a share of the gap each frame
- [LOAD-06](loading-and-memory.md#load-06) Nearly every member is zlib-packed
- [LOAD-50](loading-and-memory.md#load-50) Sound samples cached by reference count
- [UIFX-27](interface-sound-input.md#uifx-27) Name size shrinks with distance and picks the nearest font
- [UIFX-40](interface-sound-input.md#uifx-40) Planet maps are drawn for a 512-pixel picture
- [UIFX-148](interface-sound-input.md#uifx-148) Ground marks are chosen by words in the effect name
- [PORT-115](browser-port-and-network.md#port-115) Client settings that never reach the library

## Everything that no longer makes sense

All 177 decisions with the verdict “No”. Effort is S (small), M (medium) or L (large), where the auditor gave one. “No” does not always mean work: some of these are already switched off or have no effect today.

#### Feel and preservation baseline (11)

| ID | Decision | Better way, or what to do | Effort |
| --- | --- | --- | --- |
| [KEEP-14](feel-and-preservation.md#keep-14) | Turret zoom moves 10% per frame | follow real time; see Question 1 in “Decisions for Akilleez” | S |
| [KEEP-15](feel-and-preservation.md#keep-15) | Cockpit look from a joystick adds a fixed amount per frame | follow real time; see Question 1 in “Decisions for Akilleez” | S |
| [KEEP-145](feel-and-preservation.md#keep-145) | Structure placement view pans 2 m per frame | follow real time; see Question 1 in “Decisions for Akilleez” | S |
| [KEEP-94](feel-and-preservation.md#keep-94) | Collision maths precision was raised only on 32-bit | keep as it is on 64-bit. |
| [KEEP-27](feel-and-preservation.md#keep-27) | Held throttle key moves the throttle each frame | follow real time; see Question 1 in “Decisions for Akilleez” | S |
| [KEEP-36](feel-and-preservation.md#keep-36) | Character meshes kept for a number of frames | time-based keep | S |
| [KEEP-45](feel-and-preservation.md#keep-45) | Impossible facing test in particles | keep. |
| [KEEP-56](feel-and-preservation.md#keep-56) | Four-ground tiles drawn in passes | one pass with all layers | M |
| [KEEP-133](feel-and-preservation.md#keep-133) | Finest terrain settings were tied to memory | keep the 64-bit branch. |
| [KEEP-144](feel-and-preservation.md#keep-144) | Delayed calls count whole sixtieths and drop the rest | carry the remainder |
| [KEEP-76](feel-and-preservation.md#keep-76) | Slides and fades move one step per frame, never more | follow real time; see Question 1 in “Decisions for Akilleez” | S |

#### World: terrain, plants, objects, space (27)

| ID | Decision | Better way, or what to do | Effort |
| --- | --- | --- | --- |
| [GEO-03](world.md#geo-03) | Slider limits chosen by memory size | Keep as is. The old table is dead code in 64-bit builds. |
| [GEO-09](world.md#geo-09) | Unneeded chunks are freed at once | Least-recently-used pool with a size limit; drop entries when a building or player city changes the ground there. | M |
| [GEO-12](world.md#geo-12) | One thread builds the ground | Modernise after the audit in the generation section: two or three workers, each with its own scratch buffer. | M |
| [GEO-13](world.md#geo-13) | All finished chunks are added in one frame | Modernise: insert complete groups of four until a small time budget is spent, nearest first. | S |
| [GEO-18](world.md#geo-18) | Bumpy and shiny ground gated by video memory | Keep as harmless. |
| [GEO-22](world.md#geo-22) | Lower layers used only the first picture | Keep the HD choice. |
| [GEO-28](world.md#geo-28) | Whole ground copied to the card each frame | Modernise as PERF-TERRAIN already does: tiles stay in fixed buffers on the card. | L |
| [GEO-29](world.md#geo-29) | Two processor tests per tile | Modernise with the fixed buffers above, testing whole chunks only. | M |
| [GEO-34](world.md#geo-34) | Blended shader list only grows | Modernise: a hash map keyed by the layers and masks. Leave the clean-up off. | S |
| [GEO-46](world.md#geo-46) | Bushes and small plants stop at 64 m although HD asks for 1,024 m | Ask Akilleez which distance was meant. Changing it changes the look, so it is not a silent fix. |
| [GEO-49](world.md#geo-49) | Every plant spot checked whenever the player moves | Modernise: keep spots in grid cells and only visit cells crossed by the circle's edge. Same spots, same order of random numbers. | M |
| [GEO-55](world.md#geo-55) | All bush spots updated every frame, even empty ones | Modernise: only update filled spots inside the fade band or whose state changed. | S |
| [GEO-60](world.md#geo-60) | Grass is drawn as cards in batches of 500 | Modernise, low priority: larger groups in the same order. | S |
| [GEO-61](world.md#geo-61) | Every grass card recomputed on the processor every frame | Modernise: move sway, facing and fade to the vertex program, keeping sorting on the processor. | L |
| [GEO-72](world.md#geo-72) | List of drawn objects rebuilt as a sorted tree every frame | Modernise: store the last drawn frame number on each object, or use a flat hash list. | S |
| [GEO-80](world.md#geo-80) | One draw per part of each object | Modernise: add the browser function and enable it for solid, non-fading, equal pieces. | M |
| [GEO-92](world.md#geo-92) | Dense models silently cast no shadow | Ask Akilleez, after listing which shipped models go over the limit. | M |
| [GEO-96](world.md#geo-96) | Slow edge search when a caster is first built | Modernise: use a hash table and keep the same order of results. | S |
| [GEO-154](world.md#geo-154) | Two ways to draw a shadow volume | The one-sided path can be dropped from the browser build. Little gain beyond simpler code. | S |
| [GEO-98](world.md#geo-98) | Crowd limiter, switched off by the shipped settings | Keep off. Make crowds cheap another way (next entries). |
| [GEO-100](world.md#geo-100) | Very small characters not drawn | Ask Akilleez. It is a visible gain and costs time. |
| [GEO-102](world.md#geo-102) | Characters bent on the processor | Modernise: bend on the graphics card, keep the processor version for shadows, collision and tests. | L |
| [GEO-107](world.md#geo-107) | Group drawing of far characters switched off by default | Keep off. It lowers the picture. |
| [GEO-159](world.md#geo-159) | Every second turn position of an animation is thrown away at load | Ask Akilleez, then offer a side-by-side test. This is original art that the client discards. | S |
| [GEO-124](world.md#geo-124) | Old water reflection map code left unused | Keep as is. Dead code, no gain in touching it. |
| [GEO-130](world.md#geo-130) | Stars copied to the card every frame | Modernise: put all stars in one fixed buffer. | S |
| [GEO-131](world.md#geo-131) | Stars are 2 pixels wide at any resolution | Ask Akilleez. It is an accuracy gain, but a visible change. | S |

#### Materials, shaders and render passes (33)

| ID | Decision | Better way, or what to do | Effort |
| --- | --- | --- | --- |
| [MAT-02](materials-and-rendering.md#mat-02) | Each shiny ground layer is its own draw (2, 3 or 4 passes) | One draw that computes the same layers in the same order and adds them. 4 colour + 4 normal + 4 auxiliary + 3 mask textures = 15 of 16 samplers. | M |
| [MAT-03](materials-and-rendering.md#mat-03) | Two-ground matte blend is one pass, three-ground matte blend is two | Same single draw as above. | M |
| [MAT-06](materials-and-rendering.md#mat-06) | Bloom mask drawn as an extra pass | Skip a draw when it writes only alpha, writes no depth or stencil, and the target has no alpha channel or bloom is off. | S |
| [MAT-13](materials-and-rendering.md#mat-13) | Old test and unused multi-pass effects | Leave in the archives; nothing loads them in the recorded scenes. | S |
| [MAT-17](materials-and-rendering.md#mat-17) | Several values packed into the fourth slot of colour constants | Separate constants, or a uniform block. | M |
| [MAT-19](materials-and-rendering.md#mat-19) | Curved guess instead of a square root in shader 1.4 normals | Exact root. | S |
| [MAT-26](materials-and-rendering.md#mat-26) | HDR and shader 3 post effects can never switch on | Ask for the card feature, or remove the branch. | S |
| [MAT-27](materials-and-rendering.md#mat-27) | Old card and driver workarounds | Delete in the browser build. | S |
| [MAT-28](materials-and-rendering.md#mat-28) | Bumps, post effects and heat switched off below 260 MB memory or 40/100 MB video memory | Always on. | S |
| [MAT-29](materials-and-rendering.md#mat-29) | Shadow volumes switched off for good below 375 MB | Remove the limit. | S |
| [MAT-34](materials-and-rendering.md#mat-34) | Planted trees and rocks are drawn as "fading" even when fully solid | When opacity is exactly 1, use the solid phase as other objects do. | S |
| [MAT-64](materials-and-rendering.md#mat-64) | Finished frame is read back and painted on a second canvas | Direct presentation from the worker. | M |
| [MAT-67](materials-and-rendering.md#mat-67) | Anti-aliasing requested natively, off in the browser | A multisampled target, 4 samples. | M |
| [MAT-72](materials-and-rendering.md#mat-72) | Baked texture is read back to memory and uploaded again | Draw straight into the final texture. | M |
| [MAT-74](materials-and-rendering.md#mat-74) | No mip levels for cube maps on one old card | Remove. | S |
| [MAT-80](materials-and-rendering.md#mat-80) | Characters are bent on the processor, not on the card | Bones in a texture or uniform buffer, bend in the vertex program. | L |
| [MAT-82](materials-and-rendering.md#mat-82) | Crowd limits: every second frame after 10 people, stiff after 5 | Stay off. | S |
| [MAT-85](materials-and-rendering.md#mat-85) | Browser checks every triangle number on every draw | Remember the answer per buffer range; it changes only when the buffer changes. | S |
| [MAT-86](materials-and-rendering.md#mat-86) | Browser sends every constant on every draw | Send only what changed; set sampler slots once at link. | S |
| [MAT-87](materials-and-rendering.md#mat-87) | Program found by walking a list | Keep the pointer in the material pair. | S |
| [MAT-88](materials-and-rendering.md#mat-88) | Unused vertex inputs reset for every draw | One vertex array object per layout. | M |
| [MAT-89](materials-and-rendering.md#mat-89) | Alpha test emulated in every browser program | Second program form without the test. | S |
| [MAT-92](materials-and-rendering.md#mat-92) | Small-object limit in the visibility test: has no effect in a release build | Leave off. Remove the two settings so they do not mislead. | S |
| [MAT-96](materials-and-rendering.md#mat-96) | Dyed materials are asked for changes every frame | Sleep until a colour changes. | S |
| [MAT-100](materials-and-rendering.md#mat-100) | Recolouring of material light values is never used | Leave out of new code. | S |
| [MAT-104](materials-and-rendering.md#mat-104) | Sky-and-ground light folded into two plain lights on old cards | Remove the branch. | S |
| [MAT-113](materials-and-rendering.md#mat-113) | Sky picture for water reflections: building it was switched off | The HD river mirror covers rivers; other water uses the authored picture. | M |
| [MAT-116](materials-and-rendering.md#mat-116) | Shadow volumes refused under 375 MB of memory | Remove the test. | S |
| [MAT-119](materials-and-rendering.md#mat-119) | Very large shadow outlines lose their first part | Use a pointer. | S |
| [MAT-121](materials-and-rendering.md#mat-121) | HD sun shadow map is drawn on the processor | Draw the tile on the card with the same light view. | L |
| [MAT-130](materials-and-rendering.md#mat-130) | No smoothing of edges in a window | Draw to a multisampled target, then resolve. | M |
| [MAT-132](materials-and-rendering.md#mat-132) | Processor fallback for vertex programs | Leave. | S |
| [MAT-140](materials-and-rendering.md#mat-140) | State is read back from WebGL before each full-screen step | Restore from the values the backend already remembers. | S |

#### Engine core, threads and simulation (35)

| ID | Decision | Better way, or what to do | Effort |
| --- | --- | --- | --- |
| [CORE-05](engine-core.md#core-05) | Incoming messages may use up to 100 ms of one frame | A budget of a few ms per frame with a queue-size safety valve (that valve already exists) | S |
| [CORE-07](engine-core.md#core-07) | Game scheduler throws away part of every frame | Accumulate time as a real number | S |
| [CORE-10](engine-core.md#core-10) | Diagnostic traces switched on in the shipped HD settings | sceneGradeTrace=0, riverTrace=0 | S |
| [CORE-11](engine-core.md#core-11) | One text line written from GroundScene::draw in every frame | A profiling build without the log | S |
| [CORE-12](engine-core.md#core-12) | nextgen.cfg checked for changes twice a second | Drop the watcher | S |
| [CORE-13](engine-core.md#core-13) | A thread re-measures the clock speed once a second | Use the fixed frequency the system reports | S |
| [CORE-18](engine-core.md#core-18) | Object time counted in whole milliseconds and the rest dropped | Finer ticks, or carry the dropped fraction | S |
| [CORE-19](engine-core.md#core-19) | Object checks left in release builds | Debug builds only | S |
| [CORE-24](engine-core.md#core-24) | Property search counts every lookup in release | Compile out | S |
| [CORE-31](engine-core.md#core-31) | Remote creature speed smoothed by a fixed share per frame | factor = base ^ (elapsed \* reference fps) | S |
| [CORE-36](engine-core.md#core-36) | Characters smaller than a quarter of the screen use one bone per vertex | Soft skinning at all sizes, or on the graphics card | S |
| [CORE-38](engine-core.md#core-38) | Crowd manager: only 2.5 full-detail characters, simpler skinning from the 5th, half-rate from the 10th | Keep it off. | S |
| [CORE-42](engine-core.md#core-42) | Run-time test for SSE before using fast skinning | Always the SSE path | S |
| [CORE-51](engine-core.md#core-51) | Every static plant is updated every frame | Keep a list of plants that are fading or loading; skip the rest | S |
| [CORE-52](engine-core.md#core-52) | Mouse pick tests every plant in a straight list each frame | Walk the plant grid along the ray | S |
| [CORE-57](engine-core.md#core-57) | Test against walls in the next room left out as too costly | Re-enable | S |
| [CORE-58](engine-core.md#core-58) | A full text report of collision work built every frame | Move the call into the 100 ms branch | S |
| [CORE-59](engine-core.md#core-59) | x87 set to 64-bit precision around collision | Keep; dead in our builds. | S |
| [CORE-73](engine-core.md#core-73) | Water and world names searched as text while drawing | Remember the answer per shader | S |
| [CORE-74](engine-core.md#core-74) | Vertex-format lookup behind a lock for every terrain piece | Cache per terrain sorter or a lock-free table | S |
| [CORE-82](engine-core.md#core-82) | Processor precision reset every frame | Keep; costs nothing. | S |
| [CORE-87](engine-core.md#core-87) | Unused thread tools: blocking queue, write-once and others | A small new job pool with tests | S |
| [CORE-88](engine-core.md#core-88) | Thread priorities (clock thread highest) | Goes away with the clock change. | S |
| [CORE-90](engine-core.md#core-90) | C asserts still active in third-party and STL code | Define NDEBUG | S |
| [CORE-99](engine-core.md#core-99) | Room name turned into a number again every frame indoors | Compute when the room changes | S |
| [CORE-100](engine-core.md#core-100) | Test code left in the attack key | Remove the variable | S |
| [CORE-103](engine-core.md#core-103) | Held throttle key moves the throttle once per frame | Add per second, set to match one chosen frame rate | S |
| [CORE-111](engine-core.md#core-111) | Faces run the full body movement code | Skip the locomotion part for face skeletons | S |
| [CORE-117](engine-core.md#core-117) | Names looked up while a character is built | Look the names up at load | M |
| [CORE-123](engine-core.md#core-123) | Objects from the world file are never unloaded as you walk away | Work out the distance, or drop the delete list on purpose | S |
| [CORE-124](engine-core.md#core-124) | After that, the whole world list is searched and sorted every frame | Do not count skipped deletes as waiting work | S |
| [CORE-125](engine-core.md#core-125) | Event objects are added to their list again every frame while in range | Test before adding | S |
| [CORE-132](engine-core.md#core-132) | The sun shadow tile looks through every object, every frame | Use the sphere tree, keep list order; upload only when the tile changed | M |
| [CORE-141](engine-core.md#core-141) | Ids of all drawn objects put in a sorted list every frame | A frame number per object | S |
| [CORE-142](engine-core.md#core-142) | Every slider and scroll bar is called every frame, used or not | Join the clock list when needed | M |

#### Loading, files and memory (19)

| ID | Decision | Better way, or what to do | Effort |
| --- | --- | --- | --- |
| [LOAD-02](loading-and-memory.md#load-02) | Linear walk through every archive for each name | One merged name table built at startup, holding the winning node; keep loose-file checks live | M |
| [LOAD-09](loading-and-memory.md#load-09) | Lazy inflate on first read | Inflate on the loader thread | M |
| [LOAD-12](loading-and-memory.md#load-12) | Preloaded files are kept packed | Keep them unpacked, or unpacked for small files only | S |
| [LOAD-15](loading-and-memory.md#load-15) | One file thread, one read at a time | Several outstanding reads for data; keep one ordered lane for audio | M |
| [LOAD-20](loading-and-memory.md#load-20) | Fixed list of what to load in advance | Read names from the unpacked mesh and shader | M |
| [LOAD-21](loading-and-memory.md#load-21) | Meshes missing from the list load on the game thread | In add(), create a one-file record for an unlisted existing mesh so the same path handles it; or rebuild the list | S |
| [LOAD-22](loading-and-memory.md#load-22) | HD textures and shaders missing from the list | PERF-STREAM name reading | M |
| [LOAD-24](loading-and-memory.md#load-24) | No limit on finished loads per frame | A time budget per frame while playing; keep unlimited on the loading screen | S |
| [LOAD-36](loading-and-memory.md#load-36) | Textures deleted the moment nobody uses them | Keep recently used textures up to a byte budget, freeing the oldest | M |
| [LOAD-37](loading-and-memory.md#load-37) | Texture lock held during loading | Mark the entry as loading, release the lock, then load | M |
| [LOAD-40](loading-and-memory.md#load-40) | Cube maps lose sizes on one old card | Remove | S |
| [LOAD-43](loading-and-memory.md#load-43) | Shader and effect lists hold a lock while reading files | Same fix as the texture list | M |
| [LOAD-104](loading-and-memory.md#load-104) | Shader programs skipped on very old cards | Remove the test | S |
| [LOAD-48](loading-and-memory.md#load-48) | Skinned mesh parts freed after a frame count | Count seconds | S |
| [LOAD-52](loading-and-memory.md#load-52) | Fewer sound variants on small PCs | Remove the gate | S |
| [LOAD-53](loading-and-memory.md#load-53) | Other low-memory switches | Remove once a check proves none triggers | S |
| [LOAD-70](loading-and-memory.md#load-70) | Every archive miss is a blocking local web request | Whole-member requests, several in flight, and stored archives | M |
| [LOAD-72](loading-and-memory.md#load-72) | Archives not stored in the browser by default | Finish it: store the archives a planet needs | L |
| [LOAD-81](loading-and-memory.md#load-81) | Mesh list lock held while reading a file | Same fix as the texture list | M |

#### Interface, sound, effects and input (22)

| ID | Decision | Better way, or what to do | Effort |
| --- | --- | --- | --- |
| [UIFX-03](interface-sound-input.md#uifx-03) | Line and triangle batches stop at 500 corners | Rely on the capacity test | S |
| [UIFX-06](interface-sound-input.md#uifx-06) | Each connected line strip creates its own buffer and draw | Expand to pairs in the normal batch | S |
| [UIFX-13](interface-sound-input.md#uifx-13) | Unused interface textures are dropped after 10 seconds | Longer timeout with a memory cap | S |
| [UIFX-22](interface-sound-input.md#uifx-22) | Colour array half as long as it should be for plain white lines | numLines \* 2 | S |
| [UIFX-115](interface-sound-input.md#uifx-115) | Trees draw the text of every open row, visible or not | Start and end the loop at the scroll position | S |
| [UIFX-129](interface-sound-input.md#uifx-129) | The capacity text of a bag is rewritten every frame | Remember the last numbers | S |
| [UIFX-28](interface-sound-input.md#uifx-28) | All names share one text object, so each is laid out again every frame | Small cache keyed by text, style, image | S |
| [UIFX-45](interface-sound-input.md#uifx-45) | Adding one chat line re-measures the whole tab | Store lines with their heights | M |
| [UIFX-116](interface-sound-input.md#uifx-116) | Lists draw the text of every row, visible or not | Limit the loop to visible rows | S |
| [UIFX-59](interface-sound-input.md#uifx-59) | Large 2D sounds count as streams, but the browser reads them whole | Background read, one shared copy | M |
| [UIFX-68](interface-sound-input.md#uifx-68) | Music manager reads settings by name every frame | Store at start | S |
| [UIFX-74](interface-sound-input.md#uifx-74) | Particles are sorted by comparing every pair | std::sort with a rule for equal depths | S |
| [UIFX-148](interface-sound-input.md#uifx-148) | Ground marks are chosen by words in the effect name | Improve only if Akilleez wants the feature on. |
| [UIFX-91](interface-sound-input.md#uifx-91) | Sensitivity works only for diagonal pointer moves | Use "or" | S |
| [UIFX-98](interface-sound-input.md#uifx-98) | The page measures its position on every mouse move | Reuse the tracked rectangle | S |
| [UIFX-99](interface-sound-input.md#uifx-99) | Force feedback and the keyboard display are dead ends | Keep as is. |
| [UIFX-100](interface-sound-input.md#uifx-100) | Quality presets lower the shipped view distance | 8,192 m as the top view value; bush and grass values as Akilleez decides | S |
| [UIFX-101](interface-sound-input.md#uifx-101) | "Defaults" for plants ignores the shipped distances | Same top value | S |
| [UIFX-104](interface-sound-input.md#uifx-104) | Low-memory choices for characters, models and textures | Keep. The preload itself belongs to the LOAD area. |
| [UIFX-106](interface-sound-input.md#uifx-106) | Several new checkboxes do nothing in the browser | Ask the renderer what it supports | S |
| [UIFX-154](interface-sound-input.md#uifx-154) | The interface scale slider does nothing | Set the factor the interface already uses | S |
| [UIFX-156](interface-sound-input.md#uifx-156) | A second preset list in the shipped menu asks for effects, not detail | Handle with the checkboxes that do nothing. |

#### Browser port, network and movement (30)

| ID | Decision | Better way, or what to do | Effort |
| --- | --- | --- | --- |
| [PORT-01](browser-port-and-network.md#port-01) | Copy the finished picture back from the graphics card, send it to the page, and draw it there with a 2D canvas | PERF-LOOP: let the loop give control back once per frame (swg\_frame\_yield) and show the WebGL canvas directly (patch 03-direct-present). | M |
| [PORT-03](browser-port-and-network.md#port-03) | Flush the graphics queue and ask for errors at the end of every frame | No error query in a shipping frame; keep it behind a debug switch. | S |
| [PORT-07](browser-port-and-network.md#port-07) | Set the whole graphics state again for every draw: about 270,000 WebGL calls for 4,062 draws | PERF-CPU patches 02, 04 and 07: remember the current state, send changes only, one vertex array object per layout. | M |
| [PORT-08](browser-port-and-network.md#port-08) | One texture-sampling object per texture unit, rewritten whenever the wanted filter or wrap changes | Keep a small table: one fixed sampler object for each distinct 21-bit key, and only bind it. | S |
| [PORT-09](browser-port-and-network.md#port-09) | Tell every program again on every draw which texture unit each name uses | Set once after linking. PERF-CPU patch 03 already does this for the main programs (only on the first full send), patch 05 for the fixed ones. | S |
| [PORT-11](browser-port-and-network.md#port-11) | Search world surface names for words to choose sharper filtering, on every texture bind | PERF-CPU patch 01: remember the answer per shader and slot. | S |
| [PORT-12](browser-port-and-network.md#port-12) | Read graphics settings back from WebGL before a pass, to put them back afterwards | PERF-CPU patch 02 answers these reads from its own record. | S |
| [PORT-21](browser-port-and-network.md#port-21) | Read all indices of a draw to find the lowest and highest vertex | PERF-CPU patch 04: remember the result per buffer range. | S |
| [PORT-23](browser-port-and-network.md#port-23) | Switch all 13 vertex inputs off, set defaults and on again for each draw, with one shared vertex array object | PERF-CPU patch 07: one array object per buffer and layout pair | M |
| [PORT-26](browser-port-and-network.md#port-26) | Create and delete a buffer and a vertex array object for each cloud draw | PERF-CPU patch 06 keeps one pair. | S |
| [PORT-30](browser-port-and-network.md#port-30) | Find a program by walking a linked list | carry the record in the caller, or a small index table | S |
| [PORT-35](browser-port-and-network.md#port-35) | Ask for errors after each texture upload | only in test builds | S |
| [PORT-39](browser-port-and-network.md#port-39) | Ask WebGL for errors inside the river, contact-shadow and colour-grade passes | Compile glCheck to nothing in release; keep it in test builds. | S |
| [PORT-40](browser-port-and-network.md#port-40) | Copy the depth picture twice for two passes | perf-fanout/gpu/patches/02-depth-copy.patch | S |
| [PORT-43](browser-port-and-network.md#port-43) | Say that hardware mouse cursor is not supported, and draw the cursor in the frame | Turn the game cursor image into a CSS cursor, when it changes. | M |
| [PORT-44](browser-port-and-network.md#port-44) | Hardware instancing left out (null entry) | RENDER-ARCH instanced flora design | L |
| [PORT-52](browser-port-and-network.md#port-52) | Debug checks (asserts) still compiled in | build with NDEBUG as native Release does | S |
| [PORT-72](browser-port-and-network.md#port-72) | A thread measures the clock speed again each second, at the highest priority | pass clockUsesRecalibrationThread=false in the browser start code (it is a code setting, not a cfg key) | S |
| [PORT-85](browser-port-and-network.md#port-85) | Measure the canvas position on every mouse move | keep the rectangle until a layout event | S |
| [PORT-156](browser-port-and-network.md#port-156) | Text input for Chinese, Japanese and Korean is written but switched off | set SWG\_IME from the page when the player's layout has an input method | M |
| [PORT-92](browser-port-and-network.md#port-92) | Write each registry key read to the console once | only with a trace switch | S |
| [PORT-100](browser-port-and-network.md#port-100) | Read long sounds completely on the game thread before playing | read on the sound thread in parts | M |
| [PORT-101](browser-port-and-network.md#port-101) | Serve the movie player several times in each frame | keep: cost is five empty calls, and native source stays the same |
| [PORT-107](browser-port-and-network.md#port-107) | Fixed US keyboard layout | read the layout from navigator.keyboard.getLayoutMap where offered, else ask | M |
| [PORT-115](browser-port-and-network.md#port-115) | Client settings that never reach the library | copy the fields as Service.cpp does | S |
| [PORT-116](browser-port-and-network.md#port-116) | Keep the last 100 packets for debugging | keep |
| [PORT-142](browser-port-and-network.md#port-142) | Trace switches left on in the shipped HD settings: sceneGradeTrace=1 and riverTrace=1 | set both to 0 in the shipped cfg, native too | S |
| [PORT-143](browser-port-and-network.md#port-143) | Measurement builds write the camera position to the error stream each frame | take 1.4 ms off existing prof-m2 figures, and gate the line in the lab set | S |
| [PORT-144](browser-port-and-network.md#port-144) | Miles speaker and device keys in the settings | keep: harmless, native still reads them |
| [PORT-179](browser-port-and-network.md#port-179) | Six detail settings stand under the wrong heading and are never read | keep; note it, so nobody edits the dead lines and wonders |

## What was not covered

Every area keeps a map of what it read. These systems were partly read or not reached when this report was made. Some gaps are covered by another area.

#### Feel and preservation baseline

**0** systems read through, **26** partly, **3** not reached.

**Partly:** Frame clock and order; Cameras; Movement and network smoothing; Ships; Animation; Particles and effects; Space content and seeds; World generation; Terrain and draw order; Light, sky, water and picture; Combat and scripts; Interface; Sound; Loading; Radar, target brackets, reticle; Fonts and text drawing; Chat windows, tabs, filters and key binding pages; Ship flight model; Flying creatures, mounts on foot, swimming; Shadows and blob shadows; Space sky, stars, planets, clouds; Rivers, roads and flattening layers; Crafting, housing, trading and quest pages; Gestures, moods and social animation; Lightsaber blades and collisions; Browser graphics set frame counters.

**Not reached:** Playback script content (.plt data); Joystick, force feedback, haptics; Movies, voice.

#### World: terrain, plants, objects, space

**14** systems read through, **2** partly, **1** not reached.

**Partly:** Portals and interiors; Skinned characters.

**Not reached:** Particles and weapon trails.

#### Materials, shaders and render passes

**7** systems read through, **13** partly, **3** not reached.

**Partly:** Single-pass materials and pixel programs; HD replacement programs; Post effects and whole frame; Textures and baking; Buffers, state and constants; Character bending; Vertex programs; Native device, present and device loss; Shader cache on disk; Sky and clouds; Video textures; Next-generation folder; Material companions.

**Not reached:** Shadows; Visibility and camera; Mesh and skinned detail levels.

#### Engine core, threads and simulation

**2** systems read through, **21** partly, **6** not reached.

**Partly:** Main loop; Object updates (alter); Rules tied to frame count; Characters and animation; Collision and movement; Memory; Names, hashing and containers; Maths and random numbers; Threads and background work; Debug and logging in release; Mouse, keys and the window chain; Player movement; Ships and space; Vehicles and mounts; Inside animations and characters; Collision, remaining parts; World file and object templates; Data tables and customisation; Shadows and particles, processor side; Sound, network and exit; Culling and drawing glue.

**Not reached:** Dynamic flora update; Win32 stand-in layer cost; UI update apart from the heartbeat; Gunner turrets, docking and ship damage; Creature riding poses; Culling library occlusion buffer and portals.

#### Loading, files and memory

**16** systems read through, **4** partly, **0** not reached.

**Partly:** Shaders and effects; Browser file layer; Moving geometry buffers; Music and sound loading.

#### Interface, sound, effects and input

**8** systems read through, **23** partly, **1** not reached.

**Partly:** Interface library: canvas, render helper, manager; Interface library: loader, packing, tree view; Tables and lists; Planet map and space radar; 3D viewers and icons; Chat window and console; Other game windows (about 226 files); Other interface pages; Interface text commands; Interface saved settings; Sound templates and editors; Browser sound mixer; Music; Movies; Trails and lightning; Wave forms, colour ramps, particle textures; Client effect templates; Projected decals and new HD effects; Pointer and interface input; Key mapping and Asian text input; Options: sound and controls; Options: other pages; Windows setup program.

**Not reached:** Voice chat.

#### Browser port, network and movement

**16** systems read through, **8** partly, **1** not reached.

**Partly:** Post passes and error checks; Threads, locks and memory calls; Sound and movies; Our animation and maths emulation; Page and host; Client network loop and messages; Object updates and command queue; Launch settings that reach our build.

**Not reached:** Server-side code.

## How to read the full record

The area files list every decision. Each entry leaves out any line the auditor did not fill in.

- **Verdict:** whether the decision still makes sense today.
- **Kind of reason:** art, experience, limit, port or unknown, as explained in “Why things were done this way”.
- **Stated, counted, inferred:** written down by its authors; shown by the code or a number; or the auditor’s own conclusion.
- **Native and browser:** the x64 HD client and our 64-bit browser build. Without a separate line, both behave the same.
- **Question number:** the matching row in “Decisions for Akilleez”.
- **Work lanes:** names such as PERF-CPU, PERF-STREAM or RENDER-ARCH are the teams of agents working on that part.
- **V-01 to V-08:** comparison tests between native and browser that are planned but not built yet.
- **p1, census:** two recordings of the same still view on Rori at 4K, used for counts and timings.
- **Places:** file and line in our source tree on the day of the audit. Folders are shortened: CL is the client libraries, SL the shared libraries, UI the interface library, GU the game’s own interface, G the browser graphics code and M the browser build folder.

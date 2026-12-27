<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/coronet.webp" width="100%" alt="A boulevard in Coronet leads past a planter to a white rotunda among the towers.">
</div>

[Inside the port](README.md)  /  Desktop comparison

# Native and web, side by side

**Classic keeps the familiar 60 Hz zoom at higher update rates.** It also remembers toolbar positions across display sizes and checks for missing archives before starting the engine.

Follow the Windows and browser code below, [time a single algorithm change](#run-the-same-c-on-two-targets) or [compare two live sessions](#compare-a-desktop-and-browser-session).

[Camera timing](#keep-the-same-zoom-at-240-hz) · [Toolbar positions](#take-your-toolbar-back-to-1080p) · [Game files](#before-the-first-frame) · [Rendering](#turn-into-a-busy-street) · [C++ timings](#run-the-same-c-on-two-targets)

## Keep the same zoom at 240 Hz

<picture>
  <source media="(max-width: 650px)" srcset="../assets/zoom-rates-compact.svg">
  <img src="../assets/zoom-rates.svg" alt="After 100 ms the original zoom rule covers 73.79%, 86.58%, 93.13% and 99.53% at 60, 90, 120 and 240 updates per second. Classic covers 73.79% at every tested rate.">
</picture>

**At 60 updates per second, both rules close 73.79% of the gap in 100 ms.** At 240, the desktop rule closes 99.53% in the same time. A faster update loop can change how the camera feels.

The [desktop camera](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGame/src/shared/camera/FreeChaseCamera.cpp#L595-L603) applies the [default 20% zoom step](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGame/src/shared/core/ConfigClientGame.cpp#L1122) on every update. The [web camera](../../native/source/engine/client/library/clientGame/src/shared/camera/FreeChaseCamera.cpp#L619-L629) splits that step across short frames. At 120 Hz, each update closes about 10.56% of what remains. Two updates together close 20%.

<details>
<summary><strong>Reproduce the comparison and check its limits</strong></summary>

- The desktop reference is [SWG Source client-tools at ea41440](https://github.com/SWG-Source/client-tools/tree/ea41440e357b7f17531f77ddbf3d87c43703de73). Other client builds can differ.
- [Run the camera test](input-and-camera.md#reproduce-the-checks). It feeds the desktop formula and the [Classic frame rule](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameRule.h#L39-L62) a stationary target and a constant update interval. The native and Memory64 test binaries printed identical values. The test supplies the update rate. It does not measure either client’s FPS.
- [Frame rules are on by default](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L165-L169). The adjustment applies to frames shorter than 1/66 second. Longer frames still take one full step. [Camera collision](input-and-camera.md#keep-walls-out-of-view) can limit the final travel.

</details>

## Take your toolbar back to 1080p

<picture>
  <source media="(max-width: 650px)" srcset="../assets/bar-layouts-compact.svg">
  <img src="../assets/bar-layouts.svg" alt="A saved-layout test moves the toolbar to the right at 1280 × 900. At 1920 × 1080 the toolbar returns to the lower left and the pet bar to the lower right.">
</picture>

Use the same character, game folder, browser profile and gateway address throughout. [Change the drawing size](../PLAYING.md#set-up-4k) between launches.

1. Start at **1920 × 1080**. Put your toolbar on the left and your pet bar on the right. Log out so the game saves.
2. Start at **1280 × 900**. Move the bars, change a shortcut and log out.
3. Return to **1920 × 1080**. The bars go back to their first positions. **The shortcut stays changed.**

The desktop game [saves four numbers](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiToolbar.cpp#L3368-L3378), an X and Y for each bar. At the next start it [applies those coordinates](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiToolbar.cpp#L3468-L3486). The port’s [C++ toolbar](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiToolbar.cpp#L3355-L3366) also keeps the bars within the screen.

Classic adds a step **before the game starts**. It [keeps positions by drawing size](../../public/native/boot.mjs#L984-L998) and [copies just those four numbers](../../public/native/boot.mjs#L922-L939) into the latest layout. Sizes within 15% on both axes can share a group. Resizing an open tab does not run the startup step.

The [layout test](../../test/display-fit-layouts.test.js#L99-L106) alternates those sizes three times. A [separate content check](../../test/display-fit-layouts.test.js#L181-L201) verifies that slots, chat, macros and options survive the trips.

## Before the first frame

| Task | Desktop C++ path | What Classic adds |
| --- | --- | --- |
| Find a missing archive | The [file reader](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedFile/src/shared/TreeFile_SearchNode.cpp#L607-L616) can stop when it opens a required member. | The [start page](../../public/client.js#L301-L330) lists [up to five missing names](../../lib/game-files.js#L157-L165) and offers **Check again** before starting C++. |
| Try a different server | The [login screen](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiLoginScreen.cpp#L268-L284) reads configured addresses and ports. | A [gateway selection](../../lib/native-app.js#L653-L680) changes the launch copy. The installed configuration stays intact. |
| Try an existing profile | C++ saves [character windows](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L186-L204) and [machine options](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedUtility/src/shared/LocalMachineOptionManager.cpp#L22-L61) to files. | [Preview the import](../../public/native/boot.mjs#L1119-L1134), then save a separate copy in [browser storage](../../native/platform/wasm/userfs/library_swg_userfs.js#L3-L15). |

Patch the [game folder](../PLAYING.md#game-files) for your server first. Passing the folder check leaves individual assets to be read during play. If a layout disappears, check which [saved profile](../PLAYING.md#saved-profiles) the folder, browser and gateway address selected.

## Turn into a busy street

**Windows desktop.** The [detail selector](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L480-L492) requests a model and then checks whether it has loaded. [Creating a missing appearance](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L329-L341) can start work during drawing. The engine already has a background loader. In [one special case](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientObject/src/shared/appearance/DetailAppearanceTemplate.cpp#L248-L265) it temporarily disables asynchronous loading to fetch the level-zero template.

**Classic.** When a missing level can wait, the [selector](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L282-L292) records the request and [looks for a loaded alternative](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L708-L752). The game [takes the nearest requests first](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L265-L278). In play it checks the [default 4 ms budget](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L88-L93) **after** each creation. One expensive object can still run over. During scene loading the queue can drain without that limit.

| Boundary | Desktop | Browser |
| --- | --- | --- |
| Events | The game runs its Windows message loop. | The page keeps receiving input while [a worker runs the game](runtime.md#follow-startup). The worker must still yield to show frames. |
| File access | C++ reaches the installed archives through the operating system. | A [cached range](asset-streaming.md#follow-a-read-from-the-game-to-disk) can satisfy the read in memory. A miss crosses the local gateway. |
| Presentation | The Direct3D 9 device presents the back buffer. | [WebGL 2](rendering.md#deliver-the-image) draws into a worker canvas. Direct delivery avoids the copy path’s 31.64 MiB readback per full 4K frame. |
| Networking | The client sends UDP datagrams. | The [local relay](network-and-audio.md#count-the-bytes) adds a WebSocket trip. The same game payload leaves the gateway over UDP. |

## Run the same C++ on two targets

<picture>
  <source media="(max-width: 650px)" srcset="../assets/queue-targets-compact.svg">
  <img src="../assets/queue-targets.svg" alt="One batch of 512 requests went from 110.39 to 35.12 microseconds on Linux x86-64 and from 537.14 to 36.79 in Memory64 under Node.js.">
</picture>

**For 512 requests, compare the earlier list with the current queue on each target.** The median time to fill and drain the queue fell from **110.39 to 35.12 µs** on Linux x86-64. Under Node.js, the Memory64 version fell from **537.14 to 36.79 µs**. The new queue finished sooner in all 28 measured pairs on each target.

Both queues belong to the **browser port**. The Windows client had no such queue. The [driver](../../native/app/tests/detail_wanted_bench.cpp#L89-L141) feeds both algorithms the same requests and compares checksums of the output order. Each 512-request timing averages 40 batches. The Memory64 medians differ by **0.50 ms** per batch. No models were loaded or drawn.

<details>
<summary><strong>Why a small batch can get slower</strong></summary>

With **64** requests, the current queue still scans a list. On Linux the median rose from 2.83 to 3.18 µs. The [65th request](world-streaming.md#why-the-queue-changes-at-64) can trigger an index for duplicates and a heap for nearest-first retrieval. Building those structures also costs time.

At **65**, the Linux result went from 2.92 to 3.13 µs in one run and from 3.21 to 3.17 µs in a second build. The direction changed. At **512**, the advantage held on both targets across both builds.

Compare algorithms **within a target**. The host and Memory64 builds use different standard libraries and runtimes. The difference between targets cannot predict a whole game’s frame rate.

</details>

[Check all eight batch sizes and reproduce the run →](world-streaming.md#replay-both-compiler-targets)

## Compare a desktop and browser session

The [4K recordings](measurements.md) cover Classic alone. For a comparison, run both clients on the same machine with the same patched assets, character and view.

1. **Match the picture.** Check the actual render resolution, display refresh, frame limit, detail settings and shadows. Keep the scene, camera path and time of day as close as possible.
2. **Match the clock.** For engine timing, measure elapsed time between successive starts of presentation in both clients. Classic [records that interval](../../native/graphics/webgl/draw/PerfBlock.inc#L63-L71) inside the [WebGL presentation code](../../native/graphics/webgl/draw/State.inc#L327-L355). On the desktop, take timestamps at entry to `Direct3d9Namespace::present`. The time spent inside one call and the time between calls answer different questions.
3. **Repeat the same actions.** Time a fixed view, the first turn toward a busy street and the same turn a second time. Repeat in reverse client order. Separate first visits from returns and report each route that failed to match.
4. **Look beyond the cap.** If both clients average close to 60 FPS, compare the longest intervals and the count above 33.4 ms over equal durations. For percentiles, use the same window and ranking rule. Classic’s [per-second summaries](measurements.md#read-the-recording) cannot reconstruct every interval after the fact.

If a pause disappears on the second turn, investigate [first-use work](rendering.md#reduce-first-use-stalls). If it persists in an unchanged view, check [frame pacing](frame-pacing.md#measure-a-change). The queue benchmark alone cannot identify the cause of either pause.

---

[← Field guide](../README.md)  ·  [The tour](README.md)  ·  [Runtime →](runtime.md)

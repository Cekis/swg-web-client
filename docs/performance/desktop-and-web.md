# Native and web, side by side

[Project home](../../README.md) · [Inside the port](README.md) · [4K measurements](measurements.md) · [Support limits](../PARITY.md)

**The same C++ game still chooses the next camera position, the visible buildings and the order of the draws.** Classic changes how the game reaches your files, your screen and the server. Try a round trip between window sizes to see one of the differences.

[Display layouts](#take-your-toolbar-back-to-1080p) · [Files and profiles](#before-the-first-frame) · [Frame delivery](#turn-into-a-busy-street) · [Native and WebAssembly timings](#run-the-same-c-on-two-targets)

## Take your toolbar back to 1080p

<picture>
  <source media="(max-width: 650px)" srcset="../assets/bar-layouts-compact.svg">
  <img src="../assets/bar-layouts.svg" alt="A saved-layout test moves the toolbar to the right at 1280 × 900. At 1920 × 1080 the toolbar returns to the lower left and the pet bar to the lower right.">
</picture>

1. Start at **1920 × 1080**. Put your toolbar on the left and your pet bar on the right. Log out so the game saves.
2. Start at **1280 × 900**. Move the bars, change a shortcut and log out.
3. Return to **1920 × 1080**. The bars go back to their first positions. **The shortcut stays changed.**

The [C++ toolbar](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiToolbar.cpp#L3381-L3391) saves four numbers, an X and Y for each bar. It [fits them to the available screen](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiToolbar.cpp#L3355-L3366) when it [loads the coordinates](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiToolbar.cpp#L3484-L3501).

Classic adds a step **before the game starts**. It [keeps positions by drawing size](../../public/native/boot.mjs#L984-L998) and [copies just those four numbers](../../public/native/boot.mjs#L922-L939) into the latest layout. Sizes within 15% on both axes can share a group. Resizing an open tab does not run the startup step.

The [layout test](../../test/display-fit-layouts.test.js#L99-L106) alternates those sizes three times. A [separate content check](../../test/display-fit-layouts.test.js#L181-L201) verifies that slots, chat, macros and options survive the trips.

## Before the first frame

| Task | Desktop C++ path | What Classic adds |
| --- | --- | --- |
| Find a missing archive | The [file reader](../../native/source/engine/shared/library/sharedFile/src/shared/TreeFile_SearchNode.cpp#L686-L695) can stop when it opens a required member. | The [start page](../../public/client.js#L301-L330) names up to five missing requirements and offers **Check again** before starting C++. |
| Try a different server | The [login screen](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiLoginScreen.cpp#L278-L303) reads configured addresses and ports. | A [gateway selection](../../lib/native-app.js#L653-L680) changes the launch copy. The installed configuration stays intact. |
| Try an existing profile | C++ saves [character windows](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L197-L214) and [machine options](../../native/source/engine/shared/library/sharedUtility/src/shared/LocalMachineOptionManager.cpp#L22-L61) to files. | [Preview the import](../../public/native/boot.mjs#L1119-L1134), then save a separate copy in [browser storage](../../native/platform/wasm/userfs/library_swg_userfs.js#L3-L15). |

**What to watch for.** Passing a folder check cannot prove that every asset loads. A server address does not install patches. Changing folder, browser profile or gateway port can make a different set of saves appear. See [game folders](../PLAYING.md#game-files) and [saved profiles](../PLAYING.md#saved-profiles).

## Turn into a busy street

**Windows desktop.** During level selection the original client could request a missing model immediately, then check whether it was loaded. Its asynchronous loader could continue work in the background. Creating the appearance could still start work during drawing.

**Classic.** When a missing level can wait, the [selector](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L282-L292) records the request and [looks for a loaded alternative](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L708-L752). The game [takes the nearest requests first](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L265-L278). In play it checks the [4 ms budget](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L88-L93) **after** each creation. One expensive object can still run over. During scene loading the queue can drain without that limit.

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

**At 512 requests the current queue took 35.12 µs on native x86-64 and 36.79 µs in Memory64.** The larger change came from replacing repeated linear scans. Even so, at 64 requests the native run took slightly longer with the new code.

Both algorithms belong to the **browser port**. The original Windows client had no such queue. This replay runs the same C++ inputs as a Linux executable and a WebAssembly module in Node.js. Compiler targets, standard libraries and runtimes differ. Neither executable draws the game.

[Check all eight batch sizes and reproduce the run →](world-streaming.md#replay-both-compiler-targets)

> [!NOTE]
> A whole-client FPS comparison needs the same character, scene, camera path, display size, graphics settings and frame limit in both clients. The [4K recordings](measurements.md) are browser runs. They establish frame timing in those sessions only.

[Follow the frame from startup →](runtime.md) · [Run the display checks](../TESTING-AND-BENCH.md#verify-a-classic-build)

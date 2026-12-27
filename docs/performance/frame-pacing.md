# Frame pacing in Classic

A 120 Hz screen refreshes twice in the time Classic allows for one frame at its default **60 FPS**. If the game waits for a refresh, how much longer will it wait for the cap?

**Only until the same deadline.** Time spent showing the picture already counts. Miss the deadline and the limiter adds no delay.

[Frame budget](#frame-budget) · [Presentation paths](#presentation-paths) · [Hidden tabs](#hidden-tabs) · [Measure a change](#measure-a-change)

## Frame budget

At 60 FPS the game has 16.67 ms per frame. Reach the limiter after one 120 Hz refresh interval and about 8.33 ms remain. Arrive after 17 ms and the entire budget is gone.

Raising the cap moves the deadline. Even at a 240 FPS cap, a 60 Hz display still refreshes every 16.67 ms.

![With 5 ms already spent, including presentation, the 60 FPS cap leaves about 11.67 ms. A 120 FPS cap leaves 3.33 ms. At 240 FPS the 4.17 ms deadline has already passed and there is no additional wait.](../assets/frame-budget.svg)

<details>
<summary><strong>Compare three caps after 5 ms of work</strong></summary>

At `N` FPS the loop gets about `1000 / N` milliseconds. Here, 5 ms have elapsed since the clock sample, including presentation. Assume the previous wait ended on time.

| Cap | Budget | Time left after 5 ms |
| --- | ---: | ---: |
| 60 FPS | 16.67 ms | 11.67 ms |
| 120 FPS | 8.33 ms | 3.33 ms |
| 240 FPS | 4.17 ms | 0 ms |

Check the cap before comparing the two clients. The [Windows reference](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/game/client/application/SwgClient/src/win32/ClientMain.cpp#L165-L167) starts at **144 FPS**, about 6.94 ms per frame. [Classic](../../native/patches/game/client/application/SwgClient/src/win32/ClientMain.cpp#L222-L224) starts at **60 FPS**, about 16.67 ms. Both the [desktop](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedFoundation/src/win32/ConfigSharedFoundation.cpp#L91-L97) and [browser](../../native/source/engine/shared/library/sharedFoundation/src/win32/ConfigSharedFoundation.cpp#L96-L101) clients read `[SharedFoundation] frameRateLimit`. Match that setting before timing the same view.

</details>

### What can run past a deadline?

Suppose a model takes 5 ms to create. The detail queue has a 4 ms target. The game finishes that model and checks the clock before it starts another. The extra millisecond comes out of the time left for the frame.

Ground tiles follow a separate clock. So do the shader programs that Classic prepares for a later frame. Adding up the targets cannot tell you how long a picture takes.

<details>
<summary>Where each loop checks the clock</summary>

| Work | When it can pause |
| --- | --- |
| [Model detail](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L265-L290) | After each request, at 4 ms in play. Scene loading can drain the queue. |
| [Ground tiles](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1424-L1486) | Between groups of sibling tiles, at 1 ms in ordinary play. Initial fill and long jumps can bypass the check. |
| [Early shader links](../../native/graphics/webgl/draw/Ahead.inc#L69-L85) | With parallel compilation, after a step. Below 400 draws in the previous frame, the target is 6 ms. Otherwise it is 1 ms. |
| [Finished reads](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1784-L1827) | No ordinary count cap at the [default setting](../../native/source/engine/shared/library/sharedFile/src/shared/ConfigSharedFile.cpp#L39-L44). An [optional shared budget](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1129-L1164) can defer some callbacks. |

The optional budget starts off. When enabled, it [estimates the next cost](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameBudget.h#L85-L123) from earlier work. A single expensive call can still run long. The [world streaming guide](world-streaming.md#finishing-background-work) covers exceptions.

</details>

## Follow one frame

Classic handles window messages and samples the clock. It updates the world, processes network messages due this frame and draws. Only after presentation does it check how much time remains.

![The game handles messages, samples the clock, updates and draws. Direct presentation yields for refresh and checks a GPU fence. Copy mode sends pixels only if the page is ready. Both paths finish the frame. The limiter waits only for spare time before the next loop.](../assets/frame-loop.svg)

### Clock time and simulation time

Pause for two seconds and the clock records both. The next update normally advances the game by just one second, the longest step the defaults allow.

Short frames bring a different risk. A cockpit camera that turned a fixed amount per frame would turn twice as fast at 120 FPS as at 60. Classic gives the joystick **half a step at 120 FPS** and **a quarter at 240 FPS**.

<details>
<summary><strong>How the clock and camera calculate a step</strong></summary>

The [Windows message pump](../../native/source/engine/shared/library/sharedFoundation/src/win32/Os.cpp#L721-L755) updates the clock after clearing its queue. The [browser adapter](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Os.cpp) runs that code over Classic’s Win32 functions. After presentation the [game loop](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1122-L1358) services other work, including video playback, then calls `Clock::limitFrameRate()`.

[Clock.cpp](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L288-L349) divides the difference between two `QueryPerformanceCounter` (QPC) samples by the counter frequency. The [browser implementation](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L93-L166) reports 10 MHz from a monotonic clock. Each tick represents 100 ns, though the browser can supply coarser timestamps.

The clock accumulates real time before limiting the step passed to the game. `minFrameRate=1` allows at most one second per update. When the message pump reports lost focus, the game reuses the previous step for that update.

In `[SharedFoundation]`, `frameRules=1` enables [FrameRule](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameRule.h#L40-L62) by default. Below 1/66 second, selected effects such as [cockpit joystick yaw and pitch](../../native/source/engine/client/library/clientGame/src/shared/camera/CockpitCamera.cpp#L638-L655) take `60 × elapsed seconds` of a step. Longer frames take one step. The rest of the game still receives elapsed seconds.

</details>

### How the limiter waits

Ask a worker to sleep for three milliseconds and it can wake several milliseconds late. Classic measures that delay and leaves room for it next time. Near the deadline, the worker can spend up to **5 ms** checking the clock in a loop, trading CPU time for finer timing.

<details>
<summary><strong>Why a late wake-up can shorten the next wait</strong></summary>

The [Windows limiter](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L490-L533) checks the counter between whole-millisecond sleeps. The [browser’s Win32 sleep function](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L268-L297) rounds up to a timer boundary. The [interface requests a 10 ms timer period](../../native/source/external/3rd/library/ui/src/win32/UISystemDependancies.cpp#L19), so even a short sleep can miss the deadline.

With `frameWait=1`, the default in `[SharedFoundation]`, the limiter subtracts elapsed QPC time, including refresh and GPU waits, from the budget. [FrameWait](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameWait.h#L31-L136) returns immediately if time is up. Otherwise it uses the second-largest delay from the last 16 sleeps, so a single late wake-up has little influence.

If two of those sleeps run more than 4 ms late, the worker requests a [1 ms page timer](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L96-L125) to help wake it. While that timer runs, an oversleep shorter than one frame reduces the next wait. Set `frameWait=0` to use the older loop.

</details>

<details>
<summary><strong>What changes when you remove the cap</strong></summary>

Set `frameRateLimit=0` in `[SharedFoundation]` to remove the cap. Direct presentation can still wait for the display and the GPU.

With the default browser limiter, uncapped [startup](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L193-L208) skips all four timer probes. A fixed QPC frequency keeps late wake-ups from skewing calibration. A [later cap change](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L421-L455) discards oversleep from the old limit. Removing the cap stops the helper timer. Restoring it lets the limiter learn from actual waits.

</details>

## Presentation paths

The browser can show the worker’s canvas directly or paint a copy read back from the GPU. At 3840 × 2160, **one copy moves about 31.6 MiB of pixels**. That cost grows with resolution.

### Direct presentation

The worker draws and pauses so the browser can show the canvas. When a refresh arrives, the worker lets the browser finish its callback before starting the next frame.

The GPU may still be drawing. By default, Classic lets **one picture remain unfinished** as the next begins. A deeper queue would stretch the delay between moving the mouse and seeing the turn.

<details>
<summary><strong>How the browser shows the canvas and tracks GPU progress</strong></summary>

The Windows [graphics layer](../../native/source/engine/client/library/clientGraphics/src/win32/Graphics.cpp#L1092-L1096) delegates presentation to the graphics API. With [tearing off by default](../../native/source/engine/client/application/Direct3d9/src/win32/ConfigDirect3d9.cpp#L65-L70), the [browser bridge](../../native/platform/wasm/frame/library_swg_frame.js#L1-L24) aims to match Direct3D’s wait for one refresh.

The [Emscripten build](../../native/app/build-app.sh#L43-L48) enables JavaScript Promise Integration (JSPI), [runs the game on a pthread](../../native/app/build-app.sh#L89-L91) and transfers `#draw` to that worker. [Direct presentation](../../native/graphics/webgl/draw/PresentBridge.inc#L38-L105) layers `#draw` over `#canvas`, which remains on the page for input and focus.

The [renderer](../../native/graphics/webgl/draw/State.inc#L327-L356) marks the end of the drawing commands with a GPU fence, flushes them and [yields](../../native/platform/wasm/frame/FrameYield.cpp#L16-L22). JSPI suspends the WebAssembly stack in place. The [worker refresh callback](../../native/platform/wasm/frame/library_swg_frame.js#L44-L82) requests the next refresh and wakes the worker. A separate task resumes C++ without waiting for another refresh.

The [GPU fence check](../../native/graphics/webgl/draw/FrameGate.h#L12-L39) normally waits for the picture just before the latest one. The worker yields between checks so the browser can update the fence status. Polling stops after about one second if the GPU never signals completion.

</details>

### Copy presentation

When direct presentation is unavailable, the worker copies pixels into shared memory. The page reverses the rows vertically and paints the picture.

Copying skips the direct refresh wait and adds synchronization. Only one transfer can run at a time. If the page is still painting, the worker skips the next transfer.

<details>
<summary><strong>When Classic switches to copying</strong></summary>

If [JSPI is unavailable](../../native/platform/wasm/frame/swg_frame_pre.js), the renderer can use [pixel readback](../../native/graphics/webgl/draw/PresentBridge.inc#L185-L245). The same fallback applies if the worker lacks refresh callbacks or the browser cannot show the canvas. The [page reverses the rows](../../native/graphics/webgl/draw/PresentBridge.inc#L124-L160) and paints the image. At four bytes per RGBA8 pixel, a 4K copy needs `3840 × 2160 × 4 = 33,177,600` bytes.

A failed suspension triggers copying immediately. Classic also switches if three consecutive waits report that a visible canvas has **never** received a refresh. The switch lasts for the rest of the session.

</details>

### Renderer settings

When comparing paths, change only the presentation preference. Keep the limit on unfinished frames and all other settings fixed.

<details>
<summary><strong>Four renderer defaults in the game configuration</strong></summary>

The [engine defaults](../../native/graphics/webgl/draw/State.inc#L302-L310) live in `[Direct3d9]`.

| Key | Default | Effect of changing it |
| --- | ---: | --- |
| `directPresent` | `1` | `0` prefers pixel readback |
| `directUnfinishedFrames` | `1` | `0` waits for the latest fence and reduces CPU and GPU overlap |
| `quietFrameWait` | `0` | `1` uses [asynchronous atomic waits](../../native/platform/wasm/frame/library_swg_frame.js#L178-L210) where available to reduce timer and message traffic |
| `hiddenPause` | `1` | `0` keeps requesting draws while hidden, subject to browser throttling |

</details>

## Hidden tabs

Switch tabs and the browser may stop sending refresh callbacks. In ordinary play, Classic then draws about **one picture per second**. The game keeps updating so chat, sound and network traffic can continue. Drawing continues throughout scene loads and loading screens.

<details>
<summary><strong>How the worker waits and wakes in the background</strong></summary>

The [visibility handler](../../native/platform/wasm/frame/library_swg_frame.js#L144-L155) registers asynchronously. Its first report can arrive while the worker is waiting for a refresh. `Atomics.exchange` lets the handler wake the worker only on an actual change, so an initial report of a visible page leaves the wait intact.

A [watchdog](../../native/platform/wasm/frame/library_swg_frame.js#L97-L124) releases a stalled refresh wait after about one second. Until refreshes return, the worker aims for a 60 Hz update loop. Showing the page can end a timed wait early. A refresh callback restores normal pacing.

Between [hidden draws](../../native/graphics/webgl/draw/HiddenPause.inc#L15-L31), direct mode checks GPU fences for uploads. Copy mode reads back one pixel to synchronize and sleeps for the remaining interval. The game requests [page and network work](../../native/platform/wasm/frame/FrameYield.cpp#L33-L46) about every 250 ms.

</details>

## Measure a change

Make the same camera turn twice, once with direct presentation and once with copying. **Check which path actually ran.** Even a session requesting direct presentation can record the copy path.

<details>
<summary><strong>Compare two browser sessions</strong></summary>

1. Open `/native/?perf=1&present=direct` and `/native/?perf=1&present=copy` in separate sessions. Keep the build, display refresh, cap, resolution, scene and camera path fixed. The URL overrides the preference. Capability checks still apply.
2. On loopback the [recorder writes locally](../../lib/native-perf-log.js), by default in `runtime/perf/`. Choose [samples](../../public/native/perf.mjs#L260-L314) with `src=engine` and `vis=visible`. Check `present` for `direct` or `readback`. Drop `src=page` samples, which measure page callbacks. Exclude loading, resizing and tab changes.
3. Repeat the runs and compare median, 99th percentile and maximum frame times. Test hiding and restoring the tab separately. At each cap, confirm drawing resumes and input and camera movement stay consistent.

</details>

<details>
<summary><strong>Check the limiter and recorder without a browser</strong></summary>

Run these offline checks from the repository root with Node.js 24 or later and a host C++ compiler.

```bash
node --test test/native-clock-frame-wait.test.js test/native-browser-objects.test.js \
  test/native-presentation.test.js test/perf-rec-frame-recorder.test.js
```

The [clock fixture](../../test/native-clock-frame-wait.test.js) runs the limiter against a simulated clock and switches between uncapped, 60 and 120 FPS. The [worker fixture](../../test/native-browser-objects.test.js) controls refresh and visibility. The [presentation](../../test/native-presentation.test.js) and [recorder](../../test/perf-rec-frame-recorder.test.js) tests check counters. Live frame rates require a browser.

</details>

### Interpret the counters

A presentation starts at 0 ms and finishes at 6 ms. The next starts at 16 ms. That’s a **16 ms frame**, with 6 ms of presentation and 10 ms of game work and waiting. The presentation starting at 16 ms belongs to the next interval.

<details>
<summary><strong>What the three engine counters include</strong></summary>

The [engine counters](../../native/graphics/webgl/draw/PerfBlock.inc#L63-L84) record frame time from one presentation start to the next.

- `presentMs` times the current presentation, including yields and GPU fence checks. A high value can reflect an intentional wait.
- `game` runs from the end of the previous presentation to the start of this one. It includes limiter waits.
- `clock` compares accumulated game time with real time over about one second. Changes in focus and the cap on long updates can affect it.

</details>

**Read the frame-time percentile directly.** The slowest update and the slowest presentation can occur in different frames. Adding their percentiles can describe a delay that never happened.

---

[← Rendering](rendering.md) · [The tour](README.md) · [Network and audio →](network-and-audio.md)

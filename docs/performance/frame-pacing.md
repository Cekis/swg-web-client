<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/cadence.webp" width="100%" alt="A high-speed train streaks across an elevated track at dusk.">
</div>

[Inside the port](README.md)  /  **06** of 08

# Frame pacing in Classic

On a 120 Hz display, the screen refreshes twice in the time Classic allows for one frame at its default **60 FPS**. The game can spend part of that time waiting for the browser to show the picture.

**That wait counts toward the frame limit.** If the deadline has passed by the time the game checks the clock, the limiter adds no further delay.

[Frame budget](#frame-budget) · [Presentation paths](#presentation-paths) · [Hidden tabs](#hidden-tabs) · [Measure a change](#measure-a-change)

## Frame budget

At 60 FPS the game has about 16.67 ms from one frame to the next. Reach the limiter after one 120 Hz refresh interval and about 8.33 ms remain. Reach it after 17 ms and there’s nothing left to wait for.

Raising the cap changes the game’s deadline. A 60 Hz display still refreshes every 16.67 ms, even with a 240 FPS cap.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/frame-budget-compact.svg">
  <img src="../assets/frame-budget.svg" alt="With 5 ms already spent, including presentation, the 60 FPS cap leaves about 11.67 ms. A 120 FPS cap leaves 3.33 ms. At 240 FPS the 4.17 ms deadline has already passed and there is no additional wait.">
</picture>

<details>
<summary><strong>Compare three caps after 5 ms of work</strong></summary>

A cap of `N` FPS gives the whole loop roughly `1000 / N` milliseconds. These examples assume 5 ms since the clock sample, including any presentation wait, with no oversleep from the previous frame.

| Cap | Budget | Time left after 5 ms |
| --- | ---: | ---: |
| 60 FPS | 16.67 ms | 11.67 ms |
| 120 FPS | 8.33 ms | 3.33 ms |
| 240 FPS | 4.17 ms | 0 ms |

The [client defaults](../../native/patches/game/client/application/SwgClient/src/win32/ClientMain.cpp#L222-L224) set the limit to 60 FPS. The [game configuration](../../native/source/engine/shared/library/sharedFoundation/src/win32/ConfigSharedFoundation.cpp#L96-L101) can override it.

</details>

## Follow one frame

Classic handles window messages and samples the clock. The game uses the elapsed time to update the world, processes any network messages due this frame and draws the picture. Presentation comes before the final check of the deadline.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/frame-loop-compact.svg">
  <img src="../assets/frame-loop.svg" alt="The game handles messages, samples the clock, updates and draws. Direct presentation yields for refresh and checks a GPU fence. Copy mode sends pixels only if the page is ready. Both paths finish the frame. The limiter waits only for spare time before the next loop.">
</picture>

### Clock time and simulation time

A two-second pause adds two seconds to the clock, but the next update normally advances the game by just one. That’s the longest step the default settings allow.

Short frames pose the opposite problem. A cockpit camera that turned a fixed amount every frame would turn twice as fast at 120 FPS as at 60. Classic gives the joystick **half a step at 120 FPS** and **a quarter at 240 FPS**.

<details>
<summary><strong>How the clock and camera calculate a step</strong></summary>

The [Windows message pump](../../native/source/engine/shared/library/sharedFoundation/src/win32/Os.cpp#L721-L755) updates the clock after clearing its queue. The [browser adapter](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Os.cpp) compiles the same code over the port’s Win32 functions. After presenting the picture, the [game loop](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1122-L1358) services other work, including video playback, then calls `Clock::limitFrameRate()`.

[Clock.cpp](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L288-L349) divides the difference between two `QueryPerformanceCounter` (QPC) samples by the counter frequency. The [browser implementation](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L93-L166) uses a monotonic clock and reports 10 MHz. A tick represents 100 ns, though the browser may supply coarser timestamps.

The clock accumulates real time before limiting the elapsed time passed to the game. With `minFrameRate=1`, a single update gets at most one second. When the message pump reports lost focus, the game reuses the preceding time step for that update.

In `[SharedFoundation]`, `frameRules=1` enables [FrameRule](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameRule.h#L40-L62) by default. For a frame shorter than 1/66 second, selected effects such as [cockpit joystick yaw and pitch](../../native/source/engine/client/library/clientGame/src/shared/camera/CockpitCamera.cpp#L638-L655) get `60 × elapsed seconds` of a step. Longer frames get one step. The rest of the game still receives elapsed seconds.

</details>

### How the limiter waits

A worker that asks to sleep for three milliseconds may wake up several milliseconds late. Classic measures how late it wakes and leaves a margin for the next wait. Close to the deadline, it can spend up to **5 ms** checking the clock in a loop. That buys finer timing at the cost of CPU time.

<details>
<summary><strong>Why a late wake-up can shorten the next wait</strong></summary>

The [Windows limiter](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L490-L533) repeatedly checks the counter and can sleep for whole milliseconds. The [browser’s Win32 sleep function](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L268-L297) rounds up to a timer boundary. The [interface requests a 10 ms timer period](../../native/source/external/3rd/library/ui/src/win32/UISystemDependancies.cpp#L19), so even a short sleep can miss the deadline.

Classic defaults to `frameWait=1` in `[SharedFoundation]`. It subtracts elapsed QPC time, including refresh and GPU waits, from the target interval. [FrameWait](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameWait.h#L31-L136) returns immediately if the deadline has passed. Otherwise it uses the second-largest oversleep from the last 16 sleeps to decide how long to sleep before checking the clock again.

If two of those sleeps run more than 4 ms late, the worker requests a [1 ms page timer](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L96-L125) to help wake it. With that timer active, an oversleep shorter than one frame shortens the next wait. Setting `frameWait=0` selects the older loop.

</details>

<details>
<summary><strong>What changes when you remove the cap</strong></summary>

Set `frameRateLimit=0` in `[SharedFoundation]` for uncapped operation. Direct presentation can still wait for the display and the GPU.

With the default browser limiter, [startup](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L193-L208) skips all four timer probes when uncapped. The browser uses a fixed QPC frequency so late wake-ups cannot skew clock calibration. A [later cap change](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L421-L455) discards any oversleep from the old limit. Disabling the cap stops the helper timer. Restoring a cap lets the limiter learn from actual waits.

</details>

## Presentation paths

The game can hand the browser a canvas to show directly, or it can read the picture back from the GPU for the page to paint. The cost of that choice grows with resolution. At 3840 × 2160, **one copy contains about 31.6 MiB of pixels**.

### Direct presentation

The game worker draws the picture and pauses. That gives the browser a chance to show the canvas. When a refresh arrives, the worker lets the browser finish processing it before starting the next frame.

The GPU may still be finishing the picture. By default, Classic lets **one picture remain unfinished** when the next begins. Letting more pile up would add delay between moving the mouse and seeing the result.

<details>
<summary><strong>How the browser shows the canvas and tracks GPU progress</strong></summary>

The Windows [graphics layer](../../native/source/engine/client/library/clientGraphics/src/win32/Graphics.cpp#L1092-L1096) delegates presentation to the graphics API. With [tearing off by default](../../native/source/engine/client/application/Direct3d9/src/win32/ConfigDirect3d9.cpp#L65-L70), the [browser bridge](../../native/platform/wasm/frame/library_swg_frame.js#L1-L24) aims to match the original Direct3D wait for one refresh.

The [Emscripten build](../../native/app/build-app.sh#L43-L48) enables JavaScript Promise Integration (JSPI) and [runs the game on a pthread](../../native/app/build-app.sh#L89-L91). It transfers `#draw` to that worker. [Direct presentation](../../native/graphics/webgl/draw/PresentBridge.inc#L38-L105) places `#draw` over `#canvas`, which stays on the page for input and focus.

The [renderer](../../native/graphics/webgl/draw/State.inc#L327-L356) inserts a marker called a GPU fence at the end of the picture’s commands, flushes them and [yields](../../native/platform/wasm/frame/FrameYield.cpp#L16-L22). JSPI suspends the WebAssembly call stack in place. The [worker refresh callback](../../native/platform/wasm/frame/library_swg_frame.js#L44-L82) requests the next refresh and wakes the waiting worker. A separate task resumes C++ without waiting for another refresh.

The [GPU fence check](../../native/graphics/webgl/draw/FrameGate.h#L12-L39) normally waits for the picture before the latest one. The worker yields between checks so the browser can update the fence status. If the GPU never signals completion, polling stops after about one second.

</details>

### Copy presentation

When the browser can’t show the worker’s canvas directly, the worker copies pixels into shared memory. The page flips the rows vertically and paints the picture.

This path skips the direct refresh wait but adds copying and synchronization. Only one transfer can be in progress. If the page is still painting when the next picture is ready, the worker skips that transfer.

<details>
<summary><strong>When Classic switches to copying</strong></summary>

If [JSPI is unavailable](../../native/platform/wasm/frame/swg_frame_pre.js), the worker lacks refresh callbacks or the drawing canvas cannot be shown, the renderer can use [pixel readback](../../native/graphics/webgl/draw/PresentBridge.inc#L185-L245). The [page reverses the rows](../../native/graphics/webgl/draw/PresentBridge.inc#L124-L160) and paints the image. Each RGBA8 pixel takes four bytes, so a 4K frame needs `3840 × 2160 × 4 = 33,177,600` bytes.

A failed suspension switches to copying immediately. Classic also switches after three consecutive waits report that a visible canvas has **never** received a refresh. Once the renderer switches, it keeps copying for the rest of the session.

</details>

### Renderer settings

To compare the two paths, change the presentation preference first. Keep the number of unfinished frames and the other settings fixed.

<details>
<summary><strong>Four renderer defaults in the game configuration</strong></summary>

These [engine defaults](../../native/graphics/webgl/draw/State.inc#L302-L310) live in `[Direct3d9]`.

| Key | Default | Effect of changing it |
| --- | ---: | --- |
| `directPresent` | `1` | `0` prefers pixel readback |
| `directUnfinishedFrames` | `1` | `0` waits for the latest fence and reduces CPU and GPU overlap |
| `quietFrameWait` | `0` | `1` uses [asynchronous atomic waits](../../native/platform/wasm/frame/library_swg_frame.js#L178-L210) where available to reduce timer and message traffic |
| `hiddenPause` | `1` | `0` keeps requesting draws while hidden, subject to browser throttling |

</details>

## Hidden tabs

Switch tabs and the browser may stop sending refresh callbacks. During ordinary play, Classic then draws about **one picture per second**. The game keeps updating between pictures so chat, sound and network traffic can continue. Classic keeps drawing throughout scene loads and while a loading screen is visible.

<details>
<summary><strong>How the worker waits and wakes in the background</strong></summary>

The [visibility handler](../../native/platform/wasm/frame/library_swg_frame.js#L144-L155) registers asynchronously. The worker may already be waiting for its first refresh when the page reports that it’s visible. The handler uses `Atomics.exchange` and wakes the worker only when visibility changes. Otherwise the first report could end that wait early.

A [watchdog](../../native/platform/wasm/frame/library_swg_frame.js#L97-L124) releases a stalled refresh wait after roughly one second. While refreshes are absent, the worker aims for a 60 Hz update loop. Showing the page can end a timed wait early. A refresh callback restores ordinary pacing.

Between [hidden draws](../../native/graphics/webgl/draw/HiddenPause.inc#L15-L31), direct mode still checks GPU fences for uploads. Copy mode reads back one pixel to synchronize and sleeps for the remaining interval. The game requests [page and network work](../../native/platform/wasm/frame/FrameYield.cpp#L33-L46) about every 250 ms.

</details>

## Measure a change

Compare the same turn of the camera twice, once with direct presentation and once with copying. **Check which path actually ran.** A request for direct presentation can still produce a recording from the copy path.

<details>
<summary><strong>Compare two browser sessions</strong></summary>

1. Keep the build, display refresh, cap, resolution, scene and camera path the same. Compare `/native/?perf=1&present=direct` with `/native/?perf=1&present=copy` in separate sessions. The URL overrides the preference. Capability checks still apply.
2. On loopback the [recorder writes locally](../../lib/native-perf-log.js), by default in `runtime/perf/`. Look for [samples](../../public/native/perf.mjs#L260-L314) with `src=engine` and `vis=visible`. The `present` field reports `direct` or `readback`. Samples marked `src=page` measure page callbacks. Exclude loading, resizing and tab changes.
3. Repeat the runs. Compare median, 99th percentile and maximum frame times. Test hiding and restoring the tab separately. Confirm that drawing resumes and that input and camera movement remain consistent at each cap.

</details>

<details>
<summary><strong>Check the limiter and recorder without a browser</strong></summary>

Run the offline checks from the repository root with Node.js 24 or later and a host C++ compiler.

```bash
node --test test/native-clock-frame-wait.test.js test/native-browser-objects.test.js \
  test/native-presentation.test.js test/perf-rec-frame-recorder.test.js
```

The [clock fixture](../../test/native-clock-frame-wait.test.js) compiles the real limiter against a simulated clock and checks transitions between uncapped, 60 and 120 FPS. The [worker fixture](../../test/native-browser-objects.test.js) controls refresh and visibility events. The [presentation](../../test/native-presentation.test.js) and [recorder](../../test/perf-rec-frame-recorder.test.js) tests check counter handling. Measuring live frame rates requires a browser.

</details>

### Interpret the counters

Suppose one presentation starts at 0 ms and ends at 6 ms. The next starts at 16 ms. The frame took **16 ms**. It includes 6 ms of presentation and 10 ms of game work and waiting. The cost of the presentation that starts at 16 ms belongs to the next interval.

<details>
<summary><strong>What the three engine counters include</strong></summary>

The [engine counters](../../native/graphics/webgl/draw/PerfBlock.inc#L63-L84) measure from the start of one presentation to the start of the next.

- `presentMs` measures the current presentation, including yields and GPU fence checks. A high value can reflect an intentional wait.
- `game` spans the end of the previous presentation to the start of the current one. It includes any limiter wait.
- `clock` compares accumulated game time with real time over roughly one second. Changes in focus and the cap on long updates can affect it.

</details>

Use the reported frame-time percentile directly. The slowest game update and the slowest presentation can happen in different frames, so adding their percentiles gives a misleading result.

---

[← Rendering](rendering.md)  ·  [The tour](README.md)  ·  [Network and audio →](network-and-audio.md)

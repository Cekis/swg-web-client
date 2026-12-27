# Frame pacing in Classic

[Performance guide](README.md) · [Documentation](../README.md)

Classic starts with a **60 FPS limit** unless [the game configuration](../../native/source/engine/shared/library/sharedFoundation/src/win32/ConfigSharedFoundation.cpp#L96-L101) sets a different value. **Time spent presenting counts toward the limit.** A refresh that consumes the full frame budget leaves no extra sleep at the end of that frame.

[Frame budget](#frame-budget) · [Presentation paths](#presentation-paths) · [Hidden tabs](#hidden-tabs) · [Measure a change](#measure-a-change)

## Frame budget

A cap of `N` FPS gives the whole loop roughly `1000 / N` milliseconds. The table assumes 5 ms have elapsed since the clock sample, including any presentation wait. These are calculated examples with no previous oversleep.

| Cap | Budget | Time left after 5 ms |
| --- | ---: | ---: |
| 60 FPS | 16.67 ms | 11.67 ms |
| 120 FPS | 8.33 ms | 3.33 ms |
| 240 FPS | 4.17 ms | 0 ms |

The display and the limiter can run at different rates. With a 60 FPS cap on a 120 Hz display, reaching the limiter 8.33 ms after the clock sample leaves about 8.33 ms. Reaching it after 17 ms leaves zero. A 60 Hz display still refreshes every 16.67 ms even with a 240 FPS cap.

## Follow one frame

The original Windows loop [pumps messages and updates the clock](../../native/source/engine/shared/library/sharedFoundation/src/win32/Os.cpp#L721-L755). The [browser adapter](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Os.cpp) compiles that same code over the port's Win32 functions. The [game loop](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1122-L1358) reads the elapsed time, updates the world, handles due network work and draws. After presentation it services other work, including video playback, then calls `Clock::limitFrameRate()`.

```mermaid
flowchart TD
    A[Pump messages and sample the clock] --> B[Update the game and draw]
    B --> C{Presentation path}
    C -->|Direct| D[Yield for refresh and check the GPU fence]
    C -->|Copy| E[Send pixels if the page is ready]
    D --> F[Finish the frame and check the deadline]
    E --> F
    F -->|Early| G[Wait for the remaining budget]
    G --> A
    F -->|Late or uncapped| A
```

### Clock time and simulation time

[Clock.cpp](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L288-L349) divides the difference between two `QueryPerformanceCounter` (QPC) samples by the counter frequency. The [browser implementation](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L93-L166) derives ticks from a monotonic clock and reports 10 MHz. The browser can deliver coarser timestamps than those 100 ns units suggest.

The clock accumulates real elapsed time before limiting the game delta. The [client defaults](../../native/patches/game/client/application/SwgClient/src/win32/ClientMain.cpp#L222-L224) set `minFrameRate=1`, which caps one game update at one second. When the message pump reports lost focus, the game keeps the preceding delta for that update.

With `frameRules=1` in `[SharedFoundation]` (the default), [FrameRule](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameRule.h#L40-L62) scales selected per-frame effects. For a delta shorter than 1/66 second it uses `60 × elapsed seconds`. A steady 120 FPS gives half a step and 240 FPS gives a quarter. Longer frames get one step. This keeps [joystick yaw and pitch](../../native/source/engine/client/library/clientGame/src/shared/camera/CockpitCamera.cpp#L638-L655) from applying a full increment on every short frame. The rest of the game still receives elapsed seconds.

### How the limiter waits

The [Windows limiter](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L490-L533) checks the counter repeatedly and can sleep for whole milliseconds. The browser's [Win32 sleep implementation](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L268-L297) rounds up to a timer boundary. The [UI requests a 10 ms period](../../native/source/external/3rd/library/ui/src/win32/UISystemDependancies.cpp#L19), so a short sleep can miss a deadline.

In the browser, `frameWait=1` is the default in `[SharedFoundation]`. The limiter subtracts elapsed QPC time, including the refresh and fence waits, from the target period. [FrameWait](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameWait.h#L31-L136) returns immediately if the deadline has passed. Otherwise it sleeps for part of the remaining time and may spin for up to 5 ms. Spinning trades CPU time for finer timing. Setting `frameWait=0` selects the older loop.

If two of the last 16 sleeps overshoot by more than 4 ms, the worker requests a [1 ms page timer](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L96-L125) to wake it. With assistance active, an oversleep shorter than one frame shortens the next wait.

For **uncapped** operation, set `frameRateLimit=0` in `[SharedFoundation]`. [Startup](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L193-L208) skips all four timer probes while keeping the limiter available. The browser still uses its fixed QPC frequency, so late wake-ups cannot skew clock calibration. A [later cap change](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L421-L455) discards any oversleep from the old limit. Disabling the cap stops the helper timer. When you restore a cap, the limiter learns from actual waits. Refresh and GPU waits still apply in direct mode.

## Presentation paths

The Windows [graphics layer](../../native/source/engine/client/library/clientGraphics/src/win32/Graphics.cpp#L1092-L1096) delegates presentation to the graphics API. With [tearing off by default](../../native/source/engine/client/application/Direct3d9/src/win32/ConfigDirect3d9.cpp#L65-L70), the [browser bridge](../../native/platform/wasm/frame/library_swg_frame.js#L1-L24) targets the original Direct3D wait for one refresh. A browser worker must also return control to its event loop for its canvas to appear.

The [Emscripten build](../../native/app/build-app.sh#L43-L48) enables JavaScript Promise Integration (JSPI). It [runs the game on a pthread](../../native/app/build-app.sh#L89-L91) and transfers the `#draw` canvas to that worker. The page keeps `#canvas` for input and focus.

### Direct presentation

[Direct presentation](../../native/graphics/webgl/draw/PresentBridge.inc#L38-L105) places `#draw` over `#canvas`. The [renderer](../../native/graphics/webgl/draw/State.inc#L327-L356) inserts a GPU fence, flushes commands and calls [the frame yield](../../native/platform/wasm/frame/FrameYield.cpp#L16-L22). JSPI suspends the WebAssembly call stack in place, allowing the worker to process events without copying pixels to the page. The [worker refresh callback](../../native/platform/wasm/frame/library_swg_frame.js#L44-L82) requests the next refresh and wakes the waiter. A separate task resumes the game outside that callback. This keeps the next frame out of the refresh callback without waiting for another refresh.

A [GPU fence](../../native/graphics/webgl/draw/FrameGate.h#L12-L39) marks the end of a picture’s commands. Waiting on it limits how far the game can get ahead of the GPU. By default the worker checks the previous picture's fence, allowing the latest one to remain unfinished. It yields between checks so the browser can update fence status. The polling loop gives up after about one second if the fence never signals.

### Copy presentation

If [JSPI is unavailable](../../native/platform/wasm/frame/swg_frame_pre.js), the worker lacks refresh callbacks or the display canvas cannot be shown, the renderer can use [pixel readback](../../native/graphics/webgl/draw/PresentBridge.inc#L185-L245). The worker reads RGBA pixels into shared memory. The [page flips the rows and paints them](../../native/graphics/webgl/draw/PresentBridge.inc#L124-L160). Only one transfer can be outstanding. If the page is still painting, the worker skips the next transfer.

This avoids the direct refresh wait but adds synchronization and copying. At 3840 × 2160, one RGBA8 image occupies about 31.6 MiB. A failed suspension switches to copy immediately. Three consecutive waits reporting that a visible canvas has **never** received a refresh also trigger a switch for the rest of the session.

### Renderer settings

These are [engine defaults](../../native/graphics/webgl/draw/State.inc#L302-L310) in `[Direct3d9]`.

| Key | Default | Trade-off |
| --- | --- | --- |
| `directPresent` | `1` | Prefer direct presentation. Set `0` to compare readback. |
| `directUnfinishedFrames` | `1` | Set `0` to wait for the latest fence, reducing CPU and GPU overlap. |
| `quietFrameWait` | `0` | Opt into [asynchronous atomic waits](../../native/platform/wasm/frame/library_swg_frame.js#L178-L210) where available to reduce timer and message traffic. |
| `hiddenPause` | `1` | Set `0` to keep requesting draws while hidden. Browser throttling still applies. |

## Hidden tabs

A hidden page may stop receiving refresh callbacks. The [visibility handler](../../native/platform/wasm/frame/library_swg_frame.js#L144-L155) registers asynchronously. The worker may already be waiting when the page first reports that it is visible. An unconditional notification could release that first wait early. The handler now uses `Atomics.exchange` and wakes the worker only on a change.

A [watchdog](../../native/platform/wasm/frame/library_swg_frame.js#L97-L124) releases a stalled refresh wait after roughly one second. While refreshes are absent, the worker aims for a 60 Hz loop. Showing the page can end a timed wait early. A refresh callback restores ordinary pacing.

[Hidden drawing](../../native/graphics/webgl/draw/HiddenPause.inc#L15-L31) normally drops to about one picture per second. Loading screens and scene loading still draw. The game continues updating and requests [page and network work](../../native/platform/wasm/frame/FrameYield.cpp#L33-L46) about every 250 ms. Direct mode still checks fences for uploads. Copy mode reads back one pixel to synchronize and sleeps for the remaining interval.

## Measure a change

Run the offline checks from the repository root with Node.js 24+ and a host C++ compiler.

```bash
node --test test/native-clock-frame-wait.test.js test/native-browser-objects.test.js \
  test/native-presentation.test.js test/perf-rec-frame-recorder.test.js
```

The [clock fixture](../../test/native-clock-frame-wait.test.js) compiles the real limiter against a simulated clock and checks transitions between uncapped, 60 and 120 FPS. The [worker fixture](../../test/native-browser-objects.test.js) controls refresh and visibility events. The [presentation](../../test/native-presentation.test.js) and [recorder](../../test/perf-rec-frame-recorder.test.js) tests check counter handling. To measure frame rates, run the game in a browser.

1. Use the same build, display refresh, cap, resolution, scene and camera path. Compare `/native/?perf=1&present=direct` with `/native/?perf=1&present=copy` in separate sessions. The URL overrides the preference while capability checks still apply.
2. On loopback the [recorder writes locally](../../lib/native-perf-log.js), by default in `runtime/perf/`. Check the [recorder](../../public/native/perf.mjs#L260-L314) for `src=engine`, `vis=visible` and the actual mode in `present` (`direct` or `readback`). Samples marked `src=page` measure page callbacks. Exclude loading, resizing and tab changes.
3. Compare median, 99th percentile and maximum frame times over repeated runs. Test hide and restore separately. Confirm that drawing resumes and that input and camera movement remain consistent at each cap.

### Interpret the counters

The [engine counters](../../native/graphics/webgl/draw/PerfBlock.inc#L63-L84) measure frame time from the start of one presentation to the start of the next.

- `presentMs` measures the current presentation, including any yield and GPU fence checks. A high value can reflect an intentional wait.
- `game` spans the previous presentation's end to the current one's start. It includes any limiter wait.
- `clock` compares accumulated game time with real time over roughly one second. Focus transitions and long-frame clamping can affect it.

Frame time covers the **previous** presentation plus the current game interval. Use the reported frame-time percentile directly. Adding the two component percentiles gives a misleading result.

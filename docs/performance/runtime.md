<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/freighter.webp" width="100%" alt="The offset cockpit of a YT-1300 freighter stands out against a dark sky in the Yavin system.">
</div>

[Inside the port](README.md)  /  **01** of 08

# From desktop C++ to a browser tab

Click while a model loads. The page can take your input even as the picture holds still. The game may act on it a frame later.

The desktop C++ loop runs until you quit. Give it the browser’s main thread and the next click has nowhere to go. Classic puts the loop on a worker that can pause to let the browser show each frame.

[Follow startup](#follow-startup) · [Trace a wait](#trace-a-wait) · [Check pointer widths](#check-pointer-widths) · [Run the checks](#run-the-checks)

## Follow startup

Before the first C++ file request, the page restores your profile and registers the game archives in your installation.

**Two canvases share one rectangle.** The page takes input on `#canvas`. The worker draws on `#draw`. Clicks reach the same surface whether the browser shows the drawing directly or the page paints a copy.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/worker-map-compact.svg">
  <img src="../assets/worker-map.svg" alt="The browser page starts the game pthread with callMain and queues input in shared Wasm memory. The game reads events and exchanges work with archive and network workers through memory. WebGL draws to #draw, which the browser shows after a yield. For the fallback, the game reads back pixels and the page paints the copy.">
</picture>

[Archive reads](asset-streaming.md) and [network traffic](network-and-audio.md) can continue on their own workers while the game waits for a model. The game collects the results when it resumes.

<details>
<summary><strong>From the launch page to the C++ game loop</strong></summary>

1. The [gateway](../../lib/native-app.js#L268-L280) sends isolation headers. [Browser startup](../../public/native/boot.mjs#L1784-L1801) checks `crossOriginIsolated` and, when the launcher advertises Memory64, probes for shared 64-bit WebAssembly memory.
2. The page instantiates `SwgClient.mjs`. The build flag `-sINVOKE_RUN=0` keeps C++ from starting early. Once the profile and archives are ready, the page calls [`Module.callMain(launchArgs)`](../../public/native/boot.mjs#L2157-L2182). It catches a rejected promise without waiting for the game to exit.
3. On the worker, [`main`](../../native/app/src/WinMainStartup.cpp) quotes arguments using Windows rules. [`WinMain`](../../native/patches/game/client/application/SwgClient/src/win32/WinMain.cpp#L134-L145) sets the memory budget. [`ClientMain`](../../native/patches/game/client/application/SwgClient/src/win32/ClientMain.cpp#L405-L430) installs the game systems and enters [`Game::run`](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1082-L1095).

The linker flag `-sOFFSCREENCANVASES_TO_PTHREAD=#draw` transfers the drawing surface to the worker. The page keeps control of [input and focus](../../native/platform/wasm/win32/js/library_swg_win32.js#L5-L12), visibility changes, fullscreen requests and startup errors.

</details>

## Trace a wait

Three calls can hold C++ at the same line. To trace a wait, ask **which thread can still do useful work**.

| What the game needs | What happens while it waits |
| --- | --- |
| A signal from another thread | The worker sleeps until the signal arrives or the wait times out |
| A browser input listener | The page attaches it while the worker waits |
| A display refresh | The worker handles browser events while C++ pauses |

That last pause makes direct presentation possible. The browser shows the canvas and the game resumes on the next line of C++. Neither side needs a full-frame copy.

<details>
<summary><strong>How the three calls work</strong></summary>

- [`WaitForSingleObject`](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L1426-L1502) takes the same path as a multiple-object wait in the Win32 adapter. The worker sleeps on a pthread condition variable.
- [`swg_win32_js_attach`](../../native/platform/wasm/win32/js/library_swg_win32.js#L459-L466) asks the browser’s main thread to attach the DOM listeners and waits for a reply.
- [`swg_frame_yield`](../../native/platform/wasm/frame/FrameYield.cpp#L8-L24) suspends the WebAssembly stack. The worker’s event loop can run until the game resumes at the call site.

The production build enables [JavaScript Promise Integration](../../native/app/build-app.sh#L43-L51) (JSPI) with `-sJSPI=1` and compiles the renderer with [`SWG_DIRECT_PRESENT`](../../native/graphics/webgl/build.sh#L12-L16). The [presentation bridge](../../native/graphics/webgl/draw/PresentBridge.inc#L196-L215) calls `swg_frame_yield`. Its [`swg_frame_js_yield` import](../../native/platform/wasm/frame/library_swg_frame.js#L167-L176) declares `__async: true`. On a visible page, the worker’s `requestAnimationFrame` callback normally lets the game resume.

Without JSPI, [startup shims](../../native/platform/wasm/frame/swg_frame_pre.js) let the loader continue and flag suspension as unavailable. The renderer can [read pixels into a shared buffer](../../native/graphics/webgl/draw/PresentBridge.inc#L214-L246) for the page to paint. Both paths require shared Memory64.

</details>

[Frame pacing](frame-pacing.md#presentation-paths) explains the cost of that copy and what happens when refreshes stop.

## Check pointer widths

Both builds use 64-bit pointers. A C++ `long` takes four bytes on Windows and eight in Wasm64. A Windows `LONG` stays at four. Choose the wrong type and the two sides can disagree about where the next field begins.

<details>
<summary><strong>Windows types and the compiler settings that preserve them</strong></summary>

Windows x64 uses LLP64. Wasm64 uses LP64. The [Win32 definitions](../../native/platform/engine/shared/library/sharedFoundation/src/linux/WasmWin32Types.h#L139-L157) check the required widths at compile time.

| Type | Windows x64 | Classic Wasm64 |
| --- | ---: | ---: |
| C++ `long` | 32 bits | 64 bits |
| `LONG`, `DWORD`, `HRESULT` | 32 bits | 32 bits |
| Pointer, `SIZE_T`, `WPARAM`, `LPARAM` | 64 bits | 64 bits |
| [`wchar_t`](../../native/platform/wasm/include/SwgWasmWchar.h) | 16 bits | 16 bits |

The [Classic build](../../native/build-classic.sh#L42-L74) uses Emscripten 7.0.5. The [overlay](../../native/overlay.sh) applies `platform` and then `patches` over `native/source`. The [browser OS adapter](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Os.cpp), for example, runs the Windows message pump against the replacement API. The [freeze step](../../native/freeze64.sh) copies overrides, STLport headers and compiler flags, leaving base sources linked to the checkout.

The [compiler flags](../../native/flags.sh) retain GNU C++14, delayed template parsing and Microsoft extensions. The engine builds with `-fwasm-exceptions`, `-msimd128`, `-pthread` and `-sMEMORY64=1`.

</details>

### Follow an address past 4 GiB

Store a file name **128 bytes past 4 GiB**. If JavaScript trims the address to 32 bits, the write lands at byte 128. A valid name can overwrite unrelated game data near the start of memory.

<details>
<summary><strong>How archive registration handles high addresses and memory growth</strong></summary>

The [high-address test](../../test/native-memory64.test.js#L38-L48) simulates an allocation at `0x100000080n`. With loose files present, the archive ID begins 260 bytes later at `0x100000184n`.

[`bindArchives`](../../public/native/boot.mjs#L58-L91) keeps the allocator’s pointer type for native calls. Before writing to a typed array, it checks that JavaScript can represent the entire range exactly. Registration can grow memory, so each new registration fetches a fresh `HEAPU8` view.

Selected exports use `-sSIGNATURE_CONVERSIONS`. A JavaScript `Number` alone cannot establish pointer width. The [gateway inspects the module’s memory import](../../lib/native-width.js).

</details>

## Read the memory and thread limits

Classic starts with **256 MiB** of shared WebAssembly memory and can grow to **16 GiB**. The game uses a separate, smaller budget to decide when to reclaim space.

On a device reporting 8 GiB, the game budgets 6 GiB by default. Once tracked allocations exceed 90% of that target, it can reclaim templates, terrain and animation data. The browser and GPU also need memory, so available space can run out sooner.

<details>
<summary><strong>Worker pool, stack sizes and memory limits</strong></summary>

The [production link](../../native/app/build-app.sh#L85-L94) prepares 23 workers and allows the pool to grow. The game thread and each default pthread get a 1 MiB stack. The build forbids blocking waits on the page’s main thread.

| Setting | Build flags |
| --- | --- |
| Initial memory | `-sINITIAL_MEMORY=256MB` |
| Growth | `-sALLOW_MEMORY_GROWTH=1`, `-sMAXIMUM_MEMORY=16GB` |
| Game thread | `-sPROXY_TO_PTHREAD=1` |
| Page thread | `-sALLOW_BLOCKING_ON_MAIN_THREAD=0` |
| Worker pool | `-sPTHREAD_POOL_SIZE=23`, `-sPTHREAD_POOL_SIZE_STRICT=0` |
| Stacks | `-sSTACK_SIZE=1048576`, `-sDEFAULT_PTHREAD_STACK_SIZE=1048576` |

The [memory adapter](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L2940-L2974) supplies the device estimate. In the 8 GiB example, [`WinMain`](../../native/patches/game/client/application/SwgClient/src/win32/WinMain.cpp#L50-L77) takes 75% of that figure. The [game’s cleanup routine](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L460-L478) compares tracked allocations with the resulting target.

</details>

## Run the checks

For a slow launch, inspect `globalThis.__swgBootTelemetry` in the browser console. Compare `moduleInitMs` for module startup, `profileMs` for restoring settings and `archiveBindMs` for registering game files.

<details>
<summary><strong>Check memory width, heap growth, worker startup and boot telemetry</strong></summary>

Run the offline tests from the repository root with Node.js 24 or later.

```sh
node --test test/native-width.test.js test/native-memory64.test.js test/native-start-threads.test.js test/native-boot-telemetry.test.js
```

These tests simulate worker delays and high addresses. The [full build](../../native/README.md#what-gets-built) also checks format strings for width mismatches, verifies the linked module’s shared Memory64 import and calls `WebAssembly.validate`.

</details>

---

[← Native and web](desktop-and-web.md)  ·  [The tour](README.md)  ·  [Camera →](input-and-camera.md)

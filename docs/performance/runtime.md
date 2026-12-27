<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/runtime.webp" width="100%" alt="Light falls between two turbine rotors inside an engine hall.">

[Inside the port](README.md)  /  **01** of 08

# From desktop C++ to a browser tab

The desktop client enters a loop and stays there until you quit. Put that loop on the browser’s main thread and the page can’t even handle the next click.

Classic gives the C++ loop its own worker. That solves the input problem, but the worker still has to pause at just the right moment for the browser to show the picture.

[Follow startup](#follow-startup) · [Trace a wait](#trace-a-wait) · [Check pointer widths](#check-pointer-widths) · [Run the checks](#run-the-checks)

## Follow startup

Before the game can draw its first frame, the page restores your profile and registers the archives in your installation. By the time the C++ loop starts, it knows where to find the game files.

Two canvases share the same rectangle on the page. **`#canvas` takes input. The worker draws on `#draw`.** A click goes to the same surface whether the browser shows the image directly or the page paints a copy.

```mermaid
flowchart TD
    Page["Browser main thread · DOM, focus, input and startup"]
    Game["Game pthread · C++ loop and WebGL 2"]
    Heap["Shared Wasm memory · queues and buffers"]
    IO["Archive reader and loader workers"]
    Net["Network worker"]
    Canvas["OffscreenCanvas · #draw"]
    Page -->|callMain starts the game| Game
    Page -->|Queue input| Heap
    Game <-->|Read events and exchange work| Heap
    Heap <--> IO
    Heap <--> Net
    Game -->|Draw| Canvas
    Canvas -->|Direct presentation after yield| Screen["Browser display"]
    Game -->|Fallback pixel readback| Page
    Page -->|Paint fallback image| Screen
```

A long wait for a model can hold up the game while the page keeps taking input. [Archive reads](asset-streaming.md) and [network traffic](network-and-audio.md) can progress independently. The game picks up the results when it runs again.

<details>
<summary><strong>From the launch page to the C++ game loop</strong></summary>

1. The [gateway](../../lib/native-app.js#L268-L280) sends isolation headers. [Browser startup](../../public/native/boot.mjs#L1784-L1801) checks `crossOriginIsolated` and probes shared 64-bit WebAssembly memory when the launcher advertises it.
2. The page instantiates `SwgClient.mjs`. The build uses `-sINVOKE_RUN=0` to delay C++ startup until the profile and archives are ready. The page invokes [`Module.callMain(launchArgs)`](../../public/native/boot.mjs#L2157-L2182) and handles any promise rejection without waiting for the game to exit.
3. On the worker, [`main`](../../native/app/src/WinMainStartup.cpp) quotes arguments using Windows rules. [`WinMain`](../../native/patches/game/client/application/SwgClient/src/win32/WinMain.cpp#L134-L145) sets the memory budget. [`ClientMain`](../../native/patches/game/client/application/SwgClient/src/win32/ClientMain.cpp#L405-L430) installs the game systems and enters [`Game::run`](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1082-L1095).

The linker flag `-sOFFSCREENCANVASES_TO_PTHREAD=#draw` transfers the drawing surface to the game worker. The page handles [input and focus](../../native/platform/wasm/win32/js/library_swg_win32.js#L5-L12), visibility changes, fullscreen requests and startup errors.

</details>

## Trace a wait

Three calls can look much the same in C++. In each case the next line waits until the call returns. What matters is **who can work in the meantime**.

| What the game needs | What happens while it waits |
| --- | --- |
| A signal from another thread | The worker sleeps until the signal or a timeout |
| A listener for browser input | The page attaches the listener while the worker waits |
| A display refresh | The worker can run browser events while C++ pauses |

The last case makes direct presentation possible. Once the renderer hands off a picture, the browser can show it and the game can continue at the next line of C++. Neither side needs to copy the whole picture.

<details>
<summary><strong>How the three calls work</strong></summary>

- [`WaitForSingleObject`](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L1426-L1502) uses the Win32 adapter’s multiple-object wait code. A blocked worker sleeps on a pthread condition variable.
- [`swg_win32_js_attach`](../../native/platform/wasm/win32/js/library_swg_win32.js#L459-L466) sends a synchronous request to the browser’s main thread to attach DOM listeners.
- [`swg_frame_yield`](../../native/platform/wasm/frame/FrameYield.cpp#L8-L24) suspends the WebAssembly call stack. The worker’s event loop can run until the game resumes at the call site.

The production build enables [JavaScript Promise Integration](../../native/app/build-app.sh#L43-L51) (JSPI) with `-sJSPI=1` and compiles the renderer with [`SWG_DIRECT_PRESENT`](../../native/graphics/webgl/build.sh#L12-L16). The [presentation bridge](../../native/graphics/webgl/draw/PresentBridge.inc#L196-L215) calls `swg_frame_yield`. The [`swg_frame_js_yield` import](../../native/platform/wasm/frame/library_swg_frame.js#L167-L176) declares `__async: true`. On a visible page the game normally resumes after the worker’s `requestAnimationFrame` callback.

If JSPI is unavailable, [startup shims](../../native/platform/wasm/frame/swg_frame_pre.js) let the loader continue and mark suspension unavailable. The renderer can then [read pixels into a shared buffer](../../native/graphics/webgl/draw/PresentBridge.inc#L214-L246) for the page to paint. This path still requires shared Memory64.

</details>

[Frame pacing](frame-pacing.md#presentation-paths) covers the cost of copying a frame and what happens when refreshes stop.

## Check pointer widths

Both builds use 64-bit pointers. A C++ `long` doubles in size on the way from Windows to WebAssembly, but a Windows `LONG` stays 32 bits. That distinction matters whenever two parts of the program need to agree on the layout of a record.

<details>
<summary><strong>Windows types and the compiler settings that preserve them</strong></summary>

Windows x64 uses the LLP64 data model. Wasm64 uses LP64. The [Win32 definitions](../../native/platform/engine/shared/library/sharedFoundation/src/linux/WasmWin32Types.h#L139-L157) check the required sizes at compile time.

| Type | Windows x64 | Classic Wasm64 |
| --- | ---: | ---: |
| C++ `long` | 32 bits | 64 bits |
| `LONG`, `DWORD`, `HRESULT` | 32 bits | 32 bits |
| Pointer, `SIZE_T`, `WPARAM`, `LPARAM` | 64 bits | 64 bits |
| [`wchar_t`](../../native/platform/wasm/include/SwgWasmWchar.h) | 16 bits | 16 bits |

The [Classic build](../../native/build-classic.sh#L42-L74) uses Emscripten 7.0.5. The [overlay](../../native/overlay.sh) starts with `native/source`, applies `platform`, then `patches`. For example, the [browser OS adapter](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Os.cpp) includes the Windows message pump over the replacement API. The [freeze step](../../native/freeze64.sh) copies the overrides, STLport headers and compiler flags. Base source files remain linked to the checkout.

The [compiler flags](../../native/flags.sh) preserve GNU C++14, delayed template parsing and Microsoft extensions. The engine uses `-fwasm-exceptions`, `-msimd128`, `-pthread` and `-sMEMORY64=1`.

</details>

### Follow an address past 4 GiB

Suppose the game reserves space for a file name **128 bytes past 4 GiB**. If JavaScript cuts the address down to 32 bits, the name lands at byte 128 near the start of memory. A perfectly valid file name could overwrite unrelated game data.

<details>
<summary><strong>How archive registration handles high addresses and memory growth</strong></summary>

The [high-address test](../../test/native-memory64.test.js#L38-L48) simulates an allocation at `0x100000080n`. With loose files present, the archive ID starts 260 bytes later at `0x100000184n`.

[`bindArchives`](../../public/native/boot.mjs#L58-L91) preserves the allocator’s pointer type for native calls. For typed array writes, it checks that JavaScript numbers can represent the whole range exactly. A registration may grow memory, so the next one fetches a fresh `HEAPU8` view.

Selected exports use `-sSIGNATURE_CONVERSIONS`. Seeing a JavaScript `Number` alone cannot tell you how wide the pointer is. The [gateway inspects the module’s memory import](../../lib/native-width.js).

</details>

## Read the memory and thread limits

Classic starts with **256 MiB** of shared WebAssembly memory. The build lets it grow to **16 GiB**. The game has its own, smaller budget for deciding when to free space.

On a device that reports 8 GiB, the default game budget is 6 GiB. Once tracked allocations exceed 90% of that target, the game can reclaim templates, terrain and animation data. Browser and GPU allocations can still exhaust available memory.

<details>
<summary><strong>Worker pool, stack sizes and memory limits</strong></summary>

The [production link](../../native/app/build-app.sh#L85-L94) prepares 23 workers and lets the pool expand. The game and each default pthread get a 1 MiB stack. The build disallows blocking waits on the browser’s main thread.

| Setting | Build flags |
| --- | --- |
| Initial memory | `-sINITIAL_MEMORY=256MB` |
| Growth | `-sALLOW_MEMORY_GROWTH=1`, `-sMAXIMUM_MEMORY=16GB` |
| Game thread | `-sPROXY_TO_PTHREAD=1` |
| Page thread | `-sALLOW_BLOCKING_ON_MAIN_THREAD=0` |
| Worker pool | `-sPTHREAD_POOL_SIZE=23`, `-sPTHREAD_POOL_SIZE_STRICT=0` |
| Stacks | `-sSTACK_SIZE=1048576`, `-sDEFAULT_PTHREAD_STACK_SIZE=1048576` |

The [memory adapter](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L2940-L2974) supplies the device estimate. [`WinMain`](../../native/patches/game/client/application/SwgClient/src/win32/WinMain.cpp#L50-L77) uses 75% of that figure in the 8 GiB example. The [game’s cleanup routine](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L460-L478) compares its own tracked allocations with the target.

</details>

## Run the checks

For a slow launch, compare `moduleInitMs`, `profileMs` and `archiveBindMs` in `globalThis.__swgBootTelemetry`. They separate time spent starting the module, restoring your settings and registering game files.

<details>
<summary><strong>Check memory width, heap growth, worker startup and boot telemetry</strong></summary>

From the repository root with Node.js 24 or later, run the offline tests.

```sh
node --test test/native-width.test.js test/native-memory64.test.js test/native-start-threads.test.js test/native-boot-telemetry.test.js
```

These tests simulate worker delays and high addresses. The [full build](../../native/README.md#what-gets-built) separately checks format strings for width mismatches, verifies the linked module’s shared Memory64 import and calls `WebAssembly.validate`.

</details>

---

[← Native and web](desktop-and-web.md)  ·  [The tour](README.md)  ·  [Camera →](input-and-camera.md)

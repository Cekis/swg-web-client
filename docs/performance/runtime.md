# From desktop C++ to a browser tab

[Performance guide](README.md) · [Native vs. web](desktop-and-web.md) · [Documentation](../README.md)

The most revealing line in the port is [`while (!isOver())`](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1082-L1095). That loop can run for hours. Put it on the browser’s main thread and the page would stop handling input. Move it to a worker and a second problem appears. **When does the worker return to its own event loop so the browser can show the frame?**

Classic gives the C++ game a worker, then lets it yield at presentation. The two decisions solve different problems.

[Follow startup](#follow-startup) · [Trace a wait](#trace-a-wait) · [Check pointer widths](#check-pointer-widths) · [Run the checks](#run-the-checks)

## Follow startup

1. The [gateway](../../lib/native-app.js#L268-L280) sends isolation headers. [Browser startup](../../public/native/boot.mjs#L1784-L1801) checks `crossOriginIsolated` and probes shared 64-bit WebAssembly memory when the launcher advertises it.
2. The page instantiates `SwgClient.mjs`, restores the profile and binds the archives. The link sets `-sINVOKE_RUN=0` so C++ waits for that setup. The page calls [`Module.callMain(launchArgs)`](../../public/native/boot.mjs#L2157-L2182) and handles promise rejection without waiting for the game to exit.
3. On the game worker, [`main`](../../native/app/src/WinMainStartup.cpp) quotes the arguments using Windows rules. [`WinMain`](../../native/patches/game/client/application/SwgClient/src/win32/WinMain.cpp#L134-L145) chooses the memory budget. [`ClientMain`](../../native/patches/game/client/application/SwgClient/src/win32/ClientMain.cpp#L405-L430) installs the game systems and enters `Game::run`.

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

The page keeps `#canvas` for [input and focus](../../native/platform/wasm/win32/js/library_swg_win32.js#L5-L12). It also handles visibility changes, fullscreen requests and startup errors. The link transfers `#draw` to the game worker with `-sOFFSCREENCANVASES_TO_PTHREAD=#draw`. [Archive reads](asset-streaming.md) and [network traffic](network-and-audio.md) can progress while the game is busy.

## Trace a wait

A desktop call that looks synchronous in C++ can take three different paths.

| Call | What happens |
| --- | --- |
| [`WaitForSingleObject`](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L1426-L1502) | The Win32 adapter uses the multiple-object wait code. A blocked worker sleeps on a pthread condition variable until signalled or timed out. |
| [`swg_win32_js_attach`](../../native/platform/wasm/win32/js/library_swg_win32.js#L459-L466) | A synchronous proxy asks the browser main thread to attach DOM listeners. The calling worker waits for the page. |
| [`swg_frame_yield`](../../native/platform/wasm/frame/FrameYield.cpp#L8-L24) | An asynchronous JavaScript import suspends the game’s Wasm stack. The worker can service its event loop before C++ resumes at the call site. |

The production build enables [JavaScript Promise Integration](../../native/app/build-app.sh#L43-L51) with `-sJSPI=1` and compiles the renderer with [`SWG_DIRECT_PRESENT`](../../native/graphics/webgl/build.sh#L12-L16). In direct mode the [presentation bridge](../../native/graphics/webgl/draw/PresentBridge.inc#L196-L215) calls `swg_frame_yield`. Its [`swg_frame_js_yield` import](../../native/platform/wasm/frame/library_swg_frame.js#L167-L176) declares `__async: true`. On a visible page it normally resumes after the worker’s `requestAnimationFrame` callback. The browser can display the canvas without a full pixel readback.

If the browser lacks JSPI, [startup shims](../../native/platform/wasm/frame/swg_frame_pre.js) keep the loader usable and mark suspension unavailable. The renderer can then [read pixels into a shared buffer](../../native/graphics/webgl/draw/PresentBridge.inc#L214-L246) for the page to paint. This fallback still requires shared Memory64. See [frame pacing](frame-pacing.md#presentation-paths) for refresh failures and hidden tabs.

## Check pointer widths

The [Classic build](../../native/build-classic.sh#L42-L74) uses Emscripten 7.0.5. [The overlay](../../native/overlay.sh) starts with `native/source`, applies `platform`, then `patches`. For example, the [browser OS adapter](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Os.cpp) includes the Windows message pump over the replacement API. [The freeze step](../../native/freeze64.sh) copies the overrides, STLport headers and compiler flags. Base source files remain linked to the checkout.

[Compiler flags](../../native/flags.sh) preserve GNU C++14, delayed template parsing and Microsoft extensions. The engine uses `-fwasm-exceptions`, `-msimd128`, `-pthread` and `-sMEMORY64=1`. Windows x64 uses LLP64 and Wasm64 uses LP64. The difference matters for `long`. The [Win32 definitions](../../native/platform/engine/shared/library/sharedFoundation/src/linux/WasmWin32Types.h#L139-L157) enforce the resulting application binary interface at compile time.

| Type | Windows x64 | Classic Wasm64 |
| --- | ---: | ---: |
| C++ `long` | 32 bits | 64 bits |
| `LONG`, `DWORD`, `HRESULT` | 32 bits | 32 bits |
| Pointer, `SIZE_T`, `WPARAM`, `LPARAM` | 64 bits | 64 bits |
| [`wchar_t`](../../native/platform/wasm/include/SwgWasmWchar.h) | 16 bits | 16 bits |

### Follow an address past 4 GiB

The [high-address test](../../test/native-memory64.test.js#L38-L48) simulates an allocation at `0x100000080n`, exactly 128 bytes past 4 GiB. With loose files present, the archive ID starts 260 bytes later at `0x100000184n`. A 32-bit conversion would put the name at byte 128, overwriting unrelated data.

[`bindArchives`](../../public/native/boot.mjs#L58-L91) preserves the allocator’s pointer type for native calls. It checks that the staging range fits exactly in JavaScript numbers and reacquires `HEAPU8` before each write because memory can grow. Selected exports use `-sSIGNATURE_CONVERSIONS`, so a JavaScript `Number` alone cannot tell you the pointer width. The [gateway checks the module’s memory import](../../lib/native-width.js).

## Read the memory and thread limits

The [production link](../../native/app/build-app.sh#L85-L94) sets these defaults.

| Setting | Effect |
| --- | --- |
| `-sINITIAL_MEMORY=256MB`, `-sALLOW_MEMORY_GROWTH=1`, `-sMAXIMUM_MEMORY=16GB` | Shared linear memory starts at 256 MiB and can grow up to 16 GiB. |
| `-sPROXY_TO_PTHREAD=1`, `-sALLOW_BLOCKING_ON_MAIN_THREAD=0` | The game runs on a pthread. Blocking waits on the browser main thread are disallowed. |
| `-sPTHREAD_POOL_SIZE=23`, `-sPTHREAD_POOL_SIZE_STRICT=0` | The loader prepares 23 workers. The pool can expand. |
| `-sSTACK_SIZE=1048576`, `-sDEFAULT_PTHREAD_STACK_SIZE=1048576` | The game and default pthread stacks each get 1 MiB. |

**The game’s cache budget is smaller.** If [the memory adapter](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L2940-L2974) sees an 8 GiB device estimate, [the default target](../../native/patches/game/client/application/SwgClient/src/win32/WinMain.cpp#L50-L77) is 75% of that, or 6 GiB. [Game cleanup](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L460-L478) can reclaim templates, terrain and animation data when tracked allocations exceed 90% of the target. Browser and GPU allocations can still exhaust host memory.

## Run the checks

From the repository root with Node.js 24 or later, run the width, heap growth, worker startup and boot telemetry tests.

```sh
node --test test/native-width.test.js test/native-memory64.test.js test/native-start-threads.test.js test/native-boot-telemetry.test.js
```

These tests simulate worker delays and high addresses. The [full build](../../native/README.md#what-gets-built) separately checks format strings for width mismatches, verifies the linked module’s shared Memory64 import and calls `WebAssembly.validate`. To investigate a slow launch, compare `moduleInitMs` with `profileMs` and `archiveBindMs` in `globalThis.__swgBootTelemetry`.

**Next** · [Move the camera →](input-and-camera.md)

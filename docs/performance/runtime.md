# WebAssembly runtime

The Web Client runs the desktop game loop on an Emscripten pthread. The page can receive input while the worker loads assets or draws a frame, but the game acts on a click only when it next processes input.

[Startup sequence](#startup-sequence) · [Thread waits](#thread-waits) · [Windows and Wasm64 data types](#windows-and-wasm64-data-types) · [Runtime diagnostics](#runtime-diagnostics)

## Startup sequence

Before starting C++, the page checks browser support, loads the WebAssembly module, restores the profile and registers the selected archives.

The page receives input on `#canvas` and the worker renders to `#draw`. The canvases share a rectangle, so pointer coordinates stay consistent whether the browser displays `#draw` directly or the page paints a copy.

![The browser page starts the game pthread with callMain and queues input in shared Wasm memory. The game reads events and exchanges work with archive and network workers through memory. WebGL draws to #draw, which the browser shows after a yield. For the fallback, the game reads back pixels and the page paints the copy.](../assets/worker-map.svg)

The [archive reader](asset-streaming.md) and [network code](network-and-audio.md) can transfer data on their own workers. The game thread must resume before it can apply the results to the scene.

<details>
<summary><strong>Entry points</strong></summary>

1. The [gateway](../../lib/native-app.js#L283-L297) sends cross-origin isolation headers. The [startup checks](../../public/native/boot.mjs#L2039-L2056) require `crossOriginIsolated` and probe for shared 64-bit WebAssembly memory when the gateway advertises Memory64.
2. With `-sINVOKE_RUN=0`, the page can instantiate `SwgClient.mjs` without starting the game. Once the profile and archives are ready, it calls [`Module.callMain(launchArgs)`](../../public/native/boot.mjs#L2451-L2459) and handles any rejection without waiting for the game to exit.
3. On the worker, [`main`](../../native/app/src/WinMainStartup.cpp) quotes arguments using Windows command-line rules. [`WinMain`](../../native/patches/game/client/application/SwgClient/src/win32/WinMain.cpp#L134-L145) sets the memory budget. [`ClientMain`](../../native/patches/game/client/application/SwgClient/src/win32/ClientMain.cpp#L405-L430) installs the game systems and enters [`Game::run`](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1082-L1095).

The linker flag `-sOFFSCREENCANVASES_TO_PTHREAD=#draw` transfers the drawing surface to the worker. The page handles [input and focus](../../native/platform/wasm/win32/js/library_swg_win32.js#L5-L12), visibility changes, fullscreen requests and startup errors.

</details>

## Thread waits

The game thread can block on a Win32 object, wait for the browser to attach input handlers, or yield during frame presentation.

| Call | What allows the game to continue |
| --- | --- |
| `WaitForSingleObject` | The object becomes signaled or the wait times out. |
| `swg_win32_js_attach` | The page returns after attaching input listeners. |
| `swg_frame_yield` | A refresh normally lets the worker resume C++ in a later task. |

During `swg_frame_yield`, the worker’s event loop runs while the WebAssembly stack is suspended. That lets the browser display the worker’s canvas without a full-frame copy.

<details>
<summary><strong>Condition variables, proxy calls and JSPI</strong></summary>

- [`WaitForSingleObject`](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L1426-L1502) uses the Win32 adapter’s multiple-object wait. A blocking wait sleeps on a pthread condition variable.
- [`swg_win32_js_attach`](../../native/platform/wasm/win32/js/library_swg_win32.js#L459-L466) is a synchronous proxy call. A busy page can delay the worker here.
- [`swg_frame_yield`](../../native/platform/wasm/frame/FrameYield.cpp#L8-L24) calls an asynchronous JavaScript import. Its promise suspends C++ while the worker processes events.

The [production link](../../native/app/build-app.sh#L68-L72) enables JavaScript Promise Integration (JSPI) with `-sJSPI=1`. The renderer builds with [`SWG_DIRECT_PRESENT`](../../native/graphics/webgl/build.sh#L12-L16). The [presentation bridge](../../native/graphics/webgl/draw/PresentBridge.inc#L203-L217) calls `swg_frame_yield`, which invokes the [`swg_frame_js_yield` import](../../native/platform/wasm/frame/library_swg_frame.js#L213-L222), declared `__async: true`. On a visible page, the worker normally receives a `requestAnimationFrame` callback and resumes C++ in a separate task. The callback cannot establish when the frame reached the display.

Without JSPI, [startup shims](../../native/platform/wasm/frame/swg_frame_pre.js) let the module load and mark suspension as unavailable. The renderer uses [pixel readback](../../native/graphics/webgl/draw/PresentBridge.inc#L218-L255) to fill a shared buffer for the page to paint. This fallback still requires shared Memory64.

</details>

[Frame pacing](frame-pacing.md#presentation-paths) covers the cost of readback and the fallback when refresh callbacks stop.

## Windows and Wasm64 data types

Windows x64 and Wasm64 both use 64-bit pointers. A C++ `long` occupies four bytes on Windows and eight in Wasm64. Substituting `long` for a Windows `LONG` can therefore shift every later field in a shared structure.

<details>
<summary><strong>Type widths</strong></summary>

The Windows x64 data model is LLP64. Wasm64 uses LP64. The [Win32 type definitions](../../native/platform/engine/shared/library/sharedFoundation/src/linux/WasmWin32Types.h#L139-L157) enforce the expected widths at compile time.

| Type | Windows x64 | Web Client (Wasm64) |
| --- | ---: | ---: |
| C++ `long` | 32 bits | 64 bits |
| `LONG`, `DWORD`, `HRESULT` | 32 bits | 32 bits |
| Pointer, `SIZE_T`, `WPARAM`, `LPARAM` | 64 bits | 64 bits |
| [`wchar_t`](../../native/platform/wasm/include/SwgWasmWchar.h) | 16 bits | 16 bits |

The [Web Client build](../../native/build-web.sh#L55-L88) uses Emscripten 7.0.5. The [source overlay](../../native/overlay.sh) applies `platform` and then `patches` over `native/source`. For example, the [browser OS adapter](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Os.cpp) runs the Windows message pump against the replacement API. The [freeze step](../../native/freeze64.sh) copies overrides, STLport headers and compiler flags. Base files remain linked to the checkout and can still change during compilation.

The [compiler flags](../../native/flags.sh) retain GNU C++14, delayed template parsing and Microsoft extensions. Engine compilation includes `-fwasm-exceptions`, `-msimd128`, `-pthread` and `-sMEMORY64=1`.

</details>

### Addresses above 4 GiB

Staging an archive name **128 bytes above 4 GiB** gives it the address `0x100000080`. Truncating it to 32 bits leaves `0x80`. A write can then succeed at byte 128 and corrupt unrelated game data.

<details>
<summary><strong>Archive pointers after memory growth</strong></summary>

The [high-address test](../../test/native-memory64.test.js#L38-L48) simulates an allocation at `0x100000080n`. With loose files present, the staging buffer reserves 260 bytes for the name, placing the ID at `0x100000184n`.

[`bindArchives`](../../public/native/boot.mjs#L58-L91) preserves the allocator’s pointer type for native calls. For typed-array writes it converts the address to a `Number` and checks that the whole allocation fits the current heap and JavaScript’s exact integer range. A registration can grow memory, so the next one reads `HEAPU8` again.

With `-sSIGNATURE_CONVERSIONS`, some exports accept a JavaScript `Number` for a 64-bit pointer. The [gateway’s width check](../../lib/native-width.js) inspects the module’s memory import directly.

</details>

## Memory and thread limits

The Web Client starts with **256 MiB** of shared WebAssembly memory and can grow to **16 GiB**. The game uses a separate allocation target for cache cleanup.

Each game has its own heap. The [worker counts](multithreading.md#worker-counts) depend on the role of each thread and the processor count the browser reports.

On a device reporting 8 GiB, the default target is 6 GiB. When tracked allocations exceed 90% of the target, the game can reclaim templates, terrain and animation data. The browser and graphics system also need memory, so available space can run out sooner.

<details>
<summary><strong>Worker pool, stack sizes and memory limits</strong></summary>

By default, the [production link](../../native/app/build-app.sh#L109-L112) prepares 23 workers and permits the pool to grow. The game thread and each default pthread get a 1 MiB stack. Emscripten disallows blocking waits on the browser’s main thread.

| Setting | Build flags |
| --- | --- |
| Initial memory | `-sINITIAL_MEMORY=256MB` |
| Growth | `-sALLOW_MEMORY_GROWTH=1`, `-sMAXIMUM_MEMORY=16GB` |
| Game thread | `-sPROXY_TO_PTHREAD=1` |
| Page thread | `-sALLOW_BLOCKING_ON_MAIN_THREAD=0` |
| Worker pool | `-sPTHREAD_POOL_SIZE=23`, `-sPTHREAD_POOL_SIZE_STRICT=0` |
| Stacks | `-sSTACK_SIZE=1048576`, `-sDEFAULT_PTHREAD_STACK_SIZE=1048576` |

For positive `navigator.deviceMemory` estimates up to 8 GiB, the [memory adapter](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L2940-L2974) uses the smaller of the estimate and the heap maximum. Otherwise it uses the heap maximum. [`WinMain`](../../native/patches/game/client/application/SwgClient/src/win32/WinMain.cpp#L50-L77) takes 75% by default, giving a 12 GiB target in the latter case. [`Game::garbageCollect`](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L460-L478) checks tracked allocations against that target.

</details>

## Runtime diagnostics

Inspect `globalThis.__swgBootTelemetry` in the browser console. Compare `moduleInitMs` for module startup, `profileMs` for profile restoration and `archiveBindMs` for registration. The page publishes these timings before `callMain`, so they exclude the game’s first frame.

<details>
<summary><strong>Memory64 and worker tests</strong></summary>

Run the offline tests from the repository root with Node.js 24 or later.

```sh
node --test test/native-width.test.js test/native-memory64.test.js test/native-start-threads.test.js test/native-boot-telemetry.test.js
```

The tests simulate delayed worker startup and allocations above 4 GiB. The [full build](../../native/README.md#build-artifacts) also checks format strings for width mismatches, verifies the linked module’s shared Memory64 import and calls `WebAssembly.validate`.

</details>

---

[← Native and web](desktop-and-web.md) · [Performance](README.md) · [Multithreading →](multithreading.md)

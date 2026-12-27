# What changed in Classic

**Match the frame caps before timing a busy street.** Windows starts at **144 FPS**, allowing 6.94 ms per frame. Classic starts at **60 FPS**, allowing 16.67 ms. To compare the same view, give both clients the same cap in `[SharedFoundation] frameRateLimit`.

[Launch](#start-the-client) · [Files](#read-the-game-files) · [World](#enter-a-busy-town) · [Graphics](#draw-a-frame) · [Controls](#use-the-controls) · [Sound and network](#listen-and-stay-connected) · [Saves](#keep-your-settings)

The Windows reference is [SWG Source client-tools at ea41440](https://github.com/SWG-Source/client-tools/tree/ea41440e357b7f17531f77ddbf3d87c43703de73). The tables describe fresh installations. Your server configuration and saved settings can change the defaults. Features marked **Optional** start disabled.

## Start the client

| At launch | What Classic does |
| --- | --- |
| A silent worker | After 20 seconds without progress, the page can start another worker. A startup error gets one retry after a second. |
| Eight reported processors | The pool starts with 23 workers. Three can build terrain and two can help unpack files. |
| Heap growth | Classic can skip a second pass over fresh zeroed pages and prepare up to 64 MiB ahead. The heap grows from 256 MiB to at most 16 GiB. |
| Graphics calls | Selected addresses cross into JavaScript as exact numbers. WebAssembly pointers stay 64 bits. |

<details>
<summary>Startup limits and source</summary>

- **Frame cap.** [Windows default](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/game/client/application/SwgClient/src/win32/ClientMain.cpp#L165-L167) and [override](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedFoundation/src/win32/ConfigSharedFoundation.cpp#L91-L97) · [Classic default](../../native/patches/game/client/application/SwgClient/src/win32/ClientMain.cpp#L222-L224) and [override](../../native/source/engine/shared/library/sharedFoundation/src/win32/ConfigSharedFoundation.cpp#L96-L101).
- **Workers.** [Retry timing](../../public/native/boot.mjs#L1586-L1596) · [First responder](../../public/native/boot.mjs#L1616-L1649) · [Silence check](../../public/native/boot.mjs#L1662-L1686) · [Worker pool](../../native/app/build-app.sh#L83-L91) · [Memory limit](../../native/app/build-app.sh#L19-L27) · [Processor thresholds](../../native/source/engine/shared/library/sharedFoundation/src/shared/ThreadBudget.h#L26-L41) · [Extra helpers](../../native/patches/game/client/application/SwgClient/src/win32/ClientMain.cpp#L138-L151) start at zero. After a retry the first worker to respond wins. Assigned tasks never move.
- **Memory.** [`trustFreshPages` and `touchPagesAhead`](../../native/source/engine/shared/library/sharedFoundation/src/win32/ConfigSharedFoundation.cpp#L126-L131) · [Heap growth](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L3120-L3139) · [Page preparation](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L3143-L3183) · [Clearing an allocation](../../native/platform/engine/shared/library/sharedFoundation/src/linux/Win32Kernel.cpp#L3240-L3261).
- **Calls.** [`plainGlueNumbers` and `pageMessagesNoWait`](../../native/patches/game/client/application/SwgClient/src/win32/ClientMain.cpp#L138-L144) · [Graphics arguments](../../native/platform/wasm/glue/SwgGlueNumbers.cpp#L47-L88) · [Window title changes](../../native/source/engine/shared/library/sharedFoundation/src/linux/Win32User.cpp#L1362-L1405) can reach the page without a round trip.

[Follow startup and memory use](runtime.md) · [Read the startup timings](../../public/native/boot.mjs#L509-L527)

</details>

## Read the game files

| During a load | What Classic does |
| --- | --- |
| Return to a character | Classic can replay startup and character file lists, up to 64 names per update. |
| Nearby files | Classic can bridge gaps of up to 32 KiB in one archive. The combined request stays within 512 KiB. |
| A blocking read | Waiting reads can pass speculative work. Two readers can share one request for the same blocks. |
| A silent reader | An unclaimed request can switch routes after 250 ms. A transfer silent for 10 seconds can retry once. |
| Cached data builds up | Windows can delay new listed reads above **8 MiB**. Classic raises the threshold to **128 MiB**. Current reads can exceed either figure. |

<details>
<summary>Read priorities, retries and source</summary>

- **Read ahead.** [8,192 names per list and a 48 MiB allowance](../../native/source/engine/shared/library/sharedFile/src/shared/FetchAhead.cpp#L29-L76) · [Replay](../../native/source/engine/shared/library/sharedFile/src/shared/FetchAhead.cpp#L149-L169) · [Character selection](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiAvatarSelection.cpp#L888-L896) · [Small file limits](../../native/source/engine/shared/library/sharedFile/src/shared/SmallFiles.cpp#L28-L35) and [grouping](../../native/source/engine/shared/library/sharedFile/src/shared/SmallFiles.cpp#L482-L505).
- **Waits.** [Promote a read](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp#L990-L1016) · [Claim blocks](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp#L1032-L1050) and [wait for them](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp#L1217-L1242) · [Reader timeouts](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp#L618-L623) · [Retry after silence](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp#L644-L700). A [30-second safeguard](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp#L744-L777) covers a reader that stops making progress.
- **Pressure.** [Windows threshold](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L113-L119) and [decision](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L438-L449) · [Classic threshold](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L253-L257) and [decision](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1531-L1546). The optional callback budget doubles the Classic threshold to 256 MiB.

[Trace an archive read](asset-streaming.md#follow-a-read-from-the-game-to-disk) · [Recover after restarting the gateway](asset-streaming.md#recover-after-a-gateway-restart)

</details>

## Enter a busy town

| As the scene changes | What Classic does |
| --- | --- |
| Change planets | Windows closes the old ground scene first. Classic can show the destination’s loading screen before closing it. |
| A ship arrives | The game can start fetching the ship’s files while the message announcing it waits in line. |
| Enter a building | Classic reuses a floor plan’s checksum and can request floor files early. Each room keeps its own contents. |
| Cross open ground | Workers can finish tiles out of order. Classic inserts them in request order and checks a **1 ms** target between groups. |
| Turn around | A loaded model can stand in for a missing one. During play, Classic checks a **4 ms** target after each deferred creation. |
| Pick a target | Classic calculates each candidate’s distance once and skips missed terrain tiles. One bounding box can rule out 256 triangles. |
| Many reads finish | Neither client caps the callback count by default. **Optional** `frameBudget` can defer some callbacks independently of terrain and model loading. |

<details>
<summary>Which work can wait</summary>

- **Travel.** [Windows scene change](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGame/src/shared/network/GameNetwork.cpp#L480-L497) · [`loadingScreenFirst`](../../native/source/engine/client/library/clientGame/src/shared/network/GameNetwork.cpp#L694-L707) · [When the page can appear](../../native/source/game/client/library/swgClientUserInterface/src/shared/core/SwgCuiManager.cpp#L185-L222).
- **Incoming objects.** [Windows queue](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedNetwork/src/shared/NetworkHandler.cpp#L252-L263) · [Classic observer](../../native/source/engine/shared/library/sharedNetwork/src/shared/NetworkHandler.cpp#L289-L299) · [`messageReadAhead`](../../native/source/engine/client/library/clientGame/src/shared/network/MessageReadAhead.cpp#L110-L123) needs [`prefetchFiles`](../../native/source/engine/shared/library/sharedFile/src/shared/TreeFile.cpp#L101-L108). Both start on. The reader [checks a 24 MiB threshold](../../native/source/engine/client/library/clientGame/src/shared/network/MessageReadAhead.cpp#L374-L423) before starting another fetch.
- **Buildings.** [Windows layout check](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L149-L158) · [Classic checksum reuse](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L172-L196) · [Floor requests](../../native/source/engine/shared/library/sharedObject/src/shared/portal/PortalPropertyTemplate.cpp#L1032-L1041).
- **Ground.** [Windows tile insertion](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L850-L876) · [Classic time check](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1424-L1486) · [Plant appearances](../../native/source/engine/client/library/clientTerrain/src/shared/flora/ClientStaticRadialFloraManager.cpp#L775-L797) and [shaders](../../native/source/engine/client/library/clientTerrain/src/shared/flora/ClientDynamicRadialFloraManager.cpp#L478-L499). Each active manager can prepare one plant type per update. The ground timer checks between groups of tiles that share a parent. Initial terrain fill and [long jumps](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance.cpp#L1266-L1278) can bypass the target.
- **Models.** [Windows selector](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L329-L346) · [Classic queue](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L265-L292). **Optional** forced high detail also enables [advance requests](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L294-L351). If only the coarsest level is available after [500 ms](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L589-L627), the game can look for an intermediate one.
- **Picking.** [Windows distance sort](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGame/src/shared/core/ClientWorld.cpp#L1438-L1449) and [Classic distance reuse](../../native/source/engine/client/library/clientGame/src/shared/core/ClientWorld.cpp#L354-L386) · [Windows terrain test](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_ShaderSet.cpp#L635-L665) and [Classic tile rejection](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_ShaderSet.cpp#L774-L792). [Windows face tests](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSetTemplate.cpp#L525-L573) gain [extra bounds](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSetTemplate.cpp#L643-L677) in Classic above 32 faces per bucket. Each [group](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSetTemplate.cpp#L76-L82) holds 16 blocks of 16.
- **Callbacks.** [Windows](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedFile/src/shared/ConfigSharedFile.cpp#L39-L44) and [Classic](../../native/source/engine/shared/library/sharedFile/src/shared/ConfigSharedFile.cpp#L39-L44) set `asynchronousLoaderCallbacksPerFrame=0`. The [optional budget](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1129-L1164) targets 4 ms during play, 8 ms for catch-up and 100 ms while loading. [Nearby work or a blocked reader](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L405-L438) can bypass it. An item already running can overrun any of these targets.

[Follow the world queues](world-streaming.md) · [Compare the detail algorithms](desktop-and-web.md#run-the-same-c-on-two-targets)

</details>

## Draw a frame

The same 119-slot interface connects the game to Direct3D 9 on Windows and WebGL 2 in Classic.

| On screen | What Classic does |
| --- | --- |
| Three icons | Windows starts a batch at each shader change. Classic can group the two outer icons if they share a shader and the last icon does not overlap the middle one. |
| Shared lighting | Two props under the same lights can reuse the active list within a draw phase. |
| Shadow seams | For volume shadows, Classic pairs triangles running opposite ways along an edge. That can close a gap where three faces meet. |
| A new material | Parallel shader linking gets a 6 ms target if the preceding frame had fewer than 400 draws, otherwise 1 ms. |
| Jagged edges | **Optional.** Multisampling requires fullscreen on Windows. Classic can use two or four samples in a tab, falling back to one. |
| Gamma adjustment | Windows adjusts the display ramp. Classic corrects the displayed frame and restores the original pixels, so screenshots can look different. |
| A 4K frame | Direct delivery avoids reading back 31.64 MiB at 3840 × 2160. Three consecutive missed refresh waits switch delivery to copying. |

<details>
<summary>Drawing order, quality settings and source</summary>

- **Renderer.** [Windows loader](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGraphics/src/win32/Graphics.cpp#L220-L241) · [Classic loader](../../native/source/engine/client/library/clientGraphics/src/win32/Graphics.cpp#L248-L291) · [WebGL interface](../../native/graphics/webgl/draw/Api.inc#L19-L26). Classic [translates shaders](rendering.md#translate-and-reuse-shaders) and advertises shader capability 2.0. [Features requiring 3.0](../../native/source/engine/client/library/clientGraphics/src/shared/PostProcessingEffectsManager.cpp#L363-L374) stay unavailable.
- **Interface.** [Windows shader switch](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientUserInterface/src/shared/core/CuiLayerRenderer.cpp#L170-L183) · [Classic overlap check](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLayerBatcher.h#L57-L73). [`joinSheets`](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLayerRenderer.cpp#L221-L230) starts on. Touching edges allow the move. A one-pixel overlap blocks it. Batches that fit can [share an upload](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLayerRenderer.cpp#L153-L205) even when each needs a separate draw.
- **Lighting.** [Windows light list](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp#L1130-L1145) · [Classic mask check](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp#L1438-L1459). [Windows shadow edges](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientObject/src/shared/appearance/ShadowVolume.cpp#L1077-L1097) can pair either way. Classic [checks the direction](../../native/source/engine/client/library/clientObject/src/shared/appearance/ShadowVolume.cpp#L1528-L1545). [`closedOutlines` starts on](../../native/source/engine/client/library/clientObject/src/shared/appearance/ShadowVolume.cpp#L324-L346). Shadows for extra-large parts and self-shadow exclusion both start off.
- **Shaders.** [Early linking needs parallel compilation by default](../../native/graphics/webgl/draw/Ahead.inc#L24-L43) · [Time targets and pending limits](../../native/graphics/webgl/draw/Ahead.inc#L69-L85). The build [numbers WebGL objects separately by kind](../../native/app/number-gl-objects.py#L2-L26), so frequent fence creation does not expand every object table.
- **Camera.** [Windows view matrix](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/application/Direct3d9/src/win32/Direct3d9.cpp#L3135-L3156) · [Classic camera-relative coordinates](../../native/graphics/webgl/draw/State.inc#L83-L114). When the view agrees with the camera position, subtracting in double precision can reduce jitter far from the world origin.
- **Display.** [Windows gamma and fullscreen rules](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/application/Direct3d9/src/win32/Direct3d9.cpp#L2059-L2113) · [Classic samples](../../native/graphics/webgl/draw/Multisample.inc#L15-L25) and [fallback](../../native/graphics/webgl/draw/Multisample.inc#L62-L78) · [Gamma restoration](../../native/graphics/webgl/draw/Gamma.inc#L148-L169) · [Screenshot pixels](../../native/graphics/webgl/draw/Capture.inc#L190-L222).
- **Timing.** [Windows sleep](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L402-L433) · [Classic worker wait](../../native/source/engine/shared/library/sharedFoundation/src/shared/Clock.cpp#L90-L125) · [GPU fences](../../native/graphics/webgl/draw/FrameGate.h#L12-L38) · [Copy fallback](../../native/graphics/webgl/draw/PresentBridge.inc#L199-L216). Direct delivery needs a worker that can suspend and normally allows one unfinished frame. A hidden page normally [draws at most once a second](../../native/graphics/webgl/draw/HiddenPause.inc#L11-L31). Required loading frames are exempt.
- **Optional recording.** With `?perf=1`, the engine keeps [1,024 intervals](../../native/graphics/webgl/draw/PerfBlock.inc#L36-L45). When available, the [slow-frame buffer](../../native/source/engine/shared/library/sharedDebug/src/shared/SwgPerfParts.h#L51-L57) has 64 entries. A page read can [collect 63 new entries](../../public/native/perf.mjs#L144-L157) and counts the rest as missed.

[Inspect the renderer](rendering.md) · [Follow the frame clock](frame-pacing.md) · [Measure slow frames](measurements.md#where-did-the-time-go)

</details>

## Use the controls

| At the controls | What Classic does |
| --- | --- |
| Zoom at 120 FPS | Two camera steps cover the same fraction of the remaining distance as one step at 60 FPS. |
| Switch tabs mid-drag | On return, Classic releases mouse capture and cancels the drag without clicking. Held keys repeat independently. |
| Paste into chat | The browser delivers plain text. On return, Classic can refresh the clipboard with existing read permission. |
| Squeeze both triggers | Equal pressure centers a standard pad’s shared trigger axis. **Optional** vibration needs a compatible controller. |
| Take a screenshot | The game writes the file first. If the browser blocks the download, check the profile’s screenshots folder. |

<details>
<summary>Camera, focus and controller details</summary>

- **Zoom.** [Windows easing](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGame/src/shared/camera/FreeChaseCamera.cpp#L595-L603) · [Classic easing](../../native/source/engine/client/library/clientGame/src/shared/camera/FreeChaseCamera.cpp#L620-L630) and [step length](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameRule.h#L40-L62) · [Compare the zoom curves](desktop-and-web.md#keep-the-same-zoom-at-240-hz).
- **Focus.** [Release capture](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiIoWin.cpp#L985-L997) · [Abort the drag](../../native/source/external/3rd/library/ui/src/win32/UIManager.cpp#L2186-L2198) · [Independent repeats](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiIoWin.cpp#L1088-L1111) · [Plain text paste](../../native/platform/wasm/win32/js/library_swg_win32.js#L851-L856) · [Permission check](../../native/platform/wasm/win32/js/library_swg_win32.js#L258-L272).
- **Controllers.** The [trigger axis](../../native/source/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L231-L243) subtracts right pressure from left. [Polling](../../native/source/engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js#L542-L560) falls back to a once-per-second check when no pad is present. [`controllerVibration`](../../native/source/engine/client/library/clientObject/src/linux/XInputHaptics.cpp#L60-L64) starts off. A [pulse](../../native/source/engine/client/library/clientObject/src/linux/XInputHaptics.cpp#L16-L45) lasts 150 ms.
- **Screenshots.** [Download attempt](../../public/native/screenshots.mjs#L211-L238) · [Saved files](../../public/native/user-files.mjs#L23-L34).

[Follow input from the page to the game](input-and-camera.md)

</details>

## Listen and stay connected

| During play | What Classic does |
| --- | --- |
| Music loops | Windows opens a Miles stream. Classic indexes MP3 frames to resume near the loop point, falling back to decoding from the start. |
| A wall muffles sound | For 3D samples, obstruction lowers volume. Occlusion filters treble. At 44.1 kHz and 0.95 occlusion, the cutoff is about 1,323 Hz. |
| Audio stalls | After 200 ms the mixer can advance silently, up to a second per call. A short effect can finish unheard. |
| A file holds up play | After 250 ms, Classic can service the network every 50 ms. Game callbacks wait for dispatch. |
| The link breaks | A normal close sends any pending disconnect. On an unexpected break, the relay can wait two seconds and queue up to 4 MiB. |

<details>
<summary>Audio and connection limits</summary>

- **Audio.** [Windows stream](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientAudio/src/win32/Audio.cpp#L595-L610) · [Classic MP3 index](../../native/source/engine/client/library/clientAudio/src/win32/GameAudio.cpp#L624-L648) and [loop seek](../../native/source/engine/client/library/clientAudio/src/win32/GameAudio.cpp#L685-L716) · [Obstruction](../../native/source/engine/client/library/clientAudio/src/win32/GameAudio.cpp#L768-L771) · [Occlusion](../../native/source/engine/client/library/clientAudio/src/win32/GameAudio.cpp#L863-L879) · [Stall timing](../../native/source/engine/client/library/clientAudio/src/win32/GameAudio.cpp#L1756-L1759) and [discarded output](../../native/source/engine/client/library/clientAudio/src/win32/GameAudio.cpp#L1774-L1799).
- **Transport.** [File wait intervals](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp#L50-L57) · [Transport service](../../native/source/engine/shared/library/sharedNetwork/src/shared/NetworkHandler.cpp#L439-L468) skips extra work above 64 MiB of queued input or when the network thread is already active. Compare [Windows dispatch](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedNetwork/src/shared/NetworkHandler.cpp#L138-L151) with the [Classic queue limit](../../native/source/engine/shared/library/sharedNetwork/src/shared/NetworkHandler.cpp#L167-L184). A dispatch handles at most the messages queued when it began.
- **Relay.** [Close handling](../../lib/udp-relay.js#L1440-L1474) · [Time and byte limits](../../lib/udp-relay.js#L55-L57) · [Full queue](../../lib/udp-relay.js#L720-L726). The selected login server can name [up to eight destinations](../../lib/server-named.js#L28-L48), subject to address restrictions.
- **Optional timing.** [`[ClientGame] messageCost`](../../native/source/engine/client/library/clientGame/src/shared/network/MessageCost.cpp#L99-L105) can [time each message type](../../native/source/engine/client/library/clientGame/src/shared/network/MessageCost.cpp#L116-L152). It records individual handlers taking [at least 4 ms](../../native/source/engine/client/library/clientGame/src/shared/network/MessageCost.cpp#L38-L46). The [report](../../native/source/engine/client/library/clientGame/src/shared/network/MessageCost.cpp#L168-L191) returns zero when disabled.

[Trace a packet or a sound](network-and-audio.md) · [Local diagnostic requests](../../tools/native-diag.mjs#L10-L20)

</details>

## Keep your settings

| When you save | What Classic does |
| --- | --- |
| Accept Options | **OK** requests a save. **Cancel** reverts edits. Layout autosave, when active, waits just over 10 seconds after a change. |
| Repeated saves | Windows writes immediately. Classic queues the latest change, due after one second of quiet or three seconds from the first pending save. |
| Change display size | At startup an exact size match can restore toolbar and pet bar positions without changing shortcuts. A live resize skips this step. |
| Open another tab | Tabs can announce saved paths. Pending local edits take priority, but simultaneous saves can still overwrite each other. |
| Storage fails | Failed writes stay first in line. Retry delays double from 250 ms up to 30 seconds. Leave the tab open until the warning clears. |

**Before closing the tab, log out normally.** The page requests a checkpoint each minute. The standard build omits the code that gathers unsaved game state, so the browser can only store files the game has already written.

<details>
<summary>What reaches the profile</summary>

- **Options.** [Windows save](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOpt.cpp#L217-L232) · [Classic OK and Cancel](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOpt.cpp#L204-L236) · [HUD autosave](../../native/source/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiHudFactory.cpp#L66-L82) · [Layout timer](../../native/source/engine/client/library/clientUserInterface/src/shared/core/ConfigClientUserInterface.cpp#L240-L246) and [update](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L935-L950). A [saved option](../../native/source/engine/shared/library/sharedUtility/src/shared/OptionManager.cpp#L369-L450) can override a config edit. The game can [omit values that match explicit defaults](../../native/source/engine/shared/library/sharedUtility/src/shared/OptionManager.cpp#L572-L578).
- **Writes.** [Windows file write](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L683-L696) · [Classic queue](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L729-L741) · [`saveLater`](../../native/source/engine/shared/library/sharedFile/src/shared/SettingsWriter.cpp#L51-L59) · [Time limits](../../native/source/engine/shared/library/sharedFile/src/shared/SettingsWriter.cpp#L21-L26) · [One eligible file per update](../../native/source/engine/shared/library/sharedFile/src/shared/SettingsWriter.cpp#L177-L200).
- **Profiles.** [Windows bar coordinates](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiToolbar.cpp#L3368-L3378) · [Classic layout copies](../../public/native/boot.mjs#L784-L799) · [BroadcastChannel updates across tabs](../../native/platform/wasm/userfs/library_swg_userfs.js#L630-L692). A [256-entry journal](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp#L79-L101) tracks name changes. [A directory move or overflow](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp#L199-L231) can force a fresh scan.
- **Recovery.** [Retry delay](../../native/platform/wasm/userfs/library_swg_userfs.js#L461-L467) · [Preserve failed writes](../../native/platform/wasm/userfs/library_swg_userfs.js#L539-L572) · [Storage warning](../../native/platform/wasm/userfs/library_swg_userfs.js#L614-L627).
- **Checkpoint requests.** [Page timer](../../native/platform/wasm/win32/js/library_swg_win32.js#L781-L809) · [Standard build](../../native/build-classic.sh#L42-L45) · [Linked sources](../../native/app/build-app.sh#L36-L42) · [Missing collector](../../native/source/engine/shared/library/sharedFoundation/src/linux/Win32User.cpp#L4746-L4754).

[Find your profile](asset-streaming.md#distinguish-profiles-from-archive-copies)

</details>

[← Desktop comparison](desktop-and-web.md)  ·  [The tour](README.md)  ·  [Measure a session →](measurements.md)

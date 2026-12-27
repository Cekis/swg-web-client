# How Classic streams the world

Step through a shop door and Classic may have to create every object in the room at once.

Turn back toward the street and the game may need sharper models of shops it already has in memory. A pause at the doorway and a pause during the turn can have different causes.

| When the pause happens | Start here |
| --- | --- |
| Entering the world | [Snapshot preload and readiness](#entering-the-world) |
| Crossing into a new area or room | [Object creation and lifetime](#moving-through-the-world) |
| Waiting for the ground to fill in | [Terrain selection and insertion](#building-the-ground) |
| Turning the camera | [Level of detail requests](#turning-the-camera) |
| Many files finish at once | [Game thread callbacks](#finishing-background-work) |

## Entering the world

Before you can move, the loading camera turns through **16 positions**. Each step waits for the player object to exist, the terrain to settle, the file loader to go idle and three preloaders to finish.

On a trip between planets, you can see the next planet’s loading screen before the old scene closes. Classic brings that page to the front for one frame while the game prepares to leave.

The world snapshot lists objects, their locations, the templates that describe them and the contents of each room. Classic indexes those records for nearby searches, then prepares the templates.

If the progress display seems stuck, one slow template can explain it. The game checks the clock **between templates**, so a single one can run past the allotted time.

<details>
<summary><strong>What controls the loading screen</strong></summary>

The [desktop transition](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGame/src/shared/network/GameNetwork.cpp#L480-L497) closes the existing ground scene first. With [`[ClientGame] loadingScreenFirst` enabled by default](../../native/source/engine/client/library/clientGame/src/shared/network/GameNetwork.cpp#L694-L707), Classic [asks for the destination page](../../native/source/game/client/library/swgClientUserInterface/src/shared/core/SwgCuiManager.cpp#L185-L222) first. It skips the preview if the page is unavailable, one is already visible or the interface is changing modes.

The [C++ game loop runs on a worker](../../native/app/build-app.sh#L85-L92), so the page can still respond while the game waits for data. Configuration and saved graphics options can change the defaults below.

[GroundScene starts the load](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1524-L1540). At a memory limit of 375 MiB or more, the engine enables [`preloadWorldSnapshot`](../../native/source/engine/client/library/clientGame/src/shared/core/ConfigClientGame.cpp#L1113-L1116) by default.

The [template loop](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L957-L1024) gets 1,000 ms per call by default. Lowering `[ClientGame] loadingSliceMs` lets the game update progress and handle messages more often. The same work can then take more frames.

[GroundScene advances two other preloaders](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L2220-L2246). The [space preloader](../../native/source/engine/client/library/clientGame/src/shared/core/SpacePreloadedAssetManager.cpp#L295-L320) takes its own slice using the same setting. The [file cache](../../native/source/engine/shared/library/sharedUtility/src/shared/CachedFileManager.cpp#L183-L202) has a separate one-second loop when it has files to read, so the template setting alone cannot limit the whole update.

The [readiness checks](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1982-L2002) control the [camera turn](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L2455-L2479). All three options below are off by default.

- [`loadingPreparesPlanet`](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L599-L629) starts work on the selected planet before entry.
- `loadingLooksRound` scans other directions while the current one loads. The final turn still happens.
- [`[ClientTerrain] earlyLoadEnd`](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance.cpp#L2334-L2349) lets play begin once enough ground is ready, even with terrain requests pending.

</details>

## Moving through the world

Out on the street, Classic checks up to **1,000 pending entries per update** by default. Each object it creates may need a template and a check of the building layout.

Two buildings can share a floor plan and have entirely different contents. Once Classic has read the layout file’s checksum for the first building, it can check the second against the same number. The game still loads each room’s own objects.

A newly visible room follows a separate loop. Classic checks every object in that room. The 1,000-entry limit applies only to the main loop.

<details>
<summary><strong>When Classic can reuse a search</strong></summary>

The engine divides the world into cells, including rooms. [WorldSnapshot can skip a search](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1233-L1306) if you stay in the same cell, move [less than 4 m](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L470-L481) and have no work pending.

Pending deletions can force another search even if you barely move. With [`shortSearch` on by default](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L145-L164), Classic [collects candidates](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1154-L1181) from an area widened by 8 m. It can [check the same list again](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1070-L1088) while the list stays valid and you remain within 7 m of the search center.

The [desktop client](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L149-L158) asks for the layout checksum each time the check applies. Classic [remembers successful reads by filename](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L172-L195), skips empty names and retries failures on the next request. [`rememberLayoutChecksums`](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L136-L139) starts on.

[Main creation loop](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1371-L1415) · [Template and layout checks](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L199-L252) · [Visible interiors](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1451-L1484)

</details>

### What stays in memory

Walk away and the shop usually stays in memory until you leave the planet. Its model templates can expire separately. Classic can reuse a named template for 15 to 20 seconds after the last reference disappears.

<details>
<summary><strong>Object removal and template expiry</strong></summary>

On the active search path, the [original deletion test](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1486-L1507) always sees a distance of zero. Simply walking out of range usually leaves the object in place.

[`unloadFarObjects`](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1115-L1149) is off by default. When enabled, each full search can remove up to four whole objects starting at 1.5 times their loading radius.

Classic protects the building you occupy and skips objects whose contents extend beyond the client cache. Objects it removes may need to be created again on your return.

Classic [enables timed caching](../../native/source/game/client/application/SwgClient/src/win32/ClientMain.cpp#L331-L340) for eligible named appearance templates. They [enter the cache after their last reference](../../native/source/engine/shared/library/sharedObject/src/shared/appearance/AppearanceTemplateList.cpp#L357-L377). The [default lifetime](../../native/source/engine/shared/library/sharedObject/src/shared/core/ConfigSharedObject.cpp#L57-L59) is 15 seconds plus up to 5 seconds of random variation. A [repeat request](../../native/source/engine/shared/library/sharedObject/src/shared/appearance/AppearanceTemplateList.cpp#L583-L592) can reclaim a template before the next expiry check removes it.

</details>

### Optional work ahead of the player

Classic can give nearby objects priority or fetch templates farther along your route. Both options are off by default. Turning in place won’t trigger a new search along the route.

<details>
<summary><strong>Distance ranking and the prefetch radius</strong></summary>

[`[ClientGame/WorldSnapshot] nearestFirst`](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1195-L1219) ranks each object by distance relative to its loading radius. The camera orders requests for model detail separately.

[`[ClientGame] snapshotPrefetchMeters`](../../native/source/engine/client/library/clientGame/src/shared/core/SnapshotPrefetch.cpp#L141-L155) defaults to zero, leaving the worker off. With a positive margin, [movement triggers a search](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L399-L442) for up to 64 distinct template names per pass. You generally need to travel at least one eighth of the margin between passes.

</details>

## Building the ground

A patch of ground can split into four smaller tiles. Workers can finish the fourth tile first. Classic adds tiles to the scene in request order, so a late first tile holds up the other three.

During play, Classic aims to spend **1 ms per frame** adding finished terrain. It takes the first available tile and checks the clock between groups of tiles with the same parent. A group can run over time, and new ground can trigger vegetation updates.

<details>
<summary><strong>Tile order, worker count and jumps over 512 m</strong></summary>

1. **Select.** The default `keepTerrainSelection=2` lets Classic [reuse unchanged branches](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L855-L878) of the terrain tree.
2. **Order.** With `orderGroundRequests` on by default, [priority](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L476-L492) goes first to the original client’s coverage, then close and nearby ground, other visible tiles and the rest. A [table keyed by position and size](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1604-L1692) saves a scan of the pending list for each tile. Classic sorts the work before locking the queue.
3. **Build.** [Threaded generation](../../native/source/engine/client/library/clientTerrain/src/shared/core/ConfigClientTerrain.cpp#L271-L273) is on by default. The automatic setting `groundWorkers=0` selects one worker for fewer than six [reported processors](../../native/source/engine/shared/library/sharedFoundation/src/shared/ThreadBudget.h#L26-L42), two for six or seven and three for eight or more. Workers [reserve positions in order](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1251-L1367), then release the lock to build tiles.
4. **Insert.** [`groundInsertMilliseconds`](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L151-L158) sets the target for the [insertion loop](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1424-L1486). Initial fill and [jumps over 512 m](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance.cpp#L1266-L1278) can bypass the limit until selection finishes. When [rebuilding changed terrain](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1521-L1596), Classic waits for the whole replacement set before swapping it in. Either case can cause a larger burst than ordinary travel.

</details>

## Turning the camera

Back on the street, the shop across the road may look simpler for a moment. A model can have several levels of detail (LOD). While the preferred level loads, Classic draws an available alternative. If none is ready, the object can disappear from that frame.

![Two example meshes represent the same shape. The game can draw the loaded 64-triangle mesh while the requested 256-triangle mesh loads. If no detail level is ready, the game can skip that object.](../assets/model-choice.svg)

A nearby shop goes ahead of a distant tower. During play, Classic checks its **4 ms** allowance after each request, so it always handles at least one if the queue has work. It skips the time check during scene loading.

### Why the queue changes at 64

The earlier browser queue scanned a list for duplicates, then scanned again for the nearest request. Removing that request shifted the remaining entries. For 512 distinct requests, the searches took 511 comparisons, then 510, down to one. That’s **130,816 distance comparisons** just to choose the order.

Classic still scans short lists. With 64 requests waiting, the next request normally triggers two changes. An index finds duplicates and a heap keeps the nearest request at the front.

![Three queued requests in order of squared distance from the camera. With these example distances, model B at 10 m comes first, C at 20 m second and A at 40 m third. Equal distances preserve first-request order.](../assets/model-priority.svg)

<details>
<summary><strong>Which requests qualify, tie or get cancelled</strong></summary>

The [distance selector](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L708-L752) checks for an alternative that’s already loaded. With the asynchronous loader active and [`readLevelsWhileDrawing` off](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L88-L93), the [draw path](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L284-L290) queues a level the template has never created. Each request carries the squared distance to the camera.

If the template has created that level before, the game can request it immediately. [Forced low detail](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L577-L601) bypasses this queue. Forced high detail uses it for the finest level.

The [game loop](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1208-L1216) calls [`makeWantedLevels`](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L267-L279) before the loader callbacks. [`DetailWanted`](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L26-L104) follows the same rules for both queue sizes.

- Repeat requests for the same object and level keep the [smaller distance](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L109-L134). Ties preserve the original request order, even when a later update creates the tie.
- [Leaving the world](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L807-L814) or destroying an object cancels all its pending levels. The [queue skips stale entries](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L136-L172) so a new object at the same address gets a fresh place in line.
- [Rebuilding the index](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L203-L237) keeps live requests in order and bounds storage. A `NaN` distance sends the rest of that batch back to a linear scan.

[`finestAhead` defaults to on and forced high detail defaults to off](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L62-L80). [Requesting the finest level in advance](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L298-L351) requires both. Once the scene has loaded and the visible queue is empty, Classic can request one nearby model at its finest level per frame. The defaults allow eight outstanding loads within 128 m of the player.

</details>

### Pick a point on a model

Click a detailed object and the game may need to find which triangle lies under the pointer. A ray through empty space can rule out hundreds of faces at once.

<details>
<summary>How a collision mesh narrows the search</summary>

The [desktop collision test](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSetTemplate.cpp#L525-L573) already divides some meshes into buckets. Classic can [build bounding boxes on the first test](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSetTemplate.cpp#L584-L620) for [groups of 16 blocks, each holding up to 16 faces](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSetTemplate.cpp#L76-L82). Missing a full group skips 256 faces.

[Buckets of 32 faces or fewer](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSetTemplate.cpp#L643-L677) still use the direct test. A box can rule out a hit, but the game still tests the surviving triangles to decide what the ray struck. [`meshPickingBlocks`](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSetTemplate.cpp#L770-L779) starts on.

</details>

## Finishing background work

Several reads can finish together. Each can trigger a callback on the game thread, where the engine acts on the result. By default, a single frame can run any number of ordinary callbacks.

<details>
<summary><strong>Loader threads, callbacks and frame budgets</strong></summary>

The [asynchronous loader](../../native/source/engine/shared/library/sharedFile/src/shared/ConfigSharedFile.cpp#L39-L44) is on by default. It [requires a data file](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L965-L978) for the current shader capability. Without it, the deferred model queue cannot run.

Classic normally [follows dependencies and unpacks files in the background](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1045-L1056). The loader itself can unpack files. It gets no extra helper below four processors, one at four to seven and two at eight or more.

The [archive reader](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp#L154-L163) and [direct game thread reads](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp#L330-L357) are on by default. They let requests bypass the ordinary queue, reducing competition. A missing block can still [hold up the requesting thread](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp#L992-L1028).

Both the [desktop client](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedFile/src/shared/ConfigSharedFile.cpp#L39-L44) and [Classic](../../native/source/engine/shared/library/sharedFile/src/shared/ConfigSharedFile.cpp#L39-L44) default to `asynchronousLoaderCallbacksPerFrame=0`. Zero sets [no count limit](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1940-L1950). A burst of files can finish together and leave the game thread with a long [list of callbacks](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1784-L1827) before it can draw again.

[`[SharedFoundation] frameBudget`](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1129-L1144) defaults to off. When enabled, it assigns targets of 4 ms during play, 8 ms for catch-up and 100 ms during loading.

The [scheduler](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameBudget.h#L79-L125) estimates costs from earlier work. [Nearby requests, cancellations and a blocked reader](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L405-L438) can bypass deferral. Only participating work follows these targets, so a whole frame can still run long.

</details>

## Check ordering and cancellation

A new object can occupy the address of one that just left the world. These checks catch cases where it inherits the old object’s place in line.

<details>
<summary><strong>Test model and terrain order without a browser</strong></summary>

From the repository root on Linux, use Bash, GNU C++14, `sed` and `timeout`. Neither check needs game files.

```sh
bash native/app/tests/detail_wanted_test.sh
bash native/app/tests/terrain_chunk_lookup_test.sh
```

The [detail test](../../native/app/tests/detail_wanted_test.cpp) compares the queue with a linear reference across threshold crossings, ties, repeated requests, partial drains, cancellation and address reuse. Expect `39605 matching pops and empty checks`.

The [terrain test](../../native/app/tests/terrain_chunk_lookup_test.cpp) compares request ordering and exercises worker completion. Look for `terrain_chunk_lookup_test: OK`.

</details>

## Measure a queue burst

With 512 requests, the median time to fill and empty the queue fell from **372.03 to 35.03 µs**. With four requests, it rose slightly, from **0.046 to 0.065 µs**. Both results come from a Memory64 test using the game’s STLport headers.

The test times the queue alone. The number of requests in a turn and the cost of creating and drawing the models depend on the scene.

<details>
<summary><strong>All seven batch sizes with the game’s STLport headers</strong></summary>

One standalone Memory64 program ran both the earlier browser queue and the current implementation. Each received the same sequence of squared distances for distinct objects. The test alternated which queue ran first, timed each batch from the first request to the last removal and checked that both returned the same results.

| Requests | Linear queue (µs) | Current queue (µs) |
| ---: | ---: | ---: |
| 4 | 0.046 | 0.065 |
| 16 | 0.509 | 0.554 |
| 64 | 6.29 | 6.43 |
| 128 | 23.73 | 7.25 |
| 512 | 372.03 | 35.03 |
| 1,024 | 1,484.62 | 68.12 |
| 4,096 | 23,475.83 | 392.33 |

Each figure is the median time per batch in microseconds over seven paired samples after warm-up. Smaller batches ran more times per sample. The 4,096-request batch is a stress test.

The test used Emscripten 7.0.5 at `-O2`, the project’s STLport headers and ordinary C++ allocation in a Node.js 26.13.1 worker on Linux x64. It excludes file reads, appearance creation, rendering and browser scheduling.

</details>

### Replay both compiler targets

A second test ran both queues on Linux x86-64 and in Memory64 under Node.js. Each build uses its toolchain’s default standard library. Compare the queues **within each target**.

<details>
<summary><strong>Replay all eight batch sizes</strong></summary>

On Linux x86-64, activate the [Emscripten SDK](../../native/README.md#toolchain). Use Node.js 24 or newer, Python 3 and a host C++ toolchain. Run this from the repository root.

```sh
CXX="$EMSDK/upstream/bin/clang++" NODE="$(command -v node)" \
  bash native/app/tests/detail_wanted_bench.sh > detail-samples.csv
```

The [script](../../native/app/tests/detail_wanted_bench.sh) prints medians to the terminal and writes a header and **448 sample rows** to `detail-samples.csv`. The [driver](../../native/app/tests/detail_wanted_bench.cpp) seeds both queues with the same requests, drains them and checks the output. A mismatch stops the run.

The sample counts, object layout and timing environment differ from the STLport experiment. All times are median microseconds per batch.

| Requests | x86-64 list | x86-64 current | Memory64 list | Memory64 current |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 0.028 | 0.033 | 0.066 | 0.050 |
| 16 | 0.298 | 0.320 | 0.681 | 0.502 |
| 64 | 2.83 | 3.18 | 8.98 | 6.26 |
| 65 | 2.92 | 3.13 | 9.31 | 3.26 |
| 128 | 8.78 | 6.39 | 35.10 | 6.60 |
| 512 | 110.39 | 35.12 | 537.14 | 36.79 |
| 1,024 | 406.31 | 77.55 | 2,092.03 | 80.68 |
| 4,096 | 5,876.28 | 366.85 | 33,200.77 | 334.02 |

The current queue stays linear through 64 requests. The 65th can trigger the index. Repeated runs can favor either queue at that boundary.

</details>

<details>
<summary><strong>Build flags, repetitions and a second run</strong></summary>

The test ran on a Ryzen 9 7950X under Linux. Both targets used the Clang 24 frontend from Emscripten 7.0.5 with `-O2`, 64-bit pointers and 16-byte entries. The WebAssembly module ran under Node.js 26.13.1. The test alternated target order over four runs. Each batch had two warm-ups and seven measured pairs per run. The driver also alternated which queue ran first.

At 512 requests a separate rebuild measured 111.94 → 35.18 µs on x86-64 and 534.22 → 38.61 µs in Memory64. Both checks include only the queue. They exclude file reads, model creation, the graphics driver and display timing.

</details>

[See the 512-request chart and desktop comparison](desktop-and-web.md#run-the-same-c-on-two-targets)

To see what a player experiences, [repeat a playable session](../TESTING-AND-BENCH.md#confirm-a-playable-session) along the same camera path with the same display rate and graphics settings. Compare the first visit with the return trip. Record the slowest frames alongside the typical ones.

At 60 Hz the entire frame has about 16.7 ms. At 120 Hz it has about 8.3 ms. A 4 ms callback would take nearly a quarter of the first interval and nearly half of the second.

---

[← Camera](input-and-camera.md) · [The tour](README.md) · [Archives →](asset-streaming.md)

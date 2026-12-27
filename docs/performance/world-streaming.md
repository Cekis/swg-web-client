<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/landscape.webp" width="100%" alt="A wireframe valley becomes wooded slopes, a waterfall and a mountain observatory.">
</div>

[Inside the port](README.md)  /  **03** of 08

# How Classic streams the world

Walk past a row of shops, stop in a doorway and turn around. Classic can have every shop in memory and still need a more detailed model for each one that comes into view.

A step can bring a whole room into the scene. A turn can fill the queue for sharper models. Both jobs compete for the same few milliseconds before the next frame.

| When the pause happens | Start here |
| --- | --- |
| Entering the world | [Snapshot preload and readiness](#entering-the-world) |
| Crossing into a new area or room | [Object creation and lifetime](#moving-through-the-world) |
| Waiting for the ground to fill in | [Terrain selection and insertion](#building-the-ground) |
| Turning the camera | [Level of detail requests](#turning-the-camera) |
| Many files finish at once | [Game thread callbacks](#finishing-background-work) |

## Entering the world

Before you move, the loading camera turns through **16 positions**. It advances when the player object exists, the ground has settled, the file loader is idle and all three preloaders have finished.

The world snapshot tells Classic where objects stand, which templates describe them and what belongs in each room. Classic indexes these records to find nearby objects, then starts preparing the templates.

The game checks the time **between templates**. A single slow one can run past the allotted time and leave the progress display looking stuck.

<details>
<summary><strong>What controls the loading screen</strong></summary>

The [C++ game loop runs on a worker](../../native/app/build-app.sh#L85-L92). The browser can still respond while that game thread waits for data. Configuration and saved graphics options can override the defaults in this guide.

[GroundScene starts the load](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1524-L1540). The engine enables [`preloadWorldSnapshot`](../../native/source/engine/client/library/clientGame/src/shared/core/ConfigClientGame.cpp#L1113-L1116) by default at a memory limit of 375 MiB or more. The [template loop](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L957-L1024) uses `[ClientGame] loadingSliceMs`, which defaults to 1,000 ms per call. A shorter slice gives the game more chances to draw progress and handle messages. Finishing the same work can then take more frames.

[GroundScene advances two other preloaders](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L2220-L2246). The [space preloader](../../native/source/engine/client/library/clientGame/src/shared/core/SpacePreloadedAssetManager.cpp#L295-L320) uses the same setting for its own slice. The [file cache](../../native/source/engine/shared/library/sharedUtility/src/shared/CachedFileManager.cpp#L183-L202) has a separate one-second loop when it has files to read. Changing the template slice alone cannot cap the whole update.

The [readiness checks](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1982-L2002) govern the [camera turn](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L2455-L2479). Three optional settings default to off.

- [`loadingPreparesPlanet`](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L599-L629) starts work on the selected planet before entry.
- `loadingLooksRound` scans other directions while the current one loads. The final turn still happens.
- [`[ClientTerrain] earlyLoadEnd`](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance.cpp#L2334-L2349) lets play begin once enough ground is ready, even with terrain requests pending.

</details>

## Moving through the world

As you walk, Classic checks which nearby objects it still needs to create. It examines up to **1,000 entries per update** by default. Each can require a template fetch and a building layout check.

At the doorway, a separate loop checks every object in the newly visible room. The 1,000-entry limit doesn’t apply inside that loop.

<details>
<summary><strong>When Classic can reuse a search</strong></summary>

A room is one example of a cell. [WorldSnapshot can skip the search](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1233-L1306) when the player stays in the same cell, moves [less than 4 m](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L470-L481) and has no pending work.

Entries waiting for deletion can force another search even if the player barely moves. With [`shortSearch` enabled by default](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L145-L164), the client [gathers candidates](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1154-L1181) from an area widened by 8 m. It can [recheck those candidates](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1070-L1088) while the list stays valid and the player remains within 7 m of the search center.

Follow the [main creation loop](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1371-L1415), the [template and layout checks](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L199-L252) and the [separate loop for visible interiors](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1451-L1484).

</details>

### What stays in memory

The shop usually stays in memory until you leave the planet. Its model templates have a separate lifetime. Classic can reuse a named template for 15 to 20 seconds after its last reference disappears.

<details>
<summary><strong>Object removal and template expiry</strong></summary>

The [original deletion test](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1486-L1507) sees a distance of zero on the active search path. Moving out of range alone usually leaves the object in place.

[`unloadFarObjects`](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1115-L1149) defaults to off. Enabling it allows the client to remove up to four whole objects per full search, starting at 1.5 times their loading radius. It protects the player’s building and skips objects whose contents extend beyond the client cache. Returning can then require creating those objects again.

The client [enables timed appearance templates](../../native/source/game/client/application/SwgClient/src/win32/ClientMain.cpp#L331-L340). Eligible named templates [enter the cache after their last reference](../../native/source/engine/shared/library/sharedObject/src/shared/appearance/AppearanceTemplateList.cpp#L357-L377). The [default retention time](../../native/source/engine/shared/library/sharedObject/src/shared/core/ConfigSharedObject.cpp#L57-L59) is 15 seconds plus up to 5 seconds of random variation. A [repeat request](../../native/source/engine/shared/library/sharedObject/src/shared/appearance/AppearanceTemplateList.cpp#L583-L592) can reclaim a template before the update loop expires it.

</details>

### Optional work ahead of the player

Two options let Classic create nearby objects first or fetch templates along your route. Both default to off. Turning in place won’t trigger a fresh search along that route.

<details>
<summary><strong>Distance ranking and the prefetch radius</strong></summary>

[`[ClientGame/WorldSnapshot] nearestFirst`](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1195-L1219) ranks new objects by distance relative to each object’s loading radius. The camera’s queue for model detail has its own ordering.

[`[ClientGame] snapshotPrefetchMeters`](../../native/source/engine/client/library/clientGame/src/shared/core/SnapshotPrefetch.cpp#L141-L155) defaults to zero, leaving the prefetch worker off. A positive margin lets [movement trigger a search](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L399-L442) for up to 64 distinct template names per pass. The player generally needs to travel at least one eighth of the margin between passes.

</details>

## Building the ground

A patch of ground can split into four smaller tiles. Workers can finish the fourth tile first. Classic inserts them in request order, so a late first tile holds up the other three.

During play, Classic aims to spend **1 ms per frame** adding finished terrain. It takes the first available tile and checks the clock only between groups of siblings. A group can run over time. New ground can also trigger vegetation updates.

<details>
<summary><strong>Tile order, worker count and jumps over 512 m</strong></summary>

1. **Select.** With `keepTerrainSelection` set to its default of 2, the selector can [reuse unchanged branches](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L855-L878) of the terrain tree.
2. **Order.** With `orderGroundRequests` on by default, the [priority calculation](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L476-L492) favors the original client’s coverage, then close and nearby ground, other visible tiles and the remainder. A [table keyed by position and size](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1604-L1692) avoids scanning the pending list for each tile. The game prepares the new order before taking the worker lock.
3. **Build.** [Threaded generation](../../native/source/engine/client/library/clientTerrain/src/shared/core/ConfigClientTerrain.cpp#L271-L273) is on. The default `groundWorkers=0` uses the [reported processor count](../../native/source/engine/shared/library/sharedFoundation/src/shared/ThreadBudget.h#L26-L42). The game assigns one worker below six processors, two at six or seven and three from eight onward. Workers [reserve positions in order](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1251-L1367) and build tiles outside the lock.
4. **Insert.** [`groundInsertMilliseconds`](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L151-L158) sets the target for the [insertion loop](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1424-L1486). Initial fill and [jumps over 512 m](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance.cpp#L1266-L1278) can bypass the limit until selection finishes. When [rebuilding changed terrain](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1521-L1596), the game waits for the whole replacement set before swapping it in. Either case can produce a larger burst than ordinary travel.

</details>

## Turning the camera

Turn back toward the shops. Each model can have several levels of detail (LOD). While the right one loads, Classic looks for a version it can draw now. If none is ready, it can return no model for that object.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/model-choice-compact.svg">
  <img src="../assets/model-choice.svg" alt="Two example meshes represent the same shape. The game can draw the loaded 64-triangle mesh while the requested 256-triangle mesh loads. If no detail level is ready, the game can skip that object.">
</picture>

A nearby shop takes priority over a distant tower. During play, the game thread checks its **4 ms** allowance after each request, so it always handles at least one. During scene loading it skips that time check.

### Why the queue changes at 64

The earlier browser queue scanned a list for duplicates. To serve the nearest request, it scanned again, removed that entry and shifted the rest. With 512 distinct requests, finding each successive nearest item took 511 comparisons, then 510, down to one. That’s **130,816 distance comparisons** just to decide the order.

Classic keeps the simple scan for small batches. When a request arrives with 64 pending, the queue automatically builds an index to find duplicates and a heap to pick the nearest item.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/model-priority-compact.svg">
  <img src="../assets/model-priority.svg" alt="Three queued requests in order of squared distance from the camera. With these example distances, model B at 10 m comes first, C at 20 m second and A at 40 m third. Equal distances preserve first-request order.">
</picture>

<details>
<summary><strong>Which requests qualify, tie or get cancelled</strong></summary>

The [distance selector](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L708-L752) looks for a loaded alternative. With the asynchronous loader active and [`readLevelsWhileDrawing` off](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L88-L93), the [draw path](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L284-L290) queues a level when the template has yet to make an instance of it. The request records squared camera distance. A level the template has already made can take the immediate path. [Forced low detail](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L577-L601) bypasses this queue. Forced high detail uses it for the finest level.

The [game loop](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1208-L1216) calls [`makeWantedLevels`](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L267-L279) before loader callbacks. [`DetailWanted`](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L26-L104) keeps the following rules across the switch.

- A second request for the same object and level keeps the [smaller distance](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L109-L134). Equal distances keep the first request’s place, even when a closer update creates the tie.
- [Leaving the world](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L807-L814) or destroying an object cancels every pending level for it. The [queue skips stale entries](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L136-L172), so a new object at the same address starts with a fresh position.
- [Rebuilding the index](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L203-L237) compacts live requests in order to bound storage. A distance of `NaN` sends the batch back to the original scan.

[`finestAhead` defaults to on and forced high detail defaults to off](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L62-L80). [Requesting the finest level in advance](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L298-L351) requires both. When the visible queue is empty and the scene has finished loading, the client can request one nearby finest level per frame. The defaults allow eight outstanding loads within 128 m of the player.

</details>

## Finishing background work

Workers can finish many reads in parallel. Their callbacks still run on the game thread. The default settings place no limit on the number of ordinary callbacks in a frame.

<details>
<summary><strong>Loader threads, callbacks and frame budgets</strong></summary>

The [asynchronous loader](../../native/source/engine/shared/library/sharedFile/src/shared/ConfigSharedFile.cpp#L39-L44) defaults to on. It [needs a data file](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L965-L978) for the current shader capability. Without that file the deferred model queue cannot run.

By default, the browser [follows dependencies and unpacks files in the background](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1045-L1056). The loader can unpack files itself. It gets no extra unpacking helper below four processors, one at four to seven and two from eight onward.

The [archive reader](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp#L154-L163) and [direct game thread reads](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp#L330-L357) that bypass the ordinary queue are on by default. They reduce competition for the queue. A missing block can still [make the requesting thread wait](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp#L992-L1028).

The [callback loop](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1784-L1827) reads `asynchronousLoaderCallbacksPerFrame`. Its default of zero means [no count limit](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1940-L1950). With the frame budget off, explicitly lower-priority work has a [separate 4 ms allowance](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L167-L175) per callback pass.

[`[SharedFoundation] frameBudget`](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1129-L1144) defaults to off. Enabling it gives participating work targets of 4 ms during play, 8 ms for catch-up and 100 ms during loading. The [scheduler](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameBudget.h#L79-L125) estimates cost from earlier work. [Nearby requests, cancellations and a blocked reader](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L405-L438) can bypass deferral. This budget cannot cap the duration of a whole frame.

</details>

## Check ordering and cancellation

A new object can reuse the address of one that just left the world. It must never inherit the old one’s place in the queue.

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

With four requests, the new queue was slightly slower. Median time rose from **0.046 to 0.065 µs** in a Memory64 test with the game’s STLport headers. With 512 requests it fell from **372.03 to 35.03 µs**.

The test timed the queue alone. How many requests a turn produces, and what it costs to make and draw those models, depend on the scene.

<details>
<summary><strong>All seven batch sizes with the game’s STLport headers</strong></summary>

The earlier browser queue and the current header ran in one standalone Memory64 program. The driver gave each the same sequence of squared distances for unique objects, alternated which queue ran first and checked matching output. It timed each batch from the first request until the queue emptied.

| Requests | Linear queue (µs) | Current queue (µs) |
| ---: | ---: | ---: |
| 4 | 0.046 | 0.065 |
| 16 | 0.509 | 0.554 |
| 64 | 6.29 | 6.43 |
| 128 | 23.73 | 7.25 |
| 512 | 372.03 | 35.03 |
| 1,024 | 1,484.62 | 68.12 |
| 4,096 | 23,475.83 | 392.33 |

The figures are median microseconds per batch over seven paired samples after a warm-up. Smaller batches ran more times per sample. The 4,096-request batch is a stress test.

The run used Emscripten 7.0.5 at `-O2` with the project’s STLport headers and a Node.js 26.13.1 worker on Linux x64. The standalone allocator used ordinary C++ allocation. Timing excludes real file reads, appearance creation, rendering and browser scheduling.

</details>

### Replay both compiler targets

A second test ran both queues on Linux x86-64 and in Memory64 under Node.js. Compare the queues **within each target**. Each build uses its toolchain’s default standard library.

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

For a gameplay comparison, [repeat a playable session](../TESTING-AND-BENCH.md#confirm-a-playable-session) with the same camera path, display rate and graphics settings. Separate the first visit from the return trip. Record the slowest frames as well as typical ones. At 60 Hz the entire frame has about 16.7 ms. At 120 Hz it has about 8.3 ms. A single callback or terrain insertion can take time away from other work at either rate.

---

[← Camera](input-and-camera.md)  ·  [The tour](README.md)  ·  [Archives →](asset-streaming.md)

# How Classic streams the world

[Performance guide](README.md) · [Documentation](../README.md)

Walking into a town can bring new buildings into the world. Turning around can request more detailed models for buildings already there. Both actions can delay a frame, even when workers read the files.

![Illustration of terrain triangles following an open valley from a wireframe hillside to a forest and tower](../assets/landscape.webp)

*Terrain and buildings have different jobs. The ground needs a continuous surface. The tower needs a model at a useful level of detail.*

| When the pause happens | Start here |
| --- | --- |
| Entering the world | [Snapshot preload and readiness](#entering-the-world) |
| Crossing into a new area or room | [Object creation and lifetime](#moving-through-the-world) |
| Waiting for the ground to fill in | [Terrain selection and insertion](#building-the-ground) |
| Turning the camera | [Level of detail requests](#turning-the-camera) |
| Many files finish at once | [Game thread callbacks](#finishing-background-work) |

Classic [runs the C++ game loop on a worker](../../native/app/build-app.sh#L85-L92). This guide calls it the game thread. When it waits for data, the page can still respond while the game stops producing frames.

The defaults below apply before configuration and saved graphics options. **The game checks time limits between pieces of work.** An individual file read, template or group of terrain tiles can exceed a limit.

## Entering the world

The world snapshot describes placed objects, their templates and which objects belong to each room. [GroundScene starts the load](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1524-L1540). The engine reads scene data and builds its spatial index before [preloading templates](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L957-L1024). It [enables `preloadWorldSnapshot` by default](../../native/source/engine/client/library/clientGame/src/shared/core/ConfigClientGame.cpp#L1113-L1116) when its memory limit is at least 375 MiB.

In the browser, `[ClientGame] loadingSliceMs` defaults to **1,000 ms per call**. The loop checks the clock before each template. A long call can delay progress updates. A shorter slice gives the game more opportunities to draw the loading screen and service messages, but can take more frames to finish.

[GroundScene also advances other preloaders](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L2220-L2246). The [space preloader](../../native/source/engine/client/library/clientGame/src/shared/core/SpacePreloadedAssetManager.cpp#L295-L320) uses its own slice with the same setting. The [file cache](../../native/source/engine/shared/library/sharedUtility/src/shared/CachedFileManager.cpp#L183-L202) has a separate one-second loop when it has files to read. Changing a single setting cannot cap the whole update.

[Scene readiness](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L1982-L2002) depends on all three preloaders, an idle loader, stable terrain and the player object. The loading camera [turns in 16 steps](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L2455-L2479) as those checks pass, exposing assets in each direction.

These optional settings default to off.

- [`loadingPreparesPlanet`](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L599-L629) allows work on the selected planet before entering it.
- `loadingLooksRound` scans other directions while the current one loads. The final turn still happens.
- [`[ClientTerrain] earlyLoadEnd`](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance.cpp#L2334-L2349) can accept enough terrain to play while requests remain pending.

## Moving through the world

[WorldSnapshot compares nearby nodes with loaded ones](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1233-L1306). With no pending work, it can skip the search while the player stays in the same cell and moves [less than 4 m](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L470-L481). A room inside a building is one example of a cell.

The browser enables [`shortSearch` by default](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L145-L164). Objects can stay on the pending deletion list, forcing repeated searches even when the player barely moves. The client [gathers candidates](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1154-L1181) in a search widened by 8 m. It can [recheck that list](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1070-L1088) while the player stays within 7 m of the search center and the list remains valid.

[The normal creation loop](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1371-L1415) visits up to 1,000 pending entries per update by default. Each entry can require a [template fetch and layout check](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L199-L252). [Newly visible interiors](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1451-L1484) have a separate loop over all the cell’s children. A single doorway can expose a lot of work.

### What stays in memory

The [original distance test](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1486-L1507) sees a zero distance on the active search path, so passing out of range alone normally leaves these objects resident until the player leaves the planet. The [`unloadFarObjects` option](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1115-L1149) defaults to off. When enabled, it removes up to four whole objects per full search, starting at 1.5 times their loading radius. It protects the player’s building and skips objects with contents outside the client cache. Revisiting an area can then require recreating its objects.

Templates have a separate lifetime. The client [enables timed appearance templates](../../native/source/game/client/application/SwgClient/src/win32/ClientMain.cpp#L331-L340). Eligible named templates can [remain cached after the last reference](../../native/source/engine/shared/library/sharedObject/src/shared/appearance/AppearanceTemplateList.cpp#L357-L377) for [15 seconds plus up to 5 seconds](../../native/source/engine/shared/library/sharedObject/src/shared/core/ConfigSharedObject.cpp#L57-L59) of random variation. A [repeat request](../../native/source/engine/shared/library/sharedObject/src/shared/appearance/AppearanceTemplateList.cpp#L583-L592) can reuse one before the update loop expires it.

### Optional work ahead of the player

- [`[ClientGame/WorldSnapshot] nearestFirst`](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L1195-L1219) orders new objects by distance relative to each object’s loading radius. It defaults to off and is independent of the nearest-first detail queue below.
- [`[ClientGame] snapshotPrefetchMeters`](../../native/source/engine/client/library/clientGame/src/shared/core/SnapshotPrefetch.cpp#L141-L155) defaults to zero, leaving the prefetch worker off. A positive margin lets [movement trigger a search](../../native/source/engine/client/library/clientGame/src/shared/core/WorldSnapshot.cpp#L399-L442) for up to 64 distinct template names per pass. The player generally needs to travel at least one eighth of the margin between passes. Turning in place does not trigger another pass.

## Building the ground

The terrain system divides the ground into tiles. A tile can split into four smaller tiles for more detail. The browser avoids repeating work at several points.

1. **Select tiles.** `keepTerrainSelection` defaults to 2. The selector can [reuse unchanged branches](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L855-L878) of the terrain tree.
2. **Order requests.** `orderGroundRequests` defaults to on. The [priority calculation](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L476-L492) favors the original client’s coverage, then close and nearby ground, then other visible tiles and the remainder. A [lookup table keyed by position and size](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1604-L1692) avoids scanning the pending list for each tile. The new request order is prepared before taking the worker lock.
3. **Generate tiles.** [Threaded generation](../../native/source/engine/client/library/clientTerrain/src/shared/core/ConfigClientTerrain.cpp#L271-L273) is on. The default `groundWorkers=0` uses the [reported processor count](../../native/source/engine/shared/library/sharedFoundation/src/shared/ThreadBudget.h#L26-L42). It selects one worker below six processors, two at six or seven and three from eight onward. Workers [reserve positions in request order](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1251-L1367) and build tiles outside the lock.
4. **Insert completed tiles.** The game thread takes results in order. An unfinished first tile holds up later ones. During normal play, [`groundInsertMilliseconds` defaults to 1](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L151-L158). The [insertion loop](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1424-L1486) takes the first available tile and checks time only between groups of siblings. Terrain changes can also trigger vegetation updates.

Initial fill and [jumps over 512 m](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance.cpp#L1266-L1278) can bypass the insertion limit until selection completes. [Rebuilding changed terrain](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance_LevelOfDetail.cpp#L1521-L1596) waits for the set of replacement tiles before swapping them in. These cases can produce a larger burst than ordinary travel.

## Turning the camera

A model can have several levels of detail (LOD). When a requested level is missing, the [distance selector](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L708-L752) looks for a loaded alternative. It can return no level if none is ready.

With the asynchronous loader active and [`readLevelsWhileDrawing` off](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L88-L93), [the draw path](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L284-L290) queues a missing level that has no instance yet for its template. It records squared camera distance. If the template has already made that level, the client can use it immediately. [Forced low detail](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L577-L601) bypasses this queue. Forced high detail uses the same queue for the finest level.

The [game loop](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1208-L1216) services requests before loader callbacks. During play, [`makeWantedLevels`](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L267-L279) checks a **4 ms** allowance after each item. At least one pending item gets a turn. During scene loading this check is skipped.

### Why the queue changes at 64

The original queue scanned a vector for duplicates on every request. Each removal found the minimum again and shifted later entries. Draining a large burst required repeated scans of a shrinking list.

[`DetailWanted`](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L26-L104) keeps that simple approach for a fresh batch of up to 64 pending requests. Another request with 64 pending switches to an object index for duplicate lookup and a heap for the next item. There is no separate setting to turn this on.

- **Nearest first.** A duplicate means the same object and level. The [smaller distance wins](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L109-L134), even if a later request is farther away.
- **Stable ties.** Equal distances keep the first request’s place. Moving an existing request closer preserves its original place among ties.
- **Safe cancellation.** [Removal from the world](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L807-L814) and destruction cancel every pending level for that object. [The queue skips stale entries](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L136-L172), so a new object at the same address starts with a fresh position.
- **Bounded storage.** [Rebuilding the index](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailWanted.h#L203-L237) compacts live requests in order. A distance of `NaN` sends the batch back to the original scan.

[`finestAhead` defaults to on and forced high detail defaults to off](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L62-L80). [Ahead-of-time requests require both](../../native/source/engine/client/library/clientObject/src/shared/appearance/DetailAppearance.cpp#L298-L351). With that setting active, an empty visible queue and no scene load, the client can request one nearby finest level per frame. Defaults allow eight outstanding loads within 128 m of the player.

## Finishing background work

The [asynchronous loader is enabled by default](../../native/source/engine/shared/library/sharedFile/src/shared/ConfigSharedFile.cpp#L39-L44). It [needs the loader data file](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L965-L978) for the current shader capability. Without it, the deferred detail path above cannot run.

The browser [follows dependencies named in files and unpacks them in the background](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1045-L1056) by default. The thread policy adds no unpack helper below four processors, one at four to seven and two from eight onward. The loader itself can unpack too.

The [archive reader](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp#L154-L163) and [game thread reads that bypass the ordinary queue](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp#L330-L357) are on by default. A missing block can still [make the requesting thread wait](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp#L992-L1028). Background I/O reduces contention but does not guarantee a cache hit.

Completed loads can also bunch up. `asynchronousLoaderCallbacksPerFrame` defaults to zero, so the [ordinary callback loop](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1784-L1827) has [no count limit](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1940-L1950). Work explicitly marked as lower priority has [a separate 4 ms allowance](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L167-L175) per callback pass when the frame budget is off.

[`[SharedFoundation] frameBudget`](../../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp#L1129-L1144) defaults to **off**. Enabling it gives participating work targets of 4 ms during play, 8 ms for catch-up and 100 ms during loading. The [scheduler](../../native/source/engine/shared/library/sharedFoundation/src/shared/FrameBudget.h#L79-L125) estimates cost from earlier work. [Near requests, cancellations and a blocked reader](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L405-L438) can bypass deferral. This setting does not impose a deadline on the entire frame.

## Check ordering and cancellation

From the repository root on Linux, use Bash, GNU C++14, `sed` and `timeout`. Neither check needs game files or a browser.

```sh
bash native/app/tests/detail_wanted_test.sh
bash native/app/tests/terrain_chunk_lookup_test.sh
```

The [detail test](../../native/app/tests/detail_wanted_test.cpp) compares against a linear queue across threshold crossings, ties, repeated requests, partial drains, cancellation and address reuse. Expect `39605 matching pops and empty checks`. The [terrain test](../../native/app/tests/terrain_chunk_lookup_test.cpp) compares request ordering and exercises worker completion. Look for `terrain_chunk_lookup_test: OK`.

## Measure a queue burst

This comparison times only the queue bookkeeping for a batch of unique object requests, from the first request until the queue empties. The original linear queue and the current header ran in the same standalone Memory64 program. Each used the same sequence of squared distances. The driver alternated which ran first and checked matching output.

| Requests | Linear queue (µs) | Current queue (µs) |
| ---: | ---: | ---: |
| 4 | 0.046 | 0.065 |
| 16 | 0.509 | 0.554 |
| 64 | 6.29 | 6.43 |
| 128 | 23.73 | 7.25 |
| 512 | 372.03 | 35.03 |
| 1,024 | 1,484.62 | 68.12 |
| 4,096 | 23,475.83 | 392.33 |

The table shows **median microseconds per batch** over seven paired samples after a warm-up. Each sample repeated small batches more times. The run used Emscripten 7.0.5 at `-O2` with the project’s STLport headers and a Node.js 26.13.1 worker on Linux x64. The standalone allocator used ordinary C++ allocation.

The tiny batches were slightly slower. The index paid off in the larger cases. The 4,096-request row is a stress test. These timings exclude real file reads, appearance creation, rendering and browser scheduling. They cannot tell us how often a particular camera turn produces a large queue or how much frame time it saves.

<details>
<summary>Run a standalone comparison with Emscripten and Node.js</summary>

Use a shell with `em++` from the [native toolchain](../../native/README.md#toolchain) and Node.js 24 or newer. Run this from the repository root. This compact replay uses the same request pattern and a linear reference queue. It uses the SDK’s standard library and runs directly in Node.js, so expect different absolute times. The program stops if the output checksums disagree.

```sh
(
  set -eu
  dir=$(mktemp -d)
  inc=native/source/engine/client/library/clientObject/src/shared/appearance
  cat > "$dir/queue.cpp" <<'cpp'
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include "DetailWanted.h"

struct alignas(16) Object { unsigned long data[12]; } objects[4096];
using Current = DetailWanted<Object>;
using Entry = Current::Entry;

struct Linear {
    std::vector<Entry> entries;
    void want(Object *object, int level, float distance) {
        for (auto &e : entries)
            if (e.item == object && e.level == level) {
                e.distance = std::min(e.distance, distance);
                return;
            }
        entries.push_back({object, level, distance});
    }
    bool takeNearest(Entry &e) {
        if (entries.empty()) return false;
        auto first = std::min_element(entries.begin(), entries.end());
        e = *first;
        entries.erase(first);
        return true;
    }
};

template<class Queue>
double timeBatch(int n, int rounds, unsigned long long &sum) {
    using Clock = std::chrono::steady_clock;
    auto start = Clock::now();
    unsigned seed = 30267;
    sum = 0;
    Queue q;
    for (int r = 0; r < rounds; ++r) {
        for (int i = 0; i < n; ++i) {
            seed = seed * 1664525u + 1013904223u;
            q.want(objects + i, 2, float((seed >> 9) % 1024));
        }
        Entry e;
        for (int i = 0; i < n; ++i) {
            if (!q.takeNearest(e)) std::abort();
            sum = sum * 65599u + (e.item - objects) + e.level + unsigned(e.distance);
        }
        if (q.takeNearest(e)) std::abort();
    }
    return std::chrono::duration<double, std::micro>(Clock::now() - start).count() / rounds;
}

int main() {
    std::puts("requests linear_us current_us");
    for (int n : {4, 16, 64, 128, 512, 1024, 4096}) {
        int rounds = std::max(1, std::min(50000, 1800000 / (n*n + 1)));
        double a[7], b[7];
        for (int i = -1; i < 7; ++i) {
            unsigned long long x, y;
            int count = i < 0 ? 1 : rounds;
            int k = std::max(i, 0);
            if (i % 2) b[k] = timeBatch<Current>(n, count, y);
            a[k] = timeBatch<Linear>(n, count, x);
            if (!(i % 2)) b[k] = timeBatch<Current>(n, count, y);
            if (x != y) std::abort();
        }
        std::sort(a, a+7);
        std::sort(b, b+7);
        std::printf("%d %.4f %.4f\n", n, a[3], b[3]);
    }
}
cpp
  em++ -m64 -O2 -std=gnu++14 -I"$inc" "$dir/queue.cpp" -o "$dir/queue.cjs"
  node "$dir/queue.cjs"
  rm "$dir/queue.cpp" "$dir/queue.cjs" "$dir/queue.wasm"
  rmdir "$dir"
)
```

</details>

For a gameplay comparison, [repeat a playable session](../TESTING-AND-BENCH.md#confirm-a-playable-session) with the same camera path, display rate and graphics settings. Separate the first visit from the return trip. Record the slowest frames as well as typical ones. At 60 Hz the entire frame has about 16.7 ms. At 120 Hz it has about 8.3 ms. A single callback or terrain insertion can take time away from other work at either rate.

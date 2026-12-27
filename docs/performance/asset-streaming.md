# Streaming game assets into Classic

[Performance guide](README.md) · [Documentation](../README.md)

Classic leaves the game archives in your client folder. The local gateway checks which files to mount. The browser fetches the byte ranges the C++ client needs and keeps recently used blocks in memory.

To measure folder selection and catalog setup, run this from the repository root with Node.js 24 or later. The benchmark creates its own temporary files. It needs no installed game, browser, gateway or Git history.

```sh
node tools/bench-classic-start.mjs
```

[Compare results](#compare-startup-costs) · [Follow a read](#follow-a-read-from-the-game-to-disk) · [Check memory use](#account-for-memory-and-copies) · [Diagnose a pause](#diagnose-a-pause)

## Compare startup costs

The largest change was **first selection**. This step now reads the configuration and archive names once. It skips the JavaScript model reader and its mesh and texture checks when launching the C++ client.

| Stage | Before p50 | After p50 | Before p95 | After p95 |
| --- | ---: | ---: | ---: | ---: |
| First selection | 84.046 ms | 0.810 ms | 128.451 ms | 1.365 ms |
| Explicit recheck | 0.959 ms | 0.632 ms | 1.848 ms | 0.887 ms |
| Catalog admission | 4.928 ms | 3.278 ms | 11.782 ms | 4.194 ms |

This run compared `c6ccd50d` with `802b6326` on Linux x64 using Node.js 26.13.1 at low process priority (`nice -n 19`). Each checkout had one warm-up and 15 timed rounds. The order alternated, starting with the older checkout. The tool uses nearest-rank percentiles, so **p95 here is the slowest sample**. Machine load and the operating system’s file cache affect the timings.

### Reproduce the comparison

1. Run the [startup benchmark](../../tools/bench-classic-start.mjs) above to measure the current checkout. Add `--json` for individual samples.
2. For a comparison, set `BASELINE` to the root of a trusted second checkout containing compatible `GameFiles` and `buildCatalog` exports. The tool imports and executes its JavaScript.

   ```sh
   node tools/bench-classic-start.mjs --baseline "$BASELINE" --iterations 15 --json
   ```

3. Compare the file operations before comparing milliseconds. The [regression tests](../../test/bench-classic-start.test.js) check the current operation counts without imposing a speed threshold.

   ```sh
   node --test test/bench-classic-start.test.js test/native-live-admission.test.js test/r2-files-08-stable-archive-ids.test.js
   ```

The fixture mounts one 1,628,409-byte table of contents (TOC) over 64 small TRE archives. Six entries exercise the old selection checks. Another 32,768 unique texture names reuse a tiny image across the archives. This stresses index processing with very little payload data.

Each sample creates a fresh `GameFiles` instance, times `status()` and `status(true)` separately, then closes it. A third timer covers `buildCatalog` with previously discovered archive rows and no reference hashes. Real launches also discover loose files, load the Wasm module, restore the profile and enter the game. Adding these three numbers together would miss that work.

| Main-thread work | Before | After |
| --- | ---: | ---: |
| Selection directory scans | 5 | 1 |
| Selection configuration opens | 3 | 1 |
| Selection TOC opens | 4 | 1 |
| Selection TOC bytes read | 1,630,821 | 804 |
| Selection TRE opens | 70 | 0 |
| Admission TOC opens | 2 | 1 |
| Admission TRE opens | 128 | 64 |

The tool counts synchronous Node file operations in a separate untimed pass before warm-up. Worker I/O and physical disk access are outside these counts.

## Trace folder selection and catalog setup

1. **Select the folder.** [GameFiles](../../lib/game-files.js) reuses the successful native probe. An explicit recheck still probes again. The JavaScript visual reader starts only if a consumer calls `requireAssets`.
2. **Discover the mounts.** [Archive discovery](../../lib/player-archives.js) follows settings from `client.cfg` and the local files it includes. For this fixture it reads a 36-byte TOC header and 64 archive names of 12 bytes each. The full client also checks for supported loose files.
3. **Admit each archive.** [The catalog builder](../../lib/native-app.js) validates and hashes the same bytes in one open file. It reads a 36-byte TRE header or the complete TOC, capped at 16 MiB. It checks the path and descriptor against the file’s device, inode, size, modification time and change time. The TRE header hash covers only the header.
4. **Bind the catalog.** [Browser startup](../../public/native/boot.mjs) ties the settings and manifest to a launch with `X-SWG-Boot`. It registers archive and loose-file IDs with the Wasm client and seals the list before starting play.

One admission read per archive applies to a catalog build. Configuration discovery and later game reads still do their own work. A changed launch can require a fresh catalog.

## Follow a read from the game to disk

The [Windows file layer](../../native/source/engine/shared/library/sharedFile/src/win32/OsFile.cpp) opened a file handle, moved its cursor when needed and called `ReadFile`. The [archive search code](../../native/source/engine/shared/library/sharedFile/src/shared/TreeFile_SearchNode.cpp) maps a virtual name to the archive and byte offset. Classic keeps this lookup and the game’s decoding code.

The [browser file layer](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp) resolves writable files under `/swg` locally and uses catalog rows for mounted data. A read can finish in memory or travel through the gateway.

```mermaid
flowchart TD
    A[Game or loader requests bytes] --> B{Already in memory?}
    B -->|Yes| C[Copy bytes to caller]
    B -->|No| D[Group missing blocks into ranges]
    D --> E[Browser worker requests a range]
    E --> F[Gateway checks the file and reads at the offset]
    F --> G[Worker validates the response and fills Wasm memory]
    G --> C
```

### Overlap reads without changing the caller

A synchronous C++ read still waits for the requested bytes. The [Classic build](../../native/app/build-app.sh) runs the game on a worker, keeping that wait off the browser UI thread. A missing block can still delay a frame.

- [FileStreamer](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp) lets the game thread request urgent bytes directly with `readAt` in slices up to 512 KiB. It can service work while waiting and fall back to the normal queue.
- [The streaming thread](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamerThread.cpp) reads in 128 KiB pieces. When it announces a longer read, `willRead` can queue later spans while the caller fetches the first. Up to four helpers share 256 job slots. Waiting readers take priority over announced reads and speculative work.
- With `archiveReader` enabled, a dedicated worker can run six asynchronous `fetch` requests concurrently on loopback. It needs `Atomics.waitAsync`. Unsupported, busy or failed reads can fall back to synchronous XMLHttpRequest on a worker. The 250 ms fallback threshold applies only while a request waits to be claimed. A stalled transfer can take longer as the reader retries.

### Check the response and reuse the file handle

A [range request](../NATIVE-HTTP-API.md) uses `GET /native/archive/<id>` with `X-SWG-Archive: range-v1` and an explicit inclusive range such as `Range: bytes=0-65535`. The maximum is 512 KiB. The asynchronous reader requires an exact `206` response with the expected URL, `Content-Range`, byte count and no content encoding.

The [handle pool](../../lib/native-archive-handles.js) keeps up to 64 reusable handles and evicts the least recently used idle handle first. It can open temporary handles when all are busy. The gateway checks both the path and descriptor before and after asynchronous positional reads. Metadata checks are synchronous, so a slow filesystem can still hold up other requests.

When a catalog changes, [the gateway](../../lib/native-app.js) attaches matching path and file identity pairs to the replacement before releasing the old catalog. Unchanged handles stay open. Changed entries retire once active reads finish.

### Recover after a gateway restart

The gateway normally derives opaque IDs from a persistent local key, path, size and modification time. An ID locates a catalog entry. The gateway separately checks file identity on each disk read.

- Within one process, up to 16,384 retired entries can still serve existing tabs after a folder switch.
- After a restart, the first unresolved stable ID can trigger a catalog rebuild for the selected folder. Concurrent requests share that rebuild. The same key and unchanged files let a running page resume range reads. Random IDs lack this property.
- A changed file can cause `409`. An unknown ID returns `404` and an invalid range returns `416`. Restart the client after patching the folder because previously cached bytes can survive a file change.

This recovery covers archive reads only. A game session or network connection may still need to reconnect.

## Account for memory and copies

The [block cache](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp) shares 64 KiB blocks across readers. Sequential access can fetch up to eight blocks at a time. Random access generally requests just the missing blocks. Reading ahead trades more bytes and possible evictions for fewer round trips.

| Storage | Default limit |
| --- | ---: |
| Least recently used archive blocks | 96 MiB |
| Retained blocks for TREs and TOCs up to 4 MiB each | 16 MiB combined |
| Idle gateway response buffers | 16 × 512 KiB |

Each limit applies to a separate pool. The Memory64 build starts with 256 MiB of Wasm memory and allows growth up to 16 GiB. Active transfers, decoded assets and rendering resources add to the memory demand. The browser or host can run out of memory before that ceiling.

### Where can the gateway avoid a copy?

For socket reads of at least 16 KiB the gateway can read into a reusable buffer and send a zero-copy view of its filled region. A browser stream reader can reuse a 64 KiB input buffer when supported. JavaScript still copies received bytes into shared Wasm memory. C++ also copies data into cached blocks and caller buffers.

### Check read-ahead defaults

The following are `[SharedFile]` defaults. Changing them can shift work between startup and play.

- `archiveReader=true` and `readPastQueue=true` enable the asynchronous reader and the urgent game-thread path. During play the helper scheduler leaves one helper available for waiting reads.
- `prefetchFiles=true` lets the [asynchronous loader](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp) look four requests ahead with a 16 MiB threshold.
- `fetchAhead=true` and `fetchAheadStart=true` let [FetchAhead](../../native/source/engine/shared/library/sharedFile/src/shared/FetchAhead.cpp) record and replay file names. `fetchAheadMB=48` limits how much file data the saved names represent.
- [SmallFiles](../../native/source/engine/shared/library/sharedFile/src/shared/SmallFiles.cpp) can retain selected fragments separately. Its default budgets in MiB are `smallFilesMB=64`, `animationsMB=48`, `namedFilesMB=24` and `soundsMB=0`. The default delay is ten seconds of play. These budgets do not reserve memory up front.

### Distinguish profiles from archive copies

[Writable files](../../native/platform/wasm/userfs/library_swg_userfs.js) live in memory under `/swg` with batched persistence to IndexedDB. Startup refreshes root configuration files. The registry uses a separate `/profile` mount. The profile namespace starts with `swg-v1-source-` and includes a hash of the selected folder. Changing folder or browser origin, including port, can select different saved data.

[Optional archive copies](../../public/native/opfs-import.mjs) use the browser’s Origin Private File System. This requires browser support, Wasm exports and a full-file hash for each eligible entry. The normal live folder manifest omits these hashes, even with a reference list. On an eligible setup, `?opfs=1` uses existing copies. `?opfs=import` and `?opfs=fit` ask permission to copy files. The latter can skip files that exceed available space. Unavailable copies fall back to range reads.

## Diagnose a pause

1. **For a slow launch**, inspect `globalThis.__swgBootTelemetry` in the browser console after boot. Compare `configMs`, `manifestMs`, `archiveBindMs` and `profileMs` to identify the slow stage.
2. **During archive transfers**, run the [local transfer checks](../NATIVE.md#check-archive-transfers-locally) or measure the synthetic loopback endpoint separately.

   ```sh
   npm run native:bench -- --iterations 500 --warmup 100 --archive-bytes 4096 --json
   ```

   For 4 KiB ranges, the median request took 0.123 ms before and 0.120 ms after. Each figure is the median of eight per-run medians, alternating versions each round. Results overlapped, so this check showed no clear steady-state speedup.

3. **During play**, compare repeated visits with the first visit. A cold miss can wait on disk, network scheduling or a worker. Even a cache hit leaves decompression, object creation and graphics uploads. Neither synthetic benchmark measures frame time or time to a playable scene.

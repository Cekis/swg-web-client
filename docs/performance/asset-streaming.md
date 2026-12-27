<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/massassi.webp" width="100%" alt="The Great Massassi Temple on Yavin 4 rises above a canopy of broad leaves and pink blooms.">
</div>

[Inside the port](README.md)  /  **04** of 08

# Streaming game assets into Classic

A test folder holds 64 game archives. To find out which ones to use, the old launcher opened those archives 70 times. Classic now makes the same choice without opening a single one.

The answer fits in **804 bytes** of the table of contents. Each archive still gets its own check before play.

[Compare results](#compare-startup-costs) · [Follow a read](#follow-a-read-from-the-game-to-disk) · [Check memory use](#account-for-memory-and-copies) · [Diagnose a pause](#diagnose-a-pause)

## Compare startup costs

The median time to select this folder fell from **84.046 ms to 0.810 ms**. Classic reads the configuration and archive names once. Launching the C++ client also skips the JavaScript model reader and its mesh and texture checks.

A separate test of 4 KiB requests found no clear gain in transfer speed. The improvement came from avoiding work at launch.

<details>
<summary><strong>Stage timings and file counts before and after</strong></summary>

| Stage | Before p50 | After p50 | Before p95 | After p95 |
| --- | ---: | ---: | ---: | ---: |
| First selection | 84.046 ms | 0.810 ms | 128.451 ms | 1.365 ms |
| Explicit recheck | 0.959 ms | 0.632 ms | 1.848 ms | 0.887 ms |
| Catalog admission | 4.928 ms | 3.278 ms | 11.782 ms | 4.194 ms |

The test compared `c6ccd50d` with `802b6326` on Linux x64, using Node.js 26.13.1 at low process priority (`nice -n 19`). Each checkout had one warm-up and 15 timed rounds. The older checkout ran first, then the order alternated.

The p50 is the median. With 15 rounds and nearest-rank percentiles, **p95 is the slowest sample**. Machine load and the operating system’s file cache affect both figures.

| Main-thread work | Before | After |
| --- | ---: | ---: |
| Selection directory scans | 5 | 1 |
| Selection configuration opens | 3 | 1 |
| Selection TOC opens | 4 | 1 |
| Selection TOC bytes read | 1,630,821 | 804 |
| Selection TRE opens | 70 | 0 |
| Admission TOC opens | 2 | 1 |
| Admission TRE opens | 128 | 64 |

A separate untimed pass before warm-up counts synchronous file operations on the Node main thread. Worker I/O and physical disk access fall outside those counts.

</details>

### Reproduce the comparison

From the repository root, run the [startup benchmark](../../tools/bench-classic-start.mjs) with Node.js 24 or newer. It generates temporary files and needs no game installation, running gateway, browser or Git history.

```sh
node tools/bench-classic-start.mjs
```

<details>
<summary><strong>Compare checkouts and verify the counts</strong></summary>

Add `--json` to see individual samples. For a comparison, set `BASELINE` to the root of a trusted second checkout with compatible `GameFiles` and `buildCatalog` exports. The tool imports and executes JavaScript from that checkout.

```sh
node tools/bench-classic-start.mjs --baseline "$BASELINE" --iterations 15 --json
```

Compare file operations first. The [regression tests](../../test/bench-classic-start.test.js) check the current counts without imposing a speed threshold.

```sh
node --test test/bench-classic-start.test.js test/native-live-admission.test.js test/r2-files-08-stable-archive-ids.test.js
```

The generated folder has one 1,628,409-byte table of contents (TOC) covering 64 small TRE archives. Six entries exercise the earlier selection checks. Another 32,768 texture names reuse a tiny image across the archives. This tests a large index with very little image data.

Each sample creates a fresh `GameFiles` instance, times `status()` and `status(true)` separately, then closes it. A third timer measures `buildCatalog` with previously discovered archive rows and no reference hashes.

Adding the three times would leave out several parts of a real launch. The client also discovers loose files, loads the Wasm module, restores the profile and enters the game.

</details>

## Trace folder selection and catalog setup

**Selection** starts with `client.cfg` and the local files it includes. In the test folder, the launcher reads a 36-byte header and 64 archive names of 12 bytes each. That’s 804 bytes in all.

**Admission** checks the files on that list. The local gateway opens each archive once per catalog build. The browser registers the approved files with the game. The archives stay in your folder.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/archive-prefix-compact.svg">
  <img src="../assets/archive-prefix.svg" alt="In the generated 64-archive folder, selection reads 804 of 1,628,409 TOC bytes. The 36-byte header is followed by 64 names of 12 bytes each. Selection opens no TRE files. Admission later checks all 64.">
</picture>

<details>
<summary><strong>From folder checks to a sealed catalog</strong></summary>

1. [GameFiles](../../lib/game-files.js) reuses a successful native probe. An explicit recheck probes again. The JavaScript visual reader starts only when a consumer calls `requireAssets`.
2. [Archive discovery](../../lib/player-archives.js) follows the configuration and reads archive names. The full client also checks for supported loose files.
3. [The catalog builder](../../lib/native-app.js) validates and hashes the same bytes in one open file. For a TRE it reads and hashes only the 36-byte header. For a TOC it reads the whole file, capped at 16 MiB. It checks both the path and the open descriptor against the device, inode, size, modification time and change time.
4. [Browser startup](../../public/native/boot.mjs) binds the settings and manifest to the launch with `X-SWG-Boot`. It registers archive and loose-file IDs with the Wasm client and seals the list before play.

Configuration discovery and later game reads still do their own work. A changed launch can require a fresh catalog.

</details>

## Follow a read from the game to disk

A shop sign comes into view. To find its texture, the game looks up a virtual filename and gets an archive and byte offset. The Windows client opened a file handle, moved the cursor as needed and called `ReadFile`. Classic keeps the lookup and decoding code.

If the texture’s bytes are already in memory, the cache supplies them. Otherwise a browser worker asks the gateway for the missing range.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/archive-range-compact.svg">
  <img src="../assets/archive-range.svg" alt="A game or loader read copies cached bytes straight to the caller. On a miss, adjacent blocks form ranges. A browser worker requests a range, the gateway checks the file and reads at the offset, then the worker validates the reply and fills Wasm memory before the copy.">
</picture>

### Overlap reads without changing the caller

The game thread waits for its bytes. The browser interface can stay responsive because the game runs on a worker. A missing block can still cost a frame.

For long reads, Classic can fetch later pieces while the caller fetches the first. An urgent read can bypass the ordinary queue.

<details>
<summary><strong>Reader priorities, concurrency and fallback</strong></summary>

Compare the [Windows file layer](../../native/source/engine/shared/library/sharedFile/src/win32/OsFile.cpp) and the [archive lookup](../../native/source/engine/shared/library/sharedFile/src/shared/TreeFile_SearchNode.cpp) with the [browser file layer](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp). The latter handles writable files under `/swg` locally and resolves mounted data through catalog rows. The [Classic build](../../native/app/build-app.sh) puts the game on a worker.

- [FileStreamer](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp) lets the game thread request urgent bytes directly with `readAt` in slices up to 512 KiB. It can service work while waiting and fall back to the ordinary queue.
- [The streaming thread](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamerThread.cpp) reads in 128 KiB pieces. For longer reads, `willRead` can queue later spans while the caller fetches the first. Up to four helpers share 256 job slots. Waiting readers take priority over announced reads and speculative work.
- With `archiveReader` enabled, a dedicated worker can run six concurrent `fetch` requests on loopback. It needs `Atomics.waitAsync`. Unsupported, busy or failed reads can fall back to synchronous XMLHttpRequest on a worker.

The 250 ms fallback threshold covers only the wait for a reader to claim the request. A stalled transfer can take longer while the reader retries.

</details>

### Check the response and reuse the file handle

The next time you pass the sign, the gateway may still have its archive open. It keeps up to 64 reusable handles. On every disk read it checks that the path and handle still point to the expected file.

<details>
<summary><strong>Range headers, response checks and handle reuse</strong></summary>

A [range request](../NATIVE-HTTP-API.md) uses `GET /native/archive/<id>` with `X-SWG-Archive: range-v1`. The range is inclusive, for example `Range: bytes=0-65535`. The maximum is 512 KiB. The asynchronous reader requires an exact `206` response with the expected URL, `Content-Range` and byte count, with no content encoding.

The [handle pool](../../lib/native-archive-handles.js) evicts the least recently used idle handle first. If all handles are busy it can open temporary ones. The gateway checks both path and descriptor before and after asynchronous reads at the requested offset. These metadata checks are synchronous, so a slow filesystem can delay other requests.

When the catalog changes, [the gateway](../../lib/native-app.js) attaches matching paths and file identities to the replacement before releasing the old catalog. Unchanged handles stay open. Changed entries retire when active reads finish.

</details>

### Recover after a gateway restart

An open tab can resume range reads if the gateway keeps its local key and the selected files remain unchanged. The game session or network connection may need to reconnect separately.

**Restart the client after patching your folder.** The browser can still hold bytes from the previous version of an archive.

<details>
<summary><strong>Stable IDs and errors 404, 409 and 416</strong></summary>

The gateway normally derives an opaque ID from a persistent local key, path, size and modification time. The ID locates a catalog entry. The gateway separately checks file identity on every disk read.

- Within one process, up to 16,384 retired entries can still serve existing tabs after a folder switch.
- After a restart the first unresolved stable ID can trigger a catalog rebuild for the selected folder. Concurrent requests share that rebuild. Random IDs cannot recover this way.
- A changed file can cause `409`. An unknown ID returns `404` and an invalid range returns `416`.

</details>

## Account for memory and copies

Readers share **64 KiB blocks**. Sequential reads can fetch up to eight at once. Scattered reads usually fetch only the missing blocks. Guessing right saves a round trip. Guessing wrong can evict data the game still needs.

<details>
<summary><strong>Cache limits and the Memory64 ceiling</strong></summary>

The [block cache](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp) and the gateway have separate pools.

| Storage | Default limit |
| --- | ---: |
| Least recently used archive blocks | 96 MiB |
| Retained blocks for TREs and TOCs up to 4 MiB each | 16 MiB combined |
| Idle gateway response buffers | 16 × 512 KiB |

The Memory64 build starts with 256 MiB of Wasm memory and allows growth up to 16 GiB. Active transfers, decoded assets and rendering resources add to memory demand. The browser or host can run out of memory before the build reaches that ceiling.

</details>

### Where can the gateway avoid a copy?

For socket reads of at least 16 KiB, the gateway can send the filled part of a reusable buffer without copying it. A browser stream reader can reuse a 64 KiB buffer where supported. JavaScript still copies bytes into shared Wasm memory. C++ copies them into cached blocks and caller buffers.

### Check read-ahead defaults

Reading ahead can move work from play to startup. During play, Classic keeps one helper available for readers already waiting.

<details>
<summary><strong>Reader options and memory budgets</strong></summary>

These are the defaults in `[SharedFile]`.

- `archiveReader=true` enables the asynchronous reader. `readPastQueue=true` lets urgent game thread reads bypass the queue.
- `prefetchFiles=true` lets the [asynchronous loader](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp) look four requests ahead with a 16 MiB threshold.
- `fetchAhead=true` and `fetchAheadStart=true` let [FetchAhead](../../native/source/engine/shared/library/sharedFile/src/shared/FetchAhead.cpp) record and replay file names. `fetchAheadMB=48` limits how much file data those saved names represent.
- [SmallFiles](../../native/source/engine/shared/library/sharedFile/src/shared/SmallFiles.cpp) can retain selected fragments separately after a default delay of ten seconds of play. Its budgets in MiB are `smallFilesMB=64`, `animationsMB=48`, `namedFilesMB=24` and `soundsMB=0`. These limits reserve no memory up front.

</details>

### Distinguish profiles from archive copies

Your profile depends on the folder and the browser origin. Changing even the port can select different saved data. Saving a profile leaves the game archives in place.

<details>
<summary><strong>IndexedDB profiles and optional archive copies</strong></summary>

[Writable files](../../native/platform/wasm/userfs/library_swg_userfs.js) live in memory under `/swg`. Classic saves changes to IndexedDB in batches and refreshes root configuration files at startup. The registry uses a separate `/profile` mount. Profile names start with `swg-v1-source-` and include a hash of the selected folder.

[Optional archive copies](../../public/native/opfs-import.mjs) use the browser’s Origin Private File System. They require browser support, Wasm exports and a full-file hash for each eligible entry. The normal live folder manifest omits those hashes even with a reference list.

On an eligible setup, `?opfs=1` uses existing copies. Both `?opfs=import` and `?opfs=fit` ask permission before copying. The latter can skip files that exceed available space. If a copy is unavailable, the game falls back to range reads.

</details>

## Diagnose a pause

**At launch**, inspect `globalThis.__swgBootTelemetry` in the browser console after boot. Compare `configMs`, `manifestMs`, `archiveBindMs` and `profileMs` to locate the delay.

**During a transfer**, run the [local transfer checks](../NATIVE.md#check-archive-transfers-locally). A separate synthetic test measures the loopback endpoint.

<details>
<summary><strong>Repeat the 4 KiB transfer check</strong></summary>

```sh
npm run native:bench -- --iterations 500 --warmup 100 --archive-bytes 4096 --json
```

The median request took 0.123 ms before and 0.120 ms after. Each figure is the median of eight per-run medians, alternating versions each round. The results overlapped, so the test showed no clear steady-state speedup.

</details>

**During play**, compare repeated visits with the first visit. A cold miss can wait on disk, network scheduling or a worker. Even a cache hit leaves decompression, object creation and graphics uploads. Neither synthetic benchmark measures frame time or time to a playable scene.

---

[← World](world-streaming.md)  ·  [The tour](README.md)  ·  [Rendering →](rendering.md)

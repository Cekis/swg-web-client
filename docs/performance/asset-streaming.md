# Streaming game assets into Classic

When you choose a game folder, Classic can find out which archives to use before it opens any of them.

For one test folder, the launcher found all **64 archive names** in **804 bytes** of the table of contents. The earlier version opened the archives 70 times to make the same choice. The local gateway still checks every archive before play.

[Compare results](#compare-startup-costs) · [Follow a read](#follow-a-read-from-the-game-to-disk) · [Check memory use](#account-for-memory-and-copies) · [Diagnose a pause](#diagnose-a-pause)

## Compare startup costs

Median selection time for that folder fell from **84.046 ms to 0.810 ms**. Classic reads the configuration and archive names once. The C++ client can launch without starting the JavaScript model reader or running its mesh and texture checks.

A separate test found no clear change in the time to transfer 4 KiB. The saving came from avoiding work at launch.

<details>
<summary><strong>Stage timings and file counts before and after</strong></summary>

| Stage | Before p50 | After p50 | Before p95 | After p95 |
| --- | ---: | ---: | ---: | ---: |
| First selection | 84.046 ms | 0.810 ms | 128.451 ms | 1.365 ms |
| Explicit recheck | 0.959 ms | 0.632 ms | 1.848 ms | 0.887 ms |
| Catalog admission | 4.928 ms | 3.278 ms | 11.782 ms | 4.194 ms |

The comparison used revisions `c6ccd50d` and `802b6326` on Linux x64 with Node.js 26.13.1 at low priority (`nice -n 19`). After one warm-up, the versions alternated order over 15 timed rounds, starting with the older version.

Here p50 is the median. With 15 rounds, the nearest-rank method makes **p95 the slowest sample**. System load and the operating system’s file cache affect both figures.

| Main-thread work | Before | After |
| --- | ---: | ---: |
| Selection directory scans | 5 | 1 |
| Selection configuration opens | 3 | 1 |
| Selection TOC opens | 4 | 1 |
| Selection TOC bytes read | 1,630,821 | 804 |
| Selection TRE opens | 70 | 0 |
| Admission TOC opens | 2 | 1 |
| Admission TRE opens | 128 | 64 |

A separate run before warm-up counted synchronous file operations on the Node main thread. It excluded worker activity and did not measure physical disk reads.

</details>

### Reproduce the comparison

Run the [startup benchmark](../../tools/bench-classic-start.mjs) from the repository root with Node.js 24 or newer. It creates temporary files, so you need no game installation, running gateway, browser or Git history.

```sh
node tools/bench-classic-start.mjs
```

<details>
<summary><strong>Compare checkouts and verify the counts</strong></summary>

Add `--json` for individual samples. To compare versions, set `BASELINE` to the root of a second checkout with compatible `GameFiles` and `buildCatalog` exports. Choose a checkout you trust because the benchmark runs its JavaScript.

```sh
node tools/bench-classic-start.mjs --baseline "$BASELINE" --iterations 15 --json
```

Compare the file counts first. The [regression tests](../../test/bench-classic-start.test.js) check those counts without setting a speed threshold.

```sh
node --test test/bench-classic-start.test.js test/native-live-admission.test.js test/r2-files-08-stable-archive-ids.test.js
```

The test builds a 1,628,409-byte table of contents (TOC) for 64 small TRE archives. Six entries exercise the earlier selection checks. Another 32,768 texture names point to copies of one tiny image, keeping the index large and the image data small.

Each sample creates a fresh `GameFiles` instance. It times the first selection with `status()` and the recheck with `status(true)`, then closes the instance. A third timer measures `buildCatalog` using the archive list already on hand, without reference hashes.

The three timings cover only part of a launch. The client still has to find loose files, load the WebAssembly module, restore the profile and enter the game.

</details>

## Trace folder selection and catalog setup

**Selection** follows `client.cfg` and the local files it includes. In the test folder, the launcher reads a 36-byte header plus 64 names of 12 bytes each, for a total of 804 bytes.

**Admission** checks those files. The gateway opens each archive once per catalog build. The browser registers the approved files with the game, leaving the archives in your folder.

![In the generated 64-archive folder, selection reads 804 of 1,628,409 TOC bytes. The 36-byte header is followed by 64 names of 12 bytes each. Selection opens no TRE files. Admission later checks all 64.](../assets/archive-prefix.svg)

<details>
<summary><strong>From folder checks to a sealed catalog</strong></summary>

1. [GameFiles](../../lib/game-files.js) remembers a successful check for the C++ client. An explicit recheck repeats the test. The JavaScript model reader starts only on a call to `requireAssets`.
2. [Archive discovery](../../lib/player-archives.js) follows the configuration and reads archive names. The full client also looks for supported loose files.
3. [The catalog builder](../../lib/native-app.js) opens each file once to validate and hash the required bytes. It reads the 36-byte header of a TRE and the entire TOC, up to 16 MiB. For both the path and the open descriptor, it checks the device, inode, size, modification time and change time.
4. [Browser startup](../../public/native/boot.mjs) uses `X-SWG-Boot` to tie the settings and manifest to this launch. It registers archive and loose-file IDs with the WebAssembly client, then seals the list before play.

The client still reads configuration files during discovery and game data during play. Changing the launch settings can require a new catalog.

</details>

## Follow a read from the game to disk

To draw a shop sign, the game looks up the texture’s virtual filename and finds the archive and byte offset. The Windows client opened a file handle, moved the cursor when necessary and called `ReadFile`.

Classic keeps the same lookup and decoding code. If the bytes are in memory, the cache supplies them. On a miss, a browser worker asks the gateway for the missing range.

![A game or loader read copies cached bytes straight to the caller. On a miss, adjacent blocks form ranges. A browser worker requests a range, the gateway checks the file and reads at the offset, then the worker validates the reply and fills Wasm memory before the copy.](../assets/archive-range.svg)

### Overlap reads without changing the caller

A slow read can delay the next frame. The game thread waits for its bytes on a worker, leaving the page free to respond to input.

For a long read, Classic can start fetching later pieces while the caller gets the first. An urgent request can go straight to the reader.

<details>
<summary><strong>Reader priorities, concurrency and fallback</strong></summary>

The [Windows file layer](../../native/source/engine/shared/library/sharedFile/src/win32/OsFile.cpp) and [archive lookup](../../native/source/engine/shared/library/sharedFile/src/shared/TreeFile_SearchNode.cpp) explain what a game read expects. The [browser file layer](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp) handles writable files under `/swg` locally and looks up mounted files in the catalog. The [Classic build](../../native/app/build-app.sh) runs the game on a worker.

- [FileStreamer](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamer.cpp) lets the game thread call `readAt` for urgent reads in slices of up to 512 KiB. The thread can do other work while waiting or fall back to the ordinary queue.
- [The streaming thread](../../native/source/engine/shared/library/sharedFile/src/shared/FileStreamerThread.cpp) reads 128 KiB at a time. For a longer read, `willRead` can queue later pieces while the caller fetches the first. Up to four helpers share 256 job slots. Readers already waiting take priority over announced or speculative reads.
- With `archiveReader` enabled, a dedicated worker can run six concurrent `fetch` requests to the local gateway. It requires `Atomics.waitAsync`. If the reader is unavailable, busy or fails, a worker can fall back to synchronous `XMLHttpRequest`.

The 250 ms fallback threshold covers only the wait for a reader to claim a request. Retries can extend a stalled transfer.

</details>

### Check the response and reuse the file handle

Pass the same sign again and the gateway may still have the archive open. It keeps up to **64 reusable handles**. On each disk read the gateway checks that the path and handle still refer to the expected file.

<details>
<summary><strong>Range headers, response checks and handle reuse</strong></summary>

A [range request](../NATIVE-HTTP-API.md) uses `GET /native/archive/<id>` with `X-SWG-Archive: range-v1`. Both endpoints count, so `Range: bytes=0-65535` requests 64 KiB. The limit is 512 KiB.

The asynchronous reader checks for status `206`, the expected URL, an exact `Content-Range` and byte count, and no content encoding.

The [handle pool](../../lib/native-archive-handles.js) evicts the least recently used idle handle first. If all handles are busy, the gateway can open temporary ones.

The gateway checks the path and the open descriptor before and after each asynchronous read at the requested offset. Those metadata checks are synchronous. A slow filesystem can hold up other requests.

When the catalog changes, [the gateway](../../lib/native-app.js) transfers matching paths and file identities to the new catalog before releasing the old one. Unchanged handles stay open. Changed entries retire when active reads finish.

</details>

### Recover after a gateway restart

An open tab can resume reading archives if the gateway keeps its local key and the selected files stay unchanged. You may still need to reconnect to the game or start a new session.

**Restart the client after patching your folder.** The browser can still hold bytes from the previous version of an archive.

<details>
<summary><strong>Stable IDs and errors 404, 409 and 416</strong></summary>

The gateway normally derives an opaque ID from a persistent local key, the path, file size and modification time. That ID locates a catalog entry. Every disk read still checks file identity.

- After a folder switch, the same gateway process can keep up to 16,384 retired entries available to open tabs.
- After a restart, the first unknown stable ID can trigger a catalog rebuild for the selected folder. Concurrent requests share that work. Random IDs cannot recover this way.
- A changed file can produce `409`. An unknown ID returns `404`. An invalid range returns `416`.

</details>

## Account for memory and copies

Readers share **64 KiB blocks**. For a sequential read, Classic can fetch eight blocks in one trip. For scattered reads, it usually fetches just the missing blocks.

Reading ahead pays off if the next request uses those bytes. Otherwise, the extra blocks can displace data the game still needs.

<details>
<summary><strong>Cache limits and the Memory64 ceiling</strong></summary>

The [block cache](../../native/platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp) and the gateway keep separate pools of memory.

| Storage | Default limit |
| --- | ---: |
| Least recently used archive blocks | 96 MiB |
| Retained blocks for TREs and TOCs up to 4 MiB each | 16 MiB combined |
| Idle gateway response buffers | 16 × 512 KiB |

Memory64 starts with 256 MiB of WebAssembly memory and allows it to grow to 16 GiB. Active transfers, decoded assets and rendering resources all consume memory. The browser or host can run out before the client reaches that ceiling.

</details>

### Where can the gateway avoid a copy?

When sending 16 KiB or more over a socket, the gateway can send the filled portion of a reusable buffer directly. A browser stream reader can also reuse a 64 KiB buffer where supported.

JavaScript still copies the bytes into shared WebAssembly memory. C++ then copies them into cached blocks and the caller’s buffer.

### Start loading a ship before it appears

A message tells the game to put a ship in the scene. While that message waits its turn, a background thread can start looking for the ship’s template, mesh and textures in your local files.

The game still handles the message in order. Only the file requests get a head start. If the queue is short, there may be little time to save.

<details>
<summary>How a message leads to a texture</summary>

The [desktop queue](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedNetwork/src/shared/NetworkHandler.cpp#L252-L263) stores the incoming bytes. In Classic a [queue observer](../../native/source/engine/shared/library/sharedNetwork/src/shared/NetworkHandler.cpp#L289-L300) also looks for an object creation message carrying a [template name or checksum](../../native/source/engine/client/library/clientGame/src/shared/network/MessageReadAhead.cpp#L148-L212). It skips loaded templates and unknown checksums.

The reader [follows names in selected files](../../native/source/engine/client/library/clientGame/src/shared/network/MessageReadAhead.cpp#L257-L284), including appearances, meshes and shaders. It can queue [4,096 templates](../../native/source/engine/client/library/clientGame/src/shared/network/MessageReadAhead.cpp#L50-L55) and hold eight files for inspection. It stops starting new reads when the outstanding total for queued messages reaches 24 MiB. [The last read can cross that threshold](../../native/source/engine/client/library/clientGame/src/shared/network/MessageReadAhead.cpp#L374-L423).

[`[ClientGame] messageReadAhead`](../../native/source/engine/client/library/clientGame/src/shared/network/MessageReadAhead.cpp#L110-L123) and [`[SharedFile] prefetchFiles`](../../native/source/engine/shared/library/sharedFile/src/shared/TreeFile.cpp#L100-L108) both start on. This reader works from incoming messages. The regular loader works from its own queue.

</details>

### Check read-ahead defaults

Reading ahead can shift work from play to startup. During play, Classic reserves one helper for readers already waiting.

<details>
<summary><strong>Reader options and memory budgets</strong></summary>

These are the defaults in `[SharedFile]`.

- `archiveReader=true` enables the asynchronous reader. `readPastQueue=true` lets urgent game thread reads bypass the queue.
- `prefetchFiles=true` lets the [asynchronous loader](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp) look four requests ahead with a 16 MiB threshold.
- `fetchAhead=true` and `fetchAheadStart=true` let [FetchAhead](../../native/source/engine/shared/library/sharedFile/src/shared/FetchAhead.cpp) record and replay file names. `fetchAheadMB=48` limits how much file data those saved names represent.
- [SmallFiles](../../native/source/engine/shared/library/sharedFile/src/shared/SmallFiles.cpp) can retain selected fragments separately after ten seconds of play by default. Its limits in MiB are `smallFilesMB=64`, `animationsMB=48`, `namedFilesMB=24` and `soundsMB=0`. The client reserves none of that memory in advance.

How much can the loader hold before it postpones the next listed read? The [desktop threshold](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L113-L119) is **8 MiB**. In Classic it is [**128 MiB**](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L253-L257), or [256 MiB with the optional frame budget](../../native/source/engine/shared/library/sharedFile/src/shared/AsynchronousLoader.cpp#L1531-L1546). Files already in progress can take the total higher. The loader does not reserve that memory in advance.

</details>

### Distinguish profiles from archive copies

If your settings disappear after a port change, check the address in the browser. Your profile depends on both the folder and the browser origin, which includes the port. Saving the profile leaves the archives in place.

Move a window several times and the client may save only its final position. A newer save for the same file replaces the one still waiting. The browser then has its own work to do before that file reaches persistent storage.

<details>
<summary><strong>IndexedDB profiles and optional archive copies</strong></summary>

The [desktop interface](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L683-L695) writes the file when it saves. Classic [queues the bytes](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp#L729-L741). [`[SharedFile] saveLater`](../../native/source/engine/shared/library/sharedFile/src/shared/SettingsWriter.cpp#L51-L59) defaults to on in the browser. The [writer](../../native/source/engine/shared/library/sharedFile/src/shared/SettingsWriter.cpp#L154-L172) skips duplicate bytes.

A file becomes eligible after [one second without another change or three seconds since the first](../../native/source/engine/shared/library/sharedFile/src/shared/SettingsWriter.cpp#L21-L26). Each [update](../../native/source/engine/shared/library/sharedFile/src/shared/SettingsWriter.cpp#L177-L201) takes the oldest eligible file. [An explicit flush](../../native/source/engine/shared/library/sharedFile/src/shared/SettingsWriter.cpp#L204-L225) can write it sooner. These timers govern the game’s file queue. IndexedDB saves run separately.

[Writable files](../../native/platform/wasm/userfs/library_swg_userfs.js) live in memory under `/swg`. Classic saves changes to IndexedDB in batches and refreshes the top-level configuration files at startup. The registry has its own `/profile` mount. Profile names begin with `swg-v1-source-` and include a hash of the selected folder.

[Optional archive copies](../../public/native/opfs-import.mjs) use the browser’s Origin Private File System. They require browser support, the necessary WebAssembly exports and a full-file hash for each eligible entry. The normal live folder manifest omits those hashes even when you supply a reference list.

On an eligible setup, `?opfs=1` uses existing copies. Both `?opfs=import` and `?opfs=fit` ask permission before copying. The `fit` option can skip files that exceed available space. If a copy is missing, the game falls back to range reads.

</details>

## Diagnose a pause

**At launch**, open the browser console after the client starts and inspect `globalThis.__swgBootTelemetry`. Compare `configMs`, `manifestMs`, `archiveBindMs` and `profileMs` to see which stage took longest.

**During a transfer**, run the [local transfer checks](../NATIVE.md#check-archive-transfers-locally). To isolate the gateway, time a 4 KiB request over the local connection.

<details>
<summary><strong>Repeat the 4 KiB transfer check</strong></summary>

```sh
npm run native:bench -- --iterations 500 --warmup 100 --archive-bytes 4096 --json
```

The median request time was 0.123 ms before the change and 0.120 ms after. Each figure is the median of eight per-run medians. The versions alternated order each round. The results overlapped. This test found no clear improvement in steady transfer speed.

</details>

**During play**, compare the first visit to a location with a return visit. A missing block can leave the game waiting for disk access, network scheduling or a worker. Even on a cache hit, the client may still need to decompress data, create objects and upload graphics.

Neither benchmark measures frame time or time to a playable scene.

---

[← World](world-streaming.md) · [The tour](README.md) · [Rendering →](rendering.md)

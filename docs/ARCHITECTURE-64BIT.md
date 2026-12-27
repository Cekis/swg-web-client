<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/architecture.webp" width="100%" alt="Bridges connect a suspended observatory to a cliffside city.">

[Field guide](README.md)  /  Reference

# Classic 64-bit architecture

Turn the camera and the original C++ game draws a new view in your browser with WebGL 2. If it needs a texture, a local Node.js gateway reads the requested bytes from your game folder. When the game sends a packet, the same gateway relays it over UDP.

[Build boundary](#build-boundary) · [Routes](#route-map) · [Profiles](#settings-files-and-profile-isolation) · [Isolation](#security-isolation-contract) · [Commands](#flywheel-and-cli-commands)

## High-level topology

The browser page handles input and startup. A worker runs the game loop. The gateway connects both to the files and sockets on your computer.

```mermaid
flowchart TD
    Page["Browser page · input and profiles"]
    Game["Game worker · Memory64 and WebGL 2"]
    Gateway["Local gateway · server.js"]
    Files["Program and game files"]
    Relay["WebSocket to UDP relay"]
    Server["Login and game servers"]
    Page <-->|"Events and display"| Game
    Page <-->|"HTTP"| Gateway
    Game <-->|"Ranges and WebSocket"| Gateway
    Gateway -->|"Read"| Files
    Gateway --> Relay
    Relay <-->|"UDP"| Server
```

<details>
<summary><strong>Find the source for each component</strong></summary>

| Component | Owns | Start here |
| --- | --- | --- |
| Browser page | Module startup, input, browser storage and diagnostics | [boot.mjs](../public/native/boot.mjs) |
| Game worker | C++ game loop, rendering, asset requests and game protocol | [Game.cpp](../native/source/engine/client/library/clientGame/src/shared/core/Game.cpp) |
| HTTP gateway | Launch state, module routes and bounded reads | [native-app.js](../lib/native-app.js) |
| Client folder | Settings, archive mounts and eligible loose resources | [player-archives.js](../lib/player-archives.js) |
| Network relay | Destination policy and UDP sockets | [udp-relay.js](../lib/udp-relay.js) |

</details>

## Build boundary

You can [build Classic](../native/README.md) with the source and toolchain alone. Run `npm run build:classic`. Keep **`native-app/SwgClient.mjs` and `native-app/SwgClient.wasm` together**. The loader and the compiled game come from the same build.

The build never opens your game folder. You need that folder to play. Choosing a different server changes the network destination, so use an installation already patched for that server.

<details>
<summary><strong>From C++ source to the two release files</strong></summary>

```mermaid
flowchart TD
    Source["C++ source, platform code and patches"]
    Tree["Source snapshot and compiler flags"]
    Libs["Game libraries and graphics archives"]
    Pair["SwgClient.mjs and SwgClient.wasm"]
    Source --> Tree --> Libs
    Libs -->|"Link and validate"| Pair
    Pair -->|"npm run classic"| App["Gateway at /native/"]
```

</details>

**Memory64** gives the compiled game a 64-bit address space. The gateway checks the Wasm file before startup. The browser then checks whether it can run the program.

<details>
<summary><strong>How Classic detects 64-bit memory and handles pointers</strong></summary>

The [width detector](../lib/native-width.js) inspects up to 128 KiB of the default Wasm file. It looks for a shared 64-bit `env.memory` import with a maximum. The gateway caches the result by file identity.

A `memory64: true` hint triggers a browser capability check before instantiation. Boot also checks the running module and preserves the allocator’s pointer type when calling archive functions.

</details>

## Browser client gateway

Run `npm run classic` to start the gateway with `--native-app native-app`. If `/native/` returns `404`, check how you started the server. It needs either `--native-app <dir>` or `SWG_NATIVE_APP` to serve Classic.

[server.js](../server.js) connects the HTTP routes through `createNativeApp()` and the UDP relay through `attachUdpRelay()`.

<details>
<summary><strong>Which canvas receives input and which one shows the game</strong></summary>

By default, `SWG_NATIVE_PRESENT=draw` transfers `#draw` to the game worker and omits `mainScriptUrlOrBlob`. In [direct presentation](../native/graphics/webgl/draw/PresentBridge.inc), the browser shows that canvas above `#canvas`, which receives input.

Browsers without JavaScript Promise Integration (JSPI) use the copy path. It paints pixels onto `#canvas`. For the boot harness, `SWG_NATIVE_PRESENT=canvas` passes `#canvas` and `mainScriptUrlOrBlob` to Emscripten. Both modes use `:root` for fullscreen.

</details>

### Route map

The start page sends the folder choice to `/api/game-files` and the server choice to `/api/select-server`. A one-time sign-in uses `/api/native-sign-in`.

For a live check, read `/native/status.json`. Requesting `/native/config.json` without a launch ID can commit a new launch. The [HTTP and WebSocket reference](NATIVE-HTTP-API.md) covers request formats and errors.

<details>
<summary><strong>Routes, handlers and response codes</strong></summary>

The table uses GET unless marked otherwise.

| Route | Source | Contract |
| --- | --- | --- |
| `/native` | `lib/native-app.js` | `308` redirect to `/native/`. |
| `/native/` | `public/native/index.html` | Host page with `#canvas`, initially hidden `#draw` and `#status`. |
| `/native/native.css` | `public/native/native.css` | Stage sizing, input and status layout. |
| `/native/native-<name>.mjs` | `public/native/<name>.mjs` | Built-in `OWN` modules served as `text/javascript`. |
| `/native/<file>` | `SWG_NATIVE_APP` | Top-level regular `.mjs`, `.js` and `.wasm` files allowed at startup. Identity mismatch returns `409` `{ error: 'changed' }`. |
| `/native/config.json` | `lib/native-app.js`, `lib/native-width.js` | Commits a launch snapshot. With `X-SWG-Boot` it checks the existing snapshot. |
| `/native/status.json` | `lib/native-app.js` | Read-only launch state with `archivesConfigured`. Omits `bootId` and `memory64`. |
| `/native/cfg/<name>` | `lib/native-app.js`, `lib/player-archives.js`, `lib/native-historical.js` | A selected settings file. Accepts one range and an optional `X-SWG-Boot`. |
| `/native/archive/manifest` | `lib/native-app.js` | Lists `files` and optional `playerFiles`. A range returns `416`. An unusable selection returns `409`. |
| `/native/archive/<id>` | `lib/native-app.js` | One explicit `Range: bytes=a-b`, up to 512 KiB. Returns `206`, `403`, `404`, `409` or `416`. |
| `/native/resolve?name=<host>` | `lib/native-app.js`, `lib/udp-relay.js` | Up to eight permitted IPv4 answers for one DNS name. Timeout 3 seconds. |
| `/native/udp-stats.json` | `lib/native-app.js`, `lib/udp-relay.js` | Read-only session, packet, byte, drop and rejection counters. |
| `POST /native/perf` | `lib/native-perf-log.js` | Accepts allow-listed JSON measurements when logging is enabled. |
| `/udp` | `lib/udp-relay.js` | Same-origin WebSocket upgrade. Each datagram has a six-byte IPv4 and big-endian port header. |

The built-in routes take precedence over app files. `/native/THIRD-PARTY-NOTICES.txt` and `/native/COPYING.LGPLv2.1` serve notices from the app directory with a repository fallback.

</details>

### Settings files and profile isolation

One launch needs a consistent set of settings, archive names and program files. Classic gives that set a `bootId`. The browser sends it in `X-SWG-Boot` when it requests settings and the archive manifest. If another selection makes the ID stale, either request returns `409`.

The **game folder** determines which browser saves to load. The **server choice** changes the launch copy of `login.cfg` and its include order in memory. Two servers using the same folder can share a profile.

<details>
<summary><strong>Launch fields, configuration policies and sign-in</strong></summary>

A fresh, ready `/native/config.json` response includes `edition`, `entry`, `present`, `cfgs`, `args`, `profileNamespace`, `udp`, `archives` and `bootId`. Optional fields include `memory64`, `udpAllow`, `selectedServer` and `historicalNotUsed`. Both settings policies run the same Classic program.

**Selected client (`source`).** The local gateway sets `followGame: true`. It starts at `client.cfg` and follows flat, case-insensitive `.cfg` and `.inc` includes, up to 32 files of 1 MiB each. The last `maxSearchPriority` in include order wins. Its default is 20. Active `[SharedFile]` entries can name server-specific TRE and TOC files.

**Embedded stock configuration (`historical`).** The [settings filter](../lib/native-historical.js) reads `client.cfg`, `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg` and `user.cfg`. Validated display values from `custom.cfg` can contribute to a generated `historical.cfg`. This path needs archive pins and returns `503` when `indices.json` is absent and no pins were supplied.

**Launch identity.** A change to the profile namespace, arguments, Wasm identity, selected target or settings hashes gives the launch a new ID.

**Sign-in.** Arguments start with `--` and include `@historical.cfg` only when generated. Boot adds `@start_page_sign_in.cfg` for a one-time sign-in and excludes that file from profile saves.

</details>

<details>
<summary><strong>How the browser separates profiles by folder</strong></summary>

The profile name starts with `swg-v1-source-` or `swg-v1-historical-`. The suffix is the first 12 hex digits of the SHA-256 hash of the resolved folder path.

`SWGUSERFS` mounts at `/swg` and ignores restored root settings. IDBFS uses `/profile-<profileNamespace>` with a `/profile` link, falling back to `/profile` where necessary. Character layouts and options live in browser storage, separate from the installation. See the [launch guide](NATIVE.md) for profile import and layout recovery.

</details>

### Node file-handling helper wiring

A loose file can override an archive member with the same name. Classic checks the selected folder first, then eligible `searchPath` roots in descending priority. **The first loose match wins.**

<details>
<summary><strong>File discovery, search priority and catalog limits</strong></summary>

The version 1 manifest allows 512 archives in `files` and 3,584 loose resources in `playerFiles`. A search root’s priority must reach the highest active archive priority and stay within `maxSearchPriority`.

A missing required TOC member prevents admission. The gateway skips missing optional declarations and mounts above the priority limit.

| Module | Runtime | Current wiring status |
| --- | --- | --- |
| `lib/player-archives.js` | Node | Follows settings, selects mounts, expands TOC members and indexes loose files. |
| `lib/native-archives.js` | Node | Parses `[SharedFile]`, normalizes paths and checks archive signatures. |
| `lib/native-loose.js` | Node | Parses relative search paths. The only fixed loose root file is `defaultLights.iff` at exactly 24 bytes. |
| `lib/native-cfg-includes.js` | Node | Finds local includes. Stock discovery reads its fixed inputs with `maxDepth: 0`. |
| `lib/native-archive-handles.js` | Node | Pools handles, verifies path identity and releases retired handles. |

</details>

## Security isolation contract

The gateway checks where a request came from, which file it can read and where a packet can go. It follows filesystem links in the local installation. **Choose a folder you trust.** The [isolation guide](SECURITY-ISOLATION.md) covers COOP, COEP, CORP and the content security policy.

<details>
<summary><strong>Request origin, archive identity and relay limits</strong></summary>

**Origin.** The native handler checks both socket addresses for `127.0.0.1` and requires `Host: 127.0.0.1:<port>`. A supplied `Origin` must match `http://127.0.0.1:<port>`. It rejects cross-site fetches apart from navigation exceptions for the host page.

**Files.** Both archive routes require `X-SWG-Archive: range-v1`. The gateway [derives opaque IDs](../lib/native-app.js#L390-L396) from file identity using a local key. It falls back to random IDs. It checks regular-file identity before and after reads. A changed file returns `409`. Retired IDs can still refer to an unchanged file version.

**Relay.** The default policy permits loopback and RFC 1918 IPv4 destinations plus configured `SWG_UDP_ALLOW` entries. Selecting a login server restricts traffic to that target and eligible learned or approved game addresses. The relay checks each datagram and limits its payload to 65,507 bytes. The client must mask WebSocket frames.

</details>

<details>
<summary><strong>Archive pins and whole-file digests</strong></summary>

The local catalog measures installed files. An optional `indices.json` supplies comparisons and stays outside public routes. It must be a regular, singly linked file of at most 512 KiB. Each of its 1–512 unique rows specifies a `stock` or `source` role and a size of 36 to 2,147,483,647 bytes.

In pinned catalogs, `sha256` covers the specified prefix and optional `fileSha256` covers the whole file. Only a validated whole-file digest becomes `files[].sha256`. Browser archive caching also needs compatible native exports and browser storage.

</details>

## Browser-safe native modules (`public/native/*.mjs`)

All **13** `.mjs` modules have dedicated routes in [the gateway](../lib/native-app.js). The map also reserves `native.css` (14 `OWN` entries total). Registration makes a module available. Boot decides when to load it.

For example, [boot preloads the performance module](../public/native/boot.mjs#L1743) so crash summaries remain available after a gateway outage. The [files panel](../public/native/boot.mjs#L1103-L1104) waits until you open it to import the two profile helpers.

<details>
<summary><strong>Module paths, routes, byte counts and exports</strong></summary>

The [module reference](NATIVE-MODULES.md) lists exports and tests. Passive diagnostics are available through `globalThis.__swgBootTelemetry` and `globalThis.__swgScreenSnapshot`. Only frame recording needs `?perf=1`.

| Source file | Route | Size | Exports | Role & wiring |
| --- | --- | ---: | ---: | --- |
| `public/native/audio-zones.mjs` | `/native/native-audio-zones.mjs` | 13,275 B | 6 | Audio parameters and footstep surfaces. Standalone. |
| `public/native/boot.mjs` | `/native/native-boot.mjs` | 106,179 B | 10 | Host entry, launch, filesystem, relay and diagnostics. |
| `public/native/frustum-hiz-cull.mjs` | `/native/native-frustum-hiz-cull.mjs` | 55,724 B | 39 | Frustum, depth pyramid and sort keys. Standalone. |
| `public/native/haptics.mjs` | `/native/native-haptics.mjs` | 11,167 B | 2 | Gamepad rumble through `Module.SWGHAPTICS`. |
| `public/native/stock.mjs` | `/native/native-stock.mjs` | 19,111 B | 3 | Stock settings and profile filters shared with Node. |
| `public/native/opfs-import.mjs` | `/native/native-opfs-import.mjs` | 24,216 B | 2 | Optional verified archive copies and worker. |
| `public/native/perf.mjs` | `/native/native-perf.mjs` | 22,649 B | 13 | Graphics failure checks, `pictureOptions` and optional frame recording. |
| `public/native/profile-import.mjs` | `/native/native-profile-import.mjs` | 54,629 B | 16 | Profile import for `/native/#files`. |
| `public/native/render-graph-slots.mjs` | `/native/native-render-graph-slots.mjs` | 29,008 B | 12 | Schema 2.0.0 and 16 passes. Standalone. |
| `public/native/render-graph-v3.mjs` | `/native/native-render-graph-v3.mjs` | 91,754 B | 26 | Schema 3.0.0 and 23 passes. Standalone. |
| `public/native/render-graph-v4.mjs` | `/native/native-render-graph-v4.mjs` | 94,503 B | 28 | Schema 4.0.0 and 23 passes. Standalone. |
| `public/native/screenshots.mjs` | `/native/native-screenshots.mjs` | 11,835 B | 5 | Exports screenshots from `/swg/screenshots/`. |
| `public/native/user-files.mjs` | `/native/native-user-files.mjs` | 38,335 B | 21 | Browser saves panel for `/native/#files`. |

</details>

### Render Graph v4 (`public/native/render-graph-v4.mjs`)

The [C++ WebGL renderer](../native/graphics/webgl/README.md) draws the game. The JavaScript render graphs describe the design. Use `npm run native:graph` to check v4 in memory. V3 reports one `resource-alias` warning. V4 resolves it and checks with zero errors or warnings.

<details>
<summary><strong>Shader inventory, binding limits and estimated GPU memory</strong></summary>

- **Recorded shader data** spans 20 modules, 83 files (1,397,738 B) and 237 checks.
- **Bindings** span 16 texture units and 36 uniform blocks (8,016 B) across 24 slots.
- **Design budgets** cover 32 targets and 23 passes. The full estimates are 299.40 MiB at 1080p, 448.06 MiB at 1440p and 872.80 MiB at 4K. Actual GPU usage depends on the renderer and scene.

</details>

## Native source, overlay, and mirror parity (`native/`)

A native build combines the base source with browser implementations and patches. When changing a file, check which layer supplies the compiled copy.

| Layer | Responsibility |
| --- | --- |
| `native/source/` | Client, engine and supporting libraries. |
| **`native/platform/` (`413` files):** | Browser implementations of Win32, Winsock, file access and devices. |
| `native/patches/` | Source overrides for this build. |
| `native/graphics/webgl/` | Renderer and shader translator compiled with `SWG_CLASSIC_ONLY`. |

<details>
<summary><strong>Follow a source change through the build</strong></summary>

1. [freeze64.sh](../native/freeze64.sh) snapshots platform files, patches, headers and flags. Base sources stay linked to the checkout.
2. [build-all.sh](../native/build-all.sh) verifies library inputs and 64-bit format checks. [build-graphics-set.sh](../native/build-graphics-set.sh) uses the same tree.
3. [build-app.sh](../native/app/build-app.sh) links the program. [build-classic.sh](../native/build-classic.sh) validates the pair before installing it.

</details>

### Mirror normalization and parity contract

Keep both copies of a mirrored file in sync. The [mirror tests](../test/native-audio-mirror-parity.test.js) cover 21 audio and movie files. All 21 currently match byte for byte.

<details>
<summary><strong>Map replacement files to platform files</strong></summary>

- `native/replacement/clientAudio/src/<path>` ↔ `native/platform/<path>`
- `native/replacement/clientGraphics/<path>` ↔ `native/platform/engine/client/library/clientGraphics/<path>`

| Parity tier | Count | Files | Rule |
| --- | ---: | --- | --- |
| Functional (`clientAudio/src/shared/`) | 1 | `FirstClientAudio.h` | Byte-identical. |
| Functional (`clientAudio/src/win32/`) | 8 | `Audio.cpp`, `GameAudio.cpp`, `GameAudio.h`, `GameAudioMilesPan.h`, `GameAudioMilesSpeakers.h`, `GameAudioWebAudio.cpp`, `GameAudioWebAudio.h`, `SoundObject3d.cpp` | Byte-identical. |
| Functional (`clientGraphics/src/Bink/`) | 10 | `BinkVideo.cpp`, `BinkVideo.h`, `MovieAudio.h`, `MovieAudioStream.cpp`, `MovieAudioWaveOut.cpp`, `MovieDecoder.cpp`, `MovieDecoder.h`, `MoviePlayer.cpp`, `MovieVideo.cpp`, `MovieVideo.h` | Byte-identical. |
| Functional (`clientGraphics/src/shared/`) | 1 | `VideoList.cpp` | Byte-identical. |
| Comment-allowlisted (`clientAudio/src/win32/`) | 1 | `AudioNextGenFallback.h` | Only comments may differ. Line counts must match. |

</details>

## Flywheel and CLI commands

Use Node.js 24 or newer. The [CLI reference](TOOLS-CLI-REFERENCE.md) covers all 19 scripts in `tools/`.

- [`node tools/bench-classic-start.mjs`](../tools/bench-classic-start.mjs) measures folder selection, rechecks and archive admission with generated files.
- `npm run native:bench` measures synthetic HTTP requests and archive reads.
- `--native-coverage <watch.json>` tracks reads for selected archive keys on a matching pinned manifest. The [coverage report](NATIVE.md#check-archive-transfers-locally) summarizes transfers at shutdown.

### `package.json` scripts

<details>
<summary><strong>All npm commands and the scripts they run</strong></summary>

The maintainer command `npm run flywheel:ship` can commit and publish staged changes.

| Command | Script | Mode | Purpose |
| --- | --- | --- | --- |
| `npm run build:classic` | `node native/build-classic.mjs` | Compile | Compile and verify the program pair. |
| `npm run classic` | `node server.js --native-app native-app` | Server | Serve Classic on loopback. |
| `npm start` | `node server.js` | Server | Start the gateway. |
| `npm test` | `node --test --import ./test/real-tmpdir.mjs --test-isolation=process --test-concurrency=6 test/*.test.js` | Synthetic tests | Run repository tests. |
| `npm run flywheel` | `node tools/flywheel-eval.mjs` | Writes scorecard | Run evaluation checks and write reports. |
| `npm run flywheel:ship` | `node tools/flywheel-ship.mjs` | Publish helper | Commit staged changes and publish after checks. |
| `npm run flywheel:doctor` | `node tools/flywheel-doctor.mjs` | Read-only | Check the local environment. |
| `npm run flywheel:summary` | `node tools/flywheel-summary.mjs` | Read-only | Summarize past runs. |
| `npm run pins` | `node tools/generate-native-pins.mjs` | Writes sidecars | Generate or validate archive pins. |
| `npm run native:diag` | `node tools/native-diag.mjs` | Read-only loopback | Read status and UDP counters. |
| `npm run native:bench` | `node tools/native-bench.mjs` | Synthetic loopback | Measure local HTTP and archive reads. |
| `npm run native:modules` | `node tools/native-modules-check.mjs --strict` | Read-only | Audit all `13` `public/native/*.mjs` modules and `validateGraphV3()` / `validateGraphV4()`. |
| `npm run native:graph` | `node tools/native-render-graph-summary.mjs --check` | Read-only | Check the v4 registry. |
| `npm run native:summary` | `node tools/native-repo-summary.mjs --check` | Read-only | Count files and check routes, links and mirrors. |

</details>

## Contributor checklist

1. Keep generated modules, game data, credentials and local settings out of commits.
2. Register new browser modules in `OWN` and update route tests and both module tables. Run `npm run native:modules`.
3. Change both copies of mirrored sources together and run `node --test test/native-audio-mirror-parity.test.js`.
4. Run `npm test`. After native changes rebuild with `npm run build:classic` and check generated callback signatures with `npm run native:modules -- --glue native-app/SwgClient.mjs`. Use the [testing guide](TESTING-AND-BENCH.md) for runtime checks.

---

[← Design choices](design-decisions/README.md)  ·  [Contents](README.md)  ·  [Browser modules →](NATIVE-MODULES.md)

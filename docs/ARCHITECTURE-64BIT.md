# 64-bit Architecture Overview

Cekis’s gateway serves two programs. `npm run classic` starts the local gateway for the original C++ client compiled to 64-bit WebAssembly. The separate JavaScript client runs when the gateway starts without a configured native app. In Classic the browser runs the gameplay code and renders through WebGL 2. The local Node process reads the selected installation and relays traffic to the chosen server.

- [NATIVE.md](NATIVE.md) — `/native/` route design, display contracts, and archive coverage checks.
- [NATIVE-HTTP-API.md](NATIVE-HTTP-API.md) — `/native/*` and `/udp` HTTP/WebSocket API contract, headers, bounds, and status codes.
- [NATIVE-MODULES.md](NATIVE-MODULES.md) — detailed export reference for `public/native/*.mjs`.
- [SECURITY-ISOLATION.md](SECURITY-ISOLATION.md) — security boundaries, COOP/COEP/CSP headers, UDP confinement, and push safety.
- [TESTING-AND-BENCH.md](TESTING-AND-BENCH.md) — test suites, CLI flags, exit codes, and benchmark baselines.
- [TOOLS-CLI-REFERENCE.md](TOOLS-CLI-REFERENCE.md) — CLI flags, exit codes, and mutation guarantees for `tools/*.mjs`.
- [PARITY.md](PARITY.md) — native x64 client parity tracking against the browser client.
- [../native/README.md](../native/README.md) — `native/` Emscripten Memory64 overlay and build pipeline.
- [../native/HELD.md](../native/HELD.md) — inventory of upstream-derived files held outside this repository.
- [../README.md](../README.md) — what this is and how to start; [PLAYING.md](PLAYING.md) has the details for players.

## High-level topology

```mermaid
flowchart LR
  Browser["Browser (#canvas / hidden #draw)"]
  Gateway["Loopback Gateway (server.js)"]
  NativeRoute["Native Route (lib/native-app.js)"]
  UdpRelay["UDP Relay (lib/udp-relay.js)"]
  OwnAssets["Browser-safe ESM (public/native/)"]
  AppDir["Local native-app (loader + wasm64 module)"]
  GameDir["Selected GameFiles Folder (cfgs, TRE/TOC, loose files)"]
  Server["Login / game endpoint allowed by the relay"]
  Overlay["Memory64 build (source + platform + patches + WebGL renderer)"]

  Browser <-->|HTTP /native/* + COOP/COEP/CSP| Gateway
  Browser <-->|WS /udp (6-byte IPv4+port header)| UdpRelay
  Gateway --> NativeRoute
  NativeRoute --> OwnAssets
  NativeRoute --> AppDir
  NativeRoute --> GameDir
  UdpRelay <-->|UDP datagrams| Server
  Overlay -.->|npm run build:classic| AppDir
```

The [build command](../native/README.md) creates `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm` without reading a game installation. For play, select the local client folder prepared for your server. The gateway reads its `client.cfg`, included settings, archives and eligible loose resources. Keep each server’s patches in the appropriate client folder. Selecting a login address does not download patches or verify server compatibility. The archive reference list is optional.

---

## Browser client gateway

The HTTP gateway lives in `server.js` and mounts `createNativeApp()` from `lib/native-app.js`
alongside `attachUdpRelay()` from `lib/udp-relay.js`.

- `npm run classic` supplies `--native-app native-app`. With neither `--native-app <dir>` nor `SWG_NATIVE_APP`, the gateway returns `404` for `/native/`.
- `--native-coverage <watch.json>` enables `lib/native-coverage.js` for one manifest with matching reference pins. On shutdown it summarizes byte transfers for the watched virtual keys without adding browser endpoints or UDP fields. Read [the coverage guide](NATIVE.md#check-archive-transfers-locally) for result meanings.
- `SWG_NATIVE_PRESENT=draw` is the default. Emscripten transfers the hidden `#draw` canvas to the game thread. The Classic display bridge presents frames on the visible `#canvas`. Direct presentation uses JSPI when available, with a copy path for browsers without JSPI. Boot omits `mainScriptUrlOrBlob` in this mode.
- `SWG_NATIVE_PRESENT=canvas` supports the boot harness. Emscripten receives `#canvas` and `mainScriptUrlOrBlob`. Both modes pass `SWG_CANVAS: '#canvas'` for input and `SWG_FULLSCREEN: ':root'` for fullscreen.

### Route map

| Route | Source | Contract |
| --- | --- | --- |
| `/native` | `lib/native-app.js` | `308` redirect to `/native/`. |
| `/native/` | `public/native/index.html` | Serves the native client host page (`#canvas`, hidden `#draw`, `#status`). |
| `/native/native.css` | `public/native/native.css` | Host layout CSS (`#stage { height: 100vh; }`, `#draw { display: none; }`, `safe-area-inset-*` padding on `#status`, `#status.error` start border, `@media (hover: hover)`, `forced-colors: active` rules, tap-highlight reset). |
| `/native/native-<name>.mjs` | `public/native/<name>.mjs` | `OWN`-registered zero-dependency ESM modules (`text/javascript`); unprefixed paths return `404`. |
| `/native/config.json` | `lib/native-app.js`, `lib/native-width.js` | Commits a launch snapshot. A ready response includes `edition`, `entry`, `present`, `cfgs`, `args`, `profileNamespace`, `udp`, `archives` and `bootId`. Optional fields include `memory64`, `udpAllow`, `selectedServer` and `historicalNotUsed`. |
| `/native/status.json` | `lib/native-app.js` | Read-only launch snapshot with `archivesConfigured`; never mints or rotates `bootId`. |
| `/native/udp-stats.json` | `lib/native-app.js`, `lib/udp-relay.js` | Read-only counters (`activeSessions`, `packetsIn`, `packetsOut`, `bytesIn`, `bytesOut`, `droppedPackets`, `rejectedOrigins`). |
| `/native/resolve?name=<host>` | `lib/native-app.js`, `lib/udp-relay.js` | Resolves IPv4 addresses allowed by the current relay policy, including any selected login target. Accepts one non-numeric DNS name of up to 253 characters. Limits include a 3 s timeout, eight answers and a 20-request burst refilling every 500 ms. |
| `/native/cfg/<name>` | `lib/native-app.js`, `lib/player-archives.js`, `lib/native-historical.js` | Serves settings from the selected snapshot, including in-memory login overrides. Supports a single `Range` and optional `X-SWG-Boot`. |
| `/native/archive/manifest` | `lib/native-app.js` | Requires `X-SWG-Archive: range-v1`. Returns `{ version: 1, edition, files, playerFiles? }` with opaque 32-hex IDs. Rejects `Range` with `416`. An unusable selection returns `409`. An embedded stock launch without supplied pins returns `503` when `indices.json` is absent. The local gateway reads mounts from the selected client. |
| `/native/archive/<id>` | `lib/native-app.js` | Requires `X-SWG-Archive: range-v1` and a single explicit `Range: bytes=a-b` (`b - a < 524288`, max `512 KiB`). Returns `206`, `416`, `409`, `403`, or `404`. |
| `/native/<file>` | `SWG_NATIVE_APP` | One-level startup allow-list for regular files matching `*.mjs`, `*.js`, or `*.wasm` (`409` `{ error: 'changed' }` on open-time identity mismatch). `OWN` entries always take precedence. |
| `POST /native/perf` | `lib/native-perf-log.js` | Optional frame measurements from `?perf=1`. The gateway writes allow-listed fields to the configured local log directory. |
| `/udp` | `lib/udp-relay.js` | Same-origin WebSocket bridge to UDP. Datagram frames carry a 6-byte IPv4 and big-endian port header. A session may use a primary socket and per-peer sockets. |

### Settings files and profile isolation

The [local gateway](../server.js) sets `followGame: true`. Its launch metadata uses `source`. The embedded stock setup uses `historical`. Both use the same Classic program. The start page selects a folder and a login target.

- **Local settings.** `playerSettings()` starts at `client.cfg`, follows local `.cfg` and `.inc` includes and stages at most 32 files of up to 1 MiB each. Names are flat and matched case-insensitively. The last `maxSearchPriority` in textual include order applies, with a default of 20. `playerArchives()` reads active `[SharedFile]` mounts, including server-specific `.tre` and `.toc` names and the TRE members of mounted tables. Optional missing declarations and mounts above the priority limit are skipped. The gateway reports missing required members.
- **Embedded stock settings.** `lib/native-historical.js` filters the six stock inputs (`client.cfg`, `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg` and `user.cfg`). It can use validated display settings from `custom.cfg` when generating `historical.cfg` from the active stock pins. `public/native/stock.mjs` supplies `stockLines()`, `filterStockConfig()` and `mapStockRestore()` for filtering installed files and restored stock profiles.
- **Launch arguments.** The gateway starts with `NATIVE_ARGS` (`['--']`). It appends `@historical.cfg` only for the generated stock file. Selecting a login target changes `login.cfg` and its include precedence in memory. Boot uses `checkLaunch()`, `sameLaunch()` and `X-SWG-Boot` to keep the configuration and manifest tied to the same `bootId`. For a one-time sign-in from the start page, the browser appends `@start_page_sign_in.cfg` to its copy of the arguments before `callMain()`. That file stays in memory and is excluded from profile saves.
- **Profile storage.** `lib/native-app.js` combines `swg-v1-source-` or `swg-v1-historical-` with the first 12 lowercase hexadecimal digits of the SHA-256 hash of the resolved game folder path. `attachUserProfile()` in `public/native/boot.mjs` mounts `SWGUSERFS` at `/swg` using this namespace and `ignoreRootConfigs: true`. Every launch gets fresh root settings from the selected installation. The browser keeps native IFF options and character layouts in IndexedDB. IDBFS mounts at `/profile-<profileNamespace>` with a symlink from `/profile`, falling back to `/profile` when symlinks are unavailable.
- **Saved window layouts.** When `options.cfg` or `user.cfg` provide display dimensions, `carryLayouts()` checks the character’s `.uis` and `.cht` layouts against the drawing size and UI scale. It keeps backup copies before changing a layout, reuses saved toolbar positions where applicable and leaves unrecognized files alone. The optional `#files` panel imports a profile or displays browser-saved files using `profile-import.mjs` and `user-files.mjs`.
- **Memory64 detection.** For the default `SwgClient.mjs` entry, `lib/native-width.js` checks at most the first 128 KiB of `SwgClient.wasm` for an imported shared 64-bit `env.memory` with a declared maximum (flags 7). The gateway caches the result by file identity and includes the detected binary’s `wasmStamp` in the launch fingerprint. The `memory64: true` hint on `config.json` triggers a browser capability check before instantiation. `status.json` omits it. Boot also inspects the running module, and archive calls preserve the pointer type returned by the allocator.

### Node file-handling helper wiring

The normal launch builds a catalog from the selected installation. `lib/native-app.js` reads optional reference pins for diagnostics. The embedded stock setup builds its catalog from pins.

| Module | Runtime | Current wiring status |
| --- | --- | --- |
| `lib/player-archives.js` | Node | `playerSettings()` and `classicSearchPriority()` determine the reachable configuration and effective priority. `playerArchives()` collects direct mounts and table members. `looseFiles()` indexes eligible local resources. |
| `lib/native-archives.js` | Node | `parseSharedFileCfg()` reads `[SharedFile]` entries. The gateway uses `normalizeArchiveRelPath()` for archive names and `validateArchiveMagic()` when measuring TOCs. |
| `lib/native-loose.js` | Node | `parseSearchEntries()` supplies relative search paths. `FIXED_LOOSE_SIZES` specifies the sole fixed loose resource at the virtual root, `defaultLights.iff` at exactly 24 bytes. |
| `lib/native-cfg-includes.js` | Node | `extractCfgIncludes()` identifies include lines for the local client. The embedded stock path calls `discoverCfgIncludes()` at `maxDepth: 0` to read its fixed input set. |
| `lib/native-archive-handles.js` | Node | `createArchiveHandlePool()` serves bounded reads for `/native/archive/<id>`, checks paths on every read, releases handles for retired catalogs and closes on gateway shutdown. |

`files` holds up to 512 archive entries. Optional `playerFiles` holds up to 3,584 separate resources, each addressed by opaque ID. The gateway checks the client folder first, then eligible relative `searchPath` roots in descending priority. A search folder must meet or exceed the highest active archive priority and stay within `maxSearchPriority`. The first match for a virtual name wins. Loose files take precedence over archive entries. See [loose game resources](SECURITY-ISOLATION.md#loose-game-resources) for type, path and traversal limits.

---

## Security isolation contract

The native route and UDP relay check the local request origin and limit access to the selected installation and permitted network destinations.

1. The gateway checks loopback requests and the exact `Host: 127.0.0.1:<port>`. The native handler also checks that the socket’s local address is `127.0.0.1`. A supplied `Origin` must be `http://127.0.0.1:<port>`. The handler accepts `Sec-Fetch-Site: same-origin`, with exceptions for a top-level navigation or `none` on `/native/`. Native routes accept GET except for `POST /native/perf`. An unsupported method returns `405` on an enabled route.
2. **Cross-origin isolation headers (`nativeHeaders(port)`):** Every `/native/*` response sends:
   - `Cross-Origin-Opener-Policy: same-origin`
   - `Cross-Origin-Embedder-Policy: require-corp`
   - `Cross-Origin-Resource-Policy: same-origin`
   - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store`
   - Strict CSP: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self' ws://127.0.0.1:<port> wss://127.0.0.1:<port>; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`
   No inline scripts, inline styles, or `'unsafe-eval'` are permitted.
3. Native app files come from the one-level `scanApp()` list. The `OWN` map takes precedence. The configuration route accepts names from the launch snapshot. Archives and loose resources use opaque 32-hex IDs. The gateway derives them with HMAC-SHA256 from the resolved path, size and modification time using a local key in `runtime/native-archive-id.key` or the file named by `SWG_NATIVE_ID_KEY`. If the key is unavailable the gateway generates random IDs.
4. The local launch follows filesystem links in the selected installation. Choose a trusted client folder and review any linked directories. The gateway checks the regular file’s identity (`dev:ino:size:mtimeNs:ctimeNs`) before and after range reads. A changed file or cleared selection returns `409`. Switching folders can leave a retired ID usable for the same file version. A stale `X-SWG-Boot` value on a manifest or configuration request also returns `409`.
5. The optional `indices.json` is a regular, singly linked file in the app directory, limited to 512 KiB and excluded from public routes.
   - `parsePins()` validates the schema of 1–512 unique rows with `stock` or `source` roles. Each archive must be 36 to 2,147,483,647 bytes. In the pinned setup, `buildCatalog()` checks file size, the SHA-256 digest of the pinned prefix or full TOC, and any pinned index block. During ordinary play the gateway measures the local files and uses pins for comparison. The roles impose no filename restrictions on a server’s local client.
   - To add whole-file digests to a reference list, set `GAME_DIR` to the corresponding client folder and run `npm run pins -- --base-indices indices.json --hash-dir "$GAME_DIR" --out-indices pinned.json`. The generator checks the existing pins before writing `fileSha256`. The original `sha256` covers the first `head` bytes.
   - When the manifest is built from pins, a supplied `fileSha256` appears as `files[].sha256`. Boot can use the optional browser archive cache only with eligible whole-file digests, browser storage support and the native cache exports. Consumers must verify the complete copy. The ordinary folder-based catalog does not copy digests from the reference list.
6. Without an explicit target the UDP relay permits loopback and RFC 1918 IPv4 destinations, plus entries in `SWG_UDP_ALLOW` (up to 32 canonical entries, `/16` or narrower). A selected login target changes the policy to that address and eligible game-server addresses learned from the login server or separately approved. The resolver applies the current policy. See the [relay contract](NATIVE-HTTP-API.md#bounds-opcodes-and-error-semantics) for the message format and limits.
   - Primary and per-peer UDP sockets request `RELAY_RECV_BUFFER = 4 MiB`. The relay requires masked client WebSocket frames and caps datagram payloads at 65,507 bytes plus a 6-byte address header. A graceful opcode `8` Close pauses reads and drains queued sends (`CLOSE_DRAIN_MS = 1000`, `CLOSE_FLUSH_MS = 25` fallback).
7. **Optional fork tooling (`origin=no_push`):** `tools/flywheel-remotes.mjs` verifies that every
   push destination either targets `Akilleez-QA/swg-web-client` or is locked to `no_push`,
   preventing accidental pushes upstream.

---

## Browser-safe native modules (`public/native/*.mjs`)

All **13** `.mjs` modules under `public/native/` can be imported in modern browsers and Node.js 24+ without creating a DOM or WebGL context. Boot loads the browser integrations it needs. The `OWN` map in `lib/native-app.js` reserves a route for each module and `native.css` (14 `OWN` entries total). Run `npm run native:modules` to audit the mappings and validators.

| Source file | Route | Size | Exports | Role & wiring |
| --- | --- | ---: | ---: | --- |
| `public/native/audio-zones.mjs` | `/native/native-audio-zones.mjs` | 13,275 B | 6 | OpenAL EFX → WebAudio parameter mapper & footstep surface resolver (standalone helper). |
| `public/native/boot.mjs` | `/native/native-boot.mjs` | 104,577 B | 10 | Entry point from `public/native/index.html`. Checks Memory64 support, loads the module and launch snapshot, mounts profiles, binds archives, configures input and relay hooks and calls `callMain()`. Exposes `globalThis.__swgBootTelemetry` and passive `globalThis.__swgScreenSnapshot` diagnostics. |
| `public/native/frustum-hiz-cull.mjs` | `/native/native-frustum-hiz-cull.mjs` | 55,724 B | 39 | Float64 WebGL2 frustum culling, conservative `HiZPyramid`, and 64-bit `BigInt` sort keys (standalone helper). |
| `public/native/haptics.mjs` | `/native/native-haptics.mjs` | 11,167 B | 2 | Web Gamepad `dual-rumble` controller attached to `Module.SWGHAPTICS` before `callMain()` (imported by `boot.mjs`). |
| `public/native/stock.mjs` | `/native/native-stock.mjs` | 19,111 B | 3 | Shared Historical settings policy (`stockLines`, `filterStockConfig`, `mapStockRestore`) imported by `lib/native-historical.js` and `public/native/boot.mjs`. |
| `public/native/opfs-import.mjs` | `/native/native-opfs-import.mjs` | 24,216 B | 2 | Optional archive reader and dedicated worker for checked local copies. |
| `public/native/perf.mjs` | `/native/native-perf.mjs` | 22,649 B | 12 | frame recorder for normal play (`?perf=1` only): per-second frame stats, posts to `POST /native/perf` (gateway writes `runtime/perf/`). Imported by `boot.mjs` only when asked. |
| `public/native/profile-import.mjs` | `/native/native-profile-import.mjs` | 54,629 B | 16 | Imports selected profile data into browser storage, including `.uis` layouts and `.cht` chat windows. Reads local source files without modifying them. Loaded for `#files`. |
| `public/native/render-graph-slots.mjs` | `/native/native-render-graph-slots.mjs` | 29,008 B | 12 | Frozen WebGL2 render-graph contract, schema `2.0.0`, 16-pass DAG, `validatePassBindings()` (standalone helper). |
| `public/native/render-graph-v3.mjs` | `/native/native-render-graph-v3.mjs` | 91,754 B | 26 | Frozen WebGL2 render-graph v3 registry, schema `3.0.0`, 23-pass DAG, 29-target VRAM budgets, `validateGraphV3()` (standalone helper; keeps 1 non-fatal `resource-alias` warning on `P06_Clouds_NightSky` unit `0`). |
| `public/native/render-graph-v4.mjs` | `/native/native-render-graph-v4.mjs` | 94,503 B | 28 | Frozen WebGL2 render-graph v4 registry, schema `4.0.0`, 23-pass DAG, 32-target VRAM budgets, `validateGraphV4()` (`0` errors, `0` warnings; standalone helper). |
| `public/native/screenshots.mjs` | `/native/native-screenshots.mjs` | 11,835 B | 5 | Detached download exporter for `/swg/screenshots/*` via `Module.SWGUSERFS` (imported by `boot.mjs` when `SWGUSERFS.attach` exists). |
| `public/native/user-files.mjs` | `/native/native-user-files.mjs` | 38,335 B | 21 | Zero-import `Module.SWGUSERFS` (`/swg`) helper and ARIA DOM view (dynamically imported by `boot.mjs` on `#files`). |

See [NATIVE-MODULES.md](NATIVE-MODULES.md) for full export lists and test mappings.

### Render Graph v4 (`public/native/render-graph-v4.mjs`)

`render-graph-v4.mjs` is the standalone WebGL 2 / GLSL ES 3.00 registry checked by `npm run native:graph`. Its schema `4.0.0` follows `3.0.0` in `render-graph-v3.mjs` and `2.0.0` in `render-graph-slots.mjs`. The pass list and budgets describe the registry. Classic renders with the C++ implementation in `native/graphics/webgl/`. Boot does not load this JavaScript graph to draw the game.

- The registry records 20 shader modules, 83 hashed files (`1,397,738` B) and 237 glslang checks (191 compiles, 46 links). These figures describe recorded validation data. The CLI checks graph consistency in memory.
- **Pass DAG:** 23 acyclic passes (`10` required, `13` optional) ordered from
  `P01_CSM_ShadowAtlas` through `P23_Bloom_AE_Tonemap_CAS`, verified via Kahn topological sort.
- **Bindings:** 16 guaranteed texture-image units (`0..7` pass-local, `8..15` global bus; unit
  `10` dedicated to `samplerCube`) and 36 active `std140` UBO entries occupying all `24/24`
  slots (`0..18` dedicated v2, `19` promoted to dedicated v4 `IblShBlock` / `256 B`, `20..23`
  stage-disjoint; `8,016 B` total, `0` reserved).
- **VRAM budgets (32 targets across presets):**
  - `1080p` (`1920x1080`): `111.55 MiB` core HDR, `295.15 MiB` v3 full, `4.25 MiB` optional v4 IBL/SH, **`299.40 MiB`** v4 full.
  - `1440p` (`2560x1440`): `185.88 MiB` core HDR, `443.81 MiB` v3 full, `4.25 MiB` optional v4 IBL/SH, **`448.06 MiB`** v4 full.
  - `4k` (`3840x2160`): `398.22 MiB` core HDR, `868.55 MiB` v3 full, `4.25 MiB` optional v4 IBL/SH, **`872.80 MiB`** v4 full.
- **Validation gate:** `validateGraphV4()` resolves the prior v3 `resource-alias` warning on
  `P06_Clouds_NightSky` unit `0` (canonical `mat_slot_0`) and returns `ok: true` with `0` errors
  and `0` warnings.
- **Preserved schema exports:** Both v3 and v4 retain their exact exported constant names for
  backward-compatible inspection (for example `VRAM_RESERVED_E5_54_V3` in `render-graph-v3.mjs`
  and `VRAM_IBL_TIER_NOTES_E5_54_V4` in `render-graph-v4.mjs`).

---

## Native source, overlay, and mirror parity (`native/`)

Run `npm run build:classic` from the repository root. The [native guide](../native/README.md) documents prerequisites, intermediate outputs and common failures. The [exclusion list](../native/HELD.md) records which files and SDKs are outside the checkout.

1. `native/source/` contains the game, engine and supporting libraries. **`native/platform/` (`413` files):** Browser implementations of Win32, Winsock, the filesystem and device interfaces. `native/patches/` supplies compile fixes.
2. `native/freeze64.sh` assembles these layers and pins the flags for every library in a build. `native/build-all.sh` verifies each archive’s inputs and tests the C++ code for width and format errors specific to Memory64.
3. `native/build-graphics-set.sh` uses the same frozen tree to build the Classic terrain, material and WebGL code. The renderer and shader translator in `native/graphics/webgl/` compile with `SWG_CLASSIC_ONLY`. At runtime the client reads and translates shader programs from the selected installation.
4. `native/app/build-app.sh` links the game, graphics and platform libraries. The build checks the generated JavaScript and WebAssembly before installing the pair locally.
5. `npm run classic` passes `--native-app native-app` to `server.js`. The start page selects the game folder and server. On sign-in, the browser opens `/native/` and fetches the matching loader and WebAssembly module.

### Mirror normalization and parity contract

Because `native/replacement/` mirrors a subset of files also present under `native/platform/`,
`test/native-audio-mirror-parity.test.js` and `tools/native-repo-summary.mjs` enforce parity
across all **21** normalized pairs (all **21** currently byte-identical):

- `native/replacement/clientAudio/src/<path>` ↔ `native/platform/<path>`
- `native/replacement/clientGraphics/<path>` ↔ `native/platform/engine/client/library/clientGraphics/<path>`

| Parity tier | Count | Files | Rule |
| --- | ---: | --- | --- |
| Functional (`clientAudio/src/shared/`) | 1 | `FirstClientAudio.h` | Must be **byte-identical** between `native/platform/` and `native/replacement/`. |
| Functional (`clientAudio/src/win32/`) | 8 | `Audio.cpp`, `GameAudio.cpp`, `GameAudio.h`, `GameAudioMilesPan.h`, `GameAudioMilesSpeakers.h`, `GameAudioWebAudio.cpp`, `GameAudioWebAudio.h`, `SoundObject3d.cpp` | Must be **byte-identical** between `native/platform/` and `native/replacement/`. |
| Functional (`clientGraphics/src/Bink/`) | 10 | `BinkVideo.cpp`, `BinkVideo.h`, `MovieAudio.h`, `MovieAudioStream.cpp`, `MovieAudioWaveOut.cpp`, `MovieDecoder.cpp`, `MovieDecoder.h`, `MoviePlayer.cpp`, `MovieVideo.cpp`, `MovieVideo.h` | Must be **byte-identical** between `native/platform/` and `native/replacement/`. |
| Functional (`clientGraphics/src/shared/`) | 1 | `VideoList.cpp` | Must be **byte-identical** between `native/platform/` and `native/replacement/`. |
| Comment-allowlisted (`clientAudio/src/win32/`) | 1 | `AudioNextGenFallback.h` | Currently **byte-identical**; test permits comment-only doc path drift if line count and non-comment code match. |

When editing any of the 21 mirrored files, update **both** locations in the same change and run:

```sh
node --test test/native-audio-mirror-parity.test.js
```

---

## Flywheel and CLI commands

Use Node.js 24 or newer. The commands below have different scopes. `npm test` and the native module checks can run without an installation or GPU. Playing Classic requires a compatible browser, your game folder and a server.

The optional `flywheel` commands are configured for a particular fork. Their remote checks expect `origin=no_push`. They are separate from the Cekis build, tests and contribution process. Do not change your remotes to run Classic.

### `package.json` scripts

| Command | Script | Mode | Purpose |
| --- | --- | --- | --- |
| `npm run build:classic` | `node native/build-classic.mjs` | Compile | Build and verify the Classic program pair locally. |
| `npm run classic` | `node server.js --native-app native-app` | Server | Start Classic with the generated pair. |
| `npm start` | `node server.js` | Server | Start the local loopback gateway (add `--native-app <dir>` or `SWG_NATIVE_APP`). |
| `npm test` | `node --test --import ./test/real-tmpdir.mjs --test-isolation=process --test-concurrency=6 test/*.test.js` | Synthetic tests | Run all unit and integration tests. |
| `npm run flywheel` | `node tools/flywheel-eval.mjs` | Writes scorecard | Run the 4 CPU-only gates (`tests` via `--test-isolation=process` and `--test-concurrency=12`, `nativeProbe`, `remotes`, optional `pins`) and append `history.jsonl`. |
| `npm run flywheel:ship` | `node tools/flywheel-ship.mjs` | Publish helper | Verify remotes, commit staged changes (`-m`), rebase onto `fork/main`, run `flywheel-eval.mjs`, and fast-forward push to `Akilleez-QA/swg-web-client`. |
| `npm run flywheel:doctor` | `node tools/flywheel-doctor.mjs` | Read-only | Run 7 health checks (`node`, `origin`, `fork`, `ownFiles`, `forbiddenTokens`, `trackedFiles`, `syntax` covering `tools/*.mjs`, `lib/*.js`, `public/native/*.mjs`, `public/*.js`, `server.js`, and `check.js`). |
| `npm run flywheel:summary` | `node tools/flywheel-summary.mjs` | Read-only | Print a Markdown table of recent flywheel runs, test-count delta, and `origin=no_push` status. |
| `npm run pins` | `node tools/generate-native-pins.mjs` | Writes sidecars | Generate and validate an `indices.json` that `parsePins()` accepts. |
| `npm run native:diag` | `node tools/native-diag.mjs` | Read-only loopback | Probe `GET /native/status.json` and `GET /native/udp-stats.json` with strict loopback URL checks. |
| `npm run native:bench` | `node tools/native-bench.mjs` | Synthetic loopback | Micro-benchmark status, UDP stats, and `512 KiB` archive range reads (reference baseline: `246.120 MB/s`, `1.353 ms` p50). |
| `npm run native:modules` | `node tools/native-modules-check.mjs --strict` | Read-only | Audit all `13` `public/native/*.mjs` modules, `OWN` routes, ESM imports, Node-only bans, and `validateGraphV3()` / `validateGraphV4()`. |
| `npm run native:graph` | `node tools/native-render-graph-summary.mjs --check` | Read-only | Summarize `public/native/render-graph-v4.mjs` and fail unless `validateGraphV4()` passes with `0` errors and `0` warnings. |
| `npm run native:summary` | `node tools/native-repo-summary.mjs --check` | Read-only | Report counts across `public/native/*.mjs`, `test/*.test.js`, `docs/*.md`, `tools/*.mjs`, mirror pairs, and `OWN` routes. |

Eight tools have no npm alias. See [TOOLS-CLI-REFERENCE.md](TOOLS-CLI-REFERENCE.md) for all 18 `tools/*.mjs` scripts, flags and exit codes.

- `tools/activity-graphic.mjs` and `tools/flywheel-activity.mjs` produce an offline history report and SVG graphic.
- `tools/check-native-presentation.mjs` reads timestamped display counters from stdin. `tools/check-native-viewport.mjs` checks a synthetic 4K layout in headless Chromium.
- `tools/flywheel-remotes.mjs` checks the fork workflow’s Git push destinations.
- `tools/launcher.mjs` starts and stops the Windows gateway and selects the client folder for the Windows shortcuts.
- `tools/native-browser.mjs` and `tools/native-environment-fixture.mjs` provide Chromium control-pipe and WebAssembly memory helpers for checks.

---

## Contributor checklist

1. Review `git diff --cached`. Exclude game assets, generated modules, server addresses and local settings.
2. When adding or modifying a module in `public/native/*.mjs`, keep it zero-dependency and
   browser/Node-safe, register its `native-<name>.mjs` route in `OWN` of `lib/native-app.js`, add
   unit + route tests, and run `npm run native:modules`.
   For an optimized client build, run `npm run native:modules -- --glue path/to/SwgClient.mjs`.
   This also checks each generated `ASM_CONSTS` arrow for positional arguments missing from
   its own signature. The check reads the wrapper without launching it. A successful check
   still requires an in-game test of frame delivery.
3. When updating `public/native/render-graph-v4.mjs`, verify `0` errors and `0` warnings via
   `npm run native:graph`.
4. When modifying any mirrored file under `native/platform/` or `native/replacement/`, keep both
   copies in sync and run `node --test test/native-audio-mirror-parity.test.js`.
5. Run `npm test`, `npm run native:modules` and `npm run native:graph` before submitting changes. For a native code change, run `npm run build:classic` and repeat the module check with `-- --glue native-app/SwgClient.mjs`.

# 64-bit HD Remaster Architecture Overview

This guide gives contributors a single architectural map of the `Akilleez-QA/swg-web-client`
64-bit HD Remaster fork (targeting Node.js `>=24`, CPU-only local verification, and WebGL2 /
Memory64 WebAssembly execution). It complements the focused reference docs:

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
  AppDir["Operator SWG_NATIVE_APP (.mjs/.js/.wasm + pins)"]
  GameDir["Selected GameFiles Folder (cfgs, TRE/TOC, loose HD)"]
  Server["SWG Login / Game Server (loopback or RFC 1918)"]
  Overlay["Memory64 Port Source & Overlay (native/source + platform + patches + replacement)"]

  Browser <-->|HTTP GET /native/* + COOP/COEP/CSP| Gateway
  Browser <-->|WS /udp (6-byte IPv4+port header)| UdpRelay
  Gateway --> NativeRoute
  NativeRoute --> OwnAssets
  NativeRoute --> AppDir
  NativeRoute --> GameDir
  UdpRelay <-->|UDP datagrams| Server
  Overlay -.->|builds SwgClient.wasm| AppDir
```

The repository ships code only — no game assets, `.tre`/`.toc` archives, proprietary third-party
SDKs, or prebuilt `.wasm` binaries are committed (see [../native/HELD.md](../native/HELD.md)).
Operators supply both the compiled Emscripten output directory (`SWG_NATIVE_APP` / `--native-app`)
and the game installation selected via `GameFiles`.

---

## Browser client gateway

The HTTP gateway lives in `server.js` and mounts `createNativeApp()` from `lib/native-app.js`
alongside `attachUdpRelay()` from `lib/udp-relay.js`.

- **Opt-in enablement:** `/native/` is disabled (returns `404`) unless `--native-app <dir>` or
  `SWG_NATIVE_APP` is set.
- **Optional archive coverage check:** `--native-coverage <watch.json>` enables `lib/native-coverage.js`
  to summarize whether watched virtual keys transferred as `bounded`, `overlap`, `partial`,
  `none`, `unobserved`, or `unindexed` on process exit without adding browser endpoints or UDP fields.
- **Display contracts (`SWG_NATIVE_PRESENT`):**
  - `canvas`: Emscripten `canvas` is `#canvas`, and `mainScriptUrlOrBlob` is supplied.
  - `draw` (default; the shipped present bridge requires it): offscreen pthread presentation using `#draw` (hidden) and `SWG_CANVAS: '#canvas'`,
    omitting `mainScriptUrlOrBlob`. In both modes `#canvas` in `public/native/index.html` is the
    sole visible, focusable HWND element sized by `#stage` in `public/native/native.css`.

### Route map

| Route | Source | Contract |
| --- | --- | --- |
| `/native` | `lib/native-app.js` | `308` redirect to `/native/`. |
| `/native/` | `public/native/index.html` | Serves the native client host page (`#canvas`, hidden `#draw`, `#status`). |
| `/native/native.css` | `public/native/native.css` | Host layout CSS (`#stage { height: 100vh; }`, `#draw { display: none; }`, `safe-area-inset-*` padding on `#status`/`#graphics`, `#status.error` start border, `@media (hover: hover)`, `forced-colors: active` rules, tap-highlight reset). |
| `/native/native-<name>.mjs` | `public/native/<name>.mjs` | `OWN`-registered zero-dependency ESM modules (`text/javascript`); unprefixed paths return `404`. |
| `/native/config.json` | `lib/native-app.js`, `lib/native-width.js` | Launch metadata (`ready`, `edition`, `entry`, `present`, `cfgs`, `args`, `profileNamespace`, `udp`, `archives`, `bootId`, plus optional `memory64: true` hint). Commits/mints `bootId` when the launch snapshot changes. |
| `/native/status.json` | `lib/native-app.js` | Read-only launch snapshot with `archivesConfigured`; never mints or rotates `bootId`. |
| `/native/udp-stats.json` | `lib/native-app.js`, `lib/udp-relay.js` | Read-only counters (`activeSessions`, `packetsIn`, `packetsOut`, `bytesIn`, `bytesOut`, `droppedPackets`, `rejectedOrigins`). |
| `/native/resolve?name=<host>` | `lib/native-app.js`, `lib/udp-relay.js` | Read-only DNS resolver backing `SWG_UDP_RESOLVE`; returns only IPv4 answers accepted by the relay policy (loopback, RFC 1918, `SWG_UDP_ALLOW`). One DNS-syntax `name` (≤ `253` chars, non-numeric), `3 s` timeout, ≤ `8` answers, `20`-request burst refilling every `500 ms`. |
| `/native/terrain.cfg` | `lib/native-app.js`, `lib/native-environment.js` | Generated HD terrain profile (≤ 1 KiB); requires `X-SWG-Boot`, HD catalog, Memory64 build, and matching terrain shader. Adds `X-SWG-Materials: 1` when material settings match. |
| `/native/materials.cfg` | `lib/native-app.js`, `lib/native-environment.js` | Generated HD terrain + 23 materials/lighting switches (≤ 1 KiB); requires matching `X-SWG-Boot` and material shader program. |
| `/native/cfg/<name>` | `lib/native-app.js`, `lib/native-historical.js` | Loose cfgs from the selected folder (max `1 MiB`), plus synthetic `historical.cfg`. Supports optional `Range` and `X-Swg-Boot`. |
| `/native/archive/manifest` | `lib/native-app.js` | Requires `X-SWG-Archive: range-v1`. Returns `{ version: 1, edition, files, loose? }` with opaque 32-hex IDs (HMAC-SHA256 when a key is set, random fallback); rejects `Range` with `416` and returns `503` when `indices.json` is absent (not with the local gateway, which needs it for HD packs only), `409` with a named reason when archives cannot be used. |
| `/native/archive/<id>` | `lib/native-app.js` | Requires `X-SWG-Archive: range-v1` and a single explicit `Range: bytes=a-b` (`b - a < 524288`, max `512 KiB`). Returns `206`, `416`, `409`, `403`, or `404`. |
| `/native/<file>` | `SWG_NATIVE_APP` | One-level startup allow-list for regular files matching `*.mjs`, `*.js`, or `*.wasm` (`409` `{ error: 'changed' }` on open-time identity mismatch). `OWN` entries always take precedence. |
| `/udp` | `lib/udp-relay.js` | Same-origin WebSocket-to-UDP bridge (`1` WebSocket = `1` UDP socket, 6-byte IPv4 + uint16 BE port header per binary datagram frame). |

### Per-edition config and profile isolation

- **`historical` edition (settings isolation):** exposes the 6 stock cfgs (`client.cfg`,
  `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg`, `user.cfg`), excludes `nextgen.cfg`,
  and launches with `NATIVE_ARGS_HISTORICAL` (`['--']`, appending `'@historical.cfg'` when
  present). `lib/native-historical.js` (install cfgs) and `public/native/boot.mjs` (saved
  profile restores via `mapStockRestore()`) share the same filtering policy from
  `public/native/stock.mjs` (`stockLines`, `filterStockConfig`, `mapStockRestore`): it strips
  `NextGen`, `Remaster`, and `ClientGraphics/PostProcessing` sections (keeping original bloom
  and `PostProcessingEffectsManager`), preserves stock section boundaries to the first `]`,
  keeps commented allow-listed `client.cfg` `.include` lines (rejecting chained `&`), enforces
  native `//` slash-line handling so skipped assignments cannot survive, strips HD
  camera/post/terrain/sky/vegetation keys (`squarePixelWorldCamera`, `sceneGrade`,
  `sceneContact`, `shadowMapTier`, `cloudHorizon`, and `42` enhanced `ClientTerrain` controls),
  `SharedFile` mount overrides, `TOCTreePath`, `ClientAudio` `host`/`dll`/`uploadBudget`,
  absolute/`..` paths, and chained `&` assignments. Synthetic `historical.cfg` contains only
  active stock catalog mounts and unambiguous validated display overrides, while
  `mapStockRestore()` preserves unchanged saves byte-for-byte via direct Latin-1 decoding.
- **`hd` edition:** adds `custom.cfg`, `remaster_gfx.cfg`, and `nextgen.cfg` to the cfg allow-list,
  starts with `NATIVE_ARGS` (`['--', '@custom.cfg', '@remaster_gfx.cfg']`), and
  never passes `'@nextgen.cfg'`: like the native lab and QA launchers it loads only those two
  @files. `nextgen.cfg` is still staged and writable for the options page. By default HD draws at
  the window's real pixels (stage CSS size x `devicePixelRatio`), at most the installed
  `remaster_gfx.cfg` size, with `[ClientUserInterface] uiScalingFactor` following the height (installed
  2.0 at 2160 gives 1.0 at 1080), never so large that the options window leaves the screen, within the
  engine's 0.5..4 (`fitDisplay()`, written to a page-written `@display_fit.cfg`). At the
  installed size nothing changes: no file by default. Saved window layouts (`profiles/**/*.uis|.cht`)
  follow that size (`carryLayouts()`): one copy per size group is kept as `<file>.<W>x<H>.fit` (sizes
  within 15% share a group, so a browser toolbar does not start a new one) plus a one-time
  `<file>.pre-fit.bak`. The live file is carried over in interface units (each axis anchored to the
  nearer edge or the centre, every window kept on screen); a group's own copy gives only the places and
  sizes of the windows it knows (`layoutMerge()`), so toolbar slots, chat and options are always the
  newest. A start in Classic keeps the copy of the HD size too, and brings only the toolbars of its own size
  back, as the engine places the other windows itself. The live file is kept as `<file>.before-start.bak` before it is replaced. A file that cannot be
  read as a layout is left alone. An experience bar or button bar that versions up to 27 left short or pushed
  inside is mended if a kept copy proves that nobody moved it since (`layoutHeal()`). `?render=WxH` picks a size and `?render=install` keeps the
  installed size. The size is chosen once per start.
- **Graphics options per edition (`editionOptions()` in `public/native/boot.mjs`):** the game saves the
  options of both editions in one `/swg/local_machine_options.iff`. Before `callMain` the page puts the
  32 graphics and detail options that HD ships (and HD's second copy of the two plant distances) in as
  this edition last had them. The other edition's wait in `local_machine_options.other.iff`, with a note
  of whose values are live. All other options stay common. The first time the file changes it is kept as
  `local_machine_options.iff.bak`, once. In a file that Classic wrote, HD drops the values that Classic
  saves by itself. A player who only uses Classic gets no new file and no changed byte.
- **Memory64 companion-prefix detection (`lib/native-width.js`):** exports `WIDTH_PREFIX`
  (`128 KiB`) and `importsSharedMemory64(bytes, length)`. When `entry === 'SwgClient.mjs'` and
  companion `SwgClient.wasm` exists, `hasMemory64()` in `lib/native-app.js` reads at most the
  first `128 KiB` via `readHead()` (cached by file identity stamp), checks the WebAssembly
  import section for `env.memory` with limit flags `7` (`maximum | shared | i64`), and rejects
  ambiguous defined memory sections (section id `5`). The boolean joins the launch snapshot
  fingerprint and is emitted as optional `memory64: true` on `GET /native/config.json`
  (`status.json` is unchanged). It is scoped as a telemetry hint for `public/native/boot.mjs`
  (where `detectMemory64()` checks `type?.index === 'i64' || type?.address === 'i64'` and
  `sameLaunch()` compares `memory64`); JS allocation and archive calls keep the pointer type
  returned by the running module.
- **Profile namespace:** `lib/native-app.js` derives an opaque namespace
  `swg-v1-<edition>-<sha256(realpath(folder))[0..12]>`. `source` uses the `hd` name, so settings
  stay when HD packs are added or removed. Local filesystem paths never leave the gateway.
  `attachUserProfile()` in `public/native/boot.mjs` mounts `SWGUSERFS` at `/swg` and
  `IDBFS` at `/profile-<profileNamespace>` symlinked to `/profile` (falling back to `/profile`
  directly when `FS.symlink` or a namespace is absent).

### Node file-handling helper wiring

`lib/native-app.js` imports confined helpers from all four Node modules while preserving the
strictly pinned-only (`indices.json`, HD-only `loose.json`) admission contract (`profile-import.mjs` and
`user-files.mjs` are registered in `OWN` and dynamically imported by `boot.mjs` on `#files`):

| Module | Runtime | Current wiring status |
| --- | --- | --- | --- |
| `lib/native-archives.js` | Node | **Helper-wired:** `normalizeArchiveRelPath` validates pinned `indices.json` names in `buildCatalog()`; `lib/player-archives.js` uses `parseSharedFileCfg` to take the original and server archives from the player's settings files; HD packs stay pinned (`MAGIC_TRE5` / `MAGIC_TOC1`, `O_NOFOLLOW`, `DEFAULT_MAX_ARCHIVES = 512`). |
| `lib/native-loose.js` | Node | **Helper-wired:** `FIXED_LOOSE_SIZES`, `FIXED_LOOSE_ALT_SIZES`, and `validateRelativePath` guard pinned HD-only `loose.json` rows in `validateLoose()` / `bindLoose()`; `[SharedFile]` loose override discovery (`DEFAULT_LOOSE_POLICY` `16 MiB` / `256 MiB` / `4096` files) remains unwired behind the `1024` row / `32 MiB` HD-only contract. |
| `lib/native-cfg-includes.js` | Node | **Helper-wired (depth 0):** `discoverCfgIncludes` filters the fixed `CFG_NAMES` allowlist in `readLaunch()` (`maxDepth: 0`); recursive `.include` discovery (`DEFAULT_MAX_DEPTH = 8`, `DEFAULT_MAX_FILES = 64`) remains unwired. |
| `lib/native-archive-handles.js` | Node | **Live-wired:** `createArchiveHandlePool({ openFn: open, lstatFn: lstat, verifyPathOnRead: true })` serves `/native/archive/<id>` reads, releases retired catalogs on swap, and closes on `nativeRoute.close()`. |

---

## Security isolation contract

Every layer enforces defense-in-depth so the local gateway cannot expose host files, bypass
cross-origin isolation, or relay traffic to arbitrary external networks:

1. **Loopback and origin enforcement:** Both `server.js` and `lib/native-app.js` verify
   `remoteAddress === '127.0.0.1'`, `localAddress === '127.0.0.1'`, and exact
   `Host: 127.0.0.1:<port>`. Any `Origin` must equal `http://127.0.0.1:<port>`, and
   `Sec-Fetch-Site` must be `same-origin` (or `none` only on top-level `/native/` navigation).
   Non-`GET` requests to `/native/*` return `405`.
2. **Cross-origin isolation headers (`nativeHeaders(port)`):** Every `/native/*` response sends:
   - `Cross-Origin-Opener-Policy: same-origin`
   - `Cross-Origin-Embedder-Policy: require-corp`
   - `Cross-Origin-Resource-Policy: same-origin`
   - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store`
   - Strict CSP: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self' ws://127.0.0.1:<port> wss://127.0.0.1:<port>; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`
   No inline scripts, inline styles, or `'unsafe-eval'` are permitted.
3. **No client-supplied filesystem paths:** App binaries are resolved strictly through the
   startup `scanApp()` allow-list (`OWN` entries cannot be shadowed). Configs are constrained to
   `CFG_NAMES` (plus synthetic `historical.cfg`). Archives and loose HD assets are addressed only
   by opaque 32-hex IDs (HMAC-SHA256 of `(real path, size, mtimeNs)` using the
   per-install `0600` secret in `runtime/native-archive-id.key` or `SWG_NATIVE_ID_KEY`, falling
   back to random per-catalog IDs when unset or unreadable; a changed file mints a new ID).
4. **Symlink and TOCTOU protection:** Archive, pin, and cfg reads verify regular files via
   `lstat`, `O_NOFOLLOW`, and `realpathSync.native` equality. Every range read checks the file
   identity stamp (`dev:ino:size:mtimeNs:ctimeNs`) before and after reading, returning `409` if
   the file or game selection changed (`bootId` / `X-Swg-Boot` mismatch also returns `409`).
5. **Catalog pin admission:** `indices.json` and `loose.json` live inside `SWG_NATIVE_APP`, are
   capped at `512 KiB`, reject symlinks, and are never publicly served.
   - `parsePins()` admits `1`–`512` unique archive rows (`stock`, `source`, or `hd`), verifying
     byte bounds (`36` B to `2147483647` B), pinned head SHA-256, and optional index-block SHA-256.
   - To identify verified local copies, run `npm run pins -- --base-indices indices.json --hash-dir <game-dir> --out-indices pinned.json`.
     It reads each selected TRE and TOC once, checks existing head, index and whole-file pins,
     and adds `fileSha256`. Review the result before installing it as `indices.json`.
     The manifest exposes the optional whole-file digest as `files[].sha256` for the active edition.
     Older rows omit that field. The pin file's original `sha256` still covers only `head` bytes.
     Gateway admission stays bounded to head and index reads. Consumers must verify the complete copy.
   - `validateLoose()` is `hd`-only (`1`–`1024` sorted rows, `32 MiB` total cap) with fixed byte
     sizes for root files (`defaultLights.iff` 24 B, `footstep_surface_map.json` 22926 B,
     `pbr_materials.json` 27316 B, `reverb_zones.json` 2733894 B).
6. **UDP relay confinement (`lib/udp-relay.js`):** Strict dotted-quad IPv4 validation permits
   only loopback (`127.0.0.0/8`) and RFC 1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`)
   destinations, plus an explicit operator allow-list (`SWG_UDP_ALLOW`, `/16` or narrower, max
   `32` canonical unicast entries). Bound primary and per-peer UDP sockets request
   `RELAY_RECV_BUFFER = 4 MiB`, and `GET /native/resolve?name=<host>` resolves
   hostnames only to relay-allowed IPv4 answers. Client WebSocket frames must be
   masked and are capped at `65507` payload bytes plus the 6-byte address header; graceful opcode
   `8` Close frames pause reads and drain pending/in-flight UDP sends (bounded by
   `CLOSE_DRAIN_MS = 1000`, `CLOSE_FLUSH_MS = 25` fallback) before echoing close
   and tearing down UDP sockets.
7. **Upstream push safety (`origin=no_push`):** `tools/flywheel-remotes.mjs` verifies that every
   push destination either targets `Akilleez-QA/swg-web-client` or is locked to `no_push`,
   preventing accidental pushes upstream.

---

## Browser-safe native modules (`public/native/*.mjs`)

All **15** `.mjs` modules under `public/native/` are zero-dependency, pure ES modules that import
cleanly in both modern browsers and Node.js (`>=24`) without DOM, WebGL, or Node-only APIs. Each
is registered in the `OWN` map of `lib/native-app.js` alongside `native.css` (16 `OWN` entries
total) and audited by `npm run native:modules`.

| Source file | Route | Size | Exports | Role & wiring |
| --- | --- | ---: | ---: | --- |
| `public/native/audio-zones.mjs` | `/native/native-audio-zones.mjs` | 13,321 B | 6 | OpenAL EFX → WebAudio parameter mapper & footstep surface resolver (standalone helper). |
| `public/native/boot.mjs` | `/native/native-boot.mjs` | 137,121 B | 14 | Boot orchestrator, Memory64 `bigint` pointer support & pre-start `memory64` browser check, archive binding, profile mount that skips removed HD startup files, `savedLayoutSize()` (`PERF-02`), `SWG_UDP_ALLOW` mirror (`NET-01`), `SWG_UDP_RESOLVE` hook (`R2-NET-01`), `terminateAllThreads()` on crash (`R2-NET-06`), `JSPI` notice & non-awaited `callMain()` promise error handling, `artworkNotice`, streaming `1 KiB` cap for optional HD profiles, allow-listed `globalThis.__swgBootTelemetry`, passive frozen `screenSnapshot` / `globalThis.__swgScreenSnapshot`, parallel cfg fetches & overlapped module loads, `openFilesPanel()` (`#files`), `SWG_FULLSCREEN: ':root'` focus restore, KLID layout detection (`BH-09`/`INP-19`), and player-friendly manifest errors (loaded by `public/native/index.html`). |
| `public/native/frustum-hiz-cull.mjs` | `/native/native-frustum-hiz-cull.mjs` | 55,724 B | 39 | Float64 WebGL2 frustum culling, conservative `HiZPyramid`, and 64-bit `BigInt` sort keys (standalone helper). |
| `public/native/haptics.mjs` | `/native/native-haptics.mjs` | 11,167 B | 2 | Web Gamepad `dual-rumble` controller attached to `Module.SWGHAPTICS` before `callMain()` (imported by `boot.mjs`). |
| `public/native/hd-files.mjs` | `/native/native-hd-files.mjs` | 2,931 B | 2 | HD files on demand: passes the client's requests to the gateway and marks finished files. |
| `public/native/stock.mjs` | `/native/native-stock.mjs` | 18,824 B | 3 | Shared Historical settings policy (`stockLines`, `filterStockConfig`, `mapStockRestore`) imported by `lib/native-historical.js` and `public/native/boot.mjs`. |
| `public/native/opfs-import.mjs` | `/native/native-opfs-import.mjs` | 24,216 B | 2 | Optional archive reader and dedicated worker for checked local copies. |
| `public/native/pbr-profile.mjs` | `/native/native-pbr-profile.mjs` | 49,004 B | 17 | `pbr_materials.json` validator and material profile resolver (standalone helper). |
| `public/native/perf.mjs` | `/native/native-perf.mjs` | 22,282 B | 12 | frame recorder for normal play (`?perf=1` only): per-second frame stats, posts to `POST /native/perf` (gateway writes `runtime/perf/`). Imported by `boot.mjs` only when asked. |
| `public/native/profile-import.mjs` | `/native/native-profile-import.mjs` | 54,818 B | 16 | Zero-import read-only `/swg` profile importer preserving `.uis`/`.cht` window layouts & chat windows (dynamically imported by `boot.mjs` on `#files`). |
| `public/native/render-graph-slots.mjs` | `/native/native-render-graph-slots.mjs` | 29,008 B | 12 | Frozen WebGL2 render-graph contract, schema `2.0.0`, 16-pass DAG, `validatePassBindings()` (standalone helper). |
| `public/native/render-graph-v3.mjs` | `/native/native-render-graph-v3.mjs` | 91,754 B | 26 | Frozen WebGL2 render-graph v3 registry, schema `3.0.0`, 23-pass DAG, 29-target VRAM budgets, `validateGraphV3()` (standalone helper; keeps 1 non-fatal `resource-alias` warning on `P06_Clouds_NightSky` unit `0`). |
| `public/native/render-graph-v4.mjs` | `/native/native-render-graph-v4.mjs` | 94,503 B | 28 | Frozen WebGL2 render-graph v4 registry, schema `4.0.0`, 23-pass DAG, 32-target VRAM budgets, `validateGraphV4()` (`0` errors, `0` warnings; standalone helper). |
| `public/native/screenshots.mjs` | `/native/native-screenshots.mjs` | 11,835 B | 5 | Detached download exporter for `/swg/screenshots/*` via `Module.SWGUSERFS` (imported by `boot.mjs` when `SWGUSERFS.attach` exists). |
| `public/native/user-files.mjs` | `/native/native-user-files.mjs` | 38,335 B | 21 | Zero-import `Module.SWGUSERFS` (`/swg`) helper and ARIA DOM view (dynamically imported by `boot.mjs` on `#files`). |

See [NATIVE-MODULES.md](NATIVE-MODULES.md) for full export lists and test mappings.

### Render Graph v4 (`public/native/render-graph-v4.mjs`)

`render-graph-v4.mjs` is the active WebGL2 / GLSL ES 3.00 render-graph contract (schema `4.0.0`,
superseding `3.0.0` in `render-graph-v3.mjs` and `2.0.0` in `render-graph-slots.mjs`):

- **Modules & verification:** 20 completed shader modules (0 reserved), 83 hashed files
  (`1,397,738` B), and 237 glslang checks (191 compiles, 46 links) with 0 non-comment
  layout/binding violations.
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

The `native/` directory holds the full published open-source Emscripten Memory64 port alongside
its overlay layers and replacement subsystems (see [../native/README.md](../native/README.md)
for the SDK replacement table and burn-down list, and [../native/HELD.md](../native/HELD.md) for
excluded proprietary SDKs and held files).

- **`native/source/` (`11,923` files):** published open-source wasm64 port tree (`1b79a2d..9a0a48f`):
  `engine/` (`8,588`: `engine/shared` 3,999, `engine/client/library` 2,775, `engine/client/application` 1,814),
  `game/` (`1,548`), `nextgen/` (`264`, HD Remaster source), and `external/` (`1,523`: `external/ours`
  and open-source `external/3rd` libraries).
- **`native/platform/` (`390` files):** Win32 emulation (`wasm/win32`: 35), WebSocket-backed
  Winsock (`wasm/winsock`: 19), SSE/intrin headers (`wasm/include`: 11), 16-bit wchar CRT
  (`wasm/wchar`: 2), IndexedDB-backed user filesystem (`wasm/userfs`: 1), plus engine/external/game/SDK
  platform counterparts (`engine/client`: 132, `engine/shared`: 79, `external/3rd`: 97,
  `external/ours`: 2, `sdk-replacements`: 10, `game/client`: 1, `tools`: 1).
- **`native/patches/` (`159` files):** whole-file compile-fix replacements laid over the upstream
  tree with original notices preserved.
- **`native/replacement/` (`69` files):** replacement subsystems for `clientAudio`
  (miniaudio/WebAudio in place of Miles: 50 files including `src/` 10, `heron-tools/` 3, `tests/` 34,
  and build/diff files 3), `clientGraphics` Bink movie path (FFmpeg: 11 files), top-level movie
  `tests/` (4), `overlay.sh` (1), and diff files (3).
- **Held & excluded (`native/HELD.md`):** `41` proprietary third-party SDK directories omitted and
  `738` files held (assets/binaries, files over `5 MB`, and lab-only QA controls).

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

All verification scripts target Node.js `>=24` and run strictly CPU-only without game archives or
a GPU:

```sh
export CUDA_VISIBLE_DEVICES=""
export HIP_VISIBLE_DEVICES=""
export LIBGL_ALWAYS_SOFTWARE=1
export __GLX_VENDOR_LIBRARY_NAME=mesa
```

### `package.json` scripts

| Command | Script | Mode | Purpose |
| --- | --- | --- | --- |
| `npm start` | `node server.js` | Server | Start the local loopback gateway (add `--native-app <dir>` or `SWG_NATIVE_APP`). |
| `npm run hd` | `node tools/hd-library.mjs` | Local CLI | Manage the local HD Remaster asset library. |
| `npm test` | `node --test --import ./test/real-tmpdir.mjs --test-isolation=none test/*.test.js` | Synthetic tests | Run all unit and integration tests. |
| `npm run flywheel` | `node tools/flywheel-eval.mjs` | Writes scorecard | Run the 4 CPU-only gates (`tests` via `--test-isolation=process` and `--test-concurrency=12`, `nativeProbe`, `remotes`, optional `pins`) and append `history.jsonl`. |
| `npm run flywheel:ship` | `node tools/flywheel-ship.mjs` | Publish helper | Verify remotes, commit staged changes (`-m`), rebase onto `fork/main`, run `flywheel-eval.mjs`, and fast-forward push to `Akilleez-QA/swg-web-client`. |
| `npm run flywheel:doctor` | `node tools/flywheel-doctor.mjs` | Read-only | Run 7 health checks (`node`, `origin`, `fork`, `ownFiles`, `forbiddenTokens`, `trackedFiles`, `syntax` covering `tools/*.mjs`, `lib/*.js`, `public/native/*.mjs`, `public/*.js`, `server.js`, and `check.js`). |
| `npm run flywheel:summary` | `node tools/flywheel-summary.mjs` | Read-only | Print a Markdown table of recent flywheel runs, test-count delta, and `origin=no_push` status. |
| `npm run pins` | `node tools/generate-native-pins.mjs` | Writes sidecars | Generate and validate `indices.json` and `loose.json` matching `parsePins()` / `validateLoose()`. |
| `npm run native:diag` | `node tools/native-diag.mjs` | Read-only loopback | Probe `GET /native/status.json` and `GET /native/udp-stats.json` with strict loopback URL checks. |
| `npm run native:bench` | `node tools/native-bench.mjs` | Synthetic loopback | Micro-benchmark status, UDP stats, and `512 KiB` archive range reads (reference baseline: `246.120 MB/s`, `1.353 ms` p50). |
| `npm run native:modules` | `node tools/native-modules-check.mjs --strict` | Read-only | Audit all `15` `public/native/*.mjs` modules, `OWN` routes, ESM imports, Node-only bans, and `validateGraphV3()` / `validateGraphV4()`. |
| `npm run native:graph` | `node tools/native-render-graph-summary.mjs --check` | Read-only | Summarize `public/native/render-graph-v4.mjs` and fail unless `validateGraphV4()` passes with `0` errors and `0` warnings. |
| `npm run native:summary` | `node tools/native-repo-summary.mjs --check` | Read-only | Report counts across `public/native/*.mjs`, `test/*.test.js`, `docs/*.md`, `tools/*.mjs`, mirror pairs, and `OWN` routes. |

Additional standalone and library utilities in `tools/` (14 non-aliased scripts; see
[TOOLS-CLI-REFERENCE.md](TOOLS-CLI-REFERENCE.md) for all 26 `tools/*.mjs` scripts, flags, and exit codes):

- `tools/activity-graphic.mjs`, `tools/flywheel-activity.mjs` — commit-activity report and SVG infographic helpers.
- `tools/check-hd-stock-overlap.mjs` — read-only TRE5 gate ensuring HD packs contain zero unchanged stock SWG files.
- `tools/check-native-presentation.mjs`, `tools/check-native-refresh.mjs`, `tools/check-native-viewport.mjs` — headless Chromium checks for presentation, refresh, and 4K layout scaling.
- `tools/check-release-artwork.mjs`, `tools/export-native-artwork.mjs`, `tools/index-release-artwork.mjs`, `tools/native-artwork.mjs`, `tools/stage-release-artwork.mjs` — release artwork indexing, verification, export, and staging helpers.
- `tools/flywheel-remotes.mjs` — shared remote push-URL safety gate imported by the evaluator and doctor.
- `tools/native-browser.mjs`, `tools/native-environment-fixture.mjs` — browser harness and synthetic environment fixture helpers.

---

## Contributor checklist

1. Keep `origin` locked to `no_push` and verify with `npm run flywheel:doctor`.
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
5. Run `npm run flywheel` (or `npm test` + `npm run native:modules` + `npm run native:graph`)
   before publishing changes.

### Optional native terrain profile

Open `/native/#graphics` in a fresh tab or reload that link. The chooser runs before
the native client takes focus. Select **Installed settings** or press Escape to
keep the normal launch. Either HD profile applies to one launch. Going
directly to `/native/` skips the chooser and the optional probe entirely.

The gateway checks the selected HD catalog for a mounted HD archive and the
standard Memory64 build for the 17 setting names and terrain shader markers.
It reads at most the final 4 MiB on request. This is a conservative compatibility
check. A differently laid out build may leave the button disabled. The
`/native/terrain.cfg` response is a generated preset tied to the current boot ID.
The page verifies its in-memory contents after mounting the user profile and
passes `@hd_environment.cfg` last. The profile sets terrain blending, normals,
material filtering, sky fill, fog and a 16× anisotropy request. Actual filtering
depends on the device. Native saved preferences may override individual controls.

**HD materials & lighting** extends the same terrain settings with 23 optional
switches for surface response, foliage, masonry, windows and lamps. A compatible
build must contain the setting names and the matching material shader. The
launcher requests `/native/materials.cfg` only when that profile is selected.
It checks the terrain prefix and the full switch list before startup. Changed
or incomplete settings stop the launch. Reload to check the build again.
Values outside the preset, including a custom `farAnisotropicLighting`, carry
through. Presence of shader code alone cannot verify the result on screen.

Historical Preservation never requests either preset. Neither mode restores a
saved file over the reserved name. The launch leaves `nextgen.cfg`, camera,
bloom, post-processing and display resolution untouched (in HD, saved `.uis`/`.cht` layouts are carried to the start size via `carryLayouts()`, and HD draws at the window's real pixels up to the installed size with a matching interface factor; explicit `?render=WxH` wins).

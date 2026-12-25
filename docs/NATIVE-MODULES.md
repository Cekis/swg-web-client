# Native browser modules (`public/native/`)

Every browser-safe ES module under `public/native/` is zero-dependency and safe to import in both modern browsers and Node.js (`>=24`) without DOM, WebGL, or Node built-in APIs.

The gateway registers these modules in the `OWN` map of `lib/native-app.js` and serves them under the `native-`-prefixed route `/native/native-<file>` with `Content-Type: text/javascript`. Requests follow the `/native/` security model documented in `docs/NATIVE.md` (loopback-only `GET`, strict `Host`/`Origin`/`Sec-Fetch-Site` checks, and COOP/COEP/CORP/CSP isolation headers). `OWN` entries take precedence over files inside `SWG_NATIVE_APP`, preventing app directories from shadowing gateway modules. Unprefixed paths such as `/native/audio-zones.mjs` return `404`.

> **Note:** Several standalone helper files carry older header comments naming unprefixed `/native/<file>` URLs. Always import them from the `native-`-prefixed routes listed below, which are the authoritative routes registered in `lib/native-app.js`.

## Overview

| Source file | Route | Role | Wiring | Primary tests |
|---|---|---|---|---|
| `public/native/boot.mjs` | `/native/native-boot.mjs` | Page boot, config/launch checks, profile mount, archive binding, boot telemetry | Loaded by `public/native/index.html` | `test/native-app.test.js`, `test/native-boot-telemetry.test.js`, `test/native-launch.test.js` |
| `public/native/haptics.mjs` | `/native/native-haptics.mjs` | Web Gamepad dual-rumble bridge (`Module.SWGHAPTICS`) | Imported by `boot.mjs` before `callMain()` | `test/native-haptics.test.js`, `test/native-haptics-bridge.test.js` |
| `public/native/hd-files.mjs` | `/native/native-hd-files.mjs` | HD files on demand | Dynamically imported by `boot.mjs` after archive bind when the manifest lists `hd` packs | `test/hd-files-page.test.js` |
| `public/native/opfs-import.mjs` | `/native/native-opfs-import.mjs` | Resumable local archive copies | Dynamically imported by `boot.mjs` after archive bind when `?opfs=1\|import\|fit` is set, OPFS exports exist, and a catalog file has `sha256` | `test/native-pins-to-boot-e2e.test.js` |
| `public/native/screenshots.mjs` | `/native/native-screenshots.mjs` | Detached download exporter for `/swg/screenshots/*` via `Module.SWGUSERFS` | Dynamically imported by `boot.mjs` (with `revokeDelayMs: 60_000`); attached when `SWGUSERFS.attach` exists | `test/native-screenshots.test.js` |
| `public/native/audio-zones.mjs` | `/native/native-audio-zones.mjs` | OpenAL EFX → WebAudio parameter mapper & footstep surface resolver | Standalone helper | `test/native-audio-zones.test.js`, `test/native-audio-zones-route.test.js` |
| `public/native/stock.mjs` | `/native/native-stock.mjs` | Shared Historical settings policy (`stockLines`, `filterStockConfig`, `mapStockRestore`) | Imported by `lib/native-historical.js` and `public/native/boot.mjs` (when `mapRestoredFile` exists) | `test/native-profile-reserved.test.js`, `test/native-stock-mjs-contract.test.js` |
| `public/native/pbr-profile.mjs` | `/native/native-pbr-profile.mjs` | `pbr_materials.json` validator and material profile resolver | Standalone helper | `test/native-pbr-profile.test.js`, `test/native-pbr-profile-route.test.js` |
| `public/native/perf.mjs` | `/native/native-perf.mjs` | Frame recorder for normal play (`?perf=1`) | Dynamically imported by `boot.mjs` only with `?perf=1` | `test/perf-rec-frame-recorder.test.js`, `test/native-app.test.js` |
| `public/native/render-graph-slots.mjs` | `/native/native-render-graph-slots.mjs` | WebGL2 render-graph texture-unit, UBO, and pass-DAG registry/validator (schema `2.0.0`) | Standalone helper | `test/native-render-graph-slots.test.js`, `test/native-render-graph-slots-route.test.js` |
| `public/native/render-graph-v3.mjs` | `/native/native-render-graph-v3.mjs` | WebGL2 render-graph v3 registry, VRAM budget tables, and DAG validator (schema `3.0.0`) | Standalone helper | `test/native-render-graph-v3.test.js`, `test/native-render-graph-v3-route.test.js` |
| `public/native/render-graph-v4.mjs` | `/native/native-render-graph-v4.mjs` | WebGL2 render-graph v4 registry, VRAM budget tables, and DAG validator (schema `4.0.0`) | Standalone helper | `test/native-render-graph-v4.test.js`, `test/native-render-graph-v4-route.test.js` |
| `public/native/frustum-hiz-cull.mjs` | `/native/native-frustum-hiz-cull.mjs` | Float64 WebGL2 frustum culling, conservative Hi-Z pyramid, and 64-bit `BigInt` sort keys | Standalone helper | `test/native-frustum-hiz-cull.test.js`, `test/native-frustum-hiz-route.test.js` |
| `public/native/profile-import.mjs` | `/native/native-profile-import.mjs` | Zero-import read-only `/swg` profile importer | Standalone helper | `test/w7-files-07-profile-import.test.js`, `test/w8-fuzz-files-07-19.test.js` |
| `public/native/user-files.mjs` | `/native/native-user-files.mjs` | Zero-import `Module.SWGUSERFS` (`/swg`) helper and ARIA DOM view | Standalone helper | `test/w7-files-19-user-files.test.js`, `test/w8-fuzz-files-07-19.test.js` |

Companion static assets in `public/native/`:

- `public/native/index.html` — served at `/native/` (`text/html; charset=utf-8`), loads `/native/native.css` and `/native/native-boot.mjs`.
- `public/native/native.css` — served at `/native/native.css` (`text/css`).

`test/native-own-assets.test.js` dynamically parses `OWN` from `lib/native-app.js` and verifies response bytes, MIME types, isolation headers, and shadowing protection for every registered asset.

---

## Module reference

### `public/native/boot.mjs` — `/native/native-boot.mjs`

Orchestrates the native WebAssembly client startup sequence: verifies `crossOriginIsolated`, validates `/native/config.json` and `/native/archive/manifest`, instantiates the Emscripten module for the active display contract (`canvas` or `draw`), writes loose cfgs into `/swg`, attaches persistent profile storage (`SWGUSERFS` and/or `IDBFS`), wires haptics and screenshot export, binds and seals the archive catalog (supporting both 32-bit and `bigint` Memory64 pointers), records stage timings on `globalThis.__swgBootTelemetry`, and invokes `callMain()`. HD launches draw at the stage CSS size x `devicePixelRatio`, at most the installed size (`renderSize()`); below the installed size a page-written `@display_fit.cfg` sets `[ClientGraphics] screenWidth/screenHeight` and a `[ClientUserInterface] uiScalingFactor` in proportion to the height, never below 1.0 from 768 rows up (below that the layout stays 768 units tall). `?render=WxH` picks a size; `?render=install` keeps the installed size. The engine resets saved window layouts whenever the stored screen size differs (CuiSettings `load_form_0006`). Saved layouts (`profiles/**/*.uis|.cht`) are brought to the start size (`carryLayouts()`): one kept copy per size group (`<file>.<W>x<H>.fit`, sizes within 15% share one) plus a one-time `<file>.pre-fit.bak`, carried over in interface units when a size is new. Historical keeps its `options.cfg` size.

- **Exports (14):**
  - Functions: `artworkNotice`, `attachUserProfile`, `bindArchives`, `boot`, `checkLaunch`, `createBootTelemetry`, `displayFitCfg`, `displayOptions`, `hasArchiveExports`, `launchText`, `renderSize`, `sameLaunch`, `savedLayoutSize`, `screenSnapshot`
- **Notes:** Auto-runs `boot()` when loaded in a document containing `#status`; safe to import in Node tests without a DOM. `bindArchives()` validates archive names, opaque 32-hex IDs, byte bounds, optional loose HD resources, and seals the catalog once per module. `artworkNotice()` formats allow-listed `X-SWG-Artwork` / `X-SWG-Artwork-Count` and `X-SWG-HD-Models` (`modelsNotice()`) status strings without reflecting untrusted header values. When `config.archives` is falsy (`indices.json` missing), `boot()` refuses to start with a plain-language error before hiding `#status` (stub tests opt out via `globalThis.SWG_TEST_BOOT_WITHOUT_ARCHIVES = true`). `readProfileBytes()` (internal) enforces a streaming `1024`-byte ceiling on `/native/terrain.cfg` and `/native/materials.cfg` responses (`Content-Length` and streamed chunks). `createBootTelemetry()` records only allow-listed enum values, booleans, counts, and millisecond stage durations. `screenSnapshot()` returns a frozen, detached snapshot of own data-property display counters (`active`, `displayMs`, `id`, `shown`, `failed`, `width`, `height`) and `boot()` exposes it via non-enumerable, read-only `globalThis.__swgScreenSnapshot` (using a `WeakRef` and monotonic epoch guard) only for `present === 'draw'` launches. On mount/sync failure or detach, `attachUserProfile()` performs full IDBFS rollback (unlink `/profile`, unmount, rmdir), detaches screenshots, and calls `stopUserFs()` on `/swg`; `setNativeStatus()` toggles `role="alert"` on error vs `role="status"` otherwise; and `confirmSelection()` re-checks `/native/config.json` with the `X-SWG-Boot` header before proceeding.
- **Tests:** `test/hd-model-packs.test.js`, `test/native-app.test.js`, `test/native-adapter.test.js`, `test/native-audioworklet-headers.test.js`, `test/native-boot-errors.test.js`, `test/native-boot-race.test.js`, `test/native-boot-telemetry.test.js`, `test/native-full-boot-smoke.test.js`, `test/native-haptics.test.js`, `test/native-historical.test.js`, `test/native-launch.test.js`, `test/native-memory64.test.js`, `test/native-pins.test.js`, `test/native-pins-to-boot-e2e.test.js`, `test/native-profile-lifecycle.test.js`, `test/native-route-security.test.js`, `test/native-screen-stats.test.js`, `test/native-v29-boundary.test.js`, `test/native-v29-preview-cfg.test.js`, `test/native-viewport.test.js`, `test/flywheel-doctor.test.js`, `test/flywheel-tools-cli.test.js`

### `public/native/haptics.mjs` — `/native/native-haptics.mjs`

Web Gamepad `dual-rumble` controller attached to `Module.SWGHAPTICS` (`{ rumble, stopAll, isSupported }`) before `callMain()`. Supports both options-object calls and positional `rumble(index, weakMagnitude, strongMagnitude, durationMs)` calls, clamps magnitudes to `[0, 1]` and duration to `[0, MAX_HAPTIC_DURATION_MS]`, tracks active pads for cleanup on exit/`pagehide`, and degrades cleanly when the Gamepad API is absent.

- **Exports (2):**
  - Constants: `MAX_HAPTIC_DURATION_MS` (`5000`)
  - Functions: `createHapticsController`
- **Tests:** `test/native-haptics.test.js`, `test/native-haptics-bridge.test.js`, `test/native-audioworklet-headers.test.js`, `test/flywheel-doctor.test.js`

### `public/native/hd-files.mjs` — `/native/native-hd-files.mjs`

- **Exports (2):** `bindHdFiles`, `runHdFiles`
- `bindHdFiles(m, rows)` — registers the HD packs of the manifest with the client; returns `null` when the build has no HD support.
- `runHdFiles(m, bound, options?)` — every 250 ms sends the files the client asked for to `/native/hd/files` and marks finished ones. A mark is never taken back while the client runs.
- **Tests:** `test/hd-files-page.test.js`

### `public/native/opfs-import.mjs` — `/native/native-opfs-import.mjs`

The default continues to read from the selected local installation through the Range adapter.
A build with the pinned OPFS reader and a catalog with [whole-file digests](ARCHITECTURE-64BIT.md#security-isolation-contract)
can opt in to a second copy in browser storage. Open `/native/?opfs=import` and confirm the
storage estimate to copy the selected edition. Each file resumes from its partial length.
The worker reads back the entire copy and checks its digest before publishing it under
`swg-archives/v1-<digest>`. Cancel or reload to play without starting a new import.
If browser storage is limited, open `/native/?opfs=fit` and confirm the estimate. This tries
archives in catalog order. When a file exceeds the space available, the worker continues
to smaller files and existing copies. It checks each completed file before enabling its
original mount slot. A partial copy stays available for a later retry. An integrity failure
or change of installation cancels the import for this launch.

Use `/native/?opfs=1` to open previously verified copies without copying or rescanning.
Missing and evicted files still use local Range reads. A new digest requires a new import.
Origin storage can retain older copies until cleared. Clearing site data also removes saved
browser preferences. This feature never writes into the installed game directory.

- **Exports (2):**
  - Functions: `attachArchiveCache`, `importArchives`
- **Tests:** `test/native-pins-to-boot-e2e.test.js`

### `public/native/screenshots.mjs` — `/native/native-screenshots.mjs`

Watches `Module.SWGUSERFS.onFileWritten` for safe image writes under `/swg/screenshots/<safe>.{tga,bmp,jpg,jpeg}`, maintains a bounded metadata ring (`maxHistory` default `32`), copies bytes out of Emscripten heap/`SharedArrayBuffer` views before constructing a `Blob`, and triggers a detached `<a download>` click without inserting overlays over `#canvas`; also supports single-argument `onFileWritten(path)` callbacks by reading matching files via `userFs.readFile()`.

- **Exports (5):**
  - Constants: `SCREENSHOT_MIME_TYPES`
  - Functions: `createScreenshotExporter`, `isScreenshotPath`, `sanitizeDownloadName`, `screenshotMimeType`
- **Tests:** `test/native-screenshots.test.js`, `test/native-audioworklet-headers.test.js`, `test/native-full-boot-smoke.test.js`, `test/native-route-security.test.js`, `test/flywheel-doctor.test.js`

### `public/native/audio-zones.mjs` — `/native/native-audio-zones.mjs`

Maps OpenAL EFX reverb preset fields to WebAudio `ConvolverNode` wet/early/dry/lowpass parameters and resolves footstep surface classes and sample parameters from `footstep_surface_map.json`. Clamps derived wet/early/dry gains into `[0, 1]` to prevent bus clipping, applies `FOOTSTEP_BUS_HEADROOM = 0.8` scaling so jittered high-gain surfaces remain below `1.0`, and evaluates `match_priority` (prefix then token, honoring `exclude_substrings`) before falling back to global `prefix_lookup`.

- **Exports (6):**
  - Constants: `DEFAULT_PRESET_GAIN` (`0.32`), `DEFAULT_WET_BUS_CAP` (`1.0`), `FOOTSTEP_BUS_HEADROOM` (`0.8`)
  - Functions: `createFootstepResolver`, `mapEfxToWebAudio`, `normalizeTextureBasename`
- **Tests:** `test/native-audio-zones.test.js`, `test/native-audio-zones-route.test.js`, `test/flywheel-doctor.test.js`

### `public/native/stock.mjs` — `/native/native-stock.mjs`

Historical applies the same configuration filter to its initial files and saved preferences. The browser supplies `mapStockRestore` to adapters that support `mapRestoredFile`. Compatible adapters filter the launch copy in memory and preserve the saved bytes. HD continues to restore its own settings. A client built with an older adapter must be relinked for saved-file filtering.

- **Exports (3):**
  - Functions: `filterStockConfig`, `mapStockRestore`, `stockLines`
- **Notes:** Strips repeated leading UTF-16/UTF-8 BOM sequences, rejects unsafe absolute/`..` path tokens across multi-value and quoted assignments (including BOM bytes on `//` slash lines), and normalizes backslashes and leading `./` or `/` prefixes in `mapStockRestore()`.
- **Tests:** `test/f5-528-native-stock-and-visual-tools.test.js`, `test/native-stock-mjs-contract.test.js` *(indirectly via `lib/native-historical.js` and `boot.mjs`: `test/native-profile-reserved.test.js`, `test/native-historical-edge.test.js`)*

### `public/native/perf.mjs` — `/native/native-perf.mjs`

Frame recorder for normal play. Off by default; `boot.mjs` imports it only when the page URL has `?perf=1`. Once a second it records frames shown, median / 99th percentile / longest frame, game-thread time (when the engine exports `swg_perf_block`), frames over 33 and 100 ms, tab visibility, memory and a coarse activity mark (loading/standing/walking, town or open country, planet). Once per session it records the browser and major version, the renderer string (from a throwaway 1x1 context), canvas and screen size, device pixel ratio, picture options and JSPI. Records go only to `POST /native/perf` on the gateway that served the page, which writes them to `runtime/perf/`. A page not on a loopback host keeps them for download instead.

- **Exports (13):** `PERF_BLOCK`, `PERF_PARTS`, `browserVersion`, `createFrameRecorder`, `frameStats`, `graphicsOff`, `localSink`, `mountSummary`, `perfBlock`, `perfParts`, `pictureOptions`, `rendererString`, `summaryText`.
- **Engine block (`swg_perf_block`, version 1):** u32 magic `SWPF`, u32 version, u32 cap (power of two, 64..65536), u32 frame count (atomic), u32 flags (1 loading, 2 moving, 4 town, 8 direct present, 16 valid: the engine's state writer has run, 32 area: the town bit is meaningful), f32 clock ratio at offset 20 (game-clock seconds per real second; 0 not measured yet, -1 no clock), 24 bytes planet name at offset 24, then three `cap` f32 rings from offset 48: frame ms (present start to present start), game-thread ms (previous present end to this present start) and present ms (inside present, including a direct-present yield). Newer engines add an f32 ground speed in m/s right after the rings (-1 unknown); position is never stored. Without the valid bit the page reports activity `unknown`; with it, `loading`, `standing`, `walking`, or `running` at 3 m/s and above.
- **Frame split (optional, `SWPP` v1, 8 bytes after the speed field):** per-part frame time and counters (draws, loads, uploads and so on) plus a ring of slow frames (over 33 ms) with their full split. The page turns the engine timers on by writing `request = 1` when the recorder starts, and back to 0 when it stops; without that the engine measures nothing. Records gain `parts` (mean ms per frame) and `counts` per second, plus `slow` records (each slow frame's split; extra frames past 63 per read are counted in `missed`). Exports grow by `PERF_PARTS` and `perfParts`.
- **Tests:** `test/perf-rec-frame-recorder.test.js`, `test/native-app.test.js`.

### `public/native/pbr-profile.mjs` — `/native/native-pbr-profile.mjs`

Validates and resolves `pbr_materials.json` material profiles for runtime safety. Clamps roughness strictly to `[0.045, 1.0]` (never the legacy `[0.32, 0.90]` range), routes `F0_from_albedo=true` conductors through the metallic Fresnel path instead of the dielectric `0.16` `F0` scale cap, honors `alphaCutout` independently of `blendModeHint`, prioritizes explicit shader `c7.w` foliage markers (`-37.0` leaf, `-38.0` canopy) over stem regexes/substrings, and clamps all derived scalars after tag and pixel-program modifiers.

- **Exports (17):**
  - Constants: `CHAR_CLASS_IDS`, `E510_SPEC_F0_SCALE` (`0.16`), `EMISSIVE_SCALE_MAX` (`10.0`), `FAMILY_TO_CHAR_CLASS`, `OVERRIDE_CHAR_CLASS_OVERRIDES`, `PBR_ROUGHNESS_MAX` (`1.0`), `PBR_ROUGHNESS_MIN` (`0.045`), `SWG_CANOPY_MARKER` (`-38.0`), `SWG_LEAF_MARKER` (`-37.0`), `VALID_BLEND_MODES`
  - Functions: `clampRoughness`, `computeEffectiveF0`, `createPbrProfileResolver`, `matchShaderFoliageMarker`, `normalizeTextureStem`, `resolveAlphaState`, `validateSidecar`
- **Tests:** `test/native-pbr-profile.test.js`, `test/native-pbr-profile-route.test.js`

### `public/native/render-graph-slots.mjs` — `/native/native-render-graph-slots.mjs`

Frozen WebGL2 render-graph slot contract and binding validator (schema `2.0.0`): 16 guaranteed texture-image units (`0..7` pass-local, `8..15` global bus with unit `10` dedicated to `samplerCube`), 19 reserved `std140` UBO bindings (`0..18`, leaving `19..23` free within the WebGL2 minimum of 24), and the 16-pass render-graph DAG (`P01_CSM_ShadowAtlas` through `P16_Tonemap_Grade_CAS`). `validatePassBindings()` checks range bounds, sampler-type conflicts, unit/UBO collisions, and block-name mismatches for DAG, explicit, and module-style binding specs.

- **Exports (12):**
  - Constants: `FREE_UBO_SLOTS`, `HARDWARE_LIMITS`, `MAX_TEXTURE_UNITS` (`16`), `MAX_UBO_BINDINGS` (`24`), `RENDER_GRAPH_PASSES`, `RENDER_GRAPH_SCHEMA_VERSION` (`'2.0.0'`), `RESERVED_UBO_RANGE`, `TEXTURE_UNITS`, `TEXTURE_UNIT_BY_RESOURCE`, `UBO_BINDINGS`, `UBO_BINDING_BY_NAME`
  - Functions: `validatePassBindings`
- **Tests:** `test/native-render-graph-slots.test.js`, `test/native-render-graph-slots-route.test.js`

### `public/native/render-graph-v3.mjs` — `/native/native-render-graph-v3.mjs`

Frozen WebGL2 Render Graph v3 registry, VRAM budget tables, and DAG validator (schema `3.0.0`, superseding schema `2.0.0` for the 19-module shader pack): 16 guaranteed texture-image units (`0..15`), 36 `std140` UBO entries across slots `0..23` (`0..18` dedicated, `19` reserved for `IblShBlock` / `256 B`, `20..23` stage-disjoint; 35 active = `7,760 B`), a 23-pass acyclic DAG (`P01_CSM_ShadowAtlas` through `P23_Bloom_AE_Tonemap_CAS`), and 29-target VRAM budgets for `1080p`, `1440p`, and `4k`. `validateGraphV3()` checks hardware limits, texture-unit bounds/collisions/sampler types, UBO limits/layout/size/stage-disjoint ownership/slot `19` reservation, DAG acyclicity and ordering (Kahn topological sort), and VRAM tier sums across camelCase, raw snake_case, or bare pass-array inputs.

- **Exports (26):**
  - Constants: `DEDICATED_UBO_SLOTS`, `HARDWARE_LIMITS_V3`, `MAX_TEXTURE_UNITS` (`16`), `MAX_UBO_BINDINGS` (`24`), `MODULE_IDS_V3`, `RENDER_GRAPH_V3`, `RENDER_GRAPH_V3_PASSES`, `RENDER_GRAPH_V3_PASS_BY_ID`, `RENDER_GRAPH_V3_SCHEMA_VERSION` (`"3.0.0"`), `RENDER_GRAPH_V3_SOURCE_SHA256`, `RENDER_GRAPH_V3_SUPERSEDES`, `RENDER_GRAPH_V3_TARGET_API` (`"WebGL2 / GLSL ES 3.00"`), `RENDER_GRAPH_V3_WORKER`, `RESERVED_IN_PROGRESS_MODULES_V3`, `RESERVED_UBO_SLOTS`, `STAGE_DISJOINT_UBO_SLOTS`, `TEXTURE_UNITS_V3`, `TEXTURE_UNIT_V3_BY_RESOURCE`, `UBO_BINDINGS_V3`, `UBO_BINDINGS_V3_BY_SLOT`, `UBO_BINDING_V3_BY_NAME`, `VERIFICATION_TOTALS_V3`, `VRAM_BUDGETS_V3`, `VRAM_RESERVED_E5_54_V3`
  - Functions: `getVramBudgetV3`, `validateGraphV3`
- **Notes:** Preserves one non-fatal upstream `resource-alias` warning on `P06_Clouds_NightSky` unit `0` (`mat_slot_0_or_atmos_sky` vs canonical `mat_slot_0`); `validateGraphV3()` returns `ok: true` with `errors: []`.
- **Tests:** `test/native-render-graph-v3.test.js`, `test/native-render-graph-v3-route.test.js`

### `public/native/render-graph-v4.mjs` — `/native/native-render-graph-v4.mjs`

Frozen WebGL2 Render Graph v4 registry, VRAM budget tables, and DAG validator (schema `4.0.0`, superseding schema `3.0.0` for the 20-module shader pack): 16 guaranteed texture-image units (`0..15`), 36 active `std140` UBO entries across all 24 slots `0..23` (`0..18` dedicated v2, `19` dedicated active v4 for `IblShBlock` / `256 B`, `20..23` stage-disjoint; 36 active = `8,016 B`, 0 reserved), a 23-pass acyclic DAG (`P01_CSM_ShadowAtlas` through `P23_Bloom_AE_Tonemap_CAS`), and 32-target VRAM budgets for `1080p` (`299.40 MiB`), `1440p` (`448.06 MiB`), and `4k` (`872.80 MiB`). `validateGraphV4()` checks hardware limits, texture-unit bounds/collisions/sampler types, UBO limits/layout/size/stage-disjoint ownership, DAG acyclicity and ordering (Kahn topological sort), and VRAM tier sums (including optional v4 IBL/SH assets) across camelCase, raw snake_case, or bare pass-array inputs.

- **Exports (28):**
  - Constants: `DEDICATED_UBO_SLOTS`, `DEDICATED_UBO_SLOTS_V2`, `DEDICATED_UBO_SLOTS_V4`, `HARDWARE_LIMITS_V4`, `MAX_TEXTURE_UNITS` (`16`), `MAX_UBO_BINDINGS` (`24`), `MODULE_IDS_V4`, `RENDER_GRAPH_V4`, `RENDER_GRAPH_V4_PASSES`, `RENDER_GRAPH_V4_PASS_BY_ID`, `RENDER_GRAPH_V4_SCHEMA_VERSION` (`"4.0.0"`), `RENDER_GRAPH_V4_SOURCE_SHA256`, `RENDER_GRAPH_V4_SUPERSEDES`, `RENDER_GRAPH_V4_TARGET_API` (`"WebGL2 / GLSL ES 3.00"`), `RENDER_GRAPH_V4_WORKER`, `RESERVED_IN_PROGRESS_MODULES_V4`, `RESERVED_UBO_SLOTS`, `STAGE_DISJOINT_UBO_SLOTS`, `TEXTURE_UNITS_V4`, `TEXTURE_UNIT_V4_BY_RESOURCE`, `UBO_BINDINGS_V4`, `UBO_BINDINGS_V4_BY_SLOT`, `UBO_BINDING_V4_BY_NAME`, `VERIFICATION_TOTALS_V4`, `VRAM_BUDGETS_V4`, `VRAM_IBL_TIER_NOTES_E5_54_V4`
  - Functions: `getVramBudgetV4`, `validateGraphV4`
- **Notes:** Resolves the prior v3 `resource-alias` warning on `P06_Clouds_NightSky` unit `0` (canonical `mat_slot_0`); `validateGraphV4()` returns `ok: true` with `errors: []` and `warnings: []` (0 warnings).
- **Tests:** `test/native-render-graph-v4.test.js`, `test/native-render-graph-v4-route.test.js`

### `public/native/frustum-hiz-cull.mjs` — `/native/native-frustum-hiz-cull.mjs`

CPU/browser-safe Float64 geometry, culling, and draw-batch sorting module aligned with WebGL2 GLSL ES 3.00 clip space (column-major matrices, NDC Z in `[-1, 1]`). Provides Gribb-Hartmann 6-plane frustum extraction (with an explicit `ndcDepthMode` option), conservative sphere/AABB/point frustum tests, an odd/NPOT-safe conservative `HiZPyramid` (supporting standard and reversed-Z depth), distance and screen-space pixel-size culling, exact 64-bit unsigned `BigInt` sort keys (opaque front-to-back, transparent/additive/overlay back-to-front), and a unified `cullSceneBatch()` pipeline outputting `BigUint64Array` keys.

- **Exports (39):**
  - Constants: `BLEND_MODE`, `CULL_INSIDE`, `CULL_INTERSECT`, `CULL_OUTSIDE`, `PLANE_BOTTOM`, `PLANE_FAR`, `PLANE_LEFT`, `PLANE_NAMES`, `PLANE_NEAR`, `PLANE_RIGHT`, `PLANE_TOP`, `RENDER_PASS`
  - Classes: `HiZPyramid`
  - Functions: `cullSceneBatch`, `decodeSortKey`, `estimateSpherePixelDiameter`, `extractFrustumCorners`, `extractFrustumPlanes`, `isTransparentKey`, `makeSortKey`, `mat4Create`, `mat4Invert`, `mat4LookAtRH`, `mat4Multiply`, `mat4OrthoGL`, `mat4PerspectiveGL`, `packSortKeysBigUint64`, `planeSignedDistance`, `projectAabbToScreenRect`, `quantizeDepth24`, `sortDrawBatches`, `testAabbFrustum`, `testAabbHiZ`, `testDistanceCull`, `testPointFrustum`, `testSmallObjectCull`, `testSphereFrustum`, `testSphereHiZ`, `transformPoint4`
- **Tests:** `test/native-frustum-hiz-cull.test.js`, `test/native-frustum-hiz-route.test.js`

---

## Verification

Run the focused unit, route, and `OWN`-map asset tests without a browser or GPU:

```sh
node --test --test-isolation=none \
  test/native-own-assets.test.js \
  test/native-haptics.test.js \
  test/native-haptics-bridge.test.js \
  test/native-screenshots.test.js \
  test/native-audio-zones.test.js \
  test/native-audio-zones-route.test.js \
  test/native-pbr-profile.test.js \
  test/native-pbr-profile-route.test.js \
  test/native-render-graph-slots.test.js \
  test/native-render-graph-slots-route.test.js \
  test/native-render-graph-v3.test.js \
  test/native-render-graph-v3-route.test.js \
  test/native-render-graph-v4.test.js \
  test/native-render-graph-v4-route.test.js \
  test/native-frustum-hiz-cull.test.js \
  test/native-frustum-hiz-route.test.js
```

### `public/native/profile-import.mjs` — `/native/native-profile-import.mjs`

Zero-dependency, browser-pure read-only `/swg` profile importer with reserved-name blocking (including `display_fit.cfg`), pre-copy byte-budget checks, strict conflict-policy escalation guards, and sanitized error reporting.

- **Exports (16):**
  - Constants: `ALLOWED_MAIL_EXTENSIONS`, `ALLOWED_PROFILE_EXTENSIONS`, `ALLOWED_ROOT_FILES`, `CONFLICT_POLICIES`, `DEFAULT_CONFLICT_POLICY`, `DEFAULT_MAX_DEPTH`, `DEFAULT_MAX_FILES`, `DEFAULT_MAX_FILE_BYTES`, `DEFAULT_MAX_PATH_LENGTH`, `DEFAULT_MAX_TOTAL_BYTES`, `DEFAULT_MOUNT_POINT`, `FORBIDDEN_FILENAMES`
  - Functions: `applyProfileImport`, `copyToOwnedArrayBuffer`, `normalizeProfilePath`, `planProfileImport`
- **Tests:** `test/w7-files-07-profile-import.test.js`, `test/w8-fuzz-files-07-19.test.js`

### `public/native/user-files.mjs` — `/native/native-user-files.mjs`

Zero-dependency, browser-pure `Module.SWGUSERFS` (`/swg`) browsing, preview, safe download naming, and ARIA DOM view helper.

- **Exports (21):**
  - Constants: `DEFAULT_DOWNLOAD_MAX_BYTES`, `DEFAULT_PREVIEW_MAX_BYTES`, `DEFAULT_PREVIEW_MAX_CHARS`, `DEFAULT_REVOKE_DELAY_MS`, `USER_FILES_MOUNT`, `USER_FILE_CATEGORIES`, `USER_FILE_CATEGORY_LABELS`
  - Functions: `categorizeUserFile`, `createUserFilesView`, `downloadUserFile`, `downloadUserFileBytes`, `groupUserFiles`, `isSafeUserFilePath`, `listUserFiles`, `mimeTypeForUserFile`, `normalizeUserFilePath`, `previewUserFile`, `readUserFilePreview`, `sanitizeDownloadName`, `toAbsoluteUserFilePath`, `toSafeBytes`
- **Tests:** `test/w7-files-19-user-files.test.js`, `test/w8-fuzz-files-07-19.test.js`

For full gateway security, display contracts, and boot-sequence behavior, see `docs/NATIVE.md` and `lib/native-app.js`. For `/native/*` and `/udp` HTTP/WebSocket route contracts, headers, and status codes, see [NATIVE-HTTP-API.md](NATIVE-HTTP-API.md). For the overall 64-bit client topology, see [ARCHITECTURE-64BIT.md](ARCHITECTURE-64BIT.md).

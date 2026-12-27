# Classic browser modules

[Documentation](README.md) · [Architecture](ARCHITECTURE-64BIT.md) · [Performance guide](performance/README.md)

Classic starts with one browser module, `boot.mjs`. It loads the compiled
game, prepares the selected installation and connects browser services.
For setup and sign-in, see [running Classic](NATIVE.md).

## Find a module

Choose a task to jump to its section. Each module heading pairs the repository
path with the URL the browser must request.

The [gateway route map](../lib/native-app.js#L52-L67) registers 13 JavaScript
modules as `text/javascript` and one stylesheet as `text/css`. It reserves these URLs even
when the compiled app directory contains a file with the same name.
[The game page](../public/native/index.html) at `/native/` loads
`/native/native-boot.mjs` and `/native/native.css`.

| Source file | Gateway route | Task |
| --- | --- | --- |
| `public/native/boot.mjs` | `/native/native-boot.mjs` | [Page entry](#start-the-game) |
| `public/native/haptics.mjs` | `/native/native-haptics.mjs` | [Gamepad support](#start-the-game) |
| `public/native/screenshots.mjs` | `/native/native-screenshots.mjs` | [Saved screenshots](#start-the-game) |
| `public/native/perf.mjs` | `/native/native-perf.mjs` | [Diagnostics](#diagnose-a-slow-or-stalled-frame) |
| `public/native/profile-import.mjs` | `/native/native-profile-import.mjs` | [Profile import](#import-and-browse-profiles) |
| `public/native/user-files.mjs` | `/native/native-user-files.mjs` | [Saved files](#import-and-browse-profiles) |
| `public/native/opfs-import.mjs` | `/native/native-opfs-import.mjs` | [Optional archive cache](#cache-archives-in-the-browser) |
| `public/native/stock.mjs` | `/native/native-stock.mjs` | [Restricted settings](#check-the-shared-settings-filter) |
| `public/native/audio-zones.mjs` | `/native/native-audio-zones.mjs` | [Audio parameters](#inspect-standalone-calculations) |
| `public/native/frustum-hiz-cull.mjs` | `/native/native-frustum-hiz-cull.mjs` | [Visibility math](#inspect-standalone-calculations) |
| `public/native/render-graph-slots.mjs` | `/native/native-render-graph-slots.mjs` | [Binding slots](#validate-graphics-data) |
| `public/native/render-graph-v3.mjs` | `/native/native-render-graph-v3.mjs` | [Graph v3](#validate-graphics-data) |
| `public/native/render-graph-v4.mjs` | `/native/native-render-graph-v4.mjs` | [Graph v4](#validate-graphics-data) |

The stylesheet is `public/native/native.css`. Each module section links to
its source and focused tests.

## Start the game

### `public/native/boot.mjs` — `/native/native-boot.mjs`

[Startup source](../public/native/boot.mjs#L1693) · Loaded by `public/native/index.html`

If the client stops before reaching the game, check these steps in order.

1. **Confirm the selection.** The page reads `/native/config.json` and checks
   the launch identifier, configuration names, server, profile and entry file.
   It checks the selection again before restoring files and before launching.
   A change of folder during startup can require a reload.
2. **Start the compiled client.** The page imports the configured loader,
   normally `SwgClient.mjs`. The loader and `SwgClient.wasm` come from the
   [Classic build](../native/README.md). The table above covers the gateway's
   own files.
3. **Restore the profile.** The browser mounts persistent user files at
   `/swg` when `SWGUSERFS` and the profile namespace are available. It reads
   startup configuration from the current installation. When `IDBFS` is
   available, `/profile` holds registry data backed by IndexedDB.
4. **Register game data.** [Archive binding](../public/native/boot.mjs#L34-L96)
   validates the catalog and registers each entry once. The game reads bytes
   as needed. Startup stops if the sealed count differs from the registration
   count.
5. **Enter the game.** After the last selection check, the page calls
   `callMain()`. A successful handoff does not establish world entry.

<details>
<summary>Catalog limits and identifiers</summary>

| Field | Accepted input |
| --- | --- |
| Archives | 1 to 512 distinct `.tre` or `.toc` entries, 36 to 2,147,483,647 bytes each |
| Archive priority | Integer from 0 to 99 for a direct mount, or `null` for an entry without a direct mount |
| Optional loose files | 1 to 3,584 entries when supplied, each 1 to 2,147,483,647 bytes with a name shorter than 260 characters |
| Root lighting file | Only `defaultLights.iff`, exactly 24 bytes |
| File ID | 32 lowercase hexadecimal digits, unique across both lists |
| Classic profile namespace | `swg-v1-source-` followed by 12 lowercase hexadecimal digits |

The reported `archiveCount` includes registered loose files. See the
[HTTP API](NATIVE-HTTP-API.md) for the manifest and range requests.

</details>

- **Tests:** [launch and archive binding](../test/native-full-boot-smoke.test.js) · [selection changes](../test/native-boot-race.test.js) · [profile storage](../test/native-profile-lifecycle.test.js) · [display counters](../test/native-screen-stats.test.js)

<details>
<summary>Exported names and source size</summary>

- **Exports (10):**
  - Functions and objects · `attachUserProfile`, `bindArchives`, `boot`, `checkLaunch`,
    `createBootTelemetry`, `displayOptions`, `hasArchiveExports`, `launchText`, `sameLaunch`,
    `screenSnapshot`
- **Source size** · 106,168 bytes

</details>

### `public/native/haptics.mjs` — `/native/native-haptics.mjs`

[Controller source](../public/native/haptics.mjs) · Connected before `callMain()`

The page binds `Module.SWGHAPTICS` when the controller loads. Use
`isSupported()` before requesting a `dual-rumble` effect.
`rumble(index, weakMagnitude, strongMagnitude, durationMs)` also accepts an
options object. Valid indices run from 0 to 63. The controller clamps each
motor to 0–1 and duration to 0–5,000 ms. An unsupported controller leaves
play available without vibration.

- **Exports (2):** `MAX_HAPTIC_DURATION_MS`, `createHapticsController`
- **Source size** · 11,167 bytes
- **Tests:** [controller](../test/native-haptics.test.js) · [game bridge](../test/native-haptics-bridge.test.js)

### `public/native/screenshots.mjs` — `/native/native-screenshots.mjs`

[Screenshot source](../public/native/screenshots.mjs) · Requires persistent user storage

The exporter listens for completed writes in `/swg/screenshots/`. It accepts
direct child files with safe names ending in `.tga`, `.bmp`, `.jpg` or
`.jpeg`. The default file limit is 64 MiB. The page waits 60 seconds before
revoking the temporary download URL. If the browser blocks a download, check
[saved files](#import-and-browse-profiles) before taking another picture.

- **Exports (5):** `SCREENSHOT_MIME_TYPES`, `createScreenshotExporter`, `isScreenshotPath`, `sanitizeDownloadName`, `screenshotMimeType`
- **Source size** · 11,835 bytes
- **Tests:** [export](../test/native-screenshots.test.js) · [limits](../test/native-screenshots-edge.test.js)

## Diagnose a slow or stalled frame

### `public/native/perf.mjs` — `/native/native-perf.mjs`

[Recorder source](../public/native/perf.mjs) · Recording is off by default

The page [preloads this module](../public/native/boot.mjs#L1743) so it can
explain a graphics failure even if the gateway stops. Only
`/native/?perf=1` [starts recording](../public/native/boot.mjs#L1513-L1540).

- **Startup delay.** Inspect `globalThis.__swgBootTelemetry` for stage
  durations, file counts and profile mode. The [seven timers](../public/native/boot.mjs#L511-L520)
  separate configuration, catalog, loader and module initialization from
  reading settings, restoring a profile and registering archives.
- **Frozen image.** Read `globalThis.__swgScreenSnapshot?.()` twice a few
  seconds apart. Compare `shown` and `failed` only when `id` matches.
  A missing reader or a null result means there is no usable sample.
- **Uneven motion.** Check the recorder's `src` field. `engine` uses the
  game's frame data. The fallback `page` measures browser animation callbacks.
  Neither measures GPU execution time.

On loopback, the recorder posts batches to `/native/perf`. The gateway writes
to `runtime/perf/` by default. Other hosts keep records in the page for
download. See the [performance guide](performance/README.md) for comparison
methods.

<details>
<summary>Interpret frame statistics and the optional engine data</summary>

The recorder samples once a second. `frameStats` reports the median, 99th
percentile and maximum in milliseconds. `over33` counts values strictly
above 33.4 ms. `over100` counts values strictly above 100 ms.

[The version 1 engine block](../public/native/perf.mjs#L24-L53) has a 48-byte
header followed by three circular arrays of frame, game and presentation
times. Capacity must be a power of two from 64 through 65,536. Presentation
time can include waiting for refresh. The optional parts block adds timings
and counters for individual tasks.

</details>

- **Tests:** [frame recorder](../test/perf-rec-frame-recorder.test.js) · [startup timing](../test/native-boot-telemetry.test.js)

<details>
<summary>Exported names and source size</summary>

- **Exports (13):**
  - Functions and objects · `browserVersion`, `createFrameRecorder`, `frameStats`,
    `graphicsOff`, `localSink`, `mountSummary`, `perfBlock`, `perfParts`, `pictureOptions`,
    `rendererString`, `summaryText`
  - Constants and tables · `PERF_BLOCK`, `PERF_PARTS`
- **Source size** · 22,649 bytes

</details>

## Import and browse profiles

### `public/native/profile-import.mjs` — `/native/native-profile-import.mjs`

[Import source](../public/native/profile-import.mjs) · Open `/native/#files` before the game starts

1. Choose **Import profile folder**. The page builds a plan without changing
   the selected source files.
2. Review the count and size. **Import selected folder** writes accepted
   files to the browser profile. The page uses `skip-newer`, which protects
   existing files with newer or unknown timestamps.
3. Choose **Continue to game** after the import finishes.

The importer accepts supported files under `profiles/`, including `.uis`
layouts and `.cht` chat windows. At the root it accepts only
`local_machine_options.iff` and `local_machine_options.iff.bak`.

| Default limit | Value |
| --- | ---: |
| File count | 2,048 |
| Single file | 16 MiB |
| Total | 128 MiB |
| Path length | 512 characters |
| Path depth | 12 components |

- **Tests:** [import decisions](../test/w7-files-07-profile-import.test.js) · [file limits](../test/w8-fuzz-files-07-19.test.js)

<details>
<summary>Exported names and source size</summary>

- **Exports (16):**
  - Functions and objects · `applyProfileImport`, `copyToOwnedArrayBuffer`, `normalizeProfilePath`,
    `planProfileImport`
  - Constants and tables · `ALLOWED_MAIL_EXTENSIONS`, `ALLOWED_PROFILE_EXTENSIONS`,
    `ALLOWED_ROOT_FILES`, `CONFLICT_POLICIES`, `DEFAULT_CONFLICT_POLICY`, `DEFAULT_MAX_DEPTH`,
    `DEFAULT_MAX_FILES`, `DEFAULT_MAX_FILE_BYTES`, `DEFAULT_MAX_PATH_LENGTH`, `DEFAULT_MAX_TOTAL_BYTES`,
    `DEFAULT_MOUNT_POINT`, `FORBIDDEN_FILENAMES`
- **Source size** · 54,629 bytes

</details>

### `public/native/user-files.mjs` — `/native/native-user-files.mjs`

[File browser source](../public/native/user-files.mjs) · Shares the pre-launch files panel

Browse, preview and download saved files from the current `/swg` profile.
The view groups chat logs, crash logs, mail, notes, exports, screenshots
and other files. Text previews default to 64 KiB and 32,768 characters.
Downloads default to 64 MiB per file.

[The panel](../public/native/boot.mjs#L1072-L1107) disables both browsing and
import when persistent user storage is unavailable. If the list looks empty,
check the selected installation and browser address.

- **Tests:** [file view](../test/w7-files-19-user-files.test.js) · [path handling](../test/w8-fuzz-files-07-19.test.js)

<details>
<summary>Exported names and source size</summary>

- **Exports (21):**
  - Functions and objects · `categorizeUserFile`, `createUserFilesView`, `downloadUserFile`,
    `downloadUserFileBytes`, `groupUserFiles`, `isSafeUserFilePath`, `listUserFiles`,
    `mimeTypeForUserFile`, `normalizeUserFilePath`, `previewUserFile`, `readUserFilePreview`,
    `sanitizeDownloadName`, `toAbsoluteUserFilePath`, `toSafeBytes`
  - Constants and tables · `DEFAULT_DOWNLOAD_MAX_BYTES`, `DEFAULT_PREVIEW_MAX_BYTES`,
    `DEFAULT_PREVIEW_MAX_CHARS`, `DEFAULT_REVOKE_DELAY_MS`, `USER_FILES_MOUNT`, `USER_FILE_CATEGORIES`,
    `USER_FILE_CATEGORY_LABELS`
- **Source size** · 38,335 bytes

</details>

## Cache archives in the browser

### `public/native/opfs-import.mjs` — `/native/native-opfs-import.mjs`

[Cache source](../public/native/opfs-import.mjs) · Optional browser storage

Classic normally reads byte ranges from the selected installation. The
[cache check](../public/native/boot.mjs#L2098-L2128) also requires the
browser's origin-private file system (OPFS), the compiled reader exports
and archive entries with [whole-file digests](ARCHITECTURE-64BIT.md#security-isolation-contract).

| Game page | What happens |
| --- | --- |
| `/native/?opfs=import` | Ask before copying eligible archives and resume partial copies. |
| `/native/?opfs=fit` | Ask before copying. Skip files that exceed the available quota or are locked, then try later entries. |
| `/native/?opfs=1` | Use existing verified copies without starting an import. |

The worker reads ranges of up to 512 KiB and verifies each completed file
before publishing it under `swg-archives/`. A digest mismatch stops the
import. Canceling the prompt leaves installed files available. Missing or
evicted copies fall back to the installation.

Copying archives consumes browser storage. Clearing site data can also
remove your saved profile.

- **Exports (2):** `attachArchiveCache`, `importArchives`
- **Source size** · 24,216 bytes
- **Tests:** [archive setup](../test/native-pins-to-boot-e2e.test.js) · [worker locking](../test/w9-opfs-worker-locks.test.js)

## Check the shared settings filter

### `public/native/stock.mjs` — `/native/native-stock.mjs`

[Settings filter](../public/native/stock.mjs) · Conditional restore helper

This module filters startup settings for callers that request restricted
configuration. It removes unsafe paths and archive search directives.
`mapStockRestore` applies the filter to recognized startup files and passes
other files through.

[The Classic gateway](../server.js#L994) follows the player's installation.
For a patch that fails to load, start with [local archive discovery](../lib/player-archives.js)
and the selected folder's `client.cfg`. The restricted filter does not set
the normal list of server patches.

- **Exports (3):** `filterStockConfig`, `mapStockRestore`, `stockLines`
- **Source size** · 19,111 bytes
- **Tests:** [settings policy](../test/native-stock-mjs-contract.test.js) · [configuration parsing](../test/f5-528-native-stock-and-visual-tools.test.js)

## Inspect standalone calculations

The gateway serves these modules for independent checks. Classic startup
does not import them.

### `public/native/audio-zones.mjs` — `/native/native-audio-zones.mjs`

[Audio calculations](../public/native/audio-zones.mjs) · Standalone helper

Use this module to convert reverb presets into Web Audio parameters or
resolve footsteps by texture name. Preset gain defaults to 0.32, the wet
signal cap to 1.0 and footstep headroom to 0.8. These functions calculate
parameters without opening an audio device.

- **Exports (6):** `DEFAULT_PRESET_GAIN`, `DEFAULT_WET_BUS_CAP`, `FOOTSTEP_BUS_HEADROOM`, `createFootstepResolver`, `mapEfxToWebAudio`, `normalizeTextureBasename`
- **Source size** · 13,275 bytes
- **Tests:** [audio mapping](../test/native-audio-zones.test.js) · [route](../test/native-audio-zones-route.test.js)

### `public/native/frustum-hiz-cull.mjs` — `/native/native-frustum-hiz-cull.mjs`

[Visibility calculations](../public/native/frustum-hiz-cull.mjs) · Standalone helper

Test points, spheres and boxes against six viewing planes. The math uses
column-major matrices and normalized depth from −1 to 1. A hierarchy of
depth images supports occlusion tests. Sorting uses unsigned 64-bit
`BigInt` keys with a 24-bit depth field.

Classic performs [visibility checks in C++](../native/platform/sdk-replacements/visibility/src/SwgVisibility.cpp).
Passing the JavaScript tests checks the helper's math.

- **Tests:** [geometry and ordering](../test/native-frustum-hiz-cull.test.js) · [route](../test/native-frustum-hiz-route.test.js)

<details>
<summary>Exported names and source size</summary>

- **Exports (39):**
  - Functions and objects · `HiZPyramid`, `cullSceneBatch`, `decodeSortKey`, `estimateSpherePixelDiameter`,
    `extractFrustumCorners`, `extractFrustumPlanes`, `isTransparentKey`, `makeSortKey`,
    `mat4Create`, `mat4Invert`, `mat4LookAtRH`, `mat4Multiply`, `mat4OrthoGL`, `mat4PerspectiveGL`,
    `packSortKeysBigUint64`, `planeSignedDistance`, `projectAabbToScreenRect`, `quantizeDepth24`,
    `sortDrawBatches`, `testAabbFrustum`, `testAabbHiZ`, `testDistanceCull`, `testPointFrustum`,
    `testSmallObjectCull`, `testSphereFrustum`, `testSphereHiZ`, `transformPoint4`
  - Constants and tables · `BLEND_MODE`, `CULL_INSIDE`, `CULL_INTERSECT`, `CULL_OUTSIDE`,
    `PLANE_BOTTOM`, `PLANE_FAR`, `PLANE_LEFT`, `PLANE_NAMES`, `PLANE_NEAR`, `PLANE_RIGHT`,
    `PLANE_TOP`, `RENDER_PASS`
- **Source size** · 55,724 bytes

</details>

## Validate graphics data

These modules describe render passes and check how they share resources.
`npm run native:modules` checks the v3 and v4 registries. `npm run native:graph`
prints a detailed v4 report and fails on any v4 validation warning or error.

The `1080p`, `1440p` and `4k` budget tables describe planned allocations.
They do not measure live GPU memory or control the [Classic renderer](../native/graphics/webgl/README.md).

### `public/native/render-graph-slots.mjs` — `/native/native-render-graph-slots.mjs`

[Binding definitions](../public/native/render-graph-slots.mjs) · Schema `2.0.0`

Use `validatePassBindings` to check a pass against the 16-pass registry.
Texture units 0–7 are local to each pass and 8–15 are shared. Uniform
buffers occupy slots 0–18, leaving 19–23 free.

- **Tests:** [binding rules](../test/native-render-graph-slots.test.js) · [route](../test/native-render-graph-slots-route.test.js)

<details>
<summary>Exported names and source size</summary>

- **Exports (12):**
  - Functions and objects · `validatePassBindings`
  - Constants and tables · `FREE_UBO_SLOTS`, `HARDWARE_LIMITS`, `MAX_TEXTURE_UNITS`,
    `MAX_UBO_BINDINGS`, `RENDER_GRAPH_PASSES`, `RENDER_GRAPH_SCHEMA_VERSION`, `RESERVED_UBO_RANGE`,
    `TEXTURE_UNITS`, `TEXTURE_UNIT_BY_RESOURCE`, `UBO_BINDINGS`, `UBO_BINDING_BY_NAME`
- **Source size** · 29,008 bytes

</details>

### `public/native/render-graph-v3.mjs` — `/native/native-render-graph-v3.mjs`

[Version 3 data](../public/native/render-graph-v3.mjs) · Schema `3.0.0`

The registry has 23 passes and 36 uniform buffer entries. Slots 0–18 are
dedicated, slot 19 is reserved and slots 20–23 are shared between stages.
Each memory budget lists 29 targets.

`validateGraphV3()` accepts the supplied data with one `resource-alias`
warning for texture unit 0 in `P06_Clouds_NightSky`.

- **Tests:** [graph validity](../test/native-render-graph-v3.test.js) · [route](../test/native-render-graph-v3-route.test.js)

<details>
<summary>Exported names and source size</summary>

- **Exports (26):**
  - Functions and objects · `getVramBudgetV3`, `validateGraphV3`
  - Constants and tables · `DEDICATED_UBO_SLOTS`, `HARDWARE_LIMITS_V3`, `MAX_TEXTURE_UNITS`,
    `MAX_UBO_BINDINGS`, `MODULE_IDS_V3`, `RENDER_GRAPH_V3`, `RENDER_GRAPH_V3_PASSES`,
    `RENDER_GRAPH_V3_PASS_BY_ID`, `RENDER_GRAPH_V3_SCHEMA_VERSION`, `RENDER_GRAPH_V3_SOURCE_SHA256`,
    `RENDER_GRAPH_V3_SUPERSEDES`, `RENDER_GRAPH_V3_TARGET_API`, `RENDER_GRAPH_V3_WORKER`,
    `RESERVED_IN_PROGRESS_MODULES_V3`, `RESERVED_UBO_SLOTS`, `STAGE_DISJOINT_UBO_SLOTS`,
    `TEXTURE_UNITS_V3`, `TEXTURE_UNIT_V3_BY_RESOURCE`, `UBO_BINDINGS_V3`, `UBO_BINDINGS_V3_BY_SLOT`,
    `UBO_BINDING_V3_BY_NAME`, `VERIFICATION_TOTALS_V3`, `VRAM_BUDGETS_V3`, `VRAM_RESERVED_E5_54_V3`
- **Source size** · 91,754 bytes

</details>

### `public/native/render-graph-v4.mjs` — `/native/native-render-graph-v4.mjs`

[Version 4 data](../public/native/render-graph-v4.mjs) · Schema `4.0.0`

This registry also has 23 passes and 36 uniform buffer entries. Slot 19 is
now dedicated, so slots 0–19 are dedicated and 20–23 remain shared.
Each memory budget lists 32 targets. The cloud pass uses the canonical
texture name, and `validateGraphV4()` reports no warnings or errors.

- **Tests:** [graph validity](../test/native-render-graph-v4.test.js) · [route](../test/native-render-graph-v4-route.test.js)

<details>
<summary>Exported names and source size</summary>

- **Exports (28):**
  - Functions and objects · `getVramBudgetV4`, `validateGraphV4`
  - Constants and tables · `DEDICATED_UBO_SLOTS`, `DEDICATED_UBO_SLOTS_V2`, `DEDICATED_UBO_SLOTS_V4`,
    `HARDWARE_LIMITS_V4`, `MAX_TEXTURE_UNITS`, `MAX_UBO_BINDINGS`, `MODULE_IDS_V4`,
    `RENDER_GRAPH_V4`, `RENDER_GRAPH_V4_PASSES`, `RENDER_GRAPH_V4_PASS_BY_ID`, `RENDER_GRAPH_V4_SCHEMA_VERSION`,
    `RENDER_GRAPH_V4_SOURCE_SHA256`, `RENDER_GRAPH_V4_SUPERSEDES`, `RENDER_GRAPH_V4_TARGET_API`,
    `RENDER_GRAPH_V4_WORKER`, `RESERVED_IN_PROGRESS_MODULES_V4`, `RESERVED_UBO_SLOTS`,
    `STAGE_DISJOINT_UBO_SLOTS`, `TEXTURE_UNITS_V4`, `TEXTURE_UNIT_V4_BY_RESOURCE`,
    `UBO_BINDINGS_V4`, `UBO_BINDINGS_V4_BY_SLOT`, `UBO_BINDING_V4_BY_NAME`, `VERIFICATION_TOTALS_V4`,
    `VRAM_BUDGETS_V4`, `VRAM_IBL_TIER_NOTES_E5_54_V4`
- **Source size** · 94,503 bytes

</details>

## Verify a change

Run these commands from the repository root with Node.js 24 or newer.
They use synthetic data and a local test gateway.

```sh
npm run native:modules
npm run native:graph
node --test test/native-docs-routes-sync.test.js test/native-own-assets.test.js
```

The [module check](../tools/native-modules-check.mjs) audits routes, imports and
exports. The [asset tests](../test/native-own-assets.test.js) compare served
bytes, content types and isolation headers. For a new module, update the
gateway route map, the table and section here, and the
[architecture inventory](ARCHITECTURE-64BIT.md).

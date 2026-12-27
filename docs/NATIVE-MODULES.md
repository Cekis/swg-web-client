<div align="center">
<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/droid-factory.webp" width="100%" alt="Blue mesh lines trace the vents and pipes of the Mustafar droid factory.">
</div>

[Field guide](README.md)  /  Reference

# Classic browser modules

Start with [`boot.mjs`](../public/native/boot.mjs#L1693). It loads the compiled game and connects it to browser storage, input and diagnostics. For installation and sign-in, see [running Classic](NATIVE.md).

<picture>
  <source media="(max-width: 650px)" srcset="assets/module-imports-compact.svg">
  <img src="assets/module-imports.svg" alt="Of 13 built-in modules, boot, perf and haptics are on the normal startup path. Screenshots, two profile tools and the archive cache load under specific conditions. Six other modules stay outside Classic page startup.">
</picture>

## Find a module

| What are you checking? | Where to look |
| --- | --- |
| The game never opens | [Launch sequence, gamepad and screenshots](#start-the-game) |
| The picture freezes or motion stutters | [Frame counters and timing](#diagnose-a-slow-or-stalled-frame) |
| A layout, chat file or screenshot is missing | [Profile import and file browser](#import-and-browse-profiles) |
| An archive still loads from disk | [Browser cache requirements](#cache-archives-in-the-browser) |
| A patch does not load | [Settings and archive selection](#check-the-shared-settings-filter) |
| Audio or visibility calculations | [Standalone helpers](#inspect-standalone-calculations) |
| A binding conflict or memory estimate | [Graphics registries](#validate-graphics-data) |
| A module changed | [Checks to run](#verify-a-change) |

<details>
<summary>Match a source file to its gateway URL</summary>

[The game page](../public/native/index.html) at `/native/` loads `/native/native-boot.mjs` and `/native/native.css`. The [gateway route map](../lib/native-app.js#L52-L67) reserves all 13 module URLs and the stylesheet even if the build directory contains matching names.

| Source file | Gateway route |
| --- | --- |
| `public/native/boot.mjs` | `/native/native-boot.mjs` |
| `public/native/haptics.mjs` | `/native/native-haptics.mjs` |
| `public/native/screenshots.mjs` | `/native/native-screenshots.mjs` |
| `public/native/perf.mjs` | `/native/native-perf.mjs` |
| `public/native/profile-import.mjs` | `/native/native-profile-import.mjs` |
| `public/native/user-files.mjs` | `/native/native-user-files.mjs` |
| `public/native/opfs-import.mjs` | `/native/native-opfs-import.mjs` |
| `public/native/stock.mjs` | `/native/native-stock.mjs` |
| `public/native/audio-zones.mjs` | `/native/native-audio-zones.mjs` |
| `public/native/frustum-hiz-cull.mjs` | `/native/native-frustum-hiz-cull.mjs` |
| `public/native/render-graph-slots.mjs` | `/native/native-render-graph-slots.mjs` |
| `public/native/render-graph-v3.mjs` | `/native/native-render-graph-v3.mjs` |
| `public/native/render-graph-v4.mjs` | `/native/native-render-graph-v4.mjs` |

Modules use `text/javascript`. The stylesheet `public/native/native.css` uses `text/css`.

</details>

## Start the game

### `public/native/boot.mjs` — `/native/native-boot.mjs`

Follow the [startup code](../public/native/boot.mjs#L1693) from `public/native/index.html`. Stop at the first failed step.

1. **Confirm the installation.** The page reads `/native/config.json` and checks the launch ID, configuration names, server, profile and entry file. If the folder changes during startup, reload the page.
2. **Load the program.** Check that the configured loader, usually `SwgClient.mjs`, and `SwgClient.wasm` came from the same [Classic build](../native/README.md).
3. **Restore the profile.** The page checks the selection again. With `SWGUSERFS` and a profile namespace it mounts persistent files at `/swg`. Startup settings come from the current installation. With `IDBFS`, registry data persists in IndexedDB under `/profile`.
4. **Register game files.** [Archive binding](../public/native/boot.mjs#L34-L96) validates the catalog and registers each entry once. If the sealed count differs from the registration count, startup stops. The client requests file contents as needed.
5. **Hand off to C++.** The page checks the selection once more before calling `callMain()`. If the game opens but cannot connect, check [the relay](NATIVE-HTTP-API.md#websocket-udp-relay-udp).

<details>
<summary>Check a rejected catalog or a mismatched file count</summary>

The reported `archiveCount` includes loose files. Compare the [HTTP API](NATIVE-HTTP-API.md) manifest with these limits.

| Field | Accepted input |
| --- | --- |
| Archives | 1–512 distinct `.tre` or `.toc` files, 36–2,147,483,647 bytes each |
| Priority | Integer from 0 to 99 for a direct mount, otherwise `null` |
| Loose files | 1–3,584 when present, 1–2,147,483,647 bytes each |
| Loose file name | Fewer than 260 characters |
| Root lighting file | Only `defaultLights.iff`, exactly 24 bytes |
| File ID | 32 lowercase hex digits, unique across both lists |
| Classic profile | `swg-v1-source-` followed by 12 lowercase hex digits |

</details>

<details>
<summary>Check boot.mjs exports and tests</summary>

- **Tests:** [launch and archive binding](../test/native-full-boot-smoke.test.js) · [selection changes](../test/native-boot-race.test.js) · [profile storage](../test/native-profile-lifecycle.test.js) · [display counters](../test/native-screen-stats.test.js)

- **Exports (10):**
  - Functions and objects · `attachUserProfile`, `bindArchives`, `boot`, `checkLaunch`,
    `createBootTelemetry`, `displayOptions`, `hasArchiveExports`, `launchText`, `sameLaunch`,
    `screenSnapshot`
- **Source size** · 106,179 bytes

</details>

### `public/native/haptics.mjs` — `/native/native-haptics.mjs`

Before `callMain()` the page connects the [controller](../public/native/haptics.mjs) to `Module.SWGHAPTICS`. Call `isSupported()` before requesting `dual-rumble`. Play can continue without vibration.

`rumble(index, weakMagnitude, strongMagnitude, durationMs)` also accepts an options object. Valid indices are 0–63. The controller clamps motor strength to 0–1 and duration to 0–5,000 ms.

<details>
<summary>Check haptics.mjs exports and tests</summary>

- **Tests:** [controller](../test/native-haptics.test.js) · [game bridge](../test/native-haptics-bridge.test.js)

- **Exports (2):** `MAX_HAPTIC_DURATION_MS`, `createHapticsController`
- **Source size** · 11,167 bytes

</details>

### `public/native/screenshots.mjs` — `/native/native-screenshots.mjs`

If a download was blocked, check [saved files](#import-and-browse-profiles) before taking another screenshot. The [exporter](../public/native/screenshots.mjs) needs persistent user storage and listens for completed writes directly under `/swg/screenshots/`.

It accepts safe names ending in `.tga`, `.bmp`, `.jpg` or `.jpeg`. The default limit is 64 MiB per file. The page revokes each temporary download URL after 60 seconds.

<details>
<summary>Check screenshots.mjs exports and tests</summary>

- **Tests:** [export](../test/native-screenshots.test.js) · [limits](../test/native-screenshots-edge.test.js)

- **Exports (5):** `SCREENSHOT_MIME_TYPES`, `createScreenshotExporter`, `isScreenshotPath`, `sanitizeDownloadName`, `screenshotMimeType`
- **Source size** · 11,835 bytes

</details>

## Diagnose a slow or stalled frame

### `public/native/perf.mjs` — `/native/native-perf.mjs`

**Recording is off by default.** The page [preloads the recorder](../public/native/boot.mjs#L1743) so it can still explain a graphics failure if the gateway stops.

- For **slow startup**, inspect `globalThis.__swgBootTelemetry` for file counts, profile mode and [seven stage timers](../public/native/boot.mjs#L511-L520). Compare `configMs` and `manifestMs`, then `wasmImportMs` and `moduleInitMs`. The last three stages cover settings, profile restoration and archive registration.
- For a **frozen picture**, read `globalThis.__swgScreenSnapshot?.()` twice, a few seconds apart. Compare `shown` and `failed` only if both samples have the same `id`. A missing reader or `null` means no usable sample.
- For **uneven motion**, open `/native/?perf=1` to [start recording](../public/native/boot.mjs#L1513-L1540). Look at `src`. The `engine` samples come from the game. The `page` fallback measures browser animation callbacks. Neither measures GPU time.

On loopback the [recorder](../public/native/perf.mjs) posts batches to `/native/perf`. The gateway writes to `runtime/perf/` by default. On other hosts the page keeps records for download. See the [performance guide](performance/README.md) for comparison methods.

<details>
<summary>Interpret the frame statistics and engine data</summary>

By default the recorder samples once a second. `frameStats` reports the median, 99th percentile and maximum in milliseconds. `over33` counts frames strictly above 33.4 ms and `over100` counts frames strictly above 100 ms.

The [version 1 engine block](../public/native/perf.mjs#L24-L53) has a 48-byte header and three circular arrays for frame, game and presentation times. Capacity must be a power of two from 64 through 65,536. Presentation can include the wait for refresh. The optional parts block adds per-task timings and counters.

</details>

<details>
<summary>Check perf.mjs exports and tests</summary>

- **Tests:** [frame recorder](../test/perf-rec-frame-recorder.test.js) · [startup timing](../test/native-boot-telemetry.test.js)

- **Exports (13):**
  - Functions and objects · `browserVersion`, `createFrameRecorder`, `frameStats`,
    `graphicsOff`, `localSink`, `mountSummary`, `perfBlock`, `perfParts`, `pictureOptions`,
    `rendererString`, `summaryText`
  - Constants and tables · `PERF_BLOCK`, `PERF_PARTS`
- **Source size** · 22,649 bytes

</details>

## Import and browse profiles

### `public/native/profile-import.mjs` — `/native/native-profile-import.mjs`

Open `/native/#files` before the game starts.

1. Choose **Import profile folder**. The [importer](../public/native/profile-import.mjs) prepares a plan without changing the source files.
2. Check the byte total and the counts of accepted, skipped and rejected files. Choose **Import selected folder** to write accepted files to this browser profile.
3. When the import finishes, choose **Continue to game**.

The page uses `skip-newer`. It replaces an existing browser file only when both timestamps are known and the imported file is newer.

<details>
<summary>Check which files and folder sizes the importer accepts</summary>

Supported files under `profiles/` include `.uis` layouts and `.cht` chat windows. The importer also accepts supported mail files. At the root it accepts only `local_machine_options.iff` and `local_machine_options.iff.bak`.

| Limit | Default |
| --- | ---: |
| File count | 2,048 |
| Single file | 16 MiB |
| Total | 128 MiB |
| Path length | 512 characters |
| Path depth | 12 components |

</details>

<details>
<summary>Check profile-import.mjs exports and tests</summary>

- **Tests:** [import decisions](../test/w7-files-07-profile-import.test.js) · [file limits](../test/w8-fuzz-files-07-19.test.js)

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

Use the [file browser](../public/native/user-files.mjs) in the same panel to preview or download files from `/swg`. It groups chat logs, crash logs, mail, notes, exports, screenshots and other files. Text previews default to 64 KiB and 32,768 characters. Downloads default to 64 MiB per file.

**Empty list?** Check the installation, browser profile, address and port. If persistent user storage is unavailable, [the panel](../public/native/boot.mjs#L1072-L1107) disables both browsing and import.

<details>
<summary>Check user-files.mjs exports and tests</summary>

- **Tests:** [file view](../test/w7-files-19-user-files.test.js) · [path handling](../test/w8-fuzz-files-07-19.test.js)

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

**Check the manifest first.** Classic normally reads ranges from the installation. Its live folder manifest omits the [whole-file digests](ARCHITECTURE-64BIT.md#security-isolation-contract) required by the [cache](../public/native/opfs-import.mjs). Adding a query parameter alone cannot enable caching.

On a build with eligible entries, [startup](../public/native/boot.mjs#L2098-L2128) also checks for the browser’s origin-private file system (OPFS) and the compiled reader exports.

| Game page | Behavior |
| --- | --- |
| `/native/?opfs=1` | Use existing verified copies. |
| `/native/?opfs=import` | Ask permission to copy eligible files and resume partial copies. |
| `/native/?opfs=fit` | Ask permission, skip locked files and files over quota, then try the next file. |

The worker reads up to 512 KiB at a time and verifies each file before publishing it under `swg-archives/`. A digest mismatch stops the import. If you cancel or a copy is missing or evicted, the installation remains available.

Clearing site data to recover space can also erase your saved profile.

<details>
<summary>Check opfs-import.mjs exports and tests</summary>

- **Tests:** [archive setup](../test/native-pins-to-boot-e2e.test.js) · [worker locking](../test/w9-opfs-worker-locks.test.js)

- **Exports (2):** `attachArchiveCache`, `importArchives`
- **Source size** · 24,216 bytes

</details>

## Check the shared settings filter

### `public/native/stock.mjs` — `/native/native-stock.mjs`

**Missing a patch?** Check `client.cfg` and [archive discovery](../lib/player-archives.js) first. [Classic](../server.js#L994) follows the player’s installation.

The [settings filter](../public/native/stock.mjs) runs for callers requesting restricted settings. `mapStockRestore` strips unsafe paths and archive search directives from recognized startup files and passes other files through.

<details>
<summary>Check stock.mjs exports and tests</summary>

- **Tests:** [settings policy](../test/native-stock-mjs-contract.test.js) · [configuration parsing](../test/f5-528-native-stock-and-visual-tools.test.js)

- **Exports (3):** `filterStockConfig`, `mapStockRestore`, `stockLines`
- **Source size** · 19,111 bytes

</details>

## Inspect standalone calculations

The gateway serves both helpers for independent checks. Classic startup imports neither.

### `public/native/audio-zones.mjs` — `/native/native-audio-zones.mjs`

Use the [audio helper](../public/native/audio-zones.mjs) to convert reverb presets to Web Audio parameters or resolve footsteps by texture name. It performs calculations without opening an audio device. Defaults are 0.32 for preset gain, 1.0 for the wet signal cap and 0.8 for footstep headroom.

<details>
<summary>Check audio-zones.mjs exports and tests</summary>

- **Tests:** [audio mapping](../test/native-audio-zones.test.js) · [route](../test/native-audio-zones-route.test.js)

- **Exports (6):** `DEFAULT_PRESET_GAIN`, `DEFAULT_WET_BUS_CAP`, `FOOTSTEP_BUS_HEADROOM`, `createFootstepResolver`, `mapEfxToWebAudio`, `normalizeTextureBasename`
- **Source size** · 13,275 bytes

</details>

### `public/native/frustum-hiz-cull.mjs` — `/native/native-frustum-hiz-cull.mjs`

The [visibility helper](../public/native/frustum-hiz-cull.mjs) tests points, spheres and boxes against six viewing planes. It uses column-major matrices and normalized device depth from −1 to 1. A depth pyramid supports occlusion tests. Sorting uses unsigned 64-bit `BigInt` keys with a 24-bit depth field.

For an object disappearing in play, check [Classic’s C++ visibility code](../native/platform/sdk-replacements/visibility/src/SwgVisibility.cpp). The JavaScript tests cover the standalone math.

<details>
<summary>Check frustum-hiz-cull.mjs exports and tests</summary>

- **Tests:** [geometry and ordering](../test/native-frustum-hiz-cull.test.js) · [route](../test/native-frustum-hiz-route.test.js)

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

Use `npm run native:modules` to check the v3 and v4 registries. Use `npm run native:graph` for a detailed v4 report. That command fails on any v4 warning or error.

The `1080p`, `1440p` and `4k` tables estimate planned allocations. They neither measure GPU memory in use nor control the [Classic renderer](../native/graphics/webgl/README.md).

### `public/native/render-graph-slots.mjs` — `/native/native-render-graph-slots.mjs`

Run `validatePassBindings` against the [16-pass registry](../public/native/render-graph-slots.mjs) for schema `2.0.0`. Texture units 0–7 are local to a pass and 8–15 are shared. Uniform buffers use slots 0–18, leaving 19–23 free.

<details>
<summary>Check render-graph-slots.mjs exports and tests</summary>

- **Tests:** [binding rules](../test/native-render-graph-slots.test.js) · [route](../test/native-render-graph-slots-route.test.js)

- **Exports (12):**
  - Functions and objects · `validatePassBindings`
  - Constants and tables · `FREE_UBO_SLOTS`, `HARDWARE_LIMITS`, `MAX_TEXTURE_UNITS`,
    `MAX_UBO_BINDINGS`, `RENDER_GRAPH_PASSES`, `RENDER_GRAPH_SCHEMA_VERSION`, `RESERVED_UBO_RANGE`,
    `TEXTURE_UNITS`, `TEXTURE_UNIT_BY_RESOURCE`, `UBO_BINDINGS`, `UBO_BINDING_BY_NAME`
- **Source size** · 29,008 bytes

</details>

### `public/native/render-graph-v3.mjs` — `/native/native-render-graph-v3.mjs`

Expect one `resource-alias` warning from `validateGraphV3()` for texture unit 0 in `P06_Clouds_NightSky`. [Schema `3.0.0`](../public/native/render-graph-v3.mjs) has 23 passes and 36 uniform buffer entries. Slots 0–18 are dedicated, 19 is reserved and 20–23 are shared between stages. Each memory budget covers 29 targets.

<details>
<summary>Check render-graph-v3.mjs exports and tests</summary>

- **Tests:** [graph validity](../test/native-render-graph-v3.test.js) · [route](../test/native-render-graph-v3-route.test.js)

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

Expect no warnings or errors from `validateGraphV4()`. [Schema `4.0.0`](../public/native/render-graph-v4.mjs) keeps 23 passes and 36 uniform buffer entries. Slot 19 becomes dedicated, bringing the dedicated range to 0–19. Slots 20–23 remain shared. Each budget covers 32 targets. The cloud pass uses the canonical texture name.

<details>
<summary>Check render-graph-v4.mjs exports and tests</summary>

- **Tests:** [graph validity](../test/native-render-graph-v4.test.js) · [route](../test/native-render-graph-v4-route.test.js)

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

Run these checks from the repository root with Node.js 24 or later. They use synthetic data and a local test gateway.

```sh
npm run native:modules
npm run native:graph
node --test test/native-docs-routes-sync.test.js test/native-own-assets.test.js
```

The [module check](../tools/native-modules-check.mjs) audits routes, imports and exports. The [asset tests](../test/native-own-assets.test.js) compare response bytes, content types and isolation headers.

When adding a module, update the gateway route map, the table and section here, the [API route list](NATIVE-HTTP-API.md#built-in-assets-own-allow-list) and the [architecture inventory](ARCHITECTURE-64BIT.md).

---

[← Architecture](ARCHITECTURE-64BIT.md)  ·  [Contents](README.md)  ·  [Gateway API →](NATIVE-HTTP-API.md)

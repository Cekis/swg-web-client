# Native client route (/native)

Classic runs the C++ client as 64-bit WebAssembly in the browser. The local Node gateway serves the compiled program, reads your selected game folder and relays game traffic through `/udp`.

## Turning it on

Follow the [build guide](../native/README.md) to set up a case-sensitive Linux checkout, Node.js 24+, Python with libclang and Emscripten 7.0.5. On Windows, build inside a WSL2 Linux filesystem. Run these commands from the repository root.

```sh
npm ci --ignore-scripts
npm run build:classic -- --check
npm run build:classic
npm run classic
```

`--check` checks the toolchain and checkout without downloading or compiling. The first build fetches dependencies and creates `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm`. Keep these two files together. You only need the game installation when you play.

Open the **root address** the gateway prints, normally `http://127.0.0.1:8787/`, in a browser with shared Memory64 and WebGL 2 support. Choose [the local client for your server](#choose-the-client-for-your-server), open its folder containing `client.cfg` and select **Use folder**. Wait for **Game files ready**, enter the server address and login port or leave both blank to use `login.cfg`, then sign in. The start page opens `/native/`. Stop the gateway with Ctrl+C. For later starts, run `npm run classic`.

`npm run classic` runs `node server.js --native-app native-app`. To serve a build elsewhere, use either form below.

```sh
SWG_NATIVE_APP=/path/to/app node server.js
node server.js --native-app /path/to/app
```

With neither the flag nor the environment variable, `node server.js` serves the separate JavaScript client and `/native/` returns 404. Duplicate `--native-app` flags fail at startup. The optional [archive list](#create-the-archive-list) goes next to the compiled pair.

`SWG_NATIVE_PRESENT` selects the display contract. Both modes pass `SWG_CANVAS: '#canvas'` for input and `SWG_FULLSCREEN: ':root'` for fullscreen.

- `draw` is the Classic default. Emscripten receives the hidden `#draw` as Module `canvas` and transfers it to the game thread. Boot omits `mainScriptUrlOrBlob`. The display bridge presents frames on `#canvas`. Direct presentation uses JavaScript Promise Integration (JSPI). The same build can copy frames when JSPI is unavailable.
- `canvas` supports the boot harness. Emscripten receives `#canvas` as Module `canvas` and `mainScriptUrlOrBlob` points to the entry module. Use `draw` for the Classic renderer.

In both modes `#canvas` is the only visible, focusable canvas. It receives input and displays frames.
In `draw` mode the renderer owns the display context. A shared-buffer build may use a 2D canvas
and `putImageData`. The boot code never acquires a context, runs a flush loop, transfers a canvas
or draws over `#canvas`. In draw mode the page fits the visible canvas to the native frame's
aspect ratio. When the window is wider or taller, the margins stay outside the mouse target.
Resizing the window changes the display size. Changing the in-game resolution changes the
rendered frame dimensions. The two sizes can differ, especially on high-DPI displays.

### Choose the client for your server

Use the local client installation prepared for the server you want to join. Apply that server’s patches to its own folder before starting Classic. The gateway reads the files you select on this computer. Changing the login address does not download a patch, change folders or establish that a particular server is compatible.

If two servers use different client files, keep their installations in separate folders. Use **Change folder** on the start page to switch between them. The same Classic build can read both folders. Each folder has its own browser profile.

The gateway starts at `client.cfg` and follows its local `.cfg` and `.inc` includes. In this illustrative setup, the client’s original `client.cfg` includes a server-specific file alongside its usual settings.

```ini
.include "server_settings.inc"
```

The local `server_settings.inc` supplies an additional archive mount.

```ini
[SharedFile]
searchTree_00_8=server_patch.tre
```

The names are examples. Keep the names, SKU numbers and priorities supplied with your client. A `searchTOC` mount also brings in the archives named by that table. Unreferenced archives left in the folder stay out of the mount list. The client can also supply [loose game resources](SECURITY-ISOLATION.md#loose-game-resources) in resource subfolders and eligible `searchPath` folders.

### Diagnose a screen that stops updating

Call `globalThis.__swgScreenSnapshot?.()` twice in the page, a few seconds apart.
Before the display bridge attaches, on a direct canvas, or in a build without counters,
the result is null or unavailable. Each available sample is a frozen copy of the bridge
generation (`id`), `active`, `shown`, `failed`, `width`, `height` and cumulative `displayMs`.
No polling, frame capture, worker pause, network request or game-state export is involved.

Compare samples only within the same generation. If `shown` advances, the window received
frames even if the image looks unchanged. An increase in `failed` indicates display errors.
A flat count alone cannot distinguish a paused producer, a graphics error, a busy transfer
or context loss. The counters do not measure GPU frame time or loading completion.

For a repeatable check, record `[Date.now(), globalThis.__swgScreenSnapshot?.()]`
every five seconds during confirmed, uninterrupted gameplay on the same page.
Save the pairs as one JSON array. Start after loading and keep the window size fixed.
Pass only this array to the checker. It needs no account, network or image data.

```sh
node tools/check-native-presentation.mjs < samples.json
```

An advancing window needs at least 15 seconds of samples, with gaps of at most
7.5 seconds. A count that stays flat for 10 seconds fails even if later samples
advance. A new display error, detachment, restart, resize or counter reset also
fails the window. Exit code 0 means frames advanced, 1 means the check did not pass,
and 2 means the input could not be read as JSON within 1 MiB and 15 seconds. These thresholds
are for spotting stalls. A moving counter says nothing about the scene's contents,
the GPU frame rate or visual parity.

## Create the archive list

The gateway uses `indices.json` to report differences from a reference installation. Normal play works without it. Set `GAME_DIR` to the folder containing `client.cfg`. For the default build, run the following before starting the gateway.

```sh
APP_DIR=./native-app
npm run pins -- --stock-dir "$GAME_DIR" --out-indices "$APP_DIR/indices.json"
```

The optional `--stock-dir` scan follows `client.cfg` through the [six stock configuration files](#profile-layout-and-launch-arguments). It needs at least one `searchTOC` mount and ignores declarations made only through custom includes. A server patch mounted only through a custom include can therefore be active during play and absent from the generated reference list. The `stock` and `source` labels in the list describe groups of files for diagnostics and pinned launches. They never restrict which server archive names can be mounted during ordinary play.

The tool checks required archives before replacing the output list. A missing required file, a duplicate direct mount or a mount above `maxSearchPriority` stops generation. See the [pin generator reference](TOOLS-CLI-REFERENCE.md#toolsgenerate-native-pinsmjs) for input limits and whole-file hashing.

## Check archive transfers locally

First generate a matching `indices.json` for the installation. To inspect one native page load, put a JSON array of virtual asset keys in a local
`watch.json` file. Use lower-case keys from your own material or draw list. For
example, a synthetic test might use `["texture/surface.dds","texture/gear.dds"]`.
The list accepts 1–512 distinct keys, up to 256 KiB.

```sh
node server.js --native-app ./native-app --native-coverage ./watch.json
```

Sign in from the start page once, visit the scene, let it finish loading, then press
Ctrl+C in the terminal. The gateway checks the pinned indexes and prints one line
per target in list order. It adds no browser endpoint or UDP fields. A reload,
second tab, changed index or more than 65,536 completed ranges invalidates the check.

```text
Target 1 source stock#1=none source#3=bounded
Target 2 ambiguous source#3=overlap
```

Target numbers start at 1. Archive numbers start at 0 in `indices.json`.
`bounded` means that completed ranges inside the member covered all its packed
bytes. `overlap` includes neighboring bytes that may come from read-ahead.
Partial reads and transfers from several candidates also give `ambiguous`.
`review` flags a `stock` or `source` transfer when a matching loose candidate also exists.
`unobserved` means no matching bytes transferred. `unindexed` means the supported indexes and
manifest contain no matching entry. Check cached resources and the native mount configuration before diagnosing a fallback.
Only a draw trace can confirm what appeared on screen.

## Routes

| Path | Serves |
|---|---|
| `/native/` | Page with the visible game canvas `#canvas`, hidden `#draw`, status line and profile dialog |
| `/native/native-boot.mjs`, `/native/native.css` | Boot script and style (`public/native/`) |
| `/native/config.json` | Ready state and profile namespace. A ready launch also includes the edition, display mode, entry module, configuration names, arguments, relay URL, `bootId` and optional `udpAllow`, `selectedServer` and `memory64`. |
| `/native/status.json`, `/native/udp-stats.json` | Read-only launch status and relay counters used by `npm run native:diag`. Reading status leaves the current boot intact. |
| `/native/resolve?name=<host>` | IPv4 lookup for `SWG_UDP_RESOLVE`, filtered by the active relay policy (pinned server or loopback/RFC 1918 + `SWG_UDP_ALLOW`) |
| `POST /native/perf` | Local frame-telemetry sink (`?perf=1` only; allow-listed JSONL written to `SWG_NATIVE_PERF_DIR` / `runtime/perf/`) |
| `/native/<file>` | App files, allow-listed by a one-level scan at startup: names `[A-Za-z0-9_][A-Za-z0-9_.-]*.(mjs\|js\|wasm)`, regular files only |
| `/native/cfg/<name>` | Snapshot of approved configuration files, including a generated `historical.cfg` when applicable and an in-memory `login.cfg` override when a server is selected on `/`. At most 1 MiB per file, single Range supported |
| `/native/archive/manifest` | `{version:1, edition, files:[{name,id,bytes,priority}]}` and optional `playerFiles` entries for loose resources. All file IDs are opaque 32-character hexadecimal strings. |
| `/native/archive/<id>` | Exactly one explicit `Range: bytes=a-b`, at most 512 KiB, `b` inside the file. 206 with `Content-Range`. Otherwise 416 |

Archive requests need `X-SWG-Archive: range-v1`. This matches the native OsFile replacement, which issues synchronous
worker XHRs to `/native/archive/<id>`.

## Boot sequence

`native-boot.mjs` checks cross-origin isolation, reads `config.json` and checks browser support for the shared Memory64 build. It fetches the archive manifest and startup settings for the same `bootId`. The module receives the display options above, `SWG_UDP_RELAY_URL` from `config.udp` and a `locateFile` function under `/native/`.

Selecting a server on `/` (`POST /api/select-server`) sets `selectedServer` and narrows `udpAllow` to the login IP and any explicitly approved game-server IP (`POST /api/allow-server`). The gateway adjusts `login.cfg` and its include precedence in `client.cfg` in memory. Your installation stays unchanged. Optional `?perf=1` loads `/native/native-perf.mjs` and posts allow-listed frame records to `POST /native/perf`.

Boot attaches the profile, supplies the configuration under `/swg` and registers the catalog with `_swg_archive_add` and `_swg_archive_seal`. Incomplete registration stops startup. It changes directory to `/swg`, checks that the launch is still current and calls `callMain` with the validated arguments. The profile syncs on exit and on `pagehide`.

## Profile layout and launch arguments

- The local gateway uses `swg-v1-source-` followed by the first 12 lowercase hexadecimal digits of the SHA-256 hash of the real game folder path. The embedded stock-only configuration uses `swg-v1-historical-` with the same hashing rule. The browser receives the namespace. The real path stays on the gateway.
- **`SWGUSERFS` at `/swg`:** When `Module.SWGUSERFS.attach` and `profileNamespace` are present,
  `attachUserProfile()` in `public/native/boot.mjs` attaches `SWGUSERFS`
  (`native/platform/wasm/userfs/library_swg_userfs.js`) at `/swg` with `namespace: profileNamespace`
  and the fetched cfg `inputs`. With `ignoreRootConfigs: true`, each launch refreshes the startup settings from the selected folder. The browser retains in-game IFF options and per-character layouts. `SWGUSERFS` persists client writes to IndexedDB, preserves
  case-insensitive NTFS-style lookups, bumps `swg_userfs_generation` for `OsFile`, and hosts the
  `native-screenshots.mjs` `onFileWritten` hook.
- [Profile import](../public/native/profile-import.mjs) accepts supported files under `profiles/`. The only files accepted at the root are `local_machine_options.iff` and its backup, `local_machine_options.iff.bak`. The default limits are 2,048 files, 16 MiB per file and 128 MiB total.
- **`IDBFS` at `/profile-<ns>`:** When `Module.IDBFS` and `FS.symlink` are available with a
  `profileNamespace`, `attachUserProfile()` creates `/profile-<profileNamespace>`, mounts `IDBFS`
  there, and symlinks `/profile` to `/profile-<profileNamespace>` so registry data persists per
  game folder without sharing a global `/profile` store. Without `FS.symlink` or a namespace, it falls
  back to mounting `IDBFS` directly at `/profile`. Both stores sync in before `callMain()` and flush
  on exit and `pagehide`.
- **Boot telemetry:** `public/native/boot.mjs` records stage timings, `profileMode`
  (`userfs+idbfs`, `userfs`, or `idbfs`), `edition`, `present`, `memory64`, `archiveCount`, and
  `cfgCount` on `globalThis.__swgBootTelemetry` with allow-listed fields only.
- The normal `source` launch passes `['--']`. The six stock configuration names are `client.cfg`, `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg` and `user.cfg`. Your selected client can include additional local `.cfg` and `.inc` files. The gateway can supply `login.cfg` in memory for a selected server. An included file never becomes a command-line argument.
- An embedded `createNativeApp()` without `followGame` uses the `historical` stock-only configuration. It can carry approved display settings from `custom.cfg` into the generated stock mount list. When it supplies `historical.cfg`, it appends `@historical.cfg` to the arguments. These internal configuration names refer to the same Classic renderer. The start page has no edition selector.
- `checkLaunch()` and `sameLaunch()` validate the launch before `callMain()`. `X-SWG-Boot` binds manifest and configuration fetches to the same `bootId`.

## Security model

- Every request still passes the gateway's checks first: peer 127.0.0.1 and `Host` exactly `127.0.0.1:<port>`.
  The handler repeats them. It also requires the local address to be 127.0.0.1, any `Origin` to be
  `http://127.0.0.1:<port>`, and `Sec-Fetch-Site` to be `same-origin` (or `none` for the page itself, or any value when a tab opens the page).
  It accepts GET only except `POST /native/perf` (`application/json`, strict field allow-list). Duplicate `Host`, `X-SWG-Boot`, `X-SWG-Archive`, or `Range` headers return 400.
- `/native` responses carry COOP `same-origin`, COEP `require-corp`, CORP `same-origin`, `nosniff`, `no-referrer`,
  `private, no-store` and the CSP `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self';
  connect-src 'self' ws://127.0.0.1:<port> wss://127.0.0.1:<port>; style-src 'self'; base-uri 'none'; form-action
  'none'; frame-ancestors 'none'; object-src 'none'`. No inline script or style, and no `unsafe-eval`. Other routes
  keep their existing headers.
- The native routes look up app files in the startup list, configuration files in the launch snapshot and game resources by opaque ID. The gateway matches local client names case-insensitively and resolves links. Select a trusted game installation and check its linked folders.
- `server.js` enables `followGame`. [Archive discovery](../lib/player-archives.js) follows `[SharedFile]` declarations in the local configuration. A server can use its own flat `.tre` and `.toc` names. The last `maxSearchPriority` in include order applies (default 20). The gateway skips optional missing mounts and declarations above that limit. Missing archives named inside a mounted table can stop startup.
- The gateway reads up to 32 configuration files, each at most 1 MiB, from the selected folder. The catalog holds up to 512 archives of 36 to 2,147,483,647 bytes each, with a 16 MiB limit for a whole TOC.
- Loose resources use a restricted set of game file types. The gateway checks the client’s resource subfolders first, then eligible relative `searchPath` folders in descending priority. A search folder must meet or exceed the highest active archive priority and stay within `maxSearchPriority`. The first matching virtual name wins, and loose files take precedence over archive entries. The only fixed loose resource at the virtual root is `defaultLights.iff`, exactly 24 bytes. The gateway skips `profiles/` and `screenshots/` and can list up to 3,584 loose files. See [file limits](SECURITY-ISOLATION.md#loose-game-resources).
- The manifest returns 409 for missing required archives or the table needed at startup (`archives`), malformed archives (`damaged`), or no usable mounts (`noMounts`). `X-SWG-Game-Files` carries URI-encoded JSON with details when available. `clash` reports case conflicts, `skipped` names unreadable or unsupported entries, `looseMore` counts additional loose names beyond the limit, `altered` identifies differences from the supplied list and `serverTable` identifies a missing server table.
- With `followGame`, the gateway measures the selected files and compares them with any reference list. In the embedded `historical` setup, the gateway requires a catalog, uses only the `stock` rows and checks the pinned size, header or whole TOC and optional index hash. The archive manifest returns 503 for a missing catalog in that setup.
- The gateway uses a local key file (`runtime/native-archive-id.key` or the file named by `SWG_NATIVE_ID_KEY`) to derive stable IDs from the path, size and modification time using HMAC-SHA256. If no key is available, it generates random IDs. It keeps up to 16,384 retired entries so a running tab can continue reading unchanged files. Range reads check the file identity before and after reading. Changed files return 409 and unknown IDs return 404.
- The UDP relay enforces same-origin WebSocket handshakes and relays loopback/RFC 1918 (+ optional `SWG_UDP_ALLOW`) by default, or pins exclusively to the server chosen on `/` via **Use server for play** (`/api/select-server`, plus optional one-IP game-server approval via `/api/allow-server`), with bounded session/peer/fragment/queue limits and [graceful Close drain](NATIVE-HTTP-API.md#bounds-opcodes-and-error-semantics) on opcode `8`.

## Checks

`test/native-app.test.js` uses temp dirs with synthetic files. It covers the 404 when the route is off, the headers,
the allow-list, path traversal, symlinks, cfg Range, archive Range bytes against a synthetic TRE, the 416 cases, a change of
the game folder, changed files, foreign Origin/Host/Sec-Fetch-Site, POST, boot-side catalog binding, and both display
contracts (Module options, hidden `#draw`, a single focusable game canvas `#canvas`, no page-side context, transfer or overlay).

For an optional 4K layout check, run `node tools/check-native-viewport.mjs --chromium "$CHROMIUM"`,
where `CHROMIUM` is the absolute path to a local Chromium executable, or a launcher
that passes Chromium's control pipes through.
The check creates a temporary browser profile and an empty game folder, then serves the real
native page on loopback with a module that draws nothing. It checks both display modes during
startup, scrolling, resizing, and exit at 100%, 125%, 150%, and 200% scaling. It requires
no game files or browser automation package and does not verify in-game rendering.

For an end-to-end run, [start Classic](#turning-it-on), select the game folder and sign in from the root page. Confirm that the game opens at `/native/` and receives frames.

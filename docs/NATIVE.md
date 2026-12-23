# Native client route (/native)

The gateway can serve the native SwgClient compiled to WebAssembly. The player opens one local page,
`http://127.0.0.1:<port>/native/`, and the native client runs there against the chosen game server through the
`/udp` relay.

There is no ready-made build to download yet. This page is for people who have built the client themselves; see
[native/README.md](../native/README.md) for what that needs.

## Turning it on

The route is off unless an app directory is configured:

```sh
SWG_NATIVE_APP=/path/to/app node server.js
# or
node server.js --native-app /path/to/app
```

The app directory holds the Emscripten output (`SwgClient.mjs`, `SwgClient.wasm` and any other `.mjs`/`.js`/`.wasm`
files it loads) and, to use HD packs from a folder without the HD download, the archive pin list `indices.json`, which you [create from your game folder](#create-the-archive-list). Without the
variable or flag, `/native` returns the gateway's normal 404 and nothing else changes. Duplicate `--native-app` flags are rejected at startup. `SWG_NATIVE_PRESENT` selects the display contract:

- `canvas`, as in the boot harness: Module `canvas` is `#canvas`, and `mainScriptUrlOrBlob` is set.
- `draw` (default), for the present bridge (explicit draw-canvas display contract). The shipped graphics
  refuse to attach when Module `canvas` is `#canvas`, so this is the mode that shows frames. The app is linked with
  `-sOFFSCREENCANVASES_TO_PTHREAD=#draw -sOFFSCREENCANVAS_SUPPORT=1 -sPROXY_TO_PTHREAD=1`. Module options are only
  `canvas: #draw, SWG_CANVAS: '#canvas'`. There is no `mainScriptUrlOrBlob`, because assertion builds reject it.
  `#draw` stays hidden and is never shown.

In both modes `#canvas` is the only visible, focusable element. It receives input and displays frames.
In `draw` mode the renderer owns the display context. A shared-buffer build may use a 2D canvas
and `putImageData`. The boot code never acquires a context, runs a flush loop, transfers a canvas
or draws over `#canvas`. In draw mode the page fits the visible canvas to the native frame's
aspect ratio. When the window is wider or taller, the margins stay outside the mouse target.
Resizing the window changes the display size. Changing the in-game resolution changes the
rendered frame dimensions. The two sizes can differ, especially on high-DPI displays.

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

`indices.json` pins the HD packs and names the usual game archives for comparison. The local gateway starts the original game without it.
Make the first one from your game folder:

```sh
npm run pins -- --stock-dir "$GAME_DIR" --out-indices "$APP_DIR/indices.json"
```

The tool reads `client.cfg` and the files it includes, then adds the archives they mount and the
ones the `.toc` files name. Other `.tre` files in the folder are left out. If a named archive is missing, the tool
names it and writes nothing. Add `--hd-dir` to the same command to include an HD pack. An existing
list at the output path is replaced.

## Refresh local HD resources

To retain a reviewed UI, appearance and texture selection while refreshing an HD install,
supply the previous trusted list. The tool rehashes the current files selected by name.
Review the result before replacing a working list.

```sh
npm run pins -- --loose-dir "$GAME_DIR" --base-loose "$APP_DIR/loose.json" --out-loose "$APP_DIR/loose.new.json"
```

Without `--base-loose`, the tool selects the four required root resources and up to three
optional GL07 programs in `shaders_nextgen/gl07_parity` (fullscreen vertex, color grade and
fast ambient occlusion). It never scans arbitrary subdirectories for new overrides. Missing
previously selected resources fail the refresh. The gateway verifies sizes and SHA-256 against
the final `loose.json` before serving HD. A registered file alone does not prove it ran in a frame.
Historical ignores the loose list.

## Check archive transfers locally

To inspect one native page load, put a JSON array of virtual asset keys in a local
`watch.json` file. Use lower-case keys from your own material or draw list. For
example, a synthetic test might use `["texture/surface.dds","texture/gear.dds"]`.
The list accepts 1–512 distinct keys, up to 256 KiB.

```sh
node server.js --native-app ./app --native-coverage ./watch.json
```

Open the native page once, visit the scene, let it finish loading, then press
Ctrl+C in the terminal. The gateway checks the pinned indexes and prints one line
per target in list order. It adds no browser endpoint or UDP fields. A reload,
second tab, changed index or more than 65,536 completed ranges invalidates the check.

```text
Target 1 hd stock#1=none hd#3=bounded
Target 2 ambiguous hd#3=overlap
```

Target numbers start at 1. Archive numbers start at 0 in `indices.json`.
`bounded` means that completed ranges inside the member covered all its packed
bytes. `overlap` includes neighboring bytes that may come from read-ahead.
Partial reads and transfers from several candidates also give `ambiguous`.
`review` flags a stock or source transfer when an HD or loose alternative
exists. `unobserved` means no matching bytes transferred. `unindexed` means the
supported visual indexes and loose list had no matching entry. Check cached
resources and the native mount configuration before diagnosing a fallback.
Only a draw trace can confirm what appeared on screen.

## Routes

| Path | Serves |
|---|---|
| `/native/` | Page: `#canvas` (HWND, the only visible and focusable element) and a hidden `#draw` (offscreen canvas for `present=draw`) |
| `/native/native-boot.mjs`, `/native/native.css` | Boot script and style (`public/native/`) |
| `/native/config.json` | Ready state, edition, entry module, cfg names present, launcher arguments, relay URL, `bootId`, and optional `udpAllow`, `selectedServer`, `memory64` |
| `/native/resolve?name=<host>` | IPv4 lookup for `SWG_UDP_RESOLVE`, filtered by the active relay policy (pinned server or loopback/RFC 1918 + `SWG_UDP_ALLOW`) |
| `POST /native/perf` | Local frame-telemetry sink (`?perf=1` only; allow-listed JSONL written to `SWG_NATIVE_PERF_DIR` / `runtime/perf/`) |
| `/native/<file>` | App files, allow-listed by a one-level scan at startup: names `[A-Za-z0-9_][A-Za-z0-9_.-]*.(mjs\|js\|wasm)`, regular files only |
| `/native/cfg/<name>` | Edition-specific snapshot of approved configuration files, including a generated `historical.cfg` when applicable and an in-memory `login.cfg` override when a server is selected on `/`. At most 1 MiB per file, single Range supported |
| `/native/archive/manifest` | `{version:1, edition, files:[{name,id,bytes,priority}]}` plus optional HD `loose` entries. IDs are opaque 32-hex HMAC-SHA256 digests keyed by `runtime/native-archive-id.key` (or `SWG_NATIVE_ID_KEY`) with per-process random fallback |
| `/native/archive/<id>` | Exactly one explicit `Range: bytes=a-b`, at most 512 KiB, `b` inside the file. 206 with `Content-Range`. Otherwise 416 |

Archive requests need `X-SWG-Archive: range-v1`. This matches the native OsFile replacement, which issues synchronous
worker XHRs to `/native/archive/<id>`.

## Boot sequence

`native-boot.mjs` follows the boot harness. It checks `crossOriginIsolated` and reads `config.json` and the archive
manifest. Then it instantiates the module with the display options above and
`SWG_UDP_RELAY_URL=ws://127.0.0.1:<port>/udp` (the key `library_swg_winsock.js` reads), with `locateFile` under
`/native/`. When a server was chosen on `/` with **Use server for play** (`POST /api/select-server`), `config.json` includes `selectedServer`, narrows `udpAllow` to the pinned login IP (and any explicitly approved game-server IP from `POST /api/allow-server`), and `/native/cfg/login.cfg` (plus `client.cfg` `.include "login.cfg"` precedence) reflects that target in memory without editing disk files. Optional `?perf=1` loads `/native/native-perf.mjs` and posts allow-listed frame records to `POST /native/perf`. It writes the cfgs
into `/swg`, mounts IDBFS at `/profile` and syncs it in. It binds the sealed archive catalog (`_swg_archive_add` /
`_seal`), changes directory to `/swg` and calls `callMain` with the validated arguments for the same boot.
HD starts with `-- @custom.cfg @remaster_gfx.cfg`, as the native launchers do. `nextgen.cfg` is staged and
writable for the options page but is not passed as `@nextgen.cfg`. HD draws at the window's real pixels,
at most the installed resolution, and scales the interface with the height so the options window fits
(page-written `@display_fit.cfg`). Saved window layouts follow the size: one copy per size is kept and
a new size gets the nearest layout carried over;
`?render=WxH` picks a size and wins; `?render=install` keeps the installed resolution.
For anisotropic filtering, the last loaded `[NextGen/Renderer]` setting wins across loaded `@files` (for example, `remaster_gfx.cfg` overrides `custom.cfg`; `nextgen.cfg` is not passed as `@nextgen.cfg` at launch).
Open `/native/#graphics` for [one-launch graphics profiles](ARCHITECTURE-64BIT.md#optional-native-terrain-profile).
**Remastered terrain** requests 16× filtering, ground blending and outdoor lighting.
**HD materials & lighting** adds foliage, building surfaces, window and lamp lighting on compatible builds.
Actual filtering and frame rate depend on the device. Choose **Installed settings** or press Escape to
keep your existing preferences. Historical Preservation skips both enhanced profiles.

Historical starts with `--` and appends `@historical.cfg` when the gateway supplies the stock mount list.
A build without the archive
exports can still boot. With no adapter or no catalog, the browser tab indicates that game archives are unavailable
and the console and exit message give the reason. This does not verify game data access. With a supplied catalog,
an incomplete adapter or a failed archive registration stops startup before the native client runs.
The profile is synced out on exit and on `pagehide`.

## Per-edition profile layout and HD launch args

- **Namespace derivation:** `lib/native-app.js` derives an opaque per-edition namespace as
  `swg-v1-<edition>-<sha256(realpath(folder))[0..12]>`. Local filesystem paths never leave the
  gateway, and `historical` and `hd` installs (or separate game folders) stay isolated.
  `source` shares the `hd` name, so settings stay when HD packs are added or removed.
- **`SWGUSERFS` at `/swg`:** When `Module.SWGUSERFS.attach` and `profileNamespace` are present,
  `attachUserProfile()` in `public/native/boot.mjs` attaches `SWGUSERFS`
  (`native/platform/wasm/userfs/library_swg_userfs.js`) at `/swg` with `namespace: profileNamespace`
  and the fetched cfg `inputs`. `SWGUSERFS` persists client writes to IndexedDB, preserves
  case-insensitive NTFS-style lookups, bumps `swg_userfs_generation` for `OsFile`, and hosts the
  `native-screenshots.mjs` `onFileWritten` hook.
- **`IDBFS` at `/profile-<ns>`:** When `Module.IDBFS` and `FS.symlink` are available with a
  `profileNamespace`, `attachUserProfile()` creates `/profile-<profileNamespace>`, mounts `IDBFS`
  there, and symlinks `/profile` to `/profile-<profileNamespace>` so registry data persists per
  edition without sharing a global `/profile` store. Without `FS.symlink` or a namespace, it falls
  back to mounting `IDBFS` directly at `/profile`. Both stores sync in before `callMain()` and flush
  on exit and `pagehide`.
- **Boot telemetry:** `public/native/boot.mjs` records stage timings, `profileMode`
  (`userfs+idbfs`, `userfs`, or `idbfs`), `edition`, `present`, `memory64`, `archiveCount`, and
  `cfgCount` on `globalThis.__swgBootTelemetry` with allow-listed fields only.
- **HD args (no `@nextgen.cfg`):** `historical` launches pass `['--']` and expose only the 6 stock
  cfgs (`client.cfg`, `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg`, `user.cfg`). `hd`
  launches add `custom.cfg`, `remaster_gfx.cfg`, and `nextgen.cfg` to the cfg allow-list, start with
  `['--', '@custom.cfg', '@remaster_gfx.cfg']`, and never pass
  `'@nextgen.cfg'` (as the native launchers; `nextgen.cfg` stays staged and writable). For HD launches below the installed size, `public/native/boot.mjs` appends a page-written `@display_fit.cfg` (reserved root name) setting `[ClientGraphics] screenWidth/screenHeight` to stage CSS size × `devicePixelRatio` (at most the installed size) and `[ClientUserInterface] uiScalingFactor` in proportion to the height (`?render=WxH` picks a size and wins; saved window layouts are carried to the start size, since CuiSettings `load_form_0006` resets them on any size mismatch; Historical keeps `options.cfg`). `checkLaunch()` and `sameLaunch()` enforce this
  contract before `callMain()`, and `X-Swg-Boot` pins manifest, cfg, and optional
  `/native/terrain.cfg` / `/native/materials.cfg` fetches (missing or mismatched returns `409`) to
  the same `bootId`.

## Security model

- Every request still passes the gateway's checks first: peer 127.0.0.1 and `Host` exactly `127.0.0.1:<port>`.
  The handler repeats them. It also requires the local address to be 127.0.0.1, any `Origin` to be
  `http://127.0.0.1:<port>`, and `Sec-Fetch-Site` to be `same-origin` (or `none` only for the page navigation).
  It accepts GET only except `POST /native/perf` (`application/json`, strict field allow-list). Duplicate `Host`, `X-SWG-Boot`, `X-SWG-Archive`, or `Range` headers return 400.
- `/native` responses carry COOP `same-origin`, COEP `require-corp`, CORP `same-origin`, `nosniff`, `no-referrer`,
  `private, no-store` and the CSP `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self';
  connect-src 'self' ws://127.0.0.1:<port> wss://127.0.0.1:<port>; style-src 'self'; base-uri 'none'; form-action
  'none'; frame-ancestors 'none'; object-src 'none'`. No inline script or style, and no `unsafe-eval`. Other routes
  keep their existing headers.
- No path comes from the client. App files are looked up in the startup allow-list. Cfgs come from a fixed name list
  joined to the folder `GameFiles` has selected. Archives are reached only through opaque ids from the current catalog.
  Anything else returns 404. HD packs, `loose.json` files and app files must match their pins; every read checks that the file is still the same.
- The local gateway sets `followGame` (`lib/player-archives.js`): the client gets what the native program would use. It starts at `client.cfg`,
  follows its includes and serves the archives the `[SharedFile]` lines name, with their priorities, plus the archives listed inside a mounted `.toc`.
  Any server's archives work; no name is required. Upper and lower case in names do not matter. Like the native program, it skips a search line whose
  file is absent or whose priority is above `maxSearchPriority`. Without HD this is the `source` edition; `hd` adds the packs, which always have to match
  their pins. `indices.json` is only a reference for these archives, and the gateway starts without it.
- Folder choice (`lib/game-files.js`, `native: true` when a native app is installed): any folder the client can start from is accepted. The browser
  view's own checks only leave a `note`. A link to the folder, or to an archive or settings file in it, is followed once to the real file; a folder one
  level too high or too low leads to the game folder. On Windows it may be in a share (`\\computer\share\SWG`) or on a network drive. A folder without a usable `client.cfg` is refused with the names of the missing files.
- 409 before the start, where the native program would stop too: `archives` (an archive a `.toc` needs is absent; named), `damaged` (named), `noMounts`.
- `X-SWG-Game-Files` on the manifest is URI-encoded JSON: `clash` (names that differ only in case; one is used), `skipped` (names the client cannot
  open), `altered` (differ from the pins), `serverTable` (no server archive has the table without which this client stops). The page says the first
  two while the game runs, and all of them if it stops.
- Still not accepted: paths outside the game folder in settings files, names with other characters than `a-z 0-9 _ . -`, archives of 2 GiB or more, more than
  512 archives, settings files over 1 MiB.
- Separate game files in the folder (`texture/x.dds`) win over every archive, as in the native program. The manifest lists them in `playerFiles`: names
  in subfolders with a file type the game's own archives hold, at most 3,584, never from `profiles/` or `screenshots/`. Folders of `searchPath` lines
  count too if they are in the game folder and no archive has a higher priority. `looseMore` in `X-SWG-Game-Files` counts what did not fit.
  `loose.json` is not used then.
- Catalog admission mirrors the archive adapter. Only rows for the chosen edition are included: `historical` = stock only (excluding `source` and `hd` rows);
  `hd` adds `source` (when present in the install and pinned) and `hd` rows; the GameFiles `historical`/`hd` choice maps directly. Server and seasonal `source` archives are not part of the clean HD packs: without `swgsource_3.0.tre`, SWG Source servers are missing server-specific strings, objects, and datatables (which come from that server's own files); without `disable_wayfar_dearic_snow.tre`, Wayfar and Dearic show the default Life Day / winter snow ground textures rather than their normal non-snow ground (desert sand in Wayfar). Each file must exist with the pinned size,
  and its pinned head (whole TOCs, TRE headers) and optional index block must match SHA-256. Each Range read checks
  the file's dev/ino/size/mtime/ctime before and after, and a changed file returns 409, never partial bytes.
- With stable HMAC-SHA256 archive IDs (`runtime/native-archive-id.key` / `SWG_NATIVE_ID_KEY`), unchanged files keep the same opaque ID across gateway restarts, edition switches, and catalog rebuilds (retired catalogs retain up to `16,384` entries and both editions are warmed once after restart), while modified files receive new IDs so stale IDs never serve changed bytes. When no key is configured, IDs fall back to per-catalog random tokens and old IDs return 404 on restart or switch.
- The UDP relay enforces same-origin WebSocket handshakes and relays loopback/RFC 1918 (+ optional `SWG_UDP_ALLOW`) by default, or pins exclusively to the server chosen on `/` via **Use server for play** (`/api/select-server`, plus optional one-IP game-server approval via `/api/allow-server`), with bounded session/peer/fragment/queue limits and [graceful Close drain](NATIVE-HTTP-API.md#bounds-opcodes-and-error-semantics) on opcode `8`.

## Checks

`test/native-app.test.js` uses temp dirs with synthetic files. It covers the 404 when the route is off, the headers,
the allow-list, path traversal, symlinks, cfg Range, archive Range bytes against a synthetic TRE, the 416 cases, edition
switching, changed files, foreign Origin/Host/Sec-Fetch-Site, POST, boot-side catalog binding, and both display
contracts (Module options, hidden `#draw`, a single focusable `#canvas`, no page-side context, transfer or overlay).

For an optional 4K layout check, run `node tools/check-native-viewport.mjs --chromium "$CHROMIUM"`,
where `CHROMIUM` is the absolute path to a local Chromium executable, or a launcher
that passes Chromium's control pipes through.
The check creates a temporary browser profile and an empty game folder, then serves the real
native page on loopback with a module that draws nothing. It checks both display modes during
startup, scrolling, resizing, and exit at 100%, 125%, 150%, and 200% scaling. It requires
no game files or browser automation package and does not verify in-game rendering.

For an end-to-end run, start the gateway as above, then open `http://127.0.0.1:<port>/native/`.

## Publish a local art change for the next refresh

In HD Remaster on a standard Memory64 build, the gateway can pick up an
updated model or texture without restarting the gateway. Reload **the game
tab** to launch a new client. This ends that tab’s session. Another open tab
can finish its session using its earlier files. Historical Preservation skips
these changes. Runtime texture reload commands are unnecessary.

Use a dedicated input folder with only the changed assets, in the same
lowercase relative paths as the originals. This example updates a texture
named `texture/panel.dds` and a mesh named `appearance/parts/panel.msh`.
The app directory is the trusted local folder containing `SwgClient.mjs`,
`SwgClient.wasm` and `indices.json`. Keep it separate from the game install.

```sh
node tools/native-artwork.mjs stage --app ./native-app --from ./changed-art
node tools/native-artwork.mjs status --app ./native-app
```

Each stage replaces the **whole** active artwork selection. The local tool
verifies the files, stores them by digest under `.swg-artwork/blobs` and
atomically switches `.swg-artwork/active.json`. The gateway reads the new
index at manifest time, verifies new payloads and sends only ordinary opaque
file IDs. Reusing an existing loose name replaces that entry in the new
launch. The original installation and archive pins stay unchanged.

To restore the installed assets, run the command below and refresh again.

```sh
node tools/native-artwork.mjs clear --app ./native-app
```

Use trusted assets and a local filesystem supporting hard links and atomic
renames. Only regular DDS textures and MESH files are accepted. The maximum
per update file is 4 MiB. The merged loose catalog must fit 1,024 files and
32 MiB, including existing HD sidecars. The gateway retains up to 8,192 new
file handles per selection. Restart the gateway after closing active clients
if you exhaust that limit. Keep the previous blobs while tabs may still
request them. A failed stage leaves the previous selection active.

Check refresh behavior in a temporary, muted Chromium profile. Replace the
executable path with an absolute path on your machine.

```sh
node tools/check-native-refresh.mjs --chromium /usr/bin/chromium
```

Both browser checks use `tools/native-browser.mjs` to control their own
temporary Chromium process over a private pipe. The helper is a shared
module and takes no command-line arguments. The refresh and unit tests share
`tools/native-environment-fixture.mjs`, a Memory64 fixture with synthetic
capability markers. It has no command-line options or game data.

The test starts one local gateway, loads a tiny Memory64 module, changes
both asset types, reads the old versions in a second tab and verifies rollback
and Historical isolation. It then opens the graphics dialog in a third tab,
checks focus, clicks the options and presses Escape across five window sizes.
It compares the mounted settings and the final launch argument against the
gateway presets. Generated fixtures exercise delivery and launch behavior.
A real game scene is still needed to judge the lighting.

### Select artwork from an installed HD release

To use existing release files, provide the absolute path to the
**settings file** that [`tools/hd-library.mjs`](TOOLS-CLI-REFERENCE.md#toolshd-librarymjs) wrote for them and the exact lowercase names to include. For example,
this selects one Core or Full texture in Theed.

```sh
node tools/stage-release-artwork.mjs --app ./native-app --library "$SWG_HD_LIBRARY" texture/thed_column_2tone.dds
```

Use the settings file made on this machine. The selector only
reads that HD library. It never searches the stock folder or adds files
that were not named. Check dependencies first. A replacement mesh may need
HD shaders on the destination client. Missing members, invalid libraries
and oversized selections leave the previous selection in place. A successful
command replaces the whole selection. Reload the HD game tab to use it.

### Index existing GitHub release files

Use `tools/index-release-artwork.mjs` to describe selected files by
archive name and byte range. It reads the same settings file.
The result contains release metadata and per-file digests. It includes
no artwork bytes, local paths or download links.

```sh
node tools/index-release-artwork.mjs --library "$SWG_HD_LIBRARY" texture/thed_column_2tone.dds > candidate.json
```

Keep the last working index until the command succeeds. Generate the
candidate separately and check the tag and selected paths before publishing.
A checked Starter set can only select Starter files.

On your HTTPS update host, publish the successful candidate as
`active.json`. This version 2 index replaces the entire update selection.
The gateway reads only the specified ranges from the pinned GitHub release,
accepts GitHub's release CDN redirects, checks exact offsets and lengths and
verifies the decoded SHA-256 for every member. A server that ignores ranges
cannot trigger a full TRE download. No second copy of the artwork needs
hosting. The small index still needs an HTTPS host you control.

Use an empty `files` array with the same version and tag to withdraw the
update. Each refresh fetches the index again. An unchanged model or texture
does not need another download, even if its archive name has changed.
This also works when switching between the two index formats at one address.
The release tag must be supported by the installed gateway. Changing an
executable, a shader or the release catalog still needs a client update.

### Try one Theed texture in a running client

The [example index](../examples/theed/active.json) selects just the
Theed column texture. Use your own Memory64 app, game files and normal
display setting. Configure the gateway once in the shell that starts it.

```sh
export SWG_NATIVE_ARTWORK_URL=https://raw.githubusercontent.com/Akilleez-QA/swg-web-client/main/examples/theed/
node server.js --native-app ./native-app
```

Select HD Remaster and load `/native/`. In the network panel, check the
response to `archive/manifest` for `X-SWG-Artwork: current` and
`X-SWG-Artwork-Count: 1`. The first launch reads a 546,012-byte range
from the Core release. Reload the game tab to check for updates again.
This starts a new session. An unchanged selection uses the cached texture.
Clients that already have this exact texture will look the same.

This example follows a public branch. For a fixed test replace `main`
in the URL with the full commit ID you reviewed. GitHub may cache a
branch URL for several minutes. To switch off the example, remove
`SWG_NATIVE_ARTWORK_URL` from the gateway environment and restart it.
Historical Preservation skips the feed in either case.

### Check the GitHub download path

Run this opt-in check from the repository root. It needs internet access
and a temporary directory. It works without a game installation or server.

```sh
node tools/check-release-artwork.mjs --github
```

The check uses two built-in publisher indexes for Theed. It reads a real
arch texture from Starter and adds a column texture and building mesh from
Core. Expect 2,117,262 archive bytes across these two steps. A warm start,
simulated outage, withdrawal and restore each use zero archive bytes.
The check removes its temporary cache on exit. It tests delivery and cache
behavior. Use the full client with matching game data to check rendering.

To check your own publisher, set `SWG_NATIVE_ARTWORK_URL` to the trusted
directory first, as in the Theed example. Run this before connecting a
game client.

```sh
node tools/check-release-artwork.mjs --configured
```

This starts with a separate, empty cache. It reads and verifies the
published files, checks for an identical selection on a second launch,
then simulates an offline launch. The count of network requests includes
redirects. The decoded byte count describes the selected files, including
paths that share the same data. A publisher change or outage during the
second launch fails the check. Rerun against a stable publication.
The check leaves the game installation and gateway cache untouched.

### Prepare a static update folder

Use a separate publisher app directory to stage the assets you intend to
distribute. Export into an empty directory outside the app, or a previous
export made by this tool.

```sh
node tools/export-native-artwork.mjs --app ./publisher-app --to ./public-art
```

The output consists of `active.json` and content-addressed files under
`blobs/`. Publish only this directory. Keep existing digest files available
and publish the index last. The exporter retains old blobs so a client can
finish a download that began before publication. To withdraw the changes,
run `clear` on the publisher selection and export again. Removing files from
the index does not erase old blobs from the web host.

### Pick up a published change by refreshing the game tab

An operator can point the local gateway at one trusted HTTPS directory.
Serve `active.json` directly with identity encoding. A version 1 export
also requires `blobs/<sha256>` on that host. A version 2 release index
uses GitHub for the archived bytes. Neither format accepts arbitrary source
URLs from the index. Use a static host that serves your files without login
pages or redirects. No game account details are sent.

```sh
SWG_NATIVE_APP=./native-app SWG_NATIVE_ARTWORK_URL=https://updates.example.org/art/ node server.js
```

At a **fresh 64-bit HD launch**, the gateway checks the index, downloads
only missing digests (up to four at a time) and verifies each file before
switching the selection. A refresh restarts that tab and ends its current
session. Nothing changes mid-session. Historical Preservation never requests updates. Leave the variable unset
to use the local staging command.

Each address gets a separate cache in `.swg-feeds` under the native app.
A feed takes precedence over the local selection. If the host is
unreachable or the next release fails verification, the gateway uses the
last verified selection for that address. On the first launch it uses the
installed files. If the update cache is missing or damaged, a warning
appears and the client uses the installed files. Close all tabs and the
gateway before moving a damaged cache aside. A publisher can
withdraw an update by publishing a valid empty index.

Only enable this for a publisher you trust to supply native game assets.
The hashes check the transfer against the publisher’s index. A valid hash
does not establish that a mesh is compatible with your shaders. Install the
required base game and HD dependencies first. This path is for small
changes under 32 MiB. Install complete TRE archives with the HD library tool.

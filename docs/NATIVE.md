# Native client route (/native)

The gateway can serve the native SwgClient compiled to WebAssembly. The player opens one local page,
`http://127.0.0.1:<port>/native/`, and the native client runs there against the chosen game server through the
`/udp` relay.

There is no ready-made build in this repository. This page is for people who have built the client themselves; see
[native/README.md](../native/README.md) for what that needs.

## Turning it on

The route is off unless an app directory is configured:

```sh
SWG_NATIVE_APP=/path/to/app node server.js
# or
node server.js --native-app /path/to/app
```

The app directory holds the Emscripten output (`SwgClient.mjs`, `SwgClient.wasm` and any other `.mjs`/`.js`/`.wasm`
files it loads) and, optionally, the archive list `indices.json`, which you [create from your game folder](#create-the-archive-list). Without the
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

`indices.json` names the usual game archives, so that the page can say which of yours differ. The local gateway starts the game without it.
Make one from your game folder:

```sh
npm run pins -- --stock-dir "$GAME_DIR" --out-indices "$APP_DIR/indices.json"
```

The tool reads `client.cfg` and the files it includes, then adds the archives they mount and the
ones the `.toc` files name. Other `.tre` files in the folder are left out. If a named archive is missing, the tool
names it and writes nothing. An existing
list at the output path is replaced.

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
Target 1 source stock#1=none source#3=bounded
Target 2 ambiguous source#3=overlap
```

Target numbers start at 1. Archive numbers start at 0 in `indices.json`.
`bounded` means that completed ranges inside the member covered all its packed
bytes. `overlap` includes neighboring bytes that may come from read-ahead.
Partial reads and transfers from several candidates also give `ambiguous`.
`review` flags a stock transfer when a source or separate-file alternative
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
| `/native/cfg/<name>` | Snapshot of approved configuration files, including a generated `historical.cfg` when applicable and an in-memory `login.cfg` override when a server is selected on `/`. At most 1 MiB per file, single Range supported |
| `/native/archive/manifest` | `{version:1, edition, files:[{name,id,bytes,priority}]}` plus optional `playerFiles` entries. IDs are opaque 32-hex HMAC-SHA256 digests keyed by `runtime/native-archive-id.key` (or `SWG_NATIVE_ID_KEY`) with per-process random fallback |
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
With the local gateway the client starts with `--`, as the desktop client does without extra files.
The strict stock setup (`historical`, without `followGame`) appends `@historical.cfg` when the gateway supplies the stock mount list.
A build without the archive
exports can still boot. With no adapter or no catalog, the browser tab indicates that game archives are unavailable
and the console and exit message give the reason. This does not verify game data access. With a supplied catalog,
an incomplete adapter or a failed archive registration stops startup before the native client runs.
The profile is synced out on exit and on `pagehide`.

## Profile layout and launch arguments

- **Namespace derivation:** `lib/native-app.js` derives an opaque namespace as
  `swg-v1-<edition>-<sha256(realpath(folder))[0..12]>`. Local filesystem paths never leave the
  gateway, and separate game folders stay isolated.
  The local gateway (`source`) keeps the name that earlier versions gave it, so saved settings are found again.
- **`SWGUSERFS` at `/swg`:** When `Module.SWGUSERFS.attach` and `profileNamespace` are present,
  `attachUserProfile()` in `public/native/boot.mjs` attaches `SWGUSERFS`
  (`native/platform/wasm/userfs/library_swg_userfs.js`) at `/swg` with `namespace: profileNamespace`
  and the fetched cfg `inputs`. `SWGUSERFS` persists client writes to IndexedDB, preserves
  case-insensitive NTFS-style lookups, bumps `swg_userfs_generation` for `OsFile`, and hosts the
  `native-screenshots.mjs` `onFileWritten` hook.
- **`IDBFS` at `/profile-<ns>`:** When `Module.IDBFS` and `FS.symlink` are available with a
  `profileNamespace`, `attachUserProfile()` creates `/profile-<profileNamespace>`, mounts `IDBFS`
  there, and symlinks `/profile` to `/profile-<profileNamespace>` so registry data persists per
  game folder without sharing a global `/profile` store. Without `FS.symlink` or a namespace, it falls
  back to mounting `IDBFS` directly at `/profile`. Both stores sync in before `callMain()` and flush
  on exit and `pagehide`.
- **Boot telemetry:** `public/native/boot.mjs` records stage timings, `profileMode`
  (`userfs+idbfs`, `userfs`, or `idbfs`), `edition`, `present`, `memory64`, `archiveCount`, and
  `cfgCount` on `globalThis.__swgBootTelemetry` with allow-listed fields only.
- **Arguments and settings files:** a start passes `['--']`. The gateway serves the 6 stock cfgs (`client.cfg`,
  `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg`, `user.cfg`), and two further files (`CFG_NAMES`) when the
  player's own `client.cfg` includes them. `checkLaunch()` and `sameLaunch()` enforce this contract before
  `callMain()`, and `X-Swg-Boot` pins manifest and cfg fetches to the same `bootId`.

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
- No path comes from the client. App files are looked up in the startup allow-list. Cfgs come from a fixed name list
  joined to the folder `GameFiles` has selected. Archives are reached only through opaque ids from the current catalog.
  Anything else returns 404. Every read checks that the file is still the same.
- The local gateway sets `followGame` (`lib/player-archives.js`): the client gets what the native program would use. It starts at `client.cfg`,
  follows its includes and serves the archives the `[SharedFile]` lines name, with their priorities, plus the archives listed inside a mounted `.toc`.
  Any server's archives work; no name is required. Upper and lower case in names do not matter. Like the native program, it skips a search line whose
  file is absent or whose priority is above `maxSearchPriority`. This is the `source` edition. `indices.json` is only a reference for these archives, and the gateway starts without it.
- Folder choice (`lib/game-files.js`, `native: true` when a native app is installed): any folder the client can start from is accepted. The browser
  view's own checks only leave a `note`. A link to the folder, or to an archive or settings file in it, is followed once to the real file; a folder one
  level too high or too low leads to the game folder. On Windows it may be in a share (`\\computer\share\SWG`) or on a network drive. A folder without a usable `client.cfg` is refused with the names of the missing files.
- 409 before the start, where the native program would stop too: `archives` (an archive a `.toc` needs is absent, or the `.toc` that lists `datatables/manifest/skufree.iff`; named, and by the start page before that), `damaged` (named), `noMounts`.
- `X-SWG-Game-Files` on the manifest is URI-encoded JSON: `clash` (names that differ only in case; one is used), `skipped` (names the client cannot
  open), `altered` (differ from the pins), `serverTable` (no server archive has the table without which this client stops). The page says the first
  two while the game runs, and all of them if it stops.
- Still not accepted: paths outside the game folder in settings files, names with other characters than `a-z 0-9 _ . -`, archives of 2 GiB or more, more than
  512 archives, settings files over 1 MiB.
- Separate game files in the folder (`texture/x.dds`) win over every archive, as in the native program. The manifest lists them in `playerFiles`: names
  in subfolders with a file type the game's own archives hold, at most 3,584, never from `profiles/` or `screenshots/`. Folders of `searchPath` lines
  count too if they are in the game folder and no archive has a higher priority. `looseMore` in `X-SWG-Game-Files` counts what did not fit.
- Catalog admission mirrors the archive adapter. `historical` takes `stock` rows only; `source` adds the server's rows. Without `swgsource_3.0.tre`, SWG Source servers are missing server-specific strings, objects, and datatables (which come from that server's own files); without `disable_wayfar_dearic_snow.tre`, Wayfar and Dearic show the default Life Day / winter snow ground textures rather than their normal non-snow ground (desert sand in Wayfar). Each file must exist with the pinned size,
  and its pinned head (whole TOCs, TRE headers) and optional index block must match SHA-256. Each Range read checks
  the file's dev/ino/size/mtime/ctime before and after, and a changed file returns 409, never partial bytes.
- With stable HMAC-SHA256 archive IDs (`runtime/native-archive-id.key` / `SWG_NATIVE_ID_KEY`), unchanged files keep the same opaque ID across gateway restarts, folder changes, and catalog rebuilds (retired catalogs retain up to `16,384` entries and the catalog is warmed once after restart), while modified files receive new IDs so stale IDs never serve changed bytes. When no key is configured, IDs fall back to per-catalog random tokens and old IDs return 404 on restart or switch.
- The UDP relay enforces same-origin WebSocket handshakes and relays loopback/RFC 1918 (+ optional `SWG_UDP_ALLOW`) by default, or pins exclusively to the server chosen on `/` via **Use server for play** (`/api/select-server`, plus optional one-IP game-server approval via `/api/allow-server`), with bounded session/peer/fragment/queue limits and [graceful Close drain](NATIVE-HTTP-API.md#bounds-opcodes-and-error-semantics) on opcode `8`.

## Checks

`test/native-app.test.js` uses temp dirs with synthetic files. It covers the 404 when the route is off, the headers,
the allow-list, path traversal, symlinks, cfg Range, archive Range bytes against a synthetic TRE, the 416 cases, a change of
the game folder, changed files, foreign Origin/Host/Sec-Fetch-Site, POST, boot-side catalog binding, and both display
contracts (Module options, hidden `#draw`, a single focusable `#canvas`, no page-side context, transfer or overlay).

For an optional 4K layout check, run `node tools/check-native-viewport.mjs --chromium "$CHROMIUM"`,
where `CHROMIUM` is the absolute path to a local Chromium executable, or a launcher
that passes Chromium's control pipes through.
The check creates a temporary browser profile and an empty game folder, then serves the real
native page on loopback with a module that draws nothing. It checks both display modes during
startup, scrolling, resizing, and exit at 100%, 125%, 150%, and 200% scaling. It requires
no game files or browser automation package and does not verify in-game rendering.

For an end-to-end run, start the gateway as above, then open `http://127.0.0.1:<port>/native/`.

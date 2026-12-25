# Native HTTP & WebSocket API Contract

Concise reference for the opt-in native WebAssembly client routes (`/native`, `/native/*`) and the UDP-over-WebSocket relay (`/udp`) served by `swg-web-client`.

Related docs: [NATIVE.md](NATIVE.md), [NATIVE-MODULES.md](NATIVE-MODULES.md), [SECURITY-ISOLATION.md](SECURITY-ISOLATION.md), [TESTING-AND-BENCH.md](TESTING-AND-BENCH.md).

Source of truth: [server.js](../server.js), [native-app.js](../lib/native-app.js), [native-historical.js](../lib/native-historical.js), [udp-relay.js](../lib/udp-relay.js), and [native-api-schemas.test.js](../test/native-api-schemas.test.js).

## Activation & Availability

| Feature | Gate | When disabled |
|---|---|---|
| `/native`, `/native/*` | `--native-app <dir>` or `SWG_NATIVE_APP` | Standard gateway `404` JSON `{ "error": "missing" }` without COOP/COEP headers |
| `/udp` WebSocket relay | Always attached | N/A |
| Coverage capture | `--native-coverage <watch.json>` (requires native app) | Off; adds **no** HTTP or WebSocket fields |
| Artwork feed | `SWG_NATIVE_ARTWORK_URL` (requires native app, HD Memory64 launch, matching `X-SWG-Boot`) | Local staged updates only; `X-SWG-Artwork` / `X-SWG-Artwork-Count` headers emitted when `feed \|\| update.count` |
| Perf frame log (`POST /native/perf`) | `SWG_NATIVE_PERF_DIR` (default `runtime/perf/` when native app is active) | `404` JSON `{ "error": "missing" }` when `perfDir` is unset |
| Stable archive IDs | `SWG_NATIVE_ID_KEY` (default `runtime/native-archive-id.key`, created mode `0600`) | Falls back to per-process `randomBytes(16)` IDs |
| Change between Classic and HD while playing | `SWG_EDITION_BUTTON=1` (off by default, a test setting; needs the complete HD files). Known fault: the game can hang on a planet change | The edition is chosen before the start; a choice in the game's options counts from the next start |

The gateway binds to `127.0.0.1:<port>` (`SWG_WEB_PORT` or `package.json` `config.webPort`). `SWG_NATIVE_PRESENT` selects `draw` (default) or `canvas`; any other value throws at startup.

## Security Checks & Response Headers

Every `/native` and `/native/*` request passes the gateway check first, then the native route handler check:

1. **Loopback, duplicate `Host` & `Host`:** `req.socket.remoteAddress === '127.0.0.1'` (and `req.socket.localAddress === '127.0.0.1'` inside `nativeRoute`), at most one raw `Host` header field per RFC 9110 §7.2 (`hasDuplicateHost(req)` scans `req.rawHeaders` case-insensitively and rejects duplicates with `400 { "error": "invalid" }`), and exact `Host === 127.0.0.1:<port>`.
2. **Origin:** if present, `Origin === http://127.0.0.1:<port>`.
3. **Fetch Metadata:** if present, `Sec-Fetch-Site === 'same-origin'`, except `GET /native/` which also permits `Sec-Fetch-Site: none`.
4. **Method:** `GET` only on all routes except `POST /native/perf`. Other methods return `405 { "error": "method" }` with `Allow: GET` (or `Allow: POST` on `/native/perf`).

Failure of loopback, exact `Host`, `Origin`, or `Sec-Fetch-Site` checks returns `403 { "error": "origin" }`; duplicate `Host` returns `400 { "error": "invalid" }`; uncaught errors in [server.js](../server.js) (such as `500 { "error": "internal" }`) also attach `nativeHeaders(port)` for `/native` and `/native/*` when `!res.destroyed`.

All `/native` and `/native/*` responses (including outer-guard `400`/`403` and uncaught `500` responses) carry these headers from `nativeHeaders(port)`:

| Header | Value |
|---|---|
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Embedder-Policy` | `require-corp` |
| `Cross-Origin-Resource-Policy` | `same-origin` |
| `Content-Security-Policy` | `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self' ws://127.0.0.1:<port> wss://127.0.0.1:<port>; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `Cache-Control` | `private, no-store` |

JSON responses use `Content-Type: application/json` and `Content-Length`. No endpoint ever returns host filesystem paths, backslashes, or sidecar files (`indices.json`, `loose.json`).

## Route Summary

Query strings are ignored when matching HTTP paths (`req.url.split('?')[0]`).

| Route | Status codes | `Content-Type` | Purpose |
|---|---|---|---|
| `GET /native` | `308`, `403`, `405` | `text/plain` | Redirects via `Location: /native/` (empty body) |
| `GET /native/` | `200`, `403`, `404`, `405` | `text/html; charset=utf-8` | Serves [index.html](../public/native/index.html) (`#canvas`, hidden `#draw`, `#status`) |
| `GET /native/native-*.mjs` | `200`, `403`, `404`, `405` | `text/javascript` | Built-in ES modules from `OWN` allow-list |
| `GET /native/native.css` | `200`, `403`, `404`, `405` | `text/css` | Page stylesheet [native.css](../public/native/native.css) |
| `GET /native/THIRD-PARTY-NOTICES.txt` | `200`, `403`, `404`, `405` | `text/plain; charset=utf-8` | Third-party notices ([THIRD-PARTY-NOTICES.txt](../THIRD-PARTY-NOTICES.txt); read from `SWG_NATIVE_APP` if present, else repo root; outside `OWN` and `scanApp()`) |
| `GET /native/COPYING.LGPLv2.1` | `200`, `403`, `404`, `405` | `text/plain; charset=utf-8` | Full LGPL v2.1 text ([COPYING.LGPLv2.1](../COPYING.LGPLv2.1); read from `SWG_NATIVE_APP` if present, else repo root; outside `OWN` and `scanApp()`) |
| `GET /native/config.json` | `200`, `403`, `405`, `409` | `application/json` | Committing launch config (mints/rotates `bootId`) |
| `GET /native/status.json` | `200`, `403`, `405`, `409` | `application/json` | Read-only launch metadata (never rotates `bootId`) |
| `GET /native/udp-stats.json` | `200`, `403`, `405` | `application/json` | Sanitized live UDP relay counters |
| `GET /native/resolve?name=<host>` | `200`, `400`, `403`, `404`, `405`, `429` | `application/json` | IPv4 addresses for the shim's `SWG_UDP_RESOLVE`, filtered by the effective relay policy (pinned `selectedServer` if set, else loopback, RFC 1918, `SWG_UDP_ALLOW`; short-circuits `[selected.ip]` for `selected.host` and records a blocked DNS IP via `onBlockedResolve`); one `name` (DNS syntax, at most 253 chars, not numeric), 3 s timeout, at most 8 answers, 20-request burst refilled every 500 ms, max `2` in flight |
| `POST /native/perf` | `204`, `400`, `403`, `404`, `405`, `415`, `500`, `507` | `application/json` (`text/plain; charset=utf-8` empty on `204`) | Frame telemetry sink (`?perf=1` only): `application/json`, ≤ 256 KiB, ≤ 600 allow-listed lines/POST; appends JSONL to `perfDir` (≤ 64 MiB/file, ≤ 512 files, mode `0600`) |
| `GET /native/<app-file>` | `200`, `403`, `404`, `405`, `409` | `text/javascript` or `application/wasm` | Startup-scanned Emscripten files from `SWG_NATIVE_APP` (`409` on open-time identity mismatch; supports `ETag` / `304`) |
| `GET /native/terrain.cfg` | `200`, `403`, `404`, `405`, `409` | `text/plain; charset=utf-8` | Generated HD terrain profile (≤ 1 KiB, requires `X-SWG-Boot`; sets `X-SWG-Materials: 1` if compatible; `404` `{ "error": "unavailable" }`) |
| `GET /native/materials.cfg` | `200`, `403`, `404`, `405`, `409` | `text/plain; charset=utf-8` | Generated HD terrain + 23 material/lighting switches (≤ 1 KiB, requires `X-SWG-Boot`; sets `X-SWG-Materials: 1`; `404` `{ "error": "unavailable" }`) |
| `GET /native/cfg/<name>` | `200`, `206`, `403`, `404`, `405`, `409`, `416` | `text/plain; charset=utf-8` | Snapshot config file (≤ 1 MiB, single `Range`; `login.cfg` / `client.cfg` overridden in memory when a server is selected) |
| `GET /native/archive/manifest` | `200`, `403`, `405`, `409`, `416`, `503` | `application/json` (or `application/octet-stream` on `403`/`416`/bad boot or post-artwork change `409`) | Pinned archive catalog with opaque 32-hex IDs (HMAC-SHA256 when key is configured; random fallback) |
| `GET /native/archive/<id>` | `206`, `403`, `404`, `405`, `409`, `416` | `application/octet-stream` | Bounded single-range read (≤ 512 KiB) of pinned archive or loose asset |
| `GET /native/<other>` | `404` | `application/json` | `{ "error": "missing" }` |
| `GET/POST /api/select-server` | `200`, `400`, `403`, `409` | `application/json` | Single-target server selection; `POST` requires one-time page `token` from root `GET /` |
| `POST /api/allow-server` | `200`, `400`, `403`, `409` | `application/json` | Approves one blocked game-server IPv4 (`connectionIp`) for the active `selectedServer` (requires one-time page `token`) |
| `WS /udp` | `101`, `400`, `403`, `404`, `503` | Binary RFC 6455 frames | UDPv4 datagram relay: loopback/RFC 1918 (+ optional `SWG_UDP_ALLOW`), or pinned exclusively to `selectedServer` (+ approved `connectionIp`) |

Every `/native` and `/native/*` route may also emit `400 { "error": "invalid" }` on duplicate `Host`, `X-SWG-Boot`, `X-SWG-Archive`, or `Range` headers and `500 { "error": "internal" }` on uncaught gateway errors (both with `nativeHeaders(port)`).

## Built-in Assets (`OWN` Allow-List)

`OWN` in [native-app.js](../lib/native-app.js) maps exact route filenames to `public/native/` sources and takes precedence over `SWG_NATIVE_APP` scanning:

| Route | Source | `Content-Type` |
|---|---|---|
| `/native/native-audio-zones.mjs` | [audio-zones.mjs](../public/native/audio-zones.mjs) | `text/javascript` |
| `/native/native-boot.mjs` | [boot.mjs](../public/native/boot.mjs) | `text/javascript` |
| `/native/native-frustum-hiz-cull.mjs` | [frustum-hiz-cull.mjs](../public/native/frustum-hiz-cull.mjs) | `text/javascript` |
| `/native/native-haptics.mjs` | [haptics.mjs](../public/native/haptics.mjs) | `text/javascript` |
| `/native/native-hd-files.mjs` | [hd-files.mjs](../public/native/hd-files.mjs) | `text/javascript` |
| `/native/native-opfs-import.mjs` | [opfs-import.mjs](../public/native/opfs-import.mjs) | `text/javascript` |
| `/native/native-pbr-profile.mjs` | [pbr-profile.mjs](../public/native/pbr-profile.mjs) | `text/javascript` |
| `/native/native-perf.mjs` | [perf.mjs](../public/native/perf.mjs) | `text/javascript` |
| `/native/native-profile-import.mjs` | [profile-import.mjs](../public/native/profile-import.mjs) | `text/javascript` |
| `/native/native-render-graph-slots.mjs` | [render-graph-slots.mjs](../public/native/render-graph-slots.mjs) | `text/javascript` |
| `/native/native-render-graph-v3.mjs` | [render-graph-v3.mjs](../public/native/render-graph-v3.mjs) | `text/javascript` |
| `/native/native-render-graph-v4.mjs` | [render-graph-v4.mjs](../public/native/render-graph-v4.mjs) | `text/javascript` |
| `/native/native-screenshots.mjs` | [screenshots.mjs](../public/native/screenshots.mjs) | `text/javascript` |
| `/native/native-stock.mjs` | [stock.mjs](../public/native/stock.mjs) | `text/javascript` |
| `/native/native-user-files.mjs` | [user-files.mjs](../public/native/user-files.mjs) | `text/javascript` |
| `/native/native.css` | [native.css](../public/native/native.css) | `text/css` |

`/native/` ([index.html](../public/native/index.html)), all `OWN` entries, the fixed license/notice endpoints (`/native/THIRD-PARTY-NOTICES.txt`, `/native/COPYING.LGPLv2.1` from `SWG_NATIVE_APP` with repo-root fallback on `ENOENT`, and `/THIRD-PARTY-NOTICES.txt`, `/COPYING.LGPLv2.1` from repo root in [server.js](../server.js)), and legacy static files in [server.js](../server.js) are read via `readConfinedFile(baseDir, relPath)` in [native-app.js](../lib/native-app.js) (`realpath` root + target confinement, `lstat` regular-file check, `O_NOFOLLOW`, and pre-/post-read 5-tuple `stat` identity check); `nativeRoute` returns `404 { "error": "missing" }` if verification fails.

See [NATIVE-MODULES.md](NATIVE-MODULES.md) for exported symbols and module APIs.

## Emscripten App Files (`/native/<app-file>`)

At startup, `scanApp(appDir)` performs a one-level directory scan:

- Accepts **regular files only** (no subdirectories, no symlinks at open time via `O_NOFOLLOW`).
- Name must match `/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(mjs|js|wasm)$/` and must not appear in `OWN`.
- MIME types: `.mjs` and `.js` → `text/javascript`; `.wasm` → `application/wasm`.
- The configured entry module (default `SwgClient.mjs`) must exist at startup.
- Sidecars `indices.json` and `loose.json` are excluded from the allow-list.
- Responses stream with `200` and `Content-Length: info.size`: already destroyed/ended responses exit immediately, 0-byte files end with `res.end()` without opening a stream, and non-empty files (such as `SwgClient.wasm`) open via `open(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)` and stream via `handle.createReadStream({ start: 0, end: size - 1, autoClose: true })`, `res.once('close', closeStream)`, and `pipeline(stream, res, ...)` to destroy both stream and socket on error or abort without leaking file descriptors. Open-time `lstat`/`fstat` identity mismatch returns `409 { "error": "changed" }`. Missing or non-regular files at request time return `404 { "error": "missing" }`.

## JSON Endpoints

All three JSON status/config endpoints enforce exact key sets (zero extra fields).

### `GET /native/config.json`

Commits the current launch snapshot and mints a new 128-bit hex `bootId` whenever the snapshot fingerprint changes (`sha256(JSON.stringify([profileNamespace, args, wasmStamp, ...(selected ? [udpAllowEntries, selectedKey(selected)] : []), cfgs.map(k => [k, sha256(bytes)])]))`).

**Pre-boot (`ready: false`) — exact 3 keys (`200`):**

```json
{
  "ready": false,
  "edition": null,
  "profileNamespace": null
}
```

**Ready responses contain 10 required keys and up to 3 optional fields (`udpAllow`, `selectedServer`, `memory64`).**

| Key | Type / Bounds | Notes |
|---|---|---|
| `ready` | `true` | Boolean |
| `edition` | `"historical"` \| `"hd"` | Derived from `GameFiles.status()` (`hd` if `'hd'`, else `'historical'`) |
| `entry` | `string` | Matches `/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(?:mjs\|js)$/` (default `"SwgClient.mjs"`) |
| `present` | `"canvas"` \| `"draw"` | From `SWG_NATIVE_PRESENT` |
| `cfgs` | `string[]` (≥ 1) | Unique names from the launch snapshot; see `/native/cfg/<name>` |
| `args` | `string[]` (≥ 1) | `["--"]` (+ `"@historical.cfg"` if present) for historical; `["--", "@custom.cfg", "@remaster_gfx.cfg"]` for HD (never `"@nextgen.cfg"`, as the native launchers) |
| `profileNamespace` | `string` | Matches `^swg-v1-(historical\|hd)-[0-9a-f]{12}$` (hash prefix of resolved folder path; never exposes the path) |
| `udp` | `string` | Exact `"ws://127.0.0.1:<port>/udp"` |
| `archives` | `boolean` | `true` with the local gateway (`followGame`), otherwise if `indices.json` (or `pins` option) is loaded (when `false`, `boot.mjs` refuses to start with a plain-language message unless `globalThis.SWG_TEST_BOOT_WITHOUT_ARCHIVES === true` is set by stub tests) |
| `bootId` | `string` | 32 lowercase hex chars (`randomBytes(16)`) |
| `udpAllow` | optional `string[]` | When `selectedServer` is active, narrowed to `["<ip>/32"]` (plus `"<connectionIp>/32"` when approved via `/api/allow-server`); otherwise normalized `SWG_UDP_ALLOW` entries (`"a.b.c.d/n"`). Emitted on ready `config.json` responses (including `X-SWG-Boot` probes) when non-empty |
| `selectedServer` | optional `{ host, port }` | Pinned login target (`host` is the resolved IPv4 string, `port` is `1..65535`) from `POST /api/select-server`; emitted on committed ready responses and on matching `X-SWG-Boot` probes |
| `memory64` | optional `true` | The default launcher’s companion binary imports shared 64-bit memory. |

The gateway inspects at most 128 KiB of `SwgClient.wasm` and caches the result by file identity. It omits the hint for custom launchers, missing files and unrecognized layouts. The hint describes the guest for telemetry. JavaScript allocation and archive calls keep the pointer type the running module returned. On `X-SWG-Boot` probe requests, `bootId`, `selectedServer`, and `memory64` are included only when the header matches the active packet and snapshot fingerprint. The read-only status response is unchanged.

**Errors:** `409 { "error": "selection" }` if reading the selected folder or building the snapshot fails (e.g., folder disappeared, symlinked/unreadable cfg, or invalid stock mount table in [native-historical.js](../lib/native-historical.js)).

### `GET /native/status.json`

Read-only launch metadata (`commit: false`). **Never** creates or rotates `bootId`. Always returns exact 9 keys (`200`):

| Key | Pre-boot (`ready: false`) | Ready (`ready: true`) |
|---|---|---|
| `ready` | `false` | `true` |
| `edition` | `null` | `"historical"` \| `"hd"` |
| `entry` | Entry filename | Entry filename |
| `present` | `"canvas"` \| `"draw"` | `"canvas"` \| `"draw"` |
| `cfgs` | `[]` | Same as `config.json` |
| `args` | `[]` | Same as `config.json` |
| `profileNamespace` | `null` | Same as `config.json` |
| `archivesConfigured` | `boolean` (maps from `config.archives`) | `boolean` |
| `udp` | `"ws://127.0.0.1:<port>/udp"` | `"ws://127.0.0.1:<port>/udp"` |

`bootId`, `archives`, `memory64`, `selectedServer`, and `udpAllow` are never present on `status.json`. **Errors:** `409 { "error": "selection" }` on snapshot read error.

### `GET /native/udp-stats.json`

Always returns `200` with exact 7 non-negative safe integer keys (`Number.isSafeInteger(v) && v >= 0`; invalid, negative, fractional, `NaN`, or missing values normalize to `0`, and extra fields are stripped):

| Key | Meaning |
|---|---|
| `activeSessions` | Currently open `/udp` WebSocket relay sessions |
| `packetsIn` | Client → UDPv4 datagrams sent |
| `packetsOut` | UDPv4 → client datagrams relayed |
| `bytesIn` | Client → UDPv4 payload bytes (excludes 6-byte address header) |
| `bytesOut` | UDPv4 → client payload bytes (excludes 6-byte address header) |
| `droppedPackets` | Dropped binary frames (truncated, disallowed IP, port `0`, WS backpressure > 4 MiB, or outbound queue cap > 4096 / 4 MiB) |
| `rejectedOrigins` | `/udp` upgrades rejected with `403` (bad peer, `Host`, `Origin`, or `Sec-Fetch-Site`) |

Reading `udp-stats.json` never touches game selection or rotates `bootId`.

### `POST /native/perf`

Optional local frame-telemetry sink backed by [native-perf-log.js](../lib/native-perf-log.js) and used only when the page is opened with `?perf=1` (`public/native/perf.mjs`). Writes JSONL files under `SWG_NATIVE_PERF_DIR` (default `runtime/perf/`, directory mode `0700`, file mode `0600`) and never transmits data off-machine.

- **Gating & headers:** returns `404 { "error": "missing" }` if `perfDir` is disabled, `405 { "error": "method" }` with `Allow: POST` for non-`POST` methods, and `415 { "error": "type" }` unless `Content-Type` has media type `application/json`.
- **Body & schema bounds:** body limit `PERF_MAX_BODY = 262144` bytes (256 KiB); payload must be a JSON object `{ id, lines }` with 16-hex `id` (`/^[0-9a-f]{16}$/`) and an array of at most `PERF_MAX_LINES = 600` records (else `400 { "error": "invalid" }`).
- **Strict allow-list:** every record is reconstructed from allow-listed fields for `type` in `"session"`, `"s"`, `"slow"`, or `"end"` (dropping unknown keys and free text; `s` accepts `act` in `"loading" | "running" | "standing" | "walking" | "unknown"`, optional numeric `speed`, `area`, `planet`, frame timings, memory counters, and letter-named numeric `parts` and `counts` maps of up to 32 `/^[A-Za-z]{1,16}$/` keys; `slow` records frames over 33 ms with numeric `t`, optional integer `missed`, and `rows` of up to 64 numeric arrays of ≤ 64 numbers each). `session` records receive server `at` timestamp and optional `build` prefix from `SwgClient.wasm`'s `ETag`.
- **Storage caps & responses:** returns `204` (empty body) on write or when all lines were skipped, `507 { "error": "full" }` when per-file size exceeds `PERF_MAX_FILE = 64 MiB` or directory file count reaches `PERF_MAX_FILES = 512`, and `500 { "error": "write" }` on filesystem error.

### HD for players without HD packs (`lib/hd-setup.js`, `lib/hd-stream.js`)

For players who have only their own game. The app ships a file list (`hd/list-recipes.bin`) with the size, place and SHA-256
prefix of every HD file. The player chooses HD in the game's graphics options; the whole set is then downloaded in the
background while the game runs on the original files. It is used from the next start, once every file is complete and
checked. Files go to `runtime/hd-files/` (or `SWG_HD_CACHE`), never to the game folder. Files there that the list does
not name (the download of another version of the client) are never deleted; only broken or half files of the current list are. `SWG_HD_STREAM=0` turns it off. Writing, reading back and building
(`lib/hd-build-worker.js`) happen off the main thread, which carries the running game's network traffic.
The archive manifest names the packs in `mount`; the page's `hd_packs.cfg` adds them, so no settings file changes.

Eight of the 35 packs need the player's own files (`recipes` in `lib/hd-release.js`). The list names every recipe with a
checksum per 4 MiB piece. The pieces are downloaded like the other files, a worker thread builds each pack
when its recipe is complete, and the finished files are checked against the list. Then the built pack and the recipe are
deleted. If one of the player's originals differs, the file made from it and every HD file that needs it stay original;
only then the recipe is kept, and the pack is built again when the game's archives have changed. `bytesTotal` is the
download; the space check also counts the files still to be built.

Before the download, complete `akilleez_hd_*.tre` packs in the game folder and in the HD library folder (the one in
`hd-library.json` or `SWG_HD_LIBRARY`, otherwise the installer's usual folder) are read once:
a file whose name and checksum fit the list is copied, so it is not downloaded. The player's packs are used where they
are only when `indices.json` lists HD packs and all of them are there; then nothing is downloaded or copied.

- `GET /native/hd-choice.json`: `hd` (the choice), `installed` (the next start can use HD), `state` (`none`, `downloading`, `paused`, `complete`), `bytesDone`, `bytesTotal`, `bytesLeft`, `bytesPerSecond`, `freeBytes`, `enoughSpace` (what is missing and 10 GB more), `leftOut` (HD files that stay original because the player's own files differ, with the files that need them), and `reasonCode` with `reason` when something is wrong.
- `POST /native/hd-choice.json` (header `X-SWG-HD: 1` required, else `403`) with one of: `{ "hd": true }` starts or continues, `{ "hd": false }` ends it and keeps the finished files, `{ "paused": true | false }`. Too little space: `409`, nothing is kept. A running game keeps the edition it started with.

`/native/hd/*` (files used as they arrive) is not available: it would mix original models with HD textures until the
client swaps whole objects (`hdWhilePlaying`, tests only).

### HD packs built from recipes (`SWG_HD_RECIPES=1` only)

An older page for the same eight packs, for tests; players use the download above. Off unless `SWG_HD_RECIPES=1`. Without
the switch nothing below is served and every other response is unchanged.

- `GET /native/` serves the HD pack page (`public/hd-packs/index.html`) instead of the game while an HD pack is not built
  for the chosen HD folder. `GET /native/?hd=later` always serves the game.
- `GET /native/hd-packs.mjs`, `GET /native/hd-packs.css`: the page's own script and style.
- `GET /native/hd-packs.json`: per pack its state (`ready`, `partial`, `missing`, `interrupted`, `other`, `downloading`,
  `building`, `checking`), download and build progress, the download still needed, the disk space needed (packs plus
  recipes plus 1 GiB) and the free space, and a plain message. `409 {"error":"selection"}` without an HD folder.
- `POST /native/hd-packs/start`, `POST /native/hd-packs/pause` (header `X-SWG-HD: 1` required, else `403`): start or
  continue the work, or pause it. Nothing is downloaded before the first start. Recipes come only from
  `https://github.com/Akilleez-QA/swg-web-client/releases/download/<tag>/`, following redirects only to GitHub's own
  download hosts, and each is checked against its pinned SHA-256. Packs are built by `lib/hd-recipe.js` into our own
  pack folder (`SWG_HD_PACK_DIR`, default `runtime/hd-packs/`; never inside the game installation, which is only read).
  A pack that passed its final check is added to that folder's `registered.json` at the catalog's mount priority (a
  priority another archive already has is refused). The archive manifest then serves it from there: in place of an
  installed pack of the same name, or as a new archive listed in `manifest.mount`, for which the page writes
  `hd_packs.cfg` (`[SharedFile] searchTree_00_<priority>=<name>`). A listed pack that is gone or changed is left out
  and named in `X-SWG-HD-Built: missing=…;changed=…`; the page says the game starts without it. A file whose original game file is missing or modified is left
  out and named; the rest of the pack is built, checked file by file. A disk that fills
  up while writing (`ENOSPC`, `EFBIG`, `EDQUOT`) gives a plain message; the work so far is kept.

**Shipped graphics settings.** With the HD edition and no `remaster_gfx.cfg` in the game folder,
`GET /native/cfg/remaster_gfx.cfg` serves `hd/remaster_gfx.cfg` of this client.
The game reads that file last, so every line whose section and key the player's `client.cfg`, `custom.cfg` or a file
they include also names is left out (`settingsBelow` in `lib/player-archives.js`). Saved options are not touched; the
game lets them win over any settings file. The original edition neither lists nor serves it.

**HD library.** `tools/hd-library.mjs` downloads or checks packs and notes their folder. The archive
manifest serves a pinned HD pack from there, read only and by the same pins, when the game folder does not have a matching copy (a copy in the game folder wins). When the game folder has no `custom.cfg`
(a new player), no settings file names the HD packs, so `manifest.mount` lists every HD pack served at its pinned
priority and `manifest.maxSearchPriority` is 99; the page writes both into `hd_packs.cfg`. With the player's own
`custom.cfg`, neither is added.

## One-launch graphics settings

`GET /native/terrain.cfg` and `GET /native/materials.cfg` require the
current `X-SWG-Boot` header, a loaded HD archive catalog containing at least
one active HD pin (`row.role === 'hd' && row.priority !== null`), and a
compatible Memory64 client. Both return generated text. Neither endpoint reads
a same-named file from the game folder.

Both endpoints emit `X-SWG-Materials: 1` when the gateway finds all 23
additional material settings and a matching shader (always present on a
`200` `/native/materials.cfg` response). In that case the materials endpoint
returns the complete terrain profile plus lighting, foliage and building
settings. Each response fits in 1 KiB.
The gateway checks the final 4 MiB of the module once per launch. Rejected
reads clear the cached promise so a subsequent request can retry, and the
post-read check re-verifies the active selection, launch packet, and HD
catalog before responding. In [native-environment.js](../lib/native-environment.js),
`environmentPreset()` and `environmentProfiles()` scan across all matching
null-terminated shader strings rather than stopping at the first occurrence.
On the client, [boot.mjs](../public/native/boot.mjs) enforces a streaming
`1024`-byte ceiling (`readProfileBytes()`) for both responses (rejecting
oversized `Content-Length` headers and streamed chunks). These checks
identify candidates for testing. They cannot prove which programs the GPU
will use.

A stale or missing boot ID yields 409. A launch without the required
features, including Historical Preservation, receives 404.

## Config Snapshot Endpoint (`/native/cfg/<name>`)

Serves approved loose config files captured into the launch snapshot (`MAX_CFG = 1048576` bytes / 1 MiB per file).

- **Allow-listed names:**
  - Stock: `client.cfg`, `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg`, `user.cfg`
  - HD: `custom.cfg`, `remaster_gfx.cfg`, `nextgen.cfg` (note: `nextgen.cfg` is excluded from historical snapshots)
  - Generated (historical only): `historical.cfg` (built by [native-historical.js](../lib/native-historical.js) from validated stock mounts and unambiguous display keys)
- Any other name returns `404 { "error": "missing" }`.
- Files larger than 1 MiB or non-regular files (including symlinks) are skipped during snapshot capture and therefore return `404 { "error": "missing" }`.
- **Optional header `X-SWG-Boot`:**
  - Omitted: calls `readLaunch(chosen)` to read the current snapshot without mutating `bootId`.
  - Present: checks the already-active `packet`; returns `409 { "error": "selection" }` if no packet exists or `packet.bootId !== id`.
- **In-memory `login.cfg` override (`applyLoginTarget`):** when a server is pinned via `POST /api/select-server`, `readLaunch()` strips any `loginServerAddress*` / `loginServerPort*` lines (and NUL bytes) from all snapshot `.cfg` files, appends `[ClientGame]` with `loginServerAddress0`, `loginServerPort0`, `loginServerAddress`, and `loginServerPort` to `login.cfg` (creating it if absent, subject to `MAX_CFG`), and moves `.include "login.cfg"` to the end of `client.cfg` (creating `client.cfg` if absent). The game directory on disk is never modified.
- **`Range` header (`parseRange`):**
  - Requires `Number.isSafeInteger(length) && length >= 0`; negative, fractional, `NaN`, or unsafe lengths return `null` (`416`).
  - Omitted: `200` full body, `Accept-Ranges: bytes`.
  - Single range `bytes=a-b`, `bytes=a-`, or `bytes=-n` (each digit field `0..15` digits, not both empty, suffix `n > 0`, resolved `start <= end` and `start < length`): `206` with `Accept-Ranges: bytes` and `Content-Range: bytes <start>-<end>/<length>`.
  - Malformed or unsatisfiable range (including any `Range` header on a 0-byte file): `416`, `text/plain`, empty body, `Content-Range: bytes */<length>`.
- **Other errors:** `409 { "error": "gameFiles" }` if no game folder is selected.

## Archive Protocol (`/native/archive/*`)

Both archive endpoints **require** the request header:

```text
X-SWG-Archive: range-v1
```

Missing or mismatched `X-SWG-Archive` returns `403`, `Content-Type: application/octet-stream`, empty body.

### `GET /native/archive/manifest`

Builds (or reuses) the pinned catalog for the active game folder and edition (`historical` includes `stock` pins only; `hd` includes `stock`, `source`, `hd` pins plus optional `loose.json`; `buildCatalog` also accepts `source` for `stock` + `source`).

- **Headers:** requires `X-SWG-Archive: range-v1`. Optional `X-SWG-Boot` must equal the active `packet.bootId` if supplied.
- **Disallowed header:** any `Range` header returns `416` (`application/octet-stream`, empty body).
- **Success (`200`, `application/json`):**

```json
{
  "version": 1,
  "edition": "hd",
  "files": [
    { "name": "sku0_client.toc", "id": "0123456789abcdef0123456789abcdef", "bytes": 1024, "priority": 0 }
  ],
  "loose": [
    { "name": "defaultLights.iff", "id": "fedcba9876543210fedcba9876543210", "bytes": 24 }
  ]
}
```

- `loose` is omitted when empty (and never emitted for `historical`).
- `playerFiles` (`[{ name, id, bytes }]`, omitted when empty): separate game files from the player's folder, see [NATIVE.md](NATIVE.md).
- **Stable opaque archive IDs:** `archiveIdMinter()` derives each 32-hex ID as `HMAC-SHA256(secret, "swg-archive-id-v1\0" + realPath + "\0" + size + "\0" + mtimeNs).slice(0, 32)` using a 32-byte mode-`0600` local key loaded or created once at `SWG_NATIVE_ID_KEY` (default `runtime/native-archive-id.key`). Unchanged files keep the same ID across gateway restarts, edition switches, and catalog rebuilds without revealing host paths; modified files get a new ID so stale IDs never serve changed bytes. If the key is unavailable or invalid, the gateway falls back to per-process `randomBytes(16)` IDs.
- A matching `X-SWG-Boot` on an HD Memory64 launch also checks optional
  [artwork updates](NATIVE.md#pick-up-a-published-change-by-refreshing-the-game-tab).
  New uploads appear in `loose` with ordinary opaque IDs. Existing IDs stay
  readable for tabs using the same base folder and edition. The gateway
  returns `409` with `{"error":"artwork"}` if the active selection is invalid.
- Two optional success headers report the selection when `SWG_NATIVE_ARTWORK_URL`
  (`feed`) is configured or `update.count > 0` (`if (feed || update.count)`).
  `X-SWG-Artwork` is `local` for a staged selection, `current` for a verified
  feed, or `offline` when the feed could not be refreshed. `X-SWG-Artwork-Count`
  is the number of selected update paths (0 to 1024). Zero means installed files
  only and is emitted only when a feed is configured. Neither header appears on
  Historical launches or on local-only launches with zero staged updates.
- `X-SWG-HD-Models` reports the all-or-none HD model pack set (the pinned `akilleez_hd_wave2_geom_01..06.tre`)
  on HD launches: either `complete` or `missing=<list>;changed=<list>;of=<size of the set>`.
- **Schema & bounds:**

| Field / Sidecar | Constraints |
|---|---|
| `version` | Literal `1` |
| `edition` | `"historical"` \| `"source"` \| `"hd"` |
| `files` | `1..512` rows; unique `name` matching `/^[a-z0-9_][a-z0-9_.-]{0,90}\.(tre\|toc)$/` (no `..`); unique `id` (`[0-9a-f]{32}`); `bytes` integer `36..2147483647`; `priority` `null` or integer `0..99`; optional `sha256` (64 lowercase hex whole-file digest from `fileSha256`) |
| `indices.json` pin sidecar | Regular non-symlink file, `1..524288` bytes; `role` in `["stock","source","hd"]`; `head` integer `1..min(bytes, 16777216)` (16 MiB); `sha256` 64 lowercase hex; optional `indexHash` 64 lowercase hex (index block `<= 8388608` bytes / 8 MiB); optional `fileSha256` 64 lowercase hex (must equal `sha256` when `head === bytes`) |
| `loose` (HD only) | `1..1024` rows from optional `loose.json` (`1..524288` bytes); strictly ascending unique `name` (`< 260` chars); required lowercase 64-hex `sha256` (enforced by `bindLoose()`); unique `id` (`[0-9a-f]{32}`); cumulative `bytes <= 33554432` (32 MiB) |
| Fixed HD root `loose` sizes | `defaultLights.iff` (`24`), `footstep_surface_map.json` (`22926`), `pbr_materials.json` (`27316`), `reverb_zones.json` (`2733894`) |
| Fixed HD shader `loose` sizes | `shaders_nextgen/gl07_parity/fullscreen_quad_vs30.cso` (`344`), `ssao_fast_ps30.cso` (`8540`), `aces_colorgrade_ps30.cso` (`8992` or `5660`; an installed `4840`-byte program is never served or pinned). The client does not run these files. It draws with its own translation of the 8,992-byte program when a file is absent or known by content, and switches the feature off, with a console line naming the file, for any other content; verified for SM3.0 magic (`0xfffe0300` VS / `0xffff0300` PS) and end token `0xffff`. These and the four fixed root files are optional: a pinned one that is absent is skipped, one that is present must match its pin |
| Other `loose` sizes | Allow-listed subdirectories/extensions (`ui/`, `object/`, `datatables/`, `string/`, `appearance/`, `clientdata/`, `customization/`, `misc/`, `shader/`, `texture/`); `bytes` integer `36..4194304` (4 MiB) |

- **Errors:**
  - `403` (`application/octet-stream`, empty): missing/wrong `X-SWG-Archive`.
  - `416` (`application/octet-stream`, empty): `Range` header present.
  - `409` JSON `{ "error": "gameFiles" }`: no game folder selected.
  - `409` JSON `{ "error": "selection" }`: active game selection changed while building the catalog.
  - `409` JSON `{ "error": "archives" | "damaged", "missing": [names] }`: named archives absent or unreadable; `noMounts`: the settings files name none.
  - `409` JSON `{ "error": "archives" }`: pin/loose validation, symlink check, size, or SHA-256 verification failed.
  - `409` JSON `{ "error": "artwork" }`: artwork overlay verification failed.
  - `409` (`application/octet-stream`, empty): `X-SWG-Boot` mismatch or post-artwork catalog/`bootId` change.

### `GET /native/archive/<id>`

Reads one explicit byte slice from a cataloged archive or HD loose resource.

- **Headers:** requires `X-SWG-Archive: range-v1` and a strict `Range` matching `/^bytes=(\d{1,10})-(\d{1,10})$/`.
- **Bounds:** `a <= b`, `b < entry.length`, and `b - a < 524288` (`MAX_RANGE = 524288`, so response length is `1..524288` bytes / ≤ 512 KiB). Open-ended (`a-`) and suffix (`-n`) ranges are rejected.
- **Identity check:** each read uses `O_NOFOLLOW` and verifies `dev:ino:size:mtimeNs:ctimeNs` via `lstat`/`fstat` before and after reading, plus checks that the active game selection has not changed.
- **Success (`206`, `application/octet-stream`):**
  - `Accept-Ranges: bytes`
  - `Content-Range: bytes <a>-<b>/<entry.length>`
  - `Content-Length: <b - a + 1>`
- **Errors (all `application/octet-stream`, empty body):**
  - `403`: missing/wrong `X-SWG-Archive`.
  - `409`: no game folder selected, file changed/unreadable during read, or selection cleared/failed mid-read.
  - `404`: `id` is not 32 lowercase hex chars or is absent from both the current and retired catalogs (`RETIRED_MAX = 16384`; with stable HMAC IDs, both editions are warmed once after restart, so a changed file or evicted/unknown ID returns `404`, while random-ID fallback also invalidates IDs across restart/switch).
  - `416`: missing/invalid/oversized/out-of-bounds `Range`; includes `Content-Range: bytes */<entry.length>`.

> **Helper wiring vs pinned-only contract:** `public/native/profile-import.mjs` and `public/native/user-files.mjs` are registered in `OWN` (16 entries) and dynamically imported by `boot.mjs` on `#files`. In `lib/native-app.js`, `createArchiveHandlePool` (with `verifyPathOnRead: true`) is live-wired for `/native/archive/<id>` reads and shutdown cleanup; `normalizeArchiveRelPath`, `FIXED_LOOSE_SIZES`, `FIXED_LOOSE_ALT_SIZES`, `validateRelativePath`, and `discoverCfgIncludes` (at `maxDepth: 0`) are live-wired as confined validation/seed-filter helpers. Unpinned `[SharedFile]` archive/loose discovery and recursive `.include` traversal (`maxDepth > 0`) remain intentionally unwired behind the pinned-only (`indices.json`, HD-only `loose.json`, `1024` rows / `32 MiB`) contract documented above.

## Single-Target Server Choice (`/api/select-server`, `/api/allow-server`)

Served by [server.js](../server.js) so players can choose a server on `/` and apply it to both `/native/`'s in-memory `login.cfg` and the `/udp` relay policy without editing disk files or setting `SWG_UDP_ALLOW`.

- **One-time page token:** `GET /` injects a 48-hex single-use token (`randomBytes(24)`, `SELECT_TOKEN_TTL_MS = 10 min`, `SELECT_TOKEN_MAX = 64`, checked with `timingSafeEqual`) only on browser document navigations (`Sec-Fetch-Dest: document`, `Sec-Fetch-Mode: navigate`, `Sec-Fetch-Site` in `none | same-origin`, non-`/native` `Referer`). Every `POST` consumes its token and returns a fresh `nextToken`; missing, reused, or expired tokens return `403 { "error": "token" }`.
- **`GET /api/select-server`:** requires `Sec-Fetch-Site` absent or `same-origin` (`403` otherwise); returns `200 { selected: { host, ip, port, connectionIp? } | null, blocked: { ip, port } | null }`.
- **`POST /api/select-server`:** requires loopback `Origin`, `Sec-Fetch-Site` absent/`same-origin` (no duplicate `Origin`, `Sec-Fetch-Site`, or `Content-Type`), `Content-Type: application/json`, and `token`. Accepts `{ token, target: { host, port } }` (IPv4 or hostname + UDP port `1..65535`, 3 s DNS resolution timeout) or `{ token, clear: true }`. Rejects switches while in-game (`active` WebGL session or `activeSessions > 0` → `409 { "error": "inWorld" }`) or busy (`409 { "error": "busy" }`).
- **IP policy:** always refuses invalid, reserved (`0.0.0.0/8`, `240.0.0.0/4`), link-local (`169.254.0.0/16`), multicast (`224.0.0.0/4`), and broadcast (`255.255.255.255` or `.255` host octet) addresses (`403 { "error": "blockedAddress" }`). When `SWG_UDP_ALLOW` is configured, it acts as a hard ceiling; otherwise unicast IPv4 addresses are permitted. Private/loopback/CGNAT ones are permitted when typed as an address or a local name (`localhost`, `.local`, `.lan`, `.home`, `.internal`, `.home.arpa`), and refused behind any other name. On success, pins `selectedServer`, clears `lastBlocked`, invalidates the active `/native/` launch packet, and returns `200 { selected, allowedHosts: [ip], blocked: null, nextToken }`.
- **`POST /api/allow-server`:** same origin/token guards; accepts `{ token, host }` matching the currently recorded `lastBlocked.ip` (captured when `/udp` or `/native/resolve` blocks an eligible separate game server IP while a server is selected). Re-validates `host` (without default-host bypass), pins `selectedServer.connectionIp`, clears `lastBlocked`, invalidates the `/native/` launch packet, and returns `200 { selected, allowedHosts: [ip, connectionIp], blocked: null, nextToken }` (or `409 { "error": "noBlockedServer" }` / `403 { "error": "blockedAddress" }`).

## WebSocket UDP Relay (`/udp`)

Bridges the native client's SOE UDPv4 socket seam (`sendto`/`recvfrom`) over one RFC 6455 WebSocket per UDP4 socket (`bind(0, '0.0.0.0')`, `TCP_NODELAY` enabled).

### Upgrade Handshake

1. **Path:** `req.url` must start with `/`, raw path before `?` must equal `/udp`, and `new URL(req.url, 'http://127.0.0.1:<port>').pathname === '/udp'` (query string permitted; `/udp/`, `/UDP`, `/udp2`, `//udp`, and percent-encoded variants fail with `404`).
2. **Loopback, duplicate `Host`, `Origin` & `Sec-Fetch-Site`:** `remoteAddress === '127.0.0.1'` (else `403` and increments `rejectedOrigins`); duplicate raw `Host` header fields fail with `400` (without incrementing `rejectedOrigins`); `Host === 127.0.0.1:<port>`, `Origin === http://127.0.0.1:<port>` (exact case/port match; missing, empty, `null`, `localhost`, IPv6 loopback, trailing slash, or duplicate `Origin` fails with `403` and increments `rejectedOrigins`), and `Sec-Fetch-Site` must be `undefined` or `'same-origin'` (else `403` and increments `rejectedOrigins`).
3. **Request & WebSocket headers:** `req.method === 'GET'`, `HTTP/1.1+`, `Connection` header containing `'upgrade'` token (case-insensitive, comma-separated), `Upgrade` matching `'websocket'` case-insensitively, `Sec-WebSocket-Version: 13`, and canonical 16-byte base64 `Sec-WebSocket-Key` (`/^[A-Za-z0-9+/]{21}[AQgw]==$/`) (otherwise `400`; does not increment `rejectedOrigins`).
4. **Session limit:** if `activeSessions >= 64` (default `maxSessions`), fails with `503` (does not increment `rejectedOrigins`).
5. **Reject wire format:** `HTTP/1.1 <code> <reason>\r\nConnection: close\r\n\r\n` using `STATUS_TEXT` (`400 Bad Request`, `403 Forbidden`, `404 Not Found`, `503 Service Unavailable`).
6. **Accept (`101`):** `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: <base64(sha1(key + 258EAFA5-E914-47DA-95CA-C5AB0DC85B11))>\r\n\r\n`.

### Binary Frame Format

Both directions use binary WebSocket frames (opcode `2`) with a 6-byte big-endian address header followed by the raw UDP payload:

```text
+------------------+------------------+---------------------------+
| IPv4 (4 bytes)   | Port (uint16 BE) | UDP payload (0..65507 B)  |
+------------------+------------------+---------------------------+
  offset 0..3        offset 4..5        offset 6..N
```

- **Client → Server:** destination IPv4 + port. Frames **must** be masked (unmasked closes the socket).
- **Server → Client:** source IPv4 + port (`rinfo.address`, `rinfo.port`). Frames are unmasked.

### Bounds, Opcodes and Error Semantics

| Condition | Behavior | Counter effect |
|---|---|---|
| `MAX_DATAGRAM` payload | `65507` bytes (max WS message = `65513` bytes including 6-byte header) | — |
| `RELAY_RECV_BUFFER` | `4194304` bytes (`4 MiB`) requested via `setRecvBufferSize()` on bound primary and per-peer UDP sockets; OS grant logged once per relay | — |
| `DEFAULT_MAX_SESSIONS` | `64` concurrent `/udp` WebSocket sessions; excess upgrades return `503` | — |
| `DEFAULT_IDLE_TIMEOUT_MS` | `5`-minute idle timeout; sends close frame `1000` (reset on open, datagrams, and pings) | None (`activeSessions--`) |
| `MAX_PEERS` | `64` LRU-evicting known `ip:port` peers per session; inbound datagrams from unknown peers are dropped | `droppedPackets++` |
| `FrameReader` protocol checks | Unmasked client frame, non-zero `rsv` bits, reserved opcodes (`3..7`, `11..15`), fragmented (`!fin`) or oversized (`> 125` B) control frames, unstarted continuation opcode `0` (or new data opcode mid-fragment), or `> 128` fragments throw `FrameError(..., 1002)` closing the session | None (`activeSessions--`) |
| Oversized frame or message | Single frame (including 64-bit extended lengths) or fragmented sum `> 65513` bytes throws `FrameError('frame', 1009)` closing the session — checked after `1002` mask/RSV/opcode/control validation | None (`activeSessions--`) |
| Invalid close frame | Length `1` or close code outside `1000..1003`, `1007..1011`, `3000..4999` closes with `1002`; invalid UTF-8 reason closes with `1007` | None (`activeSessions--`) |
| Opcode `8` (Close) | Idempotent graceful close: removes `data` listener, pauses reads, drains `bindPromise` + `pendingUdp` + `inFlightUdp` (bounded by `.unref()`'d `CLOSE_DRAIN_MS = 1000`), then closes UDP sockets and echoes close code (default `1000`; `.unref()`'d `CLOSE_FLUSH_MS = 25` destroy fallback); trailing frames in same TCP chunk ignored | None (`activeSessions--`) |
| `relay.close()` / server `close` | Immediately closes all active sessions with code `1001` (bypasses graceful drain) | None (`activeSessions--`) |
| Opcode `9` (Ping) | Echoes opcode `10` (Pong) with identical payload (when `socket.writableLength <= 4194304`) and refreshes idle timer | None |
| Opcode `10` (Pong) or `1` (Text) | Ignored | None |
| Opcode `2` with `length < 6` | Dropped (unstarted opcode `0` throws `FrameError('fragment', 1002)` and closes the session) | `droppedPackets++` |
| Destination IP fails active relay policy (`effectiveRelayAllow` / `relayAllowed`) | Dropped (and records `lastBlocked` when a server is selected and IP passes `checkServerIp`) | `droppedPackets++` |
| Destination `port === 0` | Dropped | `droppedPackets++` |
| Control frame to `0.0.0.0:0`: `SWG-LIVE/1` (page shim, every open) or `SWG-ASK/1 <ip> <port>` | Not routed. The session then gets live verdicts: `SWG-VERDICT/1 allow\|deny <ip>` from `0.0.0.0:0` for each refused datagram and ask (repeat suppressed 1 s per address; refusals and asks also record `lastBlocked`), and again for every address whose verdict changes when the gateway calls `relay.policyChanged()` (server approved, server chosen or cleared). Pages that never send either get no verdict frames. Malformed asks are dropped | `droppedPackets++` only for malformed asks |
| Control frame to `0.0.0.0:0`: `SWG-TERM/1` + IPv4 (4 B) + port (2 B) + datagram (≤ 512 B) | Not routed. Holds the finished SOE Terminate of that connection (empty datagram withdraws it; the client sending that exact datagram also clears it). When the WebSocket ends while one is held, the relay sends it from the connection's own UDP port before closing the port: at once after a close frame or a gateway-side close, after 2 s after an abnormal end, and not at all if the same page socket opens again within those 2 s, named by its `SWG-RESUME/1 <32 hex>` frame (the connection came back and remaps). Only that id resumes it: another tab, even one holding identical bytes, never suppresses a farewell. A session without the id is not resumed. Addresses the policy refuses are not registered. Counts: `relay.farewellStats()` | `droppedPackets++` for malformed or refused registrations and malformed resume ids |
| UDP → WS when `socket.writableLength > 4194304` or `writableLength + frameLen > 4194304` (4 MiB) | Dropped | `droppedPackets++` |
| Outbound queue cap (`pendingUdp.length - pendingUdpHead >= 4096` or `pendingUdpBytes + payload.length > 4194304`) | Datagram dropped, rate-limited warning logged (`5 s` interval), TCP socket paused (`MAX_INFLIGHT_UDP = 64`, `UDP_LOW_WATER = 32`) | `droppedPackets++` |
| `ECONNREFUSED` on connected peer | Emits synthetic binary WS frame with header `0.0.0.0:0` and payload `SWG-ICMP/1 unreach <ip> <port>` (rate-limited via LRU `unreachState` capped at `MAX_PEERS = 64`: burst `2`, cooldown `250 ms` per peer; dropped if `writableLength` would exceed 4 MiB) | `droppedPackets++` only if write-buffer full |
| UDP socket errors | `EHOSTUNREACH`, `ENETUNREACH`, `EMSGSIZE`, `ENOBUFS`, `EAGAIN` and `EWOULDBLOCK` pass: session, peer and port stay. `ECONNREFUSED` and `ECONNRESET` (its name on Windows) mean that the server's port is closed: the page is told with `SWG-ICMP/1`, and the port stays. Other errors of the primary socket close the session; of a further peer's socket, only that peer | none |
| Valid outbound datagram (`port` in `1..65535`) | Backpressured/queued and sent via UDPv4 | `packetsIn++`, `bytesIn += payload.length` |
| Valid inbound datagram (known peer, under 4 MiB write buffer limit) | Sent as binary WS frame | `packetsOut++`, `bytesOut += msg.length` |

`relayAllowed(ip)` accepts strict dotted-quad IPv4 strings only (no leading zeros, octets `0..255`; rejects IPv6, IPv4-mapped IPv6, scoped addresses, CGNAT `100.64.0.0/10`, link-local `169.254.0.0/16`, multicast `224.0.0.0/4`, reserved `240.0.0.0/4`, broadcast, and `0.0.0.0/8`):

- `127.0.0.0/8` (loopback)
- `10.0.0.0/8` (RFC 1918)
- `172.16.0.0/12` (RFC 1918)
- `192.168.0.0/16` (RFC 1918)

Operator allow-list & single-target pinning. `SWG_UDP_ALLOW` adds the deployment's own login and game servers:
a comma- or space-separated list of exact IPv4 addresses or CIDR blocks of `/16` or narrower
(at most 32 entries). Entries must be canonical (no host bits set) and unicast; `0.0.0.0/8`,
`169.254.0.0/16`, `224.0.0.0/4` and `240.0.0.0/4` are refused. Any invalid entry stops the
gateway at startup, so a typo never opens the relay. Every other destination stays denied.
When a server is chosen via `POST /api/select-server`, `effectiveRelayAllow` narrows `/udp`
exclusively to `selectedServer.ip` (plus `selectedServer.connectionIp` if approved via
`POST /api/allow-server`), denying even loopback/RFC 1918 and other `SWG_UDP_ALLOW` addresses.
`config.json` carries the normalized list as `udpAllow` (omitted when empty) and the page passes
it to the client as `SWG_UDP_ALLOW`, so the shim's `sendto` check matches the active relay policy.

## Verification

Contract tests covering these routes and invariants:

- [native-app.test.js](../test/native-app.test.js) — route gating, headers, allow-list, traversal/symlink rejection, cfg/archive Range (including `parseRange` length guard) & `416`, edition switching, and file-change `409`.
- [native-error-sanitization.test.js](../test/native-error-sanitization.test.js) — error sanitization and `nativeHeaders()` on uncaught `/native/*` `500` responses.
- [native-server-static-fuzz.test.js](../test/native-server-static-fuzz.test.js) — `readConfinedFile()` confinement/`O_NOFOLLOW`/identity checks and duplicate `Host` `400` rejection.
- [native-server-concurrency-stress.test.js](../test/native-server-concurrency-stress.test.js) — aborted app-file stream cleanup via `pipeline()` + `close`.
- [native-api-schemas.test.js](../test/native-api-schemas.test.js) — exact key sets and value bounds across `config.json`, `status.json`, `udp-stats.json`, and `archive/manifest`.
- [native-status.test.js](../test/native-status.test.js) — read-only `status.json` guarantees and `bootId` preservation.
- [native-udp-stats.test.js](../test/native-udp-stats.test.js) — live counter updates and sanitization.
- [native-udp-relay-bounds.test.js](../test/native-udp-relay-bounds.test.js) — `relayAllowed`, upgrade validation, frame limits, max datagram round-trip, and handle cleanup.
- [native-docs-links-and-hygiene.test.js](../test/native-docs-links-and-hygiene.test.js) — UTF-8, relative links, and hygiene rules for `docs/*.md`.
- [native-selected-server.test.js](../test/native-selected-server.test.js) — single-target server choice, one-time page token, blocked game-server approval, and in-memory `login.cfg` precedence.
- [perf-rec-frame-recorder.test.js](../test/perf-rec-frame-recorder.test.js) — `POST /native/perf` schema allow-list, size/file caps, and `?perf=1` recorder contracts.

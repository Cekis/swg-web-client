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
| Perf frame log (`POST /native/perf`) | `SWG_NATIVE_PERF_DIR` (default `runtime/perf/` when native app is active) | `404` JSON `{ "error": "missing" }` when `perfDir` is unset |
| Stable archive IDs | `SWG_NATIVE_ID_KEY` (default `runtime/native-archive-id.key`, created mode `0600`) | Falls back to per-process `randomBytes(16)` IDs |

The gateway binds to `127.0.0.1:<port>` (`SWG_WEB_PORT` or `package.json` `config.webPort`). `SWG_NATIVE_PRESENT` selects `draw` (default) or `canvas`; any other value throws at startup.

## Security Checks & Response Headers

Every `/native` and `/native/*` request passes the gateway check first, then the native route handler check:

1. **Loopback, duplicate `Host` & `Host`:** `req.socket.remoteAddress === '127.0.0.1'` (and `req.socket.localAddress === '127.0.0.1'` inside `nativeRoute`), at most one raw `Host` header field per RFC 9110 §7.2 (`hasDuplicateHost(req)` scans `req.rawHeaders` case-insensitively and rejects duplicates with `400 { "error": "invalid" }`), and exact `Host === 127.0.0.1:<port>`.
2. **Origin:** if present, `Origin === http://127.0.0.1:<port>`.
3. **Fetch Metadata:** if present, `Sec-Fetch-Site === 'same-origin'`, except `GET /native/` which also permits `Sec-Fetch-Site: none`, and any value for a visit in a tab (`Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`, no `Origin`): Reload on the browser's error page and links on other sites.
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

JSON responses use `Content-Type: application/json` and `Content-Length`. The native file routes use snapshot names or opaque IDs. The archive manifest exposes virtual names and never lists resolved host paths. The gateway keeps `indices.json` private. Configuration bodies reflect local client settings and can contain client-supplied paths.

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
| `GET /native/cfg/<name>` | `200`, `206`, `403`, `404`, `405`, `409`, `416` | `text/plain; charset=utf-8` | Snapshot config file (≤ 1 MiB, single `Range`; `login.cfg` / `client.cfg` overridden in memory when a server is selected) |
| `GET /native/archive/manifest` | `200`, `403`, `405`, `409`, `416`, `503` | `application/json` (or `application/octet-stream` on `403`/`416`/bad boot `409`) | Classic archive catalog with opaque 32-hex IDs (HMAC-SHA256 with a local key or random fallback) |
| `GET /native/archive/<id>` | `206`, `403`, `404`, `405`, `409`, `416` | `application/octet-stream` | Bounded single-range read (≤ 512 KiB) of a cataloged archive or loose game resource |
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
| `/native/native-opfs-import.mjs` | [opfs-import.mjs](../public/native/opfs-import.mjs) | `text/javascript` |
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
- The sidecar `indices.json` is excluded from the allow-list.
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

**A committed ready response has 10 required fields.** It can also carry `udpAllow`, `selectedServer`, `memory64` and `historicalNotUsed`. When the gateway can compute the entry script’s content tag, it sends `X-SWG-Entry-Tag` on this response.

| Key | Type / Bounds | Notes |
|---|---|---|
| `ready` | `true` | Boolean |
| `edition` | `"source"` \| `"historical"` | `"source"` with the local gateway (`followGame`), otherwise `"historical"` |
| `entry` | `string` | Matches `/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(?:mjs\|js)$/` (default `"SwgClient.mjs"`) |
| `present` | `"canvas"` \| `"draw"` | From `SWG_NATIVE_PRESENT` |
| `cfgs` | `string[]` | Unique names available at `/native/cfg/<name>`. Source reads up to 32 local inputs. A selected login target can add a generated `login.cfg`. Historical serves up to six stock files and optional `historical.cfg`. |
| `args` | `string[]` | `["--"]` for Source and for Historical without a generated file. Historical uses `["--", "@historical.cfg"]` exactly when `cfgs` includes `historical.cfg` |
| `profileNamespace` | `string` | Matches `^swg-v1-(historical\|source)-[0-9a-f]{12}$`. The suffix is the first 12 lowercase hex digits of the SHA-256 hash of the resolved game folder path |
| `udp` | `string` | Exact `"ws://127.0.0.1:<port>/udp"` |
| `archives` | `boolean` | `true` with the local gateway (`followGame`), otherwise if `indices.json` (or `pins` option) is loaded (when `false`, `boot.mjs` refuses to start with a plain-language message unless `globalThis.SWG_TEST_BOOT_WITHOUT_ARCHIVES === true` is set by stub tests) |
| `bootId` | `string` | 32 lowercase hex chars (`randomBytes(16)`) |
| `udpAllow` | optional `string[]` | When `selectedServer` is active, narrowed to `["<ip>/32"]` (plus `"<connectionIp>/32"` when approved via `/api/allow-server`); otherwise normalized `SWG_UDP_ALLOW` entries (`"a.b.c.d/n"`). Emitted on ready `config.json` responses (including `X-SWG-Boot` probes) when non-empty |
| `selectedServer` | optional `{ host, port }` | Pinned login target (`host` is the resolved IPv4 string, `port` is `1..65535`) from `POST /api/select-server`; emitted on committed ready responses and on matching `X-SWG-Boot` probes |
| `memory64` | optional `true` | The default launcher’s companion binary imports shared 64-bit memory. |
| `historicalNotUsed` | optional `true` | The local gateway is using Source for a folder with a saved Historical selection. Only a committed response can include this field |

The browser checks that `edition` matches the namespace prefix, `swg-v1-source-` or `swg-v1-historical-`, before mounting files. It stages the current configs under `/swg/`. With IDBFS and symlink support, `/profile` points to `/profile-<profileNamespace>`. See [profile isolation](SECURITY-ISOLATION.md#classic-startup-files-and-browser-profiles).

The gateway inspects at most 128 KiB of `SwgClient.wasm` and caches the result by file identity. It omits the hint for custom launchers, missing files and unrecognized layouts. The hint describes the guest for telemetry. JavaScript allocation and archive calls keep the pointer type the running module returned. On `X-SWG-Boot` probe requests, `bootId`, `selectedServer`, and `memory64` are included only when the header matches the active packet and snapshot fingerprint. The read-only status response is unchanged.

The gateway returns `409 { "error": "selection" }` if the selected folder disappears, the selection changes during a read or [native-historical.js](../lib/native-historical.js) rejects the stock mount table.

### `GET /native/status.json`

Read-only launch metadata (`commit: false`). **Never** creates or rotates `bootId`. Always returns exact 9 keys (`200`):

| Key | Pre-boot (`ready: false`) | Ready (`ready: true`) |
|---|---|---|
| `ready` | `false` | `true` |
| `edition` | `null` | `"source"` \| `"historical"` |
| `entry` | Entry filename | Entry filename |
| `present` | `"canvas"` \| `"draw"` | `"canvas"` \| `"draw"` |
| `cfgs` | `[]` | Same as `config.json` |
| `args` | `[]` | Same as `config.json` |
| `profileNamespace` | `null` | Same as `config.json` |
| `archivesConfigured` | `boolean` (maps from `config.archives`) | `boolean` |
| `udp` | `"ws://127.0.0.1:<port>/udp"` | `"ws://127.0.0.1:<port>/udp"` |

`bootId`, `archives`, `memory64`, `historicalNotUsed`, `selectedServer`, and `udpAllow` are never present on `status.json`. A snapshot read error returns `409 { "error": "selection" }`.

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

## Config Snapshot Endpoint (`/native/cfg/<name>`)

Request a name from the snapshot’s `cfgs` list. The gateway limits each input to `MAX_CFG = 1048576` bytes (1 MiB). The stock names are `client.cfg`, `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg` and `user.cfg`. In ordinary play the selected local client can supply additional settings and patches for its server. Choosing a login address does not fetch these files.

| Launch | How the gateway selects the files |
|---|---|
| Source (`followGame: true` in [server.js](../server.js)) | [playerSettings()](../lib/player-archives.js) starts at `client.cfg` and follows local `.include` directives, up to 32 input files. It resolves case-insensitively and stages lowercase, flat names matching `/^[a-z0-9_][a-z0-9_.-]{0,60}\.(cfg\|inc)$/`. Names containing `..` or reserved for generated settings are excluded. |
| Historical | The gateway reads the six stock names and `custom.cfg` directly with `discoverCfgIncludes` at `maxDepth: 0`. [historicalFiles()](../lib/native-historical.js) filters the six stock files and can generate `historical.cfg` from active stock pins and validated display overrides from `custom.cfg`. It never serves `custom.cfg` in this launch. |

The configuration route returns `404 { "error": "missing" }` for an unknown name or a file missing from the selected snapshot. Missing or oversized input files are skipped. A selected login server can supply `login.cfg` and `client.cfg` in memory.

- **Optional header `X-SWG-Boot`:**
  - Omitted: calls `readLaunch(chosen)` to read the current snapshot without mutating `bootId`.
  - Present: checks the already-active `packet`; returns `409 { "error": "selection" }` if no packet exists or `packet.bootId !== id`.
- **In-memory `login.cfg` override (`applyLoginTarget`):** when a server is pinned via `POST /api/select-server`, `readLaunch()` strips any `loginServerAddress*` / `loginServerPort*` lines (and NUL bytes) from all snapshot settings, including `.inc` files, appends `[ClientGame]` with `loginServerAddress0`, `loginServerPort0`, `loginServerAddress`, and `loginServerPort` to `login.cfg` (creating it if absent, subject to `MAX_CFG`), and moves `.include "login.cfg"` to the end of `client.cfg` (creating `client.cfg` if absent). The game directory on disk is never modified.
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

The catalog describes the game folder selected on the start page. The `source` and `historical` API values identify the lookup rules for the same Classic program.

- **Source** follows `[SharedFile]` declarations in the selected client’s configuration and includes. [playerArchives()](../lib/player-archives.js) accepts local `.tre` and `.toc` files with any flat name that meets the schema below. No server-specific filename list is required. A `searchTOC` mount adds the table’s named TRE members. A member with no direct mount has `priority: null`. A file mounted directly more than once keeps the highest eligible priority. The final `maxSearchPriority` in textual include order applies (default 20). Missing optional mounts and priorities above that limit are skipped. The gateway measures the files it finds and uses an optional `indices.json` for comparison.
- **Historical** uses only `stock` rows in the pin list. When `buildCatalog()` is called with pins alone for Source, it accepts both `stock` and `source` rows.

The gateway also indexes eligible loose resources under the game folder and eligible relative `searchPath` folders. Only individual files receive IDs. See the [discovery limits](SECURITY-ISOLATION.md#loose-game-resources). The example below uses synthetic archive and resource names.

- **Headers:** requires `X-SWG-Archive: range-v1`. Optional `X-SWG-Boot` must equal the active `packet.bootId` if supplied.
- **Disallowed header:** any `Range` header returns `416` (`application/octet-stream`, empty body).
- **Success (`200`, `application/json`):**

```json
{
  "version": 1,
  "edition": "source",
  "files": [
    { "name": "sku0_client.toc", "id": "0123456789abcdef0123456789abcdef", "bytes": 1024, "priority": 0 },
    { "name": "server_patch.tre", "id": "123456789abcdef0123456789abcdef0", "bytes": 4096, "priority": 8 }
  ],
  "playerFiles": [
    { "name": "defaultLights.iff", "id": "23456789abcdef0123456789abcdef01", "bytes": 24 },
    { "name": "texture/surface.dds", "id": "3456789abcdef0123456789abcdef012", "bytes": 1024 }
  ]
}
```

The gateway omits `playerFiles` for Historical and whenever no eligible loose files are found. For Source, each entry contains `{name,id,bytes}` with a unique ID across the whole catalog. The client resolves loose resources before archive members. There is no separate priority field on these records.

When the gateway has selection notes, `X-SWG-Game-Files` carries URI-encoded JSON with up to 20 names per list. These notes can describe differences from the reference pins, case collisions, skipped entries or a missing server table. The optional `looseMore` value counts additional distinct loose names that did not fit in the catalog.

- **Stable opaque archive IDs:** `archiveIdMinter()` derives each 32-hex ID as `HMAC-SHA256(secret, "swg-archive-id-v1\0" + realPath + "\0" + size + "\0" + mtimeNs).slice(0, 32)` using a 32-byte mode-`0600` local key loaded or created once at `SWG_NATIVE_ID_KEY` (default `runtime/native-archive-id.key`). Unchanged files keep the same ID across gateway restarts, folder changes, and catalog rebuilds without revealing host paths; modified files get a new ID so stale IDs never serve changed bytes. If the key is unavailable or invalid, the gateway falls back to per-process `randomBytes(16)` IDs.
- **Schema & bounds:**

| Field / Sidecar | Constraints |
|---|---|
| `version` | Literal `1` |
| `edition` | `"historical"` \| `"source"` |
| `files` | `1..512` rows; unique `name` matching `/^[a-z0-9_][a-z0-9_.-]{0,90}\.(tre\|toc)$/` (no `..`); unique `id` (`[0-9a-f]{32}`); `bytes` integer `36..2147483647`; `priority` `null` or integer `0..99`; optional `sha256` (64 lowercase hex whole-file digest from `fileSha256`) |
| `playerFiles` | Optional `1..3584` entries. Each virtual name is under 260 characters, contains no `..` and uses a permitted resource type in a subfolder. The one fixed root name is `defaultLights.iff` (exactly 24 bytes). Each ID has 32 lowercase hexadecimal digits. File sizes are integers in `1..2147483647`. |
| `indices.json` pin sidecar | Regular, singly linked file of `1..524288` bytes, `role` in `["stock","source"]`, `head` integer `1..min(bytes, 16777216)` (16 MiB), `sha256` 64 lowercase hex, optional `indexHash` 64 lowercase hex (index block `<= 8388608` bytes / 8 MiB), optional `fileSha256` 64 lowercase hex (must equal `sha256` when `head === bytes`) |

- **Errors:**
  - `403` (`application/octet-stream`, empty): missing/wrong `X-SWG-Archive`.
  - `416` (`application/octet-stream`, empty): `Range` header present.
  - `409` JSON `{ "error": "gameFiles" }`: no game folder selected.
  - `409` JSON `{ "error": "selection" }`: active game selection changed while building the catalog.
  - `409` JSON with `error` set to `archives` or `damaged` and `missing` listing up to 20 absent or unreadable required archives.
  - `409` JSON `{ "error": "noMounts" }` when Source has no usable archive declarations.
  - `503` JSON `{ "error": "noCatalog" }` when Historical has neither `indices.json` nor supplied pins.
  - `409` JSON `{ "error": "archives" }`: pin validation, symlink check, size, or SHA-256 verification failed.
  - `409` (`application/octet-stream`, empty): `X-SWG-Boot` mismatch.

### `GET /native/archive/<id>`

Reads one explicit byte slice from a cataloged archive or loose game resource. Use the opaque `id` returned by the manifest. This endpoint accepts no filesystem path.

- **Headers:** requires `X-SWG-Archive: range-v1` and a strict `Range` matching `/^bytes=(\d{1,10})-(\d{1,10})$/`.
- **Bounds:** `a <= b`, `b < entry.length`, and `b - a < 524288` (`MAX_RANGE = 524288`, so response length is `1..524288` bytes / ≤ 512 KiB). Open-ended (`a-`) and suffix (`-n`) ranges are rejected.
The handle pool opens files with `O_NOFOLLOW` where available and verifies `dev:ino:size:mtimeNs:ctimeNs` on the path and handle before and after reading. A folder switch can leave an earlier ID valid for that same file version. Clearing the selection prevents the read.
- **Success (`206`, `application/octet-stream`):**
  - `Accept-Ranges: bytes`
  - `Content-Range: bytes <a>-<b>/<entry.length>`
  - `Content-Length: <b - a + 1>`
- **Errors (all `application/octet-stream`, empty body):**
  - `403`: missing/wrong `X-SWG-Archive`.
  - `409`: no game folder selected, file changed/unreadable during read, or selection cleared/failed mid-read.
  - `404` for an invalid ID or one absent from both current and retired catalogs (`RETIRED_MAX = 16384`). With stable IDs and loaded pins, the gateway can warm the catalog once after a restart. Otherwise fetch the current manifest before issuing range requests.
  - `416`: missing/invalid/oversized/out-of-bounds `Range`; includes `Content-Range: bytes */<entry.length>`.

The `#files` panel loads `public/native/profile-import.mjs` and `public/native/user-files.mjs` through `OWN`. Importing a browser profile does not add archives, change the launch snapshot or mount host directories.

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

- [native-app.test.js](../test/native-app.test.js) — route gating, headers, allow-list, traversal/symlink rejection, cfg/archive Range (including `parseRange` length guard) & `416`, folder switching, and file-change `409`.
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

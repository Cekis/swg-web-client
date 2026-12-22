# Security & Isolation Reference

This reference summarizes every verified security and isolation guarantee enforced by
`Akilleez-QA/swg-web-client` across the local HTTP gateway, the `/native/` WebAssembly client
route, the `/udp` WebSocket-to-UDP bridge, archive/config loading, and
repository push tooling.

The gateway is a **local, loopback-only host** — never an internet-facing web server or an open
UDP proxy. Every boundary below fails closed.

Companion documents:
- [NATIVE.md](NATIVE.md) — `/native/` route setup, boot sequence, and archive protocol overview.
- [NATIVE-HTTP-API.md](NATIVE-HTTP-API.md) — `/native/*` and `/udp` HTTP/WebSocket API contract, headers, bounds, and status codes.
- [ARCHITECTURE-64BIT.md](ARCHITECTURE-64BIT.md) — full gateway, module, and native overlay topology.
- [NATIVE-MODULES.md](NATIVE-MODULES.md) — browser-safe `public/native/*.mjs` module contracts.
- [TESTING-AND-BENCH.md](TESTING-AND-BENCH.md) — test suites, diagnostics, and loopback benchmarks.

---

## Enforcement Flow

```mermaid
flowchart TD
    Req["Incoming HTTP request"] --> Base["server.js baseline headers<br/>(CSP default-src 'self', nosniff, CORP, no-store)"]
    Base --> Loop["remoteAddress === 127.0.0.1<br/>no duplicate Host (else 400)<br/>Host === 127.0.0.1:&lt;port&gt;"]
    Loop -- "Fail" --> NatErr{"nativeRoute active AND<br/>/native or /native/*?"}
    NatErr -- "Yes" --> NatHdrErr["Apply nativeHeaders(port)<br/>403 { error: 'origin' } or 400 { error: 'invalid' }"]
    NatErr -- "No" --> BaseErr["403 { error: 'origin' } or 400 { error: 'invalid' }"]
    Loop -- "Pass" --> Dispatch{"Path starts with<br/>/native or /native/?"}

    Dispatch -- "Yes" --> NH["nativeHeaders(port)<br/>COOP / COEP / CORP / strict CSP"]
    NH --> NOrigin["remote/local === 127.0.0.1, Host exact,<br/>optional Origin exact, Sec-Fetch-Site"]
    NOrigin -- "Fail" --> E403["403 { error: 'origin' }"]
    NOrigin -- "Pass" --> NMethod{"Method === GET?<br/>(or POST /native/perf)"}
    NMethod -- "No" --> E405["405 { error: 'method' }"]
    NMethod -- "Yes" --> NRoute["/native 308 | /native/ HTML | OWN map<br/>meta JSON | resolve | POST perf<br/>scanApp O_NOFOLLOW | cfg/ | archive/"]

    Dispatch -- "No" --> LegPost["GET static / /api/target / /api/select-server,<br/>GET/POST /api/parity, or POST /api/* (Origin + JSON)<br/>Body limit (2 KiB; 12 KiB /api/action);<br/>/api/select-server &amp; /api/allow-server require page token"]

    WS["HTTP Upgrade"] --> WSPath{"pathname === /udp?"}
    WSPath -- "No" --> WSRej404["404"]
    WSPath -- "Yes" --> WSAuth["Loopback + exact Host + required Origin<br/>else 403 & rejectedOrigins++"]
    WSAuth --> WSKey["sec-websocket-key & upgrade: websocket<br/>else 400"]
    WSKey --> Relay["RFC 6455 masked FrameReader<br/>effectiveRelayAllow() + port &gt; 0"]
```

---

## 1. Cross-Origin Isolation & Security Headers (`nativeHeaders()`)

`nativeHeaders(port)` in `lib/native-app.js` emits the full isolation header set on **every**
`/native` and `/native/*` response — `200`, `206`, `308`, `400`, `403`, `404`, `405`, `409`, `416`, `500`, and
`503` — supporting `SharedArrayBuffer`, `WASM_WORKERS`, and `AudioWorklet` without widening CSP.

| Header | `/native` & `/native/*` (`nativeHeaders(port)`) | Legacy routes (`server.js`) |
| --- | --- | --- |
| `Cross-Origin-Opener-Policy` | `same-origin` | *(omitted)* |
| `Cross-Origin-Embedder-Policy` | `require-corp` | *(omitted)* |
| `Cross-Origin-Resource-Policy` | `same-origin` | `same-origin` |
| `X-Content-Type-Options` | `nosniff` | `nosniff` |
| `Referrer-Policy` | `no-referrer` | `no-referrer` |
| `Cache-Control` | `private, no-store` | `no-store` |
| `Content-Security-Policy` | Strict policy below (`default-src 'none'`) | `default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'` |

Exact `/native` CSP directives from `nativeHeaders(port)`:

| Directive | Value | Notes |
| --- | --- | --- |
| `default-src` | `'none'` | Deny-by-default for every unlisted fetch class. |
| `script-src` | `'self' 'wasm-unsafe-eval'` | Permits WebAssembly compilation without `'unsafe-eval'` or `'unsafe-inline'`. |
| `worker-src` | `'self'` | Restricts Web Workers and AudioWorklet processors to same-origin scripts. |
| `connect-src` | `'self' ws://127.0.0.1:<port> wss://127.0.0.1:<port>` | Scoped strictly to the bound loopback port. |
| `style-src` | `'self'` | Disallows inline styles and external stylesheets. |
| `base-uri` | `'none'` | Prevents `<base>` URL hijacking. |
| `form-action` | `'none'` | Blocks form submissions. |
| `frame-ancestors` | `'none'` | Prevents clickjacking / framing. |
| `object-src` | `'none'` | Blocks plugin embeds (`<object>`, `<embed>`). |

No `'unsafe-eval'`, `'unsafe-inline'`, `unsafe-hashes`, wildcards (`*`), `data:`, or `blob:`
sources appear anywhere in `nativeHeaders(port)`.

Outer-guard and error-path parity: when `server.js` rejects a `/native` or `/native/*` request at its
initial `remoteAddress` / duplicate-`Host` (`400`) / `Host` (`403`) gate (before `nativeRoute()`
executes), or catches an uncaught error (`500 { error: 'internal' }` and other mapped statuses) while
`!res.destroyed`, it explicitly copies `nativeHeaders(server.address().port)` onto the response.
Legacy routes never emit COOP or COEP and never carry `'wasm-unsafe-eval'`.

---

## 2. Loopback, DNS-Rebinding `Host`, `Origin`, `Sec-Fetch-Site` & `405` Guards

All request-origin checks run **before** routing and **before** the HTTP method check (`403`
always takes precedence over `405`).

| Guard | Where enforced | Allowed | Rejected examples | Response |
| --- | --- | --- | --- | --- |
| Socket loopback | `server.js`, `lib/native-app.js`, `lib/udp-relay.js` | `req.socket.remoteAddress === '127.0.0.1'` (and `localAddress === '127.0.0.1'` in `nativeRoute`) | `::1`, `::ffff:127.0.0.1`, `0.0.0.0`, LAN IPv4 | `403 { error: 'origin' }` |
| Duplicate `Host` (RFC 9110 §7.2) | `server.js`, `lib/native-app.js` (`hasDuplicateHost()`) | At most one `Host` header field in `req.rawHeaders` (case-insensitive) | Two or more `Host` header lines (including mixed case) | `400 { error: 'invalid' }` (with `nativeHeaders(port)` on `/native*`) |
| DNS-rebinding `Host` | `server.js`, `lib/native-app.js`, `lib/udp-relay.js` | Exact `'127.0.0.1:' + port` | `evil.example:<port>`, `127.0.0.1.evil.example:<port>`, `127.0.0.1:<port>.evil.example`, `localhost:<port>`, `[::1]:<port>`, bare `127.0.0.1`, wrong port, trailing whitespace, missing `Host` | `403 { error: 'origin' }` (missing `Host` may return HTTP `400` from parser or `403`) |
| `Origin` (`/native*`) | `lib/native-app.js` | Absent, or exact `'http://127.0.0.1:' + port` | `https://127.0.0.1:<port>`, `http://localhost:<port>`, wrong port, suffix spoof, `'null'`, `''`, foreign origin | `403 { error: 'origin' }` |
| `Origin` (legacy `POST /api/*`) | `server.js` | **Required**; exact `'http://127.0.0.1:' + port` plus `Content-Type: application/json` (media type before `;`) | Missing, foreign, non-JSON content type | `403 { error: 'origin' }` |
| `GET/POST /api/parity` headers & rate | `server.js` | Exact `X-World-Session` matching active session, no duplicate `X-World-Session` or `Content-Type`, `Sec-Fetch-Site` absent or `'same-origin'`, `Origin` + `Content-Type: application/json` on `POST`, `<= 30` req/`1000 ms` per session | Duplicate header (`400`), foreign `Sec-Fetch-Site` / bad `POST` `Origin` or `Content-Type` (`403`), missing/stale `X-World-Session` (`403`), over rate limit (`429`) | `400 { error: 'invalid' }`, `403 { error: 'origin' \| 'session' }`, or `429 { error: 'busy' }` |
| `Origin` & `Sec-Fetch-Site` (`/udp` WS upgrade) | `lib/udp-relay.js` | **Required** exact `Origin: http://127.0.0.1:<port>`, `Sec-Fetch-Site` absent or `'same-origin'`, `GET` HTTP/1.1+, `Connection: upgrade`, `sec-websocket-version: 13` | Missing/mismatched origin or foreign `Sec-Fetch-Site` (`403`), bad handshake (`400`), `activeSessions >= 64` (`503`) | `403` (increments `rejectedOrigins`), `400`, or `503` |
| `Sec-Fetch-Site` (`/native*`) | `lib/native-app.js` | Absent (non-browser CLI probes), `'same-origin'` on any `/native*` route, or `'none'` **solely** on `/native/` HTML page | `'cross-site'`, `'same-site'`, `''`, unknown values, whitespace-padded values (exact untrimmed compare), `'none'` on `/native` or any subresource | `403 { error: 'origin' }` |
| HTTP method (`405`) | `lib/native-app.js` | `GET` on `/native` and `/native/*`, except `POST` only on `/native/perf` (when `perfDir` is active; requires `Content-Type: application/json`) | Wrong method on any `/native*` route (`405`); non-JSON `Content-Type` on `POST /native/perf` (`415`) | `405 { error: 'method' }` with `nativeHeaders(port)` and `Allow: GET` (or `Allow: POST` on `/native/perf`); `415 { error: 'type' }` |
| Server choice token (`/api/select-server`, `/api/allow-server`) | `server.js` | One-time 48-hex token (`SELECT_TOKEN_TTL_MS = 10 min`, `SELECT_TOKEN_MAX = 64`, `timingSafeEqual`) injected only on root `GET /` document navigations (non-`/native` `Referer`); no duplicate `Origin`/`Sec-Fetch-Site`/`Content-Type`; no prototype keys | Missing/reused/expired token (`403 { error: 'token' }`), duplicate headers (`403`), in-game change (`409 { error: 'inWorld' }`), blocked/non-public IP (`403 { error: 'blockedAddress' }`) | `400`, `403`, or `409` JSON (rotates `nextToken` on valid token) |

Additional legacy API guards in `server.js` and `lib/destination.js`:
- Body limits: `2048` bytes default for `POST /api/*` (including `POST /api/parity`); `12288` bytes for `POST /api/action`.
- Malformed or non-object JSON bodies return `400 { error: 'invalid' }`.
- `POST /api/action` requires an active world session matching `X-World-Session` (`403 { error: 'session' }`).
- `GET/POST /api/parity` additionally rejects non-`GET`/`POST` methods (`404 { error: 'missing' }`), duplicate `X-World-Session` / `Content-Type` headers (`400 { error: 'invalid' }`), foreign `Sec-Fetch-Site` values (`403 { error: 'origin' }`), forbidden prototype keys (`__proto__`, `constructor`, `prototype`) recursively via `hasForbiddenParityKey()`, unknown `kind` / `tier` values (`kind` in `snapshot`/`reset`/`dispatch`; `tier` in `PARITY_TIERS`), invalid action names (must match `/^[a-zA-Z][a-zA-Z0-9]{0,63}$/`), and `args` arrays longer than `8` entries. Rate-limited per session (`30` requests per `1000 ms`, else `429 { error: 'busy' }`).
- Single-target server selection (`POST /api/select-server`, `POST /api/allow-server`): pins one resolved login IPv4 (and optionally one explicitly approved blocked game-server IPv4 `connectionIp`), applies an in-memory `login.cfg` / `client.cfg` override via `applyLoginTarget()` without modifying disk files, invalidates the active `/native/` launch packet, and narrows `/udp` and `/native/resolve` exclusively to those pinned IP(s).
- Scene endpoints validate `X-Visual-Edition` against the active installation edition (`409 { error: 'gameFiles' }`).
- `destination()` and `validHost()` (`public/endpoint.js`) accept a single numeric IPv4 destination (`1..223`, excluding `169.254.*` and `.255`) and integer port `1..65535`; galaxy-advertised hosts are never trusted.

---

## 3. Path & Asset Isolation (`OWN` Anti-Shadowing)

No client-supplied filesystem path is ever opened. Everything served under `/native/` comes from
either built-in repository assets (`public/native/`), the operator's `SWG_NATIVE_APP` directory,
or the installation currently selected by `GameFiles`.

### `OWN` built-in route map (`lib/native-app.js`)

The `OWN` map reserves 16 routes served exclusively from `public/native/`:

| Route | Backing file | `Content-Type` |
| --- | --- | --- |
| `/native/native-audio-zones.mjs` | `public/native/audio-zones.mjs` | `text/javascript` |
| `/native/native-boot.mjs` | `public/native/boot.mjs` | `text/javascript` |
| `/native/native-frustum-hiz-cull.mjs` | `public/native/frustum-hiz-cull.mjs` | `text/javascript` |
| `/native/native-haptics.mjs` | `public/native/haptics.mjs` | `text/javascript` |
| `/native/native-hd-files.mjs` | `public/native/hd-files.mjs` | `text/javascript` |
| `/native/native-opfs-import.mjs` | `public/native/opfs-import.mjs` | `text/javascript` |
| `/native/native-pbr-profile.mjs` | `public/native/pbr-profile.mjs` | `text/javascript` |
| `/native/native-perf.mjs` | `public/native/perf.mjs` | `text/javascript` |
| `/native/native-profile-import.mjs` | `public/native/profile-import.mjs` | `text/javascript` |
| `/native/native-render-graph-slots.mjs` | `public/native/render-graph-slots.mjs` | `text/javascript` |
| `/native/native-render-graph-v3.mjs` | `public/native/render-graph-v3.mjs` | `text/javascript` |
| `/native/native-render-graph-v4.mjs` | `public/native/render-graph-v4.mjs` | `text/javascript` |
| `/native/native-screenshots.mjs` | `public/native/screenshots.mjs` | `text/javascript` |
| `/native/native-stock.mjs` | `public/native/stock.mjs` | `text/javascript` |
| `/native/native-user-files.mjs` | `public/native/user-files.mjs` | `text/javascript` |
| `/native/native.css` | `public/native/native.css` | `text/css` |

`scanApp(dir)` performs a **one-level** scan of `SWG_NATIVE_APP` at startup and admits only entries
where:
1. `entry.isFile()` is true (rejects symlinks, directories, FIFOs).
2. The name matches `/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(mjs|js|wasm)$/`.
3. `!OWN.has(entry.name)` — preventing any decoy file in `SWG_NATIVE_APP` from shadowing built-in
   routes or being selected as `entry`.

Sidecars (`indices.json`, `loose.json`), dotfiles (`.hidden.js`), backups (`*.bak`), text notes,
nested subdirectories, mixed-case routes, traversal sequences (`..`, `%2e%2e`, `%2f`, `%5c`),
double slashes, trailing slashes, backslashes, and NUL bytes all return `404` (or `400` from the
raw HTTP parser) with full `nativeHeaders(port)`. Traversal beginning with `/native/` stays trapped
inside `nativeRoute()` and never falls through to legacy routes such as `/api/target`.

---

## 4. Symlink, `O_NOFOLLOW` & Identity-Stamp TOCTOU Protection

Every file identity check computes a `bigint` stamp after asserting `stat.isFile()`:

```js
const identity = stat => {
  check(stat.isFile());
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
};
```

| Path / Helper | Module | Protection |
| --- | --- | --- |
| `readHead(path, stamp, bytes, offset)` | `lib/native-app.js` | Sync admission for `indices.json`, `loose.json`, archive heads, index blocks, and loose files: `lstatSync` == stamp → `openSync(O_RDONLY \| O_NOFOLLOW \| O_NONBLOCK)` → `fstatSync` == stamp → read loop (`got > 0`) → `fstatSync` == stamp **and** `lstatSync` == stamp → `closeSync` in `finally`. |
| `readAt({ path, stamp }, offset, bytes)` | `lib/native-app.js` | Async reads for cfgs, optional HD tails, and artwork: `lstat` == stamp → `open(O_RDONLY \| O_NOFOLLOW \| O_NONBLOCK)` → `file.stat()` == stamp → read loop (`bytesRead > 0`) → `file.stat()` == stamp **and** `lstat` == stamp → `file.close()` in `finally`. `/native/archive/<id>` chunks use `createArchiveHandlePool({ openFn: open, lstatFn: lstat, verifyPathOnRead: true }).readAt()` from `lib/native-archive-handles.js` with `nlink === 1n`, pre/post identity verification, and catalog-swap/shutdown cleanup. |
| `readConfinedFile(baseDir, relPath)` | `lib/native-app.js`, `server.js` | Async static asset loader for `public/` (`/native/`, `OWN`, and legacy static routes) and `node_modules/three/build/`: `realpath(baseDir)` → `resolve()`/`relative()` boundary check → `lstat(..., { bigint: true })` asserting `isFile()` → `realpath(target) === target` inside `base` → `open(O_RDONLY \| O_NOFOLLOW \| O_NONBLOCK)` → pre-/post-read `file.stat({ bigint: true })` 5-tuple identity check → `file.close()` in `finally` (`nativeRoute` returns `404 { error: 'missing' }` on failure). |
| `app.has(name)` streaming | `lib/native-app.js` | `lstat` regular-file check, `open(O_RDONLY \| O_NOFOLLOW \| O_NONBLOCK)` verifying `identity(handle.stat()) === identity(info)` (else `409 { error: 'changed' }`; `404 { error: 'missing' }` if `lstat`/`open` throws), early exit if `res.destroyed \|\| res.headersSent \|\| res.writableEnded`, `0`-byte short-circuit via `res.end()`, otherwise `handle.createReadStream({ start: 0, end: size - 1, autoClose: true })` cleaned up via `res.once('close', closeStream)` and `pipeline(stream, res, ...)` (destroying both stream and `res` on error or client abort). |
| `realpathSync.native(path) === path` | `lib/native-app.js` | Enforced on `indices.json`, `loose.json`, every pinned archive in `buildCatalog()`, every loose file in `bindLoose()`, and the selected folder inside `readLaunch()`. |
| `loadPins()` / `loadLoosePins()` | `lib/native-app.js` | Requires regular file, `0 < size <= 524288` (512 KiB), and matching `realpathSync.native`. Rejects live/dangling symlinks, directories, empty files, oversized files, and FIFOs without blocking. Missing `indices.json` disables archives (`503 { error: 'noCatalog' }`); invalid or symlinked `indices.json` throws at startup. Non-`hd` editions ignore `loose.json`. |
| Post-read selection check | `lib/native-app.js` | `readLaunch()` re-checks `chosen === await selection()` and canonical folder path; `/native/archive/<id>` re-checks `chosen === current` before emitting `206`. |
| `directory()` / `coverageCLI()` | `lib/native-coverage.js` | Optional `--native-coverage` diagnostic opens verified records with `O_RDONLY \| O_NOFOLLOW`, checks the 5-tuple `fstatSync` stamp before and after reading directories, validates the CLI watch list with `lstatSync` (`isFile()`, `<= 256 KiB`), and parses manifest/watch-list JSON via `parseUniqueJson()`. |

On any mismatch — in-place same-size overwrite, unlink + symlink swap, truncation, deletion, or
directory replacement — the read aborts in `finally` (closing the handle), returns `409` with zero
partial bytes, and leaves sibling archives intact.

### Historical config stripping (`lib/native-historical.js`)

In `historical` edition, `custom.cfg`, `remaster_gfx.cfg`, and `nextgen.cfg` are never served
directly. `historicalFiles()` synthesizes `historical.cfg` from pinned `stock` mounts plus
strictly validated display overrides, and strips from stock cfgs:
- Mount/path keys: `searchPath`, `searchTree`, `searchTOC`, `searchAbsolute`, `searchCache`, `maxSearchPriority`.
- Sections: `[NextGen*]`, `[Remaster*]`.
- Filesystem paths: drive letters (`C:`), leading slashes (`/` or `\`), parent segments (`..`).
- Remaster keys: `sceneGrade`, `sceneContact`, `shadowMapTier`, `cloudHorizon`, and `[ClientAudio]` `host`/`dll`/`uploadBudget`.
- Parser escape hatches: dot-directives (except allow-listed stock `.include` lines in `client.cfg`), unquoted chained `&` assignments, and NUL bytes (`\0`).

---

## 5. Pin, Loose-File & Range Protocol Bounds

### `parsePins(text)` & `buildCatalog()` (`lib/native-app.js`)

| Field / Limit | Constraint |
| --- | --- |
| Array length | `1..512` rows (non-empty array; JSON syntax errors throw). |
| `name` | Unique lowercase string matching `/^[a-z0-9_][a-z0-9_.-]{0,90}\.(tre\|toc)$/`, no `..`. |
| `role` | Strictly one of `'stock'`, `'source'`, `'hd'`. |
| `priority` | `null` or integer `0..99`. |
| `bytes` | Integer `36..2147483647` (`INT_MAX`). |
| `head` | Integer `1..min(bytes, 16777216)` (`MAX_HEAD` = 16 MiB). |
| `sha256` | Lowercase 64-hex string covering the first `head` bytes. |
| `indexHash` | Optional (`null` / omitted) or lowercase 64-hex string; requires `head >= 32`, `offset + size <= bytes`, and `size <= 8388608` (`MAX_INDEX` = 8 MiB). |
| Manifest projection | Exposes only `{ name, id, bytes, priority }` (plus optional `sha256` from validated `fileSha256`) with opaque 32-hex IDs (HMAC-SHA256 of `(swg-archive-id-v1, realPath, size, mtimeNs)` keyed by mode-`0600` `SWG_NATIVE_ID_KEY` / `runtime/native-archive-id.key`, with per-process `randomBytes(16)` fallback; retired catalog LRU cap `RETIRED_MAX = 16384`); extra pin fields and host paths never leak. |

### `validateLoose(rows, edition)` & `bindLoose()` (`lib/native-app.js`)

| Field / Limit | Constraint |
| --- | --- |
| Edition gate | `undefined` returns `[]` on any edition; any defined list requires `edition === 'hd'`. |
| Array length & order | `1..1024` rows, strictly increasing UTF-16 order (`name > last`), rejecting duplicates and unsorted entries. |
| `name` length | `< 260` characters. |
| Total bytes | Sum of all `bytes` `<= 33554432` (32 MiB). |
| Fixed root allow-list (`looseRootSizes`) | Exact case-sensitive name and byte length: `defaultLights.iff` (`24`), `footstep_surface_map.json` (`22926`), `pbr_materials.json` (`27316`), `reverb_zones.json` (`2733894`). |
| Typed path allow-list (`looseTypes`) | 8 lowercase regexes (`ui/*.{ui,inc}`, `{object,datatables}/**/*.iff`, `string/**/*.stf`, `appearance/**/*.{apt,flr,lod,msh,swh}`, `clientdata/**/*.cdf`, `{customization,misc}/*.iff`, `shader/*.sht`, `texture/*.dds`) with `36 <= bytes <= 4194304` (4 MiB). |
| Digest check (`bindLoose`) | Enforces lowercase 64-hex `sha256` (not checked by `validateLoose()` alone) and verifies the full file digest before issuing an opaque 32-hex ID (HMAC-SHA256 minter or random fallback). |

### Range, header & diagnostic bounds

- **Archive protocol header:** `GET /native/archive/manifest` and `GET /native/archive/<id>` require exact untrimmed `X-SWG-Archive: range-v1` (else empty `403 application/octet-stream`).
- **Archive `Range`:** `/native/archive/manifest` rejects any `Range` with `416`. `/native/archive/<id>` requires one explicit closed range `bytes=a-b` (`/^bytes=(\d{1,10})-(\d{1,10})$/`) with `a <= b < length` and `b - a < MAX_RANGE` (`524288` B / 512 KiB); otherwise returns `416` with `Content-Range: bytes */<length>`.
- **Config files (`cfg/`):** `MAX_CFG = 1048576` B (1 MiB) — larger files are excluded from `config.json`, `args`, and return `404`. `parseRange(header, length)` requires `Number.isSafeInteger(length) && length >= 0` (returning `null` → `416` for negative, fractional, `NaN`, or unsafe lengths) and supports `bytes=a-b`, `bytes=a-`, and `bytes=-n` (clamping end to EOF; rejecting multi-ranges, `bytes=-0`, `bytes=-`, reversed, or >15-digit bounds with `416`).
- **Launch snapshot (`X-SWG-Boot`):** Mismatched or stale `X-SWG-Boot` returns `409` on `/native/cfg/<name>`, `/native/archive/manifest`, and (including missing `X-SWG-Boot`) `/native/terrain.cfg` and `/native/materials.cfg`.
- **DNS resolver (`GET /native/resolve`):** accepts a single non-numeric DNS `name` (`<= 253` chars), enforces a `3 s` timeout, returns at most `8` IPv4 answers filtered through `effectiveRelayAllow`, and rate-limits to a `20`-request burst refilled every `500 ms` with at most `2` concurrent lookups (`429 { error: 'busy' }`).
- **Optional coverage (`lib/native-coverage.js`):** `--native-coverage` accepts `1..512` distinct lowercase virtual keys (no `..`), caps recorded ranges at `65536`, prints aggregate status to `stderr` only on `SIGINT`/`SIGTERM`, and exposes no HTTP endpoint, paths, IDs, or payloads.
- **Optional frame log (`POST /native/perf`):** accepts `application/json` only (`415`), `PERF_MAX_BODY = 256 KiB`, `PERF_MAX_LINES = 600` per request, 16-hex session `id`, and rebuilds each record strictly from allow-listed numeric/enum fields (no free text or paths) into private mode-`0700`/`0600` JSONL files (`PERF_MAX_FILE = 64 MiB`, `PERF_MAX_FILES = 512`, else `507 { error: 'full' }`).

---

## 6. Legacy Route Boundary

Legacy routes (`/`, `/client.js`, `/api/target`, `/api/visual`, and `404` responses) never leak
`SWG_NATIVE_APP` files, `indices.json`, `loose.json`, `bootId`, `profileNamespace`, or local paths.

---

## 7. RFC 1918 UDP Relay Confinement (`lib/udp-relay.js`)

The `/udp` bridge relays raw datagrams for the native client's SOE UDP stack (one WebSocket owns a
primary UDP socket — port-locked when possible — plus connected per-peer secondary sockets capped
at `MAX_PEERS = 64` with LRU eviction; 6-byte header `[IPv4(4)][port uint16 BE]` + payload) and
refuses to act as an open proxy.

- **Strict IPv4 grammar:** `STRICT_IPV4_RE = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/`
  with every octet `<= 255`. Rejects whitespace, newlines, empty octets, hex (`0x...`), octal /
  leading zeros (`0177.0.0.1`), signed/scientific notation, IPv6 (`::1`, `::ffff:127.0.0.1`),
  integer coercions, and non-string inputs.
- **Address allow-list (`relayAllowed(ip)`):**

| Range | Decision | Purpose |
| --- | --- | --- |
| `127.0.0.0/8` | Allowed | Loopback lab servers |
| `10.0.0.0/8` | Allowed | RFC 1918 private network |
| `172.16.0.0/12` (`172.16.0.0`–`172.31.255.255`) | Allowed | RFC 1918 private network |
| `192.168.0.0/16` | Allowed | RFC 1918 private network |
| Public IPv4, `0.0.0.0`, `100.64.0.0/10`, `169.254.0.0/16`, `224.0.0.0/4`, `255.255.255.255` | Dropped (`droppedPackets++`) | Prevents external/link-local/CGNAT/multicast/broadcast egress |
| Operator `SWG_UDP_ALLOW` | Allowed (when set; hard ceiling for server choice) | Up to `RELAY_ALLOW_MAX = 32` canonical `/16`–`/32` unicast IPv4 entries; invalid entries throw at startup |
| Single-target `selectedServer` (`/api/select-server`, `/api/allow-server`) | Allowed **exclusively** for `selectedServer.ip` (+ approved `connectionIp`) | Overrides default loopback/RFC 1918 and `SWG_UDP_ALLOW` while active; always refuses reserved/link-local/multicast/broadcast (including `.255`); records eligible blocked IPs for explicit approval on `/` |

- **Upgrade & framing guards:**
  - Exact leading-slash raw path and pathname `/udp` (else `404`).
  - `remoteAddress === '127.0.0.1'` (else `403` and `rejectedOrigins++`), no duplicate raw `Host` header field (else `400`), exact `host === '127.0.0.1:<port>'`, exact `origin === 'http://127.0.0.1:<port>'`, and `sec-fetch-site` absent or `'same-origin'` (else `403` and `rejectedOrigins++`).
  - Requires `GET`, HTTP/1.1+, `Connection: upgrade`, `upgrade: websocket`, `sec-websocket-version: 13`, and canonical 16-byte base64 `sec-websocket-key` (else `400`); rejects with `503` when `activeSessions >= DEFAULT_MAX_SESSIONS` (`64`).
  - Drops port `0` and binary frames shorter than `6` bytes (`droppedPackets++`).
  - `FrameReader` (RFC 6455) rejects unmasked client frames, non-zero RSV bits, reserved opcodes, fragmented/oversized control frames, and invalid close codes/non-UTF-8 close reasons; caps fragmented messages at `MAX_FRAGMENTS = 128`, bounds 64-bit lengths and reassembly at `MAX_DATAGRAM + 6` (`65513` bytes, `MAX_DATAGRAM = 65507`), and closes idle sessions with code `1000` after `DEFAULT_IDLE_TIMEOUT_MS` (`300000` ms).
  - Bound primary and per-peer UDP sockets request `RELAY_RECV_BUFFER = 4 MiB`; outbound backpressure drops inbound UDP frames when `socket.writableLength > 4 MiB` or `writableLength + headLen + payloadLen > 4 MiB` (`droppedPackets++`).
  - Outbound UDP queue caps (`MAX_INFLIGHT_UDP = 64`, `UDP_LOW_WATER = 32`, `MAX_PENDING_UDP = 4096`, `MAX_PENDING_UDP_BYTES = 4 MiB`): when `pendingUdp.length >= 4096` or `pendingUdpBytes + payload.length > 4 MiB`, the datagram is dropped (`droppedPackets++`), a warning is logged, and TCP reads are paused (`socket.pause()`) until `inFlightUdp + pendingUdp.length <= UDP_LOW_WATER`.
  - Live destination policy: the relay is the one decision point. Every datagram is checked against the current policy; a page that sent `SWG-LIVE/1` or `SWG-ASK/1 <ip> <port>` (to `0.0.0.0:0`) is told `SWG-VERDICT/1 allow|deny <ip>` for refusals and asks, and again after `relay.policyChanged()` (approval, new server, cleared choice), so approval and revocation reach a running page without a reload. The shim only caches verdicts; nothing is forwarded for an address the relay refuses, and the default stays closed.
  - Farewell on tab close: the page may register one Terminate datagram (≤ 512 B) per allowed peer with `SWG-TERM/1`. It is only ever sent to that peer, from that session's own port, once, when the session ends; a refused address is never registered.
  - Synthetic `SWG-ICMP/1 unreach`: on `ECONNREFUSED` from a connected peer or send error, emits a binary WS frame with header `0.0.0.0:0` and payload `SWG-ICMP/1 unreach <ip> <port>`, rate-limited per peer to `UNREACH_BURST = 2` per `UNREACH_COOLDOWN_MS = 250` ms (`unreachState` LRU-evicted map capped at `MAX_PEERS = 64`, refreshed on in-window retry); dropped (`droppedPackets++`) if `writableLength` or `writableLength + frameLen > 4 MiB`.
  - Closes UDP sockets (primary and per-peer secondary) and WebSocket on close, error, or RFC 6455 Close frame; client opcode `8` runs an idempotent graceful drain (`bindPromise` + `pendingUdp` + `inFlightUdp`, bounded by `.unref()`'d `CLOSE_DRAIN_MS = 1000`) with `data` listener removed and reads paused before closing UDP sockets and echoing Close (`.unref()`'d `CLOSE_FLUSH_MS = 25` destroy fallback), while `relay.close()` / server `close` immediately closes active sessions with `1001`.
- **Metrics isolation (`/native/udp-stats.json`):** `readUdpStats()` returns a detached object of
  non-negative safe-integer counters only (`activeSessions`, `packetsIn`, `packetsOut`, `bytesIn`,
  `bytesOut`, `droppedPackets`, `rejectedOrigins`) — no paths, IPs, or session tokens.

---

## 8. Upstream Push Safety (`origin=no_push`) & Tracked-File Hygiene

The upstream remote (`origin`) is strictly read-only: its push URL must remain locked to the
literal `no_push`, while all development pushes target `fork` (`Akilleez-QA/swg-web-client`).

| Tool | Enforcement |
| --- | --- |
| `tools/flywheel-remotes.mjs` (`runGateRemotes`) | Strips 28 redirect/exec/loader env vars (`GIT_REDIRECT_VARS`, incl. `LD_PRELOAD`, `LD_LIBRARY_PATH`, `GIT_SSH*`, `GIT_ASKPASS`), enforces `GIT_TIMEOUT_MS = 15_000`, inspects every effective push URL (`git remote get-url --push --all -- <name>`), and checks `pushInsteadOf`/`insteadOf` rewrites against all non-`fork` remotes (matching optional trailing dot/port and broad scheme-only/scp-like prefixes). Rejects multi-`pushurl` configs, unborn repos, detached `HEAD`, partial/corrupt metadata (`'invalid'`), non-fork push targets, and missing `fork`. Returns only redacted classifications (`ok`, `targets`, `head`, `branch`). |
| `tools/flywheel-doctor.mjs` (`checkOriginRemote`, `checkForkRemote`) | Fails if `origin` is missing, has multiple push URLs, or is not strictly `no_push`; fails if `fork` does not match `Akilleez-QA/swg-web-client`. |
| `tools/flywheel-ship.mjs` (`checkDestinations`) | Aborts before committing/rebasing **and** re-checks immediately before `git push fork` if `origin` (when present) is not strictly `['no_push']` or `fork` is not a single HTTPS URL for `Akilleez-QA/swg-web-client`. |
| `tools/flywheel-summary.mjs` | Reports read-only `origin=no_push` vs. `origin=exposed` / `origin=unknown` status alongside recent flywheel history. |

`tools/flywheel-doctor.mjs` (`TRACKED_FORBIDDEN_RULES`) also blocks committing forbidden local or
secret files:
- Game archives: `*.tre`, `*.toc`
- Keys & certificates: `*.pem`, `*.key`, `*.pfx`, `*.p12`, `*.jks`, `*.keystore`
- Environment files: `.env`, `.env.*` (excluding `.example`, `.sample`, `.template`)
- SSH private keys: `id_rsa`, `id_ed25519`, `id_ecdsa`, `id_dsa` (excluding `*.pub`)
- Local config/secrets: `game-folders.json`, `hd-library.json`, `server-address.json`, `credentials.json`, `secrets.json`, `.netrc`, `.npmrc`

---

## Verification Matrix

| Security Area | Verified Test Suite(s) |
| --- | --- |
| `nativeHeaders()` & AudioWorklet / `WASM_WORKERS` CSP (incl. `500` errors) | `test/native-gateway-headers-matrix.test.js`, `test/native-audioworklet-headers.test.js`, `test/native-error-sanitization.test.js` |
| `Sec-Fetch-Site`, duplicate `Host` (`400`), DNS-rebinding `Host`, `Origin`, `405` methods | `test/native-route-security.test.js`, `test/native-gateway-headers-matrix.test.js`, `test/native-server-static-fuzz.test.js` |
| `OWN` anti-shadowing & `scanApp` isolation | `test/native-own-assets.test.js`, `test/native-route-security.test.js` |
| Symlinks, `readConfinedFile()`, `O_NOFOLLOW`, sidecars & identity-stamp TOCTOU | `test/native-archive-protocol-edge.test.js`, `test/native-route-security.test.js`, `test/native-cfg-and-args-edge.test.js`, `test/native-coverage.test.js`, `test/native-server-static-fuzz.test.js` |
| Aborted `/native/*` app stream cleanup (`pipeline` + `close`) | `test/native-server-concurrency-stress.test.js` |
| `parsePins`, `validateLoose`, `buildCatalog` & range bounds (`parseRange` length guard) | `test/native-pins-security.test.js`, `test/native-archive-ranges.test.js`, `test/native-archive-protocol-edge.test.js`, `test/generate-native-pins.test.js`, `test/native-app.test.js` |
| Historical config stripping (`historicalFiles()`) | `test/native-historical.test.js` |
| Legacy boundary | `test/native-server-isolation.test.js` |
| RFC 1918 / single-target UDP confinement, RFC 6455 fuzzing, perf sink & stats counters | `test/udp-relay.test.js`, `test/udp-relay-strict-ip.test.js`, `test/udp-relay-fuzz.test.js`, `test/udp-relay-metrics.test.js`, `test/native-udp-stats.test.js`, `test/native-selected-server.test.js`, `test/perf-rec-frame-recorder.test.js` |
| `origin=no_push` & tracked-file hygiene | `test/flywheel-remotes.test.js`, `test/flywheel-doctor.test.js`, `test/flywheel-ship.test.js`, `test/flywheel-summary.test.js` |

### Quick CPU-only verification commands

```bash
# 1. Read-only health check (Node, origin=no_push, fork, OWN files, forbidden tokens/files, syntax)
CUDA_VISIBLE_DEVICES="" HIP_VISIBLE_DEVICES="" LIBGL_ALWAYS_SOFTWARE=1 __GLX_VENDOR_LIBRARY_NAME=mesa \
  npm run flywheel:doctor

# 2. Targeted security suites
CUDA_VISIBLE_DEVICES="" HIP_VISIBLE_DEVICES="" LIBGL_ALWAYS_SOFTWARE=1 __GLX_VENDOR_LIBRARY_NAME=mesa \
  node --test --test-isolation=none \
  test/native-route-security.test.js \
  test/native-gateway-headers-matrix.test.js \
  test/native-audioworklet-headers.test.js \
  test/native-own-assets.test.js \
  test/native-pins-security.test.js \
  test/native-archive-protocol-edge.test.js \
  test/native-server-isolation.test.js \
  test/udp-relay.test.js \
  test/udp-relay-strict-ip.test.js \
  test/udp-relay-fuzz.test.js \
  test/flywheel-remotes.test.js

# 3. Full suite + flywheel gates
CUDA_VISIBLE_DEVICES="" HIP_VISIBLE_DEVICES="" LIBGL_ALWAYS_SOFTWARE=1 __GLX_VENDOR_LIBRARY_NAME=mesa \
  npm run flywheel
```

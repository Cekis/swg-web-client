# Native client route (/native)

The gateway can serve the native SwgClient compiled to WebAssembly. The player opens one local page,
`http://127.0.0.1:<port>/native/`, and the native client runs there against our server through the `/udp` relay.

## Turning it on

The route is off unless an app directory is configured:

```sh
SWG_NATIVE_APP=/path/to/app node server.js
# or
node server.js --native-app /path/to/app
```

The app directory holds the Emscripten output (`SwgClient.mjs`, `SwgClient.wasm` and any other `.mjs`/`.js`/`.wasm`
files it loads) and the archive pin list `indices.json` published with the native archive adapter. Without the
variable or flag, `/native` returns the gateway's normal 404 and nothing else changes. `--preview-only` never
offers it. `SWG_NATIVE_PRESENT` selects the display contract:

- `canvas` (default), as in the boot harness: Module `canvas` is `#canvas`, and `mainScriptUrlOrBlob` is set.
- `draw`, for the present bridge (explicit draw-canvas display contract). The app is linked with
  `-sOFFSCREENCANVASES_TO_PTHREAD=#draw -sOFFSCREENCANVAS_SUPPORT=1 -sPROXY_TO_PTHREAD=1`. Module options are only
  `canvas: #draw, SWG_CANVAS: '#canvas'`. There is no `mainScriptUrlOrBlob`, because assertion builds reject it.
  `#draw` stays hidden and is never shown.

In both modes `#canvas` is the HWND: it is the only visible, focusable element and receives input and display. In
`draw` mode the renderer puts frames into it through a bitmaprenderer context it creates. The page never calls
`getContext`, runs a flush loop, transfers a canvas or layers anything over `#canvas`. Its box size comes from the
`#stage` CSS.

## Routes

| Path | Serves |
|---|---|
| `/native/` | Page: `#canvas` (HWND, the only visible and focusable element) and a hidden `#draw` (offscreen canvas for `present=draw`) |
| `/native/native-boot.mjs`, `/native/native.css` | Boot script and style (`public/native/`) |
| `/native/config.json` | Ready state, edition, entry module, cfg names present, launcher arguments, relay URL |
| `/native/<file>` | App files, allow-listed by a one-level scan at startup: names `[A-Za-z0-9_][A-Za-z0-9_.-]*.(mjs\|js\|wasm)`, regular files only |
| `/native/cfg/<name>` | Loose cfgs from the selected game folder. Fixed list: client, login, live, preload, options, user, custom, remaster_gfx, nextgen `.cfg`. At most 1 MiB, single Range supported |
| `/native/archive/manifest` | `{version:1, edition, files:[{name,id,bytes,priority}]}`. Ids are random per catalog |
| `/native/archive/<id>` | Exactly one explicit `Range: bytes=a-b`, at most 512 KiB, `b` inside the file. 206 with `Content-Range`. Otherwise 416 |

Archive requests need `X-SWG-Archive: range-v1`. This matches the native OsFile replacement, which issues synchronous
worker XHRs to `/native/archive/<id>`.

## Boot sequence

`native-boot.mjs` follows the boot harness. It checks `crossOriginIsolated` and reads `config.json` and the archive
manifest. Then it instantiates the module with the display options above and
`SWG_UDP_RELAY_URL=ws://127.0.0.1:<port>/udp` (the key `library_swg_winsock.js` reads), with `locateFile` under
`/native/`. It writes the cfgs
into `/swg`, mounts IDBFS at `/profile` and syncs it in. It binds the sealed archive catalog (`_swg_archive_add` /
`_seal`), changes directory to `/swg` and calls `callMain(['--','@custom.cfg','@remaster_gfx.cfg'])`. The stock cfgs
carry their own `searchTOC`/`searchTree` keys, so no second SharedFile section is merged. A build without the archive
exports, such as the current master boot build, still boots but gets a console warning: TRE archives are not bound.
The profile is synced out on exit and on `pagehide`.

## Security model

- Every request still passes the gateway's checks first: peer 127.0.0.1 and `Host` exactly `127.0.0.1:<port>`.
  The handler repeats them. It also requires the local address to be 127.0.0.1, any `Origin` to be
  `http://127.0.0.1:<port>`, and `Sec-Fetch-Site` to be `same-origin` (or `none` only for the page navigation).
  It accepts GET only.
- `/native` responses carry COOP `same-origin`, COEP `require-corp`, CORP `same-origin`, `nosniff`, `no-referrer`,
  `private, no-store` and the CSP `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self';
  connect-src 'self' ws://127.0.0.1:<port> wss://127.0.0.1:<port>; style-src 'self'; base-uri 'none'; form-action
  'none'; frame-ancestors 'none'; object-src 'none'`. No inline script or style, and no `unsafe-eval`. Other routes
  keep their existing headers.
- No path comes from the client. App files are looked up in the startup allow-list. Cfgs come from a fixed name list
  joined to the folder `GameFiles` has selected. Archives are reached only through opaque ids from the current catalog.
  Anything else returns 404. Symlinked cfgs and archives are refused (`lstat`, `O_NOFOLLOW`, realpath equality).
- Catalog admission mirrors the archive adapter. Only rows for the chosen edition are included: `historical` = stock;
  `hd` adds the HD rows; the GameFiles `historical`/`hd` choice maps directly. Each file must exist with the pinned size,
  and its pinned head (whole TOCs, TRE headers) and optional index block must match SHA-256. Each Range read checks
  the file's dev/ino/size/mtime/ctime before and after, and a changed file returns 409, never partial bytes.
- A new game folder or edition builds a new catalog with new ids. Old ids return 404, so the page must be reloaded
  (a fresh module per install, as the adapter requires).
- The UDP relay is unchanged: same-origin WebSocket, loopback and RFC 1918 destinations only.

## Checks

`test/native-app.test.js` uses temp dirs with synthetic files. It covers the 404 when the route is off, the headers,
the allow-list, path traversal, symlinks, cfg Range, archive Range bytes against a synthetic TRE, the 416 cases, edition
switching, changed files, foreign Origin/Host/Sec-Fetch-Site, POST, boot-side catalog binding, and both display
contracts (Module options, hidden `#draw`, a single focusable `#canvas`, no page-side context, transfer or overlay).

An end-to-end run needs a browser. The parent runs it under the GPU guard and the chromium-automation wrapper:
start the gateway as above, then open `http://127.0.0.1:<port>/native/`.

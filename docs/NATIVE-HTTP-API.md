# Classic gateway API

[Documentation](README.md) · [Project home](../README.md) · [Inside the port](performance/README.md)

The local gateway serves the Classic WebAssembly client, reads your installation and relays game traffic. To play, follow [Build Classic](../README.md) and [Playing and settings](PLAYING.md). Use this page to inspect a launch or work on the gateway.

[Check readiness](#check-readiness) · [Start a session](#start-a-session) · [Read game files](#archive-protocol-nativearchive) · [Diagnose a failure](#diagnose-a-failure) · [Relay](#websocket-udp-relay-udp) · [Optional diagnostics](#optional-diagnostics)

## Check readiness

After building, run `npm run classic` from the repository root. Open the printed address, normally `http://127.0.0.1:8787/`. If you set `SWG_WEB_PORT`, use that port throughout.

The command loads `SwgClient.mjs` and `SwgClient.wasm` from `native-app/`. For another build, use `node server.js --native-app <dir>`. With no flag, `node server.js` reads `SWG_NATIVE_APP`. Choose the installation containing `client.cfg` separately on the start page.

These two reads leave the active launch unchanged.

```sh
curl -fsS http://127.0.0.1:8787/api/target
curl -fsS http://127.0.0.1:8787/native/status.json
```

- **`GET /api/target`** returns the gateway defaults. Look for `"native": "/native/"`. Without a configured build, `/native/` and its subroutes return `404`.
- **`GET /native/status.json`** returns `ready`, `edition`, `entry`, `present`, `cfgs`, `args`, `profileNamespace`, `archivesConfigured` and `udp`. If `ready` is false, check the installation. `archivesConfigured` indicates the archive service is configured. The manifest request checks the files.
- Use status for polling. **`GET /native/config.json` can change the active launch.** Avoid copying local addresses, file names or raw responses into public reports.

## Start a session

`GET /` serves the setup page. Its JSON POSTs require the exact loopback origin, `Content-Type: application/json` and at most 2 KiB for the requests below. Use the page for account and server changes. See [request checks](SECURITY-ISOLATION.md#request-checks).

| Request | Purpose |
| --- | --- |
| `POST /api/game-files` | Inspect, choose or recheck the installation |
| `GET /api/select-server` | Read `selected`, `blocked` and any `refused` reason |
| `POST /api/select-server` | Set or clear the login override |
| `POST /api/allow-server` | Approve one eligible game server address |
| `POST /api/native-sign-in` | Pass the account details to Classic once |

### Choose a folder

Send an `action` of `status`, `choose` or `recheck`. With `browse` or `use`, also supply `folder`. Inspect `ready`, `issue` and `missing` even on `200`. Responses can contain local paths.

### Choose a server

With no override, Classic uses the installation’s login settings. To change the choice, leave the game first. Send `token` with either `target` containing `host` and UDP `port` (1–65,535), or `clear` set to true. A change invalidates the launch snapshot.

`selected` can be null or contain `host`, `ip`, `port` and optional `named` or `connectionIp`. For approval, send `token` and `host` matching `blocked.ip`. This replaces the single `connectionIp` and updates the relay.

The start page supplies a single-use token valid for ten minutes. Use `nextToken` for the next server change. After `403 token`, reload `/`.

### Sign in

With an account name, the start page sends `username` and `password` to the gateway, then opens `/native/#sign-in`. The gateway holds one pending sign-in in memory. The game page can collect it once within five minutes. A missing or expired sign-in returns `{}`. Leave account details out of URLs and logs.

## Read the launch snapshot

`GET /native` redirects to `/native/` with `308`. The [boot module](../public/native/boot.mjs) keeps reads for one launch together.

1. Send `GET /native/config.json`. Before folder selection the response is `{"ready":false,"edition":null,"profileNamespace":null}`.
2. Keep the returned `bootId`. Send it as `X-SWG-Boot` on the manifest and configuration reads. Load the entry script and its WebAssembly companion.
3. Probe `GET /native/config.json` with that same header before starting the game. A probe never commits a new launch. If `bootId` is missing or changed, discard the partial launch and reload.

| Ready response field | Type | Meaning |
| --- | --- | --- |
| `ready`, `archives` | booleans | Folder readiness and archive service availability. |
| `edition`, `profileNamespace` | strings | `source` and a [folder-specific profile](SECURITY-ISOLATION.md#classic-startup-files-and-browser-profiles). |
| `entry`, `present` | strings | `SwgClient.mjs` and `draw` by default. |
| `cfgs`, `args` | string arrays | Settings names and arguments, normally `["--"]`. |
| `udp` | URL | `ws://127.0.0.1:<port>/udp` |
| `bootId` | 32 lowercase hex digits | Identifies the committed settings for this launch. |
| `memory64` | optional `true` | The gateway detected shared 64-bit memory. |
| `selectedServer` | optional object | Resolved IPv4 address in `host` and a UDP `port`. |
| `udpAllow` | optional list | Configured ranges or selected and approved `/32` addresses. |

The relay also checks [server replies](SECURITY-ISOLATION.md#where-game-traffic-can-go) while the game runs.

The gateway compares `[profileNamespace, args, wasmStamp, …]`, any server choice and the names and hashes of the settings. A change produces a new `bootId` on the next launch. `X-SWG-Entry-Tag` identifies the entry script when available.

### Read settings

`GET /native/cfg/<name>` returns a listed file as text. Use the exact name from `cfgs`. A chosen server overrides login settings in memory and can add `login.cfg`. The gateway leaves your installation unchanged.

| Request | Result |
| --- | --- |
| No `Range` | `200` with the whole file |
| `bytes=a-b`, `bytes=a-` or `bytes=-n` | `206` with `Content-Range` |
| Unlisted file or stale launch | `404` for missing, `409` for a selection mismatch |
| Invalid or unsatisfiable range | `416` with `Content-Range: bytes */<length>` |

## Archive protocol (`/native/archive/*`)

### `GET /native/archive/manifest`

Send `X-SWG-Archive: range-v1` without `Range`. Include `X-SWG-Boot` to check the current launch. Here is a sample `200` response with invented names and IDs.

```json
{
  "version": 1,
  "edition": "source",
  "files": [
    {
      "name": "sample.tre",
      "id": "0123456789abcdef0123456789abcdef",
      "bytes": 4096,
      "priority": 8
    }
  ],
  "playerFiles": [
    {
      "name": "texture/sample.dds",
      "id": "123456789abcdef0123456789abcdef0",
      "bytes": 512
    }
  ]
}
```

- `files` contains 1–512 archives. Each entry has a `priority` of null or 0–99 and a size of 36 to 2,147,483,647 bytes. Classic reads whole tables of contents up to 16 MiB.
- Archive names are flat and lowercase. A `.tre` or `.toc` stem starts with a letter, digit or underscore. It can contain up to 91 letters, digits, underscores, dots or hyphens. Consecutive dots are forbidden.
- `playerFiles` appears only for eligible [loose resources](SECURITY-ISOLATION.md#loose-game-resources). Those resources take precedence over archive members. Each ID is unique across both lists.
- Optional `X-SWG-Game-Files` carries URI-encoded JSON with diagnostic notes, up to 20 names per list. Treat the header as local data.

### `GET /native/archive/<id>`

Use the **opaque ID** from the manifest. Request one inclusive range of 1–524,288 bytes. Both offsets must fall within the file. This request reads the first 36 bytes of the sample archive.

```http
GET /native/archive/0123456789abcdef0123456789abcdef HTTP/1.1
Host: 127.0.0.1:8787
X-SWG-Archive: range-v1
Range: bytes=0-35
```

The gateway returns the bytes after these response headers.

```http
HTTP/1.1 206 Partial Content
Content-Type: application/octet-stream
Accept-Ranges: bytes
Content-Range: bytes 0-35/4096
Content-Length: 36
```

`X-SWG-Boot` checks apply to the manifest and settings. Byte reads identify the file version by ID.

## Diagnose a failure

| Symptom | What to check |
| --- | --- |
| `400 invalid` | Check the body and remove duplicate headers. |
| `405 method` | Use GET on native routes except for `POST /native/perf`. |
| `403 origin` | Open `/` at the printed address and port. |
| Empty `403` on an archive request | Check the spelling and value of `X-SWG-Archive`. |
| `404` for an ID | Refresh the manifest to get the current IDs. |
| `409 gameFiles` or `409 selection` | Confirm the folder, select **Check again** and reload. |
| `409 archives`, `damaged` or `noMounts` | Inspect `missing`, local includes and server patches. |
| Empty `409` | Reload after any folder change or file update. |
| `416` | Omit `Range` on the manifest or fix the byte range. |
| `409 busy` or `409 inWorld` | Let a pending operation finish or leave the game before changing the server. |

## WebSocket UDP relay (`/udp`)

### Upgrade handshake

The browser opens the `udp` URL supplied by the launch. The gateway requires the exact `/udp` path, a loopback peer, matching `Host` and `Origin`, and same-origin Fetch Metadata when sent. The upgrade uses GET, HTTP/1.1 or later and `Sec-WebSocket-Version: 13`. Duplicate raw `Host` header fields fail with `400`.

A valid upgrade returns `101`. Invalid requests return `400 Bad Request`, `403 Forbidden`, `404 Not Found` or, when all 64 sessions are occupied, `503 Service Unavailable`.

### Binary frame format

Each binary message carries one UDP datagram. The browser masks client frames. The address is the destination on send and the source on receive.

| Bytes | Value |
| --- | --- |
| 0–3 | IPv4 address in network order |
| 4–5 | Unsigned 16-bit port in network order |
| 6 onward | Up to 65,507 payload bytes |

### Bounds, opcodes and error semantics

- A session tracks up to 64 peers. Unknown senders, disallowed destinations and malformed datagrams are dropped. The outbound queue holds up to 4,096 datagrams or 4 MiB. The WebSocket write limit is 4 MiB.
- The relay closes the socket with `1002` for invalid framing or `> 128` fragments. An invalid UTF-8 close reason yields `1007`. A message over 65,513 bytes yields `1009`. Idle sessions close after five minutes.
- The shim reserves `0.0.0.0:0` for local control messages. `SWG-LIVE/1` and `SWG-ASK/1` request policy verdicts. `SWG-VERDICT/1` reports decisions and `SWG-ICMP/1` reports unreachable ports.
- `SWG-TERM/1` registers a termination datagram of at most 512 bytes. After an abnormal disconnect, `SWG-RESUME/1` can recover the same socket within two seconds. Log out in game for a normal shutdown.

## Optional diagnostics

### Inspect the connection

**Check connection** uses `POST /api/check` to contact the login server without sending an account name. The response includes `latencyMs` on success. World entry can still fail.

`GET /native/udp-stats.json` returns seven counters. `packetsIn` and `bytesIn` count traffic from the browser. `packetsOut` and `bytesOut` count replies. Byte totals exclude the six-byte header. Check `activeSessions`, `droppedPackets` and `rejectedOrigins` before and after a connection attempt.

`GET /native/resolve?name=<host>` accepts one DNS name up to 253 characters and returns up to eight allowed IPv4 addresses. Lookups time out after three seconds. A `400` indicates invalid input, `404` no usable answer and `429` a busy resolver.

### Record performance

Open `/native/?perf=1` to enable the frame recorder. It sends `POST /native/perf` with JSON fields `id` and `lines`. The limits are 600 records and 256 KiB per request. Success returns `204`. A full log returns `507`.

`--native-coverage <watch.json>` enables local coverage reporting without adding routes. See [local data handling](SECURITY-ISOLATION.md#what-stays-on-this-computer).

## Load the compiled client (`/native/<app-file>`)

| Request | Status | Response |
| --- | --- | --- |
| `GET /native/<app-file>` | `200`, `403`, `404`, `405`, `409` or `304` | JavaScript or WebAssembly with an `ETag` |

The gateway scans the build directory once at startup. A file that changes while opening or hashing can return `409 { "error": "changed" }`. Restart after replacing the build. Matching `If-None-Match` returns `304`. A request for the entry script with its exact `?v=<tag>` can reuse a private cached copy for five minutes.

## Built-in Assets (`OWN` Allow-List)

The gateway serves these names from [the built-in modules directory](../public/native/) before checking the build directory. See [module exports](NATIVE-MODULES.md).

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

The fixed notice routes `/native/THIRD-PARTY-NOTICES.txt` and `/native/COPYING.LGPLv2.1` read from the build directory with repository fallback when absent.

## Check optional reference files

Ordinary Classic play needs no `indices.json`. When present, this private sidecar must be a valid 1–524,288 byte file. The gateway uses it to report differences from reference files. It does not restrict the names in your installation.

Each pin specifies a name, size, priority, `stock` or `source` role, `head` length up to 16 MiB and `sha256` of those bytes. Additional fields include `indexHash` for an index up to 8 MiB and optional `fileSha256` 64 lowercase hex digits long. For a pinned catalog, the optional `sha256` field on a manifest entry comes from `fileSha256`. The local folder scan does not add that field.

## Verify API changes

The [gateway](../server.js), [native routes](../lib/native-app.js) and [relay](../lib/udp-relay.js) define the wire format. Check the status, schema and range contracts with synthetic fixtures.

```sh
node --test test/native-status.test.js \
  test/native-api-schemas.test.js test/native-archive-ranges.test.js
```

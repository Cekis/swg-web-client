<div align="center">
<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/station.webp" width="100%" alt="A Rebel space station framed against Naboo, with the mesh visible along its left edge.">
</div>

[Field guide](README.md)  /  Reference

# Classic gateway API

**Poll `GET /native/status.json` to [check readiness](#check-readiness).** Calling `GET /native/config.json` without a launch ID can change the active launch.

[Start a session](#start-a-session) · [Inspect a launch](#read-the-launch-snapshot) · [Read game files](#archive-protocol-nativearchive) · [Look up an error](#diagnose-a-failure) · [Relay](#websocket-udp-relay-udp) · [Diagnostics](#optional-diagnostics)

## Check readiness

After [building Classic](../README.md), run `npm run classic` from the repository root. Use the printed port in a second terminal. The default is `8787` unless you set `SWG_WEB_PORT`. Both requests leave the launch unchanged.

```sh
curl -fsS http://127.0.0.1:8787/api/target
curl -fsS http://127.0.0.1:8787/native/status.json
```

| Result | Next step |
| --- | --- |
| `GET /api/target` lacks `"native": "/native/"` | Configure the build directory. Otherwise `/native/` and its subroutes return `404`. |
| `GET /native/status.json` reports `ready=false` | Choose the installation containing `client.cfg` on the [start page](PLAYING.md). |
| `ready=true` and `archivesConfigured=true` | The archive service is configured. [Read the manifest](#get-nativearchivemanifest) to check actual files. |

Status also returns `edition`, `entry`, `present`, `cfgs`, `args`, `profileNamespace` and `udp`. Keep local paths, addresses and raw responses out of public reports.

<details>
<summary>Point the gateway at a different build</summary>

`npm run classic` serves `SwgClient.mjs` and `SwgClient.wasm` from `native-app/`. Use `node server.js --native-app <dir>` for another build. Without that flag, `node server.js` reads `SWG_NATIVE_APP`. The [build directory](#load-the-compiled-client-nativeapp-file) is separate from the installation you choose on the start page.

</details>

## Start a session

`GET /` serves the start page. Use it to change the folder, server or account. Its POST requests below require the exact loopback origin, `Content-Type: application/json` and a body of at most 2 KiB. See [request checks](SECURITY-ISOLATION.md#request-checks).

### Choose a folder

Send one `action` to `POST /api/game-files`.

| Action | Purpose | Additional field |
| --- | --- | --- |
| `status` | Inspect the selection | None |
| `choose` | Open the Windows picker | None |
| `browse` | List folders | Absolute `folder` path, or an empty string for Windows drives |
| `use` | Select an installation | Absolute `folder` path |
| `recheck` | Retry the choice or reload the saved folder | None |

**Check `folder` even on `200`.** A failed choice can leave the previous folder active with `ready=true`. Inspect `issue` and `missing` before launching.

### Choose a server

Read `GET /api/select-server`. If `selected` is `null`, Classic uses the installation’s login settings. For stalled logins, check `blocked` and any `refused` reason. Leave the game before switching servers. A change invalidates the launch snapshot.

<details>
<summary>Set, clear or approve an address</summary>

The start page supplies a single-use `token` valid for ten minutes. Send it with each change and use the returned `nextToken` for the next request. After `403 token`, reload `/`.

- To **set an override**, send `POST /api/select-server` with `token` and a `target` containing `host` and UDP `port` (1–65,535).
- To **clear the override**, send the same request with `token` and `clear` set to `true`. Clearing the input boxes alone leaves a previous selection active.
- To **approve an address**, send `POST /api/allow-server` with `token` and `host` matching `blocked.ip`. Approval replaces the single `connectionIp` and updates the relay.

`selected` is either `null` or an object with `host`, `ip`, `port` and optional `named` or `connectionIp`. The relay also checks [server replies](SECURITY-ISOLATION.md#where-game-traffic-can-go) during play.

</details>

### Sign in

With an account name, the start page sends `username` and `password` to `POST /api/native-sign-in` and opens `/native/#sign-in`. The gateway holds **one pending sign-in for up to five minutes**. The game collects it once. Missing, expired or previously collected details return `{}`. Keep credentials out of URLs and logs.

## Read the launch snapshot

`GET /native` redirects to `/native/` with `308`. The [boot module](../public/native/boot.mjs) uses one `bootId` to keep these requests together.

<picture>
  <source media="(max-width: 650px)" srcset="assets/gateway-snapshot-compact.svg">
  <img src="assets/gateway-snapshot.svg" alt="Poll status.json to check readiness without changing a launch. A ready config.json request without X-SWG-Boot can commit a launch. Send the bootId in that header to probe instead. If the ID is missing or changed, reload even on HTTP 200.">
</picture>

1. **Start** by sending `GET /native/config.json` without `X-SWG-Boot`. Save the returned `bootId`. Before folder selection the response is `{"ready":false,"edition":null,"profileNamespace":null}`.
2. **Load** the [manifest](#get-nativearchivemanifest) and [settings](#read-settings) with that ID in `X-SWG-Boot`. Load the entry script and its WebAssembly companion.
3. **Confirm** with `GET /native/config.json` and `X-SWG-Boot` before restoring the profile and again before starting the game. This probe never commits a launch.

**Even a `200` probe can omit `bootId`.** If the ID is missing or the [launch fields](../public/native/boot.mjs#L502-L508) differ, discard the partial launch and reload.

<details>
<summary>Read the fields of a ready launch</summary>

| Field | Type | Meaning |
| --- | --- | --- |
| `ready`, `archives` | booleans | Folder ready and archive service configured |
| `edition`, `profileNamespace` | strings | `source` and the [folder profile](SECURITY-ISOLATION.md#classic-startup-files-and-browser-profiles) |
| `entry`, `present` | strings | `SwgClient.mjs` and `draw` by default |
| `cfgs`, `args` | string arrays | Settings names and launch arguments, normally `["--"]` |
| `udp` | URL | `ws://127.0.0.1:<port>/udp` |
| `bootId` | 32 lowercase hex digits | Committed launch ID |
| `memory64` | optional `true` | Shared 64-bit memory detected |
| `selectedServer` | optional object | Resolved IPv4 address in `host` and UDP `port` |
| `udpAllow` | optional list | Configured ranges or selected and approved `/32` addresses |

The [launch fingerprint](../lib/native-app.js#L936-L941) includes `[profileNamespace, args, wasmStamp, …]`, any server choice and the settings names and hashes. A change produces a new `bootId` on the next launch. The initial response can also include `X-SWG-Entry-Tag` for the entry script.

</details>

### Read settings

`GET /native/cfg/<name>` returns text. Use a name from `cfgs` and send `X-SWG-Boot` for that launch. Without the header, the gateway reads current settings. A server choice can add or override `login.cfg` in memory.

| Request | Result |
| --- | --- |
| No `Range` | `200` with the whole file |
| `bytes=a-b`, `bytes=a-` or `bytes=-n` | `206` with `Content-Range` |
| Missing file | `404` |
| Selection mismatch | `409` |
| Invalid or unsatisfiable range | `416` with `Content-Range: bytes */<length>` |

## Archive protocol (`/native/archive/*`)

Send `X-SWG-Archive: range-v1` on **both** requests. A missing or incorrect value returns an empty `403`.

### `GET /native/archive/manifest`

For a launch, send `X-SWG-Boot` and omit `Range`. To check the folder separately, print only the status.

```sh
curl -sS -o /dev/null -w '%{http_code}\n' \
  -H 'X-SWG-Archive: range-v1' http://127.0.0.1:8787/native/archive/manifest
```

For `409`, omit `-o /dev/null` to inspect the error locally. In a `200` response, look up the ID in `files` for archives or `playerFiles` for [loose resources](SECURITY-ISOLATION.md#loose-game-resources). A loose file wins over the matching archive member.

<details>
<summary>Inspect a sample manifest and check the limits</summary>

This example uses invented names and IDs.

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

- `files` contains 1–512 archives of 36–2,147,483,647 bytes each. A direct mount has `priority` 0–99. An indirect entry has `null`. Classic reads whole tables of contents up to 16 MiB.
- Each `.tre` or `.toc` has a flat lowercase name. Its stem may contain up to 91 letters, digits, underscores, dots or hyphens. Start with a letter, digit or underscore. Consecutive dots are invalid.
- `playerFiles` appears only for eligible loose resources. IDs are unique across both lists.
- The optional `X-SWG-Game-Files` header carries URI-encoded JSON with local diagnostics, up to 20 names per list.

</details>

### `GET /native/archive/<id>`

Use the **opaque ID** from the manifest. Send one inclusive `Range` of 1–524,288 bytes with both offsets inside the file. For the first 36 bytes of the example archive, the last offset is 35.

```http
GET /native/archive/0123456789abcdef0123456789abcdef HTTP/1.1
Host: 127.0.0.1:8787
X-SWG-Archive: range-v1
Range: bytes=0-35
```

Expect these headers followed by the 36 bytes.

```http
HTTP/1.1 206 Partial Content
Content-Type: application/octet-stream
Accept-Ranges: bytes
Content-Range: bytes 0-35/4096
Content-Length: 36
```

`X-SWG-Boot` applies to the manifest and settings. The file ID identifies the version for byte reads. [Asset streaming](performance/asset-streaming.md#recover-after-a-gateway-restart) explains when old IDs can still resolve.

## Diagnose a failure

Read the route, status and body together. An empty `403` and a JSON `403` have different causes.

| Response | Next step |
| --- | --- |
| `400 invalid` | Check the body and remove duplicate headers. |
| `403 origin` | Open `/` at the printed address and port. |
| Empty `403` on an archive request | Set `X-SWG-Archive` to `range-v1`. |
| `404` for an ID | Fetch the manifest again for current IDs. |
| `405 method` | Use GET on native routes except `POST /native/perf`. |
| `409 gameFiles` or `409 selection` | Confirm the folder, select **Check again** and reload. |
| `409 archives` or `409 damaged` | Check the names in `missing`, when present, against the installed files and server patches. |
| `409 noMounts` | Check the archive paths and priorities in `client.cfg` and its includes. |
| `409 busy` or `409 inWorld` | Wait for the pending operation or leave the game before switching servers. |
| Empty `409` | Reload after a folder change or file update. |
| `416` | Remove `Range` from the manifest or correct the byte offsets. |

## WebSocket UDP relay (`/udp`)

### Upgrade handshake

Open the `udp` URL from the launch. A valid upgrade returns `101`. The [relay](../lib/udp-relay.js) checks the exact `/udp` path, loopback peer, matching `Host` and `Origin`, and same-origin Fetch Metadata when supplied.

Use GET over HTTP/1.1 or later with the WebSocket upgrade headers and `Sec-WebSocket-Version: 13`. Duplicate raw `Host` header fields fail with `400`. Other failures include `400 Bad Request`, `403 Forbidden`, `404 Not Found` and, when all 64 default sessions are occupied, `503 Service Unavailable`.

### Binary frame format

Each binary data message carries one UDP datagram. The browser masks client frames. The six-byte header describes the destination on send and source on receive.

| Byte offsets | Value |
| --- | --- |
| 0–3 | IPv4 address in network order |
| 4–5 | Unsigned 16-bit port in network order |
| 6 onward | Up to 65,507 payload bytes |

### Bounds, opcodes and error semantics

The relay drops malformed datagrams, disallowed destinations and replies from unknown senders. Idle sessions close after five minutes.

| Close code | Cause |
| --- | --- |
| `1002` | Invalid framing or `> 128` fragments |
| `1007` | Invalid UTF-8 close reason |
| `1009` | Message over 65,513 bytes including the header |

<details>
<summary>Check queue limits, policy replies and reconnects</summary>

A session tracks up to 64 peers. The outbound UDP queue holds up to 4,096 datagrams or 4 MiB. The WebSocket write limit is 4 MiB.

The shim reserves `0.0.0.0:0` for local control messages.

- `SWG-LIVE/1` enables policy replies. `SWG-ASK/1` requests a verdict.
- `SWG-VERDICT/1` reports the decision. `SWG-ICMP/1` reports an unreachable port.
- `SWG-TERM/1` registers a termination datagram of at most 512 bytes.
- After an abnormal disconnect, `SWG-RESUME/1` can recover the same socket within two seconds. Log out in game for a normal shutdown.

</details>

## Optional diagnostics

### Inspect the connection

1. **Check connection** (`POST /api/check`) contacts the login server without account details. A successful reply includes `latencyMs`. This check runs separately from the game relay.
2. **Compare game traffic** with `GET /native/udp-stats.json` before and during sign-in. Check `activeSessions`, `droppedPackets` and `rejectedOrigins`. Browser traffic increments `packetsIn` and `bytesIn`. Replies increment `packetsOut` and `bytesOut`. Byte totals exclude the six-byte header.
3. **Check DNS** with `GET /native/resolve?name=<host>`. One name of up to 253 characters returns up to eight allowed IPv4 addresses. Timeout is three seconds. Expect `400` for invalid input, `404` for no usable answer and `429` for a busy resolver.

### Record performance

Open `/native/?perf=1` to start [frame recording](NATIVE-MODULES.md#diagnose-a-slow-or-stalled-frame). The page sends `POST /native/perf` with a 16-digit lowercase hexadecimal `id` and a `lines` array. Each JSON request can contain up to 600 records and 256 KiB. Success returns `204`. A full log returns `507`.

`--native-coverage <watch.json>` enables local coverage reporting without adding routes. See [local data handling](SECURITY-ISOLATION.md#what-stays-on-this-computer).

## Load the compiled client (`/native/<app-file>`)

| Request | Status | Response |
| --- | --- | --- |
| `GET /native/<app-file>` | `200`, `403`, `404`, `405`, `409` or `304` | JavaScript or WebAssembly with an `ETag` |

**Restart the gateway after replacing a build.** It scans the build directory at startup. A file that changes during opening or hashing can return `409 { "error": "changed" }`.

Matching `If-None-Match` returns `304`. With the exact `?v=<tag>` on the entry script, the browser can reuse a private cached copy for five minutes.

## Built-in Assets (`OWN` Allow-List)

The gateway serves files from [the built-in modules directory](../public/native/) before checking the build directory. See [module exports](NATIVE-MODULES.md).

<details>
<summary>Look up a built-in URL, source file or content type</summary>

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

</details>

The notice routes `/native/THIRD-PARTY-NOTICES.txt` and `/native/COPYING.LGPLv2.1` use the build directory first and fall back to the repository if the files are absent.

## Check optional reference files

Classic follows your installation’s archive names. An [optional `indices.json` file](TOOLS-CLI-REFERENCE.md#create-an-optional-archive-list) lets the gateway report differences. If present, this private file must contain valid reference entries and occupy 1–524,288 bytes.

<details>
<summary>Check a reference entry and its hashes</summary>

Each pin specifies a name, byte count, priority, `stock` or `source` role, `head` length up to 16 MiB and `sha256` of those bytes. Additional fields include `indexHash` for an index up to 8 MiB and optional `fileSha256` 64 lowercase hex digits long.

In a pinned catalog, the optional `sha256` on a manifest entry comes from `fileSha256`. The live folder scan omits that field.

</details>

## Verify API changes

Check the [gateway](../server.js), [native routes](../lib/native-app.js) and [relay](../lib/udp-relay.js) against synthetic status, schema and range fixtures.

```sh
node --test test/native-status.test.js \
  test/native-api-schemas.test.js test/native-archive-ranges.test.js
```

---

[← Browser modules](NATIVE-MODULES.md)  ·  [Contents](README.md)  ·  [Isolation →](SECURITY-ISOLATION.md)

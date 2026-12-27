# Protect local data in Classic

[Documentation](README.md) · [Project home](../README.md) · [Inside the port](performance/README.md)

The gateway serves Classic at `127.0.0.1` and reads your chosen installation. **Signing in and playing send data to the game server.** Check the server address before entering your account details.

[Choose a folder](#choose-a-trusted-folder) · [Protect local data](#what-stays-on-this-computer) · [Check destinations](#where-game-traffic-can-go) · [Troubleshoot requests](#request-checks)

## Before signing in

1. Start a [trusted build](../README.md) with `npm run classic`. Use the address the gateway prints, normally `http://127.0.0.1:8787/`.
2. Choose a dedicated game installation and check the folder shown on the start page. Keep the build and the game data in separate directories.
3. Confirm the server address and UDP port with its operator. If a second address needs approval, verify it first.
4. Use a browser profile you control. Finish by logging out in game, closing the tab and pressing Ctrl+C in the gateway terminal.

The start page and the game share an origin. Another tab can change a selection. A local program with access to the gateway can also make requests. Use a computer and browser extensions you trust.

## Choose a trusted folder

The [folder picker](../lib/game-files.js) looks for `client.cfg` and usable archives. If the folder you choose does not qualify, it can find a single installation one level below or try the parent. A failed selection can leave the previous folder active. Check the displayed path before you sign in.

**Classic follows filesystem links in the installation.** A linked file or directory can point outside the folder you chose. Windows also supports network drives and shares. Anyone who can change those files can change what the game loads.

### Classic startup files and browser profiles

The [settings reader](../lib/player-archives.js) starts at `client.cfg` and follows local `.cfg` and `.inc` includes. It reads up to 32 files of at most 1 MiB each. It normalizes names to lowercase, accepts only flat names without consecutive dots and reserves `historical.cfg`, `display_fit.cfg` and `start_page_sign_in.cfg` for generated settings.

The browser stages the current settings under `/swg/`. With `ignoreRootConfigs: true`, saved settings and updates from other tabs cannot replace root `.cfg` or `.inc` inputs at restore time. Selecting a login server changes the launch copy of the settings. The gateway leaves the installation files alone.

The [boot module](../public/native/boot.mjs) checks a folder-specific `profileNamespace`. For Classic, `swg-v1-source-` precedes the first 12 lowercase hex digits of the SHA-256 hash of the resolved folder path. Different paths can have different layouts even for identical game files. Two servers using the same folder share its profile.

### Loose game resources

If a texture or interface looks wrong, check the installation’s resource folders first. A loose file such as `texture/sample.dds` overrides an archive member with the same virtual name.

- The gateway scans the installation first, then eligible relative `searchPath` folders in descending priority. The first matching name wins. A search folder must reach the highest active archive priority and stay within `maxSearchPriority`.
- The scan skips top-level `profiles/` and `screenshots/`. It accepts [listed resource types](../lib/player-archives.js) in subfolders and only `defaultLights.iff` at the virtual root, exactly 24 bytes.
- The catalog holds up to 3,584 loose files and 512 archives. A virtual name must be shorter than 260 characters and contain no `..`. A loose file must be nonempty and no larger than 2,147,483,647 bytes. The scan stops at 16 directory levels or 200,000 entries.

## What stays on this computer

| Location | What to protect |
| --- | --- |
| `game-folders.json` | Saved installation path |
| `server-address.json` | Optional default server details |
| `runtime/native-archive-id.key` | Local key used for stable archive IDs |
| Browser site data | Character layouts, preferences, screenshots and other game writes |
| `runtime/perf/` | Optional frame logs including renderer and timing details |

The saved installation takes priority over `SWG_CLIENT`. If the gateway cannot save a new path, the selection may last only until shutdown. `SWG_NATIVE_ID_KEY` and `SWG_NATIVE_PERF_DIR` can change where the key and logs live.

### Protect sign-in details

The gateway keeps one pending sign-in in memory. The game can collect it once within five minutes. The URL carries only the `#sign-in` marker. Account details pass through the browser and the game’s virtual settings file. Keep browser site data and diagnostic exports private.

When asking for help, share the route name, HTTP status and a short error code. Remove account names, local paths, server addresses, page tokens, IDs and chat text. Network traces can contain request bodies, folder listings and configuration contents. Review screenshots and logs before sharing them.

### Keep or move browser settings

`SWGUSERFS` saves game writes in IndexedDB. When supported, `IDBFS` stores registry data under `/profile-<profileNamespace>` with `/profile` pointing to it. The profile belongs to the browser and gateway origin. Changing the port, browser profile or installation path can make previous settings appear missing.

Check all three before clearing site data. Clearing it can remove settings for several installations. Open `/native/#files` to manage supported profile files. [Profile import](../public/native/profile-import.mjs) accepts supported files under `profiles/` plus `local_machine_options.iff` and its backup at the root.

### Review optional diagnostics

`/native/?perf=1` enables local [frame recording](../lib/native-perf-log.js). The recorder accepts selected fields including browser, renderer, scene and timing information. Logs are capped at 64 MiB per file and 512 files. Optional [coverage recording](../lib/native-coverage.js) reports to the gateway terminal.

## Where game traffic can go

The browser connects to the local `/udp` WebSocket. The gateway sends UDP datagrams to permitted IPv4 addresses. Hostnames can trigger DNS lookups. All tabs using this gateway share the server choice and relay policy.

| Current choice | Permitted destinations |
| --- | --- |
| No explicit selection | Loopback and RFC 1918 private networks, plus any configured `SWG_UDP_ALLOW` entries |
| Selected login server | Its resolved IP, eligible addresses it names and one separately approved game IP |
| Selection cleared or changed | The previous choice, learned addresses and approval are discarded |

A configured `SWG_UDP_ALLOW` limits server selection, automatic approvals and manual approvals. It accepts up to 32 unique canonical IPv4 addresses or ranges from `/16` to `/32`. Invalid entries stop startup.

The [server reply handler](../lib/server-named.js) can learn up to eight game addresses from the selected login server’s own replies. A private address requires a private or loopback login server. A loopback address requires a loopback login server. Learned addresses expire 30 seconds after the last session that learned them or received a reply from them closes.

The [relay limits](NATIVE-HTTP-API.md#bounds-opcodes-and-error-semantics) include 64 sessions, 64 peers per session and `MAX_FRAGMENTS = 128` for a WebSocket message.

If login succeeds but the world never opens, check the [current server choice](NATIVE-HTTP-API.md#choose-a-server). A `blocked` address may be eligible for approval. A `refused` address failed policy. Confirm the intended destination with the operator before proceeding.

## Request checks

The gateway binds to IPv4 loopback. Use the exact address and port it prints. `localhost` and `127.0.0.1` are different hostnames. If a request fails, reopen the printed root address and check the [API error guide](NATIVE-HTTP-API.md#diagnose-a-failure).

| Check | Requirement |
| --- | --- |
| HTTP host | Exact `127.0.0.1:<port>` and no duplicate raw `Host` header field (else `400`) |
| Native requests | The exact local `Origin` and same-origin `Sec-Fetch-Site` when supplied |
| Setup POSTs | Exact local `Origin`, JSON content type and same-origin Fetch Metadata when supplied |
| `/udp` upgrade | Exact `Host` and `Origin`, `sec-websocket-version: 13` |
| Native GET headers | At most one each of `Range`, `X-SWG-Boot` and `X-SWG-Archive` |

A direct visit to `/native/` can use `Sec-Fetch-Site: none`. A top-level document navigation without an Origin header can also arrive from another site. These exceptions apply only to the page. Native resources still require the usual checks.

### Verify isolation headers

The [native response headers](../lib/native-app.js) support shared WebAssembly memory. Check `/native/` itself when investigating missing cross-origin isolation. The setup page at `/` uses a different policy.

| Header | Expected on active native routes |
| --- | --- |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Embedder-Policy` | `require-corp` |
| `Cross-Origin-Resource-Policy` | `same-origin` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `Cache-Control` | `private, no-store` except for compiled app files |

The native Content Security Policy defaults to `'none'`. Scripts, workers and styles come from this origin. `'wasm-unsafe-eval'` permits WebAssembly compilation. Connections stay on this origin or the gateway’s loopback WebSocket port. Framing, forms, base URLs and embedded objects are disabled.

## How the gateway reads files

### Check the build directory

The gateway checks static resources against their allowed directory. At startup it scans one level of the trusted build directory for regular `.mjs`, `.js` and `.wasm` files. Keep unrelated scripts out of that directory. A changed file can return `409`.

### Read game files by ID

The [archive protocol](NATIVE-HTTP-API.md#archive-protocol-nativearchive) accepts opaque IDs and explicit ranges up to 512 KiB. The reader checks file identity before and after a read. A folder switch can leave an earlier ID usable for that same file version. Clearing the selection stops reads.

`indices.json` is optional and stays on the gateway. A malformed file prevents startup. Manifest projection for pinned entries includes optional `sha256` from validated `fileSha256`. Classic’s installation scan uses the reference for diagnostics.

### `OWN` built-in route map (`lib/native-app.js`)

The `OWN` map reserves 14 routes. Files in the build directory cannot replace these [built-in browser modules and styles](../public/native/).

| Route | File in `public/native/` |
| --- | --- |
| `/native/native-audio-zones.mjs` | `audio-zones.mjs` |
| `/native/native-boot.mjs` | `boot.mjs` |
| `/native/native-frustum-hiz-cull.mjs` | `frustum-hiz-cull.mjs` |
| `/native/native-haptics.mjs` | `haptics.mjs` |
| `/native/native-opfs-import.mjs` | `opfs-import.mjs` |
| `/native/native-perf.mjs` | `perf.mjs` |
| `/native/native-profile-import.mjs` | `profile-import.mjs` |
| `/native/native-render-graph-slots.mjs` | `render-graph-slots.mjs` |
| `/native/native-render-graph-v3.mjs` | `render-graph-v3.mjs` |
| `/native/native-render-graph-v4.mjs` | `render-graph-v4.mjs` |
| `/native/native-screenshots.mjs` | `screenshots.mjs` |
| `/native/native-stock.mjs` | `stock.mjs` |
| `/native/native-user-files.mjs` | `user-files.mjs` |
| `/native/native.css` | `native.css` |

## Other local endpoints

The JavaScript client uses `GET/POST /api/parity` with the active `X-World-Session`. The gateway checks JSON POSTs and rejects unsafe keys with `hasForbiddenParityKey`. More than 30 requests per session in one second returns `429 { error: 'busy' }`. Classic startup does not need this endpoint.

## Verify changes locally

Run the boundary checks from the repository root with synthetic data.

```sh
node --test test/native-route-security.test.js \
  test/native-selected-server.test.js test/native-start-page-sign-in.test.js
```

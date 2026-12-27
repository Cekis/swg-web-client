<div align="center">
<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/lok.webp" width="100%" alt="A walled courtyard at Nym’s Stronghold on Lok, with a communications mast above the roof.">
</div>

[Field guide](README.md)  /  Reference

# Protect local data in Classic

The address bar says `127.0.0.1` because your computer serves the page. **Your sign-in and game traffic go to the game server.** Check the folder and destination on the start page before entering your account details.

[Choose a folder](#choose-a-trusted-folder) · [Protect local data](#what-stays-on-this-computer) · [Check destinations](#where-game-traffic-can-go) · [Troubleshoot requests](#request-checks)

## Before signing in

1. Start a [trusted build](../README.md) with `npm run classic` from the repository root. Open the address beside **SWG Web Client**, normally `http://127.0.0.1:8787/`.
2. Choose a dedicated installation separate from the build directory. Check the path under **Game files ready**.
3. Verify **Server address** and **Login port** with the operator. The port in the browser’s address bar belongs to the local gateway.
4. For a public server, enter both fields and choose **Use server for play**. Check the IP and port beside **Selected** before entering your account details.

To test the address without sending account details, choose **Check server**, then **Check connection**. **Server online** confirms a reply. The gateway selects the address for play when you choose **Use server for play** or **Sign in** with both server fields filled in.

Use a computer, browser profile and extensions you trust. Other programs can contact the gateway. Tabs on the same gateway share the server choice.

When you finish, log out, close the tab and press <kbd>Ctrl</kbd> + <kbd>C</kbd> in the gateway terminal.

## Choose a trusted folder

**Check the path after the picker closes.** Without `client.cfg` or usable archives, the [picker](../lib/game-files.js) can select a single installation one level below or try the parent. A failed choice can leave the previous folder active.

**Classic follows filesystem links.** A file or directory in the installation can point outside it. Windows also supports network drives and shares. Anyone who can change those files can change what the game loads.

### Classic startup files and browser profiles

**Clearing the server fields leaves a previous choice active.** To use the installation’s login settings again, [restart the gateway](PLAYING.md#switch-servers) and clear both fields on the new start page. The gateway changes only the launch copy of your settings.

On the same gateway origin and browser profile, two servers using one game folder share preferences. A different folder can have its own character layouts.

<details>
<summary><strong>Which settings Classic reads and restores</strong></summary>

The [settings reader](../lib/player-archives.js) starts at `client.cfg` and follows local `.cfg` and `.inc` includes. It reads up to 32 files of at most 1 MiB each. It normalizes names to lowercase and accepts only flat names without consecutive dots. Classic reserves `historical.cfg`, `display_fit.cfg` and `start_page_sign_in.cfg` for generated settings.

The browser stages the current settings under `/swg/`. With `ignoreRootConfigs: true`, saved settings and updates from other tabs cannot replace root `.cfg` or `.inc` inputs during restoration.

The [boot module](../public/native/boot.mjs) checks a folder-specific `profileNamespace`. For Classic the name starts with `swg-v1-source-` and ends with the first 12 lowercase hex digits of the SHA-256 hash of the resolved folder path.

</details>

### Loose game resources

For an unexpected texture or interface, check `playerFiles` in the [manifest](NATIVE-HTTP-API.md#get-nativearchivemanifest). A loose file such as `texture/sample.dds` overrides the matching archive member.

<details>
<summary><strong>Search order, accepted files and scan limits</strong></summary>

The gateway searches the installation first, then eligible relative `searchPath` folders in descending priority. The first matching name wins. A search folder must reach the highest active archive priority and stay within `maxSearchPriority`.

The scan skips top-level `profiles/` and `screenshots/`. It accepts [listed resource types](../lib/player-archives.js) in subfolders. At the virtual root it accepts only `defaultLights.iff` at exactly 24 bytes.

| Limit | Accepted values |
| --- | --- |
| Catalog | Up to 3,584 loose files and 512 archives |
| Virtual name | Fewer than 260 characters and no `..` |
| Loose file | Nonempty and at most 2,147,483,647 bytes |
| Directory scan | Up to 16 levels or 200,000 entries |

</details>

## What stays on this computer

| Location | What to protect |
| --- | --- |
| `game-folders.json` | Saved installation path |
| `server-address.json` | Optional default server details |
| `runtime/native-archive-id.key` | Local key used for stable archive IDs |
| Browser site data | Character layouts, preferences, screenshots and other game writes |
| `runtime/perf/` | Optional frame logs including renderer and timing details |

If your folder choice disappears after a restart, check `game-folders.json`. Its saved path takes priority over `SWG_CLIENT`. Unsaved choices can expire at shutdown.

`SWG_NATIVE_ID_KEY` and `SWG_NATIVE_PERF_DIR` change the key and log locations.

### Protect sign-in details

The gateway holds one pending sign-in in memory for up to five minutes. The game can collect it once. Only `#sign-in` appears in the URL. The [browser](../public/native/boot.mjs#L711-L728) keeps the temporary sign-in file out of your saved profile.

<picture>
  <source media="(max-width: 650px)" srcset="assets/local-and-server-compact.svg">
  <img src="assets/local-and-server.svg" alt="The folder path and layouts stay local. The gateway holds one sign-in in memory for up to five minutes. The game can collect it once. Check the login and game servers that receive sign-in and game traffic over UDP.">
</picture>

**For support, share the last step you reached and the error.** If you have a network log, give the route, status and error code. For example, `GET /native/archive/manifest` with `409 noMounts` identifies the failed step without exposing filenames.

Keep raw network traces private. They can contain request bodies, paths and settings. Remove credentials, paths, server addresses, page tokens, IDs and chat text from shared logs and screenshots.

### Keep or move browser settings

**Missing a layout?** Check the browser profile, gateway port and installation path first. Clearing site data can erase settings for several installations.

Log out, leave the gateway running and open `/native/#files` on the same origin. [Download a backup](PLAYING.md#back-up-or-import-settings) before restoring settings. [Profile import](../public/native/profile-import.mjs) accepts supported files under `profiles/` plus `local_machine_options.iff` and its `.bak` backup at the root. Review skipped and rejected counts.

<details>
<summary><strong>Where the browser stores game writes and registry data</strong></summary>

`SWGUSERFS` saves game writes in IndexedDB. When supported, `IDBFS` stores registry data under `/profile-<profileNamespace>` with `/profile` pointing to it. These saves belong to the browser profile and gateway origin.

</details>

### Review optional diagnostics

`/native/?perf=1` enables local [frame recording](../lib/native-perf-log.js). Logs can include browser, renderer, scene and timing details. Limits are 512 files of up to 64 MiB each. [Coverage recording](../lib/native-coverage.js) reports to the gateway terminal.

## Where game traffic can go

**If your character list loads but the world never opens**, look for a second address in the game tab. The login service can direct you to another machine for the galaxy.

- **“Blocked until you allow it”** — Open the start page in another tab. Verify the **Blocked game server address** with the operator before choosing **Allow game server**. Reconnect in the game tab.
- **“That address is blocked”** — Give the operator the reason shown in the game. The start page can’t approve a refused destination.

**Using the server in your game files?** On a fresh gateway, blank fields let Classic read the login address from your installation. That alone leaves the default limits in place.

| Server choice | Permitted destinations |
| --- | --- |
| No explicit selection | Loopback and RFC 1918 private networks, plus any configured `SWG_UDP_ALLOW` entries |
| Selected login server | Its resolved IP, eligible addresses it names and one separately approved game IP |

Choosing the login server again clears the previous approval and learned addresses. Clearing the selection does the same.

<details>
<summary><strong>Operator limits and addresses learned from the login server</strong></summary>

The browser opens a local WebSocket at `/udp`. The gateway relays UDP datagrams to permitted IPv4 addresses. A hostname can trigger a DNS lookup. The [current server choice](NATIVE-HTTP-API.md#choose-a-server) reports an address awaiting approval as `blocked` and one outside the permitted destinations as `refused`.

A configured `SWG_UDP_ALLOW` limits server selection, automatic approvals and manual approvals. It accepts up to 32 unique canonical IPv4 addresses or ranges from `/16` to `/32`. Invalid entries stop startup.

The [server reply handler](../lib/server-named.js) can learn up to eight game addresses from the selected login server’s replies.

- A private game address requires a private or loopback login server.
- A loopback game address requires a loopback login server.
- An address expires 30 seconds after the last session that learned it or received a reply from it closes.

The [relay limits](NATIVE-HTTP-API.md#bounds-opcodes-and-error-semantics) include 64 sessions, 64 peers per session and `MAX_FRAGMENTS = 128` for a WebSocket message.

</details>

## Request checks

For **Invalid or expired page token**, reload the start page and check the server fields before trying again. The page token for selecting or approving an address lasts up to ten minutes.

For `403 origin`, reopen the printed IPv4 loopback address. The gateway checks the exact host and port. A `localhost` bookmark can fail where `127.0.0.1` works. See the [API error guide](NATIVE-HTTP-API.md#diagnose-a-failure).

<details>
<summary><strong>Required headers by request type</strong></summary>

| Check | Requirement |
| --- | --- |
| HTTP host | Exact `127.0.0.1:<port>` and no duplicate raw `Host` header field (else `400`) |
| Native requests | The exact local `Origin` and same-origin `Sec-Fetch-Site` when supplied |
| Setup POSTs | Exact local `Origin`, JSON content type and same-origin Fetch Metadata when supplied |
| `/udp` upgrade | Exact `Host` and `Origin`, `sec-websocket-version: 13` |
| Native GET headers | At most one each of `Range`, `X-SWG-Boot` and `X-SWG-Archive` |

A direct visit to `/native/` can use `Sec-Fetch-Site: none`. A top-level document navigation without an Origin header can also arrive from another site. These exceptions apply only to the page. Native resources still require the usual checks.

</details>

### Verify isolation headers

For missing cross-origin isolation, inspect the [headers](../lib/native-app.js) on `/native/` using the printed port. The start page at `/` uses a different policy. Use GET because HEAD returns `405`.

```sh
curl -sS -D - -o /dev/null http://127.0.0.1:8787/native/
```

Look for `200`, `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` to support shared WebAssembly memory.

<details>
<summary><strong>Expected response headers and content security policy</strong></summary>

| Header | Expected on active native routes |
| --- | --- |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Embedder-Policy` | `require-corp` |
| `Cross-Origin-Resource-Policy` | `same-origin` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `Cache-Control` | `private, no-store` except for compiled app files |

The native Content Security Policy defaults to `'none'`. Scripts, workers and styles come from this origin. `'wasm-unsafe-eval'` permits WebAssembly compilation. Connections stay on this origin or the gateway’s loopback WebSocket port. The policy disables framing, forms, base URLs and embedded objects.

</details>

## How the gateway reads files

### Check the build directory

The gateway scans the build directory for top-level `.mjs`, `.js` and `.wasm` files at startup. It checks static resources against their allowed directory. Keep unrelated scripts elsewhere. If a file changes during loading and returns `409`, finish the build and restart the gateway.

### Read game files by ID

**Switching folders can leave an earlier ID usable for that file version.** Clearing the selection stops reads.

The [archive protocol](NATIVE-HTTP-API.md#archive-protocol-nativearchive) accepts opaque IDs and explicit ranges up to 512 KiB. The reader checks file identity before and after disk reads.

<details>
<summary><strong>What an optional archive list adds</strong></summary>

`indices.json` stays on the gateway. A malformed file prevents startup. Classic uses the list for diagnostics when scanning the installation. Manifest projection for pinned entries includes optional `sha256` from validated `fileSha256`.

</details>

### `OWN` built-in route map (`lib/native-app.js`)

The `OWN` map reserves 14 routes. Files in the build directory cannot replace these [built-in browser modules and styles](../public/native/).

<details>
<summary><strong>All 14 reserved routes and their source files</strong></summary>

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

</details>

## Other local endpoints

Classic startup can proceed without the JavaScript client’s `GET/POST /api/parity` endpoint.

<details>
<summary><strong>Session checks and rate limits for the JavaScript client</strong></summary>

The endpoint requires the active `X-World-Session`. The gateway checks JSON POSTs and rejects unsafe keys with `hasForbiddenParityKey`. More than 30 requests per session in one second returns `429 { error: 'busy' }`.

</details>

## Verify changes locally

Run the boundary checks from the repository root with synthetic data.

```sh
node --test test/native-route-security.test.js \
  test/native-selected-server.test.js test/native-start-page-sign-in.test.js
```

---

[← Gateway API](NATIVE-HTTP-API.md)  ·  [Contents](README.md)  ·  [Shaders →](../native/graphics/webgl/README.md)

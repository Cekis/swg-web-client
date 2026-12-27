<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/local-files.webp" width="100%" alt="Archive cartridges lie on a brass table inside a vaulted library.">

[Field guide](README.md)  /  Getting started

# Cekis Classic in the browser

<a name="native-client-route-native"></a>

**Already built Classic?** Run `npm run classic` from the repository root. In Chrome or Edge, open the printed address, usually `http://127.0.0.1:8787/`. Choose your SWG installation and sign in. The game opens at `/native/`.

The C++ client runs as 64-bit WebAssembly with shared Memory64 and WebGL 2. Your installation supplies the data and patches. Playing requires no separate data pack or `indices.json`.

[First build](#turning-it-on) · [Game files](#choose-the-client-for-your-server) · [Sign in](#connect-to-a-server) · [Troubleshooting](#troubleshooting) · [Import settings](#profile-layout-and-launch-arguments) · [Diagnostics](#checks)

## Turning it on

Follow [Build Classic](../README.md#build-classic) to [set up the toolchain](../native/README.md#toolchain). Use Node.js 24+, Emscripten 7.0.5 and Python 3.10+ with libclang on a case-sensitive Linux filesystem. On Windows, use WSL2.

Run from the repository root.

```sh
npm ci --ignore-scripts
npm run build:classic -- --check
npm run build:classic
npm run classic
```

The start page needs the npm dependencies. `--check` validates the build environment without downloading or compiling.

Keep `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm` together. For a pair built elsewhere, run `node server.js --native-app "/path/to/build"`.

## Choose the client for your server

1. Patch your installation with the server’s launcher, then close the launcher.
2. Select **Choose client folder**. Browse or paste the full path to the folder containing `client.cfg`. Select **Use folder**.
3. Check the displayed path and wait for **Game files ready**. If the page lists missing files, repair the installation and select **Check again**.

Keep separate folders for different patch sets. The gateway normally remembers your choice in `game-folders.json`. Use **Change folder** to switch without rebuilding. Different archive formats or network protocols may require another build.

### How Classic finds game files

**Only referenced archives load.** Keep your server’s filenames and priorities. The gateway follows local `.cfg` and `.inc` files from `client.cfg`, which might include this patch list.

```ini
.include "patches.inc"
```

Inside `patches.inc`, a `searchTree` entry mounts one TRE archive.

```ini
[SharedFile]
searchTree_00_8=server_patch.tre
```

A `searchTOC` entry mounts a table of contents and the TREs it names. The last `maxSearchPriority` in include order applies, with a default of 20.

**Game files ready** confirms the folder check. The gateway checks archive headers when the game requests the file list.

The game can skip missing optional mounts. A missing TRE required by a TOC can block startup. So can a missing TOC if nothing else supplies `datatables/manifest/skufree.iff`.

<details>
<summary><strong>Check file limits and loose resource priority</strong></summary>

| Input | Limit |
| --- | --- |
| Settings in the selected folder | 32 files, 1 MiB each |
| Archives in the selected folder | 512 files, including custom `.tre` and `.toc` names |
| TRE size | 36 to 2,147,483,647 bytes |
| TOC size | 36 bytes to 16 MiB |
| [Loose game resources](SECURITY-ISOLATION.md#loose-game-resources) | 3,584 supported files |

The first matching loose file overrides archive content. The gateway searches resource folders such as `texture/` first, then relative `searchPath` folders in descending priority.

A search folder’s priority must be at least the highest active archive priority and at most `maxSearchPriority`. Discovery skips top-level `profiles/` and `screenshots/`.

</details>

## Connect to a server

1. Enter the server address and login port. On a **fresh gateway**, leave both blank to use `client.cfg` and its includes.
2. Enter your account details or leave the account name blank for in-game sign-in. Select **Sign in**. The game can collect start-page credentials once, within five minutes.
3. Log out in the game before closing the tab. Stop the gateway with <kbd>Ctrl</kbd> + <kbd>C</kbd> in the terminal.

A server selection overrides `login.cfg` in memory. Clearing the fields keeps that choice active. **To restore the installation’s settings**, restart the gateway and leave both server fields blank.

See [Playing and settings](PLAYING.md) for connection checks and controls.

## Troubleshooting

| Symptom | First check |
| --- | --- |
| The JavaScript client opens | Run `npm run classic`. Plain `node server.js` needs `SWG_NATIVE_APP` to enable Classic. |
| Isolation or Memory64 error | Use the printed `127.0.0.1` address in a compatible browser. |
| Missing or damaged archive | Check the folder and the files named in its settings and TOCs. |
| Invalid `indices.json` | Move the optional list aside and restart the gateway. |
| Login works but the world stays offline | Verify the blocked address with the operator before choosing **Allow game server**. |
| Voice or Card Game does nothing | Both services are unavailable in the browser. |
| Margins around the game | The canvas preserves the game’s aspect ratio. |

Resizing the browser scales the picture. To change the rendered resolution, edit your installation’s display settings and relaunch. See [how to set up 3840 × 2160](PLAYING.md#set-up-4k).

## Profile layout and launch arguments

Classic stores settings and character layouts in IndexedDB. Each resolved installation path gets a profile named `swg-v1-source-` plus 12 hexadecimal digits.

<picture>
  <source media="(max-width: 650px)" srcset="assets/profile-paths-compact.svg">
  <img src="assets/profile-paths.svg" alt="Two game folders in one browser profile at the same gateway address select different IndexedDB profiles. Each name ends with the first 12 hexadecimal digits of the resolved path’s SHA-256 hash.">
</picture>

**Missing settings?** Check the installation path, gateway port and browser profile.

1. Select your game folder and open `/native/#files` at the printed address.
2. Choose **Import profile folder** and review the file counts.
3. Select **Import selected folder**. Wait for the result, then choose **Continue to game**.

The importer accepts supported profile and mail files, plus `local_machine_options.iff` and its `.bak` backup at the root. It keeps newer browser copies. Limits are 2,048 files, 16 MiB each and 128 MiB total.

Classic refreshes the startup settings under `/swg` from your installation. The gateway supplies `["--"]` as the base arguments. The page adds `@start_page_sign_in.cfg` for a one-time sign-in.

## Routes

The local Node.js gateway serves the build, reads game files and relays traffic. The [HTTP and WebSocket reference](NATIVE-HTTP-API.md) lists request headers and response codes.

| Route | Purpose |
| --- | --- |
| `/` and `/native/` | Choose a folder and sign in, then run Classic. |
| `/native/config.json` and `/native/cfg/<name>` | Read the launch snapshot and settings. |
| `/native/archive/manifest` and `/native/archive/<id>` | List mounts and fetch one explicit byte range per request, up to 512 KiB. |
| `/native/status.json` and `/native/udp-stats.json` | Check launch state and relay counters before starting a game. |
| `/udp` | Relay game datagrams over a local WebSocket. |

## Boot sequence

Classic reports the `source` edition. The page checks isolation and Memory64, fetches the manifest and settings for one `bootId`, attaches the profile and registers the files. It rechecks the selection before `callMain`. Reload if the selection changed.

Leave `SWG_NATIVE_PRESENT` at its `draw` default. The game thread renders to `#draw`. The `#canvas` element handles input in both display paths.

- **Direct presentation** uses JavaScript Promise Integration (JSPI) to show `#draw` over `#canvas`.
- **Copy presentation** paints frames onto `#canvas` when JSPI is unavailable. The same build supports both paths.

The separate `canvas` mode supports the test harness.

## Security model

Choose a trusted installation. The gateway follows links and matches filenames without regard to case. Avoid names that differ only by case.

**Archive reads** use opaque IDs. The gateway checks file identity before and after each read. It reuses unchanged handles across list updates and can restore unchanged IDs after a restart with the same local key.

The gateway listens on `127.0.0.1` and checks the host and origin. By default the relay permits loopback and private network destinations.

**Selecting a server** limits traffic to its login IP, permitted game servers named in that session and an explicitly approved game server address. See [gateway isolation](SECURITY-ISOLATION.md) for operator controls.

## Checks

**Inspect the gateway** in a second terminal with `npm run native:diag`. For port 8788, run `npm run native:diag -- --port 8788`.

**Check the 4K layout** with synthetic files and no game scene. Set `CHROMIUM` to the browser’s absolute executable path and run `node tools/check-native-viewport.mjs --chromium "$CHROMIUM"`.

### Diagnose a screen that stops updating

Run `globalThis.__swgScreenSnapshot?.()` twice in the page console during play. Compare samples with the same `id`. Counters appear after the display bridge attaches.

A rising `shown` count means frames reached the bridge. A rising `failed` count indicates presentation errors.

For a repeatable check, keep playing at one resolution.

1. Record `[Date.now(), globalThis.__swgScreenSnapshot?.()]` every five seconds for at least 15 seconds.
2. Save the pairs as a JSON array in `samples.json`.
3. Run `node tools/check-native-presentation.mjs < samples.json`.

A flat `shown` count for ten seconds fails the check. Frame counts alone cannot establish what appeared on screen.

## Create the archive list

An optional `indices.json` lets you compare installations or measure archive transfers. Before starting the gateway, set `GAME_DIR` to your installation path and run the [pin generator](TOOLS-CLI-REFERENCE.md#toolsgenerate-native-pinsmjs).

```sh
GAME_DIR="/Games/SWG"
npm run pins -- --stock-dir "$GAME_DIR" --out-indices "./native-app/indices.json"
```

**Patches named only in custom includes can load yet be absent from this list.** From `client.cfg`, the generator follows only `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg` and `user.cfg` in the include chain.

The generator requires a `searchTOC` mount. It rejects missing declared archives, duplicate direct mounts and priorities above the configured limit. The `stock` and `source` labels classify reference entries.

## Check archive transfers locally

1. [Create a reference list](#create-the-archive-list) covering every mounted archive.
2. In `watch.json`, list 1–512 distinct lowercase virtual paths as a JSON array, for example `["texture/surface.dds"]`. Keep the file within 256 KiB.
3. Start the gateway with the watch file.

```sh
node server.js --native-app ./native-app --native-coverage ./watch.json
```

Sign in once, visit the scene, log out and press <kbd>Ctrl</kbd> + <kbd>C</kbd>. A second manifest or more than 65,536 completed ranges invalidates the check. The report numbers targets from 1 and reference entries from 0.

| Result | Meaning |
| --- | --- |
| `bounded` | Completed ranges inside the member covered all its packed bytes. |
| `overlap` or `ambiguous` | Read-ahead, partial coverage or multiple candidates prevent a unique attribution. |
| `review` | A matching loose file exists alongside a transfer attributed to an archive. |
| `unobserved` | The index contains a candidate but no matching bytes transferred. |
| `unindexed` | The supported indexes contain no matching entry. |

Coverage records file transfers. To confirm what appeared on screen, inspect a rendering trace.

---

[← Play](PLAYING.md)  ·  [Contents](README.md)  ·  [Support →](PARITY.md)

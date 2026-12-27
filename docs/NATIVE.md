# Cekis Classic in the browser

[Documentation](README.md) · [Project home](../README.md) · [Inside the port](performance/README.md)

<a name="native-client-route-native"></a>

**Run `npm run classic` from the repository root** if you already built Classic. Open the printed root address, normally `http://127.0.0.1:8787/`, in Chrome or Edge with shared Memory64 and WebGL 2. Choose your existing SWG installation and sign in. The game opens at `/native/`.

Classic runs the C++ client as 64-bit WebAssembly. Your installation supplies the game data and server patches. You can play without a separate data pack or `indices.json`.

[First build](#turning-it-on) · [Game files](#choose-the-client-for-your-server) · [Sign in](#connect-to-a-server) · [Troubleshooting](#troubleshooting) · [Import settings](#profile-layout-and-launch-arguments) · [Diagnostics](#checks)

## Turning it on

Follow [Build Classic](../README.md#build-classic) and [set up the toolchain](../native/README.md#toolchain). Use Node.js 24 or newer, Emscripten 7.0.5 and Python with libclang on a case-sensitive Linux filesystem. On Windows, use WSL2. Run these commands from the repository root.

```sh
npm ci --ignore-scripts
npm run build:classic -- --check
npm run build:classic
npm run classic
```

The shared start page needs the npm dependencies. The check validates the build environment without downloading or compiling. Keep `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm` together. For a pair built elsewhere, run `node server.js --native-app "/path/to/build"`.

## Choose the client for your server

1. Finish patching the installation with your server’s launcher and close the launcher.
2. Select **Choose client folder**. Browse or paste the full path to the folder containing `client.cfg`, then select **Use folder**.
3. Confirm the displayed path and wait for **Game files ready**. If the page names missing files, repair the installation and select **Check again**.

The gateway normally saves your choice in `game-folders.json`. Use **Change folder** to switch installations without rebuilding. Keep separate folders for servers that need different patches. A different archive format or network protocol may require another build.

### How Classic finds game files

The gateway reads `client.cfg` and follows local `.cfg` and `.inc` includes. For example, `client.cfg` might include a file called `patches.inc`.

```ini
.include "patches.inc"
```

That file might mount a patch named by your server.

```ini
[SharedFile]
searchTree_00_8=server_patch.tre
```

Keep the names and priorities supplied with your installation. A `searchTree` entry mounts one TRE archive. A `searchTOC` entry mounts a table of contents and the TREs it names. Unreferenced archives stay out. The last `maxSearchPriority` in include order applies, with a default of 20.

| Input | Limit |
| --- | --- |
| Settings in the selected folder | 32 files, 1 MiB each |
| Archives in the selected folder | 512 files, including custom `.tre` and `.toc` names |
| TRE size | 36 to 2,147,483,647 bytes |
| TOC size | 36 bytes to 16 MiB |
| [Loose game resources](SECURITY-ISOLATION.md#loose-game-resources) | 3,584 supported files |

The first matching loose resource overrides archive content. The gateway checks resource subfolders such as `texture/` first, then relative `searchPath` folders in descending priority. A search folder’s priority must be at least the highest active archive priority and at most `maxSearchPriority`. Discovery skips top-level `profiles/` and `screenshots/`.

**Game files ready** means the folder check passed. The game can skip optional mounts. A missing TRE required by a TOC can block startup, as can a missing TOC if nothing else supplies `datatables/manifest/skufree.iff`. The gateway checks archive headers when the game requests the file list.

## Connect to a server

1. Enter the server address and login port. On a fresh gateway, leave both blank to use the installation’s login settings from `client.cfg` and its includes.
2. Enter your account details and select **Sign in**. Leave the account name blank to sign in inside the game.
3. Log out in game before closing the tab. Press Ctrl+C in the terminal to stop the gateway.

A selected server overrides `login.cfg` in memory. Clearing the fields keeps an earlier selection. To return to the folder’s settings, restart the gateway and leave both fields blank. The game can collect the sign-in details once, within five minutes. See [Playing and settings](PLAYING.md) for connection checks and controls.

## Troubleshooting

| Symptom | First check |
| --- | --- |
| The JavaScript client opens | Start with `npm run classic`. Plain `node server.js` needs `SWG_NATIVE_APP` to enable Classic. |
| Isolation or Memory64 error | Open the printed `127.0.0.1` address in a compatible browser. |
| Missing or damaged archive | Check the selected path and the files named by the settings and TOCs. |
| Invalid `indices.json` | Move the optional list aside and restart the gateway. |
| Login works but the world stays offline | Verify any blocked address with the operator before choosing **Allow game server**. |
| Voice or Card Game appears but does nothing | These services are unavailable in the browser. |
| Margins around the game | The canvas fits the game’s aspect ratio. Change resolution in the graphics settings. |

Resizing the browser scales the visible image. In-game controls set the rendered resolution, including 3840 × 2160.

## Profile layout and launch arguments

The browser saves settings and character layouts in IndexedDB. Each resolved installation path gets a profile named `swg-v1-source-` plus 12 hexadecimal digits. Moving the folder, changing the gateway port or switching browser profiles can make existing settings appear absent.

1. Select the game folder, then open `/native/#files` at the printed address.
2. Use **Import profile folder** and review the file counts.
3. Select **Import selected folder**, then **Continue to game**.

The importer skips newer browser copies. It accepts supported profile and mail files, plus `local_machine_options.iff` and its `.bak` backup at the root. Limits are 2,048 files, 16 MiB per file and 128 MiB total.

Classic refreshes startup settings under `/swg` from the installation. The gateway supplies `["--"]` as the base arguments. The page adds `@start_page_sign_in.cfg` for a one-time sign-in.

## Routes

The local Node.js gateway serves the build, reads game files and relays traffic. See the [HTTP and WebSocket reference](NATIVE-HTTP-API.md) for request headers and response codes.

| Route | Purpose |
| --- | --- |
| `/` and `/native/` | Choose a folder and sign in, then run Classic. |
| `/native/config.json` and `/native/cfg/<name>` | Obtain a launch snapshot and its settings. |
| `/native/archive/manifest` and `/native/archive/<id>` | List mounted files and fetch one explicit byte range of up to 512 KiB per request. |
| `/native/status.json` and `/native/udp-stats.json` | Inspect launch state and relay counters without starting a game. |
| `/udp` | Relay game datagrams over a local WebSocket. |

## Boot sequence

Classic reports the `source` edition. The page checks isolation and Memory64, fetches the manifest and settings for one `bootId`, attaches the profile and registers the files. It rechecks the selection before `callMain`. Reload if the selection changed.

Leave `SWG_NATIVE_PRESENT` at its `draw` default for Classic. The game thread renders using hidden `#draw`. The visible `#canvas` displays the result and receives input. Direct presentation uses JavaScript Promise Integration (JSPI). The same build can copy frames when JSPI is unavailable. The `canvas` mode supports the test harness.

## Security model

Choose a trusted installation. The gateway follows links and matches filenames case-insensitively. Avoid names that differ only by case. Archive requests use opaque IDs. The gateway checks file identity before and after each read, reuses unchanged handles across list updates and can restore unchanged IDs after restart with the same local key.

The gateway listens on `127.0.0.1` and checks the host and origin. By default the relay permits loopback and private network destinations. Selecting a server limits traffic to its login IP, permitted game servers named in that session and an explicitly approved game server address. See [gateway isolation](SECURITY-ISOLATION.md) for operator controls.

## Checks

Run `npm run native:diag` in a second terminal to inspect the gateway. For example, if the printed address uses port 8788, run `npm run native:diag -- --port 8788`.

For a 4K layout check, set `CHROMIUM` to the browser’s absolute executable path and run `node tools/check-native-viewport.mjs --chromium "$CHROMIUM"`. This uses synthetic files and draws no game scene.

### Diagnose a screen that stops updating

During gameplay, inspect `globalThis.__swgScreenSnapshot?.()` twice in the page console. Compare samples with the same `id`. An increasing `shown` means frames reached the display bridge. A rising `failed` indicates presentation errors. The counters can be unavailable before the bridge attaches.

1. During uninterrupted play at one resolution, record `[Date.now(), globalThis.__swgScreenSnapshot?.()]` every five seconds for at least 15 seconds.
2. Save the pairs as a JSON array in `samples.json`.
3. Run `node tools/check-native-presentation.mjs < samples.json`.

A flat counter for ten seconds fails the check. Frame counts alone cannot establish what appeared on screen.

## Create the archive list

Use this optional reference list to compare installations or measure archive transfers. Set `GAME_DIR` to your installation path and run the command before starting the gateway.

```sh
GAME_DIR="/Games/SWG"
npm run pins -- --stock-dir "$GAME_DIR" --out-indices "./native-app/indices.json"
```

The [pin generator](TOOLS-CLI-REFERENCE.md#toolsgenerate-native-pinsmjs) starts at `client.cfg` and follows only `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg` and `user.cfg` in that chain. It requires a `searchTOC` mount and rejects missing declared archives, duplicate direct mounts and priorities above the configured limit.

The `stock` and `source` labels classify reference entries. A patch named only in a custom include can load during play yet be absent from the list.

## Check archive transfers locally

1. [Create a reference list](#create-the-archive-list) covering every mounted archive.
2. Put 1–512 distinct lowercase virtual paths in `watch.json` as a JSON array of up to 256 KiB, for example `["texture/surface.dds"]`.
3. Start the gateway with the watch file.

```sh
node server.js --native-app ./native-app --native-coverage ./watch.json
```

Sign in once, visit the scene, log out and press Ctrl+C. A second manifest or more than 65,536 completed ranges invalidates the check. The report numbers targets from 1 and reference entries from 0.

| Result | Meaning |
| --- | --- |
| `bounded` | Completed ranges within a member covered all its packed bytes. |
| `overlap` or `ambiguous` | Read-ahead, partial coverage or multiple candidates prevent a unique attribution. |
| `review` | A matching loose file exists alongside a transfer attributed to an archive. |
| `unobserved` or `unindexed` | No matching bytes transferred, or the supported indexes contain no matching entry. |

Coverage records file transfers. To confirm what appeared on screen, inspect a rendering trace.

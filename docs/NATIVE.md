<div align="center">
<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/cargo.webp" width="100%" alt="A terminal faces a stack of cargo containers in Bestine’s starport.">
</div>

[Field guide](README.md)  /  Getting started

# Cekis Classic in the browser

<a name="native-client-route-native"></a>

**Game files ready** confirms the folder check. For a missing patch, [trace the archives](#how-classic-finds-game-files). For a freeze during play, [check the frame counters](#diagnose-a-screen-that-stops-updating).

[First build](#turning-it-on) · [Game files](#choose-the-client-for-your-server) · [Sign in](#connect-to-a-server) · [Troubleshooting](#troubleshooting) · [Import settings](#profile-layout-and-launch-arguments) · [Diagnostics](#checks)

## Turning it on

Classic runs the C++ client as 64-bit WebAssembly with shared Memory64 and WebGL 2. Your SWG installation supplies the data and patches. You can play without a separate data pack or `indices.json`.

**Already built Classic?** Run `npm run classic` from the repository root. Leave the terminal open.

- Open **SWG Web Client** in Chrome or Edge, usually at `http://127.0.0.1:8787/`. Choose your folder and sign in here.
- **Native client** opens `/native/` directly with the current selection. The **Sign in** button takes you there.

**First build?** Start with the [toolchain](../native/README.md#toolchain), then [build Classic](../README.md#build-classic).

<details>
<summary><strong>Build and launch from a fresh checkout</strong></summary>

Use Node.js 24+, Emscripten 7.0.5 and Python 3.10+ with libclang on a case-sensitive Linux filesystem. On Windows, use WSL2. Run these commands from the repository root.

```sh
npm ci --ignore-scripts
npm run build:classic -- --check
npm run build:classic
npm run classic
```

The start page needs the npm dependencies. `--check` validates the build environment without downloading or compiling.

</details>

Keep `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm` together. For a pair built elsewhere, run `node server.js --native-app "/path/to/build"`.

## Choose the client for your server

1. Patch your installation with the server’s launcher, then close the launcher.
2. Select **Choose client folder**. Find the [folder containing `client.cfg`](PLAYING.md#game-files) and select **Use folder**.
3. Check the path under **Game files ready**. If the page lists missing files, repair the installation and select **Check again**.

If the folder has no usable archives, the picker can find a single installation one level down or try the parent folder. A failed change can leave the previous selection active.

Keep separate folders for different patch sets. The gateway normally remembers your choice in `game-folders.json`. Use **Change folder** to switch without rebuilding. Different archive formats or network protocols may require another build.

### How Classic finds game files

**Only referenced archives load.** Keep your server’s filenames and priorities. Start at `client.cfg` and follow each local `.cfg` or `.inc` file it names.

```ini
.include "patches.inc"
```

In `patches.inc`, this `searchTree` entry requests one TRE archive at priority **8**.

```ini
[SharedFile]
searchTree_00_8=server_patch.tre
```

The last `maxSearchPriority` in include order sets the limit. A limit of **7** skips this patch. The default of **20** lets it through. Look for `patches.inc` in [the gateway’s settings list](#checks).

A `searchTOC` entry mounts a table of contents and the TREs it names. The gateway checks archive headers when the game requests the file list, after the folder check.

| What you see | What to check |
| --- | --- |
| A named archive is missing | The game can skip optional mounts. A TRE listed inside a mounted TOC is required. |
| A TOC is missing | Startup can stop if nothing else supplies `datatables/manifest/skufree.iff`. |
| An old texture survives a patch | Look for a loose copy in `texture/`. The first matching loose file overrides the archives. |

<details>
<summary><strong>Check file limits and search folder priority</strong></summary>

| Input | Limit |
| --- | --- |
| Settings in the selected folder | 32 files, 1 MiB each |
| Archives in the selected folder | 512 files, including custom `.tre` and `.toc` names |
| TRE size | 36 to 2,147,483,647 bytes |
| TOC size | 36 bytes to 16 MiB |
| [Loose game resources](SECURITY-ISOLATION.md#loose-game-resources) | 3,584 supported files |

The gateway searches resource folders such as `texture/` first, then relative `searchPath` folders in descending priority.

A search folder’s priority must be at least the highest active archive priority and at most `maxSearchPriority`. Discovery skips top-level `profiles/` and `screenshots/`.

</details>

## Connect to a server

For a public server, enter the address and UDP login port, even if `login.cfg` lists them. On a fresh gateway, blank fields use `client.cfg` and its includes under the [default connection limits](SECURITY-ISOLATION.md#where-game-traffic-can-go).

A manual choice overrides `login.cfg` in memory. Clearing the fields keeps that choice active. To use the installation’s settings again, [restart the gateway](PLAYING.md#switch-servers) and leave both fields blank.

Enter your account details or leave both account fields blank for in-game sign-in. Select **Sign in**. The game can collect start-page credentials once, within five minutes.

Log out in the game before closing the tab. Press <kbd>Ctrl</kbd> + <kbd>C</kbd> in the terminal to stop the gateway.

See [Playing and settings](PLAYING.md) for connection checks and controls.

## Troubleshooting

**Read the last message before reloading.** Choose **Start page** to change the folder or server, or **Reload the page** to retry. You may need to sign in again.

| What you see | First check |
| --- | --- |
| `Invalid --native-app directory` | Check the path to the folder containing [both build files](#turning-it-on). |
| The JavaScript client opens | Run `npm run classic`. Plain `node server.js` needs `SWG_NATIVE_APP` to enable Classic. |
| Invalid `indices.json` | Move the optional list aside and restart the gateway. |
| **Choose a game folder** | Open **SWG Web Client** and [choose the installation](#choose-the-client-for-your-server). |
| Isolation or Memory64 error | Open the printed `127.0.0.1` address in current Chrome or Edge. |
| **The game selection changed** | Finish changing the folder or server in other tabs, then reload. |
| Missing or damaged archive | Check the [patch list](#how-classic-finds-game-files) and repair the named file. |
| **The game is still loading** | Wait. If it says **The game did not finish starting**, choose **Reload the page**. |
| **Server online** but no world | The login service replied. Check the game tab for a [blocked game address](PLAYING.md#the-gateway-blocked-a-game-server-address). |

**Margins around the game** preserve its aspect ratio. Resizing the browser scales the picture. To change the rendered resolution, [edit the display settings](PLAYING.md#set-up-4k) and relaunch.

**Voice** and **Card Game** are unavailable in the browser.

## Profile layout and launch arguments

Classic stores settings and character layouts in IndexedDB. Each resolved installation path gets a profile named `swg-v1-source-` plus 12 hexadecimal digits.

<picture>
  <source media="(max-width: 650px)" srcset="assets/profile-paths-compact.svg">
  <img src="assets/profile-paths.svg" alt="Two game folders in one browser profile at the same gateway address select different IndexedDB profiles. Each name ends with the first 12 hexadecimal digits of the resolved path’s SHA-256 hash.">
</picture>

**Missing settings?** Check the installation path, gateway port and browser profile. Changing only the login address keeps the same saves. Layouts also depend on the account, galaxy and character ID.

To [restore a backup](PLAYING.md#back-up-or-import-settings), log out, select the destination game folder and open `/native/#files` at the printed address. Choose **Import profile folder** and review the counts.

| Count | How to read it |
| --- | --- |
| **Ready to import** | Files eligible to copy. The import button stays disabled at zero. |
| **Skipped** | Classic keeps the browser copy if it’s at least as recent or the dates can’t be compared. |
| **Rejected** | Check the folder structure, file types and limits of 2,048 files, 16 MiB each and 128 MiB total. |

A loose `.uis` file lacks the folders the importer needs. Choose `profiles` or its parent. Select the parent to include `local_machine_options.iff` or its `.bak` backup. Supported mail files count toward the limits.

Select **Import selected folder**, check the result, then choose **Continue to game**.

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

**Inspect the running gateway** in a second terminal with `npm run native:diag`. For port 8788, run `npm run native:diag -- --port 8788`.

| Output | What it tells you |
| --- | --- |
| `ready=false` | Return to the start page and check the selected game folder. |
| `cfgs=` | Look for the settings file that names your patch. The archive still needs to pass its own checks. |
| `profile=` | Compare values before and after changing folders on the same gateway. |

A final `ok` means the gateway answered both checks. You can get that result with `ready=false` or with the game server offline.

**Check the 4K layout** with synthetic files and no game scene. Set `CHROMIUM` to the browser’s absolute executable path and run `node tools/check-native-viewport.mjs --chromium "$CHROMIUM"`.

### Diagnose a screen that stops updating

**Quick check.** During play, run `globalThis.__swgScreenSnapshot?.()` twice in the page console. Wait a few seconds between calls and compare samples with the same `id`. Counters appear after the display bridge attaches.

- If `shown` rises, frames reached the bridge. The counter alone can’t tell you what appeared on screen.
- If `failed` rises, the bridge encountered presentation errors.

**Record a pause.** After loading, run this in the page console and keep playing at one resolution. It samples every five seconds for about 20 seconds. The checker needs at least 15 seconds from one active display.

```js
{
  const samples = []
  for (const delay of [0, 5000, 5000, 5000, 5000]) {
    await new Promise(resolve => setTimeout(resolve, delay))
    samples.push([Date.now(), globalThis.__swgScreenSnapshot?.()])
  }
  console.log(JSON.stringify(samples))
}
```

Save just the printed JSON array in `samples.json`. From the repository root, run the [frame delivery check](TOOLS-CLI-REFERENCE.md#check-frame-delivery).

```sh
node tools/check-native-presentation.mjs < samples.json
```

Read `reason` in the result. A flat `shown` count for ten seconds fails the check as `stalled`, even if frames start arriving again. If you see `resized` or `restarted`, take a fresh recording.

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

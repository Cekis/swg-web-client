# Cekis Classic in the browser

<a name="native-client-route-native"></a>

[First build](#turning-it-on) · [Game files](#choose-the-client-for-your-server) · [Sign in](#connect-to-a-server) · [Troubleshooting](#troubleshooting) · [Import settings](#profile-layout-and-launch-arguments) · [Diagnostics](#checks)

## Turning it on

Classic runs the C++ client with shared 64-bit WebAssembly memory (Memory64) and WebGL 2. Your SWG installation supplies the data and patches. You can play without a separate data pack or `indices.json`.

Once you [install the toolchain](../native/README.md#toolchain) and [build Classic](../README.md#build-classic), start the gateway with `npm run classic` from the repository root. Leave the terminal open.

<details>
<summary><strong>Build and launch from a fresh checkout</strong></summary>

Use Node.js 24+, Emscripten 7.0.5 and Python 3.10+ with libclang on a case-sensitive Linux filesystem. On Windows, use WSL2. Run these commands from the repository root.

```sh
npm ci --ignore-scripts
npm run build:classic -- --check
npm run build:classic
```

After `Built native-app.` appears, start the gateway. If the build stops early, [check the first error](../native/README.md#if-the-build-stops) before starting it.

```sh
npm run classic
```

</details>

Keep `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm` together. If you built them elsewhere, start the gateway with `node server.js --native-app "/path/to/build"`.

Open **SWG Web Client** in Chrome or Edge, usually at `http://127.0.0.1:8787/`. Choose your installation and sign in there. The second link, **Native client**, opens `/native/` with the current selection.

## Choose the client for your server

1. Patch your installation with the server’s launcher, then close the launcher.
2. Select **Choose client folder**. Open the [folder containing `client.cfg`](PLAYING.md#game-files) and select **Use folder**.
3. Verify the path under **Game files ready**. If the page lists missing files, repair the installation and select **Check again**.

If the folder has no usable archives, the gateway looks one level down for a single installation, then tries the parent if it finds none. A failed switch can leave the previous folder active.

Keep different patch sets in separate folders. The gateway normally saves your choice in `game-folders.json`. Use **Change folder** to switch without rebuilding. Incompatible archive formats or network protocols may require a different build.

### How Classic finds game files

Classic loads only archives referenced by `client.cfg` and its local `.cfg` and `.inc` includes. Keep your server’s filenames and priorities.

To trace a missing patch, start with its include in `client.cfg`.

```ini
.include "patches.inc"
```

In this example, `patches.inc` contains a `searchTree` entry for `server_patch.tre` at priority 8.

```ini
[SharedFile]
searchTree_00_8=server_patch.tre
```

Check for `patches.inc` in [the gateway’s settings list](#checks). Within `[SharedFile]`, the last `maxSearchPriority` in include order sets the limit. A limit of 7 skips this patch. The default of 20 allows it.

A `searchTOC` entry opens a table of contents (TOC) and the TRE archives it lists. **Game files ready** confirms the folder check. The gateway checks archive headers later, when Classic requests the file list.

| Symptom | What to check |
| --- | --- |
| A TRE is missing | Classic can skip a missing optional mount. Every TRE listed in a mounted TOC is required. |
| A TOC is missing | Startup can stop if no other file supplies `datatables/manifest/skufree.iff`. |
| An old texture still appears | Check `texture/` for a loose copy. The first matching loose file takes precedence over the archives. |

<details>
<summary><strong>File limits and search order</strong></summary>

| Input | Limit |
| --- | --- |
| Settings in the game folder | 32 files, 1 MiB each |
| Archives in the game folder | 512 files, including custom `.tre` and `.toc` names |
| TRE size | 36 to 2,147,483,647 bytes |
| TOC size | 36 bytes to 16 MiB |
| [Loose game resources](SECURITY-ISOLATION.md#loose-game-resources) | 3,584 supported files |

The gateway checks resource folders such as `texture/` first, then relative `searchPath` folders in descending priority. It skips top-level `profiles/` and `screenshots/`. Search folder priorities must fall between the highest active archive priority and `maxSearchPriority`, inclusive.

</details>

## Connect to a server

Enter a public server’s address and UDP login port even if `login.cfg` lists them. On a fresh gateway, blank fields use `client.cfg` and its includes under the [default connection limits](SECURITY-ISOLATION.md#where-game-traffic-can-go).

A manual selection overrides `login.cfg` in memory for every tab on this gateway. Clearing the fields keeps that selection active. To use the installation’s settings again, [restart the gateway](PLAYING.md#switch-servers) and leave both fields blank.

Enter your credentials or leave both account fields blank for in-game sign-in. Select **Sign in**. Classic can retrieve start-page credentials once, within five minutes.

Log out before closing the game tab. Stop the gateway with <kbd>Ctrl</kbd> + <kbd>C</kbd> in the terminal. See [Playing and settings](PLAYING.md) for connection checks and controls.

## Troubleshooting

Read the last message before reloading. Choose **Start page** to change the folder or server, or **Reload the page** to retry. You may need to sign in again.

| Message or symptom | First step |
| --- | --- |
| `Three.js is missing` | Run `npm ci --ignore-scripts` from the repository root, then start the gateway again. |
| `Invalid --native-app directory` | Point the gateway to the folder containing [both build files](#turning-it-on). |
| The JavaScript client opens | Run `npm run classic`. Plain `node server.js` needs `SWG_NATIVE_APP` to enable Classic. |
| Invalid `indices.json` | Move the optional list out of the build folder and restart the gateway. |
| **Choose a game folder** | Open **SWG Web Client** and [choose the installation](#choose-the-client-for-your-server). |
| Isolation or Memory64 error | Open the printed `127.0.0.1` address in an up-to-date Chrome or Edge. |
| **The game selection changed** | Finish changing the folder or server in other tabs, then reload. |
| Missing or damaged archive | Check the [patch list](#how-classic-finds-game-files) and repair the named file. |
| **The game is still loading** | Wait for startup to finish. If you see **The game did not finish starting**, select **Reload the page**. |
| **Server online** but no world | The login service replied. Check the game tab for a [blocked game address](PLAYING.md#the-gateway-blocked-a-game-server-address). |
| The picture freezes during play | [Check whether the frame counters advance](#diagnose-a-screen-that-stops-updating). |

Margins preserve the game’s aspect ratio as you resize the browser. To change rendering resolution, [edit the display settings](PLAYING.md#set-up-4k) and relaunch.

**Voice** and **Card Game** are unavailable in the browser.

## Profile layout and launch arguments

Classic stores settings and layouts in IndexedDB. Each resolved installation path gets a profile named `swg-v1-source-` followed by 12 hexadecimal digits.

![Two installations on one gateway have separate IndexedDB profiles. Each name ends with the first 12 hexadecimal digits of the resolved path’s SHA-256 hash.](assets/profile-paths.svg)

For missing settings, check the installation path, gateway address and port, and browser profile. Changing only the login server keeps the same saves. Layouts also depend on the account, galaxy and character ID.

To [restore a backup](PLAYING.md#back-up-or-import-settings), log out, select the destination installation and open `/native/#files` on the same gateway. Choose **Import profile folder** and select `profiles`. A loose `.uis` file lacks the required folders.

To include `local_machine_options.iff` or its `.bak` backup, select the parent of `profiles/`.

| Count | Meaning |
| --- | --- |
| **Ready to import** | Eligible files. The import button stays disabled at zero. |
| **skipped** | Classic keeps an existing browser copy if it’s at least as recent or the dates can’t be compared. |
| **rejected** | Check the folder structure and file types. Limits are 2,048 files, 16 MiB each and 128 MiB total, including supported mail. |

Choose **Import selected folder**. Check the **Imported** and **failed** counts, then select **Continue to game**.

At startup, Classic reads the installation’s settings into `/swg` and ignores root `.cfg` and `.inc` files from saved profiles. The gateway supplies `["--"]` as the base arguments. The page adds `@start_page_sign_in.cfg` for a one-time sign-in.

## Routes

The local Node.js gateway serves the build, reads the game files and relays game traffic. The [HTTP and WebSocket reference](NATIVE-HTTP-API.md) lists request headers and response codes.

| Route | Purpose |
| --- | --- |
| `/` and `/native/` | Choose a folder and sign in at `/`. Run Classic at `/native/`. |
| `/native/config.json` and `/native/cfg/<name>` | Read the launch settings and individual files. |
| `/native/archive/manifest` and `/native/archive/<id>` | List archives and fetch one explicit byte range per request, up to 512 KiB. |
| `/native/status.json` and `/native/udp-stats.json` | Check launch state and relay counters before starting a game. |
| `/udp` | Relay game datagrams over a local WebSocket. |

## Boot sequence

Classic reports the `source` edition. The page checks browser isolation and Memory64 support, then fetches the manifest and settings for one `bootId`. It attaches the profile, registers the files and verifies the selection again before `callMain`. If the selection changed, reload the page.

Keep `SWG_NATIVE_PRESENT` at its default, `draw`. The game thread renders to `#draw` and `#canvas` handles input in both display paths.

- **Direct presentation** uses JavaScript Promise Integration (JSPI) to show `#draw` over `#canvas`.
- **Copy presentation** paints frames onto `#canvas` when JSPI is unavailable.

The same build supports both paths. The separate `canvas` mode serves the test harness.

## Security model

Choose a trusted installation. The gateway follows links and matches filenames without regard to case. Avoid files whose names differ only by case.

The gateway uses opaque archive IDs and checks file identity before and after each read. It reuses unchanged file handles across list updates and can restore IDs after a restart with the same local key.

The gateway listens on `127.0.0.1` and checks the host and origin. By default the relay permits loopback and private network destinations. Selecting a server limits traffic to its login IP, permitted game servers named in that session and an explicitly approved game server address. See [gateway isolation](SECURITY-ISOLATION.md) for operator controls.

## Checks

With the gateway running, use a second terminal to run `npm run native:diag` from the repository root. For port 8788, run `npm run native:diag -- --port 8788`.

| Output | How to use it |
| --- | --- |
| `ready=false` | Return to the start page and check the selected game folder. |
| `cfgs=` | Look for the settings file that names your patch. Its archives still need to pass their own checks. |
| `profile=` | Compare the value before and after switching folders on the same gateway. |

A final `ok` confirms that the gateway answered both requests, even with `ready=false` or an offline game server.

Set `CHROMIUM` to the browser’s absolute executable path and run `node tools/check-native-viewport.mjs --chromium "$CHROMIUM"` to check the 4K layout with synthetic files and no game scene.

### Diagnose a screen that stops updating

Check for `present=draw` in `npm run native:diag`. Only `draw` exposes the frame counters, in both direct and copy presentation.

After the game loads, run `globalThis.__swgScreenSnapshot?.()` twice in the game tab’s console a few seconds apart. A `null` result means the counters are unavailable. It doesn’t establish that the picture froze. Wait for the display bridge to attach and try again. Compare samples with `active` set to `true` and the same `id`.

- A rising `shown` count means frames reached the bridge. It can’t tell you what appeared on screen.
- A rising `failed` count indicates presentation errors.

To record a pause, run this in the console and play at one resolution for 20 seconds. The checker needs at least 15 seconds from one active display.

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

Save only the printed JSON array in `samples.json`. Run the [frame delivery check](TOOLS-CLI-REFERENCE.md#check-frame-delivery) from the repository root.

```sh
node tools/check-native-presentation.mjs < samples.json
```

Read `reason` in the result. If `shown` stays flat for ten seconds, the checker reports `stalled` even if frames resume. For `resized` or `restarted`, record a fresh sample. For `sparse`, keep the tab active and sample at intervals of 7.5 seconds or less.

## Create the archive list

Use an optional `indices.json` to compare installations or measure archive transfers. Before starting the gateway, set `GAME_DIR` to your installation path and run the [pin generator](TOOLS-CLI-REFERENCE.md#toolsgenerate-native-pinsmjs) from the repository root.

```sh
GAME_DIR="/Games/SWG"
npm run pins -- --stock-dir "$GAME_DIR" --out-indices "./native-app/indices.json"
```

The generator follows only `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg` and `user.cfg` from `client.cfg`. **Patches named only in custom includes can load in Classic and still be absent from this list.**

The generator requires a `searchTOC` mount. It rejects missing declared archives, duplicate direct mounts and priorities above the configured limit. The `stock` and `source` labels classify reference entries.

## Check archive transfers locally

1. [Create a reference list](#create-the-archive-list) that covers every mounted archive.
2. In `watch.json`, list 1–512 distinct lowercase virtual paths as a JSON array, for example `["texture/surface.dds"]`. Keep the file within 256 KiB.
3. Start the gateway with the watch file.

```sh
node server.js --native-app ./native-app --native-coverage ./watch.json
```

Sign in once, visit the scene and log out. Press <kbd>Ctrl</kbd> + <kbd>C</kbd> to print the report in the terminal. A second manifest or more than 65,536 completed ranges invalidates the check.

The report numbers targets in `watch.json` from 1 and reference entries from 0.

| Result | Meaning |
| --- | --- |
| `bounded` | Reads contained within the file covered all its packed bytes. |
| `overlap` | The reads covered the file but crossed a file boundary. |
| `ambiguous` | Partial coverage, read-ahead or multiple candidates prevent a unique attribution. |
| `review` | A matching loose file exists alongside a transfer attributed to an archive. |
| `unobserved` | The index lists a candidate but no matching bytes transferred. |
| `unindexed` | The supported indexes contain no matching entry. |

The report measures file transfers. To confirm what appeared on screen, inspect a rendering trace.

---

[← Play](PLAYING.md) · [Contents](README.md) · [Support →](PARITY.md)

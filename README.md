# SWG Source Web Client

[Build Classic](#build-classic) · [Play](docs/PLAYING.md) · [Set up 4K](docs/PLAYING.md#set-up-4k) · [Troubleshoot](docs/PLAYING.md#troubleshooting) · [Inside the port](docs/performance/README.md)

![Cover illustration of a desert spaceport at dusk, from a wireframe canyon to sunlit buildings](docs/assets/spaceport.webp)

**Run the Star Wars Galaxies C++ client in a browser.** Classic compiles the game to 64-bit WebAssembly and draws it with WebGL 2. A local gateway reads your game files and connects you to your server.

**You bring** a complete SWG installation patched for the server you play on. **This repository supplies** the source and build scripts. You can build and run the automated tests before choosing any game files.

## Build Classic

Use Linux or WSL2 on a case-sensitive filesystem. Keep spaces out of the checkout and SDK paths. Start with [toolchain setup](native/README.md#toolchain) for Emscripten 7.0.5, Node.js 24+, Python 3.10+ and libclang.

Run these commands in a shell with the SDK active.

```bash
git clone https://github.com/Cekis/swg-web-client.git
cd swg-web-client
npm ci --ignore-scripts
npm run build:classic
npm run classic
```

The build writes `SwgClient.mjs` and `SwgClient.wasm` to `native-app/`. The last command starts the gateway and prints the address to open. Keep that terminal running.

> [!TIP]
> **Coming back to play?** Run `npm run classic` from the checkout. You can switch game folders or servers without rebuilding. See [when to rebuild](native/README.md#rebuilds) after a source change.

## Connect to a server

1. Open the printed address, usually `http://127.0.0.1:8787/`, in a recent Chrome or Edge with shared Memory64 support.
2. Select **Choose client folder**. Open the folder containing `client.cfg` and your server’s game archives. Select **Use folder** and wait for **Game files ready**.
3. Enter the **Server address** and **Login port**. On a fresh gateway you can leave both blank to use the installation’s login settings.
4. Enter your account details and select **Sign in**. Classic opens at `/native/`. If you prefer the in-game login screen, leave both account fields empty.

Log out in the game before stopping the gateway with <kbd>Ctrl</kbd> + <kbd>C</kbd>.

| If you want to… | Go to |
| --- | --- |
| Change controls, resolution or graphics | [Playing and settings](docs/PLAYING.md#controls-and-settings) |
| Use a different server’s patched client | [Game folders and archives](docs/NATIVE.md#how-classic-finds-game-files) |
| Recover a profile or a missing window | [Saved profiles](docs/PLAYING.md#saved-profiles) |
| Diagnose a blank page or failed start | [Launch troubleshooting](docs/NATIVE.md#troubleshooting) |
| Check support before testing | [Current capabilities and gaps](docs/PARITY.md) |

## How a frame reaches the browser

Turn toward a city. C++ chooses which buildings appear, the gateway reads missing data from local archives and WebGL 2 draws the scene. Even the camera timing matters. [See why 240 updates per second can change a zoom](docs/performance/desktop-and-web.md#keep-the-same-zoom-at-240-hz).

[**Follow a frame through the port →**](docs/performance/README.md) · [Native vs. web](docs/performance/desktop-and-web.md) · [How to measure it](docs/performance/measurements.md)

<details>
<summary><strong>Other ways to start</strong></summary>

`npm run classic` runs `node server.js --native-app native-app`. Point `--native-app` at another build directory to use an existing build. On Windows, [Start Web Client.cmd](Start%20Web%20Client.cmd) detects the two files under `native-app/`.

Running `node server.js` without a configured native build starts the [separate JavaScript client](docs/PLAYING.md#legacy-javascript-client). That client uses Three.js, needs `sku0_client.toc` with its archives and supports a subset of gameplay with blank passwords.

</details>

## Contribute

Run `npm test` from the checkout root before sending changes. The default suite runs without a game installation or a live server.

[All documentation](docs/README.md) · [Architecture](docs/ARCHITECTURE-64BIT.md) · [Tests and benchmarks](docs/TESTING-AND-BENCH.md) · [Gateway isolation](docs/SECURITY-ISOLATION.md)

## Third-party licenses and notices

[Third-party notices](THIRD-PARTY-NOTICES.txt) cover the native libraries, runtime and JavaScript dependencies. [GNU LGPL 2.1](COPYING.LGPLv2.1) applies to FFmpeg. The Three.js license ships in `node_modules/three/LICENSE` after `npm ci`. The Windows portable package includes that license and Node.js’s `runtime/LICENSE`.

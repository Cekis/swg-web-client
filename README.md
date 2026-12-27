<div align="center">
<a href="docs/README.md"><picture>
  <source media="(max-width: 650px)" srcset="docs/assets/field-guide-compact.svg">
  <img src="docs/assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="docs/assets/spaceport.webp" width="100%" alt="A desert spaceport under twin suns, its leftmost cliffs traced in cyan wireframe.">
</div>

# SWG Web Client

**Play Star Wars Galaxies in your browser.** Classic compiles the C++ game to 64-bit WebAssembly and draws it with WebGL 2. Your patched SWG folder supplies the world, the characters and the sound.

<p align="center">
  <a href="#build-classic"><strong>Build Classic</strong></a>  ·
  <a href="docs/PLAYING.md">Play</a>  ·
  <a href="docs/PLAYING.md#set-up-4k">Set up 4K</a>  ·
  <a href="docs/NATIVE.md#troubleshooting">Troubleshooting</a>  ·
  <a href="docs/README.md"><strong>Field guide →</strong></a>
</p>

## Build Classic

Use **Linux or WSL2** with a case-sensitive filesystem. Keep spaces out of the checkout and SDK paths. You can build and test before you have game files.

1. [Set up the toolchain](native/README.md#toolchain) with Emscripten 7.0.5, Node.js 24+, Python 3.10+ and libclang.
2. Activate the SDK in your shell, then clone, build and start Classic.

```bash
git clone https://github.com/Cekis/swg-web-client.git
cd swg-web-client
npm ci --ignore-scripts
npm run build:classic
npm run classic
```

The build creates `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm`. The gateway prints the address to open. Leave that terminal running.

> [!TIP]
> **Already built it?** Run `npm run classic` from the checkout. Switching servers or game folders takes effect on the next launch. [When to rebuild](native/README.md#rebuilds)

## Connect to a server

Use a complete SWG installation patched for the server you want to join. The local gateway reads files from that folder and relays the game connection.

1. Open the printed address, usually `http://127.0.0.1:8787/`, in a recent Chrome or Edge with shared Memory64 support.
2. Select **Choose client folder**. Open the folder containing `client.cfg` and your server’s game archives. Select **Use folder** and wait for **Game files ready**.
3. Enter the **Server address** and **Login port**. On a fresh gateway you can leave both blank to use the installation’s login settings.
4. Enter your account details and select **Sign in**. Classic opens at `/native/`. If you prefer the in-game login screen, leave both account fields empty.

Log out in the game before stopping the gateway with <kbd>Ctrl</kbd> + <kbd>C</kbd>.

| Change or fix | Guide |
| --- | --- |
| Change controls, resolution or graphics | [Playing and settings](docs/PLAYING.md#controls-and-settings) |
| Use a different server’s patched client | [Game folders and archives](docs/NATIVE.md#how-classic-finds-game-files) |
| Recover a profile or a missing window | [Saved profiles](docs/PLAYING.md#saved-profiles) |
| Diagnose a blank page or failed start | [Launch troubleshooting](docs/NATIVE.md#troubleshooting) |
| Check support before testing | [Current capabilities and gaps](docs/PARITY.md) |

## How a frame reaches the browser

Turn toward a city. C++ picks the buildings, the gateway reads any missing data and WebGL draws the street. At 60 FPS the whole frame has **16.67 milliseconds**.

[**Follow a frame through the port →**](docs/performance/README.md)

- [Native and web, side by side](docs/performance/desktop-and-web.md) shows why a camera zoom used to change speed on faster machines.
- [A 4K session on Tatooine](docs/performance/measurements.md) shows the pauses an average frame rate can hide.

<details>
<summary><strong>Other ways to start</strong></summary>

`npm run classic` runs `node server.js --native-app native-app`. Point `--native-app` at another build directory to use an existing build. On Windows, [Start Web Client.cmd](Start%20Web%20Client.cmd) detects the two files under `native-app/`.

Running `node server.js` without a configured native build starts the [separate JavaScript client](docs/PLAYING.md#legacy-javascript-client). That client uses Three.js, needs `sku0_client.toc` with its archives and supports a subset of gameplay with blank passwords.

</details>

## Contribute

Run `npm test` from the checkout root before sending changes. The default suite runs without a game installation or a live server.

[Architecture](docs/ARCHITECTURE-64BIT.md) · [Tests and benchmarks](docs/TESTING-AND-BENCH.md) · [Gateway isolation](docs/SECURITY-ISOLATION.md)

## Third-party licenses and notices

[Third-party notices](THIRD-PARTY-NOTICES.txt) cover the native libraries, runtime and JavaScript dependencies. [GNU LGPL 2.1](COPYING.LGPLv2.1) applies to FFmpeg. The Three.js license ships in `node_modules/three/LICENSE` after `npm ci`. The Windows portable package includes that license and Node.js’s `runtime/LICENSE`.

---

[Explore the field guide →](docs/README.md)

<div align="center">
<a href="docs/README.md"><picture>
  <source media="(max-width: 650px)" srcset="docs/assets/field-guide-compact.svg">
  <img src="docs/assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="docs/assets/mos-eisley.webp" width="100%" alt="Twin suns rise above the domes of Mos Eisley. Blue mesh lines give way to sunlit sandstone.">
</div>

# SWG Web Client

**Play Star Wars Galaxies in your browser.** The C++ game runs as 64-bit WebAssembly. WebGL 2 draws the scene. Choose the SWG folder your server’s launcher keeps up to date.

<p align="center">
<a href="#build-classic"><picture>
  <source media="(max-width: 650px)" srcset="docs/assets/route-build-compact.svg">
  <img src="docs/assets/route-build.svg" width="32%" alt="Build Classic">
</picture></a> <a href="docs/PLAYING.md"><picture>
  <source media="(max-width: 650px)" srcset="docs/assets/route-play-compact.svg">
  <img src="docs/assets/route-play.svg" width="32%" alt="Start playing">
</picture></a> <a href="docs/README.md"><picture>
  <source media="(max-width: 650px)" srcset="docs/assets/route-guide-compact.svg">
  <img src="docs/assets/route-guide.svg" width="32%" alt="Field guide">
</picture></a>
</p>

**Already built it?** Run `npm run classic` in the checkout.

[Set up 4K](docs/PLAYING.md#set-up-4k)  ·  [Change servers](docs/PLAYING.md#switch-servers)  ·  [Fix a launch](docs/NATIVE.md#troubleshooting)

**[Download the HTML field guide](https://github.com/Cekis/swg-web-client/archive/refs/heads/gh-pages.zip)** · Unpack the ZIP and open `index.html` to search and read offline.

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

[When to rebuild](native/README.md#rebuilds)  ·  [If the build stops](native/README.md#if-the-build-stops)

## Connect to a server

Your installation supplies the game assets. The local gateway reads those files and relays the connection to your server.

1. Open the printed address, usually `http://127.0.0.1:8787/`, in a recent Chrome or Edge with shared Memory64 support.
2. Select **Choose client folder**. Open the folder containing `client.cfg` and your server’s game archives. Select **Use folder** and wait for **Game files ready**.
3. Enter the **Server address** and **Login port**. On a fresh gateway you can leave both blank to use the installation’s login settings.
4. Enter your account details and select **Sign in**. Classic opens at `/native/`. If you prefer the in-game login screen, leave both account fields empty.

Log out in the game before stopping the gateway with <kbd>Ctrl</kbd> + <kbd>C</kbd>.

[Controls and settings](docs/PLAYING.md#controls-and-settings)  ·  [Game folders](docs/NATIVE.md#how-classic-finds-game-files)  ·  [Saved profiles](docs/PLAYING.md#saved-profiles)  ·  [Current support](docs/PARITY.md)

## How a frame reaches the browser

Turn toward a city. In the **16.67 ms** between refreshes at 60 Hz, the client has to choose buildings, find their textures and draw the street. What happens when the next model is still on disk?

**[Follow a frame through a crowded starport →](docs/performance/README.md)**

- [**Native and web**](docs/performance/desktop-and-web.md) · Why a faster computer used to change the feel of a camera zoom.
- [**Eight seconds on Tatooine**](docs/performance/measurements.md) · How one 51 ms pause disappears into a 58.8 FPS average at 4K.

<details>
<summary><strong>Other ways to start</strong></summary>

`npm run classic` runs `node server.js --native-app native-app`. Point `--native-app` at another build directory to use an existing build. On Windows, [Start Web Client.cmd](Start%20Web%20Client.cmd) detects the two files under `native-app/`.

Running `node server.js` without a configured native build starts the [separate JavaScript client](docs/PLAYING.md#legacy-javascript-client). That client uses Three.js, needs `sku0_client.toc` with its archives and supports a subset of gameplay with blank passwords.

</details>

## Contribute

Run `npm test` from the checkout root before sending changes. The default suite runs without a game installation or a live server.

[Architecture](docs/ARCHITECTURE-64BIT.md) · [Tests and benchmarks](docs/TESTING-AND-BENCH.md) · [Gateway isolation](docs/SECURITY-ISOLATION.md) · [Writing for the guide](docs/STYLE.md)

## Third-party licenses and notices

[Third-party notices](THIRD-PARTY-NOTICES.txt) cover the native libraries, runtime and JavaScript dependencies. [GNU LGPL 2.1](COPYING.LGPLv2.1) applies to FFmpeg. The Three.js license ships in `node_modules/three/LICENSE` after `npm ci`. The Windows portable package includes that license and Node.js’s `runtime/LICENSE`.

---

[Explore the field guide →](docs/README.md)

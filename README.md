# SWG Web Client

Classic runs the Star Wars Galaxies C++ client in a browser using 64-bit WebAssembly and WebGL 2. A local Node.js gateway reads your game folder and connects you to your server.

[Download the illustrated Classic guide](https://github.com/Cekis/swg-web-client/archive/refs/heads/gh-pages.zip) for offline reading. Extract the ZIP and open `index.html` to search the guide and enlarge diagrams.

## Requirements

- Linux or WSL2 for the build, with Node.js 24 or later, Emscripten 7.0.5, Python 3.10 or later and libclang.
- A recent Chrome or Edge browser with shared Memory64 support.
- Your own SWG installation, patched for the server you want to join. This repository does not include game assets.

If you already built the client, run `npm run classic` in the checkout and open the address printed in the terminal.

## Build Classic

Follow the [toolchain setup](native/README.md#toolchain) and activate the SDK in your shell. Use a case-sensitive filesystem and paths without spaces.

```bash
git clone https://github.com/Cekis/swg-web-client.git
cd swg-web-client
npm ci --ignore-scripts
npm run build:classic
npm run classic
```

The build creates `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm`. The gateway prints the address to open. Leave that terminal running.

[When to rebuild](native/README.md#rebuilds) · [If the build stops](native/README.md#if-the-build-stops)

## Connect to a server

Your installation supplies the game assets. The local gateway reads those files and relays the connection to your server.

1. Open the printed address, usually `http://127.0.0.1:8787/`, in a recent Chrome or Edge with shared Memory64 support.
2. Select **Choose client folder**. Open the folder containing `client.cfg` and your server’s game archives. Select **Use folder** and wait for **Game files ready**.
3. Enter the **Server address** and **Login port**. On a fresh gateway you can leave both blank to use the installation’s login settings.
4. Enter your account details and select **Sign in**. Classic opens at `/native/`. If you prefer the in-game login screen, leave both account fields empty.

Log out in the game before stopping the gateway with `Ctrl+C`.

## Other ways to start

`npm run classic` runs `node server.js --native-app native-app`. Point `--native-app` at another build directory to use an existing build. On Windows, [Start Web Client.cmd](Start%20Web%20Client.cmd) detects the two files under `native-app/`.

Running `node server.js` without a configured native build starts the [separate JavaScript client](docs/PLAYING.md#legacy-javascript-client). That client uses Three.js, needs `sku0_client.toc` with its archives and supports a subset of gameplay with blank passwords.

## Documentation

- [Build instructions](native/README.md) and [troubleshooting](docs/NATIVE.md#troubleshooting)
- [Sign-in, controls and settings](docs/PLAYING.md), [4K setup](docs/PLAYING.md#set-up-4k) and [server selection](docs/PLAYING.md#switch-servers)
- [Current support](docs/PARITY.md) and [gateway isolation](docs/SECURITY-ISOLATION.md)
- [Architecture](docs/ARCHITECTURE-64BIT.md) and [performance](docs/performance/README.md)
- [All documentation](docs/README.md)

## Contribute

Run `npm test` from the checkout root before sending changes. The default suite runs without a game installation or a live server. See [tests and benchmarks](docs/TESTING-AND-BENCH.md).

## Third-party licenses and notices

[Third-party notices](THIRD-PARTY-NOTICES.txt) cover the native libraries, runtime and JavaScript dependencies. [GNU LGPL 2.1](COPYING.LGPLv2.1) applies to FFmpeg. The Three.js license ships in `node_modules/three/LICENSE` after `npm ci`. The Windows portable package includes that license and Node.js’s `runtime/LICENSE`.

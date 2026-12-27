# SWG Web Client

Classic runs the Star Wars Galaxies C++ client in a browser using 64-bit WebAssembly and WebGL 2. A local Node.js gateway reads the game assets from your SWG installation and connects to your server.

[Download the illustrated field guide](https://github.com/Cekis/swg-web-client/archive/refs/heads/gh-pages.zip) or [read the documentation on GitHub](docs/README.md). To use the guide offline, extract the ZIP and open `index.html`.

## Requirements

- **Game files.** Update your SWG installation with your server’s launcher.
- **Browser.** Use a recent version of Chrome or Edge with shared Memory64 support.
- **Build tools.** Use Linux or WSL2 with Node.js 24 or later, Emscripten 7.0.5, Python 3.10 or later and libclang.

If you’ve already built Classic, run `npm run classic` in the repository root and [connect to a server](#connect-to-a-server).

## Build Classic

[Install the toolchain and activate the SDK](native/README.md#toolchain). Choose a case-sensitive Linux filesystem and keep spaces out of the checkout and SDK paths.

```bash
git clone https://github.com/Cekis/swg-web-client.git
cd swg-web-client
npm ci --ignore-scripts
npm run build:classic
npm run classic
```

A successful build creates `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm`. The last command starts the gateway. Leave the terminal open while you play.

[Diagnose a failed build](native/README.md#if-the-build-stops) or [check when to rebuild](native/README.md#rebuilds).

## Connect to a server

1. In Chrome or Edge, open the link beside **SWG Web Client** in the terminal, usually `http://127.0.0.1:8787/`.
2. Select **Choose client folder** and open the SWG installation that contains `client.cfg` and your server’s archives.
3. Select **Use folder**. When **Game files ready** appears, check the path below it.
4. For a public server, enter the **Server address** and UDP **Login port** your server operator provides. For a local server, leave both fields blank on a fresh gateway to use your installation’s settings.
5. Enter your account details, or leave both account fields blank to log in inside the game. Select **Sign in** to open `/native/`.

All tabs share the server selection. Clearing the fields keeps the last server active. [Restart the gateway](docs/PLAYING.md#switch-servers) to use the login settings from your installation again.

Log out in the game before stopping the gateway with `Ctrl+C`.

## Other ways to start

`npm run classic` runs `node server.js --native-app native-app`. To reuse a build elsewhere on disk, pass its directory to `--native-app`. On Windows, [Start Web Client.cmd](Start%20Web%20Client.cmd) detects the two files under `native-app/`.

Running `node server.js` without a configured native build starts the [legacy JavaScript client](docs/PLAYING.md#legacy-javascript-client). It uses Three.js, requires `sku0_client.toc` with its archives and supports a subset of gameplay with blank passwords.

## Documentation

- [Controls and settings](docs/PLAYING.md#controls-and-settings) and [4K setup](docs/PLAYING.md#set-up-4k)
- [Troubleshooting](docs/NATIVE.md#troubleshooting) and [known limitations](docs/PARITY.md)
- [Client architecture](docs/ARCHITECTURE-64BIT.md) and [network and file access](docs/SECURITY-ISOLATION.md)
- [Changes from the desktop client](docs/performance/changes.md) and [performance measurements](docs/performance/measurements.md)

## Contribute

Run `npm test` from the repository root before submitting a change. The default suite runs without a game installation or a live server. See [Tests and benchmarks](docs/TESTING-AND-BENCH.md).

## Third-party licenses and notices

[Third-party notices](THIRD-PARTY-NOTICES.txt) cover the native libraries, runtime and JavaScript dependencies. [GNU LGPL 2.1](COPYING.LGPLv2.1) applies to FFmpeg. After `npm ci`, the Three.js license is in `node_modules/three/LICENSE`. The Windows portable package includes that license and Node.js’s `runtime/LICENSE`.

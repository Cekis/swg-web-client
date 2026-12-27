# SWG Web Client

Classic runs the Star Wars Galaxies C++ client in your browser. WebAssembly runs the game, WebGL 2 draws the scene and a local Node.js gateway connects to your server. The gateway reads the artwork, maps and patches from your SWG installation.

**First time?** [Build Classic](native/README.md). **Already built it?** [Start the gateway and sign in](#connect-to-a-server).

## Requirements

- **To build** — Linux or WSL2, Node.js 24 or later, Emscripten 7.0.5 and Python 3.10 or later with libclang. You can build and test the code without game files.
- **To play** — Chrome or Edge with shared Memory64 and WebGL 2, an account on a compatible server and the SWG installation you’ve updated with that server’s launcher.

## Build Classic

[Install the toolchain and activate the SDK](native/README.md#toolchain) in Bash. Use a case-sensitive Linux filesystem. Keep spaces out of the paths to the source and SDK.

```bash
git clone https://github.com/Cekis/swg-web-client.git
cd swg-web-client
npm ci --ignore-scripts
npm run build:classic -- --check
```

After `Classic build tools ready.` appears, compile the client.

```bash
npm run build:classic
```

Wait for **`Built native-app.`** The build prints a checksum for each file in `native-app/`, `SwgClient.mjs` and `SwgClient.wasm`. If the build stops early, [check the first error](native/README.md#if-the-build-stops). The folder may still contain an older build.

## Connect to a server

Run this command from the folder that contains `server.js`. Leave the terminal open while you play.

```bash
npm run classic
```

1. In Chrome or Edge, open the link beside **SWG Web Client** in the terminal, usually `http://127.0.0.1:8787/`.
2. Select **Choose client folder** and open the SWG installation that contains `client.cfg` and your server’s archives. Under WSL2, [use the Linux path](docs/PLAYING.md#game-files) even if your browser runs on Windows.
3. Select **Use folder**. When **Game files ready** appears, check the path below it.
4. For a public server, enter the **Server address** and UDP **Login port** your server operator provides. For a local server, leave both fields blank on a fresh gateway to use your installation’s settings.
5. Enter your account details, or leave both account fields blank to log in inside the game. Select **Sign in** to open `/native/`.

All tabs share the server selection. Clearing the fields keeps the last server active. [Restart the gateway](docs/PLAYING.md#switch-servers) to use the login settings from your installation again.

Log out in the game before stopping the gateway with `Ctrl+C`.

## Other ways to start

`npm run classic` runs `node server.js --native-app native-app`. To reuse a build elsewhere on disk, pass its directory to `--native-app`. On Windows, [Start Web Client.cmd](Start%20Web%20Client.cmd) detects the two files under `native-app/`.

Running `node server.js` without a configured native build starts the [legacy JavaScript client](docs/PLAYING.md#legacy-javascript-client). It uses Three.js, requires `sku0_client.toc` with its archives and supports a subset of gameplay with blank passwords.

## Documentation

[Download the offline field guide (ZIP)](https://github.com/Cekis/swg-web-client/archive/refs/heads/gh-pages.zip) or [read the documentation on GitHub](docs/README.md). Extract the ZIP and open `index.html`.

- [Controls and settings](docs/PLAYING.md#controls-and-settings) and [4K setup](docs/PLAYING.md#set-up-4k)
- [Troubleshooting](docs/NATIVE.md#troubleshooting) and [known limitations](docs/PARITY.md)
- [Client architecture](docs/ARCHITECTURE-64BIT.md) and [network and file access](docs/SECURITY-ISOLATION.md)
- [Changes from the desktop client](docs/performance/changes.md) and [performance measurements](docs/performance/measurements.md)

## Contribute

Run `npm test` from the repository root before submitting a change. The default suite runs without a game installation or a live server. See [Tests and benchmarks](docs/TESTING-AND-BENCH.md).

## Third-party licenses and notices

[Third-party notices](THIRD-PARTY-NOTICES.txt) cover the native libraries, runtime and JavaScript dependencies. [GNU LGPL 2.1](COPYING.LGPLv2.1) applies to FFmpeg. After `npm ci`, the Three.js license is in `node_modules/three/LICENSE`. The Windows portable package includes that license and Node.js’s `runtime/LICENSE`.

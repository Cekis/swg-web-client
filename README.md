# SWG web client

Build the Classic C++ client as 64-bit WebAssembly, start the local gateway, and select your existing Star Wars Galaxies folder on the start page. The checkout supplies the program source. Your installation supplies `client.cfg`, the archives it names and your server’s game data.

## Build Classic

Use a Linux checkout on a case-sensitive filesystem with Node.js 24+, Emscripten 7.0.5 and Python with libclang. See [toolchain setup](native/README.md#toolchain) for the full list. Run these commands from the checkout root.

```sh
npm ci --ignore-scripts
npm run build:classic
npm run classic
```

The build produces `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm` locally. On subsequent starts, run **`npm run classic`**. Rebuild after changing native code, compiler settings or the WebGL renderer. You can change the game folder or the server without rebuilding.

## Connect to a server

1. Open the address the gateway prints, normally `http://127.0.0.1:8787/`, in Chrome or Edge. The Classic client requires shared Memory64. Use version 137 or newer where possible.
2. Select **Choose client folder**, open your SWG installation and select **Use folder**. Wait for **Game files ready**.
3. Enter your server address and login port, or leave both empty to use `login.cfg`. Enter your account details and select **Sign in**. Classic opens at `/native/`.
4. Log out in game. Press Ctrl+C in the terminal to stop the gateway.

Use a complete client folder patched for your server. The gateway follows `client.cfg`, its local includes and the archives they name. Server patches can have their own filenames. You can skip `indices.json`. See [supported files and limits](docs/NATIVE.md) if a folder fails the check.

**4K and graphics settings** stay available in Classic. Use **Change folder** to switch installations. The browser keeps a separate profile for each folder. If you used an earlier build, check your settings on first launch.

## Other ways to start

- `npm run classic` runs `node server.js --native-app native-app`. To use an existing build elsewhere, pass its directory to `--native-app`. On Windows, [Start Web Client.cmd](Start%20Web%20Client.cmd) detects the two files under `native-app/`.
- `node server.js` with no native app configured starts Cekis’s separate JavaScript client. It supports a subset of gameplay, requires `sku0_client.toc` with its archives and currently supports accounts with blank passwords. Three.js belongs to this path. Classic uses the C++ WebGL renderer.

## Guides

- [Playing and settings](docs/PLAYING.md): controls, servers, settings and troubleshooting
- [Original client in the browser](docs/NATIVE.md) and its [C++ source](native/README.md)
- [What the web client still lacks](docs/PARITY.md) and its [early plan](IMPLEMENTATION-PLAN.md)
- [How it fits together](docs/ARCHITECTURE-64BIT.md), [security](docs/SECURITY-ISOLATION.md) and [tests](docs/TESTING-AND-BENCH.md)
- [Why the game was built this way](docs/design-decisions/README.md)

Run `npm test` before you send a change. The tests need no game files and no server.

## Third-party licenses and notices

- [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt) lists third-party copyrights, licenses, and modification notices for components used by this repository and the optional native WebAssembly client (FFmpeg, libxml2, PCRE, modified STLport, Emscripten runtime, zlib, and Three.js).
- [COPYING.LGPLv2.1](COPYING.LGPLv2.1) contains the full verbatim GNU Lesser General Public License v2.1 text applicable to FFmpeg.
- `node_modules/three/LICENSE` contains the Three.js MIT license (installed by `npm ci` and included in the Windows portable package).
- `runtime/LICENSE` contains the bundled Node.js license inside the Windows portable package.

# SWG web client

Play Star Wars Galaxies in a web browser with your own copy of the game. A small program on your computer, the gateway, reads your game files and talks to the game server. The browser draws the game.

There are two clients, started by the same gateway:

- **The original game client**, the C++ client compiled to WebAssembly so that it runs in a browser. Its source is in [native/](native/README.md).
- **The web client**, a new client in JavaScript, started by Cekis. It covers a small part of the game so far: signing in, walking around, talking to characters, items, chat and mail. Combat, quests and crafting are missing.

This is an early test version.

## What you need

- **Your own game folder**, the one your game starts from. No game files are included, and yours are only read.
- **[Node.js](https://nodejs.org/) 24 or newer.** The Windows package brings its own.
- **A browser.** The original client needs Chrome or Edge 133 or newer; Safari cannot run it and Firefox is untested. The web client needs WebGL 2.
- **A server** that lets you play with this client. It may run on your own computer or in your home network.

## Start

**Windows package:** download it from [Releases](https://github.com/Akilleez-QA/swg-web-client/releases), extract all of it to a folder you can write to, and run **Start Web Client.cmd**. Use **Stop Web Client.cmd** to stop. If Windows blocks the start file of `akilleez-hd-web-preview.2`, open a Command Prompt in that folder, run `runtime\node.exe server.js` and open the address it prints.

**From source,** on Windows, Mac or Linux: clone or download this repository, then in its folder:

```sh
npm ci --ignore-scripts
node server.js
```

Open the address it prints, normally `http://127.0.0.1:8787/`. Press Ctrl+C to stop.

**With the original client:** its built files belong in a folder named `native-app` next to `server.js`. The Windows start file finds that folder by itself. From source, start with:

```sh
node server.js --native-app native-app
```

No release contains the built files yet. Without them you get the web client.

## Play

1. Select **Choose client folder**, open your game folder and select **Use folder**. Wait for **Game files ready**.
2. Enter the server address and login port. With the original client you can leave both empty; it then uses the server in your game folder's `login.cfg`.
3. Enter your account name and password and select **Sign in**. The original client opens and signs you in, so you do this only once. The web client shows your characters instead; it works only with accounts that have no password.

The game folder can be any folder the original client can start from. No archive is required by name: the client uses the ones your game's own settings files list, and separate files in the folder too. The web client is stricter: it needs `sku0_client.toc` and the archives it names.

## HD packs (optional)

You can play without them. To get them, turn on **HD models and textures** in the game's graphics options. The client downloads 62 GB in the background, finishes some of the files from your own game files, and uses HD from the next start after everything is complete. It needs 90 GB of free disk space to begin and keeps 68 GB. HD also needs a lot of memory: with 16 GB, close other programs or choose a smaller picture. Your game folder is not changed. See [HD packs](docs/PLAYING.md#hd-packs).

Classic and HD each keep their own graphics and detail options; sound, keys and everything else are shared. If you used HD before this change, options that had Classic's own value (for example shadows off) go back to HD's once, and you can set them again.

The first browser client uses packs from its installer instead: stop the gateway and run **Install HD.cmd** or `npm run hd -- core` (53 GiB). It starts with the original artwork; [choose HD](docs/PLAYING.md#hd-packs) after the installation. If a pack is no longer online, the installer says so before it downloads anything.

## Guides

- [Playing and settings](docs/PLAYING.md): controls, servers, HD packs, settings and troubleshooting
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

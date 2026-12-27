# Build Classic for the browser

Run `npm run build:classic` in the repository root. The build compiles the C++ game, platform layer and WebGL renderer with Emscripten. It needs the source in this checkout and the toolchain below. It never opens a game installation or contacts a game server.

## Toolchain

Use a **case-sensitive Linux filesystem** with symlinks. The build uses GNU command-line tools. On Windows, use a Linux checkout inside WSL2. Choose paths without whitespace for both the checkout and the SDK. The build checks both paths before compiling.

- Node.js 24 or newer, npm and Bash.
- GNU make, coreutils, findutils, awk, diff, grep, sed, flock, curl, tar, gzip and xz.
- Python 3.10+ with the `clang.cindex` module and its matching libclang shared library. Run `python3 -c 'from clang.cindex import Index; Index.create()'` in the build shell to check the pairing.
- Emscripten SDK 7.0.5. With an [emsdk checkout](https://github.com/emscripten-core/emsdk) at `$HOME/emsdk`, install and activate it once.

```sh
export EMSDK="$HOME/emsdk"
"$EMSDK/emsdk" install 7.0.5
"$EMSDK/emsdk" activate 7.0.5
```

Set `EMSDK` to the same SDK directory in each new shell if installed elsewhere. From the repository root, run the following.

```sh
npm ci --ignore-scripts
npm run build:classic -- --check
npm run build:classic
npm run classic
```

`--check` validates the local tools and layout without downloading, compiling or launching anything. The build uses eight parallel jobs by default. Use `JOBS=4 npm run build:classic` on a smaller machine. Run `npm run classic` again to start a previously compiled client.

## What gets built

| Step | Source and output |
| --- | --- |
| Dependencies | [fetch-third-party.sh](third_party/fetch-third-party.sh) checks SHA-256 for miniaudio 0.11.23, PCRE 4.1, libxml2 2.6.7 and FFmpeg 8.1.4. Downloads stay in `third_party/dl/`. A warm cache can be reused offline. |
| Source | [freeze64.sh](freeze64.sh) overlays `platform/` and `patches/` onto `source/` and records the header set and compiler flags in `.src-trees/wasm64-*/`. The source links still refer to this checkout. Finish the build before changing branches. |
| Game and libraries | [build-all.sh](build-all.sh) builds STLport, the engine, game, UI, audio and movie libraries. It verifies the source records and runs [check-format64.sh](check-format64.sh) with the checked-in tools in `tools/wasm64-audit/` before selecting `build/current64`. |
| Renderer | [build-graphics-set.sh](build-graphics-set.sh) builds the terrain, graphics, particles, visibility and [WebGL shader translator](graphics/webgl/README.md) from the same frozen tree. Its checksums are in `build64/graphics/MANIFEST.sha256`. |
| Link | [app/build-app.sh](app/build-app.sh) builds the Memory64 loader and module with unresolved symbols treated as errors. The script checks excluded code and private paths. The build validates the loader and module before moving the pair into `native-app/` next to `server.js`. |

The expected output is **`native-app/SwgClient.mjs` and `native-app/SwgClient.wasm`**. Git ignores that folder. Keep the pair together. They contain program code. The gateway serves the game data separately from the folder you choose at runtime.

## Run and check

Open the printed address, choose your SWG installation on the start page, then sign in to a compatible server. See [Playing and settings](../docs/PLAYING.md) for game folders and [the native route](../docs/NATIVE.md) for startup and diagnostics. For an existing pair in another directory use `node server.js --native-app /path/to/app`.

`npm test` exercises the gateway and browser-side code without an SWG installation. The Classic build separately tests the WASM64 XML parser with short and multi-buffer documents. Its generated copy of `xmlIO.c` uses a typed input callback so the WebAssembly indirect call matches. The pinned download stays unchanged.

For independent renderer checks, run `native/graphics/webgl/tests/classic_vertex_test.sh` with a host C++14 compiler. If installed, `glslangValidator` checks the translated shaders too.

## If the build stops

| Symptom | Check |
| --- | --- |
| Unable to import `clang.cindex` or load libclang | Use matching Python bindings and library versions visible to `python3`. |
| Download or checksum error | Check the URL and pinned digest in the fetch script. A new build retries an absent or mismatched download. |
| A library reports `FAILED` | Read the per-file diagnostics in `native/build64/log/`. The format audit writes its results under `native/build64/format-gate/`. |
| Link or release check failed | Inspect `native/app/build64/app/link.log` and `release-strings.txt`. Keep the existing client pair together until a build succeeds. |
| JavaScript client opens instead | Stop the gateway and run `npm run classic` from the same checkout. The printed root URL opens the folder picker before `/native/`. |

## Platform replacements

| Desktop dependency | Classic browser implementation |
| --- | --- |
| Win32, DirectX and Winsock | `platform/wasm/`, WebGL 2 and the gateway’s UDP relay |
| Miles Sound System | miniaudio and a Web Audio worklet |
| Bink playback | FFmpeg with the Bink demuxer and audio/video decoders |
| dPVS | `platform/sdk-replacements/visibility/` for visibility and doorway traversal |
| Vivox, browser plug-ins, card game, LCD and head tracking | Compatibility code compiles the callers. These services and devices are unavailable in the browser. |

[HELD.md](HELD.md) records excluded SDKs, assets, development controls and alternate source variants. None are required by the Classic command. Keep proprietary SDKs, game archives, settings, local paths and build outputs out of commits.

## Credits

The miniaudio/WebAudio replacement for Miles (`replacement/clientAudio`, including `GameAudio.cpp`/`GameAudio.h` and
`heron-tools/`) and the FFmpeg Bink movie path build on Heron's work in SWG-Source/client-tools
(`feature/win32-audio`). Those files keep Heron's original headers and attribution.

`platform/sdk-replacements/visibility` adapts the doorway traversal, handle lifetime and cell membership of the scene code by Russ
Andrews in SWG-Source/client-tools (`feature/win32-release-candidate`, ba8a0ed3); each file names its source.

## Licences

`stlport/` keeps its licence (in `stlport/README`, "LEGALESE") and the original notices in every file. The third-party
releases fetched by `fetch-third-party.sh` keep their own licences, as do the open-source libraries under
`source/external/3rd` and `source/nextgen/**/third_party`. Files under `source/`, `patches/` and `replacement/` derived
from the SWG client source keep their original headers.

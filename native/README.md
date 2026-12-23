# native/: the wasm64 port of the SWG native client

This directory holds the **source** of the WebAssembly (Emscripten, Memory64) port of the native SWG client:
the Win32 emulation layer, the patched engine files, the replacement subsystems, and the build, gate and parity
tooling. The web client in the rest of this repository (`public/native/boot.mjs`, `lib/native-app.js`) loads the
`SwgClient.wasm` this produces.

**What is here.** The code, published whole with its original notices: `source/` holds the engine, game, HD Remaster
(`nextgen/`) and library source as the port builds it (the HD release cut with our layers on top), and `platform/`,
`patches/` and `replacement/` hold the port's own layers. Not here: game assets (your client supplies stock data,
the HD Remaster releases supply ours), proprietary third-party SDKs, binaries, files over 5 MB, and a few files
that wire in lab-only QA controls the owner has not ruled on. `HELD.md` lists every held file and excluded SDK.

The port is an **overlay**: `overlay.sh` builds a source tree from a base client source tree, then lays `platform/` and
`patches/` over it. The base defaults to `source/` here, so no other tree is needed to start.

**It does not build completely yet.** Some files the client needs are withheld (see `HELD.md` and "What stops the build"
below). The scripts check for them first and stop with one sentence that names the files and the reason.

## Layout

| Path | What it is |
|---|---|
| `platform/` | Our files: Win32 API emulation (`wasm/win32`), winsock over WebSocket relay (`wasm/winsock`), 16-bit wchar CRT (`wasm/wchar`), user file system (`wasm/userfs`), SSE/intrin shims (`wasm/include`), and Linux/wasm counterparts of engine platform files (`engine/`, `external/`, `game/`). |
| `source/` | The engine (`engine/`), game (`game/`), HD Remaster (`nextgen/`) and library (`external/ours`, open-source `external/3rd`) source of the frozen tree the build uses: the HD release cut with `platform/` and `patches/` already laid over it. |
| `patches/` | Whole-file replacements of upstream engine files, laid over the upstream tree; each is a compile fix that must not change native behaviour (original notices kept). |
| `replacement/` | Replacement subsystems: `clientAudio` (miniaudio/WebAudio in place of Miles), `clientGraphics` Bink movie path (FFmpeg), their tests and parity rigs, and the overlay script that lays them in. |
| `flags.sh` | Every compiler and linker flag, with the reason for each. Pinned into each freeze as `FLAGS.sh`. |
| `overlay.sh`, `freeze64.sh`, `build.sh`, `build-all.sh`, `build3rd.sh`, `build-visibility.sh`, `check.sh` | Overlay, freeze, per-library and whole-set builds. |
| `check-format64.sh`, `format64-*.txt` | The wasm64 printf/scanf gate and its reviewed allow-lists. |
| `run-row-checks.sh`, `tools/hd-parity/` | Parity rows and the parity ratchet (compile, config and divergence censuses). |
| `tools/wasm64-audit/` | Helpers the format gate runs. |
| `app/` | `build-app.sh` links `SwgClient`; `tests/` are the platform-layer unit tests and their runners; `harness*/` are the browser boot harnesses. |
| `stlport/` | STLport 4.5.3, ported to Clang/Emscripten (see `stlport/MODIFIED.txt`). The client's own STL, as in the native build. |
| `third_party/` | Build scripts only. `fetch-third-party.sh` downloads the pinned upstream releases (miniaudio, PCRE, libxml2, FFmpeg) and checks their sha256. |
| `localize-paths.sh` | Copies this tree with path placeholders filled in (see below). |

The build scripts look for the parity tooling under `logs/`; here it is under `tools/`, so link it once (`logs/` is
git-ignored):

```sh
mkdir -p logs && ln -s ../tools/hd-parity logs/hd-parity && ln -s ../tools/wasm64-audit logs/wasm64-audit
```

## Game data: your client, plus the HD Remaster releases

This repository is code only. It ships no game assets.

- **Stock client:** you supply your own SWG client installation. Nothing from it (`.tre`, `.toc`, `.iff`, textures,
  sounds) is ever committed here.
- **HD Remaster assets:** these come from this fork's GitHub release `akilleez-hd-web-preview.1`, not from the
  repository tree. The client downloads them itself: 62.1 GB, from which it makes 8 of the 35 packs on the player's
  computer; 67.9 GB on disk when finished, 90 GB free to begin. See [HD packs](../docs/PLAYING.md#hd-packs). No release
  contains the built client.

## Third-party SDKs and their replacements

The native client was built against vendor SDKs. The wasm64 build replaces them, and the target is zero proprietary
SDK dependencies. Open-source SDK content is used and published with its licence; proprietary SDK files are never
published.

| SDK (excluded) | What the wasm64 build uses instead |
|---|---|
| Miles Sound System (RAD) | `replacement/clientAudio` on miniaudio, rendered through a Web Audio worklet (Heron's work, see Credits) |
| Bink video (RAD) | FFmpeg (`third_party/build-ffmpeg8.sh`) behind the Bink API in `replacement/clientGraphics` |
| DirectX 9, Win32, ATL/MFC, DbgHelp (Microsoft) | `platform/` Win32 emulation and the WebGL renderer |
| STLport, libxml2, PCRE, zlib (open source) | Built from source: `stlport/`, and `third_party/fetch-third-party.sh` for the pinned releases |
| Vivox voice | Not available on native x64 either; the wrapper compiles, no voice service |
| EverQuest TCG launcher, Qt, Mozilla/Gecko | Not shipped with the native client |
| Maya, Oracle, Perforce, alienbrain | Tools and server only; not part of the client build |
| dPVS (visibility culling) | `platform/sdk-replacements/visibility`, our own code: view, doorways, and hiding behind buildings and terrain. Built on Russ Andrews' work, see Credits |
| Logitech LCD, TrackIR, VTune, DejaInsight | Unused at run time; their remaining headers are listed below |

### Still to be replaced

Measured by preprocessing every translation unit the wasm64 build compiles (`em++ -M`, 2,038 TUs, freeze
wasm64-20261221-124137): the proprietary SDK files the build still includes. Each is **to be replaced** by our own
clean header that declares only what the port uses, written from documented APIs (no vendor text). The lab tracks
this list as a census that must reach 0.

- `lcdui` (1): `lglcd.h`
- `lcdui_src` (34): `EZ_LCD.cpp`, `EZ_LCD_Defines.h`, `EZ_LCD.h`, `EZ_LCD_Page.cpp`, `EZ_LCD_Page.h`, `LCDAnimatedBitmap.cpp`, `LCDAnimatedBitmap.h`, `LCDBase.cpp` …
- `trackIR` (1): `NPClient.h`
- `vivox` (5): `VxcEvents.h`, `VxcExports.h`, `Vxc.h`, `VxcRequests.h`, `VxcResponses.h`

Also open: `libMozilla` (2 SOE wrapper headers, `libMozilla.h`, inside a Gecko SDK directory): licence to be classified.

## Prerequisites

- **emsdk 7.0.5**, activated (`./emsdk install 7.0.5 && ./emsdk activate 7.0.5`). `EMSDK` must point at it.
- The base source tree: `source/` here (default). Another client source tree with `engine/`, `external/` and `game/`
  can be named with `SWG_UPSTREAM_SRC`.
- bash, GNU coreutils, rsync, flock, python3 (3.10+), jq, node 20+ (tests and harnesses).
- The pinned third-party sources: `third_party/fetch-third-party.sh` (miniaudio, PCRE, libxml2, FFmpeg 8.1.4).
- For the format gate (`check-format64.sh`): the Python bindings of libclang (`python3 -c "import clang.cindex"`).

## Environment

Every path the scripts use is an environment variable:

| Variable | Meaning |
|---|---|
| `SWG_PORT_ROOT` | Required. This directory (the port root; build outputs go under it and are git-ignored). |
| `EMSDK` | Required. The emsdk root (default `$HOME/emsdk`). |
| `SWG_SRC_TREE` | The frozen tree to build from (`.src-trees/wasm64-<stamp>`, made by `freeze64.sh`). |
| `SWG_WASM64` | Must be `1` for `build-all.sh`, `build-movie-wasm64.sh`, `app/build-app.sh` and `third_party/build-ffmpeg8.sh`. |
| `SWG_UPSTREAM_SRC` | Optional. Another base tree for `overlay.sh` instead of `source/`. |
| `SWG_SOURCE_SRC` | Optional. An SWG Source tree's `src/`, for Linux platform files a different base lacks (`source/` has them). |
| `SWG_NEXTGEN_SRC`, `SWG_NEXTGEN` | Optional. A nextgen client source tree (`SWG_UPSTREAM=nextgen`) and its parent. |
| `TERRAIN_SET` or `GRAPHICS_STUB` | Required by `app/build-app.sh`: the folder with the graphics and terrain archives, or an archive that links a client that does not draw. |
| `SWG_LAB` | The lab root; read only by parity tools that compare against the native reference build. |

Shell and Python read these at run time. A few C++ tests and browser harnesses carry the same `${VAR}` text inside
string literals or `#include` lines; run `./localize-paths.sh <out-dir>` to get a copy with them filled in, and build
the tests from that copy.

## Build flow: freeze, build, gate

```sh
export SWG_PORT_ROOT=$PWD EMSDK=$HOME/emsdk
./third_party/fetch-third-party.sh            # pinned sources, checked against their sha256
SWG_WASM64=1 third_party/build-ffmpeg8.sh     # FFmpeg 8 for wasm64 -> third_party/prefix-ffmpeg8-w64 (movie playback)
./overlay.sh                                  # src -> .src-trees/tree-<stamp> (source/ + platform/ + patches/)
./freeze64.sh                                 # .src-trees/wasm64-<stamp>: layer files copied, FLAGS.sh pinned, FROZEN.sha256
SWG_WASM64=1 SWG_SRC_TREE=$PWD/.src-trees/wasm64-<stamp> ./build-all.sh
                                              # every archive from that one tree and one flags file; publishes
                                              # build/sets64/<stamp> only if all of it built and the gates passed
SWG_SRC_TREE=$PWD/.src-trees/wasm64-<stamp> graphics/webgl/build.sh graphics/webgl <out>
                                              # the WebGL renderer and shader translator archives
SWG_SRC_TREE=$PWD/.src-trees/wasm64-<stamp> ./build-visibility.sh <graphics set>/visibility/libswgvisibility.a
SWG_WASM64=1 TERRAIN_SET=<graphics set> app/build-app.sh
                                              # link SwgClient (.mjs + .wasm) from build/current64 and the graphics set
```

Every archive records the sources it was built from (`record-src.sh`); `verify-src.sh` refuses a set whose archives do not
match the tree. `build-movie-wasm64.sh` (run by `build-all.sh`) builds the movie decoder against the FFmpeg prefix above.

### What stops the build

Each of these stops with one sentence that names what is missing and why:

- `build-all.sh` stops before compiling if a library it builds needs a withheld source file: the files that carry
  undecided QA controls or trace switches (`HELD.md`), in `clientGame`, `clientUserInterface` and `swgClientUserInterface`.
- `graphics/webgl/build.sh` stops because six of the files it includes are withheld: they are derived from the original
  game's data or from compiled remaster shaders (`graphics/webgl/README.md`).
- `app/build-app.sh` stops without `TERRAIN_SET` or `GRAPHICS_STUB`: the graphics and terrain set (`clientGraphics`,
  `clientTerrain`, `sharedTerrain`, `clientTextureRenderer`, `clientParticle`) is not built by a published script yet.

Outside the lab, `run-row-checks.sh` and the parity ratchet say they are skipped: they compare against the native
reference build, which is not published. In the lab they run and block as before.

`build-all.sh` (wasm64) runs, before it publishes:

1. `check-format64.sh`: refuses any printf/scanf argument whose size or value differs between native x64 (LLP64) and
   wasm64 (LP64). `SWG_FORMAT_GATE=0` skips it and the set's BUILDINFO records that.
2. `run-row-checks.sh`: every parity row's check, against the archives about to be published.
3. The parity ratchet (`tools/hd-parity/ratchet.sh`): the open player-visible rows may not rise and a closed row may
   not reopen (`RATCHET_ACCEPT='<reason>'` accepts a reviewed rise). It blocks publishing by default
   (`SWG_PARITY_GATE=1`); outside the lab, where its native comparison is not available, it is reported as skipped.

## Parity censuses

The ratchet merges three generated censuses, each `run.sh` under `tools/hd-parity/`:

- `compile/`: translation units and link symbols the native build has and the wasm build lacks.
- `config/`: every config key the native client reads, and whether the port honours, ignores or stubs it.
- `divergence/`: every `PLATFORM_WASM` branch and stub in the port, with its owner and severity.

`tools/hd-parity/fixtures/test.sh` exercises the ratchet on fixed inputs and needs nothing outside this directory.
The census outputs and history are not in the repository; the first ratchet run on your machine sets the baseline.

## What is not here

Build outputs (`.a`, `.o`, `.wasm`, `build*/`, sets), run logs and screenshots, the lab's notes and board, any game
asset or stock client file, configs and server addresses, and the private reference trees some parity rows compare
against. `.gitignore` keeps local build outputs out.

## Updating this directory

The lab syncs it with a script that copies an allow-listed set of source paths from a frozen tree, scrubs private
paths, refuses on any private path, credential, binary or file over 5 MB, rebases onto `main` and commits naming the
freeze, and holds SOE-derived files (regenerating `HELD.md`). Commit messages say which freeze each sync came from. Edits made here directly are overwritten by the next
sync unless they are made in the lab as well; the files listed as fork-owned in the sync script (this README,
`.gitignore`, `localize-paths.sh`, `third_party/fetch-third-party.sh`, `stlport/MODIFIED.txt`) are never overwritten.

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

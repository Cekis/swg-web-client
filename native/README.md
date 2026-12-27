# Build Classic for the browser

[Toolchain](#toolchain) · [First build](#first-build) · [Run](#run-and-check) · [Rebuilds](#rebuilds) · [Troubleshooting](#if-the-build-stops)

Build the C++ client and WebGL renderer on **Linux or WSL2**. The output is threaded WebAssembly with Memory64. You need game files only to play.

## Toolchain

Use Bash on a case-sensitive Linux filesystem that supports symbolic links. Keep whitespace out of the paths to the checkout and SDK.

> [!TIP]
> On Windows, run the commands inside WSL2. Keep the checkout and SDK in your Linux home directory.

### Install once

Install Git, curl, GNU build tools and **Python 3.10+** with matching libclang and `clang.cindex` bindings. On Ubuntu, use the system packages.

```bash
sudo apt update
sudo apt install build-essential ca-certificates curl git python3 python3-clang libclang-dev \
  coreutils diffutils findutils gawk grep gzip sed tar util-linux xz-utils
```

The build requires **Emscripten 7.0.5**. Its Linux SDK includes Node.js 24+ and npm.

```bash
git clone --depth 1 https://github.com/emscripten-core/emsdk.git "$HOME/emsdk"
"$HOME/emsdk/emsdk" install 7.0.5
"$HOME/emsdk/emsdk" activate 7.0.5
```

### Set up each new shell

Adjust the first line for your SDK. The second puts its Node, npm and LLVM tools first on your path.

```bash
source "$HOME/emsdk/emsdk_env.sh"
export PATH="$(dirname "$EMSDK_NODE"):$EMSDK/upstream/bin:$PATH"
node --version
npm --version
emcc --version
command -v llvm-nm
python3 -c 'from clang.cindex import Index; Index.create()'
```

Check for Node 24 or newer, Emscripten 7.0.5 and an `llvm-nm` path under the SDK. The Python command should finish silently.

## First build

### 1. Open the checkout

Open the folder containing `server.js` and `package.json`. If you need a checkout, clone the repository.

```bash
git clone https://github.com/Cekis/swg-web-client.git "$HOME/swg-web-client"
cd "$HOME/swg-web-client"
```

Run the remaining commands from the repository root.

### 2. Check the setup

Install the gateway dependencies. Keep the separate `--` so npm passes `--check` to the build script.

```bash
npm ci --ignore-scripts
npm run build:classic -- --check
```

By default, expect `Classic build tools ready. Using 8 jobs.` The check covers tools, selected sources and output paths without downloading native libraries or compiling. [Resolve any errors](#if-the-build-stops) before continuing.

### 3. Compile the client

```bash
npm run build:classic
```

The first build downloads four native dependencies. Set `JOBS` to limit parallel compilation, for example `JOBS=4 npm run build:classic`.

**Wait for two SHA-256 checksums and `Built native-app.`** The earlier `PUBLISHED` line covers only the libraries. Keep both output files together.

- `native-app/SwgClient.mjs` loads the client.
- `native-app/SwgClient.wasm` contains the compiled program.

## Run and check

Start the gateway and leave the terminal open.

```bash
npm run classic
```

If the build is outside `native-app/`, use `node server.js --native-app "/path/to/app"` instead.

The terminal prints two links. Open **SWG Web Client** in Chrome or Edge, usually at `http://127.0.0.1:8787/`. [Choose your game folder](../docs/PLAYING.md#game-files) and [sign in](../docs/PLAYING.md#server-and-sign-in). The **Native client** link skips setup and uses the current selection.

Run `npm test` for repository checks. The build itself [tests the Memory64 XML parser](third_party/check-libxml2-wasm64.sh). Both checks work without game files or a running gateway.

## Rebuilds

| What changed | What to run |
| --- | --- |
| Game folder, server or settings | Reuse the build. Run `npm run classic` if the gateway has stopped. |
| C++, headers, renderer or linked JavaScript | Run `npm run build:classic`. It reuses verified downloads and rebuilds the client libraries. |

To test [shader translation](graphics/webgl/README.md) separately, run `bash native/graphics/webgl/tests/classic_vertex_test.sh` with a host C++14 compiler. Installing `glslangValidator` adds GLSL checks.

### Find which copy of a source file compiles

For matching paths, the [overlay script](overlay.sh) prefers `native/patches/`, then `native/platform/`, then `native/source/`.

After a build, follow the `native/src/` link for [Transform.cpp](patches/engine/shared/library/sharedMath/src/shared/Transform.cpp).

```bash
readlink -f native/src/engine/shared/library/sharedMath/src/shared/Transform.cpp
```

Edit the file this command identifies under `native/patches/`. The base copy in `native/source/` has no effect while the patch exists.

### Compile just the WebGL renderer while editing it

After a successful build, [compile the renderer archives](graphics/webgl/README.md#compile-the-wasm64-archives) with the same headers and flags. Expect two `OK` lines for the archives in `native/build64/renderer-check/`. The playable files stay untouched. Rebuild Classic to test in the browser.

## What gets built

To reproduce a build, start from a fresh checkout of the same commit. The [Classic command](build-classic.mjs) clears inherited `SWG_*` settings. Paths below are relative to `native/`.

1. The [download script](third_party/fetch-third-party.sh) verifies SHA-256 digests in `third_party/dl/` for miniaudio 0.11.23, PCRE 4.1, libxml2 2.6.7 and FFmpeg 8.1.4.
2. The [source snapshot](freeze64.sh) copies patches, platform files, STLport headers and flags into `.src-trees/wasm64-*/`. Base files stay linked to the checkout, so wait for the build to finish before editing them.
3. The [library build](build-all.sh) checks source records and [64-bit formats](check-format64.sh). Inspect `build/current64/BUILDINFO` for the result. The library and [graphics](build-graphics-set.sh) checksums are in `build/current64/MANIFEST.sha256` and `build64/graphics/MANIFEST.sha256`.
4. The [linker](app/build-app.sh) rejects unresolved symbols. The [build script](build-classic.sh) checks the loader syntax and validates the shared Memory64 module in a staging directory before replacing the output files.

## If the build stops

Look for the first error. Other libraries can keep compiling after one fails, and `native-app/` may still contain files from a previous build.

### Setup and source files

| Message or symptom | What to try |
| --- | --- |
| Wrong SDK or Node version | Repeat [the shell setup](#set-up-each-new-shell). Check `command -v emcc` and `command -v node`. |
| Python or libclang error | Check `command -v python3`. Leave any virtual environment that hides the system bindings. |
| `incomplete checkout` | Restore the named source file. |
| `JOBS must be a positive integer` | Run `unset JOBS` to restore the default of eight. |
| `unexpected output` | Check that `native-app/` is a real directory and its output files are regular files. The build refuses symlinks. |
| `another Classic build is running here` | Wait for the other build in this checkout to finish. |
| `freeze refused` | Move the listed `.orig`, `.rej` or `*~` files outside `native/platform/` and `native/patches/`. |

### Retry a failed download or extraction

For `sha256 mismatch`, check the URL and hash in the [fetch script](third_party/fetch-third-party.sh). The next build downloads the file again. To retry PCRE alone, wait for the build to stop and run this command.

```bash
bash native/third_party/fetch-third-party.sh pcre
```

`ok pcre (pcre-4.1.tar.gz)` confirms the archive hash. The script skips existing extraction directories, even incomplete ones. If unpacking stopped early, move `native/third_party/pcre-4.1/` aside and repeat the command. Keep the verified archive in `native/third_party/dl/`.

### Compiler and linker logs

| Failure | Where to look |
| --- | --- |
| Library marked `FAILED` | Find the library’s `FAILED` file under `native/build64/log/`. Read the `.err` file for the listed source in the same directory. |
| Graphics compilation | Look under `native/build64/graphics/obj/` for the failing library and its `.err` files. |
| libxml2 | Read `configure.log` or `make.log` in `native/build64/gen/libxml2/`. |
| `format gate failed` | Start with `native/build64/format-gate/scan.out`. For libclang errors, check `long64/hits.txt.errors` or `npos32-ast/hits.txt.errors` there. |
| Linking or release checks | Read `link.log` or `release-strings.txt` in `native/app/build64/app/`. |

If the build finished but the game won’t start, see [launch troubleshooting](../docs/NATIVE.md#troubleshooting).

## Platform replacements

Classic uses WebGL 2, a UDP relay, miniaudio with Web Audio, FFmpeg for Bink movies and its own visibility code. See [excluded dependencies](HELD.md).

## Credits

The [audio replacement](replacement/clientAudio/) and FFmpeg playback build on Heron’s work in SWG-Source/client-tools (`feature/win32-audio`). The [visibility code](platform/sdk-replacements/visibility/) adapts Russ Andrews’ scene traversal from the same project (`feature/win32-release-candidate`, `ba8a0ed3`).

## Licences

See the [third-party notices](../THIRD-PARTY-NOTICES.txt) and the [STLport licence](stlport/README). Keep the original headers and notices in derived source files.

---

[← Web client](../README.md) · [Contents](../docs/README.md) · [Play →](../docs/PLAYING.md)

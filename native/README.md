<div align="center">
<a href="../docs/README.md"><picture>
  <source media="(max-width: 650px)" srcset="../docs/assets/field-guide-compact.svg">
  <img src="../docs/assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../docs/assets/sandcrawler.webp" width="100%" alt="A weathered sandcrawler, from the mesh of its rear tracks to the plates on its bow.">
</div>

[Field guide](../docs/README.md)  /  Getting started

# Build Classic for the browser

**Build Classic on Linux or WSL2.** The C++ client and WebGL renderer compile to threaded WebAssembly with Memory64. You’ll need game files only when you play.

**Already built it?** Run `npm run classic` from the checkout root.

[Toolchain](#toolchain) · [First build](#first-build) · [Run](#run-and-check) · [Rebuilds](#rebuilds) · [Troubleshooting](#if-the-build-stops)

## Toolchain

Use **Bash** and a case-sensitive Linux filesystem with symlink support. Keep whitespace out of the checkout and SDK paths.

> [!TIP]
> **On Windows**, run all build commands inside WSL2. Put the checkout and SDK in your Linux home directory, off the mounted Windows drive.

### Install once

Install Git, curl, GNU build tools and **Python 3.10+** with matching libclang and `clang.cindex` bindings. On Ubuntu, use the system packages.

```bash
sudo apt update
sudo apt install build-essential ca-certificates curl git python3 python3-clang libclang-dev \
  coreutils diffutils findutils gawk grep gzip sed tar util-linux xz-utils
```

Install exactly **Emscripten 7.0.5**. The Linux SDK includes **Node.js 24+** and npm.

```bash
git clone --depth 1 https://github.com/emscripten-core/emsdk.git "$HOME/emsdk"
"$HOME/emsdk/emsdk" install 7.0.5
"$HOME/emsdk/emsdk" activate 7.0.5
```

### Set up each new shell

Adjust the first line for your SDK. The second selects its Node, npm and LLVM tools.

```bash
source "$HOME/emsdk/emsdk_env.sh"
export PATH="$(dirname "$EMSDK_NODE"):$EMSDK/upstream/bin:$PATH"
node --version
npm --version
emcc --version
command -v llvm-nm
python3 -c 'from clang.cindex import Index; Index.create()'
```

Check for Node 24 or newer, Emscripten 7.0.5 and an `llvm-nm` path under the SDK. Python should exit silently.

## First build

### 1. Open the checkout

Have a checkout? Skip this block and open the directory containing `server.js` and `package.json`.

```bash
git clone https://github.com/Cekis/swg-web-client.git "$HOME/swg-web-client"
cd "$HOME/swg-web-client"
```

Run the remaining commands from this directory.

### 2. Check the setup

Install the gateway dependencies. Keep the separate `--` so npm passes `--check` to the build script.

```bash
npm ci --ignore-scripts
npm run build:classic -- --check
```

By default you’ll see `Classic build tools ready. Using 8 jobs.` The check covers tools, selected sources and output paths without downloading native libraries or compiling. [Fix any errors](#if-the-build-stops) before continuing.

### 3. Compile the client

```bash
npm run build:classic
```

The first build downloads four native dependencies. To limit parallel work, set `JOBS` on the build itself. For four jobs, use `JOBS=4 npm run build:classic`.

**Wait for two SHA-256 checksums and `Built native-app.`** The earlier `PUBLISHED` line covers only the libraries. Keep these files together.

- `native-app/SwgClient.mjs` loads the client.
- `native-app/SwgClient.wasm` contains the compiled program.

## Run and check

Start the gateway and leave the terminal open.

```bash
npm run classic
```

Open the printed address in Chrome or Edge and follow [Playing and settings](../docs/PLAYING.md). For a pair stored elsewhere, use `node server.js --native-app "/path/to/app"`.

Run `npm test` for repository checks. The build separately [tests the Memory64 XML parser](third_party/check-libxml2-wasm64.sh). Neither needs game files or a running gateway.

<picture>
  <source media="(max-width: 650px)" srcset="../docs/assets/build-pair-compact.svg">
  <img src="../docs/assets/build-pair.svg" alt="Keep SwgClient.mjs and SwgClient.wasm together. Reuse the pair when switching folders, servers or settings. Rebuild both after editing C++, headers, the renderer or linked JavaScript.">
</picture>

## Rebuilds

- **To play again**, run `npm run classic`. Keep the pair when switching folders, servers or settings.
- **After editing C++, headers, the renderer or linked JavaScript**, run `npm run build:classic`. It reuses verified downloads and rebuilds the client libraries.
- **To check [shader translation](graphics/webgl/README.md)**, run `bash native/graphics/webgl/tests/classic_vertex_test.sh` with a host C++14 compiler. Installing `glslangValidator` adds GLSL checks.

<details>
<summary><strong>Find which copy of a source file compiles</strong></summary>

For matching paths, the [overlay script](overlay.sh) gives `native/patches/` first priority, followed by `native/platform/` and `native/source/`. After a build, trace [Transform.cpp](patches/engine/shared/library/sharedMath/src/shared/Transform.cpp) through the generated `native/src/` link.

```bash
readlink -f native/src/engine/shared/library/sharedMath/src/shared/Transform.cpp
```

Edit the copy under `native/patches/` that this command identifies. Changes to the base copy under `native/source/` have no effect here.

</details>

<details>
<summary><strong>Compile just the WebGL renderer while editing it</strong></summary>

After a successful build, [compile the renderer archives](graphics/webgl/README.md#compile-the-wasm64-archives) with the same headers and flags. Expect two `OK` lines under `native/build64/renderer-check/`. The playable pair stays untouched. Rebuild Classic to test changes in the browser.

</details>

## What gets built

The [Classic command](build-classic.mjs) clears inherited `SWG_*` settings. To reproduce a build, use a fresh checkout of the same commit. Paths below are relative to `native/`.

1. The [download script](third_party/fetch-third-party.sh) checks the SHA-256 digests of miniaudio 0.11.23, PCRE 4.1, libxml2 2.6.7 and FFmpeg 8.1.4 in `third_party/dl/`.
2. The [source snapshot](freeze64.sh) saves patches, platform files, STLport headers and flags in `.src-trees/wasm64-*/`. Base files stay linked to the checkout. Leave those files alone until the build finishes.
3. The [library build](build-all.sh) checks source records and [64-bit formats](check-format64.sh). Read `build/current64/BUILDINFO` for the result. Library and [graphics](build-graphics-set.sh) checksums live in `build/current64/MANIFEST.sha256` and `build64/graphics/MANIFEST.sha256`.
4. The [linker](app/build-app.sh) rejects unresolved symbols. The [build script](build-classic.sh) checks the loader syntax and validates the shared Memory64 module in a staging directory before replacing the output files.

## If the build stops

**Find the first error.** Other libraries may keep compiling after a failure. A previous build can still be present in `native-app/`.

### Setup and source files

| Message or symptom | What to try |
| --- | --- |
| Wrong SDK or Node version | Repeat [the shell setup](#set-up-each-new-shell). Check `command -v emcc` and `command -v node`. |
| Python or libclang error | Check `command -v python3`. Leave any virtual environment that hides the system bindings. |
| `incomplete checkout` | Restore the named source file before retrying. |
| `JOBS must be a positive integer` | Run `unset JOBS` to restore the default of eight. |
| `unexpected output` | Use a real `native-app/` directory and regular output files. The build refuses symlinks. |
| `another Classic build is running here` | Let the build in this checkout finish. |
| `freeze refused` | Move the listed backup files outside `native/platform/` and `native/patches/`. |

<details>
<summary><strong>Retry a failed download or extraction</strong></summary>

For `sha256 mismatch`, check the URL and hash in the [fetch script](third_party/fetch-third-party.sh). The next build retries bad downloads. To retry only PCRE, wait for the build to stop and run this command.

```bash
bash native/third_party/fetch-third-party.sh pcre
```

`ok pcre (pcre-4.1.tar.gz)` confirms the archive hash. The script skips existing extraction directories, even incomplete ones. If unpacking stopped early, move `native/third_party/pcre-4.1/` aside and repeat the command. Keep the verified archive in `native/third_party/dl/`.

</details>

### Compiler and linker logs

- **A library reports `FAILED`.** Find the library’s `FAILED` file under `native/build64/log/` and read the matching `.err` file beside it. For graphics, start in `native/build64/graphics/obj/`.
- **libxml2 stops.** Read `configure.log` or `make.log` in `native/build64/gen/libxml2/`.
- **`format gate failed`** — start with `native/build64/format-gate/scan.out`. For libclang parse errors, check `long64/hits.txt.errors` or `npos32-ast/hits.txt.errors` in that directory.
- **Link or release failure.** Read `link.log` or `release-strings.txt` in `native/app/build64/app/`.

**Built the pair but can’t play?** See [launch troubleshooting](../docs/NATIVE.md#troubleshooting).

## Platform replacements

Classic uses WebGL 2, a UDP relay, miniaudio with Web Audio, FFmpeg for Bink movies and its own visibility code. See [excluded dependencies](HELD.md).

## Credits

The [audio replacement](replacement/clientAudio/) and FFmpeg playback build on Heron's work in SWG-Source/client-tools (`feature/win32-audio`). The [visibility code](platform/sdk-replacements/visibility/) adapts Russ Andrews' scene traversal in that project (`feature/win32-release-candidate`, `ba8a0ed3`).

## Licences

See the [third-party notices](../THIRD-PARTY-NOTICES.txt) and the [STLport licence](stlport/README). Keep the original headers and notices in derived source files.

---

[← Web client](../README.md)  ·  [Contents](../docs/README.md)  ·  [Play →](../docs/PLAYING.md)

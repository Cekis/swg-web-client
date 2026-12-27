<div align="center">
<a href="../docs/README.md"><picture>
  <source media="(max-width: 650px)" srcset="../docs/assets/field-guide-compact.svg">
  <img src="../docs/assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../docs/assets/sandcrawler.webp" width="100%" alt="A weathered sandcrawler, from the mesh of its rear tracks to the plates on its bow.">
</div>

[Field guide](../docs/README.md)  /  Getting started

# Build Classic for the browser

Compile the C++ client and WebGL renderer to threaded WebAssembly with Memory64. You’ll need game files only when you play.

[Toolchain](#toolchain) · [First build](#first-build) · [Run](#run-and-check) · [Rebuilds](#rebuilds) · [Troubleshooting](#if-the-build-stops)

## Toolchain

Use **Bash on Linux** and a case-sensitive filesystem with symlink support. Keep whitespace out of the checkout and SDK paths.

> [!TIP]
> **On Windows**, clone and build inside WSL2. Keep the checkout and SDK in your Linux home directory, off the mounted Windows drive.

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

Adjust the first line for your SDK location. The second selects its Node, npm and LLVM tools.

```bash
source "$HOME/emsdk/emsdk_env.sh"
export PATH="$(dirname "$EMSDK_NODE"):$EMSDK/upstream/bin:$PATH"
node --version
emcc --version
python3 -c 'from clang.cindex import Index; Index.create()'
```

Expect Node 24 or newer and Emscripten 7.0.5. The Python check succeeds silently.

## First build

**Already have a checkout?** Open its root directory, alongside `server.js`, and skip this first block.

```bash
git clone https://github.com/Cekis/swg-web-client.git "$HOME/swg-web-client"
cd "$HOME/swg-web-client"
```

**Check the setup before compiling.** Install the gateway dependencies, then check your tools, source files and output paths.

```bash
npm ci --ignore-scripts
npm run build:classic -- --check
```

Look for `Classic build tools ready. Using 8 jobs.` The number changes if you set `JOBS`. If the check stops, [fix the first error](#if-the-build-stops) before continuing.

**Build the client.** The first build downloads the native dependencies. For four jobs, use `JOBS=4 npm run build:classic` in place of the command below.

```bash
npm run build:classic
```

When the build finishes, look for two SHA-256 checksums. **Keep the files together.**

- `native-app/SwgClient.mjs` loads the client.
- `native-app/SwgClient.wasm` contains the compiled program.

## Run and check

Start the gateway from the repository root and leave it running.

```bash
npm run classic
```

Open the printed address and follow [Playing and settings](../docs/PLAYING.md). For a build stored elsewhere, use `node server.js --native-app /path/to/app`.

Run `npm test` for repository checks. The build separately [tests the Memory64 XML parser](third_party/check-libxml2-wasm64.sh). Both work without game data.

<picture>
  <source media="(max-width: 650px)" srcset="../docs/assets/build-pair-compact.svg">
  <img src="../docs/assets/build-pair.svg" alt="Keep SwgClient.mjs and SwgClient.wasm together. Reuse the pair when switching folders, servers or settings. Rebuild both after editing C++, headers, the renderer or linked JavaScript.">
</picture>

## Rebuilds

- **To play again**, run `npm run classic`. You can change folders, servers or settings without rebuilding.
- **To rebuild the client**, run `npm run build:classic` after editing C++, headers, the renderer or JavaScript linked into the client. It reuses verified downloads and rebuilds the libraries.
- **To check shader translation**, run `native/graphics/webgl/tests/classic_vertex_test.sh` with a host C++14 compiler. Installing `glslangValidator` adds GLSL checks.

<details>
<summary><strong>Compile just the WebGL renderer while editing it</strong></summary>

After a successful build, reuse its headers and flags to compile the [WebGL renderer](graphics/webgl/README.md). This writes test archives under `native/build64/renderer-check/` and leaves the playable pair untouched.

```bash
(
  export SWG_PORT_ROOT="$PWD/native"
  SWG_SRC_TREE=$(awk '/ frozen: / {print $1}' native/build64/classic-freeze.log)
  export SWG_SRC_TREE
  native/graphics/webgl/build.sh native/graphics/webgl native/build64/renderer-check
)
```

Run the full build before trying changes in the browser.

</details>

## What gets built

To reproduce a build, start with a fresh checkout of the same commit. The [Classic command](build-classic.mjs) clears inherited `SWG_*` settings. Paths below are relative to `native/`.

1. The [download script](third_party/fetch-third-party.sh) verifies SHA-256 digests for miniaudio 0.11.23, PCRE 4.1, libxml2 2.6.7 and FFmpeg 8.1.4 in `third_party/dl/`.
2. The [source snapshot](freeze64.sh) stores patches, platform files, STLport headers and flags in `.src-trees/wasm64-*/`. Base files stay linked to the checkout, so keep the same branch throughout the build.
3. The [library build](build-all.sh) verifies source records and [64-bit formats](check-format64.sh). See `build/current64/BUILDINFO` for results. Library and [graphics](build-graphics-set.sh) checksums live in `build/current64/MANIFEST.sha256` and `build64/graphics/MANIFEST.sha256`.
4. The [linker](app/build-app.sh) rejects unresolved symbols. The [build script](build-classic.sh) validates the loader and shared Memory64 module before replacing the output pair.

## If the build stops

| Symptom | First check |
| --- | --- |
| Wrong SDK or Node version | Repeat [the shell setup](#set-up-each-new-shell). Check `command -v emcc` and `command -v node`. |
| Python or libclang error | Repeat the Python check with the `python3` npm uses. A virtual environment can hide the system bindings. |
| `another Classic build is running here` | Let the build in this checkout finish. |
| `sha256 mismatch` | A download failed verification. Check the URL in the [fetch script](third_party/fetch-third-party.sh) and retry. |
| `FAILED` or `format gate failed` | Look for the first error in `native/build64/log/`, `native/build64/graphics/obj/` or `native/build64/format-gate/`. |
| Link or release failure | Read `link.log` and `release-strings.txt` in `native/app/build64/app/`. |
| `unexpected output` | Use a real `native-app/` directory and regular files. The build rejects symlinks. |

## Platform replacements

Classic uses WebGL 2, a UDP relay, miniaudio with Web Audio, FFmpeg for Bink movies and its own visibility code. See [excluded dependencies](HELD.md).

## Credits

The [audio replacement](replacement/clientAudio/) and FFmpeg playback build on Heron's work in SWG-Source/client-tools (`feature/win32-audio`). The [visibility code](platform/sdk-replacements/visibility/) adapts Russ Andrews' scene traversal in that project (`feature/win32-release-candidate`, `ba8a0ed3`).

## Licences

See the [third-party notices](../THIRD-PARTY-NOTICES.txt) and the [STLport licence](stlport/README). Keep the original headers and notices in derived source files.

---

[← Web client](../README.md)  ·  [Contents](../docs/README.md)  ·  [Play →](../docs/PLAYING.md)

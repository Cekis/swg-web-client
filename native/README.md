# Build Classic for the browser

Compile the C++ client and WebGL renderer to threaded WebAssembly with Memory64. You only need a game installation when you play.

[Toolchain](#toolchain) · [First build](#first-build) · [Rebuilds](#rebuilds) · [Troubleshooting](#if-the-build-stops)

## Toolchain

Use **Bash on Linux** and a case-sensitive filesystem that supports symlinks. Avoid whitespace in the checkout and SDK paths. On Windows, clone and build inside **WSL2**. Keep both directories in your Linux home directory, off the mounted Windows drive.

### Install once

Install Git, curl, GNU build tools and **Python 3.10+** with matching libclang and `clang.cindex` bindings. On Ubuntu, install the host tools first.

```bash
sudo apt update
sudo apt install build-essential ca-certificates curl git python3 python3-clang libclang-dev \
  coreutils diffutils findutils gawk grep gzip sed tar util-linux xz-utils
```

Install exactly **Emscripten 7.0.5**. Its Linux SDK includes **Node.js 24+** and npm.

```bash
git clone --depth 1 https://github.com/emscripten-core/emsdk.git "$HOME/emsdk"
"$HOME/emsdk/emsdk" install 7.0.5
"$HOME/emsdk/emsdk" activate 7.0.5
```

### Set up each new shell

Adjust the first line if your SDK lives elsewhere. The second line selects the SDK's Node, npm and LLVM tools.

```bash
source "$HOME/emsdk/emsdk_env.sh"
export PATH="$(dirname "$EMSDK_NODE"):$EMSDK/upstream/bin:$PATH"
node --version
emcc --version
python3 -c 'from clang.cindex import Index; Index.create()'
```

Check for Node 24 or newer and Emscripten 7.0.5. The Python check succeeds silently.

## First build

Clone once. Run the npm commands from the **repository root**, alongside `server.js`. The first build downloads dependencies.

```bash
git clone https://github.com/Cekis/swg-web-client.git "$HOME/swg-web-client"
cd "$HOME/swg-web-client"
npm ci --ignore-scripts
npm run build:classic -- --check
npm run build:classic
```

`--check` validates local tools, selected source files and output paths without compiling. Expect `Classic build tools ready. Using 8 jobs.` On a smaller machine, replace the last command with `JOBS=4 npm run build:classic`.

A successful build prints a SHA-256 checksum for each output. Keep these two files together.

- `native-app/SwgClient.mjs` loads the client.
- `native-app/SwgClient.wasm` contains the compiled program.

## Run and check

Start the gateway from the repository root.

```bash
npm run classic
```

Open the printed address and follow [Playing and settings](../docs/PLAYING.md). For a pair stored elsewhere, use `node server.js --native-app /path/to/app`.

Run `npm test` for the repository tests. The build separately [tests the Memory64 XML parser](third_party/check-libxml2-wasm64.sh). Neither requires game data.

## Rebuilds

- **To play again**, run `npm run classic`. Changing folders, servers or settings needs no rebuild.
- **After changing C++, headers, the renderer or native JavaScript**, run `npm run build:classic`. It reuses verified downloads and rebuilds the libraries.
- **To check shader translation**, run `native/graphics/webgl/tests/classic_vertex_test.sh` with a host C++14 compiler. It also checks the GLSL if `glslangValidator` is installed.

<details>
<summary>Compile just the WebGL renderer while editing it</summary>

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

To reproduce a build, use a fresh checkout of the same Git commit. The [Classic command](build-classic.mjs) clears inherited `SWG_*` settings. These intermediate paths are relative to `native/`.

1. The [download script](third_party/fetch-third-party.sh) verifies SHA-256 digests for miniaudio 0.11.23, PCRE 4.1, libxml2 2.6.7 and FFmpeg 8.1.4 in `third_party/dl/`.
2. The [source snapshot](freeze64.sh) keeps patches, platform files, STLport headers and flags in `.src-trees/wasm64-*/`. Base files stay linked to the checkout, so avoid switching branches during a build.
3. The [library build](build-all.sh) verifies source records and [64-bit formats](check-format64.sh). Check `build/current64/BUILDINFO`. Library and [graphics](build-graphics-set.sh) checksums are in `build/current64/MANIFEST.sha256` and `build64/graphics/MANIFEST.sha256`.
4. The [linker](app/build-app.sh) rejects unresolved symbols. The [build script](build-classic.sh) validates the loader and shared Memory64 module before replacing the output pair.

## If the build stops

- **Wrong SDK or Node version** — repeat [the shell setup](#set-up-each-new-shell). Check `command -v emcc` and `command -v node`.
- **Python or libclang error** — run the Python check above with the same `python3` used by npm. A virtual environment can hide the system bindings.
- **`another Classic build is running here`** means the checkout is busy. Let that build finish.
- **`sha256 mismatch`** means a download failed verification. Check the URL in the [fetch script](third_party/fetch-third-party.sh) and rerun the build.
- **`FAILED` or `format gate failed`** — check `native/build64/log/`, `native/build64/graphics/obj/` or `native/build64/format-gate/` for the first error.
- **Link or release failure** — read `link.log` and `release-strings.txt` in `native/app/build64/app/`.
- **`unexpected output`** means the destination needs attention. Use a real `native-app/` directory and regular files. The build rejects symlinks.

## Platform replacements

Classic uses WebGL 2, a UDP relay, miniaudio with Web Audio, FFmpeg for Bink movies and its own visibility code. See [excluded dependencies](HELD.md).

## Credits

The [audio replacement](replacement/clientAudio/) and FFmpeg playback build on Heron's work in SWG-Source/client-tools (`feature/win32-audio`). The [visibility code](platform/sdk-replacements/visibility/) adapts Russ Andrews' scene traversal in that project (`feature/win32-release-candidate`, `ba8a0ed3`).

## Licences

See the [third-party notices](../THIRD-PARTY-NOTICES.txt) and the [STLport licence](stlport/README). Keep the original headers and notices in derived source files.

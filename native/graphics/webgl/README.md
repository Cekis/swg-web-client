# Classic WebGL renderer and shader translator

Use the [host test](#test-vertex-translation) to isolate vertex translation and cache errors. The [wasm64 build](#compile-the-wasm64-archives) checks the renderer and program linker against the game’s headers and compiler flags.

Run both checks from the repository root.

## Test vertex translation

The test needs Bash and a compiler that accepts `-std=gnu++14`. Set `CXX` to override `c++`. It runs without game files, a GPU or the Emscripten SDK.

```bash
bash native/graphics/webgl/tests/classic_vertex_test.sh
```

The test translates assembly and HLSL into GLSL and checks that an empty program returns an error. Translating the assembly twice must read its include file once and produce identical bytes.

If installed, `glslangValidator` checks both generated shaders. A successful run ends with **Classic vertex translation passed**.

### What to check when a draw disappears

1. Find `VERTEX PROGRAM NOT UNDERSTOOD` in the log. Save the fingerprint, byte count and parse error. The [vertex translator](translator/Vertex.cpp#L119-L130) caches failures and logs each one only once.
2. Check the startup log even if the draw disappeared later. On the first vertex shader, a [background worker](draw/Ahead.inc) begins translating selected assembly and HLSL programs from the player’s files.
3. Compare the failing program’s instructions and includes with the test cases. The host test uses synthetic inputs and never loads the player’s material.

[Test script](tests/classic_vertex_test.sh) · [Test cases](tests/classic_vertex_test.cpp) · [Vertex translator](translator/Vertex.cpp) · [Material passes](draw/Shaders.inc)

## Compile the wasm64 archives

Complete the [first Classic build](../../README.md#first-build) and load the [same SDK environment](../../README.md#set-up-each-new-shell) in your shell. This check reuses the frozen headers and compiler flags. It writes to `native/build64/renderer-check/` without changing the playable client.

```bash
(
  set -e
  cd native
  export SWG_PORT_ROOT="$PWD" SWG_JSPI=1
  SWG_SRC_TREE=$(awk '/ frozen: / {print $1}' build64/classic-freeze.log)
  export SWG_SRC_TREE
  out=build64/renderer-check
  bash graphics/webgl/build.sh graphics/webgl "$out"
  cd "$out"
  sha256sum --check sha
)
```

The build verifies that all four object files target wasm64. Expect `OK` for each archive when `sha256sum` reads the checksums the script just wrote.

| Archive | Contents |
| --- | --- |
| `screen2/libswg_webgl.a` | Terrain, material and water passes, gamma correction and presentation |
| `shader1/libswg_shader.a` | Vertex and pixel translators and the program linker |

### How the archives reach the client

The [renderer build](build.sh) compiles four translation units with `SWG_CLASSIC_ONLY`. If the frozen tree is missing, check that `SWG_SRC_TREE` points to a directory containing `FLAGS.sh`. A full build refreshes the [source snapshot](../../freeze64.sh) and records its path in `native/build64/classic-freeze.log`.

Use the same `SWG_JSPI` value for the renderer and the [application link](../../app/build-app.sh). The default, `1`, enables direct presentation on supported browsers and links `FrameYield.cpp` so the game worker can suspend between frames.

The [graphics build](../../build-graphics-set.sh) copies the renderer archive from `screen2/` to `screen1/` and keeps the shader archive in `shader1/`. The application links those copies and ignores `renderer-check/`.

Rebuild the client to use the new code.

```bash
npm run build:classic
```

---

[← Isolation](../../../docs/SECURITY-ISOLATION.md) · [Contents](../../../docs/README.md) · [Source inventory →](../../HELD.md)

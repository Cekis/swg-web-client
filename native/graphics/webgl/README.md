<div align="center">
<a href="../../../docs/README.md"><picture>
  <source media="(max-width: 650px)" srcset="../../../docs/assets/field-guide-compact.svg">
  <img src="../../../docs/assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../../../docs/assets/x-wing.webp" width="100%" alt="Mesh lines across an X-wing’s engines fade into red stripes on the hull above Naboo.">
</div>

[Field guide](../../../docs/README.md)  /  Reference

# Classic WebGL renderer and shader translator

[Test vertex translation](#test-vertex-translation) to isolate a parser or cache failure. After changing the renderer or linker, [compile the wasm64 archives](#compile-the-wasm64-archives) to catch build errors before relinking the game.

Run each command from the repository root.

## Test vertex translation

You need Bash and a C++ compiler that accepts `-std=gnu++14`. Set `CXX` to override `c++`. This check runs without game files, a GPU or the Emscripten SDK.

```bash
bash native/graphics/webgl/tests/classic_vertex_test.sh
```

Look for **Classic vertex translation passed**. The test translates synthetic assembly and HLSL to GLSL, then verifies that an empty program returns an error. If `glslangValidator` is installed, it also checks both generated shaders.

Translating the assembly twice must read the include once and produce identical bytes.

<picture>
  <source media="(max-width: 650px)" srcset="../../../docs/assets/shader-cache-compact.svg">
  <img src="../../../docs/assets/shader-cache.svg" alt="The host test translates the same assembly twice, reading its include once. The first 15 bytes of assembly.vert and cached.vert both spell #version 300 es. The test compares the complete files byte for byte.">
</picture>

<details>
<summary>What to check when a draw disappears</summary>

1. **Capture the first error.** Search the client log for `VERTEX PROGRAM NOT UNDERSTOOD`. Save the fingerprint, byte count and parse error together. The [translator caches failures](translator/Vertex.cpp#L119-L130) and reports each one only once.
2. **Check when it appeared.** The first vertex shader starts [background translation](draw/Ahead.inc) of assembly and HLSL from the player’s files. An error can appear during startup, well before the client skips the affected draw.
3. **Narrow the case.** If the host test passes, compare the failing program’s syntax and includes with the synthetic cases. The host test never opens the player’s material.

[Test script](tests/classic_vertex_test.sh) · [Test cases](tests/classic_vertex_test.cpp) · [Vertex translator](translator/Vertex.cpp) · [Material passes](draw/Shaders.inc)

</details>

## Compile the wasm64 archives

After the [first Classic build](../../README.md#first-build), open a shell with the [same SDK environment](../../README.md#set-up-each-new-shell). This check reuses the frozen headers and compiler flags. It writes fresh archives under `native/build64/renderer-check/` and leaves the playable client untouched.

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

Expect an `OK` beside each archive. The build checks that all four object files target wasm64. The checksum command verifies both archives against the list the script just wrote.

| Archive | Contents |
| --- | --- |
| `screen2/libswg_webgl.a` | Terrain, material and water passes, the gamma ramp and presentation |
| `shader1/libswg_shader.a` | The vertex and pixel translators and program linker |

<details>
<summary>How the archives reach the client</summary>

The [renderer build](build.sh) compiles all four translation units with `SWG_CLASSIC_ONLY`. If the script asks for a frozen tree, check that `SWG_SRC_TREE` points to a directory containing `FLAGS.sh`. A full Classic build refreshes the [source snapshot](../../freeze64.sh) and records its path in `native/build64/classic-freeze.log`.

Keep `SWG_JSPI` identical for the renderer and [app link](../../app/build-app.sh). The default of `1` enables direct presentation. It also tells the linker to include `FrameYield.cpp` so the game worker can suspend between frames.

During a full build, the [graphics script](../../build-graphics-set.sh) copies the renderer archive from `screen2/` to `screen1/` and keeps the shader archive in `shader1/`. The app links those copies. Files in `renderer-check/` stay outside that link.

</details>

**To see the change in play**, rebuild the client so the app links your new code.

```bash
npm run build:classic
```

---

[← Isolation](../../../docs/SECURITY-ISOLATION.md)  ·  [Contents](../../../docs/README.md)  ·  [Source inventory →](../../HELD.md)

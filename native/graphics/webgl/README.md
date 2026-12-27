<div align="center">
<a href="../../../docs/README.md"><picture>
  <source media="(max-width: 650px)" srcset="../../../docs/assets/field-guide-compact.svg">
  <img src="../../../docs/assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../../../docs/assets/x-wing.webp" width="100%" alt="Mesh lines across an X-wing’s engines fade into red stripes on the hull above Naboo.">
</div>

[Field guide](../../../docs/README.md)  /  Reference

# Classic WebGL renderer and shader translator

The **host test** checks vertex translation without game files or a GPU.
The **wasm64 build** checks both archives without relinking the game.
Start each example at the repository root.

## Test vertex translation

Use Bash and a host compiler that accepts `-std=gnu++14`. Set `CXX` to
override `c++`.

```bash
bash native/graphics/webgl/tests/classic_vertex_test.sh
```

Look for **Classic vertex translation passed**. The test translates
synthetic assembly and HLSL, reads an include once and checks that a
repeat translation produces identical output. If installed,
`glslangValidator` also checks both generated GLSL shaders.

<picture>
  <source media="(max-width: 650px)" srcset="../../../docs/assets/shader-cache-compact.svg">
  <img src="../../../docs/assets/shader-cache.svg" alt="The host test translates the same assembly twice, reading its include once. The first 15 bytes of assembly.vert and cached.vert both spell #version 300 es. The test compares the complete files byte for byte.">
</picture>

<details>
<summary>What to check when a draw disappears</summary>

Search the client log for `VERTEX PROGRAM NOT UNDERSTOOD`. The message
gives the program fingerprint, source length and reason for a parse failure.

At startup the first vertex shader triggers [background translation](draw/Ahead.inc)
of assembly and HLSL from the player’s files. If translation fails, the
client skips the affected draw.

The host test covers synthetic inputs and an empty-input error. It cannot
verify a particular material from a game installation.

[Test script](tests/classic_vertex_test.sh) · [Test cases](tests/classic_vertex_test.cpp) · [Vertex translator](translator/Vertex.cpp) · [Material passes](draw/Shaders.inc)

</details>

## Compile the wasm64 archives

Complete the [first Classic build](../../README.md#first-build) and use
the [same SDK environment](../../README.md#set-up-each-new-shell).
This check reuses the frozen headers and compiler flags. It leaves
the playable client untouched.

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

Expect an `OK` for each archive under `native/build64/renderer-check/`.

| Archive | Contents |
| --- | --- |
| `screen2/libswg_webgl.a` | Terrain, material and water passes, the gamma ramp and presentation |
| `shader1/libswg_shader.a` | The vertex and pixel translators and program linker |

<details>
<summary>How the archives reach the client</summary>

The [renderer build](build.sh) compiles all four translation units with
`SWG_CLASSIC_ONLY` and checks that each object targets wasm64. If
`SWG_SRC_TREE` lacks `FLAGS.sh`, rerun the full Classic build to refresh
the [source snapshot](../../freeze64.sh).

Keep `SWG_JSPI` identical for the renderer and [app link](../../app/build-app.sh).
The default of `1` enables direct presentation and links `FrameYield.cpp`
so the game worker can suspend.

During a full build, the [graphics script](../../build-graphics-set.sh)
copies the renderer archive from `screen2/` to `screen1/` and keeps
the shader archive in `shader1/`. The app links those copies.

</details>

To try the changes in a browser, rebuild the client.

```bash
npm run build:classic
```

---

[← Isolation](../../../docs/SECURITY-ISOLATION.md)  ·  [Contents](../../../docs/README.md)  ·  [Source inventory →](../../HELD.md)

# Classic WebGL renderer and shader translator

Run `graphics/webgl/build.sh graphics/webgl OUT` from the native directory with
`SWG_PORT_ROOT` and the frozen `SWG_SRC_TREE` used for the rest of the wasm64 client.
Keep `SWG_JSPI` the same for the renderer and app link. It defaults to 1.

The script builds `OUT/screen2/libswg_webgl.a` and `OUT/shader1/libswg_shader.a`.
`build-graphics-set.sh` copies them to the locations used by the app link.
The renderer uses the game's original terrain, material and water passes, gamma
ramp and presentation path. All four translation units use `SWG_CLASSIC_ONLY`.

## Vertex programs

Classic translates assembly and HLSL from the player's own files at startup.
If translation fails, the client logs the program and skips the affected draw.

Run `graphics/webgl/tests/classic_vertex_test.sh` with a host C++14 compiler.
It exercises synthetic assembly, HLSL, includes and the translation cache.
When available, `glslangValidator` checks both generated shaders.

<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/kashyyyk.webp" width="100%" alt="The ribs of an elder’s hut on Kashyyyk emerge from blue mesh under a steep thatched roof.">
</div>

[Inside the port](README.md)  /  **05** of 08

# Rendering Classic with WebGL 2

Edge past a doorway and the corner of a crate comes into view.
Classic can skip the crate while the wall hides it. As soon as a
sliver might be visible, the crate stays on the draw list.

The C++ game still chooses the objects, materials and draw order.
Classic’s WebGL 2 renderer replaces the Direct3D 9 device. It prepares
shaders early, skips redundant calls and lets the browser display the
finished image without reading it back to the CPU.

That last step saves **31.64 MiB per 4K frame** on the direct path.
At 60 FPS, reading every frame back would move **1.85 GiB/s** before
the page copied a single row.

[Follow a frame](#follow-a-frame) · [Shader translation](#translate-and-reuse-shaders) ·
[Uploads](#move-geometry-and-textures) · [Presentation](#present-the-frame) ·
[Verification](#verify-the-renderer)

## Follow a frame

Both builds use the same C++ graphics interface. On Windows the client
loads a renderer DLL and asks it for `GetApi`. In WebAssembly the client
calls the linked function directly.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/renderer-interface-compact.svg">
  <img src="../assets/renderer-interface.svg" alt="Both clients use the same 119-slot C++ graphics interface. Windows loads GetApi from a Direct3D 9 renderer DLL. The WebAssembly build calls its linked GetApi for WebGL 2 on the game worker.">
</picture>

The browser implementation maps material passes, buffer bindings and
indexed triangles to WebGL 2. Your installation and saved graphics
settings can override the source defaults below.

<details>
<summary>Device requirements and build files</summary>

The [graphics loader](../../native/source/engine/client/library/clientGraphics/src/win32/Graphics.cpp#L248-L291) selects the renderer and the [WebGL API](../../native/graphics/webgl/draw/Api.inc) checks
the layout of the 119 slots. Some optional slots stay empty, including
the generic instanced draw. Repeated meshes have a dedicated path.

[Device setup](../../native/graphics/webgl/draw/State.inc#L253-L313) requires at least 16 fragment texture units and 13 vertex
attributes. It requests depth and stencil and preserves the drawing
buffer for later reads, including screenshots. User clip planes are unavailable.

[Classic build](../../native/build-classic.sh) · [Renderer and shader translator](../../native/graphics/webgl/build.sh) · [WebGL 2 and canvas transfer](../../native/app/build-app.sh)

</details>

### Inspect triangle edges

Switch to wireframe to see the triangles behind a textured surface. A square panel shows a diagonal because the [quad path](../../native/graphics/webgl/draw/Buffers.inc#L517-L523) splits it into two triangles.

WebGL 2 has no polygon line mode. Classic [sends each triangle’s three edges](../../native/graphics/webgl/draw/Wireframe.inc#L1-L56) as lines and keeps depth testing active. Lines have no front or back face, so edges on the far side can appear through a gap. Pretransformed text and interface elements stay filled.

### Reject invisible work

The game sets culling flags for the camera. At each opening into the
next room, the renderer narrows the visible region and tests object
bounds against it.

With occlusion enabled, a **160 × 90 depth grid** can rule out an object
behind solid geometry before WebGL receives a draw call. Uncertain edges
stay open. Space scenes disable this check.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/occlusion-grid-compact.svg">
  <img src="../assets/occlusion-grid.svg" alt="The 160 × 90 depth grid can reject a crate hidden behind a wall. If even one cell of its projected bounds may be open, the crate passes the occlusion test.">
</picture>

<details>
<summary>How the depth grid handles a narrow gap</summary>

Several faces of one mesh can cover a grid cell together. The grid takes
the farthest covering depth, so a nearer corner alone cannot hide an
object behind the rest of the cell. When coverage is uncertain, Classic
draws the extra geometry to keep small visible edges intact.

[Camera flags in RenderWorld](../../native/source/engine/client/library/clientGraphics/src/shared/RenderWorld.cpp#L907-L922) · [Visibility through openings](../../native/platform/sdk-replacements/visibility/src/SwgVisibility.cpp#L1073-L1168) · [Depth grid](../../native/platform/sdk-replacements/visibility/src/DepthTiles.h) · [Space scenes](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L716)

</details>

### Combine draws without breaking order

Draw two layers of translucent smoke in reverse order and their colors
can blend differently. Classic groups similar shaders and buffers only
where a render phase allows it. Other phases preserve depth order or
submission order.

Terrain reuses pages of vertices across frames. Neighboring particle
emitters can share a draw for **up to 5,000 particles**. Combining repeated
copies of a mesh is optional and starts off.

<details>
<summary>Which draws can share a batch</summary>

The [primitive sorter](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp) applies the ordering rules for each phase.

| Geometry | Conditions and limits |
| --- | --- |
| Terrain | [Static batches](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientTerrainStaticBatches.inc) keep nine vertices per tile by default. A page targets 4,096 tiles. The ceiling of 7,281 tiles keeps 65,529 vertices below the reserved 16-bit index. The renderer can [update only the changed range](../../native/graphics/webgl/draw/Buffers.inc#L114-L146). |
| Particles | `[ClientParticle] mergeNeighbours` defaults to on. [Adjacent emitters](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp#L973-L1001) must agree on one non-heat pass, shader, lights and fade. The [emitter](../../native/source/engine/client/library/clientParticle/src/shared/ParticleEmitter.cpp#L392-L437) combines quads in order, up to 5,000 particles per run. |
| Repeated meshes | With `[ClientGraphics] mergeObjects` enabled, the [sorter](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp#L855-L890) finds adjacent unfaded copies with the same mesh and pass. [Instanced drawing](../../native/graphics/webgl/draw/Instances.inc) splits the run when lighting changes and packs [up to 113 transforms](../../native/graphics/webgl/translator/SwgProgram.h#L24-L30) per call. |

Classic draws the meshes individually if the shader cannot use that
transform layout or the indices need rewriting.

</details>

## Translate and reuse shaders

A material describes how a surface should look. Each pass sets textures,
lights, blending, depth, stencil and alpha tests. The next step depends
on which shaders the material supplies.

### Programmable passes

A vertex shader places the geometry. A pixel shader supplies its color.
Classic translates the two stages into GLSL ES, the language WebGL 2
accepts, and links them into one program.

The pass remembers the linked program and the kinds of textures it samples.
A missing stage, an unsupported instruction or incompatible sampler
dimensions can leave the affected geometry out of the frame.

<details>
<summary>Supported programs and translation checks</summary>

[Material passes](../../native/graphics/webgl/draw/Shaders.inc#L383-L448) · [Blending, depth and stencil](../../native/graphics/webgl/draw/Shaders.inc#L155-L185)

- **Vertices.** The [vertex translator](../../native/graphics/webgl/translator/Vertex.cpp) recognizes twelve [terrain programs](../../native/graphics/webgl/translator/Terrain.inc)
  by size and content fingerprint. For other programs it reads [assembly or HLSL](../../native/graphics/webgl/translator/VertexSource.inc),
  follows supported includes and resolves constant branches. It caches
  successes and failures by source fingerprint so unsupported programs
  need only one parse.
- **Pixels.** The [pixel translator](../../native/graphics/webgl/translator/Pixel.cpp) reads executable instructions for
  supported `ps_1_1`, `ps_1_4` and `ps_2_0` programs. It checks instruction
  lengths, registers and outputs, then emits GLSL ES with the pass’s
  alpha test and fog.
- **Linking.** The [program linker](../../native/graphics/webgl/program/SwgProgram.cpp) checks sampler dimensions before
  combining the two stages.

</details>

Far from the world origin, small camera movements can make scenery
jitter. Classic reduces that jitter by subtracting the camera position
from the object position in double precision.

<details>
<summary>Camera precision, depth and face winding</summary>

The subtraction requires a view matrix consistent with the camera
position. Otherwise Classic uses the ordinary matrix product.

The vertex code adjusts pixel centers and converts clip depth with
`z = 2z − w`. Rendering into a texture flips the vertical axis. Face
culling flips which winding counts as front-facing to match.

[Camera transforms](../../native/graphics/webgl/draw/State.inc#L83-L115) · [Face culling](../../native/graphics/webgl/draw/State.inc#L127-L137)

</details>

### Fixed-function passes

Some materials specify operations on textures without supplying either
shader. A dedicated GLSL program can reproduce up to four unlit texture
stages. A programmable pass that fails cannot switch to this route.

<details>
<summary>Fixed-function support and limits</summary>

The [fixed-function program](../../native/graphics/webgl/draw/Fixed.inc#L158-L191) implements supported color and alpha
operations and coordinate scrolling. It rejects unsupported lighting,
texture transforms and temporary registers.

</details>

### Reduce first-use stalls

The first time a surface appears, the browser may still be compiling its
shader. Classic starts translating available vertex source on a low-priority
worker as soon as it encounters the first vertex shader.

When the browser supports parallel shader compilation, the graphics
thread starts linking programs as effects are created. After presentation
it works through **289 candidate pairs**, spending less time on this
in busy scenes.

<details>
<summary>Link budgets, candidate list and cache hits</summary>

The default `[ClientGraphics] shaderLinkAhead=1` requires
`KHR_parallel_shader_compile`. With that browser extension, the previous
scene’s draw count sets the target for the next step.

| Previous draws | Time target | Pending link threshold |
| --- | ---: | ---: |
| Under 400 | 6 ms | 24 |
| 400 or more | 1 ms | 4 |

Classic checks elapsed time between operations, so one operation can
exceed the target. The list covers 142 distinct vertex programs and
254 pixel programs. Classic skips entries absent from the selected
installation.

A completed link gets a first draw with a zero-area triangle. Reuse
requires matching shader bytes, sampler types and translation options.
An early draw may still wait for a link or compile a missing program
on demand.

[Translation worker](../../native/graphics/webgl/draw/Shaders.inc#L28-L35) · [Link scheduler](../../native/graphics/webgl/draw/Ahead.inc) · [Candidate pairs](../../native/graphics/webgl/draw/AheadPairs.inc) · [Completed links](../../native/graphics/webgl/program/LinkAhead.inc)

</details>

### Skip repeated state changes

Two consecutive draws can share a texture binding.
The desktop renderer already caches Direct3D state. In the browser each
skipped WebGL call also saves a trip through JavaScript.

<details>
<summary>State, framebuffer, uniform and error checks</summary>

- **Bindings.** Like the [desktop state cache](../../native/source/engine/client/application/Direct3d9/src/win32/Direct3d9_StateCache.cpp), the [WebGL state cache](../../native/graphics/webgl/draw/GlState.h)
  remembers bindings, viewport, masks and other state. It skips duplicates,
  answers known queries locally and asks WebGL for unknown values.
  Context loss invalidates the cache.
- **Targets.** [Framebuffer attachments](../../native/graphics/webgl/draw/State.inc#L164-L185) normally stay in place until
  the selected cube face, mip level or size changes.
- **Programs.** The [1,024-slot lookup](../../native/graphics/webgl/program/SwgProgram.cpp#L32-L54) checks the full program ID on
  a hit. Collisions fall back to the linked list. Uniform uploads skip
  equal registers at both ends and send the remaining span in one call
  per changed array.
- **Errors.** [Setup checks](../../native/graphics/webgl/draw/Common.h#L59-L96) stay strict even when `[Direct3d9] lazyGlChecks`
  skips per-group error queries during rendering. Direct presentation
  favors checks once the GPU has caught up. A detected rendering error
  can turn detailed checks back on.

</details>

## Move geometry and textures

### Vertex and index buffers

A small edit can trigger a large copy. If the GPU is still reading from
a shared buffer, the browser may have to preserve much more data than
the game changed.

The desktop renderer appends vertices to shared storage and discards it
on wrap. Classic normally gives each dynamic vertex buffer its own WebGL
storage. For small buffers, the renderer can reuse a WebGL name and
replace the contents.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/vertex-storage-compact.svg">
  <img src="../assets/vertex-storage.svg" alt="Direct3D 9 appends dynamic vertices to shared storage and discards it on wrap. WebGL 2 normally gives each dynamic vertex buffer its own storage. Up to 256 names can be reused for buffers of 64 KiB or less.">
</picture>

<details>
<summary>Buffer reuse, upload views and 16-bit indices</summary>

[Desktop dynamic buffer](../../native/source/engine/client/application/Direct3d9/src/win32/Direct3d9_DynamicVertexBufferData.cpp) · [WebGL buffer storage](../../native/graphics/webgl/draw/Buffers.inc)

For uploads, the [WebAssembly bindings](../../native/platform/wasm/webgl/library_swg_webgl_views.js) pass the existing heap view,
offset and byte count when the browser accepts the whole view. Otherwise
they create a smaller view. Reuse saves JavaScript allocations while
the data still travels to the GPU.

The [indexed draw path](../../native/graphics/webgl/draw/Buffers.inc#L456-L516) caches the index range until the next upload.
When the range is inconclusive, it scans the requested subset. A negative
base or a real vertex index of `0xffff` requires rebuilding that draw with
32-bit indices because WebGL reserves `0xffff` for primitive restart in a
16-bit draw.

</details>

<details>
<summary>Six buffer and character settings</summary>

The first four settings belong to `[ClientGraphics]`.

| Setting | Default and effect |
| --- | --- |
| `reuseStreamBuffers` | **On.** Keeps up to 256 spare WebGL names for dynamic vertex buffers up to 64 KiB. |
| `characterLayouts` | **On.** Eligible character parts keep their own vertex array describing how to read each attribute. |
| `streamRing` | **Off.** Uses [shared ring buffers](../../native/graphics/webgl/draw/Stream.inc). |
| `joinBufferWrites` | **Off.** Combines partial writes. |
| `[Direct3d9] keepVertexLayouts` | **Off.** Enables the [general vertex array cache](../../native/graphics/webgl/draw/VertexLayouts.h). |
| `[ClientSkeletalAnimation] bendOnCard` | **Off.** Moves [character skinning](../../native/graphics/webgl/draw/Bend.inc) to the GPU. |

</details>

### Texture storage and pixel uploads

A wall seen from across town needs less texture detail than the same
wall at arm’s length. A **mip level** is a smaller copy of the image for
sampling at a distance. Classic chooses storage once, then updates a
region or a mip level as needed.

On supported hardware, eligible textures can reach the GPU as compressed
blocks. Others need a conversion before upload.

<details>
<summary>Compression, color channels and floating-point formats</summary>

[Texture creation](../../native/graphics/webgl/draw/Textures.inc#L64-L106) chooses the storage format.

| Input | Upload path |
| --- | --- |
| DXT or BC5 blocks | Keep compressed blocks for eligible 2D or cube textures with S3TC or RGTC support. Otherwise [decode to RGBA](../../native/graphics/webgl/draw/Pixels.inc). |
| ARGB or XRGB pixels | With `textureUploadReuse` on by default, swap red and blue in place and reuse temporary memory for locks and conversions. |
| Floating-point pixels | [Match the upload type](../../native/graphics/webgl/draw/TextureUpload.h) to 8-bit, half-float or full-float storage. If 32-bit floats lack linear filtering, prefer a later 16-bit candidate when available. |

Compressed storage requires power-of-two dimensions divisible by four.
Render targets and volume textures are ineligible.

[Sampler setup](../../native/graphics/webgl/draw/Shaders.inc#L222-L275) caps anisotropic filtering at the browser’s limit and
keeps each sampler’s parameters until its settings change.

When [Direct3D binds no texture](../../native/source/engine/client/application/Direct3d9/src/win32/Direct3d9_StaticShaderData.cpp#L630-L652), [eligible empty stages](../../native/graphics/webgl/draw/NullStage.h) sample
opaque black. A [cached one-pixel texture](../../native/graphics/webgl/draw/Shaders.inc#L194-L218) of the declared type lets
WebGL complete the draw.

</details>

A sudden loss of texture detail can be a sign of memory pressure.
If an allocation fails, Classic can drop larger levels from unused
textures, retry and restore the detail later.

<details>
<summary>Memory recovery and optional deferred loading</summary>

The graphics API reports a [fixed 256 MB](../../native/graphics/webgl/draw/Api.inc#L1-L26) to the game. Available
video memory can be higher or lower. [Memory recovery](../../native/graphics/webgl/draw/Room.inc)
can leave some images looking softer while it frees space.

The separate [deferred loading option](../../native/graphics/webgl/draw/Demand.inc), `[ClientGraphics] demandDds`,
defaults to off. With it and [source retention](../../native/source/engine/client/library/clientGraphics/src/shared/TextureSource.cpp) enabled, eligible
textures start small. The renderer fills a replacement over several
frames before switching to it.

</details>

## Present the frame

Once the world and interface are drawn, Classic resolves any extra
samples, applies the display settings and submits the image. It then
restores the original backbuffer for the game.

### Preserve display settings

A screenshot can look different from the image on the monitor.
Desktop gamma correction applies to the display. Classic applies a
**256-entry lookup table** to the whole frame, including the interface,
then copies the uncorrected image back for later reads and screenshots.

Set brightness, contrast and gamma to one and Classic skips that work.
Antialiasing is a separate option. It starts off and can use up to four
samples per pixel when enabled.

<details>
<summary>Sample resolution and gamma restoration</summary>

The canvas itself uses one sample per pixel. When the [saved antialiasing option](../../native/source/engine/client/library/clientGraphics/src/shared/PostProcessingEffectsManager.cpp#L327-L340)
and the device allow it, the [multisample renderer](../../native/graphics/webgl/draw/Multisample.inc) draws the world and
interface into a separate surface and resolves the samples through an
RGB8 image before display. Allocation failure returns to a single sample.

The [gamma pass](../../native/graphics/webgl/draw/Gamma.inc) saves the original image before correction. The
[restore step](../../native/graphics/webgl/draw/Gamma.inc#L148-L169) retries failed framebuffer checks and remembers a success
until a resize or context reset. Every corrected frame still needs its
own restore.

[Presentation sequence](../../native/graphics/webgl/draw/State.inc#L327-L356)

</details>

### Deliver the image

The page keeps one canvas for input and transfers a second to the game
worker for drawing. Both paths require an isolated page, `OffscreenCanvas`
and shared memory.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/presentation-compact.svg">
  <img src="../assets/presentation.svg" alt="Direct presentation avoids CPU pixel readback. Copying a full 4K RGBA8 frame reads 31.64 MiB before the page flips and paints the rows.">
</picture>

**Direct delivery** is the default request. The browser composites the
worker’s canvas in place. The game avoids a full-frame readback and a
pixel message on every frame.

**Copy delivery** reads RGBA8 pixels into shared memory. The page reverses
the rows and paints the image with `putImageData`. The bridge switches
to copying if the worker cannot suspend or three consecutive waits report
no refresh.

<details>
<summary>Canvas alignment, skipped copies and transfer cost</summary>

At [startup](../../public/native/boot.mjs#L203-L210) the page keeps `#canvas` for pointer events and transfers
`#draw` to the worker. When the worker can suspend and the page can show
`#draw`, the [display bridge](../../native/graphics/webgl/draw/PresentBridge.inc#L38-L104) positions it over `#canvas`.

A resize can move the letterbox without changing the drawing size.
The bridge watches both the input canvas and its parent. It reads the
whole rectangle before writing only the CSS values that changed.

On the [copy path](../../native/graphics/webgl/draw/PresentBridge.inc#L200-L251), one shared flag prevents the worker from overwriting
a pending frame. The worker skips a copy if the [page painter](../../native/graphics/webgl/draw/PresentBridge.inc#L124-L161) still
needs the previous one. A failed paint causes the next attempt to resend
the buffer.

| One full RGBA8 readback | Amount |
| --- | ---: |
| 3840 × 2160 pixels at four bytes each | 33,177,600 bytes |
| Per frame | 31.64 MiB |
| At 60 copied frames per second | 1.85 GiB/s |

These figures count the readback alone. Actual frame rates and transfer
costs depend on the browser and device.

</details>

### Bound queued GPU work

A GPU fence marks the end of a frame’s commands. Once it signals, the
GPU has finished that work. By default the CPU can start the next frame
while the GPU finishes the latest one.

Setting `[Direct3d9] directUnfinishedFrames` to `0` makes the CPU wait for
the newest fence. That reduces overlap and can lower throughput.

<details>
<summary>When the worker waits and retires a fence</summary>

Direct presentation [inserts a fence](../../native/graphics/webgl/draw/State.inc#L17-L27) before flushing WebGL commands.
After the browser has a chance to show the frame, [FrameGate](../../native/graphics/webgl/draw/FrameGate.h) checks
the fences. With the default `directUnfinishedFrames=1`, only the newest
frame can remain unfinished.

The worker yields between checks and gives up after one second. If the
newest fence has already signaled, the gate deletes it immediately and
saves a check on the following frame.

The [JavaScript bindings](../../native/platform/wasm/webgl/library_swg_webgl_views.js) reuse released fence IDs. [Separate numbering for each object type](../../native/app/number-gl-objects.py)
keeps frequent fence creation from expanding every graphics object table.

[Frame pacing, worker suspension and refresh scheduling](frame-pacing.md)

</details>

## Verify the renderer

### Run checks without a browser

From the repository root, use Node.js 24 or newer, Bash and a C++17
compiler. The visibility script calls `g++`.

```sh
node --test test/native-webgl-handoff.test.js
bash native/graphics/webgl/tests/classic_vertex_test.sh
bash native/platform/sdk-replacements/visibility/tests/run.sh
```

<details>
<summary>What the three checks cover</summary>

- [Display tests](../../test/native-webgl-handoff.test.js) simulate layout changes and a switch to copy delivery.
  The C++ cases check fence retirement and gamma restoration. They skip
  if neither `g++` nor `clang++` is installed.
- [Vertex tests](../../native/graphics/webgl/tests/classic_vertex_test.cpp) exercise assembly, HLSL, include reuse and error handling.
  The script checks generated GLSL with `glslangValidator` when available.
- [Visibility tests](../../native/platform/sdk-replacements/visibility/tests/run.sh) check hidden geometry against rays. They also
  introduce deliberate culling mistakes to verify that the tests fail.

At revision `802b6326`, a [visibility test run](../../native/platform/sdk-replacements/visibility/tests/gaps.cpp#L57-L70) rejected the test object
in 31,008 of 60,000 synthetic scenes. Sampled rays found no visible point
among the rejected bounds. An actual scene can still expose a visibility bug.

</details>

<details>
<summary>Recount the shader pairs after editing the list</summary>

```sh
awk -F'"' '/^[{]/ { ++pairs; v[$2]=1; p[$4]=1 }
  END { print pairs, length(v), length(p) }' native/graphics/webgl/draw/AheadPairs.inc
```

The three counts are candidate pairs, distinct vertex programs and
distinct pixel programs, respectively.

</details>

### Compare delivery paths in a running client

1. [Build and start Classic](../NATIVE.md) with your own game files. In the browser
   console, look for `SWG present: direct` or `SWG present: copy`.
   A later warning can report a switch to copying.
2. Open `/native/?present=direct` and `/native/?present=copy` in separate
   runs, logging out between them. The query overrides `[Direct3d9] directPresent`.
   Direct delivery still needs browser support.
3. Keep the scene, resolution, zoom and graphics options fixed. Resize
   the window horizontally. Check that buttons near both edges respond
   where they appear, then repeat with a non-default gamma setting.

If the picture stalls, run this twice in the page console a few seconds apart.

```js
globalThis.__swgScreenSnapshot?.()
```

Compare samples only when their `id` matches. A rising `failed` count
points to display errors.

<details>
<summary>How to read the display counters</summary>

In direct mode, the [screen snapshot](../../public/native/boot.mjs#L1208-L1247) reports a worker counter that
the page samples periodically. Copy mode counts successful paints and
accumulates page work in `displayMs`. The counters cannot tell you how long the GPU took or how
many frames reached the monitor.

</details>

---

[← Archives](asset-streaming.md)  ·  [The tour](README.md)  ·  [Frame pacing →](frame-pacing.md)

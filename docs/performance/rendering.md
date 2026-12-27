# Rendering Classic with WebGL 2

A single visible corner can put a whole crate on the draw list.
While a wall hides it completely, Classic can skip the crate before
the browser ever receives a draw call.

The C++ game still chooses the objects, materials and draw order.
WebGL 2 takes over the work of the Direct3D 9 device. Classic prepares
shaders ahead of time, skips repeated commands and lets the browser
display the finished image directly.

At 4K, direct presentation avoids reading **31.64 MiB per frame** back
to the CPU. At 60 FPS, that single transfer would move **1.85 GiB/s**
before the page copied a row.

[Follow a frame](#follow-a-frame) · [Shader translation](#translate-and-reuse-shaders) ·
[Uploads](#move-geometry-and-textures) · [Presentation](#present-the-frame) ·
[Verification](#verify-the-renderer)

## Follow a frame

The Windows client loads a renderer DLL and asks it for `GetApi`.
The WebAssembly client calls the linked function directly. Both get
the same C++ graphics interface.

![Both clients use the same 119-slot C++ graphics interface. Windows loads GetApi from a Direct3D 9 renderer DLL. The WebAssembly build calls its linked GetApi for WebGL 2 on the game worker.](../assets/renderer-interface.svg)

In the browser, that interface turns material passes, buffer bindings
and indexed triangles into WebGL 2 calls. Your game installation and
saved graphics settings can change the defaults described here.

<details>
<summary>Device requirements and build files</summary>

The [graphics loader](../../native/source/engine/client/library/clientGraphics/src/win32/Graphics.cpp#L248-L291) chooses the renderer. The [WebGL API](../../native/graphics/webgl/draw/Api.inc) checks the
layout of all 119 slots. Some optional slots stay empty, including the
one for generic instanced draws. Repeated meshes use a dedicated path.

[Device setup](../../native/graphics/webgl/draw/State.inc#L253-L313) requires at least 16 fragment texture units and 13 vertex
attributes. It requests depth and stencil buffers and keeps the drawing
buffer available for screenshots and other reads. User clip planes are
unavailable.

[Classic build](../../native/build-classic.sh) · [Renderer and shader translator](../../native/graphics/webgl/build.sh) · [WebGL 2 and canvas transfer](../../native/app/build-app.sh)

</details>

### Inspect triangle edges

Turn on wireframe and a square panel reveals a diagonal. The [quad path](../../native/graphics/webgl/draw/Buffers.inc#L517-L523) splits the panel into two triangles.

WebGL 2 has no polygon line mode, so Classic [draws the three edges of each triangle](../../native/graphics/webgl/draw/Wireframe.inc#L1-L56) as lines. Depth testing stays on. Lines have no front or back face, so far edges can show through a gap.

Text and interface elements that already have screen coordinates stay filled.

### Follow a shadow across a seam

Three triangles meet along a seam. If the shadow builder pairs the wrong two, a thin streak of shadow can stretch across the ground.

When volume shadows are in use, Classic checks which way each triangle runs along the edge. A triangle going from A to B can pair only with one going from B to A. That leaves the third edge available to complete the outline.

<details>
<summary>Why the direction of an edge matters</summary>

The [desktop builder](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientObject/src/shared/appearance/ShadowVolume.cpp#L1077-L1097) accepts either direction. If both faces turn toward the light, the pair can leave a gap. [Classic pairs opposite directions](../../native/source/engine/client/library/clientObject/src/shared/appearance/ShadowVolume.cpp#L1528-L1545) and [uses the lit face](../../native/source/engine/client/library/clientObject/src/shared/appearance/ShadowVolume.cpp#L2278-L2295) to orient the side of the shadow.

In `[ClientObject]`, [`closedOutlines` starts on](../../native/source/engine/client/library/clientObject/src/shared/appearance/ShadowVolume.cpp#L324-L346). Allowing larger parts to cast outlines and excluding a body from its own shadow are separate options. Both start off.

</details>

### Reject invisible work

A doorway frames only part of the room beyond it. The game sets culling
flags for the camera. At each opening, the renderer narrows the visible
region and checks which objects could fit even partly inside it.

With occlusion enabled, a **160 × 90 depth grid** can rule out objects
behind solid geometry before WebGL gets a draw call. A doubtful edge
stays visible. Space scenes disable this check.

![The 160 × 90 depth grid can reject a crate hidden behind a wall. If even one cell of its projected bounds may be open, the crate passes the occlusion test.](../assets/occlusion-grid.svg)

<details>
<summary>How the depth grid handles a narrow gap</summary>

Several faces of a mesh can cover one grid cell together. Classic uses
the farthest depth needed for full coverage. A single near corner cannot
hide an object behind the rest of the cell.

Where coverage is uncertain, Classic draws the extra geometry. That
keeps small edges visible as the camera moves.

[Camera flags in RenderWorld](../../native/source/engine/client/library/clientGraphics/src/shared/RenderWorld.cpp#L907-L922) · [Visibility through openings](../../native/platform/sdk-replacements/visibility/src/SwgVisibility.cpp#L1073-L1168) · [Depth grid](../../native/platform/sdk-replacements/visibility/src/DepthTiles.h) · [Space scenes](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L716)

</details>

### Combine draws without breaking order

Reverse two layers of translucent smoke and their colors can change.
Classic groups draws that share shaders and buffers only where the
render phase allows it. Other phases preserve depth or submission order.

Terrain can reuse pages of vertices from one frame to the next.
Neighboring emitters can share a draw for **up to 5,000 particles**.
Combining repeated copies of a mesh is off by default.

<details>
<summary>Which draws can share a batch</summary>

The [primitive sorter](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp) determines which draws can change places within a phase.

| Geometry | Conditions and limits |
| --- | --- |
| Terrain | [Static batches](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientTerrainStaticBatches.inc) keep nine vertices per tile by default. A page targets 4,096 tiles. The ceiling of 7,281 tiles keeps 65,529 vertices below the reserved 16-bit index. The renderer can [update only the changed range](../../native/graphics/webgl/draw/Buffers.inc#L114-L146). |
| Particles | `[ClientParticle] mergeNeighbours` defaults to on. [Adjacent emitters](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp#L973-L1001) must agree on one non-heat pass, shader, lights and fade. The [emitter](../../native/source/engine/client/library/clientParticle/src/shared/ParticleEmitter.cpp#L392-L437) combines quads in order, up to 5,000 particles per run. |
| Repeated meshes | With `[ClientGraphics] mergeObjects` enabled, the [sorter](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp#L855-L890) finds adjacent unfaded copies with the same mesh and pass. [Instanced drawing](../../native/graphics/webgl/draw/Instances.inc) splits the run when lighting changes and packs [up to 113 transforms](../../native/graphics/webgl/translator/SwgProgram.h#L24-L30) per call. |

If the shader cannot use those transforms or the renderer must rewrite
the indices, Classic draws each mesh separately.

</details>

### Move one icon by a pixel

Picture three icons in a row, each eight pixels wide. The two outside icons share a shader. The middle one uses a different shader.

With the icons side by side, Classic can draw the two outside icons together. **Two batches draw three icons.** Slide the last icon one pixel left over the middle one and the game keeps all three batches. The rightmost icon still lands on top.

<details>
<summary>Check the drawing order</summary>

The [desktop interface](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientUserInterface/src/shared/core/CuiLayerRenderer.cpp#L170-L183) flushes the current quads when the shader changes. Classic [looks back through open batches](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLayerBatcher.h#L57-L73) for the same shader, stopping at the first intervening overlap. [Touching edges](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLayerBatcher.h#L139-L156) are safe.

The example uses left edges of 0, 8 and 16 pixels on one row. Change the last position to 15 to force the overlap. The [interface renderer](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLayerRenderer.cpp#L118-L141) accepts up to [16 batches or 16,384 vertices](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLayerBatcher.h#L36-L48) before it has to flush. [`[ClientUserInterface] joinSheets`](../../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiLayerRenderer.cpp#L221-L230) starts on.

</details>

## Translate and reuse shaders

A material describes a surface in one or more passes. Each pass sets
textures, lights, blending and tests for depth, stencil and alpha.
The shaders a pass supplies determine how Classic draws it.

### Programmable passes

A vertex shader positions the geometry. A pixel shader supplies the
color. Classic translates both into GLSL ES, the shading language
WebGL 2 accepts, then links them into one program.

The pass remembers the program and which kinds of texture it samples.
A missing stage, unsupported instruction or mismatch in texture
dimensions can leave the affected geometry out of the frame.

<details>
<summary>Supported programs and translation checks</summary>

[Material passes](../../native/graphics/webgl/draw/Shaders.inc#L383-L448) · [Blending, depth and stencil](../../native/graphics/webgl/draw/Shaders.inc#L155-L185)

- **Vertices.** The [vertex translator](../../native/graphics/webgl/translator/Vertex.cpp) recognizes twelve [terrain programs](../../native/graphics/webgl/translator/Terrain.inc)
  by size and content fingerprint. Otherwise it reads [assembly or HLSL](../../native/graphics/webgl/translator/VertexSource.inc),
  follows supported includes and resolves constant branches. It caches
  both successes and failures by source fingerprint, so even a program
  it cannot translate needs only one parse.
- **Pixels.** The [pixel translator](../../native/graphics/webgl/translator/Pixel.cpp) reads executable instructions for
  supported `ps_1_1`, `ps_1_4` and `ps_2_0` programs. It checks instruction
  lengths, registers and outputs, then emits GLSL ES with the pass’s
  alpha test and fog.
- **Linking.** The [program linker](../../native/graphics/webgl/program/SwgProgram.cpp) checks sampler dimensions before
  combining the two stages.

</details>

Far from the world origin, a small camera movement can make scenery
jitter. Classic reduces that error by subtracting the camera position
from the object position in double precision.

<details>
<summary>Camera precision, depth and face winding</summary>

That subtraction requires a view matrix consistent with the camera
position. Otherwise Classic multiplies the matrices as usual.

The vertex code adjusts pixel centers and converts clip depth with
`z = 2z − w`. Drawing into a texture flips the vertical axis. Face
culling reverses the winding it treats as front-facing to match.

[Camera transforms](../../native/graphics/webgl/draw/State.inc#L83-L115) · [Face culling](../../native/graphics/webgl/draw/State.inc#L127-L137)

</details>

### Fixed-function passes

Some materials specify texture operations without supplying shaders.
A dedicated GLSL program handles up to four unlit stages for these
fixed-function passes. A failed programmable pass cannot use it.

<details>
<summary>Fixed-function support and limits</summary>

The [fixed-function program](../../native/graphics/webgl/draw/Fixed.inc#L158-L191) implements supported color and alpha
operations and coordinate scrolling. It rejects unsupported lighting,
texture transforms and temporary registers.

</details>

### Reduce first-use stalls

The first time you see a surface, the browser may still be compiling
its shader. As soon as Classic encounters the first vertex shader,
a low-priority worker starts translating the available vertex source.

With parallel compilation available, the graphics thread begins
linking programs as the game creates effects. After each presentation
it works through a list of **289 candidate pairs**. A busy scene
leaves less time for that list.

<details>
<summary>Link budgets, candidate list and cache hits</summary>

The default `[ClientGraphics] shaderLinkAhead=1` requires
`KHR_parallel_shader_compile`. With that extension, the draw count
in the previous frame sets the targets below. Set the option to `0` to
disable early linking. With `2`, Classic can link ahead without the
extension if the previous frame had fewer than 400 draws.

| Previous draws | Time target | Pending link threshold |
| --- | ---: | ---: |
| Under 400 | 6 ms | 24 |
| 400 or more | 1 ms | 4 |

Classic checks the clock between operations. A single operation can
run over time. The list covers 142 distinct vertex programs and 254
pixel programs. Classic skips any missing from the selected installation.

Once a program links, Classic draws a triangle with zero area to exercise
it without covering a pixel. Reuse requires matching shader bytes,
sampler types and translation options.

A surface that appears early can still wait for a link or force the
browser to compile a missing program on demand.

[Translation worker](../../native/graphics/webgl/draw/Shaders.inc#L28-L35) · [Link scheduler](../../native/graphics/webgl/draw/Ahead.inc) · [Candidate pairs](../../native/graphics/webgl/draw/AheadPairs.inc) · [Completed links](../../native/graphics/webgl/program/LinkAhead.inc)

</details>

### Skip repeated state changes

Two draws in a row can use the same texture without binding it twice.
The desktop renderer already remembers Direct3D state. In the browser,
each WebGL call the renderer skips also saves a trip through JavaScript.

<details>
<summary>State, framebuffer, uniform and error checks</summary>

- **Lights.** Two objects under the same lamps can reuse the active light list. The [desktop sorter](https://github.com/SWG-Source/client-tools/blob/ea41440e357b7f17531f77ddbf3d87c43703de73/src/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp#L1130-L1145) rebuilds that list for each call. Classic [compares the light masks](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp#L1438-L1459) first. [`skipEqualLights`](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp#L241-L258) starts on and the comparison resets at a phase boundary.
- **Bindings.** Like the [desktop state cache](../../native/source/engine/client/application/Direct3d9/src/win32/Direct3d9_StateCache.cpp), the [WebGL state cache](../../native/graphics/webgl/draw/GlState.h)
  remembers bindings, viewport, masks and other state. It skips duplicates,
  answers known queries locally and asks WebGL for unknown values.
  Context loss invalidates the cache.
- **Targets.** [Framebuffer attachments](../../native/graphics/webgl/draw/State.inc#L164-L185) normally stay in place until
  the selected cube face, mip level or size changes.
- **Programs.** The [1,024-slot lookup](../../native/graphics/webgl/program/SwgProgram.cpp#L32-L54) checks the full program ID.
  A collision sends the search to a linked list. For each changed array
  of uniforms, the renderer skips matching registers at both ends and
  uploads the remaining span in one call.
- **Errors.** [Setup checks](../../native/graphics/webgl/draw/Common.h#L59-L96) stay strict even when `[Direct3d9] lazyGlChecks`
  skips per-group error queries during rendering. Direct presentation
  favors checks once the GPU has caught up. A detected rendering error
  can turn detailed checks back on.

</details>

## Move geometry and textures

### Vertex and index buffers

Change a few vertices while the GPU is still reading a shared buffer
and the browser may have to preserve a much larger block of data.

The desktop renderer appends vertices to shared storage and discards
the contents when it wraps back to the start. Classic usually gives
each dynamic vertex buffer its own WebGL storage. For small buffers,
it can reuse the WebGL name and replace the contents.

![Direct3D 9 appends dynamic vertices to shared storage and discards it on wrap. WebGL 2 normally gives each dynamic vertex buffer its own storage. Up to 256 names can be reused for buffers of 64 KiB or less.](../assets/vertex-storage.svg)

<details>
<summary>Buffer reuse, upload views and 16-bit indices</summary>

[Desktop dynamic buffer](../../native/source/engine/client/application/Direct3d9/src/win32/Direct3d9_DynamicVertexBufferData.cpp) · [WebGL buffer storage](../../native/graphics/webgl/draw/Buffers.inc)

The [WebAssembly bindings](../../native/platform/wasm/webgl/library_swg_webgl_views.js) pass the existing view of the heap, offset
and byte count when the browser accepts the whole view. Otherwise they
make a smaller view. Reuse saves JavaScript allocations. The bytes
still have to reach the GPU.

The [indexed draw path](../../native/graphics/webgl/draw/Buffers.inc#L456-L516) remembers the range of indices until the next
upload. If the range leaves any doubt, it scans the requested subset.

WebGL reserves `0xffff` for primitive restart in a 16-bit draw. If the
game uses it as a vertex index, or supplies a negative base, Classic
rebuilds that draw with 32-bit indices.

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

A wall across town needs less detail than the same wall at arm’s
length. A **mip level** gives the renderer a smaller image to sample
at a distance. Classic chooses storage once, then updates individual
regions or levels as needed.

On supported hardware, eligible textures reach the GPU as compressed
blocks. The renderer converts other formats before upload.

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

[Sampler setup](../../native/graphics/webgl/draw/Shaders.inc#L222-L275) limits anisotropic filtering to what the browser supports
and reuses each sampler’s parameters until a setting changes.

When [Direct3D binds no texture](../../native/source/engine/client/application/Direct3d9/src/win32/Direct3d9_StaticShaderData.cpp#L630-L652), [eligible empty stages](../../native/graphics/webgl/draw/NullStage.h) sample
opaque black. A [cached one-pixel texture](../../native/graphics/webgl/draw/Shaders.inc#L194-L218) of the declared type lets
WebGL complete the draw.

</details>

If a texture suddenly looks softer, the renderer may be short of memory.
After a failed allocation, Classic can drop larger levels from unused
textures, retry the allocation and restore the detail later.

<details>
<summary>Memory recovery and optional deferred loading</summary>

The graphics API reports a [fixed 256 MB](../../native/graphics/webgl/draw/Api.inc#L1-L26) to the game. The actual
amount available can be higher or lower. [Memory recovery](../../native/graphics/webgl/draw/Room.inc) can
temporarily reduce image detail while it frees space.

A separate [deferred loading option](../../native/graphics/webgl/draw/Demand.inc), `[ClientGraphics] demandDds`,
defaults to off. With it and [source retention](../../native/source/engine/client/library/clientGraphics/src/shared/TextureSource.cpp) enabled, eligible
textures start small. Classic fills a replacement over several frames
before switching to it.

</details>

## Present the frame

Once the world and interface are drawn, Classic combines any extra
antialiasing samples, applies your display settings and submits the
image. It then restores the original drawing buffer for the game.

### Preserve display settings

A screenshot can look different from the picture on your monitor.
Desktop gamma correction changes the display. Classic applies a
**256-entry lookup table** to the whole frame, including the interface,
then restores the uncorrected image for screenshots and other reads.

With brightness, contrast and gamma all set to one, Classic skips the
correction. Antialiasing is a separate option. It defaults to off and
can use up to four samples per pixel.

<details>
<summary>Sample resolution and gamma restoration</summary>

The canvas itself uses one sample per pixel. When the [saved antialiasing option](../../native/source/engine/client/library/clientGraphics/src/shared/PostProcessingEffectsManager.cpp#L327-L340)
and the device allow it, the [multisample renderer](../../native/graphics/webgl/draw/Multisample.inc) draws the world and
interface into a separate surface and resolves the samples through an
RGB8 image before display. Allocation failure returns to a single sample.

The [gamma pass](../../native/graphics/webgl/draw/Gamma.inc) saves the original image. The [restore step](../../native/graphics/webgl/draw/Gamma.inc#L148-L169) remembers
a successful framebuffer check until the next resize or context reset.
It retries failed checks. Every corrected frame still needs its own
restore.

[Presentation sequence](../../native/graphics/webgl/draw/State.inc#L327-L356)

</details>

### Deliver the image

The page keeps one canvas for pointer input and hands a second to the
game worker for drawing. Both ways of displaying the result require
an isolated page, `OffscreenCanvas` and shared memory.

![Direct presentation avoids CPU pixel readback. Copying a full 4K RGBA8 frame reads 31.64 MiB before the page flips and paints the rows.](../assets/presentation.svg)

**Direct delivery** is the default request. The browser displays
the worker’s canvas in place. The worker skips the full-frame readback
and the message carrying pixels to the page.

**Copy delivery** reads RGBA8 pixels into shared memory. The page
reverses the rows and paints them with `putImageData`. Classic switches
to copying if the worker cannot suspend or if three consecutive waits
report no refresh.

<details>
<summary>Canvas alignment, skipped copies and transfer cost</summary>

At [startup](../../public/native/boot.mjs#L203-L210) the page keeps `#canvas` for pointer events and transfers
`#draw` to the worker. When the worker can suspend and the page can show
`#draw`, the [display bridge](../../native/graphics/webgl/draw/PresentBridge.inc#L38-L104) positions it over `#canvas`.

Resize a window and the picture can shift inside its letterbox even
when its pixel dimensions stay the same. The bridge watches the input
canvas and its parent. It reads the entire rectangle before updating
only the CSS values that changed.

On the [copy path](../../native/graphics/webgl/draw/PresentBridge.inc#L200-L251), a shared flag protects the pending image. The
worker skips a copy if the [page painter](../../native/graphics/webgl/draw/PresentBridge.inc#L124-L161) still needs the previous one.
If painting fails, the worker resends the buffer on its next attempt.

| One full RGBA8 readback | Amount |
| --- | ---: |
| 3840 × 2160 pixels at four bytes each | 33,177,600 bytes |
| Per frame | 31.64 MiB |
| At 60 copied frames per second | 1.85 GiB/s |

These figures count the readback alone. Actual frame rates and transfer
costs depend on the browser and device.

</details>

### Bound queued GPU work

A **fence** marks the end of a frame’s commands. When the GPU reaches
that marker, the CPU knows the frame’s work is complete. Until then,
the CPU can usually start preparing the next frame.

By default, direct presentation allows one unfinished frame.
Set `[Direct3d9] directUnfinishedFrames` to `0` and the CPU waits for
the newest fence. Less overlap can reduce throughput.

<details>
<summary>When the worker waits and retires a fence</summary>

Direct presentation [inserts a fence](../../native/graphics/webgl/draw/State.inc#L17-L27) before flushing WebGL commands.
After the browser has a chance to show the frame, [FrameGate](../../native/graphics/webgl/draw/FrameGate.h) checks
the fences. With `directUnfinishedFrames=1`, the worker normally
waits only for the older of the two most recent frames.

The worker yields between checks and stops waiting after one second.
If the newest fence has already signaled, the gate deletes it too,
saving a check on the next frame.

The [JavaScript bindings](../../native/platform/wasm/webgl/library_swg_webgl_views.js) reuse released fence IDs. [Separate numbering for each object type](../../native/app/number-gl-objects.py)
keeps frequent fence creation from expanding every graphics object table.

[Frame pacing, worker suspension and refresh scheduling](frame-pacing.md)

</details>

### Recover from a lost WebGL context

A lost WebGL context invalidates the textures, buffers and programs that make up the scene. Even if the browser gives the device back, the old picture cannot simply resume.

When the page reports that the game stopped, restart and sign in again. A disconnect can leave your character in the world for a few minutes.

<details>
<summary>How the page handles a graphics loss</summary>

The [renderer discards device state](../../native/graphics/webgl/draw/State.inc#L44-L61) and requires a scene reload. Its [loss notification](../../native/graphics/webgl/draw/PresentBridge.inc#L114-L124) takes the page’s [stop path](../../public/native/boot.mjs#L2183-L2191). The page [remembers the time](../../public/native/boot.mjs#L1351-L1367) so a second loss within five minutes can offer more specific advice.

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

In a [visibility test at revision `802b6326`](../../native/platform/sdk-replacements/visibility/tests/gaps.cpp#L57-L70), the renderer rejected
the test object in 31,008 of 60,000 synthetic scenes. Sampled rays
found no visible point in those rejected bounds. Real scenes can
still expose a visibility bug.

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
the page samples periodically. In copy mode, it counts successful
paints and accumulates the page’s work in `displayMs`.

Neither counter measures GPU time or confirms how many frames
reached the monitor.

</details>

---

[← Archives](asset-streaming.md) · [The tour](README.md) · [Frame pacing →](frame-pacing.md)

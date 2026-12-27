# Rendering Classic with WebGL 2

[Performance guide](README.md) · [Documentation](../README.md)

Classic keeps the C++ game in charge of visibility, materials and draw order.
The browser renderer replaces the Direct3D 9 device. It avoids sending unchanged
state, prepares shaders before first use and can show a frame without reading
its pixels back to the CPU.

![Material study of an industrial fan, from a wireframe mesh to painted metal in sunlight](../assets/materials.webp)

*In this illustration the mesh gives the fan its shape. The material describes the painted steel. The draw combines geometry, textures, shader code and lighting.*

At **3840 × 2160**, a single RGBA8 image occupies **33,177,600 bytes**.
At 60 frames per second, reading back every frame would move about **1.85 GiB/s**
before the page copied any rows. This is a calculation for one transfer.
Actual frame rate and transfer costs depend on the browser and device.

The defaults below come from the Classic source. The selected installation
and saved graphics settings can change them.

[Follow a frame](#follow-a-frame) · [Shader translation](#translate-and-reuse-shaders) ·
[Uploads](#move-geometry-and-textures) · [Presentation](#present-the-frame) ·
[Verification](#verify-the-renderer)

## Follow a frame

```mermaid
flowchart TD
    A[Visible objects and terrain] --> B[Sort passes and batch adjacent draws]
    B --> C[Graphics API in C++]
    C --> D[WebGL 2 on the game worker]
    D --> E[Resolve samples and apply gamma if needed]
    E --> F[Direct canvas]
    E --> G[Fallback pixel copy]
```

On Windows, [Graphics.cpp](../../native/source/engine/client/library/clientGraphics/src/win32/Graphics.cpp#L248-L291) loads a
renderer DLL and asks for `GetApi`. The WebAssembly build calls the linked
function directly. [Api.inc](../../native/graphics/webgl/draw/Api.inc) checks the layout of the
119-slot interface. It maps material passes, buffer bindings and indexed
triangles to WebGL. Optional operations such as the generic instanced draw
remain unassigned. Repeated meshes have a separate path below.

The [Classic build](../../native/build-classic.sh) links the [renderer and shader translator](../../native/graphics/webgl/build.sh)
with [WebGL 2 and a transferred canvas](../../native/app/build-app.sh).
[Device setup](../../native/graphics/webgl/draw/State.inc#L253-L313) requires at least 16 fragment texture
units and 13 vertex attributes. It requests depth and stencil and keeps the
drawing buffer for later reads, including screenshots. Wireframe mode and
user clip planes are unavailable.

### Reject invisible work

[RenderWorld](../../native/source/engine/client/library/clientGraphics/src/shared/RenderWorld.cpp#L907-L922) sets camera culling
flags. The [browser visibility code](../../native/platform/sdk-replacements/visibility/src/SwgVisibility.cpp#L1073-L1168)
follows openings between rooms, clips visible regions and tests object bounds.
With occlusion enabled, a [160 × 90 depth grid](../../native/platform/sdk-replacements/visibility/src/DepthTiles.h)
can reject a bound behind solid geometry before a draw reaches WebGL.

Faces of one mesh can cover a cell together. The grid uses the farthest
covering depth and treats uncertain edges as open. This favors drawing extra
geometry over hiding a visible sliver. [Space scenes](../../native/source/engine/client/library/clientGame/src/shared/scene/GroundScene.cpp#L716)
disable occlusion culling.

### Combine draws without breaking order

The [primitive sorter](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp) keeps
the ordering each render phase needs. Some phases group similar shaders
and buffers, while others use depth or submission order.

- **Terrain.** [Static batches](../../native/source/engine/client/library/clientTerrain/src/shared/appearance/ClientTerrainStaticBatches.inc)
  keep nine vertices per tile in reusable pages by default. A page targets
  4,096 tiles. The ceiling of 7,281 keeps its 65,529 vertices below the
  reserved 16-bit index. Terrain can [update only the changed range](../../native/graphics/webgl/draw/Buffers.inc#L114-L146)
  and reuse the remaining vertices across frames.
- **Particles.** [Adjacent emitters](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp#L973-L1001)
  must agree on a single non-heat pass, shader, lights and fade.
  [ParticleEmitter](../../native/source/engine/client/library/clientParticle/src/shared/ParticleEmitter.cpp#L392-L437)
  combines compatible quads in order, up to 5,000 particles per run.
  `[ClientParticle] mergeNeighbours` defaults to on.
- **Repeated meshes.** `[ClientGraphics] mergeObjects` defaults to off.
  When enabled, the [sorter](../../native/source/engine/client/library/clientGraphics/src/shared/ShaderPrimitiveSorter.cpp#L855-L890)
  finds adjacent unfaded copies sharing one mesh and pass.
  [Instanced drawing](../../native/graphics/webgl/draw/Instances.inc) splits the run when lighting changes
  and packs [up to 113 transforms](../../native/graphics/webgl/translator/SwgProgram.h#L24-L30) per call.
  A shader that cannot use that layout, or indices that need rewriting,
  send the objects through individual draws.

## Translate and reuse shaders

A [material pass](../../native/graphics/webgl/draw/Shaders.inc#L383-L448) sets [blending, depth and stencil](../../native/graphics/webgl/draw/Shaders.inc#L155-L185)
along with textures, lights and alpha tests. What happens next depends on
the programs the author supplied.

### Programmable passes

1. The [vertex translator](../../native/graphics/webgl/translator/Vertex.cpp) recognizes twelve
   [terrain programs](../../native/graphics/webgl/translator/Terrain.inc) by size and content fingerprint.
   For other programs it reads [assembly or HLSL source](../../native/graphics/webgl/translator/VertexSource.inc),
   follows supported includes and resolves constant branches. It caches both
   translations and failures by source fingerprint. Repeated draws avoid
   parsing an unsupported program again.
2. The [pixel translator](../../native/graphics/webgl/translator/Pixel.cpp) reads the game's executable
   instructions for supported `ps_1_1`, `ps_1_4` and `ps_2_0` programs.
   It checks instruction lengths, registers and outputs. It emits GLSL ES,
   the shader language WebGL 2 takes as input. It applies the pass's alpha test and fog.
3. The [program linker](../../native/graphics/webgl/program/SwgProgram.cpp) checks sampler dimensions and
   combines the two stages. The pass remembers the linked program and sampler types.
   Unsupported instructions, a missing stage or incompatible sampler
   dimensions can prevent the affected geometry from drawing.

The vertex code adjusts pixel centers, flips the vertical axis for texture
targets and converts clip depth with `z = 2z − w`. The [face culling code](../../native/graphics/webgl/draw/State.inc#L127-L137)
changes which winding counts as front-facing when the target flips.
[Camera transforms](../../native/graphics/webgl/draw/State.inc#L83-L115) subtract the camera position
from the object position in double precision when the view matrix agrees
with it. This reduces jitter far from the world origin. The ordinary matrix
product remains available when that check fails.

### Fixed-function passes

When a pass supplies neither shader, [a dedicated GLSL program](../../native/graphics/webgl/draw/Fixed.inc#L158-L191)
implements up to four unlit texture stages, including supported color and
alpha operations and coordinate scrolling. It rejects unsupported lighting,
texture transforms and temporary registers. A failed programmable pass
cannot silently switch to this path.

### Reduce first-use stalls

The first [vertex shader](../../native/graphics/webgl/draw/Shaders.inc#L28-L35) starts a low-priority
worker to translate available vertex source. Linking is a separate step on
the graphics thread. [Ahead.inc](../../native/graphics/webgl/draw/Ahead.inc) starts links when effects
are created and works through [289 candidate pairs](../../native/graphics/webgl/draw/AheadPairs.inc)
after presentation. The list names 142 distinct vertex programs and 254
pixel programs. Entries missing from the selected installation are skipped.

The default `[ClientGraphics] shaderLinkAhead=1` requires the browser
extension `KHR_parallel_shader_compile`. With it, the draw count of the
previous scene sets the target for each post-frame step.

| Previous draw count | Time target | Pending link threshold |
| --- | ---: | ---: |
| Fewer than 400 | 6 ms | 24 |
| 400 or more | 1 ms | 4 |

Each step checks elapsed time between operations. A single operation can
exceed the target. [Completed links](../../native/graphics/webgl/program/LinkAhead.inc) get a first draw
with a zero-area triangle. Reuse requires matching shader bytes, sampler
types and translation options. A draw that arrives early can still
wait for a link or compile a missing program on demand.

### Skip repeated state changes

The desktop renderer already [caches Direct3D state](../../native/source/engine/client/application/Direct3d9/src/win32/Direct3d9_StateCache.cpp).
In the browser, each avoided WebGL call also saves a trip through the
JavaScript interface.

- [GlState.h](../../native/graphics/webgl/draw/GlState.h) remembers bindings, viewport, masks and
  other state. It skips duplicate changes and answers known queries locally.
  Unknown values go to WebGL. Context loss invalidates the cache.
- [Render targets](../../native/graphics/webgl/draw/State.inc#L164-L185) normally keep their framebuffer
  attachments until the selected cube face, mip level or size changes.
- [Program lookup](../../native/graphics/webgl/program/SwgProgram.cpp#L32-L54) uses 1,024 slots and checks
  the full program ID on a hit. A collision falls back to the linked list.
  Uniform uploads skip equal leading and trailing registers and send the
  remaining span in one call per changed array.
- [Error checks](../../native/graphics/webgl/draw/Common.h#L59-L96) stay strict for setup. During normal
  rendering, `[Direct3d9] lazyGlChecks` avoids asking for an error after each
  group of calls. Direct presentation favors checks when the GPU is caught
  up. A detected rendering error can switch detailed checks back on.

## Move geometry and textures

### Vertex and index buffers

The desktop [dynamic vertex buffer](../../native/source/engine/client/application/Direct3d9/src/win32/Direct3d9_DynamicVertexBufferData.cpp)
appends to shared storage and discards it on wrap. The [WebGL buffer code](../../native/graphics/webgl/draw/Buffers.inc)
normally gives each dynamic buffer its own storage. A small write into a
large buffer still in use can otherwise make the browser copy much more
than the changed range.

- **Reuse names.** For dynamic vertex buffers up to 64 KiB,
  `reuseStreamBuffers` keeps up to 256 spare WebGL names. The next owner
  replaces the contents. `characterLayouts` also lets eligible character
  parts keep their own vertex array, which stores how to read each attribute.
- **Avoid temporary objects.** The [WebAssembly upload functions](../../native/platform/wasm/webgl/library_swg_webgl_views.js)
  pass the existing heap view, offset and byte count for buffer uploads when
  the browser can accept the whole view. Otherwise they create a smaller view.
  This saves JavaScript allocations. The GPU still needs the data.
- **Preserve index order.** The [indexed draw path](../../native/graphics/webgl/draw/Buffers.inc#L451-L510)
  caches the index range until the next upload. It scans the requested subset
  when the cached range is inconclusive. A negative base or a real vertex
  index of `0xffff` requires rebuilding that draw with 32-bit indices.
  WebGL reserves that value for primitive restart in a 16-bit draw.

In `[ClientGraphics]`, `reuseStreamBuffers` and `characterLayouts` default to on.
The [shared ring buffers](../../native/graphics/webgl/draw/Stream.inc) (`streamRing`) and combining
partial writes (`joinBufferWrites`) default to off. The [general vertex array cache](../../native/graphics/webgl/draw/VertexLayouts.h)
and [GPU character skinning](../../native/graphics/webgl/draw/Bend.inc) also start off. Their switches
are `[Direct3d9] keepVertexLayouts` and `[ClientSkeletalAnimation] bendOnCard`.

### Texture storage and pixel uploads

[Texture creation](../../native/graphics/webgl/draw/Textures.inc#L64-L106) chooses a storage format
once. Updates replace a region or mip level. A mip level is a smaller copy
of the same image for sampling at a distance.

| Input | Upload path |
| --- | --- |
| DXT or BC5 blocks | Keep compressed blocks for eligible 2D or cube textures with S3TC or RGTC support. Otherwise [decode pixels](../../native/graphics/webgl/draw/Pixels.inc) for RGBA storage. |
| ARGB or XRGB pixels | With `textureUploadReuse` on by default, swap red and blue in place and reuse temporary memory for locks and conversions. |
| Floating-point pixels | [Match the upload type](../../native/graphics/webgl/draw/TextureUpload.h) to 8-bit, half-float or full-float storage. Without linear filtering for 32-bit floats, prefer a later 16-bit candidate if available. |

Compressed storage requires power-of-two dimensions divisible by four and
excludes render targets and volume textures. [Sampler setup](../../native/graphics/webgl/draw/Shaders.inc#L222-L275)
limits anisotropic filtering to what the browser supports. A sampler keeps
its parameters until its settings change.

When [Direct3D binds no texture](../../native/source/engine/client/application/Direct3d9/src/win32/Direct3d9_StaticShaderData.cpp#L630-L652),
[eligible empty stages](../../native/graphics/webgl/draw/NullStage.h) sample opaque black. WebGL uses a
[cached one-pixel texture](../../native/graphics/webgl/draw/Shaders.inc#L194-L218) of the declared type
so the draw can proceed.

The graphics API reports a [fixed 256 MB value](../../native/graphics/webgl/draw/Api.inc#L1-L26) to
the engine. It does not measure available video memory. If a texture allocation
fails, [memory recovery](../../native/graphics/webgl/draw/Room.inc) can drop larger levels from unused
textures, retry the allocation and restore detail later. Some images can
look softer during recovery.

The separate [deferred loading option](../../native/graphics/webgl/draw/Demand.inc), `[ClientGraphics] demandDds`,
defaults to off. When enabled with [source retention](../../native/source/engine/client/library/clientGraphics/src/shared/TextureSource.cpp),
eligible textures start small.
The renderer fills a replacement over multiple frames before switching to it.

## Present the frame

[Presentation](../../native/graphics/webgl/draw/State.inc#L327-L356) resolves samples, applies the
display ramp, submits the work and restores the uncorrected backbuffer.
The page receives the result through one of two paths. See
[frame pacing](frame-pacing.md) for worker suspension and refresh scheduling.

### Preserve display settings

The canvas itself is single-sampled. The [saved antialiasing option](../../native/source/engine/client/library/clientGraphics/src/shared/PostProcessingEffectsManager.cpp#L327-L340)
starts off. When the player enables it and the device allows it,
[the renderer](../../native/graphics/webgl/draw/Multisample.inc) draws the world and interface into
a separate surface with up to four samples per pixel. It resolves that
surface through an RGB8 image before display. Allocation failure returns
to a single sample.

Desktop gamma correction applies to the display. Classic builds a
[256-entry lookup table](../../native/graphics/webgl/draw/Gamma.inc) and applies it to the whole
image, including the interface. Brightness, contrast and gamma all set to
one skip this work.

For a corrected frame, Classic saves the original image and copies it back
after presentation. Later reads and screenshots can therefore differ from
the corrected display. The [restore step](../../native/graphics/webgl/draw/Gamma.inc#L148-L169)
remembers a successful framebuffer check until resize or context reset.
A failed check is retried. Every corrected frame still needs its own restore.

### Deliver the image

The [startup code](../../public/native/boot.mjs#L203-L210) keeps `#canvas`
for page input and transfers `#draw` to the game worker. Both delivery paths
require the isolated page, `OffscreenCanvas` and shared memory.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/presentation-compact.svg">
  <img src="../assets/presentation.svg" alt="Direct presentation avoids CPU pixel readback. Copying a full 4K RGBA8 frame reads 31.64 MiB before the page flips and paints the rows.">
</picture>

**Direct delivery** is the default request. When the game worker can suspend
and the page can show `#draw`, [the display bridge](../../native/graphics/webgl/draw/PresentBridge.inc#L38-L104)
positions it over `#canvas`. Pointer events stay on the input canvas.
The bridge observes the canvas and its parent because a window resize can
move the letterbox without changing the drawing size. It reads the full
rectangle before updating only the CSS values that changed.

Direct delivery avoids a full-frame pixel readback and a per-frame pixel
message. The browser still composites the canvas. If the worker cannot
suspend or three consecutive waits report no refresh, [the bridge switches to copying](../../native/graphics/webgl/draw/PresentBridge.inc#L200-L251).

**Copy delivery** reads RGBA8 pixels into shared memory. The page
[reverses row order and paints the image](../../native/graphics/webgl/draw/PresentBridge.inc#L124-L161)
with `putImageData`. A single shared flag prevents overwriting a pending
frame. If the page is still using the previous one, the worker skips that
copy. If painting failed, the next attempt resends the buffer.

### Bound queued GPU work

Before the direct path flushes WebGL commands, it [inserts a fence](../../native/graphics/webgl/draw/State.inc#L17-L27)
to mark the end of the work submitted so far. After the browser gets a
chance to display the frame, [FrameGate](../../native/graphics/webgl/draw/FrameGate.h) checks which
fences have signaled.

- With `[Direct3d9] directUnfinishedFrames=1`, the default, the CPU may
  start the next frame while the GPU finishes the most recent one.
- With `0`, the gate waits for the newest fence. This reduces overlap
  between the CPU and GPU and can reduce throughput.

The worker yields between checks, with a one-second escape limit. If the
newest fence has already signaled, the gate deletes it immediately. The
following frame avoids a redundant check. The [JavaScript bindings](../../native/platform/wasm/webgl/library_swg_webgl_views.js)
reuse released fence IDs. Other graphics objects use
[separate numbering per type](../../native/app/number-gl-objects.py) so frequent fence creation does
not stretch every object table.

## Verify the renderer

### Run checks without a browser

From the repository root, use Node.js 24 or newer, Bash and a host compiler
with C++17 support. The visibility script calls `g++`.

```sh
node --test test/native-webgl-handoff.test.js
bash native/graphics/webgl/tests/classic_vertex_test.sh
bash native/platform/sdk-replacements/visibility/tests/run.sh
```

- [Display tests](../../test/native-webgl-handoff.test.js) simulate layout
  changes and switching to copy delivery. The C++ cases check fence retirement
  and gamma restoration. They skip if neither `g++` nor `clang++` is installed.
- [Vertex tests](../../native/graphics/webgl/tests/classic_vertex_test.cpp) exercise assembly,
  HLSL, include reuse and error handling. The script checks generated GLSL
  with `glslangValidator` when available.
- [Visibility tests](../../native/platform/sdk-replacements/visibility/tests/run.sh) compare hidden geometry against rays
  and verify that deliberate mistakes in the culling code fail the checks.

On revision `802b6326`, one [visibility test run](../../native/platform/sdk-replacements/visibility/tests/gaps.cpp#L57-L70)
rejected the test object in 31,008 of 60,000 synthetic scenes. Its sampled rays found
no visible point among those rejected bounds. This checks the test geometry.
An actual scene can still expose a visibility bug.

Recount the candidate shader pairs after editing the list.

```sh
awk -F'"' '/^[{]/ { ++pairs; v[$2]=1; p[$4]=1 }
  END { print pairs, length(v), length(p) }' native/graphics/webgl/draw/AheadPairs.inc
```

### Compare delivery paths in a running client

1. [Build and start Classic](../NATIVE.md) with your own game files.
   On the game page, look for `SWG present: direct` or `SWG present: copy`
   in the browser console. A later warning can report a switch to copying.
2. For a controlled comparison, open `/native/?present=direct` and
   `/native/?present=copy` in separate runs. Log out between runs. The query
   overrides the `[Direct3d9] directPresent` preference. Direct delivery still
   needs browser support.
3. Keep the scene, resolution, zoom and graphics options fixed. Resize the
   window horizontally and check that buttons near both edges respond where
   they appear. Repeat with a non-default gamma setting.
4. For a stalled picture, run the following expression twice a few seconds
   apart in the page console.

```js
globalThis.__swgScreenSnapshot?.()
```

Compare [samples](../../public/native/boot.mjs#L1208-L1247) only when their
`id` matches. Direct mode periodically samples a worker counter. Copy mode
counts successful paints and accumulates page work in `displayMs`. A rising
`failed` count points to display errors. The counters cannot tell you how
long the GPU took or how many frames reached the monitor.

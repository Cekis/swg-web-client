# Browser port, network and movement

[Back to the overview](README.md). How to read an entry: [guide](README.md#how-to-read-the-full-record).

184 decisions. Still makes sense: 98 yes, 53 partly, 30 no, 3 unknown.

**Systems:** [Showing the frame](#showing-the-frame) · [Per-draw state (D3D to WebGL)](#per-draw-state-d3d-to-webgl) · [Buffers](#buffers) · [Shader programs](#shader-programs) · [Textures and format conversion](#textures-and-format-conversion) · [Post passes and error checks](#post-passes-and-error-checks) · [Renderer interface](#renderer-interface) · [Build and memory](#build-and-memory) · [Files and archives](#files-and-archives) · [Time, sleep and waiting](#time-sleep-and-waiting) · [Threads, locks and memory calls](#threads-locks-and-memory-calls) · [Windows, messages, mouse and keyboard](#windows-messages-mouse-and-keyboard) · [Registry, text drawing, debug output](#registry-text-drawing-debug-output) · [Sound and movies](#sound-and-movies) · [Our animation and maths emulation](#our-animation-and-maths-emulation) · [Page and host](#page-and-host) · [Sockets and relay](#sockets-and-relay) · [UDP library](#udp-library) · [Client network loop and messages](#client-network-loop-and-messages) · [Own movement sent to the server](#own-movement-sent-to-the-server) · [Other players and creatures on screen](#other-players-and-creatures-on-screen) · [Object updates and command queue](#object-updates-and-command-queue) · [Launch settings that reach our build](#launch-settings-that-reach-our-build) · [Voice chat, TCG, in-game web browser](#voice-chat-tcg-in-game-web-browser)

## Showing the frame

### <a name="port-01"></a>PORT-01: Copy the finished picture back from the graphics card, send it to the page, and draw it there with a 2D canvas

**Still makes sense: no** · Port

- **Why:** Stated: "The native game loop does not return to JS between frames", so the browser never gets the moment at which it would show a WebGL canvas itself.
- **Does the reason still hold:** Browser only. The native client swaps buffers with no read-back. The reason is the loop shape, and a pause point between frames removes it.
- **If it changed, a player would notice:** Same picture, much smoother. Input feels quicker because a frame reaches the screen sooner.
- **Modern way:** PERF-LOOP: let the loop give control back once per frame (swg\_frame\_yield) and show the WebGL canvas directly (patch 03-direct-present).
- **Must stay the same:** every pixel, and the order input is handled in
- **How to prove it:** pixel comparison of the same frame both ways, plus input-order test
- **Gain:** 66.6 ms waiting + 4.4 ms on the page per 4K frame measured (lab, one run). The wait includes the graphics card finishing its work, so the net gain is smaller; RENDER-ARCH estimates about 195 to 114 ms
- **Effort:** M
- **Risk:** The game stack must survive the pause; modal loops must still pump messages
- **Owner or related work:** PERF-LOOP
- **Where:** G/draw/PresentBridge.inc:1-3, 106; State.inc:254-273; ledger BH-02
- **Recommendation:** modernise

### <a name="port-02"></a>PORT-02: If the page is still busy with the last picture, drop the new one and carry on

**Still makes sense: partly** · Port

- **Why:** Stated in the file: "The page never waits for the renderer". One spare buffer per size.
- **Does the reason still hold:** Good for keeping the game moving, but frames are drawn and thrown away, and there is no pacing to the screen as native has with its present interval.
- **If it changed, a player would notice:** Steadier motion if frames were paced to the screen.
- **Modern way:** Falls away with direct present and one pause per screen refresh.
- **Must stay the same:** no added delay to input
- **How to prove it:** count drawn and shown frames
- **Gain:** every dropped frame is a whole frame of work; how many are dropped is not known
- **Effort:** with [PORT-01](#port-01)
- **Risk:** low
- **Owner or related work:** PERF-LOOP
- **Where:** G/draw/PresentBridge.inc:92-93; ledger BH-03
- **Recommendation:** modernise

### <a name="port-03"></a>PORT-03: Flush the graphics queue and ask for errors at the end of every frame

**Still makes sense: no** · Port

- **Why:** Unknown for the flush; the error check is a development aid (inferred). A test without the flush would settle it.
- **Does the reason still hold:** WebGL is flushed by the browser when the task ends. An error query stops the game until the graphics process answers.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** No error query in a shipping frame; keep it behind a debug switch.
- **Must stay the same:** error logging still available in test builds
- **How to prove it:** call trace with zero getError; pixel match
- **Gain:** 0.19 + 0.16 ms measured for these two sites; whole set is in the post-pass section
- **Effort:** S
- **Risk:** a real error would go unnoticed in shipping: keep it in test builds
- **Owner or related work:** PERF-CPU
- **Where:** G/draw/State.inc:254-273
- **Recommendation:** modernise

### <a name="port-04"></a>PORT-04: Ask for an opaque canvas with no built-in smoothing and no premultiplied alpha

**Still makes sense: yes** · Port

- **Why:** Inferred: matches a D3D9 back buffer, which has no transparency to the desktop.
- **Does the reason still hold:** Still right. A transparent canvas would blend the page through the game.
- **If it changed, a player would notice:** Edges and glows would blend with the page colour.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/State.inc:200-201
- **Recommendation:** keep

### <a name="port-05"></a>PORT-05: Device lost and restored callbacks (64 slots)

**Still makes sense: partly** · Port

- **Why:** Stated by the D3D9 design: the device disappears when a full-screen game loses focus. Browsers also lose WebGL contexts, for another reason.
- **Does the reason still hold:** Focus changes no longer lose the device, on the browser or on current Windows. A context can still be lost after a driver reset, so the hook is worth having.
- **If it changed, a player would notice:** Nothing in normal play.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/State.inc:8-39
- **Recommendation:** keep; whether every resource really comes back after a browser context loss was not tested

### <a name="port-06"></a>PORT-06: Movie frames and screenshots read the whole picture back at once and flip and reorder every pixel by hand

**Still makes sense: partly** · Port

- **Why:** Counted: native locks the back buffer, and callers expect top-down BGRA rows.
- **Does the reason still hold:** Fine for a screenshot. For a movie it repeats every movie frame.
- **If it changed, a player would notice:** Nothing, or smoother movies.
- **Modern way:** Draw movie frames as a texture instead of writing into the back buffer.
- **Must stay the same:** movie colours exactly
- **How to prove it:** pixel match on one movie
- **Gain:** not known; movies are switched off in the HD cfg (disableCutScenes)
- **Effort:** M
- **Risk:** colour rounding
- **Where:** G/draw/State.inc:274-290; ledger GFX-039
- **Recommendation:** modernise

## Per-draw state (D3D to WebGL)

### <a name="port-07"></a>PORT-07: Set the whole graphics state again for every draw: about 270,000 WebGL calls for 4,062 draws

**Still makes sense: no** · Port

- **Why:** Inferred: simplest correct translation, because D3D9 state is sticky and set by many callers. In D3D9 a state call is a cheap write inside the driver; here each one crosses from wasm to JavaScript and is checked and copied to another process.
- **Does the reason still hold:** Browser only. The cheap assumption does not hold.
- **If it changed, a player would notice:** Nothing except speed.
- **Modern way:** PERF-CPU patches 02, 04 and 07: remember the current state, send changes only, one vertex array object per layout.
- **Must stay the same:** final state at each draw
- **How to prove it:** call trace: same state at each draw, pixel match
- **Gain:** part of 21.5 ms (our C++) + 13.7 ms (JavaScript and browser side) per frame measured; PERF-CPU owns the split
- **Effort:** M
- **Risk:** a missed change gives a wrong picture; the trace comparison finds it
- **Owner or related work:** PERF-CPU
- **Where:** G/draw/Shaders.inc:228-257; perf-fanout/gpu/runs/r5/probe-k4.json
- **Recommendation:** modernise

### <a name="port-08"></a>PORT-08: One texture-sampling object per texture unit, rewritten whenever the wanted filter or wrap changes

**Still makes sense: no** · Port

- **Why:** Unknown; it mirrors D3D9, where sampler state belongs to the unit. WebGL2 sampler objects are meant to be made once and re-bound.
- **Does the reason still hold:** Six settings are rewritten 1,234 times a frame (7,404 of the 270,243 calls) to values that were already used earlier in the same frame. None of the PERF-CPU patches 01 to 07 touches these calls.
- **If it changed, a player would notice:** Nothing: same filter values.
- **Modern way:** Keep a small table: one fixed sampler object for each distinct 21-bit key, and only bind it.
- **Must stay the same:** filter, wrap and anisotropy for every key
- **How to prove it:** log key per draw before and after; pixel match
- **Gain:** 7,404 calls removed, at most 14,109 small binds stay. Working: the replay submits 270,243 calls in 22 ms, so about 0.6 ms; the game-side crossing adds an unknown amount
- **Effort:** S
- **Risk:** low: number of distinct keys not counted yet
- **Owner or related work:** PERF-CPU (new, not in its patches)
- **Where:** G/draw/Shaders.inc:258-259, 327-349
- **Recommendation:** modernise

### <a name="port-09"></a>PORT-09: Tell every program again on every draw which texture unit each name uses

**Still makes sense: no** · Port

- **Why:** Unknown; harmless in a first version.
- **Does the reason still hold:** The answer never changes for a program, and WebGL remembers it inside the program.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Set once after linking. PERF-CPU patch 03 already does this for the main programs (only on the first full send), patch 05 for the fixed ones.
- **Must stay the same:** unit numbers
- **How to prove it:** call trace
- **Gain:** 14,097 calls a frame counted; by the same working about 1.1 ms, included in patch 03, do not add twice
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** G/program/SwgProgram.cpp:116
- **Recommendation:** modernise

### <a name="port-10"></a>PORT-10: Copy the full D3D constant registers (up to 68 vertex and 32 pixel vectors) for every draw

**Still makes sense: partly** · Port

- **Why:** Inferred: D3D9 has one shared register file; WebGL2 keeps constants per program, so a program switch needs all of them again.
- **Does the reason still hold:** A full send is needed after a program switch, not between two draws with the same program.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** PERF-CPU patch 03 (changed span). Later: uniform buffers for camera and light data shared by all programs.
- **Must stay the same:** constant values bit for bit
- **How to prove it:** capture constants per draw
- **Gain:** 12,143 calls a frame counted; time saved not separately measured
- **Effort:** S now, M for shared buffers
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** G/program/SwgProgram.cpp:105-118
- **Recommendation:** modernise

### <a name="port-11"></a>PORT-11: Search world surface names for words to choose sharper filtering, on every texture bind

**Still makes sense: no** · Port

- **Why:** Counted: the filter rule is by shader name, and it was put where the texture is bound.
- **Does the reason still hold:** The rule is ART and stays. Its answer for one shader does not change, so it need not be worked out thousands of times a frame.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** PERF-CPU patch 01: remember the answer per shader and slot.
- **Must stay the same:** which surfaces get sharper filtering
- **How to prove it:** dump the choice per surface before and after
- **Gain:** 8.98 ms a frame measured
- **Effort:** S
- **Risk:** the answer must be renewed if a shader is reloaded
- **Owner or related work:** PERF-CPU
- **Where:** G/draw/Shaders.inc:335-346 (World44::worldTextureSlot)
- **Recommendation:** modernise

### <a name="port-12"></a>PORT-12: Read graphics settings back from WebGL before a pass, to put them back afterwards

**Still makes sense: no** · Port

- **Why:** Inferred: D3D9 state blocks and GetRenderState are cheap on the CPU side; the WebGL equivalent asks another process and waits.
- **Does the reason still hold:** We set every one of those values ourselves, so the answer can be kept on our side.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** PERF-CPU patch 02 answers these reads from its own record.
- **Must stay the same:** restored state
- **How to prove it:** trace comparison
- **Gain:** 0.73 ms a frame measured, about 24 reads
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** G/draw/State.inc:84-95; Contact, Grade, River snapshots
- **Recommendation:** modernise

### <a name="port-13"></a>PORT-13: Imitate D3D clear by moving the viewport and scissor for each clear

**Still makes sense: yes** · Port

- **Why:** Counted: D3D9 clear obeys the viewport, WebGL clear obeys only the scissor.
- **Does the reason still hold:** The behaviour is needed; only the two reads per clear are waste (see the entry on reading settings back).
- **If it changed, a player would notice:** Wrong areas would be cleared.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/State.inc:84-95
- **Recommendation:** keep; drop the reads through patch 02

### <a name="port-14"></a>PORT-14: Comparison table with "greater or equal" and "not equal" swapped

**Still makes sense: yes** · Limit

- **Why:** Counted: the native table has the same swap, and the shipped assets were made with it.
- **Does the reason still hold:** It looks like a mistake, but the art was authored against it.
- **If it changed, a player would notice:** Cut-out edges and some effects would appear or vanish.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Shaders.inc:222-224; native ShaderImplementation table
- **Recommendation:** keep

### <a name="port-15"></a>PORT-15: Fixed-function drawing (no shader) through a hand-written program with 18 settings looked up by name per draw

**Still makes sense: partly** · Port

- **Why:** Counted: old assets still use D3D fixed-function stages, which WebGL lacks.
- **Does the reason still hold:** The emulation must stay. The look-up by text on each draw need not.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** PERF-CPU patch 05 keeps the 18 locations.
- **Must stay the same:** stage maths
- **How to prove it:** call trace
- **Gain:** not separately measured
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** G/draw/Fixed.inc:137-154, 185
- **Recommendation:** modernise

### <a name="port-16"></a>PORT-16: Bind black opaque texture when a stage has no texture

**Still makes sense: yes** · Port

- **Why:** Counted: D3D9 reads 0,0,0,1 from an empty stage; the comment and DXVK behaviour agree.
- **Does the reason still hold:** Needed so that nothing from the previous draw leaks in.
- **If it changed, a player would notice:** Wrong textures on some effects.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Shaders.inc:260-290
- **Recommendation:** keep

### <a name="port-17"></a>PORT-17: Find a texture unit entry by walking a list of up to 128 rows

**Still makes sense: partly** · Port

- **Why:** Unknown.
- **Does the reason still hold:** Short lists in practice; the length used was not counted.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** index by tag once per shader, together with patch 01
- **Must stay the same:** bound texture
- **How to prove it:** trace comparison
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** G/draw/Shaders.inc:301, 334
- **Recommendation:** modernise

### <a name="port-18"></a>PORT-18: Attach and check the render target completely on each change, each with its own private depth buffer

**Still makes sense: partly** · Port

- **Why:** Counted: D3D9 lets any colour target meet any depth buffer of sufficient size; WebGL wants fixed pairs. The private depth buffer is our simplification.
- **Does the reason still hold:** The completeness check is a question to the graphics process each time and only needs asking when the pair is new. The extra depth memory size was not counted.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Keep one framebuffer object per pair, check it once in test builds.
- **Must stay the same:** target contents
- **How to prove it:** pixel match on mirrors, shadows, portraits
- **Gain:** not known; few target changes per frame in the recorded scene (3 blits, 2 copies)
- **Effort:** S
- **Risk:** low
- **Owner or related work:** GPU lane
- **Where:** G/draw/State.inc:106-125
- **Recommendation:** modernise

## Buffers

### <a name="port-19"></a>PORT-19: Keep a full copy of every vertex and index buffer in our own memory and send the whole buffer again at each unlock

**Still makes sense: partly** · Port

- **Why:** Counted: D3D9 Lock returns a pointer the game writes through; WebGL2 has no mapping. Whole-buffer upload is the simplest correct answer.
- **Does the reason still hold:** A copy on our side is unavoidable for dynamic buffers. Sending all of it, and keeping it for buffers that never change, is not.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** PERF-BUFFERS: send only the written range from a few large ring buffers; free the copy of static ones.
- **Must stay the same:** vertex bytes at each draw
- **How to prove it:** compare bytes per draw
- **Gain:** 4.52 ms a frame uploads measured, 2,138 bufferData calls, 3.8 MB; Buffer::unlock crossings 3.79 ms overlap with it. Saving is PERF-BUFFERS' to state
- **Effort:** M
- **Risk:** overwriting data still in use: ring size
- **Owner or related work:** PERF-BUFFERS
- **Where:** G/draw/Buffers.inc:35-55; ledger GFX-041
- **Recommendation:** modernise

### <a name="port-20"></a>PORT-20: Dynamic vertex buffer limited to 4 MB

**Still makes sense: partly** · Limit

- **Why:** Reason unknown for the number; the native D3D9 layer also has a fixed-size dynamic buffer.
- **Does the reason still hold:** Only a wrap-around size. 3.8 MB a frame is close to one full turn per frame.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** sized by PERF-BUFFERS with its ring
- **Must stay the same:** drawn vertices
- **How to prove it:** stall counter
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-BUFFERS
- **Where:** G/draw/Buffers.inc:88
- **Recommendation:** modernise

### <a name="port-21"></a>PORT-21: Read all indices of a draw to find the lowest and highest vertex

**Still makes sense: no** · Port

- **Why:** Counted: WebGL wants 0xffff to mean restart, and some draws need the range for the base offset; D3D9 passes the range in the call.
- **Does the reason still hold:** For static index lists the answer never changes.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** PERF-CPU patch 04: remember the result per buffer range.
- **Must stay the same:** drawn triangles
- **How to prove it:** index comparison
- **Gain:** inside Web::indexed 2.57 ms a frame measured
- **Effort:** S
- **Risk:** cache must reset when the buffer is written
- **Owner or related work:** PERF-CPU
- **Where:** G/draw/Buffers.inc:219-226
- **Recommendation:** modernise

### <a name="port-22"></a>PORT-22: Rewrite the vertex data or offsets because WebGL2 has no base-vertex draw

**Still makes sense: partly** · Port

- **Why:** Counted: D3D9 DrawIndexedPrimitive has a base vertex; WebGL2 has not, except as an extension.
- **Does the reason still hold:** Needed without the extension; where the browser offers WEBGL\_draw\_instanced\_base\_vertex\_base\_instance it disappears.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** test for the extension at start; keep the present way as the fallback
- **Must stay the same:** drawn vertices
- **How to prove it:** pixel match on both ways
- **Gain:** not known: number of rebased draws not counted
- **Effort:** M
- **Risk:** extension not offered by default in all browsers
- **Owner or related work:** PERF-BUFFERS
- **Where:** G/draw/Buffers.inc:232-238; ledger GFX-043
- **Recommendation:** modernise

### <a name="port-23"></a>PORT-23: Switch all 13 vertex inputs off, set defaults and on again for each draw, with one shared vertex array object

**Still makes sense: no** · Port

- **Why:** Inferred: a direct translation of SetStreamSource and SetVertexDeclaration.
- **Does the reason still hold:** Four attribute calls account for 105,636 of 270,243 calls a frame.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** PERF-CPU patch 07: one array object per buffer and layout pair
- **Must stay the same:** inputs at each draw
- **How to prove it:** trace comparison
- **Gain:** 105,636 calls counted; by the replay working about 8.6 ms at most, not all removable; belongs to PERF-CPU's total
- **Effort:** M
- **Risk:** object count when buffers move
- **Owner or related work:** PERF-CPU
- **Where:** G/draw/Buffers.inc:140-186
- **Recommendation:** modernise

### <a name="port-24"></a>PORT-24: Reference counts on buffer objects

**Still makes sense: yes** · Port

- **Why:** Stated: the terrain sorter may still hold a vertex buffer that lived on the stack.
- **Does the reason still hold:** Real lifetime rule of the native engine.
- **If it changed, a player would notice:** Crash or missing ground.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Buffers.inc:27-30
- **Recommendation:** keep

### <a name="port-25"></a>PORT-25: At most two vertex streams

**Still makes sense: yes** · Limit

- **Why:** Counted: native callers use one or two streams.
- **Does the reason still hold:** No caller needs more.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Buffers.inc:127
- **Recommendation:** keep

### <a name="port-26"></a>PORT-26: Create and delete a buffer and a vertex array object for each cloud draw

**Still makes sense: no** · Port

- **Why:** Unknown.
- **Does the reason still hold:** Object creation is a trip to the graphics process each time.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** PERF-CPU patch 06 keeps one pair.
- **Must stay the same:** cloud picture
- **How to prove it:** pixel match
- **Gain:** not separately measured; 8 sky draws a frame
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** G/draw/DrawCloud.inc
- **Recommendation:** modernise

## Shader programs

### <a name="port-27"></a>PORT-27: Translate the shipped D3D shader code to WebGL shader text while the game runs, and link on first use

**Still makes sense: partly** · Port

- **Why:** Counted: assets hold D3D assembly and bytecode only; native hands them to the driver.
- **Does the reason still hold:** The translation is needed, the moment is not: the asset set is fixed, so the text can be made in the build and linked during loading.
- **If it changed, a player would notice:** Fewer hitches when a new surface first appears.
- **Modern way:** Make a list of shader pairs from real sessions, link them during the loading screen, use KHR\_parallel\_shader\_compile so linking does not block; see perf-fanout/shaders.
- **Must stay the same:** program text byte for byte
- **How to prove it:** compare text made ahead with text made at run time
- **Gain:** about 97 links a session at about 4.7 ms each = about 456 ms of hitches moved, not removed. No change to a steady frame
- **Effort:** M
- **Risk:** a missed pair links late as today
- **Owner or related work:** SHADERS / GPU lane
- **Where:** G/translator; G/program/SwgProgram.cpp
- **Recommendation:** modernise

### <a name="port-28"></a>PORT-28: Add the alpha-test discard to all programs, chosen by a setting

**Still makes sense: partly** · Port

- **Why:** Counted: D3D9 alpha test is a state, WebGL has none.
- **Does the reason still hold:** Discard can stop the graphics card from skipping hidden pixels early, also for surfaces that never use it.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** PERF-GPU 01-alpha-form: two forms, chosen by state
- **Must stay the same:** cut-out edges
- **How to prove it:** pixel match
- **Gain:** PERF-GPU owns the figure
- **Effort:** S
- **Risk:** twice the programs for some pairs
- **Owner or related work:** PERF-GPU
- **Where:** G/program/tail.inc
- **Recommendation:** modernise

### <a name="port-29"></a>PORT-29: Shift by half a pixel and flip the picture in every vertex program

**Still makes sense: yes** · Port

- **Why:** Counted: D3D9 puts pixel centres on whole numbers, WebGL on halves.
- **Does the reason still hold:** Rule of the two systems.
- **If it changed, a player would notice:** Blurred user interface, shifted edges.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/program/SwgProgram.cpp:113 (uRaster)
- **Recommendation:** keep

### <a name="port-30"></a>PORT-30: Find a program by walking a linked list

**Still makes sense: no** · Port

- **Why:** Unknown.
- **Does the reason still hold:** With about 97 programs and 4,070 binds a frame it is up to about 395,000 steps.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** carry the record in the caller, or a small index table
- **Must stay the same:** program chosen
- **How to prove it:** trace comparison
- **Gain:** not known; inside Web::prepare 9.01 ms, not split
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** G/program/SwgProgram.cpp:107, 164, 185
- **Recommendation:** modernise

### <a name="port-31"></a>PORT-31: Treat pixel shader 2.0 material inputs by table of names

**Still makes sense: yes** · Limit

- **Why:** Counted: ported from the native file unchanged.
- **Does the reason still hold:** It is the asset contract.
- **If it changed, a player would notice:** Wrong material inputs.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Shaders.inc; native ShaderImplementationPassPixelShader
- **Recommendation:** keep

### <a name="port-32"></a>PORT-32: Compile graphics maths without fused multiply-add (-ffp-contract=off)

**Still makes sense: yes** · Port

- **Why:** Stated: exact match with the native results.
- **Does the reason still hold:** Wasm has no such instruction in the plain set, so it costs nothing.
- **If it changed, a player would notice:** Tiny position differences between passes, visible as flicker.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G build.sh
- **Recommendation:** keep

### <a name="port-145"></a>PORT-145: Vertex programs are translated from the text in the player's own game files

**Still makes sense: yes** · Port

- **Why:** The player's own files hold the vertex programs as text. `VertexSource.inc` translates that text, assembler and HLSL, with its include files. The 12 terrain programs keep the port's own version.
- **Before:** a table of 306 prepared translations, found by checksum. It was exact for the shipped files, but could not be published and refused every new or modded program.
- **What a player notices:** a modded vertex program draws. With bump mapping off, holograms are less see-through in the middle, as the original text has it (`ui_membrane_color2_ps11.vsh`).
- **How it was proven:** 15,360 inputs for each of the 306 programs against the prepared version: one differs (above), the others by rounding at most (under 0.000002). The passes of one effect land on the same bits.
- **Risk:** a text with a construct the translator does not know. It is named in the log.
- **Where:** G/translator/VertexSource.inc, Vertex.cpp, Terrain.inc; G/draw/Ahead.inc (own thread at start)
- **Recommendation:** keep

### <a name="port-146"></a>PORT-146: Pixel programs are translated from the real D3D byte code, and anything unknown is refused

**Still makes sense: yes** · Port

- **Why:** Counted: strict checks of operation, modifier and length. Refusing rather than guessing keeps errors visible (inferred).
- **Does the reason still hold:** The shipped pixel programs come as byte code, so this one can be general.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/translator/Pixel.cpp and the ps\_1\_1/1\_4 part
- **Recommendation:** keep

### <a name="port-147"></a>PORT-147: One common head for vertex programs: 68 constants, five point lights, two sun lights, sky and ground light, fog, and all eight texture outputs always written

**Still makes sense: partly** · Port

- **Why:** Counted: it copies the fixed constant layout of the D3D9 renderer, so one upload suits every program.
- **Does the reason still hold:** The layout is needed. Writing outputs that the pixel program never reads may cost a little on the graphics card; it was not measured.
- **If it changed, a player would notice:** nothing
- **Modern way:** write only the texture outputs that the paired pixel program reads
- **Must stay the same:** picture identical to the bit
- **How to prove it:** compare captures; time the graphics card on one dense plant view
- **Gain:** not known: not measured
- **Effort:** M
- **Risk:** more program variants to link
- **Owner or related work:** RENDER-ARCH
- **Where:** G/translator/Vertex.cpp (common head)
- **Recommendation:** modernise only if a measurement shows a cost

### <a name="port-148"></a>PORT-148: Guards for zero lengths and division by zero in vertex programs, but not in translated pixel programs

**Still makes sense: unknown** · Port

- **Why:** D3D gives the largest number for 1/0 (note in the vertex head). Why pixel programs lack the same guard is unknown.
- **Does the reason still hold:** WebGL leaves 1/0 and the direction of a zero vector to the graphics card. It could show as a black or bright dot; no case was found or looked for in pictures.
- **If it changed, a player would notice:** Possibly fewer stray dots; not known.
- **Modern way:** use the same guard as in the vertex head
- **Must stay the same:** all other pixels
- **How to prove it:** feed zero to nrm and rcp in a small program and compare with native
- **Gain:** correctness, not speed
- **Effort:** S
- **Risk:** one more comparison per operation
- **Owner or related work:** GFX-RENDER
- **Where:** G/translator/Vertex.cpp; G/translator/Pixel.cpp (nrm, rcp)
- **Recommendation:** modernise, only if a test shows a difference from native

### <a name="port-149"></a>PORT-149: Constants are written into the program text with nine digits, and all 32 temporaries start at zero

**Still makes sense: yes** · Port

- **Why:** Nine digits restore a 32-bit number exactly (counted). Starting values avoid undefined results (inferred).
- **Does the reason still hold:** No cost expected after the browser compiler has run; not measured.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/translator/Pixel.cpp
- **Recommendation:** keep

### <a name="port-150"></a>PORT-150: Alpha is rounded to 0..255 before the alpha test

**Still makes sense: yes** · Port

- **Why:** Counted: the D3D9 test works on eight-bit values, so cut-out leaf edges match.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/translator/Pixel.cpp (tail)
- **Recommendation:** keep

## Textures and format conversion

### <a name="port-33"></a>PORT-33: Unpack compressed textures in our code when the size is not a power of two, not a multiple of 4, or the texture is 3D

**Still makes sense: partly** · Port

- **Why:** Counted: WebGL compressed upload has stricter size rules than D3D9.
- **Does the reason still hold:** WebGL2 with s3tc allows sizes that are not powers of two; the multiple-of-4 rule is real. Affected textures were not counted.
- **If it changed, a player would notice:** Nothing if done exactly.
- **Modern way:** Allow non-power-of-two sizes with the compressed path, after a check in each browser
- **Must stay the same:** texel values
- **How to prove it:** decode both ways and compare
- **Gain:** not known; saves memory 4 to 8 times for each affected texture
- **Effort:** S
- **Risk:** driver differences in decoding: small colour change possible, so prove it
- **Owner or related work:** GPU lane
- **Where:** G/draw/Textures.inc:32-34; ledger GFX-034
- **Recommendation:** modernise

### <a name="port-34"></a>PORT-34: Reorder colours from ARGB to RGBA on the game thread for uncompressed textures

**Still makes sense: partly** · Port

- **Why:** Counted: D3D9 stores BGRA in memory; WebGL2 has no BGRA upload.
- **Does the reason still hold:** The reorder is needed; the thread is not. It adds to the hitch when new textures appear.
- **If it changed, a player would notice:** Fewer hitches.
- **Modern way:** PERF-STREAM: unpack and reorder on a helper thread, upload on the game thread
- **Must stay the same:** texel values and mip sizes
- **How to prove it:** byte comparison
- **Gain:** PERF-STREAM owns the figure; affects hitches, not the steady frame
- **Effort:** M
- **Risk:** texture appears one frame later if done carelessly
- **Owner or related work:** PERF-STREAM
- **Where:** G/draw/Textures.inc:103-141
- **Recommendation:** modernise

### <a name="port-35"></a>PORT-35: Ask for errors after each texture upload

**Still makes sense: no** · Port

- **Why:** Inferred: development check.
- **Does the reason still hold:** Each query stops the game until the graphics process has answered.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** only in test builds
- **Must stay the same:** textures
- **How to prove it:** test build still checks
- **Gain:** about 0.34 ms each measured in the scene, per upload
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** G/draw/Textures.inc:42, 113, 136
- **Recommendation:** modernise

### <a name="port-36"></a>PORT-36: Two temporary framebuffers for each copy from a target to a texture

**Still makes sense: partly** · Port

- **Why:** Unknown.
- **Does the reason still hold:** Two copies a frame were counted, so it is small.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** keep the pair
- **Must stay the same:** copied picture
- **How to prove it:** pixel match
- **Gain:** not known, small
- **Effort:** S
- **Risk:** low
- **Owner or related work:** GPU lane
- **Where:** G/draw/Textures.inc:142-160
- **Recommendation:** modernise

### <a name="port-37"></a>PORT-37: Texture memory budget reported as 256 MB, with quality steps at 40 and 100 MB

**Still makes sense: yes** · Limit

- **Why:** Counted: native asks the card and lowers defaults on small cards.
- **Does the reason still hold:** Any answer over 100 MB gives full quality, so the constant is harmless here.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Api.inc; clientGraphics SetupClientGraphics.cpp:107-123
- **Recommendation:** keep

### <a name="port-38"></a>PORT-38: Convert volume and render-target formats that WebGL2 lacks to the nearest larger one

**Still makes sense: yes** · Port

- **Why:** Counted for the main formats.
- **Does the reason still hold:** No other choice without extensions; larger, not smaller.
- **If it changed, a player would notice:** Banding if made smaller.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Pixels.inc
- **Recommendation:** keep

### <a name="port-151"></a>PORT-151: Own unpacker for each of the old picture formats, 16-bit colours included

**Still makes sense: yes** · Port

- **Why:** Counted: rows for DXT1 to DXT5, 4444, 1555, 565, 888, alpha-only and grey. WebGL2 stores these as eight-bit colour here, and compressed upload has size rules.
- **Does the reason still hold:** The formats belong to the shipped art. The only cost question is where the work runs, see the entry on colour reordering.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Pixels.inc
- **Recommendation:** keep

### <a name="port-152"></a>PORT-152: DXT2 and DXT4 are treated as DXT3 and DXT5

**Still makes sense: yes** · Port

- **Why:** Counted. The formats differ only in whether colour is already multiplied by alpha; the stored bits are read the same way.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Pixels.inc (block, s3format)
- **Recommendation:** keep

### <a name="port-153"></a>PORT-153: Picture data is converted when a lock names another format than the stored one

**Still makes sense: yes** · Port

- **Why:** Stated in the file: D3D9 converts on unlock, WebGL2 accepts only the matching type.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/TextureUpload.h
- **Recommendation:** keep

## Post passes and error checks

### <a name="port-39"></a>PORT-39: Ask WebGL for errors inside the river, contact-shadow and colour-grade passes

**Still makes sense: no** · Port

- **Why:** Inferred: development checks that shipped.
- **Does the reason still hold:** Each query waits for the graphics process.
- **If it changed, a player would notice:** Nothing except speed.
- **Modern way:** Compile glCheck to nothing in release; keep it in test builds.
- **Must stay the same:** pass results
- **How to prove it:** same picture; trace has no getError
- **Gain:** 4.7 ms a frame measured (river path 2.23, contact 0.68, copy 0.38). An earlier run gave 8.6 ms. Part of the wait may move to the next waiting call
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** River.inc/RiverDepth.inc drawWaterQuadrant, Contact::publish, Grade::stageCheck, copyPrimary
- **Recommendation:** modernise

### <a name="port-40"></a>PORT-40: Copy the depth picture twice for two passes

**Still makes sense: no** · Port

- **Why:** Counted.
- **Does the reason still hold:** One copy can serve both when nothing is drawn in between.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** perf-fanout/gpu/patches/02-depth-copy.patch
- **Must stay the same:** depth values
- **How to prove it:** pixel match
- **Gain:** PERF-GPU owns the figure
- **Effort:** S
- **Risk:** draw order between the passes
- **Owner or related work:** PERF-GPU
- **Where:** Contact.inc and RiverDepth.inc
- **Recommendation:** modernise

### <a name="port-41"></a>PORT-41: Apply brightness and contrast (gamma) with a full-screen pass

**Still makes sense: yes** · Port

- **Why:** Stated: a web page cannot set the monitor gamma table.
- **Does the reason still hold:** No browser way to do it otherwise.
- **If it changed, a player would notice:** The brightness slider would do nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Gamma.inc
- **Recommendation:** keep; could be joined with the grade pass, after proof

### <a name="port-42"></a>PORT-42: Save all touched state before a post pass and restore it after

**Still makes sense: partly** · Port

- **Why:** Counted: the game assumes its own state is still set.
- **Does the reason still hold:** The rule is right; doing it by asking WebGL is not (patch 02).
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Contact, Grade, River
- **Recommendation:** keep; reads go away with PERF-CPU patch 02

### <a name="port-154"></a>PORT-154: Screenshots use our own TGA, BMP and JPEG writers

**Still makes sense: yes** · Port

- **Why:** Stated: native calls a D3DX function and libjpeg 6b; this copies their settings. JPEG bytes may differ slightly.
- **Does the reason still hold:** Runs only on a screenshot.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Capture.inc
- **Recommendation:** keep

## Renderer interface

### <a name="port-43"></a>PORT-43: Say that hardware mouse cursor is not supported, and draw the cursor in the frame

**Still makes sense: no** · Port · [Question 25](README.md#decisions-for-akilleez)

- **Why:** Counted: WebGL has no cursor call.
- **Does the reason still hold:** The browser can show an image cursor itself (CSS cursor). Drawn in the frame, the pointer moves only as fast as the frame rate; native moves it independently.
- **If it changed, a player would notice:** The pointer would follow the hand at once, as in native.
- **Modern way:** Turn the game cursor image into a CSS cursor, when it changes.
- **Must stay the same:** cursor pictures, hot spot, size
- **How to prove it:** screenshot of each cursor against native
- **Gain:** no frame time; pointer delay of up to a frame (about 100 to 200 ms in the lab scene) removed
- **Effort:** M
- **Risk:** size limit 128 pixels and screen scaling
- **Owner or related work:** INPUT lane
- **Where:** G/draw/Api.inc; ledger INP-04
- **Recommendation:** modernise: this restores native behaviour

### <a name="port-44"></a>PORT-44: Hardware instancing left out (null entry)

**Still makes sense: no** · Limit

- **Why:** Counted: native has the entry; drawing many copies in one call.
- **Does the reason still hold:** Drawing calls are the expensive part in the browser, more so than on native.
- **If it changed, a player would notice:** Nothing if exact.
- **Modern way:** RENDER-ARCH instanced flora design
- **Must stay the same:** order and shading of plants
- **How to prove it:** pixel match
- **Gain:** RENDER-ARCH estimate: about 48 to 41 ms as one late step
- **Effort:** L
- **Risk:** blending order
- **Owner or related work:** RENDER-ARCH
- **Where:** G/draw/Api.inc:168-169; ledger GFX-028
- **Recommendation:** modernise

### <a name="port-45"></a>PORT-45: Index buffer optimiser does nothing

**Still makes sense: partly** · Port

- **Why:** Counted: native calls a D3DX helper to reorder triangles for the card.
- **Does the reason still hold:** Reordering helps only vertex work; it is not the limit here (inferred from the graphics time split).
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Api.inc; ledger GFX-032
- **Recommendation:** keep

### <a name="port-46"></a>PORT-46: Performance marker counters kept

**Still makes sense: partly** · Port

- **Why:** Counted: native marks sections for a Windows profiling tool.
- **Does the reason still hold:** No tool reads them in the browser; they only count.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Api.inc:154-156
- **Recommendation:** keep: cost is a counter

### <a name="port-47"></a>PORT-47: No user clip planes and no wireframe

**Still makes sense: yes** · Port

- **Why:** Counted: WebGL2 lacks both in the core.
- **Does the reason still hold:** Wireframe is a debug view. A search of the client sources finds clip-plane calls only inside Graphics and the renderers, with no game caller.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** G/draw/Api.inc
- **Recommendation:** keep

## Build and memory

### <a name="port-48"></a>PORT-48: Let the memory grow while running, 256 MB at the start

**Still makes sense: partly** · Port

- **Why:** Counted: the game uses about 760 MB in the lab scene and more on a full visit.
- **Does the reason still hold:** Growing is needed. With shared growing memory each JavaScript glue function must check whether its view is old.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Start with a size that covers normal play, so growth is rare; keep growth on.
- **Must stay the same:** maximum memory
- **How to prove it:** count growths
- **Gain:** the check costs 0.23 to 0.36 ms a frame measured; a larger start does not remove the check, only the growth pauses. Growth pause time not known
- **Effort:** S
- **Risk:** higher reserve on small machines
- **Owner or related work:** BUILD
- **Where:** build-app.sh; NOTES.md; ledger BH-14
- **Recommendation:** modernise

### <a name="port-49"></a>PORT-49: 64-bit addresses in the browser build

**Still makes sense: yes** · Port

- **Why:** Stated: Akilleez decided wasm64 only; matches the native 64-bit client.
- **Does the reason still hold:** Decided. The price is a conversion of each pointer passed to JavaScript.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Lower the number of crossings instead (PERF-CPU patches); pass offsets once for ring buffers
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Gain:** the conversion helper costs 1.23 ms a frame measured, and falls with the number of calls
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** build flags -sMEMORY64=1
- **Recommendation:** keep

### <a name="port-50"></a>PORT-50: Run the whole game, drawing included, on one worker thread

**Still makes sense: yes** · Port

- **Why:** Stated in NOTES.md: the page thread may not block, and native code waits and sleeps.
- **Does the reason still hold:** Still the right base. The next step is to split drawing from the game.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Gain:** RENDER-ARCH estimate for the drawing worker: about 86 to 75 ms
- **Effort:** L
- **Risk:** order of effects
- **Owner or related work:** RENDER-ARCH
- **Where:** PROXY\_TO\_PTHREAD, OFFSCREENCANVASES\_TO\_PTHREAD
- **Recommendation:** keep; RENDER-ARCH studies a separate drawing thread

### <a name="port-51"></a>PORT-51: Eight ready-made worker threads, more made on demand

**Still makes sense: partly** · Port

- **Why:** Inferred: enough for the loader, sound, network and clock threads.
- **Does the reason still hold:** Helper threads for texture unpacking or animation will need more. One is spent on a clock check of no use here.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** count threads after the helper-thread work lands; size to it
- **Must stay the same:** start order
- **How to prove it:** thread list
- **Gain:** none by itself
- **Effort:** S
- **Risk:** a thread made late needs the page thread to be free
- **Owner or related work:** BUILD
- **Where:** build flags (pool 8, not strict)
- **Recommendation:** modernise

### <a name="port-52"></a>PORT-52: Debug checks (asserts) still compiled in

**Still makes sense: no** · Port

- **Why:** Counted: native Release leaves them out; ours keeps them.
- **Does the reason still hold:** They run in code paths that native never pays for.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** build with NDEBUG as native Release does
- **Must stay the same:** behaviour when an assert has a side effect: check first
- **How to prove it:** BUILD lane test list
- **Gain:** the BUILD lane owns the figure
- **Effort:** S
- **Risk:** an assert that hides work
- **Owner or related work:** BUILD
- **Where:** M/logs/perf-fanout/build/ndebug
- **Recommendation:** modernise

### <a name="port-53"></a>PORT-53: Optimisation level O2

**Still makes sense: partly** · Port

- **Why:** Counted: 23.47 MB at O2, 29.2 MB at O3.
- **Does the reason still hold:** Matches native /O2. O3 costs download size, and texture unpacking was about 1.8 times slower at O3 in one run.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** build flags; perf-fanout/build
- **Recommendation:** keep until the BUILD lane has a frame-time result

### <a name="port-54"></a>PORT-54: Old template library (STLport 4.5.3) as in the native client

**Still makes sense: yes** · Port

- **Why:** Stated: every library failed on modern library assumptions.
- **Does the reason still hold:** Container order and hash order follow it, and those reach draw order and file order.
- **If it changed, a player would notice:** Risk of different order of drawing and lists.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** M/NOTES.md
- **Recommendation:** keep

### <a name="port-55"></a>PORT-55: 16-bit wide characters

**Still makes sense: yes** · Limit

- **Why:** Counted: Windows wchar\_t is 16 bits, and data and network text use it.
- **Does the reason still hold:** Data format.
- **If it changed, a player would notice:** Broken text.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** build flags
- **Recommendation:** keep

### <a name="port-56"></a>PORT-56: Native wasm exceptions instead of JavaScript ones

**Still makes sense: yes** · Port

- **Why:** Stated in NOTES.md.
- **Does the reason still hold:** The cheapest way that keeps C++ exceptions.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** build flags
- **Recommendation:** keep

### <a name="port-57"></a>PORT-57: Allocator without the owner record

**Still makes sense: yes** · Port

- **Why:** Stated: the record cost time and memory on every allocation.
- **Does the reason still hold:** Native Release has none either.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** build flags; M/NOTES.md
- **Recommendation:** keep

### <a name="port-58"></a>PORT-58: One megabyte of stack

**Still makes sense: yes** · Port

- **Why:** Counted: Windows default for a program.
- **Does the reason still hold:** Same as native; a stack pause (JSPI) does not copy it.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** build flags
- **Recommendation:** keep

## Files and archives

### <a name="port-59"></a>PORT-59: Read game archives in ranges over local HTTP, waiting for each answer

**Still makes sense: partly** · Port

- **Why:** Stated: the native call is a blocking disk read and archives must not be copied into memory; it runs in a worker, where waiting is allowed.
- **Does the reason still hold:** The blocking shape matches native. The transport costs about 1 ms per call where a warm disk read costs microseconds.
- **If it changed, a player would notice:** Shorter loading, fewer hitches.
- **Modern way:** Keep archives in the browser private file system (OPFS) and read them directly; the proposal is M/proposed/p12-opfs, blocked on a design decision.
- **Must stay the same:** bytes
- **How to prove it:** hash check per archive
- **Gain:** about 13,000 requests in one run counted; an older run had 60,000 calls at about 1 ms at load. Saving = most of that wait, exact figure not known
- **Effort:** L
- **Risk:** disk space twice; browser may delete storage
- **Owner or related work:** FILES
- **Where:** sharedFile/src/linux/OsFile.cpp:278-340
- **Recommendation:** modernise

### <a name="port-60"></a>PORT-60: Cache of 64 KiB blocks, 96 MiB in total, with up to 512 KiB read ahead

**Still makes sense: yes** · Port

- **Why:** Stated: it replaces the Windows page cache; without it one frame took 46.6 s with 11,173 misses.
- **Does the reason still hold:** Needed as long as reads go over HTTP. Windows would use all free memory; 96 MiB is our choice.
- **If it changed, a player would notice:** Longer loads without it.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** sharedFile/src/linux/OsFile.cpp:347-359, 689-722
- **Recommendation:** keep; the size could be tested with a load trace

### <a name="port-61"></a>PORT-61: Retry a failed read for about 9 seconds before giving up

**Still makes sense: yes** · Port

- **Why:** Stated: native stops only on a real disk error, and a restarting gateway is temporary.
- **Does the reason still hold:** Right for this transport.
- **If it changed, a player would notice:** The game would stop on a short gateway restart.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** sharedFile/src/linux/OsFile.cpp:303-333
- **Recommendation:** keep

### <a name="port-62"></a>PORT-62: Loose file and archive catalogue checked at start and sealed

**Still makes sense: yes** · Port

- **Why:** Stated: one immutable table per module, so a look-up needs no request.
- **Does the reason still hold:** Turns a missing-file check into a memory look-up.
- **If it changed, a player would notice:** Slower loads.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** ArchiveVfs.h; boot.mjs:58
- **Recommendation:** keep

### <a name="port-63"></a>PORT-63: Player files live in memory and are written through to browser storage

**Still makes sense: partly** · Port

- **Why:** Stated: native writes are finished when the file closes; browser storage is asynchronous.
- **Does the reason still hold:** Works. Every open, stat, read and write of these files still visits the page thread.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** OPFS with direct handles in the worker (FILES-15/16, blocked on design)
- **Must stay the same:** files after a sudden tab close
- **How to prove it:** existing journal tests
- **Gain:** about 1.4 ms per visit measured under load; visits per frame are few
- **Effort:** L
- **Risk:** storage migration
- **Owner or related work:** FILES
- **Where:** wasm/userfs/library\_swg\_userfs.js; ledger FILES-14 to 17
- **Recommendation:** modernise

### <a name="port-64"></a>PORT-64: A change counter lets file look-ups skip the page thread

**Still makes sense: yes** · Port

- **Why:** Stated: avoid one trip per look-up.
- **Does the reason still hold:** Good pattern; the config watcher should use it too (next entry).
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** library\_swg\_userfs.js; OsFile.cpp
- **Recommendation:** keep

### <a name="port-65"></a>PORT-65: Check twice a second whether nextgen.cfg changed on disk

**Still makes sense: partly** · Port

- **Why:** Stated: live reload of nextgen.cfg while the game runs.
- **Does the reason still hold:** Native: a stat costs microseconds, keep. Browser: each check is a trip to the page thread, and the file can only change through our own file layer.
- **If it changed, a player would notice:** Nothing; live reload still works.
- **Modern way:** In the browser compare the userfs change counter first, and call stat only when it moved.
- **Must stay the same:** reload within half a second after a change
- **How to prove it:** change the file in a test; count proxied calls
- **Gain:** 0.494 ms a frame on average measured, as pauses of about 1.36 ms twice a second. Not in any lane list
- **Effort:** S
- **Risk:** low
- **Owner or related work:** FILES (new)
- **Where:** ClientMain.cpp:101, 224-228; NextGenConfig.cpp:1548
- **Recommendation:** modernise

### <a name="port-66"></a>PORT-66: Windows path rules: ignore upper and lower case, drive letters, name-sorted folder lists

**Still makes sense: yes** · Port

- **Why:** Stated: files were named for NTFS, and list order reaches the user interface.
- **Does the reason still hold:** Contract with the data.
- **If it changed, a player would notice:** Missing files, other list order.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Kernel.cpp:1505-1596, 2296
- **Recommendation:** keep

### <a name="port-67"></a>PORT-67: Flush every WriteFile

**Still makes sense: yes** · Port

- **Why:** Stated: another reader must see the bytes at once, as on Windows.
- **Does the reason still hold:** Correct; writes are rare in play once the trace switches are off.
- **If it changed, a player would notice:** Lost log lines or saves.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Kernel.cpp:1875; ledger W32-09
- **Recommendation:** keep

## Time, sleep and waiting

### <a name="port-68"></a>PORT-68: GetTickCount moves in steps of 15.625 ms

**Still makes sense: yes** · Port

- **Why:** Stated: a 1 ms clock changed when the UDP library sends again. At 5% loss: browser 2,528 ms, native with Windows steps 3,023 ms, plain Wine 1,478 ms.
- **Does the reason still hold:** The original reason was the Windows timer interrupt (64 a second). It holds now for the server: it keeps the resend timing the server has always seen.
- **If it changed, a player would notice:** Other network behaviour on bad lines.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Kernel.cpp:169-175; M/NOTES.md "Decision 2026-12-21"
- **Recommendation:** keep

### <a name="port-69"></a>PORT-69: Pretend the machine started one hour earlier

**Still makes sense: yes** · Port

- **Why:** Stated: small tick values overflow a subtraction and look like empty time stamps; the UDP library wants more than 45 s of uptime.
- **Does the reason still hold:** A page really does start at zero.
- **If it changed, a player would notice:** Failed first connection.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Kernel.cpp:93-105
- **Recommendation:** keep

### <a name="port-70"></a>PORT-70: Round Sleep and timeGetTime to the timer period; the client asks for 10 ms for its lifetime

**Still makes sense: yes** · Port

- **Why:** Stated: as Windows does. The 10 ms request comes from the UI library; its reason is unknown.
- **Does the reason still hold:** Needed for equal pacing. With a frame limit of 144 a wait of 10 ms is longer than a frame, so the limiter spins instead.
- **If it changed, a player would notice:** Uneven motion.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Kernel.cpp:213-302; UISystemDependancies.cpp:19
- **Recommendation:** keep

### <a name="port-71"></a>PORT-71: High-resolution counter fixed at 10 MHz

**Still makes sense: yes** · Port

- **Why:** Stated: the value Windows 10 has used since version 1607.
- **Does the reason still hold:** Same as native today.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Kernel.cpp:145
- **Recommendation:** keep

### <a name="port-72"></a>PORT-72: A thread measures the clock speed again each second, at the highest priority

**Still makes sense: no** · Limit · [Question 3](README.md#decisions-for-akilleez)

- **Why:** Inferred: processors that changed speed made the old counter unreliable. The code comment only says "periodically calibrated clock frequency".
- **Does the reason still hold:** It slows game time in the browser. It takes a wait to be exactly 1,000 ms, but our wait ends at the next 10 ms step, so it lasts about 1,010 ms. By reading and a small model, game time runs at 0.990 of real time all the time, about 1 percent slow (0.985 if the 10 ms timer request were not active). Worst case: after a long stall of this thread the next second of game time almost stands still, so one stall loses at most about 1 s; the model lost 0.83 s for a 5 s stall and 0.98 s for 60 s. It never runs fast. On top comes the loss of part-milliseconds ([KEEP-01](feel-and-preservation.md#keep-01)). Real Windows is not known: its waits may end at other moments.
- **If it changed, a player would notice:** Movement, animation and cooldowns about 1 percent faster than now in the browser, probably not noticeable.
- **Modern way:** pass clockUsesRecalibrationThread=false in the browser start code (it is a code setting, not a cfg key)
- **Must stay the same:** movement speed as judged by the server: at full rate the client still moves at the allowed speed, and the server allows 3 percent more
- **How to prove it:** Joint test proposed to the preservation audit (with [KEEP-01](feel-and-preservation.md#keep-01)). Clients: browser, native on real Windows, native under Proton. Each frame log the raw counter, its frequency, the frequency Clock uses, Clock::frameTime, Clock::getFrameStartTime and the AlterScheduler tick; each second GetTickCount64 and an independent wall clock. 600 s standing still at a fixed cap, 600 s in a heavy scene, one run with a forced 5 s stall; browser runs repeated with the thread off. A = Clock seconds / wall seconds (this thread). B = scheduler seconds / Clock seconds (lost milliseconds). World speed = A x B. Resolution 0.1 percent (0.6 s in 600 s). Expected by reading: A 0.990 with the thread, 1.000 without. Native A of 1.000 means a browser bug to fix; native A near 0.99 means it joins the clock question for Akilleez
- **Gain:** frees one worker thread; no frame time claimed
- **Effort:** S
- **Risk:** game speed changes by the present drift
- **Owner or related work:** WIN32 (new)
- **Where:** sharedFoundation Clock.cpp:59, 117-118, 227, 495-520 (same file as native); switched on in SetupSharedFoundation.cpp:330; our wait in Win32Kernel.cpp waitObjects
- **Recommendation:** modernise if native runs at 1.000; ask Akilleez if native is slow as well

### <a name="port-73"></a>PORT-73: Frame limit of 144 by spinning, sleeping only when more than 2 ms remain

**Still makes sense: partly** · Limit

- **Why:** Counted: Windows sleeps are coarse, so the last part is spun.
- **Does the reason still hold:** Native: fine. Browser: with one pause per screen refresh the browser does the pacing. The present scene never reaches the limit.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** drop out of the limiter when the frame pause is used
- **Must stay the same:** no more than 144 frames
- **How to prove it:** frame time log
- **Gain:** none at present speeds
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-LOOP
- **Where:** Clock.cpp; ClientMain.cpp:297; hd-v29/user.cfg:33-34
- **Recommendation:** modernise

### <a name="port-74"></a>PORT-74: Longest frame counted as one second

**Still makes sense: yes** · Experience

- **Why:** Inferred: after a long pause the world should not jump further than a second.
- **Does the reason still hold:** Also right in the browser, where a hidden tab may stall. After a stall, game time falls behind wall time by the rest.
- **If it changed, a player would notice:** Jumps after a stall.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** hd-v29/user.cfg:33-34 (minFrameRate 1.0)
- **Recommendation:** keep

## Threads, locks and memory calls

### <a name="port-75"></a>PORT-75: Critical sections rebuilt on atomic words, sleeping when taken

**Still makes sense: yes** · Port

- **Why:** Stated: the page thread may not sleep, so it spins; game threads sleep after a short spin.
- **Does the reason still hold:** Follows the browser rule exactly.
- **If it changed, a player would notice:** Hangs.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Kernel.cpp; Win32User.cpp:36-84 (W32-38)
- **Recommendation:** keep

### <a name="port-76"></a>PORT-76: A lock around the vertex layout look-up on each terrain queue entry

**Still makes sense: partly** · Port

- **Why:** Inferred: the table may be filled by a loading thread.
- **Does the reason still hold:** The entries never change after they are made, so the pointer can be kept by the caller.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** keep the descriptor pointer in the buffer; lock only when adding
- **Must stay the same:** layout chosen
- **How to prove it:** thread test
- **Gain:** 0.53 ms a frame measured, native cost unknown
- **Effort:** S
- **Risk:** lifetime of the table
- **Owner or related work:** PERF-CPU (new)
- **Where:** ArchiveMutex.cpp; SystemVertexBuffer::lookupDescriptor
- **Recommendation:** modernise

### <a name="port-77"></a>PORT-77: Thread priorities only recorded

**Still makes sense: yes** · Port

- **Why:** Counted: browsers offer no thread priority.
- **Does the reason still hold:** Nothing to map to.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Kernel.cpp:928
- **Recommendation:** keep

### <a name="port-78"></a>PORT-78: One wake-up signal per waiting thread

**Still makes sense: yes** · Port

- **Why:** Stated: waking all waiters was wasteful.
- **Does the reason still hold:** Right.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Kernel.cpp:445 (W32-04)
- **Recommendation:** keep

### <a name="port-79"></a>PORT-79: Tell the game it has 12,288 MB, and purge at 11,059 MB

**Still makes sense: partly** · Port

- **Why:** Stated: 75% of memory as native, limited by the 16 GiB maximum.
- **Does the reason still hold:** A tab on a small machine can be closed by the browser far earlier. The page reads a rough device memory figure and it is limited by the browser.
- **If it changed, a player would notice:** Nothing on a large machine.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Kernel.cpp:2916+ (W32-13)
- **Recommendation:** keep; test on a machine with 8 GB

### <a name="port-80"></a>PORT-80: Reserve and commit memory in one step

**Still makes sense: yes** · Port

- **Why:** Counted: wasm memory has no reserve step.
- **Does the reason still hold:** No other choice.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Kernel.cpp (W32-14)
- **Recommendation:** keep

### <a name="port-177"></a>PORT-177: Read-only file mapping, one shared heap, and "not supported" for stopping a running thread

**Still makes sense: yes** · Port

- **Why:** Stated beside each: the browser has one flat memory and cannot stop a thread from outside.
- **Does the reason still hold:** No caller in the game needs more, according to the notes in the file.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** sharedFoundation/src/linux/Win32Kernel.cpp:882, 3024-3043, 4158, 4296
- **Recommendation:** keep

## Windows, messages, mouse and keyboard

### <a name="port-81"></a>PORT-81: Empty the whole message queue once at the start of each frame

**Still makes sense: yes** · Limit

- **Why:** Counted: the Windows pattern of that time.
- **Does the reason still hold:** Ordering of keys, mouse and text depends on it. Input delay equals the frame time, so a faster frame helps, not a new queue.
- **If it changed, a player would notice:** Changed key order.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** sharedFoundation Os.cpp Os::update
- **Recommendation:** keep

### <a name="port-82"></a>PORT-82: Page events go into lock-free rings that the game reads; nothing waits for the page

**Still makes sense: yes** · Port

- **Why:** Stated: no round trip per event.
- **Does the reason still hold:** The best shape for a browser.
- **If it changed, a player would notice:** Delayed input.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** dinput\_web.cpp; library\_swg\_dinput.js
- **Recommendation:** keep

### <a name="port-83"></a>PORT-83: Input buffer of 512 events

**Still makes sense: yes** · Limit

- **Why:** Reason unknown; native value.
- **Does the reason still hold:** A 1,000 Hz mouse in a 200 ms frame gives about 200 to 400 axis events (working: 1 or 2 axes), so it fits, but frames over about 256 ms could lose some.
- **If it changed, a player would notice:** Lost mouse movement in long hitches, as in native.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** DirectInput.cpp cms\_maxBufferedEventCount
- **Recommendation:** keep; same rule as native

### <a name="port-84"></a>PORT-84: Poll game pads on each page refresh, even when none is connected

**Still makes sense: partly** · Port

- **Why:** Counted: browsers give no button events for pads.
- **Does the reason still hold:** Needed only when a pad is present.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** start polling on the gamepadconnected event
- **Must stay the same:** pad found when plugged in or pressed
- **How to prove it:** pad test
- **Gain:** about 0.2 ms per page refresh, on the page thread, not in the game frame
- **Effort:** S
- **Risk:** some browsers announce a pad only after a press: same as now
- **Owner or related work:** INPUT
- **Where:** library\_swg\_dinput.js (SWG\_GAMEPAD\_POLL)
- **Recommendation:** modernise

### <a name="port-85"></a>PORT-85: Measure the canvas position on every mouse move

**Still makes sense: no** · Port

- **Why:** Inferred: the layout may have changed.
- **Does the reason still hold:** A resize or scroll event says when it changed.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** keep the rectangle until a layout event
- **Must stay the same:** pointer position
- **How to prove it:** click test after resizing
- **Gain:** not known, page thread only
- **Effort:** S
- **Risk:** missed layout change
- **Owner or related work:** INPUT (INP-12)
- **Where:** Win32User.cpp; ledger INP-12
- **Recommendation:** modernise

### <a name="port-86"></a>PORT-86: Set the window title, cursor shape and focus with calls that wait for the page

**Still makes sense: partly** · Port

- **Why:** Stated in part: Windows calls return a result.
- **Does the reason still hold:** They are rare; a call without waiting would do for the title.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** send the title without waiting
- **Must stay the same:** title text
- **How to prove it:** title check
- **Gain:** about 1.4 ms per call under load; frequency per frame about zero
- **Effort:** S
- **Risk:** low
- **Owner or related work:** WIN32
- **Where:** Win32User.cpp:1370, 2781, 3580, 3711
- **Recommendation:** modernise

### <a name="port-87"></a>PORT-87: Mouse speed-up of Windows not applied to page movement

**Still makes sense: yes** · Port

- **Why:** Stated: page movement is already sped up by the system, so it would count twice.
- **Does the reason still hold:** Correct for pages.
- **If it changed, a player would notice:** Too fast pointer or camera.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32User.cpp:2498; library\_swg\_dinput.js (INP-05/06)
- **Recommendation:** keep

### <a name="port-88"></a>PORT-88: Wait up to 250 ms for the clipboard

**Still makes sense: partly** · Port

- **Why:** Counted: the browser answers later, Windows at once.
- **Does the reason still hold:** Paste is rare. An event-driven paste would not wait.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32User.cpp:3409-3417
- **Recommendation:** keep

### <a name="port-89"></a>PORT-89: Heartbeat words for the page to see that the game is alive

**Still makes sense: yes** · Port

- **Why:** Stated: page can tell a hang from a long load.
- **Does the reason still hold:** A few memory writes.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32User.cpp:1782
- **Recommendation:** keep

### <a name="port-90"></a>PORT-90: Full screen and mouse lock wait for a click

**Still makes sense: yes** · Port

- **Why:** Counted: browser security rule.
- **Does the reason still hold:** Cannot be changed.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** library\_swg\_win32.js; ledger BH-08
- **Recommendation:** keep

### <a name="port-155"></a>PORT-155: Message boxes stop the game thread until the player answers

**Still makes sense: yes** · Port

- **Why:** Counted: native stops as well. The page shows its own box and the text also goes to the error stream.
- **Does the reason still hold:** While it is open no network answers are sent, as on native.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** sharedFoundation/src/linux/Win32User.cpp:4701 and following
- **Recommendation:** keep

### <a name="port-156"></a>PORT-156: Text input for Chinese, Japanese and Korean is written but switched off

**Still makes sense: no** · Port

- **Why:** Unknown why it is off; the ledger lists it as open.
- **Does the reason still hold:** The code exists; players who need such input cannot type it.
- **If it changed, a player would notice:** Players could type Chinese, Japanese and Korean in chat, as on native.
- **Modern way:** set SWG\_IME from the page when the player's layout has an input method
- **Must stay the same:** ordinary typing, shortcuts and the order of key messages
- **How to prove it:** type in chat with a Japanese input method on both clients; repeat the ordinary key tests
- **Gain:** function, not speed
- **Effort:** M
- **Risk:** the clause marks and the candidate list are incomplete
- **Owner or related work:** INPUT
- **Where:** Win32User.cpp:4123-4200; boot.mjs (SWG\_IME is never set); ledger INP-26, BH-10
- **Recommendation:** modernise: this restores native behaviour

### <a name="port-157"></a>PORT-157: Characters outside the Western code page arrive as "?"

**Still makes sense: partly** · Port

- **Why:** The message is the one-byte ANSI kind that the game asks for (counted); the page always uses code page 1252 here.
- **Does the reason still hold:** Right for Western Windows. On a Russian or Polish Windows native would use that code page, and the kernel layer already chooses one by language.
- **If it changed, a player would notice:** Correct letters for players with other languages.
- **Modern way:** use the same code page as the kernel layer (Win32Kernel.cpp:3353)
- **Must stay the same:** Western typing
- **How to prove it:** type the letters of code pages 1250 and 1251 on native and in the browser
- **Gain:** function, not speed
- **Effort:** S
- **Risk:** fonts may lack the letters
- **Owner or related work:** INPUT
- **Where:** Win32User.cpp TranslateMessage; ledger INP-21
- **Recommendation:** modernise: this restores native behaviour

### <a name="port-158"></a>PORT-158: Pop-up menus of Windows report "dismissed"

**Still makes sense: yes** · Port

- **Why:** Stated: only a debug menu uses them.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32User.cpp:3286, 3393-3405
- **Recommendation:** keep

### <a name="port-159"></a>PORT-159: Screen mode list made up from common sizes at 60 Hz

**Still makes sense: yes** · Port

- **Why:** The browser does not tell the list of modes (inferred).
- **Does the reason still hold:** A monitor with 144 Hz is still listed as 60; the drawing rate does not depend on it.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32User.cpp:2392
- **Recommendation:** keep

### <a name="port-160"></a>PORT-160: Timers fire at most every 10 ms, and a resize is reported finished after 250 ms of quiet

**Still makes sense: yes** · Port

- **Why:** The first is the Windows minimum (counted). The second replaces "mouse button released", which a page does not see (inferred).
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32User.cpp (SetTimer, size messages)
- **Recommendation:** keep

### <a name="port-161"></a>PORT-161: Browser keys such as F12 and copy and paste stay with the browser

**Still makes sense: yes** · Port

- **Why:** Stated: the page cannot or should not take them.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** library\_swg\_win32.js
- **Recommendation:** keep

### <a name="port-162"></a>PORT-162: Save the player files when the page is hidden or closed

**Still makes sense: yes** · Port

- **Why:** Stated: a page can be ended without warning, so the normal close path may never finish.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32User.cpp:4686-4694; ledger R2-FILES-01
- **Recommendation:** keep

## Registry, text drawing, debug output

### <a name="port-91"></a>PORT-91: Registry kept in memory and saved to a small file

**Still makes sense: yes** · Port

- **Why:** Stated in the file header.
- **Does the reason still hold:** Few keys, saved only after a change.
- **If it changed, a player would notice:** Lost settings.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Registry.cpp
- **Recommendation:** keep

### <a name="port-92"></a>PORT-92: Write each registry key read to the console once

**Still makes sense: no** · Port

- **Why:** Inferred: development aid.
- **Does the reason still hold:** No use to a player.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** only with a trace switch
- **How to prove it:** console check
- **Gain:** start-up only, not known, small
- **Effort:** S
- **Risk:** low
- **Owner or related work:** WIN32
- **Where:** Win32Registry.cpp
- **Recommendation:** modernise

### <a name="port-93"></a>PORT-93: Send debug text to the browser console

**Still makes sense: partly** · Port · [Question 34](README.md#decisions-for-akilleez)

- **Why:** Stated: the console stands in for the debugger; normal error output would make the game wait for the page.
- **Does the reason still hold:** On Windows with no debugger the text goes nowhere. How many lines a normal session makes was not counted.
- **If it changed, a player would notice:** Nothing; testers lose console text.
- **Modern way:** silent unless a debug switch is set
- **Must stay the same:** test logs stay available
- **How to prove it:** line count per minute
- **Gain:** not known
- **Effort:** S
- **Risk:** less evidence from player reports
- **Owner or related work:** WIN32 (W32-12, waiting for a decision)
- **Where:** Win32Kernel.cpp:3971-3988; ledger W32-12
- **Recommendation:** ask Akilleez

### <a name="port-94"></a>PORT-94: A complete text and bitmap drawing layer for one keyboard display

**Still makes sense: partly** · Port

- **Why:** Stated: only the Logitech G15 display code calls it, and its start sequence is followed as on Windows.
- **Does the reason still hold:** Never draws in play. Code size only.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Win32Gdi.cpp:1-38
- **Recommendation:** keep

### <a name="port-95"></a>PORT-95: Crash dump written as a call-stack text

**Still makes sense: yes** · Port

- **Why:** Counted: Windows minidumps do not exist here.
- **Does the reason still hold:** Only on a crash.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** DebugHelp.cpp
- **Recommendation:** keep

## Sound and movies

### <a name="port-96"></a>PORT-96: Mix all sound at 22,050 Hz and raise it to the device rate afterwards

**Still makes sense: partly** · Art · [Question 31](README.md#decisions-for-akilleez)

- **Why:** Stated: the game opened Miles at 22,050 Hz, 16 bit, stereo. The original reason for that rate is unknown (processor cost is likely, not proven).
- **Does the reason still hold:** The limit is gone, but the dull top end is how the game has always sounded.
- **If it changed, a player would notice:** Brighter sound, different from the original.
- **Must stay the same:** picture, sound, feel and server traffic
- **How to prove it:** not designed yet
- **Where:** GameAudio.cpp; M/NOTES-audio.md
- **Recommendation:** ask Akilleez; keep by default

### <a name="port-97"></a>PORT-97: Audio output in the browser audio thread, fed by one of our threads

**Still makes sense: yes** · Port

- **Why:** Stated: the older method runs on the busy page thread and crackled.
- **Does the reason still hold:** The right browser design.
- **If it changed, a player would notice:** Crackling.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** M/NOTES-audio.md
- **Recommendation:** keep

### <a name="port-98"></a>PORT-98: Place sounds with a table measured from Miles

**Still makes sense: yes** · Port

- **Why:** Stated: measured by listening to the output, not from its code.
- **Does the reason still hold:** Keeps left-right balance equal.
- **If it changed, a player would notice:** Sounds in other places.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** M/NOTES-audio.md
- **Recommendation:** keep

### <a name="port-99"></a>PORT-99: Decode music and movies without vector instructions

**Still makes sense: partly** · Port · [Question 35](README.md#decisions-for-akilleez)

- **Why:** Stated: bit-exact match with the reference.
- **Does the reason still hold:** A vector version can differ in the last bit, which nobody can hear, but the exact comparison would then need a tolerance.
- **If it changed, a player would notice:** Nothing audible or visible expected.
- **Modern way:** switch vector paths on, and accept a stated small tolerance
- **Must stay the same:** sound and picture within the tolerance
- **How to prove it:** largest sample and pixel difference
- **Gain:** not known: decode cost not measured
- **Effort:** S
- **Risk:** weaker proof
- **Owner or related work:** AUDIO/VIDEO
- **Where:** M/NOTES-audio.md, NOTES-video.md; ledger AV-13
- **Recommendation:** ask Akilleez

### <a name="port-100"></a>PORT-100: Read long sounds completely on the game thread before playing

**Still makes sense: no** · Port

- **Why:** Counted: replaces the Miles streaming reader.
- **Does the reason still hold:** Native reads in small parts; ours can cause a hitch.
- **If it changed, a player would notice:** Fewer hitches when music starts.
- **Modern way:** read on the sound thread in parts
- **Must stay the same:** start time and loop points
- **How to prove it:** sample comparison
- **Gain:** not known
- **Effort:** M
- **Risk:** start delay
- **Owner or related work:** AUDIO (AV-03)
- **Where:** clientAudio/src/win32/Audio.cpp:647-663; ledger AV-03
- **Recommendation:** modernise

### <a name="port-101"></a>PORT-101: Serve the movie player several times in each frame

**Still makes sense: no** · Limit

- **Why:** Stated: "this has to be done several times per frame for Bink to work correctly".
- **Does the reason still hold:** Bink is replaced by our player, which needs one call per frame. Without a movie the call returns at once.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** clientGame Game.cpp:1132, 1185, 1219, 1257, 1349
- **Recommendation:** keep: cost is five empty calls, and native source stays the same

### <a name="port-178"></a>PORT-178: Sound is raised from 22,050 to 48,000 Hz with a 48-point filter

**Still makes sense: yes** · Port

- **Why:** Counted: 48 points, cut-off 10.4 kHz, 512 positions. It is there to match the native output (stated in the file and notes).
- **Does the reason still hold:** Its time was not measured; it runs in the audio thread, not in the frame.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** clientAudio GameAudio.cpp:427-433
- **Recommendation:** keep

## Our animation and maths emulation

### <a name="port-102"></a>PORT-102: Imitate the processor setting that turns very small numbers into zero, inside skinning

**Still makes sense: partly** · Port

- **Why:** Stated: bit-exact result.
- **Does the reason still hold:** Such tiny numbers do not move a visible vertex. The check is paid per value.
- **If it changed, a player would notice:** Nothing expected.
- **Modern way:** leave it out in shipping, after showing that results differ only below 1e-30
- **Must stay the same:** vertex positions
- **How to prove it:** compare skinned vertices over the animation set
- **Gain:** not known; inside animation 5.30 ms a frame, not split
- **Effort:** S
- **Risk:** strict bit match is lost for those values
- **Owner or related work:** PERF-CPU (GU-34)
- **Where:** SwgWasmMxcsr.h (fillHardX64); ledger GU-34
- **Recommendation:** modernise

### <a name="port-103"></a>PORT-103: Use SSE2 calls translated to wasm vector code

**Still makes sense: yes** · Port

- **Why:** Counted: keeps the native x64 maths code unchanged.
- **Does the reason still hold:** Most calls map to one instruction. Some (approximate reciprocals, packed compares) do not; not counted.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** build flags msimd128, sse2
- **Recommendation:** keep

## Page and host

### <a name="port-104"></a>PORT-104: Draw at the size of the page instead of the 4K in the settings file

**Still makes sense: yes** · Port

- **Why:** Stated: 4K was drawn whatever the window size.
- **Does the reason still hold:** Same rule as native: draw at the window size. A full-screen 4K page is still 4K.
- **If it changed, a player would notice:** Nothing: one drawn pixel per screen pixel.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** boot.mjs:519-524
- **Recommendation:** keep

### <a name="port-105"></a>PORT-105: Start-up in fixed steps: settings, profile, archive list, then the game

**Still makes sense: partly** · Port

- **Why:** Stated in the file.
- **Does the reason still hold:** The order is needed for safety. Some steps could overlap with the wasm download; the split of the 37 to 51 s lab start was not redone here.
- **If it changed, a player would notice:** Shorter start.
- **Modern way:** download and compile while the profile and archive list load; link shaders during loading
- **Must stay the same:** same files mounted
- **How to prove it:** boot step timing
- **Gain:** not known
- **Effort:** M
- **Risk:** races
- **Owner or related work:** BOOT/HOST
- **Where:** boot.mjs:1-6, 399
- **Recommendation:** modernise

### <a name="port-106"></a>PORT-106: Local server accepts only the same machine

**Still makes sense: yes** · Port

- **Why:** Stated: a local gateway, not an open proxy.
- **Does the reason still hold:** Security.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** udp-relay.js:192-196; server.js:225-236; ledger NET-04
- **Recommendation:** keep

### <a name="port-107"></a>PORT-107: Fixed US keyboard layout

**Still makes sense: no** · Port

- **Why:** Unknown: a placeholder (inferred).
- **Does the reason still hold:** Native uses the player's layout. In Chromium the page can read the layout map.
- **If it changed, a player would notice:** Correct keys for players without a US keyboard.
- **Modern way:** read the layout from navigator.keyboard.getLayoutMap where offered, else ask
- **Must stay the same:** US players: no change
- **How to prove it:** key test for AZERTY and QWERTZ
- **Gain:** no frame time
- **Effort:** M
- **Risk:** wrong guess
- **Owner or related work:** INPUT (INP-19)
- **Where:** boot.mjs:815; ledger BH-09, INP-19
- **Recommendation:** modernise: this restores native behaviour

### <a name="port-163"></a>PORT-163: The 23 MB program is sent with "do not store", so it is fetched and compiled again at each start

**Still makes sense: partly** · Port

- **Why:** Counted: 23,501,178 bytes in the current build. Reason not stated; it makes sure a new build is never mixed with an old one (inferred).
- **Does the reason still hold:** The fetch is from the same machine. The larger cost is probably compiling, since a browser can keep compiled code only for a stored file (inferred, not measured).
- **If it changed, a player would notice:** A quicker second start.
- **Modern way:** serve the program under a name with its content hash and allow storing; leave everything else as it is
- **Must stay the same:** settings, archives and the page itself never stored; no mix of builds
- **How to prove it:** time module start twice with and without (the page already records moduleInitMs); swap the build and check the new one loads
- **Gain:** not known: start time was not split into fetch and compile
- **Effort:** S
- **Risk:** a wrong hash would keep an old build
- **Owner or related work:** FORK-HOST
- **Where:** lib/native-app.js (nativeHeaders: private, no-store; used for the app files)
- **Recommendation:** modernise

### <a name="port-164"></a>PORT-164: Only listed files are served; each file is checked to be unchanged before and after reading

**Still makes sense: yes** · Port

- **Why:** Stated (FILES-28): a file replaced during play must not give mixed data.
- **Does the reason still hold:** Costs a few file queries per request on the same machine.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** lib/native-app.js; server.js
- **Recommendation:** keep

### <a name="port-165"></a>PORT-165: Archive reads of at most 512 KiB with a random name instead of a path

**Still makes sense: yes** · Port

- **Why:** The random name keeps private paths out of the page (inferred); the size matches the read-ahead.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** lib/native-app.js; native-archive-handles.js
- **Recommendation:** keep

### <a name="port-166"></a>PORT-166: Most of server.js serves the older web client, not this build

**Still makes sense: partly** · Port

- **Why:** Counted: the native build uses the /native route and the UDP relay.
- **Does the reason still hold:** No cost to the native build in play. It is simply more to maintain.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** server.js (706 lines); native route is optional
- **Recommendation:** keep; splitting it is a tidying job for the host lane

## Sockets and relay

### <a name="port-108"></a>PORT-108: Carry each UDP packet in one WebSocket message through a local relay

**Still makes sense: yes** · Port

- **Why:** Stated: a browser cannot open UDP sockets. One socket each, bytes unchanged.
- **Does the reason still hold:** Between browser and relay it is on the same machine, so ordered delivery costs almost nothing. The real UDP path starts at the relay, so real loss still behaves as native. For a relay far away it would matter: a lost packet would hold up later ones.
- **If it changed, a player would notice:** Nothing locally.
- **Modern way:** For a remote relay: WebTransport datagrams
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Gain:** none locally
- **Effort:** L
- **Risk:** new host part
- **Owner or related work:** ask Akilleez only if a remote relay is planned
- **Where:** WasmWinsock.cpp; library\_swg\_winsock.js; udp-relay.js:1-14
- **Recommendation:** keep

### <a name="port-109"></a>PORT-109: Network traffic has its own thread

**Still makes sense: yes** · Port

- **Why:** Stated: page thread load, and timers in hidden tabs slowed to one a second.
- **Does the reason still hold:** Fixed a measured 1.4 ms round trip.
- **If it changed, a player would notice:** Disconnects in hidden tabs.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** library\_swg\_winsock.js (NET-07/08)
- **Recommendation:** keep

### <a name="port-110"></a>PORT-110: Socket receive space 64 KiB by default; the client asks for 4 MB, the relay grants 4 MiB

**Still makes sense: yes** · Limit

- **Why:** Stated: with the small system default only 166 of 400 packets in a burst survived a stall.
- **Does the reason still hold:** Slow frames make large space more useful than on native.
- **If it changed, a player would notice:** Missing or late objects after a stall.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** WasmWinsock.cpp; udp-relay.js:30-35 (R2-NET-03)
- **Recommendation:** keep

### <a name="port-111"></a>PORT-111: Reconnect after 100 ms up to 8 s; session resume is off

**Still makes sense: partly** · Port

- **Why:** Stated: a real UDP socket has no connection to lose.
- **Does the reason still hold:** A reconnect gives a new port, which the server treats as a stranger; resume needs a relay agreement.
- **If it changed, a player would notice:** A relay restart ends the session today.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** library\_swg\_winsock.js (NET-03, SWG\_UDP\_RESUME)
- **Recommendation:** keep; resume belongs to R2-NET lane

### <a name="port-112"></a>PORT-112: Relay limits: 64 sockets, 4,096 waiting packets, 4 MiB, 5 minutes idle

**Still makes sense: yes** · Port

- **Why:** Counted: guards against misuse.
- **Does the reason still hold:** Far above one client's need.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** udp-relay.js:20-37
- **Recommendation:** keep

## UDP library

### <a name="port-113"></a>PORT-113: Packets of at most 496 bytes

**Still makes sense: partly** · Experience

- **Why:** Partly stated: the library recommends 512 for clients. Why 496 is unknown; an old modem link size (576) is a likely ground, not proven.
- **Does the reason still hold:** Today 1,200 bytes would pass nearly everywhere, but both sides agree on the smaller value, so the server decides.
- **If it changed, a player would notice:** Nothing at the client alone.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** ConfigSharedNetwork.cpp:515-587; UdpLibrary.cpp:1839; UdpLibraryRelease.txt
- **Recommendation:** keep (server decides)

### <a name="port-114"></a>PORT-114: Join small messages for up to 50 ms before sending

**Still makes sense: partly** · Experience · [Question 33](README.md#decisions-for-akilleez)

- **Why:** Stated in the release notes: saves packet headers; the library advises 20 ms for clients ("more aggressive for client to server data generally"). The client never passes its setting, so the library default of 50 applies.
- **Does the reason still hold:** Header bytes no longer matter; delay does. The 20 ms advice was apparently never applied. The network step also runs only each 50 ms, so the two delays overlap.
- **If it changed, a player would notice:** Actions reach the server up to about 30 ms sooner at a high frame rate; at under 20 frames no change, since the check runs once per frame. The server would see: the same messages in the same order, in more and smaller packets, up to about 30 ms earlier.
- **Modern way:** pass maxDataHoldTime 20 in the client connection
- **Must stay the same:** message order and content
- **How to prove it:** packet log on the test server
- **Gain:** up to 30 ms delay, no frame time
- **Effort:** S
- **Risk:** server sees more, smaller packets
- **Owner or related work:** question
- **Where:** UdpLibrary.cpp:2283-2291; Connection.cpp:210-246
- **Recommendation:** ask Akilleez: more packets per second to the server

### <a name="port-115"></a>PORT-115: Client settings that never reach the library

**Still makes sense: no** · Limit

- **Why:** Counted: hold time, resend percent, history size, first pool size, error retry period and packet methods are copied for the server side only. Reason unknown (oversight is likely).
- **Does the reason still hold:** The keys exist in the cfg and do nothing for the client. Values used: 50 ms, 125 percent, 100 packets.
- **If it changed, a player would notice:** Nothing by itself.
- **Modern way:** copy the fields as Service.cpp does
- **Must stay the same:** present values as defaults
- **How to prove it:** packet log unchanged with defaults
- **Effort:** S
- **Risk:** low
- **Owner or related work:** question
- **Where:** Connection.cpp:210-246 against Service.cpp
- **Recommendation:** ask Akilleez: only with the hold-time question

### <a name="port-116"></a>PORT-116: Keep the last 100 packets for debugging

**Still makes sense: no** · Limit

- **Why:** Stated: 5 is advised for clients "to save memory on client".
- **Does the reason still hold:** 100 packets of about 0.5 KB is some 50 KB; irrelevant now either way.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** library default; UdpLibraryRelease.txt
- **Recommendation:** keep

### <a name="port-117"></a>PORT-117: Send again after average round trip x 125 percent + 500 ms, at most 5 s

**Still makes sense: partly** · Experience · [Question 33](README.md#decisions-for-akilleez)

- **Why:** Counted. The wide margin suits lines with uneven delay (modems, inferred); library default is 300.
- **Does the reason still hold:** On a 50 ms line the first resend comes after about 560 ms (50 x 1.25 + 500). Faster resending would hide loss better, but it changes server load and was tuned with the 15.6 ms clock.
- **If it changed, a player would notice:** Shorter freezes after a lost packet. The server would see: on lossy or uneven lines, more repeated guaranteed packets, which its copy of the library throws away and acknowledges again; no difference on a clean line.
- **Modern way:** lower the 500 to the library's 300 for the client only
- **Must stay the same:** nothing else
- **How to prove it:** loss test at 1 and 5 percent
- **Gain:** about 200 ms per lost packet, no frame time
- **Effort:** S
- **Risk:** more repeated packets to the server
- **Owner or related work:** question
- **Where:** UdpLibrary.cpp:3238-3239; ConfigSharedNetwork.cpp
- **Recommendation:** ask Akilleez

### <a name="port-118"></a>PORT-118: Give up a silent line after 600 s; keep-alive every 15 s

**Still makes sense: partly** · Experience

- **Why:** Stated for the base values: 46 s is just over three keep-alives. Why the client raises it to 600 s is unknown; long loading stalls are likely.
- **Does the reason still hold:** Useful in the browser, where a hidden tab may stall.
- **If it changed, a player would notice:** Earlier "disconnected" message if lowered.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** GameNetworkConnection.cpp onConnectionOpened; ConfigSharedNetwork.cpp
- **Recommendation:** keep

### <a name="port-119"></a>PORT-119: Up to 400 packets or 200 KB under way, 2 MB overflow limit

**Still makes sense: yes** · Limit

- **Why:** Counted. Library advice for clients is far smaller.
- **Does the reason still hold:** Large enough for today and matches the server.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** ConfigSharedNetwork.cpp:515-587
- **Recommendation:** keep

### <a name="port-120"></a>PORT-120: Two-byte check sum on each packet, simple scrambling and zlib packing

**Still makes sense: yes** · Limit

- **Why:** Stated: 2 bytes advised; scrambling only together with packing, since it spoils modem compression.
- **Does the reason still hold:** The protocol of the server. Cost: network and other game loop together 0.34 ms a frame.
- **If it changed, a player would notice:** Cannot connect.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** UdpLibrary; ManagerHandler
- **Recommendation:** keep

### <a name="port-121"></a>PORT-121: Compare clocks with the server every 45 s

**Still makes sense: yes** · Experience

- **Why:** Stated: "extremely important", it affects the server's movement checks.
- **Does the reason still hold:** Both sides still depend on it.
- **If it changed, a player would notice:** Rubber-banding.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** SetupSharedNetwork.cpp:46; UdpLibrary.cpp:2075-2100
- **Recommendation:** keep

### <a name="port-122"></a>PORT-122: Special handling of a clock answer after a stall

**Still makes sense: yes** · Limit

- **Why:** Stated: modem lines stall.
- **Does the reason still hold:** A slow browser frame causes the same kind of stall.
- **If it changed, a player would notice:** Wrong clock after a hitch.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** UdpLibrary.cpp:608-620
- **Recommendation:** keep

### <a name="port-123"></a>PORT-123: Network library runs inside the game loop, though a thread option exists

**Still makes sense: partly** · Experience · [Question 32](README.md#decisions-for-akilleez)

- **Why:** Stated: release notes ask for at least 20 services a second and mention the threaded version. Why the client leaves it off is unknown.
- **Does the reason still hold:** Native at 60 frames is fine. In the browser under 20 frames a second, answers to the server come late, which inflates the measured round trip.
- **If it changed, a player would notice:** Steadier connection in heavy scenes. The server would see: acknowledgements and clock answers about every 20 ms instead of once per frame, so a lower and steadier round trip. Game messages keep their content and are still made once per frame.
- **Modern way:** useNetworkThread=true in the browser build only
- **Must stay the same:** message order to the game
- **How to prove it:** round-trip log on the test server, loss test
- **Gain:** no frame time; answer delay from one frame (100 to 200 ms in the lab scene) to about 20 ms
- **Effort:** S
- **Risk:** thread safety of the old wrapper is not proven in our build; needs one worker
- **Owner or related work:** question
- **Where:** UdpLibraryMT.cpp:41-163; useNetworkThread=false, 20 ms
- **Recommendation:** ask Akilleez: the server sees other timing

## Client network loop and messages

### <a name="port-124"></a>PORT-124: Handle network traffic 20 times a second instead of each frame

**Still makes sense: partly** · Experience · [Question 32](README.md#decisions-for-akilleez)

- **Why:** Reason unknown; no comment. Equal to the 20 per second the UDP notes ask for (counted). Repository history would settle it.
- **Does the reason still hold:** Cost is no longer a reason: network and game loop take 0.34 ms. It adds up to 50 ms on receiving and sending. Under 20 frames a second it runs each frame anyway.
- **If it changed, a player would notice:** Other players and your own actions react up to 50 ms sooner in each direction at high frame rates; it may feel different. The server would see: the same messages, each up to 50 ms earlier, and quicker acknowledgements; perhaps more, smaller packets. Position messages keep their 0.2 s timer, so their number stays the same.
- **Modern way:** run each frame
- **Must stay the same:** message order
- **How to prove it:** timing log
- **Gain:** up to 50 ms each way at high frame rates; costs at most 0.34 ms a frame, working: whole group
- **Effort:** S
- **Risk:** position messages keep their own 0.2 s timer, so the server load hardly changes: to be shown
- **Owner or related work:** question
- **Where:** clientGame Game.cpp:366, 1213 (ms\_networkTimer)
- **Recommendation:** ask Akilleez

### <a name="port-125"></a>PORT-125: Handle received messages for at most 100 ms a frame, 1,024 in the queue

**Still makes sense: partly** · Experience

- **Why:** Inferred: avoid a frozen picture when many objects arrive.
- **Does the reason still hold:** Useful. In the browser 100 ms is half of a present frame.
- **If it changed, a player would notice:** Objects appear a little later or hitches grow.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** live.cfg; NetworkHandler.cpp:148-190
- **Recommendation:** keep

### <a name="port-126"></a>PORT-126: Slow unreliable messages down from 150 ms to as much as 10 s when nothing arrives

**Still makes sense: partly** · Experience · [Question 33](README.md#decisions-for-akilleez)

- **Why:** Counted: it doubles without received data in the window and halves on receipt; meant for a choked line (inferred).
- **Does the reason still hold:** A long browser frame can look like silence: with no traffic handled within the window, the pause doubles although the line is fine.
- **If it changed, a player would notice:** Fewer jumps of your own character as seen by others, during heavy frames. The server would see: more position messages during our long frames, up to the normal five a second, never more than a healthy client sends.
- **Modern way:** count silence only while the network is being served
- **Must stay the same:** server load on a truly bad line
- **How to prove it:** log the window during heavy frames
- **Gain:** not known: how often it triggers was not measured
- **Effort:** S
- **Risk:** low
- **Owner or related work:** question
- **Where:** GameNetworkConnection.cpp:27-28, 142-170, 215-250
- **Recommendation:** ask Akilleez

### <a name="port-127"></a>PORT-127: Hold back messages while a scene is being made

**Still makes sense: yes** · Experience

- **Why:** Counted: objects need the scene first.
- **Does the reason still hold:** Order rule.
- **If it changed, a player would notice:** Missing objects.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Game.cpp:328, 337
- **Recommendation:** keep

### <a name="port-128"></a>PORT-128: Ask for lag figures every 600 s

**Still makes sense: yes** · Limit

- **Why:** Unknown.
- **Does the reason still hold:** Costs nothing.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** ConfigClientGame.cpp:1130-1131
- **Recommendation:** keep

### <a name="port-129"></a>PORT-129: Use the UDP path although the settings default says TCP

**Still makes sense: yes** · Port

- **Why:** Counted: the client sets useTcp=false itself.
- **Does the reason still hold:** The server expects it, and our relay carries UDP.
- **If it changed, a player would notice:** Cannot connect.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** GameNetwork.cpp:339, 351; ConnectionManager.cpp:61
- **Recommendation:** keep

### <a name="port-167"></a>PORT-167: Positions of others arrive in steps of 0.25 m outdoors and 0.125 m in buildings, cut off rather than rounded

**Still makes sense: yes** · Experience

- **Why:** Counted: 16-bit numbers times 4 or 8, range 8,191 m and 4,095 m. Saving bandwidth is inferred.
- **Does the reason still hold:** It is the message format of the server.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** sharedNetworkMessages UpdateTransformMessage.cpp:89-141; UpdateTransformWithParentMessage.cpp:91-146
- **Recommendation:** keep

### <a name="port-168"></a>PORT-168: Facing of others in steps of about 3.6 degrees and speed in whole metres a second

**Still makes sense: yes** · Experience

- **Why:** Counted: one sixteenth of a radian. Saving bandwidth is inferred.
- **Does the reason still hold:** Message format of the server.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** same files: one signed byte each
- **Recommendation:** keep

### <a name="port-169"></a>PORT-169: Your own position is sent in full precision, about 28 bytes for place and direction

**Still makes sense: yes** · Experience

- **Why:** Counted: seven 32-bit numbers. The server checks this position (counted in the server code).
- **Does the reason still hold:** Message format of the server.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** MessageQueueDataTransform::pack; TransformArchive.h:83
- **Recommendation:** keep

### <a name="port-170"></a>PORT-170: Ship place, direction, speed and turn rate packed into a few bytes

**Still makes sense: yes** · Experience

- **Why:** Counted: 0.244 m steps within 8,000 m; one byte for each part of the direction. Saving bandwidth is inferred.
- **Does the reason still hold:** Message format of the server.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** sharedUtility Packed\*.h
- **Recommendation:** keep

## Own movement sent to the server

### <a name="port-130"></a>PORT-130: Send your position every 0.2 s, and a guaranteed one every 4 s

**Still makes sense: partly** · Experience

- **Why:** Reason unknown; five small messages a second suits a modem (inferred). The server checks movement against it.
- **Does the reason still hold:** Bandwidth would allow far more, but the server's checks and all other clients expect this rate.
- **If it changed, a player would notice:** Other players would see smoother motion, if the server passed it on.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** PlayerCreatureController.cpp:178-179, 1227-1415
- **Recommendation:** keep (server behaviour)

### <a name="port-131"></a>PORT-131: Send only when you moved or turned; otherwise once in 300 s, and 10 s after sitting down

**Still makes sense: yes** · Experience

- **Why:** Inferred: saves traffic.
- **Does the reason still hold:** Still sensible for the server.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** PlayerCreatureController.cpp:284, 294, 1350-1415
- **Recommendation:** keep

### <a name="port-132"></a>PORT-132: Stop players 512 m before the map edge

**Still makes sense: yes** · Experience

- **Why:** Stated: "cheese a glass wall".
- **Does the reason still hold:** The ground data ends there.
- **If it changed, a player would notice:** Falling off the map.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** PlayerCreatureController.cpp:1172
- **Recommendation:** keep

### <a name="port-133"></a>PORT-133: Ships send position, speed and turn rates at the same 0.2 s and 4 s

**Still makes sense: yes** · Experience

- **Why:** Reason unknown for the numbers; the turn rates allow prediction.
- **Does the reason still hold:** Fits the prediction on the other side.
- **If it changed, a player would notice:** Ships jump.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** PlayerShipController.cpp:70-71, 789-790
- **Recommendation:** keep

## Other players and creatures on screen

### <a name="port-134"></a>PORT-134: Walk others to their reported place; faster when behind, jump when too far (15 m or three times the running distance)

**Still makes sense: yes** · Experience

- **Why:** Counted: hides 0.2 s gaps.
- **Does the reason still hold:** The gaps still exist because the rate is unchanged.
- **If it changed, a player would notice:** Creatures jump or slide.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** RemoteCreatureController.cpp:300-620; warpTolerance 15
- **Recommendation:** keep

### <a name="port-135"></a>PORT-135: Smooth the walk-cycle speed of others by a fixed share per frame, not per second (0.8 for players, 0.98 for creatures; 0.75 when stopping at the goal)

**Still makes sense: partly** · Experience · [Question 1](README.md#decisions-for-akilleez)

- **Why:** Counted. A comment says the stopping figures trade running in place against sliding; the frame rate they were tuned for is unknown.
- **Does the reason still hold:** It drives the feet, not the place: position moves by speed x time, and the 0.75 applies only when the creature already stands exactly at its goal. Working for 0.98: 1/(0.02 x frames per second) gives 0.35 s at 144, 0.83 s at 60, 9 s at 5.5. Mounts with a player on them skip it.
- **If it changed, a player would notice:** Feet match the ground speed equally well at every frame rate; less running in place at low rates. Creatures stand in the same places as now.
- **Modern way:** raise the share to the power (frame time x reference rate)
- **Must stay the same:** positions; the look at the reference rate
- **How to prove it:** replay one movement log at 10, 30, 60, 144 frames; compare walk-cycle speed
- **Gain:** no frame time
- **Effort:** S
- **Risk:** the server sees no difference
- **Owner or related work:** question
- **Where:** RemoteCreatureController.cpp:470-513; same as [KEEP-20](feel-and-preservation.md#keep-20) and [KEEP-21](feel-and-preservation.md#keep-21)
- **Recommendation:** ask Akilleez: one question, asked by the preservation audit ([KEEP-20](feel-and-preservation.md#keep-20)/21)

### <a name="port-136"></a>PORT-136: Move remote ships toward a predicted place by twice the frame time

**Still makes sense: yes** · Experience

- **Why:** Counted: about 0.5 s smoothing.
- **Does the reason still hold:** Uses time, so it is nearly the same at each frame rate. At under 2 frames a second it becomes a jump.
- **If it changed, a player would notice:** Ships shake.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** RemoteShipController.cpp:127-262
- **Recommendation:** keep

### <a name="port-137"></a>PORT-137: Ignore ship positions that arrive late

**Still makes sense: yes** · Experience

- **Why:** Counted: compared by server time.
- **Does the reason still hold:** Right for unordered packets.
- **If it changed, a player would notice:** Ships jump back.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** RemoteShipController.cpp
- **Recommendation:** keep

### <a name="port-171"></a>PORT-171: Hover vehicles lean and float by a simple spring toward the ground ahead

**Still makes sense: yes** · Experience

- **Why:** Counted defaults: roll 2, pitch 3, height 4 per second, look ahead by speed. It avoids cutting into slopes (inferred).
- **Does the reason still hold:** Nearly independent of frame rate above about 6 frames a second. Turn rate is taken from one frame, so uneven frames add a little shake.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** sharedGame VehicleHoverDynamics.cpp; same as [KEEP-24](feel-and-preservation.md#keep-24)
- **Recommendation:** keep

### <a name="port-172"></a>PORT-172: Mounts and vehicles are set on the ground or water each frame

**Still makes sense: yes** · Experience

- **Why:** Stated in a note: snapping "needs to happen for all creatures"; it was only done for hover vehicles.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** clientGame CreatureController.cpp:300-335
- **Recommendation:** keep

### <a name="port-173"></a>PORT-173: Your own mount is moved by you, not by the prediction for others

**Still makes sense: yes** · Experience

- **Why:** Stated: riders and the player's mount must not follow late server positions.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** RemoteCreatureController.cpp:284-306
- **Recommendation:** keep

### <a name="port-174"></a>PORT-174: A vehicle with a minimum speed keeps rolling forward without input

**Still makes sense: yes** · Experience

- **Why:** Stated: "if we have no input but the vehicle must be moving, just push it along".
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** PlayerCreatureController.cpp:856
- **Recommendation:** keep

### <a name="port-175"></a>PORT-175: Shots of other ships start at the gun as you see it, and their speed is adjusted to end where the server says

**Still makes sense: yes** · Experience

- **Why:** Counted: start is the drawn position, end is the server path, speed is distance over life time. It hides the delay of the drawn ship (inferred).
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** clientGame ProjectileManager.cpp:766-843
- **Recommendation:** keep

### <a name="port-176"></a>PORT-176: The first frame of a shot does not count toward its life time

**Still makes sense: partly** · Experience

- **Why:** Unknown. The effect is that a shot lives up to one frame longer.
- **Does the reason still hold:** At low frame rates a shot flies one long frame further on screen. Whether hits are affected was not followed.
- **If it changed, a player would notice:** not noticeable at normal rates
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** clientGame Projectile.cpp:150-155
- **Recommendation:** keep

## Object updates and command queue

### <a name="port-138"></a>PORT-138: Object update clock of 1,000 steps a second

**Still makes sense: yes** · Limit

- **Why:** Stated: frame rates cannot exceed this.
- **Does the reason still hold:** The limit is 144. An object asking for the next moment wakes each frame.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** sharedObject AlterScheduler.cpp
- **Recommendation:** keep

### <a name="port-139"></a>PORT-139: No time budget for object updates in a frame

**Still makes sense: unknown** · Unknown · [Question 20](README.md#decisions-for-akilleez)

- **Why:** No budget found in this file; other files not all read.
- **Does the reason still hold:** A crowded place could use one, but it would change which creatures move in a frame.
- **If it changed, a player would notice:** Creatures far away would move less smoothly.
- **Must stay the same:** picture, sound, feel and server traffic
- **How to prove it:** not designed yet
- **Where:** sharedObject AlterScheduler.cpp
- **Recommendation:** ask Akilleez only if crowds prove slow: no crowd measurement exists

### <a name="port-140"></a>PORT-140: At most 16 commands waiting

**Still makes sense: yes** · Experience

- **Why:** Reason unknown; the server has its own queue.
- **Does the reason still hold:** Feel of combat queueing.
- **If it changed, a player would notice:** Longer action queues.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** ClientCommandQueue MAX\_QUEUED\_COMMANDS
- **Recommendation:** keep

### <a name="port-141"></a>PORT-141: Timed game events stand still when the window is not active

**Still makes sense: unknown** · Experience

- **Why:** Reason unknown.
- **Does the reason still hold:** Which events use it was not listed. In the browser "not active" is also any click outside the page.
- **If it changed, a player would notice:** Unknown.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** Game.cpp about 1195 (GameScheduler)
- **Recommendation:** keep; list the users of this scheduler first

## Launch settings that reach our build

### <a name="port-142"></a>PORT-142: Trace switches left on in the shipped HD settings: sceneGradeTrace=1 and riverTrace=1

**Still makes sense: no** · Port

- **Why:** Counted: tuning aids from the HD work. riverTrace is read only by the D3D9 renderer, so it has no effect in the browser.
- **Does the reason still hold:** sceneGradeTrace writes caster-geometry.log every 180 frames or on change, and adds a line to ramp.log whenever the light changes by a hundredth. In the browser each open, write and close visits the page thread.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** set both to 0 in the shipped cfg, native too
- **Must stay the same:** no other reader of the files: check the test tools first
- **How to prove it:** count file writes in a day cycle
- **Gain:** by working 3 visits x 1.4 ms = about 4 ms once per 180 frames, plus the same for each light step
- **Effort:** S
- **Risk:** test tools may read the files; also ramp.log grows without limit
- **Owner or related work:** HD cfg owner (new)
- **Where:** hd-v29/remaster\_gfx.cfg:78, 86; GroundScene.cpp:3294-3321; GroundEnvironment.cpp:1114-1128
- **Recommendation:** modernise

### <a name="port-143"></a>PORT-143: Measurement builds write the camera position to the error stream each frame

**Still makes sense: no** · Port

- **Why:** Counted: the text is in the measurement build and absent (0 matches) from the shipping candidate set5.
- **Does the reason still hold:** Not a player cost, but it makes our own figures too high.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** take 1.4 ms off existing prof-m2 figures, and gate the line in the lab set
- **Must stay the same:** camera record when asked for
- **How to prove it:** string check
- **Gain:** 1.4 ms a frame in lab figures only
- **Effort:** S
- **Owner or related work:** PERF-CPU (new)
- **Where:** lake03 offline-scene set linked into prof-m2; GroundScene::draw
- **Recommendation:** modernise

### <a name="port-144"></a>PORT-144: Miles speaker and device keys in the settings

**Still makes sense: no** · Limit

- **Why:** Counted: old sound library options.
- **Does the reason still hold:** Not read by our mixer.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** ClientAudio devMiles\* keys in user.cfg
- **Recommendation:** keep: harmless, native still reads them

### <a name="port-179"></a>PORT-179: Six detail settings stand under the wrong heading and are never read

**Still makes sense: no** · Limit

- **Why:** Counted: the client reads only allowMultipleInstances and verifyUpdateRanges under \[SwgClient\]. Probably copied from a forum recipe (inferred).
- **Does the reason still hold:** No loss: remaster\_gfx.cfg gives the same values under the right headings.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** hd-v29/user.cfg, second \[SwgClient\] block (forceHighDetailLevels, crossFadeEnabled, fadeInEnabled, plant distances, cameraFarPlane)
- **Recommendation:** keep; note it, so nobody edits the dead lines and wonders

### <a name="port-180"></a>PORT-180: nextgen.cfg is written by the options page but does not reach the settings reader

**Still makes sense: yes** · Limit

- **Why:** Stated: the native launcher does not pass it either.
- **Does the reason still hold:** Same as native.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** native-app.js (R2-HDNG-02/03/04); NOTES-audio.md
- **Recommendation:** keep

### <a name="port-181"></a>PORT-181: The player models of ten species are loaded at the start

**Still makes sense: yes** · Limit

- **Why:** Inferred: avoids a pause when the first player of a species appears.
- **Does the reason still hold:** More useful in the browser, where a read is slower.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** hd-v29/preload.cfg
- **Recommendation:** keep

## Voice chat, TCG, in-game web browser

### <a name="port-182"></a>PORT-182: Voice chat is absent

**Still makes sense: yes** · Limit

- **Why:** Akilleez does not want it (relayed by the coordinator).
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** ledger AV-30
- **Recommendation:** keep absent

### <a name="port-183"></a>PORT-183: The card game is absent

**Still makes sense: yes** · Limit

- **Why:** It is a separate Windows library, which a browser cannot load.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** ledger BH-18
- **Recommendation:** keep absent

### <a name="port-184"></a>PORT-184: The in-game web browser is absent

**Still makes sense: yes** · Limit

- **Why:** It is a separate Windows library, which a browser cannot load.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** all behaviour (no change proposed)
- **How to prove it:** no change, nothing to prove
- **Where:** ledger BH-17
- **Recommendation:** keep absent

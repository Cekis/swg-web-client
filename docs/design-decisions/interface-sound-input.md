# Interface, sound, effects and input

[Back to the overview](README.md). How to read an entry: [guide](README.md#how-to-read-the-full-record).

159 decisions. Still makes sense: 75 yes, 56 partly, 22 no, 6 unknown.

**Systems:** [Interface drawing](#interface-drawing) · [Text and names](#text-and-names) · [Radar, maps and 3D windows](#radar-maps-and-3d-windows) · [Chat and lists](#chat-and-lists) · [Sound](#sound) · [Particles and effects](#particles-and-effects) · [Input](#input) · [Options and detected defaults](#options-and-detected-defaults)

## Interface drawing

### <a name="uifx-01"></a>UIFX-01: The whole interface is rebuilt and redrawn every frame

**Still makes sense: partly** · Limit

- **What it does:** Every visible widget is walked on the processor each frame and turned into fresh corners in one streaming buffer. Nothing is kept from the frame before.
- **Why:** No comment gives a reason. The renderer has only one streaming buffer and no way to keep geometry, so redrawing is the only path the code offers.
- **Basis for the reason:** inferred
- **Original limit:** None written down.
- **Does the reason still hold:** Partly. It is simple and always correct, and the interface does change often. In native x64 it is probably affordable; in the browser every draw and upload costs more. The cost with the working interface is not measured: until R2-GU-01 no .ui script ran in the browser.
- **If it changed, a player would notice:** Nothing, if done correctly.
- **Modern way:** Keep the corners of unchanged windows and redraw only changed ones; the draw order must stay.
- **Must stay the same:** Order, position and colour of every quad; scripts and effects run at the same time
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** not known (no profile of the working interface exists)
- **Effort:** L
- **Risk:** high: missed changes would show as stale windows
- **Where:** CuiManager.cpp:845-939 (Render at :896); UIPage.cpp:1040-1090; CuiLayerRenderer.cpp:63-72,170-225
- **Recommendation:** Measure first, after R2-GU-01 is published. Then modernise only if the cost shows.

### <a name="uifx-02"></a>UIFX-02: Neighbouring pieces with the same texture share one draw

**Still makes sense: yes** · Experience

- **What it does:** A draw is sent only when the shape type, texture or depth changes. Order is never rearranged.
- **Why:** Interface pieces overlap and blend, so later ones must land on top; the code never sorts.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes, on both. Sorting by texture would change what is on top.
- **If it changed, a player would notice:** Windows and text could draw over each other wrongly.
- **Must stay the same:** the whole behaviour
- **Where:** CuiLayerRenderer.cpp:170-173,222-225,313-314,414-415
- **Recommendation:** Keep.

### <a name="uifx-03"></a>UIFX-03: Line and triangle batches stop at 500 corners

**Still makes sense: no** · Limit

- **What it does:** Lines and triangles are sent once 500 corners are queued (166 triangles). Rectangles have no such limit.
- **Why:** Reason unknown: no comment. The buffer check right beside it already protects against overflow. The original authors' notes would settle it.
- **Basis for the reason:** behaviour counted, reason unknown
- **Original limit:** 500 corners; the browser buffer allows 4 MB, about 149,000 corners of 28 bytes (set6-src/draw/Buffers.inc, getNumberOfLockableDynamicVertices).
- **Does the reason still hold:** No. The other check in the same line is enough on both.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Rely on the capacity test
- **Must stay the same:** Same triangles in the same order
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** Fewer draws only for round gauges, radar lines and similar shapes; count not known
- **Effort:** S
- **Risk:** low; line 472 has no capacity test and needs one added
- **Where:** CuiLayerRenderer.cpp:313,362,414,472
- **Recommendation:** Modernise: remove the 500 test and keep the capacity test.

### <a name="uifx-04"></a>UIFX-04: Buffer restarts when fewer than 128 corners are left

**Still makes sense: partly** · Limit

- **What it does:** The streaming buffer is thrown away and restarted when little room is left.
- **Why:** Streaming buffers were filled in stages and discarded when full (the "discard" argument in the code).
- **Basis for the reason:** counted
- **Original limit:** 128 corners
- **Does the reason still hold:** Partly. Right for D3D9. In the browser the set-6 renderer always reports 4 MB free, so the branch never triggers.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** CuiLayerRenderer.cpp:61-72
- **Recommendation:** Keep: harmless.

### <a name="uifx-05"></a>UIFX-05: The browser uploads each interface batch as a new buffer

**Still makes sense: partly** · Port

- **What it does:** Each batch calls glBufferData with only the bytes used.
- **Why:** The simplest faithful stand-in for D3D9's discard.
- **Basis for the reason:** counted
- **Does the reason still hold:** Partly. It is correct and sends no more than needed, but costs one allocation per batch. The perf-fanout buffers lane covers this path.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** One shared ring for streamed corners
- **Must stay the same:** Bytes and order
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** not known for the interface
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** PERF-BUFFERS
- **Where:** graphics/gfx-claude-render/sets/set6-src/draw/Buffers.inc (Buffer::unlock)
- **Recommendation:** Leave to the buffers lane.

### <a name="uifx-06"></a>UIFX-06: Each connected line strip creates its own buffer and draw

**Still makes sense: no** · Limit

- **What it does:** RenderLineStrip builds a new vertex buffer and issues its own draw every call.
- **Why:** The batcher has no strip type: the enum lists one but flushRenderQueue only warns on it (CuiLayerRenderer.cpp:41-43,579-592).
- **Basis for the reason:** counted
- **Does the reason still hold:** No. In the browser each call also creates and deletes a graphics buffer.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Expand to pairs in the normal batch
- **Must stay the same:** Same pixels, including the corners where segments meet
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** One draw and one buffer per strip; number of strips not known
- **Effort:** S
- **Risk:** low
- **Where:** CuiLayer\_EngineCanvas.cpp:460-532 (buffer at :497)
- **Recommendation:** Modernise: queue strips as separate line segments.

### <a name="uifx-07"></a>UIFX-07: Lines without a texture send the queue on every call

**Still makes sense: partly** · Limit

- **What it does:** Untextured lines flush whatever is queued before drawing.
- **Why:** Probably to change shader safely; no comment. The batcher already flushes when the shader differs.
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Partly. The first flush is needed on a shader change; later calls with the same shader do not need it.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Drop the explicit flush
- **Must stay the same:** Draw order
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Where:** CuiLayer\_EngineCanvas.cpp:269,400,479
- **Recommendation:** Modernise: let the batcher decide.

### <a name="uifx-08"></a>UIFX-08: Clipping is done by cutting shapes on the processor

**Still makes sense: yes** · Experience

- **What it does:** Rectangles and lines are cut to the window edge before queuing, instead of using a scissor rectangle.
- **Why:** It keeps windows with different edges in the same batch; a scissor change would force a draw each time.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Yes on both, and more so in the browser, where each extra call is dear.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** CuiLayer\_EngineCanvas.cpp:165-373
- **Recommendation:** Keep.

### <a name="uifx-09"></a>UIFX-09: Widgets are placed with a full matrix per corner on the processor

**Still makes sense: partly** · Limit

- **What it does:** Each widget pushes a copied state; each corner is multiplied by a 3x3 matrix; opacity and colour are multiplied down the tree.
- **Why:** Widgets may be rotated, scaled, faded or warped, and a single batch needs finished corners.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Partly. Finished corners still suit batching. Most widgets only move, so a cheaper path for "move only" gives the same numbers if the arithmetic matches.
- **If it changed, a player would notice:** Nothing if exact.
- **Modern way:** Fast path for translation and uniform scale
- **Must stay the same:** Exact corner positions
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** not known
- **Effort:** M
- **Risk:** rounding could shift text by a pixel
- **Where:** UICanvas.cpp (PushState, PopState, TransformFP); UIRenderHelper.cpp:27-122
- **Recommendation:** Modernise only if measured. Check rounding exactly.

### <a name="uifx-10"></a>UIFX-10: Half-pixel shift on every corner

**Still makes sense: yes** · Limit

- **What it does:** Every corner is moved by -0.5 pixel.
- **Why:** D3D9 places pixel centres half a pixel away from texture centres. The value and its use on finished screen positions show that.
- **Basis for the reason:** counted
- **Original limit:** -0.5 pixel
- **Does the reason still hold:** Yes in native x64 (still D3D9). In the browser the renderer must undo or honour the same rule; it reproduces D3D9 positions, so the pair must stay together.
- **If it changed, a player would notice:** Blurred text and icons if only one half changed.
- **Must stay the same:** the whole behaviour
- **Where:** CuiManager.cpp:325; CuiLayerRenderer.cpp:205,255,294
- **Recommendation:** Keep, unless both halves change together.

### <a name="uifx-11"></a>UIFX-11: Buttons in one page are drawn in three passes

**Still makes sense: yes** · Art

- **What it does:** All button backgrounds first, then icons, then labels.
- **Why:** Backgrounds of neighbouring buttons share a texture, so this groups them; it also puts icons above every background.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes. It helps batching and fixes the overlap order.
- **If it changed, a player would notice:** Overlapping buttons would stack differently.
- **Must stay the same:** the whole behaviour
- **Where:** UIRenderHelper.cpp:124-210
- **Recommendation:** Keep.

### <a name="uifx-12"></a>UIFX-12: Faint widgets fade faster below 20 % opacity

**Still makes sense: yes** · Experience

- **What it does:** Below 0.20 the widget's minimum opacity is scaled down so it can fade out fully.
- **Why:** Without it a widget with a minimum opacity could never vanish (follows from the formula).
- **Basis for the reason:** counted
- **Original limit:** 0.20
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Chat and HUD fades would stop short of invisible.
- **Must stay the same:** the whole behaviour
- **Where:** UIRenderHelper.cpp:43-52
- **Recommendation:** Keep.

### <a name="uifx-13"></a>UIFX-13: Unused interface textures are dropped after 10 seconds

**Still makes sense: no** · Limit

- **What it does:** A texture unused for more than 10 s and more than 300 frames is unloaded; every texture sheet is checked each frame.
- **Why:** Saving memory is the only effect of the code; no comment. Native x64's own memory budget is now up to 16 GB (WinMain.cpp:69-83).
- **Basis for the reason:** inferred
- **Original limit:** 10 s and 300 frames
- **Does the reason still hold:** No in native x64. In the browser memory matters more, but reloading costs a stall on the game thread.
- **If it changed, a player would notice:** Windows would open without a reload pause.
- **Modern way:** Longer timeout with a memory cap
- **Must stay the same:** Pictures and window contents
- **How to prove it:** Open, close and reopen every window; compare images; log reloads and texture memory
- **Gain:** Reload stalls avoided: not known. Extra memory: not known, needs a tally of interface textures
- **Effort:** S
- **Risk:** higher texture memory
- **Where:** CuiManager.cpp:228-229,806-826
- **Recommendation:** Modernise: keep sheets much longer, with a size budget; check once a second instead of each frame.

### <a name="uifx-14"></a>UIFX-14: One interface unit equals one texture pixel

**Still makes sense: partly** · Art · [Question 22](README.md#decisions-for-akilleez)

- **What it does:** A sheet's size in interface units is its pixel size, so all .ui coordinates assume the original art.
- **Why:** Layouts store source rectangles in pixels. 12,500 image styles depend on it (count of the unpacked .ui data).
- **Basis for the reason:** counted
- **Does the reason still hold:** Partly. The layouts are art and stay. But it stops sharper replacement art: a sheet at four times the size would draw the wrong part. Only loading screens have an exception.
- **If it changed, a player would notice:** Sharper icons at 4K, if Akilleez wants new or upscaled art.
- **Modern way:** Give any sheet a logical size, as loading screens already do
- **Must stay the same:** Layout and coordinates
- **How to prove it:** Same layout image with old art; bit equal
- **Gain:** none in speed
- **Effort:** M
- **Risk:** new art changes the look
- **Where:** CuiLayer\_TextureCanvas.cpp:70-107
- **Recommendation:** Ask Akilleez. The code change is small; the art is the real decision.

### <a name="uifx-15"></a>UIFX-15: Loading screens may use sheets four times larger

**Still makes sense: yes** · Art

- **What it does:** Only texture/loading/ sheets with a logical edge of 256 or 512 can be four times larger.
- **Why:** An HD addition, explained in the code comment and set in config.
- **Basis for the reason:** stated
- **Original limit:** 256 or 512, x4
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Loading pictures would be blurry or misplaced.
- **Must stay the same:** the whole behaviour
- **Where:** CuiLayer\_TextureCanvas.cpp:77-89
- **Recommendation:** Keep.

### <a name="uifx-16"></a>UIFX-16: The interface is enlarged as a whole at high resolution

**Still makes sense: partly** · Experience · [Question 22](README.md#decisions-for-akilleez)

- **What it does:** The game draws every window at a logical size and enlarges the picture. The shipped factor is 2.0 on native and in the browser, at every screen size.
- **Why:** The original layouts are for 1:1 pixels, too small at 4K. The scale is an HD addition.
- **Basis for the reason:** counted
- **Original limit:** A second 1.0 in nextgen.cfg:10 is a different setting that no code reads, so the two files do not conflict.
- **Does the reason still hold:** Partly. The scale is needed; stretching bitmap letters is the weak part.
- **If it changed, a player would notice:** Crisper letters if fonts were redrawn at the true size.
- **Modern way:** Fonts drawn at the final size with the same shapes and widths
- **Must stay the same:** Widths, wrapping and window sizes
- **How to prove it:** Compare text widths for every font and character; image review
- **Gain:** none in speed
- **Effort:** L
- **Risk:** letter shapes would change slightly
- **Where:** CuiManager.cpp:382; ConfigClientUserInterface.cpp:208; remaster\_gfx.cfg:73-74
- **Recommendation:** Keep 2.0. Ask Akilleez about sharper letters, and see the decision on the scale slider that does nothing.

### <a name="uifx-17"></a>UIFX-17: Names and speech bubbles are not enlarged

**Still makes sense: partly** · Experience · [Question 22](README.md#decisions-for-akilleez)

- **What it does:** Names over heads and bubbles are drawn before the scale is applied, so they stay at their pixel size.
- **Why:** Their positions come from the 3D view in real pixels; drawing them unscaled avoids converting. Whether small names were intended is not stated.
- **Basis for the reason:** counted
- **Does the reason still hold:** Partly. Positions are right, but at 4K names are half the relative size of the rest.
- **If it changed, a player would notice:** Larger, readable names at 4K.
- **Modern way:** Multiply the font size by the interface scale
- **Must stay the same:** Position over the head
- **How to prove it:** Image comparison at 1080p must be equal
- **Gain:** none in speed
- **Effort:** S
- **Risk:** changes the look at 4K
- **Where:** CuiManager.cpp:879-896
- **Recommendation:** Ask Akilleez. The name-size slider (0.25 to 4) is an existing workaround.

### <a name="uifx-18"></a>UIFX-18: The interface clock runs in 60 steps a second

**Still makes sense: yes** · Experience

- **What it does:** Fades, pulses, tooltips and typed-out text advance in whole ticks of 1/60 s; the counter credits a whole number of milliseconds (16 for one tick).
- **Why:** Layout files give speeds in ticks, so the length of a tick is fixed.
- **Basis for the reason:** counted
- **Original limit:** 60 per second
- **Does the reason still hold:** Yes. Above 60 frames a second animations still move in 60 steps, and rounding makes single ticks up to 4 % fast (16 ms instead of 16.67).
- **If it changed, a player would notice:** Different fade and pulse speed.
- **Must stay the same:** the whole behaviour
- **Where:** UIManager.cpp:425-450; UIText.cpp:984-989
- **Recommendation:** Keep. Smoother animation above 60 frames a second would be a question for Akilleez.

### <a name="uifx-19"></a>UIFX-19: A widget search under the mouse runs several times a frame

**Still makes sense: partly** · Limit

- **What it does:** The tree is searched on each tick, again when drawing the cursor, and again for tooltips and dragging.
- **Why:** The drag search is explained: contents can move under a still mouse, and the comment calls it expensive with a "todo: optimize".
- **Basis for the reason:** counted
- **Does the reason still hold:** Partly. The answer is needed each frame, but not more than once for the same position and state.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Reuse the result while nothing moved
- **Must stay the same:** Same widget found at the same moment
- **How to prove it:** Log widget under the mouse for a recorded session
- **Gain:** not known
- **Effort:** S
- **Risk:** stale result if a script moves a widget between searches
- **Where:** UIManager.cpp:469,515,606,648
- **Recommendation:** Modernise if measured.

### <a name="uifx-20"></a>UIFX-20: Up to 512 filler widgets and 11,264 references per object

**Still makes sense: partly** · Limit

- **What it does:** List fillers stop at 512; an assertion watches the reference count; 131,072 different names are allowed.
- **Why:** Guards against runaway layouts. The two last are only checks in debug builds.
- **Basis for the reason:** counted
- **Original limit:** 512; 11,264; 131,072
- **Does the reason still hold:** Partly. They are safety nets. No shipped screen was shown to reach them.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** UIComposite.cpp:70,1001; UIBaseObject.cpp:65-69,224; UILowerString.cpp:73,120
- **Recommendation:** Keep.

### <a name="uifx-21"></a>UIFX-21: Every window manager is updated every frame

**Still makes sense: partly** · Limit

- **What it does:** Message queues, windows, bubbles, damage numbers, combat text and the console are all updated each frame.
- **Why:** Simple central update; no reason stated.
- **Basis for the reason:** behaviour counted, reason unknown
- **Does the reason still hold:** Partly. Most return at once when idle, and only windows that ask for updates get them.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** CuiManager.cpp:745-845
- **Recommendation:** Keep unless a profile shows cost.

### <a name="uifx-22"></a>UIFX-22: Colour array half as long as it should be for plain white lines

**Still makes sense: no** · Limit

- **What it does:** When no colours are given, one colour per line is stored, but the drawing code reads two.
- **Why:** A mistake, not a decision. Identical in native.
- **Basis for the reason:** counted
- **Does the reason still hold:** No. It reads past the end of the array. Whether any screen uses this call without colours was not checked.
- **If it changed, a player would notice:** Possibly random line colours.
- **Modern way:** numLines \* 2
- **Must stay the same:** White lines
- **How to prove it:** Unit test of the call
- **Gain:** correctness, not speed
- **Effort:** S
- **Risk:** low
- **Owner or related work:** game-ui
- **Where:** CuiLayer\_EngineCanvas.cpp:445 against CuiLayerRenderer.cpp:341-398
- **Recommendation:** Modernise: insert twice the count. Report to the game-ui lane.

### <a name="uifx-110"></a>UIFX-110: Layouts are text files, parsed at start

**Still makes sense: yes** · Experience

- **What it does:** All windows come from 169 text files (17.0 MB in our merged copy). Each file is read once, even if several files name it.
- **Why:** Artists could edit windows without a programmer (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes. It is also what lets players and this project add their own windows. Parse time belongs to the loading study.
- **If it changed, a player would notice:** Custom interface files would stop working.
- **Must stay the same:** the whole behaviour
- **Where:** UILoader.cpp:134-180
- **Recommendation:** Keep the format.

### <a name="uifx-111"></a>UIFX-111: The loader can check for unused styles but the check is off

**Still makes sense: yes** · Limit

- **What it does:** A build switch prints styles nobody uses, with a list of known exceptions.
- **Why:** A tool for the original team (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes. Costs nothing when off.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** UILoader.cpp:19,500-560
- **Recommendation:** Keep.

### <a name="uifx-112"></a>UIFX-112: Window parts follow short packing codes

**Still makes sense: yes** · Experience

- **What it does:** Codes such as "a,f" say how a part grows or sticks when its window changes size. Old names stay as aliases.
- **Why:** Comment: aliases exist for backwards compatibility.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes. Every shipped layout depends on them.
- **If it changed, a player would notice:** Windows would lay out wrongly.
- **Must stay the same:** the whole behaviour
- **Where:** UIPacking.cpp:76,200-265
- **Recommendation:** Keep.

### <a name="uifx-113"></a>UIFX-113: Windows are laid out only when marked dirty

**Still makes sense: yes** · Experience

- **What it does:** A page packs its parts when something changed, and never inside its own packing.
- **Why:** Saves work and prevents endless loops (comment: prevent packing from stacking).
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes. It is the modern method too.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** UIPage.cpp:613-662
- **Recommendation:** Keep.

### <a name="uifx-114"></a>UIFX-114: Item grids are laid out by walking every visible cell

**Still makes sense: yes** · Experience

- **What it does:** Grid pages place cells one after another, from left to right, and pass the accepted drag types to each cell as text.
- **Why:** Simple, and cells may have different sizes.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes. It only runs when the grid changed.
- **If it changed, a player would notice:** Icons in other places.
- **Must stay the same:** the whole behaviour
- **Where:** UIVolumePage.cpp:781-930
- **Recommendation:** Keep.

### <a name="uifx-115"></a>UIFX-115: Trees draw the text of every open row, visible or not

**Still makes sense: no** · Limit

- **What it does:** The background loop stops at the bottom edge. The text loop does not: it lays out every open row and lets clipping hide the rest.
- **Why:** A "cache this" note shows it was meant to be improved.
- **Basis for the reason:** counted
- **Does the reason still hold:** No on both. Tables already draw only visible rows.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Start and end the loop at the scroll position
- **Must stay the same:** Row order, indents, icons and selection
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** text layout for every hidden open row; count not known
- **Effort:** S
- **Risk:** low: rows partly visible at the edge
- **Where:** UITreeView.cpp:433,711
- **Recommendation:** Modernise: skip rows outside the visible area.

### <a name="uifx-117"></a>UIFX-117: Fades, slides and turns move in fixed steps of 1/60 s

**Still makes sense: yes** · Experience

- **What it does:** Opacity, colour, position, size, scrolling and rotation change a fixed amount per interface tick.
- **Why:** A comment on the rotation line guesses the 60 ticks a second.
- **Basis for the reason:** counted
- **Original limit:** 60 steps a second
- **Does the reason still hold:** Yes. [UIFX-18](#uifx-18) explains how the ticks follow real time.
- **If it changed, a player would notice:** Animations would run at another speed.
- **Must stay the same:** the whole behaviour
- **Where:** UIOpacityEffector.cpp:55,104,239; UIColorEffector.cpp:362; UILocationEffector.cpp:212; UIRotationEffector.cpp:200-201
- **Recommendation:** Keep.

### <a name="uifx-118"></a>UIFX-118: Colour fades step in whole units of 255

**Still makes sense: partly** · Limit

- **What it does:** The step is cut to a whole number, so a speed below about 0.24 gives a step of zero and the fade never moves.
- **Why:** Colours are stored as bytes.
- **Basis for the reason:** counted
- **Original limit:** 1 unit a tick
- **Does the reason still hold:** Partly. Only slow fades suffer; whether a shipped layout uses such a speed was not checked.
- **If it changed, a player would notice:** Slow colour fades would move.
- **Must stay the same:** the whole behaviour
- **Where:** UIColorEffector.cpp:359-362
- **Recommendation:** Keep, unless a shipped layout has a stuck fade.

### <a name="uifx-119"></a>UIFX-119: The wave effect uses two different formulas

**Still makes sense: unknown** · Unknown

- **What it does:** The one-shot version adds time to the position; the continuous version multiplies them, so the ripple gets finer the longer it runs.
- **Why:** Reason unknown: no comment. It may be a slip or a chosen look; the original author could settle it.
- **Basis for the reason:** behaviour counted, reason unknown
- **Does the reason still hold:** Not known. Six wave effects exist in the shipped layouts.
- **If it changed, a player would notice:** A different ripple.
- **Must stay the same:** the whole behaviour
- **Where:** UIDeformerWave.cpp:213-214,228-229
- **Recommendation:** Keep: the look is what players know.

### <a name="uifx-120"></a>UIFX-120: The turning-page effect uses rounded pi values

**Still makes sense: yes** · Art

- **What it does:** It uses 3.14 and 4.71 and its own time rate of 0.03.
- **Why:** Good enough for a short effect (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes. Twelve shipped effects were tuned with it.
- **If it changed, a player would notice:** A slightly different turn.
- **Must stay the same:** the whole behaviour
- **Where:** UIDeformerRotate.cpp:35-37,412
- **Recommendation:** Keep.

### <a name="uifx-123"></a>UIFX-123: 107 window files have an update step that runs every frame

**Still makes sense: partly** · Limit

- **What it does:** 107 of 226 window files define one. It runs while the window is active; some use their own timers.
- **Why:** The simplest way to stay up to date (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Partly on both. Most steps are short; the four windows below do the most work.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** swgClientUserInterface/src/shared/page (counted by name)
- **Recommendation:** Measure first (profiling plan), then only change windows that show up.

### <a name="uifx-124"></a>UIFX-124: The toolbar checks every slot every frame

**Still makes sense: partly** · Limit

- **What it does:** Up to 24 slots, plus 9 pet slots, look up their cooldown groups as named text properties each frame. The list of slots is copied each time.
- **Why:** Cooldown circles must move smoothly.
- **Basis for the reason:** counted
- **Original limit:** 24 and 9 slots
- **Does the reason still hold:** Partly. The circles need each frame; the name lookups and copies do not.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Keep the group numbers beside each slot
- **Must stay the same:** Circles, numbers and shading
- **How to prove it:** Compare circle fill and text for one recorded fight
- **Gain:** not known
- **Effort:** M
- **Risk:** medium: many special cases
- **Where:** SwgCuiToolbar.cpp:128-129,2526-2830
- **Recommendation:** Modernise if the profile shows it.

### <a name="uifx-125"></a>UIFX-125: Cooldown clocks ignore small backward corrections

**Still makes sense: yes** · Experience

- **What it does:** A server update may move the circle back only when the difference is large enough.
- **Why:** Comment: keeps the timer from being choppy when receiving server updates.
- **Basis for the reason:** stated
- **Original limit:** 0.25 and 0.4 of the circle
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Circles would jump.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiToolbar.cpp:227-229
- **Recommendation:** Keep.

### <a name="uifx-126"></a>UIFX-126: Cooldowns count real time, also outside the game world

**Still makes sense: yes** · Experience

- **What it does:** The toolbar adds the time since its last step, so waiting at character selection counts.
- **Why:** A long comment explains it: cooldowns can last 60 minutes.
- **Basis for the reason:** stated
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Long cooldowns would appear to stop.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiToolbar.cpp:2560-2625
- **Recommendation:** Keep.

### <a name="uifx-127"></a>UIFX-127: The target window refreshes every field every frame

**Still makes sense: partly** · Limit

- **What it does:** Name, arrow, distance, faction, health, buffs, level, guild and title are set again each frame, then the page is wrapped to its children. Group windows also re-pack every frame.
- **Why:** No change messages exist for all these values (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Partly. Distance and arrow need it; the rest changes rarely.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Compare with the last value first
- **Must stay the same:** Every shown value and its timing
- **How to prove it:** Record all shown values for a fight before and after
- **Gain:** not known; grows with group size
- **Effort:** M
- **Risk:** medium: a missed change shows old data
- **Where:** SwgCuiStatusGround.cpp:1170-1295
- **Recommendation:** Modernise if the profile shows it: set a field only when its value changed.

### <a name="uifx-128"></a>UIFX-128: What is under the mouse is searched every frame

**Still makes sense: partly** · Experience

- **What it does:** The game shoots a line up to 160 m (2,048 m in space) through polygons and boxes each frame while the pointer is over the world.
- **Why:** The pointer picture and target name must react at once.
- **Basis for the reason:** counted
- **Original limit:** 160 m; 2,048 m
- **Does the reason still hold:** Partly. The result can be reused only if camera, pointer and all objects stand still.
- **If it changed, a player would notice:** Late targeting if done less often.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiHud.cpp:365-400,1253,1280; ConfigClientGame.cpp:1093-1094
- **Recommendation:** Keep the rate; measure the cost.

### <a name="uifx-129"></a>UIFX-129: The capacity text of a bag is rewritten every frame

**Still makes sense: no** · Limit

- **What it does:** Text such as "(40/80)" is formatted and set each frame for each open bag. The item list itself changes only when marked dirty.
- **Why:** No reason is given.
- **Basis for the reason:** behaviour counted, reason unknown
- **Does the reason still hold:** No, but it is small.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Remember the last numbers
- **Must stay the same:** Same text
- **How to prove it:** Compare text
- **Gain:** small; not known
- **Effort:** S
- **Risk:** low
- **Where:** SwgCuiInventoryContainer.cpp:825-905
- **Recommendation:** Modernise as a tidy-up: write only when a number changed.

### <a name="uifx-130"></a>UIFX-130: The quest path is recalculated every ten seconds

**Still makes sense: yes** · Experience

- **What it does:** The path is refreshed after 10 s and about 10 m of movement; the arrow hides within 3 m.
- **Why:** Limits route searches (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 10 s; 10 m
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** The path would jump more often.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiQuestHelper.cpp:74-84
- **Recommendation:** Keep.

### <a name="uifx-132"></a>UIFX-132: The server can open its own windows

**Still makes sense: yes** · Experience

- **What it does:** A data-driven page is built from messages: the server names a layout, sets values and receives the answers it asked for.
- **Why:** New quests and shops without a new client (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes. The message format belongs to the server.
- **If it changed, a player would notice:** Server windows would break.
- **Must stay the same:** the whole behaviour
- **Where:** CuiDataDrivenPage.cpp:197-268,308-361
- **Recommendation:** Keep.

### <a name="uifx-133"></a>UIFX-133: Notes may hold about a million characters

**Still makes sense: yes** · Limit

- **What it does:** The notepad limit is 1,048,576.
- **Why:** A plain safety limit (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 1,048,576
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** CuiNotepad.cpp:27
- **Recommendation:** Keep.

## Text and names

### <a name="uifx-23"></a>UIFX-23: Fonts are fixed pictures of letters

**Still makes sense: partly** · Art · [Question 22](README.md#decisions-for-akilleez)

- **What it does:** Each letter is a rectangle cut from a font sheet. The data holds 22 font files at fixed sizes 12 to 24 and about 56,500 letter entries over the unpacked copies.
- **Why:** Picture letters look the same on every machine and can be drawn in the same batch as the rest.
- **Basis for the reason:** counted
- **Does the reason still hold:** Partly. The shapes are art and stay. Stretching them at 4K is a limit of the method.
- **If it changed, a player would notice:** Sharper letters if redrawn.
- **Must stay the same:** the whole behaviour
- **Where:** UITextStyle.cpp; logs/perf-fanout/ub/ui-data
- **Recommendation:** Keep shapes and widths; see the question on fonts.

### <a name="uifx-24"></a>UIFX-24: Text corners are rebuilt every frame though the line breaks are kept

**Still makes sense: partly** · Limit

- **What it does:** Line breaks are cached until the text changes, but every letter's corners and all colour codes are worked out again each frame.
- **Why:** No reason stated; it follows from the redraw-everything design.
- **Basis for the reason:** behaviour counted, reason unknown
- **Does the reason still hold:** Partly. Correct on both; wasted work for text that has not changed. Text is the most common drawn thing on screen (inferred from one rectangle per letter).
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Cache corners per line; move and tint them
- **Must stay the same:** Position, colours, fade, and reveal effects
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** not known
- **Effort:** M
- **Risk:** many effects can change text
- **Where:** UIText.cpp (TF\_dirty, CacheTextMeasurements, :984-1008); UITextStyle.cpp (RenderPrewrappedLine)
- **Recommendation:** Modernise if measured: keep the finished corners of a line.

### <a name="uifx-25"></a>UIFX-25: Drop shadows draw the text twice

**Still makes sense: yes** · Art

- **What it does:** A shadow is the same line in black, one pixel away. An optional automatic mode gives it to bright text (red+green+blue of 200 or more).
- **Why:** Readability over the 3D world. It doubles the letters, in the same batch.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes. One extra set of rectangles is cheap in the same draw.
- **If it changed, a player would notice:** Harder to read text.
- **Must stay the same:** the whole behaviour
- **Where:** UITextStyle.cpp:65-67,786-791
- **Recommendation:** Keep.

### <a name="uifx-26"></a>UIFX-26: Tab is 21 pixels wide and single lines wrap at 16,384

**Still makes sense: yes** · Experience

- **What it does:** Fixed numbers in the wrapping code.
- **Why:** Tab width shapes the layout of text; 16,384 stands for "no limit".
- **Basis for the reason:** counted
- **Original limit:** 21; 16,384
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Text columns would move.
- **Must stay the same:** the whole behaviour
- **Where:** UITextStyle.cpp:24,430,526,557
- **Recommendation:** Keep.

### <a name="uifx-27"></a>UIFX-27: Name size shrinks with distance and picks the nearest font

**Still makes sense: partly** · Art

- **What it does:** Size is 20 near the camera down to 9 at 192 m, faded out at 256 m, then the next larger font (12 to 34) is used.
- **Why:** Picture fonts exist only at fixed sizes, so names jump between sizes.
- **Basis for the reason:** counted
- **Original limit:** 192 m and 256 m; sizes 12 to 34
- **Does the reason still hold:** Partly. Shrinking with distance is the look and stays. The visible jumps come from fixed fonts.
- **If it changed, a player would notice:** Smooth change of size instead of small jumps.
- **Must stay the same:** the whole behaviour
- **Where:** CuiTextManager.cpp:52-56,315-340,350-362
- **Recommendation:** Keep. Ask Akilleez only if fonts are redrawn.

### <a name="uifx-28"></a>UIFX-28: All names share one text object, so each is laid out again every frame

**Still makes sense: no** · Limit

- **What it does:** One shared text widget gets the style, text and size of each name in turn, every frame.
- **Why:** Saves memory and objects; no comment.
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** No. Setting the text marks it changed, so wrapping runs for every name, every frame.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Small cache keyed by text, style, image
- **Must stay the same:** Size, wrapping, position
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** One layout per visible name per frame; time not known
- **Effort:** S
- **Risk:** low
- **Where:** CuiTextManager.cpp:176-245
- **Recommendation:** Modernise: keep the measured size per name, style and text.

### <a name="uifx-29"></a>UIFX-29: A line-of-sight test per name, every frame

**Still makes sense: partly** · Experience

- **What it does:** For each drawn object in range that may show a name, the client tests the line from camera to head against terrain, interiors and objects at the highest quality. The result is reused only within the frame.
- **Why:** Names must not show through walls. No reason is given for testing each one every frame.
- **Basis for the reason:** behaviour counted, reason unknown
- **Original limit:** Search radius is (name range + camera distance) x 2; name range 32 m
- **Does the reason still hold:** Partly. The rule stays. Testing a still camera and still objects again is waste, and cities are where it costs most.
- **If it changed, a player would notice:** Nothing, if results are reused only when nothing moved.
- **Modern way:** Reuse on unchanged input, or a cheaper first test
- **Must stay the same:** The same name visible on the same frame
- **How to prove it:** Record both answers for every name in a city run; they must always agree
- **Gain:** not known; one full collision test per candidate name per frame
- **Effort:** M
- **Risk:** moving doors and vehicles must cancel the reuse
- **Where:** CuiObjectTextManager.cpp:136-172,656-735,937-960; reset at :1006
- **Recommendation:** Modernise: reuse the result while camera, object and nearby movers are unchanged; spreading tests over frames would delay names, so that is a question.

### <a name="uifx-30"></a>UIFX-30: Names glide towards the head position

**Still makes sense: yes** · Experience

- **What it does:** The label moves part of the way each frame, slower downwards (x0.5), faster upwards (x4).
- **Why:** Stated in the code: if a name is moving downwards it can go slower. It hides animation bobbing.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Names would shake with the walk cycle.
- **Must stay the same:** the whole behaviour
- **Where:** CuiObjectTextManager.cpp:556-600
- **Recommendation:** Keep.

### <a name="uifx-31"></a>UIFX-31: Names fade out in half a second and are forgotten after three

**Still makes sense: yes** · Experience

- **What it does:** Fade 0.5 s; stored label positions removed after 3 s unused.
- **Why:** Feel for the first; tidying memory for the second.
- **Basis for the reason:** counted
- **Original limit:** 0.5 s; 3 s
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Names would snap off.
- **Must stay the same:** the whole behaviour
- **Where:** CuiObjectTextManager.cpp:124,981-1008
- **Recommendation:** Keep.

### <a name="uifx-32"></a>UIFX-32: Speech bubbles last 2 to 10 seconds, at most six stacked

**Still makes sense: yes** · Experience

- **What it does:** Duration from text length (scale 0.25) between limits; stack height 6; 21 styles.
- **Why:** Gives time to read without filling the screen (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 2 s; 10 s; 6
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Crowd conversations would look different.
- **Must stay the same:** the whole behaviour
- **Where:** ConfigClientUserInterface.cpp:139-147; CuiChatBubbleManager.cpp:78-101
- **Recommendation:** Keep.

### <a name="uifx-33"></a>UIFX-33: Damage numbers fade over three seconds and combat text waits at most one

**Still makes sense: yes** · Experience

- **What it does:** Combat text waits for the hit in the animation, but no longer than 1 s.
- **Why:** The comment says the 1 s cap is a fix for animations that lack a hit event.
- **Basis for the reason:** stated
- **Original limit:** 3 s; 1 s; damage average over 10 s
- **Does the reason still hold:** Yes, while such animations exist.
- **If it changed, a player would notice:** Numbers would come too early or never.
- **Must stay the same:** the whole behaviour
- **Where:** CuiDamageManager.cpp:82; CuiCombatManager.cpp:300-303,383
- **Recommendation:** Keep.

### <a name="uifx-121"></a>UIFX-121: Japanese line-break list mixes two character codes

**Still makes sense: partly** · Limit

- **What it does:** The list of characters that may not end or start a line holds Unicode values and old Shift-JIS values. As Unicode, the old ones are ordinary Chinese characters.
- **Why:** A web page is named as the source; it probably listed Shift-JIS codes (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Partly. Only the Japanese setting uses it, where some breaks may be refused without need.
- **If it changed, a player would notice:** Slightly better Japanese line breaks.
- **Must stay the same:** the whole behaviour
- **Where:** UITextStyle.cpp:69-97,665-690
- **Recommendation:** Keep; fix only if Japanese is offered.

## Radar, maps and 3D windows

### <a name="uifx-34"></a>UIFX-34: The radar ground picture is 128 x 128 and coloured on the processor

**Still makes sense: partly** · Limit · [Question 23](README.md#decisions-for-akilleez)

- **What it does:** A 128 x 128 picture is filled from the loaded terrain chunks, with simple sunlight, then rotated by the graphics card.
- **Why:** No reason stated. One small picture covers 10 % more than the range, so it need not be redone on every step (requestedRange, :437).
- **Basis for the reason:** behaviour counted, reason unknown
- **Original limit:** 128 pixels; range 32 to 1,024 m
- **Does the reason still hold:** Partly. Rotating a ready picture is still good. 128 pixels is coarse on a radar enlarged for 4K.
- **If it changed, a player would notice:** A finer ground picture on the radar.
- **Modern way:** 256 or 512 pixels, built the same way
- **Must stay the same:** Colour rule and coverage
- **How to prove it:** At 128 the bytes must be equal
- **Gain:** a finer picture costs more, not less
- **Effort:** S
- **Risk:** changes the look
- **Where:** CuiWidgetGroundRadar.cpp:71,381-390; ClientProceduralTerrainAppearance\_Radar.cpp:67-246,299-359
- **Recommendation:** Ask Akilleez about 256 or 512. Keep the colours and sunlight rule.

### <a name="uifx-35"></a>UIFX-35: The radar ground is rebuilt at least every three seconds

**Still makes sense: partly** · Limit

- **What it does:** It is rebuilt when the player nears the edge of the picture, and also whenever 3 s have passed.
- **Why:** Terrain chunks load late, so the picture must be refreshed (inferred; no comment).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 3 s
- **Does the reason still hold:** Partly. Rebuilding when nothing changed is waste. In the browser the lock, fill and upload run on the game thread.
- **If it changed, a player would notice:** Nothing if triggered by chunk changes.
- **Modern way:** Skip when chunks, light and centre are the same
- **Must stay the same:** Picture content at each 3 s step
- **How to prove it:** Compare the picture bytes at every scheduled step; skipped steps must be equal
- **Gain:** One 64 KB upload plus a fill each 3 s; time not known
- **Effort:** S
- **Risk:** sunlight changes slowly and must count as a change
- **Where:** SwgCuiGroundRadar.cpp:776; CuiWidgetGroundRadar.cpp:396-452
- **Recommendation:** Modernise: rebuild on a chunk or light change, and keep the 3 s timing as the earliest moment.

### <a name="uifx-36"></a>UIFX-36: Radar sun shading may use shifted terrain points

**Still makes sense: unknown** · Unknown

- **What it does:** Colour is read with an index offset, the slope is read without it.
- **Why:** Reason unknown: the "is this necessary?" comment beside it is about another line. Checking what getNormalAt expects would settle it.
- **Basis for the reason:** behaviour counted, reason unknown
- **Does the reason still hold:** Unknown.
- **If it changed, a player would notice:** Shading could be shifted by a point or so.
- **Must stay the same:** the whole behaviour
- **Where:** ClientProceduralTerrainAppearance\_Radar.cpp:181-189
- **Recommendation:** Keep; same in native.

### <a name="uifx-37"></a>UIFX-37: Radar dots come from a search repeated every one to three seconds

**Still makes sense: partly** · Limit · [Question 23](README.md#decisions-for-akilleez)

- **What it does:** Objects near the player are searched at a random interval between 1 and 3 s. Known dots still move every frame.
- **Why:** The code says "Cache the ranged searches" and "Randomize the interval": it avoids searching each frame and avoids a regular hitch.
- **Basis for the reason:** counted
- **Original limit:** 1 to 3 s
- **Does the reason still hold:** Partly. The saving is still real, but the delay is felt: a new creature can be missing for up to 3 s.
- **If it changed, a player would notice:** New creatures would show at once.
- **Modern way:** Update the list as objects arrive and leave
- **Must stay the same:** Order, colours and filters
- **How to prove it:** Same dots at each search moment
- **Gain:** not known
- **Effort:** M
- **Risk:** gives earlier warning than the original
- **Where:** SwgCuiGroundRadar\_BlipPane.cpp:176-182,690-775,800-806
- **Recommendation:** Ask Akilleez: it changes when players see enemies on the radar.

### <a name="uifx-38"></a>UIFX-38: Dots have fixed size limits and an order by importance

**Still makes sense: yes** · Experience

- **What it does:** 8 to 12 units (waypoints 16 to 24); the player, target, leader, group, attackers and players are drawn in that order of importance; indoors, other floors beyond 15 m are hidden.
- **Why:** Keeps the important dots readable on top (follows from the order).
- **Basis for the reason:** counted
- **Original limit:** 15 m; 8 to 24 units
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Crowded radars would be hard to read.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiGroundRadar\_BlipPane.cpp:60,193-215,728-766
- **Recommendation:** Keep.

### <a name="uifx-39"></a>UIFX-39: Radar range doubles or halves between 32 and 1,024 m

**Still makes sense: yes** · Experience

- **What it does:** A data table may set other limits per planet. In space 64 to 8,192.
- **Why:** Planet limits are design data (datatables/radar/radar\_range.iff).
- **Basis for the reason:** counted
- **Original limit:** 1,024 m
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Scouting distance would change.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiGroundRadar.cpp:79-160,675-700; SwgCuiSpaceRadar.cpp:62-63
- **Recommendation:** Keep.

### <a name="uifx-40"></a>UIFX-40: Planet maps are drawn for a 512-pixel picture

**Still makes sense: yes** · Art

- **What it does:** Map margins and offsets are scaled from a fixed 512-pixel size.
- **Why:** The map art was authored at that size.
- **Basis for the reason:** counted
- **Original limit:** 512 pixels
- **Does the reason still hold:** Yes, as long as the art stays.
- **If it changed, a player would notice:** Markers would miss their places.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiPlanetMap.cpp:166,1098-1155
- **Recommendation:** Keep. New maps would be an art question.

### <a name="uifx-41"></a>UIFX-41: Every 3D item icon is a small live scene, drawn every frame

**Still makes sense: partly** · Experience

- **What it does:** Each visible item in an inventory gets its own camera, lights, depth clear and scene draw per frame. The unpacked layouts hold 197 such viewers (both data copies), and each inventory item adds one.
- **Why:** Items show their real look, colours and wear, and turn (rotate is on by default, CuiPreferences.cpp:107).
- **Basis for the reason:** counted
- **Does the reason still hold:** Partly. Turning icons need drawing each frame. Icons that stand still, or are fully covered, do not. In the browser this is likely the dearest window; not measured.
- **If it changed, a player would notice:** Nothing, if still icons are reused.
- **Modern way:** Draw to a small picture and reuse while nothing changed
- **Must stay the same:** Turning, animation, lights, detail
- **How to prove it:** Image equal per icon for each item type; a full-inventory run
- **Gain:** not known; roughly one scene per icon per frame would be saved when rotation is off
- **Effort:** M
- **Risk:** blending of the icon edge over the window must match
- **Where:** CuiWidget3dObjectListViewer.cpp:559-870 (clear at :709, draw at :826); CuiIconManager.cpp:757-830
- **Recommendation:** Modernise: keep the last picture of an icon that is not turning or animating. Turning icons stay live.

### <a name="uifx-42"></a>UIFX-42: Item icons use double detail and only draw above half size

**Still makes sense: yes** · Experience

- **What it does:** Detail bias 2 in icons; the detail rule assumes a 1,000-pixel-wide view; during the opening effect nothing is drawn until half size.
- **Why:** Stated in comments. The normal detail rule would pick a very rough model for a small view.
- **Basis for the reason:** stated
- **Original limit:** 1,000 pixels; 50 %
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Rough icons.
- **Must stay the same:** the whole behaviour
- **Where:** CuiIconManager.cpp:801-805; CuiWidget3dObjectListViewer.cpp:607-608,722-733
- **Recommendation:** Keep. A "todo" says the bias misbehaves when one object is drawn twice in a frame.

### <a name="uifx-43"></a>UIFX-43: Status bars over heads are real pages, cleaned four times a second

**Still makes sense: yes** · Limit

- **What it does:** Pages are made for targets and named objects and unused ones are removed every 0.25 s.
- **Why:** Avoids making and freeing pages each frame (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 0.25 s
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiAllTargets.cpp:159,400-600,877-919
- **Recommendation:** Keep.

### <a name="uifx-122"></a>UIFX-122: Item viewers have a fixed lens, lights and turning speed

**Still makes sense: yes** · Art

- **What it does:** 22.5 degree view, two lights, 0.008 turn per mouse pixel, and a smooth approach at rate 2.
- **Why:** Shows items without distortion (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Items would look different.
- **Must stay the same:** the whole behaviour
- **Where:** CuiWidget3dObjectListViewer.cpp:253,371-380,1204
- **Recommendation:** Keep.

### <a name="uifx-131"></a>UIFX-131: The planet map slides at 1,000 pixels a second, at least 10 a frame

**Still makes sense: partly** · Experience

- **What it does:** The minimum of 10 pixels applies per frame, so above 100 frames a second the slide gets faster.
- **Why:** Stops very slow slides (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 10 pixels a frame
- **Does the reason still hold:** Yes at 30 to 60 frames a second.
- **If it changed, a player would notice:** Nothing at these rates.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiPlanetMap.cpp:964-1035
- **Recommendation:** Keep.

## Chat and lists

### <a name="uifx-44"></a>UIFX-44: A chat tab keeps 1,000 lines and saves the last 40,000 characters

**Still makes sense: partly** · Limit · [Question 24](README.md#decisions-for-akilleez)

- **What it does:** Lines above 1,000 are cut from the top. On saving, 500 lines x 80 characters are written.
- **Why:** Memory and time: every new line recounts all lines. No comment.
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 1,000 lines; 40,000 characters
- **Does the reason still hold:** Partly. Memory is no longer a reason. The time is, because the method is slow.
- **If it changed, a player would notice:** A longer chat history.
- **Modern way:** Raise the limit after making appends cheap
- **Must stay the same:** Order, scroll position, saved format
- **How to prove it:** Replay a chat log; text and scroll position equal
- **Gain:** none by itself
- **Effort:** S
- **Risk:** a larger saved file
- **Where:** ConfigClientGame.cpp:1180-1182; SwgCuiChatWindow\_Tab.cpp:244-251,568-582
- **Recommendation:** Ask Akilleez whether players should get more history. Fix the slow part first.

### <a name="uifx-45"></a>UIFX-45: Adding one chat line re-measures the whole tab

**Still makes sense: no** · Limit

- **What it does:** Each append counts line ends through the full text, then asks for the line count and the scroll height before and after trimming, which wraps the text again.
- **Why:** Reason unknown; the simplest correct code.
- **Basis for the reason:** behaviour counted, reason unknown
- **Original limit:** Work grows with the 1,000 lines kept
- **Does the reason still hold:** No. In busy combat many lines arrive each second. Same code in native.
- **If it changed, a player would notice:** Fewer small hitches in busy fights.
- **Modern way:** Store lines with their heights
- **Must stay the same:** Wrapping, trimming, scroll position
- **How to prove it:** Replay recorded chat; compare lines and scroll after each append
- **Gain:** not known
- **Effort:** M
- **Risk:** resizing must still wrap everything
- **Where:** SwgCuiChatWindow\_Tab.cpp:241-262,293-306; CuiConsoleHelper.cpp:184-238
- **Recommendation:** Modernise: keep a running count and wrap only the new line.

### <a name="uifx-46"></a>UIFX-46: Chat text fades to 40 % over 15 seconds

**Still makes sense: yes** · Experience

- **What it does:** Full for 2 s, then 15 s of fading to 0.4; 5 s more after the player wakes it.
- **Why:** Keeps the view clear (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 2, 15, 5 s; 0.4
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Chat would stay in the way or vanish.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiChatWindow.cpp:299-302,3229-3282
- **Recommendation:** Keep. It can be turned off.

### <a name="uifx-47"></a>UIFX-47: The console remembers 50 commands and spatial chat is cut at 256

**Still makes sense: yes** · Experience

- **What it does:** Command history 50; spoken text 256 characters.
- **Why:** 256 matches what is sent to the server (inferred). 50 has no reason given.
- **Basis for the reason:** behaviour counted, reason unknown
- **Original limit:** 50; 256
- **Does the reason still hold:** Yes: the server is not changed.
- **If it changed, a player would notice:** Longer speech could be refused.
- **Must stay the same:** the whole behaviour
- **Where:** CommandParserHistory.cpp:19,75; CuiSpatialChatManager.cpp:525
- **Recommendation:** Keep.

### <a name="uifx-48"></a>UIFX-48: Tables draw only their visible rows with one shared text widget

**Still makes sense: yes** · Limit

- **What it does:** Cells are drawn by reusing one text and one image widget.
- **Why:** Avoids one widget per cell. That only visible rows are drawn is inferred; the row loop was skimmed.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Yes, still good practice.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** UITable.cpp:131-164,501-805
- **Recommendation:** Keep.

### <a name="uifx-116"></a>UIFX-116: Lists draw the text of every row, visible or not

**Still makes sense: no** · Limit

- **What it does:** Same pattern as trees: the text loop runs over all rows each frame.
- **Why:** The same "cache this" note.
- **Basis for the reason:** counted
- **Does the reason still hold:** No on both.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Limit the loop to visible rows
- **Must stay the same:** Row text, colours and selection
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** text layout for every hidden row; count not known
- **Effort:** S
- **Risk:** low
- **Where:** UIList.cpp:524-570
- **Recommendation:** Modernise together with trees.

### <a name="uifx-134"></a>UIFX-134: Typed commands go through four parsers, exact names first

**Still makes sense: yes** · Experience

- **What it does:** Game commands, interface commands, emotes and chat rooms are tried in order; anything else is chat.
- **Why:** A comment explains it: parsers complete partial names, and an exact match should always win.
- **Basis for the reason:** stated
- **Does the reason still hold:** Yes. It runs only when a line is typed.
- **If it changed, a player would notice:** Commands could do something else.
- **Must stay the same:** the whole behaviour
- **Where:** CuiChatParserStrategy.cpp:100-190
- **Recommendation:** Keep.

### <a name="uifx-135"></a>UIFX-135: Test commands are left out of public builds

**Still makes sense: yes** · Experience

- **What it does:** Many developer commands exist only when a build switch is set.
- **Why:** Players should not have them (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Unwanted powers.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiCommandParserDefault.cpp:152-167; SwgCuiCommandParserScene.cpp:145-283
- **Recommendation:** Keep.

### <a name="uifx-136"></a>UIFX-136: Macros are cut at 1,024 characters and paused between steps

**Still makes sense: yes** · Limit

- **What it does:** A looping macro gets a forced pause of 0.25 s and a macro called by another one 0.1 s.
- **Why:** Protects the server and the client from flooding (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 1,024 characters; 0.25 and 0.1 s
- **Does the reason still hold:** Yes. The server relies on fair command rates.
- **If it changed, a player would notice:** Faster macros would be an advantage in play.
- **Must stay the same:** the whole behaviour
- **Where:** ClientMacroManager.cpp:54,85,90,137
- **Recommendation:** Keep.

## Sound

### <a name="uifx-49"></a>UIFX-49: At most 32 sounds play at once, 64 if the player asks

**Still makes sense: partly** · Limit · [Question 28](README.md#decisions-for-akilleez)

- **What it does:** The limit is the smaller of the chosen number (16, 32 or 64; 32 by default) and the mixer's channels. The browser is set to 64 channels.
- **Why:** The count is tied to the sound library's mixer channels and offered as a choice, so it was a cost limit (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 16, 32 or 64
- **Does the reason still hold:** Partly. Mixing 64 voices is not an old-hardware worry now, but the mix changes. In the browser the mixer has its own thread; its cost there is not measured.
- **If it changed, a player would notice:** Big fights would lose fewer quiet or distant sounds.
- **Modern way:** Default 64
- **Must stay the same:** Which sound wins when full
- **How to prove it:** Parity scenes at 32 must stay equal
- **Gain:** not a speed gain
- **Effort:** S
- **Risk:** fuller, louder fights
- **Where:** Audio.cpp:152,971-974,1347,1412-1414,5211-5214; SwgCuiOptSound.cpp:31-33,112
- **Recommendation:** Ask Akilleez: 64 as the default. It is already a supported choice in the game.

### <a name="uifx-50"></a>UIFX-50: When full, low-priority and distant sounds are dropped

**Still makes sense: yes** · Experience

- **What it does:** New and playing sounds are ranked by priority (10 levels), then distance; the lowest stop.
- **Why:** Voices, alarms and close shots must be heard (inferred from the ranking).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes at any limit.
- **If it changed, a player would notice:** Important sounds would vanish at random.
- **Must stay the same:** the whole behaviour
- **Where:** Audio.cpp:168,936-968,2320-2510
- **Recommendation:** Keep the rule.

### <a name="uifx-51"></a>UIFX-51: The ranking uses a slow sort

**Still makes sense: partly** · Limit

- **What it does:** A swap sort runs only if the list is out of order, and only when the limit is passed.
- **Why:** Simple code; no reason stated.
- **Basis for the reason:** behaviour counted, reason unknown
- **Original limit:** At most 64 items, so at most 2,016 comparisons
- **Does the reason still hold:** Partly. Small enough not to matter.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** Audio.cpp:2337-2400
- **Recommendation:** Keep: no gain worth the risk.

### <a name="uifx-52"></a>UIFX-52: Beyond 40 m, only one copy of a sound plays per direction

**Still makes sense: partly** · Experience · [Question 28](README.md#decisions-for-akilleez)

- **What it does:** Within 40 m every copy plays. Farther away, the same sound is kept once for each of front, back, left and right; the nearest usually wins.
- **Why:** Probably to save voices and avoid a wall of equal sounds; no comment says which.
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 40 m
- **Does the reason still hold:** Partly. The voice saving matters less. The thinning of distant battles is part of how it sounds.
- **If it changed, a player would notice:** Distant fights would sound denser.
- **Must stay the same:** the whole behaviour
- **Where:** Audio.cpp:189,861-931,5576-5660
- **Recommendation:** Keep. Ask Akilleez only if they want fuller distant fights.

### <a name="uifx-53"></a>UIFX-53: One-shot sounds that start out of range never start

**Still makes sense: yes** · Experience

- **What it does:** A sound farther than its cutoff is refused at the start, even if it would come closer.
- **Why:** Saves a voice on something silent.
- **Basis for the reason:** counted
- **Original limit:** Cutoff distance
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** A long sound could fade in as the player approaches.
- **Must stay the same:** the whole behaviour
- **Where:** Audio.cpp:365-385,535-547
- **Recommendation:** Keep.

### <a name="uifx-54"></a>UIFX-54: Sounds are cut at four times their full-volume distance

**Still makes sense: yes** · Experience

- **What it does:** The distance doubles once per step of falloff power; with power 3 that is x4.
- **Why:** A design rule for how far sounds carry; also spares voices.
- **Basis for the reason:** counted
- **Original limit:** Power 3 (kept between 3 and 6)
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Hearing range would change, which can matter in play.
- **Must stay the same:** the whole behaviour
- **Where:** Audio.cpp:4964-4974
- **Recommendation:** Keep.

### <a name="uifx-55"></a>UIFX-55: Walls muffle by room, not by geometry

**Still makes sense: yes** · Experience

- **What it does:** Another room of the same building: 60 %. Another building or outside: 95 %. The change eases in with a 3-second time scale.
- **Why:** Cheap: it compares two room pointers and needs no ray tests (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 0.6 and 0.95; 3 s
- **Does the reason still hold:** Yes. It works and is part of the sound. Real ray tests would change it.
- **If it changed, a player would notice:** Different muffling near doors.
- **Must stay the same:** the whole behaviour
- **Where:** Sound2.cpp:303-347; Sound2d.cpp:397-444; ConfigClientAudio.cpp:19-20
- **Recommendation:** Keep.

### <a name="uifx-56"></a>UIFX-56: The mix runs at 22,050 Hz, 16 bit

**Still makes sense: partly** · Experience · [Question 31](README.md#decisions-for-akilleez)

- **What it does:** All game sound is mixed at half CD rate, then raised to 48,000 Hz for the browser.
- **Why:** Most game sounds are stored at 22,050 Hz (stated in our GameAudio.cpp:62-66). The original adds only: "Should this value be user definable?"
- **Basis for the reason:** counted
- **Original limit:** 22,050 Hz, so nothing above 11 kHz
- **Does the reason still hold:** Partly. The cost reason is gone. The result is the known sound of the game, and the browser version was matched to native by measurement.
- **If it changed, a player would notice:** Music and sounds stored at higher rates would be brighter.
- **Modern way:** Optional 44,100 or 48,000 Hz mix
- **Must stay the same:** The default sound
- **How to prove it:** GameAudio parity scenes (NOTES-audio.md, tests/parity.sh)
- **Gain:** none in speed: a higher rate costs more
- **Effort:** M
- **Risk:** changes the sound
- **Where:** Audio.cpp:2683-2688; GameAudio.cpp:51-66,427-457
- **Recommendation:** Keep. Ask Akilleez if they want an optional brighter mix.

### <a name="uifx-57"></a>UIFX-57: One quality filter raises the mix to the device rate

**Still makes sense: yes** · Port

- **What it does:** A 48-tap filter, once for the whole mix, adds about 1 ms.
- **Why:** The note says it keeps the 11 kHz range and made the parity render 18 times faster than before.
- **Basis for the reason:** stated
- **Original limit:** 48 taps
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Dull or harsh sound.
- **Must stay the same:** the whole behaviour
- **Where:** GameAudio.cpp:427-457; NOTES-audio.md:246-249
- **Recommendation:** Keep.

### <a name="uifx-58"></a>UIFX-58: Browser sound runs on its own audio thread in tiny steps

**Still makes sense: yes** · Port

- **What it does:** Steps of 128 samples (2.7 ms); about 13 ms reported delay.
- **Why:** Stated: nothing on the busy main thread.
- **Basis for the reason:** stated
- **Original limit:** 128 samples
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Crackling when frames are slow.
- **Gain:** not known
- **Owner or related work:** audio-video (AV-05)
- **Where:** GameAudio.cpp:1193-1208; NOTES-audio.md:87
- **Recommendation:** Keep. Decoding inside the lock (AV-05) is open work.

### <a name="uifx-59"></a>UIFX-59: Large 2D sounds count as streams, but the browser reads them whole

**Still makes sense: no** · Port

- **What it does:** Sounds above 64 KB are not cached. Native reads them in pieces. The browser version reads the whole file and copies it, on the game thread.
- **Why:** The 64 KB limit saved memory (inferred). Reading whole was the simple port.
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 64 KB; setting allows up to 512 KB
- **Does the reason still hold:** No for the browser reading. In native x64 the small cache is an old memory limit, though harmless.
- **If it changed, a player would notice:** No small stop when music or long sounds start.
- **Modern way:** Background read, one shared copy
- **Must stay the same:** Start time, loops, order
- **How to prove it:** AV tests plus start-time log
- **Gain:** File read, two copies and a frame count per start; time not known
- **Effort:** M
- **Risk:** a late read must not delay the sound more than now
- **Owner or related work:** audio-video (AV-03, AV-04)
- **Where:** ConfigClientAudio.cpp:36; Audio.cpp:5222-5231; Sound2d.cpp:1256; deficiency AV-03
- **Recommendation:** Modernise: read and copy off the game thread; keep long sounds that repeat.

### <a name="uifx-60"></a>UIFX-60: Very quiet 3D sounds are set to zero

**Still makes sense: partly** · Limit

- **What it does:** A final volume under 1 % becomes silence.
- **Why:** Comment: a hack, because EAX providers sometimes played quiet sounds at full volume.
- **Basis for the reason:** stated
- **Original limit:** 1 %
- **Does the reason still hold:** Partly. EAX is gone, so the reason no longer holds. The effect is almost inaudible.
- **If it changed, a player would notice:** A 1 % sound could be heard.
- **Must stay the same:** the whole behaviour
- **Where:** Audio.cpp:3411-3417
- **Recommendation:** Keep: matching native matters more than one line.

### <a name="uifx-61"></a>UIFX-61: Playback speed is limited to 5,000 to 60,000 Hz

**Still makes sense: yes** · Limit

- **What it does:** Pitch changes cannot leave this range.
- **Why:** Guards the mixer against extreme values; no comment.
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 5,000 and 60,000 Hz
- **Does the reason still hold:** Yes, as a guard.
- **If it changed, a player would notice:** Extreme pitches would differ.
- **Must stay the same:** the whole behaviour
- **Where:** Audio.cpp:3455-3456
- **Recommendation:** Keep.

### <a name="uifx-62"></a>UIFX-62: Loading screens ask for a longer sound buffer

**Still makes sense: partly** · Limit

- **What it does:** Native raises the driver's mix buffer during loading. The browser version does nothing more than a service call.
- **Why:** Loading blocked the thread that fed the sound (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 64 fragments
- **Does the reason still hold:** Native: yes, harmless. Browser: not needed, because sound has its own thread.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** Audio.cpp:5458-5480; deficiency AV-21
- **Recommendation:** Keep.

### <a name="uifx-63"></a>UIFX-63: File reads keep the sound alive every 50 ms

**Still makes sense: partly** · Limit

- **What it does:** Long file reads call the sound service.
- **Why:** Reading and sound shared one thread (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 50 ms
- **Does the reason still hold:** Partly. In the browser it is only needed so finished sounds are noticed.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** Audio.cpp:5281-5299 (AbstractFile audio serve)
- **Recommendation:** Keep.

### <a name="uifx-64"></a>UIFX-64: Room echo is always the generic room

**Still makes sense: yes** · Experience

- **What it does:** The echo type is set to generic at start and stop. Only the sound editor chooses other rooms.
- **Why:** A comment says it clears echo left by another product.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes: the shipped game has no echo changes.
- **If it changed, a player would notice:** Caves and halls would echo, which they never did.
- **Must stay the same:** the whole behaviour
- **Where:** Audio.cpp:1475,1526,4036
- **Recommendation:** Keep.

### <a name="uifx-65"></a>UIFX-65: Default sound setup is 5.1 speakers

**Still makes sense: unknown** · Experience · [Question 29](README.md#decisions-for-akilleez)

- **What it does:** The shipped options file says 5.1. The browser folds this down to the speakers it finds.
- **Why:** It is one player's saved choice, copied into the package (the file header says auto-generated).
- **Basis for the reason:** counted
- **Does the reason still hold:** Unknown. For stereo or headphones a folded 5.1 mix is not the same as the game's stereo mode. A listening test would settle it.
- **If it changed, a player would notice:** Different left-right placement on headphones.
- **Modern way:** Use the "Windows Speaker Configuration" choice
- **Must stay the same:** Chosen option still wins
- **How to prove it:** Parity scenes for both modes
- **Gain:** none in speed
- **Effort:** S
- **Risk:** changes the sound for stereo users
- **Where:** app/cfg/hd-v29/options.cfg; NOTES-audio.md:121,157-167; deficiency AV-24
- **Recommendation:** Ask Akilleez which default the public version should have.

### <a name="uifx-66"></a>UIFX-66: Music is chosen by place, time and events with one-second fades

**Still makes sense: yes** · Experience

- **What it does:** First-visit, sunrise, sunset, combat and event music. Space combat music needs an enemy within 1,024 m.
- **Why:** Pacing of the experience.
- **Basis for the reason:** counted
- **Original limit:** 1 s; 1,024 m
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Music would cut or change at other moments.
- **Must stay the same:** the whole behaviour
- **Where:** GameMusicManager.cpp:102 and the update function
- **Recommendation:** Keep.

### <a name="uifx-67"></a>UIFX-67: Water sounds are off unless new audio is on

**Still makes sense: unknown** · Unknown · [Question 30](README.md#decisions-for-akilleez)

- **What it does:** Water ambience was disabled and re-enabled only behind the new audio switch, which is off.
- **Why:** Reason unknown. The comment says only "re-enabled behind NextGen audio gate". The original history would show why it was off.
- **Basis for the reason:** behaviour counted, reason unknown
- **Does the reason still hold:** Unknown.
- **If it changed, a player would notice:** Shores would make sound.
- **Must stay the same:** the whole behaviour
- **Where:** GameMusicManager.cpp:382-387,445-465; nextgen.cfg (audioBackend)
- **Recommendation:** Ask Akilleez: is silent water the original experience?

### <a name="uifx-68"></a>UIFX-68: Music manager reads settings by name every frame

**Still makes sense: no** · Port

- **What it does:** Text lookups of three settings on every update.
- **Why:** An HD addition; no reason given.
- **Basis for the reason:** behaviour counted, reason unknown
- **Does the reason still hold:** No. The values do not change in play.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Store at start
- **Must stay the same:** Same switches
- **How to prove it:** Log values once
- **Gain:** very small; not known
- **Effort:** S
- **Risk:** low
- **Where:** GameMusicManager.cpp:383-387,446
- **Recommendation:** Modernise: read once.

### <a name="uifx-69"></a>UIFX-69: Random pitch starts from the volume value

**Still makes sense: unknown** · Unknown

- **What it does:** For one pitch mode the current pitch is set from the starting volume.
- **Why:** Looks like a copy mistake; the next lines set the pitch start and goal correctly.
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Unknown. Nobody has shown whether it can be heard before the value is replaced.
- **If it changed, a player would notice:** Possibly a brief wrong pitch.
- **Must stay the same:** the whole behaviour
- **Where:** Sound2d.cpp:1178-1186
- **Recommendation:** Keep: identical in native. Ask only if it is audible.

### <a name="uifx-70"></a>UIFX-70: Volume defaults: music 75 %, player music 50 %, interface 75 %

**Still makes sense: yes** · Experience

- **What it does:** Voice-over lowers other sounds to half.
- **Why:** The mix balance chosen by the designers (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Different balance.
- **Must stay the same:** the whole behaviour
- **Where:** Audio.cpp (getDefault... functions, :180)
- **Recommendation:** Keep.

### <a name="uifx-71"></a>UIFX-71: Every interface sound played stays loaded

**Still makes sense: yes** · Limit

- **What it does:** Sound descriptions are kept for the session after first use.
- **Why:** Buttons must respond at once (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** A small delay on clicks.
- **Must stay the same:** the whole behaviour
- **Where:** CuiLayer.cpp:143
- **Recommendation:** Keep.

### <a name="uifx-138"></a>UIFX-138: Combat music follows attackers for ten seconds

**Still makes sense: yes** · Experience

- **What it does:** In space an attacker counts for 10 s, the state is checked on a 5 s timer, and enemies must be within 1,024 m.
- **Why:** Stops music from switching back and forth (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 10 s; 5 s; 1,024 m
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Restless music.
- **Must stay the same:** the whole behaviour
- **Where:** GameMusicManager.cpp:102-103,682-800
- **Recommendation:** Keep.

### <a name="uifx-139"></a>UIFX-139: An area plays its first tune only once per session

**Still makes sense: yes** · Experience

- **What it does:** The game remembers which areas and rooms have already played it.
- **Why:** Makes arriving special (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Repeated music.
- **Must stay the same:** the whole behaviour
- **Where:** GameMusicManager.cpp:540-565
- **Recommendation:** Keep.

### <a name="uifx-140"></a>UIFX-140: Movies pass through a 1,024 x 1,024 picture

**Still makes sense: partly** · Limit

- **What it does:** Each frame is copied into one fixed picture and drawn over the screen. Larger movies would not fit.
- **Why:** Large enough for movies of the time (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 1,024 pixels
- **Does the reason still hold:** Partly. Fine for the originals if none is larger; their sizes were not checked.
- **If it changed, a player would notice:** Nothing now.
- **Must stay the same:** the whole behaviour
- **Where:** VideoBlit.cpp:23,100-190
- **Recommendation:** Keep; raise it only if larger movies are added.

### <a name="uifx-141"></a>UIFX-141: Small movies switch the screen to 640 x 480

**Still makes sense: partly** · Limit

- **What it does:** Used only when the graphics card cannot stretch a movie.
- **Why:** Old cards could not stretch pictures (the code tests for it).
- **Basis for the reason:** counted
- **Original limit:** 640 x 480
- **Does the reason still hold:** Partly. The stretch path should always be taken now; that was read, not run.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** CutScene.cpp:193-222
- **Recommendation:** Keep: harmless.

### <a name="uifx-142"></a>UIFX-142: Other sounds go silent during a movie

**Still makes sense: yes** · Experience

- **What it does:** Music is set to zero and effects are silenced, then restored.
- **Why:** The movie has its own sound.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Two pieces of music at once.
- **Must stay the same:** the whole behaviour
- **Where:** CutScene.cpp:224-260
- **Recommendation:** Keep.

### <a name="uifx-143"></a>UIFX-143: The browser decodes movies on the game thread, four frames at most

**Still makes sense: partly** · Port

- **What it does:** After a stall at most four frames are caught up per tick. Native uses a separate helper program and has no such limit.
- **Why:** Comment: limits catch-up work after a stall.
- **Basis for the reason:** counted
- **Original limit:** 4 frames a tick
- **Does the reason still hold:** Partly. Picture and sound can drift apart after long stalls (AV-07, AV-08).
- **If it changed, a player would notice:** Steadier movies on slow machines.
- **Owner or related work:** audio (AV-08, AV-13)
- **Where:** MoviePlayer.cpp:94-125; deficiency AV-13
- **Recommendation:** Leave to the audio lane, where the rows are open.

## Particles and effects

### <a name="uifx-72"></a>UIFX-72: 2,048 flat particles in the whole world, 4,096 for important effects

**Still makes sense: partly** · Limit · [Question 27](README.md#decisions-for-akilleez)

- **What it does:** When 2,048 are alive, ordinary emitters stop adding. Effects marked as priority may go to 4,096. Mesh particles stop at 512, attachments at 1,024. Settings can only lower these.
- **Why:** Fixed memory pools (blocks of 512) and drawing cost on the processor (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 2,048 / 4,096 / 512 / 1,024
- **Does the reason still hold:** Partly. Memory is no reason now. Processor cost still is, because all work is done there.
- **If it changed, a player would notice:** Large fights and busy cities would show more smoke, sparks and shots.
- **Modern way:** Raise the pools
- **Must stay the same:** Effects below the limit
- **How to prove it:** Scenes under 2,048 must be equal; count refusals in a big fight to see if the limit is ever reached
- **Gain:** none: costs more
- **Effort:** S
- **Risk:** fuller fights than the original; slower until drawing is improved
- **Where:** ConfigClientParticle.cpp:106-127; ParticleQuad.cpp:53-56,90-98; ParticleEffectAppearance.cpp:47
- **Recommendation:** Ask Akilleez. First make particles cheap, then raise the ordinary limit to the priority limit.

### <a name="uifx-73"></a>UIFX-73: Fewer particles appear with distance (20 to 200 m)

**Still makes sense: partly** · Experience · [Question 27](README.md#decisions-for-akilleez)

- **What it does:** Steady emitters slow down from 20 m to nothing at 200 m, times the effect's size. Bursts are not thinned. Quality can only reduce this, not raise it.
- **Why:** Saves work on far effects (inferred); authors can set their own distances per effect.
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 20 and 200 m; settings allow up to 4,096
- **Does the reason still hold:** Partly. View distance has grown to 8,192 m, but these distances have not, so far smoke columns are thin or missing.
- **If it changed, a player would notice:** Smoke, fires and waterfalls visible from farther away.
- **Modern way:** Raise maxGlobalLodDistance
- **Must stay the same:** Near look
- **How to prove it:** Inside the old range the picture must be equal
- **Gain:** none: costs more
- **Effort:** S
- **Risk:** needs the particle limit raised too
- **Where:** ConfigClientParticle.cpp:36-48,115-116; ParticleEmitter.cpp:2686-2860; ParticleEffectAppearance.cpp:849
- **Recommendation:** Ask Akilleez: a longer distance in HD. Both limits are settings already.

### <a name="uifx-74"></a>UIFX-74: Particles are sorted by comparing every pair

**Still makes sense: no** · Limit

- **What it does:** Each draw of a sorted emitter runs a swap sort over all its particles.
- **Why:** Short to write; no reason stated.
- **Basis for the reason:** behaviour counted, reason unknown
- **Original limit:** n(n-1)/2 comparisons: 19,900 for 200 particles, against about 1,500 for a normal sort
- **Does the reason still hold:** No on both.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** std::sort with a rule for equal depths
- **Must stay the same:** Order, including equal depths. The list keeps last frame's order, so ties depend on history
- **How to prove it:** Run both sorts on recorded lists; orders must match except for exact ties, whose picture must match
- **Gain:** About 92 % fewer comparisons at 200 particles; time not known
- **Effort:** S
- **Risk:** equal depths could swap
- **Where:** ParticleEmitter.cpp:637-681
- **Recommendation:** Modernise: a normal sort.

### <a name="uifx-75"></a>UIFX-75: Each particle's six corners are computed and sent every frame

**Still makes sense: partly** · Limit

- **What it does:** Position, turning towards the camera, colour ramps and size are worked out on the processor. Six corners per particle; one buffer and draw per emitter.
- **Why:** The effect format mixes many curves and random values that old shaders could not run (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 6 corners per particle, no shared corners
- **Does the reason still hold:** Partly. The curves can stay on the processor. Six corners, a buffer per emitter and camera turning can go.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** One shared stream; instancing in the browser
- **Must stay the same:** Corner positions, colours, order between emitters
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** One third fewer corners with an index list; time not known
- **Effort:** M
- **Risk:** rounding at corners; order between emitters must stay
- **Where:** ParticleEmitter.cpp:177,685-720
- **Recommendation:** Modernise: four corners with one shared index list, or one record per particle drawn as an instance.

### <a name="uifx-76"></a>UIFX-76: One draw per emitter, sorted by its middle point

**Still makes sense: partly** · Experience

- **What it does:** Emitters are drawn from back to front by the centre of their box.
- **Why:** See-through effects must be drawn from back to front.
- **Basis for the reason:** counted
- **Does the reason still hold:** Partly. The order stays. Neighbours in that order with the same shader could share a draw.
- **If it changed, a player would notice:** Wrong overlap if reordered.
- **Modern way:** Merge equal neighbours
- **Must stay the same:** Order
- **How to prove it:** Compare a recorded list of draws (texture, vertices, order) and the final image, bit for bit, before and after.
- **Gain:** not known
- **Effort:** M
- **Risk:** low if only neighbours merge
- **Where:** ParticleEmitter.cpp (LocalShaderPrimitive); ShaderPrimitiveSorter.cpp:587-589
- **Recommendation:** Keep the order; merge only direct neighbours.

### <a name="uifx-77"></a>UIFX-77: Colliding particles look up ground and floor every frame

**Still makes sense: partly** · Experience

- **What it does:** Terrain height plus a floor search per particle per step.
- **Why:** Sparks and snow must land on the ground.
- **Basis for the reason:** counted
- **Does the reason still hold:** Partly. The landing stays; near particles repeat almost the same search.
- **If it changed, a player would notice:** Particles would sink or float.
- **Modern way:** Reuse the floor found last step
- **Must stay the same:** Landing points
- **How to prove it:** Compare positions per step
- **Gain:** not known
- **Effort:** M
- **Risk:** wrong floor on stairs
- **Where:** ParticleEmitter.cpp:1473-1478,1779-1860,2331-2338
- **Recommendation:** Keep. Modernise only if a profile shows it.

### <a name="uifx-78"></a>UIFX-78: Looping effects off screen stop after they are filled

**Still makes sense: yes** · Limit

- **What it does:** An endless effect not drawn this frame is paused once every part has looped or after 20 s.
- **Why:** Saves work off screen; the wait lets it look full when first seen (the code checks "looped once").
- **Basis for the reason:** counted
- **Original limit:** 20 s
- **Does the reason still hold:** Yes on both: good practice.
- **If it changed, a player would notice:** Effects would restart visibly.
- **Must stay the same:** the whole behaviour
- **Where:** ParticleEffectAppearance.cpp:293-324
- **Recommendation:** Keep.

### <a name="uifx-79"></a>UIFX-79: Long pauses are cut to 2 s and run in steps of 0.25 s

**Still makes sense: yes** · Limit

- **What it does:** A frame longer than 2 s counts as 2 s.
- **Why:** Comment: otherwise the game could lock up while particles catch up.
- **Basis for the reason:** stated
- **Original limit:** 2 s; 0.25 s
- **Does the reason still hold:** Yes, more so in the browser, where a hidden page can pause for long.
- **If it changed, a player would notice:** A stall after switching back.
- **Must stay the same:** the whole behaviour
- **Where:** ParticleEffectAppearance.cpp:283-289,332-338
- **Recommendation:** Keep.

### <a name="uifx-80"></a>UIFX-80: New particles are spread along the emitter's path

**Still makes sense: yes** · Art

- **What it does:** Start points lie between the last and present position.
- **Why:** Comment: helps remove the spurting look of moving emitters.
- **Basis for the reason:** stated
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Dotted trails behind speeders.
- **Must stay the same:** the whole behaviour
- **Where:** ParticleEmitter.cpp:1360-1370
- **Recommendation:** Keep.

### <a name="uifx-81"></a>UIFX-81: An effect's box shrinks only every 17th time

**Still makes sense: yes** · Limit

- **What it does:** It grows at once and shrinks after more than 16 smaller results. Above 500 m radius it counts as always visible.
- **Why:** Avoids rebuilding the visibility model each frame (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 16; 500 m
- **Does the reason still hold:** Yes, while DPVS is used.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** ParticleEffectAppearance.cpp:388-425
- **Recommendation:** Keep.

### <a name="uifx-82"></a>UIFX-82: Each mesh particle is a full game object

**Still makes sense: partly** · Limit

- **What it does:** Shapes such as debris create an object with its own appearance.
- **Why:** Reuses the normal drawing path (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 512 at once
- **Does the reason still hold:** Partly. Simple, but heavy to create.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Object pool
- **Must stay the same:** Look and timing
- **How to prove it:** Compare draws
- **Gain:** not known
- **Effort:** M
- **Risk:** leftover state in reused objects
- **Where:** ParticleEmitter.cpp (createSingleParticleMesh)
- **Recommendation:** Modernise only if measured: reuse finished objects.

### <a name="uifx-83"></a>UIFX-83: Weapon and movement trails stop beyond 256 m

**Still makes sense: partly** · Experience · [Question 27](README.md#decisions-for-akilleez)

- **What it does:** Swooshes farther than 256 m are not drawn; each is a smooth curve built on the processor with one draw.
- **Why:** Saves far draws (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 256 m
- **Does the reason still hold:** Partly. A blade trail at 256 m is tiny; ship and speeder trails are larger.
- **If it changed, a player would notice:** Longer visible trails.
- **Must stay the same:** the whole behaviour
- **Where:** ConfigClientParticle.cpp:47,117; SwooshAppearance.cpp:502-512,542-543,684-721
- **Recommendation:** Keep. Ask Akilleez together with particle distance.

### <a name="uifx-84"></a>UIFX-84: The swoosh centre is worked out oddly

**Still makes sense: unknown** · Unknown

- **What it does:** The centre used for the distance test is min + (min - max)/2, which lies outside the box.
- **Why:** Probably a mistake; no comment.
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Unknown. It only shifts the 256 m limit by about the trail's size.
- **If it changed, a player would notice:** Trails vanish slightly earlier or later.
- **Must stay the same:** the whole behaviour
- **Where:** SwooshAppearance.cpp:495-506
- **Recommendation:** Keep: same in native.

### <a name="uifx-85"></a>UIFX-85: Lightning uses 50 shared shapes

**Still makes sense: yes** · Limit

- **What it does:** 50 random bolts are made once and shared by all lightning.
- **Why:** Spares making 100 random points per bolt (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 50 bolts, 100 points, 5 bolts per effect
- **Does the reason still hold:** Yes. Cheap and looks varied.
- **If it changed, a player would notice:** Nothing visible.
- **Must stay the same:** the whole behaviour
- **Where:** LightningManager.cpp:30-110; LightningBolt.h:39; LightningAppearance.h:128
- **Recommendation:** Keep.

### <a name="uifx-86"></a>UIFX-86: Lightning changes shape 12 times a second in steps of 0.03 s

**Still makes sense: yes** · Art

- **What it does:** A new shape every 1/12 s; time steps never exceed 0.03 s.
- **Why:** Comment: the visual breaks with large time steps. The 12 per second gives the flicker.
- **Basis for the reason:** stated
- **Original limit:** 1/12 s; 0.03 s
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Lightning would flicker differently.
- **Must stay the same:** the whole behaviour
- **Where:** LightningAppearance.cpp:647,686-690
- **Recommendation:** Keep.

### <a name="uifx-87"></a>UIFX-87: Quality setting for far particles cannot go above normal

**Still makes sense: partly** · Limit · [Question 27](README.md#decisions-for-akilleez)

- **What it does:** The value is clamped to 1; the slider runs from 0.25 to 1.
- **Why:** Protected slow machines: only downward choices (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 1.0
- **Does the reason still hold:** Partly.
- **If it changed, a player would notice:** More far particles if allowed.
- **Must stay the same:** the whole behaviour
- **Where:** ParticleEffectAppearance.cpp:849; SwgCuiOptGraphics.cpp (sliderParticleLodBias)
- **Recommendation:** Ask Akilleez with the particle distance question.

### <a name="uifx-88"></a>UIFX-88: Loot effects follow a 16 m rule and stopped effects may linger 30 s

**Still makes sense: yes** · Experience

- **What it does:** Auto-loot only within 16 m; effects told to stop may finish for up to 30 s.
- **Why:** Feel and tidy endings (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 16 m; 30 s
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Effects would cut off.
- **Must stay the same:** the whole behaviour
- **Where:** ClientEffectManager.cpp:62,101-141,393,794
- **Recommendation:** Keep.

### <a name="uifx-144"></a>UIFX-144: Particle curves are read from control points each time

**Still makes sense: yes** · Art

- **What it does:** Size, speed and colour follow short curves, straight or smooth. Curves with one value return at once.
- **Why:** Artists shape effects with a few points.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes. Curves remember their position; colours search from the start, which is short.
- **If it changed, a player would notice:** Effects would look different.
- **Must stay the same:** the whole behaviour
- **Where:** WaveForm.cpp:607-745; ColorRamp.cpp:300-400
- **Recommendation:** Keep.

### <a name="uifx-145"></a>UIFX-145: Some particle curves get a new random value every update

**Still makes sense: partly** · Art

- **What it does:** "Continuous" curves draw a random value each time they are read, so the flicker follows the frame rate.
- **Why:** Flicker made by artists at the speeds of their day (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Partly. At low frame rates flames flicker less often than on native.
- **If it changed, a player would notice:** Flicker that matches native at low frame rates.
- **Must stay the same:** the whole behaviour
- **Where:** WaveForm.cpp:694-705
- **Recommendation:** Keep; reaching a higher frame rate solves it.

### <a name="uifx-146"></a>UIFX-146: Animated particle pictures have 1, 4 or 16 frames

**Still makes sense: yes** · Limit

- **What it does:** Frames sit in a 1, 2 or 4 wide square; other counts only warn.
- **Why:** Square sheets waste no space (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 1, 4, 16
- **Does the reason still hold:** Yes. The shipped art follows it.
- **If it changed, a player would notice:** Broken animation.
- **Must stay the same:** the whole behaviour
- **Where:** ParticleTexture.cpp:318-343
- **Recommendation:** Keep.

### <a name="uifx-147"></a>UIFX-147: Marks on the ground are an optional HD addition, switched off

**Still makes sense: partly** · Port · [Question 40](README.md#decisions-for-akilleez)

- **What it does:** Scorch marks, footprints and blood can be projected on the ground: 256 marks, 96 corners each, seen to 180 m. The shipped setting is off.
- **Why:** Added by the HD project; the original game did not have it here.
- **Basis for the reason:** counted
- **Original limit:** 256 marks; 180 m
- **Does the reason still hold:** Partly. It changes the picture, so it is Akilleez's decision.
- **If it changed, a player would notice:** New marks after explosions.
- **Must stay the same:** the whole behaviour
- **Where:** GroundScene.cpp:1110-1126; ProjectedDecalManager.h:190-205; nextgen.cfg (enableProjectedDecals=false)
- **Recommendation:** Keep off. Earlier the browser could switch it on at the next start and native could not (R2-HDNG-03).

### <a name="uifx-148"></a>UIFX-148: Ground marks are chosen by words in the effect name

**Still makes sense: no** · Port

- **What it does:** Names containing "explosion", "blaster", "footstep" or "blood" each give one kind of mark. Footprints always point the same way.
- **Why:** Quick to add without new data (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** No. Unrelated effects can match, and footprints ignore the walking direction.
- **If it changed, a player would notice:** Marks that fit the effect.
- **Must stay the same:** the whole behaviour
- **Where:** GroundScene.cpp:690-720
- **Recommendation:** Improve only if Akilleez wants the feature on.

### <a name="uifx-149"></a>UIFX-149: Wetness, snow and wind build up and fade at their own speeds

**Still makes sense: yes** · Port · [Question 40](README.md#decisions-for-akilleez)

- **What it does:** Surfaces wet faster than they dry; steps are smooth at any frame rate; indoors everything fades four times faster.
- **Why:** Comments give the reasons.
- **Basis for the reason:** stated
- **Does the reason still hold:** Yes as a design. The shipped settings leave it off.
- **If it changed, a player would notice:** A different weather look if on.
- **Must stay the same:** the whole behaviour
- **Where:** WeatherSurfaceController.cpp:318-365
- **Recommendation:** Keep off unless Akilleez asks.

## Input

### <a name="uifx-89"></a>UIFX-89: Input is collected in order, up to 512 events per device per frame

**Still makes sense: yes** · Limit

- **What it does:** Keyboard, mouse and joystick events are read once a frame and replayed in the order they happened.
- **Why:** Nothing is lost between frames; order matters for quick key and mouse use.
- **Basis for the reason:** counted
- **Original limit:** 512 per device
- **Does the reason still hold:** Yes on both. A very fast mouse at a very low frame rate could exceed 512: 1,000 events a second fill it in about half a second.
- **If it changed, a player would notice:** Lost clicks after a long stall.
- **Must stay the same:** the whole behaviour
- **Where:** DirectInput.cpp:279,317-344,407-440 and DirectInput::update
- **Recommendation:** Keep. The browser merges mouse moves per frame, which makes overflow unlikely.

### <a name="uifx-90"></a>UIFX-90: Mouse movement is doubled above a speed threshold

**Still makes sense: partly** · Experience

- **What it does:** The engine copies the Windows setting: fast moves count double or four times.
- **Why:** DirectInput gives raw movement, so the engine rebuilt the pointer feel of Windows.
- **Basis for the reason:** counted
- **Original limit:** Thresholds 6 and 10
- **Does the reason still hold:** Partly. Native: yes. In the browser an unlocked mouse is already accelerated; INP-05 and INP-06 fixed that.
- **If it changed, a player would notice:** A different pointer feel.
- **Owner or related work:** input (INP-05, INP-06)
- **Where:** SetupClientObject.cpp:67-76; MouseCursor.cpp:55-64,140-149
- **Recommendation:** Keep as fixed.

### <a name="uifx-91"></a>UIFX-91: Sensitivity works only for diagonal pointer moves

**Still makes sense: no** · Unknown · [Question 4](README.md#decisions-for-akilleez)

- **What it does:** The multiplier is applied only when both the sideways and the up-down movement are not zero.
- **Why:** Looks like "and" written for "or". No comment.
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** No as a design. It has no effect at the default sensitivity of 1.0 (ConfigClientGame.cpp:1124).
- **If it changed, a player would notice:** At other settings the pointer would move evenly.
- **Modern way:** Use "or"
- **Must stay the same:** Default setting unchanged
- **How to prove it:** At 1.0 the path is equal
- **Effort:** S
- **Risk:** changes feel for players who moved the slider
- **Where:** CuiIoWin.cpp:691-707
- **Recommendation:** Ask Akilleez: a faithful fix or a faithful quirk?

### <a name="uifx-92"></a>UIFX-92: Mouse sensitivity rounds down to whole pixels

**Still makes sense: partly** · Limit · [Question 4](README.md#decisions-for-akilleez)

- **What it does:** The scaled movement is cut to a whole number, so small moves can vanish at low sensitivity.
- **Why:** Pointer positions are whole numbers.
- **Basis for the reason:** counted
- **Original limit:** 1 pixel
- **Does the reason still hold:** Partly. Carrying the remainder is easy now; DirectInput.cpp already does it for its own scale.
- **If it changed, a player would notice:** Smoother slow aiming at low sensitivity.
- **Must stay the same:** the whole behaviour
- **Where:** CuiIoWin.cpp:701-702
- **Recommendation:** Ask Akilleez: it changes the feel.

### <a name="uifx-93"></a>UIFX-93: Double click is 0.30 s and key repeat starts after 0.5 s

**Still makes sense: yes** · Experience

- **What it does:** Fixed in code, not taken from the system.
- **Why:** Feel; no comment. The repeat line has a "make this work right" note.
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 0.30 s; 0.5 s
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Different handling.
- **Must stay the same:** the whole behaviour
- **Where:** CuiIoWin.cpp:145,330
- **Recommendation:** Keep.

### <a name="uifx-94"></a>UIFX-94: The camera eases towards its target

**Still makes sense: yes** · Experience

- **What it does:** Inertia 3.5 for the chase camera and 5.0 in first person, adjustable from 0 to 30.
- **Why:** Smooth camera feel.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** A stiff or loose camera.
- **Must stay the same:** the whole behaviour
- **Where:** ConfigClientUserInterface.cpp:150,229; SwgCuiOptControls.cpp:110
- **Recommendation:** Keep.

### <a name="uifx-95"></a>UIFX-95: The pointer is drawn as part of the interface

**Still makes sense: partly** · Port · [Question 25](README.md#decisions-for-akilleez)

- **What it does:** The shipped HD setting turns the system pointer off, so the pointer moves only when a frame is drawn. The browser version cannot use a system pointer while the mouse is locked.
- **Why:** Native default is a system pointer (ConfigClientGraphics.cpp:110). Why HD turned it off is not stated in the config.
- **Basis for the reason:** counted
- **Original limit:** One frame of delay
- **Does the reason still hold:** Partly. At low frame rates the pointer feels slow. A real pointer needs an unlocked mouse in menus.
- **If it changed, a player would notice:** A pointer that follows the hand even when frames are slow.
- **Modern way:** System pointer from the same art when unlocked
- **Must stay the same:** Pointer art and click point
- **How to prove it:** Clicks land on the same widget
- **Gain:** response, not frame time: up to one frame
- **Effort:** M
- **Risk:** switching between locked and unlocked mouse
- **Owner or related work:** input (INP-04)
- **Where:** CuiLayer\_CursorInterface.cpp:169-193; remaster\_gfx.cfg (useHardwareMouseCursor=0); deficiency INP-04, GFX-023
- **Recommendation:** Ask Akilleez, then the input lane: release the lock in menus and show the game's own pointer picture.

### <a name="uifx-96"></a>UIFX-96: Left-handed mouse swap is done by the engine

**Still makes sense: yes** · Experience

- **What it does:** DirectInput reports physical buttons, so the engine swaps them. The browser already reports swapped buttons, so the port says "no swap".
- **Why:** DirectInput ignores the Windows setting.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes on both.
- **If it changed, a player would notice:** Swapped twice.
- **Must stay the same:** the whole behaviour
- **Where:** DirectInput.cpp:796-799; NOTES-input.md (divergence 5)
- **Recommendation:** Keep.

### <a name="uifx-97"></a>UIFX-97: Game controllers are checked every drawn frame in the browser

**Still makes sense: yes** · Port

- **What it does:** The page asks for the pad state on each animation frame.
- **Why:** Browsers have no events for sticks.
- **Basis for the reason:** stated
- **Does the reason still hold:** Yes. No other way exists.
- **If it changed, a player would notice:** Late or missing stick input.
- **Owner or related work:** input (R2-INP-07)
- **Where:** NOTES-input.md (Game controllers); library\_swg\_dinput.js
- **Recommendation:** Keep. Finding pads only at start (R2-INP-07) is open work.

### <a name="uifx-98"></a>UIFX-98: The page measures its position on every mouse move

**Still makes sense: no** · Port

- **What it does:** Each move asks the browser for the canvas rectangle.
- **Why:** A simple port; the size is already tracked elsewhere.
- **Basis for the reason:** counted
- **Does the reason still hold:** No.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Reuse the tracked rectangle
- **Must stay the same:** Pointer position
- **How to prove it:** Input lane test
- **Gain:** not known
- **Effort:** S
- **Risk:** scrolling page
- **Owner or related work:** input (INP-12)
- **Where:** library\_swg\_win32.js; deficiency INP-12
- **Recommendation:** Modernise: already recorded as INP-12.

### <a name="uifx-99"></a>UIFX-99: Force feedback and the keyboard display are dead ends

**Still makes sense: no** · Limit

- **What it does:** Force effects never load even in native, because the files are inside archives. The Logitech G15 display code still runs its checks.
- **Why:** Hardware of the time.
- **Basis for the reason:** counted
- **Does the reason still hold:** No, but they cost almost nothing and cannot work in a browser.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** NOTES-input.md (Force feedback); deficiency GU-20, GU-21
- **Recommendation:** Keep as is.

### <a name="uifx-150"></a>UIFX-150: Held keys repeat once per drawn frame

**Still makes sense: partly** · Limit

- **What it does:** After 0.5 s (or at once) a held key sends its command every frame.
- **Why:** Fits movement keys, which are read each frame.
- **Basis for the reason:** counted
- **Does the reason still hold:** Partly. Movement is scaled by time elsewhere; any command that is not would run faster at higher frame rates. No such case was looked for.
- **If it changed, a player would notice:** Nothing for movement.
- **Must stay the same:** the whole behaviour
- **Where:** InputMap.cpp:53,1018-1060
- **Recommendation:** Keep; check single commands only if a problem is reported.

### <a name="uifx-151"></a>UIFX-151: Shift, Ctrl and Alt switch to another key map

**Still makes sense: yes** · Experience

- **What it does:** Each combination has its own small map that can borrow the plain one. Releasing a key sends the command it started with.
- **Why:** Lets players bind any combination; no stuck keys.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Stuck or lost keys.
- **Must stay the same:** the whole behaviour
- **Where:** InputMap.cpp:640-770
- **Recommendation:** Keep.

### <a name="uifx-152"></a>UIFX-152: Key settings are written straight to a file

**Still makes sense: yes** · Experience

- **What it does:** Changes are saved when the player accepts the page.
- **Why:** Keeps bindings between sessions.
- **Basis for the reason:** counted
- **Does the reason still hold:** Yes. In the browser this depends on saved files surviving a reload, which FILES-29 has fixed.
- **If it changed, a player would notice:** Lost bindings.
- **Must stay the same:** the whole behaviour
- **Where:** InputMap.cpp:342-366; SwgCuiOptKeymap.cpp:225-236,640-650
- **Recommendation:** Keep.

### <a name="uifx-153"></a>UIFX-153: Asian text input is built for Windows versions up to XP

**Still makes sense: partly** · Limit

- **What it does:** The code loads the Windows input library and knows Chinese input programs by file name and version.
- **Why:** No common way to read the typed syllables existed then (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** Windows 98 to XP
- **Does the reason still hold:** Partly. The browser has its own standard for this; the port feeds it into the old code, but only when a page setting is on (GU-28).
- **If it changed, a player would notice:** Chinese, Japanese and Korean players could type.
- **Modern way:** Browser composition events as already built
- **Must stay the same:** Text and message lengths
- **How to prove it:** Type a phrase in each language
- **Gain:** function, not speed
- **Effort:** S to switch on
- **Risk:** medium: needs real testers
- **Owner or related work:** engine (GU-28, GU-29)
- **Where:** IMEManager.cpp:27,43-66
- **Recommendation:** Modernise in the input lane: decide whether to switch it on.

## Options and detected defaults

### <a name="uifx-100"></a>UIFX-100: Quality presets lower the shipped view distance

**Still makes sense: no** · Limit · [Question 6](README.md#decisions-for-akilleez)

- **What it does:** "Cinematic" sets 3,072 m view, 224 m bushes and 160 m grass. The browser starts at 8,192 m, 64 m and 288 m. So it lowers view and grass, and raises bushes. In the test setup (8,192, 192, 128 m) it lowers only the view.
- **Why:** The preset values are called provisional starting points in pass44/presets/README.md. The view slider end dates from smaller distances (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** View: 3,072 m preset and 4,096 m slider end, against 8,192 m shipped.
- **Does the reason still hold:** No for the view distance, on both. The menu with these presets is only in the test setup layout: the installed HD copy, the release folder and the browser copy have no such list, so players there cannot pick Cinematic.
- **If it changed, a player would notice:** A player who picks "Cinematic" would keep the full view.
- **Modern way:** 8,192 m as the top view value; bush and grass values as Akilleez decides
- **Must stay the same:** Other presets, or as Akilleez decides
- **How to prove it:** Read back each setting after choosing each preset
- **Gain:** none: protects quality
- **Effort:** S
- **Risk:** slower for players on low presets if those change too
- **Where:** SwgCuiOptGraphics.cpp:646,655,656,882; ClientProceduralTerrainAppearance.cpp:178-206,335-353; remaster\_gfx.cfg:46,48,67; logs/modernize/EFFECTIVE-SETTINGS.tsv
- **Recommendation:** Ask Akilleez: which native version should the browser match for view, bush and grass distance, and may a preset lower the view below it?

### <a name="uifx-101"></a>UIFX-101: "Defaults" for plants ignores the shipped distances

**Still makes sense: no** · Limit · [Question 6](README.md#decisions-for-akilleez)

- **What it does:** In the shipped menu layout the button sets fixed values: 32 m grass and 64 m bushes. The sliders end at 64 and 128 m. Only the test setup layout reads the settings file, and it rejects values over 640 m.
- **Why:** Fixed values and slider ends come from the original menu (inferred). The 640 m limit matches the end of the newer slider.
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 32 and 64 m fixed; 640 m limit in the test setup layout.
- **Does the reason still hold:** No for grass: Defaults cuts it from 288 to 32 m in the browser. For bushes it gives 64 m, the same as a fresh start there. In the test setup it gives 128 and 192 m.
- **If it changed, a player would notice:** Grass stays as far as shipped after pressing Defaults.
- **Modern way:** Same top value
- **Must stay the same:** Shipped value
- **How to prove it:** Press Defaults and read back
- **Effort:** S
- **Risk:** low
- **Where:** SwgCuiOptTerrain.cpp:33-46,98,101; ConfigClientTerrain.cpp:235-246
- **Recommendation:** Ask Akilleez with the item above: Defaults should mean the shipped values.

### <a name="uifx-102"></a>UIFX-102: Shader and feature checks that hide options

**Still makes sense: partly** · Limit

- **What it does:** Object fading needs shader 1.1; smoothing, bloom and shimmer ask the renderer first.
- **Why:** Graphics cards without pixel shaders existed; the setup program could even force shader 0, 1.1, 1.4 or 2.0 (Options.cpp:717-741).
- **Basis for the reason:** counted
- **Original limit:** Shader 1.1
- **Does the reason still hold:** Partly. The 1.1 test always passes now. The renderer checks still matter in the browser.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiOptGraphics.cpp (checkFadeObjects to checkEnableAntialias, about :955-1055)
- **Recommendation:** Keep: harmless.

### <a name="uifx-103"></a>UIFX-103: Smoothing and screen effects exclude each other

**Still makes sense: partly** · Limit · [Question 13](README.md#decisions-for-akilleez)

- **What it does:** Edge smoothing is switched off when screen effects are on.
- **Why:** D3D9 could not read a smoothed picture back for effects (inferred; the code only calls it a guard).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Partly. WebGL 2 can copy a smoothed picture into a normal one. It is a renderer decision.
- **If it changed, a player would notice:** Smooth edges and bloom together.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiOptGraphics.cpp (checkEnableAntialias block)
- **Recommendation:** Leave to the graphics area; ask Akilleez, as bloom changes the picture.

### <a name="uifx-104"></a>UIFX-104: Low-memory choices for characters, models and textures

**Still makes sense: no** · Limit

- **What it does:** The setup program picks a small cache under 256 MB, medium under 512 MB, and low-detail models under 400 MB. The client preloads the world only from 375 MB.
- **Why:** Stated by the numbers: 512 MB was the recommended memory (SwgClientSetup.cpp:498-518).
- **Basis for the reason:** counted
- **Original limit:** 256, 375, 400, 512 MB
- **Does the reason still hold:** No, but none triggers now: the shipped file says cache\_large and the limit is thousands of MB.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** Options.cpp:749-756; PageAdvanced.cpp:106-117; ConfigClientGame.cpp:1114-1116
- **Recommendation:** Keep. The preload itself belongs to the LOAD area.

### <a name="uifx-105"></a>UIFX-105: Shipped settings are one machine's saved file

**Still makes sense: partly** · Unknown

- **What it does:** options.cfg says 1920 x 1080, 75 Hz and 5.1 sound; a later file changes size and rate.
- **Why:** The setup program detected and saved them; the header says auto-generated.
- **Basis for the reason:** counted
- **Original limit:** 75 Hz; 1920 x 1080
- **Does the reason still hold:** Partly. The overridden values do nothing. The speaker choice is still active.
- **If it changed, a player would notice:** Only the speaker choice can be heard.
- **Modern way:** Neutral defaults
- **Must stay the same:** Look and sound on the reference machine
- **How to prove it:** List effective settings before and after
- **Effort:** S
- **Risk:** low
- **Where:** app/cfg/hd-v29/options.cfg and DERIVATION
- **Recommendation:** Clean up when the public defaults are decided.

### <a name="uifx-106"></a>UIFX-106: Several new checkboxes do nothing in the browser

**Still makes sense: no** · Port · [Question 26](README.md#decisions-for-akilleez)

- **What it does:** Options for other renderers and effects can be ticked without any effect.
- **Why:** The menu is shared with native.
- **Basis for the reason:** counted
- **Does the reason still hold:** No for the browser.
- **If it changed, a player would notice:** Fewer confusing switches.
- **Modern way:** Ask the renderer what it supports
- **Must stay the same:** Saved values
- **How to prove it:** Toggle each and compare
- **Effort:** S
- **Risk:** low
- **Owner or related work:** hd-nextgen (HDNG-44)
- **Where:** SwgCuiOptGraphics.cpp:594-632; deficiency GU-25, HDNG-44; NextGenOptionsBridge.cpp
- **Recommendation:** Modernise: grey out what the browser does not support. Akilleez approves the menu change.

### <a name="uifx-107"></a>UIFX-107: Sliders have 100 steps

**Still makes sense: yes** · Experience

- **What it does:** Every slider moves in hundredths of its range.
- **Why:** Simple common control.
- **Basis for the reason:** counted
- **Original limit:** 100 steps
- **Does the reason still hold:** Yes. On a longer range a step grows (about 72 m for 1,024 to 8,192 m), which is fine.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiOptBase.cpp:32-33,286-295
- **Recommendation:** Keep.

### <a name="uifx-108"></a>UIFX-108: The name range slider ends at 128 m

**Still makes sense: yes** · Experience

- **What it does:** Default 32 m, range 8 to 128 m.
- **Why:** Readability; it also limits line-of-sight tests (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Original limit:** 128 m
- **Does the reason still hold:** Yes. Seeing names farther would be an advantage in play.
- **If it changed, a player would notice:** Names from farther away.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiOptMisc.cpp:93; ConfigClientUserInterface.cpp:181
- **Recommendation:** Keep.

### <a name="uifx-109"></a>UIFX-109: Interface settings are saved ten seconds after a change

**Still makes sense: yes** · Experience

- **What it does:** Settings and chat history are written once 10 s have passed after a change.
- **Why:** Avoids writing on every small change (inferred).
- **Basis for the reason:** inferred
- **Original limit:** 10 s
- **Does the reason still hold:** Yes in native. In the browser, closing the page early can lose the last change; the files lane has a save checkpoint for this.
- **If it changed, a player would notice:** Window positions could be lost.
- **Owner or related work:** files (R2-FILES-01)
- **Where:** CuiSettings.cpp:882-890; CuiChatHistory.cpp:807-815; ConfigClientUserInterface.cpp:243
- **Recommendation:** Keep.

### <a name="uifx-137"></a>UIFX-137: A version number can reset everybody's interface settings

**Still makes sense: yes** · Experience

- **What it does:** Raising one number makes every client return to the default windows.
- **Why:** The comment says so.
- **Basis for the reason:** stated
- **Does the reason still hold:** Yes. Raising it by mistake would wipe players' layouts.
- **If it changed, a player would notice:** Lost window layouts.
- **Must stay the same:** the whole behaviour
- **Where:** CuiPreferences.cpp:118-120
- **Recommendation:** Keep, and never raise it in passing.

### <a name="uifx-154"></a>UIFX-154: The interface scale slider does nothing

**Still makes sense: no** · Port · [Question 39](README.md#decisions-for-akilleez)

- **What it does:** The slider (1 to 3) and the presets write a value in nextgen.cfg that no code reads. The size stays at 2.0 whatever the player chooses.
- **Why:** Reason unknown; the menu bridge was probably added before the link to the interface (inferred).
- **Basis for the reason:** behaviour counted, reason unknown
- **Does the reason still hold:** No on both. At 1080p a fixed 2.0 leaves half the usual room; at 4K it fits.
- **If it changed, a player would notice:** Players could choose their own size.
- **Modern way:** Set the factor the interface already uses
- **Must stay the same:** 2.0 at 4K
- **How to prove it:** Read back the factor and compare a 4K picture
- **Gain:** a working option, not frame time
- **Effort:** S
- **Risk:** medium: windows must stay on screen
- **Where:** SwgCuiOptGraphics.cpp:690-707,1049-1051; NextGenOptionsBridge.cpp; remaster\_gfx.cfg:73-74
- **Recommendation:** Ask Akilleez: connect the slider, and which size should each screen start with?

### <a name="uifx-155"></a>UIFX-155: Settings named in a file beat the player's saved choice at each start

**Still makes sense: partly** · Limit

- **What it does:** If a settings file names a value, the saved one is ignored. So view distance, detail and shadows return to the shipped values after a restart.
- **Why:** Lets a settings file force values for testing or repair (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Partly on both. It protects the HD look, but a player's changes vanish without a word. The test setup keeps accepted presets with its own switch.
- **If it changed, a player would notice:** Choices would last.
- **Modern way:** Treat shipped values as defaults
- **Must stay the same:** First start identical
- **How to prove it:** Change, restart and read back
- **Gain:** a lasting choice, not frame time
- **Effort:** M
- **Risk:** old saved files may suddenly count
- **Where:** OptionManager.cpp:350-395
- **Recommendation:** Ask Akilleez: should players' choices last, with the shipped values only as the start?

### <a name="uifx-156"></a>UIFX-156: A second preset list in the shipped menu asks for effects, not detail

**Still makes sense: no** · Port · [Question 26](README.md#decisions-for-akilleez)

- **What it does:** "Next-Gen Preset" offers five entries. It sets about 60 effect switches. The shipped state matches none of them, so it shows Custom, and only Cancel brings it back.
- **Why:** Made for the newer native renderer (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** No for the browser: the renderer ignores it (HDNG-44). Native reads the file itself, but the shipped scene grade masks at least the grading switches.
- **If it changed, a player would notice:** Fewer switches without effect.
- **Must stay the same:** the whole behaviour
- **Where:** NextGenOptionsBridge.cpp:1110-1300; SwgCuiOptGraphics.cpp:505-521; nextgen.cfg
- **Recommendation:** Handle with the checkboxes that do nothing.

### <a name="uifx-157"></a>UIFX-157: Some options start from settings, others from fixed values

**Still makes sense: yes** · Experience

- **What it does:** Names, chat and damage text take their defaults from settings; loot, radar and helmet options are fixed in code.
- **Why:** Options were added over many years (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes. Players see one menu.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiOptMisc.cpp:78-164; SwgCuiOptUi.cpp:196-315; SwgCuiOptChat.cpp:77-151; SwgCuiOptCombat.cpp:27-69
- **Recommendation:** Keep.

### <a name="uifx-158"></a>UIFX-158: Text sizes and ranges have gentle limits

**Still makes sense: yes** · Experience

- **What it does:** Damage text 0.25 to 2 times, floating text 0.33 to 3, bubbles 0.1 to 3, names 0.25 to 4, combat messages from 1 to 128 m.
- **Why:** Keeps text readable (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes. These sliders already help at 4K.
- **If it changed, a player would notice:** Unreadable extremes.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiOptCombat.cpp:27-36; SwgCuiOptUi.cpp:276; SwgCuiOptChat.cpp:81,141; SwgCuiOptMisc.cpp:90
- **Recommendation:** Keep.

### <a name="uifx-159"></a>UIFX-159: Space and controller options have wide ranges and safe defaults

**Still makes sense: yes** · Experience

- **What it does:** Dead zone 0.1, hat snap 60 degrees, zoom 1 to 3, dead zone of the pointer up to 700 pixels.
- **Why:** Fits many joysticks (inferred).
- **Basis for the reason:** behaviour counted, reason inferred
- **Does the reason still hold:** Yes.
- **If it changed, a player would notice:** Harder flying.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiOptControls.cpp:104-193; CuiPreferences.cpp:288-313
- **Recommendation:** Keep.

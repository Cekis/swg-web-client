# World: terrain, plants, objects, space

[Back to the overview](README.md). How to read an entry: [guide](README.md#how-to-read-the-full-record).

173 decisions. Still makes sense: 93 yes, 48 partly, 27 no, 5 unknown.

**Systems:** [Terrain detail levels](#terrain-detail-levels) · [Terrain chunks and tiles](#terrain-chunks-and-tiles) · [Terrain drawing and caches](#terrain-drawing-and-caches) · [Terrain generation](#terrain-generation) · [Flora](#flora) · [Visibility](#visibility) · [Draw sorting and batching](#draw-sorting-and-batching) · [Mesh detail levels](#mesh-detail-levels) · [Shadows and lights](#shadows-and-lights) · [Portals and interiors](#portals-and-interiors) · [Skinned characters](#skinned-characters) · [Water](#water) · [Sky and environment](#sky-and-environment) · [Space scenes](#space-scenes) · [World loading distances](#world-loading-distances) · [Component objects](#component-objects)

## Terrain detail levels

### <a name="geo-01"></a>GEO-01: Ground squares get larger with distance

**Still makes sense: yes** · Limit

- **What it does:** The ground is a tree of square chunks. A chunk's wanted size is (distance - near radius) / (threshold x chunk width) + 1, so far ground uses bigger, coarser squares.
- **Why:** Every chunk has the same number of points (chunk 8 m, 2 x 2 tiles in every planet .trn read), so coarser chunks keep the point count bounded as the view grows.
- **Basis for the reason:** counted
- **Original limit:** Planet maps are 16,384 m wide. At full detail 8,192 m radius would be about 3.3 million 8 m chunks (pi x 8192 squared / 64).
- **Does the reason still hold:** yes: Full detail everywhere is still far too much.
- **Native x64 today:** Full detail everywhere is still far too much.
- **Browser today:** Same. Rori standing still already draws 2,466 terrain groups (PERF-CPU census, run d4).
- **If it changed, a player would notice:** Fewer or more visible hills and texture blocks at distance.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** PERF-TERRAIN
- **Where:** ClientProceduralTerrainAppearance\_LevelOfDetail.cpp:280-327
- **Recommendation:** Keep. The HD values (near radius 22, threshold 8) are the look.

### <a name="geo-02"></a>GEO-02: Near radius of full detail

**Still makes sense: yes** · Art

- **What it does:** Inside the near radius the distance counts as 0, so the ground stays at the finest level. The installed HD copy and the browser use 22 (default 4.5). The test setup uses 60: the slider stops at 30, but a file value is not limited.
- **Why:** Original default 4.5 follows the memory table of the next entry. HD raised it for the look.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** The line where ground texture blocks and shapes change would move closer.
- **Must stay the same:** the whole behaviour
- **Where:** LevelOfDetail.cpp:280-298; ConfigClientTerrain.cpp:270; remaster\_gfx.cfg
- **Recommendation:** Keep 22 and 8 exactly.

### <a name="geo-03"></a>GEO-03: Slider limits chosen by memory size

**Still makes sense: no** · Limit

- **What it does:** The maximum terrain detail depended on the memory limit: 750 MB or more gives 30/8, over 562 MB 16/5, over 375 MB 12/4, over 262 MB 8/3, else 4/2. 64-bit builds always get 30/8.
- **Why:** The numbers are memory limits in the code.
- **Basis for the reason:** stated
- **Original limit:** 262 to 750 MB of client memory.
- **Does the reason still hold:** no: Already lifted by the 64-bit branch.
- **Native x64 today:** Already lifted by the 64-bit branch.
- **Browser today:** Also lifted: wasm64 defines the LP64 macro, so the first branch is compiled.
- **If it changed, a player would notice:** Nothing at the shipped values. Letting players go past 30 is a new look, not a repair.
- **Must stay the same:** the whole behaviour
- **Where:** ClientProceduralTerrainAppearance.cpp:286-324
- **Recommendation:** Keep as is. The old table is dead code in 64-bit builds.

### <a name="geo-04"></a>GEO-04: Distances measured from a rounded position with a tiny offset

**Still makes sense: yes** · Limit

- **What it does:** The camera position is rounded to a metre and 0.012345 is added before chunk distances are computed. The tree is only re-evaluated when the rounded metre changes, the ground is dirty or work is unfinished.
- **Why:** The comment says tools that orbit at an exact distance made chunks flicker. The metre step avoids walking the tree every frame.
- **Basis for the reason:** stated
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Without it, ground squares could flicker between two sizes when standing at an exact distance.
- **Must stay the same:** the whole behaviour
- **Where:** LevelOfDetail.cpp:205-208; ClientProceduralTerrainAppearance.cpp:1108-1133
- **Recommendation:** Keep.

### <a name="geo-05"></a>GEO-05: Height bias switched off

**Still makes sense: unknown** · Unknown

- **What it does:** Code can add up to 50 to the distance on steep terrain (factor 8). Default and HD: off.
- **Why:** The comment says the bias should be set per map or region and not be arbitrary. Why it was switched off is not recorded.
- **Basis for the reason:** stated
- **Does the reason still hold:** not shown
- **If it changed, a player would notice:** Turning it on changes mountains and slopes at distance.
- **Must stay the same:** the whole behaviour
- **Where:** LevelOfDetail.cpp:300-309; ConfigClientTerrain.cpp:279-281
- **Recommendation:** Keep off. It has never been part of the shipped look.

### <a name="geo-06"></a>GEO-06: Far ground refinement for the HD view

**Still makes sense: yes** · Art

- **What it does:** HD delays the change from 8 to 16 unit chunks and coarser by up to 8 steps (farTerrainDetailPercent 50), always monotonic so neighbours still match.
- **Why:** The comment says the curve must stay monotonic for neighbour stitching. The value is an HD look choice.
- **Basis for the reason:** stated
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Far mountains would lose shape.
- **Must stay the same:** the whole behaviour
- **Where:** LevelOfDetail.cpp:312-318; remaster\_gfx.cfg
- **Recommendation:** Keep.

### <a name="geo-07"></a>GEO-07: Ground is built out to 8,192 m

**Still makes sense: yes** · Art

- **What it does:** Build radius = max(5,793 m, the smaller of the far clip and farTerrainRadius, itself capped at 8,192). HD gets 8,192 m.
- **Why:** 5,793 is 4096 x root 2, the diagonal of the old 4,096 m far clip. 8,192 is half of a 16,384 m planet.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** The horizon would come closer.
- **Must stay the same:** the whole behaviour
- **Where:** LevelOfDetail.cpp:615-620; remaster\_gfx.cfg farTerrainRadius, cameraFarPlane
- **Recommendation:** Keep 8,192 m.

### <a name="geo-08"></a>GEO-08: Four children must exist before a square splits

**Still makes sense: yes** · Experience

- **What it does:** A coarse chunk stays drawn until all four finer chunks are ready, then they are swapped in one frame.
- **Why:** Otherwise there would be a hole or overlapping ground. The rule follows directly from the code.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** A visible switch of ground shape in one step, as in the original. Without the rule: holes.
- **Must stay the same:** the whole behaviour
- **Where:** LevelOfDetail.cpp:393-410
- **Recommendation:** Keep. The ground does not fade between levels, and adding a fade would be a new look.

### <a name="geo-09"></a>GEO-09: Unneeded chunks are freed at once

**Still makes sense: no** · Limit

- **What it does:** When a finer set of chunks is no longer wanted, it is destroyed immediately. Walking back generates it again.
- **Why:** It keeps memory at the minimum. No comment gives the reason.
- **Basis for the reason:** inferred
- **Original limit:** The memory table above shows clients of 262 to 750 MB were expected.
- **Does the reason still hold:** no: Memory is no longer the limit.
- **Native x64 today:** Memory is no longer the limit.
- **Browser today:** Generation shares processor time with everything else at equal priority (row W32-03), so repeated work hurts more than in native.
- **If it changed, a player would notice:** Nothing in a still picture. When running back and forth, ground detail would arrive sooner.
- **Modern way:** Least-recently-used pool with a size limit; drop entries when a building or player city changes the ground there.
- **Must stay the same:** Which chunk size is chosen at each distance. Only the wait before it appears may shrink.
- **How to prove it:** Compare the 8 maps of a reused chunk with a fresh one, byte for byte, along a recorded walk.
- **Gain:** not known; needs the count of regenerated chunks on a route. Generation time per chunk is not in any run so far.
- **Effort:** M
- **Risk:** Stale ground after a structure is placed if invalidation misses the pool.
- **Where:** LevelOfDetail.cpp:77-91, 383-388, 414-418
- **Recommendation:** Modernise: keep a bounded list of recently released chunks and reuse them if the seed area is unchanged. Least-recently-used pool with a size limit; drop entries when a building or player city changes the ground there.

### <a name="geo-10"></a>GEO-10: Neighbouring squares differ by at most one level

**Still makes sense: yes** · Limit

- **What it does:** A chunk beside a larger drawn neighbour may not split, and edge triangles are chosen from nine patterns so that edges meet.
- **Why:** Two edges with a different number of points leave cracks. The patterns exist only for one level of difference.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes: Still the simplest crack-free method.
- **Native x64 today:** Still the simplest crack-free method.
- **Browser today:** Same. Skirts or shader morphing would alter the silhouette.
- **If it changed, a player would notice:** Cracks of sky in the ground.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** PERF-TERRAIN keeps the same patterns
- **Where:** LevelOfDetail.cpp:506-541; ShaderSet.cpp:59-201
- **Recommendation:** Keep the rule and the nine patterns.

### <a name="geo-11"></a>GEO-11: Terrain work queue uses linear searches

**Still makes sense: partly** · Limit

- **What it does:** Each new chunk request is compared with the finished and pending lists one by one, and low priorities are pruned when pending exceeds twice the new count.
- **Why:** The to-do comment asks for a better scheme. The queue was expected to be short.
- **Basis for the reason:** stated
- **Does the reason still hold:** partly: Fine for short queues.
- **Native x64 today:** Fine for short queues.
- **Browser today:** The HD radius makes the first queue long. Its length has not been counted.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** A hash set keyed by chunk position and size, same priorities.
- **Must stay the same:** Priority order: frame number plus closeness, doubled in view (374-379).
- **How to prove it:** Same order of generated chunks in a replayed request list.
- **Gain:** not known
- **Effort:** S
- **Risk:** Low.
- **Where:** LevelOfDetail.cpp:1050-1091
- **Recommendation:** Modernise only after counting the queue on arrival in a new area. A hash set keyed by chunk position and size, same priorities.

### <a name="geo-12"></a>GEO-12: One thread builds the ground

**Still makes sense: no** · Limit

- **What it does:** One worker called ClientTerrain takes one request at a time and shares one scratch buffer. Terrain, unlike other systems, already ran off the main thread.
- **Why:** One spare thread matches a two-processor machine. The single scratch buffer makes a second worker impossible without change. The reason is not written down.
- **Basis for the reason:** inferred
- **Does the reason still hold:** no: Machines have many processors.
- **Native x64 today:** Machines have many processors.
- **Browser today:** Workers exist, but each needs memory and a slot; all run at equal priority (W32-03).
- **If it changed, a player would notice:** Coarse ground would sharpen sooner after travel or when running. The final picture is the same.
- **Must stay the same:** The generated chunk data and the all-four-children rule.
- **How to prove it:** Hash all chunk maps for a fixed list of positions with 1 and N workers.
- **Gain:** up to N times faster fill if generation is the limit; not measured.
- **Effort:** M
- **Risk:** The random generator, bitmap and fractal caches are shared by the generator and must be made per worker first.
- **Where:** LevelOfDetail.cpp:652-655, 796-848, 928
- **Recommendation:** Modernise after the audit in the generation section: two or three workers, each with its own scratch buffer.

### <a name="geo-13"></a>GEO-13: All finished chunks are added in one frame

**Still makes sense: no** · Limit

- **What it does:** Everything the worker finished since the last frame is inserted at once, including creation of its plants. There is no time budget on the main side. A to-do comment asks to spread it.
- **Why:** The to-do shows it was known and left.
- **Basis for the reason:** stated
- **Does the reason still hold:** no: Causes a hitch when many finish together.
- **Native x64 today:** Causes a hitch when many finish together.
- **Browser today:** Worse, since each plant and vertex upload costs more here.
- **If it changed, a player would notice:** Shorter stalls while running. Detail may appear a frame or two later than now.
- **Must stay the same:** Groups of four stay complete, so no holes. Nearest first.
- **How to prove it:** Frame-time trace on a recorded run, and the same final set of chunks.
- **Gain:** not known; needs a running-player trace. The only profiled spot is standing still (arch/DESIGN.md).
- **Effort:** S
- **Risk:** Low.
- **Where:** LevelOfDetail.cpp:854-911, 1037
- **Recommendation:** Modernise: insert complete groups of four until a small time budget is spent, nearest first.

### <a name="geo-14"></a>GEO-14: Changed ground is rebuilt and swapped in one go

**Still makes sense: yes** · Experience

- **What it does:** When a building or city flattens the land, all touched chunks are rebuilt and swapped together, then plants are placed again.
- **Why:** A partial swap would show cracks between old and new ground.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Land would change in patches, with gaps.
- **Must stay the same:** the whole behaviour
- **Where:** LevelOfDetail.cpp:913-1015, 1128-1185
- **Recommendation:** Keep.

### <a name="geo-15"></a>GEO-15: At most five detail steps when the world starts

**Still makes sense: partly** · Limit

- **What it does:** The first fill stops at level 5 so the loading screen can end, then the rest streams in.
- **Why:** No comment. It bounds the start-up work.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: Faster machines could finish more behind the loading screen.
- **Native x64 today:** Faster machines could finish more behind the loading screen.
- **Browser today:** Loading time matters more; the present balance is reasonable.
- **If it changed, a player would notice:** More detail at first sight, but a longer loading screen.
- **Must stay the same:** the whole behaviour
- **Where:** LevelOfDetail.cpp:673
- **Recommendation:** Keep. Ask Akilleez only if they want sharper ground at the first frame in exchange for loading time.

### <a name="geo-16"></a>GEO-16: Flora distance changes wait a quarter second

**Still makes sense: yes** · Experience

- **What it does:** A new grass or bush distance takes effect after 0.25 s without change.
- **Why:** The comment says a radius change rebuilds the whole grid, so dragging a slider must not do it every frame.
- **Basis for the reason:** stated
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** The game would stall while dragging the slider.
- **Must stay the same:** the whole behaviour
- **Where:** ClientProceduralTerrainAppearance.cpp:156-178
- **Recommendation:** Keep.

### <a name="geo-17"></a>GEO-17: Specular ground needs a new world to switch

**Still makes sense: partly** · Limit

- **What it does:** Turning shiny ground on or off is stored and only applied when the ground is created again.
- **Why:** The comment says changes are deferred until terrain is re-created, because every chunk holds a shader made for one choice.
- **Basis for the reason:** stated
- **Does the reason still hold:** partly: Harmless.
- **Native x64 today:** Harmless.
- **Browser today:** Same.
- **If it changed, a player would notice:** The option would work at once.
- **Must stay the same:** the whole behaviour
- **Where:** ClientProceduralTerrainAppearance.cpp:211, 517-521
- **Recommendation:** Keep; not worth work.

### <a name="geo-18"></a>GEO-18: Bumpy and shiny ground gated by video memory

**Still makes sense: no** · Limit

- **What it does:** Bumpy ground needs pixel shader 1.1 and, on 32-bit, 375 MB. Shiny ground needs pixel shader 2.0 and 100 MB of video memory.
- **Why:** The checks are in the code.
- **Basis for the reason:** stated
- **Original limit:** Shader model 1.1 or 2.0, 100 MB.
- **Does the reason still hold:** no: Any card passes.
- **Native x64 today:** Any card passes.
- **Browser today:** The backend reports a fixed texture budget (set6-src/draw/Api.inc:30), and the census shows all terrain on the shiny shaders, so the gate passes.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Where:** ClientProceduralTerrainAppearance.cpp:769-787
- **Recommendation:** Keep as harmless.

## Terrain chunks and tiles

### <a name="geo-19"></a>GEO-19: Tile is a fan of eight triangles

**Still makes sense: yes** · Limit

- **What it does:** Each 4 m tile has 9 points and 8 triangles around its centre. Border patterns drop triangles beside coarser ground.
- **Why:** The centre point lets the edge patterns change without moving the middle, and a height is stored every 2 m.
- **Basis for the reason:** inferred
- **Original limit:** Pole distance 2 m, from the .trn files (chunk 8 m, 2 tiles, 2 poles per tile).
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Slopes and creases would change, as would where feet touch the ground: the server uses the same heights.
- **Must stay the same:** the whole behaviour
- **Where:** ClientChunk.cpp:97-133
- **Recommendation:** Keep. This is the shape of the land.

### <a name="geo-20"></a>GEO-20: Up to four grounds blend on one tile

**Still makes sense: yes** · Art · [Question 11](README.md#decisions-for-akilleez)

- **What it does:** A tile looks at its 3 x 3 neighbours. Grounds of higher priority spread over it with quarter, half or three-quarter masks in four rotations.
- **Why:** This makes the soft, irregular borders between grass, dirt, rock and road. The masks and priorities are authored data.
- **Basis for the reason:** counted
- **Original limit:** The list holds up to 3 blended layers over a base, matching the largest terrain shader (terrain\_dot3\_blend3\_spec).
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Hard, repeating edges between ground types.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** PERF-TERRAIN holds its regrouping idea
- **Where:** ClientChunk.cpp:373-623
- **Recommendation:** Keep every layer, its order and its mask. Akilleez has asked for this explicitly.

### <a name="geo-21"></a>GEO-21: No guard against a fifth ground type

**Still makes sense: unknown** · Unknown

- **What it does:** The list for blended grounds has room for three. A debug check catches a fourth; in release builds the check is gone and the write would go past the array.
- **Why:** The check exists only in debug builds, so the content was expected never to reach it.
- **Basis for the reason:** inferred
- **Does the reason still hold:** not shown: Same risk as the browser.
- **Native x64 today:** Same risk as the browser.
- **Browser today:** Memory is overwritten silently.
- **If it changed, a player would notice:** Normally nothing; a crash or wrong ground tile if some map corner has five families in a 3 x 3 area.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** S
- **Risk:** None for the scan.
- **Where:** ClientChunk.cpp:373-623; sharedTerrain/src/shared/generator/FastKeyList.h insertIfNotExists
- **Recommendation:** Ask for a data scan: run the generator over each planet and count the families per 3 x 3 area. If one exceeds four, decide with Akilleez which layer the original dropped.

### <a name="geo-22"></a>GEO-22: Lower layers used only the first picture

**Still makes sense: no** · Limit

- **What it does:** Originally each blended lower layer and every chunk 64 m or wider used the first texture variant. HD keeps the authored variants (keepMaterialVariants 1).
- **Why:** The comment says stock optimises lower blend layers to child zero.
- **Basis for the reason:** stated
- **Does the reason still hold:** no: Lifted in HD.
- **Native x64 today:** Lifted in HD.
- **Browser today:** Lifted too, as the setting ships.
- **If it changed, a player would notice:** More repeated ground pictures if undone.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** done in HD
- **Where:** ClientChunk.cpp:446, 605-607, 716-717
- **Recommendation:** Keep the HD choice.

### <a name="geo-23"></a>GEO-23: Ground texture repeats once or twice

**Still makes sense: yes** · Art

- **What it does:** materialRepeat allows 1 or 2 only. HD uses 2 for finer ground texture.
- **Why:** The comment says the repeat must be a whole number so neighbouring tiles agree at the seam.
- **Basis for the reason:** stated
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Seams in the ground.
- **Must stay the same:** the whole behaviour
- **Where:** ClientChunk.cpp:150-152; remaster\_gfx.cfg
- **Recommendation:** Keep 2.

### <a name="geo-24"></a>GEO-24: Shader set found by a linear walk

**Still makes sense: yes** · Limit

- **What it does:** For every tile the chunk searches its shader sets one by one.
- **Why:** A chunk has at most 4 tiles here, so at most 4 sets.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **Must stay the same:** the whole behaviour
- **Where:** ClientChunk.cpp:741-755
- **Recommendation:** Keep; the list is at most four long.

### <a name="geo-25"></a>GEO-25: Eight maps copied into every chunk

**Still makes sense: partly** · Limit

- **What it does:** Each chunk keeps its own copy of heights, colours, shaders, flora and normals. The normals map is read again only by a debug and test path in the client.
- **Why:** The scratch buffer is reused for the next chunk, so the data must be copied out.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: Memory is cheap.
- **Native x64 today:** Memory is cheap.
- **Browser today:** Memory is tighter, but a chunk's normals are 100 or fewer points of 12 bytes: about 1 KB, so 10,240 chunks hold about 10 MB.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **How to prove it:** Search all readers of the member, then compare a full frame.
- **Gain:** about 10 MB at most (estimate above).
- **Effort:** S
- **Risk:** Low.
- **Where:** ClientChunk.cpp:206, 262-263, 668-687, 777, 1068-1110
- **Recommendation:** Modernise only if memory becomes a limit: stop copying the normals when the test path is compiled out.

### <a name="geo-26"></a>GEO-26: Terrain hides nothing

**Still makes sense: unknown** · Unknown

- **What it does:** Code exists to let hills block what is behind them (a box or the real mesh), but useOcclusion is false by default and not set in HD.
- **Why:** No reason is recorded for switching it off. Possible causes are its cost or objects wrongly hidden; nothing in the code decides it.
- **Basis for the reason:** inferred
- **Does the reason still hold:** not shown: Hills never save draws.
- **Native x64 today:** Hills never save draws.
- **Browser today:** Draws are the main cost, so it matters more.
- **If it changed, a player would notice:** Nothing if exact. The box form can hide things that stick out over a ridge.
- **Modern way:** The existing useRealGeometryForOcclusion path, off-screen first.
- **Must stay the same:** Every pixel. A hidden object must have been fully covered.
- **How to prove it:** Draw once with and once without; the images must be identical on a set of hilly poses.
- **Gain:** not known; flat Rori will show little, mountains more.
- **Effort:** M
- **Risk:** The browser runs the original dPVS library compiled to wasm, but its terrain occluder path has not been tried there, so test it first.
- **Owner or related work:** none; PERF-CPU owns culling
- **Where:** ClientChunk.cpp:828-924; ConfigClientTerrain.cpp:267, 269
- **Recommendation:** Modernise by experiment: use the real-mesh form at a conservative coarse level, count hidden draws in hilly places, and compare pictures. The existing useRealGeometryForOcclusion path, off-screen first.

### <a name="geo-27"></a>GEO-27: Grass only on fine ground, far plants up to 128 m chunks

**Still makes sense: yes** · Limit

- **What it does:** Near plants are only created on chunks of 16 m or less, far ones on chunks of 128 m or less.
- **Why:** Coarse chunks have too few map points to place small plants.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Plants would float or sink.
- **Must stay the same:** the whole behaviour
- **Where:** ClientChunk.cpp:1002
- **Recommendation:** Keep. With HD's near radius the grass circle lies within fine ground; not checked at 288 m on steep land.

## Terrain drawing and caches

### <a name="geo-28"></a>GEO-28: Whole ground copied to the card each frame

**Still makes sense: no** · Limit

- **What it does:** Every visible tile's nine points are packed again each frame into changing buffers of up to 256 KB, sorted by shader, then drawn.
- **Why:** It joins many small tiles with one shader into fewer draws. Small static buffers would each have needed a draw. No comment states the reason.
- **Basis for the reason:** inferred
- **Original limit:** 256 KB per batch: 485 to 809 tiles of 28 + 8n bytes x 9 points.
- **Does the reason still hold:** no: Costly but bearable.
- **Native x64 today:** Costly but bearable.
- **Browser today:** Terrain took 22.9 ms and 2,514 of 4,066 draws at the Rori spot (arch/DESIGN.md).
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** Draw order of layers, exact point positions, lighting and blending.
- **How to prove it:** Their own frame comparison; nothing more needed from this audit.
- **Gain:** 22.9 ms towards their 3 ms target (their figures).
- **Effort:** L
- **Risk:** In their notes.
- **Owner or related work:** PERF-TERRAIN (logs/perf-fanout/terrain/handover)
- **Where:** ClientTerrainSorter.cpp:40, 410-536
- **Recommendation:** Modernise as PERF-TERRAIN already does: tiles stay in fixed buffers on the card.

### <a name="geo-29"></a>GEO-29: Two processor tests per tile

**Still makes sense: no** · Limit

- **What it does:** For each tile and frame the processor tests its sphere against the view and its triangles for facing away.
- **Why:** It saves copying and drawing tiles that cannot be seen. This paid off while vertices were copied every frame.
- **Basis for the reason:** inferred
- **Does the reason still hold:** no: Marginal with today's cards.
- **Native x64 today:** Marginal with today's cards.
- **Browser today:** Costs time and forces the per-frame rebuild.
- **If it changed, a player would notice:** Nothing: the card rejects the same triangles.
- **Must stay the same:** the whole behaviour
- **Gain:** part of the 22.9 ms above.
- **Effort:** M
- **Risk:** Low.
- **Owner or related work:** PERF-TERRAIN
- **Where:** ShaderSet.cpp:595-641
- **Recommendation:** Modernise with the fixed buffers above, testing whole chunks only.

### <a name="geo-30"></a>GEO-30: Sixteen-bit numbering limits a buffer

**Still makes sense: partly** · Limit

- **What it does:** Triangles name their points with 16-bit numbers, so a buffer holds at most 65,535 points.
- **Why:** 16-bit was the common index format of the engine's static index buffers.
- **Basis for the reason:** counted
- **Original limit:** 7,281 tiles x 9 points = 65,529; 65,535 is reserved by WebGL2 as the restart mark.
- **Does the reason still hold:** partly: 32-bit works on every card.
- **Native x64 today:** 32-bit works on every card.
- **Browser today:** WebGL2 supports 32-bit indices as standard. 16-bit still uses half the memory.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** PERF-TERRAIN
- **Where:** ShaderSet.cpp:59-201, 287; PERF-TERRAIN handover ClientTerrainStaticBatches
- **Recommendation:** Keep 16-bit in pages; 7,281 tiles per page is enough that the limit no longer costs draws.

### <a name="geo-31"></a>GEO-31: Cloud shadows and lot overlay are extra passes

**Still makes sense: partly** · Art

- **What it does:** Moving cloud shadow and the building-lot overlay are drawn as separate layers over the ground.
- **Why:** They have their own shader and blending. The separate pass follows from the pixel program size limit already described in the brief.
- **Basis for the reason:** counted
- **Does the reason still hold:** partly: Fine.
- **Native x64 today:** Fine.
- **Browser today:** The cloud layer sends 187,830 triangles on top of 251,903 for the ground itself, but in only 33 draws.
- **If it changed, a player would notice:** The drifting cloud shade over land.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** MATERIALS audit
- **Where:** ShaderSet.cpp:595-641; census: 33 cloud draws, 187,830 triangles
- **Recommendation:** Keep the look. Joining it into the ground shader is materials work: leave to the MATERIALS audit.

### <a name="geo-32"></a>GEO-32: Free lists for chunk memory never shrink

**Still makes sense: yes** · Limit

- **What it does:** Used chunk maps go to free lists with room for 2,048 entries of each kind, warmed at start, behind one lock, and never returned until exit.
- **Why:** It avoids asking the system for memory while playing.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: Still sensible.
- **Native x64 today:** Still sensible.
- **Browser today:** More so: browser memory never shrinks anyway, and its allocator takes a global lock.
- **Must stay the same:** the whole behaviour
- **Where:** Cache.cpp; ClientChunk MemoryBlockManager 1000
- **Recommendation:** Keep.

### <a name="geo-33"></a>GEO-33: All planet ground textures load at the start

**Still makes sense: partly** · Limit

- **What it does:** Every ground shader and texture of the planet is loaded before entering. A to-do comment asks not to.
- **Why:** preloadGroups is on in production builds; disk reads during play would stall. The to-do says it was a stopgap.
- **Basis for the reason:** stated
- **Original limit:** Hard-disk seek time, not stated in the source.
- **Does the reason still hold:** partly: A solid-state disk could load on demand.
- **Native x64 today:** A solid-state disk could load on demand.
- **Browser today:** Files are read through the browser's storage, and a missing texture would show as unpainted ground (R2-GFX-08), so loading first is safer.
- **If it changed, a player would notice:** Shorter loading, with a risk of ground popping in.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** LOAD audit
- **Where:** ShaderCache.cpp:176-178; ConfigClientTerrain.cpp:283
- **Recommendation:** Keep. Speeding up the load itself belongs to the LOAD audit.

### <a name="geo-34"></a>GEO-34: Blended shader list only grows

**Still makes sense: no** · Limit

- **What it does:** Each new blend is appended to a list that is searched from the start each time. Code to drop unused entries after 5 s exists, but nothing calls it.
- **Why:** The release call has no callers in the terrain library, so the clean-up has been dead since it was written or since a later change.
- **Basis for the reason:** counted
- **Does the reason still hold:** no: Searches get longer in long sessions.
- **Native x64 today:** Searches get longer in long sessions.
- **Browser today:** Same, and each entry holds a card program and textures.
- **If it changed, a player would notice:** Nothing at first; slower ground building after long travel.
- **Must stay the same:** The same shader object for the same layers, so grouping stays the same.
- **How to prove it:** Replay lookups through both and compare results.
- **Gain:** not known; count entries after a planet crossing.
- **Effort:** S
- **Risk:** Low.
- **Where:** ShaderCache.cpp:351-386, 456-481
- **Recommendation:** Modernise: a hash map keyed by the layers and masks. Leave the clean-up off.

## Terrain generation

### <a name="geo-35"></a>GEO-35: Ground is computed from layers of rules, not stored

**Still makes sense: partly** · Limit

- **What it does:** Heights, colours, ground textures and plants come from an ordered list of layers (areas, filters, effects) in each planet's .trn file. Nothing is stored as a finished map.
- **Why:** No comment states it. A 16,384 m planet at 4 m spacing is about 16.8 million points (4096 squared), so a finished map with height, normal, colour, shader and plants would be hundreds of megabytes per planet at 2003 sizes.
- **Basis for the reason:** inferred
- **Original limit:** 4096 x 4096 points x 20 bytes = 335 MB per planet (own estimate of the record size).
- **Does the reason still hold:** partly: Disk and memory could hold a baked map now, but server and client must agree on heights, so the rules stay the source of truth.
- **Native x64 today:** Disk and memory could hold a baked map now, but server and client must agree on heights, so the rules stay the source of truth.
- **Browser today:** Baked results would save processor time but add downloads per planet.
- **If it changed, a player would notice:** Any difference in result moves the ground under players and plants.
- **Must stay the same:** the whole behaviour
- **How to prove it:** Byte comparison of every generated chunk map, cached against fresh.
- **Gain:** not known
- **Owner or related work:** PERF-TERRAIN, PERF-STREAM-01
- **Where:** sharedTerrain/generator/TerrainGenerator.cpp:1842-1950; planet .trn files
- **Recommendation:** Keep the rules and their order exactly. Optional: cache generated chunks (heights, shaders) keyed by planet, chunk and generator version, so revisited ground is not recomputed.

### <a name="geo-36"></a>GEO-36: Order and mixing of the layers

**Still makes sense: yes** · Art

- **What it does:** Later layers change the result of earlier ones, with soft edges from the area and filter falloff (amount map).
- **Why:** This is how the world builders shaped each planet: the order and feathering are authored data.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Different hills, paint and plant borders.
- **Must stay the same:** the whole behaviour
- **Where:** TerrainGenerator.cpp:1842-1863 and layer affect calls
- **Recommendation:** Keep exactly. Do not merge or reorder layers.

### <a name="geo-37"></a>GEO-37: Unneeded layers skipped per chunk

**Still makes sense: yes** · Limit

- **What it does:** Before running a layer the generator checks whether its area touches the chunk and whether the requested maps need it.
- **Why:** Saves work with the same result.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Where:** TerrainGenerator.cpp:1842-1863
- **Recommendation:** Keep.

### <a name="geo-38"></a>GEO-38: Plant randomness tied to the chunk's position

**Still makes sense: yes** · Art

- **What it does:** In the original mode the random seed comes from a hash of the chunk's start position.
- **Why:** The same place always gives the same plants, on every machine, without storing them.
- **Basis for the reason:** counted
- **Original limit:** The seed depends on chunk start and size, so changing the chunk size changes every plant.
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Trees and bushes would stand elsewhere.
- **Must stay the same:** the whole behaviour
- **Where:** TerrainGenerator.cpp:1943-1950
- **Recommendation:** Keep. This also means chunk size (8 m) must not be changed as an optimisation.

### <a name="geo-39"></a>GEO-39: Ground texture choice held constant over larger tiles

**Still makes sense: yes** · Art

- **What it does:** A family of ground textures is made constant over 4-point tiles, while the variant within the family still changes.
- **Why:** Neighbouring points then share a family, which the blending needs. The variants keep the ground from repeating.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Different texture borders on the ground.
- **Must stay the same:** the whole behaviour
- **Where:** TerrainGenerator.cpp:2073-2129 (synchronizeShaders)
- **Recommendation:** Keep exactly.

### <a name="geo-40"></a>GEO-40: Normals from neighbouring heights

**Still makes sense: yes** · Limit

- **What it does:** Ground normals are the sum of cross products with neighbouring points, computed per chunk with a border.
- **Why:** Cheap and smooth; the border lets neighbours match.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Lighting on slopes would change.
- **Must stay the same:** the whole behaviour
- **Where:** TerrainGenerator.cpp:2000-2066
- **Recommendation:** Keep the result.

### <a name="geo-41"></a>GEO-41: One shared cache for noise and bitmaps

**Still makes sense: partly** · Limit

- **What it does:** Fractal and bitmap groups prepare one shared working cache per chunk, so two chunks cannot be generated at once with the same generator.
- **Why:** One processor core was the normal case.
- **Basis for the reason:** inferred
- **Original limit:** One generation at a time.
- **Does the reason still hold:** partly: Helper threads would need one cache per thread.
- **Native x64 today:** Helper threads would need one cache per thread.
- **Browser today:** Same. Generation on a helper is already under study; the shared cache is the obstacle to more than one helper.
- **If it changed, a player would notice:** nothing if results match; fast travel would fill in sooner.
- **Must stay the same:** the whole behaviour
- **How to prove it:** Byte comparison of chunk maps between one and several workers.
- **Gain:** not known
- **Effort:** M
- **Risk:** Hidden shared state in other effects (not all were read).
- **Owner or related work:** PERF-TERRAIN, PERF-STREAM-01
- **Where:** TerrainGenerator.cpp (fractalGroup.prepare)
- **Recommendation:** Modernise: give each worker its own cache, then generate several chunks at once.

### <a name="geo-42"></a>GEO-42: Chunk coordinates are 16-bit

**Still makes sense: yes** · Limit

- **What it does:** Quadtree coordinates are short integers, limited to plus or minus 32,768.
- **Why:** Smaller nodes. The largest map needs only plus or minus 1,024 chunks (16,384 / 8 / 2).
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Where:** sharedTerrain TerrainQuadTree.cpp:171-172
- **Recommendation:** Keep. There is 32 times headroom.

### <a name="geo-43"></a>GEO-43: Ground height comes from whatever chunk is loaded

**Still makes sense: partly** · Limit

- **What it does:** Asking for the ground height uses the first drawable chunk covering the point, which may be a coarse one.
- **Why:** Avoids generating fine ground just to answer a height question.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: Far objects placed on coarse ground can float or sink a little until the finer chunk arrives.
- **Native x64 today:** Far objects placed on coarse ground can float or sink a little until the finer chunk arrives.
- **Browser today:** Same.
- **If it changed, a player would notice:** Small height steps of far objects when ground detail changes.
- **Must stay the same:** the whole behaviour
- **Where:** sharedTerrain TerrainQuadTree/ProceduralTerrainAppearance.cpp:721
- **Recommendation:** Keep. Movement and server agreement depend on it.

### <a name="geo-44"></a>GEO-44: Up to 10,240 chunks kept

**Still makes sense: yes** · Limit

- **What it does:** The client may hold 10,240 chunks (shared default 40,960) in the older chunk path.
- **Why:** Memory cap.
- **Basis for the reason:** counted
- **Original limit:** 10,240 chunks.
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** nothing in the detail-level path, which keeps its own tree.
- **Must stay the same:** the whole behaviour
- **Where:** ConfigClientTerrain / ConfigSharedTerrain maximumNumberOfChunksAllowed
- **Recommendation:** Keep.

### <a name="geo-45"></a>GEO-45: Trees and bushes only read from the finest 8 m chunks

**Still makes sense: yes** · Limit

- **What it does:** Solid and non-solid plants are only taken from chunks up to 8 m.
- **Why:** Coarser chunks have too few points to give the same plants.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Plants would jump as chunks change size.
- **Must stay the same:** the whole behaviour
- **Where:** sharedTerrain ProceduralTerrainAppearance.cpp:45, 365, 399 (FLORA\_ALLOWED\_DISTANCE)
- **Recommendation:** Keep. It also means raising plant distance makes the client build fine 8 m chunks further out, which is the hidden cost of longer tree distance.

### <a name="geo-143"></a>GEO-143: Ground borders are hard cuts because soft ones cost more blending

**Still makes sense: partly** · Limit · [Question 37](README.md#decisions-for-akilleez)

- **What it does:** Where a ground texture's area fades out, it stops at a fixed strength. A second version, written next to it but switched off, scatters both grounds across the soft zone.
- **Why:** The comment on the switched-off version says "this causes better looking terrain, but more shader blends".
- **Basis for the reason:** stated
- **Original limit:** Number of blended ground materials per tile; the drawing code allows four.
- **Does the reason still hold:** partly: The blending cost is far less important now, but the shipped look and plant placement were made with the hard cut.
- **Native x64 today:** The blending cost is far less important now, but the shipped look and plant placement were made with the hard cut.
- **Browser today:** Every extra blend is another pass or material draw in the present renderer, so the cost still counts there.
- **If it changed, a player would notice:** Mixed, speckled borders between grass, sand and rock instead of clear edges. Layers that place plants by ground type would also move some plants.
- **Must stay the same:** ground heights, collidable plants, default look
- **How to prove it:** Side-by-side pictures and a list of plants that move. Server and client must agree on collidable plants.
- **Effort:** M
- **Risk:** Later layers can read the ground type, so plants may move. The random stream must also stay the same.
- **Where:** sharedTerrain generator AffectorShader.cpp:103-107, 131-135, 324-328
- **Recommendation:** Keep. Offer it to Akilleez as an option only, because it changes the picture everywhere.

### <a name="geo-144"></a>GEO-144: Areas are circles, boxes, polygons and lines tested point by point

**Still makes sense: partly** · Limit

- **What it does:** Each layer area is tested for every ground point. Circles and boxes also have a row version for whole chunks; polygons and lines walk all their corners for each point.
- **Why:** Simple shapes are small to store and quick to test. Polygon detail was bounded by the author, not by code.
- **Basis for the reason:** counted
- **Does the reason still hold:** partly: Correct, but long lines cost corners x points.
- **Native x64 today:** Correct, but long lines cost corners x points.
- **Browser today:** Same, on the main thread.
- **If it changed, a player would notice:** nothing if results are identical
- **Must stay the same:** the whole behaviour
- **How to prove it:** Byte comparison of every chunk map.
- **Gain:** not known; count corners per planet file first.
- **Effort:** S
- **Owner or related work:** PERF-TERRAIN
- **Where:** generator Boundary.cpp:81-155, 480-590, 1174-1215, 1637-1680
- **Recommendation:** Possible: skip line segments that cannot reach the chunk, keeping the same arithmetic for the rest.

### <a name="geo-145"></a>GEO-145: Filters ask what earlier layers produced

**Still makes sense: yes** · Art

- **What it does:** A layer can be limited by height, slope, direction, noise, picture or the ground texture already chosen, each with a soft edge.
- **Why:** Lets artists say "snow above this height" or "rock on steep slopes" instead of painting.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Snow lines, cliffs and plant belts would move.
- **Must stay the same:** the whole behaviour
- **Where:** generator Filter.cpp:34-53, 75, 242, 661, 836, 990, 1081
- **Recommendation:** Keep, with the order. It is why layers cannot be merged or reordered safely.

### <a name="geo-146"></a>GEO-146: Roads and rivers are smoothed from the ground below them

**Still makes sense: yes** · Art

- **What it does:** Road heights are the average of three neighbouring samples. Rivers only step downhill, in steps of about 0.35 m (5 degrees over 4 m).
- **Why:** Roads should not copy every bump, and water should not run uphill.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Bumpy roads or uphill rivers.
- **Must stay the same:** the whole behaviour
- **Where:** generator HeightData.cpp createRoadData, createRiverData
- **Recommendation:** Keep. The data is stored in the planet files.

### <a name="geo-147"></a>GEO-147: Road and river height found by walking a list

**Still makes sense: partly** · Limit

- **What it does:** For each ground point near a road or river, the game walks the stored points in order until it finds the right pair.
- **Why:** Not stated. Short lists make it cheap.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: A binary search gives the same pair when the points are in order along the chosen axis; that is not guaranteed for bent roads.
- **Native x64 today:** A binary search gives the same pair when the points are in order along the chosen axis; that is not guaranteed for bent roads.
- **Browser today:** Same.
- **If it changed, a player would notice:** nothing if the same pair is found
- **Must stay the same:** the whole behaviour
- **How to prove it:** Same pair for every point of every road and river.
- **Gain:** not known
- **Effort:** S
- **Where:** generator HeightData.cpp Segment::find; AffectorRoad.cpp:141-215; AffectorRiver.cpp:137-210
- **Recommendation:** Measure first. Change only for segments proved to be in order.

### <a name="geo-148"></a>GEO-148: River bed edges wander with noise

**Still makes sense: yes** · Art

- **What it does:** A river's width follows a noise curve along its length, and bank and bottom have their own ground textures.
- **Why:** Natural looking banks.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Straight, canal-like rivers.
- **Must stay the same:** the whole behaviour
- **Where:** generator AffectorRiver.cpp:41-42, 155-205
- **Recommendation:** Keep.

## Flora

### <a name="geo-46"></a>GEO-46: Bushes and small plants stop at 64 m although HD asks for 1,024 m

**Still makes sense: no** · Limit · [Question 5](README.md#decisions-for-akilleez)

- **What it does:** In the browser, and in any native build of the present source given the same file, the HD setting staticNonCollidableFloraDistance=1024 is rejected and the original 64 m is used: the code only accepts 32 to 640 m. The installed HD program is older and has no such check, so it should give 1,024 m. The test setup uses another file with 192 m; its present saved preset gives 96 m.
- **Why:** The range check protects the options slider, whose maximum is 640. The cfg comment says "set 256+, all trees and bushes detail and distance", so whoever set it wanted a long distance.
- **Basis for the reason:** stated
- **Original limit:** Accepted range ends at 640 m. Browser: read from code, not run. test setup: 46 recorded option logs confirm 192 and 96 m. Installed program: inferred, because its text contains no RemasterFlora key and older source trees have no limit.
- **Does the reason still hold:** no: Installed HD: 1,024 m (inferred). test setup: 192 m, or 96 m with its saved preset. This corrects my first version, which said native also gives 64 m.
- **Native x64 today:** Installed HD: 1,024 m (inferred). test setup: 192 m, or 96 m with its saved preset. This corrects my first version, which said native also gives 64 m.
- **Browser today:** 64 m. The browser combines the installed program's file with the newer code, so it matches neither native version.
- **If it changed, a player would notice:** Bushes, ferns and small plants appear at 64 m instead of far out. Raising it changes the picture, and it costs work: Rori plants sit on a 4 m grid, so 64 m is about 800 plant spots, 640 m about 80,400 and 1,024 m about 205,900.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Owner or related work:** hd-parity config census lists the key as honoured, which is misleading
- **Where:** ClientProceduralTerrainAppearance.cpp:182-206, 335, 343-344; ConfigClientTerrain.cpp:242-244; remaster\_gfx.cfg:46; EFFECTIVE-SETTINGS.tsv
- **Recommendation:** Ask Akilleez which distance was meant. Changing it changes the look, so it is not a silent fix.

### <a name="geo-47"></a>GEO-47: Grass at 288 m

**Still makes sense: yes** · Art

- **What it does:** Near grass is drawn to 288 m (planet files say 24 to 30 m). This value is accepted and active.
- **Why:** HD look choice. The cfg comment warns "eats a lot of cpu above 96".
- **Basis for the reason:** stated
- **Original limit:** At 1 m spacing: 30 m is 2,827 spots, 288 m is 260,576 (pi x radius squared).
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Grass edge moves.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** PERF-CPU
- **Where:** ConfigClientTerrain dynamicNearFloraDistance; remaster\_gfx.cfg
- **Recommendation:** Keep 288. Make the work cheaper, not smaller.

### <a name="geo-48"></a>GEO-48: Plants live on a jittered grid that slides with the player

**Still makes sense: partly** · Limit · [Question 9](README.md#decisions-for-akilleez)

- **What it does:** Each ring of plants is a fixed set of random spots in a circle. A spot leaving the circle is moved to the mirrored place on the other side.
- **Why:** Bounded memory: no plant list for the world, only the circle around the player.
- **Basis for the reason:** counted
- **Original limit:** 804 spots for a 64 m ring at 4 m.
- **Does the reason still hold:** partly: The side effect is that small plants stand in different places depending on how you walked there.
- **Native x64 today:** The side effect is that small plants stand in different places depending on how you walked there.
- **Browser today:** Same.
- **If it changed, a player would notice:** Leave a spot and come back: the grass is arranged differently. The option stableFloraPlacement exists and is off.
- **Must stay the same:** the whole behaviour
- **Where:** clientTerrain/flora/ClientRadialFloraManager.cpp:560-595, 1008-1020
- **Recommendation:** Keep as shipped. Stable placement is a visible change, so it is Akilleez's choice.

### <a name="geo-49"></a>GEO-49: Every plant spot checked whenever the player moves

**Still makes sense: no** · Limit

- **What it does:** Each move scans all spots of the ring to find the ones that left the circle.
- **Why:** Fine for the original 2,827 spots; simplest code.
- **Basis for the reason:** counted
- **Original limit:** 2,827 spots at 30 m, 260,576 at the HD 288 m: 92 times more.
- **Does the reason still hold:** no: Same waste.
- **Native x64 today:** Same waste.
- **Browser today:** Same, and more costly per step.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **How to prove it:** Dump all spot positions after a recorded walk, old against new, byte equal.
- **Gain:** A 1 m step crosses about 4 x 288 x 1 = 1,152 grid cells instead of 260,576 checks (own estimate); time not measured.
- **Effort:** M
- **Risk:** Random numbers must be drawn in the same order.
- **Owner or related work:** PERF-CPU
- **Where:** ClientRadialFloraManager.cpp:940-1137
- **Recommendation:** Modernise: keep spots in grid cells and only visit cells crossed by the circle's edge. Same spots, same order of random numbers.

### <a name="geo-50"></a>GEO-50: Three rings of plants with sizes from the planet file

**Still makes sense: yes** · Art

- **What it does:** Bushes and small plants, near grass and far cards each have their own radius, spacing, border and seed, chosen per planet.
- **Why:** Authored per planet. The numbers differ on every planet read.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Density and look of the plant cover.
- **Must stay the same:** the whole behaviour
- **Where:** ClientRadialFloraManager.cpp:533-624; .trn (for example Rori 64 m/4 m, 30 m/1 m, 100 to 512 m/32 m)
- **Recommendation:** Keep.

### <a name="geo-51"></a>GEO-51: Plants tilt and turn from their position

**Still makes sense: yes** · Art

- **What it does:** Turning angle comes from x plus z, some plants follow the slope, sizes are random between authored limits.
- **Why:** Variation without storing it.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Plants would face other ways.
- **Must stay the same:** the whole behaviour
- **Where:** ClientRadialFloraManager.cpp; ClientStaticRadialFloraManager.cpp; ClientDynamicRadialFloraManager.cpp
- **Recommendation:** Keep.

### <a name="geo-52"></a>GEO-52: Clear zones around buildings

**Still makes sense: yes** · Art

- **What it does:** Plants are removed inside building footprints and other clear areas.
- **Why:** No grass through floors.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Grass inside houses.
- **Must stay the same:** the whole behaviour
- **Where:** ClientRadialFloraManager.cpp:189-246, 730-769
- **Recommendation:** Keep.

### <a name="geo-53"></a>GEO-53: Water plants raised 0.05 m

**Still makes sense: yes** · Limit

- **What it does:** Floating plants sit 0.05 m above the water.
- **Why:** Avoids flicker between plant and water surface (depth precision).
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Flicker on lily pads.
- **Must stay the same:** the whole behaviour
- **Where:** ClientRadialFloraManager.cpp
- **Recommendation:** Keep.

### <a name="geo-54"></a>GEO-54: Each bush is a full world object

**Still makes sense: partly** · Limit

- **What it does:** Every bush spot is a complete Object with its own appearance and visibility entry, reused when the same plant type appears elsewhere.
- **Why:** Reuses the normal object path; there were at most about 800.
- **Basis for the reason:** counted
- **Original limit:** 804 at 64 m; 80,400 at 640 m.
- **Does the reason still hold:** partly: Fine at 64 m. It is what makes a long bush distance expensive.
- **Native x64 today:** Fine at 64 m. It is what makes a long bush distance expensive.
- **Browser today:** Same.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** L
- **Risk:** Lighting, fade and collision against bushes must match.
- **Owner or related work:** PERF-CPU is counting instancing groups
- **Where:** ClientStaticRadialFloraManager.cpp:372-447
- **Recommendation:** Modernise only if the distance is raised: draw bushes as instances from a list, keeping position, size, fade and lighting.

### <a name="geo-55"></a>GEO-55: All bush spots updated every frame, even empty ones

**Still makes sense: no** · Limit

- **What it does:** Each frame walks all spots and sets the fade, including spots with no plant or fully visible plants.
- **Why:** Simple code at 800 spots.
- **Basis for the reason:** counted
- **Does the reason still hold:** no: Small waste at 64 m.
- **Native x64 today:** Small waste at 64 m.
- **Browser today:** Same.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **How to prove it:** Compare every plant's opacity per frame in a recorded walk.
- **Gain:** not known
- **Effort:** S
- **Risk:** Low
- **Where:** ClientStaticRadialFloraManager.cpp:447, 766-775, 895-910
- **Recommendation:** Modernise: only update filled spots inside the fade band or whose state changed.

### <a name="geo-56"></a>GEO-56: Bush sway switched off in code

**Still makes sense: unknown** · Unknown

- **What it does:** The sway for bushes is disabled with a fixed compile switch.
- **Why:** reason unknown. The branch is hard-wired; no comment says why.
- **Basis for the reason:** inferred
- **Does the reason still hold:** not shown
- **If it changed, a player would notice:** Bushes stand still, as they always did in the shipped client.
- **Must stay the same:** the whole behaviour
- **Where:** ClientStaticRadialFloraManager.cpp:372-392
- **Recommendation:** Keep. Turning it on is a new look.

### <a name="geo-57"></a>GEO-57: Soft fade at the plant edge

**Still makes sense: yes** · Art

- **What it does:** Bushes fade over the last 37.5 percent of their distance with a smooth curve, measured in 3D from the player; grass cards fade over their own feather zone.
- **Why:** Hides plants popping in.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Exact rule to keep: feather 0.75 x 0.5 of the range, smooth curve, distance from the player and not from the camera.
- **Must stay the same:** the whole behaviour
- **Where:** ClientStaticRadialFloraManager.cpp:424-442, 904; ClientDynamicRadialFloraManager.cpp (0.75 feather)
- **Recommendation:** Keep exactly.

### <a name="geo-58"></a>GEO-58: Random bush sizes from the global random source

**Still makes sense: partly** · Limit

- **What it does:** Bush scale is drawn from the program's shared random generator.
- **Why:** Convenience.
- **Basis for the reason:** counted
- **Does the reason still hold:** partly: Sizes differ per run, so picture tests cannot match exactly.
- **Native x64 today:** Sizes differ per run, so picture tests cannot match exactly.
- **Browser today:** Same.
- **If it changed, a player would notice:** Slightly different bush sizes each visit, already so today.
- **Must stay the same:** the whole behaviour
- **Where:** ClientStaticRadialFloraManager.cpp
- **Recommendation:** Keep in the game. For picture tests, seed it.

### <a name="geo-59"></a>GEO-59: Collision with bushes checks all spots

**Still makes sense: partly** · Limit

- **What it does:** A collision test loops over every bush spot.
- **Why:** At most about 800.
- **Basis for the reason:** counted
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Where:** ClientStaticRadialFloraManager.cpp:951-1038
- **Recommendation:** Keep at 64 m. Use the grid if the distance is raised.

### <a name="geo-60"></a>GEO-60: Grass is drawn as cards in batches of 500

**Still makes sense: no** · Limit

- **What it does:** Grass cards are gathered into groups of 500 per draw; an option allows 1,500.
- **Why:** The comment gives the buffer arithmetic: 36 bytes x 4 corners x 1,500 = 216,000 bytes, inside a 256 KB buffer.
- **Basis for the reason:** stated
- **Original limit:** 256 KB dynamic buffer; 16-bit indices allow 16,384 cards.
- **Does the reason still hold:** no: Today's buffer is 32 MB (nextgen.cfg).
- **Native x64 today:** Today's buffer is 32 MB (nextgen.cfg).
- **Browser today:** Same setting. The Rori census shows 79 flora draws for 45,000 triangles.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **How to prove it:** Same card order, picture equal.
- **Gain:** At most about 50 of 4,063 draws in the census frame.
- **Effort:** S
- **Owner or related work:** PERF-CPU
- **Where:** ClientDynamicRadialFloraManager.cpp:1665-1671
- **Recommendation:** Modernise, low priority: larger groups in the same order.

### <a name="geo-61"></a>GEO-61: Every grass card recomputed on the processor every frame

**Still makes sense: no** · Limit

- **What it does:** Position, sway, turn to camera, size, colour and fade of each card corner are computed per frame and uploaded.
- **Why:** The client had to run on cards without vertex programs, and near grass was only 2,827 spots.
- **Basis for the reason:** inferred
- **Original limit:** 2,827 spots then, up to 260,576 now.
- **Does the reason still hold:** no: The graphics card can do this from a small fixed record.
- **Native x64 today:** The graphics card can do this from a small fixed record.
- **Browser today:** Strongest case: flora costs 9.5 ms of the frame (arch/DESIGN.md) and adds to 3.8 MB of vertex upload per frame.
- **If it changed, a player would notice:** nothing if the formula and order are the same
- **Must stay the same:** the whole behaviour
- **How to prove it:** Compare corner positions from the shader against the processor for a recorded set, then pictures.
- **Gain:** Up to most of 9.5 ms per frame; not measured.
- **Effort:** L
- **Risk:** Rounding of sine and colour; helper-thread version by PERF-CPU is safer and byte-identical.
- **Owner or related work:** PERF-CPU (gfx-claude-perf/flora: helper threads)
- **Where:** ClientDynamicRadialFloraManager.cpp:2199-2478, 2981
- **Recommendation:** Modernise: move sway, facing and fade to the vertex program, keeping sorting on the processor.

### <a name="geo-62"></a>GEO-62: Grass sorted back to front in 10 rings

**Still makes sense: partly** · Limit

- **What it does:** Cards are sorted into 10 distance rings plus one far group, drawn far to near.
- **Why:** See-through edges need far to near order; full sorting was too slow.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: A quirk: the ring is chosen by comparing a squared distance with plain metres, so most cards land in the last ring and are drawn unsorted.
- **Native x64 today:** A quirk: the ring is chosen by comparing a squared distance with plain metres, so most cards land in the last ring and are drawn unsorted.
- **Browser today:** Same.
- **If it changed, a player would notice:** Correct sorting would change overlapping grass edges slightly.
- **Must stay the same:** the whole behaviour
- **Where:** ClientDynamicRadialFloraManager.cpp:2661-2680, 3017-3034
- **Recommendation:** Keep the order, including the quirk, unless Akilleez accepts a tiny change.

### <a name="geo-63"></a>GEO-63: Water height asked per card per frame

**Still makes sense: partly** · Limit

- **What it does:** Each card asks whether it is above or below water every frame, to choose the drawing phase.
- **Why:** Cards under water must be drawn before the surface.
- **Basis for the reason:** counted
- **Does the reason still hold:** partly: Water tables do not move, so the answer per spot is fixed until the spot moves; only the camera side changes.
- **Native x64 today:** Water tables do not move, so the answer per spot is fixed until the spot moves; only the camera side changes.
- **Browser today:** Same.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **How to prove it:** Compare phase lists on a planet with water.
- **Gain:** not known
- **Effort:** S
- **Risk:** Low
- **Where:** ClientDynamicRadialFloraManager.cpp:3036-3041
- **Recommendation:** Modernise: store the answer when a spot is filled.

### <a name="geo-64"></a>GEO-64: Grass colour taken from the ground

**Still makes sense: yes** · Art

- **What it does:** Near grass takes the ground colour below it.
- **Why:** Makes the grass blend into the ground.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Grass would stand out.
- **Must stay the same:** the whole behaviour
- **Where:** ClientDynamicRadialFloraManager.cpp:2199-2478
- **Recommendation:** Keep.

## Visibility

### <a name="geo-65"></a>GEO-65: One library decides what is visible

**Still makes sense: yes** · Limit

- **What it does:** The commercial dPVS library tests every object against the view, against big blockers and through doors.
- **Why:** Drawing hidden objects was too slow; the library combines all three tests.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: Still right: draw count is the limit in towns.
- **Native x64 today:** Still right: draw count is the limit in towns.
- **Browser today:** Still right, more so: 4,063 draws in the Rori frame. Culling costs 4.7 ms there (arch/DESIGN.md).
- **If it changed, a player would notice:** nothing, or missing objects if it goes wrong
- **Must stay the same:** the whole behaviour
- **Owner or related work:** proposed/sdk-dpvs/PROPOSAL.md (own replacement, proposed only)
- **Where:** clientGraphics RenderWorld.cpp:1032-1075, RenderWorldCommander.cpp
- **Recommendation:** Keep. The browser compiles the original library source.

### <a name="geo-66"></a>GEO-66: Hidden-object test drawn at half size on the processor

**Still makes sense: partly** · Limit

- **What it does:** Blockers are drawn into a small processor-side buffer at half the screen size (dpvsImageScale 0.5).
- **Why:** Reading back from the graphics card was too slow. Half size trades accuracy for speed.
- **Basis for the reason:** inferred
- **Original limit:** Written for screens around 1024 x 768; at 4K half size is 1920 x 1080.
- **Does the reason still hold:** partly: At 4K the buffer is 5 to 10 times larger than designed for; time not measured.
- **Native x64 today:** At 4K the buffer is 5 to 10 times larger than designed for; time not measured.
- **Browser today:** Same, on one thread.
- **If it changed, a player would notice:** A coarser buffer can only hide less or, wrongly, more; it must be checked.
- **Must stay the same:** the whole behaviour
- **How to prove it:** Log visible object lists on recorded paths.
- **Gain:** Part of 4.7 ms; not measured.
- **Effort:** S
- **Risk:** Objects wrongly hidden
- **Where:** RenderWorld.cpp:1057-1058
- **Recommendation:** Measure first: time culling at 0.5 and 0.25 at 4K. Change only if the visible list is identical or larger.

### <a name="geo-67"></a>GEO-67: Small-object limit switched off

**Still makes sense: yes** · Limit

- **What it does:** The original dropped objects smaller than 8 pixels. HD sets the limit to 2, but the code disables the limit completely each frame, so small objects are never dropped.
- **Why:** Reason for the switch not written. Its effect is no popping of small far objects.
- **Basis for the reason:** counted
- **Original limit:** 8 pixels at 2003 resolutions.
- **Does the reason still hold:** yes: The two HD keys have no effect.
- **Native x64 today:** The two HD keys have no effect.
- **Browser today:** Same.
- **If it changed, a player would notice:** Turning the limit on would make small objects vanish.
- **Must stay the same:** the whole behaviour
- **Where:** RenderWorld.cpp:87, 1075-1081; remaster\_gfx.cfg dpvsMinimumObjectWidth/Height
- **Recommendation:** Keep off. The HD keys are dead: note it, do not "fix" it.

### <a name="geo-68"></a>GEO-68: Hidden-object test off in space

**Still makes sense: yes** · Limit

- **What it does:** In space scenes blockers are not used.
- **Why:** Space is mostly empty, so the test costs more than it saves.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Where:** clientGame GroundScene.cpp:1100
- **Recommendation:** Keep.

### <a name="geo-69"></a>GEO-69: Doors looked through at most 8 deep

**Still makes sense: yes** · Limit

- **What it does:** The view follows at most 8 door openings in a row.
- **Why:** Guards against endless loops of rooms.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: A line of sight through more than 8 openings would show nothing behind the ninth. No case is known.
- **Native x64 today:** A line of sight through more than 8 openings would show nothing behind the ninth. No case is known.
- **Browser today:** Same.
- **If it changed, a player would notice:** Black opening at the end of a very long row of rooms.
- **Must stay the same:** the whole behaviour
- **Where:** RenderWorld.cpp:1033
- **Recommendation:** Keep.

### <a name="geo-70"></a>GEO-70: Position checked for bad numbers 15 times per move

**Still makes sense: partly** · Limit

- **What it does:** Every position update to the library runs 15 fatal checks for invalid numbers, also in release builds.
- **Why:** The library crashes or misbehaves on invalid numbers; the check names the object.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: Cheap next to the library call.
- **Native x64 today:** Cheap next to the library call.
- **Browser today:** Same; can be one combined check.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Gain:** Small, not measured
- **Effort:** S
- **Where:** RenderWorld.cpp:436-450
- **Recommendation:** Keep the protection; optionally combine into one test.

### <a name="geo-71"></a>GEO-71: One shared round shape for simple objects

**Still makes sense: yes** · Limit

- **What it does:** Objects without their own test shape share one sphere of 1 m, scaled per object; minimum radius 0.1 m; flat boxes get 0.05 m thickness.
- **Why:** Saves memory and avoids zero-size shapes the library rejects.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Where:** RenderWorld.cpp:529-568
- **Recommendation:** Keep.

### <a name="geo-72"></a>GEO-72: List of drawn objects rebuilt as a sorted tree every frame

**Still makes sense: no** · Limit

- **What it does:** The numbers of all drawn objects go into an ordered set that is emptied and filled every frame. Plants without a number all enter as zero.
- **Why:** Lets other code ask "was this object drawn?".
- **Basis for the reason:** counted
- **Does the reason still hold:** no: Thousands of small memory requests per frame.
- **Native x64 today:** Thousands of small memory requests per frame.
- **Browser today:** Worse, memory requests cost more.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **How to prove it:** Same answers from the query for a recorded run.
- **Gain:** not known (thousands of inserts per frame, counted from code)
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** check code-deficiency/ALL.tsv before starting
- **Where:** RenderWorld.cpp (m\_objectRenderedThisFrame)
- **Recommendation:** Modernise: store the last drawn frame number on each object, or use a flat hash list.

### <a name="geo-73"></a>GEO-73: Switched-off blockers can still hide things

**Still makes sense: partly** · Unknown

- **What it does:** A code note says an inactive object with a blocking shape can wrongly hide what is behind it.
- **Why:** Known gap left as a note by the original team.
- **Basis for the reason:** stated
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Something might be missing behind an object that is not drawn.
- **Must stay the same:** the whole behaviour
- **Where:** RenderWorld.cpp:409
- **Recommendation:** Keep. No case is known; note it for bug reports.

### <a name="geo-74"></a>GEO-74: Sky drawn before the world, outside the visibility test

**Still makes sense: yes** · Limit

- **What it does:** Sky objects are moved to the camera, drawn first, then moved back each frame. Depth can be cleared afterwards.
- **Why:** The sky must sit behind everything whatever its size.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Where:** RenderWorld.cpp:1097-1167
- **Recommendation:** Keep. Drawing the sky last would save covered pixels, but it changes the order and blending; the sky is only 8 draws.

### <a name="geo-75"></a>GEO-75: Door closed on both sides of an opening

**Still makes sense: yes** · Limit

- **What it does:** When looking through an opening, the matching door of the neighbour room is hidden.
- **Why:** The comment says two doors in the same place would flicker.
- **Basis for the reason:** stated
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Flicker in doorways.
- **Must stay the same:** the whole behaviour
- **Where:** RenderWorld.cpp:818-829
- **Recommendation:** Keep.

## Draw sorting and batching

### <a name="geo-76"></a>GEO-76: Thirteen fixed drawing phases

**Still makes sense: yes** · Art

- **What it does:** Every shader names its phase: sky, cel, terrain, main, shadow blobs, pre-alpha, alpha, below water, water, above water, post, shadows, last.
- **Why:** See-through things, water and shadows only look right in this order. The phase is authored in the shader data.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Water, smoke and shadows would cover each other wrongly.
- **Must stay the same:** the whole behaviour
- **Where:** clientGraphics SetupClientGraphics.cpp:172-229
- **Recommendation:** Keep the order exactly.

### <a name="geo-77"></a>GEO-77: Solid things sorted to save state changes

**Still makes sense: yes** · Limit

- **What it does:** Phases 2 to 5 sort by shader program, shader, vertex buffer, texture.
- **Why:** Changing state was the main cost of a draw.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: Still right.
- **Native x64 today:** Still right.
- **Browser today:** Still right: state changes are calls into the browser.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Where:** ShaderPrimitiveSorter.cpp
- **Recommendation:** Keep. It also puts identical objects next to each other, which instancing needs.

### <a name="geo-78"></a>GEO-78: See-through things sorted far to near

**Still makes sense: yes** · Limit

- **What it does:** Phases 6 to 10 sort by squared distance of one point per object.
- **Why:** Blending needs far to near. One point per object is a simplification that can be wrong for large crossing surfaces.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Any change to the sort changes how glass, leaves and effects overlap.
- **Must stay the same:** the whole behaviour
- **Where:** ShaderPrimitiveSorter.cpp
- **Recommendation:** Keep, including the stable order of equals.

### <a name="geo-79"></a>GEO-79: Objects with a fade flag drawn as see-through even when fully solid

**Still makes sense: partly** · Limit

- **What it does:** Any object marked as fading goes to the see-through phase. Bushes keep the mark at full strength.
- **Why:** The comment says bushes always set the mark. Choosing the phase by mark is simpler than by strength.
- **Basis for the reason:** stated
- **Does the reason still hold:** partly: Fully solid bushes lose state sorting and are drawn far to near with all other blended things.
- **Native x64 today:** Fully solid bushes lose state sorting and are drawn far to near with all other blended things.
- **Browser today:** Same, more costly: more state changes.
- **If it changed, a player would notice:** Could alter edges between leaves and other see-through things.
- **Must stay the same:** the whole behaviour
- **How to prove it:** Picture comparison on a forest path with bushes entering and leaving the fade band.
- **Gain:** not known (the census does not split bushes from placed trees)
- **Effort:** S
- **Risk:** Overlap with other see-through surfaces; ask Akilleez if any pixel differs.
- **Owner or related work:** PERF-CPU
- **Where:** ShaderPrimitiveSorter.cpp:1647-1664 (comment at 1649)
- **Recommendation:** Modernise after a picture test: at exactly full strength use the solid phase.

### <a name="geo-80"></a>GEO-80: One draw per part of each object

**Still makes sense: no** · Limit

- **What it does:** Each piece of each object is its own draw. The code to draw equal pieces in one call exists but is off (enableHardwareInstancing is false in every copy; the test setup's nextgen.cfg says true, but the drawing code reads the key from section ClientGraphics, which no file sets), and the browser renderer has no function for it.
- **Why:** Graphics cards of 2003 had no instancing in this API level; the HD project added it and left it off.
- **Basis for the reason:** counted
- **Original limit:** The Rori frame has 1,411 draws for placed trees and plants; one leaf shader alone has 345.
- **Does the reason still hold:** no: Can be turned on where the renderer supports it.
- **Native x64 today:** Can be turned on where the renderer supports it.
- **Browser today:** Largest untouched saving in this area: WebGL2 has instancing.
- **If it changed, a player would notice:** nothing if order, lighting and fade match
- **Must stay the same:** the whole behaviour
- **How to prove it:** Same pictures; log which runs were merged.
- **Gain:** Up to about 1,000 of 4,063 draws (own estimate: 1,411 placed draws, grouped by shader; PERF-CPU is counting real groups).
- **Effort:** M
- **Risk:** Per-object lights and colours must travel with each copy.
- **Owner or related work:** PERF-CPU, GFX-028
- **Where:** ShaderPrimitiveSorter.cpp:985-1077; nextgen.cfg; GFX-028
- **Recommendation:** Modernise: add the browser function and enable it for solid, non-fading, equal pieces.

### <a name="geo-81"></a>GEO-81: At most 32 lights per room

**Still makes sense: partly** · Limit · [Question 15](README.md#decisions-for-akilleez)

- **What it does:** A room (the outdoors is one room) keeps 32 lights; more are dropped without notice.
- **Why:** Fixed array size.
- **Basis for the reason:** counted
- **Original limit:** 32
- **Does the reason still hold:** partly: A town at night with more than 32 visible lamps loses some, depending on order.
- **Native x64 today:** A town at night with more than 32 visible lamps loses some, depending on order.
- **Browser today:** Same.
- **If it changed, a player would notice:** Lamps that switch off as you turn, only if a scene goes over 32.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** S
- **Where:** ShaderPrimitiveSorter.h:35; ShaderPrimitiveSorter.cpp:1467-1474
- **Recommendation:** Measure first: count lights in Theed, Coronet and Mos Eisley at night.

### <a name="geo-82"></a>GEO-82: Heat shimmer limited

**Still makes sense: yes** · Limit

- **What it does:** Heat shimmer is only drawn within 100 m and when larger than 200 pixels in area; each one copies its part of the picture.
- **Why:** Each effect needs a copy of the screen area.
- **Basis for the reason:** inferred
- **Original limit:** 200 pixels is much smaller on a 4K screen than at 1024 x 768 (about 10 times less of the picture), so HD shows more small shimmer.
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** More or fewer shimmering spots.
- **Must stay the same:** the whole behaviour
- **Where:** ShaderPrimitiveSorter.cpp:725-818
- **Recommendation:** Keep both limits.

### <a name="geo-83"></a>GEO-83: Sort list rebuilt every frame with one virtual call per question

**Still makes sense: partly** · Limit

- **What it does:** Every piece is asked for its keys through virtual calls each frame and the lists are rebuilt.
- **Why:** Simple and general.
- **Basis for the reason:** counted
- **Does the reason still hold:** partly: Fine.
- **Native x64 today:** Fine.
- **Browser today:** Sorting is 4.3 ms of the frame (arch/DESIGN.md).
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **How to prove it:** Same final order as today on recorded frames.
- **Gain:** Part of 4.3 ms; not measured.
- **Effort:** M
- **Risk:** Order of equal keys in the solid phases may differ; compare pictures.
- **Owner or related work:** PERF-CPU
- **Where:** ShaderPrimitiveSorter.cpp
- **Recommendation:** Modernise: store sort keys as one number per piece at add time.

## Mesh detail levels

### <a name="geo-84"></a>GEO-84: Finest mesh at every distance

**Still makes sense: yes** · Art

- **What it does:** HD sets forceHighDetailLevels=1, so buildings, trees and objects always use their finest mesh. The authored switching distances only matter when it is off.
- **Why:** HD look choice.
- **Basis for the reason:** counted
- **Original limit:** 1.03 million triangles in the Rori frame, 510,000 of them placed trees and plants.
- **Does the reason still hold:** yes: Fine for the card.
- **Native x64 today:** Fine for the card.
- **Browser today:** Triangles are not the limit; draws are.
- **If it changed, a player would notice:** Trees and houses would become simpler with distance.
- **Must stay the same:** the whole behaviour
- **Where:** clientObject DetailAppearance.cpp; remaster\_gfx.cfg
- **Recommendation:** Keep. Consequence: detailLevelBias=2 changes nothing for these objects.

### <a name="geo-85"></a>GEO-85: Authored switching distances

**Still makes sense: yes** · Art

- **What it does:** Each object file lists a near and far distance per mesh.
- **Why:** Set per object by the artists for 2003 triangle budgets.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Only visible with the force option off.
- **Must stay the same:** the whole behaviour
- **Where:** DetailAppearanceTemplate.cpp
- **Recommendation:** Keep the data.

### <a name="geo-86"></a>GEO-86: Overlap between levels

**Still makes sense: yes** · Experience

- **What it does:** Neighbouring ranges overlap by 10 percent of the next range, at most 12.5 m, and each range is stretched by 10 m.
- **Why:** Prevents switching back and forth at the border.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Flickering between two meshes.
- **Must stay the same:** the whole behaviour
- **Where:** DetailAppearanceTemplate.cpp:432-484
- **Recommendation:** Keep.

### <a name="geo-87"></a>GEO-87: One second fades

**Still makes sense: yes** · Art

- **What it does:** New objects fade in over 1 second. On a level change the new mesh fades in over the first half on top of the old, then the old fades out.
- **Why:** Hides pops without holes in the object.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Exact rule to keep: 1 second, new first, old afterwards.
- **Must stay the same:** the whole behaviour
- **Where:** DetailAppearance.cpp:822-847; MeshAppearance.cpp
- **Recommendation:** Keep exactly, including far trees arriving by fade.

### <a name="geo-88"></a>GEO-88: Simplest mesh loaded at once, finer ones in the background

**Still makes sense: yes** · Limit

- **What it does:** The coarsest level is loaded right away when no test shape exists; finer ones load in the background and the nearest loaded one is shown meanwhile.
- **Why:** Slow disks: something must be shown.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: Rarely seen on an SSD.
- **Native x64 today:** Rarely seen on an SSD.
- **Browser today:** Still needed: files arrive over the network.
- **If it changed, a player would notice:** Coarse shape for a moment when arriving.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** PERF-STREAM-01
- **Where:** DetailAppearance.cpp:253-263, 483-512
- **Recommendation:** Keep.

### <a name="geo-89"></a>GEO-89: Simple shape used for quick collision tests

**Still makes sense: yes** · Limit

- **What it does:** Low-quality tests use the coarsest mesh, high-quality tests the shown mesh.
- **Why:** Speed.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Clicking or aiming at edges would behave differently.
- **Must stay the same:** the whole behaviour
- **Where:** DetailAppearance.cpp:1028-1045
- **Recommendation:** Keep.

### <a name="geo-90"></a>GEO-90: Blocking shapes only active when fully solid

**Still makes sense: yes** · Limit

- **What it does:** An object hides things behind it only after its fade has finished.
- **Why:** A half faded wall must not hide what shows through it.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Holes in the picture during fades.
- **Must stay the same:** the whole behaviour
- **Where:** DetailAppearance.cpp (\_setDpvsWriteShape)
- **Recommendation:** Keep.

### <a name="geo-149"></a>GEO-149: Exact click and camera tests use nine boxes of triangles

**Still makes sense: partly** · Limit

- **What it does:** Meshes over 64 triangles are split into eight corners plus a middle group, each with a box. Smaller ones are searched whole. A group that is touched is searched triangle by triangle.
- **Why:** Fewer triangles per test with little memory. The number 64 has no stated reason.
- **Basis for the reason:** inferred
- **Original limit:** One split only; made for original meshes, while HD meshes have more triangles.
- **Does the reason still hold:** partly: A tree of boxes is the present method.
- **Native x64 today:** A tree of boxes is the present method.
- **Browser today:** Same code on the main thread.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the hit point and which triangle wins on ties
- **How to prove it:** Same hits for a large set of recorded rays.
- **Gain:** not known
- **Effort:** M
- **Owner or related work:** PERF-CPU
- **Where:** clientGraphics ShaderPrimitiveSetTemplate.cpp:86-95, 440-512, 863-921
- **Recommendation:** Modernise only if these tests show up in a profile: build a tree and keep the same nearest hit.

### <a name="geo-150"></a>GEO-150: Mesh positions kept a second time for hit tests

**Still makes sense: partly** · Limit

- **What it does:** At load, each solid mesh is copied without texture data and duplicates, by reading its drawing buffer back.
- **Why:** The drawing copy may live in video memory, where reading is slow.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: Fine.
- **Native x64 today:** Fine.
- **Browser today:** The browser buffers keep a copy in memory for reading, so points exist twice or more.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** M
- **Owner or related work:** LOAD, PORT
- **Where:** ShaderPrimitiveSetTemplate.cpp:863-921
- **Recommendation:** Build the copy when the file is read, without going through the drawing buffer.

## Shadows and lights

### <a name="geo-91"></a>GEO-91: Hard shadow volumes built on the processor

**Still makes sense: partly** · Limit

- **What it does:** Object and character shadows are stencil volumes. For each caster the outline is found on the processor every frame and stretched 256 m.
- **Why:** The usual method of 2003: exact edges, no large shadow textures.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: The method works; the processor part is dated.
- **Native x64 today:** The method works; the processor part is dated.
- **Browser today:** Same, and each volume is uploaded per frame.
- **If it changed, a player would notice:** Shadow maps would give soft or stair-stepped edges, a different look.
- **Must stay the same:** the whole behaviour
- **How to prove it:** Same shadow triangles, old against new.
- **Gain:** not known; the standing Rori frame shows no named shadow volume draws, so measure in a town first.
- **Effort:** M
- **Risk:** The sun moves slowly, so the reuse rule must match the present result exactly or it is a visible change.
- **Where:** clientObject ShadowVolume.cpp
- **Recommendation:** Keep the look. Possible: find outlines for objects that do not move only when the sun direction changes.

### <a name="geo-92"></a>GEO-92: Dense models silently cast no shadow

**Still makes sense: no** · Limit · [Question 14](README.md#decisions-for-akilleez)

- **What it does:** A shadow volume that needs more than 65,536 index entries is not made.
- **Why:** The comment calls it a "hack to not allow shadow volumes \> 64K indices".
- **Basis for the reason:** stated
- **Original limit:** 16-bit indices. With 6 per edge entry the limit is about 10,900 entries.
- **Does the reason still hold:** no: 32-bit indices are standard now.
- **Native x64 today:** 32-bit indices are standard now.
- **Browser today:** WebGL2 supports 32-bit indices.
- **If it changed, a player would notice:** Denser HD models may have lost shadows the original model had. Adding them is visible.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** M
- **Where:** ShadowVolume.cpp:1382-1400
- **Recommendation:** Ask Akilleez, after listing which shipped models go over the limit.

### <a name="geo-93"></a>GEO-93: Shadow distance 512 m and 256 m

**Still makes sense: partly** · Art · [Question 12](README.md#decisions-for-akilleez)

- **What it does:** Full shadows can reach 128 to 512 m and simple ones 32 to 256 m. The installed HD file and the browser set both to the maximum, 512 and 256 m. The test setup has volume shadows off: none without a preset, simple shadows with one.
- **Why:** The original default is the lowest step. HD raised it for the look.
- **Basis for the reason:** counted
- **Does the reason still hold:** partly: Installed HD and test setup show different shadow types. A comment in LocalMachineOptionManager.cpp says presets never restore volume shadows.
- **Native x64 today:** Installed HD and test setup show different shadow types. A comment in LocalMachineOptionManager.cpp says presets never restore volume shadows.
- **Browser today:** Runs the installed HD choice: volume shadows for objects and characters at full distance.
- **If it changed, a player would notice:** Hard-edged volume shadows or simple ground shadows: a clear difference.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Where:** clientObject ShadowManager.cpp:36-39, 126-137, 304-323; remaster\_gfx.cfg:30-32; EFFECTIVE-SETTINGS.tsv
- **Recommendation:** Ask Akilleez which native version is the reference. My first version wrongly said 128 and 32 m.

### <a name="geo-94"></a>GEO-94: Small and foggy shadows skipped

**Still makes sense: yes** · Limit

- **What it does:** No shadow when the object is under 10/800 of the screen width or when fog leaves less than 20 percent visible.
- **Why:** Not worth the cost; the 800 points to an 800 pixel wide screen.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** The limit is a share of the screen, so the result is the same at 4K.
- **Must stay the same:** the whole behaviour
- **Where:** ShadowManager.cpp
- **Recommendation:** Keep.

### <a name="geo-95"></a>GEO-95: Shadow strength and indoor light direction

**Still makes sense: yes** · Art

- **What it does:** Outdoor darkness follows the time of day up to 0.70; indoors shadows fall almost straight down at strength 0.1.
- **Why:** Look values.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Darker or lighter shadows.
- **Must stay the same:** the whole behaviour
- **Where:** ShadowVolume.cpp
- **Recommendation:** Keep.

### <a name="geo-96"></a>GEO-96: Slow edge search when a caster is first built

**Still makes sense: no** · Limit

- **What it does:** Building a caster compares each point and edge with all others, so the time grows with the square of the model size.
- **Why:** Fine for 2003 models of a few hundred points.
- **Basis for the reason:** counted
- **Does the reason still hold:** no: A short stall when a dense model first casts a shadow.
- **Native x64 today:** A short stall when a dense model first casts a shadow.
- **Browser today:** Longer stall.
- **If it changed, a player would notice:** Fewer stutters when entering a town.
- **Must stay the same:** the whole behaviour
- **How to prove it:** Same edge list, byte equal.
- **Gain:** not known; measure on the densest model.
- **Effort:** S
- **Risk:** Low
- **Where:** ShadowVolume.cpp (findOrAdd, addEdge)
- **Recommendation:** Modernise: use a hash table and keep the same order of results.

### <a name="geo-97"></a>GEO-97: Round shadow blobs tested against everything

**Still makes sense: partly** · Limit

- **What it does:** Every blob is tested against each receiving object and ground tile, and its triangles are rebuilt every frame, with one draw per receiver.
- **Why:** Few blobs were expected.
- **Basis for the reason:** counted
- **Does the reason still hold:** partly: Work grows with characters times receivers: it matters in crowds.
- **Native x64 today:** Work grows with characters times receivers: it matters in crowds.
- **Browser today:** Same. Only 1 draw in the standing test.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** M
- **Where:** clientObject ShadowBlobManager.cpp
- **Recommendation:** Measure in a crowd first. Then use the visible object's bounds to skip pairs early.

### <a name="geo-153"></a>GEO-153: Shadow darkness laid over the whole screen

**Still makes sense: partly** · Art

- **What it does:** All shadow volumes are counted first. Then one dark full-screen sheet is drawn where the count is not zero, at up to 70 percent outdoors and 10 percent indoors.
- **Why:** The method cannot tell which light is blocked, so it darkens what is already drawn.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: Physically simple, but it is the shipped look.
- **Native x64 today:** Physically simple, but it is the shipped look.
- **Browser today:** Same result needed; one full-screen draw.
- **If it changed, a player would notice:** Shadow strength, also over glowing surfaces.
- **Must stay the same:** the whole behaviour
- **Where:** clientObject ShadowVolume.cpp:981-1055; ConfigClientObject.cpp:113
- **Recommendation:** Keep the numbers while volume shadows are in use.

### <a name="geo-154"></a>GEO-154: Two ways to draw a shadow volume

**Still makes sense: no** · Limit

- **What it does:** Cards with two-sided counting draw each volume once; others draw front and back separately. The ends are closed so the camera can stand inside a shadow.
- **Why:** Two-sided counting was new in 2003.
- **Basis for the reason:** inferred
- **Does the reason still hold:** no: Every present card has it.
- **Native x64 today:** Every present card has it.
- **Browser today:** Always available in WebGL2, so the one-sided path is never needed.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** S
- **Where:** ShadowVolume.cpp:1188-1212, 1590-1655
- **Recommendation:** The one-sided path can be dropped from the browser build. Little gain beyond simpler code.

## Portals and interiors

### <a name="geo-109"></a>GEO-109: Buildings are made of rooms joined by openings

**Still makes sense: yes** · Limit

- **What it does:** Each building interior is a set of rooms (cells) joined by portals. Only rooms seen through openings are drawn.
- **Why:** The classic way to avoid drawing hidden rooms. The portal shapes are also used for movement and collision.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: Still right.
- **Native x64 today:** Still right.
- **Browser today:** Still right, more so because each draw costs more.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Where:** sharedObject portal/PortalProperty.cpp, CellProperty.cpp; clientGraphics RenderWorld.cpp:1033
- **Recommendation:** Keep. The cells are also the unit for room fog, sound and light, so they are part of the design.

### <a name="geo-110"></a>GEO-110: Openings made 10 percent larger

**Still makes sense: yes** · Limit

- **What it does:** Every portal shape is scaled by 1.1 around its centre when loaded.
- **Why:** No comment. The likely purpose is that people and sight lines do not miss an opening at its edges.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: A little more than needed is drawn.
- **Native x64 today:** A little more than needed is drawn.
- **Browser today:** Same.
- **If it changed, a player would notice:** Missing slivers at door edges, or walkers passing beside the opening, if reduced.
- **Must stay the same:** the whole behaviour
- **Where:** PortalPropertyTemplate.cpp:185-205; ConfigSharedObject.cpp:56 (portalScale 1.1)
- **Recommendation:** Keep. Movement between rooms uses the same shape, also on the server.

### <a name="geo-111"></a>GEO-111: Walkers tested slightly above the ground

**Still makes sense: yes** · Limit

- **What it does:** When crossing an opening, the start and end point are lifted by 0.1 m along the object's own up direction.
- **Why:** The comment says ground height differences let people slide under a doorway portal, and that "up" is not always vertical in space.
- **Basis for the reason:** stated
- **Original limit:** The comment says half a metre, the code uses 0.1.
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Players standing inside a house but counted as outside.
- **Must stay the same:** the whole behaviour
- **Where:** CellProperty.cpp:130-150
- **Recommendation:** Keep the code value.

### <a name="geo-112"></a>GEO-112: Room contents created only when the room is seen

**Still makes sense: yes** · Limit

- **What it does:** Furniture and other world-file objects in a room are created when the room appears in the visible list.
- **Why:** Interiors hold many objects; most are never entered.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: Rarely noticed.
- **Native x64 today:** Rarely noticed.
- **Browser today:** Creation happens on the main thread and may stall on the first look through a door.
- **If it changed, a player would notice:** Furniture appearing just after the door opens, as today.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** [LOAD-65](loading-and-memory.md#load-65) (1,000 objects per frame)
- **Where:** clientGame WorldSnapshot.cpp (pending creates in the same cell)
- **Recommendation:** Keep the rule. Spread the work only if a measurement shows a stall.

### <a name="geo-113"></a>GEO-113: Door look and timing in a table

**Still makes sense: yes** · Experience

- **What it does:** Frame, door leaves, travel, opening time, spring, trigger distance and sounds come from a door style table. An unknown style uses the first row.
- **Why:** Authored feel per door type.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Doors opening at another moment or speed.
- **Must stay the same:** the whole behaviour
- **Where:** Portal.cpp:262-300
- **Recommendation:** Keep.

### <a name="geo-114"></a>GEO-114: Room lights turned by half a circle

**Still makes sense: yes** · Limit

- **What it does:** Lights read from building files are rotated by 180 degrees on load.
- **Why:** The comment calls it a "hack to deal with bad data coming out of maya exporter".
- **Basis for the reason:** stated
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Room lighting from the wrong side.
- **Must stay the same:** the whole behaviour
- **Where:** PortalPropertyTemplate.cpp:705, 763, 820
- **Recommendation:** Keep. All shipped building files depend on it.

### <a name="geo-115"></a>GEO-115: Invisible barrier drawn as its own surface

**Still makes sense: yes** · Limit

- **What it does:** The barrier shown at a forbidden doorway is a separate simple surface, drawn only while active.
- **Why:** Simple.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** No sign that a door is closed to you.
- **Must stay the same:** the whole behaviour
- **Where:** clientObject PortalBarrierAppearance.cpp
- **Recommendation:** Keep.

### <a name="geo-116"></a>GEO-116: Room fog, sound and reflections per room type

**Still makes sense: yes** · Art

- **What it does:** Each room names a fog, day and night sound, surface type and reflection picture.
- **Why:** Authored mood per interior.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Caves and cantinas would lose their mood.
- **Must stay the same:** the whole behaviour
- **Where:** clientObject InteriorEnvironmentBlock.cpp
- **Recommendation:** Keep.

### <a name="geo-155"></a>GEO-155: Doors open by distance with a springy, smoothed move

**Still makes sense: yes** · Experience

- **What it does:** A door opens when a character enters its round trigger area and stays open until all have moved beyond 1.5 times that distance. The move uses a spring and a cosine curve set per door.
- **Why:** The comments say it makes the door "seem to spring open faster" and "not quite so jarring".
- **Basis for the reason:** stated
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Door timing and feel.
- **Must stay the same:** the whole behaviour
- **Where:** sharedCollision DoorObject.cpp:40-44, 261, 408-450, 584-610
- **Recommendation:** Keep.

### <a name="geo-156"></a>GEO-156: A door remembers at most 25 characters

**Still makes sense: yes** · Limit

- **What it does:** The list of characters holding a door open stops at 25.
- **Why:** The comment says "Don't let this collection of tracked-by objects get too long".
- **Basis for the reason:** stated
- **Original limit:** 25 characters.
- **Does the reason still hold:** yes: Harmless: the door only needs one character to stay open.
- **Native x64 today:** Harmless: the door only needs one character to stay open.
- **Browser today:** Same.
- **If it changed, a player would notice:** nothing likely
- **Must stay the same:** the whole behaviour
- **Where:** DoorObject.cpp:42, 561-575
- **Recommendation:** Keep.

### <a name="geo-157"></a>GEO-157: Force fields drawn from the doorway shape

**Still makes sense: yes** · Art

- **What it does:** A force-field door has no model. Its surface is the doorway polygon in a fixed pinkish grey.
- **Why:** Fits any doorway without extra art.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Colour and shape of force fields.
- **Must stay the same:** the whole behaviour
- **Where:** DoorObject.cpp:36, 214-240
- **Recommendation:** Keep.

### <a name="geo-158"></a>GEO-158: Indoor walking uses a floor map and at most eight slides

**Still makes sense: yes** · Experience

- **What it does:** Characters are circles on a floor mesh. A step into a wall is turned along it, up to eight times. They keep 1 cm from walls and can step on floors up to 30 cm above the ground.
- **Why:** Flat tests are cheap and stable; the server uses the same library.
- **Basis for the reason:** inferred
- **Original limit:** 8 slides; 0.01 m; 0.30 m.
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Getting stuck, sliding differently or being corrected by the server.
- **Must stay the same:** the whole behaviour
- **Where:** sharedCollision CollisionResolve.cpp:340-460; ConfigSharedCollision.cpp:63-69
- **Recommendation:** Keep every number: this is movement feel and must match the server.

## Skinned characters

### <a name="geo-98"></a>GEO-98: Crowd limiter, switched off by the shipped settings

**Still makes sense: no** · Experience

- **What it does:** The original ranks characters by distance: the 2 nearest get full detail, the next 5 level 1, the next 10 level 2, all others level 3. From the 5th on, one bone per point; from the 10th on, movement updates every second frame. The player is exempt. The user.cfg file turns the limiter off, but a saved option under another name (section ClientGame/ClientSkeletalAnimation, isEnabled) beats it.
- **Why:** Processor time for crowds: the code counts characters, not triangles.
- **Basis for the reason:** counted
- **Original limit:** 2 + 5 + 10 characters.
- **Does the reason still hold:** no: Off in the installed HD copy. On in the test setup with its present saved options, because every quality preset turns it on; off there without them (recorded option logs show both).
- **Native x64 today:** Off in the installed HD copy. On in the test setup with its present saved options, because every quality preset turns it on; off there without them (recorded option logs show both).
- **Browser today:** Off with a fresh start; choosing a quality preset would turn it on. Towns and crowds have never been profiled in the browser, and with it off a crowd costs full price.
- **If it changed, a player would notice:** With it on, characters beyond the second look simpler and move less smoothly.
- **Must stay the same:** the whole behaviour
- **Risk:** The config census says user.cfg is never loaded. Reading ConfigFile.cpp:370-391 shows that it is, through the include line in client.cfg. The census note rests on a comment that only concerns nextgen.cfg. One log of the live value settles it.
- **Owner or related work:** logs/hd-parity/config (needs correcting)
- **Where:** clientSkeletalAnimation CharacterLodManager.cpp; ConfigClientSkeletalAnimation.cpp:131; user.cfg:21 (lodManagerEnable=0); client.cfg includes user.cfg; clientGame Game.cpp:588-598
- **Recommendation:** Keep off. Make crowds cheap another way (next entries).

### <a name="geo-99"></a>GEO-99: Character detail chosen by size on screen

**Still makes sense: yes** · Art

- **What it does:** Four levels, switching at 4/20, 2/20 and 1/20 of the screen, with 15 percent overlap. HD doubles the measured size (lodBias 2.0), so levels change at half those sizes.
- **Why:** Triangle and skinning budget; HD raised it for the look.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes: Finest mesh is not forced for characters, unlike buildings.
- **Native x64 today:** Finest mesh is not forced for characters, unlike buildings.
- **Browser today:** Same.
- **If it changed, a player would notice:** Clothing and faces get simpler with distance.
- **Must stay the same:** the whole behaviour
- **Where:** SkeletalAppearance2.cpp:899-943, 3913-3943; remaster\_gfx.cfg
- **Recommendation:** Keep the values.

### <a name="geo-100"></a>GEO-100: Very small characters not drawn

**Still makes sense: no** · Limit · [Question 8](README.md#decisions-for-akilleez)

- **What it does:** A character smaller than 1 percent of the screen's shorter side is not drawn. The HD doubling does not apply here.
- **Why:** Saved skinning for a few pixels: 1 percent of 768 is 8 pixels.
- **Basis for the reason:** inferred
- **Original limit:** 8 pixels at 768 lines; 22 pixels at 2160 lines.
- **Does the reason still hold:** no: At 4K a person 22 pixels tall is clearly visible, yet disappears. With a 60 degree view a 2 m person drops out at roughly 170 to 300 m, depending on whether the view angle is horizontal and on the bounding sphere (own estimate).
- **Native x64 today:** At 4K a person 22 pixels tall is clearly visible, yet disappears. With a 60 degree view a 2 m person drops out at roughly 170 to 300 m, depending on whether the view angle is horizontal and on the bounding sphere (own estimate).
- **Browser today:** Same.
- **If it changed, a player would notice:** People and animals would stay visible further away.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Where:** SkeletalAppearance2.cpp:1561-1581; ConfigClientSkeletalAnimation.cpp:79-99
- **Recommendation:** Ask Akilleez. It is a visible gain and costs time.

### <a name="geo-101"></a>GEO-101: One bone per point for most characters

**Still makes sense: partly** · Limit · [Question 8](README.md#decisions-for-akilleez)

- **What it does:** Below one quarter of the screen height a character is bent with one bone per point, unless its file demands soft bending. Below 1/200 it is not bent any more. HD does not raise these.
- **Why:** One bone per point is much cheaper on the processor.
- **Basis for the reason:** inferred
- **Original limit:** 25 percent of the screen.
- **Does the reason still hold:** partly: Full bending is affordable for many more characters, but it looks different at elbows and shoulders.
- **Native x64 today:** Full bending is affordable for many more characters, but it looks different at elbows and shoulders.
- **Browser today:** Processor bending is the cost; on the graphics card both cost nearly the same.
- **If it changed, a player would notice:** Smoother joints on characters in the middle distance.
- **Must stay the same:** the whole behaviour
- **Where:** SkeletalAppearance2.cpp:1749-1756
- **Recommendation:** Keep for now. Ask Akilleez if bending moves to the graphics card.

### <a name="geo-102"></a>GEO-102: Characters bent on the processor

**Still makes sense: no** · Limit

- **What it does:** Every visible character's points are computed on the processor each frame and copied to the graphics card.
- **Why:** No limit on bones per draw, works with customised outfits merged into one mesh, and works on cards without vertex programs. The comment at 540 describes the memory trade for the copy.
- **Basis for the reason:** inferred
- **Original limit:** Vertex programs of 2003 had 96 constants, about 25 to 30 bones.
- **Does the reason still hold:** no: Bone data in a buffer or texture removes the limit.
- **Native x64 today:** Bone data in a buffer or texture removes the limit.
- **Browser today:** The strongest gain in towns: WebGL2 can read bones from a texture. The processor version already uses four-wide instructions.
- **If it changed, a player would notice:** nothing if weights and normals match
- **Must stay the same:** the whole behaviour
- **How to prove it:** Compare all point positions between both versions on a set of characters and poses, then pictures.
- **Gain:** not known. The standing scene has one character; a crowd run is needed first.
- **Effort:** L
- **Risk:** Shadows and collision read the processor result (line 500), so they would need their own path.
- **Owner or related work:** GU-34, GU-36, GFX-032
- **Where:** SoftwareBlendSkeletalShaderPrimitive.cpp:1400-1500, 540-543
- **Recommendation:** Modernise: bend on the graphics card, keep the processor version for shadows, collision and tests.

### <a name="geo-103"></a>GEO-103: Whole point data copied even when only positions change

**Still makes sense: partly** · Limit

- **What it does:** Constant data (colour, texture position) and changing data are kept together, and all of it is copied each frame. The split version exists but is off (disableMultiStreamVertexBuffers default true).
- **Why:** The comment says a single copy to the dynamic buffer is made possible this way. Why the split is off is not recorded.
- **Basis for the reason:** stated
- **Does the reason still hold:** partly: Little difference.
- **Native x64 today:** Little difference.
- **Browser today:** Upload is a known cost: 3.8 MB per frame in the standing scene, mostly not characters.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** M
- **Where:** SoftwareBlendSkeletalShaderPrimitive.cpp:1122-1151, 540-543
- **Recommendation:** Modernise only if bending stays on the processor.

### <a name="geo-104"></a>GEO-104: Outfits merged into one mesh and rebuilt on change

**Still makes sense: yes** · Limit

- **What it does:** Body and clothing are merged per detail level; hidden parts under clothing are removed. Any change rebuilds the level.
- **Why:** Fewer draws, no skin poking through clothes.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: Still right.
- **Native x64 today:** Still right.
- **Browser today:** Still right; the rebuild on the main thread can stall when a crowd arrives.
- **If it changed, a player would notice:** Skin through clothes if the hiding were lost.
- **Must stay the same:** the whole behaviour
- **Where:** SkeletalAppearance2.cpp:2160-2260 (rebuildMesh)
- **Recommendation:** Keep. Measure rebuild time on arrival in a town.

### <a name="geo-105"></a>GEO-105: Unused detail levels freed by frame count

**Still makes sense: partly** · Limit

- **What it does:** Meshes unused for 450, 900 or 9,000 frames are freed, depending on the memory limit (300 and 600 MB). The comment assumes 15 frames per second.
- **Why:** Memory.
- **Basis for the reason:** stated
- **Original limit:** 9,000 frames are 10 minutes at 15 frames per second and about 1 minute at 144.
- **Does the reason still hold:** partly: At high frame rates meshes are freed and rebuilt much sooner than planned.
- **Native x64 today:** At high frame rates meshes are freed and rebuilt much sooner than planned.
- **Browser today:** At today's 12 frames per second it is longer than planned.
- **If it changed, a player would notice:** nothing directly; possible small stalls
- **Must stay the same:** the whole behaviour
- **How to prove it:** Log frees in a long run.
- **Gain:** not known
- **Effort:** S
- **Risk:** Low
- **Where:** ConfigClientSkeletalAnimation.cpp:79-99
- **Recommendation:** Modernise: count seconds, not frames.

### <a name="geo-106"></a>GEO-106: Movement of the head and gaze

**Still makes sense: yes** · Experience

- **What it does:** Characters look at targets within 70 degrees sideways and 60 up, turning at 600 degrees per second; movements blend over 0.25 s.
- **Why:** Feel values.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Stiffer or livelier people.
- **Must stay the same:** the whole behaviour
- **Where:** ConfigClientSkeletalAnimation.cpp
- **Recommendation:** Keep.

### <a name="geo-107"></a>GEO-107: Group drawing of far characters switched off by default

**Still makes sense: no** · Limit

- **What it does:** Code to draw far characters as plain coloured groups exists but is disabled by default. Every quality preset turns it on, so the test setup with its saved preset uses it.
- **Why:** It saved draws in crowds but removes textures. Groups stop at 32,768 indices. Why it was turned off is not recorded.
- **Basis for the reason:** counted
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Far people would lose their textures.
- **Must stay the same:** the whole behaviour
- **Where:** SwgCuiOptGraphics.cpp:600-745; SkeletalAppearance2.cpp:148, 1721-1737; FullGeometrySkeletalAppearanceBatchRenderer.cpp:165-171
- **Recommendation:** Keep off. It lowers the picture.

### <a name="geo-108"></a>GEO-108: Triangles sorted at load

**Still makes sense: yes** · Limit

- **What it does:** Triangle lists are ordered by point number when a character is built. A stronger optimiser call is commented out.
- **Why:** Reuses recently computed points on the card.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** nothing for solid parts
- **Must stay the same:** the whole behaviour
- **Where:** SoftwareBlendSkeletalShaderPrimitive.cpp:1261, 1315-1322
- **Recommendation:** Keep. Triangle order matters for see-through hair and visors.

### <a name="geo-159"></a>GEO-159: Every second turn position of an animation is thrown away at load

**Still makes sense: no** · Limit · [Question 38](README.md#decisions-for-akilleez)

- **What it does:** When animation files load, every other stored joint rotation is skipped, except the first and last. Repeated rotations are dropped too. The game blends between those that remain.
- **Why:** No reason is written. The switch is called "rotation compression fix" and halving the positions halves their memory.
- **Basis for the reason:** inferred
- **Original limit:** Memory of 32-bit clients.
- **Does the reason still hold:** no: Memory is no longer a reason. The full motion is in the shipped files.
- **Native x64 today:** Memory is no longer a reason. The full motion is in the shipped files.
- **Browser today:** More memory for animations; amount not counted.
- **If it changed, a player would notice:** Quick moves would follow the animators' work more closely, for example hits, dances and landings. The difference may be small.
- **Must stay the same:** length, events, foot timing and movement speed
- **How to prove it:** Compare joint angles per frame for all animations, then pictures of the largest differences.
- **Gain:** quality, not speed; costs memory
- **Effort:** S
- **Risk:** It is a visible change, though small, in every character.
- **Where:** clientSkeletalAnimation CompressedKeyframeAnimationTemplate.cpp:52, 553-600
- **Recommendation:** Ask Akilleez, then offer a side-by-side test. This is original art that the client discards.

### <a name="geo-160"></a>GEO-160: Repeated movement positions dropped at load

**Still makes sense: partly** · Limit

- **What it does:** Stored joint positions equal to the one before are skipped, except first, middle and last.
- **Why:** Memory.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: Skipping can turn a pause followed by a move into a slow drift, because the game blends across the gap.
- **Native x64 today:** Skipping can turn a pause followed by a move into a slow drift, because the game blends across the gap.
- **Browser today:** Same.
- **If it changed, a player would notice:** Possibly small drifts before a movement.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** S
- **Where:** CompressedKeyframeAnimationTemplate.cpp:54-60, 636-668
- **Recommendation:** Study together with the entry above.

### <a name="geo-161"></a>GEO-161: Joint rotations squeezed into 32 bits

**Still makes sense: yes** · Limit

- **What it does:** Rotations are stored as three numbers of 11, 11 and 10 bits, with a range chosen per joint. The fourth number is recalculated.
- **Why:** A quarter of the size of four full numbers.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes: The loss is in the shipped files and cannot be undone.
- **Native x64 today:** The loss is in the shipped files and cannot be undone.
- **Browser today:** Unpacking happens on the processor for each joint used.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Owner or related work:** PERF-CPU
- **Where:** sharedMath CompressedQuaternion.cpp:82-125
- **Recommendation:** Keep the format. Unpacking once at load would trade memory for processor time; measure crowds first.

### <a name="geo-162"></a>GEO-162: Clothes hide the body parts they cover

**Still makes sense: yes** · Art

- **What it does:** Triangles belong to named body zones. When a worn item covers a zone, the triangles below it are left out.
- **Why:** Prevents skin showing through clothes and saves triangles.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Skin poking through clothing.
- **Must stay the same:** the whole behaviour
- **Where:** SkeletalMeshGeneratorTemplate.cpp:1231-1300
- **Recommendation:** Keep.

### <a name="geo-163"></a>GEO-163: Very small body-shape changes ignored

**Still makes sense: yes** · Limit

- **What it does:** Body and face shape sliders below 0.9 percent have no effect when a character is built.
- **Why:** Not stated. It avoids work for shapes that are practically zero.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** nothing noticeable
- **Must stay the same:** the whole behaviour
- **Where:** SkeletalMeshGeneratorTemplate.cpp:209, 3385, 3799, 3847, 3939
- **Recommendation:** Keep.

### <a name="geo-164"></a>GEO-164: Simplest-first skeletons per detail level

**Still makes sense: partly** · Limit

- **What it does:** A skeleton file can hold several versions with fewer joints. Characters choose one with their mesh detail level.
- **Why:** Fewer joints to calculate for far characters.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: Full skeletons at all distances are affordable for a few characters.
- **Native x64 today:** Full skeletons at all distances are affordable for a few characters.
- **Browser today:** Joints are calculated on the processor, so it still helps crowds.
- **If it changed, a player would notice:** Fingers and faces of far characters.
- **Must stay the same:** the whole behaviour
- **Where:** LodSkeletonTemplate.cpp:49-190
- **Recommendation:** Keep until crowds are measured.

## Water

### <a name="geo-117"></a>GEO-117: The planet's water table is one mesh around the camera

**Still makes sense: yes** · Limit

- **What it does:** The global water surface is four triangle fans centred on the camera, moved in 1.5 m steps. It is built once and only rebuilt when view angle, far distance or screen width change.
- **Why:** Waves are made by moving points, so near points must be dense while far ones can be sparse. The steps stop the wave points from sliding with the camera.
- **Basis for the reason:** counted
- **Original limit:** 1.5 m steps within 32 m, then doubling. At 3,840 wide and 8,192 m this gives about 2,900 points and 5,400 triangles (own calculation with the code's loop).
- **Does the reason still hold:** yes: Cheap and already on the card.
- **Native x64 today:** Cheap and already on the card.
- **Browser today:** Same: at most 4 draws.
- **If it changed, a player would notice:** Swimming waves if the step rule changed.
- **Must stay the same:** the whole behaviour
- **Where:** clientTerrain/water/ClientGlobalWaterManager2.cpp:68-80, 272-300, 664-810
- **Recommendation:** Keep.

### <a name="geo-118"></a>GEO-118: Water detail follows the picture size

**Still makes sense: yes** · Limit

- **What it does:** Far steps aim at 64 screen pixels, using the real screen width.
- **Why:** The comment explains it: keep a constant step on the screen.
- **Basis for the reason:** stated
- **Original limit:** Because steps can at most double from the start, 1,024 and 3,840 pixels give nearly the same mesh (5,200 against 5,400 triangles).
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Where:** ClientGlobalWaterManager2.cpp:68, 674-722
- **Recommendation:** Keep.

### <a name="geo-119"></a>GEO-119: Height of eye fixed at 2 m for the mesh

**Still makes sense: yes** · Limit

- **What it does:** The mesh is planned for an eye 2 m above the water; the version using the real height is commented out.
- **Why:** Reason not written. A fixed height lets the mesh be built once instead of every frame.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** From high up, far water is coarser than ideal; waves are 0.03 m, so it does not show.
- **Must stay the same:** the whole behaviour
- **Where:** ClientGlobalWaterManager2.cpp:676-683, 242
- **Recommendation:** Keep.

### <a name="geo-120"></a>GEO-120: Waves of 3 centimetres on the planet table, none on ponds

**Still makes sense: yes** · Art

- **What it does:** The global table moves up and down by 0.03 m; local water has no height change.
- **Why:** Look value. Clipped or local water keeps still edges.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Livelier or flatter sea.
- **Must stay the same:** the whole behaviour
- **Where:** ClientGlobalWaterManager2.cpp:524; ClientLocalWaterManager.cpp:543
- **Recommendation:** Keep.

### <a name="geo-121"></a>GEO-121: Lakes and rivers cut into triangles of limited size

**Still makes sense: partly** · Limit

- **What it does:** Local water is re-cut so no side is longer than one sixteenth of its half diagonal, between 2 and 64 m.
- **Why:** Texture movement and light were computed per point, so large triangles looked wrong. Comments still mention 512 and 64 m from earlier versions.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: With per-pixel water, fewer points may do.
- **Native x64 today:** With per-pixel water, fewer points may do.
- **Browser today:** Same. Only 2 water draws in the census frame, so nothing to gain.
- **If it changed, a player would notice:** Straight, stiff ripples if too coarse.
- **Must stay the same:** the whole behaviour
- **Where:** ClientLocalWaterManager.cpp:940-1060
- **Recommendation:** Keep.

### <a name="geo-122"></a>GEO-122: Points searched one by one while cutting

**Still makes sense: partly** · Limit

- **What it does:** Each new point is compared with all others.
- **Why:** Small lakes only.
- **Basis for the reason:** counted
- **Does the reason still hold:** partly: A one-off cost when a lake is loaded.
- **Native x64 today:** A one-off cost when a lake is loaded.
- **Browser today:** Same.
- **If it changed, a player would notice:** Possibly a short stall near large lakes
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** S
- **Where:** ClientLocalWaterManager.cpp:1090-1099
- **Recommendation:** Measure first. A hash table would give the same result.

### <a name="geo-123"></a>GEO-123: Water sorted by height, not distance

**Still makes sense: yes** · Limit

- **What it does:** The global table sorts by its height with the sign reversed instead of its distance.
- **Why:** It has no single position. The drawing phases decide the rest.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Lakes above the sea drawn in the wrong order.
- **Must stay the same:** the whole behaviour
- **Where:** ClientGlobalWaterManager2.cpp:557-559
- **Recommendation:** Keep.

### <a name="geo-124"></a>GEO-124: Old water reflection map code left unused

**Still makes sense: no** · Limit

- **What it does:** Code that builds a 32 x 32 sky picture for water still exists, but its call is commented out.
- **Why:** Replaced; reason not written.
- **Basis for the reason:** counted
- **Original limit:** 32 x 32 pixels.
- **Does the reason still hold:** no
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Owner or related work:** HDNG-50 (river reflections), PERF-06 (scene copy 0.04 ms)
- **Where:** GroundEnvironment.cpp:124, 1807, 1905
- **Recommendation:** Keep as is. Dead code, no gain in touching it.

## Sky and environment

### <a name="geo-125"></a>GEO-125: Sky colours read from 256-step picture strips

**Still makes sense: yes** · Art

- **What it does:** Light, fog, cloud and star strength over the day are read from small pictures with 256 columns, one per environment, blended between neighbours.
- **Why:** Artists painted the day. Brightness above normal is stored in the alpha channel with a range of 4.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Different mornings and evenings on every planet.
- **Must stay the same:** the whole behaviour
- **Where:** clientTerrain/environment/EnvironmentBlock.cpp:52-59, 738-814; GroundEnvironment.cpp:1000-1200, 1617
- **Recommendation:** Keep exactly.

### <a name="geo-126"></a>GEO-126: Seventy percent of the cycle is day

**Still makes sense: yes** · Art

- **What it does:** The day takes 0.7 of the cycle and the night 0.3.
- **Why:** Design choice; time comes from the server.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Longer nights.
- **Must stay the same:** the whole behaviour
- **Where:** GroundEnvironment.cpp:114-121
- **Recommendation:** Keep.

### <a name="geo-127"></a>GEO-127: Weather and area changes fade over 5 seconds

**Still makes sense: yes** · Art

- **What it does:** A new environment (area or weather) blends in over 5 seconds; most colours and fog follow the same timer.
- **Why:** No sudden light jumps.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Hard jumps in light at area borders.
- **Must stay the same:** the whole behaviour
- **Where:** GroundEnvironment.cpp:1762, 1241-1242
- **Recommendation:** Keep exactly.

### <a name="geo-128"></a>GEO-128: Fog adapts to the view distance

**Still makes sense: partly** · Art

- **What it does:** Fog strength is chosen between a minimum and maximum by the far distance, from 512 to 2,048 m.
- **Why:** Fog hid the end of the drawn world on short view distances.
- **Basis for the reason:** inferred
- **Original limit:** 2,048 m was the longest setting considered.
- **Does the reason still hold:** partly: At 8,192 m the value is fixed at the 2,048 m end; HD then multiplies outdoor fog by its own percentage (distanceFogPercent 9).
- **Native x64 today:** At 8,192 m the value is fixed at the 2,048 m end; HD then multiplies outdoor fog by its own percentage (distanceFogPercent 9).
- **Browser today:** Same.
- **If it changed, a player would notice:** Clearer or hazier distance.
- **Must stay the same:** the whole behaviour
- **Where:** GroundEnvironment.cpp:1169-1177
- **Recommendation:** Keep the HD values. Which haze is right is a look question already settled in HD.

### <a name="geo-129"></a>GEO-129: Clouds are one 10 by 10 sheet

**Still makes sense: yes** · Art

- **What it does:** Each cloud layer is a flat grid of 10 x 10 squares with a moving picture and its own speed.
- **Why:** Point colours fade the sheet towards the edge, so a grid is needed; 100 squares are nearly free.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Another sky.
- **Must stay the same:** the whole behaviour
- **Where:** clientTerrain/appearance/CloudLayerAppearance.cpp:131-134, 150-208
- **Recommendation:** Keep.

### <a name="geo-130"></a>GEO-130: Stars copied to the card every frame

**Still makes sense: no** · Limit

- **What it does:** Stars are split into 64 sections. The visible ones are copied each frame into a buffer of at most 128 KB and drawn as points.
- **Why:** Skipping sections saved points on old cards.
- **Basis for the reason:** inferred
- **Original limit:** 128 KB buffer; stars beyond it are left out of that group.
- **Does the reason still hold:** no: A fixed buffer drawn whole is cheaper now.
- **Native x64 today:** A fixed buffer drawn whole is cheaper now.
- **Browser today:** Same: saves up to 128 KB of upload per frame at night and in space.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **How to prove it:** Picture comparison at night and in space.
- **Gain:** Up to 128 KB of upload per star group and frame; time not measured.
- **Effort:** S
- **Risk:** Low
- **Where:** clientTerrain/appearance/StarAppearance.cpp:49, 300-350, 526
- **Recommendation:** Modernise: put all stars in one fixed buffer.

### <a name="geo-131"></a>GEO-131: Stars are 2 pixels wide at any resolution

**Still makes sense: no** · Limit · [Question 10](README.md#decisions-for-akilleez)

- **What it does:** Star size is fixed at 2 pixels.
- **Why:** On a 1,024 pixel wide screen 2 pixels looked right.
- **Basis for the reason:** inferred
- **Original limit:** 2 pixels are 1/512 of a 1,024 wide picture but 1/1,920 at 4K.
- **Does the reason still hold:** no: Stars look almost four times smaller at 4K than they were designed to.
- **Native x64 today:** Stars look almost four times smaller at 4K than they were designed to.
- **Browser today:** Same, if the renderer applies the same size.
- **If it changed, a player would notice:** Larger, brighter stars, closer to the original impression.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** S
- **Where:** StarAppearance.cpp:336-337
- **Recommendation:** Ask Akilleez. It is an accuracy gain, but a visible change.

### <a name="geo-132"></a>GEO-132: Sun glow blocked by a ray test each frame

**Still makes sense: partly** · Limit

- **What it does:** Glow is hidden when a ray from the camera to the sun, as long as the far distance, hits something solid. It fades at 2 per second.
- **Why:** Reading the picture back was too slow; one ray per glow is simple. The ray length grew with the HD far distance to 8,192 m.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: Cost of a long ray is not measured.
- **Native x64 today:** Cost of a long ray is not measured.
- **Browser today:** Same.
- **If it changed, a player would notice:** Glow appearing through hills or trees.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** S
- **Where:** clientTerrain/object/CelestialObject.cpp:172-222
- **Recommendation:** Keep the behaviour, including its fade speed. Measure the ray in a forest first.

### <a name="geo-133"></a>GEO-133: Light and sound of the environment follow the camera

**Still makes sense: yes** · Experience

- **What it does:** Rain, snow and dust are one object attached to the camera and removed when the camera is indoors.
- **Why:** A cheap way to show weather everywhere.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Rain inside houses or missing outdoors.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** R2-HDNG-05 (browser guard for wind and rain)
- **Where:** GroundEnvironment.cpp:1765-1795; EnvironmentBlock.cpp:136-166
- **Recommendation:** Keep.

### <a name="geo-134"></a>GEO-134: Sky objects given fixed sizes near the camera

**Still makes sense: yes** · Limit

- **What it does:** Sky box, sun, moons and gradient sky are small objects near the camera, drawn first with depth ignored.
- **Why:** Saves depth range; the size does not matter when nothing can be in front yet.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Where:** SkyBoxAppearance.cpp:150-157; SkyBox6SidedAppearance.cpp; GroundEnvironment.cpp:2121-2155
- **Recommendation:** Keep.

### <a name="geo-165"></a>GEO-165: Gradient sky copied from a mesh, positions only

**Still makes sense: yes** · Limit

- **What it does:** The sky dome loads as a normal mesh file, then its points and triangle list are copied into new buffers without other data. Loading waits for it.
- **Why:** The colour comes from a picture strip by height, so nothing else is needed.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: Runs once per scene.
- **Native x64 today:** Runs once per scene.
- **Browser today:** Same.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Where:** clientTerrain GradientSkyAppearance.cpp:115-180
- **Recommendation:** Keep.

### <a name="geo-166"></a>GEO-166: Sun glow grows as you look at it

**Still makes sense: yes** · Experience

- **What it does:** Glow strength rises evenly from 0 at a right angle to full when looking at the sun, and changes over half a second. In space it is always full unless something blocks it.
- **Why:** Imitates being dazzled.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Sun glare.
- **Must stay the same:** the whole behaviour
- **Where:** clientTerrain CelestialObject.cpp:172-218
- **Recommendation:** Keep. There is no separate lens flare drawing in the client; only unused option names remain.

## Space scenes

### <a name="geo-135"></a>GEO-135: Space has no ground, only a sky with real planets

**Still makes sense: yes** · Limit

- **What it does:** A space zone reuses the terrain slot for a sky object. Planets marked as infinitely far move with the camera, others stay in place.
- **Why:** Lets space use the same scene code as the ground.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Planets that shift or stay while flying.
- **Must stay the same:** the whole behaviour
- **Where:** clientTerrain/appearance/ClientSpaceTerrainAppearance.cpp; SpaceEnvironment.cpp:205-245
- **Recommendation:** Keep.

### <a name="geo-136"></a>GEO-136: Planet spheres in strips

**Still makes sense: partly** · Limit

- **What it does:** Planets are built from as many rings as the file says, one buffer per ring, so each ring is a separate draw.
- **Why:** Triangle strips were the fastest form and could not be joined simply.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: Harmless.
- **Native x64 today:** Harmless.
- **Browser today:** Each ring is an extra call. Space was not in any census, so the count is not known.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **How to prove it:** Same triangles, picture equal.
- **Gain:** not known; count draws in space first.
- **Effort:** S
- **Risk:** Low
- **Where:** clientTerrain/appearance/PlanetAppearance.cpp:296-297, 413-511
- **Recommendation:** Modernise, low priority: one buffer and one draw for each planet layer.

### <a name="geo-137"></a>GEO-137: Nebula clouds as sorted quads

**Still makes sense: partly** · Limit

- **What it does:** Nebulas are made of 10 distance shells of flat pictures, sorted by distance and drawn in groups of 1,000.
- **Why:** Shells keep far and near clouds in order with ships between; groups of 1,000 fit the buffers of the time.
- **Basis for the reason:** inferred
- **Original limit:** 1,000 quads per draw; 16-bit numbering allows 16,384.
- **Does the reason still hold:** partly: Sorting per frame is still needed.
- **Native x64 today:** Sorting per frame is still needed.
- **Browser today:** Same; larger groups save few calls.
- **If it changed, a player would notice:** Ships in front of or behind clouds wrongly if the shells changed.
- **Must stay the same:** the whole behaviour
- **Gain:** not known; space has not been profiled.
- **Effort:** S
- **Where:** clientGame/space/NebulaManagerClient.cpp:1327-1366, 1395; NebulaVisualQuadShaderGroup.cpp:87-98
- **Recommendation:** Keep the shells and order. Only the group size could grow.

### <a name="geo-138"></a>GEO-138: View distance 16,384 m in space

**Still makes sense: partly** · Art · [Question 19](README.md#decisions-for-akilleez)

- **What it does:** The far limit is 16,384 m in space, 8,192 m on planets and 1,024 m in the tutorial. The near limit is 0.25 m.
- **Why:** Space needs longer sight; the tutorial is indoors.
- **Basis for the reason:** counted
- **Original limit:** Far to near is 65,536 to 1 in space. With a 24-bit depth buffer the smallest step at 8,192 m is about 16 m (distance squared / (near x 2^24)).
- **Does the reason still hold:** partly: Far surfaces close together can flicker, because precision at 8,192 m is poor.
- **Native x64 today:** Far surfaces close together can flicker, because precision at 8,192 m is poor.
- **Browser today:** Same formula. WebGL2 offers a floating depth buffer, but the usual reversed-depth trick needs a clip control extension.
- **If it changed, a player would notice:** Less flicker on far hills, water edges and ships.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** L
- **Risk:** Every shader and depth effect depends on it.
- **Where:** ConfigClientGame.cpp:972-974; GroundScene.cpp:629-631, 935
- **Recommendation:** Ask Akilleez before changing: note places where far flicker shows. Raising the near limit would cut into close objects.

### <a name="geo-139"></a>GEO-139: Fixed random look for nebulas and lightning

**Still makes sense: yes** · Experience

- **What it does:** Lightning timing and position are random inside 0.3 of the nebula radius; the camera shakes inside.
- **Why:** Feel of flying through a storm.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Calmer or wilder nebulas.
- **Must stay the same:** the whole behaviour
- **Where:** NebulaManagerClient.cpp:726, 998-1019
- **Recommendation:** Keep.

### <a name="geo-167"></a>GEO-167: Asteroid fields grown from a seed

**Still makes sense: yes** · Art

- **What it does:** Position, size, turn and type of each rock come from a random list with a stored seed per field. A place that hits an existing rock is tried again.
- **Why:** Server and client get the same field without sending it.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Rocks elsewhere than the server expects.
- **Must stay the same:** the whole behaviour
- **Where:** sharedGame AsteroidGenerationManager.cpp:338-520
- **Recommendation:** Keep the seed, order and arithmetic exactly.

### <a name="geo-168"></a>GEO-168: Asteroids thin out with distance

**Still makes sense: partly** · Limit

- **What it does:** Each field has a distance for all rocks and a larger one for none; between them a share is created. This is checked every 2 seconds, and rocks are removed only after a 25 percent change.
- **Why:** The comment says the goal is "to avoid creating lots of objects in the same frame".
- **Basis for the reason:** stated
- **Does the reason still hold:** partly: Many more rocks could be shown at once.
- **Native x64 today:** Many more rocks could be shown at once.
- **Browser today:** Each rock is an object with its own draws, so more rocks cost more there.
- **If it changed, a player would notice:** Fuller fields from afar and less popping in.
- **Must stay the same:** the whole behaviour
- **Effort:** M
- **Owner or related work:** space has never been profiled
- **Where:** clientGame ClientAsteroidManager.cpp:110-119, 348-388
- **Recommendation:** Keep the shipped distances. Combine with instancing before asking for more.

### <a name="geo-169"></a>GEO-169: Loose rocks around the ship, at most 20 new per frame

**Still makes sense: yes** · Limit

- **What it does:** Inside a field, small rocks appear around the ship as it moves. No more than 20 are made per frame.
- **Why:** The comment says "to limit stuttering as you enter an asteroid field".
- **Basis for the reason:** stated
- **Original limit:** 20 per frame.
- **Does the reason still hold:** yes: Harmless.
- **Native x64 today:** Harmless.
- **Browser today:** Useful there.
- **If it changed, a player would notice:** How quickly the field fills around you.
- **Must stay the same:** the whole behaviour
- **Where:** ClientAsteroidManager.cpp:117, 337-342, 580-640
- **Recommendation:** Keep.

### <a name="geo-170"></a>GEO-170: Destroyed ships are cut in pieces while playing

**Still makes sense: yes** · Experience

- **What it does:** A dying ship is split by planes into debris, with explosions along the cuts until a final one. Pieces under a set size are not split.
- **Why:** Any ship can break apart without extra art.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: Cutting happens on the processor in one step.
- **Native x64 today:** Cutting happens on the processor in one step.
- **Browser today:** A possible hitch in large battles; not measured.
- **If it changed, a player would notice:** How ships die.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Where:** clientGame ShipObjectDestruction.cpp:51-72, 173-330, 404-580
- **Recommendation:** Keep the look. Measure the cut in a space battle.

### <a name="geo-171"></a>GEO-171: Hyperspace hides everything but the ship

**Still makes sense: yes** · Experience

- **What it does:** The jump is a staged camera scene. Space scenery is switched off, other objects are left out of each picture, and the view angle is set to 60 degrees.
- **Why:** The comments say other objects should not be drawn, and "we don't want to smack into asteroids".
- **Basis for the reason:** stated
- **Does the reason still hold:** yes: Objects are found by going through all world lists each frame, which is fine for a short scene.
- **Native x64 today:** Objects are found by going through all world lists each frame, which is fine for a short scene.
- **Browser today:** Same.
- **If it changed, a player would notice:** The hyperspace jump.
- **Must stay the same:** the whole behaviour
- **Where:** clientGame HyperspaceIoWin.cpp:98-104, 320-368, 940
- **Recommendation:** Keep.

### <a name="geo-172"></a>GEO-172: Black film bars for hyperspace written but unused

**Still makes sense: unknown** · Unknown

- **What it does:** Code for wide film bars (2.35 to 1) exists but nothing calls it. It also mixes up width and height.
- **Why:** The comment says "currently not used". The reason is not recorded.
- **Basis for the reason:** stated
- **Does the reason still hold:** not shown
- **If it changed, a player would notice:** Film bars during the jump, which the shipped game does not have.
- **Must stay the same:** the whole behaviour
- **Where:** HyperspaceIoWin.cpp:118, 370-388
- **Recommendation:** Keep unused.

### <a name="geo-173"></a>GEO-173: Ship parts, engine glow and damage attached as objects

**Still makes sense: yes** · Limit

- **What it does:** Weapons, engines and damage effects are child objects at named points on the hull. Engine glow scales from 10 to 100 percent with speed.
- **Why:** Players can fit any component on any ship.
- **Basis for the reason:** inferred
- **Does the reason still hold:** yes: Fine.
- **Native x64 today:** Fine.
- **Browser today:** More objects per ship, so more draws in battles; not measured.
- **If it changed, a player would notice:** Ship look.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** space has never been profiled
- **Where:** clientGame ShipObjectAttachments.cpp:230-600; ShipObjectEffects.cpp:353-425
- **Recommendation:** Keep. Count draws per ship when space is profiled.

## World loading distances

### <a name="geo-140"></a>GEO-140: Every placed object loads at 512 m or more

**Still makes sense: partly** · Art · [Question 7](README.md#decisions-for-akilleez)

- **What it does:** The world file gives each object a loading radius. HD sets detailLevelBias=1, which raises every radius below 512 m to 512 m. Larger ones keep their own.
- **Why:** The radius saved memory and draws by size of object. The HD value is a look choice.
- **Basis for the reason:** counted
- **Original limit:** 512 m is a fixed number in the code.
- **Does the reason still hold:** partly: The test setup's file leaves this key out and its value is 0, so there small objects keep their shorter original radius. In the installed copy ground is drawn to 8,192 m, but trees and houses with a radius of 512 m or less stop at 512 m.
- **Native x64 today:** The test setup's file leaves this key out and its value is 0, so there small objects keep their shorter original radius. In the installed copy ground is drawn to 8,192 m, but trees and houses with a radius of 512 m or less stop at 512 m.
- **Browser today:** Same. This is the main reason for 1,411 tree and plant draws in the Rori frame.
- **If it changed, a player would notice:** Trees and small houses fade in at 512 m while the ground goes on for kilometres.
- **Must stay the same:** the whole behaviour
- **Owner or related work:** PERF-CPU (instancing), PERF-STREAM-01
- **Where:** sharedUtility WorldSnapshotReaderWriter.cpp:300-309, 59; remaster\_gfx.cfg
- **Recommendation:** Keep 512 now. Longer distance is Akilleez's choice and needs instancing first: the area at 1,024 m is four times larger.

### <a name="geo-141"></a>GEO-141: Loaded list compared every 4 metres

**Still makes sense: yes** · Limit

- **What it does:** After each 4 m of movement the wanted and loaded lists are sorted and compared, nearest objects first.
- **Why:** Avoids the search on every frame.
- **Basis for the reason:** counted
- **Does the reason still hold:** yes: Fine.
- **Native x64 today:** Fine.
- **Browser today:** Fine; the cost is in creating objects, not in comparing.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** the whole behaviour
- **Owner or related work:** [LOAD-65](loading-and-memory.md#load-65) (creation limit), [LOAD-33](loading-and-memory.md#load-33) (preload)
- **Where:** clientGame WorldSnapshot.cpp:342, 783-1062
- **Recommendation:** Keep.

### <a name="geo-142"></a>GEO-142: Radius includes no difference between load and unload

**Still makes sense: partly** · Unknown · [Question 36](README.md#decisions-for-akilleez)

- **What it does:** Objects load and unload at the same radius. Walking back and forth over the edge creates and deletes them.
- **Why:** reason unknown. The 4 m step dampens it a little.
- **Basis for the reason:** counted
- **Does the reason still hold:** partly: Hardly noticed.
- **Native x64 today:** Hardly noticed.
- **Browser today:** Repeated creation costs more here.
- **If it changed, a player would notice:** A tree fading in again after a few steps.
- **Must stay the same:** the whole behaviour
- **How to prove it:** Log creates and deletes on a recorded walk.
- **Gain:** not known
- **Effort:** S
- **Risk:** Objects stay visible slightly longer, which is visible at the edge, so check with Akilleez.
- **Where:** WorldSnapshot.cpp:783-880 (one search result used for both)
- **Recommendation:** Ask Akilleez after measuring. Unloading a little later (for example 10 percent) would stop the repetition, but objects would stay visible slightly longer.

## Component objects

### <a name="geo-151"></a>GEO-151: Objects built from parts, each part a full object

**Still makes sense: partly** · Limit

- **What it does:** A part list file names meshes and positions. Every part becomes its own child object with its own movement, drawing and visibility settings.
- **Why:** Reuse of shared parts and no special drawing path.
- **Basis for the reason:** inferred
- **Does the reason still hold:** partly: Many small objects are costly; parts that never move could share one position.
- **Native x64 today:** Many small objects are costly; parts that never move could share one position.
- **Browser today:** Same, and each part is at least one draw.
- **If it changed, a player would notice:** nothing
- **Must stay the same:** hit tests, damage or door parts that move, sorting
- **How to prove it:** Same pictures and same hit results.
- **Gain:** not known
- **Effort:** L
- **Owner or related work:** PERF-CPU
- **Where:** clientObject ComponentAppearance.cpp, ComponentAppearanceTemplate.cpp
- **Recommendation:** Consider together with instancing: treat still parts as plain drawn pieces with one parent position.

### <a name="geo-152"></a>GEO-152: One shared box for all copies of a part-built object

**Still makes sense: partly** · Limit

- **What it does:** The first loaded copy works out a box from its parts; all others reuse it for the visibility test. The box adds each part's position but not its rotation.
- **Why:** Saves work per copy. A comment says it covers old files that do not contain valid extents.
- **Basis for the reason:** stated
- **Does the reason still hold:** partly: A strongly rotated part can stick out of its box and disappear too early at the screen edge.
- **Native x64 today:** A strongly rotated part can stick out of its box and disappear too early at the screen edge.
- **Browser today:** Same.
- **If it changed, a player would notice:** Rarely, a part popping out at the edge of the view.
- **Must stay the same:** the whole behaviour
- **Gain:** not known
- **Effort:** S
- **Risk:** Only matters for old files; not shown to happen.
- **Where:** ComponentAppearance.cpp createExtent, calculateExtent, fetchDpvsTestModel
- **Recommendation:** Check the shipped part files for rotated parts without stored boxes before touching it.

# Materials, shaders and render passes

[Back to the overview](README.md). How to read an entry: [guide](README.md#how-to-read-the-full-record).

141 decisions. Still makes sense: 33 yes, 72 partly, 33 no, 3 unknown.

**Systems:** [Terrain blending](#terrain-blending) · [Multi-pass materials](#multi-pass-materials) · [Shader programs](#shader-programs) · [Capability checks](#capability-checks) · [Draw order](#draw-order) · [Lights](#lights) · [Fog](#fog) · [Shadows](#shadows) · [Whole frame](#whole-frame) · [Textures](#textures) · [Buffers and state](#buffers-and-state) · [Palette recolouring](#palette-recolouring) · [Sky](#sky) · [Visibility](#visibility) · [Vertex programs](#vertex-programs) · [Switching materials](#switching-materials) · [Native device and present](#native-device-and-present) · [Shader cache](#shader-cache) · [Material companions](#material-companions) · [Video](#video) · [Browser grade, contact and water shaders](#browser-grade-contact-and-water-shaders) · [Unused next-generation folder](#unused-next-generation-folder)

## Terrain blending

### <a name="mat-01"></a>MAT-01: Up to four grounds mixed through painted masks

**Still makes sense: yes** · Art

- **Why:** The masks and layer order are the authored ground look (inferred from data: every blend program reads mask alpha per layer; Akilleez: there is a reason they had so many).
- **Original limit:** None; it is data.
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Ground transitions would change shape or colour.
- **Modern way:** None. Keep.
- **Must stay the same:** Mask formula, order of layers, per-layer textures.
- **Effort:** S
- **Owner or related work:** GEO, PERF-TERRAIN
- **Where:** pixel\_program/terrain\_\*; Direct3d9/src/win32/Direct3d9\_TerrainBlend.h; tools/multipass.out
- **Recommendation:** keep.

### <a name="mat-02"></a>MAT-02: Each shiny ground layer is its own draw (2, 3 or 4 passes)

**Still makes sense: no** · Limit · [Question 11](README.md#decisions-for-akilleez)

- **Why:** One shiny layer already costs 47-52 of 64 instructions and two of the spec passes use all 10 interpolators, so a second layer cannot fit (counted, tools/census.out). That this was the motive is inferred; no comment states it.
- **Original limit:** ps\_2\_0: 64 arithmetic instructions, 10 interpolators
- **Does the reason still hold:** no. The HD ground program is far larger than 64 and needs shader model 3 already.
- **Native x64 today:** Reason gone.
- **Browser today:** Reason gone; WebGL2 guarantees 16 samplers.
- **If it changed, a player would notice:** Nothing if exact; one 8-bit step at most in places.
- **Modern way:** One draw that computes the same layers in the same order and adds them. 4 colour + 4 normal + 4 auxiliary + 3 mask textures = 15 of 16 samplers.
- **Must stay the same:** The highlight shoulder is applied per layer BEFORE its weight; each pass is clamped to 0-1 before adding; first pass uses scene fog, later passes black fog; order of layers.
- **How to prove it:** Render the same recorded frame with both forms and compare every pixel; allow plus or minus one 8-bit step per removed blend.
- **Gain:** Not known. Bounds: ground is 22-28 of 32-35 ms of the slow-clock replay (PERF-GPU r5/r6). 913 chunk draws are drawn 2,417 times, so 1,504 draws (62%) go away; the texture work does not.
- **Effort:** M
- **Risk:** Medium: shader size, 15 samplers, rounding.
- **Owner or related work:** PERF-TERRAIN: prototype in logs/perf-fanout/terrain/onepass, off by default, pixel comparison required
- **Where:** effects terrain blend1/2/3 spec; weights in Direct3d9/src/win32/Direct3d9\_TerrainBlend.h variants 6-8, 10, 12-14
- **Recommendation:** modernise as a trial: every layer stays, nothing is regrouped; Akilleez decides after the pixel comparison.

### <a name="mat-03"></a>MAT-03: Two-ground matte blend is one pass, three-ground matte blend is two

**Still makes sense: no** · Limit · [Question 11](README.md#decisions-for-akilleez)

- **Why:** The two-ground matte program uses 62 of 64 instructions, 11 texture reads and 8 samplers (counted).
- **Original limit:** ps\_2\_0 64 instructions
- **Does the reason still hold:** no
- **Native x64 today:** Reason gone.
- **Browser today:** Reason gone.
- **If it changed, a player would notice:** Nothing if exact.
- **Modern way:** Same single draw as above.
- **Must stay the same:** Same formula and fog.
- **How to prove it:** Pixel comparison on a recorded frame.
- **Gain:** Not known; none of these were counted in the recorded Rori frame.
- **Effort:** M
- **Risk:** Medium
- **Owner or related work:** PERF-TERRAIN
- **Where:** pixel programs of terrain blend2 and blend3 matte
- **Recommendation:** modernise together with the shiny case, if approved.

### <a name="mat-04"></a>MAT-04: Hidden layers are still drawn (mask weight zero)

**Still makes sense: partly** · Limit

- **Why:** ps\_2\_0 has no real branching, so a pass always runs in full (inferred).
- **Original limit:** ps\_2\_0: no dynamic branching
- **Does the reason still hold:** partly: the layer adds zero, so the picture does not need it
- **Native x64 today:** Would help.
- **Browser today:** Would help.
- **If it changed, a player would notice:** Nothing if exact.
- **Modern way:** Skip a layer in the shader when its weight is exactly 0.
- **Must stay the same:** Texture derivatives must be computed outside the branch, or edges of the mask change filtering.
- **How to prove it:** Pixel comparison.
- **Gain:** Not known. Needs a count of zero-weight pixels.
- **Effort:** M
- **Risk:** Medium: derivatives
- **Owner or related work:** PERF-TERRAIN
- **Where:** weights in Direct3d9/src/win32/Direct3d9\_TerrainBlend.h
- **Recommendation:** modernise after a count of zero-weight pixels.

### <a name="mat-05"></a>MAT-05: HD ground program squeezed into 22 registers

**Still makes sense: partly** · Limit · [Question 17](README.md#decisions-for-akilleez)

- **Why:** Comment: the pass may blend three materials in one PS2a pass; lateral normals are faded "to stay in 22 registers" (stated). Vertex programs stay at 2.0 to keep fog and linkage (stated).
- **Original limit:** ps\_2\_a: 22 temporaries
- **Does the reason still hold:** partly: the target is still ps\_2\_a because of the 2.0 vertex programs
- **Native x64 today:** Holds while vertex programs are 2.0.
- **Browser today:** Limit gone, but the browser copies the native formula on purpose.
- **If it changed, a player would notice:** Slightly different bump at grazing angles.
- **Modern way:** Browser GLSL has no such limit.
- **Must stay the same:** The current HD look, including the faded normals: it is now what players see.
- **Gain:** none by itself
- **Effort:** S
- **Risk:** High if altered: visible
- **Owner or related work:** PERF-TERRAIN
- **Where:** Direct3d9/src/win32/Direct3d9\_TerrainBlend.h:835,873 (ps\_2\_a)
- **Recommendation:** keep; ask Akilleez only if a better picture is wanted.

## Multi-pass materials

### <a name="mat-06"></a>MAT-06: Bloom mask drawn as an extra pass

**Still makes sense: no** · Limit

- **Why:** The single output alpha is already used as blend strength, so the glow amount needs a second draw (inferred). For the opaque two-colour pair, both texture-factor slots c5 and c6 are taken by the two dye colours (counted); 45+5 instructions would fit in 64, so instructions were not the reason.
- **Original limit:** One output alpha; two texture-factor registers
- **Does the reason still hold:** no in the shipped setup: bloom is off (enableBloom=0, Bloom enable=0) and no material blends by destination alpha (0 of 28,250 passes, counted)
- **Native x64 today:** Skip only while bloom is off; reader check still open.
- **Browser today:** Safe on the main canvas: it has no alpha at all.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Skip a draw when it writes only alpha, writes no depth or stencil, and the target has no alpha channel or bloom is off.
- **Must stay the same:** Must return when bloom is switched on, and when drawing to a texture with alpha (baked textures, portraits).
- **How to prove it:** Browser: canvas is created with alpha:false, so the pixels cannot differ. Native: compare a frame, and first check contact, grade and screenshots do not read alpha.
- **Gain:** Draw count only: one of two draws for these materials. Milliseconds not known (none in the recorded frame). GFX-SHADERS counted 278 alpha-only passes: 169 can be skipped, 109 are first passes that write depth and must stay
- **Effort:** S
- **Risk:** Low in the browser; check render-to-texture.
- **Owner or related work:** GFX-SHADERS patch 04-skip-alpha-only-pass (not built)
- **Where:** tools/multipass.out: 169 materials (a\_alpha\_emis\_full\_bloom, e\_particle\_alpha\_emis\_full\_bloom, h\_color2w\_\*\_bloom, a\_lava\_alpha, starglow and variants); state: write mask 8 (alpha only), no depth write
- **Recommendation:** modernise: skip at draw time.

### <a name="mat-07"></a>MAT-07: Highlight on a see-through surface is a second, additive pass

**Still makes sense: partly** · Limit

- **Why:** Highlights must stay at full strength on glass and gauze (ART). It is a separate draw because one blend mode cannot both fade the colour and add the highlight with a straight alpha output (inferred). Not an instruction limit: sums are 22+20, 13+24, 14+31, 33+30, all under 64 (counted).
- **Original limit:** One blend mode per draw
- **Does the reason still hold:** no: writing colour times alpha plus highlight, blended ONE / INVSRCALPHA, gives the same sum
- **Native x64 today:** Same.
- **Browser today:** Same; WebGL2 lacks dual-source blending by default, so only while bloom is off.
- **If it changed, a player would notice:** Nothing if exact.
- **Modern way:** One pass with premultiplied output.
- **Must stay the same:** First pass drops pixels with alpha 0, the highlight pass does not: the merged pass must keep them. Most highlight passes use black fog; h\_alpha\_specmap\_bump, h\_alpha\_specmap\_bump\_aniso, h\_alpha\_specmap\_cbmp and h\_alpha\_color2\_specmap\_cbmp use scene fog, so fog colour is added twice today; keep it. If bloom returns, both alpha values are needed (dual-source blending).
- **How to prove it:** Pixel comparison, plus or minus one step.
- **Gain:** Not known. 274 of 27,627 materials; none counted in the recorded frame.
- **Effort:** M
- **Risk:** Medium: 12 shader families to rewrite
- **Where:** tools/multipass.out: 274 materials (a\_alpha\_envmask\_spec 60, a\_alpha\_specmap 54, a\_alpha\_envmask\_specmap 40, h\_alpha\_specmap\_aniso 32 and eight more)
- **Recommendation:** modernise late: correct but small.

### <a name="mat-08"></a>MAT-08: Fog colour added twice on four bumpy see-through effects

**Still makes sense: partly** · Unknown · [Question 18](README.md#decisions-for-akilleez)

- **Why:** Reason unknown. The sibling effects use black fog on the additive pass (counted). It may be an authoring slip. Design notes or an art lead would settle it.
- **Does the reason still hold:** unknown
- **Native x64 today:** Shows in stock too.
- **Browser today:** Copied exactly.
- **If it changed, a player would notice:** Those surfaces look slightly too bright in fog.
- **Modern way:** Black fog, as the siblings.
- **Must stay the same:** Current look.
- **Effort:** S
- **Risk:** Visible: less haze on those surfaces far away
- **Where:** h\_alpha\_specmap\_bump, h\_alpha\_specmap\_bump\_aniso, h\_alpha\_specmap\_cbmp, h\_alpha\_color2\_specmap\_cbmp, second pass fog = normal
- **Recommendation:** ask Akilleez; default keep.

### <a name="mat-09"></a>MAT-09: Highlight also drawn over cut-out holes

**Still makes sense: partly** · Unknown · [Question 18](README.md#decisions-for-akilleez)

- **Why:** Reason unknown: either an oversight or a cheap glassy film. Depth compare is less-or-equal, so the highlight shows wherever nothing nearer was drawn (inferred from state).
- **Does the reason still hold:** unknown
- **Native x64 today:** As stock.
- **Browser today:** As stock.
- **If it changed, a player would notice:** Shine would vanish from the holes.
- **Modern way:** Clip in both, or one opaque pass.
- **Must stay the same:** Current look.
- **Effort:** S
- **Risk:** Visible
- **Where:** effect a\_punchout\_specmap (16 materials): pass 1 clips at alpha 0.5, pass 2 adds highlight without clipping
- **Recommendation:** ask Akilleez; default keep.

### <a name="mat-10"></a>MAT-10: Depth drawn first on membranes and holograms

**Still makes sense: yes** · Art

- **Why:** Pass 0 writes only depth so that only the nearest skin of a see-through body is coloured (inferred from the state: colour writes off, depth on).
- **Original limit:** Not a limit: needs two draws on any card
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Inner organs and back faces would show through.
- **Modern way:** None that keeps triangle order independent.
- **Must stay the same:** Both passes and their order.
- **Effort:** S
- **Where:** tools/multipass.out: h\_membrane\_color2\_cbmp\_bloom 87, h\_membrane\_color2 and ui\_membrane\_color2 46, 2d\_distort 14, membrane\_hologram 6 and six more
- **Recommendation:** keep.

### <a name="mat-11"></a>MAT-11: Heat shimmer is a pass that copies the screen

**Still makes sense: yes** · Experience · [Question 13](README.md#decisions-for-akilleez)

- **Why:** The effect bends what is behind it, so it needs a copy of the picture (inferred). The 200-pixel and 100-metre cut-offs limit cost (inferred).
- **Original limit:** Fill rate; needs shader 2.0 and 100 MB video memory (SetupClientGraphics.cpp)
- **Does the reason still hold:** yes for the copy; the two cut-offs no longer matter much
- **Native x64 today:** Off in shipped HD: it needs post effects, which are disabled (enable=0).
- **Browser today:** Off too.
- **If it changed, a player would notice:** Shimmer over fires and engines is absent today.
- **Modern way:** Lift the cut-offs.
- **Must stay the same:** Shimmer look, per-object order.
- **Gain:** none (quality only)
- **Effort:** S
- **Risk:** Low
- **Where:** 13 heat passes; clientGraphics/src/shared/ShaderPrimitiveSorter.cpp:637-760 (copy, draw heat, composite; skipped under 200 pixels area or beyond 100 m)
- **Recommendation:** ask Akilleez whether heat shimmer should be on.

### <a name="mat-12"></a>MAT-12: Blaster bolts and star glow use two passes

**Still makes sense: yes** · Art

- **Why:** Core and glow use different textures and different blending (counted in tools/multipass.out).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Bolts lose core or glow.
- **Modern way:** None worth doing.
- **Must stay the same:** Both layers.
- **Effort:** S
- **Where:** e\_particle\_blasterbolt, starglow
- **Recommendation:** keep.

### <a name="mat-13"></a>MAT-13: Old test and unused multi-pass effects

**Still makes sense: no** · Unknown

- **Why:** Reason unknown; the names suggest test content (inferred).
- **Does the reason still hold:** no
- **Native x64 today:** Harmless.
- **Browser today:** Harmless.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Leave in the archives; nothing loads them in the recorded scenes.
- **Must stay the same:** Archive bytes.
- **Effort:** S
- **Where:** wter\_3pass\_test, membrane.sht (no capabilities listed), some lava effects naming missing programs
- **Recommendation:** keep.

## Shader programs

### <a name="mat-14"></a>MAT-14: Largest single-pass materials sit against the shader 2.0 limits

**Still makes sense: partly** · Limit

- **Why:** Counted. What was left out to fit is not recorded, so any loss is unknown.
- **Original limit:** 64 instructions, 10 interpolators
- **Does the reason still hold:** no
- **Native x64 today:** Limit lifted by HD programs.
- **Browser today:** Limit gone.
- **Modern way:** HD already replaces inspected stock programs with ps\_2\_a/2\_b versions.
- **Must stay the same:** Authored formula and textures.
- **Gain:** quality, not speed
- **Effort:** M
- **Risk:** Look
- **Owner or related work:** HD shader work
- **Where:** tools/census.out: h\_color2w\_envmask\_specmap\_cbmp 56 of 64 instructions and 10 of 10 interpolators; h\_color2w\_specmap\_cbmp\_aniso 53
- **Recommendation:** keep stock text as reference.

### <a name="mat-15"></a>MAT-15: 4,220 passes still use shader 1.1 programs

**Still makes sense: partly** · Limit

- **Why:** The effect file offers no 2.0 version, or lists the 1.1 one for 2.0 as well (counted). Several sit at the 8-instruction or 4-texture limit (a\_emismap\_bump\_ps11, a\_specmap\_bump\_emismap, lerpmask\_\*, a\_2blend\_dirt).
- **Original limit:** ps\_1\_1: 8 arithmetic, 4 textures
- **Does the reason still hold:** partly
- **Native x64 today:** Runs fine.
- **Browser today:** Translated to GLSL with clamping.
- **If it changed, a player would notice:** Small particles, UI and decals keep their look.
- **Modern way:** Rewriting them as 2.0 or later gives no speed; it could add per-pixel light.
- **Must stay the same:** Clamping of registers to -1..1 is part of the look.
- **Gain:** none for speed
- **Effort:** L
- **Risk:** Visible if improved
- **Owner or related work:** PERF-SHADERS patch 02 (clamping)
- **Where:** tools/census.out: 23,999 ps\_2\_0, 4,220 ps\_1\_1, 27 ps\_1\_4 passes chosen at capability 2.0
- **Recommendation:** keep.

### <a name="mat-16"></a>MAT-16: Two dye colours and glow share two tint registers

**Still makes sense: partly** · Limit

- **Why:** Only two texture-factor constants exist (counted). Why two is not stated.
- **Original limit:** Eight fixed pixel constants before user constants
- **Does the reason still hold:** no
- **Native x64 today:** Free registers exist (32).
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** A third constant.
- **Must stay the same:** Tint values.
- **Gain:** Enables the bloom merge above
- **Effort:** S
- **Risk:** Touches native and browser ABI
- **Where:** Direct3d9/src/win32/Direct3d9\_PixelShaderConstantRegisters.h (c5, c6)
- **Recommendation:** keep unless bloom returns.

### <a name="mat-17"></a>MAT-17: Several values packed into the fourth slot of colour constants

**Still makes sense: no** · Limit

- **Why:** Comment: "add the alpha fade and bloom constants to their new packed locations" (stated that they are packed; that it was to save registers is inferred).
- **Original limit:** Few constant registers in ps\_1\_1/2\_0
- **Does the reason still hold:** no
- **Native x64 today:** Leave.
- **Browser today:** Leave.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Separate constants, or a uniform block.
- **Must stay the same:** Values.
- **How to prove it:** Pixel comparison
- **Gain:** No measurable gain expected on its own.
- **Effort:** M
- **Risk:** Every shader reads this layout
- **Where:** pixel\_program/include/pixel\_shader\_constants.inc; Direct3d9/src/win32/Direct3d9\_LightManager.cpp:700-745
- **Recommendation:** keep: cost of change exceeds benefit.

### <a name="mat-18"></a>MAT-18: Normal maps stored with X in alpha and Y in green

**Still makes sense: yes** · Limit

- **Why:** DXT5 gives alpha its own block, so normals survive compression (inferred from the layout).
- **Original limit:** No two-channel compressed format in that hardware class
- **Does the reason still hold:** partly: BC5 is better, but the files are DXT5
- **Native x64 today:** Keep.
- **Browser today:** Keep (S3TC).
- **If it changed, a player would notice:** Nothing.
- **Modern way:** None without re-encoding art.
- **Must stay the same:** Files as shipped.
- **Effort:** L
- **Risk:** Would touch original art
- **Where:** shared\_program/functions.inc tex2DDxt5CompressedNormal; Z = sqrt(1-x\*x-y\*y)
- **Recommendation:** keep.

### <a name="mat-19"></a>MAT-19: Curved guess instead of a square root in shader 1.4 normals

**Still makes sense: no** · Limit

- **Why:** Comment: "no sqrt( ) available, so we must approximate it" (stated).
- **Original limit:** ps\_1\_4 has no square root
- **Does the reason still hold:** no
- **Native x64 today:** 27 passes only (counted).
- **Browser today:** Same.
- **If it changed, a player would notice:** Slightly different bump on very few items.
- **Modern way:** Exact root.
- **Must stay the same:** Look of the 27 passes using 1.4.
- **How to prove it:** Pixel comparison
- **Effort:** S
- **Risk:** Tiny visible change
- **Where:** shared\_program/functions.inc tex2DDxt5CompressedNormal\_ps\_14
- **Recommendation:** keep.

### <a name="mat-20"></a>MAT-20: Vertex programs compiled from text at run time for each texture-coordinate layout

**Still makes sense: partly** · Limit

- **Why:** Each set index 0-7 takes 3 bits; eight sets need 24 bits (stated). Art files may put the same map on different coordinate sets (inferred).
- **Original limit:** Eight texture coordinate sets
- **Does the reason still hold:** partly
- **Native x64 today:** Fixed by the bytecode cache.
- **Browser today:** Not needed.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** The browser remaps attributes instead and needs one program.
- **Must stay the same:** Coordinate mapping.
- **Gain:** Native has a shader cache already.
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** PERF-SHADERS
- **Where:** Direct3d9/src/win32/Direct3d9\_VertexShaderData.cpp:640-775; key Direct3d9/src/win32/Direct3d9\_StaticShaderData.cpp:1495
- **Recommendation:** keep.

### <a name="mat-21"></a>MAT-21: HD programs matched by file name, length and fingerprint

**Still makes sense: yes** · Port

- **Why:** Comment: only replace the inspected programs (stated).
- **Does the reason still hold:** yes: stops a wrong replacement on edited art
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Precompute the match once per program.
- **Must stay the same:** Exactly the same matches.
- **How to prove it:** List of matches before and after
- **Gain:** Not measured; happens at creation, not per draw.
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** HD shader work
- **Where:** Direct3d9/src/win32/Direct3d9\_PixelShaderProgramData.cpp:237-288
- **Recommendation:** keep.

### <a name="mat-22"></a>MAT-22: HD filter estimates detail from a wider sample

**Still makes sense: partly** · Limit · [Question 17](README.md#decisions-for-akilleez)

- **Why:** Comment: ps\_2\_b does not guarantee explicit derivatives, so lost detail is estimated from a one-mip wider sample (stated).
- **Original limit:** ps\_2\_b: no guaranteed dFdx
- **Does the reason still hold:** no in the browser, partly native
- **Native x64 today:** Holds for ps\_2\_b.
- **Browser today:** Could use derivatives, but would then differ from native.
- **If it changed, a player would notice:** Slightly steadier fine detail.
- **Modern way:** Real derivatives.
- **Must stay the same:** Today's HD look.
- **Effort:** S
- **Risk:** Visible
- **Owner or related work:** HD shader work
- **Where:** Direct3d9/src/win32/Direct3d9\_PixelShaderProgramData.cpp:751
- **Recommendation:** ask Akilleez; default keep.

### <a name="mat-23"></a>MAT-23: HD program retry chain: sheet highlight, then canopy, then plain

**Still makes sense: yes** · Port

- **Why:** Falls back when a large program fails to compile (inferred). Browser comment: "Native retry order. No new fallbacks" (stated).
- **Original limit:** Program size limits on ps\_2\_b
- **Does the reason still hold:** partly
- **Native x64 today:** Keep.
- **Browser today:** A failed compile should be logged.
- **If it changed, a player would notice:** Plainer foliage on failure.
- **Modern way:** Report a fallback instead of hiding it.
- **Must stay the same:** Order.
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** GFX-RENDER
- **Where:** Direct3d9/src/win32/Direct3d9\_PixelShaderProgramData.cpp:1403-1425; set6 program/SwgProgram.cpp swg\_material\_link
- **Recommendation:** keep.

## Capability checks

### <a name="mat-24"></a>MAT-24: First matching version of an effect wins, not the best

**Still makes sense: partly** · Limit

- **Why:** Effect files list versions in order and the loader stops at the first valid one (stated by code). Capability must match exactly.
- **Original limit:** Cards from fixed function to 2.0
- **Does the reason still hold:** partly
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Other materials would appear.
- **Modern way:** None needed: one capability is left.
- **Must stay the same:** Which version is chosen.
- **Effort:** S
- **Risk:** Would change materials
- **Owner or related work:** GFX-047
- **Where:** clientGraphics/src/shared/ShaderEffect.cpp:105-175; ShaderImplementation.cpp:604-745
- **Recommendation:** keep.

### <a name="mat-25"></a>MAT-25: Shader level capped at 2.0 even on shader 3 cards

**Still makes sense: partly** · Limit

- **Why:** Effect files know nothing above 2.0 (counted: levels 2.0, 1.4, 1.1, 0.3, 0.2, 0.0).
- **Original limit:** Art made for 2.0
- **Does the reason still hold:** yes for stock art
- **Native x64 today:** Keep the cap.
- **Browser today:** Keep the cap.
- **If it changed, a player would notice:** Missing materials if raised.
- **Modern way:** A separate query for real hardware features.
- **Must stay the same:** Effect choice.
- **Gain:** see next row
- **Effort:** S
- **Risk:** Raising it selects no version at all
- **Where:** Direct3d9/src/win32/Direct3d9.cpp:2503-2585; clientGraphics/src/shared/ShaderCapability.h
- **Recommendation:** keep.

### <a name="mat-26"></a>MAT-26: HDR and shader 3 post effects can never switch on

**Still makes sense: no** · Port

- **Why:** The check asks for capability 3.0 or more, but the value is capped at 2.0 (counted), so the branch is dead.
- **Does the reason still hold:** no
- **Native x64 today:** Dead code.
- **Browser today:** Dead code.
- **If it changed, a player would notice:** Nothing today.
- **Modern way:** Ask for the card feature, or remove the branch.
- **Must stay the same:** Shipped picture (post effects off).
- **Effort:** S
- **Risk:** Would alter the picture if post effects were on
- **Owner or related work:** GFX-009, HDNG-03 to 12
- **Where:** clientGraphics/src/shared/PostProcessingEffectsManager.cpp:345-365
- **Recommendation:** ask Akilleez only if HDR post effects are wanted.

### <a name="mat-27"></a>MAT-27: Old card and driver workarounds

**Still makes sense: no** · Limit

- **Why:** Each has a comment naming the card or driver (stated).
- **Original limit:** Named 2002-2003 cards and drivers
- **Does the reason still hold:** no
- **Native x64 today:** Harmless.
- **Browser today:** Backend does not contain them, except the shared cube-map check.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Delete in the browser build.
- **Must stay the same:** Fog mode result.
- **How to prove it:** Same picture
- **Gain:** Nothing measurable.
- **Effort:** S
- **Risk:** Low
- **Where:** Direct3d9/src/win32/Direct3d9.cpp:2540-2580 (Catalyst 3.2/3.4, GeForce FX list); :6512,6535 (fog bug); DynamicVertexBufferData.cpp:219; clientGraphics/src/shared/Texture.cpp (Radeon 8500 cube maps)
- **Recommendation:** keep native as reference; no work.

### <a name="mat-28"></a>MAT-28: Bumps, post effects and heat switched off below 260 MB memory or 40/100 MB video memory

**Still makes sense: no** · Limit

- **Why:** Written as numbers in the code: 260 MB process limit, 40 MB and 100 MB video memory (counted).
- **Original limit:** Small cards and small PCs
- **Does the reason still hold:** no
- **Native x64 today:** Passes.
- **Browser today:** Passes: the backend reports 256 MB (set6 draw/Api.inc:1-2,30), a made-up number.
- **If it changed, a player would notice:** Flat surfaces.
- **Modern way:** Always on.
- **Must stay the same:** Full-detail art.
- **How to prove it:** Check the log line "Disabling DOT3" never appears in the browser
- **Gain:** none; guards quality
- **Effort:** S
- **Risk:** If the reported number is ever lowered under 100 or 40, effects vanish without a message
- **Owner or related work:** GFX-RENDER
- **Where:** clientGraphics/src/win32/SetupClientGraphics.cpp:87-106
- **Recommendation:** modernise: make the browser fail loudly instead.

### <a name="mat-29"></a>MAT-29: Shadow volumes switched off for good below 375 MB

**Still makes sense: no** · Limit

- **Why:** Code constant (counted); reason inferred: shadow data memory.
- **Original limit:** 375 MB process limit
- **Does the reason still hold:** no
- **Native x64 today:** Passes on 64-bit.
- **Browser today:** Passes if the memory limit is reported above 375.
- **If it changed, a player would notice:** No volume shadows.
- **Modern way:** Remove the limit.
- **Effort:** S
- **Risk:** Low
- **Where:** clientObject/src/shared/appearance/ShadowVolume.cpp:816
- **Recommendation:** modernise with the row above.

### <a name="mat-30"></a>MAT-30: Texture format fallback table

**Still makes sense: partly** · Limit

- **Why:** Each source format lists what to try next (stated by code).
- **Original limit:** Cards without DXT or 32-bit formats
- **Does the reason still hold:** partly: 24-bit textures still need it
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Wrong colour depth on faces.
- **Modern way:** Keep.
- **Must stay the same:** 8-bit rounding of baked textures.
- **Effort:** S
- **Risk:** PERF-SHADERS found that baked faces depend on it
- **Owner or related work:** PERF-SHADERS patch 03
- **Where:** clientGraphics/src/shared/Texture.cpp:58-125 (up to 6 conversions)
- **Recommendation:** keep.

## Draw order

### <a name="mat-31"></a>MAT-31: Thirteen fixed drawing phases

**Still makes sense: yes** · Art

- **Why:** Sky, celestial, ground, solid, blobs, pre-alpha, alpha, below water, water, above water, post-alpha, shadow, last. Comments name each (stated).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Wrong layering of water and glass.
- **Modern way:** Keep.
- **Must stay the same:** Order between phases.
- **Effort:** S
- **Where:** clientGraphics/src/win32/SetupClientGraphics.cpp:158-217
- **Recommendation:** keep.

### <a name="mat-32"></a>MAT-32: Solid objects sorted by program, material, buffer and texture

**Still makes sense: partly** · Limit

- **Why:** Fewer state changes (inferred from the sort keys). Depth is not used.
- **Original limit:** Costly state changes
- **Does the reason still hold:** partly: state changes still cost in the browser (4,070 program switches in one recorded frame), but the pixels now run very large HD programs
- **Native x64 today:** Little gain.
- **Browser today:** Little gain.
- **If it changed, a player would notice:** Nothing, except flicker risk on coplanar surfaces.
- **Modern way:** Within equal state, nearest first; or a depth-only pass first.
- **Must stay the same:** Solid pictures do not depend on order when depths differ; equal-depth surfaces do.
- **How to prove it:** Pixel comparison
- **Gain:** Not known. Solid objects cost 0.4-0.5 ms of 32-35 in the replay, so little to win.
- **Effort:** M
- **Risk:** Equal-depth decals may flip
- **Where:** clientGraphics/src/shared/ShaderPrimitiveSorter.cpp:566, 621
- **Recommendation:** keep.

### <a name="mat-33"></a>MAT-33: See-through objects sorted by one point per object

**Still makes sense: partly** · Art

- **Why:** Blending depends on order (inferred).
- **Original limit:** No order-independent blending then
- **Does the reason still hold:** partly
- **Native x64 today:** Fine.
- **Browser today:** Fine.
- **If it changed, a player would notice:** Fixes rare popping of glass and leaves; changes others.
- **Modern way:** Per-pixel order-independent blending.
- **Must stay the same:** Familiar look.
- **Gain:** costs time
- **Effort:** L
- **Risk:** Visible
- **Where:** clientGraphics/src/shared/ShaderPrimitiveSorter.cpp:587, 614 (S\_painters, depth squared)
- **Recommendation:** keep.

### <a name="mat-34"></a>MAT-34: Planted trees and rocks are drawn as "fading" even when fully solid

**Still makes sense: no** · Limit · [Question 16](README.md#decisions-for-akilleez)

- **Why:** setAlpha(true, alpha, true, alpha) is called for every plant every frame, so solid ones move from the solid phase to the blended phase. Why nobody tested for 1.0 is not recorded; simplicity (inferred).
- **Does the reason still hold:** no
- **Native x64 today:** Same problem.
- **Browser today:** Same, and costlier with discard in every program (PERF-GPU patch 01).
- **If it changed, a player would notice:** Nothing on land; rocks in shallow water may show their underwater part, as other objects do.
- **Modern way:** When opacity is exactly 1, use the solid phase as other objects do.
- **Must stay the same:** HD and stock solid programs output alpha = opacity, so at 1.0 the blend equals a plain write (a\_simple\_bump\_ps20 source; 23,994 solid passes carry SRCALPHA/INVSRCALPHA). Exceptions to keep on the old path: objects touching water (phase 6 is re-sorted into below or above water), and pre-alpha decals in front of plants.
- **How to prove it:** Pixel comparison on a flora-heavy Rori view, water edge included.
- **Gain:** Not known. It would remove blending, allow early depth rejection and state sorting. The recorded frame's 770 blended draws are mostly true leaf alpha (664), so this needs its own scene count. First step: count the draws that would move from the fading phase to the solid phase
- **Effort:** S
- **Risk:** Medium at water edges
- **Owner or related work:** No owner. GFX-SHADERS declined: the shared sorter is not its file. Same finding as [GEO-79](world.md#geo-79)
- **Where:** clientTerrain/src/shared/flora/ClientStaticRadialFloraManager.cpp:405; clientGraphics/src/shared/ShaderPrimitiveSorter.cpp:1630-1697; comment in the mirror code: "Static radial objects set the fade flags even at full opacity" (stated)
- **Recommendation:** modernise on land; ask Akilleez about the water edge.

### <a name="mat-35"></a>MAT-35: Leaves and see-through materials never write depth

**Still makes sense: partly** · Art · [Question 17](README.md#decisions-for-akilleez)

- **Why:** Soft edges need blending with what is behind (inferred).
- **Original limit:** No alpha-to-coverage in the engine
- **Does the reason still hold:** partly
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Leaves could look harder; contact shading would start to see them.
- **Modern way:** Coverage-based edges or a depth pass for the solid core.
- **Must stay the same:** Soft leaf edge.
- **Gain:** Leaves are 2.5-3.8 ms of the replay; possible saving not known
- **Effort:** L
- **Risk:** Visible
- **Where:** tools/facts.out: 3,882 of 3,882 blended ALPH passes have depth write off
- **Recommendation:** ask Akilleez; default keep.

### <a name="mat-36"></a>MAT-36: Alpha test drops only fully clear pixels on blended art

**Still makes sense: partly** · Limit

- **Why:** Skips blending work for empty pixels (inferred).
- **Original limit:** Fill rate
- **Does the reason still hold:** partly: with a discard in the shader, early depth is lost
- **Native x64 today:** No change.
- **Browser today:** Candidate.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Blending a zero-alpha pixel changes nothing, so with depth writes off the test can go.
- **Must stay the same:** Only for src-alpha blending with no depth, alpha or stencil write.
- **How to prove it:** Pixel comparison (PERF-GPU did the case with the test off: identical)
- **Gain:** Not known for test-on draws.
- **Effort:** S
- **Risk:** Low; fog and additive cases must be excluded
- **Owner or related work:** PERF-GPU patch 01
- **Where:** tools/facts.out: 1,883 passes test "greater than 0", 807 use a material value
- **Recommendation:** modernise after PERF-GPU 01 lands.

### <a name="mat-37"></a>MAT-37: Objects fade in over one second; detail levels cross-fade

**Still makes sense: yes** · Experience · [Question 12](README.md#decisions-for-akilleez)

- **Why:** Hides popping; the shipped file says "improves graphics" (stated).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep. The shipped user.cfg writes both keys under \[SwgClient\], but the code reads them from section ClientObject (DetailAppearance.cpp:68,84), so that file alone has no effect (counted; a saved options file could still set them).
- **Browser today:** The hd-v29 set has them under \[ClientObject\], so they do work there. The two sets therefore differ.
- **If it changed, a player would notice:** Objects would pop.
- **Modern way:** Keep.
- **Must stay the same:** Timing and curve.
- **Effort:** S
- **Owner or related work:** GEO
- **Where:** clientObject/src/shared/appearance/MeshAppearance.cpp:187-240; DetailAppearance.cpp:780-850; user.cfg fadeInEnabled, crossFadeEnabled
- **Recommendation:** keep the effect; ask Akilleez: switch it on in the native set too?.

### <a name="mat-38"></a>MAT-38: Rendering lists rebuilt and std::sort run per cell and phase

**Still makes sense: partly** · Limit

- **Why:** Cells (rooms) carry their own lights, fog and environment map (stated by code).
- **Does the reason still hold:** yes for the split
- **Native x64 today:** Fine.
- **Browser today:** Possible.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Reuse unchanged lists.
- **Must stay the same:** Per-room light and fog.
- **How to prove it:** Call counts
- **Gain:** Not known; CPU cost is PERF-LOOP territory.
- **Effort:** M
- **Risk:** Medium
- **Owner or related work:** PERF-LOOP
- **Where:** clientGraphics/src/shared/ShaderPrimitiveSorter.cpp:1199-1240, 1721-1840
- **Recommendation:** keep; see PERF-LOOP.

### <a name="mat-39"></a>MAT-39: Hardware instancing exists but never runs in the browser

**Still makes sense: partly** · Port

- **Why:** Added later as an option (enableHardwareInstancing=false in nextgen.cfg, counted).
- **Original limit:** Needs vs\_3\_0 and two streams
- **Does the reason still hold:** partly
- **Native x64 today:** Off by choice.
- **Browser today:** Not available.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Browser instancing for identical plants and props.
- **Must stay the same:** Per-object light set must match (already tested in the code).
- **How to prove it:** Pixel comparison
- **Gain:** 402 solid foliage draws in one frame share one program; how many share a mesh is not known.
- **Effort:** M
- **Risk:** Medium
- **Owner or related work:** GFX-028
- **Where:** clientGraphics/src/shared/ShaderPrimitiveSorter.cpp:985-1080; browser drawIndexedInstanced is null
- **Recommendation:** modernise: count identical runs first.

### <a name="mat-40"></a>MAT-40: River mirror draws a chosen list of plant materials only

**Still makes sense: partly** · Port

- **Why:** Comments: unknown and blended variants stay out; cull distant additions (stated).
- **Original limit:** Mirror cost at 960 pixels
- **Does the reason still hold:** partly
- **Native x64 today:** Keep.
- **Browser today:** Browser uses set6 river code.
- **If it changed, a player would notice:** More plants in the reflection.
- **Modern way:** Admit by material properties instead of names.
- **Must stay the same:** Current reflection.
- **Effort:** S
- **Risk:** Visible in water
- **Owner or related work:** HD water work
- **Where:** clientGraphics/src/shared/ShaderPrimitiveSorter.cpp:860-950 (56 names, 96 m, 192 objects)
- **Recommendation:** keep.

## Lights

### <a name="mat-41"></a>MAT-41: At most 1 main + 2 other directional and 5 point lights per object

**Still makes sense: partly** · Limit · [Question 15](README.md#decisions-for-akilleez)

- **Why:** Slots map to fixed vertex constants c16-c43 (counted: 28 registers).
- **Original limit:** vs\_1\_1/2\_0: 96 to 256 constants; cost per vertex
- **Does the reason still hold:** no
- **Native x64 today:** Reason gone.
- **Browser today:** Reason gone.
- **If it changed, a player would notice:** Busy cantinas get more even light; light popping when objects move stops.
- **Modern way:** More lights per object, or per-pixel lights.
- **Must stay the same:** Which lights win, brightness.
- **Gain:** costs time
- **Effort:** L
- **Risk:** Visible
- **Owner or related work:** GFX-RENDER
- **Where:** Direct3d9/src/win32/Direct3d9\_LightManager.h (1,2,1,4 slots, plus 4 spot); vertex\_shader\_constants.inc
- **Recommendation:** ask Akilleez; default keep.

### <a name="mat-42"></a>MAT-42: Up to 32 lights per room; extra lights are ignored

**Still makes sense: partly** · Limit · [Question 15](README.md#decisions-for-akilleez)

- **Why:** A 32-bit light mask (counted).
- **Original limit:** 32 bits
- **Does the reason still hold:** partly
- **Native x64 today:** Unknown whether any room exceeds it.
- **Browser today:** Same.
- **If it changed, a player would notice:** A missing light in a very busy room.
- **Modern way:** 64-bit mask.
- **Must stay the same:** Room lighting where under 32.
- **How to prove it:** Log overflow per room
- **Effort:** S
- **Risk:** Low; may brighten crowded rooms
- **Where:** clientGraphics/src/shared/ShaderPrimitiveSorter.h:35; .cpp:1468
- **Recommendation:** ask Akilleez after a count.

### <a name="mat-43"></a>MAT-43: Only the main light is per pixel; the rest is per vertex

**Still makes sense: partly** · Limit · [Question 17](README.md#decisions-for-akilleez)

- **Why:** Vertex programs add 2 directional and 5 point lights per vertex; the pixel program adds one bumped light (counted).
- **Original limit:** ps\_2\_0 budget: 56 of 64 used by the largest
- **Does the reason still hold:** no
- **Native x64 today:** Reason gone.
- **Browser today:** Reason gone.
- **If it changed, a player would notice:** Sharper, bumpier lamp light.
- **Modern way:** All lights per pixel.
- **Must stay the same:** Authored softness.
- **Gain:** costs time
- **Effort:** L
- **Risk:** Clearly visible
- **Owner or related work:** HD shader work
- **Where:** vertex\_program/include/functions.inc calculateDiffuseLighting
- **Recommendation:** ask Akilleez; default keep.

### <a name="mat-44"></a>MAT-44: Highlights only from one directional and one point light

**Still makes sense: partly** · Limit · [Question 17](README.md#decisions-for-akilleez)

- **Why:** Same slot limits (counted).
- **Original limit:** as above
- **Does the reason still hold:** no
- **Native x64 today:** Reason gone.
- **Browser today:** Reason gone.
- **If it changed, a player would notice:** More glints indoors.
- **Modern way:** More.
- **Must stay the same:** Look.
- **Gain:** costs time
- **Effort:** M
- **Risk:** Visible
- **Where:** Direct3d9/src/win32/Direct3d9\_LightManager.h; functions.inc calculateDiffuseSpecularLighting
- **Recommendation:** ask Akilleez; default keep.

### <a name="mat-45"></a>MAT-45: Point lights ranked by strength at the object centre, then distance

**Still makes sense: partly** · Experience

- **Why:** HD code chooses by contribution (stated in comments: attenuation/distance weighted).
- **Original limit:** Five slots
- **Does the reason still hold:** yes while slots are limited
- **Native x64 today:** Keep.
- **Browser today:** Copied.
- **If it changed, a player would notice:** Different lamps win.
- **Modern way:** Keep.
- **Must stay the same:** Same ranking native and browser.
- **How to prove it:** Unit test on the ranking
- **Effort:** S
- **Owner or related work:** GFX-RENDER
- **Where:** Direct3d9/src/win32/Direct3d9\_LightManager.cpp:107-160, 560-640; browser Lights.inc prioritize()
- **Recommendation:** keep.

### <a name="mat-46"></a>MAT-46: Sky-to-ground three-colour light on the main light

**Still makes sense: yes** · Art

- **Why:** Front, side and back colours give the planet mood (inferred from the formula).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Flat shaded sides.
- **Modern way:** Keep.
- **Must stay the same:** Formula.
- **Effort:** S
- **Where:** functions.inc calculateDiffuseParallelHemisphericLight; c60-c63
- **Recommendation:** keep.

### <a name="mat-47"></a>MAT-47: Rooms with baked vertex light use a separate light list

**Still makes sense: yes** · Art

- **Why:** Prevents lighting twice (inferred).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Rooms too bright.
- **Modern way:** Keep.
- **Must stay the same:** Flags on lights.
- **Effort:** S
- **Where:** clientGraphics/src/shared/ShaderPrimitiveSorter.cpp:1571-1580
- **Recommendation:** keep.

### <a name="mat-48"></a>MAT-48: Light choice and upload redone for every object draw

**Still makes sense: partly** · Limit

- **Why:** Native then uploads everything only when the choice changed, else four constants (counted). The browser rebuilds all 32 light registers per draw (counted).
- **Original limit:** CPU and constant traffic
- **Does the reason still hold:** partly
- **Native x64 today:** Fine.
- **Browser today:** Extra work.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Skip when light list, object centre and camera are unchanged (repeat passes).
- **Must stay the same:** Values.
- **How to prove it:** Compare constants per draw
- **Gain:** Not measured alone; 12,143 uniform4fv calls in one frame.
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** PERF-LOOP / PERF-04
- **Where:** Direct3d9/src/win32/Direct3d9\_LightManager.cpp:480-690 (dirty on each transform); browser Lights.inc lightData()
- **Recommendation:** modernise in the browser.

### <a name="mat-49"></a>MAT-49: Lamps in one room are copied into every visible room

**Still makes sense: partly** · Limit

- **Why:** Light lists are per room, so a light crossing a doorway needs copies (inferred).
- **Original limit:** Per-cell light lists
- **Does the reason still hold:** yes by design
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Light cut off at doorways.
- **Modern way:** Keep.
- **Must stay the same:** Doorway light.
- **Gain:** small
- **Effort:** S
- **Risk:** Low
- **Where:** clientGraphics/src/shared/Light.cpp:200-265 (ghost lights)
- **Recommendation:** keep.

### <a name="mat-50"></a>MAT-50: Spot lights are dropped in the browser

**Still makes sense: partly** · Port

- **Why:** Native feeds spots only to the next-generation pixel lights, not to the stock 28-register block (counted).
- **Does the reason still hold:** partly
- **Native x64 today:** Spots have no effect on stock programs.
- **Browser today:** Same picture, but logged as an error.
- **If it changed, a player would notice:** Nothing known.
- **Modern way:** Ignore quietly, as stock programs do, or add them with the pixel lights.
- **Must stay the same:** Shipped look.
- **How to prove it:** Search data for spot lights
- **Effort:** S
- **Risk:** Low: an error is recorded if one ever appears
- **Owner or related work:** GFX-RENDER
- **Where:** set6 draw/Lights.inc:49 (fail, then continue); native Direct3d9/src/win32/Direct3d9\_LightManager.h SpotCount 4
- **Recommendation:** keep; confirm no data uses them.

### <a name="mat-51"></a>MAT-51: Light scaling by brightness range

**Still makes sense: yes** · Art

- **Why:** Materials choose scaled or unscaled light (stated by code). Origin of the scale not traced.
- **Original limit:** 8-bit colour (inferred)
- **Does the reason still hold:** unknown
- **Native x64 today:** Keep.
- **Browser today:** Copied.
- **If it changed, a player would notice:** Brightness shifts.
- **Modern way:** Keep.
- **Must stay the same:** Scale.
- **Effort:** S
- **Risk:** Visible
- **Where:** clientGraphics/src/shared/ConfigClientGraphics.cpp enableLightScaling=true; Direct3d9/src/win32/Direct3d9\_LightManager.cpp:436
- **Recommendation:** keep.

## Fog

### <a name="mat-52"></a>MAT-52: Fog worked out per vertex

**Still makes sense: partly** · Limit · [Question 17](README.md#decisions-for-akilleez)

- **Why:** Done in the vertex program and passed on (counted). Reason: pixel budget (inferred); the largest pixel programs use 56-62 of 64.
- **Original limit:** ps\_2\_0 budget
- **Does the reason still hold:** no
- **Native x64 today:** HD keeps it on purpose ("VS-managed fog output", stated).
- **Browser today:** Copied.
- **If it changed, a player would notice:** Smoother haze on big hills; today it can swim as detail levels change.
- **Modern way:** Per-pixel fog with the same formula.
- **Must stay the same:** Formula, density, colour, black fog on added passes.
- **How to prove it:** Measure the difference on large ground squares first
- **Gain:** costs a little time
- **Effort:** M
- **Risk:** Visible on long triangles
- **Owner or related work:** GEO, HD shader work
- **Where:** functions.inc calculateFog: 1/exp(distance squared \* density squared)
- **Recommendation:** ask Akilleez.

### <a name="mat-53"></a>MAT-53: Black fog on additive passes

**Still makes sense: yes** · Art

- **Why:** Adding fog colour twice would glow (inferred).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Glowing haze around lights.
- **Modern way:** Keep.
- **Must stay the same:** Mode per pass.
- **Effort:** S
- **Where:** tools/census.out: 809 of 28,250 passes
- **Recommendation:** keep.

## Shadows

### <a name="mat-54"></a>MAT-54: Character and building shadows are volume shadows; blobs are the cheap form

**Still makes sense: partly** · Limit · [Question 12](README.md#decisions-for-akilleez)

- **Why:** Options are none, simple (blob) and volumetric (stated by code). They need a stencil buffer, not shadow maps (inferred reason).
- **Original limit:** No shadow-map support to rely on
- **Does the reason still hold:** partly
- **Native x64 today:** Off in the shipped HD file: skeletalShadows=0, meshShadows=0. HD contact and caster shading stand in.
- **Browser today:** The browser app set hd-v29 lists meshShadows=1 and skeletalShadows=2 instead: the two sets differ.
- **If it changed, a player would notice:** Players see no classic shadows in shipped HD.
- **Modern way:** Shadow maps (code exists but is off: shadowMode=classic).
- **Must stay the same:** Hard edge and dark level of the volume look.
- **Effort:** L
- **Risk:** Visible
- **Owner or related work:** HDNG shadow rows
- **Where:** clientObject/src/shared/core/ShadowManager.cpp:26-70; ShadowBlobManager.cpp
- **Recommendation:** ask Akilleez which set is the reference.

### <a name="mat-55"></a>MAT-55: Shadow volumes are built on the processor each time a model moves

**Still makes sense: partly** · Limit

- **Why:** Skinned vertices live on the processor (inferred). For animated models the shape is rebuilt every frame (stated by comment "always if animating").
- **Original limit:** vs\_2\_0 without geometry stages
- **Does the reason still hold:** partly
- **Native x64 today:** Matters only if shadows are switched on.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Build edges once per mesh; extrude in the vertex program.
- **Must stay the same:** Silhouette.
- **How to prove it:** Pixel comparison of the stencil result
- **Gain:** Not known; off in shipped HD.
- **Effort:** M
- **Risk:** Medium
- **Where:** clientObject/src/shared/appearance/ShadowVolume.cpp:1077-1110 (edge search is a linear scan), 1424, 1705-1900
- **Recommendation:** modernise only if volume shadows return.

### <a name="mat-56"></a>MAT-56: Volume pushed out 256 m; shadow distance 128-512 m, blobs 32-256 m

**Still makes sense: partly** · Limit

- **Why:** Constants without a stated reason; the slider suggests cost (inferred).
- **Original limit:** Fill rate
- **Does the reason still hold:** partly
- **Native x64 today:** Inactive.
- **Browser today:** Inactive.
- **If it changed, a player would notice:** Shadows further away.
- **Modern way:** Longer distances.
- **Must stay the same:** Distances: never lower.
- **Gain:** costs time
- **Effort:** S
- **Risk:** Visible
- **Where:** clientObject/src/shared/appearance/ShadowVolume.cpp:92; ShadowManager.cpp:34-40
- **Recommendation:** keep.

### <a name="mat-57"></a>MAT-57: No shadow for things under 1/80 of the screen width or in thick fog

**Still makes sense: partly** · Limit · [Question 12](README.md#decisions-for-akilleez)

- **Why:** 10 pixels on an 800-pixel screen (counted from the constant).
- **Original limit:** 800x600 screens
- **Does the reason still hold:** partly: it scales with width, so 48 pixels at 4K
- **Native x64 today:** Inactive.
- **Browser today:** Inactive.
- **If it changed, a player would notice:** Small shadows would appear.
- **Modern way:** Use a fixed 10 pixels.
- **Must stay the same:** Not lower.
- **Gain:** costs time
- **Effort:** S
- **Risk:** Visible
- **Where:** ShadowManager.cpp:73-100 (10/800 of width; fog visibility under 20%)
- **Recommendation:** ask Akilleez if shadows return.

### <a name="mat-58"></a>MAT-58: Buildings and shadow receivers darken by one full-screen square

**Still makes sense: yes** · Limit

- **Why:** The stencil marks shadow; one blend darkens it by up to 0.70, scaled by time of day (counted).
- **Original limit:** One screen darkening per frame
- **Does the reason still hold:** partly: overlaps cannot differ, sunlit colour is just multiplied
- **Native x64 today:** Inactive.
- **Browser today:** Inactive.
- **If it changed, a player would notice:** Softer, light-aware shadow.
- **Modern way:** Per-light shadow in the material.
- **Must stay the same:** Level of darkness.
- **Effort:** M
- **Risk:** Visible
- **Where:** clientObject/src/shared/appearance/ShadowVolume.cpp:990-1048
- **Recommendation:** keep.

### <a name="mat-59"></a>MAT-59: Two-sided stencil if the card has it, else two draws

**Still makes sense: yes** · Limit

- **Why:** Capability check (stated by code).
- **Original limit:** Older cards need two draws
- **Does the reason still hold:** yes; WebGL2 always has separate stencil faces
- **Native x64 today:** Uses the fast path.
- **Browser today:** Available.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Keep first path only.
- **Must stay the same:** Result.
- **Effort:** S
- **Where:** clientObject/src/shared/appearance/ShadowVolume.cpp:822-836
- **Recommendation:** keep.

### <a name="mat-60"></a>MAT-60: Objects drop their volume shadow while fading

**Still makes sense: partly** · Experience · [Question 12](README.md#decisions-for-akilleez)

- **Why:** Reason unknown; a half-faded object with a full shadow would look wrong (inferred).
- **Does the reason still hold:** yes
- **Native x64 today:** Explains missing tree shadows.
- **Browser today:** Same.
- **If it changed, a player would notice:** Trees would gain volume shadows.
- **Modern way:** Keep.
- **Must stay the same:** Rule. Note: planted trees always carry the fade flag, so they never get one.
- **Effort:** S
- **Risk:** Visible
- **Where:** MeshAppearance.cpp:255-272 (shadow queued only when not fading)
- **Recommendation:** ask Akilleez if volume shadows return.

### <a name="mat-61"></a>MAT-61: HD contact and caster shading from the depth picture

**Still makes sense: yes** · Port

- **Why:** Comment: ambient visibility, ray contact and the caster tile share one pass (stated).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Patch waiting.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Drop one depth copy.
- **Must stay the same:** HD look.
- **How to prove it:** PERF-GPU: identical pixels with one copy removed
- **Gain:** Three depth copies cost 0.2-0.6 ms; one is not needed
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** PERF-GPU patch 02
- **Where:** Direct3d9/src/win32/Gl07ParityPipeline, Direct3d9.cpp:4454-4500; set6 draw/Contact.inc
- **Recommendation:** modernise: merge PERF-GPU patch 02.

### <a name="mat-116"></a>MAT-116: Shadow volumes refused under 375 MB of memory

**Still makes sense: no** · Limit

- **Why:** Counted. Reason inferred: outlines and copies need memory.
- **Original limit:** Memory of the time
- **Does the reason still hold:** no: HD raises the limit
- **Native x64 today:** Passes in HD (inferred from the memory setting).
- **Browser today:** Passes if the browser reports at least 375.
- **If it changed, a player would notice:** Shadows missing with no message.
- **Modern way:** Remove the test.
- **How to prove it:** Read the memory limit at start
- **Effort:** S
- **Risk:** A low memory setting would silently remove shadows
- **Where:** clientObject/src/shared/appearance/ShadowVolume.cpp:816
- **Recommendation:** modernise: drop the test.

### <a name="mat-117"></a>MAT-117: One flat dark layer over all shadowed pixels

**Still makes sense: partly** · Limit

- **Why:** A screen-wide square darkens every marked pixel by the same amount, with a separate value indoors (counted). Lamps inside a shadow are darkened too.
- **Original limit:** No second scene pass with light removed (inferred)
- **Does the reason still hold:** no
- **Native x64 today:** Off in the native HD set.
- **Browser today:** On in hd-v29.
- **If it changed, a player would notice:** Lamp-lit ground in a shadow would stay bright.
- **Modern way:** Remove only the sun part, as the HD contact pass approximates.
- **Must stay the same:** Shadow strength per time of day ([GEO-95](world.md#geo-95)).
- **How to prove it:** Side by side
- **Effort:** L
- **Risk:** Changes the picture
- **Owner or related work:** HD shadow work
- **Where:** clientObject/src/shared/appearance/ShadowVolume.cpp renderShadowAlpha
- **Recommendation:** ask Akilleez; default keep.

### <a name="mat-118"></a>MAT-118: Outline search ignores edges shared by more than two faces

**Still makes sense: partly** · Limit

- **Why:** The outline method needs exactly two faces per edge (inferred from the test).
- **Original limit:** Method
- **Does the reason still hold:** yes for this method
- **Native x64 today:** Holes possible.
- **Browser today:** Holes possible.
- **If it changed, a player would notice:** Rare light streaks in shadows.
- **Modern way:** Shadow maps do not need outlines.
- **Effort:** L
- **Owner or related work:** HD shadow work
- **Where:** clientObject/src/shared/appearance/ShadowVolumeStreamerDetector.cpp
- **Recommendation:** keep.

### <a name="mat-119"></a>MAT-119: Very large shadow outlines lose their first part

**Still makes sense: no** · Unknown

- **Why:** The code means to move to the next buffer, but assigning to a C++ reference copies the next one over the first (counted by reading). The first part is then lost, and adding to the list can leave the reference pointing at freed memory. A slip, not a choice (inferred).
- **Does the reason still hold:** no
- **Native x64 today:** Not reached: volume shadows are off in the native HD set.
- **Browser today:** Possible in hd-v29, only when an outline exceeds one buffer.
- **If it changed, a player would notice:** Missing piece of a large shadow, or a crash.
- **Modern way:** Use a pointer.
- **Must stay the same:** Same shadows below the limit.
- **How to prove it:** Address checker with a very large caster
- **Gain:** A correctness fix, not speed
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** none yet
- **Where:** clientObject/src/shared/appearance/ShadowVolume.cpp:1746, 1844-1847
- **Recommendation:** modernise: small fix; how often it happens was not counted.

### <a name="mat-120"></a>MAT-120: Round shadow blobs drawn before other blended things

**Still makes sense: partly** · Limit

- **Why:** They use the fading phase with a priority, although a phase called blob exists (counted). Reason unknown; the history of the two files would settle it. Cost: [GEO-97](world.md#geo-97).
- **Original limit:** unknown
- **Does the reason still hold:** unknown
- **Native x64 today:** Not used: neither set picks the simple shadows.
- **Browser today:** Not used.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** Blob under feet, above ground.
- **Effort:** S
- **Risk:** Order errors
- **Owner or related work:** GEO
- **Where:** clientObject/src/shared/object/ShadowBlobManager.cpp
- **Recommendation:** keep.

### <a name="mat-121"></a>MAT-121: HD sun shadow map is drawn on the processor

**Still makes sense: no** · Port · [Question 12](README.md#decisions-for-akilleez)

- **Why:** A 48 by 80 m tile of 512 to 4,096 pixels, filled in software each frame, at most 65,536 triangles and 4 to 16 million tests (counted). "CPU depth producer. No GPU state or scene pointers retained" (stated).
- **Original limit:** Added without touching the old Direct3D 9 frame order (inferred)
- **Does the reason still hold:** no
- **Native x64 today:** On at 35 percent.
- **Browser today:** Off: hd-v29 has no sceneContact key and the default is off.
- **If it changed, a player would notice:** Nothing if equal.
- **Modern way:** Draw the tile on the card with the same light view.
- **Must stay the same:** Tile size, light view, softness.
- **How to prove it:** Compare tile depths, then pixels
- **Gain:** Not measured here
- **Effort:** L
- **Risk:** Medium: moving and see-through casters
- **Owner or related work:** HD shadow work, PERF-CPU
- **Where:** clientGame/src/shared/scene/GroundScene.cpp (after ClientWorld::draw); nextgen Gl07RuntimeHooks/DirectionalTile.h:34-66
- **Recommendation:** modernise before turning it on in the browser: the processor is the scarce part there.

### <a name="mat-122"></a>MAT-122: Four savings for that shadow map exist but are off

**Still makes sense: partly** · Port

- **Why:** None is set in either HD set (counted). Reason not stated; probably still on trial (inferred).
- **Does the reason still hold:** unknown
- **Native x64 today:** Off.
- **Browser today:** Off.
- **If it changed, a player would notice:** Range: shadows visible further away.
- **Modern way:** Reuse of projections and dropping empty triangles should not change the picture; range and priority do.
- **Must stay the same:** Tile content.
- **How to prove it:** Compare tiles byte for byte
- **Gain:** Not measured
- **Effort:** S
- **Risk:** Low for two of them
- **Owner or related work:** HD shadow work
- **Where:** GroundScene.cpp: sceneAdaptiveCasterRange, scenePrioritizeCasters, sceneCullEmptyCasterTriangles, sceneReuseCasterProjection, all default false
- **Recommendation:** modernise two after a byte comparison; ask Akilleez about the other two.

### <a name="mat-123"></a>MAT-123: The two HD sets use different shadow systems

**Still makes sense: unknown** · Unknown

- **Why:** Counted. The hd-v29 file calls itself a lab file (stated).
- **Does the reason still hold:** unknown
- **Native x64 today:** Contact shading and a sun map.
- **Browser today:** Hard outline shadows.
- **If it changed, a player would notice:** Different shadows in every scene.
- **Modern way:** One agreed system.
- **How to prove it:** Side by side
- **Effort:** S
- **Risk:** Strongly visible
- **Owner or related work:** World auditor settings table
- **Where:** native: skeletalShadows=0, meshShadows=0, sceneContact=1, caster 35, sun 32; hd-v29: skeletalShadows=2, meshShadows=1, no sceneContact
- **Recommendation:** ask Akilleez.

## Whole frame

### <a name="mat-62"></a>MAT-62: Scene grade is a full-screen pass with a copy of the picture

**Still makes sense: partly** · Port

- **Why:** The browser draws to the canvas and copies it before grading (copyTexSubImage2D, counted).
- **Original limit:** Canvas cannot be sampled
- **Does the reason still hold:** no
- **Native x64 today:** Native already resolves a target.
- **Browser today:** Small win.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Draw the world into a texture, then grade once into the canvas.
- **Must stay the same:** 8-bit colour depth, same rounding.
- **How to prove it:** Pixel comparison
- **Gain:** The copy is 0.05-0.12 ms; the grade itself 1.6-1.8 ms in the slow-clock replay
- **Effort:** M
- **Risk:** Medium: anti-aliasing and readers of the canvas
- **Owner or related work:** GFX-RENDER
- **Where:** set6 draw/Grade.inc; clientGraphics/src/shared/PostProcessingEffectsManager.cpp:553,669
- **Recommendation:** keep for now: the saving is small.

### <a name="mat-63"></a>MAT-63: Brightness, contrast and gamma as a 256-step table

**Still makes sense: partly** · Limit

- **Why:** Native sets the monitor ramp; the browser cannot, so it applies the same table (stated).
- **Original limit:** Monitor gamma ramp
- **Does the reason still hold:** yes in browser
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Merge it into the grade pass.
- **Must stay the same:** Exact table, UI included.
- **How to prove it:** Table comparison
- **Gain:** 0 when set to defaults (stated)
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** GFX-004
- **Where:** Direct3d9.cpp setBrightnessContrastGamma; set6 draw/Gamma.inc
- **Recommendation:** keep.

### <a name="mat-64"></a>MAT-64: Finished frame is read back and painted on a second canvas

**Still makes sense: no** · Port

- **Why:** Comment: the game loop never returns to the browser between frames (stated).
- **Original limit:** Browser threading rule
- **Does the reason still hold:** partly
- **Browser today:** Largest port cost outside the ground.
- **If it changed, a player would notice:** Lower delay between input and picture.
- **Modern way:** Direct presentation from the worker.
- **Must stay the same:** Frame order, full size.
- **How to prove it:** Frame hash
- **Gain:** readPixels about 6 ms per 4K frame (PERF-GPU)
- **Effort:** M
- **Risk:** Medium
- **Owner or related work:** BH-02, GFX-002
- **Where:** set6 draw/PresentBridge.inc
- **Recommendation:** modernise (already owned).

### <a name="mat-65"></a>MAT-65: Half-pixel shift on full-screen squares

**Still makes sense: partly** · Limit

- **Why:** Direct3D 9 puts pixel centres at whole numbers (inferred from the minus 0.5).
- **Original limit:** Direct3D 9 rule
- **Does the reason still hold:** yes natively; the browser corrects it in uRaster
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Slight blur if wrong.
- **Modern way:** Keep.
- **Must stay the same:** Alignment.
- **Effort:** S
- **Risk:** Blur if removed
- **Where:** clientGraphics/src/shared/PostProcessingEffectsManager.cpp drawFullscreenQuad; Bloom.cpp:156-161
- **Recommendation:** keep.

### <a name="mat-66"></a>MAT-66: Bloom at quarter size with two blur draws each way

**Still makes sense: partly** · Limit · [Question 13](README.md#decisions-for-akilleez)

- **Why:** Small buffers keep the blur cheap (inferred).
- **Original limit:** Fill rate, ps\_1\_1 four textures
- **Does the reason still hold:** partly
- **Native x64 today:** Off.
- **Browser today:** Off.
- **If it changed, a player would notice:** Glow around lamps is absent today.
- **Modern way:** Keep if bloom returns: the soft look comes from the small size.
- **Must stay the same:** Blur size and weights.
- **Gain:** off today
- **Effort:** S
- **Risk:** Visible
- **Owner or related work:** GFX-009
- **Where:** clientGame/src/shared/core/Bloom.cpp:568-640
- **Recommendation:** ask Akilleez whether bloom belongs in the reference.

### <a name="mat-67"></a>MAT-67: Anti-aliasing requested natively, off in the browser

**Still makes sense: no** · Port

- **Why:** Browser context is created without it (counted). No reason stated.
- **Does the reason still hold:** no
- **Native x64 today:** Available.
- **Browser today:** Edges are rougher than native.
- **If it changed, a player would notice:** Smoother edges.
- **Modern way:** A multisampled target, 4 samples.
- **Must stay the same:** Same edges as native.
- **How to prove it:** Side-by-side edge test
- **Gain:** costs GPU time
- **Effort:** M
- **Risk:** Medium
- **Owner or related work:** GFX-020
- **Where:** Direct3d9/src/win32/Direct3d9.cpp:2394-2404, 3070; set6 draw/State.inc install(): antialias=false
- **Recommendation:** modernise: already listed as GFX-020.

### <a name="mat-68"></a>MAT-68: Screen sized in 8-bit colour

**Still makes sense: partly** · Limit · [Question 17](README.md#decisions-for-akilleez)

- **Why:** One 8-bit target; HD programs squeeze highlights to fit ("in the LDR main target", stated).
- **Original limit:** 32-bit back buffer
- **Does the reason still hold:** partly
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Less banding in the sky.
- **Modern way:** A 16-bit float scene.
- **Must stay the same:** The highlight curve depends on 8-bit clamping between passes.
- **Gain:** costs time and memory
- **Effort:** L
- **Risk:** Changes the picture
- **Owner or related work:** HDNG
- **Where:** SetupClientGraphics colorBufferBitDepth; set6 draw/State.inc
- **Recommendation:** ask Akilleez; default keep.

### <a name="mat-69"></a>MAT-69: River reflection and water colour from a mirrored view

**Still makes sense: yes** · Port

- **Why:** Replaces the stock water look by request of the HD profile (riverReflections=1, counted).
- **Original limit:** Mirror is 960 pixels and reused for up to three frames (stated)
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Native tier 3 filtering is not available, tier 2 is used (stated).
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Keep; Akilleez allows a lower water refresh rate.
- **Must stay the same:** Reflection content.
- **Gain:** water 0.5-0.7 ms
- **Effort:** S
- **Risk:** Visible
- **Owner or related work:** HD water work
- **Where:** Direct3d9/src/win32/Direct3d9.cpp:3790-4236; set6 draw/River\*.inc
- **Recommendation:** keep.

### <a name="mat-70"></a>MAT-70: Mouse cursor: card-drawn by default, drawn by the game in HD

**Still makes sense: partly** · Limit

- **Why:** Default counted. Why HD turns it off is not stated. The value that wins depends on which file loads last; remaster\_gfx.cfg is assumed to (inferred).
- **Does the reason still hold:** unknown for the HD choice
- **Native x64 today:** Drawn by the game, so it moves at the frame rate.
- **Browser today:** Same setting; what the browser canvas shows was not checked.
- **If it changed, a player would notice:** At 30 frames per second the pointer trails the hand.
- **Modern way:** Browser cursor.
- **Must stay the same:** Art and hot spot.
- **Effort:** S
- **Owner or related work:** UIFX
- **Where:** ConfigClientGraphics.cpp useHardwareMouseCursor=true; options.cfg=1; remaster\_gfx.cfg=0 in both HD sets
- **Recommendation:** ask Akilleez: a card-drawn pointer stays quick at low frame rates.

## Textures

### <a name="mat-71"></a>MAT-71: Baked character textures capped at 512, HD 2,048

**Still makes sense: partly** · Limit

- **Why:** Default 512 in the variable, 2,048 from configuration (counted). Comment: oversize textures are ignored (stated).
- **Original limit:** Video memory
- **Does the reason still hold:** partly
- **Native x64 today:** 2,048 used.
- **Browser today:** 2,048 used.
- **If it changed, a player would notice:** Sharper faces if raised.
- **Modern way:** Raise if larger art exists.
- **Must stay the same:** Same dyes and layers.
- **Gain:** memory
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** GFX-025
- **Where:** Direct3d9/src/win32/Direct3d9\_RenderTarget.cpp:28-30,131,484,554
- **Recommendation:** keep; see GFX-025.

### <a name="mat-72"></a>MAT-72: Baked texture is read back to memory and uploaded again

**Still makes sense: no** · Limit

- **Why:** Comment: smaller mip levels are used "to reduce amount of data to be copied" (stated). The user texture may be compressed, which cannot be drawn into (inferred).
- **Original limit:** Cannot draw into DXT textures
- **Does the reason still hold:** no
- **Native x64 today:** Keep.
- **Browser today:** The browser already draws straight into the texture (stated in State.inc).
- **If it changed, a player would notice:** Shorter hitch when players arrive.
- **Modern way:** Draw straight into the final texture.
- **Must stay the same:** 8-bit rounding and format conversion.
- **How to prove it:** PERF-SHADERS tests
- **Gain:** Not known; happens when a character appears
- **Effort:** M
- **Risk:** Medium
- **Owner or related work:** PERF-SHADERS patch 03
- **Where:** Direct3d9/src/win32/Direct3d9\_RenderTarget.cpp:490-590
- **Recommendation:** done in the browser.

### <a name="mat-73"></a>MAT-73: All waiting bakes run in one go before the frame

**Still makes sense: partly** · Limit

- **Why:** Must happen outside a frame (stated).
- **Does the reason still hold:** partly
- **Native x64 today:** Hitch.
- **Browser today:** Hitch.
- **If it changed, a player would notice:** Smoother arrival in towns.
- **Modern way:** Spread over frames.
- **Must stay the same:** Character must not appear undressed.
- **How to prove it:** Frame time log on arrival
- **Gain:** Not known
- **Effort:** M
- **Risk:** Late textures would be visible
- **Owner or related work:** LOAD
- **Where:** clientTextureRenderer/src/shared/TextureRendererManager.cpp alter()
- **Recommendation:** modernise after measuring; needs a ready check, which exists.

### <a name="mat-74"></a>MAT-74: No mip levels for cube maps on one old card

**Still makes sense: no** · Limit

- **Why:** Stated.
- **Original limit:** Radeon 8500
- **Does the reason still hold:** no
- **Native x64 today:** Not triggered.
- **Browser today:** Not triggered if the backend reports support.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Remove.
- **Effort:** S
- **Where:** clientGraphics/src/shared/Texture.cpp, comment "the radeon 8500 doesn't support mipmapped cube maps"
- **Recommendation:** keep.

### <a name="mat-75"></a>MAT-75: Texture size budget by settings tier, starting at 512

**Still makes sense: yes** · Port

- **Why:** HD addition for cards with little memory (inferred); names and folders excluded by a list (stated).
- **Original limit:** Memory
- **Does the reason still hold:** partly
- **Native x64 today:** Off at the top tier for 4,096 and below.
- **Browser today:** Same.
- **If it changed, a player would notice:** Blurry ground if active.
- **Modern way:** Keep off.
- **Must stay the same:** Full-size art in HD: discardHighest=0.
- **Effort:** S
- **Risk:** Would blur if active
- **Owner or related work:** HD settings
- **Where:** clientGraphics/src/shared/Texture.cpp:376-420 (512 \<\< tier)
- **Recommendation:** keep.

### <a name="mat-76"></a>MAT-76: Compressed formats only for power-of-two sizes in the browser

**Still makes sense: partly** · Port

- **Why:** Condition in code (counted); reason not stated. WebGL2 allows any size in multiples of four at the top level.
- **Does the reason still hold:** no
- **Browser today:** Candidate after a count.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Drop the power-of-two test.
- **Must stay the same:** Pixels: same blocks.
- **How to prove it:** Pixel comparison
- **Gain:** Memory: 4 to 8 times per affected texture; number affected not known
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** GFX-RENDER, LOAD
- **Where:** set6 draw/Textures.inc:32
- **Recommendation:** modernise: count textures first.

### <a name="mat-77"></a>MAT-77: Sharper sideways filtering (anisotropic) set by HD, not by the art

**Still makes sense: yes** · Port

- **Why:** Authored value 1 to n is kept where larger (stated by code).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Blurry ground at a distance.
- **Modern way:** Keep.
- **Must stay the same:** Material samplers only.
- **Effort:** S
- **Owner or related work:** GFX-RENDER
- **Where:** nextgen.cfg anisotropyLevel=4; set6 draw/Shaders.inc:330-341
- **Recommendation:** keep.

### <a name="mat-78"></a>MAT-78: Two rarely used wrap modes approximated

**Still makes sense: yes** · Port

- **Why:** WebGL2 lacks border and mirror-once (stated).
- **Original limit:** WebGL2
- **Does the reason still hold:** yes
- **Browser today:** Keep.
- **If it changed, a player would notice:** Smeared edge on affected decals, if any.
- **Modern way:** Do it in the shader for border.
- **Must stay the same:** Transparent border outside the image.
- **How to prove it:** Search data for TA\_border
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** GFX-017
- **Where:** set6 draw/SamplerModes.h
- **Recommendation:** keep; count users.

## Buffers and state

### <a name="mat-79"></a>MAT-79: One shared ring for moving vertices: 256 KB to 16 MB, HD 32 MB

**Still makes sense: partly** · Limit

- **Why:** Size steps follow video memory: 16, 32 and 64 MB cards (counted).
- **Original limit:** 16-64 MB cards
- **Does the reason still hold:** partly: a ring is still right
- **Native x64 today:** Keep.
- **Browser today:** Patch 05 brings the ring to the browser.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Keep the ring, one large size.
- **Must stay the same:** Draw data.
- **Gain:** see PERF-BUFFERS
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** PERF-BUFFERS patch 05
- **Where:** Direct3d9/src/win32/Direct3d9\_DynamicVertexBufferData.cpp:42-76; nextgen.cfg
- **Recommendation:** keep.

### <a name="mat-80"></a>MAT-80: Characters are bent on the processor, not on the card

**Still makes sense: no** · Limit

- **Why:** The class name and SSE paths show it (stated by code). Bone matrices would not fit: 68 of the constants are taken by lights and transforms (counted; 96-256 constants on that hardware).
- **Original limit:** Few vertex constants, no vertex texture reads
- **Does the reason still hold:** no
- **Native x64 today:** Works.
- **Browser today:** Bigger win: processor is the scarce part.
- **If it changed, a player would notice:** Nothing if exact.
- **Modern way:** Bones in a texture or uniform buffer, bend in the vertex program.
- **Must stay the same:** Exact positions, shared use by shadows, picking and hard-attached items.
- **How to prove it:** Compare positions numerically, then pixels
- **Gain:** Not known here; characters cost 0.16-0.23 ms on the card. The gain is processor time and uploads.
- **Effort:** L
- **Risk:** High: many readers of the bent vertices
- **Owner or related work:** GEO (skinned characters, not reached there)
- **Where:** clientSkeletalAnimation/src/shared/appearance/SoftwareBlendSkeletalShaderPrimitive.cpp:1378-1470
- **Recommendation:** modernise as its own project.

### <a name="mat-81"></a>MAT-81: Small characters bend stiffly, tiny ones are not drawn

**Still makes sense: partly** · Limit · [Question 8](README.md#decisions-for-akilleez)

- **Why:** One bone per vertex when under 1/4 of the screen height; not drawn at 1/100 or less (counted). Reason inferred: processor time.
- **Original limit:** Processor time
- **Does the reason still hold:** no
- **Native x64 today:** Reason mostly gone.
- **Browser today:** Affordable after bending on the card.
- **If it changed, a player would notice:** Smoother elbows and knees at mid distance; people visible further away.
- **Modern way:** Full bending everywhere, draw down to a pixel.
- **Must stay the same:** Never lower than today.
- **How to prove it:** Joint close-ups at mid distance
- **Gain:** costs time until bending moves to the card
- **Effort:** S
- **Risk:** Visible improvement
- **Owner or related work:** GEO
- **Where:** ConfigClientSkeletalAnimation.cpp:88-92; SkeletalAppearance2.cpp:1553, 1737-1745
- **Recommendation:** ask Akilleez.

### <a name="mat-82"></a>MAT-82: Crowd limits: every second frame after 10 people, stiff after 5

**Still makes sense: no** · Limit

- **Why:** Counts in the settings (counted).
- **Original limit:** Processor time in crowds
- **Does the reason still hold:** no
- **Native x64 today:** Off.
- **Browser today:** Off.
- **If it changed, a player would notice:** Choppy crowds if on.
- **Modern way:** Stay off.
- **Must stay the same:** Off in HD.
- **Effort:** S
- **Where:** ConfigClientSkeletalAnimation.cpp:127-134; user.cfg lodManagerEnable=0
- **Recommendation:** keep off.

### <a name="mat-83"></a>MAT-83: Fixed and changing vertex data split over two streams, off by default

**Still makes sense: partly** · Limit

- **Why:** Why it is off is not stated.
- **Original limit:** Some cards had one stream (inferred)
- **Does the reason still hold:** unknown
- **Native x64 today:** Try.
- **Browser today:** Try.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Split again: upload only position and normal.
- **Must stay the same:** Same vertices.
- **How to prove it:** Pixel comparison
- **Gain:** Not known; reduces character upload size
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** PERF-BUFFERS
- **Where:** ConfigClientGraphics.cpp disableMultiStreamVertexBuffers=true; SoftwareBlendSkeletalShaderPrimitive.cpp:1107-1131
- **Recommendation:** modernise after measuring.

### <a name="mat-84"></a>MAT-84: Sixteen-bit triangle numbers

**Still makes sense: partly** · Limit

- **Why:** 65,536 vertices per buffer (counted). In WebGL2 number 65,535 is reserved, so such draws are rebuilt (stated).
- **Original limit:** 16-bit index hardware
- **Does the reason still hold:** partly
- **Native x64 today:** Fine.
- **Browser today:** Fine.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** 32-bit where joining saves draws.
- **Must stay the same:** Triangles.
- **Gain:** see [GEO-30](world.md#geo-30)
- **Effort:** M
- **Risk:** Low
- **Owner or related work:** GEO, PERF-TERRAIN
- **Where:** Index type; set6 draw/Buffers.inc indexed()
- **Recommendation:** keep.

### <a name="mat-85"></a>MAT-85: Browser checks every triangle number on every draw

**Still makes sense: no** · Port

- **Why:** Checks range and looks for 65,535 (stated).
- **Does the reason still hold:** no
- **Browser today:** Pure overhead.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Remember the answer per buffer range; it changes only when the buffer changes.
- **Must stay the same:** Same rejection of bad draws.
- **How to prove it:** Compare decisions over a recorded scene
- **Gain:** Not measured here. The recorded frame has about 1.03 million triangles, so up to 3.1 million checks per frame. PERF-CPU patch 04 remembers the answer: 1.2 million decisions compared, 0 differences. Not yet in a build; how often its part-of-a-buffer path is used was not measured
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** PERF-BUFFERS
- **Where:** set6 draw/Buffers.inc indexed(): loop over n
- **Recommendation:** modernise: PERF-CPU patch 04; keep open until the pixel check passes.

### <a name="mat-86"></a>MAT-86: Browser sends every constant on every draw

**Still makes sense: no** · Port

- **Why:** Up to 68 + 32 values, five uniforms and all sampler slots per bind (counted). Native skips unchanged state.
- **Does the reason still hold:** no
- **Browser today:** Already started ("values this program already holds").
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Send only what changed; set sampler slots once at link.
- **Must stay the same:** Values.
- **How to prove it:** Compare held values
- **Gain:** 12,143 uniform4fv, 14,097 uniform1i, 4,070 program switches per recorded frame
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** PERF-04, PERF-LOOP
- **Where:** set6 program/SwgProgram.cpp swg\_program\_bind(); draw/Shaders.inc
- **Recommendation:** modernise (already owned).

### <a name="mat-87"></a>MAT-87: Program found by walking a list

**Still makes sense: no** · Port

- **Why:** Simple first version (inferred).
- **Does the reason still hold:** no
- **Browser today:** Easy.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Keep the pointer in the material pair.
- **Gain:** Not measured; 63 programs in one frame
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** PERF-04
- **Where:** set6 program/SwgProgram.cpp swg\_program\_bind(): while(r&&r-\>id!=id)
- **Recommendation:** modernise.

### <a name="mat-88"></a>MAT-88: Unused vertex inputs reset for every draw

**Still makes sense: no** · Port

- **Why:** 30,650 disableVertexAttribArray plus 30,650 vertexAttrib4f calls in one frame (counted).
- **Does the reason still hold:** no
- **Browser today:** Large call reduction.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** One vertex array object per layout.
- **Must stay the same:** Default values for missing inputs.
- **How to prove it:** Pixel comparison
- **Gain:** About 61,300 of 270,243 calls per frame (23%). PERF-CPU patch 02 removes the repeats: with patches 01-04 a recording fell from 270,129 to 59,014 calls. Not yet in a build
- **Effort:** M
- **Risk:** Medium
- **Owner or related work:** PERF-BUFFERS
- **Where:** set6 draw/Buffers.inc
- **Recommendation:** modernise: PERF-CPU patch 02; keep open until the pixel check passes.

### <a name="mat-89"></a>MAT-89: Alpha test emulated in every browser program

**Still makes sense: no** · Port

- **Why:** WebGL2 has no alpha test, so each program can discard (stated).
- **Original limit:** WebGL2
- **Does the reason still hold:** partly
- **Browser today:** Patch waiting.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Second program form without the test.
- **Must stay the same:** Test semantics, including the swapped compare codes.
- **How to prove it:** PERF-GPU: 3,252 draws swapped, identical pixels
- **Gain:** Median 10.59 to 10.44 ms, minimum 8.30 to 7.34 ms (PERF-GPU, noisy clocks)
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** PERF-GPU patch 01
- **Where:** set6 program/SwgProgram.cpp, uAlpha tail
- **Recommendation:** modernise: merge patch 01.

### <a name="mat-90"></a>MAT-90: Two compare functions are swapped

**Still makes sense: yes** · Experience

- **Why:** Native maps greater-or-equal to not-equal and the reverse; shipped art is drawn that way (stated in the browser note RT-02-01). Origin unknown, likely a slip.
- **Does the reason still hold:** yes: art depends on it
- **Native x64 today:** Keep.
- **Browser today:** Copied.
- **If it changed, a player would notice:** Some materials vanish or show wrongly.
- **Modern way:** Never correct it.
- **Must stay the same:** The swap.
- **Effort:** S
- **Risk:** High if "fixed"
- **Owner or related work:** GFX-RENDER
- **Where:** Direct3d9/src/win32/Direct3d9\_ShaderImplementationData.cpp Compare\[\]; set6 draw/Shaders.inc:222
- **Recommendation:** keep.

### <a name="mat-91"></a>MAT-91: Fade multiplies the alpha-test limit and rounds down

**Still makes sense: yes** · Experience

- **Why:** Keeps cut-outs in shape while fading (inferred).
- **Original limit:** 8-bit test value
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Copied.
- **If it changed, a player would notice:** Leaves would thin out while fading.
- **Modern way:** Keep.
- **Must stay the same:** Rounding.
- **Effort:** S
- **Owner or related work:** GFX-RENDER
- **Where:** Direct3d9/src/win32/Direct3d9.cpp:6548-6557
- **Recommendation:** keep.

### <a name="mat-92"></a>MAT-92: Small-object limit in the visibility test: has no effect in a release build

**Still makes sense: no** · Limit

- **Why:** ms\_disableObjectMinimumCoverage is true and can only be changed by a debug flag that exists in debug builds (counted). Release sets the limit to 0 every frame. Why it was switched off is not stated.
- **Original limit:** Processor time, when it was active (inferred)
- **Does the reason still hold:** no: the limit is never applied
- **Native x64 today:** The setting does nothing.
- **Browser today:** The 2x2 in hd-v29 does nothing either.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Leave off. Remove the two settings so they do not mislead.
- **Must stay the same:** No object disappears because of its size here.
- **How to prove it:** Read of the code; a log of the value set each frame would confirm it
- **Effort:** S
- **Owner or related work:** GEO ([GEO-67](world.md#geo-67))
- **Where:** clientGraphics/src/shared/RenderWorld.cpp:84, 1072-1074; ConfigClientGraphics.cpp dpvsMinimumObject, dpvsImageScale
- **Recommendation:** keep off. An earlier version of this entry wrongly said the limit was active.

## Palette recolouring

### <a name="mat-93"></a>MAT-93: Dye colours are positions in a palette, not free colours

**Still makes sense: yes** · Art

- **Why:** 5,403 of 27,746 materials can be recoloured. A colour is one small number that picks a palette entry (counted). It is also what the server sends and stores (inferred).
- **Original limit:** Small character and item records; artists chose the colours
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Wrong clothing colours.
- **Modern way:** Keep.
- **Must stay the same:** Every palette and its order.
- **Effort:** S
- **Where:** clientGraphics/src/shared/CustomizableShaderTemplate.cpp (texture factor operations); tools/cust.out
- **Recommendation:** keep.

### <a name="mat-94"></a>MAT-94: At most two dyes per material

**Still makes sense: partly** · Limit

- **Why:** Old cards have one texture factor; the shader programs add a second register (inferred). No material uses more than two (counted).
- **Original limit:** Few constant registers
- **Does the reason still hold:** no, but the art and the server data are made for it
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** A third colour is possible in the shader.
- **Must stay the same:** Existing two-dye masks.
- **Gain:** none: no art uses it
- **Effort:** L
- **Risk:** Would need new art and new server variables
- **Where:** tools/cust.out: 2,581 with one, 2,799 with two, 0 with more; Direct3d9/src/win32/Direct3d9\_StateCache.cpp
- **Recommendation:** keep.

### <a name="mat-95"></a>MAT-95: Every dyed object owns a private copy of its material

**Still makes sense: partly** · Limit

- **Why:** The colour is stored in the material itself, so two objects cannot share one (stated by code).
- **Original limit:** One texture factor per material
- **Does the reason still hold:** no
- **Native x64 today:** Works.
- **Browser today:** Same, with the higher price per draw.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Give the colour with the draw, or share copies with equal values.
- **Must stay the same:** Per-object colour.
- **How to prove it:** Compare colours for all drawn objects
- **Gain:** Not known. It blocks joining equal dyed objects into one draw; how many are on screen was not counted
- **Effort:** M
- **Risk:** Medium: colours can change live
- **Owner or related work:** GEO, PERF-CPU
- **Where:** clientGraphics/src/shared/CustomizableShader.cpp; ShaderTemplateList fetchModifiableShader
- **Recommendation:** modernise after counting equal copies.

### <a name="mat-96"></a>MAT-96: Dyed materials are asked for changes every frame

**Still makes sense: no** · Limit

- **Why:** Comment: "This may change at any time.  For now, have it alter every frame." (stated)
- **Original limit:** Unfinished: a notice on change was planned
- **Does the reason still hold:** no
- **Native x64 today:** Small.
- **Browser today:** Small.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Sleep until a colour changes.
- **Must stay the same:** Animated textures in the base material still need their update.
- **How to prove it:** Compare drawn colours after live dye changes
- **Gain:** Not known; one small call per dyed material
- **Effort:** S
- **Risk:** A missed change would leave an old colour
- **Owner or related work:** PERF-CPU
- **Where:** clientGraphics/src/shared/CustomizableShader.cpp:116-125
- **Recommendation:** modernise, low priority.

### <a name="mat-97"></a>MAT-97: Colour settings are applied only after a change

**Still makes sense: yes** · Limit

- **Why:** Avoids rebuilding the material repeatedly (stated).
- **Original limit:** Processor time
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Keep.
- **Effort:** S
- **Where:** clientGraphics/src/shared/CustomizableShaderTemplate.cpp; CustomizableShader.cpp m\_isModified
- **Recommendation:** keep.

### <a name="mat-98"></a>MAT-98: Choice of texture (faces, patterns) loaded on first use, then kept for good

**Still makes sense: partly** · Limit

- **Why:** Loading all choices up front would cost memory (inferred). Nothing frees them later (counted).
- **Original limit:** Memory; slow disk
- **Does the reason still hold:** first use: yes; keeping forever: partly
- **Native x64 today:** Possible hitch.
- **Browser today:** Hitch is likelier when the file still has to be fetched.
- **If it changed, a player would notice:** Smoother arrivals.
- **Modern way:** Load in the background, keep.
- **Must stay the same:** The right picture before the character appears.
- **How to prove it:** Frame-time log when characters arrive
- **Gain:** Not known: possible hitch at first use
- **Effort:** M
- **Risk:** Late or wrong face if not awaited
- **Owner or related work:** LOAD
- **Where:** clientGraphics/src/shared/CustomizableShaderTemplate.cpp:900-960; tools/cust.out: 517 materials, up to 34 pictures (sul\_m\_head)
- **Recommendation:** modernise together with loading work.

### <a name="mat-99"></a>MAT-99: Colour numbers outside the range are clamped

**Still makes sense: yes** · Experience

- **Why:** Bad data gives the last picture and a debug warning instead of a crash (stated by code).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** An old character could look different.
- **Modern way:** Keep.
- **Must stay the same:** Same result for old characters.
- **Effort:** S
- **Where:** clientGraphics/src/shared/CustomizableShaderTemplate.cpp:932-940
- **Recommendation:** keep.

### <a name="mat-100"></a>MAT-100: Recolouring of material light values is never used

**Still makes sense: no** · Limit

- **Why:** Built for cards without pixel programs (inferred). No shipped file uses it (counted).
- **Original limit:** Fixed-function cards
- **Does the reason still hold:** no
- **Native x64 today:** Dead.
- **Browser today:** Dead.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Leave out of new code.
- **How to prove it:** Census
- **Effort:** S
- **Where:** clientGraphics/src/shared/CustomizableShaderTemplate.cpp:469-639; tools/cust.out: 0 materials
- **Recommendation:** keep until a clean-up.

## Sky

### <a name="mat-101"></a>MAT-101: Sun height is fixed; only its direction turns with time

**Still makes sense: yes** · Art

- **Why:** Comment: "jake wants the main light at 12 degrees from the y axis" (stated). The code uses 22.5 degrees from vertical, so the value was changed later without a new note.
- **Original limit:** none: chosen by a person
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Long evening shadows would be new, not original.
- **Modern way:** Keep.
- **Must stay the same:** Angle, so shading and shadow length.
- **Effort:** S
- **Risk:** A moving sun height would relight the whole game
- **Where:** clientTerrain/src/shared/appearance/GroundEnvironment.cpp:1385-1392
- **Recommendation:** keep.

### <a name="mat-102"></a>MAT-102: Fog strength setting differs ten times between the two HD sets

**Still makes sense: unknown** · Unknown · [Question 12](README.md#decisions-for-akilleez)

- **Why:** The view-distance step ends at 2,048 m, so at 8,192 m HD always takes the authored maximum (counted; see [GEO-128](world.md#geo-128)) and then scales it. No reason is written for 85 or 9.
- **Original limit:** Old far plane of 512 to 2,048 m
- **Does the reason still hold:** partly
- **Native x64 today:** Hazy distance.
- **Browser today:** Almost clear distance if hd-v29 is used.
- **If it changed, a player would notice:** Far hills look close or hazy.
- **Modern way:** One agreed value.
- **Must stay the same:** The authored colour and planet mood.
- **How to prove it:** Same view on both, side by side
- **Effort:** S
- **Risk:** Strongly visible
- **Owner or related work:** World auditor settings table
- **Where:** clientTerrain/src/shared/appearance/GroundEnvironment.cpp:1171-1174; distanceFogPercent 85 native, 9 hd-v29
- **Recommendation:** ask Akilleez which value is the reference.

### <a name="mat-103"></a>MAT-103: Extra sky light also differs between the two HD sets

**Still makes sense: unknown** · Unknown · [Question 12](README.md#decisions-for-akilleez)

- **Why:** HD addition, 0 is the original look (counted). No reason found for either value.
- **Does the reason still hold:** unknown
- **Native x64 today:** Close to original.
- **Browser today:** Brighter shadow sides if hd-v29 is used.
- **If it changed, a player would notice:** Brighter shaded walls and faces.
- **Modern way:** One agreed value.
- **Must stay the same:** Shadow side brightness.
- **How to prove it:** Side by side
- **Effort:** S
- **Risk:** Visible
- **Owner or related work:** World auditor settings table
- **Where:** clientTerrain/src/shared/appearance/GroundEnvironment.cpp:1083 (0-20); outdoorSkyFillPercent 1 native, 18 hd-v29
- **Recommendation:** ask Akilleez.

### <a name="mat-104"></a>MAT-104: Sky-and-ground light folded into two plain lights on old cards

**Still makes sense: no** · Limit

- **Why:** Below shader 2.0, 65 percent goes to the fill light and 35 to ambient (stated by code).
- **Original limit:** Cards before shader 2.0
- **Does the reason still hold:** no
- **Native x64 today:** Not reached.
- **Browser today:** Not reached if the backend reports 2.0.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Remove the branch.
- **Must stay the same:** The normal path.
- **How to prove it:** Capability check
- **Effort:** S
- **Where:** clientTerrain/src/shared/appearance/GroundEnvironment.cpp:1050-1060
- **Recommendation:** keep until a clean-up.

### <a name="mat-105"></a>MAT-105: Sky colour is one picture column, chosen by time

**Still makes sense: yes** · Art

- **Why:** The dome turns height into a picture row; time picks the column in the vertex program, so the mesh never changes (counted). Cheap: one draw, one texture.
- **Original limit:** ps\_1\_1: one texture times one colour
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Different sky colours.
- **Modern way:** Keep.
- **Must stay the same:** Row and column rule, half height flattening.
- **Effort:** S
- **Where:** clientTerrain/src/shared/appearance/GradientSkyAppearance.cpp; vertex\_program/gradient\_sky.vsh
- **Recommendation:** keep.

### <a name="mat-106"></a>MAT-106: Sky banding from eight-bit gradients

**Still makes sense: partly** · Limit

- **Why:** Smooth gradient over a wide screen in 8 bits (inferred). Whether steps are visible was not checked.
- **Original limit:** 8-bit textures and screen
- **Does the reason still hold:** partly
- **Native x64 today:** Possible bands.
- **Browser today:** Possible bands.
- **If it changed, a player would notice:** Smoother dusk sky.
- **Modern way:** Dither in the last step.
- **Must stay the same:** Average colour.
- **How to prove it:** Capture of a dusk sky
- **Effort:** S
- **Risk:** Slight noise
- **Owner or related work:** Whole-frame lane
- **Where:** clientTerrain/src/shared/appearance/GradientSkyAppearance.cpp; main target 8-bit
- **Recommendation:** ask Akilleez only if bands are seen.

### <a name="mat-107"></a>MAT-107: Cloud sheet border hidden by a replacement program in HD

**Still makes sense: partly** · Port

- **Why:** The original sheet is 500 m wide and 10 m above the camera (counted), so its edge can show. HD swaps the vertex program for exact file matches (stated).
- **Original limit:** Small far plane when made (inferred)
- **Does the reason still hold:** partly
- **Native x64 today:** On.
- **Browser today:** hd-v29 has no cloudHorizon key, and the browser cuts the stock sheet instead.
- **If it changed, a player would notice:** The clouds end differently at the horizon.
- **Modern way:** Same replacement in the browser.
- **Must stay the same:** Cloud speed, picture and density.
- **How to prove it:** Side by side at the horizon
- **Effort:** S
- **Risk:** Visible at the horizon
- **Owner or related work:** GFX-SHADERS
- **Where:** Direct3d9/src/win32/Direct3d9\_VertexShaderData.cpp:866; cloudHorizon=1 native only
- **Recommendation:** ask Akilleez: probably the native HD form.

### <a name="mat-108"></a>MAT-108: Browser cuts cloud triangles on the processor

**Still makes sense: partly** · Port

- **Why:** The near-plane edge gives different pixels in OpenGL when a corner lies at zero depth (stated). Applies only to one exact program and only in that case.
- **Original limit:** Different clip rule in WebGL
- **Does the reason still hold:** yes
- **Browser today:** Runs rarely.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** A sheet or program that avoids zero depth.
- **Must stay the same:** Cloud edge pixels.
- **How to prove it:** Existing cloud comparison
- **Gain:** Not known; at most 162 triangles per layer
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** GFX-RENDER
- **Where:** set6 draw/ClipCloud.h, DrawCloud.inc
- **Recommendation:** keep; falls away if the HD cloud program is used.

### <a name="mat-109"></a>MAT-109: Clouds lit per corner with one parallel light and bumps

**Still makes sense: partly** · Limit

- **Why:** Direction is made unit length by an approximation because ps\_1\_1 cannot do it exactly (stated by comment in the program).
- **Original limit:** ps\_1\_1
- **Does the reason still hold:** no
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Barely visible.
- **Modern way:** Exact version.
- **Must stay the same:** Look of the cloud relief.
- **How to prove it:** Pixel difference
- **Effort:** S
- **Risk:** Slightly different relief
- **Where:** vertex\_program/cloudlayer.vsh; pixel\_program/cloudlayer.psh
- **Recommendation:** keep.

### <a name="mat-110"></a>MAT-110: Sun, moons and ships each rebuild four corners per draw

**Still makes sense: partly** · Limit

- **Why:** A small moving quad through the shared dynamic buffer (counted).
- **Original limit:** none known
- **Does the reason still hold:** partly
- **Native x64 today:** Fine.
- **Browser today:** Fine.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Fixed quad placed by the program.
- **Must stay the same:** Size and order.
- **Gain:** Tiny: a handful of draws
- **Effort:** S
- **Where:** clientTerrain/src/shared/appearance/CelestialAppearance.cpp:56
- **Recommendation:** keep.

### <a name="mat-111"></a>MAT-111: Stars are the same on every visit

**Still makes sense: yes** · Art

- **Why:** The random generator starts from the number of stars, so a planet always has the same sky (counted; whether on purpose is not stated).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** A changed night sky.
- **Modern way:** Keep the generator exactly.
- **Must stay the same:** Star positions.
- **Effort:** S
- **Risk:** A different generator gives a different sky
- **Owner or related work:** GEO ([GEO-130](world.md#geo-130))
- **Where:** clientTerrain/src/shared/appearance/StarAppearance.cpp:379
- **Recommendation:** keep.

### <a name="mat-112"></a>MAT-112: Battle cruisers in the sky follow the war score

**Still makes sense: yes** · Experience

- **Why:** Shows the state of the war from server data (stated by code).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** A lost piece of the war.
- **Modern way:** Keep.
- **Must stay the same:** Which ships, how many, size.
- **Effort:** S
- **Where:** clientTerrain/src/shared/appearance/GroundEnvironment.cpp:157-166, 1514-1535, 2400
- **Recommendation:** keep.

### <a name="mat-113"></a>MAT-113: Sky picture for water reflections: building it was switched off

**Still makes sense: no** · Limit

- **Why:** The call is commented out (stated). It made a 32-pixel cube on the processor. Reason not stated; cost is likely.
- **Original limit:** Processor time (inferred)
- **Does the reason still hold:** no
- **Native x64 today:** Authored picture.
- **Browser today:** Authored picture.
- **If it changed, a player would notice:** Water that follows the sky colour.
- **Modern way:** The HD river mirror covers rivers; other water uses the authored picture.
- **Must stay the same:** Water look.
- **Effort:** M
- **Risk:** Visible
- **Owner or related work:** HD water work
- **Where:** clientTerrain/src/shared/appearance/GroundEnvironment.cpp:1807, 1904
- **Recommendation:** keep; mention with water upgrades.

## Visibility

### <a name="mat-114"></a>MAT-114: Mirror view skips the hidden-object test and doorways

**Still makes sense: partly** · Port

- **Why:** The test keeps information between frames of one camera; a second camera would disturb it (inferred). The 11 main visibility decisions are [GEO-65](world.md#geo-65) to 75.
- **Original limit:** One shared visibility state
- **Does the reason still hold:** partly
- **Native x64 today:** Draws more than needed.
- **Browser today:** Same, at a higher price per draw.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** A second state for the mirror.
- **Must stay the same:** Everything visible in the reflection.
- **How to prove it:** Count mirror draws with and without
- **Gain:** Not known
- **Effort:** M
- **Risk:** Missing reflections
- **Owner or related work:** GEO, HD water work
- **Where:** clientGraphics/src/shared/RenderWorld.cpp (mirror pass)
- **Recommendation:** modernise after counting mirror draws.

### <a name="mat-115"></a>MAT-115: Drawing limited to the doorway rectangle

**Still makes sense: yes** · Limit

- **Why:** Saves pixels behind walls, if the card can (stated by code).
- **Original limit:** Fill rate
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Keep.
- **Effort:** S
- **Owner or related work:** GEO
- **Where:** clientGraphics/src/shared/RenderWorld.cpp, scissor per portal
- **Recommendation:** keep.

## Vertex programs

### <a name="mat-124"></a>MAT-124: One vertex program per look, 341 in all

**Still makes sense: partly** · Limit

- **Why:** No branches on old cards, so each mix of light, scroll and bump has its own file (inferred).
- **Original limit:** vs\_1\_1
- **Does the reason still hold:** partly
- **Native x64 today:** Keep.
- **Browser today:** Keep; sort first.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Fewer programs with options.
- **Must stay the same:** Exact result of each.
- **How to prove it:** Compare outputs
- **Gain:** Fewer program switches: 4,070 in the recorded frame, but most come from order, not from the number of files
- **Effort:** L
- **Risk:** Medium
- **Owner or related work:** GFX-SHADERS
- **Where:** tools/vs.out: 226 HLSL, 115 assembler
- **Recommendation:** keep.

### <a name="mat-125"></a>MAT-125: Lighting worked out per corner in most programs

**Still makes sense: partly** · Art

- **Why:** Per pixel light did not fit ps\_1\_1 (counted: 8 steps).
- **Original limit:** ps\_1\_1
- **Does the reason still hold:** no
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Smoother light on large walls.
- **Modern way:** Per pixel, see the lamp entry.
- **Must stay the same:** Soft, slightly coarse light of the original.
- **Gain:** costs time
- **Effort:** M
- **Risk:** Changes the picture
- **Owner or related work:** Lights entries above
- **Where:** tools/vs.out: 100 diffuse, 80 diffuse and highlight, 27 bump
- **Recommendation:** ask Akilleez; default keep.

### <a name="mat-126"></a>MAT-126: Fog worked out per corner by 201 programs

**Still makes sense: partly** · Limit

- **Why:** See the fog entries. Large triangles can show uneven fog.
- **Original limit:** ps\_1\_1
- **Does the reason still hold:** no
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Smoother haze.
- **Modern way:** Per pixel.
- **Must stay the same:** Same formula.
- **Gain:** costs little
- **Effort:** M
- **Risk:** Slightly visible
- **Owner or related work:** Fog entries above
- **Where:** tools/vs.out; include/functions.inc
- **Recommendation:** ask Akilleez; default keep.

### <a name="mat-127"></a>MAT-127: Sixteen programs move with time

**Still makes sense: yes** · Art

- **Why:** Waving, scrolling and pulsing made on the card, with no processor cost (inferred).
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Changed motion.
- **Modern way:** Keep.
- **Must stay the same:** Speed and phase.
- **Effort:** S
- **Where:** tools/vs.out: 16 use the time value
- **Recommendation:** keep.

## Switching materials

### <a name="mat-128"></a>MAT-128: Materials that pick one of several by state update all of them

**Still makes sense: partly** · Limit

- **Why:** Comment: all the child shaders should be passed the alter call (stated), so animation stays in step when switched.
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Update only the shown one, with time carried over.
- **Must stay the same:** Animation phase after a switch.
- **Gain:** Tiny: 75 materials
- **Effort:** S
- **Risk:** Low
- **Where:** clientGraphics/src/shared/SwitchShader.cpp; 10 SWSH and 65 SWTS files
- **Recommendation:** keep.

## Native device and present

### <a name="mat-129"></a>MAT-129: Window mode copies the finished picture

**Still makes sense: partly** · Limit

- **Why:** Several views can be shown from one buffer, which needs copy (inferred from present with a window argument).
- **Original limit:** Direct3D 9
- **Does the reason still hold:** yes for that interface
- **Native x64 today:** Copy per frame.
- **Browser today:** Not used; the browser compositor decides.
- **If it changed, a player would notice:** Slightly less delay.
- **Modern way:** Flip presentation through Direct3D 9Ex.
- **Gain:** Not known
- **Effort:** M
- **Risk:** Medium
- **Owner or related work:** HD native lane
- **Where:** Direct3d9/src/win32/Direct3d9.cpp:3368-3376
- **Recommendation:** keep.

### <a name="mat-130"></a>MAT-130: No smoothing of edges in a window

**Still makes sense: no** · Limit

- **Why:** Comment: antialiasing in windowed mode is disabled (stated). Reason not stated; copy presentation of the time did not allow it (inferred).
- **Original limit:** Copy swap effect
- **Does the reason still hold:** no
- **Native x64 today:** Window players get rough edges.
- **Browser today:** See the anti-aliasing entry.
- **If it changed, a player would notice:** Smoother edges in a window.
- **Modern way:** Draw to a multisampled target, then resolve.
- **Gain:** costs card time
- **Effort:** M
- **Risk:** Low
- **Owner or related work:** GFX-020
- **Where:** Direct3d9/src/win32/Direct3d9.cpp:3360-3385
- **Recommendation:** modernise with GFX-020.

### <a name="mat-131"></a>MAT-131: Lost device: up to 60 tries, half a second apart, then exit

**Still makes sense: partly** · Limit

- **Why:** Switching away takes the card from a full-screen program (stated by code).
- **Original limit:** Direct3D 9 exclusive mode
- **Does the reason still hold:** rarely
- **Native x64 today:** Keep.
- **Browser today:** Context loss is handled separately in State.inc.
- **If it changed, a player would notice:** A crash after switching windows.
- **Modern way:** Keep.
- **Effort:** S
- **Where:** Direct3d9/src/win32/Direct3d9.cpp:4741-4792
- **Recommendation:** keep.

### <a name="mat-132"></a>MAT-132: Processor fallback for vertex programs

**Still makes sense: no** · Limit

- **Why:** Tries the card first, then software (stated).
- **Original limit:** Cards without vertex units
- **Does the reason still hold:** no
- **Native x64 today:** Not reached.
- **Browser today:** Not used.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Leave.
- **Effort:** S
- **Where:** Direct3d9/src/win32/Direct3d9.cpp:2325-2345
- **Recommendation:** keep.

### <a name="mat-133"></a>MAT-133: Fallback list of screen and depth formats

**Still makes sense: partly** · Limit

- **Why:** From 24+8 down to 15+1 bits (counted).
- **Original limit:** Cards with 16-bit depth
- **Does the reason still hold:** no
- **Native x64 today:** First choice taken.
- **Browser today:** Fixed formats.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** 24+8 or better only.
- **Must stay the same:** Stencil for shadow volumes.
- **Effort:** S
- **Where:** Direct3d9/src/win32/Direct3d9.cpp:1857-1990
- **Recommendation:** keep.

## Shader cache

### <a name="mat-134"></a>MAT-134: Compiled programs kept on disk by content

**Still makes sense: yes** · Port

- **Why:** HD addition. The key covers source, options and version, and damaged entries are refused (stated).
- **Original limit:** Slow compile at start
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** Relies on the browser driver cache (not verified).
- **If it changed, a player would notice:** Shorter start.
- **Modern way:** Keep.
- **Gain:** Start time, not measured
- **Effort:** S
- **Owner or related work:** HDNG
- **Where:** Direct3d9/src/win32/Direct3d9\_ShaderCache.cpp
- **Recommendation:** keep; the browser half belongs to PORT and LOAD.

## Material companions

### <a name="mat-135"></a>MAT-135: HD finds matching extra textures by exact name lists

**Still makes sense: partly** · Port

- **Why:** The older test on parts of names "mistook e.g. a radar mast, a TV face and Corellian towers for UI or sky" (stated).
- **Original limit:** The original files carry no kind of surface
- **Does the reason still hold:** yes
- **Native x64 today:** Keep.
- **Browser today:** hd-v29 follows the same rules where ported.
- **If it changed, a player would notice:** Wrong gloss or sharpness on an object.
- **Modern way:** A small table made offline from the materials.
- **Must stay the same:** The same set of textures.
- **How to prove it:** Compare both lists over all materials
- **Gain:** Load time only
- **Effort:** M
- **Risk:** Low
- **Owner or related work:** HDNG
- **Where:** Direct3d9/src/win32/Direct3d9\_StaticShaderData.cpp (excludedWorldName, terrainBlendLayer, companions)
- **Recommendation:** keep.

### <a name="mat-136"></a>MAT-136: Missing picture settings replaced by repeat and smooth

**Still makes sense: partly** · Limit

- **Why:** An error check was turned into a default before a trade show (inferred from the name).
- **Original limit:** Deadline
- **Does the reason still hold:** partly: shipped art may rely on it
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** List the affected materials, then decide.
- **Must stay the same:** Drawn result.
- **How to prove it:** Census of materials without the setting
- **Effort:** S
- **Risk:** Low
- **Where:** Direct3d9/src/win32/Direct3d9\_StaticShaderData.cpp, "E3Hack" comments
- **Recommendation:** keep.

## Video

### <a name="mat-137"></a>MAT-137: Movie frames copied through a 1,024 by 1,024 picture

**Still makes sense: partly** · Limit

- **Why:** Fixed size (counted). Power-of-two textures and old card limits are the likely reason (inferred).
- **Original limit:** Old texture limits
- **Does the reason still hold:** no
- **Native x64 today:** Fine for shipped movies.
- **Browser today:** Decoder already replaced and compared.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** A texture the size of the movie.
- **Must stay the same:** Exact pixels, half-pixel shift.
- **How to prove it:** NOTES-video.md: 9,302 of 9,302 frames equal
- **Gain:** Small
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** PORT (Sound and movies)
- **Where:** clientGraphics/src/Bink/VideoBlit.cpp:20-60
- **Recommendation:** keep.

## Browser grade, contact and water shaders

### <a name="mat-138"></a>MAT-138: Contact shading reads depth 34 times per pixel

**Still makes sense: partly** · Port

- **Why:** 12 taps for corners, 8 along the sun, 9 in the shadow tile and 5 for the pixel and its four neighbours: up to 34 in all (counted). Written to match native exactly (stated).
- **Original limit:** Match with native
- **Does the reason still hold:** yes while native does it so
- **Native x64 today:** On at 60 percent.
- **Browser today:** Off: no key in hd-v29.
- **If it changed, a player would notice:** Softer or noisier corners.
- **Modern way:** Half-size with edge-aware enlargement, or fewer taps.
- **Must stay the same:** Must equal native pixels.
- **How to prove it:** Pixel comparison
- **Gain:** Not measured; off in hd-v29
- **Effort:** M
- **Risk:** Visible noise
- **Owner or related work:** HD shadow work
- **Where:** set6 draw/ContactShader.inc
- **Recommendation:** keep exact; a cheaper form is a question for Akilleez.

### <a name="mat-139"></a>MAT-139: Grade program is translated line by line from native

**Still makes sense: yes** · Port

- **Why:** Gives the same rounding as native (inferred from the form). Values keep "multiply by 0.01" and "divide by 100" apart on purpose (stated).
- **Original limit:** Pixel match
- **Does the reason still hold:** yes
- **Browser today:** Keep.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Hand-written form only with proof.
- **Must stay the same:** Rounding.
- **How to prove it:** Existing grade comparison
- **Effort:** M
- **Risk:** Small colour shifts
- **Owner or related work:** GFX-SHADERS
- **Where:** set6 draw/GradeShader.inc (each line carries its native instruction)
- **Recommendation:** keep.

### <a name="mat-140"></a>MAT-140: State is read back from WebGL before each full-screen step

**Still makes sense: no** · Port

- **Why:** Safe save and restore while pieces were built separately (inferred).
- **Does the reason still hold:** no
- **Browser today:** Avoidable waits.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Restore from the values the backend already remembers.
- **Must stay the same:** State after the step.
- **How to prove it:** Compare state after each step
- **Gain:** Not measured. Each read can wait for the browser graphics process; a few dozen per frame
- **Effort:** S
- **Risk:** Low
- **Owner or related work:** PERF-BUFFERS, GFX-RENDER
- **Where:** set6 draw/Grade.inc:117-150; Contact.inc:60, 177-179; Gamma.inc:110-155
- **Recommendation:** modernise after timing it.

## Unused next-generation folder

### <a name="mat-141"></a>MAT-141: Newer shadow, shading, sky and reflection code is present but off

**Still makes sense: partly** · Port

- **Why:** Each needs shader 3.0. Off in both HD sets (counted). It includes four shadow maps with steady edges, room reflections built one side per frame, and height fog.
- **Native x64 today:** Off.
- **Browser today:** Not ported.
- **If it changed, a player would notice:** A different, modern look.
- **Modern way:** Idea store for later work.
- **Must stay the same:** Original look by default.
- **Gain:** Not known
- **Effort:** L
- **Risk:** Changes the picture
- **Owner or related work:** HDNG
- **Where:** clientGraphics/src/shared/NextGen/ (four managers, about 3,000 lines); nextgen.cfg shadowMode=classic
- **Recommendation:** ask Akilleez before any use; only skimmed, formulas not reviewed.

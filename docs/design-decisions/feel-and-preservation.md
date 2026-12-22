# Feel and preservation baseline

[Back to the overview](README.md). How to read an entry: [guide](README.md#how-to-read-the-full-record).

145 decisions. Still makes sense: 94 yes, 39 partly, 11 no, 1 unknown.

**Systems:** [Frame clock and order](#frame-clock-and-order) · [Cameras](#cameras) · [Movement and network smoothing](#movement-and-network-smoothing) · [Ships](#ships) · [Animation](#animation) · [Particles and effects](#particles-and-effects) · [Space content and seeds](#space-content-and-seeds) · [World generation](#world-generation) · [Terrain and draw order](#terrain-and-draw-order) · [Light, sky, water and picture](#light-sky-water-and-picture) · [Combat and scripts](#combat-and-scripts) · [Interface](#interface) · [Sound](#sound) · [Loading](#loading) · [Radar, target brackets, reticle](#radar-target-brackets-reticle) · [Fonts and text drawing](#fonts-and-text-drawing) · [Chat windows, tabs, filters and key binding pages](#chat-windows-tabs-filters-and-key-binding-pages) · [Flying creatures, mounts on foot, swimming](#flying-creatures-mounts-on-foot-swimming) · [Shadows and blob shadows](#shadows-and-blob-shadows) · [Space sky, stars, planets, clouds](#space-sky-stars-planets-clouds) · [Rivers, roads and flattening layers](#rivers-roads-and-flattening-layers) · [Crafting, housing, trading and quest pages](#crafting-housing-trading-and-quest-pages) · [Gestures, moods and social animation](#gestures-moods-and-social-animation) · [Lightsaber blades and collisions](#lightsaber-blades-and-collisions)

## Frame clock and order

### <a name="keep-01"></a>KEEP-01: World time drops part of every millisecond

**Still makes sense: partly** · Experience · [Question 3](README.md#decisions-for-akilleez)

- **What it does:** AlterScheduler adds whole milliseconds each frame and throws the remainder away. Movement, animation, particles, ships and timed object work all use this clock.
- **Why:** The clock is an integer of 1000 ticks a second; the comment only says frame rates cannot exceed that. No comment says the lost remainder was wanted.
- **Basis for the reason:** stated (tick rate); reason for dropping the remainder unknown
- **Does the reason still hold:** Native x64 and browser run the same code. An integer clock is still a sound way to order alters; the lost remainder is an artefact, but it sets the speed players see.
- **At 30, 60 and 144 fps:** Steady frames: 30 fps 1.0% slow, 60 fps 4.0% slow, 144 fps 13.6% slow; at 12 fps 0.4%. With uneven frames the average loss is about 0.5 ms a frame (inferred). Under 1 ms counts as 1 ms.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Everything in the world would move and animate up to about 16% faster at a steady 144 fps.
- **Must stay the same:** World speed at a given frame rate, and tick order. Do not carry the remainder, change to float, or fix the step without Akilleez's decision.
- **How to prove it:** Value test V-01 and the joint run V-02, agreed with the PORT audit ([PORT-72](browser-port-and-network.md#port-72)).
- **Risk:** high if changed
- **Owner or related work:** [PORT-72](browser-port-and-network.md#port-72): by reading, the browser's own clock also runs at about 0.990 of real time
- **Where:** SL/sharedObject/src/shared/object/AlterScheduler.cpp:114,529-546,1215
- **Recommendation:** keep; decide only after the clock is measured (V-02). Existing work: [PORT-72](browser-port-and-network.md#port-72): by reading, the browser's own clock also runs at about 0.990 of real time.

### <a name="keep-02"></a>KEEP-02: Two clocks: world and view

**Still makes sense: partly** · Experience

- **What it does:** Cameras, sky, interface, audio, playback scripts and command cooldowns use the full frame time; world objects use the truncated clock.
- **Why:** Cameras are updated after the scheduler and are passed the raw frame time.
- **Basis for the reason:** reason unknown (settled by a design note or change history)
- **Does the reason still hold:** Same in both builds. Merging the clocks would be tidier but shifts camera against character speed.
- **At 30, 60 and 144 fps:** Clocks drift apart as in [KEEP-01](#keep-01): 1% at 30, 4% at 60, 13.6% at 144 fps.
- **Original and HD:** HD changes some of the cited code; the rule described is the HD one
- **If it changed, a player would notice:** Slight change in how tightly the camera sits on a running character.
- **Must stay the same:** Which clock each system reads.
- **How to prove it:** Source check that each caller still passes the same time value; replay comparison of camera and player position, tolerance 1e-4 m.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/core/ClientWorld.cpp:950-990; CL/clientGame/src/shared/core/Game.cpp:1106-1366
- **Recommendation:** keep.

### <a name="keep-03"></a>KEEP-03: Fixed order of work inside a frame

**Still makes sense: yes** · Experience

- **What it does:** Order: system messages, video, loading callbacks, delayed game callbacks, input device, network, command queue, scene, interface, effects, audio, texture bakes, draw, present, frame limit.
- **Why:** Later steps read results of earlier ones: interface text follows this frame's object positions and audio follows the final camera.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Equally valid in both. The browser may yield between frames, not between these steps.
- **At 30, 60 and 144 fps:** One frame of lag costs 33 ms at 30, 17 ms at 60, 7 ms at 144 fps.
- **Original and HD:** HD changes some of the cited code; the rule described is the HD one
- **If it changed, a player would notice:** Name tags, sounds or cursor lagging one frame behind the world.
- **Must stay the same:** The order. Nothing may move to another thread if it can be seen one frame earlier or later.
- **How to prove it:** Trace the step order in one frame and diff against native; tolerance none. No dedicated test found.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/core/Game.cpp:1106-1366; CL/clientGame/src/shared/scene/GroundScene.cpp:2334-2540
- **Recommendation:** keep.

### <a name="keep-04"></a>KEEP-04: World step order: alter, collide, cameras, environment

**Still makes sense: yes** · Experience

- **What it does:** ClientWorld runs commands, scheduler alter and conclude, collision, cameras, then sky and environments.
- **Why:** The camera must follow the position after collision.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same for both.
- **At 30, 60 and 144 fps:** Per-frame error if swapped is one frame of movement.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Camera shake against walls and floors.
- **Must stay the same:** The order, including alter before conclude.
- **How to prove it:** Replay with a fixed input list; player and camera transforms within 1e-4 m and 1e-4 rad.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/core/ClientWorld.cpp:950-990
- **Recommendation:** keep.

### <a name="keep-05"></a>KEEP-05: Long frames are cut to one second

**Still makes sense: yes** · Experience

- **What it does:** A frame longer than 1/minFrameRate is counted as that length; shipped value 1 fps.
- **Why:** Stops a stall from turning into a huge movement step. The default of 1 is in the first commit of the source; a June 2016 change forced 30, and four days later it became a user setting.
- **Basis for the reason:** counted (change history 37ab0ad07, 20ec58526, 98b280586)
- **Does the reason still hold:** More important in the browser, where a background tab can stop for a long time.
- **At 30, 60 and 144 fps:** Only matters below 1 fps.
- **Original and HD:** Original 1 fps by default; HD ships 1.
- **If it changed, a player would notice:** Characters jumping or falling through things after a stall.
- **Must stay the same:** The 1 s limit.
- **How to prove it:** app/tests/tick\_test covers the platform clock; add one case with a 5 s gap: frame time exactly 1.0 s.
- **Risk:** high if changed
- **Where:** SL/sharedFoundation/src/shared/Clock.cpp:192-300; game/client/application/SwgClient/src/win32/ClientMain.cpp:298; app/cfg/hd-v29/user.cfg
- **Recommendation:** keep.

### <a name="keep-06"></a>KEEP-06: Frame time is held while focus was just lost

**Still makes sense: partly** · Experience

- **What it does:** The last frame time is reused when the window lost focus.
- **Why:** Hides the pause caused by switching windows.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Useful natively. In the browser, focus and visibility are separate events, so check that both still reach this code.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** A jump on returning to the game.
- **Must stay the same:** The first frame after refocus must not use the whole pause.
- **How to prove it:** Clock test with a forced focus loss: next frame time equals the previous one exactly.
- **Risk:** high if changed
- **Where:** SL/sharedFoundation/src/shared/Clock.cpp:192-230
- **Recommendation:** keep.

### <a name="keep-07"></a>KEEP-07: Frame cap of 144

**Still makes sense: partly** · Limit

- **What it does:** The loop sleeps or spins until 1/144 s has passed.
- **Why:** Not the original authors' number. The first commit of the source sets the limit to 60 (ClientMain.cpp:161). A June 2016 change, marked slightly experimental, raised it to 144.
- **Basis for the reason:** stated (change history 37ab0ad07, 20ec58526)
- **Does the reason still hold:** Native: still useful. Browser: the display paces frames, so the spin wait is wasted work.
- **At 30, 60 and 144 fps:** Caps the clock error at 13.6%.
- **Original and HD:** Original source: 60. Later community source and HD: 144.
- **If it changed, a player would notice:** None below the cap.
- **Modern way:** wait on the browser's frame signal; stage exists in logs/perf-fanout/loop/stage
- **Must stay the same:** A limit must exist, because world time gets slower as frame rate rises ([KEEP-01](#keep-01)).
- **How to prove it:** Frame log on a fast scene: no frame shorter than 6.9 ms.
- **Risk:** high if changed
- **Owner or related work:** perf-fanout loop; ALL.tsv BH-03
- **Where:** SL/sharedFoundation/src/shared/Clock.cpp:402-431; ClientMain.cpp:299; app/cfg/hd-v29/user.cfg:34
- **Recommendation:** modernise the wait in the browser only; keep the cap. Modern way: wait on the browser's frame signal; stage exists in logs/perf-fanout/loop/stage. Existing work: perf-fanout loop; ALL.tsv BH-03.

### <a name="keep-08"></a>KEEP-08: Queued objects are destroyed one at a time

**Still makes sense: partly** · Experience

- **What it does:** GroundScene destroys one queued object every 0.5 to 1 s at random.
- **Why:** Spreads the cost of deletion so frames do not hitch.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Deletion cost has not been measured here for either build.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** original and HD differ only in unrelated parts of this file as far as read
- **If it changed, a player would notice:** None expected if hidden; possible hitches if batched.
- **Must stay the same:** Objects must stay hidden once queued; order unchanged.
- **How to prove it:** Count of live and queued objects after a scripted walk equals native within one object per second.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/scene/GroundScene.cpp:2334-2540
- **Recommendation:** keep until measured.

## Cameras

### <a name="keep-09"></a>KEEP-09: Chase camera smoothing

**Still makes sense: yes** · Experience

- **What it does:** HD eases turn, zoom and offset with 1-exp(-k\*dt), k = 12, 10 and 8, dt limited to 0.10 s.
- **Why:** The formula gives the same path at any frame rate; the original used per-frame blending.
- **Basis for the reason:** counted (formula); purpose inferred
- **Does the reason still hold:** Right for both; matters most in the browser, whose frame rate varies.
- **At 30, 60 and 144 fps:** Same at 30, 60 and 144. Below 10 fps the limit makes it slower.
- **Original and HD:** Original: zoom moved a fixed share per frame. HD: time based. HD is the reference.
- **If it changed, a player would notice:** Looser or stiffer camera.
- **Must stay the same:** The three constants and the 0.10 s limit.
- **How to prove it:** Step response at 30, 60 and 144 fps against the closed formula: 0.1% of the step while dt is under 0.10 s. No test found.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/camera/FreeChaseCamera.cpp (whole alter; diff against original)
- **Recommendation:** keep.

### <a name="keep-10"></a>KEEP-10: Camera snap-back speed 6.5

**Still makes sense: yes** · Experience

- **What it does:** Returns the camera behind the player with a modifier of 6.5.
- **Why:** The comment calls the number arbitrary.
- **Basis for the reason:** stated
- **Does the reason still hold:** A tuned feel value; no hardware reason.
- **At 30, 60 and 144 fps:** Uses frame time as read.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Camera returns faster or slower.
- **Must stay the same:** 6.5.
- **How to prove it:** Constant check plus return-time replay, 1 frame.
- **Risk:** high if changed
- **Where:** FreeChaseCamera.cpp:111
- **Recommendation:** keep.

### <a name="keep-11"></a>KEEP-11: Camera collision with four rays

**Still makes sense: yes** · Experience

- **What it does:** Four rays in a 0.25 m diamond pull the camera in; separate shoulder and first-person cases.
- **Why:** A single ray lets near corners cut through the view.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Cheap in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD changes a cited file; this rule was not compared line by line
- **If it changed, a player would notice:** Seeing through walls, or a jumping camera.
- **Must stay the same:** Ray offsets and the pull-in distance.
- **How to prove it:** Scripted camera sweep in a known interior: distance within 1 mm.
- **Risk:** high if changed
- **Where:** FreeChaseCamera.cpp (collision block)
- **Recommendation:** keep.

### <a name="keep-12"></a>KEEP-12: Mouse inertia is applied per frame

**Still makes sense: partly** · Experience · [Question 1](README.md#decisions-for-akilleez)

- **What it does:** When mouse speed is rising, the turn is (new + previous\*3.5)/4.5, once a frame. Slowing or reversing is immediate.
- **Why:** Smooths the start of a turn. No comment explains the rate.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Native at high rates hides it. At browser rates it is a visible soft start.
- **At 30, 60 and 144 fps:** Half-way ramp 92 ms at 30, 46 ms at 60, 19 ms at 144, 230 ms at 12 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Heavier or lighter mouse; quick flicks turn a different amount.
- **Modern way:** follow real time; see Question 1 in “Decisions for Akilleez”
- **Must stay the same:** The 3.5 default, the rising-only rule and one filter step per frame at a given frame rate.
- **How to prove it:** Feed a recorded mouse list at fixed frame rates; total yaw equal to native within 1e-5 rad. No test found.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/scene/GroundScene.cpp:2141-2175; CL/clientUserInterface/src/shared/core/ConfigClientUserInterface.cpp:150
- **Recommendation:** ask Akilleez: part of the one frame-rate question (Question 1). Modern way: follow real time; see Question 1 in “Decisions for Akilleez”.

### <a name="keep-13"></a>KEEP-13: Hit and explosion shake

**Still makes sense: yes** · Experience

- **What it does:** HD uses a sine at the effect's own frequency with squared fade and a little roll. Without a frequency it is random each frame.
- **Why:** The original drew new random angles each frame, so its pace followed the frame rate.
- **Basis for the reason:** counted (code difference); purpose inferred
- **Does the reason still hold:** Same for both. NextGen shake is off in the shipped settings.
- **At 30, 60 and 144 fps:** HD: steady when a frequency is set. Random fallback changes 30, 60 or 144 times a second.
- **Original and HD:** Original: random per frame, linear fade, timer advanced twice. HD: sine. HD is the reference.
- **If it changed, a player would notice:** Harder or softer hits.
- **Must stay the same:** HD formula and fade.
- **How to prove it:** Sample the shake curve at 1 ms steps: 1e-5 rad. gamefeel\_test covers the NextGen branch only.
- **Risk:** high if changed
- **Where:** CL/clientObject/src/shared/camera/GameCamera.cpp:150-260
- **Recommendation:** keep.

### <a name="keep-14"></a>KEEP-14: Turret zoom moves 10% per frame

**Still makes sense: no** · Experience · [Question 1](README.md#decisions-for-akilleez)

- **What it does:** The ship turret camera closes 10% of the remaining zoom every frame.
- **Why:** No comment.
- **Basis for the reason:** reason unknown (settled by change history)
- **Does the reason still hold:** Harmless natively at one steady rate; in the browser zoom time follows load.
- **At 30, 60 and 144 fps:** Half-way in 219 ms at 30, 110 ms at 60, 46 ms at 144, 548 ms at 12 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Slower turret zoom at low frame rates.
- **Modern way:** follow real time; see Question 1 in “Decisions for Akilleez”
- **Must stay the same:** 0.1 per frame until Akilleez decides.
- **How to prove it:** Step response list at 30, 60 and 144 fps, 1e-5.
- **Effort:** S
- **Risk:** changes feel except at 60 fps
- **Where:** CL/clientGame/src/shared/camera/ShipTurretCamera.cpp:181
- **Recommendation:** ask Akilleez: part of the one frame-rate question (Question 1). Modern way: follow real time; see Question 1 in “Decisions for Akilleez”.

### <a name="keep-15"></a>KEEP-15: Cockpit look from a joystick adds a fixed amount per frame

**Still makes sense: no** · Experience · [Question 1](README.md#decisions-for-akilleez)

- **What it does:** Yaw adds 0.1\*value and pitch 0.05\*value each frame when the camera is locked.
- **Why:** Neighbouring code multiplies by frame time; this does not. No comment.
- **Basis for the reason:** reason unknown
- **Does the reason still hold:** Same code in both; look speed in the browser drops with frame rate.
- **At 30, 60 and 144 fps:** At full deflection 3 rad/s at 30, 6 at 60, 14.4 at 144, 1.2 at 12 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Slow head turning in a cockpit at low frame rates.
- **Modern way:** follow real time; see Question 1 in “Decisions for Akilleez”
- **Must stay the same:** The present amount per frame until Akilleez decides.
- **How to prove it:** Held axis for 1 s at three frame rates compared with native, 1e-4 rad.
- **Effort:** S
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/camera/CockpitCamera.cpp:636,653
- **Recommendation:** ask Akilleez: part of the one frame-rate question (Question 1). Modern way: follow real time; see Question 1 in “Decisions for Akilleez”.

### <a name="keep-16"></a>KEEP-16: Cockpit zoom, hat pan and recentre

**Still makes sense: yes** · Experience

- **What it does:** Zoom blends by min(1, 5\*dt); hat pan ramps 0.5 to 6; recentre takes 0.3 s.
- **Why:** Tuned feel values with no comment.
- **Basis for the reason:** reason unknown
- **Does the reason still hold:** Time based, with a small step error at long frames.
- **At 30, 60 and 144 fps:** Close at all rates; the blend completes in one frame at 5 fps or less.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Different ship look feel.
- **Must stay the same:** The constants.
- **How to prove it:** Step response at 30, 60 and 144 fps against native, 1e-4.
- **Risk:** high if changed
- **Where:** CockpitCamera.cpp:500-860 (717, 815)
- **Recommendation:** keep.

### <a name="keep-90"></a>KEEP-90: Fly-by camera swoops and repositions

**Still makes sense: yes** · Experience

- **What it does:** For a still target the camera closes on a new spot by distance x time and picks again after 6 s. For a moving target it checks every 10 s and jumps ahead when too far.
- **Why:** Cinematic views without a scripted path.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both. Side and height use the C library's rand(), whose sequence differs by library.
- **At 30, 60 and 144 fps:** Close at 30, 60 and 144 fps; there is no cap, so a frame of 1 s closes the whole gap.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Different swoop speed.
- **Must stay the same:** The 6 s and 10 s timers, distance rule and pull rate.
- **How to prove it:** Fixed random values: position 1 cm over 20 s.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/camera/FlyByCamera.cpp:22-23,70-160
- **Recommendation:** keep.

### <a name="keep-91"></a>KEEP-91: Structure placement view

**Still makes sense: partly** · Experience

- **What it does:** A view from 50 m up, pitched almost straight down, with terrain detail thresholds set to 1 and 12. It can move up to 32 m from the player.
- **Why:** Players must read exact ground shape and plot borders.
- **Basis for the reason:** inferred
- **Does the reason still hold:** The view is part of the feature. The detail numbers look like a cost choice for that time; HD's normal terrain thresholds are 8 and 22.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Placing a house somewhere the server refuses.
- **Must stay the same:** Height, pitch, grid size and which tiles are valid.
- **How to prove it:** Same plot list valid and invalid as native; camera pose 1 mm.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/camera/StructurePlacementCamera.cpp:41-42,289-292,390-391
- **Recommendation:** keep; the detail numbers may only be raised after a picture comparison.

### <a name="keep-145"></a>KEEP-145: Structure placement view pans 2 m per frame

**Still makes sense: no** · Experience · [Question 1](README.md#decisions-for-akilleez)

- **What it does:** While a direction is held, or the cursor is at the screen edge, the view moves 2 m each frame, up to 32 m from the player.
- **Why:** No comment. The function is given the frame time but does not use it for this.
- **Basis for the reason:** reason unknown
- **Does the reason still hold:** Same code. The pan follows the frame rate directly. Not in the first report.
- **At 30, 60 and 144 fps:** 60 m a second at 30 fps, 120 at 60, 288 at 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Slower panning when placing a house at low frame rates.
- **Modern way:** follow real time; see Question 1 in “Decisions for Akilleez”
- **Must stay the same:** 2 m per frame until Akilleez decides; the 32 m limit.
- **How to prove it:** Held key for 0.25 s at three rates against native: 1 mm.
- **Effort:** S
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/camera/StructurePlacementCamera.cpp:366-380
- **Recommendation:** ask Akilleez: part of the one frame-rate question (Question 1). Modern way: follow real time; see Question 1 in “Decisions for Akilleez”.

## Movement and network smoothing

### <a name="keep-17"></a>KEEP-17: Player speed, slope and turning

**Still makes sense: yes** · Experience

- **What it does:** Constant acceleration, slope modifier, turn ramp by frame time, and speed limited to what the server allows.
- **Why:** The server checks movement, so the client keeps to its speed.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both; server unchanged.
- **At 30, 60 and 144 fps:** Runs on the world clock, so covers 1%, 4% and 13.6% less ground at 30, 60 and 144 steady fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Different running feel, or being pulled back by the server.
- **Must stay the same:** All constants and the server speed limit.
- **How to prove it:** Fixed input replay: end position within 1 cm over 30 s at each frame rate. No test found.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/PlayerCreatureController.cpp:243-273,903-915,994-1004
- **Recommendation:** keep.

### <a name="keep-18"></a>KEEP-18: Position messages every 0.2 s, reliable every 4 s

**Still makes sense: partly** · Limit

- **What it does:** Player and ship send position five times a second, with a guaranteed one every four seconds.
- **Why:** Keeps traffic low while other clients predict the motion.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Bandwidth allows more, but the server and other clients are built around this rate.
- **At 30, 60 and 144 fps:** The send waits for a frame: the real gap rounds up to the next frame.
- **Original and HD:** HD changes a cited file; this rule was not compared line by line
- **If it changed, a player would notice:** Jerkier or refused movement for others.
- **Must stay the same:** Both intervals and which message is reliable.
- **How to prove it:** Count sent messages in a scripted minute: 300 +/- 2 moving. No test found.
- **Risk:** high if changed
- **Where:** PlayerCreatureController.cpp:178-179; CL/clientGame/src/shared/controller/PlayerShipController.cpp (same values)
- **Recommendation:** keep (server unchanged).

### <a name="keep-19"></a>KEEP-19: Other characters: corrections and stopping

**Still makes sense: yes** · Experience

- **What it does:** Stop within 0.25 m, warp when stuck 0.5 s, 4.5 m height rule, and a distance limit from the template or three runs.
- **Why:** The 4.5 m height rule is explained by player height and compact buildings.
- **Basis for the reason:** stated (height); others reason unknown
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD changes some of the cited code; the rule described is the HD one
- **If it changed, a player would notice:** More popping, sliding or walking in place.
- **Must stay the same:** All limits.
- **How to prove it:** Replay of recorded remote positions: warp count equal and path within 1 cm. No test found.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/RemoteCreatureController.cpp:60-130,440-520
- **Recommendation:** keep.

### <a name="keep-20"></a>KEEP-20: Stopping slows by a quarter per frame

**Still makes sense: partly** · Experience · [Question 1](README.md#decisions-for-akilleez)

- **What it does:** When a remote creature has reached its goal exactly and should stand still, speed is multiplied by 0.75 each frame. Normal slowing is already time based.
- **Why:** The comment says the numbers trade running in place against sliding.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same code. At browser rates creatures run in place for longer.
- **At 30, 60 and 144 fps:** Half speed in 80 ms at 30, 40 ms at 60, 17 ms at 144, 201 ms at 12 fps, before normal deceleration.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Feet running in place, or bodies sliding.
- **Modern way:** follow real time; see Question 1 in “Decisions for Akilleez”
- **Must stay the same:** 0.75 per frame until Akilleez decides.
- **How to prove it:** Stop replay at three rates against native, 1e-4 m/s.
- **Risk:** high if changed
- **Owner or related work:** [PORT-135](browser-port-and-network.md#port-135) refers here
- **Where:** RemoteCreatureController.cpp:64,482-486
- **Recommendation:** ask Akilleez: part of the one frame-rate question (Question 1). Modern way: follow real time; see Question 1 in “Decisions for Akilleez”. Existing work: [PORT-135](browser-port-and-network.md#port-135) refers here.

### <a name="keep-21"></a>KEEP-21: Walk-cycle speed of others is averaged per frame

**Still makes sense: partly** · Experience · [Question 1](README.md#decisions-for-akilleez)

- **What it does:** The walk-cycle speed keeps 80% (players) or 98% (others) of its old value each frame; stopped keeps 30%. It does not move the creature, and mounts with a rider skip it.
- **Why:** Hides uneven network updates. The code gives no reason for the figures.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same code; the frame rate sets the smoothing time.
- **At 30, 60 and 144 fps:** Others: half-way in 1144 ms at 30, 572 ms at 60, 238 ms at 144, 2859 ms at 12 fps. Players: 104, 52, 22 and 259 ms.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Feet sliding or running in place; the creature's position is not affected.
- **Modern way:** follow real time; see Question 1 in “Decisions for Akilleez”
- **Must stay the same:** The factors per frame until Akilleez decides.
- **How to prove it:** Speed-step replay at 30, 60 and 144 fps against native, 1e-4.
- **Risk:** high if changed
- **Owner or related work:** [PORT-135](browser-port-and-network.md#port-135) refers here
- **Where:** CL/clientGame/src/shared/controller/RemoteCreatureController.cpp:97-101,502-518
- **Recommendation:** ask Akilleez: part of the one frame-rate question (Question 1). Modern way: follow real time; see Question 1 in “Decisions for Akilleez”. Existing work: [PORT-135](browser-port-and-network.md#port-135) refers here.

### <a name="keep-22"></a>KEEP-22: Remote ship path between two updates

**Still makes sense: yes** · Experience

- **What it does:** The path is a curve through four points: start, 0.1 m along the start velocity, 0.1 m before the end along the end velocity, and end. Rotation blends evenly.
- **Why:** The comment lists the four points; the code uses 0.1 m of direction, not the full velocity the comment suggests. The reason for 0.1 is not given.
- **Basis for the reason:** stated (curve); reason for 0.1 unknown
- **Does the reason still hold:** Same in both. First report called the 0.1 an error blend; that was wrong, found by the PORT audit and confirmed here.
- **At 30, 60 and 144 fps:** Position depends on time along the curve, not on frames.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Different curve between updates.
- **Must stay the same:** The four points and 0.1 m.
- **How to prove it:** Positions for fixed start, end and velocities at 20 times: 1 mm.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/deadReckoning/DeadReckoningModelOmniDirectional.cpp:30-65
- **Recommendation:** keep.

### <a name="keep-23"></a>KEEP-23: Flying creatures catch up over 150 ms

**Still makes sense: yes** · Experience

- **What it does:** HD smooths corrections of airborne patrols over 150 ms.
- **Why:** A comment describes the catch-up.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same for both.
- **At 30, 60 and 144 fps:** Time based.
- **Original and HD:** Original has no such block. HD is the reference.
- **If it changed, a player would notice:** Jerky flying patrols.
- **Must stay the same:** 150 ms and the acceleration bypass.
- **How to prove it:** Replay, 1 cm.
- **Risk:** high if changed
- **Where:** RemoteCreatureController.cpp (airbornePatrol block; HD only)
- **Recommendation:** keep.

### <a name="keep-24"></a>KEEP-24: Hover vehicle lean, pitch and height

**Still makes sense: yes** · Experience

- **What it does:** Lean, pitch and height blend by frame time with factors 2, 3 and 4, look ahead at the ground, and level out at low speed. Vehicle data can override the values.
- **Why:** Gives each vehicle its handling and stops it cutting into slopes.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** First-order blend with a limit of one: small differences between 30, 60 and 144 fps; pitch rises fully in one frame at 6 fps or less. Acceleration and turn rate are measured over one frame, so uneven frames add noise.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Vehicles feel heavier, lighter or dip into ground.
- **Must stay the same:** Default factors, the per-vehicle customisation values and the order: blend, test ground, blend again.
- **How to prove it:** Fixed route replay: roll and pitch 1e-3 rad, height 1 mm. No test found.
- **Risk:** high if changed
- **Where:** SL/sharedGame/src/shared/object/VehicleHoverDynamics.cpp (constructor and alter)
- **Recommendation:** keep.

### <a name="keep-25"></a>KEEP-25: Collision splits long moves

**Still makes sense: yes** · Experience

- **What it does:** Movement is cut into segments before testing; overlapping creatures are pushed apart at 8 m/s.
- **Why:** Stops fast movers passing through walls.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both; collision\_twist\_test guards one compiler-related case.
- **At 30, 60 and 144 fps:** Longer frames make longer moves, so the segment count rises.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Walking through walls, or being pushed differently.
- **Must stay the same:** Segment rule, push speed and contact order.
- **How to prove it:** app/tests/collision\_twist\_test, plus route replay within 1 mm.
- **Risk:** high if changed
- **Where:** SL/sharedCollision/src/shared/core/CollisionWorld.cpp:596-712,790-820
- **Recommendation:** keep.

### <a name="keep-26"></a>KEEP-26: Newly placed objects may float briefly

**Still makes sense: yes** · Experience

- **What it does:** An object without ground is held until floor or terrain appears or a timeout passes.
- **Why:** Ground may load after the object.
- **Basis for the reason:** inferred
- **Does the reason still hold:** More relevant in the browser, where data arrives later.
- **At 30, 60 and 144 fps:** Uses real milliseconds.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Characters falling under the world at load.
- **Must stay the same:** Timeout and what ends it.
- **How to prove it:** Load a cell with delayed floor data: settle time within one frame of native.
- **Risk:** high if changed
- **Where:** SL/sharedCollision/src/shared/core/Footprint.cpp:1462-1544
- **Recommendation:** keep.

### <a name="keep-92"></a>KEEP-92: Bodies tilt to a slope by a quarter per frame

**Still makes sense: partly** · Experience · [Question 1](README.md#decisions-for-akilleez)

- **What it does:** Creatures that lie on or ride over ground turn a quarter of the remaining way to the slope each frame, and snap when nearly there.
- **Why:** Hides jumps between terrain triangles. No comment gives the reason or the rate.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same code. At a low frame rate mounts and creatures tilt later than the ground under them. Not in the first report.
- **At 30, 60 and 144 fps:** Half-way in 80 ms at 30, 40 at 60, 17 at 144, 201 at 12 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Mounts dipping into or floating over slopes for longer.
- **Modern way:** follow real time; see Question 1 in “Decisions for Akilleez”
- **Must stay the same:** A quarter per frame until Akilleez decides; the snap limits 0.005 and 0.0005.
- **How to prove it:** Tilt curve across a fixed slope change at three rates against native: 1e-4 rad.
- **Effort:** S
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/CreatureController.cpp:389-411
- **Recommendation:** ask Akilleez: part of the one frame-rate question (Question 1). Modern way: follow real time; see Question 1 in “Decisions for Akilleez”.

### <a name="keep-93"></a>KEEP-93: Long moves are tested in 2 m pieces

**Still makes sense: yes** · Experience

- **What it does:** A move is cut into 2 m pieces for collision. Very long moves only warn: the player is not warped back.
- **Why:** The comment says warping the player would let people cheat their way into bad places.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both; the server also checks movement.
- **At 30, 60 and 144 fps:** Pieces per frame rise as frames get longer.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Passing through walls, or getting stuck.
- **Must stay the same:** 2 m pieces and the no-warp rule.
- **How to prove it:** Walk list through doors and thin walls at 12, 30, 60 and 144 fps: same end cell, 1 cm.
- **Risk:** high if changed
- **Where:** SL/sharedCollision/src/shared/core/CollisionWorld.cpp:637-672
- **Recommendation:** keep.

### <a name="keep-94"></a>KEEP-94: Collision maths precision was raised only on 32-bit

**Still makes sense: no** · Limit

- **What it does:** The 32-bit client switched the processor to its longest precision during collision. 64-bit code has no such switch.
- **Why:** The comment says only the older floating-point unit has a selectable precision.
- **Basis for the reason:** stated
- **Does the reason still hold:** The 64-bit HD client and the browser both use ordinary single and double precision. The original 32-bit client may differ slightly at edges.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD changes some of the cited code; the rule described is the HD one
- **If it changed, a player would notice:** Rare snag differences at edges against the original client.
- **Must stay the same:** Results equal to the 64-bit HD client, which is the reference.
- **How to prove it:** Contact list from a scripted walk: same contacts, 1 mm.
- **Risk:** high if changed
- **Where:** SL/sharedCollision/src/shared/core/CollisionWorld.cpp:477-482
- **Recommendation:** keep as it is on 64-bit.

### <a name="keep-95"></a>KEEP-95: Doors open while touched within one frame

**Still makes sense: yes** · Experience

- **What it does:** A door counts as touched if the last touch was no more than one frame ago, then opens and closes by time.
- **Why:** A to-do note by the authors says it should be time based instead.
- **Basis for the reason:** stated
- **Does the reason still hold:** Works at any steady rate, because the touch repeats every frame.
- **At 30, 60 and 144 fps:** Movement is time based; the touch test is not affected at 30, 60 or 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Doors flickering or closing on the player.
- **Must stay the same:** Opening and closing times from data.
- **How to prove it:** Door position over time at three rates: one frame.
- **Risk:** high if changed
- **Where:** SL/sharedCollision/src/shared/core/DoorHelper.cpp:28-65
- **Recommendation:** keep.

## Ships

### <a name="keep-27"></a>KEEP-27: Held throttle key moves the throttle each frame

**Still makes sense: no** · Experience · [Question 1](README.md#decisions-for-akilleez)

- **What it does:** After 0.2 s the held key adds at least 0.002 to throttle every frame, with a slowly rising step (0.015 per second).
- **Why:** The delay separates taps from holds. The step rises with time but is applied once per frame.
- **Basis for the reason:** counted (code); reason unknown
- **Does the reason still hold:** Same code; the browser's lower rate makes the throttle slower.
- **At 30, 60 and 144 fps:** Minimum 0.06 a second at 30, 0.12 at 60, 0.288 at 144, 0.024 at 12 fps, plus the rising part.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Full throttle takes much longer at low frame rates.
- **Modern way:** follow real time; see Question 1 in “Decisions for Akilleez”
- **Must stay the same:** Per-frame step until Akilleez decides; the 0.05 tap step.
- **How to prove it:** Held key for 1 s at each rate against native, 1e-5 of throttle. No test found.
- **Effort:** S
- **Risk:** high if changed
- **Where:** PlayerShipController.cpp:102-105,400-412; SL/sharedInputMap/src/shared/InputMap.cpp:1018-1066
- **Recommendation:** ask Akilleez: part of the one frame-rate question (Question 1). Modern way: follow real time; see Question 1 in “Decisions for Akilleez”.

### <a name="keep-28"></a>KEEP-28: Ship corrections from the server

**Still makes sense: yes** · Experience

- **What it does:** Position and rotation close on the server state at 2 per second.
- **Why:** Hides server corrections.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Nearly the same at 30 to 144 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Snapping or drifting ships.
- **Must stay the same:** Factor 2 and its limit.
- **How to prove it:** Correction replay, 1 cm.
- **Risk:** high if changed
- **Where:** PlayerShipController.cpp:743-749; CL/clientGame/src/shared/controller/RemoteShipController.cpp:208
- **Recommendation:** keep.

### <a name="keep-29"></a>KEEP-29: Autopilot, zone edges and turrets

**Still makes sense: yes** · Experience

- **What it does:** Autopilot distances, 400 and 800 m edge zones, and turret turning time are constants.
- **Why:** Tuned play values.
- **Basis for the reason:** reason unknown
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Different follow distance or edge warning.
- **Must stay the same:** The values.
- **How to prove it:** Constant check and scripted follow, 0.1 m.
- **Risk:** high if changed
- **Where:** PlayerShipController.cpp:107-114; CL/clientGame/src/shared/object/ShipObject.cpp:1178
- **Recommendation:** keep.

### <a name="keep-30"></a>KEEP-30: Ship approach speed assumes a frame within 0.1 s

**Still makes sense: partly** · Experience

- **What it does:** Near a target the requested speed is limited to what reaches it in 0.1 s.
- **Why:** The comment says a slow frame could miss the target, and that slower than 0.1 s would not look smooth anyway.
- **Basis for the reason:** stated
- **Does the reason still hold:** Holds natively. A browser below 10 fps can overshoot.
- **At 30, 60 and 144 fps:** Holds at 30, 60 and 144; breaks below 10 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Autopilot overshooting its point.
- **Must stay the same:** The 0.1 s limit.
- **How to prove it:** Compare the returned limit with native for a list of speeds, exact.
- **Risk:** high if changed
- **Where:** PlayerShipController.cpp:1325-1328
- **Recommendation:** keep.

### <a name="keep-31"></a>KEEP-31: Atmospheric flight stays in the world cell

**Still makes sense: yes** · Experience

- **What it does:** HD keeps a flying ship in the world cell when its transform is applied.
- **Why:** Needed for flight over planets.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD only. HD is the reference.
- **If it changed, a player would notice:** Ship vanishing or drawn in the wrong place.
- **Must stay the same:** The cell rule.
- **How to prove it:** Flight replay: cell is the world cell every frame.
- **Risk:** high if changed
- **Where:** PlayerShipController.cpp / ShipController.cpp applyShipTransform (HD only)
- **Recommendation:** keep.

### <a name="keep-85"></a>KEEP-85: Ship turning and speed build up in straight lines

**Still makes sense: yes** · Experience

- **What it does:** Turn rates and speed move toward control x maximum by acceleration x time; speed has its own slowing rate. Then yaw, pitch and roll are applied, in that order.
- **Why:** A simple model that the client can run ahead and the server can check.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both builds. Newer flight maths would change how every ship handles.
- **At 30, 60 and 144 fps:** Time based on the world clock, so it inherits [KEEP-01](#keep-01). Order-of-steps error is small at 30 and above.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Ships feel heavier or lighter, or are pulled back by the server.
- **Must stay the same:** Rates from ship data, the separate slowing rate, the yaw-pitch-roll order and the limits.
- **How to prove it:** Replay against native with the same inputs and frame-time list: position 1 cm, rotation 1e-4 rad after 30 s. No test found.
- **Risk:** high if changed
- **Where:** SL/sharedGame/src/shared/dynamics/ShipDynamicsModel.cpp (updateAxis and model update)
- **Recommendation:** keep.

### <a name="keep-86"></a>KEEP-86: Ship sideslip comes from ship data

**Still makes sense: yes** · Experience

- **What it does:** With no slide value the ship flies exactly where it points. Otherwise the new direction is added to the old velocity by slide x time and capped to the speed.
- **Why:** Lets each chassis drift by its own amount.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** The added step is larger on long frames; compare at each rate.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Ships drift more or less in turns.
- **Must stay the same:** The formula, the cap and the special case at zero.
- **How to prove it:** Turn replay for three slide values: 1 cm.
- **Risk:** high if changed
- **Where:** SL/sharedGame/src/shared/dynamics/ShipDynamicsModel.cpp (slide block)
- **Recommendation:** keep.

### <a name="keep-87"></a>KEEP-87: Guns fire after the ship's final position

**Still makes sense: yes** · Experience

- **What it does:** Weapons fire once the frame's transform is settled; the last server state is copied and predicted forward for corrections.
- **Why:** Shots must leave from where the ship is drawn.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** An order mistake costs one frame of travel, largest at low rates.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Shots appear beside the guns.
- **Must stay the same:** The order inside the update.
- **How to prove it:** Trace muzzle position against ship transform in the same frame: 1 mm.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/PlayerShipController.cpp:612-692 and the end of realAlter
- **Recommendation:** keep.

### <a name="keep-88"></a>KEEP-88: Mouse flying, dead zone and stick curve

**Still makes sense: yes** · Experience

- **What it does:** The cursor's distance from the screen centre steers the ship: 4 pixel dead zone, full turn at half the zone size. The stick has a dead zone (at most 0.9) and a power curve.
- **Why:** Gives fine control near the centre without drift.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both. The browser must deliver the same cursor position and recentring.
- **At 30, 60 and 144 fps:** Position based, so not tied to frame rate.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Twitchy or dull steering.
- **Must stay the same:** The dead zones, the curve and the plus or minus 1 limits.
- **How to prove it:** Table of cursor and stick values through the function: 1e-6. app/tests/joystick\_test covers device input, not this curve.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/PlayerShipController.cpp:82,118-138,622-665
- **Recommendation:** keep.

### <a name="keep-89"></a>KEEP-89: Auto-level and autopilot give way to the pilot

**Still makes sense: yes** · Experience

- **What it does:** Autopilot stops when a control passes 0.25; auto-level needs every control at zero and a timer. Turning on the booster also stops autopilot.
- **Why:** The comments say steering need only be near neutral for autopilot, and that auto-level is pickier.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** Decided per frame; at most one frame later.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Autopilot dropping out, or ships rolling level against the pilot's wish.
- **Must stay the same:** The 0.25 limit, the zero test and the timer.
- **How to prove it:** Input table: engage and release on the same frame as native.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/PlayerShipController.cpp:107-111,668-692
- **Recommendation:** keep.

## Animation

### <a name="keep-32"></a>KEEP-32: Animations blend over 0.25 s

**Still makes sense: yes** · Experience

- **What it does:** Default blend between clips is 0.25 s; actions may set their own.
- **Why:** Avoids popping between poses. The number has no comment.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Time based on the world clock ([KEEP-01](#keep-01)).
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Snappier or mushier motion.
- **Must stay the same:** 0.25 s and data overrides.
- **How to prove it:** animation\_nextgen\_test does not cover this; needs a pose dump at fixed times, 1e-4.
- **Risk:** high if changed
- **Where:** CL/clientSkeletalAnimation/src/shared/core/ConfigClientSkeletalAnimation.cpp:144
- **Recommendation:** keep.

### <a name="keep-33"></a>KEEP-33: At most three clip changes in one update

**Still makes sense: yes** · Experience

- **What it does:** A track may advance through three animations per frame.
- **Why:** Stops an endless loop caused by bad data.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same in both; reached more often at low frame rates.
- **At 30, 60 and 144 fps:** Can only lose time when three clips fit in a frame.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Combos of short clips fall behind on slow frames.
- **Must stay the same:** The limit of three and what happens to leftover time.
- **How to prove it:** Short-clip replay with 100 ms frames: same clip index and time as native.
- **Risk:** high if changed
- **Where:** CL/clientSkeletalAnimation/src/shared/controller/TrackAnimationController\_Track.cpp:35,143
- **Recommendation:** keep.

### <a name="keep-34"></a>KEEP-34: Footsteps and effects come from animation messages

**Still makes sense: yes** · Experience

- **What it does:** Animation frames send messages that start sounds and effects, some at a named point on the body.
- **Why:** Keeps sound and effects on the exact pose.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Clang and MSVC read one line differently; already found and handled as UB-01.
- **At 30, 60 and 144 fps:** Sent at the first frame past the mark: up to 33 ms late at 30, 7 ms at 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Missing steps or misplaced effects.
- **Must stay the same:** Every message, once, in order, at its point.
- **How to prove it:** hpevent\_test (logs/perf-fanout/ub), exact list.
- **Risk:** high if changed
- **Owner or related work:** perf-fanout ub (UB-01)
- **Where:** TrackAnimationController\_Track.cpp; CL/clientGame/src/shared/animation/GameAnimationMessageCallback.cpp:338
- **Recommendation:** keep. Existing work: perf-fanout ub (UB-01).

### <a name="keep-35"></a>KEEP-35: Unseen characters stop choosing new animations after 30 frames

**Still makes sense: partly** · Limit

- **What it does:** If not drawn for more than 30 frames, new action animations are skipped.
- **Why:** Saves work for characters nobody sees.
- **Basis for the reason:** inferred
- **Does the reason still hold:** The saving is still useful; counting frames makes the delay depend on frame rate.
- **At 30, 60 and 144 fps:** 1 s at 30, 0.5 s at 60, 0.21 s at 144, 2.5 s at 12 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** A character seen in an old pose on turning round.
- **Must stay the same:** Pose when a character comes into view.
- **How to prove it:** Turn-around replay: first visible pose against native.
- **Risk:** high if changed
- **Where:** CL/clientSkeletalAnimation/src/shared/animation/ActionGeneratorSkeletalAnimation.cpp:82; ConfigClientSkeletalAnimation.cpp:136
- **Recommendation:** keep; a time-based count is a question for Akilleez.

### <a name="keep-36"></a>KEEP-36: Character meshes kept for a number of frames

**Still makes sense: no** · Limit

- **What it does:** Unused mesh parts are freed after 450, 900 or 9000 frames depending on memory.
- **Why:** Written for 256 and 512 MB machines at 15 fps; above that it is meant to be about unlimited.
- **Basis for the reason:** stated
- **Does the reason still hold:** Both builds have more memory, so the 9000 case applies: 62 s at 144 fps, 300 s at 30.
- **At 30, 60 and 144 fps:** 9000 frames: 300 s at 30, 150 s at 60, 62.5 s at 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** A hitch when a character returns.
- **Modern way:** time-based keep
- **Must stay the same:** Picture unchanged when the mesh is rebuilt.
- **How to prove it:** Same scene before and after a rebuild: pixel equal.
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Where:** ConfigClientSkeletalAnimation.cpp:81-86; CL/clientSkeletalAnimation/src/shared/appearance/SkeletalAppearance2.cpp:4361
- **Recommendation:** modernise: use time or memory, not frames. Modern way: time-based keep.

### <a name="keep-37"></a>KEEP-37: Head turning limits

**Still makes sense: yes** · Experience

- **What it does:** Look-at yaw is limited to 70 degrees, pitch to 60, speed to 600 degrees a second.
- **Why:** Keeps necks believable.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Stiff or owl-like heads.
- **Must stay the same:** The three values.
- **How to prove it:** Pose dump for a moving target, 1e-4 rad.
- **Risk:** high if changed
- **Where:** ConfigClientSkeletalAnimation.cpp:97-99
- **Recommendation:** keep.

### <a name="keep-38"></a>KEEP-38: Character detail by screen size

**Still makes sense: partly** · Limit

- **What it does:** Detail steps at 5, 10 and 20% of the screen; not drawn under 1%; simpler skinning tiers exist.
- **Why:** Limits skinning cost in crowds.
- **Basis for the reason:** inferred
- **Does the reason still hold:** HD switches the crowd manager off, so characters keep their detail.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** Original default: crowd manager on. Shipped HD: off. HD is the reference.
- **If it changed, a player would notice:** Blocky characters nearby.
- **Must stay the same:** HD setting: manager off; never lower detail.
- **How to prove it:** Config census plus same-camera screenshot, pixel equal.
- **Risk:** high if changed
- **Where:** ConfigClientSkeletalAnimation.cpp:88-95,131-134; app/cfg/hd-v29/user.cfg (lodManagerEnable 0)
- **Recommendation:** keep HD values.

### <a name="keep-39"></a>KEEP-39: Body shape and creature scale

**Still makes sense: yes** · Experience

- **What it does:** Creature size comes from server scale and body data comes from customisation values and blend shapes.
- **Why:** Players chose these shapes and the server stores them.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Skinning has an existing native comparison.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Characters look like someone else.
- **Must stay the same:** Scale, saddle scale and every blend value.
- **How to prove it:** skin\_parity\_test: 4\*eps\*sum of terms. Bone and blend dump for sample species still needed.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/object/CreatureObject.cpp:679,2446,3084,5516; CL/clientSkeletalAnimation
- **Recommendation:** keep.

### <a name="keep-40"></a>KEEP-40: Thrown sword is tested once per frame

**Still makes sense: partly** · Experience

- **What it does:** The return check looks at distance only at each frame.
- **Why:** A comment says choppy frame rates can let it come too close.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same code; the weak spot shows more at browser rates.
- **At 30, 60 and 144 fps:** Worse as frames get longer.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Sword passes through the hand.
- **Must stay the same:** Path and catch time.
- **How to prove it:** Throw replay at 30 fps against native, 1 cm.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/playback/ThrowSwordAction.cpp:644,722,779
- **Recommendation:** keep; swept test is a question for Akilleez.

### <a name="keep-137"></a>KEEP-137: Animation priority and shared blends

**Still makes sense: yes** · Experience

- **What it does:** Named priority groups from data decide which animation owns each bone; changes blend in both directions from where they are.
- **Why:** Lets the upper body act while the legs walk.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** Time based on the world clock.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Arms or legs snapping.
- **Must stay the same:** The data file, the bone rule and reversing a blend midway.
- **How to prove it:** Pose dump for walk plus action at fixed times: 1e-4.
- **Risk:** high if changed
- **Where:** CL/clientSkeletalAnimation/src/shared/animation/AnimationPriorityMap.cpp:34-95; CL/clientSkeletalAnimation/src/shared/animation/BasePriorityBlendAnimation.cpp:63-150
- **Recommendation:** keep.

### <a name="keep-138"></a>KEEP-138: Idle actions at random times

**Still makes sense: yes** · Experience

- **What it does:** Idle fidgets start after a random time and are chosen by weight from data.
- **Why:** Crowds do not move in step.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both; the sequence need not match.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Too busy or lifeless crowds.
- **Must stay the same:** Time limits and weights.
- **How to prove it:** 10000 draws: shares within 2%.
- **Risk:** high if changed
- **Where:** CL/clientSkeletalAnimation/src/shared/animation/ActionGeneratorSkeletalAnimationTemplate.cpp:204-216
- **Recommendation:** keep.

## Particles and effects

### <a name="keep-41"></a>KEEP-41: Particle step limits

**Still makes sense: yes** · Art

- **What it does:** Effects accept at most 2 s and are advanced in steps of up to 0.25 s; unseen endless effects pause.
- **Why:** Bounds catch-up work after a stall.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Ordinary frames are one step.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Smoke bursts or empty chimneys after a stall.
- **Must stay the same:** 2 s, 0.25 s, 20 s and the loop rule.
- **How to prove it:** Particle count per 100 ms with a fixed seed, exact. No test found.
- **Risk:** high if changed
- **Where:** CL/clientParticle/src/shared/ParticleEffectAppearance.cpp:286-360
- **Recommendation:** keep.

### <a name="keep-42"></a>KEEP-42: Particle motion uses simple per-step maths

**Still makes sense: yes** · Art

- **What it does:** Speed and gravity are added once per update; new particles are aged by a random part of the frame.
- **Why:** Random ageing avoids visible bands of particles.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both; a GPU version must copy the steps, not solve the curve exactly.
- **At 30, 60 and 144 fps:** Paths differ slightly by frame time; emission per second stays level.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Fountains, sparks and smoke change shape.
- **Must stay the same:** Integration order and emission count.
- **How to prove it:** Particle state dump for the same frame list and random list, 1e-4.
- **Risk:** high if changed
- **Where:** CL/clientParticle/src/shared/ParticleEmitter.cpp:1769,2670-2745
- **Recommendation:** keep.

### <a name="keep-43"></a>KEEP-43: Random direction change scaled by current frame rate

**Still makes sense: partly** · Art

- **What it does:** The chance to change direction is taken from the present frame rate.
- **Why:** Keeps the average number of changes per second level.
- **Basis for the reason:** counted
- **Does the reason still hold:** The C random function differs between the native and browser libraries, so exact paths differ; the average should match.
- **At 30, 60 and 144 fps:** Compensated on average; a frame hitch disturbs it.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Insects and embers twitch more or less.
- **Must stay the same:** Average interval between changes.
- **How to prove it:** Mean over 10,000 particles within 2% at 30, 60 and 144 fps.
- **Risk:** high if changed
- **Where:** ParticleEmitter.cpp:2412-2415
- **Recommendation:** keep.

### <a name="keep-44"></a>KEEP-44: Weapon trail fades by a quarter per update

**Still makes sense: partly** · Art · [Question 1](README.md#decisions-for-akilleez)

- **What it does:** A stopped swoosh slows by 0.75 each update.
- **Why:** No comment.
- **Basis for the reason:** reason unknown
- **Does the reason still hold:** Same code; trails last longer at low rates.
- **At 30, 60 and 144 fps:** Half in 80 ms at 30, 40 at 60, 17 at 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Longer or shorter weapon trails.
- **Modern way:** follow real time; see Question 1 in “Decisions for Akilleez”
- **Must stay the same:** 0.75 per update until Akilleez decides.
- **How to prove it:** Width and length over time at three rates against native, 1e-4.
- **Risk:** high if changed
- **Where:** CL/clientParticle/src/shared/SwooshAppearance.cpp:915,937,945
- **Recommendation:** ask Akilleez: part of the one frame-rate question (Question 1). Modern way: follow real time; see Question 1 in “Decisions for Akilleez”.

### <a name="keep-45"></a>KEEP-45: Impossible facing test in particles

**Still makes sense: no** · Art

- **What it does:** One upward-direction test can never be true, so its branch does not run.
- **Why:** A coding slip in the original.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both. Correcting it would change shipped effects.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Some effects would turn differently.
- **Must stay the same:** The branch stays unused.
- **How to prove it:** Source check.
- **Risk:** high if changed
- **Where:** ParticleEmitter.cpp (upVector check)
- **Recommendation:** keep.

### <a name="keep-134"></a>KEEP-134: Lightning changes shape 12 times a second

**Still makes sense: yes** · Art

- **What it does:** A bolt picks a new shape every 1/12 s and moves toward it in steps of at most 0.03 s. Frames of 1 s or more are skipped.
- **Why:** The comment says the look breaks when large steps are fed in.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both. Shapes use the C library's rand(), so the sequence differs but not the look.
- **At 30, 60 and 144 fps:** One shape change at most per frame, so below 12 fps the flicker slows. Small step differences: one step of 0.033 becomes two at 30 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Stiff or wild lightning.
- **Must stay the same:** 12 per second and the 0.03 s step.
- **How to prove it:** Bolt points with fixed shape choices at 30, 60 and 144 fps: within 5% of the bolt's width.
- **Risk:** high if changed
- **Where:** CL/clientParticle/src/shared/LightningAppearance.cpp:630-720
- **Recommendation:** keep.

### <a name="keep-135"></a>KEEP-135: Holograms flicker by frame

**Still makes sense: partly** · Art

- **What it does:** Hologram people switch between two colours every frame. A blank frame appears at random: 1 in 31, 121 or 481 by quality.
- **Why:** Imitates a poor signal. No comment on the rate.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same code. The share of blank frames is the same at every rate; the flicker is slower and coarser at 30 fps. Not in the first report.
- **At 30, 60 and 144 fps:** Colour pairs per second: 15 at 30 fps, 30 at 60, 72 at 144. Blank frames at the worst quality: 1.0, 1.9 and 4.6 a second.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** A calmer or harsher hologram.
- **Must stay the same:** The switch each frame, the three chances and the three colour sets.
- **How to prove it:** Count colours and blanks over 10000 frames: halves within 2%, blanks within 10% of the chance.
- **Risk:** high if changed
- **Where:** CL/clientSkeletalAnimation/src/shared/appearance/SkeletalAppearance2.cpp:174-182,1596-1604,4613-4633
- **Recommendation:** keep per frame: a 60 per second switch cannot be shown at 30 fps, and tying only the blanks to time would double the dark time there.

### <a name="keep-136"></a>KEEP-136: Flags and banners wave by shared made-up wind

**Still makes sense: yes** · Art

- **What it does:** One random wind per session drives all flags and another all banners. Its time moves once per frame however many flags there are.
- **Why:** All flags agree without following the weather.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** Time based.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Flags waving against each other or too fast.
- **Must stay the same:** The ranges and the once-per-frame rule.
- **How to prove it:** Fixed seed: wind list exact.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/FlagController.cpp:48-78; CL/clientGame/src/shared/controller/BannerController.cpp:48-78
- **Recommendation:** keep.

## Space content and seeds

### <a name="keep-46"></a>KEEP-46: Nebula clouds from their id

**Still makes sense: yes** · Experience

- **What it does:** The shared random generator is seeded with the nebula id and places up to 100 sheets.
- **Why:** Every player sees the same cloud without sending it.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Two draws in one expression run in a different order in the browser compiler; found and handled as UB-02.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Players describe different clouds.
- **Must stay the same:** Seed, number and order of draws: angle, then axis.
- **How to prove it:** nebula\_order\_test, exact.
- **Risk:** high if changed
- **Owner or related work:** perf-fanout ub (UB-02)
- **Where:** CL/clientGame/src/shared/space/ClientNebula.cpp:256-330
- **Recommendation:** keep. Existing work: perf-fanout ub (UB-02).

### <a name="keep-47"></a>KEEP-47: Static asteroid fields from a seed

**Still makes sense: yes** · Experience

- **What it does:** Each field has its own seeded generator for position, size, model, attitude and spin.
- **Why:** Client and server must agree where the rocks are.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Function argument order differed in the browser build; the fix is recorded as R2-GU-04.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Rocks turned or spinning differently.
- **Must stay the same:** Seed, number and order of draws: z, y, x in the native build.
- **How to prove it:** asteroid\_order\_test, exact.
- **Risk:** high if changed
- **Owner or related work:** ALL.tsv R2-GU-04
- **Where:** SL/sharedGame/src/shared/space/AsteroidGenerationManager.cpp:382,482,485,549,552
- **Recommendation:** keep. Existing work: ALL.tsv R2-GU-04.

### <a name="keep-48"></a>KEEP-48: Loose asteroids are created a few per frame

**Still makes sense: partly** · Limit · [Question 20](README.md#decisions-for-akilleez)

- **What it does:** At most 20 nearby loose rocks are made each frame.
- **Why:** The comment says it limits stuttering.
- **Basis for the reason:** stated
- **Does the reason still hold:** Still useful; tying it to time would even out both builds.
- **At 30, 60 and 144 fps:** Fill rate follows frame rate: 30 fps takes about 4.8 times as long as 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Space fills in more slowly.
- **Must stay the same:** Final rock count and spread.
- **How to prove it:** Count after 1, 2 and 5 s against native.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/space/ClientAsteroidManager.cpp:118,341
- **Recommendation:** keep; time budget is a question for Akilleez.

### <a name="keep-49"></a>KEEP-49: Ship wreck splits one piece per frame

**Still makes sense: partly** · Limit

- **What it does:** Large wreck pieces are split one at a time.
- **Why:** The comment says one per frame.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Four splits take 133 ms at 30, 67 ms at 60, 28 ms at 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Slower break-up at low rates.
- **Must stay the same:** Pieces, order and final look.
- **How to prove it:** Piece count by time against native.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/object/ShipObjectDestruction.cpp:957
- **Recommendation:** keep.

## World generation

### <a name="keep-50"></a>KEEP-50: Terrain from the planet file and its seeds

**Still makes sense: yes** · Experience

- **What it does:** Height, colour, ground type and plants come from layers with stored seeds and fractals.
- **Why:** A whole planet fits in a small file and the server can compute the same ground.
- **Basis for the reason:** inferred
- **Does the reason still hold:** The maths must give the same bits, or nearly, in both. Fused multiply or a different sine changes heights.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Floating houses, sinking feet, server pull-back.
- **Must stay the same:** Every seed, layer order, clamp and sample position.
- **How to prove it:** Height and ground-type dump of sample chunks per planet: height 1 mm, type exact. No such test found; clock\_matrix\_test is unrelated.
- **Risk:** high if changed
- **Where:** SL/sharedTerrain/src/shared/generator/TerrainGenerator.cpp:1950; AffectorHeight.cpp:332,384; Filter.cpp:318-498; SL/sharedFractal/src/shared/MultiFractal.cpp:74,329
- **Recommendation:** keep.

### <a name="keep-51"></a>KEEP-51: Random number generators

**Still makes sense: yes** · Experience

- **What it does:** A shuffled integer generator and a fast one, both seeded.
- **Why:** Same numbers on every machine.
- **Basis for the reason:** inferred
- **Does the reason still hold:** The fast one uses the C long type: 32 bits natively, 64 in the browser. Values appear equal (inferred).
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** not compared
- **If it changed, a player would notice:** Different plants and rocks for browser players.
- **Must stay the same:** The exact number sequence.
- **How to prove it:** First 1,000,000 values for 100 seeds against native, exact. Still to be written.
- **Risk:** very high if changed
- **Where:** SL/sharedRandom/src/shared (RandomGenerator, FastRandomGenerator)
- **Recommendation:** keep.

### <a name="keep-52"></a>KEEP-52: Plants placed by coordinate hash

**Still makes sense: yes** · Experience

- **What it does:** A hash of world position and the file seeds decides each plant.
- **Why:** A plant is in the same place whenever you return and for everyone.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both; may run on any thread because it does not depend on order.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD draws many more plants and farther; collidable placement must equal the shared rule.
- **If it changed, a player would notice:** Trees move or differ between players; solid trees disagree with the server.
- **Must stay the same:** Hash, seeds and rounding of coordinates.
- **How to prove it:** Plant list for sample chunks: position 1 mm, type exact. No test found.
- **Risk:** high if changed
- **Where:** SL/sharedTerrain (CoordinateHash; ProceduralTerrainAppearanceTemplate.cpp:65-80,909-924); CL/clientTerrain/src/shared/flora
- **Recommendation:** keep.

### <a name="keep-53"></a>KEEP-53: Weather generator seeded by rounded server time

**Still makes sense: unknown** · Experience

- **What it does:** Wind, strength and temperature follow a seed from rounded server time.
- **Why:** Everyone gets the same weather without messages.
- **Basis for the reason:** inferred
- **Does the reason still hold:** No user of the class was found in the native source.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** None as shipped.
- **Must stay the same:** The formula, if it is ever used.
- **How to prove it:** Source check.
- **Risk:** high if changed
- **Where:** SL/sharedUtility/src/shared/SynchronizedWeatherGenerator.cpp:20-42
- **Recommendation:** keep unused code as is.

### <a name="keep-54"></a>KEEP-54: Loot is decided by the server

**Still makes sense: yes** · Experience

- **What it does:** No loot roll was found in the client's shared libraries.
- **Why:** The server owns rewards.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** not compared
- **If it changed, a player would notice:** Fake or missing items.
- **Must stay the same:** The client never rolls or predicts loot.
- **How to prove it:** Source check for new random calls near item creation.
- **Risk:** high if changed
- **Where:** SL/sharedGame (only type names and quest text mention loot)
- **Recommendation:** keep.

### <a name="keep-131"></a>KEEP-131: Ground noise is made in single precision after adding 4096

**Still makes sense: yes** · Art

- **What it does:** Noise adds 4096 to the coordinate before splitting it, which drops low bits. Bias, gain and sine options use the C library's pow, log and sin.
- **Why:** Adding a constant avoids negative indexes; the precision loss is a side effect.
- **Basis for the reason:** inferred
- **Does the reason still hold:** The basic noise uses only plain sums, so it should match. The pow, log and sin results may differ in the last bit between libraries. This is the main risk found by reading for terrain height.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Tiny height differences; larger where a filter switches on a limit.
- **Must stay the same:** Single precision and the 4096 offset.
- **How to prove it:** V-04 and V-05: noise exact; bias, gain and sine compared bit for bit.
- **Risk:** high if changed
- **Where:** SL/sharedFractal/src/shared/MultiFractal.h:170-172; SL/sharedFractal/src/shared/MultiFractal.cpp:30-43,503-530
- **Recommendation:** keep.

### <a name="keep-132"></a>KEEP-132: Every position seeds its own generator

**Still makes sense: yes** · Art

- **What it does:** Ground and plant choices use a hash of the bits of x and z. Older maps use one generator per block, seeded from its corner.
- **Why:** The choice does not depend on the order blocks are made.
- **Basis for the reason:** inferred
- **Does the reason still hold:** The hash reads exact bits, so 0 and -0, or a last-bit difference in x, give another plant. By reading, the block seed stays above -1 for whole-metre corners, so the conversion to unsigned is safe in both compilers.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Different plants and ground variants.
- **Must stay the same:** How x and z are added up, as well as the hash.
- **How to prove it:** V-02 and V-05: exact.
- **Risk:** high if changed
- **Where:** SL/sharedTerrain/src/shared/generator/CoordinateHash.cpp:186-210; SL/sharedTerrain/src/shared/generator/TerrainGenerator.cpp:1943-1951
- **Recommendation:** keep.

## Terrain and draw order

### <a name="keep-55"></a>KEEP-55: Up to four grounds blended with masks

**Still makes sense: yes** · Art

- **What it does:** Each tile mixes its own ground with up to three higher-priority neighbours through quarter, half and three-quarter masks turned to fit.
- **Why:** Gives soft, irregular borders between ground types on a square grid.
- **Basis for the reason:** counted (code); purpose inferred
- **Does the reason still hold:** The mix is the look in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** Original replaces lower layers with the first variant; shipped HD keeps the chosen variants (keepMaterialVariants 1). HD is the reference.
- **If it changed, a player would notice:** Hard tile edges or different ground.
- **Must stay the same:** Which grounds, their priority order, mask and rotation, and nested mixing: ((A,B),C),D.
- **How to prove it:** Same-camera image per ground set: per-channel difference 1/255 at most.
- **Risk:** high if changed
- **Where:** CL/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance\_ClientChunk.cpp:410-625; terrain\_dot3\_ps20\_blend0..3.psh
- **Recommendation:** keep.

### <a name="keep-56"></a>KEEP-56: Four-ground tiles drawn in passes

**Still makes sense: no** · Limit · [Question 11](README.md#decisions-for-akilleez)

- **What it does:** Three grounds fit in one program; the fourth and shiny versions need extra passes.
- **Why:** ps\_2\_0 allows 64 arithmetic instructions; the brief counts 62 used by the three-ground program.
- **Basis for the reason:** counted (by the brief)
- **Does the reason still hold:** Neither build needs the split. The result can change slightly: passes round to 8 bits in between.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** not compared
- **If it changed, a player would notice:** None if exact.
- **Modern way:** one pass with all layers
- **Must stay the same:** The four-ground mixing above, plus fog, glow in alpha, and shine.
- **How to prove it:** Image comparison as above, over all pass variants, with fog on and off.
- **Gain:** not known
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** perf-fanout terrain (regroup held)
- **Where:** logs/perf-fanout/shaders/scan/data/pixel\_program/terrain\_dot3\_ps20\_blend2.psh, blend3.psh, blend3\_pass1.psh, \*\_spec.psh
- **Recommendation:** modernise one shader per tile only if exact; regrouping of layers is held by Akilleez. Modern way: one pass with all layers. Existing work: perf-fanout terrain (regroup held).

### <a name="keep-57"></a>KEEP-57: Ground depth effect

**Still makes sense: yes** · Art

- **What it does:** Each layer shifts its texture by height: (h-0.5)\*0.02 along the view.
- **Why:** Makes flat ground look raised.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** not compared
- **If it changed, a player would notice:** Flat or swimming ground.
- **Must stay the same:** 0.02, the 0.5 centre and one step per layer.
- **How to prove it:** Image comparison, 1/255.
- **Risk:** high if changed
- **Where:** terrain\_dot3.inc
- **Recommendation:** keep.

### <a name="keep-58"></a>KEEP-58: Terrain detail by distance

**Still makes sense: partly** · Limit

- **What it does:** Chunk size grows with distance; HD thresholds are 8 and 22, with far terrain to 8192 m.
- **Why:** Bounds triangle count; edges are stitched to avoid cracks.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Still needed at 8 km in both, but values must not be lowered.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD values are higher than the original defaults. HD is the reference.
- **If it changed, a player would notice:** Hills popping, holes in the ground.
- **Must stay the same:** HD thresholds, stitching and no gaps.
- **How to prove it:** Chunk list for fixed positions, exact; screenshot check for cracks.
- **Risk:** high if changed
- **Where:** ClientProceduralTerrainAppearance\_LevelOfDetail.cpp:103-330,546; app/cfg/hd-v29/remaster\_gfx.cfg
- **Recommendation:** keep.

### <a name="keep-59"></a>KEEP-59: Fixed drawing groups

**Still makes sense: yes** · Art

- **What it does:** Thirteen groups in order: environment, sky objects, terrain, main, blob shadows, early see-through, see-through, below water, water, above water, post-see-through, shadows, last.
- **Why:** See-through things need what is behind them drawn first; water needs a below and an above.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both; also true on any modern renderer.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Glass, water and smoke hiding each other.
- **Must stay the same:** Group order, and each shader's group.
- **How to prove it:** Ordered draw list per scene against native, exact by group.
- **Risk:** high if changed
- **Where:** CL/clientGraphics/src/win32/SetupClientGraphics.cpp:160-215
- **Recommendation:** keep.

### <a name="keep-60"></a>KEEP-60: See-through items sorted far to near by object, stably

**Still makes sense: partly** · Art

- **What it does:** Groups 6 to 10 sort by one squared distance per object; equal distances keep the order added.
- **Why:** A cheap painter's order.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Per-pixel methods are possible but would change the shipped look.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Flickering or swapped smoke, hair and windows.
- **Must stay the same:** Sort key, stable ties and the order of adding.
- **How to prove it:** Draw list, exact order including ties.
- **Risk:** high if changed
- **Where:** ShaderPrimitiveSorter.cpp:353-356,587-590,614-617; SetupClientGraphics.cpp:197-201
- **Recommendation:** keep; no batching across this order.

### <a name="keep-61"></a>KEEP-61: Solid items sorted by shader, not depth

**Still makes sense: partly** · Limit

- **What it does:** Terrain and main groups sort by program, material, buffer and texture. std::sort does not keep ties in order.
- **Why:** Fewer state changes.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Free to reorder in both where depth writes decide the picture; not for decals at equal depth.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD changes some of the cited code; the rule described is the HD one
- **If it changed, a player would notice:** Flicker on decals or signs.
- **Modern way:** batch or front-to-back order
- **Must stay the same:** Final picture, including equal-depth surfaces.
- **How to prove it:** Image comparison, 0 difference outside equal-depth areas; list those.
- **Gain:** not known
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** perf-fanout arch and gpu
- **Where:** ShaderPrimitiveSorter.cpp:280-337,566-568; SetupClientGraphics.cpp:193-196
- **Recommendation:** modernise order if the picture is exact. Modern way: batch or front-to-back order. Existing work: perf-fanout arch and gpu.

### <a name="keep-62"></a>KEEP-62: Objects fade in and cross-fade over one second

**Still makes sense: yes** · Art

- **What it does:** New objects fade for 1 s. A detail change fades the new one in for 0.5 s, then the old one out for 0.5 s.
- **Why:** Never both half transparent at once, so you do not see through the object.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Uses the world clock, so lasts 1.01, 1.04 and 1.16 s at steady 30, 60 and 144 fps.
- **Original and HD:** Original code default: cross-fade off. Shipped HD: on. HD is the reference.
- **If it changed, a player would notice:** Popping trees and houses, or ghostly ones.
- **Must stay the same:** One second, two halves, and the alpha curves.
- **How to prove it:** Alpha over time at three rates against native, 1e-3.
- **Risk:** high if changed
- **Where:** CL/clientObject/src/shared/appearance/DetailAppearance.cpp:735-860; MeshAppearance.cpp:190-205
- **Recommendation:** keep.

### <a name="keep-133"></a>KEEP-133: Finest terrain settings were tied to memory

**Still makes sense: no** · Limit

- **What it does:** The highest allowed detail went from 2 to 8 (near) and 4 to 30 (high) with the memory limit. 64-bit builds always allow the top.
- **Why:** The code picks the limits by memory size.
- **Basis for the reason:** counted
- **Does the reason still hold:** No longer a limit on 64-bit. The browser's wasm64 build should take the same branch; that was read from the condition, not checked in a build.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD changes some of the cited code; the rule described is the HD one
- **If it changed, a player would notice:** Lower terrain detail.
- **Must stay the same:** The top values 8 and 30.
- **How to prove it:** Read back both limits at start: 8 and 30.
- **Risk:** high if changed
- **Where:** CL/clientTerrain/src/shared/appearance/ClientProceduralTerrainAppearance.cpp:286-322
- **Recommendation:** keep the 64-bit branch.

## Light, sky, water and picture

### <a name="keep-63"></a>KEEP-63: Day and night colours in 256 steps

**Still makes sense: partly** · Art

- **What it does:** Light, fog and sky colours come from 256-entry ramps chosen by time of day set by the server.
- **Why:** Artists painted the day as colour strips.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Blending between entries would be smoother but alters the painted steps.
- **At 30, 60 and 144 fps:** Time is added in float; the server corrects it.
- **Original and HD:** HD changes some of the cited code; the rule described is the HD one
- **If it changed, a player would notice:** Different dawn colours.
- **Must stay the same:** Ramps, step choice and server time.
- **How to prove it:** Light and fog values at 24 times per planet, exact. No test found.
- **Risk:** high if changed
- **Where:** CL/clientTerrain/src/shared/appearance/GroundEnvironment.cpp:1308-1616
- **Recommendation:** keep.

### <a name="keep-64"></a>KEEP-64: Light angles

**Still makes sense: yes** · Art

- **What it does:** Main light is set 22.5 degrees from the vertical axis, fill at 45, bounce opposite.
- **Why:** A comment says an artist wanted 12 degrees, but the code uses 22.5. Which was meant is not recorded; the shipped look is 22.5.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Flat faces or wrong shadows.
- **Must stay the same:** 22.5 as shipped, not the 12 in the comment.
- **How to prove it:** Light direction dump at 24 times, 1e-5.
- **Risk:** high if changed
- **Where:** CL/clientTerrain/src/shared/appearance/GroundEnvironment.cpp:1385-1392
- **Recommendation:** keep.

### <a name="keep-65"></a>KEEP-65: Weather and region changes take five seconds

**Still makes sense: yes** · Art

- **What it does:** Environment changes blend over 5 s and a new one waits for the present one.
- **Why:** Avoids sudden sky changes at region borders.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Time based.
- **Original and HD:** HD adds fill and fog share settings (18 and 9%). HD is the reference.
- **If it changed, a player would notice:** Sudden sky jumps.
- **Must stay the same:** 5 s and the waiting rule.
- **How to prove it:** Fog colour by time over a border, 1/255.
- **Risk:** high if changed
- **Where:** GroundEnvironment.cpp (m\_timer 5 s)
- **Recommendation:** keep.

### <a name="keep-66"></a>KEEP-66: Plant sway from a running angle

**Still makes sense: yes** · Art

- **What it does:** Sway grows with real time and follows wind; each plant has its own offset.
- **Why:** Waves of wind instead of plants moving as one.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both; a GPU version needs the same phase and precision.
- **At 30, 60 and 144 fps:** Time based.
- **Original and HD:** HD rewrote much of the plant drawing; the sway formula is the reference.
- **If it changed, a player would notice:** Stiff or frantic grass.
- **Must stay the same:** Period, size and offset.
- **How to prove it:** Sway for 100 plants over 10 s, 1 mm.
- **Risk:** high if changed
- **Where:** CL/clientTerrain/src/shared/flora/ClientDynamicRadialFloraManager.cpp:2027,2342-2345
- **Recommendation:** keep.

### <a name="keep-67"></a>KEEP-67: Near plants fade and turn towards the eye

**Still makes sense: yes** · Art

- **What it does:** HD fades cards very close to the eye and crosses to paired cards.
- **Why:** Hides flat cards near the camera.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD only. HD is the reference.
- **If it changed, a player would notice:** Flat grass cards in the face.
- **Must stay the same:** 0.55 m fade end, 0.58 cross rule and shade.
- **How to prove it:** Same-camera image, 1/255.
- **Risk:** high if changed
- **Where:** ClientDynamicRadialFloraManager.cpp:273-297,2011-2020,2355-2443
- **Recommendation:** keep.

### <a name="keep-68"></a>KEEP-68: Water moves by its own clock

**Still makes sense: yes** · Art

- **What it does:** Waves use the sum of world time, doubled; tiles follow a rounded reference point.
- **Why:** Rounding stops texture swimming as you move.
- **Basis for the reason:** inferred
- **Does the reason still hold:** The update rate may be lowered for speed, as Akilleez has allowed; speed, height and look stay.
- **At 30, 60 and 144 fps:** World clock: 1%, 4% and 13.6% slow at steady 30, 60 and 144 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Sliding or stuttering water.
- **Must stay the same:** Wave speed, size and rounding.
- **How to prove it:** Wave height at fixed times, 1e-4; reflection tests in the graphics set.
- **Risk:** high if changed
- **Owner or related work:** ALL.tsv PERF-06
- **Where:** CL/clientTerrain/src/shared/water/ClientGlobalWaterManager2.cpp:307-311,540-545; ClientLocalWaterManager.cpp:493,541,765,813
- **Recommendation:** keep the motion; update rate may change. Existing work: ALL.tsv PERF-06.

### <a name="keep-69"></a>KEEP-69: Brightness, contrast and gamma at the very end

**Still makes sense: partly** · Art

- **What it does:** One curve is applied to the finished picture, menus included.
- **Why:** It was a display-card setting.
- **Basis for the reason:** inferred
- **Does the reason still hold:** The browser must do it in a shader. Doing maths in linear light would change every blend.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Washed-out or dark picture.
- **Must stay the same:** The curve, its place at the end, and gamma-space blending before it.
- **How to prove it:** gamma\_test, gamma\_keep\_test, msaa\_gamma\_test.
- **Risk:** high if changed
- **Where:** CL/clientGraphics/src/win32/Graphics.cpp:460,970-1046
- **Recommendation:** keep.

### <a name="keep-70"></a>KEEP-70: HD colour grade

**Still makes sense: yes** · Art

- **What it does:** Shipped sharpening 27%, exposure -0.04, saturation 104%, contrast 100%; bloom and film grain are off.
- **Why:** Chosen by the HD team; no reason recorded.
- **Basis for the reason:** reason unknown (settled by asking the HD authors)
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Grain counts frames, but is off (PostProcessingEffectsManager.cpp:565).
- **Original and HD:** Original: no grade. HD is the reference.
- **If it changed, a player would notice:** A different mood.
- **Must stay the same:** All four values and the off switches.
- **How to prove it:** Config census plus image, 1/255.
- **Risk:** high if changed
- **Where:** app/cfg/hd-v29/remaster\_gfx.cfg
- **Recommendation:** keep.

## Combat and scripts

### <a name="keep-71"></a>KEEP-71: Cooldowns use the real clock

**Still makes sense: yes** · Experience

- **What it does:** Command and cooldown ends are absolute times; the server's reply corrects or clears them.
- **Why:** The bar must agree with the server whatever the frame rate.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Shown at the next frame: up to 33, 17 or 7 ms late.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Buttons lighting too soon or late.
- **Must stay the same:** Cooldown groups, times and reset on failure.
- **How to prove it:** Scripted commands with fake replies: end time within 1 ms.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/command/ClientCommandQueue.cpp:259,786-861,962-1057
- **Recommendation:** keep.

### <a name="keep-72"></a>KEEP-72: Special-move name appears after 0.75 s

**Still makes sense: partly** · Experience

- **What it does:** The effect is delayed by a scheduled call.
- **Why:** Lets the blow land first.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Off by default in both: disableCombatSpecialMoveEffects is true and no shipped setting changes it. If switched on, its scheduler drops part ticks (see the delayed calls entry).
- **At 30, 60 and 144 fps:** See the delayed calls entry; it would never start at a steady 144 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** None today.
- **Must stay the same:** 0.75 s.
- **How to prove it:** Scheduler test: first frame at or after 0.75 s.
- **Risk:** high if changed
- **Owner or related work:** CORE
- **Where:** CL/clientGame/src/shared/combat/ClientCombatPlaybackManager.cpp:110,599
- **Recommendation:** leave as it is. Existing work: CORE.

### <a name="keep-73"></a>KEEP-73: Damage text and chat bubbles

**Still makes sense: yes** · Experience

- **What it does:** Damage text lasts 3 s or 1 s; bubbles time out by length, then fade for 1 s; extra bubbles drop at once.
- **Why:** Longer text needs more reading time.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Time based; dropping extra bubbles is one per frame.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Text vanishing too soon.
- **Must stay the same:** Times and stack limit.
- **How to prove it:** Opacity by time, one frame.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/ClientController.cpp:644,722; CL/clientUserInterface/src/shared/core/CuiChatBubbleManager\_BubbleStack.cpp:88-125
- **Recommendation:** keep.

### <a name="keep-74"></a>KEEP-74: Macro pause and loop guard

**Still makes sense: yes** · Experience

- **What it does:** /pause delays the rest of a line; a macro cannot call itself without a pause.
- **Why:** Players time macros with it, and the guard stops endless loops.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Checked once a frame, so each pause rounds up: loops drift by up to 33 ms at 30 and 7 ms at 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Broken player macros.
- **Must stay the same:** Command order, times and the guard.
- **How to prove it:** Macro list with recorded send times, within one frame. No test found.
- **Risk:** high if changed
- **Where:** CL/clientUserInterface/src/shared/core/CuiConsoleHelper.cpp:73-79,288-375,1115
- **Recommendation:** keep.

### <a name="keep-140"></a>KEEP-140: Projectile and grenade scatter in scripts

**Still makes sense: yes** · Experience

- **What it does:** Missed shots land at a random spot within the script's spread; grenades choose a random angle and distance, and tumble at random speeds.
- **Why:** Misses look natural. The result of the shot is already decided.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both; the sequence need not match.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Misses that look like hits.
- **Must stay the same:** The spread and speed ranges.
- **How to prove it:** 10000 draws: range and mean within 1%.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/playback/FireProjectileActionTemplate.cpp:631-633; CL/clientGame/src/shared/playback/GrenadeLobAction.cpp:341-360,576-577
- **Recommendation:** keep.

### <a name="keep-144"></a>KEEP-144: Delayed calls count whole sixtieths and drop the rest

**Still makes sense: no** · Port

- **What it does:** A 60 per second scheduler adds only the whole ticks of each frame. Steady 30 fps is right to 0.02 s; above 60 fps it does not move at all.
- **Why:** Written for 60 frames a second or fewer.
- **Basis for the reason:** counted
- **Does the reason still hold:** Found by the CORE audit and confirmed here by reading. Nothing in normal play uses it: the 0.75 s combat effect is off by default, and the ticket list delay is single-player only.
- **At 30, 60 and 144 fps:** CORE's simulation of 0.75 s: 0.77 s at a steady 30, 0.75 at 60 (1.1 to 1.9 with uneven frames), never at 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** None today.
- **Modern way:** carry the remainder
- **Must stay the same:** Nothing visible depends on it today.
- **How to prove it:** Tick list for a frame-time list, only if a user appears.
- **Risk:** low
- **Owner or related work:** CORE
- **Where:** SL/sharedGame/src/shared/core/GameScheduler.cpp:20,53,64; CL/clientGame/src/shared/core/ConfigClientGame.cpp:1075
- **Recommendation:** leave; fix only if one of its users is switched on. Modern way: carry the remainder. Existing work: CORE.

## Interface

### <a name="keep-75"></a>KEEP-75: Interface clock counts sixtieths of a second

**Still makes sense: partly** · Limit

- **What it does:** It turns real milliseconds into 1/60 s ticks, and rounds the time used down to whole milliseconds.
- **Why:** The interface data and code measure in ticks.
- **Basis for the reason:** counted
- **Does the reason still hold:** Same in both. The library asks for a 10 ms timer step.
- **At 30, 60 and 144 fps:** With a 1 ms timer: 1.0% fast at 30 fps, 3.9% at 60, 4.1% at 144. See tools/ratesim.txt for the 10 ms case.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Tooltips and blinking slightly fast or slow.
- **Must stay the same:** Tooltip, caret, runner and hover times.
- **How to prove it:** Tick list for a recorded time list, exact; win32tick\_offset\_test covers the timer only.
- **Risk:** high if changed
- **Where:** UI/win32/UIManager.cpp:425-450; UI/win32/UISystemDependancies.cpp:19,33
- **Recommendation:** keep.

### <a name="keep-76"></a>KEEP-76: Slides and fades move one step per frame, never more

**Still makes sense: no** · Experience · [Question 1](README.md#decisions-for-akilleez)

- **What it does:** Location, size, scroll, opacity, colour and rotation effects step 1/60 s once per clock notice, however many ticks passed.
- **Why:** Written as if the notice always came 60 times a second.
- **Basis for the reason:** counted
- **Does the reason still hold:** Native at 60 fps is about right: 1.00 of normal with a 1 ms timer, 0.85 with the 10 ms step the library asks for (which one applies on a real PC was not measured). A browser at 30 fps runs slides and fades at half speed.
- **At 30, 60 and 144 fps:** 0.20 of normal speed at 12 fps, 0.50 at 30, 0.75 at 45, 1.00 at 60, 1.04 at 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Windows and fades that feel sluggish: a full fade meant for 0.5 s takes 1 s at 30 fps.
- **Modern way:** follow real time; see Question 1 in “Decisions for Akilleez”
- **Must stay the same:** Their speed at 60 fps.
- **How to prove it:** Run each effect type at 12, 30, 60 and 144 fps: duration against native at 60, one tick. No test found.
- **Effort:** S
- **Risk:** low at 60 fps and above
- **Where:** UI/win32/UILocationEffector.cpp:135-222; UISizeEffector.cpp:219; UIScrollLocationEffector.cpp:210; UIOpacityEffector.cpp:55,239; UI/shared/UIColorEffector.cpp:362; UIRotationEffector.cpp:201; UIManager.cpp:1643-1673
- **Recommendation:** ask Akilleez: part of the one frame-rate question (Question 1). Modern way: follow real time; see Question 1 in “Decisions for Akilleez”.

### <a name="keep-77"></a>KEEP-77: Held keys repeat every frame after a delay

**Still makes sense: partly** · Experience

- **What it does:** Commands may wait 0.5 s, then send their repeat message once per frame.
- **Why:** Each receiver multiplies by frame time if it needs a rate.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Fine where receivers use time; see the throttle rule.
- **At 30, 60 and 144 fps:** 30, 60 or 144 messages a second.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Turning or zooming at a new speed.
- **Must stay the same:** 0.5 s, order of keys and shift handling.
- **How to prove it:** Key replay: message list per frame, exact. Input lane tests cover devices, not this.
- **Risk:** high if changed
- **Where:** SL/sharedInputMap/src/shared/InputMap.cpp:53,700-735,1018-1066
- **Recommendation:** keep.

### <a name="keep-78"></a>KEEP-78: Item preview spin and zoom

**Still makes sense: partly** · Experience · [Question 1](README.md#decisions-for-akilleez)

- **What it does:** A fast spin loses a tenth of its speed per interface update until it drops to 5, then keeps turning; zoom blends by 5\*dt.
- **Why:** No comment.
- **Basis for the reason:** reason unknown
- **Does the reason still hold:** Same code; coasts longer at low rates.
- **At 30, 60 and 144 fps:** Half-way in 219 ms at 30, 110 at 60, 46 at 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Previewed items slow down later.
- **Modern way:** follow real time; see Question 1 in “Decisions for Akilleez”
- **Must stay the same:** 0.9 and 5.
- **How to prove it:** Spin curve at three rates, 1e-3.
- **Risk:** high if changed
- **Where:** CL/clientUserInterface/src/shared/widget/CuiWidget3dObjectViewer.cpp:850-855
- **Recommendation:** ask Akilleez: part of the one frame-rate question (Question 1). Modern way: follow real time; see Question 1 in “Decisions for Akilleez”.

### <a name="keep-79"></a>KEEP-79: Layouts, fonts and scripts come from data

**Still makes sense: yes** · Experience

- **What it does:** Pages, sizes, key maps and effects are read from interface files.
- **Why:** Lets designers and players change the interface.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Attribute order depends on a hash: browser and native differed (ALL.tsv R2-GU-02).
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD scales the interface by 2 at 4K. HD is the reference.
- **If it changed, a player would notice:** Wrong scroll, missing or shifted pages.
- **Must stay the same:** Attribute order, last value wins, and script order.
- **How to prove it:** ui\_scripts\_test, exact hash.
- **Risk:** high if changed
- **Owner or related work:** ALL.tsv R2-GU-02
- **Where:** UI/win32/UILoader.cpp; logs/perf-fanout/ub/ui-data
- **Recommendation:** keep. Existing work: ALL.tsv R2-GU-02.

## Sound

### <a name="keep-80"></a>KEEP-80: Music and ambience rules

**Still makes sense: yes** · Experience

- **What it does:** Day, night and place choose two ambient loops; old sounds fade over 1 s; space combat music holds for 5 s.
- **Why:** Stops music from flapping in and out of fights.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Time based.
- **Original and HD:** HD changes some of the cited code; the rule described is the HD one
- **If it changed, a player would notice:** Music cutting or restarting.
- **Must stay the same:** 1 s, 5 s and the choice rules.
- **How to prove it:** Event list for a scripted day and fight, one frame.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/scene/GameMusicManager.cpp:43,103,372-480,681-775
- **Recommendation:** keep.

### <a name="keep-81"></a>KEEP-81: Distance and wall muffling

**Still makes sense: yes** · Experience

- **What it does:** Falloff power is 3; muffling moves a third of the gap per second; sounds nearby pull to the centre.
- **Why:** Smooth change as you step behind a wall.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both.
- **At 30, 60 and 144 fps:** Time based.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Sounds too loud, near or abrupt.
- **Must stay the same:** 3, 40 m and the one-third rate.
- **How to prove it:** Volume list for a walk path, 0.1 dB.
- **Risk:** high if changed
- **Where:** CL/clientAudio/src/win32/Audio.cpp:180-181; Sound2d.cpp:391-435
- **Recommendation:** keep.

### <a name="keep-82"></a>KEEP-82: Sound ends are noticed once per frame in the browser

**Still makes sense: partly** · Port

- **What it does:** Looped and chained sounds restart when the game thread next looks.
- **Why:** Browser port design; the native sound library raises the end from its own timer.
- **Basis for the reason:** stated in ALL.tsv
- **Does the reason still hold:** Native raises the end from its own timer. ALL.tsv marks the browser side fixed (AV-19); this audit did not re-test it.
- **At 30, 60 and 144 fps:** Before the fix: up to a frame late, 33 ms at 30 and 83 ms at 12 fps. Now covered by AV-19.
- **Original and HD:** not compared
- **If it changed, a player would notice:** Tiny gaps in loops.
- **Modern way:** already done
- **Must stay the same:** No audible gap in loops and chains.
- **How to prove it:** audio\_eos\_alter\_order\_test covers order; gap length needs a sample count, 1 ms.
- **Risk:** low
- **Owner or related work:** audio (AV-19)
- **Where:** ALL.tsv AV-19 (GameAudio service)
- **Recommendation:** keep the AV-19 fix; do not go back to once per frame. Modern way: already done. Existing work: audio (AV-19).

### <a name="keep-143"></a>KEEP-143: At most 16 to 64 sounds, best first

**Still makes sense: partly** · Limit

- **What it does:** The default is 32 at once. New sounds replace playing ones by priority (10 levels), then by distance.
- **Why:** Sound cards mixed a limited number of voices; it also stops the mix from turning to noise.
- **Basis for the reason:** inferred
- **Does the reason still hold:** The hardware limit is gone. The mix players know depends on the limit, so raising it changes the sound of a battle.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** A louder, busier or thinner battle.
- **Must stay the same:** The limit in the settings and the order of choice.
- **How to prove it:** List of playing sounds in a recorded battle: the same set as native.
- **Risk:** high if changed
- **Owner or related work:** ALL.tsv AV
- **Where:** CL/clientAudio/src/win32/Audio.cpp:144,160,904-936,2230-2400,5070-5078
- **Recommendation:** keep; raising it is a sound change for Akilleez. Existing work: ALL.tsv AV.

## Loading

### <a name="keep-83"></a>KEEP-83: Loading screen waits for five things

**Still makes sense: yes** · Experience

- **What it does:** Server objects, files, world, terrain and player must be ready.
- **Why:** You do not enter a half-built world.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same in both; streaming must not mark files ready early.
- **At 30, 60 and 144 fps:** Checked each frame.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Falling through ground or grey objects.
- **Must stay the same:** All five checks and their order on screen.
- **How to prove it:** Load log: screen closes only after all five.
- **Risk:** high if changed
- **Where:** GU/src/shared/page/SwgCuiLoadingGround.cpp:386-430; CL/clientUserInterface/src/shared/core/CuiLoadingManager.cpp
- **Recommendation:** keep.

### <a name="keep-84"></a>KEEP-84: Unused models kept for 15 s

**Still makes sense: partly** · Limit

- **What it does:** Models no longer used stay ready for 15 s.
- **Why:** Avoids loading again when you turn back.
- **Basis for the reason:** inferred
- **Does the reason still hold:** More memory is available, so longer is possible.
- **At 30, 60 and 144 fps:** Time based.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Fewer hitches if longer.
- **Modern way:** longer keep time, bounded by memory
- **Must stay the same:** Picture and load order.
- **How to prove it:** Load count on a scripted route.
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Where:** SL/sharedObject/src/shared/core/ConfigSharedObject.cpp:58; appearance/AppearanceTemplateList.cpp:166-184
- **Recommendation:** modernise as a memory setting. Modern way: longer keep time, bounded by memory.

## Radar, target brackets, reticle

### <a name="keep-110"></a>KEEP-110: Ground radar finds objects every 1 to 3 seconds

**Still makes sense: partly** · Experience

- **What it does:** The search for nearby objects runs at a random gap of 1 to 3 s, to 1.5 times the range. Known dots move every frame. The map picture is checked every 3 s.
- **Why:** The comments say the range search is cached and the gap is randomised.
- **Basis for the reason:** stated
- **Does the reason still hold:** The reason was cost. A search each frame may be cheap now, but dots would appear sooner than on native.
- **At 30, 60 and 144 fps:** Time based; rounds up to the next frame.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** New dots appear earlier than players expect.
- **Must stay the same:** The 1 to 3 s gap until Akilleez says otherwise; dot motion every frame.
- **How to prove it:** Time from object entry to dot, 200 samples: inside 1 to 3 s and the same mean as native within 5%.
- **Risk:** high if changed
- **Where:** GU/src/shared/page/SwgCuiGroundRadar\_BlipPane.cpp:160-161,690-720,804; GU/src/shared/page/SwgCuiGroundRadar.cpp:775
- **Recommendation:** keep.

### <a name="keep-111"></a>KEEP-111: Radar range, height and edge rules

**Still makes sense: yes** · Experience

- **What it does:** Range 32 to 1024 m, 0.8 opacity, and dots inside the round edge only; far waypoints are pinned at 0.9 of the range. Indoors, objects more than 15 m above or below are left out.
- **Why:** Keeps other floors of a building off the map.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same rule in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Seeing people on other floors, or losing waypoints.
- **Must stay the same:** All of the numbers.
- **How to prove it:** Dot list and pixel position for a fixed object list: 1 pixel.
- **Risk:** high if changed
- **Where:** GU/src/shared/page/SwgCuiGroundRadar.cpp:65-66; GU/src/shared/page/SwgCuiGroundRadar\_BlipPane.cpp:60,293-322,689,706-718
- **Recommendation:** keep.

### <a name="keep-112"></a>KEEP-112: Three radar skins by size

**Still makes sense: yes** · Experience

- **What it does:** The small, medium or large frame is chosen by the nearest width.
- **Why:** Hand-drawn frames stay sharp at each size.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source. HD also scales the drawing for large screens.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Blurred or misplaced frame.
- **Must stay the same:** The switch points and the HD scale.
- **How to prove it:** Picture at each size step against native.
- **Risk:** high if changed
- **Where:** GU/src/shared/page/SwgCuiGroundRadar.cpp:716-744
- **Recommendation:** keep.

### <a name="keep-113"></a>KEEP-113: Space radar marks attackers for up to 15 s

**Still makes sense: yes** · Experience

- **What it does:** Attackers blink every 0.2 s. Each hit adds 3 s to the mark, at most 15. The range is the smaller of the radar's own and 8192 m.
- **Why:** Shows who hit you even after they turn away.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same rule in both.
- **At 30, 60 and 144 fps:** Time based, but the blink timer restarts from zero, so a blink rounds up to a whole frame: 0.200 s becomes at most 0.233 at 30 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Attackers harder to find.
- **Must stay the same:** Blink time, mark time and range.
- **How to prove it:** Blink list for a fixed frame-time list: one frame.
- **Risk:** high if changed
- **Where:** GU/src/shared/page/SwgCuiSpaceRadarSpherical2\_BlipPane.cpp:50-52,480,558-577
- **Recommendation:** keep.

### <a name="keep-114"></a>KEEP-114: Brackets around ship targets

**Still makes sense: yes** · Experience

- **What it does:** Bracket size is 10 to 100 pixels, plus 5 for a contact by radio. Colours are fixed. HD adds 24 pixel brackets for ground targets of a ship over a planet.
- **Why:** A far ship stays visible and a near one does not fill the screen.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same rule in both. Fixed pixels look smaller on a high-resolution screen; that is how native HD draws them.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD changes some of the cited code; the rule described is the HD one
- **If it changed, a player would notice:** Targets harder to see.
- **Must stay the same:** Limits, colours and the 0.5 s fade.
- **How to prove it:** Bracket corners for a list of ships: 1 pixel.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/scene/SpaceTargetBracketOverlay.cpp:47-55,82,717-741
- **Recommendation:** keep.

### <a name="keep-115"></a>KEEP-115: Order when switching ship targets

**Still makes sense: yes** · Experience

- **What it does:** Next and previous step through a list sorted by object number. HD adds planet flight rules: only attackable enemies cycle, and an enemy that cannot be attacked is not called a friend.
- **Why:** A stable order, so tapping the key visits each ship once.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** HD changes some of the cited code; the rule described is the HD one
- **If it changed, a player would notice:** Skipped or repeated targets.
- **Must stay the same:** The sort and the HD rules.
- **How to prove it:** Cycle a fixed fleet list: same order as native, exact.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/space/ClientShipTargeting.cpp:160-190,252-260,543-560,681-720
- **Recommendation:** keep.

### <a name="keep-116"></a>KEEP-116: Reticle shows weapon accuracy

**Still makes sense: yes** · Experience

- **What it does:** The crosshair size is worked out from the weapon and the speeds of both sides.
- **Why:** Shows the chance to hit at a glance.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Misleading aim.
- **Must stay the same:** The formula.
- **How to prove it:** Table of weapon and speed values: 1e-5.
- **Risk:** high if changed
- **Where:** GU/src/shared/page/SwgCuiReticle.cpp:202-235
- **Recommendation:** keep.

## Fonts and text drawing

### <a name="keep-117"></a>KEEP-117: Text uses drawn font sheets, never scaled

**Still makes sense: yes** · Art

- **What it does:** Letters are copied one for one from prepared sheets, sizes 12 to 34 in three weights. The next size up is chosen.
- **Why:** Keeps letters sharp and their widths exact; line breaks in all windows depend on it.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both. Browser fonts would change every line break.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Clipped or re-wrapped text.
- **Must stay the same:** Letter widths, the size choice and unscaled drawing.
- **How to prove it:** Measured width of every interface string per language against native: exact.
- **Risk:** high if changed
- **Where:** CL/clientUserInterface/src/shared/core/CuiTextManager.cpp:83,359; UI/win32/UITextStyle.cpp:975-1030
- **Recommendation:** keep.

### <a name="keep-118"></a>KEEP-118: One extra pixel between lines

**Still makes sense: partly** · Art

- **What it does:** Every font's line height gets one more pixel.
- **Why:** The constant's name says it was added for Japanese text.
- **Basis for the reason:** stated
- **Does the reason still hold:** The original need may be gone, but every window is laid out with it.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Text blocks shift by a pixel a line.
- **Must stay the same:** The extra pixel.
- **How to prove it:** Line height per font: exact.
- **Risk:** high if changed
- **Where:** UI/win32/UITextStyle.cpp:46,188,226
- **Recommendation:** keep.

### <a name="keep-119"></a>KEEP-119: Names over heads fade from 192 to 256 m

**Still makes sense: yes** · Experience

- **What it does:** Names begin to fade at 192 m and are gone at 256 m. The label follows the head with separate side and height speeds.
- **Why:** Avoids a crowd of names; the label does not shake with the animation.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both. Following is time based with a limit of one.
- **At 30, 60 and 144 fps:** Nearly the same at 30, 60 and 144; follows at once below about 5 fps.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Shaking or crowded names.
- **Must stay the same:** Distances and the rates 2, 5 and 2.
- **How to prove it:** Label height during a walk at three rates: 1 pixel. Alpha by distance: 1/255.
- **Risk:** high if changed
- **Where:** CL/clientUserInterface/src/shared/core/CuiTextManager.cpp:52-56,330-340; CL/clientUserInterface/src/shared/core/CuiObjectTextManager.cpp:556-590
- **Recommendation:** keep.

### <a name="keep-120"></a>KEEP-120: Text that types itself out

**Still makes sense: yes** · Experience

- **What it does:** Unrolling text shows letters by speed x interface seconds and plays a sound per step. Colour codes count as letters, which the authors chose to ignore.
- **Why:** The comment admits the colour code problem.
- **Basis for the reason:** stated
- **Does the reason still hold:** Uses ticks, so it follows real time, not frames.
- **At 30, 60 and 144 fps:** Same pace at all rates; the sound plays once per frame at most, so fewer clicks at 30.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Dialogue typing faster or slower.
- **Must stay the same:** Speed, sound, and the colour code oddity.
- **How to prove it:** Letters shown for a time list: exact.
- **Risk:** high if changed
- **Where:** UI/win32/UIText.cpp:986-1010
- **Recommendation:** keep.

## Chat windows, tabs, filters and key binding pages

### <a name="keep-121"></a>KEEP-121: Chat fades after two seconds over fifteen

**Still makes sense: yes** · Experience

- **What it does:** The chat box holds for 2 s, fades over 15 s to 0.4 opacity, and holds 5 s longer after being called up. New chat from others does not wake it.
- **Why:** The screen stays clear while text can still be read. The comment states that outside messages do not wake it.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** Uses frame time; same at 30, 60 and 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Chat fades too early or stays in the way.
- **Must stay the same:** All four numbers and the wake rule.
- **How to prove it:** Opacity over time: 0.01.
- **Risk:** high if changed
- **Where:** GU/src/shared/page/SwgCuiChatWindow.cpp:285-288,2239,3215-3282
- **Recommendation:** keep.

### <a name="keep-122"></a>KEEP-122: Chat keeps 1000 lines and 500 drawn lines

**Still makes sense: partly** · Limit

- **What it does:** Each tab holds 1000 lines and draws 500, using an average of 80 letters a line.
- **Why:** Bounds memory and layout time.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Memory is no longer the limit; layout time for longer history was not measured.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Losing older chat sooner.
- **Must stay the same:** At least this much history.
- **How to prove it:** Scroll-back length after 2000 lines: not less than native.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/core/ConfigClientGame.cpp:1180-1182; GU/src/shared/page/SwgCuiChatWindow\_Tab.cpp:249,575
- **Recommendation:** keep; raising it is a feature choice.

### <a name="keep-123"></a>KEEP-123: Chat history and settings are saved every 10 s

**Still makes sense: yes** · Experience

- **What it does:** Changed chat history is written at most every 10 seconds.
- **Why:** Limits loss after a crash without constant writes.
- **Basis for the reason:** inferred
- **Does the reason still hold:** More useful in the browser, where a tab may close without warning.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Lost chat history.
- **Must stay the same:** At most 10 s of lost history.
- **How to prove it:** Close the page 11 s after a message: it is still there on return. app/tests/userfs\_persist tests cover the storage layer.
- **Risk:** high if changed
- **Where:** CL/clientUserInterface/src/shared/core/CuiChatHistory.cpp:793-809; CL/clientUserInterface/src/shared/core/ConfigClientUserInterface.cpp:243
- **Recommendation:** keep.

### <a name="keep-124"></a>KEEP-124: Chat bubble time follows text length

**Still makes sense: yes** · Experience

- **What it does:** Bubbles last 0.25 s per character, from 2 to 10 s, with up to six stacked.
- **Why:** Longer text needs longer to read.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** Time based.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Bubbles vanish before they can be read.
- **Must stay the same:** The limits and the stack of six.
- **How to prove it:** Bubble life for a list of lengths: one frame.
- **Risk:** high if changed
- **Where:** CL/clientUserInterface/src/shared/core/ConfigClientUserInterface.cpp:139-147
- **Recommendation:** keep.

## Flying creatures, mounts on foot, swimming

### <a name="keep-96"></a>KEEP-96: When a creature swims

**Still makes sense: yes** · Experience

- **What it does:** Swimming starts when water height minus the creature's swim height is above the ground, in the outside world and off solid floors only.
- **Why:** Comment: with no terrain there is no water height, so no swimming.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both; depends on terrain and water heights matching.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Walking under water or swimming on land.
- **Must stay the same:** The comparison, and the floor and cell rules.
- **How to prove it:** Points along ten shores: the same swim state as native.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/CreatureController.cpp:1713-1735
- **Recommendation:** keep.

### <a name="keep-97"></a>KEEP-97: Lava is walked on; hover vehicles ride the surface

**Still makes sense: yes** · Experience

- **What it does:** In lava all but hovering vehicles stay on the surface with swim height x 0.2 and do not swim. Hover vehicles sit on water or ground directly.
- **Why:** The comment says to make everything but vehicles walk on lava.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Sinking into lava, or vehicles under water.
- **Must stay the same:** 0.2 and the lava rule; burning effect timed by the water data.
- **How to prove it:** Heights on a lava planet: 1 mm.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/CreatureController.cpp:308-342
- **Recommendation:** keep.

### <a name="keep-98"></a>KEEP-98: Mounted creatures always follow the slope

**Still makes sense: yes** · Experience

- **What it does:** A ridden animal lies along the ground at any posture; hover vehicles do not. The rider stays locked to the saddle and shares the mount's swimming.
- **Why:** The comment states the rule for mounts.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** The tilt itself is per frame; see the slope entry.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Riders sliding or floating.
- **Must stay the same:** The rule, rider pose exactly at the saddle, and mount messages sent for both.
- **How to prove it:** Rider offset from saddle: zero; tilt as in the slope test.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/CreatureController.cpp:368-388,445-453,1684-1697
- **Recommendation:** keep.

### <a name="keep-99"></a>KEEP-99: Mount speed, acceleration and turning come from the mount

**Still makes sense: yes** · Experience

- **What it does:** Vehicles take acceleration from a curve by speed; animals use walk or run values. The mount moves and the rider sends its position.
- **Why:** The curve gives each vehicle its own pull.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both; the server checks the speed.
- **At 30, 60 and 144 fps:** Time based on the world clock.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Vehicles feel wrong or are pulled back.
- **Must stay the same:** Curves, percentages and who sends the message.
- **How to prove it:** 0 to top speed for each vehicle type against native: 1 cm, 1 frame.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/object/CreatureObject.cpp:5497-5550; CL/clientGame/src/shared/controller/PlayerCreatureController.cpp:1364
- **Recommendation:** keep.

### <a name="keep-100"></a>KEEP-100: Water and slope slow the player

**Still makes sense: yes** · Experience

- **What it does:** A water percentage and a slope modifier change speed. Swimming ignores the slope modifier.
- **Why:** Matches effort to the ground.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Faster or slower travel than other players see.
- **Must stay the same:** The modifiers and their order.
- **How to prove it:** Fixed route over water and slopes: 1 cm.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/controller/PlayerCreatureController.cpp:225-273,966
- **Recommendation:** keep.

## Shadows and blob shadows

### <a name="keep-125"></a>KEEP-125: Shadows stop by size, distance and fog

**Still makes sense: partly** · Limit

- **What it does:** A shadow is skipped when smaller than 10 pixels at 800 wide, past its distance (128 to 512 m for full shadows, 32 to 256 m for blobs), or when fog hides 80%.
- **Why:** Shadow volumes are costly to fill.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Cards are faster now, but HD detail must not drop. The limit scales with screen width, so it is the same share of the picture.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Missing or popping shadows.
- **Must stay the same:** Never fewer shadows than native HD at the same settings.
- **How to prove it:** Count and list of shadow casters in five scenes: equal to native.
- **Risk:** high if changed
- **Where:** CL/clientObject/src/shared/core/ShadowManager.cpp:36-43,75-108
- **Recommendation:** keep; extending distance is a look change.

### <a name="keep-126"></a>KEEP-126: Outdoor shadow strength follows time of day

**Still makes sense: yes** · Art

- **What it does:** Outdoor strength is 0.70 x (time of day + 0.5), at most 0.70. Indoors it uses a fixed colour.
- **Why:** Shadows soften when the light is low.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Darker or paler shadows.
- **Must stay the same:** The formula and that it is laid over the scene once.
- **How to prove it:** Shadow pixel over lit pixel at eight times of day: 1/255.
- **Risk:** high if changed
- **Where:** CL/clientObject/src/shared/appearance/ShadowVolume.cpp:1006-1024
- **Recommendation:** keep.

### <a name="keep-127"></a>KEEP-127: Creature shadows are full, not blobs, in HD settings

**Still makes sense: yes** · Experience

- **What it does:** The shipped setting is 2, which means shadow volumes; 1 means a round blob.
- **Why:** HD chooses the best classic mode.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same setting in both. NextGen shadows are set to classic.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Round blobs under characters.
- **Must stay the same:** The setting and its meaning.
- **How to prove it:** Setting read back at start; shadow type in a standard scene.
- **Risk:** high if changed
- **Where:** app/cfg/hd-v29/remaster\_gfx.cfg:28-32; CL/clientObject/src/shared/core/ShadowManager.cpp:26-32,68-73
- **Recommendation:** keep.

## Space sky, stars, planets, clouds

### <a name="keep-104"></a>KEEP-104: Stars come from their own count as seed

**Still makes sense: yes** · Art

- **What it does:** The number of stars seeds the generator. Each star draws brightness, height and angle, and lies on a 10 m sphere around the camera.
- **Why:** The same star field every time without storing it.
- **Basis for the reason:** inferred
- **Does the reason still hold:** The draws are separate statements, so compiler order cannot change them (unlike the nebulas).
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** A different sky.
- **Must stay the same:** Seed, draw order and colour list.
- **How to prove it:** List of star positions and colours for each space zone against native: 1e-6 and exact colour.
- **Risk:** high if changed
- **Where:** CL/clientTerrain/src/shared/appearance/StarAppearance.cpp:160-166,376-395
- **Recommendation:** keep.

### <a name="keep-105"></a>KEEP-105: Stars are split into 64 blocks for hiding

**Still makes sense: partly** · Limit

- **What it does:** A 4 x 4 x 4 grid lets blocks outside the view be skipped.
- **Why:** Saves drawing stars behind the camera.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Harmless in both; whether it still saves time was not measured.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Missing patches of stars.
- **Modern way:** one draw for all stars, if measured faster
- **Must stay the same:** Every visible star is drawn.
- **How to prove it:** Picture of the sky in 26 directions: identical.
- **Risk:** high if changed
- **Where:** CL/clientTerrain/src/shared/appearance/StarAppearance.cpp:389-395
- **Recommendation:** keep until measured. Modern way: one draw for all stars, if measured faster.

### <a name="keep-106"></a>KEEP-106: Far planets move a little with the ship

**Still makes sense: yes** · Art

- **What it does:** Planets follow the camera, offset so that crossing the zone moves them within a 100 m range.
- **Why:** A hint of depth for objects that are not really there.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Planets fixed like stickers, or sliding.
- **Must stay the same:** The range and that it scales by zone size.
- **How to prove it:** Planet position for ten camera spots: 1 mm.
- **Risk:** high if changed
- **Where:** CL/clientTerrain/src/shared/appearance/SpaceEnvironment.cpp:37-38,301-318
- **Recommendation:** keep.

### <a name="keep-107"></a>KEEP-107: Planet surface, clouds and halo

**Still makes sense: yes** · Art

- **What it does:** Surface and clouds turn at their own rates. The halo sits on the visible edge of the sphere, not at its full radius.
- **Why:** The comments explain that a near viewer sees a smaller circle than the true radius.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** Time based.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** A gap or overlap at the planet's edge.
- **Must stay the same:** Rates and the halo formula.
- **How to prove it:** Halo radius for ten distances: 1e-4; picture check.
- **Risk:** high if changed
- **Where:** CL/clientTerrain/src/shared/appearance/PlanetAppearance.cpp:211-240,553-556
- **Recommendation:** keep.

### <a name="keep-108"></a>KEEP-108: Clouds drift against the wind value

**Still makes sense: yes** · Art

- **What it does:** Cloud textures scroll by the wind direction, negated, at a fixed speed from data. No wind keeps the last direction.
- **Why:** The comment says the wind is negated because clouds are seen from below.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** Time based.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Clouds moving against plants and flags.
- **Must stay the same:** The sign and the last-direction rule.
- **How to prove it:** Scroll values for a wind list: exact.
- **Risk:** high if changed
- **Where:** CL/clientTerrain/src/shared/appearance/CloudLayerAppearance.cpp:248-270
- **Recommendation:** keep.

### <a name="keep-109"></a>KEEP-109: Sun and moons are cards 3 m from the camera

**Still makes sense: yes** · Art

- **What it does:** Sky objects are flat cards drawn at a fixed 3 m from the eye with depth handled by draw order.
- **Why:** They look infinitely far away at no depth cost.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Wrong sun size, or sun in front of hills.
- **Must stay the same:** Size, distance and drawing group.
- **How to prove it:** Pixel size and place for ten times of day: 1 pixel.
- **Risk:** high if changed
- **Where:** CL/clientTerrain/src/shared/appearance/CelestialAppearance.cpp:143-151
- **Recommendation:** keep.

## Rivers, roads and flattening layers

### <a name="keep-128"></a>KEEP-128: Rivers only step downward

**Still makes sense: yes** · Art

- **What it does:** River points are turned into terraces: each point is at or below the last, unless it rises by more than 4 m x sin 5 degrees, when the level rises by that much.
- **Why:** The comment calls it a downward-terraced version of the original data. The exact figure is not explained.
- **Basis for the reason:** stated (terraces); reason for the figure unknown
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Water running uphill, gaps at banks, or players standing at another height than the server says.
- **Must stay the same:** The step rule, bit for bit.
- **How to prove it:** See value test V-06: river heights exact.
- **Risk:** high if changed
- **Where:** SL/sharedTerrain/src/shared/generator/HeightData.cpp:441-490
- **Recommendation:** keep.

### <a name="keep-129"></a>KEEP-129: River bed, bank and plants

**Still makes sense: yes** · Art

- **What it does:** Inside the bed the ground is cut to the trench depth and plants are cleared. The bank blends by the square of the distance. A noise value changes the width along the river.
- **Why:** Natural banks and no plants in water.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both. The bank ground type is drawn from the position hash.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Different banks, plants in water.
- **Must stay the same:** Blend, noise and hash choices.
- **How to prove it:** V-06: height, ground type and plants exact.
- **Risk:** high if changed
- **Where:** SL/sharedTerrain/src/shared/generator/AffectorRiver.cpp:150-222
- **Recommendation:** keep.

### <a name="keep-130"></a>KEEP-130: Roads follow their height and fade to the land

**Still makes sense: yes** · Art

- **What it does:** Road height is read along the line between points; the edge feathers from the land's height.
- **Why:** The comment says this avoids canyons or ridges from feathering to zero height.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both. The sum takes the root of a difference that rounding could make slightly negative beside a road point; it then falls back to the start height. Whether this happens on real data was not checked.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** A step in a road, or feet off the ground.
- **Must stay the same:** The formula including that fallback.
- **How to prove it:** V-06 includes points beside every road point: height exact.
- **Risk:** high if changed
- **Where:** SL/sharedTerrain/src/shared/generator/AffectorRoad.cpp:270-340
- **Recommendation:** keep.

## Crafting, housing, trading and quest pages

### <a name="keep-141"></a>KEEP-141: Trade checks the distance every 2.4 s

**Still makes sense: yes** · Experience

- **What it does:** An open trade is closed when the partner is gone or too far, checked every 2.4 s.
- **Why:** No comment; the server still decides the trade.
- **Basis for the reason:** reason unknown
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** Uses frame time.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Trades hanging open.
- **Must stay the same:** The check and its messages.
- **How to prove it:** Walk away: closed within 2.4 s plus one frame.
- **Risk:** high if changed
- **Where:** GU/src/shared/page/SwgCuiTrade.cpp:321-360
- **Recommendation:** keep.

### <a name="keep-142"></a>KEEP-142: Quest helper and journal timings

**Still makes sense: yes** · Experience

- **What it does:** Progress flashes for 10 s, the path is refreshed every 10 s and after 10 m of movement, the height arrow shows indoors within 100 m, and the journal refreshes each second.
- **Why:** Limits path searches and screen noise.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both.
- **At 30, 60 and 144 fps:** Uses frame time.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Late or noisy quest hints.
- **Must stay the same:** The numbers.
- **How to prove it:** Event times on a scripted quest: one frame.
- **Risk:** high if changed
- **Where:** GU/src/shared/page/SwgCuiQuestHelper.cpp:76-84; GU/src/shared/page/SwgCuiQuestJournal.cpp:94-111
- **Recommendation:** keep.

## Gestures, moods and social animation

### <a name="keep-139"></a>KEEP-139: A temporary mood ends by itself

**Still makes sense: yes** · Experience

- **What it does:** A mood can be set for some seconds, then the old one returns; a mood from the server cancels it.
- **Why:** Short reactions without losing the chosen mood.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both. The mood and emote tables themselves were not read.
- **At 30, 60 and 144 fps:** Time based on the world clock.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Faces stuck in a mood.
- **Must stay the same:** Return and cancel rules.
- **How to prove it:** Set a 2 s mood: old mood back within one frame.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/object/CreatureObject.cpp:822-829,2096-2100,3061
- **Recommendation:** keep.

## Lightsaber blades and collisions

### <a name="keep-101"></a>KEEP-101: Blades grow and shrink by length per second

**Still makes sense: yes** · Art

- **What it does:** The blade length changes by an open or close rate from data, default 0.5 for a 1.8 m blade, and stops exactly at the end. Switching off waits 2 s by default.
- **Why:** Each hilt sets its own ignition.
- **Basis for the reason:** inferred
- **Does the reason still hold:** Same source in both, apart from a browser copy of the header.
- **At 30, 60 and 144 fps:** Time based on the world clock.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** Ignition looks faster or slower.
- **Must stay the same:** Rates, lengths and the delay.
- **How to prove it:** Length over time for three hilts: 1 mm.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/appearance/LightsaberAppearance.cpp:277-284,958-1013; CL/clientGame/src/shared/appearance/LightsaberAppearanceTemplate.cpp:594-597; CL/clientGame/src/shared/core/ConfigClientGame.cpp:1210
- **Recommendation:** keep.

### <a name="keep-102"></a>KEEP-102: Clashes come from boxes swept over one frame

**Still makes sense: partly** · Experience

- **What it does:** Two blades clash when the areas they swept since the last frame overlap, ignoring when each was there. Each fighter then waits 0.2 to 0.5 s.
- **Why:** The comment accepts the simple test for now, to see if it is good enough.
- **Basis for the reason:** stated
- **Does the reason still hold:** Same source in both. Swept areas are larger on long frames, so a slow browser finds more clashes, limited by the wait.
- **At 30, 60 and 144 fps:** Area per frame is twice as large at 30 as at 60, and 0.42 of it at 144.
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** More or fewer clash sparks and sounds.
- **Must stay the same:** The wait, the event choice (70% light, 27% medium, 3% heavy) and one event per fighter.
- **How to prove it:** Recorded duel at 30, 60 and 144 fps: count clashes and compare with native at the same rate, exact.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/appearance/LightsaberCollisionManager.cpp:101-102,300-330,390-475
- **Recommendation:** keep; note the difference at low frame rates.

### <a name="keep-103"></a>KEEP-103: Every blade is tested against every other

**Still makes sense: partly** · Limit

- **What it does:** All blade pairs are tested each frame; a blade is not tested against its own hilt.
- **Why:** The comment says to keep the number small or add a subdivision.
- **Basis for the reason:** stated
- **Does the reason still hold:** Fine for a few fighters. No measurement here for crowds.
- **At 30, 60 and 144 fps:** not frame-rate dependent
- **Original and HD:** the cited code is the same in both trees
- **If it changed, a player would notice:** None if the list and order match.
- **Modern way:** skip pairs whose bounds are apart, keeping the order
- **Must stay the same:** The pairs found, and their order, since random draws follow it.
- **How to prove it:** Same clash list on a crowd recording.
- **Risk:** high if changed
- **Where:** CL/clientGame/src/shared/appearance/LightsaberCollisionManager.cpp:393-416
- **Recommendation:** keep until a crowd is measured. Modern way: skip pairs whose bounds are apart, keeping the order.

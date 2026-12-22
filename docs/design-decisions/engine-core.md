# Engine core, threads and simulation

[Back to the overview](README.md). How to read an entry: [guide](README.md#how-to-read-the-full-record).

142 decisions. Still makes sense: 53 yes, 46 partly, 35 no, 8 unknown.

**Systems:** [Main loop](#main-loop) · [Clock and frame pacing](#clock-and-frame-pacing) · [Object updates (alter)](#object-updates-alter) · [Rules tied to frame count](#rules-tied-to-frame-count) · [Characters and animation](#characters-and-animation) · [Plants and picking](#plants-and-picking) · [Collision and movement](#collision-and-movement) · [Memory](#memory) · [Names, hashing and containers](#names-hashing-and-containers) · [Maths and random numbers](#maths-and-random-numbers) · [Threads and background work](#threads-and-background-work) · [Debug and logging in release](#debug-and-logging-in-release) · [Mouse, keys and the window chain](#mouse-keys-and-the-window-chain) · [Player movement](#player-movement) · [Ships and space](#ships-and-space) · [Vehicles and mounts](#vehicles-and-mounts) · [Inside animations and characters](#inside-animations-and-characters) · [Collision, remaining parts](#collision-remaining-parts) · [World file and object templates](#world-file-and-object-templates) · [Data tables and customisation](#data-tables-and-customisation) · [Shadows and particles, processor side](#shadows-and-particles-processor-side) · [Sound, network and exit](#sound-network-and-exit) · [Culling and drawing glue](#culling-and-drawing-glue)

## Main loop

### <a name="core-01"></a>CORE-01: One fixed order of work every frame on one game thread

**Still makes sense: partly** · Experience

- **Why:** Partly stated: ClientWorld.cpp:949-990 says cameras go after objects "so that the final position of the objects are known". Rest inferred: shared data has no locks.
- **Original limit:** No number
- **Does the reason still hold:** Order: yes. One thread for everything: no
- **Native x64 today:** Order still right. All on one core is no longer needed, but native reaches its target without changing it.
- **Browser today:** Same order needed. The single thread is what limits us: 114 ms of work per frame in p1.
- **If it changed, a player would notice:** Wrong order would show as the camera or attachments lagging by a frame.
- **Modern way:** Fork-join jobs inside one step, joined before the next step starts
- **Must stay the same:** Order of random draws, message handling, object creation and camera after objects
- **How to prove it:** World-parity dump and seeded replay, before and after
- **Gain:** not known for the loop itself
- **Effort:** L
- **Risk:** high
- **Owner or related work:** RENDER-ARCH
- **Where:** clientGame Game.cpp:1076,1106 (runGameLoopOnce)
- **Recommendation:** Keep the order; move only self-contained pieces beside it (see Threading).

### <a name="core-02"></a>CORE-02: Video service called five times in each frame

**Still makes sense: partly** · Port

- **Why:** Stated: "has to be done several times per frame for Bink to work correctly".
- **Original limit:** The original video library decodes in small slices
- **Does the reason still hold:** Only if that library is linked
- **Native x64 today:** Yes while native uses that library.
- **Browser today:** No for our replacement if it decodes by itself; not checked which slices still do work.
- **If it changed, a player would notice:** Nothing if correct; stuttering video if wrong.
- **Modern way:** One call per frame
- **Must stay the same:** Video and sound stay in step
- **How to prove it:** Play each intro clip and compare frame times
- **Gain:** no measurable time in p1 (no video was playing)
- **Effort:** S
- **Risk:** low
- **Owner or related work:** UIFX
- **Where:** Game.cpp:1132,1185,1219,1257,1349
- **Recommendation:** Keep until UIFX/PORT confirms our player does not need it.

### <a name="core-03"></a>CORE-03: Crash-report text rebuilt every frame (loop count, uptime, bytes, player position)

**Still makes sense: partly** · Limit

- **Why:** Inferred: the crash reporter reads fixed buffers, so they must be current at the moment of a crash.
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** Harmless.
- **Browser today:** Store numbers and format only when a crash is reported.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Keep raw values; format on demand
- **Must stay the same:** Same text in crash reports
- **How to prove it:** Forced crash in a test, compare report
- **Gain:** under 0.01 ms/frame measured (siprintf from main 0.006)
- **Effort:** S
- **Risk:** low
- **Where:** Game.cpp:1136 onward; GroundScene.cpp update (snprintf of position)
- **Recommendation:** Modernise when someone is in the file; not worth its own change.

### <a name="core-04"></a>CORE-04: Network messages handled at 20 per second, not every frame

**Still makes sense: unknown** · Experience · [Question 32](README.md#decisions-for-akilleez)

- **Why:** Reason unknown. Inferred: saves work per frame. A comment or old changelog would settle it.
- **Original limit:** 50 ms
- **Does the reason still hold:** Unknown
- **Native x64 today:** Adds 0 to 50 ms before a server message is seen, 25 ms on average.
- **Browser today:** Same delay as native.
- **If it changed, a player would notice:** Polling every frame would make other players and combat react up to 50 ms sooner. It also changes when objects appear.
- **Modern way:** Poll every frame
- **Must stay the same:** Message order
- **How to prove it:** Capture with one packet log, compare order and time
- **Gain:** 0.34 ms/frame for all network work, so no speed reason
- **Effort:** S
- **Risk:** medium: feel
- **Where:** Game.cpp:366 Timer RECIP(20), 1213
- **Recommendation:** Ask Akilleez. Keep native timing until then.

### <a name="core-05"></a>CORE-05: Incoming messages may use up to 100 ms of one frame

**Still makes sense: no** · Limit · [Question 20](README.md#decisions-for-akilleez)

- **Why:** Counted: default time is 100 ms; the config switches on the limit. Inferred: stops a flood from freezing the game while guaranteeing progress.
- **Original limit:** 100 ms, one frame at 10 fps
- **Does the reason still hold:** No: 100 ms is over four frames at 45 fps
- **Native x64 today:** A smaller limit is sensible today.
- **Browser today:** Same, and more visible because each message costs more here.
- **If it changed, a player would notice:** Fewer long hitches when many objects arrive; objects may appear over more frames.
- **Modern way:** A budget of a few ms per frame with a queue-size safety valve (that valve already exists)
- **Must stay the same:** Message order; everything still processed
- **How to prove it:** Replay a recorded town arrival; compare longest frame and final world
- **Gain:** not known: p1 has no traffic
- **Effort:** S
- **Risk:** medium
- **Owner or related work:** PERF-STREAM
- **Where:** sharedNetwork NetworkHandler.cpp:158-165; ConfigSharedNetwork.cpp:580-581; live.cfg turns the throttle on
- **Recommendation:** Ask Akilleez: it changes when things appear.

### <a name="core-06"></a>CORE-06: Game scheduler steps only while the window is active

**Still makes sense: unknown** · Experience

- **Why:** Reason unknown; no comment.
- **Original limit:** No number
- **Does the reason still hold:** Unknown
- **Native x64 today:** Delayed effects wait while the player is in another window.
- **Browser today:** Depends on what our window layer reports for a hidden tab; not checked.
- **If it changed, a player would notice:** Special-move effects would play late after switching back.
- **Must stay the same:** Same as native
- **How to prove it:** Read the active-window result in the browser when the tab loses focus
- **Effort:** S
- **Risk:** low
- **Where:** Game.cpp:1195-1198
- **Recommendation:** Keep.

### <a name="core-07"></a>CORE-07: Game scheduler throws away part of every frame

**Still makes sense: no** · Limit · [Question 2](README.md#decisions-for-akilleez)

- **Why:** Counted: the fraction is dropped each frame and never carried over. Inferred: written for frames of 1/60 s or longer.
- **Original limit:** 60 ticks per second
- **Does the reason still hold:** No
- **Native x64 today:** A dormant fault: nothing players use depends on it. A 0.75 s delay is 45 ticks. At 144 fps no tick is ever added; at 60 fps it takes 0.75 s only with perfectly even frames and about 1.5 s with normal unevenness.
- **Browser today:** At 45 fps it takes 1.0 s; at 30 fps 0.77 s when even, about 1.0 s when uneven.
- **If it changed, a player would notice:** Nothing today. The special-move effect that uses it (ClientCombatPlaybackManager.cpp:124,613,2027,2038) is off by default (disableCombatSpecialMoveEffects, ConfigClientGame.cpp:1075) and no shipped setting turns it on. The other users are single-player ticket purchase (SwgCuiTicketPurchase.cpp:381) and two console commands with no delay.
- **Modern way:** Accumulate time as a real number
- **Must stay the same:** Delay in seconds as authored
- **How to prove it:** Simulated here in a script; unit test at 30, 45, 60, 144
- **Effort:** S
- **Risk:** low
- **Owner or related work:** KEEP auditor informed
- **Where:** sharedGame GameScheduler.cpp:20 (60 ticks/s), 53 (delay to ticks), 64 (adds whole ticks, drops the rest); Game.cpp:1198
- **Recommendation:** Fix only if that effect is ever turned on.

### <a name="core-08"></a>CORE-08: Destroyed objects leave one at a time, every 0.5 to 1.0 s

**Still makes sense: partly** · Experience

- **Why:** Reason unknown. Inferred: avoids a hitch when many objects go at once.
- **Original limit:** One object per 0.5-1.0 s
- **Does the reason still hold:** Partly
- **Native x64 today:** Still spreads work, but holds memory and leaves objects to update.
- **Browser today:** Same.
- **If it changed, a player would notice:** Hard to notice. Changing it changes how often the shared random numbers are drawn.
- **Modern way:** none now
- **Must stay the same:** Number and order of random draws
- **How to prove it:** Seeded replay
- **Gain:** not known
- **Effort:** S
- **Risk:** medium
- **Where:** GroundScene.cpp update (2334 onward); random delay from Random::randomReal
- **Recommendation:** Keep. It draws from the shared random sequence.

### <a name="core-09"></a>CORE-09: Loading screen turns the camera through a full circle to warm things up

**Still makes sense: partly** · Limit

- **Why:** Partly stated in the code as a workaround; the exact limit is not given.
- **Original limit:** Not given
- **Does the reason still hold:** Partly: things still load on first sight
- **Native x64 today:** Works; costs loading time.
- **Browser today:** LOAD and PERF-STREAM own the better answer.
- **If it changed, a player would notice:** Without it, pop-in on the first turn.
- **Modern way:** Explicit list of needed files and shaders
- **Must stay the same:** No pop-in on first turn
- **How to prove it:** Turn 360 degrees after loading, count late loads
- **Gain:** not measured
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** LOAD
- **Where:** GroundScene.cpp:3044
- **Recommendation:** Keep until loading lists what must be ready.

### <a name="core-10"></a>CORE-10: Diagnostic traces switched on in the shipped HD settings

**Still makes sense: no** · Limit

- **Why:** Inferred: left from the HD work. The code only writes log files.
- **Does the reason still hold:** No
- **Native x64 today:** riverTrace is read by the original Direct3D 9 renderer. sceneGradeTrace writes caster-geometry.log, once in 180 frames, and only with the sun shadow tile on.
- **Browser today:** riverTrace does nothing here ([PORT-142](browser-port-and-network.md#port-142)). sceneGradeTrace writes that file only with the sun shadow tile on, and the shipped settings leave it off.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** sceneGradeTrace=0, riverTrace=0
- **Must stay the same:** Picture
- **How to prove it:** Pixel compare with traces on and off
- **Gain:** no measured gain (p1 ran with both off)
- **Effort:** S
- **Risk:** low
- **Owner or related work:** FORK-HOST, [PORT-142](browser-port-and-network.md#port-142)
- **Where:** remaster\_gfx.cfg:78 sceneGradeTrace=1, :86 riverTrace=1; reader GroundScene.cpp:3294
- **Recommendation:** Tidy up: turn both off when evidence tools no longer need them.

### <a name="core-11"></a>CORE-11: One text line written from GroundScene::draw in every frame

**Still makes sense: no** · Port

- **Why:** Counted: this is the camera position log. Its text is in prof-m2 and in none of the ten set4 and set5 builds checked.
- **Original limit:** Measurement build only
- **Does the reason still hold:** No
- **Native x64 today:** Not on native.
- **Browser today:** Players do not pay it. Take 1.44 ms off any p1 total before comparing.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** A profiling build without the log
- **Must stay the same:** Nothing visible
- **How to prove it:** Search the build for the text
- **Gain:** 0 for players; 1.44 ms in p1, of which 1.41 is waiting
- **Effort:** S
- **Owner or related work:** [PORT-143](browser-port-and-network.md#port-143)
- **Where:** offline-scene patch set linked into the profiling build prof-m2; same thing as [PORT-143](browser-port-and-network.md#port-143)
- **Recommendation:** No change to the game. Leave it out of the next profiling build.

### <a name="core-12"></a>CORE-12: nextgen.cfg checked for changes twice a second

**Still makes sense: no** · Limit

- **Why:** Inferred: live tuning during HD work.
- **Original limit:** 0.5 s
- **Does the reason still hold:** No for players
- **Native x64 today:** Cheap.
- **Browser today:** Asks the main browser thread and waits.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Drop the watcher
- **Must stay the same:** Settings still load at start
- **How to prove it:** FORK-HOST row R2-HDNG-02
- **Gain:** 0.50 ms/frame average measured
- **Effort:** S
- **Risk:** low
- **Owner or related work:** FORK-HOST (R2-HDNG-02)
- **Where:** ClientMain.cpp:101,226 NextGenConfigWatcher::poll
- **Recommendation:** Already being removed.

## Clock and frame pacing

### <a name="core-13"></a>CORE-13: A thread re-measures the clock speed once a second

**Still makes sense: no** · Limit · [Question 3](README.md#decisions-for-akilleez)

- **Why:** Inferred: the counter could change speed with the processor. Clock.cpp:258 mentions debugging the Windows 2000 counter. Not stated outright.
- **Original limit:** 1000 ms
- **Does the reason still hold:** No
- **Native x64 today:** It assumes a 1 s wait is exactly 1 s. Waits overrun, so the measured speed is too high and game time runs slow by the same share.
- **Browser today:** The browser clock has a fixed rate, so there is nothing to measure. The thread ran in p1.
- **If it changed, a player would notice:** Animations, timers and movement would run at true speed. The present error was not measured.
- **Modern way:** Use the fixed frequency the system reports
- **Must stay the same:** Frame time never negative
- **How to prove it:** Log game time against wall time for 10 minutes on both
- **Gain:** error not known; the thread is idle otherwise
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-LOOP
- **Where:** sharedFoundation Clock.cpp:146,494-520; default on in SetupSharedFoundation.cpp near 333
- **Recommendation:** Ask Akilleez. Measure the error first.

### <a name="core-14"></a>CORE-14: No frame may count as more than one second

**Still makes sense: yes** · Experience

- **Why:** Stated in the doc comment: longer frames are set to the maximum.
- **Original limit:** 1 fps
- **Does the reason still hold:** Yes
- **Native x64 today:** Prevents huge jumps after a stall.
- **Browser today:** Same.
- **If it changed, a player would notice:** Without it, everything jumps after a long hitch.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** ClientMain.cpp:299 and user.cfg minFrameRate=1; Clock.cpp:379
- **Recommendation:** Keep.

### <a name="core-15"></a>CORE-15: Frame limit of 144 with a mix of sleeping and spinning

**Still makes sense: partly** · Limit

- **Why:** Counted: sleeps when more than 2 ms remain, else spins. The 2 ms margin is inferred from coarse system sleep.
- **Original limit:** 2 ms
- **Does the reason still hold:** Partly
- **Native x64 today:** Spinning burns a core for up to 2 ms.
- **Browser today:** Not reached at present speed. Later the browser should be paced by its own frame signal.
- **If it changed, a player would notice:** Smoother pacing if the display drives it.
- **Modern way:** Wait on the display frame signal
- **Must stay the same:** No frame shown twice, no extra delay
- **How to prove it:** Frame-time log at 60 Hz
- **Gain:** 0 now (below the limit)
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** PERF-LOOP, BH-03
- **Where:** Clock.cpp:402-432; user.cfg frameRateLimit=144
- **Recommendation:** Modernise in the browser through the PERF-LOOP plan.

### <a name="core-16"></a>CORE-16: Millisecond clock goes through floating point

**Still makes sense: partly** · Unknown

- **Why:** Stated only as a warning in the toolbar.
- **Original limit:** Float precision
- **Does the reason still hold:** No
- **Native x64 today:** Use integer arithmetic.
- **Browser today:** Same.
- **If it changed, a player would notice:** Rare one-frame cooldown flicker, already worked around.
- **Modern way:** Integer milliseconds from the counter
- **Must stay the same:** Same values to 1 ms
- **How to prove it:** Compare both for an hour of values
- **Effort:** S
- **Risk:** low
- **Where:** Clock.cpp timeMs; SwgCuiToolbar.cpp:2596 says it can "travel backwards"
- **Recommendation:** Low-priority fix, checked with every caller.

## Object updates (alter)

### <a name="core-17"></a>CORE-17: Objects say when they next need updating

**Still makes sense: yes** · Experience

- **Why:** Inferred from the design: only objects with something to do cost time.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Good design. Quiet objects cost nothing.
- **Browser today:** Same. Total for all scheduled objects is about 0.8 ms of the 5.4 in p1.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** sharedObject AlterScheduler.cpp; AlterResult values, comment "DON'T CHANGE THESE VALUES"
- **Recommendation:** Keep.

### <a name="core-18"></a>CORE-18: Object time counted in whole milliseconds and the rest dropped

**Still makes sense: no** · Limit · [Question 3](README.md#decisions-for-akilleez)

- **Why:** Stated: "Frame rates will not be able to exceed this", with a note at 541 that more ticks may need a 64-bit time. The time is 64-bit now.
- **Original limit:** 32-bit time, 1000 ticks/s
- **Does the reason still hold:** No
- **Native x64 today:** Objects get less time than passed: 16 of 16.67 ms at 60 fps (4 % slow), 6 of 6.94 at 144 fps (14 % slow).
- **Browser today:** 22 of 22.2 ms at 45 fps (1 % slow), under 0.5 % at present speed. So the browser is nearer the authored speed than native.
- **If it changed, a player would notice:** Creatures, effects and animations of every world object would run faster on native: about 4 % at 60 fps, 16 % at 144. Players may be used to today's speed.
- **Modern way:** Finer ticks, or carry the dropped fraction
- **Must stay the same:** Order of updates; equal time for all objects in a frame
- **How to prove it:** Time one looped animation at 30, 60 and 144 fps
- **Gain:** timing accuracy, not speed
- **Effort:** S
- **Risk:** medium: feel
- **Where:** AlterScheduler.cpp:114 (1000 ticks/s), 534, 1218
- **Recommendation:** Ask Akilleez. If yes: same fix in both, or carry the fraction.

### <a name="core-19"></a>CORE-19: Object checks left in release builds

**Still makes sense: no** · Limit

- **Why:** Inferred: a hunt for deleted objects still in a list.
- **Does the reason still hold:** No
- **Native x64 today:** Tiny cost.
- **Browser today:** Exceptions make the function larger and slower here.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Debug builds only
- **Must stay the same:** Same update order
- **How to prove it:** Seeded replay
- **Gain:** 0.04 ms/frame measured in an empty spot; grows with objects
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-BUILD
- **Where:** AlterScheduler.cpp:38-49 (VALIDATE\_OBJECTS 1, typeid inside try/catch), called about four times per object
- **Recommendation:** Modernise: compile out in the player build after a clean run with it on.

### <a name="core-20"></a>CORE-20: Two update phases, and a finishing pass after all objects

**Still makes sense: yes** · Experience

- **Why:** Stated: finishing work must see every object already updated.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Needed.
- **Browser today:** Needed. It is also a natural join point for jobs.
- **If it changed, a player would notice:** Attached or dependent objects would lag.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** AlterScheduler.h:25; conclude lists
- **Recommendation:** Keep.

### <a name="core-21"></a>CORE-21: Only the top-most parent is scheduled; it updates its children

**Still makes sense: yes** · Experience

- **Why:** Stated in comments there.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Keeps riders, weapons and contents in step.
- **Browser today:** Same. It means a whole tree is one unit of parallel work.
- **If it changed, a player would notice:** Held items would lag.
- **Must stay the same:** Parent before child
- **How to prove it:** none needed
- **Effort:** S
- **Where:** Object.cpp:2996-3065
- **Recommendation:** Keep.

### <a name="core-22"></a>CORE-22: Order inside an object: appearance, controller, dynamics, children, contents

**Still makes sense: yes** · Experience

- **Why:** Stated: "characters assume appearances get an alter() prior to the controller".
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Needed.
- **Browser today:** Needed.
- **If it changed, a player would notice:** Characters would react a frame late or early.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** Object.cpp alter
- **Recommendation:** Keep.

### <a name="core-23"></a>CORE-23: List walk starts again after an object is deleted

**Still makes sense: partly** · Limit

- **Why:** Stated: "very inefficient", accepted because it is rare.
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** Fine when deletions are rare.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Stable intrusive iteration
- **Must stay the same:** Update order
- **How to prove it:** Seeded replay
- **Gain:** not known; not in p1
- **Effort:** M
- **Risk:** medium
- **Where:** AlterScheduler.cpp near 1295
- **Recommendation:** Keep unless a crowd profile shows it.

### <a name="core-24"></a>CORE-24: Property search counts every lookup in release

**Still makes sense: no** · Limit

- **Why:** Counted: a map insert and counter on each miss of the cached pointers; only a debug report reads it.
- **Does the reason still hold:** No
- **Native x64 today:** Wasted work.
- **Browser today:** Wasted work, and an unprotected shared write, so it blocks any parallel use of getProperty.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Compile out
- **Must stay the same:** Return values
- **How to prove it:** Unit test on property lookup
- **Gain:** not separately visible in p1; must go before threading
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** Object.cpp:2372-2398, report at 497-501
- **Recommendation:** Modernise: remove from player builds.

### <a name="core-25"></a>CORE-25: Hot properties cached beside the property list

**Still makes sense: yes** · Limit

- **Why:** Inferred: searching the list was too slow.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Still a good trade.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** Object.h/.cpp: container, collision and containedBy pointers
- **Recommendation:** Keep.

### <a name="core-26"></a>CORE-26: World position worked out only when asked, then remembered

**Still makes sense: partly** · Limit

- **Why:** Inferred: avoids matrix work for objects nobody asks about.
- **Original limit:** No number
- **Does the reason still hold:** On one thread yes
- **Native x64 today:** Fine.
- **Browser today:** Fine on one thread. Two readers could both write the cached value, so jobs must not call it on dirty objects.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** A pass that settles positions before the join
- **Must stay the same:** Bit-identical matrices
- **How to prove it:** Hash of all world matrices
- **Gain:** 0.46 ms/frame spent in it (p1)
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** PERF-CPU
- **Where:** Object.cpp:1432-1458 (dirty flag)
- **Recommendation:** Keep; refresh all needed positions before starting jobs.

### <a name="core-27"></a>CORE-27: Change listeners sorted by priority, then by memory address

**Still makes sense: partly** · Experience

- **Why:** Counted from the code; reason for address order is likely just to make entries unique (inferred).
- **Does the reason still hold:** Partly
- **Native x64 today:** Order among equal priorities can differ from run to run.
- **Browser today:** Address order differs from native, so order can differ between the two.
- **If it changed, a player would notice:** Normally nothing.
- **Modern way:** Registration order
- **Must stay the same:** Priority order
- **How to prove it:** World-parity dump
- **Effort:** S
- **Risk:** medium
- **Where:** Object.cpp notification lists
- **Recommendation:** Keep. If a parity difference traces here, sort by registration order.

### <a name="core-28"></a>CORE-28: Moving objects update every frame even when at rest

**Still makes sense: partly** · Limit

- **Why:** Stated: "if worthwhile, figure out a way ... for now, all simple dynamics get an alter every frame".
- **Does the reason still hold:** No
- **Native x64 today:** Cost only where such objects exist.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing if done right.
- **Modern way:** Sleep when all speeds are zero
- **Must stay the same:** First frame of movement not lost
- **How to prove it:** Compare positions of spinning objects
- **Gain:** not known
- **Effort:** M
- **Risk:** medium
- **Where:** SimpleDynamics.cpp:101-107; StateDynamics.cpp:79-83
- **Recommendation:** Low priority; needs a wake-up when speed is set.

### <a name="core-29"></a>CORE-29: Every camera updates every frame

**Still makes sense: yes** · Limit

- **Why:** Stated: messages could change at any time; "not an efficient solution".
- **Does the reason still hold:** Partly
- **Native x64 today:** A handful of cameras; no cost worth removing.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Gain:** under 0.1 ms/frame
- **Effort:** S
- **Where:** CameraController.cpp:43-48
- **Recommendation:** Keep.

### <a name="core-30"></a>CORE-30: Ship debris splits large pieces one step per frame

**Still makes sense: partly** · Limit · [Question 1](README.md#decisions-for-akilleez)

- **Why:** Stated: "split up large pieces, one per frame".
- **Original limit:** One split per piece per frame
- **Does the reason still hold:** Partly
- **Native x64 today:** Look depends on frame rate.
- **Browser today:** Explosions break up slower at a low frame rate.
- **If it changed, a player would notice:** Debris would break up at an even pace.
- **Modern way:** Split on a fixed time step
- **Must stay the same:** Random draws for the cut planes
- **How to prove it:** Space replay at 30 and 144 fps
- **Gain:** not known
- **Effort:** M
- **Risk:** medium
- **Where:** ShipObjectDestruction.cpp:957
- **Recommendation:** Ask Akilleez; space is less urgent.

## Rules tied to frame count

### <a name="core-31"></a>CORE-31: Remote creature speed smoothed by a fixed share per frame

**Still makes sense: no** · Limit · [Question 1](README.md#decisions-for-akilleez)

- **Why:** Stated for 0.75: closer to 1.0 means more running in place, closer to 0 a faster snap to standing. The frame rate it was tuned at is not given.
- **Original limit:** Per frame, no time step
- **Does the reason still hold:** No
- **Native x64 today:** An NPC's animation speed takes 34 frames to halve its error (0.98 per frame): 0.57 s at 60 fps, 0.24 s at 144.
- **Browser today:** 0.76 s at 45 fps, 6 s at the profiled 5.5 fps. Long foot sliding at low frame rates.
- **If it changed, a player would notice:** How long feet slide or run in place when others stop.
- **Modern way:** factor = base ^ (elapsed \* reference fps)
- **Must stay the same:** Identical at the reference rate
- **How to prove it:** Speed curve at 30, 45, 60, 144 fps
- **Gain:** feel, not speed
- **Effort:** S
- **Risk:** medium: feel
- **Where:** RemoteCreatureController.cpp:64 (0.75), 97-101 (0.8/0.98/0.3), used at 484,505,507
- **Recommendation:** Ask Akilleez which frame rate is the reference; 60 is a guess, not evidence.

### <a name="core-32"></a>CORE-32: Idle fidgets stop 30 frames after a character was last drawn

**Still makes sense: partly** · Limit

- **Why:** Inferred from "30 \* 1": one second at 30 fps.
- **Original limit:** 1 s at 30 fps
- **Does the reason still hold:** No
- **Native x64 today:** 0.2 s at 144 fps.
- **Browser today:** 0.67 s at 45 fps.
- **If it changed, a player would notice:** Almost nothing: a character that has just come back into view may skip a fidget. It also changes how often random numbers are drawn.
- **Modern way:** Time instead of frames
- **Must stay the same:** Random draw order
- **How to prove it:** Seeded replay
- **Effort:** S
- **Risk:** low
- **Where:** ActionGeneratorSkeletalAnimation.cpp:60-100; ConfigClientSkeletalAnimation.cpp:136 (30 \* 1)
- **Recommendation:** Keep; note only.

### <a name="core-33"></a>CORE-33: Unused character detail levels freed after a number of frames set by memory size

**Still makes sense: partly** · Limit

- **Why:** Stated: 256 MB gives 30 s at 15 fps, 512 MB gives 60 s, more is "~unlimited" (600 \* 15 frames).
- **Original limit:** 256 / 512 MB; 15 fps
- **Does the reason still hold:** No
- **Native x64 today:** Our limit is far above 600 MB, so 9000 frames: 62 s at 144 fps.
- **Browser today:** 200 s at 45 fps.
- **If it changed, a player would notice:** A rebuild hitch when an old detail level is needed again.
- **Modern way:** Free on memory pressure
- **Must stay the same:** Same meshes
- **How to prove it:** Count rebuilds in a town walk
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-STREAM
- **Where:** ConfigClientSkeletalAnimation.cpp:81-86; SkeletalAppearance2.cpp:4376
- **Recommendation:** Modernise gently: never free while memory is plentiful.

### <a name="core-34"></a>CORE-34: Hologram flicker: two looks swapped each frame, with random blanks

**Still makes sense: partly** · Art · [Question 1](README.md#decisions-for-akilleez)

- **Why:** Counted from the code. The look is art; tying it to frames is inferred to be convenience.
- **Original limit:** One swap per frame
- **Does the reason still hold:** Look yes, frame link no
- **Native x64 today:** At 144 fps the two frames blend into an even look; blanks come 2.4 times as often as at 60.
- **Browser today:** At 45 fps it flickers more slowly.
- **If it changed, a player would notice:** A visible change of flicker.
- **Modern way:** Fixed flicker rate
- **Must stay the same:** Both looks and the blank odds
- **How to prove it:** Side-by-side capture at 60 fps
- **Effort:** S
- **Risk:** medium
- **Owner or related work:** KEEP
- **Where:** SkeletalAppearance2.cpp:1610-1613; blank chance 1 in 30, 120 or 480 at 4632-4642
- **Recommendation:** Keep. Ask Akilleez before linking it to time.

### <a name="core-35"></a>CORE-35: Collision sleeps after three quiet frames

**Still makes sense: yes** · Limit

- **Why:** Counted: idle counter. Reason for 3 unknown.
- **Original limit:** 3 frames
- **Does the reason still hold:** Yes
- **Native x64 today:** Works at any rate: movement wakes it.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** CollisionProperty.cpp:87-101 (-10 for AI when added)
- **Recommendation:** Keep.

## Characters and animation

### <a name="core-36"></a>CORE-36: Characters smaller than a quarter of the screen use one bone per vertex

**Still makes sense: no** · Limit · [Question 8](README.md#decisions-for-akilleez)

- **Why:** Inferred: blending several bones per vertex was too costly for a processor. The template flag "must use soft skinning" exists for models where it looked wrong.
- **Original limit:** Screen height fraction 0.25
- **Does the reason still hold:** No
- **Native x64 today:** The full blend is cheap enough today for several characters, though not measured.
- **Browser today:** Costs processor time while skinning stays on the game thread; almost free if done by the graphics card.
- **If it changed, a player would notice:** Elbows, shoulders and knees of people beyond a few metres would bend smoothly instead of creasing. The picture changes, for the better.
- **Modern way:** Soft skinning at all sizes, or on the graphics card
- **Must stay the same:** Near characters bit-identical
- **How to prove it:** Side-by-side captures of a crowd; triangle hashes near the camera
- **Gain:** costs time; amount not known (no crowd profiled)
- **Effort:** S on native, M in browser
- **Risk:** low
- **Owner or related work:** GFX, Akilleez
- **Where:** ConfigClientSkeletalAnimation.cpp:91 (1/4); SkeletalAppearance2.cpp:1751-1756
- **Recommendation:** Ask Akilleez. It is an HD detail improvement available on both.

### <a name="core-37"></a>CORE-37: Characters under 1/200 of the screen stop moving their skin; under 1/100 are not drawn

**Still makes sense: partly** · Limit · [Question 8](README.md#decisions-for-akilleez)

- **Why:** Counted. At 1/100 they are already skipped, so the 1/200 rule can never apply with these values.
- **Original limit:** 1/100 = 22 pixels at 4K height
- **Does the reason still hold:** Partly: it is a resolution-relative cut
- **Native x64 today:** At 4K a 22-pixel person is easy to see, yet vanishes.
- **Browser today:** Same as native.
- **If it changed, a player would notice:** Distant people would stay visible further away.
- **Modern way:** Lower fraction at higher resolution
- **Must stay the same:** Near view unchanged
- **How to prove it:** Walk away from an NPC, log the distance where it disappears
- **Gain:** costs time; not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** Akilleez
- **Where:** ConfigClientSkeletalAnimation.cpp:88-89; SkeletalAppearance2.cpp:1567,1751
- **Recommendation:** Ask Akilleez: it was tuned for lower screens (inferred).

### <a name="core-38"></a>CORE-38: Crowd manager: only 2.5 full-detail characters, simpler skinning from the 5th, half-rate from the 10th

**Still makes sense: no** · Limit

- **Why:** Counted. The limits show processor skinning was the bottleneck (inferred).
- **Original limit:** 2.5 / 5 / 10 characters
- **Does the reason still hold:** No
- **Native x64 today:** Off in the shipped HD config (user.cfg lodManagerEnable=0). A saved player option can turn it back on (it is registered as one).
- **Browser today:** Same. A check that no saved option re-enables it would be sensible.
- **If it changed, a player would notice:** If on: visible loss of detail in crowds.
- **Must stay the same:** Off
- **How to prove it:** Read the live value in a town
- **Effort:** S
- **Where:** CharacterLodManager.cpp:118-121,183-240; ConfigClientSkeletalAnimation.cpp:131-134
- **Recommendation:** Keep it off.

### <a name="core-39"></a>CORE-39: Detail levels switch at 20, 10 and 5 % of the screen

**Still makes sense: partly** · Experience

- **Why:** Counted. HD doubles the distance through the bias.
- **Original limit:** 4/20, 2/20, 1/20
- **Does the reason still hold:** Partly
- **Native x64 today:** HD already chose its answer.
- **Browser today:** Same setting. The saved-option path decides the final value; not checked at run time.
- **If it changed, a player would notice:** Higher bias = more detail far away.
- **Must stay the same:** lodBias 2.0
- **How to prove it:** none needed
- **Effort:** S
- **Where:** ConfigClientSkeletalAnimation.cpp:93-95; SkeletalAppearance2.cpp calculateDisplayLodIndex; remaster\_gfx.cfg lodBias=2.0
- **Recommendation:** Keep the HD value.

### <a name="core-40"></a>CORE-40: Skinning on the processor

**Still makes sense: partly** · Limit

- **Why:** Stated: "Collision and shadows require CPU access to the position info".
- **Original limit:** Cards without enough bone constants are the likely other reason (inferred)
- **Does the reason still hold:** Partly
- **Native x64 today:** Shadow volumes and picking still read the points.
- **Browser today:** Same need, but copying points to the card each frame costs too. RENDER-ARCH does not cover it in detail.
- **If it changed, a player would notice:** Nothing if identical.
- **Modern way:** Worker jobs per character; later graphics-card skinning with a processor copy for picking and shadows
- **Must stay the same:** Bit-identical points for shadows and picking
- **How to prove it:** Hash of skinned points per character
- **Gain:** small in p1: one character. The whole skeleton cost was 0.38 ms; a crowd profile is needed
- **Effort:** L
- **Risk:** medium
- **Owner or related work:** RENDER-ARCH, PERF-CPU
- **Where:** SoftwareBlendSkeletalShaderPrimitive.cpp:500-560
- **Recommendation:** Modernise later: jobs first (same maths), graphics card second.

### <a name="core-41"></a>CORE-41: Skinned points written to main memory, then copied to the card buffer

**Still makes sense: partly** · Limit

- **Why:** Stated in the comment: memory traded for one quick copy, and no card buffer per part.
- **Original limit:** Card memory
- **Does the reason still hold:** Partly
- **Native x64 today:** Still reasonable.
- **Browser today:** The copy crosses into the browser again. Set 7 buffer work and the render worker change this path.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Write straight into the frame ring; keep the copy only when shadows or picking need it
- **Must stay the same:** Same bytes
- **How to prove it:** Buffer hash
- **Gain:** not known
- **Effort:** M
- **Risk:** low
- **Owner or related work:** RENDER-ARCH
- **Where:** SoftwareBlendSkeletalShaderPrimitive.cpp:532-552
- **Recommendation:** Fold into RENDER-ARCH.

### <a name="core-42"></a>CORE-42: Run-time test for SSE before using fast skinning

**Still makes sense: no** · Port

- **Why:** Stated: "If it raises an exception, the CPUID instruction doesn't exist".
- **Original limit:** Processors without SSE
- **Does the reason still hold:** No
- **Native x64 today:** Every x64 processor has it.
- **Browser today:** Answer is fixed at build time already.
- **If it changed, a player would notice:** Nothing, provided the same path is chosen.
- **Modern way:** Always the SSE path
- **Must stay the same:** Exact float results of that path
- **How to prove it:** test/skin\_parity\_test.cpp
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PORT
- **Where:** SseMath.cpp:225 onward; SoftwareBlendSkeletalShaderPrimitive.cpp:75-84,359
- **Recommendation:** Harmless; remove only with the skin-parity test.

### <a name="core-43"></a>CORE-43: A character's pose is worked out when first needed, once per frame

**Still makes sense: yes** · Limit

- **Why:** Stated: the costly part "may not be called for off-screen skeletons".
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Off-screen characters cost only bookkeeping.
- **Browser today:** Same. For jobs, poses of characters known to be visible can be worked out ahead.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** Not posing unseen characters
- **How to prove it:** none needed
- **Effort:** S
- **Where:** Skeleton.cpp:1342-1365,1538,1751; TransformAnimationResolver getTransformComponents (evaluated flags); Track.cpp:100-125
- **Recommendation:** Keep the rule; it already does the right thing for unseen characters.

### <a name="core-44"></a>CORE-44: Two extra rotations multiplied for every bone

**Still makes sense: partly** · Limit

- **Why:** Stated: "quat multiply is expensive: since many joints have identity pre-multiplies, should check for this".
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** Small cost.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing if results are bit-identical; skipping an identity multiply can change signs of zero.
- **Modern way:** Flag identity rotations at load
- **Must stay the same:** Bit-identical poses
- **How to prove it:** Hash of poses over all animations
- **Gain:** not known; whole skeleton 0.38 ms for one character
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** Skeleton.cpp:905,1282,1427
- **Recommendation:** Low priority.

### <a name="core-45"></a>CORE-45: Rotations packed in 32 bits (11+11+10), w rebuilt with a square root

**Still makes sense: yes** · Limit

- **Why:** Counted: three parts in one 32-bit word; @todo asks for a faster square root.
- **Original limit:** 32 bits per key
- **Does the reason still hold:** Data: yes. Todo: no
- **Native x64 today:** The data is authored this way. Hardware square root is quick.
- **Browser today:** Same.
- **If it changed, a player would notice:** A different square root would move joints slightly.
- **Must stay the same:** Exact values
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high if touched
- **Owner or related work:** KEEP
- **Where:** sharedMath CompressedQuaternion.cpp doExpand, 378
- **Recommendation:** Keep the format and the exact square root.

### <a name="core-46"></a>CORE-46: Movement blends and animation priorities, 0.25 s blend time

**Still makes sense: yes** · Art

- **Why:** Counted. Part of the motion design.
- **Original limit:** 0.25 s
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Different feel of every move.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** KEEP
- **Where:** ConfigClientSkeletalAnimation.cpp:144; TrackAnimationController
- **Recommendation:** Keep.

### <a name="core-47"></a>CORE-47: At most 4 animation steps per frame

**Still makes sense: partly** · Limit

- **Why:** Stated: more than that "is a bug and could cause an infinite loop".
- **Original limit:** 4 per frame
- **Does the reason still hold:** Yes
- **Native x64 today:** Fine.
- **Browser today:** At very low frame rates a short loop could need more than 4 steps and fall behind.
- **If it changed, a player would notice:** Rare drift of very short loops below about 10 fps.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** TrackAnimationController\_Track.cpp:35-41
- **Recommendation:** Keep.

### <a name="core-48"></a>CORE-48: Editable animation tables used in the game

**Still makes sense: partly** · Limit

- **Why:** Stated: "Someday make non-editable, more efficient versions".
- **Does the reason still hold:** Partly
- **Native x64 today:** Some memory.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Packed read-only tables
- **Must stay the same:** Same action choice
- **How to prove it:** Compare all state paths
- **Gain:** not known
- **Effort:** L
- **Risk:** medium
- **Where:** SetupClientSkeletalAnimation.cpp:175
- **Recommendation:** Not worth doing without a memory figure.

### <a name="core-49"></a>CORE-49: Linear searches in animation states and priority names

**Still makes sense: yes** · Limit

- **Why:** Stated @todo for a sorted vector.
- **Original limit:** Small tables
- **Does the reason still hold:** Yes at this size
- **Native x64 today:** Fine.
- **Browser today:** Fine.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Gain:** not visible in p1
- **Effort:** S
- **Where:** AnimationState.cpp:38,100; AnimationPriorityMap.cpp:111
- **Recommendation:** Keep.

### <a name="core-50"></a>CORE-50: Small distant characters merged into shared draws

**Still makes sense: yes** · Limit

- **Why:** Inferred: fewer draws. The buffer check exists because one dynamic buffer is shared.
- **Original limit:** 1/16 of the screen
- **Does the reason still hold:** More than before
- **Native x64 today:** Useful.
- **Browser today:** Very useful: draws are what costs most in a browser.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Larger batches
- **Must stay the same:** Draw order for see-through parts
- **How to prove it:** Pixel compare of a crowd
- **Gain:** not known
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** RENDER-ARCH
- **Where:** FullGeometrySkeletalAppearanceBatchRenderer.cpp:315-335; ConfigClientSkeletalAnimation.cpp:90 (1/16)
- **Recommendation:** Keep; RENDER-ARCH may extend it.

## Plants and picking

### <a name="core-51"></a>CORE-51: Every static plant is updated every frame

**Still makes sense: no** · Limit

- **Why:** Inferred: left from when plants swayed. The result that says "nothing to do" (keepNoAlter) is ignored.
- **Does the reason still hold:** No
- **Native x64 today:** Wasted work on native too; HD extends plants to 1024 m, so there are far more of them.
- **Browser today:** The largest cost inside the "animation" line of p1: most of it is not animation.
- **If it changed, a player would notice:** Nothing, if fades still run.
- **Modern way:** Keep a list of plants that are fading or loading; skip the rest
- **Must stay the same:** Fade-in and cross-fade times; wake when detail level changes; same elapsed time to those that run
- **How to prove it:** Pixel compare during a walk with fades; count of updated plants
- **Gain:** 3.35 of 3.78 ms/frame measured in the plant objects; nearly all of the 3.35 should go when standing (estimate)
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-BUFFERS (a141b7969cf45a243) has taken it
- **Where:** ClientStaticRadialFloraManager.cpp:649 onward; per plant at 367. The sway code sits in the branch that is not compiled
- **Recommendation:** Modernise first. Honour the returned result, as the object scheduler already does.

### <a name="core-52"></a>CORE-52: Mouse pick tests every plant in a straight list each frame

**Still makes sense: no** · Limit

- **Why:** Inferred: plants were few and near. Other objects use a sphere tree.
- **Does the reason still hold:** No
- **Native x64 today:** HD multiplied the plant count.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing: same plant must be picked.
- **Modern way:** Walk the plant grid along the ray
- **Must stay the same:** Same nearest hit, including ties
- **How to prove it:** Compare old and new answers for a million recorded rays
- **Gain:** 2.26 ms/frame measured; not in the RENDER-ARCH sum
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-BUFFERS (a141b7969cf45a243) has taken it
- **Where:** ClientStaticRadialFloraManager.cpp:951 collide; called from the HUD through ClientWorld::internalCollide
- **Recommendation:** Modernise: search only grid cells the ray crosses.

### <a name="core-53"></a>CORE-53: Pick under the cursor every frame

**Still makes sense: yes** · Experience

- **Why:** Inferred: name and cursor must follow at once.
- **Original limit:** Each frame
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep; make each pick cheap instead.
- **If it changed, a player would notice:** Cursor would lag.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** SwgCuiHudGround update (3.07 ms/frame in p1)
- **Recommendation:** Keep.

## Collision and movement

### <a name="core-54"></a>CORE-54: On the client only your own character collides with walls

**Still makes sense: yes** · Experience

- **Why:** Stated: "On the client, remote creatures and players don't collide with statics".
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** The server decides for others.
- **Browser today:** Same.
- **If it changed, a player would notice:** Others would stick or slide.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** SpatialDatabase.cpp:179-185
- **Recommendation:** Keep.

### <a name="core-55"></a>CORE-55: Movement tested in 2 m pieces, with warp limits of 20 and 250 pieces

**Still makes sense: yes** · Experience

- **Why:** Stated for the near limit: the player must not be able to warp through; it is an exploit.
- **Original limit:** 2 m; 20 / 250 pieces
- **Does the reason still hold:** Yes
- **Native x64 today:** Rules of play.
- **Browser today:** Rules of play.
- **If it changed, a player would notice:** Walking through walls or being held back.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high
- **Owner or related work:** KEEP
- **Where:** CollisionWorld.cpp:69-70 and near
- **Recommendation:** Keep.

### <a name="core-56"></a>CORE-56: Hop height 0.30 m, wall gap 0.01 m, line-of-sight heights

**Still makes sense: yes** · Experience

- **Why:** Stated beside each value.
- **Original limit:** 0.30 m, 0.01 m, 4 to 64 m
- **Does the reason still hold:** Yes
- **Native x64 today:** Must match the server.
- **Browser today:** Same.
- **If it changed, a player would notice:** Movement disagrees with the server.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high
- **Owner or related work:** KEEP
- **Where:** ConfigSharedCollision.cpp:67-73
- **Recommendation:** Keep.

### <a name="core-57"></a>CORE-57: Test against walls in the next room left out as too costly

**Still makes sense: no** · Limit

- **Why:** Stated, 13 Nov 2003: "this test is too expensive right now, and we can live without it".
- **Original limit:** Time per step in 2003
- **Does the reason still hold:** Cost: no
- **Native x64 today:** Affordable today.
- **Browser today:** Affordable today.
- **If it changed, a player would notice:** Rare corner cases at doorways would behave differently.
- **Modern way:** Re-enable
- **Must stay the same:** Agreement with the server
- **How to prove it:** Doorway walk tests against the server
- **Gain:** none; costs a little
- **Effort:** S
- **Risk:** high
- **Where:** Footprint.cpp:591
- **Recommendation:** Ask Akilleez. Switching it on changes movement; the server will not match.

### <a name="core-58"></a>CORE-58: A full text report of collision work built every frame

**Still makes sense: no** · Limit

- **Why:** Counted: about 14 sprintf calls; the text is used only when a frame needs over 100 ms and logging is on.
- **Does the reason still hold:** No
- **Native x64 today:** Wasted.
- **Browser today:** Wasted, and formatting numbers is slow here.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Move the call into the 100 ms branch
- **Must stay the same:** Same log text
- **How to prove it:** Force a long frame, compare text
- **Gain:** about 0.01 ms/frame seen in p1 (mostly inlined; may be more)
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** CollisionWorld.cpp:474,531,936-1010
- **Recommendation:** Modernise: build it only when it is printed.

### <a name="core-59"></a>CORE-59: x87 set to 64-bit precision around collision

**Still makes sense: no** · Limit

- **Why:** Counted: compiled only when \_M\_IX86.
- **Original limit:** 80-bit x87 registers
- **Does the reason still hold:** No
- **Native x64 today:** Not compiled in x64.
- **Browser today:** Not compiled.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** PORT
- **Where:** CollisionWorld.cpp, only for 32-bit x86
- **Recommendation:** Keep; dead in our builds.

### <a name="core-60"></a>CORE-60: Floor and mesh searches by brute force

**Still makes sense: unknown** · Limit

- **Why:** Stated @todo and "slow" notes.
- **Original limit:** Small floors
- **Does the reason still hold:** Unknown
- **Native x64 today:** No indoor profile exists.
- **Browser today:** No indoor profile exists.
- **If it changed, a player would notice:** Nothing if the same triangle wins.
- **Modern way:** Box tree (exists for meshes)
- **Must stay the same:** Same triangle, including ties
- **How to prove it:** Random points: old and new answers equal
- **Gain:** not known
- **Effort:** M
- **Risk:** medium
- **Where:** FloorMesh.cpp:518,548; CollisionMesh.cpp:307; CollisionWorld.cpp:1635
- **Recommendation:** Profile a cantina and a starport first.

### <a name="core-61"></a>CORE-61: Sphere tree puts a new object in the first node that fits

**Still makes sense: yes** · Limit

- **Why:** Stated: "for faster insert times"; change if trees get unbalanced.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Works: 0.37 ms for all object picks.
- **Browser today:** Same.
- **If it changed, a player would notice:** Hit order among equals could change.
- **Must stay the same:** Query result order
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** medium
- **Where:** SphereTreeNode.h:350
- **Recommendation:** Keep.

### <a name="core-62"></a>CORE-62: Warning at 3000 colliding objects

**Still makes sense: unknown** · Limit

- **Why:** Counted.
- **Original limit:** 3000
- **Does the reason still hold:** Unknown
- **Native x64 today:** Only a warning.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** CollisionWorld.cpp
- **Recommendation:** Keep; look for it in town logs.

## Memory

### <a name="core-63"></a>CORE-63: Own memory manager instead of the system one

**Still makes sense: partly** · Limit

- **Why:** Inferred: owner tracking, guard patterns and a hard limit in debug builds.
- **Original limit:** 32-bit address space
- **Does the reason still hold:** Partly
- **Native x64 today:** A modern allocator is likely quicker; not measured here.
- **Browser today:** PERF-BUILD has tests of several allocators; I did not read a conclusion there.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** mimalloc or similar behind the same interface
- **Must stay the same:** 16-byte alignment; zero-fill behaviour
- **How to prove it:** PERF-BUILD replay
- **Gain:** at most 0.50 ms/frame in p1 for all allocation, standing still
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** PERF-BUILD
- **Where:** sharedMemoryManager MemoryManager.cpp
- **Recommendation:** Follow PERF-BUILD; do not start a second study.

### <a name="core-64"></a>CORE-64: Free blocks in an unbalanced search tree, best fit, one lock

**Still makes sense: partly** · Limit

- **Why:** Stated @todo: "consider making the ternary search tree balanced".
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** One lock for all threads.
- **Browser today:** Lock costs more in WebAssembly and would limit worker jobs.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Per-thread caches
- **Must stay the same:** As above
- **How to prove it:** PERF-BUILD replay
- **Gain:** included above
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** PERF-BUILD
- **Where:** MemoryManager.cpp near 1012
- **Recommendation:** Matters once jobs exist: jobs should not allocate.

### <a name="core-65"></a>CORE-65: Limit of 1536 MB on 32-bit; 75 % of memory, 4 to 16 GB, on 64-bit

**Still makes sense: yes** · Limit

- **Why:** Stated: "without PAE enabled 2048 is the max ... SWG crashes if we give it all the RAM".
- **Original limit:** 2 GB address space
- **Does the reason still hold:** No for 64-bit
- **Native x64 today:** Already modernised.
- **Browser today:** Already modernised; the browser's own limit applies on top.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** WinMain.cpp:44-97
- **Recommendation:** Keep.

### <a name="core-66"></a>CORE-66: Block size kept in a signed 32-bit number

**Still makes sense: partly** · Limit

- **Why:** Counted.
- **Original limit:** 2 GB per region
- **Does the reason still hold:** Yes in practice
- **Native x64 today:** No single block comes near.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** 64-bit size
- **Must stay the same:** Header size and alignment
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PORT
- **Where:** MemoryManager.cpp block header
- **Recommendation:** Keep; add a clear failure if ever exceeded.

### <a name="core-67"></a>CORE-67: Fixed-size pools for small objects, 64 at a time, never returned

**Still makes sense: partly** · Limit

- **Why:** Inferred: general allocation was slow and fragmented a 32-bit space.
- **Original limit:** 64 elements
- **Does the reason still hold:** Partly
- **Native x64 today:** Still quick.
- **Browser today:** One lock is shared by all pools.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Per-pool lock
- **Must stay the same:** Same addresses are not required
- **How to prove it:** Unit test
- **Gain:** lock share small; all lock work together 0.84 ms, 0.68 of it elsewhere
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-BUILD
- **Where:** MemoryBlockManager.cpp; live.cfg memoryBlockManagerForceAllNonShared=1
- **Recommendation:** Keep. For jobs: a lock per pool or none.

### <a name="core-68"></a>CORE-68: Appearance templates kept 15 s after last use, plus up to 5 s

**Still makes sense: partly** · Limit

- **Why:** Counted. Inferred: memory against reload time.
- **Original limit:** 15 s
- **Does the reason still hold:** No with 16 GB
- **Native x64 today:** Longer keeping would avoid reloads.
- **Browser today:** Reloads hitch more here.
- **If it changed, a player would notice:** Fewer hitches when turning back or re-entering a building.
- **Modern way:** appearanceTemplateListKeepTime=300 or free on pressure
- **Must stay the same:** Which file version loads
- **How to prove it:** Walk in and out of a cantina, count reloads
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-STREAM
- **Where:** ConfigSharedObject.cpp:58-59; AppearanceTemplateList::update
- **Recommendation:** Modernise: longer time in config, after PERF-STREAM measures memory.

### <a name="core-69"></a>CORE-69: Reference counting by hand, not safe across threads

**Still makes sense: partly** · Limit

- **Why:** Inferred: one thread.
- **Original limit:** One thread
- **Does the reason still hold:** For one thread yes
- **Native x64 today:** Fine.
- **Browser today:** Jobs must not fetch or release.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Hold references on the game thread for the length of the job
- **Must stay the same:** Lifetime of resources
- **How to prove it:** Debug check of thread in fetch/release
- **Effort:** S
- **Risk:** low
- **Owner or related work:** RENDER-ARCH
- **Where:** AppearanceTemplate, ShaderTemplate and similar fetch/release
- **Recommendation:** Keep; make it a rule for jobs.

### <a name="core-70"></a>CORE-70: Watcher pointers: each object lists who points at it; 256 lists kept ready

**Still makes sense: yes** · Limit

- **Why:** Counted; @todo about shrinking.
- **Original limit:** 256 lists
- **Does the reason still hold:** Yes
- **Native x64 today:** Works.
- **Browser today:** Works; not usable from jobs.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Gain:** not visible in p1
- **Effort:** S
- **Where:** Watcher.cpp:21-60,134
- **Recommendation:** Keep.

## Names, hashing and containers

### <a name="core-71"></a>CORE-71: Names carry a CRC so most comparisons are one number

**Still makes sense: yes** · Limit

- **Why:** Stated: only "if the CRC's match are they compared by strcmp()".
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Good design, and the CRC values are in data files and the network protocol.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** CRC polynomial, lower-casing, sort order (CRC first)
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high if touched
- **Owner or related work:** KEEP
- **Where:** CrcLowerString.h:22-54; Crc.cpp
- **Recommendation:** Keep the values exactly.

### <a name="core-72"></a>CORE-72: CRC one byte at a time from a 256-entry table

**Still makes sense: partly** · Limit

- **Why:** Counted.
- **Original limit:** 1 KB table
- **Does the reason still hold:** Partly
- **Native x64 today:** Fine for short names.
- **Browser today:** Fine for short names.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Slice-by-4 table
- **Must stay the same:** Same values
- **How to prove it:** Compare on every file name
- **Gain:** not visible in p1
- **Effort:** S
- **Risk:** low
- **Owner or related work:** LOAD
- **Where:** Crc.cpp calculate
- **Recommendation:** Only if a loading profile shows it.

### <a name="core-73"></a>CORE-73: Water and world names searched as text while drawing

**Still makes sense: no** · Limit

- **Why:** Not original: renderer and HD work.
- **Does the reason still hold:** No
- **Native x64 today:** Not on native in this form.
- **Browser today:** Largest string cost of all.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Remember the answer per shader
- **Must stay the same:** Same exclusions
- **How to prove it:** PERF-CPU patch 01
- **Gain:** 15 to 17 ms/frame in p1
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU 01
- **Where:** excludedWorldName and Web::prepare in the renderer
- **Recommendation:** Already owned.

### <a name="core-74"></a>CORE-74: Vertex-format lookup behind a lock for every terrain piece

**Still makes sense: no** · Limit

- **Why:** Inferred: formats are made on demand and shared with the loading thread.
- **Does the reason still hold:** No
- **Native x64 today:** A cheap lock there.
- **Browser today:** Lock is half the cost.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Cache per terrain sorter or a lock-free table
- **Must stay the same:** Same descriptor
- **How to prove it:** Assert equal in a debug run
- **Gain:** 1.41 ms/frame measured (0.68 lock); overlaps with static terrain
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-TERRAIN
- **Where:** SystemVertexBuffer::lookupDescriptor, from ClientTerrainSorter::queue
- **Recommendation:** Modernise: remember the pointer in the caller; the answer depends only on the format flags. Static terrain removes most calls.

### <a name="core-75"></a>CORE-75: Tree maps where a hash would do

**Still makes sense: partly** · Limit

- **Why:** Inferred: STL of the time.
- **Does the reason still hold:** Partly
- **Native x64 today:** Small cost.
- **Browser today:** 0.39 ms/frame in tree operations.
- **If it changed, a player would notice:** Order of a map can decide world order, so each change needs a check.
- **Modern way:** Hash map per case
- **Must stay the same:** Walk order
- **How to prove it:** World-parity dump
- **Gain:** 0.39 ms/frame at most
- **Effort:** M
- **Risk:** medium
- **Where:** std::map across the engine; NetworkIdManager already uses hash\_map
- **Recommendation:** Only for hot maps that are never walked in order.

### <a name="core-76"></a>CORE-76: Object id hashed by its own value

**Still makes sense: yes** · Limit

- **Why:** Stated: "TODO: make better hash function".
- **Does the reason still hold:** Yes
- **Native x64 today:** Ids are spread out enough; no cost seen.
- **Browser today:** Same.
- **If it changed, a player would notice:** Walk order of the table would change.
- **Must stay the same:** Walk order
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** medium
- **Where:** sharedFoundation NetworkId.h:61
- **Recommendation:** Keep.

### <a name="core-77"></a>CORE-77: Object pointer remembered beside its id

**Still makes sense: yes** · Limit

- **Why:** Inferred: avoids a table lookup.
- **Does the reason still hold:** Yes
- **Native x64 today:** Good. It writes on read, so not for jobs.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** CachedNetworkId.cpp:170-182
- **Recommendation:** Keep.

### <a name="core-78"></a>CORE-78: Bit array keeps 16 bytes inside itself

**Still makes sense: yes** · Limit

- **Why:** Stated: "to avoid constant reallocation for small BitArray".
- **Original limit:** 128 bits
- **Does the reason still hold:** Yes
- **Native x64 today:** Good.
- **Browser today:** Good.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** Network format
- **How to prove it:** none needed
- **Effort:** S
- **Where:** BitArray.h:74-105
- **Recommendation:** Keep.

### <a name="core-79"></a>CORE-79: Slot check does the search twice

**Still makes sense: yes** · Limit

- **Why:** Stated: "This is an inefficient function".
- **Does the reason still hold:** Partly
- **Native x64 today:** Runs only when items move.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** Same result codes
- **How to prove it:** none needed
- **Effort:** S
- **Where:** SlottedContainer.cpp:590
- **Recommendation:** Keep.

## Maths and random numbers

### <a name="core-80"></a>CORE-80: One shared random generator (ran1 from Numerical Recipes)

**Still makes sense: yes** · Experience

- **Why:** Stated: algorithm source in the comment.
- **Original limit:** 32-bit arithmetic
- **Does the reason still hold:** Yes
- **Native x64 today:** Any extra or missing draw shifts all later ones.
- **Browser today:** Same. Jobs must never draw from it.
- **If it changed, a player would notice:** World details and effects differ.
- **Must stay the same:** Algorithm, seed handling, draw order
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high if touched
- **Owner or related work:** KEEP
- **Where:** RandomGenerator.cpp; Random.cpp
- **Recommendation:** Keep.

### <a name="core-81"></a>CORE-81: Some code uses the C library rand() instead

**Still makes sense: unknown** · Experience

- **Why:** Reason unknown. File names from a search that also matches wrappers; not each read.
- **Original limit:** 15-bit range on Windows
- **Does the reason still hold:** Unknown
- **Native x64 today:** Windows gives 0 to 32767.
- **Browser today:** musl gives a 31-bit range unless the platform layer changes it; not checked.
- **If it changed, a player would notice:** Particle spread or sound choice could differ from native.
- **Modern way:** Same generator as the Windows runtime
- **Must stay the same:** Range and sequence
- **How to prove it:** Print the first ten values on both
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PORT
- **Where:** WaveForm.cpp, ParticleEmitter.cpp, LightningAppearance.cpp, ColorRamp.cpp, Sound2d.cpp, SpriteAppearance.cpp, FlyByCamera.cpp and others
- **Recommendation:** PORT should check the platform layer's rand.

### <a name="core-82"></a>CORE-82: Processor precision reset every frame

**Still makes sense: no** · Limit

- **Why:** Partly stated: Report.cpp:166 describes a call resetting precision.
- **Original limit:** x87 24-bit mode
- **Does the reason still hold:** No
- **Native x64 today:** No effect on SSE maths in x64.
- **Browser today:** Does nothing.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** PORT
- **Where:** FloatingPointUnit.cpp; Os.cpp update
- **Recommendation:** Keep; costs nothing.

### <a name="core-83"></a>CORE-83: Hand-written SSE for matrices and skinning

**Still makes sense: yes** · Limit

- **Why:** Inferred: early SSE had to be written by hand.
- **Original limit:** SSE1
- **Does the reason still hold:** Partly
- **Native x64 today:** Kept as the reference result.
- **Browser today:** Translated to WebAssembly SIMD with matching results; a parity test exists.
- **If it changed, a player would notice:** Joints or shadows would move by tiny amounts.
- **Must stay the same:** Bit-identical floats
- **How to prove it:** skin\_parity\_test
- **Effort:** S
- **Risk:** high if touched
- **Owner or related work:** PORT
- **Where:** SseMath.cpp; SoftwareBlendSkeletalShaderPrimitive.cpp:1636 onward
- **Recommendation:** Keep the exact order of operations.

## Threads and background work

### <a name="core-84"></a>CORE-84: One loading thread; results handed over on the game thread

**Still makes sense: partly** · Limit · [Question 20](README.md#decisions-for-akilleez)

- **Why:** Inferred: file reads block; object creation is not thread-safe.
- **Original limit:** One disk
- **Does the reason still hold:** Partly
- **Native x64 today:** Reads are quick now; unpacking and creation dominate.
- **Browser today:** Unpacking on the game thread causes hitches.
- **If it changed, a player would notice:** Fewer hitches while moving.
- **Modern way:** Unpack textures on workers
- **Must stay the same:** Order of callbacks
- **How to prove it:** Hitch log on a fixed ride
- **Gain:** not in p1 (idle)
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** PERF-STREAM, LOAD
- **Where:** AsynchronousLoader.cpp:210, processCallbacks; ConfigSharedFile.cpp:41-43 (callbacks per frame 0 = no limit)
- **Recommendation:** Follow PERF-STREAM. A limit on callbacks per frame would change when things appear: ask Akilleez.

### <a name="core-85"></a>CORE-85: File reading thread with split reads

**Still makes sense: partly** · Limit

- **Why:** Counted: large reads are cut up so urgent ones can go first.
- **Original limit:** cms\_maxReadSize
- **Does the reason still hold:** Partly
- **Native x64 today:** Fine.
- **Browser today:** LOAD owns it.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** Order of completion
- **How to prove it:** none needed
- **Gain:** idle in p1
- **Effort:** S
- **Owner or related work:** LOAD
- **Where:** FileStreamerThread.cpp:58,178-200
- **Recommendation:** See LOAD.

### <a name="core-86"></a>CORE-86: Terrain pieces built on one background thread

**Still makes sense: partly** · Limit

- **Why:** Inferred: height and shader rules are slow.
- **Original limit:** One spare thread
- **Does the reason still hold:** Partly
- **Native x64 today:** Works.
- **Browser today:** Several workers could build pieces when riding fast; shared caches and order need study.
- **If it changed, a player would notice:** Less empty ground when moving fast.
- **Modern way:** Small worker pool
- **Must stay the same:** Same pieces, bit for bit
- **How to prove it:** Hash of finished pieces
- **Gain:** idle in p1
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** PERF-TERRAIN
- **Where:** ClientProceduralTerrainAppearance (MemberFunctionThreadZero, Gate)
- **Recommendation:** See PERF-TERRAIN.

### <a name="core-87"></a>CORE-87: Unused thread tools: blocking queue, write-once and others

**Still makes sense: no** · Limit

- **Why:** Reason unknown.
- **Does the reason still hold:** No
- **Native x64 today:** Unused.
- **Browser today:** Unused; do not build jobs on untested code.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** A small new job pool with tests
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** RENDER-ARCH
- **Where:** sharedThread; compile test under #if 0
- **Recommendation:** Leave alone.

### <a name="core-88"></a>CORE-88: Thread priorities (clock thread highest)

**Still makes sense: no** · Limit

- **Why:** Inferred: the time measurement must wake promptly.
- **Original limit:** One core
- **Does the reason still hold:** No
- **Native x64 today:** Not needed if the re-measuring goes.
- **Browser today:** Browsers have no thread priorities (W32-03).
- **If it changed, a player would notice:** Nothing.
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** W32-03
- **Where:** Clock.cpp:146
- **Recommendation:** Goes away with the clock change.

## Debug and logging in release

### <a name="core-89"></a>CORE-89: Profiler and report macros compile to nothing

**Still makes sense: yes** · Limit

- **Why:** Counted.
- **Does the reason still hold:** Yes
- **Native x64 today:** Right.
- **Browser today:** Right.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** Production.h and profiler headers (PRODUCTION=1)
- **Recommendation:** Keep.

### <a name="core-90"></a>CORE-90: C asserts still active in third-party and STL code

**Still makes sense: no** · Limit

- **Why:** Counted from the build flags.
- **Does the reason still hold:** No
- **Native x64 today:** Native release setting not checked.
- **Browser today:** Costs a little size and time.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Define NDEBUG
- **Must stay the same:** No assert with side effects
- **How to prove it:** PERF-BUILD tests
- **Gain:** see PERF-BUILD
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-BUILD
- **Where:** Build flags: NDEBUG not defined
- **Recommendation:** PERF-BUILD has a patch.

### <a name="core-91"></a>CORE-91: Loop and depth checks on containers

**Still makes sense: yes** · Limit

- **Why:** Inferred: bad data could nest containers forever.
- **Original limit:** Depth 9
- **Does the reason still hold:** Yes
- **Native x64 today:** Cheap safety against bad data.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** Depth 9 matches the server
- **How to prove it:** none needed
- **Effort:** S
- **Where:** ConfigSharedObject.cpp:60,68-69 (depth 9)
- **Recommendation:** Keep.

### <a name="core-92"></a>CORE-92: Position check on every move, plus or minus 16000 m

**Still makes sense: yes** · Limit

- **Why:** Counted.
- **Original limit:** 16000 m
- **Does the reason still hold:** Yes
- **Native x64 today:** Cheap.
- **Browser today:** Cheap.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** Object.cpp
- **Recommendation:** Keep.

## Mouse, keys and the window chain

### <a name="core-93"></a>CORE-93: Input goes down a stack of windows until one takes it

**Still makes sense: yes** · Experience

- **Why:** Counted: every event, and one update event per frame, is offered from the top window down; a window may block it.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Still a clean design. Cost is tiny.
- **Browser today:** Same.
- **If it changed, a player would notice:** Typing in chat would also move the character.
- **Must stay the same:** Order of events and which window blocks them
- **How to prove it:** none needed
- **Effort:** S
- **Where:** sharedIoWin IoWinManager.cpp processEvents; Game.cpp:1202,1234
- **Recommendation:** Keep.

### <a name="core-94"></a>CORE-94: Two message lists per controller: one being written, one being read

**Still makes sense: yes** · Experience

- **Why:** Counted: the lists swap at the start of each controller update, so a message sent during an update is read in the next one. Reason inferred: all readers in a frame see the same list.
- **Original limit:** One frame
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep. A message that arrives after the swap waits one frame, which is longer at a low frame rate. Which messages arrive late was not traced.
- **If it changed, a player would notice:** Changing it would change when actions happen.
- **Must stay the same:** When a message is seen
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high: feel
- **Owner or related work:** KEEP
- **Where:** sharedFoundation MessageQueue.cpp:303; Controller.cpp:44-52
- **Recommendation:** Keep.

### <a name="core-95"></a>CORE-95: Every reader walks the whole message list

**Still makes sense: yes** · Limit

- **Why:** Inferred: a frame holds only a few messages.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** No visible cost.
- **Browser today:** realAlter of the player is 0.04 ms in p1.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** PlayerCreatureController.cpp (read twice per frame), PlayerShipController.cpp
- **Recommendation:** Keep.

## Player movement

### <a name="core-96"></a>CORE-96: Position sent 5 times a second, with a certain message every 4 s

**Still makes sense: yes** · Experience

- **Why:** Inferred: network limits of the time. The server expects this rhythm.
- **Original limit:** 0.2 s and 4 s
- **Does the reason still hold:** The server contract: yes
- **Native x64 today:** Keep.
- **Browser today:** Keep. Below 5 fps it could not hold the rate.
- **If it changed, a player would notice:** Others would see your character move differently.
- **Must stay the same:** Rate and order of messages
- **How to prove it:** Compare packet logs
- **Effort:** S
- **Risk:** high: server
- **Owner or related work:** KEEP
- **Where:** PlayerCreatureController.cpp:178-179 (see [KEEP-18](feel-and-preservation.md#keep-18))
- **Recommendation:** Keep.

### <a name="core-97"></a>CORE-97: Slope slows you, by asking the ground for its height every frame

**Still makes sense: yes** · Experience

- **Why:** Inferred: speed must match the hill, and the server limits it as well.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep. Not visible in p1 because the character stood still; not measured on the move.
- **If it changed, a player would notice:** Running speed on hills would change.
- **Must stay the same:** Speed for each slope
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high
- **Owner or related work:** KEEP
- **Where:** PlayerCreatureController.cpp:236-290 (see [KEEP-17](feel-and-preservation.md#keep-17))
- **Recommendation:** Keep.

### <a name="core-98"></a>CORE-98: A glass wall 512 m from the edge of the world

**Still makes sense: yes** · Limit

- **Why:** Stated as a makeshift by the comment. Why 512 m is not given.
- **Original limit:** 512 m
- **Does the reason still hold:** As a rule: yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Players could walk off the map.
- **Must stay the same:** The distance
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high
- **Owner or related work:** KEEP
- **Where:** PlayerCreatureController.cpp:1172 onward; the comment says "cheese a glass wall"
- **Recommendation:** Keep.

### <a name="core-99"></a>CORE-99: Room name turned into a number again every frame indoors

**Still makes sense: no** · Limit

- **Why:** Inferred: simplest way to know when the room changes.
- **Original limit:** No number
- **Does the reason still hold:** No
- **Native x64 today:** Tiny waste.
- **Browser today:** Tiny waste; not visible in p1, which was outdoors.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Compute when the room changes
- **Must stay the same:** Same two numbers
- **How to prove it:** Compare the numbers over an indoor walk
- **Gain:** not known; small
- **Effort:** S
- **Risk:** low
- **Where:** PlayerCreatureController.cpp:2748 updateBuildingAndCellInformation
- **Recommendation:** Tidy up only when someone edits the file.

### <a name="core-100"></a>CORE-100: Test code left in the attack key

**Still makes sense: no** · Unknown

- **Why:** Stated. The variable is set and has no effect in the parts read.
- **Does the reason still hold:** No
- **Native x64 today:** Harmless.
- **Browser today:** Harmless.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Remove the variable
- **Must stay the same:** Attack key press, hold and release
- **How to prove it:** Build and try all three
- **Effort:** S
- **Risk:** low
- **Where:** PlayerCreatureController.cpp:568; the comment says "intentionally temporary, hack"
- **Recommendation:** Leave, or remove when the file is edited.

## Ships and space

### <a name="core-101"></a>CORE-101: Your own client flies your ship; the server corrects only large errors

**Still makes sense: yes** · Experience

- **Why:** Counted: the client keeps its own position unless it is farther from the server than the ship radius; other errors close at twice the frame time.
- **Original limit:** One ship radius
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep. Hides network delay.
- **Browser today:** Keep. The blend uses frame time, so the path differs slightly with frame rate.
- **If it changed, a player would notice:** Ship would feel delayed or jump.
- **Must stay the same:** Radius and rate
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high: feel
- **Owner or related work:** KEEP
- **Where:** PlayerShipController.cpp:743-749 (see [KEEP-28](feel-and-preservation.md#keep-28))
- **Recommendation:** Keep.

### <a name="core-102"></a>CORE-102: Mouse flying: the cursor is a stick, with a dead zone of 4 pixels

**Still makes sense: partly** · Experience

- **Why:** Counted: 4 pixels whatever the screen size, then scaled by the player's dead zone setting. Inferred: chosen on screens of about 1024 pixels.
- **Original limit:** 4 pixels
- **Does the reason still hold:** Partly: 4 pixels at 4K is a much smaller hand movement
- **Native x64 today:** The dead zone is about a quarter as wide as on a 1024 pixel screen, as a share of the picture.
- **Browser today:** Same.
- **If it changed, a player would notice:** A zone scaled to the picture would make small mouse movements at 4K do nothing, as on a 2003 screen. That changes the feel.
- **Modern way:** Scale by picture height
- **Must stay the same:** Feel at the original size
- **How to prove it:** Fly with both and compare turn rate against mouse offset
- **Effort:** S
- **Risk:** medium: feel
- **Owner or related work:** KEEP
- **Where:** PlayerShipController.cpp ms\_deadZone
- **Recommendation:** Ask Akilleez. The game option for the dead zone already lets a player correct it.

### <a name="core-103"></a>CORE-103: Held throttle key moves the throttle once per frame

**Still makes sense: no** · Limit

- **Why:** Counted: a fixed 0.002 or more is added every frame.
- **Original limit:** Frames, not seconds
- **Does the reason still hold:** No
- **Native x64 today:** Throttle rises about five times faster at 144 fps than at 30.
- **Browser today:** Slower than native at our lower frame rate.
- **If it changed, a player would notice:** Full throttle would take the same time on every machine; today it depends on the frame rate.
- **Modern way:** Add per second, set to match one chosen frame rate
- **Must stay the same:** Feel at the chosen frame rate
- **How to prove it:** Time from zero to full at 30, 60 and 144
- **Effort:** S
- **Risk:** medium: feel
- **Owner or related work:** [KEEP-27](feel-and-preservation.md#keep-27)
- **Where:** PlayerShipController.cpp:102-105,400-412 (see [KEEP-27](feel-and-preservation.md#keep-27))
- **Recommendation:** Ask Akilleez, together with the other frame-rate questions.

### <a name="core-104"></a>CORE-104: Autopilot and zone-edge distances are fixed numbers

**Still makes sense: yes** · Experience

- **Why:** Counted: 0.05 rad aim, 45 degrees counts as badly off, slow at 50 m, arrived at 5 m, follow at 50 m, level out after 10 s, edge warning at 400 m, turned back at 800 m. No reasons given.
- **Original limit:** As listed
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Autopilot would behave differently.
- **Must stay the same:** All values
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** KEEP
- **Where:** PlayerShipController.cpp:107-114 (see [KEEP-29](feel-and-preservation.md#keep-29))
- **Recommendation:** Keep.

### <a name="core-105"></a>CORE-105: Other ships are guessed forward, then pulled to the server position

**Still makes sense: yes** · Experience

- **Why:** Counted: guess in steps of 0.1 s; map edge margin 32 m; pull at twice the frame time. Inferred: messages are too rare to draw directly.
- **Original limit:** 0.1 s, 32 m
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Ships would stutter.
- **Must stay the same:** All values
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high
- **Owner or related work:** KEEP
- **Where:** RemoteShipController.cpp:208; ShipDynamicsModel.cpp:90-93,273-283
- **Recommendation:** Keep.

### <a name="core-106"></a>CORE-106: Every object in a nebula is updated every frame

**Still makes sense: partly** · Limit

- **Why:** Counted: all are put on the update list each frame, and the shake draws from the shared random numbers.
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** Cost not measured.
- **Browser today:** Cost not measured; needs a space profile.
- **If it changed, a player would notice:** The shake must stay.
- **Modern way:** Update only what is near or lit
- **Must stay the same:** Order and number of random draws
- **How to prove it:** Seeded space replay
- **Gain:** not known
- **Effort:** S
- **Risk:** medium
- **Where:** NebulaManagerClient.cpp update
- **Recommendation:** Measure in space before deciding.

## Vehicles and mounts

### <a name="core-107"></a>CORE-107: Lean, pitch and hover height follow by a share of the gap each frame

**Still makes sense: partly** · Experience

- **Why:** Counted: each frame closes min(1, time x factor) of the gap. Inferred: cheap smoothing.
- **Original limit:** Exact only for small time steps
- **Does the reason still hold:** Partly
- **Native x64 today:** Slightly different curve at each frame rate.
- **Browser today:** Snaps more at a low frame rate.
- **If it changed, a player would notice:** A vehicle leans a little faster or slower.
- **Modern way:** Exponential form set to match one frame rate
- **Must stay the same:** Feel at that frame rate
- **How to prove it:** Compare lean curves at 30, 60, 144
- **Effort:** S
- **Risk:** medium: feel
- **Owner or related work:** [KEEP-24](feel-and-preservation.md#keep-24)
- **Where:** sharedGame VehicleHoverDynamics.cpp:174 onward (see [KEEP-24](feel-and-preservation.md#keep-24))
- **Recommendation:** Keep. An exact formula is possible but changes the feel, so it belongs with the frame-rate question.

### <a name="core-108"></a>CORE-108: Vehicle settings are read on the third update

**Still makes sense: unknown** · Limit

- **Why:** Inferred: the vehicle's data has not arrived on the first updates. No comment says so.
- **Original limit:** Third frame
- **Does the reason still hold:** Unknown
- **Native x64 today:** Works.
- **Browser today:** Same.
- **If it changed, a player would notice:** A vehicle could keep default handling if the data came later than that.
- **Modern way:** Read when the data arrives
- **Must stay the same:** Same settings in the end
- **How to prove it:** Mount with delayed messages
- **Effort:** S
- **Risk:** low
- **Where:** VehicleHoverDynamicsClient.cpp (m\_hasAltered == 2)
- **Recommendation:** Keep. A signal when the data arrives would be sturdier.

### <a name="core-109"></a>CORE-109: Dust and spray ask for ground and water height each frame

**Still makes sense: yes** · Experience

- **Why:** Inferred: the effect must sit on the surface.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep. Not measured: no vehicle in p1.
- **If it changed, a player would notice:** Dust would float or sink.
- **Must stay the same:** Height used
- **How to prove it:** none needed
- **Gain:** not known
- **Effort:** S
- **Where:** VehicleHoverDynamicsClient.cpp
- **Recommendation:** Keep; share one height per frame if a profile shows cost.

## Inside animations and characters

### <a name="core-110"></a>CORE-110: Key search starts from the last key found

**Still makes sense: yes** · Limit

- **Why:** Inferred: time moves forward, so the next key is nearly always the same or the next one.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Still the right method.
- **Browser today:** Same. The remembered position is written while reading, so one playing animation cannot be shared by two threads. One job per character is fine.
- **Must stay the same:** Same pose
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** PERF-CPU
- **Where:** CompressedKeyframeAnimation.cpp:455-496
- **Recommendation:** Keep.

### <a name="core-111"></a>CORE-111: Faces run the full body movement code

**Still makes sense: no** · Limit

- **Why:** Stated: face skeletons never need locomotion.
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** Small waste for each visible face.
- **Browser today:** Same. One character in p1, so not measurable.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Skip the locomotion part for face skeletons
- **Must stay the same:** Same facial pose
- **How to prove it:** Pose dump
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** TrackAnimationController (@todo)
- **Recommendation:** Modernise after a crowd profile shows it.

### <a name="core-112"></a>CORE-112: Character bounds rebuilt from every joint each frame

**Still makes sense: partly** · Limit

- **Why:** Inferred: culling needs a box round the moving body. It includes attachment points that draw nothing.
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** Fine for a few characters.
- **Browser today:** Matters only in crowds; not measured.
- **If it changed, a player would notice:** A smaller box could make a limb vanish at the screen edge.
- **Modern way:** Inside the pose job
- **Must stay the same:** Same box
- **How to prove it:** Compare boxes
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** Skeleton.cpp calculateExtent
- **Recommendation:** Keep. Do it in the same job as the pose if poses go to workers.

### <a name="core-113"></a>CORE-113: Skinning adds a step to every sum to flush tiny numbers to zero

**Still makes sense: partly** · Port

- **Why:** Counted: the browser has no such processor switch, and native runs with it on, so our build does it by hand to get equal bits.
- **Original limit:** Bit-equal results with native
- **Does the reason still hold:** For the proof: yes. For the picture: very likely not
- **Native x64 today:** Not needed; the processor does it.
- **Browser today:** Extra work on every value. 0.60 ms for one character in p1, share of this step not known.
- **If it changed, a player would notice:** Nothing visible expected.
- **Modern way:** Plain sums
- **Must stay the same:** Point positions within a tolerance Akilleez accepts
- **How to prove it:** Compare vertex buffers with and without
- **Gain:** not known; grows with crowds
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU, PORT
- **Where:** SoftwareBlendSkeletalShaderPrimitive.cpp near 1640; SwgWasmMxcsr.h
- **Recommendation:** Keep until crowds are profiled; then ask PERF-CPU to measure without it.

### <a name="core-114"></a>CORE-114: Head and eyes share a turn: 40 % upper joint, 60 % lower

**Still makes sense: yes** · Experience

- **Why:** Counted: 70 degrees sideways, 600 degrees a second, and a 20 degree band to stop flipping behind the back. No reason stated.
- **Original limit:** As listed
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Heads would turn oddly.
- **Must stay the same:** All values
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** KEEP
- **Where:** LookAtTransformModifier.cpp (see [KEEP-37](feel-and-preservation.md#keep-37))
- **Recommendation:** Keep.

### <a name="core-115"></a>CORE-115: Aiming up and down has no speed limit

**Still makes sense: unknown** · Experience

- **Why:** Counted: the angle is held to 60 degrees and applied at once. Reason unknown.
- **Original limit:** 60 degrees
- **Does the reason still hold:** Unknown
- **Native x64 today:** Upper body jumps when the target changes height quickly.
- **Browser today:** Same.
- **If it changed, a player would notice:** A limit would look smoother but different.
- **Must stay the same:** The angle
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** KEEP
- **Where:** TargetPitchTransformModifier.cpp
- **Recommendation:** Keep as authored.

### <a name="core-116"></a>CORE-116: Skin under clothes removed when a character is built

**Still makes sense: yes** · Limit

- **Why:** Counted: layers are walked from the outside in and covered triangles are dropped. Inferred: fewer triangles, and no skin poking through.
- **Original limit:** Triangle budget of 2003
- **Does the reason still hold:** For budget: no. For poke-through: yes
- **Native x64 today:** Keep.
- **Browser today:** Keep. No cost per frame.
- **If it changed, a player would notice:** Skin would show through clothes.
- **Must stay the same:** Which triangles go
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** [GEO-104](world.md#geo-104)
- **Where:** CompositeMesh.cpp; OcclusionZoneSet.cpp
- **Recommendation:** Keep.

### <a name="core-117"></a>CORE-117: Names looked up while a character is built

**Still makes sense: no** · Limit

- **Why:** Stated: names should be loaded earlier.
- **Original limit:** No number
- **Does the reason still hold:** No
- **Native x64 today:** Part of the hitch when a new outfit appears.
- **Browser today:** Same, and slower here. Time not measured.
- **If it changed, a player would notice:** Shorter hitch when players arrive.
- **Modern way:** Look the names up at load
- **Must stay the same:** Same mesh
- **How to prove it:** Hash of the built mesh
- **Gain:** not known
- **Effort:** M
- **Risk:** low
- **Owner or related work:** PERF-STREAM
- **Where:** SkeletalMeshGeneratorTemplate.cpp:3536,3580-3630 (@todo)
- **Recommendation:** Modernise after timing one character build.

## Collision, remaining parts

### <a name="core-118"></a>CORE-118: Up to 10 settling passes and 8 bounces per move

**Still makes sense: yes** · Experience

- **Why:** Counted. Inferred: stops endless loops in corners. Touching three walls stops the move.
- **Original limit:** 10 and 8
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Sticking or slipping through corners.
- **Must stay the same:** Both numbers and the order
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high: server
- **Owner or related work:** KEEP
- **Where:** CollisionWorld.cpp updateSegment and resolve
- **Recommendation:** Keep.

### <a name="core-119"></a>CORE-119: Ground height correction is skipped for a move exactly north or south

**Still makes sense: unknown** · Unknown

- **Why:** Counted. Looks like a slip for x and z; not proven.
- **Does the reason still hold:** Unknown
- **Native x64 today:** Rarely matters: a move with no change at all in x or height is uncommon.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing noticed so far. Changing it could disagree with the server.
- **Modern way:** Test x and z
- **Must stay the same:** Agreement with the server
- **How to prove it:** Walk due north on flat ground on client and server
- **Effort:** S
- **Risk:** high: server
- **Where:** CollisionWorld.cpp:741 tests delta.x and delta.y, not delta.z
- **Recommendation:** Leave alone.

### <a name="core-120"></a>CORE-120: Early wall check across doorways runs on the client only

**Still makes sense: yes** · Limit

- **Why:** Stated: too slow for the server.
- **Original limit:** Server time in 2003
- **Does the reason still hold:** On the client: it already runs
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Smoother walking through doors.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** Footprint.cpp:630; the comment says it "absolutely kills the game server"
- **Recommendation:** Keep.

### <a name="core-121"></a>CORE-121: Other creatures get small collision sizes, and monsters none against each other

**Still makes sense: yes** · Limit

- **Why:** Partly stated. Inferred: less work and fewer stuck creatures.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep. The server decides.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Crowds would jam.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** high
- **Owner or related work:** KEEP
- **Where:** Footprint.cpp:1554-1561; CollisionProperty.cpp:1121 ("Monsters don't collide")
- **Recommendation:** Keep.

### <a name="core-122"></a>CORE-122: Large ships filed as things that never move

**Still makes sense: partly** · Limit

- **Why:** Stated.
- **Original limit:** Server load
- **Does the reason still hold:** Not a client matter
- **Native x64 today:** Harmless on the client.
- **Browser today:** Same.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** medium
- **Where:** CollisionProperty.cpp:327-334; the comment calls it a hack to lessen the server's load
- **Recommendation:** Keep; it is shared with the server.

## World file and object templates

### <a name="core-123"></a>CORE-123: Objects from the world file are never unloaded as you walk away

**Still makes sense: no** · Unknown · [Question 36](README.md#decisions-for-akilleez)

- **Why:** Counted: the distance is always 0, so the test "0 is less than radius squared plus 128" is always true and the delete is skipped. The switched-off branch does work it out, so this looks like a slip when the list code was rewritten. The comment wants a margin of 128 m; the line adds 128 to a square, about 0.12 m at 512 m, so it would be wrong even with a distance.
- **Does the reason still hold:** No
- **Native x64 today:** Every placed object you pass stays loaded until you leave the planet: memory and scene grow with distance walked.
- **Browser today:** Same code, and we have less memory and processor time to spare.
- **If it changed, a player would notice:** Today buildings you have passed stay visible beyond the 512 m load distance. Fixing it would make them vanish again, so it changes the picture.
- **Modern way:** Work out the distance, or drop the delete list on purpose
- **Must stay the same:** Whatever Akilleez chooses
- **How to prove it:** Walk 2 km and back; count objects each 100 m
- **Gain:** 45FPS: not known. A profile taken after a long walk should be slower than p1
- **Effort:** S
- **Risk:** medium: picture
- **Owner or related work:** [GEO-142](world.md#geo-142) and [LOAD-65](loading-and-memory.md#load-65) need correcting
- **Where:** clientGame WorldSnapshot.cpp:1026 tests a distance that is worked out only at 882 and 895, in the branch switched off by "#if 1"; WorldSnapshotReaderWriter.cpp:110 sets it to 0
- **Recommendation:** Ask Akilleez: keep the present look, or unload as the comment intended. First confirm by counting objects on a walk.

### <a name="core-124"></a>CORE-124: After that, the whole world list is searched and sorted every frame

**Still makes sense: no** · Limit

- **Why:** Counted: the quick exit needs an empty delete list. Entries that are skipped stay in it, so the exit never happens again on that planet once you pass one object's radius.
- **Original limit:** 4 m of movement was meant to be the trigger
- **Does the reason still hold:** No
- **Native x64 today:** Repeated search and two sorts each frame, standing or moving.
- **Browser today:** Same. Shows as 0.00 ms in p1, which had not walked.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Do not count skipped deletes as waiting work
- **Must stay the same:** Same objects created, same frame
- **How to prove it:** Compare create logs on a recorded walk; time the function after 2 km
- **Gain:** 45FPS: not known, not in any profile yet
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-CPU
- **Where:** WorldSnapshot.cpp:788, 805-870
- **Recommendation:** Modernise: only repeat the search when you have moved 4 m or objects are still waiting to be created. The set of loaded objects stays the same.

### <a name="core-125"></a>CORE-125: Event objects are added to their list again every frame while in range

**Still makes sense: no** · Limit

- **Why:** Counted: an object that waits for a holiday or event goes on the event list but is never marked as handled, so it is found and added again at the next search. It also keeps the search from stopping.
- **Does the reason still hold:** No
- **Native x64 today:** The list grows as long as you stand near one.
- **Browser today:** Same.
- **If it changed, a player would notice:** When the event starts, creating the same object repeatedly is refused after the first, so nothing visible is expected.
- **Modern way:** Test before adding
- **Must stay the same:** Each event object appears once
- **How to prove it:** Stand near one for 10 minutes, count the list. How many exist was not counted
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-STREAM
- **Where:** WorldSnapshot.cpp:921-938
- **Recommendation:** Modernise: add each object once.

### <a name="core-126"></a>CORE-126: New objects are meant to appear nearest first

**Still makes sense: partly** · Experience

- **Why:** Counted: the sort uses the same distance, which is always 0, so the order is not by distance.
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** No effect while everything arrives in one frame, up to 1,000.
- **Browser today:** It matters if we ever spread creation over frames.
- **If it changed, a player would notice:** Near things could appear after far ones.
- **Modern way:** Work out the distance first
- **Must stay the same:** Order objects are created in may affect random draws
- **How to prove it:** Compare create logs
- **Effort:** S
- **Risk:** medium
- **Owner or related work:** PERF-STREAM
- **Where:** WorldSnapshot.cpp:772,912
- **Recommendation:** Fix together with any time budget ([LOAD-65](loading-and-memory.md#load-65)).

### <a name="core-127"></a>CORE-127: Object templates found by name text and by number

**Still makes sense: partly** · Limit

- **Why:** Inferred: data files use names, the network uses numbers. A number is turned back into a name first.
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** Fine; happens when objects are created.
- **Browser today:** Same; matters only for creation bursts, not measured.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Direct table by number
- **Must stay the same:** Same template; counting of users
- **How to prove it:** Load test
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-STREAM
- **Where:** sharedObject ObjectTemplateList; sharedUtility DataResourceList
- **Recommendation:** Keep unless a creation profile shows it.

## Data tables and customisation

### <a name="core-128"></a>CORE-128: Tables found by file name and columns by title

**Still makes sense: partly** · Limit

- **Why:** Counted: ordered maps of text, with a memory of the last table asked for. Tables stay loaded until exit unless closed.
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** Fine when used at load.
- **Browser today:** Same. Not visible in p1.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** sharedUtility DataTableManager.cpp, DataTable.cpp
- **Recommendation:** Keep. Callers that run every frame should remember the column number.

### <a name="core-129"></a>CORE-129: Movement rates and housing plots read once from tables

**Still makes sense: yes** · Experience

- **Why:** Counted: loaded at start, then plain lookups. Shared rules with the server.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Speeds would disagree with the server.
- **Must stay the same:** The values
- **How to prove it:** none needed
- **Effort:** S
- **Where:** sharedObject MovementTable.cpp; LotManager
- **Recommendation:** Keep.

### <a name="core-130"></a>CORE-130: Appearance choices are found by a path name and saved as a compact text

**Still makes sense: yes** · Experience

- **Why:** Counted: folders of named variables; the saved form is what the server stores and sends.
- **Original limit:** Text form with escaped bytes
- **Does the reason still hold:** Yes: it is the server format
- **Native x64 today:** Keep.
- **Browser today:** Keep. A name search on each change is no cost per frame.
- **If it changed, a player would notice:** Faces and colours would load wrong.
- **Must stay the same:** The saved text, byte for byte
- **How to prove it:** Round trip of recorded texts
- **Effort:** S
- **Risk:** high: server
- **Where:** sharedObject CustomizationData.cpp
- **Recommendation:** Keep.

## Shadows and particles, processor side

### <a name="core-131"></a>CORE-131: Shadow outline of each caster rebuilt every frame

**Still makes sense: partly** · Limit

- **Why:** Counted: every face is tested against the light and every outline edge stretched 256 m. Inferred: exact shadows without large textures.
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** Fixed objects under a slowly moving sun repeat nearly the same work.
- **Browser today:** Same. No separate time shows in p1.
- **If it changed, a player would notice:** Nothing if results are kept only while light and shape are unchanged.
- **Modern way:** Keep the result while the light direction in object space is identical
- **Must stay the same:** Same triangles
- **How to prove it:** Compare index buffers
- **Gain:** not known
- **Effort:** M
- **Risk:** low
- **Owner or related work:** RENDER
- **Where:** clientObject ShadowVolume.cpp extrudeShadowVolume (see [GEO-91](world.md#geo-91))
- **Recommendation:** Measure in a town first.

### <a name="core-132"></a>CORE-132: The sun shadow tile looks through every object, every frame

**Still makes sense: no** · Limit · [Question 12](README.md#decisions-for-akilleez)

- **Why:** Counted: walks up to 8,192 objects in three lists, draws nearby casters into a depth map on the processor, then uploads it. Added in the HD work, so not a 2003 limit.
- **Original limit:** 8,192 objects
- **Does the reason still hold:** No: the engine already has a tree for "what is near"
- **Native x64 today:** Cost on native not measured.
- **Browser today:** About 2.9 ms in p1 (0.76 finding and submitting, 0.78 drawing, 1.37 uploading; the 0.78 is inferred). But the hd-v29 settings we ship do not switch the tile on, while the current native HD settings do.
- **If it changed, a player would notice:** Switching it on adds this sun shadow to the browser picture and costs up to 2.9 ms. The faster method itself changes nothing visible.
- **Modern way:** Use the sphere tree, keep list order; upload only when the tile changed
- **Must stay the same:** Same depth map, byte for byte
- **How to prove it:** Compare the depth map on a recorded walk
- **Gain:** 45FPS: up to 2.9 ms are at stake, but only with the shadow on. Not a saving for the present settings
- **Effort:** M
- **Risk:** low
- **Owner or related work:** RENDER, FORK-HOST
- **Where:** GroundScene.cpp:3213-3315; nextgen SourceCasters.h, DirectionalTile.h
- **Recommendation:** Modernise only if Akilleez turns this shadow on in the browser. Ask Akilleez whether the browser should match the native settings here.

### <a name="core-133"></a>CORE-133: Effects step in slices of up to 0.25 s and skip gaps over 2 s

**Still makes sense: yes** · Art

- **Why:** Counted. Inferred: a long stall must not cost a long catch-up.
- **Original limit:** 0.25 s, 2 s
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep. 0.48 ms of effect updates in p1.
- **If it changed, a player would notice:** Effects would burst after a stall.
- **Must stay the same:** Slices and random draws
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** KEEP
- **Where:** ParticleEffectAppearance.cpp:271 onward; ParticleEmitter.cpp:869 onward (see [KEEP-41](feel-and-preservation.md#keep-41) to 45)
- **Recommendation:** Keep.

### <a name="core-134"></a>CORE-134: Endless effects off screen stop after 20 s or one loop

**Still makes sense: yes** · Limit

- **Why:** Inferred: saves work; an endless effect looks the same when it resumes.
- **Original limit:** 20 s
- **Does the reason still hold:** Yes
- **Native x64 today:** Keep.
- **Browser today:** Keep.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Owner or related work:** KEEP
- **Where:** ParticleEffectAppearance.cpp
- **Recommendation:** Keep.

## Sound, network and exit

### <a name="core-135"></a>CORE-135: Sound lists rebuilt and ranked every frame

**Still makes sense: partly** · Limit

- **Why:** Counted: each frame copies the list of sounds, merges copies into five directions, and when over the channel limit puts them in order with a slow sort.
- **Original limit:** A fixed number of channels
- **Does the reason still hold:** Partly
- **Native x64 today:** Fine for dozens of sounds.
- **Browser today:** Same. Not in p1: sound was off in that run.
- **If it changed, a player would notice:** Which sounds win must stay the same.
- **Modern way:** A partial sort with the same tie rule
- **Must stay the same:** Same sounds chosen, in the same order
- **How to prove it:** Log chosen sounds in a replay
- **Gain:** not known
- **Effort:** S
- **Risk:** medium
- **Owner or related work:** PERF-CPU
- **Where:** clientAudio Audio.cpp:2106-2420
- **Recommendation:** Measure with sound on in a battle before touching it.

### <a name="core-136"></a>CORE-136: Network code can have its own thread, but it is off

**Still makes sense: yes** · Limit

- **Why:** Counted. Reason unknown.
- **Original limit:** No number
- **Does the reason still hold:** Yes
- **Native x64 today:** All message work is on the game thread; 0.34 ms in p1 with no server.
- **Browser today:** Our browser layer already receives on another thread ([PORT-109](browser-port-and-network.md#port-109)).
- **If it changed, a player would notice:** Turning it on could change when messages arrive.
- **Must stay the same:** Message order
- **How to prove it:** none needed
- **Gain:** none known
- **Effort:** S
- **Risk:** medium
- **Where:** sharedNetwork ConfigSharedNetwork.cpp:543 useNetworkThread, default false; no shipped setting turns it on
- **Recommendation:** Keep off.

### <a name="core-137"></a>CORE-137: Each thread carries its own exit list

**Still makes sense: partly** · Limit

- **Why:** Stated for part: threads made by the sound and video libraries never clean up, so ended threads are watched.
- **Original limit:** Those libraries
- **Does the reason still hold:** Partly: our browser build does not use them
- **Native x64 today:** Keep.
- **Browser today:** Harmless.
- **If it changed, a player would notice:** Nothing.
- **Must stay the same:** Shut-down order
- **How to prove it:** none needed
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PORT
- **Where:** sharedFoundation PerThreadData.cpp, ExitChain.cpp
- **Recommendation:** Keep.

### <a name="core-138"></a>CORE-138: Path finding is started but never asked for anything

**Still makes sense: yes** · Limit

- **Why:** Counted: the client links and installs it; no client library was found calling it.
- **Original limit:** Shared code with the server
- **Does the reason still hold:** Yes
- **Native x64 today:** No cost after start.
- **Browser today:** No cost after start; a little download size, not measured.
- **If it changed, a player would notice:** Nothing.
- **Modern way:** Leave out of the link
- **Must stay the same:** Start-up order
- **How to prove it:** Build without it
- **Gain:** none per frame
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF-BUILD
- **Where:** ClientMain.cpp; sharedPathfinding
- **Recommendation:** Keep; drop from the browser link only if size matters.

## Culling and drawing glue

### <a name="core-139"></a>CORE-139: Culling library sorts all visible objects to pair them with lights

**Still makes sense: partly** · Limit

- **Why:** Counted from the profile and source: visible objects are sorted along one axis each frame, and lights are switched per object from that. Inferred: general method for many lights.
- **Original limit:** No number
- **Does the reason still hold:** Partly
- **Native x64 today:** Works.
- **Browser today:** 1.76 ms for a scene with few lights. How much falls with static terrain is not known.
- **If it changed, a player would notice:** A different order of light switches can change ties in the draw order.
- **Modern way:** Skip the pairing for objects that every light covers
- **Must stay the same:** Same lights on each object, same callback order
- **How to prove it:** Log lights per object, old against new
- **Gain:** 45FPS: 1.76 ms measured; the reachable part is not known
- **Effort:** M
- **Risk:** medium
- **Owner or related work:** RENDER-ARCH
- **Where:** DPVS ImpSweepAndPrune; 1.76 ms in p1
- **Recommendation:** 45FPS lead. Try after static terrain, which removes many objects from this sort. Do not change the library before then.

### <a name="core-140"></a>CORE-140: One in sixteen visible objects is fully tested again, at random

**Still makes sense: yes** · Limit

- **Why:** Counted: objects assumed visible get a random retest. Inferred: spreads work across frames. It uses its own random numbers, not the world's.
- **Original limit:** 1 in 16
- **Does the reason still hold:** Yes
- **Native x64 today:** Good trade.
- **Browser today:** Good trade. Makes frame times vary slightly between runs.
- **Must stay the same:** As is
- **How to prove it:** none needed
- **Effort:** S
- **Where:** DPVS dpvsVisibilityQuery\_Test.cpp:92
- **Recommendation:** Keep.

### <a name="core-141"></a>CORE-141: Ids of all drawn objects put in a sorted list every frame

**Still makes sense: no** · Limit

- **Why:** Counted: a tree is built each frame just so combat targeting can ask "was this drawn?".
- **Original limit:** No number
- **Does the reason still hold:** No
- **Native x64 today:** Small waste.
- **Browser today:** 0.15 ms measured for adding; freeing not separated.
- **If it changed, a player would notice:** Nothing: same answer.
- **Modern way:** A frame number per object
- **Must stay the same:** Same answer for each id
- **How to prove it:** Ask both in one test build and compare
- **Gain:** 45FPS: 0.15 ms measured, a little more with freeing
- **Effort:** S
- **Risk:** low
- **Owner or related work:** RENDER-ARCH
- **Where:** RenderWorldCommander.cpp:51,99,243,359,423; only reader CuiCombatManager.cpp:478
- **Recommendation:** Modernise: note the frame number on the object.

### <a name="core-142"></a>CORE-142: Every slider and scroll bar is called every frame, used or not

**Still makes sense: no** · Limit

- **Why:** Counted: each slider listens to the clock from the moment it is made, also in closed windows. Inferred: simplest way to repeat while a button is held.
- **Original limit:** Few windows in 2003
- **Does the reason still hold:** No
- **Native x64 today:** Small waste.
- **Browser today:** 0.53 ms in p1 with only the normal screen open. Not all of it is sliders; the share was not split.
- **If it changed, a player would notice:** Nothing, if holding a scroll button and moving sliders behave the same.
- **Modern way:** Join the clock list when needed
- **Must stay the same:** Repeat speed, smooth movement, order of callbacks
- **How to prove it:** Scripted hold and drag on each slider type
- **Gain:** 45FPS: up to 0.53 ms measured
- **Effort:** M
- **Risk:** low to medium
- **Owner or related work:** UIFX
- **Where:** external ui UIManager.cpp SendHeartbeats; UISliderbase.cpp:61-70,410-440
- **Recommendation:** Modernise: listen only while the slider is visible, pressed or moving.

# Loading, files and memory

[Back to the overview](README.md). How to read an entry: [guide](README.md#how-to-read-the-full-record).

110 decisions. Still makes sense: 50 yes, 40 partly, 19 no, 1 unknown.

**Systems:** [Archives and search order](#archives-and-search-order) · [Opening and unpacking files](#opening-and-unpacking-files) · [File reading thread](#file-reading-thread) · [Background loader](#background-loader) · [Preload lists](#preload-lists) · [Textures](#textures) · [Shaders and effects](#shaders-and-effects) · [Other caches and unloading](#other-caches-and-unloading) · [Memory manager](#memory-manager) · [Loading screens and scene changes](#loading-screens-and-scene-changes) · [Options and save files](#options-and-save-files) · [Browser file layer](#browser-file-layer) · [Meshes, skeletons and animations](#meshes-skeletons-and-animations) · [Structured data files (Iff)](#structured-data-files-iff) · [Buildings and interiors](#buildings-and-interiors) · [Interface settings, chat and character files](#interface-settings-chat-and-character-files) · [Threads](#threads) · [Data tables and texts](#data-tables-and-texts) · [Moving geometry buffers](#moving-geometry-buffers) · [Music and sound loading](#music-and-sound-loading)

## Archives and search order

### <a name="load-01"></a>LOAD-01: Archive offsets and sizes are 32-bit

**Still makes sense: partly** · Limit

- **What it does:** Each archive is addressed with signed int offsets, so one file must stay under 2 GB; the HD pack is therefore cut into 31 archives.
- **Why:** inferred: int types in the file format and OsFile; HD archives are all cut just below 2,147,483,647 bytes (largest 2,117,720,780)
- **Does the reason still hold:** yes: the format still has it
- **If it changed, a player would notice:** Nothing
- **Modern way:** Leave the format; hide the archive count behind one name index (see next rows)
- **Must stay the same:** File bytes and priority order
- **How to prove it:** Compare winner and bytes for all 231,656 names
- **Gain:** none by itself
- **Effort:** L
- **Risk:** Any format change breaks existing tools
- **Where:** shared/library/sharedFile/src/shared/SearchNode.cpp (TRE/TOC headers), win32/OsFile.cpp; gateway INT\_MAX check native-app.js:131
- **Recommendation:** keep

### <a name="load-02"></a>LOAD-02: Linear walk through every archive for each name

**Still makes sense: no** · Limit

- **What it does:** A lookup asks each search node in priority order. A stock file is refused by 31 HD archives first; each refusal recomputes the name CRC and does a binary search.
- **Why:** inferred: simple with a handful of nodes; HD config raises it to 37 archive nodes (counted from live/custom/client cfg)
- **Does the reason still hold:** no: node count grew
- **If it changed, a player would notice:** Nothing; shorter loads
- **Modern way:** One merged name table built at startup, holding the winning node; keep loose-file checks live
- **Must stay the same:** Winner for every name, delete markers, loose files first
- **How to prove it:** Dump winner per name both ways for all 231,656 names
- **Gain:** not known (cost per lookup not timed)
- **Effort:** M
- **Risk:** Delete markers behave differently in TRE and TOC
- **Where:** shared/library/sharedFile/src/shared/TreeFile.cpp:437-461, 711-740; SearchNode.cpp:360-408, 734-787
- **Recommendation:** modernise

### <a name="load-03"></a>LOAD-03: Priority order and loose-file override

**Still makes sense: yes** · Experience

- **What it does:** Higher number wins; loose folders are placed above all archives. This is how patches and player mods replace files.
- **Why:** stated :101 ("legacy support" for the default 20 priorities); order inferred from code
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Mods and patches would look different
- **Must stay the same:** Exact order
- **How to prove it:** Name-winner dump
- **Effort:** S
- **Risk:** Mods stop working if changed
- **Owner or related work:** FILES-04, FILES-05 (browser accepts fewer files)
- **Where:** shared/library/sharedFile/src/shared/TreeFile.cpp:84-191, 174-182, 299
- **Recommendation:** keep

### <a name="load-04"></a>LOAD-04: Up to 99 priorities scanned at install

**Still makes sense: yes** · Port

- **What it does:** Install loops SKU x priority x path/tree/TOC and probes config keys for each; HD sets 99 instead of 20.
- **Why:** stated: 20 is for old configs
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing
- **Modern way:** none needed; it runs once
- **Must stay the same:** Mount order
- **How to prove it:** Startup trace
- **Gain:** not known, one-time
- **Effort:** S
- **Risk:** low
- **Where:** shared/library/sharedFile/src/shared/TreeFile.cpp:84-191; hd-v29/custom.cfg
- **Recommendation:** keep

### <a name="load-05"></a>LOAD-05: Archive index compressed on disk and expanded at startup

**Still makes sense: yes** · Limit

- **What it does:** TOC and name blocks are zlib-packed and inflated into memory for the whole session.
- **Why:** inferred: smaller patch downloads and disk reads
- **Does the reason still hold:** partly: disk size matters less, but it is cheap
- **If it changed, a player would notice:** Nothing
- **Must stay the same:** Format
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Where:** shared/library/sharedFile/src/shared/SearchNode.cpp install code
- **Recommendation:** keep

### <a name="load-06"></a>LOAD-06: Nearly every member is zlib-packed

**Still makes sense: partly** · Limit

- **What it does:** All 31 HD archives use zlib for all but 3 members. HD textures: 34,721 files, 99,856 MiB unpacked, 51,890 MiB stored.
- **Why:** counted: saves about 48 GB on disk; original reason inferred as disc size
- **Does the reason still hold:** yes for disk size, no for speed
- **If it changed, a player would notice:** Nothing
- **Modern way:** Keep zlib but unpack off the game thread; a faster codec would need a second pack
- **Must stay the same:** Unpacked bytes identical
- **How to prove it:** Hash of unpacked members
- **Gain:** not known; repacking also costs about 48 GB if stored raw
- **Effort:** L
- **Risk:** Two pack formats to maintain
- **Owner or related work:** PERF-STREAM (unpack thread)
- **Where:** evidence/arch.py over the pinned HD install
- **Recommendation:** modernise by moving the unpacking; ask Akilleez before any repack

### <a name="load-07"></a>LOAD-07: Several versions of a file kept in the TOCs

**Still makes sense: yes** · Experience

- **What it does:** Superseded stock files stay in the archives: sku0 holds 193,475 names, 116,388 of which win.
- **Why:** inferred: patches were additive
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Nothing
- **Must stay the same:** Archive contents (also the historical record)
- **Gain:** disk only
- **Effort:** S
- **Risk:** Loss of historical files
- **Where:** evidence/arch.py output
- **Recommendation:** keep

### <a name="load-08"></a>LOAD-08: Case and slash folding on every name

**Still makes sense: yes** · Port

- **What it does:** Every open lowercases the name, flips slashes and trims.
- **Why:** inferred: content written on Windows with mixed case
- **Does the reason still hold:** yes: data still has mixed case
- **If it changed, a player would notice:** Nothing
- **Modern way:** Skip when already folded
- **Must stay the same:** Same resolved name
- **How to prove it:** Table test on all names
- **Gain:** not known, small
- **Effort:** S
- **Risk:** low
- **Where:** shared/library/sharedFile/src/shared/TreeFile.cpp:511-601
- **Recommendation:** keep

## Opening and unpacking files

### <a name="load-09"></a>LOAD-09: Lazy inflate on first read

**Still makes sense: no** · Limit

- **What it does:** A packed member is read packed, then fully inflated on the first read, normally on the game thread, into a second buffer.
- **Why:** inferred: one CPU core, disk was the slow part
- **Does the reason still hold:** no: disks are fast, inflate now dominates and there are spare cores
- **If it changed, a player would notice:** Fewer hitches while moving
- **Modern way:** Inflate on the loader thread
- **Must stay the same:** Bytes and order of callbacks
- **How to prove it:** PERF-STREAM harness: zero inflates on game thread
- **Gain:** measured by PERF-STREAM harness: game-thread unpacks 0 for the tested meshes; frame gain not yet measured
- **Effort:** M
- **Risk:** Memory held while waiting
- **Owner or related work:** PERF-STREAM
- **Where:** shared/library/sharedFile/src/shared/ZlibFile.cpp; SearchNode.cpp:478-501, 842-866
- **Recommendation:** modernise (in progress)

### <a name="load-10"></a>LOAD-10: Zlib memory pool

**Still makes sense: partly** · Limit

- **What it does:** 15 fixed blocks of 64 KiB (5/10/15 by memory limit 260/375 MB and thread count); larger needs go to the heap.
- **Why:** counted: thresholds in code; reason inferred as 256/384 MB PCs
- **Does the reason still hold:** no for the gates (all pass at 12,288 MB)
- **If it changed, a player would notice:** Nothing
- **Modern way:** Remove the gates, keep a pool
- **Must stay the same:** Output bytes
- **How to prove it:** Unit test
- **Gain:** none expected: 960 KiB total
- **Effort:** S
- **Risk:** low
- **Where:** shared/library/sharedCompression/src/shared/ZlibCompressor.cpp:29, 99-105
- **Recommendation:** modernise only as clean-up

### <a name="load-11"></a>LOAD-11: zlib 1.2.3

**Still makes sense: partly** · Port

- **What it does:** A old library version; a new stream is set up for each file.
- **Why:** counted (version); reason unknown; would need the original change history
- **Does the reason still hold:** unknown
- **If it changed, a player would notice:** Nothing
- **Modern way:** Current zlib-compatible decoder
- **Must stay the same:** Unpacked bytes
- **How to prove it:** Hash comparison over all members
- **Gain:** estimate only from PERF-STREAM: a wider-refill loop gains 10-20 % of inflate time
- **Effort:** M
- **Risk:** Malformed input handling may differ
- **Owner or related work:** PERF-STREAM (inffast.c); SDK burn-down
- **Where:** external zlib 1.2.3; ZlibCompressor.cpp
- **Recommendation:** modernise after the thread move

### <a name="load-12"></a>LOAD-12: Preloaded files are kept packed

**Still makes sense: no** · Limit

- **What it does:** SearchCache holds files as stored and inflates them again at every open. Unpacked, the large list is 239.6 MiB instead of 121.2 MiB.
- **Why:** counted sizes; reason inferred: saves 118 MiB, large on a 1 GB PC
- **Does the reason still hold:** no: 118 MiB is small natively; partly in the browser
- **If it changed, a player would notice:** Shorter loads if it matters
- **Modern way:** Keep them unpacked, or unpacked for small files only
- **Must stay the same:** File contents
- **How to prove it:** Byte compare; count inflates
- **Gain:** not known; costs 118 MiB more memory
- **Effort:** S
- **Risk:** Browser memory
- **Where:** shared/library/sharedFile/src/shared/SearchNode.cpp:958-970; evidence/lists.py
- **Recommendation:** modernise after measuring how often files reopen

### <a name="load-13"></a>LOAD-13: Extra copies per file

**Still makes sense: partly** · Limit

- **What it does:** Packed buffer, unpacked buffer, then a copy into the consumer; the browser adds three or more before that.
- **Why:** inferred: generic file interface
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing
- **Modern way:** Hand the unpacked buffer over by ownership
- **Must stay the same:** Contents
- **How to prove it:** Copy counter
- **Gain:** not known
- **Effort:** M
- **Risk:** Ownership bugs
- **Owner or related work:** PERF-STREAM hands over a MemoryFile
- **Where:** shared/library/sharedFile/src/shared/ZlibFile.cpp; TreeFile.cpp; linux/OsFile.cpp
- **Recommendation:** modernise

### <a name="load-14"></a>LOAD-14: Old Miles error workaround

**Still makes sense: partly** · Port

- **What it does:** A read failing with error 998 (bad buffer) is only a warning; any other read error ends the client.
- **Why:** stated: "buffer coming from miles hosed". Traced: the audio library passes its own buffer straight to this read
- **Does the reason still hold:** native: yes, audio still reads through this path; browser: no, its audio does not use Miles
- **If it changed, a player would notice:** Nothing
- **Modern way:** Native: keep. Browser: it is only a copy of native behaviour
- **Must stay the same:** No crash from an audio read
- **How to prove it:** Count the warning in native session logs; none was searched beyond this lab
- **Effort:** S
- **Risk:** Crash if removed wrongly
- **Where:** shared/library/sharedFile/src/shared/../win32/OsFile.cpp:167-184; Audio.cpp fileReadCommon; platform linux/OsFile.cpp:653-659
- **Recommendation:** keep

## File reading thread

### <a name="load-15"></a>LOAD-15: One file thread, one read at a time

**Still makes sense: no** · Limit

- **What it does:** All reads run on a single high-priority thread; callers block until their read returns.
- **Why:** inferred: one disk head makes parallel reads slower
- **Does the reason still hold:** no: SSDs and the gateway accept parallel reads
- **If it changed, a player would notice:** Shorter loading; same screens
- **Modern way:** Several outstanding reads for data; keep one ordered lane for audio
- **Must stay the same:** Audio priority, read results
- **How to prove it:** Boot trace with waits
- **Gain:** measured context: file-thread waits total about 23.4 s of the first 50 s in one browser run (869 MB); the share parallel reads would save is not known
- **Effort:** M
- **Risk:** Ordering assumptions
- **Where:** shared/library/sharedFile/src/shared/FileStreamer.cpp:208-243; FileStreamerThread.cpp
- **Recommendation:** modernise

### <a name="load-16"></a>LOAD-16: Reads cut into 128 KiB pieces

**Still makes sense: partly** · Limit

- **What it does:** Large reads are split so audio or video can cut in between.
- **Why:** stated: lets higher-priority reads interrupt
- **Does the reason still hold:** partly: needed only while audio shares the thread
- **If it changed, a player would notice:** Nothing
- **Modern way:** Larger pieces for data once audio has its own lane
- **Must stay the same:** Audio never starves
- **How to prove it:** Audio underrun count; request count
- **Gain:** counted: 6,822 of 18,252 browser reads were exactly 128 KiB
- **Effort:** S
- **Risk:** Audio stutter
- **Owner or related work:** R2-FILES-09
- **Where:** shared/library/sharedFile/src/shared/FileStreamerThread.cpp:44, 155-163, 273-281
- **Recommendation:** modernise together with the row above

### <a name="load-17"></a>LOAD-17: Audio and video read first

**Still makes sense: yes** · Experience

- **What it does:** Three queues: audio/video, data, low.
- **Why:** stated in comments
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Music would skip during loading
- **Must stay the same:** No audio gaps while loading
- **How to prove it:** Underrun count
- **Effort:** S
- **Risk:** Audio gaps
- **Where:** shared/library/sharedFile/src/shared/FileStreamerThread.cpp
- **Recommendation:** keep

### <a name="load-18"></a>LOAD-18: Random-access hint for archives

**Still makes sense: partly** · Limit

- **What it does:** Archives open with FILE\_FLAG\_RANDOM\_ACCESS, which turns off Windows read-ahead.
- **Why:** inferred: members are scattered
- **Does the reason still hold:** partly: HD members are large and sequential (up to 21.3 MB)
- **If it changed, a player would notice:** Nothing
- **Modern way:** Explicit read-ahead for large members
- **Must stay the same:** Contents
- **How to prove it:** Native cold-boot timing
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** R2-FILES-09 (browser side)
- **Where:** shared/library/sharedFile/src/shared/../win32/OsFile.cpp:86
- **Recommendation:** modernise if native timing shows a gain

### <a name="load-19"></a>LOAD-19: Browser read-ahead and 512 KiB request cap

**Still makes sense: partly** · Port

- **What it does:** Misses are fetched as 64 KiB blocks with 128 KiB read-ahead; one request is at most 512 KiB.
- **Why:** stated in the source comments
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Shorter loading
- **Modern way:** Ask for the whole member once its size is known (the archive index has it)
- **Must stay the same:** Range checks and bytes
- **How to prove it:** Request count per boot
- **Gain:** not known; PERF-STREAM counted about 13,000 requests in one session
- **Effort:** M
- **Risk:** Gateway limit is in the fork
- **Owner or related work:** FILES-01, R2-FILES-09
- **Where:** platform linux/OsFile.cpp:355-357, 462-547; gateway MAX\_RANGE
- **Recommendation:** modernise

## Background loader

### <a name="load-20"></a>LOAD-20: Fixed list of what to load in advance

**Still makes sense: no** · Limit

- **What it does:** A built list maps each mesh to its shaders and textures. Three versions exist, for low/medium/high detail; the highest names 26,450 meshes and 48,242 files.
- **Why:** inferred: working dependencies out at run time was too slow
- **Does the reason still hold:** no: names can be read from the file on the loader thread
- **If it changed, a player would notice:** Fewer hitches
- **Modern way:** Read names from the unpacked mesh and shader
- **Must stay the same:** Same files load
- **How to prove it:** PERF-STREAM harness
- **Gain:** see next row
- **Effort:** M
- **Risk:** Missed name falls back to a game-thread load
- **Owner or related work:** PERF-STREAM
- **Where:** shared/library/sharedFile/src/shared/AsynchronousLoader.cpp; misc/asynchronous\_loader\_data\_0..2.iff
- **Recommendation:** modernise (in progress)

### <a name="load-21"></a>LOAD-21: Meshes missing from the list load on the game thread

**Still makes sense: no** · Port · [Question 20](README.md#decisions-for-akilleez)

- **What it does:** add() runs the callback at once when a mesh is not listed. 17,687 of 33,262 meshes and 8,726 of 19,594 skinned meshes are not listed. At least 7,438 of the meshes and 4,337 of the skinned meshes are really referenced by detail or skin-group files.
- **Why:** counted; cause inferred: HD and patch meshes were added after the list was built
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Fewer hitches; possible brief delay before an object shows
- **Modern way:** In add(), create a one-file record for an unlisted existing mesh so the same path handles it; or rebuild the list
- **Must stay the same:** Object appears when its files are ready, as listed ones do
- **How to prove it:** Count immediate callbacks per walk; harness with an unlisted mesh
- **Gain:** not known; affected HD meshes under detail files are up to 672 MB stored in total. PERF-STREAM traced six runs of a straight Rori walk (22 Dec 2026): 0 of about 137 mesh requests per run were unlisted. A city is not measured yet
- **Effort:** S
- **Risk:** Objects appear a few frames later than now, so check pop-in against listed meshes
- **Owner or related work:** GAP in PERF-STREAM: its patch extends listed meshes only and leaves add() unchanged
- **Where:** shared/library/sharedFile/src/shared/AsynchronousLoader.cpp:357-380; evidence/lists.py (counts), detail and skin-group files scanned separately
- **Recommendation:** modernise; ask Akilleez if a delay is visible

### <a name="load-22"></a>LOAD-22: HD textures and shaders missing from the list

**Still makes sense: no** · Port

- **What it does:** 11,049 of 34,721 HD textures and none of 6,138 HD shaders are listed, so the rest load on the game thread.
- **Why:** counted; list predates HD
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Fewer hitches
- **Modern way:** PERF-STREAM name reading
- **Must stay the same:** Same textures
- **How to prove it:** Harness
- **Gain:** not known in frames
- **Effort:** M
- **Risk:** as above
- **Owner or related work:** PERF-STREAM
- **Where:** evidence/lists.py
- **Recommendation:** modernise (in progress)

### <a name="load-23"></a>LOAD-23: Postpone when too much is waiting

**Still makes sense: partly** · Limit

- **What it does:** The loader stops while more than 128 MiB of loaded files wait; the original value was 8 MiB.
- **Why:** counted; HD already raised it; original reason inferred as memory
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing
- **Modern way:** Re-check the number once files wait unpacked: HD textures roughly double in size
- **Must stay the same:** No stall, no memory spike
- **How to prove it:** Log postpones during a walk
- **Gain:** none on Rori: no postpone in six runs
- **Effort:** S
- **Risk:** Memory in the browser
- **Owner or related work:** checked by PERF-STREAM on Rori: peak waiting 45 MB before its patch, 105-113 MB with it; the 128 MB limit was never passed, but the margin is small
- **Where:** shared/library/sharedFile/src/shared/AsynchronousLoader.cpp:117
- **Recommendation:** modernise: recheck the value

### <a name="load-24"></a>LOAD-24: No limit on finished loads per frame

**Still makes sense: no** · Limit · [Question 20](README.md#decisions-for-akilleez)

- **What it does:** asynchronousLoaderCallbacksPerFrame is 0, so every finished object is built in the same frame.
- **Why:** counted; reason unknown; would need the original change history
- **Does the reason still hold:** no with HD sizes
- **If it changed, a player would notice:** Smoother; some objects appear a few frames later
- **Modern way:** A time budget per frame while playing; keep unlimited on the loading screen
- **Must stay the same:** Loading order; everything still arrives
- **How to prove it:** Harness and frame times on a fixed walk
- **Gain:** measured by PERF-STREAM on Rori, longest time in finished loads per frame, three runs each: while loading 3,077-4,439 ms before its patch and 160-197 ms with it; while walking 229-289 ms before and 27-36 ms with it. The 1,375 ms first quoted here was the patched loader in an AddressSanitizer test build, not a real frame
- **Effort:** S
- **Risk:** Objects arrive over several frames
- **Owner or related work:** GAP in PERF-STREAM
- **Where:** shared/library/sharedFile/src/shared/ConfigSharedFile.cpp:43
- **Recommendation:** ask Akilleez (changes when objects appear), then modernise

### <a name="load-25"></a>LOAD-25: One queue, first come first served

**Still makes sense: partly** · Limit · [Question 20](README.md#decisions-for-akilleez)

- **What it does:** No distance or size ordering; the head request blocks the rest.
- **Why:** inferred: simplicity
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Near objects appear sooner
- **Modern way:** Nearest first
- **Must stay the same:** All objects still load
- **How to prove it:** Time until nearby objects show
- **Gain:** not known
- **Effort:** M
- **Risk:** Order of appearance changes
- **Where:** shared/library/sharedFile/src/shared/AsynchronousLoader.cpp
- **Recommendation:** ask Akilleez

### <a name="load-26"></a>LOAD-26: Linear search when a request is cancelled

**Still makes sense: partly** · Limit

- **What it does:** remove() scans all pending and completed requests under a lock.
- **Why:** inferred: short queues
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing
- **Modern way:** Index by owner
- **Must stay the same:** Cancel semantics
- **How to prove it:** Existing harness cancel tests
- **Gain:** not known, small
- **Effort:** S
- **Risk:** low
- **Where:** shared/library/sharedFile/src/shared/AsynchronousLoader.cpp:384-410
- **Recommendation:** modernise only if traces show it

### <a name="load-27"></a>LOAD-27: Nearest detail level loads at once for a few old files

**Still makes sense: partly** · Limit

- **What it does:** Level 0 loads on the game thread when a detail file has neither a test shape nor a stored box.
- **Why:** stated :699-701: the first appearance must work out the bounds. Counted from file headers: only versions below 6 without a test shape qualify, 103 of 6,140 detail files (30 HD, 73 stock)
- **Does the reason still hold:** yes for those 103 files
- **If it changed, a player would notice:** Nothing
- **Modern way:** Re-export the 30 HD files in the newer version, which stores the box
- **Must stay the same:** Culling results
- **How to prove it:** Compare the stored box with the computed one
- **Gain:** not known; small, because only 103 files qualify
- **Effort:** S
- **Risk:** Wrong box hides objects
- **Where:** client/library/clientObject/src/shared/appearance/DetailAppearanceTemplate.cpp:248-265, 662-701
- **Recommendation:** keep unless a trace shows one of the 103 files

### <a name="load-28"></a>LOAD-28: Player and interface icons load synchronously

**Still makes sense: yes** · Experience

- **What it does:** The loader is off for the player, preloaded assets, auction and resource icons, the intro and the gradient sky.
- **Why:** stated for the player ("so we have valid mesh generators"); others inferred
- **Does the reason still hold:** yes for correctness
- **If it changed, a player would notice:** An icon or the player could flash in late
- **Modern way:** Prefetch the bytes earlier, keep creation synchronous
- **Must stay the same:** Never an empty player or icon
- **How to prove it:** Visual check
- **Gain:** not known
- **Effort:** M
- **Risk:** Invisible player or icon
- **Where:** GroundScene.cpp:1374-1382, 1478-1485; PreloadedAssetManager.cpp:116; AuctionManagerClient.cpp:476; ResourceIconManager.cpp:164, 213; Intro.cpp:257; GradientSkyAppearance.cpp:119
- **Recommendation:** keep

### <a name="load-29"></a>LOAD-29: Loader shutdown waits in 250 ms sleeps

**Still makes sense: partly** · Port

- **What it does:** Exit polls until the thread ends.
- **Why:** inferred: no thread join
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Nothing
- **Modern way:** Join the thread
- **Must stay the same:** Clean exit
- **How to prove it:** Exit timing
- **Gain:** up to 250 ms at exit
- **Effort:** S
- **Risk:** low
- **Where:** shared/library/sharedFile/src/shared/AsynchronousLoader.cpp:249
- **Recommendation:** modernise as clean-up

### <a name="load-30"></a>LOAD-30: Extension added for bad data

**Still makes sense: yes** · Port

- **What it does:** A name without an extension gets one.
- **Why:** stated: "hack to deal with bad data"
- **Does the reason still hold:** yes while the lists are used
- **If it changed, a player would notice:** Nothing
- **Must stay the same:** List still parses
- **Effort:** S
- **Risk:** low
- **Where:** shared/library/sharedFile/src/shared/AsynchronousLoader.cpp:179
- **Recommendation:** keep

## Preload lists

### <a name="load-31"></a>LOAD-31: Startup file cache with three sizes

**Still makes sense: partly** · Limit

- **What it does:** misc/cache\_large.iff names 64,520 files (121.2 MiB stored) read into memory at start; HD uses the large one. cache\_medium holds the same number of names; small has 41,906.
- **Why:** inferred: avoid disk seeks, sized to PC memory
- **Does the reason still hold:** partly: seeks are gone natively, but in the browser it replaces many round trips
- **If it changed, a player would notice:** Shorter first load
- **Modern way:** Browser: fetch the set as large ordered ranges or one bundle; native: keep
- **Must stay the same:** Same files available
- **How to prove it:** Boot time with and without
- **Gain:** not known
- **Effort:** M
- **Risk:** Stale bundle
- **Owner or related work:** FILES-02 (stored archives)
- **Where:** shared/library/sharedUtility/src/shared/CachedFileManager.cpp; options.cfg; evidence/lists.py
- **Recommendation:** modernise in the browser; keep natively

### <a name="load-32"></a>LOAD-32: Preload works in one-second slices

**Still makes sense: partly** · Experience · [Question 21](README.md#decisions-for-akilleez)

- **What it does:** Cached files, world snapshot and space assets each run up to 1 s, then one frame is drawn, so the bar moves about once per 1-3 s.
- **Why:** stated for the cache ("one second slices"); inferred: few redraws meant less overhead
- **Does the reason still hold:** no: drawing a frame is cheap natively
- **If it changed, a player would notice:** The bar moves more evenly
- **Modern way:** Slices of about 100 ms
- **Must stay the same:** Same screens and order
- **How to prove it:** Boot time and bar updates
- **Gain:** none in total time; smoother bar
- **Effort:** S
- **Risk:** More frames may lengthen browser loads, where presenting is costly
- **Where:** CachedFileManager.cpp:193-194; WorldSnapshot.cpp:116, 706-755; SpacePreloadedAssetManager.cpp:74
- **Recommendation:** ask Akilleez

### <a name="load-33"></a>LOAD-33: World snapshot templates all preloaded

**Still makes sense: yes** · Limit

- **What it does:** Every object template in the planet snapshot loads before play and is held; the switch turns on at a 375 MB memory limit.
- **Why:** counted; reason inferred: avoid hitches on PCs with enough memory
- **Does the reason still hold:** gate no, behaviour yes
- **If it changed, a player would notice:** Nothing
- **Modern way:** Drop the gate only
- **Must stay the same:** No missing objects
- **Effort:** S
- **Risk:** low
- **Where:** client/library/clientGame/src/shared/core/ConfigClientGame.cpp:1114; WorldSnapshot.cpp:706-755
- **Recommendation:** keep

### <a name="load-34"></a>LOAD-34: Fixed preload list for players and cursors

**Still makes sense: yes** · Experience

- **What it does:** 16 player templates and 18 cursor textures load at start.
- **Why:** inferred: avoid a hitch on first use
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Cursor could flicker on first use
- **Must stay the same:** No late cursor or player
- **Effort:** S
- **Risk:** low
- **Where:** hd-v29/preload.cfg; PreloadedAssetManager.cpp; Game.cpp:602-618
- **Recommendation:** keep

### <a name="load-35"></a>LOAD-35: Space assets dropped on the ground

**Still makes sense: partly** · Limit

- **What it does:** Space preload is released when a ground scene loads.
- **Why:** inferred: memory
- **Does the reason still hold:** no natively
- **If it changed, a player would notice:** Shorter return to space
- **Modern way:** Keep them when memory allows
- **Must stay the same:** Space loading screen and order
- **How to prove it:** Space to ground to space timing
- **Gain:** not known
- **Effort:** S
- **Risk:** Browser memory
- **Where:** SpacePreloadedAssetManager.cpp:269-291
- **Recommendation:** modernise after timing

## Textures

### <a name="load-36"></a>LOAD-36: Textures deleted the moment nobody uses them

**Still makes sense: no** · Limit

- **What it does:** At zero references a texture is freed; turning back or re-entering a room reads, unpacks and uploads it again.
- **Why:** inferred: memory on small PCs
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Fewer hitches when returning
- **Modern way:** Keep recently used textures up to a byte budget, freeing the oldest
- **Must stay the same:** Same pixels; no detail drop
- **How to prove it:** Reload count on a there-and-back walk
- **Gain:** not known. On a straight Rori walk no texture was loaded again while moving, so a there-and-back walk is still needed. All 873-889 textures loaded on that route are about 1.4 GB unpacked in total, the most a cache could add there; peak browser memory was 2.6 GB of the 12 GiB limit
- **Effort:** M
- **Risk:** GPU memory growth
- **Owner or related work:** GAP in PERF-STREAM
- **Where:** client/library/clientGraphics/src/shared/TextureList.cpp:423-437
- **Recommendation:** modernise; measure reloads first

### <a name="load-37"></a>LOAD-37: Texture lock held during loading

**Still makes sense: no** · Limit

- **What it does:** The list lock stays held while the game thread opens, reads, unpacks and uploads a texture, so the loader can wait for the game thread. The game thread does not wait for loader reads: the loader takes the lock only to look a texture up.
- **Why:** inferred: simplest safe rule with one core
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Fewer hitches
- **Modern way:** Mark the entry as loading, release the lock, then load
- **Must stay the same:** Each texture loads once
- **How to prove it:** Thread test; lock wait time
- **Gain:** not known
- **Effort:** M
- **Risk:** Two threads loading one texture
- **Owner or related work:** partly helped by PERF-STREAM: textures its loader delivers are already unpacked, so the lock is held for less time
- **Where:** client/library/clientGraphics/src/shared/TextureList.cpp:293-320
- **Recommendation:** modernise

### <a name="load-38"></a>LOAD-38: Setting that drops the largest texture sizes

**Still makes sense: yes** · Limit

- **What it does:** discardHighestMipMapLevels and its normal-map twin; HD sets both to 0.
- **Why:** inferred: low video memory
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Blurrier textures if raised
- **Modern way:** none; stays 0
- **Must stay the same:** Full HD detail
- **How to prove it:** Config check
- **Effort:** S
- **Risk:** Raising it lowers detail
- **Where:** client/library/clientGraphics/src/shared/ConfigClientGraphics.cpp:116-117; remaster\_gfx.cfg
- **Recommendation:** keep at 0

### <a name="load-39"></a>LOAD-39: HD startup texture tier

**Still makes sense: yes** · Limit

- **What it does:** A tier caps texture size at 512 \<\< tier; tier 3 gives 4096. The graphics option can lower it.
- **Why:** counted; added by HD; reason inferred as video memory
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Blurrier if lowered
- **Must stay the same:** Never below the chosen tier
- **How to prove it:** evidence/dds.py: read the header of all 34,721 HD textures; the largest is 2,048
- **Effort:** S
- **Risk:** Detail loss
- **Where:** client/library/clientGraphics/src/win32/Graphics.cpp:371, 706; Texture.cpp:374
- **Recommendation:** keep; it limits nothing today

### <a name="load-40"></a>LOAD-40: Cube maps lose sizes on one old card

**Still makes sense: no** · Port

- **What it does:** A special case for the Radeon 8500.
- **Why:** stated in the source
- **Does the reason still hold:** no: the card cannot run the HD client
- **If it changed, a player would notice:** Nothing
- **Modern way:** Remove
- **Must stay the same:** All other cards unchanged
- **How to prove it:** Check the branch is never taken
- **Effort:** S
- **Risk:** low
- **Where:** Texture.cpp:662-668
- **Recommendation:** modernise as clean-up

### <a name="load-41"></a>LOAD-41: Row-by-row copies and format fallbacks

**Still makes sense: partly** · Port

- **What it does:** Loads into a locked surface row by row when the pitch differs; falls back to other formats when one is unsupported.
- **Why:** inferred: Direct3D 9 surfaces
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing
- **Modern way:** Browser: pass the block-compressed bytes straight to the upload
- **Must stay the same:** Same pixels
- **How to prove it:** Pixel hash
- **Gain:** not known
- **Effort:** M
- **Risk:** Format edge cases
- **Owner or related work:** GFX-034; PERF-STREAM (swizzle)
- **Where:** Texture.cpp:528-730
- **Recommendation:** modernise in the browser

### <a name="load-42"></a>LOAD-42: Stand-in texture when a file is missing

**Still makes sense: yes** · Experience

- **What it does:** A default texture is used instead of failing.
- **Why:** inferred: robustness
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Missing art would look different
- **Must stay the same:** Same stand-in
- **Effort:** S
- **Risk:** low
- **Where:** Texture.cpp; TextureList.cpp:275
- **Recommendation:** keep

## Shaders and effects

### <a name="load-43"></a>LOAD-43: Shader and effect lists hold a lock while reading files

**Still makes sense: no** · Limit

- **What it does:** Same pattern as textures.
- **Why:** inferred
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Nothing
- **Modern way:** Same fix as the texture list
- **Must stay the same:** One load per name
- **How to prove it:** Thread test
- **Gain:** not known; files are tiny (6,138 HD shaders total 1 MB stored)
- **Effort:** M
- **Risk:** Lock order between the lists
- **Where:** client/library/clientGraphics/src/shared/ShaderTemplateList.cpp:206-235; ShaderEffectList.cpp:105-135
- **Recommendation:** modernise after textures

### <a name="load-44"></a>LOAD-44: Shader programs open on demand

**Still makes sense: partly** · Port

- **What it does:** Vertex and pixel programs are read when first fetched.
- **Why:** inferred
- **Does the reason still hold:** yes natively
- **If it changed, a player would notice:** Fewer first-use hitches
- **Modern way:** Browser: warm the programs during the loading screen
- **Must stay the same:** Same shaders
- **How to prove it:** Count links after loading
- **Gain:** measured elsewhere (proposed/perf): 97 links per session at 4.7 ms each, about 0.46 s
- **Effort:** M
- **Risk:** Longer loading screen
- **Owner or related work:** GFX-SHADERS
- **Where:** ShaderImplementation.cpp:2173, 2327
- **Recommendation:** modernise in the browser; compile path was not read here

### <a name="load-45"></a>LOAD-45: Default effect when one is missing

**Still makes sense: yes** · Experience

- **What it does:** Falls back to effect/defaulteffect.eft.
- **Why:** counted from code
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Missing effects would look different
- **Must stay the same:** Same fallback
- **Effort:** S
- **Risk:** low
- **Where:** ShaderEffectList.cpp:123-127
- **Recommendation:** keep

### <a name="load-103"></a>LOAD-103: Compiled shader cache on disk (native HD)

**Still makes sense: yes** · Port

- **What it does:** New HD shaders are stored compiled, under a name made from their content.
- **Why:** stated in the file header
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Nothing
- **Modern way:** none natively; the browser links its programs again each session
- **Must stay the same:** Same shaders
- **How to prove it:** Second start timing
- **Gain:** not known natively
- **Effort:** S
- **Risk:** Stale entry, prevented by the content name
- **Owner or related work:** GFX-SHADERS
- **Where:** Direct3d9\_ShaderCache.cpp; Direct3d9\_VertexShaderData.cpp:397-414
- **Recommendation:** keep

### <a name="load-104"></a>LOAD-104: Shader programs skipped on very old cards

**Still makes sense: no** · Limit

- **What it does:** Program files load only if the card supports version 1.1.
- **Why:** counted from code
- **Does the reason still hold:** no: every supported card passes
- **If it changed, a player would notice:** Nothing
- **Modern way:** Remove the test
- **Must stay the same:** Same shaders
- **Effort:** S
- **Risk:** low
- **Where:** ShaderImplementation.cpp:2170-2180
- **Recommendation:** modernise as clean-up

## Other caches and unloading

### <a name="load-46"></a>LOAD-46: Object looks kept for 15 seconds

**Still makes sense: partly** · Limit

- **What it does:** Unused appearance templates stay 15 s (plus 5 s margin), then are deleted.
- **Why:** counted; reason inferred: covers brief revisits without using much memory
- **Does the reason still hold:** no with today's memory
- **If it changed, a player would notice:** Fewer reloads
- **Modern way:** Longer time or a byte budget
- **Must stay the same:** Same objects
- **How to prove it:** Reload count
- **Gain:** not known
- **Effort:** S
- **Risk:** Memory growth, mostly in the browser
- **Where:** ConfigSharedObject.cpp:58-59; AppearanceTemplateList.cpp:166-185, 370
- **Recommendation:** modernise after counting reloads

### <a name="load-47"></a>LOAD-47: Emergency clean-up at 90 % of the memory limit

**Still makes sense: yes** · Limit

- **What it does:** Each frame checks use; above 90 % all caches are emptied at once.
- **Why:** counted; inferred: avoid running out
- **Does the reason still hold:** yes as a safety net; the limit is now 12,288 MB in the browser
- **If it changed, a player would notice:** A pause
- **Modern way:** Browser: tie it to the real heap size
- **Must stay the same:** Never crash instead
- **How to prove it:** Memory log over a long session
- **Effort:** S
- **Risk:** A long pause if it triggers
- **Owner or related work:** BH-13
- **Where:** client/library/clientGame/src/shared/core/Game.cpp:477-504, 1167
- **Recommendation:** keep

### <a name="load-48"></a>LOAD-48: Skinned mesh parts freed after a frame count

**Still makes sense: no** · Limit

- **What it does:** 30/60/600 "seconds at 15 fps" counted in frames: 9,000 frames is 600 s at 15 fps but 150 s at 60 fps.
- **Why:** stated: seconds @ 15 fps
- **Does the reason still hold:** no: the frame rate is higher
- **If it changed, a player would notice:** Fewer rebuild hitches in crowds
- **Modern way:** Count seconds
- **Must stay the same:** Characters look the same
- **How to prove it:** Rebuild count in a crowd
- **Gain:** not known
- **Effort:** S
- **Risk:** Slightly more memory
- **Where:** client/library/clientSkeletalAnimation/src/shared/core/ConfigClientSkeletalAnimation.cpp:81-86
- **Recommendation:** modernise

### <a name="load-49"></a>LOAD-49: Terrain map cache only grows

**Still makes sense: yes** · Limit

- **What it does:** Terrain work maps are reused through free lists reserved for 2,048 entries each.
- **Why:** inferred: avoid allocating while moving
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Nothing
- **Must stay the same:** Same terrain
- **Effort:** S
- **Risk:** low
- **Owner or related work:** PERF terrain lanes
- **Where:** client/library/clientTerrain/.../ClientProceduralTerrainAppearance Cache.cpp:50, 128-139
- **Recommendation:** keep

### <a name="load-50"></a>LOAD-50: Sound samples cached by reference count

**Still makes sense: partly** · Limit

- **What it does:** Samples up to 64 KiB (config default; HD does not set it) load whole and are freed when the last sound ends; larger ones stream.
- **Why:** counted; inferred: memory
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing if timing is kept
- **Modern way:** Keep recent samples in a small byte budget
- **Must stay the same:** Same sound and timing
- **How to prove it:** Miss count per walk; audio capture
- **Gain:** not known
- **Effort:** S
- **Risk:** Whether a sound streams may affect its start time
- **Owner or related work:** AUDIO lane; AV rows
- **Where:** client/library/clientAudio/src/win32/ConfigClientAudio.cpp:18, 36; Audio.cpp:391-415, 641, 1683
- **Recommendation:** ask the AUDIO lane; do not change the 64 KiB split without Akilleez

### <a name="load-51"></a>LOAD-51: Audio upload budget of 256 MB

**Still makes sense: yes** · Limit

- **What it does:** The 64-bit native client sends sounds to a 32-bit helper process; this is the byte limit for that.
- **Why:** stated in the README: the value must be given explicitly, there is no guessed default. Why 256 MB was chosen: reason unknown
- **Does the reason still hold:** yes for native; not used in the browser, whose audio does not go through the helper
- **If it changed, a player would notice:** Missing sounds if too low
- **Must stay the same:** Same sounds
- **Effort:** S
- **Risk:** Sounds fail if too low
- **Owner or related work:** AUDIO
- **Where:** hd-v29/user.cfg:51; Audio.cpp:1381-1385; swg-nextgen tools/miles-bridge/README.md:574-580
- **Recommendation:** keep

### <a name="load-52"></a>LOAD-52: Fewer sound variants on small PCs

**Still makes sense: no** · Limit

- **What it does:** Templates keep 2 or 3 samples below 260/375 MB.
- **Why:** counted; reason inferred
- **Does the reason still hold:** no: never active
- **If it changed, a player would notice:** Nothing
- **Modern way:** Remove the gate
- **Must stay the same:** All variants play
- **Effort:** S
- **Risk:** low
- **Where:** SoundTemplate.cpp:126-129
- **Recommendation:** modernise as clean-up

### <a name="load-53"></a>LOAD-53: Other low-memory switches

**Still makes sense: no** · Limit

- **What it does:** Sorted index buffers \>256 MB, bump/post/heat effects 260 MB, highest detail 375 MB, shadow volumes 375 MB, terrain texture thresholds. All pass with HD.
- **Why:** stated in several; counted thresholds
- **Does the reason still hold:** no: none is active at 12,288 MB
- **If it changed, a player would notice:** Lower detail if one ever triggered
- **Modern way:** Remove once a check proves none triggers
- **Must stay the same:** Full detail always on
- **How to prove it:** Log each gate at start
- **Gain:** none now; avoids accidental detail loss
- **Effort:** S
- **Risk:** low
- **Owner or related work:** GFX-030 (browser reports 256 MB video memory)
- **Where:** ShaderPrimitiveSetTemplate.cpp:1006; SetupClientGraphics.cpp:107-123; DetailAppearanceTemplate.cpp:77-80; ShadowVolume.cpp:816; ClientProceduralTerrainAppearance.cpp:286-324, 769-787
- **Recommendation:** modernise as clean-up

## Memory manager

### <a name="load-54"></a>LOAD-54: Own allocator with one global lock

**Still makes sense: unknown** · Limit

- **What it does:** Every allocation takes one lock and walks a size-ordered tree for the best fit. The tree is not balanced. Memory comes from the system in 4 MiB steps.
- **Why:** inferred: a tight fit saves memory on small PCs; original reason not written down
- **Does the reason still hold:** unknown
- **If it changed, a player would notice:** Nothing
- **Modern way:** Compare with the platform allocator
- **Must stay the same:** No behaviour change
- **How to prove it:** Needs a profile showing time in allocate/free and time waiting for this lock, native and browser, during a walk and a load; reading files cannot settle it
- **Gain:** not known
- **Effort:** L
- **Risk:** Code may rely on its layout
- **Owner or related work:** W32-14
- **Where:** shared/library/sharedMemoryManager/src/shared/MemoryManager.cpp:236-237, 1176-1204, 1264-1289
- **Recommendation:** measure before deciding

### <a name="load-55"></a>LOAD-55: Memory limit

**Still makes sense: yes** · Limit

- **What it does:** 75 % of RAM, at most 16,384 MB in 64-bit; HD lifted the old 1,536 MB cap. The browser gets 12,288 MB.
- **Why:** stated in comments: 32-bit address space
- **Does the reason still hold:** no: already changed
- **If it changed, a player would notice:** Nothing
- **Effort:** S
- **Risk:** low
- **Owner or related work:** BH-13
- **Where:** WinMain.cpp:50-91; MemoryManager.cpp:265-269
- **Recommendation:** keep

### <a name="load-56"></a>LOAD-56: Single allocations limited to signed 32-bit sizes

**Still makes sense: yes** · Limit

- **What it does:** Sizes are int.
- **Why:** counted from types
- **Does the reason still hold:** partly: largest HD file is 21.3 MB
- **If it changed, a player would notice:** Nothing
- **Effort:** M
- **Risk:** low
- **Where:** MemoryManager.cpp
- **Recommendation:** keep

### <a name="load-57"></a>LOAD-57: Browser heap starts at 256 MB and grows

**Still makes sense: partly** · Port

- **What it does:** Growth makes page-side views slower.
- **Why:** stated by the compiler warning
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing
- **Modern way:** Start at the size normally reached
- **Must stay the same:** Low-memory devices still start
- **How to prove it:** Growth count per boot; one run peaked at 2,692 MB for the browser process group
- **Gain:** not known
- **Effort:** S
- **Risk:** Fails on small devices
- **Owner or related work:** BH-14
- **Where:** BH-14; browser link settings
- **Recommendation:** modernise

### <a name="load-58"></a>LOAD-58: Small-object pools in blocks of 64

**Still makes sense: yes** · Limit

- **What it does:** Shared pools per element size; live.cfg forces separate pools.
- **Why:** counted; reason unknown; would need the original change history
- **Does the reason still hold:** unknown
- **If it changed, a player would notice:** Nothing
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Where:** shared/library/sharedFoundation/src/shared/MemoryBlockManager.cpp:137-173; live.cfg
- **Recommendation:** keep

## Loading screens and scene changes

### <a name="load-59"></a>LOAD-59: Loading screens, pictures and tips

**Still makes sense: yes** · Experience

- **What it does:** Ground, space, Mustafar and Hoth screens; planet picture; a general tip one time in three, else a specific one; progress bar.
- **Why:** counted from code
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** A familiar part of the game
- **Must stay the same:** Everything
- **How to prove it:** Screenshots and tip statistics
- **Effort:** S
- **Risk:** high if touched
- **Where:** CuiLoadingManager.cpp:222-285, 401-412; SwgCuiLoadingGround.cpp
- **Recommendation:** keep

### <a name="load-60"></a>LOAD-60: Order of the loading steps

**Still makes sense: yes** · Experience

- **What it does:** Preload, terrain, objects, one full look around, then the server is told the scene is ready and sends the live objects.
- **Why:** inferred from code
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Different loading and login behaviour
- **Must stay the same:** Order and when the message is sent
- **How to prove it:** Network trace order
- **Effort:** S
- **Risk:** Server behaviour
- **Where:** GroundScene.cpp:2269-2329, 2559-2612
- **Recommendation:** keep

### <a name="load-61"></a>LOAD-61: Hidden look around before the screen closes

**Still makes sense: yes** · Experience

- **What it does:** The camera turns 360 degrees in 16 steps so everything nearby is loaded.
- **Why:** stated: "hack to render everything around the player before the loading screen can go away"
- **Does the reason still hold:** yes: it prevents pop-in and hitches at the start
- **If it changed, a player would notice:** Objects would pop in
- **Modern way:** none (cost is at least 16 frames)
- **Must stay the same:** No pop-in at entry
- **How to prove it:** Frame times after entry
- **Effort:** S
- **Risk:** Pop-in at entry
- **Where:** GroundScene.cpp:3044-3083
- **Recommendation:** keep

### <a name="load-62"></a>LOAD-62: Fade-in switched off while loading

**Still makes sense: yes** · Experience

- **What it does:** Objects do not fade in during loading and do afterwards.
- **Why:** inferred
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Objects would fade in when the screen opens
- **Must stay the same:** Same fades
- **How to prove it:** Video
- **Effort:** S
- **Risk:** low
- **Where:** CuiLoadingManager.cpp:104-132
- **Recommendation:** keep

### <a name="load-63"></a>LOAD-63: Everything unloads on a planet change

**Still makes sense: partly** · Limit

- **What it does:** The scene, snapshot and unused files are released, then the next planet loads from archives.
- **Why:** inferred: memory for one planet only
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Shorter loading screen
- **Modern way:** Keep shared textures through a byte-budget cache; still show the screen
- **Must stay the same:** Loading screen and message order
- **How to prove it:** Second-visit load time
- **Gain:** not known
- **Effort:** M
- **Risk:** Leftover state between planets
- **Where:** Game.cpp:1425-1576; WorldSnapshot.cpp:365-398
- **Recommendation:** modernise through the texture cache

### <a name="load-64"></a>LOAD-64: Network handled once per frame while loading

**Still makes sense: yes** · Experience

- **What it does:** Messages are processed between slices.
- **Why:** inferred: keep the connection alive
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Possible disconnects
- **Must stay the same:** Connection survives long loads
- **Effort:** S
- **Risk:** Disconnects
- **Where:** Game.cpp:1213
- **Recommendation:** keep

### <a name="load-65"></a>LOAD-65: At most 1,000 objects created or deleted per frame

**Still makes sense: partly** · Limit · [Question 20](README.md#decisions-for-akilleez)

- **What it does:** Objects entering range are sorted nearest first and at most 1,000 are created per frame.
- **Why:** counted; the limit is a config value HD leaves alone. The number itself: reason unknown
- **Does the reason still hold:** partly: planets hold 1,644 to 15,808 snapshot nodes, so only a big jump can reach it, and it does not bound time
- **If it changed, a player would notice:** Objects may appear over more frames
- **Modern way:** A time budget, nearest first as now
- **Must stay the same:** Same objects, nearest first
- **How to prove it:** Log frames that reach 1,000 and the time of large create frames
- **Gain:** not known
- **Effort:** S
- **Risk:** Order of appearance
- **Where:** WorldSnapshot.cpp:121-122, 343-344, 912-915
- **Recommendation:** ask Akilleez before a time budget; same question as finished loads

### <a name="load-66"></a>LOAD-66: Intro, splash and cut scenes skipped by config

**Still makes sense: yes** · Experience

- **What it does:** options.cfg sets skipIntro; user.cfg sets skipIntro, skipSplash and disableCutScenes. The source defaults are all off.
- **Why:** counted: the native HD install and the browser config hold the same lines. options.cfg is written by the setup program, which has a Skip Intro checkbox. The client repository treats both files as player-editable (.gitignore). Who added the user.cfg lines: not shown by the files
- **Does the reason still hold:** yes: it is a player setting, and native HD and browser match
- **If it changed, a player would notice:** The original opening, splash and films would return
- **Modern way:** none; a player can turn them back on
- **Must stay the same:** Browser follows the same files as native
- **How to prove it:** Compare the two config sets
- **Effort:** S
- **Risk:** low
- **Where:** client-x64/options.cfg:7; client-x64/user.cfg:20-22; hd-v29/options.cfg:7, user.cfg:16-18; ConfigClientGame.cpp:1005-1018; SwgClientSetup/src/win32/Options.cpp:612-626
- **Recommendation:** keep; no decision needed from Akilleez for parity. The fork launch arguments do not set it (native-app.js:35); some lab test runs also pass it

### <a name="load-89"></a>LOAD-89: Space loading page

**Still makes sense: yes** · Experience

- **What it does:** Own background, picture, title and tip, a round progress dial, a back button that disconnects and a key to skip a film. It is drawn once before the blocking load starts.
- **Why:** counted from code; the forced first draw is stated in a comment
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** A familiar part of the game
- **Must stay the same:** Everything on the page
- **How to prove it:** Screenshot
- **Effort:** S
- **Risk:** high if touched
- **Where:** SwgCuiLoadingSpace.cpp:31-38, 88-109, 129-195
- **Recommendation:** keep

### <a name="load-90"></a>LOAD-90: Films on entering some places

**Still makes sense: yes** · Experience

- **What it does:** A scene change can play a film tied to the planet or area while the next scene waits. Thirteen films exist (new player, Mustafar, professions).
- **Why:** counted; purpose inferred: story introduction
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Missing story films; HD config turns them off natively too
- **Must stay the same:** Films work when enabled
- **How to prove it:** Play one with disableCutScenes=0
- **Effort:** S
- **Risk:** low
- **Where:** Game.cpp:1440-1470, 1632-1740, 1766-1790; archive list
- **Recommendation:** keep

## Options and save files

### <a name="load-67"></a>LOAD-67: Options saved at chosen moments, not after every change

**Still makes sense: partly** · Limit

- **What it does:** Options are saved when option pages close, when some settings change, when the HUD closes and on a clean exit. A crash loses anything changed in between.
- **Why:** stated: "@todo: write a flexible options load/save system"; the call sites were counted
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Settings survive a crash
- **Modern way:** Reuse the 10-second autosave that window settings already have
- **Must stay the same:** File format and values
- **How to prove it:** Change, kill, restart
- **Gain:** not known; prevents lost settings
- **Effort:** S
- **Risk:** Writing half a file: write a new file, then rename
- **Owner or related work:** R2-FILES-01, FILES-29
- **Where:** ClientMain.cpp:502-515; SwgCuiOpt.cpp:234-237; SwgCuiHud.cpp:771-774; CuiPreferences.cpp:1327-1390; OptionManager.cpp:209-217
- **Recommendation:** modernise

### <a name="load-68"></a>LOAD-68: Options and profile file formats

**Still makes sense: yes** · Experience

- **What it does:** local\_machine\_options.iff and per-user files hold registered values.
- **Why:** counted
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Lost settings if changed
- **Must stay the same:** Readable by both clients
- **How to prove it:** Round trip
- **Effort:** S
- **Risk:** Lost settings
- **Owner or related work:** FILES-07, FILES-08
- **Where:** LocalMachineOptionManager.cpp:24; OptionManager.cpp:167-235
- **Recommendation:** keep

### <a name="load-69"></a>LOAD-69: Hidden config override inside the archives

**Still makes sense: yes** · Experience

- **What it does:** misc/override.cfg is read at start; it currently sets only the customer service ticket limit to 1.
- **Why:** stated in the file: hides overrides from players
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing
- **Must stay the same:** Same value
- **Effort:** S
- **Risk:** low
- **Where:** ClientMain.cpp:230-241; file read from the archive
- **Recommendation:** keep

## Browser file layer

### <a name="load-70"></a>LOAD-70: Every archive miss is a blocking local web request

**Still makes sense: no** · Port

- **What it does:** The file thread waits for each reply. In one recorded boot: median 0.88 ms, 90th percentile 2.81 ms, 99th 9.01 ms, 869 MB, about 23.4 s of waiting in the first 50 s.
- **Why:** measured (one run); reason: pages cannot open local files directly, inferred
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Shorter loading
- **Modern way:** Whole-member requests, several in flight, and stored archives
- **Must stay the same:** Bytes and failure handling
- **How to prove it:** Boot trace before and after
- **Gain:** upper bound 23.4 s of file-thread waiting; the part that delays the player is not known
- **Effort:** M
- **Risk:** Failures become fatal (FILES-03)
- **Owner or related work:** FILES-01, FILES-02
- **Where:** platform linux/OsFile.cpp:285-338; evidence/probe.py on PERF-STREAM probe-1
- **Recommendation:** modernise

### <a name="load-71"></a>LOAD-71: Archive block cache of 96 MiB

**Still makes sense: partly** · Port

- **What it does:** 64 KiB blocks, one lock, copied while locked.
- **Why:** stated: about 11 GiB browser budget and 1.5-2.3 ms per miss
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing
- **Modern way:** Raise the size only if repeats show; copy outside the lock
- **Must stay the same:** Bytes
- **How to prove it:** Repeat-read count: this run had 17,595 distinct start offsets in 18,252 reads (archive ids were not recorded, so this is approximate)
- **Gain:** small from size alone (about 3.6 % of reads repeat a start)
- **Effort:** S
- **Risk:** Memory
- **Owner or related work:** FILES-01
- **Where:** platform linux/OsFile.cpp:355-357
- **Recommendation:** keep the size; fix the lock if traces show it

### <a name="load-72"></a>LOAD-72: Archives not stored in the browser by default

**Still makes sense: no** · Port

- **What it does:** The stored-archive reader exists but is off and serves one request at a time.
- **Why:** inferred: unfinished
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Shorter second start
- **Modern way:** Finish it: store the archives a planet needs
- **Must stay the same:** Version check against the install
- **How to prove it:** Second-boot timing
- **Gain:** not known
- **Effort:** L
- **Risk:** About 60 GB pack does not fit; needs a choice of files
- **Owner or related work:** FILES-02, R2-FILES-11
- **Where:** platform linux/OsFile.cpp:462-547; boot.mjs:955
- **Recommendation:** modernise

### <a name="load-73"></a>LOAD-73: Browser may not cache replies

**Still makes sense: yes** · Port

- **What it does:** All replies say no-store.
- **Why:** inferred: private local data and changing files
- **Does the reason still hold:** yes while versions are not in the address
- **If it changed, a player would notice:** Nothing
- **Modern way:** none; use stored archives instead
- **Must stay the same:** Privacy
- **Gain:** not known
- **Effort:** S
- **Risk:** Stale files
- **Owner or related work:** FORK-HOST
- **Where:** native-app.js:114
- **Recommendation:** keep

### <a name="load-74"></a>LOAD-74: File identity checked around every range

**Still makes sense: partly** · Port

- **What it does:** The gateway opens the file, checks it before and after, and closes it for each range.
- **Why:** inferred: detect replaced archives
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing
- **Modern way:** Keep the file open and check on a timer or file event
- **Must stay the same:** A changed archive is still refused
- **How to prove it:** gwsplit.mjs timing
- **Gain:** not known: PERF-STREAM wrote gwsplit.mjs, no saved result was found
- **Effort:** S
- **Risk:** Reading a replaced file
- **Owner or related work:** FILES-28, FORK-HOST
- **Where:** native-app.js:143-163, 660-672
- **Recommendation:** modernise after timing

### <a name="load-75"></a>LOAD-75: Fixed catalogue of 4,096 files searched line by line

**Still makes sense: partly** · Port

- **What it does:** Every open compares names one after another.
- **Why:** inferred: few archives expected
- **Does the reason still hold:** partly: archives open once, loose files are checked per lookup
- **If it changed, a player would notice:** Nothing
- **Modern way:** Sorted table or hash
- **Must stay the same:** Same matches
- **How to prove it:** Lookup count
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** FILES-24
- **Where:** platform linux/OsFile.cpp:65-70
- **Recommendation:** modernise

### <a name="load-76"></a>LOAD-76: Writable folder rescanned after any change

**Still makes sense: partly** · Port

- **What it does:** The next lookup lists the folder again under a lock.
- **Why:** counted from code
- **Does the reason still hold:** partly: a 256-entry journal now avoids most rescans
- **If it changed, a player would notice:** Nothing
- **Modern way:** Extend the journal
- **Must stay the same:** Same files visible
- **How to prove it:** Rescan count
- **Gain:** not known
- **Effort:** S
- **Risk:** low
- **Owner or related work:** FILES-16, FILES-17
- **Where:** platform linux/OsFile.cpp:82-232; FILES-17
- **Recommendation:** keep until measured

### <a name="load-77"></a>LOAD-77: Saved files go to browser storage

**Still makes sense: yes** · Port

- **What it does:** Files live in memory and are written to browser storage in batches after closing.
- **Why:** inferred: no direct disk access
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Lost settings if it fails
- **Modern way:** Fix the listed bugs only
- **Must stay the same:** No lost settings
- **How to prove it:** Reload tests
- **Effort:** M
- **Risk:** Data loss
- **Owner or related work:** FILES-10 to 15, 29; R2-FILES-01 to 07
- **Where:** platform userfs library (library\_swg\_userfs\*.js:363-495)
- **Recommendation:** keep

### <a name="load-78"></a>LOAD-78: Retries for about nine seconds, then a fatal error

**Still makes sense: partly** · Port

- **What it does:** A failed read is retried, then ends the client.
- **Why:** inferred: native also stops on a disk error
- **Does the reason still hold:** partly: a gateway restart is not a broken disk
- **If it changed, a player would notice:** A pause instead of a crash
- **Modern way:** Wait and show a message until the gateway returns
- **Must stay the same:** No corrupted reads
- **How to prove it:** Restart the gateway during play
- **Gain:** none in speed
- **Effort:** M
- **Risk:** Hanging instead of failing
- **Owner or related work:** FILES-03, R2-FILES-08
- **Where:** platform linux/OsFile.cpp:285-338
- **Recommendation:** modernise

### <a name="load-108"></a>LOAD-108: Start-up steps run one after another

**Still makes sense: partly** · Port

- **What it does:** Settings, archive list, program, config files, profile and archive table are each awaited in turn.
- **Why:** inferred: later steps check that nothing changed since the earlier ones
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Slightly shorter start
- **Modern way:** Start the program download and the archive list together
- **Must stay the same:** Every check still runs
- **How to prove it:** The page already records each step time
- **Gain:** not known; read the recorded step times
- **Effort:** S
- **Risk:** A check skipped by mistake
- **Owner or related work:** FORK-HOST
- **Where:** fork public/native/boot.mjs:804-965
- **Recommendation:** modernise if the recorded times show a gain

### <a name="load-109"></a>LOAD-109: Reserved memory is filled at once

**Still makes sense: partly** · Port

- **What it does:** Native reserves address space for free; the browser takes and clears the whole block.
- **Why:** counted in W32-14
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing
- **Modern way:** Commit in steps
- **Must stay the same:** Same memory limits
- **How to prove it:** Heap size after start
- **Gain:** not known
- **Effort:** M
- **Risk:** Allocator assumptions
- **Owner or related work:** W32-14, BH-14
- **Where:** platform Win32 memory layer; W32-14
- **Recommendation:** modernise with W32-14

### <a name="load-110"></a>LOAD-110: Saved files stored in 16 KiB pieces with retries

**Still makes sense: yes** · Port

- **What it does:** Larger files save only changed pieces; a failed save is tried again with waits of up to 30 seconds.
- **Why:** stated in comments (FILES-14, FILES-12)
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Lost settings if it fails
- **Must stay the same:** No lost settings
- **How to prove it:** Existing tests
- **Effort:** S
- **Risk:** Data loss
- **Owner or related work:** FILES-12, FILES-14, R2-FILES-03
- **Where:** platform/wasm/userfs/library\_swg\_userfs.js:394-399, 408-495
- **Recommendation:** keep

## Meshes, skeletons and animations

### <a name="load-79"></a>LOAD-79: Mesh parts, skeletons and animations dropped when unused

**Still makes sense: partly** · Limit

- **What it does:** Each list shares one copy by name and removes it as soon as nothing uses it.
- **Why:** inferred: memory
- **Does the reason still hold:** no natively, partly in the browser
- **If it changed, a player would notice:** Fewer hitches near crowds
- **Modern way:** Keep recent ones in the same byte budget as textures
- **Must stay the same:** Same characters
- **How to prove it:** Reload count while people come and go
- **Gain:** not known
- **Effort:** M
- **Risk:** Memory growth
- **Where:** client/library/clientSkeletalAnimation/src/shared/appearance/MeshGeneratorTemplateList.cpp:328-358; SkeletonTemplateList.cpp; animation/SkeletalAnimationTemplateList.cpp:251-277
- **Recommendation:** modernise after counting reloads

### <a name="load-80"></a>LOAD-80: Animations open on the game thread

**Still makes sense: partly** · Limit

- **What it does:** An animation is read the first time it is needed and does not use the background loader.
- **Why:** inferred: the startup cache is meant to cover this; it holds 7,274 animation files of 8,587 in the archives (counted)
- **Does the reason still hold:** partly: cached files are already in memory but still packed, so they are unpacked at first use
- **If it changed, a player would notice:** Fewer first-use hitches
- **Modern way:** Unpack the cached animations in the background
- **Must stay the same:** An animation never starts late
- **How to prove it:** Count animation opens and time during a fight
- **Gain:** not known; all animations total 131 MiB unpacked
- **Effort:** S
- **Risk:** Late animation if done wrongly
- **Owner or related work:** GAP in PERF-STREAM (small)
- **Where:** SkeletalAnimationTemplateList.cpp:148-180
- **Recommendation:** modernise if a trace shows it

### <a name="load-81"></a>LOAD-81: Mesh list lock held while reading a file

**Still makes sense: no** · Limit

- **What it does:** A direct load reads and builds under the list lock and uses one shared file object.
- **Why:** inferred: simplest safe rule with one core
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Fewer hitches
- **Modern way:** Same fix as the texture list
- **Must stay the same:** Each mesh loads once
- **How to prove it:** Thread test
- **Gain:** not known
- **Effort:** M
- **Risk:** Two threads loading one mesh
- **Where:** MeshGeneratorTemplateList.cpp:385-520
- **Recommendation:** modernise with the texture list

### <a name="load-82"></a>LOAD-82: Extra idle actions skipped for characters not seen lately

**Still makes sense: yes** · Experience

- **What it does:** Random actions are not started if the character was not drawn in the last 30 frames.
- **Why:** stated: skip when not rendered recently. 30 \* 1 suggests one second at 30 fps (inferred)
- **Does the reason still hold:** partly: 30 frames is half a second at 60 fps
- **If it changed, a player would notice:** Almost nothing
- **Modern way:** Count one second instead of 30 frames
- **Must stay the same:** Visible characters act the same
- **How to prove it:** Compare action starts at 30 and 60 fps
- **Effort:** S
- **Risk:** low
- **Where:** ConfigClientSkeletalAnimation.cpp:136; ActionGeneratorSkeletalAnimation.cpp:77-92
- **Recommendation:** keep

### <a name="load-83"></a>LOAD-83: Safety limits of 15 channels and 15 references

**Still makes sense: yes** · Limit

- **What it does:** An animation channel number outside 0-14 stops the client; reference counts above 15 are treated as invalid.
- **Why:** inferred: catches bad data early
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Nothing
- **Must stay the same:** Data checks
- **Effort:** S
- **Risk:** low
- **Where:** ConfigClientSkeletalAnimation.cpp:138-139; TrackAnimationController.cpp:1194-1206; SkeletalAnimation.cpp:63-64
- **Recommendation:** keep

### <a name="load-84"></a>LOAD-84: Lowest detail of a character is never unloaded

**Still makes sense: yes** · Experience

- **What it does:** Unused detail levels are freed except the last one, and not while parts are still loading.
- **Why:** stated: otherwise it would be thrown out and rebuilt every frame, or thrash
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Characters could flicker
- **Must stay the same:** Characters never vanish
- **Effort:** S
- **Risk:** low
- **Where:** SkeletalAppearance2.cpp:4363-4400
- **Recommendation:** keep

## Structured data files (Iff)

### <a name="load-85"></a>LOAD-85: Whole file in memory, read in place

**Still makes sense: yes** · Limit

- **What it does:** A file is read completely, then parsed from that one buffer.
- **Why:** inferred: one read is cheaper than many small ones
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Nothing
- **Modern way:** Take over the unpacked buffer without copying (see [LOAD-13](#load-13))
- **Must stay the same:** Same data
- **How to prove it:** Byte compare
- **Gain:** none by itself
- **Effort:** S
- **Risk:** low
- **Where:** shared/library/sharedFile/src/shared/Iff.cpp:375-392
- **Recommendation:** keep

### <a name="load-86"></a>LOAD-86: Nesting limit of 64 and doubling when writing

**Still makes sense: yes** · Limit

- **What it does:** Reading stops with an error beyond 64 levels; writing doubles the buffer when full.
- **Why:** inferred: simple fixed stack
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Nothing
- **Must stay the same:** Format
- **Effort:** S
- **Risk:** low
- **Where:** shared/library/sharedFile/src/shared/Iff.h:46; Iff.cpp:575-615, 1109-1111
- **Recommendation:** keep

## Buildings and interiors

### <a name="load-87"></a>LOAD-87: A whole building loads before it is shown

**Still makes sense: yes** · Experience

- **What it does:** Preloading a building fetches every room, its floor, doors and the furniture in its layout file, and keeps them.
- **Why:** inferred: no waiting at doors
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Rooms could appear empty for a moment
- **Modern way:** Read and unpack these files in the background; create them as now
- **Must stay the same:** Nothing loads late when walking through a door
- **How to prove it:** Frame times on entering a large building
- **Gain:** not known
- **Effort:** M
- **Risk:** Empty room on entry
- **Where:** PortalPropertyTemplate.cpp:235-248, 502-521; ClientBuildingObjectTemplate.cpp:50-82, 143-160
- **Recommendation:** keep the behaviour; modernise the reading

### <a name="load-88"></a>LOAD-88: Room contents kept until memory runs low

**Still makes sense: yes** · Limit

- **What it does:** They are released only by the emergency clean-up or when the building template goes.
- **Why:** inferred: revisits stay fast; clean-up covers small PCs
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Slower re-entry if dropped
- **Must stay the same:** Fast re-entry
- **Effort:** S
- **Risk:** Browser memory
- **Where:** ClientBuildingObjectTemplate.cpp:153-162; Game.cpp:477-504
- **Recommendation:** keep

## Interface settings, chat and character files

### <a name="load-91"></a>LOAD-91: Window settings saved 10 seconds after a change

**Still makes sense: yes** · Experience

- **What it does:** Window places and sizes are kept per character and saved automatically, on several pages and at exit.
- **Why:** counted; inferred: a crash loses little
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Windows would move back
- **Must stay the same:** File format, per-character files
- **How to prove it:** Round trip
- **Effort:** S
- **Risk:** low
- **Owner or related work:** FILES-07, FILES-08
- **Where:** CuiSettings.cpp:586-711, 882-895; ConfigClientUserInterface.cpp:243
- **Recommendation:** keep

### <a name="load-92"></a>LOAD-92: Old chat tab settings are discarded

**Still makes sense: yes** · Experience

- **What it does:** Files older than version 6 lose their chat window settings; a new default version resets all window settings.
- **Why:** stated: channel numbers had been changed, which made saved choices wrong
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Wrong chat channels if removed
- **Must stay the same:** Same handling of old files
- **How to prove it:** Load an old file
- **Effort:** S
- **Risk:** low
- **Where:** CuiSettings.cpp:367-412, 665-671
- **Recommendation:** keep

### <a name="load-93"></a>LOAD-93: Chat history is a copy of the settings code

**Still makes sense: partly** · Limit

- **What it does:** A tab shows up to 1,000 lines and saves up to 500, in a separate file with the same 10-second autosave.
- **Why:** stated: "I just don't feel like rewriting our two incompatible and inflexible save systems". Line limits: reason unknown
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** Nothing
- **Modern way:** Share one implementation; limits stay
- **Must stay the same:** Lines kept and file format
- **How to prove it:** Round trip
- **Effort:** M
- **Risk:** Lost history
- **Owner or related work:** FILES-14
- **Where:** CuiChatHistory.cpp:40-43, 807-825; ConfigClientGame.cpp:1180-1181; SwgCuiChatWindow\_Tab.cpp:249, 575-581
- **Recommendation:** keep; tidy only with other work

### <a name="load-94"></a>LOAD-94: Cached look of each character for the selection screen

**Still makes sense: yes** · Experience

- **What it does:** The client stores how a character looked and saves again after login and when its contents change.
- **Why:** inferred: the selection screen can show the character before the server sends it
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Characters missing or outdated on the selection screen
- **Must stay the same:** Same character shown
- **How to prove it:** Compare selection screen
- **Effort:** S
- **Risk:** low
- **Where:** CuiCachedAvatarManager.cpp:91-119, 159-276, 840-873
- **Recommendation:** keep

### <a name="load-95"></a>LOAD-95: Cached looks are never deleted

**Still makes sense: partly** · Port

- **What it does:** Deleting the file was left undone.
- **Why:** stated: "@todo delete the file when we have an Os wrapper for it"
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Nothing
- **Modern way:** Delete the file with the character
- **Must stay the same:** Other characters untouched
- **How to prove it:** Delete a test character
- **Gain:** a few small files
- **Effort:** S
- **Risk:** Deleting the wrong file
- **Where:** CuiCachedAvatarManager.cpp:280-287
- **Recommendation:** modernise as clean-up

## Threads

### <a name="load-96"></a>LOAD-96: Thread priorities

**Still makes sense: partly** · Port

- **What it does:** File reading runs at high priority, the clock at critical, loading and terrain at normal.
- **Why:** inferred: short, urgent work goes first when cores are few
- **Does the reason still hold:** native: partly; browser: priorities do nothing (W32-03)
- **If it changed, a player would notice:** Nothing
- **Modern way:** Limit work per frame instead of relying on priority
- **Must stay the same:** No audio gaps
- **How to prove it:** Frame and audio traces under load
- **Gain:** not known
- **Effort:** M
- **Risk:** low
- **Owner or related work:** W32-03
- **Where:** FileStreamerThread.cpp:59; Clock.cpp:147; AsynchronousLoader.cpp:213-218; ClientProceduralTerrainAppearance.cpp:655
- **Recommendation:** keep natively; budget work in the browser

### <a name="load-97"></a>LOAD-97: Browser threads: pool of 8, 1 MiB stacks

**Still makes sense: yes** · Port

- **What it does:** Eight workers are prepared at start, more are made when needed; native uses the system default stack.
- **Why:** inferred: a browser worker starts slowly, so some wait ready
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Nothing
- **Modern way:** none unless a trace shows late workers
- **Must stay the same:** All threads start
- **How to prove it:** Count threads per session
- **Gain:** not known
- **Effort:** S
- **Risk:** Stack overflow if reduced
- **Where:** app/build-app.sh:78-81; Thread.cpp:74-77
- **Recommendation:** keep

## Data tables and texts

### <a name="load-98"></a>LOAD-98: Data tables stay loaded

**Still makes sense: yes** · Limit

- **What it does:** A table is read once and kept until closed. The last one used is remembered to skip the search.
- **Why:** inferred: tables are small and used often. Counted: all 7,230 tables total 25.3 MiB unpacked
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Nothing
- **Must stay the same:** Same values
- **Effort:** S
- **Risk:** low
- **Where:** shared/library/sharedUtility/src/shared/DataTableManager.cpp:67-150
- **Recommendation:** keep

### <a name="load-99"></a>LOAD-99: Text tables stay loaded

**Still makes sense: yes** · Limit

- **What it does:** Texts load at first use. A purge after 20 unused seconds exists, but its only call is commented out.
- **Why:** counted: all text files total 66.2 MiB. Why the purge was switched off: reason unknown
- **Does the reason still hold:** yes: keeping them is the better choice today
- **If it changed, a player would notice:** Nothing
- **Must stay the same:** Same texts
- **Effort:** S
- **Risk:** low
- **Where:** external/ours/library/localization/src/shared/LocalizationManager.cpp:256-335; Game.cpp:498
- **Recommendation:** keep

### <a name="load-100"></a>LOAD-100: English text when a translation is missing

**Still makes sense: yes** · Experience

- **What it does:** A missing table is looked up in English.
- **Why:** stated in comments
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Blank labels
- **Must stay the same:** Same fallback
- **Effort:** S
- **Risk:** low
- **Where:** LocalizationManager.cpp:258-304
- **Recommendation:** keep

## Moving geometry buffers

### <a name="load-101"></a>LOAD-101: Vertex buffer size by video memory

**Still makes sense: partly** · Limit

- **What it does:** 256 KB, 512 KB or 1 MB for cards up to 16, 32 or 64 MB; otherwise 16 MB by default. HD sets 32 MB.
- **Why:** counted; inferred: early cards had little memory
- **Does the reason still hold:** no for the small steps, yes for the HD size
- **If it changed, a player would notice:** Nothing
- **Modern way:** Remove the small steps
- **Must stay the same:** Nothing dropped
- **How to prove it:** Count buffer restarts per frame
- **Gain:** none now
- **Effort:** S
- **Risk:** low
- **Owner or related work:** GFX-030
- **Where:** Direct3d9\_DynamicVertexBufferData.cpp:42-73; nextgen.cfg:12
- **Recommendation:** modernise as clean-up

### <a name="load-102"></a>LOAD-102: Moving index buffer of 64 KB

**Still makes sense: partly** · Limit

- **What it does:** All index data that changes each frame shares 32,768 entries of 16 bits; when full it starts over.
- **Why:** counted; inferred: small video memory. HD does not change it
- **Does the reason still hold:** no
- **If it changed, a player would notice:** Nothing
- **Modern way:** Raise it to match the vertex buffer
- **Must stay the same:** Same picture
- **How to prove it:** Count restarts per frame natively
- **Gain:** not known; the browser graphics code is separate and was not checked
- **Effort:** S
- **Risk:** low
- **Owner or related work:** GFX-RENDER
- **Where:** Direct3d9\_DynamicIndexBufferData.cpp:35, 114, 169; ConfigDirect3d9.cpp:80
- **Recommendation:** modernise after counting

## Music and sound loading

### <a name="load-105"></a>LOAD-105: Every variant of a sound loads together

**Still makes sense: partly** · Limit

- **What it does:** When a sound definition loads, all its small samples are read on the calling thread.
- **Why:** inferred: a sound must start at once when triggered
- **Does the reason still hold:** partly
- **If it changed, a player would notice:** A late or missing first sound if done wrongly
- **Modern way:** Read and unpack in the background when an area loads
- **Must stay the same:** Sound starts at the same moment
- **How to prove it:** Audio capture and miss timing
- **Gain:** not known
- **Effort:** M
- **Risk:** Late sound
- **Owner or related work:** GAP in PERF-STREAM; AUDIO
- **Where:** SoundTemplate.cpp:122-139; Audio.cpp:1717-1765
- **Recommendation:** ask the AUDIO lane

### <a name="load-106"></a>LOAD-106: All player music prepared at start

**Still makes sense: yes** · Limit

- **What it does:** Release builds preload the sounds for every instrument and dance performance.
- **Why:** inferred: bands must start in time
- **Does the reason still hold:** yes
- **If it changed, a player would notice:** Bands out of step
- **Modern way:** Load it in the background after login
- **Must stay the same:** Music starts in time
- **How to prove it:** Startup time with and without; band test
- **Gain:** not known
- **Effort:** S
- **Risk:** Late music
- **Owner or related work:** AUDIO
- **Where:** PlayerMusicManager.cpp:470-496; ConfigClientGame.cpp:1144-1148
- **Recommendation:** keep

### <a name="load-107"></a>LOAD-107: Longer sound buffer while loading

**Still makes sense: yes** · Experience

- **What it does:** The mixer prepares 64 pieces ahead during loading so music does not break up.
- **Why:** inferred from its use during loading
- **Does the reason still hold:** native: yes; browser: replaced by its own service call (AV-21)
- **If it changed, a player would notice:** Music would stutter during loading
- **Must stay the same:** Music without gaps
- **How to prove it:** Listen to a loading screen
- **Effort:** S
- **Risk:** low
- **Owner or related work:** AV-21
- **Where:** Audio.cpp:5458-5477; GroundScene.cpp:1360
- **Recommendation:** keep

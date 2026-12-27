# Inside the port

[Project home](../../README.md) · [Documentation](../README.md) · [Native vs. web](desktop-and-web.md) · [Measure a session](measurements.md)

**Turn around in a crowded starport.** The mouse moves a few millimetres. The camera swings past a wall. A group of buildings enters view. Some models are already in memory. Others are still in an archive on your drive. At 60 FPS the client has about **16.67 ms** until the next frame.

![Concept illustration of a wireframe passage opening onto a sunlit starport market](../assets/starport.webp)

*Starport concept art. A single turn through this arch brings the stalls, visitors and buildings into view.*

## Follow the work

What has to happen before you see the market? Follow steps 1–4. When a block is missing from memory, the worker also needs a round trip to the game folder.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/frame-path-compact.svg">
  <img src="../assets/frame-path.svg" alt="Pointer events reach the C++ worker. WebGL draws into the canvas. Only a cache miss makes a round trip to the local gateway.">
</picture>

| Topic | What the port does |
| --- | --- |
| [Run the engine](runtime.md) | Compile the game to Memory64. Run its main loop on a worker so the page can keep handling events. |
| [Move the camera](input-and-camera.md) | Translate the pointer into the game’s coordinates. Accumulate fractional wheel travel and preserve input order. |
| [Choose the detail](world-streaming.md) | Reuse loaded objects, choose the terrain level and put nearby model requests first. |
| [Read the missing bytes](asset-streaming.md) | Look up archive blocks locally. A cache hit skips the gateway trip. A miss requests a range. |
| [Draw the scene](rendering.md) | Translate shaders, reuse graphics state and send geometry to WebGL 2. |
| [Show the frame](frame-pacing.md) | Present the canvas, budget the remaining time and handle a hidden tab. |
| [Hear and connect](network-and-audio.md) | Relay packets and feed the audio device on their own schedules. |

## Three decisions you can measure

### Keep the camera’s feel at a higher refresh rate

Imagine the camera closes 20% of the remaining gap in one step at 60 Hz. Doing that twice at 120 Hz would close 36%. Classic can split the step so that two shorter frames cover the same 20%. [Follow the interpolation and collision checks](input-and-camera.md#ease-the-chase-camera).

### Change the queue when a crowd enters view

A short list can be cheap to scan for four requests. The same strategy becomes expensive when thousands arrive together. The queue test compares the work of ordering the requests while checking that the same models win.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/detail-queue-compact.svg">
  <img src="../assets/detail-queue.svg" alt="The current queue takes a little longer at four requests and falls from 23.48 to 0.39 ms at 4,096 requests">
</picture>

In the [Memory64 queue replay](world-streaming.md#measure-a-queue-burst), four requests took **0.046 → 0.065 µs**, a small regression. At 4,096 requests the same operation took **23.48 → 0.39 ms**. That measures a deliberately large burst of queue operations in isolation. It cannot predict a player’s FPS.

### Leave the image on the GPU

One 3840 × 2160 image with four bytes per pixel occupies **31.64 MiB**. Read it back 60 times per second and one transfer alone accounts for **1.85 GiB/s**. The [direct presentation path](frame-pacing.md#direct-presentation) avoids that full image readback. The [copy path](frame-pacing.md#copy-presentation) remains available when needed.

## Find a pause

| What you notice | Inspect first |
| --- | --- |
| Selecting a folder takes a long time | [Folder checks and archive setup](asset-streaming.md#compare-startup-costs) |
| The game pauses on entering a town | [World creation](world-streaming.md#moving-through-the-world) and [loader callbacks](world-streaming.md#finishing-background-work) |
| A click lands beside its button | [Canvas size and pointer coordinates](input-and-camera.md#match-the-pointer-to-the-display) |
| The first view of a material stalls | [Shader compilation and reuse](rendering.md#translate-and-reuse-shaders) |
| The average FPS looks fine but motion catches | [Frame intervals and slow frames](measurements.md) |
| Sound starts late or a reply lags | [Packet timing](network-and-audio.md#find-the-source-of-a-delay) and [audio buffering](network-and-audio.md#separate-block-size-from-playback-time) |

**Next** · [From desktop C++ to a browser tab →](runtime.md)

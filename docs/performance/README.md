<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/starport.webp" width="100%" alt="A passage drawn in fine blue lines opens onto a crowded, sunlit starport.">
</div>

[Field guide](../README.md)  /  Eight chapters

# Inside the port

**A frame at 60 FPS has a 16.67 ms budget.** Turn toward a crowded starport and the client must draw what’s ready while requesting missing models from disk.

## From input to display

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

At 120 Hz, two full 20% zoom steps close 36% of the gap. Classic splits the step to preserve the 60 Hz response. [Follow the interpolation and collision checks](input-and-camera.md#ease-the-chase-camera).

### Change the queue when a crowd enters view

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

---

[← Support](../PARITY.md)  ·  [Contents](../README.md)  ·  [Native and web →](desktop-and-web.md)

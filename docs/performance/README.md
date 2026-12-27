<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/starport-door.webp" width="100%" alt="A sign marks the entrance to the Mos Eisley starport on Tatooine.">
</div>

[Field guide](../README.md)  /  Eight chapters

# Inside the port

Turn toward a busy starport. You may see a simpler model of the building while Classic loads the detailed one.

At **60 frames per second**, the next picture is due in **16.67 ms**. In that time the game has to process your mouse movement, choose what to draw and hand the result to the browser.

## From input to display

<picture>
  <source media="(max-width: 650px)" srcset="../assets/frame-path-compact.svg">
  <img src="../assets/frame-path.svg" alt="Pointer events reach the C++ worker. WebGL draws into the canvas. Only a cache miss makes a round trip to the local gateway.">
</picture>

[Compare the desktop client and the browser](desktop-and-web.md), or follow a frame through the eight chapters.

| Chapter | What happens during play |
| --- | --- |
| [Run the engine](runtime.md) | The C++ game runs as Memory64 WebAssembly on a worker, leaving the page free to handle input. |
| [Move the camera](input-and-camera.md) | Classic maps pointer coordinates, accumulates fractional wheel motion and keeps events in order. |
| [Choose the detail](world-streaming.md) | Classic reuses nearby objects, selects terrain detail and puts the nearest model requests first. |
| [Read the missing bytes](asset-streaming.md) | The client checks its cache before asking the local gateway for a range of archive bytes. |
| [Draw the scene](rendering.md) | The renderer translates shaders, reuses graphics state and sends geometry to WebGL 2. |
| [Show the frame](frame-pacing.md) | The worker presents the image and adjusts its timing when the tab is hidden. |
| [Sound and networking](network-and-audio.md) | The gateway relays packets while the audio device plays buffered samples. |
| [Read the numbers](measurements.md) | A walk on Tatooine averaged 58.8 FPS. One interval between frames still lasted 51 ms. |

## Three decisions you can measure

### Keep the camera’s feel at a higher refresh rate

At 20% zoom speed, the chase camera closes a fifth of the gap to its target in one 60 Hz frame. At 120 Hz, two full steps would close **36%** in the same time. Classic takes two smaller steps that together close 20% of the original gap.

[Follow the zoom calculation and collision checks](input-and-camera.md#ease-the-chase-camera)

### Change the queue when a crowd enters view

<picture>
  <source media="(max-width: 650px)" srcset="../assets/detail-queue-compact.svg">
  <img src="../assets/detail-queue.svg" alt="The current queue takes a little longer at four requests and falls from 23.48 to 0.39 ms at 4,096 requests">
</picture>

Classic scans short lists. When another request arrives with 64 pending, an index helps find duplicates and a heap keeps the nearest request at the front.

In the [Memory64 queue replay](world-streaming.md#measure-a-queue-burst), the median time for four requests rose slightly, from **0.046 to 0.065 µs**. For a stress test of 4,096 requests, it fell from **23.48 to 0.39 ms**. That measures queue work alone. It cannot predict a player’s frame rate.

### Leave the image on the GPU

At 3840 × 2160, four bytes per pixel add up to **31.64 MiB**. Reading back 60 such frames per second moves **1.85 GiB/s** before the page does any further copying.

With [direct presentation](frame-pacing.md#direct-presentation), the browser displays the worker’s canvas in place. The [copy path](frame-pacing.md#copy-presentation) reads the pixels back when direct presentation is unavailable.

## Find a pause

| What you notice | Inspect first |
| --- | --- |
| Selecting a folder takes a long time | [Folder checks and archive setup](asset-streaming.md#compare-startup-costs) |
| The game pauses on entering a town | [World creation](world-streaming.md#moving-through-the-world) and [loader callbacks](world-streaming.md#finishing-background-work) |
| A click lands beside its button | [Canvas size and pointer coordinates](input-and-camera.md#match-the-pointer-to-the-display) |
| The picture stalls when a surface first appears | [Shader compilation and reuse](rendering.md#translate-and-reuse-shaders) |
| Motion stutters despite a high average frame rate | [Frame intervals and slow frames](measurements.md) |
| Sound starts late or a reply lags | [Packet timing](network-and-audio.md#find-the-source-of-a-delay) and [audio buffering](network-and-audio.md#separate-block-size-from-playback-time) |

---

[← Support](../PARITY.md)  ·  [Contents](../README.md)  ·  [Native and web →](desktop-and-web.md)

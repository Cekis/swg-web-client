# Inside the port

At 60 FPS, the client has about 16.67 ms to process input, update the world and draw each frame. Reading a file or compiling a shader can take longer than that. The Web Client moves some of this work to other threads and spreads the rest across frames.

[Compare the Windows and browser clients](desktop-and-web.md) or [look up changes by subsystem](changes.md).

## From input to display

| Chapter | What to look for |
| --- | --- |
| [Runtime](runtime.md) | The page handles browser events while a worker runs the C++ game loop. |
| [Input and camera](input-and-camera.md) | The client maps pointer positions to game pixels and keeps clicks and keystrokes in order. |
| [World streaming](world-streaming.md) | A building can appear at a lower level of detail while the client loads the model it needs. |
| [Archive reads](asset-streaming.md) | A cache miss sends a request for a range of bytes to the local gateway. |
| [Rendering](rendering.md) | WebGL 2 draws the scene with translated shaders and reuses graphics state between draws. |
| [Frame pacing](frame-pacing.md) | The time spent presenting the image counts toward the frame limit. |
| [Network and audio](network-and-audio.md) | Packet delivery, game updates and audio playback run on separate schedules. |
| [Measurements](measurements.md) | A 51 ms interval in the Tatooine recording shows why an average of 58.8 FPS can still feel uneven. |

## Three decisions you can measure

### Camera speed at higher frame rates

At a zoom speed of 20%, the camera closes one fifth of the remaining distance to its target in a single 60 Hz update. At 120 Hz it gets two updates in the same time. Moving 20% per update would close 36% of the gap. The camera [adjusts each step for elapsed time](input-and-camera.md#ease-the-chase-camera), so the two updates still cover 20%.

### Model request order

The client searches a short list directly. When a new request arrives with 64 already waiting, it builds an index to detect duplicates and a heap to select the nearest model.

In the [Memory64 replay](world-streaming.md#measure-a-queue-burst), the new queue took slightly longer to process four requests. The median rose from **0.046 to 0.065 µs**. At 4,096 requests, the median fell from **23.48 to 0.39 ms**. The replay measured the time to fill and drain the queue. It excluded file reads, model creation and drawing.

### The cost of copying a 4K frame

A 3840 × 2160 image at four bytes per pixel occupies **31.64 MiB**. Reading back 60 frames per second transfers **1.85 GiB/s** before any additional copies on the page.

[Direct presentation](frame-pacing.md#direct-presentation) lets the browser display the worker’s canvas in place. If that path is unavailable, the [copy path](frame-pacing.md#copy-presentation) reads the pixels back.

## Diagnosing a delay

| What you notice | Inspect first |
| --- | --- |
| Selecting a folder takes a long time | [Folder checks and archive setup](asset-streaming.md#compare-startup-costs) |
| The game pauses on entering a town | [World creation](world-streaming.md#moving-through-the-world) and [loader callbacks](world-streaming.md#finishing-background-work) |
| A click lands beside its button | [Canvas size and pointer coordinates](input-and-camera.md#match-the-pointer-to-the-display) |
| The picture stalls when a surface first appears | [Shader compilation and reuse](rendering.md#translate-and-reuse-shaders) |
| Motion stutters despite a high average frame rate | [Frame intervals and slow frames](measurements.md) |
| Sound starts late or a reply lags | [Packet timing](network-and-audio.md#find-the-source-of-a-delay) and [audio buffering](network-and-audio.md#separate-block-size-from-playback-time) |

---

[← Support](../PARITY.md) · [Contents](../README.md) · [Native and web →](desktop-and-web.md)

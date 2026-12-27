<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/bestine.webp" width="100%" alt="The rooftops of Bestine, with a sunlit arch and the hills beyond.">
</div>

[Inside the port](README.md)  /  **08** of 08

# Reading the performance numbers

At 60 Hz, a frame every **16.67 ms** fills each refresh. A **33.33 ms** gap spans two refresh intervals, even if the average stays close to 60 FPS.

## A real session at 4K

<picture>
  <source media="(max-width: 650px)" srcset="../assets/frame-intervals-compact.svg">
  <img src="../assets/frame-intervals.svg" alt="In eight seconds on Tatooine, 470 engine frames had a median interval of 16.7 ms. Two intervals exceeded 33.4 ms.">
</picture>

**Two of 470 frames took more than 33.4 ms.** During this eight-second walk, the median interval was 16.7 ms. About one in twenty took longer than 23.1 ms.

Each dot measures the time between two calls to present a frame in the engine. The lines at 16.67 and 33.33 ms give a 60 Hz reference. The monitor’s actual scanout and input latency require different measurements.

### How long did the slowest frames take?

All three samples had a median of **16.7 ms**. Holding <kbd>W</kbd>, the longest interval reached **51 ms**, just over three refresh intervals at 60 Hz. The routes differed, so the input alone cannot explain the difference.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/frame-percentiles-compact.svg">
  <img src="../assets/frame-percentiles.svg" alt="All three windows had a 16.7 ms median. The p95, p99 and maximum intervals in ms were 18.7, 21.7 and 27 idle, 18.8, 25 and 30.4 holding D, and 23.1, 27.8 and 51 holding W. The routes differed.">
</picture>

<details>
<summary><strong>Read the three samples as a table</strong></summary>

| Input | Frames | Mean FPS | Median | p95 | p99 | Over 33.4 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Idle · 25 s | 1,493 | 59.7 | 16.7 ms | 18.7 ms | 21.7 ms | 0 |
| Hold <kbd>D</kbd> · 8 s | 477 | 59.6 | 16.7 ms | 18.8 ms | 25.0 ms | 0 |
| Hold <kbd>W</kbd> · 8 s | 470 | 58.8 | 16.7 ms | 23.1 ms | 27.8 ms | 2 |

</details>

<details>
<summary><strong>Test conditions and limits</strong></summary>

- Classic [`d448a82c`](https://github.com/Cekis/swg-web-client/commit/d448a82cc0a887f9769c5d3d1b74a48e179bbb53), Linux, Chromium 159.0.8154.112 running headless, GeForce RTX 4080, shared Memory64, a 3840 × 2160 canvas at device scale 1 and a 60 FPS game limit.
- A local test character on Tatooine, in a live session. Each row is one timed window. The engine supplied the frame intervals. FPS divides completed frames by wall time. The percentile columns use the sorted interval at zero-based index `floor(p × count)`.
- The build supplied speed and frame counters but no camera pose. The route check failed. The rows identify held inputs only. Obstacles, direction and distance varied. These samples cannot establish a matched-scene speedup, a sustained minimum FPS or performance on another machine.

</details>

## Where did the time go?

| Question | Use this measurement | Common trap |
| --- | --- | --- |
| Is the engine keeping up? | [Engine intervals](frame-pacing.md#interpret-the-counters) | Page animation callbacks can keep firing while the game stalls. |
| Is startup doing redundant work? | [Folder selection and catalog timings](asset-streaming.md#compare-startup-costs) | Checking a folder ends before signing in or loading the world. |
| Does a busy view fill the model queue? | [Queue replay](world-streaming.md#measure-a-queue-burst) | Queue timing leaves out disk access, model creation and drawing. |
| Is presentation expensive? | [Direct and copy modes](frame-pacing.md#presentation-paths) | Time inside present can include waiting for the browser. |

## Make a comparable recording

1. Start [Classic](../../README.md#build-classic) and choose the same patched installation for both sessions. Keep the build, character, location, time of day, view, graphics options and browser size fixed. Change one variable.
2. Open `/native/?perf=1` on the local gateway and sign in. Verify the source is `engine`. If the source reads `page`, record it separately.
3. Finish loading. Repeat a fixed idle, turn and movement sequence. Record resolution, cap, browser version, GPU and whether this was a first visit or a repeat.
4. Log out and [read the recording](frame-pacing.md#measure-a-change). Compare each activity separately. Watch the slow end of the distribution and count long frames as well as comparing averages.
5. Repeat the runs in reverse order. Discard a comparison if the scene, route or actual presentation mode changed. Keep account names, private server addresses and raw client files out of reports.

---

[← Network and audio](network-and-audio.md)  ·  [The tour](README.md)  ·  [Design choices →](../design-decisions/README.md)

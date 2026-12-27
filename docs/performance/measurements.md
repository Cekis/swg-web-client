<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="../assets/field-guide-compact.svg">
  <img src="../assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="../assets/bestine.webp" width="100%" alt="The rooftops of Bestine, with a sunlit arch and the hills beyond.">
</div>

[Inside the port](README.md)  /  **08** of 08

# Reading the performance numbers

**How can a walk average 58.8 FPS and still hitch?** At 60 Hz, a new picture is due every 16.67 ms. One interval in this recording lasted 51 ms. The average hides that gap.

[Read the trace](#a-real-session-at-4k) · [Investigate a pause](#where-did-the-time-go) · [Record your own](#make-a-comparable-recording)

## A real session at 4K

<picture>
  <source media="(max-width: 650px)" srcset="../assets/frame-intervals-compact.svg">
  <img src="../assets/frame-intervals.svg" alt="In eight seconds on Tatooine, 470 engine frames had a median interval of 16.7 ms. Two intervals exceeded 33.4 ms.">
</picture>

**Two of 470 intervals exceeded 33.4 ms.** During eight seconds of forward input on Tatooine, the engine recorded a **51 ms** gap near the one-second mark and a **34 ms** gap just after three seconds.

Each dot measures the gap between [successive starts of presentation](../../native/graphics/webgl/draw/PerfBlock.inc#L63-L71) in the engine. The lines at 16.67 and 33.33 ms mark one and two refresh periods at 60 Hz. Measuring when a pixel reached the monitor or how quickly a keypress became visible takes a separate test.

### How long did the slowest frames take?

**All three samples had a 16.7 ms median.** To see where they differ, sort each sample from shortest to longest. In the <kbd>W</kbd> sample, the 95th percentile (p95) was 23.1 ms. Only 23 intervals were longer. Even p99, at 27.8 ms, leaves four longer gaps out of view.

The route check failed. The three inputs may have shown different scenery, so the key alone cannot explain the timing.

<picture>
  <source media="(max-width: 650px)" srcset="../assets/frame-percentiles-compact.svg">
  <img src="../assets/frame-percentiles.svg" alt="All three windows had a 16.7 ms median. The p95, p99 and maximum intervals in ms were 18.7, 21.7 and 27 idle, 18.8, 25 and 30.4 holding D, and 23.1, 27.8 and 51 holding W. The routes differed.">
</picture>

<details>
<summary><strong>Read the three samples as a table</strong></summary>

| Input | Frames | Mean FPS | Median | p95 | p99 | Over 33.4 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Idle · 25 s | 1,493 | 59.7 | 16.7 ms | 18.7 ms | 21.7 ms | 0 |
| Hold <kbd>D</kbd> · 8.01 s | 477 | 59.6 | 16.7 ms | 18.8 ms | 25.0 ms | 0 |
| Hold <kbd>W</kbd> · 8 s | 470 | 58.8 | 16.7 ms | 23.1 ms | 27.8 ms | 2 |

</details>

<details>
<summary><strong>Test conditions and limits</strong></summary>

- Classic [`d448a82c`](https://github.com/Cekis/swg-web-client/commit/d448a82cc0a887f9769c5d3d1b74a48e179bbb53), Linux, Chromium 159.0.8154.112 running headless, GeForce RTX 4080, shared Memory64, a 3840 × 2160 canvas at device scale 1 and a 60 FPS game limit.
- One live session on Tatooine. Each row covers a separate window. FPS divides completed frames by elapsed wall time. For <kbd>W</kbd>, 470 ÷ 8 gives 58.75 FPS before rounding. The chart rounds durations to whole seconds.
- This capture retained individual intervals. For percentile fraction `p`, it used the sorted value at zero-based index `floor(p × count)`. The [ordinary recorder](#read-the-recording) saves summaries for shorter windows.
- The capture had speed and frame counters but no camera pose. It cannot establish a matched-scene speedup or a sustained minimum FPS.

</details>

## Where did the time go?

Locate the pause in the [engine intervals](frame-pacing.md#interpret-the-counters), then check what else happened in that window.

| What you see | What to check next |
| --- | --- |
| A delay before sign-in | [Time folder selection and catalog setup](asset-streaming.md#compare-startup-costs) separately from world loading. |
| A pause on the first turn into town | Repeat the turn. Check [loader callbacks](world-streaming.md#finishing-background-work) and [first use of shaders](rendering.md#reduce-first-use-stalls). The [queue replay](world-streaming.md#measure-a-queue-burst) excludes both. |
| A high `presentMs` near the frame limit | Check the actual [presentation path](frame-pacing.md#presentation-paths). A wait for refresh can raise this timer even when intervals are steady. |
| A frozen picture with steady page callbacks | Check the [display counters](../NATIVE.md#diagnose-a-screen-that-stops-updating). Page callbacks can continue while the engine stalls. |

<details>
<summary><strong>Trace a single slow frame</strong></summary>

When available, [`parts`](../../public/native/perf.mjs#L134-L157) reports average milliseconds per frame for each task on the game thread. `counts` totals events or bytes over the sample.

The [recorder test](../../test/perf-parts.test.js#L34-L46) gives network handling 2 ms on nine frames and 42 ms on the tenth. The average is just **6 ms**. The separate `slow` record shows **42 ms** on the **55 ms** frame. These are synthetic game-thread timings. A server’s round-trip time needs [packet timings](network-and-audio.md#find-the-source-of-a-delay).

[Slow records](../../native/source/engine/shared/library/sharedDebug/src/shared/SwgPerfParts.cpp#L40-L80) use a threshold of `1000 / 30` ms. The recorder’s `over33` count uses 33.4 ms. A 33.36 ms frame can appear in `slow` without incrementing `over33`. If `missed` is positive, some slow frames lack a detailed row.

</details>

## Make a comparable recording

1. [Start Classic](../../README.md#build-classic) and [choose the patched folder](../PLAYING.md#game-files). If you need a server override, select **Use server for play** first.
2. At the same gateway address, open [`/native/?perf=1`](../../public/native/boot.mjs#L1513-L1537). Use the in-game login screen. After loading, open **Frame stats** on the right. Look for **game frames**. **Page frames** measure browser callbacks. Close the panel before timing.
3. Hold the view still, turn toward a landmark, then walk a fixed route. Note the time of each action. Keep the tab visible. Record the build, browser, GPU, render size, display refresh, frame limit and graphics settings.
4. Before leaving the page, choose **Frame stats** → **Download records** to save `swg-frames.jsonl`. Log out before stopping the gateway.
5. Change one variable. Repeat with the same character, lighting, view and route, then reverse the run order. Separate first visits from returns. If the views differ, report the runs separately.

### Read the recording

The [recorder](../../public/native/perf.mjs#L261-L328) writes a `type=s` summary about once a second. The [local gateway](../../lib/native-perf-log.js#L76-L113) saves batches in `runtime/perf/` by default. Use its `perf-*.jsonl` file for detailed `slow` rows. The [page download](../../public/native/perf.mjs#L452-L458) can omit rows already sent to the gateway.

Compare `src=engine`, `vis=visible` samples of the same activity. Match the actual `present` value, `direct` or `readback`, unless you’re [testing that choice](frame-pacing.md#measure-a-change). Exclude loading, resizing and transitions.

<details>
<summary><strong>Find the ten largest peaks in a download</strong></summary>

From the folder containing `swg-frames.jsonl`, run this with Node.js 24 or newer. Each row shows one sample. Use `t`, the elapsed seconds at the end of that sample, to find the action in your notes.

```bash
node --input-type=module - swg-frames.jsonl <<'NODE'
import { readFileSync } from 'node:fs'
const rows = readFileSync(process.argv[2], 'utf8').split(/\r?\n/)
  .filter(Boolean).map(line => JSON.parse(line))
const play = rows.filter(r => r.type === 's' && r.src === 'engine' &&
  r.vis === 'visible' && ['standing', 'walking', 'running'].includes(r.act))
console.table(play.filter(r => r.frames > 0).sort((a, b) => b.max - a.max)
  .slice(0, 10), ['t', 'act', 'present', 'frames', 'med', 'p99', 'max', 'over33'])
console.log('Samples with zero frames', play.filter(r => r.frames === 0).map(r => r.t))
NODE
```

If the table is empty, check the source and visibility labels. Investigate zero-frame samples separately. They have no interval to rank.

</details>

**At 60 intervals, p99 equals the maximum.** The [recorder](../../public/native/perf.mjs#L60-L70) takes rank `ceil(0.99 × count)` starting at one. The [Frame stats panel](../../public/native/perf.mjs#L363-L377) takes the middle of the sample medians and divides the frame count by the number of timer ticks. Delayed ticks can distort that FPS estimate.

Compare peak durations and counts above 33.4 ms over equal time windows. Averaging row percentiles cannot recover a whole-session percentile.

Report the conditions, sample counts and what changed. Omit account names, private addresses and raw game files.

---

[← Network and audio](network-and-audio.md)  ·  [The tour](README.md)  ·  [Design choices →](../design-decisions/README.md)

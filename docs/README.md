<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/theed.webp" width="100%" alt="Two stone figures flank the broad steps to a domed hall in Theed.">
</div>

# Contents

[**Build Classic**](../native/README.md#toolchain)  ·  [Play](PLAYING.md)  ·  [Inside the port](#inside-the-port)  ·  [Developer reference](#reference)

**[Download the HTML field guide](https://github.com/Cekis/swg-web-client/archive/refs/heads/gh-pages.zip)** · Unpack the ZIP and open `index.html` to search and read offline.

## Getting started

**First visit**  [Build the C++ game](../README.md#build-classic), [choose your game folder](PLAYING.md#game-files) and [sign in](PLAYING.md#server-and-sign-in). On later visits, run `npm run classic`.

**Set up your screen**  [Choose 4K](PLAYING.md#set-up-4k) · [Adjust controls](PLAYING.md#controls-and-settings) · [Recover a missing window](PLAYING.md#a-window-is-off-screen)

**Move to another server**  [Switch servers](PLAYING.md#switch-servers) · [Check archive order](NATIVE.md#how-classic-finds-game-files) · [Restore a layout](PLAYING.md#saved-profiles)

<details>
<summary><strong>Something stopped working</strong></summary>

| Where you stopped | Check first |
| --- | --- |
| During the build | [Find the first failed step](../native/README.md#if-the-build-stops) |
| Choosing a folder | [Check files and patches](NATIVE.md#troubleshooting) |
| At sign-in | [Check the address and login port](PLAYING.md#troubleshooting) |
| In the world | [Diagnose a frozen frame](NATIVE.md#diagnose-a-screen-that-stops-updating) |
| Comparing clients | [Capabilities and limits](PARITY.md) · [Legacy JavaScript client](PLAYING.md#legacy-javascript-client) |

</details>

## Inside the port

[**Follow a frame through a crowded starport →**](performance/README.md)

<div align="center">
<a href="performance/desktop-and-web.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/zoom-rates-compact.svg">
  <img src="assets/zoom-rates.svg" width="100%" alt="Same zoom input, four refresh rates. After 100 ms, the browser camera covers 73.79% of the distance at all four rates. Compare the native and web clients.">
</picture></a>
</div>

[**Native and web, side by side**](performance/desktop-and-web.md) · Why the desktop camera changes speed at 240 Hz and how Classic keeps the original 60 Hz feel.

### From a click to a frame

1. [Run the C++ engine in a tab](performance/runtime.md)
2. [Turn a mouse movement into a camera turn](performance/input-and-camera.md)
3. [Choose which buildings to load](performance/world-streaming.md)
4. [Read just enough of an archive](performance/asset-streaming.md)
5. [Draw a material with WebGL 2](performance/rendering.md)
6. [Put the frame on screen](performance/frame-pacing.md)
7. [Keep packets and audio moving](performance/network-and-audio.md)
8. [Read a frame timing trace](performance/measurements.md)

<div align="center">
<a href="performance/measurements.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/frame-intervals-compact.svg">
  <img src="assets/frame-intervals.svg" width="100%" alt="Two of 470 engine intervals exceeded 33.4 ms. See the eight-second 4K recording and its test conditions.">
</picture></a>
</div>

[**Eight seconds on Tatooine**](performance/measurements.md) · Two long intervals are easy to miss in an average of 58.8 FPS. Find them on the trace and learn how to record your own.

## Reference

| Work area | Guides |
| --- | --- |
| Game behavior | [Design decisions](design-decisions/README.md) · [Support limits](PARITY.md) |
| Browser and engine | [Architecture](ARCHITECTURE-64BIT.md) · [Module map](NATIVE-MODULES.md) |
| Local gateway | [HTTP and WebSockets](NATIVE-HTTP-API.md) · [Data isolation](SECURITY-ISOLATION.md) |
| Native build | [Compiler and SDK](../native/README.md) · [Shader translator](../native/graphics/webgl/README.md) · [Excluded files](../native/HELD.md) |
| Development | [Commands](TOOLS-CLI-REFERENCE.md) · [Tests and benchmarks](TESTING-AND-BENCH.md) · [Style guide](STYLE.md) |

---

[← Project](../README.md)  ·  [Build Classic →](../native/README.md)

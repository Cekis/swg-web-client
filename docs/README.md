<div align="center">
<a href="../README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/atlas.webp" width="100%" alt="A brass model of orbiting planets overlooks a river valley and a distant city.">
</div>

# Contents

[**Build Classic**](../native/README.md#toolchain)  ·  [Start the game](PLAYING.md)  ·  [Fix a launch](NATIVE.md#troubleshooting)  ·  [Inside the port](performance/README.md)

## Getting started

**First time here?** [Build the web client](../README.md#build-classic) and [choose the folder](PLAYING.md#game-files) your server’s launcher keeps up to date. On later visits, run `npm run classic`.

| I want to… | Open |
| --- | --- |
| Sign in or change servers | [Login settings](PLAYING.md#server-and-sign-in) · [Switch servers](PLAYING.md#switch-servers) |
| Choose a different installation | [Game files](PLAYING.md#game-files) · [Archive order](NATIVE.md#how-classic-finds-game-files) |
| Set up a display or camera | [Controls](PLAYING.md#controls-and-settings) · [4K](PLAYING.md#set-up-4k) |
| Recover a layout | [Saved profiles](PLAYING.md#saved-profiles) · [Missing windows](PLAYING.md#a-window-is-off-screen) |
| Find where a launch stopped | [Build](../native/README.md#if-the-build-stops) · [Sign-in](PLAYING.md#troubleshooting) · [Frozen frame](NATIVE.md#diagnose-a-screen-that-stops-updating) |
| Check current support | [Capabilities and limits](PARITY.md) · [Legacy JavaScript client](PLAYING.md#legacy-javascript-client) |

## Inside the port

[**Follow a frame through a crowded starport →**](performance/README.md)

| [![Two towers across a canyon](assets/comparison.webp)](performance/desktop-and-web.md) | [![Stars above a desert observatory](assets/timing.webp)](performance/measurements.md) |
| :--- | :--- |
| [**Native and web**](performance/desktop-and-web.md)<br>Why a faster computer used to change the feel of a zoom. | [**One walk at 4K**](performance/measurements.md)<br>What happened to the slowest two frames out of 470. |

01  [Run the C++ engine in a tab](performance/runtime.md)<br>
02  [Turn a mouse movement into a camera turn](performance/input-and-camera.md)<br>
03  [Choose which buildings to load](performance/world-streaming.md)<br>
04  [Read just enough of an archive](performance/asset-streaming.md)<br>
05  [Draw a material with WebGL 2](performance/rendering.md)<br>
06  [Put the frame on screen](performance/frame-pacing.md)<br>
07  [Keep packets and audio moving](performance/network-and-audio.md)<br>
08  [Read a frame timing trace](performance/measurements.md)

## Reference

| Work area | Guides |
| --- | --- |
| Game behavior | [Design decisions](design-decisions/README.md) · [Support limits](PARITY.md) |
| Browser and engine | [Architecture](ARCHITECTURE-64BIT.md) · [Module map](NATIVE-MODULES.md) |
| Local gateway | [HTTP and WebSockets](NATIVE-HTTP-API.md) · [Data isolation](SECURITY-ISOLATION.md) |
| Native build | [Compiler and SDK](../native/README.md) · [Shader translator](../native/graphics/webgl/README.md) · [Excluded files](../native/HELD.md) |
| Development | [Commands](TOOLS-CLI-REFERENCE.md) · [Tests and benchmarks](TESTING-AND-BENCH.md) |

---

[← Project](../README.md)  ·  [Build Classic →](../native/README.md)

# Contents

[**Build Classic**](../native/README.md#toolchain) · [Play](PLAYING.md) · [Inside the port](#inside-the-port) · [Developer reference](#reference)

[Download the illustrated Classic guide](https://github.com/Cekis/swg-web-client/archive/refs/heads/gh-pages.zip) for offline reading. Extract the ZIP and open `index.html` to search the guide and enlarge diagrams.

## Getting started

**First visit** — [Build the C++ game](../README.md#build-classic), [choose your game folder](PLAYING.md#game-files) and [sign in](PLAYING.md#server-and-sign-in). On later visits, run `npm run classic`.

**Set up your screen** — [Choose 4K](PLAYING.md#set-up-4k) · [Adjust controls](PLAYING.md#controls-and-settings) · [Recover a missing window](PLAYING.md#a-window-is-off-screen)

**Move to another server** — [Switch servers](PLAYING.md#switch-servers) · [Check archive order](NATIVE.md#how-classic-finds-game-files) · [Restore a layout](PLAYING.md#saved-profiles)

### Something stopped working

| Where you stopped | Check first |
| --- | --- |
| During the build | [Find the first failed step](../native/README.md#if-the-build-stops) |
| Choosing a folder | [Check files and patches](NATIVE.md#troubleshooting) |
| At sign-in | [Check the address and login port](PLAYING.md#troubleshooting) |
| In the world | [Diagnose a frozen frame](NATIVE.md#diagnose-a-screen-that-stops-updating) |
| Comparing clients | [Capabilities and limits](PARITY.md) · [Legacy JavaScript client](PLAYING.md#legacy-javascript-client) |

## Inside the port

[Performance chapters](performance/README.md)

[**Native and web, side by side**](performance/desktop-and-web.md) · Why the desktop camera changes speed at 240 Hz and how Classic keeps the original 60 Hz feel.

[**What changed in Classic**](performance/changes.md) · Look up 38 changes and defaults, from the startup worker pool to the last settings save.

### From a click to a frame

1. [Run the C++ engine in a tab](performance/runtime.md)
2. [Turn a mouse movement into a camera turn](performance/input-and-camera.md)
3. [Choose which buildings to load](performance/world-streaming.md)
4. [Read just enough of an archive](performance/asset-streaming.md)
5. [Draw a material with WebGL 2](performance/rendering.md)
6. [Put the frame on screen](performance/frame-pacing.md)
7. [Keep packets and audio moving](performance/network-and-audio.md)
8. [Read a frame timing trace](performance/measurements.md)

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

[← Project](../README.md) · [Build Classic →](../native/README.md)

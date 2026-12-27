# Classic field guide

[Project home](../README.md) · [Build](../native/README.md) · [Play](PLAYING.md) · [Inside the port](performance/README.md) · [Support limits](PARITY.md)

**First run?** [Set up the toolchain](../native/README.md#toolchain), [build Classic](../README.md#build-classic), then [choose your SWG folder](PLAYING.md#game-files). If you already have the build, run `npm run classic` in the checkout.

## Play and troubleshoot

| What you’re trying to do | Start here |
| --- | --- |
| Use files patched for a different server | [Choose a folder](PLAYING.md#game-files) · [Check the archive list](NATIVE.md#how-classic-finds-game-files) |
| Pick the login endpoint | [Server and sign-in](PLAYING.md#server-and-sign-in) · [Switch servers](PLAYING.md#switch-servers) |
| Change the camera, controls or display | [In-game options](PLAYING.md#controls-and-settings) · [4K](PLAYING.md#set-up-4k) |
| Import settings or recover a missing window | [Profiles](PLAYING.md#saved-profiles) · [Window recovery](PLAYING.md#a-window-is-off-screen) |
| Get past a failed launch | [Build issues](../native/README.md#if-the-build-stops) · [Start page](PLAYING.md#troubleshooting) · [Frozen frame](NATIVE.md#diagnose-a-screen-that-stops-updating) |

## Follow a frame

[**Take the illustrated tour →**](performance/README.md) · [Compare native and web](performance/desktop-and-web.md)

Follow a camera turn through a crowded starport. Each chapter pairs the design choice with source links, tradeoffs and a way to check it.

1. [From desktop C++ to a browser tab](performance/runtime.md)
2. [From the mouse to the camera](performance/input-and-camera.md)
3. [From the camera to a list of objects](performance/world-streaming.md)
4. [From an archive to a mesh](performance/asset-streaming.md)
5. [From a material to a WebGL draw](performance/rendering.md)
6. [From a completed frame to the screen](performance/frame-pacing.md)
7. [Packets and sound while the frame runs](performance/network-and-audio.md)
8. [Interpreting the measurements](performance/measurements.md)

## Build and investigate

- [Design decisions](design-decisions/README.md) explains archive priority, movement across rooms, combat feedback and saved layouts.
- [Build guide](../native/README.md) covers the SDK, compiler, generated files and rebuilds.
- [Classic launch guide](NATIVE.md) explains folder checks, profile storage, startup and recovery.
- [Testing and benchmarks](TESTING-AND-BENCH.md) separates checks you can run offline from tests that need a build or an installation.
- [Command reference](TOOLS-CLI-REFERENCE.md) lists the scripts, their inputs and what to expect.

## Look up an interface

| Question | Reference |
| --- | --- |
| Which process owns this work? | [Architecture](ARCHITECTURE-64BIT.md) |
| Which browser module handles it? | [Module map](NATIVE-MODULES.md) |
| What does the gateway accept and return? | [HTTP and WebSocket routes](NATIVE-HTTP-API.md) |
| What can cross the local gateway? | [Isolation and file access](SECURITY-ISOLATION.md) |

## Other client

The [JavaScript client](PLAYING.md#legacy-javascript-client) has its own controls and limits. Check [what Classic supports](PARITY.md) before using an older feature list.

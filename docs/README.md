# SWG Web Client documentation

[Check what you need](GETTING-STARTED.md) or [build on Linux or WSL2](../native/README.md#toolchain). If you already have a build, run `npm run classic` from the repository root and [open the start page](PLAYING.md#start-the-web-client).

[Download the illustrated field guide](https://github.com/Cekis/swg-web-client/archive/refs/heads/gh-pages.zip) to read offline. Extract the ZIP and open `index.html`.

## Getting started

1. [Choose the SWG installation](PLAYING.md#game-files) patched for your server.
2. [Connect and sign in](PLAYING.md#server-and-sign-in).
3. [Set the resolution](PLAYING.md#set-up-4k) and [adjust the controls](PLAYING.md#controls-and-settings).

Check the required patch set before [switching servers](PLAYING.md#switch-servers). [Back up your settings](PLAYING.md#back-up-or-import-settings) before moving your installation or clearing browser data.

### Troubleshooting

| Symptom | What to check |
| --- | --- |
| The build stopped | [First failed step and build log](../native/README.md#if-the-build-stops) |
| The gateway rejected a folder | [Configuration files and archives](NATIVE.md#troubleshooting) |
| The login screen won’t connect | [Server address, port and account](PLAYING.md#troubleshooting) |
| Sign-in succeeded but the world won’t load | [Galaxy address and connection limits](design-decisions/README.md#login-and-galaxy-connections) |
| The display stopped updating | [Frame counters and display errors](NATIVE.md#diagnose-a-screen-that-stops-updating) |
| A window is off screen | [Window positions](PLAYING.md#a-window-is-off-screen) |

## Inside the port

[Compare the Windows client with the Web Client](performance/desktop-and-web.md) or [look up a specific change](performance/changes.md). The [performance guide](performance/README.md) explains how the browser handles each part of a frame.

## Reference

| Work area | Guides |
| --- | --- |
| Game behavior | [Design decisions](design-decisions/README.md) · [Support limits](PARITY.md) |
| Browser and engine | [Architecture](ARCHITECTURE-64BIT.md) · [Module map](NATIVE-MODULES.md) |
| Local gateway | [HTTP and WebSockets](NATIVE-HTTP-API.md) · [Data isolation](SECURITY-ISOLATION.md) |
| Native build | [Compiler and SDK](../native/README.md) · [Shader translator](../native/graphics/webgl/README.md) · [Excluded files](../native/HELD.md) |
| Development | [Commands](TOOLS-CLI-REFERENCE.md) · [Tests and benchmarks](TESTING-AND-BENCH.md) · [Style guide](STYLE.md) |

---

[← Project](../README.md) · [Build the Web Client →](../native/README.md)

# What Classic supports

[Documentation](README.md) · [Project home](../README.md) · [Inside the port](performance/README.md)

Classic runs the original C++ client in your browser using 64-bit WebAssembly
and WebGL 2. Bring a complete game folder patched for your server and an
account you have permission to use there.

[Build Classic](../native/README.md) once, then run `npm run classic`. Open the
printed address in Chrome or Edge with shared Memory64 support.

## What you can try

- **Choose your installation.** Select the folder containing `client.cfg`.
  Classic follows local configuration includes and the archives they name.
  Server patches can use their own filenames. See [how Classic finds game files](NATIVE.md).
- **Sign in.** Supply the server address and login port or leave both
  blank to use `login.cfg`. Selecting **Sign in** opens Classic at `/native/`. If your
  server accepts the client, choose a character to enter the world. See the
  [player guide](PLAYING.md) for sign-in and troubleshooting.
- **Adjust the display.** Classic retains the 3840 × 2160 layout and the
  in-game graphics controls. The browser keeps separate settings for each
  installation. Use **Change folder** to switch installations.

## Where to expect limits

**Game files ready** confirms the folder check. **Check connection** tests
the login service. World entry also depends on the server's protocol, the
game data and the connection to the galaxy. Combat, crafting and space flight
need separate play checks on the server you use.

**Voice** and **Card Game** can appear in menus supplied by the game files.
Both features are disabled.

**Missing surfaces or effects** can result from a vertex program that fails
[shader translation](../native/graphics/webgl/README.md). Classic logs the
program and skips drawing the affected part of the scene.

## What automated tests cover

These checks use synthetic data or stand-ins. They run without an installation
or a game server.

| Area | What the test checks |
| --- | --- |
| Local files | [Include order and priorities](../test/classic-priority.test.js) and [mixed-case archive names](../test/classic-mixed-case.test.js) |
| Startup | [Loading configuration and mounting archives](../test/native-full-boot-smoke.test.js) with a simulated game module |
| Settings | [Profile loading and saving](../test/native-profile-lifecycle.test.js) with simulated browser storage |
| Network | [Relay address and size limits](../test/native-udp-relay-bounds.test.js) using local traffic |
| Display | [Canvas alignment, frame completion and gamma correction](../test/native-webgl-handoff.test.js) without a GPU |

### Compare with desktop

1. Match the server, game files, character, camera, settings and location. Log out between sessions.
2. Repeat one action and record the first difference. Reaching character selection and entering the world are separate results.
3. Include the revision, browser, operating system, window size, zoom and display resolution. Keep account details and game files out of reports.
4. Add a small [regression test](TESTING-AND-BENCH.md#run-a-focused-test) for both the failing case and a case that already works.

## Why older feature lists differ

Starting `node server.js` without `--native-app` or `SWG_NATIVE_APP` serves
the earlier JavaScript client. It supports a subset of gameplay and only
accounts with blank passwords. Its old list of missing features and its
message counts describe that implementation.

<details>
<summary>How to read the JavaScript coverage counts</summary>

The [JavaScript library](../lib/parity/index.js) decodes messages and models
game state. You can test it offline (59 JS files, unified dispatcher `lib/parity/index.js`) with 66 corresponding unit test suites
(`test/parity-*.test.js`). A decoder can pass a test even if no screen uses
its output.

| Layer | Files | Coverage | Notes |
| --- | ---: | --- | --- |
| Dispatcher | 1 | — | `getParityCoverageSummary()` reports the counts below |
| Network messages | 20 | 250 unique opcodes | 22 resolved module overlaps |
| Object controller messages | 7 | 174 unique `CM_*` codes | 3 resolved overlaps |
| Object snapshots and updates | 3 | 17 object tags | Initial state and changes |
| Interface state | 4 | 30 models | Data for game windows |
| Subsystem stores, domain helpers & Tier-0 math | 24 | — | `_bytes.js`, `combat-state-rules.js`, `gameplay-workflows.js`, `ground-kinematics.js`, `iff-format-helpers.js`, `live-bridge-orchestrator.js`, `live-character.js`, `live-combat.js`, `live-economy.js`, `live-galaxy.js`, `live-hud.js`, `live-interaction.js`, `live-space.js`, `live-world-env.js`, `protocol-simulator.js`, `radial-examine-models.js`, `space-flight-math.js`, `sui-page-model.js`, `swg-archive-codecs.js`, `terrain-flora-water.js`, `terrain-math.js`, `world-bridge.js`, `world-entity-store.js`, `world-tier0.js` |

For example, [status.js](../lib/status.js) exposes all 41 `States.def` bits
through `ALL_CREATURE_STATES` and `decodeAllStates`. Its older `statusOf()`
returns Health, Action and Mind. The [combat rules](../lib/parity/combat-state-rules.js)
use Health & Action vital pools only.

</details>

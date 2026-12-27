<div align="center">
<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/dantooine.webp" width="100%" alt="A line of defensive walls runs between the towers of a Dantooine outpost.">
</div>

[Field guide](README.md)  /  Getting started

# What Classic supports

**Classic runs the original C++ client in your browser.** Bring a complete SWG installation patched for your server and an account you have permission to use.

<picture>
  <source media="(max-width: 650px)" srcset="assets/classic-requirements-compact.svg">
  <img src="assets/classic-requirements.svg" alt="The player supplies an SWG installation patched for the server. The C++ build produces SwgClient.mjs and SwgClient.wasm for the browser. Sign in to a compatible game server with an authorized account.">
</picture>

[Play](#what-you-can-try) · [Known limits](#where-to-expect-limits) · [Test coverage](#what-automated-tests-cover) · [Desktop comparison](#compare-with-desktop) · [JavaScript client](#why-older-feature-lists-differ)

## What you can try

[Build Classic](../native/README.md) once. Run `npm run classic` and open the printed address in Chrome or Edge. The client needs shared 64-bit WebAssembly memory (Memory64) and WebGL 2.

1. **Choose the folder containing `client.cfg`.** Classic follows local includes and the archives they name, including [patches with server-specific filenames](NATIVE.md).
2. **Connect.** Enter the server address and login port. On a fresh gateway, leave both blank to use the installation’s settings, usually in `login.cfg`. Select **Sign in** to open `/native/`. If the server accepts the client, choose a character to enter the world.
3. **Adjust the display.** Classic supports a 3840 × 2160 layout and in-game graphics controls. The browser keeps settings separately for each installation. Use **Change folder** to switch.

See the [player guide](PLAYING.md) for sign-in, controls and troubleshooting.

## Where to expect limits

| What you see | What it confirms |
| --- | --- |
| **Game files ready** | The selected folder passed its checks. |
| **Server online** after **Check connection** | The login service replied. |
| Character selection | The server supplied a character list. |

World entry depends on the server’s protocol, the game data and the connection to the galaxy. **Combat, crafting and space flight** each need a separate play check on your server.

- **Voice** and **Card Game** are disabled. Your game files can still show their menu entries.
- **Missing surfaces or effects** can indicate a failed [shader translation](../native/graphics/webgl/README.md). Classic logs the vertex program and skips the affected draw.

## What automated tests cover

These checks use synthetic data or stand-ins. They need no installation or game server.

| Area | What the tests exercise |
| --- | --- |
| Game files | [Include order and priorities](../test/classic-priority.test.js) and [mixed-case archive names](../test/classic-mixed-case.test.js) |
| Startup | [Configuration and archive mounting](../test/native-full-boot-smoke.test.js) with a simulated game module |
| Settings | [Profile loading and saving](../test/native-profile-lifecycle.test.js) with simulated browser storage |
| Network | [Relay address and size limits](../test/native-udp-relay-bounds.test.js) using local traffic |
| Display | [Canvas alignment, frame completion and gamma correction](../test/native-webgl-handoff.test.js) without a GPU |

### Compare with desktop

1. **Match the scene.** Use the same server, files, character, location, camera and settings. Log out between sessions.
2. **Repeat one action.** Record the first difference. Report character selection and world entry separately.
3. **Describe the setup.** Include the revision, browser, operating system, window size, zoom and display resolution. Leave account details and game files out of the report.
4. **Cover both cases.** Add a [regression test](TESTING-AND-BENCH.md#run-a-focused-test) for the failure and a case that already works.

## Why older feature lists differ

Older feature lists and message counts describe the **JavaScript client**. It supports a subset of gameplay and requires a blank password. Running `node server.js` without `--native-app` or `SWG_NATIVE_APP` opens that client.

<details>
<summary><strong>How to read the JavaScript coverage counts</strong></summary>

The [JavaScript library](../lib/parity/index.js) decodes messages and models game state. A decoder can pass a test even if no screen uses its output.

Test it offline (59 JS files, unified dispatcher `lib/parity/index.js`) with 66 corresponding unit test suites (`test/parity-*.test.js`).

| Layer | Files | Coverage | Notes |
| --- | ---: | --- | --- |
| Dispatcher | 1 | — | `getParityCoverageSummary()` reports the counts below |
| Network messages | 20 | 250 unique opcodes | 22 resolved module overlaps |
| Object controller messages | 7 | 174 unique `CM_*` codes | 3 resolved overlaps |
| Object snapshots and updates | 3 | 17 object tags | Initial state and changes |
| Interface state | 4 | 30 models | Data for game windows |
| Subsystem stores, domain helpers & Tier-0 math | 24 | — | `_bytes.js`, `combat-state-rules.js`, `gameplay-workflows.js`, `ground-kinematics.js`, `iff-format-helpers.js`, `live-bridge-orchestrator.js`, `live-character.js`, `live-combat.js`, `live-economy.js`, `live-galaxy.js`, `live-hud.js`, `live-interaction.js`, `live-space.js`, `live-world-env.js`, `protocol-simulator.js`, `radial-examine-models.js`, `space-flight-math.js`, `sui-page-model.js`, `swg-archive-codecs.js`, `terrain-flora-water.js`, `terrain-math.js`, `world-bridge.js`, `world-entity-store.js`, `world-tier0.js` |

[status.js](../lib/status.js) exposes all 41 `States.def` bits through `ALL_CREATURE_STATES` and `decodeAllStates`. The older `statusOf()` returns Health, Action and Mind. The [combat rules](../lib/parity/combat-state-rules.js) use Health & Action vital pools only.

</details>

---

[← Game files](NATIVE.md)  ·  [Contents](README.md)  ·  [Inside the port →](performance/README.md)

# What the Web Client supports

[Play](#what-you-can-try) · [Known limits](#where-to-expect-limits) · [Test coverage](#what-automated-tests-cover) · [Desktop comparison](#compare-with-desktop) · [JavaScript client](#why-older-feature-lists-differ)

The Web Client brings the game’s C++ interface and controls to the browser. On a compatible server you can choose a character, enter the world, move around and use the in-game menus. The browser saves your key bindings and window layouts separately for each installation.

![A patched SWG installation supplies the game data. The C++ build produces SwgClient.mjs and SwgClient.wasm. An authorized account connects you to a compatible server.](assets/classic-requirements.svg)

## What you can try

You’ll need an SWG installation patched for your server and an account you have permission to use. Your browser needs WebGL 2 and shared 64-bit WebAssembly memory (Memory64).

[Build the Web Client](../native/README.md) and run `npm run classic` from the repository root. In Chrome or Edge, open the link beside **SWG Web Client** in the terminal.

The game follows `client.cfg` to find [patches with server-specific filenames](NATIVE.md). Enter the public server’s address and UDP login port even if your files list them. Blank fields on a fresh gateway use the installation’s settings under the [default connection limits](SECURITY-ISOLATION.md#where-game-traffic-can-go).

The [player guide](PLAYING.md) covers sign-in, controls and [3840 × 2160 displays](PLAYING.md#set-up-4k). Once you enter the world, try these checks.

1. Find your bindings in the [in-game keymap](PLAYING.md#controls-and-settings). Walk a few steps, turn the camera and open your inventory.
2. Move a window, log out and return at the same resolution. Check that the window stayed where you left it.
3. Test combat, crafting and space flight separately on your server. Each depends on the server’s protocol and patch set.

## Where to expect limits

**Voice** and **Card Game** are unavailable in the browser even if you see their menu entries.

| Last step that worked | What it confirms | What to check next |
| --- | --- | --- |
| **Game files ready** | The initial folder check passed. | [Look up the launch message](NATIVE.md#troubleshooting). |
| **Server online** | The login service answered **Check connection**. | [Sign in](PLAYING.md#server-and-sign-in) to request your characters. |
| Character selection | The login service returned your roster. | Check galaxy status and look for a [blocked game address](PLAYING.md#the-gateway-blocked-a-game-server-address). |

The galaxy can have a different address from the login service. If the gateway can’t reach that address, you may see your characters but be unable to enter the world.

For missing surfaces or effects, look for `VERTEX PROGRAM NOT UNDERSTOOD` in the browser console. When [shader translation](../native/graphics/webgl/README.md) fails, the renderer skips the affected draw.

## What automated tests cover

These checks use synthetic files and local substitutes for the game or browser. They run without an SWG installation or a game server. For a live scene, [compare the two clients](#compare-with-desktop).

| Area | What the tests exercise |
| --- | --- |
| Game files | [Include order and priorities](../test/classic-priority.test.js) and [mixed-case archive names](../test/classic-mixed-case.test.js) |
| Startup | [Configuration and archive mounting](../test/native-full-boot-smoke.test.js) with a simulated game module |
| Settings | [Profile loading and saving](../test/native-profile-lifecycle.test.js) with simulated browser storage |
| Network | [Relay address and size limits](../test/native-udp-relay-bounds.test.js) using local traffic |
| Display | [Canvas alignment, frame completion and gamma correction](../test/native-webgl-handoff.test.js) without a GPU |

### Compare with desktop

1. Use the same server, game files and character. Match the location, camera and settings. Log out between sessions.
2. Repeat a single action, such as walking through a doorway or opening inventory. Note where the results first differ. For a connection problem, say whether you reached character selection or entered the world.
3. Include the revision, browser, operating system, window size, browser zoom and display resolution. Omit account details and game files. [Review screenshots and logs before sharing](SECURITY-ISOLATION.md#protect-sign-in-details).

If you’re fixing the problem, add a [regression test](TESTING-AND-BENCH.md#run-a-focused-test) for that action and a second case that already works.

## Why older feature lists differ

Older feature lists and message counts describe the separate [JavaScript client](PLAYING.md#javascript-client-controls). It supports a subset of gameplay and requires a blank password. Plain `node server.js` opens it when `SWG_NATIVE_APP` is unset. Use `npm run classic` to start the Web Client.

<details>
<summary><strong>How to read the JavaScript coverage counts</strong></summary>

The [JavaScript library](../lib/parity/index.js) decodes messages and models game state. A decoder can pass its tests even if no screen uses its output.

The offline tests cover the library (59 JS files, unified dispatcher `lib/parity/index.js`) with 66 corresponding unit test suites (`test/parity-*.test.js`).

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

[← Game files](NATIVE.md) · [Contents](README.md) · [Inside the port →](performance/README.md)

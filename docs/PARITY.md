# What Classic supports

[Play](#what-you-can-try) · [Known limits](#where-to-expect-limits) · [Test coverage](#what-automated-tests-cover) · [Desktop comparison](#compare-with-desktop) · [JavaScript client](#why-older-feature-lists-differ)

Classic runs the original C++ client in the browser. You’ll need a complete SWG installation patched for your server and an account you have permission to use.

![A patched SWG installation supplies the game data. The C++ build produces SwgClient.mjs and SwgClient.wasm. An authorized account connects you to a compatible server.](assets/classic-requirements.svg)

## What you can try

[Build Classic](../native/README.md), then run `npm run classic` from the repository root. In Chrome or Edge, open the link beside **SWG Web Client** in the terminal. Classic requires shared 64-bit WebAssembly memory (Memory64) and WebGL 2.

1. Select **Choose client folder**, open the folder containing `client.cfg` and select **Use folder**. Your settings can reference [patches with server-specific filenames](NATIVE.md) through local includes.
2. For a public server, enter its address and UDP login port even if `login.cfg` lists them. Blank fields on a fresh gateway use the installation’s settings under the [default connection limits](SECURITY-ISOLATION.md#where-game-traffic-can-go).
3. Select **Sign in** to open `/native/`. Choose a character. Once the world appears, open your inventory and walk a few steps to check that the interface and movement respond.

The [player guide](PLAYING.md) covers controls, graphics and [3840 × 2160 displays](PLAYING.md#set-up-4k). If you switch installations with **Change folder**, the browser loads that installation’s settings.

## Where to expect limits

| Last step that worked | What it confirms | If you can’t continue |
| --- | --- | --- |
| **Game files ready** | The folder passed its initial check. | [Look up the launch message](NATIVE.md#troubleshooting). |
| **Server online** after **Check connection** | The login service replied without checking your account. | [Sign in](PLAYING.md#server-and-sign-in) to request your characters. |
| Character selection | The server returned the character list. | Check for a [blocked game address](PLAYING.md#the-gateway-blocked-a-game-server-address). |

The galaxy can use a different address from the login service. World entry depends on that connection, your patches and the server’s protocol. Test **combat, crafting and space flight** separately on your server.

**Voice** and **Card Game** are disabled even if their menu entries appear. For missing surfaces or effects, look for `VERTEX PROGRAM NOT UNDERSTOOD` in the browser console. Classic skips the affected draw when [shader translation](../native/graphics/webgl/README.md) fails.

## What automated tests cover

These checks use synthetic data and local substitutes for the browser or game. They run without an SWG installation or a game server.

| Area | What the tests exercise |
| --- | --- |
| Game files | [Include order and priorities](../test/classic-priority.test.js) and [mixed-case archive names](../test/classic-mixed-case.test.js) |
| Startup | [Configuration and archive mounting](../test/native-full-boot-smoke.test.js) with a simulated game module |
| Settings | [Profile loading and saving](../test/native-profile-lifecycle.test.js) with simulated browser storage |
| Network | [Relay address and size limits](../test/native-udp-relay-bounds.test.js) using local traffic |
| Display | [Canvas alignment, frame completion and gamma correction](../test/native-webgl-handoff.test.js) without a GPU |

### Compare with desktop

1. Use the same server, game files, character, location, camera and settings in both clients. Log out between sessions.
2. Repeat one action, such as walking through a doorway or opening the inventory. Record the first difference. For connection problems, say whether you reached character selection and whether you entered the world.
3. Include the revision, browser, operating system, window size, browser zoom and display resolution. Omit account details and game files. [Review screenshots and logs before sharing](SECURITY-ISOLATION.md#protect-sign-in-details).

For a fix, add a [regression test](TESTING-AND-BENCH.md#run-a-focused-test) that reproduces the failure and a second case that already works.

## Why older feature lists differ

Older feature lists and message counts describe the separate **JavaScript client**. It supports a subset of gameplay and requires a blank password. Running `node server.js` without `--native-app` or `SWG_NATIVE_APP` opens that client.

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

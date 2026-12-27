<div align="center">
<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/test-range.webp" width="100%" alt="A row of calibrated rings stretches across a desert test range.">
</div>

[Field guide](README.md)  /  Reference

# Testing and benchmarking

**Run the suite without a game installation or account.** The tests use local fixtures. Start in the repository root with **Node.js 24 or newer**, npm, Git and Bash. The examples assume Linux and standard shell utilities.

```sh
npm ci --ignore-scripts
npm test
```

Expect exit code `0`. Check the final counts for failures, cancellations and skips. Some checks skip when Python 3, a C++ compiler or other optional inputs are missing.

| What you’re checking | Where to start |
| --- | --- |
| Game folders, archives or browser startup | [Run a focused test](#run-a-focused-test) |
| Native browser modules or documentation | [Check the source tree](#check-the-source-tree) |
| C++ or WebGL | [Verify a Classic build](#verify-a-classic-build) |
| Input, loading and display | [Confirm a playable session](#confirm-a-playable-session) |
| A running gateway | [Check the gateway](#check-the-gateway) |
| Model queue performance | [Compare queue costs](#compare-native-and-webassembly-queue-costs) |
| Local transfer speed | [Compare loopback timings](#compare-loopback-timings) |

## Run a focused test

Rerun the failing file directly. These examples cover folder selection, archive ranges and loader startup, in that order.

```sh
node --test --import ./test/real-tmpdir.mjs test/classic-only.test.js test/classic-priority.test.js
node --test --import ./test/real-tmpdir.mjs test/native-archive-ranges.test.js
node --test --import ./test/real-tmpdir.mjs test/native-memory64.test.js test/native-start-threads.test.js
```

Compare the expected and actual values in the first failing assertion. Include the test name and command in your report. After the fix, rerun `npm test`.

<details>
<summary><strong>Run the full suite directly with Node</strong></summary>

`npm test` executes all `test/*.test.js` files in separate processes, up to six at once. To reproduce its settings, run the same command from `package.json`.

```sh
node --test --import ./test/real-tmpdir.mjs --test-isolation=process --test-concurrency=6 test/*.test.js
```

</details>

## Check the source tree

```sh
npm run native:summary
npm run native:modules
npm run native:graph -- --preset 4k
```

- `npm run native:summary` exits `0` in `--check` mode only when the docs and their local links pass, mirrored files agree and all `OWN` routes exist with valid targets. `OWN` maps browser URLs to files in `public/`. Check the first reported path.
- `npm run native:modules` checks registration, MIME types, browser compatibility and imports. It runs `validateGraphV3()` / `validateGraphV4()` when exported.
- `npm run native:graph` requires v4 validation with zero warnings. The `4k` preset estimates memory. Measure actual memory use and frame times in a running client.

> [!NOTE]
> On the current 13-module set documented in [NATIVE-MODULES.md](NATIVE-MODULES.md), a clean run passes `13/13` modules. The v3 texture binding warning for `P06_Clouds_NightSky` alone does not fail the module audit.

See [the tool options](TOOLS-CLI-REFERENCE.md#inspect-a-checkout) for the 13-module `public/native/` reference checks and machine-readable output.

## Verify a Classic build

Use a case-sensitive Linux checkout with the [native toolchain](../native/README.md#toolchain). Check prerequisites, build the client and test its generated loader.

```sh
npm run build:classic -- --check
npm run build:classic
npm run native:modules -- --glue native-app/SwgClient.mjs
SWG_TEST_LOADER="$PWD/native-app/SwgClient.mjs" node --test test/native-start-threads.test.js
sha256sum native-app/SwgClient.mjs native-app/SwgClient.wasm
```

**Keep `SwgClient.mjs` and `SwgClient.wasm` from the same build.** Save both hashes. The glue audit checks generated JavaScript arguments. `SWG_TEST_LOADER` tests the generated worker pool under simulated failures. Without it, the test uses a built-in fixture.

### Confirm a playable session

For this check you need a patched client folder, an account and a reachable server.

1. Run `npm run classic` and open the address printed by the gateway in a browser with shared Memory64 support.
2. Choose your folder, wait for **Game files ready** and sign in. Confirm that the world appears.
3. Open inventory, walk into a new area, turn the camera and return. Note any pause and whether it repeats.
4. Log out, stop the gateway with <kbd>Ctrl</kbd> + <kbd>C</kbd> and restart it. Check that it remembers the folder.

Record the revision, file hashes, browser version, operating system, resolution and graphics settings. Describe the first failed step. Omit account details and local paths from shared reports.

## Check the gateway

Leave `npm run classic` running. In a second terminal, use the port shown at startup.

```sh
npm run native:diag -- --port 8787
```

Exit code `0` means `/native/status.json` and `/native/udp-stats.json` both returned valid replies. **Check `ready` separately.** The gateway can respond while the client waits for files.

| Result | What to check |
| --- | --- |
| Unreachable or timed out | Confirm the gateway is running and the port matches. |
| `ready=false` | Review the [client folder and startup requirements](NATIVE.md). |
| Valid status but no game traffic | Check session and UDP counters during sign-in. HTTP alone cannot confirm a game connection. |

## Compare native and WebAssembly queue costs

The [paired C++ replay](performance/world-streaming.md#replay-both-compiler-targets) times the earlier and current model queues on Linux x86-64 and in Memory64. It needs no game folder, browser or server. See [native and web](performance/desktop-and-web.md#run-the-same-c-on-two-targets) for the chart and its limits.

## Compare loopback timings

`npm run native:bench` times HTTP requests for status, UDP statistics and archive ranges. It creates a temporary local gateway and data, then cleans up. No running client is required.

```sh
npm run native:bench
node tools/native-bench.mjs --iterations 200 --warmup 10 --archive-bytes 524288 --json > before.json
```

After your change, repeat the second command with `after.json`. Keep the machine, Node version and settings fixed. Choose fresh filenames because redirection replaces existing files.

<picture>
  <source media="(max-width: 650px)" srcset="assets/request-ranks-compact.svg">
  <img src="assets/request-ranks.svg" alt="Sort timed requests from fastest to slowest for each endpoint. With 40 requests, p50, p95 and p99 select ranks 20, 38 and 40. With 200, they select ranks 100, 190 and 198.">
</picture>

- For **latency**, read `endpoints.archiveRange.latencyMs.p50` for a typical request and `p95` or `p99` for slower requests. All three use milliseconds.
- For **throughput**, compare `throughputMBps` in decimal MB/s for the same range size. The default 524,288 bytes equals 512 KiB.
- Repeat the run to check **variation**. With the default 40 requests, nearest-rank p99 is the slowest request. Save the raw JSON, including `environment` and `config`, with the revision.

For slow folder selection, [compare client folder checks](TOOLS-CLI-REFERENCE.md#compare-client-folder-checks) on generated archives. For a visual hitch, repeat the [playable session](#confirm-a-playable-session) with the same camera movement. The [presentation check](TOOLS-CLI-REFERENCE.md#check-frame-delivery) can detect a stalled display from recorded counters.

## Optional maintainer checks

The `flywheel` tools expect specific Git remotes. They can fail in a contributor checkout even when local tests pass. Keep your usual remotes for routine work.

<details>
<summary><strong>Check the environment, run the evaluator and read its history</strong></summary>

- `npm run flywheel:doctor` checks Node, remotes, browser assets, tracked files and syntax. Syntax checks include `tools/*.mjs`, `lib/*.js`, `public/native/*.mjs`, `public/*.js`, `server.js` and `check.js`.
- `npm run flywheel` uses `--test-concurrency=12` when the suite has at least twelve files, probes a temporary gateway and checks the configured remotes. It writes a report and a history entry.
- `npm run flywheel:summary` reads the history and prints recent results.

See the [maintainer options](TOOLS-CLI-REFERENCE.md#maintainer-tools) for report paths and publication effects.

</details>

---

[← Commands](TOOLS-CLI-REFERENCE.md)  ·  [Contents](README.md)  ·  [Web client →](../README.md)

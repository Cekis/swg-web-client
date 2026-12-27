<div align="center">
<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/bestine-hospital.webp" width="100%" alt="A row of beds and equipment consoles in the main ward at Bestine’s hospital.">
</div>

[Field guide](README.md)  /  Reference

# Testing and benchmarking

**Run the suite without a game installation or account.** The tests use local fixtures. Start in the repository root with **Node.js 24 or newer**, npm, Git and Bash. The examples assume Linux and standard shell utilities.

```sh
npm ci --ignore-scripts
npm test
```

Expect exit code `0`. Check failures, cancellations and skips. Some checks skip without Python 3, a C++ compiler or other optional inputs.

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

Rerun the first failing file, or pick a symptom below. Keep `--import` for the suite’s temporary directory setup.

**Missing archives or unexpected patch order**

```sh
node --test --import ./test/real-tmpdir.mjs test/classic-only.test.js test/classic-priority.test.js
```

**Incorrect archive byte ranges**

```sh
node --test --import ./test/real-tmpdir.mjs test/native-archive-ranges.test.js
```

**Memory64 registration or worker startup failures**

```sh
node --test --import ./test/real-tmpdir.mjs test/native-memory64.test.js test/native-start-threads.test.js
```

Record the command and the first mismatch between expected and actual values. After a fix, rerun the file, then `npm test`.

<details>
<summary><strong>Run the full suite directly with Node</strong></summary>

`npm test` executes all `test/*.test.js` files in separate processes, up to six at once. To reproduce it directly, use the command from `package.json`.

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

- `npm run native:summary` exits `0` in `--check` mode only when documentation links resolve, mirror checks pass and all `OWN` routes exist with valid targets. Match each failed route in `lib/native-app.js` to its file under `public/`.
- `npm run native:modules` checks registration, MIME types, imports and use of Node-only code. It runs `validateGraphV3()` / `validateGraphV4()` when exported.
- `npm run native:graph` requires v4 validation with zero warnings. The `4k` preset estimates memory. Measure frame times in a running client.

> [!NOTE]
> On the current 13-module set documented in [NATIVE-MODULES.md](NATIVE-MODULES.md), a clean run passes `13/13` modules. The v3 texture binding warning for `P06_Clouds_NightSky` alone does not fail the module audit.

See [the tool options](TOOLS-CLI-REFERENCE.md#inspect-a-checkout) for the 13-module `public/native/` reference checks and machine-readable output.

## Verify a Classic build

For a fresh build, use a case-sensitive Linux checkout with the [native toolchain](../native/README.md#toolchain).

```sh
npm run build:classic -- --check
npm run build:classic
```

**Check the generated loader** and save both hashes with the revision.

```sh
npm run native:modules -- --glue native-app/SwgClient.mjs
SWG_TEST_LOADER="$PWD/native-app/SwgClient.mjs" node --test test/native-start-threads.test.js
sha256sum native-app/SwgClient.mjs native-app/SwgClient.wasm
```

Keep `SwgClient.mjs` and `SwgClient.wasm` from the same build together. `--glue` checks generated JavaScript arguments. `SWG_TEST_LOADER` runs simulated worker failures against the generated pool code. Without it, the test uses a fixture.

### Confirm a playable session

**This check needs a patched installation, an account and a reachable server.**

1. Run `npm run classic` and open the address printed by the gateway in a browser with shared Memory64 support.
2. Choose your folder, wait for **Game files ready** and sign in. Confirm that the world appears.
3. Open inventory, walk into a new area, turn the camera and return. Repeat the walk. Record where a pause starts and whether it happens on both passes.
4. Log out, stop the gateway with <kbd>Ctrl</kbd> + <kbd>C</kbd> and restart it. Check that it remembers the folder.

Report the first failed step, revision, both hashes, browser version, operating system, resolution and graphics settings. [Remove private details](SECURITY-ISOLATION.md#protect-sign-in-details) before sharing.

## Check the gateway

Leave `npm run classic` running. In a second terminal, use the port shown at startup.

```sh
npm run native:diag -- --port 8787
```

**Exit code `0` and `ready=false` can occur together.** The command validates replies from `/native/status.json` and `/native/udp-stats.json`.

| Result | What to check |
| --- | --- |
| Unreachable or timed out | Check the process and port in the first terminal. |
| `ready=false` | Choose the [client folder](NATIVE.md) on the start page, then repeat the command. |
| `ready=true` but sign-in stalls | Compare `sessions`, `in` and `out` before and during sign-in. If requests rise without replies, [check the server choice](NATIVE-HTTP-API.md#choose-a-server). |

## Compare native and WebAssembly queue costs

The [C++ replay](performance/world-streaming.md#replay-both-compiler-targets) times the earlier and current model queues on Linux x86-64 and in Memory64 without game files, a browser or a server. [Compare the results](performance/desktop-and-web.md#run-the-same-c-on-two-targets) in microseconds per batch.

## Compare loopback timings

`npm run native:bench` times local HTTP requests for status, UDP statistics and archive ranges. It creates and removes a temporary gateway and data.

Use the first command for a quick table. Run the second before your change, then repeat it with `after.json`. Redirection replaces existing files.

```sh
npm run native:bench
node tools/native-bench.mjs --iterations 200 --warmup 10 --archive-bytes 524288 --json > before.json
```

Keep the machine, Node version and options fixed. **At 40 requests, p99 is the single slowest request. At 200, it’s the third slowest.**

<picture>
  <source media="(max-width: 650px)" srcset="assets/request-ranks-compact.svg">
  <img src="assets/request-ranks.svg" alt="Sort timed requests from fastest to slowest for each endpoint. With 40 requests, p50, p95 and p99 select ranks 20, 38 and 40. With 200, they select ranks 100, 190 and 198.">
</picture>

Compare `endpoints.archiveRange` across repeated runs.

| Question | Look for |
| --- | --- |
| Did typical latency improve? | Lower `latencyMs.p50` in milliseconds |
| Did slower reads improve? | Lower `latencyMs.p95` and `latencyMs.p99` |
| Did throughput improve? | Higher `throughputMBps` in decimal MB/s at the same range size |

The default range is 524,288 bytes (512 KiB). Save the raw JSON, including `environment` and `config`, with each revision.

For slow startup, [time folder selection](TOOLS-CLI-REFERENCE.md#compare-client-folder-checks). For visual hitches, [repeat the same walk](#confirm-a-playable-session) or [check recorded display counters](TOOLS-CLI-REFERENCE.md#check-frame-delivery).

## Optional maintainer checks

The `flywheel` tools expect specific Git remotes. Keep your usual remotes for routine builds and tests.

<details>
<summary><strong>Check the environment, run the evaluator and read its history</strong></summary>

- `npm run flywheel:doctor` checks Node, remotes, browser assets, tracked files and syntax. Syntax checks include `tools/*.mjs`, `lib/*.js`, `public/native/*.mjs`, `public/*.js`, `server.js` and `check.js`.
- `npm run flywheel` uses `--test-concurrency=12` when the suite has at least twelve files, probes a temporary gateway and checks the configured remotes. It writes a report and a history entry.
- `npm run flywheel:summary` reads the history and prints recent results.

See the [maintainer options](TOOLS-CLI-REFERENCE.md#maintainer-tools) for report paths and publication effects.

</details>

---

[← Commands](TOOLS-CLI-REFERENCE.md)  ·  [Contents](README.md)  ·  [Web client →](../README.md)

# Testing and benchmarking

[Documentation](README.md) · [Project home](../README.md) · [Inside the port](performance/README.md)

Run the suite from the repository root with **Node.js 24 or newer**, npm, Git and Bash. The examples assume a Linux shell with standard utilities. The tests use local fixtures and need no game installation or account.

```sh
npm ci --ignore-scripts
npm test
```

A successful run exits with code `0`. Check the final counts for failures, cancellations and skips. Some checks skip when Python 3, a C++ compiler or other optional inputs are absent. If a test fails, rerun its file using the examples below.

| What changed | Next check |
| --- | --- |
| Game folders, archives or browser startup | [Run a focused test](#run-a-focused-test) |
| Native browser modules or documentation | [Check the source tree](#check-the-source-tree) |
| C++ or the WebGL renderer | [Verify a Classic build](#verify-a-classic-build) |
| A running gateway | [Check the gateway](#check-the-gateway) |
| Local file transfer speed | [Compare loopback timings](#compare-loopback-timings) |

## Run a focused test

Use the test runner directly to select files. These examples exercise game folder selection, byte ranges and loader startup.

```sh
node --test --import ./test/real-tmpdir.mjs test/classic-only.test.js test/classic-priority.test.js
node --test --import ./test/real-tmpdir.mjs test/native-archive-ranges.test.js
node --test --import ./test/real-tmpdir.mjs test/native-memory64.test.js test/native-start-threads.test.js
```

Read the first failing assertion and compare its expected and actual values. Keep the test name and the command with your report. Rerun `npm test` after fixing it.

`npm test` executes all `test/*.test.js` files in separate processes, with up to six running at once. To run the same suite directly, use the package command below.

```sh
node --test --import ./test/real-tmpdir.mjs --test-isolation=process --test-concurrency=6 test/*.test.js
```

## Check the source tree

```sh
npm run native:summary
npm run native:modules
npm run native:graph -- --preset 4k
```

- `npm run native:summary` exits `0` in `--check` mode only when the docs and their local links pass, mirrored files agree and all `OWN` routes exist with valid targets. `OWN` maps browser URLs to files in `public/`. Start with the first reported path.
- `npm run native:modules` checks registration, MIME types, browser compatibility and imports. It runs `validateGraphV3()` / `validateGraphV4()` when exported. On the current 13-module set documented in [NATIVE-MODULES.md](NATIVE-MODULES.md), a clean run passes `13/13` modules. The v3 validator still warns about a texture binding for `P06_Clouds_NightSky`. The warning alone does not fail the audit.
- `npm run native:graph` requires successful validation and zero warnings. The `4k` preset selects a memory estimate. Actual memory use and frame times require a running client.

See [the tool options](TOOLS-CLI-REFERENCE.md#inspect-a-checkout) for the 13-module `public/native/` reference checks and machine-readable output.

## Verify a Classic build

Use a case-sensitive Linux checkout with the [native toolchain](../native/README.md#toolchain). The first command checks the tools and directory layout. The second builds the client.

```sh
npm run build:classic -- --check
npm run build:classic
npm run native:modules -- --glue native-app/SwgClient.mjs
SWG_TEST_LOADER="$PWD/native-app/SwgClient.mjs" node --test test/native-start-threads.test.js
sha256sum native-app/SwgClient.mjs native-app/SwgClient.wasm
```

Keep `SwgClient.mjs` and `SwgClient.wasm` from the same build. The glue audit checks the generated JavaScript arguments. Setting `SWG_TEST_LOADER` exercises the generated worker pool under simulated failures. Without it, the test uses its built-in fixture.

### Confirm a playable session

This step needs your own patched client folder, an account and a reachable server.

1. Run `npm run classic` and open the address printed by the gateway in a browser with shared Memory64 support.
2. Choose your folder, wait for **Game files ready** and sign in. Confirm that the world appears.
3. Open inventory, walk into a new area, turn the camera and walk back. Record any pause and whether it repeats on the return trip.
4. Log out, stop the gateway with Ctrl+C and restart it. Check that it remembers the folder.

Record the revision, both file hashes, browser version, operating system, resolution and graphics settings. Include the first step that failed and what you saw. Keep account details and local paths out of shared reports.

## Check the gateway

Leave `npm run classic` running. In a second terminal, use the port shown at startup.

```sh
npm run native:diag -- --port 8787
```

A zero exit code means both `/native/status.json` and `/native/udp-stats.json` returned valid replies. **Check `ready` separately.** A gateway can answer correctly while the client is still waiting for files.

| Result | What to check |
| --- | --- |
| Unreachable or timed out | Confirm the gateway is running and the port matches. |
| `ready=false` | Review the [client folder and startup requirements](NATIVE.md). |
| Valid status, but no game traffic | Check the session and UDP counters during sign-in. A successful HTTP probe alone cannot confirm a game connection. |

## Compare native and WebAssembly queue costs

Use the [paired C++ replay](performance/world-streaming.md#replay-both-compiler-targets) to time the earlier and current model queues on Linux x86-64 and in Memory64. It needs no game folder, browser or server. For the visual comparison and its limits, see [native and web](performance/desktop-and-web.md#run-the-same-c-on-two-targets).

## Compare loopback timings

`npm run native:bench` starts a temporary gateway on this computer, uses generated data and cleans up afterward. It measures HTTP requests for status, UDP statistics and archive byte ranges. It requires no running client.

```sh
npm run native:bench
node tools/native-bench.mjs --iterations 200 --warmup 10 --archive-bytes 524288 --json > before.json
```

After your change, repeat the second command with `after.json` as the output. Use the same machine, Node version and settings. Choose fresh filenames because redirection replaces existing files.

- Compare `endpoints.archiveRange.latencyMs.p50` for a typical request and `p95` or `p99` for the slower requests. Latencies are in milliseconds.
- Compare `throughputMBps` for the same range size. The tool uses decimal MB/s. The default range of 524,288 bytes is 512 KiB.
- Repeat the run to check variation. With the default 40 requests, the nearest-rank p99 is the single slowest request. Keep the raw JSON, including `environment` and `config`, with the revision.

These figures cover the local gateway. For delays when selecting a folder, [compare client folder checks](TOOLS-CLI-REFERENCE.md#compare-client-folder-checks) on generated archives. To investigate a visual hitch, repeat the [playable session](#confirm-a-playable-session) and compare the same camera movement. The [presentation check](TOOLS-CLI-REFERENCE.md#check-frame-delivery) can identify a stalled display from recorded counters.

## Optional maintainer checks

The `flywheel` tools check a specific Git remote configuration. They can fail in a contributor checkout even when all local tests pass. Leave your remotes unchanged for routine work.

- `npm run flywheel:doctor` checks Node, remotes, browser assets, tracked files and syntax. Syntax checks include `tools/*.mjs`, `lib/*.js`, `public/native/*.mjs`, `public/*.js`, `server.js` and `check.js`.
- `npm run flywheel` uses `--test-concurrency=12` when the suite has at least twelve files, probes a temporary gateway and checks the configured remotes. It writes a report and a history entry.
- `npm run flywheel:summary` reads the history and prints recent results.

See the [maintainer options](TOOLS-CLI-REFERENCE.md#maintainer-tools) for report paths and publication effects.

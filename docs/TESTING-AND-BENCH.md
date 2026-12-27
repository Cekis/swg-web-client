# Testing and Benchmarking

## Classic source checks

Install dependencies with `npm ci --ignore-scripts`. Run `npm test` to exercise the gateway and browser code on synthetic fixtures. Tests that need optional local data report a skip when it is absent.

After [setting up the compiler](../native/README.md#toolchain), check the exact build you intend to run.

```sh
npm run build:classic -- --check
npm run build:classic
npm run native:modules -- --glue native-app/SwgClient.mjs
SWG_TEST_LOADER="$PWD/native-app/SwgClient.mjs" node --test test/native-start-threads.test.js
npm run native:graph
```

The loader test exercises the generated worker-pool code under simulated failures. An actual play check starts with `npm run classic`. Select your game folder through the splash screen, sign in, verify world entry, open inventory, move and turn, then log out. Restart the gateway and confirm that the folder is remembered. These steps require your own files and a reachable server. Record the revision, browser, OS and build checksums with the result.

The gateway checks and loopback timings below do not measure rendering speed. The optional `flywheel` tools apply remote policies specific to their configured fork. A normal Classic build and test run uses no publishing tool.

## Verification tools

See the [native route](NATIVE.md), [architecture](ARCHITECTURE-64BIT.md), [isolation guide](SECURITY-ISOLATION.md) and [CLI reference](TOOLS-CLI-REFERENCE.md). See [NATIVE-MODULES.md](NATIVE-MODULES.md) for the 13-module `public/native/` reference. To select a software-only environment for CPU checks, use these settings in a separate shell.

```sh
export CUDA_VISIBLE_DEVICES=""
export HIP_VISIBLE_DEVICES=""
export LIBGL_ALWAYS_SOFTWARE=1
export __GLX_VENDOR_LIBRARY_NAME=mesa
```

## Command Index

| Command | Entrypoint | Mode | Purpose |
| --- | --- | --- | --- |
| `npm test` | `node --test --import ./test/real-tmpdir.mjs --test-isolation=process --test-concurrency=6 test/*.test.js` | Synthetic fixtures | Run all unit and integration tests. |
| `npm run flywheel` | `tools/flywheel-eval.mjs` | Writes scorecard | Run the four-gate CPU-only evaluator and record `latest.json` / `history.jsonl`. |
| `npm run flywheel:doctor` | `tools/flywheel-doctor.mjs` | Read-only | Run 7 fast health checks (Node, remotes, `/native/` assets, tokens, tracked files, syntax). |
| `npm run flywheel:summary` | `tools/flywheel-summary.mjs` | Read-only | Print a Markdown summary table of recent flywheel runs and `origin=no_push` status. |
| `npm run native:diag` | `tools/native-diag.mjs` | Read-only loopback | Probe `GET /native/status.json` and `GET /native/udp-stats.json` on `127.0.0.1`. |
| `npm run native:bench` | `tools/native-bench.mjs` | Synthetic loopback | Micro-benchmark `/native/` status, UDP stats, and 512 KiB archive range reads. |
| `npm run native:modules` | `tools/native-modules-check.mjs --strict` | Read-only | Audit all `public/native/*.mjs` modules, `OWN` routes, ESM imports, and `validateGraphV3()` / `validateGraphV4()`. |
| `npm run native:graph` | `tools/native-render-graph-summary.mjs --check` | Read-only | Summarize and validate `public/native/render-graph-v4.mjs` (passes, texture units, UBOs, VRAM, `validateGraphV4()`). |

Other `package.json` scripts (`npm start`, `npm run flywheel:ship`,
`npm run pins`) are covered in [TOOLS-CLI-REFERENCE.md](TOOLS-CLI-REFERENCE.md) and the root
[README.md](../README.md).

- `npm run native:summary` (`tools/native-repo-summary.mjs --check`) — zero-dependency, read-only CLI reporting deterministic Markdown or `--json` counts (`public/native/*.mjs`, `test/*.test.js`, `docs/*.md` links, `tools/*.mjs`, `native/platform/`–`native/replacement/` mirror pairs, and `OWN` routes). Flags: `--json`, `--check`, `--root <dir>`, `-h` / `--help`; exits `0` in `--check` mode only when docs are present with `0` broken links and `0` symlinks, all mirror pairs are valid with `0` symlinks, and all `OWN` routes exist as non-symlink regular files under a non-symlink `public/` (`1` on check failure, `2` on invalid args).

## Test Suites (`npm test`)

Run the full suite from the repository root with `npm test`, or isolate individual files with
`node --test test/<name>.test.js`. The `test/*.test.js` files use synthetic fixtures and
loopback services. Key suites added for the 64-bit native route, flywheel tooling, and UDP relay:

### Flywheel Tooling & Remote Safety

- `test/flywheel-doctor.test.js` — Node version, remote locks, `OWN` assets, forbidden patterns, tracked-file rules, and syntax checks.
- `test/flywheel-eval.test.js` — evaluator gates and scorecard generation.
- `test/flywheel-remotes.test.js` — `origin=no_push` and `fork` push URL enforcement (`tools/flywheel-remotes.mjs`).
- `test/flywheel-ship.test.js` — preflight, rebase, and fast-forward shipping guard logic (`tools/flywheel-ship.mjs`).
- `test/flywheel-summary.test.js` — history parsing, delta formatting, and Markdown output.
- `test/flywheel-tools-cli.test.js` — CLI flag and smoke checks across the flywheel tool scripts.

### Native Gateway, Security & Boot Contracts

- `test/native-app.test.js` — route enablement, security headers, allow-listing, cfg/archive ranges, and display contracts.
- `test/native-route-security.test.js` — loopback peer, `Host`, `Origin`, `Sec-Fetch-Site`, method, and traversal guards.
- `test/native-archive-ranges.test.js` — `X-SWG-Archive: range-v1`, 206/416/409/404 handling, and 512 KiB ceiling.
- `test/native-audioworklet-headers.test.js` — COOP/COEP/CORP isolation headers for AudioWorklet support.
- `test/native-own-assets.test.js` — `OWN` map entries in `lib/native-app.js` backed by regular files in `public/native/`.
- `test/native-config-matrix.test.js` — which settings files and arguments a start uses.
- `test/native-v29-boundary.test.js`, `test/native-v29-preview-cfg.test.js` — v2.9 boundary and preview config checks.
- `test/native-launch.test.js`, `test/native-status.test.js`, `test/native-snapshot.test.js` — launch contract, read-only status snapshot, and boot pinning.
- `test/native-boot-errors.test.js`, `test/native-boot-race.test.js`, `test/native-boot-telemetry.test.js` — boot failure paths, race guards, and telemetry allow-listing.
- `test/native-profile-lifecycle.test.js`, `test/native-memory64.test.js`, `test/native-full-boot-smoke.test.js` — per-edition `SWGUSERFS`/`IDBFS` lifecycle, memory64 metadata, and smoke boot.
- `test/native-adapter.test.js`, `test/native-historical.test.js`, `test/native-pins.test.js`, `test/generate-native-pins.test.js`, `test/native-pins-to-boot-e2e.test.js` — archive adapter, pin generation (`tools/generate-native-pins.mjs`), and pin-to-boot end-to-end checks.
- `test/native-haptics.test.js`, `test/native-haptics-bridge.test.js`, `test/native-haptics-readpads-guard.test.js`, `test/native-haptics-stress.test.js` — `public/native/haptics.mjs` rumble contract, `readPads` guard, and degenerate-pad stress tests.
- `test/native-screenshots.test.js` — `public/native/screenshots.mjs` bounded capture ring and download hook.
- `test/native-audio-zones.test.js`, `test/native-audio-zones-route.test.js` — `public/native/audio-zones.mjs` and its `/native/` route.
- `test/perf-rec-frame-recorder.test.js` — `public/native/perf.mjs` frame recorder (stats, engine block, frame split, delivery, cost) and the gateway's record allow-list.
- `test/native-render-graph-slots.test.js`, `test/native-render-graph-slots-route.test.js` — `public/native/render-graph-slots.mjs` and its `/native/` route.
- `test/native-render-graph-v3.test.js`, `test/native-render-graph-v3-route.test.js` — `public/native/render-graph-v3.mjs` schema `3.0.0` validator and `/native/native-render-graph-v3.mjs` route isolation/parity tests.
- `test/native-render-graph-v4.test.js`, `test/native-render-graph-v4-route.test.js` — `public/native/render-graph-v4.mjs` schema `4.0.0` validator (`0` warnings) and `/native/native-render-graph-v4.mjs` route isolation/parity tests.
- `test/native-frustum-hiz-cull.test.js`, `test/native-frustum-hiz-route.test.js` — `public/native/frustum-hiz-cull.mjs` and its `/native/` route.
- `test/native-modules-browser-safe.test.js`, `test/native-server-isolation.test.js` — browser-safe ESM contracts across `public/native/*.mjs` and native vs. legacy server isolation.
- `test/native-viewport.test.js` — viewport helper checks (for live headless layout checks, run `tools/check-native-viewport.mjs`).

### Diagnostics, Benchmarks & UDP Relay

- `test/native-diag.test.js` — loopback-only URL validation, payload validation, formatting, and exit codes for `tools/native-diag.mjs`.
- `test/native-bench.test.js` — argument parsing, quantile/throughput math, synthetic `runBench()`, and `--json` CLI output for `tools/native-bench.mjs`.
- `test/native-modules-check.test.js` — argument parsing, `OWN` map parsing, Node-only import/global scanning, `--strict` invariants, JSON output, and exit codes for `tools/native-modules-check.mjs`.
- `test/native-render-graph-summary.test.js` — argument parsing, deterministic Markdown/JSON output, `--preset`, `--check`, and exit codes for `tools/native-render-graph-summary.mjs`.
- `test/native-udp-stats.test.js` — `GET /native/udp-stats.json` counter schema and read-only behavior.
- `test/udp-relay.test.js`, `test/udp-relay-metrics.test.js`, `test/udp-relay-fuzz.test.js`, `test/udp-relay-strict-ip.test.js` — relay session handling, counters, framing fuzz tests, and strict loopback/RFC 1918 IP filtering.

## Flywheel Evaluator (`npm run flywheel`)

Runs `tools/flywheel-eval.mjs` with CPU-only environment overrides and enforces four gates:

1. `tests` — executes all `test/*.test.js` files via `node --test --test-isolation=process --test-concurrency=12` (capped to `min(12, max(1, files.length))`). Measured wall time dropped from `90.5 s` (`012036e`, 1,946 tests) / `43.2 s` (`964607a`, 1,956 tests) to `20.7–29.3 s` after `--test-concurrency=12` (`fcc9a88`); at `a8f4e52` the gate ran **2,024** tests (`2,013` pass, `0` fail, `11` skipped) in **`25.2 s`**.
2. `nativeProbe` — launches a temporary loopback `gateway()` with two synthetic game folders (`present: 'draw'`) and checks `/native/`, COOP/COEP headers, `userfs+idbfs` boot support, `#stage { height: 100vh; }`, `/native/config.json` (`edition: 'source'`, `profileNamespace`, plain arguments), and `/native/archive/manifest`, also after a change of the game folder.
3. `remotes` — runs `runGateRemotes()` from `tools/flywheel-remotes.mjs`.
4. `pins` — when `--indices` is provided, validates the file via `parsePins()` from `lib/native-app.js`.

Flags: `--report <file>` (default `.local/flywheel/latest.json`), `--reports <dir>`,
`--counts <file>`, `--indices <file>`. Each run appends a JSON line to
`history.jsonl` beside the report and exits `0` on pass, `1` on fail, `130` on `SIGINT`, or `143` on `SIGTERM`.

## Health Check (`npm run flywheel:doctor`)

Runs `tools/flywheel-doctor.mjs` (read-only) across 7 checks:

- `node` — Node.js major version `>=24`.
- `origin` — single `origin` push URL locked to `no_push`.
- `fork` — single `fork` push URL targeting `Akilleez-QA/swg-web-client`.
- `ownFiles` — every entry in the `OWN` map of `lib/native-app.js` exists as a regular non-symlink file in `public/`.
- `forbiddenTokens` — verifies forbidden DOM/CSS patterns are absent from `public/native/boot.mjs` and `public/native/native.css`.
- `trackedFiles` — scans `git ls-files` for tracked archives (`.tre`/`.toc`), keys/certs, `.env`, SSH private keys, and local secret/config files.
- `syntax` — runs `node --check` on `tools/*.mjs`, `lib/*.js`, `public/native/*.mjs`, and `public/*.js` (recursively, rejecting symlinked target files and symlinked directories), plus `server.js` and `check.js` (`SYNTAX_FILES`).

Flags: `--json`, `--root <dir>`. Exit codes: `0` (all checks pass), `1` (any failure or usage error), `130` on `SIGINT`, or `143` on `SIGTERM`.

## History Summary (`npm run flywheel:summary`)

Runs `tools/flywheel-summary.mjs` (read-only) and emits a Markdown summary containing the current
`origin=no_push` guard status, run window, test-count growth delta, latest result, and a per-commit
table.

Flags: `--history <path>` (default `.local/flywheel/history.jsonl`), `--limit <n>` (`0` = all,
default `10`), `--repo <path>`, `-h` / `--help`. Exit codes: `0` (success), `1` (missing history,
invalid JSONL, or usage error), `130` on `SIGINT`, or `143` on `SIGTERM`.

## Loopback Diagnostics (`npm run native:diag`)

Zero-dependency, read-only diagnostic CLI (`tools/native-diag.mjs`) that queries
`GET /native/status.json` and `GET /native/udp-stats.json` in parallel against a running loopback
gateway. Raw URL validation rejects non-loopback hosts, shorthand IPs, credentials, extra paths,
query strings, redirects, and non-HTTP schemes.

```sh
npm run native:diag -- --port 8787
node tools/native-diag.mjs --url http://127.0.0.1:8787 --json --timeout 3000
```

Flags: `--url <origin>` (default `http://127.0.0.1:8787`), `--port <port>` (mutually exclusive with
`--url`), `--json`, `--timeout <ms>` (`100`–`60000`, default `3000`), `-h` / `--help`.
Exit codes: `0` (both endpoints valid), `1` (endpoint unreachable, non-200, or invalid payload),
`2` (invalid CLI arguments or refused URL).

## Loopback Micro-Benchmark (`npm run native:bench`)

Zero-dependency, CPU-only micro-benchmark (`tools/native-bench.mjs`) that starts a temporary
`gateway()` instance backed by synthetic pinned fixture archives (`sku0_client.toc`,
`data_00.tre` sized `4 × archiveBytes`), warms a keep-alive loopback `http.Agent`, verifies
payloads during warmup, times requests with `process.hrtime.bigint()`, and cleans up all temporary
files in `finally`.

```sh
npm run native:bench
npm run native:bench -- --iterations 40 --warmup 5 --archive-bytes 524288 --json
```

Flags: `--iterations <n>` (`1`–`5000`, default `40`), `--warmup <n>` (`0`–`500`, default `5`),
`--archive-bytes <n>` (`1`–`524288`, default `524288` / 512 KiB), `--format table|json` (default
`table`), `--json`, `-h` / `--help`. Exit codes: `0` (success), `1` (runtime error), `2` (usage
error), `130` on `SIGINT`, or `143` on `SIGTERM`. Reports decimal MB/s (`bytesTotal / 1e6 / seconds`) and nearest-rank `min`/`p50`/`p95`/
`p99`/`max` latency in milliseconds.

### Verified Loopback Benchmark Figures

Reference CPU-only loopback run (`node tools/native-bench.mjs`, Node `v26.13.1`, `linux/x64`,
`iterations=40`, `warmup=5`, `archiveRange=524288 B`, `total=220.4 ms`):

| Endpoint | Bytes / Req | Reqs | MB/s | p50 ms | p95 ms | p99 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `GET /native/status.json` | 262 | 40 | 0.179 | 1.261 | 2.904 | 4.658 |
| `GET /native/udp-stats.json` | 113 | 40 | 0.386 | 0.270 | 0.386 | 0.707 |
| `GET /native/archive/<id>` | 524288 | 40 | **246.120** | 1.353 | 4.897 | 13.075 |

The 512 KiB archive range read (`X-SWG-Archive: range-v1`, rotating across 4 chunks) sustains
**246 MB/s** (`246.120 MB/s`) over loopback keep-alive with a `1.353 ms` median latency. Numbers
reflect synthetic local gateway overhead only and do not measure real disk I/O, WebAssembly
execution, or GPU rendering.

## Native Modules Audit (`npm run native:modules`)

Zero-dependency, strictly read-only CLI (`tools/native-modules-check.mjs`, invoked with `--strict`
by `npm run native:modules`) that audits all `public/native/*.mjs` helper modules against the `OWN`
map in `lib/native-app.js`. For each module it verifies `OWN` route registration, strips comments
while preserving string literals and line numbers, rejects Node-only patterns (`node:*`,
`require(`, `process.env`, `Buffer`), dynamically imports the module only when UTF-8 is valid, it is registered in `OWN`, and it has zero Node-only findings, runs `validateGraphV3()` /
`validateGraphV4()` when exported (requiring array `errors`/`warnings`), and reports byte sizes, export counts, SHA-256 hashes, warnings, and errors.

```sh
npm run native:modules
node tools/native-modules-check.mjs --json --strict
node tools/native-modules-check.mjs --root <dir>
```

Flags: `--json`, `--strict`, `--glue <file>` (also `--glue=<file>`, checks generated `SwgClient.mjs` `EM_ASM` arguments), `--root <dir>` (also `--root=<dir>`, default parent of `tools/`),
`-h` / `--help`. With `--strict`, empty `public/native/`, orphan `OWN` routes targeting missing
`public/native/*.mjs` files, duplicate `OWN` routes for the same target, and non-`text/javascript`
MIME types fail the audit (`validateGraphV3()` warnings remain non-fatal when `ok === true` and
`errors` is empty). Exit codes: `0` (all checks pass, or `-h` / `--help`), `1` (audit failure or
runtime error), `2` (invalid CLI arguments).

On the current 13-module set documented in [NATIVE-MODULES.md](NATIVE-MODULES.md), `npm run
native:modules` passes `13/13` modules with `1` non-fatal `validateGraphV3` `resource-alias` warning
on `P06_Clouds_NightSky` unit `0`.

## Render Graph v4 Summary (`npm run native:graph`)

Zero-dependency, strictly read-only CLI (`tools/native-render-graph-summary.mjs`, invoked with
`--check` by `npm run native:graph`) that inspects `public/native/render-graph-v4.mjs` (schema
`4.0.0`) and emits deterministic Markdown or JSON summaries of passes, texture units, UBO slots,
VRAM tiers, and `validateGraphV4()` status.

```sh
npm run native:graph
node tools/native-render-graph-summary.mjs --check --json --preset 4k
```

Flags: `--json`, `--preset 1080p|1440p|4k`, `--check`, `--root <dir>`, `-h` / `--help`.
Exit codes: `0` (success, and in `--check` mode `validateGraphV4().ok === true` with `0`
warnings), `1` (missing module, runtime error, or `--check` failure), `2` (invalid CLI
arguments). On the current `render-graph-v4.mjs`, it reports `23` passes (`10` required, `13`
optional), `16` texture units, `24/24` UBO slots (`36` active blocks, `8,016 B`), and `32`
VRAM targets (`1080p` `299.40 MiB`, `1440p` `448.06 MiB`, `4k` `872.80 MiB`) with `0`
errors and `0` warnings.

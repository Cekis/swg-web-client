# `tools/*.mjs` CLI Reference

For a normal Classic checkout, follow [Build Classic](../native/README.md). The build and launcher have their own entry points outside `tools/`.

- `npm run build:classic -- --check` runs the Linux toolchain and layout checks without compiling. `npm run build:classic` runs `node native/build-classic.mjs` to build the matching Memory64 pair, `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm`. The build defaults to eight jobs. Set `JOBS` to a positive integer to change it.
- `npm run classic` runs `node server.js --native-app native-app`. Open the root address it prints, choose the game folder and sign in. `npm start` runs `node server.js` and needs `SWG_NATIVE_APP` or an explicit `--native-app` argument to serve Classic.
- `npm test` runs the local test suite with `--test-concurrency=6`. Building, running and testing Classic require no fork publishing setup.

This reference covers all 18 scripts under `tools/`, including the imported helpers. The table lists npm aliases, exit codes and what each tool writes.

For related guides see [TESTING-AND-BENCH.md](TESTING-AND-BENCH.md),
[NATIVE.md](NATIVE.md),
[NATIVE-MODULES.md](NATIVE-MODULES.md), [SECURITY-ISOLATION.md](SECURITY-ISOLATION.md), and
[README.md](../README.md).

## Runtime Environment

Use Node.js `>=24` as declared in [package.json](../package.json). The diagnostics and synthetic checks can run CPU-only. For a shell dedicated to these checks, use the following settings.

```sh
export CUDA_VISIBLE_DEVICES=""
export HIP_VISIBLE_DEVICES=""
export LIBGL_ALWAYS_SOFTWARE=1
export __GLX_VENDOR_LIBRARY_NAME=mesa
```

`flywheel-doctor.mjs`, `flywheel-eval.mjs`, and `flywheel-ship.mjs` automatically inject these
four variables into child processes they spawn.

## Quick-Reference Matrix

| Script | `npm` Alias | Exit Codes | Mutation Guarantee | Purpose |
| --- | --- | --- | --- | --- |
| `tools/activity-graphic.mjs` | *(none — library)* | N/A | Read-only | Offline SVG report renderer used by `flywheel-activity.mjs`. |
| `tools/check-native-presentation.mjs` | *(none)* | `0`, `1`, `2` | Read-only | Offline diagnostic catching stalled gameplay presentation from timestamped display counters. |
| `tools/check-native-viewport.mjs` | *(none)* | `0`, `1` | Temp-only | Headless Chromium layout/viewport regression for `/native/`. |
| `tools/flywheel-activity.mjs` | *(none)* | `0`, `1` | Read-only | Offline git activity timeline report (aggregate counters only). |
| `tools/flywheel-doctor.mjs` | `npm run flywheel:doctor` | `0`, `1` | Read-only | 7-check fork health probe (Node, remotes, `OWN`, tokens, tracked files, syntax). |
| `tools/flywheel-eval.mjs` | `npm run flywheel` | `0`, `1`, `130`, `143` | Writes report | 4-gate CPU-only evaluator; writes scorecard JSON and appends `history.jsonl`. |
| `tools/flywheel-remotes.mjs` | *(none — library)* | N/A | Read-only | Internal ESM helper exporting `runGateRemotes(repoRoot)`. |
| `tools/flywheel-ship.mjs` | `npm run flywheel:ship` | `0`, `1` | Mutating (git/net/report) | Guarded commit, rebase, eval, and fast-forward push to `fork`. |
| `tools/flywheel-summary.mjs` | `npm run flywheel:summary` | `0`, `1` | Read-only | Markdown summary table of `history.jsonl` and `origin=no_push` guard status. |
| `tools/generate-native-pins.mjs` | `npm run pins` | `0`, `1` | Writes `--out-*` only | Generate and validate the `indices.json` pin sidecar. |
| `tools/launcher.mjs` | *(none — Windows .cmd files)* | `0`, `1`, `2` | Mixed (see details) | Start, stop and game-folder shortcuts for the Windows package without PowerShell scripts. |
| `tools/native-bench.mjs` | `npm run native:bench` | `0`, `1`, `2`, `130`, `143` | Temp-only | Synthetic loopback micro-benchmark for `/native/` routes and range reads. |
| `tools/native-browser.mjs` | *(none — library)* | N/A | Read-only | Private Chromium control-pipe helper (no debugging port). |
| `tools/native-diag.mjs` | `npm run native:diag` | `0`, `1`, `2` | Read-only | Loopback probe for `GET /native/status.json` and `GET /native/udp-stats.json`. |
| `tools/native-environment-fixture.mjs` | *(none — library)* | N/A | Read-only | Synthetic WebAssembly memory fixture shared by module and Chromium tests. |
| `tools/native-modules-check.mjs` | `npm run native:modules` (`--strict`) | `0`, `1`, `2` | Read-only | Audit `public/native/*.mjs` against `OWN`, browser safety, imports, and graph checks. |
| `tools/native-render-graph-summary.mjs` | `npm run native:graph` (`--check`) | `0`, `1`, `2` | Read-only | Deterministic summary and `validateGraphV4()` gate for `render-graph-v4.mjs`. |
| `tools/native-repo-summary.mjs` | `npm run native:summary` (`--check`) | `0`, `1`, `2` | Read-only | Deterministic repository counts, doc link check, mirror parity, and `OWN` summary. |

**Alias count:** 10 of 18 scripts are wired in [package.json](../package.json). The remaining 8
comprise the Windows launcher, activity report, two display checks and four imported helpers.

### Exit Code Conventions

- `0` — Success, `--help` output, or all enabled checks/gates passed.
- `1` — Check/gate failure, missing or invalid input file, network/HTTP error, or runtime error.
  Scripts without a dedicated usage exit code also return `1` on argument errors.
- `2` — Usage error for the native diagnostic, benchmark and audit commands. The presentation checker also returns `2` for input errors. The Windows launcher returns `2` on unsupported platforms or unknown subcommands.
- `130` and `143` indicate interruption by `SIGINT` or `SIGTERM` in the evaluator and benchmark.

---

## Flywheel & Remote Safety

The doctor, evaluator and publisher check a maintainer fork's remote configuration. They can fail in a normal contributor checkout. Use the [local commands](#common-contributor-workflows) for routine Classic work.

### `tools/flywheel-activity.mjs`

Read local Git history and write aggregate activity to stdout as JSON or a self-contained SVG from `tools/activity-graphic.mjs`. No files are changed. The default interval runs from the web client baseline through `HEAD`.

- `--from <commit>` excludes the starting commit. `--to <commit>` includes the ending commit. Use `HEAD` or 7–40 hexadecimal digits.
- `--svg` selects SVG output. `-h` and `--help` show usage.
- Exit `0` indicates success or help. Exit `1` indicates an argument, history or reporting error.

### `tools/flywheel-doctor.mjs`

- **Alias:** `npm run flywheel:doctor`
- **Purpose:** Fast CPU-only health check across 7 invariants:
  1. `node` — Node.js major version `>=24`.
  2. `origin` — Single `origin` push URL locked to `no_push`.
  3. `fork` — Single `fork` push URL matching `Akilleez-QA/swg-web-client` (HTTPS, `git@`, or `ssh://`).
  4. `ownFiles` — Every `OWN` entry in `lib/native-app.js` exists as a regular non-symlink file in `public/`.
  5. `forbiddenTokens` — Forbidden DOM/CSS patterns are absent from `public/native/boot.mjs` and `public/native/native.css`.
  6. `trackedFiles` — Scans `git ls-files -z` for tracked `.tre`/`.toc`, keys/certs, `.env`, SSH private keys, and local config/secret JSON files.
  7. `syntax` — Runs `node --check` (concurrency 8) on `tools/*.mjs`, `lib/*.js`, `public/native/*.mjs`, `public/*.js`, `server.js`, and `check.js`.
- **Flags:**
  - `--json` — Emit structured JSON report instead of text.
  - `--root <dir>` — Override repository root (default: parent of `tools/`).
  - *(No `-h`/`--help` flag; unrecognized flags fail.)*
- **Exit codes:** `0` if all 7 checks pass; `1` if any check fails or on argument/runtime error.
- **Mutation guarantee:** **Strictly read-only.** Performs filesystem reads, read-only `git` queries, and `node --check` only.
- **Notes:** Also exports individual check functions and `runDoctor()` for programmatic use and tests.

### `tools/flywheel-eval.mjs`

- **Alias:** `npm run flywheel`
- **Purpose:** Four-gate CPU-only evaluator for the fork:
  1. `tests` — Runs all `test/*.test.js` files via `node --test --test-isolation=process --test-concurrency=12` (capped to `min(12, files.length)`).
  2. `nativeProbe` — Starts a temporary loopback `gateway()` with two synthetic game folders (`present: 'draw'`) and verifies `/native/` (`200`, COOP/COEP headers), `/native/native-boot.mjs` (`userfs+idbfs`), `/native/native.css` (`#stage { height: 100vh; }`), `/native/config.json`, `/native/archive/manifest`, range reads, and the isolation of a folder change and back (a retired boot ID returns `409`).
  3. `remotes` — Calls `runGateRemotes()` from `tools/flywheel-remotes.mjs`.
  4. `pins` — Validates `--indices` via `parsePins()` from `lib/native-app.js` when supplied.
- **Flags** (all require a value; duplicate, unknown, and positional arguments are rejected before running tests; no `-h`/`--help`):
  - `--report <file>` — Scorecard JSON output path (default: `.local/flywheel/latest.json`).
  - `--reports <dir>` — Optional directory whose report subdirectories are tallied for `.patch`, script, and report file counts.
  - `--counts <file>` — Optional JSON file of parity counts attached verbatim to the scorecard.
  - `--indices <file>` — Optional `indices.json` manifest to validate in the `pins` gate.
- **Exit codes:** `0` when all 4 gates pass; `1` if any gate fails or on invalid arguments/missing pin files/runtime error; `130` on `SIGINT`; `143` on `SIGTERM`.
- **Mutation guarantee:** **Writes report files only.** Rejects symlinked `--report`/`history.jsonl` parent directories before and after running gates, enforces regular-file strict UTF-8 reads `<= 8 MiB` (parsing `--counts` with `parseUniqueJson()`), and strips `NODE_TEST_CONTEXT`, `NODE_OPTIONS`, `NODE_PATH`, `LD_PRELOAD`, and `LD_LIBRARY_PATH` when spawning tests. Creates parent directories for `--report`, writes the JSON scorecard, and appends one JSON line to `history.jsonl` beside `--report`. Temporary `nativeProbe` fixtures are created under the OS temp dir and deleted in `finally`. Does not modify tracked repository files.

### `tools/flywheel-remotes.mjs`

- **Alias:** *(none — library module imported by `flywheel-eval.mjs` and `flywheel-summary.mjs`)*
- **Purpose:** Exports `runGateRemotes(repoRoot)`, which inspects `HEAD`, the current branch, and every effective git push URL (including secondary push URLs) via `git remote get-url --push --all`. Returns only classifications (`fork`, `disabled`, `other`, `invalid`) and never exposes raw remote URLs. Sets `ok: true` iff `HEAD` and a branch name exist, at least one target classifies as `fork` (`Akilleez-QA/swg-web-client`), and every target classifies as `fork` or `disabled` (`no_push`).
- **Flags:** None (not a standalone CLI).
- **Exit codes:** N/A (callers map `ok` to their own exit code).
- **Mutation guarantee:** **Strictly read-only.** Runs local read-only `git` commands only.

### `tools/flywheel-ship.mjs`

- **Alias:** `npm run flywheel:ship`
- **Purpose:** Guarded commit, rebase, eval, and fast-forward publish helper for `Akilleez-QA/swg-web-client`.
  1. Verifies `fork` has a single HTTPS push URL matching `https://github.com/Akilleez-QA/swg-web-client` (optional `.git`), and that `origin`, if present, is locked to `no_push`.
  2. If the working tree is dirty, requires a commit message, blocks if any unstaged or untracked files exist, runs `git diff --cached --check`, and commits staged changes.
  3. Fetches `fork`, rebases onto `fork/main` when needed (aborting cleanly on conflict), runs `tools/flywheel-eval.mjs` and pushes the evaluated commit ID to `fork/main` by fast-forward. Only after the push succeeds does it update the local tracking branch `local/akilleez-flywheel`.
  4. Retries up to 3 attempts (fetch + rebase + re-eval) on non-fast-forward race rejections.
- **Flags:**
  - `-m <message>` or `--message <message>` — Required when the working tree has staged changes to commit; optional on a clean checkout. *(Duplicate `-m`/`--message`, unknown flags such as `--dry-run`, positional arguments, and empty/whitespace-only message values fail with exit `1`.)*
- **Exit codes:** `0` after the push; `1` on remote guard violation, dirty tree without message, unstaged/untracked files, diff-check failure, rebase conflict, eval failure, push failure after 3 attempts or a local branch update failure after a successful push.
- **Mutation guarantee:** **Mutating (git + network + eval report).** Commits staged changes (when dirty), fetches/rebases, invokes `flywheel-eval.mjs` (writes `.local/flywheel/latest.json` and `history.jsonl`), pushes to `fork` and updates `local/akilleez-flywheel`. Never pushes to `origin` or when evaluation fails.
- **Note:** Unlike `flywheel-remotes.mjs` and `flywheel-doctor.mjs` (which also accept SSH URLs), `flywheel-ship.mjs` requires an **HTTPS** `fork` push URL.

### `tools/flywheel-summary.mjs`

- **Alias:** `npm run flywheel:summary`
- **Purpose:** Prints a Markdown summary of recent flywheel runs from `history.jsonl`, including live `origin=no_push` and `runGateRemotes()` guard status, run window, test-count growth deltas (window and overall), latest status, and a per-commit results table. Also exports parsing and formatting helpers.
- **Flags** (supports `--flag value` and `--flag=value`):
  - `--history <path>` — Path to `history.jsonl` (default: `.local/flywheel/history.jsonl` under `--repo`).
  - `--limit <n>` — Show last `n` runs (`0` = all; default: `10`). Must be a non-negative integer.
  - `--repo <path>` — Git repository directory for guard status (default: repository root).
  - `-h`, `--help` — Print usage and exit `0`.
- **Exit codes:** `0` on success or `--help`; `1` on invalid arguments, missing history file, malformed JSON/non-object lines, or runtime error.
- **Mutation guarantee:** **Strictly read-only.** Reads `history.jsonl` and runs read-only `git` queries; writes only to stdout/stderr.

---

## Native Diagnostics, Benchmarks & Audits

### `tools/native-bench.mjs`

- **Alias:** `npm run native:bench`
- **Purpose:** Zero-dependency CPU-only loopback micro-benchmark for native gateway routes. Spins up a temporary synthetic `gateway()` with a synthetic pinned TOC and TRE, warms keep-alive HTTP connections, and measures latency (`min`, `p50`, `p95`, `p99`, `max` ms) and decimal `MB/s` throughput for `GET /native/status.json`, `GET /native/udp-stats.json`, and `GET /native/archive/<id>`. Each archive request reads one range, rotating among four offsets.
- **Flags** (supports `--flag value` and `--flag=value`):
  - `--iterations <n>` — Timed requests per endpoint (`1–5000`, default: `40`).
  - `--warmup <n>` — Untimed warmup requests per endpoint (`0–500`, default: `5`).
  - `--archive-bytes <n>` — Range read size in bytes (`1–524288`, default: `524288` / `MAX_RANGE`).
  - `--format <table|json>` — Output format (default: `table`).
  - `--json` — Shorthand for `--format json`.
  - `-h`, `--help` — Print usage and exit `0`.
- **Exit codes:** `0` on success or `--help`; `2` on argument parsing/bounds errors; `1` on runtime, HTTP, or fixture errors. Interruptions return `130` or `143`.
- **Mutation guarantee:** **Temp-only mutation.** Creates a temporary fixture directory under the OS temp dir, binds an ephemeral `127.0.0.1` port, and destroys the HTTP keep-alive pool, server, and temp directory in `finally`. Never modifies repository or game files.

### `tools/native-diag.mjs`

- **Alias:** `npm run native:diag`
- **Purpose:** Zero-dependency loopback diagnostic probe for a running SWG gateway. Rejects any origin that does not strictly match `http://127.0.0.1:<port>` (blocking DNS names, shorthand/hex/decimal IPs, credentials, paths, queries, fragments, non-HTTP schemes, and 3xx redirects). Queries `GET /native/status.json` and `GET /native/udp-stats.json` concurrently (`<=64 KiB` JSON responses, strict field/token validation) and prints a concise text summary or JSON.
- **Flags** (supports `--flag value` and `--flag=value`):
  - `--url <origin>` — Loopback origin (default: `http://127.0.0.1:8787`; mutually exclusive with `--port`).
  - `--port <port>` — Loopback port `1–65535` on `127.0.0.1` (mutually exclusive with `--url`).
  - `--json` — Print structured JSON instead of text summary.
  - `--timeout <ms>` — Per-request timeout in ms (`100–60000`, default: `3000`).
  - `-h`, `--help` — Print usage and exit `0`.
- **Exit codes:** `0` when both endpoints return valid `200` JSON (or on `--help`); `1` on HTTP/network/timeout/schema error; `2` on invalid/mutually-exclusive arguments or disallowed origin.
- **Mutation guarantee:** **Strictly read-only.** Issues two loopback HTTP `GET` requests only; zero filesystem writes and zero external network access.

### `tools/native-modules-check.mjs`

- **Alias:** `npm run native:modules` (wired with `--strict`)
- **Purpose:** Zero-dependency audit of all `public/native/*.mjs` helper modules. Checks:
  - Registration in the `OWN` map of `lib/native-app.js` (single route per file, MIME type `text/javascript`).
  - Absence of Node-only imports/globals outside comments (`node:*`, `require(`, `process.env`, `Buffer`).
  - Dynamic ESM import health, export list/count, byte size, and SHA-256 digest.
  - Self-verification by invoking `validateGraphV3()` and/or `validateGraphV4()` whenever a module exports them.
- **Flags** (supports `--flag value` and `--flag=value`):
  - `--json` — Print structured JSON report.
  - `--strict` — Promote empty directory, orphan `OWN` routes, MIME mismatches, and duplicate route mappings from warnings to errors.
  - `--glue <file>` — Check generated `SwgClient.mjs` `EM_ASM` arguments without running the client.
  - `--root <dir>` — Override repository root (default: parent of `tools/`).
  - `-h`, `--help` — Print usage and exit `0`.
- **Exit codes:** `0` when audit passes (or on `--help`); `1` on audit errors or missing `lib/native-app.js` / `public/native/`; `2` on invalid/unknown/unexpected arguments.
- **Mutation guarantee:** **Strictly read-only.** Reads files, dynamically imports local `.mjs` modules, and invokes read-only validator functions; zero filesystem writes.

### `tools/native-render-graph-summary.mjs`

- **Alias:** `npm run native:graph` (wired with `--check`)
- **Purpose:** Zero-dependency inspector and validation gate for `public/native/render-graph-v4.mjs`. Emits deterministic Markdown (default) or JSON summaries covering passes, texture units, UBO slots (`0..23`), VRAM tiers (`1080p`, `1440p`, `4k`), module byte size and SHA-256, and `validateGraphV4()` results.
- **Flags** (supports `--flag value` and `--flag=value`):
  - `--json` — Print deterministic JSON summary.
  - `--preset <tier>` — Filter VRAM breakdown and target table to one tier: `1080p`, `1440p`, or `4k`.
  - `--check` — Gate mode: exit `0` only if `validateGraphV4().ok === true && warnings.length === 0`.
  - `--root <dir>` — Override repository root (default: parent of `tools/`).
  - `-h`, `--help` — Print usage and exit `0`.
- **Exit codes:** `0` on success (or `--help`), and under `--check` only when validation passes with `0` errors and `0` warnings; `1` on `--check` failure, missing module/preset, or runtime error; `2` on invalid/unknown/unexpected arguments.
- **Mutation guarantee:** **Strictly read-only.** Imports and validates `public/native/render-graph-v4.mjs` in memory; zero filesystem writes.

### `tools/native-repo-summary.mjs`

- **Alias:** `npm run native:summary` (wired with `--check`)
- **Purpose:** Zero-dependency repository metrics and parity check for the local checkout. Reports deterministic Markdown (default) or JSON for:
  - `public/native/*.mjs` module count and file list.
  - `test/*.test.js` suite count.
  - `docs/*.md` count, UTF-8 validity, and broken relative markdown link scan (ignoring code blocks, external `http(s)`/`mailto:`, and `#anchor` links).
  - `tools/*.mjs` script count and file list.
  - `native/platform/`–`native/replacement/` mirror pair count and byte/comment-only drift status.
  - `lib/native-app.js` `OWN` route count, MIME types, and backing file existence.
- **Flags** (supports `--root value` and `--root=value`):
  - `--json` — Print deterministic JSON summary.
  - `--root <dir>` — Override repository root (default: parent of `tools/`).
  - `--check` — Gate mode: exit `0` iff `docs/` is present, `brokenDocLinks === 0`, `mirrorPairs.valid === true`, and `OWN` routes are present with zero missing targets.
  - `-h`, `--help` — Print usage and exit `0`.
- **Exit codes:** `0` on success (or `--help`), and under `--check` only when docs, mirror, and `OWN` route checks pass; `1` on `--check` failure, missing root directory, or runtime error; `2` on invalid/unknown/unexpected arguments.
- **Mutation guarantee:** **Strictly read-only.** Reads local repository files only; zero filesystem writes and zero network calls.

---

## Assets, Pin Generation & Browser Regression

### `tools/check-native-presentation.mjs`

Run `node tools/check-native-presentation.mjs < samples.json` on a continuous gameplay window
that you have confirmed separately. Supply a JSON array of `[timestamp, screenSnapshot]` pairs
from one active display, up to 1 MiB and 10,000 samples. Use milliseconds or UTC timestamps
with millisecond precision. Sample every five seconds for at least 15 seconds. Exclude loading,
resizes and restarts.

The command returns a JSON summary. Exit `0` requires the shown count to advance without new
display errors, gaps over 7.5 seconds or a sampled stall of 10 seconds or more. Exit `1` means
the measurement failed or was insufficient. Exit `2` indicates unreadable, malformed or
oversized input, a 15-second stdin timeout or unexpected arguments. This check measures delivery only. Inspect the actual frames for image quality.

### `tools/check-native-viewport.mjs`

- **Alias:** *(none — opt-in script run directly with `node`)*
- **Purpose:** Opt-in headless Chromium layout and viewport regression against a synthetic `/native/` gateway. Tests both `present: 'canvas'` and `present: 'draw'` across DPRs `1`, `1.25`, `1.5`, and `2` (8 cases), verifying zero scrollbars, exact canvas/status heights, canvas focus, hit-testing, wheel/`PageDown` suppression, live resize, and exit state restoration. Connects via a private `--remote-debugging-pipe` with `--disable-gpu`, `--mute-audio`, and loopback-only host resolver rules (`MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`). Requires no game install, native binary, or player data.
- **Flags:**
  - `--chromium <abs-path>` — Required. Must be the sole option (`process.argv.length === 4`) and an absolute path to a headless Chromium executable.
- **Exit codes:** `0` if all 8 checks print `PASS`; `1` (uncaught error/assertion) on invalid args, timeout (10 s per CDP command), Chromium exit, or failed layout check.
- **Mutation guarantee:** **Temp-only mutation.** Creates a temporary directory under the OS temp dir (mock `app/SwgClient.mjs`, empty `empty/`, Chromium `--user-data-dir`), binds an ephemeral `127.0.0.1` port, closes Chromium, and removes the temp directory in `finally`.

### `tools/generate-native-pins.mjs`

The `npm run pins` command writes a reference list for [archive diagnostics](NATIVE.md#create-the-archive-list). You can play without one. [Normal startup](NATIVE.md#choose-the-client-for-your-server) follows the selected installation’s own `client.cfg` and local `.cfg` and `.inc` includes. Keep server patches with the local client that uses them. A login target alone supplies no patch files.

For a reference list, set `GAME_DIR` to your game installation and run this command after building Classic.

```sh
npm run pins -- --stock-dir "$GAME_DIR" --out-indices "./native-app/indices.json"
```

Choose either `--stock-dir` or `--base-indices`, then specify the output file. Each option requires a value. Unknown or repeated flags fail.

- `--stock-dir <game-dir>` starts at `client.cfg`. Only declarations reachable through the six stock names count. The other five are `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg` and `user.cfg`. A custom include such as `custom.cfg` or a server’s `.inc` file cannot contribute mounts or change the scanner’s priority limit. A patch mounted there can still load during normal play.
- `--base-indices <file>` validates an existing list with `parsePins()`. It retains the supplied `stock` and `source` roles regardless of filename. It can validate the list without reading the game archives.
- `--hash-dir <game-dir>` optionally streams the files from a flat game folder, checks them against the input pins and adds `fileSha256` hashes.
- `--out-indices <file>` is required. The tool writes only this file and refuses to overwrite an input archive or a symlinked output target.

The directory scanner needs at least one `searchTOC` mount. It accepts flat `.toc` and `.tre` names that meet the [archive schema](NATIVE-HTTP-API.md#archive-protocol-nativearchive). On non-Windows systems use lowercase archive names. The last `maxSearchPriority` in the stock include order applies (default 20). A direct mount above that limit stops the scan. During ordinary startup, the gateway skips mounts above the client’s own limit.

The scanner assigns `stock` to directly mounted retail names and `source` to other direct mounts. A member inherits its table’s role. If both groups reference the same archive, `stock` wins. These labels group pin rows and do not control a server’s choice of archive names.

The scanner hashes whole TOCs and the 36-byte headers of their TRE members. A directly mounted TRE also gets an index hash. A member mounted directly stays one row with its direct priority. Members reached only through a TOC have `priority: null`. The scanner omits unreferenced files.

A list must contain 1–512 unique archive names and fit in 512 KiB. Archive sizes are 36 to 2,147,483,647 bytes. A whole TOC can be at most 16 MiB and a direct TRE index at most 8 MiB. Exit `0` means the list was validated and written. Exit `1` covers argument errors, missing or linked archives, duplicate direct mounts, unreachable priorities, invalid archive formats or bounds, validation errors and write failures.

### `tools/launcher.mjs`

The Windows shortcuts run this script with `runtime\node.exe` or `node.exe` on `PATH`. There is no npm alias. The port comes from `SWG_WEB_PORT` or `config.webPort` in `package.json` (default 8787).

- **Start Web Client.cmd** runs `start`. It checks `GET /api/target`, reuses a running gateway from this copy and refuses a listener identified as another copy. Otherwise it launches `server.js` in the background, records the PID and port in `runtime/launcher.json` and captures errors in `runtime/launcher-errors.log`. It adds `--native-app` when `native-app/` and both `SwgClient.mjs` and `SwgClient.wasm` are present as a real directory and regular files. It prints the native address when available and always opens the root page for folder choice, server and sign-in.
- **Stop Web Client.cmd** runs `stop`. It verifies that the saved process owns the listening port and is `node.exe` before stopping it and removing the state file.
- **Set Game Folder.cmd** runs `folder` while the gateway is stopped. Paste a folder path or press Enter to open the picker. The launcher validates and saves the selection using the same gateway code as the browser.

Exit `0` means the requested step succeeded or there was no recorded gateway to stop. Exit `1` indicates failure. Exit `2` indicates an unsupported platform or unknown subcommand.

---

## Common Contributor Workflows

Run local checks from the repository root.

```sh
npm run native:modules
npm run native:graph
npm run native:summary
npm test
```

After [building Classic](../native/README.md), check the generated JavaScript and measure the synthetic gateway. The benchmark supplies its own temporary archives.

```sh
npm run native:modules -- --glue ./native-app/SwgClient.mjs
npm run native:bench -- --iterations 100 --json
```

To check a running gateway, start `npm run classic` in another terminal. Use its printed port if different from 8787.

```sh
npm run native:diag -- --port 8787 --json
```

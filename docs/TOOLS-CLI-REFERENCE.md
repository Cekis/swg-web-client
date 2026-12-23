# `tools/*.mjs` CLI Reference

Contributor-facing reference for all 26 scripts under `tools/` in `Akilleez-QA/swg-web-client`.
Covers each script's purpose, `package.json` alias (when wired), CLI flags, exit codes, and
read-only vs. mutation guarantee.

For related guides see [TESTING-AND-BENCH.md](TESTING-AND-BENCH.md),
[NATIVE.md](NATIVE.md),
[NATIVE-MODULES.md](NATIVE-MODULES.md), [SECURITY-ISOLATION.md](SECURITY-ISOLATION.md), and
[README.md](../README.md).

## Runtime Environment

All scripts target Node.js `>=24` (declared in [package.json](../package.json)) and are intended
to run strictly CPU-only:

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
| `tools/check-hd-stock-overlap.mjs` | *(none)* | `0`, `1`, `2` | Read-only | Fail when any HD TRE5 pack ships an unchanged copy of a stock SWG archive member. |
| `tools/check-native-presentation.mjs` | *(none)* | `0`, `1`, `2` | Read-only | Offline diagnostic catching stalled gameplay presentation from timestamped display counters. |
| `tools/check-native-refresh.mjs` | *(none)* | `0`, `1` | Temp-only | Opt-in headless browser refresh/Memory64 boot check. |
| `tools/check-native-viewport.mjs` | *(none)* | `0`, `1` | Temp-only | Headless Chromium layout/viewport regression for `/native/`. |
| `tools/check-release-artwork.mjs` | *(none)* | `0`, `1`, `2` | Temp-only | Opt-in integration check against pinned public Theed members. |
| `tools/export-native-artwork.mjs` | *(none)* | `0`, `1` | Writes `--to` | Export local artwork selection for static hosting (no network). |
| `tools/flywheel-activity.mjs` | *(none)* | `0`, `1` | Read-only | Offline git activity timeline report (aggregate counters only). |
| `tools/flywheel-doctor.mjs` | `npm run flywheel:doctor` | `0`, `1` | Read-only | 7-check fork health probe (Node, remotes, `OWN`, tokens, tracked files, syntax). |
| `tools/flywheel-eval.mjs` | `npm run flywheel` | `0`, `1`, `130`, `143` | Writes report | 4-gate CPU-only evaluator; writes scorecard JSON and appends `history.jsonl`. |
| `tools/flywheel-remotes.mjs` | *(none — library)* | N/A | Read-only | Internal ESM helper exporting `runGateRemotes(repoRoot)`. |
| `tools/flywheel-ship.mjs` | `npm run flywheel:ship` | `0`, `1` | Mutating (git/net/report) | Guarded commit, rebase, eval, and fast-forward push to `fork`. |
| `tools/flywheel-summary.mjs` | `npm run flywheel:summary` | `0`, `1` | Read-only | Markdown summary table of `history.jsonl` and `origin=no_push` guard status. |
| `tools/generate-native-pins.mjs` | `npm run pins` | `0`, `1` | Writes `--out-*` only | Generate and validate `indices.json` and `loose.json` pin sidecars. |
| `tools/hd-library.mjs` | `npm run hd` | `0`, `1` | Mixed (see details) | Offline/HTTPS installer, verifier, status, and detach CLI for HD packs. |
| `tools/launcher.mjs` | *(none — Windows .cmd files)* | `0`, `1`, `2` | Mixed (see details) | Start, stop and game-folder shortcuts for the Windows package without PowerShell scripts. |
| `tools/index-release-artwork.mjs` | *(none)* | `0`, `1` | Read-only | Print metadata-only selection from an installed HD release. |
| `tools/native-artwork.mjs` | *(none)* | `0`, `1` | Mutating (`--app`) | Local artwork publisher (`stage`, `status`, `clear`). |
| `tools/native-bench.mjs` | `npm run native:bench` | `0`, `1`, `2` | Temp-only | Synthetic loopback micro-benchmark for `/native/` routes and range reads. |
| `tools/native-browser.mjs` | *(none — library)* | N/A | Read-only | Private Chromium control-pipe helper (no debugging port). |
| `tools/native-diag.mjs` | `npm run native:diag` | `0`, `1`, `2` | Read-only | Loopback probe for `GET /native/status.json` and `GET /native/udp-stats.json`. |
| `tools/native-environment-fixture.mjs` | *(none — library)* | N/A | Read-only | Synthetic capability marker fixture shared by module and Chromium tests. |
| `tools/native-modules-check.mjs` | `npm run native:modules` (`--strict`) | `0`, `1`, `2` | Read-only | Audit `public/native/*.mjs` against `OWN`, browser safety, imports, and graph checks. |
| `tools/native-render-graph-summary.mjs` | `npm run native:graph` (`--check`) | `0`, `1`, `2` | Read-only | Deterministic summary and `validateGraphV4()` gate for `render-graph-v4.mjs`. |
| `tools/native-repo-summary.mjs` | `npm run native:summary` (`--check`) | `0`, `1`, `2` | Read-only | Deterministic repository counts, doc link check, mirror parity, and `OWN` summary. |
| `tools/stage-release-artwork.mjs` | *(none)* | `0`, `1` | Mutating (`--app`) | Replace local artwork selection from installed HD release names. |

**Alias count:** 11 of 27 scripts are wired in [package.json](../package.json). The remaining 16
are the Windows launcher, standalone artwork/activity/overlap CLIs, opt-in browser checks, and imported library helpers listed
above.

### Exit Code Conventions

- `0` — Success, `--help` output, or all enabled checks/gates passed.
- `1` — Check/gate failure, missing or invalid input file, network/HTTP error, or runtime error.
  Scripts without a dedicated usage exit code also return `1` on argument errors.
- `2` — Invalid, unknown, duplicate, or missing-value CLI arguments in the 8 CLIs
  that distinguish usage errors (`check-hd-stock-overlap.mjs`, `check-native-presentation.mjs`,
  `check-release-artwork.mjs`, `native-bench.mjs`, `native-diag.mjs`, `native-modules-check.mjs`,
  `native-render-graph-summary.mjs`, `native-repo-summary.mjs`).

---

## Flywheel & Remote Safety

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
  2. `nativeProbe` — Starts a temporary loopback `gateway()` with synthetic HD and historical fixtures (`present: 'draw'`) and verifies `/native/` (`200`, COOP/COEP headers), `/native/native-boot.mjs` (`userfs+idbfs`), `/native/native.css` (`#stage { height: 100vh; }`), `/native/config.json`, `/native/archive/manifest`, range reads, and bidirectional edition switching isolation (retired boot ID returns `409`, retired handle returns `404`).
  3. `remotes` — Calls `runGateRemotes()` from `tools/flywheel-remotes.mjs`.
  4. `pins` — Validates `--indices` and/or `--loose` via `parsePins()` and `validateLoose()` from `lib/native-app.js` when supplied.
- **Flags** (all require a value; duplicate, unknown, and positional arguments are rejected before running tests; no `-h`/`--help`):
  - `--report <file>` — Scorecard JSON output path (default: `.local/flywheel/latest.json`).
  - `--reports <dir>` — Optional directory whose report subdirectories are tallied for `.patch`, script, and report file counts.
  - `--counts <file>` — Optional JSON file of parity counts attached verbatim to the scorecard.
  - `--indices <file>` — Optional `indices.json` manifest to validate in the `pins` gate.
  - `--loose <file>` — Optional `loose.json` manifest to validate in the `pins` gate.
- **Exit codes:** `0` when all 4 gates pass; `1` if any gate fails or on invalid arguments/missing pin files/runtime error; `130` on `SIGINT`; `143` on `SIGTERM`.
- **Mutation guarantee:** **Writes report files only.** Rejects symlinked `--report`/`history.jsonl` parent directories before and after running gates, enforces regular-file strict UTF-8 reads `<= 8 MiB` (parsing `--counts` and `--loose` with `parseUniqueJson()`), and strips `NODE_TEST_CONTEXT`, `NODE_OPTIONS`, `NODE_PATH`, `LD_PRELOAD`, and `LD_LIBRARY_PATH` when spawning tests. Creates parent directories for `--report`, writes the JSON scorecard, and appends one JSON line to `history.jsonl` beside `--report`. Temporary `nativeProbe` fixtures are created under the OS temp dir and deleted in `finally`. Does not modify tracked repository files.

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
  3. Fetches `fork`, rebases onto `fork/main` when needed (aborting cleanly on conflict), runs `tools/flywheel-eval.mjs`, force-updates local branch `local/akilleez-flywheel`, and fast-forward pushes `HEAD` to both `fork/main` and `fork/hd-remaster-64bit`.
  4. Retries up to 3 attempts (fetch + rebase + re-eval) on non-fast-forward race rejections.
- **Flags:**
  - `-m <message>` or `--message <message>` — Required when the working tree has staged changes to commit; optional on a clean checkout. *(Duplicate `-m`/`--message`, unknown flags such as `--dry-run`, positional arguments, and empty/whitespace-only message values fail with exit `1`.)*
- **Exit codes:** `0` after pushing to both target branches; `1` on remote guard violation, dirty tree without message, unstaged/untracked files, diff-check failure, rebase conflict, eval failure, or push failure after 3 attempts.
- **Mutation guarantee:** **Mutating (git + network + eval report).** Commits staged changes (when dirty), fetches/rebases, invokes `flywheel-eval.mjs` (writes `.local/flywheel/latest.json` and `history.jsonl`), updates `local/akilleez-flywheel`, and pushes to `fork`. Never pushes to `origin` or when evaluation fails.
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
- **Purpose:** Zero-dependency CPU-only loopback micro-benchmark for native gateway routes. Spins up a temporary synthetic `gateway()` with deterministic pinned fixtures (`sku0_client.toc` + `data_bench_00.tre`), warms keep-alive HTTP connections, and measures latency (`min`, `p50`, `p95`, `p99`, `max` ms) and decimal `MB/s` throughput for `GET /native/status.json`, `GET /native/udp-stats.json`, and 4-chunk `GET /native/archive/<id>` range reads.
- **Flags** (supports `--flag value` and `--flag=value`):
  - `--iterations <n>` — Timed requests per endpoint (`1–5000`, default: `40`).
  - `--warmup <n>` — Untimed warmup requests per endpoint (`0–500`, default: `5`).
  - `--archive-bytes <n>` — Range read size in bytes (`1–524288`, default: `524288` / `MAX_RANGE`).
  - `--format <table|json>` — Output format (default: `table`).
  - `--json` — Shorthand for `--format json`.
  - `-h`, `--help` — Print usage and exit `0`.
- **Exit codes:** `0` on success or `--help`; `2` on argument parsing/bounds errors; `1` on runtime, HTTP, or fixture errors.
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
- **Purpose:** Zero-dependency repository metrics and parity check for `Akilleez-QA/swg-web-client`. Reports deterministic Markdown (default) or JSON for:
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

### `tools/check-hd-stock-overlap.mjs`

- **Alias:** none (`node tools/check-hd-stock-overlap.mjs`)
- **Mutation guarantee:** Read-only. Rejects symlinked directories, symlinked or hardlinked archives, and mid-read file mutations (`O_NOFOLLOW | O_NONBLOCK` + stamp check).
- **Purpose:** Extension-agnostic archive gate verifying HD TRE5 (`EERT5000`) remaster packs do not redistribute unchanged stock SWG files (visual or non-visual), indexing both stock TRE5 (`EERT5000`) and TOC1-indexed TRE6 (`EERT6000` via `sku0..3_client.toc`) archives. With `--check-load-order`, also checks that HD priorities exceed stock priorities and do not exceed `[SharedFile] maxSearchPriority`. Reports counts by archive and extension without leaking raw host paths.
- **Flags:** `--stock-dir <dir>` (required), `--hd-dir <dir>` or repeatable `--pack <file>` (mutually exclusive), `--include-stock-prefix <prefix>` (repeatable), `--include-all-stock`, `--check-load-order`, `--strict-same-length`, `--json`, `-h`/`--help`.
- **Exit codes:** `0` clean / `--help`, `1` overlap / load-order issue / runtime error, `2` usage error.

### `tools/check-native-presentation.mjs`

Run `node tools/check-native-presentation.mjs < samples.json` on a continuous gameplay window
that you have confirmed separately. Supply a JSON array of `[timestamp, screenSnapshot]` pairs
from one active display, up to 1 MiB and 10,000 samples. Use milliseconds or UTC timestamps
with millisecond precision. Sample every five seconds for at least 15 seconds. Exclude loading,
resizes and restarts.

The command returns a JSON summary. Exit `0` requires the shown count to advance without new
display errors, gaps over 7.5 seconds or a sampled stall of 10 seconds or more. Exit `1` means
the measurement failed or was insufficient. Exit `2` indicates unreadable, malformed or
oversized input. This check measures delivery only. Inspect the actual frames for image quality.

### `tools/check-native-viewport.mjs`

- **Alias:** *(none — opt-in script run directly with `node`)*
- **Purpose:** Opt-in headless Chromium layout and viewport regression against a synthetic `/native/` gateway. Tests both `present: 'canvas'` and `present: 'draw'` across DPRs `1`, `1.25`, `1.5`, and `2` (8 cases), verifying zero scrollbars, exact canvas/status heights, canvas focus, hit-testing, wheel/`PageDown` suppression, live resize, and exit state restoration. Connects via a private `--remote-debugging-pipe` with `--disable-gpu`, `--mute-audio`, and loopback-only host resolver rules (`MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`). Requires no game install, native binary, or player data.
- **Flags:**
  - `--chromium <abs-path>` — Required. Must be the sole option (`process.argv.length === 4`) and an absolute path to a headless Chromium executable.
- **Exit codes:** `0` if all 8 checks print `PASS`; `1` (uncaught error/assertion) on invalid args, timeout (10 s per CDP command), Chromium exit, or failed layout check.
- **Mutation guarantee:** **Temp-only mutation.** Creates a temporary directory under the OS temp dir (mock `app/SwgClient.mjs`, empty `empty/`, Chromium `--user-data-dir`), binds an ephemeral `127.0.0.1` port, closes Chromium, and removes the temp directory in `finally`.

### `tools/generate-native-pins.mjs`

- **Alias:** `npm run pins`
- **Purpose:** Generates verified `indices.json` and/or `loose.json` pin sidecars strictly validated against `parsePins()`, `validateLoose()`, and `checkLooseProgram()` in `lib/native-app.js`.
  - For TRE archives: opens with `O_NOFOLLOW`, enforces regular-file and size bounds (`36` B to `2147483647` B), validates `EERT5000` magic, hashes the 36-byte header and index block (`<=8 MiB`), and assigns non-overlapping shard priorities (`60–81` textures, `84–88` geometry, `89` compat, `90–99` PBR ORM for `geom5`; `59–84` textures, `85–94` PBR ORM, `95–98` geometry, `99` compat when `core_tex_26` is combined with PBR; `60–85`, `95–98`, `99` for no-PBR extended sets) or maps flat `[SharedFile]` `searchTree_00_<n>` priorities from `--mount-cfg`. Retains untouched group rows from `--base-indices`.
  - For loose manifests: starts from the reviewed `looseRootSizes` set (plus optional `--base-loose` and any present `looseProgramSizes` entries) without recursively walking the install directory; checks exact byte sizes and program signatures.
  - Validates both selected outputs before writing either file.
- **Flags** (all except `--skip-non-hd` require a value; duplicate, unknown, or missing-value flags fail; at least one `--out-*` is required and both output paths must be distinct; no `-h`/`--help`):
  - `--base-indices <file>` — Existing `indices.json` to retain untouched archive rows from.
  - `--stock-dir <game-dir>` — Game folder to build the first `stock` and `source` rows from (requires `--out-indices`; not with `--base-indices`). Follows `client.cfg` and its includes, pins the mounted `.toc` files whole, the archives they name as `stock`, and other `searchTree` archives as `source`. A named archive that is missing, linked, incomplete or mounted twice fails the run. HD mounts are skipped with a note.
  - `--hd-dir <dir>` — Directory containing HD texture/geometry `.tre` shards.
  - `--pbr-dir <dir>` — Directory containing HD PBR ORM `.tre` shards.
  - `--mount-cfg <file>` — Flat `[SharedFile]` config defining `maxSearchPriority` and `searchTree_00_<n>` mounts (requires `--out-indices`).
  - `--skip-non-hd` — Boolean flag (takes no value). Skips non-HD `.tre` archives in `--hd-dir` / `--pbr-dir` (retaining only `--mount-cfg` mounts when supplied, or `akilleez_hd_pbr_orm_NN.tre` / `pbr_orm_sidecar_*` for `--pbr-dir` and `akilleez_hd_*` excluding `akilleez_hd_web_*` or `full_hd_*` for `--hd-dir`) and reports the skipped count to `stderr`.
  - `--hash-dir <game-dir>` — Directory of flat archive files to stream-hash for whole-file `fileSha256` pins (requires `--out-indices`).
  - `--out-indices <file>` — Output path for validated `indices.json`.
  - `--base-loose <file>` — Existing `loose.json` to validate and carry forward reviewed entries from (requires `--out-loose`).
  - `--loose-dir <dir>` — Directory containing loose HD root files (required with `--out-loose`).
  - `--out-loose <file>` — Output path for validated `loose.json`.
- **Exit codes:** `0` after validating and writing selected manifest(s); `1` (uncaught error) on invalid arguments, missing/symlinked/oversized inputs, bad magic or index bounds, priority conflicts, size/program mismatches, or schema validation failures.
- **Mutation guarantee:** **Writes explicit `--out-*` file(s) only.** Opens source files read-only (`O_NOFOLLOW`), rejects symlinked `.tre`/loose inputs and HD priority collisions with retained non-HD pins, refuses to overwrite any pinned input archive/loose file or symlinked output target, and writes only `--out-indices` and/or `--out-loose` after validation succeeds.

### `tools/launcher.mjs`

- **Alias:** none. Run by `Start Web Client.cmd` (`start`), `Stop Web Client.cmd` (`stop`) and `Set Game Folder.cmd` (`folder`) with the package's `runtime\node.exe` (or `node.exe` on `PATH`). A fresh Windows runs no `.ps1` file under its default execution policy, so these shortcuts no longer go through `WebClient.ps1`; nothing here changes a system setting.
- **Subcommands:**
  - `start` — Reuses a gateway already answering `GET /api/target` on `127.0.0.1:<SWG_WEB_PORT or package.json config.webPort>`, otherwise starts `server.js` hidden in the background (adding `--native-app native-app` when that folder, `SwgClient.mjs` and `SwgClient.wasm` are real files, not links), records `{pid, port}` in `runtime/launcher.json`, waits up to 10 s for the gateway, prints both addresses and opens the browser at `/native/` when a valid native-app folder is present (the start page never links there), otherwise at `/`.
  - `stop` — Stops only the gateway this launcher recorded, after `netstat -ano` shows that pid owns the listening port and `tasklist` names it `node.exe`; otherwise prints that the launcher has no running web client.
  - `folder` — Refuses while a gateway is running. Asks for a pasted folder path (Explorer's *Copy as path*, validated by `installationFolder`) or, on Enter, opens the folder window; then validates and saves it like the browser does.
- **Exit codes:** `0` on success; `1` when the gateway does not start, the folder is refused or a step fails; `2` on another platform or an unknown subcommand.
- **Mutation guarantee:** **Mixed.** `start` writes `runtime/launcher.json` and starts a process; `stop` ends that process and removes the file; `folder` saves the game-folder setting.

### `tools/hd-library.mjs`

- **Alias:** `npm run hd`
- **Purpose:** Offline and HTTPS installer, verifier, status inspector, and detach utility for optional Akilleez HD artwork packs (`starter`, `core`, `full`). If a pack is no longer online as a whole, it says so before it downloads anything. Downloads resume digest-named `.part` files with `Range`, `redirect: 'manual'`, `credentials: 'omit'`, up to 3 retries, strict HTTPS validation (no username, password, or fragment), free-space checks (accounting for drives without hard links via `COPYFILE_EXCL`), and SHA-256 verification before atomic activation of the settings JSON (`hd-library.json` or `SWG_HD_LIBRARY`).
- **Subcommands & Flags:**
  - `starter | core | full` — Install or switch pack using one source mode:
    - `--to <folder>` — Download/reuse destination (default: profile `.swg-web-client/<tag>`).
    - `--use <folder>` — Verify existing local files offline without downloading or copying (mutually exclusive with `--to`).
    - `--mirror <https-base>` — Alternate HTTPS mirror base URL (no query string; mutually exclusive with `--use` and `--links`).
    - `--links <private-json>` — JSON file (`<=1 MiB`) mapping archive filenames to HTTPS URLs (mutually exclusive with `--use` and `--mirror`).
  - `verify` — Re-verify the currently configured library offline and rewrite the settings receipt (no extra flags allowed).
  - `status` — Print active library tier, archive count, size, and path (no extra flags allowed).
  - `detach` — Remove the active settings JSON while leaving archives on disk (no extra flags allowed).
  - `--menu` — Interactive stdin menu (only when passed as the sole argument).
  - `-h`, `--help` *(or no positional arguments)* — Print usage and pack size summary.
  - **Environment variable:** `SWG_HD_LIBRARY` — If set, must be an absolute path to the settings JSON file.
- **Exit codes:** `0` on success, `--help`, no-arg usage, or quitting `--menu`; `1` (`process.exitCode = 1`) on invalid flags/JSON, missing settings (for `verify`), insufficient disk space, failed downloads, or checksum mismatches. *(Syntax errors on `--links` JSON are redacted to `Invalid JSON input.` to avoid leaking signed URLs.)*
- **Mutation guarantee:** **Mixed.**
  - *Read-only:* `status`, `--help`, and no-arg usage.
  - *Mutating:* `starter`/`core`/`full` downloads write `.part` files, verified archives, and atomically update the settings JSON (corrupt downloads may be renamed to `.bad-<uuid>`). `--use` and `verify` only read archives and atomically rewrite the settings JSON. `detach` deletes the settings JSON only (keeps archives intact).

---

## Common Contributor Workflows

```sh
# 1. Pre-flight repository & module health (all read-only)
npm run flywheel:doctor
npm run native:modules
npm run native:graph
npm run native:summary

# 2. Full four-gate evaluation & recent history table
npm run flywheel
npm run flywheel:summary -- --limit 10

# 3. Probe a running local gateway & run synthetic loopback benchmark
npm run native:diag -- --port 8787 --json
npm run native:bench -- --iterations 100 --json

# 4. Generate validated native pin sidecars
npm run pins -- --stock-dir <game-dir> --out-indices <out.json>
npm run pins -- --base-indices <base.json> --hd-dir <hd-dir> --pbr-dir <pbr-dir> --out-indices <out.json>
npm run pins -- --loose-dir <game-dir> --out-loose <loose.json>
```

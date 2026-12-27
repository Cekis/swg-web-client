# Command-line tools

[Documentation](README.md) · [Project home](../README.md) · [Inside the port](performance/README.md)

Run commands from the repository root with **Node.js 24 or newer**. Install dependencies once with `npm ci --ignore-scripts`. For examples of what to verify after a change, see [Testing and benchmarking](TESTING-AND-BENCH.md).

## Common contributor workflows

| Task | Command |
| --- | --- |
| Test without game files | `npm test` |
| Check documentation links and source files | `npm run native:summary` |
| Audit browser modules | `npm run native:modules` |
| Check the 4K render graph estimate | `npm run native:graph -- --preset 4k` |
| Probe a running Classic gateway | `npm run native:diag` |
| Compare client folder checks | `node tools/bench-classic-start.mjs` |
| Measure local transfers with generated data | `npm run native:bench` |

With npm, put script options after `--`. For clean JSON on standard output, use `npm --silent run` or invoke the Node script directly.

```sh
npm --silent run native:summary -- --json
node tools/native-repo-summary.mjs --check --json
```

Both commands run the same check. The npm shortcuts for `native:summary`, `native:graph` and `native:modules` already supply their check flags. Include those flags when invoking Node directly.

## Build or start Classic

Use the [native toolchain guide](../native/README.md#toolchain) to prepare a case-sensitive Linux checkout. The first command checks prerequisites without downloading or compiling.

```sh
npm run build:classic -- --check
npm run build:classic
npm run classic
```

The build writes `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm`. On later starts, run `npm run classic`. It passes `--native-app native-app` to `server.js`. Use `node server.js --native-app "build-output"` for an existing pair in a directory named `build-output`.

`npm start` runs `node server.js`. With no native app configured, that opens the separate JavaScript client. See [startup and game files](NATIVE.md) for choosing your installation.

## Inspect a checkout

These commands read the checkout and print their results. Each accepts `--json` and `--root <dir>`. Use a trusted checkout because the module and graph tools import JavaScript from it.

### Check repository links and routes

```sh
npm run native:summary
```

The summary counts source files, checks documentation links, compares mirrored files and checks the `OWN` map in `lib/native-app.js`. That map connects browser URLs to files in `public/`.

| Direct Node option | Effect |
| --- | --- |
| `--check` — Gate mode: `native:summary` | Documentation links resolve, mirror pairs pass and `OWN` routes have valid backing files. |
| `--json` | The report includes `checkOk` and lists affected paths. |
| `--root <dir>` | The report describes the selected directory. |

Read `checkOk` in the JSON report. Without `--check` the script can print a report and exit successfully even when `checkOk` is false.

### Audit native browser modules

```sh
npm run native:modules
npm run native:modules -- --glue native-app/SwgClient.mjs
```

The first command audits `public/native/*.mjs` for route registration, Node-only code and import failures. It calls `validateGraphV3()` and `validateGraphV4()` when exported. The second command also inspects the generated loader’s `EM_ASM` arguments without starting the game.

Use `--strict` when running `tools/native-modules-check.mjs` directly. It makes an empty module directory, missing route targets, duplicate registrations and wrong MIME types fail the audit. A graph warning can still appear on a passing module.

### Inspect the render graph

```sh
node tools/native-render-graph-summary.mjs --check --preset 4k --json
```

`--preset` accepts `1080p`, `1440p` or `4k`. Omit it to include all memory tiers. The report covers passes, texture units, uniform buffer slots and estimated memory. `--check` requires the v4 validator to pass without warnings. This command does no rendering.

## Diagnose a running gateway

Leave the gateway running and open another terminal. Substitute its printed port if it differs from the default.

```sh
npm run native:diag -- --port 8787
node tools/native-diag.mjs --url http://127.0.0.1:8787 --timeout 3000 --json
```

Choose `--port` or `--url`. The latter accepts only an HTTP origin on `127.0.0.1` with an explicit port. It rejects credentials, extra paths, query strings and redirects. `--timeout` sets the per-request limit from 100 to 60,000 ms, default 3,000 ms.

The tool reads `/native/status.json` and `/native/udp-stats.json` in parallel. In JSON, `ok` describes the two replies. Check `status.data.ready` for client readiness and `udpStats.data` for packet counters. See the [gateway API](NATIVE-HTTP-API.md) for the fields.

## Compare client folder checks

```sh
node tools/bench-classic-start.mjs
node tools/bench-classic-start.mjs --iterations 25 --json
```

The tool creates 64 temporary archives and a table of contents, then removes the folder after the run. It needs no installation, running gateway or browser.

Compare the median and p95 in milliseconds for folder selection, recheck and archive catalog creation. File operation counts come from a separate pass on the Node main thread. JSON also includes individual timings. The default is 15 timed rounds per checkout. Use `--iterations` for 1–50 rounds.

For an alternating comparison, add `--baseline <checkout>`. Use only a trusted checkout because the tool executes its `lib/game-files.js` and `lib/native-app.js`. Both versions must export compatible `GameFiles` and `buildCatalog` interfaces. Invalid options or a failed run return exit code `1`.

## Benchmark local transfers

```sh
npm run native:bench -- --iterations 200 --warmup 10 --archive-bytes 524288 --json
```

This starts a temporary loopback gateway, generates the data and cleans up after the run. It needs no player files or running service.

| Option | Default | Accepted values |
| --- | --- | --- |
| `--iterations` | 40 | 1–5,000 timed requests per endpoint |
| `--warmup` | 5 | 0–500 untimed requests per endpoint |
| `--archive-bytes` | 524,288 | 1–524,288 bytes per range |
| `--format` | `table` | `table` or `json` |

`--json` is shorthand for `--format json`. See [how to compare two runs](TESTING-AND-BENCH.md#compare-loopback-timings) for latency and throughput interpretation.

## Create an optional archive list

### `tools/generate-native-pins.mjs`

**You can play without an archive list.** Normal startup follows your selected folder’s `client.cfg` and local includes. The pin generator writes a reference list for archive checks and uses a narrower set of configuration files.

Set `GAME_DIR` to your installation in a POSIX shell. Run this example after building Classic so the output directory exists. Choose a new output name if you need to keep an existing list.

```sh
npm run pins -- --stock-dir "$GAME_DIR" --out-indices native-app/indices.json
```

Choose one input and supply `--out-indices <file>`. The tool validates the list before replacing the output and prints the number of rows written.

- `--stock-dir <game-dir>` scans the installation. It follows stock include paths starting at `client.cfg` through `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg` and `user.cfg`. Mounts in custom includes can work in play while absent from this scan.
- `--base-indices <file>` validates a saved list and preserves its supplied roles. It needs no game files unless you request whole-file hashes.
- `--hash-dir <game-dir>` adds `fileSha256` by reading the complete archives. Allow time for a full pass over the files.

For example, to validate a saved list and add full hashes, keep the result separate from the original.

```sh
npm run pins -- --base-indices native-app/indices.json --hash-dir "$GAME_DIR" --out-indices native-app/checked-indices.json
```

The scanner needs at least one `searchTOC` mount and all referenced archives at the folder root. Use lowercase archive filenames on non-Windows systems. The last `maxSearchPriority` in stock include order applies, with a default of 20. Duplicate direct mounts and direct mounts above the limit fail the scan. Normal play skips mounts above the client’s limit.

The output allows 1–512 distinct archives and at most 512 KiB of JSON. Check [the archive rules](NATIVE.md) for names, file sizes and how tables refer to archives.

## Check frame delivery

When you already have display counters from a continuous gameplay window, use the offline checker. Exclude loading, resizing and restarts.

```sh
node tools/check-native-presentation.mjs < samples.json
```

Collect `[Date.now(), globalThis.__swgScreenSnapshot?.()]` on the running client page. Save the pairs as a single JSON array in `samples.json`. Use one active display. Use increasing integer milliseconds or UTC timestamps with millisecond precision. Sample every five seconds for at least 15 seconds. The input limit is 1 MiB and 10,000 samples, with a 15-second input timeout.

A pass reports `advancing`. Check `reason` if the window is too short, samples are over 7.5 seconds apart, the display reports an error or the shown counter stays flat for ten seconds. The tool checks frame delivery. It cannot assess visual quality.

### Check browser layout

Set `CHROMIUM` to the absolute path of a Chromium executable. This optional check creates a temporary profile and a synthetic gateway. It requires no game installation.

```sh
node tools/check-native-viewport.mjs --chromium "$CHROMIUM"
```

Look for `PASS` lines across both presentation modes and four display scale factors. A failure can identify a problem with layout, resize, focus, input handling or browser startup. The tool removes its temporary files on exit.

## Windows shortcuts

The Windows launchers use `tools/launcher.mjs`. They read `SWG_WEB_PORT` or the default port in `package.json`.

- **Start Web Client.cmd** starts the gateway or reuses one from this copy. It detects a local Classic build by its two output files.
- **Stop Web Client.cmd** checks the saved process and port before stopping the gateway.
- **Set Game Folder.cmd** updates the saved folder while the gateway is stopped.

## Maintainer tools

Routine builds and tests require no special Git remotes. These commands check a specific maintainer workflow. Remote configuration failures can be expected in other checkouts.

### Check the checkout and read reports

- `npm run flywheel:doctor` checks Node, Git remotes, browser routes, disallowed patterns, tracked files and JavaScript syntax. Use `--json` or `--root <dir>`.
- `npm run flywheel:summary` reads `.local/flywheel/history.jsonl` and prints the last ten results. Pass `--limit 0` for all entries, `--history <file>` for a different input or `--repo <dir>` for another checkout.
- `node tools/flywheel-activity.mjs` reads local Git history. Use `--from` and `--to` with commit IDs or `HEAD`. The range excludes the first commit and includes the last. Output is JSON unless you choose `--svg`.

### Run the evaluator

`npm run flywheel` runs tests, probes a temporary gateway and checks remotes. It requests `--test-concurrency=12` for twelve or more test files and uses the file count for smaller suites. The regular `npm test` limit is six. An optional `--indices <file>` checks archive pins. `--counts <file>` and `--reports <dir>` add local data to the report.

Each completed run writes `.local/flywheel/latest.json` and appends a row to `history.jsonl` beside it. Use `--report <file>` to choose another output path. Read the failed item under `gates` before rerunning.

### Publish changes

**`npm run flywheel:ship` can commit staged files, fetch, rebase and push to the configured fork.** It requires a clean checkout or only staged changes with a commit message supplied by `-m` or `--message`. It runs the evaluator before pushing. Use this tool only when intending to publish.

## Quick-reference matrix

This index covers all 19 scripts in `tools/`. Rows marked **Library** are imported by other code. They have no standalone command.

| Script | npm shortcut | Effect |
| --- | --- | --- |
| `tools/native-repo-summary.mjs` | `npm run native:summary` | Reads checkout |
| `tools/native-modules-check.mjs` | `npm run native:modules` | Audits modules |
| `tools/native-render-graph-summary.mjs` | `npm run native:graph` | Validates graph |
| `tools/native-diag.mjs` | `npm run native:diag` | Reads local gateway |
| `tools/bench-classic-start.mjs` | Direct | Uses temporary archives |
| `tools/native-bench.mjs` | `npm run native:bench` | Uses temporary data |
| `tools/generate-native-pins.mjs` | `npm run pins` | Writes archive list |
| `tools/check-native-presentation.mjs` | Direct | Reads standard input |
| `tools/check-native-viewport.mjs` | Direct | Runs temporary Chromium |
| `tools/launcher.mjs` | Windows shortcuts | Manages local process and folder |
| `tools/flywheel-doctor.mjs` | `npm run flywheel:doctor` | Reads checkout |
| `tools/flywheel-eval.mjs` | `npm run flywheel` | Writes reports |
| `tools/flywheel-summary.mjs` | `npm run flywheel:summary` | Reads reports |
| `tools/flywheel-activity.mjs` | Direct | Reads Git history |
| `tools/flywheel-ship.mjs` | `npm run flywheel:ship` | Publishes changes |
| `tools/activity-graphic.mjs` | Library | Formats activity |
| `tools/flywheel-remotes.mjs` | Library | Checks remotes |
| `tools/native-browser.mjs` | Library | Controls test browser |
| `tools/native-environment-fixture.mjs` | Library | Creates test module |

### Exit code conventions

The five `native:` commands return `0` for success, `1` for a failed check or runtime error and `2` for invalid arguments. Each supports `--help`.

The presentation checker uses `1` for an unsuccessful measurement and `2` for invalid input. The Windows launcher uses `2` for an unknown command or unsupported platform. The pin generator uses `1` for invalid input or a failed write. A benchmark or evaluator interrupted by SIGINT or SIGTERM can exit with `130` or `143`.

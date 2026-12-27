<div align="center">
<a href="README.md"><picture>
  <source media="(max-width: 650px)" srcset="assets/field-guide-compact.svg">
  <img src="assets/field-guide.svg" width="100%" alt="SWG Source · Classic Field Guide">
</picture></a><br>
<img src="assets/tools.webp" width="100%" alt="A hand tool with a sapphire lens rests beside a brass work lamp.">
</div>

[Field guide](README.md)  /  Reference

# Command-line tools

Use **Node.js 24 or newer**. From the repository root, install dependencies once with `npm ci --ignore-scripts`. See [Testing and benchmarking](TESTING-AND-BENCH.md) for checks after a change.

[Build](#build-or-start-classic) · [Archive lists](#create-an-optional-archive-list) · [Windows](#windows-shortcuts) · [Maintainers](#maintainer-tools) · [All tools](#quick-reference-matrix) · [Exit codes](#exit-code-conventions)

## Common contributor workflows

| Task | Command |
| --- | --- |
| [Test without game files](TESTING-AND-BENCH.md) | `npm test` |
| [Check links and source files](#check-repository-links-and-routes) | `npm run native:summary` |
| [Audit browser modules](#audit-native-browser-modules) | `npm run native:modules` |
| [Check the 4K render graph estimate](#inspect-the-render-graph) | `npm run native:graph -- --preset 4k` |
| [Probe a running gateway](#diagnose-a-running-gateway) | `npm run native:diag` |
| [Compare client folder checks](#compare-client-folder-checks) | `node tools/bench-classic-start.mjs` |
| [Measure local transfers](#benchmark-local-transfers) | `npm run native:bench` |

For display issues, [check frame delivery](#check-frame-delivery) from a recording or [check browser layout](#check-browser-layout) in Chromium.

Pass options after `--`. For clean JSON, use `npm --silent run` or invoke Node directly. These commands are equivalent.

```sh
npm --silent run native:summary -- --json
node tools/native-repo-summary.mjs --check --json
```

With Node, supply the flags npm adds. `native:summary` and `native:graph` use `--check`. `native:modules` uses `--strict`.

## Build or start Classic

**Already built Classic?** Run `npm run classic`. It starts `server.js` with `--native-app native-app`. Keep `native-app/SwgClient.mjs` and `native-app/SwgClient.wasm` together.

For a first build, prepare a case-sensitive Linux checkout with the [native toolchain](../native/README.md#toolchain). The first command checks prerequisites without downloading or compiling.

```sh
npm run build:classic -- --check
npm run build:classic
npm run classic
```

For a different build, use `node server.js --native-app "build-output"`. Plain `npm start` runs `node server.js`, which serves the JavaScript client when no native app is configured. See [startup and game files](NATIVE.md).

## Inspect a checkout

Each tool reads the checkout and accepts `--json` and `--root <dir>`. Use a trusted checkout because the module and graph tools import its JavaScript.

### Check repository links and routes

```sh
npm run native:summary
```

For a broken link, check `docs.brokenLinks` in the JSON report. For a route failure, compare `OWN` in `lib/native-app.js` with the files in `public/`.

| Direct Node option | Effect |
| --- | --- |
| `--check` — Gate mode: `native:summary` | Documentation links resolve, mirror pairs pass and `OWN` routes have valid backing files. |
| `--json` | The report includes `checkOk` and lists affected paths. |
| `--root <dir>` | The report describes the selected directory. |

Without `--check`, the script can exit successfully with `checkOk=false`.

### Audit native browser modules

```sh
npm run native:modules
npm run native:modules -- --glue native-app/SwgClient.mjs
```

The first command checks `public/native/*.mjs` for registration, Node-only code and import failures. It calls `validateGraphV3()` and `validateGraphV4()` when exported. A graph warning alone can still pass.

After a build, add `--glue` to check the loader’s `EM_ASM` arguments without launching Classic. With `tools/native-modules-check.mjs`, `--strict` also fails on an empty directory, missing targets, duplicate registrations or wrong MIME types.

### Inspect the render graph

```sh
node tools/native-render-graph-summary.mjs --check --preset 4k --json
```

Choose `1080p`, `1440p` or `4k` with `--preset`. Omit it for all tiers. The report lists passes, texture units, uniform buffer slots and estimated memory without rendering. `--check` requires v4 validation with zero warnings.

## Diagnose a running gateway

In a second terminal, use the printed port. Choose a summary or JSON.

```sh
npm run native:diag -- --port 8787
node tools/native-diag.mjs --url http://127.0.0.1:8787 --timeout 3000 --json
```

**A successful probe can report `ready=false`.** The tool queries `/native/status.json` and `/native/udp-stats.json` in parallel.

- `ok=true` confirms both replies passed validation.
- If `status.data.ready` is false, select the installation on the start page.
- Compare `udpStats.data` before and during sign-in. See the [gateway counters](NATIVE-HTTP-API.md#inspect-the-connection).

Use `--port` or `--url`. Only `http://127.0.0.1:<port>` is accepted. Credentials, extra paths, query strings and redirects fail. `--timeout` accepts 100–60,000 ms per request, default 3,000 ms.

## Compare client folder checks

For slow folder selection, time each step on 64 temporary archives and one table of contents. No installation, gateway or browser is needed.

```sh
node tools/bench-classic-start.mjs
node tools/bench-classic-start.mjs --iterations 25 --json
```

Compare `p50Ms` and `p95Ms` across revisions for each phase.

- `selection` checks the generated installation for the first time.
- `recheck` repeats the check on the selected folder.
- `admission` builds the archive catalog from the prepared list.

`--json` includes individual timings. `mainThreadIO` counts file operations in a separate untimed pass. `--iterations` accepts 1–50 rounds per checkout, default 15. Invalid options or a failed run return `1`.

<details>
<summary><strong>Alternate runs between two checkouts</strong></summary>

Use `--baseline <checkout>` to alternate which revision runs first. Set `BASELINE` to a trusted checkout with compatible `GameFiles` and `buildCatalog` interfaces. This runs its `lib/game-files.js` and `lib/native-app.js`.

```sh
node tools/bench-classic-start.mjs --baseline "$BASELINE" --iterations 25 --json
```

</details>

## Benchmark local transfers

```sh
npm --silent run native:bench -- --iterations 200 --warmup 10 --archive-bytes 524288 --json
```

This run measures 200 requests per endpoint after ten warm-ups. The tool creates and removes its own loopback gateway and data.

| Option | Default | Accepted values |
| --- | --- | --- |
| `--iterations` | 40 | 1–5,000 timed requests per endpoint |
| `--warmup` | 5 | 0–500 untimed requests per endpoint |
| `--archive-bytes` | 524,288 | 1–524,288 bytes per range |
| `--format` | `table` | `table` or `json` |

`--json` is shorthand for `--format json`. See [how to compare two runs](TESTING-AND-BENCH.md#compare-loopback-timings) for latency and throughput.

## Create an optional archive list

### `tools/generate-native-pins.mjs`

**You can play without an archive list.** Create one to compare archives with a saved reference. Classic follows `client.cfg` and local includes. This tool scans fewer settings.

Set `GAME_DIR` to your installation in a POSIX shell. Build Classic first to create the output directory. Use a new filename to preserve an existing list.

```sh
npm run pins -- --stock-dir "$GAME_DIR" --out-indices native-app/indices.json
```

Choose one input and supply `--out-indices <file>`. The tool validates the list before replacing the output and prints the row count.

- `--stock-dir <game-dir>` follows includes from `client.cfg` through `login.cfg`, `live.cfg`, `preload.cfg`, `options.cfg` and `user.cfg`. These files can name custom server archives.
- `--base-indices <file>` validates a saved list and preserves its roles. Only whole-file hashes need game files.

<details>
<summary><strong>Validate a saved list and add whole-file hashes</strong></summary>

`--hash-dir <game-dir>` adds `fileSha256` with a full read of each archive. Allow time for this pass. This example writes a separate list.

```sh
npm run pins -- --base-indices native-app/indices.json --hash-dir "$GAME_DIR" --out-indices native-app/checked-indices.json
```

</details>

If the **stock scan** fails, check these conditions.

1. A `searchTOC` mount must be reachable through stock includes. Normal play can also use custom includes.
2. All referenced archives must sit at the folder root. Use lowercase filenames on non-Windows systems.
3. Duplicate direct mounts or priorities above `maxSearchPriority` fail the scan. The last setting in stock include order wins, default 20. Normal play skips mounts above the limit.

The list allows 1–512 distinct archives and up to 512 KiB of JSON. See [the archive rules](NATIVE.md) for names, sizes and table references.

## Check frame delivery

Record one active display during continuous gameplay, excluding loading, resizing and restarts.

1. Collect `[Date.now(), globalThis.__swgScreenSnapshot?.()]` on the client page every five seconds for at least 15 seconds.
2. Save the pairs as one JSON array in `samples.json`. Use increasing integer milliseconds or UTC timestamps with millisecond precision.

```sh
node tools/check-native-presentation.mjs < samples.json
```

The offline checker accepts up to 1 MiB and 10,000 samples, with a 15-second input timeout. Read `reason` in the result.

| Result | Next step |
| --- | --- |
| `advancing` | The display counter progressed. Assess image quality in the client. |
| `sparse` or `insufficient` | Record a longer window with gaps of 7.5 seconds or less. |
| `resized`, `restarted` or `reset` | Start a fresh recording. |
| `display-error` | Check the increase in `failed`. |
| `stalled` | Look for repeated counts. A ten-second freeze still counts after recovery. |

<picture>
  <source media="(max-width: 650px)" srcset="assets/screen-samples-compact.svg">
  <img src="assets/screen-samples.svg" alt="Two illustrative display counters sampled every five seconds. The sequence 120, 220, 320, 420 passes as advancing. The sequence 120, 120, 120, 420 stalls for ten seconds despite the same 300-frame gain.">
</picture>

### Check browser layout

Set `CHROMIUM` to the absolute path of a Chromium executable. This optional check uses a temporary profile and synthetic gateway. It needs no game installation.

```sh
node tools/check-native-viewport.mjs --chromium "$CHROMIUM"
```

Look for `PASS` in both presentation modes at display scales of 1, 1.25, 1.5 and 2. Failures can point to layout, resize, focus, input or browser startup. The tool removes temporary files on exit.

## Windows shortcuts

The Windows launchers use `tools/launcher.mjs`. They read `SWG_WEB_PORT` or the default port in `package.json`.

- **Start Web Client.cmd** starts the gateway or reuses one from this copy. It detects a local Classic build by its two output files.
- **Stop Web Client.cmd** checks the saved process and port before stopping the gateway.
- **Set Game Folder.cmd** updates the saved folder while the gateway is stopped.

## Maintainer tools

These commands expect specific Git remotes. Routine builds and tests work without them.

### Check the checkout and read reports

- `npm run flywheel:doctor` checks Node, Git remotes, browser routes, disallowed patterns, tracked files and JavaScript syntax. Use `--json` or `--root <dir>`.
- `npm run flywheel:summary` reads `.local/flywheel/history.jsonl` and prints the last ten results. Pass `--limit 0` for all entries, `--history <file>` for a different input or `--repo <dir>` for another checkout.
- `node tools/flywheel-activity.mjs` reads local Git history. Use `--from` and `--to` with commit IDs or `HEAD`. The range excludes the first commit and includes the last. Output is JSON unless you choose `--svg`.

### Run the evaluator

`npm run flywheel` runs tests, probes a temporary gateway and checks remotes. For twelve or more test files, it requests `--test-concurrency=12`. Smaller suites use the file count. Regular `npm test` caps concurrency at six.

Use `--indices <file>` to check archive pins. `--counts <file>` and `--reports <dir>` add local data to the report.

The evaluator writes `.local/flywheel/latest.json` and appends a row to `history.jsonl` beside it. Set `--report <file>` for another output path. Read the failed item under `gates` before rerunning.

### Publish changes

> [!WARNING]
> **`npm run flywheel:ship` can commit staged files, fetch, rebase and push to the configured fork.** Use it only to publish.

Start with a clean checkout or only staged changes. For staged changes, supply a commit message with `-m` or `--message`. The evaluator runs before the push.

## Quick-reference matrix

This index covers all 19 scripts in `tools/`. Other code imports the **Library** entries. They have no standalone command.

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

The five `native:` commands support `--help` and return `0` for success, `1` for a failed check or runtime error and `2` for invalid arguments.

- The presentation checker returns `1` for an unsuccessful measurement and `2` for invalid input.
- The Windows launcher returns `2` for an unknown command or unsupported platform.
- The pin generator returns `1` for invalid input or a failed write.
- A benchmark or evaluator interrupted by SIGINT or SIGTERM can exit with `130` or `143`.

---

[← Source inventory](../native/HELD.md)  ·  [Contents](README.md)  ·  [Tests →](TESTING-AND-BENCH.md)

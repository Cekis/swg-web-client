#!/usr/bin/env bash
# Config census. Usage: run.sh <frozen wasm64 tree> [HD install folder]
# Regenerates keys.tsv, dead-keys.tsv, wasm-only.tsv, counts.json and summary.md in this folder.
# Read-only over every input. Hand corrections go in overrides.tsv (id, owner, status, severity, note).
# Other inputs (set, graphics units, renderer, Fernjoin cfgs, gateway, material10 ledger) default to the
# current baseline; override with CENSUS_ARGS="--set ... --gfx-units ..." (see census.py --help).
# Last stdout line is the keys.tsv path (the ratchet reads it).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tree=${1:?usage: run.sh <frozen wasm64 tree> [install]}
args=(--tree "$tree")
[ -n "${2:-}" ] && args+=(--install "$2")
cd "$here"
# shellcheck disable=SC2086
exec python3 -I "$here/census.py" "${args[@]}" ${CENSUS_ARGS:-} --out "$here"

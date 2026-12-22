#!/usr/bin/env bash
# Rerun the R2-game row checks against a frozen wasm64 tree (default: newest .src-trees/wasm64-*). Rewrites portdiff.log,
# which checks.tsv entries r2game-<row id> read. Run after every freeze; a changed TU turns its row's line into FAIL.
H=$(cd "$(dirname "$0")" && pwd)
python3 -I "$H/portdiff.py" "$@" > "$H/portdiff.log.tmp"; rc=$?; mv -f "$H/portdiff.log.tmp" "$H/portdiff.log"; tail -1 "$H/portdiff.log"; exit $rc

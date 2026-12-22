#!/usr/bin/env bash
# rows/SYS-sweep/run-check.sh <frozen wasm64 tree> (run by master/run-row-checks.sh). Light: no compiles. Rewrites
# check.log here from rows.tsv (check_sys.py). Test-backed rows need the tree's tests run first: flywheel/prove.sh
# (app/tests/run-wasm64.sh) stamps them, or rows/SYS-sweep/run-tests.sh <tree> under heavy-run.
H=$(cd "$(dirname "$0")" && pwd)
python3 -I "$H/check_sys.py" "$@" > "$H/check.log" 2>&1; rc=$?
tail -1 "$H/check.log"; exit $rc

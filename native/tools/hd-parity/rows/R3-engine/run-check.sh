#!/usr/bin/env bash
# rows/R3-engine/run-check.sh <frozen wasm64 tree> (STAGED by the P3 sweep, 21 Dec 2026; not active until the coordinator
# decides the 15 stale r3e-* checks). Recomputes check.log from the tree with R3's own r3check.py on every
# run-row-checks.sh pass, so the 118 r3e-* checks in checks.tsv stop reading a log computed on wasm64-20261221-113144.
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd); M=${SWG_PORT_ROOT}
TREE=$(readlink -f "${1:-$(ls -d $M/.src-trees/wasm64-* | sort | tail -1)}")
python3 -I "$H/r3check.py" "$TREE" -o "$H/check.log.tmp" > "$H/check.stdout" 2>&1; rc=$?
[ -s "$H/check.log.tmp" ] && mv -f "$H/check.log.tmp" "$H/check.log" || { echo "r3-engine: r3check.py wrote no log (rc=$rc)"; exit 1; }
tail -1 "$H/check.log"; exit $rc

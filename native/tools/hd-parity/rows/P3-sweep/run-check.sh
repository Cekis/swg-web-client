#!/usr/bin/env bash
# rows/P3-sweep/run-check.sh [frozen tree] (P3 sweep, 21 Dec 2026). Read-only verdicts for every rows-in.tsv row; no
# compiles (~2 s). Called by run-row-checks.sh with the tree. The set is the published sets64 built from that tree, else
# build/current64; the link map/wasm are that set's app/build64-live133-<stamp> (newest one if the set has no app yet).
# Run run-tests.sh first (one heavy-run job) when the set or the tests change. Writes check.log here.
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
M=${SWG_PORT_ROOT}
if [ -n "${1:-}" ]; then
  T=$(readlink -f "$1"); export P3S_TREE=$T
  # the archives this tree was proven against (its proof slot, flywheel/slot.py), else its published set
  sd=${FLYWHEEL_SET_DIR:-$(python3 -I $M/flywheel/slot.py setdir "$T" 2>/dev/null)}
  if [ -n "$sd" ] && [ -d "$sd" ]; then export P3S_SET=$(readlink -f "$sd")
  else for b in $(ls -d $M/build/sets64/*/ 2>/dev/null | sort -r); do
    grep -qx "tree=$(basename $T)" "$b/BUILDINFO" 2>/dev/null && { export P3S_SET=${b%/}; break; }; done; fi
fi
python3 -I "$H/check_p3s.py"

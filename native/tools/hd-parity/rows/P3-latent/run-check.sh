#!/usr/bin/env bash
# P3 latent compile rows: rerun check.py against a frozen tree (default: the tree of build/current64) and rewrite
# check.log, which the checks.tsv entries p3l-<row id> read. Light (about 3 s, no compile). The pcre and WinMain
# runtime tests are separate (pcre_utf8_test.sh, winmain_startup_test.sh: they compile, run them under heavy-run).
H=$(cd "$(dirname "$0")" && pwd)
# With a tree and no set: the archives that tree was proven against (its proof slot, flywheel/slot.py), so the pcre
# published-set rule checks the set whose pcre_utf8_test.log is in that slot.
M=${SWG_PORT_ROOT}
if [ $# = 1 ]; then sd=${FLYWHEEL_SET_DIR:-$(python3 -I $M/flywheel/slot.py setdir "$1" 2>/dev/null)}; [ -n "$sd" ] && [ -d "$sd" ] && set -- "$1" "$sd"; fi
python3 -I "$H/check.py" "$@" > "$H/check.log.tmp" 2>&1; rc=$?; mv -f "$H/check.log.tmp" "$H/check.log"; tail -1 "$H/check.log"; exit $rc

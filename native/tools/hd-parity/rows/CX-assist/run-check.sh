#!/usr/bin/env bash
# rows/CX-assist/run-check.sh <frozen wasm64 tree> [<set dir>] (Codex-assist lane, Claude, 2026-12-21). Recomputes every
# CX row verdict from the tree, the HD cut base, the native x64 cut2 exe/log, shipped cfgs, the set archives and the
# wasm linked from that set. Writes check.log next to this script; last line `cx_check: N checks, M failures`.
set -uo pipefail
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
H=$(cd "$(dirname "$0")" && pwd); M=${SWG_PORT_ROOT}
TREE=$(readlink -f "${1:-$(ls -d $M/.src-trees/wasm64-* | sort | tail -1)}")
SET=${2:-$(grep -lx "tree=$(basename $TREE)" $M/build/sets64/*/BUILDINFO 2>/dev/null | tail -1 | xargs -r dirname)}
[ -n "$SET" ] || SET=$(readlink -f $M/build/current64)
CX_TREE=$TREE CX_M=$M CX_SET=$(readlink -f "$SET") python3 -I "$H/check_cx.py" > "$H/check.log" 2>&1; rc=$?
tail -1 "$H/check.log"; exit $rc

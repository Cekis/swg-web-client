#!/usr/bin/env bash
# rows/P11r3/run-check.sh <frozen wasm64 tree> (P11 r3, Claude, 2026-12-21). Static: recomputes every P11 r3 row verdict
# from the tree, the HD cut and app/tests (voicechat_npos_test output). Writes check.log; last line `p11r3_check: N checks, M failures`.
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd); M=${SWG_PORT_ROOT}
TREE=$(readlink -f "${1:-$(ls -d $M/.src-trees/wasm64-*[0-9] | sort | tail -1)}")
P11_TREE=$TREE P11_M=$M python3 -I "$H/check_p11r3.py" > "$H/check.log" 2>&1; rc=$?
tail -1 "$H/check.log"; exit $rc

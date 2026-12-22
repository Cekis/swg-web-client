#!/usr/bin/env bash
# R1-ui source-parity check. Recomputes every R1-ui row class from the frozen tree and writes check.log, which the
# per-row checks r1ui.<id> in logs/hd-parity/checks.tsv match. Run before ratchet.sh for each freeze:
#   bash logs/hd-parity/rows/R1-ui/run-check.sh [<frozen tree>]
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
TREE=${1:-${SWG_PORT_ROOT}/.src-trees/wasm64-20261221-110307}
python3 -I "$H/classify.py" --tree "$TREE" > "$H/check.log.tmp"; rc=$?
mv "$H/check.log.tmp" "$H/check.log"; tail -1 "$H/check.log"; exit $rc

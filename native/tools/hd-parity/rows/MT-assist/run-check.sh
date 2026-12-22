#!/usr/bin/env bash
# rows/MT-assist/run-check.sh <frozen wasm64 tree> (material/terrain assist, Claude, 2026-12-21). Recomputes every
# MT-assist row verdict from the tree, the release-cut HD base (rebase/hd-cut-f53d6ec7, sha-checked against hd-cut.sha),
# the pre-cut HD base, Codex's census-scanned graphics/terrain/WebGL sources and the HD install cfgs. Static, CPU-only,
# ~2 s. Writes check.log next to this script: one `ok <id> <class>: <evidence>` or `FAIL <id> ...` line per row, last
# line `mt_check: N checks, M failures`. checks.tsv registers one check per row (pass_regex "^ok <id> ").
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
TREE=$(readlink -f "${1:-$(ls -d ${SWG_PORT_ROOT}/.src-trees/wasm64-* | tail -1)}")
# wasm64 syntax compile of the TerrainBlendController alignment (light: one header, -fsyntax-only, no heavy-run)
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
if em++ -std=gnu++14 -sMEMORY64=1 -fsyntax-only -I"$TREE/nextgen" "$H/align_check.cpp" > "$H/align_check.err" 2>&1; then
  echo "align_check: ok alignof=16 sizeof=32 tree=$(basename "$TREE")" > "$H/align_check.log"
else
  { echo "align_check: FAIL tree=$(basename "$TREE")"; cat "$H/align_check.err"; } > "$H/align_check.log"
fi
python3 -I "$H/check_mt.py" "$TREE" > "$H/check.log.tmp" 2>&1; rc=$?
mv -f "$H/check.log.tmp" "$H/check.log"
tail -1 "$H/check.log"; exit $rc

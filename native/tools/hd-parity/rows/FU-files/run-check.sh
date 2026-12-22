#!/usr/bin/env bash
# rows/FU-files/run-check.sh <frozen wasm64 tree> (files + unowned sweep, 2026-12-21). Recomputes every FU row verdict
# from the tree, the private HD base (8ceea362), upstream nextgen src, the native x64 build log/link line, the shipped
# x64 SwgClient_r.exe, the fork gateway, and the files-lane test logs. Writes check.log next to this script:
# one `ok <id> <class>: <evidence>` or `FAIL <id> ...` line per row, last line `fu_check: N checks, M failures`.
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
TREE=$(readlink -f "${1:-$(ls -d ${SWG_PORT_ROOT}/.src-trees/wasm64-* | tail -1)}")
export SWG_WASM64=1 SWG_SRC_TREE=$TREE
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
source ${SWG_PORT_ROOT}/flags.sh
export FU_CXXFLAGS="$CXXFLAGS" FU_INC="$INC" FU_TREE=$TREE FU_M=$M
export FU_INC_sharedGame="$(lib_inc sharedGame shared)" FU_INC_sharedImage="$(lib_inc sharedImage shared)" \
       FU_INC_sharedRegex="$(lib_inc sharedRegex shared)" FU_INC_sharedMemoryManager="$(lib_inc sharedMemoryManager shared)" \
       FU_INC_localization="$(lib_inc localization ours)" FU_INC_clientObject="$(lib_inc clientObject client)" \
       FU_DEFS_clientObject="$(lib_defs clientObject)"
mkdir -p "$H/work"
python3 -I "$H/check_fu.py" > "$H/check.log" 2>&1; rc=$?
tail -1 "$H/check.log"; exit $rc

#!/usr/bin/env bash
# rows/P3-sweep/imm32-run.sh [set] (P3 sweep, 21 Dec 2026): app/tests/imm32_test.cpp alone, built exactly as
# run-wasm64.sh's run() builds it (same flags, LIBS, LINK), linking the set tree's WasmImm32.cpp.
# Output: rows/P3-sweep/imm32_test.out (stamped first line). One heavy-run job.
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
if ! grep -q heavy.slice /proc/self/cgroup 2>/dev/null && [ -z "${HEAVY_RUN_CHILD:-}" ]; then exec heavy-run bash "$0" "$@"; fi
M=${SWG_PORT_ROOT}
L=$(readlink -f "${1:-$M/build/current64}"); TREE=$(sed -n 's/^tree=//p' $L/BUILDINFO)
export SWG_WASM64=1 SWG_SRC_TREE=$M/.src-trees/$TREE
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1; source $M/flags.sh
T=$M/app/tests; W=$(mktemp -d /tmp/claude-1000/imm32.XXXXXX)
LIBS="$L/sharedFoundation.a $L/sharedMemoryManager.a $L/sharedDebug.a $L/sharedSynchronization.a $L/sharedThread.a $L/sharedLog.a $L/sharedFile.a $L/fileInterface.a $L/sharedCompression.a $L/zlib.a $L/archive.a $L/sharedRegex.a $L/sharedFoundation.a"
TINC="-I$R/external/3rd/library/directx9/include -I$R/engine/shared/library/sharedRegex/include/public"
LINK="-O2 -sENVIRONMENT=node,worker -sEXIT_RUNTIME=1 -sPROXY_TO_PTHREAD=1 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1048576 -sDEFAULT_PTHREAD_STACK_SIZE=1048576 --js-library $R/wasm/win32/js/library_swg_win32.js -Wl,--start-group $LIBS -Wl,--end-group $LDFLAGS $SWG_CRT_WRAP $SWG_USERFS_LINK"
IMM=$R/engine/client/library/clientUserInterface/src/linux/WasmImm32.cpp
{
  echo "imm32_test: $(date -Is) tree=$TREE set=$L test sha256=$(sha256sum $T/imm32_test.cpp | cut -c1-16) WasmImm32.cpp sha256=$(sha256sum $IMM | cut -c1-16)"
  if em++ $CXXFLAGS $INC $TINC $T/imm32_test.cpp $IMM -o $W/imm32_test.js $LINK 2> $W/build.log; then
    timeout 120 node $W/imm32_test.js 2>&1 | grep -v '^\[win32\]'; echo "exit=${PIPESTATUS[0]}"
  else grep -m10 error $W/build.log; echo "imm32_test: BUILD FAILED"; fi
} > ${P3S_OUT:-$H}/imm32_test.out 2>&1   # P3S_OUT: the flywheel p3s prove runner's private dir
rm -rf "$W"; tail -2 ${P3S_OUT:-$H}/imm32_test.out; grep -q "^exit=0$" ${P3S_OUT:-$H}/imm32_test.out

#!/usr/bin/env bash
# P3 latent: build winmain_startup_test.cpp as wasm64 against a frozen tree (app/src/WinMainStartup.cpp from
# <tree>/../.. is not frozen; the master copy is used, its sha256 is logged) and a published set, run under node.
# Usage: winmain_startup_test.sh [set]   Output: winmain_startup_test.log here (WINMAIN_LOG=<path>: there instead,
# used by the flywheel p3s prove runner so a prove never reads a log another run is writing).
set -u
H=$(cd "$(dirname "$0")" && pwd); M=${SWG_PORT_ROOT}
WS=${WINMAIN_SRC_DIR:-$M/app/src}   # directory holding the WinMainStartup.cpp under test
L=$(readlink -f "${1:-$M/build/current64}"); export SWG_SRC_TREE=$M/.src-trees/$(sed -n 's/^tree=//p' $L/BUILDINFO)
W=$(mktemp -d /tmp/claude-1000/p3l-winmain.XXXXXX)
(
echo "winmain_startup_test: $(date -Is) tree=$(basename $SWG_SRC_TREE) set=$L WinMainStartup.cpp=$WS sha256=$(sha256sum $WS/WinMainStartup.cpp | cut -c1-16)"
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1; export SWG_WASM64=1; source $M/flags.sh
LIBS="$L/sharedFoundation.a $L/sharedMemoryManager.a $L/sharedDebug.a $L/sharedSynchronization.a $L/sharedThread.a $L/sharedLog.a $L/sharedFile.a $L/fileInterface.a $L/sharedCompression.a $L/zlib.a $L/archive.a $L/sharedRegex.a $L/sharedFoundation.a"
em++ $CXXFLAGS $INC -I$WS $H/winmain_startup_test.cpp -o $W/t.js -O2 -sENVIRONMENT=node,worker -sEXIT_RUNTIME=1 \
  -sPROXY_TO_PTHREAD=1 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1048576 -sDEFAULT_PTHREAD_STACK_SIZE=1048576 \
  --js-library $R/wasm/win32/js/library_swg_win32.js -Wl,--start-group $LIBS -Wl,--end-group $LDFLAGS $SWG_CRT_WRAP $SWG_USERFS_LINK \
  2> $W/build.log || { grep -m10 error $W/build.log; echo "winmain_startup_test: BUILD FAILED"; exit 1; }
timeout 300 node $W/t.js 2>&1 | grep -v '^\[win32\]'
exit ${PIPESTATUS[0]}
) > ${WINMAIN_LOG:-$H/winmain_startup_test.log} 2>&1
rc=$?; rm -rf "$W"; cat ${WINMAIN_LOG:-$H/winmain_startup_test.log}; exit $rc

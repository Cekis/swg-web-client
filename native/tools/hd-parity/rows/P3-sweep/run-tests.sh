#!/usr/bin/env bash
# rows/P3-sweep/run-tests.sh [set] (P3 sweep, 21 Dec 2026). ONE heavy-run job for every compile/run of the sweep:
#  1. p3s_port_test.cpp as wasm64 against the published set's libstlport.a -> p3s_port_test.log
#     (P3S_STLPORT=<archive> P3S_LOG=<name>: same test against a candidate libstlport.a, e.g. the num_put_float fix)
#  2. P3-latent winmain_startup_test.sh on the live app/src (fix landed 13:29) -> rows/P3-latent/winmain_startup_test.log
#  3. P3-latent pcre_utf8_test.sh with the LIVE build3rd.sh and PUBLISHED_EXPECT=1 -> rows/P3-latent/pcre_utf8_test.log
# Never queues further heavy-run jobs (the child scripts run inside this one's slice).
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
if ! grep -q heavy.slice /proc/self/cgroup 2>/dev/null && [ -z "${P3S_NO_HEAVY:-}" ]; then exec heavy-run bash "$0" "$@"; fi
M=${SWG_PORT_ROOT}
L=$(readlink -f "${1:-$M/build/current64}")
TREE=$(sed -n 's/^tree=//p' $L/BUILDINFO)
W=$(mktemp -d /tmp/claude-1000/p3s.XXXXXX 2>/dev/null || mktemp -d)
rc=0
# P3S_OUT=<dir> (flywheel p3s prove runner): every log goes there instead of the lane dirs
O=${P3S_OUT:-}; WL=${O:+$O/winmain_startup_test.log}; PL=${O:+$O/pcre_utf8_test.log}
STL=${P3S_STLPORT:-$L/libstlport.a}; LOG=${O:-$H}/${P3S_LOG:-p3s_port_test.log}
(
  echo "p3s_port_test: $(date -Is) tree=$TREE set=$L test sha256=$(sha256sum $H/p3s_port_test.cpp | cut -c1-16) libstlport.a=$STL sha256=$(sha256sum $STL | cut -c1-16)"
  source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1; export SWG_WASM64=1 SWG_SRC_TREE=$M/.src-trees/$TREE; source $M/flags.sh
  # the set's libstlport.a(dll_main.o) news through MemoryManager: link the same engine base as winmain_startup_test
  LIBS="$STL $L/sharedFoundation.a $L/sharedMemoryManager.a $L/sharedDebug.a $L/sharedSynchronization.a $L/sharedThread.a $L/sharedLog.a $L/sharedFile.a $L/fileInterface.a $L/sharedCompression.a $L/zlib.a $L/archive.a $L/sharedRegex.a $L/sharedFoundation.a"
  em++ $CXXFLAGS $INC -O2 --profiling-funcs $H/p3s_port_test.cpp -o $W/t.js -sENVIRONMENT=node,worker -sEXIT_RUNTIME=1 -sPROXY_TO_PTHREAD=1 \
    -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1048576 -sDEFAULT_PTHREAD_STACK_SIZE=1048576 --js-library $R/wasm/win32/js/library_swg_win32.js \
    -Wl,--start-group $LIBS -Wl,--end-group $(echo $LDFLAGS | sed 's|[^ ]*/libstlport\.a||') $SWG_CRT_WRAP $SWG_USERFS_LINK 2> $W/build.log \
    || { grep -m10 error $W/build.log; echo "p3s_port_test: BUILD FAILED"; exit 1; }
  P3S_TRACE=${P3S_TRACE:-} timeout 90 node $W/t.js 2>&1 | grep -v '^\[win32\]'; exit ${PIPESTATUS[0]}
) > $LOG 2>&1 || rc=1
tail -1 $LOG
[ -n "${P3S_ONLY_PORT:-}" ] && { rm -rf "$W"; exit $rc; }
WINMAIN_LOG=${WL:-$M/logs/hd-parity/rows/P3-latent/winmain_startup_test.log} bash $M/logs/hd-parity/rows/P3-latent/winmain_startup_test.sh "$L" > /dev/null 2>&1 || rc=1
tail -1 ${WL:-$M/logs/hd-parity/rows/P3-latent/winmain_startup_test.log}
PCRE_LOG=${PL:-$M/logs/hd-parity/rows/P3-latent/pcre_utf8_test.log} PUBLISHED_EXPECT=1 bash $M/logs/hd-parity/rows/P3-latent/pcre_utf8_test.sh $M/build3rd.sh "$L" > /dev/null 2>&1 || rc=1
tail -1 ${PL:-$M/logs/hd-parity/rows/P3-latent/pcre_utf8_test.log}
rm -rf "$W"; exit $rc

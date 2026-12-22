#!/usr/bin/env bash
# rows/SYS-sweep/run-tests.sh <frozen wasm64 tree> [set dir] (SYS sweep, 21 Dec 2026). Heavy: run it through heavy-run.
# Builds and runs, against exactly this tree and set, the wasm64 tests the SYS rows rest on, the same way
# app/tests/run-wasm64.sh does (single-file tests: its run(); script tests: its SYS loop):
#   debughelp_test remotedebug_npos_test sysparity_test win32add_test crt_test crtlong_test wide_test snprintf_test crtformat_test
#   lglcd_test stlport_mt_test crt_snprintf_msvc_test net_winsock64_test osfile_errors_test collision_twist_test
#   nextgen_save_test
# Output: work/<tree name>/<name>.out, each with a first line `# sys-sweep tree=<tree name> set=<set name> date=...`.
# check_sys.py accepts a test either from a flywheel-stamped logs/wasm64-tests/<name>.out for the tree, or from here.
# Set default: the newest build/sets64/* whose BUILDINFO names the tree.
set -u
H=$(cd "$(dirname "$0")" && pwd)
M=${SWG_PORT_ROOT}
TREE=$(readlink -f "$1"); TN=$(basename $TREE)
SET=${2:-$(for b in $(ls -d $M/build/sets64/*/ $M/flywheel/sets/$TN-*/ 2>/dev/null | sort -r); do grep -q "^tree=$TN\$" $b/BUILDINFO 2>/dev/null && { echo ${b%/}; break; }; done)}
[ -n "$SET" ] || { echo "sys run-tests: no published set for $TN"; exit 2; }
export SWG_WASM64=1 SWG_SRC_TREE=$TREE LIBDIR=$SET
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
source $M/flags.sh
W=$H/work/$TN; mkdir -p $W; T=$M/app/tests; L=$SET
LIBS="$L/sharedFoundation.a $L/sharedMemoryManager.a $L/sharedDebug.a $L/sharedSynchronization.a $L/sharedThread.a $L/sharedLog.a $L/sharedFile.a $L/fileInterface.a $L/sharedCompression.a $L/zlib.a $L/archive.a $L/sharedRegex.a $L/sharedFoundation.a"
TINC="-I$R/external/3rd/library/directx9/include -I$R/engine/shared/library/sharedRegex/include/public"
LINK="-O2 -sENVIRONMENT=node,worker -sEXIT_RUNTIME=1 -sPROXY_TO_PTHREAD=1 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1048576 -sDEFAULT_PTHREAD_STACK_SIZE=1048576 --js-library $R/wasm/win32/js/library_swg_win32.js -Wl,--start-group $LIBS -Wl,--end-group $LDFLAGS $SWG_CRT_WRAP $SWG_USERFS_LINK"
HDR="# sys-sweep tree=$TN set=$(basename $SET) date=$(date -Is)"
summary=""; rc=0
for n in ${SYS_SINGLE-debughelp_test remotedebug_npos_test sysparity_test win32add_test crt_test crtlong_test wide_test snprintf_test crtformat_test}; do
  extra=$(sed -n 's|^// R3-LINK: ||p' $T/$n.cpp)
  if em++ $CXXFLAGS $INC $TINC $T/$n.cpp -o $W/$n.js $LINK $extra 2> $W/$n.build.log; then
    { echo "$HDR"; timeout 300 node $W/$n.js 2>&1; } > $W/$n.out; r=$?
  else { echo "$HDR"; echo "$n: BUILD FAILED"; grep -m5 error $W/$n.build.log; } > $W/$n.out; r=1; fi
  [ $r = 0 ] && summary="$summary $n=PASS" || { summary="$summary $n=FAIL"; rc=1; }
done
_crt_staged=""; [ -f $R/engine/shared/library/sharedFoundation/src/linux/WasmCrtSnprintf.cpp ] || _crt_staged=$M/logs/hd-parity/rows/STLport-CRT/staged/platform
for t in ${SYS_SCRIPTS-lglcd_test:$M/logs/p11/lglcd.sh stlport_mt_test:$T/stlport_mt_test.sh crt_snprintf_msvc_test:$T/crt_snprintf_msvc_test.sh net_winsock64_test:$T/net_winsock64_test.sh osfile_errors_test:$T/run-osfile-errors64.sh collision_twist_test:$T/run-collision-twist64.sh nextgen_save_test:$T/run-nextgen-save64.sh}; do
  n=${t%%:*}; s=${t#*:}; d=$W/sys/$n; rm -rf $d; mkdir -p $d
  LIBDIR=$L OUT=$d HEAVY_RUN_CHILD=1 STAGED=$_crt_staged timeout 1200 bash $s > $W/$n.script.log 2>&1; r=$?
  [ -s $d/$n.out ] || r=1
  { echo "$HDR"; cat $d/$n.out 2>/dev/null || echo "$n: no output (script rc=$r)"; } > $W/$n.out
  [ $r = 0 ] && summary="$summary $n=PASS" || { summary="$summary $n=FAIL"; rc=1; }
done
echo "sys run-tests ($TN, set $(basename $SET)):$summary" | tee $W/SUMMARY
exit $rc

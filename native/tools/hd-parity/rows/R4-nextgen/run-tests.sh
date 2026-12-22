#!/usr/bin/env bash
# R4-nextgen unit tests on wasm64. Same compile/link line as app/tests/run-wasm64.sh (flags.sh, SWG_WASM64=1, its LINK
# flags and Win32 JS library), plus the archive objects under test, which run-wasm64.sh has no hook for.
#   run-tests.sh [test...]   (default: gamefeel_test animation_nextgen_test movie_playback_test)
# LIBDIR defaults to build/current64. Logs: logs/wasm64-tests/<name>.{out,build.log}. Exit 0 = all pass.
set -u
export SWG_WASM64=1
# Headers and the Win32 JS library come from the frozen tree the set was built from (set BUILDINFO tree=), so the JS
# library matches the archives. Override with SWG_SRC_TREE.
M0=${SWG_PORT_ROOT}
L=${LIBDIR:-$M0/build/current64}
export SWG_SRC_TREE=${SWG_SRC_TREE:-$M0/.src-trees/$(sed -n 's/^tree=//p' $L/BUILDINFO)}
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
source ${SWG_PORT_ROOT}/flags.sh
OUT=${OUT:-$M/logs/wasm64-tests}; mkdir -p $OUT; T=$M/app/tests
X=$(mktemp -d /tmp/claude-1000/s/701360851382/scratchpad/r4-XXXX 2>/dev/null || mktemp -d)
LIBS="$L/sharedFoundation.a $L/sharedMemoryManager.a $L/sharedDebug.a $L/sharedSynchronization.a $L/sharedThread.a $L/sharedLog.a $L/sharedFile.a $L/fileInterface.a $L/sharedCompression.a $L/zlib.a $L/sharedFoundation.a"
LINK="-O2 -sENVIRONMENT=node,worker -sEXIT_RUNTIME=1 -sPROXY_TO_PTHREAD=1 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1048576 -sDEFAULT_PTHREAD_STACK_SIZE=1048576 --js-library $R/wasm/win32/js/library_swg_win32.js"
member() { # archive name-fragment -> extracted .o path (the exact published object)
  local a=$1 m; m=$(llvm-ar t $a | grep -F "$2" | head -1); [ -n "$m" ] || { echo "missing $2 in $a" >&2; return 1; }
  (cd $X && llvm-ar x $a "$m") && echo $X/$m
}
FF=$M/third_party/prefix-ffmpeg8-w64
FFL="$FF/lib/libavformat.a $FF/lib/libavcodec.a $FF/lib/libswscale.a $FF/lib/libswresample.a $FF/lib/libavutil.a"
rc=0; summary=""
run() { # name extra-objects/flags...
  local n=$1; shift
  if em++ $CXXFLAGS $INC $T/$n.cpp "$@" -o $OUT/$n.js $LINK ${NOLIBS:+-Wl,--no-whole-archive} $([ -n "${NOLIBS:-}" ] || echo "-Wl,--start-group $LIBS -Wl,--end-group") $LDFLAGS 2> $OUT/$n.build.log; then
    if timeout 600 node $OUT/$n.js > $OUT/$n.out 2>&1; then summary="$summary $n=PASS"; else summary="$summary $n=FAIL"; rc=1; fi
  else summary="$summary $n=BUILD-FAIL"; rc=1; grep -m5 error $OUT/$n.build.log; fi
}
for t in ${@:-gamefeel_test animation_nextgen_test movie_playback_test}; do case $t in
  # The native GameFeel test defines its own global operator new/delete (allocation counting), so the engine
  # allocator archives are not linked into it; the units under test reference none of them.
  gamefeel_test) NOLIBS=1 run $t $(for u in CameraDynamics CosmeticHitStop TraumaCameraShake XInputHaptics; do member $L/clientObject.a "src__linux__$u.o"; done);;
  animation_nextgen_test) run $t $(member $L/clientSkeletalAnimation.a src__linux__SkeletonNextGenSolver.o);;
  movie_playback_test) run $t -I$R/engine/client/library/clientGraphics/src/Bink -sNODERAWFS=1 $L/libswgmovie.a $FFL;;
  *) echo "unknown test $t"; rc=1;;
esac; done
rm -rf $X
echo "R4-nextgen wasm64 tests ($L):$summary"
exit $rc

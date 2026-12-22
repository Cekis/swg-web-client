#!/usr/bin/env bash
# shipped_options_test.sh: shipped_options_test as wasm64 under node, linked with the client's own archives (LIBDIR).
# SETTINGS = the shipped settings file (default hd/remaster_gfx.cfg of this repository). Exit 0 = pass.
set -u
export SWG_WASM64=${SWG_WASM64:-1}
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
source ${SWG_PORT_ROOT}/flags.sh
T=$(dirname "$(readlink -f "$0")"); SETTINGS=$(readlink -f "${SETTINGS:-$T/../../../hd/remaster_gfx.cfg}")
L=${LIBDIR:-$M/build/current64}; OUT=${OUT:-$M/logs/wasm64-tests/shipped_options}; mkdir -p $OUT; export TMPDIR=$OUT
printf '[SharedFile]\n\tmaxSearchPriority=99\n' > $OUT/client.cfg
em++ $CXXFLAGS $INC -O2 -c $T/shipped_options_test.cpp -o $OUT/t.o 2> $OUT/test.build.log || { grep -m10 error $OUT/test.build.log; exit 2; }
LIBS=$(printf "$L/%s.a " sharedUtility sharedFile sharedFoundation sharedMemoryManager sharedDebug sharedSynchronization sharedThread sharedLog fileInterface sharedCompression zlib unicode sharedMath sharedRandom)
em++ -O2 $OUT/t.o -sENVIRONMENT=node,worker -sEXIT_RUNTIME=1 -sPROXY_TO_PTHREAD=1 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1048576 -sDEFAULT_PTHREAD_STACK_SIZE=1048576 \
  -sFORCE_FILESYSTEM=1 --js-library ${WIN32_JS:-$R/wasm/win32/js/library_swg_win32.js} $SWG_USERFS_LINK --embed-file $OUT/client.cfg@/client.cfg --embed-file "$SETTINGS@/remaster_gfx.cfg" \
  -Wl,--start-group $LIBS -Wl,--end-group $LDFLAGS $SWG_CRT_WRAP -o $OUT/shipped_options_test.js 2> $OUT/link.log || { grep -m20 -E "error|undefined" $OUT/link.log; exit 2; }
rc=0; for mode in hd original; do timeout 60 node $OUT/shipped_options_test.js $mode || rc=1; done > $OUT/shipped_options_test.out 2>&1
cat $OUT/shipped_options_test.out; echo "shipped_options_test rc=$rc"; exit $rc

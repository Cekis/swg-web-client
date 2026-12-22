#!/usr/bin/env bash
# run-nextgen-save64.sh (files lane, 2026-12-21): nextgen_save_test as wasm64 under node, in the SWGUSERFS game
# folder (same link as run-userfs64.sh) with NextGenOptionsBridge.cpp from the tree under test. LIBDIR = archive set.
# Output: $OUT/nextgen_save_test.out (default logs/wasm64-tests/nextgen_save). Exit 0 = pass.
set -u
export SWG_WASM64=${SWG_WASM64:-1}
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
source ${SWG_PORT_ROOT}/flags.sh
L=${LIBDIR:-$M/build/current64}; OUT=${OUT:-$M/logs/wasm64-tests/nextgen_save}; mkdir -p $OUT; export TMPDIR=$OUT
T=$M/app/tests
SRC=${OSFILE_SRC:-$R/engine/shared/library/sharedFile/src/linux/OsFile.cpp}
NG=$R/nextgen/UiNextGenHooks
LIBS="$L/sharedFoundation.a $L/sharedMemoryManager.a $L/sharedDebug.a $L/sharedSynchronization.a $L/sharedThread.a $L/sharedLog.a $L/sharedFile.a $L/fileInterface.a $L/sharedCompression.a $L/zlib.a $L/sharedFoundation.a"
FI="-I$R/engine/shared/library/sharedFile/src/shared -I$(dirname $SRC)"
em++ $CXXFLAGS $INC $FI -O2 -c $SRC -o $OUT/OsFile.o 2> $OUT/OsFile.build.log || { grep -m10 error $OUT/OsFile.build.log; exit 2; }
em++ $CXXFLAGS $INC -I$NG -O2 -c $NG/NextGenOptionsBridge.cpp -o $OUT/NextGenOptionsBridge.o 2> $OUT/bridge.build.log || { grep -m10 error $OUT/bridge.build.log; exit 2; }
em++ $CXXFLAGS $INC $FI -I$NG -I$NG/tests -O2 -c $T/nextgen_save_test.cpp -o $OUT/nextgen_save_test.o 2> $OUT/test.build.log || { grep -m10 error $OUT/test.build.log; exit 2; }
em++ -O2 $OUT/nextgen_save_test.o $OUT/NextGenOptionsBridge.o $OUT/OsFile.o -sENVIRONMENT=node,worker -sEXIT_RUNTIME=1 -sPROXY_TO_PTHREAD=1 -sALLOW_MEMORY_GROWTH=1 \
  -sSTACK_SIZE=1048576 -sDEFAULT_PTHREAD_STACK_SIZE=1048576 -sFORCE_FILESYSTEM=1 \
  --js-library ${WIN32_JS:-$R/wasm/win32/js/library_swg_win32.js} $SWG_USERFS_LINK -sEXPORTED_RUNTIME_METHODS=FS --pre-js $T/nextgen_save_pre.js \
  -Wl,--start-group $LIBS -Wl,--end-group $LDFLAGS $SWG_CRT_WRAP -o $OUT/nextgen_save_test.js 2> $OUT/link.log || { grep -m20 "error" $OUT/link.log; exit 2; }
NEXTGEN_STOCK_CFG=$R/nextgen/NextGenConfig/presets/nextgen_stock_safe.cfg timeout 300 node $OUT/nextgen_save_test.js > $OUT/nextgen_save_test.out 2>&1; rc=$?
tail -4 $OUT/nextgen_save_test.out; grep FAIL $OUT/nextgen_save_test.out | head
echo "nextgen_save_test rc=$rc ($L, $R)"; exit $rc

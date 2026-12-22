#!/usr/bin/env bash
# hdng_gl07_gate_test.sh (Claude HD-NEXTGEN lane, 21 Dec 2026): builds hdng_gl07_gate_test as wasm64 (flags.sh,
# SWG_WASM64=1) and runs it under node. Inputs, all read-only: native hd-cut Direct3d9.cpp, the gate header
# graphics/gfx-claude-hd/src/Gl07ParityGate.h, the FROZEN tree's NextGenOptionsBridge.cpp (SWG_SRC_TREE, default
# master/src) and the shipped HD v2.9 cfgs (app/cfg/hd-v29). Output: $OUT/hdng_gl07_gate_test.{js,out,build.log}.
set -u
export SWG_WASM64=1
M=${SWG_PORT_ROOT}
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
source $M/flags.sh
TR=$(readlink -f ${SWG_SRC_TREE:-$M/src})
B=$TR/nextgen/UiNextGenHooks
GATE=${GATE_DIR:-$M/graphics/gfx-claude-hd/src}
D3D=$M/.src-trees/hd-cut-f53d6ec7/src/engine/client/application/Direct3d9/src/win32/Direct3d9.cpp
OUT=${OUT:-$M/logs/wasm64-tests}; mkdir -p $OUT; n=hdng_gl07_gate_test
L=${LIBDIR:-$M/build/current64}
LIBS="$L/sharedFoundation.a $L/sharedMemoryManager.a $L/sharedDebug.a $L/sharedSynchronization.a $L/sharedThread.a $L/sharedLog.a $L/sharedFile.a $L/fileInterface.a $L/sharedCompression.a $L/zlib.a $L/sharedFoundation.a"
TMP=$(mktemp -d "${TMPDIR:-/tmp}/$n.XXXX"); trap 'rm -rf "$TMP"' EXIT
em++ $CXXFLAGS -O1 -I$GATE -I$B $M/app/tests/$n.cpp $B/NextGenOptionsBridge.cpp -o $OUT/$n.js \
  -sENVIRONMENT=node -sEXIT_RUNTIME=1 -sNODERAWFS=1 -sALLOW_MEMORY_GROWTH=1 -sPROXY_TO_PTHREAD=1 \
  -sSTACK_SIZE=1048576 -sDEFAULT_PTHREAD_STACK_SIZE=1048576 -Wl,--start-group $LIBS -Wl,--end-group $LDFLAGS $SWG_CRT_WRAP 2> $OUT/$n.build.log \
  || { tail -20 $OUT/$n.build.log; exit 2; }
{ echo "# tree=$(basename $TR) gate=$(sha256sum $GATE/Gl07ParityGate.h | cut -c1-16) bridge=$(sha256sum $B/NextGenOptionsBridge.cpp | cut -c1-16)"
  timeout 120 node $OUT/$n.js "$D3D" "$GATE/Gl07ParityGate.h" "$M/app/cfg/hd-v29" "$TMP"; echo "rc=$?"; } > $OUT/$n.out 2>&1
cat $OUT/$n.out
grep -q "^$n: [0-9]* checks, 0 failures" $OUT/$n.out

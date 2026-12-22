#!/usr/bin/env bash
# R3-engine: P15-00011 (Footprint.cpp:630 portal floor re-attach). Compiles sharedCollision Footprint.cpp from a tree
# (default: R3 work tree) with the wasm64 client flags and proves the native WIN32 block is compiled in: the object
# must call CellProperty::getDestinationCell(Vector const&, Vector const&, float&, bool) const, which only that block
# calls. Writes footprint_check.log. Build-level proof; the runtime walk-through-portal test is on the board.
set -uo pipefail
R3=$(cd "$(dirname "$0")" && pwd); TREE=${1:-$R3/work/t2}
export SWG_WASM64=1 SWG_SRC_TREE=$TREE
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
source ${SWG_PORT_ROOT}/flags.sh
INC="$(lib_inc sharedCollision shared) $INC"; o=$(mktemp -d)
f=$TREE/engine/shared/library/sharedCollision/src/shared/core/Footprint.cpp
{ echo "tree $TREE"; echo "Footprint.cpp sha256 $(sha256sum < $f | cut -c1-16)"
if em++ $CXXFLAGS -O2 $INC -c $f -o $o/Footprint.o 2>$o/err; then
  n=$(${EMSDK}/upstream/bin/llvm-nm -C $o/Footprint.o | grep -c 'U CellProperty::getDestinationCell(Vector const&, Vector const&, float&, bool) const')
  if [ "$n" -ge 1 ]; then echo "footprint_check: 1 checks, 0 failures (portal re-attach block compiled in)"; else echo "footprint_check: 1 checks, 1 failures (block compiled out)"; fi
else echo "footprint_check: compile FAILED"; head -5 $o/err; fi; } > $R3/footprint_check.log
cat $R3/footprint_check.log; rm -rf $o

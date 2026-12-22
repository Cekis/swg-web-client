#!/usr/bin/env bash
# rows/UNOWNED2/compile.sh <tree> <src.cpp|-dM> <out.o> [<quote dir>]: one clientGame TU with the tree's pinned wasm64
# flags, exactly as build.sh compiles it (-O2, lib_inc clientGame). <quote dir> (for a rewritten copy of a tree file):
# resolve its "..." includes from the original directory and map its path to that directory, so __FILE__ is unchanged.
# -dM: print the predefined macros of those flags instead. <out.o> = -fsyntax-only: only type-check <src>.
set -uo pipefail
export SWG_WASM64=1 SWG_SRC_TREE=$(readlink -f "$1")
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
source ${SWG_PORT_ROOT}/flags.sh
INC="$(lib_inc clientGame client) $INC"
if [ "$2" = -dM ]; then exec em++ $CXXFLAGS -O2 $INC -dM -E -x c++ /dev/null; fi
if [ "$3" = -fsyntax-only ]; then exec em++ $CXXFLAGS -O2 $INC -fsyntax-only "$2"; fi
Q=(); [ -n "${4:-}" ] && Q=(-iquote "$4" -ffile-prefix-map="$(dirname "$2")=$4")
exec em++ $CXXFLAGS -O2 $INC "${Q[@]}" -c "$2" -o "$3"

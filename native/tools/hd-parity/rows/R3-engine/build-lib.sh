#!/usr/bin/env bash
# R3-engine: compile one library from the R3 work tree into the R3 LIBDIR (never build/current64).
# Same files and flags as master/build.sh with SWG_WASM64=1. Usage: build-lib.sh <lib> <grp>
set -uo pipefail
R3=${SWG_PORT_ROOT}/logs/hd-parity/rows/R3-engine
export SWG_WASM64=1 SWG_SRC_TREE=$R3/work/t2
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
source ${SWG_PORT_ROOT}/flags.sh
lib=$1; grp=${2:-shared}; B=$R3/work/build
obj=$B/obj/$grp/$lib; log=$B/log/$grp/$lib; rm -rf $obj $log; mkdir -p $obj $log $R3/work/lib
INC="$(lib_inc $lib $grp) $INC"
CXXFLAGS="$CXXFLAGS -O2 ${EXTRA:-}"
export CXXFLAGS INC obj log R
lib_files $lib $grp | xargs -r -P 8 -I{} sh -c 'f="{}"; n=$(echo "${f#$R/}" | sed "s|/|__|g; s|\.cpp$||"); em++ $CXXFLAGS $INC -c "$f" -o "$obj/$n.o" 2>"$log/$n.err" || echo "$f" >> "$log/FAILED"'
n=$(ls $obj/*.o 2>/dev/null | wc -l)
if [ -s $log/FAILED ]; then echo "$lib FAILED $(wc -l < $log/FAILED) of $((n + $(wc -l < $log/FAILED)))"; cat $log/FAILED; exit 1; fi
rm -f $R3/work/lib/.$lib.a.tmp && emar rcs $R3/work/lib/.$lib.a.tmp $obj/*.o && mv -f $R3/work/lib/.$lib.a.tmp $R3/work/lib/$lib.a && echo "$lib.a objects=$n"

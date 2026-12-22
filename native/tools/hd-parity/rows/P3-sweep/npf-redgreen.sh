#!/usr/bin/env bash
# rows/P3-sweep/npf-redgreen.sh [set] (P3 sweep, 21 Dec 2026). ONE heavy-run job: the num_put_float fix red/green.
#  candidate = the set's libstlport.a with num_put_float.o rebuilt from M/stlport/src (stlport/build.sh flags, wasm64)
#  red   : p3s_port_test against the published libstlport.a  -> npf_red.log
#  green : p3s_port_test against the candidate libstlport.a   -> npf_green.log  (candidate kept as npf-candidate/libstlport.a)
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
if ! grep -q heavy.slice /proc/self/cgroup 2>/dev/null; then exec heavy-run bash "$0" "$@"; fi
M=${SWG_PORT_ROOT}
L=$(readlink -f "${1:-$M/build/current64}")
C=$H/npf-candidate; mkdir -p $C; cp -f $L/libstlport.a $C/libstlport.a; chmod u+w $C/libstlport.a
( source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1; export SWG_WASM64=1; source $M/flags.sh
  S=$M/stlport
  em++ -std=c++14 -O2 $WASMFLAGS -Wno-everything $STLP -I$S/src -c $S/src/num_put_float.cpp -o $C/num_put_float.o 2> $C/build.err \
    && emar r $C/libstlport.a $C/num_put_float.o ) || { cat $C/build.err; echo "npf: candidate BUILD FAILED"; exit 1; }
echo "candidate: num_put_float.cpp sha256=$(sha256sum $M/stlport/src/num_put_float.cpp | cut -c1-16) lib sha256=$(sha256sum $C/libstlport.a | cut -c1-16)" > $C/CANDIDATE
P3S_NO_HEAVY=1 P3S_ONLY_PORT=1 P3S_LOG=npf_red.log bash $H/run-tests.sh "$L"
P3S_NO_HEAVY=1 P3S_ONLY_PORT=1 P3S_LOG=npf_green.log P3S_STLPORT=$C/libstlport.a bash $H/run-tests.sh "$L"

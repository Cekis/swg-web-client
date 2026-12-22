#!/usr/bin/env bash
# settings_poll_test.sh (Claude TOWN-CPU lane, 22 Dec 2026): patch 60, the browser no longer checks nextgen.cfg twice a second
# (each check waits for the page). Judges updateCuiAndNextGenConfig cut from SWG_SRC_TREE's ClientMain.cpp, run with the
# tree's real config watcher under node. Needs no LIBDIR. Exit 0 = pass.
set -u
M=${SWG_PORT_ROOT}; H=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
T=$(readlink -f ${SWG_SRC_TREE:-$M/src}); CPP=$T/game/client/application/SwgClient/src/win32/ClientMain.cpp
OUT=${OUT:-$M/logs/wasm64-tests}; mkdir -p $OUT; OUT=$(cd $OUT && pwd); O=$OUT/settings_poll_test.build; rm -rf $O; mkdir -p $O; LOG=$OUT/settings_poll_test.out
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
die() { echo "FAIL $1"; echo "settings_poll_test: FAILED"; }
judge() {
  echo "# tree=$(basename $T)"
  tr -d '\r' < $CPP | awk '/void updateCuiAndNextGenConfig\(float const elapsedTime\)/{on=1} on{print} on&&/^\t}/{exit}' > $O/browser.inc
  [ -s $O/browser.inc ] || { die "updateCuiAndNextGenConfig not found"; return 2; }
  python3 -I $H/settings_poll_native_text.py $O/browser.inc > $O/native.inc || { die "native text"; return 2; }
  local a b; a=$(grep -c 's_nextGenConfigWatcher\.poll' $CPP); b=$(grep -c 's_nextGenConfigWatcher\.poll' $O/browser.inc)
  [ "$a" = "$b" ] || { die "ClientMain.cpp polls outside updateCuiAndNextGenConfig ($a calls, $b inside)"; return 1; }
  em++ -std=c++14 -O2 -DNDEBUG -sMEMORY64=1 -fwasm-exceptions -I$T/nextgen/NextGenConfig -I$O $H/settings_poll_test.cpp $T/nextgen/NextGenConfig/NextGenConfig.cpp -Wl,--wrap=stat \
    -sEXIT_RUNTIME=1 -sENVIRONMENT=node -Wno-everything -o $O/t.js > $O/build.log 2>&1 || { die "build: $(grep -m3 error $O/build.log | cut -c1-300)"; return 2; }
  timeout 60 node $O/t.js > $O/run.log 2>&1; local rc=$?; cat $O/run.log
  local c; c=$(sed -n 's/^compared \([0-9]*\) checks, \([0-9]*\) wrong$/\1 \2/p' $O/run.log); [ -n "$c" ] || { die "the test did not finish (rc $rc)"; return 2; }
  echo "settings_poll_test: ${c% *} checks, ${c#* } failures"; [ $rc = 0 ] && [ "${c#* }" = 0 ]
}
judge > $LOG; rc=$?; tail -1 $LOG; exit $rc

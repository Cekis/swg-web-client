#!/usr/bin/env bash
# P3 latent: build PCRE 4.1 exactly as <build3rd.sh> builds it (default: the proposed copy in
# master/proposed/p3latent) into a scratch dir, then run pcre_utf8_test.c under node as wasm64 against it
# (EXPECT_UTF8=1) and against the published set's pcre.a (EXPECT_UTF8=$PUBLISHED_EXPECT, default 0: negative control
# while the set predates the fix; after the integrator rebuilds pcre with the fix run PUBLISHED_EXPECT=1 <live build3rd.sh>).
# Usage: pcre_utf8_test.sh [build3rd.sh] [set]    Output: pcre_utf8_test.log here. Exit 0 = both runs pass and the
# client-shape digests are equal (options-0 behaviour unchanged by the fix).
set -u
H=$(cd "$(dirname "$0")" && pwd)
M=${SWG_PORT_ROOT}
B3=${1:-$M/proposed/p3latent/build3rd.sh}; SET=$(readlink -f "${2:-$M/build/current64}")
W=$(mktemp -d /tmp/claude-1000/p3l-pcre.XXXXXX 2>/dev/null || mktemp -d)
LOG=${PCRE_LOG:-$H/pcre_utf8_test.log}   # PCRE_LOG: the flywheel p3s prove runner's private copy
(
echo "pcre_utf8_test: $(date -Is) build3rd=$B3 sha256=$(sha256sum "$B3" | cut -c1-16) set=$SET"
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
export SWG_WASM64=1; source $M/flags.sh
# the pcre) section of the given build3rd.sh, with SWG_BLD pointed at the scratch dir (nothing in build64 changes)
sect=$(awk '/^pcre\)/{f=1;next} f&&/;;$/{sub(/;;$/,"");print;exit} f' "$B3")
( SWG_BLD=$W; eval "$sect" ) || { echo "pcre_utf8_test: BUILD FAILED"; exit 1; }
echo "candidate compile line: $(grep -o 'emcc $CFLAGS -O2[^;]*' <<<"$sect")"
inc="-I$W/gen/pcre"
rc=0
for c in "1 $W/lib/pcre.a candidate" "${PUBLISHED_EXPECT:-0} $SET/pcre.a published"; do
  set -- $c
  emcc $CFLAGS -O2 -DEXPECT_UTF8=$1 $inc $H/pcre_utf8_test.c $2 -sENVIRONMENT=node -sEXIT_RUNTIME=1 -o $W/t$3.js \
    || { echo "pcre_utf8_test: link against $3 FAILED"; rc=1; continue; }
  node $W/t$3.js > $W/t$3.out 2>&1 || rc=1
  sed "s/^/[$3] /" $W/t$3.out
done
d1=$(sed -n 's/^client-shape digest \([0-9a-f]*\).*/\1/p' $W/tcandidate.out); d0=$(sed -n 's/^client-shape digest \([0-9a-f]*\).*/\1/p' $W/tpublished.out)
if [ -n "$d1" ] && [ "$d1" = "$d0" ]; then echo "client-shape digest equal ($d1): options-0 matching unchanged"; else echo "client-shape digest DIFFERS ($d1 vs $d0)"; rc=1; fi
[ $rc = 0 ] && echo "pcre_utf8_test: 2 runs, 0 failures" || echo "pcre_utf8_test: FAILED"
rm -rf "$W"
exit $rc
) > $LOG 2>&1
rc=$?; cat $LOG; exit $rc

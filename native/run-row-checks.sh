#!/usr/bin/env bash
# run-row-checks.sh <frozen tree> [libdir]: run every logs/hd-parity/rows/*/run-check.sh (or
# run-checks.sh, run.sh) on the tree before
# the ratchet, so code changes can reopen or close rows (the ratchet only reads each check.log). Generic: any row
# worker directory with a run-check.sh. Each result goes to logs/hd-parity/rows-last.tsv (worker, exit, last line);
# output to rows/<worker>/run-check.out. Never fatal (record-only); prints a one-line summary; exits 0.
# With [libdir] (build-all: the archives about to be published), the row workers' test runners listed in ROW_TESTS run
# first against those archives (LIBDIR=libdir, SWG_SRC_TREE=tree), because their checks read the test results.
set -uo pipefail
set +u; M=${SWG_PORT_ROOT}; set -u; M=${M:-$(cd "$(dirname "$0")" && pwd)}
T=$(readlink -f "$1"); LD=${2:-}; H=$M/logs/hd-parity
# Outside the lab: the rows read stamped test results through flywheel/ (proof slots and runners), which is lab tooling
# and not published. Say so and run nothing; in the lab flywheel/slot.py exists and nothing changes.
[ -f $M/flywheel/slot.py ] || { echo "row checks: skipped outside the lab (they read test results through flywheel/, which is not published)"; exit 0; }
ROW_TESTS=${ROW_TESTS:-"R3-engine R4-nextgen"}
# Every check reads the stamped test logs of THIS tree from its proof slot (flywheel/slot.py: FLYWHEEL_SET when given,
# e.g. by flywheel/prove.sh; else the published set's slot when built from this tree; else the tree's newest slot).
export FLYWHEEL_TREE=$(basename "$T")
# ...and the archive set being judged (FLYWHEEL_SET_DIR): a build-all candidate snapshot or a turn's published set.
# Checks with a set rule (P3 pcre/libstlport) compare against exactly this set, never "whatever is published".
_fsd() { python3 -I $M/flywheel/slot.py setdir "$T" 2>/dev/null; }
# Row-check slots (wasm64 integrator, 21 Dec 2026, for the P3 sweep): one pass at a time (the row scripts write their
# check.log in place), and right after each row (and each audio check) its checks.tsv logs are copied into the slot of
# the set being judged, logs/wasm64-tests/by-tree/<tree>/<setid>/_lanes/<M-relative> (MANIFEST + ROWLOGS), so the
# ratchet (ratchet.py through slot.resolve, RATCHET_SET from build-all) reads exactly that set's results and a later
# pass for another set cannot change them. The flat rows/*/check.log stay as the "latest" view.
[ -n "${ROW_CHECK_ORDER_ONLY:-}" ] || { exec 7>$H/.rowchecks.lock; flock 7; }
out=$H/rows-last.tsv; tmp=$out.tmp.$$; printf 'worker\texit\tsummary\n' > $tmp; n=0; bad=0
# Flywheel fresh-proof stage (flywheel/prove.sh): with [libdir], every registered test runner (app/tests, R3, R4, P11
# joystick/ffe, userfs, winsock) runs against exactly this tree and these archives and writes stamped logs, which the
# ratchet requires. It replaces the ROW_TESTS loop (R3/R4 are among its runners). SWG_FLYWHEEL_PROVE=0 skips it.
if [ -n "$LD" ] && [ -z "${SWG_FLYWHEEL:-}" ] && [ "${SWG_FLYWHEEL_PROVE:-1}" != 0 ] && [ -x $M/flywheel/prove.sh ]; then
  n=$((n + 1)); po=$H/prove-last.out.$$; bash $M/flywheel/prove.sh "$T" "$LD" --no-row-checks > $po 2>&1; rc=$?
  [ $rc = 0 ] || bad=$((bad + 1))
  printf '%s\t%s\t%s\n' "flywheel/prove" "$rc" "$(grep -m1 '^prove wasm' $po | tr '\t' ' ')" >> $tmp
  ROW_TESTS=""
  # the checks below read the slot that prove just wrote (flywheel/slot.py)
  ps=$(sed -n '1s/^prove: tree=\S* set=\(\S*\) .*/\1/p' $po); [ -n "$ps" ] && export FLYWHEEL_SET=$ps
  mv -f $po $H/prove-last.out
fi
unset FLYWHEEL_SET_DIR; sd=$(_fsd); [ -n "$sd" ] && export FLYWHEEL_SET_DIR=$(readlink -f "$sd")
SLOTD=$(python3 -I $M/flywheel/slot.py dir "$T" 2>/dev/null); declare -A RLOGS=() SNAPPED=()
if [ -n "$SLOTD" ]; then while IFS=$'\t' read -r _ lg _; do case $lg in logs/hd-parity/rows/*/*|logs/hd-parity/audio/*)
  k=${lg#logs/hd-parity/}; k=${k#rows/}; k=${k%%/*}; case " ${RLOGS[$k]:-} " in *" $lg "*) ;; *) RLOGS[$k]="${RLOGS[$k]:-} $lg";; esac;; esac; done < <(tail -n +2 $H/checks.tsv); fi
# snap <worker|audio>: that row's checks.tsv logs into the slot (a log prove already stamped there stays prove's)
snap() { [ -n "$SLOTD" ] || return 0; local lg r d; SNAPPED[$1]=1
  for lg in ${RLOGS[$1]:-}; do [ -f "$M/$lg" ] || continue; r=_lanes/$lg; d=$SLOTD/$r
    grep -qxF "$r" "$SLOTD/MANIFEST" 2>/dev/null && ! grep -qxF "$r" "$SLOTD/ROWLOGS" 2>/dev/null && continue
    mkdir -p "$(dirname "$d")"; cp -p "$M/$lg" "$d.tmp$$" && mv -f "$d.tmp$$" "$d"
    grep -qxF "$r" "$SLOTD/ROWLOGS" 2>/dev/null || { echo "$r" >> "$SLOTD/ROWLOGS"; echo "$r" >> "$SLOTD/MANIFEST"; }
  done; }
if [ -n "$LD" ]; then for w in $ROW_TESTS; do
  t=$H/rows/$w/run-tests.sh; [ -f $t ] || continue; n=$((n + 1))
  LIBDIR=$LD SWG_SRC_TREE=$T timeout 3600 bash $t > $H/rows/$w/run-tests.out 2>&1; rc=$?
  [ $rc = 0 ] || bad=$((bad + 1))
  printf '%s\t%s\t%s\n' "$w/run-tests" "$rc" "$(tail -1 $H/rows/$w/run-tests.out | tr '\t' ' ')" >> $tmp
done; fi
# Order: glob order (run-check.sh, then run-checks.sh, then run.sh), except that a worker listed in AFTER runs only once
# every worker it reads a check.log from has run, so it never reads the previous pass's result. AFTER is
# "worker:dep,dep ..." (P3-sweep's check_p3s.py reads UNOWNED2/, FU-files/ and P3-latent/check.log). Workers not listed
# keep their glob position. A dependency that has no check script is ignored.
AFTER=${ROW_CHECK_AFTER-"P3-sweep:UNOWNED2,FU-files,P3-latent"}
CHECKS=(); for c in $H/rows/*/run-check.sh $H/rows/*/run-checks.sh $H/rows/*/run.sh; do [ -f "$c" ] && CHECKS+=("$c"); done
wk() { basename "$(dirname "$1")"; }
deps_of() { local e; for e in $AFTER; do [ "${e%%:*}" = "$1" ] && echo "${e#*:}" | tr ',' ' '; done; }
ORDERED=(); declare -A DONE=() HELD=() PLACED=()
place() { local c=$1 w d ok h x; [ -n "${PLACED[$c]:-}" ] && return; w=$(wk "$c"); ok=1
  for d in $(deps_of "$w"); do
    for x in "${CHECKS[@]}"; do [ "$(wk "$x")" = "$d" ] && [ -z "${DONE[$d]:-}" ] && ok=0; done
  done
  if [ $ok = 1 ]; then ORDERED+=("$c"); DONE[$w]=1; PLACED[$c]=1; unset 'HELD[$c]'
    for h in "${!HELD[@]}"; do place "$h"; done
  else HELD[$c]=1; fi; }
for c in "${CHECKS[@]}"; do place "$c"; done
for h in "${!HELD[@]}"; do ORDERED+=("$h"); done   # a dependency cycle: run what is left rather than skip it
[ -n "${ROW_CHECK_ORDER_ONLY:-}" ] && { rm -f $tmp; for c in "${ORDERED[@]}"; do echo "$(wk "$c")/$(basename "$c")"; done; exit 0; }
for c in "${ORDERED[@]}"; do
  [ -f "$c" ] || continue; w=$(basename $(dirname $c)); n=$((n + 1))
  timeout 1800 bash "$c" "$T" > $(dirname $c)/run-check.out 2>&1; rc=$?; snap "$w"
  [ $rc = 0 ] || bad=$((bad + 1))
  printf '%s\t%s\t%s\n' "$w/$(basename $c)" "$rc" "$(tail -1 $(dirname $c)/run-check.out | tr '\t' ' ')" >> $tmp
done
# P2 audio checks (logs/hd-parity/audio): each <name>.py / <name>.sh <tree> rewrites <name>.log, which checks.tsv reads.
for c in $H/audio/*.py $H/audio/*.sh; do
  [ -f "$c" ] || continue; n=$((n + 1)); lg=${c%.*}.log
  case $c in *.py) timeout 1800 python3 -I "$c" "$T" > $lg.tmp 2>&1;; *) timeout 1800 bash "$c" "$T" > $lg.tmp 2>&1;; esac; rc=$?
  mv -f $lg.tmp $lg; snap audio; [ $rc = 0 ] || bad=$((bad + 1))
  printf '%s\t%s\t%s\n' "audio/$(basename $c)" "$rc" "$(tail -1 $lg | tr '\t' ' ')" >> $tmp
done
# rows that no check script rewrites this pass (e.g. R2-game/portdiff.log) are still snapped: the slot then holds
# every log the ratchet reads for this set
for k in "${!RLOGS[@]}"; do [ -n "${SNAPPED[$k]:-}" ] || snap "$k"; done
[ -n "$SLOTD" ] && cp -p $tmp "$SLOTD/rows-last.tsv"
mv -f $tmp $out
echo "row checks: $n run, $bad nonzero ($out${SLOTD:+; slot $SLOTD})"
exit 0

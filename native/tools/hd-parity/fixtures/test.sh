#!/usr/bin/env bash
# Fixture self-test for ratchet.sh. Uses a throwaway ledger (fixtures/.state) and the real app/tests + logs/wasm64-tests
# for proofs (crt_test passes; abi64_test.out is empty, so its proof must be rejected). Prints PASS/FAIL per case.
set -u
H=$(cd "$(dirname "$0")/.." && pwd); F=$H/fixtures; S=$F/.state; rm -rf "$S"; mkdir -p "$S"
export RATCHET_STATE=$S RATCHET_GEN_ROOT=$F/empty-gen; unset RATCHET_ACCEPT RATCHET_SET RATCHET_REQUIRE_STAMP
# flywheel: proofs read a private log dir whose logs carry the prove.sh stamp for the fixture tree ("tree")
TLOG=$S/tlog; mkdir -p $TLOG; export RATCHET_TESTS_LOG=$TLOG
STAMPER="python3 -I $H/../../flywheel/stamp.py"
printf 'crt_test: 12 checks, 0 failures\n' | $STAMPER write $TLOG/crt_test.out - tree=tree set=fx-set runner=app rc=0
: | $STAMPER write $TLOG/abi64_test.out - tree=tree set=fx-set runner=app rc=0
fails=0
use() { export RATCHET_TSV_COMPILE=$F/$1/compile.tsv RATCHET_TSV_DIVERGENCE=$F/$1/divergence.tsv RATCHET_TSV_CONFIG=$F/$1/config.tsv; }
expect() { local want=$1 name=$2; shift 2; "$@" >"$S/$name.out" 2>&1; local got=$?
  if [ $got = $want ]; then echo "PASS $name (exit $got)"; else echo "FAIL $name (exit $got, want $want)"; sed 's/^/    /' "$S/$name.out"; fails=$((fails+1)); fi; }
check() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fails=$((fails+1)); fi; }
idof() { awk -F'\t' -v k="$1" 'index($0,k){print $1; exit}' "$S/backlog.tsv"; }

use f1; expect 0 baseline env RATCHET_FREEZE=fx-1 $H/ratchet.sh $F/tree
check "baseline counts: 9 rows, 7 open, 5 player" "jq -e '.totals|.rows==9 and .open==7 and .open_player==5' $S/counts.json >/dev/null"
K=$(idof GlobalMemoryStatusEx); C=$(idof 'no clipboard'); O=$(idof 'Os replaced')
printf 'id\tproof\tby\tdate\n%s\ttest:crt_test\tP13-system\t2026-12-21\n%s\ttest:abi64_test\tP11-input-window\t2026-12-21\nnot-a-row\ttest:crt_test\tx\t2026-12-21\n' "$K" "$C" > $S/proof.tsv
printf 'id\towner\tdate\n%s\tP3-wasm64\t2026-12-21\n' "$O" > $S/claims.tsv

use f2; expect 0 progress env RATCHET_FREEZE=fx-2 $H/ratchet.sh $F/tree
check "id stable across line move" "grep -q \"^$K\" $S/backlog.tsv"
check "valid proof closes row" "awk -F'\t' -v k=$K '\$1==k && \$8==\"test:crt_test\"' $S/backlog.tsv | grep -q ."
check "empty-log proof rejected, row open" "awk -F'\t' -v k=$C '\$1==k && \$8==\"\" && /proof rejected/' $S/backlog.tsv | grep -q ."
check "stray proof id reported" "jq -e '.proofs.stray_ids==[\"not-a-row\"]' $S/counts.json >/dev/null"
check "claim overrides generator owner" "awk -F'\t' -v k=$O '\$1==k && \$5==\"P3-wasm64\"' $S/backlog.tsv | grep -q ."
check "player open 5 -> 4, delta -1" "jq -e '.totals.open_player==4 and .delta.open_player==-1' $S/counts.json >/dev/null"

use f3; expect 1 new-player-row env RATCHET_FREEZE=fx-3 $H/ratchet.sh $F/tree
check "failing freeze is not the next baseline" "jq -e '.baseline==\"fx-2\"' $S/counts.json >/dev/null"
expect 0 accepted-rise env RATCHET_FREEZE=fx-3 RATCHET_ACCEPT='bink census came online' $H/ratchet.sh $F/tree
use f4; expect 1 owner-lost env RATCHET_FREEZE=fx-4 $H/ratchet.sh $F/tree
use f5; expect 1 bad-owner-tag env RATCHET_FREEZE=fx-5 $H/ratchet.sh $F/tree
check "bad tag reported" "grep -q P99-bogus $S/bad-owner-tag.out"

use f6; expect 1 unknown-severity-rise env RATCHET_FREEZE=fx-6u $H/ratchet.sh $F/tree
unset RATCHET_TSV_COMPILE RATCHET_TSV_DIVERGENCE RATCHET_TSV_CONFIG
cp $S/history.jsonl $S/h.before
expect 2 missing-generator env RATCHET_FREEZE=fx-6 $H/ratchet.sh $F/tree
check "state untouched after generator failure" "cmp -s $S/history.jsonl $S/h.before"
expect 0 generator-run-sh env RATCHET_GEN_ROOT=$F/gen RATCHET_FREEZE=fx-7 $H/ratchet.sh $F/tree
expect 3 usage $H/ratchet.sh
check "STATUS.md rendered with trend" "grep -q '## Trend' $S/STATUS.md && grep -q fx-7 $S/STATUS.md"
check "history has 7 freezes (fx-3 replaced)" "[ \$(wc -l < $S/history.jsonl) = 7 ]"

# flywheel stamp cases, in a separate ledger: baseline closes K with a stamped log, then the same log is made stale
S2=$F/.state2; rm -rf $S2; mkdir -p $S2; export RATCHET_STATE=$S2; cp $S/proof.tsv $S/claims.tsv $S2/
use f2; expect 0 stamp-baseline env RATCHET_FREEZE=fs-1 $H/ratchet.sh $F/tree
check "stamped log closes row" "awk -F'\t' -v k=$K '\$1==k && \$8==\"test:crt_test\"' $S2/backlog.tsv | grep -q ."
printf 'crt_test: 12 checks, 0 failures\n' > $TLOG/crt_test.out
expect 1 unstamped-log-reopens env RATCHET_FREEZE=fs-2 $H/ratchet.sh $F/tree
check "unstamped log rejected as stale" "grep -q 'has no flywheel stamp' $S2/backlog.tsv"
printf 'crt_test: 12 checks, 0 failures\n' | $STAMPER write $TLOG/crt_test.out - tree=wasm64-older set=fx-set runner=app rc=0
expect 1 other-tree-log-reopens env RATCHET_FREEZE=fs-3 $H/ratchet.sh $F/tree
check "other-tree log rejected" "grep -q 'produced against tree wasm64-older' $S2/backlog.tsv"
printf 'crt_test: 12 checks, 0 failures\n' | $STAMPER write $TLOG/crt_test.out - tree=tree set=fx-set runner=app rc=0
expect 1 other-set-log-reopens env RATCHET_FREEZE=fs-4 RATCHET_SET=fx-other $H/ratchet.sh $F/tree
check "other-set log rejected" "grep -q 'produced against set fx-set' $S2/backlog.tsv"
expect 0 fresh-stamp-closes-again env RATCHET_FREEZE=fs-5 RATCHET_SET=fx-set $H/ratchet.sh $F/tree
check "counts record stamp requirement" "jq -e '.stamp_required==true and .set==\"fx-set\"' $S2/counts.json >/dev/null"
expect 0 older-freeze-remeasure env RATCHET_FREEZE=fs-0 $H/ratchet.sh $F/tree
check "older freeze has no later baseline" "jq -e '.baseline==null' $S2/counts.json >/dev/null"
check "older freeze keeps its place in history" "[ \"\$(head -1 $S2/history.jsonl | jq -r .freeze)\" = fs-0 ]"
echo "fixture failures: $fails"; exit $((fails>0))

#!/usr/bin/env bash
# freeze64.sh: freeze the current overlay tree for the wasm64 build. Runs overlay.sh, copies the new tree
# (symlinks kept) to .src-trees/wasm64-<stamp>, replaces every link into the mutable layers (platform/,
# patches/, proposed/) with a real copy, and pins it with .pin-wasm64-<stamp> (overlay.sh never deletes it).
# Upstream links point at the read-only nextgen / SWG Source trees, so the result is frozen.
# Pins master/flags.sh as <tree>/FLAGS.sh (flags.sh then sources it for SWG_SRC_TREE=<tree>).
# Writes FROZEN.sha256 (sha256 of every materialized layer file and FLAGS.sh) and prints the path and its digest.
# Then runs the parity ratchet on the frozen tree, record-only (same as build-all.sh): the result goes into
# <tree>/FROZEN.parity (not part of FROZEN.sha256) and the ratchet's own history. SWG_PARITY=0 skips it;
# Record-only at freeze time (publishing is gated in build-all.sh, after the row tests ran on the new archives);
# SWG_FREEZE_PARITY_GATE=1 makes a broken ratchet fail the freeze (the tree is kept, marked FROZEN.parity FAIL).
set -euo pipefail
set +u; M=${SWG_PORT_ROOT}; set -u; M=${M:-$(cd "$(dirname "$0")" && pwd)}; cd $M
# stray-file gate: patch/editor leftovers (*.orig, *.rej, *~) in the mutable layers would be frozen and shipped.
stray=$(find platform patches \( -name '*.orig' -o -name '*.rej' -o -name '*~' \) -print)
[ -z "$stray" ] || { echo "freeze refused: stray patch/editor files under platform/ or patches/ (move them to logs/):"; echo "$stray"; exit 1; }
./overlay.sh >/dev/null
src=$(readlink -f src); stamp=$(date +%Y%m%d-%H%M%S); F=$M/.src-trees/wasm64-$stamp
touch $F.partial 2>/dev/null || true
cp -a "$src" "$F"; touch "$F/.pin-wasm64-$stamp"; rm -f "$F"/.pin-build-all* "$F"/.pin-published* 
( cd "$F" && find . -type l -printf '%p\t%l\n' ) | awk -F'\t' -v m="$M/" 'index($2, m"platform/")==1 || index($2, m"patches/")==1 || index($2, m"proposed/")==1' |
while IFS=$'\t' read -r p t; do cp --remove-destination "$t" "$F/$p"
  l=${t#$M/}; printf '%s\t%s\n' "${p#./}" "${l%%/*}" >> "$F/FROZEN.layers"; done   # each layer file's layer (tu_diff origin)
# SWG_FREEZE_PINS=<file>: lines "<sha256 prefix> <tree path> <source file>": freeze the handed-off version of a file
# whose live layer copy has moved on (the source's sha must start with the prefix; the tree path must exist).
if [ -n "${SWG_FREEZE_PINS:-}" ]; then while read -r h p s; do
  case "$h" in ''|\#*) continue;; esac
  [ -e "$F/$p" ] && [ "$(sha256sum < "$s" | cut -c1-${#h})" = "$h" ] || { echo "freeze pin failed: $h $p $s"; exit 1; }
  cp --remove-destination "$s" "$F/$p"; echo "pinned $p $h"
done < "$SWG_FREEZE_PINS"; fi
cp -a $M/stlport/stlport "$F/stlport-include"   # pinned STLport headers (flags.sh uses them for this tree)
cp -p $M/flags.sh "$F/FLAGS.sh"   # pinned compiler/link flags (flags.sh sources nothing else); in FROZEN.sha256
( cd "$F" && find . -type f ! -name '.pin-*' ! -name FROZEN.sha256 ! -name FROZEN.layers -print0 | sort -z | xargs -0 sha256sum ) > "$F/FROZEN.sha256"
rm -f $F.partial
parity="parity ratchet: not run"
if [ "${SWG_PARITY:-1}" != 0 ]; then
  rows=$(./run-row-checks.sh "$F")   # per-row checks first: the ratchet reads their check.log
  prc=0; logs/hd-parity/ratchet.sh "$F" ${SWG_PARITY_INSTALL:+"$SWG_PARITY_INSTALL"} > logs/hd-parity/last-freeze.log 2>&1 || prc=$?
  case $prc in 0) parity="parity ratchet: ok";; 1) parity="parity ratchet: FAIL (open player-visible rows rose or an owner was lost)";;
    2) parity="parity ratchet: census unavailable";; *) parity="parity ratchet: error $prc";; esac
  # outside the lab the native comparison is not published (see build-all.sh): say so; in the lab nothing changes
  [ $prc = 2 ] && [ ! -f logs/hd-parity/pair.py ] && { parity="parity ratchet: skipped outside the lab (the native comparison logs/hd-parity/pair.py and its reference build are not published)"; prc=0; }
  [ -f logs/hd-parity/counts.json ] && [ $prc -le 1 ] && parity="$parity; $rows; $(jq -c '{freeze,totals,open_by_census,gate:.gate.ok}' logs/hd-parity/counts.json || echo counts-unreadable)"
fi
echo "$parity" > "$F/FROZEN.parity"; echo "$parity"
echo "$F frozen: $(wc -l < $F/FROZEN.sha256) layer files, FROZEN.sha256 $(sha256sum $F/FROZEN.sha256 | cut -c1-16)"
# closed rows that reopen also break the gate (ratchet.py records them in diff_vs_baseline.reopened), unless accepted
[ "${prc:-0}" = 0 ] && [ -f logs/hd-parity/counts.json ] && [ -z "${RATCHET_ACCEPT:-}" ] && \
  [ "$(jq -r '.diff_vs_baseline.reopened // 0' logs/hd-parity/counts.json 2>/dev/null || echo 0)" != 0 ] && { prc=1; parity="$parity; FAIL: closed rows reopened"; }
[ "${SWG_FREEZE_PARITY_GATE:-0}" = 1 ] && [ "${prc:-0}" != 0 ] && { echo "parity gate failed (see logs/hd-parity/STATUS.md)"; exit 1; }
exit 0

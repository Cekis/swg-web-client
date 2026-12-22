#!/usr/bin/env bash
# rows/TEX-identity/run-check.sh <frozen tree> (wasm64 integrator, 21 Dec 2026; Codex 19:31): identity proof for the 8
# divergence hunks of clientGraphics Texture.cpp that are native HD text (the divergence census diffs patches/ against
# nextgen, not HD). Proof: the tree's Texture.cpp with the c14dae84 lock hunk reverse-applied is byte-identical to
# native HD hd-cut-f53d6ec7 Texture.cpp, so every hunk outside the lock is HD's own text. The 4 lock hunks keep
# test:texture_race_test. Writes check.log here: one "ok <key> ..." line per hunk key, or "FAIL ...".
set -uo pipefail
D=$(cd "$(dirname "$0")" && pwd); M=${SWG_PORT_ROOT}
T=$(readlink -f "$1"); R=engine/client/library/clientGraphics/src/shared/Texture.cpp
HD=$M/.src-trees/hd-cut-f53d6ec7/src/$R; P=$M/proposed/win32-align/texture-race/texture-race.patch
PSHA=c14dae8472874c79c4218127404de1595733de3d342a8ae3a2fd2fda18b4299c
KEYS="div-patch-logic-34a9cbe5d293 div-patch-logic-3688389c1ab4 div-patch-logic-4d3ff1afb262 div-patch-logic-4f761862fb63 div-patch-logic-6a17014c4ca0 div-patch-logic-7ba670d909f3 div-patch-logic-8392e7ff9ce5 div-patch-logic-c01195d298c7"
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT; out=$D/check.log.tmp.$$; fail=0
{
  echo "# tree=$(basename $T) Texture.cpp sha256=$(sha256sum < $T/$R | cut -c1-16) hd-cut sha256=$(sha256sum < $HD | cut -c1-16)"
  echo "$PSHA  $P" | sha256sum -c --status || { echo "FAIL lock patch $P is not c14dae84"; fail=1; }
  if [ $fail = 0 ]; then
    mkdir -p $W/$(dirname $R); cp $T/$R $W/$R
    if cmp -s $W/$R $HD; then how="tree file is HD byte for byte (no lock in this tree)"
    elif (cd $W && filterdiff -i "*/$R" "$P" 2>/dev/null || awk -v f="a/$R" '/^--- /{p=($2==f)} p' "$P") > $W/tex.patch && [ -s $W/tex.patch ] \
         && (cd $W && patch -s -R -p1 --no-backup-if-mismatch < $W/tex.patch) && cmp -s $W/$R $HD; then how="tree file = HD + exactly the c14dae84 Texture.cpp hunk"
    else echo "FAIL Texture.cpp of $(basename $T) is not native HD outside the c14dae84 lock hunk"; fail=1; fi
  fi
  [ $fail = 0 ] && for k in $KEYS; do echo "ok $k hd-identical: $how (hd-cut-f53d6ec7 $(sha256sum < $HD | cut -c1-16))"; done
  # set4 objects (compile rows com-tu-diff-c4278cb94f33 Texture.o / -dbec36624eed TextureList.o; Codex 19:36): the linked
  # graphics set's members are exactly the objects Codex's runs1 race proof ran (result.sha b646a9f5), every run PASS.
  Q=$M/../qualification/desktop/texture185; RS=$Q/runs1/result.sha; f2=0
  echo "b646a9f5e52d9526  -" | { read h _; [ "$(sha256sum < $RS | cut -c1-16)" = "$h" ]; } || { echo "FAIL runs1/result.sha is not b646a9f5"; f2=1; }
  [ $f2 = 0 ] && { (cd $Q/runs1 && sha256sum -c --status result.sha) || { echo "FAIL runs1 files do not match result.sha"; f2=1; }; }
  ar=$HOME/emsdk/upstream/bin/llvm-ar; mkdir -p $W/x
  [ $f2 = 0 ] && (cd $W/x && $ar x $Q/set4/clientGraphics.a Texture.o TextureList.o) || f2=1
  for o in Texture TextureList; do cmp -s $W/x/$o.o $Q/runs1/$o.o || { echo "FAIL set4 $o.o != runs1/$o.o"; f2=1; }
    cmp -s $W/x/$o.o $Q/new/$o.o || { echo "FAIL set4 $o.o != texture185/new/$o.o (not built from 185855)"; f2=1; }; done
  n=$(ls $Q/runs1/run-*.txt | wc -l); p=$(grep -l '^PASS ' $Q/runs1/run-*.txt | wc -l); [ $n = 6 ] && [ $p = 6 ] || { echo "FAIL runs1: $p of $n runs PASS"; f2=1; }
  # set4's two objects were compiled from 185855's frozen Texture.cpp/TextureList.cpp: they prove a tree whose two files
  # are byte-identical to those (185855 and later freezes that did not touch them); any other tree is skipped.
  for o in Texture TextureList; do G=engine/client/library/clientGraphics/src/shared/$o.cpp
    cmp -s $T/$G $M/.src-trees/wasm64-20261221-185855/$G || { echo "skip set4-objects: $(basename $T) $o.cpp differs from 185855 (set4's source)"; f2=2; }; done
  if [ $f2 = 0 ]; then echo "ok com-tu-diff-c4278cb94f33 set4-object: Texture.o == runs1/Texture.o == texture185/new (185855), 6/6 race PASS (result.sha b646a9f5)"
    echo "ok com-tu-diff-dbec36624eed set4-object: TextureList.o == runs1/TextureList.o == texture185/new (185855), 6/6 race PASS (result.sha b646a9f5)"
  elif [ $f2 = 1 ]; then fail=$((fail+1)); fi
  echo "TEX-identity: $(( $(echo $KEYS | wc -w) + (f2 == 2 ? 0 : 2) )) checks, $fail failures (8 hd-identity hunks$([ $f2 = 2 ] || echo " + 2 set4 objects"))"
} > $out
mv -f $out $D/check.log; tail -1 $D/check.log; exit $fail

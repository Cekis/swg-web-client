#!/usr/bin/env bash
# rows/P3-sweep/prove-runner.sh (flywheel prove runner "p3s"): runs the P3 sweep's stamped tests (run-tests.sh:
# p3s_port_test, winmain_startup_test, pcre_utf8_test; imm32-run.sh: imm32_test) against exactly the tree and archives
# prove.sh is proving (SWG_SRC_TREE, LIBDIR), so P3 rows never go stale after a freeze. The P3 scripts read the tree
# from <set>/BUILDINFO, so this builds a temporary set view: symlinks to LIBDIR's archives plus BUILDINFO tree=<tree>.
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
: "${SWG_SRC_TREE:?}" "${LIBDIR:?}"
# A published set whose BUILDINFO names this tree is used as is (check_p3s.py requires pcre_utf8_test to name the
# published set's real path); otherwise (build-all's pre-publish snapshot) a temporary view stamped with the tree.
if [ "$(sed -n 's/^tree=//p' "$LIBDIR/BUILDINFO" 2>/dev/null)" = "$(basename "$SWG_SRC_TREE")" ]; then V=$(readlink -f "$LIBDIR")
else
  V=$(mktemp -d /tmp/claude-1000/p3s-view.XXXXXX); trap 'rm -rf "$V"' EXIT
  for a in "$LIBDIR"/*.a; do ln -s "$(readlink -f "$a")" "$V/$(basename "$a")"; done
  { echo "tree=$(basename "$SWG_SRC_TREE")"; [ -f "$LIBDIR/BUILDINFO" ] && grep -v '^tree=' "$LIBDIR/BUILDINFO"; } > "$V/BUILDINFO"
fi
rc=0; export P3S_OUT=${OUT:?}; mkdir -p "$OUT"   # private logs; prove.sh harvests them into the slot + lane paths
P3S_NO_HEAVY=1 bash "$H/run-tests.sh" "$V" || rc=1
HEAVY_RUN_CHILD=1 bash "$H/imm32-run.sh" "$V" || rc=1
grep -hE 'checks, [0-9]+ failures|runs, [0-9]+ failures' "$OUT/p3s_port_test.log" "$OUT/imm32_test.out" "$OUT/winmain_startup_test.log" "$OUT/pcre_utf8_test.log" 2>/dev/null | tail -4
echo "p3s runner rc=$rc"; exit $rc

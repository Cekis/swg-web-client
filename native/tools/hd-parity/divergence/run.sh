#!/usr/bin/env bash
# P15 divergence census. Usage: run.sh [FROZEN_TREE] [OUTDIR]
#   FROZEN_TREE defaults to the newest master/.src-trees/wasm64-* that has a FROZEN.sha256.
#   OUTDIR defaults to this directory. Regenerates rows.tsv, summary.md, counts.txt, branches-equal.tsv,
#   patch-type-only.tsv, gfxstub-classes.tsv and gfxstub-unresolved.txt deterministically. overrides.tsv is read, never written.
# Read-only on every input. Needs python3, diff, rg, llvm-nm, llvm-cxxfilt. CPU only; ~10 s.
# Inputs can be redirected with SWG_MASTER, SWG_UPSTREAM, SWG_QUAL, SWG_CODEX_DESKTOP, SWG_CODEX_TERRAIN,
# SWG_CODEX_WINDOW, SWG_CODEX_PRESENCE, SWG_BUILD_OBJ (see census.py).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
M=${SWG_MASTER:-${SWG_PORT_ROOT}}
TREE=${1:-}
if [ -z "$TREE" ]; then
  for t in $(ls -d "$M"/.src-trees/wasm64-* | sort -r); do [ -f "$t/FROZEN.sha256" ] && { TREE=$t; break; }; done
fi
[ -f "$TREE/FROZEN.sha256" ] || { echo "not a frozen tree: $TREE" >&2; exit 2; }
OUT=${2:-$HERE}
cd "$OUT"   # census.py imports nothing from cwd; -I keeps the interpreter isolated
exec python3 -I "$HERE/census.py" "$TREE" "$OUT"

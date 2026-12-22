#!/usr/bin/env bash
# Rebuild the WASM source overlay: upstream nextgen sources (read-only, per-file symlinks),
# SWG Source Linux platform files where nextgen has none, then our own platform files (master/platform).
# Default layers: upstream, SWG Source linux, platform/, patches/.
# PROPOSED=1 additionally overlays proposed/ (behaviour-affecting upstream patches awaiting a decision; see NOTES.md);
# such a tree is marked with src/.proposed and is NOT the clean platform-layer build.
set -euo pipefail
# Upstream: the native HD shipping source (hd-base 8ceea362 + Codex release cut f53d6ec7, cut2/src.sha fbbc56fe), pinned
# private and read-only. SWG_UPSTREAM=nextgen selects the previous nextgen upstream.
NS=$([ "${SWG_UPSTREAM:-hd}" = nextgen ] && echo ${SWG_NEXTGEN_SRC} || echo ${SWG_PORT_ROOT}/.src-trees/hd-cut-f53d6ec7/src)
XS=${SWG_SOURCE_SRC}
M=${SWG_PORT_ROOT}
# Safe while others compile: build a new tree under .src-trees/, then atomically repoint the src symlink
# (rename of a symlink). The previous tree is kept (in-flight compiles keep reading it); older ones are removed.
# Only overlay trees are ever deleted; platform/, patches/, proposed/ are never touched.
T=$M/.src-trees; mkdir -p "$T"
# One overlay run at a time (a concurrent run must not delete a tree another run is still building).
exec 9>"$M/.overlay.lock"; flock 9
if [ -d "$M/src" ] && [ ! -L "$M/src" ]; then mv "$M/src" "$T/legacy-$(date +%s%N)"; ln -sfn "$(ls -d "$T"/legacy-* | tail -1)" "$M/src"; fi
NEW=$T/tree-$(date +%Y%m%d%H%M%S%N)-$$
R=$NEW; mkdir -p "$R/engine"
for p in engine/shared engine/client external game nextgen; do [ -d "$NS/$p" ] && mkdir -p "$R/$(dirname $p)" && cp -rs "$NS/$p" "$R/$p"; done
for d in "$XS"/engine/shared/library/*/src/linux; do
  n=$(basename "$(dirname "$(dirname "$d")")")
  [ -e "$R/engine/shared/library/$n/src/linux" ] || { [ -d "$R/engine/shared/library/$n/src" ] && cp -rs "$d" "$R/engine/shared/library/$n/src/linux"; }
done
lay() { ( cd "$1" && find . -type f ) | while read -r f; do mkdir -p "$R/$(dirname "$f")"; ln -sfn "$1/$f" "$R/$f"; done; }
lay "$M/platform"
# patches/: upstream fixes that cannot change native behaviour (code MSVC never instantiated); see NOTES.md.
lay "$M/patches"
# Case-correct links for mis-cased #include paths (native build was case-insensitive); see NOTES.md.
python3 -I "$M/caselinks.py" "$R" > "$M/logs/caselinks.txt"
if [ "${PROPOSED:-0}" = 1 ]; then lay "$M/proposed"; touch "$R/.proposed"; msg="overlay ok (WITH proposed upstream patches)"; else msg="overlay ok"; fi
# Atomic swap: new symlink beside src, then rename over it (rename(2) replaces the old link atomically).
PREV=$(readlink -f "$M/src" 2>/dev/null || true)
ln -sfn "$NEW" "$M/.src.new.$$" && mv -T "$M/.src.new.$$" "$M/src"
# Keep the new and the previous tree; remove older ones.
for t in "$T"/*; do [ "$t" = "$NEW" ] || [ "$t" = "$PREV" ] || ls "$t"/.pin-* >/dev/null 2>&1 || rm -rf "$t"; done
echo "$msg -> $(basename "$NEW")"

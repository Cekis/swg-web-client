#!/usr/bin/env bash
# terrain_options_test.sh (Claude GAME-UI lane, 22 Dec 2026): GU-39. Compiles SwgCuiOptTerrain.cpp ($1, default the
# tree's) unchanged against stub/all.h, builds the page as shipped (no "area" text) and checks what the grass and bush
# sliders can reach and what Defaults gives, with the shipped remaster settings and with stock ones. Exit 0 = pass.
set -u
# integrator 22 Dec (coordinator): run-wasm64.sh counts PASS only with a non-empty $OUT/terrain_options_test.out; when OUT is set, rerun
# this script with its whole output in that file, print it too, and keep the exit code.
if [ -n "${OUT:-}" ] && [ -z "${_SWG_OUTFILE:-}" ]; then mkdir -p "$OUT"; _SWG_OUTFILE=1 bash "$0" "$@" > "$OUT/terrain_options_test.out" 2>&1; rc=$?; cat "$OUT/terrain_options_test.out"; exit $rc; fi
M=${SWG_PORT_ROOT}; H=$(dirname "$(readlink -f "$0")")
F=$(readlink -f ${1:-${SWG_SRC_TREE:-$M/src}/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiOptTerrain.cpp})
O=$(mktemp -d); trap 'rm -rf $O' EXIT
for h in $(sed -n 's/\r$//;s/^#include "\(.*\)"/\1/p' $F); do mkdir -p $O/$(dirname $h); echo "#include \"$H/stub/all.h\"" > $O/$h; done
cat > $O/main.cpp <<'C'
#include "swgClientUserInterface/SwgCuiOptTerrain.h"
std::map<std::string, float> ConfigFile::v; float ClientProceduralTerrainAppearance::grass, ClientProceduralTerrainAppearance::bush;
std::map<std::string, SwgCuiOptBase::S> SwgCuiOptBase::sliders; std::map<std::string, UISliderbar> SwgCuiOptBase::bars; UICheckbox SwgCuiOptBase::box;
static int n, f; static void is(char const *w, float got, float want) { ++n; if (got != want) { ++f; printf("FAIL %s: %.0f, want %.0f\n", w, got, want); } else printf("ok   %s: %.0f\n", w, got); }
static void page(float bushStart) { typedef ClientProceduralTerrainAppearance A; A::grass = 288; A::bush = bushStart; static UIBaseObject row; for (auto s : {"sliderFloraNearRadialDistance", "sliderFloraNonCollidableDistance"}) SwgCuiOptBase::bars[s].parent = &row; UIPage p; SwgCuiOptTerrain t(p); }
int main(int, char **a) { typedef ClientProceduralTerrainAppearance A; typedef SwgCuiOptBase O; char const *g = "sliderFloraNearRadialDistance", *b = "sliderFloraNonCollidableDistance"; float const bush = atof(a[1]);
 ConfigFile::v = {{"sceneGrade", 1}, {"dynamicNearFloraDistance", 288}, {"staticNonCollidableFloraDistance", 192}}; page(192);
 is("remaster: opening the page keeps grass", A::grass, 288); is("remaster: grass slider end", O::sliders[g].hi, 640); is("remaster: bush slider end", O::sliders[b].hi, bush);
 A::grass = 16; A::bush = 32; { UIPage p; SwgCuiOptTerrain t(p); t.resetDefaults(true); } is("remaster: Defaults grass", A::grass, 288); is("remaster: Defaults bush", A::bush, 192);
 ConfigFile::v.clear(); page(64); is("stock: grass slider end", O::sliders[g].hi, 64); is("stock: bush slider end", O::sliders[b].hi, 128);
 { UIPage p; SwgCuiOptTerrain t(p); t.resetDefaults(true); } is("stock: Defaults grass", A::grass, 32); is("stock: Defaults bush", A::bush, 64);
 printf("terrain_options_test: %d checks, %d failures\n", n, f); return f ? 1 : 0; }
C
grep -q '1024.f : 128.f' $F && B=1024 || B=640
clang++ -std=c++14 -w -include cstdlib -I$O $O/main.cpp $F -o $O/t || { echo "terrain_options_test=BUILD-FAIL"; exit 1; }
$O/t $B

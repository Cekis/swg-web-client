#!/bin/bash
# Builds the browser port's graphics layer from this folder: OUTDIR/screen2/libswg_webgl.a and OUTDIR/shader1/libswg_shader.a
# (plus OUTDIR/sha, OUTDIR/provides). wasm64 only. Same compile steps and flags as the build these archives were measured with.
# Usage: build.sh SRCDIR OUTDIR [extra -D flags for WebGL.cpp...]   (SRCDIR: this folder)
# Tree and flags: a frozen tree made by freeze64.sh, SWG_SRC_TREE=<tree> (its FLAGS.sh is used). In the lab the tree the
# layer was measured with is always used and its checksums must match; that tree is not published, so elsewhere the
# check is skipped and the script says so.
set -eo pipefail
umask 022
SRC=$(realpath "$1"); OUT=$(realpath -m "$2"); shift 2
# Files withheld from the public repository (see README.md here and HELD.md): stop before compiling, naming them.
missing=""; for f in translator/Assembly.inc translator/Layouts.inc draw/GradeCatalog.inc draw/GradeShader.inc source/ProfileBytes.inc draw/ContactBytes.inc; do
  [ -f "$SRC/$f" ] || missing="$missing $f"; done
[ -z "$missing" ] || { echo "graphics/webgl: stopped: this layer includes files that are withheld from the public repository, because they are derived from the original game's data or from compiled remaster shaders (README.md here, HELD.md):$missing" >&2; exit 1; }
M=${SWG_PORT_ROOT}
PIN=$M/.src-trees/wasm64-20261221-132927
if [ -d "$PIN" ]; then
  export SWG_SRC_TREE=$PIN
  sha256sum -c --status <<VERIFY
79e95c269fc2a31f62a09d6743e718b8e33a78495f999428a64d89023325e126  $SWG_SRC_TREE/FROZEN.sha256
37836d0cb113e61acdde403f79353aafe2ceab3921a121a695fbbba36aa59ca1  $SWG_SRC_TREE/FLAGS.sh
VERIFY
else
  [ -n "${SWG_SRC_TREE:-}" ] && [ -f "$SWG_SRC_TREE/FLAGS.sh" ] || { echo "graphics/webgl: stopped: set SWG_SRC_TREE to a frozen tree made by freeze64.sh (it has FLAGS.sh)" >&2; exit 1; }
  echo "graphics/webgl: building against $SWG_SRC_TREE; the checksum check of the tree this layer was measured with is skipped (that tree is not published)"
fi
export SWG_WASM64=1 LC_ALL=C EMCC_CORES=1 BINARYEN_CORES=1
# As in app/build-app.sh: SWG_JSPI (default 1; 0 = off) shows pictures straight from the game's thread. Use the same value for
# both scripts: a renderer built with it needs wasm/frame/FrameYield.cpp, which build-app.sh links only then.
if [ "${SWG_JSPI:-1}" = 1 ]; then set -- -DSWG_DIRECT_PRESENT "$@"; fi
mkdir -p "$OUT/objects" "$OUT/scratch" "$OUT/screen2" "$OUT/shader1"
export TMPDIR=$OUT/scratch
EMROOT=${EMSDK:-$HOME/emsdk}
source "$EMROOT/emsdk_env.sh" >/dev/null 2>&1
source "$SWG_SRC_TREE/FLAGS.sh"
test "$R" = "$SWG_SRC_TREE"
test "$SWG_W64FLAGS" = '-sMEMORY64=1'
G_INC="$(lib_inc clientGraphics client)"
C="$R/engine/client/library/clientGraphics"
cd "$SRC"
cc64(){ em++ $CXXFLAGS -O2 -ffunction-sections -fdata-sections -fno-strict-aliasing -ffp-contract=off -Idraw -Itranslator -I"$C/include/public" $G_INC $INC "$@"; }
printf '%s\n' "$*" > "$OUT/extra-flags"
cc64 -DSWG_GL_GATE -DSWG_TRANSFER_PRESENT '-DSWG_CANVAS="#draw"' -DSWG_GRADE_PROVIDER -DSWG_CONTACT -DSWG_GL07_RIVER -DSWG_GL07_RIVER_DEPTH -DSWG_NATIVE_MATERIALS -DSWG_NATIVE_TERRAIN -DSWG_NATIVE_COMPANIONS -DSWG_NATIVE_WORLD_AF -DSWG_GL07_OPACITY "$@" -c draw/WebGL.cpp -o "$OUT/objects/WebGL.o"
cc64 -Isource -I"$R/engine/shared/library/sharedFile/src/linux" -c source/Profile.cpp -o "$OUT/objects/Profile.o"
for unit in Pixel Vertex;do
 em++ $CXXFLAGS -O2 -ffp-contract=off -c translator/$unit.cpp -o "$OUT/objects/$unit.o"
done
em++ $CXXFLAGS -Itranslator -Idraw -DSWG_NATIVE_TERRAIN -DSWG_NATIVE_COMPANIONS "$@" -O2 -ffp-contract=off -c program/SwgProgram.cpp -o "$OUT/objects/SwgProgram.o"
rm -f "$OUT/screen2/libswg_webgl.a" "$OUT/shader1/libswg_shader.a"
emar rcs "$OUT/screen2/libswg_webgl.a" "$OUT/objects/WebGL.o" "$OUT/objects/Profile.o"
emar rcs "$OUT/shader1/libswg_shader.a" "$OUT"/objects/{Pixel,Vertex,SwgProgram}.o
for m in WebGL Profile Pixel Vertex SwgProgram;do
 "$EMROOT/upstream/bin/llvm-readobj" --file-headers "$OUT/objects/$m.o" | grep -q 'Arch: wasm64'
done
"$EMROOT/upstream/bin/llvm-nm" -g --defined-only "$OUT"/objects/*.o > "$OUT/provides"
# test-only strings must never reach a release object
if LC_ALL=C grep -alE 'rori-lab.txt|qaHd|rori-light.log|swgArmor' "$OUT"/objects/*.o;then echo "lab string in release object"; exit 71;fi
(cd "$OUT"; sha256sum screen2/libswg_webgl.a shader1/libswg_shader.a | tee sha)

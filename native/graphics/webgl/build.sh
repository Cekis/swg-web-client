#!/bin/bash
# GFX-RENDER lane (Claude) graphics build. Same toolchain, tree and flags as Codex's
# qualification/presence/surface92/live132927/build (set4: screen2/libswg_webgl.a ff5601dd,
# shader1/libswg_shader.a 6c5a6d74). wasm64 only.
# Usage: build.sh SRCDIR OUTDIR [extra -D flags for WebGL.cpp...]
# Output: OUTDIR/screen2/libswg_webgl.a, OUTDIR/shader1/libswg_shader.a, OUTDIR/sha
set -eo pipefail
umask 022
SRC=$(realpath "$1"); OUT=$(realpath -m "$2"); shift 2
W=${SWG_LAB}/evidence/akhd-stack/pass44/wasm
M=$W/master
export SWG_SRC_TREE=$M/.src-trees/wasm64-20261221-132927 SWG_WASM64=1 LC_ALL=C EMCC_CORES=1 BINARYEN_CORES=1
sha256sum -c --status <<VERIFY
79e95c269fc2a31f62a09d6743e718b8e33a78495f999428a64d89023325e126  $SWG_SRC_TREE/FROZEN.sha256
37836d0cb113e61acdde403f79353aafe2ceab3921a121a695fbbba36aa59ca1  $SWG_SRC_TREE/FLAGS.sh
VERIFY
mkdir -p "$OUT/objects" "$OUT/scratch" "$OUT/screen2" "$OUT/shader1"
export TMPDIR=$OUT/scratch
source "$HOME/emsdk/emsdk_env.sh" >/dev/null 2>&1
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
 "$HOME/emsdk/upstream/bin/llvm-readobj" --file-headers "$OUT/objects/$m.o" | grep -q 'Arch: wasm64'
done
"$HOME/emsdk/upstream/bin/llvm-nm" -g --defined-only "$OUT"/objects/*.o > "$OUT/provides"
if LC_ALL=C grep -alE 'rori-lab.txt|qaHd|rori-light.log|swgArmor' "$OUT"/objects/*.o;then echo "lab string in release object"; exit 71;fi
(cd "$OUT"; sha256sum screen2/libswg_webgl.a shader1/libswg_shader.a | tee sha)

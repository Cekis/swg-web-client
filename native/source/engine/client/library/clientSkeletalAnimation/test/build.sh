#!/usr/bin/env bash
# Build + run the scalar-vs-SSE skinning parity test (node, no browser/GPU).
# Data: python3 -I extract.py <serverdata>/appearance/mesh/X.mgn <serverdata>/appearance/skeleton/Y.skt $OUT/skin_X.bin
# (used: abyssin_m_body_l0 + all_b, hum_m_body_l0 + all_b, at_at_l0 + at_at; serverdata = extracted client TREs).
set -e
# TREE: overlay tree; LIBS: dir with the client archives (clientSkeletalAnimation.a etc.); OUT: work dir with skin_*.bin.
H=/tmp/claude-1000/s/701360851382/scratchpad; TREE=${TREE:-$H/tree}; LIBS=${LIBS:-$H/build/lib}; T=${OUT:-$H/ssetest}; SRC=$(cd "$(dirname "$0")" && pwd); M=${SWG_PORT_ROOT}
W=${SWG_LAB}/evidence/akhd-stack/pass44/wasm
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
export SWG_SRC_TREE=$TREE; source $M/flags.sh
inc="$(lib_inc clientSkeletalAnimation client)"
em++ $CXXFLAGS ${EXTRA:-$(cat $H/extra.txt)} $INC $inc -I$TREE/engine/client/library/clientSkeletalAnimation/src/shared -I$TREE/engine/client/library/clientSkeletalAnimation/src/shared/appearance \
  -c $SRC/skin_parity_test.cpp -o $T/skin_parity_test.o
# Archive copy without the library's own SoftwareBlend object (the test TU defines it).
cp $LIBS/clientSkeletalAnimation.a $T/csa.a
llvm-ar t $T/csa.a | grep SoftwareBlendSkeletalShaderPrimitive | xargs -r llvm-ar d $T/csa.a
SET=$(readlink -f $M/build/current); C=$W/terrain/build/sets/20261221-051814
libs="$T/csa.a $(ls $LIBS/*.a | grep -v clientSkeletalAnimation) $(ls $SET/*.a | grep -v 'sharedTemplate\.a\|sharedTemplateDefinition\.a') $C/clientGraphics.a $C/clientTerrain.a $C/sharedTerrain.a $C/clientTextureRenderer.a $C/clientParticle.a $C/alpha/libswg_webgl.a $W/shaders/point/web/libswg_shader.a $W/terrain/build/dpvs/dpvs.a"
em++ $LDFLAGS -O0 $T/skin_parity_test.o -Wl,--start-group $libs -Wl,--end-group -sERROR_ON_UNDEFINED_SYMBOLS=0 -sNODERAWFS=1 \
  -sALLOW_MEMORY_GROWTH=1 -sEXIT_RUNTIME=1 -sENVIRONMENT=node -o $T/skin_parity_test.js 2> $T/link.log || { tail -20 $T/link.log; exit 1; }
cd $T; rc=0; for b in skin*.bin; do echo "== $b"; node skin_parity_test.js $b || rc=1; done; exit $rc

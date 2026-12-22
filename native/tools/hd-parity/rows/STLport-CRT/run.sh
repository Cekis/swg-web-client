#!/usr/bin/env bash
# STLport/CRT lane (Claude, 2026-12-21): rerunnable proof for the P13-system STLport/CRT backlog rows.
# usage: run.sh [frozen-tree]     (default: newest master/.src-trees/wasm64-* with FROZEN.sha256)
# Run it through heavy-run. CPU only: preprocessing plus a few -fsyntax-only compiles; no link, no browser.
#
# 1. live.py instruments two copies of the STLport headers: the frozen tree's stlport-include (wasm) and nextgen's
#    stlport453/stlport (the native client's STL, first on the native include path).
# 2. Both are preprocessed as each build compiles them: all_headers.cpp (every public STLport header) plus every
#    library source in RELEASE_OBJECTS_static.
#      wasm64: em++ with the frozen FLAGS.sh CXXFLAGS (-pthread, MEMORY64, 16-bit wchar_t), library sources from
#              master/stlport/src with stlport/build.sh's flags.
#      native: clang-cl --target=x86_64-pc-windows-msvc -fms-compatibility-version=18.00 (_MSC_VER 1800, v120)
#              /MT /Zc:wchar_t- with SwgClient.vcxproj Release|x64 defines; library sources with vc_common.mak's
#              RELEASE_static flags (/MT /O2 /DNDEBUG /D WIN32 /D _WINDOWS /D _STLP_NO_FORCE_INSTANTIATE /D _MBCS).
#              The MSVC CRT headers are xwin's (newer than VS2013); STLport's own config and branch selection
#              depend only on _MSC_VER, _MT, _WIN32/_WIN64/_M_X64 and WIN32, which are exact.
# 3. classify.py reads the backlog rows (P13-system, these paths) and decides each from the liveness maps, file
#    identity with nextgen, and the hand table in classify.py. Output: check.log, one "ok <id> <class> ..." or
#    "FAIL <id> ..." per row. checks.tsv registers one check per row (stlcrt-<id>) matching its ok line.
set -u
M=${SWG_PORT_ROOT}
W=$M/logs/hd-parity/rows/STLport-CRT
TREE=${1:-}
if [ -z "$TREE" ]; then for t in $(ls -d $M/.src-trees/wasm64-* | sort -r); do [ -f $t/FROZEN.sha256 ] && { TREE=$t; break; }; done; fi
N=${SWG_NEXTGEN_SRC}/external/3rd/library/stlport453
X=$HOME/.cache/cargo-xwin/xwin
WK=${WORK:-/tmp/stlcrt-$$}; mkdir -p $WK
[ -n "${WORK:-}" ] || trap 'rm -rf $WK' EXIT
export SWG_SRC_TREE=$TREE SWG_WASM64=1
source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1
source $M/flags.sh
python3 $W/live.py instrument $TREE/stlport-include $WK/w-inc
python3 $W/live.py instrument $N/stlport $WK/n-inc
# MSVC layout: STLport reaches the CRT as ../include/<h>; VS2013 kept them in one directory with typeinfo.h.
mkdir -p $WK/msvc/include
for f in $X/sdk/include/ucrt/* $X/crt/include/*; do ln -sf $f $WK/msvc/include/; done
printf '#include <vcruntime_typeinfo.h>\n' > $WK/msvc/include/typeinfo.h
WCXX=${CXXFLAGS//$SWG_STLP_INC/$WK/w-inc}
NCL="clang-cl --target=x86_64-pc-windows-msvc -fms-compatibility-version=18.00 /Zc:wchar_t- /EHsc /X -Wno-invalid-token-paste -I$WK/n-inc -I$WK/msvc/include -I$X/sdk/include/um -I$X/sdk/include/shared"
NAPP="/MT /DWIN32 /DNDEBUG /D_MBCS /D_WINDOWS /D_CRT_SECURE_NO_DEPRECATE=1 /D_ITERATOR_DEBUG_LEVEL=0"
NLIB="/MT /O2 /DNDEBUG /DWIN32 /D_WINDOWS /D_STLP_NO_FORCE_INSTANTIATE /D_MBCS"
objs=$(sed -n '/^RELEASE_OBJECTS_static=/,/^$/p' $M/stlport/src/common_macros.mak | grep -o '[a-z_0-9]*\.\$(OBJEXT)' | sed 's/\.\$(OBJEXT)//')
err=0
em++ $WCXX -E $W/all_headers.cpp > $WK/w-all.i 2> $WK/w-all.err || { echo "wasm all_headers -E failed"; cat $WK/w-all.err; err=1; }
$NCL $NAPP /E $W/all_headers.cpp > $WK/n-all.i 2> $WK/n-all.err || { echo "native all_headers -E failed"; cat $WK/n-all.err; err=1; }
for o in $objs; do
  if [ -f $M/stlport/src/$o.cpp ]; then em++ -std=c++14 -O2 $WASMFLAGS -Wno-everything -I$WK/w-inc -D_STLP_EMSCRIPTEN_SYSROOT=$EMSYSROOT -I$M/stlport/src -E $M/stlport/src/$o.cpp > $WK/w-$o.i 2>/dev/null || { echo "wasm -E $o failed"; err=1; }
  else emcc -O2 $WASMFLAGS -Wno-everything -I$WK/w-inc -D_STLP_EMSCRIPTEN_SYSROOT=$EMSYSROOT -I$M/stlport/src -E $M/stlport/src/$o.c > $WK/w-$o.i 2>/dev/null || { echo "wasm -E $o failed"; err=1; }; fi
  f=$N/src/$o.cpp; [ -f $f ] || f=$N/src/$o.c
  $NCL $NLIB -I$N/src /E $f > $WK/n-$o.i 2>/dev/null || echo "native -E $o: nonzero (kept; liveness only)"
done
python3 $W/live.py scan $WK/w.json $WK/w-inc $WK/w-*.i
python3 $W/live.py scan $WK/n.json $WK/n-inc $WK/n-*.i
# Old-style headers that do not even compile on wasm (no libc++ exception.h/new.h): prove no TU includes them.
for h in exception.h new.h; do
  printf '#include <%s>\n' $h > $WK/h.cpp
  if em++ $CXXFLAGS -fsyntax-only $WK/h.cpp >/dev/null 2>&1; then echo "noinclude $h compiles"; else echo "noinclude $h uncompilable"; fi
  c=$(grep -rlE "^\s*#\s*include\s*[<\"]$h[>\"]" $TREE/engine $TREE/game $TREE/external $TREE/wasm ${SWG_NEXTGEN_SRC}/engine ${SWG_NEXTGEN_SRC}/game ${SWG_NEXTGEN_SRC}/external/ours 2>/dev/null | wc -l)
  echo "includers $h $c"
done > $WK/noinclude.txt
# Facts the hand table (hand.py) asserts with ("@facts", regex).
{
  # Configuration macros each build ends up with (STLport's own, from the same all_headers TU).
  em++ $WCXX -E -dM $W/all_headers.cpp 2>/dev/null | grep -oE '^#define _STLP_[A-Z0-9_]+' | sed 's/^#define /wasm64-macro /'
  $NCL $NAPP /E /clang:-dM $W/all_headers.cpp 2>/dev/null | grep -oE '^#define _STLP_[A-Z0-9_]+' | sed 's/^#define /native-macro /'
  # Client source users of STLport facilities whose implementation differs by configuration.
  for pat in fstream ifstream ofstream '<rope>' crope '<typeinfo.h>' '<slist>' ; do
    echo "client-users $pat $(grep -rlF -- "$pat" $TREE/engine $TREE/game $TREE/external/ours 2>/dev/null | wc -l)"
  done
  # wasm/win32/include/win32api/WasmWin32Api.h: its wasm64 static_asserts (the native x64 sizes) compile.
  printf '#include <windows.h>\n#include <win32api/WasmWin32Api.h>\nint main(){return 0;}\n' > $WK/w32.cpp
  if em++ $CXXFLAGS $INC -fsyntax-only $WK/w32.cpp 2> $WK/w32.err; then echo "win32api-asserts compile-ok"; else echo "win32api-asserts compile-FAILED"; head -5 $WK/w32.err; fi
} >> $WK/noinclude.txt
cp $WK/noinclude.txt $W/facts.txt
python3 $W/classify.py "$TREE" $WK/w.json $WK/n.json $WK/noinclude.txt > $W/check.log
rc=$?
cp $WK/w.json $W/live-wasm64.json; cp $WK/n.json $W/live-native.json
echo "tree=$(basename $TREE) err=$err classify_rc=$rc $(grep -c '^ok ' $W/check.log) ok, $(grep -c '^FAIL ' $W/check.log) FAIL" | tee -a $W/check.log
exit $(( err || rc ))

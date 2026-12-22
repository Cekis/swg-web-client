#!/usr/bin/env bash
# P2 audio (Claude): classify the clientAudio TUs that wasm64 compiles through src/linux forwarders.
# A row passes when (1) src/linux/<X>.cpp is exactly '#include "../win32/<X>.cpp"', (2) the win32 source in the frozen
# wasm64 tree hashes equal to native HD (qualification/desktop/reference/enhanced/src.sha, overlay 7e1a2185), and
# (3) the file has no CLIENT_MILES_DEV_FACADE / SWG_MINIAUDIO / AIL_ code, so the missing native define cannot change
# it. Result: identical source; the only difference is the PCH (FirstClientAudio.h -> GameAudio.h instead of mss.h),
# i.e. abi-only. Miles behaviour itself is GameAudio's (Audio.cpp row, Miles parity suite).
#   clientaudio_forwarders.sh <frozen wasm64 tree>   (writes the log on stdout)
set -uo pipefail
T=${1:?frozen tree}
REF=${SWG_LAB}/evidence/akhd-stack/pass44/wasm/qualification/desktop/reference/enhanced/src.sha
d=$T/engine/client/library/clientAudio/src
n=0; bad=0
echo "tree $(basename $T)  native-hd $(sha256sum $REF | cut -c1-16)"
for f in AudioSampleInformation ConfigClientAudio Sample2d Sample3d SampleCacheEntry SampleId SampleStream Sound2 Sound2d \
         Sound2dTemplate Sound3d Sound3dTemplate SoundId SoundTemplate SoundTemplateList; do
  n=$((n+1))
  fw=$(grep -v '^\s*//' $d/linux/$f.cpp | grep -v '^\s*$')
  w=$(sha256sum $d/win32/$f.cpp | cut -c1-64)
  h=$(grep " src/engine/client/library/clientAudio/src/win32/$f.cpp\$" $REF | cut -c1-64)
  refs=$(grep -c 'CLIENT_MILES_DEV_FACADE\|SWG_MINIAUDIO\|AIL_' $d/win32/$f.cpp)
  if [ "$fw" = "#include \"../win32/$f.cpp\"" ] && [ "$w" = "$h" ] && [ "$refs" = 0 ]; then
    echo "ok   $f  win32 sha ${w:0:16} == native HD; forwarder only; no facade/miniaudio code -> abi-only"
  else
    bad=$((bad+1)); echo "BAD  $f  forwarder=[$fw] wasm=${w:0:16} native=${h:0:16} refs=$refs"
  fi
done
echo "clientaudio_forwarders: $n checks, $bad failures"

# Claude AUDIO lane, AV-23/AV-12: pull the code under test out of the tree's real sources (not copies) so the
# harness executes exactly what the client compiles:
#   install.inc : Audio::install's SWG_MINIAUDIO device-open block (from "#ifdef SWG_MINIAUDIO" + s_maxDigitalMixerChannels
#                 up to the "#else" that starts the Miles path), wrapped as bool installBlock()
#   driver.inc  : Audio::getMilesDigitalDriver body
#   bink.inc    : BinkVideoNamespace::install body (built with SWG_FFMPEG, as wasm builds it)
#   native.txt  : native HD's fallback WARNING text (first line of the retry), for the parity check
import sys, re
audio, bink, native, out = sys.argv[1:5]
a = open(audio).read(); b = open(bink).read(); n = open(native).read()
i = a.index('#ifdef SWG_MINIAUDIO\n\ts_maxDigitalMixerChannels')
j = a.index('\n#else', i)
open(out + '/install.inc', 'w').write('bool installBlock()\n{\n' + a[i + len('#ifdef SWG_MINIAUDIO\n'):j] + '\n\treturn true;\n}\n')
k = a.index('void *Audio::getMilesDigitalDriver()')
e = a.index('\n}\n', k)
open(out + '/driver.inc', 'w').write('void *getMilesDigitalDriver_()' + a[k + len('void *Audio::getMilesDigitalDriver()'):e] + '\n}\n')
k = b.index('bool BinkVideoNamespace::install(void *hMilesDigitalDriver)')
e = b.index('\n}\n', k)
open(out + '/bink.inc', 'w').write('bool binkInstall(void *hMilesDigitalDriver)' + b[k + len('bool BinkVideoNamespace::install(void *hMilesDigitalDriver)'):e] + '\n}\n')
m = re.search(r'WARNING\(true, \("(Audio:  Digital Audio - Attempting to use a generic stereo seting[^"%]*)', n)
open(out + '/native.txt', 'w').write(m.group(1) if m else '')

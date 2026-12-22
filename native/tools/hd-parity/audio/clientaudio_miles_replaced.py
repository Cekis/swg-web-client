#!/usr/bin/env python3
"""P2 audio: the native audio link inputs (Mss32/mss32.lib, the Miles dev facade miles-pipe.lib and
miles-engine-worker.lib, dsound.lib, libsndfile-1.lib) are replaced by GameAudio inside clientAudio.a.
Checks, on the built wasm64 archive and the proof logs:
  1. every AIL_* symbol clientAudio.a references is defined in clientAudio.a (no Miles import left);
  2. no DirectSound / libsndfile / miles-pipe symbol is referenced by clientAudio.a;
  3. Miles parity: GameAudio renders (x64 == wasm64) vs the game's own mss32.dll captures (miles_parity64);
  4. decode (the facade's libsndfile + engine worker): every archive .wav/.mp3 decodes (clientaudio_archive_decode64);
  5. speaker configurations and the Windows fold-down on the browser devices (worklet_speaker_test, audio_speaker_device_test).
  python3 -I clientaudio_miles_replaced.py > clientaudio_miles_replaced.log
"""
import os, re, subprocess, sys

M = os.path.expandvars("${SWG_PORT_ROOT}")
A = M + "/build64/lib/clientAudio.a"
NM = os.path.expanduser(os.path.expandvars("${EMSDK}/upstream/bin/llvm-nm"))
n = fails = 0
def check(ok, what):
    global n, fails
    n += 1; fails += 0 if ok else 1
    print(("ok   " if ok else "BAD  ") + what)
def read(p): return open(p, errors="replace").read() if os.path.isfile(p) else ""
# The tree run-row-checks.sh passes (argv[1]). miles_parity64 / clientaudio_archive_decode64 (prove runner audioparity) and
# audio_speaker_device_test (runner app) count only from flywheel/prove.sh's harvest, stamped with that tree.
TREE = os.path.basename(os.path.realpath(sys.argv[1])) if len(sys.argv) > 1 else os.environ.get("FLYWHEEL_TREE")
sys.path.insert(0, M + "/flywheel"); import slot   # this tree's proof slot (flywheel/slot.py)
def tlog(name): return slot.resolve(M + "/logs/wasm64-tests/" + name, TREE) if TREE else M + "/logs/wasm64-tests/" + name
def stamped(t):   # exactly this tree
    return TREE is None or re.match(r"# flywheel-proof tree=%s " % re.escape(TREE), t) is not None

out = subprocess.run([NM, "--format=just-symbols", "-u", A], capture_output=True, text=True).stdout.split()
defined = subprocess.run([NM, "--format=just-symbols", "--defined-only", A], capture_output=True, text=True).stdout.split()
ail = re.compile(r"^(?:_Z\d+)?AIL_")   # GameAudio declares the AIL_* API as C++ (mangled), Miles as C
und_ail = sorted({s for s in out if ail.match(s)})
def_ail = set(s for s in defined if ail.match(s))
check(len(def_ail) > 30, "clientAudio.a defines %d AIL_* functions (GameAudio)" % len(def_ail))
check(not [s for s in und_ail if s not in def_ail], "every AIL_* reference resolves inside clientAudio.a (%d referenced; missing: %s)"
      % (len(und_ail), [s for s in und_ail if s not in def_ail]))
bad = sorted({s for s in out if s not in defined and re.search(r"DirectSound|sf_open|sf_read|sf_close|MilesPipe|miles_pipe|milesEngine", s)})
check(not bad, "no DirectSound / libsndfile / miles-pipe reference in clientAudio.a: %s" % bad)

mp = read(tlog("miles_parity64.log"))
check(re.search(r"host x64 vs wasm64: \d+ renders, 0 differ", mp) is not None and stamped(mp),
      "GameAudio renders bit-identical on host x64 and wasm64 (miles_parity64, stamped tree %s)" % TREE)
check(re.search(r"scenes vs mss32.dll captures: 0 of \d+ out of tolerance", mp) is not None and
      re.search(r"speaker configurations vs mss32.dll captures: 0 of \d+ out of tolerance", mp) is not None,
      "GameAudio vs the game's mss32.dll captures within tolerance (2D/3D/reverb scenes and every speaker configuration)")
for name, pat in (("clientaudio_archive_decode64", r"clientaudio_archive_decode64: (\d+) checks, 0 failures"),
                  ("worklet_speaker_test", r"worklet_speaker_test: \d+ checks, 0 failures"),
                  ("audio_speaker_device_test", r"audio_speaker_device_test: \d+ checks, 0 failures")):
    if name == "worklet_speaker_test":   # browser test (muted chromium-automation): not a prove runner, read as P2 leaves it
        t = read(M + "/logs/wasm64-tests/%s.log" % name); fresh = True
    else:                                 # prove-harvested: .log (audioparity) / .out (app), stamped with the tree
        t = read(tlog("%s.%s" % (name, "log" if name == "clientaudio_archive_decode64" else "out"))); fresh = stamped(t)
    check(re.search(pat, t) is not None and fresh, "%s passes%s" % (name, "" if name == "worklet_speaker_test" else " (stamped tree %s)" % TREE))
print("clientaudio_miles_replaced: %d checks, %d failures" % (n, fails))
sys.exit(1 if fails else 0)

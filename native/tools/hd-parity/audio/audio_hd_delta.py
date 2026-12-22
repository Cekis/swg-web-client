#!/usr/bin/env python3
"""P2 audio: Audio.cpp row. Which Audio.cpp ships, and does wasm follow it?

Two native Audio.cpp versions exist:
  036c9e1d  reference/src.sha; byte-identical to upstream swg-nextgen/src
  13259551  enhanced/src.sha and enhanced/delta.tar (the observation build); a file listed in enhanced/overlay.json.
            It adds `if (s_disableMiles) return;` to setLargePreMixBuffer / setNormalPreMixBuffer, and nothing else.
The deciding evidence is the machine code. In the shipped native exe (game/client-x64/SwgClient_r.exe), both functions
are unguarded (sub rsp,28; mov edx,40|10; lea ecx,[rdx-16|+1a]; call), as in reference/verified (036c9e1d). Only
enhanced/verified (13259551) carries the guarded form (cmp byte [rip+x],0; jne). So the guards do not ship, and the wasm
Audio.cpp must not carry them; its other differences are the SWG_MINIAUDIO Miles substitution classified in P14.
Only hashes, a diff of the two sources and byte patterns are used; no private content is copied.
  python3 -I audio_hd_delta.py > audio_hd_delta.log
"""
import os
import difflib, hashlib, re, sys, tarfile

W = os.path.expandvars("${SWG_LAB}/evidence/akhd-stack/pass44/wasm")
REF = W + "/qualification/desktop/reference"
ENH = REF + "/enhanced"
REL = "src/engine/client/library/clientAudio/src/win32/Audio.cpp"
UP = os.path.expandvars("${SWG_NEXTGEN}/") + REL
WA = W + "/master/replacement/clientAudio/" + REL
SHIPPED = os.path.expandvars("${SWG_LAB}/game/client-x64/SwgClient_r.exe")
n = fails = 0
def check(ok, what):
    global n, fails
    n += 1; fails += 0 if ok else 1
    print(("ok   " if ok else "BAD  ") + what)
def sha(b): return hashlib.sha256(b).hexdigest()
def listed(f):
    return [l.split()[0] for l in open(f).read().splitlines() if l.endswith(" " + REL)]

up = open(UP, "rb").read(); work = open(ENH + "/work/" + REL, "rb").read()
with tarfile.open(ENH + "/delta.tar") as t: delta = t.extractfile(REL).read()
check(listed(REF + "/src.sha") == [sha(up)] and sha(up).startswith("036c9e1d"), "reference/src.sha Audio.cpp = 036c9e1d = upstream")
check(listed(ENH + "/src.sha") == [sha(work)] == [sha(delta)] and sha(work).startswith("13259551"),
      "enhanced/src.sha, enhanced/work and enhanced/delta.tar Audio.cpp = 13259551")
d = [l for l in difflib.ndiff(up.decode("latin-1").splitlines(), work.decode("latin-1").splitlines()) if l[:2] in ("+ ", "- ")]
check(d == ["+ \tif (s_disableMiles)", "+ \t\treturn;"] * 2, "13259551 vs 036c9e1d: only the two disableMiles guards (%d lines)" % len(d))

E = re.escape
def forms(path):
    b = open(path, "rb").read(); r = {}
    for name, v in (("large", b"\x40\x00\x00\x00\x8d\x4a\xea"), ("normal", b"\x10\x00\x00\x00\x8d\x4a\x1a")):
        plain = len(re.findall(E(b"\x48\x83\xec\x28\xba" + v + b"\xe8"), b))
        guard = len(re.findall(E(b"\x48\x83\xec\x28\x80\x3d") + b".{4}\x00\x75." + E(b"\xba" + v + b"\xe8"), b, re.S))
        r[name] = (plain, guard)
    return r
s, rv, ev = forms(SHIPPED), forms(REF + "/verified/SwgClient_r.exe"), forms(ENH + "/verified/SwgClient_r.exe")
check(s == {"large": (1, 0), "normal": (1, 0)}, "shipped exe: set{Large,Normal}PreMixBuffer unguarded %s" % s)
check(rv == {"large": (1, 0), "normal": (1, 0)}, "reference/verified (036c9e1d) exe: unguarded %s" % rv)
check(ev == {"large": (0, 1), "normal": (0, 1)}, "enhanced/verified (13259551) exe: guarded %s (observation build only)" % ev)

A = open(WA, encoding="latin-1").read()
for fn in ("setLargePreMixBuffer", "setNormalPreMixBuffer"):
    check(re.search(r"void Audio::%s\(\)\n\{\n#ifdef SWG_MINIAUDIO\n\tGameAudio::service\(\);" % fn, A) is not None,
          "wasm %s: no disableMiles guard (as the shipped exe)" % fn)
print("audio_hd_delta: %d checks, %d failures" % (n, fails))
sys.exit(1 if fails else 0)

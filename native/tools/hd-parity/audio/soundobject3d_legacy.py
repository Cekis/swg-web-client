#!/usr/bin/env python3
"""P2 audio: SoundObject3d.cpp row. Native HD SoundObject3d (same content as upstream, sha 115eea78) sets the listener
velocity from the AudioNextGen bridge only when the bridge is active and doppler is on; otherwise velocity is 0.
As native ships (audioBackend legacy, no OpenAL DLL: check audio-nextgen-native-unreachable) the bridge is never active,
so native sets velocity 0 every frame. The wasm listener (GameAudio) keeps listener velocity 0: nothing in the wasm
clientAudio sets it. Position and orientation go to GameAudio::listener with the same values.
Reopens (fails) if the native file, the audioBackend gate, the wasm fallback (bridge never active) or a wasm listener
velocity setter changes.
  python3 -I soundobject3d_legacy.py > soundobject3d_legacy.log
"""
import hashlib, os, re, sys

LAB = os.path.expandvars("${SWG_LAB}")
M = LAB + "/evidence/akhd-stack/pass44/wasm/master"
UPD = LAB + "/source/swg-nextgen/src/engine/client/library/clientAudio/src/win32"
WD = M + "/replacement/clientAudio/src/engine/client/library/clientAudio/src/win32"
HDSHA = LAB + "/evidence/akhd-stack/pass44/wasm/qualification/desktop/reference/enhanced/src.sha"
n = fails = 0
def check(ok, what):
    global n, fails
    n += 1; fails += 0 if ok else 1
    print(("ok   " if ok else "BAD  ") + what)
def read(p): return open(p, encoding="latin-1").read()

up = open(UPD + "/SoundObject3d.cpp", "rb").read()
sha = hashlib.sha256(up).hexdigest()
check(sha.startswith("115eea78df4c920a"), "upstream SoundObject3d.cpp sha %s (pinned 115eea78)" % sha[:16])
hd = [l for l in read(HDSHA).splitlines() if l.endswith("clientAudio/src/win32/SoundObject3d.cpp")]
check(len(hd) == 1 and hd[0].split()[0] == sha, "native HD 7e1a2185 SoundObject3d.cpp has the same content")
U = up.decode("latin-1")
check("swg::nextgen::audio::Vec3 vel(0.0f, 0.0f, 0.0f);" in U and "if (wireBridge.isActive() && wireBridge.getConfig().enableListenerDoppler)" in U,
      "native: velocity is 0 unless the bridge is active with doppler")
check("AIL_set_listener_3D_velocity_vector(m_object, vel.x, vel.y, vel.z);" in U, "native sets listener velocity = vel each alter")

# Bridge never active as shipped, and never active on wasm.
log = M + "/logs/hd-parity/audio/nextgen_native_unreachable.log"
check(os.path.isfile(log) and re.search(r"nextgen_native_unreachable: \d+ checks, 0 failures", read(log)) is not None,
      "audio-nextgen-native-unreachable passes (native bridge inactive as shipped)")
F = read(WD + "/AudioNextGenFallback.h")
check("inline bool openLibrary(char const *) { return false; }" in F and "r.active = false;" in F, "wasm fallback never activates the bridge")

# wasm: listener velocity stays at its zero default.
W = read(WD + "/SoundObject3d.cpp")
check(re.search(r"#ifdef SWG_MINIAUDIO\n\tGameAudio::listener\(m_positionCurrent\.x, m_positionCurrent\.y, m_positionCurrent\.z,\n"
                r"\t\tm_vectorForward\.x, m_vectorForward\.y, m_vectorForward\.z,\n\t\tm_vectorUp\.x, m_vectorUp\.y, m_vectorUp\.z\);", W) is not None,
      "wasm passes the same position/forward/up to GameAudio::listener")
check("m_positionPrevious = m_positionCurrent;" in W, "wasm keeps native's previous-position update")
G = read(WD + "/GameAudio.cpp")
check("Point position{}, forward{0,0,1}, up{0,1,0}, right{1,0,0}, velocity{};" in G, "GameAudio listener velocity defaults to 0")
def miniaudio_view(t):
    """Blank lines a SWG_MINIAUDIO build does not compile (#ifdef/#ifndef SWG_MINIAUDIO ... #else ... #endif)."""
    out, stack = [], []          # stack entries: None (other #if) or bool (this branch compiled for SWG_MINIAUDIO)
    for l in t.split("\n"):
        s = l.strip()
        if s.startswith("#if"):
            stack.append(True if s == "#ifdef SWG_MINIAUDIO" else False if s == "#ifndef SWG_MINIAUDIO" else None)
            out.append(""); continue
        if s.startswith("#else") and stack and stack[-1] is not None:
            stack[-1] = not stack[-1]; out.append(""); continue
        if s.startswith("#endif") and stack:
            stack.pop(); out.append(""); continue
        out.append(l if all(x is not False for x in stack) else "")
    return "\n".join(out)
setters = []
for root, _, fs in os.walk(M + "/replacement/clientAudio/src"):
    for f in fs:
        if f.endswith(".cpp"):
            t = miniaudio_view(read(os.path.join(root, f)))
            setters += ["%s:%d" % (f, t[:m.start()].count("\n") + 1) for m in re.finditer(r"AIL_set_listener_3D_velocity_vector\s*\(|scene\.velocity\s*=", t)]
check(setters == ["GameAudio.cpp:%d" % (G[:G.find("void AIL_set_listener_3D_velocity_vector(HDIGDRIVER d")].count("\n") + 1),
                  "GameAudio.cpp:%d" % (G[:G.find("d->scene.velocity = {x,y,z};")].count("\n") + 1)],
      "no SWG_MINIAUDIO-compiled caller sets listener velocity (only the AIL shim definition): %s" % setters)
print("soundobject3d_legacy: %d checks, %d failures" % (n, fails))
sys.exit(1 if fails else 0)

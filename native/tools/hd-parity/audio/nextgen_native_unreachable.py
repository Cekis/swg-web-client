#!/usr/bin/env python3
"""P2 audio: native HD never runs AudioNextGen (OpenAL Soft / Steam Audio) as shipped, so its keys and TUs are
native-unreachable; the wasm64 client reproduces the native no-DLL fallback (audio_nextgen_fallback_test).
Read-only over the native install, the release zip, upstream src and the gateway. Run:
  python3 -I nextgen_native_unreachable.py > nextgen_native_unreachable.log
"""
import os, re, struct, sys, zipfile

LAB = os.path.expandvars("${SWG_LAB}")
NATIVE = LAB + "/game/client-x64"                      # native x64 HD install (SwgClient_r.exe)
ZIP = LAB + "/release/swg64-client-x64.zip"            # shipped client package
UP = LAB + "/source/swg-nextgen/src"                   # upstream spec (read-only)
GW = LAB + "/source/swg-web-client-pr/lib/native-app.js"
M = LAB + "/evidence/akhd-stack/pass44/wasm/master"
TOCI = M + "/app/online/install-hd-v29-login"          # same TRE/TOC set; misc/override.cfg lives in sku0
DLLS = ("soft_oal.dll", "openal32.dll", "phonon.dll")

n = fails = 0
def check(ok, what):
    global n, fails
    n += 1
    if not ok: fails += 1
    print(("ok   " if ok else "BAD  ") + what)

def pe_machine(p):
    d = open(p, "rb").read(4096)
    o = struct.unpack_from("<I", d, 0x3C)[0]
    return struct.unpack_from("<H", d, o + 4)[0]

def read(p): return open(p, encoding="latin-1").read()

# 1-2. No OpenAL Soft / Steam Audio library in the native install or the shipped zip.
names = [f.lower() for f in os.listdir(NATIVE)]
check(not [d for d in DLLS if d in names], "native install %s has none of %s" % (NATIVE, ", ".join(DLLS)))
zn = [os.path.basename(i).lower() for i in zipfile.ZipFile(ZIP).namelist()]
check(not [d for d in DLLS if d in zn], "release zip %s has none of %s" % (os.path.basename(ZIP), ", ".join(DLLS)))

# 3. The shipped x64 exe carries the loader and the fallback line (so the absent DLL is what decides it).
exe = open(NATIVE + "/SwgClient_r.exe", "rb").read()
check(pe_machine(NATIVE + "/SwgClient_r.exe") == 0x8664, "SwgClient_r.exe is x64 (PE machine 0x8664)")
for s in (b"soft_oal.dll", b"OpenAL32.dll", b"phonon.dll", b"unavailable, falling back to legacy Miles", b"openAlDllPath"):
    check(s in exe, "SwgClient_r.exe contains %r" % s.decode())

# 4. The OpenAL-named DLLs that do ship are 32-bit (Creative wrap_oal/alut for the old voice/Miles host) and carry
#    other names: an x64 process cannot load them and the loader never asks for them.
for d in ("wrap_oal.dll", "alut.dll"):
    p = os.path.join(NATIVE, d)
    check(os.path.isfile(p) and pe_machine(p) == 0x14C, "%s is i386 (PE machine 0x14c), not a loader candidate" % d)

# 5. No shipped cfg sets audioBackend, so ConfigFile returns the default "legacy" (Audio.cpp reader).
cfgs = ["client.cfg", "login.cfg", "live.cfg", "preload.cfg", "options.cfg", "user.cfg", "custom.cfg", "remaster_gfx.cfg"]
hit = [c for c in cfgs if os.path.isfile(os.path.join(NATIVE, c)) and re.search(r"(?im)^\s*audioBackend\s*=", read(os.path.join(NATIVE, c)))]
check(not hit, "no audioBackend in the native cfg chain (%s)" % " ".join(cfgs))
nv = read(os.path.join(NATIVE, "nextgen.cfg"))
check(re.search(r"(?im)^\s*audioBackend\s*=\s*legacy\s*$", nv) is not None, "native nextgen.cfg ships audioBackend=legacy")

def toc_file(toc, want):
    d = open(toc, "rb").read()
    nf, tre_sz = struct.unpack_from("<I", d, 12)[0], struct.unpack_from("<I", d, 32)[0]
    toc0 = 36 + tre_sz; p = toc0 + nf * 24
    tres = d[36:toc0].split(b"\0")
    for i in range(nf):
        c, _, ti, _, nl, off, ln, cl = struct.unpack_from("<BBHIIIII", d, toc0 + i * 24)
        if d[p:p + nl] == want:
            f = open(os.path.join(os.path.dirname(toc), tres[ti].decode()), "rb"); f.seek(off)
            b = f.read(cl if c else ln)
            import zlib
            return zlib.decompress(b) if c == 2 else b
        p += nl + 1
    return None
ov = toc_file(os.path.join(TOCI, "sku0_client.toc"), b"misc/override.cfg")
check(ov is not None and b"audioBackend" not in ov, "misc/override.cfg (sku0 TOC, %s bytes) does not set audioBackend" % (len(ov) if ov else "?"))

# 6. The launcher passes only custom.cfg and remaster_gfx.cfg to ConfigFile; nextgen.cfg is not one of them.
m = re.search(r"NATIVE_ARGS\s*=\s*\[([^\]]*)\]", read(GW))
args = re.findall(r"'([^']+)'", m.group(1)) if m else []
check(args == ["--", "@custom.cfg", "@remaster_gfx.cfg"], "native launch args %s (no @nextgen.cfg)" % args)

# 7. nextgen.cfg (written by the Options page's "Audio EFX & HRTF" checkbox via NextGenOptionsBridge) never feeds
#    ConfigFile, and Audio.cpp reads audioBackend from ConfigFile: the checkbox cannot reach the native gate.
ng = [os.path.join(dp, f) for dp, _, fs in os.walk(UP + "/nextgen") if "/tests" not in dp for f in fs if f.endswith((".cpp", ".h", ".inl"))]
check(not [f for f in ng if "ConfigFile::" in read(f)], "no ConfigFile:: call under upstream nextgen/ (nextgen.cfg stays in NextGenConfig)")
A = read(UP + "/engine/client/library/clientAudio/src/win32/Audio.cpp")
check('ConfigFile::getKeyString("NextGen/AudioAnimation", "audioBackend", "legacy")' in A, "Audio.cpp gate reads ConfigFile audioBackend, default legacy")
bridge = read(UP + "/nextgen/UiNextGenHooks/NextGenOptionsBridge.cpp")
check("m_state.audioBackend      = enabled ? AUDIO_OPENAL_STEAM : AUDIO_LEGACY;" in bridge, "the Options checkbox only sets the bridge's nextgen.cfg state")

# 8. AudioNextGenBackend / AudioCatalogData are reached only through AudioNextGenWireBridge, initialised only in that gate.
eng = [os.path.join(dp, f) for root in ("/engine", "/game") for dp, _, fs in os.walk(UP + root) for f in fs if f.endswith((".cpp", ".h", ".inl"))]
inits = [(f, len(re.findall(r"AudioNextGenWireBridge::instance\(\)\.initialize\(", read(f)))) for f in eng]
inits = [(os.path.relpath(f, UP), c) for f, c in inits if c]
check(inits == [("engine/client/library/clientAudio/src/win32/Audio.cpp", 1)], "single bridge initialize site: %s" % inits)
cat = [os.path.relpath(f, UP) for f in eng if "AudioCatalogData" in read(f) or "AudioCatalog" in read(f)]
check(not cat, "no engine/game file references AudioCatalogData directly (%d)" % len(cat))
gi = A.find("AudioNextGenWireBridge::instance().initialize(")
check(gi > A.find("if (useNextGenAudio)") > 0, "the initialize call sits inside if (useNextGenAudio)")

# 9. The wasm64 client reproduces the fallback (unit test log passes and is newer than its sources).
_TN = os.path.basename(os.path.realpath(sys.argv[1])) if len(sys.argv) > 1 else os.environ.get("FLYWHEEL_TREE")
sys.path.insert(0, M + "/flywheel"); import slot   # this tree's proof slot (flywheel/slot.py)
T = slot.resolve(M + "/logs/wasm64-tests/audio_nextgen_fallback_test.out", _TN) if _TN else M + "/logs/wasm64-tests/audio_nextgen_fallback_test.out"
src = [M + "/app/tests/audio_nextgen_fallback_test.cpp",
       M + "/replacement/clientAudio/src/engine/client/library/clientAudio/src/win32/AudioNextGenFallback.h"]
ok = os.path.isfile(T) and re.search(r"audio_nextgen_fallback_test: \d+ checks, 0 failures", read(T)) is not None
# and harvested by flywheel/prove.sh (runner app) for exactly the tree run-row-checks.sh passes (argv[1])
if ok and _TN:
    ok = slot.stamped(T, _TN)
check(ok and os.path.getmtime(T) >= max(os.path.getmtime(s) for s in src), "audio_nextgen_fallback_test passes and is current")
W = read(M + "/replacement/clientAudio/src/engine/client/library/clientAudio/src/win32/Audio.cpp")
check("AudioNextGenFallback::initialize(" in W and 'REPORT_LOG(ng.requested, ("%s", ng.log));' in W, "wasm Audio.cpp (SWG_MINIAUDIO) calls the fallback and logs native's line")

print("nextgen_native_unreachable: %d checks, %d failures" % (n, fails))
sys.exit(1 if fails else 0)

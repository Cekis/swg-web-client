#!/usr/bin/env python3
"""P2 audio: the build-plumbing divergence rows in clientAudio/Vivox are include paths and type spellings with no
behaviour difference. Checks on the frozen tree:
  1. each clientAudio include/public header that picks src/linux/X.h under !PLATFORM_WIN32 gets a one-line
     forwarder to ../win32/X.h (the native header, unchanged);
  2. GameAudio.h '#define __stdcall' (non-_WIN32 only): native is x64 (PE machine 0x8664) where MSVC ignores
     __stdcall, so both builds use the single default calling convention;
  3. GameAudio.cpp: windows.h vs pthread.h/time.h: the POSIX branch keeps CRITICAL_SECTION semantics (recursive
     mutex) and QueryPerformanceCounter semantics (monotonic ticks + their frequency);
  4. Vivox.h u64: the wasm branch (flags.sh defines linux) yields an unsigned 64-bit type like unsigned __int64
     (compiled: static_assert under em++ -sMEMORY64=1 with flags.sh's include dir sdk-replacements/vivox, which supplies sys/bitypes.h).
  python3 -I clientaudio_build_plumbing.py [tree] > clientaudio_build_plumbing.log
"""
import os, re, struct, subprocess, sys, tempfile
M = os.path.expandvars("${SWG_PORT_ROOT}")
TREE = sys.argv[1] if len(sys.argv) > 1 else os.path.realpath(M + "/src")
A = TREE + "/engine/client/library/clientAudio"
n = fails = 0
def check(ok, what):
    global n, fails
    n += 1; fails += 0 if ok else 1
    print(("ok   " if ok else "BAD  ") + what)
def read(p): return open(p, errors="replace").read() if os.path.isfile(p) else ""

pub = []
for root, _, files in os.walk(A + "/include"):
    for f in files:
        s = read(os.path.join(root, f))
        for m in re.finditer(r'#include\s+"\.\./\.\./\.\./src/linux/(\w+\.h)"', s): pub.append(m.group(1))
pub = sorted(set(pub))
check(len(pub) >= 18, "%d clientAudio public headers select src/linux/<X>.h" % len(pub))
bad = []
for h in pub:
    body = [l for l in read(A + "/src/linux/" + h).splitlines() if l.strip() and not l.strip().startswith("//")]
    if body != ['#include "../win32/%s"' % h]: bad.append(h)
check(not bad, "every selected src/linux header is only #include \"../win32/<same>.h\" (bad: %s)" % bad)

exe = os.path.expandvars("${SWG_LAB}/game/client-x64/SwgClient_r.exe")
b = open(exe, "rb").read(4096); pe = struct.unpack_from("<I", b, 0x3c)[0]
check(b[pe:pe+4] == b"PE\0\0" and struct.unpack_from("<H", b, pe + 4)[0] == 0x8664, "native SwgClient_r.exe is x64 (one calling convention; __stdcall ignored)")
gh = read(A + "/src/win32/GameAudio.h")
check(re.search(r"#if !defined\(_WIN32\) && !defined\(__stdcall\)\s*\n#define __stdcall\s*\n#endif", gh) is not None, "GameAudio.h defines __stdcall empty only off _WIN32")

g = read(A + "/src/win32/GameAudio.cpp")
posix = g[g.find("typedef pthread_mutex_t Mutex;"):][:1500]
check("PTHREAD_MUTEX_RECURSIVE" in posix and "InitializeCriticalSection" in g, "POSIX Mutex is recursive like CRITICAL_SECTION")
check(re.search(r"clock_gettime\(CLOCK_MONOTONIC", posix) is not None and re.search(r"ticksPerSecond\(\)\s*\{\s*return 1000000000", posix) is not None,
      "POSIX ticks are monotonic with their own frequency (QueryPerformanceCounter/Frequency)")

v = read(TREE + "/external/3rd/library/vivoxSharedWrapper/Vivox.h")
check("typedef unsigned __int64 u64;" in v and re.search(r"#elif defined\( linux \)\s*\n\s*#include <sys/bitypes.h>\s*\n\s*typedef u_int64_t u64;", v) is not None,
      "Vivox.h u64: native unsigned __int64, wasm u_int64_t under linux")
check("-Dlinux=1" in read(M + "/flags.sh"), "flags.sh defines linux for the wasm build")
# Our own Vivox headers (SDK burn-down): flags.sh compiles vivoxSharedWrapper with -I$R/sdk-replacements/vivox.
VIVOX_INC = TREE + "/sdk-replacements/vivox"
if not os.path.isfile(VIVOX_INC + "/sys/bitypes.h"): VIVOX_INC = M + "/platform/sdk-replacements/vivox"
check(re.search(r"vivoxSharedWrapper\)\s*echo \"-I\$R/sdk-replacements/vivox\"", read(M + "/flags.sh")) is not None and os.path.isfile(VIVOX_INC + "/sys/bitypes.h"),
      "flags.sh builds vivoxSharedWrapper against sdk-replacements/vivox (%s)" % VIVOX_INC)
with tempfile.TemporaryDirectory() as d:
    open(d + "/p.cpp", "w").write("#include <sys/bitypes.h>\ntypedef u_int64_t u64;\nstatic_assert(sizeof(u64) == 8 && (u64)-1 > 0, \"u64\");\nint main() { return 0; }\n")
    r = subprocess.run(["bash", "-c", "source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1; em++ -sMEMORY64=1 -fsyntax-only -I" + VIVOX_INC + " " + d + "/p.cpp"], capture_output=True, text=True)
check(r.returncode == 0, "wasm64 u64 is unsigned 64-bit (em++ static_assert)" + ("" if r.returncode == 0 else ": " + r.stderr[-200:]))
print("clientaudio_build_plumbing: %d checks, %d failures" % (n, fails))
sys.exit(1 if fails else 0)

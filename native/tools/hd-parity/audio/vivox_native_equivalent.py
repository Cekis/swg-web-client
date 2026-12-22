#!/usr/bin/env python3
"""P2 audio: Vivox voice chat is NATIVE-EQUIVALENT: the shipped x64 SwgClient_r.exe (PE machine 0x8664) imports no
Vivox DLL and loads vivoxsdk.dll at run time (LoadLibraryA, Vivox.cpp), but client-x64 ships only 32-bit (0x14c)
vivoxsdk.dll/vivoxplatform.dll, which a 64-bit process cannot load (ERROR_BAD_EXE_FORMAT). So native x64 takes
the 'vivoxsdk.dll failed to load' path, and voice chat is unavailable there too. Secondary note: the owner's decision
(2026-12-21, no voice chat in the browser) is recorded as well. Checks the shipped binaries, the decision record, and that the wasm layer
(VivoxUnavailable.cpp) reports exactly native's 'vivoxsdk.dll failed to load' path so the rest of the client
(CuiVoiceChatManager etc.) runs its native no-voice branch:
  sLoadVivoxDLL: sets sLoadAttempted then returns false (Vivox.cpp LoadLibraryA == 0);
  sStartService: false (Vivox.cpp: management exe absent -> false).
  python3 -I vivox_exclusion.py [tree] > vivox_exclusion.log
"""
import os, re, subprocess, sys, zipfile
M = os.path.expandvars("${SWG_PORT_ROOT}")
TREE = sys.argv[1] if len(sys.argv) > 1 else os.path.realpath(M + "/src")
U = os.path.expandvars("${SWG_NEXTGEN_SRC}/external/3rd/library/vivoxSharedWrapper/Vivox.cpp")
n = fails = 0
def check(ok, what):
    global n, fails
    n += 1; fails += 0 if ok else 1
    print(("ok   " if ok else "BAD  ") + what)
def read(p): return open(p, errors="replace").read() if os.path.isfile(p) else ""
def fn(src, name):
    m = re.search(r"\n(?:bool\s+)?%s\s*\([^)]*\)[^{]*\{" % name, src)
    if not m: return ""
    i, d = m.end(), 1
    while d and i < len(src):
        d += {"{": 1, "}": -1}.get(src[i], 0); i += 1
    return src[m.start():i]

collab = read(os.path.expandvars("${SWG_NEXTGEN}/COLLABORATION.md"))
notes = read(M + "/NOTES-client.md")
check("Vivox voice:** excluded by the owner's decision" in collab, "secondary: the owner's decision recorded on the board (no voice chat in the browser)")
check("No voice chat in the browser (user decision 2026-12-21" in notes, "secondary: decision recorded in NOTES-client.md")
import struct
def machine(path):
    b = open(path, "rb").read(4096); pe = struct.unpack_from("<I", b, 0x3c)[0]
    return struct.unpack_from("<H", b, pe + 4)[0] if b[pe:pe+4] == b"PE\0\0" else None
G = os.path.expandvars("${SWG_LAB}/game/client-x64")
exe = G + "/SwgClient_r.exe"
check(machine(exe) == 0x8664, "native SwgClient_r.exe is x64 (PE machine 0x8664)")
vivox = sorted(f for f in os.listdir(G) if "vivox" in f.lower())
check(bool(vivox) and all(machine(G + "/" + f) == 0x14c for f in vivox if f.lower().endswith(".dll")),
      "client-x64 ships only 32-bit Vivox DLLs (PE machine 0x14c): %s" % vivox)
z = os.path.expandvars("${SWG_LAB}/release/swg64-client-x64.zip")
zz = zipfile.ZipFile(z) if os.path.isfile(z) else None
zv = [x for x in (zz.namelist() if zz else []) if "vivox" in x.lower() and x.lower().endswith(".dll")]
def zmachine(name):
    b = zz.read(name)[:4096]; pe = struct.unpack_from("<I", b, 0x3c)[0]; return struct.unpack_from("<H", b, pe + 4)[0]
check(bool(zv) and all(zmachine(x) == 0x14c for x in zv), "release zip's Vivox DLLs are 32-bit too: %s" % zv)
imp = subprocess.run(["objdump", "-p", exe], capture_output=True, text=True).stdout
dlls = re.findall(r"DLL Name: (\S+)", imp)
check(bool(dlls) and not [d for d in dlls if "vivox" in d.lower()], "exe import table has no Vivox DLL (%d imports)" % len(dlls))
raw = open(exe, "rb").read()
check(raw.count(b"vivoxsdk.dll") == 1 and b"LoadLibraryA" in raw, "exe loads vivoxsdk.dll at run time (string + LoadLibraryA), so the 32-bit DLL fails to load: native x64 takes the same no-voice path")
w = read(TREE + "/external/3rd/library/vivoxSharedWrapper/src/linux/VivoxUnavailable.cpp")
u = read(U)
check(bool(w), "tree %s has VivoxUnavailable.cpp" % os.path.basename(TREE))
load_w, start_w = fn(w, "sLoadVivoxDLL"), fn(w, "sStartService")
check(re.search(r"sLoadAttempted\s*=\s*true;\s*return\s+false;", load_w) is not None and
      re.search(r"sLoadAttempted\s*=\s*true;\s*shVivoxDll\s*=\s*LoadLibraryA\(\s*\"vivoxsdk.dll\"\s*\);\s*if\s*\(\s*0\s*==\s*shVivoxDll\s*\)\s*\{[^}]*return\s+false;", fn(u, "sLoadVivoxDLL")) is not None,
      "sLoadVivoxDLL = native's LoadLibraryA failure path (sLoadAttempted, false)")
check(re.search(r"\{\s*return\s+false;\s*\}", start_w) is not None and fn(u, "sStartService").rstrip().endswith("return false;\n}"),
      "sStartService = native's management-exe-absent result (false)")
print("vivox_native_equivalent: %d checks, %d failures" % (n, fails))
sys.exit(1 if fails else 0)

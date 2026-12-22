#!/usr/bin/env python3
"""Network lane row checks (rerunnable, read-only). Writes one PASS/FAIL line per backlog id to check.log.

Native evidence is read from the native x64 HD reference (qualification/desktop/reference): its build log, its
SwgClient_r.exe and the libraries its link line names; wasm evidence from the frozen tree. Classes:
  native-unreachable  the native client never links/reaches the code, so no wasm counterpart is needed
  identical / abi-only  same native code selected / only ABI plumbing differs
Run:  python3 -I check.py [frozen-tree]   (default: newest master/.src-trees/wasm64-*)
"""
import glob, os, re, subprocess, sys

M = os.path.expandvars("${SWG_PORT_ROOT}")
Q = os.path.expandvars("${SWG_LAB}/evidence/akhd-stack/pass44/wasm/qualification/desktop/reference")
UP = os.path.expandvars("${SWG_NEXTGEN_SRC}")
NATIVE_EXE = Q + "/enhanced/verified/SwgClient_r.exe"      # native x64 HD (7e1a2185) client
BUILD_LOG = Q + "/verified/build.log"                        # full native x64 Release build, SwgClient link line
SOE = UP + "/external/3rd/library/soePlatform/libs/Win32-Release"
VIVOX = UP + "/external/3rd/library/vivox/lib"
CLIENT_X64 = os.path.expandvars("${SWG_LAB}/game/client-x64")      # installed native x64 client folder
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "check.log")
LLVM = os.path.expanduser(os.path.expandvars("${EMSDK}/upstream/bin"))

tree = sys.argv[1] if len(sys.argv) > 1 else sorted(
    d for d in glob.glob(M + "/.src-trees/wasm64-*") if os.path.isfile(d + "/FROZEN.sha256"))[-1]
lines, fails = [], 0


def res(ok, rid, cls, why):
    global fails
    fails += 0 if ok else 1
    lines.append(f"{'PASS' if ok else 'FAIL'} {rid} {cls} {why}")


def coff_formats(path):
    out = subprocess.run([LLVM + "/llvm-objdump", "-a", path], capture_output=True, text=True).stdout
    return set(re.findall(r"file format (coff-[a-z0-9-]+)", out))


def objdump_f(path):
    out = subprocess.run([LLVM + "/llvm-objdump", "-f", path], capture_output=True, text=True).stdout
    m = re.search(r"file format (\S+)", out)
    return m.group(1) if m else "?"


exe = open(NATIVE_EXE, "rb").read()
log = open(BUILD_LOG, errors="replace").read()
link = [l for l in log.splitlines() if "link.exe" in l and "SwgClient" in l and "/OUT:" in l]
link = link[0] if link else ""
imports = subprocess.run([LLVM + "/llvm-objdump", "-p", NATIVE_EXE], capture_output=True, text=True).stdout
dlls = set(m.lower() for m in re.findall(r"DLL Name: (\S+)", imports))
exe_x64 = objdump_f(NATIVE_EXE) == "coff-x86-64"
no_lnk1112 = "LNK1112" not in log and "LNK4272" not in log
lines.append(f"# tree={tree} native_exe={NATIVE_EXE} x64={exe_x64} build_log_LNK1112/4272={'none' if no_lnk1112 else 'present'}")

# --- compile rows: SOE platform libraries on the native link line -------------------------------------------
soe_rows = {
    "com-link-diff-71e812202b31": "Base.lib", "com-link-diff-ce43f55d90bc": "Base_vchat.lib",
    "com-link-diff-e1b4a820c2d6": "ChatAPI.lib", "com-link-diff-958257940c58": "ChatMono.lib",
    "com-link-diff-96874b4d8af7": "CommodityAPI.lib", "com-link-diff-1ae24fce3b00": "Network.lib",
    "com-link-diff-426bbf0c600f": "TcpLibrary.lib", "com-link-diff-b87af4488235": "VChatAPI.lib",
}
# the census re-keys link-diff rows when its feature text changes: also cover every current backlog id per library
for r in open(M + "/logs/hd-parity/backlog.tsv", errors="replace").read().splitlines()[1:]:
    c = r.split("\t")
    if len(c) >= 10 and c[0].startswith("com-link-diff-") and c[9] in soe_rows.values():
        soe_rows.setdefault(c[0], c[9])
for rid, lib in soe_rows.items():
    fmts = coff_formats(os.path.join(SOE, lib))
    on_line = re.search(r"(^|\s)" + re.escape(lib) + r"(\s|$)", link) is not None
    ok = exe_x64 and no_lnk1112 and on_line and fmts == {"coff-i386"}
    res(ok, rid, "native-unreachable",
        f"{lib} is on the native x64 SwgClient link line but every member is {sorted(fmts)}; link.exe would stop with "
        f"fatal LNK1112 on any x86 member it pulled, the build log has none and the exe is x86-64, so the native "
        f"client links zero members (no client TU references the SOE platform APIs)")

# --- compile rows: Vivox import libraries --------------------------------------------------------------------
vivox_unavail = open(M + "/platform/external/3rd/library/vivoxSharedWrapper/src/linux/VivoxUnavailable.cpp").read()
wrapper = open(UP + "/external/3rd/library/vivoxSharedWrapper/Vivox.cpp", errors="replace").read()
dll_fmt = objdump_f(CLIENT_X64 + "/vivoxsdk.dll") if os.path.isfile(CLIENT_X64 + "/vivoxsdk.dll") else "absent"
for rid, lib in (("com-link-diff-a566030ecad8", "vivoxsdk.lib"), ("com-link-diff-eab61097a2fb", "vivoxplatform.lib")):
    fmts = coff_formats(os.path.join(VIVOX, lib)) - {"coff-"}
    ok = (exe_x64 and no_lnk1112 and not any(d.startswith("vivox") for d in dlls)
          and 'LoadLibraryA( "vivoxsdk.dll" )' in wrapper and dll_fmt in ("coff-i386", "absent")
          and "return false" in vivox_unavail.split("sLoadVivoxDLL(", 2)[-1][:2000])
    res(ok, rid, "native-unreachable",
        f"{lib} members {sorted(fmts) or ['import stubs']}: native exe imports no vivox DLL ({len(dlls)} DLLs), the "
        f"wrapper loads vivoxsdk.dll at run time and the x64 client folder ships it as {dll_fmt}, which an x64 process "
        f"cannot load (ERROR_BAD_EXE_FORMAT): sLoadVivoxDLL is false natively, as in wasm VivoxUnavailable.cpp")

# --- divergence rows: HTTPpost (never linked natively) --------------------------------------------------------
http_ids = {
    "div-branch-alter-eda5fd797f35": "TCPManager.cpp", "div-branch-build-plumbing-efae3b1ef945": "HTTPPoster.cpp",
    "div-branch-build-plumbing-20a756ea6426": "TCPManager.h", "div-branch-build-plumbing-11e178bd9500": "TCPManager.h",
    "div-branch-build-plumbing-fe4ade8e315b": "VeCritsec.cpp", "div-branch-build-plumbing-ee88fde26590": "VeCritsec.hpp",
    "div-branch-build-plumbing-224dc0a23423": "VeTime.cpp", "div-branch-build-plumbing-e7661557089a": "VeTime.hpp",
}
mod = "engine/client/library/clientGame/src/shared/HTTPpost/"
names = re.compile(r"HTTPPoster|TCPManager|TCPConnection\b|TCPQueue|VeCritsec|VeTime")
outside = []
for root in (UP + "/engine", UP + "/game", UP + "/external/ours"):
    r = subprocess.run(["grep", "-R", "-l", "-E", names.pattern, "--include=*.cpp", "--include=*.h", "--include=*.hpp",
                        "--include=*.inl", root], capture_output=True, text=True).stdout.split()
    outside += [p for p in r if mod not in p]
markers = [b"boundary=AaB03x", b"GTOD->CTIE", b"Content-Disposition: form-data", b"HTTPPoster", b"TCPManager"]
present = [m.decode() for m in markers if m in exe]
control = b"NetworkHandler::onTerminate called" in exe          # positive control: a linked sharedNetwork string
for rid, f in http_ids.items():
    ok = not outside and not present and control and os.path.isfile(os.path.join(tree, mod, f))
    res(ok, rid, "native-unreachable",
        f"HTTPpost/{f}: no file outside HTTPpost references the module ({len(outside)} found) and none of its strings "
        f"are in the native exe (absent: {len(markers) - len(present)}/{len(markers)}; control string present: {control}),"
        f" so native links none of it; the POSIX/Win32 split never runs on either side")

# --- divergence rows: build plumbing that selects the same native code ---------------------------------------
sock = open(os.path.join(tree, "engine/shared/library/sharedNetwork/src/linux/Sock.h")).read()
res('#include "../win32/Sock.h"' in sock and sock.count("#include") == 1, "div-branch-build-plumbing-0514763fc926",
    "identical", "wasm src/linux/Sock.h is a one-include forwarder to the native src/win32/Sock.h")
udp = open(os.path.join(tree, "external/3rd/library/udplibrary/UdpLibrary.h")).read()
res(re.search(r"#define WIN32 1\s*\n#include \"UdpLibrary.hpp\"\s*\n#undef WIN32", udp) is not None,
    "div-branch-build-plumbing-880fe10d5d4b", "identical",
    "UdpLibrary.hpp is read with WIN32 defined, i.e. through the native branch (SOCKET = uintptr_t)")
gnc = open(os.path.join(tree, "engine/client/library/clientGame/src/shared/network/GameNetworkConnection.cpp")).read()
blk = re.search(r"#ifdef PLATFORM_WIN32\n(.*?)#endif", gnc, re.S)
res(blk is not None and blk.group(1).strip() == "#pragma warning(disable: 4505)", "div-branch-build-plumbing-31acf25dfe80",
    "identical", "the native-only block is one MSVC warning pragma (C4505 diagnostic); no code is generated from it")

open(OUT, "w").write("\n".join(lines) + f"\nnet_rows_check: {len([l for l in lines if not l.startswith('#')])} checks, {fails} failures\n")
print(open(OUT).read(), end="")
sys.exit(1 if fails else 0)

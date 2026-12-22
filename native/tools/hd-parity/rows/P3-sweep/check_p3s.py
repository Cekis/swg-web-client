#!/usr/bin/env python3
"""P3 sweep row checks (Claude, 21 Dec 2026). Read-only; no compiles (run-tests.sh does those in one heavy-run job).

Recomputes a verdict for every row in rows-in.tsv (id, severity, path) from the frozen tree, the HD cut base, the
published set's archives, the published app's link map and wasm, the two native x64 exes (shipped game/client-x64 and
qualification enhanced/verified), the native link libraries and the stamped test logs. Writes check.log next to this
file: `ok <id> <class>: ...`, `FAIL <id> <class>: ...` or `open <id> <class>: ...` (not closable, reason given), `note`
lines, and a last line `p3s_check: N checks, M failures (O open)`.

Classes
  forwarder         src/linux/X.cpp only #includes the native nextgen TU; tree nextgen file == native HD; the two set
                    members define the same symbols; reports which member the published link pulls
  tu-template       only `template<> ` added in front of explicit specializations (clang needs it; MSVC accepts both)
  tu-fmt            only the SWG_W64_FMT block + argument narrowing (p3s_port_test B proves the printed value)
  tu-npos           only the SWG_NPOS32 block + uint32 comparisons (p3s_port_test A; native STLport enum npos)
  tu-include-only   only an unused macro block (no use site)
  tu-proven         only hunks another lane's registered check/test already proves (named in the line)
  cfg-unset         reader TU identical to native and linked; no shipped cfg sets the section; default inert
  link-replaced     native DLL imports all defined by the wasm link; the stamped replacement tests pass
  link-x86          every member of the library on the native LIBPATH is i386: x64 link.exe cannot take any member
  link-not-imported the DLL is imported by neither native exe (its import library contributed nothing)
  link-guid         static GUID library: every GUID the wasm link defines is byte-present in both native exes
  link-platform     Win32 system DLL: strict wasm link has 0 undefined; counts of native imports provided
  wasm-dead         wasm-only member that the published link does not pull: no code of it is in SwgClient.wasm
  wasm-lib          wasm-only member of a third-party library native links as the same source/version
"""
import difflib, glob, hashlib, os, re, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
import shared_native  # noqa: E402  (logs/hd-parity/shared_native.py)
import reviewed_browser  # noqa: E402  (logs/hd-parity/reviewed_browser.py: sha-pinned browser-only additions)

M = os.path.expandvars("${SWG_PORT_ROOT}")
Q = os.path.expandvars("${SWG_LAB}/evidence/akhd-stack/pass44/wasm/qualification/desktop/reference")
UP = os.path.expandvars("${SWG_NEXTGEN_SRC}")
H = os.path.dirname(os.path.abspath(__file__))
HP = M + "/logs/hd-parity"
LLVM = os.path.expanduser(os.path.expandvars("${EMSDK}/upstream/bin"))
EXES = [os.path.expandvars("${SWG_LAB}/game/client-x64/SwgClient_r.exe"), Q + "/enhanced/verified/SwgClient_r.exe"]
NATIVE = M + "/.src-trees/hd-cut-f53d6ec7/src"

SET = os.path.realpath(os.environ.get("P3S_SET", M + "/build/current64"))
TREE_NAME = re.search(r"^tree=(\S+)", open(SET + "/BUILDINFO").read(), re.M).group(1)
TREE = os.environ.get("P3S_TREE", M + "/.src-trees/" + TREE_NAME)
STAMP = os.path.basename(SET)[-6:]
APPB = M + "/app/build64-live133-" + STAMP + "/app"
if not os.path.exists(APPB + "/link.map"):  # set not published as an app yet: newest published app build
    APPB = sorted(glob.glob(M + "/app/build64-live133-*/app/link.map"), key=os.path.getmtime)[-1][:-len("/link.map")]
    STAMP = APPB.split("build64-live133-")[1].split("/")[0]
LINKMAP = APPB + "/link.map"
WASM = M + "/app/web64-set1-" + STAMP + "/SwgClient.wasm"

out, nfail, nopen = [], 0, 0


def res(kind, rid, cls, why):
    global nfail, nopen
    if kind == "FAIL": nfail += 1
    if kind == "open": nopen += 1
    out.append(f"{kind} {rid} {cls}: {why}")


def sh(*a):
    return subprocess.run(a, capture_output=True, text=True).stdout


def sha(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()


def rd(p):
    return open(p, encoding="latin-1").read()


# ------------------------------------------------------------------ published link facts
LM = rd(LINKMAP)
LINKED = set(re.findall(r"/([^/ ]+\.a\([^)]+\.o\))", LM))
SYMS = set()
for line in LM.splitlines():
    m = re.match(r"^\s+\S+\s+\S+\s+\S+\s{9,}(\S.*)$", line)
    if m and "(" not in m.group(1)[:1]: SYMS.add(m.group(1).strip())
UNDEF = open(APPB + "/undefined.txt").read().split() if os.path.exists(APPB + "/undefined.txt") else ["<missing>"]


def leb(b, i):
    r = s = 0
    while True:
        x = b[i]; i += 1; r |= (x & 0x7f) << s; s += 7
        if x < 0x80: return r, i


def wasm_imports(p):
    b = open(p, "rb").read(); i = 8; names = set()
    while i < len(b):
        sid = b[i]; i += 1; size, i = leb(b, i); end = i + size
        if sid == 2:
            n, i = leb(b, i)
            for _ in range(n):
                l, i = leb(b, i); mod = b[i:i + l].decode(); i += l
                l, i = leb(b, i); fld = b[i:i + l].decode(); i += l
                k = b[i]; i += 1
                if k == 0: _, i = leb(b, i)
                elif k == 1: i += 1; f = b[i]; i += 1; _, i = leb(b, i); i = leb(b, i)[1] if f & 1 else i
                elif k == 2: f = b[i]; i += 1; _, i = leb(b, i); i = leb(b, i)[1] if f & 1 else i
                elif k == 3: i += 2
                elif k == 4: i += 1; _, i = leb(b, i)
                names.add(fld)
            break
        i = end
    return names


WIMPORTS = wasm_imports(WASM)

# ------------------------------------------------------------------ native exe facts
WS2_ORD = {1: "accept", 2: "bind", 3: "closesocket", 4: "connect", 5: "getpeername", 6: "getsockname", 7: "getsockopt",
           8: "htonl", 9: "htons", 10: "ioctlsocket", 11: "inet_addr", 12: "inet_ntoa", 13: "listen", 14: "ntohl",
           15: "ntohs", 16: "recv", 17: "recvfrom", 18: "select", 19: "send", 20: "sendto", 21: "setsockopt",
           22: "shutdown", 23: "socket", 51: "gethostbyaddr", 52: "gethostbyname", 53: "getprotobyname",
           55: "getservbyname", 57: "gethostname", 111: "WSAGetLastError", 112: "WSASetLastError", 115: "WSAStartup",
           116: "WSACleanup", 151: "__WSAFDIsSet"}


def exe_imports(exe):
    d, cur = {}, None
    for line in sh(LLVM + "/llvm-objdump", "-p", exe).splitlines():
        m = re.match(r"\s+DLL Name: (\S+)", line)
        if m: cur = m.group(1).upper(); d[cur] = []; continue
        if line.strip().startswith("Export Table"): cur = None
        if cur is None: continue
        m = re.match(r"^\s+(\d+)\s*(\S*)\s*$", line)
        if m:
            name = m.group(2) or (WS2_ORD.get(int(m.group(1)), "#%s" % m.group(1)) if cur == "WS2_32.DLL" else "#" + m.group(1))
            d[cur].append(name)
    return d


IMP = {e: exe_imports(e) for e in EXES}
EXEB = {e: open(e, "rb").read() for e in EXES}


def provided(name):
    if name not in SYMS and "swg_ws_" + name in SYMS: return "linked"  # wasm/include/winsock.h: #define <name> swg_ws_<name>
    return "linked" if name in SYMS else "js" if name in WIMPORTS else "unreferenced"


# ------------------------------------------------------------------ COFF library machine scan
def lib_machines(p):
    b = open(p, "rb").read(); i = 8; ms = {}
    if not b.startswith(b"!<arch>\n"): return {"not-ar": 1}
    while i + 60 <= len(b):
        hdr = b[i:i + 60]; name = hdr[:16].decode("latin-1").strip(); size = int(hdr[48:58]); data = b[i + 60:i + 60 + size]
        i += 60 + size + (size & 1)
        if name in ("/", "//") or name.startswith("/<"): continue
        if data[:4] == b"\x00\x00\xff\xff": mach = int.from_bytes(data[6:8], "little")
        else: mach = int.from_bytes(data[:2], "little")
        k = {0x14c: "i386", 0x8664: "amd64", 0: "anon", 0x1f2: "ppc"}.get(mach, hex(mach))
        ms[k] = ms.get(k, 0) + 1
    return ms


LIBPATHS = ["atlmfc/lib", "atlmfc/lib/INTEL", "DejaInsight", "directx9/lib", "ms_unicode", "soePlatform/libs/Win32-Release",
            "stationapi", "tinyxml/build/win32", "tinyxml/lib", "videocapture/PICTools/Lib/win32",
            "videocapture/Smart/lib/win32", "videocapture/SoeUtil/lib/win32", "videocapture/ZlibUtil/lib/win32"]


def find_lib(name):
    hits = []
    for d in LIBPATHS:
        dd = os.path.join(UP, "external/3rd/library", d)
        if not os.path.isdir(dd): continue
        for f in os.listdir(dd):
            if f.lower() == name.lower(): hits.append(os.path.join(dd, f))
    return hits


# ------------------------------------------------------------------ helpers for TU diffs
def strip_macro_block(lines, start_pat, end_after_line=True):
    """remove tree-only block starting at a line matching start_pat through the matching #endif (+ a #line)"""
    o, i = [], 0
    while i < len(lines):
        if re.match(start_pat, lines[i].strip()):
            depth = 0
            while i < len(lines):
                s = lines[i].strip()
                if s.startswith("#if"): depth += 1
                if s.startswith("#endif"): depth -= 1
                i += 1
                if depth == 0: break
            if i < len(lines) and lines[i].startswith("#line"): i += 1
            continue
        o.append(lines[i]); i += 1
    return o


def unwrap_calls(s, macro, keep_last=True):
    """SWG_W64_FMT(T, x) -> x (last top-level argument)"""
    while True:
        j = s.find(macro + "(")
        if j < 0: return s
        k = j + len(macro) + 1; depth = 1; args = [""]
        while depth:
            c = s[k]
            if c == "(": depth += 1
            elif c == ")": depth -= 1
            if depth == 1 and c == ",": args.append(""); k += 1; continue
            if depth: args[-1] += c
            k += 1
        s = s[:j] + args[-1].strip() + s[k:]


def diff_ops(a, b):
    return [op for op in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes() if op[0] != "equal"]


def block_lines(path, start):
    L = rd(path).splitlines(); i = next(n for n, l in enumerate(L) if l.strip().startswith(start))
    o = []; depth = 0
    for l in L[i:]:
        s = l.strip()
        if s.startswith("#if"): depth += 1
        if s.startswith("#endif"): depth -= 1
        if not s.startswith("//"): o.append(s)
        if depth == 0: break
    return o


TEST_SRC = os.path.join(H, "p3s_port_test.cpp")
FMT_BLOCK = block_lines(TEST_SRC, "#ifndef SWG_W64_FMT")
NPOS_BLOCK = block_lines(TEST_SRC, "#if defined(__wasm64__)")  # first block in the test = the SWG_NPOS32 one


sys.path.insert(0, M + "/flywheel"); import slot   # proof slots (flywheel/slot.py): one per freeze+set
CHECK_TREE = os.path.basename(TREE.rstrip("/"))
def R(log): return slot.resolve(log, CHECK_TREE)   # a prove-harvested log: this tree's slot copy; any other path unchanged


def test_ok(log, pat, tree_stamp=True):
    log = R(log)
    if not os.path.exists(log): return False, f"{os.path.relpath(log, M)} missing"
    t = rd(log)
    if not re.search(pat, t, re.M): return False, f"{os.path.relpath(log, M)} does not pass ({pat})"
    if tree_stamp:
        st = re.search(r"tree=(wasm64-\d{8}-\d{6})", t.splitlines()[0])
        # exactly the tree under check (its own proof slot; another freeze can no longer vouch for it)
        if not st or st.group(1) != CHECK_TREE: return False, f"{os.path.relpath(log, M)} not stamped with {CHECK_TREE}"
        return True, f"{os.path.relpath(log, M)} [{st.group(1)}]"
    return True, os.path.relpath(log, M)


P3S_LOG = R(os.path.join(H, "p3s_port_test.log"))
P3S_A = test_ok(P3S_LOG, r"^p3s_port_test\[A npos\]: \d+ checks, 0 failures$")
P3S_B = test_ok(P3S_LOG, r"^p3s_port_test\[B fmt\]: \d+ checks, 0 failures$")
P3S_SB = test_ok(P3S_LOG, r"^p3s_port_test\[C stdio_streambuf\]: \d+ checks, 0 failures$")
P3S_TEST = test_ok(P3S_LOG, r"^p3s_port_test\[C num_put_float\]: \d+ checks, 0 failures$")


def check_tu(rid, path):
    n, t = NATIVE + "/" + path, TREE + "/" + path
    if not (os.path.exists(n) and os.path.exists(t)): return res("FAIL", rid, "tu", f"{path} missing in native or tree")
    nl = rd(n).splitlines()
    _tt, _reviewed = reviewed_browser.strip(path, rd(t)); tl = _tt.splitlines()   # minus sha-pinned browser-only additions
    # shared native+browser patch (Claude SHARED lane for Codex, 21 Dec 2026): when the tree file carries a landed shared
    # hunk, native = HD + exactly that registered native hunk (logs/hd-parity/shared_native.py, sha-pinned, zero fuzz)
    _nb, _shared = shared_native.native_for(path, open(n, "rb").read(), open(t, "rb").read())
    if _shared: nl = _nb.decode("latin-1").splitlines()
    member = path.replace("/", "__")[:-4] + ".o"
    lib = path.split("/library/")[1].split("/")[0]
    linked = f"{lib}.a({member})" in LINKED
    base = os.path.basename(path)
    ops = diff_ops(nl, tl)
    added = [l for op in ops for l in tl[op[3]:op[4]]]
    # ---- template<> only
    if ops and all(op[0] == "replace" and op[2] - op[1] == op[4] - op[3] and
                   all(tl[op[3] + k].replace("template<> ", "", 1) == nl[op[1] + k] for k in range(op[2] - op[1])) for op in ops):
        cnt = sum(op[2] - op[1] for op in ops)
        return res("ok", rid, "tu-template", f"{base}: native HD text + `template<> ` on {cnt} explicit member specializations "
                   f"(clang requires the keyword; MSVC accepts both; same definitions); linked={'Y' if linked else 'N'}")
    # ---- SWG_W64_FMT
    if any("SWG_W64_FMT" in l for l in added):
        blk = block_lines(t, "#ifndef SWG_W64_FMT")
        if blk != FMT_BLOCK: return res("FAIL", rid, "tu-fmt", f"{base}: macro block differs from the tested copy")
        stripped = strip_macro_block(tl, r"#ifndef SWG_W64_FMT")
        uses = sum(l.count("SWG_W64_FMT") for l in stripped)
        un = [unwrap_calls(unwrap_calls(unwrap_calls(l, "SWG_W64_FMTL"), "SWG_W64_FMTP"), "SWG_W64_FMT") for l in stripped]
        rest = diff_ops(nl, un)
        rest = [op for op in rest if not all(l.strip().startswith("//") or not l.strip() for l in un[op[3]:op[4]]) or op[2] > op[1]]
        if rest: return res("FAIL", rid, "tu-fmt", f"{base}: {len(rest)} hunks beyond the macro (first at native line {rest[0][1] + 1})")
        if uses == 0:
            return res("ok", rid, "tu-include-only", f"{base}: only the SWG_W64_FMT macro block is added and nothing uses it "
                       f"(native text otherwise byte-identical); linked={'Y' if linked else 'N'}")
        if not P3S_B[0]: return res("FAIL", rid, "tu-fmt", P3S_B[1])
        return res("ok", rid, "tu-fmt", f"{base}: native text except {uses} SWG_W64_FMT* argument narrowings (unwrapped == native); "
                   f"the narrowing prints MSVC x64's low-32-bit read of the 64-bit vararg slot ({P3S_B[1]} [B fmt]); linked={'Y' if linked else 'N'}")
    # ---- SWG_NPOS32
    if any("SWG_NPOS32" in l for l in added):
        stripped = strip_macro_block(tl, r"#(ifndef SWG_NPOS32|if defined\(__wasm64__\))")
        blk = [l.strip() for l in tl if l.strip()]
        i = next(k for k, l in enumerate(blk) if l == "#if defined(__wasm64__)")
        if blk[i:i + 5] != NPOS_BLOCK: return res("FAIL", rid, "tu-npos", f"{base}: SWG_NPOS32 block differs from the tested copy")
        un = [re.sub(r"SWG_NPOS32\(([^()]+)\)", r"\1::npos", l) for l in stripped]
        norm = lambda L: [re.sub(r"[\w.:]+(\.|::)npos\b", "NPOS", l) for l in L]
        for v in set(re.findall(r"(\w+)\.npos\b", "\n".join(nl[op[1]] for op in diff_ops(nl, un) if op[2] > op[1]))):
            hdrs = glob.glob(TREE + "/" + path.split("/src/")[0] + "/src/**/*.h", recursive=True)
            if not any(re.search(r"std::string\s+" + v + r"\s*;", rd(h)) for h in hdrs):
                return res("FAIL", rid, "tu-npos", f"{base}: native `{v}.npos` - {v} not provably a std::string")
        nl, un = norm(nl), norm(un)
        rest = [op for op in diff_ops(nl, un) if op[2] > op[1] or not all(l.strip().startswith("//") or not l.strip() for l in un[op[3]:op[4]])]
        if rest: return res("FAIL", rid, "tu-npos", f"{base}: {len(rest)} hunks beyond SWG_NPOS32 (first at native line {rest[0][1] + 1})")
        # operand of every use is a 32-bit unsigned: a uint32/unsigned int local or static_cast<unsigned>(...)
        src = rd(t); bad = []; sites = 0
        for m in re.finditer(r"(\S+)\s*[!=]=\s*SWG_NPOS32", src):
            sites += 1; lhs = m.group(1).lstrip("(")
            if lhs.startswith("static_cast<unsigned>") or lhs.endswith(")") and "static_cast<unsigned>" in src[max(0, m.start() - 60):m.start() + 1]:
                continue
            lhs = lhs.split("(")[-1]
            if not re.search(r"\b(uint32|unsigned int|unsigned)\s+" + re.escape(lhs) + r"\s*=", src): bad.append(lhs)
        if bad: return res("FAIL", rid, "tu-npos", f"{base}: operand(s) {bad} not provably 32-bit unsigned")
        stl = rd(UP + "/external/3rd/library/stlport453/stlport/config/stl_msvc.h")
        if not re.search(r"_STLP_MSVC >= 1310\)\s*\n(.*\n){0,5}#  define _STLP_STATIC_CONST_INIT_BUG", stl):
            return res("FAIL", rid, "tu-npos", "native stl_msvc.h no longer sets _STLP_STATIC_CONST_INIT_BUG for MSVC >= 1310")
        if not P3S_A[0]: return res("FAIL", rid, "tu-npos", P3S_A[1])
        return res("ok", rid, "tu-npos", f"{base}: native text except {sites} `uint32 != npos` sites -> SWG_NPOS32 (unwrapped == native); "
                   f"native STLport (MSVC 12, stl_msvc.h _STLP_STATIC_CONST_INIT_BUG) npos is enum -1 == 0xFFFFFFFF against a uint32, "
                   f"SWG_NPOS32 is that value and type ({P3S_A[1]} [A npos]); linked={'Y' if linked else 'N'}")
    # ---- hunks proven by another lane
    proven = {
        "Game.cpp": ([("#if DEBUG=0", "#if DEBUG")], [(HP + "/rows/UNOWNED2/check.log", r"^ok div-patch-logic-053b711e808c ", False)],
                     "only `#if DEBUG=0` -> `#if DEBUG` around the unused libMozilla include (check:u2-div-patch-logic-053b711e808c include-only)"),
        "SetupClientObject.cpp": ([("#ifdef PLATFORM_WIN32", "#if defined(PLATFORM_WIN32) || defined(PLATFORM_WASM)")],
                                  [(M + "/logs/wasm64-tests/win32input_test.out", r"^win32input_test: \d+ checks, 0 failures$", True)],
                                  "only the native PLATFORM_WIN32 SPI_GETMOUSE mouse-acceleration block enabled on wasm; the layer answers "
                                  "SPI_GETMOUSE with the Windows defaults (test:win32input_test, as div-patch-wasm-gated-884687c23575)"),
        "CollisionUtils.cpp": ([("#if defined(_M_X64)", "#if defined(_M_X64) || defined(PLATFORM_WASM)"),
                                ("#ifdef _MSC_VER", "#if defined(_MSC_VER) || defined(PLATFORM_WASM)")],
                               [(HP + "/rows/FU-files/check.log", r"^ok div-branch-alter-b7cd2345a3fc ", False),
                                (M + "/logs/wasm64-tests/collision_twist_test.out", r"^collision_twist_test: \d+ checks, 0 failures$", True)],
                               "only the native x64 faster_normalize (_mm_sqrt_ss) branches enabled on wasm (check:fu-div-branch-alter-b7cd2345a3fc, "
                               "collision_twist_test 600002 checks: TestLineTwist4 == native formula)"),
    }
    if base in proven:
        pairs, logs, why = proven[base]
        for op in ops:
            if op[0] != "replace" and not all(l.strip().startswith("//") for l in tl[op[3]:op[4]]):
                return res("FAIL", rid, "tu-proven", f"{base}: unexpected {op[0]} hunk at native line {op[1] + 1}")
            for k in range(op[3], op[4]):
                s = tl[k].strip()
                if s.startswith("//"): continue
                if not any(s == b for a, b in pairs): return res("FAIL", rid, "tu-proven", f"{base}: unproven line `{s}`")
            for k in range(op[1], op[2]):
                s = nl[k].strip()
                if s.startswith("//"): continue
                if not any(s == a for a, b in pairs): return res("FAIL", rid, "tu-proven", f"{base}: unproven native line `{s}`")
        for log, pat, st in logs:
            ok, w = test_ok(log, pat, st)
            if not ok: return res("FAIL", rid, "tu-proven", w)
        return res("ok", rid, "tu-proven", f"{base}: {why}{'; reviewed browser additions ' + ','.join(_reviewed) if _reviewed else ''}; linked={'Y' if linked else 'N'}")
    if base == "SwgCuiToolbar.cpp" and len(ops) == 1 and "getToolbarItem (static_cast<int>(m_draggingPane), static_cast<int>(m_draggingSlot))" in tl[ops[0][3]]:
        # shipped x64 exe, the :1531 call site (located by the ds9 swarm via a same-GUID PDB; re-read here from the exe):
        # rcx=this, edx=[r14+0x98] m_draggingPane, r8d=[r14+0x9c] m_draggingSlot, r9d=0 (pet=false) -> (int pane, int slot, bool)
        dis = sh(LLVM + "/llvm-objdump", "-d", "--start-address=0x140f6dc7d", "--stop-address=0x140f6dc96", EXES[0])
        seq = ["xorl\t%r9d, %r9d", "movl\t0x9c(%r14), %r8d", "movl\t0x98(%r14), %edx", "movq\t%rbx, %rcx", "callq"]
        got = [l.split("\t", 1)[-1] for l in dis.splitlines() if re.match(r"^\s*140f6dc", l)]
        if len(got) == 5 and all(g.startswith(w) for g, w in zip(got, seq)):
            return res("ok", rid, "tu-overload", "SwgCuiToolbar.cpp:1531: the shipped x64 exe at 0x140f6dc7d..91 passes edx=m_draggingPane "
                       "(+0x98), r8d=m_draggingSlot (+0x9c), r9d=0 (pet=false) to the 3-argument member: MSVC picked "
                       "(int pane, int slot, bool) - the overload the wasm static_cast<int> pair selects; rest of the TU == native")
        return res("open", rid, "tu-overload", "SwgCuiToolbar.cpp:1531 getToolbarItem(long, long) is ambiguous by the standard between "
                   "(int pane, int slot, bool) and (int slot, bool) (clang, also in -fms-compatibility mode); wasm casts to int and takes "
                   "(pane, slot). MSVC's pick (NOTES.md:180 says int) is not proven from the shipped exe: needs a native disassembly or "
                   "cl.exe repro")
    res("FAIL", rid, "tu", f"{base}: no class matches ({len(ops)} hunks)")


def check_forwarder(rid, native_rel, fwd_rel, need_linked):
    n = NATIVE + "/" + native_rel; tn = TREE + "/" + native_rel; f = TREE + "/" + fwd_rel
    body = [l.strip() for l in rd(f).splitlines() if l.strip() and not l.strip().startswith("//")]
    m = re.fullmatch(r'#include "([^"]+)"', body[0]) if len(body) == 1 else None
    if not m or os.path.realpath(os.path.join(os.path.dirname(f), m.group(1))) != os.path.realpath(tn):
        return res("FAIL", rid, "forwarder", f"{fwd_rel} is not a single #include of {native_rel}")
    if sha(tn) != sha(n): return res("FAIL", rid, "forwarder", f"tree {native_rel} != native HD")
    lib = fwd_rel.split("/library/")[1].split("/")[0]
    m1 = native_rel.replace("/", "__")[:-4] + ".o"; m2 = fwd_rel.replace("/", "__")[:-4] + ".o"
    a = f"{SET}/{lib}.a"
    def syms(mem):
        return sorted(set(l.split()[-1] for l in sh(LLVM + "/llvm-nm", "--defined-only", a + f"({mem})").splitlines()
                          if len(l.split()) >= 3 and l.split()[1] in "TDRBVW"))
    # llvm-nm cannot address a member directly; extract both
    tmp = H + "/work"; os.makedirs(tmp, exist_ok=True)
    def ext(mem):
        p = os.path.join(tmp, mem)
        subprocess.run([LLVM + "/llvm-ar", "p", a, mem], stdout=open(p, "wb"))
        return sorted(set(l.split()[-1] for l in sh(LLVM + "/llvm-nm", "--defined-only", "-j", p).splitlines()))
    s1, s2 = ext(m1), ext(m2)
    if not s1 or s1 != s2: return res("FAIL", rid, "forwarder", f"{lib}.a members {m1} / {m2} define different symbols ({len(s1)} vs {len(s2)})")
    l1, l2 = f"{lib}.a({m1})" in LINKED, f"{lib}.a({m2})" in LINKED
    if need_linked and not (l1 or l2): return res("FAIL", rid, "forwarder", f"neither {m1} nor {m2} is in the published link")
    res("ok", rid, "forwarder", f"{fwd_rel} = `#include` of the native TU only; tree {os.path.basename(native_rel)} sha == native HD "
        f"{sha(n)[:12]}; {lib}.a members {m1} and {m2} define the same {len(s1)} symbols; published link pulls "
        f"{'the forwarder' if l2 else ''}{' and ' if l1 and l2 else ''}{'the nextgen member' if l1 else ''}{'neither' if not (l1 or l2) else ''} "
        f"({os.path.relpath(LINKMAP, M)}): the linked code is native's")


def guid_bytes():
    src = rd(TREE + "/engine/client/library/clientDirectInput/src/linux/dinput_web.cpp"); g = {}
    for m in re.finditer(r"SWG_DEFINE_GUID\((\w+),\s*0x(\w+),\s*0x(\w+),\s*0x(\w+),((?:\s*0x\w+,?){8})\)", src):
        l, w1, w2 = int(m.group(2), 16), int(m.group(3), 16), int(m.group(4), 16)
        tail = bytes(int(x, 16) for x in re.findall(r"0x(\w+)", m.group(5)))
        g[m.group(1)] = l.to_bytes(4, "little") + w1.to_bytes(2, "little") + w2.to_bytes(2, "little") + tail
    return g


GUIDS = guid_bytes()


def check_link(rid, lib):
    name = lib[:-4]; low = name.lower()
    dll = {"ws2_32": "WS2_32.DLL", "mswsock": "MSWSOCK.DLL", "dinput8": "DINPUT8.DLL", "kernel32": "KERNEL32.DLL",
           "user32": "USER32.DLL", "gdi32": "GDI32.DLL", "advapi32": "ADVAPI32.DLL", "shell32": "SHELL32.DLL",
           "winmm": "WINMM.DLL", "winspool": "WINSPOOL.DRV", "comdlg32": "COMDLG32.DLL", "ole32": "OLE32.DLL",
           "oleaut32": "OLEAUT32.DLL", "odbc32": "ODBC32.DLL", "odbccp32": "ODBCCP32.DLL", "ddraw": "DDRAW.DLL",
           "dsetup": "DSETUP.DLL", "unicows": "UNICOWS.DLL"}.get(low)
    imported = {e: IMP[e].get(dll, []) if dll else [] for e in EXES}
    if low in ("ws2_32", "mswsock", "dinput8"):
        names = sorted(set(n for e in EXES for n in imported[e]))
        arch = SET + ("/clientDirectInput.a" if low == "dinput8" else "/wasmWinsock.a")
        adef = set(l.split()[-1] for l in sh(LLVM + "/llvm-nm", "--defined-only", "-j", arch).splitlines() if l.strip() and not l.endswith(":"))
        # linked, or defined by the replacement archive but not referenced by the wasm program (native caller not ported)
        avail = [n for n in names if provided(n) != "linked" and (n in adef or "swg_ws_" + n in adef)]
        miss = [n for n in names if provided(n) != "linked" and n not in avail]
        if not names or miss: return res("FAIL", rid, "link-replaced", f"{dll}: native imports {names}, not defined by the wasm link: {miss}")
        if low == "dinput8":
            logs = [(M + "/logs/wasm64-tests/joystick_test.out", r"^joystick_test: \d+ checks, 0 failures$", True),
                    (M + "/logs/p11/dinput-native-calls.log", r"p11-dinput-native-calls: \d+ checks, 0 failures", False)]
        else:
            logs = [(M + "/logs/wasm64-tests/winsock.log", r"^winsock_test: \d+ checks, 0 failures$", True),
                    (M + "/logs/wasm64-tests/winsock.log", r"^tcp_test: \d+ checks, 0 failures$", True)]
        for log, pat, st in logs:
            ok, w = test_ok(log, pat, st)
            if not ok: return res("FAIL", rid, "link-replaced", w)
        return res("ok", rid, "link-replaced", f"{dll}: every function both native exes import from it ({len(names)}: {','.join(names)}) "
                   f"is defined by {'clientDirectInput.a dinput_web' if low == 'dinput8' else 'wasmWinsock.a'}: {len(names) - len(avail)} pulled by the published link, "
                   f"{len(avail)} defined but unreferenced by the wasm program ({','.join(avail) or '-'}); "
                   f"stamped tests pass: {', '.join(os.path.relpath(l, M) for l, p, s in logs)}")
    if low in ("dxguid", "uuid"):
        wasm_guids = sorted(n for n in GUIDS if n in SYMS)
        miss = [(n, e) for n in wasm_guids for e in EXES if GUIDS[n] not in EXEB[e]]
        undefined_guid = [u for u in UNDEF if re.match(r"(IID|GUID|CLSID|LIBID)_", u)]
        if not wasm_guids or miss or undefined_guid:
            return res("FAIL", rid, "link-guid", f"GUIDs absent from a native exe: {miss[:4]}; undefined: {undefined_guid}")
        return res("ok", rid, "link-guid", f"{lib} is static GUID data only; the published wasm link defines {len(wasm_guids)} GUIDs "
                   f"({','.join(wasm_guids)}) in dinput_web.o and each one's 16 bytes are present in both native exes "
                   f"(the values native takes from {lib}); 0 GUID symbols undefined; c_dfDI* layouts: check:p11-build-plumbing")
    if dll and dll in ("KERNEL32.DLL", "USER32.DLL", "GDI32.DLL", "ADVAPI32.DLL", "SHELL32.DLL", "WINMM.DLL"):
        names = sorted(set(n for e in EXES for n in imported[e]))
        cnt = {}
        for n in names: cnt.setdefault(provided(n), []).append(n)
        if UNDEF: return res("FAIL", rid, "link-platform", f"published wasm link has undefined symbols: {UNDEF[:5]}")
        return res("ok", rid, "link-platform", f"{dll}: native imports {len(names)} functions; wasm link defines {len(cnt.get('linked', []))}, "
                   f"JS imports {len(cnt.get('js', []))}, {len(cnt.get('unreferenced', []))} unreferenced (their native callers are "
                   f"src/win32 TUs the port replaces); strict link: 0 undefined ({os.path.relpath(APPB, M)}/undefined.txt)")
    hits = find_lib(lib)
    if hits:
        ms = {h: lib_machines(h) for h in hits}
        if all(set(m) <= {"i386", "ppc", "anon"} and (m.get("i386") or m.get("ppc")) for m in ms.values()):
            imp = [dll for dll in [dll] if dll and any(imported[e] for e in EXES)]
            if imp: return res("FAIL", rid, "link-x86", f"{dll} is imported by a native exe")
            return res("ok", rid, "link-x86", f"{lib} on the native LIBPATH: {'; '.join(os.path.relpath(h, UP) + ' ' + str(m) for h, m in ms.items())}: "
                       f"every object/import member is i386 (or Xbox 360 PowerPC), so x64 link.exe (/MACHINE:X64) cannot take any member (LNK1112) and "
                       f"the shipped exe imports no DLL of it; native contains none of its code")
    if dll:
        if any(imported[e] for e in EXES): return res("FAIL", rid, "link-not-imported", f"{dll} is imported")
        return res("ok", rid, "link-not-imported", f"{lib}: import library of {dll}, which neither native exe imports "
                   f"({len(IMP[EXES[0]])}/{len(IMP[EXES[1]])} DLLs: {','.join(sorted(IMP[EXES[0]]))}); the link took nothing from it")
    if low == "dxerr9":
        refs = sh("grep", "-rlE", r"DXGetError(String|Description)9?", NATIVE + "/engine", NATIVE + "/game").split()
        if refs: return res("FAIL", rid, "link-unreferenced", f"native sources reference DxErr: {refs[:3]}")
        return res("ok", rid, "link-unreferenced", f"{lib}: static DXGetErrorString9 library; no native HD engine/game source calls "
                   f"DXGetErrorString/Description, so link.exe pulled no member")
    res("FAIL", rid, "link", f"{lib}: no class")


def check_wasm_only(rid, path, sev):
    wo = {}
    for l in open(HP + "/compile/wasm-only.tsv"):
        c = l.rstrip("\n").split("\t")
        if len(c) > 3: wo[c[0]] = (c[1], c[2])
    if path not in wo: return res("FAIL", rid, "wasm-only", f"{path} not in compile/wasm-only.tsv")
    arch, mem = wo[path]; key = f"{os.path.basename(arch)}({mem})"
    linked = key in LINKED
    base = path.split("/")[-1]
    fw = {"WeatherSurfaceController.cpp": "nextgen/WorldFxNextGen/", "ProjectedDecalManager.cpp": "nextgen/WorldFxNextGen/",
          "CameraDynamics.cpp": "nextgen/GameFeelNextGen/", "CosmeticHitStop.cpp": "nextgen/GameFeelNextGen/",
          "TraumaCameraShake.cpp": "nextgen/GameFeelNextGen/", "XInputHaptics.cpp": "nextgen/GameFeelNextGen/",
          "SkeletonNextGenSolver.cpp": "nextgen/AnimationNextGen/"}
    if "/src/linux/" in path and base in fw:
        return check_forwarder(rid, fw[base] + base, path, False)
    if path.startswith("bare:libstlport/"):
        obj = path.split("/")[1]
        if not linked: return res("ok", rid, "wasm-dead", f"libstlport.a({obj}.o) is not pulled by the published link: no code of it in SwgClient.wasm")
        ok, w = test_ok(HP + "/rows/P3-latent/check.log", r"^PASS com-link-diff-e9a1f8652da5 ", False)
        if not ok: return res("FAIL", rid, "wasm-lib", w)
        up = UP + "/external/3rd/library/stlport453/src/"; ours = M + "/stlport/src/"
        f = next((obj + e for e in (".cpp", ".c") if os.path.exists(ours + obj + e)), None)
        if f is None: return res("FAIL", rid, "wasm-lib", f"{obj}: source not found")
        same = os.path.exists(up + f) and sha(up + f) == sha(ours + f)
        hdr = "header port deltas are the STLport-CRT lane's proven rows (rows/STLport-CRT/check.log)"
        if same:
            return res("ok", rid, "wasm-lib", f"libstlport.a({obj}.o): native links stlport.lib with the same 33 STLport 4.5.3 objects "
                       f"(check:p3l-com-link-diff-e9a1f8652da5); src/{f} == nextgen stlport453 byte for byte; {hdr}")
        d = [l for l in difflib.unified_diff(rd(up + f).splitlines(), rd(ours + f).splitlines(), lineterm="", n=0) if l[:1] in "+-" and l[:3] not in ("+++", "---")]
        if obj == "streambuf" and [l for l in d if not l.startswith(("+//", "-//"))] == ["-# if defined (__hpux)", "+# if defined (__hpux) || defined (__EMSCRIPTEN__)"]:
            return res("ok", rid, "wasm-lib", f"libstlport.a(streambuf.o): only FILE_CAST becomes a reinterpret_cast to FILE* (musl's opaque "
                       f"FILE, as STLport's __hpux branch) - a type spelling with no code effect; same 33-object list as native; {hdr}")
        if obj == "stdio_streambuf":
            if not P3S_SB[0]: return res("FAIL", rid, "wasm-lib", P3S_SB[1])
            return res("ok", rid, "wasm-lib", f"libstlport.a(stdio_streambuf.o): wasm-gated seekoff/seekpos use fseek+ftello / fseeko on the "
                       f"byte offset, which is what MSVC's fgetpos/fsetpos fpos_t is; {P3S_SB[1]} [C stdio_streambuf]: beg/cur/end/seekpos/failure "
                       f"offsets as native; {hdr}")
        if obj == "num_put_float":
            if not P3S_TEST[0]:
                last = [l for l in rd(P3S_LOG).splitlines() if l.strip()][-1][:80] if os.path.exists(P3S_LOG) else "?"
                return res("open", rid, "wasm-lib", f"libstlport.a(num_put_float.o): LATENT BUG - `ostringstream << double` against the "
                           f"published libstlport.a does not complete in p3s_port_test (log ends at `{last}`; an earlier build without "
                           f"<iostream> trapped 'memory access out of bounds'). Suspect the wasm-gated _Stl_ecvtR/_Stl_fcvtR (static "
                           f"mutex + musl ecvt). No live client TU streams floating point (ObjectAttributeManager streams ints only), "
                           f"so not player-visible; tie rounding vs msvcr120 also unmeasured. STLport-CRT lane")
            note = [l for l in rd(P3S_LOG).splitlines() if l.startswith("note tie")]
            # the passing log must have linked exactly the published set's libstlport.a, and that archive must carry the
            # reentrant num_put_float.o (P3 sweep fix, src sha 9e748532): it is the object built from M/stlport/src
            lib = os.path.join(SET, "libstlport.a")
            m = re.search(r"^p3s_port_test: .* libstlport\.a=(\S+) sha256=([0-9a-f]{16})", rd(P3S_LOG), re.M)
            if not m or m.group(2) != sha(lib)[:16]:   # the same bytes as the published libstlport.a
                return res("FAIL", rid, "wasm-lib", f"{os.path.relpath(P3S_LOG, M)} did not link the published {os.path.relpath(lib, M)}")
            src = M + "/stlport/src/num_put_float.cpp"
            if "_Stl_cvt_nonfinite" not in rd(src):
                return res("FAIL", rid, "wasm-lib", "stlport/src/num_put_float.cpp lacks the reentrant non-finite-first _Stl_ecvtR/_Stl_fcvtR")
            return res("ok", rid, "wasm-lib", f"libstlport.a(num_put_float.o): `ostream << double` completes and matches the CRT digits "
                       f"(inf/nan/-0/denormal/17-digit/fixed/scientific/2-thread table) against the published libstlport.a "
                       f"{m.group(2)} ({P3S_TEST[1]}); the reentrant _Stl_ecvtR/_Stl_fcvtR formats non-finite values first (the old "
                       f"musl-ecvt path overran on inf/nan). Documented, not measured: _ecvt/_fcvt on an exact decimal tie (musl gives "
                       f"{note[0][9:] if note else '?'}; msvcr120 unmeasured); no live client TU streams floating point")
        return res("FAIL", rid, "wasm-lib", f"{obj}: source differs from stlport453 and no rule covers it")
    if path.startswith("bare:pcre/"):
        if not linked: return res("ok", rid, "wasm-dead", f"pcre.a({mem}) is not pulled by the published link: no code of it in SwgClient.wasm")
        ok, w = test_ok(HP + "/rows/P3-latent/pcre_utf8_test.log", r"^\[published\] pcre_utf8_test\(EXPECT_UTF8=1\): \d+ checks, 0 failures$", False)
        b3 = rd(M + "/build3rd.sh")
        if not ok or "-DSUPPORT_UTF8" not in b3: return res("FAIL", rid, "wasm-lib", w if not ok else "build3rd.sh lacks SUPPORT_UTF8")
        pub = rd(R(HP + "/rows/P3-latent/pcre_utf8_test.log"))
        # the log's run must have tested exactly the pcre.a of the set being judged (SET: the set run-row-checks.sh / the
        # proof slot names, a build-all candidate or the published set), same bytes by sha
        ran = [p for p in re.findall(r"^pcre_utf8_test: \S+ build3rd=\S+ sha256=\S+ set=(\S+)", pub, re.M) if os.path.isfile(p + "/pcre.a")]
        if not ran or sha(ran[-1] + "/pcre.a") != sha(SET + "/pcre.a"):
            return res("FAIL", rid, "wasm-lib", f"pcre_utf8_test.log did not test the pcre.a of the judged set {os.path.relpath(SET, M)}")
        return res("ok", rid, "wasm-lib", f"pcre.a(pcre.o): PCRE 4.1 (native exe carries '4.1 12-Mar-2003'), built with SUPPORT_UTF8 like "
                   f"native build-parsers.py; published set pcre.a passes pcre_utf8_test EXPECT_UTF8=1 (check:p3l-pcre-utf8)")
    if path.startswith("bare:libxml2/"):
        if not linked: return res("ok", rid, "wasm-dead", f"libxml2.a({mem}) is not pulled by the published link: no code of it in SwgClient.wasm")
        return res("FAIL", rid, "wasm-lib", "linked libxml2 member: see P3-latent xml2 class")
    if path == "bare:wasmWinsock/WasmWinsock":
        for pat in (r"^winsock_test: \d+ checks, 0 failures$", r"^tcp_test: \d+ checks, 0 failures$"):
            ok, w = test_ok(M + "/logs/wasm64-tests/winsock.log", pat, True)
            if not ok: return res("FAIL", rid, "wasm-lib", w)
        return res("ok", rid, "wasm-replacement", "wasmWinsock.a(WasmWinsock.o) is the WS2_32/MSWSOCK provider (native links the system DLLs); "
                   "every native-imported Winsock/AcceptEx entry is defined by it and winsock_test + tcp_test pass on this tree (check:winsock)")
    if path.endswith("/WasmImm32.cpp"):
        ime = rd(NATIVE + "/engine/client/library/clientUserInterface/src/shared/core/IMEManager.cpp")
        wanted = set(re.findall(r"^\s*GETPROCADDRESS\( *s_hDllImm32, *(\w+)", ime, re.M))  # commented-out ones excluded
        w = rd(TREE + "/" + path)
        table = set(re.findall(r"SWG_IMM32_ENTRY\((\w+)\)", w.split("s_entries[] =")[1].split("};")[0]))
        if wanted != table: return res("FAIL", rid, "wasm-replacement", f"IMEManager resolves {sorted(wanted ^ table)} differently")
        bodies = dict(re.findall(r"WINAPI (Imm\w+)\([^)]*\)\s*\{([^}]*)\}", w))
        fwd = [n for n in table if re.fullmatch(r"\s*return (\(c && c == )?swg_win32_imm_\w+\(.*;\s*", bodies.get(n, ""))]
        const = sorted(table - set(fwd))
        if const != ["ImmGetDefaultIMEWnd", "ImmGetIMEFileNameA", "ImmGetVirtualKey", "ImmLockIMCC", "ImmSimulateHotKey", "ImmUnlockIMC", "ImmUnlockIMCC"]:
            return res("FAIL", rid, "wasm-replacement", f"unexpected non-forwarding entries {const}")
        # the direct test: app/tests/imm32_test.cpp links WasmImm32.cpp itself and calls all 19 exports through
        # LoadLibraryA/GetProcAddress (run-wasm64.sh imm32_test, or rows/P3-sweep/imm32-run.sh, tree-stamped)
        ok, wlog = test_ok(H + "/imm32_test.out", r"^imm32_test: \d+ checks, 0 failures \(19 exports\)$", True)
        if not ok: return res("FAIL", rid, "wasm-replacement", wlog)
        exe_has = all(b"imm32.dll" in EXEB[e] and b"ImmGetContext" in EXEB[e] for e in EXES)
        return res("ok", rid, "wasm-replacement", f"WasmImm32.o = the imm32.dll IMEManager LoadLibraryA's (both native exes carry the "
                   f"'\\imm32.dll' string and import no IMM32: {exe_has}). Its export table == the {len(wanted)} names native IMEManager "
                   f"GetProcAddress's; {len(fwd)} forward to the Win32User swg_win32_imm_* context, {len(const)} ({','.join(const)}) return "
                   f"the no-reading-window/no-IMCC values a Windows IME without them gives; imm32_test (WasmImm32.cpp linked, all 19 "
                   f"exports incl. NI_* and CPS_COMPLETE/CANCEL against native imm32 semantics) passes: {wlog}")
    if path == "master:app/src/WinMainStartup.cpp":
        ok, w = test_ok(HP + "/rows/P3-latent/winmain_startup_test.log",
                        r"^winmain_startup_test: \d+ checks, 0 failures$", True)
        live = "WinMainStartup.cpp=" + M + "/app/src " in rd(R(HP + "/rows/P3-latent/winmain_startup_test.log"))
        if not ok or not live: return res("FAIL", rid, "wasm-replacement", w if not ok else "log is not for the live app/src")
        return res("ok", rid, "wasm-replacement", "app/src/WinMainStartup.cpp (stand-in for the VS2013 CRT WinMainCRTStartup) with the landed "
                   "quote() fix: msvcr120 parse_cmdline round trip passes on the live copy (check:p3l-winmain-startup)")
    if not linked:
        return res("ok", rid, "wasm-dead", f"{path}: {key} is not pulled by the published link ({os.path.relpath(LINKMAP, M)}); native "
                   f"SwgClient does not compile it either; no code of it is in SwgClient.wasm")
    res("FAIL", rid, "wasm-only", f"{path}: linked and no class")


def check_cfg(rid):
    rel = "engine/client/library/clientUserInterface/src/shared/core/CuiLayer_TextureCanvas.cpp"
    if sha(NATIVE + "/" + rel) != sha(TREE + "/" + rel): return res("FAIL", rid, "cfg-unset", "reader TU differs from native HD")
    if "clientUserInterface.a(" + rel.replace("/", "__")[:-4] + ".o)" not in LINKED: return res("FAIL", rid, "cfg-unset", "reader TU not linked")
    src = rd(TREE + "/" + rel)
    if 'ConfigFile::getKeyInt("ClientUserInterface/LoadingAtlas4x", textureName.c_str(), 0)' not in src:
        return res("FAIL", rid, "cfg-unset", "reader call changed")
    cfgs = (glob.glob(os.path.expandvars("${SWG_LAB}/game/client-x64/*.cfg")) + glob.glob(os.path.expandvars("${SWG_LAB}/game/client/*.cfg")) +
            glob.glob(M + "/app/online/install-hd-v29-login/*.cfg") + glob.glob(M + "/app/cfg/**/*.cfg", recursive=True))
    setters = [c for c in cfgs if "LoadingAtlas4x" in rd(c)]
    if setters: return res("FAIL", rid, "cfg-unset", f"set by {setters}")
    res("ok", rid, "cfg-unset", f"reader CuiLayer_TextureCanvas.cpp:79 is byte-identical to native HD and linked; no shipped cfg "
        f"({len(cfgs)}: native client-x64 + client + wasm install-hd-v29-login + app/cfg) has a [ClientUserInterface/LoadingAtlas4x] "
        f"section, so getKeyInt returns the default 0 on both and the logicalEdge 256/512 resize branch never runs (the dynamic key "
        f"is the texture name; nothing to resolve statically)")


_VIDEO = None
def check_video(rid):
    # R4's check_video.log carries no tree stamp and run-row-checks.sh runs R4-nextgen after this lane, so the log on disk
    # is from the previous pass: recompute it here against TREE (check_video.py is static, ~1 s) into a private copy.
    global _VIDEO
    if _VIDEO is None:
        r = subprocess.run([sys.executable, "-I", HP + "/rows/R4-nextgen/check_video.py", TREE], capture_output=True, text=True)
        _VIDEO = os.path.join(H, "check_video.fresh.log")
        with open(_VIDEO, "w") as f: f.write(f"# check_video.py {TREE} rc={r.returncode}\n" + r.stdout + r.stderr)
    ok, w = test_ok(_VIDEO, r"^r4-video: \d+ checks, 0 failures$", False)
    v = rd(_VIDEO)
    src = rd(TREE + "/engine/client/library/clientGraphics/src/shared/VideoList.cpp")
    gated = re.search(r"#if defined\(PLATFORM_WASM\) && !defined\(SWG_FFMPEG\)\s*\n#define SWG_FFMPEG", src) and \
        re.search(r"#if defined\(CLIENT_MILES_DEV_FACADE\) && !defined\(SWG_FFMPEG\)\s*\n#define VIDEO_LIST_BINK_PIPE 1", src)
    if not ok or "VideoList takes the Bink pipe only without SWG_FFMPEG" not in v or not gated:
        return res("FAIL", rid, "define-gap-inert", w if not ok else "VideoList gating changed")
    res("ok", rid, "define-gap-inert", "VideoList.cpp: CLIENT_MILES_DEV_FACADE only selects the Bink pipe when SWG_FFMPEG is off; "
        "x64 HD defines SWG_FFMPEG and wasm forces it (PLATFORM_WASM), so both take the FFmpeg BinkVideo path and the define "
        "changes no code (check:r4-video V1/V4; P3-latent define-gap: -E with/without the define is byte-identical)")


rows = [l.rstrip("\n").split("\t") for l in open(os.path.join(H, "rows-in.tsv")) if l.strip() and not l.startswith("#")]
out.append(f"# p3-sweep check tree={os.path.basename(TREE)} set-tree={TREE_NAME} set={os.path.basename(SET)} link={os.path.relpath(LINKMAP, M)} wasm={os.path.relpath(WASM, M)} "
           f"exes={','.join(os.path.relpath(e, os.path.expandvars('${SWG_LAB}')) for e in EXES)}")
for rid, sev, path in rows:
    try:
        if rid.startswith("cfg-"): check_cfg(rid)
        elif rid.startswith("com-link-diff-"): check_link(rid, path)
        elif rid.startswith("com-wasm-only-"): check_wasm_only(rid, path, sev)
        elif path.endswith("VideoList.cpp"): check_video(rid)
        elif path.startswith("nextgen/"):
            base = os.path.basename(path)
            check_forwarder(rid, path, "engine/client/library/clientGame/src/linux/" + base, True)
        else: check_tu(rid, path)
    except Exception as e:
        res("FAIL", rid, "error", f"{type(e).__name__}: {e}")
n = sum(1 for l in out if l.split(" ", 1)[0] in ("ok", "FAIL", "open"))
out.append(f"p3s_check: {n} checks, {nfail} failures ({nopen} open)")
open(os.path.join(H, "check.log"), "w").write("\n".join(out) + "\n")
print(out[-1])
sys.exit(1 if nfail else 0)

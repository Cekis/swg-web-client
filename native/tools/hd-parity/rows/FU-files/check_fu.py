#!/usr/bin/env python3
"""Files + unowned sweep row checks (files lane, 2026-12-21). Run through run-check.sh <frozen tree>.

Every verdict is recomputed here from: the frozen wasm64 tree (FU_TREE), the private HD base 8ceea362
(.src-trees/hd-base-8ceea362/src, read-only), upstream nextgen src (read-only), the native x64 build log (SwgClient
link line), the shipped x64 game/client-x64/SwgClient_r.exe, the fork gateway's lib/native-app.js, em++ compiles with
the tree's pinned flags (FU_CXXFLAGS/FU_INC), and the files-lane wasm64 test logs. Output: one line per row
`ok <id> <class>: <evidence>` or `FAIL <id> <class>: <why>`, then `fu_check: N checks, M failures`.
"""
import hashlib, os, re, struct, subprocess, sys

sys.path.insert(0, os.path.expandvars("${SWG_PORT_ROOT}/flywheel")); import slot   # proof slots: flywheel/slot.py
TREE = os.environ["FU_TREE"]; M = os.environ["FU_M"]
HD = os.path.join(M, ".src-trees/hd-base-8ceea362/src")
UP = os.path.expandvars("${SWG_NEXTGEN_SRC}")
LAB = os.path.expandvars("${SWG_LAB}")
NATIVE_LOG = os.path.join(LAB, "evidence/akhd-stack/pass44/wasm/qualification/desktop/reference/verified/build.log")
EXE = os.path.join(LAB, "game/client-x64/SwgClient_r.exe")
GATEWAY = os.path.join(LAB, "source/swg-web-client-pr/lib/native-app.js")
KEYS = os.path.join(M, "logs/hd-parity/config/keys.tsv")
TESTLOG = os.path.join(M, "logs/wasm64-tests")
WORK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "work")
CXX = os.environ["FU_CXXFLAGS"].split(); INC = os.environ["FU_INC"].split()
OBJDUMP = os.path.expanduser(os.path.expandvars("${EMSDK}/upstream/bin/llvm-objdump"))
LLVM_AR = os.path.expanduser(os.path.expandvars("${EMSDK}/upstream/bin/llvm-ar"))

results = []
def emit(rid, cls, ok, why):
    results.append(ok)
    print(("ok" if ok else "FAIL"), rid, cls + ":", why)

def read(path):
    with open(path, encoding="latin-1") as f: return f.read()
def lines(path): return read(path).splitlines()
def sha(path):
    with open(path, "rb") as f: return hashlib.sha256(f.read()).hexdigest()
def same_as_hd(rel):
    t, h = os.path.join(TREE, rel), os.path.join(HD, rel)
    return os.path.isfile(t) and os.path.isfile(h) and sha(t) == sha(h)

# ---------------------------------------------------------------- preprocessor structure
COND = re.compile(r"^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b(.*)$")
def blocks(ls):
    """[(kind, cond, start, branches[(cond, first, last)], end)] for every #if chain; 0-based line numbers."""
    out, stack = [], []
    for i, l in enumerate(ls):
        m = COND.match(l)
        if not m: continue
        k, rest = m.group(1), m.group(2).strip()
        if k in ("if", "ifdef", "ifndef"):
            stack.append({"start": i, "branches": [[k + " " + rest, i, None]]})
        elif k in ("elif", "else") and stack:
            stack[-1]["branches"][-1][2] = i
            stack[-1]["branches"].append([k + " " + rest, i, None])
        elif k == "endif" and stack:
            b = stack.pop(); b["branches"][-1][2] = i; b["end"] = i; out.append(b)
    return out
def chain_at(ls, lineno):
    """The #if chain that starts at 1-based lineno (or the nearest chain starting within 3 lines)."""
    bs = blocks(ls)
    for d in (0, 1, -1, 2, -2, 3, -3):
        for b in bs:
            if b["start"] == lineno - 1 + d: return b
    return None
def body(ls, br):
    return [l for l in ls[br[1] + 1:br[2]]]
def enclosing(ls, i):
    """Innermost (chain, branch) containing 0-based line i."""
    best = None
    for b in blocks(ls):
        for br in b["branches"]:
            if br[1] < i < br[2] and (best is None or br[1] > best[1][1]): best = (b, br)
    return best
def code(l): return re.sub(r"//.*$", "", l).strip()

def em_syntax(src_text, extra, name):
    os.makedirs(WORK, exist_ok=True)
    p = os.path.join(WORK, name + ".cpp")
    with open(p, "w") as f: f.write(src_text)
    r = subprocess.run(["em++"] + CXX + INC + extra + ["-fsyntax-only", p], capture_output=True, text=True)
    return r.returncode == 0, (r.stderr.strip().splitlines() or [""])[0][:200]
def em_pre(path, extra):
    r = subprocess.run(["em++"] + CXX + INC + extra + ["-E", "-P", path], capture_output=True, text=True)
    return r.returncode == 0, r.stdout

# ---------------------------------------------------------------- 1. native-only #pragma warning blocks
PRAGMA = {
    "div-branch-build-plumbing-1d3bb3028998": ("external/ours/library/localization/src/shared/LocalizedStringTable.h", 12),
    "div-branch-build-plumbing-4298ea78db2c": ("external/ours/library/localization/src/shared/FirstLocalization.h", 13),
    "div-branch-build-plumbing-82bb632d853f": ("external/ours/library/localization/src/shared/LocalizationManager.h", 12),
    "div-branch-build-plumbing-91d66aad8e74": ("external/ours/library/localizationArchive/src/shared/FirstLocalizationArchive.h", 13),
    "div-branch-build-plumbing-a55f2d7c565d": ("external/ours/library/localization/src/shared/LocalizedStringTableReaderWriter.h", 11),
    "div-branch-build-plumbing-b30190d3a229": ("external/ours/library/localization/src/shared/LocalizedString.h", 11),
    "div-branch-build-plumbing-51d35ff08069": ("engine/client/library/clientGame/src/shared/core/ObjectAttributeManager.cpp", 11),
    "div-branch-build-plumbing-9756542bdd4a": ("engine/shared/library/sharedGame/src/shared/core/CustomizationManager.cpp", 30),
    "div-branch-build-plumbing-98f5ef572d8c": ("engine/shared/library/sharedSkillSystem/src/shared/SkillObjectArchive.h", 13),
}
for rid, (rel, ln) in PRAGMA.items():
    ls = lines(os.path.join(TREE, rel)); b = chain_at(ls, ln)
    if not b: emit(rid, "na-diagnostic-pragma", False, "no #if chain at %s:%d" % (rel, ln)); continue
    first = [code(l) for l in body(ls, b["branches"][0]) if code(l)]
    others = [code(l) for br in b["branches"][1:] for l in body(ls, br) if code(l)]
    pragmas = all(re.match(r"#\s*pragma\s+warning\s*\(", l) for l in first) and first
    hd = os.path.join(HD, rel)
    in_hd = os.path.isfile(hd) and "\n".join(ls[b["start"]:b["end"] + 1]) in read(hd).replace("\r\n", "\n")
    ok = bool(pragmas) and not others and in_hd
    emit(rid, "na-diagnostic-pragma", ok,
         "%s:%d `%s` holds only MSVC `#pragma warning` lines (%d; diagnostics, no code generated), no wasm branch, "
         "block byte-identical in HD base%s" % (rel, b["start"] + 1, ls[b["start"]].strip(), len(first),
                                              ", file identical" if same_as_hd(rel) else " (file carries other port patches)")
         if ok else "pragma-only=%s other-branches=%s in-hd=%s" % (bool(pragmas), others[:2], in_hd))

# ---------------------------------------------------------------- 2. packed struct layouts (native #pragma pack(1))
def layout_rows(rids, rel, ns, structs, extra, name, cls):
    checks = []
    for s, size, offs in structs:
        checks.append("static_assert(sizeof(%s::%s) == %d, \"%s size\");" % (ns, s, size, s))
        checks.append("static_assert(alignof(%s::%s) == 1, \"%s align\");" % (ns, s, s))
        for f, o in offs:
            checks.append("static_assert(offsetof(%s::%s, %s) == %d, \"%s.%s\");" % (ns, s, f, o, s, f))
    src = "#include <stddef.h>\n#include \"%s\"\n%s\n" % (os.path.join(TREE, rel), "\n".join(checks))
    ok, err = em_syntax(src, extra, name)
    desc = ", ".join("%s=%d" % (s, size) for s, size, _ in structs)
    for rid in rids:
        emit(rid, cls, ok and same_as_hd(rel),
             "%s compiled whole under wasm64 flags with %d static_asserts: every struct has the native #pragma pack(1) "
             "layout (%s; alignof 1; every member offset), file identical to HD base" % (rel, len(checks), desc)
             if ok else "compile failed: " + err)
layout_rows(["div-branch-build-plumbing-8499b9eb14e6", "div-branch-build-plumbing-e82546e97440", "div-branch-build-plumbing-6b093dde188c"],
            "engine/shared/library/sharedGame/src/shared/core/AssetCustomizationManager.cpp", "AssetCustomizationManagerNamespace",
            [("IntRange", 8, [("minRangeInclusive", 0), ("maxRangeExclusive", 4)]),
             ("VariableUsage", 6, [("variableId", 0), ("rangeId", 2), ("defaultId", 4)]),
             ("UsageIndexEntry", 5, [("assetId", 0), ("listStartIndex", 2), ("count", 4)]),
             ("LinkIndexEntry", 5, [("assetId", 0), ("listStartIndex", 2), ("count", 4)]),
             ("CrcLookupEntry", 6, [("assetNameCrc", 0), ("assetId", 4)])],
            os.environ.get("FU_INC_sharedGame", "").split(), "acm_layout", "equal-packed-layout")
layout_rows(["div-branch-build-plumbing-f9d4e850ac1c", "div-branch-build-plumbing-45d93fd8ae35", "div-branch-build-plumbing-bc7162e13467",
             "div-branch-build-plumbing-f6e6e5f04a4a"],
            "engine/shared/library/sharedImage/src/shared/TargaFormat.cpp", "TargaFormatNamespace",
            [("TargaHeader", 18, [("m_idLength", 0), ("m_colorMapType", 1), ("m_imageType", 2), ("m_colorMapStart", 3),
                                  ("m_colorMapLength", 5), ("m_colorMapDepth", 7), ("m_xOriginOffset", 8), ("m_yOriginOffset", 10),
                                  ("m_width", 12), ("m_height", 14), ("m_pixelDepth", 16), ("m_imageDescriptor", 17)]),
             ("TargaFooter", 26, [("m_extensionAreaOffset", 0), ("m_developerDirectoryOffset", 4), ("m_signature", 8)])],
            os.environ.get("FU_INC_sharedImage", "").split(), "tga_layout", "equal-packed-layout")

# ---------------------------------------------------------------- 3. localization serialized widths (MSVC long = 4 bytes)
loc = "external/ours/library/localization/src/shared"
src = ("#include \"%s/FirstLocalization.h\"\n#include \"%s/LocalizedStringTable.h\"\n"
       "static_assert(sizeof(LocalizedString::id_type) == 4 && static_cast<LocalizedString::id_type>(-1) > 0, \"id\");\n"
       "static_assert(sizeof(LocalizedString::crc_type) == 4 && static_cast<LocalizedString::crc_type>(-1) > 0, \"crc\");\n"
       "static_assert(sizeof(LocalizedStringTable::magic_type) == 4 && static_cast<LocalizedStringTable::magic_type>(-1) < 0, \"magic\");\n"
       % (os.path.join(TREE, loc), os.path.join(TREE, loc)))
ok, err = em_syntax(src, os.environ.get("FU_INC_localization", "").split() + ["-I" + os.path.join(TREE, loc)], "loc_widths")
for rid, what in (("div-branch-build-plumbing-be6f4193a638", "LocalizedString id_type/crc_type = native MSVC x64 `unsigned long`"),
                  ("div-branch-build-plumbing-bc5b64d4d7ba", "LocalizedStringTable magic_type = native MSVC x64 `long`")):
    emit(rid, "equal-width", ok, "%s: wasm64 static_asserts 4 bytes with the same signedness (MSVC x64 is LLP64: long is "
         "4 bytes); the .stf fields keep the native width" % what if ok else "compile failed: " + err)

# ---------------------------------------------------------------- 4. forwarders / wasm-only plumbing
rel = "engine/shared/library/sharedFoundation/src/linux/RegistryKey.h"
l = [code(x) for x in lines(os.path.join(TREE, rel)) if code(x)]
ok = l == ['#include "win32api/WasmWin32Api.h"', '#include "../win32/RegistryKey.h"'] and \
     same_as_hd("engine/shared/library/sharedFoundation/src/win32/RegistryKey.h")
emit("div-branch-build-plumbing-fda9aa9f7acb", "equal-forwarder", ok,
     "public RegistryKey.h -> src/linux/RegistryKey.h, which only includes the Win32 API emulation and the native "
     "src/win32/RegistryKey.h (identical to HD base): same class declaration" if ok else "linux header lines %s" % l[:4])

def method_names(path):
    t = re.sub(r"//.*", "", read(path)); t = t[t.find("class OsFile"):]
    pub = re.findall(r"public:(.*?)(?=private:|protected:|\};)", t, re.S)
    return set(re.findall(r"\b(~?\w+)\s*\(", " ".join(pub))) - {"OsFile"}
nat = method_names(os.path.join(HD, "engine/shared/library/sharedFile/src/win32/OsFile.h"))
was = method_names(os.path.join(TREE, "engine/shared/library/sharedFile/src/linux/OsFile.h"))
callers = subprocess.run(["grep", "-RIl", "--include=*.cpp", "--include=*.h", r"OsFile::getSpentTime", HD], capture_output=True, text=True).stdout.split()
callers = [c for c in callers if not c.endswith("/win32/OsFile.cpp")]
ok = nat - was == {"getSpentTime"} and not callers and was - nat == set()
emit("div-branch-build-plumbing-c169fc36f169", "equal-forwarder", ok,
     "public OsFile.h -> src/linux/OsFile.h: same public API as native win32/OsFile.h (%s) except getSpentTime, which "
     "has no caller in the HD base outside win32/OsFile.cpp" % ",".join(sorted(was)) if ok else
     "native-only %s wasm-only %s callers %s" % (sorted(nat - was), sorted(was - nat), callers[:3]))

rel = "engine/shared/library/sharedFile/src/linux/OsFile.cpp"
# The row is the file's include-block chain. It was found by line number (14) until the files lane's FILES-01/02/03
# landing added includes above it (now line 18); it is found by structure instead: the first #if chain of the file,
# whose __EMSCRIPTEN__ branch holds only #include lines and whose #else only defines EMSCRIPTEN_KEEPALIVE empty.
ls = lines(os.path.join(TREE, rel)); _bs = sorted(blocks(ls), key=lambda x: x["start"]); b = _bs[0] if _bs else None
ok = (not os.path.exists(os.path.join(HD, rel)) and b is not None and len(b["branches"]) == 2
      and "__EMSCRIPTEN__" in b["branches"][0][0]
      and all(code(x).startswith("#include <emscripten/") or code(x).startswith("#include <math.h>")
              for x in body(ls, b["branches"][0]) if code(x))
      and [code(x) for x in body(ls, b["branches"][1]) if code(x)] == ["#define EMSCRIPTEN_KEEPALIVE"])
emit("div-branch-build-plumbing-51e4b927950d", "na-wasm-only-file", ok,
     "%s is a port-only file (HD base has no src/linux/OsFile.cpp; native uses win32/OsFile.cpp); the #else only defines "
     "EMSCRIPTEN_KEEPALIVE empty for a non-Emscripten host build of the same file; the wasm build takes the "
     "__EMSCRIPTEN__ branch" % rel if ok else "unexpected shape")

lr = os.path.join(TREE, "engine/shared/library/sharedRegex/src/linux/RegexServices.h")
wr = os.path.join(TREE, "engine/shared/library/sharedRegex/src/win32/RegexServices.h")
strip = lambda p: [code(x) for x in lines(p) if code(x)]
ok = strip(lr) == strip(wr) and same_as_hd("engine/shared/library/sharedRegex/src/win32/RegexServices.h")
emit("div-branch-build-plumbing-96ece2689b21", "equal-forwarder", ok,
     "public RegexServices.h -> src/linux/RegexServices.h, whose code lines equal native src/win32/RegexServices.h "
     "(identical to HD base)" if ok else "linux and win32 RegexServices.h differ")

# regex allocator: the wasm wrapper compiles the native win32 RegexServices.cpp x64 branch
rx = os.path.join(TREE, "engine/shared/library/sharedRegex/src/linux/RegexServices.cpp")
okp, pre = em_pre(rx, os.environ.get("FU_INC_sharedRegex", "").split())
m = re.search(r"regexAllocate\s*\(\s*size_t\s+size\s*\)\s*\{(.*?)\}", pre, re.S)
x64 = bool(m) and re.search(r"MemoryManager::allocate\(size,\s*reinterpret_cast<uintptr_t>\(\(static_cast<void \*>\(0\)\)\),\s*false,\s*true\)", m.group(1))
naked = "localAllocate" in pre
mm = os.path.join(TREE, "engine/shared/library/sharedMemoryManager/src/shared/MemoryManager.cpp")
okm, mpre = em_pre(mm, os.environ.get("FU_INC_sharedMemoryManager", "").split())
am = re.search(r"void \* MemoryManager::allocate\(size_t size, MemoryManager::OwnerAddress owner, bool array, bool leakTest\)\s*\{(.*?)\n\}", mpre, re.S)
owner_dead = bool(am) and "setOwner" not in am.group(1) and "lookupAddress" not in am.group(1)
ok = okp and bool(x64) and not naked and okm and owner_dead and same_as_hd("engine/shared/library/sharedRegex/src/win32/RegexServices.cpp")
ev = ("wasm compiles native win32/RegexServices.cpp (identical to HD base) through src/linux/RegexServices.cpp with _M_X64 "
      "defined: preprocessed regexAllocate is the x64 body MemoryManager::allocate(size, owner, false, true) and no "
      "naked-asm localAllocate; the Release allocator (DO_TRACK 0) never stores or looks up the owner (preprocessed "
      "MemoryManager::allocate has no setOwner/lookupAddress), so the owner value 0 vs _ReturnAddress() changes nothing")
for rid, cls in (("div-branch-alter-5845c2396657", "equal-census-false-positive"), ("div-branch-build-plumbing-635ca1061f9e", "equal-census-false-positive"),
                 ("div-branch-build-plumbing-197a2f3d7180", "equal-owner-unused")):
    emit(rid, cls, ok, ev if ok else "pre=%s x64=%s naked=%s mm=%s owner_dead=%s" % (okp, bool(x64), naked, okm, owner_dead))

# ---------------------------------------------------------------- 5. using std::type_info (wasm-only, _MSC_VER < 1300)
for rid, rel, ln in (("div-branch-build-plumbing-16cbfad44008", "engine/shared/library/sharedMessageDispatch/src/shared/Transceiver.h", 164),
                     ("div-branch-build-plumbing-d12b3ccba6f7", "engine/shared/library/sharedObject/src/shared/object/AlterScheduler.cpp", 31)):
    ls = lines(os.path.join(TREE, rel)); b = chain_at(ls, ln)
    ok = b is not None and "_MSC_VER < 1300" in b["branches"][0][0] and len(b["branches"]) == 1 and \
         [code(x) for x in body(ls, b["branches"][0]) if code(x)] == ["using std::type_info;"] and same_as_hd(rel)
    emit(rid, "equal-using-declaration", ok,
         "%s:%d: the only wasm-side line is `using std::type_info;` (VC6-era guard: MSVC 1800 skips it, clang has no "
         "_MSC_VER); a using-declaration of the same std::type_info the native TU names, no code; file identical to HD base"
         % (rel, b["start"] + 1) if ok else "unexpected block")

# ---------------------------------------------------------------- 6. <float.h> for _finite/_isnan (native) vs std::isfinite/isnan
for rid, rel in (("div-branch-build-plumbing-2e738a0bcc27", "nextgen/GameFeelNextGen/EasingCurves.h"),
                 ("div-branch-build-plumbing-31dea8a859e6", "nextgen/WorldFxNextGen/WeatherSurfaceController.cpp"),
                 ("div-branch-build-plumbing-9e3a715eaded", "nextgen/WorldFxNextGen/ProjectedDecalManager.cpp"),
                 ("div-branch-build-plumbing-f2cebd5618dc", "nextgen/AnimationNextGen/SkeletonNextGenSolver.cpp")):
    ls = lines(os.path.join(TREE, rel)); bad = []; uses = 0
    for i, l in enumerate(ls):
        for fn, alt in (("_finite(", "std::isfinite("), ("_isnan(", "std::isnan(")):
            if fn in l and "std::" + fn[1:] not in l:
                uses += 1
                e = enclosing(ls, i)
                if not e or "_MSC_VER < 1900" not in e[1][0]: bad.append(i + 1); continue
                other = [x for br in e[0]["branches"] if br is not e[1] for x in body(ls, br)]
                if not any(alt in x for x in other): bad.append(i + 1)
    inc = [i for i, l in enumerate(ls) if re.match(r"\s*#\s*include\s*<float.h>", l)]
    ok = uses > 0 and not bad and inc and same_as_hd(rel)
    emit(rid, "equal-finite-test", ok,
         "%s: <float.h> only serves %d `_finite((double)v)`/`_isnan((double)v)` calls, each in a `_MSC_VER < 1900` branch "
         "whose other branch is std::isfinite/std::isnan on the same float; float->double widening is exact, so both "
         "classify every float identically; file identical to HD base" % (rel, uses) if ok else "bad lines %s" % bad[:5])

# ---------------------------------------------------------------- 7. <windows.h> includes whose every Win32 use is _WIN32-only
W32 = re.compile(r"\b(MoveFileEx\w*|MOVEFILE_\w+|LoadLibrary\w*|GetProcAddress|FreeLibrary|HMODULE|FARPROC|__stdcall|XInputSetStateFn|DWORD|WINAPI)\b")
for rid, rel, other in (("div-branch-build-plumbing-1b4d3e327213", "nextgen/UiNextGenHooks/NextGenOptionsBridge.cpp", "rename semantics: div-branch-alter-6b137374562a (nextgen_save_test)"),
                        ("div-branch-build-plumbing-3ef1edb814f2", "nextgen/GameFeelNextGen/XInputHaptics.cpp", "rumble: div-branch-alter-9b737464d6f1 (P11 xinputhaptics_test)")):
    ls = lines(os.path.join(TREE, rel)); bad = []; n = 0
    for i, l in enumerate(ls):
        if W32.search(code(l)):
            n += 1; e = enclosing(ls, i)
            if not e or "_WIN32" not in e[1][0] or e[1][0].startswith(("else", "elif")): bad.append(i + 1)
    ok = n > 0 and not bad and same_as_hd(rel)
    emit(rid, "na-include-only", ok, "%s: all %d Win32 API uses sit inside `#if defined(_WIN32)` branches, so the "
         "<windows.h> include serves only code wasm does not compile; the behaviour of those branches is its own row (%s); "
         "file identical to HD base" % (rel, n, other) if ok else "Win32 uses outside _WIN32 at %s" % bad[:5])

# ---------------------------------------------------------------- 8. DataLint message boxes: Debug-only on both sides
rel = "engine/client/library/clientGame/src/shared/core/Game.cpp"
for rid, needle in (("div-branch-skip-7b9813914219", "Invalid Rsp file specified"), ("div-branch-skip-194b24b8e630", "Bad response file specified")):
    verdict = []
    for root in (TREE, HD):
        ls = lines(os.path.join(root, rel))
        idx = [i for i, l in enumerate(ls) if needle in l]
        conds = []
        for i in idx:
            c, e = [], enclosing(ls, i)
            while e:
                c.append(e[1][0]); e = enclosing(ls, e[0]["start"])
            conds.append(c)
        verdict.append(bool(idx) and all(any(x.strip() in ("ifdef _DEBUG",) for x in c) for c in conds))
    ok = all(verdict)
    emit(rid, "na-debug-only", ok, "%s runDataLint: the `%s` MessageBox branch sits inside `#ifdef _DEBUG` in the tree and "
         "in the HD base; the native Release client (NDEBUG) compiles neither side" % (rel, needle) if ok else "tree/hd %s" % verdict)

# ---------------------------------------------------------------- 9. config rows
def gw_list(t, name, depth=0):
    m = re.search(r"(?<![A-Za-z0-9_$])" + re.escape(name) + r"\s*=\s*\[([^\]]*)\]", t, re.S)
    if not m or depth > 8: return None
    out = []
    for tok in re.finditer(r"'([^']+)'|\"([^\"]+)\"|\.\.\.\s*([A-Za-z_$][A-Za-z0-9_$]*)", m.group(1)):
        out += gw_list(t, tok.group(3), depth + 1) or [] if tok.group(3) else [tok.group(1) or tok.group(2)]
    return out
gt = read(GATEWAY); cfgs = gw_list(gt, "CFG_NAMES") or []; args = gw_list(gt, "NATIVE_ARGS") or []
keys = {}
for l in open(KEYS, encoding="utf-8", errors="replace"):
    p = l.rstrip("\n").split("\t")
    if p and p[0].startswith("cfg-"): keys[p[0]] = p
for rid in ("cfg-SharedFile/maxSearchPriority", "cfg-SharedFile/searchTree_", "cfg-ClientGame/Bloom/enable",
            "cfg-ClientSkeletalAnimation/lodBias", "cfg-ClientUserInterface/uiScalingFactor", "cfg-SharedUtility/WorldSnapshot/detailLevelBias"):
    row = keys.get(rid, [])
    f = next((x for x in row if re.fullmatch(r"(custom|remaster_gfx)\.cfg:\d+", x)), "")
    name = f.split(":")[0]
    ok = bool(name) and name in cfgs and "@" + name in args
    emit(rid, "honoured-gateway-delivers", ok,
         "the install value comes from %s; the gateway (%s) now delivers it (CFG_NAMES = STOCK + HD lists: %s) and passes "
         "@%s on the native command line (NATIVE_ARGS %s); the census row was generated by the pre-split CFG_NAMES regex "
         "(flywheel fixed census.py 12:07; a rerun on this tree marks it honoured)" % (f, os.path.relpath(GATEWAY, LAB), ",".join(cfgs), name, " ".join(args))
         if ok else "file=%r cfgs=%s args=%s" % (f, cfgs, args))
rel = "engine/shared/library/sharedLog/src/shared/LogManager.cpp"
mem = subprocess.run([LLVM_AR, "t", os.path.join(M, "build/current64/sharedLog.a")], capture_output=True, text=True).stdout
ok = same_as_hd(rel) and "LogManager.o" in mem
emit("cfg-SharedLog/_key", "equal-identical-reader", ok, "the [SharedLog] logTarget<N> reader (%s:271, sprintf key) is "
     "byte-identical to the HD base and linked (sharedLog.a LogManager.o): wasm reads exactly the keys native reads" % rel
     if ok else "not identical or not linked")
rel = "engine/shared/library/sharedObject/src/shared/object/Object.cpp"
v = []
for root in (TREE, HD):
    ls = lines(os.path.join(root, rel))
    defined0 = any(re.match(r"\s*#define\s+PROFILE_GETTRANSFORM_O2W\s+0\b", l) for l in ls)
    idx = [i for i, l in enumerate(ls) if '"debugReport"' in l]
    guarded = all((lambda e: e and "PROFILE_GETTRANSFORM_O2W == 1" in e[1][0])(enclosing(ls, i)) for i in idx)
    v.append(defined0 and bool(idx) and guarded)
ok = all(v)
emit("cfg-SharedObject/Object/debugReport", "na-dead-both", ok, "%s: the SharedObject/Object debugReport flag is registered "
     "only under `#if PROFILE_GETTRANSFORM_O2W == 1`, and both the tree and the HD base `#define PROFILE_GETTRANSFORM_O2W 0`: "
     "neither client reads the key" % rel if ok else "tree/hd %s" % v)

# ---------------------------------------------------------------- 10. video capture libraries (32-bit only, dead on native x64)
def ar_members(path):
    data = open(path, "rb").read(); out = []; i = 8
    while i + 60 <= len(data):
        hdr = data[i:i + 60]; size = int(hdr[48:58].decode().strip()); out.append((hdr[:16].decode(errors="replace").strip(), data[i + 60:i + 60 + size]))
        i += 60 + size + (size & 1)
    return out
def machines(path):
    ms = set()
    for name, b in ar_members(path):
        if name.startswith("/") and name.rstrip("/") in ("", "/"): continue   # linker/longname members
        if len(b) >= 20 and b[:4] == b"\x00\x00\xff\xff": ms.add(struct.unpack_from("<H", b, 6)[0])          # import object
        elif len(b) >= 2: ms.add(struct.unpack_from("<H", b, 0)[0])                                          # COFF object
    return ms
link = next((l for l in open(NATIVE_LOG, errors="replace") if "link.exe" in l.lower() and "SwgClient" in l and "/OUT:" in l), "")
exe = open(EXE, "rb").read()
pe = struct.unpack_from("<I", exe, 0x3c)[0]; exe_machine = struct.unpack_from("<H", exe, pe + 4)[0]
imports = subprocess.run([os.path.expanduser(os.path.expandvars("${EMSDK}/upstream/bin/llvm-readobj")), "--coff-imports", EXE], capture_output=True, text=True).stdout
dlls = sorted(set(re.findall(r"Name: (\S+\.(?:dll|flt|DLL))", imports)))
calls = []
for rel in ("engine/client/library/clientGame/src/shared/core/Game.cpp", "engine/client/library/clientAudio/src/win32/Audio.cpp"):
    ls = lines(os.path.join(HD, rel))
    for i, l in enumerate(ls):
        if re.search(r"\b(VideoCapture|AudioCapture|SwgVideoCapture|SwgAudioCapture)\b", l):
            e, c = enclosing(ls, i), []
            while e: c.append(e[1][0].strip()); e = enclosing(ls, e[0]["start"])
            calls.append((rel, i + 1, "if 0" in c))
VIDEO = {"com-link-diff-111300b013d6": ("AudioCapture.lib", "AudioCapture"), "com-link-diff-211c051a3392": ("ImageCapture_release.lib", "ImageCapture"),
         "com-link-diff-39753e8ec715": ("CaptureCommon_release.lib", "CaptureCommon"), "com-link-diff-b91882598348": ("VideoCapture_release.lib", "VideoCapture")}
for rid, (lib, d) in VIDEO.items():
    path = os.path.join(UP, "external/3rd/library/videocapture", d, "lib/win32", lib)
    copies = subprocess.run(["find", UP, HD, "-iname", lib], capture_output=True, text=True).stdout.split()
    ms = machines(path) if os.path.isfile(path) else set()
    strings = [s for s in (b"VideoCapture", b"ImageCapture", b"AudioCapture", b"CaptureCommon", b"VideoCaptureOutput") if s in exe or s.decode().encode("utf-16-le") in exe]
    ok = (re.search(r"(?<![\w.])" + re.escape(lib) + r"(?![\w.])", link) is not None and ms == {0x14c} and exe_machine == 0x8664
          and all(c.replace(HD, UP) == path or "/lib/win32/" in c for c in copies) and not strings
          and not any("capture" in x.lower() or x.lower().endswith(".flt") for x in dlls) and calls and all(c[2] for c in calls))
    emit(rid, "na-32bit-only", ok,
         "native link line lists %s, but its only copy (%s, %d member(s)) is IMAGE_FILE_MACHINE_I386 (0x14c) objects/imports "
         "and SwgClient_r.exe is AMD64 (0x%x): link.exe cannot take a single member from it; the shipped exe imports only "
         "%s (no capture DLL/.flt) and holds no capture strings; every VideoCapture/AudioCapture use in the HD base "
         "(%d sites in Game.cpp/Audio.cpp) is under `#if 0`. Native x64 has no video capture, so wasm64 lacking it is parity"
         % (lib, os.path.relpath(path, UP), len(ar_members(path)), exe_machine, ",".join(dlls), len(calls))
         if ok else "machines=%s exe=%x strings=%s copies=%s calls=%s" % (ms, exe_machine, strings, copies[:3], [c for c in calls if not c[2]][:3]))

# ---------------------------------------------------------------- 10b. ProfilerTimer: native rdtsc path is off in the shipped config
def codelines(path): return [re.sub(r"\s+$", "", re.sub(r"//.*", "", l)) for l in lines(path) if re.sub(r"//.*", "", l).strip()]
import difflib
nat = codelines(os.path.join(HD, "engine/shared/library/sharedDebug/src/win32/ProfilerTimer.cpp"))
was = codelines(os.path.join(TREE, "engine/shared/library/sharedDebug/src/linux/ProfilerTimer.cpp"))
changed = [l for l in difflib.unified_diff(nat, was, lineterm="", n=0) if l[:1] in "+-" and not l.startswith(("+++", "---"))]
allowed = re.compile(r"^[+-]\s*(#include \"shared[dD]ebug/(FirstSharedDebug|ProfilerTimer|DebugFlags)\.h\"|#include \"sharedFoundation/WindowsWrapper\.h\"|"
                     r"#if defined\(_M_X64\)|#include <intrin\.h>|#else|#endif|return static_cast<__int64>\(__rdtsc\(\)\);|"
                     r"static __int64 __declspec\(naked\) __stdcall readTimeStampCounter\(\)|\{|\}|__asm|rdtsc;|ret;|"
                     r"__int64 counter;|IGNORE_RETURN\(QueryPerformanceCounter\(reinterpret_cast<LARGE_INTEGER \*>\(&counter\)\)\);|return counter;)\s*$")
stray = [l for l in changed if not allowed.match(l)]
row = keys.get("cfg-SharedDebug/Profiler/useRdtsc", [])
unset = bool(row) and not any(re.fullmatch(r"[\w.]+\.cfg:\d+", x) for x in row)
ok = not stray and unset
emit("com-tu-diff-de95e074f41a", "equal-default-path", ok,
     "src/linux/ProfilerTimer.cpp is native win32/ProfilerTimer.cpp (HD base) except include spelling and the body of "
     "readTimeStampCounter (QPC instead of rdtsc; %d changed code lines, all in that set); the rdtsc reader runs only when "
     "[SharedDebug/Profiler] useRdtsc is set, and no shipped HD cfg sets it (config census: no install value), so both "
     "clients time with QueryPerformanceCounter; getCalibratedTime calibrates against QPC either way" % len(changed)
     if ok else "stray diff %s useRdtsc-unset=%s" % (stray[:4], unset))

# ---------------------------------------------------------------- 11. files-lane wasm64 tests (fixes landed after this freeze)
def test_rows(rids, out, name, sources, what):
    # flywheel/prove.sh (runner app: run-wasm64.sh runs these three scripts) harvests logs/wasm64-tests/<name>.out into
    # this tree's proof slot (flywheel/slot.py) with a `# flywheel-proof tree=<tree>` header; the old per-script
    # logs/wasm64-tests/<out>/ copies are ad-hoc runs and no longer count. The log must name this exact tree AND be newer
    # than the live sources.
    p = slot.resolve(os.path.join(TESTLOG, name + ".out"), os.path.basename(TREE.rstrip("/")))
    if not os.path.isfile(p):
        for rid in rids: emit(rid, "fixed-tested", False, "no " + p)
        return
    t = read(p); passed = re.search(r"^%s: (\d+) checks, 0 failures" % name, t, re.M)
    stamped = slot.stamped(p, os.path.basename(TREE.rstrip("/")))
    fresh = all(os.path.getmtime(p) > os.path.getmtime(s) for s in sources)
    ok = bool(passed) and "FAIL" not in t and fresh and stamped
    shas = ", ".join("%s %s" % (os.path.relpath(s, M), sha(s)[:12]) for s in sources)
    for rid in rids:
        emit(rid, "fixed-tested", ok, "%s; %s: %s checks, 0 failures, run after the sources (%s)" % (what, os.path.relpath(p, M), passed.group(1), shas)
             if ok else "pass=%s fresh=%s stamped(tree %s)=%s" % (bool(passed), fresh, os.path.basename(TREE.rstrip("/")), stamped))
osf = os.path.join(M, "platform/engine/shared/library/sharedFile/src/linux/OsFile.cpp")
test_rows(["div-stub-trap-06c0dece9cb2", "div-stub-trap-5a164ddefb9e", "div-stub-trap-a117bcbf4f23", "div-stub-trap-b54843b53225",
           "div-stub-trap-6c171978402e", "div-stub-trap-7f23a6ce3a27"], "osfile_errors", "osfile_errors_test",
          [osf, os.path.join(M, "platform/engine/shared/library/sharedFile/src/linux/OsFile.h"), os.path.join(M, "app/tests/osfile_errors_test.cpp")],
          "OsFile.cpp has no abort(): read failures take native's path (error 998 -> WARNING + 0; else FATAL with native's "
          "FileStreamerThread::processRead message), Release negative seek keeps the pointer, index via operator new" if "abort();" not in read(osf) else "abort() still present")
cu = os.path.join(M, "patches/engine/shared/library/sharedCollision/src/shared/core/CollisionUtils.cpp")
test_rows(["div-branch-alter-b7cd2345a3fc", "div-branch-build-plumbing-064f10234fc8"], "collision_twist", "collision_twist_test",
          [cu, os.path.join(M, "app/tests/collision_twist_test.cpp")],
          "patches/ CollisionUtils.cpp makes wasm compile native's x64 faster_normalize (_mm_sqrt_ss); TestLineTwist4 equals the native formula on every pair")
test_rows(["div-branch-alter-6b137374562a"], "nextgen_save", "nextgen_save_test",
          [os.path.join(M, "app/tests/nextgen_save_test.cpp"), os.path.join(M, "platform/wasm/userfs/library_swg_userfs.js")],
          "native HD unit test test_options_persistence passes unchanged in the SWGUSERFS game folder; rename replaces the "
          "target (also a case variant), leaves no .tmp, OsFile sees the new bytes at once; durability = userfs write-through")

print("fu_check: %d checks, %d failures" % (len(results), results.count(False)))
sys.exit(0 if all(results) else 1)

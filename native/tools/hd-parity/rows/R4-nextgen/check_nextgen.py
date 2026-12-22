#!/usr/bin/env python3
"""check r4-nextgen-units (R4-nextgen row worker): recompute the classification of the 5 NextGen TU rows from the tree.

For CameraDynamics, CosmeticHitStop, TraumaCameraShake, XInputHaptics (clientObject) and SkeletonNextGenSolver
(clientSkeletalAnimation) it verifies, and fails (reopening the rows) if any of it stops being true:
  1. relocation is a pure forwarder: the platform file and the frozen-tree file under src/linux contain only comments
     plus exactly one #include that resolves to the native nextgen/<dir>/<unit>.cpp, byte-identical (sha256) to the spec;
  2. every preprocessor condition in the unit and its local headers ("..." includes, transitively) evaluates the same
     for native x64 HD (MSVC 12.0 / VS2013: _MSC_VER=1800, _WIN32, _M_X64, plus the /D list of the unit's CL line in the
     native build log) and wasm64 (flags.sh DEFS, clang/emscripten predefines), EXCEPT pinned, justified blocks:
       - `_MSC_VER < 1900` CRT-spelling blocks (_finite/_isnan vs std::isfinite/std::isnan; equal for every float);
         the text of each such block is pinned by sha256, so any edit reopens;
       - XInputHaptics `_WIN32` blocks (XInput DLL load, XInputSetState, FreeLibrary): pinned likewise, and accepted
         only while they are unreachable on native: nothing in the native source calls XInputHaptics::initialize()
         except GameFeelNextGenWireBridge::initialize(), and nothing calls that;
  3. the wasm64 unit tests that run the native HD unit tests against the published objects pass and are fresh:
     logs/wasm64-tests/gamefeel_test.out and animation_nextgen_test.out ("<name>: N checks, 0 failures"), newer than
     the unit sources, the native tests and app/tests/<name>.cpp.
Usage: check_nextgen.py [frozen-tree]   (default: tree named in build/current64/BUILDINFO). Prints one line per finding
and a final "r4-nextgen-units: N checks, F failures".
"""
import sys; sys.dont_write_bytecode = True
import hashlib, os, re

M = os.path.expandvars("${SWG_PORT_ROOT}")
SPEC = os.path.expandvars("${SWG_NEXTGEN_SRC}")
NATIVE_LOG = os.path.expandvars("${SWG_LAB}/evidence/akhd-stack/pass44/wasm/qualification/desktop/reference/verified/build.log")
UNITS = {  # unit -> (library, nextgen dir, wasm test)
    "CameraDynamics": ("clientObject", "GameFeelNextGen", "gamefeel_test"),
    "CosmeticHitStop": ("clientObject", "GameFeelNextGen", "gamefeel_test"),
    "TraumaCameraShake": ("clientObject", "GameFeelNextGen", "gamefeel_test"),
    "XInputHaptics": ("clientObject", "GameFeelNextGen", "gamefeel_test"),
    "SkeletonNextGenSolver": ("clientSkeletalAnimation", "AnimationNextGen", "animation_nextgen_test"),
}
NATIVE_TESTS = {"gamefeel_test": SPEC + "/nextgen/GameFeelNextGen/tests/test_gamefeel_smoke.cpp",
                "animation_nextgen_test": SPEC + "/nextgen/AnimationNextGen/tests/test_animation_nextgen.cpp"}
# Pinned divergent blocks: (file basename, sha256 of the block text from its #if line to its #endif line inclusive).
PINNED = {
    "EasingCurves.h": {"_MSC_VER"},
    "SkeletonNextGenSolver.cpp": {"_MSC_VER"},
    "XInputHaptics.cpp": {"_WIN32"},
}
PIN_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "nextgen-pins.tsv")

checks = failures = 0
RESULTS = []
ROW_IDS = {"CameraDynamics": "com-tu-diff-af421adefca3", "CosmeticHitStop": "com-tu-diff-571755430f2c",
           "TraumaCameraShake": "com-tu-diff-1954c399c2fb", "XInputHaptics": "com-tu-diff-80917083606d",
           "SkeletonNextGenSolver": "com-tu-diff-ee7406913b5e"}
def ok(cond, msg):
    global checks, failures
    RESULTS.append((cond, msg))
    checks += 1
    if not cond:
        failures += 1
    print(("ok   " if cond else "FAIL ") + msg)
    return cond

def sha(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()

def strip_comments(t):
    t = re.sub(r"/\*.*?\*/", "", t, flags=re.S)
    return re.sub(r"//[^\n]*", "", t)

# ---------------------------------------------------------------- defines
def native_defines(unit):
    d = {"_MSC_VER": 1800, "_WIN32": 1, "_WIN64": 1, "_M_X64": 100, "_M_AMD64": 100, "__cplusplus": 199711, "_CPPUNWIND": 1}
    line = next((l for l in open(NATIVE_LOG, errors="replace") if "CL.exe" in l and "\\" + unit + ".cpp" in l), None)
    if not line:
        return None
    for m in re.finditer(r"/D\s+(\w+)(?:=(\S+))?", line):
        v = m.group(2) or "1"
        d[m.group(1)] = int(v) if v.lstrip("-").isdigit() else 1
    return d

def wasm_defines():
    d = {"__EMSCRIPTEN__": 1, "__clang__": 1, "__GNUC__": 4, "__wasm__": 1, "__wasm64__": 1, "__cplusplus": 201402,
         "__LP64__": 1, "__EXCEPTIONS": 1}
    flags = open(M + "/flags.sh").read()
    for m in re.finditer(r"-D(\w+)(?:=(\w+))?", " ".join(re.findall(r'^DEFS="([^"]*)"', flags, re.M))):
        d[m.group(1)] = int(m.group(2) or "1") if (m.group(2) or "1").isdigit() else 1
    for m in re.finditer(r'DEFS="\$DEFS ([^"]*)"', flags):
        for mm in re.finditer(r"-D(\w+)(?:=(\w+))?", m.group(1)):
            d[mm.group(1)] = int(mm.group(2) or "1") if (mm.group(2) or "1").isdigit() else 1
    return d

def evaluate(expr, defs):
    """Evaluate a #if expression with the given defines (undefined -> 0)."""
    e = re.sub(r"defined\s*\(\s*(\w+)\s*\)|defined\s+(\w+)", lambda m: "1" if (m.group(1) or m.group(2)) in defs else "0", expr)
    e = re.sub(r"\b([A-Za-z_]\w*)\b", lambda m: str(defs.get(m.group(1), 0)), e)
    e = e.replace("&&", " and ").replace("||", " or ")
    e = re.sub(r"!(?!=)", " not ", e)
    e = re.sub(r"(\d+)[uUlL]+", r"\1", e)
    return bool(eval(e, {"__builtins__": {}}))

def conditionals(path):
    """Yield (kind, expr, start_line, end_line, block_text) for each top-level-or-nested #if/#ifdef/#ifndef/#elif group."""
    lines = open(path, errors="replace").read().split("\n")
    stack, out = [], []
    for i, l in enumerate(lines):
        m = re.match(r"\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b(.*)", l)
        if not m:
            continue
        k, rest = m.group(1), strip_comments(m.group(2)).strip()
        if k in ("if", "ifdef", "ifndef"):
            expr = rest if k == "if" else (("defined(%s)" if k == "ifdef" else "!defined(%s)") % rest)
            stack.append([i, [expr]])
        elif k == "elif":
            stack[-1][1].append(rest)
        elif k == "endif" and stack:
            s, exprs = stack.pop()
            out.append((exprs, s, i, "\n".join(lines[s:i + 1])))
    return out

def local_closure(path, seen=None):
    seen = seen if seen is not None else []
    if path in seen or not os.path.isfile(path):
        return seen
    seen.append(path)
    for inc in re.findall(r'^\s*#\s*include\s+"([^"]+)"', open(path, errors="replace").read(), re.M):
        local_closure(os.path.normpath(os.path.join(os.path.dirname(path), inc)), seen)
    return seen

# ---------------------------------------------------------------- main
def main():
    tree = sys.argv[1] if len(sys.argv) > 1 else os.path.join(M, ".src-trees", next(
        l.split("=", 1)[1].strip() for l in open(M + "/build/current64/BUILDINFO") if l.startswith("tree=")))
    pins = {}
    if os.path.isfile(PIN_FILE):
        for l in open(PIN_FILE):
            if l.strip() and not l.startswith("#"):
                f, h, why = l.rstrip("\n").split("\t", 2)
                pins.setdefault(f, {})[h] = why
    wdefs = wasm_defines()
    unit_files = []
    for unit, (lib, ngdir, test) in UNITS.items():
        native = f"{SPEC}/nextgen/{ngdir}/{unit}.cpp"
        unit_files.append(native)
        # 1. forwarders
        for side, fwd in (("platform", f"{M}/platform/engine/client/library/{lib}/src/linux/{unit}.cpp"),
                          ("frozen", f"{tree}/engine/client/library/{lib}/src/linux/{unit}.cpp")):
            if not ok(os.path.isfile(fwd), f"{unit}: {side} forwarder exists ({fwd})"):
                continue
            body = strip_comments(open(fwd, errors="replace").read()).split()
            incs = re.findall(r'#\s*include\s*"([^"]+)"', strip_comments(open(fwd, errors="replace").read()))
            ok(len(incs) == 1 and body == ["#include", '"' + incs[0] + '"'], f"{unit}: {side} forwarder is exactly one #include")
            # the platform file is laid over the tree at the same relative path, so resolve its include from there
            at = fwd if side == "frozen" else f"{tree}/engine/client/library/{lib}/src/linux/{unit}.cpp"
            tgt = os.path.normpath(os.path.join(os.path.dirname(at), incs[0])) if incs else ""
            want = os.path.normpath(f"{tree}/nextgen/{ngdir}/{unit}.cpp") if side == "frozen" else None
            if side == "frozen":
                ok(tgt == want, f"{unit}: frozen forwarder includes nextgen/{ngdir}/{unit}.cpp")
            ok(os.path.isfile(tgt) and sha(tgt) == sha(native), f"{unit}: {side} included TU is byte-identical to native ({sha(native)[:12]})")
        # frozen tree headers the unit includes are byte-identical to native too
        for p in local_closure(native)[1:]:
            fp = os.path.join(tree, os.path.relpath(p, SPEC))
            ok(os.path.isfile(fp) and sha(fp) == sha(p), f"{unit}: frozen {os.path.relpath(p, SPEC)} byte-identical to native")
        # 2. preprocessor conditions
        ndefs = native_defines(unit)
        if not ok(ndefs is not None, f"{unit}: native CL line found in build log"):
            continue
        for p in local_closure(native):
            for exprs, s, e, text in conditionals(p):
                if exprs and re.match(r"!defined\(INCLUDED_\w+\)$", exprs[0].replace(" ", "")):
                    continue  # include guard
                nv = [evaluate(x, ndefs) for x in exprs]
                wv = [evaluate(x, wdefs) for x in exprs]
                tag = f"{os.path.basename(p)}:{s + 1}-{e + 1} #if {' / #elif '.join(exprs)}"
                if nv == wv:
                    ok(True, f"{unit}: {tag}: same branch native/wasm64")
                    continue
                macros = {m for x in exprs for m in re.findall(r"\b[A-Za-z_]\w*\b", x)} - {"defined"}
                allowed = PINNED.get(os.path.basename(p), set())
                h = hashlib.sha256(text.encode()).hexdigest()
                ok(macros <= allowed and h in pins.get(os.path.basename(p), {}),
                   f"{unit}: {tag}: differs native/wasm64; pinned {h[:12]}: {pins.get(os.path.basename(p), {}).get(h, 'NOT PINNED')}")
    # XInputHaptics reachability on native
    callers = []
    for dp, _, ns in os.walk(SPEC):
        if "/tests" in dp or "/.git" in dp:
            continue
        for n in ns:
            if n.endswith((".cpp", ".h", ".inl", ".hpp")):
                p = os.path.join(dp, n)
                try:
                    t = strip_comments(open(p, errors="replace").read())
                except OSError:
                    continue
                if re.search(r"GameFeelNextGenWireBridge::instance\(\)\s*\.\s*initialize\b|getHaptics\(\)\s*\.\s*initialize\b", t):
                    callers.append(p)
                if n != "GameFeelNextGenWire.h" and "GameFeelWireConfig" in t:   # bridge initialize() takes one
                    callers.append(p)
                if n not in ("GameFeelNextGenWire.h", "XInputHaptics.cpp", "XInputHaptics.h") and re.search(r"XInputHaptics", t) and re.search(r"\.\s*initialize\s*\(\s*\)", t):
                    callers.append(p)
    ok(not callers, "XInputHaptics: no native caller of bridge initialize() or XInputHaptics::initialize() "
                    "(XInput is never loaded on native x64 HD)" + (": " + ", ".join(callers) if callers else ""))
    wire = open(SPEC + "/nextgen/Wave3Integration/GameFeelNextGenWire.h").read()
    ok(len(re.findall(r"m_haptics\.initialize\(\)", wire)) == 1, "XInputHaptics: GameFeelNextGenWire.h has its single initialize() call inside bridge initialize()")
    # 3. tests
    for test in sorted({v[2] for v in UNITS.values()}):
        sys.path.insert(0, M + "/flywheel"); import slot   # this tree's proof slot (flywheel/slot.py)
        log = slot.resolve(f"{M}/logs/wasm64-tests/{test}.out", os.path.basename(os.path.realpath(tree)))
        srcs = [f"{M}/app/tests/{test}.cpp", NATIVE_TESTS[test]] + [f for f in unit_files if UNITS[os.path.basename(f)[:-4]][2] == test]
        srcs += [f"{M}/build/current64/{UNITS[os.path.basename(f)[:-4]][0]}.a" for f in unit_files if UNITS[os.path.basename(f)[:-4]][2] == test]
        txt = open(log, errors="replace").read() if os.path.isfile(log) else ""
        ok(re.search(rf"^{test}: [1-9]\d* checks, 0 failures$", txt, re.M) is not None and "FAIL" not in txt, f"{test}: log passes")
        stale = [s for s in srcs if os.path.isfile(log) and os.path.getmtime(s) > os.path.getmtime(log)]
        ok(os.path.isfile(log) and not stale, f"{test}: log newer than {len(srcs)} inputs" + (" (stale vs " + ", ".join(stale) + ")" if stale else ""))
    # Per-row verdict: a row passes only if every finding about its unit (and its unit test) passed.
    for unit, rid in ROW_IDS.items():
        mine = [c for c, m in RESULTS if m.startswith(unit + ":") or m.startswith(UNITS[unit][2] + ":")]
        print(f"row {rid} {unit} {'ok' if mine and all(mine) else 'FAIL'} ({len(mine)} findings)")
    print(f"r4-nextgen-units: {checks} checks, {failures} failures")
    return 1 if failures else 0

if __name__ == "__main__":
    sys.exit(main())

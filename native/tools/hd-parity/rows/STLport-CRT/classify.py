#!/usr/bin/env python3
"""STLport/CRT lane row classifier. usage: classify.py <frozen-tree> <live-wasm64.json> <live-native.json> <noinclude.txt>

Prints one line per backlog row: `ok <id> <class> <reason>` or `FAIL <id> <reason>`. Exit 0 iff no FAIL.
Classes:
  dead-both          the flagged code is compiled by neither build (liveness maps).
  dead-wasm          wasm64 never compiles the flagged code; what it compiles instead is named in the reason.
  native-equivalent  source byte-identical to nextgen stlport453 and compiled by both builds (same branch),
                     or a hand-read difference with the same observable behaviour (reason says why).
  config-layer       compiler-selection plumbing (stl_msvc.h natively, stl_emscripten.h on wasm) whose resulting
                     configuration is read and named in the reason.
Rows whose automatic evidence disagrees with the hand table FAIL, so the check cannot go stale silently.
"""
import json, os, re, sys

H = os.path.expandvars("${SWG_PORT_ROOT}/logs/hd-parity")
M = os.path.expandvars("${SWG_PORT_ROOT}")
NG = os.path.expandvars("${SWG_NEXTGEN_SRC}/external/3rd/library/stlport453/stlport")
sys.path.insert(0, H)
import ratchet  # noqa: E402

tree, wj, nj, noinc = sys.argv[1:5]
W = json.load(open(wj)); N = json.load(open(nj))
NOINC = open(noinc).read()
SCOPE = re.compile(r"^(stlport-include/|master:stlport/stlport/|wasm/win32/include/)")
DIR = re.compile(r"^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b")


def rel(path):
    if path.startswith("stlport-include/"):
        return path[len("stlport-include/"):]
    if path.startswith("master:stlport/stlport/"):
        return path[len("master:stlport/stlport/"):]
    return None


def wfile(path):
    if path.startswith("master:"):
        return os.path.join(M, path[len("master:"):])
    return os.path.join(tree, path)


def chain(lines, start):
    """Directive lines of the #if chain starting at `start` (1-based): [if, elif..., else?], endif."""
    out, depth, cont = [start], 0, False
    for i in range(start - 1, len(lines)):
        ln = i + 1
        m = None if cont else DIR.match(lines[i])
        cont = lines[i].rstrip().endswith("\\")
        if not m:
            continue
        k = m.group(1)
        if k in ("if", "ifdef", "ifndef"):
            depth += 1
        elif k == "endif":
            depth -= 1
            if depth == 0:
                return out, ln
        elif depth == 1 and k in ("elif", "else"):
            out.append(ln)
    return out, None


def chain_state(live, f, heads):
    d = live.get(f)
    if not d:
        return "not-included", None
    taken = [h for h in heads if h in d["taken"]]
    if heads[0] not in d["reached"] and not taken:
        return "not-reached", None
    return "reached", taken


def lines_live(live, f, a, b):
    d = live.get(f)
    return bool(d) and any(a <= x <= b for x in d["lines"])


# ---------------------------------------------------------------- hand table (hand.py)
# id -> (class, reason, assertion); assertion = (relfile-in-tree, regex) must match, or None.
HAND = {}
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "hand.py")).read(), {"HAND": HAND, "NOINC": NOINC})

# ---------------------------------------------------------------- rows
mine = {}
for r in ratchet.read_tsv(os.path.join(H, "backlog.tsv")):
    if r.get("owner") == "P13-system" and SCOPE.match(r.get("path", "")) and r.get("id", "").startswith("div-"):
        mine[r["id"]] = r
div = ratchet.normalize(ratchet.read_tsv(os.path.join(H, "divergence", "rows.tsv")))
seen, info = {}, {}
for r in div:
    i = ratchet.make_id("divergence", r, seen)
    if i in mine or i in HAND:
        info[i] = r
fails = 0
for i in sorted(set(mine) | set(HAND)):
    r = info.get(i)
    if not r:
        print(f"FAIL {i} not in divergence/rows.tsv (row moved or vanished; re-map)"); fails += 1; continue
    path, line, cat = r["path"], int(r.get("line") or 0), r["category"]
    f = rel(path)
    wpath = wfile(path)
    wl = open(wpath, encoding="latin-1").read().split("\n")
    ident = f is not None and os.path.isfile(os.path.join(NG, f)) and \
        open(os.path.join(NG, f), "rb").read() == open(wpath, "rb").read()
    if path.startswith("master:") and f and \
            open(wpath, "rb").read() != open(os.path.join(tree, "stlport-include", f), "rb").read():
        print(f"FAIL {i} master copy of {f} differs from the frozen stlport-include copy (freeze it first)"); fails += 1
        continue
    auto = None
    if f and r["part"] == "stub" and re.match(r"^\s*#", wl[line - 1] if 0 < line <= len(wl) else ""):
        auto = ("REVIEW", f"{f}:{line} is a preprocessor line (no -E output); read by hand")
    elif f and r["part"] == "stub":
        lw, ln = lines_live(W, f, line, line), lines_live(N, f, line, line)
        if not lw and not ln:
            auto = ("dead-both", f"{f}:{line} compiled by neither build")
        elif not lw:
            auto = ("dead-wasm", f"{f}:{line} not compiled by wasm64 (native compiles it)")
        elif ident and ln:
            auto = ("native-equivalent", f"{f}:{line} identical to nextgen stlport453 and compiled by both builds")
        else:
            auto = ("REVIEW", f"{f}:{line} live wasm={lw} native={ln} identical={ident}")
    elif f and r["part"] == "branch":
        heads, end = chain(wl, line)
        sw, tw = chain_state(W, f, heads)
        sn, tn = chain_state(N, f, heads) if ident else ("file-differs", None)
        if sw != "reached" and sn in ("not-included", "not-reached"):
            auto = ("dead-both", f"{f}:{line} chain reached by neither build (wasm {sw}, native {sn})")
        elif sw != "reached":
            auto = ("dead-wasm", f"{f}:{line} chain {sw} in wasm64; native {sn} takes {tn}")
        elif sn == "reached" and tw == tn:
            auto = ("native-equivalent", f"{f}:{line} both builds take block {tw} (identical file)")
        else:
            auto = ("REVIEW", f"{f}:{line} wasm {sw} takes {tw}; native {sn} takes {tn}")
    h = HAND.get(i)
    if h:
        cls, why, chk = h
        if chk:
            cf, rx = chk
            text = NOINC if cf == "@facts" else \
                open(cf if cf.startswith("/") else os.path.join(tree, cf), encoding="latin-1").read()
            if not re.search(rx, text, re.M):
                print(f"FAIL {i} hand assertion no longer holds: /{rx}/ in {cf}"); fails += 1; continue
        if auto and auto[0] != "REVIEW" and auto[0] != cls:
            print(f"FAIL {i} hand class {cls} disagrees with automatic {auto[0]}: {auto[1]}"); fails += 1; continue
        print(f"ok {i} {cls} {why}" + (f" [auto: {auto[1]}]" if auto else ""))
    elif auto and auto[0] != "REVIEW":
        print(f"ok {i} {auto[0]} {auto[1]}")
    else:
        print(f"FAIL {i} needs a hand reading: {cat} {auto[1] if auto else path + ':' + str(line)}"); fails += 1
sys.exit(1 if fails else 0)

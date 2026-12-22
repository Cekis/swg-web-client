#!/usr/bin/env python3
"""R2-game row check: recompute, from a frozen wasm64 tree, whether each R2-game compile row differs from native x64 HD
only for ABI/conformance reasons (class abi-only), is byte-identical (identical) or is a PCH-only unit (pch-only).

usage: portdiff.py [<frozen tree>]      (default: newest master/.src-trees/wasm64-*)
Writes one line per row to stdout:  "ok <row-id> <class> <path>"  or  "FAIL <row-id> <path>: <reason>".
checks.tsv registers one check per row (pass_regex "^ok <row-id> "), so a change to either side reopens that row only.

Native HD content: native_src/<path> must hash to the 7e1a2185 overlay entry (enhanced/src.sha); otherwise the row
needs the HD rebase and FAILs here. wasm64 content: <tree>/<path> (a symlink to upstream or a materialized
patches/platform copy).

The wasm text is normalized by these rules only, each of which keeps native x64 behaviour:
  F1 the canonical SWG_W64_FMT block (defines + #line) is removed; SWG_W64_FMT(T,x), SWG_W64_FMTL(T,N,x) and
     SWG_W64_FMTP(T,x) are unwrapped to x. On wasm64 they pass the value native x64 passes at the width the format
     reads (NOTES.md "printf argument fixes"); behaviour = native.
  F2 "#line N" lines are removed (they restore native __LINE__ after an inserted block).
  T1 an inserted "template<>" (explicit-specialization syntax clang requires; MSVC accepts it implicitly).
  T2 an inserted "typename" (dependent type name; MSVC has no two-phase lookup).
  T3 an inserted "= 0" / "= NULL" on a line that also inserted template<>: an explicit specialization of a static
     data member needs an initializer to be a definition in clang; native zero-initializes static storage.
  L  per-file literal rewrites listed in LITERAL below (wasm text -> native text), each with its reason.
Comments are ignored. Anything else that differs FAILs the row.
"""
import csv, glob, hashlib, io, os, re, sys, difflib
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
import shared_native  # noqa: E402  (logs/hd-parity/shared_native.py)

H = os.path.dirname(os.path.abspath(__file__))
HP = os.path.dirname(os.path.dirname(H))                                  # logs/hd-parity
M = os.path.dirname(os.path.dirname(HP))
NATIVE_SRC = os.path.expandvars("${SWG_NEXTGEN_SRC}")
NATIVE_SHA = os.path.expandvars("${SWG_LAB}/evidence/akhd-stack/pass44/wasm/qualification/desktop/reference/enhanced/src.sha")

LITERAL = {
    "engine/client/library/clientGame/src/shared/core/ClientExpertiseManager.cpp": [
        ("return static_cast<char const *>(0);", "return false;",
         "MSVC converts false to a null char const* for the std::string return; same constructor call")],
    "engine/client/library/clientSkeletalAnimation/src/shared/debug/SkeletalAnimationDebugging.cpp": [
        ("s_focusObject = 0;", "s_focusObject = false;", "pointer = false is a null pointer on MSVC")],
    "engine/shared/library/sharedGame/src/shared/core/GameScheduler.cpp": [
        ("s_scheduler = 0;", "s_scheduler = false;", "pointer = false is a null pointer on MSVC")],
    "engine/shared/library/sharedGame/src/shared/quest/PlayerQuestData.cpp": [
        ("#if defined(__wasm64__) // wasm64 (LP64): c.key is uint32; natively %lu stores 32 bits, here it would store 64 (overrun)\n"
         "\t\t\t\tint const numScanned = sscanf(temp,\"%u %hi %hi %s\", &c.key, &activeTasks, &completedTasks, giver);\n"
         "#else\n"
         "\t\t\t\tint const numScanned = sscanf(temp,\"%lu %hi %hi %s\", &c.key, &activeTasks, &completedTasks, giver);\n"
         "#endif\n",
         "\t\t\t\tint const numScanned = sscanf(temp,\"%lu %hi %hi %s\", &c.key, &activeTasks, &completedTasks, giver);\n",
         "LLP64 %lu stores 32 bits into the uint32 key; LP64 needs %u for the same 32-bit store")],
}

FMT_BLOCK = re.compile(
    r"#ifndef SWG_W64_FMT\n// wasm64 \(LP64\): printf-family arguments.*?\n#endif\n#endif\n#line \d+\n", re.S)
FMT_BLOCK_BODY = (
    "#if defined(__wasm64__)\n#define SWG_W64_FMT(T, x)     static_cast<T>(x)\n"
    "#define SWG_W64_FMTL(T, N, x) static_cast<T>(static_cast<N>(x))\n"
    "#define SWG_W64_FMTP(T, x)    static_cast<T>(reinterpret_cast<unsigned long long>(x))\n#else\n"
    "#define SWG_W64_FMT(T, x)     (x)\n#define SWG_W64_FMTL(T, N, x) (x)\n#define SWG_W64_FMTP(T, x)    (x)\n#endif\n")


def unwrap_fmt(text):
    out, i = [], 0
    rx = re.compile(r"\bSWG_W64_FMT([LP]?)\s*\(")
    while True:
        m = rx.search(text, i)
        if not m:
            out.append(text[i:]); return "".join(out)
        out.append(text[i:m.start()])
        j, depth, args, cur = m.end(), 1, [], []
        while depth:
            c = text[j]
            if c == "(":
                depth += 1
            elif c == ")":
                depth -= 1
                if depth == 0:
                    break
            if c == "," and depth == 1:
                args.append("".join(cur)); cur = []
            else:
                cur.append(c)
            j += 1
        args.append("".join(cur))
        want = 3 if m.group(1) == "L" else 2
        if len(args) != want:
            raise ValueError("SWG_W64_FMT%s with %d args" % (m.group(1), len(args)))
        out.append(unwrap_fmt(args[-1].strip()))
        i = j + 1


TOK = re.compile(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|[A-Za-z_]\w*|\d[\w.]*|\S')


def strip_comments(text):
    return re.sub(r'//[^\n]*|/\*.*?\*/|("(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\')',
                  lambda m: m.group(1) or (" " if m.group(0).startswith("/*") else ""), text, flags=re.S)


def tokens(text):
    toks = []
    for ln, line in enumerate(text.split("\n"), 1):
        toks += [(t, ln) for t in TOK.findall(line)]
    return toks


def compare(native, wasm, rel):
    """Return (class, rules used, problem or None)."""
    if native == wasm:
        return "identical", [], None
    used = set()
    for w, n, _why in LITERAL.get(rel, []):
        if w not in wasm:
            return None, [], "literal rule no longer matches: %r" % w[:60]
        wasm = wasm.replace(w, n); used.add("L")
    blocks = FMT_BLOCK.findall(wasm)
    for b in blocks:
        if FMT_BLOCK_BODY not in b:
            return None, [], "SWG_W64_FMT block differs from the canonical definition"
    if blocks:
        used.add("F1")
    wasm = FMT_BLOCK.sub("", wasm)
    try:
        w2 = unwrap_fmt(wasm)
    except (ValueError, IndexError) as e:
        return None, [], "cannot unwrap SWG_W64_FMT: %s" % e
    if w2 != wasm:
        used.add("F1")
    wasm = w2
    w2 = re.sub(r"(?m)^#line \d+\n", "", wasm)
    if w2 != wasm:
        used.add("F2")
    wasm = w2
    nt, wt = tokens(strip_comments(native)), tokens(strip_comments(wasm))
    na, wa = [t for t, _ in nt], [t for t, _ in wt]
    sm = difflib.SequenceMatcher(None, na, wa, autojunk=False)
    tmpl_lines = set()
    pending_init = []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == "equal":
            continue
        ins = wa[j1:j2]
        line = wt[j1][1] if j1 < len(wt) else -1
        if op == "insert" and ins == ["template", "<", ">"]:
            tmpl_lines.add(line); used.add("T1"); continue
        if op == "insert" and ins == ["typename"]:
            used.add("T2"); continue
        if op == "insert" and ins in (["=", "0"], ["=", "NULL"]) and j2 < len(wa) and wa[j2] == ";":
            pending_init.append(line); used.add("T3"); continue
        ctx = " ".join(wa[max(0, j1 - 3):j2 + 3])
        return None, [], "%s native %r -> wasm %r near wasm line %d (%s)" % (op, " ".join(na[i1:i2])[:80],
                                                                         " ".join(ins)[:80], line, ctx[:120])
    bad = [l for l in pending_init if l not in tmpl_lines]
    if bad:
        return None, [], "initializer inserted outside a template<> definition at wasm line(s) %s" % bad
    return "abi-only", sorted(used), None


def main():
    tree = sys.argv[1] if len(sys.argv) > 1 else sorted(glob.glob(os.path.join(M, ".src-trees", "wasm64-*[0-9]")))[-1]
    rows = list(csv.DictReader(open(os.path.join(H, "rows.tsv")), delimiter="\t", quoting=csv.QUOTE_NONE))
    nsha = {}
    for l in open(NATIVE_SHA):
        s, _, p = l.rstrip("\n").partition("  ")
        nsha[p[4:] if p.startswith("src/") else p] = s
    print("portdiff tree=%s" % tree)
    nok = nfail = 0
    for r in rows:
        rid, rel, cls = r["id"], r["native_path"], r["class"]
        if cls not in ("identical", "abi-only", "pch-only"):
            continue
        npath, wpath = os.path.join(NATIVE_SRC, rel), os.path.join(tree, rel)
        try:
            nb = open(npath, "rb").read()
        except OSError:
            print("FAIL %s %s: native source missing" % (rid, rel)); nfail += 1; continue
        if nsha.get(rel) != hashlib.sha256(nb).hexdigest():
            print("FAIL %s %s: native HD (7e1a2185) differs from upstream: needs the HD rebase" % (rid, rel)); nfail += 1; continue
        native = nb.decode("latin-1").replace("\r\n", "\n")
        if cls == "pch-only":
            body = re.sub(r"/\*.*?\*/", "", native, flags=re.S)
            code = [l for l in (x.split("//")[0].strip() for x in body.split("\n")) if l and not l.startswith("#")]
            if code:
                print("FAIL %s %s: PCH unit now has code: %r" % (rid, rel, code[0][:60])); nfail += 1
            else:
                print("ok %s pch-only %s" % (rid, rel)); nok += 1
            continue
        try:
            wasm = open(wpath, "rb").read().decode("latin-1").replace("\r\n", "\n")
        except OSError:
            print("FAIL %s %s: no wasm64 TU in tree" % (rid, rel)); nfail += 1; continue
        got, used, why = compare(native, wasm, rel)
        if why:
            # Shared native+browser patch (Claude SHARED lane for Codex, 21 Dec 2026): native = HD + exactly the
            # registered native hunks (logs/hd-parity/shared_native.py, sha-pinned, zero fuzz); same comparison.
            try:
                nb2, shared = shared_native.apply(rel, nb)
            except shared_native.SharedPatchError as e:
                nb2, shared, why = nb, [], "%s; shared native patch: %s" % (why, e)
            if shared:
                g2, u2, w2 = compare(nb2.decode("latin-1").replace("\r\n", "\n"), wasm, rel)
                if not w2:
                    got, used, why = g2, u2 + ["shared:" + ",".join(shared)], w2
        if why:
            print("FAIL %s %s: %s" % (rid, rel, why)); nfail += 1
        elif got == "identical" or cls == "abi-only":
            print("ok %s %s %s rules=%s" % (rid, got, rel, ",".join(used) or "-")); nok += 1
        else:
            print("FAIL %s %s: expected %s, got %s" % (rid, rel, cls, got)); nfail += 1
    print("portdiff: %d ok, %d failed" % (nok, nfail))
    return 0 if nfail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())

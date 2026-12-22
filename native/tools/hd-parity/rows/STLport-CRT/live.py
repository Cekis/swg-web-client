#!/usr/bin/env python3
"""STLport/CRT lane: which lines and #if blocks of an STLport header tree a build actually compiles.

usage: live.py instrument <src-tree> <out-tree>
       live.py scan <out.json> <tree-root-in-output> <preprocessed.i>...

instrument copies <src-tree> and, for every conditional directive outside block comments, inserts
  __stlcrt_r_<L>__   before #if/#ifdef/#ifndef  (the chain was reached)
  __stlcrt_b_<L>__   after #if/#ifdef/#ifndef/#elif/#else  (that block was taken)
each followed by `#line` so the preprocessed line numbers stay those of the original file.
scan reads `cc -E` output made against the instrumented copy and writes, per relative file:
  lines (original line numbers with output text), reached (chain starts), taken (block directives).
"""
import json, os, re, shutil, sys

DIR = re.compile(r"^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b")


def instrument_file(src, dst):
    instrument_file.pending = None
    with open(src, "rb") as f:
        text = f.read().decode("latin-1")
    lines = text.split("\n")
    out, in_comment, cont = [], False, False
    for i, line in enumerate(lines, 1):
        m = None if (in_comment or cont) else DIR.match(line)
        if m and m.group(1) in ("if", "ifdef", "ifndef"):
            out.append(f"__stlcrt_r_{i}__")
            out.append(f"#line {i}")
        out.append(line)
        # directive logical line may continue with backslashes; markers go after its end
        j = i
        if m and m.group(1) in ("if", "ifdef", "ifndef", "elif", "else"):
            pend = f"__stlcrt_b_{i}__"
        elif m:                       # #endif: renumber after a skipped block (skipped #line is not processed)
            pend = ""
        else:
            pend = None
        cont = line.rstrip().endswith("\\")
        if pend is not None:
            if cont:
                # place after the continuation ends: remember and emit later
                instrument_file.pending = (pend, i)
            else:
                if pend:
                    out.append(pend)
                out.append(f"#line {i + 1}")
        elif not cont and getattr(instrument_file, "pending", None) is not None:
            p, _ = instrument_file.pending
            if p:
                out.append(p)
            out.append(f"#line {i + 1}")
            instrument_file.pending = None
        # crude block-comment tracking (outside string literals is good enough for STLport headers)
        s = re.sub(r'"(\\.|[^"\\])*"', '""', line)
        s = re.sub(r"//.*", "", s) if not in_comment else s
        k = 0
        while k < len(s):
            if not in_comment and s.startswith("/*", k):
                in_comment, k = True, k + 2
            elif in_comment and s.startswith("*/", k):
                in_comment, k = False, k + 2
            else:
                k += 1
    instrument_file.pending = None
    with open(dst, "wb") as f:
        f.write("\n".join(out).encode("latin-1"))


def instrument(src, dst):
    if os.path.exists(dst):
        shutil.rmtree(dst)
    for dp, dns, fns in os.walk(src):
        rel = os.path.relpath(dp, src)
        os.makedirs(os.path.join(dst, rel), exist_ok=True)
        for n in fns:
            instrument_file(os.path.join(dp, n), os.path.join(dst, rel, n))


MARK = re.compile(r'^#\s*(?:line\s+)?(\d+)\s+"([^"]*)"')
TOK = re.compile(r"__stlcrt_([rb])_(\d+)__")


def scan(out_json, root, files):
    root = os.path.normpath(root)
    res = {}
    for path in files:
        cur, ln = None, 0
        with open(path, errors="replace") as f:
            for raw in f:
                m = MARK.match(raw)
                if m:
                    ln, fn = int(m.group(1)), os.path.normpath(m.group(2).replace("\\\\", "/").replace("\\", "/"))
                    cur = os.path.relpath(fn, root) if fn.startswith(root + os.sep) else None
                    continue
                if cur is not None and raw.strip():
                    d = res.setdefault(cur, {"lines": set(), "reached": set(), "taken": set()})
                    toks = TOK.findall(raw)
                    for kind, n in toks:
                        d["reached" if kind == "r" else "taken"].add(int(n))
                    if TOK.sub("", raw).strip():
                        d["lines"].add(ln)
                ln += 1
    with open(out_json, "w") as f:
        json.dump({k: {kk: sorted(vv) for kk, vv in v.items()} for k, v in sorted(res.items())}, f)


if __name__ == "__main__":
    if sys.argv[1] == "instrument":
        instrument(sys.argv[2], sys.argv[3])
    elif sys.argv[1] == "scan":
        scan(sys.argv[2], sys.argv[3], sys.argv[4:])
    else:
        sys.exit(__doc__)

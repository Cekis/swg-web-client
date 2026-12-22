#!/usr/bin/env python3
"""SYS sweep row checks (P13 system, network, files, gateway, unowned; Claude, 21 Dec 2026).

Usage: check_sys.py <frozen wasm64 tree>   (run-check.sh writes check.log next to this file)
Reads rows.tsv here: id <TAB> class <TAB> checks <TAB> note. `checks` is a ` ;; `-joined list of `kind:arg`; a row
passes only when every check holds on the given tree. Output per row:
  PASS <id> <class>: <evidence>        or        FAIL <id> <class>: <why>
then `sys_check: N checks, F failures`. checks.tsv registers each row as sys-<id> (pass_regex `^PASS <id> `).

Kinds
  test:<name>      the wasm64 test passed against THIS tree: either logs/wasm64-tests/<name>.out with a flywheel
                   stamp naming the tree (flywheel/prove.sh), or rows/SYS-sweep/work/<tree>/<name>.out whose first line
                   is `# sys-sweep tree=<tree> ...` (run-tests.sh). Pass line `N checks, 0 failures` (or `passed (0
                   failures)`), no FAIL/failure/Aborted line.
  hunks:<rel>|<rx> diff of the HD base file (rebase/hd-cut-f53d6ec7) against the tree file: every changed line that is
                   not blank or a pure comment matches <rx> (python regex, full match after strip) => the reviewed patch
                   and nothing else.
  hdsame:<rel>     tree file byte-identical to the HD base file.
  nocode:<rel>     every non-blank, non-comment line is #include/#pragma/#if.../#endif (no code; PCH unit).
  member:<lib>|<m> archive <lib>.a of the tree's published set holds member <m> (the unit is linked into the set).
  grep:<rel>|<rx>  regex found in the tree file.
  unref:<rx>       no archive of the tree's published set has an undefined reference matching <rx> (llvm-nm -u -C).
  noimporter:-     no PE file (dll/exe) in the shipped native client folder imports SwgClient_r.exe, and the exe has an
                   export table (so SwgClient_r.lib, its import library, has no consumer natively).
"""
import difflib, glob, hashlib, os, re, subprocess, sys

H = os.path.dirname(os.path.abspath(__file__))
M = os.path.expandvars("${SWG_PORT_ROOT}")
HD = os.path.join(M, "rebase/hd-cut-f53d6ec7/src")
NATIVE = os.path.expandvars("${SWG_LAB}/game/client-x64")
EM = os.path.expanduser(os.path.expandvars("${EMSDK}/upstream/bin"))
TREE = os.path.realpath(sys.argv[1]) if len(sys.argv) > 1 else sorted(glob.glob(os.path.join(M, ".src-trees/wasm64-*")))[-1]
TN = os.path.basename(TREE)
PASS = re.compile(r"\b\d+ checks, 0 failures|passed \(0 failures\)|^\S+ passed\s*$", re.M)
FAILRX = re.compile(r"\bFAIL(ED|URE)?\b|\b[1-9]\d* failures?\b|\bAborted\b|RuntimeError", re.M)


def rd(p):
    with open(p, errors="replace") as f:
        return f.read().replace("\r\n", "\n")


sys.path.insert(0, M + "/flywheel"); import slot   # proof slots, one per freeze+set (flywheel/slot.py)


def set_dir():
    sd = slot.slot_dir(TN)   # the archives this tree was proven against
    if sd and os.path.isdir(slot.info(sd).get("set_dir", "")):
        return slot.info(sd)["set_dir"]
    """the tree's archives: its published build/sets64 set, else the flywheel snapshot prove.sh made of it (build-all
    runs row checks before publishing), else build64/lib when its .built manifest names the tree"""
    for pat in ("build/sets64/*/BUILDINFO", "flywheel/sets/%s-*/BUILDINFO" % TN):
        for b in sorted(glob.glob(os.path.join(M, pat)), reverse=True):
            if re.search(r"^tree=" + re.escape(TN) + r"$", rd(b), re.M):
                return os.path.dirname(b)
    built = os.path.join(M, "build64/lib/.built")
    if os.path.isfile(built) and re.search(r"^tree=\S*/" + re.escape(TN) + r"$", rd(built), re.M):
        return os.path.dirname(built)
    return None


SET = set_dir()


def k_test(name):
    cands = []
    fly = slot.resolve(os.path.join(M, "logs/wasm64-tests", name + ".out"), TN)   # this tree's proof slot
    if os.path.isfile(fly):
        first = rd(fly).split("\n", 1)[0]
        if first.startswith("# flywheel-proof") and re.search(r"\btree=" + re.escape(TN) + r"\b", first):
            cands.append(("flywheel", fly))
    own = os.path.join(H, "work", TN, name + ".out")
    if os.path.isfile(own) and rd(own).startswith("# sys-sweep tree=%s " % TN):
        cands.append(("sys-sweep", own))
    if not cands:
        return False, f"{name}: no run against {TN} (stamped logs/wasm64-tests/{name}.out or work/{TN}/{name}.out)"
    why = []
    for src, p in cands:
        t = rd(p)
        if PASS.search(t) and not FAILRX.search(t):
            last = [l for l in t.strip().split("\n") if PASS.search(l)][-1]
            return True, f"{name} passed on {TN} ({src}: {last.strip()[:80]})"
        why.append(f"{src} log has no clean pass line")
    return False, f"{name}: " + "; ".join(why)


def code_lines(text):
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return [l for l in text.split("\n")]


def k_hunks(arg):
    rel, rx = arg.split("|", 1)
    a, b = os.path.join(HD, rel), os.path.join(TREE, rel)
    if not os.path.isfile(a) or not os.path.isfile(b):
        return False, f"missing {rel} in HD base or tree"
    allow = re.compile(rx)
    changed = bad = 0
    bads = []
    for l in difflib.unified_diff(rd(a).split("\n"), rd(b).split("\n"), lineterm="", n=0):
        if l.startswith(("---", "+++", "@@")):
            continue
        s = l[1:].strip()
        if not s or s.startswith("//"):
            continue
        changed += 1
        if not allow.fullmatch(s):
            bad += 1
            bads.append(l[:90])
    if bad:
        return False, f"{rel}: {bad} changed line(s) outside the reviewed patch: " + " | ".join(bads[:3])
    if not changed:
        return False, f"{rel}: no difference from HD (row should have closed as identical)"
    return True, f"{rel}: {changed} changed code lines vs HD, all the reviewed patch"


def k_hdsame(rel):
    a, b = os.path.join(HD, rel), os.path.join(TREE, rel)
    if not (os.path.isfile(a) and os.path.isfile(b)):
        return False, f"missing {rel}"
    ha, hb = (hashlib.sha256(open(x, "rb").read()).hexdigest()[:16] for x in (a, b))
    return ha == hb, f"{rel} identical to HD ({ha})" if ha == hb else f"{rel} differs from HD ({hb} != {ha})"


def k_nocode(rel):
    t = re.sub(r"/\*.*?\*/", "", rd(os.path.join(TREE, rel)), flags=re.S)
    bad = [l.strip() for l in t.split("\n") if l.strip() and not l.strip().startswith("//")
           and not re.match(r"#\s*(include|pragma|if|ifdef|ifndef|elif|else|endif)\b", l.strip())]
    return (not bad, f"{rel}: only #include/#pragma/#if lines (no code)" if not bad else f"{rel}: code: {bad[:2]}")


def k_member(arg):
    lib, mem = arg.split("|", 1)
    if not SET:
        return False, f"no published set for {TN}"
    out = subprocess.run([os.path.join(EM, "llvm-ar"), "t", os.path.join(SET, lib + ".a")], capture_output=True, text=True).stdout
    ok = mem in out.split("\n")
    return ok, f"{os.path.basename(SET)}/{lib}.a({mem})" + ("" if ok else " missing")


def k_grep(arg):
    rel, rx = arg.split("|", 1)
    ok = re.search(rx, rd(os.path.join(TREE, rel)), re.M) is not None
    return ok, f"{rel} has /{rx[:50]}/" if ok else f"{rel} lacks /{rx[:60]}/"


_nm = None


def k_unref(rx):
    global _nm
    if not SET:
        return False, f"no published set for {TN}"
    if _nm is None:
        _nm = "".join(subprocess.run([os.path.join(EM, "llvm-nm"), "-C", "-u", a], capture_output=True, text=True).stdout
                      for a in sorted(glob.glob(os.path.join(SET, "*.a"))))
    hit = re.search(r"^\s*U .*(" + rx + r")", _nm, re.M)
    return (hit is None, f"no undefined reference to /{rx}/ in {os.path.basename(SET)}" if hit is None
            else "referenced: " + hit.group(0).strip()[:100])


def k_noimporter(_):
    exe = os.path.join(NATIVE, "SwgClient_r.exe")
    od = "llvm-objdump"
    p = subprocess.run([od, "-p", exe], capture_output=True, text=True).stdout
    exports = len(re.findall(r"^\s+\d+\s+0x[0-9a-f]+\s+\S", p.split("Export Table:")[1].split("\n\n")[0], re.M)) if "Export Table:" in p else 0
    importers, n = [], 0
    for f in glob.glob(os.path.join(NATIVE, "**", "*"), recursive=True):
        if not f.lower().endswith((".dll", ".exe")) or os.path.basename(f).endswith("SwgClient_r.exe") or not os.path.isfile(f):
            continue
        n += 1
        q = subprocess.run([od, "-p", f], capture_output=True, text=True).stdout
        if re.search(r"^\s*DLL Name:\s*SwgClient", q, re.M) and "Import Table" in q:
            importers.append(os.path.relpath(f, NATIVE))
    ok = exports > 0 and not importers
    return ok, (f"SwgClient_r.exe exports {exports} symbols (DllExport table the gl0x rasterizers read at run time); "
                f"none of {n} shipped PE files imports SwgClient_r.exe, so its import library SwgClient_r.lib has no "
                f"native consumer" if ok else f"exports={exports}, importers={importers[:3]}")


KINDS = dict(test=k_test, hunks=k_hunks, hdsame=k_hdsame, nocode=k_nocode, member=k_member, grep=k_grep, unref=k_unref,
             noimporter=k_noimporter)


def main():
    print(f"# sys_check tree={TN} set={os.path.basename(SET) if SET else '-'}")
    n = f = 0
    for line in rd(os.path.join(H, "rows.tsv")).split("\n")[1:]:
        if not line.strip() or line.startswith("#"):
            continue
        rid, cls, checks, note = (line.split("\t") + [""] * 4)[:4]
        ev, ok = [], True
        for c in checks.split(" ;; "):
            kind, _, arg = c.partition(":")
            try:
                r, why = KINDS[kind](arg)
            except Exception as e:  # a broken check is a failure, never a pass
                r, why = False, f"{kind} error: {e}"
            ok &= r
            ev.append(why if r else "NOT " + why)
        n += 1
        if ok:
            print(f"PASS {rid} {cls}: {note} | " + "; ".join(ev))
        else:
            f += 1
            print(f"FAIL {rid} {cls}: " + "; ".join(e for e in ev if e.startswith("NOT ")))
    print(f"sys_check: {n} checks, {f} failures")
    return 1 if f else 0


if __name__ == "__main__":
    sys.exit(main())

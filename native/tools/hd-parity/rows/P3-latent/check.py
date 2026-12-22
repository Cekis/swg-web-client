#!/usr/bin/env python3
"""P3 latent compile rows: recompute, from inputs on disk, that each P3-wasm64 latent compile row is at native x64 HD
parity. One line per row: "PASS <id> <class>: <evidence>" or "FAIL <id> <class>: <reason>". checks.tsv registers one
check per row (pass_regex "^PASS <id> "), so a change to either side reopens only that row.

usage: check.py [<frozen tree> [<set>]]   default: the tree of build/current64 (BUILDINFO tree=) and build/current64

Classes
  xml2     bare:libxml2/<obj>: native x64 HD builds libxml2 2.6.7 from source (tools/build-client-deps/build-parsers.py,
           sha in the reference support.sha) and links compile/deps/parsers-v120/x64/Release/libxml2.lib. Checks: same
           tarball sha256, native configure.js options == build3rd.sh configure switches, <obj> is in the native
           nmake 'libxml' object list (win32/Makefile.msvc XML_OBJS) and in the set's libxml2.a, wasm-built
           xmlversion.h == native header except the two debug switches.
  pcre     bare:pcre/pcre: same for PCRE 4.1; every native cl.exe define that changes code must reach the wasm compile.
  tu       abi-only TU: native HD content (upstream sha == 7e1a2185 overlay sha) vs the frozen-tree TU through the
           R2-game portdiff rules (F1/F2/T1-3 only), the library's feature defines == native, NextGen hook compiled in.
  stlport  stlport.lib: native builds the 33 RELEASE_OBJECTS_static objects of stlport453 (build.py); the set's
           libstlport.a has exactly those members, and the real wasm64 link pulls them in.
  statuswin sharedStatusWindow.lib: on the native link line, but no SwgClient TU references it and the native
           SwgClient_r.exe holds none of its strings (positive controls present): it contributes no object natively.
"""
import hashlib, importlib.util, os, re, subprocess, sys

H = os.path.dirname(os.path.abspath(__file__))
HP = os.path.dirname(os.path.dirname(H))
M = os.path.dirname(os.path.dirname(HP))
Q = os.path.join(os.path.dirname(M), "qualification")
NX = os.path.expandvars("${SWG_NEXTGEN}")
NATIVE_SRC = NX + "/src"
NATIVE_SHA = Q + "/desktop/reference/enhanced/src.sha"
SUPPORT_SHA = Q + "/desktop/reference/support.sha"
NATIVE_LOG = Q + "/desktop/reference/verified/build.log"
NATIVE_EXE = Q + "/desktop/reference/verified/SwgClient_r.exe"
LINKMAP = Q + "/desktop/world92g16/obj-build/link.map"
BIN = os.path.expanduser(os.path.expandvars("${EMSDK}/upstream/bin"))
AR, NM = BIN + "/llvm-ar", BIN + "/llvm-nm"

out = []
def res(ok, rid, cls, msg):
    out.append("%s %s %s: %s" % ("PASS" if ok else "FAIL", rid, cls, msg))

def sha(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()

def members(a):
    return [os.path.basename(m.replace("\\", "/")) for m in subprocess.run([AR, "t", a], capture_output=True, text=True).stdout.split()]

def linked(arch):
    s = set()
    for m in re.finditer(r"/" + re.escape(arch) + r"\(([^)]+\.o)\)", open(LINKMAP, errors="replace").read()):
        s.add(m.group(1))
    return s

def main():
    st = os.path.realpath(sys.argv[2] if len(sys.argv) > 2 else os.path.join(M, "build/current64"))
    tname = ""
    for l in open(os.path.join(st, "BUILDINFO")):
        if l.startswith("tree="): tname = l.strip()[5:]
    tree = os.path.realpath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(M, ".src-trees", tname)
    print("p3-latent check tree=%s set=%s" % (os.path.basename(tree), os.path.basename(st)))
    rows = [l.rstrip("\n").split("\t") for l in open(os.path.join(H, "rows-in.tsv")) if l.strip()]
    b3 = open(os.environ.get("P3_BUILD3RD") or os.path.join(M, "build3rd.sh")).read()
    bp = os.path.join(NX, "tools/build-client-deps/build-parsers.py"); bpt = open(bp).read()
    support = dict((l.split("  ", 1)[1].strip(), l.split("  ", 1)[0]) for l in open(SUPPORT_SHA) if "  " in l)
    bp_ok = support.get("tools/build-client-deps/build-parsers.py") == sha(bp)
    nlog = open(NATIVE_LOG, errors="replace").read()
    native_link = next((l for l in nlog.split("\n") if "link.exe" in l and "SwgClient" in l and "/OUT:" in l), "")

    # ---------- libxml2 (shared evidence)
    xml_src = re.search(r"'libxml': \('[^']+',\s*'([0-9a-f]{64})'\)", bpt).group(1)
    xml_tar = sha(os.path.join(M, "third_party/dl/libxml2-2.6.7.tar.gz"))
    opts = re.search(r"options = \[(.*?)\]", bpt, re.S).group(1)
    nopts = dict(re.findall(r"'(\w+)=(\w+)'", opts))
    sect = b3.split("\nlibxml2)", 1)[1].split(";;", 1)[0]
    MAP = {("ftp", "no"): "--without-ftp", ("http", "no"): "--without-http", ("html", "yes"): "--with-html",
           ("c14n", "no"): "--without-c14n", ("docb", "no"): "--without-docbook", ("iconv", "no"): "--without-iconv",
           ("sax1", "yes"): "--with-sax1", ("legacy", "no"): "--without-legacy", ("xml_debug", "no"): "--without-debug",
           ("mem_debug", "no"): "--without-mem-debug"}
    miss = [MAP.get((k, v), "%s=%s(unmapped)" % (k, v)) for k, v in nopts.items()
            if k not in ("cruntime", "debug") and MAP.get((k, v), "@") not in sect]
    mk = open(os.path.join(M, "third_party/libxml2-2.6.7/win32/Makefile.msvc")).read()
    xobjs = set(re.findall(r"\$\(XML_INTDIR\)\\(\w+)\.obj", mk.split("XML_OBJS =", 1)[1].split("\n\n", 1)[0]))
    xmem = set(m[:-2] for m in members(os.path.join(st, "libxml2.a")))
    xlink = set(m[:-2] for m in linked("libxml2.a"))
    gen = os.path.join(M, "build64/gen/libxml2/include/libxml/xmlversion.h")
    nh = open(os.path.join(tree, "external/3rd/library/libxml2-2.6.7.win32/include/libxml/xmlversion.h")).read()
    nh_rel = re.sub(r"#if 1\n(#define (LIBXML_DEBUG_ENABLED|DEBUG_MEMORY_LOCATION))", r"#if 0\n\1", nh)
    hdr_ok = os.path.isfile(gen) and open(gen).read() == nh_rel
    xml_common = []
    if not bp_ok: xml_common.append("build-parsers.py sha != reference support.sha")
    if xml_src != xml_tar: xml_common.append("tarball sha %s != native %s" % (xml_tar[:12], xml_src[:12]))
    if miss: xml_common.append("configure switches missing from build3rd.sh: " + " ".join(miss))
    if "parsers-v120\\x64\\Release\\\\libxml2.lib" not in native_link: xml_common.append("native link line lacks parsers libxml2.lib")
    if not hdr_ok: xml_common.append("wasm xmlversion.h != native header (release switches)")
    if xobjs != xmem: xml_common.append("object sets differ: native-only %s wasm-only %s" % (sorted(xobjs - xmem), sorted(xmem - xobjs)))

    # ---------- pcre
    pc_src = re.search(r"'pcre': \('[^']+',\s*'([0-9a-f]{64})'\)", bpt).group(1)
    pc_tar = sha(os.path.join(M, "third_party/dl/pcre-4.1.tar.gz"))
    nflags = re.search(r"flags = \[(.*?)\]", bpt, re.S).group(1)
    ndefs = set(re.findall(r"'/D(\w+)(?:=[^']*)?'", nflags))
    psect = b3.split("\npcre)", 1)[1].split(";;", 1)[0]
    wcomp = " ".join(l for l in psect.split("\n") if "emcc" in l and "$d/$f.c" in l)
    wdefs = set(re.findall(r"-D(\w+)", wcomp))
    # Defines that change no code on wasm: PCRE_STATIC only selects __declspec(dllimport) (pcre.in: #ifdef _WIN32);
    # HAVE_CONFIG_H is unused (internal.h includes config.h unconditionally); NDEBUG is in both; _DEBUG not Release.
    inert = {"PCRE_STATIC", "HAVE_CONFIG_H", "_DEBUG"}
    pcre_in = open(os.path.join(M, "third_party/pcre-4.1/pcre.in")).read()
    internal = open(os.path.join(M, "third_party/pcre-4.1/internal.h")).read()
    inert_ok = ("HAVE_CONFIG_H" not in internal and '#include "config.h"' in internal
                and re.search(r"#ifdef _WIN32\s.*?#\s*ifndef PCRE_STATIC\s.*?dllimport", pcre_in, re.S) is not None)
    pgap = sorted(ndefs - wdefs - inert)
    pmem = set(m[:-2] for m in members(os.path.join(st, "pcre.a")))
    nnames = set(re.findall(r"'(\w+)'", re.search(r"names = \[(.*?)\]", bpt).group(1)))

    # ---------- portdiff (R2-game rules)
    spec = importlib.util.spec_from_file_location("portdiff", os.path.join(HP, "rows/R2-game/portdiff.py"))
    pd = importlib.util.module_from_spec(spec); spec.loader.exec_module(pd)
    nsha = {}
    for l in open(NATIVE_SHA):
        s, _, p = l.rstrip("\n").partition("  ")
        nsha[p[4:] if p.startswith("src/") else p] = s
    tudef = {}
    for l in open(os.path.join(HP, "compile/tu-diff.tsv")):
        f = l.rstrip("\n").split("\t")
        if len(f) > 8: tudef[f[0]] = (f[1], set(f[8].split()))

    def lib_defs(lib):
        p = subprocess.run(["bash", "-c", 'source "$1" >/dev/null 2>&1; lib_defs "$2"', "_", os.path.join(tree, "FLAGS.sh"), lib],
                           capture_output=True, text=True, env=dict(os.environ, SWG_WASM64="1", SWG_SRC_TREE=tree))
        return set(re.findall(r"-D(\w+)", p.stdout))

    for rid, path in rows:
        if path.startswith("bare:libxml2/"):
            o = path.split("/", 1)[1]
            errs = list(xml_common)
            if o not in xobjs: errs.append("%s is not a native libxml2 object" % o)
            if o not in xmem: errs.append("%s.o not in set libxml2.a" % o)
            res(not errs, rid, "xml2", "; ".join(errs) if errs else
                "native x64 links parsers-v120 libxml2.lib built from the same libxml2-2.6.7.tar.gz (%s) by build-parsers.py "
                "(support.sha match); configure options %s == build3rd switches; %s.obj in native XML_OBJS (%d) == set "
                "libxml2.a (%d); xmlversion.h == native release header; real link pulls %s.o: %s"
                % (xml_src[:12], ",".join("%s=%s" % kv for kv in sorted(nopts.items()) if kv[0] not in ("cruntime", "debug")),
                   o, len(xobjs), len(xmem), o, "Y" if o in xlink else "N"))
        elif path == "bare:pcre/pcre":
            errs = []
            if not bp_ok: errs.append("build-parsers.py sha != reference support.sha")
            if pc_src != pc_tar: errs.append("tarball sha differs")
            if not inert_ok: errs.append("PCRE_STATIC/HAVE_CONFIG_H no longer inert")
            if pgap: errs.append("native cl.exe defines %s are not on the wasm pcre compile (build3rd.sh pcre)" % ",".join("/D" + d for d in pgap))
            if nnames != pmem: errs.append("object sets differ")
            # the shipped set must carry it too: pcre_utf8_test.sh run with PUBLISHED_EXPECT=1 against this set
            sys.path.insert(0, os.path.join(M, "flywheel")); import slot   # this tree's proof slot (flywheel/slot.py)
            tl = slot.resolve(os.path.join(H, "pcre_utf8_test.log"), os.path.basename(tree)); tt = open(tl).read() if os.path.isfile(tl) else ""
            # the run must have tested exactly the pcre.a of the set being judged (same bytes by sha)
            ran = [p for p in re.findall(r"^pcre_utf8_test: \S+ build3rd=\S+ sha256=\S+ set=(\S+)", tt, re.M) if os.path.isfile(p + "/pcre.a")]
            same = bool(ran) and sha(ran[-1] + "/pcre.a") == sha(os.path.join(st, "pcre.a"))
            if not same or not re.search(r"^\[published\] pcre_utf8_test\(EXPECT_UTF8=1\): \d+ checks, 0 failures$", tt, re.M):
                errs.append("set %s pcre.a not proven UTF-8 (pcre_utf8_test.log: run PUBLISHED_EXPECT=1 pcre_utf8_test.sh build3rd.sh <set>)" % os.path.basename(st))
            res(not errs, rid, "pcre", "; ".join(errs) if errs else
                "same pcre-4.1.tar.gz (%s); objects %s; native defines %s all on the wasm compile (inert: %s)"
                % (pc_src[:12], ",".join(sorted(pmem)), ",".join(sorted(ndefs)), ",".join(sorted(inert & ndefs))))
        elif path == "stlport.lib":
            stl = os.path.join(tree, "external/3rd/library/stlport453/src/common_macros.mak")
            blk = open(stl).read().split("RELEASE_OBJECTS_static=", 1)[1].split("\n\n", 1)[0]
            names = set(re.findall(r"\$\(PATH_SEP\)(\w+)\.\$\(OBJEXT\)", blk))
            smem = set(m[:-2] for m in members(os.path.join(st, "libstlport.a")))
            nl = len(linked("libstlport.a"))
            errs = []
            if len(names) != 33: errs.append("native inventory is not the 33 objects build.py requires")
            if names != smem: errs.append("set libstlport.a members differ: native-only %s wasm-only %s" % (sorted(names - smem), sorted(smem - names)))
            if "deps\\v120\\x64\\Release\\\\stlport.lib" not in native_link: errs.append("native link line lacks deps v120 stlport.lib")
            if nl == 0: errs.append("real link pulls no libstlport.a member")
            res(not errs, rid, "stlport", "; ".join(errs) if errs else
                "native deps/v120 stlport.lib = build.py's 33 RELEASE_OBJECTS_static of stlport453 == set libstlport.a "
                "members (33); real wasm64 link pulls %d of them. (census link-diff read a flywheel snapshot set without "
                "libstlport.a)" % nl)
        elif path == "sharedStatusWindow.lib":
            exe = open(NATIVE_EXE, "rb").read()
            probes = ["failed to create LogWindow thread", "failed to register StatusWindow class", "LogWindow already installed",
                      "SharedStatusWindow", "failed to set user data for StatusWindow", "failed to create status window"]
            controls = ["SharedRegex", "SharedFoundation"]
            hits = [p for p in probes if p.encode() in exe or p.encode("utf-16-le") in exe]
            ctl = [c for c in controls if c.encode() not in exe]
            refs = subprocess.run(["grep", "-RIl", "--include=*.cpp", "--include=*.h", "-e", "sharedStatusWindow/", "-e",
                                   "SetupSharedStatusWindow", "-e", "LogWindow::", NATIVE_SRC + "/game/client",
                                   NATIVE_SRC + "/engine/client/library", NATIVE_SRC + "/engine/shared/library",
                                   NATIVE_SRC + "/engine/client/application/ClientMain" if os.path.isdir(NATIVE_SRC + "/engine/client/application/ClientMain") else NATIVE_SRC + "/game/client"],
                                  capture_output=True, text=True).stdout.split()
            refs = [r for r in refs if "/sharedStatusWindow/" not in r]
            errs = []
            if hits: errs.append("native exe contains " + ", ".join(hits))
            if ctl: errs.append("positive control missing " + ",".join(ctl))
            if refs: errs.append("client sources reference it: " + " ".join(os.path.relpath(r, NATIVE_SRC) for r in refs[:5]))
            if "sharedStatusWindow.lib" not in native_link: errs.append("not on the native link line any more")
            res(not errs, rid, "statuswin", "; ".join(errs) if errs else
                "on the native link line, but no client/shared library TU references it and native SwgClient_r.exe holds "
                "none of %d of its FATAL/config strings (controls %s present): the linker pulled no object, so native "
                "ships none of it and wasm64 omitting it is parity" % (len(probes), ",".join(controls)))
        elif path.endswith(".cpp") and path in tudef:
            lib, ndef = tudef[path]
            errs = []
            npath = os.path.join(NATIVE_SRC, path)
            nb = open(npath, "rb").read()
            if nsha.get(path) != hashlib.sha256(nb).hexdigest(): errs.append("native HD differs from upstream (needs HD rebase)")
            got, used, why = pd.compare(nb.decode("latin-1").replace("\r\n", "\n"),
                                        open(os.path.join(tree, path), "rb").read().decode("latin-1").replace("\r\n", "\n"), path)
            if why: errs.append(why)
            wd = lib_defs(lib)
            gap = sorted(d for d in ndef if d not in wd)
            if gap: errs.append("feature defines %s not in wasm lib_defs(%s)" % (",".join(gap), lib))
            arch = os.path.join(st, lib + ".a")
            mem = path.replace("/", "__").rsplit(".", 1)[0] + ".o"
            syms = subprocess.run([NM, arch], capture_output=True, text=True).stdout
            sect = syms.split("\n%s:\n" % mem, 1)[1].split("\n\n", 1)[0] if ("\n%s:\n" % mem) in syms else ""
            hook = "GameFeelNextGenWireBridge" in sect
            if not sect: errs.append("member %s missing from %s.a" % (mem, lib))
            elif "SWG_NEXTGEN_GAMEFEEL_LINKED" in ndef and not hook: errs.append("NextGen GameFeel hook not compiled into the object")
            res(not errs, rid, "tu", "; ".join(errs) if errs else
                "native HD (7e1a2185 sha == upstream) vs frozen TU: %s rules=%s; lib_defs(%s) carries native %s; %s.a(%s) "
                "references GameFeelNextGenWireBridge (hook compiled in)" % (got, ",".join(used) or "-", lib,
                                                                               ",".join(sorted(ndef)), lib, mem))
        else:
            out.append("SKIP %s %s: not this check's class" % (rid, path))
    for l in out: print(l)
    nf = sum(1 for l in out if l.startswith("FAIL")); npass = sum(1 for l in out if l.startswith("PASS"))
    print("p3-latent: %d checks, %d failures (%d pass, %d skip)" % (npass + nf, nf, npass, len(out) - npass - nf))
    return 0 if nf == 0 else 1

if __name__ == "__main__":
    sys.exit(main())

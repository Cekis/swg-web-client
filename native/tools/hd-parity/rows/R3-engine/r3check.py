#!/usr/bin/env python3
"""R3-engine row check: recompute each non-behaviour row's classification from a wasm64 source tree.

Usage: r3check.py [tree] [-o log]   (default tree: newest master/.src-trees/wasm64-*; default log: check.log here)
Reads rows.tsv (this folder). For every row whose class is not `behaviour` it recomputes the class from the
native source (nextgen spec checkout), the native HD hash list (enhanced src.sha) and the tree, and prints
  PASS <id> <class> <detail>      or      FAIL <id> expected <class> got <computed>: <why>
Classes it can prove:
  pch-only        native First*/stdafx/_precompile TU holds only #include/#pragma lines (plus, at most, an
                  unreferenced empty function in an anonymous namespace: FirstArchive's LNK4221 suppressor)
  identical       the wasm TU is the native TU byte-for-byte, either at the same path or through a forwarder
                  (src/linux/X.cpp = comments + header includes + one #include of ../win32/X.cpp)
  abi-only        the wasm TU differs only by: the W64 printf macros, #line, include-path letter case, a
                  forwarder `#define _M_X64 1` (selects the native x64 branch), or a reviewed residual diff whose
                  sha256 is pinned in rows.tsv (column pin)
  release-empty   native and wasm TU are each one #if block that is false in the native Release HD build
                  (DEBUG_LEVEL 0 => PRODUCTION 1; _DEBUG undefined), so both compile to nothing
  unreferenced    no native client source outside the library itself names the library's symbols or headers
Every class also requires: the native file's sha256 equals the HD overlay hash when the overlay lists it, and every
feature define the row's native compile line sets and the native TU tests is also set for the wasm library.
Rows reopen on any change that breaks these (registered per row in checks.tsv as r3e-<id hash>, pass_regex ^PASS <id> ).
"""
import difflib, glob, hashlib, os, re, subprocess, sys

H = os.path.dirname(os.path.abspath(__file__))
M = os.path.abspath(os.path.join(H, '..', '..', '..', '..'))
NS = os.path.expandvars('${SWG_NEXTGEN_SRC}')
NSHA = os.path.expandvars('${SWG_LAB}/evidence/akhd-stack/pass44/wasm/qualification/desktop/reference/enhanced/src.sha')
sys.path.insert(0, os.path.join(M, 'logs', 'hd-parity', 'rows', 'R1-ui'))
sys.path.insert(0, os.path.dirname(os.path.dirname(H)))
import reviewed_browser  # noqa: E402  (logs/hd-parity/reviewed_browser.py: sha-pinned browser-only additions)

args = [a for a in sys.argv[1:]]
out = os.path.join(H, 'check.log')
if '-o' in args:
    i = args.index('-o'); out = args[i + 1]; del args[i:i + 2]
tree = os.path.realpath(args[0]) if args else sorted(glob.glob(os.path.join(M, '.src-trees', 'wasm64-*')))[-1]


def rd(p):
    return open(p, errors='replace').read().replace('\r\n', '\n').replace('\r', '\n')


def sha(b):
    return hashlib.sha256(b).hexdigest()


def strip_comments(s):
    out, i, n = [], 0, len(s)
    while i < n:
        c = s[i]
        if s.startswith('//', i):
            j = s.find('\n', i); i = n if j < 0 else j
        elif s.startswith('/*', i):
            j = s.find('*/', i + 2); i = n if j < 0 else j + 2; out.append(' ')
        elif c in '"\'':
            j = i + 1
            while j < n and s[j] != c and s[j] != '\n':
                j += 2 if s[j] == '\\' else 1
            out.append(s[i:j + 1]); i = j + 1
        else:
            out.append(c); i += 1
    return ''.join(out)


W64PRE = re.compile(r'#ifndef SWG_W64_FMT\n(?://[^\n]*\n)*#if defined\(__wasm64__\)\n(?:#define SWG_W64_FMT[^\n]*\n){3}#else\n'
                    r'(?:#define SWG_W64_FMT[^\n]*\n){3}#endif\n#endif\n')
W64MAC = re.compile(r'\bSWG_W64_FMT([LP]?)\s*\(')


def _args(s, i):
    depth, start, res = 0, i, []
    while i < len(s):
        c = s[i]
        if c in '([{':
            depth += 1
        elif c in ')]}':
            if depth == 0:
                res.append(s[start:i]); return res, i + 1
            depth -= 1
        elif c == ',' and depth == 0:
            res.append(s[start:i]); start = i + 1
        elif c in '"\'':
            q = c; i += 1
            while i < len(s) and s[i] != q:
                i += 2 if s[i] == '\\' else 1
        i += 1
    raise ValueError('unbalanced SWG_W64_FMT')


def unw64(s):
    s = W64PRE.sub('', s)
    while True:
        m = W64MAC.search(s)
        if not m:
            return s
        a, end = _args(s, m.end())
        s = s[:m.start()] + a[-1].strip() + s[end:]


def norm_lines(s):
    """abi normalization: W64 macros undone, comments and #line dropped, include paths case-folded, whitespace
    collapsed; returns the list of non-empty logical lines."""
    s = strip_comments(unw64(s))
    res = []
    for l in s.split('\n'):
        l = ' '.join(l.split())
        if not l or re.match(r'#\s*line\b', l):
            continue
        m = re.match(r'#\s*include\s*([<"])([^>"]+)[>"]', l)
        if m:
            l = '#include ' + m.group(1) + m.group(2).replace('\\', '/').lower()
        res.append(l)
    return res


def pch_only(text):
    body = strip_comments(text)
    body = re.sub(r'namespace\s*\{\s*void\s+\w+\s*\(\s*\)\s*\{\s*\}\s*\}', '', body)   # unreferenced LNK4221 stub
    return all(not l.strip() or l.strip().startswith('#') for l in body.split('\n')) and \
        all(re.match(r'#\s*(include|pragma)\b', l.strip()) for l in body.split('\n') if l.strip())


def forwarder(path, text=None):
    """If path is a forwarder, return (target path, defines list). Else None."""
    lines = [l.strip() for l in strip_comments(rd(path) if text is None else text).split('\n') if l.strip()]
    cpp, defs = [], []
    for l in lines:
        m = re.match(r'#\s*include\s*[<"]([^>"]+)[>"]$', l)
        if m:
            if m.group(1).endswith('.cpp'):
                cpp.append(m.group(1))
            elif not m.group(1).endswith('.h'):
                return None
        elif re.match(r'#\s*define\s+_M_X64\s+1$', l):
            defs.append('_M_X64')
        else:
            return None
    if len(cpp) != 1 or not cpp[0].startswith('../'):
        return None
    return os.path.normpath(os.path.join(os.path.dirname(path), cpp[0])), defs


def release_empty(text, cond_re):
    lines = [l.strip() for l in strip_comments(text).split('\n') if l.strip()]
    i = 0
    while i < len(lines) and re.match(r'#\s*include\b', lines[i]):
        i += 1
    if i >= len(lines) or not re.match(cond_re, lines[i]):
        return False
    depth = 0
    for j in range(i, len(lines)):
        if re.match(r'#\s*if', lines[j]):
            depth += 1
        elif re.match(r'#\s*endif\b', lines[j]):
            depth -= 1
            if depth == 0:
                return j == len(lines) - 1
    return False


def flags_defs(lib):
    """-D names the wasm build passes to <lib>: flags.sh DEFS + lib_defs + BUILDINFO-independent."""
    cmd = 'source %s/flags.sh >/dev/null 2>&1; echo "$DEFS $(lib_defs %s)"' % (M, lib)
    o = subprocess.run(['bash', '-c', cmd], capture_output=True, text=True).stdout
    return set(re.findall(r'-D([A-Za-z_]\w*)', o))


nsha = {}
if os.path.exists(NSHA):
    for l in open(NSHA):
        h, _, p = l.rstrip('\n').partition('  ')
        nsha[p[4:] if p.startswith('src/') else p] = h

rows = []
with open(os.path.join(H, 'rows.tsv')) as f:
    hdr = f.readline().rstrip('\n').split('\t')
    for l in f:
        if l.strip() and not l.startswith('#'):
            rows.append(dict(zip(hdr, l.rstrip('\n').split('\t'))))

CLIENT_ROOTS = ['engine/client', 'engine/shared/library', 'game/client', 'game/shared', 'external/ours', 'nextgen']
ndone = nfail = 0
log = []
defcache = {}
for r in rows:
    rid, npath, want = r['id'], r['native_path'], r['class']
    if want == 'behaviour':
        continue
    ndone += 1
    why, got, detail = '', '', ''
    try:
        nfile = os.path.join(NS, npath)
        ntext = rd(nfile)
        nraw = open(nfile, 'rb').read()
        if npath in nsha and nsha[npath] != sha(nraw):
            raise ValueError('native HD overlay changes this file (hd delta)')
        # native feature defines the TU tests must be set for the wasm library too
        lib = r.get('wasm_lib', '')
        if lib and lib != '-':
            if lib not in defcache:
                defcache[lib] = flags_defs(lib)
            for d in r.get('native_defines', '').split():
                if d.startswith('_ITERATOR_DEBUG') or d.startswith('_STLP'):
                    continue
                if re.search(r'\b%s\b' % re.escape(d), ntext) and d not in defcache[lib]:
                    raise ValueError('define gap: native sets %s, wasm %s does not' % (d, lib))
        if want == 'pch-only':
            got = 'pch-only' if pch_only(ntext) else 'behaviour'
            detail = 'no code tokens'
        elif want == 'unreferenced':
            libname = npath.split('/library/')[1].split('/')[0]
            syms = r['pin'].split(',')
            hits = []
            for root in CLIENT_ROOTS:
                base = os.path.join(NS, root)
                for dp, dn, fn in os.walk(base):
                    if '/' + libname + '/' in dp + '/' or 'MayaExporter' in dp or '/compile' in dp:
                        continue
                    for n in fn:
                        if n.endswith(('.cpp', '.h', '.inl', '.c')):
                            t = open(os.path.join(dp, n), errors='replace').read()
                            if libname in t or any(re.search(r'\b%s\b' % s, t) for s in syms):
                                hits.append(os.path.relpath(os.path.join(dp, n), NS))
            got = 'unreferenced' if not hits else 'behaviour'
            detail = 'no client source names %s or %s' % (libname, '/'.join(syms)) if not hits else 'referenced by ' + ', '.join(hits[:5])
        else:
            wrel = r['wasm_tu']
            wpath = os.path.join(tree, wrel)
            if not os.path.exists(wpath):
                raise ValueError('wasm TU %s missing in tree' % wrel)
            if want == 'release-empty':
                dflags = defcache.setdefault('__global', flags_defs('-'))
                if '_DEBUG' in dflags or 'DEBUG_LEVEL' in dflags:
                    raise ValueError('wasm flags define _DEBUG/DEBUG_LEVEL')
                ok = release_empty(ntext, r'#\s*if\s+PRODUCTION\s*==\s*0$') and \
                    release_empty(rd(wpath), r'#\s*if(def\s+_DEBUG|\s+defined\s*\(\s*_DEBUG\s*\))$')
                got = 'release-empty' if ok else 'behaviour'
                detail = 'native #if PRODUCTION == 0 / wasm #ifdef _DEBUG, both false in Release'
            else:
                wtext, reviewed = reviewed_browser.strip(wrel, rd(wpath))   # minus sha-pinned browser-only additions
                fw = forwarder(wpath, wtext)
                defs = []
                if fw:
                    tpath, defs = fw
                    detail = 'forwarder %s -> %s' % (wrel, os.path.relpath(tpath, tree)) + ('; plus reviewed browser addition ' + ','.join(reviewed) if reviewed else '')
                else:
                    tpath = wpath
                    detail = 'same path' if wrel == npath else 'replacement %s' % wrel
                ttext = rd(tpath)
                if ttext == ntext:
                    got = 'abi-only' if defs else 'identical'
                    detail += '; byte-identical to native' + ('; #define _M_X64 1 selects the native x64 branch' if defs else '')
                else:
                    a, b = norm_lines(ntext), norm_lines(ttext)
                    if a == b:
                        got = 'abi-only'; detail += '; equal after W64-macro/#line/include-case normalization'
                    else:
                        d = '\n'.join(difflib.unified_diff(a, b, lineterm='', n=0))
                        d = '\n'.join(l for l in d.split('\n') if not l.startswith(('---', '+++', '@@')))
                        h = sha(d.encode())[:16]
                        if r.get('pin') and r['pin'] == h:
                            got = 'abi-only'; detail += '; residual diff matches reviewed pin %s' % h
                        else:
                            got = 'behaviour'; detail += '; residual diff sha %s not pinned (%d lines)' % (h, d.count('\n') + 1)
                if fw and got in ('identical', 'abi-only') and got != want and want == 'identical':
                    pass
    except Exception as e:
        got, why = 'error', str(e)
    if got == want:
        log.append('PASS %s %s %s' % (rid, got, detail))
    else:
        nfail += 1
        log.append('FAIL %s expected %s got %s: %s' % (rid, want, got, why or detail))

log.append('tree %s' % tree)
log.append('r3-engine rows: %d checks, %d failures' % (ndone, nfail))
open(out, 'w').write('\n'.join(log) + '\n')
print('\n'.join(l for l in log if l.startswith('FAIL')) or 'all PASS')
print(log[-1])
sys.exit(1 if nfail else 0)

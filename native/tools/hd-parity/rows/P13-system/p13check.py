#!/usr/bin/env python3
"""P13-system row check (P13 worker, Claude): re-derive each P13 row's classification from a wasm64 source tree.

Usage: p13check.py [tree] [-o log]   (default tree: newest master/.src-trees/wasm64-*; default log: check.log here)
Reads rows.tsv here (id, class, kind, arg, pin, note) and prints per row
  PASS <id> <class> <detail>     or     FAIL <id> <class>: <why>
then `p13check: N checks, F failures`. checks.tsv registers each row as p13-<id> (pass_regex ^PASS <id> ), so a row
reopens as soon as the tree stops satisfying its rule. Kinds (arg/pin columns):
  fwd     arg=<file>. The #if chain at the top of the file picks ../win32/X.h natively and a PLATFORM_LINUX/WASM header
          for wasm; the wasm header, followed through pure forwarders (only #include "../win32/..." plus
          push_macro/_M_X64 lines), must be the same file as the native one => identical.
  pin     arg=<native file>|<wasm file>. sha256[:16] of the comment/blank-stripped diff must equal pin => the reviewed
          difference (note) is still exactly the one reviewed.
  pragma  arg=<file>:<line>. Every line of the #if chain starting there is a directive, blank, comment or
          `#pragma warning(...)` (MSVC warning control; clang has no codegen effect) => abi-only.
  sizes   arg=-. Compiles sizes_probe.cpp (static_asserts of the native x64 LLP64 widths and Win32 struct sizes) with
          the tree's wasm64 flags => abi-only.
  grep    arg=<file>; pin=`+regex` (must match) / `-regex` (must not match), joined by ` ;; ` => the stated mechanism.
  unref   arg=<symbol regex>; no archive of the tree's published set holds an undefined reference to it => dead.
"""
import glob, hashlib, os, re, subprocess, sys, tempfile

H = os.path.dirname(os.path.abspath(__file__))
M = os.path.abspath(os.path.join(H, '..', '..', '..', '..'))
args = sys.argv[1:]
out = os.path.join(H, 'check.log')
if '-o' in args:
    i = args.index('-o'); out = args[i + 1]; del args[i:i + 2]
tree = os.path.realpath(args[0]) if args else sorted(glob.glob(os.path.join(M, '.src-trees', 'wasm64-*')))[-1]
EM = os.path.expanduser(os.path.expandvars('${EMSDK}/upstream/bin'))


def rd(p):
    return open(p, errors='replace').read().replace('\r\n', '\n')


def strip(text):
    text = re.sub(r'/\*.*?\*/', '', text, flags=re.S)
    return [l.rstrip() for l in (re.sub(r'//.*', '', l) for l in text.split('\n')) if l.strip()]


def chain(path, line):
    ls = rd(path).split('\n')[line - 1:]
    depth, body = 0, []
    for l in ls:
        s = l.strip()
        if re.match(r'#\s*if', s):
            depth += 1
        elif re.match(r'#\s*endif', s):
            depth -= 1
        body.append(l)
        if depth == 0:
            return body
    raise ValueError('unterminated #if chain')


def includes_by_branch(path):
    """first #if chain of a public forwarder header: [(condition, include)]"""
    res, cond = [], None
    for l in rd(path).split('\n'):
        s = l.strip()
        m = re.match(r'#\s*(if|elif|ifdef)\s+(.*)', s)
        if m:
            cond = m.group(2)
        elif re.match(r'#\s*else', s):
            cond = 'else'
        elif re.match(r'#\s*endif', s):
            break
        m = re.match(r'#\s*include\s+"([^"]+)"', s)
        if m and cond:
            res.append((cond, resolve(path, m.group(1))))
    return res


def resolve(path, inc):
    """quoted include as the compiler finds it: the includer's directory, then the include roots above it
    (lib/include/public, lib/include/private, lib/include via -I), first that exists"""
    d = os.path.dirname(path)
    for up in range(0, 4):
        c = os.path.normpath(os.path.join(d, *(['..'] * up), inc))
        if os.path.exists(c):
            return c
    return os.path.normpath(os.path.join(d, inc))


FWD_OK = re.compile(r'#\s*(pragma\s+(push|pop)_macro|undef\s+_M_X64|define\s+_M_X64\s+1)')


def follow(path, depth=0):
    code = strip(rd(path))
    inc = [l for l in code if re.match(r'\s*#\s*include\s+"', l) and not re.search(r'"win32api/', l)]
    # allowed around the forwarded include: system headers and the Win32 emulation API header (what the native
    # PCH's <windows.h> provides), push/pop of _M_X64
    rest = [l for l in code if l not in inc and not FWD_OK.match(l.strip())
            and not re.match(r'\s*#\s*include\s+(<[^>]+>|"win32api/[^"]+")', l)]
    if len(inc) == 1 and not rest and depth < 4:
        target = resolve(path, re.search(r'"([^"]+)"', inc[0]).group(1))
        return follow(target, depth + 1)
    return os.path.realpath(path)


def k_fwd(row):
    p = os.path.join(tree, row['arg'])
    br = includes_by_branch(p)
    nat = [t for c, t in br if 'WIN32' in c]
    was = [t for c, t in br if 'PLATFORM_LINUX' in c or 'PLATFORM_WASM' in c] or [t for c, t in br if c == 'else']
    if not nat or not was:
        return False, f'no win32/wasm include branch in {row["arg"]}'
    a, b = follow(nat[0]), follow(was[0])
    if a == b:
        return True, 'wasm include resolves to the native header ' + os.path.relpath(a, tree)
    return False, f'wasm header {os.path.relpath(b, tree)} is not the native {os.path.relpath(a, tree)}'


def k_pin(row):
    a, b = (os.path.join(tree, x) for x in row['arg'].split('|'))
    import difflib
    d = '\n'.join(difflib.unified_diff(strip(rd(a)), strip(rd(b)), lineterm='', n=0))
    d = re.sub(r'^(---|\+\+\+|@@).*\n?', '', d, flags=re.M)
    h = hashlib.sha256(d.encode()).hexdigest()[:16]
    return (h == row['pin'], f'reviewed diff {h}' if h == row['pin'] else f'diff changed: {h} != pinned {row["pin"]}')


def k_pragma(row):
    f, ln = row['arg'].rsplit(':', 1)
    body = chain(os.path.join(tree, f), int(ln))
    bad = [l.strip() for l in strip('\n'.join(body))
           if not re.match(r'#\s*(if|ifdef|ifndef|elif|else|endif)\b', l.strip())
           and not re.match(r'#\s*pragma\s+warning\b', l.strip())]
    return (not bad, 'MSVC #pragma warning only' if not bad else 'code in chain: ' + '; '.join(bad[:3]))


def k_incl(row):
    """chain holds only #include/#pragma/#error/#define-of-attribute-macros: declarations, no code"""
    f, ln = row['arg'].rsplit(':', 1)
    body = chain(os.path.join(tree, f), int(ln))
    bad = [l.strip() for l in strip('\n'.join(body))
           if not re.match(r'#\s*(if|ifdef|ifndef|elif|else|endif|include|pragma|error)\b', l.strip())]
    return (not bad, 'only #include/#pragma/#error' if not bad else 'code in chain: ' + '; '.join(bad[:3]))


_sizes = None


def k_sizes(row):
    global _sizes
    if _sizes is None:
        cmd = ('export SWG_WASM64=1 SWG_SRC_TREE="%s"; source ${EMSDK}/emsdk_env.sh >/dev/null 2>&1; source %s/flags.sh; '
               'em++ $CXXFLAGS $INC -DP13_CRYPTO_CONFIG=\\"$SWG_SRC_TREE/external/ours/library/crypto/src/shared/original/config.h\\" '
               '-fsyntax-only %s/sizes_probe.cpp' % (tree, M, H))
        p = subprocess.run(['bash', '-c', cmd], capture_output=True, text=True)
        _sizes = (p.returncode == 0, 'native x64 widths hold' if p.returncode == 0 else
                  'probe failed: ' + ' | '.join(l for l in p.stderr.split('\n') if 'error' in l)[:300])
    return _sizes


def k_grep(row):
    text = rd(os.path.join(tree, row['arg']))
    for term in row['pin'].split(' ;; '):
        sign, rx = term[0], term[1:]
        hit = re.search(rx, text, re.M) is not None
        if hit != (sign == '+'):
            return False, f'{"missing" if sign == "+" else "present"}: {rx}'
    return True, row['note'][:90]


def set_dir():
    for b in sorted(glob.glob(os.path.join(M, 'build', 'sets64', '*', 'BUILDINFO')), reverse=True):
        if re.search(r'tree=\S*' + re.escape(os.path.basename(tree)) + r'\b', rd(b)):
            return os.path.dirname(b)
    return os.path.realpath(os.path.join(M, 'build', 'current64'))


_nm = None


def k_unref(row):
    global _nm
    if _nm is None:
        d = set_dir()
        _nm = (d, subprocess.run('for a in %s/*.a; do %s/llvm-nm -C -u "$a" 2>/dev/null; done' % (d, EM),
                                 shell=True, capture_output=True, text=True).stdout)
    d, text = _nm
    hit = re.search(r'^\s*U .*' + row['arg'], text, re.M)
    return (hit is None, f'no undefined reference in {os.path.basename(d)}' if hit is None else 'referenced: ' + hit.group(0).strip())


def k_noinc(row):
    rx = re.compile(r'#\s*include\s*[<"][^">]*' + row['arg'] + r'[">]')
    for root in ('engine', 'game', 'external', 'wasm', 'nextgen'):
        for dp, _, ns in os.walk(os.path.join(tree, root)):
            for n in ns:
                if n.endswith(('.cpp', '.h', '.c', '.inc', '.hpp')):
                    f = os.path.join(dp, n)
                    try:
                        if rx.search(rd(f)):
                            return False, 'included by ' + os.path.relpath(f, tree)
                    except OSError:
                        pass
    return True, 'no TU or header in the tree includes ' + row['arg']


def k_nodefs(row):
    """arg=<archive>.a(<member regex>): that object of the tree's set defines no external code/data symbol"""
    a, mem = re.match(r'([^(]+)\((.*)\)$', row['arg']).groups()
    d = set_dir()
    text = subprocess.run([os.path.join(EM, 'llvm-nm'), '-C', '-g', '--defined-only', os.path.join(d, a)],
                          capture_output=True, text=True).stdout
    found, cur, defs = False, None, []
    for l in text.split('\n'):
        if l.endswith(':') and not l.startswith(' '):
            cur = l[:-1]
            found = found or bool(re.search(mem, cur))
        elif l.strip() and cur and re.search(mem, cur):
            defs.append(l.strip())
    if not found:
        return False, f'no member {mem} in {a} of {os.path.basename(d)}'
    return (not defs, f'{a}({mem}) defines nothing' if not defs else 'defines ' + '; '.join(defs[:3]))


NATIVE = os.path.expandvars('${SWG_LAB}/game/client-x64')   # the native HD install (x64 SwgClient_r.exe + shipped files)


def k_natabsent(row):
    """arg = files (`;`-separated, relative, `\\` or `/`) that a native caller opens/loads from the install
    directory: none may exist in the native HD install, so the native call fails like the wasm one"""
    have = {}
    for dp, _, ns in os.walk(NATIVE):
        for n in ns:
            have[os.path.relpath(os.path.join(dp, n), NATIVE).lower()] = 1
    if not os.path.isfile(os.path.join(NATIVE, 'SwgClient_r.exe')):
        return False, 'native install missing'
    present = [f for f in row['arg'].split(';') if f.replace('\\', '/').lower() in have]
    return (not present, f'none of {len(row["arg"].split(";"))} files ships with the native HD install' if not present
            else 'shipped natively: ' + ', '.join(present))


def k_natdef(row):
    """arg = <archive>|<symbol regex> defined in the tree's set; pin = regex found in the native SwgClient_r.exe strings
    (the same library is statically linked natively)"""
    a, sym = row['arg'].split('|', 1)
    d = set_dir()
    text = subprocess.run([os.path.join(EM, 'llvm-nm'), '-C', '--defined-only', os.path.join(d, a)],
                          capture_output=True, text=True).stdout
    if not re.search(r'^\S+ [TtDd] ' + sym, text, re.M):
        return False, f'{sym} not defined in {a} of {os.path.basename(d)}'
    exe = open(os.path.join(NATIVE, 'SwgClient_r.exe'), 'rb').read()
    if not re.search(row['pin'].encode(), exe):
        return False, 'native exe lacks ' + row['pin']
    return True, f'{a} defines {sym}; native exe links the same library ({row["pin"]})'


KINDS = dict(natabsent=k_natabsent, natdef=k_natdef, incl=k_incl, nodefs=k_nodefs, noinc=k_noinc, fwd=k_fwd, pin=k_pin, pragma=k_pragma, sizes=k_sizes, grep=k_grep, unref=k_unref)
lines, fails, n = [f'tree {tree}'], 0, 0
for l in rd(os.path.join(H, 'rows.tsv')).split('\n')[1:]:
    if not l.strip():
        continue
    c = l.split('\t')
    row = dict(zip(['id', 'class', 'kind', 'arg', 'pin', 'note'], c + [''] * 6))
    n += 1
    try:
        ok, why = KINDS[row['kind']](row)
    except Exception as e:
        ok, why = False, f'{type(e).__name__}: {e}'
    if ok:
        lines.append(f'PASS {row["id"]} {row["class"]} {why}')
    else:
        fails += 1
        lines.append(f'FAIL {row["id"]} {row["class"]}: {why}')
lines.append(f'p13check: {n} checks, {fails} failures')
open(out, 'w').write('\n'.join(lines) + '\n')
print('\n'.join(lines[-1:]))
sys.exit(1 if fails else 0)

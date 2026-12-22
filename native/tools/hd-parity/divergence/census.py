#!/usr/bin/env python3
"""P15 divergence census: wasm64 build vs native x64 HD client.

Usage: census.py FROZEN_TREE OUTDIR
Deterministic: same inputs -> byte-identical rows.tsv. Hand classifications come from OUTDIR/overrides.tsv
(keyed by file + snippet hash) and are re-applied on every run.
"""
import hashlib, itertools, os, re, subprocess, sys
from collections import Counter, defaultdict

TREE = os.path.realpath(sys.argv[1]); OUT = sys.argv[2]
M = os.environ.get('SWG_MASTER', os.path.expandvars('${SWG_PORT_ROOT}'))
NS = os.environ.get('SWG_UPSTREAM', os.path.expandvars('${SWG_NEXTGEN_SRC}'))
Q = os.environ.get('SWG_QUAL', os.path.expandvars('${SWG_LAB}/evidence/akhd-stack/pass44/wasm/qualification'))
G16 = os.environ.get('SWG_CODEX_DESKTOP', Q + '/desktop/world92g16')
TERR = os.environ.get('SWG_CODEX_TERRAIN', Q + '/naboo/terrain64/frozen104314')
WIN = os.environ.get('SWG_CODEX_WINDOW', Q + '/naboo/terrain64/window104314')
PRES = os.environ.get('SWG_CODEX_PRESENCE', Q + '/presence/memory64-104314')
BUILD_OBJ = os.environ.get('SWG_BUILD_OBJ', M + '/build64/obj')

SRC_EXT = ('.cpp', '.c', '.cc', '.cxx')
HDR_EXT = ('.h', '.hpp', '.hxx', '.inl', '.inc', '.def')

def sh(s): return hashlib.sha1(s.encode('utf-8', 'replace')).hexdigest()[:12]
def norm(s): return re.sub(r'\s+', ' ', s).strip()
def read(p):
    try:
        with open(p, encoding='utf-8', errors='replace') as f: return f.read()
    except OSError: return None

# ---------------------------------------------------------------- scope
def lib_root(rel):
    p = rel.split('/')
    if p[0] in ('engine', 'game', 'external') and len(p) >= 4: return '/'.join(p[:4])
    if p[0] in ('nextgen', 'wasm') and len(p) >= 2: return '/'.join(p[:2])
    return p[0]

frozen_own = set()
for line in (read(os.path.join(TREE, 'FROZEN.sha256')) or '').splitlines():
    parts = line.split(None, 1)
    if len(parts) == 2: frozen_own.add(parts[1].strip().lstrip('./'))

def pinned_set():
    """The published sets64 directory whose BUILDINFO names this frozen tree (newest first)."""
    if os.environ.get('SWG_SET'): return os.environ['SWG_SET']
    d = os.path.join(M, 'build/sets64')
    for name in sorted(os.listdir(d), reverse=True) if os.path.isdir(d) else []:
        bi = read(os.path.join(d, name, 'BUILDINFO')) or ''
        if re.search(r'^tree=%s$' % re.escape(os.path.basename(TREE)), bi, re.M): return os.path.join(d, name)
    return None

SET = pinned_set()
members = []
if SET:
    for a in sorted(os.listdir(SET)):
        if a.endswith('.a'):
            members += subprocess.run(['llvm-ar', 't', os.path.join(SET, a)], capture_output=True, text=True).stdout.split()
else:  # no pinned set: fall back to the live object tree (not reproducible; recorded in counts.txt)
    for root, _, fs in os.walk(BUILD_OBJ): members += [f for f in fs if f.endswith('.o')]
compiled = set()
for f in sorted(members):
    if not f.endswith('.o'): continue
    base = f[:-2].replace('__', '/')
    for e in SRC_EXT:
        if os.path.exists(os.path.join(TREE, base + e)): compiled.add(base + e); break
# Wrapper TUs (src/linux/X.cpp that #include a native .cpp/.c by relative path) compile that file: count it as compiled.
for c in sorted(compiled):
    if '/src/linux/' not in c: continue
    for inc in re.findall(r'^\s*#\s*include\s+"([^"]+\.(?:cpp|c|cc|cxx))"', read(os.path.join(TREE, c)) or '', re.M):
        tgt = os.path.normpath(os.path.join(os.path.dirname(c), inc))
        if not tgt.startswith('..') and os.path.exists(os.path.join(TREE, tgt)): compiled.add(tgt)
codex_units = set()
for line in (read(os.path.join(TERR, 'paths')) or '').splitlines():
    l = line.strip()
    if '/.src-trees/' in l: l = l.split('/.src-trees/', 1)[1].split('/', 1)[1]
    if l: compiled.add(l); codex_units.add(l)
compiled_libs = {lib_root(c) for c in compiled}

# Compiled by build64 but never linked into SwgClient (tool libraries; NOTES.md "Status").
NOT_LINKED = ('engine/shared/library/sharedTemplate/', 'engine/shared/library/sharedTemplateDefinition/')

def scope_of(rel):
    if rel.startswith(NOT_LINKED): return None
    if rel in compiled: return 'compiled'
    if rel in frozen_own: return 'layer'
    if rel.endswith(HDR_EXT) and lib_root(rel) in compiled_libs: return 'header'
    return None

def tree_files():
    out = []
    for root, dirs, files in os.walk(TREE, followlinks=True):
        dirs[:] = sorted(d for d in dirs if not d.startswith('.'))
        for f in sorted(files):
            if not f.endswith(SRC_EXT + HDR_EXT): continue
            rel = os.path.relpath(os.path.join(root, f), TREE)
            if '/test/' in '/' + rel or '/tests/' in '/' + rel: continue
            s = scope_of(rel)
            if s: out.append((rel, s))
    return out

# ---------------------------------------------------------------- owner / severity heuristics
GFX = [('critic10', r'shadow|ShadowVolume|ContactShadow|caster'),
       ('terrain10', r'clientTerrain|sharedTerrain|Terrain|River|Water|Reflection|anisotrop'),
       ('material10', r'shader|Shader|material|Material|GL07|Gl07|clientTextureRenderer'),
       ('codex', r'clientGraphics|clientParticle|Direct3d|direct3d|dpvs|DPVS|draw/|WebGL|Gl08|Graphics|Texture|RenderWorld|Grade|Present|Movie_')]
OWN = [('video', r'Movie|Bink|bink|Video|videocapture'),
       ('P2 audio', r'clientAudio|Audio|Sound|Miles|miles|mss|Vivox|vivox|AIL_'),
       ('P11 input/window', r'clientDirectInput|dinput|DirectInput|Win32User|Win32Gdi|Ime|IME|Keyboard|Mouse|Cursor|Clipboard|Window|Joystick|TrackIr|trackIr|lcdui|library_swg_win32|ui/|/ui/|clientUserInterface|swgClientUserInterface|sharedIoWin|InputMap'),
       ('P12 files', r'sharedFile|OsFile|TreeFile|fileInterface|ConfigFile|Registry|Iff|localization'),
       ('network', r'sharedNetwork|udplibrary|winsock|Winsock|Tcp|Udp|HTTP|blat|Connection|Network|Socket|libEverQuestTCG'),
       ('P13 kernel/system', r'sharedFoundation|sharedDebug|sharedThread|sharedSynchronization|sharedMemoryManager|PlatformGlue|Win32Kernel|WasmCrt|win32/include|wasm/include|wchar|Wide|sharedMath|sharedCompression|sharedRandom|archive|crypto|unicode|stlport|WinMain|Os\.|Clock|Timer|Thread|Mutex|Crash|Report')]

def owner_for(path, text=''):
    for o, rx in GFX:
        if re.search(rx, path): return o
    for o, rx in OWN:
        if re.search(rx, path): return o
    blob = text[:4000]
    for o, rx in GFX:
        if re.search(r'\b(' + rx + r')', blob): return o
    return 'new'

LOGRX = re.compile(r'\b(DEBUG_REPORT_LOG|REPORT_LOG|DEBUG_WARNING|WARNING|LOG|DEBUG_OUTPUT_CHANNEL|OutputDebugString\w*|printf|fprintf|sprintf|snprintf|_vsnprintf|REPORT|DEBUG_REPORT_PRINT|PROFILER_\w+|NP_PROFILER\w*|DEBUG_FATAL|FATAL|DEBUG_FATAL_IF|UNREF|VTune\w*|PerformanceTimer|Profiler\w*)\b')
PREPROC_ONLY = re.compile(r'^\s*#\s*(include|pragma|define|undef|error|warning|import|line)\b')
DECL = re.compile(r'^\s*(typedef\b|using\b|class\s+\w+\s*;|struct\s+\w+\s*;|extern\b|namespace\b|template\s*<|enum\b|//|static_assert|#)')
VISIBLE_OWNERS = {'P11 input/window', 'P2 audio', 'video', 'network', 'P12 files', 'codex', 'material10', 'terrain10', 'critic10'}

def strip_comments(s):
    s = re.sub(r'/\*.*?\*/', lambda m: '\n' * m.group(0).count('\n'), s, flags=re.S)
    return re.sub(r'//[^\n]*', '', s)

def body_kind(lines):
    code = [l for l in strip_comments('\n'.join(lines)).split('\n') if l.strip()]
    if not code: return 'empty'
    if all(PREPROC_ONLY.match(l) for l in code): return 'preproc'
    if all(DECL.match(l) or PREPROC_ONLY.match(l) or l.strip() in ('{', '}', '};') for l in code): return 'decl'
    if all(LOGRX.search(l) or l.strip() in ('{', '}', ';') or PREPROC_ONLY.match(l) for l in code): return 'log'
    if any(re.search(r'\bW64|SWG_W64_FMT|PRI[du]64|%ll|%I64|%z', l) for l in code) and len(code) <= 6: return 'fmt'
    return 'code'

# ---------------------------------------------------------------- preprocessor evaluation
INTEREST = ['PLATFORM_WASM', '__EMSCRIPTEN__', '__wasm64__', '__wasm__', '__wasm32__', 'PLATFORM_LINUX', 'PLATFORM_WIN32',
            '_WIN32', '_WIN64', '_M_X64', '_M_AMD64', '_M_IX86', '_MSC_VER', 'WIN32', '_WINDOWS', 'linux', 'LINUX', '__linux__',
            '__linux', '__unix__', '__GNUC__', '__clang__', '__x86_64__', '__i386__', '__APPLE__', 'NDEBUG', '__LP64__', '_LP64']
INTEREST_RX = re.compile(r'\b(' + '|'.join(map(re.escape, INTEREST)) + r'|SWG_WASM\w*)\b')
NATIVE = {'_WIN32': 1, '_WIN64': 1, '_M_X64': 100, '_M_AMD64': 100, '_MSC_VER': 1800, 'WIN32': 1, '_WINDOWS': 1,
          'PLATFORM_WIN32': 1, 'NDEBUG': 1}
WASM = {'PLATFORM_WASM': 1, '__EMSCRIPTEN__': 1, '__wasm64__': 1, '__wasm__': 1, 'PLATFORM_LINUX': 1, 'linux': 1,
        'LINUX': 1, '__unix__': 1, '__GNUC__': 4, '__LP64__': 1, '_LP64': 1, '__clang__': 1, 'SWG_WASM_NO_OWNER_CAPTURE': 1, 'SWG_WASM64': 1}
LIB_DEFS = {'ui': {'WIN32': 1, '_WIN32': 1}, 'lcdui_src': {'WIN32': 1, '_MSC_VER': 1800},
            'blat194': {'WIN32': 1}, 'libEverQuestTCG': {'WIN32': 1}}

def env_wasm(rel):
    e = dict(WASM)
    for lib, d in LIB_DEFS.items():
        if '/' + lib + '/' in '/' + rel: e.update(d)
    return e

TOK = re.compile(r'defined\s*\(\s*(\w+)\s*\)|defined\s+(\w+)|(0[xX][0-9a-fA-F]+|\d+)[uUlL]*|(\w+)|(&&|\|\||==|!=|<=|>=|<<|>>|[!<>()+\-*/%?:~&|^])')

def compile_cond(expr):
    """Return (python-expr-template, set of identifiers) or None."""
    out, ids = [], set()
    pos = 0
    expr = strip_comments(expr).strip()
    while pos < len(expr):
        if expr[pos].isspace(): pos += 1; continue
        m = TOK.match(expr, pos)
        if not m: return None
        pos = m.end()
        if m.group(1) or m.group(2):
            n = m.group(1) or m.group(2); ids.add(n); out.append('D(%r)' % n)
        elif m.group(3):
            out.append(str(int(m.group(3), 0)))
        elif m.group(4):
            n = m.group(4); ids.add(n); out.append('V(%r)' % n)
        else:
            op = m.group(5)
            out.append({'&&': ' and ', '||': ' or ', '!': ' not '}.get(op, op))
    if out and '?' in out: return None
    return ''.join(out), ids

def evaluate(tmpl, env):
    def D(n): return 1 if n in env and env[n] is not None else 0
    def V(n): return env.get(n) or 0
    try: return bool(eval(tmpl, {'D': D, 'V': V, '__builtins__': {}}))
    except Exception: return None

def directives(text):
    """Yield (lineno, kind, cond) for conditional directives (continuations joined)."""
    lines = text.split('\n'); i = 0
    while i < len(lines):
        l = lines[i]; start = i
        m = re.match(r'\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b(.*)', l)
        if m:
            body = m.group(2)
            while body.rstrip().endswith('\\') and i + 1 < len(lines):
                i += 1; body = body.rstrip()[:-1] + ' ' + lines[i]
            yield start + 1, m.group(1), body.strip()
        i += 1

def chains(text):
    """Return list of (branches, endline, parent) in source order; parent = (index of enclosing chain, branch idx) or None."""
    stack, res = [], []
    for ln, kind, cond in directives(text):
        if kind in ('if', 'ifdef', 'ifndef'):
            if kind == 'ifdef': cond = 'defined(%s)' % (cond.split() or ['_'])[0]
            elif kind == 'ifndef': cond = '!defined(%s)' % (cond.split() or ['_'])[0]
            else: cond = subst(cond)
            parent = (stack[-1][1], len(res[stack[-1][1]][0]) - 1) if stack else None
            res.append([[(ln, kind, cond)], None, parent]); stack.append((None, len(res) - 1))
        elif kind == 'elif' and stack: res[stack[-1][1]][0].append((ln, kind, subst(cond)))
        elif kind == 'else' and stack: res[stack[-1][1]][0].append((ln, kind, '1'))
        elif kind == 'endif' and stack:
            _, i = stack.pop(); res[i][1] = ln
    return [(c, e, p) for c, e, p in res if e is not None]

def taken_sets(chain, base_env, rel=None):
    ids = set()
    for _, _, c in chain:
        cc = compile_cond(c)
        if cc: ids |= cc[1]
    unknown = sorted(i for i in ids if i not in INTEREST and not i.startswith('SWG_W'))[:6]
    out = set()
    for vals in itertools.product([None, 1], repeat=len(unknown)):
        e = {u: v for u, v in zip(unknown, vals)}; e.update(base_env)
        out.add(taken(chain, e))
    return out

def taken(branches, env):
    for idx, (_, _, cond) in enumerate(branches):
        cc = compile_cond(cond)
        if cc is None: return None
        v = evaluate(cc[0], env)
        if v is None: return None
        if v: return idx
    return -1

# ---------------------------------------------------------------- rows
ROWS = []   # dict rows
EQUAL = []  # non-divergent branch sites (audit)
TYPEONLY = []

def add(part, file, line, category, owner, severity, key, desc, scope, evidence='', status='open'):
    ROWS.append(dict(part=part, file=file, line=line, category=category, owner=owner, severity=severity, key=key, status=status,
                     desc=desc.replace('\t', ' ').replace('\n', ' ')[:300], scope=scope,
                     evidence=evidence.replace('\t', ' ').replace('\n', ' ')[:200]))

def short(lines, n=90):
    s = norm(' '.join(l.strip() for l in strip_comments('\n'.join(lines)).split('\n') if l.strip()))
    return s[:n] + ('...' if len(s) > n else '')

FILE_MACROS = {}

def file_macros(text):
    """Object-like macros #defined exactly once in the file (e.g. '#define TRY_FOR_SSE WIN32')."""
    d = defaultdict(list)
    for m in re.finditer(r'^[ \t]*#[ \t]*define[ \t]+(\w+)[ \t]+([^\n]*)$', text, re.M):
        d[m.group(1)].append(strip_comments(m.group(2)).strip())
    return {k: v[0] for k, v in d.items() if len(v) == 1 and v[0] and k not in INTEREST and re.fullmatch(r'[\w\s()!&|<>=+-]+', v[0])}

def subst(cond):
    for _ in range(3):
        new = re.sub(r'(?<!defined\()(?<!defined )\b(\w+)\b', lambda m: '(' + FILE_MACROS[m.group(1)] + ')' if m.group(1) in FILE_MACROS else m.group(1), cond)
        if new == cond: break
        cond = new
    return cond

def branch_scan(rel, text, scope, label=None):
    label = label or rel
    FILE_MACROS.clear(); FILE_MACROS.update(file_macros(text))
    lines = text.split('\n')
    seen = Counter()
    ch = chains(text)
    we0 = env_wasm(rel)
    reach = []  # per chain: (native-reachable, wasm-reachable)
    for idx, (chain, endln, parent) in enumerate(ch):
        if parent is None: rn = rw = True
        else:
            pi, pb = parent; prn, prw = reach[pi]
            pc = ch[pi][0]
            rn = prn and pb in taken_sets(pc, NATIVE)
            rw = prw and pb in taken_sets(pc, we0)
        reach.append((rn, rw))
    for idx, (chain, endln, parent) in enumerate(ch):
        conds = ' '.join(c for _, _, c in chain)
        if not INTEREST_RX.search(conds): continue
        if not (reach[idx][0] and reach[idx][1]): continue  # nested in code only one side compiles: covered by the enclosing row
        ids = set()
        for _, _, c in chain:
            cc = compile_cond(c)
            if cc: ids |= cc[1]
        unknown = sorted(i for i in ids if i not in INTEREST and not i.startswith('SWG_W'))[:6]
        we = env_wasm(rel)
        diff_seen, same_seen, n_i, w_i, failed = False, False, None, None, False
        for vals in itertools.product([None, 1], repeat=len(unknown)):
            extra = {u: v for u, v in zip(unknown, vals)}
            ne = dict(extra); ne.update(NATIVE)
            wx = dict(extra); wx.update(we)
            a, b = taken(chain, ne), taken(chain, wx)
            if a is None or b is None: failed = True; break
            if a != b:
                if not diff_seen: n_i, w_i = a, b
                diff_seen = True
            else: same_seen = True
        first = chain[0]
        snippet = norm(lines[first[0] - 1])
        seen[snippet] += 1
        key = sh(label + '|' + snippet + '|%d' % seen[snippet])
        bounds = [c[0] for c in chain] + [endln]
        def blk(i):
            if i is None or i < 0: return []
            return lines[bounds[i]:bounds[i + 1] - 1]
        if failed:
            add('branch', label, first[0], 'branch-unparsed', owner_for(label), 'latent', key,
                'conditional not machine-evaluable: %s; hand-classify' % snippet[:120], scope)
            continue
        if not diff_seen:
            EQUAL.append((label, first[0], key, snippet[:160]))
            continue
        nb, wb = blk(n_i), blk(w_i)
        if any('SWG_W64' in l for l in nb + wb) and body_kind(nb) in ('empty', 'preproc') and body_kind(wb) in ('empty', 'preproc'):
            EQUAL.append((label, first[0], key, 'W64 printf-width macro block (same printed value as x64): ' + snippet[:120]))
            continue
        nk, wk = body_kind(nb), body_kind(wb)
        cond_note = ' (only for some values of %s)' % ','.join(unknown) if same_seen else ''
        if nk in ('empty', 'preproc', 'decl') and wk in ('empty', 'preproc', 'decl'):
            cat, sev = 'branch-build-plumbing', 'cosmetic-log'
        elif nk == 'fmt' or wk == 'fmt':
            cat, sev = 'branch-format', 'cosmetic-log'
        elif wk in ('empty', 'preproc', 'decl') and nk not in ('empty', 'preproc', 'decl'):
            cat = 'branch-skip'
            sev = 'cosmetic-log' if nk == 'log' else None
        elif nk in ('empty', 'preproc', 'decl'):
            cat = 'branch-wasm-only'
            sev = 'cosmetic-log' if wk == 'log' else None
        else:
            cat = 'branch-alter'
            sev = 'cosmetic-log' if nk == 'log' and wk in ('log', 'empty') else None
        own = owner_for(label, '\n'.join(nb + wb))
        if sev is None:
            sev = 'player-visible' if own in VISIBLE_OWNERS and scope != 'header-unused' else 'latent'
            if re.search(r'sharedDebug|Profiler|VTune|DebugMonitor|Crash|MiniDump|BugReport', label): sev = 'cosmetic-log'
        desc = 'native: %s | wasm: %s' % (short(nb, 110) or '(nothing)', short(wb, 110) or '(nothing)')
        add('branch', label, first[0], cat, own, sev, key, desc + cond_note, scope, snippet[:150])

# ---------------------------------------------------------------- stubs
UNSUP = re.compile(r'\b(ERROR_NOT_SUPPORTED|ERROR_CALL_NOT_IMPLEMENTED|E_NOTIMPL|DIERR_UNSUPPORTED|DSERR_UNSUPPORTED|'
                   r'MMSYSERR_NOTSUPPORTED|WSAEOPNOTSUPP|WSAEAFNOSUPPORT|EOPNOTSUPP|ENOSYS|D3DERR_NOTAVAILABLE)\b')
STUBCOMMENT = re.compile(r'(not supported|unsupported|not implemented|unimplemented|no-op|\bnoop\b|\bstub\b|\bstubs\b|TODO|FIXME|'
                         r'in the browser|no browser|not available|not yet|ignored|does nothing|nothing to do|has no effect|'
                         r'cannot .{0,30}(wasm|browser)|no (wasm|browser|web) )', re.I)
TRAP = re.compile(r'\b(abort\s*\(|__builtin_trap|__builtin_unreachable|emscripten_throw_\w+|emscripten_force_exit|'
                  r'assert\s*\(\s*(0|false)\s*\)|(?<!DEBUG_)FATAL\s*\(\s*true|std::terminate)')
CONSTRET = re.compile(r'^return\s*\(?\s*(0|0u|0L|-1|1|FALSE|TRUE|false|true|NULL|nullptr|S_OK|S_FALSE|DI_OK|DS_OK|D3D_OK|'
                      r'ERROR_SUCCESS|NO_ERROR|INVALID_HANDLE_VALUE|SOCKET_ERROR|E_\w+|\w*ERR\w*|ERROR_\w+|\"\"|0\.0f?|L\"\")\s*\)?\s*;$')
KEYWORDS = {'if', 'for', 'while', 'switch', 'catch', 'return', 'sizeof', 'do', 'else', 'try', 'defined', 'decltype', 'alignof',
            'static_assert', 'namespace', 'extern', 'union', 'struct', 'class', 'enum'}

def blank_strings(s):
    return re.sub(r'"(\\.|[^"\\\n])*"|\'(\\.|[^\'\\\n])*\'', lambda m: '"' + ' ' * (len(m.group(0)) - 2) + '"', s)

def functions(text):
    """Yield (name, header_line, body_text, body_start_line) for C/C++ function definitions."""
    raw = text
    s = blank_strings(strip_comments(text))
    s = re.sub(r'^[ \t]*#[^\n]*', lambda m: ' ' * len(m.group(0)), s, flags=re.M)
    depth = 0; i = 0; n = len(s); last_stmt = 0
    linestarts = [0]
    for idx, ch in enumerate(s):
        if ch == '\n': linestarts.append(idx + 1)
    import bisect
    def lineno(pos): return bisect.bisect_right(linestarts, pos)
    while i < n:
        ch = s[i]
        if ch == '{':
            header = s[max(last_stmt, i - 800):i]
            name = None
            h = re.sub(r'(\s|\bconst\b|\boverride\b|\bnoexcept\b|\bfinal\b|\bvolatile\b)+$', '', header)
            h = re.sub(r'\bthrow\s*\([^()]*\)$', '', h).rstrip()
            if h.endswith(')'):
                d2 = 0; k2 = len(h) - 1
                while k2 >= 0:
                    if h[k2] == ')': d2 += 1
                    elif h[k2] == '(':
                        d2 -= 1
                        if d2 == 0: break
                    k2 -= 1
                nm_m = re.search(r'([~A-Za-z_][\w:~]*)\s*$', h[:max(k2, 0)])
                if k2 > 0 and nm_m:
                    nm = nm_m.group(1)
                    pre = h[:nm_m.start()].rstrip()
                    ctor_init = pre.endswith(',') or (pre.endswith(':') and not pre.endswith('::'))
                    if nm.split('::')[-1] not in KEYWORDS and not pre.endswith('=') and not ctor_init:
                        name = nm
            # find matching brace
            d = 0; j = i
            while j < n:
                if s[j] == '{': d += 1
                elif s[j] == '}':
                    d -= 1
                    if d == 0: break
                j += 1
            if name:
                yield name, lineno(i - len(header) + len(header) - len(header.lstrip())), s[i + 1:j], header
                i = j + 1; last_stmt = i; continue
            last_stmt = i + 1; i += 1; continue
        if ch in ';}': last_stmt = i + 1
        i += 1

def trivial(body):
    b = re.sub(r'\(\s*void\s*\)\s*\w+(\s*\[[^\]]*\])?\s*;|UNREF\s*\([^;]*\)\s*;|UNREFERENCED_PARAMETER\s*\([^;]*\)\s*;|'
               r'static_cast\s*<\s*void\s*>\s*\([^;]*\)\s*;|\(void\)\s*\([^;]*\)\s*;', '', body)
    b = norm(b)
    if b == '': return 'empty-body'
    if CONSTRET.match(b): return 'const-return:' + b[6:].strip(' ;()')
    return None

VIS_NAME = re.compile(r'Window|Cursor|Clip|Show|MessageBox|Sound|Audio|Play|Volume|Ime|Imm|Keyboard|Key|Mouse|Joystick|Effect|'
                      r'Display|Monitor|Gamma|Movie|Video|Font|Focus|Caption|Title|Icon|Url|Shell|Browser|AIL_|Draw|Paint|Text|'
                      r'Screen|Resolution|Present|Acquire|Poll|Device|Rect|DC|Brush|Pen|Bitmap|Menu|Dialog|Accel|Caret|Beep|'
                      r'send|recv|connect|Socket|Http|Host', re.I)
LOG_NAME = re.compile(r'Log|Debug|Trace|Profile|Report|OutputDebug|Perf|Symbol|MiniDump|Stack|Crash|VTune|Lint', re.I)

def stub_sev(name, own):
    if LOG_NAME.search(name): return 'cosmetic-log'
    if VIS_NAME.search(name) or own in ('P2 audio', 'video', 'P11 input/window'): return 'player-visible'
    return 'latent'

def stub_scan(label, text, scope, own_hint=None):
    lines = text.split('\n'); seen = Counter()
    def k(snip):
        seen[snip] += 1; return sh(label + '|' + snip + '|%d' % seen[snip])
    own0 = own_hint or owner_for(label)
    for name, ln, body, header in functions(text):
        if name.split('::')[-1].startswith('~') or 'operator' in name: continue
        parts = name.split('::')
        if len(parts) >= 2 and parts[-1] == parts[-2]: continue
        t = trivial(body)
        bl = ln - 1; bodylines = lines[bl:bl + body.count('\n') + 2]
        raw_body = '\n'.join(bodylines)
        cm = STUBCOMMENT.search(raw_body) or STUBCOMMENT.search(lines[bl - 1] if bl > 0 else '')
        um = UNSUP.search(body)
        own = own0 if own0 != 'new' else owner_for(label + ' ' + name)
        if um and re.search(r'return[^;]*' + re.escape(um.group(1)), body):
            add('stub', label, ln, 'stub-unsupported-return', own, stub_sev(name, own), k(name + '|unsup'),
                '%s returns %s; native performs the operation' % (name, um.group(1)), scope, short([raw_body], 140))
        elif t:
            if len(body) > 400: continue
            add('stub', label, ln, 'stub-' + t.split(':')[0], own, stub_sev(name, own), k(name + '|' + t),
                '%s: %s in wasm (no-op shim); native has effects or real result' % (name, t.replace('const-return:', 'returns ')),
                scope, (cm.group(0) if cm else ''))
        elif cm and len(body) < 1500:
            add('stub', label, ln, 'stub-commented', own, stub_sev(name, own), k(name + '|cm'),
                '%s: body marked "%s"' % (name, cm.group(0)), scope, short([raw_body], 140))
    for i, l in enumerate(lines, 1):
        if TRAP.search(strip_comments(l)) and not l.strip().startswith('//'):
            add('stub', label, i, 'stub-trap', own0, 'latent', k(norm(l)), 'trap/abort in wasm path: ' + norm(l)[:150], scope)

JSFN = re.compile(r'^\s*([A-Za-z_$][\w$]*)\s*:\s*(?:function\s*\(([^)]*)\)|\(([^)]*)\)\s*=>)\s*\{', re.M)
def js_scan(label, text, own):
    seen = Counter(); lines = text.split('\n')
    for m in JSFN.finditer(text):
        name = m.group(1)
        if name.endswith('__deps') or name.endswith('__sig') or name.startswith('$'): pass
        # matching brace
        i = m.end() - 1; d = 0; j = i
        while j < len(text):
            if text[j] == '{': d += 1
            elif text[j] == '}':
                d -= 1
                if d == 0: break
            j += 1
        body = text[i + 1:j]; ln = text.count('\n', 0, m.start()) + 1
        b = norm(strip_comments(body))
        cm = STUBCOMMENT.search(body)
        seen[name] += 1; key = sh(label + '|' + name + '|%d' % seen[name])
        if b == '' or re.fullmatch(r'return\s*(0|1|-1|true|false|null|undefined)?\s*;?', b):
            add('stub', label, ln, 'stub-js-noop', own, stub_sev(name, own), key,
                'JS import %s is a no-op (%s); native Win32 call has effects' % (name, b or 'empty'), 'layer')
        elif cm and len(body) < 1200:
            add('stub', label, ln, 'stub-commented', own, stub_sev(name, own), key,
                'JS import %s: body marked "%s"' % (name, cm.group(0)), 'layer', short([body], 140))

# ---------------------------------------------------------------- patch hunks
def udiff(a, b, la, lb):
    p = subprocess.run(['diff', '-u', '--label', la, '--label', lb, a, b], capture_output=True, text=True, errors='replace')
    return p.stdout

def hunks(diff_text):
    cur = None; out = []
    for l in diff_text.split('\n'):
        m = re.match(r'@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@', l)
        if m:
            cur = {'old': int(m.group(1)), 'new': int(m.group(2)), 'minus': [], 'plus': [], 'firstnew': None, 'off': 0}
            out.append(cur); continue
        if cur is None or l.startswith('---') or l.startswith('+++'): continue
        if l.startswith('-'): cur['minus'].append(l[1:]); cur['firstnew'] = cur['firstnew'] or cur['new'] + cur['off']
        elif l.startswith('+'):
            cur['plus'].append(l[1:]); cur['firstnew'] = cur['firstnew'] or cur['new'] + cur['off']; cur['off'] += 1
        elif l.startswith(' '): cur['off'] += 1
    return out

def unwrap_w64(s):
    # SWG_W64_FMT(T, x) / FMTL(T, N, x) / FMTP(T, x) -> x  (wasm64 printf width casts: identical value to native x64)
    while True:
        m = re.search(r'\bSWG_W64_FMT[LP]?\s*\(', s)
        if not m: return s
        i = m.end(); d = 1; args = []; start = i
        while i < len(s) and d:
            if s[i] == '(': d += 1
            elif s[i] == ')':
                d -= 1
                if d == 0: break
            elif s[i] == ',' and d == 1: args.append(s[start:i]); start = i + 1
            i += 1
        args.append(s[start:i])
        s = s[:m.start()] + args[-1].strip() + s[i + 1:]

def w64_block(lines):
    code = [l for l in strip_comments('\n'.join(lines)).split('\n') if l.strip()]
    return bool(code) and any('SWG_W64' in l for l in code) and all(PREPROC_ONLY.match(l) or re.match(r'\s*#\s*(if|ifdef|ifndef|else|elif|endif)\b', l) for l in code)

def spelling_norm(lines):
    if w64_block(lines): return ''
    s = unwrap_w64(strip_comments('\n'.join(lines)))
    s = '\n'.join(l for l in s.split('\n') if not re.match(r'\s*(#\s*include|class\s+\w+\s*;|struct\s+\w+\s*;|using\s+std::type_info\s*;)', l))
    s = re.sub(r'\btypename\b|\btemplate\s*<\s*>|\bthis\s*->|\bArchive::|\bstd::', '', s)
    s = re.sub(r'\b(reinterpret_cast|static_cast|const_cast)\s*<[^<>]*(<[^<>]*>)?[^<>]*>', '', s)
    s = re.sub(r'\b(SWG_W64_\w+|W64_\w+)\b', '', s)
    s = re.sub(r'\s+', '', s)
    return s

def patch_rows(label, diff_text, scope, own_hint=None):
    seen = Counter()
    for h in hunks(diff_text):
        if not h['minus'] and not h['plus']: continue
        snippet = norm(' '.join(h['plus'] or h['minus']))[:200]
        seen[snippet] += 1; key = sh(label + '|' + snippet + '|%d' % seen[snippet])
        ln = h['firstnew'] or h['new']
        if spelling_norm(h['minus']) == spelling_norm(h['plus']):
            TYPEONLY.append((label, ln, key, snippet[:160])); continue
        plus_code = [l for l in h['plus'] if l.strip()]
        wasm_gated = any(INTEREST_RX.search(l) for l in plus_code)
        allfmt = all(re.search(r'SWG_W64|PRI|%ll|%z|W64', l) or not l.strip() for l in h['plus'] + h['minus'])
        if allfmt:
            TYPEONLY.append((label, ln, key, snippet[:160])); continue
        cat = 'patch-wasm-gated' if wasm_gated else 'patch-logic'
        own = own_hint or owner_for(label, '\n'.join(h['plus']))
        pk, mk = body_kind(h['plus']), body_kind(h['minus'])
        sev = 'cosmetic-log' if pk in ('log', 'empty', 'decl', 'preproc') and mk in ('log', 'empty', 'decl', 'preproc') else (
            'player-visible' if own in VISIBLE_OWNERS else 'latent')
        add('patch', label, ln, cat, own, sev, key,
            'upstream: %s | ours: %s' % (short(h['minus'], 110) or '(nothing)', short(h['plus'], 110) or '(nothing)'), scope)

# ---------------------------------------------------------------- graphics stub symbols
# Published link and graphics set (2026-12-21, Unowned-2; inputs only): resolved by ../pair.py from what the published
# app actually linked (pairing file, else the app dir named for the tree's set or the tree: build64-live133-<set>,
# web64-set3-<tree>.build, ...); the graphics set is the dir whose clientGraphics.a that link.map pulled (live133/set1,
# freeze44/p11/set3, ...). pair.py refuses rather than fall back to a link of another set (exit 3 here too);
# SWG_ALLOW_LINK_FALLBACK=1 audits an unpublished tree against the newest link (LINK MISMATCH). Overrides:
# SWG_PUBLISHED_LINK, SWG_CODEX_GFXSET. The trapping-stub list is the set's `required` file when it has one.
def published_pair():
    p = subprocess.run([sys.executable, '-I', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'pair.py'), TREE],
                       capture_output=True, text=True)
    if p.returncode != 0:
        sys.stderr.write(p.stderr + 'divergence census: no verified published pair for %s; refusing\n' % os.path.basename(TREE))
        sys.exit(3)
    import shlex
    kv = {l.split('=', 1)[0]: (shlex.split(l.split('=', 1)[1]) or [''])[0] for l in p.stdout.splitlines() if '=' in l}
    return kv.get('PAIR_LINK', ''), kv.get('PAIR_NOTE', ''), kv.get('PAIR_GFXSET', '')
LINK, LINK_NOTE, GFXSET = published_pair()
LINKMAP = read(os.path.join(LINK, 'link.map')) or ''
UNDEF = set(l.strip() for l in (read(os.path.join(LINK, 'undefined.txt')) or '').splitlines() if l.strip())
STUB_LINKED = set(re.findall(r'graphics-stub64/[^\s(]+\.a\([^)]*\):\(([^)\s]+)\)', LINKMAP))

def gfx_rows():
    symf = os.path.join(GFXSET, 'required') if GFXSET and os.path.isfile(os.path.join(GFXSET, 'required')) else \
        os.path.join(M, 'app/graphics-stub64/symbols.txt')
    syms = [l.strip() for l in (read(symf) or '').splitlines() if l.strip()]
    if GFXSET:
        archives = [os.path.join(GFXSET, a) for a in ('clientGraphics.a', 'sharedTerrain.a', 'clientTerrain.a', 'clientParticle.a',
                    'clientTextureRenderer.a', 'dpvs5/dpvs.a', 'shader1/libswg_shader.a', 'screen1/libswg_webgl.a')]
    else:
        archives = [os.path.join(TERR, a) for a in ('sharedTerrain.a', 'clientTerrain.a', 'clientParticle.a', 'clientTextureRenderer.a')]
        archives += [os.path.join(WIN, 'clientGraphics.a'), os.path.join(PRES, 'dpvs5/dpvs.a'), os.path.join(PRES, 'shader1/libswg_shader.a')]
    defined = {}
    for a in archives:
        if not os.path.exists(a): continue
        p = subprocess.run(['llvm-nm', '--defined-only', '-g', a], capture_output=True, text=True, errors='replace')
        for l in p.stdout.split('\n'):
            parts = l.split()
            if len(parts) >= 3 and parts[1] not in ('U', 'w', 'v'):
                defined.setdefault(parts[2], os.path.basename(os.path.dirname(a)) + '/' + os.path.basename(a))
    dem = subprocess.run(['llvm-cxxfilt'], input='\n'.join(syms), capture_output=True, text=True).stdout.split('\n')
    groups = defaultdict(list)
    for s, d in zip(syms, dem):
        cls = d.split('(')[0]
        cls = cls.rsplit('::', 1)[0] if '::' in cls else '(free)'
        cls = re.sub(r'^(vtable for|typeinfo for|typeinfo name for|guard variable for)\s+', '', cls)
        groups[cls].append((s, d))
    by_class = {}
    for cls in sorted(groups):
        items = groups[cls]
        unres = [d for s, d in items if s not in defined]
        provider = Counter(defined[s] for s, _ in items if s in defined).most_common(1)
        hdr = find_class_decl(cls)
        own = owner_for(cls + ' ' + (hdr[0] if hdr else '') + ' Graphics')
        key = sh('gfxstub|' + cls)
        status = 'all %d resolved by %s' % (len(items), provider[0][0]) if not unres else '%d of %d UNRESOLVED in latest Memory64 renderer set' % (len(unres), len(items))
        sev = 'player-visible'  # a class whose symbols the published link takes from graphics-stub64 traps at run time
        trap = [s for s, _ in items if s in STUB_LINKED]; undef = [s for s, _ in items if s in UNDEF]
        lk = os.path.relpath(LINK, M)
        if LINKMAP and not trap and not undef and not unres:
            # the published link resolves every symbol of the class from the real renderer archives: census-proved
            add('gfxstub', hdr[0] if hdr else 'app/graphics-stub64/symbols.txt', hdr[1] if hdr else 0,
                'gfxstub-linked-trap', own, sev, key,
                '%s: all %d symbols resolved by %s in the published link %s; 0 graphics-stub64 members linked, none undefined' % (
                    cls, len(items), provider[0][0] if provider else '?', lk), 'gfx-stub', status='archive-present')
        else:
            add('gfxstub', hdr[0] if hdr else 'app/graphics-stub64/symbols.txt', hdr[1] if hdr else 0,
                'gfxstub-unresolved' if unres else 'gfxstub-linked-trap', own, sev, key,
                '%s: %d symbols trap via graphics-stub64 in the published wasm64 link %s (native: real renderer); %s%s%s' % (
                    cls, len(trap) if LINKMAP else len(items), lk, status, ('; %d undefined at link' % len(undef)) if undef else '',
                    ('; e.g. ' + '; '.join(u[:60] for u in unres[:3])) if unres else ''), 'gfx-stub')
        by_class[cls] = (len(items), len(unres))
    return syms, defined, by_class

_class_cache = {}
def find_class_decl(cls):
    base = (cls.split('::')[-1] if cls.startswith('DPVS::') else cls.split('::')[0]).split('<')[0]
    if not re.match(r'^\w+$', base): return None
    if base in _class_cache: return _class_cache[base]
    p = subprocess.run(['rg', '-L', '-n', '--no-messages', '-m1', '-g', '*.h', r'^\s*(class|struct|namespace)\s+' + base + r'\b\s*($|[:{])',
                        'engine/client/library', 'engine/shared/library', 'external/3rd/library/dpvs'],
                       cwd=TREE, capture_output=True, text=True)
    hits = sorted(l for l in p.stdout.split('\n') if l)
    r = None
    if hits:
        f, ln, _ = hits[0].split(':', 2); r = (f, int(ln))
    _class_cache[base] = r; return r

# ---------------------------------------------------------------- overrides
def load_overrides():
    ov = {}
    t = read(os.path.join(OUT, 'overrides.tsv'))
    if not t: return ov
    for l in t.split('\n'):
        if not l.strip() or l.startswith('#') or l.startswith('file\t'): continue
        c = l.split('\t')
        while len(c) < 7: c.append('')
        ov[(c[0], c[1])] = dict(category=c[2], owner=c[3], severity=c[4], desc=c[5], note=c[6])
    return ov

# ---------------------------------------------------------------- main
def main():
    files = tree_files()
    for rel, scope in files:
        t = read(os.path.join(TREE, rel))
        if t is None: continue
        branch_scan(rel, t, scope)
        real = os.path.realpath(os.path.join(TREE, rel))
        is_layer = scope == 'layer' or real.startswith(M + '/')
        # stubs: only wasm/linux platform code (files with an upstream nextgen original are covered by patch hunks)
        if (is_layer or '/src/linux/' in rel or rel.startswith('wasm/')) and not os.path.exists(os.path.join(NS, rel)):
            stub_scan(rel, t, scope)
    # stlport: our port's wasm-specific branches only
    for root, dirs, fs in os.walk(os.path.join(M, 'stlport/stlport')):
        dirs.sort()
        for f in sorted(fs):
            p = os.path.join(root, f); t = read(p)
            if t and re.search(r'__EMSCRIPTEN__|__wasm|PLATFORM_WASM|SWG_', t):
                rel = 'master:' + os.path.relpath(p, M)
                n0 = len(ROWS); branch_scan(rel, t, 'layer')
                # stlport: keep only rows whose conditional names a wasm-specific macro
                ROWS[n0:] = [r for r in ROWS[n0:] if re.search(r'EMSCRIPTEN|wasm|WASM|SWG_', r['evidence'])]
                for r in ROWS[n0:]: r['owner'] = 'P13 kernel/system'
    # app entry
    for rel in ('app/src/WinMainStartup.cpp',):
        t = read(os.path.join(M, rel))
        if t: branch_scan('master:' + rel, t, 'layer'); stub_scan('master:' + rel, t, 'layer', 'P13 kernel/system')
    # JS libraries
    for rel, own in (('wasm/win32/js/library_swg_win32.js', 'P11 input/window'),
                     ('engine/client/library/clientDirectInput/src/linux/library_swg_dinput.js', 'P11 input/window'),
                     ('wasm/winsock/library_swg_winsock.js', 'network')):
        t = read(os.path.join(TREE, rel))
        if t: js_scan(rel, t, own)
    # Codex units (g16) and renderer draw sources
    for f in sorted(os.listdir(os.path.join(G16, 'draw'))) if os.path.isdir(os.path.join(G16, 'draw')) else []:
        if f.endswith(('.inc', '.h', '.cpp')):
            t = read(os.path.join(G16, 'draw', f)); lab = 'codex:desktop/world92g16/draw/' + f
            branch_scan(lab, t, 'codex'); stub_scan(lab, t, 'codex', owner_for(lab, t))
    unit_targets = {}
    for f in ('Game.cpp', 'GroundScene.cpp', 'dinput_web.cpp'):
        p = subprocess.run(['rg', '-L', '--files', '-g', f], cwd=TREE, capture_output=True, text=True)
        c = sorted(x for x in p.stdout.split('\n') if x and os.path.basename(x) == f and 'server' not in x)
        if c: unit_targets[f] = c[0]
    for f, rel in sorted(unit_targets.items()):
        # Flywheel fix (2026-12-21, coordinator lead 4): a Codex lab unit is diffed against NATIVE (the nextgen
        # upstream spec), never against our frozen tree: diffing against the tree turned every change P11 made to the
        # wasm-only dinput_web.cpp into 19 inverse "codex:" patch rows. A unit with no native original (dinput_web.cpp
        # is wasm-only) is not a native divergence; the tree's own copy is covered by the stub/branch scans.
        up = os.path.join(NS, rel); cx = os.path.join(G16, 'units', f)
        if not os.path.exists(cx): continue
        lab = 'codex:desktop/world92g16/units/' + f
        if os.path.exists(up):
            patch_rows(lab, udiff(up, cx, 'a/' + rel, 'b/' + f), 'codex')
        t = read(cx); branch_scan(lab, t, 'codex')
    for lab, p in (('codex:presence/memory64-104314/uptr.patch', os.path.join(PRES, 'uptr.patch')),
                   ('codex:naboo/terrain64/window104314/graphics-window.patch', os.path.join(WIN, 'graphics-window.patch'))):
        t = read(p)
        if t: patch_rows(lab, t, 'codex', 'codex')
    # master patches/ hunks
    pd = os.path.join(M, 'patches')
    for root, dirs, fs in os.walk(pd):
        dirs.sort()
        for f in sorted(fs):
            p = os.path.join(root, f); rel = os.path.relpath(p, pd)
            # flywheel: the patched file as FROZEN in this tree, not the live master/patches copy (which moves between
            # freezes: the HD rebase rewrote it while 115844 was being measured, changing 20 rows of a frozen tree).
            # A patches/ file added after the freeze is not in the tree and is skipped.
            fz = os.path.join(TREE, rel)
            # (wasm64 integrator, 21 Dec 19:2x) ...and a path the tree holds only as an upstream symlink (the freeze
            # materializes every layer file as a real copy) is upstream there, not a patch: 174007 was charged 9
            # Texture.cpp rows for a patches/ file that first froze in 185855.
            if not os.path.isfile(fz) or os.path.islink(fz): continue
            p = fz
            up = os.path.join(NS, rel)
            if not os.path.exists(up):
                add('patch', rel, 1, 'patch-no-upstream', owner_for(rel), 'latent', sh('nup|' + rel),
                    'patches/ file has no nextgen upstream counterpart; whole file is ours', 'layer'); continue
            patch_rows(rel, udiff(up, p, 'a/' + rel, 'b/' + rel), 'layer')
    syms, defined, by_class = gfx_rows()

    # overrides
    ov = load_overrides(); applied = 0; dropped = 0; final = []
    for r in ROWS:
        o = ov.get((r['file'], r['key']))
        if o:
            applied += 1
            if o['severity'] == 'drop': dropped += 1; continue
            for fld in ('category', 'owner', 'severity'):
                if o[fld]: r[fld] = o[fld]
            if o['desc']: r['desc'] = o['desc']
            r['hand'] = 'hand'
        else: r['hand'] = 'auto'
        final.append(r)
    sevrank = {'player-visible': 0, 'latent': 1, 'cosmetic-log': 2}
    final.sort(key=lambda r: (sevrank.get(r['severity'], 3), r['part'], r['file'], int(r['line']), r['key']))
    cols = ['id', 'part', 'file', 'line', 'category', 'owner', 'severity', 'scope', 'key', 'source', 'description', 'evidence', 'status']
    with open(os.path.join(OUT, 'rows.tsv'), 'w') as f:
        f.write('\t'.join(cols) + '\n')
        for i, r in enumerate(final, 1):
            f.write('\t'.join([('P15-%05d' % i), r['part'], r['file'], str(r['line']), r['category'], r['owner'], r['severity'],
                               r['scope'], r['key'], r['hand'], r['desc'], r['evidence'], r.get('status', 'open')]) + '\n')
    with open(os.path.join(OUT, 'branches-equal.tsv'), 'w') as f:
        f.write('file\tline\tkey\tdirective\n')
        for e in sorted(EQUAL): f.write('\t'.join(map(str, e)) + '\n')
    with open(os.path.join(OUT, 'patch-type-only.tsv'), 'w') as f:
        f.write('file\tline\tkey\tsnippet\n')
        for e in sorted(TYPEONLY): f.write('\t'.join(map(str, e)) + '\n')
    with open(os.path.join(OUT, 'gfxstub-classes.tsv'), 'w') as f:
        f.write('class\tsymbols\tunresolved\n')
        for c in sorted(by_class): f.write('%s\t%d\t%d\n' % (c, *by_class[c]))
    with open(os.path.join(OUT, 'gfxstub-unresolved.txt'), 'w') as f:
        for s in syms:
            if s not in defined: f.write(s + '\n')
    # counts
    C = lambda k: Counter(r[k] for r in final)
    with open(os.path.join(OUT, 'counts.txt'), 'w') as f:
        f.write('compile_list\t%s\n' % (SET or 'LIVE ' + BUILD_OBJ))
        f.write('published_link\t%s%s\n' % (os.path.relpath(LINK, M), (' (' + LINK_NOTE + ')') if LINK_NOTE else ''))
        f.write('graphics_set\t%s\n' % (os.path.relpath(GFXSET, Q) if GFXSET else 'frozen104314/window104314/memory64-104314'))
        f.write('stub_symbols_linked\t%d\n' % len(STUB_LINKED))
        f.write('tree\t%s\nrows\t%d\noverrides_applied\t%d\noverrides_dropped\t%d\nequal_branches\t%d\ntype_only_hunks\t%d\n'
                'scanned_files\t%d\ngfx_symbols\t%d\ngfx_unresolved\t%d\n' % (
                    os.path.basename(TREE), len(final), applied, dropped, len(EQUAL), len(TYPEONLY), len(files), len(syms),
                    sum(1 for s in syms if s not in defined)))
        for k in ('part', 'category', 'owner', 'severity'):
            for v, n in sorted(C(k).items()): f.write('%s\t%s\t%d\n' % (k, v, n))
        for (o, s), n in sorted(Counter((r['owner'], r['severity']) for r in final).items()):
            f.write('owner_x_severity\t%s|%s\t%d\n' % (o, s, n))
    write_summary(final, files, syms, defined, by_class, applied, dropped)
    print('rows', len(final), 'equal', len(EQUAL), 'typeonly', len(TYPEONLY), 'overrides', applied)

def write_summary(final, files, syms, defined, by_class, applied, dropped):
    C = lambda k, rs=final: Counter(r[k] for r in rs)
    L = ['# P15 divergence census: wasm64 vs native x64 HD client', '',
         'Generated by run.sh from frozen tree `%s`. Do not edit by hand; hand classifications live in overrides.tsv.' % os.path.basename(TREE), '',
         '- rows.tsv: %d rows (%d hand-classified, %d automatic). %d further sites were read and judged not divergent (severity drop in overrides.tsv).' % (
             len(final), sum(1 for r in final if r['hand'] == 'hand'), sum(1 for r in final if r['hand'] == 'auto'), dropped),
         '- Compile list: `%s`.' % (SET or 'live ' + BUILD_OBJ + ' (no pinned set found)'),
         '- Scanned: %d client-scope files (compiled TUs of the pinned set, headers of their libraries, our layer, Codex g16 units/draw, window104314 and uptr patches, STLport port branches).' % len(files),
         '- Not divergent and kept out of rows: %d preprocessor sites that evaluate the same for native x64 and wasm64 (branches-equal.tsv), %d patch hunks that only change spelling/types or the wasm64 printf widths (patch-type-only.tsv).' % (len(EQUAL), len(TYPEONLY)),
         '- Graphics stub: %d symbols in %d classes trap through graphics-stub64 in the published wasm64 link. Unresolved in Codex\'s latest Memory64 set (frozen104314 terrain/particle/texture-renderer + window104314 clientGraphics + dpvs5 + shader1): %d.' % (
             len(syms), len(by_class), sum(1 for x in syms if x not in defined)), '']
    for k, title in (('severity', 'Severity'), ('owner', 'Owner'), ('part', 'Part'), ('category', 'Category')):
        L.append('## By %s' % title); L.append(''); L.append('| %s | rows |' % k); L.append('|---|---|')
        for v, n in sorted(C(k).items(), key=lambda x: (-x[1], x[0])): L.append('| %s | %d |' % (v, n))
        L.append('')
    L.append('## Owner x severity'); L.append(''); L.append('| owner | player-visible | latent | cosmetic-log |'); L.append('|---|---|---|---|')
    ox = Counter((r['owner'], r['severity']) for r in final)
    for o in sorted({r['owner'] for r in final}):
        L.append('| %s | %d | %d | %d |' % (o, ox[(o, 'player-visible')], ox[(o, 'latent')], ox[(o, 'cosmetic-log')]))
    L.append('')
    L.append('## Player-visible rows other than the graphics-stub classes'); L.append('')
    L.append('| id | file:line | owner | description |'); L.append('|---|---|---|---|')
    ids = {id(r): 'P15-%05d' % i for i, r in enumerate(final, 1)}
    for r in final:
        if r['severity'] == 'player-visible' and r['part'] != 'gfxstub':
            L.append('| %s | %s:%s | %s | %s |' % (ids[id(r)], r['file'], r['line'], r['owner'], r['desc'].replace('|', '/')))
    L.append('')
    L.append('## Graphics-stub classes (symbols per class)'); L.append('')
    L.append(', '.join('%s %d' % (c, n) for c, (n, u) in sorted(by_class.items(), key=lambda x: (-x[1][0], x[0]))))
    L.append('')
    with open(os.path.join(OUT, 'summary.md'), 'w') as f: f.write('\n'.join(L) + '\n')

if __name__ == '__main__':
    main()

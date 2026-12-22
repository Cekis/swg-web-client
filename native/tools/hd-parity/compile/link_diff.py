#!/usr/bin/env python3
"""P14 link-level diff: native SwgClient_r.exe link inputs against the wasm64 link.

link-diff.tsv   one row per native link library (from the SwgClient link.exe command line in the native MSBuild log):
                native_lib, wasm64_status, wasm64_counterpart, linked_members (in the real wasm64 link map), feature, owner
stub-symbols.tsv one row per trapping graphics-stub symbol (symbols.txt): which real wasm64 archive defines it
Statuses: archive-present (same library built for wasm64), replaced (named wasm64 replacement), platform-provided
(Emscripten libc/JS runtime), missing (no counterpart), not-applicable (debug/MFC/import libs the native client never
calls at runtime: listed with the reason).
"""
import argparse, collections, os, re, subprocess

ap = argparse.ArgumentParser()
for a in ['native-log', 'set', 'gfx', 'renderer', 'dpvs', 'shader', 'linkmap', 'undefined', 'stubs', 'stub-undefined',
          'app-script', 'out', 'nm', 'native-src']:
    ap.add_argument('--' + a, default='')
A = ap.parse_args()
NM = A.nm or os.path.expanduser(os.path.expandvars('${EMSDK}/upstream/bin/llvm-nm'))

# --- native link inputs
libs = []
for line in open(A.native_log, errors='replace'):
    if 'link.exe' in line.lower() and 'SwgClient' in line and '/OUT:' in line:
        for t in re.findall(r'"?([^" ]+\.lib)"?', line):
            n = os.path.basename(t.replace('\\', '/'))
            if n not in libs and 'NODEFAULTLIB' not in t: libs.append(n)
        break

# --- wasm archives available to the real link
arch = {}
def addarch(p, tag):
    if p and os.path.exists(p): arch[os.path.basename(p)[:-2].lower()] = (tag, p)
for d, tag in ((A.set, 'set'), (A.gfx, 'gfx')):
    if d and os.path.isdir(d):
        for f in os.listdir(d):
            if f.endswith('.a'): addarch(os.path.join(d, f), tag)
addarch(A.renderer, 'renderer'); addarch(A.dpvs, 'dpvs'); addarch(A.shader, 'shader')

linked = collections.Counter()
if A.linkmap and os.path.exists(A.linkmap):
    seen = set()
    for l in open(A.linkmap, errors='replace'):
        for m in re.finditer(r'([^ /()]+)\.a\(([^)]+\.o)\)', l):
            k = (m.group(1).lower(), m.group(2))
            if k not in seen: seen.add(k); linked[k[0]] += 1
        m = re.search(r'/(WebGL|Profile)\.o:', l)
        if m and ('libswg_webgl', m.group(1)) not in seen: seen.add(('libswg_webgl', m.group(1))); linked['libswg_webgl'] += 1

# native lib -> (wasm counterpart archive or description, feature, owner). Rule table; evidence is whether the
# named counterpart archive exists in the wasm64 link inputs and how many of its members the link pulled in.
REPL = {
    'gl07_r': ('libswg_webgl', 'GL07 renderer (DLL import lib) -> Codex WebGL renderer', 'codex'),
    'gl05_r': ('-', 'legacy D3D renderers gl05/gl06 (selectable via rasterMajor)', 'codex'),
    'gl06_r': ('-', 'legacy D3D renderers gl05/gl06 (selectable via rasterMajor)', 'codex'),
    'd3d9': ('libswg_webgl', 'Direct3D 9 runtime -> WebGL2', 'codex'),
    'd3dx9': ('libswg_shader', 'D3DX9 (shader assembly / texture helpers)', 'material10'),
    'd3dx9dt': ('libswg_shader', 'D3DX9 debug', 'material10'),
    'd3dx': ('libswg_shader', 'D3DX', 'material10'),
    'dpvs': ('dpvs', 'visibility', 'codex'),
    'binkw32': ('libswgmovie', 'Bink video -> FFmpeg (libswgmovie + libav*)', 'video'),
    'mss32': ('clientaudio', 'Miles Sound System -> clientAudio replacement (miniaudio/Web Audio)', 'P2-audio'),
    'miles-engine-worker': ('clientaudio', 'Miles dev facade worker (HD audio engine) -> clientAudio replacement', 'P2-audio'),
    'miles-pipe': ('clientaudio', 'Miles dev facade pipe -> clientAudio replacement', 'P2-audio'),
    'libsndfile-1': ('-', 'libsndfile (audio decode for the Miles facade)', 'P2-audio'),
    'dsound': ('clientaudio', 'DirectSound', 'P2-audio'),
    'dinput8': ('clientdirectinput', 'DirectInput 8 -> dinput_web', 'P3-wasm64'),
    'ws2_32': ('wasmwinsock', 'Winsock -> wasmWinsock relay', 'P3-wasm64'),
    'mswsock': ('wasmwinsock', 'Winsock ext', 'P3-wasm64'),
    'pcre': ('pcre', 'regex', 'P3-wasm64'),
    'libxml2': ('libxml2', 'XML', 'P3-wasm64'),
    'zlib': ('zlib', 'zlib', 'P3-wasm64'),
    'stlport': ('libstlport', 'STLport', 'P3-wasm64'),
    'lcdui': ('lcdui_src', 'Logitech LCD UI library', 'P13-system'),
    'sharedstatuswindow': ('-', 'sharedStatusWindow (Win32 debug status/log window)', 'P3-wasm64'),
    'lglcd': ('lcdui_src', 'Logitech G15 LCD', 'P13-system'),
    'vivoxsdk': ('vivoxsharedwrapper', 'Vivox voice chat SDK', 'network'),
    'vivoxplatform': ('vivoxsharedwrapper', 'Vivox voice chat SDK', 'network'),
    'vivoxsharedwrapper': ('vivoxsharedwrapper', 'Vivox voice chat wrapper', 'network'),
    'chatapi': ('-', 'SOE ChatAPI (chat server client)', 'network'),
    'chatmono': ('-', 'SOE ChatAPI', 'network'),
    'commodityapi': ('-', 'SOE CommodityAPI (bazaar)', 'network'),
    'base': ('-', 'SOE Base (ChatAPI/CommodityAPI support)', 'network'),
    'base_vchat': ('-', 'SOE Base (voice chat)', 'network'),
    'vchatapi': ('-', 'SOE VChatAPI voice chat', 'network'),
    'tcplibrary': ('-', 'SOE TcpLibrary', 'network'),
    'network': ('-', 'SOE Network (CommodityAPI transport)', 'network'),
    'libjpeg': ('-', 'JPEG (screenshots, texture decode)', 'codex'),
    'videocapture_release': ('-', 'in-game video capture', 'video'),
    'imagecapture_release': ('-', 'in-game image capture', 'video'),
    'audiocapture': ('-', 'video capture audio', 'video'),
    'capturecommon_release': ('-', 'video capture', 'video'),
    'ati_compress': ('-', 'ATI texture compression (DXT tools)', 'codex'),
    'nvtristrip': ('-', 'NvTriStrip', 'codex'),
    'libeverquesttcg': ('libeverquesttcg', 'TCG', 'P13-system'),
    'blat': ('blat194', 'bug report mail', 'P13-system'),
    'swgclient_r': ('-', 'SwgClient import lib (own exports)', 'gateway'),
}
PLATFORM = {'kernel32', 'user32', 'gdi32', 'advapi32', 'shell32', 'ole32', 'oleaut32', 'uuid', 'comdlg32', 'winspool',
            'winmm', 'odbc32', 'odbccp32', 'dxguid', 'dxerr9', 'ddraw', 'dsetup', 'unicows', 'version', 'imm32', 'rpcrt4'}
NA = re.compile(r'^(mfc|nafx|uafx|eafx|atl|mfcs|picn|dbgutil|deja|smart_|soeutil_|zlibutil_|tinyxml|rdp|monapi|989crypt)', re.I)

# Flywheel fix (2026-12-21, coordinator lead 3): a library on the native x64 link line whose every copy in the native
# source is a 32-bit i386 COFF archive (no x64 copy anywhere) cannot contribute a single object to the AMD64
# SwgClient_r.exe: native x64 does not link it, so the wasm64 build lacking it is parity -> not-applicable, with the
# machine types as evidence. Rows keep their feature/owner; only the status (and so the severity) changes.
OBJDUMP = os.path.join(os.path.dirname(NM), 'llvm-objdump')
# The library file the native linker actually used: a token with a directory, or the first /LIBPATH directory that
# holds it (link.exe searches /LIBPATH before the LIB environment). Only paths inside the native source tree
# (`...\\src\\<rel>`) can be checked; libraries that resolve elsewhere (DirectX SDK, LCD SDK, VC) are never touched.
LINKLINE = ''
for line in open(A.native_log, errors='replace'):
    if 'link.exe' in line.lower() and 'SwgClient' in line and '/OUT:' in line:
        LINKLINE = line; break
def to_src(winpath):
    w = winpath.replace('\\', '/')
    m = re.search(r'(?:^|/)src/(.*)$', w)
    return os.path.join(A.native_src, m.group(1)) if (m and A.native_src) else None
LIBPATHS = [to_src(q or u) for q, u in re.findall(r'/LIBPATH:(?:"([^"]+)"|(\S+))', LINKLINE)]
# libraries the native build itself produces (lib.exe/link.exe /OUT:...<name>.lib): an x64 copy existed on the build
# machine even if the repo only has an i386 one, so they are never classified from the repo copy.
BUILT = {os.path.basename(o.replace('\\', '/')).lower() for o in re.findall(r'/OUT:"?([^" ]+\.lib)"?', open(A.native_log, errors='replace').read())}
TOKENS = {os.path.basename(t.replace('\\', '/')).lower(): t for t in re.findall(r'"?([^" ]+\.lib)"?', LINKLINE)}
RAWPATHS = [q or u for q, u in re.findall(r'/LIBPATH:(?:"([^"]+)"|(\S+))', LINKLINE)]
# /LIBPATH directories outside the repo are SDKs the repo cannot show; a library of the family such an SDK ships, met
# before any repo hit, is resolved from that SDK (x64), so the repo copy says nothing about it.
SDK_FAMILY = [(re.compile(r'DXSDK|DirectX', re.I), re.compile(r'^(d3d|d3dx|dx|dinput|dsound|ddraw|dsetup|xinput|x3daudio|xapo|xact)', re.I)),
              (re.compile(r'LCDSDK', re.I), re.compile(r'^lglcd', re.I))]
def used_file(name):
    t = TOKENS.get(name.lower(), name)
    if '/' in t.replace('\\', '/'):
        p = to_src(t); return p if p and os.path.isfile(p) else None
    for raw, d in zip(RAWPATHS, LIBPATHS):
        if d is None:
            if any(dr.search(raw) and lr.search(name) for dr, lr in SDK_FAMILY): return None
            continue
        if os.path.isfile(os.path.join(d, name)): return os.path.join(d, name)
    return None
def i386_only(name):
    if name.lower() in BUILT: return None
    p = used_file(name)
    if not p: return None
    out = subprocess.run([OBJDUMP, '-a', p], capture_output=True, text=True).stdout
    fmts = set(re.findall(r'file format (\S+)', out))
    if fmts == {'coff-i386'}:
        return ('native x64 cannot link it: the copy the native link resolves (%s) is 32-bit coff-i386 and the '
                'SwgClient_r.exe target is AMD64' % os.path.relpath(p, A.native_src))
    return None

rows = []
for n in libs:
    k = n[:-4].lower()
    if k in arch and k not in REPL:
        tag, p = arch[k]; rows.append((n, 'archive-present', '%s:%s' % (tag, os.path.basename(p)), str(linked.get(k, 0)), 'library ' + k, 'P3-wasm64' if tag == 'set' else 'codex'))
    elif k in REPL:
        c, f, o = REPL[k]
        if c != '-' and c in arch:
            st = 'archive-present' if c == k else 'replaced'
            rows.append((n, st, '%s:%s' % (arch[c][0], os.path.basename(arch[c][1])), str(linked.get(c, 0)), f, o))
        else:
            rows.append((n, 'missing', '-', '0', f, o))
    elif k in PLATFORM:
        rows.append((n, 'platform-provided', 'Emscripten runtime + wasm/win32 shims (library_swg_win32.js)', '-', 'Win32 system DLL', 'P3-wasm64'))
    elif NA.match(k):
        rows.append((n, 'not-applicable', '-', '-', 'debug/MFC/tool library on the native link line (verify no runtime use)', 'P3-wasm64'))
    else:
        rows.append((n, 'missing', '-', '0', 'unclassified', 'unowned'))
    # only a row that would be `missing` can become not-applicable; feature/owner stay (the feature keys the row id)
    if rows[-1][1] == 'missing':
        why32 = i386_only(n)
        if why32: rows[-1] = rows[-1][:1] + ('not-applicable',) + rows[-1][2:6] + (why32,)
with open(os.path.join(A.out, 'link-diff.tsv'), 'w') as w:
    w.write('native_lib\tstatus\twasm64_counterpart\tlinked_members\tfeature\towner\tseverity\tevidence\n')
    for r in rows:
        ev = r[6] if len(r) > 6 else ''; r = r[:6]
        st, f = r[1], r[4]
        if st in ('archive-present', 'platform-provided', 'not-applicable'): sev = 'cosmetic-log'
        elif re.search(r'renderer|D3DX|Direct3D|Miles|Bink|audio|DirectSound|DirectInput|JPEG|ChatAPI|CommodityAPI|Winsock', f): sev = 'player-visible'
        else: sev = 'latent'
        w.write('\t'.join(r) + '\t' + sev + '\t' + ev + '\n')

# --- stub symbols: which real archive defines each
defs = {}
for k, (tag, p) in sorted(arch.items()):
    try:
        out = subprocess.run([NM, '-g', '--defined-only', p], capture_output=True, text=True).stdout
    except Exception: continue
    for l in out.splitlines():
        parts = l.split()
        if len(parts) >= 3 and parts[1] in 'TDBRVWtd': defs.setdefault(parts[2], '%s:%s' % (tag, os.path.basename(p)))
stubrows = []
if A.stubs and os.path.exists(A.stubs):
    for s in open(A.stubs):
        s = s.strip()
        if s: stubrows.append((s, defs.get(s, 'UNSUPPLIED')))
with open(os.path.join(A.out, 'stub-symbols.tsv'), 'w') as w:
    w.write('symbol\treal_definition\tstatus\towner\tseverity\n')
    for r in stubrows:
        ok = r[1] != 'UNSUPPLIED'
        w.write('\t'.join(r) + '\t%s\tcodex\t%s\n' % ('archive-present' if ok else 'stubbed-at-link', 'cosmetic-log' if ok else 'player-visible'))
und = [l.strip() for l in open(A.undefined)] if A.undefined and os.path.exists(A.undefined) else []
und = [u for u in und if u]
c = collections.Counter(r[1] for r in rows)
print('native link libs: %d' % len(rows), dict(sorted(c.items())))
print('stub symbols: %d, supplied by real archives: %d, unsupplied: %d' % (len(stubrows), sum(1 for r in stubrows if r[1] != 'UNSUPPLIED'), sum(1 for r in stubrows if r[1] == 'UNSUPPLIED')))
print('real wasm64 link undefined symbols: %d' % len(und))

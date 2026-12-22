#!/usr/bin/env python3
"""P14 compile-list diff: every translation unit the native x64 HD client compiles, against what wasm64 compiles and links.

Inputs (all passed by run.sh; nothing here is hard-wired to one freeze):
  --tree        frozen wasm64 source tree (master/.src-trees/wasm64-*)
  --native-log  full native x64 MSBuild log (CL.exe command lines, /v:normal)
  --native-sha  sha256 list of the native HD source overlay ("<sha>  src/<path>"), e.g. reference/enhanced/src.sha (7e1a2185)
  --set         master wasm64 archive set (build/current64 or build/sets64/<stamp>)
  --gfx         Codex graphics/terrain archive set with a `paths` file (one source path per archive member)
  --renderer    Codex WebGL renderer build dir (draw/WebGL.cpp + libswg_webgl.a) replacing Direct3d9/gl07
  --dpvs        dpvs archive used by the real wasm64 link
  --app-script  build-app.sh (its srcs= lines name the app TUs)
  --units       optional dir of qualification override units (*.cpp compiled into the app instead of the set member)
  --linkmap     wasm-ld -Map of the real-graphics wasm64 link (which archive members were actually linked)
  --stubs       graphics-stub64 symbols.txt (trapping link-only symbols)
  --exclude     master/EXCLUDE
  --master      master dir (to attribute regular tree files to platform/ or patches/)
Outputs: tu-diff.tsv (one row per native TU) and wasm-only.tsv (wasm TUs with no native TU).

Statuses (wasm64_status):
  compiled              same source path compiled, file content == native HD content
  patched               same path compiled but content differs from native HD: a wasm patches/ or platform/ file, or
                        the upstream file without the HD overlay delta (hd_delta=absent)
  replaced-by-platform  native src/win32 TU replaced by a src/linux (or relocated) wasm TU, or the D3D9/gl07 renderer TU
                        replaced by the Codex WebGL renderer
  excluded              listed in master/EXCLUDE
  missing               no wasm TU at all
  stubbed-at-link       no wasm TU; symbols named after it are satisfied by the trapping graphics stub
"""
import argparse, collections, hashlib, os, re, subprocess, sys

ap = argparse.ArgumentParser()
for a in ['port-base', 'portdiff', 'tree', 'native-log', 'native-sha', 'set', 'gfx', 'renderer', 'dpvs', 'app-script', 'units', 'linkmap', 'stubs',
          'exclude', 'master', 'native-src', 'out', 'nm', 'ar', 'gfx-paths', 'renderer-archive']:
    ap.add_argument('--' + a, default='')
A = ap.parse_args()
TREE = os.path.realpath(A.tree)
AR = A.ar or os.path.expanduser(os.path.expandvars('${EMSDK}/upstream/bin/llvm-ar'))

def sha(p):
    try:
        with open(p, 'rb') as f: return hashlib.sha256(f.read()).hexdigest()
    except OSError: return ''

# ---------------- native TUs ----------------
# project name -> vcxproj directory relative to src/ (searched in the native source checkout, which has the same layout)
projdir = {}
for root, dirs, files in os.walk(A.native_src):
    if '/compile' in root or '/.git' in root: continue
    for f in files:
        if f.endswith('.vcxproj'): projdir.setdefault(f[:-8], os.path.relpath(root, A.native_src))
native = []   # (project, relpath under src/, defines)
seen = set()
for line in open(A.native_log, errors='replace'):
    if 'CL.exe' not in line or ' /c ' not in line: continue
    m = re.search(r'\\compile\\(?:miles-dev\\)?x64\\([^\\]+)\\Release', line)
    proj = m.group(1) if m else '?'
    m2 = re.search(r'\\src\\compile\\[^"]*?\\([^\\]+)\\Release', line)
    defs = sorted(set(re.findall(r'/D ([A-Za-z_0-9]+)', line)) - {'WIN32', 'NDEBUG', '_MBCS', '_LIB', '_WINDOWS', 'DEBUG_LEVEL', '_CRT_SECURE_NO_DEPRECATE', '_VC80_UPGRADE', '_USRDLL', '_WINDLL'})
    tail = line.split('/errorReport:queue')[-1]
    for f in tail.split():
        if not f.endswith(('.cpp', '.c', '.cc', '.cxx')): continue
        f = f.replace('\\', '/')
        if re.match(r'^[A-Za-z]:', f):   # absolute Windows path
            rel = re.sub(r'^.*?/src/', '', f, count=1)
        else:
            rel = os.path.normpath(os.path.join(projdir.get(proj, '?'), f))
        key = (proj, rel)
        if key in seen: continue
        seen.add(key); native.append((proj, rel, ' '.join(defs)))

# native HD content hashes (7e1a2185 overlay): path keys start with src/
nsha = {}
if A.native_sha and os.path.exists(A.native_sha):
    for l in open(A.native_sha):
        h, _, p = l.rstrip('\n').partition('  ')
        nsha[p[4:] if p.startswith('src/') else p] = h

# ---------------- wasm TUs ----------------
wasm = {}          # relpath -> (archive, member)
def tree_has(rel): return os.path.exists(os.path.join(TREE, rel))
def members(a):
    try: return subprocess.run([AR, 't', a], capture_output=True, text=True, check=True).stdout.split()
    except Exception: return []
bybase = collections.defaultdict(list)
def add(rel, arch, mem):
    wasm[rel] = (arch, mem); bybase[os.path.basename(rel).rsplit('.', 1)[0].lower()].append(rel)
setdir = os.path.realpath(A.set)
for a in sorted(os.listdir(setdir)):
    if not a.endswith('.a'): continue
    for m in members(os.path.join(setdir, a)):
        stem = m[:-2]
        if '__' in stem:
            base = stem.replace('__', '/')
            rel = next((base + e for e in ('.cpp', '.c', '.cc') if tree_has(base + e)), base + '.cpp')
        else:  # 3rd-party / helper archives that keep bare member names
            rel = 'bare:%s/%s' % (a[:-2], stem)
        add(rel, os.path.basename(setdir) + '/' + a, m)
if A.gfx:
    gdir = os.path.realpath(A.gfx)
    pfile = A.gfx_paths or os.path.join(gdir, 'paths')   # --gfx-paths: member->source list kept outside a sealed set
    paths = [l.strip() for l in open(pfile)] if os.path.exists(pfile) else []
    byname = {os.path.basename(p).rsplit('.', 1)[0]: p for p in paths}
    for a in sorted(os.listdir(gdir)):
        if a.endswith('.a'):
            for m in members(os.path.join(gdir, a)):
                add(byname.get(m[:-2], 'bare:%s/%s' % (a[:-2], m[:-2])), 'gfx:' + os.path.basename(gdir) + '/' + a, m)
if A.dpvs:
    for m in members(A.dpvs): add('bare:dpvs/' + m[:-2], 'dpvs:' + A.dpvs.split('/qualification/')[-1], m)
renderer_src = ''
if A.renderer:
    renderer_src = os.path.join(A.renderer, 'draw/WebGL.cpp')
    rarch = A.renderer_archive or (A.renderer + '/libswg_webgl.a')
    add('renderer:draw/WebGL.cpp', 'renderer:' + rarch.split('/qualification/')[-1], 'WebGL.o')
    add('renderer:source/Profile.cpp', 'renderer:' + rarch.split('/qualification/')[-1], 'Profile.o')
if A.app_script:
    txt = open(A.app_script).read()
    for m in re.finditer(r'\$A/(src/\S+?\.cpp)', txt): add('game/client/application/SwgClient/' + m.group(1), 'app', 'direct .o')
    for m in re.finditer(r'\$R/(\S+?\.cpp)', txt): add(m.group(1), 'app', 'direct .o')
    for m in re.finditer(r'\$M/(app/\S+?\.cpp)', txt): add('master:' + m.group(1), 'app', 'direct .o')
override = {}
if A.units and os.path.isdir(A.units):
    for f in os.listdir(A.units):
        if f.endswith('.cpp'): override[f[:-4].lower()] = os.path.realpath(os.path.join(A.units, f))

excluded = set(l.strip() for l in open(A.exclude)) if A.exclude and os.path.exists(A.exclude) else set()

# link map: archive members / objects that the real wasm64 link actually pulled in
linked = set()
if A.linkmap and os.path.exists(A.linkmap):
    with open(A.linkmap, errors='replace') as f:
        for l in f:
            for m in re.finditer(r'([^ /()]+\.a)\(([^)]+\.o)\)', l): linked.add((m.group(1), m.group(2)))
            m = re.search(r'/([^ /]+\.o):', l)
            if m: linked.add(('', m.group(1)))
def members_of(arch):
    return sorted({m for a_, m in wasm.values() if a_ == arch})

def is_linked(arch, mem):
    if not linked: return '?'
    if arch == 'app': return 'Y'
    return 'Y' if (os.path.basename(arch.split(':')[-1]), mem) in linked or ('', mem) in linked else 'N'

stubs = set()
if A.stubs and os.path.exists(A.stubs):
    for s in open(A.stubs):
        for c in re.findall(r'\d+([A-Z][A-Za-z0-9_]+)', s.strip()): stubs.add(c)

_FROZEN_LAYERS = None
def frozen_layers():
    """<tree>/FROZEN.layers (freeze64.sh, 21 Dec 2026): path<TAB>layer of every layer file as frozen. None for a tree
    frozen before it existed (then the live master layers are the fallback, as before)."""
    global _FROZEN_LAYERS
    if _FROZEN_LAYERS is None:
        f = os.path.join(TREE, 'FROZEN.layers'); _FROZEN_LAYERS = {}
        if os.path.isfile(f):
            for l in open(f):
                p, _, lay = l.rstrip('\n').partition('\t')
                if p: _FROZEN_LAYERS[p[2:] if p.startswith('./') else p] = lay
        else: _FROZEN_LAYERS = False
    return _FROZEN_LAYERS

def origin(rel):
    p = os.path.join(TREE, rel)
    if not os.path.exists(p): return 'absent'
    if os.path.islink(p): return 'upstream-link:' + os.path.realpath(p).split('/source/')[-1]
    fl = frozen_layers()   # the frozen tree's own layer list, never the live master layers (they move between freezes)
    if fl is not False: return ('wasm-' + fl[rel]) if rel in fl else 'tree-regular'
    for layer in ('patches', 'platform', 'proposed'):
        if os.path.exists(os.path.join(A.master, layer, rel)): return 'wasm-' + layer
    return 'tree-regular'

# ---------------- features / owners ----------------
RULES = [  # (regex on native path, feature, owner)  first match wins
    (r'Gl07RuntimeHooks', 'GL07 parity pipeline (grade, contact/caster shadows, water mirror, flora receipts)', 'codex'),
    (r'Direct3d9_(PixelShaderProgramData|StaticShaderData|VertexShaderData|ShaderCache|ShaderImplementationData)', 'GL07 shader programs / material signature substitution', 'material10'),
    (r'Direct3d9_TerrainBlend|Direct3d9_TextureData', 'GL07 terrain blend / textures / anisotropy', 'terrain10'),
    (r'Direct3d9_LightManager', 'GL07 light upload', 'material10'),
    (r'Direct3d9|DllExport', 'GL07 Direct3D9 renderer (gl07_r.dll)', 'codex'),
    (r'clientGraphics/src/shared/NextGen/', 'NextGen graphics managers (SSAO, atmosphere/water, CSM, reflection probes)', 'codex'),
    (r'clientGraphics/src/(Bink|shared/Video)', 'video playback (Bink -> FFmpeg)', 'video'),
    (r'clientGraphics', 'graphics core (clientGraphics)', 'codex'),
    (r'clientTerrain/src/shared/(water|flora)', 'terrain water/flora', 'terrain10'),
    (r'clientTerrain|sharedTerrain', 'terrain / sky / environment', 'terrain10'),
    (r'clientTextureRenderer|clientParticle', 'texture renderer / particles', 'codex'),
    (r'AudioNextGen|clientAudio', 'audio (Miles facade / AudioNextGen: reverb, footsteps, positional, music)', 'P2-audio'),
    (r'GameFeelNextGen', 'NextGen game feel (camera shake, hit stop, haptics)', 'P3-wasm64'),
    (r'WorldFxNextGen', 'NextGen world FX (weather surface, projected decals)', 'P3-wasm64'),
    (r'AnimationNextGen', 'NextGen animation (skeleton solver)', 'P3-wasm64'),
    (r'UiNextGenHooks|NextGenConfig', 'NextGen options / config', 'codex'),
    (r'clientDirectInput|sharedInputMap|sharedIoWin', 'input', 'P11-input-window'),
    (r'SwgClient/', 'app entry / main loop', 'gateway'),
    (r'swgClientUserInterface|clientUserInterface|/ui/', 'UI', 'unowned'),
    (r'sharedNetwork|udplibrary|NetworkMessages|/network/', 'networking', 'network'),
    (r'sharedFile|fileInterface|/archive/|sharedCompression', 'files / archives', 'P12-files'),
    (r'sharedFoundation|sharedThread|sharedSynchronization|sharedMemoryManager|sharedDebug|sharedLog|sharedStatusWindow', 'system / runtime', 'P13-system'),
    (r'lcdui|vivox|libEverQuestTCG|blat|BugReporting|RemoteDebug', 'peripheral services (LCD, voice, TCG, bug mail)', 'P13-system'),
    (r'dpvs', 'visibility (dPVS)', 'codex'),
    (r'clientGame', 'game logic (clientGame)', 'unowned'),
    (r'clientObject|clientAnimation|clientSkeletalAnimation', 'objects / animation', 'unowned'),
    (r'shared', 'shared engine libraries', 'P3-wasm64'),
]
VISIBLE = re.compile(r'GL07|graphics|terrain|audio|video|NextGen|UI|game logic|objects|texture renderer|visibility|app entry|input')
# Flywheel fix (2026-12-21, rebase/PLAN.md section 6): a file that carries the whole HD change plus only a documented
# port delta (R2-game portdiff rules: SWG_W64_FMT width blocks, #line, template<>/typename spelling, the literal
# conformance list of NOTES.md 177-180) is HD-complete. Compared with the HD base file (--port-base <dir>/src/<rel>,
# the release cut) through portdiff.compare; any other difference keeps hd_delta=absent.
_pd = None
def port_delta_only(rel, wpath, ev):
    global _pd
    if not A.port_base or not A.portdiff or not os.path.isfile(A.portdiff): return False
    nat = os.path.join(A.port_base, 'src', rel)
    if not os.path.isfile(nat) or not os.path.isfile(wpath): return False
    if _pd is None:
        import importlib.util
        spec = importlib.util.spec_from_file_location('portdiff', A.portdiff); _pd = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(_pd)
    try:
        cls, used, prob = _pd.compare(open(nat, errors='replace').read(), open(wpath, errors='replace').read(), rel)
    except Exception as e:
        return False
    if prob or not cls: return False
    ev.append('content~=nativeHD: port delta only (%s; portdiff rules %s)' % (cls, ','.join(sorted(used)) or '-'))
    return True

def severity(rel, status, hd, feat):
    if status == 'compiled': return 'cosmetic-log'          # closed row; impact if it regressed is tracked by the ratchet
    if status == 'excluded': return 'cosmetic-log'          # PCH-only units
    if 'sharedStatusWindow' in rel: return 'cosmetic-log'   # Win32 debug status window
    if hd == 'absent' or status in ('define-gap', 'not-linked', 'missing', 'stubbed-at-link'):
        return 'player-visible' if VISIBLE.search(feat) else 'latent'
    if status == 'replaced-by-platform' and re.search(r'GL07|audio|video', feat): return 'player-visible'
    return 'latent'

def owner_for(rel, status, hd, ev, o):
    # The row's work decides the owner, not only the subsystem:
    if status in ('excluded', 'define-gap'): return 'P3-wasm64'              # build flags / PCH policy
    if re.search(r'SwgCuiOpt|LocalMachineOptionManager|NextGenOptionsBridge', rel) and hd == 'absent': return 'codex'  # edition config isolation
    if hd != 'absent' and o == 'unowned' and status in ('patched', 'replaced-by-platform') and \
       re.search(r'origin=wasm-(patches|platform)', ' '.join(ev)): return 'P3-wasm64'   # our own platform/patch layer
    return o

def feature(rel):
    for rx, f, o in RULES:
        if re.search(rx, rel): return f, o
    return 'other', 'unowned'

# explicit native -> wasm replacement names that differ in unit name (evidence: same class, wasm src/linux rewrite)
ALIAS = {
    'engine/client/library/clientGraphics/src/Bink/BinkVideo.cpp': 'engine/client/library/clientGraphics/src/linux/Movie_BinkVideo.cpp',
    'engine/client/library/clientGraphics/src/Bink/VideoBlit.cpp': 'engine/client/library/clientGraphics/src/linux/Movie_VideoBlit.cpp',
}
def pch_only(rel):
    p = os.path.join(A.native_src, rel)
    if not os.path.basename(rel).lower().startswith(('first', 'stdafx', '_precompile')) or not os.path.exists(p): return False
    body = re.sub(r'/\*.*?\*/', '', open(p, errors='replace').read(), flags=re.S)
    for l in body.splitlines():
        l = l.split('//')[0].strip()
        if l and not l.startswith('#'): return False
    return True

# wasm64 global defines (set BUILDINFO CXXFLAGS); feature-gating native defines that must match
WDEFS = set()
bi = os.path.join(setdir, 'BUILDINFO')
if os.path.exists(bi):
    for l in open(bi):
        if l.startswith('CXXFLAGS='): WDEFS = set(re.findall(r'-D([A-Za-z_0-9]+)', l))
FEATURE_DEFS = ('SWG_NEXTGEN_', 'CLIENT_MILES_', 'ENABLE_TCG')
# Flywheel fix (2026-12-21, coordinator lead 2): wasm64 feature defines are per library (FLAGS.sh lib_defs, e.g.
# clientGame gets -DSWG_NEXTGEN_WORLDFX_LINKED -DSWG_NEXTGEN_GAMEFEEL_LINKED exactly as the native vcxproj), not only the
# global CXXFLAGS in BUILDINFO. Reading only the global set reported every per-library define as a define-gap.
_libdefs = {}
def wasm_defs(archive):
    lib = os.path.basename(archive.split(':')[-1]).rsplit('.', 1)[0]
    if lib not in _libdefs:
        fl = os.path.join(TREE, 'FLAGS.sh'); d = set()
        if os.path.isfile(fl):
            p = subprocess.run(['bash', '-c', 'source "$1" >/dev/null 2>&1; lib_defs "$2"', '_', fl, lib], capture_output=True,
                               text=True, env=dict(os.environ, SWG_WASM64='1', SWG_SRC_TREE=TREE))
            d = set(re.findall(r'-D([A-Za-z_0-9]+)', p.stdout))
        _libdefs[lib] = d
    return WDEFS | _libdefs[lib]

# ---------------- classify ----------------
rows = []
used = set()
for proj, rel, defs in native:
    base = os.path.basename(rel).rsplit('.', 1)[0]
    nh = nsha.get(rel, '')
    status, wrel, ev = '', '', []
    alias = ALIAS.get(rel)
    if rel in excluded:
        status, ev = 'excluded', ['master/EXCLUDE']
    elif pch_only(rel):
        status, ev = 'excluded', ['precompiled-header unit: only #include/#pragma lines, no code (wasm build has no PCH)']
    elif alias and alias in wasm:
        wrel = alias; status = 'replaced-by-platform'; ev.append('named replacement ' + alias)
    elif rel in wasm:
        wrel = rel
    elif '/src/win32/' in rel and rel.replace('/src/win32/', '/src/linux/') in wasm:
        wrel = rel.replace('/src/win32/', '/src/linux/'); status = 'replaced-by-platform'
    elif proj.startswith('Direct3d9') or proj == 'DllExport':
        status, wrel = 'replaced-by-platform', 'renderer:draw/WebGL.cpp'
    else:
        lib = rel.split('/src/')[0] if '/src/' in rel else ''
        cands = [c for c in bybase.get(base.lower(), [])]
        # same consuming library (nextgen units are compiled inside clientObject/clientGame/... src/linux)
        pick = [c for c in cands if wasm[c][0].split('/')[-1][:-2] in (proj, os.path.basename(lib))] or \
               [c for c in cands if c.startswith('bare:')] or cands
        if pick:
            wrel = pick[0]
            ev.append('relocated to %s (matched by unit name)' % wrel)
    if wrel:
        used.add(wrel)
        arch, mem = wasm[wrel]
        ev.append('%s(%s) linked=%s' % (arch, mem, is_linked(arch, mem)))
        wpath = os.path.join(TREE, wrel) if not wrel.startswith(('bare:', 'renderer:', 'master:')) else ''
        if wrel.startswith('renderer:') and renderer_src: wpath = renderer_src
        wh = sha(wpath) if wpath else ''
        ov = override.get(base.lower())
        if ov:
            ev.append('qualification override unit ' + ov.split('/qualification/')[-1]); wh = sha(ov)
        org = origin(wrel) if wpath and not wrel.startswith('renderer:') else ('codex-renderer' if wrel.startswith('renderer:') else 'prebuilt-archive')
        ev.append('origin=' + org)
        same = bool(nh) and wh == nh
        if not status:
            if org == 'prebuilt-archive':
                status = 'compiled'; ev.append('bare archive member: content not checked')
            else:
                status = 'compiled' if same or (not nh and org.startswith('upstream-link')) else 'patched'
        # native HD content check
        if nh:
            ev.append('content==nativeHD' if same else 'content!=nativeHD')
    elif not status:
        status = 'stubbed-at-link' if base in stubs else 'missing'
        ev.append('no wasm64 object' + ('; trapping stub symbols for ' + base if base in stubs else ''))
    hd = 'n/a'
    if nh and A.native_src:
        up = sha(os.path.join(A.native_src, rel))
        if up and up != nh: hd = 'native-overlay-modifies'   # 7e1a2185 differs from upstream checkout
    if hd == 'native-overlay-modifies' and wrel:
        hd = 'present' if 'content==nativeHD' in ev else 'absent'
        if hd == 'absent' and wpath and port_delta_only(rel, wpath, ev): hd = 'present'
    elif hd == 'native-overlay-modifies':
        hd = 'absent'
    wd = wasm_defs(wasm[wrel][0]) if wrel else WDEFS
    gap = [d for d in defs.split() if d.startswith(FEATURE_DEFS) and d not in wd]
    if gap:
        try: txt = open(os.path.join(A.native_src, rel), errors='replace').read()
        except OSError: txt = ''
        gap = [d for d in gap if d in txt]
    if gap and status in ('compiled', 'patched'):
        ev.append('DEFINE GAP: native builds with %s, wasm64 does not (code under #ifdef compiled out)' % ','.join(gap))
        status = 'define-gap'
    if status == 'compiled' and re.search(r'nextgen/|/NextGen/', rel) and 'linked=N' in ' '.join(ev):
        # flywheel: the same unit can be in the archive twice (nextgen__X.o from lib_extra and the src__linux__X.o
        # wrapper that #includes it); the link pulls one. Linked via the duplicate = linked.
        arch_, mem_ = wasm[wrel]; dup = [m for m in members_of(arch_) if m != mem_ and m.endswith('__' + base + '.o')]
        dl = [m for m in dup if is_linked(arch_, m) == 'Y']
        if dl:
            ev.append('linked via duplicate archive member ' + dl[0])
        else:
            status = 'not-linked'; ev.append('NextGen unit compiled but never referenced by the wasm64 link (native links it)')
            if dup: ev.append('duplicate member %s is not in the link map either (link map input: %s)' % (dup[0], os.path.relpath(A.linkmap, os.path.dirname(A.linkmap.rsplit('/obj-build', 1)[0])) if A.linkmap else '-'))
    f, o = feature(rel)
    o = owner_for(rel, status, hd, ev, o)
    rows.append((rel, proj, status, hd, '; '.join(ev), f, o, severity(rel, status, hd, f), defs))

os.makedirs(A.out, exist_ok=True)
with open(os.path.join(A.out, 'tu-diff.tsv'), 'w') as w:
    w.write('native_path\tnative_project\tstatus\thd_delta\tevidence\tfeature\towner\tseverity\tnative_defines\n')
    for r in sorted(rows, key=lambda r: (r[5], r[0], r[1])): w.write('\t'.join(r) + '\n')
with open(os.path.join(A.out, 'wasm-only.tsv'), 'w') as w:
    w.write('wasm_path\tarchive\tmember\tlinked\tstatus\tfeature\towner\tseverity\n')
    for k in sorted(set(wasm) - used):
        a, m = wasm[k]; ln = is_linked(a, m)
        f, o = feature(k.split(':', 1)[-1])
        if k.startswith('renderer:'): f, o = 'GL07 Direct3D9 renderer (gl07_r.dll)', 'codex'
        if o == 'unowned': o = 'P3-wasm64'   # TU the wasm64 build added; native has no such unit
        w.write('%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' % (k, a, m, ln, 'wasm-only', f, o, 'latent' if ln == 'Y' else 'cosmetic-log'))
c = collections.Counter(r[2] for r in rows)
print('native TUs: %d' % len(rows), dict(sorted(c.items())))
print('hd_delta:', dict(collections.Counter(r[3] for r in rows)))
print('wasm TUs: %d, wasm-only: %d' % (len(wasm), len(set(wasm) - used)))

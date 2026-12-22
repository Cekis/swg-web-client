#!/usr/bin/env python3
"""R1-ui row worker: classify every open UI compile row (tu-diff.tsv) by diffing native source against what wasm64
compiles, and re-verify the classification from the tree on every run.

usage: classify.py [--tree <frozen wasm64 tree>] [--write]
  --write   (re)write rows.tsv from the computed classes (review pins come from pins.tsv)
  default   check mode: recompute every row and compare with rows.tsv; prints one line per row,
            "PASS r1ui <id> <class>" or "FAIL r1ui <id> ...", then "r1ui_check: N checks, F failures".

Classes:
  identical   the compiled TU source is byte-identical to native (directly, or through a one-line src/linux include
              wrapper whose text is pinned below) and the native file equals the 7e1a2185 HD hash where one exists
  abi-only    differs from native only by (a) the SWG_W64_FMT* printf-width macros and their preamble, comments and
              #line markers (generic, mechanical), or (b) a reviewed compiler-dialect/ABI edit pinned in pins.tsv by
              the exact native and wasm sha256 (any edit to either file reopens the row)
  pch-only    native First*/_precompile unit with only #include/#pragma lines
  hd-rebase   the HD overlay changes the native file (hd_delta=absent); closes when the freeze is rebased onto HD
  behaviour   anything else (never auto-closed)
"""
import argparse, csv, hashlib, io, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from norm import unw64, tokens  # noqa: E402
# Shared native+browser patches (Claude SHARED lane for Codex, 21 Dec 2026): native = HD text + exactly the registered
# native hunks for the files they touch (logs/hd-parity/shared_native.py, sha-pinned, zero fuzz); nothing else exempted.
sys.path.insert(0, os.path.dirname(os.path.dirname(HERE)))
import shared_native  # noqa: E402

M = os.path.expandvars('${SWG_PORT_ROOT}')
Q = os.path.expandvars('${SWG_LAB}/evidence/akhd-stack/pass44/wasm/qualification')
SPEC = os.path.expandvars('${SWG_NEXTGEN_SRC}')
TUDIFF = os.path.join(M, 'logs/hd-parity/compile/tu-diff.tsv')
NSHA = os.path.join(Q, 'desktop/reference/enhanced/src.sha')
# native HD 7e1a2185 source (the oracle cut): a hd-rebase row is compared against it once the freeze compiles HD code
HDSRC = os.path.join(M, '.src-trees/hd-cut-f53d6ec7/src')
SCOPE = re.compile(r'^(external/3rd/library/ui/|engine/client/library/clientUserInterface/|'
                   r'game/client/library/swgClientUserInterface/|nextgen/UiNextGenHooks/NextGenOptionsBridge\.cpp$)')
CLOSED = {'compiled'}
UI_WRAP = ('// Emscripten platform layer (client-libraries worker): compiles the native ui TU src/win32/{b} unchanged\n'
           '// over the Win32 emulation (ui.vcxproj ClCompile).\n#include "../win32/{b}"\n')
RELOC = {  # native path -> (wasm path, exact wrapper text)
    'nextgen/UiNextGenHooks/NextGenOptionsBridge.cpp': (
        'game/client/library/swgClientUserInterface/src/linux/NextGenOptionsBridge.cpp',
        '// Emscripten platform layer (client-libraries worker): compiles the native TU unchanged.\n'
        '// Listed in this library\'s vcxproj (ClCompile ../../../../../../nextgen/UiNextGenHooks/NextGenOptionsBridge.cpp).\n'
        '#include "../../../../../../nextgen/UiNextGenHooks/NextGenOptionsBridge.cpp"\n'),
}
# rows whose runtime parity rests on Win32 input/window emulation (P11): claimed by P11-input-window
P11 = {
    'external/3rd/library/ui/src/win32/UIClipboard.cpp': 'OpenClipboard/GetClipboardData/SetClipboardData (Win32User.cpp)',
    'external/3rd/library/ui/src/win32/UIMessage.cpp': 'GetAsyncKeyState/GetSystemMetrics(SM_SWAPBUTTON) (Win32User.cpp)',
    'engine/client/library/clientUserInterface/src/shared/core/IMEManager.cpp':
        'Imm32 via WasmImm32.cpp -> Win32User swg_win32_imm_* (imm32_test 106/0: contexts, composition, candidate list, NI_*, CPS_*)',
}
KEEP_OPEN = {  # source class is closable but runtime behaviour differs from native: stays open
    'engine/client/library/clientUserInterface/src/shared/core/IMEManager.cpp':
        ('one open question: on ImmNotifyIME(NI_COMPOSITIONSTR, CPS_CANCEL) (IMEManager::ClearCompositionString) the port '
         'sends WM_IME_COMPOSITION(lParam 0) then WM_IME_ENDCOMPOSITION; Wine builtin ime.c:726-730 sends only ENDCOMPOSITION. '
         'IMEManager HandleIMEComposition(0) sets s_ignoreNextBackspace/s_ignoreNextEscape, so the next Backspace/Escape differs '
         'if the MS IMEs do not send it. Missing: the message sequence of a real Windows MS-IME on CPS_CANCEL (no Windows host here). '
         'Covered/inert: every other imm32 use (imm32_test 106/0); ImmSetCompositionStringW(SCS_SETSTR) is unreachable '
         '(IMEManager::ResendCharacter needs UIText/UITextbox::ConsumeNextCharacter(), which nothing in the HD source calls); '
         'ImmReleaseContext return discarded at all 16 sites; IMEManager never calls ImmSetConversionStatus. Source vs HD: abi-only (pin)'),
}


def sha(p):
    with open(p, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


def read_tsv(p):
    with open(p, newline='', encoding='utf-8', errors='replace') as f:
        lines = [l for l in f if l.strip() and not l.startswith('#')]
    return list(csv.DictReader(io.StringIO(''.join(lines)), delimiter='\t', quoting=csv.QUOTE_NONE))


def make_id(row, seen):  # identical to ratchet.py make_id for census "compile", table tu-diff
    cat = 'tu-diff'
    path = re.sub(r':\d+(:\d+)?$', '', row.get('native_path', ''))
    snip = re.sub(r'\s+', ' ', row.get('feature') or '').strip()
    h = hashlib.sha1(f'compile\0{cat}\0{path}\0{snip}'.encode()).hexdigest()[:12]
    base = f"com-{re.sub(r'[^A-Za-z0-9_.-]+', '_', cat)[:24]}-{h}"
    seen[base] = seen.get(base, 0) + 1
    return base if seen[base] == 1 else f'{base}~{seen[base]}'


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


def canon(s, wasm):
    if wasm:
        s = unw64(s)
    s = strip_comments(s)
    s = re.sub(r'(?m)^[ \t]*#[ \t]*line[ \t]+\d+[^\n]*$', '', s)
    return tokens(s)


def pch_only(p):
    if not os.path.basename(p).lower().startswith(('first', 'stdafx', '_precompile')):
        return False
    body = re.sub(r'/\*.*?\*/', '', open(p, errors='replace').read(), flags=re.S)
    return all(not l.split('//')[0].strip() or l.split('//')[0].strip().startswith('#') for l in body.splitlines())


def classify(row, tree, nsha, pins, nat=None):
    """Return (class, evidence, wasm_sha). nat: the native file to compare with (default: upstream SPEC)."""
    p, status = row['native_path'], row['status']
    nat = nat or os.path.join(SPEC, p)
    if not os.path.isfile(nat):
        return 'behaviour', 'native source missing from spec', ''
    nh = nsha.get(p)
    if row.get('hd_delta') == 'absent' or (nh and nh != sha(nat)):
        # P3 sweep 21 Dec: once the freeze compiles the HD file, diff the compiled TU against the native HD
        # 7e1a2185 file itself (hd-cut-f53d6ec7, verified against the HD hash); same normalizer and exact-sha pins.
        hd = os.path.join(HDSRC, p)
        if nh and os.path.isfile(hd) and sha(hd) == nh:
            hc, hev, ws = classify(dict(row, hd_delta='n/a'), tree, {}, pins, hd)
            if hc in ('identical', 'abi-only'):
                return hc, f'vs native HD 7e1a2185 ({os.path.relpath(hd, M)}, = HD hash): {hev}', ws
            hd_note = f'; vs HD 7e1a2185: {hc} ({hev})'
        else:
            hd_note = ''
        sub = dict(row, hd_delta='n/a')
        pc, pev, ws = classify(sub, tree, {}, pins)
        return 'hd-rebase', ('HD overlay 7e1a2185 changes this file; wasm64 compiles pre-HD upstream; '
                             f'port diff vs upstream: {pc} ({pev})' + hd_note), ws
    ev = []
    if status == 'excluded':
        return ('pch-only', 'native unit has only #include/#pragma lines', '') if pch_only(nat) else \
               ('behaviour', 'excluded unit has code', '')
    if p in RELOC:
        wrel, text = RELOC[p]
        w = os.path.join(tree, wrel)
        if not os.path.isfile(w) or open(w).read() != text:
            return 'behaviour', f'{wrel} is not the pinned include wrapper', ''
        ev.append(f'{wrel} = pinned one-line include of the native TU')
        w = os.path.join(os.path.dirname(w), text.split('"')[1])
    elif status == 'replaced-by-platform':
        b = os.path.basename(p)
        wrap = os.path.join(tree, p.replace('/src/win32/', '/src/linux/'))
        if not os.path.isfile(wrap) or open(wrap).read() != UI_WRAP.format(b=b):
            return 'behaviour', 'src/linux wrapper is not the pinned one-line include', ''
        ev.append(f'src/linux/{b} = pinned one-line include of src/win32/{b}')
        w = os.path.join(tree, p)
    else:
        w = os.path.join(tree, p)
    if not os.path.isfile(w):
        return 'behaviour', 'compiled file missing', ''
    ws = sha(w)
    nb = open(nat, 'rb').read()
    # The native side is the HD/upstream file as is, or (for a file a landed shared native+browser patch touches) that
    # file plus exactly the registered native hunks; each candidate is compared exactly as before (old trees match the
    # first, trees carrying the shared patch the second).
    cands = [(nb, '')]
    try:
        nb2, shared = shared_native.apply(p, nb)
        if shared:
            cands.append((nb2, 'native + shared hunk ' + ','.join(shared) + ' (proposed/native-shared); '))
    except shared_native.SharedPatchError as e:
        ev.append(f'shared native patch: {e}')
    unrev = []
    for cb, cnote in cands:
        ns = hashlib.sha256(cb).hexdigest()
        if ws == ns:
            ev.append(cnote + 'compiled source byte-identical to native' + (' (= HD hash)' if nh else ''))
            return 'identical', '; '.join(ev), ws
        a, b = io.TextIOWrapper(io.BytesIO(cb), errors='replace').read(), open(w, errors='replace').read()
        try:
            if canon(a, False) == canon(b, True):
                ev.append(cnote + 'token-equal after removing SWG_W64_FMT* printf-width macros/preamble, comments and #line')
                return 'abi-only', '; '.join(ev), ws
        except ValueError as e:
            ev.append(f'normalizer: {e}')
        for pin in pins.get(p, []):
            if pin['native_sha256'] == ns and pin['wasm_sha256'] == ws:
                ev.append(cnote + 'reviewed pin: ' + pin['note'])
                return pin['class'], '; '.join(ev), ws
        unrev.append(f'native {ns[:12]}')
    ev.append(f'unreviewed diff ({", ".join(unrev)}, wasm {ws[:12]})')
    return 'behaviour', '; '.join(ev), ws


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--tree', default=os.path.join(M, '.src-trees/wasm64-20261221-110307'))
    ap.add_argument('--write', action='store_true')
    A = ap.parse_args()
    nsha = {}
    for l in open(NSHA):
        h, _, q = l.rstrip('\n').partition('  ')
        nsha[q[4:] if q.startswith('src/') else q] = h
    pins = {}
    for r in read_tsv(os.path.join(HERE, 'pins.tsv')):
        pins.setdefault(r['native_path'], []).append(r)
    seen, mine, alltu = {}, [], {}
    for r in read_tsv(TUDIFF):
        rid = make_id(r, seen)
        alltu[rid] = r
        if SCOPE.match(r['native_path']) and r['status'] not in CLOSED:
            mine.append((rid, r))
    out = []
    for rid, r in mine:
        cls, ev, _ = classify(r, A.tree, nsha, pins)
        p = r['native_path']
        if cls in ('identical', 'abi-only', 'pch-only') and p not in KEEP_OPEN:
            action, proof = 'close by source check', f'check:r1ui.{rid}'
        elif p in KEEP_OPEN:
            action, proof = 'open: ' + KEEP_OPEN[p] + ' (request to P11 on board)', ''
        elif cls == 'hd-rebase':
            action, proof = 'open until integrator rebases the freeze onto the HD source (coordinator 21 Dec)', ''
        else:
            action, proof = 'port', ''
        if p in P11:
            ev += '; runtime parity rests on P11 emulation: ' + P11[p]
        out.append((rid, p, cls, ev, action, proof))
    rows_path = os.path.join(HERE, 'rows.tsv')
    if A.write:
        with open(rows_path, 'w') as f:
            f.write('id\tnative_path\tclass\tevidence\taction\tproof\n')
            for o in out:
                f.write('\t'.join(x.replace('\t', ' ') for x in o) + '\n')
        print(f'wrote {len(out)} rows to {rows_path}')
        return 0
    want = {r['id']: r for r in read_tsv(rows_path)}
    fails = 0
    for rid, p, cls, ev, action, proof in out:
        w = want.get(rid)
        if not w:
            print(f'FAIL r1ui {rid} not in rows.tsv ({p})'); fails += 1
        elif w['class'] != cls:
            print(f'FAIL r1ui {rid} class {w["class"]} -> {cls}: {ev}'); fails += 1
        elif w['proof'] and cls not in ('identical', 'abi-only', 'pch-only'):
            print(f'FAIL r1ui {rid} closed row is now {cls}'); fails += 1
        elif w['proof']:
            print(f'PASS r1ui {rid} {cls}')
        else:
            print(f'OPEN r1ui {rid} {cls}')
    for rid in sorted(set(want) - {o[0] for o in out}):
        # A proven row the census input still lists as closed (tu-diff.tsv not yet regenerated for this tree, e.g. a
        # TU that a shared native+browser patch turns from compiled into patched): classify it from the tree anyway,
        # exactly like an open row, so its check:r1ui proof is judged on this tree (Claude SHARED, 21 Dec 2026).
        r, w = alltu.get(rid), want[rid]
        if r is not None and w['proof'] and SCOPE.match(r['native_path']) and r['native_path'] == w['native_path']:
            cls, ev, _ = classify(dict(r, status='patched' if r['status'] in CLOSED else r['status']), A.tree, nsha, pins)
            if cls != w['class']:
                print(f'FAIL r1ui {rid} class {w["class"]} -> {cls}: {ev}'); fails += 1
            elif cls not in ('identical', 'abi-only', 'pch-only'):
                print(f'FAIL r1ui {rid} closed row is now {cls}'); fails += 1
            else:
                print(f'PASS r1ui {rid} {cls}')
            continue
        print(f'GONE r1ui {rid} (row left scope or was closed by the census)')
    print(f'r1ui_check: {len(out)} checks, {fails} failures')
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())

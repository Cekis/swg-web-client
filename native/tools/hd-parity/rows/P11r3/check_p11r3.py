#!/usr/bin/env python3
# rows/P11r3/check_p11r3.py (P11 r3, Claude, 2026-12-21). Recomputes every P11 r3 row verdict from the frozen tree
# (P11_TREE), the native HD cut (rebase/hd-cut-f53d6ec7/src) and app/tests. Prints `ok <id> <reason>` or
# `FAIL <id> <reason>`; last line `p11r3_check: N checks, M failures`. Static only (no compile, no browser).
import os, re, sys
M = os.environ['P11_M']; TREE = os.environ['P11_TREE']; HD = M + '/rebase/hd-cut-f53d6ec7/src'
checks = fails = 0
def res(ok, rid, why):
    global checks, fails
    checks += 1
    if not ok: fails += 1
    print(('ok ' if ok else 'FAIL ') + rid + ' ' + why)
def rd(p):
    with open(p, encoding='latin-1') as f: return f.read()
def ws(s): return re.sub(r'\s+', ' ', s).strip()

# ---- A. HD-native rows: the census diffed against pre-HD upstream. The "ours" code is native HD code; the tree
# differs from the HD cut only by whitelisted wasm64 value-preserving port deltas.
W64_BLOCK = re.compile(r'#ifndef SWG_W64_FMT\n.*?\n#endif\n#endif\n#line \d+\n', re.S)
NPOS_BLOCK = re.compile(r'(//[^\n]*\n)*#ifndef SWG_NPOS32\n.*?\n#endif\n#endif\n#line \d+\n', re.S)
def unport(s):
    s = W64_BLOCK.sub('', s); s = NPOS_BLOCK.sub('', s)
    # SWG_W64_FMT(T, x) / SWG_W64_FMTL(T, N, x) -> x (the cast reproduces native LLP64 argument width/value)
    for _ in range(3):
        s = re.sub(r'SWG_W64_FMTL\([^,()]+,\s*[^,()]+,\s*((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)', r'\1', s)
        s = re.sub(r'SWG_W64_FMT\([^,()]+,\s*((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)', r'\1', s)
    s = s.replace('SWG_NPOS32(std::string)', '<npos>')
    return s
NPOS_NATIVE = {'speaker.displayName.npos': '<npos>', 'displayName.npos': '<npos>'}
def hd_equiv(rel, extra=()):
    t, h = unport(rd(TREE + '/' + rel)), rd(HD + '/' + rel)
    for a, b in NPOS_NATIVE.items(): h = h.replace(a, b)
    for a, b in extra: t = t.replace(a, b)
    return t == h
HDROWS = {
 'game/client/library/swgClientUserInterface/src/shared/page/SwgCuiAllTargetsSpace.cpp': {
   'div-patch-logic-0426972c28be': 'float const distanceToTarget = (newTargetLocation_w - muzzleTransform.getPosition_p()).magnitude();',
   'div-patch-logic-08792595b3f3': 'bool s_atmosphericAimValid = false; Vector s_atmosphericAimPoint; bool s_ratDiagnosticValid = false;',
   'div-patch-logic-10e772b0f81c': 'bool const atmosphericGroundTarget = ClientShipTargeting::isAtmosphericGroundTarget(lookAtTarget);',
   'div-patch-logic-7109d462ef4c': 's_atmosphericAimValid = !Game::isSpace() && !Game::isViewFreeCamera(); s_atmosphericAimPoint = targetPoint_w;',
   'div-patch-logic-77fdcb0f9b5f': 's_atmosphericAimValid = false; s_ratDiagnosticValid = false;',
   'div-patch-logic-ccdff42914d9': 'if (s_useTargetLeadSmoothing && !atmosphericGroundTarget)',
   'div-patch-logic-d51405837b9a': 'if (s_ratDiagnosticValid && Game::getElapsedTime() >= s_ratDiagnosticNextLog) { s_ratDiagnosticNextLog = Game:',
   'div-patch-logic-dcb36b6d6730': 'if (s_atmosphericAimValid && !Game::isSpace() && !Game::isViewFreeCamera() && player && ShipObject::getContain'},
 'game/client/library/swgClientUserInterface/src/shared/page/SwgCuiSpaceRadar.cpp': {
   'div-patch-logic-0b726c960faa': 'snprintf(buf, buf_size, "%ld", pt.x);',
   'div-patch-logic-79bbf7e70288': 'Vector const position = shipObject && !Game::isSpace() ? shipObject->getPosition_w() : player->getPosition_w()'},
 'game/client/library/swgClientUserInterface/src/shared/page/SwgCuiToolbar.cpp': {
   'div-patch-logic-513c2d78488d': 'if (!payload.first->isSettingBaselines()) { Unicode::String localizedCommandName; CuiSkillManager::'},
 'game/client/library/swgClientUserInterface/src/shared/page/SwgCuiAllTargets.cpp': {
   'div-patch-logic-78ab2edd4129': 'if (!Game::isSpace() && Game::getPlayerContainingShip() != NULL)',
   'div-patch-logic-b6d56a039365': 'const Vector waypointPos_w = Game::isHudSceneTypeSpace() ? waypoint->getWorldWaypointLocation_w() : waypoint->'},
 'game/client/library/swgClientUserInterface/src/shared/page/SwgCuiHudAction.cpp': {
   'div-patch-logic-831b544253b8': 'if (!Game::isSpace())',
   'div-patch-logic-a82d1d03e1a6': 'else if (player && Game::getPlayerContainingShip()) { if (!PlanetMapManagerClient::isPlanetaryMapEnabled(Game:'},
 'engine/client/library/clientUserInterface/src/shared/core/CuiCombatManager.cpp': {
   'div-patch-logic-997f62b88afd': 'else if (id == CuiActions::targetClosestEnemyShip) { ClientCommandQueue::enqueueCommand(Crc::normalizeAndCalcu',
   'div-patch-logic-a220f7bc34cb': 'CuiActionManager::addAction (CuiActions::targetClosestEnemyShip, ms_action, false); CuiActionManager::addActio'},
}
# SwgCuiToolbar: getToolbarItem(int,int) is selected explicitly; m_dragging* are `long` (32-bit on native LLP64,
# 64-bit on wasm64 LP64) holding small pane/slot indices, so the int cast passes native's value to the same overload.
TOOLBAR = (('getToolbarItem (static_cast<int>(m_draggingPane), static_cast<int>(m_draggingSlot))',
            'getToolbarItem (m_draggingPane, m_draggingSlot)'),)
for rel, rows in HDROWS.items():
    eq = hd_equiv(rel, TOOLBAR if rel.endswith('SwgCuiToolbar.cpp') else ())
    hdw = ws(rd(HD + '/' + rel))
    for rid, snippet in rows.items():
        present = ws(snippet) in hdw
        res(eq and present, rid, 'hd-native: "ours" code is in native HD %s (%s); tree == HD modulo wasm64 port deltas (%s)'
            % (os.path.basename(rel), 'present' if present else 'MISSING', 'yes' if eq else 'NO'))

# ---- B. CuiVoiceChat npos rows: tree == HD except SWG_NPOS32, and voicechat_npos_test (registered in run-wasm64.sh)
# passed on wasm64 with the macro text this tree carries.
VC = {'engine/client/library/clientUserInterface/src/shared/core/CuiVoiceChatEventHandler.cpp':
        ['div-patch-logic-28d29a3a5bf8', 'div-branch-build-plumbing-f554a5aba04c', 'div-patch-wasm-gated-7cb7936c21bd'],
      'engine/client/library/clientUserInterface/src/shared/core/CuiVoiceChatManager.h':
        ['div-patch-logic-e23a35790d7b', 'div-branch-build-plumbing-e2015bea9eb8', 'div-patch-wasm-gated-6c783d273e17']}
test_src = rd(M + '/app/tests/voicechat_npos_test.cpp')
macro = re.search(r'#if defined\(__wasm64__\)\n#define SWG_NPOS32\(S\) static_cast<unsigned int>\(S::npos\)\n#else\n#define SWG_NPOS32\(S\) S::npos\n#endif', test_src)
sys.path.insert(0, M + '/flywheel'); import slot   # proof slots: this tree's harvested log (flywheel/slot.py)
tout = slot.resolve(M + '/logs/wasm64-tests/voicechat_npos_test.out', os.path.basename(TREE.rstrip('/')))
# flywheel/prove.sh (runner app) harvests it with `# flywheel-proof tree=<tree>`: the pass must be for THIS tree
tpass = os.path.exists(tout) and re.search(r'^voicechat_npos_test: \d+ checks, 0 failures', rd(tout), re.M) and \
    slot.stamped(tout, os.path.basename(TREE.rstrip('/')))
reg = 'voicechat_npos_test' in rd(M + '/app/tests/run-wasm64.sh')
for rel, ids in VC.items():
    t = rd(TREE + '/' + rel); eq = hd_equiv(rel)
    same_macro = bool(macro) and macro.group(0) in t
    for rid in ids:
        res(eq and same_macro and bool(tpass) and reg, rid,
            'npos32: tree == HD except SWG_NPOS32 (%s); test macro == tree macro (%s); voicechat_npos_test wasm64 pass (%s), registered (%s)'
            % (eq, same_macro, bool(tpass), reg))

# ---- C. Logitech LCD (CEzLcd/lgLcd): native reference is a PC without the LCD Manager (a browser has no G-series LCD).
lcd = rd(TREE + '/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiG15Lcd.cpp')
lcd_hd = lcd == rd(HD + '/game/client/library/swgClientUserInterface/src/shared/page/SwgCuiG15Lcd.cpp')
lg = rd(TREE + '/external/3rd/library/lcdui_src/src/linux/WasmLgLcd.cpp')
nodev = rd(TREE + '/external/3rd/library/lcdui_src/src/linux/LcdUiNoDevice.cpp')
init_fails = re.search(r'lgLcdInit\(void\)\s*\{\s*return cs_rpcServerUnavailable;', lg) is not None
chain = re.search(r'if \(lgLcdInit\(\) != ERROR_SUCCESS\)\s*return E_FAIL;', nodev) is not None and \
        re.search(r'if \(FAILED\(m_output\.Initialize\(\)\)\)\s*\{\s*m_connected = false;\s*return E_FAIL;', nodev) is not None
# every CEzLcd method call in SwgCuiG15Lcd is either after initializeLcd's `hRes != S_OK -> remove(); return;` or under `if (s_lcd)`
body_init = lcd[lcd.index('s_lcd = new CEzLcd;'):]
guard = re.search(r'hRes = s_lcd->InitYourself\([^;]*\);\s*if \(hRes != S_OK\)\s*\{[^{}]*remove\(\);\s*return;\s*\}', body_init) is not None
upd = lcd[lcd.index('void SwgCuiG15Lcd::updateLcd()'):]
upd_guard = re.search(r'void SwgCuiG15Lcd::updateLcd\(\)\s*\{[^{}]*?if \(s_lcd\)', upd) is not None
rem = re.search(r'void SwgCuiG15Lcd::remove\(\)\s*\{\s*#ifdef USE_LCD\s*if \(s_lcd\)\s*delete s_lcd;\s*s_lcd = 0;', lcd) is not None
callers = [m.start() for m in re.finditer(r's_lcd->(AddText|SetText|SetOrigin|SetVisible|SetAsForeground|ButtonTriggered|Update)\(', lcd)]
ia, ua = lcd.index('hRes = s_lcd->InitYourself'), lcd.index('void SwgCuiG15Lcd::updateLcd()')
unreach = all(c > ia or (c > ua) for c in callers) and guard and upd_guard and rem
why = ('na-hardware-absent: SwgCuiG15Lcd identical to HD (%s); lgLcdInit fails as with no LCD Manager (%s); '
       'Initialize/InitYourself -> E_FAIL (%s); InitYourself failure -> remove() s_lcd=0 (%s); updateLcd under if(s_lcd) (%s); '
       '%d CEzLcd call sites all unreachable when s_lcd==0 (%s)') % (lcd_hd, init_fails, chain, guard, upd_guard, len(callers), unreach)
for rid in ['div-stub-const-return-099d1f4b4143', 'div-stub-const-return-170e0572e1e4', 'div-stub-const-return-57aaf80dd8da',
            'div-stub-const-return-6007c5359223', 'div-stub-const-return-d62401b7c0ca', 'div-stub-const-return-e1726943fc4e',
            'div-stub-empty-body-f54cc059b459', 'div-stub-const-return-6d698dbd7a6e']:
    res(lcd_hd and init_fails and chain and unreach, rid, why)

# ---- D. LoadIconA (window icon): the only consumer is Os::install's WNDCLASSEX hIcon/hIconSm of a WS_POPUP window
# (no caption, so no icon is drawn in the client), and no client code reads a class/window icon back.
os_w = rd(TREE + '/engine/shared/library/sharedFoundation/src/win32/Os.cpp')
popup = re.search(r'ms_window = CreateWindow\([^;]*?WS_POPUP,', os_w, re.S) is not None and 'wclass.hIcon         = normalIcon;' in os_w
readers = []
for top in ['engine/shared/library', 'engine/client/library', 'game/client/library', 'game/shared/library', 'game/client/application/SwgClient']:
    for dp, dn, fn in os.walk(HD + '/' + top):
        for f in fn:
            if f.endswith(('.cpp', '.h')):
                s = rd(os.path.join(dp, f))
                if re.search(r'GetClassLong\w*\s*\([^;]*GCL\w*_HICON|WM_GETICON|GetClassInfo\w*\s*\(|CopyIcon\s*\(|DrawIcon\w*\s*\(', s):
                    readers.append(os.path.relpath(os.path.join(dp, f), HD))
res(popup and not readers, 'div-stub-commented-4b119ec33809',
    'na-no-reader: client icon only feeds Os WNDCLASSEX of a WS_POPUP window (%s); HD client readers of the icon: %s'
    % (popup, readers or 'none'))

# ---- E. Graphics.cpp cursor/focus rows (Codex's file): close when the tree runs the native bodies over user32/Os
# (proposed/p11r3/Graphics-cursor.patch). Fails until applied.
g = rd(TREE + '/engine/client/library/clientGraphics/src/win32/Graphics.cpp')
gh = rd(HD + '/engine/client/library/clientGraphics/src/win32/Graphics.cpp')
def fn(src, sig):
    i = src.find(sig)
    if i < 0: return None
    j = src.index('{', i); d = 0
    for k in range(j, len(src)):
        d += src[k] == '{'; d -= src[k] == '}'
        if d == 0: return src[i:k + 1]
G = {'div-branch-alter-32d328bb2e87': ['void GraphicsNamespace::constrainMouseCursor()'],
     'div-branch-wasm-only-39732b5376da': ['void Graphics::setSystemMouseCursorPosition(int x, int y)'],
     'div-branch-alter-8aa53e3d8940': ['void GraphicsNamespace::defaultTranslatePointFromGameToScreen(int &x, int &y)']}
for rid, sigs in G.items():
    same = all(fn(g, s) is not None and fn(g, s) == fn(gh, s) for s in sigs)
    res(same, rid, 'graphics-native: %s body == native HD (%s)' % (sigs[0], same))
hooks = ['Os::setAcquiredFocusHookFunction(acquiredFocus);', 'Os::setGetHardwareMouseCursorEnabled(getHardwareMouseCursorEnabled);']
def unguarded(src, line):
    i = src.find(line)
    if i < 0: return False
    pre = src[:i]; opens = [m for m in re.finditer(r'^#(if|ifdef|ifndef|endif|else)\b.*$', pre, re.M)]
    stack = []
    for m in opens:
        t = m.group(0)
        if t.startswith(('#if', '#ifdef', '#ifndef')): stack.append(t)
        elif t.startswith('#endif') and stack: stack.pop()
        elif t.startswith('#else') and stack: stack[-1] = '#else-of ' + stack[-1]
    return not any('PLATFORM_WASM' in s for s in stack)
ok = all(unguarded(g, h) for h in hooks)
res(ok, 'div-branch-skip-584087951e2a', 'graphics-native: focus + hardware-cursor hooks installed on wasm (%s)' % ok)
hooks2 = ['Os::setGetOtherAdapterRectsHookFunction(ms_api->getOtherAdapterRects);', 'Os::setDisplayModeChangedHookFunction(GraphicsNamespace::displayModeChanged);']
ok = all(unguarded(g, h) for h in hooks2)
res(ok, 'div-branch-skip-2bdde0a4a924', 'graphics-native: other-adapter-rects + display-mode hooks installed on wasm (%s)' % ok)

print('p11r3_check: %d checks, %d failures' % (checks, fails))
sys.exit(1 if fails else 0)

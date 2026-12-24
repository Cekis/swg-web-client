// PERF-02: the HD page renders at the window's backing size (stage CSS size x devicePixelRatio)
// instead of the installed remaster_gfx.cfg 3840x2160.
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderSize, displayFitCfg } from '../public/native/boot.mjs';

const stage = (width, height) => ({ getBoundingClientRect: () => ({ width, height }) });
const hd = { edition: 'hd' };

test('PERF-02 HD renders at stage CSS size x devicePixelRatio at scale 1, 1.5 and 2', () => {
  for (const [dpr, w, h] of [[1, 1500, 813], [1.5, 2250, 1220], [2, 3000, 1626]]) {
    assert.deepEqual(renderSize(hd, stage(1500, 813), { devicePixelRatio: dpr, search: '?render=window' }),
      { width: w, height: h, source: 'window' }, `dpr ${dpr}`);
    // The backbuffer keeps the stage's aspect ratio, so the fitted #canvas box has no letterbox
    // and a CSS point maps back onto the same client pixel at every scale.
    const size = renderSize(hd, stage(1500, 813), { devicePixelRatio: dpr, search: '?render=window' });
    assert.ok(Math.abs(size.width / size.height - 1500 / 813) < 0.002, `ratio at dpr ${dpr}`);
    for (const [cx, cy] of [[0, 0], [750, 406.5], [1499, 812]]) {
      const px = Math.floor(cx * size.width / 1500), py = Math.floor(cy * size.height / 813);
      assert.ok(px >= 0 && px < size.width && py >= 0 && py < size.height);
      assert.ok(Math.abs(px / size.width * 1500 - cx) <= 1 && Math.abs(py / size.height * 813 - cy) <= 1);
    }
  }
});

test('PERF-02 a 4K full-screen page still renders at 4K', () => {
  assert.deepEqual(renderSize(hd, stage(1600, 900), { devicePixelRatio: 2.4, search: '?render=window' }),
    { width: 3840, height: 2160, source: 'window' });
  assert.deepEqual(renderSize(hd, stage(3840, 2160), { devicePixelRatio: 1, search: '?render=window' }),
    { width: 3840, height: 2160, source: 'window' });
});

test('PERF-02 respects explicit choices and native historical sizing', () => {
  assert.equal(renderSize(hd, stage(1500, 813), { devicePixelRatio: 1, search: '?render=install' }), null);
  assert.deepEqual(renderSize(hd, stage(1500, 813), { devicePixelRatio: 1, search: '?render=1920x1080' }),
    { width: 1920, height: 1080, source: 'choice' });
  // Historical keeps the player's options.cfg size, as native does.
  assert.equal(renderSize({ edition: 'historical' }, stage(1500, 813), { devicePixelRatio: 1, search: '?render=window' }), null);
  assert.equal(renderSize({ edition: 'historical' }, stage(1500, 813), { devicePixelRatio: 1, search: '?render=1920x1080' }), null);
  assert.equal(renderSize({ edition: 'historical' }, stage(1500, 813), { devicePixelRatio: 1, search: '' }), null);
  // An unusable choice falls back to the default: the window's real pixels.
  for (const bad of ['?render=0x0', '?render=1920', '?render=1920x1080x2', '?render=-1x5', '?render=abc'])
    assert.deepEqual(renderSize(hd, stage(800, 600), { devicePixelRatio: 1, search: bad }), { width: 800, height: 600, source: 'screen' }, bad);
});

test('PERF-02 clamps degenerate and oversized boxes and ignores unusable input', () => {
  assert.deepEqual(renderSize(hd, stage(100, 50), { devicePixelRatio: 1, search: '?render=window' }), { width: 640, height: 480, source: 'window' });
  assert.deepEqual(renderSize(hd, stage(9000, 9000), { devicePixelRatio: 2, search: '?render=window' }), { width: 7680, height: 4320, source: 'window' });
  assert.equal(renderSize(hd, stage(0, 0), { devicePixelRatio: 1, search: '?render=window' }), null);
  assert.equal(renderSize(hd, stage(NaN, 10), { devicePixelRatio: 1, search: '?render=window' }), null);
  assert.equal(renderSize(hd, null, { devicePixelRatio: 1, search: '?render=window' }), null);
  assert.deepEqual(renderSize(hd, stage(1000, 500), { devicePixelRatio: 0, search: '?render=window' }), { width: 1000, height: 500, source: 'window' });
});

test('PERF-02 display_fit.cfg sets only the keys that choose the drawing size', () => {
  assert.equal(new TextDecoder().decode(displayFitCfg({ width: 2250, height: 1220 })),
    '[ClientGraphics]\n\tscreenWidth=2250\n\tscreenHeight=1220\n[NextGen/PostProcessing]\n\tgameResolutionTier=0\n');
});

// Layout guard. The engine resets every saved window position and size when the screen size
// stored with the layout differs from the current one at all (CuiSettings load_form_0006, exact
// equality), and saves the reset layout over the old one. The window size is the default only for
// a profile without saved layouts: a saved layout's size replaces it (fitDisplay).
test('PERF-02 layout guard: a saved layout pins its size over the measured window size', async () => {
  const boot = (await import('node:fs')).readFileSync(new URL('../public/native/boot.mjs', import.meta.url), 'utf8');
  const fitDisplay = new Function(/^const RENDER_MIN = .*$/m.exec(boot)[0] + '\n' + /^const DISPLAY_REFERENCE = .*$/m.exec(boot)[0] + '\n' +
    /^const displayReference = [\s\S]*?^\};$/m.exec(boot)[0] + '\n' + /^function uiFactor\([\s\S]*?^\}$/m.exec(boot)[0] + '\n' +
    /^const OPTIONS_WINDOW = .*$/m.exec(boot)[0] + '\n' + /^function fitDisplay\([\s\S]*?^\}$/m.exec(boot)[0] + '\nreturn fitDisplay;')();
  const { readFileSync, existsSync } = await import('node:fs');
  const src = new URL('../native/source/engine/client/library/clientUserInterface/src/shared/core/CuiSettings.cpp', import.meta.url);
  if (existsSync(src)) {
    const cpp = readFileSync(src, 'utf8');
    // The engine check this guard exists for; if it ever becomes tolerant, revisit the default.
    assert.match(cpp, /localSizeLocationOk = \(currentResolution\.x == s_screenResolution\.x && currentResolution\.y == s_screenResolution\.y\)/);
  }
  const layout = { width: 3840, height: 2160, source: 'layout' }, installed = { width: 3840, height: 2160, uiScale: 2 };
  for (const search of ['', '?x=1', '?render=', '?render=WINDOW', '?render=window'])
    for (const dpr of [1, 1.5, 2, 2.4]) {
      const measured = renderSize(hd, stage(1501, 812), { devicePixelRatio: dpr, search });
      assert.deepEqual([measured.width, measured.height], [Math.round(1501 * dpr), Math.round(812 * dpr)], `${search} dpr ${dpr}`);
      assert.deepEqual(fitDisplay(measured, installed, layout), layout, `${search} dpr ${dpr}`);
    }
});

// A saved layout pins the start size: the engine keeps window sizes and positions only when the
// size stored in the layout (RESO) equals the current one.
function iffLayout(type, version, width, height, extra = 0) {
  const body = 4 + 4 + 4 + 8 + extra;              // inner FORM name + RESO header + data + rest
  const b = new Uint8Array(12 + 8 + body);
  const put = (o, s) => { for (let i = 0; i < 4; i++) b[o + i] = s.charCodeAt(i); };
  const be = (o, v) => { b[o] = v >>> 24; b[o + 1] = v >>> 16 & 255; b[o + 2] = v >>> 8 & 255; b[o + 3] = v & 255; };
  const le = (o, v) => { b[o] = v & 255; b[o + 1] = v >>> 8 & 255; b[o + 2] = v >>> 16 & 255; b[o + 3] = v >>> 24 & 255; };
  put(0, 'FORM'); be(4, b.length - 8); put(8, type);
  put(12, 'FORM'); be(16, b.length - 20); put(20, version);
  put(24, 'RESO'); be(28, 8); le(32, width); le(36, height);
  return b;
}
function memFs(files) {
  const map = new Map(Object.entries(files));
  const dirs = new Set();
  for (const p of map.keys()) for (let d = p.slice(0, p.lastIndexOf('/')); d; d = d.slice(0, d.lastIndexOf('/'))) dirs.add(d);
  const writes = [];
  return {
    writes, map,
    readdir(d) { if (!dirs.has(d)) throw Error('ENOENT'); const out = new Set(); for (const p of [...map.keys(), ...dirs]) if (p.startsWith(d + '/') && !p.slice(d.length + 1).includes('/')) out.add(p.slice(d.length + 1)); return ['.', '..', ...out]; },
    lstat(p) { if (dirs.has(p)) return { mode: 1, size: 0 }; if (!map.has(p)) throw Error('ENOENT'); return { mode: 2, size: map.get(p).length, mtime: new Date(1000) }; },
    stat(p) { return this.lstat(p); },
    isDir: m => m === 1, isFile: m => m === 2,
    readFile(p) { return map.get(p); },
    writeFile(p, data) { writes.push(p); map.set(p, data); },
  };
}

test('PERF-02 savedLayoutSize reads the layout size and keeps one backup copy', async () => {
  const { savedLayoutSize } = await import('../public/native/boot.mjs');
  const uis = iffLayout('UIST', '0006', 1500, 813, 64), cht = iffLayout('CHIS', '0003', 1500, 813);
  const fs = memFs({ '/swg/profiles/acct/cluster/123.uis': uis, '/swg/profiles/acct/cluster/123.cht': cht,
    '/swg/profiles/acct/cluster/notes.txt': new Uint8Array(50) });
  assert.deepEqual(savedLayoutSize(fs), { width: 1500, height: 813, source: 'layout' });
  assert.deepEqual(fs.writes.sort(), ['/swg/profiles/acct/cluster/123.cht.pre-fit.bak', '/swg/profiles/acct/cluster/123.uis.pre-fit.bak']);
  assert.equal(fs.map.get('/swg/profiles/acct/cluster/123.uis.pre-fit.bak'), uis);
  // The copy is made once: a later start never overwrites it.
  fs.map.set('/swg/profiles/acct/cluster/123.uis', iffLayout('UIST', '0006', 2000, 1000));
  fs.writes.length = 0;
  savedLayoutSize(fs);
  assert.deepEqual(fs.writes, []);
  assert.equal(fs.map.get('/swg/profiles/acct/cluster/123.uis.pre-fit.bak'), uis);
});

test('PERF-02 savedLayoutSize: no layouts, damaged files and mixed sizes', async () => {
  const { savedLayoutSize } = await import('../public/native/boot.mjs');
  assert.equal(savedLayoutSize(memFs({})), null);
  assert.equal(savedLayoutSize(memFs({ '/swg/profiles/a/b/1.uis': new Uint8Array(10) })), null);
  const bad = iffLayout('UIST', '0006', 1500, 813); bad[24] = 0x58;          // not RESO
  const huge = iffLayout('UIST', '0006', 99999, 813);
  assert.equal(savedLayoutSize(memFs({ '/swg/profiles/a/b/1.uis': bad, '/swg/profiles/a/b/2.uis': huge })), null);
  // Two characters at 3840x2160, one at a window size: the common size wins.
  const mixed = memFs({ '/swg/profiles/a/b/1.uis': iffLayout('UIST', '0006', 3840, 2160),
    '/swg/profiles/a/b/2.uis': iffLayout('UIST', '0006', 3840, 2160), '/swg/profiles/a/c/3.uis': iffLayout('UIST', '0006', 1500, 813) });
  assert.deepEqual(savedLayoutSize(mixed, '/swg/profiles', { backup: false }), { width: 3840, height: 2160, source: 'layout' });
  assert.deepEqual(mixed.writes, []);
});

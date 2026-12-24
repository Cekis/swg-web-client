// The HD page draws at the window's real pixels (at most the installed size) and scales the
// interface with the height, so the options window always fits. At the installed 3840x2160 no
// display_fit.cfg is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderSize, displayFitCfg } from '../public/native/boot.mjs';

// boot.mjs keeps a fixed export list, so its internal display helpers are taken from the source as written.
const src = readFileSync(new URL('../public/native/boot.mjs', import.meta.url), 'utf8');
const piece = re => { const m = re.exec(src); assert.ok(m, String(re)); return m[0]; };
const { fitDisplay, installedDisplay, uiFactor, OPTIONS_WINDOW } = new Function([
  piece(/^const RENDER_MIN = .*$/m), piece(/^const DISPLAY_KEYS = .*$/m), piece(/^const DISPLAY_REFERENCE = .*$/m),
  piece(/^const displayReference = [\s\S]*?^\};$/m),
  piece(/^function installedDisplay\(texts\) \{[\s\S]*?^\}$/m), piece(/^const OPTIONS_WINDOW = .*$/m),
  piece(/^function uiFactor\([\s\S]*?^\}$/m), piece(/^function fitDisplay\([\s\S]*?^\}$/m),
  'return { fitDisplay, installedDisplay, uiFactor, OPTIONS_WINDOW };'].join('\n'))();

const stage = (width, height) => ({ getBoundingClientRect: () => ({ width, height }) });
const hd = { edition: 'hd' };
const enc = s => new TextEncoder().encode(s);
// The installed HD settings as the remaster ships them (made-up file, same keys).
const installed = installedDisplay([enc('[ClientGraphics]\n\twindowed=1\n'),
  enc('[ClientGraphics]\n\tscreenWidth=3840\n\tscreenHeight=2160\n[ClientUserInterface]\n\tuiScalingFactor=2.0\n')]);
const text = fit => (fit ? new TextDecoder().decode(displayFitCfg(fit)) : null);
// What a start writes: the size measured at start, then the installed cfgs and saved layouts.
const start = (w, h, dpr, search = '', layout = null) => fitDisplay(renderSize(hd, stage(w, h), { devicePixelRatio: dpr, search }), installed, layout);
// The options window, in pixels, must lie on the screen: top 22 + height 622 units, width 651.
function fits(fit, W, H) {
  const f = fit?.uiScale ?? installed.uiScale;
  return (OPTIONS_WINDOW.top + OPTIONS_WINDOW.height) * f <= H && OPTIONS_WINDOW.width * f <= W &&
    (OPTIONS_WINDOW.top + OPTIONS_WINDOW.minHeight) * f <= H && OPTIONS_WINDOW.minWidth * f <= W;
}

test('display fit: the installed values are read from the HD cfgs, last value wins', () => {
  assert.deepEqual(installed, { width: 3840, height: 2160, uiScale: 2 });
  assert.deepEqual(installedDisplay([enc('[ClientGraphics]\nscreenWidth = 1920\n'), enc('[ClientGraphics]\n\tscreenWidth=2560\n#x\n[Other]\n\tscreenHeight=9\n')]), { width: 2560 });
  assert.deepEqual(installedDisplay([undefined, enc('')]), {});
});

test('display fit: every common screen draws at its own pixels and the options window fits', () => {
  const rows = [
    // CSS width, height, devicePixelRatio -> drawing size, interface factor
    [1280, 720, 1, 1280, 720, '0.937'],          // below 768 rows: the layout stays 768 units tall
    [1366, 768, 1, 1366, 768, '1.000'],          // from 768 rows up the factor never drops below 1.0
    [1920, 1080, 1, 1920, 1080, '1.000'],
    [2560, 1440, 1, 2560, 1440, '1.333'],
    [3440, 1440, 1, 3440, 1440, '1.333'],
    [1536, 864, 1.25, 1920, 1080, '1.000'],      // 1080p screen at 125 % page zoom
    [1600, 900, 2.4, 3840, 2160, null],          // 4K screen at display scale 2.4: installed size
    [1280, 720, 3, 3840, 2160, null],            // the same at 125 % zoom (2.4 x 1.25)
  ];
  for (const [w, h, dpr, W, H, f] of rows) {
    const fit = start(w, h, dpr);
    const label = `${w}x${h} at ${dpr}`;
    if (f === null) { assert.equal(fit, null, label); assert.ok(fits(fit, W, H), label); continue; }
    assert.deepEqual([fit.width, fit.height, fit.uiScale.toFixed(3)], [W, H, f], label);
    assert.ok(fits(fit, W, H), label);
    assert.equal(text(fit), `[ClientGraphics]\n\tscreenWidth=${W}\n\tscreenHeight=${H}\n[NextGen/PostProcessing]\n\tgameResolutionTier=0\n[ClientUserInterface]\n\tuiScalingFactor=${f}\n`, label);
  }
});

test('display fit: without the factor the options window leaves a 1080p screen (the reported bug)', () => {
  const old = { width: 1920, height: 1080 };                   // ?render=1920x1080 before: factor stayed 2.0
  assert.equal(fits(old, 1920, 1080), false);
  assert.equal((OPTIONS_WINDOW.top + OPTIONS_WINDOW.height) * installed.uiScale, 1288);
  const now = fitDisplay(renderSize(hd, stage(800, 600), { devicePixelRatio: 1, search: '?render=1920x1080' }), installed);
  assert.deepEqual(now, { width: 1920, height: 1080, source: 'choice', uiScale: 1 });
  assert.ok(fits(now, 1920, 1080));
});

test('display fit: at 3840x2160 no file is written, or only the mode keys', () => {
  // default: no file at all, as before
  assert.equal(start(1600, 900, 2.4), null);
  assert.equal(start(3840, 2160, 1), null);
  // ?render=install: no file
  assert.equal(start(1500, 813, 1, '?render=install'), null);
  // a saved layout at 3840x2160, or ?render=3840x2160 / window: only the mode keys
  const before = '[ClientGraphics]\n\tscreenWidth=3840\n\tscreenHeight=2160\n[NextGen/PostProcessing]\n\tgameResolutionTier=0\n';
  assert.equal(text(start(1500, 813, 1, '', { width: 3840, height: 2160, source: 'layout' })), before);
  assert.equal(text(start(800, 600, 1, '?render=3840x2160')), before);
  assert.equal(text(start(1600, 900, 2.4, '?render=window')), before);
});

test('display fit: larger windows are capped at the installed size, keeping their shape', () => {
  assert.equal(start(5120, 2880, 1), null);                                   // 5K -> 3840x2160
  const wide = start(5120, 1440, 1);                                          // super-wide
  assert.deepEqual([wide.width, wide.height, wide.uiScale], [3840, 1080, 1]);
  assert.ok(fits(wide, 3840, 1080));
  // an explicit size is never capped
  assert.deepEqual(start(800, 600, 1, '?render=5120x2880'), { width: 5120, height: 2880, source: 'choice', uiScale: 2.666 });
});

test('display fit: a saved layout pins its size and gets a matching factor; an explicit size still wins', () => {
  const layout = { width: 1920, height: 1080, source: 'layout' };
  assert.deepEqual(start(3840, 2160, 1, '', layout), { ...layout, uiScale: 1 });
  assert.deepEqual(start(1280, 720, 1, '?render=2560x1440', layout), { width: 2560, height: 1440, source: 'choice', uiScale: 1.333 });
});

test('display fit: very small windows keep the factor where the options window fits, within 0.5 to 4', () => {
  for (const [w, h] of [[640, 480], [800, 600], [1024, 768], [700, 1200]]) {
    const fit = start(w, h, 1);
    assert.ok(fit.uiScale >= 0.5 && fit.uiScale <= 4, `${w}x${h}`);
    assert.ok(fits(fit, fit.width, fit.height), `${w}x${h}`);
  }
  assert.equal(uiFactor(100000, 100000, installed), 4);
  assert.equal(uiFactor(640, 480, {}), 0.625);
});

test('display fit: changing the window while the game runs keeps this start\'s size; the next start uses the new one', async () => {
  // The size is measured once per start (no resize listener rewrites display_fit.cfg) ...
  assert.equal(src.match(/= renderSize\(config, /g).length, 1);
  assert.doesNotMatch(src, /addEventListener\(['"]resize['"]/);
  assert.equal(src.match(/FS\.writeFile\('\/swg\/' \+ DISPLAY_CFG/g).length, 1);
  // ... so a 1080p start stays 1080p after the window grows, and the next start draws at the new size.
  const first = start(1920, 1080, 1), next = start(2560, 1440, 1);
  assert.deepEqual([first.width, first.height, first.uiScale], [1920, 1080, 1]);
  assert.deepEqual([next.width, next.height, next.uiScale], [2560, 1440, 1.333]);
});

test('display fit: without installed values (no remaster_gfx.cfg) the remaster reference 3840x2160 at 2.0 is used, and the file is always written', () => {
  const none = installedDisplay([]);
  assert.deepEqual(none, {});
  const at = (w, h, dpr = 1, search = '') => fitDisplay(renderSize(hd, stage(w, h), { devicePixelRatio: dpr, search }), none);
  // the same factors as with the installed file ...
  for (const [w, h, f] of [[1280, 720, 0.937], [1920, 1080, 1], [2560, 1440, 1.333]]) {
    const fit = at(w, h);
    assert.deepEqual([fit.width, fit.height, fit.uiScale], [w, h, f]);
    assert.ok(fits(fit, w, h));
  }
  // ... the same cap, but at 3840x2160 the size and factor are written, since nothing else names them
  assert.equal(text(at(1600, 900, 2.4)), '[ClientGraphics]\n\tscreenWidth=3840\n\tscreenHeight=2160\n[NextGen/PostProcessing]\n\tgameResolutionTier=0\n[ClientUserInterface]\n\tuiScalingFactor=2.000\n');
  assert.deepEqual([at(5120, 2880).width, at(5120, 2880).height], [3840, 2160]);
  // only a factor: the reference size; only a size: the engine's default factor 1.0 at that size
  assert.deepEqual(fitDisplay(renderSize(hd, stage(1920, 1080), { devicePixelRatio: 1, search: '' }), { uiScale: 2 }).uiScale, 1);
  assert.deepEqual(fitDisplay(renderSize(hd, stage(1920, 1080), { devicePixelRatio: 1, search: '' }), { width: 2560, height: 1440 }).uiScale, 1);
});

test('display fit: text keeps its size from 768 rows up, and no screen gets a layout under 768 units (the empty galaxy panel)', () => {
  // Live server, build F, 2026-12-22: at factor 1.0 the galaxy screen's name and Change Galaxy button collapse at
  // 720 layout units and are complete at 768; with the installed 2.0 kept at 1920x1080 (540 units) the panel was empty.
  for (const [w, h, f] of [[1280, 720, 0.937], [1366, 768, 1], [1600, 900, 1], [1920, 1080, 1], [2560, 1440, 1.333], [3840, 2160, 2]]) {
    const got = uiFactor(w, h, installed);
    assert.equal(got, f, `${w}x${h}`);
    assert.ok(h / got >= 768 - 1, `${w}x${h}: ${Math.round(h / got)} layout units`);
  }
  // the 1080-rows rule alone (factor 0.666 at 720) shrank text by a third; a fixed 1.0 left 720 units: both rejected
  assert.ok(uiFactor(1280, 720, installed) > 720 / 1080);
  assert.ok(720 / uiFactor(1280, 720, installed) >= 767);
});

test('display fit: the resolution step of the HD settings file does not replace the fitted size', () => {
  // Graphics::install reads these keys, the last value winning (ConfigFile); a step 1-4 replaces the size.
  const steps = [null, [1280, 720], [1920, 1080], [2560, 1440], [3840, 2160]];
  const drawn = texts => {
    const v = {};
    for (const t of texts) for (const line of t.split('\n')) {
      const kv = /^\s*(screenWidth|screenHeight|gameResolutionTier)=(\d+)$/.exec(line);
      if (kv) v[kv[1]] = Number(kv[2]);
    }
    return steps[v.gameResolutionTier ?? 0] ?? [v.screenWidth, v.screenHeight];
  };
  // A settings file from an earlier HD release: a step, but no size and no interface factor.
  const shipped = '[NextGen/PostProcessing]\ngameResolutionTier=4\n';
  const fit = fitDisplay(renderSize(hd, stage(1024, 768), { devicePixelRatio: 2, search: '' }), installedDisplay([enc(shipped)]));
  assert.deepEqual([fit.width, fit.height], [2048, 1536]);
  assert.deepEqual(drawn([shipped, text(fit)]), [2048, 1536]);
  // An installed file with the size and the step, on a smaller window.
  const own = '[ClientGraphics]\nscreenWidth=3840\nscreenHeight=2160\n' + shipped;
  assert.deepEqual(drawn([own, text(start(1920, 1080, 1))]), [1920, 1080]);
});

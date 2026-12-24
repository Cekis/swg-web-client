// Saved window layouts follow the drawing size: carried over in interface units, one kept copy per size group.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// boot.mjs keeps a fixed export list, so its internal layout helpers are taken from the source as written.
const src = readFileSync(new URL('../public/native/boot.mjs', import.meta.url), 'utf8');
const piece = re => { const m = re.exec(src); assert.ok(m, String(re)); return m[0]; };
const fn = name => piece(new RegExp('^function ' + name + '\\([\\s\\S]*?^\\}$', 'm'));
const { carryLayouts, layoutParse, layoutCarry } = new Function([
  piece(/^const LAYOUT_RE = .*$/m), piece(/^const LAYOUT_NEAR = .*$/m), piece(/^const OPTIONS_WINDOW = .*$/m),
  piece(/^const LAYOUT_BARS = .*$/m), piece(/^const LAYOUT_EDGE = .*$/m), piece(/^const layoutPut = .*$/m), fn('layoutPlace'), fn('layoutBars'), fn('layoutMerge'), piece(/^const LAYOUT_HEAL = .*$/m), fn('layoutHeal'),
  piece(/^const sameBytes = .*$/m), 'const safeErrorText = e => String(e?.message ?? e);',
  fn('layoutReso'), fn('layoutParse'), fn('uiFactor'), fn('layoutUnits'), fn('layoutCarry'), fn('layoutNear'), fn('carryLayouts'),
  'return { carryLayouts, layoutParse, layoutCarry };'].join('\n'))();

const installed = { width: 3840, height: 2160, uiScale: 2 };
// A layout file as CuiSettings writes it: FORM UIST > FORM 0006 > RESO, then one FORM OWNE per window.
function layout(width, height, windows, type = 'UIST', version = '0006') {
  const parts = [];
  const chunk = (tag, body) => { const b = Buffer.alloc(8 + body.length); b.write(tag, 0, 'latin1'); b.writeUInt32BE(body.length, 4); body.copy(b, 8); return b; };
  const form = (tag, body) => chunk('FORM', Buffer.concat([Buffer.from(tag, 'latin1'), body]));
  const ints = (...v) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeInt32LE(x, 4 * i)); return b; };
  parts.push(chunk('RESO', ints(width, height)));
  for (const w of windows) {
    const inner = [chunk('NAME', Buffer.from(w.name + '\0', 'latin1'))];
    if (w.size) inner.push(chunk('SIZE', ints(...w.size)));
    if (w.at) inner.push(chunk('LOCA', ints(...w.at)));
    const int = (key, v) => chunk('DATA', Buffer.concat([Buffer.from(key + '\0', 'latin1'), ints(v)]));
    const text = Object.entries(w.strs ?? {}).map(([key, v]) => chunk('DATA', Buffer.concat([Buffer.from(key + '\0', 'latin1'), ints(v.length), Buffer.from(v, 'utf16le')])));
    const data = Object.entries(w.dats ?? {}).map(([key, v]) => chunk('DATA', Buffer.concat([Buffer.from(key + '\0', 'latin1'), ints(v.length), Buffer.from(v, 'latin1')])));
    if (w.strs || w.dats) inner.push(form('STRS', Buffer.concat(text)), form('DATS', Buffer.concat(data)));
    inner.push(form('INTS', Buffer.concat([int('opened', 1), ...Object.entries(w.ints ?? {}).map(([key, v]) => int(key, v))])));
    parts.push(form('OWNE', Buffer.concat(inner)));
  }
  return new Uint8Array(form(type, form(version, Buffer.concat(parts))));
}
function read(bytes) {
  const p = layoutParse(bytes), le = o => p.le(o);
  return { reso: [p.reso.width, p.reso.height], windows: p.windows.map(w => ({ size: w.size === null ? null : [le(w.size), le(w.size + 4)], at: w.loca === null ? null : [le(w.loca), le(w.loca + 4)] })) };
}
function memFs(files) {
  const map = new Map(Object.entries(files));
  const dirs = new Set();
  for (const p of map.keys()) for (let d = p.slice(0, p.lastIndexOf('/')); d; d = d.slice(0, d.lastIndexOf('/'))) dirs.add(d);
  const writes = [];
  return {
    writes, map,
    readdir(d) { if (!dirs.has(d)) throw Error('ENOENT'); const out = new Set(); for (const p of [...map.keys(), ...dirs]) if (p.startsWith(d + '/') && !p.slice(d.length + 1).includes('/')) out.add(p.slice(d.length + 1)); return ['.', '..', ...out]; },
    lstat(p) { if (dirs.has(p)) return { mode: 1, size: 0 }; if (!map.has(p)) throw Error('ENOENT'); return { mode: 2, size: map.get(p).length }; },
    stat(p) { return this.lstat(p); },
    isDir: m => m === 1, isFile: m => m === 2,
    readFile(p) { if (!map.has(p)) throw Error('ENOENT'); return map.get(p).slice(); },
    writeFile(p, data) { writes.push(p); map.set(p, new Uint8Array(data)); },
  };
}
const FILE = '/swg/profiles/acct/cluster/123.uis';
// a left window, a centred one, a right one and one at the bottom right; interface units at 1920x1080
const windows = [{ name: 'chat', size: [500, 300], at: [10, 700] }, { name: 'options', size: [651, 622], at: [634, 22] },
  { name: 'radar', size: [250, 250], at: [1660, 10] }, { name: 'toolbar', size: [400, 80], at: [1510, 990] }, { name: 'pos-only', at: [5, 5] }];
// without the page's own safety copies, which have tests of their own below
const names = fs => [...fs.map.keys()].filter(n => !/(?:start|fit)\.bak$/.test(n) || n.endsWith('.pre-fit.bak')).sort();

test('layouts: first session in a 2560x1440 window, then 4K full screen: the layout comes along, the original is kept', () => {
  const original = layout(2560, 1440, windows), fs = memFs({ [FILE]: original });
  assert.deepEqual(carryLayouts(fs, { width: 3840, height: 2160 }, installed), [FILE]);
  assert.deepEqual(names(fs), [FILE, FILE + '.2560x1440.fit', FILE + '.pre-fit.bak']);
  assert.deepEqual(fs.map.get(FILE + '.pre-fit.bak'), original);
  assert.deepEqual(fs.map.get(FILE + '.2560x1440.fit'), original);
  // 2560x1440 at factor 1.333 is 1920x1080 units (1280x720 now keeps 768 units, MIN_LAYOUT_HEIGHT); 4K at 2.0 is 1920x1080: every window keeps its place
  const now = read(fs.map.get(FILE));
  assert.deepEqual(now.reso, [3840, 2160]);
  assert.deepEqual(now.windows.map(w => w.at), [[10, 700], [634, 22], [1660, 10], [1510, 990], [5, 5]]);
  assert.deepEqual(now.windows.map(w => w.size), [[500, 300], [651, 622], [250, 250], [400, 80], null]);
  // nothing else in the file changed
  const a = fs.map.get(FILE), b = original;
  const p = layoutParse(b), fields = [32, ...p.windows.flatMap(w => [w.size, w.loca]).filter(o => o !== null)];
  const diff = [...a].flatMap((x, i) => (x !== b[i] ? [i] : []));
  assert.ok(diff.length && diff.every(i => fields.some(o => i >= o && i < o + 8)), 'only RESO, SIZE and LOCA values');
  assert.equal(a.length, b.length);
});

test('layouts: 4K full screen, then with a browser toolbar, and back: one group, back to the same bytes', () => {
  const original = layout(3840, 2160, windows), fs = memFs({ [FILE]: original });
  const toolbar = { width: 3840, height: 1949 };
  carryLayouts(fs, toolbar, installed);
  const carried = read(fs.map.get(FILE));
  assert.deepEqual(carried.reso, [3840, 1949]);
  // 3840x1949 at factor 1.804 is 2129x1080 units: left stays, centre moves half, right moves fully
  assert.deepEqual(carried.windows.map(w => w.at), [[10, 700], [738, 22], [1869, 10], [1719, 990], [5, 5]]);
  carryLayouts(fs, { width: 3840, height: 2160 }, installed);
  assert.deepEqual(fs.map.get(FILE), original);
  assert.deepEqual(names(fs), [FILE, FILE + '.3840x2160.fit', FILE + '.pre-fit.bak'], 'a toolbar does not start a new layout');
  // a bookmark bar on top of it: still the same group
  carryLayouts(fs, { width: 3840, height: 1890 }, installed);
  carryLayouts(fs, toolbar, installed);
  carryLayouts(fs, { width: 3840, height: 2160 }, installed);
  assert.deepEqual(fs.map.get(FILE), original);
  assert.deepEqual(names(fs), [FILE, FILE + '.3840x2160.fit', FILE + '.pre-fit.bak']);
});

test('layouts: two sizes in turn five times, with the player moving a window at each: no drift', () => {
  const fs = memFs({ [FILE]: layout(3840, 2160, windows) });
  const wide = { width: 3440, height: 1440 }, full = { width: 3840, height: 2160 };
  carryLayouts(fs, wide, installed);
  const firstWide = read(fs.map.get(FILE));
  // the player moves the chat window while playing wide (the engine saves it)
  const moved = layout(3440, 1440, windows.map((w, i) => (i === 0 ? { ...w, at: [40, 600] } : { ...w, at: firstWide.windows[i].at })));
  fs.map.set(FILE, moved);
  carryLayouts(fs, full, installed);
  const firstFull = fs.map.get(FILE);
  assert.deepEqual(read(firstFull).windows[0].at, [10, 700], '4K keeps its own copy');
  for (let i = 0; i < 5; i++) {
    carryLayouts(fs, wide, installed);
    assert.deepEqual(fs.map.get(FILE), moved, 'round ' + i + ' wide');
    carryLayouts(fs, full, installed);
    assert.deepEqual(fs.map.get(FILE), firstFull, 'round ' + i + ' full');
  }
  assert.deepEqual(names(fs), [FILE, FILE + '.3440x1440.fit', FILE + '.3840x2160.fit', FILE + '.pre-fit.bak']);
});

test('layouts: a window moved while playing with a toolbar is where the player left it at 4K', () => {
  const fs = memFs({ [FILE]: layout(3840, 2160, windows) });
  carryLayouts(fs, { width: 3840, height: 1949 }, installed);
  const there = read(fs.map.get(FILE));
  const moved = there.windows.map((w, i) => ({ ...windows[i], at: i === 2 ? [1500, 300] : w.at }));
  fs.map.set(FILE, layout(3840, 1949, moved));                        // the radar, right side, moved down and left
  carryLayouts(fs, { width: 3840, height: 2160 }, installed);
  assert.deepEqual(read(fs.map.get(FILE)).windows[2].at, [1291, 300]);   // right-anchored: 209 units less
  carryLayouts(fs, { width: 3840, height: 1949 }, installed);
  assert.deepEqual(read(fs.map.get(FILE)).windows[2].at, [1500, 300]);
});

test('layouts: a window larger than the new screen is kept on it', () => {
  const fs = memFs({ [FILE]: layout(3840, 2160, [{ name: 'map', size: [1800, 1000], at: [100, 60] }]) });
  carryLayouts(fs, { width: 1280, height: 1024 }, installed);       // 5:4, 1280x1024 at 0.948 -> 1350x1080 units
  const w = read(fs.map.get(FILE)).windows[0];
  assert.ok(w.size[0] <= 1350 && w.at[0] >= 0 && w.at[0] + w.size[0] <= 1350, JSON.stringify(w));
  assert.ok(w.at[1] + w.size[1] <= 1081);
});

test('layouts: a damaged file is left exactly as it is; a chat history file is carried like a settings file', () => {
  const bad = layout(2560, 1440, windows); bad[bad.length - 30] = 0xff; bad[46] = 0xff;   // an OWNE length past the end
  const cht = layout(2560, 1440, windows, 'UIST', '0003');
  const fs = memFs({ [FILE]: bad, '/swg/profiles/acct/cluster/123.cht': cht, '/swg/profiles/acct/cluster/notes.txt': new Uint8Array(50) });
  carryLayouts(fs, { width: 3840, height: 2160 }, installed);
  assert.deepEqual(fs.map.get(FILE), bad);
  assert.ok(!fs.writes.some(p => p.startsWith(FILE)));
  assert.deepEqual(read(fs.map.get('/swg/profiles/acct/cluster/123.cht')).reso, [3840, 2160]);
  const short = memFs({ [FILE]: bad.slice(0, 20) });
  carryLayouts(short, { width: 3840, height: 2160 }, installed);
  assert.deepEqual(short.writes, []);
});

test('layouts: at 4K with layouts made at 4K, or with nothing saved, nothing is written', () => {
  const fs = memFs({ [FILE]: layout(3840, 2160, windows) });
  assert.deepEqual(carryLayouts(fs, { width: 3840, height: 2160 }, installed), []);
  assert.deepEqual(fs.writes, []);
  const empty = memFs({});
  assert.deepEqual(carryLayouts(empty, { width: 3840, height: 2160 }, installed), []);
  assert.deepEqual(empty.writes, []);
});

test('layouts: a copy that cannot be confirmed leaves the live file untouched', () => {
  const original = layout(2560, 1440, windows), fs = memFs({ [FILE]: original });
  const write = fs.writeFile;
  fs.writeFile = (p, d) => write.call(fs, p, p.endsWith('.fit') ? d.slice(0, 10) : d);   // a copy that comes back short
  carryLayouts(fs, { width: 3840, height: 2160 }, installed);
  assert.deepEqual(fs.map.get(FILE), original);
});

// The toolbar and the pet bar save their place as plain numbers, which the engine applies at any picture size.
const BAR_KEYS = ['toolbarLocationX', 'toolbarLocationY', 'petBarLocationX', 'petBarLocationY'];
const bars = (...at) => [{ name: 'SwgCuiToolbar', ints: { numPanes: 6, ...Object.fromEntries(BAR_KEYS.map((k, i) => [k, at[i]])), defaultActionSlot: 3 } }];
const places = bytes => BAR_KEYS.map(k => { const b = Buffer.from(bytes); return b.readInt32LE(b.indexOf(k + '\0', 0, 'latin1') + k.length + 1); });
const CLASSIC = { width: 1920, height: 1080 }, HD = { width: 2788, height: 1746 };   // HD: factor 1.616, 1725x1080 units
const toClassic = (fs, w = 1920, h = 1080) => carryLayouts(fs, { width: w, height: h }, installed, undefined, [w, h]);
const edge = [1350, 994, 1338, 967];                                                // where the game puts them at 1920x1080

test('bars: Classic at 1920x1080, then HD at 2788x1746: both keep their distance to the right edge, and back', () => {
  const fs = memFs({ [FILE]: layout(1920, 1080, bars(...edge)) });
  carryLayouts(fs, HD, installed);
  assert.deepEqual(places(fs.map.get(FILE)), [1155, 994, 1143, 967]);
  fs.map.set(FILE, layout(2788, 1746, bars(1155, 994, 1143, 967)));                  // the game saves in HD
  toClassic(fs);
  assert.deepEqual(places(fs.map.get(FILE)), edge);
});

test('bars: HD, then Classic in a small picture: both are on the screen, and HD gets its places back', () => {
  const saved = layout(2788, 1746, [...bars(1155, 994, 1143, 967), ...windows]), fs = memFs({ [FILE]: saved });
  for (let i = 0; i < 3; i++) {                                                     // three starts that never enter the world
    toClassic(fs, 1024, 768);
    assert.deepEqual(places(fs.map.get(FILE)), [454, 682, 442, 655]);               // the places of the original at 1024x768
  }
  const now = read(fs.map.get(FILE)), before = read(saved);
  assert.deepEqual([now.reso, now.windows.slice(1)], [before.reso, before.windows.slice(1)], 'the engine puts the other windows back itself');
  carryLayouts(fs, HD, installed);
  assert.deepEqual(fs.map.get(FILE), saved, 'the game never saved: nothing is lost');
});

test('bars: what is moved in Classic stays in Classic, what is moved in HD stays in HD, also with no copy before', () => {
  const save = (fs, w, h, at) => fs.map.set(FILE, layout(w, h, [...bars(...at), ...windows]));
  const hd = [700, 800, 1143, 967], low = [20, 950, 1338, 967];
  for (const abrupt of [false, true]) {                                             // true: an HD game before that never saved
    const first = layout(2788, 1746, [...bars(...hd), ...windows]), fs = memFs({ [FILE]: first });
    if (abrupt) carryLayouts(fs, HD, installed);
    const before = read(first).windows;
    toClassic(fs);
    assert.deepEqual(places(fs.map.get(FILE)), [797, 800, 1338, 967], 'the first time in Classic: carried over');
    save(fs, 1920, 1080, low);
    if (abrupt) carryLayouts(fs, HD, installed);
    carryLayouts(fs, HD, installed);
    assert.deepEqual(places(fs.map.get(FILE)), hd, 'HD has its own places');
    assert.deepEqual(read(fs.map.get(FILE)).windows, before);
    save(fs, 2788, 1746, [0, 0, 0, 967]); toClassic(fs);
    assert.deepEqual(places(fs.map.get(FILE)), low, 'Classic has its own places');
    save(fs, 1920, 1080, edge); carryLayouts(fs, HD, installed);
    assert.deepEqual(places(fs.map.get(FILE)), [0, 0, 0, 967], 'the last of HD');
  }
});

test('bars: the same picture again: a good place stays and nothing is written; a bar outside comes back', () => {
  for (const [w, h, at] of [[2788, 1746, [1155, 994, 1143, 967]], [2788, 1746, [0, 0, 700, 1025]], [2788, 1746, [1158, 997, 1143, 967]]]) {
    const fs = memFs({ [FILE]: layout(w, h, bars(...at)) });
    assert.deepEqual(carryLayouts(fs, HD, installed), []); assert.deepEqual(fs.writes, []);
  }
  const small = memFs({ [FILE]: layout(1920, 1080, bars(...edge)) });
  assert.deepEqual(toClassic(small), []); assert.deepEqual(small.writes, []);
  const broken = memFs({ [FILE]: layout(2788, 1746, bars(...edge)) });              // saved by a version without this repair
  carryLayouts(broken, HD, installed);
  assert.deepEqual(places(broken.map.get(FILE)), [1156, 994, 1338, 967]);
});

// Places and sizes as the game itself makes them at 1024x768 (ui_pda_exp_mon_skinned.inc, ui_ground_hud_buttonbar_skinned.inc).
const exp = (w, h) => ({ name: 'SwgCuiExpMonitor', size: [w - 10, 13], at: [6, h - 18] });
const buttons = (w, h) => ({ name: 'SwgCuiButtonBar', size: [260, 892], at: [w - 156, h - 698] });
const whole = (w, h) => ({ name: 'SwgCuiNotifications', size: [w, h], at: [0, 0] });
const game = (w, h) => [exp(w, h), buttons(w, h), whole(w, h)];
const geometry = list => list.map(({ size, at }) => ({ size, at }));

test('windows: Classic at 1024x768 or 1920x1080, then HD: the experience bar fills the width, the round button is at the edge', () => {
  for (const [w, h] of [[1024, 768], [1920, 1080]]) {
    const saved = layout(w, h, game(w, h)), fs = memFs({ [FILE]: saved });
    carryLayouts(fs, HD, installed);
    assert.deepEqual(read(fs.map.get(FILE)).windows, geometry(game(1725, 1080)), w + 'x' + h);   // as in a new HD profile
    carryLayouts(fs, { width: w, height: h }, installed);
    assert.deepEqual(fs.map.get(FILE), saved, 'and back');
  }
});

test('windows: one that the player made narrow stays narrow, one that nearly fills the width does not grow', () => {
  const mine = [{ name: 'SwgCuiExpMonitor', size: [600, 13], at: [212, 750] }, { name: 'left', size: [900, 200], at: [0, 100] }, { name: 'right', size: [900, 200], at: [124, 100] }];
  const fs = memFs({ [FILE]: layout(1024, 768, mine) });
  carryLayouts(fs, HD, installed);
  assert.deepEqual(read(fs.map.get(FILE)).windows.map(w => [w.size[0], w.at[0]]), [[600, 562], [900, 350], [900, 474]]);
});

test('windows: from a screen with more units than its size says, everything is brought inside', () => {
  // Classic at 2560x1440 has 2560x1440 units, a size of HD with the same pixels only 1920x1080
  const fs = memFs({ [FILE]: layout(2560, 1440, [{ name: 'radar', size: [139, 139], at: [2406, 1] }, { name: 'list', size: [400, 300], at: [1800, 20] }, exp(2560, 1440)]) });
  carryLayouts(fs, HD, installed);
  for (const w of read(fs.map.get(FILE)).windows) assert.ok(w.at[0] + w.size[0] <= 1725 && w.at[1] + w.size[1] <= 1080, JSON.stringify(w));
});

// Everything a player fills in: slots with commands and macros, chat tabs and history, options of windows. Read strictly, as
// the engine does (NAME, SIZE, LOCA, STRS, DATS, INTS; every length exact).
function strict(bytes) {
  const b = Buffer.from(bytes), tag = o => b.toString('latin1', o, o + 4), out = {};
  assert.equal(b.readUInt32BE(4) + 8, b.length); assert.equal(b.readUInt32BE(16) + 20, b.length);
  for (let at = 40; at < b.length;) {
    const end = at + 8 + b.readUInt32BE(at + 4), w = { content: {} }, order = [];
    assert.equal(tag(at) + tag(at + 8), 'FORMOWNE');
    let c = at + 12;
    for (; c < end; c += 8 + b.readUInt32BE(c + 4)) {
      const n = b.readUInt32BE(c + 4), kind = tag(c) === 'FORM' ? tag(c + 8) : tag(c);
      order.push(kind);
      if (kind === 'NAME') w.name = b.toString('latin1', c + 8, c + 7 + n);
      else if (kind === 'SIZE' || kind === 'LOCA') { assert.equal(n, 8); w[kind] = [b.readInt32LE(c + 8), b.readInt32LE(c + 12)]; }
      else for (let d = c + 12; d < c + 8 + n; d += 8 + b.readUInt32BE(d + 4)) {
        const z = b.indexOf(0, d + 8), key = b.toString('latin1', d + 8, z);
        if (BAR_KEYS.includes(key)) (w.bars ??= {})[key] = b.readInt32LE(z + 1);
        else w.content[kind + ' ' + key] = b.toString('hex', z + 1, d + 8 + b.readUInt32BE(d + 4));
      }
    }
    assert.equal(c, end);
    assert.deepEqual(order, ['NAME', 'SIZE', 'LOCA', 'STRS', 'DATS', 'INTS'].filter(x => order.includes(x)));
    assert.ok(!(w.name in out)); out[w.name] = w; at = end;
  }
  return out;
}
const contentOf = bytes => Object.fromEntries(Object.entries(strict(bytes)).map(([k, w]) => [k, w.content]));
const placesOf = bytes => Object.fromEntries(Object.entries(strict(bytes)).map(([k, w]) => [k, { SIZE: w.SIZE, LOCA: w.LOCA, bars: w.bars }]));
// The game saves: `n` stands for what the player did in this session.
function played(width, height, n, at) {
  const slots = Object.fromEntries(Array.from({ length: 5 + (n % 7) }, (_, i) => ['itemCmd_0_' + i, i % 2 ? '/macro mine' + n + 'x'.repeat(n % 5) : '/attack' + n]));
  return layout(width, height, [
    { name: 'SwgCuiToolbar', dats: slots, ints: { numPanes: 6, defaultActionSlot: n % 12, toolbarLocationX: at + 1, toolbarLocationY: 600 + at, petBarLocationX: at + 2, petBarLocationY: 500 + at } },
    { name: 'SwgCuiChatWindow', size: [400 + at, 200], at: [10 + at, 300], strs: { tabName_0: 'All ' + n, ['tabName_' + (n % 4 + 1)]: 'Guild \u00e9 ' + n }, dats: { subWindow_0: 'chat' + n }, ints: { tabCount: n % 4 + 2, userMovable: n % 2 } },
    { name: 'SwgCuiInventory', size: [500, 300 + at], at: [40, 50 + at], ints: { sort: n } },
    ...(n % 3 ? [{ name: 'opened once ' + n, size: [100, 100], at: [at, at], ints: { x: n } }] : []),
    ...(n % 2 ? [] : [{ name: 'SwgCuiQuestHelper', strs: { last: 'q' + n }, ints: { open: 1 } }])]);
}
const LOG = FILE.replace('.uis', '.cht');
const history = (width, height, n) => layout(width, height, [{ name: 'SwgCuiChatWindow', strs: Object.fromEntries(Array.from({ length: n + 1 }, (_, i) => ['line_' + i, 'said ' + i])), ints: { count: n + 1 } }], 'UIST', '0003');
const SIZES = [[3840, 2160], [2560, 1440], [1280, 900], [2788, 1746], [1920, 1080]];

test('content: slots, macros, chat and options are always the newest, places are those of the size', () => {
  let seed = 7; const pick = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let round = 0; round < 12; round++) {
    const others = { '/swg/profiles/acct/cluster/123.opt': new Uint8Array([1, 2, 3]), '/swg/profiles/acct/macros.txt': new Uint8Array([4]), '/swg/profiles/acct/keys.iff': new Uint8Array(60).fill(5) };
    const fs = memFs({ [FILE]: played(3840, 2160, 1, 10), [LOG]: history(3840, 2160, 1), ...others }), known = new Map([['3840x2160', placesOf(fs.map.get(FILE))]]);
    let newest = fs.map.get(FILE), newestLog = fs.map.get(LOG);
    for (let step = 2; step < 40; step++) {
      const [w, h] = SIZES[pick(SIZES.length)], classic = pick(4) === 0;
      if (classic) toClassic(fs, w, h); else carryLayouts(fs, { width: w, height: h }, installed);
      const now = fs.map.get(FILE), key = w + 'x' + h;
      assert.deepEqual(contentOf(now), contentOf(newest), 'step ' + step); assert.deepEqual(contentOf(fs.map.get(LOG)), contentOf(newestLog));
      if (!classic && known.has(key)) for (const [name, at] of Object.entries(placesOf(now))) {
        const before = known.get(key)[name];
        if (before?.SIZE || before?.bars) assert.deepEqual(at, before, 'step ' + step + ' ' + key + ' ' + name);
      }
      if (Buffer.compare(now, newest)) assert.deepEqual(fs.map.get(FILE + '.before-start.bak'), newest, 'the newest file is kept');
      if (pick(3) === 0) continue;                                                  // a start that ends before the world
      newest = played(w, h, step, pick(150)); newestLog = history(w, h, step);
      fs.map.set(FILE, newest); fs.map.set(LOG, newestLog);
      if (!classic) known.set(key, placesOf(newest)); else known.delete(key);
    }
    for (const [p, b] of Object.entries(others)) assert.deepEqual(fs.map.get(p), b);
  }
});

test('content: a place that only the copy of the size knows comes back, and nothing else from it', () => {
  const at4k = layout(3840, 2160, [{ name: 'map', size: [800, 600], at: [100, 50], ints: { zoom: 1 } }, { name: 'gone', size: [90, 90], at: [9, 9] }]);
  const fs = memFs({ [FILE]: at4k });
  carryLayouts(fs, HD, installed);
  fs.map.set(FILE, layout(2788, 1746, [{ name: 'map', ints: { zoom: 2 } }, { name: 'new', size: [70, 70], at: [7, 7] }]));
  carryLayouts(fs, { width: 3840, height: 2160 }, installed);
  const now = strict(fs.map.get(FILE));
  assert.deepEqual(Object.keys(now), ['map', 'new']);
  assert.deepEqual([now.map.SIZE, now.map.LOCA, now.map.content['INTS zoom'].slice(0, 2)], [[800, 600], [100, 50], '02']);
});

test('content: a toolbar moved by hand and nothing else is not taken for a game that never saved', () => {
  const at = x => layout(2788, 1746, bars(x, 994, 1143, 967)), fs = memFs({ [FILE]: at(1155) });
  toClassic(fs); carryLayouts(fs, HD, installed);
  fs.map.set(FILE, at(300));
  carryLayouts(fs, HD, installed);
  assert.deepEqual(fs.map.get(FILE), at(300));
});

test('content: planted faults: a damaged copy, a damaged file, a full disk', () => {
  const start = () => { const fs = memFs({ [FILE]: played(3840, 2160, 1, 10) }); carryLayouts(fs, HD, installed); fs.map.set(FILE, played(2788, 1746, 2, 20)); return fs; };
  const copy = FILE + '.3840x2160.fit', full = { width: 3840, height: 2160 }, newest = played(2788, 1746, 2, 20);
  for (const damage of [b => b.slice(0, 200), b => new Uint8Array(b.length), () => new Uint8Array(0), b => { const x = b.slice(); x[46] = 0x7f; return x; }]) {
    const fs = start(); fs.map.set(copy, damage(fs.map.get(copy)));
    carryLayouts(fs, full, installed);
    assert.deepEqual(contentOf(fs.map.get(FILE)), contentOf(newest));
    const broken = start(), bad = damage(newest); broken.map.set(FILE, bad); broken.writes.length = 0;
    carryLayouts(broken, full, installed); toClassic(broken);
    assert.deepEqual(broken.map.get(FILE), bad); assert.deepEqual(broken.writes, []);
  }
  for (let fail = 1; fail < 9; fail++) {                                            // the n-th write is cut in half
    const fs = start(), write = fs.writeFile; let n = 0;
    fs.writeFile = (p, data) => write(p, ++n === fail ? data.slice(0, data.length >> 1) : data);
    const warn = console.warn; console.warn = () => {}; try { carryLayouts(fs, full, installed); } finally { console.warn = warn; }
    assert.deepEqual(contentOf(fs.map.get(FILE)), contentOf(newest), 'write ' + fail);
    carryLayouts(fs, full, installed);
    assert.deepEqual(contentOf(fs.map.get(FILE)), contentOf(newest), 'the next start after write ' + fail);
  }
});

test('content: a copy from an earlier version is kept once before it is replaced', () => {
  const old = played(2788, 1746, 9, 20), fs = memFs({ [FILE]: played(2788, 1746, 3, 20), [FILE + '.2788x1746.fit']: old });
  carryLayouts(fs, HD, installed); carryLayouts(fs, HD, installed);
  assert.deepEqual(fs.map.get(FILE + '.2788x1746.fit.bak'), old);
});

// Profiles that versions up to 27 left with a short experience bar and the round button pushed inside.
const at = (fs, ...names) => { const w = strict(fs.map.get(FILE)); return names.map(n => [w[n].SIZE, w[n].LOCA]); };
const BOTH = ['SwgCuiExpMonitor', 'SwgCuiButtonBar'], good = (w, h) => geometry([exp(w, h), buttons(w, h)]).map(x => [x.size, x.at]);
function harmed(change = x => x, classic = [1024, 768], hd = HD) {
  const before = layout(...classic, game(...classic));
  return { [FILE]: change(layoutCarry(before, hd, installed, true)), [FILE + '.' + classic.join('x') + '.fit']: before, [FILE + '.pre-fit.bak']: before };
}
const HD4K = { width: 3840, height: 2160 };

test('mending: a short experience bar and a pushed button bar of an earlier version are put right, once', () => {
  const fs = memFs(harmed());
  assert.deepEqual(at(fs, ...BOTH), [[[1014, 13], [356, 1062]], [[260, 892], [1465, 188]]], 'as seen in the game');
  const old = fs.map.get(FILE);
  carryLayouts(fs, HD, installed);
  assert.deepEqual(at(fs, ...BOTH), good(1725, 1080)); assert.deepEqual(contentOf(fs.map.get(FILE)), contentOf(old));
  assert.deepEqual(fs.map.get(FILE + '.before-start.bak'), old);
  const now = fs.map.get(FILE); carryLayouts(fs, HD, installed); assert.deepEqual(fs.map.get(FILE), now);
  fs.map.set(FILE, played(2788, 1746, 3, 5)); carryLayouts(fs, HD, installed); assert.deepEqual(contentOf(fs.map.get(FILE)), contentOf(played(2788, 1746, 3, 5)));
});

test('mending: on the way to another size, after a second size, and by way of Classic', () => {
  const next = memFs(harmed()); carryLayouts(next, HD4K, installed);
  assert.deepEqual(at(next, ...BOTH), good(1920, 1080));
  for (const [w, h] of [[2560, 1440], [2000, 1626], [2001, 1125], [3440, 1440]]) {            // 1024x768, w x h, HD with the old version
    const files = harmed(undefined, undefined, { width: w, height: h }), second = files[FILE];
    files[FILE + '.' + w + 'x' + h + '.fit'] = second; files[FILE] = layoutCarry(second, HD, installed, true);
    const fs = memFs(files); carryLayouts(fs, HD, installed);
    assert.deepEqual(at(fs, ...BOTH), good(1725, 1080), w + 'x' + h);
  }
  const files = harmed(); files[FILE + '.2788x1746.fit'] = files[FILE]; files[FILE] = files[FILE + '.1024x768.fit'];
  const fs = memFs(files); carryLayouts(fs, HD, installed);
  assert.deepEqual(at(fs, ...BOTH), good(1725, 1080));
});

test('mending: what the player moved or made narrow stays, and without a copy that proves it nothing changes', () => {
  const move = (name, key, axis, by) => bytes => {
    const out = bytes.slice(), w = layoutParse(out).windows.find(x => x.name.startsWith(name)), v = new DataView(out.buffer);
    v.setInt32(w[key] + 4 * axis, v.getInt32(w[key] + 4 * axis, true) + by, true); return out;
  };
  for (const [i, name] of BOTH.entries()) for (const key of ['size', 'loca']) for (const axis of [0, 1]) for (const by of [-1, 1, -40]) {
    const fs = memFs(harmed(move(name, key, axis, by))), mine = at(fs, name);
    carryLayouts(fs, HD, installed);
    assert.deepEqual(at(fs, name), mine, [name, key, axis, by].join()); assert.deepEqual(at(fs, BOTH[1 - i]), [good(1725, 1080)[1 - i]]);
  }
  const alone = harmed(); for (const k of Object.keys(alone)) if (k !== FILE) delete alone[k];
  const fs = memFs(alone); carryLayouts(fs, HD, installed); assert.deepEqual(fs.writes, []);
  const narrow = [{ name: 'SwgCuiExpMonitor', size: [600, 13], at: [212, 750] }, { name: 'SwgCuiButtonBar', size: [260, 892], at: [700, 0] }], own = layout(1024, 768, narrow);
  const kept = memFs({ [FILE]: layoutCarry(own, HD, installed, true), [FILE + '.1024x768.fit']: own }), mine = at(kept, ...BOTH);
  carryLayouts(kept, HD, installed); assert.deepEqual(at(kept, 'SwgCuiExpMonitor'), [mine[0]]);
  const broken = harmed(); for (const k of Object.keys(broken)) if (k !== FILE) broken[k] = broken[k].slice(0, 90);
  const b = memFs(broken); carryLayouts(b, HD, installed); assert.deepEqual(b.map.get(FILE), broken[FILE]);
});

test('mending: Classic between two games in HD: the damaged places are not kept as the ones of HD', () => {
  const files = harmed(); const fs = memFs(files);
  toClassic(fs); fs.map.set(FILE, layout(1920, 1080, game(1920, 1080)));
  carryLayouts(fs, HD, installed);
  assert.deepEqual(at(fs, ...BOTH), good(1725, 1080));
});

// Saved window layouts follow the drawing size: carried over in interface units, one kept copy per size group.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// boot.mjs keeps a fixed export list, so its internal layout helpers are taken from the source as written.
const src = readFileSync(new URL('../public/native/boot.mjs', import.meta.url), 'utf8');
const piece = re => { const m = re.exec(src); assert.ok(m, String(re)); return m[0]; };
const fn = name => piece(new RegExp('^function ' + name + '\\([\\s\\S]*?^\\}$', 'm'));
const { carryLayouts, layoutParse } = new Function([
  piece(/^const LAYOUT_RE = .*$/m), piece(/^const LAYOUT_NEAR = .*$/m), piece(/^const OPTIONS_WINDOW = .*$/m),
  piece(/^const LAYOUT_BARS = .*$/m), piece(/^const layoutPut = .*$/m), fn('layoutPlace'), fn('layoutBars'), fn('layoutUnsaved'),
  piece(/^const sameBytes = .*$/m), 'const safeErrorText = e => String(e?.message ?? e);',
  fn('layoutReso'), fn('layoutParse'), fn('uiFactor'), fn('layoutUnits'), fn('layoutCarry'), fn('layoutNear'), fn('carryLayouts'),
  'return { carryLayouts, layoutParse };'].join('\n'))();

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
const names = fs => [...fs.map.keys()].sort();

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

test('bars: after a saved game in Classic the older copy is not used again', () => {
  const fs = memFs({ [FILE]: layout(2788, 1746, bars(1155, 994, 1143, 967)) });
  toClassic(fs);
  fs.map.set(FILE, layout(1920, 1080, bars(20, 500, 1338, 967)));                    // moved to the left by the player
  carryLayouts(fs, HD, installed);
  assert.deepEqual(places(fs.map.get(FILE)), [20, 500, 1143, 967]);
});

test('bars: the same picture again: a good place stays and nothing is written; a bar outside comes back', () => {
  for (const [w, h, at] of [[2788, 1746, [1155, 994, 1143, 967]], [2788, 1746, [0, 0, 700, 1025]]]) {
    const fs = memFs({ [FILE]: layout(w, h, bars(...at)) });
    assert.deepEqual(carryLayouts(fs, HD, installed), []); assert.deepEqual(fs.writes, []);
  }
  const small = memFs({ [FILE]: layout(1920, 1080, bars(...edge)) });
  assert.deepEqual(toClassic(small), []); assert.deepEqual(small.writes, []);
  const broken = memFs({ [FILE]: layout(2788, 1746, bars(...edge)) });              // saved by a version without this repair
  carryLayouts(broken, HD, installed);
  assert.deepEqual(places(broken.map.get(FILE)), [1156, 994, 1338, 967]);
});

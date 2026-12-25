// Classic and HD each keep their own graphics options in the saved options file; everything else stays common.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { normalizeProfilePath } from '../public/native/profile-import.mjs';

// boot.mjs keeps a fixed export list, so its internal helpers are taken from the source as written.
const src = readFileSync(process.env.BOOT_UNDER_TEST ?? new URL('../public/native/boot.mjs', import.meta.url), 'utf8');
const from = src.indexOf('// Classic and HD use one saved options file'), to = src.indexOf('\n}\n', src.indexOf('\nfunction editionOptions(')) + 3;
const { savedOptions, editionOptions, OPTIONS_OWN } = from < 0 ? { savedOptions: () => null, editionOptions() {}, OPTIONS_OWN: new Map() } : new Function([
  /^const sameBytes = .*$/m.exec(src)[0], 'const safeErrorText = e => String(e?.message ?? e);', src.slice(from, to),
  'return { savedOptions, editionOptions, OPTIONS_OWN };'].join('\n'))();

const MAIN = '/swg/local_machine_options.iff', OTHER = '/swg/local_machine_options.other.iff', BACKUP = MAIN + '.bak';
const HD_CFG = readFileSync(new URL('../hd/remaster_gfx.cfg', import.meta.url));
const sum = b => createHash('sha256').update(b).digest('hex');
const clone = o => ({ ...o });

// What each edition has before the player changes anything: [type, Classic's value, HD's value].
const OWN = {
  'SharedUtility/WorldSnapshot|detailLevelBias': ['FLT ', 0, 1],
  'ClientObject|forceLowDetailLevels': ['BOOL', 0, 0], 'ClientObject|forceHighDetailLevels': ['BOOL', 0, 1], 'ClientObject|detailLevelBias': ['FLT ', 1, 2],
  'ClientObject|crossFadeEnabled': ['BOOL', 0, 1], 'ClientObject|fadeInEnabled': ['BOOL', 1, 1], 'ClientObject|renderShadows': ['BOOL', 0, 1],
  'ClientObject|meshShadows': ['BOOL', 0, 0], 'ClientObject|skeletalShadows': ['INT ', 0, 1], 'ClientObject|shadowDetailLevel': ['FLT ', 0, 1],
  'ClientObject|volumetricShadowDistanceLevel': ['FLT ', 0, 1], 'ClientSkeletalAnimation|lodBias': ['FLT ', 1, 2],
  'ClientTerrain|staticNonCollidableFloraEnabled': ['BOOL', 1, 1], 'ClientTerrain|staticNonCollidableFloraDistance': ['FLT ', 64, 192],
  'ClientTerrain|dynamicNearFloraEnabled': ['BOOL', 1, 1], 'ClientTerrain|dynamicNearFloraDistance': ['FLT ', 32, 128],
  'ClientTerrain|dynamicFarFloraEnabled': ['BOOL', 1, 1], 'ClientTerrain|specularTerrainEnabled': ['BOOL', 1, 1],
  'ClientTerrain|deferredSpecularTerrainEnabled': ['BOOL', 1, 1],
  'ClientProceduralTerrainAppearance_LevelOfDetail|threshold': ['FLT ', 4, 16], 'ClientProceduralTerrainAppearance_LevelOfDetail|forceHighThreshold': ['FLT ', 4.5, 60],
  'ClientProceduralTerrainAppearance_LevelOfDetail|useHeightBias': ['BOOL', 0, 0],
  'ClientGraphics/Antialias|enable': ['BOOL', 0, 1], 'ClientGraphics/PostProcessingEffectsManager|enable': ['BOOL', 1, 0], 'ClientGame/Bloom|enable': ['BOOL', 1, 0],
  'ClientGraphics|brightness': ['FLT ', 1, 1], 'ClientGraphics|contrast': ['FLT ', 1, 1], 'ClientGraphics|gamma': ['FLT ', 1, 1],
  'Game|groundBrightness': ['FLT ', 1, 1], 'Game|groundContrast': ['FLT ', 1, 1], 'Game|groundGamma': ['FLT ', 1, 1], 'ClientGame|cameraFarPlane': ['FLT ', 8192, 8192],
};
const COMMON = { 'ClientAudio|masterVolume': ['FLT ', 1], 'ClientGame|invertMouse': ['BOOL', 0], 'ClientGame|cameraFieldOfView': ['FLT ', 75],
  'ClientGraphics|screenShotFormat': ['INT ', 2], 'ClientUserInterface|objectNameRange': ['FLT ', 64] };
const FLORA = ['staticNonCollidableFloraDistance', 'dynamicNearFloraDistance'];

function row(key, type, value, version = 0, old = false) {
  const names = Buffer.from(key.replace('|', '\0') + '\0', 'latin1'), v = Buffer.alloc(type === 'BOOL' ? 1 : 4);
  if (type === 'BOOL') v[0] = value; else if (type === 'FLT ') v.writeFloatLE(value); else v.writeInt32LE(value);
  const tail = Buffer.alloc(old ? 0 : 4); if (!old) tail.writeInt32LE(version);
  return chunk(type, Buffer.concat([v, names, tail]));
}
function chunk(tag, body) { const h = Buffer.alloc(8); h.write(tag, 0, 'latin1'); h.writeUInt32BE(body.length, 4); return Buffer.concat([h, body]); }
const text = chunk('STDS', Buffer.concat([Buffer.from('a value\0ClientGame\0someText\0'), Buffer.alloc(4)]));
const wide = chunk('UNIS', Buffer.concat([Buffer.from([2, 0, 0, 0, 65, 0, 0, 1]), Buffer.from('ClientGame\0wideText\0'), Buffer.alloc(4)]));
const file = (rows, kind = '0003') => new Uint8Array(chunk('FORM', Buffer.concat([Buffer.from('OPTN'), chunk('FORM', Buffer.concat([Buffer.from(kind), ...rows]))])));
function read(bytes) {
  const b = Buffer.from(bytes), out = {};
  for (let at = 24; at < b.length;) {
    const type = b.toString('latin1', at, at + 4), n = b.readUInt32BE(at + 4), size = { 'BOOL': 1, 'FLT ': 4, 'INT ': 4 }[type];
    if (size) {
      const [section, name] = b.toString('latin1', at + 8 + size, at + 8 + n).split('\0');
      out[section + '|' + name] = type === 'BOOL' ? b[at + 8] : type === 'FLT ' ? b.readFloatLE(at + 8) : b.readInt32LE(at + 8);
    } else out[type] = b.toString('latin1', at + 8, at + 8 + n);
    at += 8 + n;
  }
  return out;
}
const valid = bytes => { try { return bytes?.length > 24 ? read(bytes) : {}; } catch { return {}; } };   // the game starts anew without a readable file
function memFs(files = {}) {
  const map = new Map(Object.entries(files)), writes = [];
  return { map, writes, fail: null,
    readFile(p) { if (!map.has(p)) throw Error('ENOENT'); return map.get(p).slice(); },
    writeFile(p, data) { writes.push(p); if (this.fail?.(p)) { map.set(p, new Uint8Array(3)); throw Error('no space'); } map.set(p, new Uint8Array(data)); },
    unlink(p) { map.delete(p); } };
}

// The game as OptionManager and the plants' menu do it: a saved value wins, Classic saves all, HD leaves out what it ships.
function game(FS, edition, change = {}) {
  const hd = edition === 'hd', saved = valid(FS.map.get(MAIN)), has = {};
  for (const [key, [, classic, own]] of Object.entries(OWN)) has[key] = saved[key] ?? (hd ? own : classic);
  for (const [key, [, value]] of Object.entries(COMMON)) has[key] = saved[key] ?? value;
  const second = {};
  if (hd) for (const name of FLORA) { second[name] = saved['RemasterFlora|' + name] ?? -1; if (second[name] >= 0) has['ClientTerrain|' + name] = second[name]; }
  const legacy = Object.fromEntries(FLORA.map(name => [name, saved['ClientTerrain|' + name] ?? OWN['ClientTerrain|' + name][2]]));
  const shown = clone(has);
  for (const [key, value] of Object.entries(change)) {
    has[key] = value;
    const name = key.split('|')[1];
    if (hd && FLORA.includes(name)) second[name] = value;
  }
  const save = () => {
    const rows = [text, wide];
    for (const [key, [type, , own]] of Object.entries(OWN)) {
      const flora = hd && FLORA.find(name => key === 'ClientTerrain|' + name), value = flora ? legacy[flora] : has[key];
      if (!hd || value !== own) rows.push(row(key, type, value));
    }
    for (const [key, [type]] of Object.entries(COMMON)) rows.push(row(key, type, has[key]));
    if (hd) for (const name of FLORA) rows.push(row('RemasterFlora|' + name, 'FLT ', second[name]));
    FS.map.set(MAIN, file(rows));
  };
  return { shown, save };
}
function start(FS, edition, change, { importing, cfgs = [HD_CFG] } = {}) {
  const before = savedOptions(FS);
  importing?.();
  editionOptions(FS, edition, before, edition === 'hd' ? cfgs : [undefined, undefined]);
  return game(FS, edition, change);
}
function play(FS, edition, change, options) { const run = start(FS, edition, change, options); run.save(); return run.shown; }
const shipped = (edition, change = {}) => ({ ...Object.fromEntries(Object.entries(OWN).map(([k, v]) => [k, v[edition === 'hd' ? 2 : 1]])), ...change });
const graphics = shown => Object.fromEntries(Object.keys(OWN).map(key => [key, shown[key]]));
const sees = (FS, edition, change) => assert.deepEqual(graphics(play(FS, edition)), shipped(edition, change));
const quiet = fn => { const old = console.warn, lines = []; console.warn = (...a) => lines.push(a.join(' ')); try { fn(); } finally { console.warn = old; } return lines; };
// A file as an HD player has it today who was in Classic once: written by Classic, then by HD.
function mixed(change = {}, classic = {}) { const FS = memFs(); game(FS, 'source', classic).save(); game(FS, 'hd', change).save(); return FS; }

test('the options that are kept apart are the ones HD ships and the game saves, by section and name', () => {
  const named = new Set(); let section = '';
  for (const line of HD_CFG.toString().split('\n')) { const s = /^\[(.*)\]/.exec(line), k = /^(\w+)=/.exec(line); if (s) section = s[1]; else if (k) named.add(section + '|' + k[1]); }
  assert.deepEqual([...OPTIONS_OWN.keys()].filter(k => !k.startsWith('RemasterFlora')).map(k => k.replace('\0', '|')).sort(), Object.keys(OWN).sort());
  for (const key of Object.keys(OWN)) assert.ok(named.has(key), key);
  for (const [key, [, classic, own]] of Object.entries(OWN)) assert.equal(OPTIONS_OWN.get(key.replace('|', '\0')), classic === own ? null : classic, key);
});
test('fresh: HD and Classic have their own values', () => { sees(memFs(), 'hd'); sees(memFs(), 'source'); });
test('Classic, then HD', () => { const FS = memFs(); sees(FS, 'source'); sees(FS, 'hd'); sees(FS, 'hd'); sees(FS, 'source'); });
test('HD, then Classic, then HD', () => { const FS = memFs(); for (const e of ['hd', 'source', 'hd', 'source', 'source', 'hd']) sees(FS, e); });
test('an old mixed file: HD has its own values again, Classic keeps the file as it was', () => {
  const FS = mixed(), old = FS.map.get(MAIN);
  sees(FS, 'hd');
  assert.equal(sum(FS.map.get(BACKUP)), sum(old));
  sees(FS, 'source'); sees(FS, 'hd');
  assert.equal(sum(FS.map.get(BACKUP)), sum(old), 'the copy is made once');
});
test('an old file last written by Classic', () => { const FS = memFs(); game(FS, 'source').save(); sees(FS, 'hd'); });
test('64 and 32 do not come back from the second copy of the plant distances', () => {
  const change = { 'ClientTerrain|staticNonCollidableFloraDistance': 64, 'ClientTerrain|dynamicNearFloraDistance': 32 }, FS = mixed(change);
  assert.equal(read(FS.map.get(MAIN))['RemasterFlora|dynamicNearFloraDistance'], 32);
  sees(FS, 'hd'); sees(FS, 'hd');
});
test('a choice in HD that is not a value of Classic stays, in an old file too', () => {
  const change = { 'ClientObject|detailLevelBias': 1.5, 'ClientTerrain|dynamicNearFloraDistance': 90, 'Game|groundGamma': 1.25 }, FS = mixed(change);
  sees(FS, 'hd', change);
});
test('a choice in HD stays in HD, also one that Classic would write', () => {
  const FS = memFs(), change = { 'ClientObject|renderShadows': 0, 'ClientTerrain|staticNonCollidableFloraDistance': 64, 'ClientObject|detailLevelBias': 1 };
  play(FS, 'hd', change); sees(FS, 'source'); sees(FS, 'hd', change); sees(FS, 'source'); sees(FS, 'hd', change);
});
test('a file that Classic never wrote is left as it is', () => {
  const FS = memFs(), change = { 'ClientObject|renderShadows': 0, 'ClientObject|detailLevelBias': 1 };
  game(FS, 'hd', change).save();
  const old = sum(FS.map.get(MAIN));
  start(FS, 'hd');
  assert.equal(sum(FS.map.get(MAIN)), old);
  assert.ok(!FS.map.has(BACKUP));
  sees(FS, 'hd', change);
});
test('a choice in Classic stays in Classic', () => {
  const FS = memFs(), change = { 'ClientObject|detailLevelBias': 1.75, 'ClientGame/Bloom|enable': 0 };
  play(FS, 'hd'); play(FS, 'source', change); sees(FS, 'hd'); sees(FS, 'source', change);
});
test('sound, keys, names and texts are common and never lost', () => {
  const FS = mixed();
  play(FS, 'hd', { 'ClientAudio|masterVolume': 0.25 });
  assert.equal(start(FS, 'source').shown['ClientAudio|masterVolume'], 0.25);
  play(FS, 'source', { 'ClientGame|invertMouse': 1 });
  start(FS, 'hd');
  const now = read(FS.map.get(MAIN));
  assert.equal(now['ClientGame|invertMouse'], 1); assert.equal(now['ClientAudio|masterVolume'], 0.25);
  assert.equal(now.STDS, read(file([text])).STDS); assert.equal(now.UNIS, read(file([wide])).UNIS);
});
test('Classic without HD: no byte changes and nothing is written', () => {
  for (const FS of [memFs(), mixed(), memFs({ [MAIN]: new Uint8Array(40) })]) {
    const old = [...FS.map].map(([p, b]) => p + sum(b));
    start(FS, 'source'); start(FS, 'historical');
    assert.deepEqual([...FS.map].map(([p, b]) => p + sum(b)), old);
    assert.equal(FS.writes.length, 0);
  }
});
test('back on an earlier page, then on this one again', () => {
  const FS = mixed({ 'Game|groundGamma': 1.25 });
  play(FS, 'hd');
  assert.deepEqual(graphics(game(FS, 'hd').shown), shipped('hd', { 'Game|groundGamma': 1.25 }), 'an earlier page reads the file as it stands');
  game(FS, 'source', { 'ClientObject|detailLevelBias': 0.75 }).save();
  const own = { 'Game|groundGamma': 1.25, 'ClientObject|detailLevelBias': 0.75 };   // as on the earlier page: a choice counts in both
  sees(FS, 'hd', own); sees(FS, 'source', own); sees(FS, 'hd', own);
});
test('back on an earlier page after Classic, HD there, then Classic here', () => {
  const FS = mixed(), change = { 'ClientObject|detailLevelBias': 1.75 };
  play(FS, 'hd'); play(FS, 'source', change); game(FS, 'hd').save();
  sees(FS, 'source', change); sees(FS, 'hd', change); sees(FS, 'source', change);   // that page gave the choice to HD
});
test('two windows: the last one to save wins, the other keeps nothing of it, and the file stays whole', () => {
  const change = { 'ClientObject|detailLevelBias': 1.5 };
  for (const [first, second] of [['hd', 'source'], ['source', 'hd']]) for (const next of [['hd', 'source'], ['source', 'hd']]) {
    const FS = memFs(); play(FS, 'hd'); play(FS, 'source');
    const a = start(FS, first, change), b = start(FS, second);
    b.save(); a.save();
    assert.equal(read(FS.map.get(MAIN))['ClientAudio|masterVolume'], 1);
    // Classic's choice counts in HD too then: the file no longer has HD's own ones
    for (const e of [...next, ...next]) sees(FS, e, first === 'source' || e === 'hd' ? change : {});
  }
});
test('Classic is never given the second copy of the plant distances', () => {
  for (const FS of [mixed(), memFs()]) { play(FS, 'hd'); start(FS, 'source'); assert.ok(!Object.keys(read(FS.map.get(MAIN))).some(k => k.startsWith('RemasterFlora'))); }
});
test('a start whose files were not stored: the player has what he had', () => {
  const FS = mixed(), stored = new Map(FS.map);
  start(FS, 'hd');
  FS.map.clear(); for (const [p, b] of stored) FS.map.set(p, b);
  sees(FS, 'hd'); sees(FS, 'source');
});
test('each write can fail: everything is as before, one line in the console', () => {
  for (const path of [MAIN, OTHER, BACKUP]) {
    const FS = mixed(), old = sum(FS.map.get(MAIN));
    let once = true;
    FS.fail = p => p === path && once && !(once = false);
    const lines = quiet(() => start(FS, 'hd'));
    assert.equal(lines.length, 1);
    assert.equal(sum(FS.map.get(MAIN)), old);
    assert.deepEqual([...FS.map.keys()], [MAIN]);
    FS.fail = null; sees(FS, 'hd');
  }
});
test('a damaged options file is left alone; a damaged note counts as none', () => {
  const whole = mixed().map.get(MAIN);
  const bad = [whole.slice(0, whole.length >> 1), new Uint8Array(), new Uint8Array(60), whole.map((x, i) => i === 28 ? 255 : x)];
  for (const b of bad) {
    const FS = memFs({ [MAIN]: b });
    assert.equal(quiet(() => start(FS, 'hd')).length, 0);
    assert.equal(sum(FS.map.get(MAIN)), sum(b));
    const other = mixed(); play(other, 'hd'); other.map.set(OTHER, b);
    sees(other, 'hd'); sees(other, 'source'); sees(other, 'hd');
  }
  const FS = memFs(), change = { 'Game|groundGamma': 1.25 };
  play(FS, 'hd', change); play(FS, 'source');
  const copy = sum(FS.map.get(BACKUP));
  FS.map.set(MAIN, whole.slice(0, 99));
  sees(FS, 'hd', change);
  assert.equal(sum(FS.map.get(BACKUP)), copy);
});
test('import: an options file alone, the note alone, and both', () => {
  const old = mixed().map.get(MAIN);
  for (const edition of ['hd', 'source']) {
    const FS = memFs(); play(FS, 'hd', { 'Game|groundGamma': 1.25 }); play(FS, edition);
    assert.deepEqual(graphics(play(FS, edition, {}, { importing: () => FS.map.set(MAIN, old) })), shipped(edition));
    sees(FS, 'source'); sees(FS, 'hd');
  }
  const FS = memFs(), change = { 'Game|groundGamma': 1.25 }; play(FS, 'hd', change);
  const elsewhere = memFs(); play(elsewhere, 'hd'); play(elsewhere, 'source');
  assert.deepEqual(graphics(play(FS, 'hd', {}, { importing: () => FS.map.set(OTHER, elsewhere.map.get(OTHER)) })), shipped('hd', change));
  play(FS, 'hd', {}, { importing: () => { for (const [p, b] of elsewhere.map) FS.map.set(p, b); } });
  sees(FS, 'hd'); sees(FS, 'source');
  for (const path of [MAIN, OTHER, BACKUP]) assert.equal(normalizeProfilePath(path.slice(5)).targetPath, path);
});
test('files of version 0002 have no version number per option', () => {
  const rows = [row('SharedUtility/WorldSnapshot|detailLevelBias', 'FLT ', 0, 0, true), row('ClientObject|detailLevelBias', 'FLT ', 1, 0, true), row('ClientAudio|masterVolume', 'FLT ', 0.5, 0, true)];
  const FS = memFs({ [MAIN]: file(rows, '0002') });
  start(FS, 'hd');
  assert.equal(sum(FS.map.get(MAIN)), sum(file([row('ClientAudio|masterVolume', 'FLT ', 0.5)])));
});
test('a settings file of the player that does not name the first option: his choices in HD stay after the first time', () => {
  const FS = mixed(), cfgs = [Buffer.from('[ClientObject]\ndetailLevelBias=2\n')];
  start(FS, 'hd', {}, { cfgs });
  FS.map.set(MAIN, file([row('SharedUtility/WorldSnapshot|detailLevelBias', 'FLT ', 0), row('ClientObject|renderShadows', 'BOOL', 0)]));
  start(FS, 'hd', {}, { cfgs });
  assert.equal(read(FS.map.get(MAIN))['ClientObject|renderShadows'], 0);
});
test('the page prepares the options after an import and before the game starts', () => {
  const at = ['const optionsBefore = hasUserFs ? savedOptions(FS) : null;', 'if (await openFilesPanel(doc, Module, config, bootSignal))', 'if (hasUserFs) editionOptions(FS, config.edition, optionsBefore,', 'Module.callMain(launchArgs)'].map(s => src.indexOf(s));
  assert.ok(at.every((x, i) => x > (at[i - 1] ?? 0)), String(at));
});

// A run that has HD at hand and begins in Classic (SWG_EDITION_BUTTON=1): config.edition is hd, and the game shows Classic first.
function button(FS, change, { importing, cfgs = [HD_CFG] } = {}) {
  const before = savedOptions(FS);
  importing?.();
  editionOptions(FS, 'hd', before, cfgs, true);
  const run = game(FS, 'source', change); run.save(); return graphics(run.shown);
}
const waits = FS => { const at = memFs({ [MAIN]: FS.map.get(OTHER) }); return graphics(game(at, 'hd').shown); };   // what the game shows after the change to HD
const HERS = { 'Game|groundGamma': 1.25, 'ClientObject|renderShadows': 0 }, HIS = { 'Game|groundGamma': 0.75, 'ClientGame|cameraFarPlane': 4000 };

test('a run that begins in Classic: Classic has its own values, and HD finds its own at the change', () => {
  for (const last of ['hd', 'source']) {
    const FS = memFs(); play(FS, 'source', HIS); play(FS, 'hd', { ...shipped('hd'), ...HERS }); play(FS, last);
    assert.deepEqual(button(FS), shipped('source', HIS), last);
    assert.deepEqual(waits(FS), shipped('hd', HERS), last);
    sees(FS, 'source', HIS); sees(FS, 'hd', HERS);
  }
});
test('a run that begins in Classic: first time, no file, and an old mixed file', () => {
  const fresh = memFs(); assert.deepEqual(button(fresh), shipped('source')); assert.deepEqual(waits(fresh), shipped('hd'));
  const old = mixed(), one = mixed(); play(one, 'hd'); play(one, 'source');
  assert.deepEqual(button(old), graphics(play(one, 'source'))); assert.deepEqual(waits(old), shipped('hd'));
  assert.ok(Object.keys(read(old.map.get(MAIN))).every(key => !key.startsWith('RemasterFlora|')));
});
test('a run that begins in Classic: sound and texts stay, and a second start writes nothing', () => {
  const FS = memFs(), loud = { 'ClientAudio|masterVolume': 0.25 }; play(FS, 'hd', loud);
  button(FS); assert.equal(read(FS.map.get(MAIN))['ClientAudio|masterVolume'], 0.25);
  editionOptions(FS, 'hd', savedOptions(FS), [HD_CFG], true); FS.writes.length = 0;
  editionOptions(FS, 'hd', savedOptions(FS), [HD_CFG], true); assert.deepEqual(FS.writes, []);
});
test('a run that begins in Classic: each write can fail, and everything is as before', () => {
  for (const path of [MAIN, OTHER, BACKUP]) {
    const FS = memFs(); play(FS, 'source', HIS); play(FS, 'hd', HERS); FS.map.delete(BACKUP);
    const all = () => [...FS.map].map(([p, b]) => p + sum(b)).sort(), was = all(); let once = true;
    FS.fail = p => p === path && once && !(once = false);
    assert.equal(quiet(() => editionOptions(FS, 'hd', savedOptions(FS), [HD_CFG], true)).length, 1, path); assert.deepEqual(all(), was, path);
  }
});
test('a run that begins in Classic: an options file from elsewhere', () => {
  const FS = memFs(); play(FS, 'hd', HERS); const old = mixed().map.get(MAIN);
  assert.deepEqual(button(FS, {}, { importing: () => FS.map.set(MAIN, old) }), shipped('source')); assert.deepEqual(waits(FS), shipped('hd'));
});
test('the page says where the run begins when it prepares the options', () => {
  assert.match(src, /if \(hasUserFs\) editionOptions\(FS, config\.edition, optionsBefore, .*, Boolean\(config\.beginClassic\)\);/);
});
